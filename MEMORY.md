# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-10-19  
> **当前演进阶段**：**`v0.2-beta4` / `v0.3` (Wave 4: Layer 3 宿主 OS 五大子域 `time`, `fs`, `env`, `process`, `net` 与并发双域 `thread`, `fiber` Stage 1 + Stage 2 全量落地，全库 21 大子域、64 个模块的 Stage 1 [`576/576 = 100%`] 与 Stage 2 [`354/354 = 100%`] 100% 建齐，达 `930 / 1,176` APIs [`79.08%`]) 已完成 ✅（全仓 89/89 模块编译通过、1,332 条形式化契约、零内存泄漏通过 46,059 次 `--fuzz v2`）$\rightarrow$ 下一阶段目标：`v0.4` / `v1.0` (Wave 5: 全库 Stage 3 + Stage 4 剩余 `246` 个 API 冲刺 `1,176 / 1,176 = 100%` + WasmGC/Dylib & 自举核心模块，详见 [`docs/plan/spec_compiler_std_coevolution_plan.md`](./docs/plan/spec_compiler_std_coevolution_plan.md))**


---

## 1. 项目定位与核心设计决策档案 (Architectural Decisions Record)

### 1.1 品牌与工具链命名（已锁定）
* **语言全称 / 简称**：**Spinning Jenny** / **Jenny**
* **文件后缀**：
  * **`.jni`**：文学化架构蓝图文件（顶层为原生 Markdown，内嵌可折叠 ```` ```jenny ```` 形式化接口与契约块，由人类主读/主审）。
  * **`.jn`**：幕后实现代码文件（由 AI 自动生成维护，人类日常无需打开）。
* **核心工具链**：
  * 编译器主程序：`jenny` / `jennyc`（含 `jenny spec`, `jenny weave`, `jenny distill`, `jenny skeleton`, `jenny check --ai-json`）
  * 包管理器与构建器：`spindle`（项目配置文件：`Tapestry.toml`、双哈希锁文件：`Tapestry.lock`，位于 `compiler/spindle/spindle.py`）
  * 编译期元编程：`@spin`（白盒生成代码落盘目录：`.spun/<module>.spun.jn`）
  * 轻量级并发协程：`Fiber`（标准库模块：`std::fiber`）
  * 内容寻址构建缓存池：`.jenny-cache/`（默认硬上限 2GB，LRU 自动淘汰）

### 1.2 从 v1.0（人类视角草案）到 v2.0（AI 原生视角）的重大进化记录
1. **内存与参数传递模型重构（Module 01 & Module 02 v2.0）**：
   * **废弃**：全面废除了 `&T`、`&mut T`、`&self`、`&mut self`、`&*T`、`&^T` 以及 `view struct` 关键字（消除 LLM 隐式 Move 报错与符号套娃噪音）。
   * **确立**：
     * **三态存储**：`T`（栈值/自动推导的含切片视图）、`*T`（原生独占堆指针，支持 `*in(arena)`）、`^T`（托管共享句柄，64KB Block + 128B Line Immix GC / WasmGC `structref`）。
     * **三态参数意图**：**默认无前缀 `x: T` 即为只读借用**（调用后原变量 100% 继续有效，绝不意外 Move）；原地修改标 **`mut x: T`**；移交所有权标 **`own x: T`**。
     * **三轨闭包生命期（Three-Track Closure Lifetimes）**：废除 Rust `Fn` / `FnMut` / `FnOnce` trait 分裂，将闭包环境与三态存储正交对齐——默认栈绑定借用视图闭包 `fn(A) -> R`（零堆分配、禁止逃逸 `E0205`）、独占原生堆闭包 `*fn[own ...](A) -> R`（确定性级联析构 `jn_box_fn_drop`、强制显式捕获清单 `E0206`）、托管共享 GC 闭包 `^fn(A) -> R`（`AllocGC` 副作用追踪、Immix 句柄管理）。
     * **双层原生字符串与 AI 原生三层格式化体系 (`str` + `String` + `std::str::fmt`)**：区分 16 字节零拷贝借用视图切片 `str` (`jn_str`) 与 24 字节不可变值类型 `String` (`JnString`，$\le 22$ 字节栈内联 SSO 零堆分配，$> 22$ 字节 Immix 托管共享）；在 `std::str::fmt` 中摒弃人类导向的 `"%d"` / `"{:?}"` 格式串子语言与虚表分发，零编译器黑魔法构建白盒三层架构：（1）**受 `Formattable` 特征约束的过程式 `@spin` 变参纯函数 `format(...args: Formattable) -> String` 与 `format_with(culture: Culture, ...args: Formattable) -> String`**，在函数入口静态拦截未实现 `Formattable` 的非法实参（`E0309_VARIADIC_TRAIT_BOUND_UNSATISFIED`），在函数体内显式通过 `FmtBuffer.in_arena(512)!` 分配临时 `Arena` 缓冲、通过过程式 `@spin for arg in args` 与 `@spin if arg is ...` 静态展开参数包（原语走内联快速路径，自定义领域类型如 `KvTag` 走 `arg.fmt_into(mut fb, culture)!` 静态分派）、冻结为 24B SSO `String` 后调用 `fb.drop_fmt()` 立即回收 `Arena`（单态化代码落盘至 `.spun/std_str_fmt.spun.jn`，全程 0 动态堆分配）；（2）**元组化强类型格式描述符 `(arg, FmtSpec)` / `(arg, FmtSpec, param)` 与 `Culture` 区域枚举**（由 `FmtBuffer.put_spec` 在 Jenny 侧显式分派）；（3）**支持 `Arena` 分配的底层 `FmtBuffer.in_arena(cap)`**。
2. **三层渐进式错误截断体系、一等 `pub error` 关键字与 `std::core` 语言原语白盒底座（Module 02 & Module 05 v2.0）**：
   * **一等 `pub error` 具名错误关键字与 `pub enum` 职责解耦**：普通 `pub enum` 专用于纯数据/状态和类型（连续序号 `0, 1, 2...` 跳转表优化），具名错误强制使用专属关键字 **`pub error XxxError { ... }`**（`T ! E`、`requires ... else ...` 与 `raise` 静态仅接受 `error` 类型或 `AnyError`）。
   * **跨模块零名字冲突、16 字节同构值级多态（Tag-Indexed Value Polymorphism）与三阶载荷优化（SPO）**：全限定符号路径 `<pkg>::<mod>::<ErrorName>` 隔离命名空间；运行期判别式统一采用 `(fnv1a_32("pkg::mod::ErrorName") << 32) | fnv1a_32("VariantName")`，由 `Spindle` 全图静态校验零碰撞；所有具名 `pub error` 与顶层 `AnyError` 共享完全相同的 16 字节双寄存器 ABI `{ code: u64, payload: i64 }`（使 `T ! E -> T!` 向上转型为 0 指令 No-op）；源码层错误变体参数绝不限于 8 字节，编译器自动执行**三阶小载荷优化（SPO）**——Tier-1（$\le 8\text{B}$，占 95%+）直接位域打包进 `payload: i64` 寄存器、Tier-2（$9 \sim 64\text{B}$，如含 `String`/`str`）存入 Fiber-Local 256B `ErrorPayloadScratch` 暂存槽（0 `malloc`）、Tier-3（$> 64\text{B}$）存入 `^PayloadStruct`；自动为所有 `pub error` 与 `AnyError` 合成 `std::core::error::Error` 与 `std::str::fmt::FmtInto`（内置 `.format()` 与 `.format_with_trace(trace)`，冷路径按 `code` 查 `.rodata` `__jn_error_registry` 多态解包格式化，并支持在 `impl XxxError` 中覆写 `fmt_into` 定制文案）。
   * **三层错误截断与 Fiber-Local 零分配因果调用栈追踪 (`ErrorTrace` Causal Continuation Callstack)**：底层精确值错误 `T ! E` $\rightarrow$ 抽象接口/领域层混合截断 **`T ! (BizError | AnyError)`** $\rightarrow$ 顶层全截断简写 **`T!`**（16 字节双寄存器内联 `AnyError { code: u64, payload: i64 }`，支持 `if err is SpecificError` 动态还原）；具名错误 `E` 与 `AnyError` 在 `raise` / `?` / `.await?` / `spawn` 传播时统一写入 **Fiber-Local** 16 槽位环形缓冲 `ErrorTrace`（每帧 8 字节范式化位域 **`[fn_sym_id:32 | frame_kind:2 | await_state:10 | line_no:20]`**，将 `module_id` 与泛型/`@spin` 实参签名收敛至 `.rodata` `__jn_fn_symtab[fn_sym_id]`，支持 42.9 亿个函数/模板实例与单函数 1,023 个 `.await` 状态点，区分 `SYNC_RAISE`、`SYNC_PROP`、`AWAIT_PROP` 与跨纤程 `SPAWN_JOIN` `stitch_from_child`），零堆分配解决异步 Continuation 状态机物理栈丢失难题。
   * **`std::core` 七大语言原语白盒底座与 16 字节受控动态类型 `Any`**：拒绝编译器黑盒魔法，将 `Option<T>`（`T?` 三层可空架构：前端语法糖 + `std::core::option` 白盒契约 + 后端 8 字节空位优化）、`Result<T, E>`（`T ! E`）、`Error` / `ErrorTrace`（`std::core::error`）、`Pair`/`Triple`/`Tuple<...Ts>`（`std::core::tuple`，内置字典序比较 `lex_cmp` 与复合键哈希 `hash_combine`）、`Range`（`a..b` / `a..=b`）、`Ordering` / `Eq` / `Ord` / `Hash`（`std::core::cmp`）、以及 16 字节免装箱受控动态类型 `std::core::any::Any`（内联标量 + `AnyKind.Extern` 宿主句柄，桥接 Python `PyObject*` / JS / Wasm `externref` / 动态 JSON，强制 `is` 或 `.as_xxx()?` 契约窄化）全部纳入 `std/core/` 白盒蓝图体系。
3. **免 `Pin` 延续体状态机与 `std::fiber` 铁三角结构化并发体系（Module 07 v2.0）**：
   * **免 `Pin` 可重定位 Continuation 状态机降级（Pin-Free Relocatable Lowering）**：得益于 Jenny v2.0 禁止 `&x` 局部栈变量取址，任何带 `effects [Async]` 与 `.await` 的函数在编译期自动降级为 100% 位置无关（Relocatable）的扁平帧结构 `<Fn>_Frame` 与推进函数 `<Fn>_step(mut frame, action)`，彻底消灭 Rust `Pin<&mut Self>` / `Unpin` 与 C++20 协程每次调用的隐式堆分配，并支持按 `__state` 精确回收资源的 `ACTION_CANCEL`。
   * **`std::fiber::task` 并发铁三角（`SyncContext` + `CompletionCell` + `FiberScope` & `CancelToken`）**：
     * **`SyncContext`（四大显式调度上下文）**：`ThreadPinned`（UI/Wasm 单线程绑定）、`StrandSerial`（逻辑串行队列，`invariant active_running <= 1`，允许多个 Fiber 无锁安全共享可写 `^T` 托管图）、`WorkStealing`（多线程池，静态强制跨任务载荷满足 `Send`）与 `DeterministicSim`（虚拟时钟沙箱，支撑 `@example` 100% 可复现并发契约验证），并通过 `drain_ready` / `block_on` 原地事件泵根除 C# `ConfigureAwait(false)` 死锁陷阱；
     * **`CompletionCell<T ! E>`（一次性主动异步事件完成槽）**：三态单调状态机 `Pending -> ResolvedOk | ResolvedErr | Abandoned`，供外部 I/O、定时器或 RPC 回调通过 `complete_ok` / `complete_err` / 幂等 `try_complete_ok` 主动回填结果并自动唤醒挂起帧投递回原 `SyncContext`，且在未完成即销毁时触发 RAII `abandon` 自动保护，彻底杜绝悬挂死等（Forever-Hang）；
     * **`FiberScope` & `CancelToken`（结构化并发保育院）**：严格遵守霍尔不变量 `invariant total_spawned == active_count + completed_count + failed_count + cancelled_count` 与退出后置条件 `ensures active_count == 0`（提供 `join_all` 失败快速级联取消、`race_first` 首胜自动取消其余任务、`settle_all` 全量汇总），使子任务可直接零拷贝共享父栈切片，无需 `'static` 或 `Arc` 包装；配套 `std::fiber::{channel, sync, parallel}` 四大并发子模块。
