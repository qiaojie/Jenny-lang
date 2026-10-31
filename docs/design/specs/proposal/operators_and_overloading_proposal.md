# 语言运算符完整语义体系与 `@operator` 受控重载闭环提案（P-15）

> **状态**：**待评审（v1，2026-10-31）**
> **优先级**：**P1（语言核心表面与 `next/01` 算符闭环）**
> **建议实施阶段**：**阶段 1 末 / 阶段 2 初（规范条文随 `next/01` 升格回填；编译器 `@operator` 分派随自定义数值/容器类型落地）**
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.5、[`../next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.2（主改节）、[`../core/01_types.md`](../core/01_types.md) §1.3/§2/§8、[`../core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md)、[`../core/03_views_and_escape.md`](../core/03_views_and_escape.md)、[`../next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)、[`../next/09_attributes_registry.md`](../next/09_attributes_registry.md)、[`../next/10_builtins_registry.md`](../next/10_builtins_registry.md)（关联 `P-14`）

---

## 1. 背景与痛点剖析

检视现行规范体系，运算符（Operators）的语法优先级虽然已在 [`next/00_syntax_and_control_flow.md` §1.5](../next/00_syntax_and_control_flow.md) 中给出了 14 级真值表，但**运算符的完整语义分类**与 **[`next/01_traits_and_generics.md` §1.2](../next/01_traits_and_generics.md) 的 `@operator` 重载机制**仍存在五项未闭合的缺口：

1. **缺乏全语言运算符语义与可重载性总表**：
   * 现行规范将算术故障写在 `core/01 §1.3`、下标写在 `core/01 §2`、短路逻辑与管道写在 `surface/01`、`@operator` 写在 `next/01 §1.2`，没有一处明确回答“14 级运算符中哪些是语言内建不可重载、哪些由契约合成、哪些支持 `@operator` 重载”。
2. **`next/01 §1.2` 出现幽灵算符 `<=>`，与 `next/00 §1.5` 文法真值源冲突**：
   * [`next/01 §1.2` 第 57 行](../next/01_traits_and_generics.md) 写有 *"绑定预定义安全运算符（`+`, `-`, `*`, `/`, `%`, `==`, `<=>`, `[]`, `[]=`）"*；
   * 但 [`next/00 §1.5` 运算符表](../next/00_syntax_and_control_flow.md) 与词法器中**从未定义三路比较运算符 `<=>`**（全序比较在文法中是 `<`、`<=`、`>`、`>=`，底层契约为 `Ord.cmp(self, other: Self) -> Ordering`）。
3. **`@operator` 的元数（Arity）、参数三态与返回类型良构规则未定义**：
   * `@operator("-")` 如何区分一元取负（`-v`）与二元减法（`a - b`）？
   * 按位运算符（`&`、`|`、`^`、`<<`、`>>`、`~`）是否允许为自定义位集/掩码/SIMD 类型重载？
   * 自定义类型重载 `@operator("[]")` 时，如何防止返回 `UniqueMove` 内部元素导致违反 `core/02 §3.3` 所有权公理？
   * `@operator` 方法是否允许带 `! E` 错误通道或隐式 `mut self`？
4. **`@operator("==")` 与内建 `Eq` / `Ord` 契约的关系未定**：
   * 泛型约束写 `<T: Eq>` 或 `<T: Ord>`（见 `P-03` 与 `P-14`），若用户只写了 `@operator("==")` 而未写 `impl Eq for T`，泛型约束是否满足？
5. **复合赋值语句（`+=`、`-=`、`*=`、`/=`、`%=`）与 `@operator` 的脱糖关系未定义**：
   * 当类型为 `+` 定义了 `@operator("+")` 后，语句 `a += b` 是否自动可用？求值顺序与借用冻结规则如何定义？
6. **编译期类型查询算符（`sizeof`、`alignof`、`typeid`）缺失且 `P-03` 的 `mem.size_of<T>()` 与现行文法冲突**：
   * [`next/00 §2.2`（G5）](../next/00_syntax_and_control_flow.md) 明确禁止表达式调用位置携带泛型实参 `<T>`，而 `size_of` / `align_of` / `type_id` 的返回类型（`usize` / `u64`）中不含 `T`，导致无法通过普通函数调用传入目标类型 `T`，必须在语言层提供专用的 `<TypeExpr>` 查询算符。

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
| **第一类：语言结构、类型查询与控制流算符**<br>*(严禁任何形式重载)* | • 访问与调用：`.`、`()`、`?.`<br>• 传播与捕获：`?`、`catch`<br>• 标量转换：`.as<T>()`、`.try_as<T>()`<br>• 编译期类型查询：`sizeof<T>()`、`alignof<T>()`、`typeid<T>()`<br>• 异步与所有权：`.await`、`own`、`new`<br>• 区间与模式：`..`、`..=`、`is`<br>• 短路逻辑：`!`、`&&`、`\|\|`<br>• 空值合并与管道：`??`、`\|>`<br>• 直接赋值：`=` | • `&&`/`\|\|` 短路求值并支持 `is` 绑定传递；`!` 仅限 `bool -> bool`<br>• `sizeof<T>()` / `alignof<T>()` 返回 `usize` 编译期常量，`typeid<T>()` 返回 `u64` 64 位类型指纹常量<br>• `..`/`..=` 固定构造内建 `Range<T>` / `RangeInclusive<T>`<br>• `=` 固定执行 `core/02` 绑定初始化/覆写状态机 | **不可重载**（保证控制流、短路求值、借用窄化与所有权转移 100% 静态可预测） |
| **第二类：相等与全序比较算符**<br>*(绑定内建 `Eq` / `Ord` 契约)* | • 相等性：`==`、`!=`<br>• 全序比较：`<`、`<=`、`>`、`>=` | • 标量、字符串、切片内建比较（`f32`/`f64` 遵循 IEEE 754，`NaN != NaN`） | **由 `Eq` / `Ord` 契约统一驱动**：<br>• 纯值 `struct`/`enum`（不含浮点）默认自动合成 `Eq`<br>• 自定义覆写通过 `impl Eq for T`（或等价糖 `@operator("==")`）与 `impl Ord for T` 实现；**废除幽灵记号 `<=>`** |
| **第三类：算术、位运算与移位算符**<br>*(支持 `@operator` 白名单重载)* | • 一元前缀：`-`（取负）、`~`（按位取反）<br>• 乘除模：`*`、`/`、`%`<br>• 加减：`+`、`-`<br>• 位移：`<<`、`>>`<br>• 按位与/异或/或：`&`、`^`、`\|` | • 整数 `+` `-` `*` 一元 `-` 溢出及非法移位触发 `INTEGER_OVERFLOW`；`/` `%` 除零触发 `DIVIDE_BY_ZERO`<br>• `String + String` 为内建字符串拼接 | **在固有 `impl T` 方法上标注 `@operator("...")`**（编译期静态分派为直接方法调用） |
| **第四类：容器下标与复合赋值**<br>*(受控 `@operator` 与确定性脱糖)* | • 下标读取：`c[i]`<br>• 下标写入：`c[i] = v`<br>• 复合赋值：`+=`、`-=`、`*=`、`/=`、`%=` | • 内建序列 `[N]T` / `[]T` / `Vec<T>` 下标越界触发 `INDEX_OUT_OF_BOUNDS`，元素遵循所有权三分流 | • `c[i]` 绑定 `@operator("[]")`<br>• `c[i] = v` 绑定 `@operator("[]=")`<br>• `a op= b` **禁止单独重载**，统一由二元 `@operator("op")` 确定性脱糖 |

---

### 3.2 `@operator("...")` 允许的白名单、签名形态与所有权公理

在 [`next/01_traits_and_generics.md` §1.2](../next/01_traits_and_generics.md) 与 [`next/09_attributes_registry.md`](../next/09_attributes_registry.md) 中，明确 `@operator` 仅允许附着在 `impl` 块内的具名方法（`FnDecl`）上，其参数必须是以下 **14 个合法算符字符串字面量**之一：

| `@operator` 字面量 | 绑定语法 | 形参个数与接收者三态要求 | 返回类型与错误通道约束 |
| :--- | :--- | :--- | :--- |
| **`@operator("+")`**<br>**`@operator("-")`** *(双参)*<br>**`@operator("*")`**<br>**`@operator("/")`**<br>**`@operator("%")`** | `a + b`<br>`a - b`<br>`a * b`<br>`a / b`<br>`a % b` | • **恰好 2 个形参**：`(self, rhs: Rhs)` 或 `(own self, rhs: Rhs)`（`rhs` 亦可为 `own Rhs`）<br>• **严禁 `mut self`**：二元中缀运算不得隐式原地篡改左操作数 | • 返回类型 `Out` 必须非 `void`<br>• **禁止携带 `! E` 错误通道**（可能失败的运算应定义为具名方法如 `checked_add` / `try_add`，保持算符表达式无隐式错误分支） |
| **`@operator("-")`** *(单参)*<br>**`@operator("~")`** | `-a`<br>`~a` | • **恰好 1 个形参**：`(self)` 或 `(own self)`<br>• **严禁 `mut self`** | • 返回类型 `Out` 必须非 `void`，无 `! E` 错误通道<br>• 编译器按形参个数（1 参 vs 2 参）自动区分一元 `-a` 与二元 `a - b` |
| **`@operator("&")`**<br>**`@operator("\|")`**<br>**`@operator("^")`**<br>**`@operator("<<")`**<br>**`@operator(">>")`** | `a & b`<br>`a \| b`<br>`a ^ b`<br>`a << b`<br>`a >> b` | • **恰好 2 个形参**：`(self, rhs: Rhs)` 或 `(own self, rhs: Rhs)`<br>• **严禁 `mut self`** | • 返回类型 `Out` 必须非 `void`，无 `! E` 错误通道 |
| **`@operator("==")`** | `a == b`<br>`a != b` | • **恰好 2 个形参**：`(self, other: Self)`（只读借用） | • 返回类型固定为 **`bool`**，无 `! E`<br>• `a != b` 恒由编译器自动脱糖为 `!(a == b)`（**禁止单独重载 `"!="`**） |
| **`@operator("[]")`** | `c[idx]`<br>*(值读取位置)* | • **恰好 2 个形参**：`(self, idx: Idx)`（只读借用） | • 返回类型 `Elem` 必须满足 **`(TrivialCopy(Elem) ∨ SharedValue(Elem))` 或 `IsView(Elem)`**（无 `! E`）：<br>  - 若 `IsView(Elem)`（如返回 `str` 或 `[]T`），借用检查器按 `core/03` 自动赋予 `Origin = {self}`；<br>  - **严禁返回 `UniqueMove` 类型**（防止从容器活位置非法複製或移出独占值，守恒 `core/02 §3.3`） |
| **`@operator("[]=")`** | `c[idx] = val`<br>*(独立赋值语句)* | • **恰好 3 个形参**：`(mut self, idx: Idx, val: Val)`（`val` 可带 `own`）<br>• **首参必须为 `mut self`** | • 返回类型固定为 **`void`**，无 `! E`<br>• 仅当赋值语句左值最外层为下标访问 `c[idx] = rhs` 时触发，脱糖为 `c.index_set(idx, rhs)`，并按 `mut self` 检查活跃视图冲突（`E0202`） |

> **同一 `impl` 块唯一性约束**：同一类型对同一（算符字面量, 参数个数）至多只能声明一个 `@operator` 方法（**不支持按不同 `Rhs` 类型做 C++ 式多态重载**，以保证类型推导的单向确定性）；重复绑定同一算符报 **`E0317_DUPLICATE_NAME`**。

---

### 3.3 相等/比较算符（`==`、`!=`、`<`、`<=`、`>`、`>=`）与内建 `Eq` / `Ord` 的统一桥接

为彻底消除“手写 `@operator("==")` 与实现 `impl Eq for T` 两套机制割裂”的问题，规定如下统一法则：

1. **相等算符（`==` 与 `!=`）**：
   * 内建契约为 `pub trait Eq { pub fn eq(self, other: Self) -> bool }`（定义于 `library/builtin/marker.jni`）；
   * 在 `impl T` 中编写 `@operator("==") pub fn eq(self, other: T) -> bool` **在语义上完全等价于为 `T` 实现内建契约 `Eq`**（编译器自动登记 `T: Eq` 满足性，使 `T` 可直接传入 `<K: Eq>` 泛型函数）；反之，若用户显式编写了 `impl Eq for T`，`a == b` 与 `a != b` 也自动绑定到 `Eq.eq`；
   * `!=` 永远由编译器脱糖为 `!(a == b)`，保证自反与互补公理不被破坏。
2. **全序比较算符（`<`、`<=`、`>`、`>=`）**：
   * **废除 `next/01 §1.2` 中的幽灵算符 `<=>`**；
   * 自定义类型的 `<`、`<=`、`>`、`>=` 统一通过实现内建契约 **`impl Ord for T`**（`pub fn cmp(self, other: Self) -> Ordering`，其中 `Ordering` 为内建枚举 `{ Less, Equal, Greater }`）获得：
     * `a < b` $\equiv$ `a.cmp(b) is Ordering.Less`
     * `a <= b` $\equiv$ `!(a.cmp(b) is Ordering.Greater)`
     * `a > b` $\equiv$ `a.cmp(b) is Ordering.Greater`
     * `a >= b` $\equiv$ `!(a.cmp(b) is Ordering.Less)`
   * 这样只需实现一个 `cmp` 方法，四个关系运算符与 `<T: Ord>` 泛型约束同时生效，且从根源上杜绝“重载了 `<` 却忘了 `<=` 或二者逻辑矛盾”的经典缺陷。

---

### 3.4 复合赋值语句（`+=`、`-=`、`*=`、`/=`、`%=`）的确定性脱糖

Jenny **不设**独立的 `@operator("+=")` 重载，所有复合赋值语句 `lv op= rhs`（其中 `op` $\in \{+, -, *, /, \%\}$）遵循统一确定性脱糖：

1. **原语标量类型**：直接映射为内建算术与赋值（整数溢出检查与 `+` `-` `*` `/` `%` 完全一致，`core/01 §1.3`）；
2. **定义了 `@operator("op")`（返回类型与左值类型均为 `T`）的自定义类型 `T`**：
   * 语句 `lv op= rhs` 要求左值 `lv` 为可变位置（`var` 绑定或 `mut` 形参，否则报 `E0106_READONLY_PARAM_MUTATION`），且当前无活跃借用视图冻结 `lv`（否则报 `E0202_VIEW_INVALIDATION`）；
   * 左值路径 `lv` 的宿主与下标表达式**仅求值一次**，随后等价于执行 `lv = lv.<op_method>(rhs)`。

---

### 3.5 编译期类型查询三算符（`sizeof<T>()` / `alignof<T>()` / `typeid<T>()`）、`dyn_type_id()` 与禁设 `typeof`

1. **文法与上下文关键字设计（[`next/00` §1.2、附录 A.6](../next/00_syntax_and_control_flow.md)）**：
   * `sizeof`、`alignof`、`typeid`（以及 [`P-16`](./compile_time_reflection_and_meta_attributes_proposal.md) 扩展的 `typename`、`typeinfo`）登记为**上下文关键字**：仅当处于值表达式 `PrimaryExpr` 位置且紧跟 `<TypeExpr>()` 时作为内建类型查询算符解析（其余位置可作普通标识符，不占用全局保留字）：
     ```ebnf
     TypeQueryExpr ::= ( "sizeof" | "alignof" | "typeid" | "typename" | "typeinfo" )
                     , "<" , TypeExpr , ">" , "(" , ")" ;
     ```
2. **三算符精确语义与求值时机**：
   | 算符语法 | 返回类型 | 类型实参 `T` 良构约束 | 语义与求值规则 |
   | :--- | :---: | :--- | :--- |
   | **`sizeof<T>()`** | `usize` | `T` 必须为有固定物理尺寸的完整类型（禁止 `void` / `never` / 裸 `dyn Trait`，违者报 `E0315`） | 编译期常量（泛型函数内由单态化或 `JnTypeDict.size` 提供）：返回 `T` 在当前目标平台下的字节大小（如 64 位下 `sizeof<i64>() == 8`、`sizeof<String>() == 16`、`sizeof<Vec<u8>>() == 24`） |
   | **`alignof<T>()`** | `usize` | 同上 | 编译期常量（泛型函数内由单态化或 `JnTypeDict.align` 提供）：返回 `T` 在当前目标平台下的字节对齐度（2 的幂） |
   | **`typeid<T>()`** | `u64` | `T` 必须满足 **`¬IsView(T)`** 且非 `void`/`never`（禁止对生命周期相关的借用视图 `str`、`[]U`、`dyn Trait` 求静态类型指纹，违者报 `E0203`/`E0315`） | 编译期常量：返回 [`next/01 §2.2`](../next/01_traits_and_generics.md) 定义的 64 位复合 FNV-1a 类型指纹：<br>$$\text{typeid}(T) = \big(\text{fnv1a}_{32}(\text{PkgModKey}) \ll 32\big) \;\mid\mid\; \text{fnv1a}_{32}(\text{CanonicalTypeKey})$$<br>其中内建类型的 `PkgModKey` 固定取 `"builtin"` |
3. **动态特征对象运行期获取 `type_id`（`dyn_val.dyn_type_id() -> u64`）**：
   * 任意擦除特征对象 `x: dyn Trait` / `heap dyn Trait` / `gc dyn Trait` 的 VTable 第 0 槽已固定存储具体类型的 `type_id: u64`（[`next/01 §2.2`](../next/01_traits_and_generics.md)）；
   * 除使用 `if x is Concrete(b)` 做安全向下转型外，编译器为所有 `dyn Trait` 内建提供只读方法 **`x.dyn_type_id() -> u64`**（直接读取 `vtable->type_id`），支持在 ECS 组件表或消息路由表中与 `typeid<Concrete>()` 作 $O(1)$ 哈希查找比对。
4. **明确不引入 `typeof(expr)`**：
   * 为严格守护 [`next/00 §2.1`](../next/00_syntax_and_control_flow.md)“声明处结果类型本行可见（`E0311`）”的上下文局部性公理，语言明令不设从任意值表达式反向推导类型的 `typeof(expr)` 算符。

---

### 3.6 编译期诊断规则（复用 `next/08` 现行诊断码，零新设码位）

| 违例场景 | 触发诊断码（[`next/08`](../next/08_diagnostics_registry.md)） | 判定说明 |
| :--- | :--- | :--- |
| `@operator` 附着在非方法声明（如 `struct`、顶层自由函数）、无参数或参数不是上表 14 个合法算符字符串（如 `@operator("&&")`、`@operator("<=>")`、`@operator("!=")`） | **`E0112_UNKNOWN_ATTRIBUTE`** | 属性附着位置或参数形态不符（`next/08` `E0112` 既有定义） |
| `@operator` 方法的形参个数、接收者模态（如二元算符写了 `mut self`、`"[]="` 未写 `mut self`）、返回类型（如 `"=="` 未返回 `bool`、`"[]"` 返回了 `UniqueMove`、携带了 `! E` 错误通道）违反 §3.2 | **`E0112_UNKNOWN_ATTRIBUTE`** | 属性目标方法签名形态不符 |
| 同一类型对同一（算符, 元数）重复标记多个 `@operator` 方法 | **`E0317_DUPLICATE_NAME`** | 同一类型作用域内算符绑定冲突 |
| 对未定义对应 `@operator`（或未实现 `Eq`/`Ord`）的类型使用算术/位运算/比较/下标运算符 | **`E0339_UNKNOWN_MEMBER_OR_METHOD`** | 该类型未声明对应的运算符方法 |

---

## 4. 受影响的规范卷与编译器触点清单

| 触点类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **L1/vNext 规范（主改卷）** | [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.2 | 1. 扩充 §1.2 为完整的“自动合成基础能力与 `@operator` 受控运算符重载规范”；<br>2. 删除幽灵算符 `<=>`，写入 §3.1–§3.5 的四类算符划分、14 个 `@operator` 合法白名单与签名约束、`Eq`/`Ord` 统一桥接及 `+=` 脱糖规则。 |
| **文法与表面规范** | [`docs/design/specs/next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.5<br>[`docs/design/specs/surface/01_syntax_control_flow.md`](../surface/01_syntax_control_flow.md) §1.3 | 在 §1.5 优先级表末尾增加交叉引用注记：各运算符的原语语义见 `core/01 §1.3/§2/§8`，自定义类型 `@operator` 重载与 `Eq`/`Ord` 桥接见 `next/01 §1.2`。 |
| **属性与内建真值源** | [`docs/design/specs/next/09_attributes_registry.md`](../next/09_attributes_registry.md)<br>[`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md) | 1. `next/09`：明确 `@operator` 参数为 14 个白名单算符字符串之一（`+`, `-`, `*`, `/`, `%`, `~`, `&`, `\|`, `^`, `<<`, `>>`, `==`, `[]`, `[]=`）；<br>2. `next/10`（随 `P-14`）：登记 `Eq`、`Ord`、`Hash`、`Ordering` 与 `Range<T>` / `RangeInclusive<T>`。 |
| **编译器各阶段触点** | `compiler/src/verify/decl_check.ts`<br>`compiler/src/hir/desugar.ts`<br>`compiler/src/backend/js/gen.ts` | 1. `decl_check.ts`：校验 `@operator` 白名单、元数、接收者模态与返回类型约束（违例报 `E0112` / `E0317`），并将自定义类型的运算符表达式、复合赋值与 `Eq`/`Ord` 关联解析到对应方法；<br>2. `desugar.ts` & `gen.ts`：将命中自定义 `@operator` / `Eq` / `Ord` 的表达式脱糖并生成直接方法调用。 |
