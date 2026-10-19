//! Equivalent Idiomatic Rust Baseline for `std::math::int` (TCR Audit)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MathError {
    Overflow,
    DivideByZero,
    NegativeExponent,
    NegativeInput,
    InvalidRange,
}

#[inline]
pub fn checked_add(a: i64, b: i64) -> Option<i64> {
    a.checked_add(b)
}

#[inline]
pub fn checked_sub(a: i64, b: i64) -> Option<i64> {
    a.checked_sub(b)
}

#[inline]
pub fn checked_mul(a: i64, b: i64) -> Option<i64> {
    a.checked_mul(b)
}

#[inline]
pub fn wrapping_add(a: i64, b: i64) -> i64 {
    a.wrapping_add(b)
}

#[inline]
pub fn wrapping_sub(a: i64, b: i64) -> i64 {
    a.wrapping_sub(b)
}

#[inline]
pub fn wrapping_mul(a: i64, b: i64) -> i64 {
    a.wrapping_mul(b)
}

#[inline]
pub fn saturating_add(a: i64, b: i64) -> i64 {
    a.saturating_add(b)
}

#[inline]
pub fn saturating_sub(a: i64, b: i64) -> i64 {
    a.saturating_sub(b)
}

#[inline]
pub fn saturating_mul(a: i64, b: i64) -> i64 {
    a.saturating_mul(b)
}

#[inline]
pub fn abs(x: i64) -> Result<i64, MathError> {
    if x == i64::MIN {
        return Err(MathError::Overflow);
    }
    Ok(x.abs())
}

#[inline]
pub fn signum(x: i64) -> i64 {
    if x < 0 {
        -1
    } else if x > 0 {
        1
    } else {
        0
    }
}

#[inline]
pub fn min(a: i64, b: i64) -> i64 {
    if a <= b {
        a
    } else {
        b
    }
}
