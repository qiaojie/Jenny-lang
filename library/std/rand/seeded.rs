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
}
