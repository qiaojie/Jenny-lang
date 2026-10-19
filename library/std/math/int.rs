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

#[inline]
pub fn max(a: i64, b: i64) -> i64 {
    if a >= b {
        a
    } else {
        b
    }
}

#[inline]
pub fn clamp(x: i64, lo: i64, hi: i64) -> Result<i64, MathError> {
    if lo > hi {
        return Err(MathError::InvalidRange);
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
pub fn pow(base: i64, exp: i64) -> Result<i64, MathError> {
    if exp < 0 {
        return Err(MathError::NegativeExponent);
    }
    base.checked_pow(exp as u32).ok_or(MathError::Overflow)
}

#[inline]
pub fn gcd(a: i64, b: i64) -> Result<i64, MathError> {
    if a == i64::MIN || b == i64::MIN {
        return Err(MathError::Overflow);
    }
    let mut x = a.abs();
    let mut y = b.abs();
    while y != 0 {
        let r = x % y;
        x = y;
        y = r;
    }
    Ok(x)
}

#[inline]
pub fn lcm(a: i64, b: i64) -> Result<i64, MathError> {
    if a == i64::MIN || b == i64::MIN {
        return Err(MathError::Overflow);
    }
    if a == 0 || b == 0 {
        return Ok(0);
    }
    let g = gcd(a, b)?;
    (a.abs() / g).checked_mul(b.abs()).ok_or(MathError::Overflow)
}

#[inline]
pub fn isqrt(x: i64) -> Result<i64, MathError> {
    if x < 0 {
        return Err(MathError::NegativeInput);
    }
    if x < 2 {
        return Ok(x);
    }
    let mut lo = 1i64;
    let mut hi = x / 2 + 1;
    let mut ans = 1i64;
    while lo <= hi {
        let mid = lo + (hi - lo) / 2;
        if mid <= x / mid {
            ans = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    Ok(ans)
}

#[inline]
pub fn rem_euclid(a: i64, b: i64) -> Result<i64, MathError> {
    if b == 0 {
        return Err(MathError::DivideByZero);
    }
    Ok(a.rem_euclid(b))
}

#[inline]
pub fn div_euclid(a: i64, b: i64) -> Result<i64, MathError> {
    if b == 0 {
        return Err(MathError::DivideByZero);
    }
    Ok(a.div_euclid(b))
}

#[inline]
pub fn leading_zeros(x: i64) -> i64 {
    x.leading_zeros() as i64
}

#[inline]
pub fn trailing_zeros(x: i64) -> i64 {
    x.trailing_zeros() as i64
}

#[inline]
pub fn popcount(x: i64) -> i64 {
    x.count_ones() as i64
}

#[inline]
pub fn rotate_left(x: i64, n: i64) -> i64 {
    let shift = n.rem_euclid(64) as u32;
    x.rotate_left(shift)
}

#[inline]
pub fn rotate_right(x: i64, n: i64) -> i64 {
    let shift = n.rem_euclid(64) as u32;
    x.rotate_right(shift)
}

#[inline]
pub fn checked_pow(base: i64, exp: i64) -> Option<i64> {
    if exp < 0 {
        return None;
    }
    base.checked_pow(exp as u32)
}

