use datarelay_interface::{Reading, Rule};
use datarelay_reader::{Error, OracleReader, OracleReaderClient, Value};
use datarelay_registry::{OracleRegistry, OracleRegistryClient};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, EnvTestConfig, Ledger},
    Address, BytesN, Env, String,
};

const NOW: u64 = 1_797_000_000;

struct Setup {
    env: Env,
    registry: Address,
    reader: Address,
    publisher: Address,
    feed: u64,
    rule_hash: BytesN<32>,
}
impl Setup {
    /// A registry with one feed: a rate with four decimals that stays valid for an hour.
    fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(NOW);
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let owner = Address::generate(&env);
        let publisher = Address::generate(&env);
        let registry = env.register(OracleRegistry, (&admin,));
        let reader = env.register(OracleReader, ());
        let rule_hash = BytesN::from_array(&env, &[7; 32]);
        let rule = Rule {
            publisher: publisher.clone(),
            source: String::from_str(&env, "https://example.org/rates#USD"),
            category: symbol_short!("web"),
            unit: symbol_short!("USD"),
            decimals: 4,
            rule_hash: rule_hash.clone(),
            min: 0,
            max: 100_000,
            max_delta: 10_000,
            max_age: 3600,
        };
        let feed = OracleRegistryClient::new(&env, &registry).register_feed(&owner, &rule);
        Self {
            env,
            registry,
            reader,
            publisher,
            feed,
            rule_hash,
        }
    }
    fn publish(&self, value: i128) {
        let reading = Reading {
            feed_id: self.feed,
            version: 1,
            seq: 1,
            value,
            observed_at: NOW - 60,
            start_day: 0,
            end_day: 0,
            evidence: BytesN::from_array(&self.env, &[1; 32]),
        };
        OracleRegistryClient::new(&self.env, &self.registry).publish(&self.publisher, &reading);
    }
    fn reader(&self) -> OracleReaderClient<'_> {
        OracleReaderClient::new(&self.env, &self.reader)
    }
    /// The error the contract stopped with.
    fn refused(&self, hash: &BytesN<32>) -> soroban_sdk::Error {
        self.reader()
            .try_value(&self.registry, &self.feed, hash)
            .unwrap_err()
            .unwrap()
    }
}

#[test]
fn reads_the_value_in_force_with_its_decimals() {
    let s = Setup::new();
    s.publish(10_704);
    let value = s.reader().value(&s.registry, &s.feed, &s.rule_hash);
    assert_eq!(
        value,
        Value {
            value: 10_704,
            decimals: 4,
            observed_at: NOW - 60
        }
    );
    assert!(s
        .reader()
        .above(&s.registry, &s.feed, &s.rule_hash, &10_000));
    assert!(!s
        .reader()
        .above(&s.registry, &s.feed, &s.rule_hash, &11_000));
}

#[test]
fn refuses_a_feed_without_a_reading_in_force() {
    let s = Setup::new();
    assert_eq!(s.refused(&s.rule_hash), Error::NoReading.into());
    s.publish(10_704);
    // An hour after it was observed the reading expires, and nothing replaces it.
    s.env.ledger().set_timestamp(NOW - 60 + 3601);
    assert_eq!(s.refused(&s.rule_hash), Error::NoReading.into());
}

#[test]
fn refuses_a_rule_it_did_not_agree_to() {
    let s = Setup::new();
    s.publish(10_704);
    let other = BytesN::from_array(&s.env, &[8; 32]);
    assert_eq!(s.refused(&other), Error::OtherRule.into());
}
