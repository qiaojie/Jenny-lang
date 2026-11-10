# 编译期元编程 `@spin` 语义边界与语法遗留项收口提案（Compile-Time `@spin` & Syntax Tail Closure Proposal）

> **状态（2026-11-10 核对）**：§2.3、§3.1、§3.2 已合入（S2.0）。§3.4 语句级 `@safe` 已拍板，**待合入**。§3.3 `arena []T` / `arena(mut) []T`：[39 号](../tests/39_arena_alias_write_rederivation.md)重新推演已过独立复审（39 号附录 A），切片模型乙与窄化警告协议已裁定（2026-11-02，P-21 附录 B 第 A3 项），P-21 附录 E 认定可按批次 2B′ 在 S2.3 前合入——**待合入**，未见整节拍板记录，合入前须用户确认。`@spin if` / `@spin fn` 语义留到阶段 3 之后。下一行是此前的状态记录。
> **状态**：**§2.3、§3.1、§3.2 已合入 next/00、next/04、next/09（2026-11-02，S2.0）**；**§3.4 语句级 `@safe` 已拍板，待合入（2026-11-02）**；**§3.3 复审通过后发现依据有误，§3.3.1 已更正，待增量复验（[39 号](../tests/39_arena_alias_write_rederivation.md)）**；§2.1、§2.2 `@spin if` / `@spin fn` 语义待阶段 3 之后修订（须解决与 P-17 CTFE 的关系；诊断码不预占）
> **优先级**：**P1（文法单一真值源 `next/00` 附录 B 未决项清零）**
> **建议实施阶段**：**阶段 2（`S1-8` Arena 文本/切片分配随 S2.3 落地；`try` 与 `@spin dsl` 文法裁剪随 `grammar-sync` 落地；`@spin if`/`@spin fn` 随阶段 3/4 落地）**
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.2 / §3.6 / 附录 A.7 / 附录 B.2、[`../next/04_arena.md`](../next/04_arena.md) §2.4、[`../next/09_attributes_registry.md`](../next/09_attributes_registry.md)

---

## 1. 背景与动机

在 [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) 与 [`next/04_arena.md`](../next/04_arena.md) 中，还残留着最后几项尚未闭环的语法与元编程边界问题：

1. **`@spin` 编译期元编程缺乏安全边界定义**：
   * `next/00` §3.6 与附录 A.7 列出了 `@spin if`、`@spin expr`、`@spin fn`、`@spin dsl`，[`next/09_attributes_registry.md`](../next/09_attributes_registry.md) 列出了 `@apply(<spin_fn>)`；
   * 若允许不受限的 AST 宏变形或任意图灵完备 DSL（`@spin dsl`），将严重破坏代码的局部可预测性，导致大模型幻觉率（`SHR`）飙升，重蹈 C++ 模板元编程与 Rust 复杂过程宏的覆辙。
2. **`next/00` 附录 B.2 第 1 条与第 6 条长期挂账**：
   * **第 1 条（`try` 关键字去留）**：`try` 占据了 49 个全局保留字之一，但在全规范中既无产生式也无语义定义；
   * **第 6 条（`DslRule` 无产生式）**：`@spin dsl` 在 EBNF 中仅有一个空的 `DslRule` 占位符。
3. **`next/04` 与 `core/01` 之间的 `S1-8` 构造头冲突**：
   * [`core/01_types.md`](../core/01_types.md) §1.2 明确规定 `str` 是视图，不可作为构造头（报 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`）；
   * 但 [`next/04_arena.md`](../next/04_arena.md) §2.4 却残留了 `new arena(a) str { raw }` 的写法（在 [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) §8.1 中登记为 `S1-8` 待裁定）。

---

## 2. 编译期元编程 `@spin` 的三层收敛设计（L1）

为坚守 `AGENTS.md` §4 第 1 条的 A/B/C 三角取舍，将 `@spin` 严格收敛为**“平台条件编译 + 纯函数常量折叠”**，砍掉会破坏语法可预测性的过程宏与自定义 DSL。

### 2.1 `@spin if`：封闭谓词集条件编译

`@spin if <CondExpr> { ... } else { ... }` 替代 C 预处理器 `#if`（`#if` 为 `E0104` 禁用语法）：

