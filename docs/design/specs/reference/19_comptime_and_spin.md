# 第 19 章：编译期求值与 `@spin` 元编程（Comptime & `@spin` Metaprogramming）

> **短代号**：`R19` ｜ **所属篇**：第四篇 · 机读真值源与元编程专章 ｜ **成熟度**：现行（适用版本：`v0.3`；四类核心能力——第一类静态/平台 `@spin if`、第二类普通泛型 10 项闭合内建谓词 `@spin if T is <Pred>`、`const fn` / `const { ... }` 统一 `ConstEval` 以及 `@spin fn<T>` / `@spin for $k` / `@spin error` / `.spun/` 五步两阶段管线均已全线落地，未放开后置扩展见 §6）
> **定位**：编译期条件裁剪（`@spin if`）、编译期目标与策略查询（`spin.*`）、编译期纯常量求值（`const fn` / `const { ... }`）以及受控两阶段 `.spun/` 纺纱管线的权威正文。
> **引用纪律**：本章为编译期求值与 `@spin` 的权威正文；文法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性与保留名见 [`R16`](./16_attributes_registry.md)，模块蓝图配对与 `.jni` 边界见 [`R05`](./05_modules_blueprints_and_stdlib_surface.md)，泛型与特征谓词见 [`R03`](./03_traits_and_generics.md)，托管堆 `gc_policy` 见 [`R13 §11`](./13_gc_and_managed_heap.md)。

---

## 1. 概念正交与能力分层

Spinning Jenny 将“编译期纯值计算”与“编译期代码裁剪 / 纺纱”正交切分，并彻底废除原 `@spin expr { ... }`（解析期报 `E0105` 并提示改用 `const { ... }`）以及任何图灵完备外部构建脚本（[`R05 §3.3`](./05_modules_blueprints_and_stdlib_surface.md)）：

| 场景类别 | 唯一机制 | 当前状态 | 说明 |
| :--- | :--- | :---: | :--- |
| **1. 跨平台与构建配置裁剪** | 第一类静态/平台 `@spin if`（顶层声明位 + 语句/表达式位）与 `spin.*` | **现行（已落地）** | 名字解析前静态求值与裁剪，零新增运行期节点，不生成 `.spun/` |
| **2. 普通泛型底层内存特征分流** | 普通 `fn<T>` 内第二类 `@spin if T is <10 项闭合内建谓词>` | **现行（已落地）** | 普通泛型函数可无约束，但体内仅可使用已声明约束及 10 项闭合内建谓词分流；定义处双分支全检，分支内所有权精化，双后端等价（`JnTypeDict.pred_mask` / 单态化死分支消除） |
| **3. 编译期纯值计算与静态表** | `const fn` 与内联 `const { ... }` | **现行（已落地）** | 取代已退役的 `@spin expr`；统一 `ConstEval` 引擎产出可回填常量，双栖执行且支持 `jrt` / C99 比特级差分 |
| **4. 无约束异构模板与循环展开** | `@spin fn<T>`、`@spin for $k in ...`、`@spin error("...")` 与 `.spun/` | **现行（已落地）** | 两阶段白盒落盘 `.spun/<mod>.spun.jn` 后走完整静态检查；`@spin for` 每轮为独立块作用域、本轮末尾按 LIFO 确定性析构；`jrt` 与 C99（`static` 内部链接）双后端等价 |

---

## 2. 第一类静态与平台 `@spin if`

### 2.1 语法位置与作用域规则

文法见 [`R14 附录 A`](./14_grammar_reference.md)（`TopSpinIf`、`TopDeclBlock`、`SpinIfExpr`）：

1. **`.jn` 顶层声明位（`TopSpinIf`）**：
   - 形态为 `@spin if <Cond> { TopDecl* } [ else @spin if <Cond> { TopDecl* } ]* [ else { TopDecl* } ]`；
   - 顶层 `@spin if` 仅作条件分组，**不引入新的模块作用域**；被选中分支中的 `import`、`import c`、`struct`、`enum`、`error`、`trait`、`impl`、`fn`、`const`、`type`、`static` 与嵌套 `@spin if` 透明合并至外层模块顶层；
   - `TopDeclBlock` 内禁止编写 `module` 声明（`E0105`），顶层 `@spin if` 自身不接受 `pub` / `pkg` 可见性前缀（可见性写在分支内各具体声明上，违者 `E0105`）；
   - `else` 之后仅允许接 `{ ... }` 或 `else @spin if ...`（写 `else if` 漏写 `@spin` 报 `E0105`）。
2. **函数体内语句位与表达式位（`SpinIfExpr`）**：
   - 形态为 `@spin if <Cond> { ... } [ else @spin if <Cond> { ... } ]* [ else { ... } ]`；
   - **值位置（表达式位）强制要求 `else` 分支**：当 `@spin if` 位于产出值的位置（如 `val`/`var`/赋值/返回初值、调用实参、运算操作数、或值上下文块的块尾表达式 `tail`）时，整条 `else @spin if` 链末端**必须**带有 `else { ... }`；即使前置条件静态恒为 `true`，缺少 `else` 亦静态报 `E0345_TYPE_MISMATCH`；
   - **语句位置允许省略 `else`**：任何块（包括值位置 `if` / `match` / `catch` / `@spin if` 块体）中的非块尾表达式语句，以及语句上下文块（函数体、`test` 块、循环体、围栏块、`guard else` 块、多行闭包体）的块尾均按语句位置处理，允许省略 `else`；条件为 `false` 且无 `else` 时等价于空语句（被裁剪）；
   - **块级词法作用域**：函数体内 `@spin if` 选中分支的 `{ ... }` 保持独立块级词法作用域与块尾 LIFO 确定性析构（[`R08 §3`](./08_ownership_and_borrowing.md)）。
