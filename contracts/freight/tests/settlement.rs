use datarelay_core::Rejection;
use datarelay_freight::{Error as PaymentError, FreightConsumer, FreightConsumerClient, Order};
use datarelay_interface::{Reading, Rule};
use datarelay_registry::{Error as OracleError, OracleRegistry, OracleRegistryClient};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, EnvTestConfig, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, String,
};

struct Demo {
    env: Env,
    owner: Address,
    publisher: Address,
    registry: Address,
    consumer: Address,
    token: Address,
    rule: Rule,
    reading: Reading,
    order: Order,
}
const NOW: u64 = 1_797_000_000;
const UNIT: i128 = 10_000_000;
impl Demo {
    fn new() -> Self {
        let e = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        e.ledger().set_timestamp(NOW);
        e.mock_all_auths();
        let addr = || Address::generate(&e);
        let owner = addr();
        let publisher = addr();
        let admin = addr();
        let payer = addr();
        let token = e
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        StellarAssetClient::new(&e, &token).mint(&payer, &(2000 * UNIT));
        let registry = e.register(OracleRegistry, (&admin,));
        let consumer = e.register(FreightConsumer, (&registry, &token));
        let rule = Rule {
            publisher: publisher.clone(),
            source: String::from_str(&e, "https://example.org/fuel"),
            category: symbol_short!("container"),
            unit: symbol_short!("percent"),
            decimals: 2,
            rule_hash: BytesN::from_array(&e, &[1; 32]),
            min: 0,
            max: 10000,
            max_delta: 500,
            max_age: 600,
        };
        let feed_id = OracleRegistryClient::new(&e, &registry).register_feed(&owner, &rule);
        let reading = Reading {
            feed_id,
            version: 1,
            seq: 1,
            value: 6230,
            observed_at: NOW - 10,
            start_day: 21000,
            end_day: 21006,
            evidence: BytesN::from_array(&e, &[2; 32]),
        };
        let order = Order {
            id: 42,
            payer,
            recipient: addr(),
            feed_id,
            version: 1,
            seq: 1,
            rule_hash: rule.rule_hash.clone(),
            category: rule.category.clone(),
            service_day: 21002,
            base: 1000 * UNIT,
            cap: 650 * UNIT,
            expires_at: NOW + 1000,
            max_age: 300,
        };
        Self {
            env: e,
            owner,
            publisher,
            registry,
            consumer,
            token,
            rule,
            reading,
            order,
        }
    }
    fn registry(&self) -> OracleRegistryClient<'_> {
        OracleRegistryClient::new(&self.env, &self.registry)
    }
    fn consumer(&self) -> FreightConsumerClient<'_> {
        FreightConsumerClient::new(&self.env, &self.consumer)
    }
    fn publish(&self) {
        self.registry().publish(&self.publisher, &self.reading)
    }
    fn balance(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(a)
    }
    fn unpaid(&self) {
        assert_eq!(self.balance(&self.order.payer), 2000 * UNIT);
        assert_eq!(self.balance(&self.order.recipient), 0);
        assert_eq!(self.consumer().receipt(&self.order.payer, &42), None);
    }
    fn reject(&self, order: &Order, error: PaymentError) {
        assert_eq!(self.consumer().try_settle(order), Err(Ok(error.into())));
        self.unpaid()
    }
}

#[test]
fn payment_is_exact_atomic_and_once_per_payer() {
    let d = Demo::new();
    d.publish();
    let c = d.consumer();
    for day in [21000, 21006] {
        assert_eq!(
            c.quote(&Order {
                service_day: day,
                ..d.order.clone()
            }),
            623 * UNIT
        );
    }
    assert_eq!(
        c.quote(&Order {
            base: 10,
            ..d.order.clone()
        }),
        6
    );
    d.unpaid();
    assert_eq!(c.settle(&d.order), 623 * UNIT);
    let receipt = c.receipt(&d.order.payer, &42).unwrap();
    assert_eq!(receipt.order, d.order);
    assert_eq!(receipt.evidence, d.reading.evidence);
    assert_eq!(receipt.amount, 623 * UNIT);
    assert_eq!(
        c.try_settle(&d.order),
        Err(Ok(PaymentError::AlreadyPaid.into()))
    );
    assert_eq!(d.balance(&d.order.payer), 1377 * UNIT);
    assert_eq!(d.balance(&d.order.recipient), 623 * UNIT);
}

