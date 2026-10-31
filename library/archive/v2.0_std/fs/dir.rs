// Rust 2024 reference parity for `std::fs::dir`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FsError {
    NotFound,
    PermissionDenied,
    AlreadyExists,
    DirectoryNotEmpty,
    NotADirectory,
    InvalidArgument,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PathBuf {
    pub depth: i64,
    pub is_abs: i64,
    pub exists_flag: i64,
    pub is_dir_flag: i64,
    pub entry_count: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DirEntry {
    pub entry_name: &'static str,
    pub parent_depth: i64,
    pub parent_is_abs: i64,
    pub kind_flag: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Dir {
    pub root_depth: i64,
    pub root_is_abs: i64,
    pub cursor: i64,
    pub total: i64,
    pub open_flag: i64,
}

impl DirEntry {
    pub fn name(&self) -> &'static str {
        self.entry_name
    }

    pub fn path(&self) -> PathBuf {
        PathBuf {
            depth: self.parent_depth + 1,
            is_abs: self.parent_is_abs,
            exists_flag: 1,
            is_dir_flag: if self.kind_flag == 2 { 1 } else { 0 },
            entry_count: 0,
        }
    }

    pub fn is_dir(&self) -> bool {
        self.kind_flag == 2
    }

    pub fn is_file(&self) -> bool {
        self.kind_flag == 1
    }
}

impl Dir {
    pub fn create(path: PathBuf) -> Result<i64, FsError> {
        if path.depth <= 0 {
            return Err(FsError::NotFound);
        }
        if path.exists_flag != 0 {
            return Err(FsError::AlreadyExists);
        }
        Ok(0)
    }

    pub fn create_all(path: PathBuf) -> Result<i64, FsError> {
        if path.depth <= 0 {
            return Err(FsError::InvalidArgument);
        }
        Ok(path.depth)
    }

    pub fn remove(path: PathBuf) -> Result<i64, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        if path.is_dir_flag != 1 {
            return Err(FsError::NotADirectory);
        }
        if path.entry_count != 0 {
            return Err(FsError::DirectoryNotEmpty);
        }
        Ok(0)
    }

    pub fn remove_all(path: PathBuf) -> Result<i64, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        Ok(path.entry_count + 1)
    }

    pub fn open(path: PathBuf) -> Result<Self, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        if path.is_dir_flag != 1 {
            return Err(FsError::NotADirectory);
        }
        Ok(Self {
            root_depth: path.depth,
            root_is_abs: path.is_abs,
            cursor: 0,
            total: path.entry_count,
            open_flag: 1,
        })
    }

    pub fn next_entry(&mut self) -> Result<Option<DirEntry>, FsError> {
        if self.open_flag != 1 {
            return Err(FsError::Closed);
        }
        if self.cursor >= self.total {
            return Ok(None);
        }
        let idx = self.cursor;
        self.cursor += 1;
        let k = if idx % 2 == 0 { 1 } else { 2 };
        Ok(Some(DirEntry {
            entry_name: "entry",
            parent_depth: self.root_depth,
            parent_is_abs: self.root_is_abs,
            kind_flag: k,
        }))
    }

    pub fn close(self) -> i64 {
        0
    }

    pub fn rename(from: PathBuf, to: PathBuf) -> Result<i64, FsError> {
        if from.depth <= 0 || from.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        if to.depth <= 0 {
            return Err(FsError::InvalidArgument);
        }
        if to.exists_flag != 0 {
            return Err(FsError::AlreadyExists);
        }
        Ok(0)
    }

    pub fn list(path: PathBuf) -> Result<Vec<DirEntry>, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        if path.is_dir_flag != 1 {
            return Err(FsError::NotADirectory);
        }
        Ok(Vec::new())
    }

    pub fn walk(root: PathBuf, max_depth: i64) -> Result<Vec<DirEntry>, FsError> {
        if root.depth <= 0 || root.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        if root.is_dir_flag != 1 {
            return Err(FsError::NotADirectory);
        }
        if max_depth < 0 {
            return Err(FsError::InvalidArgument);
        }
        Ok(Vec::new())
    }

    pub fn current_dir() -> Result<PathBuf, FsError> {
        Ok(PathBuf {
            depth: 2,
            is_abs: 1,
            exists_flag: 1,
            is_dir_flag: 1,
            entry_count: 0,
        })
    }

    pub fn set_current_dir(path: PathBuf) -> Result<i64, FsError> {
        if path.depth <= 0 || path.exists_flag != 1 {
            return Err(FsError::NotFound);
        }
        if path.is_dir_flag != 1 {
            return Err(FsError::NotADirectory);
        }
        Ok(0)
    }

    pub fn create_temp(prefix: &str) -> Result<PathBuf, FsError> {
        if prefix.is_empty() {
            return Err(FsError::InvalidArgument);
        }
        Ok(PathBuf {
            depth: 2,
            is_abs: 1,
            exists_flag: 1,
            is_dir_flag: 1,
            entry_count: 0,
        })
    }
}

