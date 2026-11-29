# 标准库针对性轻量级测试与 `jrt` 性能分析器专项方案

> **状态**：✅ 规划定稿 v1（已落盘用户 2026-11-29 关于 `Q2` 轻量测试边界、`P1` 分析器插桩深度与 `P2` 性能纯记录零拦截轨迹化的拍板结论）
> **起草日期**：2026-11-29
> **任务单**：[`T-20261129-std-test-profiler-plan`](../handoff/T-20261129-std-test-profiler-plan.md)
> **上位与关联计划**：
> - [`2026-11-28_ai_model_training_master_plan.md`](./2026-11-28_ai_model_training_master_plan.md)（三阶段模型训练总纲）
> - [`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md)（§2.4 `std_test_cmd` 预留接口）
> - [`2026-11-28_phase1_std_construction_plan.md`](./2026-11-28_phase1_std_construction_plan.md)（Wave 1A/1B 标准库打造负载）
> **涉及核心基线**：[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)、[`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)、[`compiler/src/backend/js/run.ts`](../../compiler/src/backend/js/run.ts)、[`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)

---

## 1. 设计背景与核心原则

### 1.1 为什么 `std` 不能复用全量 `regress.ts`，而需要专门的轻量级测试与性能审计体系？

在编排器 [`std_factory`](./2026-11-28_orchestrator_std_extension_plan.md) 流水线中，单个标准库模块会经历高频闭环（主编码器多轮自愈 + 影子小模型矩阵并发评测 + 验收留出探针）。现有编译器全量回归 [`compiler/tools/regress.ts`](../../compiler/tools/regress.ts) 存在两重错位：
1. **耗时与关注点错位**：`regress --full --with-cli` 单次耗时约数分钟，95% 以上算力花在文法同步、静态负例拒绝矩阵、模糊器与形式化向量上——当任务仅新增或修改 `library/std/` 下的 `.jni` / `.jn` 时，编译器本身并未改动，重复跑编译器回归纯属空转；
2. **评测维度缺失**：`regress.ts` 只回答“编译器坏没坏”，却无法回答标准库建设最关心的四个核心问题：
   - 修改某个 `std` 基础模块后，依赖它的下游 `std` 模块有没有被破坏？
   - 小模型写出的 `.jn` 是真的满足契约，还是仅仅拟合了浅层用例？
   - 代码在五存储域下的**分配次数、扩容搬移、隐蔽 `.clone()` 与运行期借用守卫开销**究竟如何？
   - 从首稿报错、多轮自愈到后续优化迭代，代码的正确性与性能指标走出了怎样的**演化轨迹**？

### 1.2 核心设计原则（用户 2026-11-29 拍板口径）

1. **门禁与观测解耦（“对错严守门禁，性能纯记轨迹”——拍板 P2）**：
   - **功能与内存安全层（阻断门禁）**：静态零错、`--gc-policy=forbid` 域洁净度、`--strict-handles` 零泄漏/零违例、蓝图测试、留出对抗探针与包内反向依赖联调，作为硬门禁守住 `library/std` 正确性底线；
   - **性能与模型行为层（零拦截纯记录）**：**不对任何性能指标或性能异味标签设门禁拦截**。每一轮生成的代码（含自愈中间态、影子模型首稿/终稿、验收探针运行、后续专项优化轮次）统一采集完整确定性性能画像并落盘为**纵向轨迹数据（Trajectory Data）**，既不干扰小模型的自然编码分布，又为后续代码迭代优化、性能感知 DPO 偏好对与阶段三 RLVR 提供完整演进样本。
2. **抽象机级确定性性能审计（拍板 P1）**：
   - 不依赖宿主机 V8 墙钟计时（微秒级函数受 JIT 预热与 GC 抖动污染严重、跨机器不可复现）；
   - 直接在 [`jrt.ts`](../../compiler/runtime/jrt.ts) 单一咽喉点与 [`gen.ts`](../../compiler/src/backend/js/gen.ts) 可选轻量帧/循环钩子中插入确定性分析器 `JrtProfiler`：同一份 `.jn` 在任何机器、任何时刻跑出的步数、分域分配、扩容搬移量与安全检查次数 **100% 逐比特可复现**。
3. **默认零污染**：
   - 未开启 `--profile` 时，[`gen.ts`](../../compiler/src/backend/js/gen.ts) 产出的 JS 代码与现行基线**逐字节完全一致**，[`jrt.ts`](../../compiler/runtime/jrt.ts) `this.prof === null`，零模块级可变状态（严守 [`state_guard.ts`](../../compiler/tools/state_guard.ts) `E37`），对主线 `regress.ts` 零影响。

---

## 2. 八维测试数据采集矩阵（代码质量 `C1`–`C5` × 模型观测 `M1`–`M3`）

测试体系在同一轮轻量运行中同步产出两个平面的结构化数据：

```mermaid
flowchart TB
    subgraph Gate["通道 A：正确性与安全硬门禁（决定 Pass / Fail）"]
        C1["C1 静态契约与存储域洁净度<br/>check + --gc-policy=forbid + 效果边界"]
        C2["C2 蓝图测试 vs 留出探针<br/>功能正确性与契约过拟合差值"]
        C3["C3 存储域运行期不变量<br/>--strict-handles 零泄漏/零违例/状态差分"]
        C4["C4 包内反向依赖增量联调<br/>仅跑目标模块 + 下游可达消费方"]
    end
    subgraph Obs["通道 B：非阻断全量轨迹记录（只记录、不拦截）"]
        C5["C5 jrt 确定性性能画像<br/>步数热点 / 分域分配 / 扩容搬移 / 克隆 / 守卫税 / 复杂度"]
        M1["M1 通过与自愈漏斗<br/>逐 E0xxx 码 Pass@1 / Heal@k 转移矩阵"]
        M2["M2 上下文充分度与摩擦<br/>report_issue 缺口分类与警告保留率"]
        M3["M3 Token 经济性与精炼度<br/>缓存前缀占比 / 输出 Token / AST 密度"]
    end
    C1 --> C2 --> C3 --> C4
    C2 -.->|"开启 JrtProfiler 伴随采集"| C5
    C3 -.->|"开启 JrtProfiler 伴随采集"| C5
    C5 --> Traj[("perf_trajectories.jsonl<br/>多轮演化与 DPO 轨迹库")]
    M1 & M2 & M3 --> Traj
```

### 2.1 平面一：代码质量五维指标（`C1`～`C5`）

| 维度 | 指标名称 | 具体采集字段与校验内容 | 采集入口 | 门禁属性 |
| :-: | :--- | :--- | :--- | :-: |
| **`C1`** | **静态契约与域洁净度** | ① 配对 `.jni`/`.jn` `errorCount`、`warningCount` 及诊断码列表；② **`--gc-policy=forbid`** 通过性（锁死核心 `std` 零隐式 `gc` 依赖纪律）；③ 推导效果集合（Wave 1A 纯计算模块须无宿主 I/O 效果）；④ `@safe` 点位数与行号清单、`@unsafe` 计数（Wave 1A 须为 `0`） | [`check_file.ts`](../../compiler/src/check_file.ts) `frontendRun` | **硬门禁**（`PREFLIGHT` 容忍警告但记账；`ACCEPTING` 要求零错零警告） |
| **`C2`** | **契约完备度与留出差值** | ① 蓝图内置 `jenny_test` 通过数/总数（`blueprint_pass_rate`）；② 验收留出对抗探针通过数/总数（`holdout_pass_rate`）；③ **契约漏检差值 `overfit_gap = blueprint_pass_rate - holdout_pass_rate`**（若蓝图全绿而留出探针挂红，定量暴露 `.jni` 后置契约或用例偏弱） | [`run.ts`](../../compiler/src/backend/js/run.ts) `runOne` | **硬门禁**（两级测试均须 100% `pass`） |
| **`C3`** | **运行期安全与状态不变量** | 在 `--strict-handles` 下统计：`leak_count`（`rt.leaks(mark)`）、`violation_count`（`UAF`/`DOUBLE_DROP`/`RUNTIME_BORROW_VIOLATION`/`FENCE_ESCAPE`）、`fault_count`、`minor_events`（主柄析构撞存活 guard）、残余 `gc` 守卫/对象；容器与编解码器的伪随机状态序列参考模型对齐步数 | [`jrt.ts`](../../compiler/runtime/jrt.ts) + [`run.ts`](../../compiler/src/backend/js/run.ts) | **硬门禁**（全部违例/泄漏/轻微事件须为 `0`） |
| **`C4`** | **反向依赖增量联调冲击** | 解析 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml) 与各模块 `import` 边，求目标模块 $m$ 在 `std` 包内的反向传递闭包 $\text{RevDeps}(m)$，仅对 $\text{RevDeps}(m)$ 执行进程内 `check` + `run --strict-handles` | [`package.ts`](../../compiler/src/module/package.ts) 模块图 | **硬门禁**（下游消费方零回归破坏） |
| **`C5`** | **确定性性能与复杂度画像** | 由 `JrtProfiler` 采集每项测试与规模探针的：总步数与函数热点榜、五存储域分配账本、`Vec`/`String` 扩容次数与搬移元素数、聚合拷贝与 `.clone()` 次数、运行期借用/边界检查次数及静态消除率、多尺度复杂度增长指数 $\hat{\alpha}$、描述性异味标签 `PERF_*` | `compiler/runtime/profiler.ts`（新增） | **纯记录零拦截**（写入每轮轨迹供分析与迭代） |

### 2.2 平面二：模型与语言表现三维指标（`M1`～`M3`，全部纯记录）

| 维度 | 指标名称 | 具体采集字段与核心观测价值 | 数据源 |
| :-: | :--- | :--- | :--- |
| **`M1`** | **逐码通过与自愈转移漏斗** | `Static Pass@1`、`Functional Pass@1`、`Compile Heal@k`、`Blind Heal@m`；**诊断码状态转移对 `(prev_codes -> next_codes)`**（定位哪条 `fixRecipe` 一轮药到病除，哪条导致小模型修 A 破 B 陷入震荡） | `compiler_loop.ts` `attempts.jsonl` |
| **`M2`** | **上下文充分度与摩擦信号** | `report_issue` 触发率与分类占比（`CONTEXT_GAP` 缺内建/依赖信息、`CONTRACT_CONFLICT` 蓝图前后置矛盾、`SPEC_FRICTION` 语言规则卡壳）；模型在零错通过时残留的 `Wxxxx` 警告分布 | `attempts.jsonl` + 验收五向归因 |
| **`M3`** | **Token 经济性与实现精炼度** | `prompt_tokens`、静态前缀字节占比、`completion_tokens`、单轮耗时；产出 `.jn` 有效代码行数（LOC）、AST 节点总数、**实现膨胀比 `jn_loc / jni_decl_loc`**（识别冗余啰嗦实现） | 执行器回执 + [`surface_ast.ts`](../../compiler/src/frontend/surface_ast.ts) `countNodeKinds` |

---

## 3. `jrt` 内置性能分析器（`JrtProfiler`）详细架构设计

### 3.1 插桩分层与作用域栈对齐机制（落实拍板 P1）

为同时拿到**全运行时精确资源账本**与**函数级热点 / 循环内上下文定位**，分析器采用“`jrt.ts` 核心计数器 + `gen.ts` 可选轻量帧/循环钩子”协同架构：

```mermaid
flowchart LR
    subgraph Codegen["backend/js/gen.ts (emitProfileHooks?: boolean)"]
        G0["默认 false：生成 JS 与现行逐字节一致"]
        G1["开启 true：注入极简钩子<br/>rt.profEnter / rt.profExit<br/>rt.profLoopEnter / rt.profLoopIter / rt.profLoopExit"]
    end
    subgraph Runtime["compiler/runtime/jrt.ts + profiler.ts"]
        R1["调用栈与循环栈<br/>绑定 scopes.length，随 unwindTo 自动平衡弹栈"]
        R2["五大审计平面计数器<br/>挂于 Runtime.prof 实例，零模块级可变状态 (E37)"]
        R3["单测边界快照<br/>run.ts runOneInner 对齐 rt.mark() 重置与导出"]
    end
    G1 --> R1 --> R2 --> R3
```

#### 关键工程设计：不用 `try/finally`，靠 `scopes.length` 保证提前返回与异常 100% 平衡弹栈
[`gen.ts`](../../compiler/src/backend/js/gen.ts) 顶部铁律规定：**“出口用显式 `rt.unwindTo`，不用 `try/finally`”**。若只在函数末尾写 `rt.profExit()`，遇到中间 `return`、`?` 错误早退、`break` 跳出多重循环或运行期 `Fault` 时会导致分析器调用栈错位。为此采用**作用域水位联动弹栈**：
1. 进入函数/方法/算符/闭包体且 `rt.enter()` 后，调用 `rt.profEnter(fnKey, site)`，分析器压入调用帧 `{ fnKey, site, scopeDepth: this.scopes.length, selfSteps: 0, inclusiveSteps: 0 }`；
2. 进入 `while` / `for` 循环体前调用 `rt.profLoopEnter(loopSite)`，记录 `{ loopSite, scopeDepth: this.scopes.length, trips: 0 }`；每轮循环体开头调用 `rt.profLoopIter()`；
3. **统一退栈钩子**：在 `Runtime.exit(site)`（覆盖所有正常块结束、`unwindTo(depth, site)` 早退、`break`/`continue`、`?` 传播）以及 [`run.ts`](../../compiler/src/backend/js/run.ts) 异常兜底的 `rt.closeGcDomain()` 中，自动弹出所有 `scopeDepth > this.scopes.length` 的循环帧与函数帧并结算 `inclusiveSteps`。这样无需任何 `try/finally`，任何控制流路径下调用栈深度与 `loopDepth` 恒严格精确！

---

### 3.2 五大审计平面的精确挂载点与 Schema

新建纯数据与统计模块 `compiler/runtime/profiler.ts`（不 import 编译器前端，零顶层可变状态），定义单测级性能画像 `TestProfileReport`：

```ts
export interface FnHotspotEntry {
  readonly fnKey: string;          // 如 "std.slice.sort::insertion_sort" 或 "<closure@sort.jn:42>"
  readonly calls: number;          // 被调用总次数
  readonly selfSteps: number;      // 函数体自身消耗的 tick 步数（不含子调用）
  readonly inclusiveSteps: number; // 含子调用在内的总步数（同名递归合并去重）
  readonly maxRecursion: number;   // 该函数同时在栈上的最大递归重入层数
}

export interface LoopHotspotEntry {
  readonly site: string;           // 循环源码位点 "sort.jn:28:5"
  readonly fnKey: string;          // 所属函数
  readonly entries: number;        // 进入该循环的次数
  readonly trips: number;          // 循环体累计迭代总轮数
  readonly maxTripsPerEntry: number; // 单次进入循环的最大迭代轮数
}

export interface TestProfileReport {
  /** 平面 1：步数与调用树 */
  readonly steps: {
    readonly total: number;
    readonly inLoopSteps: number;     // 发生在 loopDepth > 0 内的步数
    readonly totalCalls: number;
    readonly closureCalls: number;    // hfn / fn 值间接调用次数
    readonly maxCallDepth: number;
    readonly totalLoopTrips: number;
    readonly topFunctions: readonly FnHotspotEntry[]; // 按 selfSteps 降序 Top-N
    readonly topLoops: readonly LoopHotspotEntry[];   // 按 trips 降序 Top-N
  };

  /** 平面 2：五存储域分配、存活水位与扩容搬移税 */
  readonly memory: {
    readonly totalResAllocs: number;
    readonly inLoopAllocs: number;    // 循环内触发的资源分配总次数
    readonly peakLiveRes: number;     // 单测期间同时存活的 Res 峰值
    readonly peakTempCells: number;   // 语句级临时槽 temps.length 峰值
    readonly byDomain: {
      readonly heapBoxes: number;     // ResKind = "box"
      readonly vecBufs: number;       // Vec 底层缓冲区新建次数
      readonly strBufs: number;       // 动态 String 缓冲区新建次数（不含静态字面量）
      readonly slotBufs: number;      // SlotBuf 新建次数
      readonly stackBufs: number;     // new stack 动态栈数组次数
      readonly stackSlots: number;    // new stack 累计申请元素槽位数
      readonly arenaInstances: number;// BumpArena 实例数
      readonly arenaChunks: number;   // Arena 底层块申请次数
      readonly arenaBytes: number;    // Arena 累计分配字节数（对象 + 切片 + arena str）
      readonly handleFreshSlots: number; // htab 新开辟表项数
      readonly handleReusedSlots: number;// htab 复用空闲表项数
      readonly gcObjs: number;        // 托管堆对象分配数
    };
    readonly reallocTax: {
      readonly vecReallocs: number;          // Vec 容量不足触发扩容重分配次数
      readonly vecCopiedElemsOnGrow: number; // Vec 扩容搬移的存活元素总数
      readonly strConcatAllocs: number;      // 字符串拼接/追加引发的新缓冲分配次数
    };
  };

  /** 平面 3：拷贝、深克隆与析构流量 */
  readonly traffic: {
    readonly scalarCopies: number;      // 平凡标量复制次数
    readonly aggCopyInstances: number;  // 结构体/元组/定长数组按值整体复制次数
    readonly aggCopyFields: number;     // 按值整体复制递归遍历的字段/元素槽总数
    readonly inLoopAggCopyFields: number;
    readonly explicitClones: number;    // 显式 .clone() 调用次数
    readonly inLoopClones: number;      // 循环内显式 .clone() 次数（关键异味信号）
    readonly dropValues: number;        // 非空拥有值析构次数
    readonly userDropHooks: number;     // 用户自定义 drop 钩子执行次数
    readonly gcRcOps: number;           // gc 引用计数增减操作总次数
  };

  /** 平面 4：动态安全检查税与静态消除对照 */
  readonly safetyTax: {
    readonly handleGuardAcquires: number;     // handle.get / get_mut 次数
    readonly inLoopHandleGuards: number;      // 循环内取句柄守卫次数
    readonly arenaRtChecks: number;           // 运行期实际执行的 Arena 借用/代际检查次数
    readonly inLoopArenaChecks: number;
    readonly arenaStaticElided: number;       // 对照 gen.ts ArenaEmitterStats 已静态消除的检查数
    readonly fenceGuards: number;             // rcheck 围栏守卫次数
    readonly gcKaGuards: number;              // gc KA 根锚定守卫次数
    readonly gcKbGuards: number;              // gc KB 读写借用守卫次数
    readonly boundsChecks: number;            // 切片/Vec/数组/字符串运行期下标与区间校验次数
  };
}
```

#### [`jrt.ts`](../../compiler/runtime/jrt.ts) 各咽喉点映射清单（改动集中、边界清晰）

| 审计项 | 挂载方法（位于 `compiler/runtime/`） | 统计动作（仅当 `this.prof !== null` 执行） |
| :--- | :--- | :--- |
| 步数推进 | `Runtime.tick(cost)` | 累加总步数、栈顶函数 `selfSteps`、`loopDepth > 0` 时累加 `inLoopSteps` |
| 资源生命周期 | `Runtime.newRes(kind, type, site)` / `release(r, ...)` | 按 `kind` 记账，维护 `curLiveRes` 更新 `peakLiveRes`；`loopDepth > 0` 记 `inLoopAllocs` |
| `Vec` 扩容税 | `jrt.ts` 内 `Vec.push` / `reserve` / `extend` 扩容分支 | 原 `cap > 0` 且换新 `Buf` 时 `vecReallocs++`，`vecCopiedElemsOnGrow += liveElemCount` |
| `new stack` / `Handle` / `Arena` / `GC` | `stackAlloc`、`newHandle`、`arena_rt.ts`（经 `ArenaHost` 回调）、`gc_rt.ts`（经 `GcHost` 回调） | 分别记账 `stackSlots`、区分 `reuse !== undefined` 新槽/复用槽、`arenaBytes`、`gcObjs` 与 `gcRcOps` |
| 聚合复制与 `.clone()` | `Runtime.copy(v)`、内建/特征 `.clone()` 分派入口 | `Rec` / `EnumV` 递归复制计 `aggCopyInstances` 与子槽数 `aggCopyFields`；`.clone()` 计 `explicitClones` 及 `inLoopClones` |
| 安全检查税 | `handleGet`、`arena_rt.ts` 校验入口、`rcheck`、`gcEnterGuard`、`checkBuiltinIndex` / 视图下标访问 | 分别记入 `safetyTax` 对应计数器，并按 `loopDepth > 0` 同步记循环内频次 |

---

### 3.3 多尺度经验复杂度拟合器（Multi-Scale Complexity Fitter）

除了单点绝对计数，轻量测试运行器支持**无需新增任何 Jenny 语法**的测试命名约定，自动拟合时间与空间复杂度阶：

- **约定格式**：在 `jenny_test` 或独立性能探针文件中，若同一组测试命名为 `test "<group>@N=<规模整数>"`（至少 2 个不同规模点，推荐 `N=64` 与 `N=512`，8 倍跨度）：
  ```jenny
  test "scale_binary_search@N=64" { ... }
  test "scale_binary_search@N=512" { ... }
  ```
- **拟合计算**：对每个 `<group>` 按 $N_1 < N_2$ 计算经验增长比与对数斜率：
  $$\hat{\alpha}_{\text{step}} = \frac{\ln(\max(1, \text{steps}(N_2)) / \max(1, \text{steps}(N_1)))}{\ln(N_2 / N_1)}, \quad \hat{\beta}_{\text{alloc}} = \frac{\ln(\max(1, \text{allocs}(N_2)) / \max(1, \text{allocs}(N_1)))}{\ln(N_2 / N_1)}$$
  - $\hat{\alpha}_{\text{step}} \le 0.35$：经验 $O(1) / O(\log N)$ 级；
  - $0.80 \le \hat{\alpha}_{\text{step}} \le 1.35$：经验 $O(N) / O(N \log N)$ 级；
  - $\hat{\alpha}_{\text{step}} \ge 1.75$：经验超线性 / $O(N^2)$ 级。

---

### 3.4 自动性能异味标签（`PERF_*` —— 纯描述性标注，零阻断拦截）

为便于统计聚合、验收参考与后续构造训练语料，测试运行器根据 `TestProfileReport` 自动打上一组**纯描述性异味标签（`perf_notes`，绝不改变退出码或阻断流水线）**（下述启发式分界均为初始观测参考线，待 Wave 1A 实测分布出来后校准）：

| 标签码 | 触发观测特征（初始启发式参考线，待实测校准） | 揭示的典型编码问题 |
| :--- | :--- | :--- |
| `PERF_VEC_REALLOC_CHURN` | 单测内 `vecReallocs >= 3` 且 `vecCopiedElemsOnGrow >= 16` | 已知或可预估输出长度时漏用 `Vec.with_capacity(n)`，反复翻倍扩容搬移 |
| `PERF_CLONE_IN_LOOP` | `inLoopClones > 0` | 在循环体内调用 `.clone()`（小模型为规避 `own`/`mut` 借用报错最常见的低效写法） |
| `PERF_AGG_COPY_IN_LOOP` | `inLoopAggCopyFields >= 64` | 在循环内按值反复搬运大结构体或定长数组，未利用只读借用传递 |
| `PERF_GUARD_IN_HOT_LOOP` | `inLoopHandleGuards >= 16` 或 `inLoopArenaChecks >= 32` | 将 `h.get()?` 或动态守卫获取写在最内层循环（本可在循环外取一次守卫复用） |
| `PERF_ALLOC_IN_PURE_VIEW` | 函数签名入参/返回值全为标量或只读视图（`str` / `[]T`）但被测过程 `totalResAllocs > 0` | 本应零分配原地扫描的纯视图算法里偷建了临时 `Vec` 或 `String` |
| `PERF_SUPERLINEAR_STEPS` | `@N=` 多尺度组测出 $\hat{\alpha}_{\text{step}} \ge 1.75$ | 算法退化为平方级 $O(N^2)$（如循环内线性查找或字符串反复 `+` 拼接） |

---

### 3.5 CLI 接口扩展（[`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)）

