# P-36：Jenny 标准库（`library/std/`）四层模块架构、Rust/C++ 平滑迁移映射总则与符号查询机制提案

- **编号：** P-36
- **状态：** **待评审（`v1`，2026-12-01 初稿，等待独立评审与论证拍板）**
- **级别：** A 级语言与标准库架构变更（确立 `library/std/` 四层 16 模块正交边界、全库 `isize` 尺寸契约、Rust/C++ 平滑迁移 6 条机械映射总则、核心模块接口契约草案及编译器内建 `jenny query` 查询机制；关联前置内建缺口 [`builtin_gaps.md`](../../../ledger/builtin_gaps.md) `BG1`～`BG7` 与内建点调用评估单 [`builtin_inherent_impl.md`](../../../ledger/builtin_inherent_impl.md) `BI1`）
- **来源：** 2026-12-01 标准库接口与模块划分专题讨论（对接 [`2026-11-28_phase1_std_construction_plan.md`](../../../plan/2026-11-28_phase1_std_construction_plan.md) 与 [`roadmap_v0.3.md`](../../../roadmap/roadmap_v0.3.md) §3.2）
- **协同与承接关系：**
  - 统领并对齐 [`P-03`（标准库核心容器 `HashMap`/`HashSet`/`VecDeque`）](./stdlib_collections_cmp_and_mem_proposal.md) Part B（统一修正其历史草案残留的 `usize` 为 `isize`，补齐无 `&V` 引用类型下的双轨元素访问模型）；
  - 衔接 [`P-05`（`String` ASCII 快速路径）](./string_encoding_ascii_tag_and_utf16_proposal.md)、[`P-06`（`StringBuf` 与 `Format`）](./string_formatting_builder_and_literals_proposal.md)、[`P-09`（`Instant`/`Duration`）](./time_clock_and_fiber_timeout_proposal.md) 与 [`P-23`（统一 `iter fn` 迭代协议）](./builtin_iteration_declaration_proposal.md)。
- **拍板前：** 不修改任何现行规范卷（`core/`、`surface/`、`next/`）、`library/builtin/*.jni` 真值源、编译器或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 动机与现状实测

### 1.1 要解决的四项结构性问题

在启动 `std_factory` 规模化建设 `library/std/` 前，现行基线与早期建设草稿存在四项必须先行收敛的顶层问题：

1. **缺乏统一的标准库分层架构与效果隔离边界**：
   - 当前 [`library/std/`](../../../../library/std/CHECKLIST.md) 仅含 Stage 1 的 7 个最小桩模块（`mem`、`math` 及空桩 `io`、`fs`、`net`、`env`、`process`）；
   - 早期草稿（`2026-11-28_phase1_std_construction_plan.md` §4）将实现子文件直接暴露为三级模块（如 `std.str.transform`、`std.slice.ops`），并混入了细碎模块（仅含 2 个非内建函数的 `std.bits`、孤立的 `std.ascii`）及特定业务格式练习题（`std.codec.arena_kv`）；
   - 更关键的是，编译器效果推导器 [`effect_inferencer.ts`](../../../../compiler/src/verify/effect_inferencer.ts) 对 `std.{io, fs, net, env, process}` 下的全部函数自动赋予对应宿主能力标签（`IO` / `FileSystem` / `Net` / `Env` / `Process`）——若未在模块架构层严格执行“纯计算与宿主能力硬隔离”，纯逻辑调用一旦落入效果模块即触发 `E0204`。
2. **尺寸与下标类型历史漂移（`usize` vs `isize`）**：
   - 现行 [`core/01_types.md`](../core/01_types.md) §2（`P-17`）已将内建序列 `.len()` / `.cap()` 与下标统一为有符号 `isize`，但 `P-03` 早期容器草案与 `phase1_std_construction_plan` 仍多处混写 `usize` / `usize?`，若不统一封死，极易在 `len - k` 等下标运算中重演 C/Rust 无符号下溢回绕漏洞。
3. **缺少从 Rust / C / C++ 标准库平滑迁移的确定性签名映射规则**：
   - Jenny 明确不引入 Rust 式引用类型（`&T` / `&mut T` / `Option<&V>`）和生命周期参数 `'a`，且禁止 `String → str`、`Vec<T> → []T` 隐式退化（`P-25`）；
   - 若不为“命名对齐、参数借用三态、无 `&V` 单元素访问、非错误双态返回”建立全库统一的机械映射公式，不同模块的 `.jni` 设计将各自发明方言，既损害大模型 `Pass@1` 先验命中率，也阻碍未来 Rust 与 C/C++ 代码向 Jenny 平滑迁移。
4. **`library/builtin/` 存在阻塞纯 Jenny 标准库自举的底座缺口，且模型需零猜测查询模块接口**：
   - 经逐文件审计，现行 `builtin` 存在同根下标无法交换（`BG1`）、字符串无 UTF-8 字节视图与字节构造（`BG2`）、`SlotBuf` 无定点写入与只读访问（`BG3`）等缺口（已集中立项于 [`builtin_gaps.md`](../../../ledger/builtin_gaps.md)）；
   - 同时需在编译器内建符号与蓝图/AST 查询命令，使智能体随时可精确反查方法所在模块与契约，彻底消除盲猜 `import` 路径。

### 1.2 现行编译器与 `jrt` 基线实测（`develop` @ `5a59e62f`）

为严格核实提案前提（含内建缺口表现、效果门禁行为及 [`builtin_inherent_impl.md`](../../../ledger/builtin_inherent_impl.md) `BI1` 扩展 Trait 的可行性与安全性），在现行编译器与 `jrt` 上实测 7 组基线探针，结果如下：

