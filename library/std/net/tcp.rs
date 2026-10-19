// Rust 2024 reference parity for `std::net::tcp`

use crate::net::addr::{NetError, SocketAddr};
use crate::time::duration::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RawBuf {
    pub cap: i64,
    pub len: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TcpListener {
    pub bound_addr: SocketAddr,
    pub is_open: bool,
    pub accepted_count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TcpStream {
    pub local_ep: SocketAddr,
    pub peer_ep: SocketAddr,
    pub is_open: bool,
    pub write_shut: bool,
    pub nodelay: bool,
    pub pending_bytes: i64,
    pub read_timeout_ms: i64,
    pub write_timeout_ms: i64,
}

impl TcpListener {
    pub fn bind(addr: SocketAddr) -> Result<Self, NetError> {
        if addr.port_num == 1 {
            return Err(NetError::AddrInUse);
        }
        let actual_port = if addr.port_num == 0 { 49152 } else { addr.port_num };
        Ok(Self {
            bound_addr: SocketAddr {
                ip_val: addr.ip_val,
                port_num: actual_port,
            },
            is_open: true,
            accepted_count: 0,
        })
    }

    pub fn accept(&mut self) -> Result<TcpStream, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        self.accepted_count += 1;
        Ok(TcpStream {
            local_ep: self.bound_addr,
            peer_ep: SocketAddr {
                ip_val: self.bound_addr.ip_val,
                port_num: 50000 + self.accepted_count,
            },
            is_open: true,
            write_shut: false,
            nodelay: false,
            pending_bytes: 0,
            read_timeout_ms: 0,
            write_timeout_ms: 0,
        })
    }

    pub fn local_addr(&self) -> Result<SocketAddr, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        Ok(self.bound_addr)
    }

    pub fn close(self) -> i64 {
        0
    }

    pub fn set_nonblocking(&mut self, _enable: bool) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        Ok(0)
    }

    pub fn bind_reuse(addr: SocketAddr, backlog: i64) -> Result<Self, NetError> {
        if backlog <= 0 {
            return Err(NetError::InvalidArgument);
        }
        Self::bind(addr)
    }
}

impl TcpStream {
    pub fn connect(addr: SocketAddr) -> Result<Self, NetError> {
        if addr.port_num <= 0 {
            return Err(NetError::ConnectionRefused);
        }
        if addr.port_num == 9 {
            return Err(NetError::TimedOut);
        }
        Ok(Self {
            local_ep: SocketAddr {
                ip_val: addr.ip_val,
                port_num: 49153,
            },
            peer_ep: addr,
            is_open: true,
            write_shut: false,
            nodelay: false,
            pending_bytes: 0,
            read_timeout_ms: 0,
            write_timeout_ms: 0,
        })
    }

    pub fn read(&mut self, buf: &mut RawBuf, max: i64) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if max < 0 || max > buf.cap {
            return Err(NetError::InvalidArgument);
        }
        let n = self.pending_bytes.min(max);
        self.pending_bytes -= n;
        buf.len = n;
        Ok(n)
    }

    pub fn write(&mut self, data: &str) -> Result<i64, NetError> {
        if !self.is_open || self.write_shut {
            return Err(NetError::NotConnected);
        }
        let n = data.len() as i64;
        self.pending_bytes += n;
        Ok(n)
    }

    pub fn peer_addr(&self) -> Result<SocketAddr, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        Ok(self.peer_ep)
    }

    pub fn shutdown_write(&mut self) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        self.write_shut = true;
        Ok(0)
    }

    pub fn close(self) -> i64 {
        0
    }

    pub fn connect_timeout(addr: SocketAddr, timeout: Duration) -> Result<Self, NetError> {
        if timeout.secs <= 0 && timeout.nanos <= 0 {
            return Err(NetError::InvalidArgument);
        }
        Self::connect(addr)
    }

    pub fn set_read_timeout(&mut self, timeout: Option<Duration>) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        self.read_timeout_ms = timeout.map(|d| d.secs * 1000 + d.nanos / 1_000_000).unwrap_or(0);
        Ok(0)
    }

    pub fn set_write_timeout(&mut self, timeout: Option<Duration>) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        self.write_timeout_ms = timeout.map(|d| d.secs * 1000 + d.nanos / 1_000_000).unwrap_or(0);
        Ok(0)
    }

    pub fn write_all(&mut self, data: &str) -> Result<i64, NetError> {
        if !self.is_open || self.write_shut || data.is_empty() {
            return Err(NetError::WriteZero);
        }
        let n = data.len() as i64;
        self.pending_bytes += n;
        Ok(n)
    }

    pub fn read_exact(&mut self, buf: &mut RawBuf, count: i64) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if count < 0 || count > buf.cap {
            return Err(NetError::InvalidArgument);
        }
        if self.pending_bytes < count {
            return Err(NetError::UnexpectedEof);
        }
        self.pending_bytes -= count;
        buf.len = count;
        Ok(count)
    }

    pub fn set_nodelay(&mut self, enable: bool) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        self.nodelay = enable;
        Ok(0)
    }

    pub fn local_addr(&self) -> Result<SocketAddr, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        Ok(self.local_ep)
    }

    pub fn set_nonblocking(&mut self, _enable: bool) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        Ok(0)
    }

    pub fn set_keepalive(&mut self, interval: Option<Duration>) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if let Some(d) = interval {
            if d.secs == 0 && d.nanos == 0 {
                return Err(NetError::InvalidArgument);
            }
        }
        Ok(0)
    }

    pub fn peek(&self, buf: &mut RawBuf, max: i64) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if max < 0 || max > buf.cap {
            return Err(NetError::InvalidArgument);
        }
        let n = self.pending_bytes.min(max);
        buf.len = n;
        Ok(n)
    }

    pub fn take_error(&mut self) -> Option<NetError> {
        if self.is_open {
            None
        } else {
            Some(NetError::NotConnected)
        }
    }
}
