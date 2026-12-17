//! Stellar archives data that nobody renews. Both contracts renew theirs on every
//! write, so they stay available while in use and at least two weeks afterwards.
//! Renewing the contract also renews its code, which is most of the cost: a longer
//! window would charge whoever signs for time that the next write covers anyway.
use soroban_sdk::{Env, IntoVal, Val};

/// Ledgers close about every five seconds.
const DAY: u32 = 17_280;
const RENEW_BELOW: u32 = 15 * DAY;
const KEEP_FOR: u32 = 30 * DAY;

fn window(e: &Env) -> (u32, u32) {
    let keep = KEEP_FOR.min(e.storage().max_ttl());
    (RENEW_BELOW.min(keep), keep)
}
/// The contract itself: its code, settings and counters.
pub fn renew_contract(e: &Env) {
    let (threshold, keep) = window(e);
    e.storage().instance().extend_ttl(threshold, keep);
}
/// Write one persistent entry and renew it.
pub fn store<K, V>(e: &Env, key: &K, value: &V)
where
    K: IntoVal<Env, Val>,
    V: IntoVal<Env, Val>,
{
    let (threshold, keep) = window(e);
    e.storage().persistent().set(key, value);
    e.storage().persistent().extend_ttl(key, threshold, keep);
}
