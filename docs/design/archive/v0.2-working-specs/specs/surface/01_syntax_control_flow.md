# MVP 规范 · surface/01：词法、控制流与闭包（Syntax, Control Flow & Closures）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L1 语义表面层（允许跟随实现迭代，迭代后回填规范；安全公理一律引用 core/ 卷）
> **验证状态**：誊写自旧卷已过推演部分 + GAP 修复重写；待 M0 准出
> **旧卷出处**：`archive/v2.0/specs/03_syntax_and_control_flow.md` 全卷
> **GAP 修复**：S2-PATCH-7（EBNF 产生式补全，落地为附录 A）
> **F 批次修订**（2026-10-22）：F5（§4.3 闭包谓词两分同步句）；方案见 [`../../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)
> **MVP 边界**：闭包仅栈轨道 `fn[...]`（`heap fn`/`gc fn`/own 捕获 deferred）；无 `.await`；无 `dyn`。安全公理（E0201/E0202/E0211/E0212/E0205 等）的判定规则在 core/ 卷，本卷只给语法形态。

---

## 1. 词法与声明

### 1.1 `val` / `var` 与类型推导

- `val`：不可变绑定（默认推荐）；`var`：可变绑定。废除 `const`/`let`；
- **声明处类型可见**（2026-10-25 表面统一 S5，[next/00 §2.1](../next/00_syntax_and_control_flow.md)）：`val` / `var` 的类型须在声明行可见——写标注，或初始化式是名义构造（`val p = Point { x: 1, y: 2 }`、`val n = i64 { 0 }`）；`val count = 0` 不合法，写 `val count: i64 = 0`；表达式字面量先按上下文约束定型，仍无约束的数值字面量取自然型 `i64` / `f64`（[core/01 §1.1](../core/01_types.md)，`G-41`）；**函数签名、方法签名、结构体字段禁止省略类型**（100% 上下文局部性）。

### 1.2 分号省略与续行

- 语句以换行自然结束；单行多语句才用 `;`；
- 续行规则：行尾为二元运算符 / `|>` / 逗号 / 未闭合括号，或下一行以 `.` / `|>` 开头时，词法上视为同一语句延续。

### 1.3 运算符正交

- **废除三元运算符 `c ? a : b`**：`?` 专属于可空后缀 `T?` 与传播后缀 `expr?`；条件取值用 `if` 值表达式（§2.2）；
- **废除自增自减 `++i` / `i++`**：修改变量只能写独立语句 `i += 1`；
- 优先级表以真值源 [next/00 §1.5](../next/00_syntax_and_control_flow.md) 为准（2026-10-25 回填，审计 🔴-2；全语言 14 级算符的四类语义与 `@operator` 可重载边界见 [next/01 §1.2](../next/01_traits_and_generics.md)，本卷不再另列分级）。MVP 涉及的部分（高 → 低）：后缀（`()` / `[]` / `.` / `?.` / `?`）→ 一元前缀（`!` / `-` / `own`）→ `*` `/` `%` → `+` `-` → 比较与模式测试（`==` `!=` `<` `<=` `>` `>=` `is` 同级、无结合）→ `&&` → `||` → `??` → `|>` → 赋值（仅语句）。

## 2. 函数与表达式

### 2.1 具名函数显式 `return`

返回类型非 `void` 的具名函数与多行闭包，所有控制流出口必须显式 `return expr`（杜绝"少写分号变成返回值"陷阱）。出口是否"显式 `return`"按语法级终止性判定（S1-6，2026-10-29）：

1. **原子终止语句**：`return expr`、`raise expr`、`break`、`continue`、返回 `never` 的调用、handler 块终止的 `?:`/`catch` 语句表达式；
2. **块终止**：块内含终止语句，或块尾语句本身终止；
3. **分支终止**：`if-else` 两分支都终止才终止；穷尽 `match` 全部分支终止才终止（`guard` 自身不终止后续语句）；
4. **循环**：`while true { B }` 当 `B` 不含指向本循环的 `break` 时终止；其余 `while`/`for` 不终止；
5. **透明块**：`mask`、`uncheck`、`rcheck` 透传内块终止性；
6. **`iter fn` 豁免**：`iter fn` 自然落出 = 迭代结束，不要求显式 `return`。

### 2.2 `if` / `match` 是一等值表达式

```jenny
pub fn clamp_score(raw: i32) -> i32 {
    val normalized: i32 = if raw < 0 { 0 } else if raw > 100 { 100 } else { raw }
    return normalized
}
```

### 2.3 具名参数与默认参数

- 调用处可携带形参名标签：`resample(frame, ratio: 0.5, high_quality: true)`；
- **强制具名**：实参为裸布尔字面量（`true`/`false`）或跳过前方默认参数时，必须书写参数名标签；
- 默认参数在声明处给出（`fn f(x: i64, retries: i64 = 3)`），调用处可省略尾部默认参数。

## 3. 控制流

### 3.1 循环原语：`for .. in` 与 `while`

废除三段式 `for`、`do-while`、`loop` 关键字：

1. **区间迭代**：`for i in 0..n`（左闭右开）、`for i in 0..=n`（闭区间）；
2. **容器遍历**：`for item in c`（借用绑定，冻结公理见 core/02 §4.4）、`for own item in own c`（消费式遍历，core/02 §4.5）、`for i, item in c.enumerate()`——借用遍历 `for ... in c` 在类型层按内建 `iter fn` 协议脱糖为 `for ... in c.iterate()`，带序号遍历等价 `for i, x in c.enumerate()`（P-23 §2.2，`next/10` 表 4 形态列登记 `iter` 的宿主才支持显式调用写法）；
3. **条件循环**：`while cond { ... }`；无限循环统一写 `while true { ... }`（编译器静态识别，享有与专用 `loop` 等同的到达性分析）；
4. **标签跳转**：`break :outer` / `continue :outer`。

### 3.2 不设 `defer`

一切资源清理 100% 收口于 `fn drop(own self)` 的 RAII 级联析构（core/02 §3.2）——同一语义只保留一种写法，且避免 `defer` 在循环体内的误用陷阱。

### 3.3 模式测试与提前返回

- `if x is E.A(v) { ... }` / `guard x is E.A(v) else { ... }`：解构绑定 `v` 的所有权语义（借用绑定 / `own` 消费绑定）见 core/02 §4.6；
- `match` 必须**穷尽**（编译期检查，缺分支报错）；禁止 `if let` 旧语法；
- `guard cond else { ... }`：`else` 块必须以 `return`/`break`/`continue`/`raise` 发散（`never` 收口）。

## 4. 闭包（MVP：仅栈轨道 `fn[...]`）

### 4.1 零隐式捕获铁律（`E0212`）

- 闭包统一用 `fn` 关键字（避免 Rust `|x|` 与 `|`/`||`/`|>` 冲突）；
- **未写 `[...]` 的闭包强制零捕获**：引用外层变量而未声明即报 `E0212`，fix_recipe 提示补齐 `fn[k](...)`；
- MVP 支持的三种捕获（`[own p]` 随 `heap fn` deferred）：

| 捕获语法 | 语义 | 外层变量状态 |
| :--- | :--- | :--- |
| `fn[v](...)` | 只读借用捕获 | `v` 在闭包存活期锁定为借用（绑定语义 core/02 §4.6） |
| `fn[mut w](...)` | 可变借用捕获 | 要求 `var w` 且 `σ(w) = Alive`，闭包存活期独占锁定 |
| `fn[copy k](...)` / `fn[copy alias = expr](...)` | 按值拷贝捕获（要求 `TrivialCopy` ∨ `SharedValue`） | 与外层彻底解耦，不构成借用绑定 |

### 4.2 嵌套闭包三公理（MVP 子集）

1. **逐层显式接力**：内层闭包只能捕获直接外层作用域已有的变量；需要更外层变量时，中间层必须在自己的 `[...]` 中接力；
2. **权限单调递减**：内层捕获权限不得高于外层所持（`[v]`/`[copy v]` 之内不能再 `[mut v]`，违者 `E0106`）；`[mut v]` 的内层 `[mut v]` 构成栈上重借用，内层存活期冻结外层直接访问；
3. **字段初始化器**：方法内捕获 `self` 的字段用 `[copy limit = self.limit]` 显式别名，不冻结整个 `self`。

（旧卷公理三"`[own p]` 宿主绑定"随 `heap fn` deferred，回归时加回。）

### 4.3 栈闭包禁逃逸（`E0205`）与接收方签名

- 含借用捕获的闭包是栈绑定视图（`IsView` 为真），服从 core/03 全部视图公理：不得 `return`、不得存入容器、不得赋给比源长寿的绑定；**类型层 `fn(A) -> B` 一律视为可能含借用捕获（零捕获豁免只在构造点判定）；任何 `fn(A) -> B` 形参只覆盖本次调用，被调方不得 `return`/存入（2026-10-22 F5 修订，细则见 core/03 §1.1）**；
- **接收方签名永远不写 `[...]`**：`fn(A) -> B` 是类型擦除的函数接口类型，物理为 16B 胖指针 `{ env, call }`；捕获清单只是值构造语法，不污染签名。

```jenny
pub fn for_each_item(xs: []i64, action: fn(i64) -> void) -> void {
    for i in 0..xs.len() { action(xs[i]) }
}

pub fn sum_filtered(xs: []i64, min_val: i64) -> i64 {
    var total: i64 = 0
    for_each_item(xs, fn[min_val, mut total](x: i64) -> void {
        if x >= min_val { total += x }
    })
    return total
}
```

## 5. 管道操作符 `|>`

左结合，将嵌套调用转为从左到右的数据流：

1. **第一参数注入**：`x |> foo()` ⟹ `foo(x)`；`x |> bar(a, b)` ⟹ `bar(x, a, b)`；
2. **`_` 占位符**：`x |> write_to(stream, _, timeout)` ⟹ `write_to(stream, x, timeout)`；每个 `|>` 右侧最多一个 `_`（左侧只求值一次）。

```jenny fragment
val report = raw_text
    |> trim()
    |> split('\n')
    |> map(fn(line) => parse_entry(line))
    |> filter(fn(entry) => entry.is_active)
```

（`fn(x) => expr` 为单行闭包简写，等价于 `fn(x) -> T { return expr }`。）

---

## 附录 A：文法

本卷不再维护产生式。全部产生式（含 MVP 子集）以 [next/00 附录 A](../next/00_syntax_and_control_flow.md) 为单一真值源，MVP 范围由产生式级 `tier` 标注区分（2026-10-25 删除原“EBNF 产生式补全”副本，审计 🟠-8；原副本的 `ClosureLit` / `NullCoalesce` 等名字与真值源不一致，并残留旧记号）。

## 附录 B：deferred 特性衔接承诺

- **显式顶层解引用 `*e`**（2026-11-18 P-28 落地，next/00 §1.5 第 2 级前缀，规则见 core/02 §2.3.1）：`foo(*p)` 只读借出、`mut *p` 可变借出、`own *p` 消费式拆盒、`*p = v` 原位覆写（`heap T` 与 `borrow T` / `borrow(mut) T`）；`p.f` / `p.m()` 的后缀穿透不变，不写 `*` 的 `heap T → T` 仍是 `E0216`；
- **`heap fn` / `gc fn` 堆闭包**：回归时恢复 `[own p]` 捕获、旧卷公理三（宿主绑定律）与 24B/16B 胖指针 ABI 行；
- **`.await`**：随并发章节回归，届时补 `AwaitExpr` 产生式；
- **`while true` 的 MIR 等价性**：L2 性能主张，实测回填。
