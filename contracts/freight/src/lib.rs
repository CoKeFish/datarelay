#![no_std]

use datarelay_core::{surcharge, Rate, Rejection, Terms};
use datarelay_interface::{
    ttl::{renew_contract, store},
    Reading, RegistryClient,
};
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
    /// Longest time, in seconds, since the source was last checked.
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

impl From<Rejection> for Error {
    fn from(reason: Rejection) -> Self {
        match reason {
            Rejection::AlreadyPaid => Error::AlreadyPaid,
            Rejection::InvalidOrder => Error::InvalidOrder,
            Rejection::WrongCategory => Error::WrongCategory,
            Rejection::Unavailable => Error::Unavailable,
            Rejection::Stale => Error::Stale,
            Rejection::OutsidePeriod => Error::OutsidePeriod,
            Rejection::OverCap => Error::OverCap,
            Rejection::Overflow => Error::Overflow,
            // The registry never stores these. Treat them as an unusable rate.
            Rejection::InvalidRate | Rejection::OutOfRange | Rejection::ExcessiveChange => {
                Error::InvalidRate
            }
        }
    }
}

fn is_freight(category: &Symbol) -> bool {
    *category == symbol_short!("container") || *category == symbol_short!("ltl")
}

/// Confirm that the order still describes the feed it was signed for, then apply
/// the shared rate rule. Storage and identity checks stay here.
fn calculate(e: &Env, settings: &Settings, order: &Order) -> Result<(i128, Reading), Error> {
    let now = e.ledger().timestamp();
    let paid = Key::Paid(order.payer.clone(), order.id);
    if e.storage().persistent().has(&paid) {
        return Err(Error::AlreadyPaid);
    }
    if order.payer == order.recipient {
        return Err(Error::InvalidOrder);
    }
    let mut terms = Terms {
        base: order.base,
        cap: order.cap,
        service_day: order.service_day,
        max_age: order.max_age,
    };
    terms.check()?;
    if now > order.expires_at {
        return Err(Error::Expired);
    }
    let registry = RegistryClient::new(e, &settings.registry);
    let feed = registry.get_feed(&order.feed_id);
    if feed.version != order.version || feed.rule.rule_hash != order.rule_hash {
        return Err(Error::RuleChanged);
    }
    if !is_freight(&order.category) || feed.rule.category != order.category {
        return Err(Error::WrongCategory);
    }
    if feed.rule.unit != symbol_short!("percent") || feed.rule.decimals != 2 {
        return Err(Error::WrongUnit);
    }
    let latest = registry
        .get_latest(&order.feed_id)
        .ok_or(Error::Unavailable)?;
    // The source may already announce another week. Use the rate of the service day.
    let reading = registry
        .get_for_day(&order.feed_id, &order.service_day)
        .ok_or(Error::OutsidePeriod)?;
    if reading.feed_id != order.feed_id
        || reading.version != order.version
        || reading.seq != order.seq
    {
        return Err(Error::ReadingChanged);
    }
    terms.max_age = order.max_age.min(feed.rule.max_age);
    let rate = Rate {
        value: reading.value,
        checked_at: latest.observed_at,
        start_day: reading.start_day,
        end_day: reading.end_day,
    };
    Ok((surcharge(&rate, &terms, now)?, reading))
}

#[contractimpl]
impl FreightConsumer {
    pub fn __constructor(e: Env, registry: Address, token: Address) {
        e.storage()
            .instance()
            .set(&Key::Config, &Settings { registry, token });
        renew_contract(&e);
    }

    pub fn settings(e: Env) -> Settings {
        e.storage().instance().get(&Key::Config).unwrap()
    }

    pub fn quote(e: Env, order: Order) -> i128 {
        calculate(&e, &Self::settings(e.clone()), &order)
            .unwrap_or_else(|reason| panic_with_error!(&e, reason))
            .0
    }

    /// Authorize the full order. A failed token transfer rolls back the receipt.
    pub fn settle(e: Env, order: Order) -> i128 {
        order.payer.require_auth();
        let config = Self::settings(e.clone());
        let (amount, reading) =
            calculate(&e, &config, &order).unwrap_or_else(|reason| panic_with_error!(&e, reason));
        renew_contract(&e);
        store(
            &e,
            &Key::Paid(order.payer.clone(), order.id),
            &Receipt {
                order: order.clone(),
                amount,
                evidence: reading.evidence,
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
