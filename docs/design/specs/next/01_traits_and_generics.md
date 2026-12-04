# 规范 · 01：Trait 契约、泛型系统与容器适配（Traits, Generics & Container Adaptation）

> **成熟度**：现行（2026-11-01 `S1.5` Stage 1 准出升格；2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：现行规范（节内标注 L0 公理 / L1 表面 / L2 性能；其中 §1.3 `delegate`、§2.1 `gc dyn` 运行时与 §4.2 `@spin if` 标 deferred 随 Stage 2/3 回归）。
> **验证状态**：誊写自旧 04 卷已过推演主干 + 按 S2 推演 PATCH 清单重写；**纸面推演与 Stage 1 编译器实现已闭环**（[`../tests/01_traits_dry_run.md`](../tests/01_traits_dry_run.md)，2026-10-22；2026-11-01 `S1.5` 全部高/中低危缺陷清零，见[缺陷销项台账](../tests/defect_ledger.md)）。
> **誊写来源**：[`../../archive/v2.0/specs/04_traits_and_generics.md`](../../archive/v2.0/specs/04_traits_and_generics.md)（182 行全量）；[`../../archive/v2.0/tests/04_05_traits_errors_effects_dry_run.md`](../../archive/v2.0/tests/04_05_traits_errors_effects_dry_run.md)（S2 推演报告）。
> **已落地 PATCH**：S2-PATCH-1（§2.1）、S2-PATCH-3（§2.1/§2.2）、S2-PATCH-4（§2.3）、S2-PATCH-5（§4.1，`Mutate` 删除已由 MVP effect 新模型消化）、S2-PATCH-6（§3.2）、S2-PATCH-9（§4 整节重写）；改写点①（effect 推导制）贯穿全卷。
> **旧卷出处映射**：本卷 §1 ← 旧 04 §1（誊写 + 改写点①）；§2 ← 旧 04 §2（S2-PATCH-1/3/4）；§3 ← 旧 04 §3（S2-PATCH-6 + L2 措辞降级）；§4 ← 旧 04 §4（S2-PATCH-5/9 整节重写）。
> **回归前置条件**：(1) MVP 准出（M0–M4）；(2) `gc dyn` / 托管容器相关条款依赖 [GC 重设计验证计划](../../../plan/backlog/gc_redesign_validation_plan.md) 阶段 1 dry-run + 阶段 2 原型实测准出；(3) 字典传递/单态化双模式的性能目标值依赖编译器 L2 后端落地后实测回填。
> **MVP 依赖**：本卷直接引用而不复制 MVP 公理层条文——[core/01 类型底座](../core/01_types.md)（特征四分法、`String ∈ SharedValue`）、[core/02 所有权与借用](../core/02_ownership_and_borrowing.md)（§2.5 接收者存储适配、§4.6 借用绑定演算、for 迭代冻结公理）、[core/04 错误与副作用](../core/04_errors_and_effects.md)（§5 effect 推导 + 边界授予）。

> **公理层落地**（2026-10-28，[落地批次](../../../plan/archive/k5_landing_batches_plan.md) B6c）：新增 §4.3 谓词封闭表（六种策略、封闭表、封闭不变式、载体登记义务与擦除入口清单），作为擦除载体上类型谓词的单一出处；§4.1 补约束不经自动脱壳满足、经类型形参约束的调用用签名契约；`ContainsGuard` 改为 `TreeOnly`。公理见 [core/00](../core/00_memory_model.md) §11（A12、A14），联合接口见 core/00 附录 D.4。
---

## 1. Trait 多态契约系统（L1 表面层；§1.4 里氏法则为 L0 公理）

### 1.1 Trait 声明、默认实现与关联类型投影（`T.Item`）

- **关联类型声明与实现绑定（Associated Types，2026-10-31 `S1.4b` 补齐 `G-16` 正文）**：
  1. **声明**：支持在 `trait` 体中声明抽象关联类型 `type Name`（可附带特征约束，如 `type Frame: Send`；文法见 [next/00 附录 A](./00_syntax_and_control_flow.md) `AssocTypeDecl`）；
  2. **实现绑定**：在 `impl Trait for Type` 块中，必须通过 `type Name = ConcreteType`（文法 `AssocTypeBinding`）为该 `trait` 声明的每个关联类型绑定具体类型（若 `Type` 自身已声明同名关联项或由空块盖章继承除外），且 `ConcreteType` 必须满足 `trait` 中声明的关联类型约束；缺失关联类型绑定或签名不匹配报 `E0511_IMPL_TRAIT_METHOD_MISSING`。`Type` 是目标模式，良构规则见 §1.5 IT-1；
  3. **点号类型投影与归一（`Self.Name` / `T.Name`，告别 `<T as Trait>::Item`）**：在 `trait` 声明及 `impl` 块内部可通过 `Self.Name` 引用关联类型，在泛型函数签名与函数体中一律通过直观的点号路径 **`T.Name`** 访问类型形参 `T` 的关联类型（支持多级投影如 `T.Iter.Item`，见 [surface/02 §7](../surface/02_modules_and_blueprint.md) 第 5 条）。当 `T` 已知为具体类型 `ConcreteT` 且存在唯一匹配 `ConcreteT` 的 `impl Trait` 实体（唯一性由 §1.5 IT-4 不相交保证）将 `Name` 绑定为 `U` 时，类型检查器将 `ConcreteT.Name`（及 `impl` 内的 `Self.Name`）自动归一（Normalize）为具体类型 `U`；若存在多个匹配 `ConcreteT` 的 `impl` 绑定同名关联类型 `Name` 产生歧义，则不归一并在声明 / 类型位报 **`E0345_TYPE_MISMATCH`**（2026-11-26 用户决策 Q1 选 A，台账 `D266`）。
- **内建标记特征 `NonView` / `Boxable: NonView`**（2026-11-22 `P-33` 落地）：
  - `NonView` 表示非视图类型（`¬IsView(T)`），为内建容器元素（`Vec<T: NonView>`、`SlotBuf<T: NonView>`、`SlotPut<T: NonView>`）的泛型定义处约束；`Boxable: NonView` 表示可直接作为引用构造器内层载荷的类型（`¬IsView(T) ∧ ¬IsRefCtor(T) ∧ ¬IsNullable(T)`），经约束闭包自动蕴含 `NonView`；
  - `Send`、`Sync`、`SharedValue`、`TrivialCopy` 均在 `marker.jni` 中声明超特征 `: NonView`（`G-32` 以 `core/02 §1` 为准，视图不属于 `TrivialCopy`），经约束闭包自动满足 `NonView`；
  - 全部 7 项内建自动标记（`NonView` / `Boxable` / `TrivialCopy` / `SharedValue` / `UniqueMove` / `Send` / `Sync`）均由编译器自动结构归纳，用户手写 `impl` 报 **`E0513_ORPHAN_IMPL`**，不可用作 `dyn` 特征对象（报 **`E0343_TYPE_SET_IN_VALUE_POSITION`**）；
  - **用户 `trait` 的受控标记超 trait 例外（`P-33` Q7-B′）**：允许用户 `trait` 声明以 `NonView` / `Boxable`（及 `+` 组合）作为超 trait（如 `trait Rep: NonView { fn all(self) -> Vec<Self> }`），使 `Self` 在签名与默认方法体及 `<T: Rep>` 调用方经约束闭包自动获得对应标记；`impl Rep for X` 处校验 `X` 满足声明的标记超 trait（违者报 **`E0515`**）；`:` 右侧出现用户 trait、协议 trait（如 `Eq`）、其他未放开标记（如 `Send`）或约束别名仍报 **`E0105`**。
- **内建标记特征 `Send` / `Sync`**（2026-10-25）：可写在约束位置（`<T: Send>`、`type Frame: Send`），由编译器按 [next/02 §5.1](./02_concurrency_and_fiber.md) 判定表推导（超特征 `: NonView`）；用户不能为类型实现或否定它们（手写 `impl` 报 `E0513_ORPHAN_IMPL`）。
- **内建标记特征 `TrivialCopy` / `SharedValue` / `UniqueMove`**（2026-10-26，[收口裁定单](../../../plan/archive/memory_closure_decisions.md) K1）：可写在约束位置（`<T: TrivialCopy>`、`<T: SharedValue>`、`<T: UniqueMove>`），由编译器按 §4.1 推导（`TrivialCopy` 与 `SharedValue` 具超特征 `: NonView`）；用户不能实现或否定（手写 `impl` 报 `E0513_ORPHAN_IMPL`）。声明后，泛型定义处按该特征判定所有权操作（§4.1 “抽象形参判定层级”）。
- **包级孤儿规则与内建属主（Package-Level Coherence & `<builtin>`，2026-10-31 `S1.4c-1` / `P-14`）**：
  1. **跨包 `impl Trait for Type`**：必须定义在 **`Trait` 所属的包（Package）** 或 **`Type` 所属的包** 内部，既不在 `Trait` 所属包也不在 `Type` 所属包声明时报 **`E0513_ORPHAN_IMPL`**；
  2. **语言内建类型与特征属主（`ownerPkg = "<builtin>"`，[`next/10`](./10_builtins_registry.md)）**：用户包对非本包名义类型（含内建名义类型 `Vec<T>`、`String`、`SlotBuf<T>`、`SlotPut<T>`、`Range<T>`、`RangeInclusive<T>`、`Ordering`、`AnyError`、`BoundsError`、`CastError`、`StrError`）编写固有 `impl`、或手动 `impl` 全部 7 项自动标记特征（`NonView`/`Boxable`/`TrivialCopy`/`SharedValue`/`UniqueMove`/`Send`/`Sync`）或为内建类型实现内建特征（`impl BuiltinTrait for BuiltinType`）时，均报 **`E0513_ORPHAN_IMPL`**；对关键字原语或切片（`i64`、`str`、`[]T`）写固有 `impl` 在语法解析阶段直接报 **`E0105_PARSE_ERROR`**；
  3. **允许为内建类型实现本包自定义 `Trait`**：当 `MyTrait` 声明于当前用户包时，`impl MyTrait for Vec<i64>`、`impl MyTrait for i64` 满足孤儿规则（`Trait` 属于本包），合法放行；
  4. **泛型定义处与实例化点的 Trait / 自动标记约束校验（`E0515_TRAIT_BOUND_UNSATISFIED`）**：在泛型定义处（容器元素位要求 `NonView`、引用构造器直接内层要求 `Boxable`）、泛型函数/类型实例化点（含全语言全部泛型类型形参默认隐式约束 **`¬IsExclusiveView`**：`mut []T`、`mut dyn Trait` 及含其的元组/可空/结果在显式尖括号与隐式推断下均不得作泛型类型实参，违者一律报 `E0515`，关闭 `D370`；`fn(mut []T)` 函数类型形参不受限；`P-38` Q10，2026-12-04）、用户 trait 标记超 trait 的 `impl` 处或受约束内建构造（如 `Range<T>` / `RangeInclusive<T>` 的 `T: Ord`）处，若类型不满足所需的 Trait 或自动标记约束（`T: Bound`），报 **`E0515_TRAIT_BOUND_UNSATISFIED`**。协议/用户 trait 的满足性按实例判定（§1.5 IT-2）；内建自动标记按编译器结构归纳谓词判定。
  5. **切片扩展 Trait 回退规则（`P-38` Q6，2026-12-04）**：`impl Ext for mut []T` 与 `impl Ext for []T` 键位独立、互不重叠；在 `mut []T` 接收者上分派扩展 Trait 方法时，`impl Ext for mut []T` 优先，无专属实现时**仅允许回退 `impl Ext for []T` 的只读 `self` 方法**（`mut []T ⪯ []T`），**`mut self` 重绑头方法绝不回退**。

```jenny
pub trait Codec {
    type Frame: Send // 关联类型声明

    fn encode(self, frame: Self.Frame) -> heap Buffer ! CodecError
    fn decode(self, raw: []u8) -> Self.Frame ! CodecError

    // 默认方法实现（v2.0 显式 mut self，严禁 &self / &mut self）
    fn reset(mut self) {
        // default no-op
    }
}

// 泛型函数中直接通过 C.Frame 直观访问关联类型（默认只读借用）！
pub fn transcode_one<C: Codec>(codec: C, input: []u8) -> heap Buffer ! CodecError {
    val frame: C.Frame = codec.decode(input)?
    return codec.encode(frame)
}
```

**接收者与参数三态**：trait 方法签名与本卷全部示例遵守 MVP 参数三态铁律——默认只读借用（无 `&T`）、`mut` 原地修改、`own` 所有权移交；接收者只标意图、不标存储域（方法只挂在值类型 `T` 上，调用点自动脱壳一层的完整规则见 [core/02 §2.5](../core/02_ownership_and_borrowing.md)，回归时零新增语法）。

#### 1.1.1 Trait 约束别名（`BoundAlias`，2026-11-20 `P-32` 落地）

用户代码不开放一般超 trait（P-31 `#18`，仅 `P-33` Q7-B′ 放开内建标记 `NonView` / `Boxable`；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地，增补 `ArenaStorable`）；为避免在多个泛型签名中重复书写长约束组合（如 `NonView + Eq + Hash`、`Boxable + ArenaStorable`、`Int + Hash`），`type` 声明支持 **Trait 约束别名（`BoundAlias`）**：

1. **合法展开位置（共 8 类）**：① 泛型函数/方法/trait 方法形参约束；② 泛型 `struct` 形参约束；③ 泛型 `enum` 形参约束；④ `impl` 形参约束；⑤ 泛型 `trait` 形参约束；⑥ 泛型**值类型别名**形参约束；⑦ `trait` 关联类型约束（`AssocTypeDecl`）；⑧ 另一条 `type` 约束别名的右侧。`|` 类型并集分支内禁止出现约束别名或 trait（报 **`E0343`**）。
2. **展开算法与循环检测**：约束别名按依赖图递归展开为规范形 `(candSet, traitSet)`（保留完整 `TypeName` 的声明身份键与 `segArgs`，不丢泛型实参；统一做内建超 trait 闭包与用户 trait 标记超 trait 传递闭包，含 `Ord: Eq`、`ArenaStorable: TrivialCopy`、`Boxable`/`Send`/`Sync`/`SharedValue`/`TrivialCopy: NonView` 与用户 `trait Tr: NonView/Boxable/ArenaStorable`；幂等、交换、按声明身份键确定性排序）；直接/间接/跨类循环引用报 **`E0342_CYCLIC_TYPE_OR_CONST`**。
3. **允许与禁止的成员**：允许用户 trait、内建协议 trait（`Eq`/`Ord`/`Hash`/`Default`/`Clone`）、内建标记 trait（`NonView`/`Boxable`/`ArenaStorable`/`TrivialCopy`/`SharedValue`/`UniqueMove`/`Send`/`Sync`，透传至借用与谓词子系统；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）、类型集别名（求交并按 trait 逐候选过滤）、已写全实参的泛型 trait；禁止未给实参的裸泛型 trait（报 **`E0346`**）、具体值类型或 `ValueTypeAlias` 参与 `+`（报 **`E0343`**）。
4. **单成员合法（#3A）与禁类型形参（#4A）**：单目标指向 trait 或另一约束别名（如 `type E = Eq`、`type Key = EH`）合法，归类为 `BoundAlias`；凡归类为 `BoundAlias` 的声明不得带 `<泛型形参>`（声明处报 **`E0343`**），普通泛型值类型别名的形参可受无参约束别名约束。
5. **混写规则（#2B / `D225`）**：约束位与 `type` 右侧同口径允许 `TypeUnionBound + TraitBounds`（`|` 紧于 `+`，先并集再按 trait 过滤），禁止反向混写 `Tr + A | B` 与非 `TypePath` 接 `+`（报 **`E0105`**）。
6. **禁止位置（#5A）**：约束别名（含单成员）用于值类型位置（形参、返回、字段、`val`/`var`、`Vec<EH>`、数组/切片/可空/元组/引用内层、`as`/`try_as`、构造头、错误通道、关联宿主）、特征对象位置（`dyn EH` / `heap dyn EH`）、编译期类型查询（`sizeof`/`alignof`/`typeid`，不级联 `E0340`）、固有 `impl`、trait `impl` 的 `for` 目标及 `delegate` 目标，一律报 **`E0343`**；作为 `impl` 的 trait 目标（`impl EH for S`、`impl E for S`）报 **`E0511`**（不叠报 `E0343`；类型集别名 `impl Int for S` 维持 `E0343`）。
7. **声明处空集（#6A）**：约束别名展开后 `candSet` 经求交与 trait 过滤为空（如 `SignedInt + UnsignedInt`、`Float + Eq`）时，在 `type` 声明处即报 **`E0515`**（使用处不重复级联）；别名本身非空而在泛型形参处叠加后为空的，在泛型形参处报 **`E0515`**。
8. **模块与可见性（#7B）**：三级可见性与导入/重导出同其他 `type` 声明，跨模块同名异源按声明身份键区分；配对模块靠 `.jni` 天然隔离（私有成员报 `E0347`），不为约束别名单开可见性特例。
9. **诊断显示（#9A）**：实例化不满足（`E0515`）、定义处缺方法/算符（`E0339`）、空集（`E0515`）与禁止位置（`E0343`/`E0511`）同时指明具体缺失/违例的约束与来源别名及其展开形。

