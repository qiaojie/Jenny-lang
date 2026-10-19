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
