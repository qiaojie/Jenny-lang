# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-10-17  
> **当前演进阶段**：**Stage 1 已完成（`Jenny-Flow v0.2` 三层错误截断、线性控制流与 LLM 自愈评测台）** $\rightarrow$ **待启动本地 LLM 实测 (`Phase 1`) 或进入 Stage 2 (`Jenny-Mem v0.3`)**

---

## 1. 项目定位与核心设计决策档案 (Architectural Decisions Record)

### 1.1 品牌与工具链命名（已锁定）
* **语言全称 / 简称**：**Spinning Jenny** / **Jenny**
* **文件后缀**：
  * **`.jni`**：文学化架构蓝图文件（顶层为原生 Markdown，内嵌可折叠 ```` ```jenny ```` 形式化接口与契约块，由人类主读/主审）。
  * **`.jn`**：幕后实现代码文件（由 AI 自动生成维护，人类日常无需打开）。
* **核心工具链**：
  * 编译器主程序：`jenny` / `jennyc`（含 `jenny spec`, `jenny weave`, `jenny distill`, `jenny skeleton`, `jenny check --ai-json`）
  * 包管理器与构建器：`spindle`（项目配置文件：`Tapestry.toml`）
  * 编译期元编程：`@spin`（白盒生成代码落盘目录：`.spun/<module>.spun.jn`）
  * 轻量级并发协程：`Fiber`（标准库模块：`std::fiber`）
  * 内容寻址构建缓存池：`.jenny-cache/`（默认硬上限 2GB，LRU 自动淘汰）

### 1.2 从 v1.0（人类视角草案）到 v2.0（AI 原生视角）的重大进化记录
1. **内存与参数传递模型重构（Module 01 v2.0）**：
   * **废弃**：全面废除了 `&T`、`&mut T`、`&self`、`&mut self`、`&*T`、`&^T` 以及 `view struct` 关键字（消除 LLM 隐式 Move 报错与符号套娃噪音）。
   * **确立**：
     * **三态存储**：`T`（栈值/自动推导的含切片视图）、`*T`（原生独占堆指针，支持 `*in(arena)`）、`^T`（托管共享句柄，可插拔 Immix GC / 优化 ARC / WasmGC `structref`）。
     * **三态参数意图**：**默认无前缀 `x: T` 即为只读借用**（调用后原变量 100% 继续有效，绝不意外 Move）；原地修改标 **`mut x: T`**；移交所有权标 **`own x: T`**。
2. **三层渐进式错误截断体系（Module 05 v2.0）**：
   * **解决痛点**：解决深层调用链错误类型雪球膨胀及 `trait` 抽象接口无法预知具体实现错误的问题。
   * **三层语法**：底层精确值错误 `T ! E` $\rightarrow$ 抽象接口/领域层混合截断 **`T ! (BizError | AnyError)`** $\rightarrow$ 顶层全截断简写 **`T!`**（`T ! AnyError`）。
   * **物理优化**：`AnyError` 采用 16 字节双寄存器内联结构（$\le 8$ 字节小错误 100% 零堆分配），支持 `if err is SpecificError` 动态向下还原，并配备 16 槽位线程局部零成本错误传播轨迹栈（Error Trace RingBuffer）。
3. **文学化契约蓝图与三步渐进式纺纱（Module 09）**：
   * `.jni` 顶层为纯自由文本 Markdown（编译器不干涉正文），仅解析 ```` ```jenny ```` 块。
   * 内置四大契约原语：`requires ... else Error`（自动织入函数入口免手写校验）、`ensures (result / old)`、`invariant`、`@example`（编译期 Meta-VM 即时沙箱验收）。
