// Rust reference counterpart for std::slice::search

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SliceError {
    Empty,
    NotFound,
}

pub fn search_contains(xs: &[i64], value: i64) -> bool {
    xs.contains(&value)
}

pub fn search_position(xs: &[i64], value: i64) -> Option<i64> {
    xs.iter().position(|&x| x == value).map(|i| i as i64)
}

pub fn search_rposition(xs: &[i64], value: i64) -> Option<i64> {
    xs.iter().rposition(|&x| x == value).map(|i| i as i64)
}

pub fn search_count(xs: &[i64], value: i64) -> i64 {
    xs.iter().filter(|&&x| x == value).count() as i64
}

pub fn search_min(xs: &[i64]) -> Result<i64, SliceError> {
    xs.iter().copied().min().ok_or(SliceError::Empty)
}

pub fn search_max(xs: &[i64]) -> Result<i64, SliceError> {
    xs.iter().copied().max().ok_or(SliceError::Empty)
}

pub fn search_starts_with(xs: &[i64], prefix: &[i64]) -> bool {
    xs.starts_with(prefix)
}

pub fn search_ends_with(xs: &[i64], suffix: &[i64]) -> bool {
    xs.ends_with(suffix)
}

pub fn search_equal(a: &[i64], b: &[i64]) -> bool {
    a == b
}

pub fn search_min_index(xs: &[i64]) -> Result<i64, SliceError> {
    if xs.is_empty() {
        return Err(SliceError::Empty);
    }
    let mut best_idx = 0usize;
    for i in 1..xs.len() {
        if xs[i] < xs[best_idx] {
            best_idx = i;
        }
    }
    Ok(best_idx as i64)
}

pub fn search_binary(xs: &[i64], value: i64) -> Result<i64, SliceError> {
    xs.binary_search(&value).map(|i| i as i64).map_err(|_| SliceError::NotFound)
}

pub fn search_lower_bound(xs: &[i64], value: i64) -> i64 {
    xs.partition_point(|&x| x < value) as i64
}

pub fn search_upper_bound(xs: &[i64], value: i64) -> i64 {
    xs.partition_point(|&x| x <= value) as i64
}

pub fn search_partition_point<F: Fn(i64) -> bool>(xs: &[i64], pred: F) -> i64 {
    xs.partition_point(|&x| pred(x)) as i64
}

pub fn search_position_by<F: Fn(i64) -> bool>(xs: &[i64], pred: F) -> Option<i64> {
    xs.iter().position(|&x| pred(x)).map(|i| i as i64)
}

pub fn search_contains_of<T: PartialEq>(xs: &[T], value: T) -> bool {
    xs.contains(&value)
}

pub fn search_binary_by<T: Copy, F: Fn(T) -> i64>(xs: &[T], cmp: F) -> Result<i64, SliceError> {
    xs.binary_search_by(|&x| cmp(x).cmp(&0))
        .map(|i| i as i64)
        .map_err(|_| SliceError::NotFound)
}

pub fn search_max_by_key<T: Copy, F: Fn(T) -> i64>(xs: &[T], key: F) -> Result<T, SliceError> {
    xs.iter().copied().max_by_key(|&x| key(x)).ok_or(SliceError::Empty)
}

pub fn search_equal_range(xs: &[i64], value: i64) -> (i64, i64) {
    (search_lower_bound(xs, value), search_upper_bound(xs, value))
}

