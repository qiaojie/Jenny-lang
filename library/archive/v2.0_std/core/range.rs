// Rust reference baseline for std::core::range (Stage 1 + Stage 2: 10 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeError {
    InvertedRange,
    EmptyRange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Range {
    pub start: i64,
    pub end_excl: i64,
}

impl Range {
    pub fn half_open(start: i64, end_excl: i64) -> Result<Range, RangeError> {
        if start > end_excl {
            return Err(RangeError::InvertedRange);
        }
        Ok(Range { start, end_excl })
    }

    pub fn inclusive(start: i64, end_incl: i64) -> Result<Range, RangeError> {
        if start > end_incl || end_incl == i64::MAX {
            return Err(RangeError::InvertedRange);
        }
        Ok(Range { start, end_excl: end_incl + 1 })
    }

    pub fn len(&self) -> i64 {
        self.end_excl - self.start
    }

    pub fn is_empty(&self) -> bool {
        self.start == self.end_excl
    }

    pub fn contains(&self, val: i64) -> bool {
        val >= self.start && val < self.end_excl
    }

    pub fn clamp_val(&self, val: i64) -> Result<i64, RangeError> {
        if self.start >= self.end_excl {
            return Err(RangeError::EmptyRange);
        }
        if val < self.start {
            return Ok(self.start);
        }
        if val >= self.end_excl {
            return Ok(self.end_excl - 1);
        }
        Ok(val)
    }

    pub fn contains_subrange(&self, sub: Range) -> bool {
        sub.start >= self.start && sub.end_excl <= self.end_excl
    }

    pub fn overlaps(&self, other: Range) -> bool {
        self.start < other.end_excl && other.start < self.end_excl
    }

    pub fn intersect(&self, other: Range) -> Range {
        let s = self.start.max(other.start);
        let e = self.end_excl.min(other.end_excl);
        if s >= e {
            Range { start: s, end_excl: s }
        } else {
            Range { start: s, end_excl: e }
        }
    }

    pub fn offset_by(&self, delta: i64) -> Result<Range, RangeError> {
        let start = self.start.checked_add(delta).ok_or(RangeError::InvertedRange)?;
        let end_excl = self.end_excl.checked_add(delta).ok_or(RangeError::InvertedRange)?;
        Ok(Range { start, end_excl })
    }

    pub fn step_count(&self, step: i64) -> Result<i64, RangeError> {
        if step <= 0 {
            return Err(RangeError::EmptyRange);
        }
        let span = self.end_excl - self.start;
        if span <= 0 {
            Ok(0)
        } else {
            Ok((span + step - 1) / step)
        }
    }

    pub fn split_at_offset(&self, rel_off: i64) -> Result<(Range, Range), RangeError> {
        let span = self.end_excl - self.start;
        if rel_off < 0 || rel_off > span {
            return Err(RangeError::InvertedRange);
        }
        let mid = self.start + rel_off;
        Ok((
            Range { start: self.start, end_excl: mid },
            Range { start: mid, end_excl: self.end_excl },
        ))
    }
}
