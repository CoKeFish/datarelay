#![no_std]

use datarelay_interface::{Reading, RegistryClient};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    symbol_short, token::TokenClient, Address, BytesN, Env, Symbol,
};

#[contract]
pub struct FreightConsumer;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settings {
    pub registry: Address,
    pub token: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Order {
    pub id: u64,
    pub payer: Address,
    pub recipient: Address,
    pub feed_id: u64,
    pub version: u32,
    pub seq: u64,
    pub rule_hash: BytesN<32>,
    pub category: Symbol,
    pub service_day: u32,
    /// Both amounts are in the configured token's smallest units.
    pub base: i128,
    pub cap: i128,
    pub expires_at: u64,
    pub max_age: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub order: Order,
    pub amount: i128,
    pub evidence: BytesN<32>,
    pub settled_at: u64,
}

#[contracttype]
enum Key {
    Config,
    Paid(Address, u64),
}

#[contractevent]
pub struct Settled {
    #[topic]
    pub payer: Address,
    #[topic]
    pub order_id: u64,
    pub recipient: Address,
    pub amount: i128,
    pub feed_id: u64,
    pub seq: u64,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyPaid = 101,
    InvalidOrder = 102,
    Expired = 103,
    RuleChanged = 104,
    WrongCategory = 105,
    WrongUnit = 106,
    Unavailable = 107,
    ReadingChanged = 108,
    Stale = 109,
    OutsidePeriod = 110,
    InvalidRate = 111,
    OverCap = 112,
    Overflow = 113,
}

fn calculate(e: &Env, settings: &Settings, order: &Order) -> (i128, Reading) {
    let now = e.ledger().timestamp();
    if e.storage()
        .persistent()
        .has(&Key::Paid(order.payer.clone(), order.id))
    {
        panic_with_error!(e, Error::AlreadyPaid)
    }
    if order.base <= 0 || order.cap <= 0 || order.payer == order.recipient || order.max_age == 0 {
        panic_with_error!(e, Error::InvalidOrder)
    }
    if now > order.expires_at {
        panic_with_error!(e, Error::Expired)
    }
    let registry = RegistryClient::new(e, &settings.registry);
    let feed = registry.get_feed(&order.feed_id);
    if feed.version != order.version || feed.rule.rule_hash != order.rule_hash {
        panic_with_error!(e, Error::RuleChanged)
    }
    if (order.category != symbol_short!("container") && order.category != symbol_short!("ltl"))
        || feed.rule.category != order.category
    {
        panic_with_error!(e, Error::WrongCategory)
    }
    if feed.rule.unit != symbol_short!("percent") || feed.rule.decimals != 2 {
        panic_with_error!(e, Error::WrongUnit)
    }
    let r = registry
        .get_latest(&order.feed_id)
        .unwrap_or_else(|| panic_with_error!(e, Error::Unavailable));
    if r.feed_id != order.feed_id || r.version != order.version || r.seq != order.seq {
        panic_with_error!(e, Error::ReadingChanged)
    }
    if r.observed_at > now || now - r.observed_at > order.max_age.min(feed.rule.max_age) {
        panic_with_error!(e, Error::Stale)
    }
    if r.start_day == 0 || order.service_day < r.start_day || order.service_day > r.end_day {
        panic_with_error!(e, Error::OutsidePeriod)
    }
    if !(0..=10000).contains(&r.value) {
        panic_with_error!(e, Error::InvalidRate)
    }
    let amount = order
        .base
        .checked_mul(r.value)
        .unwrap_or_else(|| panic_with_error!(e, Error::Overflow))
        / 10000;
    if amount == 0 {
        panic_with_error!(e, Error::InvalidRate)
    }
    if amount > order.cap {
        panic_with_error!(e, Error::OverCap)
    }
    (amount, r)
}

#[contractimpl]
impl FreightConsumer {
    pub fn __constructor(e: Env, registry: Address, token: Address) {
        e.storage()
            .instance()
            .set(&Key::Config, &Settings { registry, token });
    }

    pub fn settings(e: Env) -> Settings {
        e.storage().instance().get(&Key::Config).unwrap()
    }

    pub fn quote(e: Env, order: Order) -> i128 {
        calculate(&e, &Self::settings(e.clone()), &order).0
    }

    /// Authorize the full order. A failed token transfer rolls back the receipt.
    pub fn settle(e: Env, order: Order) -> i128 {
        order.payer.require_auth();
        let config = Self::settings(e.clone());
        let (amount, r) = calculate(&e, &config, &order);
        e.storage().persistent().set(
            &Key::Paid(order.payer.clone(), order.id),
            &Receipt {
                order: order.clone(),
                amount,
                evidence: r.evidence,
                settled_at: e.ledger().timestamp(),
            },
        );
        TokenClient::new(&e, &config.token).transfer(&order.payer, &order.recipient, &amount);
        Settled {
            payer: order.payer,
            order_id: order.id,
            recipient: order.recipient,
            amount,
            feed_id: order.feed_id,
            seq: order.seq,
        }
        .publish(&e);
        amount
    }

    pub fn receipt(e: Env, payer: Address, id: u64) -> Option<Receipt> {
        e.storage().persistent().get(&Key::Paid(payer, id))
    }
}