### 1.2 自动合成基础能力（免 `@derive` 样板）、全语言运算符分类与 `@operator` 注解（2026-10-31 `S1.4c-2` / `P-15` & `S1.4c-3` / `P-03`）

站在 Token 经济学（消灭无脑样板代码）视角下，Jenny 彻底废除传统语言中满屏的 `@derive(Eq, PartialEq, Hash, Debug, Clone)` 噪音，并将全语言 [14 级运算符](./00_syntax_and_control_flow.md) 统一收口于四类确定性机制：

1. **全语言 14 级运算符的四类划分**：
   - **第一类：语言结构、类型查询与控制流算符（严禁任何形式重载）**：`.`、`()`、`?.`、`?`、`catch`、`.as<T>()`、`.try_as<T>()`、`sizeof<T>()`、`alignof<T>()`、`typeid<T>()`、`.await`、`own`、`new`、`..`、`..=`、`is`、`!`、`&&`、`||`、`??`、`|>`、`=`；
   - **第二类：相等与全序比较算符（由内建 `Eq` / `Ord` 契约统一驱动，废除幽灵记号 `<=>`）**：`==`、`!=`、`<`、`<=`、`>`、`>=`；
   - **第三类：算术、位运算与移位算符（支持 `@operator` 白名单重载）**：一元 `-`/`~`、二元 `*`/`/`/`%`/`+`/`-`/`<<`/`>>`/`&`/`^`/`|`（`String + String` 为内建字符串拼接，切片 `[]T` 不支持 `+` 拼接）；
   - **第四类：容器下标与复合赋值（受控 `@operator` 与确定性脱糖）**：`c[i]` 绑定 `@operator("[]")`、`c[i] = v` 绑定 `@operator("[]=")`、`lv op= rhs`（`op` $\in \{+, -, *, /, \%\}$）禁止单独重载，仅对默认只读 `self` 的二元 `@operator("op")` 按 [core/02 §3.1 第 7 条](../core/02_ownership_and_borrowing.md) 单位置受控求值与“先写入新值、后析构旧临时”协议确定性脱糖（对 `own self` 二元算符调用 `lv op= rhs` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**）。
2. **`Eq` / `Ord` / `Hash` / `Default` / `Clone` 全类型支持与结构化自动合成矩阵（Zero-Boilerplate Synthesis）**：
   - **单一真值源与超特征边界（2026-11-19 `P-31` 落地；2026-11-22 `P-33` 扩充；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）：** 内建特征签名归属 `builtin`，全部内建类型的 Trait 实现（含条件约束）与内建运算符以 `library/builtin/*.jni` 为唯一真值源（汇总见 [next/10](./10_builtins_registry.md)）：`Eq`（`pub fn eq(self, other: Self) -> bool`）、`Ord: Eq`（`pub fn cmp(self, other: Self) -> Ordering`）、`Hash`（`pub fn hash(self) -> u64`）、`Default`（`pub fn default() -> Self`）、`Clone`（`pub fn clone(self) -> Self`），以及自动标记 `NonView`、`Boxable: NonView`、`ArenaStorable: TrivialCopy`、`TrivialCopy: NonView`、`SharedValue: NonView`、`UniqueMove`、`Send: NonView`、`Sync: NonView`；用户代码不开放一般 trait 继承（P-31 `#18`），仅放开内建标记 `NonView` / `Boxable` / `ArenaStorable` 作用户 trait 超 trait（P-33 Q7-B′ / §9），其余组合约束用 `+` 或约束别名；
   - **各类型类别的 `Eq` / `Ord` / `Hash` 满足与自动合成规则**：
     - **10 个整数标量 `I` / `U`、`bool`、`char`**：内建满足 `Eq`、`Ord`（`false < true`；`char` 按 Unicode 码点）、`Hash`（64 位整数混合）；
     - **内建枚举 `Ordering`、`FaultCode` 与 `SlotPut<T>`（`P-31` `#6A`/`#11A`）**：`Ordering` 内建满足 `Eq`、`Ord`（`Less < Equal < Greater`）、`Hash`、`Clone`；`FaultCode` 内建满足 `Eq`、`Hash`、`Clone`；`SlotPut<T>` 条件满足 `Eq`（`T: Eq`）、`Hash`（`T: Eq + Hash`）、`Clone`（`T: Clone`）；Tier-1 无载荷内建 `error`（`BoundsError`/`CastError`/`StrError`/`HandleError`）按 `D73` 不满足 `Eq`/`Ord`/`Hash`，按 `TrivialCopy` 满足 `Clone`；
     - **字符串族 `literal`、`str`、`String`**：内建满足 `Eq`（UTF-8 字节序列相等）、`Ord`（UTF-8 字节字典序）、`Hash`（先对 UTF-8 字节序列算非零 32 位 FNV-1a `h32: u32`，再无符号零扩展 `h32.as<u64>()`，跨三种形态 100% 恒等，见 [core/01 §3.1/§3.2](../core/01_types.md)）；
     - **浮点数 `f32`、`f64`**：**不实现 `Eq`、`Ord`、`Hash`**（防止 `NaN != NaN` 破坏哈希键自反性与有序容器全序不变量；直接传入 `<T: Eq>` / `<T: Ord>` / `<T: Hash>` 静态报 **`E0515_TRAIT_BOUND_UNSATISFIED`**；表达式层仍支持 IEEE 754 `==`/`!=`/`<`/`<=`/`>`/`>=`，全序比较用 `.total_cmp()`，位模式用 `.to_bits()`）；
     - **定长数组 `[N]T`、只读切片 `[]T`、匿名元组 `(T0, T1, ...)`**：条件内建满足 `Eq` / `Ord`（字典序）/ `Hash`（先混入长度再按元素顺序折叠），当且仅当元素或各分量类型递归满足对应契约；**独占可变切片 `mut []T` 不声明满足泛型 `Eq`/`Ord`/`Hash`**（与 `mut dyn` 及泛型实参禁令 `¬IsExclusiveView` 一致，直接对两个 `mut []T` 做 `==`/`!=` 经单向只读降级 `mut []T ⪯ []T` 比较，`P-38` Q10）；元组按分量归纳满足 `Eq` / `Ord` / `Hash` / `Default` / `Clone` 为正式语言规则，**不设分量个数上限**（仅要求个数 `>= 2`，`P-29` 附录 E 第 1、3 项，2026-11-23 拍板，`T12` 转正、`D153` 关闭；第一步不为 `Tuple<...T>` 开放方法调用，`t.eq(u)` 报 `E0339`）；
     - **可空类型 `T?`**（2026-11-16 台账 `D142`，用户裁定；判空本身仍按 [core/01 §6](../core/01_types.md) 第 3a 条）：
       - **`Eq`：** `T: Eq` 时 `T?` 满足 `Eq`（`T` 不满足时 `T?` 也不满足，`F? == F` 与 `F == F` 同报 `E0339`）。`null == null` 为真；`null` 与非空值不等；两边都非空时按 `T` 的 `Eq` 比内层。`T?` 与 `T` 混写（`x: S? == y: S`）时，把 `T` 一侧当作非空的 `T?`；判等**不窄化**（`x: S? = null` 时 `x == y` 为假、`x != y` 为真，且比较之后 `x` 仍是 `S?`，同 [core/02](../core/02_ownership_and_borrowing.md) `P20-R10`）；
       - **`Ord`：** `T?` **一律不满足**，即使 `T: Ord`（`null` 没有天然的排位）：`S? < S`、`E? < E`、`i64? < i64` 报 `E0339`，`i64?` 作 `<K: Ord>` 实参报 `E0515`；需要比较时先判空（`x != null`、`is some(v)`）再比内层；
       - **`Hash`：** `T: Hash` 时 `T?` 满足 `Hash`（可作哈希表的键）。`null` 的哈希恒为 `0xffffffff`（现行 `Hash` 返回 `u64`，即 `0x00000000ffffffff`）；非空值的哈希**直接取内层 `T.hash()`、不混标签**——同一个值当作 `T` 或当作非空的 `T?` 哈希相同，与上面混写判等一致。`0xffffffff` 可能与内层的某个合法哈希值相同（例如 `h32` 恰为 `0xffffffff` 的字符串），只多一次 `==`，不影响正确性；`T` 不满足 `Hash` 时 `T?` 也不满足（`F?` 作 `<K: Hash>` 实参报 `E0515`）；
     - **区间 `Range<T>`、`RangeInclusive<T>`**：当 `T: Eq` 时条件满足 `Eq`，当 `T: Hash` 时条件满足 `Hash`；**不自动实现 `Ord`**（区间无天然全序）；
     - **用户名义 `struct S<T1..Tn>` 与 `enum E<T1..Tn>`**：
       - **条件自动合成 `Eq` 与 `Hash`**：当且仅当未显式覆写对应特征、无自定义 `pub fn drop(own self)` 析构钩子、且实例化后全体字段或全体变体载荷字段递归满足 `Eq`（对 `Hash` 要求满足 `Eq + Hash`）时，编译器自动合成；泛型名义类型无需在定义处写 `<T: Eq>`，在实例化点按实例化后的字段类型条件归纳判定。**按实例判定（§1.5 IT-8）**：对 `H` 的任一实例显式写了 `impl Eq for H<…>`（或 `@operator("==")`），`H` 的全部实例即不再自动合成 `Eq`、`Hash`；
       - **`struct` 合成算法**：严格按**字段声明顺序**依次短路比较 `self.f1 == other.f1 && ...`（空结构体恒为 `true`），或以 64 位 FNV-1a 基态按字段声明顺序依次混入 `self.fi.hash()`；
       - **`enum` 合成算法**：`Eq` **先比较活跃变体判别标签 `self.tag == other.tag`**，不同立即返回 `false`，相同再按声明顺序比较该变体的载荷字段；`Hash` **先将活跃变体判别标签 `tag: u32` 混入哈希状态**，再按声明顺序混入该变体的载荷字段（保证同载荷不同变体如 `E.A(1)` 与 `E.B(1)` 不相等且不发生必然哈希碰撞）；
       - **名义 `struct`/`enum` 不自动合成 `Ord`**：领域类型无唯一天然全序，需排序或用于 `<`/`<=`/`>`/`>=` 时由用户显式编写 `impl Ord for T`；
     - **主柄 `handle(own) T`、独占容器与堆盒（`heap T`、`Vec<T>`、`SlotBuf<T>`、具名 `error` / `AnyError`），以及栈借用胖指针 `dyn Trait` / `mut dyn Trait`**：**严禁自动合成 `Eq`、`Ord` 或 `Hash`**（`dyn` 的 `==` / `!=` / 有序比较报 **`E0339`**，要比较写方法返回值，如 `a.id() == b.id()`；按 P-07 附录 B.6 指针 `==` 总则，用户 2026-11-18 裁定，台账 `D174`；主柄是唯一所有者，主柄与弱柄判等写 `owner.weak() == w`；直接作 `<T: Eq>` / `<T: Hash>` 实参报 **`E0515_TRAIT_BOUND_UNSATISFIED`**）；
     - **托管强引用族 `gc T`（及 `gc? T`）、`gc dyn Trait`、`gc fn(...)`**（【vNext】，P-07 附录 B.6，2026-11-27 Wave 2 `Q4` 拍板）：**内建满足 `Eq + Hash`、严禁 `Ord`**（托管对象地址终身恒定，指针身份稳定）。`==` / `!=` / `.eq()` 按底层托管对象指针身份比较（`gc dyn` / `gc fn` 比较对象指针身份），`hash()` 按底层地址散列；与内层值 `T` 混写 `==` / `!=` 报 **`E0345`**（提示按内容比较写 `*a == *b`）；用于有序比较或 `<K: Ord>` 报 `E0339` / `E0515`；可参与外层无钩子 `struct` / `enum` 的自动 `Eq + Hash` 合成；
     - **弱柄 `handle T` 与托管弱引用 `gc(weak) T`**（P-20 §6.2，2026-11-02 / 2026-11-11 拍板；`gc(weak) T` 于 2026-11-27 Wave 2 `Q4` 方案 A2 / `Q5` 拍板对齐）：**内建满足 `Eq`**（支持 `==`、`!=`、`.eq()`，可参与外层 `struct` / `enum` 的自动 `Eq` 合成），**不满足 `Ord` 与 `Hash`**。判等语义：`w1 == w2` 先按 C15（[next/05 §1.2](./05_handle_and_runtime_borrow.md) / [next/03 §5.1](./03_gc_and_managed_heap.md)）分别校验并规范化两个操作数，再比较 `{ idx, gen }`（或 `{ entry_idx, gen }`）——空值与已失效弱引用之间恒得 `true`，两个有效弱引用当且仅当表项下标与代际号都相同时得 `true`。`Hash` 与 `Ord` 仍禁止，防止失效等价为 `null` 后破坏哈希键与有序容器的不变量，并纳入下方单调跳变受控例外；
      - **指针 `==` 总则**（2026-11-17 用户定，[P-07 附录 B.6](../../archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)；P-28 落地显式解引用 `*`）：存储 / 引用构造器类型的 `==` / `!=` 与有序比较**只比较指针**，比较内容必须显式解引用（[core/02 §2.3.1](../core/02_ownership_and_borrowing.md)）——`heap T` 报 **`E0216`**，修复建议写 `*a == *b`；guard `borrow T` / `borrow(mut) T` 报 **`E0339`**，提示写 `*g == *h`（台账 `D168`）；主柄 `handle(own) T` 报 `E0339`，提示 `a.weak() == b.weak()`；弱柄 `handle T`、`gc(weak) T` 与 `arena` 族维持 C15 规范化身份 `Eq`；`gc T` / `gc dyn` / `gc fn` 维持指针身份 `Eq + Hash`；栈 `dyn` 见上文；
      - **`arena` 族指针身份判等**（`P-07 §3.3`，2026-11-22 合入；`P-35`，2026-11-24 拍板，`S2.3-1b` 移除品牌）：`arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T` 的 `p == t` 统一按 C15 规范化（空与失效视同 `null`）只比较胖指针身份（`{ idx, gen, obj }` 或 `{ idx, gen, ptr, len }`，**`arena str` 不开特例**，绝不读 Arena 块内存）：满足 **`Eq`**、**禁 `Hash` 与 `Ord`**（作 `<K: Hash>`/`<K: Ord>` 报 `E0515`；外层无钩子 `struct`/`enum` 仍可自动合成 `Eq` 并继承下方单调跳变例外）；与值类型 `T` / `str` / 字面量 / `[]T` 混写 `==`/`!=` 报 **`E0345`**（提示写 `p.get()? == "x"` 或 `*p == "x"`）；按内容比较统一写 `p.get()? == t.get()?` 或 `*p == *t`。
   - **自定义覆写的成组一致性铁律（Group Override Coherence）**：
     - **相等比较桥接**：在 `impl T` 中编写 `@operator("==") pub fn eq(self, other: T) -> bool` 与显式编写 `impl Eq for T` 语义完全等价（经 `trait` 默认体织入的 `@operator("==")` 同样等价，第 3 条）（自动登记 `T: Eq` 满足性，`a != b` 恒脱糖为 `!(a == b)`；二者在同一包内互斥，重复声明报 **`E0317_DUPLICATE_NAME`**）；
     - **规则 1（显式覆写 `Eq` 自动关闭自动 `Hash`）**：若用户为名义类型 `T` 显式编写了 `impl Eq for T`（或 `@operator("==")`，含经 `trait` 默认体织入的 `@operator("==")`），编译器**停止为 `T` 自动合成 `Hash`**；若需 `T: Hash`，必须同时显式编写 `impl Hash for T`（否则传入 `<K: Hash>` 上下文报 **`E0515_TRAIT_BOUND_UNSATISFIED`**）；
     - **规则 2（显式覆写 `Hash` 或 `Ord` 必须显式配对 `Eq`）**：若用户为名义类型 `T` 显式编写了 `impl Hash for T` 或 `impl Ord for T`，则**必须同时在同一包内显式提供 `impl Eq for T`（或 `@operator("==")`）**；严禁手写 `Hash`/`Ord` 却混用编译器自动合成的全字段 `Eq`，违者静态报 **`E0511_IMPL_TRAIT_METHOD_MISSING`**。**按实例判定（§1.5 IT-8）**：`impl Ord for W<i64>` 要求存在目标模式能匹配 `W<i64>` 的显式 `Eq` 提供者。
   - **三大数学契约义务**：自动合成实现在构造上恒满足，用户显式手写时作为契约与 `fuzz.ts` 属性测试检验义务：① `Eq` 等价关系（自反、对称、传递）——**受控例外为弱柄 `handle T`、托管弱引用 `gc(weak) T`（2026-11-27 Wave 2 `Q4` A2）与 `arena` 族（`arena T`、`arena(mut) T`、`arena []T`、`arena(mut) []T`、`arena str`；`P-07 §3.3`，2026-11-22 合入；`P-35` 移除品牌）的 `Eq`**：它们的等价关系只在同一时刻成立，两个不等的有效弱柄、托管弱引用或 arena 指针在各自失效后变为相等，这种跳变单调，只从 `false` 变为 `true`；自动合成的 `Eq`（含外层 `struct` / `enum` 对含此类字段的合成）继承这一例外，依赖“元素两两不等”的线性结构不得假设它长期成立；② `Ord` 严格全序且 `(x.cmp(y) is Ordering.Equal) ⇔ (x == y)`；③ `Hash` 同余公理 `(x == y) ⇒ (x.hash() == y.hash())`。
   - **`Default` 与 `Clone` 内建特征完整语义规则（2026-11-01 `P-17 v9` §2.6；2026-11-19 `P-31` 补齐，以 `library/builtin/*.jni` 为唯一真值源）**：
     - **`Default`（`pub fn default() -> Self`）**：10 个定宽整数与 `isize`/`usize`（`0`）、`f32`/`f64`（`0.0`）、`bool`（`false`）、`char`（`'\0'`）、`String`/`str`/`literal`（空串 `""`）、`T?`（`null`）、`handle T`（弱柄 `null`，`P-31` `#12A`）、`gc(weak) T`（托管弱引用 `null`，`entry_idx = u32::MAX`，2026-11-27 Wave 2 `Q5`）、`[N]T`（当 `T: Default` 时生成 $N$ 个 `T.default()`）、`(T1, ..., Tn)`（当各元素满足 `Default` 时）以及 `Vec<T>`（空容器 `Vec.new()`）内建自动满足；借用切片 `[]T`（`#9A`）、非空独占/托管指针 `heap T`、`handle(own) T`、`borrow T`、`borrow(mut) T`、`gc T`、`arena T`、`shared(mode) T` 与 `SlotBuf<T>` 不自动满足 `Default`；用户 `struct` 可显式 `impl Default for MyStruct`；
     - **`Clone`（`pub fn clone(self) -> Self`）**：所有满足 `TrivialCopy` 的类型（标量、`literal`、`Ordering`、`FaultCode`、Tier-1 无载荷内建 `error`、弱柄 `handle T`、托管弱引用 `gc(weak) T`，按位浅拷贝）、满足 `SharedValue` 的类型（`String`、`gc T`、`shared(mode) T`，递增引用计数或复制句柄；对 `gc T`，`g.clone()` 只 `retain` 返回 `gc T`，深拷贝内层 `T` 写 `(*g).clone()`，Wave 2 `Q6`）、`Vec<T>`（当 `T: Clone` 时分配新缓冲区并逐元素 `.clone()` 深拷贝）、`heap T`（当 `T: Clone` 时深拷贝盒内值并分配新堆盒，`P-31` `#7A`）、`Range<T>` / `RangeInclusive<T>`（当 `T: Clone` 时，`#10A`）、`SlotPut<T>`（当 `T: Clone` 时，`#6A`）以及 `T?`、`T ! E`、`[N]T`、`(T1, ..., Tn)`（内部元素满足 `Clone` 时递归满足）内建满足；**借用视图 `[]T` 与 `str` 不提供 `Clone`**（`#9A`）；`UniqueMove` 类型严禁隐式按位复制（`E0211`），须显式调用 `x.clone()` 执行深拷贝。
