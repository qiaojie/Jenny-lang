// Rust reference baseline for std::process::command (Stage 1 ~ Stage 4: 23 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProcessError {
    NotFound,
    PermissionDenied,
    PipeNotConfigured,
    InvalidArgument,
    AlreadyExited,
    IoFailure,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ExitStatus {
    pub raw_code: i64,
    pub signaled: bool,
}

impl ExitStatus {
    pub fn code(&self) -> Option<i64> {
        if self.signaled {
            None
        } else {
            Some(self.raw_code)
        }
    }

    pub fn success(&self) -> bool {
        !self.signaled && self.raw_code == 0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Output {
    pub exit_code: i64,
    pub signaled: bool,
    pub stdout_len: i64,
    pub stderr_len: i64,
}

#[derive(Debug, Clone)]
pub struct Command<'a> {
    pub program: &'a str,
    pub arg_count: i64,
    pub env_count: i64,
    pub work_dir_depth: i64,
    pub stdin_pipe: bool,
    pub stdout_pipe: bool,
    pub stderr_pipe: bool,
}

#[derive(Debug, Clone)]
pub struct Child {
    pub pid: i64,
    pub running: bool,
    pub exit_code: i64,
    pub signaled: bool,
    pub stdin_pipe: bool,
    pub stdout_pipe: bool,
    pub stderr_pipe: bool,
    pub stdin_bytes: i64,
    pub stdout_avail: i64,
}

impl<'a> Command<'a> {
    pub fn new(program: &'a str) -> Self {
        assert!(!program.is_empty());
        Self {
            program,
            arg_count: 0,
            env_count: 0,
            work_dir_depth: 0,
            stdin_pipe: false,
            stdout_pipe: false,
            stderr_pipe: false,
        }
    }

    pub fn arg(&mut self, _a: &str) -> i64 {
        self.arg_count += 1;
        self.arg_count
    }

    pub fn args(&mut self, list: &[&str]) -> i64 {
        self.arg_count += list.len() as i64;
        self.arg_count
    }

    pub fn env_var(&mut self, _key: &str, _value: &str) -> i64 {
        self.env_count += 1;
        self.env_count
    }

    pub fn current_dir(&mut self, dir_depth: i64) -> i64 {
        self.work_dir_depth = dir_depth;
        self.work_dir_depth
    }

    pub fn stdout_piped(&mut self) -> i64 {
        self.stdout_pipe = true;
        1
    }

    pub fn stdin_piped(&mut self) -> i64 {
        self.stdin_pipe = true;
        1
    }

    pub fn stderr_piped(&mut self) -> i64 {
        self.stderr_pipe = true;
        1
    }

    pub fn spawn(self) -> Result<Child, ProcessError> {
        if self.program == "missing_bin" {
            return Err(ProcessError::NotFound);
        }
        Ok(Child {
            pid: 1024,
            running: true,
            exit_code: 0,
            signaled: false,
            stdin_pipe: self.stdin_pipe,
            stdout_pipe: self.stdout_pipe,
            stderr_pipe: self.stderr_pipe,
            stdin_bytes: 0,
            stdout_avail: 0,
        })
    }

    pub fn output(self) -> Result<Output, ProcessError> {
        if self.program == "missing_bin" {
            return Err(ProcessError::NotFound);
        }
        Ok(Output {
            exit_code: 0,
            signaled: false,
            stdout_len: self.arg_count * 4,
            stderr_len: 0,
        })
    }

    pub fn status(self) -> Result<ExitStatus, ProcessError> {
        if self.program == "missing_bin" {
            return Err(ProcessError::NotFound);
        }
        Ok(ExitStatus {
            raw_code: 0,
            signaled: false,
        })
    }

    pub fn new_process_group(&mut self) -> i64 {
        1
    }
}

impl Child {
    pub fn id(&self) -> i64 {
        self.pid
    }

    pub fn wait(mut self) -> Result<ExitStatus, ProcessError> {
        self.running = false;
        Ok(ExitStatus {
            raw_code: self.exit_code,
            signaled: self.signaled,
        })
    }

    pub fn try_wait(&mut self) -> Result<Option<ExitStatus>, ProcessError> {
        if self.running {
            Ok(None)
        } else {
            Ok(Some(ExitStatus {
                raw_code: self.exit_code,
                signaled: self.signaled,
            }))
        }
    }

    pub fn kill(&mut self) -> Result<i64, ProcessError> {
        self.running = false;
        self.signaled = true;
        Ok(0)
    }

    pub fn write_stdin(&mut self, data: &str) -> Result<i64, ProcessError> {
        if !self.stdin_pipe {
            return Err(ProcessError::PipeNotConfigured);
        }
        let n = data.len() as i64;
        self.stdin_bytes += n;
        if self.stdout_pipe {
            self.stdout_avail += n;
        }
        Ok(n)
    }

    pub fn read_stdout(&mut self, buf_cap: i64, max: i64) -> Result<i64, ProcessError> {
        if !self.stdout_pipe {
            return Err(ProcessError::PipeNotConfigured);
        }
        if max < 0 || max > buf_cap {
            return Err(ProcessError::InvalidArgument);
        }
        let n = self.stdout_avail.min(max);
        self.stdout_avail -= n;
        Ok(n)
    }

    pub fn close_stdin(&mut self) -> Result<i64, ProcessError> {
        if !self.stdin_pipe {
            return Err(ProcessError::PipeNotConfigured);
        }
        self.stdin_pipe = false;
        Ok(0)
    }

    pub fn wait_timeout(&mut self, ms: i64) -> Result<Option<ExitStatus>, ProcessError> {
        if ms < 0 {
            return Err(ProcessError::InvalidArgument);
        }
        if ms == 0 && self.running {
            return Ok(None);
        }
        self.running = false;
        Ok(Some(ExitStatus {
            raw_code: self.exit_code,
            signaled: self.signaled,
        }))
    }

    pub fn send_signal(&mut self, sig: i64) -> Result<i64, ProcessError> {
        if sig <= 0 || sig > 64 {
            return Err(ProcessError::InvalidArgument);
        }
        self.running = false;
        self.signaled = true;
        Ok(0)
    }
}
