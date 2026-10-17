# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-10-17  
> **当前演进阶段**：**Stage 1 (`Jenny-Flow v0.2`) & Phase 1 (`PL-LLM Track` 本地 Ollama `qwen2.5-coder:3b` 实测) 双轨全部完成 ✅** $\rightarrow$ **待启动 Stage 2 (`Jenny-Mem v0.3` 双轨内存与三态参数静态检查器)**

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
* **`docs/plan/`**：各阶段与模块开工前的开发计划文档（已完成：[`stage0_jenny_nano_plan.md`](./docs/plan/stage0_jenny_nano_plan.md)、[`stage0_seed10_expansion_plan.md`](./docs/plan/stage0_seed10_expansion_plan.md)、[`stage1_jenny_flow_plan.md`](./docs/plan/stage1_jenny_flow_plan.md)、[`phase1_local_llm_eval_plan.md`](./docs/plan/phase1_local_llm_eval_plan.md)）。
* **`docs/log/`**：开发过程中的实时工程日志与决策记录（已记录：[`2026-10-17_stage0_kickoff.md`](./docs/log/2026-10-17_stage0_kickoff.md)、[`2026-10-17_stage0_execution_log.md`](./docs/log/2026-10-17_stage0_execution_log.md)、[`2026-10-17_stage1_execution_log.md`](./docs/log/2026-10-17_stage1_execution_log.md)、[`2026-10-17_phase1_local_llm_eval_log.md`](./docs/log/2026-10-17_phase1_local_llm_eval_log.md)）。
* **`docs/tests/`**：测试用例矩阵、基准评测数据与阶段准出验收记录（已通过：[`stage0_acceptance_criteria.md`](./docs/tests/stage0_acceptance_criteria.md)、[`stage1_acceptance_criteria.md`](./docs/tests/stage1_acceptance_criteria.md)、[`phase1_local_llm_eval_report.md`](./docs/tests/phase1_local_llm_eval_report.md)）。

---

## 3. 本地开发环境与可用工具链 (Local Environment)

* **操作系统**：Windows
* **本机硬件配置**：`13th Gen Intel Core i7-13700H (14C/20T)` + `32 GB DDR5 RAM` + `NVIDIA GeForce RTX 3050 4GB Laptop GPU` (`4096 MiB` VRAM, CUDA 13.4)
* **工作区路径**：`f:\projects\jenny`
* **已决定技术栈策略**：**暂不安装 Rust**，直接采用本地已安装的 **`Python 3.11 (uv)` + `LLVM clang.exe` (C99 后端)** 极速构建 Stage 0~2 原型验证器与评测实验室，未来直接迈向 Jenny 语言自举（Self-Hosting）。
* **已安装可用工具路径**：
  * **Git**：`2.49.0.windows.1`
  * **C/C++ & LLVM 编译器**：`C:\Tools\LLVM\bin\clang.exe`、`C:\Tools\msys2\ucrt64\bin\gcc.exe`
  * **Python & 包管理**：Python `3.11.9` + `uv` (`C:\Users\QiaoJie\.local\bin\uv.exe`)
  * **本地大模型引擎 (Ollama)**：`C:\Users\QiaoJie\AppData\Local\Programs\Ollama\ollama.exe` (`v0.40.5`，监听 `http://127.0.0.1:11434`，已部署 `qwen2.5-coder:3b` Q4_K_M 100% GPU 驻留模型)
  * **Node.js**：`v24.15.0`

---

## 4. 当前进度与最新实证基线 (Current Roadmap Status & Empirical Baseline)