3. **`.jni` 蓝图禁令**：
   - `.jni` 蓝图文件内的任何位置（含 `jenny_decl` 与 `jenny_test` 围栏）一律**禁止编写 `@spin if`**（保持对外接口契约跨平台 100% 静态不变），违者报 `E0105`（`.jni` 解析错误变体 `E0105_JNI_PARSE_ERROR`）。跨平台实现差异封装在配对 `.jn` 实现文件内，或在独立平台模块中按模块隔离。
4. **全分支语法检查**：
   - 无论条件真假，所有分支（含未选中分支与被短路侧表达式）必须先完整通过词法与语法解析；未选中分支内的语法错误正常报 `E0105`。

### 2.2 预解析裁剪时机与模块图交互

- 第一类静态/平台 `@spin if` 在**包依赖边扫描、配对合并（`.jni` ↔ `.jn`）与名字解析（`resolveModule`）之前**完成求值与裁剪；
- **未选中分支不进入模块图与静态验证**：未选中顶层分支里的 `import` / `import c` 不会被依赖装载器扫描，未选中函数体分支里引用的另一平台专属模块、类型或函数不会报 `E0347` / `E0345`；
- **多目标检查口径**：跨平台包应在 CI 中对每个受支持目标配置分别执行 `jenny check`，确保每条平台分支在对应目标下均通过完整类型、所有权与效果检查。

### 2.3 条件表达式、常量折叠与短路部分求值

1. **当前支持的原子与运算符**：
   - 布尔字面量 `true` / `false`、整型字面量、字符串字面量；
   - 编译期只读命名空间 `spin.*`（见 §3）；
   - 本模块无条件顶层 `const`（含配对 `.jni` 顶层 `const` 及顺序前序顶层 `@spin if` 展出的 `const`）、本模块 `const fn` 调用、内联 `const { ... }` 块与内建标量常量（如 `usize.BITS`、`i32.MAX`）；循环引用报 `E0342_CYCLIC_TYPE_OR_CONST`；
   - 运算符：`!`、`&&`、`||`、`==`、`!=`、`<`、`<=`、`>`、`>=`、整型算术与位运算（`+` `-` `*` `/` `%` `&` `|` `^` `<<` `>>`、一元 `-`/`~`）及分组括号 `(...)`。
2. **布尔短路部分求值**：
   - `&&` 与 `||` 严格先求值左侧：`false && <rhs>` 直接折为 `false`，`true || <rhs>` 直接折为 `true`，**不求值**右侧 `<rhs>`（右侧允许包含本切片受 `E0109` 门禁的条件原子或非本平台属性，仍须文法合法）；
   - 未短路时求值右侧，且要求两侧与整个条件最终均为 `bool`，非 `bool` 条件或运算数类型不匹配报 `E0345_TYPE_MISMATCH`。
3. **诊断分工**：
   - **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**：被求值侧命中规范允许但当前版本尚未开放的条件原子——`spin.feature(...)`、`sizeof<T>()` / `alignof<T>()` / `typeid<T>()`、以及预解析期跨模块导入常量或跨模块 `const fn` 调用；
   - **`E0355_SPIN_EVAL_ERROR`**：`@spin if` 条件中求值本模块 `const fn` 或 `const { ... }` 时触发的纯度违例、步数/递归栈深超限、编译期 `struct invariant` 违例或算术/移位/下标越界故障；
   - **`E0344_NON_CONST_EXPR`**：引用运行期局部变量或形参（包括遮蔽同名模块 `const` 的全部局部绑定：函数形参含 `self`、`val`/`var`/模式解构、`match` 臂、`if is`、`guard is`、`for`、`catch` 绑定与闭包形参/捕获）、直接调用非 `const` 运行期函数、访问未知 `spin.<unknown>` 属性、与 `spin.*` 封闭候选集外字符串字面量比较、在未覆盖宿主/三元组上求值 `spin.target_os`/`spin.target_arch`/`spin.target_endian`、或不经 `const fn`/`const { ... }` 的直接标量常量表达式整型溢出/除零/移位越界；
   - **`E0347_UNDECLARED_NAME`**：引用既非局部绑定、亦非本模块/配对蓝图常量、亦非已导入符号的纯未声明名字；
   - **`E0345_TYPE_MISMATCH`**：条件结果非 `bool`、运算符操作数类型不兼容、或值位置 `@spin if` 缺少 `else`。

```jenny
const USE_ALT: bool = true

@spin if USE_ALT {
    fn pick() -> i64 {
        return 42
    }
} else {
    fn pick() -> i64 {
        return missing_other_platform_fn()
    }
}

pub fn entry() -> i64 {
    val v: i64 = @spin if false && T is TrivialCopy {
        0
    } else {
        pick()
    }
    return v
}
```

### 2.4 第二类普通泛型内建谓词 `@spin if T is <Pred>` 与 `JnTypeDict.pred_mask`

普通泛型函数、泛型 `impl<T>` 方法、泛型 `trait` 默认方法体及内嵌闭包体内，允许使用第二类 `@spin if` 对当前词法作用域内声明的普通泛型类型形参 `T` 查询 **10 项闭合内建谓词**，实现类型特征分流而无需生成 `.spun/` 或放弃定义处全检：

1. **10 项闭合内建谓词与 `JnTypeDict.pred_mask` 位布局（[`R03 §3.2`](./03_traits_and_generics.md) 槽 10）**：

