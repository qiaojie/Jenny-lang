# Jenny 语言规范 —— 模块三：词法、正交语法与控制流 (Lexical Structure, Canonical Syntax & Control Flow)

> **状态**：已定稿 (v2.0-spec)  
> **核心公理**：正交无歧义语法（Canonical & Orthogonal Syntax）—— 严格遵循上下文无关文法（CFG），同一种逻辑语义在语言中**有且仅有一种标准写法**，最大化人类可读性与 AI 生成准确率。

---

## 1. 词法结构与正交声明规范 (Lexical & Declaration Rules)

### 1.1 变量绑定：`val` 与 `var`
Jenny 强制在声明变量时显式区分可变性，废除 `const` / `let` 的重叠概念：
* **`val`（不可变绑定，默认推荐）**：绑定后不可重新指向其他值或修改其栈内字段；对于 `*T`，不可修改其指向的对象。
* **`var`（可变绑定）**：允许重新赋值或通过 `mut` 参数/方法接收者修改内部状态。
* **局部类型推导与签名强制显式**：
  * 函数体内部的局部变量支持双向类型推导（如 `val count = 0` 默认为 `i32` 或根据下文推导）。
  * **函数、方法与结构体字段签名禁止省略类型**，保证 100% 的上下文局部性（Locality）。

### 1.2 分号省略与换行续行规则 (Automatic Semicolon Insertion)
* **默认无分号**：语句以换行符（`\n`）自然结束；单行书写多条语句时才需用 `;` 分隔。
* **无歧义多行续行规则**：当一行以**二元运算符**（如 `+`、`&&`）、**管道符**（`|>`）、**逗号**（`,`）或**未闭合括号**（`(`、`[`、`{`）结尾，或下一行以 `.`（链式方法调用）或 `|>` 开头时，词法分析器自动将其视为同一语句的延续。

### 1.3 运算符优先级与无冲突设计
* **彻底废除 C 风格三元运算符 `cond ? a : b`**：从而将问号 `?` 100% 释放给可空类型后缀 `T?` 与错误传播后缀 `expr?`，词法分析零歧义。
* **彻底废除 C 风格前置/后置自增 `++i` / `i++`**：修改变量只能作为独立语句写 `i += 1`，杜绝表达式求值顺序未定义行为。

---

## 2. 函数、块表达式与返回规则 (Functions & Expressions)

### 2.1 具名函数必须显式 `return`
为了消除 Rust 中“少写一个分号就意外变成返回值”的心智陷阱：
* 任何返回类型非 `void` 的具名函数（`fn`）与多行闭包，其所有控制流出口**必须显式书写 `return expr`**。

### 2.2 `if / else` 与 `match` 作为一等值表达式
虽然具名函数体强制显式 `return`，但 `if / else` 和 `match` 本身可作为值表达式直接参与赋值或 `return`，完美替代三元运算符：

```jenny
pub fn clamp_score(raw: i32) -> i32 {
    // if/else 直接作为值表达式求值，清晰且无 ? : 符号冲突
    val normalized = if raw < 0 {
        0
    } else if raw > 100 {
        100
    } else {
        raw
    }
    return normalized
}
```

### 2.3 调用处具名参数与默认参数 (Named & Default Arguments)
为了消除人类阅读代码时的“魔法布尔值/魔法数字（如 `foo(buf, true, false, 4)`）”困惑，并防止 AI 在生成多参数调用时搞混相同类型参数的顺序：
* **原生支持调用处具名参数 `param_name: expr`**：在调用任何函数或方法时，均可携带形参名标签（如 `resample(frame, ratio: 0.5, high_quality: true)`）。
* **布尔字面量与默认参数强制具名规则**：当实参为裸布尔字面量（`true`/`false`）或跳过前方可选默认参数时，编译器推荐/要求显式书写参数名标签，确保调用意图 100% 自解释。

---

## 3. 正交控制流与 RAII 资源收口 (Orthogonal Control Flow)

### 3.1 唯一标准循环原语：`for .. in` 与 `while`
Jenny 废除传统的三段式 `for (init; cond; step)`、`do-while` 以及冗余的 `loop` 关键字，仅保留两种正交循环：

1. **序列与区间迭代 `for`**：
   * 左闭右开区间：`for i in 0..n { ... }`
   * 闭区间：`for i in 0..=n { ... }`
   * 容器/生成器解构遍历：`for idx, item in list.enumerate() { ... }`
