# 第 19 章：编译期求值与 `@spin` 元编程（Comptime & `@spin` Metaprogramming）

> **短代号**：`R19` ｜ **所属篇**：第四篇 · 机读真值源与元编程专章 ｜ **成熟度**：现行（适用版本：`v0.3`；第一类静态/平台 `@spin if` 与第二类普通泛型 10 项闭合内建谓词 `@spin if T is <Pred>` 已落地，后续切片能力按 §4 受 `E0109` 门禁）
> **定位**：编译期条件裁剪（`@spin if`）、编译期目标与策略查询（`spin.*`）、编译期纯常量求值（`const fn` / `const { ... }`）以及受控两阶段 `.spun/` 纺纱管线的权威正文。
> **引用纪律**：本章为编译期求值与 `@spin` 的权威正文；文法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性与保留名见 [`R16`](./16_attributes_registry.md)，模块蓝图配对与 `.jni` 边界见 [`R05`](./05_modules_blueprints_and_stdlib_surface.md)，泛型与特征谓词见 [`R03`](./03_traits_and_generics.md)，托管堆 `gc_policy` 见 [`R13 §11`](./13_gc_and_managed_heap.md)。

---

## 1. 概念正交与能力分层

Spinning Jenny 将“编译期纯值计算”与“编译期代码裁剪 / 纺纱”正交切分，并彻底废除原 `@spin expr { ... }`（解析期报 `E0105` 并提示改用 `const { ... }`）以及任何图灵完备外部构建脚本（[`R05 §3.3`](./05_modules_blueprints_and_stdlib_surface.md)）：

| 场景类别 | 唯一机制 | 当前状态 | 说明 |
| :--- | :--- | :---: | :--- |
| **1. 跨平台与构建配置裁剪** | 第一类静态/平台 `@spin if`（顶层声明位 + 语句/表达式位）与 `spin.*` | **现行（已落地）** | 名字解析前静态求值与裁剪，零新增运行期节点，不生成 `.spun/` |
| **2. 普通泛型底层内存特征分流** | 普通 `fn<T>` 内第二类 `@spin if T is <10 项闭合内建谓词>` | **现行（已落地）** | 普通泛型函数可无约束，但体内仅可使用已声明约束及 10 项闭合内建谓词分流；定义处双分支全检，分支内所有权精化，双后端等价（`JnTypeDict.pred_mask` / 单态化死分支消除） |
| **3. 编译期纯值计算与静态表** | `const fn` 与内联 `const { ... }` | **门禁中（`E0109`）** | 取代已退役的 `@spin expr`；产出可回填常量，双栖执行且支持 `jrt` 差分 |
| **4. 无约束异构模板与循环展开** | `@spin fn<T>`、`@spin for $k in ...`、`@spin error("...")` 与 `.spun/` | **门禁中（`E0109`）** | 两阶段白盒落盘 `.spun/<mod>.spun.jn` 后走完整静态检查；`@spin for` 每轮为独立块作用域、本轮末尾按 LIFO 确定性析构 |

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
   - 本模块无条件顶层 `const`（含配对 `.jni` 顶层 `const` 及顺序前序顶层 `@spin if` 展出的 `const`）与内建标量常量（如 `usize.BITS`、`i32.MAX`）；循环引用报 `E0342_CYCLIC_TYPE_OR_CONST`；
   - 运算符：`!`、`&&`、`||`、`==`、`!=`、`<`、`<=`、`>`、`>=`、整型算术与位运算（`+` `-` `*` `/` `%` `&` `|` `^` `<<` `>>`、一元 `-`/`~`）及分组括号 `(...)`。
2. **布尔短路部分求值**：
   - `&&` 与 `||` 严格先求值左侧：`false && <rhs>` 直接折为 `false`，`true || <rhs>` 直接折为 `true`，**不求值**右侧 `<rhs>`（右侧允许包含本切片受 `E0109` 门禁的条件原子或非本平台属性，仍须文法合法）；
   - 未短路时求值右侧，且要求两侧与整个条件最终均为 `bool`，非 `bool` 条件或运算数类型不匹配报 `E0345_TYPE_MISMATCH`。
