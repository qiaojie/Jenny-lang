# `enumerate` 与 `iterate` 的内建声明及统一迭代协议提案（P-23）

> **提案编号**：P-23
> **状态**：已按拍板结论修订（`v2`，2026-11-03 拍板 D1–D9 与 §5 统一迭代模型；待独立评审后合入正式规范）。
> **来源**：用户 2026-11-03 要求 `enumerate`、`iterate` 在 `builtin` 中显式声明并统一规范；S2.1b-3 验收报告（`docs/tests/2026-11-03_s2_1b_3_acceptance.md`，在 `S2.1` 分支）§10 的 R5-B9、J8。
> **影响的规范卷**：[`next/00 §4.1、§7`](../next/00_syntax_and_control_flow.md)；[`next/10 表 4`](../next/10_builtins_registry.md)；[`next/08`](../next/08_diagnostics_registry.md)；[`core/01 §1.4`](../core/01_types.md)；[`core/02 §4.5`](../core/02_ownership_and_borrowing.md)（D9 收紧，L0 增量推演见 §3.3）；[`next/04 附录 D`](../next/04_arena.md)；[`surface/01 §3.1`](../surface/01_syntax_control_flow.md)；[`P-17 §2.3`](./const_and_executable_builtin_jni_proposal.md)；[`P-03 §3`](./stdlib_collections_cmp_and_mem_proposal.md)。
> **影响的编译器消费者**：`sema/builtin_sync.ts`、`sema/builtins.ts`、`frontend/feature_gate.ts`、`verify/decl_check.ts`、`verify/ownership_checker.ts`、`hir/desugar.ts`、`backend/js/gen.ts`、`runtime/jrt.ts`。
> **实测基线**：`99c4b90`（`S2.1` 分支），探针结果与本提案落地后期望行为对照见 §6。

---

## 1. 问题与背景

现行规范与编译器中关于“迭代”存在六处口径分裂，互相对不上：

| # | 出处 | 现行说法 | 核心问题 |
| :-: | :--- | :--- | :--- |
| 1 | [`next/00 §7.2`](../next/00_syntax_and_control_flow.md) | `enumerate()` 是 `iter fn`，调用**不是值、无类型** | `next/10` 曾将其登记为返回 `Vec` 的普通方法 |
| 2 | `next/10` 表 4（`S2.1` `39daae9`） | `pub fn enumerate(self) -> Vec<(isize, T)>` | `val e = v.enumerate()` 骗过静态检查，到 `jrt` 触发 illtyped |
| 3 | [`P-17 §2.3`](./const_and_executable_builtin_jni_proposal.md) | `for x in c` 对应 `marker.jni` 里的内部协议 Trait `Iterable<T>` | 未落地，且在无 `&'a T` 的 Jenny 中普通 Trait 方法无法返回 `UniqueMove` 元素的借用绑定 |
| 4 | `builtin_sync.ts` 手写 | 蓝图属性 `@builtin(..., iter_elem = "T")` | 不来自 `next/10` 真值源，检查器和 `jrt` 均不读取，且误标了不可顺序遍历的 `SlotBuf<T>` |
| 5 | `decl_check.ts` 的 `elemOf` | 手写的可迭代类型白名单 | 与第 4 项不一致，且对未知类型（如无约束泛型形参 `T`）回退为 `OPAQUE` 静默放行 `fn g<T>(c: T) { for x in c {} }` |
| 6 | [`core/02 §4.5`](../core/02_ownership_and_borrowing.md)、`next/00` `ForBinding` 注释 | 称双绑定末位可带 `own`（如 `for i, own x in own c.enumerate()`） | 与 `next/00 §7.3`（禁止 `yield own`，消费式移交唯一合法形态为 `for own x in own c`）自相矛盾，且 `own c.enumerate()` 在语法上解析为对无类型调用结果取 `own` |

此外，`next/04` 附录 D 与 `00 号推演` Q5 写了 `c.iter()`，但 `iter` 是全局保留关键字（报 `E0105`）；`next/00 §7.1` 示例又写成 `items`。全仓库此前没有一个迭代方法名在 `builtin` 真值源中真正完成规范声明。

---