2. **条件与无限循环 `while`**：
   * 条件循环：`while queue.is_not_empty() { ... }`
   * 无限循环：统一标准写法为 **`while true { ... }`**（编译器静态识别 `while true` 为无条件循环，在控制流图 MIR 中享受与专用 `loop` 完全相同的到达性分析与 `never` 类型推导）。
   * 支持带标签的嵌套跳出：`break :outer` 与 `continue :outer`。

### 3.2 为什么不设 `defer`：100% 收口于 `drop(own self)` 与 `@scoped`
遵循“同一种语义有且仅有一种标准写法”的公理，Jenny **不引入 `defer` 语句**：
* 若同时存在 `drop(own self)`（RAII）与 `defer`，人类与 AI 在管理 C 指针、文件或锁时将面临两种机制混用的割裂感，且 `defer` 容易在循环体内被误写为函数退出才执行。
* 在 Jenny 中，**一切资源清理（包括原生堆 `*T`、C 语言句柄、互斥锁守卫）100% 统一通过结构体的 `fn drop(own self)` 与 `@scoped` 线性作用域生命周期自动触发**。

---

## 4. 闭包（Closures）：100% 显式捕获、多级嵌套法则与三轨胖指针解耦

传统编程语言（C++、Rust、Go、JS）的 Lambda 普遍采用**隐式变量捕获（Implicit Capture）**，导致三大顽疾：（1）Go/JS 顺手引用局部变量导致整个外层对象意外逃逸到 GC 堆；（2）Rust 根据闭包体内部代码隐式猜测 `&T`/`&mut T`/`Move` 捕获，引发难以排查的借用冲突和 `Fn`/`FnMut`/`FnOnce` 签名分裂；（3）C++ `[&]` 隐式引用逃逸直接导致悬垂指针崩溃。

为此，Jenny 确立 **“构造处 100% 显式捕获列表 `[...]` + 签名处统一胖指针类型擦除 `fn(A) -> B`”** 的正交闭包架构：

---

### 4.1 统一闭包语法与“零隐式捕获”铁律 (`E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN`)

为了避免 Rust `|x|` 语法与按位或 `|`、逻辑或 `||` 及管道符 `|>` 产生冲突，Jenny 统一使用 `fn` 关键字定义闭包，并强制执行**零隐式捕获铁律**：
* **未写 `[...]` 的 `fn(x: i64) -> i64 => x * 2` 强制为 100% 纯函数（Zero-Capture）**：其函数体内**绝对禁止引用任何外层词法作用域的局部变量**；若访问了外层变量 `k` 却未在 `[...]` 中声明，编译器立即报错 **`E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN`**，并在 `fix_recipe` 中提示显式补齐 `fn[k](...)`。
* **捕获列表 `[...]` 支持四种显式权限与重命名初始化器 `[mode alias = expr]`**：

| 显式捕获项语法 | 捕获语义与外层变量状态 | 允许搭配的闭包存储轨道 |
| :--- | :--- | :--- |
| **无 `[...]`**<br>`fn(x: i64) => x + 1` | **零捕获纯函数（Pure Function）**<br>不捕获任何外层变量，底层 `env_ptr = NULL`。 | 可自由匹配 `fn`、`*fn`、`^fn`，**0 分配开销** |
| **`[v]`** 或 **`[k = self.field]`** | **显式只读借用捕获（Read-Only Borrow）**<br>闭包内只读访问 `v`；在闭包活跃区间 $\text{Live}(c)$ 内，`v` 被锁定为只读借用（$\text{Origin}(c) \ni v$）。 | **仅限二等公民栈闭包 `fn(...)`**<br>（严禁逃逸出当前函数，违者报 `E0205`） |
| **`[mut v]`** | **显式可变借用捕获（Mutable Borrow）**<br>闭包内可原地修改外层 `var v`；在 $\text{Live}(c)$ 内冻结外层对 `v` 的并发访问（防别名冲突 `E0202`）。 | **仅限二等公民栈闭包 `fn(...)`**<br>（严禁逃逸出当前函数，违者报 `E0205`） |
| **`[copy v]`** 或 **`[copy k = self.field]`** | **显式按值拷贝捕获（TrivialCopy Value）**<br>要求 `v` 满足 $\text{TrivialCopy}$（标量、`String` 等），构造闭包时按值拷贝一份存入闭包环境，与外层变量彻底解耦。 | 栈闭包 `fn`、独占堆 `*fn`、区域 `*in(a) fn`、托管堆 `^fn` 均可 |
| **`[own p]`** | **显式所有权移入捕获（Ownership Transfer）**<br>将满足 $\text{UniqueMove}$ 的 `*T` 或值结构体正式移入闭包环境，**外层原变量 `p` 立即变为 `Moved` 失效**！ | **独占堆闭包 `*fn(...)`**<br>或 **区域闭包 `*in(arena) fn(...)`**<br>（销毁闭包时自动级联 `drop(p)`） |

