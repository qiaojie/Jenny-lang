//! Equivalent Idiomatic Rust Baseline for `std::slice::ops` (TCR Audit)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SliceError {
    IndexOutOfRange,
    Empty,
    LenMismatch,
    ZeroSize,
}

#[inline]
pub fn slice_len(xs: &[i64]) -> i64 {
    xs.len() as i64
}

#[inline]
pub fn slice_is_empty(xs: &[i64]) -> bool {
    xs.is_empty()
}

#[inline]
pub fn slice_get(xs: &[i64], idx: i64) -> Result<i64, SliceError> {
    if idx < 0 || (idx as usize) >= xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    Ok(xs[idx as usize])
}

#[inline]
pub fn slice_first(xs: &[i64]) -> Result<i64, SliceError> {
    xs.first().copied().ok_or(SliceError::Empty)
}

#[inline]
pub fn slice_last(xs: &[i64]) -> Result<i64, SliceError> {
    xs.last().copied().ok_or(SliceError::Empty)
}

#[inline]
pub fn slice_split_at(xs: &[i64], mid: i64) -> Result<(&[i64], &[i64]), SliceError> {
    if mid < 0 || (mid as usize) > xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    Ok(xs.split_at(mid as usize))
}

#[inline]
pub fn slice_swap(xs: &mut [i64], i: i64, j: i64) -> Result<(), SliceError> {
    if i < 0 || (i as usize) >= xs.len() || j < 0 || (j as usize) >= xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    xs.swap(i as usize, j as usize);
    Ok(())
}

#[inline]
pub fn slice_reverse(xs: &mut [i64]) {
    xs.reverse();
}

#[inline]
pub fn slice_fill(xs: &mut [i64], value: i64) {
    xs.fill(value);
}

#[inline]
pub fn slice_copy_from(dst: &mut [i64], src: &[i64]) -> Result<(), SliceError> {
    if dst.len() != src.len() {
        return Err(SliceError::LenMismatch);
    }
    dst.copy_from_slice(src);
    Ok(())
}
