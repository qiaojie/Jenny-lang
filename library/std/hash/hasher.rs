// Rust reference counterpart for std::hash::hasher

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Hasher {
    pub state: u64,
    pub seed: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Hash {
    pub value: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BuildHasher {
    pub seed: u64,
}

impl Hasher {
    pub fn write_u8(&mut self, v: u8) {
        self.state = (self.state ^ (v as u64)).wrapping_mul(0x100000001B3);
    }

    pub fn write_u32(&mut self, v: u32) {
        for &b in &v.to_le_bytes() {
            self.write_u8(b);
        }
    }

    pub fn write_u64(&mut self, v: u64) {
        for &b in &v.to_le_bytes() {
            self.write_u8(b);
        }
    }

    pub fn write_i64(&mut self, v: i64) {
        self.write_u64(v as u64);
    }

    pub fn write_bytes(&mut self, data: &[u8]) {
        for &b in data {
            self.write_u8(b);
        }
    }

    pub fn finish(&self) -> u64 {
        self.state
    }

    pub fn reset(&mut self) {
        self.state = self.seed;
    }
}

impl Hash {
    pub fn hash_into(&self, state: &mut Hasher) {
        state.write_u64(self.value);
    }
}

impl BuildHasher {
    pub fn build_hasher(&self) -> Hasher {
        Hasher { state: self.seed, seed: self.seed }
    }
}

pub fn hasher_combine(seed: u64, h: u64) -> u64 {
    seed ^ h.wrapping_add(0x9E3779B97F4A7C15).wrapping_add(seed << 6).wrapping_add(seed >> 2)
}
