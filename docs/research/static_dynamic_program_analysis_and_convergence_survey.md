# 静动态协同的程序逻辑拆解与多轮迭代收敛技术调研报告

> **调研日期**：2026-11-29
> **调研主题**：超越纯 AST 的程序逻辑分析（数据流图、状态机提取、不变式合成）、静态×动态闭环协同范式，以及面向 Jenny 工具链内置的“多轮迭代逻辑收敛”架构构想
> **关联内部基线**：[`MEMORY.md`](../../MEMORY.md) §3.3、[`bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts)、[`borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts)、[`effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)、[`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)
> **前序姊妹报告**：[`baml_agent_toolchain_and_compiler_engineering.md`](./baml_agent_toolchain_and_compiler_engineering.md)

---

## 1. 核心命题：从“单次静态守门”走向“多轮收敛式工具链”

传统编程语言工具链的职责通常止步于**二值守门员**——解析源码、检查类型与安全规则，输出通过或报错。至于“这段逻辑是否存在更简练的状态建模？”“函数职责是否耦合过重？”“容器分配与存储域是否大材小用？”“哪些运行期检查其实已被循环不变式隐含覆盖？”，往往只能依赖高水平工程师凭经验人工审视，或由 Coding Agent 在缺乏全局数据流与运行态证据的情况下凭语感盲改。

在 AI 原生编码时代，若编译器与运行时工具链将**静态图分析（过近似、全路径完备）**与**动态轨迹分析（欠近似、运行态真实分布）**深度融合为内置原语，就能把代码重构与性能优化转化为一个**可度量、保健全性、单调逼近帕累托最优的多轮迭代收敛过程（Iterative Logic Convergence）**：

$$P_0 \xrightarrow{\text{Static X-Ray} \oplus \text{Dynamic Trace}} \text{Prescriptions}_0 \xrightarrow{\text{Transform \& Verify}} P_1 \longrightarrow \cdots \longrightarrow P^*$$

本文系统梳理学术界与工业界在程序逻辑拆解（数据流、状态机、不变式）及静动态协同领域的成熟经验，并结合 Spinning Jenny 独特的语言底座（`.jni` 契约分离、参数三态、五存储域、确定性 `jrt` 运行时），提出一套可分阶段落地的内置收敛框架。

---

## 2. 业界静态程序逻辑拆解的四大支柱：从 AST 升维到多图融合

业界公认的第一原则是：**纯语法树（AST）只能度量代码的“书写嵌套形态”（如行数、认知复杂度），无法刻画“运行逻辑”。** 要看清真实逻辑，必须以 AST 节点为锚点，在统一底座上叠加控制流、值流与依赖边——即 **CPG（Code Property Graph，代码属性图，Yamaguchi et al., IEEE S&P 2014）** 范式。

### 2.1 控制流 + SSA 数据流图（CFG + SSA / Value-Flow）

1. **核心机制**：
   - 在基本块控制流图（CFG）上构建支配树（Dominator Tree），在支配边界插入 $\phi$ 函数形成 **SSA（Static Single Assignment）**，使每一次变量读取都精确指向唯一定义点（显式 `Def-Use` 与 `Use-Def` 链）。
   - 跨过程层面，结合指针/别名分析构建**稀疏值流图（Sparse Value-Flow Graph，如 Sui & Xue 的 SVF 框架）**，让数据流边直接跳过无关语句连接内存对象的生产点与消费点；在现代编译器 IR 中，**Sea of Nodes**（V8 TurboFan / Graal）与 **RVSDG（Regionalized Value-State Dependence Graph）** 更进一步把控制流收拢为区域节点，使无副作用纯计算的调度自由度完全由数据依赖决定。
2. **工业成熟形态——声明式图查询（GitHub CodeQL / Semgrep Pro）**：
   - **CodeQL** 将 AST、CFG、SSA 数据流及调用图物化为只读关系型表，所有代码坏味道、冗余计算、未关闭资源与安全缺陷统一写成可组合的 Datalog 谓词查询，避免了为每种分析手写一遍脆弱的递归 AST 遍历器。

### 2.2 程序依赖图（PDG / SDG）与图割驱动的结构化重构

涉及经典理论：Weiser (ICSE 1981) 程序切片；Horwitz, Reps & Binkley (PLDI 1988 / TOPLAS 1990) **系统依赖图（SDG）**。

