// Rust reference counterpart for std::hash::fnv

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fnv32 {
    pub state: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fnv64 {
    pub state: u64,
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

impl Fnv32 {
    pub fn new() -> Self {
        Self { state: 0x811C9DC5 }
    }

    pub fn write_bytes(&mut self, data: &[u8]) {
        for &b in data {
            self.state = (self.state ^ (b as u32)).wrapping_mul(0x01000193);
        }
    }

    pub fn finish(&self) -> u32 {
        self.state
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
}
