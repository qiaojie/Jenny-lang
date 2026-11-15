> **历史归档声明（2026-11-15）**：本文件是基于已废弃的 **Jenny v2.0 旧规范**（`*T` / `^T` Immix GC 原型语法体系，已冻结于 [`docs/design/archive/v2.0/`](../../design/archive/v2.0/)）编制的旧版 `v0.2` 路线图。随 v2.0 规范整体放弃，本规划同步废弃，仅作历史演进查证保留，不作为现行研发依据。现行路线图见 [`ROADMAP.md`](../../../ROADMAP.md) 与新版 [`docs/roadmap/roadmap_v0.2.md`](../roadmap_v0.2.md)。

---

# Spinning Jenny `v0.2` 演进路线图（旧版归档：`Jenny-Std` v2.0 规范时期规划）

> **版本代号**：`v0.2.0` (`Jenny-Std`: Real-World Standard Library Construction Benchmarked Against Rust `std`)  
> **版本状态**：已废弃归档（随 v2.0 规范冻结整体放弃）  
> **核心战略转向（告别生造测试题，以 `std` 标准库建设作为真实业务演练场）**：  
> 在 `v0.1` 原型阶段，我们使用 25 道人工构造的微基准（`B01`~`B25`）跑通了概念验证，但生造测试题在规模、复杂度与外部效度上天然存在局限。  
> 进入 **`v0.2`**，我们将 **“从零构建 Jenny 官方核心标准库（`std::*`），并直接对标 Rust `core` / `alloc` / `std`”** 作为核心真实业务场景。每一份 `.jni` 蓝图与 `.jn` 实现都不再是一次性的跑分玩具，而是沉淀为 Jenny 语言的永久核心资产，同时在最硬核的系统级真实场景中检验 **多模块联编、双轨内存（`*T` / `*in(arena)` / `^T` Immix GC）、有状态 Fuzzing 与同模型跨语言（Jenny `std` vs Rust `std`）生成自愈率**。  
> **上级总索引**：[`ROADMAP.md`](../../../ROADMAP.md) · **上一版本归档**：[`roadmap_v0.1.md`](../roadmap_v0.1.md)

---

## 1. 为什么选择“建设 `std` 标准库（对标 Rust `std`）”作为 `v0.2` 的主战场？

1. **一石二鸟：既是最高含金量的真实系统业务，又是语言走向实用的必经基石**
   * 标准库（动态数组、哈希表、双向链表/LRU、UTF-8 字符串、缓冲 I/O、路径解析、格式化与二进制编解码）浓缩了系统编程中 **最真实的内存重分配（Realloc/Grow）、切片借用边界、哈希冲突处理、游标状态机与性能极限压榨**。
   * 相比人为编造的微基准，直接拿 **Jenny `std`** 对标 **Rust `std` (`alloc::vec`, `std::collections`, `std::io`, `core::str`)**，任何系统程序员和审稿人都能直观评判其真实含金量。
2. **天然契合 `.jni` 形式化契约与有状态结构体 Fuzzing (`--fuzz v2`)**
   * 标准库容器与 I/O 组件拥有极其严谨的数学不变量（例如 `Vec`: `len <= cap`；`HashMap`: 负载因子与键值一致性；`BufReader`: 缓冲区游标 `pos <= filled <= cap`；`String`: UTF-8 字节边界不变量）。
   * 用 `.jni` 的 `invariant` + `requires` + `ensures(old)` 表达 `std` 规范，再用有状态方法序列模糊测试（随机执行 10,000 次 `push / pop / insert / remove / reserve / seek`）与 Rust `std` 做差分对比，是最严苛的工业级实战检验。
3. **倒逼编译器补齐“泛型容器、多模块 `import std::*` 与真实 Immix GC”三大能力**
   * 要写出真正可用的 `std::collections` 和 `std::io`，编译器必须支持跨文件模块导入（`import std::mem` $\rightarrow$ `std::collections` $\rightarrow$ `std::io`）、参数化容器类型以及真正的 64KB 块结构 Immix 回收器。

---

## 2. `v0.2` 双轨全景架构图（以 `std::*` 建设为核心驱动）

