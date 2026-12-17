#![no_std]

pub mod ttl;

use soroban_sdk::{contractclient, contracttype, Address, BytesN, Env, String, Symbol, Vec};

/// Values and limits use the same integer scale. Age is measured in seconds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rule {
    pub source: String,
    pub rule_hash: BytesN<32>,
    pub publisher: Address,
    pub category: Symbol,
    pub unit: Symbol,
    pub decimals: u32,
    pub min: i128,
    pub max: i128,
    pub max_delta: i128,
    pub max_age: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Feed {
    pub owner: Address,
    pub rule: Rule,
    pub version: u32,
    pub seq: u64,
    pub paused: bool,
    /// Only a new publication can restore availability after a pause or rule change.
    pub ready: bool,
}

/// Inclusive UTC service days, counted from 1970-01-01. Zero/zero denotes a
/// generic observation with no business period. observed_at is Unix seconds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reading {
    pub feed_id: u64,
    pub version: u32,
    pub seq: u64,
    pub value: i128,
    pub observed_at: u64,
    pub start_day: u32,
    pub end_day: u32,
    pub evidence: BytesN<32>,
}

/// A composite oracle: several feeds of one owner, read together under one number.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Group {
    pub owner: Address,
    pub name: Symbol,
    pub feeds: Vec<u64>,
}

#[contractclient(name = "RegistryClient")]
pub trait RegistryApi {
    fn get_feed(e: Env, id: u64) -> Feed;
    fn get_latest(e: Env, id: u64) -> Option<Reading>;
    fn get_for_day(e: Env, id: u64, day: u32) -> Option<Reading>;
    fn get_group(e: Env, id: u64) -> Group;
    fn get_group_latest(e: Env, id: u64) -> Vec<Option<Reading>>;
}
