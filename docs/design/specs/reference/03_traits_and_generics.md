# 第 03 章：Trait、运算符重载、动态分发与泛型（Traits, Operators, Dynamic Dispatch & Generics）

> **短代号**：`R03` ｜ **所属篇**：第一篇 · 语言基础与模块表面 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：Trait 契约系统、关联类型与约束别名、自动合成协议与 `@operator` 14 算符、里氏契约子类型、`impl` 目标模式与不相交特化、三态动态分发胖指针与安全向下转型、三位一体泛型编译与 `JnTypeDict` / `JnWitnessDict`、五特征自动推导与擦除载体谓词封闭表的权威正文；`delegate` 委托子句当前受 `E0109` 门禁，并发 `Fiber` / `shared` 衔接随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效。
> **引用纪律**：本章为多态与泛型系统的权威正文；类型底座与组合矩阵见 [`R02`](./02_type_system.md)，所有权与视图见 [`R08`](./08_ownership_and_borrowing.md)–[`R09`](./09_views_and_origin.md)，效果推导见 [`R04 §5`](./04_errors_and_effects.md)，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. Trait 契约系统

### 1.1 Trait 声明、默认实现、关联类型投影与孤儿规则

- **关联类型声明与实现绑定（Associated Types）**：
  1. **声明**：支持在 `trait` 体中声明抽象关联类型 `type Name`（可附带特征约束，如 `type Frame: Send`；文法见 [`R14 附录 A`](./14_grammar_reference.md) `AssocTypeDecl`）；
  2. **实现绑定**：在 `impl Trait for Type` 块中，必须通过 `type Name = ConcreteType`（文法 `AssocTypeBinding`）为该 `trait` 声明的每个关联类型绑定具体类型（若 `Type` 自身已声明同名关联项或由空块盖章继承除外），且 `ConcreteType` 必须满足 `trait` 中声明的关联类型约束；缺失关联类型绑定、签名不匹配或在 `impl Trait for Type` 中编写该 `trait` 未声明的额外关联类型绑定（如 `type Extra = i64`）均报 `E0511_IMPL_TRAIT_METHOD_MISSING`。在配对 `.jni` / `.jn` 模块中，已在 `.jni` `impl` 声明的 `type Name = ConcreteType` 绑定由前端权威合并自动沿用，`.jn` 无需重述（省略不报 `E0511`；重述一律报 `E0317_DUPLICATE_NAME`，见 [`R05 §1`](./05_modules_blueprints_and_stdlib_surface.md)）。`Type` 是目标模式，良构规则见 §1.5 `IT-1`；
  3. **点号类型投影与归一（`Self.Name` / `T.Name`）**：在 `trait` 声明及 `impl` 块内部可通过 `Self.Name` 引用关联类型，在泛型函数签名与函数体中一律通过点号路径 **`T.Name`** 访问类型形参 `T` 的关联类型（支持多级投影如 `T.Iter.Item`，见 [`R05 §4`](./05_modules_blueprints_and_stdlib_surface.md)）。当 `T` 已知为具体类型 `ConcreteT` 且存在唯一匹配 `ConcreteT` 的 `impl Trait` 实体（唯一性由 §1.5 `IT-4` 不相交保证）将 `Name` 绑定为 `U` 时，类型检查器将 `ConcreteT.Name`（及 `impl` 内的 `Self.Name`）自动归一为具体类型 `U`；若存在多个匹配 `ConcreteT` 的 `impl` 绑定同名关联类型 `Name` 产生歧义，则不归一并在声明 / 类型位报 `E0345_TYPE_MISMATCH`。
- **内建标记特征（`NonView` / `Boxable` / `ArenaStorable` / `TrivialCopy` / `SharedValue` / `UniqueMove` / `Send` / `Sync` / `FfiSafe`）**：
  - `NonView` 表示非视图类型（`¬IsView(T)`），为内建容器元素（`Vec<T: NonView>`、`SlotBuf<T: NonView>`、`SlotPut<T: NonView>`）、`Phantom<T: NonView>` 及 `raw T` / `raw(mut) T` 的泛型定义处约束；`Boxable: NonView` 表示可直接作为非 `raw` 引用构造器内层载荷的类型（`¬IsView(T) ∧ ¬IsRefCtor(T) ∧ ¬IsNullable(T)`），经约束闭包自动蕴含 `NonView`；`ArenaStorable: TrivialCopy` 表示可存入 Arena 的平凡非视图类型，经约束闭包自动蕴含 `TrivialCopy` 与 `NonView`；`FfiSafe: TrivialCopy` 表示全位模式合法的 C ABI 互操作类型（12 个数值标量与 `isize`/`usize`、`raw`/`raw(mut)`/`raw?`/`raw(mut)?`〔内层 `FfiSafe ∨ void`〕及 `[N]U`〔`FfiSafe(U)`〕；明确排除 `bool`、`char`、`enum`、`Phantom<T>` 与普通结构体），经约束闭包自动蕴含 `TrivialCopy` 与 `NonView`；
  - `Send`、`Sync`、`SharedValue`、`TrivialCopy` 均在 `marker.jni` 中声明超特征 `: NonView`（视图不属于 `TrivialCopy`，见 [`R08 §1`](./08_ownership_and_borrowing.md)），经约束闭包自动满足 `NonView`；
  - 全部 9 项内建自动标记均由编译器自动结构归纳（`Send` / `Sync` 判定表见 [`R06 §6.1`](./06_memory_model_and_axioms.md)，特征四分见 §4.1），用户手写 `impl` 报 `E0513_ORPHAN_IMPL`，不可用作 `dyn` 特征对象（报 `E0343_TYPE_SET_IN_VALUE_POSITION`）；
  - **用户 `trait` 的受控标记超 trait 例外**：允许用户 `trait` 声明以 `NonView` / `Boxable` / `ArenaStorable`（及 `+` 组合）作为超 trait（如 `trait Rep: NonView { fn all(self) -> Vec<Self> }`），使 `Self` 在签名与默认方法体及 `<T: Rep>` 调用方经约束闭包自动获得对应标记；`impl Rep for X` 处校验 `X` 满足声明的标记超 trait（违者报 `E0515`）；`:` 右侧出现用户 trait、协议 trait（如 `Eq`）、其他未放开标记（如 `Send`）或约束别名仍报 `E0105`。
- **包级孤儿规则与内建属主（Package-Level Coherence & `<builtin>`）**：
  1. **跨包 `impl Trait for Type`**：必须定义在 **`Trait` 所属的包（Package）** 或 **`Type` 所属的包** 内部，既不在 `Trait` 所属包也不在 `Type` 所属包声明时报 `E0513_ORPHAN_IMPL`；
  2. **语言内建类型与特征属主（`ownerPkg = "<builtin>"`，[`R17`](./17_builtins_registry.md)）**：用户包对非本包名义类型（含内建名义类型 `Vec<T>`、`String`、`SlotBuf<T>`、`SlotPut<T>`、`Range<T>`、`RangeInclusive<T>`、`Ordering`、`AnyError`、`BoundsError`、`CastError`、`StrError`、`BumpArena` 等）编写固有 `impl`、或手动 `impl` 内建自动标记特征、或为内建类型实现内建特征（`impl BuiltinTrait for BuiltinType`）时，均报 `E0513_ORPHAN_IMPL`；对关键字原语或切片（`i64`、`str`、`[]T`、`mut []T`）直接写固有 `impl` 在语法解析阶段报 `E0105_PARSE_ERROR`；经类型别名写固有 `impl`（如 `impl Alias` / `impl<...> Alias<...>`）按 §1.5 `IT-1(f)` 先展开类型别名后按真实目标类型判——展开为本包用户名义类型（`struct` / `enum` / `error`）时按直接写法的现行规则放行，展开为引用构造器时按 `IT-1(h)` 在语义层报 `E0516_IMPL_TARGET_MALFORMED`，展开为外包名义类型、内建名义类型或原语 / 切片 / 非名义类型（如 `i64`、`str`、`[]T`、`mut []T`、元组、数组、可空、结果、函数、`dyn`）时在语义层统一报 `E0513_ORPHAN_IMPL`；
  3. **允许为内建类型实现本包自定义 `Trait`**：当 `MyTrait` 声明于当前用户包时，`impl MyTrait for Vec<i64>`、`impl MyTrait for i64` 满足孤儿规则（`Trait` 属于本包），合法放行；
  4. **泛型定义处与实例化点的 Trait / 自动标记约束校验（`E0515_TRAIT_BOUND_UNSATISFIED`）**：在泛型定义处（容器元素位要求 `NonView`、引用构造器直接内层要求 `Boxable`）、泛型函数 / 类型实例化点（含全语言全部泛型类型形参默认隐式约束 **`¬IsExclusiveView`**：`mut []T`、`mut dyn Trait` 及含其的元组 / 可空 / 结果在显式尖括号与隐式推断下均不得作泛型类型实参，违者一律报 `E0515`；`fn(mut []T)` 函数类型形参不受限）、用户 trait 标记超 trait 的 `impl` 处或受约束内建构造（如 `Range<T>` / `RangeInclusive<T>` 的 `T: Ord`）处，若类型不满足所需的 Trait 或自动标记约束（`T: Bound`），报 `E0515_TRAIT_BOUND_UNSATISFIED`。协议 / 用户 trait 的满足性按实例判定（§1.5 `IT-2`）；内建自动标记按编译器结构归纳谓词判定；
  5. **切片扩展 Trait 回退规则**：`impl Ext for mut []T` 与 `impl Ext for []T` 键位独立、互不重叠；在 `mut []T` 接收者上分派扩展 Trait 方法时，`impl Ext for mut []T` 优先，无专属实现时**仅允许回退 `impl Ext for []T` 的只读 `self` 方法**（`mut []T ⪯ []T`），**`mut self` 重绑头方法绝不回退**。

```jenny
pub struct Buffer {
    pub len: i64,
}

pub error CodecError { BadFrame }

pub trait Codec {
    type Frame: Send

    fn encode(self, frame: Self.Frame) -> heap Buffer ! CodecError
    fn decode(self, raw: []u8) -> Self.Frame ! CodecError

    fn reset(mut self) {
        // 默认空实现
    }
}

pub fn transcode_one<C: Codec>(codec: C, input: []u8) -> heap Buffer ! CodecError {
    val frame: C.Frame = codec.decode(input)?
    return codec.encode(frame)
}
```

**接收者与参数三态**：trait 方法签名遵守全语言参数三态铁律——默认只读借用（无 `&T`）、`mut` 原地修改、`own` 所有权移交；接收者只标意图、不标存储域（方法只挂在值类型 `T` 上，调用点自动脱壳一层的完整规则见 [`R08 §2.5`](./08_ownership_and_borrowing.md)）。

#### 1.1.1 Trait 约束别名（`BoundAlias`）

用户代码不开放一般超 trait（仅放开内建标记 `NonView` / `Boxable` / `ArenaStorable`）；为避免在多个泛型签名中重复书写长约束组合（如 `NonView + Eq + Hash`、`Boxable + ArenaStorable`、`Int + Hash`），`type` 声明支持 **Trait 约束别名（`BoundAlias`）**：

1. **合法展开位置（共 8 类）**：① 泛型函数 / 方法 / trait 方法形参约束；② 泛型 `struct` 形参约束；③ 泛型 `enum` 形参约束；④ `impl` 形参约束；⑤ 泛型 `trait` 形参约束；⑥ 泛型**值类型别名**形参约束；⑦ `trait` 关联类型约束（`AssocTypeDecl`）；⑧ 另一条 `type` 约束别名的右侧。`|` 类型并集分支内禁止出现约束别名或 trait（报 `E0343`）；
2. **展开算法与循环检测**：约束别名按依赖图递归展开为规范形 `(candSet, traitSet)`（保留完整 `TypeName` 的声明身份键与 `segArgs`，不丢泛型实参；统一做内建超 trait 闭包与用户 trait 标记超 trait 传递闭包，含 `Ord: Eq`、`ArenaStorable: TrivialCopy`、`Boxable` / `Send` / `Sync` / `SharedValue` / `TrivialCopy: NonView` 与用户 `trait Tr: NonView / Boxable / ArenaStorable`；幂等、交换、按声明身份键确定性排序）；直接 / 间接 / 跨类循环引用报 `E0342_CYCLIC_TYPE_OR_CONST`；
3. **允许与禁止的成员**：允许用户 trait、内建协议 trait（`Eq` / `Ord` / `Hash` / `Default` / `Clone`）、内建标记 trait（`NonView` / `Boxable` / `ArenaStorable` / `TrivialCopy` / `SharedValue` / `UniqueMove` / `Send` / `Sync`，透传至借用与谓词子系统）、类型集别名（求交并按 trait 逐候选过滤）、已写全实参的泛型 trait；禁止未给实参的裸泛型 trait（报 `E0346`）、具体值类型或 `ValueTypeAlias` 参与 `+`（报 `E0343`）；
4. **单成员合法与禁类型形参**：单目标指向 trait 或另一约束别名（如 `type E = Eq`、`type Key = EH`）合法，归类为 `BoundAlias`；凡归类为 `BoundAlias` 的声明不得带 `<泛型形参>`（声明处报 `E0343`），普通泛型值类型别名的形参可受无参约束别名约束；
5. **混写规则**：约束位与 `type` 右侧同口径允许 `TypeUnionBound + TraitBounds`（`|` 紧于 `+`，先并集再按 trait 过滤），禁止反向混写 `Tr + A | B` 与非 `TypePath` 接 `+`（报 `E0105`）；
6. **禁止位置**：约束别名（含单成员）用于值类型位置（形参、返回、字段、`val` / `var`、`Vec<EH>`、数组 / 切片 / 可空 / 元组 / 引用内层、`as` / `try_as`、构造头、错误通道、关联宿主）、特征对象位置（`dyn EH` / `heap dyn EH`）、编译期类型查询（`sizeof` / `alignof` / `typeid`，不级联 `E0340`）、固有 `impl`、trait `impl` 的 `for` 目标及 `delegate` 目标，一律报 `E0343`；作为 `impl` 的 trait 目标（`impl EH for S`、`impl E for S`）报 `E0511`（不叠报 `E0343`；类型集别名 `impl Int for S` 维持 `E0343`）；
7. **声明处空集**：约束别名展开后 `candSet` 经求交与 trait 过滤为空（如 `SignedInt + UnsignedInt`、`Float + Eq`）时，在 `type` 声明处即报 `E0515`（使用处不重复级联）；别名本身非空而在泛型形参处叠加后为空的，在泛型形参处报 `E0515`；
8. **模块与可见性**：三级可见性与导入 / 重导出同其他 `type` 声明，跨模块同名异源按声明身份键区分；配对模块靠 `.jni` 天然隔离（私有成员报 `E0347`），不为约束别名单开可见性特例；
9. **诊断显示**：实例化不满足（`E0515`）、定义处缺方法 / 算符（`E0339`）、空集（`E0515`）与禁止位置（`E0343` / `E0511`）同时指明具体缺失 / 违例的约束与来源别名及其展开形。

