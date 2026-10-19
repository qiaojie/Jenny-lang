// Rust reference baseline for std::thread::os_thread (Stage 1 - Stage 4: 13 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThreadError {
    InvalidStackSize,
    InvalidCoreId,
    ScopeLimitExceeded,
    AlreadyJoined,
    SpawnFailed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThreadPriority {
    Background,
    Normal,
    High,
    RealTime,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ThreadBuilder {
    pub stack_kb: i64,
    pub priority: ThreadPriority,
    pub pinned_core: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScopedThreadScope {
    pub max_threads: i64,
    pub active_threads: i64,
    pub is_joined: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ThreadLocalSlot {
    pub default_val: i64,
    pub bound_tid: i64,
    pub bound_val: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OsThreadHandle {
    pub tid: i64,
    pub joined: bool,
}

pub fn available_parallelism() -> i64 {
    8
}

pub fn current_os_thread_id() -> i64 {
    1
}

pub fn yield_os_thread() {}

impl ThreadBuilder {
    pub fn new(stack_kb: i64, priority: ThreadPriority) -> Result<Self, ThreadError> {
        if stack_kb < 64 {
            return Err(ThreadError::InvalidStackSize);
        }
        Ok(Self {
            stack_kb,
            priority,
            pinned_core: -1,
        })
    }

    pub fn pin_to_core(&mut self, cpu_id: i64) -> Result<Self, ThreadError> {
        if cpu_id < 0 {
            return Err(ThreadError::InvalidCoreId);
        }
        self.pinned_core = cpu_id;
        Ok(*self)
    }

    pub fn bind_numa_node(&mut self, node_id: i64) -> Result<Self, ThreadError> {
        if node_id < 0 {
            return Err(ThreadError::InvalidCoreId);
        }
        self.pinned_core = node_id;
        Ok(*self)
    }
}

impl ScopedThreadScope {
    pub fn new(max_threads: i64) -> Result<Self, ThreadError> {
        if max_threads <= 0 {
            return Err(ThreadError::ScopeLimitExceeded);
        }
        Ok(Self {
            max_threads,
            active_threads: 0,
            is_joined: false,
        })
    }

    pub fn spawn_scoped(&mut self, worker_id: i64) -> Result<i64, ThreadError> {
        if self.is_joined {
            return Err(ThreadError::AlreadyJoined);
        }
        if self.active_threads >= self.max_threads {
            return Err(ThreadError::ScopeLimitExceeded);
        }
        self.active_threads += 1;
        Ok(worker_id)
    }

    pub fn join_all(&mut self) -> Result<i64, ThreadError> {
        if self.is_joined {
            return Err(ThreadError::AlreadyJoined);
        }
        let joined = self.active_threads;
        self.active_threads = 0;
        self.is_joined = true;
        Ok(joined)
    }
}

impl ThreadLocalSlot {
    pub fn new(default_val: i64) -> Self {
        Self {
            default_val,
            bound_tid: 0,
            bound_val: default_val,
        }
    }

    pub fn get_for_thread(&self, tid: i64) -> i64 {
        if self.bound_tid > 0 && self.bound_tid == tid {
            self.bound_val
        } else {
            self.default_val
        }
    }

    pub fn set_for_thread(&mut self, tid: i64, val: i64) {
        self.bound_tid = tid;
        self.bound_val = val;
    }
}

impl OsThreadHandle {
    pub fn join(self) -> Result<i64, ThreadError> {
        if self.joined {
            return Err(ThreadError::AlreadyJoined);
        }
        Ok(self.tid)
    }
}
