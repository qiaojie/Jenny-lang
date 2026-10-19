// Rust reference baseline for std::thread::sync (Stage 1 - Stage 4: 17 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncError {
    InvalidLockLevel,
    LockOrderViolation,
    SelfReentrantDeadlock,
    NotLockOwner,
    AliasedSameLock,
    DeadlockCycleDetected,
    InvalidTimeout,
    TimeoutExpired,
    LockContended,
    OwnerAbandoned,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OsMutex {
    pub protected_val: i64,
    pub level: i64,
    pub lock_id: i64,
    pub is_locked: bool,
    pub owner_id: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WaitForGraph {
    pub max_depth: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FutexWord {
    pub val: i32,
    pub waiters: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OsOnceCell {
    pub val: i64,
    pub is_initialized: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OsRwLock {
    pub val: i64,
    pub readers: i64,
    pub writer_active: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OsCondvar {
    pub wait_count: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OsBarrier {
    pub party_count: i64,
    pub arrived: i64,
}

pub fn lock_pair_ordered(
    mtx_a: &mut OsMutex,
    mtx_b: &mut OsMutex,
    actor_id: i64,
) -> Result<(i64, i64), SyncError> {
    if mtx_a.lock_id == mtx_b.lock_id {
        return Err(SyncError::AliasedSameLock);
    }
    if actor_id <= 0 {
        return Err(SyncError::InvalidLockLevel);
    }
    if mtx_a.is_locked || mtx_b.is_locked {
        return Err(SyncError::LockContended);
    }
    mtx_a.is_locked = true;
    mtx_a.owner_id = actor_id;
    mtx_b.is_locked = true;
    mtx_b.owner_id = actor_id;
    Ok((mtx_a.protected_val, mtx_b.protected_val))
}

impl OsMutex {
    pub fn with_level(initial_val: i64, lock_level: i64) -> Result<Self, SyncError> {
        if lock_level <= 0 {
            return Err(SyncError::InvalidLockLevel);
        }
        Ok(Self {
            protected_val: initial_val,
            level: lock_level,
            lock_id: lock_level,
            is_locked: false,
            owner_id: 0,
        })
    }

    pub fn lock_checked(
        &mut self,
        caller_actor_id: i64,
        caller_max_held_level: i64,
    ) -> Result<i64, SyncError> {
        if caller_actor_id <= 0 {
            return Err(SyncError::InvalidLockLevel);
        }
        if self.owner_id == caller_actor_id {
            return Err(SyncError::SelfReentrantDeadlock);
        }
        if self.level <= caller_max_held_level {
            return Err(SyncError::LockOrderViolation);
        }
        if self.is_locked {
            return Err(SyncError::LockContended);
        }
        self.is_locked = true;
        self.owner_id = caller_actor_id;
        Ok(self.protected_val)
    }

    pub fn unlock_checked(&mut self, caller_actor_id: i64, next_val: i64) -> Result<(), SyncError> {
        if !self.is_locked || self.owner_id != caller_actor_id {
            return Err(SyncError::NotLockOwner);
        }
        self.is_locked = false;
        self.owner_id = 0;
        self.protected_val = next_val;
        Ok(())
    }

    pub fn try_lock(&mut self, caller_actor_id: i64) -> bool {
        if self.is_locked || caller_actor_id <= 0 {
            return false;
        }
        self.is_locked = true;
        self.owner_id = caller_actor_id;
        true
    }

    pub fn enable_priority_inherit(&mut self) -> Result<(), SyncError> {
        if self.is_locked {
            return Err(SyncError::LockContended);
        }
        Ok(())
    }
}

impl WaitForGraph {
    pub fn detect_cycle(
        actor_id: i64,
        target_lock_owner_id: i64,
        next_waiting_owner_id: i64,
    ) -> Result<bool, SyncError> {
        if actor_id == target_lock_owner_id || actor_id == next_waiting_owner_id {
            return Err(SyncError::DeadlockCycleDetected);
        }
        Ok(false)
    }
}

impl FutexWord {
    pub fn new(initial: i32) -> Self {
        Self {
            val: initial,
            waiters: 0,
        }
    }

    pub fn wait_if_equal(&self, expected: i32, timeout_ms: i64) -> Result<bool, SyncError> {
        if timeout_ms < 0 {
            return Err(SyncError::InvalidTimeout);
        }
        if self.val != expected {
            return Ok(false);
        }
        if timeout_ms == 0 {
            return Err(SyncError::TimeoutExpired);
        }
        Ok(true)
    }

    pub fn wake_one(&mut self) -> i32 {
        if self.waiters > 0 {
            self.waiters -= 1;
        }
        1
    }
}

impl OsOnceCell {
    pub fn new() -> Self {
        Self {
            val: 0,
            is_initialized: false,
        }
    }

    pub fn get_or_init(&mut self, init_val: i64) -> i64 {
        if !self.is_initialized {
            self.val = init_val;
            self.is_initialized = true;
        }
        self.val
    }
}

impl OsRwLock {
    pub fn new(initial_val: i64) -> Self {
        Self {
            val: initial_val,
            readers: 0,
            writer_active: false,
        }
    }

    pub fn read_lock(&mut self) -> Result<i64, SyncError> {
        if self.writer_active {
            return Err(SyncError::LockContended);
        }
        self.readers += 1;
        Ok(self.val)
    }

    pub fn write_lock(&mut self) -> Result<i64, SyncError> {
        if self.writer_active || self.readers > 0 {
            return Err(SyncError::LockContended);
        }
        self.writer_active = true;
        Ok(self.val)
    }
}

impl OsCondvar {
    pub fn wait_timeout_monotonic(
        &mut self,
        mtx: &mut OsMutex,
        timeout_ms: i64,
    ) -> Result<bool, SyncError> {
        if timeout_ms < 0 {
            return Err(SyncError::InvalidTimeout);
        }
        if !mtx.is_locked {
            return Err(SyncError::NotLockOwner);
        }
        self.wait_count += 1;
        Ok(timeout_ms > 0)
    }
}

impl OsBarrier {
    pub fn new(party_count: i64) -> Result<Self, SyncError> {
        if party_count < 1 {
            return Err(SyncError::InvalidLockLevel);
        }
        Ok(Self {
            party_count,
            arrived: 0,
        })
    }
}