| 探针编号 | 探针场景与代码要点 | 现行 `jenny check / run` 实测结果 | 揭示的架构事实 |
| :--- | :--- | :--- | :--- |
| **`P1`** | `mem.swap(mut v[0], mut v[1])`（`v: Vec<i64>`） | ❌ `check` 报 **`E0106_READONLY_PARAM_MUTATION`**（`同一调用中该位置已另有借用，mut 形参需要独占`） | 证实无内建 `v.swap(i, j)`（`BG1`）时，纯 Jenny 无法原地交换同一序列中两个 `UniqueMove` 元素 |
| **`P2`** | `s.as_bytes()`（`s: str`） | ❌ `check` 报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（`内建类型 str 没有方法 as_bytes`） | 证实字符串族尚无字节切片视图入口（`BG2`） |
| **`P3`** | `b[0]`（只读 `b: SlotBuf<i64>`） | ❌ `check` 报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（`类型 SlotBuf 未实现下标读取运算符 @operator("[]")`） | 证实 `SlotBuf` 无只读元素访问入口（`BG3`），阻塞只读 `HashMap.get` |
| **`P4`** | 跨模块声明 `pub trait StrExt` 并在 `impl StrExt for str` 与 `impl StrExt for String` 中显式实现 `head2(self) -> str`；调用方**仅写 `import ext`** 后对 `str` 与 `String` 调用 `.head2()` | ✅ `jenny run` **退出码 `0`（1/1 pass）** | 证实：① 现行编译器已打通跨模块内建类型扩展 Trait 点调用；② 调用方只需模块级 `import std.str`，**无需**显式导入 `StrExt` 名字；③ 同时兼容 `str` 与 `String`，彻底免除 `.as_str()` 噪音 |
| **`P4b`** | 同 `P4`，但将 `head2` 写成 `TraitDecl` **默认方法**，不在 `impl StrExt for str` / `String` 块中显式写出方法体 | ❌ `check` 报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（`内建类型 str/String 没有方法 head2`） | **重要实测发现**：现行 `member_access.ts` 对 `BUILTIN_HOSTS` 仅查 `idx.methods`（由 `ImplDecl.members` 填充），未查未覆写的 `Trait` 默认方法；若采纳扩展 Trait，须在 `impl` 中写单行委托函数或补齐默认方法查找 |
| **`P5`** | 对返回临时 `String` 的函数直接链式调用扩展方法取视图：`val view: str = mk().head2(); return view` | ❌ `check` 准确拦截，报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**（`绑定 view 的视图来自语句级临时对象，分号处即销毁`） | 证实 `core/03` `FlowImpl` 对内建类型扩展 Trait 方法的 `Place(self) → ret` 溯源**现行即 100% 健全**，不会放过临时 `String` 悬垂视图 |
| **`P6`** | 在 `allow_effects = []` 的纯包中 `import std.fs` 调用 `fs.exists("a.txt")` | ❌ `check` 报 **`E0204_EFFECT_GRANT_VIOLATION`**（`推导效果集含 FileSystem，超出 allow_effects 授予 {}`） | 证实纯词法逻辑（如 `std.path`）必须与 `std.fs` 物理分模块，绝不可放入宿主能力模块内 |

---

## 2. 核心设计取舍（A 心智负担 / B 形式化安全 / C 零成本）

遵循 [`lessons.md`](../../../rules/lessons.md) 第 1 条与 [`design_principles.md`](../../../rules/design_principles.md)：

1. **保 A（极低心智负担、AI 首稿友好、Rust/C++ 零摩擦迁移）**：
   - 对外收口为**两级扁平模块门面**（`import std.<domain>`），配合**编译器内建 `jenny query` 命令**，让模型与开发者既不用背深层目录树，也无需猜测函数签名；
   - 方法命名与语义边界全面对标 **Rust `core` / `alloc` / `std`**（并在二分上下界、最大公约数等高频处兼顾 C++ `<algorithm>` / `<numeric>` 锚点），最大化复用主流系统语言工程直觉与大模型预训练权重。
2. **保 B（L0 内存安全、算术防回绕与效果最小化）**：
   - 全库尺寸、容量、下标统一采用有符号 **`isize`**，使索引运算出现负中间值时可直接被 `0 <= idx` 契约感知，从根源消灭 `usize` 下溢回绕；
   - 坚守“无 `&V` 引用返回、无 `'a` 生命周期参数”底线：容器单元素访问采用 **`V: Clone` 按值返回 `get` + 任意 `UniqueMove` 闭包原地借用 `with` / `modify`** 双轨制，既零悬垂指针，又通过调用期预订（`CallReserve`）天然阻止遍历/修改期间重入破坏容器结构；
   - 按静态效果边界将纯计算层（Layer 1/2，$\varepsilon = \emptyset$）与宿主系统能力层（Layer 3）硬隔离。
3. **C（运行期零开销）作为实现期优化目标**：
   - 字符串与切片切分（`trim`、`strip_prefix`、`split_once`、`split_at`）全部返回零分配视图 `str` / `[]T`；
   - 原地排序（`sort_unstable`）、反转、旋转基于内建 `swap(i, j)`（`BG1`）实现 $O(1)$ 额外堆分配；初期 `HashMap` / `RingDeque` 基于 `SlotBuf<T>`（`BG3`）纯安全实现，二期可无缝演进底层 SwissTable 布局而不改上层契约。

---

## 3. `library/std` 四层模块划分与准入边界

### 3.1 模块组织三原则

1. **对外两级扁平门面 + 对内小文件切片**：
   - 外部调用统一面向 **`import std.<domain>`**（如 `import std.slice`、`import std.str`、`import std.collections`）；
   - 大模块内部按职责拆分为 150～300 行的独立子文件（适配 `std_factory` 约 4k～7k Token 打包上下文盲写），由 `library/std/<domain>/mod.jni` 通过 `pub import` 统一聚合导出；
   - **唯一三级例外**：多格式无状态编解码 `std.codec.{hex, base64, varint}`，因各格式均含同名 `encode` / `decode` 函数，保留三级子模块（`hex.encode` vs `base64.encode`）最正交清晰。
