#![no_std]

use datarelay_core::{check_reading, Limits, Rejection};
use datarelay_interface::{
    ttl::{renew_contract, store},
    Feed, Group, Reading, Rule,
};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    BytesN, Env, Symbol, Vec,
};
use stellar_access::access_control;
use stellar_contract_utils::pausable;

#[contract]
pub struct OracleRegistry;

/// Storage layout. Public so that tests and explorers can locate an entry.
#[contracttype]
pub enum Key {
    Count,
    Feed(u64),
    Rule(u64, u32),
    Record(u64, u64),
    Name(Address, Symbol),
    Periods(u64),
    Groups,
    Group(u64),
}

/// A rate stays payable while its period is among this many most recent ones.
const KEPT_PERIODS: u32 = 12;

/// Where to find the newest reading of one service period.
#[contracttype]
#[derive(Clone)]
struct Period {
    start_day: u32,
    end_day: u32,
    seq: u64,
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
    UnknownGroup = 16,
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

#[contractevent]
pub struct Grouped {
    #[topic]
    pub group_id: u64,
    pub name: Symbol,
    pub feeds: Vec<u64>,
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
    let id = OracleRegistry::feed_count(e.clone()) + 1;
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
    store(e, &Key::Feed(id), feed);
    store(e, &Key::Rule(id, feed.version), &feed.rule);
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
    store(e, &Key::Record(r.feed_id, r.seq), r);
    store(e, &Key::Feed(r.feed_id), &feed);
    remember_period(e, r);
    Published {
        feed_id: r.feed_id,
        seq: r.seq,
        version: r.version,
        value: r.value,
        evidence: r.evidence.clone(),
    }
    .publish(e);
}

fn periods(e: &Env, id: u64) -> Vec<Period> {
    let saved = e.storage().persistent().get(&Key::Periods(id));
    saved.unwrap_or_else(|| Vec::new(e))
}

/// Sources announce the next period before the current one ends. Keeping an index
/// lets a consumer find the rate of the day it needs instead of the last one seen.
fn remember_period(e: &Env, r: &Reading) {
    if r.start_day == 0 {
        return;
    }
    let mut known = periods(e, r.feed_id);
    // A later reading of the same period corrects it.
    let same = |p: Period| p.start_day == r.start_day && p.end_day == r.end_day;
    if let Some(i) = known.iter().position(same) {
        known.remove(i as u32);
    } else if known.len() == KEPT_PERIODS {
        known.pop_front();
    }
    known.push_back(Period {
        start_day: r.start_day,
        end_day: r.end_day,
        seq: r.seq,
    });
    store(e, &Key::Periods(r.feed_id), &known);
}

#[contractimpl]
impl OracleRegistry {
    pub fn __constructor(e: Env, admin: Address) {
        access_control::set_admin(&e, &admin);
        renew_contract(&e);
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
        renew_contract(&e);
        create_feed(&e, owner, rule)
    }

    /// Feeds are numbered from one, so the count is also the newest ID.
    pub fn feed_count(e: Env) -> u64 {
        e.storage().instance().get(&Key::Count).unwrap_or(0)
    }

    /// A composite oracle. One transaction creates its feeds and the group that reads
    /// them together, so the group never refers to a feed of another owner.
    pub fn create_group(e: Env, owner: Address, name: Symbol, rules: Vec<Rule>) -> u64 {
        owner.require_auth();
        pausable::when_not_paused(&e);
        if rules.len() < 2 || rules.len() > 8 {
            panic_with_error!(&e, Error::InvalidBatch)
        }
        if name == Symbol::new(&e, "") {
            panic_with_error!(&e, Error::BadRule)
        }
        renew_contract(&e);
        let mut feeds = Vec::new(&e);
        for rule in rules {
            feeds.push_back(create_feed(&e, owner.clone(), rule))
        }
        let id = Self::group_count(e.clone()) + 1;
        e.storage().instance().set(&Key::Groups, &id);
        let group = Group {
            owner,
            name: name.clone(),
            feeds: feeds.clone(),
        };
        store(&e, &Key::Group(id), &group);
        Grouped {
            group_id: id,
            name,
            feeds,
        }
        .publish(&e);
        id
    }

    pub fn group_count(e: Env) -> u64 {
        e.storage().instance().get(&Key::Groups).unwrap_or(0)
    }

    pub fn get_group(e: Env, id: u64) -> Group {
        e.storage()
            .persistent()
            .get(&Key::Group(id))
            .unwrap_or_else(|| panic_with_error!(&e, Error::UnknownGroup))
    }

    /// The current reading of every member, in order. A member that is stale, paused or
    /// not yet published leaves a gap, so a consumer sees exactly which values to trust.
    pub fn get_group_latest(e: Env, id: u64) -> Vec<Option<Reading>> {
        let mut readings = Vec::new(&e);
        for feed in Self::get_group(e.clone(), id).feeds {
            readings.push_back(Self::get_latest(e.clone(), feed))
        }
        readings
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
        renew_contract(&e);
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
                    store(&e, &key, &id);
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
        // Rates read with the previous rule must not settle new orders.
        e.storage().persistent().remove(&Key::Periods(id));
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
        renew_contract(&e);
        accept(&e, &publisher, &reading);
    }

    /// All or nothing. A rejected member rolls back the whole transaction.
    pub fn publish_batch(e: Env, publisher: Address, readings: Vec<Reading>) {
        publisher.require_auth();
        pausable::when_not_paused(&e);
        if readings.is_empty() || readings.len() > 8 {
            panic_with_error!(&e, Error::InvalidBatch)
        }
        renew_contract(&e);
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

    /// The newest reading whose service period includes `day`, even if the source has
    /// moved on to another period. Empty while `get_latest` is empty, because a
    /// silent or paused feed cannot confirm that its earlier rates still stand.
    pub fn get_for_day(e: Env, id: u64, day: u32) -> Option<Reading> {
        Self::get_latest(e.clone(), id)?;
        let period = periods(&e, id)
            .iter()
            .rev()
            .find(|p| (p.start_day..=p.end_day).contains(&day))?;
        Self::get_history(e, id, period.seq)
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
        store(&e, &Key::Feed(id), &f);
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
        store(&e, &Key::Feed(id), &f);
        Availability {
            feed_id: id,
            paused: false,
        }
        .publish(&e);
    }
}
