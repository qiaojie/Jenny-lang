// Rust reference baseline for std::str::chars (Stage 1 & 2: 14 APIs)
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
    if !char_is_valid_scalar(cp) {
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

pub fn char_is_valid_scalar(cp: i64) -> bool {
    (0..=0x10FFFF).contains(&cp) && !(0xD800..=0xDFFF).contains(&cp)
}

pub fn utf8_encode_cp(cp: i64, out: &mut [i64; 4]) -> Result<i64, CharError> {
    let ch = u32::try_from(cp)
        .ok()
        .and_then(char::from_u32)
        .ok_or(CharError::InvalidCodepoint)?;
    let mut tmp = [0u8; 4];
    let s = ch.encode_utf8(&mut tmp);
    *out = [tmp[0] as i64, tmp[1] as i64, tmp[2] as i64, tmp[3] as i64];
    Ok(s.len() as i64)
}

pub fn utf8_decode_cp(s: &str, offset: i64) -> Result<i64, CharError> {
    if offset < 0 || (offset as usize) >= s.len() {
        return Err(CharError::OutOfRange);
    }
    s.get(offset as usize..)
        .and_then(|sub| sub.chars().next())
        .map(|c| c as i64)
        .ok_or(CharError::InvalidUtf8)
}

pub fn utf8_decoded_len(s: &str, offset: i64) -> Result<i64, CharError> {
    if offset < 0 || (offset as usize) >= s.len() {
        return Err(CharError::OutOfRange);
    }
    s.get(offset as usize..)
        .and_then(|sub| sub.chars().next())
        .map(|c| c.len_utf8() as i64)
        .ok_or(CharError::InvalidUtf8)
}

pub fn str_is_char_boundary(s: &str, idx: i64) -> bool {
    idx >= 0 && s.is_char_boundary(idx as usize)
}

pub fn str_char_count(s: &str) -> Result<i64, CharError> {
    Ok(s.chars().count() as i64)
}

pub fn utf8_validate(s: &str) -> bool {
    std::str::from_utf8(s.as_bytes()).is_ok()
}

pub fn str_from_utf8(raw: &[u8]) -> Result<&str, CharError> {
    std::str::from_utf8(raw).map_err(|_| CharError::InvalidUtf8)
}

pub fn char_is_alphabetic_bmp(cp: i64) -> bool {
    u32::try_from(cp)
        .ok()
        .and_then(char::from_u32)
        .map(|c| (c as u32) <= 0xFFFF && c.is_alphabetic())
        .unwrap_or(false)
}

pub fn str_from_utf8_lossy(raw: &[u8], out: &mut String) -> Result<i64, CharError> {
    out.push_str(&String::from_utf8_lossy(raw));
    Ok(out.len() as i64)
}

pub fn char_to_lower_bmp(cp: i64) -> i64 {
    u32::try_from(cp)
        .ok()
        .and_then(char::from_u32)
        .and_then(|c| c.to_lowercase().next())
        .map(|c| c as i64)
        .unwrap_or(cp)
}

