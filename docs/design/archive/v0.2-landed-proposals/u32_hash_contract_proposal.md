# P-40：内建 `Hash` 特征统一 32 位契约（`Hash.hash(self) -> u32`）与全平台无双字乘法合成提案

- **编号**：P-40
- **状态（2026-12-07 实施完成）**：🔎 **实施单 [`T-20261207-p40-u32-hash`](../../../handoff/T-20261207-p40-u32-hash.md) 自检通过，待独立验收**（已按 §5 与附录 C.1 完成内建蓝图真值源、`builtin-sync` 生成物、正式规范、运行期文档、前端、`jrt`、单测与知识包同批切换） → **已验收（报告 2026-12-07_p40_u32_hash_acceptance.md）**
- **状态**：✅ **已整案拍板（`v1.1`，2026-12-07）**——`claude-acceptance` 定点复核通过（[附录 C](#附录-cv11-定点复核claude-acceptance2026-12-07)），用户确认 `A.1 = 方案 1a` 并拍板 `P40-Q1`～`Q3` 全项 `A`（结论见 [§8.1](#81-拍板结论2026-12-07)）。评审与修订轨迹：[附录 A](#附录-a独立评审claude-acceptance2026-12-07)（独立评审）、[附录 B](#附录-bv11-独立评审修订对账与用户预确认记录2026-12-06)（`v1.1` 对账）。**拍板只冻结文本；规范卷、真值源、编译器与语料由单一落地切片按 §5 同批切换后关闭 `D143`，在此之前不改现行规范。**
- **级别**：A 级语言变更（修改内建 `Hash` 特征与全部内建类型 `.hash(self)` 的返回类型、标量与结构化自动合成哈希混合原语及 `std.hash` 双层职责分工；不涉及新类型构造器或存储域，不适用构造器四微矩阵）
- **优先级**：**P0（`M0.2.3` `C99-0`/`C99-1` 与 `std` Wave 1A `1A-4` `std.hash` / `1A-6` `HashMap` 开工前置）**
- **建议实施阶段**：在 `M0.2.3` `C99-0` 与 `std` `1A-4` 动工前，以**单一切片同批原子切流**落地并关闭 [`D143`](../../../ledger/compiler.md#d143)
- **关联规范与设计文档**：
  - 正式参考：[`R02` §1.2、§3.1–§3.2](../../specs/reference/02_type_system.md)、[`R03` §1.2、§2.2](../../specs/reference/03_traits_and_generics.md)、[`R17`](../../specs/reference/17_builtins_registry.md)
  - 协同提案与计划：[`P-01 v2.2`（32/64 位数据模型）](./target_abi_and_32_64_layout_proposal.md)、[`P-12 v2.1`（`libjenny_rt` `RT-02`）](./runtime_library_architecture_proposal.md)、[`RT-Vol.1` §2.2](../../specs/runtime/01_allocator_and_string_rt.md)、[`std` 模块与接口规划 §4.1](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md#41-stdhashhashmodjnijn)

---

## 1. 背景、动机与基线实测

### 1.1 现行 `Hash.hash(self) -> u64` 的三处结构性错位（台账 [`D143`](../../../ledger/compiler.md#d143)）

1. **字符串底层 32 位缓存与表面 `u64` 签名的“假 64 位”错位及裸 FNV-1a 低位未雪崩缺陷**：
   - [`R02` §3.1–§3.2](../../specs/reference/02_type_system.md) 为将 `String` 与静态池 `literal` 的 `ptr - 8` 前置头严格控制在 `8B { rc: u32, hash_cache: u32 }`，底层只计算并缓存非零 32 位裸 FNV-1a 指纹 `h32: u32`（算得 `0` 归约为 `1u`），公开 `.hash(self) -> u64` 仅对 `h32` 做无符号零扩展 `h32.as<u64>()`；
   - 一方面，字符串 `.hash()` 的 `u64` 返回值**高 32 位恒为全 `0`**（下游若取高位作控制指纹将 100% 退化为 `0`）；另一方面，裸 FNV-1a 每步 `(h ^ byte) * 0x01000193u mod 2^32` 的低 `k` 位仅依赖各字节低 `k` 位（实测 `"a"` `0x61` 与 `"q"` `0x71` 的 `raw & 0xf` 同为 `12`，`"xa"` 与 `"xq"` 同为 `2`），导致 Robin-Hood `HashMap` 直接取低位 `h & mask` 时只在字节高位有差异的键固定同桶碰撞，迫使容器对每次 `k.hash()` 额外做二次混淆。
2. **原生 32 位目标（`armv7` / `riscv32` / `i686`）上的双字乘法与寄存器对负担**：
   - 按现行 [`R03` §1.2](../../specs/reference/03_traits_and_generics.md) 与 `compiler/runtime/jrt.ts:11014`，整数、`struct`、`enum`、`[]T`、元组自动合成的 `Hash` 采用 64 位 FNV-1a 乘法（`* 0x100000001b3ULL`）并返回 `uint64_t`；
   - 在真 32 位硬件目标上，每次字段/元素折叠均需拆成多条 32 位乘加指令，且每个 `.hash()` 调用均占用双寄存器对返回。
3. **容器桶缓存空间与窄化摩擦**：
   - 通用 `Hash` 特征的核心职责是服务内存哈希表桶寻址与快速不等过滤（正确性始终由 `Eq` 兜底；需要 64/128 位抗碰撞摘要或带密钥防 HashDoS 的场景本应由 `std.hash` 专用哈希器承担）；在缓存哈希值的开放寻址表项中，`u32` 较 `u64` 每槽可省 `4B`（属 L2 **目标值（待实测）**）；
   - 同时，由于 Jenny 支持同符号无损自动拓宽（`u8 → u16 → u32 → u64`，[`R02` §1.2](../../specs/reference/02_type_system.md)），现行返回 `u64` 使 `u32` 接收方静态报错，而改为返回 `u32` 后，既可直接作 `u32` 使用，又可零诊断无损拓宽进 `u64` 位置。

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

1. **核心特征签名（[`library/builtin/marker.jni`](../../../../library/builtin/marker.jni) / [`R03` §1.2](../../specs/reference/03_traits_and_generics.md)）**：
   ```jenny_decl fragment
   @builtin(builtin_trait, auto_derive = "true")
   pub trait Hash {
     fn hash(self) -> u32
   }
   ```
2. **全部内建固有 `.hash(self)` 与 `impl Hash` 同步切为 `-> u32`**：
   - 涵盖 `String`、`str`、`literal`、`gc T`（固有方法与 `impl Hash`），以及 `i8`..`i64`、`u8`..`u64`、`isize`、`usize`、`bool`、`char`、`Ordering`、`FaultCode`、`[]T`、`[N]T`、`T?`、`Range<T>`、`RangeInclusive<T>`、`SlotPut<T>`（`isize`/`usize` 为透明别名复用定宽整数 `impl`；共 5 个内建 `.jni` 文件 **27** 处声明）；
   - **明确保持 `u64` 不变的类型反射原语**：编译期 `typeid<T>() -> u64` 与擦除载体 `dyn_type_id(self) -> u64` 承载高 32 位包模块哈希 + 低 32 位类型键哈希的全局唯一复合身份（[`R03` §2.2](../../specs/reference/03_traits_and_generics.md)，服务 `dyn` $O(1)$ 向下转型），不属于容器哈希契约，**维持 `u64` 不变**。

### 3.2 统一全位雪崩 32 位混合原语与全类型散列规范（值类型 `jrt` ↔ C99 逐位同构）

内建 `Hash.hash(self) -> u32` **统一承诺输出经过全 32 位雪崩混合的散列值**，使下游开放寻址容器（如 `std.collections.HashMap` Robin-Hood 表）与动态字面量驻留池可直接以低位掩码 `h & mask` 取桶下标、以高位取控制指纹，**无需在容器侧重复做二次混淆**。同时，除依赖运行时对象身份的 `gc` 强引用族外，**全部值语义类型在 `jrt` 与 C99 32/64 位后端之间 100% 逐位同构**（参见 `P40-Q2`）：

```c
#define JN_HASH32_BASIS ((uint32_t)0x811c9dc5u)
#define JN_HASH32_NULL  ((uint32_t)0xFFFFFFFFu)

// MurmurHash3 32 位终混器：uint32_t 上的严格双射（fmix32(0) == 0），5 条单周期 32 位指令实现全位均匀雪崩，零 64 位乘法
static inline uint32_t __jn_fmix32(uint32_t h) {
    h ^= h >> 16;
    h *= 0x85ebca6bu;
    h ^= h >> 13;
    h *= 0xc2b2ae35u;
    h ^= h >> 16;
    return h;
}

// 字符串三态共享的非零全雪崩 32 位哈希（方案 1a：缓存前终混，零熵损打散低 k 位）
static inline uint32_t __jn_str_hash32_nonzero(const uint8_t* ptr, size_t len) {
    uint32_t h = JN_HASH32_BASIS;
    for (size_t i = 0; i < len; i++) {
        h ^= (uint32_t)ptr[i];
        h *= 0x01000193u;
    }
    h = __jn_fmix32(h);
    return h == 0u ? 1u : h;
}

// 组合折叠步：将下一个 32 位字混入当前种子并全位雪崩
static inline uint32_t __jn_hash_mix32(uint32_t seed, uint32_t word) {
    return __jn_fmix32(seed ^ (word + 0x9e3779b9u + (seed << 6) + (seed >> 2)));
}
```

各类型类别的 `Hash.hash(self) -> u32` 规则如下：

1. **字符串三态族 `literal`、`str`、`String`（[`R02` §3.1–§3.2](../../specs/reference/02_type_system.md)，采纳评审 `A.1` 方案 `1a` 缓存前终混）**：
   - **算法（缓存前终混）**：对 UTF-8 字节序列按 32 位 FNV-1a（基值 `0x811c9dc5u`、质数 `0x01000193u`）扫描后，**立即执行一次 `__jn_fmix32` 终混**，若结果为 `0u` 归一化为 `1u` 得 `h32: u32`（即 `__jn_str_hash32_nonzero`）。因 `__jn_fmix32` 是 `uint32_t` 上的严格双射且 `fmix32(0) == 0`，该终混不损失任何熵、不增加任何 32 位碰撞，同时彻底消除裸 FNV-1a 低 `k` 位仅依赖各字节低 `k` 位的缺陷（实测 `"a"`/`"q"` 裸值 `0xe40c292c`/`0xf40c425c` 低 4 位同为 `12`，终混后为 `0x1a80b1b3`/`0x5d088f3a`，低 4 位分别为 `3` 与 `10`；`"xa"`/`"xq"` 低 4 位由同为 `2` 变为 `11` 与 `3`）；
   - **缓存与单指令加载守恒**：`0b00` 字面量态在编译期（动态字面量池在驻留入池时）直接将终混后的 `h32` 预置入 `[ro_ptr - 4]`，`0b01` 态 `String` 在首次未命中（`hash_cache == 0`）时计算并 relaxed 原子写入 `[ptr - 4]` `hash_cache: u32`，`str` 切片直接扫描字节调用 `__jn_str_hash32_nonzero` 算出 `h32`。因此 **`literal.hash()` 与已缓存 `String.hash()` 命中路径依然是单条 32 位加载指令（0 条运行期额外混淆指令）**，跨三态哈希值 100% 相等（需要未终混标准 FNV-1a-32 校验值的外部协议场景使用 `std.hash.fnv1a_32(bytes)`）。
2. **整数标量（10 类）、`bool`、`char`（跨 32/64 位 `isize`/`usize` 同值恒等，且 32 位目标零 `uint64_t` 指令）**：
   - **无符号 `<= 32` 位（`u8`、`u16`、`u32`、32 位 `usize`）、`bool`（`0u`/`1u`）、`char`（Unicode 码点 `u32`）**：返回 `__jn_fmix32(((uint32_t)v) ^ JN_HASH32_BASIS)`；
   - **有符号 `<= 32` 位（`i8`、`i16`、`i32`、32 位 `isize`）**：设 `int32_t s = (int32_t)v; uint32_t h = __jn_fmix32(((uint32_t)s) ^ JN_HASH32_BASIS);`，当 `s >= 0` 时返回 `h`，当 `s < 0` 时返回 `__jn_fmix32(h ^ 0x9e3779b8u)`（其中常量 `0x9e3779b8u == (uint32_t)(0xFFFFFFFFu + 0x9e3779b9u)`，全程纯 32 位运算）；
   - **64 位整数（`i64`、`u64` 及 64 位 `isize`/`usize`）**：设 `uint64_t bits = (uint64_t)v; uint32_t lo = (uint32_t)bits, hi = (uint32_t)(bits >> 32); uint32_t h = __jn_fmix32(lo ^ JN_HASH32_BASIS);`，当 `hi == 0u` 时返回 `h`，否则返回 `__jn_fmix32(h ^ (hi + 0x9e3779b9u))`；
   - **关键代数性质**：① `i64`/`u64` 的高 32 位完整参与雪崩（如 `(1_i64 << 40)` 与 `(2_i64 << 40)` 哈希不同）；② 任意落在 32 位范围内的整数值（无论正负）在 `i8`/`i16`/`i32`/`i64`/`isize`（32 位与 64 位）及 `jrt` `BigInt.asUintN(64, v)` 下均产出**逐位完全相同的 `u32` 哈希值**！
3. **可空类型 `T?`（[`R03` §1.2](../../specs/reference/03_traits_and_generics.md)，`D142` 守恒）**：
   - `null` 的哈希恒为 **`0xFFFFFFFFu`（`u32::MAX`）**；
   - 非空值 `some(x)` 直接返回内层 `x.hash() -> u32`、不混标签，严格守恒混写判等 `x: T? == y: T` 下的同余公理 `(x == y) ⇒ (x.hash() == y.hash())`。
4. **序列与复合类型自动合成（`[]T`、`[N]T`、元组、无钩子 `struct` / `enum`、`Range`、`RangeInclusive`、`Ordering`、`FaultCode`、`SlotPut`）**：
   - `[]T`、`[N]T`、匿名元组 `(T0, T1, ...)`：先按长度初始化 `uint32_t h = __jn_hash_mix32(JN_HASH32_BASIS, (uint32_t)len)`（若 64 位下 `len > UINT32_MAX` 则再混入高 32 位），再按元素序折叠 `h = __jn_hash_mix32(h, elem_i.hash())`；
   - 名义 `struct`（及 `Range`/`RangeInclusive`）：初始化 `uint32_t h = JN_HASH32_BASIS`，严格按**字段声明顺序**依次折叠 `h = __jn_hash_mix32(h, self.f_i.hash())`（空 `struct` 返回 `JN_HASH32_BASIS`）；
   - 名义与内建 `enum`（含 `Ordering`、`FaultCode`、`SlotPut`）：先将活跃变体的声明序号 `tag: u32`（`0, 1, ...`）混入 `uint32_t h = __jn_hash_mix32(JN_HASH32_BASIS, tag)`，再按声明序折叠变体载荷 `h = __jn_hash_mix32(h, payload_j.hash())`。
5. **托管强引用族（`gc T`、`gc dyn Trait`、`gc fn(...)`）**：
   - 按各自运行时的终身恒定对象身份计算雪崩后 `u32` 散列（C99 将对象地址 `(uint64_t)(uintptr_t)ptr` 按第 2 条折叠为 `u32`；`jrt` 将 `(domain.id, obj.id)` 经 `__jn_hash_mix32` 折叠为 `u32`），在同一执行域内与指针身份 `==` 严格满足同余公理；
   - **跨后端边界说明**：因 C99 真实虚拟地址与 `jrt` 模拟器对象编号不同，**`gc` 身份哈希明确排除在 `jrt` ↔ C99 跨后端逐位相等承诺之外**；同时 `C99-3` 双后端差分核验比对的 13 类黄金事件流（`golden_stream.ts`）不输出裸哈希数值，故不影响双后端差分闭环。

### 3.3 与标准库 `std.hash`（Wave 1A `1A-4`）的双层职责切分（参见 `P40-Q3`）

更新 [`2026-12-01_std_modules_and_interfaces_plan.md`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) §4.1–§4.2，使通用容器哈希与 64 位摘要/防碰撞哈希各司其职：

- **第一层：面向 `Hash` 特征与容器键的 32 位流式协议（统一保证全位雪崩输出）**：
  - `pub trait Hasher`：`write(mut self, bytes: []u8)`、`write_u8`、`write_u32`、`write_u64`、`write_i64`、`write_isize`、**`finish(self) -> u32`**（使手写 `impl Hash` 可直接 `return h.finish()`）；
  - 提供 `pub struct Fnv1a32`（其 `Hasher.finish(self) -> u32` 输出经 `fmix32` 终混以对齐容器 `h & mask` 雪崩契约，同时提供固有方法 `finish_raw(self) -> u32` 返回未终混标准值）及零分配纯函数 `fnv1a_32(bytes: []u8) -> u32`（标准未终混 FNV-1a-32 向量）、`fmix32(h: u32) -> u32`、`mix32(seed: u32, word: u32) -> u32`（基于 `R02 §1.3` `wrapping_mul`/`wrapping_add` 纯 Jenny 实现，零溢出故障）；`std.collections.HashMap` 直接取 `k.hash() & mask` 寻址，不做重复混淆。
- **第二层：面向数据校验指纹与带密钥防 HashDoS 的 64 位专用哈希器**：
  - 保留 `pub struct Fnv1a64`（固有方法 `finish_u64(self) -> u64` + 纯函数 `fnv1a_64(bytes: []u8) -> u64`）与带 128 位随机种子的 `pub struct SipHasher13`（固有方法 `finish_u64(self) -> u64` + 纯函数 `siphash13(bytes: []u8, k0: u64, k1: u64) -> u64`；二者亦可实现 `Hasher.finish(self) -> u32` 输出经 `fmix32((lo ^ hi))` 折叠的 32 位值供抗攻击哈希表复用）。

---

## 4. 正反例与迁移影响对照表（含基线实测结果）

| # | 场景 | 代码要点 | 现状实测（`019fed60`，`check` / `jrt`） | `P-40` 落地后（`check` / `jrt`） |
| :-: | :--- | :--- | :--- | :--- |
| **P1** | 直接以 `u32` 接收字符串/标量/复合类型 `.hash()` | `fn h(s: str) -> u32 { return s.hash() }` | `check` 报 **`E0345`**（`u64 不能进入 u32 位置`） | `check` **0 诊断**；`jrt` 返回经 `fmix32` 终混的非零 `u32` |
| **P2** | 既有代码以 `u64` 接收 `.hash()`（无损自动拓宽兼容） | `fn need<K: Hash>(k: K) -> u64 { return k.hash() }` | `check` **0 诊断**，`jrt` `pass` | `check` **仍 0 诊断**（`u32 ⪯ u64` 自动无损拓宽），`jrt` `pass` |
| **P3** | 用户自定义类型显式实现 32 位 `Hash` | `impl Hash for MyKey { pub fn hash(self) -> u32 { return self.id.hash() } }` | `check` 报 **`E0511`**（未满足 trait 方法 `hash`） | `check` **0 诊断**；泛型 `<K: Hash>` 与合成外层 `struct` 正常调用该 `u32` 方法 |
| **N1** | 用户自定义 `impl Hash` 仍写成旧返回类型 `-> u64` | `impl Hash for MyKey { pub fn hash(self) -> u64 { ... } }` | `check` 0 诊断，`jrt` `pass` | `check` 静态报 **`E0511_IMPL_TRAIT_METHOD_MISSING`**（签名不符） |
| **N2** | 无 `u64` 期望类型上下文中直接对 `.hash()` 做大常数乘法 | `val b: bool = (a.hash() * 2654435761) == 1` | 按 `u64` 求值（不触 `u32` 溢出；全仓扫描存量命中 `0` 处） | 算术按 `u32` 求值，超 `u32::MAX` 时触发可恢复故障 **`INTEGER_OVERFLOW`**（手写哈希算术应改用 `.wrapping_mul(...)` 或 `std.hash.mix32`） |
| **P4** | 字符串三态恒等与低位雪崩、`T?` `null` 哈希、`i64` 高 32 位敏感度与 `SlotPut` 枚举 | `lit.hash() == str_v.hash()`；`("a".hash() & 15) != ("q".hash() & 15)`；`(null : i32?).hash() == 0xffffffff`；`(1_i64 << 40).hash() != (2_i64 << 40).hash()` | `"a"`/`"q"` 低 4 位同为 `12` 碰撞；`null` 需写 `.as<u64>()`；`SlotPut` 在 `jrt` 走名字回退 | `"a"`/`"q"` 低 4 位分别为 `3` 与 `10`；`SlotPut` 按变体 `tag` 散列；**除 `gc` 地址身份哈希外，全部值语义类型在 `jrt` 与 C99 100% 逐位一致** |

---

## 5. 全仓落地触点清单（同批原子切换，零遗漏）

拍板后在单一切片内按“真值源 → `builtin-sync` → 规范与专卷 → 编译器与 `jrt` → 语料与知识包”顺序一次性切换：

1. **内建蓝图真值源与生成物（`library/builtin/` 共 5 个文件 27 处声明 + `builtin-sync`）**：
   - [`library/builtin/marker.jni`](../../../../library/builtin/marker.jni)（3 处：L98 `Ordering`、L127 `FaultCode`、L142 `pub trait Hash`）；
   - [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni)（**15** 处：`i8`、`i16`、`i32`、`i64`、`u8`、`u16`、`u32`、`u64`、`bool`、`char`、`Slice<T>`、`Array<T, N>`、`Nullable<T>`、`Range<T>`、`RangeInclusive<T>` 的 `impl Hash`；`isize`/`usize` 为平台字长透明别名，直接复用定宽整数 `impl`）；
   - [`library/builtin/string.jni`](../../../../library/builtin/string.jni)（6 处：`String`、`str`、`literal` 的固有 `hash` 与 `impl Hash`）；
   - [`library/builtin/slots.jni`](../../../../library/builtin/slots.jni)（1 处：L38 `SlotPut<T>` 的 `impl Hash`）；
   - [`library/builtin/domains.jni`](../../../../library/builtin/domains.jni)（2 处：L112、L116 `GcRef<T>` 的固有 `hash` 与 `impl Hash`）；
   - 运行 `cd compiler && node src/jenny.ts builtin-sync` 刷新 `compiler/src/sema/builtins.gen.ts`、`builtins_ast.gen.ts` 及 [`R17`（`17_builtins_registry.md`）](../../specs/reference/17_builtins_registry.md) 起止标记汇总表。
2. **现行规范卷、运行期提案与专卷（已拍板文档显式留痕修订）**：
   - [`R02`（`02_type_system.md`）](../../specs/reference/02_type_system.md) §3.1（L207–208）、§3.2（L227）：将非零 `h32: u32` 定义更新为 UTF-8 字节 FNV-1a 经 `__jn_fmix32` 终混后的非零 `u32`（`0 → 1`），`lit.hash() -> u32` / `.hash(self) -> u32` 直接读取 `[ptr - 4]` 单条 32 位加载指令返回 `h32`（删去 `h32.as<u64>()` 零扩展表述）；
   - [`R03`（`03_traits_and_generics.md`）](../../specs/reference/03_traits_and_generics.md) §1.2（L79、L81、L83、L89、L93–L94）：`Hash` 签名改为 `pub fn hash(self) -> u32`，更新标量与 `struct`/`enum`/`[]T` 32 位全雪崩混合规则、`gc` 地址身份散列说明及 `T?` `null` 哈希 `0xffffffff`（`u32::MAX`）；
   - [`P-12`（`runtime_library_architecture_proposal.md`）](./runtime_library_architecture_proposal.md)（升版 `v2.1 → v2.2`）§1.2 #5、§3.1 `RT-02`、§6 及 [`RT-Vol.1`（`01_allocator_and_string_rt.md`）](../../specs/runtime/01_allocator_and_string_rt.md)（升版 `v2 → v2.1`）§2.2（L94–102）、§2.4（L115）、[`runtime/README.md`](../../specs/runtime/README.md)（L15）：将 `__jn_fnv1a32_nonzero` 升级为带 `__jn_fmix32` 终混的 `__jn_str_hash32_nonzero` 且公开返回 `uint32_t`，**并在 `P-12` 与 `RT-Vol.1` 卷首状态/版本记录中显式登记“随 `P-40` 拍板同步修订”，不做无痕修改**；
   - [`2026-12-01_std_modules_and_interfaces_plan.md`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) §4.1–§4.2：按 `P40-Q3` 同步 `std.hash` 双层接口及 `HashMap` 直接使用 `k.hash() & mask` 契约。
3. **编译器前端与 `jrt` 参考运行时（共 4 个 `.ts` 文件）**：
   - [`compiler/src/verify/decl_check/call_sig.ts`](../../../../compiler/src/verify/decl_check/call_sig.ts)（L527）：合成 `Hash.hash` 返回类型 `U64` → `U32`；
   - [`compiler/src/verify/borrow_cfg/types.ts`](../../../../compiler/src/verify/borrow_cfg/types.ts)（L892）：`methodName === "hash"` 返回 `name("u32")`；
   - [`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts)：L1096 `enumVariants` 补登 `["SlotPut", ["Placed", "Full"]]`；L8066–8132 `valHash` 切换为 §3.2 的 `strHash32NonZero` / `fmix32` / `mixHash32` 与 `BigInt.asUintN(32, ...)`；L8906、L9670 整数标签 `"u64"` → `"u32"`；L11007–11019 将字符串 `.hash()` 专用的 `fnv1a32NonZero` 更新为带 `fmix32` 终混的 `strHash32NonZero`（**注意：严禁改动 `R03 §2.2` `typeid` 与 `R04 §1.1` `errorCode64` 共用的底层裸 `fnv1a32` 函数**）；
   - [`compiler/runtime/gc_rt.ts`](../../../../compiler/runtime/gc_rt.ts)（L72、L1290–1294）：`gcRefHash` 改为 32 位身份混合。
4. **测试、语料、台账与 AI 编码知识包**：
   - [`compiler/tests/mem_and_traits/run_tests.ts`](../../../../compiler/tests/mem_and_traits/run_tests.ts)（L229–348）：将显式 `impl Hash` 的 `-> u64` 迁为 `-> u32`，新增 `u32` 直返、`u32 ⪯ u64` 拓宽、字符串 `"a"`/`"q"` 低 4 位雪崩分离、`i64` 高 32 位雪崩、`SlotPut` 枚举变体序号哈希及旧 `impl Hash -> u64` 触发 `E0511` 的正反例断言（注：`spec_corpus/E0515/` 中 `fn needHash<K: Hash>(a: K) -> u64 { return a.hash() }` 因无损拓宽天然兼容，无需改动）；
   - [`.agents/skills/jenny-coding/references/builtins_and_stdlib.md`](../../../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)（L34、L42、L91）：同步 `.hash() -> u32`，并补一句迁移提示——对 `.hash()` 返回值做手写乘法/加法组合时应使用 `wrapping_mul` / `wrapping_add` 或 `std.hash.mix32`，避免 `u32` 算术触发 `INTEGER_OVERFLOW`；
   - [`docs/ledger/compiler.md`](../../../ledger/compiler.md) `#d143`：状态更新为已修待独立验收（验收后关闭）。
5. **形式化验证线（`formal/` / `E42`）**：已核查 `formal/**/*.lean` 与 `formal/**/*.tla` 均不涉及 `Hash.hash` 返回类型，`E42` 零差异、无需登记 `formal_lags`。

---

## 6. 实施拆分与排期卡位

- **不拆分多步，单一切片原子交付（拟定任务 ID：`T-20261206-p40-u32-hash`）**：本提案编译器改动集中于 4 个文件约 40 行代码，单一切片即可完成真值源、规范、检查器、`jrt`、单测与知识包的同批切换。
- **排期位置**：
  - 与正在推进的 `Slice C-3`～`C-4`（局部双向约束求解器重构）零代码重叠（`solver.ts` 不硬编码 `Hash` 返回类型），待本提案独立评审并由用户拍板后，紧接在 **`M0.2.3` `C99-0`/`C99-1`** 与 **`std` Wave 1A `1A-4`（`std.hash`）** 开工前合入（亦可与 `C99-0` 前红牌清零单顺序串联执行）。

---

## 7. 回测反查（[`regression_catalog.md`](../../specs/tests/regression_catalog.md)）

- **触及公理与契约**：`R02 §1.2`（同符号无损拓宽 `u32 ⪯ u64`）、`R02 §3.1–§3.2`（字符串 `ptr - 8` 非零 `h32` 恒等）、`R03 §1.2`（`Eq`/`Hash` 成组一致性、同余公理与 `D142` `T?` 空值散列）、`R13 §1`（`gc T` 地址恒定身份散列）；
- **必跑回归套件**：四大真值源门禁（尤其 `E26` `builtin-check`）、`E9`（`tests/sema/run_tests.ts`，含其带起的 `tests/mem_and_traits/run_tests.ts`）、`E11`（`tests/diagnostics/run_tests.ts`）、`E16`（`spec_corpus --strict`）、`E18`（`tests/runtime/jrt_tests.ts`）、`E20`（`tests/runtime/exec_tests.ts`）、`E23` / `E24`（参考执行差分与差分模糊）、`E42`（形式化预言机差分），全量 `regress.ts --full` 47/47 通过。

---

## 8. 集中待裁定项（`P40-Q1`～`Q3`，用户已于 2026-12-06 预确认全选 `A`）

| 编号 | 议题 | 选项对比 | 推荐方案与用户预确认 |
| :---: | :--- | :--- | :--- |
| **`P40-Q1`** | 内建 `Hash.hash(self)` 与字符串/托管引用固有 `.hash(self)` 的返回类型 | **A. 固定位宽 `u32`**（跨 32/64 位确定性同构、与字符串头 `ptr - 4` 缓存 100% 等宽、且经 `u32 ⪯ u64` 无损兼容 `u64` 去向）；**B. 平台字长相关 `usize`** | **推荐 A（用户已预确认 A）**：彻底消除字符串高 32 位全零错位与跨字长非确定性，32/64 位均为单寄存器返回 |
| **`P40-Q2`** | 全类型 `Hash` 全位雪崩契约、字符串缓存前终混策略（`A.1`）与标量/复合类型 32 位混合原语 | **A（含 `A.1 = 方案 1a` 缓存前终混）. 契约统一承诺全 32 位雪崩输出**：字符串在算完字节 FNV-1a 后立即执行 `__jn_fmix32` 再做 `0 → 1u` 归一化存入 `[ptr - 4]`（`literal`/已缓存 `String` 保持单指令加载，零额外指令打散低 `k` 位），标量与复合类型采用 `__jn_fmix32` / `__jn_hash_mix32`（32 位目标零 `uint64_t` 指令，除 `gc` 地址身份哈希外全值语义类型 `jrt` ↔ C99 逐位一致），下游 `HashMap` 直接以 `h & mask` 取桶下标；**B（方案 `1b`）. `[ptr - 4]` 仍存裸 FNV-1a，每次 `.hash()` 读取后现算 5 条指令 `fmix32`**；**C（方案 `2`）. `.hash()` 不承诺全位雪崩，改由 `HashMap` 取桶下标前统一做二次混淆** | **推荐 A / `1a`（用户已预确认 `1a` + A）**：双射终混零熵损消除 `"a"`/`"q"` 低位碰撞，守住缓存命中单指令加载，容器实现最简且无重复混淆 |
| **`P40-Q3`** | 标准库 `std.hash`（Wave 1A `1A-4`）的协议对齐方式 | **A. 双层切分：`pub trait Hasher` 的 `finish(self) -> u32` 对齐内建 `Hash` 全位雪崩契约，新增 `Fnv1a32`（`Hasher.finish` 含 `fmix32` 终混，另供 `finish_raw -> u32`）与 `fnv1a_32`/`fmix32`/`mix32`；同时保留 64 位 `Fnv1a64` 与带密钥 `SipHasher13`（提供 `finish_u64 -> u64` 与独立纯函数 `fnv1a_64`/`siphash13`，并可实现 `Hasher.finish -> u32` 经 `fmix32(lo ^ hi)` 折叠输出）**；**B. `Hasher.finish` 仍保持 `-> u64`，手写 `impl Hash` 时自行截断 `.as<u32>()`** | **推荐 A（用户已预确认 A）**：手写 `impl Hash` 用 `Hasher` 时零截断直返全雪崩 `u32`，同时保留标准未终混 FNV-1a-32 向量、64 位指纹与防 HashDoS 能力 |


### 8.1 拍板结论（2026-12-07）

用户于 2026-12-07 向复核线确认（附录 B 记录的 2026-12-06 预确认即用户本人裁定）并拍板：

| 编号 | 结论 |
| :---: | :--- |
| `A.1` | **方案 1a**：字符串先算 FNV-1a，再经 `__jn_fmix32` 终混，`0 → 1` 归一化后缓存；契约承诺内建与自动合成 `Hash` 输出全位雪崩 |
| `P40-Q1` | **A**：`Hash.hash(self)` 及字符串、`gc` 固有 `.hash(self)` 统一返回 `u32`；`typeid` / `dyn_type_id` 保持 `u64` |
| `P40-Q2` | **A**：标量与复合类型采用 `__jn_fmix32` / `__jn_hash_mix32`；除 `gc` 身份哈希外，值语义类型在 `jrt` 与 C99 之间逐位一致 |
| `P40-Q3` | **A**：`std.hash` 双层切分（`Hasher.finish -> u32` 含终混；保留 `Fnv1a64` / `SipHasher13` 的 `finish_u64`） |

**落地切片须一并处理**：附录 C.1 的措辞收窄（手写 `impl Hash` 的分布质量是质量义务，编译器不检查）与对应的知识包提示。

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

---

## 附录 B：`v1.1` 独立评审修订对账与用户预确认记录（2026-12-06）

> 针对 [附录 A](#附录-a独立评审claude-acceptance2026-12-07)（`ec64464b`）检出的 1 项 Major 与 5 项 Minor，经用户确认取舍后逐项完成 `v1.1` 闭环修订如下：

| 评审项 | 级别 | 性质 | 处置方案与修订落点 |
| :--- | :---: | :---: | :--- |
| **`A.1`** 字符串裸 FNV-1a 低 `k` 位未雪崩、与 `P40-Q2` 自相矛盾且未定 `HashMap` 取桶下标方式 | Major | **根本解决** | **用户确认采纳方案 `1a`（缓存前终混）**：确立内建 `Hash` 契约统一承诺全 32 位雪崩输出，`HashMap` 直接取 `h & mask` 寻址无需二次混淆；字符串在字节 FNV-1a 扫描后立即执行双射 `__jn_fmix32` 再做 `0 → 1u` 归一化存入 `[ptr - 4]`（`__jn_str_hash32_nonzero`），既彻底消除 `"a"`/`"q"` 低位碰撞（低 4 位 `3` vs `10`），又守住 `literal`/已缓存 `String` 单条 32 位加载指令零额外开销；`std.hash.Fnv1a32` 的 `Hasher.finish` 同步含 `fmix32` 终混（另保留 `finish_raw` 与纯函数 `fnv1a_32` 提供未终混标准向量），`jrt.ts` 仅升级字符串专用 `strHash32NonZero` 而不动 `typeid`/`errorCode64` 共用的裸 `fnv1a32`（§1.1 #1、§3.2 #1、§3.3、§4 P1/P4、§5 #2/#3/#4、§8 `P40-Q2`/`Q3`） |
| **`A.2 #1`** 内建 `.jni` 声明处数目写为 29（`scalars.jni` 17） | Minor | **根本解决** | 核实 `isize`/`usize` 为透明别名不单列 `impl Hash`，修正为 `scalars.jni` **15** 处、5 个内建 `.jni` 文件合计 **27** 处（§3.1 #2、§5 #1） |
| **`A.2 #2`** §7 回归套件编号 `E18`/`E20` 与 `regress.ts` 不符 | Minor | **根本解决** | 对照 `compiler/tools/regress.ts` 校准：`E9`（`tests/sema/run_tests.ts`，带起 `tests/mem_and_traits/run_tests.ts`）、`E18`（`tests/runtime/jrt_tests.ts`）、`E20`（`tests/runtime/exec_tests.ts`）（§7） |
| **`A.2 #3`** “`jrt` 与 C99 100% 逐位一致”未排除 `gc` 对象地址身份哈希 | Minor | **根本解决** | 在 §3.2 标题与第 5 条、§4 P4 及 §8 `P40-Q2` 明确将 `gc` 强引用身份哈希（C99 取对象地址 vs `jrt` 取 `(domain.id, obj.id)`）排除在跨后端逐位相等承诺之外，并注明 `C99-3` 13 类黄金事件流不输出裸哈希值故不影响差分验证 |
| **`A.2 #4`** 修改已拍板的 `P-12 v2.1` 与 `RT-Vol.1` 未要求版本留痕 | Minor | **根本解决** | 在 §5 #2 明确要求落地切片将 `P-12` 升版 `v2.1 → v2.2`、`RT-Vol.1` 升版 `v2 → v2.1`，并在卷首显式登记“随 `P-40` 拍板同步修订”，禁止无痕修改 |
| **`A.2 #5`** 迁移影响未说明无期望类型算术（如 `a.hash() * k`）改按 `u32` 求值可能触发溢出 | Minor | **根本解决** | 在 §4 新增 **N2** 行并在 §5 #4 AI 编码知识包触点补充说明：无 `u64` 期望类型时对 `.hash()` 直接算术改按 `u32` 求值，超界触发 `INTEGER_OVERFLOW`（全仓存量扫描命中 `0` 处；手写算术混淆应使用 `wrapping_mul`/`wrapping_add` 或 `std.hash.mix32`） |

**用户预确认记录（2026-12-06）**：
- `A.1`：**方案 `1a`（缓存前终混）**；
- `P40-Q1`～`Q3`：**全项按推荐选 `A`**（待独立评审线对 `v1.1` 完成定点复核后即可正式落锤拍板）。

---

## 附录 C：`v1.1` 定点复核（claude-acceptance，2026-12-07）

> 复核对象：`a8b290b5`。**结论：附录 A 的 Major 1 项、Minor 5 项全部闭合；新发现 Minor 1 项，不阻塞拍板，可在落地切片中顺带处理。可以交用户对 `A.1 = 1a` 与 `P40-Q1`～`Q3` 正式拍板。**

| 评审项 | 复核结果 |
| :---: | :--- |
| **A.1** | 已闭合。采用方案 1a：字符串先算 FNV-1a 再做 `fmix32`，然后作 `0 → 1` 归一化并缓存；契约统一承诺输出全位雪崩，`HashMap` 直接取 `h & mask`。复核线核算了 §3.2 中的全部数值：`"a"`/`"q"` 的裸值 `0xe40c292c`/`0xf40c425c`（低 4 位同为 12）终混后为 `0x1a80b1b3`/`0x5d088f3a`（低 4 位 3 和 10）；`"xa"`/`"xq"` 终混后低 4 位为 11 和 3，与提案一致；`fmix32(0) == 0` 成立。`fmix32` 由 xorshift 和奇数乘法组成，是 `u32` 上的双射，所以“不损失熵、不新增碰撞”的说法成立；`literal` 与已缓存 `String` 仍是单条加载指令。`jrt` 中 `fnv1a32NonZero` 只有 `valHash` 的文本分支一处调用（`jrt.ts:8081`），换成带终混的版本不会波及 `typeid`、错误码、`surface_terms` 等共用裸 `fnv1a32` 的地方，提案特意注明不改裸函数，处理正确。 |
| **A.2 #1** | 已闭合：27 处，其中 `scalars.jni` 15 处，与复核线实测一致。 |
| **A.2 #2** | 已闭合：`E9`（带起 `mem_and_traits`）、`E18` 是 `jrt_tests`、`E20` 是 `exec_tests`，与 `regress.ts` 一致。 |
| **A.2 #3** | 已闭合：§3.2 第 5 条、§4 P4、`P40-Q2` 均已把 `gc` 身份哈希排除在逐位一致承诺之外，并说明黄金事件流不输出哈希值。 |
| **A.2 #4** | 已闭合：§5 第 2 条要求落地时把 `P-12` 升为 `v2.2`、`RT-Vol.1` 升为 `v2.1`，并在卷首登记修订原因。 |
| **A.2 #5** | 已闭合：新增 N2 行，知识包触点补了改用 `wrapping_*` / `mix32` 的提示。 |

### C.1 新发现（Minor，可在落地切片中处理）

§3.2 开头写“内建 `Hash.hash(self) -> u32` 统一承诺输出全 32 位雪崩”，§3.3 写“`HashMap` 直接取 `k.hash() & mask`，不做重复混淆”。但用户手写的 `impl Hash` 可以返回任意值（例如 `return self.id.as<u32>()`），编译器无法检查分布质量；这类键的 `id` 若都是 16 的倍数，在 `h & mask` 下仍会集中落进少数桶。建议把措辞收窄为：“内建实现与自动合成实现保证全位雪崩；手写 `impl Hash` 应以 `std.hash.Hasher`（`finish` 已含终混）或 `mix32` / `fmix32` 收尾，这是质量义务，编译器不检查”。同时在知识包中写明这一点。不影响正确性，因为相等判定始终由 `Eq` 兜底。
