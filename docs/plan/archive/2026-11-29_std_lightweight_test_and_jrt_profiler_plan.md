# 标准库针对性轻量级测试与 `jrt` 抽象机计数分析器专项方案

> **状态**：📦 **已归档（2026-12-11：切片 `A1`/`A2`/`B` 均已通过独立验收合入，`tools/std_test/` 并已由 `Std-Found-3` 升级接入 `C6` C99 双字长与 `C5` 硬预算门禁；C99 秩相关校准项保留在 [`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) §4）** *(原定稿态：`v3`，2026-12-01 落盘 `Q5` 内存域二维评分模型)*
> **起草 / 修订日期**：2026-11-29 起草 `v1`；2026-12-01 评审修订 `v2` $\rightarrow$ 增补二维内存域评分定稿 `v3`
> **任务单**：[`T-20261129-std-test-profiler-plan`](../../handoff/T-20261129-std-test-profiler-plan.md)、[`T-20261201-std-test-profiler-plan-v2`](../../handoff/T-20261201-std-test-profiler-plan-v2.md)
> **上位与关联计划**：
> - [`2026-11-28_ai_model_training_master_plan.md`](../2026-11-28_ai_model_training_master_plan.md)（三阶段模型训练总纲）
> - [`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md)（§2.4 `std_test_cmd` 预留接口与 FC-3 防泄题约束）
> - [`2026-11-28_phase1_std_construction_plan.md`](./2026-11-28_phase1_std_construction_plan.md)（Wave 1A/1B 标准库打造负载与质量红线）
> - [`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md)（§4 第 3 项 C99 原生基准与 `jrt` 参考指标校准里程碑）
> **涉及核心基线**：[`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts)、[`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts)、[`compiler/src/backend/js/run.ts`](../../../compiler/src/backend/js/run.ts)、[`compiler/src/jenny.ts`](../../../compiler/src/jenny.ts)、[`compiler/src/check_file.ts`](../../../compiler/src/check_file.ts)

---

## 1. 设计背景、数据定位与核心原则

### 1.1 为什么 `std` 不能复用全量 `regress.ts`，而需要专门的轻量级测试与抽象机计数体系？

在编排器 [`std_factory`](./2026-11-28_orchestrator_std_extension_plan.md) 流水线中，单个标准库模块会经历高频闭环（主编码器多轮自愈 + 影子小模型矩阵并发评测 + 验收阶段留出对抗探针）。现有编译器全量回归 [`compiler/tools/regress.ts`](../../../compiler/tools/regress.ts) 存在两重错位：
1. **耗时与关注点错位**：`regress --full --with-cli` 单次耗时数分钟，绝大部分算力花在文法同步、静态负例拒绝矩阵、模糊器与形式化向量上——当任务仅新增或修改 `library/std/` 下的 `.jni` / `.jn` 时，编译器本身并未改动，重复跑编译器回归纯属空转；
2. **评测维度缺失**：`regress.ts` 只回答“编译器坏没坏”，却无法回答标准库建设最关心的四个问题：
   - 修改某个 `std` 基础模块后，依赖它的下游 `std` 模块有没有被破坏？
   - 小模型写出的 `.jn` 是真的满足契约，还是只通过了浅层蓝图用例而在验收留出探针上翻车？
   - 代码在五存储域下的**语义分配次数、显式 `.clone()`、运行期借用守卫获取次数及渐近复杂度阶**表现如何？
   - 从首稿报错、多轮自愈到后续优化迭代，代码的正确性与资源操作计数走出了怎样的**纵向演化轨迹**？

### 1.2 `jrt` 操作计数的客观边界与三层可信度定位（落实 §8.6 + 用户 `Q1` 拍板）

[`jrt.ts`](../../../compiler/runtime/jrt.ts) 本质上是为**验证编译器与内存安全公理正确性**而设计的抽象参考机（例如 `Vec.push` 为捕获 `STALE_REF` 故意在每次调用时重分配整块缓冲区并按旧长度扣 `tick`），它无法模拟 CPU 缓存局部性、分支预测、内联、SIMD 或原生分配器开销。因此，本方案采集的运行期开销数据**统一定位为“`jrt` 抽象机操作计数（参考指标）”，不等同于原生硬件运行性能**，并按可信度严格分三层建模与存储：

| 层级 | 包含内容 | 可信度边界与合法使用范围 |
| :-: | :--- | :--- |
| **`T1` 语义与拓扑计数**<br>*(主信号 · 客观事实)* | 五存储域**语义新建次数**（剔除 `jrt` 为抓 `STALE_REF` 在 `Vec.push`/`reserveVec`/`clearVec` 内部伪造的重分配 `Res`）、显式 `.clone()`、聚合体按值整体复制、各域动态守卫获取（`handle.get` / `arena` / `fenceBorrow` / `gc`）、用户析构钩子、运行期下标/区间检查次数，以及**连续缓冲访存 vs 跨独立堆块单跳解引用 vs 句柄表双跳间接寻址的原始拓扑次数** | 由源程序语义与数据结构拓扑直接决定，不受代价权重主观选择或 `jrt` 最坏情况模拟扭曲（原生后端静态优化可能进一步消掉一部分检查，故安全检查类构成**真实语义上界**）。作为主要观测与对比信号。 |
| **`T2` 旁路代价模型参考量**<br>*(渐近、空间效率与局部性)* | 旁路模拟几何扩容次数 `simVecReallocs` 与搬移元素数 `simVecCopiedElems`、旁路抽象步数 `abstractSteps`、函数热点榜、循环迭代轮数、$\ge 3$ 点规模回归斜率 $\hat{\alpha}_{\text{step}}$，以及基于 64 位规范 ABI 布局与 8 槽 64B 虚拟缓存行窗口算出的**空间效率分 `spaceEfficiency`** 与**内存局部性分 `localityScore`** | 依赖 `JrtProfiler` 独立的旁路代价模型（`cost_model_version`：含几何扩容规则、64 位域头部定额、64B 窗口与四级拓扑权重）及编译产物 `tick` 分布。**用于判断渐近复杂度阶、识别链式指针追逐/块头膨胀，以及同一 `compiler_commit` + 同一 `cost_model_version` 下的相对对比；严禁跨版本直接相减。** |
| **`T3` 原生硬件运行指标**<br>*(本方案不覆盖)* | 真实多级物理 CPU 缓存命中率、TLB 未命中、硬件分支预测、函数内联、SIMD 向量化与 `libjenny_rt` 真实分配器墙钟吞吐 | `jrt` 抽象机不伪造硬件时钟。待 C99 后端与 `libjenny_rt v1` 落地后，在 [`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) §4 第 3 项中用原生基准（墙钟 + 硬件计数器）实测，并对 `T1`/`T2` 指标（含空间与局部性权重）做秩相关校准。 |

### 1.3 核心工程原则（融合 `P1/P2` 与 `Q1`～`Q4` 拍板）

1. **门禁与观测解耦（“对错严守门禁，计数纯记轨迹”——`P2` + `Q2`）**：
   - **功能与内存安全层（阻断硬门禁）**：`C1`（静态零错 + `--gc-policy=forbid` + 效果/`@unsafe` 纪律）、`C2`（蓝图测试及 `ACCEPTING` 阶段的留出对抗探针）、`C3`（`--strict-handles` 零泄漏/零违例/零轻微级事件）、`C4`（包内反向依赖增量联调），以及上述功能测试在默认 `1,000,000` 步预算下的 `StepLimit`（`timeout` 死循环拦截），共同作为硬门禁守住 `library/std` 正确性底线；
   - **抽象机操作计数与规模探针层（零拦截纯记录）**：**不对任何 `T1`/`T2` 计数或 `PERF_*` 标签设门禁阻断**。专用规模探针（`benchmarks/std_probes/` `@N=`）使用独立放宽预算（默认 `20,000,000` 步，目标值待实测）；即使大尺寸点撞上 `StepLimit`，**退出码仍保持 `0`**，仅将该规模点标为 `aborted_timeout: true` 并附 `PERF_STEP_BUDGET_EXCEEDED` 记入轨迹。
2. **完全旁路、零语义入侵（`P1` + `Q1`）**：
   - `JrtProfiler` 纯旁路挂载，**绝不改动 `jrt` 任何可观测正确性行为**（`Vec` 最坏情况重分配抓 `STALE_REF`、违例与故障判定、默认 `this.steps` 预算、`nextId` 与代际号 `gen` 100% 原样保留）；
   - 在**同一 `compiler_commit` 与同一 `cost_model_version`** 下，同一输入的 `T1`/`T2` 计数跨机器逐比特可复现。
3. **默认零代码差异与模块状态守卫（`B7` + `B8` + `Q4`）**：
   - 未开启 `--profile` 时，[`gen.ts`](../../../compiler/src/backend/js/gen.ts) 生成的 JS 与现行基线**逐字节一致**；[`jrt.ts`](../../../compiler/runtime/jrt.ts) 中 `this.prof === null`，关态分支对全量 `regress` 墙钟耗时增量控制在 **`< 3%`（目标值，待切片 `A1` 实测回填）**；
   - 切片 `A1` 同步将 `compiler/runtime/` 纳入 [`state_scan.ts`](../../../compiler/tools/state_scan.ts) / [`state_guard.ts`](../../../compiler/tools/state_guard.ts)（`E37`）扫描范围，从门禁上锁死运行时与分析器零未登记模块级可变状态。

---

## 2. 八维测试数据矩阵与两阶段采集分工（`C1`–`C5` × `M1`–`M3`）

为避免 `std_test.ts` 与编排器职责耦合及影子矩阵并发写文件竞争（对应评审 `B3` + `A4`），测试运行器与编排器遥测收集器采用**“单进程独立产 `C1`–`C5` 快照 $\rightarrow$ 主控单线程归并 `M1`–`M3` 落盘 JSONL”**的流水线：

```mermaid
flowchart TB
    subgraph Runner["tools/std_test.ts（每单/每影子模型独立输出 step_report.json）"]
        C1["C1 静态契约与域洁净度<br/>check + --gc-policy=forbid + 效果/@unsafe 边界"]
        C2["C2 功能测试正确性<br/>自愈期仅跑蓝图测试；ACCEPTING 增跑留出探针"]
        C3["C3 存储域运行期不变量<br/>--strict-handles 零泄漏/零违例/状态差分"]
        C4["C4 包内反向依赖增量联调<br/>仅跑目标模块 + std 内反向可达消费方"]
        C5["C5 jrt 抽象机参考计数 (T1 + T2)<br/>目标模块帧归属过滤 + 旁路规模探针"]
        C1 --> C2 --> C3 --> C4
        C2 -.->|"伴随旁路计数"| C5
    end
    subgraph Telemetry["编排器 std_telemetry.ts（主控单线程原子归并）"]
        M["M1 自愈转移漏斗 + M2 report_issue 摩擦 + M3 Token/LOC"]
        Delta["同 (compiler_commit, cost_model_version) 校验后算 delta"]
        Traj[("perf_trajectories.jsonl<br/>顺序追加 · 零并发写冲突")]
    end
    C4 & C5 -->|"step_report.json"| Delta
    M --> Delta --> Traj
```

### 2.1 平面一：代码质量与参考计数五维指标（`C1`～`C5`，由 `tools/std_test.ts` 产出）