### 1.2 自动合成基础能力、全语言运算符分类与 `@operator` 注解

Jenny 不设 `@derive(...)` 样板注解，将全语言 [`R14 §1.5`](./14_grammar_reference.md) 14 级运算符统一收口于四类确定性机制：

1. **全语言 14 级运算符的四类划分**：
   - **第一类：语言结构、类型查询与控制流算符（严禁任何形式重载）**：`.`、`()`、`?.`、`?`、`catch`、`.as<T>()`、`.try_as<T>()`、`sizeof<T>()`、`alignof<T>()`、`typeid<T>()`、`.await`、`own`、`new`、`..`、`..=`、`is`、`!`、`&&`、`||`、`??`、`|>`、`=`；
   - **第二类：相等与全序比较算符（由内建 `Eq` / `Ord` 契约统一驱动）**：`==`、`!=`、`<`、`<=`、`>`、`>=`；
   - **第三类：算术、位运算与移位算符（支持 `@operator` 白名单重载）**：一元 `-` / `~`、二元 `*` / `/` / `%` / `+` / `-` / `<<` / `>>` / `&` / `^` / `|`（`String + String` 为内建字符串拼接，切片 `[]T` 不支持 `+` 拼接）；
   - **第四类：容器下标与复合赋值（受控 `@operator` 与确定性脱糖）**：`c[i]` 绑定 `@operator("[]")`、`c[i] = v` 绑定 `@operator("[]=")`、`lv op= rhs`（`op` $\in \{+, -, *, /, \%\}$）禁止单独重载，仅对默认只读 `self` 的二元 `@operator("op")` 按 [`R08 §3.1`](./08_ownership_and_borrowing.md) 第 7 条单位置受控求值与“先写入新值、后析构旧临时”协议确定性脱糖（对 `own self` 二元算符调用 `lv op= rhs` 报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）。
2. **`Eq` / `Ord` / `Hash` / `Default` / `Clone` 全类型支持与结构化自动合成矩阵**：
   - **单一真值源与超特征边界**：内建特征签名归属 `builtin`，全部内建类型的 Trait 实现（含条件约束）与内建运算符以 `library/builtin/*.jni`（汇总见 [`R17`](./17_builtins_registry.md)）为唯一真值源：`Eq`（`pub fn eq(self, other: Self) -> bool`）、`Ord: Eq`（`pub fn cmp(self, other: Self) -> Ordering`）、`Hash`（`pub fn hash(self) -> u32`）、`Default`（`pub fn default() -> Self`）、`Clone`（`pub fn clone(self) -> Self`），以及自动标记 `NonView`、`Boxable: NonView`、`ArenaStorable: TrivialCopy`、`FfiSafe: TrivialCopy`、`TrivialCopy: NonView`、`SharedValue: NonView`、`UniqueMove`、`Send: NonView`、`Sync: NonView`。
   - **各类型类别的 `Eq` / `Ord` / `Hash` 满足与自动合成规则**：
     - **10 个整数标量（`i8`–`i64`、`u8`–`u64`、`isize`、`usize`）、`bool`、`char`**：内建满足 `Eq`、`Ord`（`false < true`；`char` 按 Unicode 码点）、`Hash`（基于 `__jn_fmix32` 的 32 位全雪崩整数混合，基值 `0x811c9dc5u`：无符号 `<= 32` 位、`bool`、`char` 算 `fmix32(u32(v) ^ basis)`；有符号 `<= 32` 位在负值时再混 `0x9e3779b8u`；64 位整数在 `hi != 0` 时再混 `hi + 0x9e3779b9u`——保证 32 位范围内任意数学整数在跨宽度及 32/64 位平台产出逐位一致的 `u32` 哈希，且 `i64`/`u64` 高 32 位完整参与雪崩）；
     - **内建枚举 `Ordering`、`FaultCode` 与 `SlotPut<T>`**：`Ordering` 内建满足 `Eq`、`Ord`（`Less < Equal < Greater`）、`Hash`、`Clone`；`FaultCode` 内建满足 `Eq`、`Hash`、`Clone`；`SlotPut<T>` 条件满足 `Eq`（`T: Eq`）、`Hash`（`T: Eq + Hash`）、`Clone`（`T: Clone`）；Tier-1 无载荷内建 `error`（`BoundsError` / `CastError` / `StrError` / `HandleError`）不满足 `Eq` / `Ord` / `Hash`，按 `TrivialCopy` 满足 `Clone`；
     - **字符串族 `literal`、`str`、`String`**：内建满足 `Eq`（UTF-8 字节序列相等）、`Ord`（UTF-8 字节字典序）、`Hash`（基于 UTF-8 字节序列 32 位 FNV-1a 经 `__jn_fmix32` 缓存前终混并做 `0 → 1u` 归一化的全位雪崩 `h32: u32`，跨三种形态 100% 恒等，见 [`R02 §3.1`](./02_type_system.md)–[`§3.2`](./02_type_system.md)）；
     - **浮点数 `f32`、`f64`**：**不实现 `Eq`、`Ord`、`Hash`**（防止 `NaN != NaN` 破坏哈希键自反性与有序容器全序不变量；直接传入 `<T: Eq>` / `<T: Ord>` / `<T: Hash>` 静态报 `E0515_TRAIT_BOUND_UNSATISFIED`；表达式层仍支持 IEEE-754 `==` / `!=` / `<` / `<=` / `>` / `>=`，全序比较用 `.total_cmp()`，位模式用 `.to_bits()`）；
     - **定长数组 `[N]T`、只读切片 `[]T`、匿名元组 `(T0, T1, ...)`**：条件内建满足 `Eq` / `Ord`（字典序）/ `Hash`（以基值 `0x811c9dc5u` 先经 `__jn_hash_mix32` 混入长度，再按元素顺序逐个以 `__jn_hash_mix32` 折叠各元素 `.hash()`），当且仅当元素或各分量类型递归满足对应契约；**独占可变切片 `mut []T` 不声明满足泛型 `Eq` / `Ord` / `Hash`**（直接对两个 `mut []T` 做 `==` / `!=` 经单向只读降级 `mut []T ⪯ []T` 比较）；元组按分量归纳满足 `Eq` / `Ord` / `Hash` / `Default` / `Clone`，不设分量个数上限（要求个数 `>= 2`，不开放元组方法调用，`t.eq(u)` 报 `E0339`）；
     - **可空类型 `T?`**（判空规则见 [`R02 §6`](./02_type_system.md) 第 4 条）：
       - **`Eq`**：`T: Eq` 时 `T?` 满足 `Eq`（`T` 不满足时 `T?` 也不满足，`F? == F` 与 `F == F` 同报 `E0339`）。`null == null` 为真；`null` 与非空值不等；两边都非空时按 `T` 的 `Eq` 比较内层。`T?` 与 `T` 混写（`x: S? == y: S`）时把 `T` 一侧当作非空的 `T?`；判等**不窄化**（比较之后 `x` 仍是 `S?`）；
       - **`Ord`**：`T?` **一律不满足**，即使 `T: Ord`（`null` 无天然排位）：`S? < S`、`E? < E`、`i64? < i64` 报 `E0339`，`i64?` 作 `<K: Ord>` 实参报 `E0515`；需要比较时先判空再比内层；
       - **`Hash`**：`T: Hash` 时 `T?` 满足 `Hash`。`null` 的哈希恒为 `0xffffffff`（`u32::MAX`）；非空值的哈希**直接取内层 `T.hash() -> u32`、不混标签**，与混写判等一致；`T` 不满足 `Hash` 时 `T?` 也不满足（`F?` 作 `<K: Hash>` 实参报 `E0515`）；
     - **区间 `Range<T>`、`RangeInclusive<T>`**：当 `T: Eq` 时条件满足 `Eq`，当 `T: Hash` 时条件满足 `Hash`；**不自动实现 `Ord`**；
     - **用户名义 `struct S<T1..Tn>` 与 `enum E<T1..Tn>`**：
       - **条件自动合成 `Eq` 与 `Hash`**：当且仅当未显式覆写对应特征、无自定义 `pub fn drop(own self)` 析构钩子、且实例化后全体字段或全体变体载荷字段递归满足 `Eq`（对 `Hash` 要求满足 `Eq + Hash`）时，编译器自动合成；泛型名义类型无需在定义处写 `<T: Eq>`，在实例化点按实例化后的字段类型条件归纳判定。**按实例判定（§1.5 `IT-8`）**：对 `H` 的任一实例显式写了 `impl Eq for H<…>`（或 `@operator("==")`），`H` 的全部实例即不再自动合成 `Eq`、`Hash`；
       - **`struct` 合成算法**：严格按**字段声明顺序**依次短路比较 `self.f1 == other.f1 && ...`（空结构体恒为 `true`），或以 32 位基值 `0x811c9dc5u` 经 `__jn_hash_mix32(seed, word) = __jn_fmix32(seed ^ (word + 0x9e3779b9u + (seed << 6) + (seed >> 2)))` 按字段声明顺序依次折叠 `self.fi.hash()`（空结构体返回基值 `0x811c9dc5u`）；
       - **`enum` 合成算法**：`Eq` **先比较活跃变体判别标签 `self.tag == other.tag`**，不同立即返回 `false`，相同再按声明顺序比较该变体的载荷字段；`Hash` **先以 `__jn_hash_mix32(0x811c9dc5u, tag)` 混入活跃变体判别标签 `tag: u32`**，再按声明顺序经 `__jn_hash_mix32` 折叠该变体的载荷字段；
       - **名义 `struct` / `enum` 不自动合成 `Ord`**：需排序或用于 `<` / `<=` / `>` / `>=` 时由用户显式编写 `impl Ord for T`；
     - **主柄 `handle(own) T`、独占容器与堆盒（`heap T`、`Vec<T>`、`SlotBuf<T>`、具名 `error` / `AnyError`），以及栈借用胖指针 `dyn Trait` / `mut dyn Trait`**：**严禁自动合成 `Eq`、`Ord` 或 `Hash`**（`dyn` 的 `==` / `!=` / 有序比较报 `E0339`；主柄与弱柄判等写 `owner.weak() == w`；直接作 `<T: Eq>` / `<T: Hash>` 实参报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
     - **托管强引用族 `gc T`（及 `gc? T`）、`gc dyn Trait`、`gc fn(...)`**：**内建满足 `Eq + Hash`、严禁 `Ord`**（托管对象地址终身恒定，指针身份稳定）。`==` / `!=` / `.eq()` 按底层托管对象指针身份比较，`hash() -> u32` 按底层运行期对象身份经全位雪崩 32 位混合散列（与指针身份 `==` 同余；跨后端地址/编号不同，不作跨后端逐位相等承诺）；与内层值 `T` 混写 `==` / `!=` 报 `E0345`（提示按内容比较写 `*a == *b`）；用于有序比较或 `<K: Ord>` 报 `E0339` / `E0515`；可参与外层无钩子 `struct` / `enum` 的自动 `Eq + Hash` 合成；
     - **弱柄 `handle T` 与托管弱引用 `gc(weak) T`**：**内建满足 `Eq`**（支持 `==`、`!=`、`.eq()`，可参与外层 `struct` / `enum` 的自动 `Eq` 合成），**不满足 `Ord` 与 `Hash`**。`w1 == w2` 先按 C15（`R12 §1` / `R13 §5`）分别校验并规范化两个操作数，再比较 `{ idx, gen }`（或 `{ entry_idx, gen }`）——空值与已失效弱引用之间恒得 `true`，两个有效弱引用当且仅当表项下标与代际号均相同时得 `true`；
     - **指针 `==` 总则**：存储 / 引用构造器类型的 `==` / `!=` 与有序比较**只比较指针**，比较内容必须显式解引用（[`R08 §2.3.1`](./08_ownership_and_borrowing.md)）——`heap T` 报 `E0216`（修复建议写 `*a == *b`）；guard `borrow T` / `borrow(mut) T` 报 `E0339`（提示写 `*g == *h`）；主柄 `handle(own) T` 报 `E0339`（提示 `a.weak() == b.weak()`）；弱柄 `handle T`、`gc(weak) T` 与 `arena` 族维持 C15 规范化身份 `Eq`；`gc T` / `gc dyn` / `gc fn` 与原生指针 `raw T` / `raw(mut) T`（含 `raw?` / `raw(mut)?`）维持指针地址 `Eq + Hash`（均禁 `Ord`，有序比较报 `E0339`、作 `<K: Ord>` 报 `E0515`；`raw` 与 `raw(mut)` 按 `Clone` 满足 `TrivialCopy` 克隆，`Default` 仅对可空 `raw?`/`raw(mut)?` 由 `T?` 提供）；
     - **零尺寸静态标记 `Phantom<T: NonView>`**：内建满足 `Eq`（空结构体恒相等）、`Hash`（空结构体基值 `0x811c9dc5u`）与条件 `Clone`（`T: Clone`）；不实现 `Ord` 与 `Default`；
     - **`arena` 族指针身份判等**：`arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T` 的 `p == t` 统一按 C15 规范化（空与失效视同 `null`）只比较胖指针身份（`{ idx, gen, obj }` 或 `{ idx, gen, ptr, len }`，**`arena str` 不开特例**，绝不读 Arena 块内存）：满足 `Eq`、**禁 `Hash` 与 `Ord`**（作 `<K: Hash>` / `<K: Ord>` 报 `E0515`；外层无钩子 `struct` / `enum` 仍可自动合成 `Eq` 并继承下方单调跳变例外）；与值类型 `T` / `str` / 字面量 / `[]T` 混写 `==` / `!=` 报 `E0345`（提示写 `p.get()? == "x"` 或 `*p == "x"`）；按内容比较统一写 `p.get()? == t.get()?` 或 `*p == *t`。
   - **自定义覆写的成组一致性铁律（Group Override Coherence）**：
     - **相等比较桥接**：在 `impl T` 中编写 `@operator("==") pub fn eq(self, other: T) -> bool` 与显式编写 `impl Eq for T` 语义完全等价（经 `trait` 默认体织入或由固有方法按 `IT-4` 第 ② 顺位满足带 `@operator("==")` 的 trait 成员同样等价；自动登记 `T: Eq` 满足性，`a != b` 恒脱糖为 `!(a == b)`；二者在同一包内互斥，重复声明报 `E0317_DUPLICATE_NAME`；**2 参 `@operator("==")` 孤儿防线**：禁止用户包经自定义 `trait`（含默认体、`impl` 写出体或经不带 `@operator("==")` 的固有方法满足的空块）为外部包类型或内建 / 原语 / 非名义类型提供新的 2 参 `@operator("==")`，违者与直接写 `impl Eq` 同报 `E0513_ORPHAN_IMPL`〔不影响 `+` 等其余 13 个算符；目标类型自身已拥有 `pub` 固有 `@operator("==")` 且被下游同名 trait 空块沿用时不新增提供者，不受本禁令限制〕；在配对模块中，对对外可见名义类型定义的 2 参 `@operator("==")` 与 `impl Eq` 同等纳入 [`R05 §1`](./05_modules_blueprints_and_stdlib_surface.md) `E0115` 蓝图声明义务，因此任意类型在全程序至多存在唯一一个 `==` 提供者，跨模块、跨包、泛型与派生 `Eq` 均按此唯一提供者派发）；
     - **规则 1（显式覆写 `Eq` 自动关闭自动 `Hash`）**：若用户为名义类型 `T` 显式编写了 `impl Eq for T`（或 `@operator("==")`，含经 `trait` 默认体织入的 `@operator("==")`），编译器**停止为 `T` 自动合成 `Hash`**；若需 `T: Hash`，必须同时显式编写 `impl Hash for T`（否则传入 `<K: Hash>` 上下文报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
     - **规则 2（显式覆写 `Hash` 或 `Ord` 必须显式配对 `Eq`）**：若用户为名义类型 `T` 显式编写了 `impl Hash for T` 或 `impl Ord for T`，则**必须同时在同一包内显式提供 `impl Eq for T`（或 `@operator("==")`）**；严禁手写 `Hash` / `Ord` 却混用编译器自动合成的全字段 `Eq`，违者静态报 `E0511_IMPL_TRAIT_METHOD_MISSING`。**按实例判定（§1.5 `IT-8`）**：`impl Ord for W<i64>` 要求存在目标模式能匹配 `W<i64>` 的显式 `Eq` 提供者。
   - **三大数学契约义务与散列分布质量说明**：自动合成实现在构造上恒满足，用户显式手写时作为契约与属性测试检验义务：① `Eq` 等价关系（自反、对称、传递）——**受控例外为弱柄 `handle T`、托管弱引用 `gc(weak) T` 与 `arena` 族的 `Eq`**：它们的等价关系只在同一时刻成立，两个不等的有效指针在各自失效后变为相等，这种跳变单调，只从 `false` 变为 `true`；自动合成的 `Eq`（含外层 `struct` / `enum`）继承这一例外，依赖“元素两两不等”的线性结构不得假设它长期成立；② `Ord` 严格全序且 `(x.cmp(y) is Ordering.Equal) ⇔ (x == y)`；③ `Hash` 同余公理 `(x == y) ⇒ (x.hash() == y.hash())`。此外，**内建实现与自动合成实现保证全位雪崩；用户手写 `impl Hash` 应以 `std.hash.Hasher`（`finish` 含终混）或 `fmix32`/`mix32` 收尾，属质量义务，编译器不静态检查分布质量**（相等正确性始终由 `Eq` 兜底）。
   - **`Default` 与 `Clone` 内建特征完整语义规则**（真值源 `library/builtin/*.jni` / [`R17`](./17_builtins_registry.md)）：
     - **`Default`（`pub fn default() -> Self`）**：10 个整数类型（`i8`–`i64`、`u8`–`u64`、`isize`、`usize`）取 `0`、`f32` / `f64` 取 `0.0`、`bool` 取 `false`、`char` 取 `'\0'`、`String` / `str` / `literal` 取 `""`、`T?` 取 `null`、`handle T` 取弱柄 `null`、`gc(weak) T` 取托管弱引用 `null`（`entry_idx = u32::MAX`）、`[N]T`（当 `T: Default` 时生成 $N$ 个 `T.default()`）、`(T1, ..., Tn)`（当各分量满足 `Default` 时）以及 `Vec<T>`（空容器 `Vec.new()`）内建自动满足；借用切片 `[]T`、非空独占 / 托管指针 `heap T`、`handle(own) T`、`borrow T`、`borrow(mut) T`、`gc T`、`arena T`、`shared(mode) T` 与 `SlotBuf<T>` 不自动满足 `Default`；用户 `struct` 可显式 `impl Default for MyStruct`；
     - **`Clone`（`pub fn clone(self) -> Self`）**：所有满足 `TrivialCopy` 的类型（标量、`literal`、`Ordering`、`FaultCode`、Tier-1 无载荷内建 `error`、弱柄 `handle T`、托管弱引用 `gc(weak) T`，按位浅拷贝）、满足 `SharedValue` 的类型（`String`、`gc T`、`shared(mode) T`，递增引用计数或复制句柄；对 `gc T`，`g.clone()` 只 `retain` 返回 `gc T`，深拷贝内层 `T` 写 `(*g).clone()`）、`Vec<T>`（当 `T: Clone` 时分配新缓冲区并逐元素 `.clone()` 深拷贝）、`heap T`（当 `T: Clone` 时深拷贝盒内值并分配新堆盒）、`Range<T>` / `RangeInclusive<T>`（当 `T: Clone` 时）、`SlotPut<T>`（当 `T: Clone` 时）、`StringBuf` 以及 `T?`、`T ! E`、`[N]T`、`(T1, ..., Tn)`（内部元素满足 `Clone` 时递归满足）内建满足；**借用视图 `[]T` 与 `str` 不提供 `Clone`**；`UniqueMove` 类型严禁隐式按位复制（`E0211`），须显式调用 `x.clone()` 执行深拷贝。
   - **流式格式化协议族 `FmtWrite` / `Display` / `pub`-only `Debug` 与 `@builtin(builtin_default)`**：
     - **核心特征（真值源 `library/builtin/marker.jni`）**：`FmtError { CapacityExceeded, SinkFailed }`、`FmtWrite`（`write_str(mut self, s: str) -> void ! FmtError` 与 `@builtin(builtin_default) write_char(mut self, c: char) -> void ! FmtError`，默认体在 4B 栈槽编码 UTF-8 并原样透传 `write_str` 错误）、`Display`（`fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError` 与 `@builtin(builtin_default) to_string(self) -> String`，默认体写入 `StringBuf` 并在被调方返回 `err(FmtError)` 时触发可恢复故障 `FORMAT_ERROR_IN_MEMORY`）、`Debug`（`fmt_debug(self, out: mut dyn FmtWrite) -> void ! FmtError`）；`Display` 与 `Debug` 方法名显式错开以遵守 §1.5 `IT-4(d)`；
     - **`@builtin(builtin_default)` 防遮蔽（`E0317`）**：用户名义类型若声明了与所实现 trait 任一 `@builtin(builtin_default)` 成员同名的固有方法（不论参数/返回签名异同），一律静态报 `E0317_DUPLICATE_NAME`；内建实现 `Display` 的类型保留固有 `to_string` 快路径且与 `fmt_display` 逐字节一致；`[]T` / `mut []T` / `Vec<T>` 现行固有 `to_string` 保持兼容并与 `Debug` 格式对齐；
     - **`Display` 满足性**：10 整数标量（十进制）、`f32`/`f64`（逐字节确定性最短无损往返十进制：`f32` 按 IEEE-754 binary32 独立最短往返、`f64` 按 binary64 最短往返；特殊值 `NaN` → `"NaN"`、`+Inf` → `"Infinity"`、`-Inf` → `"-Infinity"`、`+0.0`/`-0.0` → `"0"`；$k \le n \le 21$ 纯整数记法、`0 < n \le 21` 常规小数、$-6 < n \le 0$ 前导零小数、其余 `e[+-]` 科学记法）、`bool`（`"true"`/`"false"`）、`char`（原样 UTF-8）、`str`/`String`/`literal`/`StringBuf`（原样无引号）、全体具名 `error` 与 `AnyError`（流式输出 `R04` `self.format()` 错误链；禁止手写 `impl Display` 报 `E0218`）；用户名义 `struct`/`enum` 一律不自动合成 `Display`；
     - **`Debug` 满足性与余归纳 `pub`-only 自动合成**：
       - 标量同 `Display`；`char` 单引号包裹并转义控制符；`str`/`String`/`literal`/`StringBuf` 双引号包裹并转义 `\"`/`\\`/`\n`/`\r`/`\t`/`\0` 及 ASCII 控制字符（`\xHH`）；`[N]T`/`[]T`/`mut []T`/`Vec<T>`/`InlineBuf<T, N>`（`T: Debug`）输出 `"[v0, v1, ...]"`；`SlotBuf<T>` 输出 `"SlotBuf(len=<len>, cap=<cap>)"`；元组输出 `"(v0, v1, ...)"`；`T?` 输出 `"null"` / `"some(<v>)"`；`T ! E` 输出 `"ok(<v>)"` / `"err(<e>)"`；`error`/`AnyError` 输出 `<ErrorName>.<Variant>("<chain>")`（同样禁止手写 `impl Debug` 报 `E0218`）；`heap T`（`T: Debug`）透明输出 `<debug(*p)>`；不透明零地址确定性摘要族（无条件满足 `Debug`，不解引用、不打印地址）：`gc T` / `gc? T` / `gc(weak) T`（`"gc(..)"` / `"null"` / `"gc(weak)"`）、`handle(own) T` / `handle(own)? T` / `handle T`（`"handle(own)"` / `"null"` / `"handle(weak)"` / `"handle(null)"`）、`arena` 族（`"arena(..)"` / `"arena(null)"`）、`borrow` / `borrow(mut)`（`"borrow(..)"`）、`raw` / `raw(mut)`（`"raw(..)"` / `"raw(null)"`）、`shared`（`"shared(..)"`）、`fn`（`"fn(..)"`）、`dyn Trait`（`Trait` 为 `Debug` 转发 `fmt_debug`，其余 `"dyn(..)"`）；
       - 用户名义 `struct`：若包内未对目标类型头手写 `impl Debug`（按实例 `IT-8` 显式覆写优先），仅按全体 `pub` 字段归纳（递归自引用取共归纳最大不动点）自动合成 `Debug`：短名 `<DeclName>`（无模块前缀与泛型实参）；空结构体输出 `"<DeclName> {}"`；全 `pub` 输出 `"<DeclName> { f1: v1, f2: v2 }"`；含至少 1 个非 `pub` 隐藏字段时尾随 `, ..`（全私有输出 `"<DeclName> { .. }"`）；
       - 用户名义 `enum`：`pub enum` 在全体变体载荷递归满足 `Debug` 时输出 `<Enum>.<Variant>` / `<Enum>.<Variant>(...)` / `<Enum>.<Variant> { ... }`；非公开（私有/`pkg`）`enum` 无条件自动合成隐藏载荷版（含载荷变体输出 `"<Enum>.<Variant>(..)"`）。
