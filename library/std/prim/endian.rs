// Rust 2024 reference parity for `std::prim::endian`

pub fn bswap_u16(val: u16) -> u16 {
    val.swap_bytes()
}

pub fn bswap_u32(val: u32) -> u32 {
    val.swap_bytes()
}

pub fn bswap_u64(val: u64) -> u64 {
    val.swap_bytes()
}

pub fn u16_to_le_bytes(val: u16) -> (u8, u8) {
    let [b0, b1] = val.to_le_bytes();
    (b0, b1)
}

pub fn u16_from_le_bytes(b0: u8, b1: u8) -> u16 {
    u16::from_le_bytes([b0, b1])
}

pub fn u16_to_be_bytes(val: u16) -> (u8, u8) {
    let [b0, b1] = val.to_be_bytes();
    (b0, b1)
}

pub fn u16_from_be_bytes(b0: u8, b1: u8) -> u16 {
    u16::from_be_bytes([b0, b1])
}

pub fn u32_to_le_bytes(val: u32) -> [u8; 4] {
    val.to_le_bytes()
}

pub fn u32_from_le_bytes(bytes: [u8; 4]) -> u32 {
    u32::from_le_bytes(bytes)
}

pub fn u32_to_be_bytes(val: u32) -> [u8; 4] {
    val.to_be_bytes()
}

pub fn u32_from_be_bytes(bytes: [u8; 4]) -> u32 {
    u32::from_be_bytes(bytes)
}

pub fn u64_to_le_bytes(val: u64) -> [u8; 8] {
    val.to_le_bytes()
}

pub fn u64_from_le_bytes(bytes: [u8; 8]) -> u64 {
    u64::from_le_bytes(bytes)
}

pub fn u64_to_be_bytes(val: u64) -> [u8; 8] {
    val.to_be_bytes()
}

pub fn u64_from_be_bytes(bytes: [u8; 8]) -> u64 {
    u64::from_be_bytes(bytes)
}

pub fn f64_to_le_bytes(val: f64) -> [u8; 8] {
    val.to_le_bytes()
}

pub fn f64_from_le_bytes(bytes: [u8; 8]) -> f64 {
    f64::from_le_bytes(bytes)
}