| 维度 | 指标名称 | 具体采集字段与校验口径 | 采集入口与规则出处 | 门禁属性 |
| :-: | :--- | :--- | :--- | :-: |
| **`C1`** | **静态契约与域洁净度** | ① 配对 `.jni`/`.jn`（含 [`D324`](../../handoff/T-20261129-d324-check-scope.md) 合入后的配对体检查）`errors`、`warnings` 及诊断码；② **`--gc-policy=forbid`** 通过性；③ 推导效果集合（Wave 1A 纯计算模块须无宿主 I/O 效果，出处：[`phase1_std_construction_plan.md`](./2026-11-28_phase1_std_construction_plan.md) §2.2）；④ `@safe` 位点清单与 `@unsafe` 计数（Wave 1A `@unsafe` 须为 `0`，出处：同计划 §7 第 5 条） | [`check_file.ts`](../../../compiler/src/check_file.ts) `frontendRun` + 新增只读摘要导出函数 | **硬门禁**（`PREFLIGHT` 容忍警告但记账；`ACCEPTING` 要求零错零警告） |
| **`C2`** | **契约测试与留出差值** | ① 蓝图内置 `jenny_test` 通过率（`blueprint_pass_rate`）；② **仅在 `ACCEPTING` 阶段运行**的验收留出对抗探针通过率（`holdout_pass_rate`）；③ `overfit_gap = blueprint_pass_rate - holdout_pass_rate`（注：因两级全过才算 `gate_passed: true`，通过态下该值恒为 `0`，**仅在留出探针挂红的失败/返工轮次具诊断区分度**） | [`run.ts`](../../../compiler/src/backend/js/run.ts) `runOne` | **硬门禁**（功能测试 `timeout` 含在内，须 100% `pass`） |
| **`C3`** | **运行期安全与状态不变量** | `--strict-handles` 下统计：`leak_count`（`rt.leaks(mark)`）、`violation_count`、`fault_count`、`minor_events`（主柄析构撞存活 guard）、残余 `gc` 守卫/对象；编解码与容器的状态序列差分步数 | [`jrt.ts`](../../../compiler/runtime/jrt.ts) + [`run.ts`](../../../compiler/src/backend/js/run.ts) | **硬门禁**（违例/泄漏/轻微级事件须全为 `0`） |
| **`C4`** | **反向依赖增量联调冲击** | 解析 [`library/std/Tapestry.toml`](../../../library/std/Tapestry.toml) 与模块 `import` 图，求目标模块 $m$ 在 `std` 包内的反向传递闭包 $\text{RevDeps}(m)$，进程内跑 `check` + `run --strict-handles` | [`package.ts`](../../../compiler/src/module/package.ts) 模块图 | **硬门禁**（下游消费方零回归破坏） |
| **`C5`** | **`jrt` 抽象机参考计数（`T1` + `T2`）** | 按**被测目标模块函数帧（`targetInclusive`，排除 `test` 体构造开销）**分存 `T1` 语义操作计数与 `T2` 旁路代价模型指标、`externCalls` 含桩标记、$\ge 3$ 点规模回归斜率 $\hat{\alpha}_{\text{step}}$ 及“`jrt` 观测到的 `PERF_*` 参考标签” | `compiler/runtime/profiler.ts`（新增） | **纯记录零拦截**（含规模探针超预算点亦不阻断退出码） |

### 2.2 平面二：模型与语言表现三维指标（`M1`～`M3`，由编排器 `std_telemetry.ts` 归并记录）

| 维度 | 指标名称 | 具体采集字段与核心观测价值 | 数据源 |
| :-: | :--- | :--- | :--- |
| **`M1`** | **逐码通过与自愈转移漏斗** | `Static Pass@1`、`Functional Pass@1`、`Compile Heal@k`、`Blind Heal@m`；**诊断码状态转移对 `(prev_codes -> next_codes)`**（定位哪条 `fixRecipe` 一轮药到病除，哪条导致小模型修 A 破 B 震荡） | `compiler_loop.ts` `attempts.jsonl` |
| **`M2`** | **上下文充分度与摩擦信号** | `report_issue` 触发率与分类占比（`CONTEXT_GAP` / `CONTRACT_CONFLICT` / `SPEC_FRICTION`）；模型零错完稿时残留的 `Wxxxx` 警告分布 | `attempts.jsonl` + 验收五向归因 |
| **`M3`** | **Token 经济性与实现精炼度** | `prompt_tokens`、静态前缀字节占比、`completion_tokens`、生成耗时；`.jn` 有效 LOC、[`surface_ast.ts`](../../../compiler/src/frontend/surface_ast.ts) `countNodeKinds` AST 节点数、实现膨胀比 `jn_loc / jni_decl_loc` | 执行器回执 + `std_test.ts` AST 统计 |

---

## 3. `jrt` 旁路计数分析器（`JrtProfiler`）详细架构设计

### 3.1 插桩边界、显式循环退栈与测试级异常清栈（修正评审 `A2, C2, C7`）

为兼顾主线 `S2.6` 并行开发安全与精确归属，分析器拆为 **`A1`（纯运行时账本与单测边界）** 与 **`A2`（`gen.ts` 函数帧/循环钩子与目标模块归属过滤）** 两步叠加：

```mermaid
flowchart LR
    subgraph Codegen["切片 A2：backend/js/gen.ts (emitProfileHooks?: boolean)"]
        G0["默认 false：生成 JS 与现行逐字节一致"]
        G1["开启 true：注入函数帧与显式循环标签后退栈<br/>rt.profEnter / rt.profExit<br/>rt.profLoopEnter / rt.profLoopIter / 标签块后 rt.profLoopExit"]
    end
    subgraph Runtime["切片 A1：compiler/runtime/profiler.ts + jrt.ts + run.ts"]
        R1["单测边界显式生命周期<br/>runOneInner 入口/全出口调 profBeginTest / profEndTest<br/>异常中断标 aborted:true 并清栈，零跨测污染"]
        R2["旁路 T1 语义计数 + T2 Vec 模拟几何容量代价模型<br/>零改动 jrt 最坏情况安全语义与 this.steps 预算"]
    end
    G1 --> R1 --> R2
```

#### 关键退栈与异常隔离协议（修正原 `v1` 依赖 `scopes.length` 与 `closeGcDomain` 的缺陷）
[`gen.ts`](../../../compiler/src/backend/js/gen.ts) 顶部约定**作用域出口不用 `try/finally`**（局部守卫包装如 `wrapCallWithGuards` 仍有独立 `try/finally`）。同时，`gen.ts` 中循环外层 `loopCtx` 仅记 `$lo = rt.depth` 而**不调 `rt.enter()`**（仅每轮迭代体 `enter/exit`），且 [`run.ts`](../../../compiler/src/backend/js/run.ts) `runOneInner` 捕获 `Fault` / `Violation` / `StepLimit` 时按“MVP 故障终止不再析构”原则**不回退 `scopes`**。为此采用以下严格成对协议：
1. **函数/方法/算符/闭包帧**：进入函数体首层 `rt.enter()` 后调用 `const __pf = rt.profEnter(fnKey, modKey, site)`（记录进入后 `scopeDepth = this.scopes.length`）；正常函数尾调 `rt.profExit(__pf)`；若遇 `return`、`?` 错误传播或 `raise` 调 `rt.unwindTo(depth, site)`，在 `Runtime.exit()` 中当 `this.scopes.length < topFrame.scopeDepth` 时自动弹出该帧并连带弹出其内部未退出的循环帧；
2. **循环帧（显式标签块后退栈）**：在 `while` / `for` 的外层 JS 标签块之前调 `const __pl = rt.profLoopEnter(loopSite)`，每轮迭代体开头调 `rt.profLoopIter(__pl)`，**在循环 JS 标签块紧后方显式发射 `rt.profLoopExit(__pl)`**——无论是条件自然结束、普通 `break` 还是带标签跨层 `break`，控制流落到标签块后时都会把栈顶直至 `__pl` 的内层循环帧精确弹净，彻底杜绝循环后同块语句被误计入循环内；
3. **单测级硬边界复位（不挂 `closeGcDomain`）**：在 [`run.ts`](../../../compiler/src/backend/js/run.ts) `runOneInner` 入口显式调用 `rt.profBeginTest(name, targetModKeys)`，在**正常返回及 `catch` 全部异常分支出口**统一调用 `rt.profEndTest(outcome.kind)`——当场清空残余调用栈与循环栈，若 `outcome.kind !== "pass"` 则将本条报告标为 `aborted: true`，保证下一条测试 100% 从干净零态起步。

---

### 3.2 旁路 `Vec` 代价模型（解决 `A1`）与 `targetInclusive` 归属过滤（解决 `B5`）

#### 1. 为什么必须设旁路 `Vec` 代价模型（`cost_model_version: 1`）？
在 [`jrt.ts`](../../../compiler/runtime/jrt.ts)（`:3021`–`:3102`）中，为立即暴露悬垂切片视图（`STALE_REF` / `UAF`），`push` 与 `reserveVec` 有意采用“每次调用都 `newRes("buf")` 重建整块数组、复制全部旧单元并 `this.tick(old.cells.length)`”的最坏情况安全模型。
- **不改 `jrt` 本体**：上述 `newRes`、`release` 与 `this.tick` 安全逻辑保持原封不动；
- **`JrtProfiler` 旁路建模**：
  - 在 `push` / `reserveVec` / `clearVec` 内部因最坏情况重分配产生的旧缓冲替换 `newRes("buf")`，传入内部标记使 `T1` **只统计语义上新建 `Vec` 实例的次数（`vecNewCount`）**，不把 $N$ 次 `push` 虚增为 $N$ 次语义容器分配；
  - `JrtProfiler` 内部用 `WeakMap<VecV, { simCap: number }>` 独立追踪模拟容量：
    - `Vec.new()`：`simCap = 0`；`Vec.with_capacity(n)`：`simCap = n`；
    - `reserveVec(add)`：仅当 `len + add > simCap` 时，令 `simCap = Math.max(len + add, simCap * 2)`，记 `T2.simVecReallocs += 1`、`T2.simVecCopiedElems += len`；
    - `push`：若 `len + 1 <= simCap`（如已用 `with_capacity` 预留或仍在几何容量内），`T2` **计 `0` 次扩容、`0` 个搬移元素、`+1` 抽象步数**；仅当 `len + 1 > simCap` 时，令 `simCap = Math.max(4, simCap * 2)`，记 `T2.simVecReallocs += 1`、`T2.simVecCopiedElems += len`、`T2.abstractSteps += 1 + len`。
  - 由此，漏写 `with_capacity(n)` 与正确预留容量在 `T2` 下呈现清晰的 $\lceil \log_2 N \rceil$ 次扩容 vs `0` 次扩容差异，且用 `push` 线性建表回归正常的 $O(N)$ 抽象步数阶！

#### 2. `wholeTest` 与 `targetInclusive` 双视角归属（剔除 `test` 体构造噪声，解决 `B5`）
在切片 `A2` 启用函数帧钩子后，分析器维护 `targetDepth`（当前调用栈上属于被测目标模块 `modKey` 的栈帧重入计数）：
- `wholeTest`：记录整条 `test` 从头到尾（含测试体准备输入数据、构造大数组、结果断言）的总计数；
- **`targetInclusive`（默认评估口径）**：**仅在 `targetDepth > 0`（即控制流已进入被测模块函数及其调用的内部/下游子函数，不含外层 `test` 体自身循环与输入构造）期间累加** `T1` 与 `T2` 各项指标，且仅将 `targetDepth > 0` 期间新建的资源标记为 `createdByTarget = true` 纳入目标模块内部空间效率计算。后续 `@N=` 复杂度拟合、二维内存域评分与 `PERF_*` 标签一律只读取 `targetInclusive`，彻底消除“测试体造 $O(N)$ 输入或传入 `heap` 元素掩盖被测模块内部表示优劣”的污染。（切片 `A1` 尚未接 `gen.ts` 帧钩子前，`targetInclusive` 暂置 `null`，仅填充 `wholeTest`。）

#### 3. 内存域二维评分模型：空间效率与内存局部性（落实用户 `Q5`，消解 §8.6 链式盲区）

评审 §8.6 指出关键盲区：**在原始 `jrt` 计步中，`handle` 或指针跳转的链式结构与连续数组 `Vec`/`SlotBuf` 几乎没有差别，但在原生运行时会因块头碎片与缓存未命中慢一个数量级。** 得益于 Jenny 语言在规范层（`core/01`、`P-01`、`next/03`–`07`）对所有类型字节大小、对齐与存储域元数据的严格定义（且 [`jrt.ts`](../../../compiler/runtime/jrt.ts) `this.typeMeta` 与泛型 `TypeDict.size` 已携带编译期 `evalLayout` 真值），`JrtProfiler` 无需模拟真实 CPU 即可在旁路确定性算出以下两个正交维度：

