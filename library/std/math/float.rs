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