1. **CDG $\oplus$ DDG 双图合一**：
   - **控制依赖图（CDG）**：由 CFG 的反向支配边界（Post-Dominance Frontier）构造，回答“哪个分支谓词决定了语句 $S$ 会不会执行”；
   - **数据依赖图（DDG）**：由 SSA 与内存别名读写集构造，回答“语句 $S$ 消费的数据由谁算出”。
2. **在代码重构中的两大定量应用**：
   - **基于最小割的科学函数拆分（Min-Cut Program Slicing for Extract Function）**：
     为什么人工或 AI 拆大函数经常越拆越乱、产生七八个出入参的“面条转发函数”？因为沿着行号硬切切断了高密度数据流束。在 PDG 上求解**弱连通子切片**或**最小变量割集（Min-Cut）**，能直接找到“跨切口活跃变量最少（例如仅 2 入 1 出）且不横跨可变借用存活期”的天然内聚子块——这是自动化提取子函数的数学最优边界。
   - **基于 LCOM4 二部图的结构体职责拆分（Lack of Cohesion in Methods v4）**：
     构建“方法 $\leftrightarrow$ 所读写字段”的无向连通图（两个方法若共同访问同一字段则连边）。若一个结构体的字段集合裂解为多个连通分量，或仅靠单个配置字段弱桥接，说明该结构体混杂了正交职责，可直接生成组合拆分处方。

### 2.3 类型状态验证（Typestate）与隐式状态机反向挖掘（FSM Mining）

程序中的“状态机”分显式与隐式两类，业界分别发展出了正向核查与反向提取技术：

1. **正向类型状态分析（Typestate Analysis，Strom & Yemini 1986 $\rightarrow$ Rust MIR Borrowck / Meta Infer `Pulse`）**：
   - 为对象赋予编译期状态格（如文件句柄 `Open -> Closed`、迭代器失效、所有权生命期），在 CFG 上跑路径敏感数据流不动点。Jenny 现有的 [`borrow_cfg`](../../compiler/src/verify/borrow_cfg/build.ts)（`Alive / Borrowed / MutBorrowed / FrozenByView / Moved` 五态）正是这一流派在内存安全上的典型实现。
2. **反向挖掘业务代码中的隐式状态机（State-Machine & Specification Mining）**：
   - **字段守卫投影提取（Guard-Transition Projection）**：扫描类的所有方法，收集入口处的条件判断（`guard` / `if` / `match` 对 `self.state`、`self.flag`、`self.ptr != null` 的约束 $P_{\text{pre}}$）与出口处的字段覆写（$P_{\text{post}}$），自动拼出代码**实际实现的有限状态自动机 $(Q, \Sigma, \delta)$**。该图能立刻暴露三类深层逻辑病灶：
     - **不可达幽灵态**：定义了枚举变体或分支，但没有任何公开方法序列能进入该状态；
     - **吸收死锁态（Sink Trap）**：进入某中间错误态后，所有恢复方法都被前置条件拒之门外；
     - **平铺可空/布尔字段导致的“非法状态可表示性”**：例如用 `is_done: bool`、`result: T?`、`err: E?` 拼状态，笛卡尔积有 $2 \times 2 \times 2 = 8$ 种组合，而有效业务状态仅 3 种，其余 5 种全靠散落在各处的 `if` 防御。
   - **API 协议状态机学习（Ammons, Bodík & Larus, POPL 2002 *Mining Specifications*）**：在调用图与数据流链上对同一对象句柄的操作序列做概率自动机学习（PFSA），自动提炼出隐含的调用次序契约（如 `prepare` 必须先于 `commit`）。

### 2.4 静态不变式合成：抽象解释、双向归纳（Bi-abduction）与等式饱和

