// Rust reference baseline for std::thread::os_sync (Stage 1 - Stage 4: 12 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncError {
    InvalidTimeout,
    InvalidShmKey,
    OwnerAbandoned,
    NotLockOwner,
    InvalidPermitCount,
    PermitOverflow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OsEvent {
    pub manual_reset: bool,
    pub is_signaled: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RobustNamedMutex {
    pub shm_key: i64,
    pub owner_pid: i64,
    pub is_locked: bool,
    pub is_abandoned: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OsSemaphore {
    pub permits: i64,
    pub max_permits: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileAdvisoryLock {
    pub fd: i64,
}

impl OsEvent {
    pub fn new(manual_reset: bool) -> Self {
        Self {
            manual_reset,
            is_signaled: false,
        }
    }

    pub fn notify_signal(&mut self) {
        self.is_signaled = true;
    }

    pub fn wait_timeout(&mut self, timeout_ms: i64) -> Result<bool, SyncError> {
        if timeout_ms < 0 {
            return Err(SyncError::InvalidTimeout);
        }
        if self.is_signaled {
            if !self.manual_reset {
                self.is_signaled = false;
            }
            Ok(true)
        } else {
            Ok(false)
        }
    }

    pub fn bind_completion_cell(&mut self, cell_id: i64) -> Result<(), SyncError> {
        if cell_id <= 0 {
            return Err(SyncError::InvalidShmKey);
        }
        Ok(())
    }
}

impl RobustNamedMutex {
    pub fn open_or_create(shm_key: i64) -> Result<Self, SyncError> {
        if shm_key <= 0 {
            return Err(SyncError::InvalidShmKey);
        }
        Ok(Self {
            shm_key,
            owner_pid: 0,
            is_locked: false,
            is_abandoned: false,
        })
    }

    pub fn acquire_robust(&mut self, pid: i64, prev_owner_crashed: bool) -> Result<i64, SyncError> {
        if pid <= 0 {
            return Err(SyncError::NotLockOwner);
        }
        self.is_locked = true;
        self.owner_pid = pid;
        if prev_owner_crashed {
            self.is_abandoned = true;
            return Err(SyncError::OwnerAbandoned);
        }
        self.is_abandoned = false;
        Ok(pid)
    }

    pub fn mark_consistent_and_unlock(&mut self, pid: i64) -> Result<(), SyncError> {
        if !self.is_locked || self.owner_pid != pid {
            return Err(SyncError::NotLockOwner);
        }
        self.is_abandoned = false;
        self.is_locked = false;
        self.owner_pid = 0;
        Ok(())
    }

    pub fn drop(self) {}
}

impl OsSemaphore {
    pub fn new(initial_permits: i64, max_permits: i64) -> Result<Self, SyncError> {
        if initial_permits < 0 || max_permits <= 0 || initial_permits > max_permits {
            return Err(SyncError::InvalidPermitCount);
        }
        Ok(Self {
            permits: initial_permits,
            max_permits,
        })
    }

    pub fn acquire_timeout(&mut self, timeout_ms: i64) -> Result<bool, SyncError> {
        if timeout_ms < 0 {
            return Err(SyncError::InvalidTimeout);
        }
        if self.permits > 0 {
            self.permits -= 1;
            Ok(true)
        } else {
            Ok(false)
        }
    }

    pub fn release_one(&mut self) -> Result<i64, SyncError> {
        if self.permits >= self.max_permits {
            return Err(SyncError::PermitOverflow);
        }
        self.permits += 1;
        Ok(self.permits)
    }
}

impl FileAdvisoryLock {
    pub fn try_lock_exclusive(fd: i64, offset: i64, len: i64) -> Result<bool, SyncError> {
        if fd < 0 || offset < 0 || len <= 0 {
            return Err(SyncError::InvalidPermitCount);
        }
        Ok(true)
    }
}
