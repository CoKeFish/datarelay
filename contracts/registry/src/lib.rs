#![no_std]

use datarelay_core::{check_reading, Limits, Rejection};
use datarelay_interface::{Feed, Reading, Rule};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    BytesN, Env, Symbol, Vec,
};
use stellar_access::access_control;
use stellar_contract_utils::pausable;

#[contract]
pub struct OracleRegistry;

#[contracttype]
enum Key {
    Count,
    Feed(u64),
    Rule(u64, u32),
    Record(u64, u64),
    Name(Address, Symbol),
}

/// A name belongs to the signing owner, independently of the public feed counter.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeedSpec {
    pub name: Symbol,
    pub rule: Rule,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    UnknownFeed = 1,
    BadRule = 2,
    WrongPublisher = 3,
    Paused = 4,
    WrongVersion = 5,
    WrongSequence = 6,
    InvalidTime = 7,
    InvalidPeriod = 8,
    OutOfRange = 9,
    ExcessiveChange = 10,
    MissingEvidence = 11,
    InvalidBatch = 12,
    InvalidState = 13,
    Unauthorized = 14,
    TemplateConflict = 15,
}

#[contractevent]
pub struct Configured {
    #[topic]
    pub feed_id: u64,
    pub version: u32,
    pub rule_hash: BytesN<32>,
}
#[contractevent]
pub struct Published {
    #[topic]
    pub feed_id: u64,
    pub seq: u64,
    pub version: u32,
    pub value: i128,
    pub evidence: BytesN<32>,
}
#[contractevent]
pub struct Availability {
    #[topic]
    pub feed_id: u64,
    pub paused: bool,
}

fn check_rule(e: &Env, rule: &Rule) {
    if rule.source.is_empty()
        || rule.source.len() > 1024
        || rule.decimals > 18
        || rule.max_age == 0
        || rule.min > rule.max
        || rule.max_delta < 0
        || rule.rule_hash == BytesN::from_array(e, &[0; 32])
        || rule.category == soroban_sdk::Symbol::new(e, "")
        || rule.unit == soroban_sdk::Symbol::new(e, "")
    {
        panic_with_error!(e, Error::BadRule)
    }
}

fn create_feed(e: &Env, owner: Address, rule: Rule) -> u64 {
    check_rule(e, &rule);
    let id = e
        .storage()
        .instance()
        .get::<_, u64>(&Key::Count)
        .unwrap_or(0)
        + 1;
    e.storage().instance().set(&Key::Count, &id);
    save_config(
        e,
        id,
        &Feed {
            owner,
            rule,
            version: 1,
            seq: 0,
            paused: false,
            ready: false,
        },
    );
    id
}

fn save_config(e: &Env, id: u64, feed: &Feed) {
    e.storage().persistent().set(&Key::Feed(id), feed);
    e.storage()
        .persistent()
        .set(&Key::Rule(id, feed.version), &feed.rule);
    Configured {
        feed_id: id,
        version: feed.version,
        rule_hash: feed.rule.rule_hash.clone(),
    }
    .publish(e);
}

fn accept(e: &Env, publisher: &Address, r: &Reading) {
    let mut feed = OracleRegistry::get_feed(e.clone(), r.feed_id);
    if feed.rule.publisher != *publisher {
        panic_with_error!(e, Error::WrongPublisher)
    }
    if feed.paused {
        panic_with_error!(e, Error::Paused)
    }
    if feed.version != r.version {
        panic_with_error!(e, Error::WrongVersion)
    }
    if feed.seq.checked_add(1) != Some(r.seq) {
        panic_with_error!(e, Error::WrongSequence)
    }
    let now = e.ledger().timestamp();
    if r.observed_at == 0 || r.observed_at > now || now - r.observed_at > feed.rule.max_age {
        panic_with_error!(e, Error::InvalidTime)
    }
    if r.start_day > r.end_day || (r.start_day == 0 && r.end_day != 0) {
        panic_with_error!(e, Error::InvalidPeriod)
    }
    if r.evidence == BytesN::from_array(e, &[0; 32]) {
        panic_with_error!(e, Error::MissingEvidence)
    }
    let mut baseline = None;
    if feed.seq > 0 {
        let previous = OracleRegistry::get_history(e.clone(), r.feed_id, feed.seq)
            .unwrap_or_else(|| panic_with_error!(e, Error::InvalidState));
        if r.observed_at <= previous.observed_at {
            panic_with_error!(e, Error::InvalidTime)
        }
        // A new scale or category starts a new baseline. Pausing alone never does.
        if previous.version == feed.version {
            baseline = Some(previous.value)
        }
    }
    let limits = Limits {
        min: feed.rule.min,
        max: feed.rule.max,
        max_delta: feed.rule.max_delta,
    };
    match check_reading(r.value, baseline, &limits) {
        Ok(()) => {}
        Err(Rejection::ExcessiveChange) => panic_with_error!(e, Error::ExcessiveChange),
        Err(_) => panic_with_error!(e, Error::OutOfRange),
    }
    feed.seq = r.seq;
    feed.ready = true;
    e.storage()
        .persistent()
        .set(&Key::Record(r.feed_id, r.seq), r);
    e.storage().persistent().set(&Key::Feed(r.feed_id), &feed);
    Published {
        feed_id: r.feed_id,
        seq: r.seq,
        version: r.version,
        value: r.value,
        evidence: r.evidence.clone(),
    }
    .publish(e);
}

#[contractimpl]
impl OracleRegistry {
    pub fn __constructor(e: Env, admin: Address) {
        access_control::set_admin(&e, &admin);
    }

