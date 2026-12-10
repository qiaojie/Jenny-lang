# 运行期设计 · 07：C FFI 边界防火墙、跨平台异步 I/O 反应器与宿主 PAL

> **所属分卷**：`RT-Vol.7`（覆盖 `RT-12b` C FFI 防火墙与同步宿主 PAL、`RT-12c` OS 异步 I/O 反应器）
> **状态**：分期草案 v1.2（§1 回调防火墙、§3 Windows `WCStr` 栈缓冲及同步宿主 PAL 归属 **`v0.3` `M0.3.1` `FFI-4`**，已对齐已拍板的 [`P-02 v3.2`](../proposal/c_ffi_and_domain_boundary_completion_proposal.md)；§2 跨平台异步 I/O 反应器归属 **`v0.4` `libjenny_rt v2`**）
> **关联语言规范**：[`C02`](./../candidate/02_domain_boundary_and_ffi.md)、[`P-02 v3.2`](../proposal/c_ffi_and_domain_boundary_completion_proposal.md)、[`C01`](./../candidate/01_concurrency_and_fiber.md)

---

## 1. `@extern("C")` 回调函数故障防火墙（FFI Boundary Firewall）

根据提案 P-02 §5.2，被传递给外部 C 库调用的 `@extern("C") fn` 回调函数**严禁跨越 C 栈帧抛出故障或触发隔离拆栈**。

### 1.1 编译器自动注入的跳板包装（Trampoline Guard）
对于任意标注了 `@extern("C")` 的 Jenny 函数 `fn my_cb(x: i32) -> i32`，C99 后端在函数入口与出口自动包裹边界防火墙：

```c
int32_t my_cb(int32_t x) {
    // 1. 压入 FFI 不可拆栈护栏标记（使当前线程的 fault_mode 临时锁定为 FATAL_ON_FFI_BOUNDARY）
    jn_ffi_guard_t __guard = __jn_ffi_enter_callback("pkg.mod.my_cb");
    
    // 2. 执行 Jenny 函数体（若内部发生数组越界/除零等未捕获故障，__jn_fault_raise 发现处于 FFI 护栏内，
    //    直接以 FFI_BOUNDARY_FAULT 调用 abort()，绝不执行跨 C 栈帧拆栈！）
    int32_t __ret = __jn_body_my_cb(x);
    
    // 3. 弹出护栏标记并返回 C 调用方
    __jn_ffi_exit_callback(&__guard);
    return __ret;
}
```

---

## 2. 跨平台异步 I/O 反应器（OS I/O Reactor PAL）

服务 `std.net`、`std.fs` 与 [`C01`](../candidate/01_concurrency_and_fiber.md) 纤程调度器的非阻塞挂起与事件唤醒：

### 2.1 平台多路复用后端映射

| 宿主操作系统 | 首选异步 I/O 后端 | 后备兼容后端 | 核心唤醒桥接机制 |
| :--- | :--- | :--- | :--- |
| **Linux** | `io_uring`（Linux 5.10+） | `epoll` (`EPOLLET` 边缘触发 + `eventfd`) | 完成队列 CQE / `epoll_wait` `u64 user_data` 直接存放挂起纤程的 `jn_waker_t*` |
| **macOS / BSD** | `kqueue` (`EV_CLEAR`) | `poll` | `kevent.udata` 存放 `jn_waker_t*` |
| **Windows** | `IOCP`（I/O 完成端口） | `WSAPoll` | `OVERLAPPED` 扩展结构体携带 `jn_waker_t*`，完成包直接唤醒纤程 |
| **WASI (`wasm32`)** | `poll_oneoff` / WASI Preview 2 | 同步回退 | 单线程事件循环轮询 |

### 2.2 纤程 I/O 挂起与结构化取消的原子衔接

当纤程执行 `socket.read(mut buf).await` 时：
1. 若非阻塞 `recv` 立即就绪，直接返回字节数，**零挂起开销**；
2. 若返回 `EAGAIN` / `EWOULDBLOCK`：
   * 向 OS 反应器注册可读事件（或提交 `io_uring` SQE），关联当前纤程的 `Waker`；
   * **注意（M-S1 地址恒定红利）**：由于异步帧与调用方栈帧在 `.await` 期间地址恒定且被借用冻结，`io_uring` 或 Windows `IOCP` 的内核异步写缓冲可直接指向被固定的缓冲槽；
   * **取消时的安全撤销（Cancel-Safe I/O）**：若在 I/O 挂起期间，父 `FiberScope` 因超时或兄弟任务报错发起了取消，被唤醒的纤程在释放缓冲前，**必须先向反应器同步注销监听（或等待 `io_uring` `IORING_OP_ASYNC_CANCEL` / `CancelIoEx` 完成包确认内核不再写入该地址）**，然后才允许退栈释放缓冲区，彻底杜绝内核 DMA 向已释放内存写入的 UAF 漏洞！

---

## 3. Windows UTF-16 `WCStr` / `WCString` FFI 转换原语（对应提案 P-05）

为避免在 Windows 平台上每次调用 Win32/NT 宽字符 API（`CreateFileW` 等）都产生堆分配，运行时提供**栈上小缓冲区（SSO Scratch Buffer，默认 256 `u16` = 512B）优先**的转换辅助函数：

```c
typedef struct jn_wcstr_scratch {
    uint16_t* ptr;              // 指向 nul 结尾的 UTF-16 串（可能指向 inline_buf 或堆块）
    size_t    u16_len;          // 不含结尾 0 的 u16 码元数
    uint16_t  inline_buf[256];  // 栈内联缓冲（绝大多数 <= 255 字符的文件路径零堆分配！）
} jn_wcstr_scratch_t;

// 将 Jenny UTF-8 str 转换为 nul 结尾 UTF-16（若含内部 '\0' 则返回 InteriorNul 错误）
bool __jn_utf8_to_wcstr(const uint8_t* utf8_ptr, uintptr_t meta, jn_wcstr_scratch_t* out);
void __jn_wcstr_scratch_drop(jn_wcstr_scratch_t* scratch);
```
* **ASCII 快路径**：当 `meta` 最高位 `is_ascii == 1` 时，`__jn_utf8_to_wcstr` 直接用 SIMD 指令（SSE2 `_mm_unpacklo_epi8` / NEON `vmovl_u8`）将 8 位 ASCII 零扩展为 16 位 UTF-16LE，吞吐量比通用 UTF-8 解码高一个数量级。
