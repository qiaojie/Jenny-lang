// Rust 2024 reference parity for `std::core::range`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeError {
    InvertedRange,
    EmptyRange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Range {
    pub start: i64,
    pub end_excl: i64,
}

impl Range {
    pub fn half_open(start: i64, end_excl: i64) -> Result<Self, RangeError> {
        if start > end_excl {
            Err(RangeError::InvertedRange)
        } else {
            Ok(Self { start, end_excl })
        }
    }

    pub fn inclusive(start: i64, end_incl: i64) -> Result<Self, RangeError> {
        if start > end_incl || end_incl == i64::MAX {
            Err(RangeError::InvertedRange)
        } else {
            Ok(Self { start, end_excl: end_incl + 1 })
        }
    }

    pub fn len(self) -> i64 {
        self.end_excl - self.start
    }

    pub fn is_empty(self) -> bool {
        self.start == self.end_excl
    }

    pub fn contains(self, val: i64) -> bool {
        val >= self.start && val < self.end_excl
    }

    pub fn clamp_val(self, val: i64) -> Result<i64, RangeError> {
        if self.start >= self.end_excl {
            Err(RangeError::EmptyRange)
        } else if val < self.start {
            Ok(self.start)
        } else if val >= self.end_excl {
            Ok(self.end_excl - 1)
        } else {
            Ok(val)
        }
    }
}
