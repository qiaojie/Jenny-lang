# 模块十五：跨平台运行时平台抽象层与系统调用白盒契约架构 (`Jenny-PAL`)
# (`Cross-Platform Runtime Platform Abstraction Layer & White-Box Syscall Contract Architecture`)

> **规范状态**：`v2.0-spec`（跨平台 OS 宿主桥接层与全栈白盒系统原语真值源）  
> **关联文档**：[`JENNY_FORMAL_SPEC_v2.0.md`](./JENNY_FORMAL_SPEC_v2.0.md) · [`00_index_and_overview.md`](./00_index_and_overview.md) · [`08_c_interop_wasm_and_ecosystem.md`](./08_c_interop_wasm_and_ecosystem.md) · [`14_compiler_architecture_and_design.md`](./14_compiler_architecture_and_design.md)  
> **物理落盘路径**：
> * C99 跨平台桥接头文件：`compiler/runtime/jenny_pal.h`（由 [`compiler/jenny-flow/jenny_rt.h`](../../../compiler/jenny-flow/jenny_rt.h) 包含）
> * Jenny 白盒契约蓝图：`library/std/rt/pal.jni` & `library/std/rt/pal.jn`（归属 `std::rt` Layer 0 子域）

---

## 1. 设计背景与第一性原理 (`Design Motivation & First Principles`)

### 1.1 为什么标准库不能停留在“内存状态机模拟壳”？

在系统编程语言中，标准库分为两大物理象限：
1. **纯计算与堆内存数据结构象限（Layer 0 ~ Layer 2）**：如 `std::prim`、`std::core`、`std::math`、`std::slice`、`std::hash`、`std::mem`、`std::collections`、`std::str`、`std::io::{cursor,buf_io,path_buf}`、`std::codec`。它们仅依赖内存分配原语（[`std::rt::intrinsics`](../../../library/std/rt/intrinsics.jni) 中的 `rt_raw_alloc`/`free` 与 Immix GC），不涉及操作系统内核调用。
2. **OS 宿主与硬件并发象限（Layer 3 ~ Layer 4）**：如 `std::time::{instant,clock}`、`std::rand::entropy`、`std::env`、`std::process`、`std::fs`、`std::net::{tcp,udp}`、`std::thread`、`std::fiber`。它们必须与宿主操作系统内核（文件系统、网络协议栈、硬件单调时钟、CSPRNG 熵池、进程调度器、硬件原子指令与内核等待队列）发生真实的物理交互。

若缺乏统一的底层跨平台系统调用抽象层，上层标准库要么退化为“仅修改结构体计数字段的内存模拟壳（In-Memory Mock）”，要么在各个模块中散落平台相关的 `#ifdef _WIN32` C 代码，破坏 Jenny 的白盒契约边界与跨平台可移植性。

---

### 1.2 `Jenny-PAL` 的四大核心设计公理 (`Four Axioms of Jenny-PAL`)

```mermaid
flowchart TB
    subgraph StdLayer ["上层标准库 (Layer 3 & Layer 4 纯 Jenny .jni + .jn 实现)"]
        Time["std::time\n(instant, clock)"]
        Rand["std::rand\n(entropy)"]
        Env["std::env\n(args, vars)"]
        Proc["std::process\n(command, exit)"]
        FS["std::fs\n(file, dir, meta)"]
        Net["std::net\n(tcp, udp)"]
        Thread["std::thread & fiber\n(atomic, os_thread, sync, os_sync)"]
    end

    subgraph WhiteBoxGate ["Layer 0 白盒契约门禁 (library/std/rt/pal.jni)"]
        PAL_JNI["std::rt::pal (48 个正交原语)\n• 100% 标注 effects [IO | FileSystem | Net | Env | Process | Sync]\n• 100% 织入 requires / ensures 指针与长度前置契约\n• 受 Spindle E0510 静态审计保护（禁止非 std 包越权直调 C 宏）"]
    end

    subgraph CBridge ["跨平台 C99 桥接层 (compiler/runtime/jenny_pal.h)"]
        Win32["Windows (_WIN32)\nWin32 API + Winsock2 (ws2_32)\n+ WaitOnAddress (synchronization)"]
        POSIX["POSIX (Linux / macOS / BSD)\nPOSIX.1-2008 + BSD Sockets\n+ pthread + futex / __ulock"]
        WASI["WebAssembly (__wasi__)\nWASI Preview 1/2\n(__wasi_clock / fd / path / random)"]
    end

    Time & Rand & Env & Proc & FS & Net & Thread ==>|"import std::rt::pal"| PAL_JNI
    PAL_JNI ==>|"1:1 零开销内联绑定"| Win32 & POSIX & WASI
```

1. **公理一：奥卡姆剃刀极简正交（48 原语完备覆盖律）**
   * 拒绝将 POSIX 或 Win32 数百个历史遗留 API 照搬进运行时。通过正交分解，全套 OS 宿主与并发能力被收敛为 **7 大域、共 48 个正交 C 桥接原语**。
   * 特别是同步原语：仅通过 **5 个硬件原子内建原语 (`pal_atomic_*`) + 1 个内核地址等待原语 (`pal_sync_futex`：映射 Windows `WaitOnAddress` / Linux `futex`)**，即可在纯 Jenny 代码层构建出真实跨平台的 `FutexWord`、`OsMutex`、`OsRwLock`、`OsCondvar`、`OsBarrier`、`OsOnceCell`、`OsSemaphore` 与 `OsEvent`。