1. **编译期封闭内置常量与谓词**：
   `@spin if` 的条件表达式仅允许由布尔逻辑运算符（`&&`, `||`, `!`, `==`, `!=`）组合以下编译期内置常量：
   * `spin.target_os: literal`：`"linux"` | `"windows"` | `"macos"` | `"wasi"` | `"none"`；
   * `spin.target_arch: literal`：`"x86_64"` | `"aarch64"` | `"riscv64"` | `"wasm32"` | `"armv7"` | `"riscv32"` | `"x86"`；
   * `spin.target_pointer_width: i64`：`64` | `32`；
   * `spin.target_endian: literal`：`"little"`；
   * `spin.profile: literal`：`"debug"` | `"release"` | `"test"`；
   * `spin.gc_policy: literal`：`"tracing"` | `"rc_only"`；
   * `spin.feature(name: literal) -> bool`：查询当前包在 `Tapestry.toml` 中是否开启了指定特性开关。
2. **双分支语法良构铁律（杜绝 C `#ifdef` 未激活分支语法腐烂）**：
   * `@spin if` 的**所有分支（无论当前目标是否激活）都必须通过词法与语法解析（Parser 校验）**；
   * 仅**激活分支**进入名字解析、类型检查与借用检查；未激活分支在 AST 降级阶段直接丢弃，零运行期开销。

### 2.2 `@spin fn` 与 `@spin expr`：纯确定性编译期求值（CTFE）

```jenny
@spin fn crc32_table() -> [256]u32 {
    var table = [256]u32 { fill: 0 }
    // 编译期纯计算生成查找表...
    return table
}

val TABLE: [256]u32 = @spin expr { crc32_table() }
```

* **纯沙箱边界（L0）**：
  1. `@spin fn` 的参数与返回值类型必须满足 **`TrivialCopy ∧ ¬IsView`**（标量、定长数组、纯值 `struct`/`enum`）或编译期驻留字面量 `literal`；
  2. 函数体内**严禁任何副作用与动态堆域操作**：禁止 `Net`/`FileSystem`/`Env`/`Process`/`IO`/`Unsafe` effect，禁止 `new heap` / `new gc` / `new arena` / `fiber`，仅允许局部变量、`while`/`for` 循环与纯算术/位运算（违者报 `E0344_SPIN_FN_IMPURE`）；
  3. **有界步数上限（Fuel Limit）**：编译期解释器默认设置单次 `@spin expr` 求值上限为 $10^6$ 步基本指令，超出上限报编译错误 `E0345_SPIN_EVAL_STEP_LIMIT`（防止编译期死循环卡死编译器）。

### 2.3 裁撤 `@spin dsl` 与 `@apply`（销项 `next/00` 附录 B.2 #6）

* **拍板结论**：
  * 从 [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) 附录 A.7 中**移除 `@spin dsl` 产生式与悬空的 `DslRule`**，并将上下文关键字表中的 `dsl` 移除；
  * 将 [`next/09_attributes_registry.md`](../next/09_attributes_registry.md) 中的 `@apply(<spin_fn>)` 标记为 **退役/不进入 v1.0**（相等/哈希/格式化已由编译器按规则自动合成；需要读取字段结构与 `@meta` 描述信息生成序列化/ORM/反射表的场景，统一使用 [`P-16`](./compile_time_reflection_and_meta_attributes_proposal.md) 定义的 **`@spin for` 编译期结构展开 + `typeinfo<T>()` + `@meta(key[, value])`**，无需黑盒 AST 过程宏）。

---

## 3. 语法与 Arena 遗留项收口

### 3.1 保留字 `try` 的处置（销项 `next/00` 附录 B.2 #1）

* **现状**：`try` 在 `next/00 §1.2` 关键字表中标注为“保留待用：无任何产生式与语义定义”，而错误传播已统一由后缀 `?` 承担，错误捕获已统一由 `catch` 承担。
* **拍板结论**：
  * 将 `try` 从全局保留关键字表中**移除**（保留字总数由 49 个精简为 **48 个**），释放 `try` 作为普通标识符，彻底消除“有保留字却无任何语法语义”的规范悬空项。