#[test]
fn no_signature_no_mutation() {
    let d = Demo::new();
    d.publish();
    d.env.mock_auths(&[]);
    let r = d.registry();
    let next = Reading {
        seq: 2,
        observed_at: NOW,
        ..d.reading.clone()
    };
    assert!(r.try_publish(&d.publisher, &next).is_err());
    assert!(r.try_pause_feed(&1, &d.owner).is_err());
    assert!(r.try_set_emergency(&true).is_err());
    assert!(r.try_update_feed(&1, &1, &d.rule).is_err());
    let pair = vec![&d.env, d.rule.clone(), d.rule.clone()];
    assert!(r
        .try_create_group(&d.owner, &symbol_short!("basket"), &pair)
        .is_err());
    assert_eq!(r.feed_count(), 1);
    assert!(d.consumer().try_settle(&d.order).is_err());
    assert_eq!(r.get_latest(&1), Some(d.reading.clone()));
    d.unpaid()
}

#[test]
fn stale_future_invalid_and_replayed_observations_fail() {
    use OracleError::*;
    let d = Demo::new();
    let r = d.registry();
    assert_eq!(
        r.try_publish(&d.owner, &d.reading),
        Err(Ok(WrongPublisher.into()))
    );
    for (bad, error) in [
        (
            Reading {
                observed_at: NOW + 1,
                ..d.reading.clone()
            },
            InvalidTime,
        ),
        (
            Reading {
                observed_at: NOW - 601,
                ..d.reading.clone()
            },
            InvalidTime,
        ),
        (
            Reading {
                end_day: 20999,
                ..d.reading.clone()
            },
            InvalidPeriod,
        ),
        (
            Reading {
                evidence: BytesN::from_array(&d.env, &[0; 32]),
                ..d.reading.clone()
            },
            MissingEvidence,
        ),
        (
            Reading {
                value: 10001,
                ..d.reading.clone()
            },
            OutOfRange,
        ),
        (
            Reading {
                seq: 2,
                ..d.reading.clone()
            },
            WrongSequence,
        ),
        (
            Reading {
                version: 2,
                ..d.reading.clone()
            },
            WrongVersion,
        ),
    ] {
        assert_eq!(r.try_publish(&d.publisher, &bad), Err(Ok(error.into())));
    }
    assert_eq!(r.get_latest(&1), None);
    d.publish();
    assert_eq!(
        r.try_publish(&d.publisher, &d.reading),
        Err(Ok(WrongSequence.into()))
    );
    let next = Reading {
        seq: 2,
        ..d.reading.clone()
    };
    assert_eq!(
        r.try_publish(&d.publisher, &next),
        Err(Ok(InvalidTime.into()))
    );
    let jump = Reading {
        observed_at: NOW,
        value: 6731,
        ..next
    };
    assert_eq!(
        r.try_publish(&d.publisher, &jump),
        Err(Ok(ExcessiveChange.into()))
    );
    assert_eq!(r.get_latest(&1), Some(d.reading.clone()));
}

#[test]
fn batches_are_atomic_and_keep_independent_histories() {
    let d = Demo::new();
    let r = d.registry();
    let alt = Rule {
        category: symbol_short!("ltl"),
        ..d.rule.clone()
    };
    let second = r.register_feed(&d.owner, &alt);
    let other = Reading {
        feed_id: second,
        value: 4082,
        ..d.reading.clone()
    };
    let bad = Reading {
        seq: 3,
        ..other.clone()
    };
    assert_eq!(
        r.try_publish_batch(&d.publisher, &vec![&d.env, d.reading.clone(), bad]),
        Err(Ok(OracleError::WrongSequence.into()))
    );
    assert_eq!(r.get_history(&1, &1), None);
    r.publish_batch(
        &d.publisher,
        &vec![&d.env, d.reading.clone(), other.clone()],
    );
    assert_eq!(r.get_latest(&second), Some(other));
    r.publish(
        &d.publisher,
        &Reading {
            seq: 2,
            value: 6250,
            observed_at: NOW,
            ..d.reading.clone()
        },
    );
    assert_eq!(r.get_history(&1, &1), Some(d.reading.clone()));
    assert_eq!(r.get_latest(&1).unwrap().value, 6250);
}

