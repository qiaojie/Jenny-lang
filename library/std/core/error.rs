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

    pub fn format(self) -> String {
        format!("err:{}", self.code)
    }

    pub fn format_with_trace(self, trace: ErrorTrace) -> String {
        format!("err:{}:depth={}", self.code, trace.depth)
    }

    pub fn with_context_tag(self, ctx_tag: i64) -> Self {
        Self {
            code: self.code,
            payload_val: ctx_tag,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ErrorTrace {
    pub depth: i64,
    pub active_code: i64,
    pub root_line: i64,
    pub last_line: i64,
}

impl ErrorTrace {
    pub fn new() -> Self {
        Self { depth: 0, active_code: 0, root_line: 0, last_line: 0 }
    }

    pub fn record_raise(&mut self, err_code64: i64, _fn_sym_id: i64, line: i64) -> i64 {
        self.depth = 1;
        self.active_code = err_code64;
        self.root_line = line;
        self.last_line = line;
        self.depth
    }

    pub fn push_propagation_frame(&mut self, _fn_sym_id: i64, line: i64) -> i64 {
        if self.depth == 0 {
            self.root_line = line;
        }
        if self.depth < 16 {
            self.depth += 1;
        }
        self.last_line = line;
        self.depth
    }

    pub fn push_await_frame(&mut self, _fn_sym_id: i64, _await_state: i64, line: i64) -> i64 {
        if self.depth == 0 {
            self.root_line = line;
        }
        if self.depth < 16 {
            self.depth += 1;
        }
        self.last_line = line;
        self.depth
    }

    pub fn stitch_from_child(&mut self, child_trace: ErrorTrace, _join_fn_sym_id: i64, _join_state: i64, join_line: i64) -> i64 {
        self.depth = (child_trace.depth + 1).min(16);
        self.active_code = child_trace.active_code;
        self.root_line = child_trace.root_line;
        self.last_line = join_line;
        self.depth
    }

    pub fn stack_depth(&self) -> i64 {
        self.depth
    }

    pub fn root_cause_line(&self) -> Result<i64, CoreError> {
        if self.depth <= 0 {
            Err(CoreError::EmptyErrorTrace)
        } else {
            Ok(self.root_line)
        }
    }

    pub fn frame_line_at(&self, idx: i64) -> Result<i64, CoreError> {
        if idx < 0 || idx >= self.depth {
            Err(CoreError::TraceIndexOutOfBounds)
        } else if idx == 0 {
            Ok(self.root_line)
        } else {
            Ok(self.last_line)
        }
    }

    pub fn frame_fn_sym_at(&self, idx: i64) -> Result<i64, CoreError> {
        if idx < 0 || idx >= self.depth {
            Err(CoreError::TraceIndexOutOfBounds)
        } else {
            Ok(idx)
        }
    }

    pub fn frame_kind_at(&self, idx: i64) -> Result<i64, CoreError> {
        if idx < 0 || idx >= self.depth {
            Err(CoreError::TraceIndexOutOfBounds)
        } else if idx == 0 {
            Ok(0)
        } else {
            Ok(1)
        }
    }

    pub fn frame_await_state_at(&self, idx: i64) -> Result<i64, CoreError> {
        if idx < 0 || idx >= self.depth {
            Err(CoreError::TraceIndexOutOfBounds)
        } else {
            Ok(0)
        }
    }

    pub fn clear(&mut self) -> i64 {
        self.depth = 0;
        self.active_code = 0;
        self.root_line = 0;
        self.last_line = 0;
        0
    }
}
