# `next/` 规范全量实现与解释器运行期验证整体规划（M2b–M6）

> **状态**：草案（2026-10-29 立项，待审阅 §6 待裁定项）
> **前置**：
> - 公理层与 K5 联合核对通过，落地批次 B0–B7 已全部完成（[`k5_landing_batches_plan.md`](./k5_landing_batches_plan.md)），[`core/00`–`05`](../design/specs/core/00_memory_model.md) 与 [`next/00`–`05`](../design/specs/next/00_syntax_and_control_flow.md) 规则已同步；
> - 编译器 C1 前端（133 条产生式全量可解析）、C2（M1 所有权底座）、C3（M2 视图溯源 + K-1 两层摘要 `FlowImpl`）已准出（[`2026-10-28_m2_exit_report.md`](../tests/2026-10-28_m2_exit_report.md)）；
> - 规范语料（[`spec_corpus_plan.md`](./spec_corpus_plan.md)，96 码 218 条）与 K0 公理语料（[`35_k0_axiom_examples.md`](../design/specs/tests/35_k0_axiom_examples.md)，71 条源码 + 13 条 `A13-R` 运行时故障注入）已就位；
> - M2b-1 JS 参考执行与 `jrt` 审计运行时已完成 R0–R5（[`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md)，299 单元差分健全性缺陷为 0，`seed_10` 19 个蓝图测试块全过）。
> **定位**：在不跳步、不饶过门禁的前提下，利用已建成的 **JS 参考执行 + `jrt` 审计运行时** 作为伴随式运行期验证底座，将 MVP 剩余里程碑（M3、M4）与 `next/` 扩展卷组（M5、M6，对应组件 `K-2`–`K-7`）全部实现并完成静态 + 运行期双向差分验证，最终推动 `next/` 各卷升格为“现行”并与 C99 后端（M2b-2）对齐。

---

## 1. 现状盘点与核心路线调整

### 1.1 四个维度的就绪度

| 维度 | 已有基础 | 剩余缺口 |
| :--- | :--- | :--- |
| **规范与公理层** | `core/00`–`05`、`surface/01`–`03`、`next/00`、`08`、`09` 为现行；`next/01`–`05`、`07` 的 L0 安全公理已随 K5 B0–B7 全部落入条文 | 仅 [`next/06_domain_boundary.md`](../design/specs/next/06_domain_boundary.md)（Part A 跨域迁移通道 API、Part B `raw T` FFI 细则）仍含 `🔬` 待拍板；`next/03` M-S06（域结束协议独立成节）与 D-2 暂缓 |
| **编译器前端与静态检查** | 133 条产生式（含全部 `next/` 语法）已可解析为 Surface AST，由 `feature_gate.ts` 报 `E0109` 门禁；96 诊断码中 39 码已实现（`spec_corpus` `run` 93/93） | 静态检查待实现：M3（14 码）、M4（4 码）、M5（25 码）、M6（14 码）、`next/01` traits（3 码），共 `gap` 123 条、`known` 2 条 |
| **JS 解释器与 `jrt` 运行时** | `jrt.ts` 已具备存储单元 `Cell`（带代际号 `gen` 与 `dead`）+ 资源 `Res`（带 `rc` 与 `dropping`）+ 位置引用 `Loc`；`gen.ts` / `run.ts` / `ref_exec.ts` 已打通 MVP 核心层 `A1`–`A6` | 待扩展：`dyn Trait` 装箱与分发、`new stack` 帧栈、`HandleTable` 与 `borrow` / `rcheck`、`ArenaTable` 与 `KR` 读者计数、`gc` 统一 RC + `KA`/`KB` 守卫 + 整堆后备追踪、确定性 `Fiber` 状态机与 `pin_count`、`FiberLocal`/`ThreadLocal` 槽与域结束七步 |
| **验证与回测基线** | [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) E1–E23 全绿（23/23） | M2b-1 剩 R6（变异模糊 `fuzz.ts`）与 R7（准出）；35 号剩 `gap` 4 条、`parse` 36 条、`A13-R` 13 条待实跑 |

### 1.2 核心战略调整：以 `jrt` 解释器先行贯通 M3–M6，C99 后端统一后置

原 [`compiler_rearchitecture_plan.md`](./compiler_rearchitecture_plan.md) §4 / §8 设想在 M2 后即写 C99 后端（M2b-2），并在 M5 写 C99 运行时原型（K-6）。鉴于 M2b-1 的 `jrt` 审计运行时已经跑通且展现出极强的检出能力，本规划作出以下路线优化：

1. **静态检查与 `jrt` 运行期验证同步演进**：从 M3 到 M6，每放开一批语言特性，同时实现**编译器静态检查**与 **`jrt` 参考执行语义**，立刻用 `spec_corpus`、35 号语料与 `ref_exec.ts` 做“静态诊断 ↔ 运行期真实违例”双向差分；
2. **`jrt` 承接 K-6 的首发运行期验证职责**：在 `jrt` 的 `Cell / Res` 架构上直接实现统一句柄表、Arena 表、GC 统一引用计数 + 确定性后备追踪器、单线程确定性协作式 `Fiber` 调度器（`DeterministicSim`）及域结束七步状态机，先行跑通 35 号全部 `A13-R1`–`R13` 故障注入测试；
3. **C99 后端（M2b-2 + K-6 C99 实现）移至阶段 4**：待 M3–M6 全部规则经解释器验证零健全性缺陷、`next/` 规范稳定升格为“现行”后，再抽出共用降级层 `backend/lower/` 实现 C99 后端，并以 `jrt` 的析构事件流与执行结果作为黄金真值（Oracle）做第二轮差分。这样避免在语义打磨期双线维护 JS 与 C99 两套后端。

---

## 2. 阶段划分与依赖总图

全路线分为五个阶段（阶段 0 至阶段 4），严格按组件依赖序推进：

```mermaid
flowchart TD
    P0["阶段 0：M2b-1 收口 (R6–R7)\n完成变异模糊 fuzz.ts 与 M2b-1 准出报告"]
    P1["阶段 1：M3 + M4 + next/01 (类型良构 / Trait / 谓词封闭表 K-2 / Effect / 模块图)\n打通声明规则、new 组合矩阵、Trait/dyn、六大类型谓词与擦除点推导事实并入"]
    P2["阶段 2：M5 vNext 内存模型底座 (next/07 + next/05 + next/04 + next/03)\n静态检查 K-4/K-5 + jrt 运行时 K-6：new stack / Handle / Arena / GC + 域结束七步"]
    P3["阶段 3：M6 vNext 异步与并发域 (next/02)\n静态检查 K-3/K-7 + jrt 确定性纤程调度：async mut 帧固定 / 投递分流 / FiberLocal"]
    P4["阶段 4：next/06 拍板 + 全卷升格“现行” + C99 后端对齐 (M2b-2)\nnext/01–07 升为现行规范；C99 后端与 jrt 事件流端到端差分"]

    P0 --> P1 --> P2 --> P3 --> P4
```

**关键依赖关系说明**：
- **为什么 `next/01`（Trait 与泛型）并入阶段 1（在 M5/M6 之前）**：`next/02`–`05` 的宿主承载检查（`TreeOnly`、`ArenaStorable`、`DomainBound`、`MayContainStrongGc`）与并发边界（`Send` / `Sync`）全部依赖 [`next/01_traits_and_generics.md`](../design/specs/next/01_traits_and_generics.md) §4.1 的内建标记特征与 §4.3 的**谓词封闭表（组件 `K-2`）**；擦除载体（`dyn Trait` / `heap dyn` / `heap fn`）也是 K5 `M-K5-06`（擦除点推导事实并入）的前置载体。
- **为什么 M5（同步存储域）先于 M6（异步与并发）**：冷 `Fiber` 的 `FrameBorrows`（含 `gc` 见证锚定根 `{w}` 与 `arena` 借用绑定 `{b}`）、跨 `.await` 的 guard 持有、域结束七步的第 1 步与第 2–7 步衔接，均以 `gc`、`arena`、`handle`、`borrow` 的类型与守卫机制（`K-4`、`K-5`、`K-6`）为前置。

---

## 3. 分阶段切片规划与验收标准

每个切片遵循 [`git_commit_convention.md`](./git_commit_convention.md)：一次实现提交 + 一次 `docs` 日志与 `MEMORY.md` 提交；每切片结束必须满足 `regress.ts` 全绿且 `ref_exec.ts` **健全性缺陷 = 0**。

### 3.1 阶段 0：M2b-1 收口（核心层 `A1`–`A8` 解释器闭环）

依据 [`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md) §6 剩余两片：