### 3.2 Arena 字符串驻留与动态切片分配语法统一（销项 `S1-8`）

* **冲突根因**：
  * [`next/04_arena.md`](../next/04_arena.md) §2.4 曾写有 `val s: arena str = new arena(a) str { raw }`；
  * 这与 [`core/01_types.md`](../core/01_types.md) §1.2 的 `E0315`（`str` 是视图，不可出现在构造头 `T { ... }` 中）直接冲突。
* **拍板结论**：
  * **`new arena(a) T { ... }` 仅用于可构造的值类型 `T`**（`struct`、`enum`、标量、定长数组 `[N]T`）；
  * **Arena 字符串拷贝驻留与动态长度切片拷贝统一改为 `BumpArena` 上的标准方法**（零新语法、与 `E0315` 100% 兼容）：
    ```jenny
    // 1. 将任意只读字符串视图拷贝驻留到 Arena 中：
    //    无品牌 Arena 返回 arena str (24B / 32位 16B)
    //    带品牌 BumpArena<'a> 返回 arena('a) str
    val s: arena('a) str = a.alloc_str(raw_str)

    // 2. 将任意只读切片 []T 拷贝分配到 Arena 中（§3.3）：
    val items: arena('a) []Point = a.alloc_slice(src_slice)
    ```

### 3.3 `arena []T` 取代冻结 `Vec`，并修复 `arena(mut)` 的别名写（待合入）

**动机**：现行 next/04 §4.2 规定含冻结 `Vec` 的节点是非平凡对象，只读，`arena(mut)` 报 `E0323`。编译器 AST、场景图节点一旦有子节点列表，后续 Pass 就无法原地回填 `parent`、`inferred_type`。

**取舍（AGENTS §4 第 1 条）**：保 A（一种列表写法，节点都能回填）和 B（关闭一个现存的类型混淆）；C 上每次只读使用都按位复制，成本写成目标值（待实测）。

#### 3.3.1 前置修复：arena 对象的位置不外交（L0）

**缺陷**（2026-11-02 更正，[39 号](../tests/39_arena_alias_write_rederivation.md)）：现行规范把“多个 `arena(mut)` 副本交错写”登记为只影响读到的值（core/00 §10.4、core/05 Arena 卡片第 7 行、09 号 S7）。前提是平凡对象不能取视图或借用，但 next/04 §4.2 又允许 `mut self` 方法和 `mut` 实参，两处矛盾。被调方不知道 `self` 来自 arena，字段窄化按名字，拦不住别名写：

```jenny fragment
struct Node { o: i64? }

impl Node {
    fn m(mut self, alias: arena(mut) Node) -> i64 ! ArenaError {
        if self.o != null {
            alias.get_mut()?.o = null   // alias 可指向同一对象
            return self.o + 1           // 窄化已失效
        }
        return 0
    }
}
// p.get_mut()?.m(p)
```

用两个指向同一位置的 `mut` 形参模拟，`jrt` 报 illtyped（`null + int`）。如果字段是带品牌的 arena 指针，免检访问会解引用空值（推导），违反 Ω₃ 第 3 款。

> **已撤回**：本节原来的反例是枚举载荷类型混淆（`if self.p is P.Ptr(leaf)`）。它不成立：core/02 §4.1 规定 `TrivialCopy` 载荷是按位复制的独立值，别名写碰不到。

**规则**：从 arena 对象出发的位置（经 `arena` / `arena(mut)` 解引用，或 `get_mut()` 绑定得到的字段路径）**只能读和写，不能交给其他代码**。

| 用法 | 规则 |
| :--- | :--- |
| 读 | 一律复制；`get()` 得到局部副本 |
| 写 | 字段路径赋值，`n.f.g = v`、`n.arr[i] = v`，路径只经 `struct` 字段、元组分量、定长数组下标；或整值 `x.set(v)` |
| `mut self` 调用、`mut` 实参、`mut` 捕获 | **`E0325`**（改义） |
| 视图、借用绑定、`for` 元素借用内联数组 | **`E0325`**（不变） |
| 模式匹配 `if n.p is P.Ptr(v)` | `v` 是按位复制的独立值（core/02 §4.1 现行语义），别名写影响不到它 |
| 窄化 `if n.next != null` | **不窄化**字段路径，之后的免检访问报 `E0329`；先写 `val nx = n.next` |
| 只读方法、只读实参 | 按位复制后传入（不变） |

