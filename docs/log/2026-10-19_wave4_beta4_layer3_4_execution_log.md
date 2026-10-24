# 2026-10-19 Wave 4 (`v0.2-beta4` / `v0.3`) 执行日志：Layer 3 宿主 OS 五大子域与并发双域 Stage 1+2 全量演进

> **关联计划**：[`../plan/archive/spec_compiler_std_coevolution_plan.md`](../plan/archive/spec_compiler_std_coevolution_plan.md)
> **目标里程碑**：`v0.2-beta4` / `v0.3`（Wave 4 Step 4.1 ~ Step 4.3：完成全部 21 个子域、64 个模块的 Stage 1 + Stage 2 共 `930 / 1,176` APIs）

---

## 1. Step 4.1：`std::time`（3 模块）+ `std::env`（2 模块）+ `std::process`（2 模块）Stage 1 & Stage 2（7 新模块，87 APIs）

1. **编译器与运行时支持增强**：
   * 在 `compiler/jenny-flow/jenny_rt.h` 中新增 `JnSlice_str`（`[]str` 字符串切片）与 `JnFn_void_to_i64`（零参闭包 `fn() -> i64`）；
   * 在 `compiler/src/flow/codegen_expr.ts`、`compiler/src/flow/codegen_c99.ts` 与 `compiler/src/flow/codegen_harness.ts` 中支持 `never` 终结返回类型、`fn() -> i64` 零参闭包定义与调用、`[]str` 切片字面量初始化；
   * 在 `library/std/Tapestry.toml` 与 `library/std/pkg.jni` 中注册 `std::time::{duration, instant, clock}`、`std::env::{args, vars}`、`std::process::{command, exit}`，并通过模块级 `allow_effects` 精确授予 `IO`、`Env`、`Process|IO` 能力沙箱。
2. **七大新模块 Stage 1 + Stage 2 全量实现与契约验证（87 APIs）**：
   * `std::time::{duration, instant, clock}`（3 模块，22 Stage 1 + 13 Stage 2 = 35 APIs $\rightarrow$ `35 / 45`，`77.8%`）：纯值 `Duration`（算术、微秒/毫秒互转、三向比较）、单调时钟 `Instant`（`effects [IO]`）与墙上时钟 `SystemTime`（`effects [IO]`）；
   * `std::env::{args, vars}`（2 模块，15 Stage 1 + 9 Stage 2 = 24 APIs $\rightarrow$ `24 / 30`，`80.0%`）：命令行参数快照 `Args`（含 `--flag=val` 与 `--flag val` 解析、位置参数提取）与进程环境变量 `EnvVars` / `EnvPair`（`effects [Env]`）；
   * `std::process::{command, exit}`（2 模块，17 Stage 1 + 11 Stage 2 = 28 APIs $\rightarrow$ `28 / 37`，`75.7%`）：防注入子进程构建器 `Command`、生命周期受控句柄 `Child`（`own self` 等待回收）、管道配置与读写（`effects [Process, IO]`）以及退出码 `ExitCode` / `Process.at_exit` 清理钩子。
3. **Step 4.1 量化验收结果**：
   * 7 个新模块全部通过 `node compiler/src/jenny.ts --run` 原生 C99 编译与正反双向 `jenny_test` 契约验证；
   * `spindle std-check`：全库达 **`746 / 1,176` APIs（`63.44%`）**，其中 Stage 1 `463 / 576`（`80.38%`）、Stage 2 `283 / 354`（`79.94%`）；
   * `spindle audit`：50 个已建模块 `sandbox_verified: true`（`0` 违规），形式化契约达 **`978` 条**，`.jn` 相对 Rust 基线 **`TCR = 0.7191x`**。

---

## 2. Step 4.2：`std::fs`（3 模块）+ `std::net`（3 模块）Stage 1 & Stage 2（6 新模块，89 APIs $\rightarrow$ `835 / 1,176`）

1. **编译器与代码生成增强**：
   * 在 `compiler/src/flow/codegen_c99.ts` 与 `compiler/src/flow/codegen_harness.ts` 中支持任意结构体切片 `[]T`（如 `[]DirEntry` $\rightarrow$ `JnSlice_DirEntry`）的自动类型生成与字面量初始化；
   * 在 `compiler/src/flow/codegen_c99.ts` 与 `compiler/src/flow/codegen_expr.ts` 中完善可空结构体参数（如 `timeout: Duration?` $\rightarrow$ `JnOpt_Duration`）的入口不变式检查与 `some(v)` / `none` 调用降级。
2. **六大新模块 Stage 1 + Stage 2 全量实现与契约验证（89 APIs）**：
   * `std::fs::{file, dir, meta}`（3 模块，26 Stage 1 + 16 Stage 2 = 42 APIs $\rightarrow$ `42 / 54`，`77.8%`）：受控文件句柄 `File`（`own self` 关闭、首尾/当前游标 `seek`、全量读写、落盘同步，`effects [FileSystem]`）、目录操作与遍历 `Dir` / `DirEntry`（含 `list` 返回 `[]DirEntry`）、文件元数据与权限查询 `Metadata`（与 `std::time::clock::SystemTime` 集成）；
   * `std::net::{addr, tcp, udp}`（3 模块，28 Stage 1 + 19 Stage 2 = 47 APIs $\rightarrow$ `47 / 62`，`75.8%`）：纯函数 IPv4/IPv6 地址解析与分类 `IpAddr` / `SocketAddr`（零堆分配 SSO 格式化）、面向连接流 `TcpListener` / `TcpStream`（超时控制、`read_exact`、`write_all`、`set_nodelay`，`effects [Net]`）以及数据报套接字 `UdpSocket`（广播、组播加入/退出、`peek_from`，`effects [Net]`）。
