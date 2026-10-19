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

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SplitPair<'a> {
    pub left: &'a str,
    pub right: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SplitIter<'a> {
    pub parts: Vec<&'a str>,
}

pub fn str_split_once<'a>(s: &'a str, delim: &str) -> Result<SplitPair<'a>, SearchError> {
    if delim.is_empty() {
        return Err(SearchError::EmptyPattern);
    }
    let (left, right) = s.split_once(delim).ok_or(SearchError::NotFound)?;
    Ok(SplitPair { left, right })
}

pub fn str_split<'a>(s: &'a str, delim: &'a str) -> Result<SplitIter<'a>, SearchError> {
    if delim.is_empty() {
        return Err(SearchError::EmptyPattern);
    }
    Ok(SplitIter {
        parts: s.split(delim).collect(),
    })
}

pub fn str_splitn<'a>(
    s: &'a str,
    delim: &'a str,
    limit: i64,
) -> Result<SplitIter<'a>, SearchError> {
    if limit < 1 || delim.is_empty() {
        return Err(SearchError::EmptyPattern);
    }
    Ok(SplitIter {
        parts: s.splitn(limit as usize, delim).collect(),
    })
}

pub fn str_rsplit<'a>(s: &'a str, delim: &'a str) -> Result<SplitIter<'a>, SearchError> {
    if delim.is_empty() {
        return Err(SearchError::EmptyPattern);
    }
    Ok(SplitIter {
        parts: s.rsplit(delim).collect(),
    })
}

pub fn str_lines(s: &str) -> SplitIter<'_> {
    SplitIter {
        parts: s.lines().collect(),
    }
}

pub fn str_split_whitespace(s: &str) -> SplitIter<'_> {
    SplitIter {
        parts: s.split_whitespace().collect(),
    }
}

pub fn str_replace(s: &str, from: &str, to: &str, out: &mut String) -> Result<i64, SearchError> {
    if from.is_empty() {
        return Err(SearchError::EmptyPattern);
    }
    let count = s.matches(from).count() as i64;
    out.push_str(&s.replace(from, to));
    Ok(count)
}

pub fn str_replacen(
    s: &str,
    from: &str,
    to: &str,
    limit: i64,
    out: &mut String,
) -> Result<i64, SearchError> {
    if from.is_empty() || limit < 0 {
        return Err(SearchError::EmptyPattern);
    }
    let count = s.matches(from).count().min(limit as usize) as i64;
    out.push_str(&s.replacen(from, to, limit as usize));
    Ok(count)
}

pub fn trim_start_matches<'a>(s: &'a str, pat: &str) -> Result<&'a str, SearchError> {
    if pat.is_empty() {
        return Err(SearchError::EmptyPattern);
    }
    let mut cur = s;
    while let Some(rest) = cur.strip_prefix(pat) {
        cur = rest;
    }
    Ok(cur)
}

pub fn trim_matches<'a>(s: &'a str, pat: &str) -> Result<&'a str, SearchError> {
    let mut cur = trim_start_matches(s, pat)?;
    while let Some(rest) = cur.strip_suffix(pat) {
        cur = rest;
    }
    Ok(cur)
}

pub fn str_repeat(s: &str, count: i64, out: &mut String) -> Result<i64, SearchError> {
    if count < 0 {
        return Err(SearchError::OutOfRange);
    }
    out.push_str(&s.repeat(count as usize));
    Ok(out.len() as i64)
}

pub fn str_join(parts: &[&str], sep: &str, out: &mut String) -> Result<i64, SearchError> {
    out.push_str(&parts.join(sep));
    Ok(out.len() as i64)
}

pub fn str_concat(parts: &[&str], out: &mut String) -> Result<i64, SearchError> {
    str_join(parts, "", out)
}

pub fn str_eq_ignore_ascii_case(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