## 2. 核心设计：以 `iter fn`（`iterate` / `enumerate`）统一全语言迭代协议

### 2.1 架构总则：为什么用 `iter fn iterate(self)` 统一内建与用户类型？

1. **在无 `&'a T` 的 Jenny 中，`iter fn`（原位展开）是容器产出借用绑定的唯一自洽底座**：
   - Jenny 不设带生命周期的引用类型 `&'a T`；借用绑定（`Borrowed(host)`，[`core/02 §4.6`](../core/02_ownership_and_borrowing.md)）仅存在于局部语法绑定点（`for`、`match`、`if is`），不能作为普通函数 `fn next(mut self) -> T?` 的返回值（否则当 `T` 为 `UniqueMove` 时变成移出消费）；
   - 只有通过 `iter fn` + `yield` 的**编译期原位展开**（[`next/00 §7.2`](../next/00_syntax_and_control_flow.md)），才能让内建容器、标准库容器（`HashMap`、`VecDeque`）以及未来的用户自定义容器（如 `RingBuf<heap Node>`、`BinaryTree`）在不引入任何 `'a` 生命周期和手写迭代器状态机的前提下，安全产出 `UniqueMove` 元素的只读借用绑定并自动冻结宿主结构。
2. **单一概念，废除“表 1 `iter_elem` + 表 4 方法”双轨制（D1-A + D2-A + D4-C 合一）**：
   - **约定 `iterate` 为全语言默认迭代协议方法名**：当 `for ... in c` 的迭代源 `c` 不是一个显式 `iter fn` 调用时，**`for ... in c` 恒定义为 `for ... in c.iterate()` 的语法糖**；
   - **判断任意类型 `C` 能否直接用于 `for ... in c`，充要条件是 `C` 拥有 `iter fn iterate(self)` 方法**；
   - **`iterate` 与 `enumerate` 的关系**：
     - **`iterate(self) -> T`（或 `-> (K, V)`）**：只拿元素的**默认生成器**，支撑 `for x in c`（及 `for k, v in map`）；
     - **`enumerate(self) -> (isize, T)`**：建立在 `iterate` 之上、顺带维护从 `0` 递增的 `isize` 序号的**带下标生成器**，支撑 `for i, x in c.enumerate()`。

### 2.2 内建声明与 [`next/10`](../next/10_builtins_registry.md) 登记表规则

1. **`next/10` 表 4 新增一列“形态（`kind`）”**：
   - 普通方法/关联函数填 `—`，内建生成器填 **`iter`**（写法与现有 `retView` 列一致）；
   - `builtin-sync` 读取该列生成 `pub iter fn ...` 蓝图签名并在 `builtins.gen.ts` 中导出 `isIter: true`；
   - `builtin-check` 双向校验 `library/builtin/*.jni` AST 的 `FnDecl.isIter` 与表 4 完全一致；
   - **表 1 不加“迭代元素”列**，同时从 `builtin_sync.ts` 中删除手写的 `iter_elem` 属性。
2. **内建类型在 `next/10` 表 4 登记的 `iter fn` 全集**：

