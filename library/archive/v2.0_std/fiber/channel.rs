//! Equivalent Idiomatic Rust Baseline for `std::fiber::channel` (Stage 1 - Stage 4: 14 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChannelError {
    InvalidCapacity,
    Closed,
    Full,
    Empty,
    AlreadySent,
}

#[derive(Debug, Clone)]
pub struct BoundedChannel {
    pub cap: i64,
    pub len: i64,
    pub is_closed: bool,
    pub slot0: i64,
    pub slot1: i64,
    pub slot2: i64,
    pub slot3: i64,
}

impl BoundedChannel {
    pub fn with_capacity(cap: i64) -> Result<Self, ChannelError> {
        if cap <= 0 {
            return Err(ChannelError::InvalidCapacity);
        }
        Ok(Self {
            cap,
            len: 0,
            is_closed: false,
            slot0: 0,
            slot1: 0,
            slot2: 0,
            slot3: 0,
        })
    }

    pub fn send(&mut self, val: i64) -> Result<i64, ChannelError> {
        if self.is_closed {
            return Err(ChannelError::Closed);
        }
        if self.len >= self.cap {
            return Err(ChannelError::Full);
        }
        match self.len {
            0 => self.slot0 = val,
            1 => self.slot1 = val,
            2 => self.slot2 = val,
            _ => self.slot3 = val,
        }
        self.len += 1;
        Ok(self.len)
    }

    pub fn recv(&mut self) -> Result<i64, ChannelError> {
        if self.len <= 0 {
            return Err(ChannelError::Empty);
        }
        let v = self.slot0;
        self.slot0 = self.slot1;
        self.slot1 = self.slot2;
        self.slot2 = self.slot3;
        self.slot3 = 0;
        self.len -= 1;
        Ok(v)
    }

    pub fn try_send(&mut self, val: i64) -> bool {
        if self.is_closed || self.len >= self.cap {
            return false;
        }
        match self.len {
            0 => self.slot0 = val,
            1 => self.slot1 = val,
            2 => self.slot2 = val,
            _ => self.slot3 = val,
        }
        self.len += 1;
        true
    }

    pub fn try_recv(&mut self) -> Option<i64> {
        if self.len <= 0 {
            return None;
        }
        let v = self.slot0;
        self.slot0 = self.slot1;
        self.slot1 = self.slot2;
        self.slot2 = self.slot3;
        self.slot3 = 0;
        self.len -= 1;
        Some(v)
    }

    pub fn close(&mut self) -> i64 {
        self.is_closed = true;
        self.len
    }

    pub fn len(&self) -> i64 {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn is_full(&self) -> bool {
        self.len == self.cap
    }

    pub fn remaining_capacity(&self) -> i64 {
        self.cap - self.len
    }

    pub fn drop(mut self) {
        self.is_closed = true;
        self.len = 0;
        self.slot0 = 0;
        self.slot1 = 0;
        self.slot2 = 0;
        self.slot3 = 0;
    }
}

#[derive(Debug, Clone, Copy)]
pub struct OneshotChannel {
    pub has_sent: bool,
    pub is_consumed: bool,
    pub val_slot: i64,
}

impl OneshotChannel {
    pub fn new() -> Self {
        Self {
            has_sent: false,
            is_consumed: false,
            val_slot: 0,
        }
    }

    pub fn send_once(&mut self, val: i64) -> Result<i64, ChannelError> {
        if self.has_sent {
            return Err(ChannelError::AlreadySent);
        }
        self.has_sent = true;
        self.val_slot = val;
        Ok(val)
    }

    pub fn recv_once(&mut self) -> Result<i64, ChannelError> {
        if !self.has_sent || self.is_consumed {
            return Err(ChannelError::Empty);
        }
        self.is_consumed = true;
        Ok(self.val_slot)
    }
}