2. **纯计算与宿主能力硬隔离**：
   - Layer 1 与 Layer 2 全部模块推导效果恒为 $\emptyset$（`Pure`），任何 `allow_effects = []` 的纯函数均可自由导入调用；
   - Layer 3 各模块一一对应唯一核心宿主能力标签（`IO` / `FileSystem` / `Net` / `Env` / `Process` / 时钟）。
3. **严控 `std` 边界（精悍底座 vs 外围官方包）**：
   - 裁剪合并碎片：在 `BG4` 补齐整数标量内建位方法后，**取消独立 `std.bits`**（余下 2 的幂函数归入 `std.math`）；**取消独立 `std.ascii`**（并入 `std.str`）；**剔除 `std.codec.arena_kv`** 等业务格式练习题（移入基准或测试集）；
   - `json` / `toml`、`regex`、`crypto`、`http`、CLI 框架等一律不进 `std`，留归二期 `pkg_factory` 独立官方库。

### 3.2 四层 16 模块全景依赖图与职责表

```mermaid
flowchart TD
    B["语言内建底座 library/builtin (零 import 全局可用)<br/>标量 · bool/char · str/String · [N]T/[]T/Vec · SlotBuf · BumpArena · Eq/Ord/Hash/Clone"]
    L1["Layer 1：纯值、序列与文本原语层 (Pure · 零外部效果)<br/>std.mem · std.cmp · std.math · std.slice · std.str"]
    L2["Layer 2：纯内存容器、哈希、编解码与词法层 (Pure · 多内存域)<br/>std.hash · std.collections · std.codec · std.fmt · std.path · std.rand"]
    L3["Layer 3：宿主系统与外部能力层 (Effectful · Tapestry.toml 门禁)<br/>std.io · std.fs · std.net · std.env · std.process · std.time"]
    L4["Layer 4：结构化并发与同步层 (随 next/02 Stage 3 演进)<br/>std.fiber · std.sync"]

    B --> L1 --> L2 --> L3 --> L4
```

| 层级 | 公开模块路径 | 效果域 | 对内物理拆分建议 | 核心公开职责 | 前置依赖 |
| :---: | :--- | :---: | :--- | :--- | :--- |
| **L1** | `std.mem` | $\emptyset$ | `mem/mod`（已有） | `swap`、`replace`、`take` 所有权槽位原语 | 已落地 |
| **L1** | `std.cmp` | $\emptyset$ | `cmp/mod` | `min`、`max`、`clamp`、`min_by`/`max_by`、`Reverse<T>` 逆序包装器 | 无 |
| **L1** | `std.math` | $\emptyset$ | `math/{int, float}` + `mod` | 数学常量、欧几里得除余、`gcd`/`lcm`/`midpoint`、2 的幂次、初等浮点数学函数 | `BG4`, `BG5` |
| **L1** | `std.slice` | $\emptyset$ | `slice/{ops, search, sort}` + `mod` | 切片匹配/切分、二分与上下界查找、原地反转/旋转/填充、稳定与不稳定排序 | `BG1` |
| **L1** | `std.str` | $\emptyset$ | `str/{search, transform, ascii, num, builder}` + `mod` | 字符串查找/修剪/切分/替换、ASCII 判定与大小写、数值严格解析、`StringBuilder` | `BG2`, `D170`, `BI1` |
| **L2** | `std.hash` | $\emptyset$ | `hash/mod` | 流式 `Hasher` trait、`Fnv1a64`、`SipHasher13` | `BG4` |
| **L2** | `std.collections` | $\emptyset$ | `collections/{hash_map, hash_set, vec_deque, flat_map, binary_heap, bit_set, lru_cache}` + `mod` | 通用键值映射、集合、环形双端队列、有序紧凑表、二叉堆、位集合、句柄定容 LRU | `BG1`, `BG3`, `std.hash` |
| **L2** | `std.codec` | $\emptyset$ | `codec/{hex, base64, varint}` + `mod` | Hex、标准/URL-Safe Base64、LEB128/ZigZag 变长整数无状态编解码 | `BG2`, `BG6` |
| **L2** | `std.fmt` | $\emptyset$ | `fmt/mod` | 结构化格式化缓冲 `Formatter` 与 `Format` 契约 | `P-06` |
| **L2** | `std.path` | $\emptyset$ | `path/mod` | 纯词法跨平台路径拆分、拼接（`join`）、扩展名提取与规范化 | `std.str` |
| **L2** | `std.rand` | $\emptyset$ | `rand/mod` | 确定性伪随机协议 `Rng` trait、`SplitMix64`、`Pcg64`、切片洗牌 `shuffle` | `BG1`, `BG4` |
| **L3** | `std.io` | `IO` | `io/mod` | 标准流读写、`Read` / `Write` / `BufReader` / `BufWriter`、`IoError` | `BG7` |
| **L3** | `std.fs` | `FileSystem` | `fs/mod` | `File` 句柄、整文件快捷读写、目录操作与元数据 | `BG7`, `std.path` |
| **L3** | `std.net` | `Net` | `net/mod` | `IpAddr` / `SocketAddr`、TCP / UDP 连接与监听 | `BG7` |
| **L3** | `std.env` | `Env` | `env/mod` | 环境变量、命令行参数 `args()`、工作目录与临时目录 | `BG7` |
| **L3** | `std.process` | `Process` | `process/mod` | `Command` 子进程执行、管道与退出状态 `ExitStatus` | `BG7` |
| **L3** | `std.time` | 时钟效果 | `time/mod` | 纯值 `Duration`（$\varepsilon = \emptyset$）+ 单调时钟 `Instant` / 墙钟 `SystemTime` | `BG7`, `P-09` |
| **L4** | `std.fiber` / `std.sync` | 并发/`Lock` | `fiber/*`, `sync/*` | 结构化纤程作用域、`Channel<T>`、同步原语 | `next/02` (Stage 3) |

