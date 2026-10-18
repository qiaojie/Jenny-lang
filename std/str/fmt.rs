// Rust `core::fmt::Write` / `format!` / Locale Equivalent Baseline (`std::str::fmt`)

use crate::mem::raw_buf::{MemError, RawBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FmtError {
    InvalidCapacity,
    BufferOverflow,
    InvalidHexSpec,
    InvalidPadWidth,
    InvalidBinBits,
    SliceOutOfBounds,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Culture {
    Invariant,
    EnUS,
    DeDE,
    ZhCN,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FmtSpec {
    Dec,
    HexLower,
    HexUpper,
    PadZero,
    Bin,
    GroupedInt,
    Fixed,
    Scientific,
    Currency,
}

impl From<MemError> for FmtError {
    fn from(e: MemError) -> Self {
        match e {
            MemError::CapacityOverflow => FmtError::InvalidCapacity,
            MemError::OutOfBounds | MemError::InvalidCopyRange => FmtError::BufferOverflow,
        }
    }
}

pub fn format_kv_hex(
    key: &str,
    id: i64,
    hex_val: i64,
    hex_digits: isize,
    ok: bool,
) -> Result<String, FmtError> {
    if !(0..=4_294_967_295).contains(&hex_val) || !(1..=8).contains(&hex_digits) {
        return Err(FmtError::InvalidHexSpec);
    }
    let mut fb = FmtBuffer::with_capacity(128)?;
    fb.put_str(key)?;
    fb.put_str("=")?;
    fb.put_i64(id)?;
    fb.put_str(",hex=0x")?;
    fb.put_hex_u32(hex_val, hex_digits)?;
    fb.put_str(",ok=")?;
    fb.put_bool(ok)?;
    let out = fb.to_sso_string();
    fb.drop_fmt();
    Ok(out)
}

pub fn format_grouped_amount(culture: Culture, prefix: &str, amount: i64, unit: &str) -> String {
    let mut fb = FmtBuffer::with_capacity(128).unwrap();
    fb.put_str(prefix).unwrap();
    fb.put_grouped_i64(amount, culture).unwrap();
    fb.put_str(unit).unwrap();
    let out = fb.to_sso_string();
    fb.drop_fmt();
    out
}

pub struct FmtBuffer {
    buf: RawBuf,
    len: isize,
    cap: isize,
    arena_mark: isize,
}

impl FmtBuffer {
    pub fn in_arena(cap: isize) -> Result<Self, FmtError> {
        if !(0..=16_384).contains(&cap) {
            return Err(FmtError::InvalidCapacity);
        }
        let buf = RawBuf::new(cap)?;
        Ok(Self {
            buf,
            len: 0,
            cap,
            arena_mark: 0,
        })
    }

    pub fn with_capacity(cap: isize) -> Result<Self, FmtError> {
        if !(0..=1_048_576).contains(&cap) {
            return Err(FmtError::InvalidCapacity);
        }
        let buf = RawBuf::new(cap)?;
        Ok(Self {
            buf,
            len: 0,
            cap,
            arena_mark: -1,
        })
    }

    pub fn len(&self) -> isize {
        self.len
    }

    pub fn capacity(&self) -> isize {
        self.cap
    }

    pub fn clear(&mut self) -> isize {
        self.len = 0;
        0
    }

    pub fn put_str(&mut self, s: &str) -> Result<isize, FmtError> {
        let slen = s.len() as isize;
        if self.len + slen > self.cap {
            return Err(FmtError::BufferOverflow);
        }
        for (i, &b) in s.as_bytes().iter().enumerate() {
            self.buf.write_at(self.len + (i as isize), b as i64)?;
        }
        self.len += slen;
        Ok(self.len)
    }

    pub fn put_i64(&mut self, val: i64) -> Result<isize, FmtError> {
        if self.len + 21 > self.cap {
            return Err(FmtError::BufferOverflow);
        }
        if val == 0 {
            self.buf.write_at(self.len, b'0' as i64)?;
            self.len += 1;
            return Ok(self.len);
        }
        let neg = val < 0;
        let mut mag: u64 = if neg {
            (0u64).wrapping_sub(val as u64)
        } else {
            val as u64
        };
        let mut tmp = [0u8; 24];
        let mut n = 0usize;
        while mag > 0 {
            tmp[n] = b'0' + ((mag % 10) as u8);
            mag /= 10;
            n += 1;
        }
        if neg {
            self.buf.write_at(self.len, b'-' as i64)?;
            self.len += 1;
        }
        while n > 0 {
            n -= 1;
            self.buf.write_at(self.len, tmp[n] as i64)?;
            self.len += 1;
        }
        Ok(self.len)
    }

    pub fn put_hex_u32(&mut self, val: i64, digits: isize) -> Result<isize, FmtError> {
        if !(0..=4_294_967_295).contains(&val) || !(1..=8).contains(&digits) {
            return Err(FmtError::InvalidHexSpec);
        }
        if self.len + digits > self.cap {
            return Err(FmtError::BufferOverflow);
        }
        const HEX_LUT: &[u8; 16] = b"0123456789abcdef";
        let u = val as u32;
        for i in 0..digits {
            let shift = ((digits - 1 - i) * 4) as u32;
            let nib = ((u >> shift) & 0xF) as usize;
            self.buf.write_at(self.len + i, HEX_LUT[nib] as i64)?;
        }
        self.len += digits;
        Ok(self.len)
    }

    pub fn put_pad_zero(&mut self, val: i64, width: isize) -> Result<isize, FmtError> {
        if !(1..=20).contains(&width) {
            return Err(FmtError::InvalidPadWidth);
        }
        if self.len + 21 > self.cap {
            return Err(FmtError::BufferOverflow);
        }
        let neg = val < 0;
        let mut mag: u64 = if neg {
            (0u64).wrapping_sub(val as u64)
        } else {
            val as u64
        };
        let mut tmp = [0u8; 24];
        let mut n = 0usize;
        if mag == 0 {
            tmp[0] = b'0';
            n = 1;
        } else {
            while mag > 0 {
                tmp[n] = b'0' + ((mag % 10) as u8);
                mag /= 10;
                n += 1;
            }
        }
        let sign_len = if neg { 1isize } else { 0isize };
        if neg {
            self.buf.write_at(self.len, b'-' as i64)?;
            self.len += 1;
        }
        let mut pad = width - sign_len - (n as isize);
        while pad > 0 {
            self.buf.write_at(self.len, b'0' as i64)?;
            self.len += 1;
            pad -= 1;
        }
        while n > 0 {
            n -= 1;
            self.buf.write_at(self.len, tmp[n] as i64)?;
            self.len += 1;
        }
        Ok(self.len)
    }

    pub fn put_grouped_i64(&mut self, val: i64, culture: Culture) -> Result<isize, FmtError> {
        if self.len + 28 > self.cap {
            return Err(FmtError::BufferOverflow);
        }
        let sep = match culture {
            Culture::DeDE => b'.',
            Culture::Invariant | Culture::EnUS | Culture::ZhCN => b',',
        };
        let neg = val < 0;
        let mut mag: u64 = if neg {
            (0u64).wrapping_sub(val as u64)
        } else {
            val as u64
        };
        if mag == 0 {
            self.buf.write_at(self.len, b'0' as i64)?;
            self.len += 1;
            return Ok(self.len);
        }
        let mut tmp = [0u8; 24];
        let mut n = 0usize;
        while mag > 0 {
            tmp[n] = b'0' + ((mag % 10) as u8);
            mag /= 10;
            n += 1;
        }
        if neg {
            self.buf.write_at(self.len, b'-' as i64)?;
            self.len += 1;
        }
        for i in (0..n).rev() {
            self.buf.write_at(self.len, tmp[i] as i64)?;
            self.len += 1;
            if i > 0 && (i % 3) == 0 {
                self.buf.write_at(self.len, sep as i64)?;
                self.len += 1;
            }
        }
        Ok(self.len)
    }

    pub fn put_bool(&mut self, flag: bool) -> Result<isize, FmtError> {
        if self.len + 5 > self.cap {
            return Err(FmtError::BufferOverflow);
        }
        self.put_str(if flag { "true" } else { "false" })
    }

    pub fn equals_str(&self, target: &str) -> bool {
        if self.len != (target.len() as isize) {
            return false;
        }
        for (i, &b) in target.as_bytes().iter().enumerate() {
            if self.buf.read_at(i as isize).unwrap_or(-1) != (b as i64) {
                return false;
            }
        }
        true
    }

    pub fn to_sso_string(&self) -> String {
        let mut out = String::with_capacity(self.len as usize);
        for i in 0..self.len {
            let b = self.buf.read_at(i).unwrap_or(0) as u8;
            out.push(b as char);
        }
        out
    }

    pub fn slice_to_sso(&self, start: isize, sub_len: isize) -> Result<String, FmtError> {
        if start < 0 || sub_len < 0 || start + sub_len > self.len {
            return Err(FmtError::SliceOutOfBounds);
        }
        let mut out = String::with_capacity(sub_len as usize);
        for i in 0..sub_len {
            let b = self.buf.read_at(start + i).unwrap_or(0) as u8;
            out.push(b as char);
        }
        Ok(out)
    }

    pub fn drop_fmt(&mut self) -> isize {
        self.buf.release();
        self.len = 0;
        self.cap = 0;
        self.arena_mark = -1;
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ex_std_fmt_01_variadic_format_tuple_specs_and_culture() {
        let s1 = format!("id={},hex=0x{:04x}", -42, 48879);
        assert_eq!(s1.len(), 17);
        assert_eq!(s1, "id=-42,hex=0xbeef");

        let s2 = format!(
            "seq={:04},bin={:04b},HEX={:04X},ok={}",
            7, 10, 48879, true
        );
        assert_eq!(s2.len(), 34);
        assert_eq!(s2, "seq=0007,bin=1010,HEX=BEEF,ok=true");

        let us_amt = format_grouped_amount(Culture::EnUS, "USD ", 1_234_567, "");
        assert_eq!(us_amt, "USD 1,234,567");

        let de_amt = format_grouped_amount(Culture::DeDE, "EUR ", 1_234_567, " net");
        assert_eq!(de_amt, "EUR 1.234.567 net");

        let kv = format_kv_hex("node", -42, 48879, 4, true).unwrap();
        assert_eq!(kv, "node=-42,hex=0xbeef,ok=true");
    }

    #[test]
    fn ex_std_fmt_02_arena_fmt_buffer_and_contracts() {
        let mut fb = FmtBuffer::in_arena(16).unwrap();
        assert_eq!(fb.put_i64(100), Err(FmtError::BufferOverflow));

        assert_eq!(fb.put_str("0x").unwrap(), 2);
        assert_eq!(fb.put_hex_u32(255, 9), Err(FmtError::InvalidHexSpec));
        assert_eq!(fb.put_hex_u32(-1, 4), Err(FmtError::InvalidHexSpec));

        assert_eq!(fb.put_hex_u32(255, 2).unwrap(), 4);
        assert!(fb.equals_str("0xff"));
        let sso = fb.to_sso_string();
        assert_eq!(sso, "0xff");

        assert_eq!(fb.slice_to_sso(2, 5), Err(FmtError::SliceOutOfBounds));
        assert_eq!(fb.drop_fmt(), 0);
    }
}
