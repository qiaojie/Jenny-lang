// Rust 2024 reference parity for `std::core::option`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptionError {
    UnwrapNone,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OptionI64 {
    pub has_val: bool,
    pub raw_val: i64,
}

impl OptionI64 {
    pub fn some(val: i64) -> Self {
        Self { has_val: true, raw_val: val }
    }

    pub fn none() -> Self {
        Self { has_val: false, raw_val: 0 }
    }

    pub fn is_some(self) -> bool {
        self.has_val
    }

    pub fn is_none(self) -> bool {
        !self.has_val
    }

    pub fn unwrap(self) -> Result<i64, OptionError> {
        if self.has_val {
            Ok(self.raw_val)
        } else {
            Err(OptionError::UnwrapNone)
        }
    }

    pub fn unwrap_or(self, default_val: i64) -> i64 {
        if self.has_val { self.raw_val } else { default_val }
    }

    pub fn ok_or(self, _err_code: i64) -> Result<i64, OptionError> {
        if self.has_val {
            Ok(self.raw_val)
        } else {
            Err(OptionError::UnwrapNone)
        }
    }

    pub fn filter_ge(self, min_val: i64) -> Self {
        if self.has_val && self.raw_val >= min_val {
            self
        } else {
            Self::none()
        }
    }

    pub fn or_else_opt(self, fallback: Self) -> Self {
        if self.has_val { self } else { fallback }
    }

    pub fn zip_pair(self, other: Self) -> Result<(i64, i64), OptionError> {
        if self.has_val && other.has_val {
            Ok((self.raw_val, other.raw_val))
        } else {
            Err(OptionError::UnwrapNone)
        }
    }

    pub fn equals(self, other: Self) -> bool {
        (!self.has_val && !other.has_val) || (self.has_val == other.has_val && self.raw_val == other.raw_val)
    }

    pub fn map(self, f: fn(i64) -> i64) -> Self {
        if self.has_val {
            Self::some(f(self.raw_val))
        } else {
            Self::none()
        }
    }

    pub fn and_then(self, f: fn(i64) -> Self) -> Self {
        if self.has_val {
            f(self.raw_val)
        } else {
            Self::none()
        }
    }

    pub const fn niche_sizeof_ptr_opt() -> i64 {
        core::mem::size_of::<Option<core::ptr::NonNull<u8>>>() as i64
    }
}