```mermaid
flowchart TB
    subgraph CompilerTrackV02["第一轨：面向 std 建设的编译器与运行时硬化轨 (Compiler & Runtime Track v0.2)"]
        direction LR
        C1["M0.2.1: 多模块包系统与泛型容器支持\n【import std::* + 跨文件 .jni 防火墙 + 容器单态化/字典传递】"]
        C2["M0.2.2: 64KB 块结构 Immix GC 与底层内存原语\n【std::mem (*T 扩容/拷贝 + *in(arena) + ^T 64KB Immix 块回收)】"]
        C3["M0.2.3: 有状态容器方法序列 Fuzzing 与差分验真\n【随机 10,000 步 push/insert/remove/read + --diff 对标验真】"]
        C4["M0.2.4: 统一 jenny CLI 与全分支 E0108 契约检查\n【合并 jenny_nano/flow + 全控制流路径 ensures 赋值校验】"]
        C1 ==> C2 ==> C3 ==> C4
    end

    subgraph StdAndModelTrackV02["第二轨：Jenny std 标准库实战建设与对标 Rust std 实证轨 (Std & PL-LLM Track v0.2)"]
        direction LR
        S1["P0.2.1: 核心五大标准库模块集群建设 (std/*)\n【std::mem / std::str / std::collections / std::io / std::codec】"]
        S2["P0.2.2: 同模型跨语言真实对标实验 (Jenny std vs Rust std)\n【qwen2.5-coder 3B/7B 实现同规格标准库组件 + 快修消融实验】"]
        S3["P0.2.3: 双 Agent 协同构建标准库实战\n【Architect 大模型撰写 std/*.jni 契约 -> 本地 3B 模型合成 std/*.jn】"]
        S4["P0.2.4: 原生性能对标 (Jenny C99 -O3 vs Rust std -O3)\n【吞吐量、延迟、峰值内存 RSS 与跨模块 .jni ECC 上下文节省率】"]
        S1 ==> S2 ==> S3 ==> S4
    end

    C1 -.-> S1
    C2 -.-> S1
    C3 -.-> S2
    C4 -.-> S3
```

---

## 3. `v0.2` 核心实战标的：Jenny 标准库五大模块集群 (`std/`) 对标 Rust `std`

当时拟建立官方标准库目录（其原型产物现归档于 [`library/archive/v2.0_std/`](../../../library/archive/v2.0_std/)），分五大模块集群对标 Rust `core` / `alloc` / `std`：

| 标准库模块集群 (`std/`) | 包含的核心组件 (`.jni` + `.jn`) | 直接对标的 Rust `std` 模块 | 核心考察的真实系统痛点与 Jenny 特性 |
| :--- | :--- | :--- | :--- |
| **1. `std::mem` & `std::slice`**<br>底层内存、动态缓冲区与区域池 | • `RawBuf` / `ByteBuf` (`*T` 动态扩容、`reserve`、`split_at`)<br>• `Arena` (`*in(arena) T` 区域分配器与批量重置)<br>• `GcPool` (`^T` 64KB Immix 块分配与统计接口) | `alloc::raw_vec::RawVec`<br>`core::slice`<br>`typed_arena` | • 原生堆 `*T` 2 倍扩容重分配与异常安全（零泄漏）<br>• 切片边界 `invariant (len <= cap)` 与零拷贝子切片视图 |
| **2. `std::collections`**<br>核心数据结构与容器库 | • `Vec<T>` / `IntVec`（动态连续数组）<br>• `VecDeque`（双端环形队列，升级自 `B01`）<br>• `HashMap`（开放寻址 Robin Hood / SwissTable 哈希表）<br>• `LruCache`（**基于 `^T` 双向链表 + 哈希表** 的全功能容量淘汰缓存，升级自 `B16`）<br>• `BTreeMap` / `Skiplist`（有序映射，用 `^T` 或 Arena 节点实现） | `alloc::vec::Vec`<br>`std::collections::VecDeque`<br>`std::collections::HashMap`<br>`std::collections::LinkedList` / `BTreeMap` | • 跨语言对标场：Rust 写 `LinkedList` / `LruCache` / `BTreeMap` 涉及 `unsafe` 裸指针与复杂生命周期；旧版尝试用 `*T` 与 `^T` + `invariant` 实现 |
| **3. `std::str` & `std::fmt`**<br>字符串视图、构建器与格式化 | • `StrView`（UTF-8 校验、零拷贝 `split` / `trim` / `find` / `parse_int`）<br>• `StringBuf`（独占堆 `*StringBuf` 动态拼接与格式化 `fmt`）<br>• `InternPool`（基于 `*in(arena)` 的字符串驻留池） | `core::str`<br>`alloc::string::String`<br>`core::fmt` | • 自动推导含 `str` 的栈绑定视图 `struct`（`E0203` 逃逸拦截）<br>• 零分配切片解析与确定性堆字符串构建 |
| **4. `std::io` & `std::path`**<br>缓冲流式 I/O、游标与路径规范化 | • `Cursor`（内存字节流读写游标，`seek` / `read_exact`）<br>• `BufReader` & `BufWriter`（带内部缓冲区的流式读写器，`delegate` 组合转发）<br>• `PathBuf` & `PathView`（跨平台路径分割、规范化与父子拼接） | `std::io::Cursor`<br>`std::io::{BufReader, BufWriter}`<br>`std::path::{Path, PathBuf}` | • 多模块依赖（`std::io` 导入 `std::mem` 与 `std::str`）<br>• 三层错误截断 `T ! (IoError \| AnyError)` 与 `delegate` 零样板包装 |
| **5. `std::sync` & `std::codec`**<br>并发通道、状态机与标准编解码 | • `MpscRing`（有界多生产者单消费者通道）<br>• `Varint` / `JsonScanner` / `Crc32`（标准二进制与文本编解码器，`@spin` 白盒生成 + C FFI 硬件加速） | `std::sync::mpsc`<br>`serde` / `prost` 核心子集 | • `@spin` 白盒代码生成在标准库协议层的真实应用<br>• 零胶水 C FFI (`import c`) 封装底层系统调用与硬件指令 |

