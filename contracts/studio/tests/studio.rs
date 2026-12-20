use datarelay_interface::{Reading, Rule};
use datarelay_registry::{OracleRegistry, OracleRegistryClient};
use datarelay_studio::{Candidate, Error, OracleStudio, OracleStudioClient, Policy};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, EnvTestConfig, Ledger},
    vec, Address, BytesN, Env, String,
};

struct Case {
    e: Env,
    registry: Address,
    studio: Address,
    owner: Address,
    author: Address,
    policy: Policy,
}
impl Case {
    fn new() -> Self {
        let e = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        e.ledger().set_timestamp(10000);
        e.mock_all_auths();
        let owner = Address::generate(&e);
        let author = Address::generate(&e);
        let registry = e.register(OracleRegistry, (&author,));
        let studio = e.register(OracleStudio, (&registry,));
        let client = OracleRegistryClient::new(&e, &registry);
        for url in [
            "https://a.example",
            "https://b.example",
            "https://a.example",
            "https://c.example",
        ] {
            let rule = Rule {
                source: String::from_str(&e, url),
                category: symbol_short!("web"),
                unit: if url.contains("c.example") {
                    symbol_short!("F")
                } else {
                    symbol_short!("C")
                },
                decimals: 2,
                min: -10000,
                max: 10000,
                max_delta: 9000,
                max_age: 3600,
                rule_hash: BytesN::from_array(&e, &[8; 32]),
                publisher: author.clone(),
            };
            client.register_feed(&author, &rule);
        }
        let policy = Policy {
            feeds: vec![&e, 1, 2],
            versions: vec![&e, 1, 1],
            tolerance: 50,
            minimum: -5000,
            maximum: 5000,
            max_age: 300,
            skew: 60,
            publishers: vec![
                &e,
                Address::generate(&e),
                Address::generate(&e),
                Address::generate(&e),
            ],
            threshold: 2,
        };
        Self {
            e,
            registry,
            studio,
            owner,
            author,
            policy,
        }
    }
    fn client(&self) -> OracleStudioClient<'_> {
        OracleStudioClient::new(&self.e, &self.studio)
    }
    fn publish(&self, id: u64, seq: u64, value: i128, time: u64, day: u32) {
        let r = Reading {
            feed_id: id,
            version: 1,
            seq,
            value,
            observed_at: time,
            start_day: day,
            end_day: day,
            evidence: BytesN::from_array(&self.e, &[3; 32]),
        };
        OracleRegistryClient::new(&self.e, &self.registry).publish(&self.author, &r);
    }
    fn prepare(&self) {
        self.client().configure(&self.owner, &1, &0, &self.policy);
        self.publish(1, 1, 1800, 9950, 0);
        self.publish(2, 1, 1850, 9951, 0);
    }
    fn candidate(&self) -> Candidate {
        Candidate {
            revision: 1,
            sequences: vec![&self.e, 1, 1],
            value: 1800,
        }
    }
    fn signer(&self, i: u32) -> Address {
        self.policy.publishers.get(i).unwrap()
    }
    fn read(&self) -> Option<Reading> {
        self.client().get_latest(&self.owner, &1, &1)
    }
}

#[test]
fn one_vote_never_releases_data_and_replays_do_not_count() {
    let c = Case::new();
    c.prepare();
    let s = c.client();
    let x = c.candidate();
    assert_eq!(c.e.auths()[0].0, c.author);
    assert_eq!(c.read(), None);
    assert_eq!(s.vote(&c.owner, &1, &c.signer(0), &x), 1);
    assert_eq!(c.e.auths()[0].0, c.signer(0));
    assert_eq!(c.read(), None);
    assert_eq!(
        s.try_vote(&c.owner, &1, &c.signer(0), &x),
        Err(Ok(Error::AlreadyVoted.into()))
    );
    assert_eq!(
        s.try_vote(&c.owner, &1, &c.owner, &x),
        Err(Ok(Error::NotPublisher.into()))
    );
    assert_eq!(
        s.try_vote(
            &c.owner,
            &1,
            &c.signer(1),
            &Candidate {
                value: 1888,
                ..x.clone()
            }
        ),
        Err(Ok(Error::ReadingChanged.into()))
    );
    assert_eq!(s.vote(&c.owner, &1, &c.signer(1), &x), 2);
    assert_eq!(c.read().unwrap().value, 1800);
    assert_eq!(
        s.try_vote(&c.owner, &1, &c.signer(2), &x),
        Err(Ok(Error::QuorumReached.into()))
    );
    assert_eq!(s.history(&c.owner, &1).len(), 3);
    c.e.ledger().set_timestamp(10251);
    assert_eq!(c.read(), None);
}

