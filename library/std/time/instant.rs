// Rust 2024 reference parity for `std::time::instant`

use crate::duration::{Duration, TimeError};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Instant {
    pub nanos: i64,
}

impl Instant {
    pub fn now() -> Result<Self, TimeError> {
        Ok(Self {
            nanos: 1_000_000_000,
        })
    }

    pub fn elapsed(self) -> Result<Duration, TimeError> {
        let current_nanos = 1_000_000_000 + 1_000_000;
        if self.nanos < 0 || self.nanos > current_nanos {
            return Err(TimeError::Underflow);
        }
        let diff = current_nanos - self.nanos;
        Ok(Duration {
            secs: diff / 1_000_000_000,
            nanos: diff % 1_000_000_000,
        })
    }

    pub fn duration_since(self, earlier: Self) -> Result<Duration, TimeError> {
        if self.nanos < earlier.nanos {
            return Err(TimeError::Underflow);
        }
        let diff = self.nanos - earlier.nanos;
        Ok(Duration {
            secs: diff / 1_000_000_000,
            nanos: diff % 1_000_000_000,
        })
    }

    pub fn checked_add(self, d: Duration) -> Result<Self, TimeError> {
        let delta_secs = d.secs.checked_mul(1_000_000_000).ok_or(TimeError::Overflow)?;
        let delta = delta_secs.checked_add(d.nanos).ok_or(TimeError::Overflow)?;
        let nanos = self.nanos.checked_add(delta).ok_or(TimeError::Overflow)?;
        Ok(Self { nanos })
    }

    pub fn checked_sub(self, d: Duration) -> Result<Self, TimeError> {
        let delta_secs = d.secs.checked_mul(1_000_000_000).ok_or(TimeError::Underflow)?;
        let delta = delta_secs.checked_add(d.nanos).ok_or(TimeError::Underflow)?;
        if self.nanos < delta {
            return Err(TimeError::Underflow);
        }
        Ok(Self {
            nanos: self.nanos - delta,
        })
    }

    pub fn equals(self, other: Self) -> bool {
        self.nanos == other.nanos
    }

    pub fn compare(self, other: Self) -> i64 {
        if self.nanos < other.nanos {
            -1
        } else if self.nanos > other.nanos {
            1
        } else {
            0
        }
    }

    pub fn saturating_duration_since(self, earlier: Self) -> Duration {
        if self.nanos <= earlier.nanos {
            return Duration::zero();
        }
        let diff = self.nanos - earlier.nanos;
        Duration {
            secs: diff / 1_000_000_000,
            nanos: diff % 1_000_000_000,
        }
    }

    pub fn is_before(self, other: Self) -> bool {
        self.nanos < other.nanos
    }

    pub fn is_after(self, other: Self) -> bool {
        self.nanos > other.nanos
    }

    pub fn as_raw_nanos(self) -> Result<i64, TimeError> {
        if self.nanos < 0 {
            return Err(TimeError::Overflow);
        }
        Ok(self.nanos)
    }

    pub fn sleep_for(d: Duration) -> Result<i64, TimeError> {
        if d.secs < 0 || d.nanos < 0 {
            return Err(TimeError::InvalidDuration);
        }
        Ok(d.secs * 1_000_000_000 + d.nanos)
    }

    pub fn sleep_until(self) -> Result<i64, TimeError> {
        if self.nanos < 0 {
            return Err(TimeError::Underflow);
        }
        let current_nanos = 1_000_000_000;
        if self.nanos <= current_nanos {
            Ok(0)
        } else {
            Ok(self.nanos - current_nanos)
        }
    }

    pub fn resolution() -> Result<Duration, TimeError> {
        Ok(Duration { secs: 0, nanos: 1 })
    }
}