---

## 4. `v0.2`（旧版）详细里程碑与准出门禁

### 第一轨：编译器与运行时硬化轨 (`Compiler Track v0.2`)

1. **`M0.2.1`：包管理系统（`spindle` & `Tapestry.toml`）、跨文件 `import std::*` 与容器类型支持（参见 [v2.0 模块十二规范归档](../../design/archive/v2.0/specs/12_package_management_and_module_system.md)）**
   * 实现 `Tapestry.toml` 清单解析、`Tapestry.lock` 双哈希锁定（`jni_abi_hash` + `jn_impl_hash`）与包级 `allow_effects` 供应链权限防火墙（**`E0503_PACKAGE_EFFECT_ESCALATION`**）；
   * 实现 `import std::mem`、`import std::collections::{Vec, HashMap}` 与 `pkg.jni` 门面重导出（`pub import`），静态拦截通配符导入（**`E0501`**）、模块循环依赖（**`E0502`**）与跨包可见性越权（**`E0505`**），自动生成 C99 接口头文件 `.jenny-cache/c99/<pkg>__<mod>.h`；
   * 支持标准库容器所需的基础泛型/单态化或类型参数化模板（如 `Vec<T>`、`HashMap<K, V>`、`Option<T>`）。
2. **`M0.2.2`：64KB 块/行结构 Immix 回收器 (`jenny_rt.h`) 与 Sanitizer 安全门禁**
   * 替换 `jenny_rt.h` 中 1,024 槽位的 `calloc` 注册表，实现 64KB Block + 128B Line 线性碰撞分配与标记-区域回收。
   * 集成 `clang -fsanitize=address,undefined`（ASan/UBSan）编译门禁。
3. **`M0.2.3`：面向 `std` 容器的有状态方法序列 Fuzzing (`--fuzz v2`) 与差分验真 (`--diff`)**
   * 针对 `std::collections::{Vec, VecDeque, HashMap, LruCache}` 与 `std::io::{Cursor, BufReader}`，自动合成 10,000 步随机方法调用序列并校验契约。
4. **`M0.2.4`：统一 `jenny` CLI 与全路径控制流契约检查 (`E0108 v2`)**
   * 合并 `jenny_nano.py` 与 `jenny_flow.py` 为统一的 `jenny` CLI。

---

### 第二轨：`std` 标准库实战建设与对标 Rust `std` 实证轨 (`Std & PL-LLM Track v0.2`)

1. **`P0.2.1`：完成 Jenny `std` 五大核心模块集群（15~20 个标准库组件）的落地与验真**
2. **`P0.2.2`：同模型跨语言实战对标实验（用 `qwen2.5-coder:3b/7b` 写 Jenny `std` vs 写 Rust `std` 组件）+ 消融实验**
3. **`P0.2.3`：基于 `std` 的多模块构建与双 Agent 端到端演练**
4. **`P0.2.4`：Jenny `std` (`clang -O3`) vs Rust `std` (`rustc -O3`) 原生运行时性能对标**

---

## 5. 旧版阶段推进记录（v2.0 原型时期历史存档）

1. 第一阶段 `v0.2-alpha1`（2026-10-18，v2.0 原型，已归档）：[`docs/tests/archive/v0.2_alpha1_std_and_spindle_report.md`](../../tests/archive/v0.2_alpha1_std_and_spindle_report.md)
2. 第二阶段 `v0.2-alpha2`（2026-10-18，v2.0 原型，已归档）：[`docs/tests/archive/v0.2_alpha2_std_and_semver_report.md`](../../tests/archive/v0.2_alpha2_std_and_semver_report.md)
3. 后续说明：2026-10-21 对 v2.0 规范开展六步纸面推演确认 100 项结构性缺陷（[`v2.0_spec_dry_run_conclusion_report.md`](../../design/archive/v2.0/tests/v2.0_spec_dry_run_conclusion_report.md)），v2.0 规范及同期原型编译器、原型标准库整体归档冻结，本路线图随之废弃。
