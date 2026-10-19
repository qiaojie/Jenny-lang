// Rust reference baseline for std::str::cstr (Stage 1: 8 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CStrError {
    InteriorNul,
    InvalidUtf8,
    OutOfRange,
    MissingNul,
    ForeignPointer,
}

pub struct CString {
    buf: Vec<u8>,
}

pub struct CStr<'a> {
    bytes: &'a [u8],
}

impl<'a> CStr<'a> {
    pub fn interior_nul_pos(s: &str) -> i64 {
        s.as_bytes()
            .iter()
            .position(|&b| b == 0)
            .map(|i| i as i64)
            .unwrap_or(-1)
    }
}

impl CString {
    pub fn from_str_checked(s: &str) -> Result<CString, CStrError> {
        if CStr::interior_nul_pos(s) >= 0 {
            return Err(CStrError::InteriorNul);
        }
        let mut buf = Vec::with_capacity(s.len() + 1);
        buf.extend_from_slice(s.as_bytes());
        buf.push(0);
        Ok(CString { buf })
    }

    pub fn new_empty() -> CString {
        CString { buf: vec![0] }
    }

    pub fn len(&self) -> i64 {
        (self.buf.len() - 1) as i64
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn as_ptr(&self) -> *const u8 {
        self.buf.as_ptr()
    }

    pub fn to_str(&self) -> Result<&str, CStrError> {
        std::str::from_utf8(&self.buf[..self.buf.len() - 1]).map_err(|_| CStrError::InvalidUtf8)
    }

    pub fn drop_cstring(self) -> i64 {
        drop(self);
        0
    }
}
