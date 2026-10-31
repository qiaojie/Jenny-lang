// Rust `core::str` Sub-Slice Window Equivalent Baseline (`std::str::str_view`)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StrError {
    InvalidBounds,
    SliceOutOfRange,
    EmptySlice,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StrSliceView {
    pub start: isize,
    pub len: isize,
    pub source_cap: isize,
}

impl StrSliceView {
    pub fn from_bounds(start: isize, len: isize, source_cap: isize) -> Result<Self, StrError> {
        if source_cap < 0 || start < 0 || len < 0 {
            return Err(StrError::InvalidBounds);
        }
        if start + len > source_cap {
            return Err(StrError::SliceOutOfRange);
        }
        Ok(Self {
            start,
            len,
            source_cap,
        })
    }

    pub fn len(&self) -> isize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn end_offset(&self) -> isize {
        self.start + self.len
    }

    pub fn advance(&mut self, count: isize) -> Result<isize, StrError> {
        if count < 0 || count > self.len {
            return Err(StrError::SliceOutOfRange);
        }
        self.start += count;
        self.len -= count;
        Ok(self.len)
    }

    pub fn truncate_len(&mut self, new_len: isize) -> Result<isize, StrError> {
        if new_len < 0 || new_len > self.len {
            return Err(StrError::SliceOutOfRange);
        }
        self.len = new_len;
        Ok(self.len)
    }

    pub fn sub_slice(&self, rel_off: isize, sub_len: isize) -> Result<Self, StrError> {
        if rel_off < 0 || sub_len < 0 {
            return Err(StrError::InvalidBounds);
        }
        if rel_off + sub_len > self.len {
            return Err(StrError::SliceOutOfRange);
        }
        Ok(Self {
            start: self.start + rel_off,
            len: sub_len,
            source_cap: self.source_cap,
        })
    }