在现有 `node compiler/src/jenny.ts run` 子命令上新增可选开关 `--profile`：
- **终端人类可读模式**（`jenny run <file> --profile`）：在原有通过/未通过汇总下方，追加一张精简性能摘要表（总步数、分域分配数、扩容次数、克隆次数、安全检查次数及 Top-5 热点函数）；
- **机器可读 JSON 模式**（`jenny run <file> --json --profile`）：保持顶层 `{ files, check, unsupported, outcomes }` 100% 向后兼容，仅在每项 `TestOutcome` 上附加可选字段 `profile?: TestProfileReport`，并在顶层附加 `arenaStaticStats: ArenaEmitterStats`。不传 `--profile` 时输出 JSON 与现行完全一致。

---

## 4. 标准库针对性轻量级测试运行器（`tools/std_test.ts`）设计

### 4.1 为什么采用单进程内存复用架构？

若通过 shell 逐个模块起 `node compiler/src/jenny.ts` 子进程，每次都要重新解析加载 [`builtins.gen.ts`](../../compiler/src/sema/builtins.gen.ts) 与 TS 模块图。`tools/std_test.ts` **在单个 Node 进程内直接 import [`check_file.ts`](../../compiler/src/check_file.ts)、[`package.ts`](../../compiler/src/module/package.ts) 与 [`run.ts`](../../compiler/src/backend/js/run.ts)**（每次检查前按规矩调用 `resetCompilerState()`）：
- 单模块全套（目标模块双策略 `check` + 蓝图 `run --strict-handles --profile` + 留出探针 + `std` 包内反向依赖联调）目标耗时控制在 **`2s ～ 5s` 以内（目标值，待实测）**；
- 全量 `library/std/` 20+ 模块清扫目标耗时控制在 **`15s ～ 30s` 以内（目标值，待实测）**，相比全量 `regress` 提速一个数量级以上。