---

### 4.2 多级嵌套闭包捕获的四条自洽公理（消除 `Fn / FnMut / FnOnce` 分裂）

当函数内部存在多级嵌套闭包（`outer_fn` $\to$ 闭包 `L1` $\to$ 闭包 `L2`）时，编译器强制执行以下四条正交传递法则，确保语法与生命周期 100% 零矛盾：

1. **公理一：逐层显式接力律（Hop-by-Hop Explicit Relay）**
   * 内层闭包 `L2` 只能捕获其**直接外层 `L1` 作用域中已存在的变量**；若 `L2` 需要使用 `outer_fn` 的变量 `x`，中间层 `L1` **必须显式在自己的捕获列表 `fn[x]` 中接力声明持有 `x`**，再由 `L2` 从 `L1` 捕获。这样任何一层闭包的头部 `[...]` 都是其 C99 环境结构体字段的 100% 完整清单。
2. **公理二：捕获权限单调递减与重借用律（Permission Monotonicity & Reborrowing）**
   * 内层闭包 `L2` 对变量 `v` 的捕获权限绝不能高于直接外层 `L1` 持有 `v` 的权限（$\text{Perm}(L_2, v) \le \text{Perm}(L_1, v)$）：
     * 若 `L1` 为只读 `[v]` 或 `[copy v]` $\implies$ `L2` 只能写 `[v]` 或 `[copy v]`（写 `[mut v]` 或 `[own v]` 报 `E0106`）；
     * 若 `L1` 为可变借用 `[mut v]` $\implies$ `L2` 可写 `[v]` 或 **`[mut v]`（栈上重借用 Reborrow）**：在 `L2` 存活期间临时冻结 `L1` 对 `v` 的直接访问，`L2` 结束后自动恢复 `L1` 的 `mut` 权限（但 `L2` 仍不可写 `[own v]`）。
3. **公理三：`[own p]` 宿主成员绑定律（Owned Capture as Environment Field — 消灭 `FnOnce`）**
   * 当外层闭包 `L1` 声明 `*fn[own pkt]()` 时，`pkt` 的唯一所有权**绑定在 `L1` 闭包对象自身的生命周期上**（随 `L1` 销毁而自动 `drop`）；
   * 在 `L1` 的函数体内部（由于 `L1` 可能被多次调用），`pkt` 等同于 `self.pkt` 成员字段——允许在 `L1` 体内（及内层栈闭包 `L2` 中）无数次按 `[pkt]` 只读借用或 `[mut pkt]` 原地修改，但**静态禁止在 `L1` 体内写 `own pkt` 将其单独移出掏空**（防止第二次调用 `L1` 时发生 Use-After-Free）；
   * 若确需在可重入闭包中实现“单次消费移出”，只需显式捕获可空槽位 `var slot: (*Packet)? = some(own pkt)` 并在体内调用 `if slot.take() is some(p) { ... }`，从而在**彻底免除 `Fn` / `FnMut` / `FnOnce` 三套闭包类型分裂**的同时保证 100% 内存安全。
4. **公理四：结构体字段捕获初始化器（`[copy alias = self.field]`）**
   * 在方法内编写闭包时，若只需捕获 `self` 的某个字段而非冻结整个 `self`，统一使用 `[copy limit = self.limit]` 或 `[slice = self. view]` 显式绑定局部别名。

---

### 4.3 为什么显式捕获列表 `[...]` 绝不污染接收方的函数类型签名？

* **`fn[...](...)` 是“值构造语法”（Value Constructor），而 `fn(A) -> B` 是“函数接口类型”（Type Signature）**：
  * 接收闭包的高阶函数（如 `sort_by`、`for_each`、`map`、`thread::spawn`），其参数类型签名里**永远不写 `[...]`**！
  * 在底层 C99 ABI 中，同一轨道的所有闭包无论捕获了 0 个、1 个还是 10 个变量，均通过 **固定宽度胖指针（Fat Pointer）** 实现 100% 类型擦除（Type Erasure），高阶函数完全无需像 C++/Rust 那样为每个闭包膨胀一份模板单态化代码：

