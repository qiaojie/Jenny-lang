# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-10-17  
> **当前演进阶段**：**`v0.1` (`Jenny-Proto v0.1.0`) 原型阶段全部完成 ✅（含内部 Stage 0~4 五步演进、25/25 单文件微基准 `B01`~`B25` C99 原生编译、`49/49 @example`、`26/26` 故障回归、`2,480` 次 `--fuzz` 调用与本地 3B 模型 18 题 `Heal@2 = 100%`）$\rightarrow$ 下一阶段目标：`v0.2` (`Jenny-Std`：以构建 `std` 标准库为真实战场并全面对标 Rust `std`，详见 [`docs/roadmap/roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md))**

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
     * **三轨闭包生命期（Three-Track Closure Lifetimes）**：废除 Rust `Fn` / `FnMut` / `FnOnce` trait 分裂，将闭包环境与三态存储正交对齐——默认栈绑定借用视图闭包 `fn(A) -> R`（零堆分配、禁止逃逸 `E0205`）、独占原生堆闭包 `*fn[own ...](A) -> R`（确定性级联析构 `jn_box_fn_drop`、强制显式捕获清单 `E0206`）、托管共享 GC 闭包 `^fn(A) -> R`（`AllocGC` 效应追踪、Immix 句柄管理）。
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
   * 以五大指标（TCR, ECC, $\text{Pass}@1/\text{Heal}@k$, SHR, HCS）和编译器内嵌可验证奖励强化学习（Compiler-in-the-Loop RLVR）驱动语言按版本号（`v0.1` $\rightarrow$ `v0.2` $\rightarrow$ `v1.0`）渐进演进。

---

## 2. 仓库文档目录架构与研发 SOP (`ROADMAP.md` & `docs/`)

* **[`ROADMAP.md`](./ROADMAP.md)** & **[`docs/roadmap/`](./docs/roadmap/)**：全局版本演进路线图总索引（`v0.1 -> v1.0`）及分版本详细路线图档案（[`roadmap_v0.1.md`](./docs/roadmap/roadmap_v0.1.md) 已完成归档、[`roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md) 下一版本规划）。
* **`docs/design/`**：核心架构宪章（`哲学与总纲.md`）、演进蓝图（`演进路线与最小验证集.md`）、跨语言生命期实证基线（[`对象生命期管理_AI跨语言痛点与实证基线.md`](./docs/design/对象生命期管理_AI跨语言痛点与实证基线.md)）与 `specs/00~11` 语言规范。
* **`docs/plan/`**：各阶段与模块开工前的开发计划文档（已完成：[`stage0_jenny_nano_plan.md`](./docs/plan/stage0_jenny_nano_plan.md)、[`stage0_seed10_expansion_plan.md`](./docs/plan/stage0_seed10_expansion_plan.md)、[`stage1_jenny_flow_plan.md`](./docs/plan/stage1_jenny_flow_plan.md)、[`phase1_local_llm_eval_plan.md`](./docs/plan/phase1_local_llm_eval_plan.md)、[`stage2_jenny_mem_plan.md`](./docs/plan/stage2_jenny_mem_plan.md)、[`stage3_jenny_spin_plan.md`](./docs/plan/stage3_jenny_spin_plan.md)、[`stage4_jenny_native_plan.md`](./docs/plan/stage4_jenny_native_plan.md)、[`stage4_closure_lifetimes_plan.md`](./docs/plan/stage4_closure_lifetimes_plan.md)、[`jenny_paper_outline.md`](./docs/plan/jenny_paper_outline.md)）。
* **`docs/log/`**：开发过程中的实时工程日志与决策记录（已记录：[`2026-10-17_stage0_kickoff.md`](./docs/log/2026-10-17_stage0_kickoff.md)、[`2026-10-17_stage0_execution_log.md`](./docs/log/2026-10-17_stage0_execution_log.md)、[`2026-10-17_stage1_execution_log.md`](./docs/log/2026-10-17_stage1_execution_log.md)、[`2026-10-17_phase1_local_llm_eval_log.md`](./docs/log/2026-10-17_phase1_local_llm_eval_log.md)、[`2026-10-17_stage2_execution_log.md`](./docs/log/2026-10-17_stage2_execution_log.md)、[`2026-10-17_stage3_execution_log.md`](./docs/log/2026-10-17_stage3_execution_log.md)、[`2026-10-17_stage4_execution_log.md`](./docs/log/2026-10-17_stage4_execution_log.md)）。
* **`docs/tests/`**：测试用例矩阵、基准评测数据与阶段准出验收记录（已通过：[`stage0_acceptance_criteria.md`](./docs/tests/stage0_acceptance_criteria.md)、[`stage1_acceptance_criteria.md`](./docs/tests/stage1_acceptance_criteria.md)、[`phase1_local_llm_eval_report.md`](./docs/tests/phase1_local_llm_eval_report.md)、[`vscode_jenny_extension_report.md`](./docs/tests/vscode_jenny_extension_report.md)、[`stage2_acceptance_criteria.md`](./docs/tests/stage2_acceptance_criteria.md)、[`stage3_acceptance_criteria.md`](./docs/tests/stage3_acceptance_criteria.md)、[`stage4_acceptance_criteria.md`](./docs/tests/stage4_acceptance_criteria.md)、[`jenny_v1_retrospective_and_cross_lang_comparison.md`](./docs/tests/jenny_v1_retrospective_and_cross_lang_comparison.md)）。
* **`docs/paper/`**：学术论文与同行审稿档案（已完成中英双版及审稿记录：[`spinning_jenny_paper_zh.md`](./docs/paper/spinning_jenny_paper_zh.md)、[`spinning_jenny_paper_en.md`](./docs/paper/spinning_jenny_paper_en.md)、[`spinning_jenny_paper_review.md`](./docs/paper/spinning_jenny_paper_review.md)、[`review_v2.md`](./docs/paper/review_v2.md)）。

---

## 3. 本地开发环境与可用工具链 (Local Environment)

* **操作系统**：Windows
* **本机硬件配置**：`13th Gen Intel Core i7-13700H (14C/20T)` + `32 GB DDR5 RAM` + `NVIDIA GeForce RTX 3050 4GB Laptop GPU` (`4096 MiB` VRAM, CUDA 13.4)
* **工作区路径**：`f:\projects\jenny`
* **已决定技术栈策略**：直接采用本地已安装的 **`Python 3.11 (uv)` + `LLVM clang.exe` (`-std=c11 -O3` C99/C11 原生代码生成后端)** 构建 Stage 0~4 完整编译器与评测实验室（`.jenny-cache/`），未来平滑支持 WasmGC 与自举（Self-Hosting）。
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
* [x] **完成 Stage 1 (`Jenny-Flow v0.2`) 三层错误截断、线性控制流与 LLM 自愈评测台闭环验收**（详见 [`docs/tests/stage1_acceptance_criteria.md`](./docs/tests/stage1_acceptance_criteria.md)）。
* [x] **完成 Phase 1 (`PL-LLM Track`) 本地 Ollama `qwen2.5-coder:3b` 真实盲写生成与 `--ai-json` 自愈评测**（详见 [`docs/tests/phase1_local_llm_eval_report.md`](./docs/tests/phase1_local_llm_eval_report.md)）。
* [x] **完成 VS Code / Antigravity 插件 (`tools/vscode-jenny`) 与 LSP 服务端 (`jenny-lsp`) 部署验收**（详见 [`docs/tests/vscode_jenny_extension_report.md`](./docs/tests/vscode_jenny_extension_report.md)）。
* [x] **完成 Stage 2 (`Jenny-Mem v0.3`) 双轨内存、三态参数静态借用检查与 `Mem-Bench-5` (`B13` ~ `B17`) 跨语言实证验收**（详见 [`docs/tests/stage2_acceptance_criteria.md`](./docs/tests/stage2_acceptance_criteria.md) & [`docs/design/对象生命期管理_AI跨语言痛点与实证基线.md`](./docs/design/对象生命期管理_AI跨语言痛点与实证基线.md)）。
* [x] **完成 Stage 3 (`Jenny-Spin v0.4`) 零样板多态委托、`@spin` 白盒元编程与 `Spin-Bench-4` (`B18` ~ `B21`) 极限压缩实证验收**（详见 [`docs/tests/stage3_acceptance_criteria.md`](./docs/tests/stage3_acceptance_criteria.md)）。
* [x] **完成 Stage 4 (`Jenny-Native v1.0`) C99 原生后端、`.jni` ABI 编译防火墙、零胶水 C FFI 互操作、三轨闭包生命期（`B25`）与 `FullStack-App-3` (`B22` ~ `B25`) 全栈收官验收**（详见 [`docs/tests/stage4_acceptance_criteria.md`](./docs/tests/stage4_acceptance_criteria.md)）：
  * **AST $\rightarrow$ C99 原生后端（含 Lambda Lifting 闭包降级）与 `JN_RESTRICT` 优化**：全量 **25/25 个模块 (`B01`~`B25`)** 100% 降级为 `.jenny-cache/c99/<module>.c` 并由 `clang -std=c11 -O3` 编译为原生机器码 `.jenny-cache/bin/<module>.exe`，**`51/51 (100%)` `@example` 沙箱测试全部通过**；
  * **三轨闭包生命期（`fn` / `*fn[own ...]` / `^fn`）与级联析构**：在 `B25_closure_lifetimes` 中完整实现栈绑定闭包（0 堆分配）、独占原生堆闭包（`jn_box_fn_drop` 自动触发 `_jn_closure_drop_<id>` 级联释放内部独占 `*T` 成员）与托管共享 GC 闭包（`jn_gc_alloc`），静态拦截 `E0205_STACK_CLOSURE_ESCAPE` 与 `E0206_CLOSURE_MISSING_OWN_CAPTURE`；
  * **`.jni` ABI 编译防火墙与 `.jenny-cache/` 有界 CAS 缓存**：实测热缓存命中率 **`25/25 (100%)`**（增量构建耗时 **`0.0 ms`**），修改 `.jn` 实现且 `.jni` 不变时 `jni_abi_hash` 保持恒定（下游模块重检数为 `0`），25 个模块全部原生二进制总计仅 **`3.52 MB`**；
  * **零胶水 C FFI 互操作与全阶段 `15/15` 变异拦截**：支持 `import c "header.h" as alias`、`@repr(C)` 与显式 `.as_raw_ptr()`，静态拦截 `E0401`~`E0403` 及闭包生命期错误 `E0205`~`E0206`（Stage 1~4 累计 **`15/15 (100%)`** 变异全部拦截）；
  * **25 模块全局 Token 经济学与 3B 模型 `100% Heal@2` 收官**：全集 25 题总体 **`TCR = 0.6594`**、实现层 **$\text{TCR}_{\text{impl}} = 0.2121$**（节省 **78.8%** 实现 Token）、蓝图上下文节省率 **`ECC = +65.43%` (`2.89x` 扩容)**；本地 `qwen2.5-coder:3b` 在 Stage 4 达成 **`Heal@2 = 100.0% (3/3)`**，零 C FFI 裸指针幻觉。


