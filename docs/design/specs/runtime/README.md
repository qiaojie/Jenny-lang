# Jenny 运行期库（`libjenny_rt` & `jrt`）模块化架构设计总索引

> **定位**：本目录是 Jenny 运行期库（包含 TypeScript 参考审计运行时 **`jrt`** 与 C99 原生运行时 **`libjenny_rt`**）的**底层架构、数据结构与状态机设计专卷目录**。
> **与正式语言规范（[`reference/01`–`17`](../README.md)）的职责边界**：
> * 语言规范卷只承诺 **L0 安全公理、L1 语言表面语义与跨模块值布局 ABI**；
> * 本目录下的专卷负责将语言公理落地为**精确的运行期数据结构、C99 导出原语（`__jn_*`）、状态机转换协议、按需物理裁剪宏与双后端黄金事件流对账协议**。
> **总纲提案**：[`../proposal/runtime_library_architecture_proposal.md`](../../archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md)（`P-12 v2.2`） · **配套调用约定提案**：[`../proposal/target_abi_and_32_64_layout_proposal.md`](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)（`P-01 v2.2` §4）

---

## 1. 运行期核心模块分卷导航（7 大专题 · 按三阶里程碑分流）

| 卷号 | 模块设计文档 | 所属层级与组件 | 对应实施里程碑 | 核心设计重点 | 当前状态 |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **RT-Vol.1** | **[01：对齐分配器、字符串 RC 头与旁路帧栈运行时](./01_allocator_and_string_rt.md)** | `L0` (`RT-01`, `RT-02`)<br>`L1` (`RT-05`) | **`v0.2` `M0.2.3`** (`C99-1`) | • `__jn_alloc` / `__jn_try_alloc` 零字节非空哨兵对齐分配与可恢复 OOM<br>• `ptr - 8` 字符串 RC 头、按构建图自动判定的 `JENNY_RT_SINGLE_THREADED` 单线程等价优化开关、`REFCOUNT_OVERFLOW` 撤回与缓存前 `fmix32` 非零 `h32: uint32_t`（`__jn_str_hash32_nonzero`，`0 → 1u`）归一化<br>• `local_arena` 旁路可扩容帧栈（`new stack [n]T -> mut []T`，`BAD_LENGTH` + `OUT_OF_MEMORY` 双故障分流） | **v2.2 ✅ 已拍板**<br>*(2026-12-07 随 `P-40` 同步)* |
| **RT-Vol.2** | **[02：同构错误注册表、三级故障拆除与三族类型描述符运行时](./02_error_fault_and_telemetry_rt.md)** | `L0` (`RT-03`, `RT-04`)<br>`L3-Sync` (`RT-12a`) | **`v0.2` `M0.2.3`** (`C99-0`/`1`) | • 归一化包键 `ErrorCode64`、`__jn_error_registry` 描述符表与 `ErrorNode` 迭代释放<br>• 对齐 `G-59`（`DOMAIN_SEALED_ACCESS` 归 `v0.4` 门控，C99 `v0.2` 活跃发射 14 项故障）与同步清理帧链、`in_teardown` 二次故障升格 `FAULT_DURING_TEARDOWN`（`D332`/`B3 K7`）<br>• 正交三族描述符：6 槽 `JnVTableHeader`（`R03 §2.2`）+ 10 槽 `JnTypeDict`（`R03 §3.2`）+ `JnGcTypeDesc` | **v2.2 ✅ 已拍板**<br>*(2026-12-07 `C99-1a` 同步)* |
| **RT-Vol.3** | **[03：全局分段 Arena 表、代际句柄表与运行期借用守卫运行时](./03_arena_and_handle_rt.md)** | `L1` (`RT-06`, `RT-07`) | **`v0.2` `M0.2.3`** (`C99-1`) | • 可移动 `BumpArena`、首块头四张活跃借用表（含 `P-38` `active_slice_muts` 与 `v2.2` 零尺寸对象 1B 身份/借用口径）、进程级全局分段 `JnArenaTable`（`owner_domain` + `pending` 延迟释放）与 `@safe` `ARENA_STALE_ACCESS`<br>• `HandleTable`（`gen` 满 `UINT32_MAX` 饱和退役、`uint32_t borrow`、主柄 `Deferred` / 域销毁 `Drained`）与 `$2P$` 四标签 `borrow` 守卫 + `rcheck` 稀疏哈希侧表 | **v2.2 ✅ 已拍板**<br>*(2026-12-07 `C99-1` 收口)* |
| **RT-Vol.4** | **[04：双模式托管堆 GC 引擎（`cyclic` vs `rc_only`）运行时](./04_gc_dual_mode_engine_rt.md)** | `L1` (`RT-08`) | **`v0.2` `M0.2.3`** (`C99-1`/`3`) | • 统一 `JENNY_RT_GC_MODE`（`0`～`3`）裁剪宏、`gc T` 对象头、`KA`/`KB` 守卫与 `destroy_queue` 迭代析构（含 `D332` `FAULT_DURING_TEARDOWN`）<br>• 对接 `S2.6` `backend/lower/`（`JnGcShadowFrame` `__ret_slot`、`JnGcCompositeRoot` 双链）、两遍清扫与 7 步三层续点域退出<br>• `rc_only` 第 5 步 SCC 环检出（`GC_CYCLE_LEAK_DETECTED`）、Release 纯 RC 裁剪与 `golden_stream.ts` 真实 13 类黄金事件流（含 `drop_event`/`diag_event`） | **v2.2 ✅ 已拍板**<br>*(2026-12-06 随 `P-12 v2.1`)* |
| **RT-Vol.5** | **[05：结构化纤程调度器、地址恒定异步帧与拆除续点运行时](./05_fiber_scheduler_and_teardown_rt.md)** | `L2` (`RT-09`, `RT-11` 时间轮) | **`v0.4`** (`libjenny_rt v2`) | • 地址恒定无栈异步状态机帧、`LocalExecutor` / `SyncContext` / `WorkPool` 与 `FiberScope` 拆除续点 | 远期草案 v1.1<br>*(留 `v0.4` 审)* |
| **RT-Vol.6** | **[06：同步原语、生产等待图死锁检测与双字无锁运行时](./06_sync_waitgraph_and_lockfree_rt.md)** | `L2` (`RT-10`, `RT-11b`) | **`v0.4`** (`libjenny_rt v2`) | • `shared` 锁中毒、生产等待图增量环检测、`AtomicShared` 双字 CAS 与 `Faulted-Barrier` | 远期草案 v1.1<br>*(留 `v0.4` 审)* |
| **RT-Vol.7** | **[07：C FFI 边界防火墙、跨平台异步 I/O 反应器与宿主 PAL](./07_ffi_firewall_and_os_pal_rt.md)** | `L3-Sync` (`v0.3`)<br>`L3-Async` (`v0.4`) | **`v0.3` `M0.3.1`** (§1, §3)<br>**`v0.4`** (§2) | • §1 `FFI_BOUNDARY_FAULT` 跨帧拆栈防火墙与 §3 Windows `WCStr` 512B 栈内联缓冲（随 `v0.3` `FFI-4` 落地）<br>• §2 `io_uring` / `epoll` / `kqueue` / `IOCP` 异步反应器（留 `v0.4`） | 分期草案 v1.2 |