1. **维度一：空间效率分 `spaceEfficiency`（有效载荷字节占比 $\in (0, 1]$，零动态分配时为 `null`）**
   对存活资源在峰值水位（Peak Live Watermark；`targetInclusive` 下仅统计 `createdByTarget === true` 的内部资源）按 64 位参考 ABI 拆解四部分字节：
   - **业务有效值载荷 $B_{\text{payload}}$**：活跃元素/对象中非间接链接字段的真实标量数据字节（标量 `1/2/4/8B`、`str`/`[]T` 视图值 `16B`、`String` UTF-8 字节长 `Buffer.byteLength(text, "utf8")`）；
   - **内部链接边开销 $B_{\text{links}}$**：结构体/枚举/容器内部用于存储 `heap T`（`8B`）、`handle(own) T`/`handle T`（`8B`）、`gc T`/`gc(weak) T`（`8B`）、`arena T`（`16B`）等间接跳转指针/柄的字节（防止链式节点的 `prev/next` 指针被误算作有效业务载荷）；
   - **域与分配器块头税 $B_{\text{header\_tax}}$**：按规范 64 位参考布局定额记账——
     - `Vec<T>`：`24B` 容器头 +（`simCap > 0` 时单次 `16B` 分配器块头）；
     - `SlotBuf<T>`：`24B` 容器头 +（`cap > 0` 时单次 `16B` 块头 + `cap * 1B` 占用位标记）；
     - `String`（动态非静态字面量）：`24B` 内联头 + `16B` RC/分配器块头；
     - `new stack [n]T`：`16B` 切片头（`0B` 堆分配器块头）；
     - `BumpArena`：`24B` 实例头 + `8B` 全局表项 + 每跨越 `4096B` 实际 bump 字节计一次 `32B` 块头（**零单对象分配器块头税**，且小容量 Arena 不虚算未用 4KB 页尾空置）；
     - `heap T`：**每个独立堆块**计 `16B` 分配器块头（外加持有侧 `8B` 指针入 $B_{\text{links}}$）；
     - `handle(own) T`：**每个活跃句柄对象**计 `16B` `HandleTable` 表项 + `16B` 独立堆分配器块头；
     - `gc T`：**每个存活托管对象**计 `16B` GC 对象头 + `16B` 独立堆分配器块头；
   - **容器空置与对齐空洞 $B_{\text{slack}} + B_{\text{padding}}$**：`Vec` 未用模拟容量 `(simCap - len) * elemSize`、`SlotBuf` 空槽 `(cap - occupied) * elemSize`，以及名义 `Rec` 对齐填充 `Math.max(0, metaSize - rawFieldSum)`。
   - **计算公式**：令峰值总占用 $B_{\text{footprint}} = B_{\text{payload}} + B_{\text{links}} + B_{\text{header\_tax}} + B_{\text{slack}} + B_{\text{padding}}$，当 $B_{\text{footprint}} = 0$ 时 `spaceEfficiency = null`，否则：
     $$\text{spaceEfficiency} = \frac{B_{\text{payload}}}{B_{\text{footprint}}} \in [0, 1]$$

2. **维度二：内存局部性分 `localityScore`（访存连续度与间接度评分 $\in (0, 1]$，零受控块访存时为 `null`）**
   在 `JrtProfiler` 内维护一个纯整数、零随机性的 **8 槽 `(blockId, line64)` LRU 滑动窗口**（`line64 = Math.floor(byteOffset / 64)`，容纳多路并行数组流如归并或双切片比对）及 **4 槽连续块流步进表 `(blockId, lastLine64)`**，将每次底层块访存归入 4 个确定性拓扑桶：
   - **`L1` 同行命中或相邻流步进（`l1WindowOrSeqHits`，权重 $w_1 = 1$）**：命中 8 槽窗口内已驻留的 `(blockId, line64)`（含对同一 `heap`/`gc`/已借出 `borrow` 守卫对象的连续多字段读写），或同一连续块（`Vec`/`[]T`/`[N]T`/`SlotBuf`/`stackbuf`/`strbuf`/`ArenaChunk`）上的相邻缓存行步进 `|line64 - lastLine64| === 1`；
   - **`L2` 同连续块跨行随机跳（`l2ContigRandomJumps`，权重 $w_2 = 3$）**：同一连续缓冲区首次冷触达，或块内跨行跳跃 `|line64 - lastLine64| > 1`（如二分查找、开放寻址哈希桶首跳——虽跨行但单次算术寻址直达，**零串行指针依赖链**）；
   - **`L3` 跨独立块单跳指针追逐（`l3SingleHopChases`，权重 $w_3 = 8$）**：解引用未驻留于 8 槽窗口的独立 `heap` `Box`（`res.id`）、`gc` `GcObj`、`hfn` 闭包环境盒或跨不同 `ArenaChunk` 跳转（存在串行地址依赖）；
   - **`L4` 句柄表双跳间接寻址（`l4DoubleHopHandleChases`，权重 $w_4 = 12$）**：`handleGet`（`get`/`get_mut`）成功借出时尚未驻留于 8 槽窗口的句柄目标对象 `ent.obj.id`（经历 `HandleTable[idx]` 查表验代际 + 独立堆块二次跳转；若借出 `borrow` 守卫后在作用域内连续读写该守卫字段，后续字段访问命中窗口归 `L1`，自然奖励“循环外提守卫”！）。
   - **计算公式**：令总分类访存数 $N_{\text{mem}} = N_{\text{L1}} + N_{\text{L2}} + N_{\text{L3}} + N_{\text{L4}}$，当 $N_{\text{mem}} = 0$ 时 `localityScore = null`，否则：
     $$\text{localityScore} = \frac{N_{\text{mem}}}{1\cdot N_{\text{L1}} + 3\cdot N_{\text{L2}} + 8\cdot N_{\text{L3}} + 12\cdot N_{\text{L4}}} \in (0, 1]$$
   - **区分度验证**：对 1,000 个 `i64` 元素的存储与遍历，`Vec`/`VecDeque` 连续结构得 `(space ≈ 0.97, locality ≈ 0.998)`，`SlotBuf` 开放寻址 `HashMap` 得 `(space ≈ 0.72, locality ≈ 0.82)`，`BumpArena` 顺序节点得 `(space ≈ 0.55, locality ≈ 0.65)`，而散落 `heap`/`gc` 链表骤降至 `(space ≈ 0.20, locality ≈ 0.125)`、`handle` 双向链表骤降至 `(space ≈ 0.125, locality ≈ 0.083)`——单调序与原生硬件层次完全一致。

---

### 3.3 三层分存 Schema（`compiler/runtime/profiler.ts`）与真实挂载点映射

```ts
export interface ProfileCounterSet {
  /** T1：语义与客观访存拓扑计数（与代价权重选择无关） */
  readonly t1: {
    readonly totalSemanticAllocs: number;
    readonly inLoopSemanticAllocs: number;
    readonly byDomain: {
      readonly heapBoxes: number;         // new heap T (ResKind = "box")
      readonly vecInstances: number;      // Vec.new / with_capacity 语义实例新建数
      readonly strBufs: number;           // 动态非空 String 缓冲新建数（不含静态字面量）
      readonly slotBufs: number;          // SlotBuf 新建数
      readonly stackBufs: number;         // allocStack 调用次数
      readonly stackSlots: number;        // allocStack 累计元素槽数
      readonly arenaInstances: number;    // BumpArena.new 实例数
      readonly arenaChunks: number;       // Arena 底层块申请数
      readonly arenaBytes: number;        // Arena 累计分配字节数
      readonly handleFreshSlots: number;  // newHandle 新开辟表项数
      readonly handleReusedSlots: number; // newHandle 复用 free 表项数
      readonly gcObjs: number;            // gc 托管对象新建数
    };
    readonly traffic: {
      readonly aggCopyInstances: number;  // Rec / EnumV 非标量聚合按值复制次数
      readonly aggCopyFields: number;     // 聚合复制递归遍历的子槽总数
      readonly inLoopAggCopyFields: number;
      readonly explicitClones: number;    // 显式 .clone() 调用次数
      readonly inLoopClones: number;      // 循环内显式 .clone() 次数
      readonly userDropHooks: number;     // 用户自定义 drop 钩子执行次数
    };
    readonly safetyChecks: {
      readonly handleGuardAcquires: number; // handleGet (get / get_mut) 次数
      readonly inLoopHandleGuards: number;
      readonly arenaRtChecks: number;       // 运行期实际执行的 Arena 借用/代际校验次数
      readonly inLoopArenaChecks: number;
      readonly arenaDynamicElidedHits: number; // 开启消除且开启钩子时，动态省掉的检查命中次数
      readonly fenceBorrows: number;        // fenceBorrow 取围栏读 guard 次数
      readonly gcKaGuards: number;          // gc KA 根锚定守卫获取次数
      readonly gcKbGuards: number;          // gc KB 读写借用守卫获取次数
      readonly boundsChecks: number;        // 下标与切片区间运行期校验次数
    };
    readonly topology: {
      readonly l1WindowOrSeqHits: number;       // 命中 8 槽 64B 窗口或同连续块相邻行步进
      readonly l2ContigRandomJumps: number;     // 同连续块冷触达或跨行随机跳（零指针链）
      readonly l3SingleHopChases: number;       // 跨独立 heap/gc/异块单跳指针追逐
      readonly l4DoubleHopHandleChases: number; // 经 HandleTable 未命中窗口的双跳间接寻址
    };
  };

  /** T2：依赖旁路代价模型（cost_model_version）的参考量——禁跨版本直接相减 */
  readonly t2: {
    readonly abstractSteps: number;         // 扣除 Vec 最坏情况 O(N) 惩罚后的抽象步数
    readonly inLoopAbstractSteps: number;
    readonly totalCalls: number;
    readonly closureCalls: number;
    readonly maxCallDepth: number;
    readonly totalLoopTrips: number;
    readonly simVecReallocs: number;        // 旁路几何容量模型下的模拟扩容次数
    readonly simVecCopiedElems: number;     // 旁路几何容量模型下的模拟扩容搬移元素数
    readonly peakLiveSemanticRes: number;
    readonly peakTempCells: number;
    readonly memoryDomain: {
      readonly simPeakPayloadBytes: number;    // 峰值有效业务载荷字节
      readonly simPeakLinkBytes: number;       // 峰值内部指针/句柄/引用边字节
      readonly simPeakHeaderTaxBytes: number;  // 峰值各存储域控制块/表项/分配器块头字节
      readonly simPeakSlackBytes: number;      // 峰值容器未用预留槽空置字节
      readonly simPeakPaddingBytes: number;    // 峰值结构体对齐填充字节
      readonly simPeakFootprintBytes: number;  // 峰值模拟总物理占用字节（以上五项之和）
      readonly spaceEfficiency: number | null; // simPeakPayloadBytes / simPeakFootprintBytes（0 占用时为 null）
      readonly localityScore: number | null;   // 四级拓扑加权局部性得分（0 块访存时为 null）
    };
  };
}

export interface TestProfileReport {
  readonly costModelVersion: 1;
  readonly aborted: boolean;                // 非 pass 异常/超时中断时为 true
  readonly externCalls: number;             // 调用 @extern 宿主桩次数
  readonly hasExternStubs: boolean;         // externCalls > 0 时标 true（提示含宿主桩）
  readonly rawJrtBudgetSteps: number;       // jrt 原始安全预算步数（仅作超时诊断核对）
  readonly wholeTest: ProfileCounterSet;    // 整条测试全过程计数（A1 即提供）
  readonly targetInclusive: ProfileCounterSet | null; // 仅被测模块帧内计数（A2 启用帧钩子后提供）
  /** 稳定排序：selfSteps 降序 -> inclusiveSteps 降序 -> fnKey/site 字典序升序 */
  readonly topFunctions: readonly FnHotspotEntry[];
  readonly topLoops: readonly LoopHotspotEntry[];
}
```

#### [`compiler/runtime/`](../../../compiler/runtime/jrt.ts) 真实方法挂载点清单（修正评审 `C1`、`B2`）