* [x] 完成顶层设计宪章（`docs/design/哲学与总纲.md`）与 00~11 全套 v2.0 规范文档（`docs/design/specs/`）。
* [x] 制定五阶渐进演进方案与双轨路线图（[`ROADMAP.md`](./ROADMAP.md) & [`docs/design/演进路线与最小验证集.md`](./docs/design/演进路线与最小验证集.md)）。
* [x] **完成 Stage 0 (`Jenny-Nano v0.1`) 及 `Jenny-Seed-10` 全量 10 大基准题（`B01` ~ `B10`）闭环实施与准出验收**（详见 [`docs/tests/stage0_acceptance_criteria.md`](./docs/tests/stage0_acceptance_criteria.md)）。
* [x] **完成 Stage 1 (`Jenny-Flow v0.2`) 三层错误截断、线性控制流与 LLM 自愈评测台闭环验收**（详见 [`docs/tests/stage1_acceptance_criteria.md`](./docs/tests/stage1_acceptance_criteria.md)）：
  * **C99 零成本运行时 (`compiler/jenny-flow/jenny_rt.h`)**：通过 `_Static_assert(sizeof(JnAnyError) == 16)` 严格验证 **16 字节双寄存器内联 `AnyError`**（$\le 8$B 负载 100% 零堆分配）与 16 槽位线程局部 **Error Trace RingBuffer**（支持 `trace_depth()` 查询）；
  * **`jenny-flow` 编译器 (`compiler/jenny-flow/jenny_flow.py`)**：支持管道 `|>`、具名参数 `key: val`、可空类型 `T?`/`??`、`catch err { ... }`、`guard cond else Err` 简写、多分支 `if/else` 值表达式、同名字段初始化简写、`jenny skeleton` 骨架生成，以及 `--ai-json` 结构化修复建议输出（`E0101` ~ `E0108`，含静态契约路径检查 `E0108_MISSING_ENSURES_FIELD_MUTATION`）；
  * **全集 12 题 (`B01` ~ `B12`) Token 经济学与编译验证**：总体 **`TCR = 0.7286`**（节省 **27.14%** Token），4 层调用链 **`B11` `TCR = 0.5288`**（节省 **47.12%** Token），**`ECC = 74.30%`**，**`23/23` (`100%`) `@example` 沙箱测试**与 **`13/13` (`100%`) 变异拦截**全部通过。
* [x] **完成 Phase 1 (`PL-LLM Track`) 本地 Ollama `qwen2.5-coder:3b` 真实盲写生成与 `--ai-json` 自愈评测**（详见 [`docs/tests/phase1_local_llm_eval_report.md`](./docs/tests/phase1_local_llm_eval_report.md)）：
  * 在 Zero-Fine-Tuning（纯 In-Context `391` Token 语法卡 + `.jni` 蓝图 + `jenny skeleton`）条件下，本地 3B 模型在 6 个代表性基准（`B01`, `B05`, `B06`, `B07`, `B11`, `B12`）上实现 **`Pass@1 = 66.67%` (`4/6`)**、**`Heal@2 = 100.0%` (`6/6`)**；
  * **真实报错热力图核心发现**：`&self` / `&mut T` 引用符号幻觉率为 **`0.0%`**；最高频负迁移为 `E0102_FORBIDDEN_LET_BINDING` (`33.3%`) 与 `W0103_TOLERANT_TRAILING_SEMICOLON` (`33.3%`)；新增的静态契约路径检查 `E0108_MISSING_ENSURES_FIELD_MUTATION` 成功指导 3B 模型在 Round 2 修复多分支提前返回导致的状态漏更新 Bug。
* [x] **完成 VS Code / Antigravity 插件 (`tools/vscode-jenny`) 与 LSP 服务端 (`jenny-lsp`) 部署验收**（详见 [`docs/tests/vscode_jenny_extension_report.md`](./docs/tests/vscode_jenny_extension_report.md)）：
  * 工作区 `.vscode/settings.json` 与扩展默认关联将 `*.jni` 映射为 `markdown`、`*.jn` 映射为 `jenny`，原生支持 Markdown 预览与大纲；
  * 通过 TextMate 语法注入 (`L:text.html.markdown`) 实现 `.jni` 与 `.md` 内 ```` ```jenny ```` 围栏块及 `.jn` 源码完整高亮（含 `&self`/`let` 违规语法警示）；
  * 内置实时诊断（毫秒级 `--check-file` 桥接 `E0101`~`E0108`）、CodeLens（一键运行 `@example` 沙箱测试、生成 `.jn` 骨架、打开蓝图预览）以及标准 JSON-RPC 2.0 `jenny_lsp.py` 服务端，并已同步安装至本机 `.vscode` 与 `.antigravity*` 扩展目录。
* [x] **建立 Stage 2 对象生命期跨语言（C/C++、Rust、Go vs Jenny）理论与实证基线文档**（详见 [`docs/design/对象生命期管理_AI跨语言痛点与实证基线.md`](./docs/design/对象生命期管理_AI跨语言痛点与实证基线.md)）。
* [ ] **Next（推进 Stage 2 `Jenny-Mem v0.3`）**：
  * 编写 `docs/plan/stage2_jenny_mem_plan.md`，实现双轨堆内存（`*T` / `*in(arena)` / `^T`）、三态参数模式静态检查器（`x: T` / `mut` / `own`）与 `Mem-Bench-5`（`B13` ~ `B17`）借用检查器对比实验。