---

## 4. Rust / C++ 平滑迁移 6 条机械映射总则与核心接口契约

### 4.1 全库统一的 6 条机械映射总则

| 规则编号 | Rust / C++ 标准库原型 | Jenny `std` 映射规范 | 形式化安全与设计理由 |
| :-: | :--- | :--- | :--- |
| **R-Map-1**<br>命名直通 | `snake_case` 方法/函数、`PascalCase` 类型 | **1:1 同名对齐 Rust `std`**；在二分上下界、数论等处同步提供 C++ STL 标准名（`lower_bound`/`upper_bound`/`gcd`/`lcm`） | 零新造词汇，直接命中 LLM 高频先验与系统程序员直觉 |
| **R-Map-2**<br>有符号尺寸 | `usize` / `size_t`、`Option<usize>` | 统一映射为 **`isize`**（配 `ensures result >= 0`）与 **`isize?`**（未命中为 `null`）；`usize` 仅限 `sizeof`/`alignof` | 消除 `len - k` 在 `len < k` 时的无符号巨数回绕隐患 |
| **R-Map-3**<br>参数三态 | `&T` / `&[T]` / `&str`<br>`&mut T` / `&mut [T]`<br>按值消费 `T` | 默认只读形参 `x: T` / `s: []T` / `s: str`<br>可变借用 **`mut x: T`** / **`mut s: []T`**（修饰符在形参名前）<br>所有权移入 **`own x: T`** | 严格对应 Jenny 参数三态公理；标量与临时右值传给 `own` 形参在调用点免写 `own`（`D114`） |
| **R-Map-4**<br>子视图返回 | `&'a str`、`Option<&'a str>`、`(&'a [T], &'a [T])` | 直接返回 **`str`**、**`str?`**、**`([]T, []T)`**（零生命周期参数 `'a`） | 由 `core/03` `FlowImpl` 自动推导来源令牌并在悬垂时静态报 `E0207`（探针 `P5` 已验证） |
| **R-Map-5**<br>单元素访问 | `Option<&V>` / `Option<&mut V>`（如 `HashMap::get` / `get_mut`） | **双轨承接**：<br>① `V: Clone`（含标量、`String`、`gc T`、`handle T`）：`get(self, k: K) -> V?` 直接返回值；<br>② 任意 `V`（含 `UniqueMove`）：`with<R>(self, k: K, f: fn(V) -> R) -> R?` 与 `modify<R>(mut self, k: K, f: fn(mut V) -> R) -> R?` | 在不引入 `&V` / `&mut V` 局部引用类型的前提下，同时满足值读取便利性与 `UniqueMove` 零拷贝原地读写，且闭包执行期宿主自动冻结防重入失效 |
| **R-Map-6**<br>非错误双态 | `Result<usize, usize>`（如 `slice::binary_search`） | 具名枚举 **`pub enum SearchResult { Found(isize), NotFound(isize) }`** | Jenny 的 `T ! E` 仅用于 `error` 类型异常流，不混用错误通道承载正常插入位点 |

---

### 4.2 Layer 1 核心模块接口契约草案

#### 4.2.1 `std.cmp`（对标 Rust `core::cmp`）
```jenny
module std.cmp

// 相等偏置契约与 Rust 一致：v1 == v2 时 min 返回 v1，max 返回 v2
pub fn min<T: Ord>(own v1: T, own v2: T) -> T
pub fn max<T: Ord>(own v1: T, own v2: T) -> T
pub fn clamp<T: Ord>(own v: T, own min_val: T, own max_val: T) -> T
  requires min_val <= max_val

pub fn min_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T
pub fn max_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T
pub fn min_by_key<T, K: Ord>(own v1: T, own v2: T, f: fn(T) -> K) -> T
pub fn max_by_key<T, K: Ord>(own v1: T, own v2: T, f: fn(T) -> K) -> T

// 逆序适配器：自动反转 Eq/Ord 比较方向，配合 BinaryHeap/sort 零样板实现最小堆与降序
pub struct Reverse<T> {
  pub value: T,
}
```

#### 4.2.2 `std.math`（对标 Rust 数值算子与 C `<math.h>` / C++ `<numeric>`）
- **常量**：`PI`、`TAU`、`E`、`SQRT_2`、`FRAC_PI_2`、`FRAC_PI_4`、`LN_2`、`LN_10`（`f64` 及 `f32` 对应常量）。
- **整数与位幂算子**：
  - 欧几里得除余：`div_euclid`、`rem_euclid`（保证余数非负 `0 <= r < |rhs|`）；
  - 数论与防溢出中点：`gcd`、`lcm`、`midpoint`、`pow` / `checked_pow`；
  - 2 的幂运算（合并原 `bits`）：`is_power_of_two(n: isize) -> bool`、`next_power_of_two(n: isize) -> isize?`。
- **浮点初等函数**：`abs`、`sqrt`、`cbrt`、`hypot`、`floor`、`ceil`、`trunc`、`round`、`fract`、`copysign`、`fma`、`exp`、`exp2`、`ln`、`log2`、`log10`、`powf`、`powi`、`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2`。

