# Spinning Jenny (`Jenny`) 全局版本演进路线图总索引 (`v0.1 -> v1.0`)

> **文档定位**：本文件是 **Spinning Jenny (`Jenny`) 编程语言** 从早期概念验证原型（`v0.1`）迈向生产级自举 AI 原生系统与应用语言（`v1.0`）的全局版本路线图总索引。
> **路线重整声明（2026-11-15）**：
> 1. 早期 `v2.0` 规范经六步纸面推演确认 100 项结构性缺陷后已整体归档冻结（[`docs/design/archive/v2.0/`](./docs/design/archive/v2.0/)），原基于 `v2.0` 规范的旧版 `v0.2+` 规划同步废弃（存档于 [`docs/roadmap/archive/roadmap_v0.2_v2.0_abandoned.md`](./docs/roadmap/archive/roadmap_v0.2_v2.0_abandoned.md)）。
> 2. 维持 **`v0.1 -> v0.2 -> v0.3 -> v0.4 -> v1.0`** 版本号序列不变，并对阶段顺序作出关键工程收敛（2026-11-15 用户裁定）：**在阶段 `S2`（同步存储域）完成后，不立即切入异步并发，而是在 `v0.2` 内先行实现并验证第一版 C99 原生后端与同步运行时（`libjenny_rt v1`）；随后在 `v0.3` 基于稳固的原生同步底座完成第一版标准库（`library/std v1`）；在 `v0.4` 再集中攻克多线程同步与结构化异步纤程**。
> **分卷归档**：各版本的里程碑拆解、双轨任务与准出门禁存放在 [`docs/roadmap/`](./docs/roadmap/) 目录下；当前切片的实时进度以 [`MEMORY.md`](./MEMORY.md) §1 为准。

---

## 1. 核心演进战略与阶段适配双轨制

吸取早期试图一步到位同时堆叠“全量存储域 + 异步并发 + 双后端 + 64 模块标准库”导致规则碰撞的教训（[`docs/rules/lessons.md`](./docs/rules/lessons.md)），新版路线图确立三大战略支柱：

1. **先把同步子集从公理、检查器、`jrt` 到 C99 原生后端纵向打穿，再上标准库与并发**：
   * **`v0.2` 纵向闭环同步核心与第一版原生后端**：完成核心类型、Trait/泛型、模块三平面与五类同步存储域（`heap` / `new stack` / `handle` / `arena` / `gc`）的默认拒绝检查器与 `jrt` 审计运行时闭环后，紧接落地 **第一版 C99 后端与单线程同步运行时 `libjenny_rt v1`（`runtime/01`–`04`）**，以 `jrt` 黄金事件流 + ASan/UBSan 一次性验真原生代码生成。
   * **`v0.3` 用第一版官方标准库实战锤炼同步底座**：在引入多线程和无栈协程状态机之前，先打通 C FFI / 同步宿主 PAL，构建并原生验证第一版官方标准库 `library/std`（容器、文本格式化、同步宿主 I/O、编解码），将同步语言的人体工学、容器契约与编译优化彻底打磨成熟。
   * **`v0.4` 集中攻克多线程与异步纤程**：在同步语言、C99 后端和基础标准库均已稳固的基石上，再推进 `next/02` 异步纤程与并发原语（先 `jrt` `DeterministicSim` 推熟规范，再落地 `libjenny_rt v2` 多核调度器、等待图与异步 I/O 反应器及 TSan 门禁），隔离单线程语义复杂度与并发交错复杂度。
