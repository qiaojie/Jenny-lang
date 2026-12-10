# Jenny Wasm 托管运行时（`jenny-rt`）架构设计草案

> **状态**：📋 **`v0.1` 架构草案（2026-12-09），待评审与用户论证**——按 [`AGENTS.md`](../../../AGENTS.md) §3 铁律第 3 条，拍板前不修改现行语言规范、编译器行为与主线排期，本文作为远期技术架构论证与后续立项依据。
> **关联规范与设计**：[`R04`（错误、故障分级与 Effect 体系）](../specs/reference/04_errors_and_effects.md)、[`R06`（内存模型与公理）](../specs/reference/06_memory_model_and_axioms.md)、[`R10`–`R13`（同步存储域与 GC）](../specs/README.md)、[`C01`（并发与纤程候选卷）](../specs/candidate/01_concurrency_and_fiber.md)、[`P-01`（32/64 位物理 ABI）](../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)、[`P-12`（`libjenny_rt` 分层架构）](../archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md)、[`RT-Vol.2`](../specs/runtime/02_error_fault_and_telemetry_rt.md)、[`RT-Vol.5`](../specs/runtime/05_fiber_scheduler_and_teardown_rt.md)、[`RT-Vol.7`](../specs/runtime/07_ffi_firewall_and_os_pal_rt.md)
> **同级工具链设计**：[`compiler_query_and_audit_design.md`](./compiler_query_and_audit_design.md)、[`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md)、[`agent_orchestrator_design.md`](./agent_orchestrator_design.md)
> **前置实测基线**：2026-12-09 本机 `wasi-sdk-34.0`（Clang 23.1.0-rc3）+ Node v24.15.0（`node:wasi`）实测全套 `runtime/c99/` 单测通过（见 §2）。

---

## 1. 愿景、核心定位与双模式互补边界

### 1.1 为什么打造 Jenny 专属的 Wasm 运行时？

Node.js / Deno / Bun / Cloudflare Workers 证明了“**统一托管运行时 + 异步事件循环 + 开箱即用标准能力**”对开发者与服务端生态的巨大吸引力。Jenny 如果只提供原生二进制编译，虽然适合系统级程序，但在以下高频场景中仍存在天然摩擦：

1. **跨平台交付与零配置运行**：每次运行脚本、CLI、微服务或插件都要针对 Windows / Linux / macOS 分别编译原生二进制并处理动态库差异；
2. **AI 编码时代的安全执行沙箱**：当 AI Agent 编写业务脚本、工具插件或自动化任务时，直接执行原生二进制具有极高宿主机破坏风险，而仅靠容器/VM 启动重、粒度粗；
3. **热重载与多租户隔离**：原生动态库（`dylib`）热替换在内存状态、符号卸载与崩溃隔离上工程代价极高，而 Wasm 实例（Isolate）天然按实例隔离内存、支持毫秒级冷启动与无残留卸载。

**核心定位**：Jenny Wasm 运行时（暂称 **`jenny-rt`**，也可作为 `jenny run --runtime=wasm` 内置模式）不是“另一个 JS 运行时”，而是：

> **将 Jenny 编译期静态推导的 Effect 能力体系、确定性内存安全模型与无栈 `Fiber` 异步模型，直接映射到 WebAssembly 能力沙箱与事件循环的托管执行平台。**

一句话概括其差异化优势：**“自带编译期静态 Effect 推导与确定性资源回收的 Deno / Cloudflare Workers”**。

### 1.2 原生后端 vs Wasm 运行时：双轨互补，互不替代

本设计明确坚持**双目标模式共存**，不削弱 `M0.2.3` C99 原生后端及后续系统级能力：

| 维度 | Jenny Wasm 运行时（`jenny-rt`） | 原生二进制后端（C99 / LLVM） |
| :--- | :--- | :--- |
| **核心主场** | 服务端应用、CLI/脚本、AI Agent 工具沙箱、插件系统、Edge/Serverless、Web 同构 | 系统程序、底层库、高吞吐 C/C++ FFI、大内存计算（>4 GiB）、多核 CPU 密集型任务 |
| **安全隔离边界** | **物理级能力沙箱（deny-by-default）**：编译期 Effect 直接约束运行期宿主导入与细粒度策略 | 进程级 OS 隔离 + 编译期/运行期内存安全检查 |
| **并发模型** | 单线程事件循环（`LocalExecutor`）+ 多实例隔离（Isolate / Actor 消息传递） | 完整 OS 多线程（`SyncContext` + `WorkPool` 工作窃取） |
| **C FFI（`P-02`）** | 禁直接加载任意本地 C 库；仅通过宿主显式注册的 Host ABI / WASI 接口交互 | 零成本直接互操作 `@extern("C")` 与 `raw T` |
| **分发与热替换** | 单一 `.wasm` 跨平台分发，支持实例级毫秒级热加载与算力/内存硬配额 | 按 OS/架构分别编译，零外部运行时依赖 |
| **运行性能** | Wasm JIT/AOT（预期可达原生约 50%–85%，**目标值（待实测）**） | 100% 原生机器码性能 |

### 1.3 A/B/C 三角取舍

严格遵循 [`AGENTS.md`](../../../AGENTS.md) §4 的三层原则：

1. **A（编码心智负担）**：**零新增语言语法与标注负担**。普通纯安全 Jenny 代码无需为 Wasm 目标写特殊注解或生命周期；开发者只需沿用现行 `.jni`/`.jn`、Effect 与标准库接口，同一份业务代码即可分别编译为原生二进制或 `.wasm`。
2. **B（L0 形式化安全与沙箱强保证）**：**安全保证严格增强**。除保持全部 L0 内存模型公理（`A1`–`A16`）外，Wasm 宿主层进一步提供**默认拒绝的物理能力隔离**、线性内存边界硬拦截、以及 Fuel/Epoch 级算力与内存配额防死循环/防 OOM 拖垮宿主。
3. **C（实现期零成本）**：正常控制流与错误通道（`T ! E` / `?` / `raise` / `catch`）零异常处理开销；仅在启用 Wasm EH 故障续点或跨越 Wasm ↔ Host 边界时存在有限边界成本（吞吐、冷启动延迟与二进制体积指标均为**目标值（待实测）**）。

---

## 2. 前置实测基线（2026-12-09 实测）

在起草本架构前，已使用 `C:\SDK\wasi-sdk-34.0-x86_64-windows`（Clang **23.1.0-rc3** + `wasi-libc` + `libsetjmp.a`）与本机 **Node v24.15.0**（`node:wasi` Preview 1）对现行 [`runtime/c99/`](../../../runtime/c99/rt_config.h) 进行了全套无修改源码实测：

### 2.1 编译与运行实测表

- **编译参数**：`-std=c11 -O2 -Wall -Wextra -Werror=implicit-function-declaration -fwasm-exceptions -mllvm -wasm-enable-sjlj -D_WASI_EMULATED_MMAN -DJENNY_RT_SINGLE_THREADED=1 -lsetjmp`（未链接 `-lwasi-emulated-mman`，证明 32 位路径零 `mmap` 符号引用）。

| 测试套件 | 实测结果（Node v24.15.0 `node:wasi`） | `.wasm` 体积 | 验证覆盖要点 |
| :--- | :--- | ---: | :--- |
| **`test_rt_core`** | ✅ `4 passed, 0 failed` | 221 KB | 32 位 ABI `_Static_assert`、对齐分配器（`posix_memalign`）、`P-40` 哈希、16B `jn_error_t`、清理链与故障锚点 |
| **`test_rt_stack`** | ✅ `3 passed, 0 failed` | 181 KB | 自动启用 32 位分块帧栈（不依赖虚存 `mmap`） |
| **`test_rt_arena`** | ✅ `3 passed, 0 failed` | 210 KB | 全局分段 `JnArenaTable`、活跃借用区间表、`pending` 延迟释放、ZST 1B 步进 |
| **`test_rt_handle`** | ✅ `6 passed, 0 failed` | 207 KB | 主柄/弱柄、`Deferred`、`Destroying→Drained`、`rcheck`、`jn_step_trap_t` 单步续点 |
| **`test_rt_gc` (`MODE=3` cyclic)** | ✅ `10 passed, 0 failed` | 294 KB | 影子栈、五类复合根、两遍清扫、`B1/B2/B3` 故障注入与二次故障升格 `FAULT_DURING_TEARDOWN` |
| **`test_rt_gc` (`--emit-golden`)** | ✅ `exit 0`（44 行 NDJSON） | 294 KB | 完整输出 `schema_version: 1` `cyclic` 黄金事件流 |
| **`test_rt_gc` (`MODE=2` rc_only Debug)** | ✅ `8 passed, 0 failed` | 254 KB | Tarjan SCC 成环检测与轻微级 `GC_CYCLE_LEAK_DETECTED` |
| **`test_rt_gc` (`MODE=1` rc_only Release)** | ✅ `6 passed, 0 failed` | 224 KB | 追踪器物理裁剪 |
| **`test_rt_prune`（`-Oz` 全域裁剪）** | ✅ `test_rt_prune: ok` | 177 KB | 关闭全部高级存储域的最小运行期壳 |
| **`test_rt_core`（新版标准 EH）** | ✅ `4 passed, 0 failed` | — | 追加 `-mllvm -wasm-use-legacy-eh=false`，反汇编确认生成 Wasm 3.0 标准 `try_table` / `catch_all_ref` 并直接跑通 |

### 2.2 实测确认的现状缺口（仅 1 处小头文件问题）

- **`runtime/c99/rt_stack.c` 第 17 行**：在非 `_WIN32` 分支下无条件 `#include <sys/mman.h>`，即使 `JN_PTR_BITS == 32` 实际走分块堆分配未调用 `mmap`，在 `wasi-sysroot` 下仍会因 `<sys/mman.h>` 的 `#error` 报错。将 `#include <sys/mman.h>` 移入 `#if (JN_PTR_BITS == 64) && !defined(JENNY_RT_FORCE_CHUNKED_FRAME_STACK)` 即可彻底消除。
- **其余全部核心依赖零阻塞**：`libjenny_rt v1` 在单线程默认档（`JENNY_RT_SINGLE_THREADED = 1`）下零 `pthread`/OS 私有调用，且 32 位字长参数化（`P-01`）已天然适配 `wasm32`。

---

## 3. 总体分层架构

### 3.1 编译产物与宿主运行时全景图

```mermaid
flowchart TB
    subgraph Compile ["编译期流水线（Jenny Compiler）"]
        SRC[".jni 蓝图 + .jn 实现 + Tapestry.toml"]
        FE["前端检查与推导<br/>类型 / 所有权 / Origin / Effect (.jnsum)"]
        LOWER["共用降级层 backend/lower/<br/>物理布局 (P=4) / 析构清理 / GC 根 / 单态化"]
        BE_C["阶段 W0-W2: C99 后端 + libjenny_rt<br/>-> wasi-sdk Clang (Wasm EH try_table)"]
        BE_W["阶段 W3 (远期可选): 直出 Wasm 后端"]
        WASM[".wasm 交付包<br/>代码段 + 线性内存 + jenny.meta.v1 自定义段"]

        SRC --> FE --> LOWER
        LOWER --> BE_C --> WASM
        LOWER -.-> BE_W -.-> WASM
    end

    subgraph Runtime ["Jenny Wasm 托管运行时（jenny-rt）"]
        LOADER["模块加载器与校验器<br/>解析 jenny.meta.v1 / 核验 Effect 与签名"]
        GATE["Effect 能力门控层（Capability Gate）<br/>deny-by-default / --allow-net / --allow-fs / 配额策略"]
        POOL["Isolate 实例管理器<br/>池化复用 / 热替换 / 故障域隔离 / Fuel & 内存硬上限"]
        ENGINE["嵌入式 Wasm 引擎（Wasmtime / WAMR）<br/>JIT/AOT + Wasm 3.0 try_table EH + 线性内存"]
        LOOP["宿主异步事件循环与 PAL 桥接层<br/>WASI Preview 2/3 + Jenny Host ABI<br/>(Net / FS / Env / Process / Timer / Telemetry)"]

        WASM --> LOADER --> GATE --> POOL --> ENGINE
        ENGINE <--> LOOP
        GATE -.->|"仅注入已授权 Host Import"| LOOP
    end
```

### 3.2 四层核心职责划分

1. **模块元数据层（`jenny.meta.v1` Wasm Custom Section）**
   - 编译器在产出 `.wasm` 时写入只读自定义段 `jenny.meta.v1`（紧凑 JSON 或 CBOR，零裸地址）：
     - `schema_version`、`compiler_version`、`target_abi`（`wasm32` / `wasm64`、`gc_policy`、`eh_mode`）；
     - **`required_effects`**：由编译器静态推导并经 `.jnsum` 汇总的精确 Effect 集合（`Net`、`FileSystem`、`Env`、`Process`、`IO`、`Unsafe`）及来源模块归因；
     - **`exports`**：入口类型（`main` CLI 入口、`test` 单测清单、`service` 请求处理器、`plugin` 导出接口）；
     - **`diagnostics`**：可选的源码路径/行号映射表与契约遥测元信息。
   - **安全不变量**：`jenny.meta.v1` 仅作启动前快速预检与审计展示，**真正的安全强制执行靠 Wasm Linker 的 Import 注入控制**——即便有人篡改自定义段，未获授权的宿主函数根本不会被链接进实例。

2. **Effect 能力门控层（Capability Gate）**
   - 借鉴并强于 Deno 的能力模型：
     - **编译期收口**：如果程序经 Jenny 推导不含 `Net` effect，编译器生成的 `.wasm` 甚至**不会导入**任何 `wasi:sockets/*` 或 `jenny:net/*` 符号；
     - **运行期细粒度授权**：对实际导入的能力，默认全部拒绝（deny-by-default），必须通过 CLI 参数或策略文件（如 `Tapestry.policy.toml`）按最小权限授予：
       - `--allow-fs=ro:./data,rw:./tmp`（目录级预打开句柄，防路径穿越）；
       - `--allow-net=api.example.com:443`（主机/端口白名单）；
       - `--allow-env=APP_MODE,PORT`（环境变量白名单）；
       - `--allow-process=git`（子进程白名单，默认严禁）；
       - `--max-memory=64MiB`、`--max-fuel=100M`、`--timeout=5s`（资源与算力硬上限）。

3. **嵌入式 Wasm 执行引擎层**
   - 不自研 Wasm JIT 编译器，直接复用成熟嵌入式引擎（候选对比见 §6 `WR-Q1`）：
     - 必选特性：Wasm 2.0 基础指令集 + **Wasm 3.0 异常处理（`try_table` / `throw`）** + Bulk Memory / Sign Extension + Fuel/Epoch 中断机制（用于超时抢占死循环实例）。
     - 引擎负责 AOT 预编译缓存（类似 `.jenny-cache/wasm/<hash>.cwasm`），使二次启动跳过 JIT 编译。

4. **宿主异步反应器与 PAL 桥接层**
   - 向上对接 `std.io` / `std.fs` / `std.net` / `std.env` / `std.time` / `std.process` 与 `C01` `Fiber` 调度器；
   - 向下优先对齐 **WASI Preview 2 / Preview 3** 标准接口，对 Jenny 专属能力（`RT-12a` 契约 JSON 遥测通道、确定性黄金事件流输出、受控实例间消息通道）提供极薄的 `jenny:rt/*` Host Import 命名空间。

---

## 4. 关键技术契约与难点设计

### 4.1 故障机制与 `setjmp`/`longjmp` 双档策略

结合 [`RT-Vol.2`](../specs/runtime/02_error_fault_and_telemetry_rt.md) §2 与 §2 实测结果，Wasm 目标提供两档编译模式：

| 档位 | 编译配置 | 语义完整性 | 适用场景 |
| :--- | :--- | :--- | :--- |
| **标准档（推荐默认）** | `-fwasm-exceptions -mllvm -wasm-enable-sjlj -mllvm -wasm-use-legacy-eh=false -lsetjmp` | **100% 等价原生**：完整支持 `jn_step_trap_t` 析构续点、`FAULT_DURING_TEARDOWN` 升格、单测故障隔离与未来 `v0.4` `panic = contain` | `jenny-rt`、现代浏览器、Node 24+、Wasmtime |
| **精简无 EH 档（可选）** | `-DJENNY_RT_NO_SETJMP=1`（待后续在 `rt_config.h` 增加） | 类似 Rust `panic = "abort"`：移除 `<setjmp.h>`、`test_trap` 与 `jn_step_trap_t`，任意致命/可恢复故障直接触发 Wasm `unreachable` trap；域回收交由宿主销毁整个 Wasm Instance | 仅支持 Wasm MVP 的老旧宿主、超微型嵌入式插件 |

- **重要约束**：正常路径与错误路径（`T ! E` / `?` / `raise` / `catch`）在两档下均**零异常指令、零 `setjmp` 开销**。

### 4.2 五大存储域在 Wasm 线性内存中的运行模型

| 存储域 | Wasm 线性内存落位 | 特殊考量 |
| :--- | :--- | :--- |
| **`heap T`** | `wasi-libc` `dlmalloc` / `posix_memalign` 分配于线性内存堆区 | 需配合宿主 `--max-memory` 触发可控 OOM（`OUT_OF_MEMORY`）而非宿主进程崩溃 |
| **`new stack`** | `rt_stack.c` 32 位分块帧栈（`JN_PTR_BITS == 32` 自动启用） | 修复 `rt_stack.c:17` `<sys/mman.h>` 条件编译后零平台依赖 |
| **`BumpArena` / `arena`** | 线性内存连续块 + `JnArenaTable`（单线程零锁） | 与原生 32 位完全同构（`12B` / `16B`） |
| **`handle` / `rcheck`** | 每域无锁 `HandleTable`（8B 句柄） | 实例退出前完整走 `Destroying → Drained` 7 步序 |
| **`gc`（`cyclic`/`rc_only`/`forbid`）** | `rt_gc.c` 单线程非移动 RC + 两遍清扫（不依赖 WasmGC，保持与原生 100% 语义一致） | 无需为 WasmGC 维护第二套对象模型；通过 `--gc-policy=forbid` 可生成极小零 GC `.wasm` |

> **为什么首版不选用 WasmGC（`structref`）？**
> Jenny 的 `gc T` 依赖确定性 RC 立即析构、自定义 `drop` 顺序、弱表代际检查、`KA`/`KB` 写冲突检测与 `B3 K7` 7 步域退出协议，而 WasmGC 托管对象既不支持确定性析构钩子、也无法与线性内存中的 `arena`/`handle`/`heap` 按统一地址空间混合布局。复用线性内存上的 `libjenny_rt` 可保证 **Wasm 与原生后端 100% 语义逐事件等价**（可直接复用 `E50` 黄金差分门禁）。

### 4.3 Effect 到 Wasm Host Import 的确定性映射

对齐 [`R04` §4](../specs/reference/04_errors_and_effects.md) 现行 6 个 Effect 标签：

| Jenny Effect 标签 | Wasm Import 命名空间（草案） | 默认权限策略 | 备注 |
| :--- | :--- | :--- | :--- |
| **无（纯计算）** | 仅允许纯计算（可选 `wasi:clocks/monotonic` 取决于策略） | 允许 | 100% 确定性纯函数沙箱 |
| **`IO`** | `wasi:cli/stdin,stdout,stderr`、`jenny:rt/telemetry` | 宿主可重定向至内存缓冲 | AI 工具与单测捕获 `stdout`/`stderr` 与 `RT-12a` JSON |
| **`FileSystem`** | `wasi:filesystem/*` | 默认拒绝；按预打开目录 `ro:`/`rw:` 授予 | 物理上不可越权访问未挂载目录 |
| **`Net`** | `wasi:sockets/*`、`wasi:http/*` | 默认拒绝；按域名/端口白名单授予 | 适合服务端与微服务调用 |
| **`Env`** | `wasi:cli/environment`、`wasi:clocks/wall-clock`、`wasi:random/*` | 默认拒绝；按 Key 白名单或固定种子授予 | 允许确定性回放（注入固定时钟与伪随机源！） |
| **`Process`** | `jenny:host/process` | 默认拒绝；需显式命令白名单 | 仅限本地 CLI/编排宿主，Edge/多租户宿主永久禁用 |
| **`Unsafe`** | **沙箱内默认禁止**（仅宿主显式信任的原生扩展组件可豁免） | 默认拒绝 | 防止通过裸 FFI 击穿沙箱；纯 Jenny 内存边界内仍受线性内存硬件隔离 |

> **确定性回放红利**：因为 `Env`（挂钟、随机源）与 `IO` 都经由宿主 Import 注入，`jenny-rt --deterministic --seed 42` 可以让任何 Jenny Wasm 程序天然具备**确定性时间与随机数重放能力**，直接服务于 Bug 复现与形式化/模糊测试！

### 4.4 无栈 `Fiber` 与宿主异步事件循环协同（面向 `v0.4`）

1. **单线程异步事件循环（类 Node.js 模型）**：
   - 每个 Wasm 实例内部运行 `RT-Vol.5` 的单线程 `LocalExecutor`；
   - 当所有就绪 `Fiber` 均挂起等待 I/O 或定时器时，Wasm 导出函数返回挂起掩码/轮询句柄给 `jenny-rt` 宿主事件循环（或阻塞于 WASI `poll.poll`）；
   - 宿主事件循环（如 Rust `tokio` / `epoll` / `IOCP` / `kqueue`）等待 OS 事件就绪后回调恢复对应 `Fiber` 的无栈状态机帧。
2. **多核扩展方式（Isolate 池而非共享内存线程）**：
   - 在 `jenny-rt` 中，面向高并发服务端请求时，优先采用 **多核 Isolate 池（每 OS 线程托管若干轻量 Wasm 实例 + 强类型序列化消息传递）**，类似 Cloudflare Workers / Deno Worker；既避免 Wasm 共享内存多线程生态碎片化，又天然保证单请求故障/OOM 零波及相邻租户。
3. **取消安全（守恒 `A13`）**：
   - 当 `fiber.with_timeout` 或宿主超时触发取消时，先向宿主撤回挂起的 WASI Pollable/异步请求，确认宿主不再向线性内存写入缓冲后，再驱动 `Fiber` 完成帧内 LIFO `drop` 析构。

### 4.5 AI Agent 生态与热替换场景

`jenny-rt` 与 Jenny 的“面向 AI 编码”定位形成闭环：

- **AI 工具/脚本即编即跑**：Agent 生成 `.jni` + `.jn` → `jenny check` 静态审过所有权/契约/Effect → 编为 `.wasm` → 交给 `jenny-rt --allow-fs=ro:./workspace --max-fuel=50M` 沙箱运行，失败时直接返回 `RT-12a` 单行 JSON 契约遥测与源码位点供 Agent 自动修复；
- **零风险热加载**：长驻服务监听源码变更，后台重新编译新 `.wasm` 实例并通过健康检查后原子切换路由，旧实例处理完在途请求后整块销毁线性内存，彻底免去原生动态库热更新的悬垂指针和卸载泄漏风险。

---

## 5. 四阶段渐进落地路线（不干扰 `v0.2` / `v0.3` 主线）

| 阶段 | 前置依赖 | 核心交付 | 验证门禁 |
| :--- | :--- | :--- | :--- |
| **Phase W0：WASI 编译通道贯通** | `M0.2.3`（`C99-2a/2b/3`）合入 | 1. 修正 `rt_stack.c:17` `<sys/mman.h>` 条件编译；<br>2. 在 C99 CLI 驱动新增 `--target=wasm32-wasip1`（自动探测 `WASI_SDK_PATH` 并附带 Wasm 3.0 `try_table` SJLJ 参数）；<br>3. 可选增加 `JENNY_RT_NO_SETJMP` 宏支持纯 MVP `abort`-only 模式 | `runtime/c99/` 全套单测 + `benchmarks/seed_10` 编为 `.wasm` 在 Node `node:wasi` / Wasmtime 上跑通并与 `jrt` 零偏差 |
| **Phase W1：同步 OS PAL 对齐 WASI** | `v0.3` `RT-Vol.7` 同步 OS PAL 与 `std` Wave 1/2 | 在 `RT-Vol.7` 同步宿主 PAL 中将 `std.io`/`fs`/`net`/`env`/`time` 对接 WASI 接口，确保标准库同步子集“原生 + Wasm”一套代码双跑 | `std` 同步测试套件在原生与 WASI 双目标差分通过 |
| **Phase W2：`jenny-rt` 托管运行时 MVP** | Phase W1 + 编译器产出 `jenny.meta.v1` 自定义段 | 打造独立宿主可执行文件 `jenny-rt`（嵌入式 Wasm 引擎 + Effect 能力门控 + 内存/Fuel 配额 + `RT-12a` 遥测美化 + 单实例热重载）；随 `v0.4` 接入 `Fiber` 宿主事件循环 | Effect 越权拒绝负例套组、死循环 Fuel 抢占测试、热重载零泄漏压测与冷启动/吞吐 L2 基准实测 |
| **Phase W3（远期可选）：直出 Wasm 后端** | `v1.0` 自举或编译器后端稳定 | 增加绕过 C99/Clang 直接发射 Wasm 字节码的轻量后端，将编译+运行打包为单个开箱即用工具，实现 `jenny run app.jn` 几十毫秒级冷启动（**目标值（待实测）**） | 复用 `E50` 双后端黄金差分门禁验证与 C99 后端逐事件等价 |

---

## 6. 待用户裁定的架构议题（`WR-Q1`～`WR-Q6`）

后续决定立项时，需重点拍板以下 6 项关键选型：

| 编号 | 决策议题 | 候选方案对比 | 初步建议 |
| :---: | :--- | :--- | :--- |
| **`WR-Q1`** | **`jenny-rt` 底层嵌入式 Wasm 引擎选型** | **A. Wasmtime（Rust）**：Wasm 3.0 `try_table` EH、WASI Preview 2/3、Component Model、Fuel/Epoch 抢占与 AOT 缓存支持最完整，社区标准推进最快（宿主本身可用 Rust 编写或经 C API 封装）；<br>**B. WAMR（纯 C）**：体积极小、纯 C99/C11 零 Rust 工具链依赖、适合极致嵌入式，但最新 WASI Preview 2/3 与 Component Model 生态滞后于 Wasmtime；<br>**C. 基于 Node.js / V8 包装**：复用现有前端工具链，但分发体积大且难以控制底层内存/Fuel 硬配额 | **推荐 A（Wasmtime）作为 `jenny-rt` 主宿主引擎**；同时保留标准 WASI 产物兼容 Node/浏览器/WAMR |
| **`WR-Q2`** | **宿主 I/O 接口规范路线** | **A. WASI Preview 2/3 标准优先 + 极薄 `jenny:rt/*` 扩展**：编译出的 `.wasm` 既能跑在 `jenny-rt`，也能直接跑在 Wasmtime、Cloudflare Workers、浏览器 polyfill 等生态中；<br>**B. 完全自定义的 Jenny Host ABI**：接口更贴合 Jenny 内部类型，但产物被锁死在 `jenny-rt` 生态内 | **推荐 A**：最大程度复用 WASI 标准化红利，只把 Jenny 独有能力（如 `RT-12a` 遥测、确定性事件流）放在 `jenny:rt/*` |
| **`WR-Q3`** | **Wasm 目标故障/拆栈默认档位** | **A. 默认 Wasm 3.0 `try_table` EH 降级 SJLJ + 可选 `JENNY_RT_NO_SETJMP`（`abort`-only）**：默认保持与原生 100% 语义一致，同时为老宿主留精简逃生舱；<br>**B. 默认 `abort`-only，不启用 Wasm EH**：最简单，但放弃单进程故障隔离测试与 `drop` 首次故障续点语义 | **推荐 A**（已在 2026-12-09 实测验证 `try_table` 可全套跑通） |
| **`WR-Q4`** | **Effect 权限门控默认策略** | **A. 严格 `deny-by-default`（类似 Deno）**：未显式授权任何外部能力一律拒绝启动/拦截，适合生产与 AI 沙箱；<br>**B. 本地 `jenny run` 开发态默认放行（附告警）、`jenny-rt` 生产态默认拒绝**：兼顾开发便利与生产安全 | **推荐 A 为底层默认**，并在 CLI 提供便捷的 `--allow-all`（仅显式开发态使用）或读取 `Tapestry.policy.toml` |
| **`WR-Q5`** | **产品形态与 CLI 入口** | **A. 统一整合进 `jenny` CLI（`jenny run --runtime=wasm` / `jenny serve`），同时提供精简独立分发版 `jenny-rt`（不含编译器，仅运行 `.wasm`）**；<br>**B. 只做独立工具 `jenny-rt`，不与 `jenny` CLI 整合** | **推荐 A**：开发期一体化体验，生产容器/边缘节点只部署几 MB 级的 `jenny-rt` |
| **`WR-Q6`** | **Phase W0 是否纳入 `M0.2.3` 收官后首个外围小切片** | **A. 等 `M0.2.3` 准出后单独排一个轻量切片（仅修 `rt_stack.c` + 接入 `--target=wasm32-wasip1`）**，不干扰 `v0.2` 准出节奏；<br>**B. 暂只保留本文草案，等 `v0.3` `std` 与 OS PAL 初具规模后再一并启动 W0+W1** | **建议按主线节奏选 A 或 B**：A 改动极小（<1 天工作量）可尽早建立 Wasm 回归护栏；B 则把全部精力集中在 `v0.2` 与 `std` 地基 |
