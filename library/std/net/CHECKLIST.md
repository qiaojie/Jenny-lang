# `std::net` 子域意图蓝图与四阶段 API 检查清单 (`std/net/CHECKLIST.md`)

> **所属层级**：Layer 3（网络地址解析与 TCP/UDP 套接字层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`addr.jni`](./addr.jni)、[`tcp.jni`](./tcp.jni)、[`udp.jni`](./udp.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain net`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::net` 将“地址值类型”与“套接字 I/O”严格拆分：
1. **`std::net::addr`**：`IpAddr`（v4/v6）与 `SocketAddr` 的构造、解析、分类与格式化，**全部为纯函数**，无副作用，不做 DNS 解析；
2. **`std::net::tcp`**：`TcpListener` / `TcpStream`，面向连接的字节流；所有触达网络的 API 声明 `effects [Net]`，连接/流以 `own self` 关闭；
3. **`std::net::udp`**：`UdpSocket` 数据报收发；同样声明 `effects [Net]`。

阻塞语义为默认；超时以 `std::time::duration::Duration` 表达。失败统一为 `pub error NetError { ... }`（`AddrParse`、`ConnectionRefused`、`TimedOut`、`AddrInUse` 等）。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (扩展) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::net::addr`** | [`addr.jni`](./addr.jni) | `10 / 10` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | **21 / 21** (`100.0%`) |
| **`std::net::tcp`** | [`tcp.jni`](./tcp.jni) | `10 / 10` ✅ | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | **23 / 23** (`100.0%`) |
| **`std::net::udp`** | [`udp.jni`](./udp.jni) | `8 / 8` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **18 / 18** (`100.0%`) |
| **子域合计** | **3 个模块** | **`28 / 28` (100%)** | **`19 / 19` (100%)** | **`10 / 10` (100%)** | **`5 / 5` (100%)** | **`62 / 62` (`100.0%`)** |

---

## 3. `std::net::addr` 四阶段 API 清单 (`21 / 21`)

### ✅ Stage 1：最小契约骨架 (`10 / 10` 已完成)
* `[x]` `IpAddr.v4(a: i64, b: i64, c: i64, d: i64) -> IpAddr ! NetError` — *契约：`requires` 四个八位组均在 `[0, 255]` else `NetError.AddrParse`（纯函数）*
* `[x]` `IpAddr.v6(segments: []i64) -> IpAddr ! NetError` — *契约：`requires segments.len() == 8` 且每段在 `[0, 65535]` else `NetError.AddrParse`（纯函数）*
* `[x]` `IpAddr.parse(s: str) -> IpAddr ! NetError` — *契约：合法 v4/v6 文本，否则 `NetError.AddrParse`（纯函数，不做 DNS）*
* `[x]` `IpAddr.is_v4(self) -> bool` — *契约：与 `is_v6` 互斥且互补（纯函数）*
* `[x]` `IpAddr.is_v6(self) -> bool` — *契约：与 `is_v4` 互斥且互补（纯函数）*
* `[x]` `IpAddr.to_str(self) -> String` — *契约：`ensures IpAddr.parse(result) == self`（纯函数，满足 `ToStr`）*
* `[x]` `IpAddr.equals(self, other: IpAddr) -> bool` — *契约：自反、对称、传递（纯函数）*
* `[x]` `SocketAddr.new(ip: IpAddr, port: i64) -> SocketAddr ! NetError` — *契约：`requires port >= 0 && port <= 65535 else NetError.InvalidPort`（纯函数）*
* `[x]` `SocketAddr.ip(self) -> IpAddr` — *契约：返回构造时的 IP（纯函数）*
* `[x]` `SocketAddr.port(self) -> i64` — *契约：`ensures result >= 0 && result <= 65535`（纯函数）*

### ✅ Stage 2：生产核心方法面补齐 (`6 / 6` 已完成)
> **意图说明**：补齐地址分类（回环/未指定/私有/组播）与 `host:port` 文本解析，全部纯函数。
* `[x]` `IpAddr.is_loopback(self) -> bool` — *契约：v4 为 `127.0.0.0/8`，v6 为 `::1`（纯函数）*
* `[x]` `IpAddr.is_unspecified(self) -> bool` — *契约：`0.0.0.0` 或 `::`（纯函数）*
* `[x]` `IpAddr.is_private(self) -> bool` — *契约：RFC 1918 / ULA 范围（纯函数）*
* `[x]` `IpAddr.is_multicast(self) -> bool` — *契约：v4 `224.0.0.0/4`，v6 `ff00::/8`（纯函数）*
* `[x]` `SocketAddr.parse(s: str) -> SocketAddr ! NetError` — *契约：形如 `1.2.3.4:80` 或 `[::1]:80`，否则 `NetError.AddrParse`（纯函数）*
* `[x]` `SocketAddr.to_str(self) -> String` — *契约：`ensures SocketAddr.parse(result) == self`（纯函数）*

### ✅ Stage 3：CIDR 与字节序转换 (`3 / 3` 已完成)
* `[x]` `IpAddr.in_cidr(self, network: IpAddr, prefix_len: i64) -> bool ! NetError` — *契约：`requires` 前缀长度合法（v4 `<= 32`，v6 `<= 128`）else `NetError.InvalidPrefix`（纯函数）*
* `[x]` `IpAddr.to_octets(self) -> []u8` — *契约：`ensures result.len() == 4 || result.len() == 16`（纯函数）*
* `[x]` `IpAddr.from_octets(bytes: []u8) -> IpAddr ! NetError` — *契约：`requires bytes.len() == 4 || bytes.len() == 16 else NetError.AddrParse`（纯函数）*

### ✅ Stage 4：v1.0 加固：IPv4 映射与规范化 (`2 / 2` 已完成)
* `[x]` `IpAddr.to_canonical(self) -> IpAddr` — *契约：IPv4 映射的 IPv6 地址折叠为 v4（纯函数）*
* `[x]` `IpAddr.compare(self, other: IpAddr) -> i64` — *契约：全序，`ensures result == -1 || result == 0 || result == 1`（纯函数）*

---

## 4. `std::net::tcp` 四阶段 API 清单 (`23 / 23`)

### ✅ Stage 1：最小契约骨架 (`10 / 10` 已完成)
* `[x]` `TcpListener.bind(addr: SocketAddr) -> TcpListener ! NetError` — *契约：端口占用 else `NetError.AddrInUse`；副作用：[Net]*
* `[x]` `TcpListener.accept(mut self) -> TcpStream ! NetError` — *契约：阻塞直到有连接；副作用：[Net]*
* `[x]` `TcpListener.local_addr(self) -> SocketAddr ! NetError` — *契约：绑定端口 0 时返回实际端口；副作用：[Net]*
* `[x]` `TcpListener.close(own self) -> i64` — *契约：消费监听器并释放端口；副作用：[Net]*
* `[x]` `TcpStream.connect(addr: SocketAddr) -> TcpStream ! NetError` — *契约：失败 else `NetError.ConnectionRefused` / `NetError.TimedOut`；副作用：[Net]*
* `[x]` `TcpStream.read(mut self, mut buf: RawBuf, max: i64) -> i64 ! NetError` — *契约：`ensures result >= 0 && result <= max`，0 表示对端关闭；副作用：[Net]*
* `[x]` `TcpStream.write(mut self, data: str) -> i64 ! NetError` — *契约：`ensures result >= 0 && result <= data.len()`；副作用：[Net]*
* `[x]` `TcpStream.peer_addr(self) -> SocketAddr ! NetError` — *契约：已连接流返回对端地址；副作用：[Net]*
* `[x]` `TcpStream.shutdown_write(mut self) -> i64 ! NetError` — *契约：半关闭写端，对端读到 EOF；副作用：[Net]*
* `[x]` `TcpStream.close(own self) -> i64` — *契约：消费连接；副作用：[Net]*

### ✅ Stage 2：生产核心方法面补齐 (`7 / 7` 已完成)
> **意图说明**：补齐超时连接、读写超时、`write_all`、`read_exact` 与 `TCP_NODELAY`，不堆叠异步运行时概念。
* `[x]` `TcpStream.connect_timeout(addr: SocketAddr, timeout: Duration) -> TcpStream ! NetError` — *契约：`requires timeout > Duration.zero() else NetError.InvalidArgument`；副作用：[Net]*
* `[x]` `TcpStream.set_read_timeout(mut self, timeout: Duration?) -> i64 ! NetError` — *契约：`none` 表示无限等待；副作用：[Net]*
* `[x]` `TcpStream.set_write_timeout(mut self, timeout: Duration?) -> i64 ! NetError` — *契约：`none` 表示无限等待；副作用：[Net]*
* `[x]` `TcpStream.write_all(mut self, data: str) -> i64 ! NetError` — *契约：`ensures result == data.len()`，否则 `NetError.WriteZero`；副作用：[Net]*
* `[x]` `TcpStream.read_exact(mut self, mut buf: RawBuf, count: i64) -> i64 ! NetError` — *契约：`requires count >= 0 && count <= buf.cap`，提前 EOF else `NetError.UnexpectedEof`；副作用：[Net]*
* `[x]` `TcpStream.set_nodelay(mut self, enable: bool) -> i64 ! NetError` — *契约：开关 Nagle 算法；副作用：[Net]*
* `[x]` `TcpStream.local_addr(self) -> SocketAddr ! NetError` — *契约：返回本端地址；副作用：[Net]*

### ✅ Stage 3：非阻塞与保活 (`4 / 4` 已完成)
* `[x]` `TcpListener.set_nonblocking(mut self, enable: bool) -> i64 ! NetError` — *契约：启用后无连接时 `accept` 报 `NetError.WouldBlock`；副作用：[Net]*
* `[x]` `TcpStream.set_nonblocking(mut self, enable: bool) -> i64 ! NetError` — *契约：启用后无数据时 `read` 报 `NetError.WouldBlock`；副作用：[Net]*
* `[x]` `TcpStream.set_keepalive(mut self, interval: Duration?) -> i64 ! NetError` — *契约：`none` 表示关闭保活；副作用：[Net]*
* `[x]` `TcpStream.peek(self, mut buf: RawBuf, max: i64) -> i64 ! NetError` — *契约：读取但不消费数据；副作用：[Net]*

### ✅ Stage 4：v1.0 加固：地址复用与待处理队列 (`2 / 2` 已完成)
* `[x]` `TcpListener.bind_reuse(addr: SocketAddr, backlog: i64) -> TcpListener ! NetError` — *契约：`requires backlog > 0 else NetError.InvalidArgument`，启用 `SO_REUSEADDR`；副作用：[Net]*
* `[x]` `TcpStream.take_error(mut self) -> NetError? ` — *契约：读取并清除套接字挂起错误；副作用：[Net]*

---

## 5. `std::net::udp` 四阶段 API 清单 (`18 / 18`)

### ✅ Stage 1：最小契约骨架 (`8 / 8` 已完成)
* `[x]` `UdpSocket.bind(addr: SocketAddr) -> UdpSocket ! NetError` — *契约：端口占用 else `NetError.AddrInUse`；副作用：[Net]*
* `[x]` `UdpSocket.local_addr(self) -> SocketAddr ! NetError` — *契约：绑定端口 0 时返回实际端口；副作用：[Net]*
* `[x]` `UdpSocket.send_to(mut self, data: str, target: SocketAddr) -> i64 ! NetError` — *契约：`ensures result >= 0 && result <= data.len()`，数据报过大 else `NetError.MessageTooLarge`；副作用：[Net]*
* `[x]` `UdpSocket.recv_from(mut self, mut buf: RawBuf, max: i64) -> RecvResult ! NetError` — *契约：`ensures result.len <= max`，包含发送方 `SocketAddr`，超出部分被丢弃；副作用：[Net]*
* `[x]` `UdpSocket.connect(mut self, peer: SocketAddr) -> i64 ! NetError` — *契约：之后仅收发该对端数据报；副作用：[Net]*
* `[x]` `UdpSocket.send(mut self, data: str) -> i64 ! NetError` — *契约：`requires` 已 `connect` else `NetError.NotConnected`；副作用：[Net]*
* `[x]` `UdpSocket.recv(mut self, mut buf: RawBuf, max: i64) -> i64 ! NetError` — *契约：`requires` 已 `connect` else `NetError.NotConnected`；副作用：[Net]*
* `[x]` `UdpSocket.close(own self) -> i64` — *契约：消费套接字；副作用：[Net]*

### ✅ Stage 2：生产核心方法面补齐 (`6 / 6` 已完成)
> **意图说明**：补齐超时、广播、组播加入/退出与 `peek`，不引入高级发现协议。
* `[x]` `UdpSocket.set_read_timeout(mut self, timeout: Duration?) -> i64 ! NetError` — *契约：`none` 表示无限等待；副作用：[Net]*
* `[x]` `UdpSocket.set_write_timeout(mut self, timeout: Duration?) -> i64 ! NetError` — *契约：`none` 表示无限等待；副作用：[Net]*
* `[x]` `UdpSocket.set_broadcast(mut self, enable: bool) -> i64 ! NetError` — *契约：开启后允许向广播地址发送；副作用：[Net]*
* `[x]` `UdpSocket.join_multicast(mut self, group: IpAddr, iface: IpAddr) -> i64 ! NetError` — *契约：`requires group.is_multicast() else NetError.InvalidArgument`；副作用：[Net]*
* `[x]` `UdpSocket.leave_multicast(mut self, group: IpAddr, iface: IpAddr) -> i64 ! NetError` — *契约：`requires group.is_multicast() else NetError.InvalidArgument`；副作用：[Net]*
* `[x]` `UdpSocket.peek_from(self, mut buf: RawBuf, max: i64) -> RecvResult ! NetError` — *契约：读取但不消费数据报；副作用：[Net]*

### ✅ Stage 3：非阻塞、TTL 与组播控制 (`3 / 3` 已完成)
* `[x]` `UdpSocket.set_nonblocking(mut self, enable: bool) -> i64 ! NetError` — *契约：启用后无数据时报 `NetError.WouldBlock`；副作用：[Net]*
* `[x]` `UdpSocket.set_ttl(mut self, ttl: i64) -> i64 ! NetError` — *契约：`requires ttl >= 1 && ttl <= 255 else NetError.InvalidArgument`；副作用：[Net]*
* `[x]` `UdpSocket.set_multicast_loop(mut self, enable: bool) -> i64 ! NetError` — *契约：控制本机是否收到自己发出的组播；副作用：[Net]*

### ✅ Stage 4：v1.0 加固：地址复用 (`1 / 1` 已完成)
* `[x]` `UdpSocket.bind_reuse(addr: SocketAddr) -> UdpSocket ! NetError` — *契约：启用 `SO_REUSEADDR`，允许多个接收者共享端口；副作用：[Net]*
