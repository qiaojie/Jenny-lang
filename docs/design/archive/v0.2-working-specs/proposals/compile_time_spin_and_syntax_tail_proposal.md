# 编译期元编程 `@spin` 语义边界与语法遗留项收口提案（Compile-Time `@spin` & Syntax Tail Closure Proposal）

> **说明**：**§2.1、§2.2 由 [`P-30`（`spin_metaprogramming_proposal.md`）](../../../specs/proposal/spin_metaprogramming_proposal.md) 接续并取代**；§2.3 中 `@spin dsl` 经用户 2026-11-17 重新评估与 `P-30 v2` 讨论后，认定永久裁撤不成立，但鉴于元语言、跨包卫生与 `.jni` 配对复杂度高，现阶段暂缓不做、留待后续想透后另案设计。
> **状态（2026-11-23 实施完成）**：§3.3、§3.4 已合入规范卷（2026-11-22，`S2.3-0`），实现随 `S2.3-1`～`S2.3-3`，实施单 `T-20261122-s2-3-0-arena-spec` 自检通过，待独立验收。 → **已验收（报告 2026-11-23_s2_3_0_arena_spec_acceptance_rework.md）**
> **状态（2026-11-23 用户确认整节合入）**：§3.3 整节按修订稿合入规范卷已由用户确认（[附录 J](#附录-j33-整节合入确认2026-11-23)），与 §3.4 一起随 `S2.3-0` 并入规范卷，门禁随 `S2.3-1` 起放开。下一行是此前的状态记录。
> **状态（2026-11-22 定点复核通过）**：§2.3、§3.1、§3.2 已合入（S2.0）；§3.4 语句级 `@safe` 已拍板，待合入。**§3.3 按附录 F 修订后经[附录 H](#附录-h附录-f-修订定点复核claude-acceptance2026-11-22)定点复核通过；§3.3.6 的 S1～S3（2026-11-18）与 S4～S5（2026-11-22，[附录 I](#附录-i用户确认-s4s52026-11-22)）均已由用户确认，没有待确认项**。由用户把 `P07-D2` 合入 `develop` 后，随 `S2.3` 前置批次 2B′ 合入规范卷；`S2.3` 开工前须先修复台账 `D233`（[`T-20261122-d233-readonly-view-write`](../../../../handoff/T-20261122-d233-readonly-view-write.md)）。下一行是此前的状态记录。
> **状态（2026-11-22 按附录 F 修订）**：§2.3、§3.1、§3.2 已合入（S2.0）；§3.4 语句级 `@safe` 已拍板，待合入。**§3.3 按附录 F（M1 只读视图不可写前提与 `p15`～`p17` 实测更正、M2 复合载体视图字段规则、F.3 #1 多 Arena 合流）修订完成，待定点复核**（对账表见[附录 G](#附录-g附录-f-修订对账表agy-design2026-11-22)，L0 增量推演见 [39 号 §7](../../../specs/tests/39_arena_alias_write_rederivation.md#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等)，实测探针存档于 [`docs/tests/2026-11-22_p07_d2_arena_probes/`](../../../../tests/2026-11-22_p07_d2_arena_probes/results.txt)；用户已确认运行期写独占、B.1 方案 (a)、指针 `==` 总原则见[附录 B.6](#b6-用户确认2026-11-17)，用户 2026-11-18 已确认 S1～S3 见[附录 D.4](#d4-用户确认-336-的-s1s32026-11-18)；本轮新增细项 `S4`（复合载体）、`S5`（多 Arena 合流）标**待确认**见 [§3.3.6](#336-细化规则确认记录s1s5-已确认)；`S2.3` 落地前须先修复台账 `D233` [`T-20261122-d233-readonly-view-write`](../../../../handoff/T-20261122-d233-readonly-view-write.md)；定点复核通过后随 `S2.3` 前置批次 2B′ 合入）。§2.1、§2.2 `@spin if` / `@spin expr` / `@spin fn` 语义由 [`P-30`](../../../specs/proposal/spin_metaprogramming_proposal.md) 接续。下一行是此前的状态记录。
> **状态（2026-11-22 按附录 D 修订）**：§2.3、§3.1、§3.2 已合入（S2.0）；§3.4 语句级 `@safe` 已拍板，待合入。**§3.3 按附录 D（D.2、D.3 与 D.4）修订完成，待定点复核**（对账表见[附录 E](#附录-ed2d3-修订对账表agy-code2026-11-22)，L0 增量推演见 [39 号 §7](../../../specs/tests/39_arena_alias_write_rederivation.md#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等)，实测探针存档于 [`docs/tests/2026-11-22_p07_d2_arena_probes/`](../../../../tests/2026-11-22_p07_d2_arena_probes/results.txt)；用户已确认运行期写独占、B.1 方案 (a)、指针 `==` 总原则见[附录 B.6](#b6-用户确认2026-11-17)，用户 2026-11-18 已确认 S1～S3 见[附录 D.4](#d4-用户确认-336-的-s1s32026-11-18)与 [§3.3.6](#336-细化规则确认记录s1s5-已确认)；定点复核通过后随 `S2.3` 前置批次 2B′ 合入）。§2.1、§2.2 `@spin if` / `@spin expr` / `@spin fn` 语义由 [`P-30`](../../../specs/proposal/spin_metaprogramming_proposal.md) 接续。下一行是此前的状态记录。
> **状态（2026-11-17 按复审修订）**：§2.3、§3.1、§3.2 已合入（S2.0）；§3.4 语句级 `@safe` 已拍板，待合入。**§3.3 按附录 B 修订完成，待定点复核**（对账表见[附录 C](#附录-c修订对账表)，L0 增量推演见 [39 号 §7](../../../specs/tests/39_arena_alias_write_rederivation.md#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等)；用户已确认运行期写独占方向、B.1 方案 (a) 与指针 `==` 总原则见[附录 B.6](#b6-用户确认2026-11-17)，细化建议见 [§3.3.6](#336-细化规则确认记录s1s5-已确认)；定点复核通过后随 `S2.3` 前置批次 2B′ 合入）。§2.1、§2.2 `@spin if` / `@spin expr` / `@spin fn` 语义由 [`P-30`](../../../specs/proposal/spin_metaprogramming_proposal.md) 接续。下一行是此前的状态记录。
> **状态（2026-11-10 核对）**：§2.3、§3.1、§3.2 已合入（S2.0）。§3.4 语句级 `@safe` 已拍板，**待合入**。§3.3 `arena []T` / `arena(mut) []T`：[39 号](../../../specs/tests/39_arena_alias_write_rederivation.md)重新推演已过独立复审（39 号附录 A），切片模型乙与窄化警告协议已裁定（2026-11-02，P-21 附录 B 第 A3 项），P-21 附录 E 认定可按批次 2B′ 在 S2.3 前合入——**待合入**，未见整节拍板记录，合入前须用户确认。`@spin if` / `@spin fn` 语义留到阶段 3 之后。下一行是此前的状态记录。
> **状态**：**§2.3、§3.1、§3.2 已合入 next/00、next/04、next/09（2026-11-02，S2.0）**；**§3.4 语句级 `@safe` 已拍板，待合入（2026-11-02）**；**§3.3 复审通过后发现依据有误，§3.3.1 已更正，待增量复验（[39 号](../../../specs/tests/39_arena_alias_write_rederivation.md)）**；§2.1、§2.2 `@spin if` / `@spin fn` 语义待阶段 3 之后修订（须解决与 P-17 CTFE 的关系；诊断码不预占）
> **优先级**：**P1（文法单一真值源 `next/00` 附录 B 未决项清零）**
> **建议实施阶段**：**阶段 2（`S1-8` Arena 文本/切片分配随 S2.3 落地；`try` 与 `@spin dsl` 文法裁剪随 `grammar-sync` 落地；`@spin if`/`@spin fn` 随阶段 3/4 落地）**
> **关联规范卷**：[`../next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) §1.2 / §3.6 / 附录 A.7 / 附录 B.2、[`../next/04_arena.md`](../specs/next/04_arena.md) §2.4、[`../next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md)

---

## 1. 背景与动机

在 [`next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) 与 [`next/04_arena.md`](../specs/next/04_arena.md) 中，还残留着最后几项尚未闭环的语法与元编程边界问题：

1. **`@spin` 编译期元编程缺乏安全边界定义**：
   * `next/00` §3.6 与附录 A.7 列出了 `@spin if`、`@spin expr`、`@spin fn`、`@spin dsl`，[`next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md) 列出了 `@apply(<spin_fn>)`；
   * 若允许不受限的 AST 宏变形或任意图灵完备 DSL（`@spin dsl`），将严重破坏代码的局部可预测性，导致大模型幻觉率（`SHR`）飙升，重蹈 C++ 模板元编程与 Rust 复杂过程宏的覆辙。
2. **`next/00` 附录 B.2 第 1 条与第 6 条长期挂账**：
   * **第 1 条（`try` 关键字去留）**：`try` 占据了 49 个全局保留字之一，但在全规范中既无产生式也无语义定义；
   * **第 6 条（`DslRule` 无产生式）**：`@spin dsl` 在 EBNF 中仅有一个空的 `DslRule` 占位符。
3. **`next/04` 与 `core/01` 之间的 `S1-8` 构造头冲突**：
   * [`core/01_types.md`](../specs/core/01_types.md) §1.2 明确规定 `str` 是视图，不可作为构造头（报 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`）；
   * 但 [`next/04_arena.md`](../specs/next/04_arena.md) §2.4 却残留了 `new arena(a) str { raw }` 的写法（在 [`docs/plan/next_full_implementation_plan.md`](../../../../plan/next_full_implementation_plan.md) §8.1 中登记为 `S1-8` 待裁定）。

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

### 2.3 `@spin dsl` 与 `@apply` 的阶段 2 暂置及 2026-11-17 用户重评说明（原销项 `next/00` 附录 B.2 #6）

> **2026-11-17 用户重新评估与范围说明**：用户 2026-11-17 重新评估后认定 `S2.0` 对 `@spin dsl` 的永久裁撤不再成立；同日在 [`P-30`（`spin_metaprogramming_proposal.md`）](../../../specs/proposal/spin_metaprogramming_proposal.md) `v2` 方案讨论中进一步确定：鉴于 `@spin dsl` 涉及元语言、跨包卫生与 `.jni` 契约配对等高复杂度设计，`P-30 v2` 暂缓不做 `@spin dsl`（聚焦前四类核心编译期场景：`@spin if`、`const fn` / `const { ... }`、`@spin fn<T>` 模板与 `@spin for $i` `.spun` 纺纱），`@spin dsl` 维持暂置、留待后续想透后独立开案。`@apply` 维持退役不变。

* **阶段 2（`S2.0`）历史处置记录**：
  * 从 [`next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) 附录 A.7 中**移除 `@spin dsl` 产生式与悬空的 `DslRule`**，并将上下文关键字表中的 `dsl` 移除；
  * 将 [`next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md) 中的 `@apply(<spin_fn>)` 标记为 **退役/不进入 v1.0**（相等/哈希/格式化已由编译器按规则自动合成；需要读取字段结构与 `@meta` 描述信息生成序列化/ORM/反射表的场景，统一使用 [`P-16`](../../../specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) 定义的 **`@spin for` 编译期结构展开 + `typeinfo<T>()` + `@meta(key[, value])`**，无需黑盒 AST 过程宏）。

---

## 3. 语法与 Arena 遗留项收口

### 3.1 保留字 `try` 的处置（销项 `next/00` 附录 B.2 #1）

* **现状**：`try` 在 `next/00 §1.2` 关键字表中标注为“保留待用：无任何产生式与语义定义”，而错误传播已统一由后缀 `?` 承担，错误捕获已统一由 `catch` 承担。
* **拍板结论**：
  * 将 `try` 从全局保留关键字表中**移除**（保留字总数由 49 个精简为 **48 个**），释放 `try` 作为普通标识符，彻底消除“有保留字却无任何语法语义”的规范悬空项。

### 3.2 Arena 字符串驻留与动态切片分配语法统一（销项 `S1-8`）

* **冲突根因**：
  * [`next/04_arena.md`](../specs/next/04_arena.md) §2.4 曾写有 `val s: arena str = new arena(a) str { raw }`；
  * 这与 [`core/01_types.md`](../specs/core/01_types.md) §1.2 的 `E0315`（`str` 是视图，不可出现在构造头 `T { ... }` 中）直接冲突。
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

#### 3.3.1 前置修复：`arena(mut)` 活跃 `mut` 借用的逐对象写独占登记（L0，2026-11-17 修订）

**缺陷**（2026-11-02 更正，[39 号](../../../specs/tests/39_arena_alias_write_rederivation.md)）：现行规范把“多个 `arena(mut)` 副本交错写”登记为只影响读到的值（core/00 §10.4、core/05 Arena 卡片第 7 行、09 号 S7）。前提是平凡对象不能取视图或借用，但 next/04 §4.2 又允许 `mut self` 方法和 `mut` 实参，两处矛盾。被调方不知道 `self` 来自 arena，字段窄化按名字，若无运行期写独占保护则拦不住别名写：

```jenny fragment
struct Node { o: i64? }

impl Node {
    fn m(mut self, alias: arena(mut) Node) -> i64 ! ArenaError {
        if self.o != null {
            alias.get_mut()?.o = null   // alias 可指向同一对象
            return self.o + 1           // 若无写独占保护，窄化已失效
        }
        return 0
    }
}
// p.get_mut()?.m(p)
```

用两个指向同一位置的 `mut` 形参模拟且无运行期拦截时，`jrt` 报 illtyped（`null + int`）。如果字段是带品牌的 arena 指针，免检访问会解引用空值（推导），违反 Ω₃ 第 3 款。

> **已撤回**：本节原来的反例是枚举载荷类型混淆（`if self.p is P.Ptr(leaf)`）。它不成立：core/02 §4.1 规定 `TrivialCopy` 载荷是按位复制的独立值，别名写碰不到。
> **2026-11-17 按用户确认方向修订（[附录 B.6](#b6-用户确认2026-11-17)，推演见 [39 号 §7](../../../specs/tests/39_arena_alias_write_rederivation.md#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等)）**：原方案直接静态禁止 `arena(mut)` 上的 `mut self` 与 `mut` 实参（报 `E0325`），会让 `arena` 对象上的 `mut self` 方法全部不能调用，损失过多表达力。现按用户确认改为**运行期写独占**（与 `next/03` §8.6 `gc` 访问独占同类）：在 Arena 首块头部维护按条目删除的**活跃 `mut` 根对象首地址小多重集**，配合方案 (a)（整段可写切片不以 `mut` 借用交出）与封闭登记清单，完整保留单对象与单切片元素上的 `mut self` / `mut` 实参，同对象别名冲突先于写入报可恢复级故障 `RUNTIME_BORROW_VIOLATION`。

**机制（Arena 内置按条目删除的活跃 `mut` 首地址小多重集，零对象头）**：

1. **载体、按条目删除与只存 `void* obj`（8B，不存 `size`）的完备性前提**：
   - **载体与非 LIFO 注销**：在每个 Arena 分配器的首块头部 `JnArenaHeader`（`next/04` §3.1 第 233 行）维护一个**按条目删除的活跃 `mut` 借用小多重集**（因同一 `obj` 第二次登记即报错退出，任意时刻在场的 `obj` 地址两两互异；实现上内联 `mut_count: u32` 与 2～4 个 `void* obj` 槽位，更深嵌套时扩小数组；借用结束时**按 `obj` 地址匹配清除对应条目并递减 `mut_count`，不假设只弹栈顶**，以正确处理 `mut` 捕获闭包提前 `drop` 及同串行载体局部纤程在 `.await` 处交错的非 LIFO 释放顺序）。
   - **不存 `size` 的依据（依赖两条封闭前提）**：
     1. **粒度前提（附录 B.1 方案 (a)，用户已确认）**：Arena 内存中的可写单元仅来自 `new arena(a) T`（单对象首地址 `p.obj`）或 `a.alloc_slice_fill` / `alloc_slice_mut`（第 `i` 个元素首地址 `&s.ptr[i]`，与 `s.at(i).obj` 及任意子切片对应元素的地址恒等）；语言无取子字段裸指针 `&p.field` 语法，内联数组禁取切片（`E0325`），且**禁止整段可写切片 `arena(mut) []T`（含带品牌 `*s` 与无品牌 `s.get_mut()?` 绑定）以 `mut` 借用交出**（§3.3.2：不能作 `mut xs: []T` 实参、不能调整段 `[]T` 的 `mut self` 方法、不能被 `fn[mut m]` 捕获）；
     2. **入口封闭前提（下文第 2 条封闭清单）**：一切跨出 `arena(mut)` 胖指针进入普通可写引用的借用均唯一落在**单个顶层对象 `T`** 或**单个切片元素 `T`** 上。因此两处操作触及同一可写单元当且仅当首地址满足 `obj_1 == obj_2`（锁粒度为整对象/整切片元素，与 `next/03` §8.6 引理 W、`next/05` 句柄表项锁及 `rcheck` `D110` 根对象锁同构）。
2. **哪些可写借用进活跃 `mut` 集合（封闭清单，与 `next/04` §4.2 第 339 行及窄化规则逐项对齐）**：
   从 `arena(mut)` 胖指针产生可写访问的语法入口在全语言封闭为以下 6 类：

   | # | 可写借用形态（对齐 `next/04` 第 299、312、339 行与 `core/02` §4.6） | 进活跃 `mut` 集合？ | 登记地址与区间（`core/02` §4.7） | 域读者计数 `KR` | 该绑定/形参字段路径的可空窄化（如 `if x.o != null`） |
   | :-: | :--- | :---: | :--- | :---: | :--- |
   | 1 | 单对象或单切片元素的 **`mut self` 方法接收者**（`p.m()`、`p.get_mut()?.m()`、`s[i].m()`、`s.at(i).get_mut()?.m()`） | **进** | `p.obj` 或 `&s.ptr[i]`；调用入口激活至出口 | 持 `KR` | **允许**（`if self.o != null`）：由活跃 `mut` 集合 + 静态窄化锁保护 |
   | 2 | 单对象或单切片元素的 **`mut` 实参**（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`f(mut s[i].f)`；含 `async fn` 原地借用 `mut` 形参） | **进** | **目标根首地址** `p.obj`（含字段路径 `f(mut p.f)` 同样登记 `p.obj`）或 `&s.ptr[i]`（含 `f(mut s[i].f)` 同样登记 `&s.ptr[i]`）；同步为调用期，`async` 为打包入帧至 `Fiber` 消费/析构完成 | 持 `KR` | **允许**（被调方内 `if param.o != null`）：同上 |
   | 3 | 单对象或单切片元素的 **闭包 `mut` 捕获**（`fn[mut g]()`、`fn[mut e = s[i]]()`） | **进** | `p.obj` 或 `&s.ptr[i]`；闭包构造至闭包析构 / 提前 `drop` | 持 `KR` | **允许**（闭包体内 `if g.o != null`）：同上 |
   | 4 | 绑定到局部的 **单对象 `get_mut()` 可写借用**（`val g = p.get_mut()?` 或 `s.at(i).get_mut()?`） | **进** | `p.obj`（或 `&s.ptr[i]`）；绑定点至词法作用域出口 | 持 `KR` | **允许**（`if g.o != null`，**S2 已确认（2026-11-18，附录 D.4）**）：局部重赋值/转借由静态窄化锁 `E0202` 拦截，外部别名写或二次 `get_mut()` 由活跃 `mut` 集合拦截 |
   | 5 | 绑定到局部的 **整段切片 `get_mut()` 可写借用**（`val m = s.get_mut()?`，`s: arena(mut) []T`）及一切来源含 `m` 的派生 `[]T` 位置（按 `Origin = {m}` 传播，见 §3.3.2） | **不进** | 整段及全部派生 `[]T` 均禁以 `mut` 外发（方案 (a) + D.2，`E0325`）；对 `m[i]`（及派生切片元素 `m2[i]`、`m[a..b][k]`）的单元素 `mut` 借用按第 1～3 项登记目标元素实际首地址，写入过写检查点 | 持 `KR` | **禁止**：全语言切片下标路径 `m[i]` 与 `m[i].o` 永不窄化（报 `E0345`） |
   | 6 | **单次写入的临时左值**（`p.get_mut()?.x = v`、`*p.get_mut()? = v`、`n.f = v`、`s[i].f = v`、`p.set(v)`，即 `next/04` 第 339 行“字段写的左值”） | **不进**（**必过写检查点**） | 不登记：按 `core/02` §3.1 第 7 条先求值右值与左值下标表达式，从写检查点通过到按位写入完成**不运行用户代码、无挂起点** | 持写侧临时 `KR`（无调用/kill 点静态消去） | **不适用**（赋值左值不产生跨语句窄化区） |

   - **进入与退出保序（守恒 `core/04` §7 与 `RV-3`）**：第 1～4 项进入时先校验代际号（无品牌失配返回 `ArenaError.Invalid`）并检查 `table[idx].borrow < u32::MAX`，再查 `JnArenaHeader` 活跃 `mut` 集合——**若 `obj` 已存在，不改计数、不插条目、不进函数体，立即触发可恢复级故障 `RUNTIME_BORROW_VIOLATION`**；未命中时才执行 `table[idx].borrow++` 并插入 `obj`。借用退出时严格逆序：**先从 `JnArenaHeader` 按值移除 `obj`，再执行 `table[idx].borrow--`**（保证借用期间即使无品牌 `BumpArena` 被销毁，首块也因 `borrow > 0` 按 `next/04` §2 第 3 步延迟到移除 `obj` 之后才物理释放）。
   - **内部子路径不重复入集**：已在第 1～4 项登记后的 `self`、`mut` 形参、捕获绑定或单对象局部绑定 `g`，在其内部写字段（`self.o = 1`、`g.o = 1`）或继续向下转借（`inner(mut g)`）属全所有权子路径，由编译期 `A3`（`E0106` / `E0202`）静态保证独占，不经过 `arena(mut)` 检查点、不自冲突。
3. **经 `arena(mut)`（及 `s.get_mut()?` 切片绑定与其 `Origin` 派生切片）的写入检查点**：
   - 经任何 `arena(mut) T`、`arena(mut) []T` 或来源含 `m`（`val m = s.get_mut()?`）的切片位置执行单次写入（`n.f.g = v`、`s[i] = v`、`s[i].f = v`、`m[i] = v`、`m2[i] = v`、`m[a..b][k] = v`、`*x = v`、`x.set(v)`、`lv op= v`），在右值与左值下标子表达式求值完毕后、**实际按位写入内存之前**检查所属 Arena 的 `mut_count`：
     - **快路径（`mut_count == 0`）**：直接按位写入，**0 对象头、0 侧表查找**；
     - **慢路径（`mut_count > 0`）**：在所属 Arena 的活跃 `mut` 集合中比对目标根首地址 `obj`（单对象 `n.obj`，切片元素 `&s.ptr[i]` / `&m.ptr[i]` / `&m2.ptr[i]`）；若命中，**在写入发生前**触发 **`RUNTIME_BORROW_VIOLATION`**（原对象字节完好未变，满足 `core/04` §7.2 可恢复级要求）；若为同 Arena 的其他对象 `p2` 或同一切片的其他下标 `s[j]`（$j \neq i$，`obj` 不同），直接放行、零误伤。
4. **跨挂起点（`.await`）持有 `mut` 借用与跨线程移交（`P-21` 丙）前置条件**：
   - **跨挂起点（S3 已确认（2026-11-18，附录 D.4））**：`async fn` 中跨 `.await` 的第 2、4 项借用，其隐式守卫驻留异步帧字段（`core/02` §3.2 第 197 行）；**挂起期间 `obj` 持续保留在活跃 `mut` 集合中并持有 `KR`**（防止同串行载体上的另一纤程在挂起窗口内经别名写击穿挂起帧内的窄化），完成、取消或故障展开时随帧析构按条目移除；在 `WorkStealing` 池中，因 `arena(mut)` 与隐式守卫均为 `DomainBound`（`¬Send`），跨 `.await` 使帧 `¬Send`，由 `spawn_parallel` 入口静态报 `E0704`（`next/04` §7 第 598 行）。
   - **跨线程移交 `BumpArena`（[`P-21`](../../../specs/proposal/arena_cross_thread_transfer_and_global_table_proposal.md) 丙）前置条件**：未来随 `P-21` 丙放开 `BumpArena`（及品牌宿主）跨线程移交时，发送端的前置条件除域级读者计数 `borrow == 0` 外，**该 Arena 的活跃 `mut` 借用集合必须为空（`mut_count == 0`）**。

| 用法 | 规则 |
| :--- | :--- |
| 读 | 一律复制；带品牌写 `*p`（或字段 `p.f`），无品牌写 `p.get()?` 得到局部副本 |
| 写 | 字段路径赋值，`n.f.g = v`、`n.arr[i] = v`、`s[i] = v`、`s[i].f = v`、`m[i] = v`（`m = s.get_mut()?` 及其 `Origin` 派生切片 `m2[i] = v`、`m[a..b][k] = v`），路径只经 `struct` 字段、元组分量、定长数组/可写切片下标；或整值覆写 `*x = v`（带品牌）/ `x.set(v)`。写入前过所属 Arena 的 `mut_count` 检查点 |
| `mut self` 调用、`mut` 实参、`mut` 捕获、单对象局部 `get_mut()` 绑定 | **单对象与单切片元素允许**（经 `arena(mut, 'a) T`、无品牌 `x.get_mut()?`、字段路径 `f(mut p.f)` / `f(mut s[i].f)`，或可写切片单元素 `s[i]` / `s.at(i)` / 派生切片单元素 `m2[i]`；经只读 `arena T` / `arena []T` 报 `E0324`；**整段可写切片及其 `Origin` 派生切片均禁以 `mut` 交出**，见 §3.3.2）：存活期在所属 Arena 活跃 `mut` 集合登记目标根首地址 `obj` 并持 `KR`，同对象别名写或二次 `mut` 借用触发 `RUNTIME_BORROW_VIOLATION` |
| 视图、借用绑定、`for` 元素借用内联数组、整段可写切片（含 `Origin` 派生）作 `mut` 借用 | **`E0325_ARENA_BORROW_OF_TRIVIAL`**（整段可写切片及其 `Origin` 派生位置复用 `E0325`，**S1 已确认（2026-11-18，附录 D.4）**） |
| 模式匹配 `if n.p is P.Ptr(v)` | `v` 是按位复制的独立值（core/02 §4.1 现行语义），别名写影响不到它 |
| 可空窄化（按路径三类对齐） | ① **经 `arena` 胖指针的字段路径**（`if n.next != null`）：**不窄化**，之后的免检访问报 `E0329`（先写 `val nx = n.next`）；<br>② **切片下标路径**（`s[i]`、`m[i].o`）：**不窄化**，保持全语言 `E0345`；<br>③ **已入集的单对象可写借用路径**（`mut self` 的 `self.o`、`mut` 形参的 `param.o`、`mut` 捕获及单对象局部绑定 `val g = p.get_mut()?` 的 `g.o`，**S2 已确认（2026-11-18）**）：**照常窄化**，由活跃 `mut` 集合 + 静态窄化锁 `E0202` 共同保护 |
| 只读方法、只读实参 | 按位复制后传入（传顶层整对象给 `: T` 形参时带品牌写 `foo(*p)`、无品牌写 `foo(p.get()?)`，不写 `*` 报 `E0216`，与 `P-28` 一致） |
| 相等 / 哈希 | 按用户 2026-11-17 确认的指针 `==` 总原则（[附录 B.6](#b6-用户确认2026-11-17)；总则随 [`T-20261117-p28-explicit-deref`](../../../../handoff/T-20261117-p28-explicit-deref.md) 写入 `next/01` §1.2）：`p == t` **比较胖指针身份** `{ idx, gen, obj }`（不读 Arena 块内存；无品牌按 C15 规范化失效视同 `null`，满足 `Eq`、禁 `Hash` 与 `Ord`；带品牌满足指针级 `Eq` + `Hash`）；与值类型 `T` 混写报 `E0345`；**比较所指对象内容**写 `*p == *t`（带品牌）或 `p.get()? == t.get()?`（无品牌） |

**`*x = v` 与 `x.set(v)`**：`arena(mut, 'a) T` 支持 `*x = v` 与 `x.set(v) -> void`；无品牌 `arena(mut) T` 支持 `x.set(v) -> void ! ArenaError`（或 `*x.get_mut()? = v`）。过 `mut_count` 检查点后整值复制，期间不运行用户代码。

**复制消除的义务**：`get()` 和只读调用的复制可以优化掉，但必须同时满足：能证明调用期内没有经其他副本的写入；消除后持读者计数，因为被调方可能销毁域。证明不了就保留复制。否则被调方里的字段窄化会重新暴露上面的缺口（37 号 🟠-1，39 号）。

**受影响的现行规则**：`core/00` §10.4 前提、§11.1 `A3` 与 §11.2 `A9`（Arena 可写借用在跨共享边入口由 `A9` 活跃 `mut` 集合保证、内部子路径由 `A3` 保证），`core/05` Arena 卡片第 6、7、8、15、17 行，`next/04` §0.1 第 35 条（其“struct”列举与 §4.2 公式不一致，以公式为准，`enum` 可写）、§4.2 表第 2 行与“已知边界”段（改为同对象活跃 `mut` 借用期内别名写触发 `RUNTIME_BORROW_VIOLATION`），`next/08` §4 第 203 行 `RUNTIME_BORROW_VIOLATION` 判定列，09 号 S7，[39 号 §7](../../../specs/tests/39_arena_alias_write_rederivation.md#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等)。

#### 3.3.2 `arena []T` 与 `arena(mut) []T`（2026-11-02 增补可写切片、`alloc_slice_fill`、`empty_slice`、`s.at(i)` 与窄化警告协议；**注：§3.3 整体由 [`P-35`](./brandless_arena_and_safe_direct_access_proposal.md)（2026-11-24 拍板，`S2.3-1b`/`S2.3-1d` 落地）局部修订——移除品牌、默认轨只读借用入 `active_reads` 且冲突返 `ArenaError.Borrowed`、第 ① 类窄化禁令改码 `E0345`**）

`arena []T` / `arena('a) []T` 与可写版本 `arena(mut) []T` / `arena(mut, 'a) []T` 均与 `arena str` 物理同构（推导依据见 [39 号推演 §3.3–§3.4](../../../specs/tests/39_arena_alias_write_rederivation.md)，已通过独立复审；用户已拍板模型乙 + 窄化警告协议）。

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
| 元素写入 | 仅 `arena(mut, 'a) []T`（或无品牌 `s.get_mut()?` 借用绑定）支持沿固定布局路径写入：`s[i] = v`、`s[i].field = v`、`s[i].arr[j] = v`（写入前按元素首地址 `&s.ptr[i]` 过所属 Arena 的 `mut_count` 检查点，期间持域级读者计数 `KR`，单次写无调用/kill 点时静态消去 `KR`）；经只读 `arena []T` 写入或调 `mut self` 报 `E0324_ARENA_WRITE_THROUGH_READONLY`；对可写切片**单个元素** `s[i]`（或 `s.at(i)`）调 `mut self` 方法、作 `mut` 实参或闭包 `mut` 捕获合法，按 §3.3.1 在所属 Arena 活跃 `mut` 集合登记元素首地址 `&s.ptr[i]` 并持 `KR` 计数 |
| 无品牌 `s.get_mut()?` 绑定、整段可写切片 `mut` 禁令与按来源传播规则（附录 B.1 方案 (a) + 附录 D.2 + 附录 F，S1 已确认，S4/S5 待确认） | • **`s.get_mut()?`（`s: arena(mut) []T`）的绑定类型与能力**：运行期校验 `s` 非空且代际号匹配（失配返回 `ArenaError.Invalid`），产出表面静态类型为 `[]T` 的**局部可写切片借用绑定** `m`（同 `next/04` §4.1 第 299、312 行与 `core/02` §4.1 第 294 行：不引入新类型，`Origin = {m}` 局部令牌，从它派生的子视图逃出函数报 `E0328`，存活期持域读者计数 `KR`，`m` 自身不入活跃 `mut` 集合）。允许在 `m` 上：① 沿固定布局路径写元素与字段（`m[i] = v`、`m[i].field = v`、`m[i].arr[j] = v`，每次写入以 `&m.ptr[i]` 过 `mut_count` 检查点）；② 对**单个元素** `m[i]` 调 `mut self` 方法、作 `mut` 实参或 `mut` 捕获（登记 `&m.ptr[i]`）；③ 按位复制读元素、`for x in m`、调 `[]T` 只读方法或借出只读 `: []T` 视图（借出只读视图适用下方窄化警告协议，并依赖 [`core/02` §3.5 第 276、285 行](../specs/core/02_ownership_and_borrowing.md#L276-L285) 保证被调方无法把只读视图转成可写——见 [39 号 §7.1.3 W6](../../../specs/tests/39_arena_alias_write_rederivation.md#713-完备性穷举能改写-arena-内对象或切片元素的全部途径)，现行编译器漏检已登记台账 `D233`，须在 `S2.3` 前修复）；<br>• **“arena 可写切片”身份的传播规则（回应附录 D.2 与附录 F M1/M2/F.3 #1，方案比较与推荐）**：<br>  - **现行检查器实测说明（基线 `35a59c9d` / `f530a110`，回应附录 F M1）**：原探针 [`p15`](../../../../tests/2026-11-22_p07_d2_arena_probes/p15_copy_mut_arg.jn)、[`p16`](../../../../tests/2026-11-22_p07_d2_arena_probes/p16_subslice_mut_arg.jn) 的 `subslice_var_mut` 与 [`p17`](../../../../tests/2026-11-22_p07_d2_arena_probes/p17_fn_return_mut_arg.jn) 中的 `m` 均为**只读形参** `m: []Node`，它们在现行检查器下零诊断通过的原因是与 Arena 无关的通用漏洞 **`D233`**（只读视图经 `var` 转存或结构体转手后变为可写，复核探针见 [`2026-11-22_p07_d2_review_probes/`](../../../../tests/2026-11-22_p07_d2_review_probes/results.txt) `q1`～`q5`）；按 `core/02` §3.5 第 276、285 行，这些只读形参写法本就该报 `E0106` 被拒绝。**方案 ① 真正要处理的是 `m` 本身可写时的派生**（对应 `val m = s.get_mut()?`；以可写源 `mut m: []Node` 模拟，实测基线 `35a59c9d`，归档于 `p16` 的 `subslice_mut` 与补充探针 [`p15b`](../../../../tests/2026-11-22_p07_d2_arena_probes/p15b_copy_mut_writable.jn)、[`p16b`](../../../../tests/2026-11-22_p07_d2_arena_probes/p16b_subslice_writable.jn)、[`p17b`](../../../../tests/2026-11-22_p07_d2_arena_probes/p17b_fn_return_writable.jn)，全部退出码 `0` 零诊断放行）：当 `m` 本身可写时，转存 `var m2: []Node = m`、子切片 `m[1..3]` 与经函数返回派生 `var m3 = id_slice(m)` 在普通 `[]T` 上均合法，若只认 `m` 这个绑定名就会绕过方案 (a) 并漏过写检查点，必须靠来源传播拦住整段 `mut` 外发；<br>  - **方案 ①（推荐，本稿正文采用）——按来源传播（复用局部令牌 `Origin = {m}`）**：将 `m` 标记为“Arena 可写切片源令牌”（附带其所属 Arena 标识），沿 `core/03` 既有 `Origin` 与 `FlowImpl` / `FlowContract` 规则自动传播（不建平行传播表）。**凡 `Origin` 集合包含任一 Arena 可写切片源令牌 `m` 的 `[]T` 位置**——涵盖：① 复制 / 别名绑定（`val m2 = m`、`var m2: []T = m`）；② `var` 重绑定与分支合流（`m2 = m`、`if c { m } else { other }`）；③ 子切片（`m[a..b]`、`m.slice(start, len)`）；④ 经函数调用返回的派生切片（`val m3 = id_slice(m)`）——**全部继承两项规则**：(1) **禁止整段以 `mut` 借用交出**（不得作 `mut` 实参、不得调整段 `[]T` 的 `mut self` 方法含 `mut dyn`、不得被 `fn[mut ...]` 捕获），违者按 **S1（用户 2026-11-18 已确认）** 统一报 **`E0325_ARENA_BORROW_OF_TRIVIAL`**；(2) **下标写入（`m2[i] = v`、`m[a..b][k] = v`、`m3[i] = v`）必以目标元素实际首地址过所属 Arena 的 `mut_count` 写检查点**，单元素 `mut` 借用（`f(mut m2[i])`、`m2[i].edit()`）按该元素实际首地址登记入活跃 `mut` 集合并持 `KR`。<br>  - **复合载体（`struct` / 元组 / 定长数组 / 可空值）处理（回应附录 F M2，二选一比较，列 §3.3.6 `S4` 待确认）**：当把派生切片装进复合值（如 `var w = W { s: m }`）再将整个复合值作 `mut` 实参、`mut` 捕获或 `mut self` 接收者交出时，二选一方案如下：<br>    • **选项 (a)（推荐，本稿正文暂采，待确认 `S4`）**：复合值（`struct`、元组、定长数组、可空值）中任何来源含 `m` 的视图字段/分量，一律严格按 [`core/02` §3.5 第 276 行](../specs/core/02_ownership_and_borrowing.md#L276)（“`p` 可写；视图路径默认只读”）与第 285 行处理——**明确不存在可写视图字段例外**，经视图字段写入元素（`w.s[0] = v`）或将 `w.s` 作 `mut` 实参均静态报 `E0106`（由 `D233` 修复在被调方定义处统一拦住）。**推荐理由**：与全语言 `core/02` 第 276 行口径一致、零 Arena 特例，且不误杀只改写复合值其他非视图字段的合法调用（例如 `struct Cursor { s: []Node, pos: isize }; advance(mut c)` 只改 `c.pos`、只读 `c.s`）。*（与 `D233` 关系：[`T-20261122-d233-readonly-view-write`](../../../../handoff/T-20261122-d233-readonly-view-write.md) 第 0 步若就“哪些视图可写”请用户裁定，本选项要求来源含 `m` 的视图字段不设可写例外；若用户裁定放开一般可写视图字段，则须维持来源含 `m` 的视图字段只读或改采选项 (b)。）*<br>    • **选项 (b)（备选）**：把整段禁令从 `[]T` 扩充至“类型含 `[]T` 分量且该分量 `Origin` 含 `m`”的复合位置（将此类 `w` 作 `mut` 实参、`mut` 捕获、`mut self` 接收者时报 `E0325`）。**权衡**：不依赖 `D233` 是否允许可写视图字段例外，规则自闭合；代价是会拒绝上述只改非视图字段的合理 `mut` 传递。<br>  - **分支合流与多 Arena 合流（回应附录 F.3 #1，二选一比较，列 §3.3.6 `S5` 待确认）**：① 当分支合流或 `var` 重绑定使 `Origin` 同时含 Arena 切片与普通切片（`{m, v}`）时，静态保守按方案 (a) 拒绝整段 `mut` 外发（`E0325`），运行期下标写保守检查所属 `m` 的 Arena；② 当合流来源包含**两个及以上不同 Arena 的可写切片令牌**（如 `val cur = if c { m_a } else { m_b }`，`Origin = {m_a, m_b}`）时，因 `[]T` 运行期不带 Arena 标识、写检查点只能依静态来源令牌定位 Arena，二选一方案如下：<br>    • **选项 (i)（推荐，本稿正文暂采，待确认 `S5`）——运行期检查全部候选 Arena 的活跃 `mut` 集合**：对 `cur[i] = v` 执行写检查点（及对 `cur[i]` 发起单元素 `mut` 借用登记）时，遍历静态 `Origin` 集合中的每个候选 Arena（写检查点快路径逐一判 `mut_count == 0`，典型 2 次整数判零；凡 `mut_count > 0` 的候选 Arena 均比对目标元素首地址 `&cur.ptr[i]`；单元素 `mut` 借用则向每个候选 Arena 登记并逆序释放，或按地址归属块检查——因不同 Arena 的内存块物理互不相交，`&cur.ptr[i]` 绝不会与其他 Arena 内的合法对象地址碰撞，零误报、零假阴性）。**推荐理由**：完整保留 `if c { m_a } else { m_b }` 合流后下标写的表达力，快路径仅多一次整数判零；<br>    • **选项 (ii)（备选）——静态拒绝多 Arena 合流后的下标写与单元素 `mut` 借用**：当 `[]T` 位置的 `Origin` 跨越 $\ge 2$ 个不同 Arena 可写切片源令牌时，仅允许只读访问，对其下标写或单元素 `mut` 借用静态报 `E0325`（提示在各自 `if` 分支内完成写入）。**权衡**：检查点与登记目标永为单个 Arena，代码生成最简单，代价是牺牲跨 Arena 合流后的下标写。<br>  - **方案 ① 总体优点**：完整保留无害的切分与只读复用（`val sub = m[1..3]` 传给只读算法或按元素 `sub[k] = v` 写入），零新语法，同时彻底封死经辅助函数返回的间接绕过；<br>  - **方案 ②（备选，对照表达力影响）——直接禁止复制与子切片作 `mut`**：禁止 `m` 赋给 `var` 可写绑定、禁止复制 `m`、禁止子切片 `m[a..b]` 作 `mut` 实参。**表达力代价与缺口**：不仅使合法的“先切子切片 `val sub = m[1..3]` 再传给只读算法或按元素写”被迫退回手算偏移，而且仍挡不住“把可写 `m` 传给辅助函数 `id_slice(m)` 返回 `[]T` 后再赋给 `var m3` 传 `g(mut m3)`”的间接路径（`p17b`）——要封死 `p17b` 仍必须借助 `Origin` / `FlowImpl` 追踪，因此方案 ① 更完整、规则更统一；<br>• **禁止整段可写切片以 `mut` 借用交出（方案 (a) + D.2）与已确认违例码（S1）**：对带品牌 `s: arena(mut, 'a) []T`（含 `*s`）、无品牌绑定 `val m = s.get_mut()?` 及一切 `Origin` 含 `m` 的派生 `[]T` 位置，**严禁作为 `mut` 实参传出（`f(mut m)`、`f(mut *s)`、`f(mut m2)`、`f(mut m[1..3])`、`f(mut m3)`）、严禁调整段 `[]T` 的 `mut self` 方法（含擦除为 `mut dyn Trait`）、严禁被闭包可变捕获（`fn[mut m]` / `fn[mut m2]`）**（注：将变量槽位 `var s: arena(mut) []T` 传给 `rebind(mut s: arena(mut) []T)` 仅改写调用方栈上 24B 胖指针槽位本身，合法）。**违例码（S1 已确认，2026-11-18，附录 D.4）**：统一复用 **`E0325_ARENA_BORROW_OF_TRIVIAL`**（`next/08` 第 101 行），附定制修复提示：改传 `arena(mut) []T` / `arena(mut, 'a) []T` 胖指针并在被调方内按下标写，或对单元素 `s[i]` / `s.at(i)` 做 `mut` 借用；<br>• **`next/10` 中 `[]T` 方法逐个可用性核对**：现行 [`next/10` 表 4](../specs/next/10_builtins_registry.md#L197-L204) 在 `[]T`（`Slice<T>`）上共登记 **8 个内建方法**——`len(self)`（第 197 行）、`is_empty(self)`（第 198 行）、`slice(self, start: isize, len: isize)`（第 199 行）、`get(self, i: isize)`（第 200 行）、`get_opt(self, i: isize)`（第 201 行）、`to_string(self)`（第 202 行）、`iterate(self)`（第 203 行）、`enumerate(self)`（第 204 行）——**全部为只读 `self` 方法，`next/10` 中 `[]T` 的 `mut self` 内建方法共 `0` 个**；这 8 个只读方法在 `*s` / `s.get()?` / `s.get_mut()?` 及派生子切片上全部可用（受 `E0328` 与窄化警告协议约束）。用户包按 `next/10` §0 第 3 条（第 20 行）为 `[]T` 编写的自定义 Trait `mut self` 方法（如 `impl MyMutTrait for []T { fn edit(mut self) ... }`），在 `arena(mut) []T` / `*s` / `s.get_mut()?` 及一切 `Origin` 含 `m` 的派生位置上**不可用**（报 `E0325`） |
| 取元素指针 `s.at(i)` | `s.at(i: isize)` 检查 `0 <= i < s.len()`（越界触发 `INDEX_OUT_OF_BOUNDS`；若无品牌 `s` 为 `null` 也触发越界，无需查表项），零拷贝返回指向第 `i` 个元素的单对象胖指针 `{ idx: s.idx, gen: s.gen, obj: s.ptr + i }`：在 `arena(mut, 'a) []T` 上返回 `arena(mut, 'a) T`，在 `arena('a) []T` 上返回 `arena('a) T`，在无品牌可空切片上返回对应的 `arena(mut) T` / `arena T` |
| 窄化与取视图（含 `@safe` 警告协议与实现约束，2026-11-17 对齐 `P-25` / `P-28`） | • **显式解引用取视图（无隐式视图转换）**：带品牌只读 `s: arena('a) []T` / `arena('a) str` 经显式前缀 **`*s`**（无品牌经 **`s.get()?` / `s.get_opt()`**）借用为 `[]T` / `str` 视图，持域级读者计数 `KR`（§4.2），无品牌失效得 `ArenaError.Invalid`，**零警告**；直接将 `arena` 切片/字符串传给 `: []T` / `: str` 位置而未写 `*s` 或 `.get()?` 报 **`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`**（与 `P-25` 禁隐式借用视图、`P-28` 显式 `*expr` 统一）；<br>• **可写切片窄化与取视图**：可写 `arena(mut, 'a) []T` / `arena(mut) []T` 允许隐式降级（窄化）为只读胖指针 `arena('a) []T` / `arena []T`（及展宽为无品牌 `arena []T`），也允许经显式 **`*s`**（带品牌）或 **`s.get()?`**（无品牌）借用为只读 `[]T` 视图；<br>• **窄化/取视图默认警告与消警协议**：在 `arena(mut) []T`（含品牌版）窄化为只读 `arena []T` 或经 `*s` / `s.get()?`（及 `s.get_mut()?` 借出只读 `[]T`）的位置，编译器发出默认警告（警告码在合入时由 `next/08` 分配，不预占），提醒此处只读借用不排除其他 `arena(mut) []T` 副本在后续写入，需由用户代码逻辑保证不变性；用户可通过语句级或函数级标注 **`@safe("填充已完成，后续无别名写入")`** 显式申明消除警告（§3.4）；<br>• **两项全语言实现约束（[39 号 §3.3](../../../specs/tests/39_arena_alias_write_rederivation.md)）**：① 原生/C99 后端不得对只读 `[]T` 形参标 `restrict` / `noalias`（仅纯所有权路径的独占 `mut []T` 可标 `restrict`）；② 切片下标路径 `v[i]` 与 `v[i].field` 永不开放可空窄化（保持 `E0345` 拦截） |
| 相等 / 哈希（2026-11-17 按用户确认指针 `==` 总则统一） | • **总则衔接**：按用户 2026-11-17 确认的指针类型 `==` 总原则（[附录 B.6](#b6-用户确认2026-11-17)；`heap` / `borrow` / `handle` 与 `next/01` §1.2 总则由 `P-28` 落地单 [`T-20261117-p28-explicit-deref`](../../../../handoff/T-20261117-p28-explicit-deref.md) 落地，本节落地 `arena` 族），**`arena str` 不开特例**，与 `arena []T`、`arena T` 一样只比较胖指针身份 `{ idx, gen, ptr, len }`（是否指向同一 Arena 的同一段切片/字节串，绝不读取 Arena 块内存；两次独立分配 `a.alloc_str("x") == a.alloc_str("x")` 为 `false`）：<br>  - 带品牌 `arena('a) []T` / `arena('a) str`（及 `arena(mut, 'a) []T`）身份稳定，满足指针级 **`Eq` + `Hash`**（不满足 `Ord`）；<br>  - 无品牌 `arena []T` / `arena str`（及 `arena(mut) []T`）按 C15 规范化（空值与已失效值均视同 `null`，两个空/失效指针相等，不读已释放内存），内建满足 **`Eq`**、**不满足 `Hash` 与 `Ord`**（作 `<K: Hash>` / `<K: Ord>` 实参报 `E0515`，防失效跳变破坏哈希键，关闭 37 号 🟠-2；外层无钩子 `struct`/`enum` 仍可自动合成 `Eq` 并继承 `next/01` §1.2 单调跳变例外）；<br>• **与 `str` / 字面量 / `[]T` 混写诊断**：`arena str`（含带品牌版）与 `str` 或字符串字面量混写 `==` / `!=`（如 `p == "x"`，同理 `arena []T` 与 `[]T` 混写）因类型不兼容静态报 **`E0345_TYPE_MISMATCH`**，修复建议指向显式解引用：**带品牌提示改写 `*p == "x"`，无品牌提示改写 `p.get()? == "x"`**；<br>• **按内容比较（元素序列 / 字节序列相等）**：统一先显式解引用为 `[]T` / `str` 视图再比较——**带品牌写 `*p == *t`**，**无品牌写 `p.get()? == t.get()?`**。`next/04` §6.5 第 584 行的 `arena str` 条款同步改写 |
| 逃逸 | 同 `arena T`：不带品牌逃逸须 `@safe`（§4.7） |

#### 3.3.3 裁撤冻结 `Vec`、非平凡对象与推翻已拍板规则汇总

- `Vec<U>` 统一按 `NeedsDrop` 不满足 `ArenaStorable`，报 `E0327`；`new arena(a) own v` 对 `Vec` 不再成立；
- 结构归纳的基例加 `arena []U` 与 `arena(mut) []U`，去掉 `Vec<U>`。此后 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`，next/04 §4.2 的“非平凡”一行消失；
- `new arena(a) T { ... }` 一律产出 `arena(mut) T`（品牌化时 `arena(mut, 'a) T`）；
- `E0323` 只剩 `arena(mut) str`（`arena str` 恒只读）；
- 读者计数 `KR` 的持有者收窄为：`get_mut()` 局部绑定（单对象 `g` 与切片 `m`）、单次写临时左值（可按 §4.5 消去）、活跃 `mut` 借用（单对象/单元素的 `mut self`、`mut` 实参、`mut` 捕获）、以及从 `arena str` / `arena []T` / `arena(mut) []T` 派生的只读视图。

**推翻已拍板的规则清单**（均已获用户裁定确认）：
1. **裁撤冻结 `Vec` 与非平凡 Arena 对象**（推翻 `next/04` §0.1 第 34、35、37、39 条相关内容，2026-11-02 用户裁定同意），并结束 `next/04` 附录 B 第 22 条“待实测”的挂账；
2. **§3.3.1 由静态禁止外发改为运行期写独占**（推翻 2026-11-02 对 §3.3.1“用 `E0325` 静态禁止 `arena(mut)` 发起 `mut self` / `mut` 实参 / `mut` 捕获”的拍板；2026-11-17 用户确认改为首块头部活跃 `mut` 集合 + 方案 (a) 整段切片禁 `mut` 交出，见[附录 B.6](#b6-用户确认2026-11-17)）；
3. **`arena str`（及 `arena []T`）的 `==` 由“按内容”改为“按指针身份”**（**推翻 [`next/04` §6.5 第 584 行](../specs/next/04_arena.md#L584)“相等 / 哈希：按内容，与 `str` 一致”**；2026-11-17 用户确认指针 `==` 总原则与验收线评估，见[附录 B.6](#b6-用户确认2026-11-17)）：改后 `a.alloc_str("x") == a.alloc_str("x")` 由 `true` 变为 `false`，按内容比较统一显式写 `*p == *t`（带品牌）或 `p.get()? == t.get()?`（无品牌）。

**代价**：内联数组不能再取视图（`E0325`），先复制或改用 `arena []T`；整段可写切片不能作 `mut []T` 外发；`get()` 和只读调用都是按位复制。AST 节点的复制成本为目标值（待实测，S2.3 回填）。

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
| next/04 | §0.1（第 34、35、37、39 条标注废止；第 43 条与 §6.5 第 584 行 `arena str` 相等/哈希标注改写）、§1.1 第 2a 条、§1.2、§3.1（`JnArenaHeader` 内置按条目删除的活跃 `mut` 借用小多重集）、§4.1（`s.get_mut()?` 可写切片借用绑定与方案 (a) 禁令）、§4.2（6 类可写借用封闭清单与写检查点）、§5 示例、§6.2、§6.5、§7（跨 `.await` 与 `P-21` 丙前置 `mut_count == 0`）、§8.2（删除）、§9、附录 B 第 20、22 条、附录 D |
| core/00 | §1 域表、§3.2 表示矩阵、§10.4 前提、§11.1 `A3` 与 §11.2 `A9`（写明 Arena 可写借用在跨共享边入口由 `A9` 运行期活跃 `mut` 集合保证、内部子路径由 `A3` 保证） |
| core/05 | Arena 卡片（§6）第 6、7、8、11、15、16、17 行（第 7、17 行补活跃 `mut` 集合写独占与单次无活跃 `mut` 时交错写边界） |
| next/00 | §1.7.1 组合矩阵增 `arena []T`、`arena(mut) []T`、`arena('a) []T`、`arena(mut, 'a) []T` |
| next/01 | §1.2 `Eq`/`Hash` 矩阵增补 `arena` 族指针身份判等规则（带品牌 `Eq + Hash`、无品牌 C15 规范化 `Eq` 且禁 `Hash`；内容相等写 `*p == *t` / `p.get()? == t.get()?`；衔接 [`T-20261117-p28-explicit-deref`](../../../../handoff/T-20261117-p28-explicit-deref.md) 写入的指针 `==` 总则）；**§1.2 第 2 条“三大数学契约义务”（第 85 行）中 `Eq` 单调跳变例外由“唯一例外是弱柄 `handle T`”扩充至弱柄 `handle T` 与无品牌 `arena` 族（`arena T`、`arena(mut) T`、`arena []T`、`arena(mut) []T`、`arena str`），含自动合成进外层 `struct` / `enum` 的情形**；§4.3 谓词表、§3.2.1 类型键 |
| next/08 | `E0323` 收窄为 `arena(mut) str`；`E0325_ARENA_BORROW_OF_TRIVIAL` 保持原名并覆盖整段可写切片及一切 `Origin = {m}` 派生位置以 `mut` 借用交出（**S1 已确认（2026-11-18，附录 D.4）**）；`E0216` 覆盖 `arena` 族隐式脱壳进入 `T` / `[]T` / `str` 位置（引导写 `*p` / `p.get()?`）；`E0345` 对 `arena str` 与 `str`/字面量（及 `arena []T` 与 `[]T`）混写 `==` 给出 `*p == "x"` / `p.get()? == "x"` 修复提示；分配 `arena(mut) []T` 窄化警告码（合入时由 `next/08` 分配，不预占）；§4 第 203 行 `RUNTIME_BORROW_VIOLATION` 判定列增补 Arena 活跃 `mut` 借用冲突，并新增 `ARENA_SLICE_BAD_LENGTH` |
| next/10 | `arena []T`、`arena(mut) []T`、`alloc_slice`、`alloc_slice_fill`、`alloc_slice_mut`、`empty_slice`、`at`、`set` 及切片方法；`FaultCode` 枚举同步新增 `ARENA_SLICE_BAD_LENGTH` |
| 编译器 | **前置依赖：`S2.3` 落地前须先修复台账 `D233`**（只读视图经 `var` 转存或结构体转手后可写，修复单 [`T-20261122-d233-readonly-view-write`](../../../../handoff/T-20261122-d233-readonly-view-write.md)）；`verify/predicates.ts` 的 `FROZEN_STORABLE`；`decl_check` / `ownership_checker` 复用 `Origin = {m}` 传播“Arena 可写切片”身份（覆盖复制、`var` 重绑定、子切片、函数返回派生，以及经用户确认后的 `S4` 复合载体与 `S5` 多 Arena 合流策略），实现方案 (a) 整段切片禁 `mut` 外发（`E0325`）、字段路径 `f(mut p.f)` 登记根地址、三类可空窄化对齐与 `E0106` 不误拦经 `arena(mut)` 的写（37 号 🟡-2）；`tests/predicates` 的 `Vec<i64>` 翻转 |
| `jrt` 与区分语料 | `compiler/runtime/jrt.ts` 与 `backend/js/gen.ts` 独立建模每个 Arena 的按条目删除活跃 `mut` 集合、域读者计数 `KR` 与写检查点；语料与 `exec_tests` 必须覆盖能区分对错的四类格：① **同对象冲突格**（`mut self`、`mut` 实参含字段路径 `f(mut p.f)`、`mut` 捕获、单对象局部 `val g = p.get_mut()?` 存活期经另一副本写字段 / `set` / 二次 `get_mut()` / 派生切片写 `m2[i] = v` 报 `RUNTIME_BORROW_VIOLATION`，且原值未变）；② **异对象与同切片异下标放行格**（`s[2]` 处于活跃 `mut` 期间写 `s[1]` 或写同域另一对象 `p2` 正常通过并断言新值）；③ **非 LIFO 释放格**（两闭包捕获不同元素 `mut` 后先 `drop` 前者，前者恢复可写、后者仍受保护）；④ **整段切片 `mut` 外发与只读视图/复合载体拒绝格**（`s.get_mut()?`、`*s`、`var m2 = m; g(mut m2)`、`g(mut m[1..3])`、`var m3 = id_slice(m); g(mut m3)` 作 `mut` 实参、调整段 `mut self` Trait 方法、`mut` 捕获均静态报 `E0325`；`*s` 或 `m` 以只读实参传给 `h(xs: []T)`，`h` 内 `var w = xs; w[0] = v` 静态报 `E0106`；复合载体 `var w = W { s: m }; g(mut w)` 按 `S4` 推荐选项 (a) 验证 `g` 内 `w.s[0] = v` 报 `E0106`、仅改非视图字段放行，若最终裁定选项 (b) 则在 `g(mut w)` 报 `E0325`），以及 `E0323-N1` 改用 `arena(mut) str` |

#### 3.3.6 细化规则确认记录（S1～S5 已确认）

以下 `S1`～`S3` 已于 **2026-11-18 经用户全部按推荐方案确认**（原文见[附录 D.4](#d4-用户确认-336-的-s1s32026-11-18)）；`S4`～`S5` 为按[附录 F](#附录-fd2d3-修订定点复核claude-acceptance2026-11-22)（M2、F.3 #1）新增的细化项，已于 **2026-11-22 经用户按推荐方案确认**（见[附录 I](#附录-i用户确认-s4s52026-11-22)）：

| 编号 | 细项 | 确认方案（本稿正文采用） | 备选方案 | 状态 |
| :-: | :--- | :--- | :--- | :---: |
| **S1** | 违反方案 (a) 将整段可写切片（`arena(mut, 'a) []T` / `*s` / `s.get_mut()?` 及一切 `Origin = {m}` 派生位置）作为 `mut` 实参、调整段 `mut self` 方法或 `mut` 捕获时的编译期诊断码 | **复用 `E0325_ARENA_BORROW_OF_TRIVIAL`**（`next/08` 第 101 行，原职责即拦截 Arena 平凡存储上不允许的借用形态；附定制提示引导改传 `arena(mut) []T` 胖指针或对单元素 `s[i]` / `s.at(i)` 做 `mut` 借用） | 新开专用诊断码（原建议名 `ARENA_WHOLE_SLICE_MUT_BORROW`） | **已确认（2026-11-18）** |
| **S2** | 单对象局部绑定 `val g = p.get_mut()?`（已登记入活跃 `mut` 集合）上的字段路径可空窄化（`if g.o != null`） | **允许窄化**（与 `mut self` 体内 `self.o`、`mut` 形参 `param.o` 一致；局部重赋值/转借由静态窄化锁 `E0202` 保护，外部胖指针别名写由活跃 `mut` 集合拦截） | 仍入活跃 `mut` 集合，但规定 `g.o` 不窄化 | **已确认（2026-11-18）** |
| **S3** | 单串行载体（`ThreadPinned` / `StrandSerial`）的 `async fn` 中跨 `.await` 持有 Arena `mut` 借用（如 `val g = p.get_mut()?` 跨 `.await` 或异步 `mut` 实参） | **允许**：隐式守卫驻留异步帧字段（`core/02` §3.2 第 197 行），挂起期间 `obj` 持续留在活跃 `mut` 集合并持 `KR`（释放时按 `obj` 条目删除，兼容纤程交错；`WorkStealing` 仍由 `DomainBound` `E0704` 静态拒绝） | 静态禁止 Arena `mut` 借用跨越 `.await`（类比 `E0705_LOCK_ACROSS_AWAIT`） | **已确认（2026-11-18）** |
| **S4** | 复合载体（`struct` / 元组 / 定长数组 / 可空值）装入来源含 `m` 的视图分量后再以 `mut` 交出（如 `var w = W { s: m }; g(mut w)`，附录 F M2） | **选项 (a)（推荐）**：复合值中来源含 `m` 的视图字段一律按 [`core/02` §3.5 第 276 行](../specs/core/02_ownership_and_borrowing.md#L276)“视图路径默认只读”处理、**不设可写视图字段例外**（`g` 内写 `w.s[0] = v` 或传 `mut w.s` 由 `D233` 修复静态报 `E0106`，同时允许 `g` 正常修改 `w` 的其他非视图字段；与 [`T-20261122-d233-readonly-view-write`](../../../../handoff/T-20261122-d233-readonly-view-write.md) 第 0 步口径联动） | **选项 (b)**：将整段禁令扩充到“类型含 `[]T` 分量且该分量 `Origin` 含 `m`”的复合位置（`g(mut w)` / `fn[mut w]` / `w.mut_method()` 直接报 `E0325`，不依赖 `D233` 对可写视图字段的口径，代价是拒绝仅改非视图字段的 `mut` 传递） | **已确认（2026-11-22）** |
| **S5** | 多 Arena 合流后来源为 `{m_a, m_b}`（含 $\ge 2$ 个不同 Arena 的可写切片令牌，如 `val cur = if c { m_a } else { m_b }`）时的下标写与单元素 `mut` 借用处理（附录 F.3 #1） | **选项 (i)（推荐）**：运行期检查静态 `Origin` 中**全部候选 Arena** 的活跃 `mut` 集合（快路径逐一判 `mut_count == 0`，慢路径按目标元素首地址 `&cur.ptr[i]` 比对，不同 Arena 地址互不相交零误报；保留跨分支合流后下标写表达力） | **选项 (ii)**：静态拒绝来源跨越 $\ge 2$ 个不同 Arena 的 `[]T` 绑定进行下标写或单元素 `mut` 借用（报 `E0325`，仅允许只读访问，提示在各分支内完成写入） | **已确认（2026-11-22）** |

### 3.4 语句级 `@safe` 与消警范围（2026-11-02 用户拍板，待合入；**注：本节由 [`P-35`](./brandless_arena_and_safe_direct_access_proposal.md)（2026-11-24 拍板，`S2.3-1d` 落地）局部修订——退役 `W0204`、`@safe` 扩充放行 `E0329` 并统一函数级与语句级均不进入嵌套闭包体**）

**动机**：窄化警告（§3.3.2）要在某一条语句上消除，而 `@safe` 现在只能写在函数上，会把整个函数的同类警告都消掉。需要一个精确到语句的写法。

**取舍（AGENTS §4 第 1 条）**：保 A（不新造语法，复用 `@safe`）和 B（只有编译器证不出的警告才能消，理由必填并进审计）；不涉及 C，标注不影响代码生成和运行期检查。

#### 3.4.1 哪些警告可以消

警告分三类，只有第三类能用 `@safe` 消除：

| 类别 | 警告 | 处理 |
| :--- | :--- | :--- |
| 写法问题 | `W0203`、`W0302`、`W0303`、`W0304`、`W0305`、`W0708` | 改写法，`@safe` 不生效 |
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
val curve: arena(mut, 'a) []i32 = a.alloc_slice_fill(levels, i32 { 0 })
fill_curve(curve)

@safe("填充已完成，此后没有 arena(mut) 副本写入")
val ro: arena('a) []i32 = curve        // 消除窄化警告

val other: arena('a) []i32 = curve     // 没有标注，照常警告

@safe("这里没有需要消除的警告")
val n: isize = curve.len()             // 无效的 @safe

@safe("理由")
if n > 0 { use_view(*curve) }          // E0112：不能写在 if 上

@safe("")
val v: []i32 = *curve                  // E0112：理由必填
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

1. **[`next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md)**：
   * §1.2：删去未使用的保留字 `try`（50 → 49，已合入）与上下文关键字 `dsl`；
   * §3.6 & 附录 A.7：明确 `@spin if` / `@spin expr` / `@spin fn` 规则，移除 `@spin dsl` 与 `DslRule`；
   * 附录 B.2：关闭第 1 条（`try`）与第 6 条（`DslRule`）。
2. **[`next/04_arena.md`](../specs/next/04_arena.md)**：
   * §2.4：将 `new arena(a) str { raw }` 统一替换为 `a.alloc_str(raw)`，关闭 `S1-8`（已合入）；
   * `arena []T` 与写限定的触点见 §3.3.5。
3. **[`next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)**：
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

### A.4 2026-11-17 用户拍板修订记录

1. **放开 `arena(mut)` 的 `mut self` 与 `mut` 实参（修订 §3.3.1）**：取消原 A.1 第 1 条静态拒绝 `mut self` / `mut` 实参的 `E0325` 改义；改为对齐 `next/03 §8.6`（`gc` 域访问独占），在每个 Arena 分配器内部（`JnArenaHeader` / `ArenaTable[idx]`）维护按根对象首地址 `void* obj`（8B，无需 `size`）索引的活跃 `mut` 借用小栈。`mut_depth == 0` 时写入走零开销快路径；活跃 `mut` 借用期间经另一 `arena(mut)` 别名写入或重入同一根对象 `obj` 触发可恢复级故障 `RUNTIME_BORROW_VIOLATION`；`E0325_ARENA_BORROW_OF_TRIVIAL` 保持原名原义不变。
2. **统一 `arena X` 为指针相等与显式 `*` 解引用（修订 §3.3.2、§3.4.6，对齐 `P-25` / `P-28`）**：
   - `p == t` 在 `arena T`、`arena []T`、`arena str` 上统一比较胖指针身份（不解引用读 Arena 块内存；无品牌按 C15 规范化失效视同 `null`，满足 `Eq`、禁 `Hash`；带品牌满足指针级 `Eq + Hash`）；按所指内容比较统一写 `*p == *t`（带品牌）或 `p.get()? == t.get()?`（无品牌）；
   - 带品牌 `s: arena('a) []T` / `arena('a) str` 借出 `[]T` / `str` 视图统一写显式前缀 `*s`（无品牌写 `s.get()?`），取消隐式视图转换（未写 `*` 报 `E0216`）。

---

## 附录 B：§3.3 2026-11-17 修订复审（`claude-acceptance`，2026-11-17）

- **对象：** `00b60957` 对 §3.3.1（活跃 `mut` 借用小栈）与 §3.3.2（`arena X` 指针身份判等、显式 `*s`）的修订。附录 A 与 39 号复审的是修订前的静态方案（禁止 `arena` 位置外发），本附录只看新内容。
- **方法：** 对照 39 号推演、next/04 §4.1～§4.2（第 299、312、339 行）、next/03 §8.6、next/08 §4（第 203 行），逐条推演。`arena` 仍在门禁里，**本附录的反例都是纸面推导，没有可运行的探针**。39 号第 4 行的别名写击穿窄化，`jrt` 已实测过（39 号附录 A 表第 4 行），本附录不重复。
- **结论：须修订，不能按现稿作为 `S2.3` 前置合入。** 方向（用运行期写独占代替静态禁止外发）可行，与 `gc` 的 KB 同类；但 §3.3.1 的完备性论证有两处缺口，L0 机制的纸面推演也没补。2 Major（B.1、B.2）、1 Major（B.3）、4 Minor，另有 2 项请用户确认（B.5）。

### B.1 Major：“一切 `mut` 借用都归结到单个首地址”不成立——整段切片的可写借用

- §3.3.1 第 1 条的完备性前提是：经 `arena(mut)` 的读写或 `mut` 借用，都唯一归结到顶层对象或**单个**切片元素的首地址 `obj`，所以小栈只存 `void* obj`、按 `obj` 相等比较就够。
- 但 §3.3.2“元素写入”一行允许**无品牌 `s.get_mut()?` 借用绑定**沿固定布局写入，next/04 第 339 行又说可写借用可以作 `mut` 实参。如果整段可写切片能以 `mut` 借用交出（`s.get_mut()?` 绑定作 `mut xs: []T` 实参，或可写切片的 `mut self` 方法），登记进栈的只能是切片起点 `s.ptr`。
- **反例（推导）：**
  1. 被调方持有 `mut xs: []T`，调 `xs[2].m()`。这是普通 `mut self`，不经过 `arena(mut)`，不登记。
  2. `m` 体内 `if self.o != null { … }`。
  3. 其间别名 `s2.at(2)`（另一个 `arena(mut) []T` 副本）写 `o = null`，检查点比对的是 `&s.ptr[2]`，与栈里的 `s.ptr` 不等，放行。
  4. 窄化被击穿，正是 39 号第 4 行同一个问题。
- **要求，二选一：**
  - **(a)** 禁止整段可写切片以 `mut` 借用交出：`mut` 借用只能落在单个元素 `s[i]` / `s.at(i)` 上，整段只能读（`*s` / `s.get()?` 只读视图，按模型乙）。`s.get_mut()?` 的绑定类型与允许的用法要写明，并给出违例码；
  - **(b)** 登记 `(ptr, len)` 区间、按区间重叠比对。这推翻“不存 `size`”，快慢路径的代价要重估。

  验收线建议 (a)：与 39 号“下标路径永不窄化”同口径，代价最小。

### B.2 Major：登记集合没写全——局部 `get_mut()` 可写借用绑定

- 小栈只登记“`mut self` 调用、`mut` 实参、`mut` 捕获”（第 2 条）。next/04 第 339 行列出的可写借用还有一种：**绑定到局部的可写借用**（`val g = p.get_mut()?`），第 312 行说它“是自己的来源根”。
- **反例（推导）：** `val g = p.get_mut()?; if g.o != null { alias.get_mut()?.o = null; return g.o + 1 }`。
  - `g` 没进栈；`mut_depth == 0` 时别名写走快路径，直接放行；
  - `g.o` 能不能窄化，§3.3.1 表里“窄化”一行只说“`arena` 字段路径不窄化”“`mut self` 方法体内 `self.o` 照常窄化”，**没说 `get_mut` 绑定的字段路径算哪一种**；
  - 若照常窄化，就与 B.1 同样被击穿。
- **要求：** 把“哪些可写借用进栈”写成封闭清单，并与“哪些路径可以窄化”逐项对齐。验收线建议：凡 next/04 第 339 行列出的可写借用一律进栈，包括局部 `get_mut()` 绑定；`p.get_mut()?.x = v` 这种单次写入的临时左值可以除外，因为写入期间不运行用户代码。另一种做法是明确 `get_mut` 绑定的字段路径不窄化。

### B.3 Major：新的 L0 机制没有纸面推演，39 号的结论被推翻却只加了一行注

- 39 号 §3 与附录 A 的结论是“禁止 `arena` 位置外发，是代价最小且保住全语言 A3（可写即独占）的闭合方案”。新方案改成：A3 在 `arena` 上由运行期检查保证，冲突时报可恢复故障。这改变了 A3 在 `arena` 域上的成立方式，属于 L0 改动。
- 39 号、37 号只在卷首各加了一行注，没有推演。
- **要求：** 按[规范变更 SOP](../../../../rules/spec_change_sop.md) §3 第 1 步补纸面推演（可以写成 39 号增量，或新编号），至少覆盖：
  - Ω₃ 与 A3 在新机制下的论证，含 B.1、B.2 修好以后的完备性；
  - 冲突检出点一定先于写入（“写入前”），故障后状态完好，满足 core/04 §7 可恢复级的回滚要求；
  - 嵌套与非 LIFO 的释放顺序（B.4 第 1 条）；
  - 与域销毁、`KR` 计数的交互；
  - 与 next/03 §8.6 KB 的异同。KB 也登记读访问，本方案只登记 `mut`，要说明为什么只读一侧不需要：读是按位复制，加上模型乙的两条约束。
- `core/00` A3 的表述、core/05 Arena 卡片要随之写清“由运行期写独占保证”，列进 §3.3.5 触点。

### B.4 Minor

1. **“小栈”的释放顺序：** `mut` 捕获的闭包可以提前 `drop`；局部纤程在 `.await` 处交错时，借用的结束顺序也不是 LIFO。应写成按条目标识删除的小多重集，不能只弹栈顶；跨挂起点持有 `mut` 借用时的行为也要写明。
2. **`jrt` 触点缺失：** §3.3.5“编译器”一行没有 `jrt`。按“`jrt` 是裁判”的原则，`jrt` 要独立建模活跃 `mut` 借用与写检查点，并在语料里有能区分对错的格：同对象别名写报 `RUNTIME_BORROW_VIOLATION`；异对象、同切片异下标不报。
3. **next/01 §1.2“三大数学契约”的例外：** 现行写“唯一例外是弱柄 `handle T` 的 `Eq`”。无品牌 `arena X` 按 C15 规范化判等后，同样有“失效后跳变为相等”的性质，例外要扩到它们，含合成进外层结构体的情形。列进 §3.3.5 的 next/01 一行。
4. **P-21 丙的前置条件：** 跨线程移交 `BumpArena` 时活跃 `mut` 栈必须为空。现在不放开 `Send`，但 P-21 丙补推演时要引用这一条，建议在本节写一句。

### B.5 请用户确认（不是缺陷）

1. **§3.3.1 方向本身：** 2026-11-02 拍板的是静态禁止外发（`E0325` 改义）；现稿改为运行期检查。修订记录写“2026-11-17 用户拍板修订”，提交来自 `antigravity`（`00b60957`），交接里只写“来源：用户直接指示”，验收线没有看到裁定原文，请用户确认。
2. **`arena str` / `arena []T` 的 `==` 从“按内容”改为“按指针身份”：** next/04 第 584 行现行写“相等 / 哈希：按内容，与 `str` 一致”。改后，`a.alloc_str("x") == a.alloc_str("x")` 由真变假，同内容比较要写 `*p == *t`。这推翻了现行规则，同样请用户确认；确认后它属于“推翻已拍板规则”，要写进 §3.3.3 的列表。

### B.6 用户确认（2026-11-17）

- **B.5 第 1 项：** 用户确认 §3.3.1 改用运行期写独占，原因是静态禁止外发会让 `arena` 对象上的 `mut self` 方法全部不能调用，损失太多表达力。B.1～B.3 按此方向修订，不回到静态方案。
- **B.5 第 2 项：** 用户 2026-11-17 定总原则：`arena` / `heap` / `handle` / `gc` T 这类写法在语义上是指针，`==` 比较指针，不比较内容；要比较内容必须显式解引用。这条规则要在各存储域之间理顺。`arena str` 是否开特例，交验收线评估。
- **验收线评估（待用户确认）：**
  - **`arena str` 不开特例，与 `arena T` / `arena []T` 一样比较指针身份。** 理由：
    1. 无品牌 `arena str` 可能已失效，按内容比较就要读可能失效的块；`==` 又不能失败，只能把失效当 `null` 处理，“两个已失效的不同字符串按内容相等”比按身份相等更难解释；
    2. `arena str` 与 `str` / 字面量混写（`p == "x"`，最常见的写法）是类型不符（`E0345`），修复建议指向 `*p == "x"`，不会悄悄出错。真正可能悄悄出错的只有“两个 `arena str` 互比”；
    3. 开特例就要回答 `arena []T`、`arena T` 为什么不开，规则又不统一了。
  - **唯一所有者的指针不提供 `==`：** `heap T` 与主柄 `handle(own) T` 是唯一所有者，两个不同的值永远不指向同一对象，比较身份恒为假，没有用处。建议报错，不给恒假的 `==`：`heap T` 维持现行 `E0216`，提示写 `*a == *b`；主柄维持现行 `E0339`，提示写 `a.weak() == b.weak()`。这与“`==` 不隐式解引用”一致，只是这两类不提供身份比较。
  - **guard `borrow T` / `borrow(mut) T`** 同理不提供 `==`，内容比较写 `*g == *h`（P-28）。
  - **共享引用**（`gc T`、`arena` 族、弱柄 `handle T`，以及后续的 `shared(mode) T`、`raw T`）比较身份：
    - 会因失效跳变的（无品牌 `arena`、弱柄 `handle T`，C15 规范化）满足 `Eq`、不满足 `Hash`；
    - 身份稳定的（带品牌 `arena`、`gc T`，非移动回收）满足 `Eq` + `Hash`；
    - `gc(weak) T` 现行“不开放 `Eq`”（next/01 §1.2），随 `S2.4` 再定。
  - 各卷落地：`arena` 随本节（`S2.3` 前置）；`heap` / `borrow` 随 P-28（`S2.2b`）；`gc` 随 `S2.4`；`shared` 随 `S3`；`raw` 随 `S4.1`。next/01 §1.2 加一行总则：存储 / 引用构造器类型的 `==` 只比较指针，不解引用。
- **用户 2026-11-17 确认：** 按上面的评估执行；B.1 取方案 (a)：`mut` 借用只落在单个元素上，整段可写切片不能以 `mut` 借用交出。修订交 `antigravity`（[`T-20261117-p07-33-revision`](../../../../handoff/T-20261117-p07-33-revision.md)）。

---

## 附录 C：修订对账表

- **修订任务**：[`T-20261117-p07-33-revision`](../../../../handoff/T-20261117-p07-33-revision.md)（起草者 `antigravity`，2026-11-17）
- **状态**：**修订完成，待 `claude-acceptance` 定点复核**（附录 A、附录 B 评审原文保持只读未改）

| 评审项 | 级别 | 附录 B / B.6 意见与用户确认要点 | 修订落点与处理方式 |
| :--- | :-: | :--- | :--- |
| **B.1** | Major | 整段可写切片若能以 `mut` 借用交出（如 `s.get_mut()?` 作 `mut xs: []T` 实参），栈中只登记起点 `s.ptr`，别名写 `s2.at(2)` 比对 `&s.ptr[2] != s.ptr` 放行，击穿 `xs[2].m()` 内的字段窄化；用户确认取**方案 (a)**（整段切片不以 `mut` 交出） | 1. **§3.3.1 第 1 条**：将方案 (a)（整段可写切片不以 `mut` 交出）与封闭登记清单写为“只存 8B `void* obj`、不存 `size`”的充要前提；<br>2. **§3.3.2 新增“`s.get_mut()?` 绑定与整段可写切片 `mut` 禁令”行**：写明 `val m = s.get_mut()?` 为表面静态类型 `[]T` 的局部可写切片借用绑定（`Origin = {m}`，持 `KR`，不入活跃 `mut` 集合），允许沿固定布局写元素/字段及对单元素 `m[i]` 做 `mut` 借用，**禁止**作 `mut` 实参、调整段 `mut self` 方法（含 `mut dyn`）或 `mut` 捕获；建议违例复用 `E0325_ARENA_BORROW_OF_TRIVIAL`（列 §3.3.6 `S1` 待确认）；<br>3. **逐个核对 `next/10` 表 4（第 197–204 行）的 `[]T` 方法**：列出全部 8 个内建方法（`len`、`is_empty`、`slice`、`get`、`get_opt`、`to_string`、`iterate`、`enumerate`），确认现行 `next/10` 中 `[]T` 的 `mut self` 内建方法为 `0` 个（8 个只读方法均可用；用户自定义 `impl Trait for []T` 的 `mut self` 方法按方案 (a) 不可用）；<br>4. **39 号 §7.6 第 11 行**：用现行 `checkModule` + `jrt` 实测复现 `mut xs: []Node` 同底击穿反例 |
| **B.2** | Major | 进栈清单漏掉 `next/04` 第 339 行的“绑定到局部的可写借用”（`val g = p.get_mut()?`），且未对齐 `g.o` 能否可空窄化 | 1. **§3.3.1 第 2 条**：建立与 `next/04` 第 299、312、339 行及 `core/02` §4.6 逐项对齐的 **6 类可写借用封闭表**——单对象/单元素的 `mut self`（#1）、`mut` 实参（#2）、`mut` 捕获（#3）与单对象局部 `val g = p.get_mut()?`（#4）一律进活跃 `mut` 集合并持 `KR`；整段切片局部 `val m = s.get_mut()?`（#5）与单次写入临时左值 `p.get_mut()?.x = v`（#6）不进集合（#6 理由：从写检查点通过到按位写入完成不运行用户代码、无挂起点），但每次按元素/对象写入前必过写检查点；并明确已入集借用的内部子路径归静态 `A3` 管辖、不自冲突；<br>2. **§3.3.1 用法表“可空窄化”行**：按三类路径对齐（`arena` 胖指针字段路径不窄化 `E0329`；切片下标路径 `s[i]`/`m[i].o` 不窄化 `E0345`；第 1～4 类单对象可写借用路径允许窄化，其中 `g.o` 窄化作为推荐方案列 §3.3.6 `S2`）；<br>3. **39 号 §7.6 第 12 行**：补 `checkModule` + `jrt` 模拟实测 |
| **B.3** | Major | 新 L0 机制改变 `A3` 在 `arena` 上的成立方式，缺少纸面推演；`core/00` `A3` / `core/05` 触点未列清 | 1. **[39 号 §7](../../../specs/tests/39_arena_alias_write_rederivation.md#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等)**：补齐完整 L0 增量推演——§7.1 论证 `A9`（跨共享边入口）+ `A3`（内部全所有权子树）两层不变式 M 及 W1～W5 五类写入途径封闭完备性；§7.2 论证冲突检出严格先于修改表项/写入内存，满足 `core/04` §7 可恢复级零脏写回滚；§7.3 推导闭包提前 `drop` 与跨 `.await` 纤程交错；§7.4 推导借用期间销毁域时先删 `JnArenaHeader` 条目后减 `KR` 保住 `RV-3`；§7.5 对照 `next/03` §8.6 KB 说明 Arena 只登记 `mut` 不登记读的三点依据；§7.6 逐行对照原 §2 表 #1～#10、新增 #11～#14（区分 `jrt` 实测与推导）及 37 号 `R1`～`R17`；<br>2. **§3.3.1 末段与 §3.3.5 触点表**：补齐 `core/00` §11.1 `A3` / §11.2 `A9` 与 `core/05` Arena 卡片第 6、7、8、15、17 行 |
| **B.4-1** | Minor | 闭包提前 `drop` 与局部纤程在 `.await` 交错导致释放顺序非 LIFO；跨挂起点行为未写 | **§3.3.1 第 1、4 条与 39 号 §7.3**：将“小栈”改为**按条目删除的活跃 `mut` 借用小多重集**（按 `obj` 地址匹配清除槽位并递减 `mut_count`，不假设只弹栈顶）；写明跨 `.await` 时隐式守卫驻留异步帧字段，挂起期间持续保留 `obj` 与 `KR`（`WorkStealing` 由 `E0704` 拒绝；单载体跨 `.await` 策略列 §3.3.6 `S3`） |
| **B.4-2** | Minor | §3.3.5 缺 `jrt` 触点与区分对错的语料格 | **§3.3.5 新增“`jrt` 与区分语料”行**：要求 `jrt.ts` / `gen.ts` 独立建模按条目删除的活跃 `mut` 集合、`KR` 与写检查点，并列出同对象冲突、异对象/同切片异下标放行、非 LIFO 释放、整段切片 `mut` 外发拒绝四类区分格 |
| **B.4-3** | Minor | `next/01` §1.2 第 85 行“三大数学契约”的 `Eq` 例外需从“唯一是弱柄”扩到无品牌 `arena` 族 | **§3.3.5 `next/01` 行**：明确将 `next/01` §1.2 第 85 行 `Eq` 单调跳变例外扩充至弱柄 `handle T` 与全部无品牌 `arena` 族（含自动合成进外层 `struct` / `enum` 的情形） |
| **B.4-4** | Minor | 跨线程移交 `BumpArena`（`P-21` 丙）要求活跃 `mut` 集合为空 | **§3.3.1 第 4 条与 §3.3.5 `next/04` 行**：写明 `P-21` 丙跨线程移交 `BumpArena`（及品牌宿主）的前置条件包含 `mut_count == 0` |
| **B.6 #3** | 用户确认 | 指针类型 `==` 总原则：`arena str` 不开特例；带品牌 `Eq + Hash`，无品牌 C15 规范化 `Eq`、禁 `Hash`；推翻 `next/04` 第 584 行；混写报 `E0345` | 1. **§3.3.1 / §3.3.2“相等 / 哈希”行**：按用户确认改写，引用 `P-28` 落地单（[`T-20261117-p28-explicit-deref`](../../../../handoff/T-20261117-p28-explicit-deref.md)）的总则，写明 `arena str` 不开特例、与 `str` / 字面量混写报 `E0345` 并提示写 `*p == "x"`（带品牌）或 `p.get()? == "x"`（无品牌）；<br>2. **§3.3.3“推翻已拍板的规则清单”第 3 条**：正式列入推翻 `next/04` §6.5 第 584 行（“按内容，与 `str` 一致”） |

---

## 附录 D：§3.3 修订定点复核（`claude-acceptance`，2026-11-17）

- **对象：** `0c973e8f`（§3.3.1～§3.3.6、附录 C）与 39 号 §7。
- **结论：B.1～B.4 与 B.6 第 3 条都已落实；新发现 1 项 Major（D.2），修好后可作为 `S2.3` 前置合入。** §3.3.6 的 S1～S3 是细化建议，按交接单要求没有写成已拍板，需要用户确认。

### D.1 核对

| 项 | 结论 |
| :-- | :-- |
| B.1 | 方案 (a) 写成“不存 `size`”的两条前提之一；`s.get_mut()?` 的能力、禁令、违例码（S1 建议复用 `E0325`）写明。`next/10` 里 `[]T` 的内建 `mut self` 方法确为 0 个，用户包自定义 trait 的 `mut self` 方法也纳入禁令。成立，另见 D.2 |
| B.2 | 6 类封闭清单与 next/04 第 299、312、339 行逐项对齐，局部 `get_mut()` 单对象绑定进集；窄化按三类路径对齐。成立 |
| B.3 | 39 号 §7 覆盖六点：不变式 M 与 W1～W5 穷举、先检后写的原子次序、非 LIFO 与跨 `.await`、借用期销毁域的保序、与 KB 对照、原表逐行。推导链条完整 |
| B.4 | 按条目删除的小集合、`jrt` 触点与四类区分语料格、next/01 第 85 行例外扩展、P-21 丙 `mut_count == 0` 前置，都已写入 |
| B.6 第 3 条 | 指针 `==` 总原则、推翻 next/04 第 584 行、混写 `E0345`，都已写入 §3.3.2、§3.3.3 |
| 实测复现 | 39 号 §7.6 第 12～14 行在 `develop`（`7353a32a` 之后无编译器改动）上复现：异下标 `elem_narrow(mut v[2], mut v[1])` 得 42；同下标、同对象两种写法绕过检查器后 `jrt` 都报 `null + int`（检查器对同根双 `mut` 报 `E0106`，所以是“模拟”，与文中说法一致） |
| 裁定表述 | 只把附录 B.6 已确认的内容写成“用户已确认”；S1～S3 标为待确认 |

### D.2 Major：`s.get_mut()?` 绑定 `m` 的“arena 可写切片”身份没有规定怎样随复制与子切片传播

- §3.3.2 规定 `m` 的表面静态类型就是 `[]T`，不引入新类型。整段禁令和写检查点都挂在“`m` 这个绑定”上。
- 但现行检查器对普通 `[]T` 允许三种写法（本次实测，`develop`）：
  - `var m2: []T = xs` 之后写 `m2[0] = …`；
  - 把 `m2` 作 `mut` 实参；
  - 把子切片 `mut xs[1..3]` 作 `mut` 实参。
- 套到 `m` 上，`var m2 = m; g(mut m2)`、`g(mut m[1..3])` 就绕过了方案 (a)；`m2[i] = v` 也可能不过写检查点。这正是附录 B.1 要堵的那条路。
- **要求：** 把“arena 可写切片”身份写成按来源传播的规则，不只认绑定名。可以复用已有的 `Origin = {m}` 局部令牌：凡来源含 `m` 的 `[]T` 位置（复制、`var` 重绑定、子切片 `m[a..b]`），都要过写检查点，都不能作 `mut` 实参、调整段 `mut self`、被 `mut` 捕获。也可以简单规定 `m` 不能被复制给可写绑定、不能取子切片作 `mut`。39 号 §7.1.3 的 W3、§7.6 第 11 行补对应一行；§3.3.5 的区分语料第 ④ 类补 `var m2 = m; g(mut m2)` 与 `g(mut m[1..3])` 两格。

### D.3 Minor

1. 39 号 §7.6 第 11～14 行引用的 `jrt` 模拟程序没有入库，只在任务日志里描述。建议放进探针目录，附运行命令。
2. 第 2 类的 `mut` 实参例子只写了 `f(mut *p)`、`f(mut s[i])`。字段路径 `f(mut p.f)` 是否同样登记根地址 `p.obj`，按 §3.3.1 第 3 条“目标根首地址”的口径应当是，建议明写。

### D.4 用户确认 §3.3.6 的 S1～S3（2026-11-18）

用户回复“按推荐”，三项都取 §3.3.6 中正文已采用的推荐方案：

| 编号 | 确认的方案 |
| :-: | :--- |
| **S1** | 违反方案 (a)（整段可写切片作 `mut` 实参、调整段 `mut self`、被 `mut` 捕获）时，复用 `E0325_ARENA_BORROW_OF_TRIVIAL`，并附定制提示：改为对单元素 `s[i]` / `s.at(i)` 做 `mut` 借用 |
| **S2** | 单对象局部绑定 `val g = p.get_mut()?` 上的字段路径允许可空窄化（`if g.o != null`），与 `mut self`、`mut` 形参一致 |
| **S3** | 单串行载体（`ThreadPinned` / `StrandSerial`）的 `async fn` 中，允许跨 `.await` 持有 Arena `mut` 借用。挂起期间对象留在活跃 `mut` 集合中，释放时按条目删除；`WorkStealing` 仍报 `E0704` |

**对正在进行的 D.2 修订的影响：** D.2 新增的“来源含 `m` 的位置不得作 `mut` 交出”，违例码按 S1 用 `E0325`。§3.3.6 表格的状态改为“已确认（2026-11-18）”，由 `T-20261118-p07-d2-revision` 随修订一并改。

---

## 附录 E：D.2、D.3 修订对账表（`agy-code`，2026-11-22）

- **修订任务**：[`T-20261118-p07-d2-revision`](../../../../handoff/T-20261118-p07-d2-revision.md)（分支 `P07-D2`，起点 `develop` = `f530a110`）
- **编号说明**：按交接单第 5 条核对，附录 E 未被占用，故紧接附录 D 顺编为“附录 E”（不跳过空号）。附录 A～D 原文保持只读一字未改。
- **状态**：**修订完成，待定点复核**

| 交接单 / 附录 D 项 | 级别 | 要求要点 | 修订落点与处理方式 |
| :--- | :---: | :--- | :--- |
| **D.2（传播规则）** | Major | 把“arena 可写切片”身份写成按来源传播（或直接禁止），两种写法比较后给出推荐；按 S1 复用 `E0325` | **§3.3.1 第 2/3 条 & §3.3.2**：详细比较方案 ①（按 `Origin = {m}` 传播，推荐采用）与方案 ②（直接禁止复制/子切片，说明表达力代价与挡不住函数返回派生 `p17`），锁定凡 `Origin` 含 `m` 的 `[]T` 位置（复制、`var` 重绑定、子切片 `m[a..b]`、经函数返回派生）均禁整段 `mut` 外发（报 `E0325`）且元素写入必过所属 Arena 写检查点 |
| **D.2（39 号与区分语料）** | Major | 39 号 §7.1.3 W3 补传播情形；§7.6 补一行并修订第 11 行；§3.3.5 第 ④ 类补 `var m2 = m; g(mut m2)` 与 `g(mut m[1..3])`；现行检查器表现须实测并与推导单列 | 1. **[39 号 §7.1.3 W3](../../../specs/tests/39_arena_alias_write_rederivation.md#713-完备性穷举能改写-arena-内对象或切片元素的全部途径)** 补全按 `Origin = {m}` 传播的全部四类派生情形；<br>2. **[39 号 §7.6](../../../specs/tests/39_arena_alias_write_rederivation.md#76-原-2-用例表110与本轮新增场景1115逐行对照)** 修订第 11 行并新增第 15 行，实测 `p15`/`p16`/`p17` 在 `f530a110` 上均退出码 `0`（零诊断放行），修订后推导结论单列；<br>3. **§3.3.5 第 ④ 类区分语料** 补齐 `var m2 = m; g(mut m2)`、`g(mut m[1..3])`、`var m3 = id_slice(m); g(mut m3)` 及 `m2[i] = v` |
| **D.4（S1～S3 已确认）** | 确认同步 | 将 §3.3.6 状态改为“已确认（2026-11-18）”，正文同步 S1 复用 `E0325`、S2 允许 `g.o` 窄化、S3 允许单载体跨 `.await` | **§3.3.1、§3.3.2、§3.3.5、§3.3.6**：§3.3.6 标题与表格均改为 `已确认（2026-11-18）`，正文同步去除“建议/待确认”措辞 |
| **D.3 #1（探针入库）** | Minor | 把 39 号 §7.6 第 11～14 行引用的 `jrt` 模拟程序放进探针目录，附运行命令和输出 | 建档 [`docs/tests/2026-11-22_p07_d2_arena_probes/`](../../../../tests/2026-11-22_p07_d2_arena_probes/results.txt)，含 `p11`～`p17` 七个 `.jn` 探针、`run_probes.mjs` 一键脚本及 `f530a110` 实测 `results.txt`；39 号 §7.6 第 11～15 行逐一链接 |
| **D.3 #2（字段路径 `mut` 实参）** | Minor | 第 2 类 `mut` 实参写明字段路径 `f(mut p.f)` 登记根地址 `p.obj` | **§3.3.1 第 2 条表第 2 行、用法表与 §3.3.5 区分语料第 ① 类**：明写 `f(mut p.f)` / `f(mut s[i].f)` 登记目标根首地址 `p.obj` / `&s.ptr[i]` |

---

## 附录 F：D.2、D.3 修订定点复核（`claude-acceptance`，2026-11-22）

- **对象：** `cbed76d2`（分支 `P07-D2`，起点 `f530a110`）：§3.3.1、§3.3.2、§3.3.5、§3.3.6、附录 E，39 号 §7.1.3 与 §7.6，探针目录 `2026-11-22_p07_d2_arena_probes/`。
- **方式：** 逐项对照附录 D 与交接单核对正文；在导出副本上复跑 `p11`～`p17`；另写 5 个复核探针（[`docs/tests/2026-11-22_p07_d2_review_probes/`](../../../../tests/2026-11-22_p07_d2_review_probes/results.txt)）。编译器与 `develop` `f530a110` 相同。
- **结论：** D.3、D.4 已落实，D.2 的方案比较与推荐成立。但 `p15`～`p17` 的“现行实测放行”被解读错了：它们暴露的是一个与 Arena 无关、范围更大的现有漏洞（台账 `D233`），而 §3.3 的安全论证正依赖这条漏洞所违反的规则。**2 项 Major，修订后验收线逐项核对即可**；`D233` 须在 `S2.3` 之前修复。

### F.1 逐项核对

| 项 | 结论 | 说明 |
| :--- | :---: | :--- |
| D.2 方案比较与推荐 | 成立（附带 F.2） | §3.3.2 比较了方案 ①（按 `Origin = {m}` 传播）与方案 ②（直接禁止），推荐 ① 的理由成立：② 挡不住经函数返回的派生（`p17`），终究要靠 `Origin` 追踪。复制、`var` 重绑定与合流、子切片、函数返回四类都已写入，违例码按 S1 用 `E0325` |
| D.2 39 号与区分语料 | 已补 | §7.1.3 W3 写入四类传播；§7.6 第 11 行修订、新增第 15 行；§3.3.5 第 ④ 类补了 `var m2 = m; g(mut m2)`、`g(mut m[1..3])`、`var m3 = id_slice(m); g(mut m3)` |
| D.4 S1～S3 | 已同步 | §3.3.6 标题与表格改为“已确认（2026-11-18）”，正文去掉“建议”措辞 |
| D.3 #1 探针入库 | 已落实，复跑一致 | 导出副本上复跑：`p11` check 报 `E0202`、`p12`～`p14` check 报 `E0106`；`--unchecked` 运行时 `p11`、`p12`、`p14` 报 `illtyped: null + int`，`p13` pass；`p15`～`p17` check 零诊断。与 `results.txt` 一致 |
| D.3 #2 字段路径 | 已落实 | §3.3.1 第 2 类与用法表写明 `f(mut p.f)` 登记 `p.obj`、`f(mut s[i].f)` 登记 `&s.ptr[i]` |
| 附录 A～D | 未改动 | 与 `f530a110` 逐字比对一致 |
| 附录编号 | 无问题 | 交接单写“附录 F，附录 E 被占用时顺延”；E 当时空着，用 E 符合本意 |

### F.2 Major

**M1：`p15`～`p17` 暴露的是“只读视图可被转成可写”这一通用漏洞（`D233`），不是“只认绑定名 `m`”的问题；§3.3 的安全论证依赖它被修好。**

- 三个探针里的 `m` 都是**只读形参** `m: []Node`（`p16` 的 `subslice_var_mut`、`p15`、`p17`），不是可写切片。它们零诊断，说明的是：只读视图先转存进 `var` 绑定，就能写、能作 `mut` 实参。
- 复核探针确认这是通用问题，与 Arena 无关：
  - `q1`：只读形参直接写 `xs[0] = 9` 报 `E0106`；`q5`：直接作 `mut` 实参报 `E0106`（对照组）；
  - `q2`：`var l: []i64 = xs; l[0] = 9` 零诊断；
  - `q3`（运行实测）：调用方把 `v.as_slice()` 以只读实参传给 `k`，`k` 经 `var` 转存后写入，调用方的 `v[0]` 从 1 变成 9，断言失败；
  - `q4`：只读视图装进结构体 `var w = W { s: xs }` 后 `g(mut w)`，`g` 内写 `w.s[0] = 9` 零诊断。
- core/02 §3 的位置表明文禁止这种写法：第 276 行“视图路径默认只读”；第 285 行“不允许……经只读视图……或只读绑定形成可写位置”。所以这是编译器与规范不一致，验收线已登记为台账 **`D233`**。
- **对本提案的影响：** 39 号 §7.5 第 2 条和 §3.3.2 的模型乙论证，都假设“从 `arena(mut) []T` 借出的只读 `[]T` 视图（`*s`、`s.get()?`，或把 `m` 作只读实参传出）只能读”。如果 `D233` 不修，任何被调方都能 `var w = xs; w[0] = v`，不过写检查点就改写 Arena 元素，甚至改写只读 `arena []T`（绕过 `E0324`）。这条路径方案 ① 管不到：被调方里视图的来源是形参 `In(xs)`，看不到 `m`。
- **要求：**
  1. 39 号 §7.1.3 在 W1～W5 之外补一条：“经只读视图转存为可写绑定或经视图字段写入”，写明由 core/02 第 276、285 行静态排除，并注明当前编译器未实现（`D233`）；
  2. §3.3.2 方案 ① 下的“现行检查器实测”说明，以及 39 号 §7.6 第 15 行“现行实测”一栏改写为：`p15`～`p17` 放行的原因是 `D233`（只读形参转存后可写）；按规范它们本就该被拒绝。方案 ① 要处理的是 `m` 本身可写时的派生（这时转存和子切片是合法的，必须靠来源传播才能挡住整段 `mut` 外发）；
  3. §3.3.5“编译器”一行写明：`S2.3` 落地前须先修复 `D233`；
  4. §3.3.5 区分语料第 ④ 类补一格：`*s`（或 `m`）以只读实参传给 `h(xs: []T)`，`h` 内 `var w = xs; w[0] = v` 报 `E0106`。

**M2：规则只覆盖 `[]T` 位置，复合载体要写清。**

- 方案 ① 写的是“凡 `Origin` 含 `m` 的 `[]T` 位置”。把派生切片装进结构体、元组、定长数组或可空值，再把整个复合值作 `mut` 实参、`mut` 捕获或 `mut self` 接收者交出时，被调方可经视图字段写元素（`q4` 是只读来源的版本；可写来源 `m` 时同理）。
- 按 core/02 第 276 行“视图路径默认只读”，经视图字段的写入本应被拒绝，修好 `D233` 就能挡住。但规范只说“默认”，可写视图字段是否有例外，提案没有交代。
- **要求：** 在 §3.3.2 方案 ① 里明确二选一：(a) 写明复合值中来源含 `m` 的视图字段一律按“视图路径默认只读”处理，引用 core/02 第 276 行，并说明不存在例外；或 (b) 把整段禁令扩到“类型含 `[]T` 分量且该分量 `Origin` 含 `m`”的位置。并在 §3.3.5 第 ④ 类补 `var w = W { s: m }; g(mut w)` 一格。

### F.3 Minor

1. **多 Arena 合流：** 方案 ① 只写了 `{m, v}`（Arena 切片与普通切片合流）时“保守检查所属 `m` 的 Arena”。`[]T` 运行期不带 Arena 标识，写检查点只能靠静态来源令牌找到 Arena。合流成 `{m_a, m_b}`（两个不同 Arena 的可写切片）时，要写明运行期检查全部候选 Arena 的活跃 `mut` 集合，或静态拒绝这种合流后的下标写。

### F.4 结论

- D.3、D.4 通过；D.2 的方向与方案 ① 通过，M1、M2 修订后附对账表，验收线逐项核对即可，不需要再全面复核。
- **`D233` 需要单独排期**：它是现有的 L0 漏洞（只读实参会被被调方改写，`q3` 已在运行中复现），也是 P-07 §3.3 在 `S2.3` 落地的前置依赖。建议作为独立小单排在 `S2.3` 之前。

---

## 附录 G：附录 F 修订对账表（`agy-design`，2026-11-22）

- **修订任务**：[`T-20261122-p07-f-revision`](../../../../handoff/T-20261122-p07-f-revision.md)（分支 `P07-D2`，合入 `develop` `6be33413` 后基线 `35a59c9d`）
- **编号说明**：附录 G 未被占用，紧接附录 F 顺编为“附录 G”。附录 A～F 原文保持只读一字未改（已与 `412001d9` 逐字节比对核验）。
- **状态**：**按附录 F 修订完成，待定点复核**（新增细项 `S4`、`S5` 均标**待确认**；仅沿用附录 B.6 与附录 D.4 的已确认项，无任何未经用户裁定的“已定”表述）

| 附录 F / 交接单项 | 级别 | 要求要点 | 修订落点与处理方式 |
| :--- | :---: | :--- | :--- |
| **M1 #1（39 号 §7.1.3 W6）** | Major | 在 W1～W5 之外补“经只读视图转存为可写绑定，或经视图字段写入”，写明由 `core/02` 第 276、285 行静态排除，并注明当前编译器未实现（`D233`） | **[39 号 §7.1.3](../../../specs/tests/39_arena_alias_write_rederivation.md#713-完备性穷举能改写-arena-内对象或切片元素的全部途径)** 新增 **W6** 行，精确引用 `core/02` §3.5 第 276 行（“`p` 可写；视图路径默认只读”）与第 285 行（“不允许……经只读视图、`borrow T`、只读 `arena T` 或只读绑定形成可写位置”），写明 `D233` 现状与前置修复单 [`T-20261122-d233-readonly-view-write`](../../../../handoff/T-20261122-d233-readonly-view-write.md)；同步在 **39 号 §7.5 第 2 条** 补齐该前提说明 |
| **M1 #2（更正 `p15`～`p17` 解读并补 `mut m` 探针）** | Major | 改写 §3.3.2 方案 ① 下“现行检查器实测”与 39 号 §7.6 第 15 行：明确 `p15`～`p17` 只读形参放行属 `D233`，方案 ① 针对的是 `m` 本身可写时的派生，并补 `mut m: []Node` 版探针 | 1. **探针目录 [`docs/tests/2026-11-22_p07_d2_arena_probes/`](../../../../tests/2026-11-22_p07_d2_arena_probes/results.txt)**：保留原 `p15`～`p17`（标注为只读形参暴露 `D233`）并新增可写源探针 [`p15b_copy_mut_writable.jn`](../../../../tests/2026-11-22_p07_d2_arena_probes/p15b_copy_mut_writable.jn)、[`p16b_subslice_writable.jn`](../../../../tests/2026-11-22_p07_d2_arena_probes/p16b_subslice_writable.jn)、[`p17b_fn_return_writable.jn`](../../../../tests/2026-11-22_p07_d2_arena_probes/p17b_fn_return_writable.jn)，在基线 `35a59c9d` 复跑 `run_probes.mjs`，`p15b`～`p17b` 均退出码 `0`（零诊断放行）；<br>2. **§3.3.2 方案 ① & [39 号 §7.6 第 15 行](../../../specs/tests/39_arena_alias_write_rederivation.md#76-原-2-用例表110与本轮新增场景1115逐行对照)**：区分只读形参 `D233` 放行与可写源 `mut m` 派生放行，实测与推导单列 |
| **M1 #3（§3.3.5 编译器前置 `D233`）** | Major | §3.3.5“编译器”一行写明 `S2.3` 落地前须先修复 `D233` | **§3.3.5“编译器”行**：句首明写 `S2.3` 落地前须先修复台账 `D233` 并链接 [`T-20261122-d233-readonly-view-write`](../../../../handoff/T-20261122-d233-readonly-view-write.md) |
| **M1 #4（§3.3.5 区分语料只读实参转存格）** | Major | §3.3.5 区分语料第 ④ 类补 `*s`（或 `m`）以只读实参传给 `h(xs: []T)`，`h` 内 `var w = xs; w[0] = v` 报 `E0106` | **§3.3.5“`jrt` 与区分语料”第 ④ 类**：已补齐该区分格 |
| **M2（复合载体与 `S4` 待确认）** | Major | §3.3.2 方案 ① 二选一写清复合载体规则并给推荐理由；§3.3.5 第 ④ 类补 `var w = W { s: m }; g(mut w)`；若选 (a) 须在 §3.3.6 登记新细项 `S4`（待确认）并说明与 `D233` 修复单的关系 | 1. **§3.3.2 方案 ①**：显式对比选项 (a)（推荐：复合值中来源含 `m` 的视图字段一律按 `core/02` 第 276 行“视图路径默认只读”处理、不设例外，经视图字段写入报 `E0106`，保留只改非视图字段的 `mut` 传递）与选项 (b)（备选：整段禁令扩至含 `Origin` 含 `m` 视图分量的复合位置，报 `E0325`）；<br>2. **§3.3.5 第 ④ 类**：已补 `var w = W { s: m }; g(mut w)` 格；<br>3. **§3.3.6**：新增 **`S4`（待确认）**；<br>4. **与 [`T-20261122-d233-readonly-view-write`](../../../../handoff/T-20261122-d233-readonly-view-write.md) 的关系**：`D233` 修复单第 0 步若发现规范对“可写根派生的视图字段是否允许写入”不足以唯一定口径，会停下（`NEED_HUMAN`）交用户裁定。若用户按 `D233` / `S4` 选项 (a) 裁定视图字段一律只读，则 `q4` 与 `W { s: m }` 经 `w.s[0] = v` 写入统一在被调方定义处报 `E0106`；若用户在 `D233` 裁定放开一般可写视图字段，则 `S4` 须同步确认对来源含 `m` 的视图字段保持只读或改采选项 (b)（调用点报 `E0325`） |
| **F.3 #1（多 Arena 合流与 `S5` 待确认）** | Minor | 来源为 `{m_a, m_b}` 时二选一写清（运行期检查全部候选 Arena 或静态拒绝下标写），给出推荐并在 39 号 §7.1.3 W3 同步 | 1. **§3.3.2 方案 ①**：显式对比选项 (i)（推荐：运行期遍历检查静态 `Origin` 中全部候选 Arena 的活跃 `mut` 集合，快路径逐一判 `mut_count == 0`，因不同 Arena 地址互不相交零误报，保住合流后下标写）与选项 (ii)（备选：静态拒绝跨多 Arena 合流切片的下标写与单元素 `mut` 借用，报 `E0325`）；<br>2. **[39 号 §7.1.3 W3](../../../specs/tests/39_arena_alias_write_rederivation.md#713-完备性穷举能改写-arena-内对象或切片元素的全部途径)**：已同步；<br>3. **§3.3.6**：新增 **`S5`（待确认）** |
| **提案总表同步** | 流程 | `docs/design/specs/proposal/README.md` 中 `P-07` 行状态改为“按附录 F 修订完成，待定点复核” | [`proposal/README.md`](../../../specs/proposal/README.md) `P-07` 行与本提案卷首状态行均已同步 |

---

## 附录 H：附录 F 修订定点复核（`claude-acceptance`，2026-11-22）

- **对象：** `3206d41f`（分支 `P07-D2`，此前已合入 `develop` `6be33413`，合并提交 `35a59c9d`）。
- **方式：** 对照附录 G 逐项核对正文与 39 号推演；用当前编译器（与 `develop` 相同）复跑新增探针 `p15b`～`p17b`；附录 A～F 与 `412001d9` 逐字比对。
- **结论：通过。** 附录 F 的 M1、M2 与 F.3 第 1 条都已落实，没有新的问题。新增细项 `S4`、`S5` 已如实标为待确认，需交用户裁定。

### H.1 逐项核对

| 附录 F 条目 | 结论 | 核对要点 |
| :--- | :---: | :--- |
| M1 #1 | 落实 | 39 号 §7.1.3 新增 W6，引用 core/02 §3.5 第 276、285 行（节号与行号核对无误），写明 `D233` 现状与修复单；守恒结论改为“W1～W6 穷尽”，并注明 W6 的实现前提；§7.5 第 2 条同步补上前提 |
| M1 #2 | 落实 | §3.3.2 与 39 号 §7.6 第 15 行区分了两类情形：只读形参（`p15`～`p17`，原因是 `D233`）与可写源 `mut m`（`p16` 的 `subslice_mut`、新增 `p15b`～`p17b`）。复跑 `p15b`～`p17b`，check 均为零诊断，与文中一致 |
| M1 #3 | 落实 | §3.3.5“编译器”一行开头写明 `S2.3` 前须先修复 `D233`，并链接修复单 |
| M1 #4 | 落实 | §3.3.5 第 ④ 类补了“只读实参传给 `h`，转存后写入报 `E0106`”一格 |
| M2 | 落实 | §3.3.2 对比了选项 (a)、(b)，推荐 (a)；§3.3.5 第 ④ 类补了 `W { s: m }` 格；§3.3.6 新增 `S4`，标为待确认；附录 G 写明 `S4` 与 `D233` 修复单第 0 步裁定的联动关系 |
| F.3 #1 | 落实 | §3.3.2 与 39 号 W3 对比了选项 (i)、(ii)，推荐 (i)；§3.3.6 新增 `S5`，标为待确认 |
| 裁定表述 | 符合 | 只把附录 B.6、D.4 的内容写成“已确认”；`S4`、`S5` 都是“待确认”，没有自行拍板 |
| 附录 A～F | 未改动 | 与 `412001d9` 逐字一致 |

### H.2 对待确认项的意见

| # | 意见 |
| :-: | :--- |
| `S4` | 同意 (a)：视图字段一律按“视图路径默认只读”处理，不设例外，与 core/02 第 276 行一致，也不需要再造一条 Arena 专用规则。它同时回答了 `D233` 修复单第 0 步可能提出的“可写根派生的视图字段能否写”这一问：答案是不能。建议用户裁定 `S4` 时一并作为 `D233` 的口径 |
| `S5` | 同意 (i)：`Origin` 是静态已知的有限集合，逐一检查候选 Arena 的快路径只是多几次 `mut_count == 0` 判断；不同 Arena 的块地址互不相交，不会误报。(ii) 会让“分支里选出要写的切片再写”这种常见写法被拒，表达力代价更大 |

### H.3 后续

- `S4`、`S5` 经用户裁定后，记入 §3.3.6（或附录 I），然后由用户把 `P07-D2` 合入 `develop`。P-07 §3.3 随 `S2.3` 前置合入规范卷。
- `S2.3` 开工前须完成 `D233` 修复（批次 `B-20261122-d233`）。

---

## 附录 I：用户确认 S4、S5（2026-11-22）

附录 H 核对通过后，用户回复“按推荐”，`S4`、`S5` 都取 §3.3.6 中正文已采用的推荐方案：

| 编号 | 确认的方案 |
| :-: | :--- |
| **S4** | 选项 (a)：复合值（结构体、元组、定长数组、可空值）中的视图字段一律按 core/02 第 276 行“视图路径默认只读”处理，**不设可写视图字段例外**；被调方经视图字段写入报 `E0106`，修改复合值的非视图字段照常允许。这一口径同时用于 `D233` 修复（视图字段不论来源都不可经字段路径写入） |
| **S5** | 选项 (i)：来源含多个不同 Arena 的可写切片令牌时，运行期写检查点逐一检查静态 `Origin` 中全部候选 Arena 的活跃 `mut` 集合 |

§3.3.6 的状态已随本附录改为“已确认（2026-11-22）”。P-07 §3.3 至此没有待确认项，由用户把 `P07-D2` 合入 `develop`，随 `S2.3` 前置合入规范卷；`S2.3` 开工前须完成 `D233` 修复。

---

## 附录 J：§3.3 整节合入确认（2026-11-23）

2026-11-10 的状态核对记有“§3.3 未见整节拍板记录，合入前须用户确认”。用户 2026-11-23 回复：“我看了P-07 §3.3，所有的裁定项我都已确认过，可以合入规范卷”。

至此 §3.3 的方向（附录 B.6）、细项 S1～S3（附录 D.4）、S4～S5（附录 I）与整节合入均已由用户确认。§3.3 与 §3.4（2026-11-02 拍板）随 `S2.3-0`（[`T-20261122-s2-3-0-arena-spec`](../../../../handoff/T-20261122-s2-3-0-arena-spec.md)）并入规范卷。