2. **公理二：零封送标量 ABI 与 `RawBuf` 直通（Zero-Marshaling Scalar ABI）**
   * 所有 `pal_*` 函数的参数与返回值仅使用 Jenny 原生标量（`i64`、`bool`、`str`）与二元元组 `(bool, i64)`；
   * 所有字节流或数组型输出（如文件读写、网络收发、环境变量读取、目录项枚举、`stat` 元数据读取）统一直接读写调用方传入的 **`RawBuf` 连续线性内存句柄（`raw_ptr: i64`）**，跨 C 边界零结构体封送、零隐式堆分配。
3. **公理三：标准化负错误码 `PalErrno` 协议（Unified Negative Errno Convention）**
   * 除纯查询函数外，所有可能产生系统错误的 `pal_*` 函数统一返回 `i64`：
     * **`result >= 0`**：操作成功（表示实际读写的字节数、分配的系统文件描述符 `fd`、套接字句柄、子进程槽位或状态码）；
     * **`result < 0`**：操作失败，返回跨平台归一化的负整数错误码 `PalErrno`（将 Windows `GetLastError()` / `WSAGetLastError()` 与 POSIX `errno` 统一映射为 `-1` ~ `-12`），由上层 `.jn` 模块通过 `guard rc >= 0 else ...` 转换为领域错误（如 `FsError.NotFound`、`NetError.TimedOut`）。
4. **公理四：全栈白盒契约与 `E0510` 供应链隔离**
   * 每个 `pal_*` 原语必须在 `library/std/rt/pal.jni` 中声明精确的 `effects [...]`（`IO`、`FileSystem`、`Net`、`Env`、`Process`、`Sync`）与 `requires` 边界契约；
   * `Spindle` 包管理器强制执行 `E0510_UNDECLARED_RT_INTRINSIC`：仅 `std::rt::pal` 允许绑定 `jenny_pal.h` 中的 `jn_pal_*` C 函数，上层模块必须显式 `import std::rt::pal`，从而使 `Tapestry.toml` 的模块级 `allow_effects` 沙箱 100% 闭环生效。

---

## 2. 跨平台错误码与常量归一化规范 (`Normalized PalErrno & Flags`)

### 2.1 标准化负错误码表 (`PalErrno`)

`jenny_pal.h` 内部提供 `jn_pal_map_win32_err(DWORD)` 与 `jn_pal_map_posix_err(int)`，将底层 OS 错误码统一映射为以下 12 个负整数常量：

| `PalErrno` 常量值 | 符号名 | Windows (`GetLastError` / `WSA*`) 映射源 | POSIX (`errno`) 映射源 | 上层标准库对应错误变体 |
| :---: | :--- | :--- | :--- | :--- |
| **`-1`** | `PAL_ERR_NOT_FOUND` | `ERROR_FILE_NOT_FOUND`, `ERROR_PATH_NOT_FOUND` | `ENOENT` | `FsError.NotFound` |
| **`-2`** | `PAL_ERR_PERMISSION` | `ERROR_ACCESS_DENIED`, `WSAEACCES` | `EACCES`, `EPERM` | `FsError.PermissionDenied`, `NetError.PermissionDenied` |
| **`-3`** | `PAL_ERR_TIMED_OUT` | `WAIT_TIMEOUT`, `WSAETIMEDOUT` | `ETIMEDOUT` | `NetError.TimedOut`, `SyncError.TimedOut` |
| **`-4`** | `PAL_ERR_WOULD_BLOCK` | `WSAEWOULDBLOCK` | `EAGAIN`, `EWOULDBLOCK` | `NetError.WouldBlock` |
| **`-5`** | `PAL_ERR_CONN_REFUSED` | `WSAECONNREFUSED` | `ECONNREFUSED` | `NetError.ConnectionRefused` |
| **`-6`** | `PAL_ERR_ALREADY_EXISTS` | `ERROR_FILE_EXISTS`, `ERROR_ALREADY_EXISTS` | `EEXIST` | `FsError.AlreadyExists` |
| **`-7`** | `PAL_ERR_INVALID_INPUT` | `ERROR_INVALID_PARAMETER`, `WSAEINVAL` | `EINVAL` | `FsError.InvalidPath`, `NetError.InvalidAddr` |
| **`-8`** | `PAL_ERR_ADDR_IN_USE` | `WSAEADDRINUSE` | `EADDRINUSE` | `NetError.AddrInUse` |
| **`-9`** | `PAL_ERR_CONN_RESET` | `WSAECONNRESET`, `WSAECONNABORTED` | `ECONNRESET`, `EPIPE` | `NetError.ConnectionReset` |
| **`-10`** | `PAL_ERR_NOT_EMPTY` | `ERROR_DIR_NOT_EMPTY` | `ENOTEMPTY` | `FsError.DirNotEmpty` |
| **`-11`** | `PAL_ERR_IS_DIR` | `ERROR_DIRECTORY` | `EISDIR`, `ENOTDIR` | `FsError.NotADirectory` |
| **`-12`** | `PAL_ERR_IO_FAILURE` | 其他未分类 OS 错误 | 其他 `errno` | `FsError.IoFailure`, `ProcessError.SpawnFailed` |

