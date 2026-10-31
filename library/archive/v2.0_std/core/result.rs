// Rust 2024 reference parity for `std::core::result`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResultError {
    UnwrapErr,
    UnwrapOk,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResultI64 {
    pub is_ok_flag: bool,
    pub val_slot: i64,
    pub err_slot: i64,
}

impl ResultI64 {
    pub fn ok(val: i64) -> Self {
        Self { is_ok_flag: true, val_slot: val, err_slot: 0 }
    }

    pub fn err(err_code: i64) -> Self {
        Self { is_ok_flag: false, val_slot: 0, err_slot: err_code }
    }

    pub fn is_ok(self) -> bool {
        self.is_ok_flag
    }

    pub fn is_err(self) -> bool {
        !self.is_ok_flag
    }

    pub fn unwrap(self) -> Result<i64, ResultError> {
        if self.is_ok_flag {
            Ok(self.val_slot)
        } else {
            Err(ResultError::UnwrapErr)
        }
    }

    pub fn unwrap_err(self) -> Result<i64, ResultError> {
        if !self.is_ok_flag {
            Ok(self.err_slot)
        } else {
            Err(ResultError::UnwrapOk)
        }
    }

    pub fn unwrap_or(self, default_val: i64) -> i64 {
        if self.is_ok_flag { self.val_slot } else { default_val }
    }

    pub fn ok_val_or_zero(self) -> i64 {
        if self.is_ok_flag { self.val_slot } else { 0 }
    }

    pub fn or_else_res(self, fallback: Self) -> Self {
        if self.is_ok_flag { self } else { fallback }
    }

    pub fn with_err_code(self, new_err_code: i64) -> Self {
        if self.is_ok_flag {
            self
        } else {
            Self::err(new_err_code)
        }
    }

    pub fn equals(self, other: Self) -> bool {
        if self.is_ok_flag != other.is_ok_flag {
            false
        } else if self.is_ok_flag {
            self.val_slot == other.val_slot
        } else {
            self.err_slot == other.err_slot
        }
    }

    pub fn map(self, f: fn(i64) -> i64) -> Self {
        if self.is_ok_flag {
            Self::ok(f(self.val_slot))
        } else {
            self
        }
    }

    pub fn map_err(self, f: fn(i64) -> i64) -> Self {
        if self.is_ok_flag {
            self
        } else {
            Self::err(f(self.err_slot))
        }
    }

    pub const fn abi_register_words() -> i64 {
        2
    }
}