3. **`@operator("...")` 14 项白名单、签名良构与包级唯一性**：
   - `@operator` 仅允许附着在 `impl` 块或 `trait` 块内的 `FnDecl` 上：`trait` 中带默认体的 `@operator` 成员与普通默认方法一样，经 `impl Trait for τ` 织入后作为 `τ` 的算符提供者（提供者次序与重叠判定按 §1.5 `IT-4`），不带体的作为约束 `T: Trait` 下可用的算符（§3.3）；**`impl Trait for τ` 中的方法实现该 trait 里带 `@operator` 的成员时（含 ① `impl` 写出的方法体，以及 ② 按 §1.5 `IT-4` 第 ② 顺位由涵盖 `τ` 的不带 `@operator` 的固有方法满足时），算符属性随 trait 声明、提供方不必重写，该方法自动成为 `τ` 的算符提供者；`impl` 写了同一个 `@operator` 也可以，写了与 trait 声明不同的算符属于签名形态违例，报 `E0112`**。
   - 参数必须属于以下 **14 个合法算符字符串字面量**之一（非法位置、非白名单字符串或签名形态违例统一报 `E0112_UNKNOWN_ATTRIBUTE`；对未定义对应算符的类型使用运算符报 `E0339_UNKNOWN_MEMBER_OR_METHOD`）：
     - **二元算术 / 位运算**（`"+"`, `"-"`, `"*"`, `"/"`, `"%"`, `"&"`, `"|"`, `"^"`, `"<<"`, `">>"`）：恰好 2 个形参 `(self, rhs: Rhs)` 或 `(own self, rhs: Rhs)`（严禁 `mut self`），返回非 `void` 且无 `! E` 错误通道；
     - **一元前缀**（`"-"` 单参, `"~"`）：恰好 1 个形参 `(self)` 或 `(own self)`（严禁 `mut self`），返回非 `void` 且无 `! E` 错误通道；
     - **相等比较**（`"=="`）：恰好 2 个形参 `(self, other: Self)`，返回 `bool` 且无 `! E`（禁止单独重载 `"!="`）；
     - **下标读取**（`"[]"`）：恰好 2 个形参 `(self, idx: Idx)`，返回类型 `Elem` 必须满足 `(TrivialCopy(Elem) ∨ SharedValue(Elem)) ∨ IsView(Elem)` 且无 `! E`（严禁返回 `UniqueMove`）；当 `IsView(Elem)` 时完全纳入 [`R09 §3.3`](./09_views_and_origin.md)–[`§4`](./09_views_and_origin.md) 的 `FlowContract` + `FlowImpl` 溯源检查（`TrivialCopy` 接收者返回借用局部副本的切片报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`）；
     - **下标写入**（`"[]="`）：恰好 3 个形参 `(mut self, idx: Idx, val: Val)`，返回 `void` 且无 `! E`。
   - **包级全局唯一性（`E0317_DUPLICATE_NAME`）**：同一 `(算符字面量, 形参个数)` 在全包所有 `impl` 块中，若两个 `impl` 的目标模式可合一（§1.5 `IT-4(c)`）则至多只能声明一次（不支持按不同 `Rhs` 类型做多态重载），重复声明报 `E0317_DUPLICATE_NAME`。
   - **按方法名调用与内建差异**：用户带 `@operator` 的方法同时是普通方法，可按方法名调用；内建算符函数没有方法名，不可按名调用。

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

### 1.3 组合复用：`delegate` 自动委托与 Trait Mixins

> **门禁边界**：`DelegateClause`（`delegate <TraitName> to self.<field>`）当前处于特性门禁保护下，使用报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`。