| 宿主类型 | 方法名 | 状态 | 阶段 | 蓝图文件 | 形态 | 类型参数 | 形参列表 | 返回负载类型 | 语义说明 |
| :--- | :--- | :---: | :---: | :--- | :---: | :---: | :--- | :--- | :--- |
| **`Vec<T>`** | `iterate` | `现行` | 阶段 1/2 | `vec.jni` | `iter` | `T` | `(self)` | `T` | 按索引 `0..self.len()` 顺序产出元素（支撑 `for x in v` 与 `for x in v.iterate()`） |
| **`Vec<T>`** | `enumerate` | `现行` | 阶段 1/2 | `vec.jni` | `iter` | `T` | `(self)` | `(isize, T)` | 按序产出 `(下标, 元素)` 二元负载（支撑 `for i, x in v.enumerate()`） |
| **`[]T`** | `iterate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T` | `(self)` | `T` | 按索引 `0..self.len()` 顺序产出切片元素 |
| **`[]T`** | `enumerate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T` | `(self)` | `(isize, T)` | 按序产出 `(下标, 元素)` 二元负载 |
| **`[N]T`** | `iterate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T, const N: isize` | `(self)` | `T` | 按索引 `0..N` 顺序产出定长数组元素 |
| **`[N]T`** | `enumerate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T, const N: isize` | `(self)` | `(isize, T)` | 按序产出 `(下标, 元素)` 二元负载 |
| **`Range<T>`**, **`RangeInclusive<T>`** | `iterate` | `现行` | 阶段 1/2 | `scalars.jni` | `iter` | `T: Ord` | `(self)` | `T` | 从 `start` 递增至 `end` 产出 `T`（不提供 `enumerate`） |
| **`String`**, **`str`**, **`literal`** | `iterate` | `现行` | 阶段 1/2 | `string.jni` | `iter` | `—` | `(self)` | `char` | 按 UTF-8 Unicode 标量值顺序解码产出 `char`（不提供 `enumerate`，避免字节偏移与字符序号歧义） |
| **`arena('a) []T`**, **`arena(mut, 'a) []T`** | `iterate`, `enumerate` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `iter` | `T` | `(self)` | `T` / `(isize, T)` | 随 `P-07 §3.3.2` 合入，按位复制产出元素 `T`（无品牌切片先调 `.get()?`） |
| **`arena('a) str`** | `iterate` | `vnext` | 阶段 2 (`S2.3`) | *(阶段 2 `domains.jni`)* | `iter` | `—` | `(self)` | `char` | 按 UTF-8 标量值顺序产出 `char` |

> **显式不登记 `iterate` 的类型**：
> - **`SlotBuf<T>`**：带空槽的固定容量槽位池（[`surface/03 §3`](../surface/03_stdlib_surface.md)），仅支持按槽位号 `is_occupied(idx)` / `take(idx)` 访问，**不登记 `iterate` 也不登记 `enumerate`**，直接写 `for x in slot_buf` 静态报错；
> - **标量（`i64` 等）、无 `iterate` 的结构体、以及未受约束的泛型类型形参 `T`**：因查找不到 `iterate` 方法，写 `for x in c` 一律静态报错，彻底封堵 `fn g<T>(c: T) { for x in c {} }` 的类型漏洞。

### 2.3 静态检查与语法位置规则（6 条铁律）

1. **门禁规则**：`feature_gate.ts` 对内建蓝图（`ownerPkg === "<builtin>"`）豁免 `FnDecl.isIter` 的 `E0109` 检查；用户代码手写 `iter fn` / `yield` 仍报 `E0109`（待 vNext 开放用户 `iter fn` 时放开）。
2. **调用位置唯一性（D7-A & D8-A）**：
   - `iter fn` 调用表达式**不是值、无类型**，仅允许**直接**（不得加括号 `(v.enumerate())`，不得包裹在 `if` / `match` 分支内）作为 `for ... in <iter-call>` 的迭代源；
   - 出现在任何其他表达式位置（赋给变量 `val e = v.enumerate()`、作实参、继续链式调用 `v.enumerate().len()`、括号或条件表达式包裹）时，静态报新增专用诊断码（合入时由 `next/08` 分配，下称 `E_ITER_CALL_NOT_VALUE`）；
   - 将 `iter fn` 方法名当作字段/函数值引用（如 `val f = v.enumerate`）按未知字段/方法引用报错。
3. **一元负载与二元负载的绑定配对规则（D6-A）**：
   - 在 `iter fn` 返回位置，顶层二元组记法 `-> (A, B)` **专用于表示每次迭代产出二元位置投影**（不构造运行期元组值），**必须且只能**用双绑定 `for a, b in ...` 接收；
   - 返回非顶层二元组 `-> T` 的 `iter fn` 表示每次迭代产出一元负载，**必须且只能**用单绑定 `for x in ...` 接收；
   - 绑定个数与 `iter fn` 负载元数不符（如 `for pair in v.enumerate()` 或对 `a: [](isize, i64)` 写 `for i, x in a`）静态报 **`E0345_TYPE_MISMATCH`**。
