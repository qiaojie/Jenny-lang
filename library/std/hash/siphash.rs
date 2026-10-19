// Rust reference counterpart for std::hash::siphash

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SipKey {
    pub k0: u64,
    pub k1: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SipHasher13 {
    pub v0: u64,
    pub v1: u64,
    pub v2: u64,
    pub v3: u64,
    pub tail: u64,
    pub ntail: i64,
    pub total_len: i64,
}

#[inline]
fn sipround(v0: &mut u64, v1: &mut u64, v2: &mut u64, v3: &mut u64) {
    *v0 = v0.wrapping_add(*v1);
    *v1 = v1.rotate_left(13) ^ *v0;
    *v0 = v0.rotate_left(32);
    *v2 = v2.wrapping_add(*v3);
    *v3 = v3.rotate_left(16) ^ *v2;
    *v0 = v0.wrapping_add(*v3);
    *v3 = v3.rotate_left(21) ^ *v0;
    *v2 = v2.wrapping_add(*v1);
    *v1 = v1.rotate_left(17) ^ *v2;
    *v2 = v2.rotate_left(32);
}

impl SipKey {
    pub fn from_u64s(k0: u64, k1: u64) -> Self {
        Self { k0, k1 }
    }
}

impl SipHasher13 {
    pub fn new_with_key(key: SipKey) -> Self {
        Self {
            v0: key.k0 ^ 0x736F6D6570736575,
            v1: key.k1 ^ 0x646F72616E646F6D,
            v2: key.k0 ^ 0x6C7967656E657261,
            v3: key.k1 ^ 0x7465646279746573,
            tail: 0,
            ntail: 0,
            total_len: 0,
        }
    }

    pub fn write_u8(&mut self, v: u8) {
        let shift = (self.ntail * 8) as u32;
        self.tail |= (v as u64) << shift;
        self.ntail += 1;
        self.total_len += 1;
        if self.ntail == 8 {
            let m = self.tail;
            self.v3 ^= m;
            sipround(&mut self.v0, &mut self.v1, &mut self.v2, &mut self.v3);
            self.v0 ^= m;
            self.tail = 0;
            self.ntail = 0;
        }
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

    pub fn write_bytes(&mut self, data: &[u8]) {
        for &b in data {
            self.write_u8(b);
        }
    }

    pub fn finish(&self) -> u64 {
        let b = (((self.total_len & 255) as u64) << 56) | self.tail;
        let (mut v0, mut v1, mut v2, mut v3) = (self.v0, self.v1, self.v2, self.v3);
        v3 ^= b;
        sipround(&mut v0, &mut v1, &mut v2, &mut v3);
        v0 ^= b;
        v2 ^= 0xFF;
        for _ in 0..3 {
            sipround(&mut v0, &mut v1, &mut v2, &mut v3);
        }
        v0 ^ v1 ^ v2 ^ v3
    }
}

pub fn sip13_hash_bytes(key: SipKey, data: &[u8]) -> u64 {
    let mut h = SipHasher13::new_with_key(key);
    h.write_bytes(data);
    h.finish()
}