| 位号 | 掩码常量 | 谓词名 | 语义出处 |
| :---: | :--- | :--- | :--- |
| `0` | `1u << 0` | `TrivialCopy` | [`R03 §4.1`](./03_traits_and_generics.md)（视图置 `0`） |
| `1` | `1u << 1` | `UniqueMove` | [`R03 §4.1`](./03_traits_and_generics.md)（视图置 `0`） |
| `2` | `1u << 2` | `SharedValue` | [`R03 §4.1`](./03_traits_and_generics.md)（视图置 `0`） |
| `3` | `1u << 3` | `NeedsDrop` | [`R03 §4.1`](./03_traits_and_generics.md) |
| `4` | `1u << 4` | `GcTrace` | [`R03 §4.1`](./03_traits_and_generics.md)（按 `MayContainStrongGc` 判定） |
| `5` | `1u << 5` | `Send` | [`R06 §6.1`](./06_memory_model_and_axioms.md) |
| `6` | `1u << 6` | `Sync` | [`R06 §6.1`](./06_memory_model_and_axioms.md) |
| `7` | `1u << 7` | `ArenaStorable` | [`R11 §6`](./11_arena_domain.md) |
| `8` | `1u << 8` | `TreeOnly` | [`R12 §5`](./12_handle_and_runtime_borrow.md) |
| `9` | `1u << 9` | `DomainBound` | [`R06 §6.1`](./06_memory_model_and_axioms.md) |

   - `bit 10..31` 保留为 `0`；任一底层谓词对具体类型返回推迟/未知（`deferred` / `param_unknown`）时失败关闭，不回退为 `0`。

2. **条件合法性与混合条件部分求值**：
   - 仅允许对当前词法作用域声明的普通泛型类型形参 `T` 使用上述 10 项闭合谓词，并通过 `!`、`&&`、`||` 与第一类静态/平台布尔条件组合；
   - **禁止列表（报 `E0344_NON_CONST_EXPR`；`Self` 关键字在解析期即报 `E0105`）**：具体类型（`T is i32`、`S is TrivialCopy`）、用户自定义 Trait（`T is MyTrait`）、非类型形参的运行期值变量（`x is TrivialCopy`）、常量泛型参数（`N is TrivialCopy`）、被局部值绑定遮蔽的同名 `T`、以及顶层声明位或 `const`/`static`/`[N]T` 等编译期常量上下文中出现 `T is <Pred>`；
   - **混合条件左常量短路**：预解析阶段仅对左操作数为第一类静态布尔常量的 4 条规则做短路与化简（`false && X => false`、`true || X => true`、`true && X => X`、`false || X => X`）；右侧常量（如 `T is TrivialCopy && false`）不裁剪分支，保留完整 `@spin if` 进入双分支定义处全检。

3. **定义处双分支全检与分支所有权精化**：
   - 与第一类静态裁剪不同，保留进入语义层的第二类 `@spin if` **两分支均须在定义处通过完整名字解析、类型检查、控制流合流定型（值位两分支类型不匹配或缺少 `else` 报 `E0345`，`never` 吸收）、所有权与借用检查、以及效果推导**；
   - **声音的德摩根分支所有权精化**：在已确认 `T is TrivialCopy` 成立的分支内，`T` 临时精化为 `TrivialCopy + NonView`（允许直接按值复制 `val a: T = x; val b: T = x` 且不报 `E0211`）；在已确认 `T is SharedValue` 成立的分支内，`T` 临时精化为 `SharedValue + NonView`（允许共享复制 `retain`）；逻辑运算按德摩根律声音传递（`&&` 真分支取并集、`||` 真分支取交集不误精化、`!` 真假分支互换）；离臂合流处立即撤回精化并按常规 φ-Join 汇合移动态（任一臂移交则合流后视为已移交，后续再使用报 `E0201`）；
   - **不放宽未声明成员调用**：第二类谓词不构成 Trait Bounds，分支内调用未声明方法或访问未知字段仍报 `E0339`。

4. **双后端等价执行模型**：
   - **字典传递模式（`jrt` 参考执行 / Debug `@dynamic`）**：`JnTypeDict` 十一元组（[`R03 §3.2`](./03_traits_and_generics.md)）槽 `10` 携带 `pred_mask: u32`，泛型函数体按位测试 `(__td.pred_mask & (1u << bit)) != 0` 分流；
   - **静态单态化模式（C99 后端）**：单态化工作表与 C99 发射器在具体类型环境 `typeEnv` 下编译期折叠谓词条件，仅扫描与发射命中分支（不生成 C `if` 与死分支代码），且与 `jrt` 保持返回值、副作用与 `retain` / `release` / `drop` 可观察行为 100% 等价。

```jenny
pub fn copy_or_move<T>(own x: T) -> T {
    @spin if T is TrivialCopy {
        val a: T = x
        val b: T = x
        return a
    } else {
        return own x
    }
}
```

```jenny expect=E0344
pub trait MyTrait {
    fn tag(self) -> i64
}

pub fn bad_pred<T>(x: T) -> i64 {
    @spin if T is MyTrait {
        return 1
    } else {
        return 0
    }
}
```

---

## 3. `const fn` 与 `const { ... }` 统一编译期求值（`ConstEval`）

### 3.1 声明位置、蓝图配对与双栖调用

文法见 [`R14 附录 A`](./14_grammar_reference.md)（`ConstFnDecl`、`ConstBlockExpr`）：

