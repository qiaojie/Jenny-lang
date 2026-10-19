// Rust reference baseline for std::rand::entropy (Stage 1: 7 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RandError {
    EmptyRange,
    InvalidState,
    EntropyUnavailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EntropyRng {
    pub is_open: bool,
    pub counter: u64,
}

impl EntropyRng {
    pub fn open() -> Result<EntropyRng, RandError> {
        Ok(EntropyRng {
            is_open: true,
            counter: 88172645463325252,
        })
    }

    pub fn close(mut self) {
        self.is_open = false;
    }

    pub fn next_u64(&mut self) -> Result<u64, RandError> {
        if !self.is_open {
            return Err(RandError::EntropyUnavailable);
        }
        self.counter = self.counter.wrapping_add(1);
        let mut z = self.counter.wrapping_add(0x9E3779B97F4A7C15);
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        Ok(z ^ (z >> 31))
    }

    pub fn next_u32(&mut self) -> Result<u32, RandError> {
        Ok((self.next_u64()? >> 32) as u32)
    }

    pub fn next_bool(&mut self) -> Result<bool, RandError> {
        Ok((self.next_u64()? & 1) != 0)
    }

    pub fn seed_u64(&mut self) -> Result<u64, RandError> {
        let r = self.next_u64()?;
        Ok(if r == 0 { 1 } else { r })
    }

    pub fn fill_bytes(&mut self, buf: &mut [u8]) -> Result<i64, RandError> {
        if !self.is_open {
            return Err(RandError::EntropyUnavailable);
        }
        for b in buf.iter_mut() {
            let r = self.next_u64()?;
            *b = (r & 0xFF) as u8;
        }
        Ok(buf.len() as i64)
    }

    pub fn range_u64(&mut self, lo: u64, hi: u64) -> Result<u64, RandError> {
        if !self.is_open {
            return Err(RandError::EntropyUnavailable);
        }
        if lo >= hi {
            return Err(RandError::EmptyRange);
        }
        let span = hi - lo;
        let threshold = span.wrapping_neg() % span;
        loop {
            let r = self.next_u64()?;
            if r >= threshold {
                return Ok(lo + (r % span));
            }
        }
    }

    pub fn next_f64(&mut self) -> Result<f64, RandError> {
        let mant = self.next_u64()? >> 11;
        Ok((mant as f64) / 9007199254740992.0)
    }

    pub fn fork_seeded(&mut self) -> Result<[u64; 4], RandError> {
        let s = self.seed_u64()?;
        Ok([s, s ^ 1, s ^ 2, s ^ 3])
    }

    pub fn available(&self) -> bool {
        self.is_open
    }

    pub fn fill_u64(&mut self, buf: &mut [u64]) -> Result<i64, RandError> {
        if !self.is_open {
            return Err(RandError::EntropyUnavailable);
        }
        for slot in buf.iter_mut() {
            *slot = self.next_u64()?;
        }
        Ok(buf.len() as i64)
    }

    pub fn is_blocking(&self) -> bool {
        false
    }

    pub fn health_check(&mut self) -> Result<bool, RandError> {
        let a = self.next_u64()?;
        let b = self.next_u64()?;
        Ok(a != b && (a != 0 || b != 0))
    }
}