1. **`delegate` 结构体字段委托**：
   - 支持在 `struct` 内部或 `impl` 块中声明 `delegate <TraitName> to self.<field>`；
   - 编译器自动为外层结构体生成该 `Trait` 全部方法的内联转发实现（零开销为**目标值（待实测）**）；若外层结构体需要覆写其中特定方法，只需在 `impl <TraitName> for OuterStruct` 中单独写出需定制的方法即可；
   - 委托目标字段经方法接收者自动脱壳一层调用（[`R08 §2.5`](./08_ownership_and_borrowing.md)），字段为 `heap T` / `gc T` 时无需额外语法；
2. **Trait Mixins**：Trait 可提供默认方法体，实现方仅需实现少量底层原语方法即可自动继承派生组合算子。

```jenny skip=m6
pub error StoreError { WriteFailed }

pub trait StorageEngine {
    fn put(mut self, key: str, value: []u8) -> void ! StoreError
    fn flush(mut self) -> void ! StoreError
}

pub struct RocksDbEngine {
    pub id: i64,
}

impl StorageEngine for RocksDbEngine {
    pub fn put(mut self, key: str, value: []u8) -> void ! StoreError {
        return
    }
    pub fn flush(mut self) -> void ! StoreError {
        return
    }
}

pub struct MetricsCollector {
    pub count: i64,
}

impl MetricsCollector {
    pub fn increment(mut self, name: str) -> void {
        self.count += 1
    }
}

pub struct InstrumentedStore {
    engine: heap RocksDbEngine,
    metrics: gc MetricsCollector,
    delegate StorageEngine to self.engine
}

impl StorageEngine for InstrumentedStore {
    pub fn put(mut self, key: str, value: []u8) -> void ! StoreError {
        self.metrics.increment("store.put")
        return self.engine.put(key, value)
    }
}
```

### 1.4 拒绝隐式鸭子类型、空块契约盖章与里氏契约子类型法则

Jenny 严禁纯隐式结构化接口匹配（Structural Duck Typing），所有 Trait 绑定必须通过显式 `impl Trait for Type` 声明：

1. **显式契约绑定**：`Trait` 同时携带 **effect 效果上限**（经模块边界授予表达）与 **`requires` / `ensures` 霍尔逻辑公理**，显式 `impl` 保证契约集合与重构语义可静态核验；
2. **空块契约盖章（`impl Trait for Type {}`）**：若结构体 `Type` 自身已有的方法在名称与签名上已完全覆盖 `Trait` 的要求，无需重复书写转发方法体，只需书写 `impl Trait for Type {}` 即可完成显式契约盖章（含关联类型的 trait 仍须在 `impl` 块内绑定关联类型）；
3. **里氏契约子类型检验（Liskov Substitution Principle Verification）**：当声明 `impl Trait for Type` 时，编译器在定义处强制执行三项形式化兼容校验：
   - **推导集子集律（Effect Subtyping，违例报 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT`）**：实现方法 `m_impl` 的编译期推导效果集（经 `mask [...]` 消解后）必须是 trait 方法 `m_trait` **效果上限** $\varepsilon_{\max}$ 的子集：
     $$\varepsilon_{\text{infer}}(m_{\text{impl}}) \setminus \mu_{\text{mask}}(m_{\text{impl}}) \;\subseteq\; \varepsilon_{\max}(m_{\text{trait}})$$
     - **效果上限的取值**：所有包均在其 `Tapestry.toml` 的 `[package]` 表中声明 `allow_effects` 上限（缺省 `[]`）；抽象 trait 方法（无默认体）的效果上限 $\varepsilon_{\max}(m_{\text{trait}})$ 即等于 **trait 定义包在 `Tapestry.toml` `[package] allow_effects` 声明的授予集**；带默认实现的方法，其默认体推导集本身必须 $\subseteq$ 该授予集（由 `E0204` 保证），上限同取该授予集；
     - **跨模块校验载体 = 编译产物元数据**：trait 定义模块发布时，其每个 `pub trait` 方法的效果上限作为派生元数据附着于编译产物；实现方模块编译时读取依赖产物元数据完成子集校验，不读函数体、不回写 `.jni`（[`R04 §5.1`](./04_errors_and_effects.md)、[`R05 §3.4`](./05_modules_blueprints_and_stdlib_surface.md)）；
     - **Trait 定义包版本演进与重编义务**：修改 Trait 定义包的 `allow_effects`（收紧导致下游 `impl` 违背 `E0506`，或放宽导致下游 `dyn Trait` 调用方推导效果集膨胀并触发 `E0204`）均属于**破坏性语义变更（SemVer Major）**，下游依赖包更新版本后必须重新执行编译期效果校验（[`R05 §3`](./05_modules_blueprints_and_stdlib_surface.md)）；
     - **`dyn Trait` 虚表调用的效果传导**：虚表调用 `x.m(...)` 在效果推导中保守并入该 Trait 方法的上限集 $\varepsilon_{\max}(\text{Trait}.m)$，并沿调用图向上传递接受调用方 `E0204` 边界检验（[`R04 §5.1`](./04_errors_and_effects.md)）；
     - **泛型 `<T: Trait>` 受约束调用的参数化效果摘要**：泛型函数 `fn f<T: Trait>(x: T)` 内调用 `x.m(...)` 时，在 `f` 的效果摘要 `EffectSummary` 中记录参数化依赖项 `boundCalls: [(T, Trait, m)]`；调用点实例化 `T = Concrete` 时精确代入具体实现方法的真实效果集 $\varepsilon_{\text{infer}}(\text{Concrete}.m)$（若实参仍为上层类型参数 `U`，继续沿泛型调用链传递，见 [`R04 §5.1`](./04_errors_and_effects.md)）；
     - 若实现内部使用了底层指针或锁但对外保持纯接口，必须通过 `mask [Unsafe]` / `mask [Lock]`（后者随 `v0.4` [`C01 §8`](../candidate/01_concurrency_and_fiber.md) 生效）显式消解并接受编译器检验（`E0711` / `E0709`）；
   - **前置条件逆变（Precondition Contravariance，违例报 `E0507_IMPL_PRECONDITION_STRENGTHENED`）**：实现方法的 `requires` 不得严于 `Trait` 方法声明的 `requires`（默认直接继承 `Trait` 的 `requires`）；
   - **后置条件协变（Postcondition Covariance，违例报 `E0508_IMPL_POSTCONDITION_WEAKENED`）**：实现方法的 `ensures` 必须至少蕴含 `Trait` 方法声明的 `ensures`，编译器自动将 `Trait` 的 `ensures` 断言织入具体方法返回路径与契约测试中；
   - **判定口径**：以上两条只在编译期**能证明违例**时才报码——能证明实现前置严格更强（`E0507`）或实现后置可证不满足 trait 子句（`E0508`）才拦截；证明不了的按“未证明”处理、不报错，由 `ensures` 织入与运行期测试兜底。已实现的证明域：`requires true` 恒不严于、合取式中含 trait 子句即蕴含、整数域上 `> c` 与 `>= c + 1` 等价（`<` / `<=` 对称）。
4. **跨版本行为退化归属**：跨版本行为兼容性检查由发布审计工具链 `spindle semver-check` 承担，不属于单次编译期诊断（[`R15 §3`](./15_diagnostics_registry.md)）。

### 1.5 `impl` 目标模式与不相交特化

`impl` 声明的目标不是类型头而是一个**目标模式（Target Pattern）**：`impl<Ps> H<A₁…Aₙ>` 或 `impl<Ps> Tr for τ` 的 `H<A₁…Aₙ>` / `τ` 由已声明的 `impl` 形参、具体类型、常量与类型构造器组成。同一类型头允许存在多个 `impl`，只要目标两两不相交。全部规则在声明期静态判定。

#### IT-1 目标模式良构（违例报 `E0516_IMPL_TARGET_MALFORMED`）

| 条款 | 规则 |
| :--- | :--- |
| (a) | 每个 `impl` 形参必须至少在目标里出现一次；只在方法体或 trait 实参里出现不算 |
| (b) | 不隐式声明形参：目标里的名字必须是已声明的 `impl` 形参或可见类型 / 常量 |
| (c) | 目标不得含关联类型投影（`impl<T: It> W<T.Item>`），因为无法反解 `T` |
| (d) | 目标不得是裸 `impl` 形参（`impl<T> Tr for T`） |
| (e) | 泛型类型头不得裸写（`impl W`），须写 `impl<T> W<T>` |
| (f) | 类型别名先展开，常量实参先按 §3.3 第 4 条求值；类型集别名与约束别名作固有 `impl` 或 `for` 目标报 `E0343`（`impl <约束别名> for S` 报 `E0511`） |
| (g) | 允许具体实参、部分特化、换序、嵌套、数组目标和非线性目标（`impl<T> Pr<T, T>`） |
| (h) | 引用构造器类型（`heap` / `gc` / `gc(weak)` / `arena` / `handle` / `handle(own)` / `borrow` / `borrow(mut)` / `shared` / `raw`）不得作固有 `impl` 或 trait `impl` 的目标，违者报 `E0516`（固有 `impl` 在语法层可先报 `E0105`）；方法只声明在名义类型或非指针内建类型上，调用点自动脱壳见 [`R08 §2.5`](./08_ownership_and_borrowing.md)（句柄不脱壳，须先取 guard） |

#### IT-2 适用性（Applicability）

一个 `impl` 只对**匹配**其目标模式的实例生效：

1. **单向匹配**：只绑定 `impl` 形参，不反过来影响接收者定型；字面量不因 `impl` 反推；
2. **脱壳**：先按 [`R08 §2.5`](./08_ownership_and_borrowing.md) 脱壳再匹配；
3. **泛型上下文**：外层类型形参是刚性的，只与自身或模式变量匹配（`W<U>` 匹配 `impl<T> W<T>`，不匹配 `impl W<i32>`）；
4. **非线性目标**：同一形参多处出现时各处绑定须相等；
5. **`impl` 约束**：匹配后再校验（`E0515`）；
6. **无匹配 `impl` 时**：方法或算符调用报 `E0339`（文案指出已有 `impl` 目标与接收者实例）；`<T: Tr>` 实参报 `E0515`；擦除为 `dyn Tr` 报 `E0512`。

#### IT-3 方法体的类型环境

方法体只检查一次，`impl` 形参按刚性处理，`Self` 等于目标（`impl W<i32>` 内 `Self = W<i32>`，`self.v: i32`，`sizeof<i32>()` 恒为 `4`）。

#### IT-4 不相交（Disjointness；违例报 `E0317`）

| 条款 | 规则 |
| :--- | :--- |
| (a) | 同一类型头的两个固有 `impl`，目标可合一且有同名成员 → `E0317` |
| (b) | 同一 trait 头、同一目标类型头的两个 `impl`，目标可合一（不论成员）→ `E0317` |
| (c) | 算符沿用 §1.2 第 3 条，“同一目标类型”解释为“目标可合一” → `E0317` |
| (d) | 同一目标类型头的两个不同 trait `impl`，或固有 `impl` 与 trait `impl`，目标可合一且同名方法有两个提供者 → `E0317` |
| (e) | trait `impl` 依赖固有方法提供 trait 方法时（不限于空块盖章），该固有 `impl` 的目标模式须单向涵盖 `τ`，否则 `E0511` |

- **提供者次序**：trait `impl` 中方法 `m` 的提供者依次为 ① 该 `impl` 写出的方法体（无函数体的声明桩不计为写出体，继续回落 ②、③） → ② 涵盖 `τ` 的固有方法（当 trait 成员带 `@operator` 时，算符属性随 trait 声明，算符调用该固有方法） → ③ trait 默认方法体。织入的默认方法体同样算提供者：两个空块 `impl A for S {}` / `impl B for S {}` 都靠默认体提供 `m` 时按 (d) 报 `E0317`；同包内固有方法均参与提供者次序与重叠判定，跨包时模块私有与 `pkg` 固有方法均不充当另一包 trait `impl` 的提供者，运行期按编译期解析的 `impl` 精确派发；
- **合一判定**：两目标形参先改名分开做一阶合一（带出现检查）；约束不参与判定；判定范围是包。

#### IT-5 关联函数

`W.mk()` 不能在类型段写类型实参（现行文法不接受 `W<u8>.mk()`、`W<i32>.K`，解析报 `E0105`）。**候选包括固有 `impl` 与 trait `impl` 的提供者**（trait `impl` 的关联函数与固有 `impl` 走同一条静态路径；trait 默认体提供者除外，`P.mk()` 只盖默认体仍报 `E0348`）。选择规则：唯一候选沿用期望类型绑定 `impl` 形参（不符或绑不出报 `E0345`）；多候选按期望类型与返回类型筛选（`val w: W<i32> = W.mk()` 在 `impl W<i32>` 与 `impl W<u8>` 之间选定前者），仍不唯一报 `E0518_AMBIGUOUS_ASSOC_FN_CALL`。关联常量 `W.K` 同理：常量没有可筛选的返回类型，同一类型头下多个 `impl` 提供同名常量即报 `E0518`。`T.f()` 经见证分派不受影响。固有 `impl` 与 trait `impl` 在同一类型头上写了同名关联函数体时按 `IT-4(d)` 报 `E0317`，不在本条筛选范围。

#### IT-6 平台字长别名

`isize` / `usize` 是透明别名（[`R02 §1`](./02_type_system.md)）：**匹配**按当前目标字长展开；**不相交判定**按全部支持目标的并集（`isize` 可与 `i32`、`i64` 合一，`usize` 可与 `u32`、`u64` 合一），保证程序不会只在某一字长下才报重叠。

#### IT-7 析构钩子位置（违例报 `E0517_DROP_ON_SPECIALIZED_IMPL`）

`pub fn drop(own self)` 只能写在非泛型类型的 `impl` 上，或**目标的每个实参都是 `impl` 形参且互不相同**的 `impl` 上，不要求顺序（`impl<T> W<T>`、`impl<X, Y> Pr<Y, X>` 均合法）；部分 / 全部特化目标（`impl W<i32>`、`impl<T> W<Vec<T>>`）与非线性目标（`impl<T> Pr<T, T>`）上写 `drop` 报 `E0517`（保证 `NeedsDrop` 与泛型体析构在定义处可判定，维持 §3.2 逐指令等价不变式）。

本条只管钩子写在哪里，不豁免 [`R08 §3.4`](./08_ownership_and_borrowing.md) 的定义处规则：静态满足 `IsView` 的类型（`struct V { s: []i64 }`、`impl<T> W<[]T>`）写 `drop` 报 `E0226`；`impl<T> W<T>` 本身合法，之后实例化成 `W<[]i64>` 不再因实例化报 `E0226`。

#### IT-8 自动合成与成组覆写按实例判定

只要对 `H` 的**任一**实例显式写了 `impl Eq for H<…>`（或 `@operator("==")`），`H` 的**全部**实例都不再自动合成 `Eq`、`Hash`。§1.2 规则 2 的成对要求按实例判定：`impl Ord for W<i64>` 要求存在目标能匹配 `W<i64>` 的显式 `Eq`。

#### IT-9 动态分派按实例

- 虚表与见证表按实例生成（§2.2）：方法槽绑定匹配选中的方法，`impl` 形参的字典在匹配点确定；
- `JnTypeDict` 十一元组（槽 0..10，含槽 10 `pred_mask: u32`，64 位 80B / 32 位 56B 零膨胀）不变，`__td` 仍是 `impl` 层在前、方法层在后；
- `fn g<T: Tr>` 以 `T := W<W<u8>>` 实例化时，`impl<U> Tr for W<W<U>>` 的 `U` 字典在匹配点绑定，结果必须与静态路径相同。

---

## 2. 三态动态分发胖指针（`dyn` / `heap dyn` / `gc dyn Trait`）与上下转型

### 2.1 三态胖指针物理布局与隐式向上擦除

运行时多态统一使用显式的 `dyn Trait` 关键字，并与存储模型对齐。在非移动托管堆与统一 `P` 字节裸指针下，三种 `dyn Trait` 在物理上统一表示为 **$2P$（64 位 16B）胖指针 `{ data_ptr: *void, vtable_ptr: *const VTable }`**，虚调用 ABI 为单跳间接 `call vtable->slot[i](data_ptr, args...)`：

| 动态多态类型 | 物理归属与生命周期 | 核心语义与约束 |
| :--- | :--- | :--- |
| **`dyn Trait` / `mut dyn Trait`** | **栈绑定借用胖指针**（无需写 `&`） | **调用处隐式擦除、零堆分配为目标值（待实测）**：只要 `T` 声明了 `impl Trait for T`，栈值 `v` 或原生堆值 `v: heap T` 均可直接隐式传入 `elem: dyn Drawable`；借用锚定唯一词法宿主，调用期宿主锁定（[`R08 §3.1`](./08_ownership_and_borrowing.md)）。**`dyn` 值之间（含 `heap dyn` 转发给 `dyn`）只认同一个 trait 且泛型实参相同；不同 trait 一律报 `E0345`，不做跨 trait / 超 trait 的 `dyn` 转换**（`mut dyn Tr → dyn Tr` 单向降级除外）。**托管对象 `v: gc T` 不在此列**（见下文） |
| **`heap dyn Trait`** | **原生堆唯一所有权多态对象** | `vtable` 头部内嵌具体类型的 `drop_fn`，离开作用域时经虚表精准执行底层具体结构体的析构与原生堆释放 |
| **`gc dyn Trait`** | **托管堆共享多态指针** | `data_ptr` 为托管堆对象裸指针（地址恒定，跨 `AllocGC` 安全点驻留合法）；`gc dyn` 局部变量进影子帧槽位参与根枚举（`R13 §3`），`data_ptr` 经对象头类型描述参与 GC 追踪 |

**擦除的 `impl` 前置与 7 类擦除入口位置清单**：

1. **7 类擦除入口位置（`E0512_DYN_ERASURE_WITHOUT_IMPL` + 视图 `Origin` 溯源）**：具体类型值（栈 `T` 或 `heap T`）擦除为 `dyn Trait` / `mut dyn Trait` / `heap dyn Trait` 前，必须存在目标模式匹配该具体类型的 `impl Trait` 声明（缺失报 `E0512`）。对于栈借用胖指针 `dyn Trait` / `mut dyn Trait`（`IsView = true`），编译器在以下全部 **7 类语法位置**统一执行 `E0512` 校验与视图来源令牌（`Origin`）登记（[`R09 §2`](./09_views_and_origin.md)–[`§3`](./09_views_and_origin.md)）：
   1. 局部变量 `val` / `var` 绑定初始化式（`val d: dyn Drawable = b`）；
   2. 赋值语句右值（`d = b`）；
   3. 函数 / 方法 / 闭包调用位置实参（`render(b)`）；
   4. `return` 返回表达式（`return b`）；
   5. 结构体构造字面量字段初始化式（`Holder { item: b }`）；
   6. 枚举 / 错误变体构造载荷（`Node.Leaf(b)`）；
   7. 固定数组与元组字面量元素（`[b1, b2]` 或 `(b, 1)`）。

   **统一来源规则**：对一切具体源 `x`（无论非视图、`[]T`、`str`、只含视图的记录或含拥有字段的复合视图），擦除为栈 `dyn Trait` / `mut dyn Trait` 时统一取 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$（字符串字面量取 `Static`，其他右值临时取 `Temp_stmt`；已是 `dyn` 的值转发保持原 `Origin`，详见 [`R09 §2`](./09_views_and_origin.md)）。`[N]T`、`Vec<T>`、`String` 擦除为 `dyn Trait` 时按各自原类型查 `impl Trait`，不隐式转为 `[]T` 或 `str`；无对应 `impl` 报 `E0512`。
2. **`mut dyn Trait` 独占借用双向封锁**：擦除为 `mut dyn Trait` 要求源位置为可变位置（否则报 `E0106_READONLY_PARAM_MUTATION`）且未被既有借用或视图冻结（否则报 `E0202_VIEW_INVALIDATION`）；在 `mut dyn Trait` 存活期间，原宿主进入 `MutBorrowed` 状态，既禁止写入 / `mut` / `own` / `drop`（`E0202`），也**双向禁止对原宿主位置的直接只读访问**（`E0106`）。

**`gc T` / `gc dyn` / `gc fn` 的擦除与栈借用边界（多别名绕过冻结保护）**：

- 托管共享对象（`v: gc T`）**只能隐式向上擦除为 `gc dyn Trait`**，**严禁擦除为栈借用 `dyn Trait` / `mut dyn Trait`**（含经 `gc` 路径到达的字段位置，如 `use_dyn(g.btn)`；违者一律报 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`）——因 `gc T` 为多别名类型，栈借用胖指针不锁定其他别名，会整体绕过冻结公理（`R13 §8`）；
- **`gc dyn Trait` 禁止转为栈借用 `dyn Trait` / `mut dyn Trait`**（违者报 `E0215`），对 `gc dyn Trait` 写前缀解引用 `*gc_dyn` 同 `*heap_dyn` 报 `E0345`（不定长类型不可解引用，[`R08 §2.3.1`](./08_ownership_and_borrowing.md)）；
- **对托管闭包 `f: gc fn(...)` 写 `*f` 借出栈闭包视图 `fn(...)` 一律报 `E0215`**（[`R01 §5.3`](./01_declarations_expressions_and_control_flow.md)）。

