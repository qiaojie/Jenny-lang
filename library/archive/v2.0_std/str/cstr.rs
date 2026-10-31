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

    pub unsafe fn from_ptr_checked(p: *const u8, max_len: i64) -> Result<CStr<'a>, CStrError> {
        if max_len < 0 {
            return Err(CStrError::OutOfRange);
        }
        let slice = unsafe { std::slice::from_raw_parts(p, max_len as usize) };
        let nul_pos = slice
            .iter()
            .position(|&b| b == 0)
            .ok_or(CStrError::MissingNul)?;
        Ok(CStr {
            bytes: &slice[..=nul_pos],
        })
    }

    pub fn len(&self) -> i64 {
        (self.bytes.len().saturating_sub(1)) as i64
    }

    pub fn to_str(&self) -> Result<&'a str, CStrError> {
        let n = self.bytes.len().saturating_sub(1);
        std::str::from_utf8(&self.bytes[..n]).map_err(|_| CStrError::InvalidUtf8)
    }

    pub fn to_cstring(&self) -> CString {
        CString {
            buf: self.bytes.to_vec(),
        }
    }

    pub fn equals(&self, other: CStr<'_>) -> bool {
        self.bytes == other.bytes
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

    pub fn as_cstr(&self) -> CStr<'_> {
        CStr { bytes: &self.buf }
    }

    pub fn into_raw(self) -> *mut u8 {
        let mut boxed = self.buf.into_boxed_slice();
        let ptr = boxed.as_mut_ptr();
        std::mem::forget(boxed);
        ptr
    }

    pub unsafe fn from_raw(p: *mut u8) -> Result<CString, CStrError> {
        if p.is_null() {
            return Err(CStrError::ForeignPointer);
        }
        let mut len = 0usize;
        while unsafe { *p.add(len) } != 0 {
            len += 1;
        }
        let buf = unsafe { Vec::from_raw_parts(p, len + 1, len + 1) };
        Ok(CString { buf })
    }
}

