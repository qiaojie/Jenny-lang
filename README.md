# 🧵 Spinning Jenny Programming Language

> ***“1764, the Spinning Jenny wove the Industrial Revolution. Today, Jenny weaves Human Intent and AI Intelligence into computrer code.”***  
> *（1764 年，珍妮纺纱机织就了工业革命的序幕；今天，Jenny 将人类意图与 AI 智慧交织为可执行代码。）*

---

## 🌟 什么是 Jenny？

**Spinning Jenny（简称 Jenny，源码后缀 `.jn` / 蓝图后缀 `.jni`）** 是一门彻底重构“人机分工第一性原理”的 **AI 原生系统级多范式编程语言**。

传统编程语言建立在“人类手敲每一行代码”的旧假设之上；而 Jenny 从诞生之初就专为 **“人类架构师定义意图与契约（`.jni`） $\times$ AI 编码代理自动生成实现（`.jn`） $\times$ 编译器执行零信任形式化验收（`jennyc`）”** 的新时代范式而设计。

---

## 🔥 六大核心技术突破 (Core Innovations)

1. **📄 文学化架构蓝图（`.jni`）与幕后实现（`.jn`）物理分离**
   * **原生 Markdown 即一等公民**：`<module>.jni` 蓝图文件的顶层直接就是自由排版的标准 Markdown 文档（无需任何 `///` 注释前缀），形式化接口定义内嵌于可由 IDE 默认折叠为状态胶囊的 ```` ```jenny ```` 块中。
   * **人类只读蓝图，AI 负责实现**：人类只需阅读几十行图文并茂的 `.jni` 蓝图即可 100% 掌控模块边界；`<module>.jn` 具体实现由 AI 自动生成维护，且 `.jni` 天然充当**增量编译防火墙**（修改 `.jn` 实现，下游依赖模块 100% 零重编）。
2. **🛡️ 编译器可验证的一等公民契约系统 (Design by Contract)**
   * 内置 `requires ... else Error`（前置条件自动织入）、`ensures (result / old)`（后置保证）、`invariant`（数据结构不变量）与 `@example`（编译期内置 Meta-VM 沙箱即时自动执行的黄金验收用例），让编译器替人类 100% 验收 AI 生成的代码。
3. **🧬 AI 原生双轨内存与三态参数意图模型（彻底消灭 `&T` 套娃引用）**
   * **存储双轨合捻**：以 **`*T`（原生独占堆，亚麻经线）** 直通 C 语言与 Wasm Linear Memory，支持硬实时零 GC 与 `*in(arena)`；以 **`^T`（托管共享句柄，棉毛纬线）** 对接并发 Immix GC / 优化 ARC 与零体积 WasmGC `structref`。
   * **三态参数传递模式**：全面废除 `&T`、`&mut T`、`&*T` 等套娃引用符号！函数参数**默认即为只读借用**（调用后原变量永不意外 Move 失效），原地修改标 **`mut`**，接管所有权标 **`own`**，让大模型写系统级代码的借用报错率直降 90%！
4. **⚡ 三层渐进式错误截断与零成本轨迹栈 (`T ! E` $\rightarrow$ `T ! (BizErr | AnyError)` $\rightarrow$ `T!`)**
   * 底层模块使用精确值错误 `T ! E`；抽象接口（`trait`）使用 `T ! (BizError | AnyError)` 显式暴露业务错误并自动截断未知基础设施故障；顶层使用 `T!`（`T ! AnyError`）一键吸收调用链错误。
   * 配合 **16 字节小错误寄存器内联（零堆分配）**、**`if err is SpecificError` 动态向下还原** 与 **线程局部环形错误传播轨迹栈（Error Trace RingBuffer）**。
5. **🎡 `@spin` 白盒编译期纺纱与 10x~50x Token 压缩 (`Spindle Patterns`)**
   * 通过 `delegate` 自动组合委托、参数化 `@apply(...)` 与块级声明式领域 DSL（`@spin fsm::state_machine { ... }`），将业务代码与大模型上下文 Token 压缩 10~50 倍；所有生成代码格式化落盘至 `.spun/` 目录，并支持 `jenny distill` 反向提炼共性代码。
6. **🔬 语言-模型联合实证演进 (PL-LLM Co-Design & RLVR)**
   * 围绕五大硬性量化指标（**TCR** 压缩比、**ECC** 上下文容量、**$\text{Pass}@1 / \text{Heal}@k$**、**SHR** 幻觉率、**HCS** 人类理解度），通过 `JennyBench` 与编译器内嵌强化学习（Compiler-in-the-Loop RLVR）持续迭代语法与模型。

---

## 📂 仓库目录结构 (Repository Layout)

```text
jenny/
├── README.md                  # 项目总览与快速导航
├── ROADMAP.md                 # 全局五阶工程演进路线图与里程碑追踪表 (v0.1 -> v1.0)
├── AGENTS.md                  # AI Coding Agent 协同开发规范与 SOP 铁律
├── MEMORY.md                  # 项目架构决策记忆库与当前演进状态
├── docs/                      # 全项目文档中心 (设计、计划、日志、测试验收)
│   ├── design/                # 顶层架构设计与语言规范文档
│   │   ├── 命名.md             # Spinning Jenny 品牌与工具链命名体系
│   │   ├── 哲学与总纲.md        # 《Jenny 语言设计宪章与 AI 原生架构总纲》
│   │   ├── 演进路线与最小验证集.md # 《v0.1 -> v1.0 五阶实证演进方案与 Jenny-Seed-10》
│   │   └── specs/             # 《Jenny 语言核心规范 v2.0》分卷 (00 ~ 11)
│   ├── plan/                  # 各阶段开工前的研发计划文档
│   ├── log/                   # 开发过程日志与技术决策记录
│   └── tests/                 # 测试用例矩阵、基准实测数据与验收报告
├── compiler/                  # jennyc 编译器与验证器源码 (从 Stage 0 jenny-nano 起步)
├── benchmarks/                # JennyBench 量化实证评测集与对比实验脚本
│   ├── seed_10/               # 首期 10 个黄金种子验证任务 (Jenny vs Rust/TS)
│   └── eval/                  # Token 压缩比 (TCR)、Pass@1 与报错热力图统计工具
├── patterns/                  # 官方 @spin 领域 DSL 标准模板库 (Spindle Patterns)
└── stdlib/                    # Jenny 标准库 (.jni 蓝图与 .jn 实现)
```

---

## 📖 核心文档索引 (Documentation Index)

### 🏛️ 顶层宪章与演进蓝图 (`ROADMAP.md` & `docs/design/`)
* **[《Jenny 全局工程演进路线图与里程碑沙盘 (v0.1 -> v1.0)》](./ROADMAP.md)**
* **[《Jenny 语言设计宪章与 AI 原生架构总纲》](./docs/design/哲学与总纲.md)**
* **[《渐进式实证演进方案与最小验证集 (v0.1 -> v1.0)》](./docs/design/演进路线与最小验证集.md)**
* **[《规范总纲与 v2.0 全景代码展示》](./docs/design/specs/00_index_and_overview.md)**

### 📋 工程计划、日志与测试验收 (`docs/{plan,log,tests}/`)
* **Stage 0 (`Jenny-Nano v0.1`)**：[Plan](./docs/plan/stage0_jenny_nano_plan.md) · [Log](./docs/log/2026-10-17_stage0_execution_log.md) · [Acceptance Tests](./docs/tests/stage0_acceptance_criteria.md)
* **Stage 1 (`Jenny-Flow v0.2`) & Phase 1 LLM 实测**：[Stage 1 Plan](./docs/plan/stage1_jenny_flow_plan.md) · [Stage 1 Tests](./docs/tests/stage1_acceptance_criteria.md) · [Phase 1 Ollama 3B 实测报告](./docs/tests/phase1_local_llm_eval_report.md)
* **Stage 2 (`Jenny-Mem v0.3`)**：[Plan](./docs/plan/stage2_jenny_mem_plan.md) · [跨语言生命期实证基线](./docs/design/对象生命期管理_AI跨语言痛点与实证基线.md) · [Acceptance Tests](./docs/tests/stage2_acceptance_criteria.md)
* **Stage 3 (`Jenny-Spin v0.4`)**：[Plan](./docs/plan/stage3_jenny_spin_plan.md) · [Log](./docs/log/2026-10-17_stage3_execution_log.md) · [Acceptance Tests](./docs/tests/stage3_acceptance_criteria.md)
* **Stage 4 (`Jenny-Native v1.0`)**：[Plan](./docs/plan/stage4_jenny_native_plan.md) · [Log](./docs/log/2026-10-17_stage4_execution_log.md) · [Acceptance Tests](./docs/tests/stage4_acceptance_criteria.md)

### 📘 十一大核心模块规范 (`docs/design/specs/`)
1. [01 — AI 原生双轨内存与参数意图模型 (v2.0)](./docs/design/specs/01_memory_and_ownership.md)
2. [02 — 基础类型系统与代数数据类型 (ADT)](./docs/design/specs/02_types_and_adt.md)
3. [03 — 词法、正交语法与控制流](./docs/design/specs/03_syntax_and_control_flow.md)
4. [04 — Trait 契约、泛型系统与容器适配](./docs/design/specs/04_traits_and_generics.md)
5. [05 — 三层渐进式错误截断与静态副作用契约系统 (v2.0)](./docs/design/specs/05_errors_and_effects.md)
6. [06 — `@spin` 编译期白盒元编程与领域 DSL 模板库](./docs/design/specs/06_spin_metaprogramming.md)
7. [07 — 并发模型（`Fiber`、结构化异步与无数据竞争并行）](./docs/design/specs/07_concurrency_and_fiber.md)
8. [08 — 零胶水 C 互操作、WebAssembly 双后端与工程生态](./docs/design/specs/08_c_interop_wasm_and_ecosystem.md)
9. [09 — 文学化架构蓝图（`.jni`）与一等公民契约系统](./docs/design/specs/09_literate_blueprint_and_contracts.md)
10. [10 — 极速增量构建与零膨胀中间产物架构](./docs/design/specs/10_fast_compilation_and_anti_bloat.md)
11. [11 — 语言-模型联合演进与量化实证工程 (PL-LLM Co-Design)](./docs/design/specs/11_llm_codesign_and_empirical_training.md)
