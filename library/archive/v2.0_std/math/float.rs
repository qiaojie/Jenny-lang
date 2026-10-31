//! Equivalent Idiomatic Rust Baseline for `std::math::float` (TCR Audit)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MathError {
    InvalidRange,
}

#[inline]
pub fn is_nan(x: f64) -> bool {
    x.is_nan()
}

#[inline]
pub fn is_finite(x: f64) -> bool {
    x.is_finite()
}

#[inline]
pub fn f64_abs(x: f64) -> f64 {
    x.abs()
}

#[inline]
pub fn f64_trunc(x: f64) -> f64 {
    x.trunc()
}

#[inline]
pub fn f64_floor(x: f64) -> f64 {
    x.floor()
}

#[inline]
pub fn f64_ceil(x: f64) -> f64 {
    x.ceil()
}

#[inline]
pub fn f64_round(x: f64) -> f64 {
    x.round()
}

#[inline]
pub fn f64_sqrt(x: f64) -> f64 {
    x.sqrt()
}

#[inline]
pub fn f64_min(a: f64, b: f64) -> f64 {
    a.min(b)
}

#[inline]
pub fn f64_max(a: f64, b: f64) -> f64 {
    a.max(b)
}

#[inline]
pub fn to_bits(x: f64) -> u64 {
    x.to_bits()
}

#[inline]
pub fn from_bits(bits: u64) -> f64 {
    f64::from_bits(bits)
}

#[inline]
pub fn is_infinite(x: f64) -> bool {
    x.is_infinite()
}

#[inline]
pub fn f64_signum(x: f64) -> f64 {
    x.signum()
}

#[inline]
pub fn f64_clamp(x: f64, lo: f64, hi: f64) -> Result<f64, MathError> {
    if lo.is_nan() || hi.is_nan() || lo > hi {
        return Err(MathError::InvalidRange);
    }
    if x.is_nan() {
        return Ok(x);
    }
    if x < lo {
        Ok(lo)
    } else if x > hi {
        Ok(hi)
    } else {
        Ok(x)
    }
}

#[inline]
pub fn f64_copysign(mag: f64, sign: f64) -> f64 {
    mag.copysign(sign)
}

#[inline]
pub fn f64_fract(x: f64) -> f64 {
    x.fract()
}

#[inline]
pub fn total_cmp(a: f64, b: f64) -> i64 {
    match a.total_cmp(&b) {
        std::cmp::Ordering::Less => -1,
        std::cmp::Ordering::Equal => 0,
        std::cmp::Ordering::Greater => 1,
    }
}

#[inline]
pub fn f64_eq_bits(a: f64, b: f64) -> bool {
    a.to_bits() == b.to_bits()
}

#[inline]
pub fn f64_mul_add(a: f64, b: f64, c: f64) -> f64 {
    a.mul_add(b, c)
}

