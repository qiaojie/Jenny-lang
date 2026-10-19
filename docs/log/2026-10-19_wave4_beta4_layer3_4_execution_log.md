# 2026-10-19 Wave 4 (`v0.2-beta4` / `v0.3`) 执行日志：Layer 3 宿主 OS 五大子域与并发双域 Stage 1+2 全量演进

> **关联计划**：[`../plan/spec_compiler_std_coevolution_plan.md`](../plan/spec_compiler_std_coevolution_plan.md)  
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
