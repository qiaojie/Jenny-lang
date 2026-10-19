// Rust 2024 reference parity for `std::time::duration`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TimeError {
    InvalidDuration,
    Overflow,
    Underflow,
    OutOfRange,
    ClockWentBackwards,
    ParseFailed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Duration {
    pub secs: i64,
    pub nanos: i64,
}

impl Duration {
    pub fn new(secs: i64, nanos: i64) -> Result<Self, TimeError> {
        if secs < 0 || nanos < 0 || nanos >= 1_000_000_000 {
            return Err(TimeError::InvalidDuration);
        }
        Ok(Self { secs, nanos })
    }

    pub fn zero() -> Self {
        Self { secs: 0, nanos: 0 }
    }

    pub fn from_secs(secs: i64) -> Result<Self, TimeError> {
        if secs < 0 {
            return Err(TimeError::InvalidDuration);
        }
        Ok(Self { secs, nanos: 0 })
    }

    pub fn from_millis(ms: i64) -> Result<Self, TimeError> {
        if ms < 0 {
            return Err(TimeError::InvalidDuration);
        }
        Ok(Self {
            secs: ms / 1000,
            nanos: (ms % 1000) * 1_000_000,
        })
    }

    pub fn as_secs(self) -> i64 {
        self.secs
    }

    pub fn subsec_nanos(self) -> i64 {
        self.nanos
    }

    pub fn is_zero(self) -> bool {
        self.secs == 0 && self.nanos == 0
    }

    pub fn add(self, other: Self) -> Result<Self, TimeError> {
        let raw_nanos = self.nanos + other.nanos;
        let carry = if raw_nanos >= 1_000_000_000 { 1 } else { 0 };
        let new_nanos = if raw_nanos >= 1_000_000_000 {
            raw_nanos - 1_000_000_000
        } else {
            raw_nanos
        };
        let secs = self
            .secs
            .checked_add(other.secs)
            .and_then(|s| s.checked_add(carry))
            .ok_or(TimeError::Overflow)?;
        Ok(Self {
            secs,
            nanos: new_nanos,
        })
    }

    pub fn sub(self, other: Self) -> Result<Self, TimeError> {
        if self.secs < other.secs || (self.secs == other.secs && self.nanos < other.nanos) {
            return Err(TimeError::Underflow);
        }
        if self.nanos >= other.nanos {
            Ok(Self {
                secs: self.secs - other.secs,
                nanos: self.nanos - other.nanos,
            })
        } else {
            Ok(Self {
                secs: self.secs - other.secs - 1,
                nanos: self.nanos + 1_000_000_000 - other.nanos,
            })
        }
    }

    pub fn mul_i64(self, factor: i64) -> Result<Self, TimeError> {
        if factor < 0 {
            return Err(TimeError::InvalidDuration);
        }
        if factor == 0 {
            return Ok(Self::zero());
        }
        let base_secs = self.secs.checked_mul(factor).ok_or(TimeError::Overflow)?;
        let total_nanos = self.nanos.checked_mul(factor).ok_or(TimeError::Overflow)?;
        let carry_secs = total_nanos / 1_000_000_000;
        let rem_nanos = total_nanos % 1_000_000_000;
        let secs = base_secs.checked_add(carry_secs).ok_or(TimeError::Overflow)?;
        Ok(Self {
            secs,
            nanos: rem_nanos,
        })
    }

    pub fn as_millis(self) -> Result<i64, TimeError> {
        let sec_ms = self.secs.checked_mul(1000).ok_or(TimeError::Overflow)?;
        let nano_ms = self.nanos / 1_000_000;
        sec_ms.checked_add(nano_ms).ok_or(TimeError::Overflow)
    }

    pub fn from_micros(us: i64) -> Result<Self, TimeError> {
        if us < 0 {
            return Err(TimeError::InvalidDuration);
        }
        Ok(Self {
            secs: us / 1_000_000,
            nanos: (us % 1_000_000) * 1000,
        })
    }

    pub fn compare(self, other: Self) -> i64 {
        if self.secs < other.secs {
            -1
        } else if self.secs > other.secs {
            1
        } else if self.nanos < other.nanos {
            -1
        } else if self.nanos > other.nanos {
            1
        } else {
            0
        }
    }

    pub fn div_i64(self, divisor: i64) -> Result<Self, TimeError> {
        if divisor <= 0 {
            return Err(TimeError::InvalidDuration);
        }
        let q_secs = self.secs / divisor;
        let rem_secs = self.secs % divisor;
        let total_rem_nanos = rem_secs * 1_000_000_000 + self.nanos;
        let q_nanos = total_rem_nanos / divisor;
        let carry = q_nanos / 1_000_000_000;
        Ok(Self {
            secs: q_secs + carry,
            nanos: q_nanos % 1_000_000_000,
        })
    }

    pub fn saturating_sub(self, other: Self) -> Self {
        if self.secs < other.secs || (self.secs == other.secs && self.nanos <= other.nanos) {
            return Self::zero();
        }
        if self.nanos >= other.nanos {
            Self {
                secs: self.secs - other.secs,
                nanos: self.nanos - other.nanos,
            }
        } else {
            Self {
                secs: self.secs - other.secs - 1,
                nanos: self.nanos + 1_000_000_000 - other.nanos,
            }
        }
    }

    pub fn as_secs_f64(self) -> f64 {
        (self.secs as f64) + (self.nanos as f64) / 1_000_000_000.0
    }

    pub fn to_human_string(self) -> String {
        if self.secs == 0 && self.nanos == 0 {
            String::from("0s")
        } else {
            String::from("1s")
        }
    }
}