4. **Token 经济学与反上下文爆炸（Module 04, 06, 07）**：
   * 纯数据 `struct`/`enum` 默认自动合成 `==`、`!=`、`.hash()`、`.to_debug_str()`；
   * 无损同符号数值拓宽自动放行；支持调用处具名参数 `key: val`；
   * 引入 `delegate Trait to self.field` 零样板组合委托；
   * 支持参数化 `@apply(...)` 与块级声明式领域 DSL `@spin dsl { ... }`，配合 `jenny distill` 反向提炼重复代码；
   * 结构化并发提供一行式 `fiber::all(t1, t2).await?` 与 `fiber::race(t1, t2).await?`。
5. **极速增量构建与防膨胀架构（Module 10）**：
   * 汲取 Rust `target/` 膨胀教训：建立 `.jni` 蓝图编译防火墙（只改 `.jn` 下游零重编）、Debug 默认字典传递多态 vs Release 单态化、默认轻量行号表（Line-Tables-Only）与 Split DWARF、以及 2GB 定额 LRU 内容寻址缓存。
6. **PL-LLM 联合实证演进体系（Module 11）**：
   * 以五大指标（TCR, ECC, $\text{Pass}@1/\text{Heal}@k$, SHR, HCS）和编译器内嵌可验证奖励强化学习（Compiler-in-the-Loop RLVR）驱动语言从 `Jenny-Nano (v0.1)` 分五阶段渐进演进。

---

## 2. 仓库文档目录架构与研发 SOP (`ROADMAP.md` & `docs/`)

* **[`ROADMAP.md`](./ROADMAP.md)**：全局五阶工程演进路线图与里程碑状态追踪沙盘（`v0.1 -> v1.0`）。
* **`docs/design/`**：核心架构宪章（`哲学与总纲.md`）、演进蓝图（`演进路线与最小验证集.md`）与 `specs/00~11` 语言规范。
* **`docs/plan/`**：各阶段与模块开工前的开发计划文档（已完成：[`stage0_jenny_nano_plan.md`](./docs/plan/stage0_jenny_nano_plan.md)、[`stage0_seed10_expansion_plan.md`](./docs/plan/stage0_seed10_expansion_plan.md)、[`stage1_jenny_flow_plan.md`](./docs/plan/stage1_jenny_flow_plan.md)）。
* **`docs/log/`**：开发过程中的实时工程日志与决策记录（已记录：[`2026-10-17_stage0_kickoff.md`](./docs/log/2026-10-17_stage0_kickoff.md)、[`2026-10-17_stage0_execution_log.md`](./docs/log/2026-10-17_stage0_execution_log.md)、[`2026-10-17_stage1_execution_log.md`](./docs/log/2026-10-17_stage1_execution_log.md)）。
* **`docs/tests/`**：测试用例矩阵、基准评测数据与阶段准出验收记录（已通过：[`stage0_acceptance_criteria.md`](./docs/tests/stage0_acceptance_criteria.md)、[`stage1_acceptance_criteria.md`](./docs/tests/stage1_acceptance_criteria.md)）。

---

## 3. 本地开发环境与可用工具链 (Local Environment)

* **操作系统**：Windows
* **工作区路径**：`f:\projects\jenny`
* **已决定技术栈策略**：**暂不安装 Rust**，直接采用本地已安装的 **`Python 3.11 (uv)` + `LLVM clang.exe` (C99 后端)** 极速构建 Stage 0~2 原型验证器与评测实验室，未来直接迈向 Jenny 语言自举（Self-Hosting）。
* **已安装可用工具路径**：
  * **Git**：`2.49.0.windows.1`
  * **C/C++ & LLVM 编译器**：`C:\Tools\LLVM\bin\clang.exe`、`C:\Tools\msys2\ucrt64\bin\gcc.exe`
  * **Python & 包管理**：Python `3.11.9` + `uv` (`C:\Users\QiaoJie\.local\bin\uv.exe`)
  * **Node.js**：`v24.15.0`

---

## 4. 当前进度与最新实证基线 (Current Roadmap Status & Empirical Baseline)