#[test]
fn pause_requires_fresh_data_and_preserves_history() {
    let d = Demo::new();
    let r = d.registry();
    d.publish();
    r.pause_feed(&1, &d.publisher);
    d.reject(&d.order, PaymentError::Unavailable);
    assert_eq!(
        r.try_publish(&d.publisher, &d.reading),
        Err(Ok(OracleError::Paused.into()))
    );
    r.resume_feed(&1);
    assert_eq!(r.get_latest(&1), None);
    assert_eq!(r.get_history(&1, &1), Some(d.reading.clone()));
    r.publish(
        &d.publisher,
        &Reading {
            seq: 2,
            observed_at: NOW,
            ..d.reading.clone()
        },
    );
    d.reject(&d.order, PaymentError::ReadingChanged);
    r.set_emergency(&true);
    assert_eq!(r.get_latest(&1), None);
    r.set_emergency(&false);
    assert_eq!(r.get_latest(&1).unwrap().seq, 2);
}

#[test]
fn version_pins_publisher_rule_and_units() {
    let d = Demo::new();
    d.publish();
    let r = d.registry();
    let rule = Rule {
        unit: symbol_short!("USD"),
        publisher: d.owner.clone(),
        ..d.rule.clone()
    };
    assert_eq!(r.update_feed(&1, &1, &rule), 2);
    assert_eq!(r.get_rule(&1, &1), Some(d.rule.clone()));
    assert_eq!(r.get_latest(&1), None);
    let next = Reading {
        version: 2,
        seq: 2,
        observed_at: NOW,
        ..d.reading.clone()
    };
    assert_eq!(
        r.try_publish(&d.publisher, &next),
        Err(Ok(OracleError::WrongPublisher.into()))
    );
    r.publish(&d.owner, &next);
    d.reject(&d.order, PaymentError::RuleChanged);
    d.reject(
        &Order {
            version: 2,
            seq: 2,
            ..d.order.clone()
        },
        PaymentError::WrongUnit,
    );
}

#[test]
fn invalid_orders_never_move_funds() {
    use PaymentError::*;
    let d = Demo::new();
    d.publish();
    for (bad, error) in [
        (
            Order {
                category: symbol_short!("ltl"),
                ..d.order.clone()
            },
            WrongCategory,
        ),
        (
            Order {
                service_day: 20999,
                ..d.order.clone()
            },
            OutsidePeriod,
        ),
        (
            Order {
                service_day: 21007,
                ..d.order.clone()
            },
            OutsidePeriod,
        ),
        (
            Order {
                cap: 622 * UNIT,
                ..d.order.clone()
            },
            OverCap,
        ),
        (
            Order {
                rule_hash: BytesN::from_array(&d.env, &[9; 32]),
                ..d.order.clone()
            },
            RuleChanged,
        ),
        (
            Order {
                expires_at: NOW - 1,
                ..d.order.clone()
            },
            Expired,
        ),
        (
            Order {
                base: i128::MAX,
                ..d.order.clone()
            },
            Overflow,
        ),
        (
            Order {
                base: 0,
                ..d.order.clone()
            },
            InvalidOrder,
        ),
    ] {
        d.reject(&bad, error)
    }
    d.env.ledger().set_timestamp(NOW + 291);
    d.reject(&d.order, Stale);
    d.env.ledger().set_timestamp(NOW + 591);
    d.reject(&d.order, Unavailable);
}

#[test]
fn failed_transfer_rolls_back_receipt() {
    let d = Demo::new();
    d.publish();
    let order = Order {
        base: 4000 * UNIT,
        cap: 3000 * UNIT,
        ..d.order.clone()
    };
    assert!(d.consumer().try_settle(&order).is_err());
    d.unpaid();
    assert_eq!(d.consumer().settle(&d.order), 623 * UNIT);
}