### 4.2 四步针对性测试流水线

给定目标模块路径干（如 `--module library/std/slice/search`）及可选留出探针目录（`--holdout <dir>`）：

1. **Step 1：目标模块双重静态与域洁净校验（`C1`）**
   - 对配对 `<mod>.jni` + `<mod>.jn`（及 `D324` 合入后的导入闭包）运行 `frontendRun(..., { gcPolicy: "forbid" })`；
   - 扫描 Core AST 采集 `@safe` / `@unsafe` 属性位点、推导效果与 `countNodeKinds` 代码精炼度指标（`M3`）。
2. **Step 2：目标模块蓝图测试 + `JrtProfiler` 全审计运行（`C2` + `C3` + `C5`）**
   - 调用 `load(inputs, budget, pkg, { strict: true, profile: true }, { emitProfileHooks: true, elideArenaChecks: true })`（同时可快速对比 `elideArenaChecks: false` 与 `true` 的 `arenaStaticStats`，零成本采集静态消除率！）；
   - 逐条运行 `jenny_test`，校验 100% `pass`、零泄漏、零轻微级事件，并收集每条测试的 `TestProfileReport`。
3. **Step 3：留出对抗探针与规模探针运行（`C2` + `C3` + `C5`，若有）**
   - 若传入 `--holdout`（验收线编写的对抗/状态序列探针，或 `benchmarks/std_probes/<mod>_perf.jni` 规模探针），挂载目标包执行并记录 `overfit_gap`、多尺度复杂度斜率 $\hat{\alpha}_{\text{step}}$ 及 `PERF_*` 标签。
   - **注意（遵循拍板 P2）**：若规模探针是为纯性能测量而设（仅含性能工作负载），只要功能未抛错/未泄漏即判门禁通过，其步数与分配曲线纯记录入轨迹文件。
