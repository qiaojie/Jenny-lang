// Rust `alloc::vec::Vec<i64>` Equivalent Baseline (`std::collections::vec`)

use crate::mem::raw_buf::{MemError, RawBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VecError {
    EmptyVec,
    IndexOutOfBounds,
    CapacityOverflow,
}

impl From<MemError> for VecError {
    fn from(e: MemError) -> Self {
        match e {
            MemError::OutOfBounds | MemError::InvalidCopyRange => VecError::IndexOutOfBounds,
            MemError::CapacityOverflow => VecError::CapacityOverflow,
        }
    }
}

pub struct Vec {
    buf: RawBuf,
    len: isize,
}

impl Vec {
    pub fn new() -> Self {
        Self {
            buf: RawBuf::new(0).unwrap(),
            len: 0,
        }
    }

    pub fn with_capacity(cap: isize) -> Result<Self, VecError> {
        let buf = RawBuf::new(cap)?;
        Ok(Self { buf, len: 0 })
    }

    pub fn len(&self) -> isize {
        self.len
    }

    pub fn capacity(&self) -> isize {
        self.buf.capacity()
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn reserve(&mut self, additional: isize) -> Result<isize, VecError> {
        if additional < 0 || self.len + additional > 1_048_576 {
            return Err(VecError::CapacityOverflow);
        }
        let needed = self.len + additional;
        if needed > self.buf.capacity() {
            self.buf.grow(needed)?;
        }
        Ok(self.buf.capacity())
    }

    pub fn push(&mut self, val: i64) -> Result<isize, VecError> {
        if self.len >= 1_048_576 {
            return Err(VecError::CapacityOverflow);
        }
        if self.len == self.buf.capacity() {
            self.buf.grow(self.len + 1)?;
        }
        self.buf.write_at(self.len, val)?;
        self.len += 1;
        Ok(self.len)
    }

    pub fn pop(&mut self) -> Result<i64, VecError> {
        if self.len <= 0 {
            return Err(VecError::EmptyVec);
        }
        self.len -= 1;
        let item = self.buf.read_at(self.len)?;
        Ok(item)
    }

    pub fn get(&self, idx: isize) -> Result<i64, VecError> {
        if idx < 0 || idx >= self.len {
            return Err(VecError::IndexOutOfBounds);
        }
        Ok(self.buf.read_at(idx)?)
    }

    pub fn set(&mut self, idx: isize, val: i64) -> Result<i64, VecError> {
        if idx < 0 || idx >= self.len {
            return Err(VecError::IndexOutOfBounds);
        }
        Ok(self.buf.write_at(idx, val)?)
    }

    pub fn insert_at(&mut self, idx: isize, val: i64) -> Result<isize, VecError> {
        if idx < 0 || idx > self.len {
            return Err(VecError::IndexOutOfBounds);
        }
        if self.len >= 1_048_576 {
            return Err(VecError::CapacityOverflow);
        }
        if self.len == self.buf.capacity() {
            self.buf.grow(self.len + 1)?;
        }
        let tail_count = self.len - idx;
        if tail_count > 0 {
            self.buf.copy_within(idx, idx + 1, tail_count)?;
        }
        self.buf.write_at(idx, val)?;
        self.len += 1;
        Ok(self.len)
    }

    pub fn remove_at(&mut self, idx: isize) -> Result<i64, VecError> {
        if idx < 0 || idx >= self.len {
            return Err(VecError::IndexOutOfBounds);
        }
        let removed = self.buf.read_at(idx)?;
        let tail_count = self.len - idx - 1;
        if tail_count > 0 {
            self.buf.copy_within(idx + 1, idx, tail_count)?;
        }
        self.len -= 1;
        Ok(removed)
    }

    pub fn clear(&mut self) -> isize {
        self.len = 0;
        0
    }

    pub fn drop_vec(&mut self) -> isize {
        self.buf.release();
        self.len = 0;
        0
    }

    pub fn first(&self) -> Result<i64, VecError> {
        if self.len <= 0 {
            return Err(VecError::EmptyVec);
        }
        Ok(self.buf.read_at(0)?)
    }

    pub fn last(&self) -> Result<i64, VecError> {
        if self.len <= 0 {
            return Err(VecError::EmptyVec);
        }
        Ok(self.buf.read_at(self.len - 1)?)
    }

    pub fn swap_remove(&mut self, idx: isize) -> Result<i64, VecError> {
        if idx < 0 || idx >= self.len {
            return Err(VecError::IndexOutOfBounds);
        }
        let removed = self.buf.read_at(idx)?;
        let last_idx = self.len - 1;
        if idx < last_idx {
            let last_val = self.buf.read_at(last_idx)?;
            self.buf.write_at(idx, last_val)?;
        }
        self.len -= 1;
        Ok(removed)
    }

    pub fn swap(&mut self, idx_a: isize, idx_b: isize) -> Result<isize, VecError> {
        if idx_a < 0 || idx_a >= self.len || idx_b < 0 || idx_b >= self.len {
            return Err(VecError::IndexOutOfBounds);
        }
        self.buf.swap_at(idx_a, idx_b)?;
        Ok(0)
    }

    pub fn truncate(&mut self, new_len: isize) -> Result<isize, VecError> {
        if new_len < 0 || new_len > self.len {
            return Err(VecError::IndexOutOfBounds);
        }
        self.len = new_len;
        Ok(self.len)
    }

    pub fn resize(&mut self, new_len: isize, fill_val: i64) -> Result<isize, VecError> {
        if !(0..=1_048_576).contains(&new_len) {
            return Err(VecError::CapacityOverflow);
        }
        if new_len > self.len {
            if new_len > self.buf.capacity() {
                self.buf.grow(new_len)?;
            }
            self.buf.fill_range(self.len, new_len - self.len, fill_val)?;
        }
        self.len = new_len;
        Ok(self.len)
    }

    pub fn fill(&mut self, val: i64) -> isize {
        if self.len > 0 {
            let _ = self.buf.fill_range(0, self.len, val);
        }
        self.len
    }

    pub fn contains(&self, target: i64) -> bool {
        for i in 0..self.len {
            if self.buf.read_at(i).unwrap() == target {
                return true;
            }
        }
        false
    }

    pub fn index_of(&self, target: i64) -> isize {
        for i in 0..self.len {
            if self.buf.read_at(i).unwrap() == target {
                return i;
            }
        }
        -1
    }

    pub fn reverse(&mut self) -> isize {
        let mut left = 0;
        let mut right = self.len - 1;
        while left < right {
            let _ = self.buf.swap_at(left, right);
            left += 1;
            right -= 1;
        }
        self.len
    }

    pub fn sort_asc(&mut self) -> isize {
        let mut i = 1;
        while i < self.len {
            let key_val = self.buf.read_at(i).unwrap();
            let mut j = i - 1;
            while j >= 0 && self.buf.read_at(j).unwrap() > key_val {
                let cur = self.buf.read_at(j).unwrap();
                let _ = self.buf.write_at(j + 1, cur);
                j -= 1;
            }
            let _ = self.buf.write_at(j + 1, key_val);
            i += 1;
        }
        self.len
    }

    pub fn binary_search(&self, target: i64) -> isize {
        let mut low = 0;
        let mut high = self.len - 1;
        while low <= high {
            let mid = low + (high - low) / 2;
            let mid_val = self.buf.read_at(mid).unwrap();
            if mid_val == target {
                return mid;
            }
            if mid_val < target {
                low = mid + 1;
            } else {
                high = mid - 1;
            }
        }
        -1
    }

    pub fn shrink_to_fit(&mut self) -> Result<isize, VecError> {
        if self.len == 0 {
            self.buf.release();
            return Ok(0);
        }
        if self.buf.capacity() > self.len {
            self.buf.shrink_to(self.len)?;
        }
        Ok(self.buf.capacity())
    }

    pub fn extend_from(&mut self, other: &Vec) -> Result<isize, VecError> {
        if self.len + other.len > 1_048_576 {
            return Err(VecError::CapacityOverflow);
        }
        if other.len == 0 {
            return Ok(self.len);
        }
        let needed = self.len + other.len;
        if needed > self.buf.capacity() {
            self.buf.grow(needed)?;
        }
        self.buf.copy_from(self.len, &other.buf, 0, other.len)?;
        self.len = needed;
        Ok(self.len)
    }

    pub fn equals(&self, other: &Vec) -> bool {
        if self.len != other.len {
            return false;
        }
        if self.len == 0 {
            return true;
        }
        self.buf.equals_range(0, &other.buf, 0, self.len).unwrap_or(false)
    }

    pub fn iter(&self) -> isize {
        self.len
    }

    pub fn dedup_sorted(&mut self) -> isize {
        if self.len <= 1 {
            return self.len;
        }
        let mut write_idx = 1;
        let mut prev_val = self.buf.read_at(0).unwrap();
        for read_idx in 1..self.len {
            let cur = self.buf.read_at(read_idx).unwrap();
            if cur != prev_val {
                if write_idx != read_idx {
                    let _ = self.buf.write_at(write_idx, cur);
                }
                prev_val = cur;
                write_idx += 1;
            }
        }
        self.len = write_idx;
        self.len
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ex_std_vec_01_push_doubling_insert_remove_pop_drop() {
        let mut v = Vec::new();
        assert_eq!(v.len(), 0);
        assert_eq!(v.capacity(), 0);
        assert_eq!(v.push(10).unwrap(), 1);
        assert_eq!(v.capacity(), 4);
        assert_eq!(v.push(20).unwrap(), 2);
        assert_eq!(v.push(40).unwrap(), 3);
        assert_eq!(v.insert_at(2, 30).unwrap(), 4);
        assert_eq!(v.push(50).unwrap(), 5);
        assert_eq!(v.capacity(), 8);
        assert_eq!(v.get(2).unwrap(), 30);
        assert_eq!(v.remove_at(1).unwrap(), 20);
        assert_eq!(v.len(), 4);
        assert_eq!(v.pop().unwrap(), 50);
        assert_eq!(v.drop_vec(), 0);
    }

    #[test]
    fn ex_std_vec_02_reject_empty_pop_and_oob() {
        let mut v = Vec::with_capacity(2).unwrap();
        assert_eq!(v.pop(), Err(VecError::EmptyVec));
        assert_eq!(v.push(99).unwrap(), 1);
        assert_eq!(v.get(1), Err(VecError::IndexOutOfBounds));
        assert_eq!(v.remove_at(1), Err(VecError::IndexOutOfBounds));
        assert_eq!(v.insert_at(3, 77), Err(VecError::IndexOutOfBounds));
        assert_eq!(v.drop_vec(), 0);
    }
}