4. **消费式遍历唯一形态规则（D9-A）**：
   - **消费式移交遍历的唯一合法形态是单绑定直遍历拥有型序列容器：`for own x in own c`**（其中 `c` 为 `Vec<T>` 或 `[N]T`，要求 `own` 在绑定与源两处同时出现，仅一处出现报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）；
   - **`iter fn` 调用（含 `c.iterate()`、`c.enumerate()`）及双绑定 `for a, b in ...` 严禁带 `own`**（无论写 `for i, own x in own c.enumerate()`、`for own i, x in ...`、`for i, own x in own c` 还是 `for own x in own c.iterate()`，一律报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**，修复提示引导改写为 `var i: isize = 0; for own x in own c { ...; i = i + 1 }`）。
5. **按方法条目判定，禁止按方法名硬编码**：
   - 编译器在 `decl_check.ts`、`ownership_checker.ts`、`desugar.ts`、`gen.ts` 中一律根据接收者静态类型解析到的 **`iter fn` 声明条目**判断是否为生成器调用，不再按字符串 `"enumerate"` 硬编码特判；
   - 用户在自定义结构体 `MyType` 上定义普通方法 `pub fn enumerate(self) -> [2]i64` 时，`q.enumerate()` 按普通方法调用返回 `[2]i64`，随后的 `for x in q.enumerate()` 再按 `[2]i64.iterate()` 正常遍历两个 `i64` 元素。
6. **自动脱壳一层的接收者适配（[`core/02 §2.5`](../core/02_ownership_and_borrowing.md)）**：
   - 由于 `for x in c` 定义为调用 `c.iterate()`（只读 `self` 方法），当 `c` 为 `heap Vec<T>` 时，沿用方法调用接收者自动脱壳一层的既定规则，直接支持 `for x in boxed_vec` 与 `for i, x in boxed_vec.enumerate()`。

---

## 3. 语义定义、L0 增量推演与典型代码示例

### 3.1 `iterate` 的等价展开

当 `for` 语句的迭代源 `c` 不是一个显式 `iter fn` 调用且非 `a..b` / `a..=b` 区间字面量时：

```jenny fragment
for x in c { body }
// 恒等于
for x in c.iterate() { body }
```

对内建序列 `Vec<T>`、`[]T`、`[N]T`，`for x in c.iterate() { body }` 展开为对 `c` 的只读冻结遍历，每轮将 `x` 按 [`core/02 §4.1` 四分流](../core/02_ownership_and_borrowing.md)绑定到第 `$i` 个元素位置；对 `String`、`str`、`literal`，按 UTF-8 标量值顺序解码产出 `x: char`（期间冻结宿主 `String`）。

### 3.2 `enumerate` 的等价展开

```jenny fragment
for i, x in c.enumerate() { body }
// 恒等于（$n 是不可见的循环内部计数器）
var $n: isize = 0
for x in c.iterate() {
    val i: isize = $n
    $n = $n + 1
    body
}
```

`$n` 先于 `body` 递增，因此 `body` 内的 `continue` 不会漏加下标。由该展开式直接推出以下全部性质（无需另立特判规则）：

| 性质 | 推导依据 | 实测验证 |
| :--- | :--- | :--- |
| 循环期容器结构冻结 | 外层即 `for x in c.iterate()`，[`core/02 §4.4`](../core/02_ownership_and_borrowing.md) 直接适用 | 循环内 `v.clear()` 报 `E0202` ✅ |
| `x` 为借用绑定，三禁忌适用 | 同上，`core/02 §4.2–§4.3` 直接适用 | 循环内 `w.push(own x)` 报 `E0211` ✅ |
| `i` 为只读 `isize` | 展开式内 `val i: isize = $n` | 循环内 `i = 3` 报 `E0106` ✅ |
| `UniqueMove` 元素零移动、零拷贝 | 直接解构为两个独立绑定 `i` 与 `x`，不构造 `(isize, T)` 元组值 | `Vec<Vec<i64>>`、`Vec<heap Node>` 可直接 `enumerate()` ✅ |
| `break`、`continue`、带标签跳转与嵌套 | 标准 `for` 循环 | `jrt` 实测通过 ✅ |
| 临时接收者（如 `mk().enumerate()`）保活 | 与 `for x in mk()` 一致，临时值作用域覆盖整个循环 | `mk().enumerate()` `jrt` 实测无 UAF / 泄漏 ✅ |