1. **允许位置**：模块顶层自由函数与固有 `impl` 方法（支持 `pub`/`pkg` 可见性、泛型类型形参、常量泛型形参与类型集约束，如 `pub const fn ilog2<T: UnsignedInt>(n: T) -> isize`）；返回类型必须显式写出纯 `TypeExpr`（`R14 ConstFnDecl` 禁止 `! E` 错误联合与 `mask [...]` 子句，禁止 `decreases` 子句）。
2. **禁止位置**：
   - 严禁在 `trait` 与 `impl Trait for Type` 中声明 `const fn`（解析期报 `E0105`）；相应地，内建标量的 `Eq`/`Ord`/`Hash`/`Default`/`Clone` 位于 `impl Trait` 中，不标 `const`——`const fn` 内比较大小请直接使用运算符（`<`/`<=`/`>`/`>=`/`==`/`!=`），不调用 `.cmp()`/`.eq()`/`.clone()`；
   - `.jni` 蓝图允许声明无体 `pub const fn` / `pkg const fn` 签名（参与 `.jni`/`.jn` 配对，两侧 `const` 修饰符必须一致，不一致报 `E0114_BLUEPRINT_SIGNATURE_MISMATCH`，[`R05 §1`](./05_modules_blueprints_and_stdlib_surface.md)）；**`.jni` 蓝图任意围栏严禁编写 `const fn` 函数体或 `const { ... }` 块**（报 `E0105_JNI_PARSE_ERROR`）；`.jn` 实现文件中 `const fn` 必须带有函数体块（缺体报 `E0105_JN_PARSE_ERROR`）。
3. **双栖调用与使用位**：
   - 在编译期常量位置——顶层/成员 `const X: T = ...`、定长数组长度 `[N]T`、受控常量泛型实参、预解析期 `@spin if` 静态条件（本模块 `const fn` / `const { ... }`）以及内联 `const { ... }` 块——由统一 `ConstEval` 引擎编译期求值并折叠；
   - 在普通运行期表达式中调用 `const fn` 时，按普通纯运行期函数在 `jrt` 与 C99 原生后端照常执行。

### 3.2 纯度边界、捕获屏障与可回填值域

1. **定义处静态检查与纯度边界（违例报 `E0355_SPIN_EVAL_ERROR`）**：
   - `const fn` 在定义处走完整 `resolver`、`decl_check` 与 `ownership_checker`；
   - `const fn` 体内与 `const { ... }` 块内严禁任何外部能力标签（`Net`/`FileSystem`/`Env`/`Process`/`IO`/`Unsafe`，源自 `P-30 §3.3.2`）、严禁调用非 `const fn` 的运行期函数或未在 [`R17`](./17_builtins_registry.md)（`library/builtin/scalars.jni`）标为 `const` 的内建方法（含 `.try_as<T>()` 与 `.to_string()`）、严禁运行期存储域分配（`new heap`/`new gc`/`new arena`/`new handle`/`new shared`/`new stack`）、严禁读写全局 `static`、严禁 `dyn` 动态擦除、`fiber`/`.await`、以及错误传播/抛出/捕获/屏蔽构造（`?`/`raise`/`catch`/`mask`，由 `R14 ConstFnDecl` 禁 `! E` 返回与 `mask` 子句推导）；
   - `const { ... }` 严禁捕获外层运行期函数的形参（含 `self`）或局部 `val`/`var` 绑定（报 `E0344_NON_CONST_EXPR`）。
2. **可回填值域（Liftable Types）**：
   - 顶层/成员 `const` 声明、`const { ... }` 产出值以及具体化 `const fn` 返回值的类型必须满足 **`(TrivialCopy ∧ ¬IsView) ∨ literal`**（含全部标量、`bool`、`char`、`literal`、内层可回填的可空 `T?`、定长数组 `[N]T`、元组，以及字段/载荷递归满足该条件的纯值 `struct` / `enum`）；
   - 严禁返回堆引用计数 `String` 或借用视图 `[]T` / `mut []T` / `str` 及运行期存储域引用（顶层/成员 `const` 声明类型违规报 `E0344_NON_CONST_EXPR`，`const fn` 具体返回类型或 `const { ... }` 结果类型违规报 `E0355_SPIN_EVAL_ERROR`）；
   - `const fn` 内部局部计算允许读写局部 `var`、控制流（`if`/`match`/`guard`/`while`/`for`）及借用局部定长数组切片（局部切片不得逃逸至返回值）。

### 3.3 资源上限、不变式、跨模块、泛型口径与诊断分界

1. **硬上限**：单次根求值步数上限 **`MAX_CONST_STEPS = 1_000_000`**，最大调用栈深度 **`MAX_CONST_CALL_DEPTH = 128`**，超限立即中止报 `E0355_SPIN_EVAL_ERROR`。
2. **编译期强检 `struct invariant`**：在 `const fn` / `const { ... }` 中构造带 `invariant` 子句的 `struct` 时（含配对 `.jni` 声明的 `invariant`），`ConstEval` 必须执行全部 `invariant` 断言，任一为假报 `E0355_SPIN_EVAL_ERROR`。
3. **跨模块装载 `.jn` 实现体**：编译期求值跨模块 `pub const fn` 时，从已装载依赖模块的配对 `.jn` 实现文件读取函数体；目标为无实现体的外部声明时失败关闭报 `E0355_SPIN_EVAL_ERROR`；模块内或跨模块常量初始化环报 `E0342_CYCLIC_TYPE_OR_CONST`。
4. **泛型 `const fn` 三条口径**：
   - 定义处按普通泛型与类型集约束逐候选规则（[`R03 §3.3`](./03_traits_and_generics.md)）检查，不对含未实例化 `T` 的返回类型过早拒斥可回填性；
   - `ConstEval` 仅在**具体调用点**代入具体类型 `T` 求值，并在代入后与回填出口处执行静态 + 动态可回填双重检验；
   - 泛型 `const fn` 体内 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 作普通表达式合法（具体调用点折叠、运行期走 `__td`），但体内写 `const { sizeof<T>() }` 或 `[sizeof<T>()]u8` 仍报 `E0340_INVALID_TYPE_QUERY_TARGET`。