### 2.2 文件打开标志位 (`mode_flags: i64`) 与定位基准 (`whence: i64`)

* **`pal_fs_open` 的 `mode_flags` 位掩码**：
  * `1` (`PAL_O_RDONLY`)：只读打开（文件必须存在）
  * `2` (`PAL_O_WRONLY`)：只写打开
  * `3` (`PAL_O_RDWR`)：读写打开
  * `4` (`PAL_O_CREAT`)：不存在则创建
  * `8` (`PAL_O_TRUNC`)：存在则截断为空
  * `16` (`PAL_O_APPEND`)：追加写入模式
  * `32` (`PAL_O_EXCL`)：若文件已存在则报错 `PAL_ERR_ALREADY_EXISTS`
* **`pal_fs_seek` 的 `whence` 枚举值**：
  * `0` (`SEEK_SET`：从文件头计算偏移)、`1` (`SEEK_CUR`：从当前位置计算偏移)、`2` (`SEEK_END`：从文件尾计算偏移)。

---

## 3. `Jenny-PAL` 7 大子域 48 个基础原语完整规范 (`The 48 Base Primitives`)

### 3.1 子域一：时钟与休眠原语（`PAL-Time`，5 个原语）

支撑模块：[`library/std/time/instant.jni`](../../../library/std/time/instant.jni)、[`library/std/time/clock.jni`](../../../library/std/time/clock.jni)

| 序号 | `std::rt::pal` 形式化签名与契约 | Windows (`_WIN32`) 实现 | POSIX (`Linux / macOS`) 实现 |
| :---: | :--- | :--- | :--- |
| **01** | `pub fn pal_time_monotonic_nanos() -> i64`<br>`effects [IO]`<br>`ensures result >= 0` | `QueryPerformanceCounter(&c)` 与惰性缓存的 `QueryPerformanceFrequency(&f)`，通过 `(c.QuadPart / f.QuadPart) * 1e9 + ((c.QuadPart % f.QuadPart) * 1e9) / f.QuadPart` 防溢出计算纳秒 | `clock_gettime(CLOCK_MONOTONIC, &ts)` 返回 `ts.tv_sec * 1000000000LL + ts.tv_nsec` |
| **02** | `pub fn pal_time_monotonic_res_nanos() -> i64`<br>`effects [IO]`<br>`ensures result > 0` | `max(1, 1000000000LL / QueryPerformanceFrequency())` | `clock_getres(CLOCK_MONOTONIC, &ts)` 返回纳秒分辨率 |
| **03** | `pub fn pal_time_unix_epoch_nanos() -> i64`<br>`effects [IO]`<br>`ensures result > 0` | `GetSystemTimePreciseAsFileTime(&ft)`，减去 Windows 与 Unix 纪元差 `116444736000000000ULL` 后乘以 `100` 转为纳秒 | `clock_gettime(CLOCK_REALTIME, &ts)` 返回 `ts.tv_sec * 1000000000LL + ts.tv_nsec` |
| **04** | `pub fn pal_time_local_utc_offset_secs() -> i64`<br>`effects [IO]`<br>`ensures result >= -86400 && result <= 86400` | `GetTimeZoneInformation(&tzi)`，返回 `-(tzi.Bias * 60)` 秒 | `time(&now)` + `localtime_r(&now, &tm)`，返回 `(int64_t)tm.tm_gmtoff` |
| **05** | `pub fn pal_time_sleep_nanos(nanos: i64) -> i64`<br>`effects [IO]`<br>`requires nanos >= 0`<br>`ensures result == 0` | `Sleep((DWORD)((nanos + 999999LL) / 1000000LL))`（若 `< 1ms` 且 `> 0` 则配合自旋或 `SwitchToThread`） | `struct timespec req = { nanos / 1e9, nanos % 1e9 }; nanosleep(&req, NULL);` |

---

### 3.2 子域二：系统硬件密码学熵源原语（`PAL-Entropy`，2 个原语）

支撑模块：[`library/std/rand/entropy.jni`](../../../library/std/rand/entropy.jni)、[`library/std/hash/siphash.jni`](../../../library/std/hash/siphash.jni)

| 序号 | `std::rt::pal` 形式化签名与契约 | Windows (`_WIN32`) 实现 | POSIX (`Linux / macOS`) 实现 |
| :---: | :--- | :--- | :--- |
| **06** | `pub fn pal_entropy_u64() -> i64`<br>`effects [IO]` | 调用两次 CRT `<stdlib.h>` 的 `rand_s(&u32)`（底层直调内核 `RtlGenRandom` CSPRNG）拼接为 64 位随机整数 | Linux `getrandom(&u64_val, 8, 0)` / macOS `arc4random_buf(&u64_val, 8)` / 回退读取 `/dev/urandom` |
| **07** | `pub fn pal_entropy_fill_i64(raw_ptr: i64, count: i64) -> i64`<br>`effects [IO, Mutate]`<br>`requires raw_ptr != 0 && count >= 0`<br>`ensures result == count || result < 0` | 循环调用 `pal_entropy_u64()` 填充 `((int64_t*)raw_ptr)[0..count-1]`，返回 `count` | `getrandom((int64_t*)raw_ptr, count * 8, 0)` 或读取 `/dev/urandom`，返回写入的 `i64` 字数 `count` |

