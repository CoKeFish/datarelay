//! The rules that decide whether a reading is publishable and what an order owes.
//!
//! The Soroban contracts and the browser playground both call this crate, so a
//! simulated order and a settled one can never follow different arithmetic.
//! Everything here is pure. Callers own storage, signatures and token transfers.
#![no_std]

/// A rate of 100.00% in hundredths of a percent.
pub const FULL_RATE: i128 = 10_000;

/// Why a reading or an order was refused. The numbers are the public contract
/// error codes: below 100 for the registry, from 101 for the freight consumer.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Rejection {
    OutOfRange = 9,
    ExcessiveChange = 10,
    AlreadyPaid = 101,
    InvalidOrder = 102,
    WrongCategory = 105,
    Unavailable = 107,
    Stale = 109,
    OutsidePeriod = 110,
    InvalidRate = 111,
    OverCap = 112,
    Overflow = 113,
}

/// Publication limits in the scale of the feed.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    pub min: i128,
    pub max: i128,
    pub max_delta: i128,
}

/// `previous` is the last accepted value under the same rule version.
pub fn check_reading(
    value: i128,
    previous: Option<i128>,
    limits: &Limits,
) -> Result<(), Rejection> {
    if value < limits.min || value > limits.max {
        return Err(Rejection::OutOfRange);
    }
    match previous {
        Some(old) if value.abs_diff(old) > limits.max_delta.max(0) as u128 => {
            Err(Rejection::ExcessiveChange)
        }
        _ => Ok(()),
    }
}

/// A published percentage. Days count from 1970-01-01 and both ends are included.
/// `checked_at` is the last time the source was read, which can be later than the
/// reading itself: a rate stays valid for its period after the source moves on.
#[derive(Clone, Copy, Debug)]
pub struct Rate {
    pub value: i128,
    pub checked_at: u64,
    pub start_day: u32,
    pub end_day: u32,
}

/// What the payer agreed to. Amounts are in the smallest unit of the token.
#[derive(Clone, Copy, Debug)]
pub struct Terms {
    pub base: i128,
    pub cap: i128,
    pub service_day: u32,
    pub max_age: u64,
}

impl Terms {
    pub fn check(&self) -> Result<(), Rejection> {
        if self.base <= 0 || self.cap <= 0 || self.max_age == 0 {
            return Err(Rejection::InvalidOrder);
        }
        Ok(())
    }
}

/// Surcharge owed for an order, rounded down to the smallest unit of the token.
pub fn surcharge(rate: &Rate, terms: &Terms, now: u64) -> Result<i128, Rejection> {
    terms.check()?;
    match now.checked_sub(rate.checked_at) {
        Some(age) if age <= terms.max_age => {}
        _ => return Err(Rejection::Stale),
    }
    if rate.start_day == 0 || !(rate.start_day..=rate.end_day).contains(&terms.service_day) {
        return Err(Rejection::OutsidePeriod);
    }
    if !(0..=FULL_RATE).contains(&rate.value) {
        return Err(Rejection::InvalidRate);
    }
    let amount = terms
        .base
        .checked_mul(rate.value)
        .ok_or(Rejection::Overflow)?
        / FULL_RATE;
    if amount == 0 {
        return Err(Rejection::InvalidRate);
    }
    if amount > terms.cap {
        return Err(Rejection::OverCap);
    }
    Ok(amount)
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: Rate = Rate {
        value: 6230,
        checked_at: 1_000,
        start_day: 16,
        end_day: 22,
    };
    const TERMS: Terms = Terms {
        base: 1_000,
        cap: 1_000,
        service_day: 16,
        max_age: 600,
    };

    #[test]
    fn both_period_ends_apply_and_amounts_round_down() {
        for service_day in [16, 22] {
            let terms = Terms {
                service_day,
                ..TERMS
            };
            assert_eq!(surcharge(&RATE, &terms, 1_600), Ok(623));
        }
        assert_eq!(surcharge(&RATE, &Terms { base: 10, ..TERMS }, 1_000), Ok(6));
    }

    #[test]
    fn every_unsuitable_order_is_refused() {
        use Rejection::*;
        let cases = [
            (RATE, Terms { base: 0, ..TERMS }, 1_000, InvalidOrder),
            (RATE, Terms { cap: 0, ..TERMS }, 1_000, InvalidOrder),
            (
                RATE,
                Terms {
                    max_age: 0,
                    ..TERMS
                },
                1_000,
                InvalidOrder,
            ),
            (RATE, TERMS, 999, Stale),
            (RATE, TERMS, 1_601, Stale),
            (
                RATE,
                Terms {
                    service_day: 15,
                    ..TERMS
                },
                1_000,
                OutsidePeriod,
            ),
            (
                RATE,
                Terms {
                    service_day: 23,
                    ..TERMS
                },
                1_000,
                OutsidePeriod,
            ),
            (
                Rate {
                    start_day: 0,
                    ..RATE
                },
                TERMS,
                1_000,
                OutsidePeriod,
            ),
            (
                Rate {
                    value: 10_001,
                    ..RATE
                },
                TERMS,
                1_000,
                InvalidRate,
            ),
            (RATE, Terms { base: 1, ..TERMS }, 1_000, InvalidRate),
            (RATE, Terms { cap: 622, ..TERMS }, 1_000, OverCap),
            (
                RATE,
                Terms {
                    base: i128::MAX,
                    ..TERMS
                },
                1_000,
                Overflow,
            ),
        ];
        for (rate, terms, now, expected) in cases {
            assert_eq!(surcharge(&rate, &terms, now), Err(expected));
        }
    }

    #[test]
    fn readings_respect_range_and_largest_change() {
        let limits = Limits {
            min: -100,
            max: 100,
            max_delta: 20,
        };
        assert_eq!(check_reading(-100, None, &limits), Ok(()));
        assert_eq!(check_reading(10, Some(-10), &limits), Ok(()));
        assert_eq!(
            check_reading(11, Some(-10), &limits),
            Err(Rejection::ExcessiveChange)
        );
        assert_eq!(
            check_reading(101, None, &limits),
            Err(Rejection::OutOfRange)
        );
        let wide = Limits {
            min: i128::MIN,
            max: i128::MAX,
            max_delta: i128::MAX,
        };
        assert_eq!(
            check_reading(i128::MAX, Some(i128::MIN), &wide),
            Err(Rejection::ExcessiveChange)
        );
    }
}
