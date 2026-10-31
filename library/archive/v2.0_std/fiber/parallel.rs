//! Equivalent Idiomatic Rust Baseline for `std::fiber::parallel` (Stage 1 - Stage 4: 11 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParallelError {
    InvalidChunkBounds,
    InvalidGrainSize,
    EmptySlice,
}

pub fn par_chunk_bounds(total_len: i64, num_chunks: i64, chunk_idx: i64) -> Result<(i64, i64), ParallelError> {
    if total_len < 0 || num_chunks <= 0 || chunk_idx < 0 || chunk_idx >= num_chunks {
        return Err(ParallelError::InvalidChunkBounds);
    }
    let base = total_len / num_chunks;
    let rem = total_len % num_chunks;
    let extra_before = if chunk_idx < rem { chunk_idx } else { rem };
    let chunk_len = if chunk_idx < rem { base + 1 } else { base };
    let start_idx = chunk_idx * base + extra_before;
    Ok((start_idx, start_idx + chunk_len))
}

pub fn par_reduce_sum(xs: &[i64], grain_size: i64) -> Result<i64, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    Ok(xs.chunks(grain_size as usize).map(|c| c.iter().copied().sum::<i64>()).sum())
}

pub fn par_reduce_min(xs: &[i64], grain_size: i64) -> Result<i64, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    xs.iter().copied().min().ok_or(ParallelError::EmptySlice)
}

pub fn par_reduce_max(xs: &[i64], grain_size: i64) -> Result<i64, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    xs.iter().copied().max().ok_or(ParallelError::EmptySlice)
}

pub fn par_count_ge(xs: &[i64], threshold: i64, grain_size: i64) -> Result<i64, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    Ok(xs.iter().filter(|&&x| x >= threshold).count() as i64)
}

pub fn par_map_scale_inplace(xs: &mut [i64], factor: i64, grain_size: i64) -> Result<i64, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    for chunk in xs.chunks_mut(grain_size as usize) {
        for x in chunk.iter_mut() {
            *x *= factor;
        }
    }
    Ok(xs.len() as i64)
}

pub fn par_all_ge(xs: &[i64], min_val: i64, grain_size: i64) -> Result<bool, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    Ok(xs.iter().all(|&x| x >= min_val))
}

pub fn par_any_ge(xs: &[i64], min_val: i64, grain_size: i64) -> Result<bool, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    Ok(xs.iter().any(|&x| x >= min_val))
}

pub fn par_dot_product(a: &[i64], b: &[i64], grain_size: i64) -> Result<i64, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    if a.len() != b.len() {
        return Err(ParallelError::InvalidChunkBounds);
    }
    Ok(a.iter().zip(b.iter()).map(|(&x, &y)| x * y).sum())
}

pub fn par_prefix_scan_sum(xs: &mut [i64], grain_size: i64) -> Result<i64, ParallelError> {
    if grain_size <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    let mut running = 0;
    for x in xs.iter_mut() {
        running += *x;
        *x = running;
    }
    Ok(running)
}

pub fn optimal_grain_size(total_len: i64, worker_threads: i64) -> Result<i64, ParallelError> {
    if total_len < 0 || worker_threads <= 0 {
        return Err(ParallelError::InvalidGrainSize);
    }
    let raw = (total_len + worker_threads - 1) / worker_threads;
    Ok(if raw > 0 { raw } else { 1 })
}