3. **诊断分工**：
   - **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**：被求值侧命中规范允许但当前版本尚未开放的条件原子——`spin.feature(...)`、`sizeof<T>()` / `alignof<T>()` / `typeid<T>()`、`const fn` 调用、以及跨模块导入常量；
   - **`E0344_NON_CONST_EXPR`**：引用运行期局部变量或形参（包括遮蔽同名模块 `const` 的全部局部绑定：函数形参含 `self`、`val`/`var`/模式解构、`match` 臂、`if is`、`guard is`、`for`、`catch` 绑定与闭包形参/捕获）、调用非 `const` 运行期函数、访问未知 `spin.<unknown>` 属性、与 `spin.*` 封闭候选集外字符串字面量比较、在未覆盖宿主/三元组上求值 `spin.target_os`/`spin.target_arch`/`spin.target_endian`、或整型求值溢出/除零/移位越界；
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

## 3. `spin.*` 封闭目标与策略属性表

编译期只读命名空间 `spin` 提供 6 项封闭属性（字符串值类型为静态字面量 `literal`，整数位宽类型为 `usize`）：

| 属性 | 类型 | 封闭候选值集 | 单一真值源与优先级 |
| :--- | :--- | :--- | :--- |
| `spin.target_os` | `literal` | `{"linux", "macos", "windows", "wasi", "freestanding"}` | `--target-os=<v>` > `--target=<triple>` > 宿主平台 |
| `spin.target_arch` | `literal` | `{"x86_64", "aarch64", "riscv64", "wasm32"}` | `--target-arch=<v>` > `--target=<triple>` > 宿主架构 |
| `spin.target_pointer_width` | `usize` | `{32, 64}` | 与 `--target-bits=<32\|64>` 共享唯一指针字长配置（`--target-bits` > `--target=<triple>` > 缺省 `64`） |
| `spin.target_endian` | `literal` | `{"little", "big"}` | `--target-endian=<v>` > `--target=<triple>` > 宿主端序 |
| `spin.profile` | `literal` | `{"debug", "release", "test"}` | `--build-profile=<v>` > `--release`（`"release"`）> `jenny test` 默认（`"test"`）> 默认（`"debug"`）；`jenny run --profile` 保留为 `jrt` 性能计数开关，二者不冲突 |
| `spin.gc_policy` | `literal` | `{"cyclic", "rc_only", "forbid"}` | 严格锁死为 [`R13 §11`](./13_gc_and_managed_heap.md) 三档；与 `gc_policy` 唯一解析函数同源（`--gc-policy` > 根包 `Tapestry.toml [build].gc_policy` > 缺省 `"cyclic"`） |

- **封闭集合严格校验**：将 `spin.target_os` / `spin.target_arch` / `spin.target_endian` / `spin.profile` / `spin.gc_policy` 与所属封闭集合之外的字符串字面量比较（例如 `spin.gc_policy == "tracing"` 或 `spin.target_os == "solaris"`），编译期直接报 `E0344_NON_CONST_EXPR`；
- **未知属性失败关闭**：访问上述 6 项之外的属性（如 `spin.unknown`）报 `E0344_NON_CONST_EXPR`；
- **未覆盖宿主/三元组失败关闭**：若宿主或 `--target=<triple>` 的某一段不在封闭值集内（例如 `i686`、`armv7`、`freebsd`），编译器**不得**静默映射为封闭集内的其他值；不含 `@spin` 的编译构建不受影响，仅当 `@spin if` 实际求值到该属性时失败关闭报 `E0344_NON_CONST_EXPR`；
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

## 4. 后续演进与当前 `E0109` 门禁边界

以下能力已在文法或设计中界定边界，当前统一由前端门禁或裁剪期拦截报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`，不得静默放行或触发内部异常：

1. **`const fn` 与 `const { ... }`**：纯确定性编译期函数与内联常量求值块（取代已退役的 `@spin expr`）；当前受 `E0109` 门禁；
2. **`@spin fn` / `@spin fn<T>`、`@spin for` 与 `.spun/` 两阶段管线**：无约束模板函数与编译期循环展开；当前 `@spin fn`（保留 `pub`/`pkg` 可见性）与 `@spin for` 受 `E0109` 门禁，元变量前缀 `$` 当前由词法器报 `E0105`；
3. **`spin.feature(...)` 与 `@spin if` 条件内 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()`**：当前在被求值侧报 `E0109`；
4. **`@spin dsl`**：不在当前版本范围内，解析期报 `E0105`。

```jenny expect=E0109
pub const fn add_c(a: i64, b: i64) -> i64 {
    return a + b
}
```