#[test]
fn named_templates_are_idempotent_scoped_and_atomic() {
    use datarelay_registry::FeedSpec;
    let d = Demo::new();
    let r = d.registry();
    let name = symbol_short!("fuel");
    let spec = FeedSpec {
        name: name.clone(),
        rule: d.rule.clone(),
    };
    let items = vec![&d.env, spec.clone()];
    d.env.mock_auths(&[]);
    assert!(r.try_install_feeds(&d.owner, &items).is_err());
    d.env.mock_all_auths();
    let ids = r.install_feeds(&d.owner, &items);
    let id = ids.first().unwrap();
    r.publish(
        &d.publisher,
        &Reading {
            feed_id: id,
            ..d.reading.clone()
        },
    );
    assert_eq!(r.install_feeds(&d.owner, &items), ids);
    assert_eq!(r.get_feed(&id).seq, 1);
    assert_eq!(r.feed_id(&d.owner, &name), Some(id));
    assert_ne!(r.install_feeds(&d.publisher, &items), ids);
    let second = FeedSpec {
        name: symbol_short!("other"),
        ..spec.clone()
    };
    let mut changed = spec.clone();
    changed.rule.max_age += 5;
    let conflict = Err(Ok(OracleError::TemplateConflict.into()));
    assert_eq!(
        r.try_install_feeds(&d.owner, &vec![&d.env, second.clone(), changed]),
        conflict
    );
    assert_eq!(r.feed_id(&d.owner, &second.name), None);
    assert_eq!(
        r.try_install_feeds(&d.owner, &vec![&d.env, spec.clone(), spec]),
        conflict
    );
    assert_eq!(
        r.try_install_feeds(&d.owner, &vec![&d.env]),
        Err(Ok(OracleError::InvalidBatch.into()))
    );
}

#[test]
fn admin_change_requires_an_offer_and_an_authorized_successor() {
    let d = Demo::new();
    let r = d.registry();
    let old = r.admin();
    let successor = Address::generate(&d.env);
    assert!(r.try_accept_admin().is_err());
    d.env.mock_auths(&[]);
    assert!(r.try_offer_admin(&successor, &1000).is_err());
    d.env.mock_all_auths();
    r.offer_admin(&successor, &1000);
    assert_eq!(r.admin(), old);
    d.env.mock_auths(&[]);
    assert!(r.try_accept_admin().is_err());
    d.env.mock_all_auths();
    r.accept_admin();
    assert_eq!(r.admin(), successor);
    assert_eq!(r.get_feed(&1).owner, d.owner);
    assert!(r.try_accept_admin().is_err());
}

#[test]
fn shared_rejections_keep_their_contract_codes() {
    use Rejection::*;
    for reason in [
        AlreadyPaid,
        InvalidOrder,
        WrongCategory,
        Unavailable,
        Stale,
        OutsidePeriod,
        InvalidRate,
        OverCap,
        Overflow,
    ] {
        assert_eq!(PaymentError::from(reason) as u32, reason as u32);
    }
    assert_eq!(OracleError::OutOfRange as u32, OutOfRange as u32);
    assert_eq!(OracleError::ExcessiveChange as u32, ExcessiveChange as u32);
}

#[test]
fn an_order_uses_the_rate_of_its_service_day() {
    let d = Demo::new();
    let r = d.registry();
    d.publish();
    // The source announces the following week while the first one is still running.
    let next_week = Reading {
        seq: 2,
        value: 6300,
        observed_at: NOW,
        start_day: 21007,
        end_day: 21013,
        ..d.reading.clone()
    };
    r.publish(&d.publisher, &next_week);
    assert_eq!(r.get_latest(&1), Some(next_week.clone()));
    assert_eq!(r.get_for_day(&1, &21006), Some(d.reading.clone()));
    assert_eq!(r.get_for_day(&1, &21007), Some(next_week));
    assert_eq!(r.get_for_day(&1, &21014), None);

    let c = d.consumer();
    let later = Order {
        id: 43,
        service_day: 21007,
        seq: 2,
        ..d.order.clone()
    };
    d.reject(
        &Order {
            seq: 1,
            ..later.clone()
        },
        PaymentError::ReadingChanged,
    );
    assert_eq!(c.settle(&d.order), 623 * UNIT);
    assert_eq!(c.settle(&later), 630 * UNIT);
}

#[test]
fn a_correction_replaces_the_rate_of_its_period() {
    let d = Demo::new();
    let r = d.registry();
    d.publish();
    let fixed = Reading {
        seq: 2,
        value: 6200,
        observed_at: NOW,
        ..d.reading.clone()
    };
    r.publish(&d.publisher, &fixed);
    d.reject(&d.order, PaymentError::ReadingChanged);
    assert_eq!(r.get_for_day(&1, &21002), Some(fixed));
    let order = Order {
        seq: 2,
        ..d.order.clone()
    };
    assert_eq!(d.consumer().settle(&order), 620 * UNIT);
}