3. **`@operator("...")` 14 项白名单、签名良构与包级唯一性**：
   - 避免将算符拆碎成二十多个单方法 Trait。`@operator` 仅允许附着在 `impl` 块或 `trait` 块内的 `FnDecl` 上：`trait` 中带默认体的 `@operator` 成员与普通默认方法一样，经 `impl Trait for τ` 织入后作为 `τ` 的算符提供者（提供者次序与重叠判定按 §1.5 IT-4），不带体的作为约束 `T: Trait` 下可用的算符（§3.3）（2026-11-18 用户裁定 `R6`，台账 `D186`）；**`impl Trait for τ` 中的方法实现该 trait 里带 `@operator` 的成员时，算符属性随 trait 声明、impl 不必重写，该方法自动成为 `τ` 的算符提供者；impl 写了同一个 `@operator` 也可以，写了与 trait 声明不同的算符属于签名形态违例，报 `E0112`（2026-11-18 用户裁定，台账 `D192`）**；参数必须属于以下 **14 个合法算符字符串字面量**之一（非法位置、非白名单字符串或签名形态违例统一报 **`E0112_UNKNOWN_ATTRIBUTE`**；对未定义对应算符的类型使用运算符报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**）：
     - **二元算术/位运算**（`"+"`, `"-"`, `"*"`, `"/"`, `"%"`, `"&"`, `"|"`, `"^"`, `"<<"`, `">>"`）：恰好 2 个形参 `(self, rhs: Rhs)` 或 `(own self, rhs: Rhs)`（严禁 `mut self`），返回非 `void` 且无 `! E` 错误通道；
     - **一元前缀**（`"-"` 单参, `"~"`）：恰好 1 个形参 `(self)` 或 `(own self)`（严禁 `mut self`），返回非 `void` 且无 `! E`；
     - **相等比较**（`"=="`）：恰好 2 个形参 `(self, other: Self)`，返回 `bool` 且无 `! E`（禁止单独重载 `"!="`）；
     - **下标读取**（`"[]"`）：恰好 2 个形参 `(self, idx: Idx)`，返回类型 `Elem` 必须满足 `(TrivialCopy(Elem) ∨ SharedValue(Elem)) ∨ IsView(Elem)` 且无 `! E`（严禁返回 `UniqueMove`）；当 `IsView(Elem)` 时完全纳入 [core/03 §3.3](../core/03_views_and_origin.md) 的 `FlowContract` + `FlowImpl` 溯源检查（`TrivialCopy` 接收者返回借用局部副本的切片报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**）；
     - **下标写入**（`"[]="`）：恰好 3 个形参 `(mut self, idx: Idx, val: Val)`，返回 `void` 且无 `! E`。
   - **包级全局唯一性（`E0317_DUPLICATE_NAME`）**：同一 `(算符字面量, 形参个数)` 在全包所有 `impl` 块中，若两个 `impl` 的目标模式可合一（§1.5 IT-4(c)，即"同一目标类型"按可合一解释）则至多只能声明一次（不支持按不同 `Rhs` 类型做多态重载），重复声明报 **`E0317_DUPLICATE_NAME`**。
   - **按方法名调用与内建差异（`D227` / P-31 `#19`）**：带 `@operator` 的方法同时是普通方法，可按方法名调用；内建算符函数没有方法名（P-31 #19）。

```jenny
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Vec3 {
    @operator("+")
    pub fn add(self, rhs: Vec3) -> Vec3 {
        return Vec3 { x: self.x + rhs.x, y: self.y + rhs.y, z: self.z + rhs.z }
    }

    @operator("*")
    pub fn scale(self, factor: f64) -> Vec3 {
        return Vec3 { x: self.x * factor, y: self.y * factor, z: self.z * factor }
    }
}
```

### 1.3 零样板组合复用：`delegate` 自动委托与 Trait Mixins

为了在放弃传统类继承（`class extends`）的同时，避免"组合模式"产生海量无意义的样板转发方法（防止浪费 AI Token 与污染上下文）：

1. **`delegate` 结构体字段委托**：
   - 支持在 `struct` 内部或 `impl` 块中声明 **`delegate <TraitName> to self.<field>`**；
   - 编译器自动为外层结构体生成该 `Trait` 全部方法的内联转发实现（设计目标：零开销，待实测）；若外层结构体需要覆写（Override）其中某几个特定方法，只需在 `impl <TraitName> for OuterStruct` 中单独写出需定制的方法即可；
   - 委托目标字段经方法接收者自动脱壳一层调用（core/02 §2.5），字段为 `heap T` / `gc T` 时无需额外语法。
2. **高密度 Trait 默认方法织入（Trait Mixins）**：
   - 标准库广泛采用 Mixin 模式设计 Trait（如只实现 1 个底层原语方法，自动继承数十个派生组合算子）。

```jenny
pub struct InstrumentedStore {
    engine: heap RocksDbEngine,
    metrics: gc MetricsCollector,

    // 一行代码将 StorageEngine 的 15 个方法全部委托给 self.engine，仅覆写 put 方法！
    delegate StorageEngine to self.engine
}

impl StorageEngine for InstrumentedStore {
    // 仅定制需要埋点的 put 方法，其余 14 个方法由 delegate 自动合成
    pub fn put(mut self, key: str, value: []u8) -> void ! StoreError {
        self.metrics.increment("store.put")
        return self.engine.put(key, value)
    }
}
```

> [^1] **原设计**：旧 04 卷本例 `put` 签名携带 `effects [IO]` 声明子句。**改写理由**：MVP core/04 §5 已裁定 effect 全量推导制（2026-10-21），函数签名不再书写 `effects [...]` 子句——`IO` 由编译器沿调用图推导，并受实现方模块 `allow_effects` 授予边界校验（`E0204`）。

### 1.4 拒绝隐式鸭子类型、空块契约盖章与里氏契约子类型法则（L0）

Jenny **严禁 Go 式的"纯隐式结构化接口匹配（Structural Duck Typing）"**，所有 Trait 绑定必须通过显式 `impl Trait for Type` 声明，原因与配套机制如下：

1. **为什么严禁隐式鸭子类型？**
   - 在 Jenny 中，`Trait` 并非单纯的"方法名签名表"，而是携带 **effect 效果上限**（§1.4.3 法则一，经模块边界授予表达）与 **`requires` / `ensures` 霍尔逻辑公理** 的形式化契约；同名方法（如 `Canvas.draw()` vs `Weapon.draw()`）语义可能截然相反。
   - 纯隐式匹配会导致 AI 在阅读 `struct` 定义时无法获知其契约集合，且当重构修改某个方法签名时，极易引发远端动态类型探测（如 Go 的 `v, ok := x.(Flusher)`）在运行期**静默退化**而不报编译错误。
2. **零样板"事后空块盖章"（Empty-Block Stamp `impl Trait for Type {}`）**：
   - 若结构体 `Type` 自身已有的方法在名称与签名上已完全覆盖 `Trait` 的要求（例如事后为已有结构体适配新接口），无需重复书写转发方法体，只需在 `.jni` / `.jn` 中书写一行 **`impl Trait for Type {}`** 即可完成显式契约盖章，兼具 Go 的事后解耦便利与编译期静态校验。
3. **里氏契约子类型检验（Liskov Substitution Principle Verification）**：
   - 当声明 `impl Trait for Type` 时，编译器在定义处强制执行三项形式化兼容校验：
     - **推导集子集律（Effect Subtyping，违例报 `E0506`）**[^2]：实现方法 `m_impl` 的编译期推导效果集（经 `mask [...]` 消解后）必须是 trait 方法 `m_trait` **效果上限** $\varepsilon_{\max}$ 的子集：
       $$\varepsilon_{\text{infer}}(m_{\text{impl}}) \setminus \mu_{\text{mask}}(m_{\text{impl}}) \;\subseteq\; \varepsilon_{\max}(m_{\text{trait}})$$
       - **效果上限的取值（2026-10-31 `S1.4b-4` 回填）**：所有包（含独立库包）均在其 `Tapestry.toml` 的 `[package]` 表中声明 `allow_effects` 上限（缺省 `[]`）；抽象 trait 方法（无默认体）的效果上限 $\varepsilon_{\max}(m_{\text{trait}})$ 即等于 **trait 定义包在 `Tapestry.toml` `[package] allow_effects` 声明的授予集**；带默认实现的方法，其默认体推导集本身必须 $\subseteq$ 该授予集（由普通 `E0204` 校验保证），上限同取该授予集；
       - **跨模块校验载体 = 编译产物元数据**：trait 定义模块发布时，其每个 `pub trait` 方法的效果上限作为派生元数据附着于编译产物；实现方模块编译时读取依赖产物元数据完成子集校验，**不读函数体、不回写 `.jni`**；模块发布时执行安全性校验（产物元数据与源码重新推导的一致性），与 [core/04 §5.1](../core/04_errors_and_effects.md) 的产物元数据模型同源；
       - **Trait 定义包版本演进与重编义务（`01/🟡-6` 落卷）**：由于 $\varepsilon_{\max}(m_{\text{trait}})$ 取自 Trait 定义包的 `[package] allow_effects`，修改 Trait 定义包的 `allow_effects`（无论是收紧导致下游 `impl` 违背 `E0506`，还是放宽导致下游 `dyn Trait` 调用方推导效果集膨胀并触发 `E0204`）均属于**破坏性语义变更（SemVer Major）**，下游依赖包更新版本后必须重新执行编译期效果校验（详见 [surface/02 §4](../surface/02_modules_and_blueprint.md)）；
       - **`dyn Trait` 虚表调用的效果传导（`01/🟠-1` 落卷）**：编译期无法获知 `x: dyn Trait` / `heap dyn Trait` / `gc dyn Trait` 的底层具体类型，因此虚表调用 `x.m(...)` 在效果推导中保守并入该 Trait 方法的上限集 $\varepsilon_{\max}(\text{Trait}::m)$（即 Trait 定义包的 `allow_effects` 授予集），并沿调用图向上传递接受调用方 `E0204` 边界检验（详见 [core/04 §5.1](../core/04_errors_and_effects.md)）；
       - **泛型 `<T: Trait>` 受约束调用的参数化效果摘要（`01/🟠-2` 落卷）**：泛型函数 `fn f<T: Trait>(x: T)` 内调用 `x.m(...)` 时，不立即按粗粒度上限 $\varepsilon_{\max}(\text{Trait}::m)$ 封顶，而是在 `f` 的编译期效果摘要 `EffectSummary` 中记录参数化依赖项 `boundCalls: [(T, Trait, m)]`；当调用点以具体类型实参 `c: Concrete`（实例化 `T = Concrete`）调用 `f(c)` 时，推导器精确代入 `impl Trait for Concrete` 中具体实现方法 `Concrete::m` 的真实效果集 $\varepsilon_{\text{infer}}(\text{Concrete}::m)$（若实参仍为未绑定的上层类型参数 `U`，则继续沿泛型调用链向调用方传递参数化依赖），从而在零显式效果多态标注下实现精确的静态泛型效果推导（详见 [core/04 §5.1](../core/04_errors_and_effects.md)）；
       - 若实现内部使用了锁或底层指针但对外保持纯接口，必须通过 `mask [Lock]`（effect 标签 2026-10-25 由 `Sync` 更名）/ `mask [Unsafe]` 显式消解并接受编译器证明器的逃逸/边界检验（`E0709` / `E0711`；`Sync` 与并发诊断整体随卷 02 回归）。
     - **前置条件逆变（Precondition Contravariance，违例报 `E0507`）**：实现方法的 `requires` 不得严于 `Trait` 方法声明的 `requires`（默认直接继承 `Trait` 的 `requires`）；
     - **后置条件协变（Postcondition Covariance，违例报 `E0508`）**：实现方法的 `ensures` 必须至少蕴含（Imply）`Trait` 方法声明的 `ensures`，编译器自动将 `Trait` 的 `ensures` 断言织入具体方法返回路径与契约 fuzz 压测中；
     - **判定口径（2026-10-30 裁定）**：以上两条只在编译期**能证明违例**时才报码——能证明实现前置严格更强（`E0507`）或实现后置可证不满足 trait 子句（`E0508`）才拦；证明不了的按"未证明"处理、不报错，由 `ensures` 织入与契约 fuzz 在运行期兜底。已实现的证明域：`requires true` 恒不严于、合取式中含 trait 子句即蕴含、整数域上 `> c` 与 `>= c+1` 等价（`<`/`<=` 对称）。
   - **关于旧 `E0509` 的裁定（2026-11-01 `S1.5` 裁定）**：旧诊断码表中的 `E0509`（行为退化）属于跨版本对比的工具链 `spindle semver-check` 职责而非单次编译期的 L0 类型规则，已按候选方案 (b) 从 [next/08 §2.5](./08_diagnostics_registry.md) 现行诊断码表中移除并归入历史退役别名表。

