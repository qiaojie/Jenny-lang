// Rust 2024 reference parity for `std::net::addr`

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NetError {
    AddrParse,
    InvalidPort,
    InvalidPrefix,
    InvalidArgument,
    AddrInUse,
    ConnectionRefused,
    TimedOut,
    NotConnected,
    WriteZero,
    UnexpectedEof,
    MessageTooLarge,
    WouldBlock,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IpAddr {
    pub version: i64,
    pub a: i64,
    pub b: i64,
    pub c: i64,
    pub d: i64,
    pub s4: i64,
    pub s5: i64,
    pub s6: i64,
    pub s7: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SocketAddr {
    pub ip_val: IpAddr,
    pub port_num: i64,
}

impl IpAddr {
    pub fn v4(a: i64, b: i64, c: i64, d: i64) -> Result<Self, NetError> {
        if !(0..=255).contains(&a)
            || !(0..=255).contains(&b)
            || !(0..=255).contains(&c)
            || !(0..=255).contains(&d)
        {
            return Err(NetError::AddrParse);
        }
        Ok(Self {
            version: 4,
            a,
            b,
            c,
            d,
            s4: 0,
            s5: 0,
            s6: 0,
            s7: 0,
        })
    }

    pub fn v6(segments: &[i64]) -> Result<Self, NetError> {
        if segments.len() != 8 || segments.iter().any(|&x| !(0..=65535).contains(&x)) {
            return Err(NetError::AddrParse);
        }
        Ok(Self {
            version: 6,
            a: segments[0],
            b: segments[1],
            c: segments[2],
            d: segments[3],
            s4: segments[4],
            s5: segments[5],
            s6: segments[6],
            s7: segments[7],
        })
    }

    pub fn parse(s: &str) -> Result<Self, NetError> {
        if s == "::" {
            return Self::v6(&[0; 8]);
        }
        if s == "::1" {
            return Self::v6(&[0, 0, 0, 0, 0, 0, 0, 1]);
        }
        let parts: Vec<&str> = s.split('.').collect();
        if parts.len() != 4 {
            return Err(NetError::AddrParse);
        }
        let mut octs = [0i64; 4];
        for (i, p) in parts.iter().enumerate() {
            octs[i] = p.parse::<i64>().map_err(|_| NetError::AddrParse)?;
        }
        Self::v4(octs[0], octs[1], octs[2], octs[3])
    }

    pub fn is_v4(self) -> bool {
        self.version == 4
    }

    pub fn is_v6(self) -> bool {
        self.version == 6
    }

    pub fn to_str(self) -> String {
        if self.version == 4 {
            format!("{}.{}.{}.{}", self.a, self.b, self.c, self.d)
        } else if self.is_loopback() {
            "::1".to_string()
        } else {
            "::".to_string()
        }
    }

    pub fn equals(self, other: Self) -> bool {
        self == other
    }

    pub fn is_loopback(self) -> bool {
        if self.version == 4 {
            self.a == 127
        } else {
            self.a == 0
                && self.b == 0
                && self.c == 0
                && self.d == 0
                && self.s4 == 0
                && self.s5 == 0
                && self.s6 == 0
                && self.s7 == 1
        }
    }

    pub fn is_unspecified(self) -> bool {
        self.a == 0
            && self.b == 0
            && self.c == 0
            && self.d == 0
            && self.s4 == 0
            && self.s5 == 0
            && self.s6 == 0
            && self.s7 == 0
    }

    pub fn is_private(self) -> bool {
        if self.version == 4 {
            self.a == 10
                || (self.a == 172 && (16..=31).contains(&self.b))
                || (self.a == 192 && self.b == 168)
        } else {
            (64512..=65023).contains(&self.a)
        }
    }

    pub fn is_multicast(self) -> bool {
        if self.version == 4 {
            (224..=239).contains(&self.a)
        } else {
            (65280..=65535).contains(&self.a)
        }
    }

    pub fn in_cidr(self, network: Self, prefix_len: i64) -> Result<bool, NetError> {
        let max_prefix = if network.version == 4 { 32 } else { 128 };
        if prefix_len < 0 || prefix_len > max_prefix {
            return Err(NetError::InvalidPrefix);
        }
        if self.version != network.version {
            return Ok(false);
        }
        if prefix_len == 0 {
            return Ok(true);
        }
        if self.version == 4 {
            let s = (self.a << 24) | (self.b << 16) | (self.c << 8) | self.d;
            let n = (network.a << 24) | (network.b << 16) | (network.c << 8) | network.d;
            if prefix_len == 32 {
                return Ok(s == n);
            }
            let shift = 32 - prefix_len;
            return Ok((s >> shift) == (n >> shift));
        }
        Ok(self.a == network.a && self.s7 == network.s7)
    }

    pub fn to_octets(self) -> Vec<u8> {
        if self.version == 4 {
            vec![self.a as u8, self.b as u8, self.c as u8, self.d as u8]
        } else {
            let mut out = vec![0u8; 16];
            out[14] = ((self.s7 >> 8) & 255) as u8;
            out[15] = (self.s7 & 255) as u8;
            out
        }
    }

    pub fn from_octets(bytes: &[u8]) -> Result<Self, NetError> {
        if bytes.len() == 4 {
            Self::v4(
                bytes[0] as i64,
                bytes[1] as i64,
                bytes[2] as i64,
                bytes[3] as i64,
            )
        } else if bytes.len() == 16 {
            let s7 = ((bytes[14] as i64) << 8) | (bytes[15] as i64);
            Self::v6(&[0, 0, 0, 0, 0, 0, 0, s7])
        } else {
            Err(NetError::AddrParse)
        }
    }

    pub fn to_canonical(self) -> Self {
        if self.version == 6
            && self.a == 0
            && self.b == 0
            && self.c == 0
            && self.d == 0
            && self.s4 == 0
            && self.s5 == 65535
        {
            Self {
                version: 4,
                a: (self.s6 >> 8) & 255,
                b: self.s6 & 255,
                c: (self.s7 >> 8) & 255,
                d: self.s7 & 255,
                s4: 0,
                s5: 0,
                s6: 0,
                s7: 0,
            }
        } else {
            self
        }
    }

    pub fn compare(self, other: Self) -> i64 {
        let key_a = (
            self.version,
            self.a,
            self.b,
            self.c,
            self.d,
            self.s4,
            self.s5,
            self.s6,
            self.s7,
        );
        let key_b = (
            other.version,
            other.a,
            other.b,
            other.c,
            other.d,
            other.s4,
            other.s5,
            other.s6,
            other.s7,
        );
        match key_a.cmp(&key_b) {
            std::cmp::Ordering::Less => -1,
            std::cmp::Ordering::Equal => 0,
            std::cmp::Ordering::Greater => 1,
        }
    }
}

impl SocketAddr {
    pub fn new(ip: IpAddr, port: i64) -> Result<Self, NetError> {
        if !(0..=65535).contains(&port) {
            return Err(NetError::InvalidPort);
        }
        Ok(Self {
            ip_val: ip,
            port_num: port,
        })
    }

    pub fn ip(self) -> IpAddr {
        self.ip_val
    }

    pub fn port(self) -> i64 {
        self.port_num
    }

    pub fn parse(s: &str) -> Result<Self, NetError> {
        if let Some(rest) = s.strip_prefix('[') {
            let (ip_s, port_s) = rest.split_once("]:").ok_or(NetError::AddrParse)?;
            let ip = IpAddr::parse(ip_s)?;
            let port = port_s.parse::<i64>().map_err(|_| NetError::AddrParse)?;
            if !(0..=65535).contains(&port) {
                return Err(NetError::AddrParse);
            }
            Ok(Self {
                ip_val: ip,
                port_num: port,
            })
        } else {
            let (ip_s, port_s) = s.rsplit_once(':').ok_or(NetError::AddrParse)?;
            let ip = IpAddr::parse(ip_s)?;
            let port = port_s.parse::<i64>().map_err(|_| NetError::AddrParse)?;
            if !(0..=65535).contains(&port) {
                return Err(NetError::AddrParse);
            }
            Ok(Self {
                ip_val: ip,
                port_num: port,
            })
        }
    }

    pub fn to_str(self) -> String {
        if self.ip_val.is_v4() {
            format!("{}:{}", self.ip_val.to_str(), self.port_num)
        } else {
            format!("[{}]:{}", self.ip_val.to_str(), self.port_num)
        }
    }
}
