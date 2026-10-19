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
