//! Equivalent Idiomatic Rust Baseline for `std::fiber::task` (Stage 1 - Stage 4: 25 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskError {
    InvalidConfig,
    ContextClosed,
    QueueFull,
    DuplicateWaiter,
    AlreadyCompleted,
    ProducerAbandoned,
    PendingNotReady,
    ResolutionFailed,
    ScopeClosed,
    ChildFailed,
    AllChildrenFailed,
    Cancelled,
    InvalidClockMode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DispatchMode {
    ThreadPinned,
    StrandSerial,
    WorkStealing,
    DeterministicSim,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompletionState {
    Pending,
    ResolvedOk,
    ResolvedErr,
    Abandoned,
}

#[derive(Debug, Clone)]
pub struct SyncContext {
    pub ctx_id: i64,
    pub mode: DispatchMode,
    pub max_queue_cap: i64,
    pub queued_ready: i64,
    pub active_running: i64,
    pub virtual_clock_ms: i64,
    pub thread_id: i64,
    pub worker_threads: i64,
    pub last_frame_id: i64,
    pub is_shutdown: bool,
}

impl SyncContext {
    pub fn new_strand_serial(max_queue_cap: i64) -> Result<Self, TaskError> {
        if max_queue_cap <= 0 {
            return Err(TaskError::InvalidConfig);
        }
        Ok(Self {
            ctx_id: 1,
            mode: DispatchMode::StrandSerial,
            max_queue_cap,
            queued_ready: 0,
            active_running: 0,
            virtual_clock_ms: 0,
            thread_id: 0,
            worker_threads: 1,
            last_frame_id: 0,
            is_shutdown: false,
        })
    }

    pub fn new_deterministic_sim(max_queue_cap: i64, start_clock_ms: i64) -> Result<Self, TaskError> {
        if max_queue_cap <= 0 || start_clock_ms < 0 {
            return Err(TaskError::InvalidConfig);
        }
        Ok(Self {
            ctx_id: 1,
            mode: DispatchMode::DeterministicSim,
            max_queue_cap,
            queued_ready: 0,
            active_running: 0,
            virtual_clock_ms: start_clock_ms,
            thread_id: 0,
            worker_threads: 1,
            last_frame_id: 0,
            is_shutdown: false,
        })
    }

    pub fn post_continuation(&mut self, frame_id: i64) -> Result<i64, TaskError> {
        if self.is_shutdown {
            return Err(TaskError::ContextClosed);
        }
        if self.queued_ready >= self.max_queue_cap {
            return Err(TaskError::QueueFull);
        }
        self.queued_ready += 1;
        self.last_frame_id = frame_id;
        Ok(self.queued_ready)
    }

    pub fn drain_ready(&mut self, max_steps: i64) -> Result<i64, TaskError> {
        if max_steps <= 0 {
            return Err(TaskError::InvalidConfig);
        }
        let drained = self.queued_ready.min(max_steps);
        self.queued_ready -= drained;
        self.active_running = 0;
        Ok(drained)
    }

    pub fn new_thread_pinned(thread_id: i64, max_queue_cap: i64) -> Result<Self, TaskError> {
        if thread_id <= 0 || max_queue_cap <= 0 {
            return Err(TaskError::InvalidConfig);
        }
        Ok(Self {
            ctx_id: thread_id,
            mode: DispatchMode::ThreadPinned,
            max_queue_cap,
            queued_ready: 0,
            active_running: 0,
            virtual_clock_ms: 0,
            thread_id,
            worker_threads: 1,
            last_frame_id: 0,
            is_shutdown: false,
        })
    }

    pub fn new_work_stealing(worker_threads: i64, max_queue_cap: i64) -> Result<Self, TaskError> {
        if worker_threads <= 0 || max_queue_cap <= 0 {
            return Err(TaskError::InvalidConfig);
        }
        Ok(Self {
            ctx_id: 1,
            mode: DispatchMode::WorkStealing,
            max_queue_cap,
            queued_ready: 0,
            active_running: 0,
            virtual_clock_ms: 0,
            thread_id: 0,
            worker_threads,
            last_frame_id: 0,
            is_shutdown: false,
        })
    }

    pub fn advance_virtual_clock(&mut self, delta_ms: i64) -> Result<i64, TaskError> {
        if self.mode != DispatchMode::DeterministicSim || delta_ms < 0 {
            return Err(TaskError::InvalidClockMode);
        }
        self.virtual_clock_ms += delta_ms;
        Ok(self.virtual_clock_ms)
    }

    pub fn block_on(&mut self, root_frame_id: i64) -> Result<i64, TaskError> {
        if self.is_shutdown {
            return Err(TaskError::ContextClosed);
        }
        if root_frame_id <= 0 {
            return Err(TaskError::InvalidConfig);
        }
        let steps = self.queued_ready + 1;
        self.queued_ready = 0;
        self.active_running = 0;
        self.last_frame_id = root_frame_id;
        Ok(steps)
    }
}

#[derive(Debug, Clone)]
pub struct CompletionCell {
    pub bound_ctx_id: i64,
    pub state: CompletionState,
    pub has_waiter: bool,
    pub waiter_frame_id: i64,
    pub value_slot: i64,
    pub err_code64: i64,
}

impl CompletionCell {
    pub fn new(bound_ctx_id: i64) -> Result<Self, TaskError> {
        if bound_ctx_id <= 0 {
            return Err(TaskError::InvalidConfig);
        }
        Ok(Self {
            bound_ctx_id,
            state: CompletionState::Pending,
            has_waiter: false,
            waiter_frame_id: 0,
            value_slot: 0,
            err_code64: 0,
        })
    }

    pub fn register_waiter(&mut self, frame_id: i64) -> Result<bool, TaskError> {
        if self.has_waiter {
            return Err(TaskError::DuplicateWaiter);
        }
        self.has_waiter = true;
        self.waiter_frame_id = frame_id;
        Ok(true)
    }

    pub fn complete_ok(&mut self, sync_ctx: &mut SyncContext, val: i64) -> Result<i64, TaskError> {
        if self.state != CompletionState::Pending {
            return Err(TaskError::AlreadyCompleted);
        }
        let woke = if self.has_waiter {
            sync_ctx.post_continuation(self.waiter_frame_id)?;
            1
        } else {
            0
        };
        self.state = CompletionState::ResolvedOk;
        self.value_slot = val;
        Ok(woke)
    }

    pub fn complete_err(&mut self, sync_ctx: &mut SyncContext, err_code64: i64) -> Result<i64, TaskError> {
        if self.state != CompletionState::Pending {
            return Err(TaskError::AlreadyCompleted);
        }
        let woke = if self.has_waiter {
            sync_ctx.post_continuation(self.waiter_frame_id)?;
            1
        } else {
            0
        };
        self.state = CompletionState::ResolvedErr;
        self.err_code64 = err_code64;
        Ok(woke)
    }

    pub fn await_result(&mut self) -> Result<i64, TaskError> {
        match self.state {
            CompletionState::Abandoned => Err(TaskError::ProducerAbandoned),
            CompletionState::Pending => Err(TaskError::PendingNotReady),
            CompletionState::ResolvedErr => Err(TaskError::ResolutionFailed),
            CompletionState::ResolvedOk => Ok(self.value_slot),
        }
    }

    pub fn try_complete_ok(&mut self, sync_ctx: &mut SyncContext, val: i64) -> bool {
        if self.state != CompletionState::Pending {
            return false;
        }
        self.state = CompletionState::ResolvedOk;
        self.value_slot = val;
        if self.has_waiter && !sync_ctx.is_shutdown && sync_ctx.queued_ready < sync_ctx.max_queue_cap {
            sync_ctx.queued_ready += 1;
            sync_ctx.last_frame_id = self.waiter_frame_id;
        }
        true
    }

    pub fn abandon(&mut self, sync_ctx: &mut SyncContext) -> i64 {
        if self.state != CompletionState::Pending {
            return 0;
        }
        self.state = CompletionState::Abandoned;
        if self.has_waiter && !sync_ctx.is_shutdown && sync_ctx.queued_ready < sync_ctx.max_queue_cap {
            sync_ctx.queued_ready += 1;
            sync_ctx.last_frame_id = self.waiter_frame_id;
            return 1;
        }
        0
    }
}

#[derive(Debug, Clone, Copy)]
pub struct TaskHandle {
    pub scope_id: i64,
    pub task_id: i64,
    pub simulated_val: i64,
    pub simulated_err_code: i64,
    pub is_joined: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct CancelToken {
    pub scope_id: i64,
    pub budget_ms: i64,
    pub is_cancelled: bool,
}

impl CancelToken {
    pub fn check_cancelled(&self) -> Result<i64, TaskError> {
        if self.is_cancelled {
            return Err(TaskError::Cancelled);
        }
        Ok(self.budget_ms)
    }

    pub fn is_cancelled(&self) -> bool {
        self.is_cancelled
    }
}

#[derive(Debug, Clone)]
pub struct FiberScope {
    pub scope_id: i64,
    pub max_concurrency: i64,
    pub budget_ms: i64,
    pub total_spawned: i64,
    pub active_count: i64,
    pub completed_count: i64,
    pub failed_count: i64,
    pub cancelled_count: i64,
    pub pending_ok_count: i64,
    pub pending_err_count: i64,
    pub sum_ok_vals: i64,
    pub first_ok_val: i64,
    pub has_first_ok: bool,
    pub first_err_code: i64,
    pub is_closed: bool,
    pub cancel_triggered: bool,
}

impl FiberScope {
    pub fn new(max_concurrency: i64, budget_ms: i64) -> Result<Self, TaskError> {
        if max_concurrency <= 0 || budget_ms < 0 {
            return Err(TaskError::InvalidConfig);
        }
        Ok(Self {
            scope_id: 1,
            max_concurrency,
            budget_ms,
            total_spawned: 0,
            active_count: 0,
            completed_count: 0,
            failed_count: 0,
            cancelled_count: 0,
            pending_ok_count: 0,
            pending_err_count: 0,
            sum_ok_vals: 0,
            first_ok_val: 0,
            has_first_ok: false,
            first_err_code: 0,
            is_closed: false,
            cancel_triggered: false,
        })
    }

    pub fn spawn_val(&mut self, simulated_val: i64, simulated_err_code: i64) -> Result<TaskHandle, TaskError> {
        if self.is_closed || self.cancel_triggered {
            return Err(TaskError::ScopeClosed);
        }
        let next_id = self.total_spawned + 1;
        self.total_spawned = next_id;
        self.active_count += 1;
        if simulated_err_code == 0 {
            self.pending_ok_count += 1;
            self.sum_ok_vals += simulated_val;
            if !self.has_first_ok {
                self.first_ok_val = simulated_val;
                self.has_first_ok = true;
            }
        } else {
            self.pending_err_count += 1;
            if self.first_err_code == 0 {
                self.first_err_code = simulated_err_code;
            }
        }
        Ok(TaskHandle {
            scope_id: self.scope_id,
            task_id: next_id,
            simulated_val,
            simulated_err_code,
            is_joined: false,
        })
    }

    pub fn join_all(&mut self) -> Result<i64, TaskError> {
        if self.pending_err_count > 0 {
            let rest = self.active_count - 1;
            self.failed_count += 1;
            self.cancelled_count += rest;
            self.active_count = 0;
            self.pending_ok_count = 0;
            self.pending_err_count = 0;
            self.is_closed = true;
            self.cancel_triggered = true;
            return Err(TaskError::ChildFailed);
        }
        self.completed_count += self.pending_ok_count;
        self.active_count = 0;
        self.pending_ok_count = 0;
        self.pending_err_count = 0;
        self.is_closed = true;
        Ok(self.sum_ok_vals)
    }

    pub fn race_first(&mut self) -> Result<i64, TaskError> {
        if self.has_first_ok {
            if self.active_count > 0 {
                let cancelled_rest = self.active_count - 1;
                self.completed_count += 1;
                self.cancelled_count += cancelled_rest;
                if cancelled_rest > 0 {
                    self.cancel_triggered = true;
                }
                self.active_count = 0;
                self.pending_ok_count = 0;
                self.pending_err_count = 0;
            }
            self.is_closed = true;
            return Ok(self.first_ok_val);
        }
        self.failed_count += self.pending_err_count;
        self.active_count = 0;
        self.pending_ok_count = 0;
        self.pending_err_count = 0;
        self.is_closed = true;
        Err(TaskError::AllChildrenFailed)
    }

    pub fn settle_all(&mut self) -> (i64, i64) {
        self.completed_count += self.pending_ok_count;
        self.failed_count += self.pending_err_count;
        self.active_count = 0;
        self.pending_ok_count = 0;
        self.pending_err_count = 0;
        self.is_closed = true;
        (self.completed_count, self.failed_count)
    }

    pub fn cancel_token(&self) -> CancelToken {
        CancelToken {
            scope_id: self.scope_id,
            budget_ms: self.budget_ms,
            is_cancelled: self.cancel_triggered,
        }
    }

    pub fn await_handle(&mut self, handle: &mut TaskHandle) -> Result<i64, TaskError> {
        if handle.scope_id != self.scope_id || handle.is_joined {
            return Err(TaskError::InvalidConfig);
        }
        handle.is_joined = true;
        if handle.simulated_err_code != 0 {
            if self.pending_err_count > 0 {
                self.pending_err_count -= 1;
                self.active_count -= 1;
                self.failed_count += 1;
            }
            return Err(TaskError::ChildFailed);
        }
        if self.pending_ok_count > 0 {
            self.pending_ok_count -= 1;
            self.active_count -= 1;
            self.completed_count += 1;
        }
        Ok(handle.simulated_val)
    }

    pub fn drop(mut self) {
        if self.active_count > 0 {
            self.cancelled_count += self.active_count;
            self.active_count = 0;
            self.pending_ok_count = 0;
            self.pending_err_count = 0;
            self.cancel_triggered = true;
        }
        self.is_closed = true;
    }
}
