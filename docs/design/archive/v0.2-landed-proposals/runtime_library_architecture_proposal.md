# P-12：Jenny 运行期库（`libjenny_rt`）分层架构、三阶演进裁剪与双后端同构验证提案

- **编号**：P-12
- **状态（2026-12-09 实施完成）**：**第一阶单线程同步 `libjenny_rt v1`（`L0 + L1`、`RT-Vol.1`～`04`、7 项物理裁剪宏与 `E48`/`E49`/`E50` 双后端黄金差分）已随 `M0.2.3` 实施完成，实施单 [`T-20261209-c99-3-diff-exit`](../../../handoff/T-20261209-c99-3-diff-exit.md) 自检通过，待独立验收**（第二阶 `L3-sync` 随 `v0.3 M0.3.1`，第三阶 `L2` 随 `v0.4`）。下一行是此前的拍板记录。 → **已验收（报告 2026-12-08_c99_3_diff_exit_acceptance_rework.md）**
- **状态**：✅ **已整案拍板（`v2.2`，2026-12-07 随 [`P-40 v1.1`](./u32_hash_contract_proposal.md) 拍板同步修订）**——在 `v2.1`（2026-12-06，用户确认附录 C.1 `R-1 = A`、`R-2 = A`，并按推荐对 `P12-Q1`～`Q7` 全项拍板 `A`，结论见 [§8.1](#81-拍板结论2026-12-06)；同批落盘 `R15 §4` 两项故障状态翻转并关闭台账 `G-59`）基础上，随 `P-40 v1.1`（`A.1 = 1a`、`P40-Q1`～`Q3` 全 A）落地同步更新 `RT-02` 字符串哈希原语为带 `__jn_fmix32` 缓存前终混的 `__jn_str_hash32_nonzero` 且公开 `__jn_str_hash(s) -> uint32_t`。评审与修订轨迹：[附录 A](#附录-av1--v2-全面复盘与修订对账表2026-12-06)（`v1 → v2`）、[附录 B](#附录-b独立评审claude-acceptance2026-12-06)（独立评审）、[附录 C](#附录-cv21-独立评审修订对账与用户裁定记录2026-12-06)（`v2.1` 对账）、[附录 D](#附录-dv21-定点复核claude-acceptance2026-12-06)（定点复核）。**拍板只说明文本冻结为 `M0.2.3` `C99-0`～`C99-3` 实施基准，不代表 `libjenny_rt` 全部切片已完成。**
- **级别**：架构与 ABI 总纲提案（锁定 `M0.2.3` 首版 C99 原生运行期库 `libjenny_rt v1` 的物理分层、`__jn_*` 导出原语边界、7 项裁剪宏矩阵及 `jrt ↔ C99` 黄金事件流对账协议；遵照铁律 3 拍板前不修改现行 `R01`–`R17` 规范卷与编译器代码）
- **优先级**：**P0（`M0.2.3` `C99-0` / `C99-1` 开工前置架构总纲）**
- **建议实施阶段**：**分三阶落地**——① **`v0.2` `M0.2.3`（当前目标）**：落地单线程同步 **`libjenny_rt v1`**（`L0 + L1`，对应 [`RT-Vol.1`～`04`](../../specs/runtime/README.md)）；② **`v0.3` `M0.3.1`（`FFI-4`）**：扩充 **`L3-sync`**（C FFI 拆栈防火墙、Windows `WCStr` 转换与同步宿主 OS PAL，对应 [`P-02 v3.2`](../../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 与 [`RT-Vol.7`](../../specs/runtime/07_ffi_firewall_and_os_pal_rt.md) §1/§3）；③ **`v0.4`**：在并发规范 [`C01`](../../specs/candidate/01_concurrency_and_fiber.md) 经 `jrt` `DeterministicSim` 推熟后，再评审冻结并落地 **`libjenny_rt v2`**（`L2` 纤程/等待图/双字原子 + `L3-async` 异步 I/O 反应器，对应 `RT-Vol.5`～`06` 与 `RT-Vol.7` §2）
- **关联规范与设计文档**：
  - 正式参考：[`R02` §1–§6](../../specs/reference/02_type_system.md)、[`R03` §2–§3](../../specs/reference/03_traits_and_generics.md)、[`R04` §1–§6](../../specs/reference/04_errors_and_effects.md)、[`R06` §6–§9](../../specs/reference/06_memory_model_and_axioms.md)、[`R07`](../../specs/reference/07_storage_classes.md)、[`R08` §2.6](../../specs/reference/08_ownership_and_borrowing.md)、[`R10`](../../specs/reference/10_stack_dynamic_alloc.md)–[`R13`](../../specs/reference/13_gc_and_managed_heap.md)、[`R15` §4](../../specs/reference/15_diagnostics_registry.md)
  - 协同提案与设计卡：[`P-01 v2.2`（32/64 位布局与 §4 调用约定）](./target_abi_and_32_64_layout_proposal.md)、[`P-02 v3.2`（C FFI 与 `C02 → R18`）](../../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md)、[`P-04`（`gc_policy = "rc_only"`）](./gc_acyclic_compile_option_proposal.md)、[`P-38`（显式 `mut []T`）](./explicit_mut_slice_proposal.md)、[`S2.6` 共用降级层设计卡](../../../plan/archive/s2_6_lower_layer_design.md)、[`runtime/01`–`07`](../../specs/runtime/README.md)

---

## 1. 背景、动机与 `v1 → v2` 现状对账

### 1.1 为什么必须维护独立的 `libjenny_rt` 架构总纲与 `runtime/` 专卷？

1. **规范层与运行期实现层的职责解耦**：
   - 正式语言规范 [`R01`–`R17`](../../specs/README.md) 只承诺 **L0 安全公理、L1 语言表面语义与跨模块值布局 ABI**；
   - 运行期内部的底层数据结构（全局分段 `ArenaTable` 槽位回收、`rcheck` 稀疏哈希侧表、GC 影子栈与双遍清扫队列、拆除期二次故障升格状态机、C99 按需裁剪宏）统一收口至 [`docs/design/specs/runtime/`](../../specs/runtime/README.md)，避免污染语言规范，同时防止 C99 后端编码时无据可依破坏 `A1`–`A16` 公理。
2. **双后端同构验证（`jrt` 参考执行 ↔ `libjenny_rt` C99 原生执行）**：
   - 在阶段 `S2` 中，五类同步存储域（`heap`、`new stack`、`handle(own)`/`borrow`、无品牌 `BumpArena`、单线程双模式 `gc`）及共用降级层 `compiler/src/backend/lower/` 已在 TypeScript `jrt` 中 100% 跑通并经形式化模型（Lean `B2` `GcCycleAudit`、TLA+ `B1` `GcRcGuard` / `B3` `GcTeardownK7`）验真；
   - `M0.2.3` 的任务是将这套已验真的抽象机**零语义偏差地映射为单线程同步 C99 `libjenny_rt v1`**，并通过 `S2.6` 冻结的黄金事件流（`golden_stream.ts`，`schema_version: 1`）与 ASan / UBSan / LSan 独立对账。

### 1.2 `v1`（2026-10-30）相对当前 `develop` 基线的五项重大漂移

`P-12 v1` 起草于 `S2` 开工之前，核查当前代码与 `R01`–`R17` 规范，存在五处必须在 `C99-0` 前消除的漂移：

| # | 漂移领域 | `P-12 v1` / 旧 `RT-Vol` 写法 | 现行 `develop`（`R01`–`R17` + `jrt`）权威事实 |
| :-: | :--- | :--- | :--- |
| 1 | **演进分期与单线程耦合** | 假设阶段 4 一次性实现 `L0`–`L3`（含纤程、`rwlock` 字面量池、全路径原子计数、锁中毒拆栈） | [`ROADMAP.md`](../../../../ROADMAP.md) 已重整为三步：`v0.2` `M0.2.3` 只落**单线程同步 `libjenny_rt v1`（`L0+L1`）** → `v0.3` 落同步 FFI/PAL → `v0.4` 再落并发 `L2`；`v0.2` 严禁提前冻结未过 `jrt` 的 `v0.4` 并发结构 |
| 2 | **Arena 全局表与借用协议** | 写每载体 8B `{ gen, readers }`，且销毁时 `readers != 0` 抛 `ARENA_BORROW_VIOLATION` | **`ARENA_BORROW_VIOLATION` 已退役**（`R15 §4`）！[`R11` §2–§4](../../specs/reference/11_arena_domain.md) 现行为**进程级全局分段 `JnArenaTable`**（含 64 位 `owner_domain`、侵入式双链表、`borrow > 0` 时置 `pending = 1` **延迟释放块**）+ 首块头 `JnArenaHeader` **四张非原子活跃借用表**（`active_muts`/`active_reads`/`active_slice_reads`/`active_slice_muts`）+ `@safe` 直访 `ARENA_STALE_ACCESS` |
| 3 | **运行期故障码与拆除升格** | 写已退役的 `STACK_ALLOC_FAILED`、旧名 `W_RT_GC_CYCLE`，缺拆除二次故障规则 | `G-37` 已统一尺寸故障为可恢复 **`BAD_LENGTH`**（物理耗尽报致命 `OUT_OF_MEMORY`）；环检出定名为轻微级 **`GC_CYCLE_LEAK_DETECTED`**（`--strict-gc-cycles`）；`D332` 与 `B3 K7` 锁死 **`gcRelease` 级联析构或域退出第 2～7 步遇二次可恢复故障立即升格致命级 `FAULT_DURING_TEARDOWN`**；`P-38` 明确 `EXCLUSIVE_VIOLATION` 仅由 `jrt` 发射，C99 不发射 |
| 4 | **类型描述符与共用降级层** | 单一笼统的 `jn_type_desc_t`（含已废除的 `GcTrace` 位），无 `backend/lower/` 对接 | [`R03` §2.2/§3.2](../../specs/reference/03_traits_and_generics.md) 与 [`S2.6` 设计卡](../../../plan/archive/s2_6_lower_layer_design.md) 已拆分为正交三族：① `jn_vtable_hdr_t`（`dyn` 虚表头）、② 10 槽 `jn_type_dict_t`（泛型字典传递 + `jn_witness_dict_t` + `uint32_t __ts_Tj`）、③ `jn_gc_type_desc_t`（`backend/lower/gc_typeinfo.ts` 同源产出的 `g_jn_gc_type_table[type_idx]`） |
| 5 | **字符串哈希归一化与双后端差分** | 未写 FNV-1a 零值归一化，未定义 `C99-3` 审计事件输出格式 | [`R02` §3.1/§3.2](../../specs/reference/02_type_system.md)（`v2.2` 随 `P-40` 同步）规定 32 位 FNV-1a 经 `__jn_fmix32` 终混后若算得 `0` 须归一化为 `1u`（防 `hash_cache == 0` 哨兵永久重算）并直接返回 `u32`；`S2.6-2b` 已冻结 `golden_stream.ts`（`schema_version: 1`，13 类零裸地址 NDJSON 事件） |

---

## 2. A/B/C 三角取舍与三阶分期范围界定

### 2.1 A/B/C 三角取舍

1. **A（编译器后端与维护者心智负担最低）**：C99 代码生成器只针对类型化 Core AST 与共用降级层 `compiler/src/backend/lower/` 吐出标准 C99 结构体和 `__jn_*` 原语调用；不在生成代码里内联复杂的表扩容、GC 清扫或拆栈状态机。
2. **B（L0 安全公理与 `jrt` 100% 行为等价）**：`libjenny_rt v1` 严格复现 `R01`–`R17` 与 `jrt` 的全部同步动态检查（整数溢出/除零、下标 `INDEX_OUT_OF_BOUNDS`、尺寸 `BAD_LENGTH`、引用计数溢出撤回 `REFCOUNT_OVERFLOW`、Arena 代际与四侧表借用校验、Handle `Deferred`/`Drained` 与 `rcheck` 稀疏侧表、GC `KA`/`KB` 与 7 步域退出续点、拆除二次故障 `FAULT_DURING_TEARDOWN`）；首版不做激进静态消检（延续全局计划护栏 `G2`，静态消检留 `v0.3` `M0.3.3`）。
3. **C（按需零膨胀裁剪与单线程等价优化，指标为目标值待实测）**：通过物理静态库分层与 7 项编译期宏，未使用的存储域（如无 `gc`、无 `arena`、无 `handle`）**0 字节进入最终可执行文件**；在编译器静态判定全进程无外部 C 多线程调入与无并发特性的纯单线程构建（`JENNY_RT_SINGLE_THREADED = 1`）下，`String` 的 `rc`/`hash_cache`、动态字面量池及全局 `JnArenaTable` 空闲槽位链采用普通非原子读写——这是 [`R02` §3.2](../../specs/reference/02_type_system.md) 原子语义与 [`R11`](../../specs/reference/11_arena_domain.md) 全局表语义在单线程执行下的**不可观测等价实现优化（`as-if`）**；一旦存在外部 C 线程调入可能（`R-2 = A`，见 §4）自动切为 `= 0` 启用 C11 `_Atomic`/并发保护，而域绑定存储（`gc`、`handle`、`borrow`、`Arena` 四张借用表）始终维持单域无锁非原子，严守 [`R06` §6](../../specs/reference/06_memory_model_and_axioms.md) 线程约束（性能与体积收益均为**目标值（待实测）**）。

### 2.2 本次评审拍板边界 vs 远期保留边界（严防提前耦合 `v0.4`）

| 分期版本 | 涵盖层级与组件 | 对应专卷 | 本轮（`C99-0` 前）状态要求 |
| :--- | :--- | :--- | :--- |
| **`libjenny_rt v1`**<br>(`v0.2` `M0.2.3`) | **`L0` 全量**（`RT-01`～`04`）+ **`L1` 全量**（`RT-05`～`08`）+ **`RT-12a`**（同步契约遥测） | [`RT-Vol.1`](../../specs/runtime/01_allocator_and_string_rt.md)～[`RT-Vol.4`](../../specs/runtime/04_gc_dual_mode_engine_rt.md) + [`P-01 §4`](./target_abi_and_32_64_layout_proposal.md#4-调用约定分层jenny-内部-abi-vs-宿主-c-abi) | ✅ **本轮评审并拍板冻结**，直接指导 `C99-0`～`C99-3` 编码与验收 |
| **`libjenny_rt v1.1`**<br>(`v0.3` `M0.3.1` `FFI-4`) | **`L3-sync`**：`RT-12b`（`@extern("C")`/`@export_c` `FFI_BOUNDARY_FAULT` 防火墙、`jenny_rt_thread_enter/exit`、`WCStr` 512B 栈缓冲、同步宿主 OS PAL） | [`RT-Vol.7`](../../specs/runtime/07_ffi_firewall_and_os_pal_rt.md) §1、§3 + [`P-02 v3.2`](../../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) | 架构接口已与 `P-02 v3.2` 对齐；底层 PAL 细节随 `v0.3` `FFI-4` 第 0 步设计卡落地 |
| **`libjenny_rt v2`**<br>(`v0.4` 并发与纤程) | **`L2` 全量**（`RT-09`～`11`：无栈异步帧、`FiberScope`、`WorkPool`、`shared` 锁中毒、等待图、`AtomicShared`、时间轮）+ **`L3-async`**（`RT-12c`：`io_uring`/`epoll`/`kqueue`/`IOCP` 反应器） | [`RT-Vol.5`](../../specs/runtime/05_fiber_scheduler_and_teardown_rt.md)、[`RT-Vol.6`](../../specs/runtime/06_sync_waitgraph_and_lockfree_rt.md)、`RT-Vol.7` §2 | ⏸️ **明确不纳入本轮拍板**（标为 `v0.4` 远期架构草案，待 `C01` 先在 `jrt` `DeterministicSim` 跑通后再审） |

---

## 3. `libjenny_rt` 四层 12 组件总体架构与 `__jn_*` 原语边界

```mermaid
flowchart BT
    subgraph L0 ["Layer 0：最小核心底座 (jenny_rt_core —— 必选 · v0.2 M0.2.3 落地)"]
        C1["RT-01 基础对齐分配器 & 算术/边界故障桩\n(__jn_alloc / try_alloc / OOM / BAD_LENGTH / OOB)"]
        C2["RT-02 字符串与字面量池\n(ptr-8 RC头 / fmix32 非零 h32 / UTF-8 校验)"]
        C3["RT-03 16B 同构错误注册表与同步故障拆除引擎\n(__jn_error_registry / Cleanup 栈 / FAULT_DURING_TEARDOWN)"]
        C4["RT-04 三族类型描述符与多态分派\n(JnVTableHeader / 10槽 JnTypeDict / JnWitnessDict)"]
    end

    subgraph L1 ["Layer 1：同步多存储域组件 (jenny_rt_domains —— 按使用域裁剪 · v0.2 M0.2.3 落地)"]
        C5["RT-05 旁路可扩容帧栈 (local_arena)\n(new stack [n]T -> mut []T / BAD_LENGTH + OOM)"]
        C6["RT-06 全局分段 ArenaTable 与 BumpArena\n(owner_domain / 首块四借用表 / pending 延迟释放 / @safe 直访)"]
        C7["RT-07 代际 HandleTable 与 rcheck 稀疏侧表\n(handle(own) Deferred·Drained / 2P 四标签 borrow 守卫)"]
        C8["RT-08 双模式托管堆 GC 引擎 + 黄金事件流\n(KA·KB / 影子栈 + 复合根双链 / 两遍清扫 / rc_only 环检测)"]
    end

    subgraph L3S ["Layer 3-Sync：FFI 防火墙与同步宿主 PAL (jenny_rt_host_sync —— v0.3 M0.3.1 落地)"]
        C12S["RT-12a 契约自愈遥测 (v0.2) + RT-12b FFI 防火墙 / WCStr / 同步 OS PAL (v0.3)"]
    end

    subgraph L2_V04 ["Layer 2 & 3-Async：并发纤程与异步反应器 (jenny_rt_fiber —— v0.4 远期保留)"]
        C9["RT-09 纤程调度与异步帧"]
        C10["RT-10 同步锁 / 等待图 / AtomicShared"]
        C11["RT-11 分层时间轮与分相并行"]
        C12A["RT-12c epoll / io_uring / kqueue / IOCP"]
    end

    L0 --> L1
    L0 --> L3S
    L1 --> L3S
    L1 -.-> L2_V04
```

### 3.1 Layer 0：最小核心底座（`jenny_rt_core`，`M0.2.3` 必选）

| 组件 | 核心职责与权威不变量（对齐 `R02`/`R03`/`R04`/`R15`） | 关键 C99 导出原语 / 类型 |
| :--- | :--- | :--- |
| **`RT-01` 基础对齐分配器与内建故障入口** | • 提供 `8B`/`16B`/`32B`/`64B` 对齐堆内存分配与释放（`size == 0` 返回非空对齐哨兵 `(void*)align`，满足空切片 `ptr != NULL` 空位不变量，`free` 空操作）；<br>• 区分不可恢复分配（失败抛致命级 `OUT_OF_MEMORY`）与可恢复分配（返回 `NULL` 供 `v0.3` `try_reserve` 转 `AllocError`）；<br>• 提供统一算术/下标/尺寸检查冷路径桩（`INTEGER_OVERFLOW`、`DIVIDE_BY_ZERO`、`INDEX_OUT_OF_BOUNDS`、`BAD_LENGTH`，开发与发布构建始终开启，静态可证时由编译器省略）。 | `__jn_alloc(size, align)`<br>`__jn_try_alloc(size, align)`<br>`__jn_realloc(...)` / `__jn_free(...)`<br>`__jn_panic_oob(...)`<br>`__jn_panic_bad_length(...)`<br>`__jn_panic_arith(...)` |
| **`RT-02` 字符串与字面量池** | • 32/64 位统一强制首字节 `ptr` 8B 对齐，`ptr - 8` 存放 `{ rc: u32, hash_cache: u32 }`（字面量态 `rc = UINT32_MAX`）；<br>• **按构建图自动判定的单/多线程双档宏（`R-2 = A`）**：`JENNY_RT_SINGLE_THREADED = 1`（纯单线程构建下对 `R02 §3.2` 原子语义的等价实现）时编译为普通非原子增减（溢出 `>= 0x7FFFFFFFu` 撤回递增并抛可恢复级 `REFCOUNT_OVERFLOW`），`= 0`（含 `@export_c`/`extern("C") fn`/`staticlib`/`cdylib` 或 `v0.4` 并发）时自动编译为 C11 `_Atomic`；<br>• **非零全雪崩 32 位哈希归一化（`R02 §3.1/§3.2`，`v2.2` 随 `P-40` 同步）**：经 `__jn_str_hash32_nonzero` 对 UTF-8 字节序列计算 32 位 FNV-1a 后立即执行 `__jn_fmix32` 终混，**若结果为 `0` 强制归约为 `1u`** 写入 `hash_cache`，公开 `.hash()` 直接单条 32 位加载返回 `uint32_t`；<br>• RFC 3629 严格 UTF-8 校验（`from_utf8` / `from_utf8_lossy`，保前导 BOM）与码点边界检查；动态字面量池默认关闭（`= 1` 无锁哈希表，`= 0` 分片锁）。 | `jn_str_t` (`{ ptr, meta }`)<br>`__jn_str_alloc(len, is_ascii)`<br>`__jn_str_retain(s)` / `release(s)`<br>`__jn_str_hash32_nonzero(ptr, len) -> uint32_t`<br>`__jn_str_hash(s) -> uint32_t`<br>`__jn_str_from_utf8(...)`<br>`__jn_lit_create(...)` |
| **`RT-03` 同构错误注册表与同步故障拆除** | • `jn_error_t` 跨 32/64 位恒为 `16B { uint64_t code; int64_t payload; }`；`code` 按归一化包键散列（内建取 `"builtin.<Err>"`、`std` 取 `"std.<mod>.<Err>"`、本地包取相对正斜杠路径，零本机绝对路径）；<br>• 只读排序表 `__jn_error_registry[]` 支撑 `AnyError.message()` / `format()`（`": "` 连接）与 `ErrorNode` 尾循环链式析构；<br>• **故障发射集与二次故障升格（`D332` / `B3 K7` / 台账 [`G-59`](../../../ledger/spec_gap_ledger.md) `R-1 = A`）**：内建 `FaultCode` 全集 17 项均提供 `.name()` 映射；其中 `DOMAIN_SEALED_ACCESS` 受 `@tls static`/`FiberLocal` `E0109` 门禁归 `v0.4`、`EXCLUSIVE_VIOLATION` 仅由 `jrt` 发射，其余 **14 项**由 `libjenny_rt v1` 活跃发射（`FAULT_DURING_TEARDOWN` 与 `GC_CYCLE_LEAK_DETECTED` 随本案拍板在 `R15 §4` 翻转为 `现行`）；**在 `gcRelease` 归零级联析构或域退出第 2～7 步拆除期间（`in_teardown > 0`），若再次触发任何可恢复级故障，立即升格为致命级 `FAULT_DURING_TEARDOWN` 并中止进程**（`ErrorTrace` 与 `FiberScope`/锁中毒拆栈由 `JENNY_RT_ENABLE_FIBER` 门控留至 `v0.4`）。 | `jn_error_t` (`16B`)<br>`jn_cleanup_frame_t`<br>`__jn_err_format(err)`<br>`__jn_err_drop(err)`<br>`__jn_fault_fatal(code, ...)`<br>`__jn_fault_recoverable(code, ...)`<br>`__jn_fault_minor(code, ...)` |
| **`RT-04` 三族类型描述符与多态分派** | 严格对齐 [`R03` §2.2/§3.2](../../specs/reference/03_traits_and_generics.md)，拆分为职责正交的只读描述符（消除 `v1` 单表混杂）：<br>1. **`jn_vtable_hdr_t`**：`dyn Trait` / `mut dyn Trait` 虚表公共头（含 `type_id: u64`、`size`、`align`、`drop_fn`），支撑 `is Concrete(b)` $O(1)$ `type_id` 比较向下转型；<br>2. **`jn_type_dict_t`（十元组，槽 `0`–`9`）**：Debug/`@dynamic` 字典传递模式类型描述符（`type_id`、`size`、`align`、`copy_fn`、`drop_fn`、`retain_fn`、`release_fn`、`trace_fn`、`detach_fn`、`is_direct_gc`），配 `jn_witness_dict_t`（Trait 方法表）与 `uint32_t __ts_Tj`（类型集候选序号）；<br>3. **`jn_gc_type_desc_t`**（迁入 `RT-08` 按需链接）：供 `gc` 对象头 `type_idx` 索引的紧凑追踪/拆边描述符。 | `jn_vtable_hdr_t`<br>`jn_type_dict_t` (10 槽)<br>`jn_dyn_t` (`2P`) |

### 3.2 Layer 1：同步多存储域管理组件（`jenny_rt_domains`，`M0.2.3` 按使用域裁剪）

| 组件 | 核心职责与权威不变量（对齐 `R10`–`R13`、`P-35`、`P-38`、`S2.6`、`S2.7`） | 关键 C99 导出原语 / 类型 |
| :--- | :--- | :--- |
| **`RT-05` 旁路可扩容帧栈 (`local_arena`)** | • 服务 `new stack [n]T { fill: v } -> mut []T`（`P-38 Q1`）：64 位预留连续虚拟段按需提交物理页，32 位走分块栈链；<br>• **两类故障严格分流（`G-37`，废除 `STACK_ALLOC_FAILED`）**：`n < 0` 或超单次分配上限 / `n * sizeof(T)` 溢出报可恢复级 **`BAD_LENGTH`**；底层虚拟页/堆块分配失败报致命级 **`OUT_OF_MEMORY`**；<br>• 函数入口保存水位 `mark`，全部正常返回、错误 `?`/`raise` 与故障清理路径回拨 `mark`（`async` 挂起点回拨留 `v0.4`）。 | `__jn_stack_save() -> uintptr_t`<br>`__jn_stack_alloc(count, elem_sz, align)`<br>`__jn_stack_restore(mark)` |
| **`RT-06` 全局分段 `ArenaTable` 与 `BumpArena`** | 严格对齐 [`R11` §1–§6](../../specs/reference/11_arena_domain.md) 与 `compiler/runtime/arena_rt.ts`：<br>• **移动句柄 + 稳定首块头**：`BumpArena { JnArenaHeader* head; u32 idx; u32 gen; }`；首块头 `JnArenaHeader` 内嵌分块游标与**四张非原子活跃借用表**（`active_muts`、`active_reads`、`active_slice_reads`、`active_slice_muts` 字节区间双向求交）；<br>• **进程级全局分段表 `JnArenaTable`**：表项 `{ u64 owner_domain; u32 gen; u32 borrow; u32 pending; u32 prev_owned; u32 next_owned; JnArenaHeader* pending_head; }`，`gen` 达 `UINT32_MAX` 饱和退役（`!JENNY_RT_SINGLE_THREADED` 时段分配与全局空闲链带并发保护，域内借用表恒无锁）；<br>• **延迟释放取代旧 panic**：销毁 `BumpArena` 时 `gen++`；若 `borrow == 0` 立即释放全部分块，若 **`borrow > 0` 则置 `pending = 1` 延迟至最后一个借用退出时释放块**（绝不抛已退役的 `ARENA_BORROW_VIOLATION`）；<br>• **三轨冲突分流**：默认轨（`get`/`get_mut`/`set`）失效返 `ArenaError.Invalid`、冲突返 `ArenaError.Borrowed`；可选轨 `get_opt` 返 `null`；`@safe` 直访轨失效抛 **`ARENA_STALE_ACCESS`**、与活跃侧表冲突抛 **`RUNTIME_BORROW_VIOLATION`**。 | `BumpArena` / `JnArenaRef` (`16B`)<br>`JnArenaSliceRef` (`24B`)<br>`__jn_arena_new(cap)`<br>`__jn_arena_drop(arena)`<br>`__jn_arena_alloc(...)`<br>`__jn_arena_kr_enter/exit(...)`<br>`__jn_arena_safe_check(...)` |
| **`RT-07` 代际 `HandleTable` 与 `rcheck` 侧表** | 严格对齐 [`R12` §2.1–§2.2](../../specs/reference/12_handle_and_runtime_borrow.md)：<br>• 每域统一无锁 `HandleTable`（表项 `{ ptr, u32 gen, u32 type_id, u32 borrow, u8 state }`，`state ∈ {Free, Live, Deferred}`；以 `idx == UINT32_MAX` 编码 `null`，**`gen` 满 32 位达 `UINT32_MAX`（`0xFFFFFFFFu`）饱和退役**；`borrow` 为 `u32`：`0` 空闲、`1 .. 0xFFFFFFFEu` 活跃读者数、全 1 `0xFFFFFFFFu` 独占写者）；<br>• 主柄 `handle(own) T` 析构时若 `borrow != 0`，`gen++` 转 `Deferred` 并发轻微级 **`HANDLE_DESTROY_WITH_LIVE_GUARD`**（`--strict-handles` 升格失败），最后一个守卫归还时同步析构；域销毁进入 `Destroying → Drained`（期间 `new handle` 抛致命级 **`HANDLE_POOL_DESTROYING`**），表头保留至第 7 步；<br>• `borrow T` / `borrow(mut) T` 采用 `$2P$ { void* ptr; uintptr_t unlock_token; }` 四标签同构表示（栈计数槽 `0b00`、稀疏 Robin-Hood 侧表 `0b01`、句柄读 `0b10`、句柄写 `0b11`）；句柄与普通对象通道读者上限均为 `u32::MAX - 1`（`0xFFFFFFFEu`），再递增报 `BORROW_COUNT_OVERFLOW`。 | `jn_handle_t` (`8B`)<br>`jn_borrow_guard_t` (`2P`)<br>`__jn_handle_new(...)`<br>`__jn_handle_drop_owner(...)`<br>`__jn_handle_get / get_mut(...)`<br>`__jn_rcheck_acquire(...)`<br>`__jn_rcheck_assert_unborrowed(...)`<br>`__jn_borrow_guard_drop(...)` |
| **`RT-08` 双模式托管堆 GC 引擎** | 严格对齐 [`R13`](../../specs/reference/13_gc_and_managed_heap.md)、[`S2.6` 设计卡](../../../plan/archive/s2_6_lower_layer_design.md) 与 `B1`/`B2`/`B3` 形式化模型：<br>• **公共核**：`jn_gc_hdr_t`（`rc`、`type_idx`、`flags: MARKED|HAS_WEAK|DEAD|ACCESSED`）、按需弱侧表 `JnGcWeakTable`、`KA`（保活 `rc`）与 `KB`（访问侧表，写冲突报 `RUNTIME_BORROW_VIOLATION`）、显式 `destroy_queue` 迭代归零析构（析构期二次可恢复故障按 `D332` 升格致命级 **`FAULT_DURING_TEARDOWN`**）；<br>• **`cyclic` 模式**：消费 `backend/lower/` 同源产出的 `JnGcShadowFrame`（含 `__ret_slot` 与安全点前死槽置 `NULL`）、`JnGcCompositeRoot` 双向链表（`v0.2` 覆盖栈局部/形参/临时/栈闭包环境/`HandleTable`）与 `jn_gc_type_desc_t`（`trace_fn`/`detach_fn`），执行显式工作栈标记与两遍清扫（冻结白集失效弱项 → `detach_fn` 拆边 → 原生 teardown 逐对象置 `DEAD` 入 `pending_free`）及 7 步三层续点域退出；<br>• **`rc_only` 模式**：跳过第 2.2 步；Debug/Test 版保留 `debug_live_list` 在第 5 步跑 Tarjan SCC 报轻微级 **`GC_CYCLE_LEAK_DETECTED`**（`--strict-gc-cycles` 升格失败）后拆边清理；**Release 版 100% 物理裁除影子栈、复合根链与追踪器**。 | `jn_gc_hdr_t`<br>`JnGcShadowFrame`<br>`JnGcCompositeRoot`<br>`__jn_gc_alloc(type_idx, size)`<br>`__jn_gc_retain / release(ptr)`<br>`__jn_gc_guard_enter / exit(...)`<br>`__jn_gc_shadow_push / pop(...)`<br>`__jn_gc_comp_link / unlink(...)`<br>`__jn_gc_domain_teardown(...)` |

### 3.3 Layer 3-Sync（`v0.2` 遥测 + `v0.3` 同步 FFI 与 OS PAL）及 Layer 2（`v0.4` 远期保留）

- **`RT-12a`（契约违例结构化遥测，`v0.2` `M0.2.3` 落地）**：`__jn_contract_fail` 输出单行 JSON 契约违例事件并转入 `CONTRACT_VIOLATION` 故障处置，与 `jrt` 契约输出一致。
- **`RT-12b`（C FFI 边界防火墙与同步宿主 OS PAL，`v0.3` `M0.3.1` `FFI-4` 落地）**：实现 [`P-02 v3.2`](../../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) §6.2/§6.3/§7 要求的 `extern("C")` / `@export_c` 跨帧故障拦截（`FFI_BOUNDARY_FAULT`）、`last_os_error` 紧邻快照、外源 C 线程接入钩子 `jenny_rt_init` / `jenny_rt_thread_enter` / `exit`、Windows `jn_wcstr_scratch_t` 512B 栈内联 UTF-16LE 转换，以及服务 `std.{io,fs,net,time,env,process}` 的跨平台同步宿主 PAL（销项 `BG7`）。
- **`RT-09`～`11` & `RT-12c`（并发纤程与异步反应器，`v0.4` 远期保留）**：保持在 `RT-Vol.5`、`RT-Vol.6` 与 `RT-Vol.7` §2 作为远期草案备查，`M0.2.3` 与 `M0.3.1` 均不编译、不链接。

---

## 4. 编译期宏与按需物理裁剪矩阵（Zero-Bloat Build Matrix，7 项宏）

C99 后端根据全构建图的模块特性使用集、构建目标类型、`Tapestry.toml` `[build] gc_policy` 与 CLI 标志，自动生成构建头 `jenny_build_cfg.h` 并按需选择编译单元：

| 预处理器配置宏 | 取值范围与编译器机械判定规则 | 控制裁剪的代码与元数据 |
| :--- | :--- | :--- |
| `JENNY_RT_SINGLE_THREADED` | **`1`**（纯 Jenny `bin`/`test` 构建，且全构建图无 `@export_c`、无 `extern("C") fn` 回调、无 `jenny_rt_thread_enter`、无 `v0.4` 并发；`v0.2` 全量恒为 `1`） \| **`0`**（构建图出现上述任一项或目标为 `staticlib`/`cdylib`，以及 `v0.4` 并发构建时**由编译器自动强制置 `0`**，`R-2 = A`） | `= 1` 时 `String` `rc`/`hash_cache`、动态字面量池及全局 `JnArenaTable` 空闲槽位链采用单线程非原子实现；`= 0` 时这三处跨线程可达底座切换为 C11 `_Atomic`/并发锁（域绑定 `gc`/`handle`/`borrow` 始终保持单域无锁） |
| `JENNY_RT_ENABLE_FIBER` | **`0`**（`v0.2` 与 `v0.3` 恒为 `0`） \| **`1`**（`v0.4` 启用并发纤程时置 `1`） | `= 0` 时物理裁除 `RT-03` 定长 `ErrorTrace` 轨迹缓冲、`RT-05` 挂起点回拨及 `L2`/`L3-async`（`RT-09`～`11`、`RT-12c`）全部纤程调度、锁中毒拆栈与等待图代码 |
| `JENNY_RT_ENABLE_FRAME_STACK` | `0` \| `1`（全图出现 `new stack` 时置 `1`） | 物理裁除 `RT-05` `jn_frame_stack_t` 与虚拟页提交代码 |
| `JENNY_RT_ENABLE_ARENA` | `0` \| `1`（全图使用 `BumpArena` / `arena` 类型时置 `1`） | 物理裁除 `RT-06` 全局 `JnArenaTable` 与分块分配器 |
| `JENNY_RT_ENABLE_HANDLE` | `0` \| `1`（全图使用 `handle` / `borrow` / `rcheck` 时置 `1`） | 物理裁除 `RT-07` `HandleTable` 与 `rcheck` 稀疏哈希侧表 |
| `JENNY_RT_GC_MODE` | `0` (`NONE` / `forbid`) \| `1` (`RC_ONLY_RELEASE`) \| `2` (`RC_ONLY_DEBUG`) \| `3` (`CYCLIC`) | `= 0` 整块裁除 `RT-08`；`= 1` 裁除影子栈推弹、复合根双链、`trace_fn`/`detach_fn` 表与 `debug_live_list`；`= 2` 仅保留 `debug_live_list` 与 `trace_fn`/`detach_fn` 供第 5 步 SCC 环检出后清理；`= 3` 启用完整影子栈 + 双遍清扫 |
| `JENNY_RT_AUDIT_GC` / `JENNY_RT_GOLDEN_STREAM` | `0`（默认） \| `1`（`--gc-audit` / `--golden-events` 测试构建） | 开启安全点四项独立真值核验（对标 `S2.6` `gc_audit.ts`）与标准黄金事件流 NDJSON 输出（对标 `golden_stream.ts`），发布与常规构建恒为 `0` |

---

## 5. `jrt` ↔ `libjenny_rt` 双后端同构验证与黄金事件流协议（支撑 `C99-3`）

为兑现 [全局实施计划](../../../plan/next_full_implementation_plan.md) §4.2 `C99-3`“原生审计输出与 `jrt` 黄金事件流端到端自动差分，差异为 `0`”的准出门禁，正式将 `S2.6` 已在 [`compiler/runtime/golden_stream.ts`](../../../../compiler/runtime/golden_stream.ts) 落地的协议确立为双后端统一契约：

1. **零裸地址确定性标识（`C9` 合规）**：
   - 严禁在事件流或故障消息中输出任何 C 原生指针十六进制值；在开启 `JENNY_RT_GOLDEN_STREAM = 1` 时，每个 `gc` 对象、影子帧、复合根、守卫与弱表项按创建顺序分配确定性单调递增整数 `objId` / `frameId` / `rootId` / `guardId`（从 `1` 起算），保证同一单线程程序在 `jrt` 与 C99（Linux/Windows、32/64 位）下产出**逐字节可比对的同构 NDJSON 流**。
2. **统一的 `schema_version: 1` 13 类封闭事件（逐字对齐 [`GOLDEN_EVENT_KINDS`](../../../../compiler/runtime/golden_stream.ts)）**：
   - 流首行输出 `stream_header`（`{ schema_version: 1, kind: "stream_header", backend: "jrt" | "c99", unit, gc_policy }`），其后按单调 `seq`（从 `1` 起算）严格记录以下 **13 类**事件：
     - **托管堆生命周期与根/守卫事件（10 类，归属 `RT-08`）**：`gc_alloc`、`gc_retain`（`reason: "copy" | "upgrade" | "ka" | "other"`）、`gc_release`、`gc_dead`（`cause: "rc_zero" | "sweep"`）、`gc_weak`（`op: "create" | "invalidate" | "upgrade"`）、`gc_guard`（`op: "enter" | "upgrade" | "exit"`, `mode: "Read" | "Reserve" | "Write"`）、`gc_shadow`（`op: "push" | "set" | "pop"`）、`gc_comp_root`（`op: "link" | "unlink"`, `hostKind`）、`gc_safepoint_audit`、`gc_sweep`（`phase: "begin" | "detach" | "end"`）；
     - **非 `gc` 析构与诊断/域终结事件（3 类，跨 `RT-03` / `RT-07` / `RT-08` 共用）**：
       - **`drop_event`**：`{ seq, kind: "drop_event", what: string, type: string, site: string }`——记录非 `gc` 自定义 `drop` 钩子与原生资源清理动作；
       - **`diag_event`**：`{ seq, kind: "diag_event", level: "minor" | "fault" | "violation", code: string, site: string }`——统一承载轻微级诊断与运行期故障事件（含 `RT-08` 第 5 步环泄漏 `GC_CYCLE_LEAK_DETECTED`、`RT-07` `HANDLE_DESTROY_WITH_LIVE_GUARD`、`RT-03` 拆除二次故障 `FAULT_DURING_TEARDOWN` 等，不另立专用 `kind`）；
       - **`domain_end`**：`{ seq, kind: "domain_end", residualCount: number, leakedGuardCount: number, outcome: "pass" | "fail" | "fault" | "violation" }`——域退出收尾汇总。
3. **`jrt` 专属预言机与 C99 消毒器职责互补**：
   - `EXCLUSIVE_VIOLATION`（`P-38` 切片独占标签栈）按 `R15 §4` 明确仅为 `jrt` 参考预言机机制，C99 原生后端不维护切片标签栈、不发射该故障；
   - C99 原生后端在 `C99-3` 门禁中同步开启宿主编译器 **ASan + UBSan + LSan**，对物理内存越界、悬垂解引用、未对齐访存、有符号溢出与原生块泄漏做硬件/编译器级兜底验真。

---

## 6. 配套运行期设计专卷（`docs/design/specs/runtime/`）同步与分流清单

随本提案 `v2.1` 同批刷新 `RT-Vol.1`～`RT-Vol.7` 草案，使其与 `R01`–`R17` 及 `jrt` 基线 100% 一致：

| 专卷文件 | 本轮修订版本与核心对齐内容 | 适用里程碑 |
| :--- | :--- | :---: |
| [`01_allocator_and_string_rt.md`](../../specs/runtime/01_allocator_and_string_rt.md) | **`v1 → v2.2`**：`v2.1` 补齐按构建图自动判定的 `JENNY_RT_SINGLE_THREADED` 单线程等价优化开关（`R-2 = A`）、`RT-05` `new stack -> mut []T` 及 `BAD_LENGTH` / `OUT_OF_MEMORY` 双故障分流（删已退役 `STACK_ALLOC_FAILED`）；`v2.2`（2026-12-07 随 `P-40` 同步）升级为 `__jn_str_hash32_nonzero`（含 `__jn_fmix32` 缓存前终混、`0 → 1u`）并公开返回 `uint32_t` | **`v0.2` `M0.2.3`** (`C99-1`) |
| [`02_error_fault_and_telemetry_rt.md`](../../specs/runtime/02_error_fault_and_telemetry_rt.md) | **`v1 → v2.1`**：对齐 `R04 §1.1` 归一化包键散列、`JENNY_RT_ENABLE_FIBER` 门控 `ErrorTrace`/并发拆栈至 `v0.4`、对齐 `G-59`（`R-1 = A`）区分 `DOMAIN_SEALED_ACCESS`（`v0.4` 门控）与 14 项 C99 `v0.2` 活跃故障及 `D332`/`K7` `FAULT_DURING_TEARDOWN` 升格、拆分为三族描述符 | **`v0.2` `M0.2.3`** (`C99-0`/`1`) |
| [`03_arena_and_handle_rt.md`](../../specs/runtime/03_arena_and_handle_rt.md) | **`v1 → v2.1`**：重写 §1 `RT-06` 对齐 `R11`（可移动 `BumpArena`、首块头四张借用表、全局分段 `JnArenaTable`、`pending` 延迟释放、`ARENA_STALE_ACCESS`）；修正 §2 `RT-07` 对齐 `R12 §2.1–§2.2`（`gen` 满 `UINT32_MAX` 饱和退役、`uint32_t borrow` 全 1 表写者、上限 `u32::MAX - 1`）并清零旧卷名 | **`v0.2` `M0.2.3`** (`C99-1`) |
| [`04_gc_dual_mode_engine_rt.md`](../../specs/runtime/04_gc_dual_mode_engine_rt.md) | **`v2 → v2.2`**：统一采用 `JENNY_RT_GC_MODE`（`0`～`3`，移除旧 `JENNY_GC_POLICY_RC_ONLY` + `NDEBUG`），补入 `D332`/`B3 K7` `FAULT_DURING_TEARDOWN` 升格，对接 `S2.6` `backend/lower/` 与 `golden_stream.ts` 真实 13 类事件（含 `drop_event`/`diag_event`），清零旧卷名 | **`v0.2` `M0.2.3`** (`C99-1`/`3`) |
| [`07_ffi_firewall_and_os_pal_rt.md`](../../specs/runtime/07_ffi_firewall_and_os_pal_rt.md) | **`v1.1 → v1.2`**：维持分期草案（§1 防火墙与 §3 `WCStr` 随 `v0.3` `FFI-4` 对齐 `P-02 v3.2` 落地；§2 异步反应器归 `v0.4`），清理正文旧卷名引用 | `v0.3` `M0.3.1` / `v0.4` |
| [`05_fiber_scheduler_and_teardown_rt.md`](../../specs/runtime/05_fiber_scheduler_and_teardown_rt.md)<br>[`06_sync_waitgraph_and_lockfree_rt.md`](../../specs/runtime/06_sync_waitgraph_and_lockfree_rt.md) | **`v1 → v1.1`**：标明 **`v0.4` 远期架构草案（不入 `M0.2.3` 评审拍板范围）**，清理正文链接旧卷名文字 | `v0.4` |

---

## 7. 落地拆分与回测反查

1. **对接 `M0.2.3` 四子阶段拆分**：
   - **`C99-0`**：落地 [`P-01 §4`](./target_abi_and_32_64_layout_proposal.md#4-调用约定分层jenny-内部-abi-vs-宿主-c-abi)（内部参数/返回 ABI 与 `T ! E` 联合体生成）、`RT-04`（`JnTypeDict` 10 槽与 `JnVTableHeader` C 结构体）及 `_Static_assert` 32/64 位布局核验套件；
   - **`C99-1`**：按本提案 §3–§5 及 `RT-Vol.1`～`04` 实现 `compiler/runtime/c99/` 下的单线程同步 `libjenny_rt v1`（`rt_core.{h,c}`、`rt_stack.{h,c}`、`rt_arena.{h,c}`、`rt_handle.{h,c}`、`rt_gc.{h,c}`、`rt_golden.{h,c}`）及独立 C 单元测试；
   - **`C99-2`**：实现 `compiler/src/backend/c99/` 代码生成器与 `jenny build` / `jenny test --backend=c99`（复用 `backend/lower/` 与 `jenny_build_cfg.h` 裁剪宏）；
   - **`C99-3`**：全量已放开同步 `spec_corpus`、35 号公理语料、`B1`/`B2`/`B3` 形式化轨迹向量与 `seed_10` 开启 ASan/UBSan/LSan 跑 `jrt ↔ C99` 黄金事件流端到端差分。
2. **回测反查（[`regression_catalog.md`](../../specs/tests/regression_catalog.md)）**：覆盖公理 `A1`–`A16` 全同步分支（重点：`A4`/`A9`/`A11`/`A15` Arena 全局表与延迟释放、`A10`/`A16` GC 双遍清扫与引用计数溢出撤回、`A13-R` `M5` 8 条域退出拆除续点与 `FAULT_DURING_TEARDOWN`）；关联套件 `E9`、`E14`、`E16`、`E18`、`E43`、`E44`、`E46`。
3. **现行规范卷同步触点（遵照铁律 3 拍板前不提前修改现行章）**：按用户裁定 **`R-1 = A`**（台账 [`G-59`](../../../ledger/spec_gap_ledger.md)），待本提案经定点复核整案拍板时，同批将 [`R15` §4](../../specs/reference/15_diagnostics_registry.md) L246 `FAULT_DURING_TEARDOWN` 与 L248 `GC_CYCLE_LEAK_DETECTED` 的状态列由 `vnext` 翻转为 **`现行`**（L247 `DOMAIN_SEALED_ACCESS` 维持 `vnext` 归 `v0.4`），运行 `diag-sync` 并关闭 `G-59`。

---

## 8. 集中待裁定项（`P12-Q1`～`Q7`，连同 `P-01 v2.2 §4` 一并提请复核与拍板）

| 编号 | 议题 | 选项对比 | 推荐方案 |
| :---: | :--- | :--- | :--- |
| **`P12-Q1`** | 本轮 `C99-0` 前评审拍板的冻结范围 | **A. 仅拍板冻结同步底座（`P-12 v2.1` 总纲 + `RT-Vol.1`～`04` + `P-01 v2.2 §4`，并同批按 `G-59` 翻转 `R15 §4` 两项故障状态）**，将 `RT-Vol.5`～`06` 与异步反应器显式留至 `v0.4` 经 `jrt` 推熟后再审；**B. 现在同时评审冻结 `RT-Vol.5`～`07` 全量并发 ABI** | **推荐 A**：严格遵守“先经 `jrt` 验真规范再落 C99”铁律，避免未验证的并发帧假设拖慢或误导 `M0.2.3` |
| **`P12-Q2`** | 单线程同步运行时与外部多线程接入的 `JENNY_RT_SINGLE_THREADED` 切换规则（已含用户裁定 `R-2 = A`） | **A. 引入 `JENNY_RT_SINGLE_THREADED` 宏并由编译器按构建图机械失败关闭判定**：纯 Jenny `bin`/`test` 且全图无 `@export_c`/`extern("C") fn`/`jenny_rt_thread_enter`/`v0.4` 并发时置 `= 1`（`String` `rc`/`hash_cache`、字面量池、`JnArenaTable` 空闲链走单线程非原子等价实现）；一旦出现任一上述项或目标为 `staticlib`/`cdylib` 自动强制置 `= 0` 切 C11 `_Atomic`/并发保护（`gc`/`handle`/`borrow` 恒保持单域无锁）；**B. 从 `v0.2` 起全场景无条件使用 `_Atomic` 与读写锁** | **推荐 A（`R-2 = A` 已确认）**：零手动开关隐患，单线程程序免除原子栅栏开销，同时严守跨线程安全边界 |
| **`P12-Q3`** | `libjenny_rt` 的物理分发与构建集成方式（`M0.2.3` 首版） | **A. 纯净 C99/C11 源码级按需编译 + 内容哈希缓存静态库（`.a`/`.lib`）**：按 `jenny_build_cfg.h` 裁剪组合在 `.jenny-cache/rt/<cfg_hash>/` 编译缓存静态库供链接；**B. 预先发布几十种宏组合的二进制库矩阵** | **推荐 A**：跨平台零预编译包体积负担，Clang / GCC / MSVC 开箱即编且增量缓存极快 |
| **`P12-Q4`** | C99 后端可恢复级故障拆栈机制（`v0.2` 同步子集） | **A. 显式作用域清理帧链（`jn_cleanup_frame_t*`）+ 测试隔离边界 `setjmp`/`longjmp`**：`main` 默认 `panic = abort` 直接打印诊断退出；`jenny test --backend=c99` 在单测入口设 `setjmp` 锚点，故障时沿 `cleanup_top` LIFO 执行局部 `drop`/解锁并进入域退出第 2～7 步（期间二次故障即升格 `FAULT_DURING_TEARDOWN` `abort`）；**B. 依赖宿主 C++ `.eh_frame` / Windows SEH 异常表** | **推荐 A**：100% 纯标准 C99 可移植，无跨平台 ABI 脆弱性，且与 `v0.4` 无栈异步帧清理天然衔接 |
| **`P12-Q5`** | `T ! E` 在成功类型 `sizeof(T) > 8` 或 `alignof(T) > 8` 时的 C99 返回表示（联动 [`P-01 §4.1`](./target_abi_and_32_64_layout_proposal.md#41-jenny-内部调用约定jenny-internal-c99-lowering-abi)） | **A. 直接映射为对齐 [`R02` / `evalResultLayout`](../../../../compiler/src/sema/type_id.ts) 的标准 C99 值结构体 `struct { uint64_t code; union { T ok; int64_t err_payload; } u; }` 按值返回**（`sizeof(T) <= 8 && alignof(T) <= 8` 时为固定 16B align 8B 值结构体，物理返回方式由目标平台宿主 C ABI 决定［SysV/AAPCS64 双寄存器返回为目标值待实测，Win64/i686 经隐藏返回槽返回］；`> 8B` 时同样按值返回复用宿主 C 编译器原生 sret / RVO，且与 `sizeof<T ! E>()` 100% 同构）；**B. 拆成返回 `jn_error_t` + 手工追加尾置 `T* out_ok` 指针形参** | **推荐 A**：值表示与内存槽表示完全统一（泛型 `Result`、局部变量 `val r: T ! E = f()` 零拆装转换），宿主 Clang/GCC `-O2` 自动走隐藏返回槽 RVO |
| **`P12-Q6`** | [`R08` §2.6](../../specs/reference/08_ownership_and_borrowing.md) 落点为“被调方副本”的大尺寸只读形参（非泛型声明位上的 `TrivialCopy` / 纯视图记录且 `sizeof(T) > 2P`）的 C99 传参约定（联动 [`P-01 §4.1`](./target_abi_and_32_64_layout_proposal.md#41-jenny-内部调用约定jenny-internal-c99-lowering-abi)） | **A. 先按 `R08 §2.6` 落点分流：凡落点为“调用方位置”者（`UniqueMove`/`SharedValue` 聚合如 `16B` `struct S { buf: [8]u8, h: heap i64 }`、`Vec<U>`、`SlotBuf<U>`、`InlineBuf<U, N>`，以及泛型只读形参 `x: T`）不论尺寸一律传 `const T*`（裸 `String` 按 `2P` 值、裸 `heap`/`gc` 按指针值）；在此前提下，对落点为“被调方副本”且 `sizeof(T) > 2P` 的大尺寸平凡类型（如 `[64]u8`、大型 `@repr(C)` 结构体、`ArenaSliceRef` `24B`）传 `const T*`（`<= 2P` 平凡值/视图按值传）**；**B. 落点为“被调方副本”者不论大小全部按 C 值结构体拷贝传参** | **推荐 A**：严格守恒 `R08 §2.6` / `R09 §3.3` 视图返回安全，同时借由 `A5` 冻结与 `KB` 访问独占（`B.0` 已核实）省去 `> 2P` 大数组/平凡结构体的栈拷贝 |
| **`P12-Q7`** | `C99-3` 双后端黄金事件流对账粒度 | **A. 直接复用 `S2.6` 已冻结的 `golden_stream` `schema_version: 1`（13 类零裸地址 NDJSON 事件，含 `drop_event` 与 `diag_event`）**，在 `C99-1` 实现同构发射器（`JENNY_RT_GOLDEN_STREAM`），`C99-3` 对同一用例校验 `jrt` 与 C99 的事件序列逐条恒等；**B. 仅比对进程退出码与标准输出文本** | **推荐 A**：退出码相同可能掩盖“RC 漏减靠域退出兜底回收”或“析构次序颠倒”，逐事件差分能一击检出任何细微生命周期偏差 |


### 8.1 拍板结论（2026-12-06）

用户于 2026-12-06 拍板（经 `claude-acceptance` 定点复核通过后直接向复核线确认）：

| 编号 | 结论 |
| :---: | :--- |
| `R-1` | **A**：`R15 §4` 的 `FAULT_DURING_TEARDOWN`、`GC_CYCLE_LEAK_DETECTED` 状态改为现行，`DOMAIN_SEALED_ACCESS` 保持 `vnext`（`v0.4` 门控）；已随本次拍板同批落盘并关闭台账 `G-59` |
| `R-2` | **A**：`JENNY_RT_SINGLE_THREADED` 由编译器按构建图判定，出现外部线程接入可能时强制置 `0` |
| `P12-Q1` | **A**：本轮只冻结同步底座（本提案总纲、`RT-Vol.1`～`04`、`P-01 v2.2` §4）；`RT-Vol.5`～`06` 与异步反应器留 `v0.4`，`RT-Vol.7` 随 `v0.3` `FFI-4` 再审 |
| `P12-Q2` | **A**：同 `R-2` |
| `P12-Q3` | **A**：C99/C11 源码按 `jenny_build_cfg.h` 按需编译，按配置哈希缓存静态库 |
| `P12-Q4` | **A**：显式作用域清理帧链；`main` 按 `panic = abort` 终止，`jenny test --backend=c99` 以 `setjmp` / `longjmp` 作测试隔离边界 |
| `P12-Q5` | **A**：`T ! E` 生成与 `evalResultLayout` 同构的 C99 值结构体按值返回，物理返回方式由宿主 C ABI 决定 |
| `P12-Q6` | **A**：按 `R08 §2.6` 落点分流；调用方位置不论尺寸传址，被调方副本 `> 2P` 传 `const T*` |
| `P12-Q7` | **A**：`C99-3` 复用 `golden_stream.ts` `schema_version: 1` 的 13 类事件逐条差分 |

---

## 附录 A：`v1 → v2` 全面复盘与修订对账表（2026-12-06）

| # | `v1`（2026-10-30）过时点或缺口 | `v2`（2026-12-06）修订处置 |
| :-: | :--- | :--- |
| 1 | 链接与术语仍指向已移除的 `core/`、`surface/`、`next/` 旧卷 | 全文与 `RT-Vol.1`～`04`、`runtime/README.md` 统一更新为净版正式章 `R01`–`R17` 与候选卷 `C01`–`C02` |
| 2 | 未区分 `v0.2` 同步 C99、`v0.3` 同步 FFI/PAL 与 `v0.4` 并发纤程三阶段边界 | §2.2、§3、§6 明确切分 `libjenny_rt v1`（`v0.2` `L0+L1`）→ `v1.1`（`v0.3` `L3-sync`）→ `v2`（`v0.4` `L2+L3-async`），锁死本轮只冻结同步底座 |
| 3 | `RT-06` Arena 仍写每载体 8B 表项且销毁时抛已退役的 `ARENA_BORROW_VIOLATION` | §3.2 与 `RT-Vol.3` §1 全面重写对齐 `R11`：进程级全局分段 `JnArenaTable`（`owner_domain` + 侵入式双链）、`JnArenaHeader` 四张借用表（含 `P-38` `active_slice_muts`）、`borrow > 0` 置 `pending = 1` 延迟释放、`@safe` 直访 `ARENA_STALE_ACCESS` |
| 4 | `RT-05` 帧栈与故障表仍写已退役的 `STACK_ALLOC_FAILED` 与旧名 `W_RT_GC_CYCLE` | §3.2、`RT-Vol.1` §3、`RT-Vol.2` §2.1 对齐 `G-37`（`BAD_LENGTH` + `OUT_OF_MEMORY`）、`new stack -> mut []T` 与 `GC_CYCLE_LEAK_DETECTED` |
| 5 | 缺少拆除期二次可恢复故障升格规则（`D332` / `B3 K7`）与 `P-38` `EXCLUSIVE_VIOLATION` 后端归属 | §3.1 `RT-03`、§3.2 `RT-08`、§5、`RT-Vol.2` §2、`RT-Vol.4` §2.2/§4 补齐 `in_teardown` 二次故障立即升格致命级 `FAULT_DURING_TEARDOWN`，并注明 `EXCLUSIVE_VIOLATION` 仅由 `jrt` 发射 |
| 6 | `RT-04` 单一 `jn_type_desc_t` 与 `R03 §3.2` 10 槽 `JnTypeDict` 及 `S2.6` `JnGcTypeDesc` 脱节 | §3.1 `RT-04` 与 `RT-Vol.2` §3.1 重构为正交三族描述符（`JnVTableHeader` + 10 槽 `JnTypeDict`/`JnWitnessDict`/`__ts_Tj` + `JnGcTypeDesc`） |
| 7 | `RT-02` 字符串缺 `h32 == 0 → 1u` 非零哈希归一化，且单线程构建强绑原子/读写锁 | §3.1 `RT-02`、§4 与 `RT-Vol.1` §2 补入非零 FNV-1a 归一化与 `JENNY_RT_SINGLE_THREADED` 裁剪宏 |
| 8 | 未接入 `S2.6` 共用降级层 `backend/lower/` 与 `golden_stream` 对账协议，未联动 `P-01 §4` | §5、`RT-Vol.4` §5 正式确立 `schema_version: 1` 13 类黄金事件流协议；§8 `P12-Q1`～`Q7` 集中列出全部架构与 `P-01 §4` 调用约定裁定项 |

---

## 附录 B：独立评审（claude-acceptance，2026-12-06）

> 评审对象：`5bf335e5`（`P-12 v2`、`P-01 v2.1` §4、`RT-Vol.1`～`04`）。**结论：暂不能拍板。Blocker 1 项、Major 3 项、Minor 4 项；修订到 `v2.1` 后复核。** 任务日志 §2 的六项检查（`grammar`/`diag`/`attr`/`builtin-check`、`spec_audit`、`docs_audit --all`）复核线在 `b9e1d075` 上重跑，退出码均为 `0`，属实。

### B.0 核对属实的部分

- 故障名：`STACK_ALLOC_FAILED`、`ARENA_BORROW_VIOLATION` 已退役，`BAD_LENGTH` / `OUT_OF_MEMORY` 分流，`EXCLUSIVE_VIOLATION` 仅由 `jrt` 发射，均与 `R15 §4` 一致。
- `RT-06`：`JnArenaEntry` 字段（`owner_domain`、`gen`、`borrow`、`pending`、双链、`pending_head`）、四张借用表、`ARENA_STALE_ACCESS` 校验式，与 `R11 §3.2`、§4 逐项一致。
- `RT-02`：`ptr - 8` 头、`h32 == 0 → 1`、`h32.as<u64>()` 零扩展，与 `R02 §3.1`/§3.2 一致。
- `RT-04`：`JnTypeDict` 十槽的名称与顺序与 `R03 §3.2` 一致；`jn_gc_hdr_t` 四个标志位与 `R13 §2.1` 一致。
- `P12-Q5`：`{ uint64_t code; union { T ok; int64_t err_payload; } }` 与 `type_id.ts` `evalResultLayout`（`alignUp(alignUp(8, a) + max(size, 8), a)`）同构。
- `P12-Q6` 的别名安全前提：只读实参取自 `gc` 对象字段、被调方经另一 `gc` 引用写同一对象时，`jrt` 报 `RUNTIME_BORROW_VIOLATION`（复核线实测），所以对按副本落点的大值传 `const T*` 不会让被调方看到不同的值。
- 形式化模型 `GcRcGuard.tla`、`GcTeardownK7.tla`、`GcCycleAudit.lean` 均存在。

### B.1 Blocker：`P-01 v2.1` §4.1 按尺寸选择传值或传址，与 `R08 §2.6` 形参落点表冲突，会让合法程序产生悬垂视图

`P-01 v2.1` §4.1 第 2 条规定：只读形参 `sizeof(T) <= 2P` 一律按值传 `T x`，`> 2P` 才传 `const T*`。但 `R08 §2.6` 的落点不按尺寸决定：**默认只读的 `UniqueMove` 值、须保持地址的类型、泛型默认只读形参，落点都是“调用方位置”**，从这类形参派生的视图可以流出函数（`R09 §3.3`）。复核线实测：

```jenny
struct S { buf: [8]u8, h: heap i64 }          // UniqueMove，sizeof(S) == 16 == 2P
fn head(s: S) -> []u8 { return s.buf.as_slice() }
fn main() -> void {
  val s: S = S { buf: [1, 2, 3, 4, 5, 6, 7, 8], h: new heap 5 }
  val v: []u8 = head(s)
  assert(v[0] == 1)
  assert(sizeof<S>().as<i64>() == 16)
}
```

`check` 0 诊断，`jrt` 运行通过。按 `v2.1` 的规则，`S` 只有 `2P`，按值传进 `head`，返回的切片指向被调方栈上的副本，`head` 返回后即悬垂。泛型函数单态化后，形参是小尺寸 `UniqueMove` 时情况相同。

**修法**：C99 映射以 `R08 §2.6` 的落点为主键，尺寸只用来决定“被调方副本”落点的传法：
1. 落点为“调用方位置”（`UniqueMove` 只读值、须保持地址的类型、泛型只读形参、`mut`）→ 不论大小，一律传址（只读传 `const T*`）；`String` 按 `R08` 明文例外，按 16B 值传入；
2. 落点为“被调方副本”（`TrivialCopy`、纯视图记录）→ `<= 2P` 按值，`> 2P` 可传 `const T*`（即 `P12-Q6`，前提见 B.0）；
3. `P12-Q6` 的选项描述同步改写，表格中的 `Vec<U>`、`SlotBuf<U>` 属于第 1 类，不是尺寸规则的例子。

### B.2 Major：黄金事件流的 13 类事件写错了

§5 第 2 条与 `RT-Vol.4` §5 列出的事件含 `gc_cycle_leak`、`domain_teardown_step`，但 `compiler/runtime/golden_stream.ts` 冻结的 `schema_version: 1` 中没有这两类，实际的 13 类是 `gc_alloc`、`gc_retain`、`gc_release`、`gc_dead`、`gc_weak`、`gc_guard`、`gc_shadow`、`gc_comp_root`、`gc_safepoint_audit`、`gc_sweep`、**`drop_event`**、**`diag_event`**、`domain_end`（环泄漏与拆除期故障经 `diag_event` 输出）。这是 `C99-3` 的差分契约，C99 按提案实现会与 `jrt` 的事件流在结构上就对不上。

**修法**：两处都照 `golden_stream.ts` 改为实际的事件名，并写明 `drop_event`（非 `gc` 析构）、`diag_event`（`minor` / `fault` 级诊断）的字段，因为 C99 的 `RT-03`、`RT-07` 也要发射这两类。

### B.3 Major：GC 模式宏在总纲与专卷之间不一致，宏表也不完整

§4 规定 `JENNY_RT_GC_MODE`（`0`～`3`），`RT-Vol.2` §3.1 也用它；但 `RT-Vol.4` §1、§2.1 仍用旧宏 `JENNY_GC_POLICY_RC_ONLY` 加 `NDEBUG` 组合来区分模式。另外 `RT-Vol.2`、§3.1 `RT-03` 用到的 `JENNY_RT_ENABLE_FIBER` 不在 §4 宏表（“6 项宏”）中。两卷都要在本轮冻结，`C99-1` 实现者会拿到两套开关。

**修法**：`RT-Vol.4` 改用 `JENNY_RT_GC_MODE`，删除 `NDEBUG` 组合；§4 宏表补上 `JENNY_RT_ENABLE_FIBER`（写明 `v0.2`/`v0.3` 恒为 `0`）。

### B.4 Major：`JENNY_RT_SINGLE_THREADED` 在 `v0.3` 的取值规则无法判定，与 `R02 §3.2` 的关系也没写

`R02 §3.2` 规定 `String` 的 `rc` 增减是原子操作、`hash_cache` 是 relaxed 原子读写，`String` 因此满足 `Send ∧ Sync`。`v0.2` 只有一个线程，用非原子读写在可观察行为上等价，作为实现优化可以接受，但提案要写明这一点。问题出在 `v0.3`：§4 规定“含 `@export_c` 多线程宿主时显式置 `0`”。编译器无法知道宿主是否多线程，而 `P-02 v3.2` 提供的 `jenny_rt_thread_enter` 正是给外部线程接入用的。默认值 `= 1` 时，两个 C 线程调用导出函数共享同一个 `String`，就会对 `rc` 产生数据竞争，属于未定义行为。

**修法**：(a) 由编译器按构建图决定：只要出现 `@export_c`、外部回调或线程接入钩子，就强制置 `0`；或 (b) `v0.3` 起默认置 `0`，只允许纯 Jenny 入口的程序置 `1`。另外在 §2.1 C 段写明“`= 1` 是 `R02 §3.2` 原子语义在单线程下的等价实现”。

### B.5 Minor

1. **`T ! E` 的寄存器说法与平台 ABI 不符**：`P-01 v2.1` §4.1 第 4 条与 `P12-Q5` 说 `sizeof(T) <= 8` 时“固定 16B 双寄存器返回”。但 Windows x64 对超过 8B 的聚合体经隐藏指针返回，`i686 cdecl` 也经内存返回，与同一提案 §4.2 的表述自相矛盾。应改为“16B 值结构体，返回方式由目标平台 C ABI 决定”，寄存器收益写成目标值（待实测），与 `R04 §2.1` 的口径一致。
2. **`RT-07` 表项字段与 `R12` 不一致**：`R12 §2.2` 规定 `gen` 到 `u32::MAX` 才饱和退役，`RT-Vol.3` 却定义 `JN_HANDLE_GEN_SATURATED = 0xFFFFFFFE`，§3.2 `RT-07` 也写“`0xFFFFFFFEu` 退役”；§3.2 的 `i32 borrow` 装不下 `R12`/`R15` 规定的读者上限 `u32::MAX - 1`（`R12 §2.1`：全 1 表示写者），应为 `u32`。
3. **故障名登记状态与本提案的冻结范围冲突**：`FAULT_DURING_TEARDOWN`、`GC_CYCLE_LEAK_DETECTED` 在 `R15 §4` 中仍标 `vnext`，但 `R04 §6.6` 是现行正文，`jrt` 也已实现（`D332` 已验收）。本提案把它们当作“`R15 §4` 现行故障名”冻结进 `v0.2`。这属于规范之间的矛盾，应登记台账，请用户裁定 `R15` 的状态是否改为“现行”，不在提案里自行择一。
4. **旧卷名残留**：附录 A 第 1 条和任务日志称已统一清理 `core/`、`next/` 旧名，但 `RT-Vol.3`（§2、§3 多处 `next/05`、`next/03 §12`）、`RT-Vol.4`（§1～§4 多处 `next/03`、`core/05`）、`RT-Vol.5`～`07` 的正文与链接文字仍是旧卷名（链接目标已更新，所以 `docs_audit` 没报）。

### B.6 修订要求

`v2.1` 须闭合 B.1～B.4，Minor 逐条处理或说明理由，并附逐项对账表；B.5 第 3 条先登记台账、请用户裁定。复核线届时做定点复核，届时 `P12-Q1`～`Q7` 再交用户拍板。

---

## 附录 C：`v2.1` 独立评审修订对账与用户裁定记录（2026-12-06）

### C.1 规范矛盾与架构取舍项的用户裁定结论（2026-12-06）

按附录 B.6 与 `AGENTS.md` 铁律 1，将涉及规范冲突与构建期取舍的两项单独呈报用户，用户于 **2026-12-06 确认均按选项 `A` 定案**：

| 裁定号 | 关联评审项 / 台账 | 用户裁定结论（2026-12-06） |
| :---: | :---: | :--- |
| **`R-1`** | `B.5 #3` / 台账 [`G-59`](../../../ledger/spec_gap_ledger.md) | **选 A**：确认 `R04 §6.5–§6.6` 与 `R13 §10–§11` 现行正文中已生效并在 `jrt`（`S2.7` / `D332`）验收的 **`FAULT_DURING_TEARDOWN`** 与 **`GC_CYCLE_LEAK_DETECTED`** 属 `v0.2` 现行故障，`R15 §4` 仍标 `vnext` 系 `S2.8-Z` 升格时漏翻；同段 `DOMAIN_SEALED_ACCESS` 仅由 `v0.4` `@tls static` / `FiberLocal` 触发（现行受 `E0109` 门禁），维持 `vnext` 自洽。遵照铁律 3 拍板前不提前改动 `R15`，待 `P-12` 定点复核整案拍板时同批翻转 `R15 §4` 该两行状态为 `现行` 并运行 `diag-sync` 关闭 `G-59`；`P-12 v2.1` 与 `RT-Vol.2` 同步将 `DOMAIN_SEALED_ACCESS` 标明为 `v0.4` 门控项。 |
| **`R-2`** | `B.4` Major（联动 `P12-Q2`） | **选 A（评审修法 `(a)`）**：**由编译器按全构建图自动失败关闭判定 `JENNY_RT_SINGLE_THREADED`**——仅当构建目标为纯 Jenny 可执行程序（`bin`/`test`）且全图**不含**任何 `@export_c`、`extern("C") fn` 外部回调、`jenny_rt_thread_enter` 或 `v0.4` 并发特性时置 `= 1`（并在 §2.1 C 明文写明这是 `R02 §3.2` 原子语义在单线程执行下的不可观测等价优化）；一旦全图出现任一上述项或构建目标为 `staticlib`/`cdylib`，编译器自动强制置 `= 0`，将规范允许跨线程触及的三处共享底座（`String` `rc`/`hash_cache`、动态字面量池、进程级全局 `JnArenaTable` 空闲槽位链）切为 C11 `_Atomic`/并发保护，而域绑定存储（`gc`、`handle`、`borrow`、`Arena` 借用表）始终维持单域无锁非原子，严守 Jenny 线程模型。 |

### C.2 附录 B 全项修订对账表（Blocker 1 + Major 3 + Minor 4 全闭环）

| 评审项 | 级别 | 附录 B 问题描述 | `v2.1` 具体处置位置与闭环结果 |
| :---: | :---: | :--- | :--- |
| **`B.1`** | Blocker | `P-01 v2.1` §4.1 按尺寸切分只读传参违反 `R08 §2.6` 形参落点表，`<= 2P` 的 `UniqueMove` / `SharedValue` 结构体（如 `16B` `struct S { buf: [8]u8, h: heap i64 }`）或单态化泛型只读形参按值传入会导致返回切片悬垂 | 在 [`P-01 v2.2`](./target_abi_and_32_64_layout_proposal.md) §4.1 第 2 条与本文 §8 `P12-Q6` 全面重写传参规则：**以 `R08 §2.6` 形参落点表（与检查器 `placeCanEscape` 1:1 同构）为主键**——① 落点为“调用方位置”者（`UniqueMove` / `SharedValue` 聚合、泛型只读形参 `x: T`、`mut`）不论 `sizeof(T)` 大小一律传址（只读传 `const T*`；裸 `String` 按 `2P` 值、裸 `heap`/`gc` 按指针值）；② 仅落点为“被调方副本”的非泛型 `TrivialCopy`/纯视图记录才按 `<= 2P` 传值、`> 2P` 传 `const T*`；`P12-Q6` 示例同步更正为 `[64]u8`、大型 `@repr(C)` 结构体与 `ArenaSliceRef`（移出归属第 1 类的 `Vec`/`SlotBuf`）。 |
| **`B.2`** | Major | §5 第 2 条与 `RT-Vol.4` §5 误写不存在的 `gc_cycle_leak`、`domain_teardown_step`，漏了 `golden_stream.ts` 冻结的 `drop_event` 与 `diag_event` | 在本文 §5 第 2 条、§8 `P12-Q7` 与 [`RT-Vol.4`](../../specs/runtime/04_gc_dual_mode_engine_rt.md) §5 第 2 条逐字对齐 `compiler/runtime/golden_stream.ts` `GOLDEN_EVENT_KINDS` 真实 13 类事件，删除误写的两项，完整补齐 `drop_event`（`{ seq, kind, what, type, site }`）与 `diag_event`（`{ seq, kind, level, code, site }`，跨 `RT-03`/`RT-07`/`RT-08` 承载环泄漏与拆除二次故障）的字段契约。 |
| **`B.3`** | Major | `RT-Vol.4` §1、§2.1 仍用旧宏 `JENNY_GC_POLICY_RC_ONLY` + `NDEBUG` 组合，且 §4 宏表漏列 `JENNY_RT_ENABLE_FIBER` | 在 [`RT-Vol.4`](../../specs/runtime/04_gc_dual_mode_engine_rt.md) §1、§2.1 全面替换为 `JENNY_RT_GC_MODE`（`0`～`3`，`#if JENNY_RT_GC_MODE >= 2` 控制 `debug_prev`/`debug_next`），彻底删除 `JENNY_GC_POLICY_RC_ONLY` 与 `NDEBUG` 组合；在本文 §4 宏表补入 `JENNY_RT_ENABLE_FIBER`（`v0.2`/`v0.3` 恒为 `0`，共 7 项宏）。 |
| **`B.4`** | Major | `JENNY_RT_SINGLE_THREADED` 在 `v0.3` 无法靠猜测宿主是否多线程判定，且未写明与 `R02 §3.2` 原子 `String` 语义的关系 | 按用户裁定 `R-2 = A`，在 §2.1 C、§3.1 `RT-02`、§3.2 `RT-06`、§4、§8 `P12-Q2` 及 [`RT-Vol.1`](../../specs/runtime/01_allocator_and_string_rt.md) §2.1/§2.4、[`RT-Vol.3`](../../specs/runtime/03_arena_and_handle_rt.md) §1.1 写明编译器按构建图机械失败关闭判定规则，以及 `= 1` 对 `R02 §3.2` 单线程等价优化定位与三处跨线程底座保护范围。 |
| **`B.5 #1`** | Minor | `P-01` §4.1 第 4 条与 `P12-Q5` 称 `sizeof(T) <= 8` 时“固定 16B 双寄存器返回”，与 Windows x64 / `i686 cdecl` 宿主 C ABI 及 §4.2 自相矛盾 | 在 [`P-01 v2.2`](./target_abi_and_32_64_layout_proposal.md) §4.1 第 4 条与本文 §8 `P12-Q5` 改为“固定 16B（align 8B）值结构体按值返回，物理传递方式由目标平台宿主 C ABI 决定”，双寄存器收益标为目标值（待实测），与 `P-01` §4.2 及 `R04 §2.1` 一致。 |
| **`B.5 #2`** | Minor | `RT-07` 表项写 `gen` 达 `0xFFFFFFFEu` 退役且 `i32 borrow` 装不下读者上限 `u32::MAX - 1`，与 `R12 §2.1–§2.2` 不一致 | 在本文 §3.2 `RT-07` 与 [`RT-Vol.3`](../../specs/runtime/03_arena_and_handle_rt.md) §2.1 对齐 `R12 §2.1–§2.2`：`JN_HANDLE_GEN_SATURATED` 改为 `0xFFFFFFFFu`（`UINT32_MAX`，因空位编码在 `idx == UINT32_MAX`），`borrow` 改为 `uint32_t`（`0` 空闲、`1 .. 0xFFFFFFFEu` 读者数、`0xFFFFFFFFu` 全 1 表独占写者；析构期防重入由 `gen++` + `ptr = NULL` 自然保证，删 `INT32_MIN`）。 |
| **`B.5 #3`** | Minor / 冲突 | `FAULT_DURING_TEARDOWN` 与 `GC_CYCLE_LEAK_DETECTED` 在 `R15 §4` 仍标 `vnext`，而 `R04 §6.5–§6.6`/`R13` 与 `jrt` 已作为现行落地 | 已领号登记 [`G-59`](../../../ledger/spec_gap_ledger.md) 并获用户裁定 `R-1 = A`；在本文 §3.1 `RT-03`、§7 第 3 条、§8 `P12-Q1` 及 [`RT-Vol.2`](../../specs/runtime/02_error_fault_and_telemetry_rt.md) §2.1 明确区分 17 项 `FaultCode` 全集、`v0.4` 门控的 `DOMAIN_SEALED_ACCESS`、仅 `jrt` 的 `EXCLUSIVE_VIOLATION` 与 C99 `v0.2` 活跃发射的 14 项故障，拍板时同批翻转 `R15 §4` 两行并跑 `diag-sync`。 |
| **`B.5 #4`** | Minor | `RT-Vol.3`～`07` 及 `P-01` 正文与链接显示文本仍残留 `core/0x`、`next/0x` 旧卷名 | 已对 `RT-Vol.1`～`07`、`P-01 v2.2` 与 `P-12 v2.1` 执行正则全扫清零，全部旧卷名文字及对应节号（如 `next/03 §12 → R13 §10`、`next/03 §13 → R13 §11`）均已校准为 `R01`–`R17` / `C01`–`C02`。 |

---

## 附录 D：`v2.1` 定点复核（claude-acceptance，2026-12-06）

> 复核对象：`a7edabb2`（`P-12 v2.1`、`P-01 v2.2` §4、`RT-Vol.1`～`07`、台账 `G-59`）。**结论：附录 B 的 Blocker 1、Major 3、Minor 4 全部闭合，没有新发现，可以交用户对 `P12-Q1`～`Q7` 拍板。** 复核线在 `a4c39707` 上重跑六项检查（`grammar`/`diag`/`attr`/`builtin-check`、`spec_audit`、`docs_audit --all`），退出码均为 `0`；本轮没有改动 `reference/` 与 `compiler/`，符合铁律 3。

| 评审项 | 复核结果 |
| :---: | :--- |
| **B.1** | 已闭合。`P-01 v2.2` §4.1 第 2 条改为以 `R08 §2.6` 落点为主键：调用方位置（`mut`、非 `TrivialCopy` 聚合、泛型 / `Self` 只读形参）不论大小一律传址，`String`、`heap`、`gc` 按自身的指针值传入（派生视图指向堆上的目标，不指向副本），只有被调方副本才按 `2P` 区分传值和 `const T*`。复核线对照了 `borrow_cfg/types.ts` `placeCanEscape`（`mut` / `mut dyn` / 类型形参 / 关联投影 / `storageClass != "trivial"` 为真；切片和 `str` 属于 `trivial`），结论一致；附录 B.1 的探针 `S` 属于第一类，改为传址。`P12-Q6` 的示例已改成 `[64]u8`、`@repr(C)` 大结构体和 `ArenaSliceRef`。 |
| **B.2** | 已闭合。§5、`P12-Q7`、`RT-Vol.4` §5 的 13 类事件与 `golden_stream.ts` 一致；`drop_event` `{ seq, kind, what, type, site }`、`diag_event` `{ seq, kind, level, code, site }` 的字段与 `jrt.ts` 中的发射点一致。`runtime/` 下已没有 `gc_cycle_leak`、`domain_teardown_step`。 |
| **B.3** | 已闭合。`RT-Vol.4` 只用 `JENNY_RT_GC_MODE`，`JENNY_GC_POLICY_RC_ONLY` 与 `NDEBUG` 组合已删除；§4 宏表补上 `JENNY_RT_ENABLE_FIBER`，共 7 项。 |
| **B.4** | 已闭合。`JENNY_RT_SINGLE_THREADED` 改为编译器按构建图判定，默认失败关闭：出现 `@export_c`、`extern("C") fn` 回调、`jenny_rt_thread_enter`、`staticlib` / `cdylib` 或 `v0.4` 并发中任一项，都强制置 `0`。§2.1 C 写明 `= 1` 是 `R02 §3.2` 原子语义的单线程等价实现；需要原子保护的三处跨线程可达底座和保持单域非原子的存储都列清楚了。 |
| **B.5 #1** | 已闭合。`T ! E` 改为“16B 值结构体，返回方式由宿主 C ABI 决定”，双寄存器收益标为目标值（待实测），与 §4.2 一致。 |
| **B.5 #2** | 已闭合。`JN_HANDLE_GEN_SATURATED = 0xFFFFFFFFu`，`borrow` 改为 `u32`（`1..0xFFFFFFFE` 是读者数，全 1 表示写者），与 `R12 §2.1`～§2.2 一致。 |
| **B.5 #3** | 已登记 `G-59`，裁定记录见附录 C.1 `R-1`；`FaultCode` 共 17 项，与 `library/builtin/marker.jni` 一致。按铁律 3，`R15 §4` 这两行的状态翻转和 `diag-sync` 留到拍板时同批执行，处理正确。 |
| **B.5 #4** | 已闭合。`runtime/`、`P-01`、`P-12` 正文中已没有 `core/0x`、`next/0x`、`surface/0x` 旧卷名（只剩附录 B 引用问题原文的地方）。 |

**拍板时须同批执行**：`R15 §4` 中 `FAULT_DURING_TEARDOWN`、`GC_CYCLE_LEAK_DETECTED` 两行改为“现行”，运行 `diag-sync` / `diag-check`，关闭 `G-59`。