---

## 2. 三阶双轨协同原则（`jrt` ↔ `libjenny_rt`）

1. **`v0.2` 同步底座（`S2` `jrt` 已闭环 $\rightarrow$ `M0.2.3` `libjenny_rt v1` 物理落地）**：
   * `RT-Vol.1`～`RT-Vol.4` 的全部状态机已在 TypeScript `jrt` 与形式化模型（`B1`～`B3`）中闭环验真；本轮评审拍板后，`C99-0`～`C99-3` 按 `jenny_build_cfg.h` 裁剪宏生成单线程同步 C99 运行时，并通过 `schema_version: 1` 黄金事件流与 ASan/UBSan/LSan 端到端对账。
2. **`v0.3` 同步 FFI 与标准库宿主桥接（`M0.3.1` `libjenny_rt v1.1`）**：
   * 按已拍板的 [`P-02 v3.2`](../proposal/c_ffi_and_domain_boundary_completion_proposal.md) 落地 `RT-Vol.7` §1/§3 防火墙与跨平台同步宿主 OS PAL（销项 `BG7`），驱动 `library/std` Wave 1B。
3. **`v0.4` 结构化并发与异步反应器（先 `jrt` `DeterministicSim` $\rightarrow$ 再审 `RT-Vol.5`～`06` 落 `libjenny_rt v2`）**：
   * 严守“先在 `jrt` 跑通推熟规范、再冻结 C99 ABI”原则，在 `C01` 通过 `jrt` 确定性交错仿真复验后再评审冻结 `RT-Vol.5`、`RT-Vol.6` 与 `RT-Vol.7` §2。