| 审计类别 | 真实方法与可见性（以 `develop` 基线为准） | 旁路记账规则（仅 `this.prof !== null` 时触发） |
| :--- | :--- | :--- |
| 步数推进 | `Runtime.tick(cost)`（`public`） | 记入 `rawJrtBudgetSteps` 与 `T2.abstractSteps`（`Vec.push`/`reserveVec` 内部额外惩罚的 `old.cells.length` 步数只进安全预算，不进 `T2.abstractSteps`） |
| 资源分配与释放 | `private Runtime.newRes(kind, type, site)` / `private release(...)` | 区分普通语义分配与 `Vec` 内部最坏情况重分配，维护语义资源存活水位与分域 `T1` 计数 |
| `Vec` 旁路容量模型 | `Runtime.vec`、`Runtime.push`、`Runtime.reserveVec`、`Runtime.clearVec`（均 `public`） | 经 `WeakMap<VecV, { simCap }>` 计算 `T1.vecInstances` 与 `T2.simVecReallocs` / `simVecCopiedElems` |
| 帧栈动态分配 | `Runtime.allocStack`（`public`） | 累加 `T1.stackBufs` 与 `T1.stackSlots += count` |
| 句柄槽与守卫 | `Runtime.newHandle`（`public`）、`private Runtime.handleGet` | `reuse !== undefined` 记 `handleReusedSlots`，否则记 `handleFreshSlots`；`handleGet` 记 `handleGuardAcquires` |
| 围栏守卫 | `Runtime.fenceEnter` / `Runtime.fenceBorrow`（`public`） | `fenceBorrow` 记 `T1.fenceBorrows` |
| Arena 与动态消检 | `arena_rt.ts`（经 `ArenaHost` 回调）+ [`gen.ts`](../../../compiler/src/backend/js/gen.ts) 被消除位点注入 `rt.profArenaElided()` | 静态发射点统计保留在顶层 `arenaStaticStats: ArenaEmitterStats`（`totalChecks`/`elidedDomainChecks`/`elidedBorrowEntries`/`siteCollisions`）；动态实际校验计 `arenaRtChecks`，动态省掉的命中计 `arenaDynamicElidedHits`（单次运行即得，无需双遍编译运行） |
| GC 分配与守卫 | `gc_rt.ts`（经 `GcHost` 回调）与 `gcEnterGuard` | 记 `T1.gcObjs`、`gcKaGuards`、`gcKbGuards` |
| 聚合复制与 `.clone()` | `Runtime.copy(v)`，以及 `jrt.ts` 内建/特征 `.clone()` 各分派分支统一调 `this.noteExplicitClone()` | `Rec`/`EnumV` 复制记 `aggCopyInstances` 与 `aggCopyFields`；所有 `.clone()` 分派点统一汇入 `noteExplicitClone()` 记 `explicitClones` 与 `inLoopClones` |
| 边界校验与宿主桩 | `checkBuiltinIndex`、切片/数组下标访问入口、`Runtime.externCalls` | 记 `T1.boundsChecks`；单测前后差值写入 `externCalls` 与 `hasExternStubs` |
| 二维空间与局部性（`Q5`） | 空间布局查询复用 `this.typeMeta` 与容器 `dicts[0]`（`TypeDict.size`）；访存拓扑挂载于：`elemLoc`（`Vec`/`[]T`/`arena []T` 下标）、定长数组 `[N]T` 下标、`SlotBuf` 槽读写、`arenaAccess`/`arenaPtrAt`（`chunk.res.id`）、`deref`/`boxLoc` 命中 `v.k === "box"`、`gcDerefVal`（`GcObj`）、`handleGet` 成功借出分支 | 分配/扩容/槽增删/释放时更新模拟字节分解并刷新峰值快照 `memoryDomain`；块访存统一过 8 槽 `(blockId, line64)` 窗口计入 `L1`～`L4`（注意：穿透 `Loc`/`guard` 包装时不重复记账，仅在实际触达底层块或 `handleGet` 成功时记一次） |

---

### 3.4 多尺度渐近阶拟合器（修正评审 `B5`、`A3`、`C4`）

- **最少 3 点规模约定（单一真值源写入 `tools/README.md` `std_test` 节）**：在专用规模探针文件 `benchmarks/std_probes/<mod>_scale.jni` 中，同组探针命名为 `test "<group>@N=<规模整数>"`，**每组至少包含 3 个递增规模点**（如 `N=64`、`N=256`、`N=1024`）：
  - 对该组的 **`targetInclusive.t2.abstractSteps`**（彻底剥离 `test` 体构造 $N$ 个输入元素的开销！）与 **`targetInclusive.t1.totalSemanticAllocs`** 做双对数最小二乘线性回归（OLS），同时输出斜率 $\hat{\alpha}_{\text{step}}$、决定系数 $R^2_{\text{step}}$ 与分配斜率 $\hat{\beta}_{\text{alloc}}$；
  - **完整区间分类规则（消除未定义空洞）**：
    - 若有效通过规模点数 $< 3$ 或 $R^2_{\text{step}} < 0.90$（常数零步数即全点 $\le 16$ 步除外）：归为 `"unclassified"`；
    - 全点抽象步数恒定或 $\hat{\alpha}_{\text{step}} \le 0.35$：`"sublinear_or_const"`（经验 $O(1) / O(\log N)$）；
    - $0.35 < \hat{\alpha}_{\text{step}} < 0.80$：`"unclassified"`（过渡区间，留原始斜率备查）；
    - $0.80 \le \hat{\alpha}_{\text{step}} \le 1.35$：`"linear_or_nlogn"`（经验 $O(N) / O(N \log N)$）；
    - $1.35 < \hat{\alpha}_{\text{step}} < 1.75$：`"unclassified"`（过渡区间）；
    - $\hat{\alpha}_{\text{step}} \ge 1.75$：`"superlinear"`（经验超线性 / $O(N^2)$）。
- **放宽预算与超时纯记录（落实 `Q2`）**：`std_test.ts` 运行规模探针时单独传入 `scaleBudget = 20_000_000`（目标值，待实测校准）；若某大尺寸点撞上 `StepLimit`，不判门禁失败（退出码仍为 `0`），将该点标为 `aborted_timeout: true` 并记标签 `PERF_STEP_BUDGET_EXCEEDED`。

---

### 3.5 `jrt` 观测到的参考异味标签（`PERF_*` —— 纯记录零拦截）

所有标签均基于 **`targetInclusive`**（切片 `A2` 后）计算，并在文档与输出中明确标定为 **“`jrt` 抽象机观测到的参考信号，不代表原生真实耗时，绝不阻断退出码”**（阈值均为初始观测参考线，待 Wave 1A 实测校准）：

| 标签码 | `jrt` 观测触发条件（基于 `targetInclusive`，待实测校准） | 提示的潜在代码特征 |
| :--- | :--- | :--- |
| `PERF_VEC_REALLOC_CHURN` | `t2.simVecReallocs >= 3` 且 `t2.simVecCopiedElems >= 16` | 在 `jrt` 几何容量模型下观测到连续扩容搬移，可能漏用 `Vec.with_capacity(n)` |
| `PERF_CLONE_IN_LOOP` | `t1.traffic.inLoopClones > 0` | 被测函数循环体内观测到显式 `.clone()`（常见于规避 `own`/`mut` 报错） |
| `PERF_AGG_COPY_IN_LOOP` | `t1.traffic.inLoopAggCopyFields >= 64` | 被测函数循环体内观测到高频聚合体按值复制 |
| `PERF_GUARD_IN_HOT_LOOP` | `t1.safetyChecks.inLoopHandleGuards >= 16` 或 `inLoopArenaChecks >= 32` | 被测函数热循环内重复获取动态借用守卫（可评估外提守卫作用域） |
| `PERF_ALLOC_IN_PURE_VIEW` | 被测函数签名仅含标量/只读视图且 `t1.totalSemanticAllocs > 0` | 纯视图/标量计算函数内部发生了动态容器或堆分配 |
| `PERF_SUPERLINEAR_STEPS` | `@N=` 规模组（$\ge 3$ 点且 $R^2 \ge 0.90$）测出 $\hat{\alpha}_{\text{step}} \ge 1.75$ | `jrt` 抽象步数呈现显著超线性增长（如嵌套线性扫描或循环拼串） |
| `PERF_LOW_LOCALITY_POINTER_CHASE` | `t2.memoryDomain.localityScore !== null && localityScore < 0.35` 且 `l3SingleHopChases + l4DoubleHopHandleChases >= 32` | 存在密集跨块指针追逐或句柄双跳遍历（可评估改用 `Vec`/`SlotBuf` 连续池或 `BumpArena`） |
| `PERF_HIGH_DOMAIN_SPACE_OVERHEAD` | `t2.memoryDomain.spaceEfficiency !== null && spaceEfficiency < 0.30` 且 `simPeakFootprintBytes >= 512` | 块头/表项/链接边或过度预留空置槽占比超过 70%，空间有效载荷密度偏低 |
| `PERF_STEP_BUDGET_EXCEEDED` | 专用规模探针某规模点触发 `scaleBudget` `StepLimit` | 大规模输入下超出分析步数上限（纯记录，不阻断功能门禁） |

---

### 3.6 CLI 接口扩展（[`compiler/src/jenny.ts`](../../../compiler/src/jenny.ts)，修正评审 `C6`）

在 `node compiler/src/jenny.ts run` 上新增可选标志 `--profile`：
- **前置 `check` 失败分支保持原状**：当 `check` 未通过时，`--json` 仍原样输出 `{ files: [file], check: "failed", checkErrors, checkCodes, unsupported: [], outcomes: [] }` 并返回 `1`；
- **执行成功/完成分支（`--json --profile`）**：保持既有 `{ files, check: "passed" | "skipped", unsupported, outcomes }` 结构 100% 兼容，在顶层附加可选字段 `arenaStaticStats`、`costModelVersion: 1`，并在每项 `TestOutcome` 上附加 `profile?: TestProfileReport`。不传 `--profile` 时输出与现行逐字符一致。

---

## 4. 标准库针对性轻量级测试运行器（`tools/std_test.ts`）设计

### 4.1 单进程内存复用与 `library/std` 现状适配（修正评审 `C3`）

- **现状基线说明**：当前 [`library/std/Tapestry.toml`](../../../library/std/Tapestry.toml) 注册了 Stage 1 的 7 个基础模块（`math`、`mem` 为纯计算原语，`io`、`fs`、`net`、`env`、`process` 为宿主效果最小桩，运行期走 `@extern` 桩 `viaExtern`）。凡 `hasExternStubs === true` 的测试，其 `T1`/`T2` 计数自动标记为“含宿主桩（仅供参考）”。随着 Wave 1A（20 个纯同步无桩模块）与 Wave 1B 推进，全库模块数将扩展至 20+ 个：
  - 单模块测试目标耗时：**`< 2s ～ 5s`（目标值，待实测）**；
  - Wave 1A 建成后全库 20+ 模块清扫目标耗时：**`< 15s ～ 30s`（目标值，待实测）**。

### 4.2 分阶段防泄题隔离的四步测试流水线（落实 `Q3` / 评审 `A4`）

`tools/std_test.ts` 通过 `--stage <coding | preflight | accepting>` 严格区分运行时机与输出可见面，与编排计划 FC-3 严丝合缝衔接：

1. **Step 1：目标模块静态契约与域洁净度校验（`C1`，全阶段必跑）**
   - 调用 `frontendRun(..., { gcPolicy: "forbid" })` 校验配对 `.jni` + `.jn`；
   - 调用 `check_file.ts` 新增的只读摘要提取器读取推导效果与 `@safe`/`@unsafe` 位点，核验 Wave 1A 零宿主效果与零 `@unsafe` 纪律。
2. **Step 2：蓝图内置 `jenny_test` 运行 + 旁路计数（`C2` + `C3` + `C5`，全阶段必跑）**
   - 以默认 `budget = 1_000_000`、`strict: true`、`profile: true`、`emitProfileHooks: true`、`elideArenaChecks: true` 装载并逐条执行蓝图测试；
   - 若向编码线回传失败信息，**只允许由编排器按已拍板的黑盒摘要格式（`断言 #k（被测函数 <fn>）：<种类>`）提取**，严禁将 `step_report.json` 原文回灌给编码模型。