| 切片 | 内容 | 准出标准 |
| :--- | :--- | :--- |
| **M2b-1 R6** | **差分模糊（`compiler/tools/fuzz.ts`）**：对 `seed_10`、`spec_corpus` 与 35 号语料做保持语法可解析的 AST 变异（删/加 `own` 与 `mut`、交换相邻语句、插入 `drop x` 或额外读取、跨块移动绑定），批量执行检查器与 `jrt` 差分并自动最小化反例；入回测 E24 | 健全性缺陷（检查器接受 ∧ `jrt` 违例或泄漏）= 0；产出实测误拒率与变异步数统计 |
| **M2b-1 R7** | **准出与独立复验**：撰写 `docs/tests/` 准出报告，完成独立只读复验 | [`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md) §7 六项指标全满足 |

---

### 3.2 阶段 1：M3 + M4 + `next/01` —— 类型良构、Trait/泛型、谓词封闭表与 Effect（组件 `K-2` + `C4`）

对应规范：[`core/01`](../design/specs/core/01_types.md)、[`core/04`](../design/specs/core/04_errors_and_effects.md)、[`surface/02`](../design/specs/surface/02_modules_and_blueprint.md)、[`surface/03`](../design/specs/surface/03_stdlib_surface.md)、[`next/01`](../design/specs/next/01_traits_and_generics.md)。

| 切片 | 静态检查器实现 | `jrt` 解释器与降级扩展 | 验收语料（`gap/known` $\rightarrow$ `run`） |
| :--- | :--- | :--- | :--- |
| **S1.1 声明规则、类型良构与 `new` 组合矩阵** | 1. 声明处类型可见（`E0311`）与字面量无上下文定型拒绝（`E0312`），同批迁移旧测试中未标注的局部变量（关闭 F6）；<br>2. 字面量越界（`E0313`）、结构体字段重复/缺失/未知（`E0314`、`E0315`）、枚举 `match` 穷尽检查（`E0319`）、`val` 可反驳模式拒绝（`E0320`）；<br>3. `new` 引用构造器直接嵌套禁令（`E0304`）、实例化后组合矩阵检查（`E0305`）、`new` 缺初始化体（`E0306`）、`drop` 作用于非拥有位置（`E0307`）；<br>4. 错误载荷 `TrivialCopy ∧ Send` 检查（`E0217`）与 `parent` 链唯一性（`E0218`）；<br>5. 修复已知编译器缺陷 F3（`if is` 条件位置字段模式解析）与 F4（`import .*` 报 `E0501`）。 | 1. 结构体字段默认值按声明顺序求值（收口 R2 G8）；<br>2. 补齐错误类型合成方法 `message()`、`declared_message()`、`format()` 及 `parent` 链在 `jrt` 中的完整运行行为；<br>3. `ref_exec.ts` 驱动器支持原本因 F3、`E0315`、`E0320` 跳过的用例。 | • `spec_corpus`：`E0217`、`E0218`、`E0304`–`E0307`、`E0311`–`E0315`、`E0319`、`E0320`、`E0501`（共 29 条）全部转 `run`；<br>• `known` 缺陷清零（2 $\rightarrow$ 0）。 |
| **S1.2 Trait、泛型实例化与谓词封闭表（`next/01` + 组件 `K-2`）** | 1. 放开 `trait`、`impl Trait for T`、`dyn Trait`、`heap fn` 的 `E0109` 门禁；<br>2. Trait 声明、默认方法、包级孤儿规则（`E0506`）、实现方法签名与契约里氏兼容性（`E0507`）、缺失方法检查（`E0508`）、关联类型点号投影 `T.Item`；<br>3. 泛型定义处抽象形参判定（默认保守 vs `<T: TrivialCopy>` / `<T: SharedValue>` / `<T: Send>` / `<T: Sync>`）；<br>4. **组件 `K-2`**：按 [`next/01 §4.3`](../design/specs/next/01_traits_and_generics.md) 实现六大类型谓词（`IsView`、`TreeOnly`、`DomainBound`、`ArenaStorable`、`MayContainStrongGc`、`NeedsDrop`）与 `Send`/`Sync` 封闭判定表；<br>5. 落地 `E0213`（含 `gc` 或 `TreeOnly` 类型禁定义用户 `drop` 钩子）、`E0327`（`ArenaStorable` 检查）、`E0335`（`TreeOnly` 禁入 [`core/00 §11 A12`](../design/specs/core/00_memory_model.md) 非树宿主表）；<br>6. 擦除入口检查：视图或 `TreeOnly` 装箱进 `heap dyn` / `gc dyn` / `heap fn` / `gc fn` 时按封闭表拦截（`E0203` / `E0335`）。 | 1. 泛型函数调用点在 `gen.ts` 中注入实例化类型字典（携带 `type_id`、`TrivialCopy`、`NeedsDrop` 等谓词），使泛型结构体与泛型函数在 `jrt` 中可执行；<br>2. 实现 `dyn Trait`（栈借用视图）与 `heap dyn Trait`（独占装箱）胖指针 `{loc/box, vtable, type_id}`、动态方法分发及 `.try_as<T>()` 向下转型；<br>3. 实现 `heap fn` 装箱闭包与 `[own x]` 捕获求值，修复 M2 遗留的 `heap fn` 体内 `own` 捕获误报 `E0201`（`m-2`）。 | • `spec_corpus`：`E0506`–`E0508`、`E0213`、`E0327`、`E0335` 转 `run`；<br>• 35 号：`A10-N1`、`A12-N1` 转 `run`；<br>• `spec_audit` D3 中 `next/00` `heap fn` 误报消除。 |
| **S1.3 Effect 推导、边界证明与模块图（M3 后半 + M4）** | 1. **`effect_inferencer`**：全函数图推导 6 个能力标签（`Net`/`FileSystem`/`Env`/`Process`/`IO`/`Unsafe`）+ `Lock` + 3 个域局部诊断事实（`AllocGC`/`AllocHandle`/`AccessDomainLocal`）；<br>2. **M-K5-06 擦除点事实并入**：函数值转换、闭包构造、`dyn` 擦除时将被调体/Trait 实现体的推导事实并入当前外围函数；<br>3. 模块边界 `allow_effects` 校验（`E0204`）与 `mask [Unsafe]` 消解检查；<br>4. **朴素 `BoundsProver`**：识别 `guard i >= 0 && i < xs.len()` 与 `for i in 0..xs.len()` 区间约束，校验 `uncheck(seq)` 围栏（`E0711`）；<br>5. **模块图与门禁（M4）**：循环依赖检测（`E0502`）、可见性检查（`E0504`）、蓝图契约漂移检测（`E0905`）。 | 1. `run.ts` 支持多模块目录联合装载（解析 `import` 并将同包模块链接进同一 `vm` 上下文）；<br>2. 验证 35 号 `A8-P2` 默认下标越界故障 `INDEX_OUT_OF_BOUNDS` 先于访问抛出。 | • `spec_corpus`：`E0204`、`E0711`、`E0502`、`E0504`、`E0905` 转 `run`（**至此 MVP M1–M4 全部 55 个现行码 + `next/01` 全部 `run` 通过**）；<br>• 35 号：`A8-P1`、`A8-N1`、`A8-P2` 转 `run`。 |

---

### 3.3 阶段 2：M5 —— vNext 内存模型底座（`next/07 + 05 + 04 + 03`，组件 `K-4`、`K-5`、`K-6[jrt]`）

对应规范：[`core/05`](../design/specs/core/05_storage_classes.md)、[`next/03`](../design/specs/next/03_gc_and_managed_heap.md)、[`next/04`](../design/specs/next/04_arena.md)、[`next/05`](../design/specs/next/05_handle_and_runtime_borrow.md)、[`next/07`](../design/specs/next/07_stack_dynamic_alloc.md)。

| 切片 | 静态检查器实现 | `jrt` 审计运行时扩展（`K-6` JS 参考实现） | 验收语料与运行级验证 |
| :--- | :--- | :--- | :--- |
| **S2.1 栈动态分配与 `new` 选项（`next/07`）** | 1. 放开 `new stack` 与 `new(...)` 选项门禁；<br>2. 检查 `new` 选项合法性（`E0308` 未知选项、`E0310` `new stack` 缺 `fill` 或长度非整数、`W0303` 冗余选项）；<br>3. `new stack [n]T { fill: v }` 定型为 `[]T`，赋予 `Origin = {LocalFrame}`（自动接入 M2 视图逃逸检查与 M6 跨 `.await` 地址引用检查）。 | 1. `jrt` 新增帧栈缓冲分配器 `allocStack(n, fillVal)`：长度 `< 0` 或超单次上限抛故障 `STACK_ALLOC_FAILED`；<br>2. 绑定在函数帧出口或所属循环迭代回边（循环折叠，[`next/07 §4`](../design/specs/next/07_stack_dynamic_alloc.md)）立即将底层 `Cell` 标为 `dead`，捕获任何悬垂切片读取。 | • `spec_corpus`：`E0308`、`E0310`、`W0303` 转 `run`；<br>• 新增 `new stack` 运行期生命周期、循环回边失效与 `STACK_ALLOC_FAILED` 单元测试。 |
| **S2.2 Handle 统一句柄表与 `borrow` / `rcheck`（`next/05`，组件 `K-4` 前半）** | 1. 放开 `handle T`、`borrow T`、`borrow(mut) T`、`rcheck`、`PlaceCall`（`.get_mut()?`）门禁；<br>2. `new handle T { ... }` 产生 `AllocHandle` 推导事实；`h.get()` / `h.get_mut()` / `h.invalidate()` 方法签名与左值 `PlaceCall` 白名单校验；<br>3. `rcheck(x, ...) {}` 围栏内动态下标借用生成 `borrow T`，**围栏出口逃逸检查（`E0227`，`@safe` 不豁免）**；<br>4. 句柄 guard 逃逸告警（`W0201`）与 `@safe("...")` 属性消解；<br>5. 守卫存活区间内对同一宿主调用可重入/可能失效操作的静态拦截（`E0309`，M-S03 口径）。 | 1. `jrt` 新增每域统一 `HandleTable`：表项 `{cell, gen, type_id, borrow_rc, state}`；`gen` 达 `u32::MAX` 饱和即永久退役表项（`M-V4-02`）；<br>2. 实现 C15 空值与观测规范化：失效句柄观测时将调用方槽位静默规范化为 `null`，并返回 `HandleError.Invalid`；读写锁冲突返回 `HandleError.Borrowed`；<br>3. guard 作为 `Res` 挂载在 σ 槽上，在 `return`、`?`、分支汇合、`own` 易主等所有出口恰好解锁一次；<br>4. `rcheck` 在目标存储单元上增减运行期读锁计数，写/移交/析构撞上活跃读计数立即抛 `RUNTIME_BORROW_VIOLATION`，计数溢出抛 `BORROW_COUNT_OVERFLOW`。 | • `spec_corpus`：`E0227`、`E0309`、`W0201` 转 `run`；<br>• 35 号：`A9-P1`、`A10-P1`（三出口计数归零断言）、`A10-N2`、`A11-N2`（`HandleError.Invalid`）、`A15-P1` 全部实跑通过。 |
| **S2.3 Arena 胖指针、品牌染色与 KR 守卫（`next/04`，组件 `K-4` 中段）** | 1. 放开 `arena T`、`arena(mut) T`、`arena('a) T`、`BumpArena<'a>` 门禁；<br>2. 品牌类型染色：每求值新鲜铸造、写一次、参数品牌声明、**kill 点溯源（含 M-F2-02 `mut` 传参 kill 点）**，虚假或冲突品牌报 `E0321`，结构体多品牌字段报 `E0332`，品牌收窄缺 `narrow_to()` 报 `E0330`；<br>3. `arena(mut) T` 载荷须 `TrivialCopy ∧ ¬IsView`（`E0323`）、禁止取视图（`E0324`）、只读 `arena T` 禁止字段写（`E0325`）；<br>4. 静态可判域先死即返回报 `E0322`；不带品牌的 `arena T` 未经 `get()` / `get_opt()` 且无静态同寿证明直接访问报 `E0329`；<br>5. **D6-a′ 落地**：从 `arena` 派生的视图禁止跨函数返回或写入 `mut`（`E0328_ARENA_VIEW_ESCAPES_CALL`）。 | 1. `jrt` 新增 `ArenaTable`：表项 `{gen, readers, cells, deferredFree}`；`BumpArena.new` 分配表项；<br>2. `new arena(a) T` 校验 `ArenaStorable` 并在域内分配 `Cell`（容器冻结，`arena str` 复制文本并支持零拷贝切片）；<br>3. `node.get()` / `get_opt()` 校验 `gen`，成功时创建的借用绑定持有隐式守卫 `KR`（`readers++`，绑定作用域结束 `readers--`）；<br>4. `BumpArena` 析构时：`gen++`（饱和则退役表项）；若 `readers == 0` 立即将域内全部 `Cell` 标 `dead`；若 `readers > 0` 则延迟到最后一个 `KR` 释放时再标 `dead`；失效访问返回 `ArenaError.Invalid`。 | • `spec_corpus`：`E0321`–`E0325`、`E0328`–`E0332`（共 20 条）全部转 `run`；<br>• 35 号：`A11-N1`、`A11-P1`（`ArenaError.Invalid` 运行级断言）、`A15-N1` 转 `run`。 |
| **S2.4 GC 托管堆：统一 RC、隐式守卫 KA/KB、后备追踪与域结束（`next/03`，`K-4` 后半 + `K-5` + `K-6`）** | 1. 放开 `gc T`、`gc(weak) T`、`gc fn`、`gc dyn` 门禁；`new gc` 产生 `AllocGC` 推导事实；<br>2. 托管对象禁派生视图（`E0215` 路径与调用点检查）、禁跨宿主部分移出（`E0208`）、终结安全与弱引用规则（`E0333`、`E0334`）；<br>3. **组件 `K-4`（`gc` 隐式守卫）**：经 `gc` 共享路径借用或写字段时，定位路径上最后一个 `gc` 对象 $O$（含可空窄化引理 W），织入 `KA`（保活计数）与 `KB`（内容读写锁），实施 [`core/05 §12.2`](../design/specs/core/05_storage_classes.md) 的 E-1（写检查永不消除）/ E-2 / E-3 静态消除，静态可证同根读写冲突直接报错；<br>4. **组件 `K-5`（引用计数织入）**：复制强引用 `retain`、作用域出口/覆写 `release`、`own` 移交零计数易主。 | 1. `jrt` 实现 `gc` 资源精确 `rc`（A16）：`rc == 0` 立即析构并级联释放子引用；`rc` 达上限时**撤回递增并抛可恢复故障 `REFCOUNT_OVERFLOW`**；<br>2. 实现弱引用侧表 `WeakTable`（`weak()` / `upgrade()`，代际号饱和退役）；<br>3. 实现 `KA` / `KB` 运行期守卫与写检查点（F-4 白盒写原语足迹），冲突抛 `RUNTIME_BORROW_VIOLATION`；<br>4. **确定性后备追踪器 `collectCycles()`**：从栈帧槽与复合根出发做 mark-sweep，对不可达白对象环按 [`next/03 §6.4`](../design/specs/next/03_gc_and_managed_heap.md) 逐边拆解、逐对象提交 `DEAD`；<br>5. **域结束七步与 K7 三层续点状态机**：支持在任意清理阶段注入可恢复故障，验证续点不重做、二次故障升为致命 `FAULT_DURING_TEARDOWN`。 | • `spec_corpus`：`E0208`、`E0215`、`E0333`、`E0334` 转 `run`（**至此 M5 全部 25 码 100% `run` 通过**）；<br>• 35 号：`A9-N1`、`A16-P1`（零计数易主与级联释放断言）、`A16-N1`（`REFCOUNT_OVERFLOW`）转 `run`；<br>• 35 号 **8 条运行时故障注入用例 `A13-R2, R3, R5, R6, R7, R9, R10, R11` 全部实跑通过**（**M5 准出**）。 |

---

### 3.4 阶段 3：M6 —— vNext 异步纤程、并发与域局部槽（`next/02`，组件 `K-3`、`K-7`）

对应规范：[`next/02_concurrency_and_fiber.md`](../design/specs/next/02_concurrency_and_fiber.md)、[`core/05`](../design/specs/core/05_storage_classes.md) §5（异步帧）与 §10（`FiberLocal` 槽）。

| 切片 | 静态检查器实现 | `jrt` 审计运行时扩展（确定性纤程与并发模拟器） | 验收语料与运行级验证 |
| :--- | :--- | :--- | :--- |
| **S3.1 `async fn` 状态机、`FrameBorrows` 与 `async mut` 原地借用固定（组件 `K-3`）** | 1. 放开 `async fn`、`.await` 门禁；检查 `.await` 仅在异步上下文（`E0701`）、`drop` 钩子禁含 `.await`（`E0222`）；<br>2. **A7 地址稳定检查（`E0712_ADDRESS_REF_ACROSS_SUSPEND`）**：跨 `.await` 存活的一切地址引用（视图、借用绑定、`mut` 形参）按目标存储可移动性判定，禁止指向帧内可变容量容器缓冲或可搬移存储；<br>3. **冷 `Fiber` 的 `FrameBorrows` 计算**：按形参落点收集来源令牌，含 **M-K5-05 经 `gc` 共享路径借用实参的调用方见证锚定根 `{w}`（最小词法块作用域）**，使冷 `Fiber` 纳入 M2 视图逃逸与冻结检查（`E0203`、`E0207`、`E0202`）；<br>4. **`async mut` 原地借用与独占区间（M-H1-01）**：从打包入冷 `Fiber` 起至该 `Fiber` 被 `.await` 或 `drop` 消费止（含经 `own` 移交后的新绑定），冻结出借位置（`E0106` / `E0201`）。 | 1. `gen.ts` 将 `async fn` 降级为可步进的 Continuation 状态机（或 JS Generator 包装），`jrt` 提供单线程确定性调度器；<br>2. 冷 `Fiber` 创建即在 `jrt` 登记为树形资源（持有形参槽与隐式守卫 `{w}` / `{b}`），未 `.await` 直接 `drop` 时按冷帧出口逆序释放形参与守卫；<br>3. **出借帧固定计数 `pin_count`（M-H1-01）**：`async mut` 借出栈帧局部时，目标帧 `pin_count++`；`jrt` 在每个挂起点模拟“未固定帧重分配地址”，若 `pin_count == 0` 的帧地址引用跨挂起点即触发 `STALE_REF`，而固定帧保持地址有效；<br>4. **取消协议 `(a′)`**：父帧在 `.await` 处被取消时，先驱动子帧走完取消展开、减 `pin_count`、再按 LIFO 析构父帧局部。 | • `spec_corpus`：`E0222`、`E0701`、`E0712` 转 `run`；<br>• 35 号：`A3-N8`、`A3-N9`、`A3-P3`、`A3-P4`、`A7-N1`、`A7-N2`、`A7-P1`、`A9-N4`、`A9-N5`、`A9-P3`、`A13-N1`、`A13-P1`（共 12 条）全部实跑通过。 |
| **S3.2 结构化并发、投递分流与 `shared` 同步原语（`next/02 §2–§8`）** | 1. `fiber.scope` 与 `spawn_local` 要求闭包字面量（`E0224`），子任务闭包体按异步上下文检查；<br>2. **三类投递入口分流检查（`E0704`）**：`spawn_local`（同域，禁逃逸）、`SyncContext.spawn`（要求帧 `Send`）、`WorkPool.spawn_parallel`（要求帧 `Send` + 捕获满足 `Send`/`Sync` + 推导集不含 `AllocGC | AllocHandle | AccessDomainLocal`）；<br>3. **M-K5-06 外部传入点合龙**：`heap fn` / `heap dyn` 的 `Send` 构造点许可证明（`P` 策略）加查被调体/方法体不含域局部推导事实；借用实参构造的冷 `Fiber` 标 `¬Send`（`M-K2-10`）；<br>4. 同步入口阻塞检查（`E0703`）、持锁跨 `.await` 拦截（`E0705`）、锁重入/死锁静态诊断（`E0707`、`W0708`、`W0710`）；<br>5. `LocalChannel` 与 `CompletionFuture` / `CompletionSender` 禁承载 `IsView` 与 `TreeOnly`（`E0203`、`E0335`）。 | 1. `jrt` 实现 `fiber.scope` 结构化并发调度（确定性轮转步进子纤程；首个子任务返回 `err` 或故障时，自动取消其余未完成兄弟纤程并等待其完成析构）；<br>2. 实现 `CompletionFuture` / `CompletionSender`、`Channel<T>` / `LocalChannel<T>`、`shared(mutex/rwlock/atomic) T`；<br>3. 实现锁状态机与中毒传播（写锁持有期间发生可恢复故障拆除时标记 `Poisoned`，后续获取返回 `SyncError.Poisoned`）；<br>4. 实现运行期等待图死锁检测（环路即报死锁故障）与 `ErrorTrace` 定长轨迹栈。 | • `spec_corpus`：`E0224`、`E0703`–`E0705`、`E0707`、`W0708`、`W0710` 转 `run`；<br>• 35 号：`A12-N2`、`A12-P1`、`A14-N1`、`A14-P1`、`A14-N4`、`A14-P2` 转 `run`。 |
| **S3.3 `FiberLocal` / `ThreadLocal` 访问协议与域结束全闭环（组件 `K-7`）** | 1. `@tls static` 与 `ThreadLocal<T>` 禁承载 `DomainBound(T)`（`E0713`）；<br>2. `FiberLocal` / `ThreadLocal` 的 `read` / `write` 回调闭包返回类型 `R` 禁满足 `IsView(R)`（`E0709`）；<br>3. **同键重入静态可判即拒（`E0714_LOCAL_SLOT_SAME_KEY_REENTRY`）**：按访问摘要（E-3′）拦截直接调用链上的同键读写重入；<br>4. **CARD-1 落地**：访问承载 `DomainBound(T)` 的 `FiberLocal<T>` 产生 `AccessDomainLocal` 推导事实，由 `WorkStealing` 投递入口以 `E0704_DOMAIN_LOCAL_SLOT_IN_WORK_STEALING` 拦截；<br>5. 处理 F9（退役不可达的 `E0706` 或合并说明）。 | 1. `jrt` 实现每纤程 `FiberLocal` 槽表与每线程 `ThreadLocal` 槽表：槽状态机 `Uninit` / `Idle` / `Reading(n)` / `Writing` / `Sealed`；<br>2. E-1′ 入口状态检查：经函数值/擦除载体间接调用发生同键冲突时，在触及槽内值之前抛 `RUNTIME_BORROW_VIOLATION`（验证 `A9-N3`）；<br>3. 补齐域结束七步中的第 1 步（活跃纤程取消展开 + `FiberLocal` 按初始化逆序封闭与析构）与第 2.3 步（`@tls` 按初始化逆序封闭与析构），封闭后访问抛 `DOMAIN_SEALED_ACCESS`。 | • `spec_corpus`：`E0709`、`E0713`、`E0714` 转 `run`（**至此 `next/08` 全部现行与 vnext 诊断码 100% `run` 通过！**）；<br>• 35 号：`A9-N2`、`A9-P2`、`A9-N3`、`A14-N2`、`A14-N3` 及剩余 **5 条 `A13-R1, R4, R8, R12, R13`** 全部实跑通过！（**至此 M6 与 35 号全部 84 条用例 100% 准出**）。 |

---

### 3.5 阶段 4：`next/06` 收口、规范全面升格“现行”与 C99 后端对齐（M2b-2）

| 切片 | 内容 | 准出标准 |
| :--- | :--- | :--- |
| **S4.1 `next/01`–`05`、`07` 升格为“现行”** | 核对 [`vnext_domain_maturation_plan.md`](./vnext_domain_maturation_plan.md) §2 五条准出门禁（未决清零、推演 0 🔴、跨卷矩阵无 🔬、示例可解析、编译器 + `jrt` 语料 100% 实跑通过），将 `next/01`–`05`、`07` 卷首成熟度改为**现行**，对应诊断码在 `next/08` 统一由 `vnext` 升为 `现行` | `spec_audit`、`diag-check`、`regress.ts` 全绿 |
| **S4.2 `next/06`（域际边界）裁定与实现** | 对 [`next/06_domain_boundary.md`](../design/specs/next/06_domain_boundary.md) Part A（跨域深拷贝迁移通道）与 Part B（`raw T` 外来内存与 `CStr`）出裁定单并纸面推演；拍板后实现静态检查与 `jrt` 外部句柄模拟 | `next/06` 升为候选/现行 |
| **S4.3 C99 后端与运行时（M2b-2 + K-6 C99）** | 抽出共用降级层 `compiler/src/backend/lower/`，实现 C99 代码生成与 C99 运行时库；将 `seed_10`、35 号与 `spec_corpus` 正例编译为原生二进制（开 ASan/UBSan），与 `jrt` 的输出及析构事件序列做端到端差分；回填各卷 L2 实测数据 | C99 后端与 `jrt` 析构事件序列 100% 一致，ASan/UBSan 零报错 |

---

## 4. 全局里程碑与语料清零追踪表

| 阶段 | 完成后 `spec_corpus` `run` 进度 | 完成后 35 号源码语料 `run` 进度 | 完成后 35 号 `A13-R` 故障注入进度 | 对应组件 |
| :--- | :---: | :---: | :---: | :--- |
| **当前基线**（M2 + M2b-1 R5） | 93 / 218（39 码） | 29 / 71 | 0 / 13 | C1, C2, C3, K-1, `jrt` (R1–R5) |
| **阶段 0**（M2b-1 R6–R7） | 93 / 218 + 变异模糊 E24 | 30 / 71（含 `A2-P3`） | 0 / 13 | `fuzz.ts` |
| **阶段 1**（M3 + M4 + `next/01`） | 140 / 218（60 码，MVP 100% 完成） | 35 / 71（+`A8`, `A10-N1`, `A12-N1`） | 0 / 13 | C4, K-2 |
| **阶段 2**（M5：`next/07, 05, 04, 03`） | 191 / 218（85 码） | 48 / 71（同步存储域 100% 完成） | 8 / 13 | K-4, K-5, K-6 (`jrt`) |
| **阶段 3**（M6：`next/02`） | **218 / 218（全部诊断码 100% 完成）** | **71 / 71（100% 完成）** | **13 / 13（100% 完成）** | K-3, K-7, `jrt` (`DeterministicSim`) |

---

## 5. 风险与质量护栏

1. **防参考执行与检查器同谋（独立性护栏）**：
   - 严守 [`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md) §2 第 2 条：`backend/js/gen.ts` 与 `runtime/jrt.ts` **绝不 import `verify/` 的任何结论**。隐式守卫（`KA`/`KB`/`KR`）、引用计数（`retain`/`release`）、异步帧固定（`pin_count`）在 `jrt` 中按动态求值与作用域事件独立运作，静态消除（E-1~E-3）前后的行为在 `jrt` 中必须一致。
2. **反例先行护栏（AGENTS.md / MEMORY §4）**：
   - 每个切片把 `spec_corpus` 或 35 号的 `gap` 用例翻转为 `run` 时，不仅检查器要报出期望的 `E` 诊断码，还要在 `tests/runtime/` 中将反例送入 `jrt`（绕过静态检查），确认 `jrt` **确实能独立捕获该规则所要防止的运行期后果**（如 `UAF`、`STALE_REF`、`RUNTIME_BORROW_VIOLATION`、`ArenaError.Invalid`、`HandleError.Invalid`）。
3. **单线程确定性并发模拟的边界**：
   - JS 解释器中的 `DeterministicSim` 能 100% 精确验证纤程挂起交错、取消展开、守卫跨挂起点、锁等待图与 `FiberLocal`/`ThreadLocal` 状态机，但无法模拟底层硬件指令重排；硬件级原子内存序由静态 `Send`/`Sync` 封闭判定表（L0）保证，并在阶段 4 由 C99 后端 + TSan 补充验证。

---

## 6. 待裁定项

在启动阶段 0 / 阶段 1 之前，请确认以下事项：

1. **Q3 [`spec_corpus_plan.md`](./spec_corpus_plan.md) §8 挂账的 5 项小问题处置（阶段 1 前置）**：
   - **F3**（`if e is P { a, b } {}` 条件位置字段模式解析失败）：**建议**在 S1.1 修复解析器（在条件表达式上下文中识别模式后的 `{` 为字段模式而非块起始，或按文法消歧规则处理），不改规范示例；
   - **F4**（`import std.io.*` 报 `E0105` 而非 `E0501`）：**建议**在 S1.1 解析器识别 `.*` 并报专门的 `E0501`；
   - **F7**（`E0204` 根包缺少自身 `allow_effects` 授予写法）：**建议**在 S1.3 于 `surface/02 §4` 补一句“根模块或单文件程序可在文件顶层以 `@allow_effects(...)`（或模块头声明）授予本模块入口能力”；
   - **F8**（`SyncContext.block_on` 缺正式签名）：**建议**在 S3.2 于 `next/02 §2.2` 补齐 `pub fn block_on<T, E: Error>(mut self, own task: Fiber<T ! E>) -> T ! E` 签名；
   - **F9**（`E0706` `ThreadLocal` 借用跨 `.await` 在现行闭包访问协议下不可达）：**建议**在 S3.3 将 `E0706` 标为 `退役`（由 `E0709` 闭包禁返视图与 `E0704` `WorkStealing` 禁访问域局部槽完全覆盖），并删除 `EXEMPT.md` 豁免项。
  
用户：按建议裁定。