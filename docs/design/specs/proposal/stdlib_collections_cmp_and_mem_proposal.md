# 标准库核心容器（`HashMap`/`HashSet`/`VecDeque`）、相等哈希契约与 `std.mem` 原语提案

> **状态**：待评审（v1，2026-10-30 起草）
> **优先级**：**P0（标准库与日常系统编程核心底座）**
> **建议实施阶段**：**阶段 1 末 / 阶段 2（`Eq`/`Hash` 与 `std.mem` 随阶段 1 S1.5 落地；`HashMap`/`VecDeque`/可恢复分配随阶段 2/4 标准库表面扩充落地）**
> **关联规范卷**：[`../surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)（附录 A 挂账销项）、[`../core/01_types.md`](../core/01_types.md) §2/§8、[`../core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §3.3/§4.6、[`../next/01_traits_and_generics.md`](../next/01_traits_and_generics.md)

---

## 1. 背景与动机

[`surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md) 现行版本仅定义了最小序列容器 `Vec<T>`、`SlotBuf<T>` 和 `String`，并在其附录 A 中明确将 **`HashMap<K, V>`**、**`std.mem`（`swap` / `replace`）** 与 **OOM 可恢复分配 API** 列为后续补充项。在实际编译器自举、基准测试与系统编程中，以下四项能力不可或缺且直接涉及 L0 所有权与类型规则：

1. **比较与哈希契约（`Eq` / `Ord` / `Hash`）的自动合成边界**：
   * 用户定义值结构体或枚举作为 `HashMap` 的键（`K`）或用于 `==` 判等时，若像 Rust 一样处处要求手写 `#[derive(PartialEq, Eq, Hash)]`，会显著增加样板 Token 开销与 LLM 遗漏派生宏的幻觉率（违反 AI-native 低心智负担原则）；
   * 需要明确哪些类型由编译器自动合成结构化 `Eq` / `Hash`，哪些类型（如含 `f32`/`f64` 或独占句柄）禁止自动合成。
2. **`HashMap<K, V>` 在 `V` 为 `UniqueMove` 时的所有权三分流**：
   * [`core/01_types.md`](../core/01_types.md) §2 规定了 `Vec<T>` 下标访问的元素所有权三分流（`TrivialCopy` 拷贝、`SharedValue` retain、`UniqueMove` 产生借用绑定）；
   * `HashMap<K, V>` 的查询（`get` / `[]`）、原地更新与移除（`remove`）必须与该三分流严格同构，防止通过 `map.get(k)` 复制出两个 `heap Node`。
3. **`std.mem.swap` 与 `std.mem.replace` 的所有权转移刚需**：
   * [`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) `E0214` 禁止从 `mut` 借用的结构体字段或数组元素中单向 `own` 移出 `UniqueMove` 值（因为会留下未初始化空洞，破坏 $\Omega_1$ 类型完整性公理）；
   * 在实现树旋转、链表翻转、状态机转换与容器内部扩容时，**必须提供原子的“移出旧值同时填入新值”原语 `mem.replace(mut dest, own src) -> T` 与 `mem.swap(mut a, mut b)`**，在 100% 守住 $\Omega_1$ 公理的前提下赋予 `mut` 借用完整的原地重组表达力！
4. **定宽字节序转换与 OOM 可恢复分配通道**：
   * 网络协议与二进制文件解析需要零开销的 `to_le_bytes` / `from_be_bytes`；高可靠服务需要对超大缓冲区分配失败返回 `AllocError` 而非直接终止进程。

---

## 2. 内建比较与哈希契约（`Eq` / `Ord` / `Hash`）自动合成规则（L0/L1）

### 2.1 内建契约签名（`std.core.cmp` & `std.core.hash`）

```jenny
pub enum Ordering { Less, Equal, Greater }

pub trait Eq {
    fn eq(self, other: Self) -> bool
}

pub trait Ord: Eq {
    fn cmp(self, other: Self) -> Ordering
}

pub trait Hash {
    fn hash(self) -> u64
}
```

### 2.2 编译器结构化自动合成（Zero-Boilerplate Structural Synthesis）

为降低 AI 与开发者的心智负担，Jenny 对复合值类型采取**按成员封闭自动合成、允许显式 `impl` 覆写**的策略：

1. **`Eq` 与 `Hash` 自动合成条件**：
   * 标量：`i8`..`i64`、`u8`..`u64`、`isize`、`usize`、`bool`、`char`、`literal`、`str`、`String`、`handle T` 均内建满足 `Eq + Hash`；
   * 复合类型：若一个 `struct`、`enum`、元组 `(T1, T2, ...)` 或定长数组 `[N]T` 的**所有字段/变体载荷类型均满足 `Eq`（或 `Eq + Hash`）**，且该类型未定义自定义 `drop` 钩子，则编译器**自动为其合成按字段字典序短路判等的 `==`/`!=`（`Eq`）以及组合哈希（`Hash`）**，无需写任何 `@derive` 属性！
   * **显式覆写一致性铁律**：若用户为某类型显式编写了 `impl Eq for MyType`，但未编写 `impl Hash for MyType`，则编译器**停止自动合成 `Hash`**（防止用户自定义了忽略某字段的 `==`，却沿用全字段自动哈希，从而违反 $a == b \implies \text{hash}(a) == \text{hash}(b)$ 的哈希表不变量！）。
2. **浮点数 `f32` / `f64` 的特殊规则**：
   * `f32` / `f64` 支持运算符 `==`、`!=`、`<`、`<=`、`>`、`>=`（遵循 IEEE 754 语义：`NaN != NaN`，`-0.0 == +0.0`）；
   * 但 `f32` / `f64` **不满足 `Eq`、`Ord` 与 `Hash` 契约**（禁止直接作为 `HashMap` 的键 `K`，编译期报 `E0512` 约束不满足）；
   * 当确需对浮点数做全序排序或哈希时，使用标量方法 `x.total_cmp(y) -> Ordering`（IEEE 754 `totalOrder`）或 `x.to_bits() -> u32/u64`（注意将 `-0.0` 与 `+0.0` 归一化）。

---

## 3. 标准库核心容器表面：`HashMap<K, V>`、`HashSet<K>` 与 `VecDeque<T>`

### 3.1 `HashMap<K, V>`（要求 `K: Eq + Hash`）

`HashMap<K, V>` 采用开放寻址 SwissTable 风格紧凑布局（24B 头：`{ ctrl_and_slots: raw(mut) u8, len: i64, cap: i64 }`，32 位下为 12B），属于 `UniqueMove` 值类型。

```jenny
// 构造与容量管理
HashMap.new<K, V>() -> HashMap<K, V>
HashMap.with_capacity<K, V>(cap: i64) -> HashMap<K, V>
map.len() -> i64
map.is_empty() -> bool
map.cap() -> i64
map.clear(mut self)

// 插入与移除（所有权显式进出）
map.insert(mut self, own key: K, own val: V) -> V?    // 若键已存在，替换并返回旧值（own 移出）
map.remove(mut self, key: K) -> V?                    // 移除键并将关联值按所有权移出返回
map.contains_key(self, key: K) -> bool
```

#### 查询与元素所有权三分流（与 [`core/01_types.md`](../core/01_types.md) §2 严格同构，L0）

| 操作形态 | 当 `V` 为 `TrivialCopy` | 当 `V` 为 `SharedValue`（如 `String`） | 当 `V` 为 `UniqueMove`（如 `heap Node`、`Vec<T>`） |
| :--- | :--- | :--- | :--- |
| **`map.get(k)`** | 返回 `V?`（按值拷贝） | 返回 `V?`（命中时自动 `retain`） | 返回 **`V?` 借用绑定**（[`core/02`](../core/02_ownership_and_borrowing.md) §4.6：宿主为 `map`，绑定存活期间冻结 `map` 结构不可 `insert`/`remove`） |
| **`map[k]`** | 返回 `V`（未命中触发可恢复级故障 `KEY_NOT_FOUND`） | 返回 `V`（自动 `retain`；未命中触发 `KEY_NOT_FOUND`） | 产生位置/借用绑定（可作只读接收者 `map[k].read()` 或在 `mut map` 上作原地修改接收者 `map[k].mutate()`，不可按值 `own` 移出） |
| **`map.remove(k)`** | 返回 `V?`（移除并拷贝） | 返回 `V?`（移除并移交引用计数） | 返回 **`V?` 独立拥有值**（槽位已从表中摘除，合法拿走 `UniqueMove` 所有权） |

* **遍历期间结构冻结公理**：
  * `for (k, v) in map { ... }` 产生关于 `map` 的借用绑定（当 `V` 为 `UniqueMove` 时，`v` 为只读借用绑定）；
  * 在循环体内严禁对 `map` 执行 `insert`、`remove`、`clear` 或 `own map`（静态报 `E0202_MUTATE_WHILE_BORROWED`）。

### 3.2 `HashSet<T>`（要求 `T: Eq + Hash`）与 `VecDeque<T>`

* **`HashSet<T>`**：基于 `HashMap<T, void>` 封装，提供 `new()`、`with_capacity(cap)`、`insert(mut self, own val: T) -> bool`、`remove(mut self, val: T) -> bool`、`contains(self, val: T) -> bool`、`len(self) -> i64`、`clear(mut self)` 及 `for x in set`。
* **`VecDeque<T>`**：环形双端队列（24B 头：`{ buf: RawBuf<T>, head: i64, len: i64 }`，容量蕴含于 `buf` 或 32B 头），提供 $O(1)$ 首尾进出：`push_back(mut self, own v: T)`、`push_front(mut self, own v: T)`、`pop_back(mut self) -> T?`、`pop_front(mut self) -> T?`、下标访问 `deque[i]`（遵循同样的元素所有权三分流）。

---

## 4. `std.mem` 显式内存操作与定宽字节序转换（L0/L1）

### 4.1 原位交换与替换：`mem.swap` 与 `mem.replace`（L0 安全公理支撑）

```jenny
module std.mem

// 原位交换两个可变位置的值（适用于任意 T，包括 UniqueMove）
pub fn swap<T>(mut a: T, mut b: T)

// 将 src 移入 dest 位置，并将 dest 原先持有的值作为独立所有权返回（零析构、零克隆）
pub fn replace<T>(mut dest: T, own src: T) -> T

// 将可空槽位 dest: T? 置为 null，并将原值作为 T? 移出返回（等价于 dest.take()）
pub fn take<T>(mut dest: T?) -> T?

// 注：查询类型的编译期字节大小、对齐度与 64 位类型指纹统一使用语言内建算符（无需 import std.mem，见 P-14 / P-15）：
//   sizeof<T>() -> usize
//   alignof<T>() -> usize
//   typeid<T>() -> u64
```

* **为什么 `mem.replace` 是 L0 安全且完备的**：
  * 在 `val old_node = mem.replace(mut self.head, own new_node)` 调用点，编译器验证：`dest` 是合法的可写位置（`mut`），`src` 是被消费的完整 `T` 值（`own`）；
  * 执行后 `dest` 立即持有 `src` 的有效位模式，旧值位模式原封不动转移给返回值，**全程没有任何时刻出现未初始化空洞，也无需调用旧值的 `drop` 钩子**；
  * **同根别名检查**：若 `mem.swap(mut a, mut b)` 的两个实参源自同一根变量的重叠路径（如 `mem.swap(mut arr[i], mut arr[j])`），遵循 [`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) 的同根可变借用预订规则（对于切片元素交换，优先使用内置方法 **`slice.swap(i: i64, j: i64)`**，当 `i == j` 时安全无操作）。

### 4.2 定宽标量字节序转换（Endianness Primitives）

所有定宽整数类型（`u16`, `i16`, `u32`, `i32`, `u64`, `i64`）与浮点数（`f32`, `f64`）内建以下无故障纯函数方法（以 `u32` 为例）：

```jenny
x.to_le_bytes() -> [4]u8          // 转为小端字节数组
x.to_be_bytes() -> [4]u8          // 转为大端（网络序）字节数组
u32.from_le_bytes(b: [4]u8) -> u32
u32.from_be_bytes(b: [4]u8) -> u32
x.swap_bytes() -> u32             // 字节序翻转（bswap 指令）
```

---

## 5. OOM 可恢复分配通道（Fallible Allocation API）

针对 [`surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md) 附录 A 挂账的 OOM 可恢复需求，保持默认 `push` / `with_capacity` 签名简洁（OOM 时触发致命故障 `OUT_OF_MEMORY`），同时为高可靠/底层场景提供显式带 `! AllocError` 错误通道的 `try_*` 镜像方法：

```jenny
pub error AllocError {
    OutOfMemory { requested_bytes: i64 } = "内存分配失败：可用内存不足",
    CapacityOverflow { requested_cap: i64 } = "容器容量请求超出上限",
}

// Vec<T> 可恢复分配扩展
Vec.try_with_capacity<T>(cap: i64) -> Vec<T> ! AllocError
v.try_reserve(mut self, additional: i64) -> void ! AllocError
v.try_push(mut self, own item: T) -> void ! AllocError

// HashMap<K, V> 可恢复分配扩展
HashMap.try_with_capacity<K, V>(cap: i64) -> HashMap<K, V> ! AllocError
map.try_reserve(mut self, additional: i64) -> void ! AllocError
```

* **所有权回滚不变量（L0）**：在 `v.try_push(own item)` 中，容量检查与重分配在移动 `item` 之前完成；若扩容失败抛出 `AllocError.OutOfMemory`，`item` 按作用域析构规则正常释放，绝不泄漏。
