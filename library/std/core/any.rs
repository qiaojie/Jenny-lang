// Rust reference baseline for std::core::any (Stage 1 + Stage 2: 15 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TypeError {
    KindMismatch,
    InvalidExternHandle,
    RuntimeDomainMismatch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnyKind {
    Null,
    Bool,
    Int,
    FixedMilli,
    Str,
    Extern,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Any {
    pub kind: AnyKind,
    pub aux: i64,
    pub payload: i64,
}

impl Any {
    pub fn null_val() -> Any {
        Any { kind: AnyKind::Null, aux: 0, payload: 0 }
    }

    pub fn from_bool(b: bool) -> Any {
        Any { kind: AnyKind::Bool, aux: 0, payload: if b { 1 } else { 0 } }
    }

    pub fn from_i64(n: i64) -> Any {
        Any { kind: AnyKind::Int, aux: 0, payload: n }
    }

    pub fn from_fixed_milli(scaled_milli: i64) -> Any {
        Any { kind: AnyKind::FixedMilli, aux: 0, payload: scaled_milli }
    }

    pub fn from_extern(runtime_id: i64, handle: i64) -> Result<Any, TypeError> {
        if runtime_id <= 0 || handle == 0 {
            return Err(TypeError::InvalidExternHandle);
        }
        Ok(Any { kind: AnyKind::Extern, aux: runtime_id, payload: handle })
    }

    pub fn kind(&self) -> AnyKind {
        self.kind
    }

    pub fn is_null(&self) -> bool {
        self.kind == AnyKind::Null
    }

    pub fn is_int(&self) -> bool {
        self.kind == AnyKind::Int
    }

    pub fn is_bool(&self) -> bool {
        self.kind == AnyKind::Bool
    }

    pub fn is_extern(&self) -> bool {
        self.kind == AnyKind::Extern
    }

    pub fn as_bool(&self) -> Result<bool, TypeError> {
        if self.kind != AnyKind::Bool {
            return Err(TypeError::KindMismatch);
        }
        Ok(self.payload != 0)
    }

    pub fn as_i64(&self) -> Result<i64, TypeError> {
        if self.kind != AnyKind::Int {
            return Err(TypeError::KindMismatch);
        }
        Ok(self.payload)
    }

    pub fn as_fixed_milli(&self) -> Result<i64, TypeError> {
        if self.kind != AnyKind::FixedMilli {
            return Err(TypeError::KindMismatch);
        }
        Ok(self.payload)
    }

    pub fn as_extern_handle(&self, expected_runtime_id: i64) -> Result<i64, TypeError> {
        if self.kind != AnyKind::Extern {
            return Err(TypeError::KindMismatch);
        }
        if self.aux != expected_runtime_id {
            return Err(TypeError::RuntimeDomainMismatch);
        }
        Ok(self.payload)
    }

    pub fn equals_scalar(&self, other: Any) -> bool {
        self.kind == other.kind && self.aux == other.aux && self.payload == other.payload
    }

    pub fn from_str_handle(str_slot: i64) -> Any {
        Any { kind: AnyKind::Str, aux: 0, payload: str_slot }
    }

    pub fn as_str_handle(&self) -> Result<i64, TypeError> {
        if self.kind != AnyKind::Str {
            return Err(TypeError::KindMismatch);
        }
        Ok(self.payload)
    }

    pub fn runtime_id(&self) -> i64 {
        self.aux
    }
}