* [x] 完成顶层设计宪章（`docs/design/哲学与总纲.md`）与 00~11 全套 v2.0 规范文档（`docs/design/specs/`）。
* [x] 制定五阶渐进演进方案与双轨路线图（[`ROADMAP.md`](./ROADMAP.md) & [`docs/design/演进路线与最小验证集.md`](./docs/design/演进路线与最小验证集.md)）。
* [x] **完成 Stage 0 (`Jenny-Nano v0.1`) 及 `Jenny-Seed-10` 全量 10 大基准题（`B01` ~ `B10`）闭环实施与准出验收**（详见 [`docs/tests/stage0_acceptance_criteria.md`](./docs/tests/stage0_acceptance_criteria.md)）。
* [x] **完成 Stage 1 (`Jenny-Flow v0.2`) 三层错误截断、线性控制流与 LLM 自愈评测台闭环验收**（详见 [`docs/log/2026-10-17_stage1_execution_log.md`](./docs/log/2026-10-17_stage1_execution_log.md) 与 [`docs/tests/stage1_acceptance_criteria.md`](./docs/tests/stage1_acceptance_criteria.md)）：
  * **C99 零成本运行时 (`compiler/jenny-flow/jenny_rt.h`)**：通过 `_Static_assert(sizeof(JnAnyError) == 16)` 严格验证 **16 字节双寄存器内联 `AnyError`**（$\le 8$B 负载 100% 零堆分配）与 16 槽位线程局部 **Error Trace RingBuffer**（支持 `trace_depth()` 查询）；
  * **`jenny-flow` 编译器 (`compiler/jenny-flow/jenny_flow.py`)**：支持管道 `|>`、具名参数 `key: val`、可空类型 `T?`/`??`、`catch err { ... }`、`.jn` 私有辅助函数（`fn`）、尾部分号 `;` 容错归一化，以及 `--ai-json` 结构化修复建议输出；
  * **全集 12 题 (`B01` ~ `B12`) Token 经济学与编译验证**：
    * **全集 12 题总体 TCR (`Jenny / Rust`) = `0.7286`**（`6,235 / 8,557` Tokens，平均节省 **27.14%** Token）；
    * **4 层调用链基准 (`B11_layered_gateway`) TCR = `0.5288`**（节省 **47.12%** Token，底层新增 `CacheDead` 错误时上层签名修改率为 **0%**，运行时 `trace_depth() == 4`）；
    * **`.jni` 接口上下文节省率 (`ECC`)**：相比完整 Rust 源码节省 **`74.30%`**（`2,199` vs `8,557` Tokens）；
    * **全集 12 题共 `23/23` (`100%`) 个 `@example` 沙箱测试全部通过**，累计 **`13/13` (`100%`) 个变异体全部被契约守卫拦截**；
  * **LLM 语法速查卡与自愈评测台就绪 (`benchmarks/eval/`)**：
    * [`benchmarks/eval/jenny_syntax_card.md`](./benchmarks/eval/jenny_syntax_card.md) 实测 **`391` Tokens**（$\le 400$ 预算）；
    * [`benchmarks/eval/llm_eval_harness.py`](./benchmarks/eval/llm_eval_harness.py) 在 3 类典型负迁移故障（`&self`/`let`、尾部分号、契约违例）下实现 **`3/3` (`100%`) 第 2 轮自愈通过**，并内置 `--provider ollama` 接口。
* [ ] **Next（双选一推进）**：
  * **选项 A（Phase 1 本地模型实测）**：在本机部署开源代码大模型（如 Ollama `Qwen2.5-Coder`），运行 `uv run python benchmarks/eval/llm_eval_harness.py --provider ollama --model qwen2.5-coder:7b` 采集真实盲写 $\text{Pass}@1 / \text{Heal}@2$ 与报错热力图；
  * **选项 B（推进 Stage 2 `Jenny-Mem v0.3`）**：编写 `docs/plan/stage2_jenny_mem_plan.md`，实现双轨堆内存（`*T` / `*in(arena)` / `^T`）、三态参数模式静态检查器（`x: T` / `mut` / `own`）与 `Mem-Bench-5` 借用检查器对比实验。