```jenny
pub struct Canvas {
    pub drawn: i64,
}

pub trait Drawable {
    fn draw(self, mut canvas: Canvas) -> i64
}

pub struct Button {
    pub width: i64,
    pub height: i64,
}

impl Drawable for Button {
    pub fn draw(self, mut canvas: Canvas) -> i64 {
        canvas.drawn += 1
        return self.width * self.height
    }
}

// 栈值或 heap Button 隐式向上擦除为 dyn Drawable
pub fn render_element(elem: dyn Drawable, mut canvas: Canvas) -> i64 {
    return elem.draw(mut canvas)
}

// 托管对象隐式向上擦除为托管多态指针 gc dyn Drawable
pub fn to_managed(own my_gc_btn: gc Button) -> gc dyn Drawable {
    return my_gc_btn
}
```

反例：`gc T` 值禁止擦除为栈借用 `dyn Trait`（`E0215`）：

```jenny expect=E0215
pub struct Canvas {
    pub drawn: i64,
}

pub trait Drawable {
    fn draw(self, mut canvas: Canvas) -> i64
}

pub struct Button {
    pub width: i64,
}

impl Drawable for Button {
    pub fn draw(self, mut canvas: Canvas) -> i64 {
        canvas.drawn += 1
        return self.width
    }
}

pub fn render_element(elem: dyn Drawable, mut canvas: Canvas) -> i64 {
    return elem.draw(mut canvas)
}

pub fn bad(my_gc_btn: gc Button, mut canvas: Canvas) -> i64 {
    return render_element(my_gc_btn, mut canvas)
}
```

**三种 `dyn` 的特征归类**：

| 形态 | 特征 | 计数与析构 | 合法位置 |
| :--- | :--- | :--- | :--- |
| 栈 `dyn Trait` / `mut dyn Trait` | 视图（[`R09 §1.1`](./09_views_and_origin.md)），`¬Send ∧ ¬Sync` | 不拥有，不计数 | 形参与局部借用位置，按视图公理 |
| `heap dyn Trait` | `UniqueMove ∧ NeedsDrop`；`MayContainStrongGc` 保守为真，除非构造点能证明具体类型不含 `gc`（`R13 §9`） | 析构经 vtable `drop_fn` | 任何可持有 `UniqueMove` 的位置 |
| `gc dyn Trait` | `SharedValue`，本身是强 `gc` 引用 | 按统一引用计数计数（`R13 §2.2`）；追踪与终结经对象头 `type_idx`，不经 vtable | 任何可持有 `gc` 的位置 |

