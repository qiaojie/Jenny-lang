# Vx 语言调研与借用规则对比报告

> **调研日期**：2026-11-27
> **调研对象**：Vx `v0.0.5`（上游仓库 `https://github.com/vx-lang/Vx`，本地分析提交 `c1bf025e`，2026-11-26）
> **对照基线**：Jenny 现行核心规范（[`core/02`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`core/03`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)）与 [`MEMORY.md`](../../MEMORY.md)
> **定位**：外部参考语言技术调研，不构成 Jenny 语言规范或实施裁定。

---

## 1. 项目概览与工程规模

**Vx** 是由 Aditya Kumar 主导设计并实现的**面向异构计算的系统编程语言**，口号为 *"One language, every chip."*。其核心主张是将**硬件拓扑、内存层级、容量限制与地址可达性直接纳入类型系统**，在编译期（而非部署到云端加速卡后的运行期）拦截跨设备非法解引用、显存/共享内存 OOM、未同步异步拷贝及数据竞争问题。

| 维度 | 实测现状（截至 `c1bf025e`） |
| :--- | :--- |
| **版本 / 协议** | `v0.0.5`，`Apache-2.0 WITH LLVM-exception` |
| **开发节奏** | 始于 2026-05-13（早期曾用名 `akar`），半年内累计 **3,410 commits**（PR #4171） |
| **编译器技术栈** | 前端与类型/借用检查：**Rust 2021**；中后端：**LLVM/MLIR 22**（`melior` + 自定义 C++ `vx` Dialect）+ **Z3** SMT 求解器 |
| **核心代码体量** | 编译器 `src/`：150 个 Rust 文件（**157,284 行**）+ 7 个 C++ 文件（**18,863 行**）；运行时 `runtime/`：**13,566 行**（C/C++/Obj-C++）；标准库 `stdlib/`：68 个 `.vx` 文件（**36,552 行**）+ 26 个 Rust 文件（**9,628 行**） |
| **测试与形式化资产** | `tests/` 下 **2,730 个 `.vx` 测试程序** + 74 个 Rust 集成测试；`formal/` 下 **60 个 Lean 证明文件**、42 个 litmus 测试、6 个 herd7 `.cat` 模型及 TLA+ 模型（`WaitWake.tla` / `Agent.tla` / `Rendezvous.tla`） |
| **目标后端** | CPU（`x86_64` / `AArch64`，JIT & AOT）、NVIDIA GPU（`NVVM → PTX` / cuBLAS）、Apple GPU（`Metal`）、Apple ANE（`CoreML` 插件）、Intel GPU（`SPIR-V`）、远程节点（基于 SSH/TCP 的 Wire Protocol） |

---

## 2. 核心语言特性全景（五大支柱）

### 2.1 异构内存、声明式拓扑与“内存代数”（Memory Algebra）

1. **声明式硬件描述文件（`fleet/*.vx`）**：内置 16 份硬件模型（NVIDIA A100/H100/H200/B200、AMD MI300X、Intel Arc A770、Apple M4 UMA、ARM Cortex-M7、多卡节点等），统一声明内存层级（`within:` 包含关系）、容量、带宽、对齐、分配粒度（`granule`）、作用域（`device`/`sm`/`thread`）及互联边。开发者可在本地用 `--machine fleet/h100-sxm.vx` 直接针对目标集群做静态准入校验与交叉编译。
2. **类型级 Placement 与执行点**：
   - 张量类型携带元素类型、形状（支持动态维度 `?`）与驻留空间：`Tensor<f32, [4, 4], Memory::NPU_HBM>`（也可写持有该空间的 `Topology::...`，二者为同一 `Placement { topology, space }` 的双投影）。
   - 执行位置通过 `spawn on(Topology::NPU[0]) { ... }` 静态声明。
3. **编译期硬件安全拦截**：
   - **空间可达性（`E6003`）**：Host 访问设备内存或设备访问不可见空间直接编译报错，并计算声明拓扑图上的最短合法路径与代价；**即使在 `unsafe` 块内也不能绕过**。
   - **容量准入（`E6009` / `E6010`）**：校验单张量与多张量工作集（按 `granule` 向上取整）不超过目标内存（HBM/SMEM/REG）容量。
   - **显式数据搬运（`transfer(a, Memory::NPU_HBM)`）**：即便在 Apple Silicon 等统一内存（UMA）硬件上也强制显式声明，以维持局部性证明。
   - **可扩展搬运 Lowering 与派生流量**：支持 `impl Transfer<Memory::A, Memory::B> for Topology::X`，以受限原语集（`raw::load`/`store`/`barrier`/`async_copy`）编写搬运体并受硬件能力门控；编译器从实际生成体派生流量指标（`--diagnostics-json`），避免“声明代价与实际发射代码漂移”。

### 2.2 所有权、借用与“无生命周期语法”

Vx 无 GC、无强制 RC，采用 Rust 家族的所有权与 `&T`/`&mut T` 借用模型，但**完全移除了 `<'a>` 生命周期语法**，改由函数体溯源摘要、借用契约子句（`ensures !points_into` / `!reaches` / `!keeps`）、NLL 末次使用清扫和 256-bit 位运算型变检查共同支撑（详细机制及与 Jenny 的逐项对照见 **§4**）。

