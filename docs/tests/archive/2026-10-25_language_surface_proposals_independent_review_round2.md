# 四份语言表面提案独立复审 · Round 2（2026-10-25）

> **评审基线**：`1ed306d` 及四份 v2 提案——[`drop_statement_proposal.md`](../../plan/archive/drop_statement_proposal.md)、[`new_expression_proposal.md`](../../plan/archive/new_expression_proposal.md)、[`declared_type_visibility_proposal.md`](../../plan/archive/declared_type_visibility_proposal.md)、[`dot_path_unification_proposal.md`](../../plan/archive/dot_path_unification_proposal.md)。
>
> **前序报告**：[`2026-10-25_language_surface_proposals_independent_review.md`](./2026-10-25_language_surface_proposals_independent_review.md)。本次逐项核销其 B1–B6 / M1–M12 / N1–N6，并检查 v2 新增规则。
>
> **方法**：只读静态复审，交叉核对现行文法、闭包捕获、所有权、Arena 品牌、Handle 池与并发规则。未修改提案或规范，未运行编译器测试。
>
> **结论**：修订有效，首轮 **18 项完全核销、6 项规则本体已修但有后续边界**；新发现 **🔴 2 / 🟠 8 / 🟡 3**。**仍不建议立即通过实施闸口**，但剩余工作主要是两处规则统一和若干明确边界，不需要推翻四个方向。

---

## 1. 首轮发现核销

| 首轮项目 | 复审状态 | 说明 |
| :--- | :--- | :--- |
| B1 类型可见冲突 | ✅ | 已统一为“结果类型本行可见”，删除 `new` 操作数独立白名单 |
| B2 `new stack` 视图 Origin | ✅ | 元素限定 `TrivialCopy ∧ ¬IsView`，关闭该 UAF 通道 |
| B3 `drop self` | ✅ | 钩子内明确禁止；`PostfixExpr` 可接受 `self` 并支持字段诊断 |
| B4 池内值析构 | ⚠️ 原缺口已修 | 已有 `Invalidating → 析构 → 清槽 → freelist`；池销毁重入见 R9 |
| B5 泛型类型投影 | ✅ | 每段泛型恢复 `Foo<T>.Output`；新增边界见 R10 |
| B6 异步析构 | ⚠️ 方案已修 | 同步析构公理成立；`fiber.scope` 示例仍不合法，见 R2 |
| M1 `new` 结果类型 | ⚠️ 具体类型已修 | 消费式解壳已写清；泛型实例化语义冲突见 R1 |
| M2 arena 求值与品牌 | ⚠️ 大部分已修 | 命名绑定、显式 `mut`、单次求值已闭合；品牌结果可见性见 R4 |
| M3 合并构造文法 | ✅ | 数组构造头、初始化项与条件抑制已补齐 |
| M4 负数字面量 | ✅ | 任意精度组合负号 + `bigint` 已写明 |
| M5 递归上下文 | ✅ | 区间、数组、元组、构造元素、`fill` 均已补齐 |
| M6 合流与拓宽 | ✅ | 期望传播、联合定型、`never`、顺序无关与浮点规则已补齐 |
| M7 操作数特征分划 | ✅ | 非 `TrivialCopy` 一律临时值或 `own` |
| M8 点路径解析 | ⚠️ 未完全关闭 | 跨层值遮蔽、后续段和 resolved AST 已修；自由值与类型遮蔽见 R7/R8 |
| M9 canonical ABI | ✅ | 明确改为 `.`，单列 ABI 字符串差分 |
| M10 resolver / desugar | ✅ | resolver 先于 desugar，resolved AST 分类完整 |
| M11 变体构造 | ✅ | 三种变体统一为名义构造，排除关联常量 |
| M12 跨提案示例 | ⚠️ 原例已修 | 点路径旗舰示例已补标注；`fiber.scope` 新例见 R2 |
| N1–N6 | ✅ | 求值次序、措辞、String 三态、fix_recipe、分期与影响面均已处理 |

---

## 2. 阻塞问题

### 🔴 R1. 泛型 `new` 无法同时满足“实例化不报错”和 §2.2 的结果矩阵

**证据**：

- §2.2 规定 `new heap` 遇 `V = heap T` 必报 `NEW_REDUNDANT_HEAP_BOX`，其他类型头则消费式解壳并去掉一层 `heap`：[`new_expression_proposal.md:50-64`](../../plan/archive/new_expression_proposal.md)。
- §5.1 又明确允许泛型实例化产生 `heap heap U`，并说否则泛型代码会因调用方类型而报错：[`new_expression_proposal.md:139-149`](../../plan/archive/new_expression_proposal.md)。

