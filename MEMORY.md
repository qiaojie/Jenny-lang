# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-10-17  
> **当前演进阶段**：**Stage 0（`Jenny-Nano v0.1` 最小契约核与 `Jenny-Seed-10` 基线实验）**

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
* **`docs/plan/`**：各阶段与模块开工前的开发计划文档（已完成：[`stage0_jenny_nano_plan.md`](./docs/plan/stage0_jenny_nano_plan.md)、[`stage0_seed10_expansion_plan.md`](./docs/plan/stage0_seed10_expansion_plan.md)）。
* **`docs/log/`**：开发过程中的实时工程日志与决策记录（已记录：[`2026-10-17_stage0_kickoff.md`](./docs/log/2026-10-17_stage0_kickoff.md)、[`2026-10-17_stage0_execution_log.md`](./docs/log/2026-10-17_stage0_execution_log.md)）。
* **`docs/tests/`**：测试用例矩阵、基准评测数据与阶段准出验收记录（已通过：[`stage0_acceptance_criteria.md`](./docs/tests/stage0_acceptance_criteria.md)）。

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
* [x] 制定五阶渐进演进方案与 10 个种子验证任务规划（`docs/design/演进路线与最小验证集.md`）。
* [x] 规范化 `docs/{design,plan,log,tests}` 目录体系，编写 Stage 0 开发计划、工程日志与测试验收文档。
* [x] **完成 Stage 0 (`Jenny-Nano v0.1`) 及 `Jenny-Seed-10` 全量 10 大基准题（`B01` ~ `B10`）闭环实施与准出验收**（详见 [`docs/log/2026-10-17_stage0_execution_log.md`](./docs/log/2026-10-17_stage0_execution_log.md) 与 [`docs/tests/stage0_acceptance_criteria.md`](./docs/tests/stage0_acceptance_criteria.md)）：
  * **M1 全量 10 大种子基准库落地 (`benchmarks/seed_10/B01 ~ B10`)**：全部包含 `.jni` 蓝图、`.jn` 实现与等价 `.rs` 对照源码（共计 30 个源码文件）；
  * **M2 Token 经济学实测 (`benchmarks/eval/measure_tokens.py`)**：
    * **全集 10 题总体 TCR (`Jenny / Rust`) = `0.7564`**（`5,244 / 6,933` Tokens，平均节省 **24.36%** Token，10 题全部突破 `<= 0.85` 门禁，其中 `B05` 三层错误截断场景节省高达 **48.11%**）；
    * **`.jni` 接口上下文节省率 (`ECC`)**：相比完整 Rust 源码节省 **`72.41%`**（`1,913` vs `6,933` Tokens），相比 Jenny 全量节省 **`63.52%`**；
    * **v2.0 语法红线扫描 (`SYN-01` ~ `SYN-05`)**：10 个模块全部 **0 违例**。
  * **M3 & M4 原型编译器与变异测试 (`compiler/jenny-nano/jenny_nano.py`)**：
    * 自动织入 `requires ... else`、`ensures (old)` 与 `struct invariant` 并转译为 `.spun/c99_build/*.c`，调用 `clang.exe` 编译执行全部 **19 个 `@example` 沙箱测试 100% (`19/19`) 通过**；
    * 注入覆盖 `B01` ~ `B10` 的 **11 个伪造实现变异体（`MUT-B01-A` ~ `MUT-B10-A`），100% (`11/11`) 被契约守卫拦截**并输出结构化 `JENNY_CONTRACT_VIOLATION` JSON 诊断。
* [x] **锁定四阶模型验证与训练介入时间表（详见 [`ROADMAP.md`](./ROADMAP.md)）**：
  * **Phase 0 (Stage 0)**：静态 Token 经济学（TCR/ECC）与契约变异防伪验证（已完成）；
  * **Phase 1 (Stage 1 完成后)**：在本机部署开源代码大模型（如 Ollama `Qwen2.5-Coder`），使用 400-Token 语法速查卡 + `llm_eval_harness.py` 对 `B01`~`B11` 进行盲写生成与 `--ai-json` 自愈实测，采集首份真实 LLM $\text{Pass}@1 / \text{Heal}@2$ 与报错热力图；
  * **Phase 2 (Stage 2 内存核定型后)**：利用编译器合成过滤 2,000~5,000 条验真 `(.jni, .jn)` 样本，执行首次轻量级 **QLoRA SFT 微调**，消除 Rust `&mut` 负迁移；
  * **Phase 3 (Stage 3 `@spin` 落地后)**：收集 `(报错代码 -> 修复后代码)` 自愈轨迹对，执行 **DPO 偏好对齐训练**；
  * **Phase 4 (Stage 4 语法完全冻结后)**：以 `jennyc` 作为实时可验证奖励环境，执行 **Compiler-in-the-Loop RLVR (GRPO)** 强化学习，产出 `Jenny-Coder` 专属模型。
* [ ] **Next (Stage 1 启动：`Jenny-Flow v0.2`)**：
  * 编写 Stage 1 实施计划 (`docs/plan/stage1_jenny_flow_plan.md`)，开发 `compiler/jenny-flow` 递归下降 AST 前端、16 字节内联 `AnyError` + Error Trace RingBuffer、线性控制流与 `B11_layered_gateway` 四层调用链基准，并为 Stage 1 结束后的本地大模型部署评测准备好 `llm_eval_harness.py`。