- **擦除点不得含 `TreeOnly`**：构造 `heap dyn` / `gc dyn` 时，具体类型须满足 `¬TreeOnly`（含 guard 与冷 `Fiber`），否则报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`（见 §4.2 封闭表）；
- **可空胖指针的空指针位优化**：裸 `dyn Trait` 禁止直接后缀 `?`（`E0302_NULLABLE_DYN`）；可空动态多态引用统一写 `heap? dyn Trait` 与 `gc? dyn Trait`，采用全零双字 `{ data_ptr: 0, vtable_ptr: 0 }`（`vtable_ptr == 0` 哨兵）表示 `null`，64 位物理尺寸恒为 16B、对齐 8B（`sizeof<heap? dyn Trait>() == 16`，见 [`R02 §6`](./02_type_system.md)）；
- **其余存储域不提供 `dyn` 形态**：`gc(weak) dyn`、`arena dyn`、`shared dyn`、`shared(weak) dyn` 报 `E0304`（[`R02 §8.2`](./02_type_system.md)）；用具名字段“包一层”也不能绕开 `E0327`（Arena）或 `Send` / `Sync`（`shared`）检查。Arena 与 `shared` 中需要多态时改用 `enum` 或具体类型；需要弱引用时对持有 `gc dyn P` 的具名 `gc` 包装取 `.weak()`。

### 2.2 `VTable` 头部布局与类型查询三算符

每个具体类型 `T` 对 trait `I` 的实现生成一张全局唯一虚表，头部固定布局如下（按实例判定，方法槽绑定目标模式匹配选中的 `impl` 实体方法）：

| 槽位 | 字段 | 用途 |
| :--- | :--- | :--- |
| 头 0 | `type_id: u64` | 64 位复合 FNV-1a 类型指纹 `[PkgHash32（高 32 位） \| TypeHash32（低 32 位）]`，用于向下转型判别（§2.3）与 `dyn_type_id()` |
| 头 1 | `drop_fn` | 具体类型的析构函数指针（`heap dyn` 精确析构释放） |
| 头 2 | `size: u64` | 具体类型尺寸（释放与字典传递复用） |
| 头 3 | `align: u64` | 对齐要求 |
| 头 4 | `trace_fn` | 具体类型的追踪函数（含 `gc` 引用时非空，否则为 null），`heap dyn` 值经此被 GC 追踪（`R13 §7`） |
| 头 5 | `detach_fn` | 具体类型的拆边函数（与 `trace_fn` 同时为空或非空），后备追踪清扫时只将强 `gc` 槽置空、不析构不释放壳（`R13 §6`） |
| 6.. | 方法槽 | 按 trait 方法声明序排列；`own self` 方法的槽位指向编译器生成的**消费 thunk** |

**`heap dyn` 的消费路径**：

1. **`own self` 虚调用**：`x.finish()`（`x: heap dyn P`，`finish(own self)`）调用 VTable 槽位中的消费 thunk：把 pointee 按位移入具体方法的按值 `self` → 释放堆壳（不析构 pointee）→ 调用具体方法（此后 pointee 析构归方法体）。调用后 `x` 置 `Moved`，每个对象恰好一次析构、一次释放壳；
2. 栈 `dyn`、`gc dyn` 与 `gc T` 上调用 `own self` 方法一律报 `E0211`（[`R08 §2.5`](./08_ownership_and_borrowing.md)）；
3. 消费型向下转型见 §2.3。

**编译期 / 泛型类型查询三算符（`sizeof<T>()` / `alignof<T>()` / `typeid<T>()`）、`CanonicalTypeKey` 与 `dyn_type_id()`**：

1. **三算符良构约束与求值时机**：
   - **`sizeof<T>() -> usize` 与 `alignof<T>() -> usize`**：要求 `T` 为有固定物理尺寸的完整类型（禁止 `void`、`never`、裸 `dyn Trait` / `mut dyn Trait`，违者报 `E0340_INVALID_TYPE_QUERY_TARGET`）。当 `T` 为具体类型（或经单态化展开后）时为编译期常量，**可用于定长数组长度 `[sizeof<Header>()]u8`** 及编译期求值上下文（[`R19`](./19_comptime_and_spin.md)）；当 `T` 为未单态化的泛型形参时，降级为运行期读取隐藏字典形参 `__td.size` / `__td.align`（禁止在泛型体内用于 `[sizeof<T>()]u8` 数组长度或 `const { ... }`，违者报 `E0340`）；
   - **`typeid<T>() -> u64`**：要求 `T` 满足 **`¬IsView(T)`** 且非 `void` / `never`（禁止对借用视图 `str`、`[]U`、`mut []U`、`dyn Trait`、`mut dyn Trait`、栈闭包、含视图字段的 `struct` / `enum` 求静态类型指纹，违者报 `E0340_INVALID_TYPE_QUERY_TARGET`；`BumpArena` 与 `arena` 族均非视图，正常参与指纹生成）。支持**两阶段检查**（§4.1）：泛型函数定义处允许写 `typeid<T>()` 并读取 `__td.type_id`，实例化点校验具体实参满足 `¬IsView(T)`（违者报 `E0340`）；
   - **`dyn_val.dyn_type_id() -> u64`**：所有 `dyn Trait` / `mut dyn Trait` / `heap dyn Trait` / `gc dyn Trait` 内建提供只读方法 `.dyn_type_id() -> u64`（直接读取 `vtable->type_id`），与 `typeid<Concrete>()` 共用同一公式；不提供从值表达式反推类型的 `typeof(expr)`。
2. **`CanonicalTypeKey` 唯一规范化键与全构建图碰撞检测（`E0341_TYPE_ID_COLLISION`）**：
   - 任意满足 `¬IsView(T)` 且非 `void` / `never` 的类型 `T` 先将关联类型投影完全归一为具体目标类型，再按以下无空格规则确定 `(PkgModKey, CanonicalTypeKey)`：
     - 内建非泛型类型：`PkgModKey = "builtin"`，`CanonicalTypeKey = "<TypeName>"`；
     - 内建泛型与构造器：`PkgModKey = "builtin"`，子类型全称 `full(U)`（当 `PkgModKey(U) == "builtin"` 时取 `CanonicalTypeKey(U)`，否则取 `PkgModKey(U) + ":" + CanonicalTypeKey(U)`）：`Vec<U>` $\rightarrow$ `"Vec<" + full(U) + ">"`（`SlotBuf` / `SlotPut` / `Range` / `RangeInclusive` 同理），可空 `U?` $\rightarrow$ `"opt<" + full(U) + ">"`（`heap? U` 归一为 `opt<heap<U>>`），结果 `U ! E1 | E2` $\rightarrow$ `"res<" + full(U) + "!" + sort(full(Ei)).join("|") + ">"`，定长数组 `[N]U` $\rightarrow$ `"[" + N + "]" + full(U)`，元组 $\rightarrow$ `"(" + full(U1) + "," + ... + ")"`，存储与外源构造器 $\rightarrow$ `"heap<...>"` / `"gc<...>"` / `"gc_weak<...>"` / `"shared<" + mode + "," + full(U) + ">"` / `"shared_weak<" + mode + "," + full(U) + ">"`（裸 `shared` 归一为 `mode = "readonly"`）/ `"handle<...>"` / `"borrow<...>"` / `"borrow_mut<...>"` / `"arena<...>"`（含 `"arena<str>"`）/ `"arena_mut<...>"` / `"raw<...>"` / `"raw_mut<...>"`，装箱函数与擦除多态 $\rightarrow$ `"heap_fn<(" + params + ")->" + full(Ret) + errSuffix + ">"`（每个形参编码为 `(read|mut|own):full(Pi)`）/ `"gc_fn<...>"` / `"heap_dyn<...>"` / `"gc_dyn<...>"`；
     - 用户包名义类型（`struct` / `enum` / `error`）：`PkgModKey = "<pkg_id>::<mod_path>"`（单文件模式取 `"<main>"`；本地路径包用相对入口包根的正斜杠路径——入口根包 `path:.`，依赖如 `path:deps/acme`，标准库 `std`——不含本机绝对路径，见 [`R05 §3.3`](./05_modules_blueprints_and_stdlib_surface.md)），`CanonicalTypeKey = "<DeclName>"` 或 `"<DeclName><" + full(U1) + ",...>"`。
   - 生成公式固定为 $\text{typeid}(T) = (\text{fnv1a}_{32}(\text{PkgModKey}) \ll 32) \mid \text{fnv1a}_{32}(\text{CanonicalTypeKey})$。编译器在全构建图维护全局映射 `Map<u64, string>`，若两个不同规范化类型产生相同 64 位 `type_id`，静态报 `E0341_TYPE_ID_COLLISION`。

### 2.3 基于类型指纹的安全向下转型

1. **统一使用 `is` / `guard ... is` / `match` 模式窄化**：严禁不安全指针强转；对 `dyn Trait`、`heap dyn Trait`、`gc dyn Trait` 的向下还原统一使用 `is` 模式匹配，编译器生成 $O(1)$ 的 `elem.vtable->type_id == TYPE_ID_Concrete` 比较指令；
2. **窄化绑定与三条校验**：
   - `if elem is Button(b)` 中 `b` 为 [`R08 §4`](./08_ownership_and_borrowing.md) 定义的**借用绑定**：类型为 `Button`、状态 $\sigma(b) = \texttt{Borrowed}(\text{elem})$，适用三禁忌（禁 `own` / 禁 `mut` / 禁逃逸），宿主 `elem` 在分支体期间锁定；
   - 对 `heap dyn Trait` 向下转型，`b` 借用原生堆对象，受借用方存活期保护；对 `gc dyn Trait` 向下转型，`b` 是 **`retain` 出的独立 `gc Concrete` 强引用**（类型保留 `gc` 构造器），不是借用绑定；随后经 `b` 借用其内部位置，按 `R13 §8` 登记访问；
   - **向下转型的三条静态校验**：① 还原成的具体类型 `Concrete` 必须实现该 `dyn` 的 trait，否则报 `E0345_TYPE_MISMATCH`；② 向下转型**只有 `Concrete(v)` 一种写法**，记录形态 `d is Concrete { f: x }` 报 `E0319_PATTERN_SHAPE_MISMATCH`；③ 在 `dyn Trait`（含 `heap dyn` / `gc dyn`）上写限定枚举或错误变体模式（如 `d is E.A`、`d is E.B(k)`）报 `E0345_TYPE_MISMATCH`；
   - **`own` 消费型模式绑定**：对 `heap dyn Trait` 的消费绑定 `if x is Button(own b)` 中，`b: heap Button` **复用原堆壳**（不释放、不搬移），`x` 在 `then` 分支置 `Moved`，`else` 分支照 $\varphi$-Join 规则；对栈 `dyn Trait` 不存在可消费值，`own` 标记一律报 `E0211` 绑定变体。

```jenny
pub trait Drawable {
    fn area(self) -> i64
}

pub struct Button {
    pub width: i64,
    pub height: i64,
}

impl Drawable for Button {
    pub fn area(self) -> i64 {
        return self.width * self.height
    }
}