直接反例：

```jenny
fn boxed<T>(own x: T) -> heap T {
    return new heap own x
}
```

以 `T = heap U` 实例化时，§5.1 要求得到 `heap heap U`，§2.2 却要求报错，恰好出现该条声称要避免的“因调用方类型而报错”。

非 `heap` 头还有返回类型分歧：

```jenny
fn managed<T>(own x: T) -> gc T {
    return new gc own x
}
```

`T = heap U` 时，消费式解壳得到 `gc U`，函数返回类型却实例化为 `gc heap U`。

**必须统一**：结果矩阵究竟按定义处的抽象 `T` 解释，还是按实例化后的实际 `V` 解释。

**建议**：与“只检查源码写出的类型”保持一致——定义处不对顶层泛型形参做解壳/重复装盒判定，实例化后不重新解释 `new`；消费式解壳只针对定义处已知的具体 `heap T`。同时保留泛型产生嵌套类型的运行期语义。若选择实例化后重检，则必须撤回 §5.1 的泛型豁免并接受泛型拒用代价。

---

### 🔴 R2. `fiber.scope` 旗舰示例违反闭包捕获、轨道与嵌套接力规则

**证据**：[`drop_statement_proposal.md:102-126`](../../plan/archive/drop_statement_proposal.md) 的示例：

- 外层无捕获清单，却使用 `pkts` 与 `config`，违反零隐式捕获；
- 内层使用 `config`，自身未捕获，外层也未接力，违反多级捕获规则；
- 内层是普通栈闭包 `fn[own p]`，但 `[own]` 捕获只允许 `heap fn` / `arena fn`；不能简单补成 `fn[pkts, config]`，只读借用捕获也不允许 `for own p in own pkts`。

规则出处：[`next/00:274-295`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)。

**建议**：把该例改成 `spawn_local` 真正擅长的“借用父帧”范式，而不是消费父值：

- `process_all` 以只读方式接收 `pkts`；
- 外层写 `fn[pkts, config]`；
- 普通遍历得到借用绑定 `p`，内层写 `fn[p, config]`；
- 若要消费 `pkts`，改用符合 `own` 捕获轨道与 `Send` 约束的 `spawn_parallel` 示例，不要混在同一正例中。

另需同步关闭既有审计 🟠-7：`spawn_local` 把栈闭包保存到汇合阶段，当前 core/03 对 `fn` 形参“只覆盖本次调用、不得存入”的规则尚无结构化并发例外。新作用域函数可在首个 `.await` 前同步执行外层闭包，但子任务闭包的延后执行仍需该例外明文承接。

---

## 3. 重要缺口

### 🟠 R3. 泛型豁免使 `handle gc T` 仍可产生，“无需支持该组合”的结论不成立

§5.1 允许泛型实例化产生嵌套引用构造器：[`new_expression_proposal.md:139-149`](../../plan/archive/new_expression_proposal.md)。因此无需直接写出 `handle gc Node`：

```jenny
fn pooled<T>(own x: T) -> handle T {
    return new handle own x
}
```

以 `T = gc Node` 实例化即得到 `handle gc Node`，其 `get()` 还会实例化出 `borrow gc Node`。所以“源码直接嵌套禁令”不能推出运行层只需支持 `handle NodeRef`。

**建议**：保留直接嵌套禁令，但明确泛型实例仍需完整支持 `handle gc T` 的池追踪、借返回与析构协议；next/05 A-14 不能因本提案删除。若要彻底禁止，则必须给相关泛型增加可检查的“类型实参不得为引用构造器”约束，而不是依赖源码形状检查。

### 🟠 R4. 品牌化 arena 的结果仍不满足“本行完整可见”，品牌语境也未完全定义

声明提案要求名义构造的**完整结果类型**写在初始化式中：[`declared_type_visibility_proposal.md:11-24`](../../plan/archive/declared_type_visibility_proposal.md)。但：

```jenny
fn visit(mut a: BumpArena<'a>) -> arena('a) Node {
    val x = new arena(mut a) Node { kind: 1 }
    return x
}
```

按当前规则 `x` 可免标注，结果为 `arena('a) Node`，但 `'a` 只存在于参数签名，没有出现在该声明行。

