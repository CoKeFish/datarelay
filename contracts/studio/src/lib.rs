#![no_std]
//! Opt-in acceptance policies over an existing DataRelay registry.
//! Consumers pin the policy owner, primary feed and revision.
use datarelay_interface::{ttl, Reading, RegistryClient};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Env, Vec,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    /// Primary first, followed by up to two distinct reference sources.
    pub feeds: Vec<u64>,
    pub versions: Vec<u32>,
    pub tolerance: i128,
    pub minimum: i128,
    pub maximum: i128,
    pub max_age: u64,
    pub skew: u64,
    /// Empty with threshold zero means no additional signatures.
    pub publishers: Vec<Address>,
    pub threshold: u32,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct Config {
    pub revision: u32,
    pub policy: Policy,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Candidate {
    pub revision: u32,
    pub sequences: Vec<u64>,
    pub value: i128,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct Round {
    pub candidate: Candidate,
    pub voters: Vec<Address>,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct Entry {
    pub revision: u32,
    pub time: u64,
    pub signer: Address,
    pub seq: u64,
    pub votes: u32,
    pub threshold: u32,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Registry,
    Rules(Address, u64),
    Votes(Address, u64),
    History(Address, u64),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidPolicy = 201,
    Incompatible = 202,
    RevisionChanged = 203,
    NotPublisher = 204,
    ReadingChanged = 205,
    AlreadyVoted = 206,
    Blocked = 207,
    QuorumReached = 208,
}

#[contract]
pub struct OracleStudio;

fn registry(e: &Env) -> RegistryClient<'_> {
    RegistryClient::new(e, &e.storage().instance().get(&Key::Registry).unwrap())
}

fn rules(e: &Env, owner: &Address, id: u64) -> Option<Config> {
    e.storage().persistent().get(&Key::Rules(owner.clone(), id))
}

fn validate(e: &Env, id: u64, p: &Policy) {
    let n = p.feeds.len();
    let count = p.publishers.len();
    if !(1..=3).contains(&n)
        || p.feeds.first() != Some(id)
        || n != p.versions.len()
        || p.minimum > p.maximum
        || p.tolerance < 0
        || p.max_age == 0
        || p.skew > p.max_age
        || count > 7
        || p.threshold > count
        || (count > 0 && (p.threshold < 2 || p.threshold <= count / 2))
    {
        panic_with_error!(e, Error::InvalidPolicy);
    }
    for (i, a) in p.publishers.iter().enumerate() {
        if p.publishers.first_index_of(&a) != Some(i as u32) {
            panic_with_error!(e, Error::InvalidPolicy)
        }
    }
    let client = registry(e);
    let mut sources = Vec::new(e);
    let mut base = None;
    for (i, feed_id) in p.feeds.iter().enumerate() {
        let f = client.get_feed(&feed_id);
        if Some(f.version) != p.versions.get(i as u32) {
            panic_with_error!(e, Error::RevisionChanged)
        }
        let scale = (f.rule.category, f.rule.unit, f.rule.decimals);
        if sources.contains(&f.rule.source) || base.as_ref().is_some_and(|b| b != &scale) {
            panic_with_error!(e, Error::Incompatible);
        }
        sources.push_back(f.rule.source);
        base = Some(scale);
    }
}

// Re-read the registry on every vote and every consumption. A new sequence
// from *any* source invalidates previous signatures, even at the same price.
fn inspect(e: &Env, c: &Config) -> Option<(Candidate, Reading)> {
    let p = &c.policy;
    let client = registry(e);
    let mut sequences = Vec::new(e);
    let mut primary: Option<Reading> = None;
    for (i, id) in p.feeds.iter().enumerate() {
        let r = client.get_latest(&id)?;
        if r.version != p.versions.get(i as u32)?
            || e.ledger().timestamp().checked_sub(r.observed_at)? > p.max_age
        {
            return None;
        }
        sequences.push_back(r.seq);
        if let Some(first) = &primary {
            if first.start_day != r.start_day
                || first.end_day != r.end_day
                || first.observed_at.abs_diff(r.observed_at) > p.skew
                || first.value.abs_diff(r.value) > p.tolerance as u128
            {
                return None;
            }
        } else {
            if r.value < p.minimum || r.value > p.maximum {
                return None;
            }
            primary = Some(r);
        }
    }
    let r = primary?;
    Some((
        Candidate {
            revision: c.revision,
            sequences,
            value: r.value,
        },
        r,
    ))
}

fn append(e: &Env, owner: &Address, id: u64, entry: Entry) {
    let key = Key::History(owner.clone(), id);
    let mut events: Vec<Entry> = e.storage().persistent().get(&key).unwrap_or(Vec::new(e));
    if events.len() >= 16 {
        events.pop_front();
    }
    events.push_back(entry);
    ttl::store(e, &key, &events);
    ttl::renew_contract(e);
}

#[contractimpl]
impl OracleStudio {
    pub fn __constructor(e: Env, registry: Address) {
        e.storage().instance().set(&Key::Registry, &registry);
        ttl::renew_contract(&e);
    }

    pub fn registry(e: Env) -> Address {
        e.storage().instance().get(&Key::Registry).unwrap()
    }

    pub fn configure(e: Env, owner: Address, id: u64, expected: u32, policy: Policy) -> u32 {
        owner.require_auth();
        if rules(&e, &owner, id).map_or(0, |c| c.revision) != expected {
            panic_with_error!(&e, Error::RevisionChanged)
        }
        validate(&e, id, &policy);
        let revision = expected.checked_add(1).unwrap();
        let threshold = policy.threshold;
        ttl::store(
            &e,
            &Key::Rules(owner.clone(), id),
            &Config { revision, policy },
        );
        e.storage()
            .persistent()
            .remove(&Key::Votes(owner.clone(), id));
        append(
            &e,
            &owner,
            id,
            Entry {
                revision,
                time: e.ledger().timestamp(),
                signer: owner.clone(),
                seq: 0,
                votes: 0,
                threshold,
            },
        );
        revision
    }

    pub fn config(e: Env, owner: Address, id: u64) -> Option<Config> {
        rules(&e, &owner, id)
    }

    pub fn history(e: Env, owner: Address, id: u64) -> Vec<Entry> {
        e.storage()
            .persistent()
            .get(&Key::History(owner, id))
            .unwrap_or(Vec::new(&e))
    }

    pub fn round(e: Env, owner: Address, id: u64) -> Option<Round> {
        e.storage().persistent().get(&Key::Votes(owner, id))
    }

    pub fn vote(e: Env, owner: Address, id: u64, publisher: Address, candidate: Candidate) -> u32 {
        publisher.require_auth();
        let c =
            rules(&e, &owner, id).unwrap_or_else(|| panic_with_error!(&e, Error::RevisionChanged));
        if !c.policy.publishers.contains(&publisher) {
            panic_with_error!(&e, Error::NotPublisher)
        }
        let (current, r) = inspect(&e, &c).unwrap_or_else(|| panic_with_error!(&e, Error::Blocked));
        if candidate != current {
            panic_with_error!(&e, Error::ReadingChanged)
        }
        let mut voters = Self::round(e.clone(), owner.clone(), id)
            .filter(|v| v.candidate == candidate)
            .map_or(Vec::new(&e), |v| v.voters);
        if voters.contains(&publisher) {
            panic_with_error!(&e, Error::AlreadyVoted)
        }
        let threshold = c.policy.threshold;
        if voters.len() >= threshold {
            panic_with_error!(&e, Error::QuorumReached)
        }
        voters.push_back(publisher.clone());
        let votes = voters.len();
        ttl::store(
            &e,
            &Key::Votes(owner.clone(), id),
            &Round { candidate, voters },
        );
        ttl::store(&e, &Key::Rules(owner.clone(), id), &c);
        append(
            &e,
            &owner,
            id,
            Entry {
                revision: c.revision,
                time: e.ledger().timestamp(),
                signer: publisher,
                seq: r.seq,
                votes,
                threshold,
            },
        );
        votes
    }

    /// Applications must pin the expected revision so a weaker replacement cannot
    /// silently change the guarantees of an outstanding order.
    pub fn get_latest(e: Env, owner: Address, id: u64, revision: u32) -> Option<Reading> {
        let c = rules(&e, &owner, id)?;
        if c.revision != revision {
            return None;
        }
        let (candidate, r) = inspect(&e, &c)?;
        if c.policy.threshold > 0 {
            let v = Self::round(e, owner, id)?;
            if v.candidate != candidate || v.voters.len() < c.policy.threshold {
                return None;
            }
        }
        Some(r)
    }
}