3. **Step 3：专用规模探针（旁路遥测）与验收留出对抗探针（仅 `accepting` 阶段）（防泄题硬隔离）**
   - **专用规模探针（`benchmarks/std_probes/<mod>_scale.jni`）**：仅测渐近规模曲线、不含对抗边界答案，在静态与蓝图测试通过后以 `scaleBudget` 旁路运行，结果**只写 `step_report.json` 供遥测采集，编码模型全程不可见**，且超预算不阻断退出码；
   - **验收留出对抗探针（`--holdout <probe.jni>`）**：**仅在 `--stage accepting` 下允许挂载运行**（`coding` 与 `preflight` 阶段传入 `--holdout` 直接报错拒绝，从工具层物理封死自愈环泄题可能！），按 `budget = 1_000_000` 硬门禁判定，并记录 `overfit_gap` 供验收报告分析。
4. **Step 4：包内反向依赖图精准裁剪联调（`C4`，`preflight` 与 `accepting` 必跑）**
   - 解析 `library/std/Tapestry.toml` 模块图求反向可达集 $\text{RevDeps}(m)$，仅对下游受影响模块跑进程内 `check (--gc-policy=forbid)` + `run (--strict-handles)`。

### 4.3 与编排器的职责边界及并发安全写入（修正评审 `B3`）

- **`std_test.ts` 只写单次隔离报告**：每次调用只向调用方指定的独立路径（如 `.orchestrator/batches/<B>/telemetry/<Task>/<coder_label>/seq_003_report.json`）原子写入单份 `StdStepReport`（含 `C1`～`C5`、`jn_sha256`、`compiler_commit`、`cost_model_version`），**绝不直接追加共享 `.jsonl`**，因此影子矩阵多模型并发评测零文件锁冲突；
- **编排器 `std_telemetry.ts` 单线程汇总落盘**：主控收集完当轮回执后，单线程读取 `StdStepReport` + `attempts.jsonl`（`M1`～`M3`），核对上一轮通过记录的 `(compiler_commit, cost_model_version)` 一致时才计算 `delta_vs_prev_pass`（版本不同则置 `null` 并标 `incomparable_version`，解决 `B4`），最后顺序追加至 `perf_trajectories.jsonl`。

---

## 5. 多轮演化轨迹 Schema 与按可信度收紧的下游用途

### 5.1 单条轨迹记录（`StdTrajectoryRecord` v2，三层分存）

```json
{
  "schema_version": 2,
  "timestamp": "2026-12-01T12:00:00Z",
  "compiler_commit": "3ef3604e",
  "cost_model_version": 1,
  "metric_source": "jrt_reference",
  "batch_id": "B-20261202-std-wave1a-2",
  "task_id": "T-20261202-std-slice-sort",
  "target_module": "library/std/slice/sort",
  "stage": "accepting",
  "track": "primary",
  "coder_label": "haiku-4.5-full",
  "model": "claude-haiku-4-5",
  "prefix_tier": "full_skill",
  "round_kind": "accept_final",
  "seq": 3,
  "jn_sha256": "a94f...",
  "gate_passed": true,
  "c1_static": { "errors": 0, "warnings": 0, "gc_forbid_ok": true, "disallowed_effects": [], "safe_sites": 0, "unsafe_sites": 0 },
  "c2_correctness": { "blueprint_total": 12, "blueprint_passed": 12, "holdout_ran": true, "holdout_total": 6, "holdout_passed": 6, "overfit_gap": 0 },
  "c3_safety": { "leaks": 0, "violations": 0, "faults": 0, "minor_events": 0 },
  "c4_revdeps": { "checked_modules": [], "all_passed": true },
  "c5_jrt_reference": {
    "scope": "targetInclusive",
    "has_extern_stubs": false,
    "arena_static_stats": { "totalChecks": 0, "elidedDomainChecks": 0, "elidedBorrowEntries": 0, "siteCollisions": 0 },
    "t1_semantic_upper_bound": {
      "total_semantic_allocs": 0,
      "in_loop_semantic_allocs": 0,
      "vec_instances": 0,
      "str_bufs": 0,
      "agg_copy_fields": 48,
      "explicit_clones": 0,
      "in_loop_clones": 0,
      "handle_guard_acquires": 0,
      "arena_rt_checks": 0,
      "arena_dynamic_elided_hits": 0,
      "bounds_checks": 3120,
      "topology": {
        "l1_window_or_seq_hits": 3080,
        "l2_contig_random_jumps": 40,
        "l3_single_hop_chases": 0,
        "l4_double_hop_handle_chases": 0
      }
    },
    "t2_cost_model_relative": {
      "abstract_steps": 18420,
      "in_loop_abstract_steps": 16910,
      "max_call_depth": 14,
      "sim_vec_reallocs": 0,
      "sim_vec_copied_elems": 0,
      "memory_domain": {
        "sim_peak_payload_bytes": 8192,
        "sim_peak_link_bytes": 0,
        "sim_peak_header_tax_bytes": 40,
        "sim_peak_slack_bytes": 0,
        "sim_peak_padding_bytes": 0,
        "sim_peak_footprint_bytes": 8232,
        "space_efficiency": 0.995,
        "locality_score": 0.975
      },
      "scaling_groups": [
        { "group": "scale_sort_unstable", "points": [64, 256, 1024], "alpha_step": 1.12, "r2_step": 0.998, "beta_alloc": 0.0, "scale_class": "linear_or_nlogn", "aborted_timeout": false }
      ]
    },
    "perf_notes": []
  },
  "m3_conciseness": { "jn_loc": 118, "ast_nodes": 642, "prompt_tokens": 5120, "completion_tokens": 980 },
  "delta_vs_prev_pass": {
    "prev_seq": 2,
    "comparable": true,
    "t1_semantic_allocs_delta": -2,
    "t1_in_loop_clones_delta": -4,
    "t2_sim_vec_reallocs_delta": -3,
    "t2_abstract_steps_delta": -14200,
    "t2_space_efficiency_delta": 0.62,
    "t2_locality_score_delta": 0.78
  }
}
```

### 5.2 按三层可信度收紧后的下游用途（落实评审 §8.6 第 4 条 + 用户 `Q5` 二维内存域评分）

1. **阶段一语言与 Skill 摩擦诊断（直接启用）**  
   利用 `T1` 观察同一任务从报错稿到通过稿是否出现 `in_loop_clones` 或 `total_semantic_allocs` 跃升，精准识别“借用报错处方诱导出无脑 `.clone()`”的文档或诊断短板。
2. **标准库后续性能优化与存储域选型筛查（直接启用）**  
   结合 `T1` 冗余分配/守卫/跨块追逐（`L3`/`L4`）计数、`T2` 规模回归类别 `"superlinear"` 以及二维内存域得分（`spaceEfficiency`、`localityScore`），直接定位空间膨胀或局部性恶化的实现；最终微架构效果在 C99 后端就绪后以原生基准验证。
3. **阶段二偏好对（DPO）自动构造（引入二维内存域帕累托判据，彻底消除 `jrt` 链式迎合偏差）**  
   - **准入硬条件**：同一 `.jni` 蓝图契约下的两个全绿实现之间，仅当满足以下三类显著优劣之一且其他主指标无退化时，才生成偏好对（强制标注 `"metric_source": "jrt_reference"`，**严禁用 `T2` 步数的常数因子微小差异构造偏好对**）：
     1. **`T1` 语义冗余消减**：零冗余 `.clone()` / 零多余临时容器分配 vs 循环内反复克隆分配；
     2. **渐近复杂度阶跃迁**：跨 $\ge 3$ 个规模点呈现出一致且高拟合度（$R^2 \ge 0.95$）的斜率降阶（如 $O(N \log N)$ vs $O(N^2)$）；
     3. **同契约下内存域二维帕累托占优（`Q5`）**：当模块封装私有内部存储表示时（如 `LruCache`、`HashMap`、`VecDeque`），若实现 A（连续 `Vec`/`SlotBuf` 紧凑池或 `BumpArena`）相比实现 B（离散 `handle`/`heap`/`gc` 指针链式节点）在 $\ge 3$ 个规模点上**同时实现 `spaceEfficiency` 与 `localityScore` 大幅领先（如差值均 $\ge 0.25$ 且 `L3 + L4` 跨块追逐显著减少）**，则判定 A 为正样本、B 为负样本——直接根治评审 §8.6 担心的“模型迎合 `jrt` 便宜指针链、在原生却因缓存未命中暴跌”的反向激励；
   - **跨契约保护**：不同 `.jni` 契约之间（如蓝图本身显式要求接收/返回 `handle T` 的模块 vs 纯切片模块）绝不跨题配对。
4. **阶段三 RLVR 塑形奖励（明确暂缓，仅留存数据）**  
   在 C99 原生后端与 `libjenny_rt v1` 落地、并在标准库基准集上实测验证某项 `jrt` 计数及二维得分与原生运行耗时/RSS 具备足够高的秩相关性（如 Spearman $\rho$ 达标）之前，**不将任何 `jrt` 参考指标直接接入强化学习奖励函数**；当前阶段只负责把结构化轨迹完整留存。

---

## 6. 分切片落地路线、后续校准与风险治理

### 6.1 三切片正交实施计划（落实 `Q4` + `Q5` / 评审 `B1, B6, B7, B8, C4, C7`）

主线 `S2.6` 四单已于 2026-12-01 全部合入（占用至 `E44`）；为与主线 `S2.7-1`/`S2.7-2` 及内建清障 `Builtin-Prep-1～3`（均改 `jrt.ts`）错峰零冲突推进，维持 **`A1` $\rightarrow$ `A2` $\rightarrow$ `B`** 三片独立交付：