    pub fn slice_str<'a>(&self, raw: &'a str) -> Result<&'a str, StrError> {
        if (raw.len() as isize) != self.source_cap {
            return Err(StrError::SliceOutOfRange);
        }
        let s = self.start as usize;
        let e = (self.start + self.len) as usize;
        Ok(&raw[s..e])
    }

    pub fn from_str(s: &str) -> Self {
        let n = s.len() as isize;
        Self {
            start: 0,
            len: n,
            source_cap: n,
        }
    }

    pub fn reset_full(&mut self) -> isize {
        self.start = 0;
        self.len = self.source_cap;
        self.len
    }

    pub fn equals_slice(&self, raw: &str, target: &str) -> Result<bool, StrError> {
        let sub = self.slice_str(raw)?;
        Ok(sub == target)
    }

    pub fn starts_with(&self, raw: &str, prefix: &str) -> Result<bool, StrError> {
        let sub = self.slice_str(raw)?;
        Ok(sub.starts_with(prefix))
    }

    pub fn ends_with(&self, raw: &str, suffix: &str) -> Result<bool, StrError> {
        let sub = self.slice_str(raw)?;
        Ok(sub.ends_with(suffix))
    }

    pub fn take_prefix(&mut self, count: isize) -> Result<Self, StrError> {
        if count < 0 || count > self.len {
            return Err(StrError::SliceOutOfRange);
        }
        let head = Self {
            start: self.start,
            len: count,
            source_cap: self.source_cap,
        };
        self.start += count;
        self.len -= count;
        Ok(head)
    }

    pub fn take_suffix(&mut self, count: isize) -> Result<Self, StrError> {
        if count < 0 || count > self.len {
            return Err(StrError::SliceOutOfRange);
        }
        let new_len = self.len - count;
        let tail = Self {
            start: self.start + new_len,
            len: count,
            source_cap: self.source_cap,
        };
        self.len = new_len;
        Ok(tail)
    }

    pub fn to_sso_string(&self, raw: &str) -> Result<String, StrError> {
        let sub = self.slice_str(raw)?;
        Ok(sub.to_string())
    }

    pub fn find_byte(&self, raw: &str, target_byte: i64) -> Result<isize, StrError> {
        if !(0..=255).contains(&target_byte) {
            return Err(StrError::InvalidBounds);
        }
        let sub = self.slice_str(raw)?;
        Ok(sub
            .as_bytes()
            .iter()
            .position(|&b| b as i64 == target_byte)
            .map(|p| p as isize)
            .unwrap_or(-1))
    }

    pub fn trim_ascii(&mut self, raw: &str) -> Result<isize, StrError> {
        if (raw.len() as isize) != self.source_cap {
            return Err(StrError::SliceOutOfRange);
        }
        let bytes = raw.as_bytes();
        while self.len > 0 && bytes[self.start as usize].is_ascii_whitespace() {
            self.start += 1;
            self.len -= 1;
        }
        while self.len > 0 && bytes[(self.start + self.len - 1) as usize].is_ascii_whitespace() {
            self.len -= 1;
        }
        Ok(self.len)
    }

    pub fn parse_i64(&self, raw: &str) -> Result<i64, StrError> {
        if self.len == 0 {
            return Err(StrError::EmptySlice);
        }
        let sub = self.slice_str(raw)?;
        sub.parse::<i64>().map_err(|_| StrError::InvalidBounds)
    }

    pub fn parse_u64(&self, raw: &str) -> Result<i64, StrError> {
        if self.len == 0 {
            return Err(StrError::EmptySlice);
        }
        let sub = self.slice_str(raw)?;
        sub.parse::<u64>()
            .map(|v| v as i64)
            .map_err(|_| StrError::InvalidBounds)
    }

    pub fn eq_ignore_ascii_case(&self, raw: &str, other: &str) -> Result<bool, StrError> {
        let sub = self.slice_str(raw)?;
        Ok(sub.eq_ignore_ascii_case(other))
    }

    pub fn is_valid_utf8(&self, raw: &str) -> Result<bool, StrError> {
        let sub = self.slice_str(raw)?;
        Ok(std::str::from_utf8(sub.as_bytes()).is_ok())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ex_std_strview_01_sub_slice_advance_truncate() {
        let raw = "0123JennyNativeStrSlice456789";
        let mut view = StrSliceView::from_bounds(4, 19, 29).unwrap();
        assert_eq!(view.len(), 19);
        assert!(!view.is_empty());
        assert_eq!(view.end_offset(), 23);

        let extracted = view.slice_str(raw).unwrap();
        assert_eq!(extracted.len(), 19);
        assert_eq!(extracted.as_bytes()[0], 74);
        assert_eq!(extracted, "JennyNativeStrSlice");

        let sub = view.sub_slice(5, 6).unwrap();
        assert_eq!(sub.start, 9);
        assert_eq!(sub.len, 6);
        assert_eq!(sub.end_offset(), 15);
        let sub_s = sub.slice_str(raw).unwrap();
        assert_eq!(sub_s, "Native");

        assert_eq!(view.advance(5).unwrap(), 14);
        assert_eq!(view.start, 9);
        assert_eq!(view.truncate_len(6).unwrap(), 6);
        assert_eq!(view.end_offset(), 15);
        assert_eq!(view.slice_str(raw).unwrap(), "Native");
    }

    #[test]
    fn ex_std_strview_02_reject_oob() {
        assert_eq!(StrSliceView::from_bounds(50, 20, 64), Err(StrError::SliceOutOfRange));
        assert_eq!(StrSliceView::from_bounds(-1, 10, 64), Err(StrError::InvalidBounds));

        let mut view = StrSliceView::from_bounds(0, 12, 32).unwrap();
        assert_eq!(view.advance(13), Err(StrError::SliceOutOfRange));
        assert_eq!(view.sub_slice(8, 6), Err(StrError::SliceOutOfRange));
        assert_eq!(view.truncate_len(15), Err(StrError::SliceOutOfRange));
    }

    #[test]
    fn ex_std_strview_03_stage2_methods() {
        let raw = "https://jenny.lang/std";
        let mut v = StrSliceView::from_str(raw);
        assert_eq!(v.len(), 22);
        assert!(v.starts_with(raw, "https://").unwrap());
        assert!(v.ends_with(raw, "/std").unwrap());
        assert!(!v.starts_with(raw, "http://").unwrap());

        let proto = v.take_prefix(8).unwrap();
        assert!(proto.equals_slice(raw, "https://").unwrap());
        let tail = v.take_suffix(4).unwrap();
        assert!(tail.equals_slice(raw, "/std").unwrap());
        assert!(v.equals_slice(raw, "jenny.lang").unwrap());

        let host_sso = v.to_sso_string(raw).unwrap();
        assert_eq!(host_sso, "jenny.lang");

        assert_eq!(v.reset_full(), 22);
        assert!(v.equals_slice(raw, "https://jenny.lang/std").unwrap());
    }
}

