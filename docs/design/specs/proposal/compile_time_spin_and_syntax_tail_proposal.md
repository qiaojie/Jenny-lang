# 编译期元编程 `@spin` 语义边界与语法遗留项收口提案（Compile-Time `@spin` & Syntax Tail Closure Proposal）

> **状态**：**§2.3、§3 已合入 next/00、next/09（2026-11-02，S2.0）**；§2.1、§2.2 `@spin if` / `@spin fn` 语义待阶段 3 之后修订（须解决与 P-17 CTFE 的关系；诊断码不预占）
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

    // 2. 将任意只读切片 []T（要求 ArenaStorable(T) ∧ TrivialCopy(T)）拷贝分配到 Arena 中：
    val items: arena('a) []Point = a.alloc_slice(src_slice)

    // 3. 在 Arena 中分配运行期长度 n 的填充切片：
    val buf: arena('a) []u8 = a.alloc_slice_fill(n, u8 { 0 })
    ```
  * **以 `arena []T` / `arena('a) []T` 全面取代 `next/04 §6.2 & §8.2` 的“冻结 `Vec<T>`”（联动 [`P-20 v2 §6.3`](./handle_unique_ownership_and_weak_split_proposal.md)）**：
    - `arena []T` 与 `arena str` 完全同构（`24B { idx: u32, gen: u32, ptr: ptr<T>, len: isize }`，32 位下 `16B`），满足 **`TrivialCopy ∧ ArenaStorable ∧ ¬IsView`**；
    - 裁撤 `next/04 §8.2` 中使结构体变为“非平凡只读对象（禁 `arena(mut)` `E0323`）”的冻结 `Vec<T>` 特例（`Vec<U>` 统一按 `NeedsDrop` 报 `E0327`）；
    - 由此，包含 `arena('a) str` 与 `arena('a) []T` 子节点列表的 AST / 图节点整体保持 `TrivialCopy ∧ ¬IsView`，天然支持通过 `arena(mut, 'a) AstNode<'a>` 在后续编译 Pass 中原地回填 `parent`、`inferred_type` 等属性！

---

## 4. 规范回填触点与诊断码预览

1. **[`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md)**：
   * §1.2：删去未使用的保留字 `try`（49 → 48）与上下文关键字 `dsl`；
   * §3.6 & 附录 A.7：明确 `@spin if` / `@spin expr` / `@spin fn` 规则，移除 `@spin dsl` 与 `DslRule`；
   * 附录 B.2：关闭第 1 条（`try`）与第 6 条（`DslRule`）。
2. **[`next/04_arena.md`](../next/04_arena.md)**：
   * §2.4、§4.2、§6.2、§6.5、§8.2：将 `new arena(a) str { raw }` 统一替换为 `a.alloc_str(raw)`，补充 `arena []T` / `arena('a) []T`（`a.alloc_slice(src)` 与 `a.alloc_slice_fill(n, fill)`）并取代冻结 `Vec<T>`，关闭 `S1-8` 与 AST 节点不可写盲区。
3. **[`next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)**：
   * 新增 `E0348_SPIN_FN_IMPURE`（`@spin fn` 包含非纯操作或非平凡类型）与 `E0349_SPIN_EVAL_STEP_LIMIT`（`@spin` 编译期求值超出步数上限）。