#[test]
fn rotating_reference_or_policy_requires_new_votes() {
    let c = Case::new();
    c.prepare();
    let s = c.client();
    let x = c.candidate();
    s.vote(&c.owner, &1, &c.signer(0), &x);
    c.publish(2, 2, 1850, 9960, 0);
    assert_eq!(
        s.try_vote(&c.owner, &1, &c.signer(1), &x),
        Err(Ok(Error::ReadingChanged.into()))
    );
    let x = Candidate {
        sequences: vec![&c.e, 1, 2],
        ..x
    };
    assert_eq!(s.vote(&c.owner, &1, &c.signer(1), &x), 1);
    assert_eq!(s.vote(&c.owner, &1, &c.signer(2), &x), 2);
    assert!(c.read().is_some());
    assert_eq!(s.configure(&c.owner, &1, &1, &c.policy), 2);
    assert_eq!(c.e.auths()[0].0, c.owner);
    assert!(s.round(&c.owner, &1).is_none());
    assert!(s.get_latest(&c.owner, &1, &2).is_none());
    assert!(c.read().is_none());
    assert_eq!(
        s.try_configure(&c.owner, &1, &1, &c.policy),
        Err(Ok(Error::RevisionChanged.into()))
    );
    assert_eq!(
        s.try_vote(&c.owner, &1, &c.signer(0), &x),
        Err(Ok(Error::ReadingChanged.into()))
    );
}

#[test]
fn verified_requires_fresh_aligned_sources_and_inclusive_limits() {
    let mut c = Case::new();
    c.policy.threshold = 0;
    c.policy.publishers = vec![&c.e];
    c.prepare();
    assert_eq!(c.read().unwrap().value, 1800);
    c.publish(2, 2, 1851, 9952, 0);
    assert!(c.read().is_none());
    c.publish(2, 3, 1800, 9953, 1);
    assert!(c.read().is_none());
    c.e.ledger().set_timestamp(10100);
    c.publish(2, 4, 1800, 10100, 0);
    assert!(c.read().is_none());
    c.publish(1, 2, 1800, 10100, 0);
    assert!(c.read().is_some());
}

#[test]
fn invalid_policy_does_not_replace_another_users_rules() {
    let c = Case::new();
    c.prepare();
    let s = c.client();
    for id in [1, 3, 4] {
        let p = Policy {
            feeds: vec![&c.e, 1, id],
            ..c.policy.clone()
        };
        assert_eq!(
            s.try_configure(&c.owner, &1, &1, &p),
            Err(Ok(Error::Incompatible.into()))
        );
    }
    let p = Policy {
        publishers: vec![&c.e, c.signer(0), c.signer(0)],
        ..c.policy.clone()
    };
    assert_eq!(
        s.try_configure(&c.owner, &1, &1, &p),
        Err(Ok(Error::InvalidPolicy.into()))
    );
    let p = Policy {
        threshold: 1,
        ..c.policy.clone()
    };
    assert_eq!(
        s.try_configure(&c.owner, &1, &1, &p),
        Err(Ok(Error::InvalidPolicy.into()))
    );
    let mut personal = c.policy.clone();
    personal.publishers = vec![&c.e];
    personal.threshold = 0;
    s.configure(&c.author, &1, &0, &personal);
    assert!(s.get_latest(&c.author, &1, &1).is_some());
    assert!(c.read().is_none());
    c.e.mock_auths(&[]);
    assert!(s.try_configure(&c.owner, &1, &1, &personal).is_err());
    assert!(s
        .try_vote(&c.owner, &1, &c.signer(0), &c.candidate())
        .is_err());
}

#[test]
fn basic_mode_pins_revision_and_rejects_out_of_bounds() {
    let mut c = Case::new();
    c.policy.publishers = vec![&c.e];
    c.policy.threshold = 0;
    c.policy.feeds.pop_back();
    c.policy.versions.pop_back();
    c.prepare();
    assert!(c.read().is_some());
    c.publish(1, 2, 5001, 9999, 0);
    assert!(c.read().is_none());
    let p = Policy {
        maximum: 6000,
        ..c.policy.clone()
    };
    let s = c.client();
    s.configure(&c.owner, &1, &1, &p);
    assert!(c.read().is_none());
    assert!(s.get_latest(&c.owner, &1, &2).is_some());
}