pub fn inspect_widget(elem: dyn Drawable) -> i64 {
    if elem is Button(b) {
        return b.width * b.height
    }
    return 0
}
```

---

## 3. 三位一体泛型编译策略与泛型类型系统

### 3.1 三位一体按需分级编译策略（L2 性能层，目标值均待实测）

Jenny 严禁无约束鸭子类型模板，所有泛型类型参数 `T` 在函数定义处即按 Trait Bounds 完成 100% 静态检查。后端代码生成采用**三位一体按需分级编译策略**（以下全部性能与体积指标均为**目标值（待实测）**）：

1. **同构指针擦除优化（针对 `gc T` 全模式永久开启）**：所有 `gc User`、`gc Order` 物理上统一为 `P` 字节裸指针且具有相同计数与追踪语义，编译器在 Debug 与 Release 后端均自动将 `Vec<gc User>`、`Vec<gc Order>` 合并指向同一份 `Vec<gc GcObject>` 机器码模板，二进制膨胀为**目标值（待实测）**；
2. **字典传递模式（Debug 默认开启 & `@dynamic` 显式开启）**：在开发构建时值类型泛型默认隐式传入 `JnTypeDict` 类型描述符（§3.2），每个泛型函数全局仅编译 1 次，以降低中间代码与调试符号膨胀（具体比例为**目标值（待实测）**）；标注 `@dynamic` 或 `-Oz` 极限体积模式时 Release 下同样保持单份机器码输出；
3. **静态单态化（`--release` 生产态针对值类型与 `heap T` 自动开启）**：对未标记 `@dynamic` 的值类型与 `heap T` 泛型生成专用机器码并内联方法调用，以解锁自动向量化（**目标值（待实测）**）。静态单态化设最大泛型展开深度上限 **`64`**（`MONO_DEPTH_LIMIT = 64`）；若函数体以递增/嵌套构造的类型实参递归调用自身（无界多态递归，如 `f<T>` 递归实例化 `f<Wrap<T>>`），静态单态化阶段超限时失败关闭，无界多态递归留待 `v0.3` 经 §3.2 字典传递路径支持；
4. **定义处 `NonView` / `Boxable` 约束与实例化期检查与三模式无关**：无论单态化、字典传递还是擦除，泛型定义处直接将形参放入引用构造器内层或内建容器元素位须在签名显式声明 `Boxable` / `NonView`（不满足报 `E0515`）；无约束泛型类型别名与泛型外层 `T?` 在实例化后触发构造器组合矩阵违例报 `E0305`（[`R02 §8.2`](./02_type_system.md)）。

### 3.2 字典传递类型描述符 `JnTypeDict`（十一元组）

规范布局固定为 **十一元组**（槽位 `0`–`10`），与 `VTable` 头 0 槽对齐；槽位 `10`（`pred_mask: u32`）紧接槽位 `9`（`is_direct_gc: bool`）并复用结构体尾部对齐填充位，**64 位总宽维持 80B（`pred_mask` 偏移 76）、32 位总宽维持 56B（`pred_mask` 偏移 52），对齐维持 8B，零结构体膨胀**：

| 槽位 | 字段 | 类型 | 各特征下的织入义务 |
| :---: | :--- | :--- | :--- |
| 0 | `type_id: u64` | 标量 | 64 位复合 FNV-1a 类型指纹（与 VTable 头 0 槽及 `typeid<T>()` 同源；当实参为视图 `IsView(T)` 时置 `0`） |
| 1 | `size: u64` | 标量 | 槽位宽度（对应单态化的 `sizeof<T>()`） |
| 2 | `align: u64` | 标量 | 槽位对齐（对应单态化的 `alignof<T>()`） |
| 3 | `copy_fn` | 函数指针 | 按位拷贝（移动语义载体）：`TrivialCopy` 退化为 `memcpy`；`UniqueMove` 的移动点同样走按位拷贝，源槽失效由机器码静态保证；`SharedValue` 的**浅拷贝**（不含 `retain`） |
| 4 | `drop_fn` | 函数指针或 null | `NeedsDrop` 必载（元素级析构）；`TrivialCopy` 为 null |
| 5 | `retain_fn` | 函数指针或 null | `SharedValue` 必载（如 `String` 的 `jn_str_retain` 与 `gc T` 计数递增）；其余为 null |
| 6 | `release_fn` | 函数指针或 null | `SharedValue` 必载，与 `retain_fn` 配对 |
| 7 | `trace_fn` | 函数指针或 null | `MayContainStrongGc` 必载（供后备追踪标记元素内的 `gc U`）；其余为 null |
| 8 | `detach_fn` | 函数指针或 null | `MayContainStrongGc` 必载（后备追踪清扫时可变地拆除元素内的强 `gc` 边，`R13 §4`、`§6`）；其余为 null |
| 9 | `is_direct_gc: bool` | 标量 | 实参是直接强指针 `gc U` / `gc? U` 时为真（泛型 `struct` 按 [`R02 §4`](./02_type_system.md) 排序键计算字段偏移所需，`trace_fn` 非空不足以区分直接与间接持有） |
| 10 | `pred_mask: u32` | 标量 | 10 项闭合内建谓词位掩码（bit `0`–`9` 依次为 `TrivialCopy`、`UniqueMove`、`SharedValue`、`NeedsDrop`、`GcTrace`、`Send`、`Sync`、`ArenaStorable`、`TreeOnly`、`DomainBound`；bit `10`–`31` 保留为 `0`），供普通泛型体内 `@spin if T is <Pred>` 字典传递模式按位分流（[`R19 §2.4`](./19_comptime_and_spin.md)） |

**双模式逐指令等价不变式**：单态化（Release）与字典传递（Debug）两种编译模式，对同一程序点的 `retain` / `release` / `drop` 的**触发次数与先后顺序必须逐指令等价**（可观察析构时点不变式）；两模式允许的差异仅限于分派形式（静态直接调用 vs 描述符间接调用）与内联深度。

### 3.3 泛型约束见证字典 `JnWitnessDict`、类型集约束与常量泛型

1. **定义处静态边界拦截（`E0339` + 接收者三态校验）**：
   - 在泛型函数或泛型 `impl` 体内，对类型为裸泛型形参 `T`（或 `heap T`）的接收者 `x`：仅允许调用 `T` 的 Trait Bounds（含 `Ord` 自动蕴含的 `Eq`）中声明的实例方法、关联函数（`T.f(...)`）与 `@operator` 运算符；调用任何未在 Trait Bounds 中声明的方法 / 关联函数 / 运算符，或直接访问 / 赋值字段 `x.field`，在泛型定义处直接静态报 `E0339_UNKNOWN_MEMBER_OR_METHOD`（类型集约束形参 `<T: A | B>` 的表达式位字段投影例外见第 3 条）；
   - **接收者三态强制校验**：Trait 约束方法的接收者模式（默认只读 `self` / `mut self` / `own self`）在泛型定义处直接绑定到 `x: T` 的调用点——对只读形参调用 `mut self` 报 `E0106_READONLY_PARAM_MUTATION`，调用 `own self` 未写 `own` 报 `E0211_IMPLICIT_MOVE_FORBIDDEN`，消费后再使用报 `E0201_USE_AFTER_OWN`。
2. **运行期见证字典 `JnWitnessDict` 分派协议**：
   - 当泛型形参 `T` 带有 Trait 约束 `T: B_1 + ... + B_k` 时，Debug 字典传递模式除传入 `JnTypeDict` 外，同步为每个约束传入对应的见证函数表 **`JnWitnessDict`**（函数指针数组按 Trait 方法声明序排列，与 `VTable` 第 `6..` 槽同构；按实例判定生成见证表，`__td` 前导保持 `impl` 层在前、方法层在后）；
   - 泛型体内对 `x.m(args...)` 或 `T.f(args...)` 的调用经 `JnWitnessDict` 间接分派。
3. **泛型类型并集约束 `<T: A | B>` 与类型集别名**：
   - **递归分类与位置门禁**：顶层 `type` 声明展开后含 `|`（或间接引用类型集别名如 `SignedInt`、`UnsignedInt`、`Int`、`Float`、`Numeric`）归类为 `TypeSetAlias`，仅允许出现在泛型类型形参约束位置 `<T: ...>` 或另一 `type` 右侧；用于变量、参数、返回值、字段等值类型位置报 `E0343_TYPE_SET_IN_VALUE_POSITION`；直接或间接循环引用报 `E0342_CYCLIC_TYPE_OR_CONST`；
   - **候选集规范化与定义处一致性**：将 `<T: ...>` 展开为按 `(PkgModKey, CanonicalTypeKey)` 字典序去重排序的确定性序列 $S = [\tau_0, \dots, \tau_{n-1}]$（交集为空集报 `E0515_TRAIT_BOUND_UNSATISFIED`）；函数体内对 `T` 的算符、字面量、字段访问、方法调用与关联常量须对每个 $\tau_i \in S$ 均合法且将 $\tau_i$ 还原为 `T` 后的返回类型与错误通道 `! E` 100% 精确相等；
   - **候选同名方法 / 关联函数签名一致**：经 `T` 调用的实例方法 `x.m(...)` 与关联函数 `T.f(...)`，各候选提供者（用户 `impl` 与内建方法同规则）的签名须逐位一致：形参个数、形参类型（候选类型自身按 `T` 还原后比较）、形参三态、`self` 有无与模态、泛型形参声明、错误通道与返回类型。任一不一致在调用点报 `E0345_TYPE_MISMATCH`，消息点名两个候选与不一致的位置（字面量实参不例外）；
   - **候选同名字段直接访问（第 1 条的表达式位例外）**：对类型集泛型形参 `<T: A | B>`（含经类型集别名展开）在表达式位置直接访问字段 `x.f`（包括读字段 `x.f`、可选链 `x?.f` 与可变实参 `mut x.f`）：
     1. **存在性**：每个候选 $\tau_i \in S$ 均须为含有字段 `f` 的结构体类型（泛型候选按其实例实参代入字段类型）；任一候选非结构体或缺少字段 `f` 时报 `E0339_UNKNOWN_MEMBER_OR_METHOD`；
     2. **跨候选类型一致**：各候选上字段 `f` 的类型必须逐位一致——先按候选自身替换（`Self` / $\tau_i \to T$）比较，若不一致再按具体类型（`Self` $\to \tau_i$）比较，两者均不一致时报 `E0345_TYPE_MISMATCH`（消息点名两个候选与字段类型差异）；
     3. **可见性**：存在性与类型一致性通过后，逐候选校验可见性，任一候选上的字段 `f` 对使用点不可见时报 `E0519_FIELD_NOT_VISIBLE`（见 [`R05 §1.1`](./05_modules_blueprints_and_stdlib_surface.md) `FV-6`）；
     4. **赋值左值边界**：上述例外仅适用于表达式位置（`x.f`、`x?.f`、`mut x.f` 实参）；赋值语句左值 `x.f = v` 按第 1 条报 `E0339_UNKNOWN_MEMBER_OR_METHOD`。
   - **类型集约束形参上的字面量逐候选判**：字面量进入类型集约束的形参 `T`（`return 1`、`val x: T = 1`、实参、二元运算、比较、取负）时，在每个候选 $\tau_i$ 下各按 [`R02 §1.1`](./02_type_system.md) 的普通字面量定型规则判一次，**全部成立才接受**；有一个不成立就报该候选下本来的码（整数越界、浮点进整数报 `E0313`，种类不容报 `E0345`），消息点名候选（如 `<T: i64 | u8>` 上 `return 300` 报 `E0313` 点名 `u8`；`<T: i64 | f64>` 上 `1` 合法、`1.5` 在 `i64` 下不成立）；内建类型集别名同理逐候选；
   - **字典传递 ABI（`__ts_<Param>: u32`）与 `EffectSummary.setCalls`**：在 Debug 字典传递模式下，不改动 `JnTypeDict` 槽位，而是按签名唯一决定的候选序列 $S_j$ 传入候选序号见证参数 `uint32_t __ts_Tj`（取值 $k \in [0, |S_j|)$），被调函数体内按 `switch (__ts_Tj)` $O(1)$ 分派；编译期效果推导在 `EffectSummary` 中记录参数化依赖 `setCalls: [(T_j, op)]`（[`R04 §5.1`](./04_errors_and_effects.md)）。

正例（各候选同名方法将候选类型自身还原为 `T` 后签名逐位一致）：

```jenny
struct A { x: i64 }
struct B { x: i64 }
impl A {
    pub fn add(self, o: A) -> i64 { return self.x + o.x }
}
impl B {
    pub fn add(self, o: B) -> i64 { return self.x + o.x }
}
fn sum_pair<T: A | B>(a: T, b: T) -> i64 {
    return a.add(b)
}
```

反例（候选方法形参类型不一致，`E0345`，字面量实参不例外）：

```jenny expect=E0345
struct A { x: i64 }
struct B { x: i64 }
impl A {
    fn step(self, o: i64) -> i64 { return self.x + o }
}
impl B {
    fn step(self, o: i32) -> i64 { return self.x + o.as<i64>() }
}
fn bad_param<T: A | B>(a: T) -> i64 {
    return a.step(1)
}
```

反例（候选方法 `self` 模态不一致，`E0345`）：

```jenny expect=E0345
struct A { x: i64 }
struct B { x: i64 }
impl A {
    fn bump(mut self) -> i64 {
        self.x = self.x + 1
        return self.x
    }
}
impl B {
    fn bump(self) -> i64 { return self.x }
}
fn bad_self<T: A | B>(mut a: T) -> i64 {
    return a.bump()
}
```

4. **受控常量泛型参数 `<T, const N: IntType>`**：
   - **允许的常量形参类型**：严格限定为 **12 个离散值类型 / 别名**（8 个定宽整数 `i8`–`u64`、2 个平台字长别名 `isize` / `usize`、`bool`、`char`），禁止浮点数或结构体；
   - **编译期求值与传递**：常量实参（及 `[N]T` 长度位）须通过 CTFE 求值为确定常量（非常量、整数除零 / 溢出或数组长度 $N < 0$ 报 `E0344_NON_CONST_EXPR`）；两个实例相等当且仅当类型实参与求值后的常量值均相等（如 `[4]i32` 与 `[2 + 2]i32` 同型）；在 Debug 字典传递模式下，每个常量形参 `const N: T_c` 作为独立标量形参 `__const_N: T_c` 传入。

### 3.4 泛型函数名作值

泛型函数的名字出现在值位置（不作被调）时，类型实参由**期望的 `fn` 类型**确定：

1. 期望类型必须是 `fn` 类型（绑定标注、`fn` 形参、`return` 等），形参个数与模式须一致；形参类型与返回类型逐位合一，得到各类型实参。实参位的期望类型先按外层被调的实例化代入（`ap<T>(g: fn(T) -> usize, a: T)` 以 `ap(szv, n)` 调用、`n: i32` 时，`szv` 的期望类型是 `fn(i32) -> usize`）；
2. 代入后的签名须与期望类型逐位相同；约束（trait bound、类型集）照常校验（`E0515`）；
3. 期望类型缺失、不是 `fn` 类型、形参个数不符、有类型形参绑不出或代入后不符，报 `E0345_TYPE_MISMATCH`；
4. 字典传递模式下，作值点按绑定结果补齐 `__td` / `__ts` 前导，得到的函数值与同签名的非泛型函数值调用约定相同；
5. **位置不限于单个值位**：元组 / 数组字面量的元素位（`return (1, gid)`、`val a: [2]fn(i64) -> i64 = [gid, gid]`）按元素位的期望类型逐项走同一套规则；同一个泛型函数在不同元素位可以实例化成不同类型（`(gid, gid)` 进 `(fn(i64) -> i64, fn(bool) -> bool)`）。泛型函数值的类型在作值点直接定型为实例化后的 `fn` 类型。

```jenny
fn szv<T>(a: T) -> usize { return sizeof<T>() }
fn ap<T>(g: fn(T) -> usize, a: T) -> usize { return g(a) }
fn demo() -> usize {
    val g: fn(i32) -> usize = szv
    val m: u8 = 1
    return g(1) + ap(szv, m)
}
```

### 3.5 泛型调用的类型实参推断优先级

泛型调用（自由函数、方法、关联函数、枚举 / 结构构造）的类型实参按以下固定顺序确定（规则检查与兼容检查共用唯一顺序）：

1. **显式类型实参**（`g<i64>(…)`）已定，不再与别的来源合一；
2. **期望类型对返回类型合一**，优先于按实参推导（如 `val v: Vec<i64> = Vec.new()`）。期望类型先剥去两层与 `T` 无关的壳：
   - **错误通道**：去向是 `T ! E` 时按 `T` 定型，错误通道提升另记；
   - **可空层**：去向是 `T?`、而返回类型本身**不可空**时，那一层 `?` 不属于 `T`——值先按 `T` 定型、再提升到可空。这一层期望只作**后备**：先由实参推出类型实参，实参没绑出来的形参才用去掉 `?` 的期望合一；
3. **按实参合一**：字面量的自然型不参与冲突；已有静态类型的实参再绑出不同类型报 `E0345`；
4. 约束（trait bound、类型集）照常校验（`E0515`）。

**`null` 字面量不参与类型实参推断**：类型实参只能由 `null` 决定时必须显式书写——`gid(null)` 进 `i64?` 去向不接受（期望把 `T` 定为 `i64`，`null` 无法进入），须写 `gid<i64?>(null)`；`choose(c, null, v)` 同理写 `choose<i64?>(c, null, v)`；`null` 实参落于类型形参位报 `E0345` 并提示显式写类型实参。无实参、返回裸 `T` 的调用进可空去向仍按第 2 条后备步骤绑 `T`（`val k: S? = make()` 绑 `T = S`）。

---

## 4. 五特征自动推导、擦除载体谓词封闭表与容器值语义

### 4.1 五特征自动推导表

编译器在类型检查阶段自动为所有类型 `T` 推导以下底层正交内建特征，全部由字段结构递归判定，零用户标注：

| 特征 | 定义 | 典型成员 |
| :--- | :--- | :--- |
| `TrivialCopy` | 纯位模式，按位拷贝即语义拷贝，无析构义务（且无自定义 `drop`） | 标量、`bool`、`char`、定长数组 `[N]i64`、纯标量 `struct`、弱柄 `handle T`、`gc(weak) T`、`arena` 族胖指针、`raw T` / `raw(mut) T` |
| `UniqueMove` | 含唯一所有权资源（或自定义 `drop`），移动必须显式 `own`，赋值即转移 | `heap U`、`Vec<T>`、`SlotBuf<T>`、含 `heap U` 字段的 `struct`、主柄 `handle(own) U`、`borrow T`、`borrow(mut) T`、`BumpArena` |
| `SharedValue` | 赋值自动 `retain` 共享拷贝（不报 `E0211`），`own` 为零计数移动 | `String`、`gc T`、`shared(mode) T`、`shared(mode, weak) T` |
| `GcTrace` | 本身为 `gc U` 或内部含有 `gc U` 的类型；按 `MayContainStrongGc` 判定（擦除类型 `heap fn` / `heap dyn` 保守为真，除非构造点能证明不含 `gc`；泛型定义处与实例化后各查一次，`R13 §9`） | `gc User`、含 `gc U` 字段的 `struct`、`gc dyn Trait` |
| `NeedsDrop` | $\text{UniqueMove} \lor \text{SharedValue} \lor$ 定义了 `pub fn drop(own self)` | 上两类的并集加自定义 `drop` |

**判定规则**：

- **原生指针 `raw` 与零尺寸标记 `Phantom<T>` 的谓词**：`raw T` / `raw(mut) T` 为 $\text{TrivialCopy} \land \text{ArenaStorable} \land \lnot\text{TreeOnly} \land \lnot\text{DomainBound} \land \lnot\text{MayContainStrongGc} \land \lnot\text{Send} \land \lnot\text{Sync}$；`Phantom<T: NonView>` 虽零字节（`sizeof == 0`、`alignof == 1`），但静态全谓词透明穿透 `T`（`IsView = false`、`FfiSafe = false`，`TrivialCopy`/`UniqueMove`/`SharedValue`/`NeedsDrop`/`TreeOnly`/`DomainBound`/`MayContainStrongGc`/`ArenaStorable`/`Send`/`Sync`/`DropEff` 均按 `T` 判定），用于裸指针底层容器向类型系统传导元素的所有权、GC 与析构效果约束；
- **句柄的谓词**：主柄 `handle(own) T` 为 $\text{UniqueMove} \land \text{NeedsDrop} \land \lnot\text{Send} \land \lnot\text{Sync}$；弱柄 `handle T` 为 $\text{TrivialCopy} \land \lnot\text{NeedsDrop} \land \lnot\text{Send} \land \lnot\text{Sync}$。两者的 `DomainBound`、`ArenaStorable`、`TreeOnly` 判定分别见 [`R06 §6.1`](./06_memory_model_and_axioms.md)、`R11 §6`、`R12 §5`；
- **三特征互斥优先级**：$\text{NeedsDrop} \supseteq \text{UniqueMove} \cup \text{SharedValue}$；一个类型不可同时满足 `UniqueMove` 与 `SharedValue`；
- **`GcTrace` 与前四者正交**：`gc T` 同时满足 $\text{SharedValue} \land \text{GcTrace}$，容器实现分别响应“所有权 / 计数协议”与“追踪 / 拆边协议”（`trace_fn` / `detach_fn`，`R13 §7`）；
- **抽象形参判定层级**：
  1. **所有权操作**：泛型定义处，对无约束形参 `T` 按最保守假设判定：$\text{UniqueMove} \land \text{NeedsDrop} \land \lnot\text{Send} \land \lnot\text{Sync}$——复制（`val y = x`）报 `E0211`，`own` 移交照常，析构经 `JnTypeDict.drop_fn`（显式 `drop x` 同样经 `drop_fn`，平凡实例为空操作，实例化处不报 `E0221`，见 [`R08 §3.4`](./08_ownership_and_borrowing.md)），`T` 不得进入要求 `Send` 的位置；
  2. **内建标记约束放行**：`<T: NonView>` 排除视图可作容器元素、`Phantom<T>` 与 `raw` 内层；`<T: Boxable>` 排除视图、引用构造器与 `T?` 可直接作非 `raw` 引用构造器内层；`<T: ArenaStorable>` 可存入 Arena 并蕴含 `TrivialCopy` 与 `NonView`；`<T: FfiSafe>` 满足全位模式合法的 C ABI 互操作约束并蕴含 `TrivialCopy` 与 `NonView`；`<T: TrivialCopy>` 可按位复制且无析构义务（蕴含 `NonView`）；`<T: SharedValue>` 复制即 `retain`（蕴含 `NonView`）；`<T: UniqueMove>` 满足唯一移动；`<T: Send>` / `<T: Sync>` 见 [`R06 §6.1`](./06_memory_model_and_axioms.md)（均蕴含 `NonView`）；
  3. **`@spin if T is <特征>` 分支**：分支内按收窄后的特征判定（容器白盒特征分流依此工作，见 §4.3 与 [`R19 §2.4`](./19_comptime_and_spin.md)；当前编译器已落地所有权层对 `TrivialCopy` / `SharedValue`〔均蕴含 `NonView`〕的德摩根分支精化与汇合还原，类型约束层对 `ArenaStorable` / `Send` / `Sync` 的分支精化下推见编译器台账 [`D468`](../../../ledger/compiler.md#d468)）；
  4. **约束不经自动脱壳满足**：接收者自动脱壳（[`R08 §2.5`](./08_ownership_and_borrowing.md)）只作用于方法调用的接收者；`gc U` / `heap U` 作类型实参时，不因 `U` 实现了某 trait 而满足 `T: Trait` 约束——该类型自身须实现该 trait；
  5. **经类型形参约束的调用用签名契约**：泛型体内经约束调用（`x.m()`，`x: T: Trait`）的视图流按 `FlowContract` 计算，`dyn` 方法与函数值同理（[`R09 §4.1`](./09_views_and_origin.md)）；
  6. **两类判定的时机区分**：
     - **定义处闭环**：所有权操作与 `NonView` / `Boxable` / `ArenaStorable` 边界在定义处按签名与保守假设检查（容器元素要求 `NonView`，引用构造器直接内层要求 `Boxable`，`arena T` 同时要求 `ArenaStorable`、`arena []T` 仅要求元素 `ArenaStorable`，缺约束报 `E0515`；调用点按签名校验实参）；
     - **视图传播**：未排除视图的类型形参按“可能是视图”参与 [`R09 §3.4`](./09_views_and_origin.md) 被调方规则（可作写入 `mut` 位置的视图源，其 `Origin` 计为该形参）；调用方规则按实例化后的类型判定；
     - **实例化期二阶段检查**：`TreeOnly` 非树宿主禁令（`R12 §5`）、`DomainBound`（[`R06 §6.1`](./06_memory_model_and_axioms.md)）、泛型外层 `?` 与无约束泛型别名展开的构造器组合矩阵（`E0305`，[`R02 §8.2`](./02_type_system.md)）、含 `gc` 类型的钩子禁令 `E0213`（`R13 §9`）以及泛型体内 `typeid<T>()` 的 `¬IsView(T)` 约束（`E0340`，§2.2）：定义处检查具体类型，涉及形参的部分推迟到实例化后检查，违者在实例化点报错并指向定义。

### 4.2 擦除载体谓词封闭表（单一出处）

不透明载体（`heap dyn`、`heap fn`、`gc dyn`、`gc fn`、冷 `Fiber`［*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*］）擦去了具体内容，按类型结构归纳的谓词在载体上按本节封闭；[`R06 §4.1`](./06_memory_model_and_axioms.md) 引用矩阵与 [`R06 §9.3`](./06_memory_model_and_axioms.md) `A12` 受限宿主表中涉及载体的格子均由本表推出。

**六种封闭策略**：

| 代号 | 策略 | 类型层答案 | 擦除后靠什么保证 |
| :-: | :--- | :--- | :--- |
| **F** | 固定 | 由载体类型本身决定，与内容无关 | 无需 |
| **R** | 构造点拒绝 | 恒为假 | 内容满足谓词的具体类型在擦除点被拒绝 |
| **D** | 保守 + 描述符 | 保守为真，构造点能证明不含时可为假 | 载体头部携带运行期描述符（`drop_fn`、`trace_fn`、`detach_fn`） |
| **P** | 构造点许可证明 | 类型层为假；仅在构造点可见的静态执行点放行 | 离开构造点后无法再证明，只能按假处理 |
| **V** | 值属性 | 类型层保守为真；构造点可判豁免 | 豁免只在构造点成立（[`R09 §1.1`](./09_views_and_origin.md) 两分） |
| **E** | 擦除禁止 | — | 该存储类别不提供此载体（`E0304`） |

**谓词封闭表**：

| 谓词 ↓ / 载体 → | `heap dyn` | `heap fn` | `gc dyn` | `gc fn` | 冷 `Fiber`（`v0.4`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `IsView` | R：假（`E0203`） | R：假（借用捕获不得进入，`E0205`） | R：假 | R：假（只收零捕获、`[copy x]` 与 `[own v]`［`¬TreeOnly`，`E0335`］；裸写 `[x]` 报 `E0205`） | V：有借用时为视图，零借用豁免只在调用点判定（[`R09 §1.1`](./09_views_and_origin.md)） |
| `IsExclusiveView`（基础：`mut []T`、`mut dyn Trait`；对元组 / 可空 / 结果结构传染） | R：假（`E0203`） | R：假（`E0205`） | R：假 | R：假 | F：假（泛型实参同时受 `¬IsExclusiveView` 报 `E0515`） |
| `TreeOnly` | R：假（`E0335`） | R：假（`E0335`） | R：假 | R：假 | F：真（只留在树形存储） |
| `MayContainStrongGc` | D：保守真；vtable 头携带 `trace_fn` / `detach_fn`（`R13 §7`） | D：同左，环境盒头部 | F：真 | F：真 | F：假（帧在创建时自登记根，[`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)） |
| `NeedsDrop` | F：真（vtable `drop_fn`） | F：真 | F：真 | F：真 | F：真 |
| `Send` | P：投递入口构造点逐个检查具体类型，并查被擦除体的域局部推导事实（[`R06 §6.1`](./06_memory_model_and_axioms.md)） | P：同左，逐个检查捕获项 | F：假 | F：假 | P：零借用且帧 `Send`（[`C01 §5.1`](../candidate/01_concurrency_and_fiber.md)） |
| `Sync` | F：假 | F：假 | F：假 | F：假 | F：假 |
| `ArenaStorable` | F：假（`E0327`）；`arena dyn` 为 E | F：假；`arena fn` 为 E | F：假 | F：假 | F：假 |
| `DomainBound` | D：保守真，构造点能证明具体类型不含域绑定内容时为假（[`R06 §6.1`](./06_memory_model_and_axioms.md)） | D：同左 | F：真 | F：真 | D：保守真 |
| 域局部推导事实（`AllocGC`、`AllocHandle`、`AccessDomainLocal`） | P：擦除点把被擦除体的事实并入外围函数推导集（[`R04 §5.1`](./04_errors_and_effects.md)）；`Send` 证明另查 | P：同左 | F：真（本身域绑定） | F：真 | P：投递入口直接检查帧的推导集（[`C01 §2`](../candidate/01_concurrency_and_fiber.md)） |