| 切片 | 任务 ID | 精确触及文件范围 | 核心交付物与准出验收标准 | 排期与防撞车约束 |
| :-: | :--- | :--- | :--- | :--- |
| **`A1`** | [`T-20261201-jrt-profiler-a1`](../../handoff/T-20261201-jrt-profiler-a1.md) | `compiler/runtime/profiler.ts`（新）<br/>[`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts)<br/>[`compiler/runtime/arena_rt.ts`](../../../compiler/runtime/arena_rt.ts)<br/>[`compiler/runtime/gc_rt.ts`](../../../compiler/runtime/gc_rt.ts)<br/>[`compiler/src/backend/js/run.ts`](../../../compiler/src/backend/js/run.ts)<br/>[`compiler/src/jenny.ts`](../../../compiler/src/jenny.ts)<br/>[`compiler/tools/state_scan.ts`](../../../compiler/tools/state_scan.ts)<br/>[`compiler/tools/state_guard.ts`](../../../compiler/tools/state_guard.ts)<br/>[`compiler/tools/regress.ts`](../../../compiler/tools/regress.ts)<br/>`compiler/tests/runtime/profiler_tests.ts`（新） | 1. 落地 `wholeTest` 级 `T1`（语义计数 + `L1`～`L4` 四级访存拓扑计数）与 `T2`（旁路 `Vec` 几何容量模型 + 64 位参考 ABI 空间效率 `spaceEfficiency` 与 8 槽 64B 窗口局部性 `localityScore`，`cost_model_version: 1`）、`profBeginTest`/`profEndTest` 异常安全边界及 `jenny run --profile [--json]`（**完全不碰 `gen.ts`**）；<br/>2. 将 `compiler/runtime/` 纳入 `state_scan.ts` / `state_guard.ts`（`E37`）扫描并全绿；<br/>3. 在 `compiler/tests/runtime/profiler_tests.ts` 覆盖：`with_capacity(n)` 区分、**连续 `Vec` 遍历 vs `heap`/`handle` 链式遍历在 `spaceEfficiency` 与 `localityScore` 上的显著拉开断言**、异常后下一条测试零污染、连续两次运行逐字段全等，并在 `regress.ts` 顺延登记 **`E45`**；<br/>4. 实测回填关态 `prof === null` 对 `regress` 墙钟耗时影响（目标 `< 3%`，待实测）。 | 与主线 `S2.7` 及 `Builtin-Prep`（改 `jrt.ts`）错峰串行；与 `gen.ts` 零重叠 |
| **`A2`** | `T-20261202-jrt-profiler-frames` | [`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts)<br/>[`compiler/src/backend/js/arena_emit.ts`](../../../compiler/src/backend/js/arena_emit.ts)<br/>`compiler/runtime/profiler.ts`<br/>[`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts)<br/>`compiler/tests/runtime/profiler_tests.ts` | 1. 在 `gen.ts` 新增 `emitProfileHooks?: boolean`（默认 `false`，断言关闭时生成 JS 与基线**逐字节 `0 diff`**）；<br/>2. 开启时注入函数/闭包进出帧、循环标签块后显式 `profLoopExit` 及被消除 Arena 检查点的 `profArenaElided` 计数，激活 **`targetInclusive`**（含 `targetDepth > 0` 期间的访存拓扑与 `createdByTarget` 内部空间占用剥离，彻底排除 `test` 体构造噪声）、`topFunctions` 与 `topLoops` 稳定排序热点榜；<br/>3. 单测锁死普通 `break`、带标签跨层 `break`、`?` 早退、`return` 下的栈平衡性，以及外层 `test` 传入 `heap` 对象不污染目标模块 `targetInclusive.t2.memoryDomain` 的隔离性。 | 依赖 **`A1`**；与改 `gen.ts` 的切片错峰排期 |
| **`B`** | `T-20261203-std-lightweight-runner` | [`compiler/src/check_file.ts`](../../../compiler/src/check_file.ts)<br/>`tools/std_test.ts`（新）<br/>`tools/std_test/`（新）<br/>`tools/README.md`（补 `std_test` 与 `@N=` 规范）<br/>`benchmarks/std_probes/README.md`（新，遵循 [`project_discipline.md`](../../rules/project_discipline.md) 基准目录规范）<br/>`tools/tests/std_test_test.ts`（新） | 1. 在 `check_file.ts` 增补只读模块效果与 `@safe`/`@unsafe` 摘要导出；<br/>2. 实现单进程 `tools/std_test.ts`：覆盖 `--stage` 防泄题硬隔离（非 `accepting` 禁挂 `--holdout`）、`Tapestry.toml` 反向依赖联调、$\ge 3$ 点 OLS 规模拟合、二维内存域异味标签（`PERF_LOW_LOCALITY_POINTER_CHASE` / `PERF_HIGH_DOMAIN_SPACE_OVERHEAD`）、`scaleBudget` 超时纯记录不拦截与单次独立 `step_report.json` 输出；<br/>3. 在 `tools/tests/std_test_test.ts` 验证功能失败必返 `1`、任何 `PERF_*` 异味或规模探针超预算必返 `0`、非 `accepting` 传 `--holdout` 必拒绝。 | 依赖 **`A2`**（`D324` 与 `Orch-Std-3` 均已合入），完成后接入 `Orch-Std-4` Pilot |

### 6.2 后续原生校准计划（登记入 `v0.3` 路线图，落实评审 §8.6 第 5 条）

- **C99 原生基准与 `jrt` 参考指标秩相关校准（随 [`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) §4 第 3 项执行）**：待 `v0.2` 末第一版 C99 后端与 `libjenny_rt v1` 准出进入 `v0.3` 后，使用同一批 `benchmarks/std_probes/` 规模探针在 `clang -O3` 原生二进制上实测真实墙钟耗时、峰值 RSS、L1D/LLC 缓存未命中与硬件分配次数，逐项计算 `JrtProfiler` 的 `T1`/`T2` 指标（特别是 `spaceEfficiency` 与峰值 RSS、`localityScore` 与原生耗时/缓存未命中率）的 Spearman 秩相关系数：
  - 相关性显著达标的指标：保留并校准四级拓扑权重（`1/3/8/12`），授权用于后续模型优化评测；
  - 相关性低或存在反向误导的指标：正式标记退役并从 DPO / 评测看板中移除，防止参考计数被长期误当成真实性能。

### 6.3 风险边界与长期/退役治理说明（落实评审 `C8`）

1. **旁路代价模型的定性（非临时补丁）**：`jrt` 的“每次 `Vec.push` 重分配”是为了最大化检出内存悬垂引用的正确性设计，而 `JrtProfiler` 的几何容量模拟、64 位参考 ABI 空间分解与 8 槽 64B 拓扑局部性窗口是面向数据结构复杂度与存储域效率观测的抽象代价估计——二者职责正交、长期并存，**不属于编译器临时补丁（无需登记 `TEMP(Txx)`）**。任何未来若想修改 `jrt` 本身的分配语义，必须另走独立规范/运行时提案，严禁借性能分析之名弱化 `jrt` 安全检测。
2. **跨版本不可比风险防护**：任何修改 `gen.ts` 发射形态或 `jrt.ts` 内部辅助步骤的提交都会改变 `T2` 步数基线；因此所有轨迹分析、回归对比与 `delta_vs_prev_pass` 计算强制以 `compiler_commit` + `cost_model_version` 双重相等为前置条件，跨版本只允许对比 `T1` 计数或重跑同一探针。

---

## 7. 关键拍板记录汇总（2026-11-29 ～ 2026-12-01）

| 编号 | 决策议题 | 用户拍板结论 |
| :-: | :--- | :--- |
| **Q2 (11-29)** | `std_factory` 测试通道选择 | 不跑全量耗时的编译器 `regress.ts`，单独建设面向标准库正确性与小模型观测的轻量级测试通道。 |
| **P1 (11-29)** | 分析器插桩深度 | 采用 `jrt.ts` 运行时咽喉点 + `gen.ts` 可选轻量函数帧/循环钩子（默认关闭零字节改动）。 |
| **P2 (11-29)** | 评估结果使用方式 | **不设门禁阻断拦截，只做完整记录**；每一轮运行结果沉淀为纵向测试轨迹数据。 |
| **Q1 (12-01)** | `Vec` 旁路代价模型与三层定位（`A1, C8, §8.6`） | 完全保留 `jrt` 最坏情况安全语义不改；在 `JrtProfiler` 内设长期旁路几何容量代价模型（`cost_model_version: 1`），全篇降级定位为“`jrt` 抽象机操作计数（参考指标）”并按 `T1 / T2 / T3` 三层分存，收紧 DPO 判据、暂缓 RLVR 塑形奖励、登记 `v0.3` C99 秩相关校准。 |
| **Q2 (12-01)** | 计步预算 `StepLimit` 边界（`A3`） | 蓝图测试、留出功能探针与下游联调维持 `1,000,000` 步硬门禁防死循环；专用规模探针放宽预算，撞上 `StepLimit` 退出码仍为 `0`，仅记 `aborted_timeout: true` 与 `PERF_STEP_BUDGET_EXCEEDED`。 |
| **Q3 (12-01)** | 防泄题与留出探针时机（`A4`） | 编码自愈与续聊期禁挂 `--holdout`（仅 `ACCEPTING` 阶段可运行）；规模探针与完整报告对编码模型不可见，回灌严守编排计划 FC-3 黑盒摘要。 |
| **Q4 (12-01)** | 切片拆分为 `A1 / A2 / B`（`C7, B1, B7`） | 拆为 `A1`（纯运行时账本 + `compiler/runtime/` 纳入 `E37`）$\rightarrow$ `A2`（`gen.ts` 帧与显式 `profLoopExit` + `targetInclusive` 归属过滤）$\rightarrow$ `B`（`std_test.ts` + `check_file.ts` 只读效果/`@safe` 导出），避开主线冲突。 |
| **Q5 (12-01)** | 内存域二维评分：空间效率 + 内存局部性（补齐 `§8.6` 链式盲区） | 第一阶段不测真实 CPU 消耗，在 `JrtProfiler` 中基于 64 位规范 ABI 布局与 8 槽 64B 拓扑窗口增加**空间效率（`spaceEfficiency`）**与**内存局部性（`localityScore`）**二维评分（原始四级拓扑计数入 `T1`，加权得分入 `T2`），使连续数组/`SlotBuf`/`BumpArena` 与 `handle`/指针链式结构在 `jrt` 中清晰分化，并支撑同 `.jni` 契约下的 DPO 帕累托优选。 |

---

## 8. 评审意见（claude-code，2026-11-29）

