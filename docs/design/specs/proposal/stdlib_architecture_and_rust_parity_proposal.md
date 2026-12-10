# P-36：Jenny 标准库（`library/std/`）四层模块架构、Rust/C++ 平滑迁移映射总则与符号查询机制提案

- **编号：** P-36
- **状态（2026-12-02 Phase 1.1 前端清障实施完成）：** `Std-Prep-Frontend` 实施单 [`T-20261202-std-prep-frontend`](../../../log/tasks/T-20261202-std-prep-frontend.md) 自检通过，待独立验收（`D339` / `D340` / `D346` 与对应 `next/02`、`next/03`、`core/04`、`core/05`、`surface/02` 规范同步已落地；`P-36` 其余内建补缺与 `std` 模块建设待后续 `Builtin-Prep` 与 `Wave 1A/1B` 继续落地）。 → **`Std-Prep-Frontend`（Phase 1.1）已验收（报告 2026-12-02_std_prep_frontend_acceptance_rework.md）**
- **状态：** **已拍板（`v2` + [附录 D](#附录-d用户拍板结论2026-12-02)，2026-12-02：初审见[附录 A](#附录-a独立红队评审报告2026-12-02)，修订对账见[附录 B](#附录-bv2-修订逐项对账表2026-12-02)，定点复核见[附录 C](#附录-c独立红队-v2-定点复核结论2026-12-02)；`P36-Q1`～`Q12` 全部拍板定案，待按 Phase 1.1～Wave 1A 分步落地）**
- **级别：** A 级语言与标准库架构变更（确立 `library/std/` 四层 19 模块正交边界、全库 `isize` 尺寸契约、Rust/C++ 平滑迁移 6 条机械映射总则、核心模块接口契约草案及编译器内建 `jenny query` 查询机制；关联前置内建补缺提案 [`P-37`](../../archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)、内建点调用评估单 [`builtin_inherent_impl.md`](../../../ledger/builtin_inherent_impl.md) `BI1` 及编译器清障项 [`D133`](../../../ledger/compiler.md#d133)、[`D339`](../../../ledger/compiler.md#d339)、[`D340`](../../../ledger/compiler.md#d340)、[`D341`](../../../ledger/compiler.md#d341)）
- **来源：** 2026-12-01～12-02 标准库接口与模块划分专题讨论（对接 [`2026-12-01_std_modules_and_interfaces_plan.md`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) `v2`、[`2026-11-28_phase1_std_construction_plan.md`](../../../plan/archive/2026-11-28_phase1_std_construction_plan.md) `v4` 与 [`compiler_query_and_audit_design.md`](../../tools/compiler_query_and_audit_design.md)）
- **协同与承接关系：**
  - 统领并对齐 [`P-03`（标准库核心容器 `HashMap`/`HashSet`/`VecDeque`）](../../archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md) Part B（统一修正其历史草案残留的 `usize` 为 `isize`，补齐无 `&V` 引用类型下的双轨元素访问模型，并收紧 `next/02 §5.1` `WHITE_BOX` 白盒容器范围）；
  - 衔接 [`P-05`（`String` ASCII 快速路径）](../../archive/v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md)、[`P-06`（以 `StringBuilder` 承接并取代原 `StringBuf` 命名，`Format` 归 `std.fmt`）](./string_formatting_builder_and_literals_proposal.md)、[`P-09`（`Instant`/`Duration`）](./time_clock_and_fiber_timeout_proposal.md)、[`P-23`（统一 `iter fn` 迭代协议）](./builtin_iteration_declaration_proposal.md) 与 [`P-37`（`library/builtin/` 底座补缺 `BG1`～`BG6` + `D170`/`D335`～`D338`）](../../archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)。
- **拍板前：** 不修改任何现行规范卷（`core/`、`surface/`、`next/`）、`library/builtin/*.jni` 真值源、编译器或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 动机与现状实测

### 1.1 要解决的四项结构性问题

在启动 `std_factory` 规模化建设 `library/std/` 前，现行基线与早期建设草稿存在四项必须先行收敛的顶层问题：

1. **缺乏统一的标准库分层架构与精确效果传导边界**：
   - 当前 [`library/std/`](../../../../library/std/CHECKLIST.md) 仅含 Stage 1 的 7 个最小桩模块（`mem`、`math` 及空桩 `io`、`fs`、`net`、`env`、`process`）；
   - 早期草稿将实现子文件直接暴露为三级模块（如 `std.str.transform`、`std.slice.ops`），并混入了细碎模块（`std.bits`、`std.ascii`）及特定业务练习题（`std.codec.arena_kv`）；
   - 同时，[`effect_inferencer.ts`](../../../../compiler/src/verify/effect_inferencer.ts) 对 `STD_TAGS`（`io/fs/net/env/process`）整模块硬编码注入宿主标签，却在 `:72-82` 丢弃了一切非 `STD_TAGS` 的 `std.*` 模块调用边（红队探针 `R17` 证实会漏传导 `std.collections` / `std.time` 内部的能力与域局部事实，已登记 [`D339`](../../../ledger/compiler.md#d339)）——必须在架构层隔离纯计算与宿主模块，并在检查器层打通精确函数级效果传导。
2. **尺寸与下标类型历史漂移（`usize` vs `isize`）**：
   - 现行 [`core/01_types.md`](../reference/02_type_system.md) §2（`P-17`）已将内建序列 `.len()` / `.cap()` 与下标统一为有符号 `isize`，但 `P-03` 早期容器草案仍混写 `usize` / `usize?`，若不统一封死，极易在 `len - k` 运算中重演无符号下溢回绕漏洞。
3. **缺少从 Rust / C / C++ 标准库平滑迁移的确定性签名映射规则**：
   - Jenny 不引入 `&T` / `&mut T` / `Option<&V>` 与生命周期 `'a`，且禁止 `String → str`、`Vec<T> → []T` 隐式退化（`P-25`），亟需全库统一的机械映射公式（命名直通、有符号尺寸、参数三态、零 `'a` 子视图、双轨单元素访问、非错误双态枚举）。
4. **`library/builtin/` 底座缺口、编译器配对合并/白盒谓词隐患与零猜测符号查询需求**：
   - 内建底座缺口 `BG1`～`BG6` 已集中由配套提案 [`P-37`](../../archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) 承接；
   - 红队实测还检出了 `WHITE_BOX` 误放 `LruCache` 跨线程 `Send`（`D339`）、配对 `.jni`+`.jn` 双固有 `impl` 触发 `TyCoverageError` ICE 及 `std/mem/mod.jni` 阻断下游 `run`（[`D340`](../../../ledger/compiler.md#d340)）、`[]T`/`[N]T` 扩展 Trait 分派未接通（[`D341`](../../../ledger/compiler.md#d341)）等前置清障项，并需落地 `jenny query` 消除模型盲猜导入路径。

### 1.2 基线探针与红队多模块探针实测汇总

7 组基线探针与红队 17 组多模块对抗探针（关键复现存档于 [`docs/tests/2026-12-02_p36_p37_review_probes/p36/`](../../../tests/2026-12-02_p36_p37_review_probes/README.md)）实测结果如下：

| 探针编号 | 探针场景与代码要点 | 现行 `jenny check / run` 实测结果 | 揭示的架构事实与清障指向 |
| :--- | :--- | :--- | :--- |
| **`P1`～`P3`** | `mem.swap(mut v[0], mut v[1])`；`s.as_bytes()`；`sb[0]` | ❌ 分别报 **`E0106`**、**`E0339`**、**`E0339`** | 证实 `BG1`、`BG2`、`BG3` 阻塞事实，由配套提案 [`P-37`](../../archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) 闭环 |
| **`P4` / `R01b` / `R05b` / `R07`** | 门面 `mod.jni` 显式花括号 `pub import sub.{StrExt, ...}`，外部包仅写 `import std.str` 对 `str`/`String`/`literal`/`Vec<T>`/`char` 点调用 | ✅ `check` 与 `run` **退出码 `0`（pass）**（注：无花括号 `pub import sub` 仅导出子模块名，报 `E0347`，见 `R01`） | 证实名义内建/`str`/标量的跨包扩展 Trait 已通，且门面 `mod.jni` **必须写显式花括号成员重导出** |
| **`P4b` & `R03b` / `R04b`** | 内建宿主未覆写 Trait 默认方法（`P4b`）；`impl<T> SeqExt<T> for []T` 与 `[N]T` 点调用（`R03b`/`R04b`） | ❌ `check` 均报 **`E0339`**；`[]T`/`[N]T` `--unchecked run` 报 `illtyped` | 登记 [`D341`](../../../ledger/compiler.md#d341)：若 `Q3` 选扩展 Trait，须在 `Builtin-Prep-3` 打通 `TypeSlice`/`TypeArray` 分派与默认方法查找 |
| **`P5` / `R02`** | 跨模块/跨门面链式调用 `mk_string().head2()` 返回悬垂 `str` | ✅ 准确静态报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`** | 证实跨包门面下 `core/03` `FlowImpl` 对 `Place(self) → ret` 溯源 100% 健全 |
| **`P6` vs `R17`** | 纯包调 `std.fs.exists`（`P6`）vs 调含 `IO`/`AllocHandle` 的 `std.time`/`std.collections`（`R17`） | `P6` 报 **`E0204`**；❌ `R17` **0 诊断漏放**！ | 登记 [`D339`](../../../ledger/compiler.md#d339) 后半：必须修复 `effect_inferencer.ts` `aliasTable` 跨模块调用边 |
| **`R09c` & `R10`** | 配对 `.jni`+`.jn` 双固有 `impl`（`V: NonView` + `V: NonView + Clone`）；无可变下标 `SlotBuf` 调 `f(mut buf[0].value)` | ❌ `R09c` 抛 **`TyCoverageError` ICE**；`R10` 报 **`E0106`** | 登记 [`D340`](../../../ledger/compiler.md#d340)（修复 `mergePairedAst` 约束键）并联动 `P-37` 开放 `SlotBuf` 已占用槽 `index_mut_place` |
| **`R11b` & `R11c`** | 含 `handle(own)` 的 `LruCache` 传给 `require_send`；下游 `import std.mem` 跑 `jenny run` | ❌ `R11b` **0 诊断漏放 `Send`**；`R11c` 触发 `std.mem` 测试段 `unrunnable` | 登记 [`D339`](../../../ledger/compiler.md#d339) 前半（收紧 `WHITE_BOX` + `Q9` 优选 `SlotBuf` 实现 `LruCache`）与 [`D340`](../../../ledger/compiler.md#d340)（修 `std.mem` 测试段） |

---

## 2. 核心设计取舍（A 心智负担 / B 形式化安全 / C 零成本）

遵循 [`lessons.md`](../../../rules/lessons.md) 第 1 条与 [`design_principles.md`](../../../rules/design_principles.md)：

1. **保 A（极低心智负担、AI 首稿友好、Rust/C++ 零摩擦迁移）**：
   - 对外收口为**两级扁平模块门面**（`import std.<domain>`，门面 `mod.jni` 以显式花括号 `pub import std.<domain>.<sub>.{...}` 聚合导出公开项），配合**编译器内建 `jenny query` 命令**，让模型与开发者零猜测定位模块与签名；
   - 方法命名与语义边界全面对标 **Rust `core` / `alloc` / `std`**，并在二分上下界、数论等高频处同步提供 C++ `<algorithm>` / `<numeric>` 标准名。
2. **保 B（L0 内存安全、并发 `Send`/`Sync` 诚实归纳、算术防回绕与效果最小化）**：
   - 全库尺寸、容量、下标统一采用有符号 **`isize`** / **`isize?`**（值位置直接写 `idx` 隐式可空提升或 `null`，严禁在值位置误写仅限模式的 `some(idx)`）；
   - 容器单元素访问采用 **`V: Clone` 按值返回 `get` + 任意 `UniqueMove` 闭包原地借用 `with` / `modify`** 双轨制，联动 `P-37` `SlotBuf` 已占用槽 `index_mut_place` 保证闭包抛可恢复故障时容器元素零丢失、探测链不变量 100% 完好；
   - 收紧 `predicates.ts` `WHITE_BOX` 仅限内建 `Vec` 与 `SlotBuf`，使所有纯 `.jn` 标准库容器诚实走结构体字段归纳；`LruCache` 优选基于 `SlotBuf` + `isize` 下标双向链表实现（100% 零 `raw` 指针、连续缓存局部性优异、零 `AllocHandle` 污染且天然 `Send + Sync`）。
3. **C（运行期零开销）作为实现期优化目标**：
   - 字符串与切片切分返回零分配视图 `str` / `[]T`；原地排序 `sort_unstable`、反转、旋转基于内建 `swap(i, j)`（`BG1`）实现 $O(1)$ 额外堆分配。

---

## 3. `library/std` 四层模块划分与准入边界

### 3.1 模块组织三原则

1. **对外两级扁平门面（显式成员重导出）+ 对内小文件切片**：
   - 外部调用统一面向 **`import std.<domain>`**；
   - 大模块内部按职责拆分为 150～300 行子文件（如 `slice/{ops, search, sort}`），由 `library/std/<domain>/mod.jni` 通过**带花括号的显式成员重导出 `pub import std.<domain>.<sub>.{Sym1, Sym2, ...}`** 统一聚合导出（注：无花括号 `pub import` 仅导出子模块名，不平坦导出符号）；
   - **唯一三级例外**：多格式无状态编解码 `std.codec.{hex, base64, varint}`，因各格式均含同名 `encode` / `decode` 函数及专属错误类型，保留三级子模块最正交清晰。
2. **纯计算与宿主能力硬隔离 + 函数级精确效果传导**：
   - Layer 1（5 模块）与 Layer 2（6 模块）全部推导效果恒为 $\emptyset$（`Pure`），且容器实现依赖 [`D133`](../../../ledger/compiler.md#d133)（`DropEff` 自定义 `drop` 效果推导）；
   - Layer 3（6 模块）承载宿主能力；对于同时含纯值 `Duration` 与宿主时钟 `Instant`/`SystemTime` 的 `std.time`，通过修复 [`D339`](../../../ledger/compiler.md#d339)（`effect_inferencer.ts` 跨模块调用边）+ 仅在底层时钟宿主原语上打标，确保纯包调用 `Duration` 恒为 $\varepsilon = \emptyset$。
3. **严控 `std` 边界**：
   - 在 `P-37` `BG4` 补齐整数位方法后，**合并 `bits` 进 `std.math`**、**合并 `ascii` 进 `std.str`**、**剔除业务练习题 `arena_kv`**；`json`/`toml`/`regex`/`http`/CLI 框架一律归二期官方包。

### 3.2 四层 19 模块全景依赖图与职责表（前三层 17 个同步模块 + 第四层 2 个并发模块）

```mermaid
flowchart TD
    B["语言内建底座 library/builtin (零 import 全局可用 · P-37 补齐 BG1-BG6)<br/>标量 · bool/char · str/String · [N]T/[]T/Vec · SlotBuf · BumpArena · Eq/Ord/Hash/Clone"]
    L1["Layer 1：纯值、序列与文本原语层 (5 模块 · Pure)<br/>std.mem · std.cmp · std.math · std.slice · std.str"]
    L2["Layer 2：纯内存容器、哈希、编解码与词法层 (6 模块 · Pure)<br/>std.hash · std.collections · std.codec · std.fmt · std.path · std.rand"]
    L3["Layer 3：宿主系统与外部能力层 (6 模块 · Tapestry.toml 门禁)<br/>std.io · std.fs · std.net · std.env · std.process · std.time"]
    L4["Layer 4：结构化并发与同步层 (2 模块 · 随 next/02 Stage 3 演进)<br/>std.fiber · std.sync"]

    B --> L1 --> L2 --> L3 --> L4
```

| 层级 | 公开模块路径 | 效果域 | 对内物理拆分 | 核心公开职责 | 前置依赖 |
| :---: | :--- | :---: | :--- | :--- | :--- |
| **L1** | `std.mem` | $\emptyset$ | `mem/mod`（已有） | `swap`、`replace`、`take` 所有权槽位原语（修 `D340` 测试段） | 已落地（修 `D340`） |
| **L1** | `std.cmp` | $\emptyset$ | `cmp/mod` | `min`、`max`、`clamp`、`min_by`/`max_by`、`then_ordering`、`Reverse<T>` | 无 |
| **L1** | `std.math` | $\emptyset$ | `math/{int, float}` + `mod` | 数学常量、欧几里得除余、`gcd`/`lcm`/`midpoint`、2 的幂次、初等浮点数学函数 | `P-37` (`BG4`, `BG5`) |
| **L1** | `std.slice` | $\emptyset$ | `slice/{ops, search, sort}` + `mod` | 切片匹配/切分、二分与上下界查找、原地反转/旋转/填充、稳定与不稳定排序 | `P-37` (`BG1`), `D340`, `D341` |
| **L1** | `std.str` | $\emptyset$ | `str/{ascii, search, transform, num, builder}` + `mod` | 字符串查找/修剪/切分/替换、ASCII 分类转换、数值严格解析、`StringBuilder` | `P-37` (`BG2`, `BG6`, `D170`), `BI1` |
| **L2** | `std.hash` | $\emptyset$ | `hash/mod` | 流式 `Hasher` trait（`finish -> u32`，按已落地 `P-40 v1.1`）、`Fnv1a32`、`fmix32`/`mix32`、64 位 `Fnv1a64`/`SipHasher13`（`finish_u64 -> u64`） | `P-37` (`BG4`), `P-40` |
| **L2** | `std.collections` | $\emptyset$ | `collections/{bit_set, vec_deque, binary_heap, flat_map, hash_map, hash_set, lru_cache}` + `mod` | 位图、环形双端队列、二叉堆、有序紧凑表、键值映射、集合、定容 LRU | `P-37` (`BG1`, `BG3`, `BG4`), `D133`, `D339`, `D340` |
| **L2** | `std.codec` | $\emptyset$ | `codec/{hex, base64, varint}` + `mod` | Hex、标准/URL-Safe Base64、LEB128/ZigZag 变长整数无状态编解码 | `P-37` (`BG2`, `BG6`, `D170`) |
| **L2** | `std.fmt` | $\emptyset$ | `fmt/mod` | 结构化格式化缓冲 `Formatter` 与 `Format` 契约 | `P-06` |
| **L2** | `std.path` | $\emptyset$ | `path/mod` | 纯词法跨平台路径拆分、拼接（`join`）、扩展名提取与词法规范化 | `std.str` |
| **L2** | `std.rand` | $\emptyset$ | `rand/mod` | 确定性伪随机协议 `Rng` trait、`SplitMix64`、`Pcg64`、切片洗牌 `shuffle` | `P-37` (`BG1`, `BG4`) |
| **L3** | `std.io` | `IO` | `io/mod` | 标准流读写、`Read` / `Write` / `Cursor` / `BufReader` / `BufWriter`、`IoError` | `BG7` |
| **L3** | `std.fs` | `FileSystem` | `fs/mod` | `File` 句柄、整文件快捷读写、目录操作与元数据 | `BG7`, `std.path` |
| **L3** | `std.net` | `Net` | `net/{addr, mod}` | 纯值 `IpAddr` / `SocketAddr` + TCP / UDP 连接与监听 | `BG7` |
| **L3** | `std.env` | `Env` | `env/mod` | 环境变量读取、命令行参数 `args()`、工作目录与临时目录 | `BG7` |
| **L3** | `std.process` | `Process` | `process/mod` | 结构化 `Command` 子进程执行、管道与退出状态 `ExitStatus` | `BG7` |
| **L3** | `std.time` | 纯值 / 时钟 | `time/{duration, mod}` | 纯值 `Duration`（$\varepsilon = \emptyset$，Wave 1A 先行）+ 单调时钟 `Instant` / 墙钟 `SystemTime` | `D339`, `BG7`, `P-09` |
| **L4** | `std.fiber` / `std.sync` | 并发/`Lock` | `fiber/*`, `sync/*` | 结构化纤程作用域、`Channel<T>`、同步原语 | `next/02` (Stage 3) |

---

## 4. Rust / C++ 平滑迁移 6 条机械映射总则与核心接口契约（已与接口规划清单 `v2` 全量拉齐）

### 4.1 全库统一的 6 条机械映射总则

| 规则编号 | Rust / C++ 标准库原型 | Jenny `std` 映射规范 | 形式化安全与设计理由 |
| :-: | :--- | :--- | :--- |
| **R-Map-1**<br>命名直通 | `snake_case` 方法/函数、`PascalCase` 类型 | **1:1 同名对齐 Rust `std`**；在二分上下界、数论等处同步提供 C++ STL 标准名（`lower_bound`/`upper_bound`/`gcd`/`lcm`） | 零新造词汇，直接命中 LLM 高频先验与系统程序员直觉 |
| **R-Map-2**<br>有符号尺寸 | `usize` / `size_t`、`Option<usize>` | 统一映射为 **`isize`**（配 `ensures result >= 0`）与 **`isize?`**（命中直接返回 `idx`，未命中返回 `null`；禁止在值位置写 `some(idx)`） | 消除 `len - k` 在 `len < k` 时的无符号巨数回绕隐患 |
| **R-Map-3**<br>参数三态 | `&T` / `&[T]` / `&str`<br>`&mut T` / `&mut [T]`<br>按值消费 `T` | 默认只读形参 `x: T` / `s: []T` / `s: str`<br>可变借用 **`mut x: T`** / **`mut s: []T`**（修饰符严格前置）<br>所有权移入 **`own x: T`** | 严格对应 Jenny 参数三态公理；标量与临时右值传给 `own` 形参在调用点免写 `own`（`D114`） |
| **R-Map-4**<br>子视图返回 | `&'a str`、`Option<&'a str>`、`(&'a [T], &'a [T])` | 直接返回 **`str`**、**`str?`**、**`([]T, []T)`**（零生命周期参数 `'a`） | 由 `core/03` `FlowImpl` 自动推导来源令牌并在悬垂时静态报 `E0207`（探针 `P5`/`R02` 已验证） |
| **R-Map-5**<br>单元素访问 | `Option<&V>` / `Option<&mut V>`（如 `HashMap::get` / `get_mut`） | **双轨承接（前置修复 `D340` 配对双固有 `impl` + `P-37` `SlotBuf` 已占用槽 `index_mut_place`）**：<br>① `V: NonView + Clone`：`get(self, k: K) -> V?` 直接返回值；<br>② 任意 `V: NonView`：`with<R>(self, k: K, f: fn(V) -> R) -> R?` 与 `modify<R>(mut self, k: K, f: fn(mut V) -> R) -> R?` | 在不引入 `&V` / `&mut V` 局部引用的前提下，同时满足值读取便利性与 `UniqueMove` 零搬移、故障安全原地读写，且闭包重入被借用锁静态拦截 |
| **R-Map-6**<br>非错误双态 | `Result<usize, usize>`（如 `slice::binary_search`） | 具名枚举 **`pub enum SearchResult { Found(isize), NotFound(isize) }`** | Jenny 的 `T ! E` 仅用于 `error` 类型异常流，不混用错误通道承载正常插入位点 |

---

### 4.2 Layer 1 核心模块接口契约（与 `std_modules_and_interfaces_plan.md` `v2` 1:1 一致）

#### 4.2.1 `std.cmp`（对标 Rust `core::cmp`）
```jenny
module std.cmp

pub fn min<T: Ord>(own v1: T, own v2: T) -> T
pub fn max<T: Ord>(own v1: T, own v2: T) -> T
pub fn clamp<T: Ord>(own v: T, own min_val: T, own max_val: T) -> T
  requires min_val <= max_val

pub fn min_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T
pub fn max_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T
pub fn min_by_key<T, K: Ord>(own v1: T, own v2: T, key_fn: fn(T) -> K) -> T
pub fn max_by_key<T, K: Ord>(own v1: T, own v2: T, key_fn: fn(T) -> K) -> T
pub fn then_ordering(first: Ordering, second: Ordering) -> Ordering
pub fn then_with(first: Ordering, f: fn() -> Ordering) -> Ordering

// 条件实现 Eq(T: Eq)、Ord(T: Ord)、Hash(T: Eq + Hash，遵守 next/01 §1.2 成组铁律)、Default(T: Default)、Clone(T: Clone)
pub struct Reverse<T> {
  pub value: T,
}
```

#### 4.2.2 `std.math`（合并原 `bits`）
- **常量（`math/mod.jni`）**：`PI`、`TAU`、`E`、`SQRT_2`、`FRAC_1_SQRT_2`、`FRAC_PI_2`、`FRAC_PI_4`、`LN_2`、`LN_10`、`LOG2_E`、`LOG10_E`（及 `_F32` 对称常量）。
- **整数与位幂算子（`math/int.jni`，兼容 Stage 1 `_i64` 命名）**：
  - 欧几里得除余：`div_euclid_i64`、`rem_euclid_i64`、`div_euclid_isize`、`rem_euclid_isize`（`requires b != 0`，`ensures result >= 0`；明确约定 `MIN.div_euclid(-1)` 溢出触发 `INTEGER_OVERFLOW`，而 `MIN.rem_euclid(-1) == 0` 不溢出，对齐 Rust）；
  - 数论与中点：`gcd_u64`、`gcd_i64`、`lcm_u64 -> u64?`、`midpoint_i64`、`midpoint_isize`、`checked_pow_i64`、`checked_pow_u64`、`ilog2_u64`；
  - 2 的幂次：`is_power_of_two(n: isize) -> bool`、`next_power_of_two(n: isize) -> isize?`（`n <= 0` 返回 `1`，超上限返回 `null`）。
- **浮点初等函数（`math/float.jni`，底层转发 `P-37` `f64`/`f32` 内建方法）**：`abs_f64`、`sqrt_f64`、`cbrt_f64`、`hypot_f64`、`floor_f64`、`ceil_f64`、`trunc_f64`、`round_f64`、`fract_f64`、`copysign_f64`、`clamp_f64`、`lerp_f64`、`exp`、`exp2`、`expm1`、`ln`、`ln_1p`、`log2`、`log10`、`powf`、`powi`、`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2`、`to_radians`、`to_degrees`。

#### 4.2.3 `std.slice`（对标 Rust `core::slice` + C++ `<algorithm>`）
```jenny
module std.slice

pub enum SearchResult {
  Found(isize),
  NotFound(isize),
}

// 1. 只读查询、匹配与零拷贝切分
pub fn first<T: Clone>(s: []T) -> T?
pub fn last<T: Clone>(s: []T) -> T?
pub fn contains<T: Eq>(s: []T, x: T) -> bool
pub fn starts_with<T: Eq>(s: []T, needle: []T) -> bool
pub fn ends_with<T: Eq>(s: []T, needle: []T) -> bool
pub fn mismatch<T: Eq>(a: []T, b: []T) -> isize
pub fn strip_prefix<T: Eq>(s: []T, prefix: []T) -> []? T
pub fn strip_suffix<T: Eq>(s: []T, suffix: []T) -> []? T
pub fn split_at<T>(s: []T, mid: isize) -> ([]T, []T)
  requires 0 <= mid && mid <= s.len()
pub fn position<T: Eq>(s: []T, x: T) -> isize?
pub fn rposition<T: Eq>(s: []T, x: T) -> isize?
pub fn position_by<T>(s: []T, pred: fn(T) -> bool) -> isize?
pub fn rposition_by<T>(s: []T, pred: fn(T) -> bool) -> isize?
pub fn count_eq<T: Eq>(s: []T, x: T) -> isize

// 2. 二分查找与上下界（Rust + C++ 双轨直通）
pub fn binary_search<T: Ord>(s: []T, x: T) -> SearchResult
pub fn binary_search_by<T>(s: []T, f: fn(T) -> Ordering) -> SearchResult
pub fn binary_search_by_key<T, K: Ord>(s: []T, k: K, f: fn(T) -> K) -> SearchResult
pub fn partition_point<T>(s: []T, pred: fn(T) -> bool) -> isize
pub fn lower_bound<T: Ord>(s: []T, x: T) -> isize
pub fn upper_bound<T: Ord>(s: []T, x: T) -> isize

// 3. 原地重排、填充与双轨排序（前置依赖 P-37 BG1）
pub fn reverse<T>(mut s: []T)
pub fn rotate_left<T>(mut s: []T, mid: isize)
  requires 0 <= mid && mid <= s.len()
pub fn rotate_right<T>(mut s: []T, k: isize)
  requires 0 <= k && k <= s.len()
pub fn fill<T: Clone>(mut s: []T, v: T)
pub fn copy_from_slice<T: Clone>(mut dst: []T, src: []T)
  requires dst.len() == src.len()
pub fn dedup_to_vec<T: NonView + Eq + Clone>(s: []T) -> Vec<T>

// 稳定排序需分配归并辅助缓冲，故要求 T: NonView；视图切片（如 []str）使用下方零分配 sort_unstable
pub fn sort<T: NonView + Ord>(mut s: []T)
pub fn sort_by<T: NonView>(mut s: []T, compare: fn(T, T) -> Ordering)
pub fn sort_by_key<T: NonView, K: Ord>(mut s: []T, f: fn(T) -> K)
pub fn sort_unstable<T: Ord>(mut s: []T)
pub fn sort_unstable_by<T>(mut s: []T, compare: fn(T, T) -> Ordering)
pub fn sort_unstable_by_key<T, K: Ord>(mut s: []T, f: fn(T) -> K)
pub fn is_sorted<T: Ord>(s: []T) -> bool
pub fn is_sorted_by<T>(s: []T, le: fn(T, T) -> bool) -> bool
pub fn is_sorted_by_key<T, K: Ord>(s: []T, f: fn(T) -> K) -> bool
```

#### 4.2.4 `std.str`（合并原 `ascii`，按 `P36-Q3 = 方案 C` 分层点调用 + 自由函数双轨）
- **第一层高频零分配内建点方法（随 `P-37` `Builtin-Prep-2` 下沉 `string.jni` / `scalars.jni`，零 `import` 即用）**：
  - `String` / `str` / `literal`：`trim`、`starts_with`、`ends_with`、`contains`、`find`（`std.str` 仍导出同名自由函数供成员导入管道 `|> trim(_)` 与高阶传参；`StrExt` 不再重复声明这 5 项，仅承载下方第二层方法）；
  - `char`：`is_ascii`、`is_ascii_digit`、`is_ascii_alphabetic`、`is_ascii_whitespace`。
- **子串匹配与定位（返回 UTF-8 字节下标 `isize?`，前置 `P-37` `BG2` + `D170`）**：
  - `contains`、`starts_with`、`ends_with`、`find`、`rfind`、`find_char`、`rfind_char`、`count_matches`。
- **零拷贝修剪与剥离（返回输入源派生的 `str` / `str?` / `(str, str)?`）**：
  - `trim`、`trim_start`、`trim_end`、`trim_matches`、`strip_prefix`、`strip_suffix`、`split_once`、`rsplit_once`。
- **拥有型转换、切分与双切片拼接**：
  - `replace`、`replacen`、`repeat`、`split_to_vec`、`lines_to_vec`、`split_whitespace_to_vec`、`join(parts: []String, sep: str) -> String`、**`join_str(parts: []str, sep: str) -> String`**（红队探针 `R14` 已实测验证 `[N]str` 切片零分配拼接合法）、`chars_count`。
- **ASCII 分类与转换（自由函数按后缀消解 `E0317`，点调用由 `CharExt`/`StrExt` 提供同名 `.is_ascii()`）**：
  - `char` / `u8` 自由函数：`is_ascii(c: char)`（及 `is_ascii_digit`/`alphabetic`/`alphanumeric`/`hexdigit`/`whitespace` 等）与对应 `_byte(b: u8)`、`to_ascii_lowercase_char(c: char) -> char`、`to_ascii_uppercase_char(c: char) -> char`；
  - `str` 自由函数：`is_ascii_str(s: str) -> bool`、`eq_ignore_ascii_case(a: str, b: str) -> bool`、`to_ascii_lowercase(s: str) -> String`、`to_ascii_uppercase(s: str) -> String`。
- **数值解析与进制转换**：
  - `pub error ParseIntError { Empty, InvalidDigit, PosOverflow, NegOverflow, InvalidRadix }`、`ParseFloatError { Empty, InvalidFormat }`、`ParseBoolError { InvalidBool }`；
  - `parse_bool`、`parse_i64`/`u64`/`i32`/`u32`/`isize`、`parse_radix_i64`/`u64`、`parse_f64`、`format_radix_i64`/`u64`。
- **高吞吐构建器 `StringBuilder`（正式统一取代 `P-06` 旧名 `StringBuf`，内部封装 `Vec<u8>`）**：
  - `new()`、`with_capacity(cap: isize)`、`len(self) -> isize`、`cap(self) -> isize`、`is_empty(self) -> bool`、`clear(mut self)`、`reserve(mut self, additional: isize)`、`push_str(mut self, s: str)`、`push_char(mut self, c: char)`、`push_i64(mut self, n: i64)`、`as_bytes(self) -> []u8`、`to_string_owned(self) -> String`、`into_string(own self) -> String`（注：不声明纯 `.jn` 无法零拷贝实现的 `as_str(self) -> str`）。

---

### 4.3 Layer 2 核心模块接口契约

1. **`std.hash`**（2026-12-10 按已落地 [`P-40 v1.1`](./u32_hash_contract_proposal.md) `P40-Q3 = A` 及 [`std` 规划 §4.1](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) 同步对齐）：`pub trait Hasher`（`write`、`write_u8`/`u32`/`u64`/`i64`/`isize`、`finish(self) -> u32`）、32 位默认流式 `Fnv1a32` + 纯函数 `fnv1a_32`/`fmix32`/`mix32`，以及 64 位扩展 `Fnv1a64`、`SipHasher13`（固有 `finish_u64(self) -> u64`，实现 `Hasher.finish -> u32` 经 `fmix32(lo ^ hi)` 折叠）。
2. **`std.collections`（前置依赖 `P-37` `BG1`/`BG3`/`BG4` 及编译器 `D133`/`D339`/`D340`）**：
   - **`HashMap<K: NonView + Eq + Hash, V: NonView>`**：`new`、`with_capacity`、`len`、`cap`、`is_empty`、`clear`、`reserve`、`contains_key`、`insert -> V?`、`remove -> V?`；双轨访问 `get -> V?`（`V: Clone`）、`with<R>`、`modify<R>`（基于 `SlotBuf` 已占用槽 `index_mut_place` 零搬移原地修改）、`get_or_insert_with(mut self, own k: K, init: fn() -> V) -> V`（`V: Clone`）与通用 `modify_or_insert_with<R>(mut self, own k: K, init: fn() -> V, f: fn(mut V) -> R) -> R`；
   - **`HashSet<T: NonView + Eq + Hash>`**、**`VecDeque<T: NonView>`**（提供 `front`/`back`/`get`（`T: Clone`）及通用 `with_at`/`modify_at`/`with_front`/`modify_front`）、**`BinaryHeap<T: NonView + Ord>`**、**`FlatMap<K: NonView + Ord, V: NonView>`**、**`BitSet`**；
   - **`LruCache<K: NonView + Eq + Hash + Clone, V: NonView>`（见 `Q9`）**：推荐底层采用 **`SlotBuf<LruEntry<K, V>>` + `isize` 前驱/后继下标双向链表 + `HashMap<K, isize>`** 实现（100% 零 `raw` 指针、连续内存局部性优异、零 `AllocHandle` 事实污染，且在移除 `WHITE_BOX` 特权后诚实满足 `Send + Sync`！）。
3. **`std.codec.{hex, base64, varint}`**（分立精确错误 `HexError` / `Base64Error` / `VarintError`）、**`std.path`**（`normalize_lexical` 等纯词法函数）、**`std.rand`**（`Rng`、`SplitMix64`、`Pcg64`、`shuffle`）。

---

## 5. 编译器内建符号、蓝图与 AST 查询机制（统一对齐 `compiler_query_and_audit_design.md`）

为消除智能体盲猜模块路径与签名，CLI 语法与 [`compiler_query_and_audit_design.md`](../../tools/compiler_query_and_audit_design.md) §7 `Q1` 完全统一为单一位置参数入口 **`jenny query`**（Phase A 先行交付 `contract` 与 `structure` 两镜）：

1. **按符号名/关键词反查所属模块**：
   - `jenny query <symbol>` 或 `jenny query --search <keyword> [--sig <pattern>] [--json]`：扫描 `library/builtin/`、`library/std/` 及当前工作区包索引，返回符号种类、精确 `import std.<domain>.{...}` 路径、完整签名与契约摘要。
2. **导出门面展开后的模块公开 `.jni` 蓝图（`contract` 镜）**：
   - `jenny query std.slice [--lens contract] [--decl-only]`：直接输出该模块对外公开的 `.jni` 契约表面，自动内联展开门面 `mod.jni` 的 `pub import` 重导出项，隐藏内部子文件物理拆分。
3. **导出函数或模块的规范化去噪 AST（`contract` 镜 `--ast` 子模式；代码属性图与内聚分析见 `structure` 镜）**：
   - `jenny query std.slice.binary_search --ast [--json]` 或 `jenny query std.slice --ast [--json]`：输出无噪声 JSON AST（含形参 `mode`、类型节点、错误通道与契约），供 Rust/C++ → Jenny 迁移工具与 `std_factory` 消费。
4. **诊断处方只读回调联动（严守 `E37` / `E43`）**：当漏写 `import` 触发 `E0339` / `E0347` 时，经只读符号查询回调在 `fixRecipe` 提示对应 `import std.<domain>`，不在检查器模块内残留可变全局缓存。

---

## 6. 正反例实测对照表（现状 vs 提案落地后）

| 编号 | 用例代码摘要 | 现行状态（基线与红队实测） | 本提案及前置清障落地后预期行为 |
| :-: | :--- | :--- | :--- |
| **C-01** | `var v: Vec<heap Node> = Vec.new(); ...; v.swap(0, 1)` | ❌ `check` 报 `E0339`（`mem.swap(mut v[0], mut v[1])` 报 `E0106`，探针 `P1`） | ✅ `P-37` `BG1` 落地后原地交换两槽，零析构、零克隆 |
| **C-02** | `val n: isize = v.len() - 4; if n < 0 { ... }` | ✅ `Vec.len()` 已为 `isize` | ✅ 全库所有容器、位计数与查找偏移 100% 保持同口径 `isize` / `isize?` |
| **C-03** | `import std.str; val pos: isize? = str.find("éa", "a"); assert(pos == 2)` | ❌ 模块未建；`jrt` 中 `"éa".len()` 误得 `2`（`D170`） | ✅ `P-37` `BG2`+`D170` 与 `std.str` 落地后通过，返回字节偏移 `2`（值位置直接写 `2` 与 `pos` 判等，不写非法 `some(2)`），且 `"éa"[2..3] == "a"` |
| **C-04** | `import std.collections.{HashMap}; var m: HashMap<String, heap Conn> = HashMap.new(); m.modify("db", fn(mut c: heap Conn) { c.ping() })` | ❌ 配对双固有 `impl` 触发 ICE（`D340`，`R09c`），无可变 `SlotBuf` 下标死锁（`R10`） | ✅ `D340` + `P-37` `SlotBuf` 已占用槽 `index_mut_place` 落地后零搬移原地可变借用；闭包内若重入 `m.insert(...)` 静态报 `E0212`/`E0106` 拦截，闭包抛故障时桶与探测链完好 |
| **C-05** | 在 `allow_effects = []` 包中调 `std.path.join("a", "b")` 与 `std.time.Duration.from_secs(5)` | ❌ 非 `STD_TAGS` 模块调用边被 `effect_inferencer` 丢弃（`D339`，`R17`） | ✅ `D339` 修复后按真实调用图精确推导：纯词法 `path.join` 与 `Duration` 为 $\varepsilon = \emptyset$ 通过，调 `Instant.now()` 准确报 `E0204` |
| **C-06** | `import std.slice; var a: [3]i64 = [3, 1, 2]; a.sort_unstable()`（若 `BI1` 启用扩展 Trait） | ❌ `[]T` / `[N]T` 扩展 Trait 点调用报 `E0339`（`D341`，`R03b`/`R04b`） | ✅ `Builtin-Prep-3` 打通 `D341` + `D336` 后通过，`a` 原地变为 `[1, 2, 3]`；临时容器派生视图逃逸仍静态报 `E0207`（`P5`/`R02`） |

---

## 7. 落地触点清单、实施拆分与回测反查

### 7.1 落地触点清单

| 类别 | 触点文件 / 目录 | 变更内容说明 |
| :--- | :--- | :--- |
| **规范卷** | [`surface/03_stdlib_surface.md`](../reference/05_modules_blueprints_and_stdlib_surface.md)<br>[`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §5.1 第 8 行<br>[`core/04_errors_and_effects.md`](../reference/04_errors_and_effects.md) §5.2<br>[`next/10_builtins_registry.md`](../reference/17_builtins_registry.md) | 1. 更新 `surface/03` 四层 19 模块架构、6 条映射总则与核心契约（将 `StringBuf` 统一更新为 `StringBuilder`）；<br>2. **更新 `next/02 §5.1` 第 8 行白盒容器表**：移除纯 `.jn` 标准库容器 `"VecDeque"`/`"HashMap"`/`"LruCache"`，仅保留内建 `"Vec"`/`"SlotBuf"`（闭环 `D339`）；<br>3. 更新 `core/04 §5.2` `std.time` 纯值/时钟分流说明；随 `P-37` 更新 `next/10`。 |
| **编译器前端与静态清障（`Std-Prep-DropEff`）** | `compiler/src/sema/predicates.ts` (`WHITE_BOX`)<br>`compiler/src/verify/effect_inferencer.ts` (`aliasTable` + `D133` `DropEff`)<br>`compiler/src/frontend/surface_ast.ts` & `module/package.ts` (`D340`)<br>`library/std/mem/mod.jni` & `library/std/Tapestry.toml` | 1. 收紧 `WHITE_BOX` 并核验 `E42`（关 `D339` 前半）；<br>2. 修复 `effect_inferencer.ts` `aliasTable` 非 `STD_TAGS` 模块边传导（关 `D339` 后半）并落地 `D133` `DropEff`；<br>3. 修复 `mergePairedAst` 同目标不同约束固有 `impl` 配对键、私有 `import` `impl` 泄漏及 `std/mem/mod.jni` 测试段 `swap` 实例化注解（关 `D340`），清理 `library/std/Tapestry.toml` 旧标签。 |
| **内建底座与扩展分派（`P-37` `Builtin-Prep-1～3`）** | `library/builtin/*.jni`、`decl_check`、`ownership_checker.ts`、`gen.ts`、`jrt.ts` | 落地 [`P-37`](../../archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) `BG1`～`BG6`、`D170`、`D335`～`D338`，并在 `Builtin-Prep-3` 一并打通 [`D341`](../../../ledger/compiler.md#d341)（`[]T`/`[N]T` 扩展 Trait 分派、`BUILTIN_HOSTS` 默认方法查找与 `mod.fn` 函数值发射）。 |
| **工具链与标准库** | `compiler/src/jenny.ts` (`query`)<br>`library/std/**` | 按 `compiler_query_and_audit_design.md` Phase A 落地 `jenny query`；依托 `std_factory` 按 6 批次交付 Wave 1A 25 个子单元。 |

### 7.2 分阶段实施拆分（零 `jrt.ts` 撞车调度）

1. **Step 0a（纯前端清障单 `Std-Prep-DropEff`，可与主线 `S2.7` / `JrtProfiler A1` 完全并行）**：一次性关闭 `D133`（`DropEff`）、`D339`（`WHITE_BOX` 收紧 + `effect_inferencer` `std.*` 调用边）与 `D340`（配对双固有 `impl` ICE + 私有导入隔离 + `std.mem` 测试段修复）；
2. **Step 0b（内建底座三切片 `Builtin-Prep-1` → `2` → `3`，与 `S2.7` / `A1` 错峰串行）**：按 [`P-37`](../../archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) §6 依次落地 `BG1`～`BG6`、`D170`、`D335`～`D338` 及 `D341`（`BI1` 配套）；
3. **Step 1（工具链查询单，可并行）**：落地 `jenny query` Phase A（`contract` + `structure` 两镜）；
4. **Step 2（`Orch-Std-4` Pilot → `std` Wave 1A 六批次量产）** → **Step 3（`BG7` + Wave 1B 宿主能力）**。

### 7.3 回测反查（对齐 [`regression_catalog.md`](../tests/regression_catalog.md) §2）

- 触及 `WHITE_BOX` 并发谓词（`next/02 §5.1`）与内建登记：回测公理 **`A1`、`A10`、`A11`**，必跑 **`E14`、`E16`、`E25`、`E42`（`formal_check.ts`）**；
- 触及标准库能力推导与 `DropEff`（`core/04 §5.1–§5.2`）：回测公理 **`A14`**，必跑 **`E14`、`E16`（`E0204`）、`E25`**；
- 触及配对蓝图合并与扩展 Trait 视图返回（`surface/02`, `core/03`）：回测公理 **`A4`、`A5`、`A6`、`A12`**，必跑 **`E16`（`E0114`/`E0207`）、`E27`、`E28`、`E32`、`E33`**。

---

## 8. 待裁定项汇总（吸收红队评审补充项，共 12 项，每项附推荐建议）

| 编号 | 待裁定议题 | 备选方案与推荐建议 |
| :-: | :--- | :--- |
| **`P36-Q1`** | **四层 19 模块划分、碎片合并与门面显式重导出** | **推荐采纳 §3.1–§3.2**：前三层 17 个同步模块 + 第四层 2 个并发模块；对外统一两级门面 `import std.<domain>`（门面 `mod.jni` 强制写显式花括号 `pub import std.<domain>.<sub>.{...}`），仅 `std.codec.{hex, base64, varint}` 三级；合并 `bits → std.math`、`ascii → std.str`，移除 `arena_kv`。 |
| **`P36-Q2`** | **全库尺寸与下标统一 `isize`（修订 `P-03` Part B）** | **推荐采纳**：所有标准库长度、容量、下标、偏移统一用 `isize` / `isize?`，刷平 `P-03` 残留 `usize`；`usize` 仅限 `sizeof`/`alignof`（及 `P37-Q7` `isize.unsigned_abs` 特例）。 |
| **`P36-Q3`** | **内建类型点调用方案定案（[`BI1`](../../../ledger/builtin_inherent_impl.md) + `D341`）** | **推荐方案 B（标准库扩展 Trait `StrExt`/`SliceExt`/`CharExt`）+ 保留模块自由函数双轨**（供成员导入后的管道 `\|> trim(_)` 与高阶传参），并在 `Builtin-Prep-3` 完整打通 `D341`（`[]T`/`[N]T` 扩展分派、`BUILTIN_HOSTS` 默认方法查找与 `mod.fn` 值发射）。*(备选方案 C：额外挑 ~10 个高频方法下沉 `builtin`)* |
| **`P36-Q4`** | **无 `&V` 容器单元素双轨访问（R-Map-5 + `D340`）** | **推荐采纳**：前置修复 `D340` 配对双固有 `impl` ICE；`V: Clone` 提供 `get -> V?` 与 `get_or_insert_with -> V`，任意 `V` 提供 `with<R>`、`modify<R>` 与 `modify_or_insert_with<R>`。 |
| **`P36-Q5`** | **双端环形队列公开命名统一** | **推荐直接定名为 `VecDeque<T>`**（避免二期破坏性改名）。 |
| **`P36-Q6`** | **二分查找返回类型与 C++ 上下界函数** | **推荐采纳**：`SearchResult { Found(isize), NotFound(isize) }` + `partition_point` + `lower_bound` / `upper_bound`。 |
| **`P36-Q7`** | **`std.time` 纯值/时钟分流与效果标签归属（`D339`）** | **推荐采纳 (a)**：先修复 `D339` `effect_inferencer` 调用边（严禁对 `std.time` 整模块一刀切打标），确保 `Duration` 恒为 $\varepsilon = \emptyset$；`Instant.now()` / `SystemTime.now()` 在底层宿主原语归入 `IO`（或随 `P-09` 定名）。 |
| **`P36-Q8`** | **`jenny query` 查询机制落地节奏** | **推荐采纳 §5**：独立工具链单推进 Phase A（反查模块 + 门面展开 `.jni` + JSON AST），诊断建议经只读回调注入守 `E37`/`E43`。 |
| **`P36-Q9`**<br>*(评审补列)* | **`LruCache<K, V>` 底层结构选型与 `WHITE_BOX` 收口（闭环 `B1` / `D339`）** | • **方案 A（强烈推荐）**：将 `"VecDeque"`/`"HashMap"`/`"LruCache"` 移出 `WHITE_BOX`（仅留内建 `Vec`/`SlotBuf`）；**`LruCache<K, V>` 底层改用 `SlotBuf<LruEntry<K, V>>` + `isize` 下标双向链表**（零 `raw` 指针、连续缓存局部性高、零 `AllocHandle` 污染且天然 `Send + Sync`！）。<br>• **方案 B**：同样收紧 `WHITE_BOX`，`LruCache` 维持 `handle(own)` + 弱柄实现，明文定为 `!Send + !Sync + DomainBound + AllocHandle` 线程局部容器。 |
| **`P36-Q10`**<br>*(评审补列)* | **`SlotBuf` 原地可变借用联动（同 `P37-Q8`，闭环 `B3`）** | **推荐方案 A（与 `P37-Q8 = A` 同判）**：采纳 `SlotBuf` 已占用槽 `index_mut_place`，保障 `HashMap.modify` / `VecDeque.modify_at` 零搬移且闭包抛可恢复故障时不丢元素、不破探测链。 |
| **`P36-Q11`**<br>*(评审补列)* | **`std.str` 重载消解、`StringBuilder` 定名与 `std.slice.sort` 约束统一（闭环 `M4`/`M5`）** | **推荐采纳 §4.2**：① `std.str` 自由函数按 `is_ascii`(`char`)/`is_ascii_byte`(`u8`)/`is_ascii_str`(`str`) 区分防 `E0317`，保留 `join` + `join_str`；② 正式以 `StringBuilder` 取代 `P-06` `StringBuf`（不设零拷贝 `as_str`）；③ 稳定排序定为 `sort<T: NonView + Ord>`，视图切片用 `sort_unstable`。 |
| **`P36-Q12`**<br>*(评审补列)* | **`jenny query` CLI 语法统一（闭环 `M5`）** | **推荐采纳 §5**：以 `compiler_query_and_audit_design.md` 的 `jenny query [<target>] [--lens ...] [--decl-only] [--ast] [--json]` 为唯一 CLI 标准，废除 `v1` 草稿中的 `--module` / `--ast-module` 分裂选项。 |

---

## 附录 A：独立红队评审报告（2026-12-02）

- **评审范围**：`P-36 v1`、`BI1`（`builtin_inherent_impl.md`）、`2026-12-01_std_modules_and_interfaces_plan.md v1`、`compiler_query_and_audit_design.md v1`（交叉核对 `P-37 v1`）。
- **红队对抗探针归档**：[`docs/tests/2026-12-02_p36_p37_review_probes/p36/`](../../../tests/2026-12-02_p36_p37_review_probes/README.md)（复测 `P1`～`P6`/`P4b` + 新建 17 组多模块/跨包探针 `R01`～`R17`）。
- **初审结论**：检出 **4 项 Blocker、6 项 Major、4 项 Minor**，建议修订闭环并补列 `P36-Q9`～`Q12` 后拍板。

### A.1 分级发现摘要

1. **Blocker（4 项）**：
   - **`[B1]` `LruCache` 并发 `Send` 漏洞**：`predicates.ts:125` `WHITE_BOX` 硬编码 `"VecDeque"`/`"HashMap"`/`"LruCache"` 跳过字段归纳，探针 `R11b` 实测含 `handle(own)`（线程私有）的 `LruCache` 传给 `require_send` 0 诊断放行（已登记 [`D339`](../../../ledger/compiler.md#d339)）。
   - **`[B2]` 非 `STD_TAGS` 标准库模块效果传导断裂**：`effect_inferencer.ts:72-82` 对非 `STD_TAGS` 的 `import std.*` 直接 `continue` 丢弃模块边，探针 `R17` 实测 `std.time` 内 `IO` 与 `std.collections` 内 `AllocHandle` 100% 漏传导；若将 `"time"` 塞入 `STD_TAGS` 又会污染纯值 `Duration`（已并入 [`D339`](../../../ledger/compiler.md#d339)）。
   - **`[B3]` 容器双轨访问（`R-Map-5`）双重阻塞**：① 探针 `R09c` 实测配对 `.jni`+`.jn` 下双固有 `impl`（`V: NonView` 与 `V: NonView + Clone`）因 `implEntityKey` 无约束致 `mergePairedAst` 交叉复制方法触发 `TyCoverageError` ICE（已登记 [`D340`](../../../ledger/compiler.md#d340)）；② 探针 `R10` 实证无可变下标时 `SlotBuf` 无法零搬移、故障安全地实现 `HashMap.modify`（联动 `P-37` `P37-Q8`）。
   - **`[B4]` `[]T` 与 `[N]T` 扩展 Trait 未打通**：探针 `R03b`/`R04b` 实证 `BI1` 原表行 4 对 `[]T`/`[N]T` 的“现行已通”断言失实，静态报 `E0339`、运行期报 `illtyped`（已登记 [`D341`](../../../ledger/compiler.md#d341)）。
2. **Major（6 项）**：
   - **`[M1]`** 无花括号 `pub import` 仅导出子模块名（`R01`），门面 `mod.jni` 须写显式花括号；私有 `import` 存在跨包扩展 `impl` 泄漏（`R01c`，已并入 `D340`）；
   - **`[M2]`** 存量 `library/std/mem/mod.jni` 测试段裸调 `swap` 缺 `e.inst`，导致任何 `import std.mem` 的模块执行 `jenny run` 报 `unrunnable` 失败（`R11c`，已并入 `D340`）；
   - **`[M3]`** 管道右侧仅支持成员导入裸名 `|> trim(_)`，且 `gen.ts` 未实现模块限定函数值 `str.trim` 发射（`R08b`，已并入 `D341`）；
   - **`[M4]`** `std.str` 同名自由函数重载冲突 `E0317`，且 `StringBuilder.as_str(self) -> str` 纯 `.jn` 无法零拷贝实现；
   - **`[M5]`** `P-36`、接口规划清单与 `compiler_query_and_audit_design.md` 间存在 `jenny query` CLI 选项、`sort<T: NonView + Ord>`、`join_str`、`CodecError`、`get_or_insert_with` 返回值等 9 处不一致；
   - **`[M6]`** `C-03` 与接口清单误在值位置写了仅限模式的 `some(2)` / `some(1)`（必报 `E0347`）。
3. **Minor（4 项）**：**`[m1]`** 模块数应为 19（L1–L3 17 + L4 2）；**`[m2]`** 显式关联 `P-37` 与 `D133`；**`[m3]`** `Reverse<T>` `Hash` 须带 `T: Eq + Hash`；**`[m4]`** 清理 `library/std/Tapestry.toml` 无效标签。

---

## 附录 B：`v2` 修订逐项对账表（2026-12-02）

| 评审项 | 级别 | `v2` 处理结论与落位章节 |
| :---: | :---: | :--- |
| **`B1`** | Blocker | **已全量采纳闭环**：登记 [`D339`](../../../ledger/compiler.md#d339) 前半，在 §7.1/§7.2 `Std-Prep-DropEff` 收紧 `WHITE_BOX` 与 `next/02 §5.1` 第 8 行；增补 `P36-Q9` 强烈推荐 `LruCache` 改用 `SlotBuf` + `isize` 下标链表（§2/§4.3）。 |
| **`B2`** | Blocker | **已全量采纳闭环**：登记 [`D339`](../../../ledger/compiler.md#d339) 后半，在 §3.1/§7.1/§7.2 强制修复 `effect_inferencer.ts` `aliasTable` 跨模块调用边，保障 `std.time` 内纯 `Duration` 与带效时钟精确分流。 |
| **`B3`** | Blocker | **已全量采纳闭环**：登记 [`D340`](../../../ledger/compiler.md#d340) 修复 `mergePairedAst` 约束键 ICE，联动 `P-37 v2` §3.3 / `P36-Q10` 开放 `SlotBuf` 已占用槽 `index_mut_place`，并补齐 `HashMap.get_or_insert_with` / `modify_or_insert_with` 返回契约（§4.3）。 |
| **`B4`** | Blocker | **已全量采纳闭环**：登记 [`D341`](../../../ledger/compiler.md#d341)，同步修正 `BI1` 评估单与本提案 §1.2/§7.1/`P36-Q3`，纳入 `Builtin-Prep-3` 打通 `[]T`/`[N]T` 扩展分派。 |
| **`M1`～`M3`** | Major | **已全量采纳**：§3.1 规定门面 `mod.jni` 必写花括号 `pub import`；私有导入隔离与 `std/mem/mod.jni` 测试段修复并入 `D340`；修正 `BI1` 管道示例并将 `mod.fn` 函数值发射并入 `D341`。 |
| **`M4`～`M6`** | Major | **已全量拉齐**：统一 §4.2/§4.3/§5 与 `std_modules_and_interfaces_plan.md v2`、`compiler_query_and_audit_design.md` 全部 9 处签名与 CLI 语法（增补 `P36-Q11`/`Q12`），清除全部值位置非法 `some(...)`。 |
| **`m1`～`m4`** | Minor | **已全量采纳**：模块总数修正为四层 19 模块（前三层 17 同步 + 第四层 2 并发）；显式绑定 `P-37` 与 `D133`；补注 `Reverse<T>` `T: Eq + Hash` 与 `Tapestry.toml` 清理。 |

---

## 附录 C：独立红队 `v2` 定点复核结论（2026-12-02）

- **复核范围**：`P-36 v2`、[`BI1`（`builtin_inherent_impl.md`）](../../../ledger/builtin_inherent_impl.md)、[`2026-12-01_std_modules_and_interfaces_plan.md v2`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md)，交叉核对 [`P-37 v2`](../../archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) §3.3/§6/§8 与 [`compiler.md`](../../../ledger/compiler.md) [`D339`](../../../ledger/compiler.md#d339)～[`D341`](../../../ledger/compiler.md#d341)。
- **复核结论**：🟢 **定点复核通过（0 Blocker / 0 Major 残留），准予呈交用户对 `P36-Q1`～`Q12` 拍板**。初审检出的 4 项 Blocker、6 项 Major、4 项 Minor 及 4 项补充待裁定项均已完成实质性闭环：

1. **`B1`～`B4` 全部闭环核实**：
   - **`B1` & `B2`（[`D339`](../../../ledger/compiler.md#d339)）**：已在 §7.1/§7.2 `Std-Prep-DropEff` 明确将 `next/02 §5.1` 第 8 行与 `predicates.ts` `WHITE_BOX` 收紧至仅编译器内建 `Vec`/`SlotBuf`（核验内建属主与 `E42`），并在 `P36-Q9` 推荐 `LruCache` 采用 `SlotBuf` + `isize` 下标双向链表；同时强制修复 `effect_inferencer.ts` `aliasTable` 非 `STD_TAGS` 模块调用边传导，确保 `std.time` 内纯值 `Duration`（$\varepsilon = \emptyset$）与带效时钟精确分流。
   - **`B3`（[`D340`](../../../ledger/compiler.md#d340) + 联动 `P-37 v2` `P37-Q8`）**：已将配对 `.jni`+`.jn` 双固有 `impl` 约束键 ICE 纳入 `D340` 前置修复，并与 `P-37 v2` §3.3 双向对齐开放 `SlotBuf` 已占用槽位的 `index_mut_place`（不改占用计数与 `len`），保障 `HashMap.modify` / `VecDeque.modify_at` 零搬移且故障安全，同时补齐了 `get_or_insert_with -> V` 与 `modify_or_insert_with<R> -> R` 返回契约。
   - **`B4`（[`D341`](../../../ledger/compiler.md#d341)）**：`BI1` §2/§4 已如实区分名义内建与 `[]T`/`[N]T` 现状，删除“零改编译器”失实表述，并在 `P-37 v2` §6 `Builtin-Prep-3` 中绑定打通 `TypeSlice`/`TypeArray` 扩展分派与 `BUILTIN_HOSTS` 默认方法查找。
2. **`M1`～`M6` 与 `m1`～`m4` 全部闭环核实**：
   - 门面 `mod.jni` 显式花括号 `pub import` 纪律（`M1`）、私有 `import` 隔离与 `std/mem/mod.jni` 测试段修复（`M1`/`M2` → `D340`）、`BI1` 成员导入管道示例修正与 `mod.fn` 值发射（`M3` → `D341`）、`std.str` 自由函数去重载与 `StringBuilder` 承接 `P-06` `StringBuf` 且移除 `as_str`（`M4`）、跨文档全部 9 处接口签名及 `jenny query [<target>]` CLI 统一（`M5`）、清除值位置非法 `some(...)`（`M6`）、四层 19 模块计数及 `P-37`/`D133`/`Tapestry.toml` 触点绑定（`m1`～`m4`）均已逐处核对一致（含 §5 第 3 条 `--ast` 子模式与 `contract` 镜对齐及接口规划清单 §2 清障列同步）。
3. **面向后续拆单的非阻塞落地提示**：
   - 实施 `D340` #1 时，同模块配对键在 [`package.ts`](../../../../compiler/src/module/package.ts)（`mergePairedAst`）、[`decl_index.ts`](../../../../compiler/src/verify/decl_check/decl_index.ts)（`pairKeyOf`）与 [`gen.ts`](../../../../compiler/src/backend/js/gen.ts)（`implTagById`）三处应共用同一含规范化形参约束的实体键。

---

## 附录 D：用户拍板结论（2026-12-02）

2026-12-02 用户审阅 `P-36 v2`（联动 `P-37 v2` 与 [`BI1`](../../../ledger/builtin_inherent_impl.md)），作出正式拍板裁定如下：

| 裁定项 | 最终拍板结论 |
| :-: | :--- |
| **`P36-Q1`** | **按推荐拍板**：确立四层 19 模块（L1–L3 共 17 个同步模块 + L4 2 个并发模块），对外统一两级门面 `import std.<domain>`（门面 `mod.jni` 强制显式花括号 `pub import`），仅 `std.codec.{hex,base64,varint}` 保留三级；合并 `bits → std.math`、`ascii → std.str`，移除 `arena_kv`。 |
| **`P36-Q2`** | **按推荐拍板**：全库尺寸、容量、下标、偏移统一 `isize` / `isize?`，刷平 `P-03` 残留 `usize`。 |
| **`P36-Q3`** | **选方案 C（用户明确指定）**：采用分层混合路线——① **第一层封闭下沉 9 个零分配高频方法进 `library/builtin/` 免 `import` 即用**（`String`/`str`/`literal`：`trim`、`starts_with`、`ends_with`、`contains`、`find`；`char`：`is_ascii`、`is_ascii_digit`、`is_ascii_alphabetic`、`is_ascii_whitespace`，随 `Builtin-Prep-2` 落地）；② **第二层其余方法走 `std` 扩展 Trait（`StrExt`/`SliceExt`/`CharExt`，不重复声明第一层已下沉方法）+ 模块自由函数双轨**，并在 `Builtin-Prep-3` 打通 `D341`。 |
| **`P36-Q4`** | **按推荐拍板**：前置修复 `D340` 配对双固有 `impl` ICE；容器单元素访问采用 `V: Clone`（`get -> V?`、`get_or_insert_with -> V`）与通用闭包（`with<R>`、`modify<R>`、`modify_or_insert_with<R>`）双轨模型。 |
| **`P36-Q5`** | **按推荐拍板**：双端环形队列统一命名为 `VecDeque<T>`。 |
| **`P36-Q6`** | **按推荐拍板**：二分查找返回 `SearchResult { Found(isize), NotFound(isize) }`，同步提供 `partition_point` 与 `lower_bound` / `upper_bound`。 |
| **`P36-Q7`** | **选 (a)（按推荐拍板）**：前置修复 `D339` `effect_inferencer` 模块调用边，确保纯值 `Duration` 恒为 $\varepsilon = \emptyset$，时钟原语按宿主 `IO`（或随 `P-09`）精确传导。 |
| **`P36-Q8`** | **按推荐拍板**：独立工具链单推进 `jenny query` Phase A，诊断建议经只读回调注入。 |
| **`P36-Q9`** | **选方案 A（按推荐拍板）**：将 `"VecDeque"`/`"HashMap"`/`"LruCache"` 移出 `WHITE_BOX`（仅留内建 `Vec`/`SlotBuf`）；标准库正式版 `LruCache<K, V>` 底层采用 **`SlotBuf<LruEntry<K, V>>` + `isize` 下标双向链表**（高局部性、零 `AllocHandle`、天然 `Send + Sync`）。 |
| **`P36-Q10`** | **选方案 A（按推荐拍板，同 `P37-Q8`）**：采纳 `SlotBuf` 已占用槽 `index_mut_place`，保障 `HashMap.modify` 零搬移且故障安全。 |
| **`P36-Q11`** | **按推荐拍板**：`std.str` 自由函数按后缀去重载，保留 `join` + `join_str`；正式以 `StringBuilder` 取代 `P-06` `StringBuf`（不设零拷贝 `as_str`）；稳定排序定为 `sort<T: NonView + Ord>`。 |
| **`P36-Q12`** | **按推荐拍板**：统一采用 `jenny query [<target>] [--lens ...] [--decl-only] [--ast] [--json]` CLI 契约。 |
