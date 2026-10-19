// Rust `std::io::{BufReader, BufWriter}` Equivalent Baseline (`std::io::buf_io`)

use crate::mem::raw_buf::{MemError, RawBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BufIoError {
    BufferUnderflow,
    CapacityOverflow,
    InvalidFrame,
}

impl From<MemError> for BufIoError {
    fn from(_: MemError) -> Self {
        BufIoError::CapacityOverflow
    }
}

pub struct BufChannel {
    buf: RawBuf,
    pub read_pos: isize,
    pub write_pos: isize,
    pub flushed_count: isize,
}

impl BufChannel {
    pub fn new() -> Self {
        Self {
            buf: RawBuf::new(0).unwrap(),
            read_pos: 0,
            write_pos: 0,
            flushed_count: 0,
        }
    }

    pub fn with_capacity(cap: isize) -> Result<Self, BufIoError> {
        if !(0..=1_048_576).contains(&cap) {
            return Err(BufIoError::CapacityOverflow);
        }
        let buf = RawBuf::new(cap)?;
        Ok(Self {
            buf,
            read_pos: 0,
            write_pos: 0,
            flushed_count: 0,
        })
    }

    pub fn unread_len(&self) -> isize {
        self.write_pos - self.read_pos
    }

    pub fn is_empty(&self) -> bool {
        self.read_pos == self.write_pos
    }

    pub fn available_write_cap(&self) -> isize {
        self.buf.capacity() - self.write_pos
    }

    pub fn write_frame(&mut self, payload: i64) -> Result<isize, BufIoError> {
        if self.write_pos >= 1_048_576 {
            return Err(BufIoError::CapacityOverflow);
        }
        if self.write_pos == self.buf.capacity() {
            self.buf.grow(self.write_pos + 1)?;
        }
        self.buf.write_at(self.write_pos, payload)?;
        self.write_pos += 1;
        Ok(self.write_pos - self.read_pos)
    }

    pub fn read_frame(&mut self) -> Result<i64, BufIoError> {
        if self.read_pos >= self.write_pos {
            return Err(BufIoError::BufferUnderflow);
        }
        let v = self.buf.read_at(self.read_pos)?;
        self.read_pos += 1;
        Ok(v)
    }

    pub fn peek_frame(&self) -> Result<i64, BufIoError> {
        if self.read_pos >= self.write_pos {
            return Err(BufIoError::BufferUnderflow);
        }
        let v = self.buf.read_at(self.read_pos)?;
        Ok(v)
    }

    pub fn skip_frames(&mut self, count: isize) -> Result<isize, BufIoError> {
        if count < 0 || self.read_pos + count > self.write_pos {
            return Err(BufIoError::BufferUnderflow);
        }
        self.read_pos += count;
        Ok(self.write_pos - self.read_pos)
    }

    pub fn compact(&mut self) -> Result<isize, BufIoError> {
        let unread = self.write_pos - self.read_pos;
        if self.read_pos > 0 && unread > 0 {
            self.buf.copy_within(self.read_pos, 0, unread)?;
        }
        self.read_pos = 0;
        self.write_pos = unread;
        Ok(self.write_pos)
    }

    pub fn flush_all(&mut self) -> isize {
        let unread = self.write_pos - self.read_pos;
        self.flushed_count += unread;
        self.read_pos = 0;
        self.write_pos = 0;
        self.flushed_count
    }

    pub fn clear_reset(&mut self) -> isize {
        self.read_pos = 0;
        self.write_pos = 0;
        0
    }

    pub fn reserve(&mut self, additional: isize) -> Result<isize, BufIoError> {
        if additional < 0 || self.write_pos + additional > 1_048_576 {
            return Err(BufIoError::CapacityOverflow);
        }
        let target = self.write_pos + additional;
        if target > self.buf.capacity() {
            self.buf.grow(target)?;
        }
        Ok(self.buf.capacity())
    }

    pub fn write_repeat_frame(&mut self, payload: i64, count: isize) -> Result<isize, BufIoError> {
        if count < 0 || self.write_pos + count > 1_048_576 {
            return Err(BufIoError::CapacityOverflow);
        }
        for _ in 0..count {
            self.write_frame(payload)?;
        }
        Ok(self.write_pos - self.read_pos)
    }

    pub fn drain_count(&mut self, count: isize) -> Result<isize, BufIoError> {
        if count < 0 || self.read_pos + count > self.write_pos {
            return Err(BufIoError::BufferUnderflow);
        }
        self.read_pos += count;
        self.flushed_count += count;
        Ok(count)
    }

    pub fn drop_channel(&mut self) -> isize {
        self.buf.release();
        self.read_pos = 0;
        self.write_pos = 0;
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ex_std_bufio_01_write_read_compact_flush_drop() {
        let mut ch = BufChannel::with_capacity(4).unwrap();
        assert_eq!(ch.write_frame(100).unwrap(), 1);
        assert_eq!(ch.write_frame(200).unwrap(), 2);
        assert_eq!(ch.write_frame(300).unwrap(), 3);
        assert_eq!(ch.read_frame().unwrap(), 100);
        assert_eq!(ch.unread_len(), 2);
        assert_eq!(ch.compact().unwrap(), 2);
        assert_eq!(ch.read_frame().unwrap(), 200);
        assert_eq!(ch.flush_all(), 1);
        assert_eq!(ch.unread_len(), 0);
        assert_eq!(ch.drop_channel(), 0);
    }

    #[test]
    fn ex_std_bufio_02_reject_underflow() {
        let mut ch = BufChannel::with_capacity(2).unwrap();
        assert_eq!(ch.read_frame(), Err(BufIoError::BufferUnderflow));
        assert_eq!(ch.write_frame(55).unwrap(), 1);
        assert_eq!(ch.read_frame().unwrap(), 55);
        assert_eq!(ch.read_frame(), Err(BufIoError::BufferUnderflow));
        assert_eq!(ch.drop_channel(), 0);
    }

    #[test]
    fn ex_std_bufio_03_stage2_methods() {
        let mut zero_ch = BufChannel::new();
        assert!(zero_ch.is_empty());
        assert_eq!(zero_ch.available_write_cap(), 0);
        assert_eq!(zero_ch.peek_frame(), Err(BufIoError::BufferUnderflow));
        assert_eq!(zero_ch.drop_channel(), 0);

        let mut ch = BufChannel::with_capacity(5).unwrap();
        assert!(ch.is_empty());
        assert_eq!(ch.available_write_cap(), 5);
        ch.write_frame(11).unwrap();
        ch.write_frame(22).unwrap();
        ch.write_frame(33).unwrap();
        assert!(!ch.is_empty());
        assert_eq!(ch.available_write_cap(), 2);
        assert_eq!(ch.peek_frame().unwrap(), 11);
        assert_eq!(ch.skip_frames(2).unwrap(), 1);
        assert_eq!(ch.peek_frame().unwrap(), 33);
        assert_eq!(ch.skip_frames(2), Err(BufIoError::BufferUnderflow));
        assert_eq!(ch.skip_frames(-1), Err(BufIoError::BufferUnderflow));
        assert_eq!(ch.clear_reset(), 0);
        assert!(ch.is_empty());
        assert_eq!(ch.available_write_cap(), 5);
        assert_eq!(ch.drop_channel(), 0);
    }
}
