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
}