> [^2] **原设计**：旧 04 卷 §1.4 法则一为"副作用子集律"——trait 与 impl 双侧签名均书写 `effects [...]` 声明子句，子集律比较双侧**声明集**。**改写理由**：MVP core/04 §5 已裁定逐函数声明制被否定（修改实现即破坏契约签名的强传染 churn、上限语义诱导保守过度声明），改为全量推导制（签名无 `effects` 子句）；声明集不复存在，子集律的比较对象相应改为"**实现侧推导集 vs trait 侧模块边界授予上限**"，跨模块载体由 `.jni` 签名改为编译产物元数据 + 发布时安全校验。

### 1.5 `impl` 目标模式与不相交特化（2026-11-04 `P-24` / `S2.1b-3` 方案 D 落地；文法不变）

`impl` 声明的目标不是类型头而是一个**目标模式（Target Pattern）**：`impl<Ps> H<A₁…Aₙ>` 或 `impl<Ps> Tr for τ` 的 `H<A₁…Aₙ>` / `τ` 由已声明的 `impl` 形参、具体类型、常量与类型构造器组成。同一类型头允许存在多个 `impl`，只要目标两两不相交。文法不变（`ImplDecl`，[next/00 附录 A](./00_syntax_and_control_flow.md)），全部新增规则在声明期静态判定。

#### IT-1 目标模式良构（违例报 `E0516_IMPL_TARGET_MALFORMED`）

| 条款 | 规则 |
| :--- | :--- |
| (a) | 每个 `impl` 形参必须至少在目标里出现一次；只在方法体或 trait 实参里出现不算 |
| (b) | 不隐式声明形参：目标里的名字必须是已声明的 `impl` 形参或可见类型/常量 |
| (c) | 目标不得含关联类型投影（`impl<T: It> W<T.Item>`），因为无法反解 `T` |
| (d) | 目标不得是裸 `impl` 形参（`impl<T> Tr for T`） |
| (e) | 泛型类型头不得裸写（`impl W`），要写 `impl<T> W<T>` |
| (f) | 类型别名先展开，常量实参先按 §3.3 第 4 条求值；类型集别名与约束别名作固有 `impl` 或 `for` 目标照旧报 `E0343`（`impl <约束别名> for S` 报 `E0511`，P-32 #5A） |
| (g) | 允许具体实参、部分特化、换序、嵌套、数组目标和非线性目标（`impl<T> Pr<T, T>`） |
| (h) | 【vNext，P-20 `P20-R9`】引用构造器类型（`heap` / `gc` / `gc(weak)` / `arena` / `handle` / `handle(own)` / `borrow` / `borrow(mut)` / `shared` / `raw`）不得作固有 `impl` 或 trait `impl` 的目标，违者报 `E0516`；方法只声明在名义类型（或本条之外的内建类型）上，对引用构造器的调用点自动脱壳见 core/02 §2.5（句柄不脱壳，须先取 guard） |

#### IT-2 适用性（Applicability）

一个 `impl` 只对**匹配**其目标模式的实例生效：

1. **单向匹配**：只绑定 `impl` 形参，不反过来影响接收者定型；字面量不因 `impl` 反推。
2. **脱壳**：先按 [core/02 §2.5](../core/02_ownership_and_borrowing.md) 脱壳再匹配。
3. **泛型上下文**：外层类型形参是刚性的，只与自身或模式变量匹配（`W<U>` 匹配 `impl<T> W<T>`，不匹配 `impl W<i32>`）。
4. **非线性目标**：同一形参多处出现时各处绑定须相等。
5. **impl 约束**：匹配后再校验（`E0515`，语义不变）。
6. 无匹配 impl 时：方法或算符调用报 `E0339`（文案指出已有 `impl` 目标与接收者实例）；`<T: Tr>` 实参报 `E0515`；擦除为 `dyn Tr` 报 `E0512`。

#### IT-3 方法体的类型环境

方法体只检查一次，`impl` 形参按刚性处理，`Self` 等于目标（`impl W<i32>` 内 `Self = W<i32>`，`self.v: i32`，`sizeof<i32>()` 恒为 4）。

#### IT-4 不相交（Disjointness；违例报 `E0317`）

| 条款 | 规则 |
| :--- | :--- |
| (a) | 同一类型头的两个固有 `impl`，目标可合一且有同名成员 → `E0317` |
| (b) | 同一 trait 头、同一目标类型头的两个 `impl`，目标可合一（不论成员）→ `E0317` |
| (c) | 算符沿用 §1.2 第 3 条，"同一目标类型"解释为"目标可合一" → `E0317` |
| (d) | 同一目标类型头的两个不同 trait `impl`，或固有 `impl` 与 trait `impl`，目标可合一且同名方法有两个提供者 → `E0317` |
| (e) | trait `impl` 依赖固有方法提供 trait 方法时（不限于空块盖章），该固有 `impl` 的目标模式须单向涵盖 `τ`，否则 `E0511` |

**提供者次序**：trait `impl` 中方法 `m` 的提供者依次为 ① 该 `impl` 写出的方法体 → ② 涵盖 `τ` 的固有方法 → ③ trait 默认方法体。织入的默认方法体同样算提供者：两个空块 `impl A for S {}` / `impl B for S {}` 都靠默认体提供 `m` 时按 (d) 报 `E0317`。

**合一判定**：两目标形参先改名分开做一阶合一（带出现检查）；约束不参与判定；判定范围是包。

#### IT-5 关联函数

`W.mk()` 不能写类型实参（现行文法不接受 `W<u8>.mk()`、`W<i32>.K`，解析报 `E0105`；P-24 §10 第 9 项）。**候选包括固有 `impl` 与 trait `impl` 的提供者**（P-24 §10 第 11 项，2026-11-04 裁定：trait `impl` 的关联函数与固有 `impl` 走同一条静态路径；trait 默认体提供者除外，`P.mk()` 只盖默认体仍报 `E0348`）。选择方法：唯一候选沿用现行规则用期望类型绑定 `impl` 形参（不符报 `E0345`，绑不出报 `E0345`）；多候选按期望类型与返回类型筛选（`val w: W<i32> = W.mk()` 在 `impl W<i32> { fn mk() -> W<i32> }` 与 `impl W<u8> { fn mk() -> W<u8> }` 之间选定前者），仍不唯一报 **`E0518_AMBIGUOUS_ASSOC_FN_CALL`**。关联常量 `W.K` 同理：常量没有可筛选的返回类型，同一类型头下多个 `impl` 提供同名常量即报 `E0518`（2026-11-06 用户追认）。`T.f()` 经见证分派不受影响。固有 `impl` 与 trait `impl` 在同一类型头上写了同名关联函数体时按 IT-4(d) 报 `E0317`，不在本条筛选范围。

#### IT-6 平台字长别名

`isize`/`usize` 是透明别名（[core/01 §1](../core/01_types.md)）：**匹配**按当前目标字长展开；**不相交判定**按全部支持目标的并集（`isize` 可与 `i32`、`i64` 合一，`usize` 可与 `u32`、`u64` 合一），程序不会只在某一字长下才报重叠。

#### IT-7 析构钩子位置（违例报 `E0517_DROP_ON_SPECIALIZED_IMPL`）

`pub fn drop(own self)` 只能写在非泛型类型的 `impl` 上，或**目标的每个实参都是 `impl` 形参且互不相同**的 `impl` 上，不要求顺序（`impl<T> W<T>`、`impl<X, Y> Pr<Y, X>` 都合法；P-24 §10 第 10 项）；部分/全部特化目标（`impl W<i32>`、`impl<T> W<Vec<T>>`）与非线性目标（`impl<T> Pr<T, T>`）上写 `drop` 报 `E0517`。理由：`NeedsDrop` 与泛型体的析构必须能从定义判定，否则 `fn g<T>(own w: W<T>)` 的析构次数依赖实例，破坏 §3.2 的逐指令等价不变式。

本条只管钩子写在哪里，不豁免 [core/02 §3.4](../core/02_ownership_and_borrowing.md) 第 9 条的定义处规则：满足 `IsView` 的类型（`struct V { s: []i64 }`、`impl<T> W<[]T>`）写 `drop` 报 `E0226`；`impl<T> W<T>` 本身合法，之后实例化成 `W<[]i64>` 不再因实例化报 `E0226`（2026-11-05 R1-D，取代 2026-11-04 `R9-M2` 的实例化点规则）。

#### IT-8 自动合成与成组覆写按实例判定

只要对 `H` 的**任一**实例显式写了 `impl Eq for H<…>`（或 `@operator("==")`），`H` 的**全部**实例都不再自动合成 `Eq`、`Hash`（`fn g<U: Eq>(a: W<U>, b: W<U>)` 在定义处无法区分 `U` 是否落在显式实现上）。§1.2 规则 2 的成对要求按实例判定：`impl Ord for W<i64>` 要求存在目标能匹配 `W<i64>` 的显式 `Eq`。

#### IT-9 动态分派按实例

- 虚表与见证表按实例生成（§2.2 "每个具体类型 `T` 对 trait `I`"）：方法槽绑定匹配选中的方法，`impl` 形参的字典在匹配点确定；
- `JnTypeDict` 十元组不变，`__td` 仍是 `impl` 层在前、方法层在后；
- `fn g<T: Tr>` 以 `T := W<W<u8>>` 实例化时，`impl<U> Tr for W<W<U>>` 的 `U` 字典在匹配点绑定，结果必须与静态路径相同。

---

## 2. 三态动态分发胖指针（`dyn` / `heap dyn` / `gc dyn Trait`）与上下转型规则（L0 公理层）

### 2.1 三态胖指针物理布局与调用处隐式向上擦除（Implicit Upcast）

当需要运行时多态（如异构集合、插件接口或缩减代码体积）时，Jenny 使用显式的 `dyn Trait` 关键字（与静态泛型 `<T: Trait>` 清晰区分），并与三态内存模型完全对齐。GC vNext 裁定（非移动 mark-sweep + **全 8B 裸指针**，见 [GC 重设计验证计划 §2.1](../../../plan/backlog/gc_redesign_validation_plan.md)）下，三种 `dyn Trait` 在物理上统一表示为 **16 字节胖指针 `{ data_ptr: *void, vtable_ptr: *const VTable }`**[^3]：

| 动态多态类型 | 物理归属与生命周期 | 核心工程特性 |
| :--- | :--- | :--- |
| **`dyn Trait` / `mut dyn Trait`**<br>（用于函数参数） | **栈绑定借用胖指针**<br>（无需写 `&`） | **调用处隐式擦除 & 零堆分配（设计目标，待实测）**：只要 `T` 声明了 `impl Trait for T`，调用方手头是栈上值 `v` 或原生堆值（`v: heap T`），均可像 Go 一样**直接隐式传入 `elem: dyn Drawable`**（无需写 `as dyn Trait` 或装箱）；借用关系锚定唯一词法宿主，调用期间宿主进入 `Borrowed` 锁定（core/02 §3.1）。**`dyn` 值之间（含 `heap dyn` 转发给 `dyn`）只认同一个 trait、泛型实参相同；不同 trait 一律报 `E0345`，不做跨 trait / 超 trait 的 `dyn` 转换（`mut dyn Tr` → `dyn Tr` 的权限降级除外，2026-11-18 用户裁定，台账 `D182`）。****托管对象（`v: gc T`）不在此列**（见下条）。 |
| **`heap dyn Trait`** | **Native 堆唯一所有权多态对象** | `vtable` 头部固定内嵌具体类型的 `drop_and_dealloc` 函数指针；当 `heap dyn Trait` 离开作用域时，通过虚表精准执行底层具体结构体的析构与原生堆释放。 |
| **`gc dyn Trait`** | **GC 托管堆共享多态指针** | 布局 `{ data_ptr, vtable_ptr }` 直接成立：`data_ptr` 为托管堆对象 8B 裸指针（地址恒定，跨 `AllocGC` 安全点驻留合法）；`gc dyn` 局部变量进影子帧槽位参与根枚举（GC 计划 §2.2），`data_ptr` 经虚表头部类型描述参与 GC 追踪。支持构建复杂异构对象图（如 `gc Vec<gc dyn Widget>`）。 |

**擦除的 impl 前置与 7 类擦除入口位置清单（S1.3 裁定 2026-10-30；S1.4b-3 补齐 7 类位置与 `mut dyn` 双向封锁）**：
1. **7 类擦除入口位置（`E0512_DYN_ERASURE_WITHOUT_IMPL` + 视图 `Origin` 溯源）**：具体类型值（栈 `T` 或 `heap T`）擦除为 `dyn Trait` / `mut dyn Trait` / `heap dyn Trait` 前，必须存在对应 `impl Trait for T` 声明（缺失报 **`E0512`**）。按实例判定（§1.5 IT-2/IT-9）：要求存在目标模式能匹配该具体类型的 `impl Trait` 实体，虚表按匹配结果生成。对于栈借用胖指针 `dyn Trait` / `mut dyn Trait`（`IsView = true`），编译器在以下全部 **7 类语法位置**统一执行 `E0512` 校验与视图来源令牌（`Origin`）登记（[core/03 §3.1](../core/03_views_and_origin.md)）：
   1. **局部变量 `val` / `var` 绑定初始化式**（`val d: dyn Drawable = b`）；
   2. **赋值语句右值**（`d = b`）；
   3. **函数 / 方法 / 闭包调用位置实参**（`render(b)`）；
   4. **`return` 返回表达式**（`return b`）；
   5. **结构体构造字面量字段初始化式**（`new Holder { item: b }`）；
   6. **枚举 / 错误变体构造载荷**（`Node.Leaf(b)`）；
   7. **固定数组与元组字面量元素**（`[b1, b2]` 或 `(b, 1)`）。

   统一来源规则（2026-11-06 `P-25`，取代 2026-11-05 分类措辞）：对一切具体源 `x`（无论非视图、`[]T`、`str`、只含视图的记录或含拥有字段的复合视图），擦除为栈 `dyn Trait` / `mut dyn Trait` 时统一取 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$（字符串字面量取 `Static`，其他右值临时取 `Temp_stmt`；已是 `dyn` 的值转发保持原 `Origin`，详见 [core/03 §3.1](../core/03_views_and_origin.md)）。`[N]T`、`Vec<T>`、`String` 擦除为 `dyn Trait` 时按各自原类型查 `impl Trait for [N]T` / `Vec<T>` / `String`，不隐式转为 `[]T` 或 `str`；没有对应 `impl` 报 `E0512`。要用切片或字符串视图的 `impl`，显式写 `x.as_slice()`、`x[0..n]` 或 `s.as_str()`。
