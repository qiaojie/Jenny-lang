# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-10-18  
> **当前演进阶段**：**`v0.2-alpha2` (`Jenny-Std` Phase 1–2 全量 15 模块 [含 Layer-0 `std::rt::intrinsics` 运行时原语白盒蓝图、`std::ffi::c_abi` 白盒 C 库 1:1 布局桥接蓝图、24B SSO `String` 与 `std::str::fmt` 受约束 `@spin` 变参格式化器 `...args: Formattable`] + `Spindle` 白盒包管理 Phase 1–4 + `spindle bindgen-c`) 已完成 ✅（全仓 40/40 模块编译通过、79/79 `@example`、26/26 故障变异拦截 [16 语言级含 `E0309` + 10 包管理级 `E0501`–`E0510`]、33,380 次 `--fuzz v2` 含 `std` 15 模块 30,000 步有状态序列零泄漏）$\rightarrow$ 下一阶段目标：`v0.2-beta`（同模型跨语言 `std` 对标实验 `P0.2.2` + 统一 `jenny` CLI `M0.2.4`，详见 [`docs/roadmap/roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md)）**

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
     * **三轨闭包生命期（Three-Track Closure Lifetimes）**：废除 Rust `Fn` / `FnMut` / `FnOnce` trait 分裂，将闭包环境与三态存储正交对齐——默认栈绑定借用视图闭包 `fn(A) -> R`（零堆分配、禁止逃逸 `E0205`）、独占原生堆闭包 `*fn[own ...](A) -> R`（确定性级联析构 `jn_box_fn_drop`、强制显式捕获清单 `E0206`）、托管共享 GC 闭包 `^fn(A) -> R`（`AllocGC` 效应追踪、Immix 句柄管理）。
     * **双层原生字符串与 AI 原生三层格式化体系 (`str` + `String` + `std::str::fmt`)**：区分 16 字节零拷贝借用视图切片 `str` (`jn_str`) 与 24 字节不可变值类型 `String` (`JnString`，$\le 22$ 字节栈内联 SSO 零堆分配，$> 22$ 字节 Immix 托管共享）；在 `std::str::fmt` 中摒弃人类导向的 `"%d"` / `"{:?}"` 格式串子语言与虚表分发，零编译器黑魔法构建白盒三层架构：（1）**受 `Formattable` 特征约束的过程式 `@spin` 变参纯函数 `format(...args: Formattable) -> String` 与 `format_with(culture: Culture, ...args: Formattable) -> String`**，在函数入口静态拦截未实现 `Formattable` 的非法实参（`E0309_VARIADIC_TRAIT_BOUND_UNSATISFIED`），在函数体内显式通过 `FmtBuffer.in_arena(512)!` 分配临时 `Arena` 缓冲、通过过程式 `@spin for arg in args` 与 `@spin if arg is ...` 静态展开参数包（原语走内联快速路径，自定义领域类型如 `KvTag` 走 `arg.fmt_into(mut fb, culture)!` 静态分派）、冻结为 24B SSO `String` 后调用 `fb.drop_fmt()` 立即回收 `Arena`（单态化代码落盘至 `.spun/std_str_fmt.spun.jn`，全程 0 动态堆分配）；（2）**元组化强类型格式描述符 `(arg, FmtSpec)` / `(arg, FmtSpec, param)` 与 `Culture` 区域枚举**（由 `FmtBuffer.put_spec` 在 Jenny 侧显式分派）；（3）**支持 `Arena` 分配的底层 `FmtBuffer.in_arena(cap)`**。
2. **三层渐进式错误截断体系、一等 `pub error` 关键字与 `std::core` 语言原语白盒底座（Module 02 & Module 05 v2.0）**：
   * **一等 `pub error` 具名错误关键字与 `pub enum` 职责解耦**：普通 `pub enum` 专用于纯数据/状态和类型（连续序号 `0, 1, 2...` 跳转表优化），具名错误强制使用专属关键字 **`pub error XxxError { ... }`**（`T ! E`、`requires ... else ...` 与 `raise` 静态仅接受 `error` 类型或 `AnyError`）。
   * **跨模块零名字冲突与 64 位复合防碰撞错误码 `[TypeHash32 | VariantHash32]`**：全限定符号路径 `<pkg>::<mod>::<ErrorName>` 隔离命名空间；运行期判别式统一采用 `(fnv1a_32("pkg::mod::ErrorName") << 32) | fnv1a_32("VariantName")`，由 `Spindle` 全图静态校验零碰撞，并自动为所有 `pub error` 合成 `std::core::error::Error` Trait。
   * **三层错误截断与全覆盖零分配调用栈追踪 (`ErrorTrace` RingBuffer)**：底层精确值错误 `T ! E` $\rightarrow$ 抽象接口/领域层混合截断 **`T ! (BizError | AnyError)`** $\rightarrow$ 顶层全截断简写 **`T!`**（16 字节双寄存器内联 `AnyError { code: u64, payload: i64 }`，支持 `if err is SpecificError` 动态还原）；具名错误 `E` 与 `AnyError` 在 `raise` / `?` 传播时统一写入 16 槽位线程/Fiber 局部环形缓冲 `ErrorTrace`，零堆分配支持 `.stack_depth()`、`.root_cause_frame()` 与 `.caller_frame_at(idx)` 调用栈回溯。
   * **`std::core` 七大语言原语白盒底座与 16 字节受控动态类型 `Any`**：拒绝编译器黑盒魔法，将 `Option<T>`（`T?` 三层可空架构：前端语法糖 + `std::core::option` 白盒契约 + 后端 8 字节空位优化）、`Result<T, E>`（`T ! E`）、`Error` / `ErrorTrace`（`std::core::error`）、`Pair`/`Triple`/`Tuple<...Ts>`（`std::core::tuple`，内置字典序比较 `lex_cmp` 与复合键哈希 `hash_combine`）、`Range`（`a..b` / `a..=b`）、`Ordering` / `Eq` / `Ord` / `Hash`（`std::core::cmp`）、以及 16 字节免装箱受控动态类型 `std::core::any::Any`（内联标量 + `AnyKind.Extern` 宿主句柄，桥接 Python `PyObject*` / JS / Wasm `externref` / 动态 JSON，强制 `is` 或 `.as_xxx()?` 契约窄化）全部纳入 `std/core/` 白盒蓝图体系。
3. **文学化契约蓝图与三步渐进式纺纱（Module 09）**：
   * `.jni` 顶层为纯自由文本 Markdown（编译器不干涉正文），仅解析 ```` ```jenny ```` 块。
   * 内置四大契约原语：`requires ... else Error`（自动织入函数入口免手写校验）、`ensures (result / old)`、`invariant`、`@example`（编译期 Meta-VM 即时沙箱验收）。
4. **Token 经济学与反上下文爆炸（Module 04, 06, 07）**：
   * 纯数据 `struct`/`enum` 默认自动合成 `==`、`!=`、`.hash()`、`.to_debug_str()`；
   * 无损同符号数值拓宽自动放行；支持调用处具名参数 `key: val`；
   * 引入 `delegate Trait to self.field` 零样板组合委托；
   * 支持受约束变长参数包 `...args: Trait` 与过程式 `@spin for` / `@spin if` 模板展开（取代声明式类型推导体操），以及参数化 `@apply(...)` 与块级声明式领域 DSL `@spin dsl { ... }`，配合 `jenny distill` 反向提炼重复代码；
   * 结构化并发提供一行式 `fiber::all(t1, t2).await?` 与 `fiber::race(t1, t2).await?`。
5. **极速增量构建与防膨胀架构（Module 10）**：
   * 汲取 Rust `target/` 膨胀教训：建立 `.jni` 蓝图编译防火墙（只改 `.jn` 下游零重编）、Debug 默认字典传递多态 vs Release 单态化、默认轻量行号表（Line-Tables-Only）与 Split DWARF、以及 2GB 定额 LRU 内容寻址缓存。
6. **PL-LLM 联合实证演进体系（Module 11）**：
   * 以五大指标（TCR, ECC, $\text{Pass}@1/\text{Heal}@k$, SHR, HCS）和编译器内嵌可验证奖励强化学习（Compiler-in-the-Loop RLVR）驱动语言按版本号（`v0.1` $\rightarrow$ `v0.2` $\rightarrow$ `v1.0`）渐进演进。
7. **白盒包管理与 C 库白盒蓝图桥接（Module 08 & Module 12，`Spindle` & `Tapestry.toml`）**：
   * 颠覆传统黑盒整包依赖模型与黑盒 C 头文件直导（禁止业务模块直接 `import c "header.h"`），全面落地五大白盒范式：（1）**包级零信任效应沙箱与 Layer-0 运行时原语白盒化**（`allow_effects` + `std::rt::intrinsics` 蓝图契约 + `spindle audit`，静态拦截 `E0501`–`E0505` 及未声明运行时直调 `E0510`）；（2）**外部 C 库白盒蓝图生成与 1:1 C ABI 内存布局**（`spindle bindgen-c` + `std::ffi::c_abi`，原生支持 `@repr(C) struct` 位域 `@bits(N)`、`@repr(C) union` 共享内存视图与 `@extern_c("c_symbol")` 契约绑定，1:1 对齐 C99 `sizeof` 布局并自动合成位宽不变式）；（3）**按需可达子图裁剪**（`spindle build --entry` & `spindle context`，剔除包内无关模块达 `80.00%` 并打包 `.jni` 蓝图）；（4）**基于契约证明的语义等价升级**（`Tapestry.lock` 双哈希锁定 + `spindle semver-check` 静态与差分拦截 `E0506`–`E0509`）；（5）**接口即包的渐进式按需合成**（`spindle synthesize` 从 `.jni` 契约直接合成 `.jn` 实现）。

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
    * `spindle lock` 生成 [`std/Tapestry.lock`](./std/Tapestry.lock) 双哈希锁文件（分离 `package_jni_abi_merkle_root` 与 `package_jn_impl_merkle_root`）；
    * `spindle semver-check` 基于霍尔逻辑契约子类型（$E_{\text{new}} \subseteq E_{\text{old}} \land \text{Req}_{\text{old}} \implies \text{Req}_{\text{new}} \land \text{Ens}_{\text{new}} \implies \text{Ens}_{\text{old}}$）与 `@example` 差分执行，100% 识别安全热替换（`SAFE_PATCH_HOT_SWAP`）并 **4/4 (100%)** 拦截 `E0506`（效应扩张）、`E0507`（前置条件收紧）、`E0508`（后置条件削弱）与 `E0509`（行为退化）；
    * `spindle synthesize` 验证“接口即包”按需合成：从 `std::str::str_view.jni` 契约直接自动合成 `.jn` 实现并 100% 通过编译与测试；
  * **全仓 40 模块 33,380 次 `--fuzz v2` 零泄漏通过，26/26 变异注入 100% 拦截**：25 个基准模块 + 15 个 `std` 模块共 79 个 `@example` 100% 通过，16 个语言级故障变异（含 `MUT-S3-E0309` 拦截变参 `Formattable` 约束违例）与 10 个包管理级故障变异全部拦截。
* [x] **完成《模块十三：语义契约驱动的原生动态链接、优雅降级与零泄漏热替换架构 (`Jenny-Dylib`)》设计草案定稿**（详见 [`docs/design/specs/13_dynamic_linking_and_semantic_hotswap.md`](./docs/design/specs/13_dynamic_linking_and_semantic_hotswap.md)，待后续实验验证）。
* [x] **完成《模块六：`@spin` 编译期白盒元编程》之五级 AOP 切面织入（`L1 ~ L5`）与按需零冗余类型反射/契约感知反射规范扩充**（详见 [`docs/design/specs/06_spin_metaprogramming.md`](./docs/design/specs/06_spin_metaprogramming.md) §5 & §6，待后续实验验证）。
* [x] **建立 `std/` 8 大核心子域分形四阶段意图闭环检查清单（[`std/CHECKLIST.md`](./std/CHECKLIST.md) + `std/{core,rt,ffi,mem,collections,str,io,codec}/CHECKLIST.md`）并完成奥卡姆剃刀正交化裁剪与 `std::core` 七模块设计落地**：确立 `规划 (CHECKLIST.md) -> .jni (蓝图与契约) -> .jn (白盒实现) -> 验收 (spindle std-check)` 四步反馈闭环；全库 22 模块（15 已建 + 7 `std::core` 待建）规划总计 `429` 个正交 API，当前已完成 `169 / 429 (39.39%)`（其中已建 15 模块 `Stage 1` `169 / 169 = 100%` 完成，`std::core` 7 模块 `Stage 1` `0 / 53` 待建，全库 `Stage 2` `0 / 133`、`Stage 3` `0 / 48`、`Stage 4` `0 / 26` 待推进）。