### 3.3 D9（禁止 `enumerate` 消费式遍历）的 L0 纸面推演

- **修订点**：
  1. [`core/02 §4.5`](../core/02_ownership_and_borrowing.md) 第 332 行：删去“双绑定（`for i, x in c.enumerate()`）只有最后一个绑定可以带 `own`，下标恒为按值绑定”，改为“消费式遍历仅限单绑定容器直遍历 `for own x in own c`；双绑定与 `iter fn` 调用严禁携带 `own`（报 `E0211`）”；
  2. [`next/00` 附录 A `ForBinding`](../next/00_syntax_and_control_flow.md) 注释同步更新。
- **安全性推演**：
  1. **方向**：将原本静态放行但运行期未实现（`jrt` 无法执行）且与 `next/00 §7.3` 冲突的写法改为**编译期拒绝（`E0211`）**，属于纯静态收紧，被接受的程序集合真缩小，不可能引入任何新的内存安全缺陷（$\Omega_1\text{–}\Omega_4$ 及 A1–A15 恒保持）；
  2. **语法与语义消歧**：消除了 `in own c.enumerate()` 中前缀 `own` 作用于无类型调用结果 `c.enumerate()` 而非接收者 `c` 的语法优先级错位；
  3. **表达力等价性**：需要消费元素并同时获取序号的用户代码，可写为显式计数器循环：
     ```jenny fragment
     var i: isize = 0
     for own x in own vec_of_boxes {
         consume_with_index(i, own x)
         i = i + 1
     }
     ```
     该写法完全落在已验证的 `core/02 §4.5` 单绑定消费式遍历（含 `break`/`return` 剩余元素自动析构）之内。

### 3.4 典型代码示例与用户类型扩展范式

#### 示例 1：内建序列容器（`Vec<T>`、`[]T`、`[N]T`，含 `UniqueMove` 元素）

```jenny
pub struct Node {
    pub id: i64
}

pub fn sum_nodes(nodes: Vec<heap Node>) -> i64 {
    var total: i64 = 0

    // 1. 默认遍历：for n in nodes 等价于 for n in nodes.iterate()
    //    n 为 heap Node 的只读借用绑定（不移动所有权，循环期冻结 nodes）
    for n in nodes {
        total = total + n.id
    }

    // 2. 带序号遍历：显式调用 .enumerate()，配对双绑定 for i, n
    for i, n in nodes.enumerate() {
        if i == 0 {
            total = total + n.id * 10
        }
    }

    return total
}
```

#### 示例 2：只登记 `iterate`、不登记 `enumerate` 的内建类型（`String`/`str`/`literal` 与 `Range`）

```jenny
pub fn count_chars_and_range(s: String, limit: isize) -> isize {
    var count: isize = 0

    // 1. String / str / literal 均登记 iterate(self) -> char，按 Unicode 码点遍历
    for ch in s {
        if ch == 'a' {
            count = count + 1
        }
    }

    // 2. Range<isize> 登记 iterate(self) -> isize
    for k in 0..limit {
        count = count + k
    }

    return count
}
```

#### 示例 3：标准库键值容器（`P-03` `HashMap<K, V>`）与用户自定义容器（vNext 开放用户 `iter fn` 后）

```jenny fragment
// A. 标准库 HashMap<K, V>：默认 iterate 产出 (K, V) 二元负载
impl<K: Eq + Hash, V> HashMap<K, V> {
    pub iter fn iterate(self) -> (K, V)
    pub iter fn keys(self) -> K
    pub iter fn values(self) -> V
}
// 调用方直接写 `for k, v in map`（自动脱糖为 `for k, v in map.iterate()`）
// 或写 `for k in map.keys()`（单绑定）

// B. 用户自定义环形缓冲区（vNext 放开用户 iter fn 后）：
//    实现 iterate 即可直接用于 `for x in ring`！
pub struct RingBuf<T> {
    buf: Vec<T>
    head: isize
    len: isize
}

impl<T> RingBuf<T> {
    pub iter fn iterate(self) -> T {
        for offset in 0..self.len {
            val idx: isize = (self.head + offset) % self.buf.len()
            yield self.buf[idx]
        }
    }

    pub iter fn enumerate(self) -> (isize, T) {
        var i: isize = 0
        for x in self {
            yield (i, x)
            i = i + 1
        }
    }
}
```

