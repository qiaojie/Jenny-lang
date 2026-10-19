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