---

### 3.3 子域三：进程环境与命令行参数原语（`PAL-Env`，5 个原语）

支撑模块：[`library/std/env/args.jni`](../../../library/std/env/args.jni)、[`library/std/env/vars.jni`](../../../library/std/env/vars.jni)

| 序号 | `std::rt::pal` 形式化签名与契约 | Windows (`_WIN32`) 实现 | POSIX (`Linux / macOS`) 实现 |
| :---: | :--- | :--- | :--- |
| **08** | `pub fn pal_env_argc() -> i64`<br>`effects [Env]`<br>`ensures result >= 1` | 返回 `jenny_rt.h` 在 `main(argc, argv)` 入口保存的 `__jn_saved_argc`（若未初始化则读 CRT `__argc`） | 返回 `__jn_saved_argc` |
| **09** | `pub fn pal_env_argv_at(idx: i64) -> str`<br>`effects [Env]`<br>`requires idx >= 0` | 若 `idx < __jn_saved_argc` 返回 `jn_mk_str(__jn_saved_argv[idx])`，否则返回 `jn_mk_str("")` | 同左 |
| **10** | `pub fn pal_env_get(key: str, raw_ptr: i64, max_cap: i64) -> i64`<br>`effects [Env, Mutate]`<br>`requires key.len() > 0 && max_cap >= 0` | `getenv(c_key)`：若为 `NULL` 返回 `-1` (`PAL_ERR_NOT_FOUND`)；若 `raw_ptr != 0` 则将前 `min(len, max_cap)` 字节写入 `((int64_t*)raw_ptr)[i]`，返回真实字节长度 `len` | 同左（标准 C `getenv` 跨平台一致） |
| **11** | `pub fn pal_env_set(key: str, val_str: str) -> i64`<br>`effects [Env, Mutate]`<br>`requires key.len() > 0` | `_putenv_s(c_key, c_val) == 0 ? 0 : PAL_ERR_INVALID_INPUT` | `setenv(c_key, c_val, 1) == 0 ? 0 : PAL_ERR_INVALID_INPUT` |
| **12** | `pub fn pal_env_unset(key: str) -> i64`<br>`effects [Env, Mutate]`<br>`requires key.len() > 0` | `_putenv_s(c_key, "") == 0 ? 0 : PAL_ERR_INVALID_INPUT` | `unsetenv(c_key) == 0 ? 0 : PAL_ERR_INVALID_INPUT` |

---

### 3.4 子域四：子进程与生命周期原语（`PAL-Process`，6 个原语）

支撑模块：[`library/std/process/command.jni`](../../../library/std/process/command.jni)、[`library/std/process/exit.jni`](../../../library/std/process/exit.jni)

| 序号 | `std::rt::pal` 形式化签名与契约 | Windows (`_WIN32`) 实现 | POSIX (`Linux / macOS`) 实现 |
| :---: | :--- | :--- | :--- |
| **13** | `pub fn pal_proc_self_pid() -> i64`<br>`effects [Process]`<br>`ensures result > 0` | `(int64_t)_getpid()` / `(int64_t)GetCurrentProcessId()` | `(int64_t)getpid()` |
| **14** | `pub fn pal_proc_run_capture(cmd_line: str, out_raw_ptr: i64, max_cap: i64) -> (i64, i64)`<br>`effects [Process, IO, Mutate]`<br>`requires cmd_line.len() > 0 && max_cap >= 0` | `_popen(c_cmd, "rb")` 读取子进程标准输出字节填入 `out_raw_ptr`（最多 `max_cap`），调 `_pclose(fp)`，返回元组 `(exit_code, bytes_captured)` | `popen(c_cmd, "r")` 读取输出字节 + `pclose(fp)` (`WEXITSTATUS`)，返回 `(exit_code, bytes_captured)` |
| **15** | `pub fn pal_proc_spawn(cmd_line: str, cwd: str) -> i64`<br>`effects [Process, IO]`<br>`requires cmd_line.len() > 0` | `CreateProcessA` 启动异步子进程，登记到运行时 64 槽位进程表 `__jn_proc_table`，返回正整数句柄槽位 `proc_h >= 1`（失败返回负 `PalErrno`） | `fork()` + `chdir(cwd)` + `execl("/bin/sh", "sh", "-c", cmd, NULL)`，登记 `pid` 并返回 `proc_h >= 1` |
| **16** | `pub fn pal_proc_wait(proc_h: i64, timeout_ms: i64) -> i64`<br>`effects [Process, IO]`<br>`requires proc_h >= 1` | `WaitForSingleObject(hProc, timeout_ms < 0 ? INFINITE : (DWORD)timeout_ms)`；若超时返回 `PAL_ERR_TIMED_OUT (-3)`；若已退出则调 `GetExitCodeProcess` 关闭句柄并返回退出码 `>= 0` | `waitpid(pid, &status, timeout_ms == 0 ? WNOHANG : 0)`（带 `nanosleep` 超时轮询），返回退出码或 `PAL_ERR_TIMED_OUT` |
| **17** | `pub fn pal_proc_kill(proc_h: i64, sig: i64) -> i64`<br>`effects [Process]`<br>`requires proc_h >= 1` | `TerminateProcess(hProc, (UINT)sig)` | `kill(pid, (int)sig)` |
| **18** | `pub fn pal_proc_exit(code: i64) -> never`<br>`effects [Process]` | 若处于沙盒测试捕获模式则记录 `__jn_last_exit_code = code` 并返回；真实生产模式调用 `exit((int)code)` | 同左（真实模式调用 `_exit((int)code)`） |