2. **阶段适配的双轨协同演进**：
   * **第一轨：规范、编译器与运行时/库演进轨（Spec, Compiler, Runtime & Std Track）**——推进语言规范、四大单一真值源、检查器、`jrt` / `libjenny_rt`、标准库与工程工具链。
   * **第二轨：形式化验真与大模型实证轨（Verification & PL-LLM Track）**——随各版本成熟度递进：
     * **`v0.2`（同步规范与原生 v1 期）**：聚焦规范语料（`spec_corpus`）、K0 内存公理（35 号）、健全性三维矩阵（`E27`–`E29`）、`capability` 零跳过门禁（`E34`）、`jrt` $\leftrightarrow$ C99 v1 黄金事件流端到端差分及 ASan/UBSan/LSan 零报错门禁；
     * **`v0.3`（第一版标准库实战期）**：聚焦第一版 `std` 容器与流组件的有状态长序列差分 Fuzzing，并在冻结的同步核心与真实 `std` 组件上开展首轮 **同模型跨语言（Jenny vs Rust vs Go）反事实对照实验**、五大指标（TCR / ECC / Pass@1 & Heal@k / SHR / HCS）与 `clang -O3` vs `rustc -O3` 原生性能实测；
     * **`v0.4` ～ `v1.0`（多线程异步与自举封版期）**：聚焦 `DeterministicSim` 多交错调度枚举、多核 TSan 硬件内存序门禁、并发/异步场景跨语言大模型实证，以及 Compiler-in-the-Loop RLVR 训练飞轮与多 Agent 软件工厂验证。
3. **严格的研发与度量铁律（[`AGENTS.md`](./AGENTS.md) §3）**：
   * 遵循 `plan -> log -> tests` 闭环与“实施线 / 独立验收线”职责分离；
   * 严守 L2 实测纪律：已达成项只写提交态实测值，未实测的性能或模型指标一律标注为 **“目标值（待实测）”**。

---

## 2. 全局版本演进全景图 (`v0.1` $\rightarrow$ `v1.0`)

```mermaid
flowchart LR
    V01["v0.1 (Jenny-Proto)\n【概念验证原型归档】\n.jni/.jn 双平面与三态参数 PoC\n25 微基准 + 3B 自愈初探\n[已完成 · 2026-10-17]"]
    V02["v0.2 (Jenny-Sync & Native v1)\n【同步规范闭环 + 第一版 C99 后端】\nL0-L2 重构 + 默认拒绝检查器\nS2 同步存储域 + C99/libjenny_rt v1\n[出口条件全部满足 · 待打 v0.2.0 标签]"]
    V03["v0.3 (Jenny-Std v1)\n【第一版官方标准库与同步实证】\nnext/06 C FFI + 同步宿主 PAL\nlibrary/std v1 + Jenny vs Rust 对标\n[待启动]"]
    V04["v0.4 (Jenny-Fiber & Concurrency)\n【多线程同步与结构化异步纤程】\nnext/02,03 升现行 + DeterministicSim\nlibjenny_rt v2 调度/原子 + 异步 std\n[待启动]"]
    V10["v1.0 (Jenny-1.0)\n【高阶扩展、1.0 冻结与编译器自举】\n@spin/SIMD + spindle/LSP 完备\n语言/ABI 1.0 + jennyc 自举 + RLVR\n[远期目标]"]

    V01 ==> V02 ==> V03 ==> V04 ==> V10
```

---

## 3. 分版本路线图导航与状态总表 (`docs/roadmap/`)