#### 4.2.3 `std.slice`（对标 Rust `core::slice` + C++ `<algorithm>`）
```jenny
module std.slice

pub enum SearchResult {
  Found(isize),
  NotFound(isize),
}

// 1. 只读查询、匹配与零拷贝切分
pub fn contains<T: Eq>(s: []T, x: T) -> bool
pub fn starts_with<T: Eq>(s: []T, needle: []T) -> bool
pub fn ends_with<T: Eq>(s: []T, needle: []T) -> bool
pub fn strip_prefix<T: Eq>(s: []T, prefix: []T) -> []? T
pub fn strip_suffix<T: Eq>(s: []T, suffix: []T) -> []? T
pub fn split_at<T>(s: []T, mid: isize) -> ([]T, []T)
  requires 0 <= mid && mid <= s.len()
pub fn first<T: Clone>(s: []T) -> T?
pub fn last<T: Clone>(s: []T) -> T?
pub fn position<T: Eq>(s: []T, x: T) -> isize?
pub fn rposition<T: Eq>(s: []T, x: T) -> isize?
pub fn position_by<T>(s: []T, pred: fn(T) -> bool) -> isize?

// 2. 二分查找与上下界（Rust + C++ 双轨直通）
pub fn binary_search<T: Ord>(s: []T, x: T) -> SearchResult
pub fn binary_search_by<T>(s: []T, f: fn(T) -> Ordering) -> SearchResult
pub fn binary_search_by_key<T, B: Ord>(s: []T, b: B, f: fn(T) -> B) -> SearchResult
pub fn partition_point<T>(s: []T, pred: fn(T) -> bool) -> isize
pub fn lower_bound<T: Ord>(s: []T, x: T) -> isize
pub fn upper_bound<T: Ord>(s: []T, x: T) -> isize

// 3. 原地重排、填充与排序（前置依赖 BG1）
pub fn reverse<T>(mut s: []T)
pub fn rotate_left<T>(mut s: []T, mid: isize)
  requires 0 <= mid && mid <= s.len()
pub fn rotate_right<T>(mut s: []T, k: isize)
  requires 0 <= k && k <= s.len()
pub fn fill<T: Clone>(mut s: []T, v: T)
pub fn copy_from_slice<T: Clone>(mut dst: []T, src: []T)
  requires dst.len() == src.len()
pub fn sort<T: Ord>(mut s: []T)
pub fn sort_by<T>(mut s: []T, compare: fn(T, T) -> Ordering)
pub fn sort_by_key<T, K: Ord>(mut s: []T, f: fn(T) -> K)
pub fn sort_unstable<T: Ord>(mut s: []T)
pub fn sort_unstable_by<T>(mut s: []T, compare: fn(T, T) -> Ordering)
pub fn is_sorted<T: Ord>(s: []T) -> bool
pub fn is_sorted_by<T>(s: []T, compare: fn(T, T) -> bool) -> bool
```

#### 4.2.4 `std.str`（对标 Rust `core::str` / `alloc::string`）
- **子串匹配与定位（返回 UTF-8 字节下标 `isize?`，前置依赖 `BG2` + `D170`）**：
  - `contains(s: str, pat: str) -> bool`、`starts_with(s: str, pat: str) -> bool`、`ends_with(s: str, pat: str) -> bool`
  - `find(s: str, pat: str) -> isize?`、`rfind(s: str, pat: str) -> isize?`、`count_matches(s: str, pat: str) -> isize`
- **零拷贝修剪与剥离（返回输入源派生的 `str` / `str?` 视图）**：
  - `trim(s: str) -> str`、`trim_start(s: str) -> str`、`trim_end(s: str) -> str`
  - `strip_prefix(s: str, prefix: str) -> str?`、`strip_suffix(s: str, suffix: str) -> str?`
  - `split_once(s: str, delimiter: str) -> (str, str)?`、`rsplit_once(s: str, delimiter: str) -> (str, str)?`
- **拥有型转换、切分与拼接**：
  - `replace(s: str, from: str, to: str) -> String`、`replacen(s: str, from: str, to: str, count: isize) -> String`、`repeat(s: str, n: isize) -> String`
  - `split_to_vec(s: str, sep: str) -> Vec<String>`、`lines_to_vec(s: str) -> Vec<String>`（Wave 1B `iter fn` 开放后增补惰性 `split` / `lines` 生成器）
  - `join(parts: []String, sep: str) -> String` / `join_str(parts: []str, sep: str) -> String`
- **ASCII 分类与转换（合并原 `ascii`）**：
  - 针对 `char` 与 `u8`：`is_ascii`、`is_ascii_alphabetic`、`is_ascii_alphanumeric`、`is_ascii_digit`、`is_ascii_hexdigit`、`is_ascii_whitespace`、`to_ascii_lowercase`、`to_ascii_uppercase`；
  - 针对 `str`：`is_ascii(s: str) -> bool`、`eq_ignore_ascii_case(a: str, b: str) -> bool`、`to_ascii_lowercase(s: str) -> String`、`to_ascii_uppercase(s: str) -> String`。
- **数值解析与进制转换**：
  - `pub error ParseIntError { Empty, InvalidDigit, PosOverflow, NegOverflow }`、`ParseFloatError`；
  - `parse_i64(s: str) -> i64 ! ParseIntError`、`parse_u64`、`parse_isize`、`parse_f64`、`from_str_radix_i64(s: str, radix: isize)`、`format_radix_i64(n: i64, radix: isize) -> String`。
- **可变缓冲构建器 `StringBuilder`（衔接 `P-06` `StringBuf`）**：
  - `new()`、`with_capacity(cap: isize)`、`push_str(mut self, s: str)`、`push_char(mut self, c: char)`、`len(self) -> isize`、`is_empty(self) -> bool`、`clear(mut self)`、`as_str(self) -> str`、`into_string(own self) -> String`。
- **点号调用衔接（联动 `BI1` 裁定）**：若 `BI1` 采纳扩展 Trait（方案 B/C），`std.str` 同步提供 `pub trait StrExt` 为 `str` / `String` / `literal` 挂载上述高频点调用方法（`s.trim()`、`s.starts_with(...)` 等）。

---

### 4.3 Layer 2 核心模块接口契约草案（容器、哈希、编解码与路径）

#### 4.3.1 `std.hash`（对标 Rust `core::hash::Hasher`）
- `pub trait Hasher`：`write(mut self, bytes: []u8)`、`write_u8` / `write_u32` / `write_u64` / `write_isize`、`finish(self) -> u64`；
- 具体实现：`Fnv1a64`（零种子轻量确定性哈希）、`SipHasher13`（带 `(k0: u64, k1: u64)` 种子的抗哈希碰撞洪水哈希器）。