2. **`mut dyn Trait` 独占借用双向封锁（M5）**：擦除为 `mut dyn Trait` 要求源位置为可变位置（否则报 `E0106_READONLY_PARAM_MUTATION`）且未被既有借用或视图冻结（否则报 `E0202_VIEW_INVALIDATION`）；在 `mut dyn Trait` 存活期间，原宿主进入 `MutBorrowed` 状态，既禁止写入 / `mut` / `own` / `drop`（`E0202`），也**双向禁止对原宿主位置的直接只读访问**（`E0106`）。

**`gc T` / `gc dyn` / `gc fn` 的擦除与栈借用边界（S2-PATCH-1；2026-11-27 Wave 2 `Q3` 补齐）**：
- 托管共享对象（`v: gc T`）**只能隐式向上擦除为 `gc dyn Trait`**（托管多态指针），**严禁擦除为栈借用 `dyn Trait` / `mut dyn Trait`**（含经 `gc` 路径到达的字段位置，如 `use_dyn(g.btn)`，`G-43`，2026-11-28；违者一律报 **`E0215`** 多别名变体）[^4]；
- **`gc dyn Trait` 禁止转为栈借用 `dyn Trait` / `mut dyn Trait`**（违者报 **`E0215`**），且对 `gc dyn Trait` 写前缀解引用 `*gc_dyn` 同 `*heap_dyn` 报 **`E0345`**（不定长类型不可解引用，[core/02 §2.3.1](../core/02_ownership_and_borrowing.md)）；
- **对托管闭包 `f: gc fn(...)` 写 `*f` 借出栈闭包视图 `fn(...)` 一律报 `E0215`**（禁止跨 `gc` 产出栈视图载体，与 [next/00 §6.3](./00_syntax_and_control_flow.md) 保持一致）：

```jenny fragment
pub trait Drawable {
    fn draw(self, mut canvas: Canvas) -> i64
}

// 参数直接写 elem: dyn Drawable（默认只读借用胖指针）：
// 调用方传 render_element(my_btn, mut canvas)（my_btn 为栈值或 heap Button），
// 隐式向上擦除，设计目标零堆分配（待实测）。
pub fn render_element(elem: dyn Drawable, mut canvas: Canvas) -> i64 {
    return elem.draw(mut canvas)
}

// 托管对象走托管多态指针（✅ gc Button -> gc dyn Drawable 隐式擦除）：
pub fn to_managed(my_gc_btn: gc Button) -> gc dyn Drawable {
    return my_gc_btn
}
```

```jenny fragment
// ❌ E0215：gc T 值禁止擦除为栈借用 dyn Trait
fn bad(my_gc_btn: gc Button, mut canvas: Canvas) -> i64 {
    return render_element(my_gc_btn, mut canvas)
}
```

> [^3] **S2-PATCH-3 落地与理由更替**：S2 推演发现旧 16B 布局中 `data_ptr` 无句柄槽位、无法承载移动式 GC 的词法根（S2-GAP-3），原 PATCH-3 方案为 `gc dyn` 单列 `{ handle: u32, vtable_ptr }` ABI。该方案的前提（句柄/裸指针双表示）已随 GC vNext"全 8B 裸指针"裁定整体消亡——裸指针地址恒定，16B `{ data_ptr, vtable_ptr }` 对三态 `dyn` 直接成立，虚调用 ABI 为单跳间接 `call vtable->slot[i](data_ptr, args...)`，无句柄池解引用，S2-GAP-3 整类消除。
>
> [^4] **S2-PATCH-1 落地与理由更替**：S2 推演的原禁止理由是"GC 压缩搬迁导致栈上 `data_ptr` 悬垂"——该理由随 GC vNext 放弃可移动性（[GC 计划 §1](../../../plan/backlog/gc_redesign_validation_plan.md)）**已经消亡**。禁止规则保留，理由更替为**多别名绕过借用绑定边界**：栈值 `v` / 原生堆值 `v: heap T` 擦除为 `dyn Trait` 时借用锚定唯一词法宿主，宿主在调用期被状态机锁定；而 `gc T` 是 `SharedValue` 多别名类型（`val b = a` 自由复制指针），从 `gc T` 值物化的栈借用胖指针持有对象地址却不构成对任何词法变量的可追踪借用——别名 `b` 仍可在调用期对同一对象发起结构修改（例如在 `for item in v`（`v: gc Vec<T>`） 迭代冻结公理锁定期间，经另一别名 `push`），冻结公理（core/02 §4.4）与借用绑定边界被整体绕过。此与 GC 计划 §2.5 保留的 `E0215`"多别名绕过冻结"条款同源。

**三种 `dyn` 的特征归类**（2026-10-26，收口裁定 K2；关闭台账 01/🟡-3 的内存模型部分）：

| 形态 | 特征 | 计数与析构 | 合法位置 |
| :--- | :--- | :--- | :--- |
| 栈 `dyn Trait` / `mut dyn Trait` | 视图（core/03 §1.1），`¬Send ∧ ¬Sync` | 不拥有，不计数 | 形参与局部借用位置，按视图公理 |
| `heap dyn Trait` | `UniqueMove ∧ NeedsDrop`；`MayContainStrongGc` 保守为真，除非构造点能证明具体类型不含 `gc`（next/03 §11 第 1 条） | 析构经 vtable `drop_and_dealloc` | 任何可持有 `UniqueMove` 的位置 |
| `gc dyn Trait` | `SharedValue`，本身是强 `gc` 引用 | 按统一引用计数计数（next/03 §2.2）；追踪与终结经对象头 `type_idx`，不经 vtable | 任何可持有 `gc` 的位置 |

**擦除点不得含 guard**（2026-10-26，next/05 §5.3）：构造 `heap dyn` / `gc dyn` 时，具体类型须满足 $\neg\text{TreeOnly}$（含 guard 与冷 `Fiber`，2026-10-28 由 `ContainsGuard` 并入），否则报 `E0335`；因此擦除类型本身恒不含 guard（§4.3 封闭表）。

**可空胖指针的空指针位优化布局（Niche Optimization，2026-11-01 `S1.5` 关闭 `01/🟡-1`）**：裸 `dyn Trait` 不定长、禁止直接后缀 `?`（`E0302_NULLABLE_DYN`，见 [next/00 §1.7](../next/00_syntax_and_control_flow.md)）；可空动态多态引用统一书写为 **`heap? dyn Trait` 与 `gc? dyn Trait`**。由于任何非空 `heap dyn Trait` / `gc dyn Trait` 实例的 `vtable_ptr`（及 `data_ptr`）恒非空，`heap? dyn Trait` 与 `gc? dyn Trait` 统一采用全零双字 `{ data_ptr: 0, vtable_ptr: 0 }` 表示 `null`，物理尺寸恒为 **16 字节、对齐 8 字节**（`sizeof<heap? dyn Trait>() == 16`，不退化为 24 字节带标签联合体；见 [core/01 §6](../core/01_types.md)）。

其余存储域不提供 `dyn` 形态：`gc(weak) dyn`、`arena dyn`、`shared dyn`、`shared(weak) dyn` 报 `E0304`（next/00 §1.7.1 第 1 条）——擦除后无法按具体类型判定 `Send` / `Sync` 与 `ArenaStorable`。用具名字段“包一层”并不能绕开这些限制（2026-10-26 全量推演 C-38）：`heap dyn` 字段使宿主在 arena 中仍报 `E0327`，进入 `shared` 时仍不满足 `Send` / `Sync`。替代写法按需求选：
- arena 与 `shared` 中需要多态时，改用 `enum` 或具体类型；
- 需要弱引用时，对持有 `gc dyn P` 的具名 `gc` 包装取 `weak()`。

### 2.2 `VTable` 头部布局

每个具体类型 `T` 对 trait `I` 的实现生成一张全局唯一虚表，头部固定布局（S2 推演已核验与旧形式化规范 §8 闭环一致）。按实例判定（§1.5 IT-9）：方法槽绑定目标模式匹配选中的 `impl` 实体方法，`impl` 形参的字典在匹配点确定：

| 槽位 | 字段 | 用途 |
| :--- | :--- | :--- |
| 头 0 | `type_id: u64` | 64 位复合 FNV-1a 类型指纹 `[PkgHash32（高 32 位） \| TypeHash32（低 32 位）]`，向下转型判别（§2.3），占用仅 8 字节，零字符串符号膨胀 |
| 头 1 | `drop_fn` | 具体类型的析构函数指针（`heap dyn` 精确析构释放） |
| 头 2 | `size: u64` | 具体类型尺寸（释放与字典传递复用） |
| 头 3 | `align: u64` | 对齐要求 |
| 头 4 | `trace_fn` | 具体类型的追踪函数（含 `gc` 引用时非空；否则为 null）——`heap dyn` 值经此被 GC 追踪（2026-10-25，next/03 §7 规则 7；关闭 01 推演 🟠-5） |
| 头 5 | `detach_fn` | 具体类型的拆边函数（与 `trace_fn` 同时为空或非空）——后备追踪清扫时只把强 `gc` 槽置空，不析构、不释放壳（2026-10-26 全量推演 C-08，next/03 §6.4 第 4 步） |
| 6.. | 方法槽 | 按 trait 方法声明序排列（2026-10-25 起始序号由 4 改为 5；2026-10-26 头部增 `detach_fn` 后改为 6）。`own self` 方法的槽位指向编译器生成的**消费 thunk**（下文） |

**`heap dyn` 的消费路径**（2026-10-26 全量推演 C-13）：

1. **`own self` 虚调用**：`x.finish()`（`x: heap dyn P`，`finish(own self)`）调用 VTable 槽位中的消费 thunk。thunk 依次：把 pointee 按位移入具体方法的按值 `self`；释放堆壳（不析构 pointee）；调用具体方法——此后 pointee 的所有权与析构归方法体。调用后 `x` 为 `Moved`。每个对象恰好一次析构、一次释放壳；
2. **栈 `dyn`** 上调用 `own self` 方法报 `E0211` 绑定变体：没有可消费的值。**`gc dyn`** 与 **`gc T`**（[core/02 §2.5](../core/02_ownership_and_borrowing.md)，2026-11-27 Wave 2 `Q6`）上调用 `own self` 同样报 `E0211`（见 §2.3）；此外，`gc dyn` 不可转为栈 `dyn` / `mut dyn`（`E0215`），对 `gc dyn` 写 `*gc_dyn` 报 `E0345`，对 `gc fn` 写 `*f` 借出栈 `fn(...)` 报 `E0215`（§2.1，`Q3`）；
3. 消费型向下转型见 §2.3。

**编译期/泛型类型查询三算符（`sizeof<T>()` / `alignof<T>()` / `typeid<T>()`）、`CanonicalTypeKey` 规范与 `dyn_type_id()`**（2026-10-31 `S1.4c-2` / `P-15`）：

