// Rust reference baseline for std::str::search (Stage 1: 10 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SearchError {
    OutOfRange,
    NotFound,
    EmptyPattern,
}

pub fn str_contains(hay: &str, needle: &str) -> bool {
    hay.contains(needle)
}

pub fn str_find(hay: &str, needle: &str, from_idx: i64) -> Result<i64, SearchError> {
    if from_idx < 0 || (from_idx as usize) > hay.len() {
        return Err(SearchError::OutOfRange);
    }
    let start = from_idx as usize;
    match hay[start..].find(needle) {
        Some(pos) => Ok((start + pos) as i64),
        None => Ok(-1),
    }
}

pub fn str_rfind(hay: &str, needle: &str) -> i64 {
    hay.rfind(needle).map(|p| p as i64).unwrap_or(-1)
}

pub fn str_find_char(hay: &str, cp: i64, from_idx: i64) -> Result<i64, SearchError> {
    if from_idx < 0 || (from_idx as usize) > hay.len() {
        return Err(SearchError::OutOfRange);
    }
    let bytes = hay.as_bytes();
    for i in (from_idx as usize)..bytes.len() {
        if bytes[i] as i64 == cp {
            return Ok(i as i64);
        }
    }
    Ok(-1)
}

pub fn str_count_matches(hay: &str, needle: &str) -> i64 {
    if needle.is_empty() {
        return 0;
    }
    hay.matches(needle).count() as i64
}

pub fn trim_start(s: &str) -> &str {
    s.trim_start_matches(|c: char| c.is_ascii_whitespace())
}

pub fn trim_end(s: &str) -> &str {
    s.trim_end_matches(|c: char| c.is_ascii_whitespace())
}

pub fn trim_both(s: &str) -> &str {
    s.trim_matches(|c: char| c.is_ascii_whitespace())
}

pub fn str_strip_prefix<'a>(s: &'a str, prefix: &str) -> Result<&'a str, SearchError> {
    s.strip_prefix(prefix).ok_or(SearchError::NotFound)
}

pub fn str_strip_suffix<'a>(s: &'a str, suffix: &str) -> Result<&'a str, SearchError> {
    s.strip_suffix(suffix).ok_or(SearchError::NotFound)
}