#### 4.3.2 `std.collections`（对标 Rust `std::collections`，前置依赖 `BG1`、`BG3`）
所有容器统一遵守 `NonView` 元素约束与 `isize` 容量/长度约定：
1. **`HashMap<K: NonView + Eq + Hash, V: NonView>`**（统一修订 `P-03` Part B）：
   - 构造与容量：`new()`、`with_capacity(cap: isize)`、`len(self) -> isize`、`cap(self) -> isize`、`is_empty(self) -> bool`、`clear(mut self)`、`reserve(mut self, additional: isize)`；
   - 增删查改：`insert(mut self, own k: K, own v: V) -> V?`、`remove(mut self, k: K) -> V?`、`contains_key(self, k: K) -> bool`；
   - **双轨读取/原地修改（R-Map-5）**：
     - 对 `V: Clone` 特化或方法：`get(self, k: K) -> V?`；
     - 对任意 `V`（含 `UniqueMove`）：`with<R>(self, k: K, f: fn(V) -> R) -> R?`、`modify<R>(mut self, k: K, f: fn(mut V) -> R) -> R?`、`get_or_insert_with(mut self, own k: K, default_fn: fn() -> V)`。
2. **`HashSet<T: NonView + Eq + Hash>`**：`new`、`with_capacity`、`insert(mut self, own v: T) -> bool`、`remove(mut self, v: T) -> bool`、`contains(self, v: T) -> bool`、`len`、`is_empty`、`clear`、集合运算（`is_subset`、`is_disjoint`）。
3. **`VecDeque<T: NonView>`**（Phase 1 先基于 `SlotBuf<T>` 实装环形队列，对外直接定名对齐 Rust `VecDeque` 以免二次改名！）：
   - `new()`、`with_capacity(cap: isize)`、`push_back(mut self, own v: T)`、`push_front(mut self, own v: T)`、`pop_back(mut self) -> T?`、`pop_front(mut self) -> T?`、`front` / `back`（`T: Clone` 返回 `T?`，另配 `with_front` / `modify_front`）、`swap(mut self, i: isize, j: isize)`、`len`、`is_empty`、`clear`。
4. **`BinaryHeap<T: NonView + Ord>`**：最大堆（配合 `std.cmp.Reverse<T>` 支持最小堆），提供 `new`、`with_capacity`、`push(mut self, own item: T)`、`pop(mut self) -> T?`、`peek`（`T: Clone`）/`with_peek`、`into_sorted_vec(own self) -> Vec<T>`。
5. **`FlatMap<K: NonView + Ord, V: NonView>`**：基于有序 `Vec` 的紧凑缓存友好映射（小规模配置表与符号表利器），接口与 `HashMap` 对齐并额外支持 `lower_bound` 范围查询。
6. **`BitSet`**：基于 `Vec<u64>` 的紧凑动态位图（`with_capacity(nbits: isize)`、`insert`/`set`、`remove`/`clear_bit`、`toggle`、`contains`/`test`、`count_ones() -> isize`、`union_with`、`intersect_with`）。
7. **`LruCache<K: NonView + Eq + Hash, V: NonView>`**：基于 `handle(own)` 主柄池 + `handle` 弱柄双向链表的零 `raw` 指针定容 LRU 缓存（`with_capacity(cap: isize)`、`put`、`get`、`remove`、`len`）。

#### 4.3.3 `std.codec`、`std.path` 与 `std.rand`
- **`std.codec.{hex, base64, varint}`**：统一提供拥有型分配接口（`encode(src: []u8) -> String`、`decode(s: str) -> Vec<u8> ! CodecError`）与零分配缓冲写入接口（`encode_into(src: []u8, mut dst: []u8) -> isize ! CodecError`、`decode_into(s: str, mut dst: []u8) -> isize ! CodecError`）；
- **`std.path`**（纯词法，$\varepsilon = \emptyset$）：`is_absolute(p: str) -> bool`、`parent(p: str) -> str?`、`file_name(p: str) -> str?`、`file_stem(p: str) -> str?`、`extension(p: str) -> str?`、`join(base: str, child: str) -> String`、`normalize(p: str) -> String`；
- **`std.rand`**（确定性伪随机，$\varepsilon = \emptyset$）：`pub trait Rng { pub fn next_u64(mut self) -> u64 ... }`、`SplitMix64`、`Pcg64`、`gen_range_i64(mut rng, lo: i64, hi: i64) -> i64`、`shuffle<T>(mut rng, mut s: []T)`。

---

## 5. 编译器内建符号、蓝图与 AST 查询机制（`jenny query`）

为彻底消除智能体在跨模块编码时“盲猜某个方法在哪个模块、盲猜参数顺序与修饰符”的摩擦，在编译器 CLI（`compiler/src/jenny.ts`）中新增只读内省子命令 **`jenny query`**：

1. **按符号名/关键词反查所属模块（Symbol-to-Module Lookup）**：
   - `jenny query <symbol>`（如 `jenny query binary_search`、`jenny query HashMap`、`jenny query trim`）：扫描 `library/builtin/`、`library/std/` 及当前工作区包索引，返回匹配的符号种类（函数 / 方法 / 类型 / Trait / Error）、精确导入路径（如 `import std.slice.{binary_search}`）、完整签名与 `requires`/`ensures` 契约摘要。
2. **导出模块脱敏或完整 `.jni` 蓝图（Blueprint Export）**：
   - `jenny query --module std.slice [--decl-only]`：直接输出该模块对外公开的 `.jni` 契约表面（自动内联展开 `pub import` 门面重导出项，使查询 `std.slice` 时一次性看到 `ops`/`search`/`sort` 的全部公开声明，无需关心内部文件拆分）。