| 接收方函数形参类型 | 接收方语义意图 | 调用方可传入的闭包值（子类型自动向上适配） | C99 物理 ABI 布局 |
| :--- | :--- | :--- | :--- |
| **`f: fn(A) -> B`**<br>*(95% 高阶函数：`map` / `filter` / `sort_by` / `for_each`)* | **仅在当前调用期间同步执行 `f`，绝不逃逸存储** | **通吃所有闭包！**<br>✅ 零捕获 `fn(...)`<br>✅ 栈借用 `fn[a, mut b](...)`<br>✅ 独占堆 `*fn[own p](...)` *(自动借用)*<br>✅ 托管堆 `^fn[node](...)` *(自动借用)* | **16 Bytes**<br>`{ void* env, Ret (*call)(void* env, A) }`<br>*(栈上构造 `__env` 结构体并传 `&__env`，100% 零堆分配！)* |
| **`own f: *fn(A) -> B`**<br>*(如 `thread::spawn`、异步任务入队)* | **接管闭包唯一所有权，跨线程发送或延后销毁** | ✅ 零捕获 `fn(...)` *(`drop_fn = NULL`)*<br>✅ 独占堆 **`*fn[own p, copy k](...)`**<br>❌ **严禁传入栈借用 `fn[a](...)`** *(报 `E0205`)* | **24 Bytes**<br>`{ void* env, Ret (*call)(...), void (*drop_fn)(void* env) }`<br>*(销毁 `*fn` 时自动调用 `drop_fn(env)` 级联释放内部 `own p`)* |
| **`f: ^fn(A) -> B`**<br>*(如 GUI 事件回调、长周期多方订阅)* | **多所有者共享保存回调** | ✅ 零捕获 `fn(...)`<br>✅ 托管堆 **`^fn[copy k, gc_node](...)`**<br>❌ **严禁传入栈借用 `fn[a]` 或独占 `*fn`** | **16 Bytes**<br>`{ void* gc_env, Ret (*call)(void* gc_env, A) }`<br>*(由 Immix GC 通过 `JnGcTypeDesc` 追踪 `gc_env`)* |

```jenny
// 1. 高阶函数签名：干净纯粹的 fn(i64) -> void，完全不受调用方捕获列表影响！
pub fn for_each_item(xs: []i64, action: fn(i64) -> void) -> void {
    for i in 0..xs.len() {
        action(xs[i])
    }
}

// 2. 调用方 A：局部栈借用捕获 + 嵌套重借用
pub fn sum_filtered(xs: []i64, min_val: i64) -> i64 {
    var total: i64 = 0
    // 构造处显式写 [min_val, mut total]；传给 for_each_item 时零堆分配擦除为 16B 胖指针
    for_each_item(xs, fn[min_val, mut total](x: i64) -> void {
        if x >= min_val {
            total += x
        }
    })
    return total
}

// 3. 调用方 B：跨函数逃逸闭包（强制 *fn 前缀 + [own / copy] 自包含捕获）
pub fn make_uploader(own buf: *ImageBuffer, retry: i64) -> *fn() -> bool {
    return *fn[own buf, copy retry]() -> bool {
        return send_raw(buf, retry)
    } // 当外层接收者销毁该 *fn 时，自动调用 drop_fn 释放 ImageBuffer！
}
```

---

## 5. 函数式管道操作符：`|>`（第一参数注入与 `_` 占位符）

为了将深层嵌套的函数调用 `collect(filter(map(items, f), p))` 转化为符合人类从左到右阅读直觉的线性数据流，Jenny 内置左结合管道操作符 **`|>`**：

### 5.1 语法降级规则（Desugaring Rules）
1. **默认第一参数注入（First-Argument Injection）**：
   * 当右侧调用未包含独立占位符 `_` 时，编译器自动将 `|>` 左侧表达式的求值结果作为右侧函数调用的**第一个实参**插入：
   * `x |> foo()` $\Longrightarrow$ `foo(x)`
   * `x |> bar(a, b)` $\Longrightarrow$ `bar(x, a, b)`
2. **显式位置占位符（Explicit Placeholder `_`）**：
   * 当目标函数的接收参数不在第一个位置时，可在实参列表中使用单个 `_` 指定注入位置：
   * `x |> write_to(stream, _, timeout)` $\Longrightarrow$ `write_to(stream, x, timeout)`
   * **唯一性约束**：每个 `|>` 右侧的直接实参列表中最多只能出现一个 `_`（求值一次，无重复求值副作用）。

```rust
// 数据流管道实战：兼具第一参数自动注入与 _ 精准位置绑定
val report = raw_text
    |> trim()
    |> split('\n')
    |> map(fn(line) => parse_entry(line))
    |> filter(fn(entry) => entry.is_active)
    |> format_table("Active Users", _) // 将过滤后的列表注入到第二个参数位置
```