---

### 3.5 子域五：文件系统与目录原语（`PAL-FS`，13 个原语）

支撑模块：[`library/std/fs/file.jni`](../../../library/std/fs/file.jni)、[`library/std/fs/dir.jni`](../../../library/std/fs/dir.jni)、[`library/std/fs/meta.jni`](../../../library/std/fs/meta.jni)

| 序号 | `std::rt::pal` 形式化签名与契约 | Windows (`_WIN32`) 实现 | POSIX (`Linux / macOS`) 实现 |
| :---: | :--- | :--- | :--- |
| **19** | `pub fn pal_fs_open(path: str, mode_flags: i64) -> i64`<br>`effects [FileSystem]`<br>`requires path.len() > 0` | 将 `mode_flags` 转为 `_O_BINARY \| _O_RDONLY/_O_WRONLY/_O_RDWR \| _O_CREAT \| _O_TRUNC \| _O_APPEND \| _O_EXCL`，调用 `_open(c_path, oflags, _S_IREAD \| _S_IWRITE)`，返回 `fd >= 0` 或负 `PalErrno` | `open(c_path, oflags, 0644)`，返回 `fd >= 0` 或负 `PalErrno` |
| **20** | `pub fn pal_fs_read(fd: i64, raw_ptr: i64, count: i64) -> i64`<br>`effects [FileSystem, Mutate]`<br>`requires fd >= 0 && raw_ptr != 0 && count >= 0` | 调用 `_read((int)fd, tmp_u8, (unsigned)count)`，将读出的每个字节展开写入 `((int64_t*)raw_ptr)[0..n-1]`，返回实际读取字节数 `n >= 0` 或负 `PalErrno` | `read((int)fd, tmp_u8, (size_t)count)` 并展开至 `raw_ptr`，返回 `n >= 0` 或负 `PalErrno` |
| **21** | `pub fn pal_fs_write(fd: i64, raw_ptr: i64, count: i64) -> i64`<br>`effects [FileSystem]`<br>`requires fd >= 0 && raw_ptr != 0 && count >= 0` | 将 `((int64_t*)raw_ptr)[0..count-1]` 低 8 位打包为连续 `uint8_t` 后调用 `_write((int)fd, buf, (unsigned)count)`，返回写入字节数或负 `PalErrno` | 打包后调用 `write((int)fd, buf, (size_t)count)` |
| **22** | `pub fn pal_fs_seek(fd: i64, offset: i64, whence: i64) -> i64`<br>`effects [FileSystem]`<br>`requires fd >= 0 && whence >= 0 && whence <= 2` | `_lseeki64((int)fd, offset, (int)whence)`，返回新文件偏移 `>= 0` 或负 `PalErrno` | `lseek((int)fd, (off_t)offset, (int)whence)` |
| **23** | `pub fn pal_fs_flush(fd: i64) -> i64`<br>`effects [FileSystem]`<br>`requires fd >= 0` | `_commit((int)fd)`（落盘同步），返回 `0` 或负 `PalErrno` | `fsync((int)fd)` |
| **24** | `pub fn pal_fs_set_len(fd: i64, new_len: i64) -> i64`<br>`effects [FileSystem]`<br>`requires fd >= 0 && new_len >= 0` | `_chsize_s((int)fd, new_len)`，返回 `0` 或负 `PalErrno` | `ftruncate((int)fd, (off_t)new_len)` |
| **25** | `pub fn pal_fs_close(fd: i64) -> i64`<br>`effects [FileSystem]`<br>`requires fd >= 0` | `_close((int)fd)`，返回 `0` 或负 `PalErrno` | `close((int)fd)` |
| **26** | `pub fn pal_fs_unlink(path: str) -> i64`<br>`effects [FileSystem]`<br>`requires path.len() > 0` | `_unlink(c_path)`，返回 `0` 或负 `PalErrno` | `unlink(c_path)` |
| **27** | `pub fn pal_fs_rename(from_path: str, to_path: str) -> i64`<br>`effects [FileSystem]`<br>`requires from_path.len() > 0 && to_path.len() > 0` | `MoveFileExA(c_from, c_to, MOVEFILE_REPLACE_EXISTING)`，返回 `0` 或负 `PalErrno` | `rename(c_from, c_to)` |
| **28** | `pub fn pal_fs_mkdir(path: str) -> i64`<br>`effects [FileSystem]`<br>`requires path.len() > 0` | `_mkdir(c_path)`，返回 `0` 或负 `PalErrno` | `mkdir(c_path, 0755)` |
| **29** | `pub fn pal_fs_rmdir(path: str) -> i64`<br>`effects [FileSystem]`<br>`requires path.len() > 0` | `_rmdir(c_path)`，返回 `0` 或负 `PalErrno` | `rmdir(c_path)` |
| **30** | `pub fn pal_fs_stat(path: str, follow_links: bool, out_meta_ptr: i64) -> i64`<br>`effects [FileSystem, Mutate]`<br>`requires path.len() > 0 && out_meta_ptr != 0` | `_stat64(c_path, &st)` + `GetFileAttributesA`，向 `((int64_t*)out_meta_ptr)[0..6]` 依次写入：`[0]=size`, `[1]=mtime_sec`, `[2]=atime_sec`, `[3]=mode_bits`, `[4]=is_file`, `[5]=is_dir`, `[6]=is_symlink`，返回 `0` 或负 `PalErrno` | `stat`（或 `lstat` 当 `!follow_links`）填充 `out_meta_ptr[0..6]`，返回 `0` 或负 `PalErrno` |
| **31** | `pub fn pal_fs_chmod(path: str, mode: i64) -> i64` & `pal_fs_listdir(path: str, out_raw_ptr: i64, max_entries: i64) -> i64`<br>`effects [FileSystem, Mutate]` | `_chmod(c_path, mode)`；`FindFirstFileA` / `FindNextFileA` 跳过 `.` 与 `..`，返回目录内真实条目数并将 `[is_dir, name_len]` 写入 `out_raw_ptr` | `chmod(c_path, mode)`；`opendir` / `readdir` / `closedir` |