1. **三算符良构约束与单态化 vs 字典模式求值时机**：
   - **`sizeof<T>() -> usize` 与 `alignof<T>() -> usize`**：要求 `T` 为有固定物理尺寸的完整类型（禁止 `void`、`never`、裸 `dyn Trait` / `mut dyn Trait`，违者报 **`E0340_INVALID_TYPE_QUERY_TARGET`**）。当 `T` 为具体类型（或经单态化展开后）时为编译期常量，**可用于定长数组长度 `[sizeof<Header>()]u8`** 及 `@spin expr` / `@spin fn`；当 `T` 为未单态化的泛型形参时，降级为运行期读取隐藏字典形参 `__td.size` / `__td.align`（禁止在泛型体内用于 `[sizeof<T>()]u8` 数组长度或 `@spin expr`，违者报 `E0340`）；
   - **`typeid<T>() -> u64`**：要求 `T` 满足 **`¬IsView(T)`** 且非 `void`/`never`（禁止对借用视图 `str`、`[]U`、`mut []U`、`dyn Trait`、`mut dyn Trait`、栈闭包、含视图字段的 `struct`/`enum` 求静态类型指纹，违者报 **`E0340_INVALID_TYPE_QUERY_TARGET`**；`BumpArena`、`arena U`、`arena(mut) U`、`arena str`、`arena []U`、`arena(mut) []U` 及含它们的宿主结构体均非视图，按规范化类型键参与指纹生成——`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除 `ContainsBrand`）。支持**两阶段检查**（§4.1 第 4 条）：泛型函数定义处允许对类型形参写 `typeid<T>()` 并读取 `__td.type_id`；在每个实例化点校验具体实参满足 `¬IsView(T)`（违者在实例化点报 `E0340`）；
   - **`dyn_val.dyn_type_id() -> u64`**：所有 `dyn Trait` / `mut dyn Trait` / `heap dyn Trait` / `gc dyn Trait` 内建提供只读方法 `.dyn_type_id() -> u64`（直接读取 `vtable->type_id`），与 `typeid<Concrete>()` 共用同一生成公式；不提供从值表达式反向推导类型的 `typeof(expr)`。
2. **`CanonicalTypeKey` 唯一规范化键与全构建图碰撞检测（`E0341_TYPE_ID_COLLISION`）**：
   - 任意满足 `¬IsView(T)` 且非 `void`/`never` 的类型 `T` 先将关联类型投影完全归一为具体目标类型，再按以下无空格规则确定 `(PkgModKey, CanonicalTypeKey)`：
     - 内建非泛型类型：`PkgModKey = "builtin"`，`CanonicalTypeKey = "<TypeName>"`；
     - 内建泛型与构造器：`PkgModKey = "builtin"`，子类型全称 `full(U)`（当 `PkgModKey(U) == "builtin"` 时取 `CanonicalTypeKey(U)`，否则取 `PkgModKey(U) + ":" + CanonicalTypeKey(U)`）：`Vec<U>` $\rightarrow$ `"Vec<" + full(U) + ">"`（`SlotBuf`/`SlotPut`/`Range`/`RangeInclusive` 同理），可空 `U?` $\rightarrow$ `"opt<" + full(U) + ">"`（`heap? U` 先归一为 `opt<heap<U>>`），结果 `U ! E1 | E2` $\rightarrow$ `"res<" + full(U) + "!" + sort(full(Ei)).join("|") + ">"`，定长数组 `[N]U` $\rightarrow$ `"[" + N + "]" + full(U)`，元组 $\rightarrow$ `"(" + full(U1) + "," + ... + ")"`，存储与外源构造器 $\rightarrow$ `"heap<...>"` / `"gc<...>"` / `"gc_weak<...>"` / `"shared<" + mode + "," + full(U) + ">"` / `"shared_weak<" + mode + "," + full(U) + ">"`（裸 `shared` 归一为 `mode = "readonly"`）/ `"handle<...>"` / `"borrow<...>"` / `"borrow_mut<...>"` / `"arena<...>"`（含 `"arena<str>"`）/ `"arena_mut<...>"` / `"raw<...>"` / `"raw_mut<...>"`，装箱函数与擦除多态 $\rightarrow$ `"heap_fn<(" + params + ")->" + full(Ret) + errSuffix + ">"`（每个形参编码为 `(read|mut|own):full(Pi)`）/ `"gc_fn<...>"` / `"heap_dyn<...>"` / `"gc_dyn<...>"`；
     - 用户包名义类型（`struct`/`enum`/`error`）：`PkgModKey = "<pkg_id>::<mod_path>"`（单文件模式取 `"<main>"`；进入散列的 `<pkg_id>`，本地路径包用相对本次构建入口包根的正斜杠路径——入口根包 `path:.`，依赖如 `path:deps/acme`，标准库 `std`——不含本机绝对路径，见 `surface/02 §4.3`；编译器内部查表仍用绝对路径的标识），`CanonicalTypeKey = "<DeclName>"` 或 `"<DeclName><" + full(U1) + ",...>"`。
   - 生成公式固定为 $\text{typeid}(T) = (\text{fnv1a}_{32}(\text{PkgModKey}) \ll 32) \mid \text{fnv1a}_{32}(\text{CanonicalTypeKey})$。编译器在全构建图维护全局映射 `Map<u64, string>`，若两个不同规范化类型产生相同 64 位 `type_id`，静态报 **`E0341_TYPE_ID_COLLISION`**。

### 2.3 基于类型指纹的安全向下转型（`if elem is ConcreteType(v)`）

为了在不引入 C++ 重量级 RTTI 字符串表的前提下，支持像 Go 的 `v, ok := x.(ConcreteType)` / `type switch` 一样安全的运行时向下转型（Downcasting）：

1. **统一使用 `is` / `guard ... is` / `match` 模式窄化**：
   - 严禁不安全的强制指针强转（C 风格 `(Button*)elem`）；对 `dyn Trait`、`heap dyn Trait`、`gc dyn Trait` 的向下还原统一使用 `is` 模式匹配，编译器生成 $O(1)$ 的 `elem.vtable->type_id == TYPE_ID_Button` 比较指令；
2. **窄化绑定 = 借用绑定（S2-PATCH-4 落地）**[^5]：
   - `if elem is Button(b)` 中 `b` 为 [core/02 §4.6](../core/02_ownership_and_borrowing.md) 定义的**借用绑定**：类型为 `Button`、状态 $\sigma(b) = \texttt{Borrowed}(\text{elem})$，适用三禁忌（禁 `own` / 禁 `mut` / 禁逃逸），宿主 `elem` 在分支体期间锁定；
   - 对 `heap dyn Trait` 向下转型，`b` 借用原生堆对象，受借用方存活期保护；对 `gc dyn Trait` 向下转型，`b` 是 **retain 出的独立 `gc Concrete` 强引用**（类型保留 `gc` 构造器，与 core/02 §4.1 `SharedValue` 载荷 retain 一致），不是借用绑定；随后经 `b` 借用其内部位置，按 next/03 §8.6 登记访问（2026-10-26 全量推演 G1 / 附录 A R-3A：原规定 `b: Concrete` 褪去 `gc`，使后续借用看不出 `gc` 路径）；`gc dyn` 上调用 `own self` 方法报 `E0211`；
   - **向下转型的三条校验（2026-11-12 `S2.1c` T6 返工，台账 D92；2026-11-26 台账 `D242` Q2 补第 ③ 条）：** ① 还原成的具体类型 `Concrete` 必须实现该 `dyn` 的 trait，否则这个 `dyn` 里永远装不到它，报 `E0345_TYPE_MISMATCH`；② 向下转型**只有 `Concrete(v)` 一种写法**，记录形态 `d is Concrete { f: x }` 不允许，报 `E0319_PATTERN_SHAPE_MISMATCH`；③ 在 `dyn Trait`（含 `heap dyn` / `gc dyn`）上写限定枚举或错误变体模式（如 `d is E.A`、`d is E.B(k)`）报 `E0345_TYPE_MISMATCH`（不得误判为 `Concrete(v)` 向下转型，语料 `E0345-N336`、`E0345-N337`）。
   - **`own` 消费型模式绑定可用**：`if e is E.Failed(own pkt)` 使绑定获得完整所有权（不受三禁忌约束），合法前提是该位置的值本身可消费（core/02 §4.6；core/04 §2.3 的错误载荷为先例）。对 `heap dyn Trait` 的消费绑定 `if x is Button(own b)` 中，`b: heap Button` **复用原堆壳**——不释放、不搬移，`x` 在 then 分支中视为已消费，else 分支照 φ-Join 规则（2026-10-26 全量推演 C-13）；对 `dyn Trait`（栈借用胖指针）不存在可消费值，`own` 标记一律报 `E0211` 绑定变体。

```jenny
pub fn inspect_widget(elem: dyn Drawable) -> i64 {
    // O(1) 比较 vtable->type_id，匹配成功后 b 为 Button 的借用绑定（禁 own/mut/逃逸）
    if elem is Button(b) {
        return b.width * b.height
    }
    return 0
}
```

> [^5] **S2-PATCH-4 落地说明**：S2 推演时"只读借用的值类型绑定"在旧五特征演算中无概念依托（S2-GAP-4），其前置——借用绑定演算——已在 MVP core/02 §4.6 完整落地（四个产生点第 4 行即为 `dyn` 向下转型预留），本卷直接引用其条文，零新增规则。

---

## 3. 三位一体泛型编译策略（Tri-Mode Generics Compilation；L2 性能层，目标值均待实测）

Jenny **严禁 C++ 风格的鸭子类型无约束模板**，所有泛型类型参数 `T` 在函数内部仅允许调用其声明的 Trait Bound 方法（保证泛型函数在定义处即可完成 100% 静态类型检查，无需等到实例化时才报错）。

在后端代码生成阶段，Jenny 采用**三位一体按需分级编译策略**，设计目标是既根治 Rust 开发态单态化导致的中间文件膨胀与编译缓慢，又保证生产发布的吞吐量与 Wasm 体积（各项量化指标均为**目标值，待实测**）：

1. **同构指针擦除优化（Polymorphic Pointer Erasure，针对 `gc T` 全模式永久开启）**：
   - GC vNext 下所有 `gc User`、`gc Order` 在物理上统一为 8B 裸指针且具有完全相同的计数与追踪语义（2026-10-26 写屏障删除）[^6]，编译器在 Debug 与 Release 后端均自动将 `Vec<gc User>`、`Vec<gc Order>` 的机器码实现合并指向同一份底层 `Vec<gc GcObject>` 机器码模板——静态类型 100% 安全，二进制膨胀目标为零（待实测）。
2. **字典传递模式（Dictionary Passing，Debug 开发态默认开启 & `@dynamic` 显式开启）**：
   - **Debug / AI 自愈验证模式默认策略**：在 `jenny check`、`jenny weave` 与 `--debug` 构建时，值类型泛型默认采用字典传递（隐式传入 `JnTypeDict` 类型描述符，见 §3.2），每个泛型函数全局**仅编译 1 次**，目标是消除大部分中间代码与调试符号膨胀（具体比例待实测）；
   - **生产态显式 `@dynamic`**：当泛型函数标注 `@dynamic`（或开启 `-Oz` Wasm 极限体积编译模式）时，在 Release 下同样保持单份机器码输出。
3. **静态单态化（Monomorphization，`--release` 生产态针对值类型与 `heap T` 自动开启）**：
   - 在 `--release` 构建下，对于未标记 `@dynamic` 的 `Vec<i32>`、`Vec<Vec3>` 等值类型与 `heap T` 泛型，编译器自动生成专用机器码并完全内联方法调用，以解锁 LLVM SIMD 自动向量化（目标值，待实测）。

4. **定义处 `NonView` / `Boxable` 约束与实例化期检查与三模式无关**（2026-11-22 `P-33` 修订）：无论单态化、字典传递还是擦除，泛型定义处直接将形参放入引用构造器内层或内建容器元素位须在签名显式声明 `Boxable` / `NonView`——例如 `fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }` 以 `heap U` / `U?` / `str` 实例化时在调用点报 **`E0515`**；无约束泛型类型别名（如 `type HB<T> = heap T`）与泛型外层 `T?` 在实例化后触发构造器组合矩阵违例时仍报 **`E0305`**（报在实例化点）。规则全文见 [next/00 §1.7.1](./00_syntax_and_control_flow.md)。

> [^6] **与旧卷差异**：旧 04 卷本条的成立依据是"4B 句柄 / 8B 裸指针双表示下全等宽"；GC vNext 已废除双表示（全 8B 裸指针），同构擦除的成立性更强、且不再依赖句柄池。

### 3.2 字典传递类型描述符 `JnTypeDict` 规范布局（S2-PATCH-6 落地；2026-10-31 `S1.4c-2` / `P-15` 扩为九元组；2026-11-02 `P-01` 增第 9 槽为十元组）

S2 推演证明（S2-GAP-6）：若 Debug 字典模式的描述符不同时携带完整的复制/析构/引用计数/追踪协议，则同一份泛型机器码在 `Vec<String>` / `Vec<gc Node>` 上必然丢失 retain，酿成内存错误。规范布局在原八元组基础上于第 0 槽追加 `type_id: u64`（与 `VTable` 头 0 槽对齐），固定为**九元组**（2026-10-26：写屏障标志删除，新增 `detach_fn`；2026-10-31 `P-15`：前置追加 `type_id: u64`，完整保留原八项）：

| 槽位 | 字段 | 类型 | 各特征下的织入义务 |
| :---: | :--- | :--- | :--- |
| 0 | `type_id: u64` | 标量 | 64 位复合 FNV-1a 类型指纹（与 VTable 头 0 槽及 `typeid<T>()` 同源；当实参为视图 `IsView(T)` 时置 `0`） |
| 1 | `size: u64` | 标量 | 槽位宽度计算的 ground truth（对应单态化的 `sizeof<T>()`） |
| 2 | `align: u64` | 标量 | 槽位对齐（对应单态化的 `alignof<T>()`） |
| 3 | `copy_fn` | 函数指针 | 按位拷贝（移动语义载体）：`TrivialCopy` 退化为 `memcpy`；`UniqueMove` 的移动点同样走按位拷贝，源槽失效由机器码静态保证；`SharedValue` 的**浅拷贝**（不含 retain） |
| 4 | `drop_fn` | 函数指针或 null | `NeedsDrop` 必载（元素级析构）；`TrivialCopy` 为 null（销毁无元素级义务） |
| 5 | `retain_fn` | 函数指针或 null | `SharedValue` 必载（如 `String` 的 `jn_str_retain`），缺失即 rc 漏加 → Double-Free；其余为 null |
| 6 | `release_fn` | 函数指针或 null | `SharedValue` 必载，与 `retain_fn` 配对 |
| 7 | `trace_fn` | 函数指针或 null | `MayContainStrongGc` 必载（按指针位图追踪元素内的 `gc U`，供后备追踪标记）；其余为 null |
| 8 | `detach_fn` | 函数指针或 null | `MayContainStrongGc` 必载（2026-10-26）：后备追踪清扫时可变地拆除元素内的强 `gc` 边（next/03 §4.4、§6.4）；其余为 null |
| 9 | `is_direct_gc: bool` | 标量 | 实参是直接强指针 `gc U` / `gc? U` 时为真（2026-11-02 `P-01`）：泛型 `struct` 按 core/01 §4 排序键计算字段偏移要用，`trace_fn` 非空不足以判定（`Vec<gc U>` 也非空） |

> 2026-10-26：原 `gc_write_barrier_flag` 删除（next/03 写屏障随统一引用计数删除）；`gc U` 元素的计数由 `retain_fn` / `release_fn` 承担，与 `String` 同一套类型驱动生成。

**双模式逐指令等价不变式**：单态化（Release）与字典传递（Debug）两种编译模式，对同一程序点的 `retain` / `release` / `drop` 的**触发次数与先后顺序必须逐指令等价**（可观察析构时点不变式）；两模式允许的差异仅限于分派形式（静态直接调用 vs 描述符间接调用）与内联深度。该不变式是 Debug/Release 行为一致性的验收基准，随 vNext 推演与编译器落地逐点核验。

### 3.3 泛型约束见证字典 `JnWitnessDict` 与定义处严格约束检查（2026-11-01 `S1.5` 关闭 `01/🟠-3`）

为保证泛型函数在定义处完成 100% 静态类型与所有权检查、且在 Debug 字典传递模式下无需单态化即可分派 Trait 约束方法，编译器执行双层契约闭环：

1. **定义处静态边界拦截（`E0339` + 接收者三态校验）**：
   - 在泛型函数或泛型 `impl` 体内，对类型为裸泛型形参 `T`（或 `heap T`）的接收者 `x`：仅允许调用 `T` 的 Trait Bounds（含 `Ord` 自动蕴含的 `Eq`）中声明的实例方法、关联函数（`T.f(...)`）与 `@operator` 运算符；调用任何未在 Trait Bounds 中声明的方法/关联函数/运算符，或直接访问/赋值字段 `x.field`，在泛型定义处直接静态报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（类型集约束形参 `<T: A | B>` 的表达式位字段投影例外见本节第 3 条）；
   - **接收者三态强制校验**：Trait 约束方法的接收者模式（默认只读 `self` / `mut self` / `own self`）在泛型定义处直接绑定到 `x: T` 的调用点——对只读形参 `x: T` 调用 `mut self` 约束方法报 **`E0106_READONLY_PARAM_MUTATION`**，调用 `own self` 约束方法未写 `own` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**，消费后再次使用 `x` 报 **`E0201_USE_AFTER_OWN`**。
2. **运行期见证字典 `JnWitnessDict` 分派协议**：
   - 当泛型形参 `T` 带有 Trait 约束 `T: B_1 + ... + B_k` 时，Debug 字典传递模式除传入 `JnTypeDict`（负责尺寸、对齐、复制、析构与 GC 追踪）外，同步为每个约束传入对应的见证函数表 **`JnWitnessDict`**（函数指针数组按 Trait 方法声明序排列，与 `VTable` 第 `6..` 槽同构）。按实例判定（§1.5 IT-9）：实例化点按具体实参匹配 `impl` 实体生成见证表，`__td` 前导保持 impl 层在前、方法层在后；
   - 泛型体内对 `x.m(args...)` 或 `T.f(args...)` 的调用经 `JnWitnessDict` 间接分派（参考执行器 `jrt.ts` 中由 `TypeDict.allowedMethods` 与 `rt.callBound` / `rt.callBoundStatic` 强校验方法归属，任何越界调用立即以 `TypeConfusion` 拦截）。
3. **泛型类型并集约束 `<T: A | B>` 与类型集别名（2026-11-01 `P-17 v9` §2.4 落地）**：
   - **递归分类与位置门禁**：顶层 `type` 声明展开后含 `|`（或间接引用类型集别名如 `SignedInt`、`UnsignedInt`、`Int`、`Float`、`Numeric`）归类为 `TypeSetAlias`，仅允许出现在泛型类型形参约束位置 `<T: ...>` 或另一 `type` 右侧；用于变量、参数、返回值、字段等值类型位置报 **`E0343_TYPE_SET_IN_VALUE_POSITION`**；直接或间接循环引用报 **`E0342_CYCLIC_TYPE_OR_CONST`**；
   - **候选集规范化与定义处一致性**：将 `<T: ...>` 展开为按 `(PkgModKey, CanonicalTypeKey)` 字典序去重排序的确定性序列 $S = [\tau_0, \dots, \tau_{n-1}]$（交集为空集报 **`E0515_TRAIT_BOUND_UNSATISFIED`**）；函数体内对 `T` 的算符、字面量、字段访问、方法调用与关联常量须对每个 $\tau_i \in S$ 均合法且将 $\tau_i$ 还原为 `T` 后的返回类型与错误通道 `! E` 100% 精确相等；
   - **候选同名方法 / 关联函数签名一致（2026-11-28 用户裁定，台账 `D298`）**：经 `T` 调用的实例方法 `x.m(...)` 与关联函数 `T.f(...)`，各候选提供者（用户 `impl` 与内建方法同规则）的签名须逐位一致：形参个数、形参类型（候选类型自身按 `T` 还原后比较）、形参三态、`self` 有无与模态、泛型形参声明、错误通道与返回类型。任一不一致在调用点报 **`E0345_TYPE_MISMATCH`**，消息点名两个候选与不一致的位置。字面量实参不例外：`A.m(self, o: i64)` 与 `B.m(self, o: i32)` 上调用 `a.m(1)` 报 `E0345`；`A.m(mut self)` 与 `B.m(self)` 同报。需要时把各候选的签名写成一致。
   - **候选同名字段直接访问（本节第 1 条的例外；2026-12-02 拍板追认，台账 `G-46`）**：对类型集泛型形参 `<T: A | B>`（含经类型集别名展开）在表达式位置直接访问字段 `x.f`（包括读字段 `x.f`、可选链 `x?.f` 与可变实参 `mut x.f`）：
     1. **存在性**：每个候选 $\tau_i \in S$ 均须为含有字段 `f` 的结构体类型（泛型候选按其实例实参代入字段类型）；任一候选非结构体或缺少字段 `f` 时报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**；
     2. **跨候选类型一致**：各候选上字段 `f` 的类型必须逐位一致——先按候选自身替换（`Self` / $\tau_i \to T$）比较，若不一致再按具体类型（`Self` $\to \tau_i$）比较，两者均不一致时报 **`E0345_TYPE_MISMATCH`**（消息点名两个候选与字段类型差异）；
     3. **可见性**：存在性与类型一致性通过后，逐候选校验可见性，任一候选上的字段 `f` 对使用点不可见时报 **`E0519_FIELD_NOT_VISIBLE`**（见 [surface/02 §1.1](../surface/02_modules_and_blueprint.md) `FV-6`）；
     4. **赋值左值边界**：上述例外仅适用于表达式位置（`x.f`、`x?.f`、`mut x.f` 实参）；赋值语句左值 `x.f = v` 现行仍按本节第 1 条报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**，是否放开另由编译器台账 `D365` 跟踪。

```jenny
// ✅ 正例：各候选同名方法将候选类型自身还原为 T 后签名逐位一致
struct A { x: i64 }
struct B { x: i64 }
impl A {
  pub fn add(self, o: A) -> i64 { return self.x + o.x }
}
impl B {
  pub fn add(self, o: B) -> i64 { return self.x + o.x }
}
fn sum_pair<T: A | B>(a: T, b: T) -> i64 {
  return a.add(b)                 // 合法：还原为 T 后两候选签名均为 (self, o: T) -> i64
}
```

```jenny
// ❌ 反例：候选方法形参类型或 self 模态不一致，调用点报 E0345（字面量实参不例外）
struct A { x: i64 }
struct B { x: i64 }
impl A {
  fn step(self, o: i64) -> i64 { return self.x + o }
  fn bump(mut self) -> i64 {
    self.x = self.x + 1
    return self.x
  }
}
impl B {
  fn step(self, o: i32) -> i64 { return self.x + o.as<i64>() }
  fn bump(self) -> i64 { return self.x }
}
fn bad_param<T: A | B>(a: T) -> i64 {
  return a.step(1)                // 拒（E0345）：第 1 个形参类型不一致（i64 vs i32）
}
fn bad_self<T: A | B>(mut a: T) -> i64 {
  return a.bump()                 // 拒（E0345）：self 模态不一致（mut vs self）
}
```
   - **类型集约束形参上的字面量逐候选判（2026-11-16 台账 `D86`，用户裁定 ①）**：字面量进入类型集约束的形参 `T`（`return 1`、`val x: T = 1`、实参、二元运算、比较、取负）时，在每个候选 $\tau_i$ 下各按 [core/01 §1.1](../core/01_types.md) 的普通字面量定型规则判一次，**全部成立才接受**；有一个不成立就报该候选下本来的码（整数越界、浮点进整数是 `E0313`，种类不容是 `E0345`），消息点名候选。`fn f<T: i64 | i32>(x: T) -> T { return 1 }` 接受；`fn g<T: i64 | u8>(x: T) -> T { return 300 }` 报 `E0313`（点名 `u8`）；`<T: i64 | f64>` 上整数字面量 `1` 在两个候选下都合法，`1.5` 在 `i64` 下不成立。内建类型集别名（`SignedInt` 等）同理逐候选。
   - **字典传递 ABI（`__ts_<Param>: u32`）与 `EffectSummary.setCalls`**：在 Debug 字典传递模式下，不改动 `JnTypeDict` 槽位，而是按 `.jni` 签名唯一决定的候选序列 $S_j$ 传入候选序号见证参数 **`uint32_t __ts_Tj`**（取值 $k \in [0, |S_j|)$），被调函数体内按 `switch (__ts_Tj)` $O(1)$ 分派；编译期效果推导在 `EffectSummary` 中记录参数化依赖 **`setCalls: [(T_j, op)]`**（见 [core/04 §5.1](../core/04_errors_and_effects.md)）。
4. **受控常量泛型参数 `<T, const N: IntType>`（2026-11-01 `P-17 v9` §2.5 落地）**：
   - **允许的常量形参类型**：严格限定为 **12 个离散值类型/别名**（8 个定宽整数 `i8..u64`、2 个平台字长别名 `isize`/`usize`、`bool`、`char`），禁止浮点数或结构体；
   - **编译期求值与传递**：常量实参（及 `[N]T` 长度位）须通过 CTFE 求值为确定常量（非常量、整数除零/溢出或数组长度 $N < 0$ 报 **`E0344_NON_CONST_EXPR`**）；两个实例相等当且仅当类型实参与求值后的常量值均相等（如 `[4]i32` 与 `[2 + 2]i32` 同型）；在 Debug 字典传递模式下，每个常量形参 `const N: T_c` 作为独立标量形参 **`__const_N: T_c`** 传入。

### 3.4 泛型函数名作值（2026-11-04 `S2.1b-3` / `R9-M5` 用户裁定；2026-11-06 用户确认）

泛型函数的名字出现在值位置（不作被调）时，类型实参由**期望的 `fn` 类型**确定：

1. 期望类型必须是 `fn` 类型（绑定标注、`fn` 形参、`return` 等），形参个数与模式须一致；形参类型与返回类型逐位合一，得到各类型实参。实参位的期望类型先按外层被调的实例化代入（`ap<T>(g: fn(T) -> usize, a: T)` 以 `ap(szv, n)` 调用、`n: i32` 时，`szv` 的期望类型是 `fn(i32) -> usize`）。
2. 代入后的签名须与期望类型逐位相同；约束（trait bound、类型集）照常校验（`E0515`）。
3. 期望类型缺失、不是 `fn` 类型、形参个数不符、有类型形参绑不出或代入后不符，报 `E0345_TYPE_MISMATCH`。
4. 字典传递模式下，作值点按绑定结果补齐 `__td` / `__ts` 前导，得到的函数值与同签名的非泛型函数值调用约定相同。
5. **位置不限于单个值位**（2026-11-15，台账 D117）：元组 / 数组字面量的元素位（`return (1, gid)`、`val a: [2]fn(i64) -> i64 = [gid, gid]`）按元素位的期望类型逐项走同一套规则；同一个泛型函数在不同元素位可以实例化成不同类型（`(gid, gid)` 进 `(fn(i64) -> i64, fn(bool) -> bool)`）。期望类型能绑出全部类型实参就接受，绑不出或代入后与期望不符报 `E0345`，**不允许内部错误**——泛型函数值的类型是实例化后的 `fn` 类型，在作值点写到节点上，不依赖调用方之后再推一遍。

```jenny
fn szv<T>(a: T) -> usize { return sizeof<T>() }
fn ap<T>(g: fn(T) -> usize, a: T) -> usize { return g(a) }
fn demo() -> usize {
  val g: fn(i32) -> usize = szv     // T := i32
  val m: u8 = 1
  return g(1) + ap(szv, m)          // 4 + 1
}
```

### 3.5 泛型调用的类型实参推断：期望类型与实参谁优先（2026-11-15 用户裁定，台账 D116）

泛型调用（自由函数、方法、关联函数、枚举 / 结构构造）的类型实参按下面的顺序定，**这个顺序只有一处定义**（检查器的实例化函数 `instantiateSig`；规则检查与兼容检查共用）：

1. **显式类型实参**（`g<i64>(…)`）已定，不再与别的来源合一；
2. **期望类型对返回类型合一**，优先于按实参推导（`val v: Vec<i64> = Vec.new()` 无实参，靠它）。期望类型先去掉两层与 `T` 无关的壳：
   - **错误通道**：去向是 `T ! E` 时按 `T` 定型，错误通道的提升由 `ResultLift` 另记（D106）；
   - **可空层**：去向是 `T?`、而返回类型本身**不可空**时，那一层 `?` 不属于 `T`——值先按 `T` 定型、再经 `NullLift` 提升到可空，与 `val k: i64? = v`（`v: i64`）同口径。这一层期望只作**后备**：先由实参推出类型实参，实参没绑出来的形参才用去掉 `?` 的期望合一；
3. **按实参合一**；字面量的自然类型不参与冲突；已有静态类型的实参再绑出不同类型才是冲突（`E0345`）；
4. 约束（trait bound、类型集）照常校验（`E0515`）。

**`null` 字面量不参与类型实参推断**（台账 `D122`，用户 2026-11-16 裁定）：类型实参只能由 `null` 决定时必须显式写——`gid(null)` 进 `i64?` 去向不接受（期望把 `T` 定成 `i64`，`null` 进不去），写 `gid<i64?>(null)`；`choose(c, null, v)` 同理写 `choose<i64?>(c, null, v)`。`null` 实参落在类型形参位上而报 `E0345` 时，诊断与修复建议指向“显式写类型实参”，码不变。无实参、返回裸 `T` 的调用进可空去向仍按上面的后备步骤绑 `T`（`val k: S? = make()` 绑 `T = S`）。

例：`fn f(v: i64) -> i64? { return gid(v) }`、`val k: i64? = gid(v)`、`consume(gid(v))`（`consume` 收 `i64?`）都由实参推出 `T = i64`，再提升到 `i64?`，零诊断；实参类型与 `T?` 的内层不符（`gid(b)`，`b: bool`，进 `i64?`）仍报 `E0345`；实参本身可空（`gid(n)`，`n: i64?`）时 `T := i64?`，无需提升。

---

## 4. 编译器合成特征与双轨通用容器（`Vec<T>` / `Map<K, V>`）（L0 特征判定 + L1 容器矩阵）

> 本节按 S2-PATCH-5/9 整节重写：删除 `Mutate` 特征、特征表对齐 MVP 版本（`String ∈ SharedValue`）、`#if` 改为 `@spin if`、旧卷误用的定长 `Array<T>` 全部改为可扩容的 `Vec<T>`（S1-PATCH-13）、长度/容量统一 `i64`（S1-PATCH-1）。

