# Spinning Jenny `v0.3` 演进路线图 (`Jenny-Std v1`：C FFI 宿主桥接、第一版官方标准库与同步场景跨语言实证)

> **版本代号**：`v0.3.0` (`Jenny-Std v1`: C FFI Host Bridge, First-Edition Standard Library & Synchronous PL-LLM Empirical Evaluation)
> **版本状态**：**进行中（2026-12-11 `v0.2.0` 已发布且前置排雷 `Ref-0`～`Ref-4b` + `Std-Found-1`～`5` 全部收官；按已拍板的 [`v0.3` 协同实施总计划](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 将元编程三件套 `P-30`/`P-16 v2`/`P-29b` 前移至 `v0.3` 并新增 `std.json` 试金石，共 17 个标准库模块）**
> **对齐提案与纪律**：汇合已拍板的 [`P-02 v3.2`](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md)（`C02 → R18`）、[`P-39 v1.2`](../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md)、[`P-30 v2`](../design/specs/proposal/spin_metaprogramming_proposal.md)（`@spin`/`const fn`/新建 `R19`）、[`P-18 v3`](../design/specs/proposal/enum_backing_type_and_discriminants_proposal.md)，以及 Wave 0/1 收口评审的 [`P-06 v2`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)、[`P-23b`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)、[`P-16 v2`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)、[`P-29b`](../design/specs/proposal/user_variadic_type_params_proposal.md) 与 `M0.3.3` 的 [`P-11 层一`](../design/specs/proposal/portable_simd_support_proposal.md)/[`P-43`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)（执行排期见[`协同实施总计划`](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)与[`FFI/P39 子计划`](../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)），并严格执行 [`std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`7`）与 [`project_discipline.md`](../rules/project_discipline.md)。
> **核心定位**：在 `v0.2` 已建成可靠的同步 C99 原生后端与 `libjenny_rt v1` 的基础上，**暂不引入多线程与异步状态机**，先打通 `next/06` C FFI 与同步宿主 OS 抽象层（PAL），全力建设并原生验证 **第一版官方标准库 `library/std`（容器、字符串与格式化、同步流式与宿主 I/O、编解码）**；在真实系统级标准库负载上兑现静态检查消除优化，并完成首轮 **Jenny vs Rust vs Go 同模型跨语言反事实实证与 `-O3` 原生性能对标**。
> **上级总索引**：[`ROADMAP.md`](../../ROADMAP.md) · **上一版本**：[`roadmap_v0.2.md`](./roadmap_v0.2.md) · **下一版本**：[`roadmap_v0.4.md`](./roadmap_v0.4.md)

---

## 1. 为什么在多线程/异步之前先做 `v0.3` 第一版标准库？

1. **在纯同步世界把核心数据结构与多存储域人体工学打磨到极致**：
   * 标准库 80% 最基础的构件——动态数组、哈希表、双端队列、LRU/树图结构、UTF-8 字符串与格式化、路径与编解码、缓冲读写器——本质上都是同步算法与内存生命周期管理问题。
   * 在 `v0.2` 刚跑通五类同步存储域（`heap` / `new stack` / `handle(own)` / `arena` / `gc`）和第一版 C99 后端之后，立刻用第一版标准库做真实系统级实战，能最直接地检验[《对象内存域选型与最佳实践指南》](../design/memory/memory_domains_best_practices.md)在工程中是否顺手、契约表达是否自然、C99 生成代码是否高效。
2. **隔离问题域：不在标准库起步期叠加异步拆帧与并发竞争**：
   * 若将容器库、I/O 抽象与多线程纤程混在同一阶段开发，一旦出现内存违例或性能回退，排查链条会横跨容器逻辑、C99 生成器与并发调度器。先在 `v0.3` 交付 100% 经 ASan/UBSan 与万步 Fuzz 验真的同步标准库，`v0.4` 引入多线程与异步 I/O 时便拥有了坚实可信的基础容器与文本设施。
3. **尽早产出具有高含金量的首轮跨语言大模型与原生性能实证**：
   * 无需等到异步纤程全部完工，基于 `v0.3` 的同步标准库与 C99 `-O3` 后端，即可在“Rust 借用检查器最痛的链表/LRU/自引用解析与容器场景”上开展极具说服力的 Jenny vs Rust vs Go 同模型实证对比，用真实数据反馈指导后续演进。

---

## 2. `v0.3` 双轨演进架构图 (`M0.3.1` $\rightarrow$ `M0.3.3`)

```mermaid
flowchart TB
    subgraph Track1["第一轨：FFI 宿主桥接、第一版官方标准库与原生静态优化轨"]
        direction LR
        S1["M0.3.1\n表面增量、容器扩展与 C02->R18 C FFI 闭环\n【P-39 InlineBuf/into_iterate/Phantom + P-23 yield\nP-18 枚举 + P-06 StringBuf + P-02 v3.2 FFI-1~4 & PAL】"]
        S2["M0.3.2\n第一版官方标准库 library/std v1\n【容器 HashMap/VecDeque/LRU + 文本格式化\n同步宿主 io/fs/net/time/env/process】"]
        S3["M0.3.3\n静态检查消除优化与包构建增强\n【Arena 品牌消检 + GC 守卫/RC 静态消除\nP-11 restrict 导出 + spindle 多包支撑】"]
        S1 ==> S2 ==> S3
    end

    subgraph Track2["第二轨：有状态容器差分 Fuzzing、跨语言 LLM 实证与 -O3 性能对标轨"]
        direction LR
        E1["V0.3.1\nFFI 边界安全与表面语料全通\n【spec_corpus E06xx 全码转 run\n+ FFI 回调故障防火墙原生测试】"]
        E2["V0.3.2\n标准库有状态容器万步差分 Fuzzing\n【随机操作流 invariant/ensures 校验\n+ ASan/UBSan 零泄漏 + 参考实现比对】"]
        E3["V0.3.3\n首轮跨语言实证与原生性能对标\n【Jenny vs Rust vs Go 盲测生成/消融\nJennyBench 五大指标 + clang -O3 对标】"]
        E1 ==> E2 ==> E3
    end

    S1 -.-> E1
    S2 -.-> E2
    S3 -.-> E3
```

---

## 3. `v0.3` 核心里程碑拆解

### 3.1 `M0.3.1`：语言表面增量、自定义容器底座（`P-39`）与 `C02 → R18` C FFI / 同步宿主 PAL 闭环（`P-02`）

为标准库 Wave 1B 与进阶容器扫清全部语法、内建与底层系统调用前置（`P-02 v3.2` 与 `P-39 v1.2` 的六切片排期与防撞规则详见 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)）：

* **语言表面、容器扩展底座与迭代协议收口（原阶段 2 批次 2D + `P-39 v1.2` 统一全栈落地）**：
  * **定容内联连续缓冲（`P-39` 切片 `P39-1`）**：落地 `InlineBuf<T: NonView, const N: isize>`（恒 `UniqueMove`、`push`/`try_push -> SlotPut<T>`、`[0, len)` 活前缀 GC 复合根扫描与 C99 内联生成），解锁纯安全层结构体布局 `ArrayVec` / `SmallVec` / 紧凑 B-Tree 节点；
  * **借用与消费双轨迭代协议原位展开（`P-23` 第 3～5 步 + `P-39` 切片 `P39-2`）**：放开 `iter fn` / `yield` 借用遍历，并同步落地 `into_iterate(own self)` 消费遍历协议（含 `yield own` 与提前退出逆序残余槽位析构），在检查器、`jrt` 与 C99 后端一次性打穿；
  * **系统枚举增强（`P-18 v3`）**：落地无载荷 `enum : IntType` 底层定宽整数绑定、显式判别值（`= ConstExpr`）与 `.as<Int>()` / `.try_as<Enum>()` 安全互转；
  * **文本字面量与流式格式化底座（`P-06 v2`）**：$2\times 2$ 正交字面量（`"..."` / `` `...` `` × 可选 `f` 前缀 `{expr}`）、`FmtWrite` 流式汇聚口、预置 `ptr - 8` RC 头的零拷贝 `StringBuf` 与 `Display` / `pub`-only `Debug` 双特征分离；
  * **编译期元编程三件套前移（`P-30 v2` + `P-16 v2` + `P-29b`）**：分 `S3-Spin-1`～`4` 落地平台 `@spin if`、普通泛型 10 项内建谓词 + `JnTypeDict.pred_mask`、`const fn`/`const {}` 及 `@spin fn<T>` / `@spin for $k` / `.spun/` 两阶段管线（新建现行 **`R19`**），并接续落地 `typeinfo<T>()` / `fields_of` / `@meta`（`P-16 v2`）与用户 `<...T>` 参数包（`P-29b`），同步解锁 `std.json` 反射试金石与批次 S1 完整 `const fn` 契约。
* **`C02 → R18` 外源内存与 C FFI 闭环及同步宿主 PAL（`P-02 v3.2` `FFI-1`～`4` + `P-39` `P39-3` + `RT-Vol.7` 同步部分）**：
  * 按已整案拍板的 `P-02 v3.2` 分 `FFI-1`～`FFI-4` 四切片递进落地：退役内部 `ptr<T>` 合并为 `RawPtr<T>` / `RawMutPtr<T>`（内层 `NonView` + 关 `D385`）、同步落地 `Phantom<T: NonView>`（`P39-3`）、块级词法强制 `mask [Unsafe]` + 声明级 `@unsafe_api("前置条件")`（含三条边界防漏细则）、`std.ffi` 宿主锚定与裸槽原语（含 6 原语 `¬MayContainStrongGc` 门禁 `E0613` 与 `jrt` `ForeignShadowArena`）、全位模式合法 `FfiSafe`（`E0601`）、`@repr(C)` `union`/位域/`extern struct`、`extern("C") fn`（`E0603`/`E0604`/`E0609`）、`CStr`/`CString` 与 Windows `WCStr`/`WCString`、`@export_c` `.h` 头文件生成及 `jenny bindgen`；
  * 在 `libjenny_rt` 中实现 `FFI_BOUNDARY_FAULT` 跨帧拆栈防火墙与跨平台同步宿主 OS PAL（销项 `BG7`：文件描述符、标准流、单调/挂钟时钟、环境变量、子进程、阻塞套接字）；
  * **规范里程碑**：[`C02`](../design/specs/candidate/02_domain_boundary_and_ffi.md) 通过独立复验正式改写升格为现行 **`R18`（`reference/18_ffi_and_foreign_memory.md`）** 并接入 `ZERO_DEBT_VOLUMES`。

### 3.2 `M0.3.2`：第一版官方标准库 `library/std v1`（同步核心库）分形闭环建设

在 `v0.2` 最小标准库骨架之上，严格遵循 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md) 的 `Plan Checklist -> .jni Blueprint -> .jn Implementation -> jenny check/test/fuzz Verify` 四阶闭环（本版本聚焦纯同步 API，异步非阻塞流与并发通道留待 `v0.4`）：

| 标准库子域 | 第一版（`std v1`）核心交付组件 | 检验的核心语言机制 |
| :--- | :--- | :--- |
| **底层内存与切片**<br>(`std.mem`, `std.slice`) | `swap` / `replace` / `take`、可恢复分配 `try_reserve`（`P-03 §5`，对接 C99 `try_alloc`）、切片二分查找、排序与分块操作 | 三步覆写协议、同根借用拦截、零拷贝视图溯源 |
| **核心数据结构与容器**<br>(`std.collections`) | `Vec<T>` 完备 API、`VecDeque<T>`、`HashMap<K, V>`、`HashSet<T>`（`P-03 Part B`），以及运用 `handle(own) T` / `arena T` / `gc T` 实现的零 `unsafe` 链式与树图容器（如 `LruCache`、有序映射） | `UniqueMove` 所有权三分流、`iter fn` 遍历、多存储域选型实战 |
| **字符串、格式化与编解码**<br>(`std.str`, `std.fmt`, `std.path`, `std.codec`, `std.math`) | UTF-8 切片操作与 ASCII 快速路径、`StringBuf`、`Format`、跨平台 `Path` / `PathBuf`、基础二进制与文本编解码（如 Varint / JSON 扫描解析）、常用数学函数 | `str` / `String` 两态、`arena str` 区域零拷贝解析、三层错误截断 `T ! E` |
| **同步宿主系统库**<br>(`std.io`, `std.fs`, `std.net`, `std.time`, `std.env`, `std.process`) | `Read`/`Write` 特征、`Cursor`/`BufReader`/`BufWriter`、文件系统读写与目录遍历、阻塞式 TCP/UDP 基础网络、单调时钟 `Instant`/`Duration` 与 `SystemTime`、环境变量与子进程调用 | 模块边界 `allow_effects` 5 大能力标签防火墙、C FFI 零胶水封装宿主 PAL |

### 3.3 `M0.3.3`：标准库负载驱动的原生静态检查消除与工具增强

* **兑现 A/B/C 三角中的实现期优化目标（C）**：
  * **Arena 品牌静态消检**：对静态同寿证明成立的品牌化指针 `arena('a) T` 消除运行期 `gen` 查表开销；
  * **GC 守卫与引用计数静态消除**：基于 `core/05` 卡片消除条件落地 `E-2`/`E-3` 隐式守卫省略与局部成对 `retain`/`release` 合并；
  * **C99 `restrict` 导出（`P-11 层一`）**：对纯所有权路径上的 `mut` 切片与容器形参导出 `restrict`，激活 Clang/GCC 循环向量化；
  * 严格以“开启消除 vs 关闭消除的审计事件流与可观测语义 100% 等价”作为优化准出红线。
* **`spindle` 多包构建支撑**：完善标准库与多模块基准工程所需的依赖解析、增量 `.jni` 头文件缓存与 `spindle context` 按需蓝图上下文提取。

---

## 4. 第二轨：容器差分 Fuzzing、首轮跨语言大模型实证与原生性能对标

本阶段所有未测指标均按 L2 纪律标为 **目标值（待实测）**，实测后回填报告与规范卷：

1. **面向 `std v1` 的有状态方法序列差分 Fuzzing**：
   * 对 `VecDeque`、`HashMap`、`LruCache`、`StringBuf`、`BufReader` 等有状态结构体自动合成万步级随机方法调用序列，在 C99 原生 ASan/UBSan 下同步校验 `.jni` 契约（`invariant` / `ensures(old)`）并与参考模型逐操作差分（目标：**契约违例漏检 = 0、内存泄漏 = 0，待实测**）。
2. **首轮同模型跨语言反事实对照与消融实验（同步系统编程主战场）**：
   * 以 `library/std v1` 真实组件及多模块同步工程为考题，在本地中小模型（如 `3B`/`7B`/`14B`）与前沿模型上开展 **Jenny vs Rust (`rustc`) vs Go** 同模型盲测生成（物理剥离 `jenny_test`）与自愈对照，单独消融 `--ai-json` 确定性修复配方的贡献度；
   * 系统实测 **五大指标（TCR Token 压缩比、ECC 蓝图上下文节省率、Pass@1 & Heal@k、SHR 幻觉拦截率、HCS 审计效率）**（目标值：待实测），并根据报错码热力图打磨诊断文案。
3. **同步原生运行时性能对标（`clang -O3` vs `rustc -O3`）与 `jrt` 参考指标秩相关校准**：
   * 在动态数组/哈希表吞吐、LRU 双向链表淘汰、Arena 零拷贝解析、缓冲流式 I/O 四类典型负载上，实测 Jenny C99 `-O3`（含静态消除前后消融对比）与 Rust `-O3` / Go 的耗时与峰值内存占用（目标值：待实测）；
   * 使用同一批标准库规模探针（`benchmarks/std_probes/`）对比 C99 原生实测耗时/分配量与 [`JrtProfiler`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) 的 `T1`/`T2` 抽象机参考计数，逐项测算秩相关系数（Spearman $\rho$，目标值：待实测），将相关性不达标或存在迎合偏差的 `jrt` 参考指标正式标记退役。

---

## 5. `v0.3` 准出门禁

1. **`C02` 正式升格为现行 `R18`**，且 `library/std v1` 全部规划模块 100% 通过 `.jni`/`.jn` 四阶闭环、C99 原生 ASan/UBSan 编译及万步级有状态 Fuzzing。
2. **静态消除优化零退化**：开启品牌/RC/守卫消除后，全套回归门禁、健全性矩阵与标准库测试 100% 通过且语义等价。
3. **首轮实证报告完成**：产出第一版标准库跨语言同模型对照实验报告与 `-O3` 性能评测报告，经独立验收线复验通过后，正式启动 **`v0.4` 多线程与结构化异步纤程**。
