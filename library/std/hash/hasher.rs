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

    pub fn write_u16(&mut self, v: u16) {
        for &b in &v.to_le_bytes() {
            self.write_u8(b);
        }
    }

    pub fn write_bool(&mut self, v: bool) {
        self.write_u8(if v { 1 } else { 0 });
    }

    pub fn write_str(&mut self, s: &str) {
        self.write_bytes(s.as_bytes());
        self.write_u8(0xFF);
    }

    pub fn write_len_prefix(&mut self, n: i64) {
        debug_assert!(n >= 0);
        self.write_u64(n as u64);
    }

    pub fn finish_u128(&self) -> u128 {
        let lo = self.state as u128;
        let hi = (hasher_combine(self.seed, self.state) as u128) << 64;
        hi | lo
    }
}

impl Hash {
    pub fn hash_into(&self, state: &mut Hasher) {
        state.write_u64(self.value);
    }

    pub fn hash_slice(xs: &[i64], state: &mut Hasher) {
        state.write_len_prefix(xs.len() as i64);
        for &x in xs {
            state.write_i64(x);
        }
    }

    pub fn hash_option(v: Option<i64>, state: &mut Hasher) {
        match v {
            Some(val) => {
                state.write_u8(1);
                state.write_i64(val);
            }
            None => state.write_u8(0),
        }
    }
}

impl BuildHasher {
    pub fn build_hasher(&self) -> Hasher {
        Hasher { state: self.seed, seed: self.seed }
    }

    pub fn hash_one(&self, value: Hash) -> u64 {
        let mut h = self.build_hasher();
        value.hash_into(&mut h);
        h.finish()
    }
}

pub fn hasher_combine(seed: u64, h: u64) -> u64 {
    seed ^ h.wrapping_add(0x9E3779B97F4A7C15).wrapping_add(seed << 6).wrapping_add(seed >> 2)
}

pub fn hasher_combine_unordered(h1: u64, h2: u64) -> u64 {
    h1.wrapping_add(h2)
}