3. **Step 4.2 量化验收结果**：
   * 6 个新模块全部通过 `node compiler/src/jenny.ts --run` 原生 C99 编译与正反双向 `jenny_test` 契约验证；
   * `spindle std-check`：全库达 **`835 / 1,176` APIs（`71.00%`）**，其中 Stage 1 `517 / 576`（`89.76%`）、Stage 2 `318 / 354`（`89.83%`）；
   * `spindle audit`：56 个已建模块 `sandbox_verified: true`（`0` 违规），形式化契约总数突破千条大关达 **`1,177` 条**，`.jn` 相对 Rust 基线 **`TCR = 0.7203x`**。

---

## 3. Step 4.3 & `v0.2-beta4` (`v0.3`) Gate：`std::thread`（4 模块）+ `std::fiber`（4 模块）Stage 1 & Stage 2（8 新模块，95 APIs $\rightarrow$ `930 / 1,176`，全库 64 模块 Stage 1 & Stage 2 100% 满配！）

1. **编译器静态防死锁公理落地**：
   * 在 `compiler/src/flow/checker.ts` (`validateStage2MemoryAndEffects`) 中新增三大并发死锁静态检查器：
     * `E0705_LOCK_ACROSS_AWAIT`：禁止持同步锁（`lock_checked` / `read_lock` / `write_lock`）跨越 `.await` / `await_result` 挂起点；
     * `E0706_TLS_BORROW_ACROSS_AWAIT`：禁止持 `ThreadLocal` 借用跨越 `.await` 挂起点（防止纤程恢复在其它 OS 线程导致悬垂或竞争）；
     * `E0707_REENTRANT_LOCK_ACQUIRE`：禁止同一作用域内对同一互斥锁在未解锁前重复加锁。
2. **八大并发模块 Stage 1 + Stage 2 全量实现与契约验证（95 APIs）**：
   * `std::thread::{atomic, os_thread, sync, os_sync}`（4 模块，28 Stage 1 + 16 Stage 2 = 44 APIs $\rightarrow$ `44 / 56`，`78.6%`）：
     * `atomic`（11 APIs）：`AtomicI64`、`AtomicBool`、`MemoryOrder`、`spin_loop_hint`；
     * `os_thread`（10 APIs）：`ThreadBuilder`（核亲和度绑定 `pin_to_core`）、`ScopedThreadScope`、`ThreadLocalSlot`、`available_parallelism`；
     * `sync`（14 APIs）：带层级契约与自重入检测的 `OsMutex`、地址全序双锁 `lock_pair_ordered`、等待图环路检测 `WaitForGraph.detect_cycle`、单调时钟 `FutexWord`、`OsRwLock`、`OsOnceCell`；
     * `os_sync`（9 APIs）：内核事件 `OsEvent`、防进程崩溃死锁 `RobustNamedMutex`（`SyncError.OwnerAbandoned` 恢复协议）、`OsSemaphore`；
   * `std::fiber::{task, channel, sync, parallel}`（4 模块，31 Stage 1 + 20 Stage 2 = 51 APIs $\rightarrow$ `51 / 64`，`79.7%`）：
     * `task`（21 APIs）：四大调度上下文 `SyncContext`（`StrandSerial`、`DeterministicSim`、`ThreadPinned`、`WorkStealing`）、三态单调完成槽 `CompletionCell`（含幂等 `try_complete_ok` 与 RAII `abandon`）、结构化并发保育院 `FiberScope`（守恒律 `total_spawned == active_count + completed_count + failed_count + cancelled_count`）与 `CancelToken`；
     * `channel`（11 APIs）：有界背压通道 `BoundedChannel` 与单次触发通道 `OneshotChannel`；
     * `sync`（11 APIs）：纤程感知 `AsyncMutex`、`AsyncSemaphore` 与 `WaitGroup`；
     * `parallel`（8 APIs）：结构化分治并行 `par_chunk_bounds`、`par_reduce_sum/min/max`、`par_count_ge`、不交叠子切片原地映射 `par_map_scale_inplace`、`par_all_ge`、`par_any_ge`。
3. **Wave 4 (`v0.2-beta4` / `v0.3`) 终局门禁量化验收**：
   * `spindle std-check`：**全库 21 大子域、64 个模块 100% 建成**，**Stage 1 `576 / 576` (`100.00%`)**、**Stage 2 `354 / 354` (`100.00%`)**，总计 **`930 / 1,176` APIs (`79.08%`)**；
   * `spindle audit`：64 个模块 `sandbox_verified: true`（`0` 违规），形式化契约总数达 **`1,332` 条**，`.jn` 相对 Rust 基线 **`TCR = 0.7153x`**（节省 **28.47%** 实现代码 Tokens）；
   * 全仓 **89/89 模块**（25 基准 + 64 `std` 模块）100% 通过编译与测试，并以 **零内存泄漏（`active_boxes_leaked = 0`）** 100% 通过 **`46,059` 次 `--fuzz v2`** 契约压测。

