# vNext 00 卷纸面推演报告：语法与控制流完整版

> **推演对象**：[`../specs/00_syntax_and_control_flow.md`](../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)（623 行，vNext 候选规范 00 卷）
> **日期**：2026-10-22
> **方法**：与项目既往 dry-run 一致——(1) 通读推演对象全文 + 接口相关的 MVP core/01–04 与 [`../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)（F 批次裁定）；(2) 设计具体 jenny 代码场景做纸面执行（遵守 v2.0 语法铁律），逐条走规范规则验证能否得出确定结论；(3) 交叉核对编译器真值源闭环（`compiler/src/grammar/ebnf_sync.ts` 消费本卷 EBNF/关键字表/优先级表，`grammar-check` 实跑）与 `compiler/GRAMMAR_CHECKLIST.md` 状态；(4) 核对与 MVP [`../../mvp/specs/surface/01_syntax_control_flow.md`](../../archive/v0.2-working-specs/specs/surface/01_syntax_control_flow.md) 的切片关系（真子集 / 语义漂移）。
> **覆盖范围**：卷首声明的三项待推演项——§7 生成器五问闭环、§6 三轨闭包 ABI、附录 A 全量文法；外加关键字三方一致、§1.5 优先级 14 级分层、`^fn` 记法裁定、deferred 门禁注释完备性、MVP 切片关系。

---

## 结论先行

**有条件通过。** 本卷主体设计严密、自洽性高：EBNF 无左递归、优先级分层与裁定落锤一致、`iter fn` 五问中的核心四问（Q2–Q5）与 core/02 RAII 公理闭环、`^fn` 裸捕获裁定与三轨 ABI 表内部一致、真值源闭环实跑零漂移。但发现 **4 项 🟠** 必须在回归实现前修订——其中两项直接违反卷首「超集，零矛盾」承诺（`|>`/`??` 优先级与 MVP surface/01 矛盾；`iter fn` 管道位置与 `|>` 脱糖自相矛盾）。

**发现计数**：🔴 0 ｜ 🟠 4 ｜ 🟡 10 ｜ 核验通过 15 项

**条件**：🟠-1～🟠-4 修订并回填（🟠-1 还需同步修订 MVP surface/01 §1.3）后，本卷方可作为 deferred 特性回归的目标文本。

---

## 核验通过项（确认闭环，勿误报）

### V1. 真值源闭环实跑通过（机械证据）

实跑 `cd compiler && node src/jenny.ts grammar-check`，输出：

```
grammar-check：四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），注册表 covers 校验通过，零漂移。
```

仅三条提示性豁免（`Self`、`try` 保留字白名单，A.8 词法元素免特性登记），均有规范出处。`compiler/GRAMMAR_CHECKLIST.md` 声明的 106 产生式 / 54 关键字 / 14 级与本卷附录 A、§1.2、§1.5 逐一相符；vnext tier 产生式（`YieldStmt`、`DelegateClause`）与 ebnf_sync 整体 deferred 白名单一致。

### V2. 附录 A 产生式计数与引用闭合（手工全量核对）

手工清点：A.1×6 + A.2×15 + A.3×10 + A.4×8 + A.5×19 + A.6×39 + A.7×3 + A.8×6 = **106**，与 checklist 一致。全部非终结符引用核对后，未闭合引用仅：`AttributeList`、`DslRule`（均已登记附录 B.2 待裁定 6）与 A.8 词法示意符号（见 🟡-8）。无重名产生式。

### V3. 表达式链无左递归、§1.5 十四级与 EBNF 分层逐层吻合

`Expr → CatchExpr → PipeExpr → NullCoalesceExpr → LogicOrExpr → LogicAndExpr → CompareExpr → RangeExpr → BitOrExpr → BitAndExpr → ShiftExpr → AddExpr → MulExpr → UnaryExpr → PostfixExpr → PrimaryExpr` 全链为迭代/右递归形态，LL 可解析。逐层对照：第 8 级 `..`/`..=` 与第 9 级比较/`is` 均为可选单发（`[ ... ]` 而非 `{ ... }`），正确实现「无结合」（`a..b..c`、`a == b == c`、`x is P == y` 均为语法错误）；第 7 级 `^`/`|` 同层迭代左结合，与表注「两者同级、左结合」一致；第 14 级赋值仅存在于 `Stmt` 层（`AssignStmt`），表达式链不可达，结构性保证「赋值不可嵌套于值表达式」（§9 铁律 8）。2026-10-21 落锤的 `&&` 紧于 `||`、`??` 紧于 `|>` 在 EBNF 中正确落地。

### V4. 关键字表 54 个三方一致

分档计数 6+9+8+7+16+8 = 54 ✓；逐一核对：52 个在附录 A 有字面量引用（含 `void`/`never` 经 `ScalarType`、`some`/`ok`/`err` 经 `Pattern`、`test` 经 `BlueprintTest`、`old`/`result` 经 `PrimaryExpr`），`try`/`Self` 两个豁免均有规范出处（§1.2 脚注保留待用；附录 B.2 待裁定 2）。裁定链（53 − `move` − `effects` − `none` + `null` + `catch` + `uncheck` + `weak` = 54）各环均可溯源。

### V5. `match` 臂 `->` 与闭包单行体 `=>` 全卷一致

§5.2 裁定（2026-10-21 落锤）后，全卷示例与附录 A `MatchArm` 终结符统一为 `->`，`=>` 仅出现于 `ClosureExpr` 与 `BlueprintTest`（蓝图断言），视觉区分成立。与 MVP core/02 §5 语料、surface/01 一致。

### V6. 三层错误签名解析场景（对接 core/04 §1）

```jenny
pub fn authenticate(store: UserStore, token: String) -> Session ! (AuthError | AnyError) {
    val user = store.lookup(token)?
    guard user.is_active else { raise AuthError.AccountDisabled }
    return user.new_session()
}
pub fn login_handler(store: UserStore, token: String) -> i64! { ... }
```

纸面走查：`-> Session ! (AuthError | AnyError)` 经 `ReturnSpec = TypeExpr ["!" ErrorSpec]`、`ErrorSpec` 第二备选 `("(" TypePath {"|" TypePath} ")")` 唯一解析；`-> i64!` 经 `ErrorSpec` 空备选解析为 `i64 ! AnyError`，与 core/04 §1「`T!` ≡ `T ! AnyError`」一致；`?` 传播与 `guard ... else` 发散收口与 core/04 §4 表逐行对应。✓

### V7. 可空窄化链场景（对接 core/02 §2.4 + F8 窄化锁）

```jenny
fn first_child(p: *Node?) -> *Node? {
    guard p != null else { return null }
    return p.left
}
```

`PostfixOp` 的 `"?." Ident` 与 `NullCoalesceExpr` 的 `??`（含 `CoalesceRhs` 提前中断备选 `return`/`break`/`continue`）与 §1.5 第 1/12 级、core/04 §4 表一致；窄化锁（core/02 §4.3，F8）使 `guard` 延续区对 `p` 的改写报 `E0202`，规则链可判定。✓

### V8. 消费式遍历场景（对接 core/02 §4.5）

```jenny
for own node in own nodes { sink(own node) }
```

`ForStmt` 双 `own` 形态文法合法，core/02 §4.5 给出完整语义（要求 `σ(c) == Alive`、循环后置 `Moved`、提前 `break` 剩余元素 RAII 析构）。✓（但另三种 own 组合未立法，见 🟠-3。）

### V9. `iter fn` 五问中的 Q2–Q4 与 core/02 §3.2 闭环

```jenny
pub iter fn lines(self) -> String {
    val f = File.open(self.path)?       // NeedsDrop，跨 yield 存活
    while f.has_next() {
        yield f.read_line()
    }
}
// 消费侧：
for line in reader.lines() {
    if line.is_empty() { break }
}
```

- **Q2（无降级路径）**：「原位展开即定义」使语义不依赖优化层级——这是本卷最坚实的一条裁定，消除了"融合失败时语义未定义"整类风险；
- **Q3（跨 `yield` 析构）**：展开后 `f` 的析构点 = 等价手写循环的词法出口，与 core/02 §3.2 LIFO 织入同一条规则，确定性 RAII 不破；
- **Q4（提前退出清理序）**：`break` 时迭代体局部量（内层）先析构、生成器局部量（外层）后析构，严格 LIFO，与 core/02 §3.2 声明逆序一致；
- **Q5（三分流）**：`for x in c`（借用绑定，冻结公理）/ `for x in c.iter()`（原位展开）/ `for i, item in c.enumerate()`（二元负载解构）边界清晰；展开语义下 `iter(self)` 的 `self` 借用横跨整个循环 ⇒ 容器结构冻结由 core/02 §4.4 自动继承，无规则空洞。

✓（Q1 的两个合法语法位置与 `|>` 脱糖存在矛盾，见 🟠-2——五问闭环**未完全闭合**。）

### V10. `^fn` 裸捕获裁定（S1-PATCH-5）与三轨 ABI 表内部一致

（捕获模式 × 值类型 × 闭包轨道）三元组规则在 §6.1 捕获表、§6.1 裁定脚注、§6.3 ABI 表三处一致：裸 `h` 仅当 `h: ^T` 且轨道为 `^fn` 时重载为托管句柄拷贝捕获（acquire 新词法根）；§6.3 表第 3 行可传入闭包值 `^fn[copy k, h](...)` 与脚注示例同形；旧矛盾（03 §4.1 表 vs §4.3 示例）的裁定理由（`^fn` 环境自包含、借用栈帧违反逃逸语义）与 core/03 视图公理不冲突。`[copy v]` 特征要求 `TrivialCopy ∨ SharedValue`（S1-PATCH-12）与 MVP core/02 §1 对齐。✓（`[copy h]` 与裸 `h` 在 `^fn` 轨道的重叠未裁定，见 🟡-5。）

### V11. `impl *T` 由文法结构性拒绝

`ImplDecl = "impl" [TypeParams] TypePath ...` 中 `TypePath` 以 `Ident` 起首，`*Node` 根本无法入文法——core/02 §2.5「MVP 禁止 `impl *T`」在完整版获得文法级保证，无需语义检查兜底。✓

### V12. deferred 门禁注释 ↔ ebnf_sync 白名单映射一致

整体 deferred（`YieldStmt`、`DelegateClause`）与部分 deferred（`FnHeader` 的 `iter`、`BaseType` 的 `in(arena)`/`^T`/`weak`/`dyn`/`*fn`/`^fn`、`AllocLiteral` 的 `^`/`*in(...)`、`PostfixOp` 的 `.await`、`ClosureExpr` 的 `*`/`^`/`in(...)`、`ScalarType` 的 `i128`/`u128`/`f16`）均带行内注释且与白名单一一对应（白名单过期或新增未分诊都会使 check 报错，防 staleness 机制有效）。附录 B.3 衔接承诺指向的三卷（[`../specs/01_traits_and_generics.md`](../../archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)、[`../specs/02_concurrency_and_fiber.md`](../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)、[`../specs/03_gc_and_managed_heap.md`](../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)）均存在。✓

### V13. `.as<T>()` / `.try_as<T>()` 与类型修饰符优先级

`PostfixOp` 第六备选（C1.4 回填）与 core/01 §1 转换铁律（窄化/浮点转整/跨符号必须显式）对接；`TypeExpr = BaseType ["?"]` 结构性保证 `*User?` ≡ `(*User)?`，与 core/04 §1「前缀内存轨道修饰符结合优先级严格高于后缀 `?`/`!`」一致。✓

### V14. MVP 子集核对（无漂移部分）

逐项比对 surface/01 ↔ 本卷：捕获三形态（`[v]`/`[mut w]`/`[copy k]`）语义表逐行一致；`match` 穷尽性与臂符、`guard` 发散收口、具名参数强制规则（裸布尔/跳默认必须标签）、显式 `return`、循环四形态（区间/容器/消费/标签）、`while true` 裁定、`|>` 第一参数注入与单 `_` 占位符、禁用语法清单（`&T`/`if let`/三元/`++`/`Option<T>`）——全部无漂移。`ValStmt`/`Pattern`/`GuardStmt`/`MaskStmt`/`UncheckStmt` 的产生式形态为 surface/01 附录 A 的真超集。✓（两处漂移见 🟠-1 与 🟡-10。）

### V15. `CoalesceRhs` 提前中断三分支与 core/04 §4 一致

`??` 右操作数 `return [expr]` / `break [:label]` / `continue [:label]`（S2-PATCH-7）与 core/04 §4 表逐项对应，未引入 `raise`（两卷一致地未提供 `opt ?? raise E`）。✓

---

## 发现清单（按严重度排序）

### 🟠-1 `|>` 与 `??` 相对优先级：与 MVP surface/01 直接矛盾，且完整版将 MVP 合法程序判为语法错误

**涉及条款**：本卷 §1.5（第 12 级 `??`、第 13 级 `|>`）+ 附录 A（`PipeExpr = NullCoalesceExpr { "|>" PipeRhs }`）；MVP [`../../mvp/specs/surface/01_syntax_control_flow.md`](../../archive/v0.2-working-specs/specs/surface/01_syntax_control_flow.md) §1.3。

**场景代码**：

```jenny
// 场景 A：两卷语义不同（同 token 序列、不同 parse）
val a = opt ?? b |> f()
//   surface/01 §1.3（|> 紧于 ??）：a = opt ?? (b |> f())
//   本卷 EBNF（?? 紧于 |>）：    a = (opt ?? b) |> f()

// 场景 B：MVP 合法程序在完整版成为语法错误
val d = opt |> normalize() ?? fallback
//   surface/01：d = (opt |> normalize()) ?? fallback   ✓ 合法
//   本卷：PipeExpr 消费完 `opt |> normalize()` 后，顶层无任何产生式接受 `??`
//         （NullCoalesceExpr 位于 PipeExpr 之下，CatchExpr 之上无 ?? 层）→ 语法错误
```

**问题分析**：① 本卷卷首承诺「是 surface/01 的**超集，零矛盾**」，但 2026-10-21「按 EBNF 分层」裁定（`??` 紧于 `|>`）只修订了本卷 §1.5，**未回填 surface/01 §1.3**（其优先级表仍为 `|>` → `??`）；`compiler/src/grammar/ebnf_sync.ts` 以本卷为唯一真值源，生成物 `jenny_grammar.spec.ts` 实测 `??` 在 12 级、`|>` 在 13 级，即编译器与 MVP 规范文本当前处于相反结论。② 更隐蔽的后果：按本卷分层，`|`> 之后无法再出现 `??`（`PipeRhs` 必须是调用形态、`??` 层在 `|>` 层之下），场景 B 在完整版是硬语法错误——**完整版拒绝了 MVP 合法程序，子集关系（不仅是语义一致性）被破坏**。③ 场景 A 属于静默语义漂移，若 MVP 代码迁移至完整版将改变程序含义。

**修复建议**（二选一，须先裁定再回填）：
- 方案甲（推荐）：维持「`??` 紧于 `|>`」的通行惯例裁定，(a) 修订 surface/01 §1.3 使两卷一致；(b) 在本卷 §1.5/§8 显式注明混用后果——`a |> f() ?? d` 为语法错误，必须写 `(a |> f()) ?? d`，并评估是否将 `??` 提升为 `CatchExpr` 之下、覆盖 `PipeExpr` 的一层（`NullCoalesceExpr = PipeExpr { "??" CoalesceRhs }`）以恢复场景 B 的合法性；
- 方案乙：回退为「`|>` 紧于 `??`」，同步修订本卷 EBNF 与 §1.5。

### 🟠-2 `iter fn` 管道位置（§7.2 Q1）与 `|>` 第一参数注入脱糖（§8.1）自相矛盾

**涉及条款**：本卷 §7.2 第 1 问、§8.1、§8.3；附录 A `PipeRhs`。

**场景代码**：

```jenny
val evens = c.iter()
    |> map(fn(x) => x * 2)
    |> filter(fn(x) => x > 0)
```

**问题分析**：§7.2 Q1 裁定 `iter fn` 调用表达式「不产生值、无类型」，只能出现在 (a) `for ... in` 迭代源、(b) `|>` 惰性管道的流源两个语法位置，**明确禁止作为参数**。但 §8.1 脱糖规则是全局的——`x |> foo()` ⟹ `foo(x)`——对上式逐步脱糖得 `filter(map(c.iter(), fn...), fn...)`，`c.iter()` 落入了**参数位置**，正是 Q1 禁止的形态；脱糖后语义即非法。同时 Q1 说该调用「无类型」，而上式把整条链赋给 `val evens`，链的结果值/类型在 §7、§8.3 均无定义（`map`/`filter` 在 §8.3 被裁定为**急切**容器操作，惰性流如何穿过它们、产物是集合还是流，全文无答案）。「§7 五问闭环」由此缺一环：Q1 的 (b) 位置目前不可实现。

**修复建议**：在 §8.3 为惰性管道单独立法——(a) 整链原位展开脱糖（流源 + 各段闭包逐 `yield` 代入，与普通 `|>` 的第一参数注入不同规则），或 (b) 裁定 `iter fn` 调用只允许接 `for` 消费、禁止进入 `|>` 链（则 Q1 删去 (b)，§8.3 第二句改写）；并定义惰性链的逐段算子语义与结果形态。

### 🟠-3 `ForStmt` 四种 own 组合语义未立法：`for own x in c`（借源 + 消费绑定）是击穿 core/02 §3.3 位置立法的无裁定通道

**涉及条款**：本卷附录 A `ForStmt`（`["own"] Ident` 与 `"in" ["own"] Expr` 两处 `own` 独立可选）+ §4.1；MVP [`../../mvp/specs/core/02_ownership_and_borrowing.md`](../../archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §4.5、§3.3（F1）。

**场景代码**：

```jenny
fn drain_bad(c: Vec<*Node>) -> void {
    for own x in c {              // 文法合法；语义无裁定
        sink(own x)               // 元素被逐一 own 移出
    }
}                                 // c 是借用参数，调用方仍持有 c：
                                  // 其槽位已被掏空 → 调用方析构 c 时双释放
```

**问题分析**：`ForStmt` 的两处 `own` 文法上独立，产生四种组合，但规范只定义了两种：借-借（core/02 §4.4 冻结公理）与 own-own（§4.5 消费式遍历，要求 `σ(c) == Alive`、循环后 `c` 置 `Moved`）。`for own x in c`（消费元素但不消费容器）恰是 F1 位置立法禁止的「从活对象移出留下空洞」——`Vec` 元素属外置活性边界位置，合法腾空只有 `pop` / `.take()` / `for own ... in own c` 整消费 drain 三条通道（core/02 §3.3 第 3 类），而 `for own x in c` 不在其中却无从被任何条文拒绝。第四种 `for x in own c`（借用绑定 + 消费源）同样无裁定（循环后容器置 `Moved`，但元素是借用绑定，可用但语义未写）。

**修复建议**：在 §4.1 或 core/02 §4.5 补一条组合立法（建议：`own` 元素绑定强制要求 `own` 源，违者报 `E0214` 的遍历变体；`for x in own c` 裁定是否合法——若合法，注明元素借用绑定 + 循环后容器析构的次序规则），并考虑文法层耦合（`"for" ["own" Ident ... "in" "own"]` 联动）或留语义检查。

### 🟠-4 一元前缀 `own` 已入 EBNF（C2.1 回填）但 §1.5 优先级表无行——三方一致缺口，且暴露 ebnf_sync 校验盲区

**涉及条款**：本卷 §1.5 第 2 级（列 `!` `-` `~` `*` `^`，无 `own`）+ 附录 A `UnaryExpr = ("!" | "-" | "~" | "own") UnaryExpr | ...` + 附录 B.2 C2.1 销项注；`compiler/src/grammar/ebnf_sync.ts` 规则①②。

**场景代码**：

```jenny
val y = own x              // UnaryExpr 的 "own" 前缀
f(own x)                   // 同形（另见 🟡-2 的双推导）
Pair { a: own p }          // F6 强制显式 own 的字段初始化
```

**问题分析**：`own expr` 是 F 批次后高频形态（core/02 §2.2、F6），EBNF 已将其列为一元前缀，但 §1.5 全表 14 级无一行为其定位（前缀位置、结合律、与 `*`/`^` 分配字面量的相对关系均无文本依据）。`grammar-check` 实测通过——原因是 ebnf_sync 规则②只校验**算符形态**字面量是否 ∈ §1.5 表，`own` 是标识符形态，走规则①（∈ §1.2 关键字表即放行），恰好穿过两条规则之间的缝隙。同类盲区适用于未来任何关键字形态的前缀/后缀构造（如下一个候选 `try` 前缀）。

**修复建议**：(a) §1.5 第 2 级补 `own` 行（注明「消费前缀，右结合，C2.1 回填」）；(b) ebnf_sync 增补一条规则：`UnaryExpr`/`Arg`/`PostfixOp` 中出现的关键字形态修饰符必须能在 §1.5 或 §1.2 特定小节找到归属，杜绝同类静默缺口。

### 🟡-1 `catch` 未在 §1.5 占位

`catch` 是比 `|>`（第 13 级）更低优先级的后缀构造（`CatchExpr` 居表达式链顶），§3.4 正文有定性描述，但 14 级表无行——查表读者无法得知 `res catch err {...}` 与 `??`/`|>` 的相对位置。建议补一行（第 15 级或在表后加注）。

### 🟡-2 `f(own x)` 存在双推导（形式歧义，语义同构）

`Arg = [Ident ":"] ["mut" | "own"] Expr` 与 `Expr → UnaryExpr = "own" UnaryExpr` 使 `f(own x)` 有两棵合法语法树（Arg 修饰符 vs 前缀表达式）。两者语义相同（消费 `x`），无实际危害，但严格 ISO EBNF 意义下属歧义。建议在附录 A 加注「`Arg` 修饰符优先，前缀形态供值位置使用」或删去一处。（`mut` 无此问题——B.2 C2.1 注已明确「`mut` 不是表达式前缀」。）

### 🟡-3 `CallExpr` 是死产生式且注释失实

附录 A `CallExpr = PostfixExpr` 注释称「供 PipeExpr 层级引用」，但 `PipeExpr`/`PipeRhs` 实际引用的是 `PrimaryExpr`，全文无任何产生式引用 `CallExpr`。建议删除或改注释为实际用途（否则 checklist 中它将永远占一行无消费者的位置）。

### 🟡-4 `fn[k = expr]` 借用捕获初始化器的右值形态未点名

§6.1 表第 2 行将 `fn[v]` 与 `fn[k = expr]` 并列为「只读借用捕获」。当初始化器为右值时（`fn[k = make_config()](x: i64) -> i64 { return x + k.bias }`），闭包环境须持有一个语句级临时对象的借用——机制上可由 core/03 §3.4（临时对象语句末销毁、视图 `Live` 超语句报 `E0207`）组合拦截，使该写法恒被拒，但规范未点名该位置适用 §3.4；且 `[k = expr]`（借用初始化器）与 `[copy k = expr]`（§6.2 公理四字段初始化器）的分工与选择指引未写。建议在 §6.1 补一句：初始化器为右值时按 core/03 §3.4 临时对象规则判定，实践中应使用 `copy` 形态。

### 🟡-5 `^T` 捕获双通道重叠：`^fn[h]` 与 `^fn[copy h]` 的等价性未裁定

`^T` 在 core/02 §1 归入 `SharedValue`（deferred 行），故 `^fn[copy h]` 依 `[copy v]` 规则（SharedValue 织入 retain）合法；而 §6.1 裁定（S1-PATCH-5）规定裸 `^fn[h]` 重载为「托管句柄拷贝捕获」（acquire 新词法根）。两种写法语义效果是否同一（acquire 一个新根），规范未裁定；若不同，差别亦未写。建议在 §6.1 脚注补一句：对 `h: ^T`，`[copy h]` ≡ 裸 `[h]`（同一 acquire 语义），或禁止其中一种。

### 🟡-6 `ValStmt` 接受可反驳模式但无可反驳性规则

`ValStmt = "val" Pattern [":" TypeExpr] "=" Expr` 中 `Pattern` 是全集，故 `val E.A(v) = x`、`val 3 = x`、`val some(v) = opt` 文法均合法；§2.1 仅说「解构出的绑定语义同 §5」，而 §5 未定义 `val` 位置的可反驳性处置（编译错误？运行时断言？）。另：`VarStmt` 仅接受 `Ident`，与 `val` 的模式解构能力不对称，是否为有意设计未说明。建议：`val` 右侧限定为不可反驳模式（通配/绑定/元组/结构体），可反驳模式报编译错误并给 fix_recipe 指向 `guard ... is ... else`。

### 🟡-7 §1.3 诊断码段 E0104–E0106 悬空，且 E0106 存在重码风险

§1.3 标题宣称禁用语法清单为 `E0101`–`E0107`，但列表仅显式分配了 E0101（`&` 族）、E0102（`let`/`if let`）、E0103（`as` 转换）、E0107（`Option`/`Result`）；`view struct`/生命周期、`loop`/`defer`、`? :`、`++`/`--` 四项无码（三个空位四项内容），且 E0106 已被 core/02 §2.1/§4.6 与本卷 §6.2 用作借用/捕获权限冲突码（`f(mut a, mut a)`、`[v]` 内 `[mut v]`）。若 E0106 同时隐含分配给某条禁用语法，即重码。建议：逐条显式分配或声明禁用语法不占 E0104–E0106。

### 🟡-8 A.8 词法示意符号未定义 + ebnf_sync 无引用闭合校验

`Letter`、`Digit`、`DecDigits`、`HexDigits`、`BinDigits`、`OctDigits`、`CharNoQuote` 在 A.8 被引用但无产生式（小节标题已标「示意」，可接受）。但由此暴露工具缺口：ebnf_sync 不做「非终结符引用闭合」机械校验，`AttributeList`/`DslRule` 缺口靠人工登记（附录 B.2 待裁定 6）才得以追踪。建议给 grammar-check 增补引用闭合规则（白名单 = A.8 示意符号 + B.2 已登记缺口），把此类缺口从人工审计升级为机械防漂。

### 🟡-9 §1.2 关键字表内 deferred 项无徽章

卷首承诺 deferred 特性「在本卷正文中一律带 (deferred) 徽章」，但 §1.2 表内 `iter`（§7 deferred）、`dyn`、`weak`（附录 A 均标 deferred）无徽章，仅 `try` 有脚注说明。建议在表中或表注统一标注，与附录 A 注释保持一致。

### 🟡-10 `is` 的分级两卷不同（随 🟠-1 一并修订 surface/01 即可消除）

surface/01 §1.3 将 `is` 单列为一级（低于 `==`/`!=`），本卷 §1.5 第 9 级将 `==` `!=` 比较 `is` 同层无结合。病理表达式 `a == b is P`：surface/01 parse 为 `(a == b) is P`，本卷为语法错误。无现实代码影响，但属切片漂移，回填 surface/01 时一并统一。

**附记（非独立发现）**：surface/01 §1.2 续行规则（行尾二元运算符/`|>`/逗号/未闭合括号、下行 `.` /`|>`）是本卷 §1.4 的真子集——本卷新增冒号/箭头续行与下行 `mask`/`requires`/`ensures`/`else` 续行，方向为扩展（MVP 合法程序不受影响），但 `}` 换行 `else` 在 surface/01 下是语法错误、在本卷下合法，建议 F 批次后将 §1.4 回填 surface/01 §1.2，保持切片文本同步。

---

## 修复建议优先级

1. **P0（阻塞回归实现）**：
   - 🟠-1 裁定 `|>`/`??` 相对优先级并**双向回填**（本卷 §1.5/§8 + surface/01 §1.3），消除「超集，零矛盾」承诺的反例；
   - 🟠-2 为惰性管道补脱糖立法或收缩 Q1 的合法位置，闭合 §7 五问的最后一环；
   - 🟠-3 `ForStmt` own 组合立法，堵死绕开 core/02 §3.3 的消费通道。
2. **P1（三方一致与工具加固）**：
   - 🟠-4 §1.5 补 `own` 行 + ebnf_sync 增补关键字形态修饰符校验；
   - 🟡-8 grammar-check 增补非终结符引用闭合校验；
   - 🟡-1 §1.5 补 `catch` 行。
3. **P2（文本同步与措辞）**：
   - surface/01 §1.2/§1.3 回填（ASI、`is` 分级、🟠-1 结论）；
   - 🟡-2/🟡-3/🟡-4/🟡-5/🟡-6/🟡-7/🟡-9 随下一轮 vNext 修订批次处理。

## 复核记录

- 实跑命令：`cd compiler && node src/jenny.ts grammar-check` → 通过（零漂移，见 V1）；
- 手工核对：附录 A 106 条产生式全量引用闭合（V2）、§1.5 十四级 ↔ EBNF 分层（V3）、54 关键字逐字核对（V4）、MVP surface/01 全卷比对（V14）；
- 本推演不修改任何规范/计划/代码文件，发现仅记录。