---

## 4. D1–D9 决策拍板汇总（2026-11-03）

| 编号 | 决策议题 | 拍板选项与结论 | 核心理由 |
| :-: | :--- | :--- | :--- |
| **D1** | `enumerate` 是什么 | **A. 内建 `iter fn`**（`pub iter fn enumerate(self) -> (isize, T)`） | 与 `next/00 §7.2` 原位展开一致；零堆分配；支持 `UniqueMove` 元素借用遍历 |
| **D2** | `iterate` 的名字与存废 | **A. 保留 `iterate` 作为全语言默认迭代协议方法**（`for x in c` $\equiv$ `for x in c.iterate()`） | 统一内建容器、标准库 `HashMap`/`VecDeque` 与未来用户自定义类型的默认迭代入口；废除 `.iter()`（`iter` 为保留字） |
| **D3** | 怎么在 `next/10` 声明 `iter fn` | **A. `next/10` 表 4 增加“形态”列（`—` / `iter`）** | 机器可读，`builtin-sync` 与 `builtin-check` 双路校验 |
| **D4** | 怎么声明类型可迭代 | **C. 以拥有 `iter fn iterate(self)` 方法作为可迭代的唯一定义**（不设表 1 额外列，移除手写 `iter_elem`） | 消除“表 1 一套属性 + 表 4 一套方法”的重复概念；无 `iterate` 的类型（含 `SlotBuf`、标量、无约束泛型 `T`）自动被方法查找拦截 |
| **D5** | 字符串迭代 | **A. `str`、`String`、`literal` 均登记 `pub iter fn iterate(self) -> char`**（不登记 `enumerate`） | 消除 `literal <: String <: str` 中间一环不可遍历的断层；`jrt` 补齐 UTF-8 码点遍历 |
| **D6** | 二元负载怎么写 | **A. `-> (A, B)` 顶层二元组在 `iter fn` 返回位专表二元产出**，强制配对双绑定 `for a, b in ...` | 零新文法，同时打通 `v.enumerate()`、`for k, v in map`（`HashMap.iterate(self) -> (K, V)`）与用户二元生成器 |
| **D7** | 非法位置调用诊断码 | **A. 新增专用诊断码**（合入时由 `next/08` 分配） | `iter fn` 调用无类型，位置错误与类型不匹配（`E0345`）修复方式不同 |
| **D8** | 括号与条件包裹的 `iter fn` 调用 | **A. 迭代源必须直接是 `iter fn` 调用表达式**，括号 `(v.enumerate())` 与 `if`/`match` 包裹均报新码 | 严格契合“`iter fn` 调用是原位展开的语法构造、不是值表达式” |
| **D9** | `enumerate` 能否消费式遍历 | **A. 不允许**（`iter fn` 只产出借用；消费式遍历唯一形态为 `for own x in own c`） | 消除 `next/00 §7.3` 与 `core/02 §4.5` 的矛盾及 `own (c.enumerate())` 的语法错位 |

---

## 5. 六项重点问题收口说明

1. **`iterate` 与 `|>` 惰性管道的关系**：
   - `iterate` 的首要定位是**统一 `for ... in c` 的默认迭代协议**（使内建类型、标准库容器与未来用户类型共用同一套方法查找规则），不再依赖 `|>` 惰性管道才能证明自身存在价值；
   - `|>` 惰性流源（`00 号推演` 🟠-2）维持 deferred，待后续单独处理，不阻塞本提案落地。
2. **二元负载 `-> (A, B)` 与真元组的边界**：
   - 规定 `iter fn` 返回位置的顶层二元组 `(A, B)` 固定表示二元产出（对应双绑定 `for a, b`）；未来用户 `iter fn` 若需向单绑定 `for item` 产出一个复合值，按 Jenny 惯例使用具名 `struct Pair`。
