// Rust reference baseline for std::thread::atomic (Stage 1 + Stage 2: 11 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MemoryOrder {
    Relaxed,
    Acquire,
    Release,
    AcqRel,
    SeqCst,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtomicI64 {
    pub val: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtomicBool {
    pub flag: bool,
}

pub fn spin_loop_hint() {
    core::hint::spin_loop();
}

impl AtomicI64 {
    pub fn new(initial: i64) -> Self {
        Self { val: initial }
    }

    pub fn load(&self, _order: MemoryOrder) -> i64 {
        self.val
    }

    pub fn store(&mut self, next_val: i64, _order: MemoryOrder) {
        self.val = next_val;
    }

    pub fn fetch_add(&mut self, delta: i64, _order: MemoryOrder) -> i64 {
        let prev = self.val;
        self.val = prev.wrapping_add(delta);
        prev
    }

    pub fn compare_exchange(
        &mut self,
        expected: i64,
        desired: i64,
        _order: MemoryOrder,
    ) -> (bool, i64) {
        let prev = self.val;
        if prev == expected {
            self.val = desired;
            (true, prev)
        } else {
            (false, prev)
        }
    }

    pub fn fetch_sub(&mut self, delta: i64, _order: MemoryOrder) -> i64 {
        let prev = self.val;
        self.val = prev.wrapping_sub(delta);
        prev
    }

    pub fn swap(&mut self, next_val: i64, _order: MemoryOrder) -> i64 {
        let prev = self.val;
        self.val = next_val;
        prev
    }
}

impl AtomicBool {
    pub fn new(initial: bool) -> Self {
        Self { flag: initial }
    }

    pub fn test_and_set(&mut self, _order: MemoryOrder) -> bool {
        let prev = self.flag;
        self.flag = true;
        prev
    }

    pub fn clear(&mut self, _order: MemoryOrder) {
        self.flag = false;
    }
}
