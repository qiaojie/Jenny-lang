// Rust 2024 reference parity for `std::fs::file`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FsError {
    NotFound,
    PermissionDenied,
    AlreadyExists,
    InvalidSeek,
    InvalidArgument,
    WriteZero,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PathBuf {
    pub depth: i64,
    pub is_abs: i64,
    pub readable: i64,
    pub initial_len: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RawBuf {
    pub cap: i64,
    pub len: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StringBuf {
    pub len: i64,
    pub cap: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct File {
    pub pos: i64,
    pub file_len: i64,
    pub open_flag: i64,
    pub append_mode: i64,
    pub synced: i64,
}

impl File {
    pub fn open_read(path: PathBuf) -> Result<Self, FsError> {
        if path.depth <= 0 {
            return Err(FsError::NotFound);
        }
        if path.readable != 1 {
            return Err(FsError::PermissionDenied);
        }
        Ok(Self {
            pos: 0,
            file_len: path.initial_len,
            open_flag: 1,
            append_mode: 0,
            synced: 1,
        })
    }

    pub fn create(path: PathBuf) -> Result<Self, FsError> {
        if path.depth <= 0 {
            return Err(FsError::NotFound);
        }
        if path.readable != 1 {
            return Err(FsError::PermissionDenied);
        }
        Ok(Self {
            pos: 0,
            file_len: 0,
            open_flag: 1,
            append_mode: 0,
            synced: 0,
        })
    }

    pub fn open_append(path: PathBuf) -> Result<Self, FsError> {
        if path.depth <= 0 {
            return Err(FsError::NotFound);
        }
        if path.readable != 1 {
            return Err(FsError::PermissionDenied);
        }
        Ok(Self {
            pos: path.initial_len,
            file_len: path.initial_len,
            open_flag: 1,
            append_mode: 1,
            synced: 1,
        })
    }

    pub fn read(&mut self, buf: &mut RawBuf, max: i64) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        if max < 0 || max > buf.cap {
            return Err(FsError::InvalidArgument);
        }
        if self.pos >= self.file_len || max == 0 {
            return Ok(0);
        }
        let avail = self.file_len - self.pos;
        let n = avail.min(max);
        self.pos += n;
        buf.len = n;
        Ok(n)
    }

    pub fn write(&mut self, data: &str) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        let n = data.len() as i64;
        if self.append_mode == 1 {
            self.pos = self.file_len;
        }
        self.pos += n;
        if self.pos > self.file_len {
            self.file_len = self.pos;
        }
        self.synced = 0;
        Ok(n)
    }

    pub fn seek_start(&mut self, offset: i64) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        if offset < 0 {
            return Err(FsError::InvalidSeek);
        }
        self.pos = offset;
        Ok(self.pos)
    }

    pub fn position(&self) -> i64 {
        self.pos
    }

    pub fn flush(&mut self) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        self.synced = 1;
        Ok(0)
    }

    pub fn close(self) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        Ok(0)
    }

    pub fn is_open(&self) -> bool {
        self.open_flag == 1
    }

    pub fn seek_end(&mut self, offset: i64) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        let target = self.file_len + offset;
        if target < 0 {
            return Err(FsError::InvalidSeek);
        }
        self.pos = target;
        Ok(target)
    }

    pub fn seek_current(&mut self, delta: i64) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        let target = self.pos + delta;
        if target < 0 {
            return Err(FsError::InvalidSeek);
        }
        self.pos = target;
        Ok(target)
    }

    pub fn read_to_end(&mut self, out: &mut StringBuf) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        let rem = (self.file_len - self.pos).max(0);
        self.pos = self.file_len;
        out.len += rem;
        if out.cap < out.len {
            out.cap = out.len;
        }
        Ok(rem)
    }

    pub fn write_all(&mut self, data: &str) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        let n = data.len() as i64;
        if n <= 0 {
            return Err(FsError::WriteZero);
        }
        if self.append_mode == 1 {
            self.pos = self.file_len;
        }
        self.pos += n;
        if self.pos > self.file_len {
            self.file_len = self.pos;
        }
        self.synced = 0;
        Ok(n)
    }

    pub fn sync_all(&mut self) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        self.synced = 1;
        Ok(0)
    }

    pub fn set_len(&mut self, new_len: i64) -> Result<i64, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        if new_len < 0 {
            return Err(FsError::InvalidArgument);
        }
        self.file_len = new_len;
        if self.pos > new_len {
            self.pos = new_len;
        }
        self.synced = 0;
        Ok(new_len)
    }

    pub fn read_string(path: PathBuf) -> Result<String, FsError> {
        if path.depth <= 0 {
            return Err(FsError::NotFound);
        }
        if path.readable != 1 {
            return Err(FsError::PermissionDenied);
        }
        if path.initial_len == 0 {
            Ok(String::new())
        } else {
            Ok(String::from("ok"))
        }
    }

    pub fn write_string(path: PathBuf, data: &str) -> Result<i64, FsError> {
        if path.depth <= 0 {
            return Err(FsError::NotFound);
        }
        if path.readable != 1 {
            return Err(FsError::PermissionDenied);
        }
        Ok(data.len() as i64)
    }

    pub fn copy_file(from: PathBuf, to: PathBuf) -> Result<i64, FsError> {
        if from.depth <= 0 || to.depth <= 0 {
            return Err(FsError::NotFound);
        }
        if from.readable != 1 || to.readable != 1 {
            return Err(FsError::PermissionDenied);
        }
        Ok(from.initial_len)
    }

    pub fn write_atomic(path: PathBuf, data: &str) -> Result<i64, FsError> {
        Self::write_string(path, data)
    }

    pub fn try_lock_exclusive(&mut self) -> Result<bool, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        self.synced = 1;
        Ok(true)
    }
}

