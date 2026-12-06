# P-40：内建 `Hash` 特征统一 32 位契约（`Hash.hash(self) -> u32`）与全平台无双字乘法合成提案

- **编号**：P-40
- **状态**：📋 **待独立评审（`v1`，2026-12-06 立项，承接台账 [`D143`](../../../ledger/compiler.md#d143)；遵照铁律 3 拍板前不修改现行规范卷、四大真值源或编译器代码）**
- **级别**：A 级语言变更（修改内建 `Hash` 特征与全部内建类型 `.hash(self)` 的返回类型、标量与结构化自动合成哈希混合原语及 `std.hash` 双层职责分工；不涉及新类型构造器或存储域，不适用构造器四微矩阵）
- **优先级**：**P0（`M0.2.3` `C99-0`/`C99-1` 与 `std` Wave 1A `1A-4` `std.hash` / `1A-6` `HashMap` 开工前置）**
- **建议实施阶段**：在 `M0.2.3` `C99-0` 与 `std` `1A-4` 动工前，以**单一切片同批原子切流**落地并关闭 [`D143`](../../../ledger/compiler.md#d143)
- **关联规范与设计文档**：
  - 正式参考：[`R02` §1.2、§3.1–§3.2](../reference/02_type_system.md)、[`R03` §1.2、§2.2](../reference/03_traits_and_generics.md)、[`R17`](../reference/17_builtins_registry.md)
  - 协同提案与计划：[`P-01 v2.2`（32/64 位数据模型）](./target_abi_and_32_64_layout_proposal.md)、[`P-12 v2.1`（`libjenny_rt` `RT-02`）](./runtime_library_architecture_proposal.md)、[`RT-Vol.1` §2.2](../runtime/01_allocator_and_string_rt.md)、[`std` 模块与接口规划 §4.1](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md#41-stdhashhashmodjnijn)

---

## 1. 背景、动机与基线实测

### 1.1 现行 `Hash.hash(self) -> u64` 的三处结构性错位（台账 [`D143`](../../../ledger/compiler.md#d143)）

1. **字符串底层 32 位缓存与表面 `u64` 签名的“假 64 位”错位**：
   - [`R02` §3.1–§3.2](../reference/02_type_system.md) 为将 `String` 与静态池 `literal` 的 `ptr - 8` 前置头严格控制在 `8B { rc: u32, hash_cache: u32 }`，底层只计算并缓存非零 32 位 FNV-1a 指纹 `h32: u32`（算得 `0` 归约为 `1u`），公开 `.hash(self) -> u64` 仅对 `h32` 做无符号零扩展 `h32.as<u64>()`；
   - 结果是最常用作哈希表键的字符串族，其 `u64` 返回值的**高 32 位恒为全 `0`**——下游 `HashMap` 若按常规 64 位哈希表惯例直接取高 7/8 位（如 `h >> 57`）作控制字节指纹，所有字符串键将 100% 退化碰撞为 `0`，反而迫使容器内部对每次 `k.hash()` 额外补做一轮二次混淆。
2. **原生 32 位目标（`armv7` / `riscv32` / `i686`）上的双字乘法与寄存器对负担**：
   - 按现行 [`R03` §1.2](../reference/03_traits_and_generics.md) 与 `compiler/runtime/jrt.ts:11014`，整数、`struct`、`enum`、`[]T`、元组自动合成的 `Hash` 采用 64 位 FNV-1a 乘法（`* 0x100000001b3ULL`）并返回 `uint64_t`；
   - 在真 32 位硬件目标上，每次字段/元素折叠均需拆成多条 32 位乘加指令，且每个 `.hash()` 调用均占用双寄存器对返回。
3. **容器桶缓存空间与窄化摩擦**：
   - 通用 `Hash` 特征的核心职责是服务内存哈希表桶寻址与快速不等过滤（正确性始终由 `Eq` 兜底；需要 64/128 位抗碰撞摘要或带密钥防 HashDoS 的场景本应由 `std.hash` 专用哈希器承担）；在缓存哈希值的开放寻址表项中，`u32` 较 `u64` 每槽可省 `4B`（属 L2 **目标值（待实测）**）；
   - 同时，由于 Jenny 支持同符号无损自动拓宽（`u8 → u16 → u32 → u64`，[`R02` §1.2](../reference/02_type_system.md)），现行返回 `u64` 使 `u32` 接收方静态报错，而改为返回 `u32` 后，既可直接作 `u32` 使用，又可零诊断无损拓宽进 `u64` 位置。

### 1.2 当前 `develop` 基线（`019fed60`）实测记录

在当前分支上对 4 组探针运行 `node compiler/src/jenny.ts check / run` 实测如下：

- **探针 B1（字符串高 32 位恒零与 `T?` `null` 哈希）**：对 `literal` / `String` / `str` `"jenny"` 实测 `assert((s.hash() >> 32) == 0.as<u64>())` 与 `(null : i32?).hash() == 0xffffffff.as<u64>()`，`run` `1/1 pass`——证实字符串 `.hash()` 高 32 位确为恒零空载位；
- **探针 B2（`u32` 接收位摩擦）**：`fn main() -> u32 { val s: str = "jenny"; return s.hash() }`，`check` 报 1 条 **`E0345_TYPE_MISMATCH`**（`返回值：u64 不能进入 u32 位置`）；
- **探针 B3（用户显式 `impl Hash` 写 `-> u32`）**：`impl Hash for MyKey { pub fn hash(self) -> u32 { ... } }`，`check` 报 1 条 **`E0511_IMPL_TRAIT_METHOD_MISSING`**（`` `impl Hash for MyKey` 未满足 trait 方法 `hash`（缺失或签名不符） ``）；
- **探针 B4（内建 `SlotPut` 在 `jrt` 的合成哈希细节核查）**：代码核查发现 `compiler/runtime/jrt.ts:1096` `enumVariants` 仅预注册了 `Ordering` 与 `FaultCode`，漏登了 `P-31` 新增的 `SlotPut`（`Placed` / `Full`），导致 `jrt` 对 `SlotPut.hash()` 走字符串回退 `fnv1a32("Placed")` 而非 `R03 §1.2` 规定的变体序号 `tag = 0 | 1`，若不修正将在 `C99-3` 双后端对拍时产生差异。

---

## 2. A/B/C 三角取舍

1. **A（编码心智负担）**：**净降低**。消除“字符串头存 `u32`、`.hash()` 却返高 32 位全零 `u64`”的割裂；采用固定位宽 `u32`（明确不采用随平台变化的 `usize`），保证同一代码在 32 位与 64 位目标上具有完全一致的类型与确定性哈希值；且因 `u32 ⪯ u64` 自动无损拓宽，将 `.hash()` 传入 `u64` 形参或绑定 `val h: u64 = x.hash()` 的既有代码无需手写 `.as<u64>()`。
2. **B（L0 形式化安全与数学契约）**：**100% 守恒**。`Hash` 满足性封闭判定、自定义 `Eq`/`Hash` 成组覆写一致性（`IT-8`、`E0511`、`E0515`）、同余公理 `(x == y) ⇒ (x.hash() == y.hash())`、`literal`/`str`/`String` 三态哈希恒等、以及 `T?` 的 `null` 哈希 `0xFFFFFFFFu` 与非空直透规则（`D142`）全部原样保持。
3. **C（实现期零成本，指标为目标值待实测）**：在 32 位与 64 位全平台统一单寄存器返回；`literal` 与已缓存 `String` 的 `.hash()` 直接 32 位加载返回、零位扩展；`<= 32` 位标量及其复合结构在 32 位 CPU（`wasm32`/`armv7`/`riscv32`/`i686`）上全程 **0 条 64 位整数指令**；开放寻址哈希表缓存哈希每槽省 `4B`（吞吐与内存收益均为**目标值（待实测）**）。

---

## 3. 语义规则与全类型 32 位散列设计

### 3.1 内建 `Hash` 契约与方法签名统一为 `u32`

1. **核心特征签名（[`library/builtin/marker.jni`](../../../../library/builtin/marker.jni) / [`R03` §1.2](../reference/03_traits_and_generics.md)）**：
   ```jenny_decl fragment
   @builtin(builtin_trait, auto_derive = "true")
   pub trait Hash {
     fn hash(self) -> u32
   }
   ```
2. **全部内建固有 `.hash(self)` 与 `impl Hash` 同步切为 `-> u32`**：
   - 涵盖 `String`、`str`、`literal`、`gc T`（固有方法与 `impl Hash`），以及 `i8`..`i64`、`u8`..`u64`、`isize`、`usize`、`bool`、`char`、`Ordering`、`FaultCode`、`[]T`、`[N]T`、`T?`、`Range<T>`、`RangeInclusive<T>`、`SlotPut<T>`（共 5 个内建 `.jni` 文件 29 处声明）；
   - **明确保持 `u64` 不变的类型反射原语**：编译期 `typeid<T>() -> u64` 与擦除载体 `dyn_type_id(self) -> u64` 承载高 32 位包模块哈希 + 低 32 位类型键哈希的全局唯一复合身份（[`R03` §2.2](../reference/03_traits_and_generics.md)，服务 `dyn` $O(1)$ 向下转型），不属于容器哈希契约，**维持 `u64` 不变**。

### 3.2 确定性纯 32 位雪崩混合原语与全类型散列规范（`jrt` ↔ C99 逐位同构）

为消除裸 32 位 FNV-1a 单步字乘法高位差异不向低位扩散的缺陷，同时保证 32 位目标上零 `uint64_t` 运算、`jrt` 与 C99 逐位同构（参见 `P40-Q2`），定义以下纯 `uint32_t` 基础原语：

```c
#define JN_HASH32_BASIS ((uint32_t)0x811c9dc5u)
#define JN_HASH32_NULL  ((uint32_t)0xFFFFFFFFu)

// MurmurHash3 32 位终混器：5 条单周期 32 位指令实现全 32 位均匀雪崩，零 64 位乘法
static inline uint32_t __jn_fmix32(uint32_t h) {
    h ^= h >> 16;
    h *= 0x85ebca6bu;
    h ^= h >> 13;
    h *= 0xc2b2ae35u;
    h ^= h >> 16;
    return h;
}

// 组合折叠步：将下一个 32 位字混入当前种子并全位雪崩
static inline uint32_t __jn_hash_mix32(uint32_t seed, uint32_t word) {
    return __jn_fmix32(seed ^ (word + 0x9e3779b9u + (seed << 6) + (seed >> 2)));
}
```

各类型类别的 `Hash.hash(self) -> u32` 规则如下：

1. **字符串三态族 `literal`、`str`、`String`（[`R02` §3.1–§3.2](../reference/02_type_system.md)）**：
   - 底层算法**完全不变**：对 UTF-8 字节序列按 32 位 FNV-1a（基值 `0x811c9dc5u`、质数 `0x01000193u`）计算，若算得 `0u` 归一化为 `1u` 得 `h32: u32`；
   - `0b00` 态直接读 `[ptr - 4]` 预置 `h32`，`0b01` 态按缓存读写 `[ptr - 4]` `hash_cache: u32`，`str` 直接扫描字节算出 `h32`，**三者直接返回 `h32: u32`**（移除原 `h32.as<u64>()` 零扩展），跨三态哈希值 100% 相等。
2. **整数标量（10 类）、`bool`、`char`（跨 32/64 位 `isize`/`usize` 同值恒等，且 32 位目标零 `uint64_t` 指令）**：
   - **无符号 `<= 32` 位（`u8`、`u16`、`u32`、32 位 `usize`）、`bool`（`0u`/`1u`）、`char`（Unicode 码点 `u32`）**：返回 `__jn_fmix32(((uint32_t)v) ^ JN_HASH32_BASIS)`；
   - **有符号 `<= 32` 位（`i8`、`i16`、`i32`、32 位 `isize`）**：设 `int32_t s = (int32_t)v; uint32_t h = __jn_fmix32(((uint32_t)s) ^ JN_HASH32_BASIS);`，当 `s >= 0` 时返回 `h`，当 `s < 0` 时返回 `__jn_fmix32(h ^ 0x9e3779b8u)`（其中常量 `0x9e3779b8u == (uint32_t)(0xFFFFFFFFu + 0x9e3779b9u)`，全程纯 32 位运算）；
   - **64 位整数（`i64`、`u64` 及 64 位 `isize`/`usize`）**：设 `uint64_t bits = (uint64_t)v; uint32_t lo = (uint32_t)bits, hi = (uint32_t)(bits >> 32); uint32_t h = __jn_fmix32(lo ^ JN_HASH32_BASIS);`，当 `hi == 0u` 时返回 `h`，否则返回 `__jn_fmix32(h ^ (hi + 0x9e3779b9u))`；
   - **关键代数性质**：① `i64`/`u64` 的高 32 位完整参与雪崩（如 `(1_i64 << 40)` 与 `(2_i64 << 40)` 哈希不同）；② 任意落在 32 位范围内的整数值（无论正负）在 `i8`/`i16`/`i32`/`i64`/`isize`（32 位与 64 位）及 `jrt` `BigInt.asUintN(64, v)` 下均产出**逐位完全相同的 `u32` 哈希值**！
3. **可空类型 `T?`（[`R03` §1.2](../reference/03_traits_and_generics.md)，`D142` 守恒）**：
   - `null` 的哈希恒为 **`0xFFFFFFFFu`（`u32::MAX`）**；
   - 非空值 `some(x)` 直接返回内层 `x.hash() -> u32`、不混标签，严格守恒混写判等 `x: T? == y: T` 下的同余公理 `(x == y) ⇒ (x.hash() == y.hash())`。
4. **序列与复合类型自动合成（`[]T`、`[N]T`、元组、无钩子 `struct` / `enum`、`Range`、`RangeInclusive`、`Ordering`、`FaultCode`、`SlotPut`）**：
   - `[]T`、`[N]T`、匿名元组 `(T0, T1, ...)`：先按长度初始化 `uint32_t h = __jn_hash_mix32(JN_HASH32_BASIS, (uint32_t)len)`（若 64 位下 `len > UINT32_MAX` 则再混入高 32 位），再按元素序折叠 `h = __jn_hash_mix32(h, elem_i.hash())`；
   - 名义 `struct`（及 `Range`/`RangeInclusive`）：初始化 `uint32_t h = JN_HASH32_BASIS`，严格按**字段声明顺序**依次折叠 `h = __jn_hash_mix32(h, self.f_i.hash())`（空 `struct` 返回 `JN_HASH32_BASIS`）；
   - 名义与内建 `enum`（含 `Ordering`、`FaultCode`、`SlotPut`）：先将活跃变体的声明序号 `tag: u32`（`0, 1, ...`）混入 `uint32_t h = __jn_hash_mix32(JN_HASH32_BASIS, tag)`，再按声明序折叠变体载荷 `h = __jn_hash_mix32(h, payload_j.hash())`。
5. **托管强引用族（`gc T`、`gc dyn Trait`、`gc fn(...)`）**：
   - 按终身恒定对象身份计算 `u32` 散列（C99 将对象指针 `(uint64_t)(uintptr_t)ptr` 按第 2 条折叠为 `u32`；`jrt` 将 `(domain.id, obj.id)` 经 `__jn_hash_mix32` 折叠为 `u32`），在同一执行域内与指针身份 `==` 严格满足同余公理。

### 3.3 与标准库 `std.hash`（Wave 1A `1A-4`）的双层职责切分（参见 `P40-Q3`）

更新 [`2026-12-01_std_modules_and_interfaces_plan.md`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) §4.1，使通用容器哈希与 64 位摘要/防碰撞哈希各司其职：

- **第一层：面向 `Hash` 特征与容器键的 32 位流式协议**：
  - `pub trait Hasher`：`write(mut self, bytes: []u8)`、`write_u8`、`write_u32`、`write_u64`、`write_i64`、`write_isize`、**`finish(self) -> u32`**（使手写 `impl Hash` 可直接 `return h.finish()`）；
  - 提供 `pub struct Fnv1a32`（`impl Hasher`）及零分配纯函数 `fnv1a_32(bytes: []u8) -> u32`、`fmix32(h: u32) -> u32`、`mix32(seed: u32, word: u32) -> u32`。
- **第二层：面向数据校验指纹与带密钥防 HashDoS 的 64 位专用哈希器**：
  - 保留 `pub struct Fnv1a64`（固有方法 `finish_u64(self) -> u64` + 纯函数 `fnv1a_64(bytes: []u8) -> u64`）与带 128 位随机种子的 `pub struct SipHasher13`（固有方法 `finish_u64(self) -> u64` + 纯函数 `siphash13(bytes: []u8, k0: u64, k1: u64) -> u64`；二者亦可实现 `Hasher.finish(self) -> u32` 将 64 位态折叠为 `(lo ^ hi)` 供抗攻击哈希表桶寻址复用）。

---

## 4. 正反例对照表（含基线实测结果）

| # | 场景 | 代码要点 | 现状实测（`019fed60`，`check` / `jrt`） | `P-40` 落地后（`check` / `jrt`） |
| :-: | :--- | :--- | :--- | :--- |
| **P1** | 直接以 `u32` 接收字符串/标量/复合类型 `.hash()` | `fn h(s: str) -> u32 { return s.hash() }` | `check` 报 **`E0345`**（`u64 不能进入 u32 位置`） | `check` **0 诊断**；`jrt` 返回非零 32 位 FNV-1a `u32` |
| **P2** | 既有代码以 `u64` 接收 `.hash()`（无损自动拓宽兼容） | `fn need<K: Hash>(k: K) -> u64 { return k.hash() }` | `check` **0 诊断**，`jrt` `pass` | `check` **仍 0 诊断**（`u32 ⪯ u64` 自动无损拓宽），`jrt` `pass` |
| **P3** | 用户自定义类型显式实现 32 位 `Hash` | `impl Hash for MyKey { pub fn hash(self) -> u32 { return self.id.hash() } }` | `check` 报 **`E0511`**（未满足 trait 方法 `hash`） | `check` **0 诊断**；泛型 `<K: Hash>` 与合成外层 `struct` 正常调用该 `u32` 方法 |
| **N1** | 用户自定义 `impl Hash` 仍写成旧返回类型 `-> u64` | `impl Hash for MyKey { pub fn hash(self) -> u64 { ... } }` | `check` 0 诊断，`jrt` `pass` | `check` 静态报 **`E0511_IMPL_TRAIT_METHOD_MISSING`**（签名不符） |
| **P4** | 三态字符串恒等、`T?` `null` 哈希、`i64` 高 32 位敏感度与 `SlotPut` 枚举 | `lit.hash() == str_v.hash()`；`(null : i32?).hash() == 0xffffffff`；`(1_i64 << 40).hash() != (2_i64 << 40).hash()` | `null` 需写 `0xffffffff.as<u64>()`；`SlotPut` 在 `jrt` 走名字回退 | 全部为原生 `u32` 比较，`SlotPut` 按变体 `tag` 散列，`jrt` 与 C99 **100% 逐位一致** |

---

## 5. 全仓落地触点清单（同批原子切换，零遗漏）

拍板后在单一切片内按“真值源 → `builtin-sync` → 规范与专卷 → 编译器与 `jrt` → 语料与知识包”顺序一次性切换：

1. **内建蓝图真值源与生成物（`library/builtin/` + `builtin-sync`）**：
   - [`library/builtin/marker.jni`](../../../../library/builtin/marker.jni)（3 处：L98 `Ordering`、L127 `FaultCode`、L142 `pub trait Hash`）；
   - [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni)（17 处：`i8`..`i64`、`u8`..`u64`、`bool`、`char`、`Slice<T>`、`Array<T, N>`、`Nullable<T>`、`Range<T>`、`RangeInclusive<T>` 的 `impl Hash`）；
   - [`library/builtin/string.jni`](../../../../library/builtin/string.jni)（6 处：`String`、`str`、`literal` 的固有 `hash` 与 `impl Hash`）；
   - [`library/builtin/slots.jni`](../../../../library/builtin/slots.jni)（1 处：L38 `SlotPut<T>` 的 `impl Hash`）；
   - [`library/builtin/domains.jni`](../../../../library/builtin/domains.jni)（2 处：L112、L116 `GcRef<T>` 的固有 `hash` 与 `impl Hash`）；
   - 运行 `cd compiler && node src/jenny.ts builtin-sync` 刷新 `compiler/src/sema/builtins.gen.ts`、`builtins_ast.gen.ts` 及 [`R17`（`17_builtins_registry.md`）](../reference/17_builtins_registry.md) 起止标记汇总表。
2. **现行规范卷、运行期提案与专卷**：
   - [`R02`（`02_type_system.md`）](../reference/02_type_system.md) §3.1（L208）、§3.2（L227）：`lit.hash() -> u32` / `.hash(self) -> u32`，删去 `h32.as<u64>()` 零扩展表述，改为直接返回非零 `h32: u32`；
   - [`R03`（`03_traits_and_generics.md`）](../reference/03_traits_and_generics.md) §1.2（L79、L81、L83、L89、L93–L94）：`Hash` 签名改为 `pub fn hash(self) -> u32`，更新标量与 `struct`/`enum`/`[]T` 32 位雪崩混合规则及 `T?` `null` 哈希 `0xffffffff`（`u32::MAX`）说明；
   - [`P-12`（`runtime_library_architecture_proposal.md`）](./runtime_library_architecture_proposal.md) §1.2 #5、§3.1 `RT-02`、§6 及 [`RT-Vol.1`（`01_allocator_and_string_rt.md`）](../runtime/01_allocator_and_string_rt.md) §2.2（L92）、[`runtime/README.md`](../runtime/README.md)（L15）：`__jn_str_hash(s) -> uint32_t`，删去零扩展至 `uint64_t` 说明；
   - [`2026-12-01_std_modules_and_interfaces_plan.md`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) §4.1：按 `P40-Q3` 同步 `std.hash` 接口。
3. **编译器前端与 `jrt` 参考运行时（共 4 个 `.ts` 文件）**：
   - [`compiler/src/verify/decl_check/call_sig.ts`](../../../../compiler/src/verify/decl_check/call_sig.ts)（L527）：合成 `Hash.hash` 返回类型 `U64` → `U32`；
   - [`compiler/src/verify/borrow_cfg/types.ts`](../../../../compiler/src/verify/borrow_cfg/types.ts)（L892）：`methodName === "hash"` 返回 `name("u32")`；
   - [`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts)：L1096 `enumVariants` 补登 `["SlotPut", ["Placed", "Full"]]`；L8066–8132 `valHash` 切换为 §3.2 的 `fmix32` / `mixHash32` 与 `BigInt.asUintN(32, ...)`；L8906、L9670 整数标签 `"u64"` → `"u32"`；L11013–11019 更新 32 位混合辅助函数；
   - [`compiler/runtime/gc_rt.ts`](../../../../compiler/runtime/gc_rt.ts)（L72、L1290–1294）：`gcRefHash` 改为 32 位身份混合。
4. **测试、语料、台账与 AI 编码知识包**：
   - [`compiler/tests/mem_and_traits/run_tests.ts`](../../../../compiler/tests/mem_and_traits/run_tests.ts)（L229–348）：将显式 `impl Hash` 的 `-> u64` 迁为 `-> u32`，新增 `u32` 直返、`u32 ⪯ u64` 拓宽、`i64` 高 32 位雪崩、`SlotPut` 枚举哈希及旧 `impl Hash -> u64` 触发 `E0511` 的正反例断言（注：`spec_corpus/E0515/` 中 `fn needHash<K: Hash>(a: K) -> u64 { return a.hash() }` 因无损拓宽天然兼容，无需改动）；
   - [`.agents/skills/jenny-coding/references/builtins_and_stdlib.md`](../../../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)（L34、L42、L91）：同步 `.hash() -> u32`；
   - [`docs/ledger/compiler.md`](../../../ledger/compiler.md) `#d143`：状态更新为已修待独立验收（验收后关闭）。
5. **形式化验证线（`formal/` / `E42`）**：已核查 `formal/**/*.lean` 与 `formal/**/*.tla` 均不涉及 `Hash.hash` 返回类型，`E42` 零差异、无需登记 `formal_lags`。

---

## 6. 实施拆分与排期卡位

- **不拆分多步，单一切片原子交付（拟定任务 ID：`T-20261206-p40-u32-hash`）**：本提案编译器改动集中于 4 个文件约 40 行代码，单一切片即可完成真值源、规范、检查器、`jrt`、单测与知识包的同批切换。
- **排期位置**：
  - 与正在推进的 `Slice C-3`～`C-4`（局部双向约束求解器重构）零代码重叠（`solver.ts` 不硬编码 `Hash` 返回类型），待本提案独立评审并由用户拍板后，紧接在 **`M0.2.3` `C99-0`/`C99-1`** 与 **`std` Wave 1A `1A-4`（`std.hash`）** 开工前合入（亦可与 `C99-0` 前红牌清零单顺序串联执行）。

---

## 7. 回测反查（[`regression_catalog.md`](../tests/regression_catalog.md)）

- **触及公理与契约**：`R02 §1.2`（同符号无损拓宽 `u32 ⪯ u64`）、`R02 §3.1–§3.2`（字符串 `ptr - 8` 非零 `h32` 恒等）、`R03 §1.2`（`Eq`/`Hash` 成组一致性、同余公理与 `D142` `T?` 空值散列）、`R13 §1`（`gc T` 地址恒定身份散列）；
- **必跑回归套件**：四大真值源门禁（尤其 `E26` `builtin-check`）、`E9`（`tests/sema`）、`E11`（诊断一致性）、`E16`（`spec_corpus --strict`）、`E18`（`tests/mem_and_traits`）、`E20`（`tests/runtime`）、`E23` / `E24`（参考执行差分与 AST 变异模糊）、`E42`（形式化预言机），全量 `regress.ts --full` 47/47 通过。

---

## 8. 集中待裁定项（`P40-Q1`～`Q3`）

| 编号 | 议题 | 选项对比 | 推荐方案 |
| :---: | :--- | :--- | :--- |
| **`P40-Q1`** | 内建 `Hash.hash(self)` 与字符串/托管引用固有 `.hash(self)` 的返回类型 | **A. 固定位宽 `u32`**（跨 32/64 位确定性同构、与字符串头 `ptr - 4` 缓存 100% 等宽、且经 `u32 ⪯ u64` 无损兼容 `u64` 去向）；**B. 平台字长相关 `usize`** | **推荐 A**：彻底消除字符串高 32 位全零错位与跨字长非确定性，32/64 位均为单寄存器返回 |
| **`P40-Q2`** | 非字符串标量与复合类型合成 `Hash` 的 32 位混合原语 | **A. 采用 §3.2 的 Murmur3 `__jn_fmix32` / `__jn_hash_mix32`（5 条单周期 32 位指令实现高低位全雪崩，且有符号/无符号整数在 32 位与 64 位 `isize`/`usize` 下同值恒等，32 位目标零 `uint64_t` 指令）**；**B. 直接将现行 `mixHash` 的常量截为裸 32 位 FNV-1a 单步乘法 `(seed ^ word) * 0x01000193u`** | **推荐 A**：裸 FNV-1a 单步字乘法的高位差异无法向低位传播（低位桶掩码 `h & mask` 易碰撞），`fmix32` 零 64 位指令即可消除该弱点 |
| **`P40-Q3`** | 标准库 `std.hash`（Wave 1A `1A-4`）的协议对齐方式 | **A. 双层切分：`pub trait Hasher` 的 `finish(self) -> u32` 对齐内建 `Hash`，新增 `Fnv1a32` 与 `fnv1a_32`/`fmix32`/`mix32`；同时保留 64 位 `Fnv1a64` 与带密钥 `SipHasher13`（提供 `finish_u64 -> u64` 与独立纯函数 `fnv1a_64`/`siphash13`，并可实现 `Hasher.finish -> u32` 折叠输出）**；**B. `Hasher.finish` 仍保持 `-> u64`，手写 `impl Hash` 时自行截断 `.as<u32>()`** | **推荐 A**：让用户自定义 `impl Hash` 使用 `Hasher` 时零截断直返 `u32`，同时不损失 64 位指纹与防 HashDoS 能力 |

---

## 附录 A：独立评审（claude-acceptance，2026-12-07）

> 评审对象：`3eab88a4`（`P-40 v1`）。**结论：方向可行，暂不拍板。Major 1 项、Minor 5 项，修订到 `v1.1` 后复核。** 任务日志 §2 的探针与六项检查属实。

### A.0 核对属实的部分

- **基线探针**：复核线在 `019fed60` 上重跑 B1～B3，结论与 §1.2 一致：`s.hash() >> 32 == 0`、`null` 哈希为 `0xffffffff`、`-> u32` 返回位报 `E0345`、`impl Hash ... -> u32` 报 `E0511`。
- **B4 属实**：`SlotPut<i64>.Placed(3).hash()` 与同形用户枚举 `MyPut.Placed(3)`（变体序号同为 0）的哈希不相等；按 `fnv1a32("Placed")` 回退公式算出的值则完全相等。说明 `jrt` 确实走了按名字回退的分支，不是 `R03 §1.2` 规定的变体序号。
- **整数哈希公式在 32/64 位之间一致**：按 §3.2 第 2 条在 JS 中实现 32 位有符号公式和 64 位公式，取 `0, ±1, 12345, -98765, 2^31-1, -2^31`，两者逐位相同。负数时 `hi = 0xFFFFFFFF`，`hi + 0x9e3779b9 ≡ 0x9e3779b8 (mod 2^32)`，与 32 位分支的常量吻合，代数上也成立。因此哈希值只取决于整数的数学值，与类型宽度和目标平台无关。
- **`u32 ⪯ u64` 拓宽兼容**：`fn w(a: u32) -> u64 { return a }`、`u32 == u64` 比较、`val m: u64 = big_u32 * 31`（操作数先拓宽，不溢出）均 `check` 0 诊断、`run` 通过。另外未标注类型的 `val h = x.hash()` 本来就报 `E0311`，所以没有“推断为 `u32` 后算术提前溢出”的隐患。
- **`std` 能实现 32 位混合原语**：`R02 §1.3` 已有 `wrapping_mul` / `wrapping_add` 等，`std.hash` 用 Jenny 写 `fmix32` / `mix32` 不会触发 `INTEGER_OVERFLOW`。
- `typeid` / `dyn_type_id` 保持 `u64`，划界正确。

### A.1 Major：字符串哈希没有经过雪崩混合，与 `P40-Q2` 的理由自相矛盾，`HashMap` 的桶下标取法也没有定

`P40-Q2` 选 `fmix32` 的理由是：“裸 FNV-1a 单步字乘法的高位差异无法向低位传播，低位桶掩码 `h & mask` 易碰撞”。但 §3.2 第 1 条让最常用的键（字符串）直接返回裸 32 位 FNV-1a 的 `h32`，不经过 `fmix32`。FNV-1a 每一步都是 `(h ^ byte) * odd_prime mod 2^32`，结果的低 `k` 位只取决于各字节的低 `k` 位。复核线实测：`"a"` 与 `"q"`（`0x61` / `0x71`）、`"xa"` 与 `"xq"` 的 `h32 & 0xF` 都相同。凡是只在字节高位上有差别的键，在小表里会固定落进同一个桶。

这还和动机第 1 条冲突：动机说改为 `u32` 之后，容器不必再对 `k.hash()` 做二次混合；而 `std` 规划里的 `HashMap` 是 Robin-Hood 结构（`2026-12-01_std_modules_and_interfaces_plan.md` §4），桶下标通常取低位。

**修法**：二选一，写进 §3 和 `P40-Q2`。
1. **契约要求输出全位雪崩**：字符串 `.hash()` 返回 `fmix32(h32)`。缓存仍存 `h32`，三种形态的结果仍然相等，每次调用多 5 条 32 位指令。`HashMap` 可以直接用 `h & mask`。
2. **契约不保证分布质量**：明文规定容器在取桶下标前统一做一次 `fmix32`，或者取高位。这样标量和复合类型逐层调用 `fmix32` 的开销可以重新评估。

复核线倾向 1：契约统一，容器实现最简单。

### A.2 Minor

1. **声明处数目写错**：内建 `.jni` 里 `hash(self) -> u64` 实际是 27 处（`marker` 3、`scalars` **15**、`string` 6、`slots` 1、`domains` 2），不是 29 处；`scalars.jni` 是 15 处，不是 17 处。
2. **回归套件编号写错**：§7 写“`E18`（`tests/mem_and_traits`）”“`E20`（`tests/runtime`）”。实际 `E18` 是 `tests/runtime/jrt_tests.ts`，`E20` 是 `tests/runtime/exec_tests.ts`；`tests/mem_and_traits/run_tests.ts` 由 `E9`（`tests/sema/run_tests.ts`）带起，没有独立编号。
3. **“`jrt` 与 C99 逐位一致”的范围写得过宽**：§4 P4 和 `P40-Q2` 声称全部类型 100% 逐位一致，但 §3.2 第 5 条中 `gc T` 的身份哈希在 C99 取对象地址，在 `jrt` 取 `(domain.id, obj.id)`，两者不可能逐位相同。应把 `gc` 身份哈希明确排除在逐位一致的承诺之外，并写明 `C99-3` 黄金事件流不输出哈希值，所以不影响差分。
4. **已拍板的 `P-12 v2.1` 被改动，没有登记修订**：§5 第 2 条要改 `P-12` §3.1 `RT-02`（`__jn_str_hash -> uint64_t`）和 `RT-Vol.1`，二者都已于 2026-12-06 拍板冻结。落地时应在 `P-12` 和 `RT-Vol.1` 卷首登记“随 `P-40` 拍板修订”的版本说明，不要无痕改动。
5. **迁移影响写得不全**：N1 已列出用户 `impl Hash -> u64` 会变成 `E0511`。建议再写一句：没有 `u64` 期望类型的表达式（例如直接参与比较的 `a.hash() * k`）会改为按 `u32` 计算，可能提前触发 `INTEGER_OVERFLOW`。复核线全仓扫描 `.jn` / `.jni`，现有语料没有这种写法，影响面为 0，但提案应写明这一点，也方便知识包提示 AI 编码。

### A.3 修订要求

`v1.1` 须闭合 A.1（给出选定方案并同步 `P40-Q2` 的理由与 §4 正反例），Minor 逐条处理，并附对账表。复核线届时做定点复核，之后交用户对 `P40-Q1`～`Q3` 拍板。
