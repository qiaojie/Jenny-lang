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

#[inline]
pub fn slice_chunk_count(xs: &[i64], size: i64) -> Result<i64, SliceError> {
    if size <= 0 {
        return Err(SliceError::ZeroSize);
    }
    let n = xs.len() as i64;
    if n == 0 {
        Ok(0)
    } else {
        Ok((n + size - 1) / size)
    }
}

#[inline]
pub fn slice_chunk_bounds(xs: &[i64], size: i64, chunk_idx: i64) -> Result<(i64, i64), SliceError> {
    if size <= 0 || chunk_idx < 0 {
        return Err(SliceError::ZeroSize);
    }
    let n = xs.len() as i64;
    let start = chunk_idx * size;
    if start >= n {
        return Err(SliceError::IndexOutOfRange);
    }
    let end = (start + size).min(n);
    Ok((start, end))
}

#[inline]
pub fn slice_window_count(xs: &[i64], size: i64) -> Result<i64, SliceError> {
    if size <= 0 {
        return Err(SliceError::ZeroSize);
    }
    let n = xs.len() as i64;
    Ok(if n < size { 0 } else { n - size + 1 })
}

#[inline]
pub fn slice_window_at(xs: &[i64], size: i64, start: i64) -> Result<&[i64], SliceError> {
    if size <= 0 || start < 0 || start + size > (xs.len() as i64) {
        return Err(SliceError::IndexOutOfRange);
    }
    Ok(&xs[start as usize..(start + size) as usize])
}

#[inline]
pub fn slice_rotate_left(xs: &mut [i64], k: i64) -> Result<(), SliceError> {
    if k < 0 || (k as usize) > xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    xs.rotate_left(k as usize);
    Ok(())
}

#[inline]
pub fn slice_rotate_right(xs: &mut [i64], k: i64) -> Result<(), SliceError> {
    if k < 0 || (k as usize) > xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    xs.rotate_right(k as usize);
    Ok(())
}

#[inline]
pub fn slice_len_of<T>(xs: &[T]) -> i64 {
    xs.len() as i64
}

#[inline]
pub fn slice_swap_of<T>(xs: &mut [T], i: i64, j: i64) -> Result<(), SliceError> {
    if i < 0 || (i as usize) >= xs.len() || j < 0 || (j as usize) >= xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    xs.swap(i as usize, j as usize);
    Ok(())
}

#[inline]
pub fn slice_reverse_of<T>(xs: &mut [T]) {
    xs.reverse();
}

#[inline]
pub unsafe fn slice_get_unchecked(xs: &[i64], idx: i64) -> i64 {
    unsafe { *xs.get_unchecked(idx as usize) }
}

#[inline]
pub fn slice_get_masked(xs: &[i64], idx: i64) -> Result<i64, SliceError> {
    if idx < 0 || (idx as usize) >= xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    Ok(unsafe { *xs.get_unchecked(idx as usize) })
}