    pub fn admin(e: Env) -> Address {
        access_control::get_admin(&e).unwrap()
    }

    /// OpenZeppelin checks both authorizations and the ledger deadline.
    pub fn offer_admin(e: Env, successor: Address, deadline: u32) {
        access_control::transfer_admin_role(&e, &successor, deadline);
    }

    pub fn accept_admin(e: Env) {
        access_control::accept_admin_transfer(&e);
    }

    /// Only the emergency stop is global. Each owner appoints a publisher per feed.
    pub fn set_emergency(e: Env, stopped: bool) {
        access_control::enforce_admin_auth(&e);
        if stopped {
            pausable::pause(&e)
        } else {
            pausable::unpause(&e)
        }
    }

    pub fn emergency(e: Env) -> bool {
        pausable::paused(&e)
    }

    pub fn register_feed(e: Env, owner: Address, rule: Rule) -> u64 {
        owner.require_auth();
        pausable::when_not_paused(&e);
        create_feed(&e, owner, rule)
    }

    pub fn feed_id(e: Env, owner: Address, name: Symbol) -> Option<u64> {
        e.storage().persistent().get(&Key::Name(owner, name))
    }

    /// The same template is safe to retry even if the original RPC receipt was lost.
    /// A modified rule requires an explicit update_feed or a new name.
    pub fn install_feeds(e: Env, owner: Address, specs: Vec<FeedSpec>) -> Vec<u64> {
        owner.require_auth();
        pausable::when_not_paused(&e);
        if specs.is_empty() || specs.len() > 8 {
            panic_with_error!(&e, Error::InvalidBatch)
        }
        let mut result = Vec::new(&e);
        for spec in specs {
            if spec.name == Symbol::new(&e, "") {
                panic_with_error!(&e, Error::BadRule)
            }
            let key = Key::Name(owner.clone(), spec.name);
            let id = match e.storage().persistent().get::<_, u64>(&key) {
                Some(id) => {
                    let feed = Self::get_feed(e.clone(), id);
                    if feed.rule != spec.rule || feed.owner != owner || result.contains(id) {
                        panic_with_error!(&e, Error::TemplateConflict)
                    }
                    id
                }
                None => {
                    let id = create_feed(&e, owner.clone(), spec.rule);
                    e.storage().persistent().set(&key, &id);
                    id
                }
            };
            result.push_back(id)
        }
        result
    }

    pub fn update_feed(e: Env, id: u64, expected_version: u32, rule: Rule) -> u32 {
        let mut f = Self::get_feed(e.clone(), id);
        f.owner.require_auth();
        pausable::when_not_paused(&e);
        if f.version != expected_version {
            panic_with_error!(&e, Error::WrongVersion)
        }
        check_rule(&e, &rule);
        f.rule = rule;
        f.version += 1;
        f.ready = false;
        save_config(&e, id, &f);
        f.version
    }

    pub fn get_feed(e: Env, id: u64) -> Feed {
        e.storage()
            .persistent()
            .get(&Key::Feed(id))
            .unwrap_or_else(|| panic_with_error!(&e, Error::UnknownFeed))
    }

    pub fn get_rule(e: Env, id: u64, version: u32) -> Option<Rule> {
        e.storage().persistent().get(&Key::Rule(id, version))
    }

    pub fn publish(e: Env, publisher: Address, reading: Reading) {
        publisher.require_auth();
        pausable::when_not_paused(&e);
        accept(&e, &publisher, &reading);
    }

    /// All or nothing. A rejected member rolls back the whole transaction.
    pub fn publish_batch(e: Env, publisher: Address, readings: Vec<Reading>) {
        publisher.require_auth();
        pausable::when_not_paused(&e);
        if readings.is_empty() || readings.len() > 8 {
            panic_with_error!(&e, Error::InvalidBatch)
        }
        for r in readings {
            accept(&e, &publisher, &r);
        }
    }

    pub fn get_latest(e: Env, id: u64) -> Option<Reading> {
        let f = Self::get_feed(e.clone(), id);
        if !f.ready || f.paused || pausable::paused(&e) {
            return None;
        }
        let r = Self::get_history(e.clone(), id, f.seq)?;
        let age = e.ledger().timestamp().checked_sub(r.observed_at)?;
        if r.version == f.version && age <= f.rule.max_age {
            Some(r)
        } else {
            None
        }
    }

    pub fn get_history(e: Env, id: u64, seq: u64) -> Option<Reading> {
        e.storage().persistent().get(&Key::Record(id, seq))
    }

    pub fn pause_feed(e: Env, id: u64, caller: Address) {
        let mut f = Self::get_feed(e.clone(), id);
        if caller != f.owner && caller != f.rule.publisher {
            panic_with_error!(&e, Error::Unauthorized)
        }
        caller.require_auth();
        if f.paused {
            panic_with_error!(&e, Error::InvalidState)
        }
        f.paused = true;
        f.ready = false;
        e.storage().persistent().set(&Key::Feed(id), &f);
        Availability {
            feed_id: id,
            paused: true,
        }
        .publish(&e);
    }

    pub fn resume_feed(e: Env, id: u64) {
        let mut f = Self::get_feed(e.clone(), id);
        f.owner.require_auth();
        if !f.paused {
            panic_with_error!(&e, Error::InvalidState)
        }
        f.paused = false;
        e.storage().persistent().set(&Key::Feed(id), &f);
        Availability {
            feed_id: id,
            paused: false,
        }
        .publish(&e);
    }
}
