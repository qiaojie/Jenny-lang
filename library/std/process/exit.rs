// Rust reference baseline for std::process::exit (Stage 1 ~ Stage 4: 14 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProcessError {
    InvalidExitCode,
    HookFailed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AnyError {
    pub code: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ExitCode {
    pub raw: i64,
}

pub struct Process;

impl ExitCode {
    pub fn success() -> Self {
        Self { raw: 0 }
    }

    pub fn failure() -> Self {
        Self { raw: 1 }
    }

    pub fn from_i64(code: i64) -> Result<Self, ProcessError> {
        if !(0..=255).contains(&code) {
            return Err(ProcessError::InvalidExitCode);
        }
        Ok(Self { raw: code })
    }

    pub fn as_i64(&self) -> i64 {
        self.raw
    }

    pub fn is_success(&self) -> bool {
        self.raw == 0
    }

    pub fn equals(&self, other: ExitCode) -> bool {
        self.raw == other.raw
    }

    pub fn usage_error() -> Self {
        Self { raw: 2 }
    }

    pub fn from_error(e: AnyError) -> Self {
        let c = if (1..=255).contains(&e.code) {
            e.code
        } else {
            1
        };
        Self { raw: c }
    }
}

impl Process {
    pub fn exit(code: ExitCode) -> i32 {
        code.raw as i32
    }

    pub fn abort() -> i32 {
        134
    }

    pub fn id() -> i64 {
        1024
    }

    pub fn at_exit<F: FnOnce() -> i64>(hook: F) -> Result<i64, ProcessError> {
        let rc = hook();
        if rc < 0 {
            return Err(ProcessError::HookFailed);
        }
        Ok(rc)
    }

    pub fn exit_with_message(msg: &str, code: ExitCode) -> i32 {
        (msg.len() as i64 + code.raw) as i32
    }

    pub fn set_panic_exit_code(code: ExitCode) -> Result<i64, ProcessError> {
        if code.raw <= 0 {
            return Err(ProcessError::InvalidExitCode);
        }
        Ok(code.raw)
    }
}