**依据**：只要 arena 位置不交给其他代码，就没有“以为独占”的窄化；A3“可写即独占”也继续在全语言成立。字段路径只经固定布局，别名写改变不了路径上任何一步的合法性；路径不进入枚举载荷和 `T?`，后两者只能整值读写。需要 `mut` 方法时写 `var c = x.get()?; c.m(); x.set(c)`。

**`x.set(v)`**：`arena(mut, 'a) T.set(self, v: T) -> void`，`arena(mut) T.set(self, v: T) -> void ! ArenaError`。整值复制，期间不运行用户代码。

**复制消除的义务**：`get()` 和只读调用的复制可以优化掉，但必须同时满足：能证明调用期内没有经其他副本的写入；消除后持读者计数，因为被调方可能销毁域。证明不了就保留复制。否则被调方里的字段窄化会重新暴露上面的缺口（37 号 🟠-1，39 号）。

**受影响的现行规则**：next/04 §0.1 第 35 条（其“struct”列举与 §4.2 公式不一致，以公式为准，`enum` 可写）、§4.2 表第 2 行与“已知边界”段，core/00 §10.4 的前提，core/05 Arena 卡片第 7、17 行，09 号 S7。

#### 3.3.2 `arena []T` 与 `arena(mut) []T`（2026-11-02 增补可写切片、`alloc_slice_fill`、`empty_slice`、`s.at(i)` 与窄化警告协议）

`arena []T` / `arena('a) []T` 与可写版本 `arena(mut) []T` / `arena(mut, 'a) []T` 均与 `arena str` 物理同构（推导依据见 [39 号推演 §3.3–§3.4](../tests/39_arena_alias_write_rederivation.md)，已通过独立复审；用户已拍板模型乙 + 窄化警告协议）。