#[test]
fn earlier_rates_need_a_live_feed_and_the_same_rule() {
    let d = Demo::new();
    let r = d.registry();
    d.publish();
    d.env.ledger().set_timestamp(NOW + 591);
    assert_eq!(r.get_for_day(&1, &21002), None);
    d.env.ledger().set_timestamp(NOW);
    assert!(r.get_for_day(&1, &21002).is_some());
    r.update_feed(&1, &1, &d.rule);
    let next = Reading {
        version: 2,
        seq: 2,
        observed_at: NOW,
        start_day: 21007,
        end_day: 21013,
        ..d.reading.clone()
    };
    r.publish(&d.publisher, &next);
    assert_eq!(r.get_for_day(&1, &21002), None);
}

#[test]
fn only_the_most_recent_periods_stay_payable() {
    let d = Demo::new();
    let r = d.registry();
    for week in 0..13u32 {
        r.publish(
            &d.publisher,
            &Reading {
                seq: u64::from(week) + 1,
                observed_at: NOW - 100 + u64::from(week),
                start_day: 21000 + week * 7,
                end_day: 21006 + week * 7,
                ..d.reading.clone()
            },
        );
    }
    assert_eq!(r.get_for_day(&1, &21000), None);
    assert_eq!(r.get_for_day(&1, &21007).unwrap().seq, 2);
    assert_eq!(r.get_for_day(&1, &21084).unwrap().seq, 13);
}

#[test]
fn writes_keep_contracts_and_data_alive_for_weeks() {
    use datarelay_registry::Key;
    use soroban_sdk::testutils::storage::{Instance, Persistent};
    const DAY: u32 = 17_280;
    let d = Demo::new();
    d.publish();
    d.consumer().settle(&d.order);
    for contract in [&d.registry, &d.consumer] {
        let left = d
            .env
            .as_contract(contract, || d.env.storage().instance().get_ttl());
        assert!(left >= 15 * DAY);
    }
    d.env.as_contract(&d.registry, || {
        for key in [Key::Feed(1), Key::Record(1, 1), Key::Periods(1)] {
            assert!(d.env.storage().persistent().get_ttl(&key) >= 15 * DAY);
        }
    });
}

#[test]
fn a_composite_oracle_reads_its_members_together() {
    let d = Demo::new();
    let r = d.registry();
    let other = Rule {
        category: symbol_short!("ltl"),
        rule_hash: BytesN::from_array(&d.env, &[5; 32]),
        ..d.rule.clone()
    };
    let name = symbol_short!("basket");
    let id = r.create_group(
        &d.owner,
        &name,
        &vec![&d.env, d.rule.clone(), other.clone()],
    );
    let group = r.get_group(&id);
    assert_eq!((id, r.group_count()), (1, 1));
    assert_eq!((group.owner, group.name), (d.owner.clone(), name.clone()));
    assert_eq!(group.feeds, vec![&d.env, 2, 3]);
    assert_eq!(r.get_feed(&3).rule, other);
    assert_eq!(r.get_group_latest(&id), vec![&d.env, None, None]);

    let first = Reading {
        feed_id: 2,
        ..d.reading.clone()
    };
    let second = Reading {
        feed_id: 3,
        value: 4082,
        ..d.reading.clone()
    };
    r.publish_batch(&d.publisher, &vec![&d.env, first.clone(), second.clone()]);
    assert_eq!(
        r.get_group_latest(&id),
        vec![&d.env, Some(first.clone()), Some(second)]
    );
    // One member that stops leaves a gap. The others stay readable.
    r.pause_feed(&3, &d.owner);
    assert_eq!(r.get_group_latest(&id), vec![&d.env, Some(first), None]);

    let one = vec![&d.env, d.rule.clone()];
    assert_eq!(
        r.try_create_group(&d.owner, &name, &one),
        Err(Ok(OracleError::InvalidBatch.into()))
    );
    let bad = Rule {
        max_age: 0,
        ..d.rule.clone()
    };
    assert!(r
        .try_create_group(&d.owner, &name, &vec![&d.env, d.rule.clone(), bad])
        .is_err());
    assert_eq!((r.feed_count(), r.group_count()), (3, 1));
    assert_eq!(
        r.try_get_group(&2),
        Err(Ok(OracleError::UnknownGroup.into()))
    );
}
