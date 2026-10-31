//! Rust counterpart for `std::prim::limits` (TCR comparison baseline)

pub const fn i8_min() -> i64 {
    i8::MIN as i64
}

pub const fn i8_max() -> i64 {
    i8::MAX as i64
}

pub const fn u8_max() -> i64 {
    u8::MAX as i64
}

pub const fn i16_min() -> i64 {
    i16::MIN as i64
}

pub const fn i16_max() -> i64 {
    i16::MAX as i64
}

pub const fn u16_max() -> i64 {
    u16::MAX as i64
}

pub const fn i32_min() -> i64 {
    i32::MIN as i64
}

pub const fn i32_max() -> i64 {
    i32::MAX as i64
}

pub const fn u32_max() -> i64 {
    u32::MAX as i64
}

pub const fn in_range_i8(x: i64) -> bool {
    x >= (i8::MIN as i64) && x <= (i8::MAX as i64)
}

pub const fn in_range_u8(x: i64) -> bool {
    x >= 0 && x <= (u8::MAX as i64)
}

pub const fn in_range_i16(x: i64) -> bool {
    x >= (i16::MIN as i64) && x <= (i16::MAX as i64)
}

pub const fn in_range_i32(x: i64) -> bool {
    x >= (i32::MIN as i64) && x <= (i32::MAX as i64)
}

pub const fn in_range_u16(x: i64) -> bool {
    x >= 0 && x <= (u16::MAX as i64)
}

pub const fn in_range_u32(x: i64) -> bool {
    x >= 0 && x <= (u32::MAX as i64)
}

pub const fn f64_epsilon() -> f64 {
    f64::EPSILON
}

pub const fn target_usize_bits() -> i64 {
    usize::BITS as i64
}
