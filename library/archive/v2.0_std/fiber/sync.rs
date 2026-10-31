//! Equivalent Idiomatic Rust Baseline for `std::fiber::sync` (Stage 1 - Stage 4: 14 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncError {
    WouldDeadlock,
    NotLocked,
    InvalidPermits,
    InsufficientPermits,
    PermitOverflow,
    NegativeWaitGroupCounter,
    PendingTasksRemain,
}

#[derive(Debug, Clone, Copy)]
pub struct AsyncMutex {
    pub is_locked: bool,
    pub protected_val: i64,
    pub lock_epochs: i64,
}

impl AsyncMutex {
    pub fn new(initial_val: i64) -> Self {
        Self {
            is_locked: false,
            protected_val: initial_val,
            lock_epochs: 0,
        }
    }

    pub fn lock_acquire(&mut self) -> Result<i64, SyncError> {
        if self.is_locked {
            return Err(SyncError::WouldDeadlock);
        }
        self.is_locked = true;
        self.lock_epochs += 1;
        Ok(self.protected_val)
    }

    pub fn unlock_release(&mut self, new_val: i64) -> Result<i64, SyncError> {
        if !self.is_locked {
            return Err(SyncError::NotLocked);
        }
        self.is_locked = false;
        self.protected_val = new_val;
        Ok(new_val)
    }

    pub fn try_lock(&mut self) -> bool {
        if self.is_locked {
            return false;
        }
        self.is_locked = true;
        self.lock_epochs += 1;
        true
    }

    pub fn read_locked_val(&self) -> Result<i64, SyncError> {
        if !self.is_locked {
            return Err(SyncError::NotLocked);
        }
        Ok(self.protected_val)
    }
}

#[derive(Debug, Clone, Copy)]
pub struct AsyncSemaphore {
    pub max_permits: i64,
    pub available: i64,
}

impl AsyncSemaphore {
    pub fn new(max_permits: i64) -> Result<Self, SyncError> {
        if max_permits <= 0 {
            return Err(SyncError::InvalidPermits);
        }
        Ok(Self {
            max_permits,
            available: max_permits,
        })
    }

    pub fn acquire(&mut self, count: i64) -> Result<i64, SyncError> {
        if count <= 0 || count > self.available {
            return Err(SyncError::InsufficientPermits);
        }
        self.available -= count;
        Ok(self.available)
    }

    pub fn release(&mut self, count: i64) -> Result<i64, SyncError> {
        if count <= 0 || self.available + count > self.max_permits {
            return Err(SyncError::PermitOverflow);
        }
        self.available += count;
        Ok(self.available)
    }

    pub fn available_permits(&self) -> i64 {
        self.available
    }

    pub fn try_acquire(&mut self, count: i64) -> bool {
        if count <= 0 || count > self.available {
            return false;
        }
        self.available -= count;
        true
    }
}

#[derive(Debug, Clone, Copy)]
pub struct WaitGroup {
    pub pending: i64,
    pub completed_total: i64,
}

impl WaitGroup {
    pub fn new() -> Self {
        Self {
            pending: 0,
            completed_total: 0,
        }
    }

    pub fn add_delta(&mut self, delta: i64) -> Result<i64, SyncError> {
        if self.pending + delta < 0 {
            return Err(SyncError::NegativeWaitGroupCounter);
        }
        if delta < 0 {
            self.completed_total -= delta;
        }
        self.pending += delta;
        Ok(self.pending)
    }

    pub fn done_one(&mut self) -> Result<i64, SyncError> {
        if self.pending <= 0 {
            return Err(SyncError::NegativeWaitGroupCounter);
        }
        self.pending -= 1;
        self.completed_total += 1;
        Ok(self.pending)
    }

    pub fn wait_zero(&self) -> Result<i64, SyncError> {
        if self.pending != 0 {
            return Err(SyncError::PendingTasksRemain);
        }
        Ok(self.completed_total)
    }
}
