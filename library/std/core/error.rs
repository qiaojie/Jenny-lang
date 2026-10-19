// Rust 2024 reference parity for `std::core::error`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CoreError {
    InvalidHashPart,
    EmptyErrorTrace,
    TraceIndexOutOfBounds,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AnyError {
    pub code: i64,
    pub payload_val: i64,
}

pub fn compose_error_code(type_hash32: i64, variant_hash32: i64) -> i64 {
    (type_hash32 << 32) | (variant_hash32 & 0xFFFF_FFFF)
}

pub fn extract_type_hash(err_code64: i64) -> i64 {
    (err_code64 >> 32) & 0xFFFF_FFFF
}

pub fn extract_variant_hash(err_code64: i64) -> i64 {
    err_code64 & 0xFFFF_FFFF
}

pub fn pack_payload_u32x2(high32: i64, low32: i64) -> i64 {
    (high32 << 32) | (low32 & 0xFFFF_FFFF)
}

pub fn unpack_payload_high32(payload64: i64) -> i64 {
    (payload64 >> 32) & 0xFFFF_FFFF
}

pub fn unpack_payload_low32(payload64: i64) -> i64 {
    payload64 & 0xFFFF_FFFF
}

impl AnyError {
    pub fn from_parts(type_hash32: i64, variant_hash32: i64, payload: i64) -> Result<Self, CoreError> {
        if !(1..=0x7FFF_FFFF).contains(&type_hash32) || !(1..=0xFFFF_FFFF).contains(&variant_hash32) {
            return Err(CoreError::InvalidHashPart);
        }
        Ok(Self {
            code: compose_error_code(type_hash32, variant_hash32),
            payload_val: payload,
        })
    }

    pub fn error_code(self) -> i64 {
        self.code
    }

    pub fn type_hash(self) -> i64 {
        extract_type_hash(self.code)
    }

    pub fn variant_hash(self) -> i64 {
        extract_variant_hash(self.code)
    }

    pub fn payload(self) -> i64 {
        self.payload_val
    }

    pub fn matches_type(self, expected_type_hash32: i64) -> bool {
        self.type_hash() == expected_type_hash32
    }

    pub fn matches_exact(self, expected_type_hash32: i64, expected_variant_hash32: i64) -> bool {
        self.type_hash() == expected_type_hash32 && self.variant_hash() == expected_variant_hash32
    }
}
