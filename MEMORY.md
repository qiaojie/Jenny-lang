# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-10-18  
> **当前演进阶段**：**`v0.2-alpha1` (`Jenny-Std` Phase 1 + `Spindle` 白盒包管理 Phase 1–2) 已完成 ✅（全仓 31/31 模块编译通过、61/61 `@example`、20/20 故障变异拦截、14,720 次 `--fuzz v2` 含 `std` 容器 12,000 步有状态序列零泄漏）$\rightarrow$ 下一阶段目标：`v0.2-alpha2`（`std::{str, io, codec}` + `spindle semver-check`，详见 [`docs/roadmap/roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md)）**

---

## 1. 项目定位与核心设计决策档案 (Architectural Decisions Record)

### 1.1 品牌与工具链命名（已锁定）
* **语言全称 / 简称**：**Spinning Jenny** / **Jenny**
* **文件后缀**：
  * **`.jni`**：文学化架构蓝图文件（顶层为原生 Markdown，内嵌可折叠 ```` ```jenny ```` 形式化接口与契约块，由人类主读/主审）。
  * **`.jn`**：幕后实现代码文件（由 AI 自动生成维护，人类日常无需打开）。
* **核心工具链**：
  * 编译器主程序：`jenny` / `jennyc`（含 `jenny spec`, `jenny weave`, `jenny distill`, `jenny skeleton`, `jenny check --ai-json`）
  * 包管理器与构建器：`spindle`（项目配置文件：`Tapestry.toml`，位于 `compiler/spindle/spindle.py`）
  * 编译期元编程：`@spin`（白盒生成代码落盘目录：`.spun/<module>.spun.jn`）
  * 轻量级并发协程：`Fiber`（标准库模块：`std::fiber`）
  * 内容寻址构建缓存池：`.jenny-cache/`（默认硬上限 2GB，LRU 自动淘汰）

### 1.2 从 v1.0（人类视角草案）到 v2.0（AI 原生视角）的重大进化记录
1. **内存与参数传递模型重构（Module 01 v2.0）**：
   * **废弃**：全面废除了 `&T`、`&mut T`、`&self`、`&mut self`、`&*T`、`&^T` 以及 `view struct` 关键字（消除 LLM 隐式 Move 报错与符号套娃噪音）。
   * **确立**：
     * **三态存储**：`T`（栈值/自动推导的含切片视图）、`*T`（原生独占堆指针，支持 `*in(arena)`）、`^T`（托管共享句柄，64KB Block + 128B Line Immix GC / WasmGC `structref`）。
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
7. **白盒包管理与模块系统（Module 12，`Spindle` & `Tapestry.toml`）**：
   * 颠覆传统黑盒整包依赖模型，确立四大白盒范式：（1）**包级零信任效应沙箱**（`allow_effects` + `spindle audit`，静态拦截 `E0503`/`E0505` 权限越权）；（2）**按需可达子图裁剪**（`spindle build --entry` & `spindle context`，剔除包内无关模块并打包 `.jni` 蓝图）；（3）**基于契约证明的语义等价升级**（`spindle semver-check`）；（4）**接口即包的渐进式按需合成**（`spindle synthesize`）。

---

## 2. 仓库文档目录架构与研发 SOP (`ROADMAP.md` & `docs/`)

* **[`ROADMAP.md`](./ROADMAP.md)** & **[`docs/roadmap/`](./docs/roadmap/)**：全局版本演进路线图总索引（`v0.1 -> v1.0`）及分版本详细路线图档案（[`roadmap_v0.1.md`](./docs/roadmap/roadmap_v0.1.md) 已完成归档、[`roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md) 进行中）。
* **`docs/design/`**：核心架构宪章（`哲学与总纲.md`）、演进蓝图（`演进路线与最小验证集.md`）、跨语言生命期实证基线（[`对象生命期管理_AI跨语言痛点与实证基线.md`](./docs/design/对象生命期管理_AI跨语言痛点与实证基线.md)）与 `specs/00~12` 语言规范（含 [`12_package_management_and_module_system.md`](./docs/design/specs/12_package_management_and_module_system.md)）。
* **`docs/plan/`**：各阶段与模块开工前的开发计划文档（已完成：`stage0`~`stage4`、[`v0.2_alpha1_spindle_and_std_plan.md`](./docs/plan/v0.2_alpha1_spindle_and_std_plan.md)）。
* **`docs/log/`**：开发过程中的实时工程日志与决策记录（已记录：`stage0`~`stage4`、[`2026-10-18_v0.2_alpha1_execution_log.md`](./docs/log/2026-10-18_v0.2_alpha1_execution_log.md)）。
* **`docs/tests/`**：测试用例矩阵、基准评测数据与阶段准出验收记录（已通过：`stage0`~`stage4`、[`jenny_v1_retrospective_and_cross_lang_comparison.md`](./docs/tests/jenny_v1_retrospective_and_cross_lang_comparison.md)、[`v0.2_alpha1_std_and_spindle_report.md`](./docs/tests/v0.2_alpha1_std_and_spindle_report.md)）。
* **`docs/paper/`**：学术论文与同行审稿档案（已完成中英双版及审稿记录：[`spinning_jenny_paper_zh.md`](./docs/paper/spinning_jenny_paper_zh.md)、[`spinning_jenny_paper_en.md`](./docs/paper/spinning_jenny_paper_en.md)、[`spinning_jenny_paper_review.md`](./docs/paper/spinning_jenny_paper_review.md)、[`review_v2.md`](./docs/paper/review_v2.md)）。

---

## 3. 本地开发环境与可用工具链 (Local Environment)

* **操作系统**：Windows
* **本机硬件配置**：`13th Gen Intel Core i7-13700H (14C/20T)` + `32 GB DDR5 RAM` + `NVIDIA GeForce RTX 3050 4GB Laptop GPU` (`4096 MiB` VRAM, CUDA 13.4)
* **工作区路径**：`f:\projects\jenny`（内部开发仓库，当前分支：`develop`；开源整理输出目录：`f:\projects\jenny\public`）
* **已决定技术栈策略**：直接采用本地已安装的 **`Python 3.11 (uv)` + `LLVM clang.exe` (`-std=c11 -O3` C99/C11 原生代码生成后端)** 构建完整编译器、白盒包管理器 `spindle` 与评测实验室（`.jenny-cache/`）。
* **已安装可用工具路径**：
  * **Git**：`2.49.0.windows.1`
  * **C/C++ & LLVM 编译器**：`C:\Tools\LLVM\bin\clang.exe`、`C:\Tools\msys2\ucrt64\bin\gcc.exe`
  * **Python & 包管理**：Python `3.11.9` + `uv` (`C:\Users\QiaoJie\.local\bin\uv.exe`)
  * **本地大模型引擎 (Ollama)**：`C:\Users\QiaoJie\AppData\Local\Programs\Ollama\ollama.exe` (`v0.40.5`，监听 `http://127.0.0.1:11434`，已部署 `qwen2.5-coder:3b` Q4_K_M 100% GPU 驻留模型)
  * **Node.js**：`v24.15.0`

---

## 4. 当前进度与最新实证基线 (Current Roadmap Status & Empirical Baseline)

* [x] 完成顶层设计宪章（`docs/design/哲学与总纲.md`）与 00~12 全套 v2.0 规范文档（`docs/design/specs/`）。
* [x] **完成 `v0.1.0` (`Jenny-Proto` Stage 0~4) 25 模块微基准、C99 原生后端、3B 模型自愈实验与中英文开源整理 (`public/`)**（已打 Tag `v0.1.0` 及 `release/v0.1.0` 分支）。
* [x] **完成 `v0.2-alpha1` (`Jenny-Std` Phase 1 + `Spindle` 白盒包管理 Phase 1–2) 闭环实施与准出验收**（详见 [`docs/tests/v0.2_alpha1_std_and_spindle_report.md`](./docs/tests/v0.2_alpha1_std_and_spindle_report.md)）：
  * **白盒包管理器 `Spindle` (`compiler/spindle/spindle.py`)**：支持 `Tapestry.toml` 与 `pkg.jni` 解析、`spindle audit` 毫秒级零信任效应审计、包级 `allow_effects` 供应链权限防火墙（`E0501`~`E0505` **5/5 (100%)** 变异拦截）、`spindle context` 按需可达子图裁剪（对 `std::collections::vec` 裁剪 66.7% 无关模块，上下文体积压缩 **81.08%**）与跨文件 `.jni` C99 头文件防火墙（修改上游 `std::mem::raw_buf.jn` 时下游 4 个容器模块重检数为 **0**）；
  * **64KB Block + 128B Line Immix 回收器与 `JnRawBuf` 原生连续堆缓冲区 (`jenny_rt.h`)**：彻底移除 1,024 槽位限制，实现 64KB `JnImmixBlock` 与 512-Line 位图回收及动态 `realloc` 缓冲区原语；
  * **`std::mem` (`raw_buf`, `arena`) 与 `std::collections` (`vec`, `vec_deque`, `hash_map`, `lru_cache`) 六大标准库模块**：对标 Rust `alloc`/`std` 实现，实测 $\text{TCR}_{\text{impl}} = 0.4919$（节省 **50.8%** 实现 Token）、$\text{ECC}_{\text{self}} = 67.62\%$，全仓 **31/31 模块、61/61 `@example`、14,720 次 `--fuzz v2` 调用（含 12,000 步有状态容器序列压测）** 100% 零泄漏通过。


