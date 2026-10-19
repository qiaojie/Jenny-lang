// Rust 2024 reference parity for `std::core::tuple`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pair {
    pub first: i64,
    pub second: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Triple {
    pub first: i64,
    pub second: i64,
    pub third: i64,
}

impl Pair {
    pub fn new(first: i64, second: i64) -> Self {
        Self { first, second }
    }

    pub fn swap(self) -> Self {
        Self { first: self.second, second: self.first }
    }

    pub fn equals(self, other: Self) -> bool {
        self.first == other.first && self.second == other.second
    }

    pub fn lex_cmp(self, other: Self) -> i64 {
        match self.first.cmp(&other.first) {
            std::cmp::Ordering::Less => -1,
            std::cmp::Ordering::Greater => 1,
            std::cmp::Ordering::Equal => match self.second.cmp(&other.second) {
                std::cmp::Ordering::Less => -1,
                std::cmp::Ordering::Greater => 1,
                std::cmp::Ordering::Equal => 0,
            },
        }
    }

    pub fn hash_combine(self) -> i64 {
        self.first
            .wrapping_mul(1_099_511_628_211)
            ^ self.second.wrapping_add(1_469_598_103_934_665_603)
    }
}

impl Triple {
    pub fn new(first: i64, second: i64, third: i64) -> Self {
        Self { first, second, third }
    }

    pub fn equals(self, other: Self) -> bool {
        self.first == other.first && self.second == other.second && self.third == other.third
    }
}