4. **文学化契约蓝图与三步渐进式纺纱（Module 09）**：
   * `.jni` 顶层为纯自由文本 Markdown（编译器不干涉正文），仅解析 ```` ```jenny ```` 块。
   * 内置四大契约原语：`requires ... else Error`（自动织入函数入口免手写校验）、`ensures (result / old)`、`invariant`、`@example`（编译期 Meta-VM 即时沙箱验收）。
5. **Token 经济学与反上下文爆炸（Module 04, 06, 07）**：
   * 纯数据 `struct`/`enum` 默认自动合成 `==`、`!=`、`.hash()`、`.to_debug_str()`；
   * 无损同符号数值拓宽自动放行；支持调用处具名参数 `key: val`；
   * 引入 `delegate Trait to self.field` 零样板组合委托；
   * 支持受约束变长参数包 `...args: Trait` 与过程式 `@spin for` / `@spin if` 模板展开（取代声明式类型推导体操），以及参数化 `@apply(...)` 与块级声明式领域 DSL `@spin dsl { ... }`，配合 `jenny distill` 反向提炼重复代码；
   * 结构化并发提供一行式 `fiber::all(t1, t2).await?` 与 `fiber::race(t1, t2).await?`。
6. **极速增量构建、四级调试符号与零符号防逆向架构（Module 10）**：
   * 汲取 Rust `target/` 膨胀与 Go `.gopclntab` 易被逆向的教训：建立 `.jni` 蓝图编译防火墙（只改 `.jn` 下游零重编）、Debug 默认字典传递多态 vs Release 单态化、**双轨调试与四级开关（`Level 0: --debug-info=none` 100% 剔除运行期 `.rodata` 与 DWARF 明文符号防逆向 + `--symbol-salt` 盐值混淆 + `<app>.jnsym` 离线 `spindle symbolicate` 还原、`Level 1: line-tables` 默认轻量行号表、`Level 2: split .dwo` 链接器零拷贝 + `.jni`/`.jn`/`.spun.jn` 三源 `#line` 映射 + Continuation `<Fn>_Frame` 跨挂起点变量定位、`Level 3: full`）**、以及 2GB 定额 LRU 内容寻址缓存。
