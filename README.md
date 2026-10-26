# 🧵 Spinning Jenny (`Jenny`) Programming Language

> ***“1764, the Spinning Jenny wove the Industrial Revolution. Today, Jenny weaves Human Intent and AI Intelligence into verified computer code.”***  
> *（1764 年，珍妮纺纱机织就了工业革命的序幕；今天，Jenny 将人类意图与 AI 智慧交织为可验证的计算机代码。）*

---

## 🌟 什么是 Jenny？

**Spinning Jenny（简称 `Jenny`，源码后缀 `.jn` / 蓝图后缀 `.jni`）** 是一门重构“人机分工第一性原理”的 **AI 原生系统级多范式编程语言**。

传统编程语言建立在“人类手敲每一行代码”的旧假设之上，AI对于人类自然语言的模糊和不确定依靠脑补去生成代码，同时AI极快的生成速度远超人类逐行阅读与审计的生理极限，导致**人类与AI双双在黑暗中抓瞎**，被戏称为VibeCoding。是时候改变这种现状了， Jenny 从诞生之初就专为 **“人类与架构大模型定义意图与契约（`.jni`） $\times$ 编码小模型自动生成幕后实现（`.jn`） $\times$ 编译器执行零信任契约验收（`jenny`）”** 的新时代范式而设计。创新性的将五大硬核量化指标做为语言设计演化的目标，以数据驱动语言自进化。将代码的生产效率提升10倍以上，彻底解放AI时代的生产力。