> **评审对象**：本文 v1（工作区版本，含未提交的状态行改动）。
> **评审方法**：对照 `develop` @ `99fee288` 的代码逐条核对方案引用的事实（`jrt.ts`、`gen.ts`、`run.ts`、`jenny.ts`、`check_file.ts`、`arena_emit.ts`、`state_guard.ts`、`library/std/Tapestry.toml`）以及关联计划 [`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md)。下面的行号都以该提交为准。
> **总体结论**：**方向成立，暂不能定稿。** 门禁与观测分开（P2）、在 `jrt` 抽象机里确定性计数（P1）、单进程轻量运行器（Q2）这三条主线没有问题。但方案依赖的几项代码事实和实际不符，其中两项会让 `C5` 产出的主要指标系统性失真（第 1、2 条）；还有一项会让“性能零拦截”实际上做不到（第 3 条）。建议先处理 A 级 4 条，再把状态改回“定稿”。第 1、3 条涉及 P1 / P2 拍板口径的边界，需要用户裁定。

### 8.1 A 级（阻断定稿：前提与代码不符，或与拍板口径冲突）

**A1. `jrt` 的 `Vec` 用的是“每次 `push` 都重新分配”的最坏情况模型，`vecReallocs` / 步数 / 复杂度斜率都会失真。**
- 事实：`jrt.ts:3020` 注释写明“最坏情况：每次 push 都重新分配”。`push`（`jrt.ts:3036`）每次都会 `newRes` 一块新缓冲、复制全部旧单元，并且 `tick(old.cells.length)`。`reserveVec`（`jrt.ts:3084`）同样整体重分配。`cap` 只是一个记账字段，**不会减少重分配**。这样设计是为了抓 `STALE_REF`，属于参考执行的有意选择。
- 后果：
  1. `vecReallocs` 约等于 `push` 次数，`vecCopiedElemsOnGrow` 约为 N²/2，而且**用不用 `Vec.with_capacity(n)` 计数都一样**。所以 `PERF_VEC_REALLOC_CHURN` 对任何 push 3 次以上的测试都会触发，§3.4 想抓的“漏用 `with_capacity`”根本区分不出来。
  2. 用 `push` 构造 N 个元素在步数上是 O(N²)，任何“建 Vec 输出”的算法，$\hat{\alpha}_{\text{step}}$ 都会被推到 2 左右，`PERF_SUPERLINEAR_STEPS` 会大面积误报。
  3. §5.2 的 DPO 自动配对会把“正常用 `push`”当作退化来惩罚，训练信号方向错误。
- 建议：`JrtProfiler` 另设一套**抽象代价模型**，和 `tick` 预算步数分开：例如按模拟容量几何增长计扩容（只有 `len` 超过模拟 `cap` 时才计一次 realloc，搬移 `len` 个元素，`with_capacity` / `reserve` 会抬高模拟 `cap`），`PERF_*` 和复杂度拟合都按这套模型计。轨迹记录里加 `cost_model_version`。如果想改 `jrt` 的 `Vec` 模型本身，那是改参考执行语义，须另案，不在本方案范围内。**这一条改变了 P1 中“精确输出”的口径，请用户确认。**

**A2. §3.1“靠 `scopes.length` 自动平衡弹栈”在循环和异常两种情况下都不成立。**
- **循环**：`gen.ts:2627` `loopCtx` 只记下 `$lo = rt.depth`，循环本身**不** `rt.enter()`，只有每一轮迭代 `enter` / `exit`（`gen.ts:2662`–`2694`）。条件不满足时的 `break` 和用户写的 `break` 都只回退到 `lp.outer`（`gen.ts:2301`）。按 §3.1 的规则，循环帧的 `scopeDepth` 等于 `outer`，循环结束后 `scopes.length == outer`，不满足“`>`”，**循环帧会一直留到外层块结束**。结果是循环之后、同一块里语句的 `inLoopSteps` / `inLoopAllocs` / `inLoopClones` 全部被误算成循环内。
  - 建议：在循环的 JS 标签块**之后**显式发 `rt.profLoopExit(loopId)`。正常结束、`break`、带标签 `break` 都会落到标签块之后，正好覆盖；带标签外跳时一直弹到对应帧为止。作用域水位只给 `return` / `?` / `raise` 兜底。图里其实已经画了 `profLoopExit`，但正文第 3 点说不需要，两处要统一。
- **异常**：`gen.ts:12` 写明“故障在 MVP 终止进程，不再析构”。`run.ts` `runOneInner` 的 `catch` 分支（`run.ts:170` 起）只调 `closeGcDomain()`，**不回退作用域栈**，别处也没有复位 `scopes`。所以 `Fault` / `Violation` / `StepLimit` 之后 `scopes.length` 不会下降，“自动弹出 `scopeDepth > scopes.length` 的帧”永远不会触发。另外，`closeGcDomain` 是 gc 域的 API，把分析器逻辑挂在它上面职责也不对。
  - 建议：分析器按测试边界显式调用 `prof.beginTest(rt.depth)` / `prof.endTest(outcome)`，在 `runOneInner` 入口和**全部出口（含 `catch`）**调用，直接清空调用栈和循环栈并结算；异常中断的测试，画像标为 `aborted: true`。切片 A 的准出第 3 条相应改为“异常出口后，下一条测试的画像不受污染”。

**A3. 计步预算会把“性能差”变成“功能失败”，P2 的“零拦截”做不到。**
- 事实：`Runtime.tick` 超出预算就抛 `StepLimit`（`jrt.ts:1008`）。`run.ts` 把它归为 `timeout`，不算 `pass`。`load` 的默认预算是 `1_000_000`（`run.ts:130`）。再加上 A1 的 O(N²) `push`，规模探针稍微把 N 放大就会撞上预算，于是平方级实现会因为“超时”被 `C2` 硬门禁拦下。
- 建议：方案写清楚三件事：(1) 规模探针 / `--profile` 模式用多大预算；(2) 规模探针上的 `timeout` 怎么归类（记成 `PERF_STEP_BUDGET_EXCEEDED` 并纯记录，还是按功能失败处理）；(3) 普通蓝图测试的 `timeout` 仍然算门禁。**这是 P2 口径的边界问题，请用户裁定。**

**A4. 留出探针每一轮都跑，有泄题风险，和编排计划的 FC-3 没有衔接上。**
- §4.2 Step 3 和 §4.3 在每轮自愈里都跑 `--holdout`，结果写进 `step_report.json` 和轨迹。如果 `compiler_loop.ts` 把 `std_test` 的输出回灌给编码模型，留出探针就成了模型看得见的训练集，`overfit_gap` 也就失去意义。编排计划 FC-3 要求黑盒摘要“不含测试源码行、路径、行列号”，本方案没有对应约束。
- 建议：(1) `std_test` 的输出分两层，一层给编码方看（只含蓝图测试与静态诊断），一层只给验收和遥测用（含留出探针的名字、`detail`、`overfit_gap`）；(2) 写明回灌只能走编排计划规定的黑盒摘要通道；(3) 也可以考虑留出探针只在 `PREFLIGHT` 末尾或 `ACCEPTING` 跑，不进每轮自愈。
- 附带一点：`C2` 要求两级测试都 100% 通过才算门禁通过，所以 `gate_passed: true` 的记录里 `overfit_gap` 恒为 0，这个指标只在失败轮次有信息量。文中应写明，避免下游把它当连续指标用。

### 8.2 B 级（重要：定稿前应补齐或改正）

**B1. `C1` 第 ③④ 项没有数据来源，切片 B 的文件范围不够。** `frontendRun` 返回的 `FrontendResult`（`check_file.ts:54`）只有 `errors` / `warnings` / `paired` 诊断，不暴露推导效果集合、`@safe` / `@unsafe` 位点，也不暴露 Core AST。`std_test` 要拿这些数据，必须新增编译器导出 API，但切片 B 只列了 `tools/`。两种处理：把 `check_file.ts`（或新的导出模块）加进某个切片的文件范围；或者先把 ③④ 降为后续项。另外，“Wave 1A 纯计算模块须无宿主 I/O 效果”“`@unsafe` 须为 0”是新的门禁口径，需要注明出处（是 Phase 1 计划的条款，还是用户拍板）。

**B2. `arenaStaticElided` 把静态口径和动态口径混在一起，“零成本对比”也不成立。** `ArenaEmitterStats`（`arena_emit.ts:101`）的字段是 `totalChecks` / `elidedDomainChecks` / `elidedBorrowEntries` / `siteCollisions`，都是**静态发射点数**；`arenaRtChecks` 是**动态执行次数**，两者相除不是“静态消除率”。另外，Step 2 “同时对比 `elideArenaChecks: false` 与 `true`”实际上要编译两遍、运行两遍，并不是零成本。建议动态消除数取同一测试两次运行的 `arenaRtChecks` 之差（写明成本），或者在 `emitProfileHooks` 开启时给被消除的检查点注入计数钩子；静态发射统计单独作为一个字段保留。

**B3. `M1`–`M3` 与轨迹写入的分工不清。** `std_test` 只收 `--round-tag`，拿不到 `model` / `coder_label` / `prefix_tier` / `prompt_tokens` / `attempts.jsonl`，但 §5.1 的 schema 把这些放在同一条记录里，`delta_vs_prev_pass` 又需要读历史。建议：`std_test` 只产出 `C1`–`C5` 加运行上下文（`jn_sha256`、`compiler_commit`、`cost_model_version`），写到 `step_report.json`；由编排计划已经规划的 `std_telemetry.ts` 补上 `M` 字段、算 `delta`，再追加到 `perf_trajectories.jsonl`。影子矩阵会并发跑多个 `std_test`，同一个 jsonl 的追加要么保证原子，要么每个进程各写一个文件、之后再合并，方案应选定一种。图 §2 写的是“同一轮轻量运行中同步产出两个平面”，也要相应改写。

**B4. “100% 逐比特可复现”需要限定范围，跨提交的轨迹不能直接比。** `tick(cost)` 散落在 `gen.ts` / `jrt.ts` 各处，任何编译器或运行时改动都可能改变步数。所以可复现只在**同一编译器提交、同一代价模型版本**下成立。轨迹记录必须带 `compiler_commit` 和 `cost_model_version`，版本不同时 `delta_vs_prev_pass` 不能直接相减。另外，Top-N 热点榜要固定 tie-break（比如步数相同时按 `fnKey` 字典序），不能依赖 `Map` 的插入顺序。

**B5. 复杂度拟合和 `PERF_*` 判定会被测试体自己的代码污染。** 测试体里构造 N 个元素的输入本身就是 O(N)（叠加 A1 甚至是 O(N²)），`scale_binary_search@N=512` 的总步数主要花在建数组上，`α` 会在 1~2 之间，测不出 O(log N)。同理，`PERF_ALLOC_IN_PURE_VIEW` 按测试聚合分配次数，测试体构造输入就会分配，所以会恒定误报；`inLoopClones` 等“循环内”计数也会算进测试体自己的循环。建议：
- 分配、克隆、守卫这类计数也按**调用帧归属**（有了 P1 的帧钩子就能做到），`PERF_*` 和拟合只看**目标模块函数**的 inclusive 计数，排除 `test` 体；
- 两点斜率在 (0.35, 0.80) 和 (1.35, 1.75) 区间没有归类，要明确写“未归类”；建议规模点至少取 3 个，这样能看出拟合残差。

**B6. 测试文件位置和回归登记不符合现有结构。** 工具测试放在 `tools/tests/*_test.ts`，仓库没有顶层 `tests/`；运行时测试放在 `compiler/tests/runtime/*_tests.ts`，并在 `compiler/tools/regress.ts` 登记 E 号（如 `E18` / `E20`）。建议切片 A 改为 `compiler/tests/runtime/profiler_tests.ts`，并登记新 E 号；切片 B 改为 `tools/tests/std_test_test.ts`。

**B7. `E37` 管不到 `compiler/runtime/`。** `compiler/tools/state_guard.ts`（第 4 行）只扫描 `compiler/src` 的模块级可变状态，§1.2 第 3 条说的“严守 `E37`”对 `profiler.ts` / `jrt.ts` 实际不起约束作用。两种处理：改写成“遵循 `E37` 同一口径（自查加单测）”；或者在切片 A 里把 `compiler/runtime` 纳入扫描。后者属于改门禁，需要单独列出。

**B8. “零污染”证明还缺一个运行期维度。** `gen.ts` 输出逐字节一致这一条可以验证。但 `jrt` 热路径（`tick`、`newRes`、`copy` 等）会多出 `if (this.prof !== null)` 分支，对 `regress` 和基准墙钟的影响应该给出“目标值（待实测）”，并在切片 A 里实测回填。“现有 `regress.ts` 全绿”也要写明档位：实施自检跑默认档，验收跑 `--full`。

### 8.3 C 级（一般：事实措辞与完整性）

1. **方法名与实际不一致**（§3.2 映射表）：`newRes` / `release` / `handleGet` 是 `private`（`jrt.ts:1830`、`1836`、`1102`），可以挂计数，但要说明；没有 `stackAlloc`，实际是 `allocStack`（`jrt.ts:1931`）；没有 `rcheck` 方法，实际是 `fenceEnter` / `fenceBorrow`（`jrt.ts:1659` / `1669`）；`Vec` 的扩容入口是 `push` / `reserveVec`，`.clone()` 分派分散在 `jrt.ts:1464`–`1486`、`4896`–`5002`、`5163` 起几处，不是单一入口。建议映射表按实际名字和位置重写。
2. **`gen.ts` 并非完全不生成 `try/finally`**：守卫包装 `wrapCallWithGuards` 等（`gen.ts:5930` 起）会生成 `try/finally`。铁律只针对作用域出口，§3.1 的措辞应改成“作用域出口不用 `try/finally`”。
3. **`std` 现状**：`Tapestry.toml` 目前只注册了 7 个模块（`io` / `fs` / `net` / `env` / `process` / `math` / `mem`），多数是宿主 I/O 封装，在 `jrt` 里走外部函数桩（`TestOutcome.viaExtern`），这些模块的性能画像意义有限。“20+ 模块”是 Wave 1A/1B 之后的目标，应写明。`C5` 建议附带 `externCalls` 计数，凡是调用过桩的测试，画像标为“含桩”。
4. **`benchmarks/std_probes/` 目前不存在**，应列进切片 B 的新建范围，并对照 [`project_discipline.md`](../../rules/project_discipline.md) 说明它放在 `benchmarks/` 下是否符合基准实验纪律。`@N=` 命名约定建议以工具文档（如 `tools/README.md` 的 `std_test` 一节）作为单一真值源。
5. **§5.2 第 4 点“可直接与 C99 原生指标对齐”没有依据。** `jrt` 步数是抽象代价，`Vec` 模型和原生实现差别尤其大（见 A1）。建议改成“C99 后端落地后实测对齐（目标）”。
6. **§3.5 的 JSON 形状**：`check` 失败分支另有 `checkErrors` / `checkCodes` 字段（`jenny.ts:251`），描述不完整，不影响结论，补全即可。
7. **切片粒度**：切片 A 同时改 `jrt.ts` / `arena_rt.ts` / `gc_rt.ts` / `gen.ts` / `run.ts` / `jenny.ts`，和主线 `S2.6` / `S2.7` 撞车的概率不低。建议拆成两片：A1 做 `jrt` 资源账本 + `run.ts` 测试边界 + `--profile` 输出，不碰 `gen.ts`；A2 做 `gen.ts` 帧钩子、循环钩子以及按帧归属的计数。A1 可以先交付资源账本，A2 再交付热点榜和循环内归属。是否需要结构设计卡，按 [`implementation_sop.md`](../../rules/implementation_sop.md) 判断后写进交接单。
8. **缺风险与临时措施章节**：A1 的独立代价模型算长期方案，还是等 `jrt` `Vec` 模型改造前的过渡方案？如果是过渡方案，要按铁律 5 登记退役计划。
9. **状态行**：工作区版本把“规划定稿 v1”改成了“✅ v1”。评审意见处理完之前，建议写成“v1 草案（评审意见待处理）”。

### 8.4 已核对一致的事实

`Runtime.tick(cost)` 与步数计数（`jrt.ts:1008`）；`newHandle` 复用空闲表项（`jrt.ts:1025`）；`mark()` / `leaks(since)`（`jrt.ts:1843`–`1853`）；`enter` / `exit` / `unwindTo`（`jrt.ts:1856`–`1910`）；`load(inputs, budget, pkg, opts, genOpts)` 签名，`GenOptions.elideArenaChecks`，`Loaded.arenaStats`（`run.ts:128`、`gen.ts:101`）；`TestOutcome.minor` 和轻微级事件计数（`run.ts:100`–`155`）；CLI 已有 `--gc-policy=forbid` / `--strict-handles` / `--json`；`frontendRun` 每次检查开头调用 `resetCompilerState()`（`check_file.ts:188`）；`countNodeKinds` 存在（`surface_ast.ts:859`）；`D324` 交接单存在；编排计划 §2.4 已经预留 `std_test_cmd`。

### 8.5 建议处置顺序

1. **请用户裁定**：A1（另设代价模型，P1 的“精确”指什么）、A3（规模探针预算和 `timeout` 怎么归类，P2 的边界）。
2. 起草方改 A2、A4 和 B1–B8，同步更新 §3.1、§3.2 映射表、§4.2、§5.1 schema、§6 切片表。
3. 按 §8.6 调整指标定位：措辞降级、三层分存、下游用途收紧、登记 C99 校准后续项。
4. C 级问题顺手修正。完成后把状态改回“定稿”，再派切片 A 的交接单。

### 8.6 补充意见：`jrt` 性能数据怎么定位（2026-11-29 与用户讨论后补充）

**用户意见**：`jrt` 是为验证编译器正确性设计的，拿来测性能需要一定改造；它也模拟不了 CPU 缓存、分支预测这类硬件行为，测出来的数据只能作参考，和实际运行性能不是一回事。

评审方同意。前面的 A1、B4 是这个问题在具体机制上的表现，这里把它提升为方案层面的定位问题。

**1. 措辞降级。** 方案里的“确定性性能审计”“性能画像”（§1.2 第 2 条、§2.1 `C5`、§3 标题）说得过头了，建议统一改成“`jrt` 抽象机操作计数（参考指标）”。`PERF_*` 标签说明也加上“`jrt` 观测到的”这个限定。

**2. 按可信度把指标分三层，schema 里分开存，不要混在一个 `c5_profile_agg` 里。**

| 层 | 内容 | 可信度与用法 |
| :-: | :--- | :--- |
| **T1 语义操作计数** | 各存储域分配次数、显式 `.clone()`、聚合整体复制、`handle.get` / `rcheck` / gc 守卫获取次数、析构钩子次数、运行期边界检查次数 | 由程序语义决定，基本不受 `jrt` 实现细节影响。原生后端优化可能消掉一部分，所以它们是**上界**。作主要信号用 |
| **T2 依赖代价模型的量** | 步数、热点榜、扩容搬移量、循环内步数、复杂度斜率 $\hat{\alpha}$ | 取决于 `jrt` 的实现选择（`Vec` 最坏情况模型、`tick` 插在哪里），要先有 A1 那套独立代价模型。**只用来看渐近阶和同一提交下的相对比较，不看常数因子** |
| **T3 `jrt` 给不了** | 缓存局部性、分支预测、内联、SIMD、内存布局、分配器真实开销 | 只能等 C99 后端加 `libjenny_rt v1` 落地后，靠原生基准测（墙钟 + 硬件计数器），不在本方案范围 |

**3. 改造的边界。** 分析器只能作为旁路：计数和代价模型不能改变 `jrt` 任何可观测的正确性行为，比如 `STALE_REF` 检测、违例和故障判定、计步预算。如果为测性能需要改 `jrt` 的语义模型（例如 `Vec` 分配模型），须另案处理，不能在本方案里顺手做。

**4. 下游用途（§5.2）按可信度收紧。**
- 用途 1（诊断码诱导出 `.clone()`）、用途 2（找优化候选模块）：用 T1 加 T2 的渐近阶就够了，可以保留。
- 用途 3（性能感知 DPO）：**只用 T1 计数，以及跨 3 个以上规模点都显著的渐近阶差异**，不用步数的常数差异；产出的配对标上 `metric_source: "jrt_reference"`。要特别防一种偏差：模型会去迎合 `jrt` 里便宜、原生却慢的写法。典型例子是基于 `handle` 或指针跳转的链式结构，在 `jrt` 里和连续数组几乎没有差别，原生运行时却会因为缓存不命中慢很多。
- 用途 4（RLVR 塑形奖励）：**暂缓**。前置条件是 C99 原生基准落地后，在一组基准上测出 `jrt` 指标和原生耗时的秩相关（例如 Spearman），只有相关性达标的指标才能进奖励。本方案只负责保留数据。

**5. 登记后续校准项。** C99 后端可用后，用同一批 `std` 规模探针跑原生基准，逐个指标做相关性校准，相关性低的指标退役。这一项写进 §6 的后续工作，也写进 ROADMAP 对应的里程碑，避免参考指标长期被当成真实性能用。

---

## 9. v2 修订与用户拍板处置对照表（2026-12-01）

> 第 8 节 `claude-code` 评审意见原文已 100% 原样保留，以下为逐条闭环落盘索引：

| 评审条目 | 级别 | 核心问题摘要 | v2 处置结果与落盘章节 |
| :-: | :-: | :--- | :--- |
| **`A1`** | A 级 | `jrt` 的 `Vec.push`/`reserveVec` 每次强制重分配抓 `STALE_REF` 并扣 `oldLen` 步，导致原始扩容数与步数退化为 $O(N^2)$、`with_capacity` 失效 | **已按用户 `Q1` 拍板闭环（§1.2、§3.2）**：保持 `jrt` 最坏情况安全语义零改动；在 `JrtProfiler` 内设旁路几何容量模型（`WeakMap<VecV, { simCap }>`，`cost_model_version: 1`），`T1` 剔除内部伪造重分配 `Res`，`T2` 仅超 `simCap` 时计模拟扩容与搬移、未超容 `push` 计 $O(1)$ 抽象步数。 |
| **`A2`** | A 级 | 循环外层 `loopCtx` 不调 `enter()` 导致循环帧泄漏至外层块末；异常出口不回退 `scopes` 且不应挂 `closeGcDomain` | **已闭环（§3.1）**：① 循环在 JS 标签块紧后方显式发射 `rt.profLoopExit(loopId)`（覆盖正常结束、普通 `break` 与带标签 `break`）；② `run.ts` `runOneInner` 入口与全部出口（含 `catch`）显式调 `profBeginTest` / `profEndTest` 清栈并标 `aborted: true`，不碰 `closeGcDomain`。 |
| **`A3`** | A 级 | 默认 `1,000,000` 计步预算会把慢速规模探针变 `timeout` 门禁失败，与 P2“零拦截”冲突 | **已按用户 `Q2` 拍板闭环（§1.3、§3.4、§4.2）**：普通功能测试维持 `1,000,000` 步防死循环硬门禁；专用规模探针独立使用放宽预算 `scaleBudget`，超限时退出码仍返 `0`，仅标 `aborted_timeout: true` 与 `PERF_STEP_BUDGET_EXCEEDED`。 |
| **`A4`** | A 级 | 每轮自愈跑 `--holdout` 存在泄题风险，未衔接 FC-3；且 `overfit_gap` 在通过态恒为 `0` | **已按用户 `Q3` 拍板闭环（§2.1、§4.2）**：新增 `--stage` 硬门控，非 `accepting` 阶段传 `--holdout` 直接报错拒绝；回灌严守 FC-3 黑盒摘要；规模探针结果对编码模型不可见；注明 `overfit_gap` 仅在留出撞红轮次有信息量。 |
| **`B1`** | B 级 | `FrontendResult` 未暴露推导效果与 `@safe`/`@unsafe`，且缺规则出处 | **已按用户 `Q4` 闭环（§2.1、§6.1 切片 `B`）**：注明规则出自 `phase1_std_construction_plan.md` §2.2 与 §7 第 5 条；将 `compiler/src/check_file.ts` 纳入切片 `B` 新增只读摘要导出函数。 |
| **`B2`** | B 级 | `ArenaEmitterStats` 静态位点数与动态执行次数口径混同，双遍运行非零成本 | **已闭环（§3.3）**：静态发射统计独立存 `arenaStaticStats`；切片 `A2` 在开启钩子时向被消除位点注入 `rt.profArenaElided()`，单次编译运行直接测出动态省掉的检查命中数 `arenaDynamicElidedHits`。 |
| **`B3`** | B 级 | `std_test` 与 `M1`–`M3` 归并分工不清，影子矩阵并发追加同一 JSONL 有竞争风险 | **已闭环（§2 图、§4.3）**：`std_test.ts` 只向每调用方独立路径写 `step_report.json`（零并发冲突）；由编排器主控单线程 `std_telemetry.ts` 归并 `M1`–`M3`、算 `delta` 并顺序追加 `perf_trajectories.jsonl`。 |
| **`B4`** | B 级 | 逐比特可复现仅限同提交同模型版本，且热点榜缺稳定 tie-break | **已闭环（§1.3、§3.3、§4.3、§5.1）**：限定同 `(compiler_commit, cost_model_version)` 前提，轨迹强制带双版本号，版本不同时 `delta` 置不可比；热点榜按步数降序后以 `fnKey`/`site` 字典序稳定排序。 |
| **`B5`** | B 级 | `test` 体构造 $N$ 个输入污染被测函数斜率与纯视图分配判定；两点斜率缺未归类区间 | **已闭环（§3.2、§3.4、§3.5）**：切片 `A2` 按目标模块帧重入计数分离 `wholeTest` 与 `targetInclusive`；拟合要求 $\ge 3$ 个规模点做 OLS 并输出 $R^2$，明确标注过渡区间为 `"unclassified"`。 |
| **`B6`** | B 级 | 测试路径与现有仓库目录及 `regress.ts` E 号登记惯例不符 | **已闭环（§6.1）**：改为 `compiler/tests/runtime/profiler_tests.ts`（登记 `regress.ts` 新 `Exx` 号）与 `tools/tests/std_test_test.ts`。 |
| **`B7`** | B 级 | `state_guard.ts`（`E37`）仅扫 `compiler/src`，未覆盖 `compiler/runtime/` | **已按用户 `Q4` 闭环（§1.3、§6.1 切片 `A1`）**：在切片 `A1` 中同步扩展 `state_scan.ts` / `state_guard.ts` 覆盖 `compiler/runtime/`。 |
| **`B8`** | B 级 | 缺关态 `prof === null` 运行期耗时目标值及 `regress` 自检/验收档位说明 | **已闭环（§1.3、§6.1 切片 `A1`）**：给出关态 `regress` 墙钟增量 `< 3%` 目标值（待实测回填），明确自检跑默认档、独立验收跑 `--full --with-cli`。 |
| **`C1`～`C9`** | C 级 | 方法名偏差、局部 `try/finally` 措辞、`std` 7 模块与 `externCalls` 含桩、`benchmarks/std_probes/` 与 `tools/README.md`、C99 对齐措辞、`check` 失败 JSON、切片拆分、风险治理、状态行 | **已全部闭环（§1～§7）**：核正全部真实方法名与 `private` 可见性（§3.3）、修正作用域出口措辞（§3.1）、增加 `externCalls`/`hasExternStubs`（§3.3/§4.1）、补齐新建目录与规范真值源（§3.4/§6.1）、拆分为 `A1/A2/B` 三片（§6.1）、增设风险与非临时补丁定性节（§6.3）。 |
| **`§8.6`** | 顶层定位 | `jrt` 数据仅作抽象机参考指标，应降级措辞、分 `T1/T2/T3` 三层、收紧 DPO、暂缓 RLVR 并登记 C99 秩相关校准 | **已全面闭环（标题、§1.2、§3.3、§5.1、§5.2、§6.2）**，并同步写入 [`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) §4 第 3 项。 |