| 性质 | 规则 |
| :--- | :--- |
| 表示 | 24B `{ idx: u32, gen: u32, ptr, len }`（32 位 16B，core/01 §1.5），一切存储语境相同 |
| 类型谓词 | `TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`、`¬Send`、`¬Sync` |
| 元素 | `T` 须 `ArenaStorable`，否则 `E0327`。`arena []T` / `arena(mut) []T` 本身是 §6.2 检查点的例外，`[]T` 是视图也不报 `E0327`，与 `arena str` 同 |
| 创建（只读） | `BumpArena<'a>.alloc_slice<T>(self, src: []T) -> arena('a) []T` / `BumpArena.alloc_slice<T>(self, src: []T) -> arena []T`，按位复制元素；空切片不分配块内存，但保留所属域的 `{ idx: a.idx, gen: a.gen, ptr: dangling_aligned<T>(), len: 0 }`，结果非空 |
| 创建（可写） | • `BumpArena<'a>.alloc_slice_fill<T>(self, n: isize, fill: T) -> arena(mut, 'a) []T` / `BumpArena.alloc_slice_fill<T>(self, n: isize, fill: T) -> arena(mut) []T`（`n < 0` 或溢出触发可恢复级故障 `ARENA_SLICE_BAD_LENGTH`；`n == 0` 保留所属域 `idx, gen`，返回非空零长切片）；<br>• `BumpArena<'a>.empty_slice<T>(self) -> arena(mut, 'a) []T` / `BumpArena.empty_slice<T>(self) -> arena(mut) []T`（无需传入 `fill` 样板值，直接返回 `{ idx: a.idx, gen: a.gen, ptr: dangling_aligned<T>(), len: 0 }`；按 `next/00 §2.2 G5` 调用点写 `a.empty_slice()`，元素类型 `T` 由绑定类型注解或目标字段类型给出，与 `Vec.new()` 一致，消除递归节点构造时的循环依赖）；<br>• `alloc_slice_mut<T>(self, src: []T)`（从现有切片复制创建可写切片）。`new arena(a) []T { ... }` 按 `E0315` 禁止 |
| 空值 | 不带品牌的 `arena []T` / `arena(mut) []T` 本身可空，写 `arena? []T` / `arena(mut)? []T` 报 `E0331`；带品牌非空，可空写 `arena('a)? []T` / `arena(mut, 'a)? []T` |
| 子切片 | `s[i..j]` → 同域同可变性的 `arena []T` / `arena(mut) []T`，零拷贝，只用 `len`，无需检查表项；越界为 `INDEX_OUT_OF_BOUNDS` |
| 长度 | `s.len()` 只读胖指针，无需检查，空值得 0，已失效得原长度。与 `arena str` 同，只影响逻辑，不影响内存（37 号 🟡-1） |
| 元素读取 | `s[i]`（按位复制得 `T`）、`for x in s`（按位复制元素 `x: T`）：须满足 next/04 §4.1 的免检条件，否则 `E0329`（无品牌切片先调 `s.get()?` 或 `s.at(i).get()?`） |
| 元素写入 | 仅 `arena(mut, 'a) []T`（或无品牌 `s.get_mut()?` 借用绑定）支持沿固定布局路径写入：`s[i] = v`、`s[i].field = v`、`s[i].arr[j] = v`（期间持域级读者计数 `KR`，单次写无调用/kill 点时静态消去）；经只读 `arena []T` 写入报 `E0324_ARENA_WRITE_THROUGH_READONLY`；对 `s[i]` 调 `mut self` 方法或作 `mut` 实参报 `E0325_ARENA_BORROW_OF_TRIVIAL` |
| 取元素指针 `s.at(i)` | `s.at(i: isize)` 检查 `0 <= i < s.len()`（越界触发 `INDEX_OUT_OF_BOUNDS`；若无品牌 `s` 为 `null` 也触发越界，无需查表项），零拷贝返回指向第 `i` 个元素的单对象胖指针 `{ idx: s.idx, gen: s.gen, obj: s.ptr + i }`：在 `arena(mut, 'a) []T` 上返回 `arena(mut, 'a) T`，在 `arena('a) []T` 上返回 `arena('a) T`，在无品牌可空切片上返回对应的 `arena(mut) T` / `arena T` |
| 窄化与取视图（含 `@safe` 警告协议与实现约束） | • 只读 `arena('a) []T`（及 `s.get()?` / `s.get_opt()`）可直接借用为 `[]T` 视图，持读者计数（§4.2），失效得 `ArenaError.Invalid`，**零警告**；<br>• 可写 `arena(mut, 'a) []T` / `arena(mut) []T` 允许隐式降级（窄化）为只读 `arena('a) []T` / `arena []T`（及展宽为无品牌 `arena []T`），也允许经 `get()?` 或直接免检借用为只读 `[]T` 视图；<br>• **窄化/取视图默认警告与消警协议**：在 `arena(mut) []T`（含品牌版）窄化为只读 `arena []T` 或直接借用为 `[]T` 视图的位置，编译器发出默认警告（警告码在合入时由 `next/08` 分配，不预占），提醒此处只读借用不排除其他 `arena(mut) []T` 副本在后续写入，需由用户代码逻辑保证不变性；用户可通过语句级或函数级标注 **`@safe("填充已完成，后续无别名写入")`** 显式申明消除警告（§3.4）；<br>• **两项全语言实现约束（[39 号 §3.3](../tests/39_arena_alias_write_rederivation.md)）**：① 原生/C99 后端不得对只读 `[]T` 形参标 `restrict` / `noalias`（仅纯所有权路径的独占 `mut []T` 可标 `restrict`）；② 切片下标路径 `v[i]` 与 `v[i].field` 永不开放可空窄化（保持 `E0345` 拦截） |
| 相等 / 哈希 | 带品牌的按内容，条件同 `[]T`（元素满足才满足）。不带品牌的不满足 `Eq` / `Hash`（`E0515`），先写 `s.get()?`，因为失效时读不到内容（37 号 🟠-2）。`arena str` 同步修订 |
| 逃逸 | 同 `arena T`：不带品牌逃逸须 `@safe`（§4.7） |