1. **分级数值抽象解释（Abstract Interpretation，Cousot & Cousot 1977）**：
   通过加宽算子（Widening $\nabla$）与收窄算子（Narrowing $\Delta$）在有限步内求出循环不动点，工业界按性价比形成了清晰的抽象域阶梯：
   - **区间域（Intervals，$l \le x \le u$）**：$O(V)$，最轻量，抓常量越界与除零；
   - **差分约束域 / Zone（DBM，$x - y \le c$）**：$O(V^3)$ 最短路闭包，足以表达绝大多数 `i <= arr.len() - 1` 下标关系（注：Jenny 现有 [`bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts) 正是基于 `v` 与 `len(v)` 的路径敏感轻量差分边模型！）；
   - **八角形域（Octagons，$\pm x \pm y \le c$，Miné 2006 / Meta `Inferbo`）**：兼顾 `lo + hi` 对称边界与多项式开销的工业甜点，**Meta Infer `Cost` 分析器**进一步在区间/八角形循环界上求符号和，静态算出每个函数的最坏渐近复杂度（如编译期直接拦截从 $O(N)$ 退化为 $O(N^2)$ 的补丁！）；
   - **凸多面体域（Polyhedra，$\sum a_i x_i \le c$，如空客飞控验证器 Astrée）**：精度最高但最坏指数级，仅用于关键小核。
2. **分离逻辑与双向归纳（Bi-abduction，Calcagno et al., POPL 2009 / JACM 2011 —— Meta Infer 灵魂算法）**：
   传统验证要求用户先写全函数前置契约 `requires` 才能分析函数体；Bi-abduction 求解分离逻辑方程 $H * ?\text{ant} \vdash B * ?\text{frame}$，在单遍自底向上扫描调用图时，**同时自动反演出“函数安全运行缺少的最小前置条件 $?\text{ant}$”与“函数保证维持的后置状态帧 $?\text{frame}$”**——无需全程序重扫即可增量扩展到百万行工程。
3. **等式饱和（Equality Saturation / `egg`，Willsey et al., POPL 2021）**：
   在代数与数据流表达式优化中，用 **e-graph（等价类超图）** 同时无损容纳所有等价重写路径，彻底消除传统编译器优化 Pass 先后顺序互相破坏的“Phase-Ordering 难题”，最后按目标代价函数（如分配最少、指令最短）用线性规划或贪心一次性提取全局最优代码形态。

---

## 3. 动态分析与“静动态闭环协同”的三大成熟范式

静态分析的软肋是**过近似（保守虚报、面对复杂循环与容器间接读写丢失精度）**；动态分析的软肋是**欠近似（只覆盖已执行输入，无法替代证明）**。将二者咬合成闭环，是程序分析领域最具实战威力的方向。

```mermaid
flowchart TB
    subgraph Loop["多轮静动态协同收敛引擎 (Iterative Convergence Loop)"]
        S["静态语义图拆解<br/>CFG+SSA / PDG 切片 / 状态投影 / Zone-Octagon 抽象域"]
        D["确定性动态轨迹采集 (如 JrtProfiler)<br/>边缘热度 / 函数出入口快照 / 实际存活期 / 扩容与守卫计数"]
        S & D --> Syn["协同诊断与处方合成器 (Logic X-Ray)"]
        Syn --> G1["范式 1：Daikon 动态猜想 → 静态归纳求证 / 定向 Fuzz 证伪"]
        Syn --> G2["范式 2：PDG 最小割 × 动态状态共现 → 结构与代数类型重构"]
        Syn --> G3["范式 3：静态逃逸/依赖 × 动态存活期/热点 → 降域与消检优化"]
        G1 & G2 & G3 --> Trans["候选变换（Agent 重构 或 编译器 Pass）"]
        Trans --> Gate{"硬门禁核验<br/>静态契约 + 所有权 + 测试 + 留出探针"}
        Gate -- "通过且能量严格下降 E(P_{k+1}) < E(P_k)" --> Next["晋升新基线 P_{k+1}"]
        Next -. "继续下一轮直至不动点 P*" .-> S
        Next -. "继续下一轮直至不动点 P*" .-> D
        Gate -- "未通过或暴露反例" --> Reject["回滚候选 / 将反例沉淀为回归测试"]
    end
```

### 3.1 范式一：“动态猜想 → 静态求证 / 定向证伪”（Guess-Prove-Falsify）

代表工作：**Daikon** (Ernst et al., TSE 2001) + **ESC/Java**；**Houdini** (Flanagan & Leino, FME 2001)；**PIE** (Padhi et al., PLDI 2016)；**ICE Learning** (Garg et al., POPL 2014)。

1. **核心洞见**：让静态证明器“从零发明一个循环不变式”极其困难（搜索空间无限）；但让动态执行先在几百次测试运行中筛出 5 条高置信度候选式，再让静态证明器去**检验这 5 条式子是否满足归纳性（$\text{Init} \Rightarrow I$ 且 $I \land \text{Cond} \land \text{Body} \Rightarrow I'$）**，计算复杂度骤降几个数量级！
2. **三向分流闭环**：
   - **路径 A（动态成立 + 静态归纳证成）$\implies$ 晋升真不变式**：
     直接获得 100% 可靠的数学性质，既可用于后端自动消去数组越界检查、运行期借用守卫或死分支，也可自动提议固化为模块 `.jni` 的 `ensures` 契约。
   - **路径 B（动态成立 + 静态卡在某边界分支）$\implies$ 触发定向 Fuzz / 灰盒反例搜索**：
     把静态证明器卡住的路径条件交给属性模糊器（Property-based / Concolic Fuzzing）专门朝违反候选式的方向变异输入。若一举撞破，说明**原测试集存在盲区，当场捕获真实边界 Bug**，并将反例永久加入测试集！
   - **路径 C（Fuzz 无法撞破，且静态 Bi-abduction 指出仅缺入口假设）$\implies$ 提炼前置契约建议**：
     精准定位出“只要在函数入口补上 `requires lo <= hi`（或收窄形参类型），整条证明链即可闭合”。

### 3.2 范式二：动态共现与足迹 × 静态依赖图驱动的“防劣化重构”

1. **隐式状态坍缩（State Co-occurrence Matrix $\rightarrow$ Closed `enum`）**：
   运行期在方法出口采样结构体各可空字段（`T?`）、标志位与长度的联合取值表。若信息熵分析显示多字段组合高度集中在少数互斥模式（如 `err != null` 与 `val != null` 永不共现），且静态写入点分析确认它们总在同批分支被成对赋值，工具即可给出确定性的重构处方：**将平铺字段坍缩为闭合代数数据类型 `enum`**。
2. **热冷字段剥离与数据布局优化（Field Access Affinity）**：
   静态类型定义看不出字段访问频次差异；叠加动态字段读写计数器后，若某结构体 90% 的循环步数只访问 2 个标量字段（共 16B），其余 120B 冷元数据仅在报错或初始化时读取，即可指导将冷字段拆入独立子结构或句柄，大幅提升未来原生 C99 后端的缓存局部性（Cache Locality）。
3. **带热点权重的 PDG 函数切分与冷慢路径外提（Hot-Cold Splitting）**：
   在静态 PDG 上叠加动态边执行频次：把占代码体积 60% 但动态命中率 `< 0.1%` 的错误处理、扩容回退与边界诊断子图剥离为独立冷辅助函数，使主干热路径保持极低认知复杂度与紧凑栈帧。

### 3.3 范式三：确定性抽象机画像 × 静态数据流驱动的“算法与内存收敛”

动态剖析若依赖宿主机墙钟时间（Wall-clock），微秒级抖动会淹没小步重构的真实收益。成熟做法（如 **Valgrind Cachegrind / Callgrind**、**Meta Infer Cost + 确定性字节码计步**，以及 Jenny 已定稿的 [`JrtProfiler`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)）是采集**与机器无关的确定性抽象机指标**：
- **多尺度经验复杂度拟合（Empirical Computational Complexity，Goldsmith et al., ESEC/FSE 2007 *Trend-Prof*）**：按输入规模 $N = 16, 64, 256, 1024$ 跑规模探针，拟合步数幂律指数 $\hat{\alpha}$（如发现某字符串或切片去重函数实测 $\hat{\alpha} \approx 1.98$ 呈二次方增长），再结合静态循环嵌套 DFG 精准指认“内层循环第 42 行的线性查找 `contains` 或反复切片拷贝导致了 $O(N^2)$”。
- **容器重分配与拷贝溯源**：动态抓出某 `Vec` 在单次调用中经历 $k$ 次翻倍扩容并搬移 $M$ 个元素，回查静态 DFG 发现外层循环上界 `input.len()` 在 `Vec.new()` 处已静态可见，直接导出“改为 `Vec.with_capacity(input.len())`（或上界固定时改用 `new stack`）”的无损优化处方。

---

## 4. 面向 Jenny 工具链的“内置多轮逻辑收敛”架构构想

### 4.1 Jenny 得天独厚的四大先天优势

相比在 C++ / TypeScript / Python 上外挂分析器，Jenny 的语言与编译器设计天然消除了静动态分析最头疼的障碍：
1. **契约与测试内生配对（`.jni` `jenny_decl` + `jenny_test`）**：每个模块自带公开类型契约与可执行测试入口，动态采样与每轮回归验证零额外脚手架成本；
2. **显式参数三态与无隐式任意别名**：默认只读、`mut`、`own` 与五条视图封锁公理，使局部与跨函数数据依赖图（DDG）极其干净，无需做昂贵且极不精确的全程序流敏感指针别名猜测；
3. **五存储域分层设计（`stack` / `heap` / `arena` / `handle` / `gc`）**：[`MEMORY.md`](../../MEMORY.md) §3.3 明确确立了*“需求多变时先用 `gc` 换灵活，逻辑清晰后再迭代为最匹配存储域”*的演进路线——这恰好需要一套自动化工具链来回答“何时能安全降域、降到哪一层域”；
4. **现成底座齐全**：已有 [`borrow_cfg`](../../compiler/src/verify/borrow_cfg/build.ts)（CFG + 借用状态机）、[`bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts)（差分约束边）、[`effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)（调用图不动点）、确定性 [`JrtProfiler` 方案](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)与 `formal/` 形式化预言机。

### 4.2 Jenny 专属的四大收敛维度与收敛能量向量

未来的内置分析子命令（例如 `jenny analyze <module> [--profile] [--json]`）可为每个模块/函数产出一份紧凑的 **“程序逻辑 X 光片（Logic X-Ray）”**，驱动重构 Agent（或编译器自动重写通道）沿以下词典序/帕累托目标函数单调迭代收敛：

| 收敛层级 | 分析依据（静态 $\oplus$ 动态） | 具体收敛变换方向（Jenny 语言级 / 后端级） | 保证不退化的硬约束门禁 |
| :--- | :--- | :--- | :--- |
| **L1 契约与状态健全化** | 隐式状态守卫投影 $\oplus$ `jrt` 字段共现表 + Daikon 出入口采样 + 定向 Fuzz | ① 平铺可空/布尔标志字段坍缩为闭合 `enum`；<br/>② 静态证成的动态候选不变式回填为 `guard` 或 `.jni` 契约；<br/>③ 清除静态不可达或上游契约已排除的僵尸防御分支。 | `jenny check` + 全部 `jenny_test` + 留出对抗探针 + 反向依赖联调 100% 通过 |
| **L2 算法与结构降维** | Surface AST 认知复杂度 + PDG 最小割切片 + LCOM4 $\oplus$ `JrtProfiler` 多尺度指数 $\hat{\alpha}$ | ① 消除循环内冗余线性扫描 / 重复拼接，压降渐近指数 $\hat{\alpha}$（如 $O(N^2) \to O(N \log N)$ 或 $O(N)$）；<br/>② 按 PDG 最小割提取纯辅助函数、剥离 `<0.1%` 命中的冷错误处理分支，压降认知复杂度与最大嵌套深度。 | 步数斜率 $\hat{\alpha}$ 与认知复杂度单调不增，且禁止生成纯透传包装函数 |
| **L3 存储域与模态阶梯降级** | 静态逃逸/读写图 + `ArenaStorable` / `NonView` 判定 $\oplus$ `JrtProfiler` 对象实际存活期与引用环检测 | ① **参数模态收紧**：零写入 `mut T` $\to$ 只读 `T`；零消费/零移交 `own String` / `own Vec<T>` $\to$ 只读视图 `str` / `[]T`；<br/>② **存储域降级阶梯**：无环且生命周期包络于批处理作用域的 `gc T` $\to$ `arena T`（或独占单链 `heap T`），不跨出栈帧的小定长缓冲 $\to$ `new stack`；自动收敛满足 `--gc-policy=forbid`。 | 五域静态规则 + `--strict-handles` 零泄漏、零借用违例、零 UAF |
| **L4 分配与运行期守卫精炼** | 静态 DFG 容量上界 + 扩展版 `bounds_prover`（八角形/区间） $\oplus$ `JrtProfiler` 扩容搬移与 `KA`/`KB`/`KR` 守卫计数 | ① 循环建表自动收敛补齐 `with_capacity`；<br/>② 对动态高频、零冲突的下标与 Arena/GC 守卫位点，触发“Daikon 猜循环界 $\to$ 静态归纳证明”，为 `uncheck` 围栏或 C99 后端静态消检提供可审计证明报告。 | 证明失败绝不盲目免检（严守 `E0711` 铁律）；消检前后运行结果逐比特一致 |

### 4.3 面向未来的三步演进路线（与现有路线图无感衔接）

为遵守 [`演进路线与最小验证集.md`](../design/演进路线与最小验证集.md)“严禁跨阶段过度工程化”的纪律，这套体系无需另起炉灶，可分三步自然长在现有计划之上：

1. **第一步（观测筑基，随 Phase 1 `std` Wave 1A 落地）**：
   - 先落地已定稿的 [`JrtProfiler` 确定性动态性能画像](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)与借鉴 BAML 的 **Surface AST 认知复杂度分析（`jenny codequality`）**；
   - 在 `std_factory` 中对同一标准库模块执行 1～2 轮受控“基于画像反馈的重构/精炼迭代”，实测验证多轮收敛收益并积累真实 `<初稿, X-Ray 诊断, 收敛终稿>` 演化轨迹库。
2. **第二步（逻辑 X 光片与重构顾问，`v0.3` 标准库深化期）**：
   - 在 `Core AST` + `borrow_cfg` 之上补齐轻量 **SSA `Def-Use` / PDG 最小割分析**、**参数读写足迹核查（冗余 `mut` / `own` 检测）** 与 **`jrt` 函数边界/循环头 Daikon 候选不变式采样器**；
   - 整合成统一的 `jenny analyze --xray` 结构化报告（同时支持人类阅读与 Agent JSON 消费），实现**存储域阶梯降级建议、隐式状态枚举化建议与大函数最小割拆分建议**自动化。
3. **第三步（猜想-证明驱动的后端零成本收敛，`v0.2` C99 后端优化期～`v0.4`）**：
   - 将 `bounds_prover.ts` 的差分边模型按需扩展至完整的轻量区间/八角形归纳检验器，打通“动态高频守卫定位 + 候选不变式静态求证”，在共用降级层 `backend/lower/` 与 C99 后端实现**有数学证明背书、附带可审计 `SiteReport` 的边界检查与借用守卫消除**，完整闭环 Jenny“保低心智负担与静态安全，通过编译器与工具链迭代收敛逼近零成本”的核心愿景。

---

## 5. 核心参考文献与工业工具索引

| 领域 | 代表性经典文献 / 工业系统 | 核心贡献 |
| :--- | :--- | :--- |
| **多图融合与查询** | Yamaguchi et al., *Modeling and Discovering Vulnerabilities with Code Property Graphs* (IEEE S&P 2014) / **Joern** / **GitHub CodeQL** | 将 AST、CFG、PDG/SSA 融合为统一属性图/关系库，支持声明式逻辑模式检索 |
| **程序切片与依赖图** | Horwitz, Reps & Binkley, *Interprocedural Slicing Using Dependence Graphs* (PLDI 1988 / TOPLAS 1990) | 提出系统依赖图 SDG（CDG + DDG），奠定自动化函数切分与影响域分析的数学基础 |
| **类型状态与状态挖掘** | Strom & Yemini, *Typestate* (TSE 1986)；Ammons, Bodík & Larus, *Mining Specifications* (POPL 2002) | 编译期对象状态机核查，以及从程序轨迹与数据流反向学习隐式状态自动机 |
| **抽象解释与复杂度静态上界** | Cousot & Cousot (POPL 1977)；Miné, *The Octagon Abstract Domain* (HOSC 2006)；**Meta Infer (`Inferbo` / `Cost` / `Pulse`)** | 区间/八角形数值不变式推导、静态渐近时间复杂度分析与分离逻辑内存安全验证 |
| **分离逻辑双向归纳** | Calcagno, Distefano, O'Hearn & Yang, *Compositional Shape Analysis by Means of Bi-Abduction* (POPL 2009 / JACM 2011) | 从局部实现自动双向反演最小前置契约（`requires`）与后置帧（`ensures`） |
| **动态不变式与猜想-求证闭环** | Ernst et al., *The Daikon System for Dynamic Detection of Likely Invariants* (ICSE 1999 / SCP 2007)；Flanagan & Leino, *Houdini* (FME 2001)；Garg et al., *ICE Learning* (POPL 2014) | 动态运行采样生成候选不变式，结合静态归纳检验与反例搜索收敛至真不变式 |
| **经验复杂度与代数等价饱和** | Goldsmith, Aiken & Wilkerson, *Measuring Empirical Computational Complexity* (ESEC/FSE 2007)；Willsey et al., *egg: Fast and Extensible Equality Saturation* (POPL 2021) | 多尺度确定性计步拟合渐近阶数 $\hat{\alpha}$；基于 e-graph 消除优化顺序依赖 |