7. **PL-LLM 联合实证演进体系（Module 11）**：
   * 以五大指标（TCR, ECC, $\text{Pass}@1/\text{Heal}@k$, SHR, HCS）和编译器内嵌可验证奖励强化学习（Compiler-in-the-Loop RLVR）驱动语言按版本号（`v0.1` $\rightarrow$ `v0.2` $\rightarrow$ `v1.0`）渐进演进。
8. **白盒包管理与 C 库白盒蓝图桥接（Module 08 & Module 12，`Spindle` & `Tapestry.toml`）**：
   * 颠覆传统黑盒整包依赖模型与黑盒 C 头文件直导（禁止业务模块直接 `import c "header.h"`），全面落地五大白盒范式：（1）**包级零信任副作用沙箱与 Layer-0 运行时原语白盒化**（`allow_effects` + `std::rt::intrinsics` 蓝图契约 + `spindle audit`，静态拦截 `E0501`–`E0505` 及未声明运行时直调 `E0510`）；（2）**外部 C 库白盒蓝图生成与 1:1 C ABI 内存布局**（`spindle bindgen-c` + `std::ffi::c_abi`，原生支持 `@repr(C) struct` 位域 `@bits(N)`、`@repr(C) union` 共享内存视图与 `@extern_c("c_symbol")` 契约绑定，1:1 对齐 C99 `sizeof` 布局并自动合成位宽不变式）；（3）**按需可达子图裁剪**（`spindle build --entry` & `spindle context`，剔除包内无关模块达 `80.00%` 并打包 `.jni` 蓝图）；（4）**基于契约证明的语义等价升级**（`Tapestry.lock` 双哈希锁定 + `spindle semver-check` 静态与差分拦截 `E0506`–`E0509`）；（5）**接口即包的渐进式按需合成**（`spindle synthesize` 从 `.jni` 契约直接合成 `.jn` 实现）。

---

## 2. 仓库文档目录架构与研发 SOP (`ROADMAP.md` & `docs/`)

