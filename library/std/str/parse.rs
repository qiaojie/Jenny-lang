// Rust reference baseline for std::str::parse (Stage 1: 8 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParseError {
    InvalidRadix,
    Empty,
    InvalidDigit,
    Overflow,
    InvalidBool,
    InvalidFloat,
    InvalidPrecision,
}

pub fn digit_value(cp: i64, radix: i64) -> i64 {
    if !(2..=36).contains(&radix) {
        return -1;
    }
    let d = if (48..=57).contains(&cp) {
        cp - 48
    } else if (65..=90).contains(&cp) {
        cp - 65 + 10
    } else if (97..=122).contains(&cp) {
        cp - 97 + 10
    } else {
        -1
    };
    if d >= 0 && d < radix { d } else { -1 }
}

pub fn parse_i64(s: &str, radix: i64) -> Result<i64, ParseError> {
    if !(2..=36).contains(&radix) {
        return Err(ParseError::InvalidRadix);
    }
    if s.is_empty() {
        return Err(ParseError::Empty);
    }
    i64::from_str_radix(s, radix as u32).map_err(|_| ParseError::InvalidDigit)
}

pub fn parse_u64(s: &str, radix: i64) -> Result<i64, ParseError> {
    if !(2..=36).contains(&radix) {
        return Err(ParseError::InvalidRadix);
    }
    if s.is_empty() {
        return Err(ParseError::Empty);
    }
    if s.starts_with('-') {
        return Err(ParseError::InvalidDigit);
    }
    u64::from_str_radix(s, radix as u32)
        .map(|v| v as i64)
        .map_err(|_| ParseError::InvalidDigit)
}

pub fn parse_i64_dec(s: &str) -> Result<i64, ParseError> {
    parse_i64(s, 10)
}

pub fn parse_bool(s: &str) -> Result<bool, ParseError> {
    match s {
        "true" => Ok(true),
        "false" => Ok(false),
        _ => Err(ParseError::InvalidBool),
    }
}

pub fn i64_to_str(val: i64, out: &mut String) -> Result<i64, ParseError> {
    use std::fmt::Write;
    let _ = write!(out, "{}", val);
    Ok(out.len() as i64)
}

pub fn u64_to_str(val: i64, out: &mut String) -> Result<i64, ParseError> {
    use std::fmt::Write;
    let _ = write!(out, "{}", val as u64);
    Ok(out.len() as i64)
}

pub fn bool_to_str(flag: bool) -> &'static str {
    if flag { "true" } else { "false" }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParsePrefix {
    pub value: i64,
    pub consumed: i64,
}

pub fn parse_f64(s: &str) -> Result<f64, ParseError> {
    if s.is_empty() {
        return Err(ParseError::Empty);
    }
    let v: f64 = s.parse().map_err(|_| ParseError::InvalidFloat)?;
    if !v.is_finite() {
        return Err(ParseError::InvalidFloat);
    }
    Ok(v)
}

pub fn f64_to_str(val: f64, out: &mut String) -> Result<i64, ParseError> {
    use std::fmt::Write;
    let _ = write!(out, "{}", val);
    Ok(out.len() as i64)
}

pub fn i64_to_str_radix(val: i64, radix: i64, out: &mut String) -> Result<i64, ParseError> {
    if !(2..=36).contains(&radix) {
        return Err(ParseError::InvalidRadix);
    }
    let mut v = val;
    if v < 0 {
        out.push('-');
        v = -v;
    }
    if v == 0 {
        out.push('0');
        return Ok(out.len() as i64);
    }
    let mut digits = Vec::new();
    while v > 0 {
        let d = (v % radix) as u8;
        digits.push(if d < 10 { b'0' + d } else { b'a' + (d - 10) } as char);
        v /= radix;
    }
    for ch in digits.into_iter().rev() {
        out.push(ch);
    }
    Ok(out.len() as i64)
}

pub fn parse_i64_prefix(s: &str, radix: i64) -> Result<ParsePrefix, ParseError> {
    if !(2..=36).contains(&radix) {
        return Err(ParseError::InvalidRadix);
    }
    let bytes = s.as_bytes();
    if bytes.is_empty() {
        return Err(ParseError::Empty);
    }
    let mut idx = 0usize;
    if bytes[0] == b'-' || bytes[0] == b'+' {
        idx = 1;
    }
    let start_digits = idx;
    while idx < bytes.len() && digit_value(bytes[idx] as i64, radix) >= 0 {
        idx += 1;
    }
    if idx == start_digits {
        return Err(ParseError::Empty);
    }
    let value = parse_i64(&s[..idx], radix)?;
    Ok(ParsePrefix {
        value,
        consumed: idx as i64,
    })
}

pub fn parse_i64_auto(s: &str) -> Result<i64, ParseError> {
    if s.is_empty() {
        return Err(ParseError::Empty);
    }
    let (neg, rest) = if let Some(r) = s.strip_prefix('-') {
        (true, r)
    } else if let Some(r) = s.strip_prefix('+') {
        (false, r)
    } else {
        (false, s)
    };
    let (radix, body) = if let Some(b) = rest.strip_prefix("0x").or_else(|| rest.strip_prefix("0X"))
    {
        (16, b)
    } else if let Some(b) = rest.strip_prefix("0o").or_else(|| rest.strip_prefix("0O")) {
        (8, b)
    } else if let Some(b) = rest.strip_prefix("0b").or_else(|| rest.strip_prefix("0B")) {
        (2, b)
    } else {
        (10, rest)
    };
    let v = parse_u64(body, radix)?;
    Ok(if neg { -v } else { v })
}

pub fn parse_u64_dec(s: &str) -> Result<i64, ParseError> {
    parse_u64(s, 10)
}

pub trait FromStr: Sized {
    fn from_str(s: &str) -> Result<Self, ParseError>;
}

pub trait ToStr {
    fn to_str(&self) -> &str;
}

pub fn parse_i64_trimmed(s: &str, radix: i64) -> Result<i64, ParseError> {
    parse_i64(s.trim_ascii(), radix)
}

pub fn f64_to_str_prec(val: f64, precision: i64, out: &mut String) -> Result<i64, ParseError> {
    if !(0..=17).contains(&precision) {
        return Err(ParseError::InvalidPrecision);
    }
    use std::fmt::Write;
    let _ = write!(out, "{:.*}", precision as usize, val);
    Ok(out.len() as i64)
}

pub fn parse_error_offset(s: &str, radix: i64) -> i64 {
    if !(2..=36).contains(&radix) || s.is_empty() {
        return 0;
    }
    let bytes = s.as_bytes();
    let mut idx = 0usize;
    if bytes[0] == b'-' || bytes[0] == b'+' {
        if bytes.len() == 1 {
            return 0;
        }
        idx = 1;
    }
    while idx < bytes.len() {
        if digit_value(bytes[idx] as i64, radix) < 0 {
            return idx as i64;
        }
        idx += 1;
    }
    -1
}