5. **算术确定性与 `E0344` / `E0355` 诊断分界**：
   - 不经 `const fn` / `const { ... }` 的**直接标量常量表达式**（如 `const Z: i64 = 10 / 0`、类型实参 `Gn<(1 / 0)>` 或 `@spin if (1 / 0 == 0)`）发生除零、溢出或移位越界时继续报 **`E0344_NON_CONST_EXPR`**（[`R01 §1.4`](./01_declarations_expressions_and_control_flow.md)）；
   - 进入 **`const fn` 调用或 `const { ... }` 块求值**后，发生整数溢出、除零/取模除零、`MIN % -1`、移位越界、数组或切片下标越界、以及浮点 `clamp` 前置条件违例，一律报 **`E0355_SPIN_EVAL_ERROR`**；
   - 浮点 `f32`/`f64` 编译期运算将任意 NaN 规范化为静默正 NaN（`f64: 0x7ff8_0000_0000_0000` / `f32: 0x7fc0_0000`），非 NaN 结果（含 `-0.0`、`±Inf`、次正规数）跨后端比特级一致。

```jenny
const fn fib(n: i32) -> i32 {
    if n <= 1 {
        return n
    }
    return fib(n - 1) + fib(n - 2)
}

const LEN: isize = fib(6).as<isize>()

pub fn demo() -> i32 {
    val arr: [LEN]i32 = [8]i32 { fill: 1 }
    val c: i32 = const { fib(10) }
    return c + arr[0]
}
```

```jenny expect=E0344
// 直接标量常量表达式除零：不经 const fn / const {}，报 E0344
const DIRECT_DIV0: i64 = 10 / 0
```

```jenny expect=E0355
// 进入 const fn / const {} 求值期除零：报 E0355
const fn bad_div(a: i64, b: i64) -> i64 {
    return a / b
}

pub fn trigger() -> i64 {
    return const { bad_div(10, 0) }
}
```

---

## 4. `spin.*` 封闭目标与策略属性表

编译期只读命名空间 `spin` 提供 6 项封闭属性（字符串值类型为静态字面量 `literal`，整数位宽类型为 `usize`）：

| 属性 | 类型 | 封闭候选值集 | 单一真值源与优先级 |
| :--- | :--- | :--- | :--- |
| `spin.target_os` | `literal` | `{"linux", "macos", "windows", "wasi", "freebsd", "freestanding"}` | `--target-os=<v>` > `--target=<triple>` > 宿主平台 |
| `spin.target_arch` | `literal` | `{"x86_64", "x86", "aarch64", "arm", "riscv64", "wasm32"}` | `--target-arch=<v>` > `--target=<triple>` > 宿主架构（三元组中 `i386`/`i486`/`i586`/`i686`/`ia32` 归一为 `"x86"`，`arm`/`armv6`/`armv7*`/`thumbv*` 归一为 `"arm"`） |
| `spin.target_pointer_width` | `usize` | `{32, 64}` | 与 `--target-bits=<32\|64>` 共享唯一指针字长配置（`--target-bits` > `--target=<triple>` > 缺省 `64`） |
| `spin.target_endian` | `literal` | `{"little", "big"}` | `--target-endian=<v>` > `--target=<triple>` > 宿主端序 |
| `spin.profile` | `literal` | `{"debug", "release", "test"}` | `--build-profile=<v>` > `--release`（`"release"`）> `jenny test` 默认（`"test"`）> 默认（`"debug"`）；`jenny run --profile` 保留为 `jrt` 性能计数开关，二者不冲突 |
| `spin.gc_policy` | `literal` | `{"cyclic", "rc_only", "forbid"}` | 严格锁死为 [`R13 §11`](./13_gc_and_managed_heap.md) 三档；与 `gc_policy` 唯一解析函数同源（`--gc-policy` > 根包 `Tapestry.toml [build].gc_policy` > 缺省 `"cyclic"`） |