此外，Vx 对 Rust 表面语法做了多项刻意收束（`www/book/src/for-rust-programmers.md`）：去除属性宏（`#[derive]` 等）、turbofish、`impl Trait`、隐式整型推断（默认 `i32`）、`async/await`；强制显式返回类型与显式 `self` 类型；枚举变体必须带类型前缀；数组与张量统一为 `Tensor`。

### 2.3 内置契约（Z3）与形式化验证

- **语言级契约**：支持函数 `requires` / `ensures`、循环 `invariant`、结构体 `invariant`、`Verified<T>` 包装类型与永不返回类型 `-> !`。数值与指针契约在编译期由 **Z3** 求解器检验，无法证明即报 `E8xxx` 编译错误（不会静默退回运行期检查）。
- **并发与内存模型的形式化背书（`formal/`）**：
  - **Lean 4**：在核心语言模型上证明无数据竞争与 DRF-SC（`Typed.lean`、`TypedChan.lean`、`Program.drf_sc`）、FIFO 共享运行时调度无饥饿（`Scheduler.lean`）、`select` 无通道饥饿（`Select.lean`）及死锁判定单调性（`Deadlock.lean`）。
  - **TLA+ (TLC)**：对运行时等待/唤醒协议（`WaitWake.tla`）和分布式 Host-Worker 通信/集合通信协议（`Agent.tla`、`Rendezvous.tla`）做模型检验，并内置故障注入验证。
  - **herd7 / memalloy / GenMC**：对自定义内存模型 `vx.cat` 做 litmus 测试，并用 GenMC 直接在 `vxc` 编译生成的真实 LLVM IR 上穷举 RC11 执行（注：Vx 默认将 `Relaxed` 读提升为 `Acquire` 读以消除 OOTA/load buffering，可用 `-fweak-relaxed-atomics` 关闭）。

### 2.4 统一并行模型、GPU 内核与自动微分

- **CPU 并发（无 `async/await`）**：提供结构化 `tasks` 块、`spawn`、channel、`Mutex`、`select`、`Arc`。I/O 阻塞在共享多线程运行时（`VX_TASK_RUNTIME=shared`）下自动挂起任务而非着色函数；运行时内置全局死锁检测并主动报错终止。
- **GPU 内核（`across` 循环）**：在 `spawn on(...)` 中直接编写普通循环并加注 `across blocks` / `across subgroups` / `across lanes(256)`。去掉 `across` 语义与串行完全一致：
  - **静态防写冲突（`E6032`）**：编译器对循环索引（含多级 `i / n`、`i % n` 拆解）静态证明不同迭代不写同一元素。
  - **间接索引不变量**：针对 MoE 等不规则散射写场景，提供 `Distinct<Tensor<...>>`（元素互异）与 `DisjointRanges<Tensor<...>>`（区间互不重叠）两种只读类型封装，支持 CPU 运行期校验构造或库内 `unsafe` 构造。
  - **片上层次显式编程**：支持 `Memory::SMEM`、`Memory::REG`（强制 Tensor Core 累加器驻留寄存器，溢出或非法访问报 `E6033`）、`lanes::copy_async`（H100 TMA / Ampere `cp.async`）、`lanes::prefetch` 与 Hopper PDL（`griddepcontrol.wait`）。
- **原生自动微分**：内置 `grad` / `vjp` / `jvp`（基于 Enzyme MLIR 插件），静态拒绝含离散输入/输出的函数。

### 2.5 能力安全（Object Capabilities）标准库

Vx 的系统 I/O 不依赖全局隐式环境权限，而是通过 `fn main(root: Root, args: Vec<String>) -> i32` 显式下发权限对象（`www/book/src/files-input-time.md`）：

- `root.files`（`&Files`）：可进一步收窄为 `Folder`（仅限目录内只读，拒绝绝对路径、`..` 与符号链接逃逸）或 `PendingFile`（仅允许延迟打开单个指定路径）；
- `root.network`（`&Network`）：控制 TCP/UDP、DNS `lookup` 及 Unix 域套接字；
- `root.env`（`&Environment`）、`root.processes`（`&Processes`）、`root.stdin`/`stdout`/`stderr`（配套能力版 `print_s!` / `println_s!`）。

---

## 3. 编译器架构与工具链

### 3.1 无锁 8 阶段并行前端

针对传统编译器前端在符号表与类型查询上的锁竞争瓶颈，Vx 设计了基于 Rayon 屏障同步的 8 阶段无锁管线（`docs/architecture_executive_summary.md`）：

1. **256-bit 内容哈希 GID（`[u64; 4]`）**：每个符号、名义类型与单态化实例编码为 4 个 `u64`（模块哈希 / 局部符号哈希 / 泛型与生命周期快速槽 / 标志位），避免指针追踪与字符串哈希查表。
2. **显式装箱约束**：递归类型必须显式使用 `Box<T>`，使类型布局尺寸可局部确定，无需跨模块不动点求解。
3. **Epoch / Worker 分离**：每阶段共享不可变 `Arc<GlobalSession>`，各工作线程独享 `LocalWorkerState` 写入扁平流（`LOCAL_TYPE_STREAM` / `LOCAL_HIR_STREAM`）；阶段 4–6 并行去重、推进 Epoch（在 debug 下用 `Weak<GlobalSession>` 断言零泄漏），并用 SIMD 扫描批量将局部延迟索引修补为全局绝对索引；阶段 8 通过 `bytemuck` 零拷贝序列化 `.vxm` 模块元数据。
4. **确定性**：单线程与多线程生成的 MLIR 要求字节级完全一致。

