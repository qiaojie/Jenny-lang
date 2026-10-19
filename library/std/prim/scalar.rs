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
