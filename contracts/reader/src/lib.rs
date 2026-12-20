#![no_std]
//! The least a contract needs to use a DataRelay oracle. It reads the current value of one
//! feed and refuses it when there is none, when it expired, or when the feed now follows
//! another rule than the one this contract trusts.
//!
//! Copy it as a start: keep the checks and put your own logic where the value is used.
use datarelay_interface::RegistryClient;
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, Address, BytesN, Env,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The feed has no reading in force: none yet, too old, paused or from an older rule.
    NoReading = 1,
    /// The feed was changed to a rule this contract did not agree to.
    OtherRule = 2,
}

/// A value as the registry stores it: an integer, and how many of its digits are decimals.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Value {
    pub value: i128,
    pub decimals: u32,
    pub observed_at: u64,
}

#[contract]
pub struct OracleReader;

#[contractimpl]
impl OracleReader {
    /// The value of `feed` now. `rule_hash` is the rule this contract trusts: a feed whose
    /// owner changed what is read, or where, is refused instead of believed.
    pub fn value(e: Env, registry: Address, feed: u64, rule_hash: BytesN<32>) -> Value {
        let registry = RegistryClient::new(&e, &registry);
        let rule = registry.get_feed(&feed).rule;
        if rule.rule_hash != rule_hash {
            panic_with_error!(&e, Error::OtherRule)
        }
        // `get_latest` gives nothing once a reading is older than its rule allows.
        let Some(reading) = registry.get_latest(&feed) else {
            panic_with_error!(&e, Error::NoReading)
        };
        Value {
            value: reading.value,
            decimals: rule.decimals,
            observed_at: reading.observed_at,
        }
    }

    /// An example of acting on the value: whether it is above `threshold`, in the same units.
    pub fn above(
        e: Env,
        registry: Address,
        feed: u64,
        rule_hash: BytesN<32>,
        threshold: i128,
    ) -> bool {
        Self::value(e, registry, feed, rule_hash).value > threshold
    }
}