### 3.2 中后端与配套生态

- **编译管线**：`*.vx` + `fleet/*.vx` → 并行前端与内存代数/借用/Z3 检查 → 扁平 HIR → 自定义 MLIR `vx` Dialect → 分别 lower 至 Host LLVM IR / NVVM PTX / Metal Shading Language / CoreML / SPIR-V / 远程 Worker 协议。
- **工具链**：主编译器 `vxc`、`vx-analyzer`（LSP）、`vscode-vx`、`emacs-vx`、`vx-format`（格式化器）、`vx-opt`（MLIR pass 调试器）、`vx-api`（库接口 SemVer 兼容性比对工具）。官网还原生提供 `/llms.txt`、`/llms-small.txt`、`/llms-full.txt` 与诊断直链，对 AI 阅读与代码生成做了专门适配。

---

## 4. Vx 与 Jenny 借用规则深度对比

Vx 与 Jenny 面对的是同一个核心命题：**如何在消除 Rust `<'a>` 生命周期语法的心智负担的同时，保持编译期内存安全？** 深入源码与规范后会发现，两者在数学核心上高度同构，而在语言表面载体和工程分层上做出了截然不同的选择。

### 4.1 顶层设计全景对照表

| 对比维度 | Vx（`v0.0.5`） | Jenny（[`core/02`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) / [`core/03`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) + `vNext`） | 参照：Rust |
| :--- | :--- | :--- | :--- |
| **通用引用类型** | **保留** `&T` / `&mut T`，只去掉 `<'a>` | **彻底废除** `&T` / `&mut T` 与 `<'a>` | `&'a T` / `&'a mut T` |
| **借用表达方式** | 类型层：`&T` / `&mut T` + 张量隐式 View | 参数意图三态（只读 / `mut` / `own`）+ 值层一等视图谓词 `IsView`（`str`/`[]T`/`fn`/`dyn`/传染结构体） | 显式引用与生命周期参数 |
| **所有权与移动默认** | 非 `Copy` 默认**隐式 move**；另设**线性值**（设备 buffer 禁静默 drop） | 类型四分法：`TrivialCopy` 复制、`UniqueMove` **必须显式 `own`**、`SharedValue`（`String`）自动 retain、`NeedsDrop` | 非 `Copy` 默认隐式 move |
| **调用点标注** | 借用显式 `&x` / `&mut x`；移动无标注 | 只读无标注；`mut x`、`own x` 显式（`TrivialCopy`/视图/临时值免 `own`）；解壳显式 `*p` | `&x` / `&mut x`；移动无标注 |
| **借用活跃区间** | **NLL 末次使用**（`BorrowCx::live_borrows` 逐块扫描 + 跨循环 `carried_borrow_live`） | **规范基线为词法作用域**（先紧后松，放宽须规范追认）；调用内按“求值即进入 + 入口激活” | NLL（CFG 反向活跃分析） |
| **动态/图结构逃生舱** | `Arc`/`Mutex`、裸指针 + Z3 指针契约（`valid`/`initialized`/`overlaps`） | **借用三轨**：静态视图（零成本） / `handle(own)`+`handle`+`rcheck`（运行期借用） / `arena`+品牌 `'a`（批量域） | `Rc`/`RefCell`/`Arc`/`Mutex`/裸指针 |

### 4.2 消除 `<'a>` 的核心机制：同构与分歧

去掉 `<'a>` 后，静态检查必须解决三个核心问题：① 返回值借自哪个参数；② 借的是参数自身还是参数内部已持有的外部存储；③ 函数是否会将借用存入 `mut` 参数带出调用。

#### 1. 底层数学同构：两层来源令牌

两套系统独立收敛到了完全同构的二元区分：

