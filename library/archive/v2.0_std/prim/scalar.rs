// Rust 2024 reference parity for `std::prim::scalar`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScalarError {
    InvalidBoolBit,
    InvalidHexByte,
    InvalidNibble,
    InvalidScalarValue,
    InvalidDigitRadix,
}

pub fn bool_to_i64(flag: bool) -> i64 {
    if flag { 1 } else { 0 }
}

pub fn bool_from_i64(val: i64) -> Result<bool, ScalarError> {
    match val {
        0 => Ok(false),
        1 => Ok(true),
        _ => Err(ScalarError::InvalidBoolBit),
    }
}

pub fn bool_xor(a: bool, b: bool) -> bool {
    a ^ b
}

pub fn u8_is_ascii(b: u8) -> bool {
    b.is_ascii()
}

pub fn u8_is_ascii_hexdigit(b: u8) -> bool {
    b.is_ascii_hexdigit()
}

pub fn u8_hex_nibble_value(b: u8) -> Result<u8, ScalarError> {
    match b {
        b'0'..=b'9' => Ok(b - b'0'),
        b'A'..=b'F' => Ok(b - b'A' + 10),
        b'a'..=b'f' => Ok(b - b'a' + 10),
        _ => Err(ScalarError::InvalidHexByte),
    }
}

pub fn u8_to_hex_lower(nibble: u8) -> Result<u8, ScalarError> {
    if nibble <= 15 {
        Ok(if nibble < 10 { b'0' + nibble } else { b'a' + (nibble - 10) })
    } else {
        Err(ScalarError::InvalidNibble)
    }
}

pub fn u8_to_hex_upper(nibble: u8) -> Result<u8, ScalarError> {
    if nibble <= 15 {
        Ok(if nibble < 10 { b'0' + nibble } else { b'A' + (nibble - 10) })
    } else {
        Err(ScalarError::InvalidNibble)
    }
}

pub fn u8_from_hex_pair(hi_ascii: u8, lo_ascii: u8) -> Result<u8, ScalarError> {
    let hi = u8_hex_nibble_value(hi_ascii)?;
    let lo = u8_hex_nibble_value(lo_ascii)?;
    Ok((hi << 4) | lo)
}

pub fn char_from_u32_checked(cp: u32) -> Result<char, ScalarError> {
    char::from_u32(cp).ok_or(ScalarError::InvalidScalarValue)
}

pub fn char_to_u32_scalar(c: char) -> u32 {
    c as u32
}

pub fn char_from_digit_radix(num: u32, radix: u32) -> Result<char, ScalarError> {
    if !(2..=36).contains(&radix) || num >= radix {
        Err(ScalarError::InvalidDigitRadix)
    } else {
        char::from_digit(num, radix).ok_or(ScalarError::InvalidDigitRadix)
    }
}

pub fn u8_reverse_bits(b: u8) -> u8 {
    b.reverse_bits()
}

pub fn u64_reverse_bits(x: u64) -> u64 {
    x.reverse_bits()
}

pub fn u8_escape_ascii_code(b: u8) -> i64 {
    match b {
        b'\t' => b't' as i64,
        b'\n' => b'n' as i64,
        b'\r' => b'r' as i64,
        b'"' | b'\\' => b as i64,
        32..=126 => b as i64,
        _ => -1,
    }
}