* **[`ROADMAP.md`](./ROADMAP.md)** & **[`docs/roadmap/`](./docs/roadmap/)**：全局版本演进路线图总索引（`v0.1 -> v1.0`）及分版本详细路线图档案（[`roadmap_v0.1.md`](./docs/roadmap/roadmap_v0.1.md) 已完成归档、[`roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md) 进行中）。
* **`docs/design/`**：核心架构宪章（`哲学与总纲.md`）、演进蓝图（`演进路线与最小验证集.md`）、跨语言生命期实证基线（[`对象生命期管理_AI跨语言痛点与实证基线.md`](./docs/design/对象生命期管理_AI跨语言痛点与实证基线.md)）与 `specs/00~13` 语言规范（含 [`12_package_management_and_module_system.md`](./docs/design/specs/12_package_management_and_module_system.md) 与 [`13_dynamic_linking_and_semantic_hotswap.md`](./docs/design/specs/13_dynamic_linking_and_semantic_hotswap.md)）。
* **`docs/plan/`**：各阶段与模块开工前的开发计划文档（已完成：`stage0`~`stage4`、[`v0.2_alpha1_spindle_and_std_plan.md`](./docs/plan/v0.2_alpha1_spindle_and_std_plan.md)、[`v0.2_alpha2_std_expansion_and_semver_plan.md`](./docs/plan/v0.2_alpha2_std_expansion_and_semver_plan.md)）。
* **`docs/log/`**：开发过程中的实时工程日志与决策记录（已记录：`stage0`~`stage4`、[`2026-10-18_v0.2_alpha1_execution_log.md`](./docs/log/2026-10-18_v0.2_alpha1_execution_log.md)、[`2026-10-18_v0.2_alpha2_execution_log.md`](./docs/log/2026-10-18_v0.2_alpha2_execution_log.md)）。
* **`docs/tests/`**：测试用例矩阵、基准评测数据与阶段准出验收记录（已通过：`stage0`~`stage4`、[`jenny_v1_retrospective_and_cross_lang_comparison.md`](./docs/tests/jenny_v1_retrospective_and_cross_lang_comparison.md)、[`v0.2_alpha1_std_and_spindle_report.md`](./docs/tests/v0.2_alpha1_std_and_spindle_report.md)、[`v0.2_alpha2_std_and_semver_report.md`](./docs/tests/v0.2_alpha2_std_and_semver_report.md)）。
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

* [x] 完成顶层设计宪章（`docs/design/哲学与总纲.md`）与 00~13 全套 v2.0 规范文档（`docs/design/specs/`，含模块十三动态链接与热替换设计草案 [`13_dynamic_linking_and_semantic_hotswap.md`](./docs/design/specs/13_dynamic_linking_and_semantic_hotswap.md)）。
* [x] **完成 `v0.1.0` (`Jenny-Proto` Stage 0~4) 25 模块微基准、C99 原生后端、3B 模型自愈实验与中英文开源整理 (`public/`)**（已打 Tag `v0.1.0` 及 `release/v0.1.0` 分支）。
* [x] **完成 `v0.2-alpha1` (`Jenny-Std` Phase 1 + `Spindle` 白盒包管理 Phase 1–2) 闭环实施与准出验收**（详见 [`docs/tests/v0.2_alpha1_std_and_spindle_report.md`](./docs/tests/v0.2_alpha1_std_and_spindle_report.md)）。
* [x] **完成 `v0.2-alpha2` (`Jenny-Std` Phase 2 扩展标准库 [15 模块] + `Spindle` 白盒包管理 Phase 3–4 + `bindgen-c` + `pack`/`decompile` AST 归档) 闭环实施与准出验收**（详见 [`docs/tests/v0.2_alpha2_std_and_semver_report.md`](./docs/tests/v0.2_alpha2_std_and_semver_report.md)）：
  * **`Jenny-Std` 全量 15 模块标准库 (`std::{rt, ffi, mem, collections, str, io, codec}`) 全部建成**：新增 Layer-0 运行时原语蓝图 `std::rt::intrinsics`、白盒 C 库桥接蓝图 `std::ffi::c_abi`（支持 `@repr(C) struct` 位域 `@bits(N)`、`@repr(C) union` 共享内存视图与 `@extern_c` 契约绑定）、以及 `std::str::str_view` (`StrSliceView`)、`std::str::string_buf` (`StringBuf`)、`std::str::fmt`（三层正交特征 `ToStr | FmtInto | (FmtSpecInto, FmtSpec, ...i64)` 组成的 `Formattable` 联合约束、仅 3 个分支的过程式 `@spin pub fn format_with`、一等元组保留的 `.spun` 展开与 `.jenny-cache/spin/` 全局签名哈希去重）、`std::io::cursor` (`IoCursor`)、`std::io::buf_io` (`BufChannel`)、`std::io::path_buf` (`PathBuf`)、`std::codec::varint` (`VarintStream`) 9 个模块及原生 24-Byte SSO `String` (`JnString`)；15 个模块共包含 **327 条形式化契约**，整体实现压缩比 $\text{TCR}_{\text{impl}} = 0.3896$（7,707 vs 19,784 Rust tokens，精简 **61.04%**；`std::ffi::c_abi` 低至 `0.1786`、`std::rt::intrinsics` 达 `0.2846`、`std::str::fmt` 达 `0.3362`）；
  * **`Spindle` Phase 3, Phase 4, `bindgen-c`, `pack` / `decompile` 统一 AST 归档及 `E0510` 边界审计全面落地**：
    * `spindle audit` & `spindle mutate`：**6/6 (100%)** 静态拦截 `E0501`–`E0505`（含黑盒 `import c "header.h"` 拦截）及 `E0510_UNDECLARED_RT_INTRINSIC`（禁止绕过 `std::rt::intrinsics` 蓝图直调 `jenny_rt.h`），并在全包扫描时现场发现修复了 `std::collections::hash_map` 直调 `jn_raw_get` 的越权漏洞；
    * `spindle pack` & `spindle decompile`：确立**“纯 `.jni` 蓝图 + 统一 AST 归档 (`std/lib/std.jnast`)”**包发布范式——发布包携带 **0 个 `.jn` 源文件**与 **0 个 `.spun` 文件**，将 15 个模块的实现编译为规范化 AST 归档 `std/lib/std.jnast`；`spindle decompile` 支持按需将任意模块从 `std.jnast` **15/15 (100%) 无损反编译**还原为格式化 `.jn` 源码（`ast_roundtrip_exact = true`）；
    * `spindle bindgen-c` 从 C 头文件 `std/ffi/c_frame_abi.h` 自动提取 `struct`、`: N` 位域、`union` 与 C 函数，推导位宽不变式并 100% 验证 1:1 C ABI 内存布局（`sizeof(CFrameHeader) == 8`、`sizeof(CWord32Union) == 4`）；
    * `spindle lock` 生成 [`library/std/Tapestry.lock`](./library/std/Tapestry.lock) 双哈希锁文件（分离 `package_jni_abi_merkle_root` 与 `package_jn_impl_merkle_root`）；
    * `spindle semver-check` 基于霍尔逻辑契约子类型（$E_{\text{new}} \subseteq E_{\text{old}} \land \text{Req}_{\text{old}} \implies \text{Req}_{\text{new}} \land \text{Ens}_{\text{new}} \implies \text{Ens}_{\text{old}}$）与 `@example` 差分执行，100% 识别安全热替换（`SAFE_PATCH_HOT_SWAP`）并 **4/4 (100%)** 拦截 `E0506`（副作用扩张）、`E0507`（前置条件收紧）、`E0508`（后置条件削弱）与 `E0509`（行为退化）；
    * `spindle synthesize` 验证“接口即包”按需合成：从 `std::str::str_view.jni` 契约直接自动合成 `.jn` 实现并 100% 通过编译与测试；
  * **全仓 40 模块 33,380 次 `--fuzz v2` 零泄漏通过，26/26 变异注入 100% 拦截**：25 个基准模块 + 15 个 `std` 模块共 79 个 `@example` 100% 通过，16 个语言级故障变异（含 `MUT-S3-E0309` 拦截变参 `Formattable` 约束违例）与 10 个包管理级故障变异全部拦截。
* [x] **完成《模块十三：语义契约驱动的原生动态链接、优雅降级与零泄漏热替换架构 (`Jenny-Dylib`)》设计草案定稿**（详见 [`docs/design/specs/13_dynamic_linking_and_semantic_hotswap.md`](./docs/design/specs/13_dynamic_linking_and_semantic_hotswap.md)，待后续实验验证）。
* [x] **完成《模块六：`@spin` 编译期白盒元编程》之五级 AOP 切面织入（`L1 ~ L5`）与按需零冗余类型反射/契约感知反射规范扩充**（详见 [`docs/design/specs/06_spin_metaprogramming.md`](./docs/design/specs/06_spin_metaprogramming.md) §5 & §6，待后续实验验证）。
* [x] **建立 `library/std/` 10 大核心子域分形四阶段意图闭环检查清单（[`library/std/CHECKLIST.md`](./library/std/CHECKLIST.md) + `library/std/{core,rt,ffi,mem,collections,str,io,codec,thread,fiber}/CHECKLIST.md`）并完成奥卡姆剃刀正交化裁剪、`std::core` 七模块、`std::thread` 四模块（`atomic`/`os_thread`/`sync`/`os_sync`）与 `std::fiber` 四模块设计落地**：确立 `规划 (CHECKLIST.md) -> .jni (蓝图与契约) -> .jn (白盒实现) -> 验收 (spindle std-check)` 四步反馈闭环；全库 30 模块（15 已建 + 7 `std::core` 待建 + 4 `std::thread` 待建 + 4 `std::fiber` 待建）规划总计 `558` 个正交 API，当前已完成 `169 / 558 (30.29%)`（其中已建 15 模块 `Stage 1` `169 / 169 = 100%` 完成，`std::core` `0 / 56`、`std::thread` `0 / 28` 与 `std::fiber` `0 / 31` 待建，全库 `Stage 1` `169 / 284 (59.51%)`、`Stage 2` `0 / 171`、`Stage 3` `0 / 68`、`Stage 4` `0 / 35` 待推进）。
* [x] **完成 `.jni` 双区围栏架构（`jenny_decl` + `jenny_test`）、单行极简断言（`<expr> => <expected>`）、`.jn` 模块内私有函数 `fn`、`pub import` 门面重导出（零成本按需符号穿透）、64-bit `TraceFrame` 32位全局符号索引、四级 `--debug-info` 开关，以及“零信任盲测隔离（`strip_jenny_test_for_agent`）+ `E0905_TEST_LITERAL_OVERFITTING` 反硬编码作弊审计 + `Heal@3` 耗尽后的架构模型根因审计兜底（`Architect Root-Cause Audit`: `RC1_BLUEPRINT_UNDERSPECIFIED` / `RC2_TEST_CASE_DEFECT` / `RC3_ALGORITHMIC_BOTTLENECK`）”规范与编译器/评测器落地**（详见 [`09_literate_blueprint_and_contracts.md`](./docs/design/specs/09_literate_blueprint_and_contracts.md)、[`11_llm_codesign_and_empirical_training.md`](./docs/design/specs/11_llm_codesign_and_empirical_training.md)、[`12_package_management_and_module_system.md`](./docs/design/specs/12_package_management_and_module_system.md)、[`10_fast_compilation_and_anti_bloat.md`](./docs/design/specs/10_fast_compilation_and_anti_bloat.md)）。
* [x] **完成 Layer 3 `std::thread` 底层并发原语、四道防死锁与死锁检测体系（`E0705`~`E0708`）、`effects [Sync]` + `mask [...]` 受控副作用阻断机制（`E0709_MASKED_LOCK_ESCAPE` + `W0710_EXTERNAL_CALL_UNDER_MASKED_SYNC`）以及编译期 `QF_LIA` 形式化数组边界证明器（`Jenny-BoundsProver` + `E0711_UNPROVEN_BOUNDS_CONTAINMENT` 反例生成器）规范与编译器验证落地**（详见 [`02_types_and_adt.md`](./docs/design/specs/02_types_and_adt.md) §1.3、[`05_errors_and_effects.md`](./docs/design/specs/05_errors_and_effects.md) §6.3、[`07_concurrency_and_fiber.md`](./docs/design/specs/07_concurrency_and_fiber.md) §5–§6）。
* [x] **完成顶层 `library/` 目录收敛（`library/std/` + `library/patterns/`，移除废弃 `stdlib/`）与编译器全面去黑魔法重构（`P0` ~ `P4`）**（详见 [`docs/plan/compiler_de_magic_and_library_extraction_plan.md`](./docs/plan/compiler_de_magic_and_library_extraction_plan.md)）：将原本硬编码在 `jenny_flow.py` 与 `jenny_rt.h` 中的三大 `@spin` 领域 DSL 模板（外置为 `library/patterns/{fsm/state_machine,codec/binary,crud/service}.jnp`）、14 个 `std` 有状态容器 Fuzzing 脚手架（外置为 [`library/std/fuzz_harnesses.json`](./library/std/fuzz_harnesses.json)）、C FFI 测试辅助函数（移入 [`library/std/ffi/c_frame_abi.h`](./library/std/ffi/c_frame_abi.h)）、内建原语方法映射表（外置为 [`library/std/rt/builtin_dispatch.json`](./library/std/rt/builtin_dispatch.json)）及 `FmtSpec` 特化元组代码生成全部剥离出编译器（`jenny_flow.py` 净瘦身约 460 行，全量 40 模块、24 项变异门禁与 33,380 次契约 Fuzzing 100% 通过）。
* [x] **完成编译器 (`jenny-flow`) 与白盒包管理器 (`spindle`) 模块化原生 TypeScript 移植 (`compiler/src/`)**（详见 [`docs/plan/compiler_typescript_modular_port_plan.md`](./docs/plan/compiler_typescript_modular_port_plan.md) 与 [`compiler/README.md`](./compiler/README.md)）：基于 Node.js `v24.15.0` 原生 TypeScript 执行引擎（零外部 `node_modules` 依赖），将原本单文件 5,300+ 行的 `jenny_flow.py` 与 1,600+ 行的 `spindle.py` 拆分为 `compiler/src/flow/`（13 个正交模块）与 `compiler/src/spindle/`（5 个正交模块）及统一 CLI 入口 [`compiler/src/jenny.ts`](./compiler/src/jenny.ts)（保留原 `.py` 文件作为历史对照备份），100% 通过全仓 40 模块编译、79 个 `@example`、24 项故障变异（18 语言级 + 6 包管理级）、4 项 SemVer 破坏性升级拦截、15 模块 `.jnast` 无损反编译往返与 33,380 次契约 Fuzzing 验证。








* [x] **补全 `library/std/` 清单至 21 个子域 / 59 个模块 / `1176` 个计划 API（2026-10-19）**：新建 `std::{prim,spin,math,slice,hash,rand,time,fs,env,process,net}` 十一个子域清单（其中 Layer 0 `std::prim` 含 `limits`/`cast`/`endian`/`scalar` 四模块 69 个标量基础 API），为 `std::str` 新增 `chars`/`search`/`parse`/`cstr` 四模块并给 `fmt` 补 4 项；`spindle std-check` 子域发现由硬编码改为扫描 `library/std/*/CHECKLIST.md`；跨子域 `fn_key` 重复 `0`；已实现仍为 `169`，整体 `14.37%`。**仍未纳入清单的已知缺口**：`HashSet`/`BTreeMap`/`BTreeSet`/`BinaryHeap`、`iter` 适配器、`Clone`/`Default`/`From`/`Into` 基础 trait、`Box`/`Rc`/`Arc`/`Cell`（详见 [`docs/plan/std_checklist_expansion_plan.md`](./docs/plan/std_checklist_expansion_plan.md)、[`docs/tests/std_checklist_expansion_report.md`](./docs/tests/std_checklist_expansion_report.md)）。
* [x] **正式创建《Spinning Jenny 语言形式化规范参考手册 v2.0》（[`docs/design/specs/JENNY_FORMAL_SPEC_v2.0.md`](./docs/design/specs/JENNY_FORMAL_SPEC_v2.0.md)）并将 `03`/`04` 分卷全面对齐至 `v2.0-spec`**：作为全语言的单一事实真值源（Single Source of Truth），系统化收口 9 大形式化章节：（1）词法结构、42 保留关键字、12 级优先级与双平面同构公理；（2）完整 ISO EBNF 上下文无关文法；（3）类型系统、无损拓宽格 $\prec_{\text{widen}}$ 与子类型公理（含拒绝隐式鸭子类型、空块盖章 `impl Trait for T {}`、`dyn Trait` 零装箱向上擦除与 `if x is T(v)` $O(1)$ 向下窄化）；（4）存储三态 $\times$ 参数三态正交矩阵、所有权自动机与二等公民视图零逃逸定理；（5）11 维代数副作用与 `mask [Sync|AllocNative|Unsafe]` 受控阻断公理；（6）霍尔契约织入语义、里氏契约子类型法则与 `QF_LIA` 边界证明器 VCG 公式；（7）免 `Pin` 异步状态机与四道防死锁公理；（8）64-bit 物理内存布局与二进制 ABI 表；（9）`E0101`–`E0905` 规范性编译器诊断码全集。
* [x] **完成 Wave 1 (`v0.2-beta1`) 编译器形式化规范对齐与 Layer 0 全域标准库 (`std::prim`, `std::core`, `std::rt`, `std::ffi`) 闭环实现与验收**（详见 [`docs/plan/spec_compiler_std_coevolution_plan.md`](./docs/plan/spec_compiler_std_coevolution_plan.md)、[`docs/log/2026-10-19_wave1_beta1_layer0_execution_log.md`](./docs/log/2026-10-19_wave1_beta1_layer0_execution_log.md)、[`docs/tests/v0.2_beta1_wave1_layer0_report.md`](./docs/tests/v0.2_beta1_wave1_layer0_report.md)）：
  * **Step 1.1 编译器升级 (`Commit 59a852f`)**：实现 19 种标量类型完整映射、值语义元组返回 `(T1, T2)` (`JnTuple_...`) 与定长值数组 `[N]T` (`JnArr_...`)、枚举固有方法 `impl EnumName`、空块显式用印 `impl Trait for Type {}`、编译期 Liskov 契约子类型静态检查 (`E0506`–`E0508` + `MUT-S3-E0507`) 以及 `dyn Trait` 64-bit `type_id` $O(1)$ 向下转型 (`if elem is ConcreteType(v)`)；
  * **Step 1.2 `std::prim` Stage 1 + `std::rt` & `std::ffi` Stage 2 (`Commit 8cd1484`)**：新建 `std::prim::{limits, cast, endian, scalar}` 四模块（34 个 Stage 1 API）并扩展 `std::rt::intrinsics` (+5 APIs 至 `27/32`) 与 `std::ffi::c_abi` (+5 APIs 至 `18/21`)；
  * **Step 1.3 `std::core` Stage 1 七模块全量落地**：新建 `std::core::{option, result, error, tuple, range, cmp, any}` 七模块（56 个 Stage 1 API）；全库已建成 **26 个标准库模块**，四步闭环对齐达 **`269 / 1,176` (`100%` 已建模块零漂移)**，458 条形式化契约，实现层 Token 压缩比 $\text{TCR}_{\text{impl}} = 0.4759$（节省 **52.41%** Tokens），全仓 **51/51 模块**通过 **38,119 次 `--fuzz`** 零内存泄漏。
* [x] **完成 Wave 2 (`v0.2-beta2`) Layer 0 `std::spin` 反射与 Layer 1 全域标准库 (`std::{math, slice, hash, mem}` + `std::core` Stage 2) 闭环实现与验收**（详见 [`docs/log/2026-10-19_wave2_beta2_layer1_execution_log.md`](./docs/log/2026-10-19_wave2_beta2_layer1_execution_log.md)、[`docs/tests/v0.2_beta2_wave2_layer1_report.md`](./docs/tests/v0.2_beta2_wave2_layer1_report.md)）：
  * **Step 2.1 `std::spin` Stage 1 (`Commit 39bfeb9`)**：新建 `std::spin::{reflect, tokens, emit}` 三模块（24 APIs），并在编译器中支持通用自定义可空类型 `T?` (`JnOpt_<T>`) 自动生成与指针空位优化 (`*T?` / `^T?`)；
  * **Step 2.2 `std::math`、`std::slice`、`std::hash` Stage 1 (`Commit 2c1070e`)**：新建 `std::math::{int, float}`（22 APIs）、`std::slice::{ops, sort, search}`（28 APIs）、`std::hash::{hasher, fnv, siphash}`（27 APIs）共 8 模块 77 APIs，支持原生 16 字节切片视图 `[]i64` / `[]u8` 与 `expr as <ScalarType>` 转型；
  * **Step 2.3 `std::mem` Stage 2 + `std::core` Stage 2**：完成 `std::mem::{raw_buf, arena}` Stage 2（+9 APIs 至 `23/29`）与 `std::core` 七模块 Stage 2（+35 APIs 至 `91/115`，含 16 槽位 `ErrorTrace` 因果调用栈）；全库已建成 **37 个标准库模块**，四步闭环对齐达 **`414 / 1,176` (`35.20%`)**（Stage 1 `360 / 576`，Stage 2 `54 / 354`），573 条形式化契约，全仓 **62/62 模块** 100% 通过编译、契约测试与 Fuzzing。
* [x] **完成 Wave 3 (`v0.2-beta3`) Layer 2 字符串扩展/随机数 Stage 1 与全部 43 个已建模块 100% Stage 2 收口**（详见 [`docs/log/2026-10-19_wave3_beta3_layer2_execution_log.md`](./docs/log/2026-10-19_wave3_beta3_layer2_execution_log.md)、[`docs/tests/v0.2_beta3_wave3_layer2_report.md`](./docs/tests/v0.2_beta3_wave3_layer2_report.md)）：
  * **Step 3.1 `std::str` 新增 4 模块 + `std::rand` 2 模块 Stage 1 (`Commit 2be7ac4`)**：新建 `std::str::{chars, search, parse, cstr}`（34 APIs）与 `std::rand::{seeded, entropy}`（15 APIs）共 6 模块 49 APIs，并支持 `Tapestry.toml` 模块级 `allow_effects` 细粒度能力沙箱与值结构体 `own self` 终结方法；
  * **Step 3.2 容器/文本/IO/编解码 11 模块 Stage 2 (`Commit d3d7d67`)**：完成 `std::collections`（+32 APIs 至 `77/95`）、`std::str::{str_view, string_buf, fmt}`（+23 APIs）、`std::io`（+18 APIs 至 `40/51`）、`std::codec::varint`（+8 APIs 至 `15/16`）共 81 个 Stage 2 API；
  * **Step 3.3 剩余 21 个已建模块 Stage 2 全面收口**：完成 `std::prim`（+20 APIs 至 `54/69`）、`std::spin`（+15 APIs 至 `39/50`）、`std::math`（+14 APIs 至 `36/46`）、`std::slice`（+16 APIs 至 `44/57`）、`std::hash`（+15 APIs 至 `42/54`）、`std::str::{chars, search, parse, cstr}`（+25 APIs，`std::str` 总计 `128/161`）、`std::rand`（+10 APIs 至 `25/32`）共 115 个 Stage 2 API，并在编译器中支持二元/谓词闭包（`fn(i64, i64) -> i64` / `fn(i64) -> bool`）、`[]u64` 切片与可变定长数组参数 `mut [N]T`；全库 **43 个已建标准库模块 100% 完成 Stage 1 + Stage 2**，累计 **`659 / 1,176` APIs (`56.04%`)**（Stage 1 `409 / 576` [`71.01%`]，Stage 2 `250 / 354` [`70.62%`]），863 条形式化契约，$\text{TCR}_{\text{impl}} = 0.7062$，全仓 **68/68 模块** 100% 通过编译、契约测试与 **44,859 次 `--fuzz v2`** 零内存泄漏。
* [x] **完成 Wave 4 (`v0.2-beta4` / `v0.3`) Layer 3 宿主 OS 五大子域 (`time`, `env`, `process`, `fs`, `net`) 与并发双域 (`thread`, `fiber`) Stage 1 + Stage 2 全量落地，实现全库 21 大子域、64 个模块的 Stage 1 & Stage 2 100% 满配**（详见 [`docs/log/2026-10-19_wave4_beta4_layer3_4_execution_log.md`](./docs/log/2026-10-19_wave4_beta4_layer3_4_execution_log.md)、[`docs/tests/v0.2_beta4_wave4_layer3_4_report.md`](./docs/tests/v0.2_beta4_wave4_layer3_4_report.md)）：
  * **Step 4.1 `std::time` + `std::env` + `std::process` Stage 1+2 (`Commit 96e15ad`)**：新建 7 个模块共 87 个 API（`time`: `35/45`、`env`: `24/30`、`process`: `28/37`），并在编译器中支持 `[]str` 切片、`fn() -> i64` 零参闭包与 `never` 终结返回类型；
  * **Step 4.2 `std::fs` + `std::net` Stage 1+2 (`Commit a75c3f8`)**：新建 6 个模块共 89 个 API（`fs`: `42/54`、`net`: `47/62`），并在编译器中支持任意结构体切片 `[]<Struct>`（如 `[]DirEntry`）与可空结构体参数 `T?`（如 `timeout: Duration?`）；
  * **Step 4.3 `std::thread` + `std::fiber` Stage 1+2 与静态防死锁公理**：新建 8 个并发模块共 95 个 API（`thread::{atomic, os_thread, sync, os_sync}`: `44/56`、`fiber::{task, channel, sync, parallel}`: `51/64`），并在 `checker.ts` 中落地 `E0705_LOCK_ACROSS_AWAIT`、`E0706_TLS_BORROW_ACROSS_AWAIT`、`E0707_REENTRANT_LOCK_ACQUIRE` 静态防死锁检查；全库 **21 大子域、64 个模块 100% 建成，Stage 1 (`576/576 = 100%`) 与 Stage 2 (`354/354 = 100%`) 100% 完备，累计达 `930 / 1,176` APIs (`79.08%`)**，形式化契约达 **`1,332` 条**，实现层 $\text{TCR}_{\text{impl}} = 0.7153$（节省 **28.47%** Tokens），全仓 **89/89 模块**零内存泄漏通过 **`46,059` 次 `--fuzz v2`** 压测。
* [x] **完成 Wave 5 (`v1.0` 标准库奇点准出) 全库 21 大子域、64 个模块的 Stage 3 (`165/165`) + Stage 4 (`81/81`) 100% 收口，实现 `1,176 / 1,176` (`100.00%`) 全量完备与 64/64 无损 AST Round-Trip**（详见 [`docs/log/2026-10-19_wave5_v1_std_100pct_execution_log.md`](./docs/log/2026-10-19_wave5_v1_std_100pct_execution_log.md)、[`docs/tests/v1.0_wave5_std_100pct_report.md`](./docs/tests/v1.0_wave5_std_100pct_report.md)）：
  * **Step 5.1 Layer 0 & Layer 1 九大子域 Stage 3+4 (`Commit 66b16ba`)**：完成 `prim`, `core`, `rt`, `ffi`, `spin`, `mem`, `math`, `slice`, `hash`（26 模块，+99 APIs $\rightarrow$ `1,029 / 1,176`，`87.50%`），并在编译器中支持泛型函数 `<T>`、`pub iter fn` 生成器声明与 `drop(own self)` 终结签名；
  * **Step 5.2 Layer 2 & Layer 3 Host 十大子域 Stage 3+4 (`Commit 4238953`)**：完成 `collections`, `str`, `rand`, `io`, `codec`, `time`, `fs`, `env`, `process`, `net`（30 模块，+122 APIs $\rightarrow$ `1,151 / 1,176`，`97.87%`）；
  * **Step 5.3 Layer 4 Concurrency (`thread`, `fiber`) Stage 3+4 与 `v1.0` 全仓收口**：完成 `std::thread`（+12 APIs $\rightarrow$ `56/56 = 100%`）与 `std::fiber`（+13 APIs $\rightarrow$ `64/64 = 100%`），并在 `parser.ts` 与 `bindgen_and_pack.ts` 中实现多私有辅助函数（`privateFnKeys`）保序反编译；
  * **`v1.0` 最终实测指标**：`spindle std-check` 达成 **21 子域、64 模块、`1,176 / 1,176` (`100.00%`) API 零缺失**（Stage 1 `576/576`、Stage 2 `354/354`、Stage 3 `165/165`、Stage 4 `81/81`）；`spindle decompile` 达成 **64 / 64 模块 `all_roundtrip_exact: true`（100% 无损 AST 往返）**；`spindle audit` 64 模块包含 **`1,647` 条形式化契约**，`sandbox_verified: true`，Token 压缩比 **$\text{TCR} = 0.7864\times$**（相比同构 Rust 基准节省 **`21.36%`** Tokens）；全仓 **89 / 89 模块**（25 基准 + 64 `std` 模块）共 **456 / 456 个契约示例**与 **`48,679` 步 `--fuzz v2` 压测** 100% 零泄漏通过。
