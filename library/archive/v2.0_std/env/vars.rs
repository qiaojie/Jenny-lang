// Rust reference baseline for std::env::vars (Stage 1 ~ Stage 4: 16 APIs)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnvError {
    InvalidUnicode,
    InvalidKey,
    InvalidValue,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PathBuf {
    pub depth: i64,
    pub len_bytes: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnvPair<'a> {
    pub k: &'a str,
    pub v: &'a str,
}

impl<'a> EnvPair<'a> {
    pub fn key(&self) -> &'a str {
        self.k
    }

    pub fn value(&self) -> &'a str {
        self.v
    }
}

#[derive(Debug, Clone)]
pub struct EnvVars<'a> {
    pub pairs: Vec<EnvPair<'a>>,
    pub cursor: usize,
}

fn has_invalid_env_key(key: &str) -> bool {
    key.is_empty() || key.as_bytes().iter().any(|&b| b == 0 || b == b'=')
}

fn query_sandbox_env(key: &str) -> Option<&'static str> {
    match key {
        "JENNY_HOME" => Some("/opt/jenny"),
        "JENNY_COLOR" => Some("1"),
        "JENNY_DEBUG" => Some("false"),
        "JENNY_MODE" => Some("fast"),
        _ => None,
    }
}

impl<'a> EnvVars<'a> {
    pub fn get(key: &str) -> Result<Option<String>, EnvError> {
        if has_invalid_env_key(key) {
            return Err(EnvError::InvalidKey);
        }
        Ok(query_sandbox_env(key).map(|s| s.to_string()))
    }

    pub fn get_or(key: &str, default_val: &str) -> Result<String, EnvError> {
        if has_invalid_env_key(key) {
            return Err(EnvError::InvalidKey);
        }
        Ok(query_sandbox_env(key).unwrap_or(default_val).to_string())
    }

    pub fn contains(key: &str) -> bool {
        !has_invalid_env_key(key) && query_sandbox_env(key).is_some()
    }

    pub fn set(key: &str, _value: &str) -> Result<i64, EnvError> {
        if has_invalid_env_key(key) {
            return Err(EnvError::InvalidKey);
        }
        Ok(0)
    }

    pub fn remove(key: &str) -> Result<i64, EnvError> {
        if has_invalid_env_key(key) {
            return Err(EnvError::InvalidKey);
        }
        Ok(0)
    }

    pub fn snapshot() -> Result<EnvVars<'static>, EnvError> {
        Ok(EnvVars {
            pairs: vec![
                EnvPair {
                    k: "JENNY_HOME",
                    v: "/opt/jenny",
                },
                EnvPair {
                    k: "JENNY_COLOR",
                    v: "1",
                },
            ],
            cursor: 0,
        })
    }

    pub fn len(&self) -> i64 {
        self.pairs.len() as i64
    }

    pub fn next_pair(&mut self) -> Option<EnvPair<'a>> {
        if self.cursor >= self.pairs.len() {
            None
        } else {
            let p = self.pairs[self.cursor].clone();
            self.cursor += 1;
            Some(p)
        }
    }

    pub fn lookup(&self, key: &str) -> Option<&'a str> {
        self.pairs.iter().find(|p| p.k == key).map(|p| p.v)
    }

    pub fn keys(&self) -> Vec<&'a str> {
        self.pairs.iter().map(|p| p.k).collect()
    }

    pub fn get_bool(key: &str) -> Result<Option<bool>, EnvError> {
        if has_invalid_env_key(key) {
            return Err(EnvError::InvalidKey);
        }
        let Some(v) = query_sandbox_env(key) else {
            return Ok(None);
        };
        match v {
            "1" | "true" => Ok(Some(true)),
            "0" | "false" => Ok(Some(false)),
            _ => Err(EnvError::InvalidValue),
        }
    }

    pub fn get_i64(key: &str) -> Result<Option<i64>, EnvError> {
        if has_invalid_env_key(key) {
            return Err(EnvError::InvalidKey);
        }
        let Some(v) = query_sandbox_env(key) else {
            return Ok(None);
        };
        v.parse::<i64>().map(Some).map_err(|_| EnvError::InvalidValue)
    }

    pub fn split_paths(key: &str) -> Result<Vec<PathBuf>, EnvError> {
        if has_invalid_env_key(key) {
            return Err(EnvError::InvalidKey);
        }
        let Some(v) = query_sandbox_env(key) else {
            return Ok(Vec::new());
        };
        Ok(vec![PathBuf {
            depth: 1,
            len_bytes: v.len() as i64,
        }])
    }

    pub fn with_override<F: FnOnce() -> i64>(
        key: &str,
        _value: &str,
        body: F,
    ) -> Result<i64, EnvError> {
        if has_invalid_env_key(key) {
            return Err(EnvError::InvalidKey);
        }
        Ok(body())
    }
}
