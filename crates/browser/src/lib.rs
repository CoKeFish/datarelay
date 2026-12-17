//! WebAssembly exports of the shared rules. No keys, funds or network access.
//!
//! Results follow one convention: zero or more is a success, and a negative
//! number is the contract error code that Soroban would return.
#![cfg_attr(target_arch = "wasm32", no_std)]

use datarelay_core::{check_reading, surcharge, Limits, Rate, Rejection, Terms};

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const PAID: u32 = 1;
const WRONG_CATEGORY: u32 = 2;
const UNAVAILABLE: u32 = 4;

fn code(reason: Rejection) -> i64 {
    -i64::from(reason as u32)
}

/// `first` is 1 when there is no previous reading to compare with.
#[no_mangle]
pub extern "C" fn validate(
    value: i64,
    previous: i64,
    first: u32,
    min: i64,
    max: i64,
    max_delta: i64,
) -> i64 {
    let limits = Limits {
        min: min.into(),
        max: max.into(),
        max_delta: max_delta.into(),
    };
    let previous = (first == 0).then(|| previous.into());
    check_reading(value.into(), previous, &limits).map_or_else(code, |()| 0)
}

/// The caller reports the facts it keeps outside Rust as `flags`.
#[no_mangle]
#[allow(clippy::too_many_arguments)] // WebAssembly exports only take scalars.
pub extern "C" fn quote(
    base: i64,
    value: i64,
    service_day: u32,
    start_day: u32,
    end_day: u32,
    observed_at: u64,
    now: u64,
    max_age: u64,
    flags: u32,
) -> i64 {
    let terms = Terms {
        base: base.into(),
        cap: base.into(),
        service_day,
        max_age,
    };
    let rate = Rate {
        value: value.into(),
        observed_at,
        start_day,
        end_day,
    };
    // Same order as FreightConsumer, so both name the same first problem.
    let result = if flags & PAID != 0 {
        Err(Rejection::AlreadyPaid)
    } else if let Err(reason) = terms.check() {
        Err(reason)
    } else if flags & WRONG_CATEGORY != 0 {
        Err(Rejection::WrongCategory)
    } else if flags & UNAVAILABLE != 0 {
        Err(Rejection::Unavailable)
    } else {
        surcharge(&rate, &terms, now)
    };
    result.map_or_else(code, |amount| {
        i64::try_from(amount).unwrap_or_else(|_| code(Rejection::Overflow))
    })
}