---

### 3.6 子域六：网络套接字原语（`PAL-Net`，10 个原语）

支撑模块：[`library/std/net/tcp.jni`](../../../library/std/net/tcp.jni)、[`library/std/net/udp.jni`](../../../library/std/net/udp.jni)

| 序号 | `std::rt::pal` 形式化签名与契约 | Windows (`_WIN32` Winsock2) 实现 | POSIX (`Linux / macOS` BSD Sockets) 实现 |
| :---: | :--- | :--- | :--- |
| **32** | `pub fn pal_net_socket(domain: i64, sock_type: i64) -> i64`<br>`effects [Net]`<br>`requires (domain == 4 || domain == 6) && (sock_type == 1 || sock_type == 2)` | 首次调用自动执行 `WSAStartup(MAKEWORD(2,2), &wsa)`；调用 `socket(domain == 6 ? AF_INET6 : AF_INET, sock_type == 2 ? SOCK_DGRAM : SOCK_STREAM, 0)`，返回套接字句柄 `>= 0` 或负 `PalErrno` | `socket(domain == 6 ? AF_INET6 : AF_INET, sock_type == 2 ? SOCK_DGRAM : SOCK_STREAM, 0)` |
| **33** | `pub fn pal_net_bind_v4(sock: i64, ip_u32: i64, port: i64, reuse: bool) -> i64`<br>`effects [Net]`<br>`requires sock >= 0 && port >= 0 && port <= 65535` | 若 `reuse` 则 `setsockopt(SO_REUSEADDR)`；调用 `bind` 绑定 `htonl((uint32_t)ip_u32)` 与 `htons((uint16_t)port)`；若 `port == 0`（系统自动分配临时端口），随后调用 `getsockname` 并返回**实际绑定的端口号 `> 0`**（失败返回负 `PalErrno`） | `setsockopt(SO_REUSEADDR)` + `bind` + `getsockname` 返回实际绑定的端口号 `> 0` |
| **34** | `pub fn pal_net_listen(sock: i64, backlog: i64) -> i64`<br>`effects [Net]`<br>`requires sock >= 0 && backlog > 0` | `listen((SOCKET)sock, (int)backlog)`，返回 `0` 或负 `PalErrno` | `listen((int)sock, (int)backlog)` |
| **35** | `pub fn pal_net_accept_v4(sock: i64, out_peer_ptr: i64) -> i64`<br>`effects [Net, Mutate]`<br>`requires sock >= 0 && out_peer_ptr != 0` | `accept((SOCKET)sock, &sin, &len)`，将对端 `ntohl(sin.sin_addr)` 与 `ntohs(sin.sin_port)` 写入 `((int64_t*)out_peer_ptr)[0..1]`，返回新客户端 `client_sock >= 0` 或负 `PalErrno` | `accept((int)sock, &sin, &len)` 并写入 `out_peer_ptr[0..1]` |
| **36** | `pub fn pal_net_connect_v4(sock: i64, ip_u32: i64, port: i64, timeout_ms: i64) -> i64`<br>`effects [Net]`<br>`requires sock >= 0 && port > 0 && port <= 65535` | `connect((SOCKET)sock, &sin, sizeof(sin))`（当 `timeout_ms > 0` 时通过非阻塞模式 + `select` 实施超时控制），返回 `0` 或负 `PalErrno` | `connect`（带 `poll`/`select` 超时控制） |
| **37** | `pub fn pal_net_send(sock: i64, raw_ptr: i64, count: i64, flags: i64) -> i64`<br>`effects [Net]`<br>`requires sock >= 0 && raw_ptr != 0 && count >= 0` | 将 `raw_ptr` 中的字节通过 `send((SOCKET)sock, buf, (int)count, 0)` 发送，返回已发送字节数 `>= 0` 或负 `PalErrno` | `send((int)sock, buf, (size_t)count, MSG_NOSIGNAL)` |
| **38** | `pub fn pal_net_recv(sock: i64, raw_ptr: i64, max_count: i64, peek: bool) -> i64`<br>`effects [Net, Mutate]`<br>`requires sock >= 0 && raw_ptr != 0 && max_count >= 0` | `recv((SOCKET)sock, buf, (int)max_count, peek ? MSG_PEEK : 0)`，将收到的字节展开写入 `raw_ptr`，返回字节数 `>= 0` 或负 `PalErrno` | `recv((int)sock, buf, (size_t)max_count, peek ? MSG_PEEK : 0)` |
| **39** | `pub fn pal_net_sendto_v4(sock: i64, raw_ptr: i64, count: i64, ip_u32: i64, port: i64) -> i64`<br>`effects [Net]`<br>`requires sock >= 0 && raw_ptr != 0 && count >= 0` | `sendto((SOCKET)sock, buf, (int)count, 0, &sin, sizeof(sin))`，返回发送字节数或负 `PalErrno` | `sendto` |
| **40** | `pub fn pal_net_recvfrom_v4(sock: i64, raw_ptr: i64, max_count: i64, peek: bool, out_addr_ptr: i64) -> i64`<br>`effects [Net, Mutate]`<br>`requires sock >= 0 && raw_ptr != 0 && out_addr_ptr != 0` | `recvfrom` 接收 UDP 数据报写入 `raw_ptr`，并将发送方 `(ip_u32, port)` 写入 `((int64_t*)out_addr_ptr)[0..1]`，返回接收字节数或负 `PalErrno` | `recvfrom` |
| **41** | `pub fn pal_net_ctl(sock: i64, ctl_op: i64, arg: i64) -> i64`<br>`effects [Net]`<br>`requires sock >= 0` | 统一套接字控制与关闭：<br>• `ctl_op == 0`: `closesocket(sock)`<br>• `ctl_op == 1`: `shutdown(sock, SD_SEND)`<br>• `ctl_op == 2`: `ioctlsocket(sock, FIONBIO, &arg)`（非阻塞）<br>• `ctl_op == 3`: `setsockopt(TCP_NODELAY)`<br>• `ctl_op == 4`: `setsockopt(SO_RCVTIMEO, arg_ms)`<br>• `ctl_op == 5`: `setsockopt(SO_SNDTIMEO, arg_ms)`<br>• `ctl_op == 6`: `setsockopt(SO_BROADCAST)`<br>• `ctl_op == 7`: `setsockopt(IP_TTL, arg)` | 对应 POSIX `close`、`shutdown(SHUT_WR)`、`fcntl(O_NONBLOCK)`、`setsockopt(TCP_NODELAY / SO_RCVTIMEO / SO_SNDTIMEO / SO_BROADCAST / IP_TTL)` |