3. **泛型函数 `fn g<T>(c: T) { for x in c {} }` 的漏洞闭合**：
   - 按 D4-C，`for x in c` 通过查找 `c` 上的 `iterate(self)` 方法判定可迭代性。无约束类型形参 `T` 上不存在 `iterate` 方法，因此 `for x in c` 在定义处直接静态报错，彻底关闭 `g(1)` 溜到 `jrt` 才报 illtyped 的漏洞。
   - 对 `P-17 §2.3` 中提及的 `Iterable<T>`：更新说明为“阶段 1–2 由 `next/10` 表 4 的 `iter fn iterate(self)` 承载，不单独暴露 `Iterable` Trait（未来随用户 `iter fn` 开放静态单态化 `trait Iterable`）”。
4. **`iter fn` 进内建蓝图的门禁豁免**：
   - `feature_gate.ts` 对 `ownerPkg === "<builtin>"`（或内建蓝图路径）豁免 `FnDecl.isIter` 的 `E0109` 门禁，确保 `builtin-check`、包加载与 `std-check` 零冲突。
5. **接收者范围**：
   - `iterate` 登记于 `[]T`、`[N]T`、`Vec<T>`、`Range<T>`、`RangeInclusive<T>`、`String`、`str`、`literal`（及阶段 2 `S2.3` 的 `arena('a) []T`、`arena(mut, 'a) []T`、`arena('a) str`）；
   - `enumerate` 登记于 `[]T`、`[N]T`、`Vec<T>`（及 `arena('a) []T`、`arena(mut, 'a) []T`）；
   - `SlotBuf<T>` 两个都不登记。
6. **元素的可变遍历**：
   - 维持 `core/02 §4.4` 现行规则，原地修改元素使用下标循环 `for i in 0..c.len() { c[i] = ... }`。

---

## 6. 实测现状与本提案落地后行为对照表

| # | 用例写法 | `S2.1` 现状（检查器 / `jrt`） | 本提案落地后（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- |
| 1 | `for i, x in v.enumerate()`（`Vec`、`[]T`、`[N]T`、`heap Vec`） | 接受 / 干净 | **接受 / 干净** |
| 2 | `for x in v.iterate()`（`Vec`、`[]T`、`[N]T`、`Range`、`String`、`str`、`literal`） | `E0339` / — | **接受 / 干净**（与 `for x in v` 等价） |
| 3 | `for i, x in mk().enumerate()` | 接受 / 干净 | **接受 / 干净** |
| 4 | `val e: Vec<(isize, i64)> = v.enumerate()` | 接受 / illtyped | **静态拒绝（`E_ITER_CALL_NOT_VALUE`）** |
| 5 | `v.enumerate().len()` | 接受 / illtyped | **静态拒绝（`E_ITER_CALL_NOT_VALUE`）** |
| 6 | `for p in v.enumerate()`（单绑定配二元 `iter fn`） | 接受 / 跑不了 | **静态拒绝（`E0345`：二元负载须用双绑定 `for i, x`）** |
| 7 | `for i, x in a`（`a: [](isize, i64)`，双绑定配一元 `iterate`） | 接受 / 跑不了 | **静态拒绝（`E0345`：一元负载须用单绑定 `for p`）** |
| 8 | `for own i, x in own v.enumerate()` | 接受 / 跑不了 | **静态拒绝（`E0211`）** |
| 9 | `for i, own x in own v.enumerate()` | 接受 / 跑不了 | **静态拒绝（`E0211`：D9-A 禁止 `iter fn` 消费式遍历）** |
| 10 | `for i, own x in v.enumerate()`（仅绑定带 `own`） | 接受 / 干净 | **静态拒绝（`E0211`）** |
| 11 | `for i, own x in own v`（双绑定不经 `enumerate`） | `E0345` / — | **静态拒绝（`E0211` / `E0345`）** |
| 12 | `fn g<T>(c: T) { for x in c {} }`，`g(1)` | 接受 / illtyped | **静态拒绝（`T` 无 `iterate` 方法）** |
| 13 | `for i, x in (v.enumerate())` | 接受 / 跑不了 | **静态拒绝（`E_ITER_CALL_NOT_VALUE`：D8-A 禁括号包裹）** |
| 14 | `for i, x in if c { v.enumerate() } else { w.enumerate() }` | 接受 / 跑不了 | **静态拒绝（`E_ITER_CALL_NOT_VALUE`）** |
| 15 | `val g = v.enumerate` | `E0311` / — | **静态拒绝（`E0311` / `E0339`）** |
| 16 | `for x in c.iter()` | `E0105` / — | **`E0105`（修复提示引导写 `for x in c`）** |
| 17 | `for c in s`（`str`、`literal`、`String`） | `str`/`literal` 接受但 `jrt` illtyped；`String` 报 `E0345` | **三者均接受 / `jrt` 按 UTF-8 码点遍历干净** |
| 18 | `for x in slot_buf`（`SlotBuf<i64>`） | 接受（元素类型丢成 `OPAQUE`）/ 未验证 | **静态拒绝（`SlotBuf` 无 `iterate` 方法）** |
| 19 | 用户定义 `fn enumerate(self) -> [2]i64`，`for x in q.enumerate()` | 接受 / 跑不了（被按名字误判为内建） | **接受 / 干净（按普通方法返回 `[2]i64` 再经 `[2]i64.iterate()` 遍历）** |

