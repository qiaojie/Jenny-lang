// Rust reference baseline for std::env::args (Stage 1 ~ Stage 4: 14 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnvError {
    InvalidUnicode,
    IndexOutOfBounds,
    InvalidKey,
    InvalidValue,
}

#[derive(Debug, Clone)]
pub struct Args<'a> {
    pub items: Vec<&'a str>,
    pub cursor: usize,
}

impl<'a> Args<'a> {
    pub fn capture() -> Result<Args<'static>, EnvError> {
        Ok(Args {
            items: vec!["jenny", "--mode", "fast", "input.jn"],
            cursor: 0,
        })
    }

    pub fn len(&self) -> i64 {
        self.items.len() as i64
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    pub fn get(&self, idx: i64) -> Result<&'a str, EnvError> {
        if idx < 0 || (idx as usize) >= self.items.len() {
            return Err(EnvError::IndexOutOfBounds);
        }
        Ok(self.items[idx as usize])
    }

    pub fn program_name(&self) -> &'a str {
        self.items[0]
    }

    pub fn next_arg(&mut self) -> Option<&'a str> {
        if self.cursor >= self.items.len() {
            None
        } else {
            let v = self.items[self.cursor];
            self.cursor += 1;
            Some(v)
        }
    }

    pub fn rest(&self) -> &[&'a str] {
        if self.items.len() <= 1 {
            &[]
        } else {
            &self.items[1..]
        }
    }

    pub fn contains(&self, flag: &str) -> bool {
        self.items.iter().any(|&a| a == flag)
    }

    pub fn index_of(&self, flag: &str) -> i64 {
        self.items
            .iter()
            .position(|&a| a == flag)
            .map(|i| i as i64)
            .unwrap_or(-1)
    }

    pub fn option_value(&self, name: &str) -> Option<&'a str> {
        let mut i = 1;
        while i < self.items.len() {
            let arg = self.items[i];
            if arg == name && i + 1 < self.items.len() {
                return Some(self.items[i + 1]);
            }
            if let Some(rest) = arg.strip_prefix(name) {
                if let Some(val) = rest.strip_prefix('=') {
                    return Some(val);
                }
            }
            i += 1;
        }
        None
    }

    pub fn positional(&self) -> Vec<&'a str> {
        self.items
            .iter()
            .skip(1)
            .copied()
            .filter(|a| !a.starts_with('-'))
            .collect()
    }

    pub fn option_i64(&self, name: &str) -> Result<Option<i64>, EnvError> {
        match self.option_value(name) {
            None => Ok(None),
            Some(v) => v.parse::<i64>().map(Some).map_err(|_| EnvError::InvalidValue),
        }
    }

    pub fn after_double_dash(&self) -> &[&'a str] {
        match self.items.iter().position(|&a| a == "--") {
            Some(idx) if idx + 1 < self.items.len() => &self.items[(idx + 1)..],
            _ => &[],
        }
    }

    pub fn get_raw(&self, idx: i64) -> Result<&'a [u8], EnvError> {
        self.get(idx).map(|s| s.as_bytes())
    }
}