---

### 3.7 子域七：硬件原子指令与 OS 线程同步原语（`PAL-Sync & Thread`，7 个原语）

支撑模块：[`library/std/thread/atomic.jni`](../../../library/std/thread/atomic.jni)、[`library/std/thread/os_thread.jni`](../../../library/std/thread/os_thread.jni)、[`library/std/thread/sync.jni`](../../../library/std/thread/sync.jni)、[`library/std/thread/os_sync.jni`](../../../library/std/thread/os_sync.jni)

| 序号 | `std::rt::pal` 形式化签名与契约 | Windows (`_WIN32` + Clang/GCC) 实现 | POSIX (`Linux / macOS` + Clang/GCC) 实现 |
| :---: | :--- | :--- | :--- |
| **42** | `pub fn pal_atomic_load_i64(raw_ptr: i64, idx: i64, order: i64) -> i64`<br>`effects [Sync]`<br>`requires raw_ptr != 0 && idx >= 0` | Clang/GCC 硬件内建指令 `__atomic_load_n(&((int64_t*)raw_ptr)[idx], jn_pal_memorder(order))` | 同左（直接编译为 x86-64 `MOV` / ARM64 `LDAR` 硬件指令） |
| **43** | `pub fn pal_atomic_store_i64(raw_ptr: i64, idx: i64, val: i64, order: i64) -> void`<br>`effects [Sync, Mutate]`<br>`requires raw_ptr != 0 && idx >= 0` | `__atomic_store_n(&((int64_t*)raw_ptr)[idx], val, jn_pal_memorder(order))` | 同左（直接编译为 `XCHG` / `STLR` 硬件指令） |
| **44** | `pub fn pal_atomic_rmw_i64(raw_ptr: i64, idx: i64, op: i64, arg: i64, order: i64) -> i64`<br>`effects [Sync, Mutate]`<br>`requires raw_ptr != 0 && idx >= 0` | • `op == 0`: `__atomic_fetch_add`<br>• `op == 1`: `__atomic_fetch_sub`<br>• `op == 2`: `__atomic_exchange_n` | 同左（直接编译为 `LOCK XADD` / `XCHG` 硬件原子指令） |
| **45** | `pub fn pal_atomic_cas_i64(raw_ptr: i64, idx: i64, expected: i64, desired: i64, order: i64) -> (bool, i64)`<br>`effects [Sync, Mutate]`<br>`requires raw_ptr != 0 && idx >= 0` | `int64_t exp = expected; bool ok = __atomic_compare_exchange_n(&p[idx], &exp, desired, false, ord, __ATOMIC_RELAXED); return { ok, exp };` | 同左（直接编译为 `LOCK CMPXCHG` 硬件指令，并返回 `(是否成功, 实际旧值)` 二元元组） |
| **46** | `pub fn pal_atomic_fence(order: i64) -> void`<br>`effects [Sync]` | 若 `order == -1` 执行 CPU 自旋退避 `_mm_pause()` / `__builtin_ia32_pause()`（对应 `spin_loop_hint`）；否则执行 `__atomic_thread_fence(jn_pal_memorder(order))` | 同左 |
| **47** | `pub fn pal_thread_ctl(op: i64, arg: i64) -> i64`<br>`effects [Sync]` | • `op == 0`: `(int64_t)GetCurrentThreadId()`（真实内核线程 ID）<br>• `op == 1`: `GetActiveProcessorCount(ALL_PROCESSOR_GROUPS)`（真实 CPU 核心并发度）<br>• `op == 2`: `SwitchToThread()`（让出时间片）<br>• `op == 3`: `SetThreadAffinityMask(GetCurrentThread(), 1ULL << arg)`（真实核亲和度绑定） | • `op == 0`: `(int64_t)(uintptr_t)pthread_self()`<br>• `op == 1`: `sysconf(_SC_NPROCESSORS_ONLN)`<br>• `op == 2`: `sched_yield()`<br>• `op == 3`: `sched_setaffinity` |
| **48** | `pub fn pal_sync_futex(raw_ptr: i64, op: i64, val: i64, timeout_ms: i64) -> i64`<br>`effects [Sync]`<br>`requires raw_ptr != 0` | 基于 Windows 8+ 原生内核等待队列 API (`synchronization.lib`)：<br>• `op == 0 (WAIT)`: `WaitOnAddress((volatile void*)raw_ptr, &val, sizeof(int64_t), timeout_ms < 0 ? INFINITE : (DWORD)timeout_ms)`<br>• `op == 1 (WAKE_ONE)`: `WakeByAddressSingle((void*)raw_ptr)`<br>• `op == 2 (WAKE_ALL)`: `WakeByAddressAll((void*)raw_ptr)` | • Linux: `syscall(SYS_futex, raw_ptr, FUTEX_WAIT_PRIVATE / FUTEX_WAKE_PRIVATE, ...)`<br>• macOS: `__ulock_wait` / `__ulock_wake` |

