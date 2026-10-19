// Rust reference baseline for std::rand::seeded (Stage 1: 8 APIs)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RandError {
    EmptyRange,
    InvalidState,
    EntropyUnavailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SplitMix64 {
    pub state: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SeededRng {
    pub s0: u64,
    pub s1: u64,
    pub s2: u64,
    pub s3: u64,
}

impl SplitMix64 {
    pub fn new(seed: u64) -> SplitMix64 {
        SplitMix64 { state: seed }
    }

    pub fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
}

impl SeededRng {
    pub fn from_seed(seed: u64) -> SeededRng {
        let mut sm = SplitMix64::new(seed);
        let s0 = sm.next_u64();
        let s1 = sm.next_u64();
        let s2 = sm.next_u64();
        let mut s3 = sm.next_u64();
        if s0 == 0 && s1 == 0 && s2 == 0 && s3 == 0 {
            s3 = 1;
        }
        SeededRng { s0, s1, s2, s3 }
    }

    pub fn next_u64(&mut self) -> u64 {
        let result = self.s1.wrapping_mul(5).rotate_left(7).wrapping_mul(9);
        let t = self.s1 << 17;
        self.s2 ^= self.s0;
        self.s3 ^= self.s1;
        self.s1 ^= self.s2;
        self.s0 ^= self.s3;
        self.s2 ^= t;
        self.s3 = self.s3.rotate_left(45);
        result
    }

    pub fn next_u32(&mut self) -> u32 {
        (self.next_u64() >> 32) as u32
    }

    pub fn next_bool(&mut self) -> bool {
        (self.next_u64() >> 63) != 0
    }

    pub fn next_f64(&mut self) -> f64 {
        let mant = self.next_u64() >> 11;
        (mant as f64) / 9007199254740992.0
    }

    pub fn range_u64(&mut self, lo: u64, hi: u64) -> Result<u64, RandError> {
        if lo >= hi {
            return Err(RandError::EmptyRange);
        }
        let span = hi - lo;
        Ok(lo + (self.next_u64() % span))
    }

    pub fn below(&mut self, bound: u64) -> Result<u64, RandError> {
        if bound == 0 {
            return Err(RandError::EmptyRange);
        }
        let threshold = bound.wrapping_neg() % bound;
        loop {
            let r = self.next_u64();
            if r >= threshold {
                return Ok(r % bound);
            }
        }
    }

    pub fn range_i64(&mut self, lo: i64, hi: i64) -> Result<i64, RandError> {
        if lo >= hi {
            return Err(RandError::EmptyRange);
        }
        let span = (hi as i128 - lo as i128) as u64;
        let r = self.below(span)?;
        Ok(lo.wrapping_add(r as i64))
    }

    pub fn shuffle_index(&mut self, i: i64) -> Result<i64, RandError> {
        if i <= 0 {
            return Err(RandError::EmptyRange);
        }
        let r = self.below((i + 1) as u64)?;
        Ok(r as i64)
    }

    pub fn fill_u64(&mut self, buf: &mut [u64]) -> i64 {
        for slot in buf.iter_mut() {
            *slot = self.next_u64();
        }
        buf.len() as i64
    }

    pub fn fork(&mut self) -> SeededRng {
        let s = self.next_u64();
        SeededRng::from_seed(s)
    }

    pub fn jump(&mut self) -> i64 {
        const JUMP: [u64; 4] = [
            0x180ec6d33cfd0aba,
            0xd5a61266f0c9392c,
            0xa9582618e03fc9aa,
            0x39abdc4529b1661c,
        ];
        let mut s0 = 0u64;
        let mut s1 = 0u64;
        let mut s2 = 0u64;
        let mut s3 = 0u64;
        for &j in &JUMP {
            for b in 0..64 {
                if (j & (1u64 << b)) != 0 {
                    s0 ^= self.s0;
                    s1 ^= self.s1;
                    s2 ^= self.s2;
                    s3 ^= self.s3;
                }
                let _ = self.next_u64();
            }
        }
        self.s0 = s0;
        self.s1 = s1;
        self.s2 = s2;
        self.s3 = s3;
        0
    }

    pub fn state_snapshot(&self) -> [u64; 4] {
        [self.s0, self.s1, self.s2, self.s3]
    }

    pub fn from_state(state: [u64; 4]) -> Result<SeededRng, RandError> {
        if state[0] == 0 && state[1] == 0 && state[2] == 0 && state[3] == 0 {
            return Err(RandError::InvalidState);
        }
        Ok(SeededRng {
            s0: state[0],
            s1: state[1],
            s2: state[2],
            s3: state[3],
        })
    }

    pub fn long_jump(&mut self) -> i64 {
        const LONG_JUMP: [u64; 4] = [
            0x76e15d3efefdcbbf,
            0xc5004e441c522fb3,
            0x77710069854ee241,
            0x39109bb02acbe635,
        ];
        let mut s0 = 0u64;
        let mut s1 = 0u64;
        let mut s2 = 0u64;
        let mut s3 = 0u64;
        for &j in &LONG_JUMP {
            for b in 0..64 {
                if (j & (1u64 << b)) != 0 {
                    s0 ^= self.s0;
                    s1 ^= self.s1;
                    s2 ^= self.s2;
                    s3 ^= self.s3;
                }
                let _ = self.next_u64();
            }
        }
        self.s0 = s0;
        self.s1 = s1;
        self.s2 = s2;
        self.s3 = s3;
        0
    }

    pub fn next_gaussian(&mut self) -> f64 {
        let mut sum = 0.0;
        for _ in 0..12 {
            sum += self.next_f64();
        }
        sum - 6.0
    }
}
