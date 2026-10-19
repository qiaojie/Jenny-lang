// Rust 2024 reference parity for `std::core::any`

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
    pub fn null_val() -> Self {
        Self { kind: AnyKind::Null, aux: 0, payload: 0 }
    }

    pub fn from_bool(b: bool) -> Self {
        Self { kind: AnyKind::Bool, aux: 0, payload: if b { 1 } else { 0 } }
    }

    pub fn from_i64(n: i64) -> Self {
        Self { kind: AnyKind::Int, aux: 0, payload: n }
    }

    pub fn from_extern(runtime_id: i64, handle: i64) -> Result<Self, TypeError> {
        if runtime_id <= 0 || handle == 0 {
            Err(TypeError::InvalidExternHandle)
        } else {
            Ok(Self { kind: AnyKind::Extern, aux: runtime_id, payload: handle })
        }
    }

    pub fn kind(self) -> AnyKind {
        self.kind
    }

    pub fn is_null(self) -> bool {
        self.kind == AnyKind::Null
    }

    pub fn as_bool(self) -> Result<bool, TypeError> {
        if self.kind == AnyKind::Bool {
            Ok(self.payload != 0)
        } else {
            Err(TypeError::KindMismatch)
        }
    }

    pub fn as_i64(self) -> Result<i64, TypeError> {
        if self.kind == AnyKind::Int {
            Ok(self.payload)
        } else {
            Err(TypeError::KindMismatch)
        }
    }

    pub fn as_extern_handle(self, expected_runtime_id: i64) -> Result<i64, TypeError> {
        if self.kind != AnyKind::Extern {
            Err(TypeError::KindMismatch)
        } else if self.aux != expected_runtime_id {
            Err(TypeError::RuntimeDomainMismatch)
        } else {
            Ok(self.payload)
        }
    }
}