3. **导出蓝图或指定函数的结构化 AST（AST JSON Export）**：
   - `jenny query --ast std.slice.binary_search` 或 `jenny query --ast-module std.slice`：输出规范化的 JSON AST（含形参三态 `mode`、类型节点、错误通道与契约子句），供代码迁移工具（Rust/C++ → Jenny 转译器）、`std_factory` / `pkg_factory` 上下文打包器及形式化分析器直接消费。
4. **与编译器诊断处方联动**：
   - 当用户或模型漏写 `import` 触发 `E0339` / `E0347` 时，诊断层可查询同一套内存轻量符号表，在 `fixRecipe` 中直接提示对应的 `import std.<domain>` 语句。

---

## 6. 正反例实测对照表（现状 vs 提案落地后）

| 编号 | 用例代码摘要 | 现行状态（检查器 / `jrt` 实测） | 本提案及前置单落地后预期行为 |
| :-: | :--- | :--- | :--- |
| **C-01** | `var v = Vec.new<heap Node>(); ...; v.swap(0, 1)` | ❌ `check` 报 `E0339`（`Vec` 无 `swap` 方法；写 `mem.swap(mut v[0], mut v[1])` 报 `E0106`，实测 `P1`） | ✅ 通过 `check` 与 `jrt`（`BG1` 落地后原地交换两槽，零析构、零克隆） |
| **C-02** | `val n: isize = v.len() - 4; if n < 0 { ... }` | ✅ `check` 与 `jrt` 通过（`Vec.len()` 已为 `isize`） | ✅ 全库所有容器（`HashMap`/`VecDeque`/`BitSet`）与查找偏移 100% 保持同口径 `isize`，无符号 `usize` 传入下标位继续报 `E0345` |
| **C-03** | `import std.str; val pos: isize? = str.find("éa", "a")` | ❌ 模块未建；且 `jrt` 中 `"éa".len()` 误得 `2`（`D170`），无 `as_bytes`（实测 `P2` 报 `E0339`） | ✅ `BG2` + `D170` + `std.str` 落地后通过，准确返回 UTF-8 字节偏移 `some(2)`，且 `"éa"[2..3] == "a"` |
| **C-04** | `import std.collections.{HashMap}; var m = HashMap.new<String, heap Conn>(); m.modify("db", fn(mut c: heap Conn) { c.ping() })` | ❌ 模块未建；`SlotBuf` 无定点写入与只读下标（实测 `P3` 报 `E0339`） | ✅ `BG3` + `HashMap` 落地后通过：`heap Conn` 零拷贝原地可变借用；若闭包内试图重入 `m.insert(...)`，静态报 `E0106` / `E0202` 拦截 |
| **C-05** | 在 `allow_effects = []` 包中 `import std.path; val p = path.join("a", "b")` | ❌ `std.path` 未建（若误放进 `std.fs` 则报 `E0204`，实测 `P6`） | ✅ 通过 `check` 与 `jrt`（`std.path` 位于 Layer 2 纯计算层，推导效果 $\varepsilon = \emptyset$） |
| **C-06** | `import std.str; fn bad() -> str { return make_string().trim() }`（若 `BI1` 启用扩展 Trait） | ✅ 探针 `P5` 已实测：返回临时 `String` 派生视图静态报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`** | ✅ 保持静态拦截 `E0207`，绝不产生悬垂 `str` |

---

## 7. 落地触点清单、实施拆分与回测反查

### 7.1 落地触点清单

| 类别 | 触点文件 / 目录 | 变更内容说明 |
| :--- | :--- | :--- |
| **规范卷** | [`surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)<br>[`next/10_builtins_registry.md`](../next/10_builtins_registry.md)<br>[`core/04_errors_and_effects.md`](../core/04_errors_and_effects.md) §5.2 | 1. 更新 `surface/03` 标准库四层架构、6 条映射总则与核心模块契约；<br>2. 随 `BG1`～`BG6` 通过 `builtin-sync` 更新 `next/10` 汇总表；<br>3. 若 `std.time` 新增或映射能力标签，同步更新 `core/04` §5.2 标准库模块效果表。 |
| **内建真值源** | `library/builtin/{vec, scalars, string, slots, arena}.jni` | 按 [`builtin_gaps.md`](../../../ledger/builtin_gaps.md) 分单补齐 `BG1`～`BG6` 并运行 `builtin-sync`。 |
| **编译器与 `jrt`** | `compiler/src/sema/builtin_sync.ts`<br>`compiler/src/verify/{decl_check, ownership_checker, effect_inferencer}.ts`<br>`compiler/runtime/jrt.ts`<br>`compiler/src/jenny.ts`（新增 `query`） | 1. 实现 `BG1`～`BG6` 检查与 `jrt` 语义，同批关闭 `D170`；<br>2. 若 `BI1` 选扩展 Trait 默认方法，修复 `P4b` 暴露的 `member_access.ts` 对 `BUILTIN_HOSTS` 默认方法查找缺口；<br>3. 核查 `effect_inferencer.ts` `aliasTable` 对非 `STD_TAGS` 标准库模块（如含 `AllocHandle` 的 `std.collections`）的域局部事实传导；<br>4. 新增 `jenny query` CLI 子命令；Phase 2 前落地 `BG7` 宿主原语并收紧 `__jn_*` 仅 `STD_PKG_ID` 可见。 |
| **标准库与计划** | `library/std/Tapestry.toml`、`library/std/mod.jni`、`library/std/CHECKLIST.md`、`library/std/**`<br>[`2026-11-28_phase1_std_construction_plan.md`](../../../plan/2026-11-28_phase1_std_construction_plan.md) | 拍板后修订 `phase1_std_construction_plan.md`（修正旧参数修饰符语序、`usize → isize`、门面重导出结构及合并 `bits`/`ascii`、移除 `arena_kv`），经 `std_factory` 分批实施。 |

### 7.2 分阶段实施拆分（不阻塞编译器主线 Wave 2/3）

