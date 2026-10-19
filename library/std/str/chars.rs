// Rust reference baseline for std::str::chars (Stage 1: 8 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CharError {
    InvalidCodepoint,
    OutOfRange,
    InvalidUtf8,
}

pub fn char_is_ascii(cp: i64) -> bool {
    (0..=127).contains(&cp)
}

pub fn char_is_digit(cp: i64) -> bool {
    (48..=57).contains(&cp)
}

pub fn char_is_alpha_ascii(cp: i64) -> bool {
    (65..=90).contains(&cp) || (97..=122).contains(&cp)
}

pub fn char_is_alnum_ascii(cp: i64) -> bool {
    char_is_digit(cp) || char_is_alpha_ascii(cp)
}

pub fn char_is_whitespace_ascii(cp: i64) -> bool {
    cp == 32 || (9..=13).contains(&cp)
}

pub fn char_to_ascii_lower(cp: i64) -> i64 {
    if (65..=90).contains(&cp) { cp + 32 } else { cp }
}

pub fn char_to_ascii_upper(cp: i64) -> i64 {
    if (97..=122).contains(&cp) { cp - 32 } else { cp }
}

pub fn char_len_utf8(cp: i64) -> Result<i64, CharError> {
    if cp < 0 || cp > 0x10FFFF || (0xD800..=0xDFFF).contains(&cp) {
        return Err(CharError::InvalidCodepoint);
    }
    if cp <= 0x7F {
        Ok(1)
    } else if cp <= 0x7FF {
        Ok(2)
    } else if cp <= 0xFFFF {
        Ok(3)
    } else {
        Ok(4)
    }
}