4. **Step 4：包内反向依赖图精准裁剪联调（`C4`）**
   - 扫描 `library/std/Tapestry.toml` 下已注册的全部模块 `import` 声明，构建有向依赖图 $G_{\text{std}}$；
   - 求目标模块 $m$ 的反向可达集 $\text{RevDeps}(m) = \{ u \in G_{\text{std}} \mid u \xrightarrow{+} m \}$；
   - 仅对 $\text{RevDeps}(m)$ 内的下游模块运行 `check (--gc-policy=forbid)` + `run (--strict-handles)`，确保修改底层模块（如 `std.cmp` 或 `std.mem`）不会静默破坏上层模块（如 `std.slice.sort` 或 `std.collections.flat_map`）。

### 4.3 与编排器 `std_factory` 的无缝对接协议

在 [`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md) §2.4 预留的 `std_test_cmd` 中，直接配置为：
```bash
node tools/std_test.ts --module <target_module> --round-tag <stage_and_seq> --traj-out <batch_telemetry_dir>/perf_trajectories.jsonl --json-out <step_report.json>
```
- **退出码语义**：仅当 `C1`～`C4` 功能/安全门禁任一项失败时返回非零退出码 `1`；`C5` 性能数据无论快慢或是否带有 `PERF_*` 标签，**退出码恒为 `0`**。
- **给验收大模型的自动简报**：`computeStdAcceptanceFacts()` 读取 `<step_report.json>`，把热点函数 Top-5、分域分配数、`vecReallocs`、`inLoopClones` 与 `perf_notes` 渲染成一目了然的 Markdown 小表注入验收提示词，供前沿大模型在验收报告中做专业点评与存档（不硬性阻断放行）。

---

## 5. 多轮演化轨迹数据架构（服务后续迭代优化与训练）

按用户拍板 **P2（“把每一轮的结果看成是测试数据，为后续迭代优化提供轨迹数据”）**，所有运行轮次追加写入统一的 `perf_trajectories.jsonl`。

### 5.1 单条轨迹点（`StdTrajectoryRecord`）Schema

```json
{
  "schema_version": 1,
  "timestamp": "2026-11-29T14:00:00Z",
  "batch_id": "B-20261201-std-wave1a-2",
  "task_id": "T-20261201-std-slice-sort",
  "target_module": "library/std/slice/sort",
  "track": "primary",
  "coder_label": "haiku-4.5-full",
  "model": "claude-haiku-4-5",
  "prefix_tier": "full_skill",
  "round_kind": "blind_heal",
  "seq": 3,
  "jn_sha256": "a94f...",
  "gate_passed": true,
  "c1_static": { "errors": 0, "warnings": 0, "gc_forbid_ok": true, "safe_sites": 0, "unsafe_sites": 0 },
  "c2_correctness": { "blueprint_total": 12, "blueprint_passed": 12, "holdout_total": 6, "holdout_passed": 6, "overfit_gap": 0 },
  "c3_safety": { "leaks": 0, "violations": 0, "minor_events": 0 },
  "c4_revdeps": { "checked_modules": [], "all_passed": true },
  "c5_profile_agg": {
    "total_steps": 18420,
    "in_loop_steps": 16910,
    "max_call_depth": 14,
    "total_res_allocs": 2,
    "vec_reallocs": 0,
    "vec_copied_elems_on_grow": 0,
    "agg_copy_fields": 48,
    "explicit_clones": 0,
    "in_loop_clones": 0,
    "handle_guard_acquires": 0,
    "arena_rt_checks": 0,
    "arena_static_elided": 0,
    "bounds_checks": 3120,
    "scaling_groups": [
      { "group": "scale_sort_unstable", "n1": 64, "n2": 512, "step_ratio": 10.4, "alpha_step": 1.12, "beta_alloc": 0.0 }
    ],
    "perf_notes": []
  },
  "m3_conciseness": { "jn_loc": 118, "ast_nodes": 642, "prompt_tokens": 5120, "completion_tokens": 980 },
  "delta_vs_prev_pass": {
    "prev_seq": 2,
    "steps_delta": -41200,
    "allocs_delta": -8,
    "in_loop_clones_delta": -4
  }
}
```

### 5.2 这份轨迹数据在后续阶段的四大直接用途

1. **定位“借用检查诱导的性能退化”（阶段一语言与 Skill 复盘）**  
   对比同一任务 `seq=1`（报 `E0201`/`E0202`）与 `seq=2`（编译通过）：若发现多个小模型在修复所有权报错时普遍出现 `in_loop_clones` 从 `0` 跳升到正数，说明对应诊断码的 `fixRecipe` 或 `SKILL.md` 缺乏“优先用只读切片/外提借用而非 `.clone()`”的引导，可精准靶向改进文档与诊断处方。
2. **标准库后续专项性能优化基线（`v0.3` / `v0.4` 代码打磨）**  
   第一阶段快速建成 `library/std` 功能底座后，无需靠人工通读几千行 `.jn` 找瓶颈——直接查询 `perf_trajectories.jsonl` 中带有 `PERF_VEC_REALLOC_CHURN`、`PERF_CLONE_IN_LOOP`、`PERF_GUARD_IN_HOT_LOOP` 或高 $\hat{\alpha}_{\text{step}}$ 的模块列表，按收益高低派发专项性能优化单，并用优化前后的轨迹差值 `delta_vs_prev_pass` 量化优化收益。
3. **零人工标注合成“性能感知 DPO 偏好对”与多步代码优化语料（阶段二 SFT / DPO）**  
   - **横向配对**：同一 `.jni` 下，影子模型 A 与模型 B 均 `gate_passed: true`，但模型 A `total_res_allocs = 0, explicit_clones = 0, alpha_step = 1.02`，模型 B `vec_reallocs = 5, in_loop_clones = 12` $\rightarrow$ 自动产出高质量 `chosen = A, rejected = B` DPO 样本；
   - **纵向轨迹**：从初版功能通过实现 $v_1$ 到后续优化版 $v_2$ 的演进对 $(v_1 \to v_2)$，直接构成“在保持契约不变前提下消除冗余分配与守卫税”的代码重构训练样本。
4. **阶段三编译器在环 RLVR 的连续塑形奖励（Shaped Reward）先验**  
   在未来接入 GRPO 强化学习时，纯二值奖励（`0/1` 编译测试通过）容易遇到奖励稀疏或模型学会“无脑 `.clone()` 保通过”；`JrtProfiler` 验证成熟的 `(total_steps, total_res_allocs, vec_reallocs, in_loop_clones)` 确定性指标，可直接与 C99 原生指标对齐，作为防作弊的辅助性能奖励项。

---

## 6. 正交分切片落地路线与工作量规划

本方案与主线 `v0.2` Wave 2（`S2.6`/`S2.7`）及编排器基础切片 `Orch-Std-1`～`2` 高度解耦，按 **2 个独立正交切片** 推进（遵循实现与独立验收分离铁律）：

| 切片编号 | 建议任务 ID | 触及文件范围 | 核心交付物与准出验收标准 | 依赖关系 |
| :-: | :--- | :--- | :--- | :--- |
| **切片 A** | `T-20261129-jrt-profiler` | `compiler/runtime/profiler.ts`（新）<br/>[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)<br/>[`compiler/runtime/arena_rt.ts`](../../compiler/runtime/arena_rt.ts)<br/>[`compiler/runtime/gc_rt.ts`](../../compiler/runtime/gc_rt.ts)<br/>[`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)<br/>[`compiler/src/backend/js/run.ts`](../../compiler/src/backend/js/run.ts)<br/>[`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)<br/>`compiler/tests/jrt_profiler_tests.ts`（新） | 1. 落地五大审计平面 `JrtProfiler` 与 `jenny run --profile [--json]`；<br/>2. **零污染证明**：不传 `--profile` 时 `gen.ts` 生成代码与基线 `0 diff`，`E37` `state_guard.ts` 通过，现有 `regress.ts` 全绿；<br/>3. **退栈与确定性单测**：覆盖 `?` 早退、`break` 跳出多层循环、`Fault` 异常退栈平衡性，验证连续两次运行 `TestProfileReport` 逐字段全等，验证 `vecReallocs`、`inLoopClones`、`inLoopHandleGuards` 精确命中。 | **无前置依赖，立即可开**（注意与主线若同时改 `jrt.ts`/`gen.ts` 的任务错峰合入即可） |
| **切片 B** | `T-20261130-std-lightweight-runner` | `tools/std_test.ts`（新）<br/>`tools/std_test/`（新：依赖图、规模拟合、异味标注、轨迹写入）<br/>`tests/std_test_runner.test.ts`（新） | 1. 单进程复用编译器前端与 `jrt`，打通 `C1`（含 `--gc-policy=forbid`）$\rightarrow$ `C2` $\rightarrow$ `C3`（`--strict-handles`）$\rightarrow$ `C4`（`Tapestry.toml` 反向依赖闭包增量联调）+ `C5`（`JrtProfiler` + `@N=` 多尺度斜率 + `PERF_*` 纯记录标签）；<br/>2. 严格验证**性能指标零阻断拦截**（构造慢速/多扩容但功能正确的探针，确认退出码恒为 `0` 且 `perf_trajectories.jsonl` 准确落盘）；<br/>3. 对接编排器 `std_test_cmd` JSON 输出契约与 `export-corpus` 性能 DPO 配对逻辑。 | 依赖**切片 A** 与 [`D324`](../handoff/T-20261129-d324-check-scope.md) 合入；可与 `Orch-Std-1` / `Orch-Std-2` 并行开发，在 `Orch-Std-3` 汇合 |

---

## 7. 关键拍板记录汇总（2026-11-29）

| 编号 | 决策议题 | 用户拍板结论 |
| :-: | :--- | :--- |
| **Q2** | `std_factory` 测试通道选择 | 不跑全量耗时的编译器 `regress.ts`，单独建设针对标准库正确性与小模型观测的轻量级测试通道（本方案）。 |
| **P1** | `jrt` 性能分析器插桩深度 | 采用 `jrt.ts` 运行时咽喉点 + `gen.ts` 可选轻量函数帧/循环头钩子（默认关闭零改动；开启时精确输出每函数 `self_steps` 热点榜及循环内克隆/守卫上下文）。 |
| **P2** | 性能评估结果的使用方式 | **不设门禁阻断拦截，只做完整记录**；将每一轮运行结果全部沉淀为纵向测试轨迹数据（`perf_trajectories.jsonl`），支撑后续代码迭代优化、性能感知 DPO 与强化学习训练。 |
