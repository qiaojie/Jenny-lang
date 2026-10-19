//! Rust counterpart for `std::prim::cast` (TCR comparison baseline)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CastError {
    OutOfRange,
    NegativeToUnsigned,
    FloatOverflow,
}

pub fn try_i64_to_i8(x: i64) -> Result<i8, CastError> {
    i8::try_from(x).map_err(|_| CastError::OutOfRange)
}

pub fn try_i64_to_u8(x: i64) -> Result<u8, CastError> {
    u8::try_from(x).map_err(|_| CastError::OutOfRange)
}

pub fn try_i64_to_i16(x: i64) -> Result<i16, CastError> {
    i16::try_from(x).map_err(|_| CastError::OutOfRange)
}

pub fn try_i64_to_u16(x: i64) -> Result<u16, CastError> {
    u16::try_from(x).map_err(|_| CastError::OutOfRange)
}

pub fn try_i64_to_i32(x: i64) -> Result<i32, CastError> {
    i32::try_from(x).map_err(|_| CastError::OutOfRange)
}

pub fn try_i64_to_u32(x: i64) -> Result<u32, CastError> {
    u32::try_from(x).map_err(|_| CastError::OutOfRange)
}

pub fn try_i64_to_usize(x: i64) -> Result<usize, CastError> {
    if x < 0 {
        Err(CastError::NegativeToUnsigned)
    } else {
        Ok(x as usize)
    }
}

pub fn sat_i64_to_u8(x: i64) -> u8 {
    x.clamp(0, 255) as u8
}

pub fn sat_i64_to_i32(x: i64) -> i32 {
    x.clamp(i32::MIN as i64, i32::MAX as i64) as i32
}

pub fn trunc_i64_to_u8(x: i64) -> u8 {
    (x & 0xFF) as u8
}

pub fn trunc_i64_to_u16(x: i64) -> u16 {
    (x & 0xFFFF) as u16
}

pub fn trunc_i64_to_u32(x: i64) -> u32 {
    (x & 0xFFFF_FFFF) as u32
}

pub fn try_u64_to_i64(x: u64) -> Result<i64, CastError> {
    i64::try_from(x).map_err(|_| CastError::OutOfRange)
}

pub fn try_f64_to_i64(x: f64) -> Result<i64, CastError> {
    if x.is_nan() || x < (i64::MIN as f64) || x >= 9223372036854775808.0 {
        Err(CastError::FloatOverflow)
    } else {
        Ok(x as i64)
    }
}

pub fn i64_to_f64_lossy(x: i64) -> f64 {
    x as f64
}

pub fn f64_to_f32_lossy(x: f64) -> f32 {
    x as f32
}
