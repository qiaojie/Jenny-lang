// Rust 2024 reference parity for `std::fs::meta`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FsError {
    NotFound,
    PermissionDenied,
    InvalidArgument,
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SystemTime {
    pub secs: i64,
    pub nanos: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PathBuf {
    pub depth: i64,
    pub exists_flag: i64,
    pub kind_flag: i64,
    pub is_link_flag: i64,
    pub size_bytes: i64,
    pub mode_bits: i64,
    pub mtime_secs: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Metadata {
    pub byte_len: i64,
    pub entry_kind: i64,
    pub symlink_flag: i64,
    pub mode: i64,
    pub mtime_secs: i64,
}

impl Metadata {
    pub fn of(path: PathBuf) -> Result<Self, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        Ok(Self {
            byte_len: path.size_bytes,
            entry_kind: path.kind_flag,
            symlink_flag: 0,
            mode: path.mode_bits,
            mtime_secs: path.mtime_secs,
        })
    }

    pub fn of_link(path: PathBuf) -> Result<Self, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        let kind = if path.is_link_flag == 1 { 0 } else { path.kind_flag };
        Ok(Self {
            byte_len: path.size_bytes,
            entry_kind: kind,
            symlink_flag: path.is_link_flag,
            mode: path.mode_bits,
            mtime_secs: path.mtime_secs,
        })
    }

    pub fn exists(path: PathBuf) -> bool {
        path.depth > 0 && path.exists_flag == 1
    }

    pub fn len(&self) -> i64 {
        self.byte_len
    }

    pub fn is_file(&self) -> bool {
        self.entry_kind == 1
    }

    pub fn is_dir(&self) -> bool {
        self.entry_kind == 2
    }

    pub fn is_symlink(&self) -> bool {
        self.symlink_flag == 1
    }

    pub fn is_readonly(&self) -> bool {
        self.mode < 384
    }

    pub fn modified(&self) -> Result<SystemTime, FsError> {
        if self.mtime_secs < 0 {
            return Err(FsError::Unsupported);
        }
        Ok(SystemTime {
            secs: self.mtime_secs,
            nanos: 0,
        })
    }

    pub fn permissions_mode(&self) -> i64 {
        self.mode
    }

    pub fn set_permissions_mode(path: PathBuf, mode: i64) -> Result<i64, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        if !(0..=4095).contains(&mode) {
            return Err(FsError::InvalidArgument);
        }
        Ok(mode)
    }

    pub fn is_file_at(path: PathBuf) -> bool {
        path.depth > 0 && path.exists_flag == 1 && path.kind_flag == 1
    }

    pub fn is_dir_at(path: PathBuf) -> bool {
        path.depth > 0 && path.exists_flag == 1 && path.kind_flag == 2
    }

    pub fn accessed(&self) -> Result<SystemTime, FsError> {
        self.modified()
    }

    pub fn canonicalize(path: PathBuf) -> Result<PathBuf, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        Ok(PathBuf {
            depth: path.depth,
            exists_flag: 1,
            kind_flag: path.kind_flag,
            is_link_flag: 0,
            size_bytes: path.size_bytes,
            mode_bits: path.mode_bits,
            mtime_secs: path.mtime_secs,
        })
    }

    pub fn same_file(a: PathBuf, b: PathBuf) -> Result<bool, FsError> {
        if a.depth <= 0 || a.exists_flag != 1 || b.depth <= 0 || b.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        Ok(a.depth == b.depth && a.size_bytes == b.size_bytes && a.mtime_secs == b.mtime_secs)
    }
}