- **封闭集合严格校验**：将 `spin.target_os` / `spin.target_arch` / `spin.target_endian` / `spin.profile` / `spin.gc_policy` 与所属封闭集合之外的字符串字面量比较（例如 `spin.gc_policy == "tracing"` 或 `spin.target_os == "solaris"`），编译期直接报 `E0344_NON_CONST_EXPR`；
- **未知属性失败关闭**：访问上述 6 项之外的属性（如 `spin.unknown`）报 `E0344_NON_CONST_EXPR`；
- **未覆盖宿主/三元组失败关闭**：若宿主或 `--target=<triple>` 的某一段不在封闭值集内（例如 `mips`、`riscv32`、`solaris`），编译器**不得**静默映射为封闭集内的其他值；不含 `@spin` 的编译构建不受影响，仅当 `@spin if` 实际求值到该属性时失败关闭报 `E0344_NON_CONST_EXPR`；
- **`spin.feature(name: literal) -> bool`**：因当前 [`R05 §3.3`](./05_modules_blueprints_and_stdlib_surface.md) `Tapestry.toml` 尚未定义 `[features]` 节，在被求值侧调用 `spin.feature(...)` 统一报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`。

```jenny expect=E0344
pub fn bad_policy() -> i64 {
    val v: i64 = @spin if spin.gc_policy == "tracing" {
        1
    } else {
        2
    }
    return v
}
```

---

## 5. `@spin fn<T>` 无约束模板、`@spin for $k`、`@spin error` 与 `.spun/` 两阶段管线

### 5.1 模板声明边界、与普通泛型的正交分工与五步单向阶段模型

1. **允许与禁止位置**：
   - 允许在模块顶层自由函数与**固有 `impl` 方法**上声明 `[attrs] [pub|pkg] @spin fn name[<T, ...>](...) [-> ReturnSpec] {ContractClause} { ... }`（文法见 [`R14 附录 A`](./14_grammar_reference.md) `SpinFnDecl`）；
   - **严禁在 `trait` 声明与 `impl Trait for Type` 中声明 `@spin fn`**（虚表槽位需要固定函数指针，解析期报 `E0105`）；
   - **`.jni` 蓝图配对规则**（[`R05 §1`](./05_modules_blueprints_and_stdlib_surface.md)）：跨模块公开的 `pub @spin fn` 与包内 `pkg @spin fn` 须在 `.jni` `jenny_decl` 中声明**无函数体签名**（含可选 `requires`/`ensures` 契约，展开时自动织入 `.spun` 实例），配对 `.jn` 必须提供函数体（缺体报 `E0104`）；两侧 `@spin` 修饰符与签名须逐成分一致（不一致报 `E0114_BLUEPRINT_SIGNATURE_MISMATCH`）；`.jni` 蓝图任何围栏严禁写 `@spin fn` 函数体、`@spin for` 或 `@spin error`（报 `E0105_JNI_PARSE_ERROR`）。
2. **与普通泛型 `fn<T>` 的边界与禁止转发**：
   - 普通泛型函数 `fn<T>`（可无约束，但体内仅可使用已声明约束及 10 项闭合内建谓词 `@spin if T is <Pred>`）在定义处完成 100% 静态检查，不生成 `.spun/`；
   - `@spin fn<T>` 不要求预先写满 Trait 约束，体内允许使用 `T is ConcreteType`、`T is AnyTrait`、10 项内建谓词、`spin.*`、`const` 与 `$k` 条件、以及 `@spin for $k` 与 `@spin error("literal")`，在具体调用点或函数作值点（`val f: fn(A) -> B = tmpl`）代入具体类型后纺出标准 `.spun` 函数，再通过全部静态安全检查；
   - **禁止普通泛型转发未具体化形参**：在普通运行期泛型函数 `fn normal<U>(u: U)` 中严禁以未具体化的类型形参 `U`（或常量泛型参数 `N`）调用或取函数值 `@spin fn<T>`（报 `E0344_NON_CONST_EXPR`，提示将外层函数也声明为 `@spin fn`）。
3. **五步单向阶段模型（零重入保卫 `FlowImpl` 与 `EffectSummary`）**：
   - **第 1 步（词法与语法解析）**：全部分支（含平台死分支与 `@spin fn` 模板原体）均须通过词法与语法解析；用户源码仅允许 `$` + `Ident` 作为 `MetaIdent`（`@spin for` 绑定与表达式引用），禁止在普通标识符内书写 `$`（`E0105`）；含 `$` 的编译器保留标识符（`__jn_spin$`、`__jn_slot$`、`__jn_mod$`）仅在 `.spun` 内部解析模式下合法；
   - **第 2 步（平台裁剪与蓝图禁令）**：在 `resolveModule` 之前裁剪第一类静态/平台 `@spin if`，校验 `.jni` 蓝图禁令，并按需展开普通函数体内的常量区间 `@spin for` 与触发活分支 `@spin error`；
   - **第 3 步（主模块 `resolve` + `decl_check` 签名先行定型与定义处最低检查）**：`@spin fn` 按签名参与调用点与函数作值点类型推导（`instantiateSig`）；`ty_coverage` 跳过未展开模板原体；同步执行模板定义处最低检查（§5.3）；
   - **第 4 步（迭代纺出 `.spun/<caller>.spun.jn` 并二次解析定型）**：按调用点与函数作值点代入具体类型（含跨模块依赖 `.jn` 模板体），迭代展开嵌套 `@spin fn` 调用直至不动点；格式化输出 `.spun` 源码，在 `.spun` 解析模式下二次 `lex → parse → resolve → decl_check` 并重绑调用点与作值点（每个具体 AST 节点严格单次定型，满足 `E36`）；
   - **第 5 步（全模块统一安全验证与双后端生成）**：主模块与全部 `.spun` 具体实例函数共同进入 `buildBorrowCfg → checkOwnership`（产出精确 `FlowImpl` 拦截 `E0207` / `E0201`）→ `inferEffects`（拦截 `E0204`）→ `jrt` / C99 双后端，零安全豁免。

### 5.2 `$` 编译期元变量、`@spin for $k` 与防膨胀三重硬上限

1. **`$` 元变量与块作用域语义**：
   - `@spin for` 的迭代绑定必须以 `$` 开头（如 `@spin for $k in 0..4 { ... }` 或 `0..=3`）；写普通标识符漏 `$` 报 `E0105`；区间端点须为编译期整型常量（非常量或普通泛型 `const N` 报 `E0344_NON_CONST_EXPR`）；
   - 嵌套 `@spin for` 禁止声明同名 `$k` 遮蔽外层元变量（报 `E0316_NAME_SHADOWS_OUTER_NAME`）；`@spin for` 作用域之外出现悬空 `$ident` 报 `E0344_NON_CONST_EXPR`；
   - 允许在 `@spin fn` 体内及普通函数体内对编译期常量区间使用 `@spin for $k in lo..hi` / `lo..=hi`；
   - **每轮独立块作用域**：`@spin for` 的每一轮展开构成独立的词法块作用域（各轮内部 `val`/`var` 互不冲突），且每轮局部资源在本轮末尾按 LIFO 确定性析构（[`R08 §3`](./08_ownership_and_borrowing.md)）。
2. **禁止跨越或指向 `@spin for` 的 `break` / `continue`**：
   - 在 `@spin for` 体内严禁任何直接指向或跨越 `@spin for` 边界的 `break` / `continue`（含带 `:label` 标签跳出外层循环，违者报 `E0355_SPIN_EVAL_ERROR`，提示编译期过滤请改用 `@spin if`、提前退出函数请改用 `return`）；
   - 完整嵌套在 `@spin for` 内部的独立运行期 `while` / `for` 循环自身内部的无标签 `break` / `continue` 合法放行。
3. **防膨胀三重硬上限（超限立即中止报 `E0355_SPIN_EVAL_ERROR` 并输出膨胀链）**：
   - 模板实例化链最大深度 **`MAX_SPIN_INST_DEPTH = 32`**；
   - 单次 `@spin for` 最大展开迭代数 **`MAX_SPIN_UNROLL = 256`**；
   - 单模块 `.spun` 最大实例函数数 **`MAX_SPUN_INSTANCES_PER_MOD = 1_024`**，单文件产出上限 **`65_536`** 个 Token。

### 5.3 定义处最低检查、跨模块可见性守恒与实例化链接规则

1. **模板定义处最低检查**：
   - **名字解析**：定义处对 `@spin fn` 模板体执行名字解析（类型形参 `T` 视为不透明），自由名字按**模板定义所在模块**作用域解析绑定，未声明名字在定义处即报 `E0347_UNDECLARED_NAME`；
   - **不含 `T` 的语句与表达式定型**：不依赖类型形参 `T` 与 `$k` 的独立语句/表达式在定义处照常执行类型检查；
   - **未实例化 `pub @spin fn` 警告**：`jenny check` 在整个包（含同包其他模块及配对 `.jni` `jenny_test`）范围内检查是否存在从未被实例化的 `pub @spin fn`，无任何实例时发 `W0309_UNINSTANTIATED_PUB_SPIN_FN`（`@safe` 不可消），提示补充测试实例；当包内存在因解析失败、静态错误或门禁中断而无法统计实例的模块时不误发 `W0309`。
2. **跨模块可见性双向守恒**：
   - **定义处自包含预检与实例化后精确复查（`E0521_SPIN_TEMPLATE_PRIVATE_REF`，两阶段口径，2026-12-16 裁定 R5=A）**：`pub @spin fn` 禁止引用可见性低于 `pub` 的本模块项（私有或 `pkg` 函数/方法/算符/关联函数/关联常量/类型/常量/静态量），`pkg @spin fn` 禁止引用本模块私有项；私有 `@spin fn` 仅限本模块实例化，可自由引用本模块私有项。
     - **定义处阶段**：对本模块顶层项、目标 `impl` 可唯一确定或全候选可见性均不足的固有 `impl` 成员（含裸类型头静态关联调用 `Box.ps(...)` 在所有候选固有 `impl` 均不可见时），在模板定义处直接报 `E0521_SPIN_TEMPLATE_PRIVATE_REF`；当裸类型头或依赖 `T` 的成员调用在定义处存在公私候选并存而无法唯一判定时，定义处放行至实例化后复查；
     - **实例化后复查阶段**：`.spun` 展开体（携带原始模板有效可见性 `pub`/`pkg`）完成全量定型后，对体内所有已定型指向模板定义模块成员的调用节点（含普通函数/方法、静态关联函数、嵌套 `@spin fn` 实例及 `@operator` 算符重载），凡目标声明可见性低于模板有效可见性一律报 `E0521_SPIN_TEMPLATE_PRIVATE_REF`。
   - **实参成员可见性守恒（`E0519_FIELD_NOT_VISIBLE`）**：跨模块模板体虽纺入调用方 `.spun/<caller>.spun.jn`，但模板体来源节点对结构体字段的访问一律按**模板定义所在模块**核验可见性（外部模板不得越权读取调用方结构体的模块私有字段）。
3. **实例身份、确定性排序、链接属性与函数值语义**：
   - 实例符号名由 `(模板定义模块 PkgModKey, 固有宿主类型键, 模板名, 规范类型实参元组)` 经严格单射算法确定性生成；
   - 每个调用方模块各自生成本模块用到的 `.spun` 实例，在 C99 后端统一发射为 **`static` 内部链接函数**（不进入 `<mod>.h` 防火墙，多模块/多包同时实例化同一 `(模板, 类型)` 时 C 链接零重定义冲突）；
   - 将 `@spin fn` 取为函数值时，不承诺不同模块取得的同类型实例具有相同函数指针身份（Jenny 函数值不提供 `==` 比较）；跨模块去重留作 L2 优化目标。

### 5.4 `.spun/` 产物生命周期、`CacheKey` 与三段式诊断回指

1. **纯编译产物生命周期**：
   - `.spun/` 属只读编译产物，列入 `.gitignore`，不入版本库，禁止人为修改；
   - 无模式 II 实例的模块不创建 `.spun/<mod>.spun.jn`；模块内多实例按 `(template_decl_order, CanonicalTypeKey_lex_order)` 确定性排序输出；
   - 文件首行固定写入 `// @generated by jenny @spin — DO NOT EDIT`；落盘模式按内容 SHA-256 与 `CacheKey` 校验，缺失或不符（含手改）时原子覆盖重写；模块不再产生 `.spun` 实例时自动删除陈旧文件；
   - **`CacheKey` 组成**：`SHA256(compiler_version, target_triple_and_ptr_bits, effective_gc_policy, spin_profile, template_ast_hashes, transitive_const_fn_hashes, canonical_type_args_keys)`（显式纳入根包有效 `gc_policy` 与 `spin.profile`，与 [`R13 §11`](./13_gc_and_managed_heap.md) 缓存口径一致）。
