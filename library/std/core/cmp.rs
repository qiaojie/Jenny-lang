// Rust reference baseline for std::core::cmp (Stage 1 + Stage 2: 11 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CmpError {
    InvalidBounds,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ordering {
    Less,
    Equal,
    Greater,
}

pub fn cmp_i64(a: i64, b: i64) -> Ordering {
    if a < b {
        Ordering::Less
    } else if a > b {
        Ordering::Greater
    } else {
        Ordering::Equal
    }
}

pub fn min_i64(a: i64, b: i64) -> i64 {
    a.min(b)
}

pub fn max_i64(a: i64, b: i64) -> i64 {
    a.max(b)
}

pub fn clamp_i64(val: i64, low: i64, high: i64) -> Result<i64, CmpError> {
    if low > high {
        return Err(CmpError::InvalidBounds);
    }
    Ok(val.clamp(low, high))
}

pub fn abs_diff_i64(a: i64, b: i64) -> i64 {
    if a >= b { a - b } else { b - a }
}

pub fn hash_mix_i64(seed: i64, val: i64) -> i64 {
    let mut z = (seed as u64).wrapping_add(val as u64).wrapping_add(0x9E3779B97F4A7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0x5851F42D4C957F2D);
    (z ^ (z >> 31)) as i64
}

impl Ordering {
    pub fn is_eq(self) -> bool {
        self == Ordering::Equal
    }

    pub fn is_lt(self) -> bool {
        self == Ordering::Less
    }

    pub fn is_gt(self) -> bool {
        self == Ordering::Greater
    }

    pub fn reverse(self) -> Ordering {
        match self {
            Ordering::Less => Ordering::Greater,
            Ordering::Equal => Ordering::Equal,
            Ordering::Greater => Ordering::Less,
        }
    }

    pub fn then_with(self, secondary: Ordering) -> Ordering {
        if self != Ordering::Equal { self } else { secondary }
    }
}
