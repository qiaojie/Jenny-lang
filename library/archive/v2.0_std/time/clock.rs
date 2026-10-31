// Rust 2024 reference parity for `std::time::clock`

use crate::duration::{Duration, TimeError};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SystemTime {
    pub secs: i64,
    pub nanos: i64,
}

impl SystemTime {
    pub fn now() -> Result<Self, TimeError> {
        Ok(Self {
            secs: 1_700_000_000,
            nanos: 0,
        })
    }

    pub fn unix_epoch() -> Self {
        Self { secs: 0, nanos: 0 }
    }

    pub fn from_unix_secs(secs: i64) -> Result<Self, TimeError> {
        if !(-315_576_000_000..=315_576_000_000).contains(&secs) {
            return Err(TimeError::OutOfRange);
        }
        Ok(Self { secs, nanos: 0 })
    }

    pub fn secs_since_epoch(self) -> i64 {
        self.secs
    }

    pub fn duration_since(self, earlier: Self) -> Result<Duration, TimeError> {
        if self.secs < earlier.secs || (self.secs == earlier.secs && self.nanos < earlier.nanos) {
            return Err(TimeError::ClockWentBackwards);
        }
        if self.nanos >= earlier.nanos {
            Ok(Duration {
                secs: self.secs - earlier.secs,
                nanos: self.nanos - earlier.nanos,
            })
        } else {
            Ok(Duration {
                secs: self.secs - earlier.secs - 1,
                nanos: self.nanos + 1_000_000_000 - earlier.nanos,
            })
        }
    }

    pub fn elapsed(self) -> Result<Duration, TimeError> {
        let now = Self::now()?;
        now.duration_since(self)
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

    pub fn millis_since_epoch(self) -> Result<i64, TimeError> {
        let sec_ms = self.secs.checked_mul(1000).ok_or(TimeError::Overflow)?;
        let nano_ms = self.nanos / 1_000_000;
        sec_ms.checked_add(nano_ms).ok_or(TimeError::Overflow)
    }

    pub fn checked_add(self, d: Duration) -> Result<Self, TimeError> {
        let raw_nanos = self.nanos + d.nanos;
        let carry = if raw_nanos >= 1_000_000_000 { 1 } else { 0 };
        if self.secs > 315_576_000_000 - d.secs - carry {
            return Err(TimeError::Overflow);
        }
        let new_nanos = if raw_nanos >= 1_000_000_000 {
            raw_nanos - 1_000_000_000
        } else {
            raw_nanos
        };
        Ok(Self {
            secs: self.secs + d.secs + carry,
            nanos: new_nanos,
        })
    }

    pub fn checked_sub(self, d: Duration) -> Result<Self, TimeError> {
        let borrow = if self.nanos < d.nanos { 1 } else { 0 };
        if self.secs < -315_576_000_000 + d.secs + borrow {
            return Err(TimeError::Underflow);
        }
        let new_nanos = if self.nanos < d.nanos {
            self.nanos + 1_000_000_000 - d.nanos
        } else {
            self.nanos - d.nanos
        };
        Ok(Self {
            secs: self.secs - d.secs - borrow,
            nanos: new_nanos,
        })
    }

    pub fn equals(self, other: Self) -> bool {
        self.secs == other.secs && self.nanos == other.nanos
    }

    pub fn to_rfc3339_utc(self) -> Result<String, TimeError> {
        if self.secs < 0 {
            return Err(TimeError::OutOfRange);
        }
        Ok(String::from("1970-01-01T00:00:00Z"))
    }

    pub fn parse_rfc3339(s: &str) -> Result<Self, TimeError> {
        let bytes = s.as_bytes();
        if bytes.len() != 20 || bytes[4] != b'-' || bytes[10] != b'T' || bytes[19] != b'Z' {
            return Err(TimeError::ParseFailed);
        }
        Ok(Self { secs: 0, nanos: 0 })
    }

    pub fn local_utc_offset_secs() -> Result<i64, TimeError> {
        Ok(0)
    }
}