2. **三段式诊断回指**：
   - 二阶段检查器对 `.spun` 实例报出的任何诊断，在文本输出与 `--ai-json`（`related` 数组）中同时提供三处位置：① 主位置（`.spun/<mod>.spun.jn:<line>:<col>`，含该展开行文本）；② 关联位置 1（模板源位置 `<template>.jn:<line>:<col>`，精确到对应嵌套语句）；③ 关联位置 2（实例化调用点 `<caller>.jn:<line>:<col>` 及具体类型实参绑定表）；
   - `@spin error("literal")` 触发的 `E0356_SPIN_USER_ERROR` 在展开中止、尚未生成 `.spun` 行前即报出：在 `@spin fn` 实例化中以调用点为主位置，并在 `related` 中回指触发的 `@spin error` 语句位置与 `@spin fn` 模板声明（含类型实参绑定）；在普通函数的选中静态 `@spin if` 分支中以 `@spin error` 语句本身为主位置。

### 5.5 共享元编程底座五项统一契约

以下五项契约由 `.spun/` 两阶段管线统一提供，供无约束模板、编译期反射与用户变参包共用：

1. **自由名字定义处绑定与绝对限定打印**：模板体内非 `$`、非依赖类型形参 `T` 的自由名字按模板定义模块作用域绑定，落盘 `.spun` 时打印为不依赖调用方 `import` 的编译器内部绝对限定路径（`__jn_mod$<enc>.<name>`），绝不被调用方同名声明截获；跨模块模板中与调用方顶层声明冲突的局部/形参名经一致性 α 重命名避免误报 `E0316`；
2. **`W0203` 模板源层判定与展开豁免**：模板体内对类型依赖 `T` 或 `$k` 位置书写的 `own`（如 `own x`），展开代入具体 `TrivialCopy` / 视图类型时保持按值复制语义并豁免 `W0203_REDUNDANT_OWN` 告警；模板源层对具体非 `T` 标量写的冗余 `own` 照常告警；
3. **严格单射编码与 `.spun` 专用 `$` 保留前缀**：实例名与内部暂存前缀（`__jn_spin$`、`__jn_slot$`、`__jn_mod$`）采用含 `$` 的严格单射可逆编码（`A_B` 与 `(A, B)` 及 0 元空包绝不撞名），含 `$` 标识符仅在 `.spun` 内部解析模式下合法，用户源码中写出报 `E0105`；`.spun` 内部意外重名作为编译器内部错误中止；
4. **`SpinIterable` 统一“迭代源 × 绑定位”表**：

