//! Equivalent Idiomatic Rust Baseline for `std::slice::sort` (TCR Audit)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SliceError {
    IndexOutOfRange,
    LenMismatch,
}

#[inline]
pub fn sort_is_sorted(xs: &[i64]) -> bool {
    xs.windows(2).all(|w| w[0] <= w[1])
}

#[inline]
pub fn sort_is_sorted_desc(xs: &[i64]) -> bool {
    xs.windows(2).all(|w| w[0] >= w[1])
}

#[inline]
pub fn sort_is_sorted_range(xs: &[i64], lo: i64, hi: i64) -> Result<bool, SliceError> {
    if lo < 0 || lo > hi || (hi as usize) > xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    Ok(sort_is_sorted(&xs[lo as usize..hi as usize]))
}

#[inline]
pub fn sort_shift_insert(xs: &mut [i64], idx: i64) -> Result<(), SliceError> {
    if idx < 0 || (idx as usize) >= xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    let key = xs[idx as usize];
    let mut j = idx as usize;
    while j > 0 && xs[j - 1] > key {
        xs[j] = xs[j - 1];
        j -= 1;
    }
    xs[j] = key;
    Ok(())
}

#[inline]
pub fn sort_insertion_range(xs: &mut [i64], lo: i64, hi: i64) -> Result<(), SliceError> {
    if lo < 0 || lo > hi || (hi as usize) > xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    let mut i = (lo + 1) as usize;
    while i < hi as usize {
        let key = xs[i];
        let mut j = i;
        while j > lo as usize && xs[j - 1] > key {
            xs[j] = xs[j - 1];
            j -= 1;
        }
        xs[j] = key;
        i += 1;
    }
    Ok(())
}

#[inline]
pub fn sort_insertion(xs: &mut [i64]) {
    for i in 1..xs.len() {
        let key = xs[i];
        let mut j = i;
        while j > 0 && xs[j - 1] > key {
            xs[j] = xs[j - 1];
            j -= 1;
        }
        xs[j] = key;
    }
}

#[inline]
pub fn sort_insertion_desc(xs: &mut [i64]) {
    for i in 1..xs.len() {
        let key = xs[i];
        let mut j = i;
        while j > 0 && xs[j - 1] < key {
            xs[j] = xs[j - 1];
            j -= 1;
        }
        xs[j] = key;
    }
}

#[inline]
pub fn sort_median_of_three(xs: &[i64], a: i64, b: i64, c: i64) -> Result<i64, SliceError> {
    let n = xs.len() as i64;
    if a < 0 || a >= n || b < 0 || b >= n || c < 0 || c >= n {
        return Err(SliceError::IndexOutOfRange);
    }
    let va = xs[a as usize];
    let vb = xs[b as usize];
    let vc = xs[c as usize];
    if (va <= vb && vb <= vc) || (vc <= vb && vb <= va) {
        return Ok(b);
    }
    if (vb <= va && va <= vc) || (vc <= va && va <= vb) {
        return Ok(a);
    }
    Ok(c)
}

#[inline]
pub fn sort_ascending(xs: &mut [i64]) {
    xs.sort();
}

#[inline]
pub fn sort_unstable(xs: &mut [i64]) {
    xs.sort_unstable();
}

#[inline]
pub fn sort_descending(xs: &mut [i64]) {
    xs.sort_by(|a, b| b.cmp(a));
}

#[inline]
pub fn sort_by<F: Fn(i64, i64) -> i64>(xs: &mut [i64], cmp: F) {
    for i in 1..xs.len() {
        let key = xs[i];
        let mut j = i;
        while j > 0 && cmp(xs[j - 1], key) > 0 {
            xs[j] = xs[j - 1];
            j -= 1;
        }
        xs[j] = key;
    }
}

#[inline]
pub fn sort_is_sorted_by<F: Fn(i64, i64) -> i64>(xs: &[i64], cmp: F) -> bool {
    xs.windows(2).all(|w| cmp(w[0], w[1]) <= 0)
}

#[inline]
pub fn sort_select_nth(xs: &mut [i64], n: i64) -> Result<i64, SliceError> {
    if n < 0 || (n as usize) >= xs.len() {
        return Err(SliceError::IndexOutOfRange);
    }
    let (_, val, _) = xs.select_nth_unstable(n as usize);
    Ok(*val)
}

#[inline]
pub fn sort_merge_stable<T: Ord + Copy>(xs: &mut [T], scratch: &mut [T]) -> Result<(), SliceError> {
    if scratch.len() < xs.len() {
        return Err(SliceError::LenMismatch);
    }
    xs.sort();
    Ok(())
}

#[inline]
pub fn sort_by_key<T: Copy, F: Fn(T) -> i64>(xs: &mut [T], key: F) {
    xs.sort_by_key(|&x| key(x));
}

#[inline]
pub fn sort_unstable_by<T: Copy, F: Fn(T, T) -> i64>(xs: &mut [T], cmp: F) {
    xs.sort_unstable_by(|&a, &b| cmp(a, b).cmp(&0));
}

