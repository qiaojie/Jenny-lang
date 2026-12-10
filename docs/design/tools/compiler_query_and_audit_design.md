# Jenny 编译器内建语义查询、安全/性能审计与模块级增量缓存架构设计

> **状态**：📋 **待评审论证（`v1.1` 修订稿，2026-12-01 初稿，2026-12-07 补充 §6 Agent 多轮等价棘轮性能收敛闭环）**——按 `AGENTS.md` §3 铁律第 3 条，定案前不修改现行语言规范与编译器行为，本文作为评审、架构论证与后续拆单依据。
> **关联提案与规划**：[`P-36`（标准库四层架构、Rust/C++ 映射总则与符号查询提案）](../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) §5、[`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)、[`2026-12-07_m0_2_3_c99_backend_plan.md`](../../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md)、[`todo.md`](../../plan/todo.md) §4
> **同级工具链设计**：[`agent_orchestrator_design.md`](./agent_orchestrator_design.md)、[`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md)
> **前置调研依据**：[`baml_agent_toolchain_and_compiler_engineering.md`](../../research/baml_agent_toolchain_and_compiler_engineering.md)、[`static_dynamic_program_analysis_and_convergence_survey.md`](../../research/static_dynamic_program_analysis_and_convergence_survey.md)、[`tacit_equivalence_proofs_and_iterative_optimization_survey.md`](../../research/tacit_equivalence_proofs_and_iterative_optimization_survey.md)
> **闭环的历史挂账与台账**：规范盘点 [`AX-L-7`](../specs/tests/32_axiom_round1_consolidation.md)（隐式守卫与 `@safe` 审计报告格式未定义）、[`core/00`](../specs/reference/06_memory_model_and_axioms.md) §2.3（用户担保区审计报告）、[`core/03`](../specs/reference/09_views_and_origin.md) §3.6（未验证外部目标契约假设审计）、编译器台账 [`D130`](../../ledger/compiler.md#d130)（`.jnsum` 增量构建摘要差分 `W0202` 缺少 CLI 入口）。

---

## 1. 背景诊断、核心定位与架构铁律

### 1.1 为什么必须由“编译器内建查询”承载，而非外挂检索脚本？

随着 `library/std/` 建设启动及后续业务包规模增长，Coding Agent 与人类开发者面临三类传统外部工具（`ripgrep`、Tree-sitter 语法索引、向量 RAG）**原理性无法解决**的深层问题：

1. **Jenny 的大量关键契约是“编译期推导真值”而非字面文本**：
   - 为降低编码心智负担（保 A），Jenny 不要求手写 `#[derive(...)]`、不在函数签名书写 `'a` 生命周期或 `effects [...]` 子句，也不要求显式标注运行期隐式守卫；
   - 某个复杂泛型结构体是否满足 `ArenaStorable` / `Send` / `Eq` / `Hash`、某个跨模块函数调用是否会通过 `FlowImpl` 冻结实参或引入 `FileSystem` 效果、某处 `arena` 直访或切片下标是否已被静态证明消去运行期检查——这些真值**只存在于编译器语义与降级通道内部**，任何纯文本/纯语法树工具都看不见。
2. **核心规范早已预设“安全与守卫审计报告”，但一直缺少统一工程载体**：
   - [`core/00_memory_model.md`](../specs/reference/06_memory_model_and_axioms.md) §2.3 规定 `uncheck`、`mask [Unsafe]`、FFI 裸指针属于“用户担保区，计入审计报告”；
   - [`next/05_handle_and_runtime_borrow.md`](../specs/reference/12_handle_and_runtime_borrow.md) §5.2 与 [`AX-L-7`](../specs/tests/32_axiom_round1_consolidation.md) 要求调试构建导出全部隐式守卫点位（路径、能力、是否消除及关联 `@safe` 申明）；
   - 将**安全审计**与**性能审计**直接内建为编译器查询引擎的标准透视镜，无需另起炉灶即可一次性兑现上述规范承诺。
3. **超大代码库下的冷启动雪崩风险**：
   - 现行 [`compiler/src/sema/check.ts`](../../../compiler/src/sema/check.ts) 虽在内存里实现了跨模块 `FlowImpl` 与 `EffectSummary` 传递，但 [`surface/02_modules_and_blueprint.md`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md) §4.4 规划的 `.jnsum` 派生摘要尚未持久化落盘，每次调用都会递归重解析并重检依赖闭包内所有 `.jn` 实现文件；
   - 当标准库与业务代码库扩展至数千模块时，必须在架构底层同步引入**模块级分片缓存、倒排索引与四级按需延迟计算**，使单次查询延迟与总仓库体积脱钩。

### 1.2 五条不可突破的设计铁律

1. **绝对只读与零语义干扰**：任何查询或审计子命令不得改变编译器的诊断判定结果，且遵循强类型输出总线纪律（`--json` 模式下无论查询命中或报错，`stdout` 恒为唯一合法 JSON 文档，日志与告警一律走 `stderr`）。
2. **四大真值源同源零复制**：内建类型/方法（`library/builtin/*.jni`）、诊断码与修复处方（`next/08`）、属性（`next/09`）、关键字与语法概念（`next/00`）全部从编译器现有生成表直接读取，严禁手工维护容易过期的平行文档副本，并设单测守卫强制 100% 覆盖。
3. **严格按需延迟计算（Pay-Only-For-What-You-Query）**：查模块归属不建 AST；查公开签名与跨模块效果不读上游 `.jn` 函数体；查单模块控制流/消检报告不重编任何依赖模块；查纯静态指标不读动态剖析文件。
4. **无 Span 语义防火墙（Early Cutoff）**：一切参与跨模块依赖失效判定的接口摘要哈希必须彻底剥离源码行列号 `Span` 与注释（位置信息独立存放于旁路 `SourceMap`），确保修改上游注释或局部实现不引发全仓缓存雪崩。
5. **诚实预言机门禁（Honest Cache Oracle）**：任何磁盘缓存与预编译快照上线时，必须在 `regress.ts` 中同步配备“增量缓存路径 vs 空白从零重算路径”逐字节等价检验门禁，对脏缓存零容忍。

---

## 2. “一核四镜”功能全景（One Semantic Core, Four Lenses）

编译器内建查询系统底层共享同一个增量语义会话核（`QuerySession`），对外通过 `jenny query` 提供 **4 个正交透视视角（Lenses）**，同时在内部反哺编译器诊断引擎（如 `E0339`/`E0347` 自动查表拼装精确 `import` 建议）：

```mermaid
flowchart LR
    Core["QuerySession<br/>编译器增量语义查询核"]
    Core --> L1["1. contract 视角<br/>符号归属 · 契约展开 · Crosswalk<br/>类型谓词预言机 · 去噪 AST 导出"]
    Core --> L2["2. structure 视角<br/>调用图与影响域 · 死 pub 猎手<br/>习语认知复杂度 · PDG 最小割"]
    Core --> L3["3. safety 视角 (安全审计)<br/>TCB 用户担保区 · @safe 与故障面<br/>能力反向因果链 · 跨界环雷达"]
    Core --> L4["4. perf 视角 (性能审计)<br/>守卫/边界消检成绩单与阻塞根因<br/>暗拷贝/扩容/Padding · 静动态降域处方"]
```

### 2.1 第一镜：`contract`（契约检索、推导真值与跨语言迁移视角）

面向日常编码 Agent、`std_factory` / `pkg_factory` 上下文打包器及 Rust/C++ 代码迁移工具：

1. **四源合一自省与门面穿透**：
   - 支持统一查询任意标准库/项目符号（`binary_search`、`HashMap`）、内建类型（`SlotBuf`、`BumpArena`）、诊断码（`E0207`）、属性（`@safe`）与核心语法词条；
   - 对采用“对外两级门面 + 对内子文件拆分”的模块（如 `std.slice`、`std.str`、`std.collections`），自动穿透 `pub import` 聚合展示完整公开契约，并按**渐进式切面披露（先全量单行签名 → 再 `requires`/`ensures` 与隐式摘要 → 最后文档说明/实现源码）**在给定行预算内输出。
2. **Rust / C / C++ / TS 双层肌肉记忆路标（Crosswalk）**：
   - **语法与存储域映射**：查询 `Box` / `unique_ptr` → `heap T`；`Arc` / `shared_ptr` / `Mutex` → `shared T` / `shared(mutex) T`；`Rc` → `gc T`；`&mut` / `'a` → 参数三态与零生命周期视图规则；`try` / `Result` / `Option` → `T ! E`、`?`/`catch`、`T?`；
   - **标准库惯用法映射**：查询 `HashMap::get_mut` → 引导 `HashMap.modify(k, fn(mut v) { ... })`；查询 `std::lower_bound` → `std.slice.lower_bound`；查询 `usize` / `size_t` → 说明全库尺寸与下标统一 `isize` 规则。
3. **双词表意图搜索与类型形状反查**：
   - `--search "<keywords>"`：采用 `names`（保留 `get`/`set` 等短名精确匹配符号名）与 `relevance`（过滤停用词匹配契约与说明）双词表分离打分，杜绝子串噪音；
   - `--sig "<InTypes -> OutType>"`：按输入输出类型形状（如 `"[]u8 -> String"`）反向检索候选函数（命中 `String.from_utf8`、`hex.encode` 等）。
4. **字面不可见的“编译器推导真值”透视**：
   - **函数隐式摘要披露**：展示每个函数由编译器推导出的真实 **`EffectSummary`**（含泛型参数化 `boundCalls`/`setCalls`）与 **`FlowImpl` 视图溯源边集**（用直观语言标明返回的视图会冻结哪几个入参）；
   - **任意类型谓词预言机（`--type "<TypeExpr>"`）**：实时调用 [`predicates.ts`](../../../compiler/src/sema/predicates.ts) 与 Trait 满足性检查器，输出目标类型的所有权分类（`TrivialCopy`/`SharedValue`/`UniqueMove`）、10 项内建自动标记布尔值及已合成的协议 Trait，并在某项谓词为 `false` 时**输出精确的不满足字段路径链**（如指出某结构体因哪个嵌套字段含 `String` 而不满足 `ArenaStorable`）。
5. **多粒度蓝图与去噪 AST 导出**：
   - 导出脱敏/展开约束别名后的紧凑 `.jni` 声明切片（供上下文打包器零正则直用）；
   - 导出剥离 `Span` 行列号噪音的纯净 `Surface AST` 或挂载静态类型 `ty` 与泛型实例化字典 `inst` 的 `Typed Core AST` JSON（供代码转译与静态工具消费）；
   - 预留运行期 `jrt` 故障值快照反编译为合法 Jenny 构造表达式（供一键生成 `#jenny_test` 回归用例）。

---

### 2.2 第二镜：`structure`（代码属性图、内聚与防腐化重构视角）

面向切片独立验收、架构防腐化守卫与大函数重构：

1. **跨模块调用图、修改影响域与死公有符号猎手**：
   - 查询任意函数/类型的 `callers`、`callees`（穿透 Trait `impl` 实体）及反向模块影响闭包；
   - 全包可达性审计（对齐 `cargo hawk`）：识别 `dead_pub`（全包及门面出口均不可达的孤岛声明）与 `unnecessary_pub`（标为 `pub` 但仅在包内或模块内消费、应收紧为 `pkg` 或私有的符号）。
2. **贴合 Jenny 习语的 Surface AST 认知复杂度度量**：
   - 严格在去糖前的 [`surface_ast.ts`](../../../compiler/src/frontend/surface_ast.ts) 上计算，区分 `.jni` 声明区、`jenny_test` 测试区与 `.jn` 实现区代码行数；
   - 赋权导向地道 Jenny 写法：整座穷尽 `match` 固定只记 `+1 + nesting`（不按分支数惩罚），`?` 错误传播、`?.` 可选链、`??` 空合并与顶层 `guard ... else { return ... }` 卫语句记 **`+0` 免费**，唯独深层嵌套 `if`/`while`/`for` 按 `+1 + nesting` 递增重罚，默认输出 Top 10 异常复杂函数。
3. **结构体内聚度（`LCOM4`）、隐式状态挖掘与 PDG 最小割拆函数建议**：
   - 构建结构体“方法 ↔ 读写字段”二部连通图（`LCOM4`）及平铺 `bool` / `T?` 字段守卫投影，识别应拆分的混杂结构体或应坍缩为闭合 `enum` 的隐式状态组合；
   - 对高复杂度函数构建局部控制/数据依赖图（PDG），求解**跨切口活跃变量最少且不切断 `mut` 借用存活区间**的最小割代码块（Min-Cut Slice），给出数学最优的提取子函数边界。

---

### 2.3 第三镜：`safety`（安全边界、故障面与最小权限审计视角）

面向核心库准入审查、第三方依赖安全评估与高可靠“零崩溃”模块打磨：

1. **用户担保区（TCB / Trust Boundary）全景清单（兑现 `core/00` §2.3 & `core/03` §3.6）**：
   - 扫描并汇总指定模块、包或完整依赖树中的所有 L0 信任移交点：
     - `uncheck(seq...) { ... }` 免检围栏位点及静态证明覆盖范围；
     - `mask [Unsafe]` / `mask [Lock]` 副作用阻断位点；
     - `Tapestry.toml` `[ffi]` 外部库绑定、`import c` 调用与 `raw T` 外源指针读写位点；
     - 调用无 `.jn` 实现外部目标时回退采用的 `FlowContract` 视图契约假设位点；
   - 支持输出结构化担保账本，用于对比两次提交间是否新增未经审批的 TCB 位点。
2. **`@safe("理由")` 承诺账本与运行期可触发故障面（Fault Surface）穿透查询**：
   - 沿调用图汇总某公开入口函数内部所有可能触发运行期可恢复级故障（Fault）的位点：
     - `@safe("理由")` 放行的 `arena` 胖指针直访（可能触发 `ARENA_STALE_ACCESS` / `RUNTIME_BORROW_VIOLATION`）与逃逸 `borrow` guard（原样附带作者书写的 `"理由"` 申明文本，兑现 `next/05` §5.2 `A-10`）；
     - 未经静态证明消去的切片/容器单点下标 `s[i]`（`INDEX_OUT_OF_BOUNDS`）、整数除余 `/`/`%`（除零/溢出）、`new stack [n]T` 动态尺寸（`BAD_LENGTH`）及显式 `panic`；
   - 帮助高可靠基础设施模块精准识别并清零潜在崩溃点（改用受检返回或补齐前置契约证明）。
3. **供应链能力权限反向因果链与最小权限收缩**：
   - **反向因果链（Why-Effect）**：查询“某包或某函数为何推导出 `Net` / `FileSystem` / `Process` 能力？”，输出从根入口到触发源头的最短调用路径；
   - **过度授权检测（Least-Privilege Check）**：对比 `Tapestry.toml` 中 `[package] allow_effects` 及 `[dependencies].*.allow_effects` 与实际推导闭包，标出未使用的冗余权限授予。
4. **跨界强环与延迟回收滞留风险雷达**：
   - 汇总 [`gc_cycle_graph.ts`](../../../compiler/src/verify/gc/gc_cycle_graph.ts) 识别的潜在强引用环（含 `gc ↔ handle(own)` 跨界环），以及长生命周期结构或跨 `.await` 路径持有 `borrow` guard 导致主柄/`BumpArena` 延迟释放（`Deferred`）的风险位点。

---

### 2.4 第四镜：`perf`（消检白盒、隐式成本与静动态收敛审计视角）

面向 Jenny“零成本作为实现期优化目标”的白盒验证、存储域降级与 C99 原生后端优化：

1. **隐式守卫与边界检查的“消检成绩单”（Elision `SiteReport`，正式闭环 `AX-L-7`）**：
   - 对接 [`arena_elide.ts`](../../../compiler/src/backend/js/arena_elide.ts)、[`bounds_prover.ts`](../../../compiler/src/verify/bounds_prover.ts) 及后续 `S2.6` 共用降级层，逐位点输出所有隐式运行期检查的决策结果：
     - 覆盖类别：序列下标边界检查、`arena` 域代际校验（`elideDomainCheck`）、`arena` 读者计数与借用登记（`elideBorrowEntry` / `KR`）、`gc` 隐式守卫（`KA`/`KB`）、句柄校验；
     - 对每个 `elided = false` 的位点，输出**机器可读枚举码 + 人话阻塞原因**（例如：`BlockedByPotentialKillCall(line 25, fn "log_visit")`、`UnprovenUpperBound("i < s.len() 缺前置条件 n <= s.len()")`、`BlockedByAliasingSliceWrite`），使优化器彻底告别黑盒。
2. **四大隐式性能成本显影**：
   - **大尺寸平凡值暗拷贝**：标出超过阈值（如 `> 64B`）的 `TrivialCopy` 结构体或定长数组 `[N]T` 在传参、赋值或循环迭代中的按值拷贝位点；
   - **引用计数（RC）抖动**：标出循环体内对 `String`、`gc T`、`shared T` 的高频 `.clone()` / 隐式 `retain`+`release` 对；
   - **循环内盲目重分配**：标出循环内调用 `Vec.push`（且外层 `Vec.new()` 未调 `with_capacity` 而循环上界静态可见）或 `s = s + piece` 字符串重复分配拼接；
   - **多态间接分发开销**：标出栈/堆/GC `dyn Trait` 虚表调用与未单态化的泛型字典调用位点。
3. **结构体物理内存布局与 Padding 空洞审计**：
   - 输出类型的 32/64 位 `sizeof`、`alignof`、各字段偏移量、对齐填充空洞字节数（Padding Bytes）及不改变语义的最优字段重排建议，优化 C99 后端缓存行利用率。
4. **静动态联合热点排序与五存储域阶梯降级顾问（联动 `JrtProfiler`）**：
   - 将上述静态未消检位点、分配点与 [`JrtProfiler`](../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) 采集的真实执行计步、守卫命中频次、扩容搬移次数、对象实际存活期做关联，按 `实际损耗权重` 倒序仅输出 **Top N 真瓶颈**（过滤冷路径噪音）；
   - 自动给出 **参数三态收紧建议**（零写入 `mut T` → 只读 `T`；只读遍历未移交 `own String`/`own Vec<T>` → `str`/`[]T`）与 **存储域阶梯降级建议**（无环单主 `gc T` → `heap T`；同生共死且满足 `ArenaStorable` 的对象群 → `BumpArena`；有界短命缓冲 → `new stack`）。

---

## 3. 面向超大规模代码库的四级延迟计算金字塔（Lazy Computation Tiers）

Jenny 具备两项令增量索引复杂度大幅下降的先天性质：
1. **模块图强制无环（`E0502` 严格 DAG）**：不存在跨模块循环依赖，缓存构建与失效严格沿拓扑序单向流动；
2. **`.jni` 契约与 `.jn` 实现物理分离**：跨模块类型检查、名字解析与视图/效果传播仅依赖上游模块的公开契约与 `.jnsum` 摘要，**完全无需读取上游模块的 `.jn` 函数体**。

据此，查询引擎将计算代价严格切分为 **Tier 0 ～ Tier 3** 四个按需唤醒层级：

| 层级 | 名称与产物载体 | 核心数据结构内容 | 唤醒触发条件 | 大仓库扩展复杂度（设全仓 $N$ 模块） |
| :---: | :--- | :--- | :--- | :--- |
| **Tier 0** | **全局轻量符号倒排索引**<br>（`symbol_index`） | 模块路径与文件 `mtime/size` 表；公开/包内符号分词倒排表（`names` + `relevance`）；单行签名 `shape`；类型形状指纹；`pub import` 门面映射；四大注册表与 `Crosswalk` 静态表 | 符号查模块、`--search`、`--sig`、诊断码/属性/Crosswalk 查询、编译器 `E0339`/`E0347` 自动导包建议 | **$O(1)$ 查表**（冷启动仅 `stat` 变动文件头，**0 AST 构建**，几毫秒内返回） |
| **Tier 1** | **模块级无 Span 语义摘要分片**<br>（扩展版 `<mod>.jnsum`） | 无 `Span` 声明结构（类型字段、展开后泛型约束、霍尔契约）+ 独立 `SourceMap`；类型 10 项谓词表；每函数 `FlowImpl` 与 `EffectSummary`；模块级担保位点计数与导出/引用符号集 | `contract` 完整签名与隐式效果/冻结查询、类型谓词预言机、全库供应链权限因果链、全库 TCB 概览、全库死 `pub` 扫描 | **$O(K)$**（仅反序列化命中的 $K$ 个模块摘要分片，**0 `.jn` 函数体解析**） |
| **Tier 2** | **目标模块按需深层物化**<br>（内存即时 Pass） | 仅针对**目标模块 `M`** 构建的 `Surface AST`、`Typed Core AST`（含 `ty`/`inst`）、`borrow_cfg`、PDG、认知复杂度、结构体布局与逐位点消检 `SiteReport` | 导出目标函数/模块 AST、单模块 `structure`（认知复杂度/最小割/`LCOM4`）、单模块详细 `safety` 故障面与 `perf` 消检成绩单 | **$O(\|M\| + \text{deg}^-(M))$**（只编译目标模块 `M.jn` 1 个文件，上游依赖全部直读 Tier 1 `.jnsum`！**与全仓总规模 $N$ 彻底脱钩**） |
| **Tier 3** | **动态剖析轨迹惰性关联**<br>（Profile Join） | 从 `.jenny-cache/profiles/` 按 `(pkgModKey, fnName, siteId)` 读取的边执行计数、扩容搬移计数、守卫冲突/命中数与存活期统计 | 显式请求静动态联合热点排序（`perf --hotspots`）或基于运行态存活期的存储域降级建议 | **$O(\|M_{\text{sites}}\|)$**（仅读取目标模块关联的计数桶做内存 Hash Join，日常静态查询 0 I/O） |

---

## 4. 模块级分片缓存、无 Span 防火墙与会话管理

### 4.1 磁盘缓存目录布局（`.jenny-cache/`）

缓存目录默认位于工作区根 `.jenny-cache/`（列入 `.gitignore`，允许随时整目录删除并在毫秒～秒级增量重建，绝不作为真值源）：

```text
.jenny-cache/
├── v1/
│   ├── std_base.snapshot          # 工具链内置 builtin + 官方未修改 library/std 预编译冻结基底
│   ├── symbol_index.bin           # Tier 0 全局轻量倒排索引与模块文件 stat 指纹表
│   ├── summaries/                 # Tier 1 按模块身份键哈希分片的语义摘要 (<shard>/<mod_key_hash>.jnsum)
│   │   ├── 3a/
│   │   │   ├── <hash>.jnsum       # 纯语义无 Span 摘要（含 interface_semantic_hash）
│   │   │   └── <hash>.sourcemap   # 独立行号/偏移映射表（供渲染精确文件坐标）
│   └── profiles/                  # Tier 3 最近一次 jenny run / std_test 产出的 JrtProfiler 分片计数
```

> **并发写安全**：多 Agent Worktree 或并行子进程更新缓存分片时，一律采用 `写入进程私有临时文件 (.tmp.<pid>) → 原子 rename` 协议，杜绝半写损坏。

### 4.2 两级 Merkle 缓存键与 Salsa 式“无 Span 早期截断（Early Cutoff）”

为彻底避开“在基础模块顶部加一行注释导致下游 1,000 个模块缓存集体失效”的经典陷阱（参考 BAML `ARCHITECTURE.md` 无 Span 铁律），每个模块 `M` 的缓存校验拆为两级：

```mermaid
flowchart LR
    Edit["修改上游模块 A.jn<br/>(加注释或局部重构)"] --> L1{"L1 字节快筛键比对<br/>sha256(A.jni, A.jn) + 环境键"}
    L1 -- "完全未变" --> Hit["直接复用 A.jnsum<br/>(0 解析开销)"]
    L1 -- "文件字节已变" --> RebuildA["仅重算模块 A 自身<br/>更新 A.sourcemap 行号"]
    RebuildA --> L2{"L2 无 Span 接口语义哈希比对<br/>hash(无Span公开声明, FlowImpl, EffectSummary, DropEff)"}
    L2 -- "语义哈希未变!<br/>(Early Cutoff 生效)" --> Stop["✅ 立即截断失效传播！<br/>下游 1,000 个依赖 A 的模块缓存 100% 保持有效"]
    L2 -- "语义哈希改变<br/>(若 FlowImpl 扩大则报 W0202)" --> Prop["仅沿 DAG 向下标记直接依赖 A 的子集待复核"]
```

1. **L1 字节快筛键（`fast_content_key`）**：
   - 组成：`hash(COMPILER_ABI_VER, effective_gc_policy, build_profile, allow_vnext, pkg_allow_effects_hash, sha256(M.jni), sha256(M.jn), [dep.interface_semantic_hash for dep in direct_deps(M)])`；
   - 若命中磁盘已有分片的 `fast_content_key`，连词法分析器都不启动，直接反序列化返回。
2. **L2 无 Span 接口语义哈希（`interface_semantic_hash`）**：
   - 当 `M.jni` 或 `M.jn` 字节改变导致 L1 未命中时，重跑单模块 `M` 的摘要提取，并在剥离所有 `SourceSpan`、注释与私有局部变量名后计算规范化 `interface_semantic_hash`（覆盖公开/包内类型布局与约束、函数签名、`FlowImpl` 边集、`EffectSummary`、`DropEff` 及被依赖 Trait 包的 `allow_effects` 指纹，严格对齐 [`surface/02`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md) §4.4）；
   - **提前截断（Early Cutoff）**：只要新算出的 `interface_semantic_hash` 与旧分片相等，下游模块的 L1 键中引用的 `[dep.interface_semantic_hash]` 就不变，下游缓存 **0 重算**；
   - **顺带闭环台账 `D130`（`W0202` 增量告警）**：重算 `M` 时若检测到同一 `(gc_policy, build_profile)` 下某函数的 `FlowImpl` 边集较旧分片严格扩大，当场触发 [`W0202_FLOW_IMPL_WIDENED`](../specs/reference/04_errors_and_effects.md) 提示可能影响下游视图判定。

### 4.3 `builtin + std` 固化基底与无全局状态 `QuerySession`

1. **零冷启动基底快照**：`library/builtin/` 与未发生本地修改的官方 `library/std/` 在构建期或首次运行期生成只读 `std_base.snapshot`；普通用户包执行 `jenny query` 或 `jenny check` 时直接挂载基底，标准库解析耗时恒为 0；当处于 `std` 自身开发模式（如某 `std` 子模块 `sha256` 偏离基底）时，仅对该模块及受其影响的 `std` 局部下游覆盖重算。
2. **严守 `E37` 无模块级可变状态纪律**：所有索引、摘要缓存与按需 AST 均封装在显式实例 `class QuerySession` 内，不在模块顶层声明可变缓存表；同一 `QuerySession` 既支持 CLI 单次瞬时调用，也可在未来的 `jenny lsp` 语言服务器或编排器长驻会话中常驻内存。

---

## 5. 可靠性防线：常驻“缓存诚实预言机”与覆盖守卫

增量缓存与索引一旦失真，比慢更致命。必须在架构落地的第一天同步建立两把自动化铁锁：

1. **缓存诚实预言机（Honest Cache Oracle，集成进 `compiler/tools/regress.ts`）**：
   - 构造覆盖核心失效边界的多步合成编辑序列：
     - 序列 ①：修改上游 `.jn` 注释与行号（验证 `SourceMap` 刷新且 Early Cutoff 生效）；
     - 序列 ②：修改上游 `.jn` 实现使 `FlowImpl` 扩大/缩小、或新增 `IO` 调用改变 `EffectSummary`（验证下游 `E0207` / `E0204` 精准联动重判与 `W0202` 触发）；
     - 序列 ③：修改 `Tapestry.toml` 的 `allow_effects`、`gc_policy` 或 `pub import` 门面导出列表；
     - 序列 ④：删除或重命名子模块文件；
   - 在每一步编辑后，分别对 **热缓存 `QuerySession`** 与 **全新无缓存全量编译 `ColdSession`** 执行 `check` 与四镜 `query`，强制断言两者的诊断列表、`.jnsum` 摘要与 JSON 查询输出 **100% 逐字节恒等**；同时提供环境变量 `JENNY_CACHE_VERIFY=1` 供开发期随时开启旁路双跑自检。
2. **四大注册表与公开符号 100% 可查守卫**：
   - 单测自动遍历 `diagnostics/registry.gen.ts`、`attributes/registry.gen.ts`、`sema/builtins.gen.ts`、`library/std/` 全部导出项及 `Crosswalk` 表，断言每一项通过 `jenny query` 均可精确命中且无悬空引用。

---

## 6. 基于“四镜协同 + $P_0$ 等价锚点”的 Agent 多轮性能棘轮收敛闭环

“一核四镜”不仅服务于单次静态查询，更核心的使命是为 Coding Agent（如 `std_factory`、`pkg_factory` 与日常性能调优工作流）提供一套**可度量、保等价、防过拟合的多轮迭代性能收敛底座**，将 Jenny“保低心智负担与静态安全，把零成本作为实现期优化目标”的设计哲学转化为自动化工程闭环（方法论原型参见 [`tacit_equivalence_proofs_and_iterative_optimization_survey.md`](../../research/tacit_equivalence_proofs_and_iterative_optimization_survey.md)）。

### 6.1 核心范式：以首版直白实现 $P_0$ 为“免手写规约的可执行真值锚点”

要求 AI Agent 在首次编写代码时一步到位兼顾复杂业务边界、最优存储域、预分配与免检证明，极易诱发借用报错或逻辑幻觉；反之，若在缺乏强语义锚点的情况下让 Agent 多轮盲目改写求快，又极易在边角输入上静默破坏原有语义，而人工补写全量形式化功能规约（Functional Specification）的成本过高。

依托 Jenny **`.jni` 蓝图契约与 `.jn` 实现物理分离**以及**无隐式任意指针别名**的先天性质，多轮收敛严格拆解为“先锚定语义、再棘轮求快”两阶段：

```mermaid
flowchart LR
    P0["Round 0：锚定 P0\n最低心智负担直白实现\n过 .jni 契约与验收后冻结为真值锚点"] --> Lens["四镜只读联合诊断\n• perf：热点/未消检 SiteReport/扩容/RC\n• contract：类型谓词不满足路径链\n• structure：认知复杂度基线\n• safety：TCB 担保区基线"]
    Lens --> Agent["Agent 定向生成候选 Pk\n(每轮聚焦单一收敛层级)"]
    Agent --> Gate{"三道棘轮准入门\n1. .jnsum 接口摘要未劣化 (零 W0202)\n2. P0 ↔ Pk 分层等价校验全绿\n3. 留出集显著净提速且未超复杂度/TCB 预算"}
    Gate -- "✅ 全部通过" --> Promote["晋升 Pk 为新基线\n进入下一轮或达标停机"]
    Gate -- "❌ 任一未过" --> Rollback["自动丢弃 Pk 回退至 Pk-1\n记录阻塞原因供换向或停机"]
    Promote --> Lens
```

1. **Round 0（求对不求快，冻结 $P_0$）**：Agent 优先采用最直观、低心智负担的 Jenny 写法完成初版 `.jn`（如常规 `Vec<T>` / `String` / `gc T`、受检下标 `s[i]` 与平铺清晰的控制流）。此时代码简短、认知复杂度极低，易于人类或独立验收线确认业务正确性；验收通过后，编排层将 $P_0$ 源码、Tier 1 无 Span `interface_semantic_hash` 以及 `JrtProfiler` 基准画像 $M_0$ 冻结为**可执行语义真值锚点（Reference Oracle）**。
2. **Round $1 \dots K$（锁死公开契约与 $P_0$，单调棘轮推进）**：锁死 `.jni` 文件不变，Agent 仅在 `.jn` 模块内部跨私有函数自由重构、内联、降域或特化（天然突破二进制补丁方案“单函数黑盒、禁止跨函数内联”的瓶颈），每轮候选 $P_k$ 必须相对 $P_0$ 证明或验证观察等价，且在性能指标上取得可复现的净收益方可晋升。

### 6.2 四轮结构化收敛阶梯与四镜分工矩阵

为避免 Agent 无序试错，收敛循环按“先算法与分配、再存储域降级、后热路径双轨特化与底层消检”的固定阶梯消费四镜输出：

| 收敛轮次 | 消费的 `jenny query` 透视信号 | Agent 定向优化动作 | 准入红线（`structure` / `safety` / `.jnsum`） |
| :--- | :--- | :--- | :--- |
| **R1 算法降阶与容量预留** | • `perf`：多尺度计步复杂度斜率、循环内盲目 `Vec.push` 扩容与字符串重复拼接报告<br>• `contract`：`--search` / `--sig` 标准库高效原语检索 | 消除内层线性扫描或重复拷贝以压降渐近复杂度；对循环上界静态可见的容器补齐 `with_capacity` | `.jnsum` 语义哈希不劣化；`structure` 认知复杂度不上升；`safety` **新增 TCB 位点 = 0** |
| **R2 参数三态收紧与存储域降级** | • `perf`：大值暗拷贝、RC `retain`/`release` 抖动、`KA`/`KB`/`KR` 守卫计数与对象实际存活期建议<br>• `contract`：`--type` 谓词预言机（定位阻碍 `ArenaStorable` / `NonView` 的精确嵌套字段链） | 将零写入 `mut` / 零移交 `own` 形参收紧为只读借用或 `[]T`/`str` 视图；将批处理同寿无环 `gc T` 降为 `BumpArena`（`arena T`）或单主 `heap T`，将有界短命缓冲降为 `new stack [n]T` | `FlowImpl` 与 `EffectSummary` 仅许单调收紧（严禁触发 `W0202`）；**新增 TCB 位点 = 0**；确定性活块与句柄审计零泄漏 |
| **R3 热路径特化 + Fallback 回退 $P_0$**<br>*(仅限高占比热点)* | • `perf --hotspots`：结合 Tier 3 动态剖析锁定占主导耗时的热点函数与常见输入分布特征<br>• `structure`：PDG 最小割与热冷分支占比 | 借鉴 Tacit“快路径 + 旁路轻量守卫 + 原地回退”模式：用廉价 `guard` 切出主流热分布（如纯 ASCII、小尺寸栈缓冲、对齐块）走紧凑快路径，罕见边界或中途慢事件**直接回退调用模块内保留的私有慢路径 $P_0$** | 热冷拆分后单函数认知复杂度不超过模块封顶预算；快慢双轨汇合与回退边界 100% 覆盖差分对拍 |
| **R4 归纳不变式消检与原生布局打磨**<br>*(极热底座算子)* | • `perf`：逐位点未消检 `SiteReport` 阻塞枚举码（如缺支配上界 `guard`）与结构体 32/64 位 Padding 空洞报告<br>• `safety`：TCB 担保账本差分（`--deny-new-tcb`） | 补齐支配 `guard` 与单调步进条件以合法解锁热循环 `uncheck(seq...)` 免检围栏；按布局建议无损重排私有字段消除缓存行空洞；在 `M0.2.3` C99 原生后端（Clang/GCC `-O3`）核验硬件级微架构加速 | 每处 `uncheck` 必过编译器 `BoundsProver`（`E0711` 硬拦截）；新增 TCB / `@safe("理由")` 必须显式记入 `safety` 审计账本并受配额管控 |

### 6.3 三级递进等价性验证阶梯（Equivalence Verification Ladder）

遵循不跨阶段过度工程化的原则，`$P_0 \leftrightarrow P_k$` 的语义等价守护按模块关键度分三级渐进实施：

1. **Tier Eq-1（全模块自动化标配）：`$P_0 \leftrightarrow P_k$` 双版本差分对拍与边界模糊**：
   - 编排工作流在 `.jenny-cache/` 会话暂存区（或模块测试区私有参考函数）保留 $P_0$ 实现，针对 `.jni` 公开入口自动合成边界值与随机输入语料，同时驱动 $P_0$ 与 $P_k$ 执行；
   - 强制校验两者的返回值、可变入参（`mut` / `mut []T`）终态、错误通道返回码、双后端黄金事件流以及 `RT-01` 确定性零泄漏计数 **100% 逐比特一致**。
2. **Tier Eq-2（热循环消检与接口契约标配）：编译器内置证明核与摘要防火墙硬门禁**：
   - 当 Agent 在 R3/R4 引入 [`uncheck` 免检围栏](../specs/reference/04_errors_and_effects.md#53-uncheck-免检围栏mask-unsafe-与朴素-boundsprover)时，编译器内置的 [`bounds_prover.ts`](../../../compiler/src/verify/bounds_prover.ts) 直接充当领域专用 **Kernel Checker**——任何未能静态证毕的下标访问直接报 `E0711` 编译失败，绝不回退为静默运行期检查或未定义越界；
   - 同时由 Tier 1 `.jnsum` 差分器自动核验模块对外 `interface_semantic_hash`，确保内部激进改写未向调用方泄漏任何额外副作用标签或意外视图冻结边。
3. **Tier Eq-3（`library/std` 核心底座算子远期高保障层）：Lean 4 模拟与中间跳板等价证明**：
   - 协同 [`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md)，对哈希、UTF-8 编解码、排序与数值核等无外部 I/O 的极热纯算子，利用第一镜 `contract --ast` 导出的去 Span `Typed Core AST`（或共用降级层 `backend/lower/` 表示），复刻 Tacit 的**“固定顶层等价命题 + Agent 填循环不变量或前后置中间跳板 + Lean 4 内核从零校验”**机制；
   - 由于中间前后置描述仅作为证明内部跳板而不进入顶层待证命题，即便 Agent 拟定了错误或过弱的中间规约，也只会卡住证明闭合，从根源上杜绝伪证放行。

### 6.4 棘轮准入协议与防过拟合护栏

1. **开发剖析集与留出验收集物理隔离（Held-out Split）**：
   写入 `.jenny-cache/profiles/` 供 `jenny query --lens perf` 生成热点处方的剖析输入集，必须与编排器最终裁定 $P_k$ 是否准入的留出基准集（Held-out Benchmarks，对齐验收线留出探针纪律）严格分离，防止 Agent 针对剖析样本中的特定字面量或长度做退化特判。
2. **双尺度显著性棘轮（Dual-Metric Ratchet）**：
   - **抽象机确定性净收益**：在 `jrt` 参考执行上，`JrtProfiler` 核心成本向量（总计步、堆分配字节、动态守卫触发次数）必须较 $P_{k-1}$ 严格单调下降且无反常膨胀项；
   - **原生机器码统计显著性**：进入 C99 原生后端硬件计时阶段时，采用与对照组交替多轮采样协议，要求实测加速收益超过原版自对比运行波动幅度（spread）的显著性倍数（如目标阈值 $2\times$ spread，待 Phase C 实测标定）方可落盘晋升，否则一律丢弃回滚至 $P_{k-1}$。

---

## 7. 编译器源码落位与三阶段渐进实施路线

### 7.1 源码目录落位与依赖方向（遵守 `E43` 分层守卫）

在 `compiler/src/` 下新增两个职责正交的子目录，保持现有检查器核心零膨胀：

- `compiler/src/cache/`：负责 `.jenny-cache/` 分片读写、两级 Merkle 键计算、无 Span 规范化哈希、`.jnsum` 序列化/反序列化与 `std_base.snapshot` 管理（同时供 `sema/check.ts` 增量多模块检查与 `query/` 共用）；
- `compiler/src/query/`：负责 `QuerySession` 路由、Tier 0 双词表倒排索引与 `Crosswalk`、`contract` / `structure` / `safety` / `perf` 四个透视镜的数据组装及紧凑文本/JSON 双格式渲染器。
  - **依赖方向**：`query/` 单向只读依赖 `frontend/`、`core/`、`sema/`、`verify/`、`backend/`（消检判定器如 `arena_elide`）与 `cache/`；底层语义模块绝不反向依赖 `query/`（仅诊断建议层通过轻量回调接口可选查询 Tier 0 导包提示）。

### 7.2 三阶段渐进实施拆分（与主线及 `std` 任务线无感衔接）

遵循 [`演进路线与最小验证集.md`](../演进路线与最小验证集.md) 不跨阶段过度工程化的原则，分三步平滑演进：

| 阶段 | 核心交付范围 | 解决的当务之急与联动闭环 |
| :--- | :--- | :--- |
| **Phase A**<br>（轻索引 + 第 1 镜 `contract`） | • Tier 0 倒排索引 + `std` 预生成基底<br>• `contract` 视角：符号反查模块、门面穿透 `.jni` 披露、`--search` / `--sig`、Rust/C++ 双层 `Crosswalk`、类型 10 项谓词预言机、去 Span AST JSON 导出<br>• 注册表 100% 覆盖守卫 + `E0339`/`E0347` 自动导包提示 | 直接支撑 `library/std/` 建设、二期 `pkg_factory` 智能体自主设计 `.jni` 以及 Rust/C++ 代码向 Jenny 平滑迁移（对应 [`P-36`](../archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) §5） |
| **Phase B**<br>（`.jnsum` 增量缓存 + 诚实预言机） | • 落盘 Tier 1 `.jnsum` 无 Span 摘要分片与旁路 `SourceMap`<br>• 打通 `sema/check.ts` 与 `QuerySession` 基于 `.jnsum` 的跨模块 Early Cutoff 增量跳过<br>• 上线 `regress.ts` 缓存诚实预言机门禁 | 将大型多模块工程的 `jenny check` 与跨模块查询耗时降至单模块毫秒级，同时正式闭环编译器台账 [`D130`](../../ledger/compiler.md#d130)（`W0202` CLI 增量差分） |
| **Phase C**<br>（第 2/3/4 镜：`structure` + `safety` + `perf` 与多轮收敛闭环） | • Tier 2 单模块按需挂载：习语认知复杂度、死 `pub` 猎手、`LCOM4` 与 PDG 最小割拆函数建议<br>• `safety` 审计：TCB 担保区台账、`@safe` 承诺与运行期故障面、能力反向因果链<br>• `perf` 审计：守卫/边界消检 `SiteReport`、暗拷贝/扩容/Padding 显影、联动 Tier 3 `JrtProfiler` 热点排序与存储域降级顾问<br>• §6 收敛支撑：四镜基线差分 JSON 输出（复杂度/TCB/成本向量增量比对），对接外层编排器驱动 `$P_0 \leftrightarrow P_k$` 多轮等价棘轮迭代 | 正式闭环规范历史挂账 [`AX-L-7`](../specs/tests/32_axiom_round1_consolidation.md) 与 `core/00` §2.3 审计报告，建成静动态协同且保语义等价的“多轮代码性能收敛引擎”（衔接共用降级层、`JrtProfiler` 与 `M0.2.3` C99 原生后端） |

---

## 8. 待评审与待论证决策清单（`Q1`～`Q8`）

进入正式拆单实施前，需对以下 8 项工程边界进行评审论证与拍板：

| 编号 | 待论证议题 | 备选方案与推荐建议 |
| :-: | :--- | :--- |
| **`Q1`** | **CLI 入口命令组织形态** | (a) **单一主命令 + 视角切换（推荐）**：统一为 `jenny query [<target>] [--lens contract\|structure\|safety\|perf] [--search ...] [--ast] [--json]`，心智入口唯一，Agent 只需记住 `jenny query`；<br>(b) 拆分为多个顶层子命令（`jenny query`、`jenny audit-safety`、`jenny audit-perf`、`jenny codequality`）。 |
| **`Q2`** | **`.jnsum` 落盘位置：仅放本地 `.jenny-cache/` 还是随包发布？** | [`surface/02`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md) §4.4 原文提到源码包发布可携带预编译 `.jnsum`（入库时重推验真）。**推荐**：日常开发与本地构建一律写入未追踪目录 `.jenny-cache/`（零工作区污染）；仅未来 `Tapestry` 包打包归档时按需打入产物包。 |
| **`Q3`** | **Rust / C / C++ `Crosswalk` 词表的维护真值源** | **推荐**：在 `compiler/src/query/crosswalk.json`（或 `.jni` 结构化表）集中维护，要求每条映射指向的目标模块/函数/关键字必须经单测向编译器真实符号表校验存在性，防止 `std` 演进后路标悬空。 |
| **`Q4`** | **安全审计（`safety`）是否支持声明式准入门禁模式？** | 除交互式查询外，是否支持 `--deny-new-tcb <baseline.json>` 或 `--require-panic-free`（供核心安全库或第三方包 CI 机械拦截新增 `uncheck`/`mask`/`[ffi]` 或未消检运行期故障点）？**推荐在 Phase C 支持**。 |
| **`Q5`** | **消检报告 `SiteReport` 的跨后端统一 Schema** | 目前 `arena_elide.ts` 位于 `backend/js/`，主线 `S2.6` 正在建设共用降级层 `backend/lower/`。**推荐**：将边界检查与各存储域守卫的 `SiteReport`（位点、守卫种类、`elided` 布尔值、未消检原因枚举码）统一定义在中立层 `core/` 或 `backend/lower/`，确保 `jrt` 与未来 C99 后端共享同一套消检审计口径。 |
| **`Q6`** | **AST JSON 导出的稳定契约粒度** | 外部迁移工具消费 `--ast` 时，内部 `CoreModuleFile` 随编译器重构可能微调字段。**推荐**：默认导出剥离内部缓存字段与 `Span` 的规范化 Schema（附 `schema_version`），可选 `--with-spans` 与 `--with-types`。 |
| **`Q7`** | **Agent 环境变量自动紧凑输出是否全局启用？** | 参考 BAML `OutputPreset::Auto`，当检测到常见 Coding Agent 环境变量时，是否让 `jenny query`（及 `jenny check`）默认采用省 Token 的无框线紧凑文本格式（仍允许 `--format human\|json` 显式覆盖）？**推荐采纳，先在 `jenny query` 试点验证**。 |
| **`Q8`** | **§6 多轮等价棘轮循环的控制权归属边界** | (a) **只读查询核 + 外层编排器驱动循环（推荐）**：严格遵守 §1.2 第 1 条“查询系统绝对只读”铁律，`jenny query` 仅输出四镜原子诊断及 `$P_{k-1} \leftrightarrow P_k$` 静态/画像指标对比 JSON；`$P_0$` 快照暂存、Agent 多轮文件改写、Held-out 差分对拍执行与未达标回滚统一由外层编排器（[`tools/orchestrator.ts`](../../../tools/orchestrator.ts) / `std_factory`）调度；<br>(b) 在编译器 CLI 内置有状态的 `jenny converge` 子命令直接改写工作区源码。 |
