# Spinning Jenny `v0.2` 演进路线图 (`Jenny-Sync & Native v1`：同步语言规范闭环、默认拒绝检查器与第一版 C99 原生后端/运行时)

> **版本代号**：`v0.2.0` (`Jenny-Sync & Native v1`: Synchronous Language Closure, Fail-Closed Checker & First-Edition Native C99 Backend / Runtime)
> **版本状态**：**出口条件全部满足（2026-12-09），待合并 `master` 并打 `v0.2.0` 标签**：`S2` 与 `M0.2.3` 均已独立验收；出口核对见[报告](../tests/2026-12-09_v0_2_exit_check.md)（§5.1 逐条实测）。用户 2026-12-09 裁定 `T20`～`T22` 作为已知限制延期到 `v0.3` 退役；§5.1 第 3 条 GCC 口径由 [`D436`](../ledger/compiler.md#d436) 修复单补齐（`bfebdb21`，GCC / Clang 全量消毒器 660/92/8/0）。此前：进行中（阶段 `S2` 同步存储域）。
> **路线演进说明**：
> 1. 早期基于 `v2.0` 规范的旧版 `v0.2` 规划已废弃归档（见 [`archive/roadmap_v0.2_v2.0_abandoned.md`](./archive/roadmap_v0.2_v2.0_abandoned.md)）。
> 2. 按 2026-11-15 最新路线调整：**在完成阶段 `S2`（同步存储域）后，不立即切入多线程与异步纤程，而是在本 `v0.2` 版本内直接实现并验证第一版 C99 原生后端与同步运行时 `libjenny_rt v1`（覆盖 `runtime/01`–`04` 单线程同步核心）**，使整个同步语言子集率先实现“公理层 $\rightarrow$ 默认拒绝检查器 $\rightarrow$ `jrt` 审计运行时 $\rightarrow$ C99 原生机器码”的完整纵向贯通，为 `v0.3` 建设第一版标准库提供坚实可靠的原生编译器底座。
> **上级总索引**：[`ROADMAP.md`](../../ROADMAP.md) · **上一版本**：[`roadmap_v0.1.md`](./roadmap_v0.1.md) · **下一版本**：[`roadmap_v0.3.md`](./roadmap_v0.3.md)

---

## 1. 为什么在 `v0.2` 的 `S2` 之后立刻落地第一版 C99 后端与运行时？

1. **在引入并发交错复杂度之前，先把同步多存储域的原生表示彻底做实**：
   * 经过 `S0`、`S1` 与 `S2`，Jenny 同步语言子集的核心机制——三态参数、$\sigma$ 所有权状态机、`Origin` 视图溯源、三层错误通道、Trait/泛型字典/`dyn`、以及五类同步存储域（`heap`、`new stack`、`handle(own)`/`handle`、`arena`、`gc`）已在默认拒绝检查器与 `jrt` 中全部定型。
   * 此时趁热打铁落地第一版 C99 后端与单线程运行时 `libjenny_rt v1`，无需背负无栈协程状态机拆帧、多线程工作窃取、锁等待图和双字原子 CAS 的干扰，能够以最小复杂度把物理内存布局、LIFO 析构序与 GC 影子栈根枚举在真实机器码与 ASan/UBSan 下验证透彻。
2. **复用 `S2.6` 共用降级层与 `jrt` 黄金事件流，零盲猜构建 C99 v1**：
   * `S2.6` 已抽出后端中立的降级层 `compiler/src/backend/lower/`（含 `gc_roots` 安全点根布局与 `gc_typeinfo` 追踪/拆边描述符）并经 `jrt` 独立真值审计；
   * [`docs/design/specs/runtime/README.md`](../design/specs/runtime/README.md)（`P-12`）本身即将运行期库严格划分为 `L0/L1`（同步内存与错误底座，`runtime/01`–`04`）与 `L2`（并发纤程，`runtime/05`–`06`），天然支持在 `v0.2` 独立交付零并发膨胀的 `libjenny_rt v1`。
3. **为 `v0.3` 第一版官方标准库提供真实原生验证能力**：
   * 有了 `v0.2` 交付的 C99 原生后端与同步运行时，`v0.3` 开发第一版标准库（容器、字符串、缓冲 I/O 等）时即可直接编译为原生 `-O3` 机器码跑万步级 Fuzzing 与性能测试，避免标准库长期停留在 JS 解释器上。

---

## 2. `v0.2` 双轨演进架构图 (`M0.2.0` $\rightarrow$ `M0.2.3`)

```mermaid
flowchart TB
    subgraph Track1["第一轨：同步规范成熟化、默认拒绝检查器与第一版 C99 原生后端轨"]
        direction LR
        M0["M0.2.0 (已完成)\n三层规范重写与编译器底座\n【C1-C3 + M2b-1 jrt 独立复验】"]
        M1["M0.2.1 / 阶段 S1 (已完成)\n类型良构、Trait/泛型、Effect 与包系统\n【next/00,08,09,10 四真值源 + next/01 升现行】"]
        M2["M0.2.2 / 阶段 S2 (进行中)\nM5 同步存储域与 jrt 闭环\n【new stack + 默认拒绝 P-22 + Handle/Arena/GC\nnext/07,05,04 升现行 + GC 共用降级层】"]
        M3["M0.2.3 / C99 v1 (S2 后启动)\n第一版 C99 后端与同步运行时\n【P-01 §4 物理 ABI + C99 代码生成\n+ libjenny_rt v1 (runtime/01-04)】"]
        M0 ==> M1 ==> M2 ==> M3
    end

    subgraph Track2["第二轨：形式化公理、健全性矩阵与双后端黄金差分验真轨"]
        direction LR
        V0["V0.2.0 (已达成)\n四大真值源同步门禁\n【grammar/diag/attr/builtin-check】"]
        V1["V0.2.1 (已达成)\n默认拒绝与三维健全性矩阵\n【视图逃逸 E27 / 类型 E28 / 规则 E29\n转换网格 E32 + capability skip=0 (E34)】"]
        V2["V0.2.2 (持续扩面)\n同步语料与 K0 公理全覆盖\n【全码正反例 run + 反例绕检后果验证\n+ GC 安全点四项根枚举独立审计】"]
        V3["V0.2.3 (v0.2 准出)\njrt vs C99 v1 黄金差分与消毒器门禁\n【输出与析构/GC 事件流 100% 一致\n+ ASan/UBSan/LSan 零报错 + L2 首轮回填】"]
        V0 ==> V1 ==> V2 ==> V3
    end

    M0 -.-> V0
    M1 -.-> V1
    M2 -.-> V2
    M3 -.-> V3
```

---

## 3. `v0.2` 四大里程碑拆解与推进状态

前三个里程碑的切片细节参见 [`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) §4.1–§4.3 与 [`stage2_proposal_integration_plan.md`](../plan/archive/stage2_proposal_integration_plan.md)；第四个里程碑（`M0.2.3`）在 `S2.8` 准出后紧接启动。

### 3.1 `M0.2.0`：规范重构与表驱动编译器/`jrt` 底座（阶段 `S0` 及前置 —— 已完成）

* **规范底座**：完成 [`mvp_minimal_verifiable_plan.md`](../plan/archive/mvp_minimal_verifiable_plan.md) 三层冻结誊写、类型记号命名统一（`heap` / `gc` / `arena` / `handle` / `borrow` / `shared` / `raw` 上下文关键字）、语言表面统一四提案（`.` 唯一分隔符、`new` 统一构造、声明处类型可见、`drop x` 语句）以及内存模型公理层 `B0`–`B7` 全卷落盘（`core/00`–`05`）。
* **编译器与 `jrt` 底座**（[`compiler_rearchitecture_plan.md`](../plan/archive/compiler_rearchitecture_plan.md)）：建成 `next/00` EBNF 驱动的可插拔模块化前端（`C1`）、三态参数与 $\sigma$ 五态所有权检查器（`C2` / `M1`）、`Origin` 视图溯源与两层流摘要（`C3` / `M2`），以及 `M2b-1` JS 参考执行与 `jrt` 审计运行时（`S0.1` 独立复验通过）。

### 3.2 `M0.2.1`：类型良构、Trait/泛型、谓词封闭表、Effect 与包模块系统（阶段 `S1`：`S1.1`–`S1.6` + `P-17` —— 已完成）

* **语言与检查器交付**：
  * `S1.1`：声明处类型可见（`E0311`/`E0312`）、`new` 组合矩阵（`E0304`–`E0307`）、`match` 穷尽（`E0337`）、语法级终止性（`E0336`）与错误平凡载荷（`E0217`/`E0218`）；
  * `S1.2`：八谓词封闭判定表（组件 `K-2`：`IsView`、`TreeOnly`、`DomainBound`、`ArenaStorable`、`MayContainStrongGc`、`NeedsDrop`、`Send`、`Sync`）；
  * `S1.3`：Trait、泛型字典传递、`dyn` 擦除载体、`heap fn` 装箱闭包与 `.try_as<T>()` 向下转型；
  * `S1.4` + `S1.4b`：全函数图 Effect 推导与边界授予（`E0204`）、朴素区间证明 `BoundsProver`（`E0711`）、`Tapestry.toml` 包与三平面编译元数据 `.jnsum`（`P-13`）、`[ffi]` 显式登记（`E0505`）及 Stage 1 最小标准库 [`library/std/`](../../library/std/CHECKLIST.md)；
  * `S1.4c` + `P-17`：确立第四真值源 `next/10` 与 `builtin-sync` 双路生成（`P-14`）、14 个 `@operator` 受控重载与 `sizeof`/`alignof`/`typeid`（`P-15`）、`Eq`/`Ord`/`Hash` 自动合成与 `std.mem` 原语（`P-03 Part A`）、编译期常量 `const` / 受控常量泛型 `<T, const N: isize>` / `type` 别名 / 类型集约束 `<T: A | B>`（`P-17`）。
* **阶段准出**：`S1.6` 独立复验通过，**`next/01`（Traits 与泛型）正式升格为现行**。

### 3.3 `M0.2.2`：`M5` 同步存储域与 `jrt` 闭环（阶段 `S2`：`S2.0`–`S2.8` —— 当前进行中）

| 切片序列 | 核心范围与关联提案 | 当前状态 |
| :--- | :--- | :---: |
| **`S2.0`** | 批次 2A 规范前置：裁撤 `try`/`@spin dsl`、字符串位域与 UTF-8 不变式（`P-05 §3.1`）、32/64 位物理布局与默认 `struct` 重排（`P-01 §2–§3`） | **已完成** |
| **`S2.1 + S2.1b`** | `next/07` 栈动态分配 `new stack [n]T { fill: v }` + 检查器默认拒绝架构升级（`P-22`：带类型 Core AST、全函数 `Origin`、三维健全性矩阵、`capability` 跳过归零）+ 不相交特化（`P-24`）+ 取消隐式视图转换与统一栈 `dyn` 来源（`P-25`）+ 内建 `iter fn` 协议第 1 步（`P-23`） | **已完成** |
| **`S2.1c` 及紧随小切片** | S2.1 复盘落盘 T1～T8（工程 SOP 转正、`jenny run` 先检门禁、跨包类型身份键 `D60`、错误通道转发相容与 `dyn` 向下转型闭环、`P-20`/`P-26`/`P-27` 拍板）；紧随 `S2.2-0` 合流后独立小切片落地可空切片写法 `[]? T`（`P-27`）与结构体字段可见性（`P-26`，`S2.2` 后独立切片） | **T1～T8 已完成**<br>`P-27`/`P-26` 待独立切片 |
| **`S2.2`** | `next/05` Handle 与运行期借用：合入 `P-20 v3.1` 唯一所有权主柄 `handle(own) T` 与默认弱柄 `handle T` 分离、延迟析构 `Deferred`、`borrow` / `borrow(mut)` 守卫、`rcheck` 围栏与 `HandleTable` C15 规范化 | **下一启动切片**<br>（[`s2_2_handle_runtime_borrow_plan.md`](../plan/archive/s2_2_handle_runtime_borrow_plan.md)） |
| **`S2.3`** | `next/04` Arena 区域存储域：合入 `P-07 §3.3/§3.4`（`arena []T` / `arena(mut) []T`、语句级 `@safe`）与 `P-21 乙`（`ArenaTable` 表项结构），实现 `BumpArena<'a>` 品牌染色、kill 点溯源、`ArenaStorable` 检查与隐式守卫 `KR` 读者计数 | **待启动** |
| **`S2.4`–`S2.7`** | `next/03` 单线程同步 GC 与托管堆闭环：统一引用计数与弱引用 `WeakTable`（`S2.4`）$\rightarrow$ 共享路径隐式守卫 `KA`/`KB`（`S2.5`）$\rightarrow$ 共用降级层 `backend/lower/` 根布局 `gc_roots` 与 `trace_fn`/`detach_fn` 描述符合成及 `jrt` 独立四项安全点审计（`S2.6`）$\rightarrow$ 确定性后备追踪器、同步域结束第 2–7 步续点状态机及 `gc_policy = "rc_only"` 编译选项（`S2.7`，需先完成 `P-04 v4` 修订拍板） | **待启动** |
| **`S2.8`** | 阶段 `S2` 独立复验、全卷复审与升格核对：**将 `next/07`、`next/05`、`next/04` 正式升格为现行**（注：原弹性批次 2D 的标准库容器/字符串增量归入 `v0.3` 第一版标准库统一落地；`next/03` 同步主体在此闭环，其异步帧与线程局部部分随 `v0.4` 最终升格） | **阶段准出门禁** |

### 3.4 `M0.2.3`：第一版 C99 原生后端与同步运行时 `libjenny_rt v1`（`S2.8` 后紧接 —— 2026-12-09 已验收）

在 `S2.8` 独立复验通过后立专项计划实施，覆盖全量已放开同步语言特性（不含 `async`/`Fiber`/`shared`/多线程）：

| 子阶段 | 核心工程交付 | 对应规范 / 运行期专卷 |
| :--- | :--- | :--- |
| **`C99-0`：物理 ABI 与共用降级层贯通** | • 拍板并冻结 32/64 位数据模型下宿主调用约定与结构体/错误通道/胖指针物理布局（[`P-01 §4`](../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)），生成 `_Static_assert` 布局核验套件；<br>• 扩展 `compiler/src/backend/lower/`，在 `S2.6` GC 根/追踪描述符之上贯通构造事务次序、LIFO 两阶段析构、三步覆写协议与 `JnTypeDict` 字典传递。 | `core/01`–`05`、`next/01`、`P-01` |
| **`C99-1`：同步运行时 `libjenny_rt v1`（`L0 + L1`）** | 实现 [`P-12`](../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md) 架构下的单线程同步运行期核心（支持按需裁剪宏，零并发调度器开销）：<br>• **`runtime/01`**：对齐分配器（`__jn_alloc` / `try_alloc`）、`ptr - 8` 字符串 RC 头与溢出撤回、旁路可扩容帧栈 `local_arena`（承载 `new stack`）；<br>• **`runtime/02`**：64 位复合错误注册表、`ErrorNode` 链式释放、同步 `ErrorTrace` 轨迹槽、契约断言拆栈与 `--ai-json` 遥测；<br>• **`runtime/03`**：分块 `ArenaTable`（`{gen, readers}` + `KR` 守卫）、代际 `HandleTable`（跨类型复用、`gen` 饱和退役、`Deferred` 延迟析构）、`rcheck` 借用计数侧表；<br>• **`runtime/04`**：单线程双模式托管堆引擎——`tracing`（`KA`/`KB` 守卫、影子帧链、复合根双链表、两遍清扫、同步域退出第 2–7 步）与 `rc_only`（调试版第 5 步精确环检测 `W_RT_GC_CYCLE`、发布版零追踪器裁剪）。 | [`runtime/01`–`04`](../design/specs/runtime/README.md) |
| **`C99-2`：第一版 C99 代码生成器与 CLI 集成** | • 从带类型 Core AST 与共用降级层生成确定性、可读的标准 C99/C11 代码，支持跨模块 `.jni` 增量头文件（`.h`）防火墙与多包联编；<br>• 打通 `jenny build` / `jenny test --backend=c99` 原生编译运行管线（支持 Clang 与 GCC，Linux / Windows 双宿主），并保留首版不做激进静态消除的保守健全基线（静态消除优化留给 `v0.3` 标准库负载驱动）。 | `surface/02`、`P-13` |
| **`C99-3`：双后端黄金差分与消毒器独立复验** | • 将全量已放开 `spec_corpus` 正例、35 号同步公理语料（含同步拆除故障注入）与 `benchmarks/seed_10` 编译为原生二进制，开启 **ASan / UBSan / LSan**；<br>• 审计构建输出分配/析构/守卫/GC 根枚举事件序列，与 `jrt` 黄金真值做端到端自动差分，并实测回填同步卷 L2 基础指标。 | `regression_catalog` |

---

## 4. 第二轨：形式化验真体系与当前实测基线快照（2026-11-15）

遵循 [`AGENTS.md`](../../AGENTS.md) §3 第 7 条实测纪律，以下为当前分支提交态（`e5bdd5d3`）已建立并持续守卫的量化验证基线（详见 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md)）：

1. **全自动回归门禁（`node compiler/tools/regress.ts --full`）**：**`36 / 36` 项套件全绿**（含 TypeScript 严格模式 `typecheck` 0 错误）。
2. **四大单一真值源零漂移**：
   * 文法真值源（`next/00` / `E1`、`E5`）：`142` 条 EBNF 产生式、`49` 个保留字，往返打印恒等通过；
   * 诊断真值源（`next/08` / `E2`）：`127` 个登记诊断码（含 7 退役）、`20` 个别名、`23` 个运行期故障名；
   * 属性真值源（`next/09` / `E3`）：`11` 个登记属性；
   * 内建真值源（`next/10` / `E26`）：`27` 类内建类型、`3` 类内建错误、`50` 个标量常量、`352` 个内建方法（`.jni` 展示蓝图与编译器表双路生成一致）。
3. **可执行语料与公理覆盖**：
   * 规范诊断语料（`spec_corpus` / `E16`）：共 **`821` 条**，已放开范围 **`run 758 / 758` 100% 通过**（待后续切片放开 `gap` 59 条、`known` 4 条）；
   * K0 内存公理语料（[`35_k0_axiom_examples.md`](../design/specs/tests/35_k0_axiom_examples.md) / `E14`）：共 **`74` 条**，已放开范围 **`run 32 / 32` 通过**、`parse 39 / 39` 通过；
   * 基准冒烟（`benchmarks/seed_10` / `E13`）：**`20 / 20`** 个 `.jni` / `.jn` 文件零诊断通过检查。
4. **默认拒绝健全性矩阵与差分模糊（零漏报铁证）**：
   * 视图逃逸矩阵（`E27`）：**`1,155` 格**，异常 **0**；
   * 类型健全性矩阵（`E28`）：**`3,099` 格**，异常 **0**；
   * 规则健全性矩阵（`E29`）：**`67` 格**，漏报 **0**、码不符 **0**；
   * 视图转换网格 v2（`E32`）：**`3,143` 格**（正向 `2,483/2,483`，负向 `660/660`）；
   * 参考执行差分（`E23`）与多算子 AST 变异模糊（`E24`）：内存健全性缺陷 **0**、类型健全性缺陷 **0**；
   * 能力缺口门禁（`E34`）：被接受单元中 `capability` 类 `skip()` 与本地/已装载模块 `external` 放行均为 **0**。

---

## 5. `v0.2` 准出门禁与后置边界

### 5.1 `v0.2` 版本准出硬门禁（Gate Criteria）

1. **同步规范卷成熟度门禁**：`core/00`–`05`、`surface/01`–`03`、`next/00`、`next/01`、`next/04`、`next/05`、`next/07`、`next/08`–`10` 全部为 **“现行”**，`next/03` 同步单线程部分纸面推演与实现未决项清零。
2. **检查器与 `jrt` 健全性门禁**：同步范围全部 `spec_corpus` 正反例与 35 号公理语料 `run` 100% 通过；三维矩阵、`ref_exec` 与多种子 `fuzz` 保持 **0 内存违例 / 0 类型违例**；被接受单元 `capability` 跳过为 **0**。
3. **第一版 C99 后端与 `libjenny_rt v1` 原生门禁**：
   * 全量同步正例语料、35 号同步公理与 `seed_10` 在 C99 后端编译运行通过，与 `jrt` 返回值、故障码及审计事件流（析构次序、守卫进出、GC 根四项审计）**差异为 0（目标值，待实测）**；
   * Clang / GCC 开启 **ASan / UBSan / LSan 报错为 0（目标值，待实测）**；`libjenny_rt v1` 按需裁剪（无 GC 程序不链 GC、`rc_only` 发布版不链追踪器）验证通过。
4. **独立复验通过**：`S2.8` 与 `M0.2.3`（第一版 C99 后端）均经独立验收线只读复验通过并落盘报告。

> **出口核对实测（2026-12-09，`develop` `bb6373c6`，Linux `aarch64`，[报告](../tests/2026-12-09_v0_2_exit_check.md)）**：第 1 条——`R01`–`R17` 全入 `ZERO_DEBT_VOLUMES`，`E15` 受控五维全 `0`；`RT-Vol.1`～`04` 均 `v2.2` 已拍板。第 2 条——`regress --full` 50/50（`E16` run 3194/3194、`E14` run 50/50、`E23`/`E24` 健全性缺陷 0/0、`E34` capability 跳过 0、`E16x` 5 遍 + CLI 抽检差异 0），新种子 `fuzz` 20280040 健全性缺陷 0/0、审计缺陷 0。第 3 条——`c99_diff --full --sanitize`（Clang 21.1.8，ASan/UBSan/LSan）760/92/8/0、`G6` 5 档裁剪 5/5；**GCC 15.2.0 未达标**：生成码 `const void **` 传 `void * const *` 编译失败（常驻档 6 项、全量 11 项，基线既有，登记 [`D436`](../ledger/compiler.md#d436)），是否计入本条待用户裁定；Windows `x64`/`i686` 数字为实施方宿主自测，验收宿主无法复现。第 4 条——满足。另 `formal_lags=0`、开放 🔴 Major 0；在用临时措施 `T20`～`T22` 待用户拍板延期。
>
> **出口收口补记（2026-12-10）**：GCC [`D436`](../ledger/compiler.md#d436) 已修复并验收（`bfebdb21`，Clang/GCC 双编译器全量消毒器全绿，`E50` 增 GCC 常驻档）；全部 3 项在用临时措施 `T20`～`T22` 已随 `Ref-1a`/`Ref-1b`/`Std-Found-2a` 退役归零；Windows 本机 `regress` 达成 50/50（`1cfe16fe`）；`jenny test` 默认后端已按用户裁定改为 `jrt`（`--backend=js`，显式 `--backend=c99` 走 C99）。用户选定以当前零 `TEMP` 的 `develop` 合入 `master` 并打 `v0.2.0` 标签。

### 5.2 明确后置到后续版本的非目标

* **后置至 `v0.3` (`Jenny-Std v1`)**：`next/06` C FFI 完整规范闭环与同步宿主 OS PAL、批次 2D 语言表面与容器增量（`iter fn`/`yield`、枚举判别值、多行/原始串、`StringBuf`/`Format`、`HashMap`/`VecDeque`）、第一版官方标准库 `library/std` 全模块建设、静态检查消除优化，以及同步场景跨语言大模型对照实验。
* **后置至 `v0.4` (`Jenny-Fiber & Concurrency`)**：`next/02` 多线程同步与结构化异步纤程（`async fn`、`Fiber`、`shared`、`AtomicHeap`/`AtomicShared`、`FiberLocal`/`ThreadLocal`）、`libjenny_rt v2`（`runtime/05`–`07` 工作窃取调度器、等待图、双字 CAS 与异步 I/O 反应器）及并发标准库。