**封闭不变式（`K4-I1`）**：对表中每一格，载体值在任一位置上对谓词 `P` 的答案都不会被擦除绕过——不存在一个具体内容 `c`，使 `P(c)` 为真、经擦除放入载体后、某个依赖 `¬P` 的检查点放行了该载体。

**擦除入口清单**（R 策略的完备性依据；清单之外的擦除方式须同批补行）：

| 入口 | 产生的载体 |
| :--- | :--- |
| 调用处隐式擦除（`v: T` / `heap T` → `heap dyn`；`gc T` → `gc dyn`） | `heap dyn`、`gc dyn` |
| `new heap` / `new gc` 的构造式，结果类型为 `dyn` | 同上 |
| `new heap fn[…]`、`new gc fn[…]` 闭包字面量 | `heap fn`、`gc fn` |
| `heap fn <: fn` 子类型适配（只借用、不擦除新内容） | 不产生新内容，无需检查 |
| `async fn` 调用（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*） | 冷 `Fiber` |

**载体登记义务**：新增任一不透明载体或白盒原始缓冲，须在定义处登记：类别（不透明载体 / 透明手写载体）、本表的一行、描述符能力（`drop`、`trace_fn`、`detach_fn` 及是否覆盖全部活槽）与擦除入口。

### 4.3 容器值语义与 `GcTrace`

**`Vec<T>` 是值**：$3P$（64 位 24B）头部（`data` / `len` / `cap`）放在持有者所在处（栈、结构体字段、另一容器槽位）；连续缓冲区由容器自身分配并固定在**原生堆**；元素类型 `T` 决定缓冲区的管理策略：

| 元素类型 | 缓冲区 | 元素管理 |
| :--- | :--- | :--- |
| `Vec<Vec3>`（`TrivialCopy` 元素） | 原生堆 | 纯连续字节块，扩容 `realloc`，销毁时一次性释放（元素级析构分支被 `@spin if` 静态裁剪） |
| `Vec<heap AudioChunk>`（`UniqueMove` 元素） | 原生堆 | 销毁容器时逐元素析构 |
| `Vec<gc User>`（`GcTrace` 元素） | 原生堆，登记为复合根（`composite_roots`，`R13 §3`） | GC 经复合根追踪元素；适用同构指针擦除（§3.1 第 1 条） |

**持有者决定头部位置，不决定缓冲区位置**：容器作为结构体字段被 `gc` 对象持有时（`gc Doc`，`Doc { items: Vec<gc User> }`），头部在托管对象内、缓冲区仍在原生堆，托管对象终结时由合成析构释放缓冲区。确需把容器本身装盒写 `val v: heap Vec<i64> = new heap Vec.new()`（少见）；`gc Vec<…>` 同理只是“托管对象里放了一个 `Vec` 头部”。在 Arena 中不存放 `Vec<T>`（`Vec<T>` 不满足 `ArenaStorable`，报 `E0327`），Arena 内的动态列表由 `arena []T` / `arena(mut) []T` 承载（`R11 §6`）。

容器白盒实现内部分流特征分支（示意伪代码，使用 `@spin if`）：

```text
// 容器白盒实现层的特征分流示意
pub fn push(mut self, own elem: T) -> void {
    ...
    @spin if T is GcTrace {
        // 缓冲区挂 composite_roots（供后备追踪）；元素计数走 SharedValue 协议
    }
    @spin if T is SharedValue {
        // own 移入只搬位模式，不 retain（own 是零计数易主，R08 §2.2）；
        // 仅在从借用源复制进槽位（如 push_copy / extend_from）时才 retain_fn + 浅拷贝
    }
}
```

---

## 5. 规范性正反例语料

### 5.1 正例：空块盖章、三态擦除与安全向下转型

```jenny
pub struct Buffer {
    pub len: i64,
}

pub error CodecError { BadFrame }

pub trait Codec {
    type Frame: Send
    fn encode(self, frame: Self.Frame) -> heap Buffer ! CodecError
    fn decode(self, raw: []u8) -> Self.Frame ! CodecError
}

pub struct JsonFrame {
    pub len: i64,
}

pub struct JsonCodec {
    pub version: i64,
}

impl JsonCodec {
    pub fn encode(self, frame: JsonFrame) -> heap Buffer ! CodecError {
        return new heap Buffer { len: frame.len }
    }
    pub fn decode(self, raw: []u8) -> JsonFrame ! CodecError {
        return JsonFrame { len: raw.len() }
    }
}

// 1. 事后盖章：方法由固有 impl 全覆盖，仅显式绑定关联类型
impl Codec for JsonCodec {
    type Frame = JsonFrame
}

pub struct Canvas {
    pub drawn: i64,
}

pub trait Drawable {
    fn draw(self, mut canvas: Canvas) -> i64
}

pub struct Button {
    pub width: i64,
    pub height: i64,
}

impl Drawable for Button {
    pub fn draw(self, mut canvas: Canvas) -> i64 {
        canvas.drawn += 1
        return self.width * self.height
    }
}

pub fn render_element(elem: dyn Drawable, mut canvas: Canvas) -> i64 {
    return elem.draw(mut canvas)
}

pub fn sink_button(own b: heap Button) -> i64 {
    return b.width
}

pub fn demo_poly(my_gc_btn: gc Button, own boxed: heap dyn Drawable, elem: dyn Drawable) -> i64 {
    // 2. 栈值隐式向上擦除
    var canvas = Canvas { drawn: 0 }
    val btn = Button { width: 3, height: 4 }
    var total: i64 = render_element(btn, mut canvas)

    // 3. gc T 隐式向上擦除为 gc dyn Trait
    val w: gc dyn Drawable = my_gc_btn
    total += w.draw(mut canvas)

    // 4. 向下转型借用绑定
    if elem is Button(b) {
        total += b.width
    }

    // 5. heap dyn 消费型向下转型（复用原堆壳）
    if boxed is Button(own b2) {
        total += sink_button(own b2)
    }

    return total
}
```

### 5.2 反例：向下转型借用绑定禁 `own`（`E0211`）

```jenny expect=E0211
pub trait Drawable {
    fn area(self) -> i64
}

pub struct Button {
    pub width: i64,
    pub tag: heap i64,
}

impl Drawable for Button {
    pub fn area(self) -> i64 { return self.width }
}

pub fn sink_val(own b: Button) -> i64 {
    return b.width
}

pub fn bad_move_downcast(elem: dyn Drawable) -> i64 {
    if elem is Button(b) {
        return sink_val(own b)
    }
    return 0
}
```

### 5.3 反例：未实现 Trait 擦除为 `dyn`（`E0512`）

```jenny expect=E0512
pub trait Drawable {
    fn area(self) -> i64
}

pub struct PlainBox {
    pub width: i64,
}

pub fn use_drawable(d: dyn Drawable) -> i64 {
    return d.area()
}

pub fn bad_erase(p: PlainBox) -> i64 {
    return use_drawable(p)
}
```

### 5.4 反例：里氏前置条件逆变违例（`E0507`）

```jenny expect=E0507
pub trait Validator {
    fn check(self, x: i64) -> bool
        requires x >= 0
}

pub struct StrictValidator {
    pub tag: i64,
}

impl Validator for StrictValidator {
    pub fn check(self, x: i64) -> bool
        requires x > 0
    {
        return x > 0
    }
}
```

### 5.5 反例：里氏推导集子集律违例（跨包 `E0506` 示意）

当 trait 定义包在其 `Tapestry.toml` 中声明 `allow_effects = ["FileSystem"]`，而下游实现体推导出的效果集包含未授予的 `Net` 且未经合法消解时，编译器在 `impl` 定义处静态报 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT`：

```text
// trait 定义包 allow_effects = ["FileSystem"]，实现体推导集含 Net
impl StorageEngine for NetBackedStore {
    pub fn put(mut self, key: str, value: []u8) -> void ! StoreError {
        net.replicate(key, value)   // 拒（E0506）：推导集 ∋ Net ⊄ 上限 {FileSystem}
    }
}
```