| 迭代源 | 当前状态 | 单绑定 `@spin for $x in ...` | 双绑定 `@spin for $a, $b in ...` |
| :--- | :---: | :--- | :--- |
| `lo..hi` / `lo..=hi` | **现行** | `$i`（`isize` 常量） | 禁止（`E0105`） |
| `fields_of<T>()` / `variants_of<E>()` | 后置 | `$f` / `$v`（元符号） | 禁止（`E0105`） |
| `fields_of(expr)` | 后置 | `$v`（静态字段位置） | `$f, $v`（元符号, 字段位置） |
| `pack(args)` / `pack(t)` | 后置 | `$a`（形参/分量位置） | `$i, $a`（`isize` 下标, 位置） |
| `pack_types<...T>()` | 后置 | `$ty`（具体类型占位） | `$i, $ty`（`isize` 下标, 类型占位） |

5. **编译期主动报错语句 `@spin error("literal")`**：
   - 文法：`SpinErrorStmt = "@spin" , "error" , "(" , StringLit , ")" ;`（须为普通双引号字符串字面量，反引号串或非常量表达式报 `E0105`）；
   - 仅在选中存活分支命中时中止展开并发 **`E0356_SPIN_USER_ERROR`**（附三段式回指与字面量原因）；未选中 `@spin if` 死分支静默裁剪；普通（非 `@spin`）函数内仅允许置于静态 `@spin if` 选中分支（置于模式 I 泛型 `T is <Pred>` 分支中因双分支全检将在定义处触发 `E0356` 并提示条件拒绝实例化须使用 `@spin fn`）。

```jenny
@spin fn sum4_or_zero<T>(arr: [4]T) -> i32 {
    @spin if T is i32 {
        var total: i32 = 0
        @spin for $i in 0..4 {
            val item: i32 = arr[$i]
            total = total + item
        }
        return total
    } else {
        return 0
    }
}

pub fn run_tpl() -> i32 {
    val a: [4]i32 = [10, 20, 30, 40]
    val b: [4]bool = [true, false, true, false]
    return sum4_or_zero(a) + sum4_or_zero(b)
}
```

```jenny expect=E0356
@spin fn only_i64<T>(x: T) -> i64 {
    @spin if T is i64 {
        return x
    } else {
        @spin error("only_i64 requires i64")
    }
}

pub fn trigger_err() -> i64 {
    return only_i64(true)
}
```

---

## 6. 后续演进与当前 `E0109` 门禁边界

以下后置扩展能力在规范中已预留接口或边界，当前由前端门禁或裁剪期拦截报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`（`@spin dsl` 报 `E0105`），不得静默放行或触发内部异常：

1. **`spin.feature(...)`、`@spin if` 条件内 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 以及预解析期跨模块常量/函数**：当前在被求值侧报 `E0109`；
2. **编译期反射（`fields_of` / `variants_of` / `@meta`）与用户变参包展开（`<...T>` / `pack(...)`）**：复用 §5 `.spun/` 两阶段底座，待对应扩展落地后开放；
3. **`@spin dsl`**：不在当前版本范围内，解析期报 `E0105`。

```jenny expect=E0109
pub fn gated_feature() -> i64 {
    val x: i64 = @spin if spin.feature("simd") {
        1
    } else {
        0
    }
    return x
}
```