### 4.1 五特征自动推导表（vNext 版，对齐 MVP core/01/02）

为了避免标准库分裂为"原生版容器"与"GC 版容器"，编译器在类型检查阶段自动为所有类型 `T` 推导以下底层正交内建特征（Intrinsic Traits），全部可由字段递归判定，零用户标注：

| 特征 | 定义 | 典型成员 |
| :--- | :--- | :--- |
| `TrivialCopy` | 纯位模式，按位拷贝即语义拷贝，无析构义务 | 标量、`bool`、定长数组 `[N]i64`、纯标量 struct（如 `Vec3`） |
| `UniqueMove` | 含唯一所有权资源，移动必须显式 `own`，赋值即转移 | `heap U`、`Vec<T>`、`StringBuf`、含 `heap U` 字段的 struct、主柄 `handle(own) U` |
| `SharedValue` | 赋值自动 `retain` 共享拷贝（零 `E0211` 报错），`own` 为零计数移动 | **`String`（S1-PATCH-12 裁定归此类）**、`gc T`、`shared(mode) T` |
| `GcTrace`（vNext 新增，随 GC 回归） | 本身为 `gc U` 或内部含有 `gc U` 的类型；2026-10-26 起按 `MayContainStrongGc` 判定（擦除类型 `heap fn` / `heap dyn` 保守为真，除非构造点能证明不含 `gc`；泛型定义处与实例化后各查一次，next/03 §11 第 1 条） | `gc User`、含 `gc U` 字段的 struct、`gc dyn Trait` |
| `NeedsDrop` | $\text{UniqueMove} \lor \text{SharedValue} \lor$ 定义了 `pub fn drop(own self)` | 上两类的并集加自定义 drop |

判定规则（沿用 MVP core/02 §1，扩一条）：

- **句柄的谓词**（P-20 `P20-R7`，2026-11-11 拍板；本节即 `Send` / `Sync` 判定的落点之一，§4.3 的擦除载体封闭表没有 `handle` 行，不在那里增行）：主柄 `handle(own) T` 为 $\text{UniqueMove} \land \text{NeedsDrop}$（`¬TrivialCopy`，转移须写 `own`），$\lnot\text{Send} \land \lnot\text{Sync}$（句柄表域私有、计数非原子）；弱柄 `handle T` 为 $\text{TrivialCopy} \land \lnot\text{NeedsDrop}$，同样 $\lnot\text{Send} \land \lnot\text{Sync}$。两者的 `DomainBound`、`ArenaStorable`、`TreeOnly` 判定分别见 next/02 §5.1、next/04 §6.2、next/05 §5.3；原单一 `handle T` 行已拆为这两行。