---

## 4. 物理真值测试准则 (`Physical Ground-Truth Testing Mandate`)

接入 `Jenny-PAL` 后，所有 Layer 3 & Layer 4 标准库模块的 `jenny_test` 严禁再仅断言结构体计数器，必须通过**真实操作系统环回验证（Loopback Physical Verification）**：

1. **`std::fs::{file, dir, meta}`**：
   * 在 `.spun/test_fs/` 沙盒目录下调用 `Dir.create` 真正创建物理目录；
   * 调用 `File.create` 创建物理文件，`File.write` 写入真实 `RawBuf` 字节序列，`File.close` 关闭句柄；
   * 调用 `Metadata.of` 验证磁盘文件物理字节大小 `meta.len()` 与 `meta.is_file()`；
   * 重新调用 `File.open_read` 打开该物理文件，`File.read` 将磁盘字节读入新分配的 `RawBuf`，逐字节比对内容 100% 一致，最后调用 `File.unlink` / `Dir.remove` 清理物理文件。
2. **`std::net::{tcp, udp}`**：
   * 在本地回环地址 `127.0.0.1` 上调用 `UdpSocket.bind(SocketAddr.new(IpAddr.v4(127,0,0,1), 0))` 绑定系统动态分配的真实空闲端口；
   * 第二个 `UdpSocket` 调用 `send_to` 向该真实端口发送物理 UDP 数据报，第一个 `UdpSocket` 调用 `recv_from` 从内核协议栈真实接收字节并校验载荷与发送方端口。
3. **`std::time::{instant, clock}`**：
   * 调用 `val t0 = Instant.now()!`，执行 `Instant.sleep_for(Duration.from_millis(5))!`，再调用 `val t1 = Instant.now()!`，验证硬件单调时钟差值 `t1.duration_since(t0)!.as_millis() >= 4`；
   * 调用 `SystemTime.now()!` 验证真实 Unix 纪元秒数 `secs_since_epoch() > 1700000000`。
4. **`std::env` & `std::process`**：
   * 调用 `EnvVars.set("JENNY_PAL_TEST_KEY", "pal_ok")!`，再通过 `EnvVars.get("JENNY_PAL_TEST_KEY")!` 从操作系统进程环境块中真实读回 `"pal_ok"`；
   * 调用 `Process.id()` 验证真实 OS `PID > 0`。
5. **`std::thread`**：
   * `AtomicI64` 通过分配 1 槽位 `RawBuf` 或内联字调用 `pal_atomic_*` 执行真实的硬件 `LOCK CMPXCHG` / `LOCK XADD` 指令；
   * `available_parallelism()` 与 `current_os_thread_id()` 返回宿主 CPU 真实逻辑核心数与真实内核线程 ID。
