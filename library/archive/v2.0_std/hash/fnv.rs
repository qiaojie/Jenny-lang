// Rust reference counterpart for std::hash::fnv

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Hasher {
    pub state: u64,
    pub seed: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fnv32 {
    pub state: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fnv64 {
    pub state: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fnv64Builder {
    pub tag: i64,
}

pub fn fnv1a_32(data: &[u8]) -> u32 {
    let mut h: u32 = 0x811C9DC5;
    for &b in data {
        h = (h ^ (b as u32)).wrapping_mul(0x01000193);
    }
    h
}

pub fn fnv1a_64(data: &[u8]) -> u64 {
    let mut h: u64 = 0xCBF29CE484222325;
    for &b in data {
        h = (h ^ (b as u64)).wrapping_mul(0x100000001B3);
    }
    h
}

pub fn fnv1_32(data: &[u8]) -> u32 {
    let mut h: u32 = 0x811C9DC5;
    for &b in data {
        h = h.wrapping_mul(0x01000193) ^ (b as u32);
    }
    h
}

pub fn fnv1_64(data: &[u8]) -> u64 {
    let mut h: u64 = 0xCBF29CE484222325;
    for &b in data {
        h = h.wrapping_mul(0x100000001B3) ^ (b as u64);
    }
    h
}

pub fn fnv1a_64_seeded(seed: u64, data: &[u8]) -> u64 {
    let mut h = seed;
    for &b in data {
        h = (h ^ (b as u64)).wrapping_mul(0x100000001B3);
    }
    h
}

impl Fnv32 {
    pub fn new() -> Self {
        Self { state: 0x811C9DC5 }
    }

    pub fn write_u8(&mut self, v: u8) {
        self.state = (self.state ^ (v as u32)).wrapping_mul(0x01000193);
    }

    pub fn write_bytes(&mut self, data: &[u8]) {
        for &b in data {
            self.state = (self.state ^ (b as u32)).wrapping_mul(0x01000193);
        }
    }

    pub fn finish(&self) -> u32 {
        self.state
    }

    pub fn reset(&mut self) {
        self.state = 0x811C9DC5;
    }
}

impl Fnv64 {
    pub fn new() -> Self {
        Self { state: 0xCBF29CE484222325 }
    }

    pub fn write_u8(&mut self, v: u8) {
        self.state = (self.state ^ (v as u64)).wrapping_mul(0x100000001B3);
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
        self.state = 0xCBF29CE484222325;
    }

    pub fn as_hasher(self) -> Hasher {
        Hasher {
            state: self.state,
            seed: 0xCBF29CE484222325,
        }
    }
}

impl Fnv64Builder {
    pub fn build_hasher(&self) -> Hasher {
        Hasher {
            state: 0xCBF29CE484222325,
            seed: 0xCBF29CE484222325,
        }
    }
}

