// Rust 2024 reference parity for `std::core::cmp`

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
        Err(CmpError::InvalidBounds)
    } else {
        Ok(val.clamp(low, high))
    }
}

pub fn abs_diff_i64(a: i64, b: i64) -> i64 {
    if a >= b { a - b } else { b - a }
}

impl Ordering {
    pub fn is_eq(self) -> bool {
        matches!(self, Ordering::Equal)
    }

    pub fn reverse(self) -> Self {
        match self {
            Ordering::Less => Ordering::Greater,
            Ordering::Equal => Ordering::Equal,
            Ordering::Greater => Ordering::Less,
        }
    }
}