同时，`new` §3.3 仍写“在品牌宿主语境中结果为 branded，否则为 unbranded”，紧接着又说“不由目标存储语境猜测结果类型”：[`new_expression_proposal.md:103-107`](../../plan/archive/new_expression_proposal.md)。若“品牌宿主语境”指词法品牌作用域可以共存，但其判定尚未写出。

**建议**：

1. `a: BumpArena<'a>` 时结果恒为 `arena('a) V`；`a: BumpArena` 时结果恒为 `arena V`，目标位置只执行展宽/收窄，不参与结果类型猜测；
2. 品牌化结果要求显式标注 `val x: arena('a) Node = ...`，或把“arena 实例品牌”明确列为“本行完整可见”的受控例外；不要再使用未定义的“品牌宿主语境”。

### 🟠 R5. `ScalarType` 全集进入构造文法，但构造语义只覆盖数值类型

`ConstructHead = ScalarType`：[`declared_type_visibility_proposal.md:92-119`](../../plan/archive/declared_type_visibility_proposal.md)。现行 `ScalarType` 还包含 `literal`、`str`、`String`、`void`、`never`：[`next/00:498-501`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)。因此以下形态都进入文法并会被当成名义构造：

```jenny
val a = str { source }
val b = String { "x" }
val c = void { 0 }
val d = never { 0 }
```

但转换、Origin、单位值与空类型的构造规则均未定义；`new heap never { 0 }` 也会碰到矩阵“值类型”许可。

**建议**：把 `ConstructableScalar` 与 `ScalarType` 分开，首版只放行数值标量与 `bool` / `char`；`String` 等继续走既有构造函数，`void` / `never` 明确不可使用该构造形态。

### 🟠 R6. 泛型名义构造仍不能保证结果类型完整可见

当前名义构造清单没有要求写全泛型实参：[`declared_type_visibility_proposal.md:13-36`](../../plan/archive/declared_type_visibility_proposal.md)。

```jenny
struct Box<T> {
    value: T
}

val b = Box { value: i64 { 1 } }
val h = new heap Box { value: i64 { 1 } }
```

本行只能看见 `Box`，看不见实际结果 `Box<i64>` / `heap Box<i64>`。若从字段推导 `T`，就超出“语法 + 名字解析，不需要类型推导”的承诺；若不推导，结果类型未确定。

**建议**：免标注的泛型 struct/变体构造必须写全泛型实参，如 `val b = Box<i64> { value: 1 }`；省略实参时要求声明标注，或明确把泛型实参推导纳入规则及其交付阶段。

### 🟠 R7. 首段名字类别遗漏自由函数与常量，成员导入示例无法解析

首段“值绑定”只列局部/形参/捕获/循环/模式绑定，未列本模块函数、常量及 `import std.io.{read}` 引入的函数与常量：[`dot_path_unification_proposal.md:59-80`](../../plan/archive/dot_path_unification_proposal.md)。

```jenny
import std.io.{read}
read()
```

`read` 按当前首段分类不属于值、类型或模块，无法解析。§3.3 的“真实字段 / 方法”不能替代自由函数解析。

**建议**：增加“值声明”类别，覆盖自由函数、常量及其导入绑定；自由函数作为值引用与立即调用的 resolved 形式分别写明。

### 🟠 R8. 跨层遮蔽禁令遗漏泛型形参与嵌套类型声明

跨层禁令只覆盖**值绑定**，类型—模块禁令又仅限同一作用域：[`dot_path_unification_proposal.md:61-82`](../../plan/archive/dot_path_unification_proposal.md)。

```jenny
import std.http
fn f<http>(x: http.Frame) -> void { ... }
```

内层泛型形参 `http` 会把外层模块路径改成类型投影，仍然违背“含义不随嵌套声明改变”的目标。

**建议**：要么把跨层唯一性扩展到泛型形参与嵌套类型声明，要么明确允许类型/模块跨层遮蔽并收窄“永不改变”的承诺；解析优先级和诊断只能选择一种一致口径。

### 🟠 R9. 池销毁期间的重入分配与失效操作未定义

`invalidate` 的单槽协议已补齐，但池销毁只写“析构仍 occupied 的槽”：[`drop_statement_proposal.md:73-83`](../../plan/archive/drop_statement_proposal.md)。池销毁会运行用户钩子，当前没有禁止钩子再次 `new handle` 或 `invalidate` 其他槽。