#### 3.3.3 裁撤冻结 `Vec` 与非平凡对象

- `Vec<U>` 统一按 `NeedsDrop` 不满足 `ArenaStorable`，报 `E0327`；`new arena(a) own v` 对 `Vec` 不再成立；
- 结构归纳的基例加 `arena []U` 与 `arena(mut) []U`，去掉 `Vec<U>`。此后 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`，next/04 §4.2 的“非平凡”一行消失；
- `new arena(a) T { ... }` 一律产出 `arena(mut) T`（品牌化时 `arena(mut, 'a) T`）；
- `E0323` 只剩 `arena(mut) str`（`arena str` 恒只读）；
- 读者计数的持有者收窄为 `get_mut()` 绑定、`arena str` / `arena []T` / `arena(mut) []T` 派生的视图。

**这些是推翻已拍板的规则**（next/04 第 34、35、37、39 条，2026-11-02 用户裁定同意），并结束附录 B 第 22 条“待实测”的挂账。

**代价**：内联数组不能再取视图（`E0325`），先复制或改用 `arena []T`；`get()` 和只读调用都是按位复制。AST 节点的复制成本为目标值（待实测，S2.3 回填）。

#### 3.3.4 示例

字段品牌沿用 next/04 §6.5 的写法，`struct` 不带 `<'a>`（第 20 条否决）。子节点列表既可写为指针切片 `arena('a) []arena(mut, 'a) AstNode`，也可直接写为连续可写节点切片 `arena(mut, 'a) []AstNode` 并配合 `a.empty_slice()` 与 `.at(i)` 递归回填：

```jenny fragment
struct AstNode {
    kind: i64
    inferred: i64
    text: arena('a) str
    parent: arena(mut, 'a)? AstNode
    children: arena(mut, 'a) []AstNode
}

fn make_group(a: BumpArena<'a>, src: str, count: isize) -> arena(mut, 'a) AstNode {
    val leaf: AstNode = AstNode {
        kind: 1,
        inferred: 0,
        text: a.alloc_str(src),
        parent: null,
        children: a.empty_slice()
    }
    return new arena(a) AstNode {
        kind: 2,
        inferred: 0,
        text: a.alloc_str(src),
        parent: null,
        children: a.alloc_slice_fill(count, leaf)
    }
}

fn set_parents(a: BumpArena<'a>, p: arena(mut, 'a) AstNode) -> void {
    var i: isize = 0
    while i < p.children.len() {
        p.children[i].parent = p              // 沿固定布局直接写连续切片内第 i 个节点的字段
        p.children[i].inferred = p.kind
        set_parents(a, p.children.at(i))      // s.at(i) 取出 arena(mut, 'a) AstNode 递归回填
        i = i + 1
    }
}
```

#### 3.3.5 触点

| 位置 | 内容 |
| :--- | :--- |
| next/04 | §0.1（第 34、35、37、39 条标注废止）、§1.1 第 2a 条、§1.2、§4.1、§4.2、§5 示例、§6.2、§6.5（含 `arena str` 相等与哈希）、§8.2（删除）、§9、附录 B 第 20、22 条、附录 D |
| core/00 | §10.4 前提；§1 域表、§3.2 表示矩阵 |
| core/05 | Arena 卡片第 6、7、11、16、17 行 |
| next/00 | §1.7.1 组合矩阵增 `arena []T`、`arena(mut) []T`、`arena('a) []T`、`arena(mut, 'a) []T` |
| next/01 | §4.3 谓词表、§3.2.1 类型键 |
| next/08 | `E0323`、`E0325` 改义，`E0325` 改名待定（名字仍含 `TRIVIAL`）；分配 `arena(mut) []T` 窄化警告码（合入时由 next/08 分配，不预占）；§4 故障表新增 `ARENA_SLICE_BAD_LENGTH` |
| next/10 | `arena []T`、`arena(mut) []T`、`alloc_slice`、`alloc_slice_fill`、`alloc_slice_mut`、`empty_slice`、`at`、`set` 及切片方法；`FaultCode` 枚举同步新增 `ARENA_SLICE_BAD_LENGTH` |
| 编译器 | `verify/predicates.ts` 的 `FROZEN_STORABLE`；`E0106` 不得拦截经 `arena(mut)` 的写（37 号 🟡-2）；语料 `E0323-N1`（改用 `arena(mut) str`），`tests/predicates` 的 `Vec<i64>` 翻转 |

### 3.4 语句级 `@safe` 与消警范围（2026-11-02 用户拍板，待合入）

**动机**：窄化警告（§3.3.2）要在某一条语句上消除，而 `@safe` 现在只能写在函数上，会把整个函数的同类警告都消掉。需要一个精确到语句的写法。

**取舍（AGENTS §4 第 1 条）**：保 A（不新造语法，复用 `@safe`）和 B（只有编译器证不出的警告才能消，理由必填并进审计）；不涉及 C，标注不影响代码生成和运行期检查。

#### 3.4.1 哪些警告可以消

警告分三类，只有第三类能用 `@safe` 消除：

| 类别 | 警告 | 处理 |
| :--- | :--- | :--- |
| 写法问题 | `W0301`、`W0302`、`W0303`、`W0708` | 改写法，`@safe` 不生效 |
| 提示与审计信号 | `W0202`、`W0710` | 不针对某一处代码的判断，`@safe` 不生效 |
| **编译器证不出，只有用户知道** | `W0201`、不带品牌的 arena 指针逃逸（next/04 §4.7）、`arena(mut) []T` 窄化或取视图（§3.3.2） | **`@safe("理由")` 消除** |

后两个还没有码号，合入时由 next/08 分配。可消除的集合是封闭的，在 next/08 的警告行上标明，新增警告默认不可消除。`@safe` 不影响任何错误诊断，比如 `E0322`、`E0202`。

#### 3.4.2 语法

```ebnf
Stmt          = ... | AnnotatedStmt ;
AnnotatedStmt = Attribute , ( ValStmt | VarStmt | AssignStmt | ReturnStmt | DropStmt | ExprStmt ) ;
```

- **属性**：目前只有 `@safe` 能写在语句上，由 next/09 的“附着位置”登记。其他属性写在语句上报 `E0112`；
- **换行**：属性和语句之间可以换行，与写在函数上一样，自动分号不在这里断句；
- **理由必填**：`@safe` 和 `@safe("")` 都报 `E0112`。next/09 现文“空串不消警”和 next/05 §5.2 的“空标注报 `E0112`”不一致，这里统一为报错。

#### 3.4.3 范围

**覆盖紧跟的下一条简单语句，不做块级。**

| 写法 | 规则 |
| :--- | :--- |
| `val`、`var`、赋值、`return`、`drop`、表达式语句 | 覆盖这条语句自身的求值 |
| 语句里的闭包字面量 | **不进入闭包体**。闭包体内的语句自己写 |
| `if`、`match`、`while`、`for`、`guard` | 报 `E0112`，否则就成了块级消警 |
| 块尾值（`Block` 的尾表达式） | 不是语句，报 `E0112`。先绑定，再标注绑定语句 |
| 写在函数上 | 不变，覆盖整个函数体 |

#### 3.4.4 无效标注

语句（或函数）上没有可消除的警告时，`@safe` 没有作用，要报一个新警告“无效的 `@safe`”（码号合入时分配，本身不可消除）。如果该处只有写法类警告，原警告照报，并提示改写法。这样过期的标注不会留在代码和审计报告里。

#### 3.4.5 审计

`@safe` 的位置和理由都汇入诊断输出与 `spindle audit`（next/05 §5.2 现有要求）。语句级标注记到语句的位置。

#### 3.4.6 示例

```jenny fragment
val curve: arena(mut) []i32 = a.alloc_slice_fill(levels, i32 { 0 })
fill_curve(curve)

@safe("填充已完成，此后没有 arena(mut) 副本写入")
val ro: arena []i32 = curve            // 消除窄化警告

val other: arena []i32 = curve         // 没有标注，照常警告

@safe("这里没有需要消除的警告")
val n: isize = curve.len()             // 无效的 @safe

@safe("理由")
if n > 0 { use_view(curve) }           // E0112：不能写在 if 上

@safe("")
val v: []i32 = curve                   // E0112：理由必填
```

#### 3.4.7 触点

| 位置 | 内容 |
| :--- | :--- |
| next/00 | 附录 A 增 `AnnotatedStmt`，`grammar-sync`；§1 自动分号规则写明属性后不断句 |
| next/09 | 文法说明与 `@safe` 行：附着位置增 `Stmt`，参数写明空串报 `E0112`；`attr-sync` |
| next/08 | 警告行标明可否用 `@safe` 消除；分配 arena 逃逸、切片窄化、无效 `@safe` 三个码；`diag-sync` |
| next/05 §5.2、next/04 §4.7 | 改为引用本节 |
| 编译器 | 解析、属性校验、消警与无效标注判定；`@safe` 为 `vnext`，门禁随 S2.2 放开函数级，语句级随批次 2B′ |
| 语料 | §3.4.6 每条进正反例，登记回测清单 |

---

## 4. 规范回填触点与诊断码预览

1. **[`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md)**：
   * §1.2：删去未使用的保留字 `try`（50 → 49，已合入）与上下文关键字 `dsl`；
   * §3.6 & 附录 A.7：明确 `@spin if` / `@spin expr` / `@spin fn` 规则，移除 `@spin dsl` 与 `DslRule`；
   * 附录 B.2：关闭第 1 条（`try`）与第 6 条（`DslRule`）。
2. **[`next/04_arena.md`](../next/04_arena.md)**：
   * §2.4：将 `new arena(a) str { raw }` 统一替换为 `a.alloc_str(raw)`，关闭 `S1-8`（已合入）；
   * `arena []T` 与写限定的触点见 §3.3.5。
3. **[`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)**：
   * `@spin fn` 含非纯操作或非平凡类型、`@spin` 编译期求值超出步数上限：各需一个诊断，码号合入时由 next/08 分配，不预占。

---

## 附录 A：§3.3 独立复审（2026-11-02）

> **复审对象**：§3.3.1–§3.3.5 与 37 号 §1、§2
> **结论**：**通过（PASS）**。补充评审 S3–S7 均已关闭，未发现新的 Blocker、Major 或 Minor；可以按批次 2B′ 进入跨卷合入，运行级结论仍由 S2.3 验收。

### A.1 别名写类型混淆已闭合

1. `mut self`、`mut` 实参与 `mut` 捕获三条位置外发通道均被 `E0325` 拒绝；只读方法与只读实参得到副本，被调方不再在不知情的情况下持有 arena 内部位置。
2. 模式匹配先复制到隐藏临时，关闭了枚举载荷借用后由别名覆写造成的类型混淆；字段路径不做可空窄化，关闭了第二条空值解引用路径。
3. 可写路径只经固定布局的字段、元组和定长数组；枚举载荷与 `T?` 只能整值读写。因此别名写不会改变路径合法性，也不会产生半值。
4. 复制消除同时要求“调用期无其他副本写入”和“持读者计数”，分别保住快照语义与域销毁安全；S2.3 不实现消除也完全符合规则。

### A.2 `arena []T` 与非平凡类别裁撤

- 表示、谓词、元素准入、空值、创建、子切片、读取、视图、写禁令和逃逸均已定义；不带品牌的失效内容无法读取，因此禁用其 `Eq` / `Hash` 是必要且一致的处置。
- 去掉冻结 `Vec` 后，`ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)` 的归纳成立；`arena []T` 对 `[]T` 视图的检查点例外已写明，不会被通用禁令误伤。
- 示例使用 `arena(mut, 'a)` 元素，不再要求从只读指针反向升级；`struct` 不带已否决的品牌参数。
- §3.3.5 已覆盖 core/00、core/05、next/00/01/04/08/10、谓词实现与既有语料翻转，满足跨卷同批落地要求。

### A.3 S2.3 验证重点

合入后应以语料固定以下边界：`match` / `if is` / `guard is` 的隐藏临时、字段路径不窄化、带用户调用的左值下标、复制不消除与消除两种构建、`arena str` 既有相等/哈希规则翻转，以及 `E0106` 不再误拦 `arena(mut)` 字段写。上述是实现验收项，不是本节的新增规范缺陷。
