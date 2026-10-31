# 语言运算符完整语义体系与 `@operator` 受控重载闭环提案（P-15）

> **状态**：**待复审（v2，2026-10-31，已按第一轮独立评审 P15-B1、P15-M1～M6、P15-m1～m2 定点修订）**
> **优先级**：**P1（语言核心表面与 `next/01` 算符闭环）**
> **建议实施阶段**：**阶段 1 末（`S1.4c` / `S1.5` 前置，随 `next/01` 升格回填规范并同步落地编译器检查与 `jrt` 执行）**
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.2/§1.5/附录 A.6、[`../next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.2/§2.2/§3.2（主改节）、[`../core/01_types.md`](../core/01_types.md) §1.3/§2/§8、[`../core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §2.1/§3.1、[`../core/03_views_and_origin.md`](../core/03_views_and_origin.md) §2/§3.3、[`../next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)、[`../next/09_attributes_registry.md`](../next/09_attributes_registry.md)、[`../next/10_builtins_registry.md`](../next/10_builtins_registry.md)（关联 `P-14`）

---

## 0. v2 定点修订摘要（响应第一轮独立评审 P15-B1、P15-M1～M6、P15-m1～m2）

1. **闭环复合赋值 `lv op= rhs` 的接收者约束與单临时量求值/析构协议（响应 `P15-B1`）**：
   * **排除 `own self` 参与复合赋值**：明确规定只有接收者为**默认只读 `self`**（且返回类型与左值类型均为 `T`）的二元 `@operator("op")`（`op` $\in \{+, -, *, /, \%\}$）才自动支持 `lv op= rhs`；若 `@operator("op")` 声明为 `own self`，对其使用 `lv op= rhs` 编译期报 `E0112_UNKNOWN_ATTRIBUTE`（必须显式写 `lv = (own lv) op rhs`），彻底消除缺 `own` 撞 `E0211` 或左值腾空期间异常失配的矛盾；
   * **严格定义单一左值位置与右值临时量协议（对齐 `core/02 §2.1/§3.1`）**：(1) 先求值左值 `lv` 的宿主与下标路径恰好一次，绑定可写位置引用 `p`（此时不修改 `*p`）；(2) 以只读借用读取 `*p` 作为接收者并求值 `rhs`（允许 `rhs` 安全读取 `*p`），调用 `val __new: T = (*p).<op_method>(rhs)`（若 `rhs` 或算符方法内部触发可恢复故障，`*p` 原值完好未动）；(3) 写回前检查 `p` 无活跃视图冻结（`E0202_VIEW_INVALIDATION`），若 `NeedsDrop(T)` 则对 `*p` 旧值析构**恰好一次**，再将 `__new` 移入 `*p`。
2. **`@operator("[]")` 返回视图纳入标准 `FlowContract` + `FlowImpl` 溯源检查（响应 `P15-M1`）**：
   * 删除“自动赋予 `Origin = {self}`”的不准确表述；明确当 `@operator("[]")` 返回视图 `Elem`（`IsView(Elem)`）时，完全遵循 [`core/03 §2 / §3.3`](../core/03_views_and_origin.md) 的函数签名流向契约 `FlowContract` 与函数体白盒 `FlowImpl` 校验：若接收者 `Self` 满足 `IsView(Self)`，返回视图携带 `Origin = In(self)`；若 `¬TrivialCopy(Self) ∧ ¬IsView(Self)`（如 `UniqueMove` / `SharedValue` 容器按址只读传入），返回视图携带 `Origin = Place(self)`；若 `TrivialCopy(Self) ∧ ¬IsView(Self)`（按值拷贝入被调方栈帧），则 `Place(self)` 属于被调方局部帧，试图返回借用 `self` 内部字段的切片会被 `FlowImpl` 以 **`E0203_VIEW_ESCAPE`** 静态拒绝（已在 §5 补入反例）。
3. **区分单态化编译期求值与泛型字典模式，并将 `type_id` 正式纳入 `next/01 §3.2` `JnTypeDict`（响应 `P15-M2`）**：
   * 明确区分两种模式：(a) 当 `T` 为具体类型（或经单态化展开后），`sizeof<T>()`、`alignof<T>()`、`typeid<T>()` 为编译期常量（可用于 `@spin expr` / `@spin fn` 常量求值；注：`[N]T` 数组长度 `N` 按 `next/00` 文法仅受 `int_lit`，`@spin if` 仅受封闭平台谓词集）；(b) 当 `T` 为泛型字典模式（`next/01 §3.2` / `jrt`）下未单态化的抽象类型参数时，三算符为读取隐藏形参 `__td.size`、`__td.align`、`__td.type_id` 的运行期值表达式（禁止在未实例化的泛型体内将其放入 `@spin expr`）；
   * 同步在 [`next/01 §3.2`](../next/01_traits_and_generics.md) 将运行期类型字典 `JnTypeDict` 由八元组扩展为**九元组**，在第 0 槽正式加入 `type_id: u64`（与 `VTable` 第 0 槽及 `jrt` 的 `TypeDict.id` 完全统一）。
4. **定义 `CanonicalTypeKey` 完整规范化语法与全构建图 `type_id` 碰撞扫描（响应 `P15-M3`）**：
   * 在 §3.5 给出覆盖内建标量/容器、名义类型、泛型实例、定长数组、元组、可空/结果类型、存储类构造器、`heap fn`/`gc fn`/`heap dyn`/`gc dyn` 以及关联类型投影归一（`T.Item` 先归一为具体绑定类型）的唯一 `CanonicalTypeKey` 拼写规则；
   * 规定编译器在模块图/全构建图链接阶段维护全局已实例化类型哈希表 `Map<u64, CanonicalFullType>`，对所有进入 `typeid<T>()`、`JnTypeDict` 与 `VTable` 的类型执行 64 位复合指纹碰撞扫描，并保证 `typeid<T>()`、`VTable.type_id`、`JnTypeDict.type_id` 与 `dyn_val.dyn_type_id()` 共用同一生成函数。
5. **闭合包级算符/契约唯一性与等价/全序契约法则（响应 `P15-M4`）**：
   * 将唯一性约束提升为**包级全局唯一**：同一目标类型 `T` 在全包所有 `impl` 块中对同一 `(算符, 元数)` 至多只能声明一次；且在 `impl T` 上标注 `@operator("==")` 与显式编写 `impl Eq for T` 互斥，同时存在或跨块重复均报 **`E0317_DUPLICATE_NAME`**；
   * 修正 §3.3 表述：`a != b` 脱糖为 `!(a == b)` 保证**互补性（Complementarity）**；而 `Eq` 的自反/对称/传递性、`Ord` 的严格全序及 `a.cmp(b) is Ordering.Equal ⇔ a == b` 与 `P-03 §2.3` 共同构成契约与属性 Fuzz 义务。
6. **在 `next/08` 新登记专用诊断码 `E0340_INVALID_TYPE_QUERY_TARGET`，补齐触点表与 10 项量化验收矩阵，修正路径与计数（响应 `P15-M5`、`P15-M6`、`P15-m1`、`P15-m2`）**：
   * 不再混用 `E0315` / `E0203`，在 `next/08` 正式登记 **`E0340_INVALID_TYPE_QUERY_TARGET`** 专门报告 `sizeof<void>()`、`sizeof<dyn Trait>()`、`typeid<str>()`、`typeid<[]i64>()` 等非法类型查询目标；
   * 在 §4 补齐 `next/00` 附录 A + `grammar-sync`、`core/02`、`core/03`、`next/01 §3.2`、`next/08` + `diag-sync` 与 `jrt.ts` 触点，并在 §5 新增 10 项量化验收矩阵；修正卷首 `../core/03_views_and_origin.md` 链接与 §1“六项缺口”计数。

---

## 1. 背景与痛点剖析

检视现行规范体系，运算符（Operators）的语法优先级虽然已在 [`next/00_syntax_and_control_flow.md` §1.5](../next/00_syntax_and_control_flow.md) 中给出了 14 级真值表，但**运算符的完整语义分类**与 **[`next/01_traits_and_generics.md` §1.2](../next/01_traits_and_generics.md) 的 `@operator` 重载机制**仍存在**六项**未闭合的缺口：

1. **缺乏全语言运算符语义与可重载性总表**：
   * 现行规范将算术故障写在 `core/01 §1.3`、下标写在 `core/01 §2`、短路逻辑与管道写在 `surface/01`、`@operator` 写在 `next/01 §1.2`，没有一处明确回答“14 级运算符中哪些是语言内建不可重载、哪些由契约合成、哪些支持 `@operator` 重载”（例如 `String + String` 为内建字符串拼接，而切片 `[]T` 不支持 `+` 运算符拼接）。
2. **`next/01 §1.2` 出现幽灵算符 `<=>`，与 `next/00 §1.5` 文法真值源冲突**：
   * [`next/01 §1.2` 第 57 行](../next/01_traits_and_generics.md) 写有 *"绑定预定义安全运算符（`+`, `-`, `*`, `/`, `%`, `==`, `<=>`, `[]`, `[]=`）"*；
   * 但 [`next/00 §1.5` 运算符表](../next/00_syntax_and_control_flow.md) 与词法器中**从未定义三路比较运算符 `<=>`**（全序比较在文法中是 `<`、`<=`、`>`、`>=`，底层契约为 `Ord.cmp(self, other: Self) -> Ordering`）。
3. **`@operator` 的元数（Arity）、参数三态与返回类型良构规则未定义**：
   * `@operator("-")` 如何区分一元取负（`-v`）与二元减法（`a - b`）？
   * 按位运算符（`&`、`|`、`^`、`<<`、`>>`、`~`）是否允许为自定义位集/掩码/SIMD 类型重载？
   * 自定义类型重载 `@operator("[]")` 时，如何防止返回 `UniqueMove` 内部元素导致违反 `core/02 §3.3` 所有权公理，以及如何接入 `core/03` 视图溯源？
   * `@operator` 方法是否允许带 `! E` 错误通道或隐式 `mut self`？
4. **`@operator("==")` 与内建 `Eq` / `Ord` 契约的关系未定**：
   * 泛型约束写 `<T: Eq>` 或 `<T: Ord>`（见 `P-03` 与 `P-14`），若用户写了 `@operator("==")` 或同时写了 `impl Eq for T`，如何保证包级唯一性与契约一致性？
5. **复合赋值语句（`+=`、`-=`、`*=`、`/=`、`%=`）与 `@operator` 的脱糖关系未定义**：
   * 当类型为 `+` 定义了 `@operator("+")` 后，语句 `a += b` 在什么接收者模态下可用？左值路径求值、右值求值、旧值析构与活跃视图冻结检查的精确时序如何定义？
6. **编译期/实例化类型查询算符（`sizeof`、`alignof`、`typeid`）缺失且 `P-03` 的 `mem.size_of<T>()` 与现行文法冲突**：
   * [`next/00 §2.2`（G5）](../next/00_syntax_and_control_flow.md) 明确禁止普通函数调用表达式携带泛型实参 `<T>`，而 `size_of` / `align_of` / `type_id` 的返回类型（`usize` / `u64`）中不含 `T`，必须在语言层提供专用的 `<TypeExpr>` 查询算符。

---

## 2. A/B/C 三角取舍评估（[`AGENTS.md`](../../../../AGENTS.md) §3.3 第 1 条）

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（AI 与开发者心智负担）** | **极简正交**：不引入 Rust 式的 20+ 个单方法算符 Trait（`Add`/`Sub`/`Mul`/`AddAssign`/`Index`/`IndexMut`...）；算术/位运算/下标统一用直观的 `@operator("...")` 标注在固有方法上，复合赋值 `+=` 自动由二元算符脱糖，相等与排序统一归口于 `Eq` / `Ord`。 |
| **B（静态形式化安全与单一真值源）** | **严格守恒 L0 公理**：清理幽灵算符 `<=>`；严格禁止二元算术/比较算符携带 `mut self` 隐式副作用；强制自定义 `@operator("[]")` 遵守值拷贝/视图溯源规则（禁止移出 `UniqueMove`）；所有非法 `@operator` 形态在编译期由 `E0112_UNKNOWN_ATTRIBUTE` / `E0317_DUPLICATE_NAME` 静态拦截。 |
| **C（运行期零成本与编译性能）** | **零运行期开销**：`@operator` 在编译期静态解析为对应固有方法的直接调用（与手写 `a.add(b)` 生成完全一致的 IR 与机器码，无虚表分派）。 |

---

## 3. 核心规范设计

### 3.1 全语言 14 级运算符语义与重载分类全景表

以 [`next/00 §1.5`](../next/00_syntax_and_control_flow.md) 的 14 级优先级表为基准，全语言运算符按语义与扩展机制严格划分为 **四类**：

| 分类 | 包含的运算符 | 内建原语语义（`core/01`） | 自定义类型扩展机制 |
| :--- | :--- | :--- | :--- |
| **第一类：语言结构、类型查询与控制流算符**<br>*(严禁任何形式重载)* | • 访问与调用：`.`、`()`、`?.`<br>• 传播与捕获：`?`、`catch`<br>• 标量转换：`.as<T>()`、`.try_as<T>()`<br>• 类型查询：`sizeof<T>()`、`alignof<T>()`、`typeid<T>()`<br>• 异步与所有权：`.await`、`own`、`new`<br>• 区间与模式：`..`、`..=`、`is`<br>• 短路逻辑：`!`、`&&`、`\|\|`<br>• 空值合并与管道：`??`、`\|>`<br>• 直接赋值：`=` | • `&&`/`\|\|` 短路求值并支持 `is` 绑定传递；`!` 仅限 `bool -> bool`<br>• `sizeof<T>()` / `alignof<T>()` 返回 `usize`，`typeid<T>()` 返回 `u64` 64 位类型指纹（求值规则见 §3.5）<br>• `..`/`..=` 固定构造内建 `Range<T>` / `RangeInclusive<T>`（要求 `T: Ord`）<br>• `=` 固定执行 `core/02` 绑定初始化/覆写状态机 | **不可重载**（保证控制流、短路求值、借用窄化与所有权转移 100% 静态可预测） |
| **第二类：相等与全序比较算符**<br>*(绑定内建 `Eq` / `Ord` 契约)* | • 相等性：`==`、`!=`<br>• 全序比较：`<`、`<=`、`>`、`>=` | • 标量、字符串、切片内建比较（`f32`/`f64` 遵循 IEEE 754，`NaN != NaN`） | **由 `Eq` / `Ord` 契约统一驱动**：<br>• 纯值 `struct`/`enum`（不含浮点与自定义 `drop`）默认自动合成 `Eq`<br>• 自定义覆写通过 `impl Eq for T`（或互斥等价糖 `@operator("==")`）与 `impl Ord for T` 实现；**废除幽灵记号 `<=>`** |
| **第三类：算术、位运算与移位算符**<br>*(支持 `@operator` 白名单重载)* | • 一元前缀：`-`（取负）、`~`（按位取反）<br>• 乘除模：`*`、`/`、`%`<br>• 加减：`+`、`-`<br>• 位移：`<<`、`>>`<br>• 按位与/异或/或：`&`、`^`、`\|` | • 整数 `+` `-` `*` 一元 `-` 溢出及非法移位触发 `INTEGER_OVERFLOW`；`/` `%` 除零触发 `DIVIDE_BY_ZERO`<br>• `String + String` 为内建字符串拼接（切片 `[]T` 不支持 `+` 拼接） | **在固有 `impl T` 方法上标注 `@operator("...")`**（编译期静态分派为直接方法调用） |
| **第四类：容器下标与复合赋值**<br>*(受控 `@operator` 与确定性脱糖)* | • 下标读取：`c[i]`<br>• 下标写入：`c[i] = v`<br>• 复合赋值：`+=`、`-=`、`*=`、`/=`、`%=` | • 内建序列 `[N]T` / `[]T` / `Vec<T>` 下标越界触发 `INDEX_OUT_OF_BOUNDS`，元素遵循所有权三分流 | • `c[i]` 绑定 `@operator("[]")`<br>• `c[i] = v` 绑定 `@operator("[]=")`<br>• `a op= b` **禁止单独重载**，仅对只读 `self` 的二元 `@operator("op")` 按 §3.4 单位置协议确定性脱糖 |

---

### 3.2 `@operator("...")` 允许的白名单、签名形态与所有权/视图公理

在 [`next/01_traits_and_generics.md` §1.2](../next/01_traits_and_generics.md) 与 [`next/09_attributes_registry.md`](../next/09_attributes_registry.md) 中，明确 `@operator` 仅允许附着在 `impl` 块内的具名方法（`FnDecl`）上，其参数必须是以下 **14 个合法算符字符串字面量**之一：

| `@operator` 字面量 | 绑定语法 | 形参个数与接收者三态要求 | 返回类型、错误通道与视图溯源约束 |
| :--- | :--- | :--- | :--- |
| **`@operator("+")`**<br>**`@operator("-")`** *(双参)*<br>**`@operator("*")`**<br>**`@operator("/")`**<br>**`@operator("%")`** | `a + b`<br>`a - b`<br>`a * b`<br>`a / b`<br>`a % b` | • **恰好 2 个形参**：`(self, rhs: Rhs)` 或 `(own self, rhs: Rhs)`（`rhs` 亦可为 `own Rhs`）<br>• **严禁 `mut self`**：二元中缀运算不得隐式原地篡改左操作数<br>• *注：仅当接收者为只读 `self` 且 `Out == Self` 时才可参与 `op=` 复合赋值（见 §3.4）* | • 返回类型 `Out` 必须非 `void`<br>• **禁止携带 `! E` 错误通道**（可能失败的运算应定义为具名方法如 `checked_add` / `try_add`，保持算符表达式无隐式错误分支） |
| **`@operator("-")`** *(单参)*<br>**`@operator("~")`** | `-a`<br>`~a` | • **恰好 1 个形参**：`(self)` 或 `(own self)`<br>• **严禁 `mut self`** | • 返回类型 `Out` 必须非 `void`，无 `! E` 错误通道<br>• 编译器按形参个数（1 参 vs 2 参）自动区分一元 `-a` 与二元 `a - b` |
| **`@operator("&")`**<br>**`@operator("\|")`**<br>**`@operator("^")`**<br>**`@operator("<<")`**<br>**`@operator(">>")`** | `a & b`<br>`a \| b`<br>`a ^ b`<br>`a << b`<br>`a >> b` | • **恰好 2 个形参**：`(self, rhs: Rhs)` 或 `(own self, rhs: Rhs)`<br>• **严禁 `mut self`** | • 返回类型 `Out` 必须非 `void`，无 `! E` 错误通道 |
| **`@operator("==")`** | `a == b`<br>`a != b` | • **恰好 2 个形参**：`(self, other: Self)`（只读借用） | • 返回类型固定为 **`bool`**，无 `! E`<br>• `a != b` 恒由编译器自动脱糖为 `!(a == b)`（**禁止单独重载 `"!="`**） |
| **`@operator("[]")`** | `c[idx]`<br>*(值读取位置)* | • **恰好 2 个形参**：`(self, idx: Idx)`（只读借用） | • 返回类型 `Elem` 必须满足 **`(TrivialCopy(Elem) ∨ SharedValue(Elem))` 或 `IsView(Elem)`**（无 `! E`）：<br>  - **严禁返回 `UniqueMove` 类型**（防止从容器活位置非法复制或移出独占值，守恒 `core/02 §3.3`）；<br>  - **返回视图溯源（响应 `P15-M1`）**：若 `IsView(Elem)`，完全按 [`core/03 §2 / §3.3`](../core/03_views_and_origin.md) 从方法签名计算 `FlowContract` 并以白盒 `FlowImpl` 校验函数体返回路径——当 `IsView(Self)` 时传播 `In(self)`；当 `¬TrivialCopy(Self) ∧ ¬IsView(Self)` 时传播 `Place(self)`（冻结调用点宿主位置 `c`）；当 `TrivialCopy(Self) ∧ ¬IsView(Self)` 时 `self` 为被调方局部副本，`Place(self)` 不得逃逸，试图返回借用 `self` 字段的内部切片由 `FlowImpl` 报 **`E0203_VIEW_ESCAPE`** |
| **`@operator("[]=")`** | `c[idx] = val`<br>*(独立赋值语句)* | • **恰好 3 个形参**：`(mut self, idx: Idx, val: Val)`（`val` 可带 `own`）<br>• **首参必须为 `mut self`** | • 返回类型固定为 **`void`**，无 `! E`<br>• 仅当赋值语句左值最外层为下标访问 `c[idx] = rhs` 时触发，脱糖为 `c.<set_method>(idx, rhs)`，并按 `mut self` 检查活跃视图冲突（`E0202`） |

> **包级全局唯一性约束（响应 `P15-M4`）**：
> 编译器在包级（跨所有模块与所有 `impl` 块）按 **`(TargetType, OpLiteral, Arity)`** 与 **`(Trait, TargetType)`** 统一登记：同一目标类型 `T` 对同一 `(算符字面量, 参数个数)` 在全包范围内至多只能声明一个 `@operator` 方法（不支持按不同 `Rhs` 类型做 C++ 式多态重载）；且在 `impl T` 上声明 `@operator("==")` 与显式声明 `impl Eq for T` 在同一包内互斥，任何重复或同时声明均报 **`E0317_DUPLICATE_NAME`**。

---

### 3.3 相等/比较算符（`==`、`!=`、`<`、`<=`、`>`、`>=`）与内建 `Eq` / `Ord` 的统一桥接

为彻底消除“手写 `@operator("==")` 与实现 `impl Eq for T` 两套机制割裂”的问题，并与 [`P-03 §2`](./stdlib_collections_cmp_and_mem_proposal.md) 保持全局一致，规定如下法则：

1. **相等算符（`==` 与 `!=`）**：
   * 内建契约为 `pub trait Eq { pub fn eq(self, other: Self) -> bool }`（定义于 `next/10` / `library/builtin/marker.jni`）；
   * 在 `impl T` 中编写 `@operator("==") pub fn eq(self, other: T) -> bool` **在语义上完全等价于为 `T` 显式实现内建契约 `Eq`**（编译器自动登记 `T: Eq` 满足性，使 `T` 可直接传入 `<K: Eq>` 泛型函数，同时按 `P-03 §2.2` 停止自动合成 `Hash`）；反之，若用户显式编写了 `impl Eq for T`，`a == b` 与 `a != b` 也自动绑定到 `Eq.eq`（二者不可同时书写，否则报 `E0317_DUPLICATE_NAME`）；
   * `a != b` 永远由编译器脱糖为 `!(a == b)`，从语法层强制保证 `==` 与 `!=` 的**互补性（Complementarity）**。
2. **全序比较算符（`<`、`<=`、`>`、`>=`）**：
   * **废除 `next/01 §1.2` 中的幽灵算符 `<=>`**；
   * 自定义类型的 `<`、`<=`、`>`、`>=` 统一通过实现内建契约 **`impl Ord for T`**（`pub fn cmp(self, other: Self) -> Ordering`，其中 `Ordering` 为内建枚举 `{ Less, Equal, Greater }`，且要求 `T: Eq`）获得：
     * `a < b` $\equiv$ `a.cmp(b) is Ordering.Less`
     * `a <= b` $\equiv$ `!(a.cmp(b) is Ordering.Greater)`
     * `a > b` $\equiv$ `a.cmp(b) is Ordering.Greater`
     * `a >= b` $\equiv$ `!(a.cmp(b) is Ordering.Less)`
3. **等价关系与全序一致性契约义务（响应 `P15-M4`）**：
   * 自定义实现 `Eq` 与 `Ord` 必须满足以下数学公理（作为方法契约与 `fuzz.ts` 属性测试的检验目标）：
     1. **`Eq` 等价关系**：自反性（`x == x`）、对称性（`x == y ⇔ y == x`）、传递性（`x == y ∧ y == z ⇒ x == z`）；
     2. **`Ord` 全序与反对称**：反对称性（`x.cmp(y) is Ordering.Less ⇔ y.cmp(x) is Ordering.Greater`）、传递性；
     3. **`Ord` 与 `Eq` 一致性**：`x.cmp(y) is Ordering.Equal ⇔ (x == y)`。

---

### 3.4 复合赋值语句（`+=`、`-=`、`*=`、`/=`、`%=`）的单位置求值与覆写协议（响应 `P15-B1`）

Jenny **不设**独立的 `@operator("+=")` 重载，所有复合赋值语句 `lv op= rhs`（其中 `op` $\in \{+, -, *, /, \%\}$）遵循统一确定性规则：

1. **原语标量类型**：直接映射为内建算术与覆写赋值（整数溢出检查与 `+` `-` `*` `/` `%` 完全一致，`core/01 §1.3`）。
2. **自定义类型 `T` 的准入条件（排除 `own self`）**：
   * 仅当类型 `T` 定义了二元 `@operator("op")`，且该方法满足 **(a) 接收者为默认只读借用 `self`（严禁 `own self`）**、**(b) 返回类型为 `T`（与左值类型一致）** 时，才允许对 `lv: T` 使用 `lv op= rhs`；
   * 若 `T` 的 `@operator("op")` 接收者声明为 `own self`，对其使用 `lv op= rhs` 静态报 **`E0112_UNKNOWN_ATTRIBUTE`**（提示用户显式写 `lv = (own lv) op rhs`）。
3. **单一位置引用与覆写求值次序协议（严格守恒 [`core/02 §2.1/§3.1`](../core/02_ownership_and_borrowing.md)）**：
   语句 `lv op= rhs` 按以下三步顺序执行（左值路径与右值各求值恰好一次）：
   * **第 1 步（左值位置定位一次）**：校验左值 `lv` 的根绑定为可变（`var` 或 `mut` 形参，否则报 `E0106_READONLY_PARAM_MUTATION`），求值 `lv` 的宿主与下标子表达式**恰好一次**，获得指向目标存储单元的可写位置引用 `p`（此时不读取或修改 `*p`）；
   * **第 2 步（只读接收者调用与右值求值）**：以 `*p` 作为只读 `self`，求值 `rhs`（`rhs` 内部允许合法只读访问 `*p`）并调用算符方法得到新值临时量：`val __new: T = (*p).<op_method>(rhs)`；若 `rhs` 求值或 `<op_method>` 内部触发可恢复故障提前退出，`*p` 原值未发生任何移出或修改，保持完整的异常回滚安全性；
   * **第 3 步（冻结检查、旧值单次析构与覆写写入）**：在将 `__new` 写入 `p` 的覆写点，检查 `p` 的根位置未被任何跨过该点的活跃视图或借用绑定冻结（否则报 `E0202_VIEW_INVALIDATION` / `E0202_MUTATE_WHILE_BORROWED`）；若 `NeedsDrop(T)` 为真，则对 `*p` 中的旧值执行**恰好一次** `drop` 析构，随后将 `__new` 移入 `*p`。

---

### 3.5 类型查询三算符（`sizeof<T>()` / `alignof<T>()` / `typeid<T>()`）、`JnTypeDict` 对齐与 `CanonicalTypeKey` 规范（响应 `P15-M2`、`P15-M3`、`P15-M5`）

1. **文法与上下文关键字设计（[`next/00` §1.2、附录 A.6](../next/00_syntax_and_control_flow.md)）**：
   * `sizeof`、`alignof`、`typeid`（以及阶段 2 [`P-16`](./compile_time_reflection_and_meta_attributes_proposal.md) 扩展的 `typename`、`typeinfo`）登记为**上下文关键字**：仅当处于值表达式 `PrimaryExpr` 位置且紧跟 `<TypeExpr>()` 时作为内建类型查询算符解析（其余位置可作普通标识符，不占用全局保留字）：
     ```ebnf
     TypeQueryExpr ::= ( "sizeof" | "alignof" | "typeid" | "typename" | "typeinfo" )
                     , "<" , TypeExpr , ">" , "(" , ")" ;
     ```
2. **三算符良构约束与单态化 vs 泛型字典求值时机（响应 `P15-M2`、`P15-M5`）**：

   | 算符语法 | 返回类型 | 类型实参 `T` 良构约束（违者报 **`E0340_INVALID_TYPE_QUERY_TARGET`**） | 具体类型 / 单态化模式求值 | 泛型字典模式（`next/01 §3.2` / `jrt`）求值 |
   | :--- | :---: | :--- | :--- | :--- |
   | **`sizeof<T>()`** | `usize` | `T` 必须为有固定物理尺寸的完整类型（禁止 `void`、`never`、裸动态特征视图 `dyn Trait`） | 编译期折叠为目标平台字节数常量（可用于 `@spin expr` / `@spin fn`；注：`[N]T` 长度 `N` 仅受整数文字 `int_lit`） | 当 `T` 为未单态化的泛型形参时，降级为运行期读取隐藏字典形参 `__td.size: usize`（禁止在未实例化的泛型体内放入 `@spin expr`） |
   | **`alignof<T>()`** | `usize` | 同上 | 编译期折叠为目标平台字节对齐度常量（2 的幂，可用于 `@spin expr` / `@spin fn`） | 当 `T` 为未单态化的泛型形参时，降级为运行期读取 `__td.align: usize` |
   | **`typeid<T>()`** | `u64` | `T` 必须满足 **`¬IsView(T)`** 且非 `void`/`never`（禁止对借用视图 `str`、`[]U`、`dyn Trait` 求静态类型指纹） | 编译期折叠为 64 位复合 FNV-1a 类型指纹常量（可用于 `@spin expr` / `@spin fn`） | 当 `T` 为未单态化的泛型形参时（须满足 `¬IsView`），降级为运行期读取 `__td.type_id: u64` |

3. **同步扩展 [`next/01 §3.2`](../next/01_traits_and_generics.md) 运行期类型字典 `JnTypeDict`（响应 `P15-M2`）**：
   * 将 [`next/01 §3.2`](../next/01_traits_and_generics.md) 中的 `JnTypeDict` 由八元组正式扩展为**九元组**，在第 0 槽加入 `type_id: u64`：
     $$\text{JnTypeDict}(T) = \langle \texttt{type\_id}: \texttt{u64},\; \texttt{size}: \texttt{usize},\; \texttt{align}: \texttt{usize},\; \texttt{copy\_fn},\; \texttt{drop\_fn},\; \texttt{trace\_fn},\; \texttt{detach\_fn},\; \texttt{flags}: \texttt{u32},\; \texttt{vtables} \rangle$$
   * 这使规范中的 `JnTypeDict`、`VTable` 第 0 槽（`next/01 §2.2`）以及参考执行 `jrt` 中的 `TypeDict.id` 100% 统一。
4. **`typeid<T>()` 的唯一规范化键 `CanonicalTypeKey` 与全构建图碰撞扫描（响应 `P15-M3`）**：
   * 任意满足 `¬IsView(T)` 的类型 `T` 先将所有关联类型投影（`U.Item`）完全归一为具体目标类型，再按下表确定 `(PkgModKey, CanonicalTypeKey)`（全程无任何空格）：
     * **内建非泛型类型**（`i8`..`usize`, `f32`, `f64`, `bool`, `char`, `literal`, `String`, `AnyError`, `Ordering`, `BoundsError`, `CastError`, `StrError`）：`PkgModKey = "builtin"`，`CanonicalTypeKey = "<TypeName>"`；
     * **内建泛型容器与结构构造器**：`PkgModKey = "builtin"`，`CanonicalTypeKey` 递归拼接子类型全称 `full(U) = PkgModKey(U) + ":" + CanonicalTypeKey(U)`（当 `PkgModKey(U) == "builtin"` 时简写为 `CanonicalTypeKey(U)`）：
       - `Vec<U>` / `SlotBuf<U>` / `SlotPut<U>` / `Range<U>` / `RangeInclusive<U>` $\rightarrow$ `"Vec<" + full(U) + ">"`（依此类推）；
       - 可空 `U?` $\rightarrow$ `"opt<" + full(U) + ">"`；
       - 错误结果 `U ! E1 | E2` $\rightarrow$ `"res<" + full(U) + "!" + sort(full(Ei)).join("|") + ">"`；
       - 定长数组 `[N]U` $\rightarrow$ `"[" + N + "]" + full(U)`；
       - 元组 `(U1, U2, ...)` $\rightarrow$ `"(" + full(U1) + "," + full(U2) + ... + ")"`；
       - 存储类包装 $\rightarrow$ `"heap<" + full(U) + ">"`, `"gc<" + full(U) + ">"`, `"gc_weak<" + full(U) + ">"`, `"handle<" + full(U) + ">"`, `"arena<" + full(U) + ">"`, `"arena_mut<" + full(U) + ">"`；
       - 装箱闭包与拥有型擦除接口 $\rightarrow$ `"heap_fn<(" + full(Args) + ")->" + full(Ret) + ">"`, `"gc_fn<...>"`, `"heap_dyn<" + full(Trait) + ">"`, `"gc_dyn<" + full(Trait) + ">"`；
     * **用户包名义类型（`struct` / `enum` / `error`）**：`PkgModKey = "<pkg_id>::<mod_path>"`（无清单单文件模式取 `"<main>"`），非泛型 `CanonicalTypeKey = "<DeclName>"`，泛型实例 `CanonicalTypeKey = "<DeclName><" + full(U1) + "," + ... + ">"`。
   * **统一生成公式与全构建图碰撞检测**：
     $$\text{typeid}(T) = \big(\text{fnv1a}_{32}(\text{PkgModKey}) \ll 32\big) \;\mid\mid\; \text{fnv1a}_{32}(\text{CanonicalTypeKey})$$
     `typeid<T>()`、`VTable` 头第 0 槽、`JnTypeDict.type_id` 与 `dyn_val.dyn_type_id()` 必须调用同一个 `computeTypeId64(T)` 函数；编译器在包/模块图检查阶段维护全局登记表 `Map<u64, string>`，若发现两个不同规范化类型产生相同的 64 位 `type_id`，立即报编译期冲突诊断，杜绝向下转型（`is Concrete`）发生类型混淆。
5. **动态特征对象运行期获取 `type_id`（`dyn_val.dyn_type_id() -> u64`）**：
   * 除使用 `if x is Concrete(b)` 做安全向下转型外，编译器为所有 `dyn Trait` / `heap dyn Trait` / `gc dyn Trait` 内建提供只读方法 **`x.dyn_type_id() -> u64`**（直接读取 `vtable->type_id`），支持与 `typeid<Concrete>()` 作 $O(1)$ 整数相等比对。
6. **明确不引入 `typeof(expr)`**：
   * 为严格守护 [`next/00 §2.1`](../next/00_syntax_and_control_flow.md)“声明处结果类型本行可见（`E0311`）”的上下文局部性公理，语言明令不设从任意值表达式反向推导类型的 `typeof(expr)` 算符。

---

### 3.6 编译期诊断规则（对齐 `next/08` 诊断码注册表）

| 违例场景 | 触发诊断码（[`next/08`](../next/08_diagnostics_registry.md)） | 状态 | 判定说明 |
| :--- | :--- | :---: | :--- |
| `@operator` 附着在非方法声明（如 `struct`、顶层自由函数）、无参数或参数不是上表 14 个合法算符字符串（如 `@operator("&&")`、`@operator("<=>")`、`@operator("!=")`） | **`E0112_UNKNOWN_ATTRIBUTE`** | `现行` | 属性附着位置或参数形态不符（`next/08` `E0112` 既有定义） |
| `@operator` 方法的形参个数、接收者模态（如二元算符写了 `mut self`、`"[]="` 未写 `mut self`、对 `own self` 的算符使用 `op=` 复合赋值）、返回类型（如 `"=="` 未返回 `bool`、`"[]"` 返回了 `UniqueMove`、携带了 `! E` 错误通道）违反 §3.2 / §3.4 | **`E0112_UNKNOWN_ATTRIBUTE`** | `现行` | 属性目标方法签名形态或复合赋值接收者约束不符 |
| `@operator("[]")` 返回视图 `IsView(Elem)` 但违反 `FlowContract` / `FlowImpl`（如 `TrivialCopy` 接收者返回借用自身局部副本内部字段的切片） | **`E0203_VIEW_ESCAPE`** | `现行` | 视图逃逸出被调方局部副本作用域（`core/03 §2/§3.3`） |
| 同一目标类型在全包范围内（跨 `impl` 块）对同一 `(算符, 元数)` 重复标记多个 `@operator` 方法，或同时声明 `@operator("==")` 与 `impl Eq for T` | **`E0317_DUPLICATE_NAME`** | `现行` | 包级算符或 `Eq` 契约绑定冲突 |
| 对未定义对应 `@operator`（或未实现 `Eq`/`Ord`）的类型使用算术/位运算/比较/下标/复合赋值运算符 | **`E0339_UNKNOWN_MEMBER_OR_METHOD`** | `现行` | 该类型未声明对应的运算符方法 |
| `sizeof<T>()` / `alignof<T>()` 的类型实参为无固定尺寸类型（`void`、`never`、裸 `dyn Trait`），或 `typeid<T>()` 的类型实参为 `void`、`never` 或借用视图 `IsView(T)`（`str`、`[]U`、`dyn Trait`） | **`E0340_INVALID_TYPE_QUERY_TARGET`** *(新登记)* | `vnext` *(随 `S1.5` 升现行)* | 类型查询算符的目标类型实参不满足良构约束（定义处：`next/01 §2.2`） |

---

## 4. 受影响的规范卷与编译器触点全量清单（响应 `P15-M6`）

| 触点类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **文法真值源** | [`docs/design/specs/next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.2 / §1.5 / 附录 A.6<br>[`docs/design/specs/surface/01_syntax_control_flow.md`](../surface/01_syntax_control_flow.md) §1.3 | 1. §1.2 上下文关键字表新增 `sizeof`、`alignof`、`typeid`；<br>2. §1.5 优先级表补充四类运算符交叉引用；<br>3. 附录 A.6 `PrimaryExpr` 新增 `TypeQueryExpr` 产生式，运行 `node src/jenny.ts grammar-sync` 更新语法生成物。 |
| **L0 核心规范** | [`docs/design/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §2.1 / §3.1<br>[`docs/design/specs/core/03_views_and_origin.md`](../core/03_views_and_origin.md) §3.3 | 1. `core/02`：补充 §3.4 自定义类型复合赋值 `lv op= rhs` 的单位置定位、只读调用与旧值单次析构覆写协议；<br>2. `core/03`：明确 `@operator("[]")` 返回视图遵循与普通方法相同的 `FlowContract` + `FlowImpl` 溯源判定。 |
| **Trait 与泛型规范（主改卷）** | [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.2 / §2.2 / §3.2 | 1. §1.2：删除幽灵算符 `<=>`，写入 §3.1–§3.4 的四类运算符划分、14 个 `@operator` 白名单、包级唯一性、`Eq`/`Ord` 桥接及 `+=` 脱糖规则；<br>2. §2.2：写入 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` / `dyn_type_id()` 规则与 `CanonicalTypeKey` 规范化语法；<br>3. §3.2：将 `JnTypeDict` 扩展为含第 0 槽 `type_id: u64` 的九元组。 |
| **诊断、属性与内建真值源** | [`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)<br>[`docs/design/specs/next/09_attributes_registry.md`](../next/09_attributes_registry.md)<br>[`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md) | 1. `next/08`：新登记 `E0340_INVALID_TYPE_QUERY_TARGET`，运行 `diag-sync`；<br>2. `next/09`：明确 `@operator` 的 14 个合法算符字符串白名单，运行 `attr-check`；<br>3. `next/10`（随 `P-14`）：登记 `Eq`、`Ord`、`Hash`、`Ordering`、`dyn_type_id`、`sizeof`、`alignof`、`typeid`。 |
| **编译器与 `jrt` 触点** | `compiler/src/parser/parser.ts`<br>`compiler/src/verify/decl_check.ts`<br>`compiler/src/verify/flow_check.ts`<br>`compiler/src/backend/js/gen.ts`<br>`compiler/runtime/jrt.ts` | 1. `parser.ts`：解析 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 为 `TypeQueryExpr`；<br>2. `decl_check.ts` & `flow_check.ts`：校验 14 个 `@operator` 签名、包级唯一性（`E0317`）、`op=` 只读 `self` 约束（`E0112`）、`FlowImpl` 视图逃逸（`E0203`）与类型查询良构性（`E0340`）；<br>3. `gen.ts` & `jrt.ts`：将自定义算符、`Eq`/`Ord` 及 `lv op= rhs` 单位置协议降级为可执行调用；实现 `computeTypeId64` 并打通 `typeid<T>()`、`JnTypeDict.id` 与 `dyn_type_id()`。 |

---

## 5. 量化验收矩阵（Gate Criteria，响应 `P15-M6`）

1. **真值源同步门禁**：`grammar-check`、`diag-check`、`attr-check`、`builtin-check` 四大真值源校验全部通过。
2. **`@operator` 白名单与签名约束正反例**：
   * 正例：自定义类型重载一元 `-`/`~`、二元 `+`/`-`/`*`/`/`/`%`/`&`/`|`/`^`/`<<`/`>>`、`==`、`[]`、`[]=` 编译并运行通过；
   * 反例：标注非白名单算符（`@operator("&&")`、`@operator("<=>")`、`@operator("!=")`）、二元算符写 `mut self`、`"[]="` 漏写 `mut self`、携带 `! E` 错误通道或 `"[]"` 返回 `UniqueMove` 类型，全部静态报 **`E0112_UNKNOWN_ATTRIBUTE`**。
3. **`@operator("[]")` 视图溯源与逃逸拦截测试（响应 `P15-M1`）**：
   * 正例：`UniqueMove` 容器重载 `@operator("[]")` 返回内部切片 `[]i64`，调用点 `val s = c[0]` 自动冻结 `c`（存活期间修改 `c` 报 `E0202`）；
   * 反例：`TrivialCopy` 结构体（含定长数组 `[4]i64`）在 `@operator("[]") fn idx(self, i: i64) -> []i64` 中返回借用 `self` 的内部切片，被 `FlowImpl` 静态拦截并报 **`E0203_VIEW_ESCAPE`**。
4. **包级唯一性与 `Eq` / `Ord` 桥接测试（响应 `P15-M4`）**：
   * 正例：声明 `@operator("==")` 的类型直接满足 `<T: Eq>` 泛型约束，且 `a != b` 自动生效；声明 `impl Ord for T` 的类型自动支持 `<`、`<=`、`>`、`>=`；
   * 反例：跨多个 `impl T` 块重复声明 `@operator("+")`、或同时声明 `@operator("==")` 与 `impl Eq for T`，静态报 **`E0317_DUPLICATE_NAME`**。
5. **复合赋值 `lv op= rhs` 求值次序、单次析构与 `own self` 拦截测试（响应 `P15-B1`）**：
   * 正例：带副作用的左值下标路径 `arr[ step() ] += rhs` 中 `step()` 仅执行一次；当 `T` 为 `NeedsDrop` 类型时，`lv += rhs` 对旧值恰好析构一次（`jrt` 审计 `DOUBLE_DROP = 0`、`LEAK = 0`），且允许自引用 `v += v`；当 `lv` 被活跃视图冻结时 `lv += rhs` 报 `E0202`；
   * 反例：若 `T` 的 `@operator("+")` 接收者为 `own self`，对其编写 `lv += rhs` 静态报 **`E0112_UNKNOWN_ATTRIBUTE`**。
6. **`sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 与 `dyn_type_id()` 测试（响应 `P15-M2`、`P15-M3`、`P15-M5`）**：
   * 正例：具体类型与泛型函数字典模式下 `sizeof<T>()`、`alignof<T>()`、`typeid<T>()` 返回一致结果；将具体值擦除为 `d: dyn Trait` 后，`d.dyn_type_id() == typeid<Concrete>()` 恒成立；泛型实例 `typeid<Vec<i64>>() != typeid<Vec<u64>>()`，关联类型投影 `typeid<C.Item>()` 与目标具体类型 `typeid` 完全相等；
   * 反例：`sizeof<void>()`、`sizeof<dyn Trait>()`、`typeid<str>()`、`typeid<[]i64>()`、`typeid<dyn Trait>()` 全部静态报 **`E0340_INVALID_TYPE_QUERY_TARGET`**。
7. **全量回测与 Fuzz 门禁**：`node compiler/tools/regress.ts`、`regress.ts --catalog`、`ref_exec.ts` 与 `fuzz.ts` 健全性缺陷 = 0。

---

## 6. 独立评审记录（第一轮）与 v2 逐项响应

> **评审结论**：**不通过，建议修订后复审。**（**v2 已逐项完成修订并标注响应位置，待复审确认**）
>
> 四类运算符划分、删除 `<=>`、以 `Eq` / `Ord` 统一比较、禁止短路算符重载以及不设 `typeof` 的方向合理；14 项白名单也避免了算符 Trait 数量膨胀。但现稿尚未把自定义算符接入现行求值、所有权和视图演算，类型查询在泛型字典模式下也没有完整语义。以下为评审意见，不代表拍板结论。

### 6.1 Blocker（v2 已响应 / 待复审确认）

- **P15-B1. 复合赋值脱糖与 `own self`、覆写求值次序同时冲突，当前规则无法落地。** §3.2 允许二元算符使用 `own self`，§3.4 却统一写成 `lv = lv.<op_method>(rhs)`：对 `UniqueMove` 左值，该右值没有 `own lv`，会先被 `E0211` 拒绝；若简单补 `own`，又必须规定左值腾空、重初始化以及 `rhs` 借用左值时的完整时序。与此同时，`core/02 §2.1/§3.1` 规定覆写“先求值右值，再定位左值”，而本提案“先定位左值、随后等价于方法调用”的文字会改变副作用顺序。应给出单一临时量协议，明确左值路径和 `rhs` 各求值一次、接收者模态、旧值析构恰好一次、故障出口与自引用场景；首版也可只允许只读 `self` 的算符参与 `op=`，把 `own self` 排除在复合赋值之外，但不能保留当前互相矛盾的规则。
  * **v2 响应**：已在 §0 第 1 条、§3.2 表与 §3.4 明确规定：(1) 仅接收者为默认只读 `self` 的二元 `@operator("op")` 才允许参与 `lv op= rhs`（`own self` 被排除在外，误用报 `E0112`）；(2) 给出严格的三步单位置引用协议（定位 `p` 一次 $\rightarrow$ 以只读 `*p` 与 `rhs` 求值 `__new`（支持 `v += v` 自引用且故障时不破坏 `*p`） $\rightarrow$ 检查 `E0202` 冻结、析构 `*p` 旧值恰好一次并写入 `__new`），并在 §5 第 5 项补入完整正反例。

### 6.2 Major（v2 已响应 / 待复审确认）

- **P15-M1. `@operator("[]")` 的视图来源不能一律写成 `Origin = {self}`。** 现行 `core/03 §2/§3.3` 区分 `In(self)` 与 `Place(self)`：默认只读的 `TrivialCopy self` 落点为被调方副本，`Place(self)` 不得流出；`own` 非视图形参和局部临时同样不能作为返回视图来源。应从签名计算 `FlowContract`，再用白盒 `FlowImpl` 校验实际返回路径，分别传播输入视图的 `In` 与接收者位置的 `Place`；不满足逃逸条件时拒绝方法，而不是由属性直接授予 Origin。需补“平凡值接收者返回内部切片”的反例。
  * **v2 响应**：已在 §0 第 2 条、§3.2 `@operator("[]")` 行与 §3.6 修正为：完全按 `core/03 §2 / §3.3` 从签名计算 `FlowContract` 并由白盒 `FlowImpl` 校验返回路径（区分 `In(self)`、`Place(self)` 以及 `TrivialCopy(Self)` 局部副本禁逃逸 `E0203_VIEW_ESCAPE`），并在 §5 第 3 项补入“平凡值接收者返回内部切片报 `E0203`”的反例。
- **P15-M2. “编译期常量”与泛型字典模式的语义混为一谈。** `sizeof<T>()` / `alignof<T>()` 若从 `JnTypeDict` 读取，在字典模式下是实例化运行期描述符值，不是编译期常量；现稿未说明它们能否用于 `[N]T` 长度、`@spin if` 等常量语境。`typeid<T>()` 也没有字典模式规则：`next/01 §3.2` 的八元组没有 `type_id` 字段（参考执行 `TypeDict` 已另有 `id`，规范与实现并不一致）。应分别定义单态化、字典模式的求值时机和可用语境，并同步扩展规范类型字典；不能把运行期字典读取称为编译期常量。
  * **v2 响应**：已在 §0 第 3 条与 §3.5 第 2、3 款明确区分具体类型/单态化编译期求值与泛型字典模式运行期读取（说明 `[N]T` 长度仅受 `int_lit`、未单态化形参禁入 `@spin expr`），并同步将 `next/01 §3.2` `JnTypeDict` 扩展为含第 0 槽 `type_id: u64` 的九元组。
- **P15-M3. `typeid` 的规范键与碰撞处置不足，尚不能保证安全向下转型。** `CanonicalTypeKey` 未定义泛型实例、元组/数组、函数类型、存储构造器、关联类型归一与内建类型的拼写规则；64 位复合哈希也没有碰撞检测。该 ID 与 `next/01 §2.2` 的 VTable 头 0、`is Concrete` 向下转型共用，碰撞会把值还原为错误类型，不只是普通哈希性能问题。应建立唯一 canonicalization 规则、全构建图碰撞扫描与确定性诊断，并规定 `typeid<T>()`、VTable、`dyn_type_id()` 使用同一生成算法。
  * **v2 响应**：已在 §3.5 第 4 款完整定义 `CanonicalTypeKey` 规范化语法（覆盖泛型实例、数组、元组、可空/结果、存储构造器、装箱闭包/动态特征与关联类型投影归一），规定全构建图 64 位碰撞扫描，并锁定四处共用单一 `computeTypeId64(T)` 算法。
- **P15-M4. `Eq` 糖与显式 `impl` 的全局一致性规则未闭合。** 唯一性只限定“同一 `impl` 块”，无法阻止跨块/跨模块重复 `@operator("==")`，也未定义它与显式 `impl Eq for T` 同时存在时的冲突诊断。应按“(目标类型, 算符, 元数)”和“(Trait, 目标类型)”做包级统一登记。另，§3.3 所称 `!= = !(==)` 只能保证互补，**不能保证 `==` 自反**；`Eq` 的等价关系、`Ord` 的全序及 `cmp == Equal` 与 `eq` 的一致性必须与 P-03 一起写成契约义务。
  * **v2 响应**：已在 §3.2、§3.3、§3.6 将唯一性提升为全包范围按 `(TargetType, OpLiteral, Arity)` 与 `(Trait, TargetType)` 统一检查（跨块重复或同时写 `@operator("==")` 与 `impl Eq for T` 均报 `E0317_DUPLICATE_NAME`），修正 `!=` 为“保证互补性”，并在 §3.3 第 3 款补齐 `Eq`/`Ord` 等价与全序契约义务。
- **P15-M5. 类型查询诊断复用不符合注册表现义。** `E0315` 专指构造头不可构造，`E0203` 专指视图超寿命驻留；用它们报告 `sizeof<void>()` 或 `typeid<str>()` 会形成一码多义。应登记专用类型查询诊断，或经评审明确扩展某个既有码并同步 `next/08`，不能沿用“零新设码位”而绕过真值源。
  * **v2 响应**：已在 §3.5、§3.6、§4 新登记专用诊断码 **`E0340_INVALID_TYPE_QUERY_TARGET`**。
- **P15-M6. 落地清单漏掉了本提案实际修改的规则与验收。** §3.5 要求新增 `TypeQueryExpr` 和上下文关键字，但 §4 对 `next/00` 只写优先级交叉引用，没有附录 A 与 `grammar-sync`；复合赋值需要 `core/02`，视图返回需要 `core/03`，诊断需要 `next/08`，均未进入触点表。还缺少量化验收矩阵与 `jrt`/参考执行触点。应补齐语法生成物、语义检查、脱糖、运行执行及正反例的同批交付。
  * **v2 响应**：已在 §4 补齐全部规范与编译器/`jrt` 触点，并在 §5 新增 7 大类量化验收矩阵。

### 6.3 Minor（v2 已响应 / 待复审确认）

- **P15-m1. 关联规范路径错误。** 卷首 `../core/03_views_and_escape.md` 不存在，实际文件为 `../core/03_views_and_origin.md`。
  * **v2 响应**：已修正卷首与正文链接为 `../core/03_views_and_origin.md`。
- **P15-m2. 背景称“五项缺口”但实际列出六项。** 应修正计数；同时建议把“字符串/切片拼接”与 §3.1 只列 `String + String` 的表面对齐，明确切片 `+` 是否属于本提案范围。
  * **v2 响应**：已在 §1 修正为“六项”，并在 §1 与 §3.1 明确说明 `String + String` 为内建字符串拼接、切片 `[]T` 不支持 `+` 拼接。