* 📰 **旗舰深度长文（强烈推荐）**：[《告别 Vibe Coding 的“黑暗森林”：为什么我们从第一性原理设计了 AI 原生系统级编程语言 Spinning Jenny？》](./docs/articles/introducing_spinning_jenny_zh.md)（[English Article](./docs/articles/introducing_spinning_jenny_en.md)）
* **当前完成版本**：**`v0.1` (`Jenny-Proto v0.1.0`，已完成 ✅)** —— 详见 [`docs/roadmap/roadmap_v0.1.md`](./docs/roadmap/roadmap_v0.1.md) 与学术论文 [`docs/paper/spinning_jenny_paper_zh.md`](./docs/paper/spinning_jenny_paper_zh.md)（[English Paper](./docs/paper/spinning_jenny_paper_en.md)）。
* **下一目标版本**：**`v0.2` (`Jenny-Std`：以构建 `std` 标准库为真实战场并全面对标 Rust `std`)** —— 详见 [`docs/roadmap/roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md)。

---

## 🔥 六大核心技术突破 (Core Innovations)

1. **📄 文学化架构蓝图（`.jni`）与幕后实现（`.jn`）物理分离**
   * `<module>.jni` 蓝图文件的顶层直接就是自由排版的标准 Markdown 文档（无需任何 `///` 注释前缀），形式化接口与契约内嵌于 ```` ```jenny ```` 代码块中；
   * 跨模块导入仅需加载 `.jni` 接口声明（在 `B01`~`B25` 上实测节省 **65.31%** 自身上下文与 **69.41%** 相比 Rust 生产代码的上下文 Token），且 `.jni` 天然充当**增量编译防火墙**（只改 `.jn` 实现，下游模块 100% 零重编）。
2. **🛡️ 编译器可验证的一等公民契约系统与四层自动化测试**
   * 内置 `requires ... else Error`、`ensures (result / old)`、`invariant` 与 `@example`，自动织入 C99 运行时断言（违约退出码 `42`）与静态字段赋值检查（`E0108`）；
   * 配备 `@example` 编译期原生沙箱（49/49 全过）、`--fuzz` 契约模糊测试与 20 轮零泄漏重放（2,480 次调用）以及 `--mutate` 26 项故障回归套件（13 运行时 + 13 静态，100% 拦截）。
3. **🧬 AI 原生双轨内存、三态参数与三轨闭包（彻底消灭 `&T` 与 `<'a>`）**
   * **三态参数模式**：全面废除 `&T`、`&mut T` 与 `<'a>`！默认无前缀 `x: T` / `self` 即为只读借用（调用后原变量永不意外 Move 失效），原地修改标 **`mut`**（映射为 C99 `JN_RESTRICT`），接管所有权标 **`own`**；
   * **三态存储与三轨闭包**：栈值与自动推导视图（`T` / `fn`，`E0203`/`E0205` 禁逃逸）、原生独占堆与区域池（`*T` / `*in(arena) T` / `*fn[own ...]` 级联析构）、以及由 `effects [AllocGC]`（`E0204`）门控的托管共享句柄（`^T` / `^fn`）。
4. **⚡ 三层渐进式错误截断与零成本轨迹环 (`T ! E` $\rightarrow$ `T ! (BizErr | AnyError)` $\rightarrow$ `T!`)**
   * 配备 **16 字节双寄存器内联 `JnAnyError`（零堆分配）**、**`if err is SpecificError` 动态向下还原** 与 **16 槽位线程局部环形错误传播轨迹栈（Error Trace RingBuffer）**。
5. **🎡 `@spin` 白盒编译期纺纱与 `11.37x` 实现层压缩 (`Spindle Patterns`)**
   * 通过 `delegate` 自动组合委托、参数化 `@apply(...)` 与块级声明式领域 DSL（`@spin fsm::state_machine`），将 `@spin` 模块（`B19`~`B21`）手写 `.jn` 实现压缩 **`11.37x` (`TCR_impl = 0.0879`)**，生成代码 100% 白盒落盘至 `.spun/` 目录。
6. **🔬 语言-模型联合实证演进 (PL-LLM Co-Design)**
   * 在本地 `qwen2.5-coder:3b`（4GB 显存）18 题骨架补全评测中实现 **`&`/`<'a>` 幻觉率 `0.0%`**，首轮 `Pass@1 = 50.0% (9/18)` 经 `--ai-json` 诊断与确定性快修辅助后达成 **`Heal@2 = 100.0% (18/18)`**。

## 五大硬核量化标尺（`JennyBench`）

作为一门真正的 AI 原生语言，Jenny 拒绝纯靠人类主观臆断闭门造车，而是将**语言特性设计与大模型训练/评测深度绑定**，建立数据驱动的双向演进闭环：

   * **TCR（任务 Token 压缩比）**：对比 Rust/TS 等价实现的真实 Token 节省倍数（目标 $3\text{x}\sim 15\text{x}$）；
   * **ECC（有效上下文架构容量）**：固定窗口内仅加载 `.jni` 蓝图可准确驾驭的系统规模；
   * **$\text{Pass}@1$ & $\text{Heal}@k$（首次编译通过率与自愈轮数）**：结合报错码热力图，直接定位并磨平“反模型先验直觉”的语法摩擦点；
   * **SHR（语义幻觉率）**：度量 `requires/ensures/@example` 形式化契约对模型逻辑幻觉的真实拦截率；
   * **HCS（人类意图审计效率）**：度量人类仅阅读 `.jni` 蓝图掌控系统边界的速度与准确率。
2. **编译器内嵌强化学习（Compiler-in-the-Loop RLVR）**：
   * `jennyc` 的亚秒级契约检查与 Meta-VM `@example` 沙箱，天然构成可验证奖励强化学习（RLVR / GRPO）的完美奖励函数（**契约全通过奖励 + Token 长度惩罚**），既能训练模型自动演化出极致精简的高复用编码风格，又能通过训练报错分布反向指导语言语法与 `@spin` 标准模板库的迭代！


---

## 📂 仓库目录结构 (Repository Layout)

```text
jenny/
├── README.md                  # 项目总览与快速导航
├── ROADMAP.md                 # 全局版本演进路线图总索引 (v0.1 -> v1.0)
├── AGENTS.md                  # AI Coding Agent 协同开发规范与 SOP 铁律
├── MEMORY.md                  # 项目架构决策记忆库与当前演进状态
├── docs/                      # 全项目文档中心
│   ├── roadmap/               # 按版本号管理的详细路线图 (roadmap_v0.1.md, roadmap_v0.2.md)
│   ├── paper/                 # 学术论文中英双版与独立同行审稿档案
│   ├── design/                # 顶层架构设计与语言规范 (现行 MVP 规范: mvp/specs/；旧 v2.0 归档: archive/v2.0/)
│   ├── plan/                  # 各阶段开工前的研发计划文档
│   ├── log/                   # 开发过程日志与技术决策记录
│   └── tests/                 # 测试用例矩阵、基准实测数据与验收报告
├── compiler/                  # jenny 编译器、验证器与 spindle 包管理器源码 (jenny-nano / jenny-flow / spindle)
├── library/                   # Jenny 官方标准库与编译期模板库
│   ├── std/                   # Jenny 标准库 (Tapestry.toml + 10 大核心子域分形 CHECKLIST.md 与模块实现)
│   └── patterns/              # 官方 @spin 领域 DSL 标准切面与模板库 (Spindle Patterns)
├── benchmarks/                # Jenny-Bench-25 (B01~B25) 实证基准集与评测脚本 (measure_tokens.py)
├── tools/vscode-jenny/        # VS Code / Antigravity 插件与 jenny-lsp 服务端
└── public/                    # 对外开源英文版发布工作区 (独立 Git 仓库)
```

---

## 📖 核心文档索引 (Documentation Index)

### 🏛️ 论文、路线图与顶层宪章 (`ROADMAP.md`, `docs/paper/`, `docs/design/`)
* **[《Spinning Jenny 学术论文全文 (中文)》](./docs/paper/spinning_jenny_paper_zh.md)** · **[English Paper](./docs/paper/spinning_jenny_paper_en.md)**
* **[《全局版本演进路线图总索引 (`v0.1 -> v1.0`)》](./ROADMAP.md)** · **[`v0.1` 归档](./docs/roadmap/roadmap_v0.1.md)** · **[`v0.2 (Jenny-Std)` 路线图](./docs/roadmap/roadmap_v0.2.md)**
* **[《Jenny 语言设计宪章与 AI 原生架构总纲》](./docs/design/哲学与总纲.md)**
* **[《渐进式实证演进方案与最小验证集》](./docs/design/演进路线与最小验证集.md)**
* **[《规范总纲与 v2.0 全景代码展示》](./docs/design/archive/v2.0/specs/00_index_and_overview.md)**（⚠️ 已归档冻结的历史版本；现行 MVP 规范见 [`docs/design/mvp/specs/`](./docs/design/specs/)，撰写中）

### 📋 `v0.1` 内部阶段计划、日志与测试验收 (`docs/{plan,log,tests}/`)
* **Stage 0 (`v0.1.0-alpha1 Jenny-Nano`)**：[Plan](./docs/plan/archive/stage0_jenny_nano_plan.md) · [Log](./docs/log/2026-10-17_stage0_execution_log.md) · [Acceptance Tests](./docs/tests/archive/stage0_acceptance_criteria.md)
* **Stage 1 (`v0.1.0-alpha2 Jenny-Flow`) & Phase 1 LLM 实测**：[Stage 1 Plan](./docs/plan/archive/stage1_jenny_flow_plan.md) · [Stage 1 Tests](./docs/tests/archive/stage1_acceptance_criteria.md) · [Phase 1 Ollama 3B 实测报告](./docs/tests/archive/phase1_local_llm_eval_report.md)
* **Stage 2 (`v0.1.0-beta1 Jenny-Mem`)**：[Plan](./docs/plan/archive/stage2_jenny_mem_plan.md) · [跨语言生命期实证基线](./docs/design/对象生命期管理_AI跨语言痛点与实证基线.md) · [Acceptance Tests](./docs/tests/archive/stage2_acceptance_criteria.md)
* **Stage 3 (`v0.1.0-beta2 Jenny-Spin`)**：[Plan](./docs/plan/archive/stage3_jenny_spin_plan.md) · [Log](./docs/log/2026-10-17_stage3_execution_log.md) · [Acceptance Tests](./docs/tests/archive/stage3_acceptance_criteria.md)
* **Stage 4 (`v0.1.0 Jenny-Native`) & 横向对比**：[Plan](./docs/plan/archive/stage4_jenny_native_plan.md) · [Acceptance Tests](./docs/tests/archive/stage4_acceptance_criteria.md) · [`v0.1` 回顾与 Rust/Go 横向对比](./docs/tests/archive/jenny_v1_retrospective_and_cross_lang_comparison.md)