| 版本号 | 版本代号与核心定位 | 第一轨：规范、编译器、运行时与标准库目标 (`Engineering Track`) | 第二轨：形式化验真与大模型实证目标 (`Verification & PL-LLM Track`) | 核心阶段范围 | 当前状态 | 详细路线图文档 |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **`v0.1`** | **`Jenny-Proto`**<br>概念验证原型与早期基线归档 | • 完成 Stage 0 ~ Stage 4 五步概念验证闭环（Python 转译原型 + C99 头文件运行时）<br>• 验证 `.jni`/`.jn` 物理分离、参数三态、三层错误截断概念可行性<br>• *注：同期 `v2.0` 规范及旧原型已于 2026-10-21 冻结归档* | • 构建 25 模块早期微基准集（`B01`~`B25`）与静态 Token 压缩率初测<br>• 本地 `qwen2.5-coder:3b` 18 题骨架补全与 `--ai-json` 辅助自愈概念验证<br>• 产出首版技术论文与审稿档案 | 早期原型<br>*(v2.0 归档前)* | **已完成**<br>*(2026-10-17)* | [`roadmap_v0.1.md`](./docs/roadmap/roadmap_v0.1.md) |
| **`v0.2`** | **`Jenny-Sync & Native v1`**<br>同步语言规范闭环、默认拒绝检查器与第一版 C99 原生后端/运行时 | • **底座与阶段 `S0`–`S1`（已完成）**：L0/L1/L2 规范重写、四大真值源（`next/00,08,09,10`）、表驱动 TS 编译器、`Tapestry.toml` 三平面模块（`P-13`）、Trait/泛型/`dyn`（`next/01` 现行）、`const`/类型集（`P-17`）、最小 `library/std`<br>• **阶段 `S2` 同步存储域（进行中）**：`new stack`、默认拒绝 `P-22`、`handle(own)/borrow`（`P-20`）、`arena` 品牌与表（`P-07/P-21`）、单线程 `gc` RC + `KA/KB` + 根枚举/追踪共用降级层 + `rc_only`（`P-04`），`next/07,05,04` 升现行<br>• **第一版 C99 后端与同步运行时（`S2` 后紧接）**：冻结 32/64 位宿主 ABI（`P-01 §4`），实现同步语言全集 C99 代码生成与 **`libjenny_rt v1`（`runtime/01`–`04`：`L0/L1` 分配器、字符串、错误拆栈、Arena/Handle、双模式 GC）** | • **36 项回归门禁与健全性三维矩阵**：视图逃逸/类型/规则矩阵（`E27`–`E29`）、转换网格（`E32`）、`capability` 跳过恒为 0（`E34`）<br>• **同步规范语料与公理全通**：同步范围 `spec_corpus` 与 35 号 K0 公理语料 100% `run` 通过，GC 安全点四项独立真值审计通过<br>• **`jrt` $\leftrightarrow$ C99 v1 双后端黄金差分**：原生二进制与 `jrt` 输出及析构/根枚举事件流严格一致，Clang/GCC **ASan / UBSan / LSan 零报错**，同步部分 L2 首轮实测回填 | `S0` + `S1` + `S2`<br>+ **第一版 C99 后端与同步 `libjenny_rt`** | **✅ 已发布（`v0.2.0`）**<br>*(2026-12-10：`master` `66097ee3`，含 `R01`–`R17`、`S2`、`M0.2.3` C99 v1 + GCC、零 `TEMP`、Windows 50/50、`P-42` 与 `jenny test` 默认 `jrt`，见[出口核对报告](./docs/tests/2026-12-09_v0_2_exit_check.md))* | [`roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md) |
| **`v0.3`** | **`Jenny-Std v1`**<br>C FFI 宿主桥接、第一版官方标准库建设与同步场景跨语言实证 | • **表面收口与 `next/06` C FFI 闭环**：落地 `iter fn`/`yield`（`P-23`）、枚举底层类型（`P-18`）、多行/原始串与 `StringBuf`/`Format`（`P-05/P-06`）；合入 `P-02`（`raw T`、`@repr(C)`、`@export_c`）与同步宿主 OS PAL，**`next/06` 升现行**<br>• **第一版标准库 `library/std v1`**：按 `CHECKLIST.md` 四阶闭环交付生产级同步标准库——核心容器（`VecDeque`/`HashMap`/`HashSet`/`LruCache` `P-03B`）、字符串与格式化、同步流式与宿主 I/O（`io/fs/net/time/env/process`）、编解码与数学库<br>• **原生静态消除优化**：在真实 `std` 负载上落地品牌消检、GC 守卫/RC 静态消除与 `restrict` 导出（`P-11 层一`） | • **有状态容器长序列差分 Fuzzing**：对 `std.collections` 与 `std.io` 执行万步级随机操作序列契约校验与原生内存零泄漏验真<br>• **首轮跨语言大模型反事实实证**：在同步核心与真实 `std` 组件上执行同模型 **Jenny vs Rust (`rustc`) vs Go** 盲测生成、`--ai-json` 自愈消融与五大指标（TCR/ECC/Pass@1 & Heal@k/SHR/HCS）实测<br>• **同步原生性能对标**：`clang -O3` vs `rustc -O3` 容器、解析与 I/O 吞吐及内存实测 | `next/06` FFI<br>+ **第一版官方标准库 (`std v1`)**<br>+ 静态消除优化 | **待启动** | [`roadmap_v0.3.md`](./docs/roadmap/roadmap_v0.3.md) |
| **`v0.4`** | **`Jenny-Fiber & Concurrency`**<br>多线程同步、结构化异步纤程、`libjenny_rt v2` 与并发标准库 | • **并发与异步规范先行闭环（原 `M6`）**：在检查器与 `jrt` `DeterministicSim` 上打通 `async fn` 状态机、冷 `Fiber`/`FrameBorrows`、`fiber.scope` 结构化并发、三类投递分流、`shared` 锁、无锁原子（`P-08`）、超时联动（`P-09`）、Arena 跨线程移交（`P-21 丙`）及 `FiberLocal/ThreadLocal` 与域结束七步协议，**`next/02`、`next/03` 升现行（全套 19 卷规范 100% 现行）**<br>• **C99 并发后端与 `libjenny_rt v2`**：落地原生无栈异步帧降级，实现 `runtime/05`–`07`（工作窃取 `WorkPool`、分层时间轮、等待图死锁检测、双字 CAS `AtomicShared`、`io_uring`/`epoll`/`kqueue`/`IOCP` 异步 I/O 反应器）<br>• **并发与异步标准库扩展**：交付 `std.sync`、`std.fiber`、`Channel`、异步 `fs`/`net` 及分相数据并行 `std.fiber.parallel`（`P-10`） | • **确定性交错模拟 + 原生 TSan 双重门禁**：`jrt` 多交错种子枚举与 `A13-R1`～`R13` 拆除故障注入全通；C99 多核并发压力测试开启 **ThreadSanitizer (TSan) 零报错**<br>• **异步与多核跨语言实证**：针对异步取消、跨线程共享与并发管道场景，对比 Rust（`Pin`/`Send`/`'static` 摩擦）与 Go（竞态/协程泄漏）的模型生成自愈率与多核吞吐/尾延迟 | 多线程与异步纤程<br>(`next/02` + `libjenny_rt v2` + 并发 `std`) | **待启动** | [`roadmap_v0.4.md`](./docs/roadmap/roadmap_v0.4.md) |
| **`v1.0`** | **`Jenny-1.0`**<br>高阶扩展与工具链完备、语言/ABI 1.0 冻结、编译器自举与软件工厂 | • **高阶扩展与工具链收口**：落地 `@spin` CTFE（`P-07`）、结构反射 `@meta`（`P-16`）、可移植 SIMD `std.simd`（`P-11 层二`），完备 `spindle` 多包工作区与 `jenny-lsp` 1.0<br>• **1.0 规范与 ABI 稳定冻结**：完成全卷安全终审，发布《Spinning Jenny 1.0 正式规范》与跨版本兼容性承诺<br>• **编译器自举（`jennyc`）**：以 Jenny 重写编译器核心前端、验证器与后端，达成 `Stage1 == Stage2` 不动点与跨平台发行 | • **自举等价验真**：`jennyc` 与引导编译器在全量语料、健全性矩阵与模糊测试上 100% 等价<br>• **Compiler-in-the-Loop RLVR 训练飞轮**：将亚秒级公理检查、盲测 `jenny_test` 与 Token 效率接入强化学习奖励闭环<br>• **多 Agent 软件工厂与开源发布**：跑通万行级系统多 Agent 协同构建，同步对外英文开源仓（`public/`）与 1.0 旗舰论文 | 高阶收口、自举与 1.0 封版 | **远期目标** | [`roadmap_v1.0.md`](./docs/roadmap/roadmap_v1.0.md) |

---

## 4. 当前所处坐标与近期推进焦点（2026-11-15 快照）

> **2026-12-09 更新**：`S2`（`S2.8-Z`）与 `M0.2.3` 第一版 C99 后端（`C99-0`～`C99-3`）均已独立验收；`v0.2` 出口核对（[报告](./docs/tests/2026-12-09_v0_2_exit_check.md)）全部技术门禁实测通过（`regress --full` 50/50、`c99_diff --full --sanitize` 760/92/8/0、`formal_lags=0`、开放 🔴 Major 0），用户 2026-12-09 裁定 `T20`～`T22` 延期到 `v0.3` 退役，GCC 口径 `D436` 已修复并验收（`bfebdb21`），出口条件全部满足，待合并 `master` 并打 `v0.2.0` 标签。下文为 2026-11-15 快照，保留作历史。

项目当前正处于 **`v0.2` (`Jenny-Sync & Native v1`) 的阶段 `S2`（同步存储域）中段**：

1. **已筑牢的现行基线**：
   * **规范体系**：[`core/00`–`05`](./docs/design/specs/README.md)（L0 安全公理与九类存储卡片）、`surface/01`–`03`（L1 表面）、`next/00`（142 条 EBNF、49 个保留字）、`next/01`（Trait 与泛型）、`next/08`（127 个诊断码）、`next/09`（11 个属性）、`next/10`（27 类内建与 352 个方法）均为 **现行**。
   * **编译器与验证防线**：表驱动模块化 TypeScript 编译器 + `jrt` 审计运行时已建立 **36 项全自动回归门禁（`E1`–`E36` 全绿）**；规范语料 821 条（`run` 758/758）、K0 公理语料 74 条（`run` 32/32）、视图逃逸矩阵 1,155 格 / 类型矩阵 3,099 格 / 规则矩阵 67 格 / 转换网格 3,143 格均达成 **0 健全性缺陷**，被接受单元 `capability` 类 `skip()` 计数为 **0**。
   * **阶段 `S2` 已完成切片**：`S2.0`（规范前置）$\rightarrow$ `S2.1`（`next/07` 栈动态分配）+ `S2.1b`（`P-22`/`P-24`/`P-25` 检查器默认拒绝与三维矩阵）$\rightarrow$ `S2.1c`（T1～T8 复盘落盘、包身份键 `D60`、`P-20`/`P-26`/`P-27` 拍板闭环）。
2. **紧邻推进路径（完成 `v0.2` 闭环）**：
   * **第一步（完成 `S2` 同步存储域）**：推进 `S2.2` Handle（`P-20`；及独立小切片 `P-27` `[]? T`、`P-26` 字段可见性）$\rightarrow$ `S2.3` Arena（`next/04`）$\rightarrow$ `S2.4`–`S2.7` 单线程 GC、共用降级层 `gc_roots`/`trace_fn` 原型与后备追踪（`next/03`、`P-04`）$\rightarrow$ `S2.8` 阶段 2 独立复验（`next/07`、`next/05`、`next/04` 升格现行）；
   * **第二步（在 `v0.2` 内打通第一版 C99 后端与同步运行时）**：冻结 32/64 位宿主 ABI（`P-01 §4`），实现同步全集 C99 代码生成器与 `libjenny_rt v1`（`runtime/01`–`04`），通过 `jrt` 黄金事件流差分与 ASan/UBSan 门禁完成 `v0.2` 准出，随后转入 **`v0.3` 第一版标准库建设**。
