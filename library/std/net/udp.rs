// Rust 2024 reference parity for `std::net::udp`

use crate::net::addr::{IpAddr, NetError, SocketAddr};
use crate::time::duration::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RawBuf {
    pub cap: i64,
    pub len: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RecvResult {
    pub len: i64,
    pub addr: SocketAddr,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UdpSocket {
    pub bound_addr: SocketAddr,
    pub peer_addr: SocketAddr,
    pub is_open: bool,
    pub is_connected: bool,
    pub broadcast: bool,
    pub multicast_joined: i64,
    pub queued_len: i64,
    pub last_sender: SocketAddr,
    pub read_timeout_ms: i64,
    pub write_timeout_ms: i64,
}

impl UdpSocket {
    pub fn bind(addr: SocketAddr) -> Result<Self, NetError> {
        if addr.port_num == 1 {
            return Err(NetError::AddrInUse);
        }
        let actual_port = if addr.port_num == 0 { 49152 } else { addr.port_num };
        let actual_addr = SocketAddr {
            ip_val: addr.ip_val,
            port_num: actual_port,
        };
        Ok(Self {
            bound_addr: actual_addr,
            peer_addr: actual_addr,
            is_open: true,
            is_connected: false,
            broadcast: false,
            multicast_joined: 0,
            queued_len: 0,
            last_sender: actual_addr,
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

    pub fn send_to(&mut self, data: &str, target: SocketAddr) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if data.len() > 65507 {
            return Err(NetError::MessageTooLarge);
        }
        if target.port_num <= 0 {
            return Err(NetError::InvalidArgument);
        }
        let n = data.len() as i64;
        self.queued_len = n;
        self.last_sender = self.bound_addr;
        Ok(n)
    }

    pub fn recv_from(&mut self, buf: &mut RawBuf, max: i64) -> Result<RecvResult, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if max < 0 || max > buf.cap {
            return Err(NetError::InvalidArgument);
        }
        let n = self.queued_len.min(max);
        self.queued_len = 0;
        buf.len = n;
        Ok(RecvResult {
            len: n,
            addr: self.last_sender,
        })
    }

    pub fn connect(&mut self, peer: SocketAddr) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if peer.port_num <= 0 {
            return Err(NetError::InvalidArgument);
        }
        self.peer_addr = peer;
        self.is_connected = true;
        Ok(0)
    }

    pub fn send(&mut self, data: &str) -> Result<i64, NetError> {
        if !self.is_open || !self.is_connected {
            return Err(NetError::NotConnected);
        }
        if data.len() > 65507 {
            return Err(NetError::MessageTooLarge);
        }
        let n = data.len() as i64;
        self.queued_len = n;
        self.last_sender = self.bound_addr;
        Ok(n)
    }

    pub fn recv(&mut self, buf: &mut RawBuf, max: i64) -> Result<i64, NetError> {
        if !self.is_open || !self.is_connected {
            return Err(NetError::NotConnected);
        }
        if max < 0 || max > buf.cap {
            return Err(NetError::InvalidArgument);
        }
        let n = self.queued_len.min(max);
        self.queued_len = 0;
        buf.len = n;
        Ok(n)
    }

    pub fn close(self) -> i64 {
        0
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

    pub fn set_broadcast(&mut self, enable: bool) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        self.broadcast = enable;
        Ok(0)
    }

    pub fn join_multicast(&mut self, group: IpAddr, iface: IpAddr) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if !group.is_multicast() || group.version != iface.version {
            return Err(NetError::InvalidArgument);
        }
        self.multicast_joined += 1;
        Ok(0)
    }

    pub fn leave_multicast(&mut self, group: IpAddr, iface: IpAddr) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if !group.is_multicast() || self.multicast_joined <= 0 || group.version != iface.version {
            return Err(NetError::InvalidArgument);
        }
        self.multicast_joined -= 1;
        Ok(0)
    }

    pub fn peek_from(&self, buf: &mut RawBuf, max: i64) -> Result<RecvResult, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if max < 0 || max > buf.cap {
            return Err(NetError::InvalidArgument);
        }
        let n = self.queued_len.min(max);
        buf.len = n;
        Ok(RecvResult {
            len: n,
            addr: self.last_sender,
        })
    }

    pub fn set_nonblocking(&mut self, _enable: bool) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        Ok(0)
    }

    pub fn set_ttl(&mut self, ttl: i64) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        if !(1..=255).contains(&ttl) {
            return Err(NetError::InvalidArgument);
        }
        Ok(0)
    }

    pub fn set_multicast_loop(&mut self, _enable: bool) -> Result<i64, NetError> {
        if !self.is_open {
            return Err(NetError::NotConnected);
        }
        Ok(0)
    }

    pub fn bind_reuse(addr: SocketAddr) -> Result<Self, NetError> {
        Self::bind(addr)
    }
}