- 三特征互斥判定优先级：$\text{NeedsDrop} \supseteq \text{UniqueMove} \cup \text{SharedValue}$；一个类型不可同时满足 $\text{UniqueMove}$ 与 $\text{SharedValue}$；
- **`GcTrace` 与前四者正交**：`gc T` 同时满足 $\text{SharedValue} \land \text{GcTrace}$（共享语义 + GC 追踪义务）；容器实现须分别响应"所有权/计数协议"与"追踪/拆边协议"（`trace_fn` / `detach_fn`，next/03 §7）两个维度；
- **抽象形参判定层级**（2026-10-26，收口裁定 K1；关闭台账 01/🟠-4、SI-14 定义处部分）：
  1. **所有权操作**：泛型定义处，对没有约束的形参 `T` 按**最保守假设**判定：$\text{UniqueMove} \land \text{NeedsDrop} \land \lnot\text{Send} \land \lnot\text{Sync}$——复制（`val y = x`）报 `E0211`，`own` 移交照常，析构经类型字典 `drop_fn`（显式 `drop x` 同样经 `drop_fn`，平凡实例为空操作，实例化处不报 `E0221`，core/02 §3.4 第 6 条，2026-10-26），`T` 的值不得进入要求 `Send` 的位置；代码生成按字典处理计数与追踪（`retain_fn` / `trace_fn` / `detach_fn` 对不需要的类型为 null）；
  2. 声明了内建标记约束的形参按约束放行：`<T: NonView>` 排除视图可作容器元素；`<T: Boxable>` 排除视图、引用构造器与 `T?` 可直接作引用构造器内层；`<T: ArenaStorable>` 可存入 Arena 并经超 trait 自动蕴含 `TrivialCopy` 与 `NonView`（`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）；`<T: TrivialCopy>` 可按位复制且无析构义务（自动蕴含 `NonView`）；`<T: SharedValue>` 复制即 `retain`（自动蕴含 `NonView`）；`<T: UniqueMove>` 满足唯一移动；`<T: Send>` / `<T: Sync>` 同 next/02 §5.1 第 12 行（均自动蕴含 `NonView`）；
  3. `@spin if T is <特征>` 分支内按收窄后的特征判定（标准库容器的特征分流即依赖此条，§4.2）；
  3′. **约束不经自动脱壳满足**（2026-10-28 落地，M-K3-03，C-80）：接收者自动脱壳（core/02 §2.5）只作用于方法调用的接收者；`gc U` / `heap U` 作类型实参时，不因 `U` 实现了某 trait 而满足 `T: Trait` 约束——`gc U` 自身须实现该 trait；
  3″. **经类型形参约束的调用用签名契约**（2026-10-28 落地，M-K1-06）：泛型体内经约束调用（`x.m()`，`x: T: Trait`）的视图流按 `FlowContract` 计算，`dyn` 方法与函数值同理（core/03 §3.6）；
  4. **两类判定的时机不同**（[19 号推演](../tests/19_memory_closure_dry_run.md) 19/D-1；2026-11-22 `P-33` 修订；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）：
     - 所有权操作与 `NonView` / `Boxable` / `ArenaStorable` 边界（第 1–3 条）：定义处按签名与保守假设检查（容器元素要求 `NonView`，引用构造器直接内层要求 `Boxable`，`arena T` 同时要求 `ArenaStorable`、`arena []T` 仅要求元素 `ArenaStorable`，缺约束报 `E0515`；调用点按签名校验实参），跨模块纯 `.jni` 蓝图与三编译模式均在定义处闭环；
     - 视图（2026-10-26 全量推演 C-03）：未排除视图的类型形参按“可能是视图”参与 core/03 §3.3a 被调方规则（可作写入 `mut` 位置的视图源，其 Origin 计为该形参）；调用方规则按实例化后的类型判定，泛型实例自动覆盖；
     - 其余两阶段类型良构谓词——`TreeOnly` 非树宿主禁令（next/05 §5.3，2026-10-26；2026-10-28 由 `ContainsGuard` 并入）、`DomainBound`（next/02 §5.1）、泛型外层 `?` 与无约束泛型别名展开的构造器组合矩阵（`E0305`，next/00 §1.7.1）、含 `gc` 类型的钩子禁令 `E0213`（next/03 §11 第 3 条）、以及泛型体内 `typeid<T>()` 的 `¬IsView(T)` 约束（`E0340`，§2.2；`P-35` 移除 `ContainsBrand`）：定义处只检查写出的具体类型，涉及形参的部分**推迟到实例化后检查**，违者在实例化点报错并指向定义（`ArenaStorable` 已随 `P-33 §9` 移出本名单）。
  示例：`pub fn dup<T: TrivialCopy>(x: T) -> (T, T) { val y = x  return (x, y) }`；不写约束则 `val y = x` 报 `E0211`。
- **`Mutate` 特征已删除**（S2-PATCH-5 方案 a）：`mut self` 的可变性由参数三态与 `E0106` 静态表达，不属于类型特征，也不属于 effect 标签（MVP core/04 §5.2 标签集 11→6 已同步删除）。

### 4.3 谓词封闭表：擦除载体上的类型谓词（2026-10-28 落地，M-K4-01、M-K4-04、M-K5-06；单一出处）

不透明载体（`heap dyn`、`heap fn`、`gc dyn`、`gc fn`、冷 `Fiber`）擦去了具体内容，按类型结构归纳的谓词在载体上必须另给答案。本节对每个谓词规定封闭方式；core/00 §4.1 引用矩阵与 A12 受限宿主表中涉及载体的格子由本表推出。

**六种封闭策略**：

| 代号 | 策略 | 类型层答案 | 擦除后靠什么保证 |
| :-: | :--- | :--- | :--- |
| **F** | 固定 | 由载体类型本身决定，与内容无关 | 无需 |
| **R** | 构造点拒绝 | 恒为假 | 内容满足谓词的具体类型在擦除点被拒绝 |
| **D** | 保守 + 描述符 | 保守为真，构造点能证明不含时可为假 | 载体头部携带运行期描述符（`drop_and_dealloc`、`trace_fn`、`detach_fn`） |
| **P** | 构造点许可证明 | 类型层为假；仅在构造点可见的静态执行点放行 | 离开构造点后无法再证明，只能按假处理 |
| **V** | 值属性 | 类型层保守为真；构造点可判豁免 | 豁免只在构造点成立（core/03 §1.1 两分） |
| **E** | 擦除禁止 | — | 该存储类别不提供此载体（`E0304`） |

**封闭表**：

| 谓词 ↓ / 载体 → | `heap dyn` | `heap fn` | `gc dyn` | `gc fn` | 冷 `Fiber` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `IsView` | R：假（`E0203`） | R：假（借用捕获不得进入，`E0205`） | R：假 | R：假（只收零捕获、`[copy x]`（`TrivialCopy ∨ SharedValue`）与 `[own v]`（`¬TreeOnly`，违者 `E0335`）；裸写 `[x]` 报 `E0205`，`Q10`） | V：有借用时为视图，零借用豁免只在调用点判定（core/03 §1.1） |
| `IsExclusiveView`（`P-38`，基础：`mut []T`、`mut dyn Trait`；对元组/可空/结果结构传染） | R：假（`E0203`） | R：假（`E0205`） | R：假 | R：假 | F：假（泛型实参同时受 `¬IsExclusiveView` 报 `E0515`） |
| `TreeOnly` | R：假（`E0335`） | R：假（`E0335`） | R：假 | R：假 | F：真（S3-b，只留在树形存储） |
| `MayContainStrongGc` | D：保守真；vtable 头携带 `trace_fn` / `detach_fn`（next/03 §7） | D：同左，环境盒头部 | F：真 | F：真 | F：假（帧在创建时自登记根，next/03 §3.3） |
| `NeedsDrop` | F：真（vtable `drop_and_dealloc`） | F：真 | F：真 | F：真 | F：真 |
| `Send` | P：投递入口构造点逐个检查具体类型，并查被擦除体的域局部推导事实（next/02 §5.1 第 9 行） | P：同左，逐个检查捕获项 | F：假 | F：假 | P：零借用且帧 `Send`（next/02 §5.1 第 10 行） |
| `Sync` | F：假 | F：假 | F：假 | F：假 | F：假 |
| `ArenaStorable`（可作约束，`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地） | F：假（`E0327`）；`arena dyn` 为 E | F：假；`arena fn` 为 E | F：假 | F：假 | F：假 |
| `DomainBound` | D：保守真，构造点能证明具体类型不含域绑定内容时为假（next/02 §5.1） | D：同左 | F：真 | F：真 | D：保守真 |
| 域局部推导事实（`AllocGC`、`AllocHandle`、`AccessDomainLocal`） | P：擦除点把被擦除体的事实并入外围函数推导集（core/04 §5.1）；`Send` 证明另查（上行） | P：同左 | F：真（本身域绑定） | F：真 | P：投递入口直接检查帧的推导集（next/02 §2 `WorkStealing` 行、§5.1 第 10 行） |
| ~~品牌~~（`P-35` 已移除） | — | — | — | — | 已随 `P-35`（2026-11-24 拍板，`S2.3-1b`）整体移除，不再存在品牌擦除或帧内品牌 |

**封闭不变式（K4-I1）**：对表中每一格，载体值在任一位置上对谓词 `P` 的答案都不会被擦除绕过——不存在一个具体内容 `c`，使 `P(c)` 为真、经擦除放入载体后、某个依赖 `¬P` 的检查点放行了该载体。F 与内容无关；R 依赖下面的擦除入口清单完备；D 由描述符在运行期承接；P 只认构造点的证明；V 同 core/03 §1.1 两分。

**擦除入口清单**（R 策略的完备性依据；清单之外的擦除方式即本表缺口，须同批补行）：

| 入口 | 产生的载体 |
| :--- | :--- |
| 调用处隐式擦除（`v: T` / `heap T` → `heap dyn`；`gc T` → `gc dyn`） | `heap dyn`、`gc dyn` |
| `new heap` / `new gc` 的构造式，结果类型为 `dyn` | 同上 |
| `new heap fn[…]`、`new gc fn[…]` 闭包字面量 | `heap fn`、`gc fn` |
| `heap fn <: fn` 子类型适配（只借用、不擦除新内容） | 不产生新内容，无需检查 |
| `async fn` 调用 | 冷 `Fiber` |

**载体登记义务**：新增任一不透明载体或白盒原始缓冲，须在定义处登记：类别（不透明载体 / 透明手写载体）、本表的一行、描述符能力（`drop`、`trace_fn`、`detach_fn` 及是否覆盖全部活槽）、擦除入口。

### 4.2 容器是值：缓冲区归容器，元素决定追踪（2026-10-25 表面统一 S5 重写）

> 改写理由：原表把 `heap Vec<…>` / `gc Vec<…>` 写成四种“容器拓扑”，并称 `gc Vec<gc User>` 的缓冲区在托管堆，与 MVP 模型（core/00 §3.2：`Vec<T>` / `String` 的头部放在持有者所在处，缓冲区由容器自己管理）及 [next/03 §3](./03_gc_and_managed_heap.md) 复合根机制矛盾（[`new` 提案](../../../plan/archive/new_expression_proposal.md) §4）。

**`Vec<T>` 是值**：24B 头部（`buf` / `len` / `cap`）放在持有者所在处——栈、struct 字段、另一个容器的槽位；连续缓冲区由容器自己分配并固定在**原生堆**；元素类型 `T` 决定缓冲区的管理策略：

| 元素类型 | 缓冲区 | 元素管理 |
| :--- | :--- | :--- |
| `Vec<Vec3>`（`TrivialCopy` 元素） | 原生堆 | 纯连续字节块，扩容 `realloc`，销毁时一次性释放（元素级析构分支被 `@spin if` 静态裁剪） |
| `Vec<heap AudioChunk>`（`UniqueMove` 元素） | 原生堆 | 销毁容器时逐元素析构 |
| `Vec<gc User>`（`GcTrace` 元素，vNext） | 原生堆，登记为复合根（`composite_roots`，next/03 §3） | GC 经复合根追踪元素；适用同构指针擦除（§3 第 1 条） |

**持有者决定头部位置，不决定缓冲区位置**：容器作为 struct 字段被 `gc` 对象持有时（`gc Doc`，`Doc { items: Vec<gc User> }`），头部在托管对象内、缓冲区仍在原生堆，托管对象终结时由合成析构释放缓冲区。确需把容器本身装盒写 `val v: heap Vec<i64> = new heap Vec.new()`（少见）；`gc Vec<…>` 同理只是“托管对象里放了一个 `Vec` 头部”。arena 内容器的缓冲区归属见 [next/04](./04_arena.md) §8.2：冻结时元素搬入 arena 缓冲区、原堆缓冲区释放、此后只读（附录第 20 条已关闭）。

容器实现内部以编译期元编程分流特征分支（统一使用 `@spin if`，旧 `#if` 语法已废除）：

```jenny fragment
// std 容器内部的特征分流示意（白盒实现层）
pub fn push(mut self, own elem: T) -> void {
    ...
    @spin if T is GcTrace {
        // 缓冲区挂 composite_roots（供后备追踪）；元素计数走下面的 SharedValue 分支
    }
    @spin if T is SharedValue {
        // own 移入只搬位模式，不 retain（own 是零计数易主，core/02 §2.2）；
        // 只有从借用源复制进槽位（如 push_copy / extend_from）时才 retain_fn + 浅拷贝（2026-10-26 全量推演 C-37）
    }
}
```

---

## 5. 规范性正反例语料（推演与回归验收的锚点）

### 5.1 正例（合法用法）

```jenny fragment
// ✅ 正例 1：空块盖章（已有方法签名全覆盖，零转发样板）
//           关联类型不属于方法覆盖——含 `type` 成员的 trait 须在 impl 块内显式绑定
pub struct JsonCodec {
    pub version: i64,
}
pub struct JsonFrame {
    pub len: i64,
}
impl Codec for JsonCodec {
    type Frame = JsonFrame                // S1-10：关联类型绑定（缺绑定报 E0511）
}

// ✅ 正例 2：栈值隐式向上擦除（借用锚定词法宿主）
var btn = Button { width: 3, height: 4 }
print(render_element(btn, mut canvas))

// ✅ 正例 3：gc T 值擦除为 gc dyn Trait（托管多态指针）
val w: gc dyn Drawable = my_gc_btn

// ✅ 正例 4：向下转型借用绑定（S2-PATCH-4）
if elem is Button(b) { print(b.width) }

// ✅ 正例 5：消费型模式绑定（位置值可消费）
res catch err {
    if err is IoError.Failed(own pkt) { sink(own pkt) }   // pkt 获得完整所有权
}
```

### 5.2 反例（必须静态拦截的违规写法）

```jenny fragment
// ❌ 反例 1：gc T 值擦除为栈借用 dyn Trait（E0215 多别名变体，S2-PATCH-1）
render_element(my_gc_btn, mut canvas)     // 拒：gc T 值只许擦除为 gc dyn Drawable

// ❌ 反例 2：own 向下转型借用绑定（E0211 绑定变体）
if elem is Button(b) { sink(own b) }      // 拒：b 是借用绑定

// ❌ 反例 3：里氏推导集子集律违例（E0506）
// trait 定义包 allow_effects = ["FileSystem"]，实现体推导集含 Net
impl StorageEngine for NetBackedStore {
    pub fn put(mut self, key: str, value: []u8) -> void ! StoreError {
        net.replicate(key, value)         // 拒：推导集 ∋ Net ⊄ 上限 {FileSystem}
    }
}

// ❌ 反例 4：旧语法残留（S2-PATCH-9，E0105 / E0315）
// #if T is UniqueMove { ... }            // 拒：#if 已废除，写 @spin if
// val a: Array<i64> = ...                // 拒：定长 Array<T> 已砍，用 Vec<T> 或 [N]i64
```

---

## 附录 A：本卷改写点与 GAP 溯源对照表

| 计划 §3 改写点 | 落地位置 | 溯源 |
| :--- | :--- | :--- |
| ① 全卷删 `effects [...]` 签名子句；里氏法则一改写为推导集子集律 | §1.3 示例（脚注 1）、§1.4.3 法则一（脚注 2） | MVP core/04 §5 effect 推导制（2026-10-21 裁定） |
| ② S2-PATCH-1：`gc T` 值只许擦除为 `gc dyn Trait` | §2.1 表格 + 擦除限制段（脚注 4：理由由"GC 搬迁悬垂"更替为"多别名绕过冻结公理"） | S2-GAP-1；GC 计划 §1/§2.5 |
| ③ S2-PATCH-3：`gc dyn` 16B `{data_ptr, vtable}` 成立 | §2.1 表格 `gc dyn` 行（脚注 3） | S2-GAP-3；GC 计划 §2.1/§3 |
| ④ S2-PATCH-4：向下转型绑定 = 借用绑定；`own` 消费绑定可用 | §2.3（脚注 5） | S2-GAP-4；core/02 §4.6；core/04 §2.3 |
| ⑤ S2-PATCH-5/9：删 `Mutate`、五特征表对齐 MVP、`#if`→`@spin if`、`Array`→`Vec`、`usize`→`i64` | §4.1/§4.2 整节重写 | S2-GAP-5/9；S1-PATCH-1/12/13 |
| ⑥ S2-PATCH-6：`JnTypeDict`（现为十元组）+ `JnWitnessDict` 见证字典 + 双模式逐指令等价不变式 | §3.2、§3.3 | S2-GAP-6；01/🟠-3 |

## 附录 B：历史待裁定项归档（已全部关闭）

1. ~~**`E0509`（行为退化）的归宿**~~ **已关闭（2026-11-01 `S1.5`）**：跨版本行为退化需要新旧双版本构建图差分，不属单次编译期静态诊断；`E0509_SEMVER_BEHAVIORAL_REGRESSION` 已从 `next/08` 正式退役，移交 `spindle semver-check` 发布审计工具链（§1.4.3）。
2. ~~**抽象 trait 方法效果上限的表达粒度**~~ **已关闭（2026-11-01 `S1.5`）**：正式锁定以 trait 定义包 `Tapestry.toml` `[package] allow_effects` 授予集作为该包 `pub trait` 的静态效果上限（`E0506`），配合泛型约束调用的参数化 `EffectSummary`（`01/🟠-2`）与 `dyn Trait` 虚调用推导规则（`01/🟠-1`），无需在函数签名重新引入逐方法 `effects` 子句（§1.4.3）。
3. ~~**`dyn Trait` 参数与 `for` 遍历的交互**~~ **已关闭（2026-10-26）**：收口裁定 K4 定为首版不放宽 `E0215`，`gc T` 值 → 栈 `dyn Trait` 维持禁止；经 `gc` 路径的借用另由 next/03 §8.6 访问独占覆盖。原文：（§2.1 脚注 4 的边界）GC 计划 §2.5 留有开放问题"是否可放宽为允许从 `gc T` 借视图（要求视图活跃区间内源对象存在词法根且容器结构只读）"——若该放宽成立，`gc T` 值 → `dyn Trait` 的限制是否同步放宽，随 GC 阶段 1 dry-run 一并裁定，本卷当前取禁止（保守）。