1. **Step 0（底座清障单，Phase 1 启动前）**：落地 P0 内建缺口 `BG1`（序列 `.swap` 与可写切片借出）、`BG2` + `D170`（字符串 UTF-8 字节视图/构造与 `jrt` 字节长度对齐）、`BG3`（`SlotBuf` 定点写入与只读下标），同步落地 `BG4`～`BG6`；
2. **Step 1（工具链查询单，可并行）**：在 `compiler/src/jenny.ts` 落地 `jenny query`（模块反查 + 门面展开 `.jni` 导出 + 函数 AST JSON 导出）；
3. **Step 2（`std` Phase 1 / Wave 1A 纯计算与安全容器建设）**：依托 `std_factory` 按 Layer 1（`cmp`、`math`、`slice`、`str`）→ Layer 2（`hash`、`collections`、`codec`、`path`、`rand`）顺序分批交付；
4. **Step 3（`std` Phase 2 / Wave 1B 系统能力与并发衔接）**：落地 `BG7` 宿主桥接、`P-06` `fmt`、`P-23` `iter fn` 惰性迭代器与 Layer 3/4 模块。

### 7.3 回测反查（对齐 [`regression_catalog.md`](../tests/regression_catalog.md) §2）

- 触及 `library/builtin/*.jni`（`next/10`）与下标空间（`core/01 §2`）：回测公理 **`A1`、`A4`、`A8`、`A12`**，必跑套件 **`E9`、`E14`、`E16`、`E25`、`E26`**；
- 触及可写切片借出与视图返回溯源（`core/03 §2, §3.2, §3.3, §3.6, §3.7`）：回测公理 **`A4`、`A5`、`A6`、`A12`**，必跑套件 **`E14`、`E16`（`E0202`/`E0207`）、`E27`、`E28`、`E32`、`E33`**；
- 触及标准库能力推导（`core/04 §5.1–§5.2`）：回测公理 **`A14`**，必跑套件 **`E14`、`E25`**；
- 触及内建类型谓词表时联动核验 **`E42`**（`formal_check.ts`）。

---

## 8. 待评审与待裁定项汇总（一次列清，每项附推荐建议）

| 编号 | 待裁定议题 | 备选方案与推荐建议 |
| :-: | :--- | :--- |
| **`Q1`** | **四层 16 模块划分与碎片裁剪** | **推荐采纳 §3.2**：对外统一 `import std.<domain>` 两级门面（对内拆小文件 `pub import` 聚合），仅 `std.codec.{hex, base64, varint}` 保留三级子模块；合并 `bits` 进 `std.math`、合并 `ascii` 进 `std.str`，剔除业务练习题 `arena_kv` 不进正式 `std`。 |
| **`Q2`** | **全库尺寸与下标统一 `isize`（修订 `P-03` Part B 残留 `usize`）** | **推荐采纳（用户已初步确认）**：所有标准库长度、容量、下标、偏移返回值与形参统一用 `isize` / `isize?`，同步将 `P-03` 未拍板后半部分的 `usize` 统一刷为 `isize`；`usize` 仅保留在 `sizeof` / `alignof` 等物理布局查询。 |
| **`Q3`** | **内建类型点调用方案定案（联动 [`builtin_inherent_impl.md`](../../../ledger/builtin_inherent_impl.md) `BI1`）** | **推荐方案 B（标准库扩展 Trait）或方案 C（极简 ~10 个高频方法进 `builtin` + 其余走方案 B）**，并同批修复探针 `P4b` 发现的 `member_access.ts` 对 `BUILTIN_HOSTS` 未覆写默认方法的查找遗漏，以及评估点方法与同名模块自由函数是否双轨保留（供 `\|>` 管道与高阶函数传参）。 |
| **`Q4`** | **无 `&V` 引用返回下的容器单元素访问协议（R-Map-5）** | **推荐采纳双轨制**：对 `V: Clone` 提供 `get(self, k: K) -> V?` 直接返回值；对任意 `V`（含 `UniqueMove`）统一提供闭包作用域原地访问 `with<R>(self, k: K, f: fn(V) -> R) -> R?` 与 `modify<R>(mut self, k: K, f: fn(mut V) -> R) -> R?`。 |
| **`Q5`** | **双端环形队列公开命名统一** | **推荐直接定名为 `VecDeque<T>`**（对标 Rust `std::collections::VecDeque`，避免 Phase 1 叫 `RingDeque`、Phase 2 又改名 `VecDeque` 造成生态分裂；Phase 1 底层用 `SlotBuf<T>` 实现，后续透明升级缓冲布局而不破签名）。 |
| **`Q6`** | **二分查找返回类型与 C++ 上下界函数去留（R-Map-6）** | **推荐采纳**：`binary_search` 返回 `pub enum SearchResult { Found(isize), NotFound(isize) }`，并同步提供 `partition_point`（Rust 对标）与 `lower_bound` / `upper_bound`（C++ `<algorithm>` 零摩擦迁移对标）。 |
| **`Q7`** | **`std.time` 时钟读取的效果标签归属** | `Duration` 纯算术为 $\emptyset$（`Pure`）；对于 `Instant.now()` / `SystemTime.now()`，评审裁定：(a) 归入既有 `IO`（或 `Env`）能力标签，零新增标签；或 (b) 新增独立轻量 `Clock`/`Time` 能力标签（联动 `P-09`）。**推荐 (a) 归入 `IO` 或免新增重型标签以保持 7 能力集收敛，待与 `P-09` 联审确认**。 |
| **`Q8`** | **`jenny query` CLI 形态与输出规范** | **推荐采纳 §5**：支持按符号反查模块、`--module <mod>` 导出聚合后的公开 `.jni` 蓝图、`--ast <symbol>` 导出 JSON AST，并在独立工具链单中先于 `pkg_factory`（或与 `std_factory` 并行）落地。 |
