# 标准库核心容器（`HashMap`/`HashSet`/`VecDeque`）、相等哈希契约与 `std.mem` 原语提案（P-03）

> **状态（2026-12-04 归档）**：整份归档（`SC-Q2 = A`，[归档方案](../../../../plan/2026-12-02_spec_archive_and_clean_rewrite_plan.md) §2）。Part A 已落地；Part B 的 `usize` 容器写法已被 [`P-36`](../../../specs/proposal/stdlib_architecture_and_rust_parity_proposal.md) 取代；仅剩的 §5 可恢复分配（`try_reserve` 一族）已记入[总计划](../../../../plan/next_full_implementation_plan.md) §5 `v0.3` 清单。下一行是此前的状态记录。
> **状态（2026-11-10 核对）**：**Part A（§2 `Eq`/`Ord`/`Hash`、§4 `std.mem`）已合入**（S1.4c-3）。**Part B（§3 容器）未拍板**：[阶段 2 评审](../../../../tests/2026-11-02_stage2_proposals_review.md) §3.8 要求修订到 `v4`（文法、迭代顺序、`KEY_NOT_FOUND`、分层），尚未修订；归[并入计划](../../../../plan/stage2_proposal_integration_plan.md)批次 2D 第 5 步（S2.7b），依赖 S2.7a（`yield`）。§5 `try_*` 随 S4.2。下一行是此前的状态记录。
> **状态**：**前半部分（§2 `Eq`/`Ord`/`Hash` + §4 `std.mem`）待复审（v3，2026-10-31，已按第二轮独立评审 R2-M1～M3、R2-m1～m3 定点修订）；后半部分（§3 容器 + §5 OOM）随阶段 2/4 评审**
> **优先级**：**P0（标准库与日常系统编程核心底座）**
> **建议实施阶段**：**前半部分（§2 `Eq`/`Ord`/`Hash` + §4 `std.mem` 含字节序）随阶段 1 末 `S1.4c` / `S1.5` 前置落地；后半部分（§3 `HashMap`/`VecDeque` + §5 可恢复分配）随阶段 2/4 落地**
> **关联规范卷**：[`../surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md)（附录 A 挂账销项）、[`../core/01_types.md`](../specs/core/01_types.md) §2/§3.1/§3.2/§8、[`../core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) §2.1/§3.3/§4.6/§4.7、[`../next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §1.2、[`../next/05_handle_and_runtime_borrow.md`](../specs/next/05_handle_and_runtime_borrow.md) §1.2、[`../next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)、[`../next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)（关联 `P-14`）

---

## 0. 版本修订摘要

### 0.1 v3 定点修订摘要（响应前半部分第二轮独立评审 R2-M1～M3、R2-m1～m3）

1. **对齐 `core/01 §3.1/§3.2` 的 32 位字符串哈希缓存布局与公开 `u64` 哈希确定性映射（响应 `R2-M1`）**：
   * 保持 [`core/01 §3.1`](../specs/core/01_types.md)（`literal` 在 `ro_ptr - 4` 预置 32 位非零哈希）与 `§3.2`（`String` 在 `ptr - 8` 保持 `{ rc: u32, hash_cache: u32 }` 8B 头，不改变物理布局）不变；
   * 明确规定底层文本哈希算法与 `u64` 映射：`literal`、`str`、`String` 统一对 UTF-8 字节序列计算 **32 位 FNV-1a 指纹 `h32: u32`**（若算得 `0` 则归一化为 `1`，与 `hash_cache == 0` 未计算哨兵区分）；公开 `.hash(self) -> u64` 统一返回 **`h32.as<u64>()`（32 位无符号零扩展至 64 位）**——在 64 位指令集上 `lit.hash()` 仍为单条 32 位加载指令（自动零扩展至 64 位寄存器），`0b01` 态 `String` 保持 `hash_cache` 幂等缓存快速路径，且相同文本的 `literal`、`str`、`String` 100% 产出相等的 `u64` 哈希值。
2. **与 `P-14` 同批在 `next/08` 新登记通用 Trait 约束不满足诊断 `E0515_TRAIT_BOUND_UNSATISFIED`（响应 `R2-M2`）**：
   * 停止误用专指动态特征擦除缺实现的 `E0512_DYN_ERASURE_WITHOUT_IMPL`；将 §2.2、§2.3 与 §4.3 中泛型实参未满足 `Eq` / `Ord` / `Hash` 约束的诊断统一改为新登记的 **`E0515_TRAIT_BOUND_UNSATISFIED`**。
3. **对齐 `core/02 §2.1` 求值即进入条款与 `next/08` 现行借用诊断码（响应 `R2-M3`）**：
   * 移除未登记的 `E0201_DOUBLE_MUT_BORROW` 与已退役的 `E0209`；
   * 严格对齐 [`core/02 §2.1 第 2 条（求值即进入）`](../specs/core/02_ownership_and_borrowing.md) 与 `§4.7`（借用区间表）：调用预订按根绑定粒度（`CallReserve`）记录，在 `mem.swap(mut a, mut b)` 中，`mut a` 先进入只读预订，同根重叠的第二个 `mut b`（如 `swap(mut x, mut x)`、`swap(mut s, mut s.f)`）命中已预订根绑定静态报 **`E0106_READONLY_PARAM_MUTATION`**；在 `mem.replace(mut dest, own src)` 中，`mut dest` 先对 `dest` 根绑定建立排他预订，同根重叠的 `own src`（如 `replace(mut x, own x)`）静态报 **`E0201_USE_AFTER_OWN`**，若 `src` 子表达式试图再次借用已预订的 `dest` 根绑定则静态报 **`E0106_READONLY_PARAM_MUTATION`**；当目标已被跨语句活跃视图/借用绑定冻结时统一报 `next/08` 注册全名 **`E0202_VIEW_INVALIDATION`**。
4. **修正自定义 `drop` 签名、浮点不提供 `swap_bytes` 的理由及编译器触点文件名（响应 `R2-m1`～`R2-m3`）**：
   * 将 §2.2 说明中的析构钩子签名修正为现行 `pub fn drop(own self)`；
   * 将 §4.2 浮点不提供 `swap_bytes` 的理由修正为范围选择（避免对浮点数直接做无数值意义的字节翻转，跨端序序列化统一走 `to_le_bytes`/`to_be_bytes` 或 `to_bits().swap_bytes()`）；
   * 将 §4.3 编译器触点路径修正为 `compiler/src/verify/ownership_checker.ts`。

### 0.2 v2 定点修订摘要（响应前半部分第一轮独立评审 P03A-B1、P03A-M1～M6、P03A-m1～m2）

1. **从 `Eq` / `Ord` / `Hash` 自动合成基例中移除 `handle T`（响应 `P03A-B1`）**：
   * 严格遵守 [`next/05_handle_and_runtime_borrow.md` §1.2（C15 空值与观测规范化）](../specs/next/05_handle_and_runtime_borrow.md)：由于有效句柄在目标对象失效后经观测会被规范化为 `null`，其相等性与哈希值会随时间改变，一旦存入 `HashMap` 将直接破坏桶定位不变量；且“Handle 作为哈希键”在 `next/05 §1.2` 中已明确留待独立提案评审。因此**严禁为 `handle T` 自动合成 `Eq`、`Ord` 或 `Hash`**（在 §4.3 验收矩阵中补入拒绝反例）。
2. **补齐 `Eq` / `Ord` / `Hash` 全类型支持与自动合成矩阵，明确名义 `struct`/`enum` 不自动合成 `Ord`（响应 `P03A-M1`）**：
   * 在 §2.2 给出覆盖内建标量、字符串、切片/定长数组、元组、区间、名义 `struct`/`enum` 的完整三契约矩阵：
     - 整数/布尔/字符标量、`literal`/`str`/`String`、`[N]T`/`[]T`（当 `T` 满足对应契约）、元组 `(T1, T2, ...)`（当各分量满足对应契约）同时内建支持 **`Eq`、`Ord`（字典序）与 `Hash`**；
     - 用户定义的名义纯值 `struct` 与 `enum`**仅自动合成 `Eq` 与 `Hash`**，**不自动合成 `Ord`**（领域结构体如 `Point { x, y }` 无唯一天然全序，需排序时由用户显式编写 `impl Ord for T`）；已同步删除 `P-14` 表 4 `Ord.cmp` 中“值类型默认合成 `<`/`<=`/`>`/`>=`”的错误注记。
3. **建立 `Eq` / `Ord` / `Hash` 成组覆写一致性规则与语义公理（响应 `P03A-M2`）**：
   * **成组覆写抑制与强制配对规则**：
     - 若用户为名义类型 `T` 显式实现 `impl Eq for T`（或 `@operator("==")`），编译器**停止自动合成 `Hash`**（若需 `T: Hash` 必须同时显式编写 `impl Hash for T`）；
     - 反之，若用户为名义类型 `T` 显式编写了 `impl Hash for T` 或 `impl Ord for T`，则**必须同时显式提供 `impl Eq for T`（或 `@operator("==")`）**，严禁“手写 `Hash`/`Ord` 却混用自动合成的全字段 `Eq`”（违者静态报 **`E0511_IMPL_TRAIT_METHOD_MISSING`**）；
   * 在 §2.4 明确写出 `Eq`（等价关系）、`Ord`（严格全序且 `cmp(a, b) is Ordering.Equal ⇔ a == b`）、`Hash`（`a == b ⇒ a.hash() == b.hash()`）三大语义公理，作为契约与 `fuzz.ts` 属性检验义务。
4. **精确化 `struct` / `enum` 自动合成算法与泛型名义类型条件合成规则（响应 `P03A-M3`）**：
   * `struct`：严格按**字段声明顺序**（非字母序）依次短路比较字段（`Eq`）或将字段哈希折叠入 64 位 FNV-1a 状态（`Hash`）；
   * `enum`：`Eq` **先比较活跃变体判别标签（`tag: u32`）**，仅当变体相同且含载荷时再按声明顺序比较变体载荷字段；`Hash` **先将活跃变体判别标签 `tag: u32` 混入哈希状态**，再按声明顺序混入该变体的载荷字段（确保同载荷不同变体如 `E.A(1)` 与 `E.B(1)` 既不相等也不发生必然哈希碰撞）；
   * **泛型名义类型条件合成**：对 `struct Box<T>` / `enum MyOpt<T>`，无需在类型定义处强加 `<T: Eq>`；在任意实例化点 `Box<U>`，编译器按结构归纳判定 `Box<U>: Eq` 当且仅当其所有实例化后的字段类型满足 `Eq`（`Hash` 同理）。
5. **补齐 `mem.swap` / `mem.replace` / `mem.take` 的白盒内建原语定义、同根重叠拦截与单次析构证明（响应 `P03A-M4`）**：
   * 在 §4.1 明确三者为编译器支撑的白盒内建原语（`__jn_mem_swap`、`__jn_mem_replace`、`__jn_mem_take`），给出调用点静态借用检查规则（拦截 `swap(mut x, mut x)`、`swap(mut s, mut s.f)`、`replace(mut x, own x)` 报 `E0201`/`E0209`）与运行期无未初始化空洞、旧值/新值各恰好析构一次的操作状态转移证明。
6. **补齐定宽标量字节序与浮点位操作/全序的逐类型矩阵，补入前半部分触点与量化验收矩阵，修正 `builtin` 归属与 `drop` 说明（响应 `P03A-M5`、`P03A-M6`、`P03A-m1`、`P03A-m2`）**：
   * 在 §4.2 按 `u16`/`i16`、`u32`/`i32`、`u64`/`i64`、`f32`、`f64` 逐类型列出 `to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`swap_bytes`/`to_bits`/`from_bits`/`total_cmp` 的精确输入输出类型（有符号整数按二进制补码，浮点按 IEEE 754 位模式且不设 `swap_bytes`），并已全量同步至 [`P-14`](./builtin_types_jni_blueprint_proposal.md) 表 4；
   * 在 §4.3 新增前半部分的规范/编译器触点表与 9 项量化验收门禁；将 §2.1 的 `std.core.cmp` 修正为 `builtin`（`next/10` / `library/builtin/marker.jni`）；说明排除自定义 `drop` 类型属于首版保守范围选择。

---

## 1. 背景与动机

[`surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md) 现行版本仅定义了最小序列容器 `Vec<T>`、`SlotBuf<T>` 和 `String`，并在其附录 A 中明确将 **`HashMap<K, V>`**、**`std.mem`（`swap` / `replace`）** 与 **OOM 可恢复分配 API** 列为后续补充项。在实际编译器自举、基准测试与系统编程中，以下四项能力不可或缺且直接涉及 L0 所有权与类型规则：

1. **比较与哈希契约（`Eq` / `Ord` / `Hash`）的自动合成边界**：
   * 用户定义值结构体或枚举作为 `HashMap` 的键（`K`）或用于 `==` 判等时，若像 Rust 一样处处要求手写 `#[derive(PartialEq, Eq, Hash)]`，会显著增加样板 Token 开销与 LLM 遗漏派生宏的幻觉率（违反 AI-native 低心智负担原则）；
   * 需要明确哪些类型由编译器自动合成结构化 `Eq` / `Hash`，哪些类型（如 `f32`/`f64`、`handle T` 或独占资源）禁止自动合成。
2. **`HashMap<K, V>` 在 `V` 为 `UniqueMove` 时的所有权三分流**：
   * [`core/01_types.md`](../specs/core/01_types.md) §2 规定了 `Vec<T>` 下标访问的元素所有权三分流（`TrivialCopy` 拷贝、`SharedValue` retain、`UniqueMove` 产生借用绑定）；
   * `HashMap<K, V>` 的查询（`get` / `[]`）、原地更新与移除（`remove`）必须与该三分流严格同构，防止通过 `map.get(k)` 复制出两个 `heap Node`。
3. **`std.mem.swap` 与 `std.mem.replace` 的所有权转移刚需**：
   * [`core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) `E0214` 禁止从 `mut` 借用的结构体字段或数组元素中单向 `own` 移出 `UniqueMove` 值（因为会留下未初始化空洞，破坏 $\Omega_1$ 类型完整性公理）；
   * 在实现树旋转、链表翻转、状态机转换与容器内部扩容时，**必须提供白盒原语 `mem.replace(mut dest, own src) -> T`、`mem.swap(mut a, mut b)` 与 `mem.take(mut dest) -> T?`**，在 100% 守住 $\Omega_1$ 公理的前提下赋予 `mut` 借用完整的原地重组表达力。
4. **定宽字节序转换与 OOM 可恢复分配通道**：
   * 网络协议与二进制文件解析需要零开销的 `to_le_bytes` / `from_be_bytes` / `swap_bytes`；高可靠服务需要对超大缓冲区分配失败返回 `AllocError` 而非直接终止进程。

---

## 2. 内建比较与哈希契约（`Eq` / `Ord` / `Hash`）自动合成与一致性规则（L0/L1，阶段 1 末落地）

### 2.1 语言内建契约签名（归属 `builtin`，登记于 `next/10` 与 `library/builtin/marker.jni`，响应 `P03A-m1`）

```jenny
pub enum Ordering { Less, Equal, Greater }

pub trait Eq {
    pub fn eq(self, other: Self) -> bool
}

pub trait Ord: Eq {
    pub fn cmp(self, other: Self) -> Ordering
}

pub trait Hash {
    pub fn hash(self) -> u64
}
```

### 2.2 全类型 `Eq` / `Ord` / `Hash` 支持与结构化自动合成矩阵（响应 `P03A-B1`、`P03A-M1`、`P03A-M3`、`P03A-m2`、`R2-M1`、`R2-M2`、`R2-m1`）

| 类型类别 | `Eq`（`==` / `!=`） | `Ord`（`<` / `<=` / `>` / `>=` / `.cmp()`） | `Hash`（`.hash() -> u64`） | 合成与判定细则 |
| :--- | :---: | :---: | :---: | :--- |
| **10 个整数标量 `I` / `U`、`bool`、`char`** | ✅ 内建 | ✅ 内建<br>*(`false < true`；`char` 按 Unicode 码点)* | ✅ 内建<br>*(64 位 FNV-1a / 整数混合)* | 语言原语内建实现，不可覆写 |
| **字符串族 `literal`、`str`、`String`** | ✅ 内建<br>*(UTF-8 字节序列相等)* | ✅ 内建<br>*(UTF-8 字节字典序)* | ✅ 内建<br>*(先算非零 32 位 FNV-1a `h32: u32`，再无符号零扩展 `h32.as<u64>()`)* | 语言内建实现，100% 保持 [`core/01 §3.1/§3.2`](../specs/core/01_types.md) 的 8B 头布局与单条加载快速路径，并保证相同文本的 `literal`、`str`、`String` 产出完全相同的 `u64` 哈希（见表后专段） |
| **浮点数 `f32`、`f64`** | ❌ **不实现 `Eq`**<br>*(但支持 IEEE 754 `==`/`!=`，`NaN != NaN`)* | ❌ **不实现 `Ord`**<br>*(支持 IEEE 754 `<`/`<=`/`>`/`>=`；全序用 `.total_cmp()`)* | ❌ **不实现 `Hash`**<br>*(位级哈希用 `.to_bits()` 并归一 `±0.0`)* | 防止 `NaN != NaN` 破坏 `HashMap` 键自反性与有序容器全序不变量（直接作 `<K: Eq>` 实参报 **`E0515_TRAIT_BOUND_UNSATISFIED`**） |
| **定长数组 `[N]T` 与切片 `[]T`** | ✅ 条件内建<br>*(当且仅当 `T: Eq`)* | ✅ 条件内建<br>*(当且仅当 `T: Ord`，按索引 `0..len` 字典序)* | ✅ 条件内建<br>*(当且仅当 `T: Hash`，先混入 `len` 再按 `0..len` 混入元素)* | 编译器按元素类型 `T` 递归判定 |
| **匿名元组 `(T1, T2, ...)`** | ✅ 条件内建<br>*(当且仅当 $\forall i.\; T_i: \text{Eq}$)* | ✅ 条件内建<br>*(当且仅当 $\forall i.\; T_i: \text{Ord}$，按 `.0, .1, ...` 字典序)* | ✅ 条件内建<br>*(当且仅当 $\forall i.\; T_i: \text{Hash}$，按 `.0, .1, ...` 顺序折叠)* | 编译器按各分量类型递归判定 |
| **区间 `Range<T>`、`RangeInclusive<T>`** | ✅ 条件内建<br>*(当且仅当 `T: Eq`，比较 `start` 与 `end`)* | ❌ 不自动实现 | ✅ 条件内建<br>*(当且仅当 `T: Hash`)* | 区间无天然全序，故不实现 `Ord` |
| **用户名义 `struct S<T1..Tn>`** | ✅ **条件自动合成**<br>*(未显式覆写、无自定义 `drop`、且实例化后全体字段 $F_i: \text{Eq}$)* | ❌ **不自动合成**<br>*(需排序时由用户显式 `impl Ord for S`)* | ✅ **条件自动合成**<br>*(未显式覆写 `Eq`/`Hash`、无自定义 `drop`、且全体字段 $F_i: \text{Eq} + \text{Hash}$)* | • **`Eq` 合成算法**：严格按**字段声明顺序**生成 `self.f1 == other.f1 && ...`（空结构体恒为 `true`）；<br>• **`Hash` 合成算法**：以 FNV-1a 64 位基态按**字段声明顺序**依次混入 `self.fi.hash()` |
| **用户名义 `enum E<T1..Tn>`** | ✅ **条件自动合成**<br>*(未显式覆写、无自定义 `drop`、且全体变体载荷字段 $F_{v,i}: \text{Eq}$)* | ❌ **不自动合成**<br>*(需排序时由用户显式 `impl Ord for E`)* | ✅ **条件自动合成**<br>*(未显式覆写 `Eq`/`Hash`、无自定义 `drop`、且全体变体载荷字段 $F_{v,i}: \text{Eq} + \text{Hash}$)* | • **`Eq` 合成算法**：**先比较活跃变体判别标签 `self.tag == other.tag`**；若不同立即返回 `false`，若相同再按声明顺序比较该变体的载荷字段；<br>• **`Hash` 合成算法**：**先将活跃变体判别标签 `tag: u32` 混入哈希状态**，再按声明顺序混入该变体的载荷字段 |
| **句柄 `handle T`、独占/托管分配 `heap T`、`gc T`、`Vec<T>`、`SlotBuf<T>`、具名 `error` / `AnyError`** | ❌ 不自动合成 | ❌ 不自动合成 | ❌ 不自动合成 | • **`handle T` 禁令（响应 `P03A-B1`）**：受 `next/05 §1.2` C15 观测置空规则约束，失效后相等/哈希会随时间跳变，严禁自动合成 `Eq`/`Hash`；<br>• 独占容器/堆盒若需值相等，由用户在包装类型上显式实现 |

> **关于字符串族 32 位哈希缓存与公开 `u64` 哈希的映射规范（响应 `R2-M1`）**：
> 为 100% 保持 [`core/01_types.md`](../specs/core/01_types.md) §3.1（`literal` 静态块 `ro_ptr - 4` 预置 32 位非零哈希）与 §3.2（`String` 动态块 `ptr - 8` 的 `{ rc: u32, hash_cache: u32 }` 8B 头布局，见 `P-01`）的物理 ABI 及单条指令加载快速路径，字符串族 `literal`、`str`、`String` 的 `.hash(self) -> u64` 统一按以下两步规则定义：
> 1. **内部非零 32 位 FNV-1a 哈希 `h32: u32`**：对 UTF-8 字节序列计算标准 32 位 FNV-1a（基值 `0x811c9dc5`，质数 `0x01000193`）；若算得结果为 `0`，统一归约为 `1`（保留 `0` 作为动态块“尚未计算”标记）：
>    * `literal`（及 `tag = 0b00` 的 `String`）：直接单条指令读取编译期在 `[ro_ptr - 4]` 预置好的 `h32: u32`；
>    * `tag = 0b01` 的动态 `String`：以 `Relaxed` 原子加载读取 `[ptr - 4]` 的 `hash_cache: u32`；若非 `0` 直接复用，若为 `0` 则扫描 UTF-8 字节算出非零 `h32: u32` 并以 `Relaxed` 原子写回 `[ptr - 4]`；
>    * `str` 切片：直接对 `[ptr .. ptr + len]` 的 UTF-8 字节序列计算同一个非零 32 位 FNV-1a `h32: u32`。
> 2. **公开 `u64` 哈希零扩展**：三者的 `.hash(self) -> u64` 统一返回 **`h32.as<u64>()`**（32 位无符号零扩展至 64 位，高 32 位为 `0`）。由此，相同文本内容的 `literal`、`str` 与 `String` 无论底层处于静态只读段、动态堆块还是任意子切片，产出的 `u64` 哈希值 100% 恒等（当放入 `HashMap` 时，SwissTable 内部再对该 `u64` 执行轻量 Fibonacci/wyhash 混合以均匀打散高 7 位 `H2` 控制字节与低位桶索引）。

> **关于“自动合成排除含自定义 `drop` 钩子类型”的范围说明（响应 `P03A-m2`、`R2-m1`）**：
> 带有自定义 `pub fn drop(own self)`（[`core/02 §4.3`](../specs/core/02_ownership_and_borrowing.md)）的结构体通常封装了外部操作系统文件描述符、套接字或非对称资源句柄，其字段的按位/结构相等往往不代表底层资源身份相等。为降低首版白盒合成的心智意外，编译器对定义了自定义 `drop` 的类型默认不自动合成 `Eq` / `Hash`；若某自定义析构类型确实具备纯值相等语义，用户只需显式编写 `impl Eq for MyType` / `impl Hash for MyType` 即可（后续阶段可据实测需求评估是否放宽）。

### 2.3 自定义覆写的成组一致性铁律（Group Override Coherence，响应 `P03A-M2`、`R2-M2`）

为防止“自定义了其中一个契约、另一个契约仍沿用全字段自动合成”导致运行时违反等价/哈希/全序不变量，编译器对名义类型 `T` 强制执行以下**成组覆写规则**：

1. **显式覆写 `Eq` 自动关闭 `Hash` 合成**：
   * 若用户为 `T` 显式编写了 `impl Eq for T`（或在 `impl T` 中标注了等价糖 `@operator("==")`），编译器**停止为 `T` 自动合成 `Hash`**；
   * 若此后将 `T` 传入要求 `<K: Hash>` 的上下文，用户必须同时显式编写与该 `Eq` 逻辑一致的 `impl Hash for T`（否则报 **`E0515_TRAIT_BOUND_UNSATISFIED`** 未满足 `Hash` 约束）。
2. **显式覆写 `Hash` 或 `Ord` 必须显式配对 `Eq`**：
   * 若用户为名义类型 `T` 显式编写了 `impl Hash for T` 或 `impl Ord for T`，则**必须同时在同一包内显式编写 `impl Eq for T`（或 `@operator("==")`）**；
   * 若只手写 `impl Hash for T`（或只手写 `impl Ord for T`）而试图依赖编译器自动合成的 `Eq`，编译器静态报 **`E0511_IMPL_TRAIT_METHOD_MISSING`**（提示必须显式提供配套的 `Eq` 实现，杜绝手写 `Hash`/`Ord` 与自动全字段 `Eq` 发生逻辑失配）。

### 2.4 相等、全序与哈希的数学契约义务（响应 `P03A-M2`）

编译器自动合成的实现在构造上 100% 满足以下三条公理；当用户显式手写 `Eq` / `Ord` / `Hash` 时，以下三条公理作为契约义务（由 `fuzz.ts` 属性测试在运行期抽样核验）：
1. **`Eq` 等价关系**：对任意非故障值 $x, y, z$，满足自反性 $x == x$、对称性 $(x == y) \iff (y == x)$、传递性 $(x == y \land y == z) \implies (x == z)$；
2. **`Ord` 严格全序与 `Eq` 一致性**：`cmp` 满足反对称与传递性，且 **`(x.cmp(y) is Ordering.Equal) ⇔ (x == y)`**；
3. **`Hash` 同余公理**：**`(x == y) ⇒ (x.hash() == y.hash())`**。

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

#### 查询与元素所有权三分流（与 [`core/01_types.md`](../specs/core/01_types.md) §2 严格同构，L0）

| 操作形态 | 当 `V` 为 `TrivialCopy` | 当 `V` 为 `SharedValue`（如 `String`） | 当 `V` 为 `UniqueMove`（如 `heap Node`、`Vec<T>`） |
| :--- | :--- | :--- | :--- |
| **`map.get(k)`** | 返回 `V?`（按值拷贝） | 返回 `V?`（命中时自动 `retain`） | 返回 **`V?` 借用绑定**（[`core/02`](../specs/core/02_ownership_and_borrowing.md) §4.6：宿主为 `map`，绑定存活期间冻结 `map` 结构不可 `insert`/`remove`） |
| **`map[k]`** | 返回 `V`（未命中触发可恢复级故障 `KEY_NOT_FOUND`） | 返回 `V`（自动 `retain`；未命中触发 `KEY_NOT_FOUND`） | 产生位置/借用绑定（可作只读接收者 `map[k].read()` 或在 `mut map` 上作原地修改接收者 `map[k].mutate()`，不可按值 `own` 移出） |
| **`map.remove(k)`** | 返回 `V?`（移除并拷贝） | 返回 `V?`（移除并移交引用计数） | 返回 **`V?` 独立拥有值**（槽位已从表中摘除，合法拿走 `UniqueMove` 所有权） |

* **遍历期间结构冻结公理**：
  * `for (k, v) in map { ... }` 产生关于 `map` 的借用绑定（当 `V` 为 `UniqueMove` 时，`v` 为只读借用绑定）；
  * 在循环体内严禁对 `map` 执行 `insert`、`remove`、`clear` 或 `own map`（静态报 `E0202_VIEW_INVALIDATION`）。

### 3.2 `HashSet<T>`（要求 `T: Eq + Hash`）与 `VecDeque<T>`

* **`HashSet<T>`**：基于 `HashMap<T, void>` 封装，提供 `new()`、`with_capacity(cap)`、`insert(mut self, own val: T) -> bool`、`remove(mut self, val: T) -> bool`、`contains(self, val: T) -> bool`、`len(self) -> i64`、`clear(mut self)` 及 `for x in set`。
* **`VecDeque<T>`**：环形双端队列（24B 头：`{ buf: RawBuf<T>, head: i64, len: i64 }`，容量蕴含于 `buf` 或 32B 头），提供 $O(1)$ 首尾进出：`push_back(mut self, own v: T)`、`push_front(mut self, own v: T)`、`pop_back(mut self) -> T?`、`pop_front(mut self) -> T?`、下标访问 `deque[i]`（遵循同样的元素所有权三分流）。

---

## 4. `std.mem` 白盒内存原语、定宽字节序转换与前半部分验收矩阵（L0/L1，阶段 1 末落地）

### 4.1 白盒原语：`mem.swap`、`mem.replace` 与 `mem.take`（响应 `P03A-M4`）

由于普通用户函数无法仅凭表面语法从 `mut dest` 槽位中移出 `UniqueMove` 值而不触发 `E0214`（部分移出借用目标），`std.mem` 中的以下三个函数定义为**编译器支撑的受控白盒原语**（在 `library/std/mem/mod.jni` 声明签名，在 `library/std/mem/mod.jn` 对接编译器内建原语 `__jn_mem_swap`、`__jn_mem_replace`、`__jn_mem_take`）：

```jenny
module std.mem

// 原位交换两个不相交可变位置的值（适用于任意 T，包括 UniqueMove）
pub fn swap<T>(mut a: T, mut b: T)

// 将 src 移入 dest 位置，并将 dest 原先持有的值作为独立所有权返回（零中间态析构、零克隆）
pub fn replace<T>(mut dest: T, own src: T) -> T

// 将可空槽位 dest: T? 置为 null，并将原值作为 T? 移出返回（等价于 replace(mut dest, null) 与 dest.take()）
pub fn take<T>(mut dest: T?) -> T?

// 注：查询类型的字节大小、对齐度与 64 位类型指纹统一使用语言内建算符（无需 import std.mem，见 P-14 / P-15）：
//   sizeof<T>() -> usize
//   alignof<T>() -> usize
//   typeid<T>() -> u64
```

#### 调用点静态借用检查与运行期单次析构状态机（L0 公理闭环，响应 `R2-M3`）

| 原语调用 | 调用点静态借用与别名检查（`core/02`） | 运行期操作序列与单次析构保证 |
| :--- | :--- | :--- |
| **`mem.replace(mut dest, own src) -> T`** | 1. `dest` 必须为可写位置（根为 `var` 或 `mut` 形参，否则报 `E0106_READONLY_PARAM_MUTATION`），且未被活跃视图或借用绑定冻结（否则报 `E0202_VIEW_INVALIDATION`）；<br>2. 实参按 [`core/02 §2.1 第 2 条（求值即进入）与 §4.7（借用区间表）`](../specs/core/02_ownership_and_borrowing.md) 自左向右求值并按根绑定粒度（`CallReserve`）进入预订：第 1 个实参 `mut dest` 先对 `dest` 根绑定建立调用期预订；当求值第 2 个实参 `own src` 时，若 `src` 试图 `own` 消费与 `dest` 共享同一根绑定的路径（如 **`mem.replace(mut x, own x)`** 或 `mem.replace(mut s.f, own s)`），直接命中 `core/02 §2.1`“处于被借出期间禁止被 `own` 移动”规则，静态报 **`E0201_USE_AFTER_OWN`**；若 `src` 子表达式试图再次可变借用已进入 `CallReserve` 的同一根绑定（如 `mem.replace(mut x, take_mut(mut x))`），静态报 **`E0106_READONLY_PARAM_MUTATION`**。 | 1. 先求值 `src` 得到新值 $v_{\text{new}}$（若 `src` 子表达式触发可恢复故障退出，`dest` 原值未动）；<br>2. 将 `dest` 槽位中的旧值 $v_{\text{old}}$ 移入返回值临时槽（**不调用 `drop`，不改变 `rc`**）；<br>3. 立即将 $v_{\text{new}}$ 写入 `dest` 槽位；<br>4. 将 $v_{\text{old}}$ 作为独立拥有值返回给调用方。<br>$\Rightarrow$ **全过程无任何可观测未初始化空洞（守恒 $\Omega_1$），$v_{\text{old}}$ 与 $v_{\text{new}}$ 在各自所属绑定离开作用域时各析构恰好一次**。 |
| **`mem.swap(mut a, mut b)`** | 1. `a` 与 `b` 均必须为未被冻结的可写位置（被活跃视图冻结报 `E0202_VIEW_INVALIDATION`）；<br>2. 按 `core/02 §2.1 第 2 条（求值即进入）与 §4.7`：第 1 个实参 `mut a` 求值后立即对 `a` 所在根绑定进入调用期预订（`CallReserve`），锁定该根绑定不可再被可变借用；当求值第 2 个实参 `mut b` 时，若 `b` 与 `a` 共享同一根变量（如 **`mem.swap(mut x, mut x)`**、`mem.swap(mut s, mut s.f)`、`mem.swap(mut arr[i], mut arr[j])`），直接命中已预订只读绑定不可再作 `mut` 实参规则，静态报 **`E0106_READONLY_PARAM_MUTATION`**。 | 直接交换位置 `a` 与位置 `b` 持有的底层值/单元内容，**期间不触发任何 `drop`、`retain` 或 `release`**；两值在各自位置后续离开作用域时各析构恰好一次。 |
| **`mem.take(mut dest) -> T?`** | `dest` 必须为类型为 `T?` 的可写位置且未被冻结（否则报 `E0106_READONLY_PARAM_MUTATION` / `E0202_VIEW_INVALIDATION`）。 | 等价于 `mem.replace<T?>(mut dest, null)`：将 `dest` 原值移出作为 `T?` 返回，并将 `dest` 原地置为 `null`（满足 `ensures dest == null`，旧值不在此处触发 `drop`）。 |

---

### 4.2 定宽标量字节序转换与 IEEE 754 浮点位/全序原语（响应 `P03A-M5`、`R2-m2`）

所有定宽整数（`u16`, `i16`, `u32`, `i32`, `u64`, `i64`）与浮点数（`f32`, `f64`）在语言内建层（`builtin`，已同步登记入 [`P-14`](./builtin_types_jni_blueprint_proposal.md) 表 4）提供以下无故障纯函数方法：

| 宿主标量类型 | 方法 / 关联函数签名 | 编码与精确语义说明 |
| :--- | :--- | :--- |
| **`u16`、`i16`** | • `x.to_le_bytes(self) -> [2]u8`<br>• `x.to_be_bytes(self) -> [2]u8`<br>• `u16.from_le_bytes(b: [2]u8) -> u16` / `i16.from_le_bytes(b: [2]u8) -> i16`<br>• `u16.from_be_bytes(b: [2]u8) -> u16` / `i16.from_be_bytes(b: [2]u8) -> i16`<br>• `x.swap_bytes(self) -> Self`（返回同型 `u16` 或 `i16`） | 有符号整数 `i16` 按 16 位二进制补码（Two's Complement）位模式执行小端/大端字节序拆分、还原与高低字节翻转。 |
| **`u32`、`i32`** | • `x.to_le_bytes(self) -> [4]u8`<br>• `x.to_be_bytes(self) -> [4]u8`<br>• `u32.from_le_bytes(b: [4]u8) -> u32` / `i32.from_le_bytes(b: [4]u8) -> i32`<br>• `u32.from_be_bytes(b: [4]u8) -> u32` / `i32.from_be_bytes(b: [4]u8) -> i32`<br>• `x.swap_bytes(self) -> Self`（返回同型 `u32` 或 `i32`） | 有符号整数 `i32` 按 32 位二进制补码位模式转换与 4 字节逆序翻转（对应硬件 `bswap32`）。 |
| **`u64`、`i64`** | • `x.to_le_bytes(self) -> [8]u8`<br>• `x.to_be_bytes(self) -> [8]u8`<br>• `u64.from_le_bytes(b: [8]u8) -> u64` / `i64.from_le_bytes(b: [8]u8) -> i64`<br>• `u64.from_be_bytes(b: [8]u8) -> u64` / `i64.from_be_bytes(b: [8]u8) -> i64`<br>• `x.swap_bytes(self) -> Self`（返回同型 `u64` 或 `i64`） | 有符号整数 `i64` 按 64 位二进制补码位模式转换与 8 字节逆序翻转（对应硬件 `bswap64`）。 |
| **`f32`** | • `x.total_cmp(self, other: f32) -> Ordering`<br>• `x.to_bits(self) -> u32`<br>• `f32.from_bits(bits: u32) -> f32`<br>• `x.to_le_bytes(self) -> [4]u8`<br>• `x.to_be_bytes(self) -> [4]u8`<br>• `f32.from_le_bytes(b: [4]u8) -> f32`<br>• `f32.from_be_bytes(b: [4]u8) -> f32`<br>*(注：浮点数**不提供** `swap_bytes` 便捷方法——范围收敛选择：对浮点数直接反转字节无数值语义，跨端序序列化统一走 `to_le_bytes`/`to_be_bytes` 或显式 `to_bits().swap_bytes()`)* | • `total_cmp` 严格遵循 IEEE 754-2008 §5.10 `totalOrder` 全序关系：$-q\text{NaN} < -s\text{NaN} < -\infty < \dots < -0.0 < +0.0 < \dots < +\infty < +s\text{NaN} < +q\text{NaN}$；<br>• `to_le_bytes` / `from_le_bytes` 等价于经 IEEE 754 `u32` 位模式执行小端/大端转换。 |
| **`f64`** | • `x.total_cmp(self, other: f64) -> Ordering`<br>• `x.to_bits(self) -> u64`<br>• `f64.from_bits(bits: u64) -> f64`<br>• `x.to_le_bytes(self) -> [8]u8`<br>• `x.to_be_bytes(self) -> [8]u8`<br>• `f64.from_le_bytes(b: [8]u8) -> f64`<br>• `f64.from_be_bytes(b: [8]u8) -> f64`<br>*(注：浮点数**不提供** `swap_bytes`，理由同 `f32`)* | • `total_cmp` 遵循 IEEE 754 64 位 `totalOrder` 全序；<br>• `to_le_bytes` / `from_le_bytes` 等价于经 IEEE 754 `u64` 位模式执行小端/大端转换。 |

---

### 4.3 前半部分（`Eq`/`Ord`/`Hash` + `std.mem`）规范/编译器触点与量化验收矩阵（响应 `P03A-M6`、`R2-M1`～`R2-M3`、`R2-m3`）

#### 1. 落地触点清单

| 触点类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **规范卷** | [`docs/design/specs/core/01_types.md`](../specs/core/01_types.md) §3.1, §3.2<br>[`docs/design/specs/next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §1.2<br>[`docs/design/specs/surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md)<br>[`docs/design/specs/next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)<br>[`docs/design/specs/next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md) | 1. `core/01 §3.1/§3.2`：补充非零 32 位 FNV-1a 缓存 `h32: u32` 经 `h32.as<u64>()` 零扩展映射为公开 `Hash.hash() -> u64` 的说明；<br>2. `next/01 §1.2`：写入 §2.2–§2.4 的 `Eq`/`Ord`/`Hash` 全类型支持矩阵、字段/变体声明序合成算法、泛型条件合成及成组覆写一致性规则；<br>3. `surface/03`：新增 `std.mem`（`swap`/`replace`/`take`）章节并销项附录 A 对应挂账；<br>4. `next/08`（与 `P-14` 同批）：新增登记通用泛型约束不满足诊断码 **`E0515_TRAIT_BOUND_UNSATISFIED`**，并运行 `node compiler/src/jenny.ts diag-sync && diag-check`；<br>5. `next/10`（随 `P-14`）：登记 `Eq`、`Ord`、`Hash`、`Ordering` 及标量 `total_cmp`/`to_bits`/`from_bits`/字节序转换方法。 |
| **标准库模块** | `library/std/Tapestry.toml`<br>`library/std/mem/mod.jni`<br>`library/std/mem/mod.jn`<br>`library/std/CHECKLIST.md` | 新增 `std.mem` 纯内存操作子模块（`effects = []`），遵循四阶闭环并通过 `jenny check` 与 `jenny run`。 |
| **编译器与 `jrt` 触点** | `compiler/src/verify/decl_check.ts`<br>`compiler/src/verify/ownership_checker.ts`<br>`compiler/src/backend/js/gen.ts`<br>`compiler/runtime/jrt.ts` | 1. `decl_check.ts`：实现 `satisfiesTrait(T, "Eq" \| "Ord" \| "Hash")` 结构归纳判定（未满足约束报 **`E0515_TRAIT_BOUND_UNSATISFIED`**）、成组覆写检查（单写 `Hash`/`Ord` 未写 `Eq` 报 `E0511`；写 `Eq` 自动关闭自动 `Hash`）；<br>2. `ownership_checker.ts`：按 `core/02 §2.1` 求值即进入规则校验 `mem.swap` / `mem.replace` / `mem.take` 的可变位置、冻结检查与同根重叠拒绝（`E0106_READONLY_PARAM_MUTATION` / `E0201_USE_AFTER_OWN` / `E0202_VIEW_INVALIDATION`）；<br>3. `gen.ts` & `jrt.ts`：生成按字段声明序/变体标签的结构化 `eq`/`hash`、字符串族 `h32.as<u64>()` 零扩展哈希、标量字节序与浮点位方法、以及 `__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take` 的零中间析构执行语义。 |

#### 2. 前半部分量化验收门禁（9 项）

1. **浮点 IEEE 754 隔离与 `total_cmp` / `to_bits` 测试**：
   * 反例：将 `f32`、`f64` 或含浮点字段的未覆写 `struct` 传入 `<T: Eq>` / `<T: Ord>` / `<T: Hash>` 泛型函数，静态报 **`E0515_TRAIT_BOUND_UNSATISFIED`**；
   * 正例：`f64.NAN != f64.NAN`、`-0.0 == +0.0`；而 `(-0.0).total_cmp(+0.0) is Ordering.Less`、`(+0.0).total_cmp(f64.NAN) is Ordering.Less`、`f64.from_bits((3.14).to_bits()).total_cmp(3.14) is Ordering.Equal`。
2. **`enum` 同载荷不同变体、`struct` 声明序合成与字符串族跨形态哈希恒等测试（响应 `R2-M1`）**：
   * 正例 A：`enum Token { Ident(i64), Number(i64) }` 中，`Token.Ident(1) != Token.Number(1)` 且 `Token.Ident(1).hash() != Token.Number(1).hash()`；`struct` 按字段声明顺序比较与折叠哈希；
   * 正例 B（`literal` / `str` / `String` 32 位缓存零扩展恒等）：对字面量 `"hello"`、动态构造的字符串 `String.from("hel") + "lo"` 以及切片 `("xhello")[1..6]`，验证三者 `a == b` 为 `true` 且 `.hash()` 返回完全相等的 `u64`（高 32 位为 `0`，低 32 位为非零 FNV-1a `h32`）。
3. **泛型名义类型条件合成测试**：
   * 正例：`struct Pair<A, B> { a: A, b: B }` 在 `Pair<i64, String>` 实例化下自动满足 `Eq + Hash`；
   * 反例：`Pair<i64, f64>` 或 `Pair<i64, Vec<i64>>` 不满足 `Eq` / `Hash`（传入 `<T: Eq>` 报 **`E0515_TRAIT_BOUND_UNSATISFIED`**）。
4. **成组覆写双向一致性测试（响应 `P03A-M2`、`R2-M2`）**：
   * 反例 A（手写 `Eq` 自动关闭 `Hash`）：为 `struct User` 仅显式编写 `impl Eq for User`（或 `@operator("==")`），将其传入 `<T: Hash>` 函数时报 **`E0515_TRAIT_BOUND_UNSATISFIED`**；补写 `impl Hash for User` 后通过；
   * 反例 B（手写 `Hash` 或 `Ord` 漏写 `Eq`）：为名义 `struct User` 仅编写 `impl Hash for User` 或仅编写 `impl Ord for User` 而未显式编写 `impl Eq for User`，静态报 **`E0511_IMPL_TRAIT_METHOD_MISSING`**。
5. **`handle T` 禁止自动 `Eq` / `Hash` 测试（响应 `P03A-B1`、`R2-M2`）**：
   * 反例：对 `h: handle Node`（或含 `handle` 字段的结构体）调用 `.hash()` 或传入 `<T: Eq>` / `<T: Hash>` 泛型约束，静态报 `E0339_UNKNOWN_MEMBER_OR_METHOD` / **`E0515_TRAIT_BOUND_UNSATISFIED`**。
6. **`UniqueMove` 在 `mem.swap` / `mem.replace` / `mem.take` 下的单次析构测试（响应 `P03A-M4`）**：
   * 正例：对 `heap Node`、`Vec<String>`、结构体内部字段 `self.head` 及可空槽位 `opt: (heap Node)?` 执行 `mem.swap`、`mem.replace`、`mem.take`（覆盖正常返回、`?` 提前返回、分支汇合出口），`jrt` 审计验证底层资源恰好析构一次（`DOUBLE_DROP = 0`、`LEAK = 0`、`UAF = 0`）。
7. **`mem.swap` / `mem.replace` 同根重叠与借用冻结拦截测试（响应 `P03A-M4`、`R2-M3`）**：
   * 反例：`mem.swap(mut x, mut x)`、`mem.swap(mut s, mut s.field)` 静态报 **`E0106_READONLY_PARAM_MUTATION`**；`mem.replace(mut x, own x)`、`mem.replace(mut s.field, own s)` 静态报 **`E0201_USE_AFTER_OWN`**；当目标被活跃切片视图冻结时调用 `mem.replace` / `mem.swap` 静态报 **`E0202_VIEW_INVALIDATION`**。
8. **全标量字节序 Round-Trip 测试（响应 `P03A-M5`）**：
   * 正例：对 `u16`、`i16`（含负数 `-12345`）、`u32`、`i32`、`u64`、`i64`、`f32`、`f64` 验证 `T.from_le_bytes(x.to_le_bytes())` 与 `T.from_be_bytes(x.to_be_bytes())` 100% 还原原位模式；整数 `x.swap_bytes().swap_bytes() == x`；
   * 反例：对 `f32` / `f64` 调用 `.swap_bytes()` 静态报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**。
9. **全量回归门禁**：`node compiler/tools/regress.ts`、`regress.ts --catalog`、`ref_exec.ts` 与 `fuzz.ts` 健全性缺陷 = 0。

---

## 5. OOM 可恢复分配通道（Fallible Allocation API，阶段 2/4 落地）

针对 [`surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md) 附录 A 挂账的 OOM 可恢复需求，保持默认 `push` / `with_capacity` 签名简洁（OOM 时触发致命故障 `OUT_OF_MEMORY`），同时为高可靠/底层场景提供显式带 `! AllocError` 错误通道的 `try_*` 镜像方法：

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

---

## 6. 独立评审记录（第一轮，仅前半部分）与 v2 逐项响应

> **评审范围**：仅 §2 `Eq` / `Ord` / `Hash` 与 §4 `std.mem`（含定宽字节序转换）。§3 容器和 §5 OOM 不在本次评审范围内，本节不对其作通过判断。
>
> **评审结论**：**不通过，建议修订后复审。**（**v2 已逐项完成修订并标注响应位置，待复审确认**）
>
> 自动合成值语义、浮点不直接进入全序/哈希契约、以 `replace` / `swap` 补足 `mut` 位置的原子重组能力，这些方向合理。但 `handle` 的登记直接违反现行规范，且 `Ord`、合成契约和白盒落地规则尚不完整。以下为评审意见，不代表拍板结论。

### 6.1 Blocker（v2 已响应 / 待复审确认）

- **P03A-B1. 不得按现稿自动赋予 `handle T` 的 `Eq + Hash`。** `next/05 §1.2` 明确规定：失效句柄与 null 对用户不可区分，将来开放相等、哈希前必须先执行观测规范化，且“Handle 作为哈希键”明确留待另行评审。现稿绕过该门禁，还未处理键可变性：有效句柄在对象失效后会被观测规范化为 null，其相等结果和哈希可能随时间改变；若它已存入 `HashMap`，会破坏桶定位不变量。应从自动合成基例中删除 `handle T`，普通相等是否开放也应先遵守 C15；句柄键需要独立的稳定身份/快照语义提案，不能随本次自动合成一并放行。
  * **v2 响应**：已在 §0 第 1 条与 §2.2 表格中将 `handle T` 从自动合成基例中彻底删除，明确列入“不自动合成 `Eq` / `Ord` / `Hash`”行，并在 §4.3 验收矩阵第 5 项增加 `handle T` 拒绝用例。

### 6.2 Major（v2 已响应 / 待复审确认）

- **P03A-M1. 标题和跨提案依赖包含 `Ord`，正文却没有 `Ord` 的自动合成规则。** §2.2 只定义 `Eq` / `Hash`；没有说明哪些标量、字符串、数组、元组、struct、enum 获得 `Ord`，也没有字段字典序、enum 变体次序及泛型条件实现。P-14 已登记 `Ord`，P-15 又将 `<` 等四算符全部桥接到它，因此这是本批次的直接阻塞项。应补齐 `Ord` 的合成矩阵，或明确首版只手写 `impl Ord` 并同步删除其他提案“默认自动合成 Ord”的表述。
  * **v2 响应**：已在 §2.2 补齐完整的三契约矩阵：明确整数/布尔/字符标量、`literal`/`str`/`String`、`[N]T`/`[]T`（`T: Ord` 字典序）、元组 `(T1, T2, ...)`（各分量 `Ord` 字典序）内建支持 `Ord`；用户名义 `struct` 与 `enum` **不自动合成 `Ord`**（需显式 `impl Ord for T`），并已同步删除 `P-14` 表 4 `Ord.cmp` 中“值类型默认合成 `<`/`<=`/`>`/`>=`”的表述。
- **P03A-M2. 自定义覆写只处理了 `Eq` 单方向，仍可能自动生成互相矛盾的实现。** 自定义 `Hash` 而保留自动 `Eq`，与自定义 `Eq` 而保留自动 `Hash` 一样，都可能违反 `a == b ⇒ hash(a) == hash(b)`；自定义 `Ord` 搭配自动 `Eq` 也可能破坏 `cmp(a,b) == Equal ⇔ eq(a,b)`。建议任一相关契约被显式实现时，默认合成策略按一整组重新判定；若允许混合，则必须给出可验证的一致性规则。用户同时手写多个契约时，也应明确这些是属于契约/Fuzz 义务，而非声称编译器能证明任意实现正确。
  * **v2 响应**：已在 §2.3 建立双向成组覆写规则：(1) 显式实现 `Eq`（或 `@operator("==")`）自动关闭自动 `Hash` 合成；(2) 显式实现 `Hash` 或 `Ord` 时，必须同时显式实现 `Eq`（否则静态报 `E0511_IMPL_TRAIT_METHOD_MISSING`）；并在 §2.4 明确写出三大数学契约义务由 `fuzz.ts` 属性测试检验。
- **P03A-M3. 自动合成算法与泛型边界不够精确。** “按字段字典序”应明确是声明顺序的字典序比较，而非按字段名排序；enum 必须先比较变体身份再比较载荷，不能只比较载荷；组合哈希需规定字段/变体顺序和与 `Eq` 对应的组成元素。对 `struct Box<T>` 还应明确生成条件实现 `Box<T>: Eq iff T: Eq` 等规则、显式实现冲突和递归判定，避免在定义处无条件要求未知 `T` 满足约束。
  * **v2 响应**：已在 §2.2 表格中精确规定：`struct` 按**字段声明顺序**比较与折叠哈希；`enum` **先比较/哈希活跃变体判别标签 `tag: u32`** 再按声明顺序处理载荷；泛型名义类型 `S<T1..Tn>` 在实例化点按实例化后的字段类型条件归纳判定。
- **P03A-M4. `mem.swap` / `replace` / `take` 缺少白盒原语与失败/析构闭环。** 普通用户函数无法仅凭表面所有权语法从 `mut dest` 返回旧 `UniqueMove` 值；这三个函数必须明确是编译器内建或受控白盒原语，并给出旧值临时、目标写入、返回/出口的所有权迁移，证明无用户代码可观察中间态且每个值恰好析构一次。还应补同根重叠拒绝、`replace(mut x, own x)` 拒绝、字段/可空槽位正例及全部出口测试，不能只用“原子”一词代替落地规则。
  * **v2 响应**：已在 §4.1 明确三者为编译器支撑的白盒内建原语（`__jn_mem_swap`/`__jn_mem_replace`/`__jn_mem_take`），给出调用点静态借用与同根重叠拒绝规则（`swap(mut x, mut x)`、`replace(mut x, own x)` 报 `E0201`/`E0209`）及运行期四步操作状态机与单次析构证明，并在 §4.3 第 6、7 项补入完整验收矩阵。
- **P03A-M5. 字节序 API 的逐类型矩阵不完整。** §4.2 的导语会把示例中的 `swap_bytes` 也扩展到 `f32` / `f64`，但返回类型只示例 `u32`，浮点是否允许、返回整数还是同型浮点均未定义。应按 `u16/i16/u32/i32/u64/i64/f32/f64` 分别列出 `to_*_bytes`、`from_*_bytes`、`swap_bytes` 的输入输出；浮点明确按 IEEE 位模式转换，有符号整数明确按补码。新增方法还须同步进入 P-14 `next/10`，包括 §2 的 `total_cmp` / `to_bits`。
  * **v2 响应**：已在 §4.2 给出覆盖 `u16/i16`、`u32/i32`、`u64/i64`、`f32`、`f64` 的完整矩阵（有符号整数按补码且 `swap_bytes` 返回 `Self`；浮点按 IEEE 754 位模式提供 `total_cmp`/`to_bits`/`from_bits`/`to_*_bytes`/`from_*_bytes` 且不设 `swap_bytes`），并已同步录入 `P-14` 表 4。
- **P03A-M6. 缺少 L0 改动所需的编译器触点和验收矩阵。** 文档没有 `next/01` 合成实现登记、`decl_check` / `predicates`、脱糖、`jrt`、P-14 真值表以及 `std.mem` 模块的落地清单，也没有正反例门禁。至少应覆盖 NaN 与 signed zero、enum 同载荷不同变体、泛型条件合成、两种单向自定义覆写、`UniqueMove` 的 swap/replace/take 恰好一次析构、重叠位置拒绝，以及全部标量字节序 round-trip；`handle` 应保留拒绝例直到独立提案通过。
  * **v2 响应**：已新增 §4.3（含规范/标准库/编译器/`jrt` 触点清单与 9 大类正反例量化验收门禁）。

### 6.3 Minor（v2 已响应 / 待复审确认）

- **P03A-m1. §2.1 的 `std.core.cmp` / `std.core.hash` 与 P-14 分层冲突。** 按 P-14，`Ordering`、`Eq`、`Ord`、`Hash` 属全局 `builtin`，不属于任何 `std.core.*` 包；应改为引用 `next/10` / `library/builtin/marker.jni`，避免刚清理的幽灵路径重新出现。
  * **v2 响应**：已在 §2.1 将归属修正为 `builtin`（`next/10` / `library/builtin/marker.jni`）。
- **P03A-m2. “自动合成排除自定义 drop”需要说明这是保守范围选择，而不是相等/哈希的语义必然。** 自定义析构与只读值比较本身没有逻辑冲突；若保留该限制，应写明为了降低首版白盒推演范围，后续可凭实测需要单独放宽。
  * **v2 响应**：已在 §2.2 下方专段说明这是首版保守范围选择（且允许用户显式 `impl Eq`/`impl Hash`）。

---

## 7. 独立评审记录（第二轮，仅前半部分）与 v3 逐项响应

> **评审范围**：仅修订后的 §2 `Eq` / `Ord` / `Hash` 与 §4 `std.mem`（含定宽字节序转换）；§3 容器和 §5 OOM 仍不在本次通过范围内。
>
> **评审结论**：**不通过，剩余 3 个 Major、3 个 Minor，建议定点修订后复审。**（**v3 已逐项完成修订并标注响应位置，待复审确认**）
>
> v2 已关闭 `handle` 自动合成这一阻断项，并补齐 `Ord` 矩阵、成组覆写、泛型条件合成、白盒内存状态机和验收矩阵。以下为复审意见，不代表拍板结论。

### 7.1 第一轮问题复核

- **P03A-B1：已关闭。** `handle T` 已从自动合成基例移除，并保留拒绝用例。
- **P03A-M1～M5：主体已关闭。** `Ord` 支持与合成边界、双向覆写规则、字段/变体算法、泛型条件合成、白盒原语及逐类型字节序矩阵均已落实；诊断问题另见 R2-M2、R2-M3。
- **P03A-M6：触点与验收主体已补齐，实际文件路径见 R2-m3。**
- **P03A-m1～m2：归属与范围说明已响应；drop 示例签名见 R2-m1。**

### 7.2 Major（v3 已响应 / 待复审确认）

- **R2-M1. 64 位字符串哈希与现行 32 位缓存布局冲突。** §2.2 规定 `literal` / `str` / `String` 对相同文本统一产出 UTF-8 字节流的 64 位 FNV-1a，但 `core/01 §3.1` 的 literal 预置哈希与 §3.2 的 String `hash_cache` 均为 32 位。必须明确选择并同批修改：扩展缓存布局，或规定现有 32 位缓存如何映射为公开 `u64` 哈希；同时保持三类型的相等/哈希一致性与现有单条加载快速路径。
  * **v3 响应**：已在 §0.1 第 1 条、§2.2 表格及表后专段明确规定：保持 [`core/01 §3.1/§3.2`](../specs/core/01_types.md) 现行 8B 头布局（`{ rc: u32, hash_cache: u32 }`）与 `[ro_ptr - 4]` 单条指令加载快速路径不变，`literal`、`str`、`String` 统一对 UTF-8 字节序列计算非零 32 位 FNV-1a `h32: u32`（算得 `0` 归约为 `1`），公开 `.hash(self) -> u64` 统一返回无符号零扩展 **`h32.as<u64>()`**，并在 §4.3 触点与验收矩阵第 2 项补入三者跨形态 `u64` 哈希恒等测试。
- **R2-M2. 泛型 trait 约束失败误用 `E0512`。** §2.2、§2.3 与 §4.3 多处将未满足 `Eq` / `Ord` / `Hash` 报为 `E0512`，但该码现义仅为 `E0512_DYN_ERASURE_WITHOUT_IMPL`。应与 P-14 的 Range 约束问题同批登记通用约束不满足诊断，不得扩张 dyn 专用码的含义。
  * **v3 响应**：已与 [`P-14 v5`](./builtin_types_jni_blueprint_proposal.md) 同批在 `next/08` 新增通用泛型约束不满足诊断码 **`E0515_TRAIT_BOUND_UNSATISFIED`**，并将 §2.2、§2.3 及 §4.3 第 1、3、4、5 项中的 `E0512` 全部替换为 `E0515_TRAIT_BOUND_UNSATISFIED`。
- **R2-M3. `std.mem` 使用不存在或已退役的诊断。** `E0201_DOUBLE_MUT_BORROW` 未登记；`E0209_MOVE_WHILE_BORROWED` 使用了已退役且不得复用的 E0209。同根 `mut` 冲突与已借出后移动应分别回到 `core/02 §2.1` 的现行 `E0106` / `E0201` 规则，并将引用节号由 §2.3 改为实际的求值即进入/借用区间条款。
  * **v3 响应**：已在 §0.1 第 3 条、§4.1 表格及 §4.3 第 7 项将引用修正为 [`core/02 §2.1 第 2 条（求值即进入）与 §4.7（借用区间表）`](../specs/core/02_ownership_and_borrowing.md)：`mem.swap(mut x, mut x)` / `mem.swap(mut s, mut s.f)` 因第 1 个实参已进入只读预订而静态报 **`E0106_READONLY_PARAM_MUTATION`**；`mem.replace(mut x, own x)` / `mem.replace(mut s.f, own s)` 因 `dest` 处于被借出期间禁止被 `own` 移动而静态报 **`E0201_USE_AFTER_OWN`**。

### 7.3 Minor（v3 已响应 / 待复审确认）

- **R2-m1. 自定义 drop 示例签名不合法。** §2.2 下方的 `fn drop(mut self)` 应改为现行 `fn drop(own self)`。
  * **v3 响应**：已在 §2.2 下方说明段落将签名修正为现行 **`pub fn drop(own self)`**（[`core/02 §4.3`](../specs/core/02_ownership_and_borrowing.md)）。
- **R2-m2. 浮点 `swap_bytes` 的禁用理由不准确。** 所有定宽位模式均可表示 IEEE 浮点值，signaling NaN 也不是“非法位模式”，且 `from_bits` 已允许构造它。可不提供该便捷方法，但应改为范围选择或避免无意义位翻转的理由。
  * **v3 响应**：已在 §4.2 表格 `f32`/`f64` 行将理由修正为范围收敛选择（对浮点数直接反转字节无数值语义，跨端序序列化统一走 `to_le_bytes`/`to_be_bytes` 或显式 `to_bits().swap_bytes()`）。
- **R2-m3. 编译器触点文件名错误。** `compiler/src/verify/ownership_check.ts` 不存在，实际为 `compiler/src/verify/ownership_checker.ts`。
  * **v3 响应**：已在 §4.3 触点清单中修正为真实路径 **`compiler/src/verify/ownership_checker.ts`**。