---

## 7. 取舍分析（AGENTS §4 第 1 条）

- **A（编码心智负担）**：显著改善。全语言迭代规则收敛为一句话——“`for ... in c` 即调用 `c.iterate()`，带序号用 `for i, x in c.enumerate()`，搬空用 `for own x in own c`”；查阅 `library/builtin/*.jni` 即可看到完整签名。
- **B（编译期形式化安全）**：显著改善。关闭了 `val e = v.enumerate()`、`fn g<T>(c: T) { for x in c {} }`、`for x in slot_buf`、`for i, own x in own v.enumerate()` 等全部静态放行但运行期崩溃/未定义的缺口，且真值源唯一（`next/10` 表 4）。
- **C（全路径零成本）**：不受影响。原位展开定义不分配任何堆上迭代器对象或元组临时值。

---

## 8. 落地触点清单

1. **规范卷**：
   - [`next/10_builtins_registry.md`](../next/10_builtins_registry.md)：表 4 增加“形态”列（`—` / `iter`），为 `Vec<T>`、`[]T`、`[N]T` 登记 `iterate` 与 `enumerate`，为 `Range<T>`、`RangeInclusive<T>`、`String`、`str`、`literal` 登记 `iterate`；
   - [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md)：§4.1、§7.2–§7.3 与附录 A `ForBinding` 注释写入 `iterate` 默认协议、二元负载 `(A, B)` 配对规则、直接调用位置限制与禁止 `iter fn` 消费式遍历；
   - [`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md)：§4.5 第 332 行修正双绑定 `own` 表述；
   - [`core/01_types.md`](../core/01_types.md)：§1.4 确认 `String`、`str`、`literal` 统一支持 `for ch in s`；
   - [`surface/01_syntax_control_flow.md`](../surface/01_syntax_control_flow.md) §3.1、[`next/04_arena.md`](../next/04_arena.md) 附录 D（`c.iter()` $\rightarrow$ `c`）、[`P-17 §2.3`](./const_and_executable_builtin_jni_proposal.md)、[`P-03 §3.1`](./stdlib_collections_cmp_and_mem_proposal.md)（`HashMap` 的 `for k, v in map` 对齐双绑定无括号写法）；
   - [`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)：分配并登记 `iter fn` 非法位置调用诊断码。
2. **生成物与编译器**：
   - `builtin_sync.ts`：解析表 4“形态”列生成 `pub iter fn` 与 `isIter: true`，移除手写 `iter_elem`；运行 `node src/jenny.ts builtin-sync` 与 `diag-sync`；
   - `feature_gate.ts`：对 `<builtin>` 蓝图豁免 `isIter` 的 `E0109`；
   - `decl_check.ts`、`ownership_checker.ts`、`desugar.ts`、`gen.ts`：统一按解析到的 `iter fn` 条目判定（取消按 `"enumerate"` 名字硬编码），实现 §2.3 的 6 条检查规则；
   - `runtime/jrt.ts`：补齐 `String`、`str`、`literal` 的 UTF-8 码点迭代支持。
3. **测试与回测清单**：
   - 将 §6 全部 19 项正反例纳入语料与编译器测试，并同步更新 [`regression_catalog.md`](../tests/regression_catalog.md)。