固定快照会漏掉销毁期间新占用的槽；持续扫描则可能永不结束。因此“每个池中值恰好析构一次”还缺销毁期前提。

**建议**：增加池 `Destroying` 状态，销毁期新分配确定性拒绝；每个槽先脱离工作集再运行钩子，并规定钩子 `invalidate` 其他槽时工作集如何更新。将“销毁期重入分配 / 重入失效 / panic”加入既有 L0 推演清单。

### 🟠 R10. 新 `TypePath` 的 `Self` 与泛型附着位置仍未闭合

- `PathSeg = Ident` 不含保留字 `Self`，但提案继续使用 `Self.Frame`：[`dot_path_unification_proposal.md:18,64,99-107`](../../plan/archive/dot_path_unification_proposal.md)。这是 next/00 已登记缺口，重写后仍存在。
- “每段可带泛型”使 `std<i64>.codec.Foo` 文法合法；当前唯一性规则没有说明模块段泛型实参如何拒绝。

**建议**：让首段明确接受 `Self`；语义良构规则规定泛型实参只能附着于可泛型类型/关联类型段，模块段携带实参必须给针对性诊断。多级关联投影 `T.Iter.Item` 也应补一条解析正例。

---

## 4. 次级问题

### 🟡 N1. `NEW_NOT_CONSTRUCTIBLE` 无法由所给文法到达

§2.3 承诺对 `new gc(weak)`、`new shared(m, weak)`、`new borrow`、`new raw` 给该诊断，但 `NewHead` 不接受这些形态：[`new_expression_proposal.md:66-99`](../../plan/archive/new_expression_proposal.md)。它们会更早在上下文关键字/解析阶段失败。应扩展错误恢复产生式，或把诊断契约改为解析期针对性错误。

### 🟡 N2. `NewOperand` 允许重复的 `own`

`NewOperand = [ "own" ], UnaryExpr`，而 `UnaryExpr` 自身也接受 `own`：[`new_expression_proposal.md:78-91`](../../plan/archive/new_expression_proposal.md)。因此 `new heap own own p` 文法合法。应把操作数改成无 `own` 的表达式层级，或在良构检查中明确拒绝重复 `own`。

### 🟡 N3. “按普通传参规则”与 SharedValue 必须 `own` 的措辞不一致

§2.1 开头称按普通传参规则，随后要求包括 `SharedValue` 在内的所有非 `TrivialCopy` 具名绑定必须 `own`：[`new_expression_proposal.md:42-48`](../../plan/archive/new_expression_proposal.md)。普通传参对 `SharedValue` 是 retain，并非必须 `own`。建议直接写成“创建接管值：`TrivialCopy` 复制，其余临时值移入或显式 `own`，不做隐式 retain”，避免读者误以为共享值仍可默认复制。

---

## 5. 复审确认成立的新规则

1. **同步析构公理本身成立**：禁止异步钩子、把等待暴露为显式 `.await`，与显式挂起原则一致；问题在示例与既有 `spawn_local` 例外，不在公理方向。
2. **单槽 `invalidate` 协议成立**：先校验、再失效、后析构、最后入 freelist，能阻止析构期间重入访问并保证旧值精确一次析构。
3. **结果类型本行可见的主规则成立**：具体类型下的 `new heap own p`、函数返回、`Vec.new()` 都有统一判定；剩余是品牌与泛型参数两个“完整可见”边界。
4. **字面量求解规则已形成可实施闭环**：负数、区间、递归容器、分支、泛型实参、拓宽与浮点均已补上。
5. **resolver 先于 desugar、ABI 字符串单列差分成立**：首轮两类迁移风险均有明确工程承接。

---

## 6. 建议的最后一轮修订范围

1. **先统一泛型 `new` 语义**（R1），再据此决定 `handle gc T` 等泛型嵌套的运行期承诺（R3）；这两项不能分开拍板。
2. **重写 `fiber.scope` 示例并承接 core/03 的结构化并发闭包例外**（R2）。
3. **补“完整可见”的两个边界**：品牌参数与泛型实参（R4/R6）。
4. **收紧构造与名字解析良构规则**（R5/R7/R8/R10）。
5. **补池 `Destroying` 协议和三条诊断/措辞**（R9/N1–N3）。

完成后只需针对上述点位复核，不必再全文重开四提案；随后即可进入合并迁移计划、L0 推演和联合正反例落地。

**最终意见：v2 显著收敛，但当前仍为“有条件退回修订”，暂不通过实施闸口。**
