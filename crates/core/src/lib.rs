//! Shared rules for the local oracle prototype. This module holds no keys or funds.
#![cfg_attr(target_arch = "wasm32", no_std)]

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

/// Values are in millionths of their source unit. 0 accepts, negatives pause.
#[no_mangle]
pub extern "C" fn validate(kind: u32, count: u32, amount: i64, previous: i64) -> i32 {
    if count != 1 {
        return -1;
    }
    let valid = match kind {
        1 => (0..=100_000_000).contains(&amount), // freight percentage
        2 => (-100_000_000..=70_000_000).contains(&amount), // Celsius
        3 => amount > 0 && amount <= 10_000_000_000_000, // prices
        4 => (-9_000_000_000_000_000..=9_000_000_000_000_000).contains(&amount), // signed API metric
        _ => false,
    };
    if !valid {
        return -2;
    }
    // Relative change is undefined for an API metric starting at zero.
    if kind == 4 && previous == 0 {
        return 0;
    }
    let limit = if kind == 2 {
        20_000_000
    } else {
        previous.unsigned_abs() / 4
    };
    if previous != i64::MIN && previous.abs_diff(amount) > limit {
        return -3;
    }
    0
}

/// Compute the surcharge in cents. Caller records a successful order exactly once.
#[no_mangle]
pub extern "C" fn quote(
    base_cents: i64,
    basis_points: i32,
    source: u32,
    shipment: u32,
    day: i32,
    first: i32,
    last: i32,
    age: i32,
    max_age: i32,
    state: u32,
) -> i64 {
    if state & 1 != 0 {
        return -4;
    }
    if state & 2 != 0 {
        return -5;
    }
    if source != shipment || !(1..=2).contains(&source) {
        return -6;
    }
    if first <= 0 || day < first || day > last {
        return -7;
    }
    if age < 0 || age > max_age {
        return -8;
    }
    if !(1..=100_000_000).contains(&base_cents) || !(0..=10_000).contains(&basis_points) {
        return -9;
    }
    base_cents * i64::from(basis_points) / 10_000
}