| 语义问题 | Vx 的建模（`src/hir/provenance.rs`） | Jenny 的建模（[`core/03 §2`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md#2-origine-%E6%BA%AF%E6%BA%90%E6%BC%94%E7%AE%97)） | 典型用例 |
| :--- | :--- | :--- | :--- |
| **借自参数自身存储** | `into` 位图 / `points_into(return, *p)`（含 `*p` 自身及其 `&mut`/裸指针字段所指内存） | **`Place(p)`**（沿所有权边到达，仅形参落点为调用方位置时可流出） | `fn first(v: Vec<String>) -> str` 返回切片，锁住调用方 `v` |
| **继承参数携带的外部借用** | `held` 位图 / `reaches(return, *p)`（经 `&` 字段可达的外部内存） | **`In(p)`**（沿视图边到达，指向调用方既有外部存储） | `VecIter::next(&mut self)` 返回元素引用：只占 `held`/`In(self)`、不占 `into`/`Place(self)`，**不锁死迭代器 `self`**，两次 `next()` 结果可同时存活 |

#### 2. 推导引擎精度：语法预扫描 vs 带类型 CoreIR 不动点

- **Vx 的实现（`src/hir/provenance.rs` + `src/hir/check/borrow_clauses.rs`）**：
  - **隐式摘要 `ReturnProvenance`**：在类型检查前对函数体做**纯语法预扫描**，最多记录 32 个参数的 `(into: u32, held: u32)` 位图（单参情形可压缩进 256-bit `TypeId` 的 3-bit 快速槽）。由于缺少类型信息，**函数体一旦出现方法调用或递归，摘要立即退化为 `AnyParam`**（保守锁住所有参数）。
  - **显式借用契约（`ensures` 子句）**：为弥补摘要退化与跨接口/trait 边界，Vx 已落地三个编译器内建借用谓词：
    - `ensures !points_into(return, *p)`（不锁 `*p` 本身，保留其携带的外部借用）
    - `ensures !reaches(return, *p)`（与 `*p` 及其可达存储完全无关）
    - `ensures !keeps(p)`（不会将 `p` 存入任何 `&mut` 参数带出）
    - 这些子句在**类型检查后**校验（此时方法调用已解析、递归可按自身契约检验），可声明在 `trait` 方法签名上并自动按参数位重命名约束所有 `impl`；同时提供 `vxc --print-borrow-clauses` 辅助开发者将编译器可证子句固化进签名。
- **Jenny 的设计（[`core/03 §3.6–§3.7`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md#36-%E4%B8%A4%E5%B1%82%E6%91%98%E8%A6%81flowimpl-%E4%B8%8E-flowcontract2026-10-28-%E8%90%BD%E5%9C%B0m-k1-06)）**：
  - **`FlowImpl(f)`**：在脱糖后的**带类型 CoreIR** 上做数据流分析，在调用图强连通分量（SCC）上求最小不动点，原生支持方法调用与递归，并沿包模块图拓扑序跨模块传播。因此直接调用与源码可见的跨模块调用无需任何签名标注即可精确求解。
  - **`FlowContract(sig)`**：仅在调用目标不唯一或无源码时（`dyn Trait`、函数值 `fn`、泛型约束 `T: Trait`、无 `.jn` 实现的外部 `.jni`）回退到签名最大合法边集；定理 `K1-T1` 保证任何合法实现满足 $\text{FlowImpl}(f) \subseteq \text{FlowContract}(sig)$。
  - **显式收窄标注（`R2: -> str from x`）**：目前保持 deferred，待实测 `FlowContract` 在抽象接口上的真实误拒频率后再决策是否启用。

> **与 Rust 相反的默认方向（Vx 与 Jenny 完全一致）**：
> Rust 默认参数间寿命无关，必须用 `'a` 显式“放行”关联；Vx 与 Jenny 均采用**保守默认（Fail-Closed）**——调用方默认假设最大关联，签名标注只做**收窄（narrowing）**并在定义处做**非信任校验**。这使得向签名添加收窄标注永远向后兼容，且绝不引入健全性漏洞。

#### 3. 跨参数写入 `mut` 位置的处理

- **Vx（悲观 Store Rule + `!keeps`）**：
  - 允许 `fn set(h: &mut Holder, x: &i64)` 直接将 `x` 存入 `h`。
  - 默认启用 **Store Rule**：只要同时传入引用 `x` 和可容纳引用的 `&mut out`，就默认假设 `x` 被存进了 `out`（即便函数体只读了 `out.len()`，传入局部 `&local` 也会触发 `E4005`）。需通过自动固定点推导 `infer_not_kept_all` 或显式 `ensures !keeps(x)` 解除。
- **Jenny（`mut` 去向令牌规则 [`core/03 §3.3a`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md#33a-%E5%86%99%E5%85%A5-mut-%E4%BD%8D%E7%BD%AE%E7%9A%84%E8%A7%86%E5%9B%BE2026-10-28-%E6%8C%89%E4%BB%A4%E7%89%8C%E6%94%B9%E5%86%99)）**：
  - 直接将 `mut` 形参和 `mut self` 建模为去向 `d`，在摘要中精确记录 `t → d` 边（精确到具体哪一个 `mut` 参数吸收了哪个实参的 `Origin`）。
  - **额外硬约束**：`mut` 去向只允许接收 `In(p)` 与 `Static`，**严禁 `Place(p)` 流入 `mut` 去向**（`E0203`），直接从规则层封死自引用结构（如 `x.slice = x.buf.as_slice()`）和借用参数自身存储写入外部宿主。

### 4.3 关键语义细则逐项对照

| 细则主题 | Vx 的处理 | Jenny 的处理 | 比较分析 |
| :--- | :--- | :--- | :--- |
| **视图与切片类型** | 张量切片 `q[1]` / `q.reshape(...)` 仍复用 `Tensor` 类型名，由检查器在 `BorrowCx.views` 中按表达式来源暗中标记为 View 并禁止按值返回/存储/传参（`E4011`）；官方已注明计划在 `#400` 拆出独立 View 类型 | `IsView` 是一等静态类型谓词（`str`/`[]T`/栈闭包/栈 `dyn`/传染结构体与枚举），五条静态封锁公理统一约束；`P-25` 废除容器到切片隐式转换，强制 `.as_slice()` / `.as_str()` | Jenny 的视图语义完全显式且与类型对齐，无“同名异义”和隐式状态表负担 |
| **多借用字段结构体（`Pair<'a,'b>`）** | 结构体共享单一借用集，不支持字段级独立借用与 `*c.data` 形式子句（`borrow_clauses.rs` 明确拒绝） | 结构体 `Origin` 同样是根级并集，整体冻结到最短源（[`core/03` 附录 B′](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md#b1-%E4%B8%8E-rust-%E6%98%BE%E5%BC%8F%E7%94%9F%E5%91%BD%E5%91%A8%E6%9C%9Fa%E7%9A%84%E4%B8%83%E9%A1%B9%E8%83%BD%E5%8A%9B%E5%AF%B9%E7%85%A7%E5%9F%BA%E4%BA%8E-flowimpl--flowcontract)） | 两者静态边界一致；Jenny 额外以 **Arena 品牌化**（`BumpArena<'a>`）作为结构性补救阶梯 |
| **部分移出与析构时机** | 允许从无自定义 `Drop` 的 struct 移出字段；**双轨析构时机**：纯内存对象（如 `Tensor`/`Vec<i32>`）在**末次使用后即释放**，实现 `Drop` 的类型在块末逆序析构；`let _ = x` 视为普通绑定（会 move 且块末析构） | **位置级立法（`E0214`）**：全面禁止在 `drop` 钩子外从结构性活位置（字段/元组/`[N]T`）单独 `own`（无论有无自定义 `drop`），空洞须由 `T?`/`heap? T` `.take()` 或 `SlotBuf<T>` 表达；**统一块末 LIFO RAII** + 覆写“先写后析构”完整性公理 | Jenny 规则更统一、无“同作用域两套析构时机”的心智分裂；Vx 的 `let _ = x` 与 `match` 通配符统一消费设计规避了 Rust 锁立即释放陷阱 |
| **字段拆分借用与重借用** | 支持 Rust 式字段拆分借用（`&mut p.a` 与 `&mut p.b` 并存）及 `&mut *m` 重借用 | 同调用多实参按根级冲突判定（求值即进入 + 入口激活），路径级冻结（`F8`）锁定到根及根下写入路径；复杂独立可变借用交由 `handle` / `rcheck` | Vx 贴近 Rust 细粒度静态借用；Jenny 刻意牺牲极细粒度多字段 `&mut` 并发以换取规则简洁与低心智负担 |
| **并发 / 异步 / 硬件借用** | CPU 无 `async`，`tasks` 块内 `spawn` 借用锁定至 `join()`（`running_tasks`）；`transfer` 对独占张量线性消费；GPU `lanes::copy_async` 返回的同步 token 持有 tile 借用直到 `.wait()`（忘 wait 报 `E6036`） | 有 `async fn` / `Fiber`：冷 `Fiber` 纳入 `IsView` 两分模型，经 `FrameBorrows` 追踪借用；`async` 的 `mut` 实参为地址恒定的原地借用，独占至 `Fiber` 消费或析构；并发按域分流（`spawn_local` / `SyncContext` / `WorkPool`） | 两者均用借用系统统一管住了异步任务/硬件操作与宿主内存的生命周期一致性 |
| **底层实现工程技巧** | `src/borrow.rs` 将 4 个 `(variance: 4b, depth: 12b)` 槽位打包进 256-bit `TypeId` 做无分支位运算型变检查；`BorrowCx` 私有化 `active_borrows`，强制所有查询经 `live_borrows()` 自动先清扫死借用 | 真 Surface / Core 两层架构 + 单一递归 `Origin` + 跨模块 `FlowImpl` 拓扑注入 + 四大单一真值源同步门禁 | Vx 的 `BorrowCx` 私有封装防漏扫设计非常干净；Jenny 的 CoreIR 数据流分析精度显著高于 Vx 的语法预扫描 |

---

## 5. GPU 支持机制、Kernel 抽象与能力边界评估

### 5.1 端到端实现架构（三层管线）

Vx 的 GPU 支持由三段松耦合组件构成（`docs/gpu_backends.md`）：

1. **硬件建模与语言前端**：硬件参数（`arch:`、`chip:`、`levels:`、`dtypes:`、内存层级与带宽）全部外置到 `fleet/*.vx`；前端负责静态检查空间可达性（`E6003`）、容量（`E6009`/`E6010`）、数据类型支持（`E6026`，绝不静默降级 `f64 → f32`）以及无数据竞争证明（`E6032`）。
2. **自定义 `vx` Dialect 与“一核双本”编译（`include/VxDialect.td`、`src/dialect/VxLowering.cpp`）**：
   - `SpawnOpLowering` 将每个 `spawn on(...)` 抽离为独立的 `vx.kernel` + `vx.launch`，若核内恰好只有一个纯矩阵乘则打上 `kind=matmul` 标记。
   - `materializeGpuKernels()` 为每个核函数生成**两份实现**：
     - **Host CPU 回退副本**：所有实现 `LaneOpInterface` 的高层原语调用 `expandOnHost()` 展开为普通 CPU 循环，擦除 `vx.barrier`；无 GPU 时自动回退运行并保证与设备结果一致（Apple GPU 路径上 CPU 副本甚至会主动开启 `FPCR.FZ` / `FTZ+DAZ` 对齐次正规数刷零）。
     - **Device 设备副本**：克隆进厂商中立的标准 MLIR `gpu.module`，调用 `expandInKernel()` 展开为硬件指令（warp shuffle、双调排序网络、`NVVM::MmaOp` / `Tcgen05Mma` / FP4 `ScaledMma`、`NVVM::CpAsync*` / TMA、`gpu.barrier`），再按 `arch:` 分流三条镜像编译管线：
       - **NVIDIA (`nvptx64`)**：`deviceImageOf()` 经 `NVVM → LLVM` 直接生成 **PTX 文本**（不依赖离线 `ptxas`）；
       - **Apple GPU (`applegpu`)**：`mslImageOf()`（`src/dialect/MetalImage.cpp`）做函数内联、mem2reg、控制流抬升为结构化 `scf`，**直接打印 Metal Shading Language (MSL) 源码**；
       - **Intel GPU (`spirv64`)**：`spirvImageOf()`（`src/dialect/SpirvKernelArgs.cpp`）走 `convert-gpu-to-llvm-spv` + `llc -mtriple=spirv64` 生成 **kernel-flavor SPIR-V 二进制**。
   - `LaunchOpLowering` 将镜像（PTX/MSL 文本或防 NUL 截断的定长二进制 section）连同元数据（`abi=1`、`kind=`、`format=`、`grid=`、`block=`、`topo=`、`source=`、`assert_flag=`）打包为自描述常量 payload，嵌入主机端调用 `vx_plugin_dispatch_async(...)`。
3. **统一插件 C ABI、零拷贝封送与 BLAS 分流（`include/vx_hardware_runtime.h`、`runtime/`）**：
   - 暴露极简插件接口（`vx_plugin_alloc_and_transfer` / `dispatch_async` / `await_future` / `transfer_device_to_host` / `transfer_peer` / `free` / `control`）。
   - **零拷贝参数封送（`runtime/vx_kernel_launch.h`）**：MLIR 将每个 `memref` 展开为 `{allocated, aligned, offset, sizes..., strides...}`，与主机内存中的 memref 描述符逐字节同构；`vx_launch_build_params()` 直接取各字段地址拼出 `void* params[]` 交给驱动。
   - **厂商驱动与 BLAS 路由**：`cuda_dispatch.cpp` 通过 `dlopen("libcuda.so.1")` 动态加载 CUDA Driver API（`cuModuleLoadData` + `cuLaunchKernel`/`cuLaunchKernelEx`），纯 `kind=matmul` 直接分流 **cuBLAS**；`metal_dispatch.mm` 运行时编译 MSL、利用 UMA 与 `mmap` 实现权重零拷贝并按需触发 `VX_CTRL_WAIT_FOR_TENSORS`；`xpu_dispatch.cpp` 通过 SYCL kernel bundle 装载 SPIR-V 并复用 **oneMKL**；同一套 payload 还可经 `vx_wire.h` 透传到远程 `vx-worker` 执行。

### 5.2 Kernel 编程抽象模型

Vx 摒弃了 CUDA/Metal 的单线程 SPMD 视角（`threadIdx.x` + 手动 `__syncthreads()`），改为**“层级化、串行等价的结构化并行模型”**：

1. **词法区域即核函数**：`spawn on(Topology::Device) { ... }` 语义上完全等同于顺序执行，不引入 `Future`/`.await`，通过流排队和隐式等待实现底层重叠（`docs/spawn_on.md`）。
2. **三级结构化 `across` 循环**：严格按 `for ... across blocks` → `across subgroups` → `across lanes(N)` 嵌套，**去掉所有 `across` 关键字即为语义等价的串行循环**。`across lanes` 结束处自动插 barrier；块内/lane 外的写操作自动限定 `lane 0` 执行并后接同步；`blocks` 嵌套后支持尾代码（Tail），由最后完成的 block 借原子 arrival counter 接力收尾。
3. **片上内存与集体原语**：共享内存写为 `Tensor<..., Memory::SMEM>`；寄存器累加器写为 `Memory::REG` 或靠固定访问模式由编译器自动升格为每 lane 私有寄存器（失败发警告 `W1037`）；常用硬件指令封装为 `lanes::sum`/`max`/`argmax`/`sort`/`copy_async`/`copy_rows_async`/`scale_rows`/`prefetch` 以及子群矩阵乘 `@`。
4. **混合基数仿射无竞争证明（`src/hir/check/across_proof.rs`）**：静态验证不同迭代不写同一元素（支持 `blk / nt`、`blk % nt`、`(l % 32) / 4` 等整除取模拆解），并以 `Distinct<Tensor>` / `DisjointRanges<Tensor>` 覆盖 MoE 间接散射写。
5. **底层逃生舱**：提供内联 `mlir!` 块（如 `threads: 128`），允许在极限场景手写 MLIR 向量、MMA 与调度屏障。

### 5.3 能力边界与实测性能差距

这套抽象的实质是**用受限的表达自由度换取“编译期无竞争 + 串行等价 + 跨后端可移植”**，在真实高性能 GPU 负载上暴露出明显天花板：

| 层次 | 表现与仓库实测证据 |
| :--- | :--- |
| **甜蜜区** | 逐元素算子、归约（RMSNorm / Softmax / Argmax）、直方图原子计数、块内排序、MoE 分组散射写（`Distinct`/`DisjointRanges`）、常规分块算子。 |
| **性能天花板（远低于极限手写内核）** | ① **NVIDIA GEMM**（`benchmarks/gpu_gemm/README.md`）：A100 80GB 上 `4096³` bf16 GEMM，纯 Vx `across`（`v7`/`v8`，测于累加器全驻留寄存器之前）仅 **47.3 / 38.9 TFLOP/s**，对比 cuBLAS **260.1 TFLOP/s**（差距 > 5×）；② **Apple M4 FlashAttention / MoE**（`benchmarks/apple_gpu_mlir_kernels/README.md`）：纯 Vx 版 FlashAttention 比内联 `mlir!` 慢 **2.5–2.7×**；整条 Qwen3-Coder-30B-A3B 8k prompt 推理，纯 Vx 核 **6.98 ms/token**，改写为 `mlir!` 块后降至 **4.67 ms/token**（接近 llama.cpp 手写 Metal 的 **4.23 ms/token**）。根因是 `across` 将 lane 生命周期拆散在多个独立循环间，难以跨越带 barrier 的大循环持续把任意矩阵/标量攥在寄存器里自由排布与交错调度。 |
| **结构性硬边界（直接拒绝或不支持）** | ① **不支持 Warp Specialization（异构 Warp 分工）与多级异步乒乓流水**：现代 Hopper/Blackwell 极限内核依赖生产者 warp 专职 TMA + 消费者 warp 专职 WGMMA，而 `across subgroups` 要求同构执行与隐式同步；② **严格控制流与尺寸限制（`E6032`）**：block 内 lane 数须编译期常量且 `≤ 1024`，`across` 内禁 `break`/`continue`/`return`，grid 边界须 Host 预计算；③ **非仿射并行数据结构不可证**：动态任务队列、图遍历无锁写、多轮跨 block cooperative barrier 均超出仿射证明器范围；④ **存储与多卡工程限制**：无动态共享内存（Dynamic SMEM）、`Memory::REG` 每 lane 限 128 元素且仅允许 4 种固定用法、设备核不可返回自建张量（`E6030`）、当前单构建仅含单一 dispatch 库且单程序限单一 GPU 架构。 |

> **核心判断**：在 GPU 领域，**硬件利用率与性能本身就是核心价值**。为了“串行等价 + 静态无竞争”而锁死非对称 Warp 分工、跨 barrier 寄存器驻留与细粒度指令流水，会令语言陷入“**简单算子用不上新系统语言（Triton/`torch.compile` 已够用），关键热算子又跑不满显卡（被迫退回 cuBLAS 或手写 `mlir!` 逃生块）**”的夹心层困境。因此 Vx 在 GPU 核函数抽象这一块的长期实用价值较为有限。

---

## 6. 客观评估：亮点与当前局限

### 6.1 突出亮点

1. **极高的实证纪律与工程诚实度**：`docs/memory_algebra.md` 公开记录了多项预注册预测在真机（A100/H100/M4）上被证伪并当日回退的过程（如 `crossing: streamed`），以及测量工具误差审计；强制要求 `fleet/` 中每个硬件参数标注来源类别（`spec:` / `measured:` / `policy:`），严防“人为调参伪装成硬件事实”。
2. **垂直打穿的端到端可用性**：不仅停留在类型理论，已跑通 Llama 2 推理（`examples/llama.vx`）与外部仓库 `qwen-vx` 的 Apple Silicon GPU 推理，具备真实多硬件后端代码生成和 2,700+ 测试语料。
3. **高密度的形式化验证闭环**：将 Lean 4（语义证明）、TLA+（协议与调度模型检验）、herd7（内存模型）与 GenMC（直接检验编译产出的 LLVM IR）组合进同一仓库，并清晰界定每项保证的边界与盲区（`www/book/src/guarantees.md`）。

### 6.2 当前局限（`v0.0.5`）

1. **GPU 高层抽象难以充分挖掘硬件极限性能**：如 §5.3 实测所示，顶尖 GEMM 与 FlashAttention 场景仍不得不依赖 cuBLAS/oneMKL 分流或下沉至 `mlir!` 逃生块，削弱了“一门语言通吃所有芯片”的原始价值主张。
2. **内存代数尚未闭环为自动优化器**：单边固定延迟项 `α` 尚未实现（4 KiB 小包仅靠 `bytes/β` 误差达 `-98.4%`）；`--diagnostics-json` 已输出派生流量，但程序图 DAG（哪一区域产出被哪一区域消费的边）尚未对象化，自动布局优化器仍属未来工作。
3. **部分前端与验证特性尚未完全闭环**：结构体 `invariant` 目前仅靠模块字段封装保护，尚未接入 Z3 自动校验；包管理器尚未建成；字符串字面量转 `String` 在多处仍需 `unsafe { String::from_c_str(...) }`；Intel GPU 等非 NVIDIA 后端尚未全量覆盖 `lanes::copy_async`。
4. **重度外部工具链依赖**：强依赖较新的 **LLVM/MLIR 22** 与 **Z3**，构建和分发门槛较高，目前主要面向 Linux 与 macOS，Windows 原生支持较弱。

---

## 7. 对 Jenny 演进的五点直接启示

1. **明确避坑：不在通用系统语言内硬塞“串行等价 GPU 核函数 DSL”**：
   Vx 的实证案例表明，为了静态可证明性而牺牲底层 Warp 分工与寄存器/流水细粒度控制，会导致 GPU 核心算子无法吃满算力，最终退化为外调厂商库或手写 IR 逃生块。Jenny 若未来涉及 GPU/异构生态，应优先把精力放在 **Host 侧高可靠编排、清晰零拷贝 FFI / 插件 ABI 边界**，与成熟内核栈（CUDA / CuteDSL / Triton / 厂商 BLAS）协作，而非重复建设夹心层 GPU 核函数抽象。
2. **提前看清 `FlowContract` 边界的真实痛点，为 `R2`（`from` 标注）提供精准参照**：
   Vx 引入 `ensures !points_into(return, *self)` 的第一驱动力就是 **`Iterator::next`**（连续两次 `next()` 结果互不锁死 `self`）与多参查找函数 `find(v, key)`。Jenny 的 `FlowImpl` 已经解决了直接调用与跨模块调用场景，但在 **`trait` 方法（如 `P-23` 迭代协议）、`dyn Trait`、无源码 `.jni`** 走 `FlowContract` 时会遇到完全相同的保守锁死问题。未来 Jenny 按 [`core/03` 附录 B′.3](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md#b3-m4-%E5%90%AF%E7%94%A8-r2from-%E6%A0%87%E6%B3%A8%E7%9A%84%E4%BF%AE%E8%AE%A2%E7%89%88%E5%88%A4%E6%8D%AE) 评估是否启用 `R2` 时，**是否需要同时区分“允许 `In(self) → ret` 但禁用 `Place(self) → ret`”**（对应 Vx 的 `!points_into` vs `!reaches`）是值得重点验证的维度。
3. **“编译器推导 + 一键导出契约”的工作流契合 `.jni` 与 AI 编码**：
   Vx 的 `vxc --print-borrow-clauses` 能把编译器对函数体可证明的收窄子句直接打印为源码片段，供开发者或 AI 复制进函数/trait 签名以固化接口契约。若 Jenny 未来在 `.jni` 或 `trait` 上开放 `from` 收窄，同类工具链输出（例如集成进 `--ai-json` 与诊断 fix_recipe）能大幅降低人工和 AI 书写接口契约的成本。
4. **反向印证 Jenny “废除 `&T`/`&mut T` + `IsView` 一等类型化 + 显式 `own`” 的架构收益**：
   Vx 因保留通用引用类型 `&T`/`&mut T`，不得不承担重借用、型变位编码、悲观 Store Rule（`keeps`）等一整套复杂性，且其张量视图因复用 `Tensor` 类型名而必须维护脆弱的隐式视图表。Jenny 将常规借用压进参数意图三态、将视图提升为显式类型谓词、将静态不可判定的动态图交由 `handle`/`arena` 轨道，在心智负担与 AI 推理确定性上的结构优势得到了有力印证。
5. **同步令牌持有借用的模式可供后续并发/并行特性复用**：
   Vx 用借用检查器静态约束 `lanes::copy_async` 返回的同步 token（未 `.wait()` 既禁止读写底层 buffer 又禁止丢弃 token），与 Jenny 的 `borrow T` guard 及 `Fiber` 持有 `FrameBorrows` 思路高度一致；未来 Jenny 推进 `P-10`（结构化多核数据并行）或异步 DMA / I/O 缓冲所有权移交时可直接借鉴。

---

## 8. 参考来源索引

### 外部仓库（Vx `c1bf025e`）
- 概览与路线：`README.md`、`ROADMAP.md`、`Cargo.toml`
- 语言书籍与规范：`www/book/src/ownership.md`、`www/book/src/for-rust-programmers.md`、`www/book/src/contracts.md`、`www/book/src/guarantees.md`、`www/book/src/gpu.md`、`www/book/src/files-input-time.md`、`docs/lang/semantics.md`
- 核心架构与设计讨论：`docs/architecture_executive_summary.md`、`docs/memory_algebra.md`、`docs/discussions/borrow_facts_in_contracts.md`、`docs/gpu_backends.md`、`docs/spawn_on.md`、`docs/lane_reductions.md`、`fleet/h100-sxm.vx`
- 编译器借用检查与 GPU Lowering 源码：`src/borrow.rs`、`src/hir/borrow_cx.rs`、`src/hir/provenance.rs`、`src/hir/check/borrow_clauses.rs`、`src/hir/check/across.rs`、`src/hir/check/across_proof.rs`、`src/codegen/lower/across.rs`、`include/VxDialect.td`、`include/vx_hardware_runtime.h`、`src/dialect/VxLowering.cpp`、`src/dialect/MetalImage.cpp`、`runtime/vx_kernel_launch.h`、`runtime/cuda_dispatch.cpp`
- GPU 实测基准：`benchmarks/gpu_gemm/README.md`、`benchmarks/gpu_gemm/v8_tile_128x128_8_subgroups.vx`、`benchmarks/apple_gpu_mlir_kernels/README.md`

### 本仓库（Jenny 对照基线）
- [MEMORY.md](../../MEMORY.md)
- [core/02 所有权与借用](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)
- [core/03 视图与溯源](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)
- [规范总索引](../design/specs/README.md)
