# 路径分隔符统一提案：以 `.` 取代 `::`

> **状态**：**修订稿 v3**（2026-10-25，v2 按 [`./surface_proposals_revision_plan.md`](./surface_proposals_revision_plan.md) 处置两轮评审，v3 按其 §8 处置复审 Round 2），待用户针对 v3 改动点复核后通过实施闸口。原八条已于 2026-10-24 拍板（§8），修订内容见 §9。实施切片落地前现行文法仍为 `::`。
> **动因**：规范一致性审计 🔴-1（[`../tests/2026-10-24_spec_consistency_audit.md`](../../tests/2026-10-24_spec_consistency_audit.md)）——C1.4 把变体路径定为 `::`，但规范正文与示例一直写 `.`（25 处）；用户评审认为 `::` 写法冗赘，要求给出更好的方案。
> **关联**：[`../design/next/specs/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 附录 A（`ModulePath` / `ImportDecl` / `TypePath`）与附录 B.2 末段 C1.4 销项；[`../design/next/specs/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.1（点号类型投影）；[`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md)（规则一的变体判定依赖本提案的名字解析）。
> **诊断码**：只给诊断名称；码号按修订计划 D10 在注册表建立后分配（名字解析归 `E03xx`，`::` 写法门禁归 `E01xx`）。

---

## 1. 现状盘点

| 用途 | 现行写法 | 分隔符 |
| :--- | :--- | :--- |
| 模块声明 / 导入 | `module a::b`、`import std::io::{read}` | `::` |
| 模块函数 | `http::get(url)`、`fmt::format(...)` | `::` |
| 枚举 / 错误变体 | `RingError::Full`（seed_10 70 处、编译器）；规范正文写 `RingError.Full`（25 处） | **两种并存** |
| 类型的静态函数 | `Vec.new()`、`BumpArena.new(4096)`、`RingBuffer.with_capacity(2)` | `.` |
| 关联类型投影 | `T.Output`、`Self.Frame`、`Foo<i64>.Output`（next/01 §1.1“告别 `<T as Trait>::Item`”） | `.` |
| 字段 / 方法 | `p.x`、`v.push(e)` | `.` |

语言已经用 `.` 访问“属于某个类型的东西”（静态函数、关联类型），变体是唯一例外。C1.4 改用 `::` 的原因是解析器实现方便，并非设计取向。

## 2. 提案

**`.` 是唯一的源码路径分隔符；`::` 从语言中删除。** 模块路径、模块成员、类型成员（静态函数、关联类型、变体、关联常量）、字段与方法一律用 `.`。

```jenny
module net.http
import std.io.{read, write}
import std.collections.{Vec}

pub fn fetch(url: str) -> Response ! NetError {
    val resp: Response = http.get(url)?             // 模块成员（函数返回须标注，类型可见提案 §1）
    val buf: Vec<u8> = Vec.new()                    // 类型的静态函数
    guard resp.ok else { raise NetError.Refused }   // 错误变体
    return resp
}

fn describe(ev: NetEvent) -> str {
    return match ev {
        NetEvent.Ping(ms) if ms > 1000 -> "slow"     // 模式中的变体路径
        NetEvent.Message { sender, payload } -> "msg"
        _ -> "other"
    }
}
```

### 2.1 理由

1. **一条规则**：“`.` 左边是谁的命名空间，就查谁的成员”。现行规则是“类型的函数用 `.`、类型的变体用 `::`、模块用 `::`”，这种不对称是模型写错的主要来源（审计中规范作者自己也一直写 `.`）。
2. **与主流一致**：Go / Python / Swift / Kotlin / TypeScript / Java 均以 `.` 作路径分隔；`::` 是 Rust / C++ 的标志，而 Jenny 已在多处有意不沿用 Rust 写法（`&T`、`'a`、`if let`、`<T as Trait>::Item`）。
3. **Token 与可读性**：`std.io.read` 较 `std::io::read` 少一半分隔字符；预期收益按 L2 纪律只作目标值，实测随 N3 指标工作统一进行（当前按用户裁定暂缓）。
4. **顺带闭合审计 🔴-1**。

## 3. 名字解析规则（本提案的核心语义）

点分名字 `a.b.c…` 在文法上是同一种结构，**由名字解析阶段逐段解析**。

### 3.1 名字种类与唯一性

参与解析的名字分四类：

- **值绑定**：局部 `val` / `var`、形参、`self`、闭包捕获项、`for` 循环变量、模式绑定（`match` 分支、`if x is some(v)`、解构）、`catch e` 绑定；
- **值声明**（复审 R7）：本模块的自由函数与常量，以及成员导入引入的函数与常量绑定（`import std.io.{read}` 中的 `read`）；
- **类型**：本模块声明或导入的类型（含嵌套类型声明）、泛型形参、`Self`；
- **模块**：`import` 引入的模块名或别名、包根（如 `std`）。

唯一性约束（违者在声明处报错）：

1. **遮蔽禁令跨嵌套作用域**（修订计划 D7；§8.2 E4 扩展）：内层引入的名字不得与**任一可见**的、属于别的种类或会改变路径含义的名字同名，无论后者在同一作用域还是外层作用域引入：
   - 值绑定不得与可见的模块、类型、值声明同名；
   - 泛型形参与嵌套类型声明不得与可见的模块、类型同名（`import std.http` 之后 `fn f<http>(…)` 报错——否则 `http.Frame` 会从模块成员变成类型投影）。
   违者报 `NAME_SHADOWS_OUTER_NAME`（取代 v2 的 `NAME_SHADOWS_MODULE_OR_TYPE`），fix_recipe 建议改名。由此任何点分路径的首段含义**永不**随内层声明的出现而改变——若只禁同一作用域，内层一个局部 `http` 就会让 `http.get` 从模块调用变成值方法调用，一个局部 `read` 会让 `read()` 从自由函数调用变成闭包调用。
2. **同一作用域内不同种类不得同名**：模块、类型、值声明两两不得同名，报 `DUPLICATE_NAME`（与现行重复声明同类）。
3. **模块成员唯一**：同一模块内子模块、类型、函数、常量不得同名。
4. **类型成员唯一**：同一类型的变体、关联函数、关联常量、关联类型共享一个成员命名空间，不得同名。

### 3.2 逐段解析

1. **首段**：按词法作用域由内向外查找；因 §3.1 的唯一性约束，命中的种类唯一。首段可以是 `Self`（保留字，见 §4 `PathHead`），按类型处理。
   - 值绑定 → 后续各段为字段 / 方法链；
   - 值声明 → 自由函数：后随 `(` 为直接调用，否则为函数值引用；常量：同值绑定，后续段为字段 / 方法链；
   - 类型 → 下一段为类型成员（变体、关联函数、关联常量、关联类型）；
   - 模块 → 下一段为模块成员（子模块、类型、函数、常量）。
2. **后续段**：按上一段的种类在其成员命名空间中查找（§3.1 第 3、4 条保证唯一），再按命中种类决定下一段的解释；命中值（函数返回值、关联常量值）后进入字段 / 方法链。
3. **类型位置**：首段只在类型与模块中查找，**跳过值绑定与值声明**；后续段只接受子模块、类型、关联类型。
5. **泛型实参的附着位置**（复审 R10）：泛型实参只能附着在解析为泛型类型或泛型关联类型的段上。附着在模块段（`std<i64>.codec.Foo`）报 `GENERIC_ARGS_ON_MODULE`；附着在非泛型类型、或个数不符，报现有泛型实参个数诊断。
6. **多级关联投影**：`T.Iter.Item` 逐段解析——`T` 为类型形参（约束含关联类型 `Iter`），`T.Iter` 为关联类型，`.Item` 为 `T.Iter` 的约束所声明的关联类型。每一段都按上一段的约束查成员，不需要 `<T as Trait>` 形态。
4. **命名惯例的地位**：类型 `UpperCamel`、值与模块 `lower_snake` 是阅读线索，**不作为解析依据**。

### 3.3 resolved AST：名字解析先于 desugar（M10）

名字解析在 desugar **之前**完成，并把每条点分路径写成带种类的 resolved 节点：

| resolved 种类 | 例 | 去糖后 |
| :--- | :--- | :--- |
| 模块成员 | `http.get` | 全限定函数引用 |
| 值声明 | `read()`（直接调用）、`apply(read)`（函数值引用）、`MAX_LEN` | 全限定函数调用 / 函数值 / 常量引用 |
| 变体构造 | `NetError.Refused`、`NetEvent.Ping(1)` | 变体值（不是对局部值 `NetError` 的字段访问） |
| 关联函数 / 关联常量 | `Vec.new`、`Limits.MAX` | 全限定成员引用 |
| 真实字段 / 方法 | `p.x`、`v.push(e)` | 对值根的字段访问 / 方法调用 |

现行 desugar 把 `PathExpr` 去糖为 opaque、`FieldExpr` 去糖为对值根的字段访问（`compiler/src/hir/desugar.ts`）。删除 `PathExpr` 后若只把 `NetError.Refused` 当普通字段链，所有权检查会去找不存在的局部值 `NetError`；因此 resolver 必须先于 desugar 区分上表五类，所有权与类型检查只消费 resolved AST。

## 4. 文法与编译器改动

```ebnf
ModulePath  = Ident , { "." , Ident } ;
ImportDecl  = [ "pub" ] , "import" , ModulePath , [ "." , "{" , IdentList , "}" ]
            | "import" , "c" , StringLit , "as" , Ident ;
TypePath    = PathHead , { "." , PathSeg } ;          (* 类型位置；每段可带泛型实参 *)
PathHead    = "Self" | PathSeg ;                      (* Self 只能作首段，不带实参 *)
PathSeg     = Ident , [ "<" , TypeArgList , ">" ] ;   (* 实参只许附着于泛型类型 / 关联类型段，§3.2 第 5 条 *)
```

- **每个路径段可带泛型实参**（修订计划 D2）：`Foo<i64>.Output`、`std.codec.Foo<i64>.Output`、`T.Iter.Item`、`Self.Frame` 都由同一产生式表达；`Self` 进入 `PathHead`，关闭 next/00 已登记的“`TypePath` 不含 `Self`”缺口（复审 R10）；原 `TypeExpr` 末尾的 `TypePath , [ "." , Ident ]` 投影后缀删除。仅限类型位置——表达式位置泛型调用 `Vec.new<T>()` 仍归附录 B.2 第 6 条，不在本提案。
- **表达式**：删除 `PathExpr`（C1.3 保守扩展）；`A.B` 解析为后缀 `.` 链，由 §3.3 resolver 分类。
- **模式中的变体**：路径改为点分；**单个裸标识符仍是绑定模式**，含 `.` 的才是路径。
- **记录字面量**：点分路径后随 `{` 即 struct / 变体记录字面量（构造文法统一见类型可见提案 §3）；条件位置照旧抑制（附录 B.2 第 7 条，抑制清单随类型可见提案 §3.2 扩展）。
- **`::` 写法门禁**（修订计划 D11，修订 §8 第 6 条）：不恢复 `::` 写法；词法遇 `::` 时报门禁诊断 `FORBIDDEN_COLONCOLON_PATH`（`E01xx`，与 `E0101`–`E0103`、`E0107` 同族），提示“路径分隔符已统一为 `.`”，并按 `.` 恢复解析以便继续报告后续错误。

编译器消费者：lexer（`::` 门禁）、`rd_parser` / `expr_core` / `core_decl`（路径与导入、`PathSeg`）、`closures`（构造前缀的路径判定，随 `new` 提案改写）、新增 **resolver**（作用域表、§3.1 唯一性诊断、§3.3 resolved AST）、`desugar`（改为消费 resolved AST）、`ast_printer`、`type_terms`、`jenny.ts` 摘要、`ebnf_sync` 标点白名单；生成物重新生成。

## 5. canonical ABI 名称（修订计划 D8）

错误码哈希输入（core/04 §1 第 2 条）由 `"pkg::mod::ErrorName"` 改为 **`"pkg.mod.ErrorName"`**，全语言只剩一种分隔符。MVP 前没有已发布产物，现在改没有兼容负担；但它会一次性改变所有具名错误的运行期码值，结构 AST 差分发现不了，因此：

- 迁移计划单列“ABI 字符串”类别：哈希输入、`__jn_error_registry`、符号表 / 名字修饰中出现的全限定名；
- 以 ABI 字符串差分验收：迁移前后逐个具名错误比对“旧串 → 新串 → 新码值”，差异恰好等于该类别清单；
- Rust 对照文件与史证文本中的 `::` 不迁移。

## 6. 值命名空间中的构造器词（修订计划 D9）

命名统一提案 §6.3 曾让 `shared` / `handle` 在值命名空间中作为模块路径承载工厂函数；`new` 提案收走工厂函数后：

- 删除 `handle` 命名空间；
- `shared.lock_pair` / `shared.lock_all` 迁入 `std.sync`（需 `import std.sync`，调用写 `sync.lock_pair(a, b, f)`）；
- 构造器词（`heap` / `gc` / `shared` / `handle` / `arena` / `raw` / `borrow` / `stack`）在值命名空间完全空出，只在类型头与 `new` 头生效；用户可用这些词作局部名，§3.1 遮蔽禁令不涉及它们（它们不是模块或类型）。

## 7. 迁移

沿用命名统一的差分路线（[`./naming_n2_migration_plan.md`](./naming_n2_migration_plan.md)），并入四提案合并迁移切片：

1. 冻结拼写无关基线（`type_terms` 导出，路径按段归一化）；
2. 机械改写，按类别分别计数与验收：

| 类别 | 规模（2026-10-25 grep 粗计） | 处理 |
| :--- | :--- | :--- |
| seed_10 Jenny 源码（`.jn` / `.jni`） | 13 个文件、70 处 | 迁移 |
| seed_10 Rust 对照（`.rs`，10 个文件） | — | **不迁移** |
| 规范中 Jenny 代码与 EBNF | 约 52 行含 `::`，逐行分类 | 迁移 |
| 规范散文中的写法说明 | 含于上行 | 迁移，史证语境（“原 / 旧 / 更名自”）保留 |
| ABI 字符串 | core/04 第 48 行等 | 按 §5 单列 |
| 编译器测试语料 | 7 个文件 | 迁移 |

3. 切换编译器，结构差分 + resolved AST 差分 + ABI 字符串差分，差异逐条登记。

**吸取 N2 教训**（审计 🔴-4 / 🟠-9）：改写后对正文做“语义反转 / 映射多对一 / 嵌套围栏 / 非 jenny 围栏”专项检查，不只依赖代码差分。

## 8. 拍板结论（2026-10-24，用户裁定）

> 用户原话：“`::` 写法不保留，统一用 `.`，其余按你的建议来。”

1. **总方向**：采纳，`.` 为唯一路径分隔符。
2. **名字解析**：采纳，首段按“值 → 类型 → 模块”经作用域查找解析。
3. **遮蔽禁令**：采纳，报错。（码号由 2026-10-25 D10 改为注册表分配；范围由 D7 扩展为跨嵌套作用域，见 §3.1。）
4. **类型位置合并**：采纳。（2026-10-25 D2 修订为每段可带泛型实参，见 §4。）
5. **记录字面量**：采纳。
6. **`::` 的去留**：**彻底删除**写法。（2026-10-25 D11：补 `E01xx` 门禁诊断，只给改写提示，不恢复写法，见 §4。）
7. **范围**：采纳，前导点简写留作第二步候选。
8. **时序**：采纳。审计第 1 批机械修复（已完成）→ 四提案合并迁移切片 → 审计第 2 批其余项。

## 9. 修订记录

**v2（2026-10-25）**，依据修订计划（D1–D11 用户 2026-10-25 “其他建议都没有问题”）：

- `TypePath` 改为每段可带泛型实参，恢复 `Foo<T>.Output` / `m.Foo<T>.Output`（评审 B5 / D2）；
- §3 重写名字解析：值绑定全集（含 `for`、模式、`catch`）、遮蔽禁令跨嵌套作用域、类型与模块不得同名、模块成员与类型成员唯一、后续段与类型位置规则（M8 / D7）；
- 新增 §3.3 resolved AST，名字解析先于 desugar（M10）；
- 新增 §5 canonical ABI 名称改为 `.` 并单列迁移与差分（M9 / D8）；
- 新增 §6 构造器词在值命名空间空出、`handle` 命名空间删除、`lock_pair` / `lock_all` 迁入 `std.sync`（🟠-5 / D9）；
- `::` 补 `E01xx` 门禁诊断（🟡-9 / D11）；
- 示例按合并规则补标注（M12）；迁移按类别计数并排除 Rust 对照文件（N6）；诊断只给名称（D10）。

**v3（2026-10-25）**，依据修订计划 §8（复审 Round 2；E4 用户 2026-10-25 “按建议实施”）：

- §3.1 名字种类新增“值声明”（自由函数、常量及其成员导入绑定），§3.2 首段与 §3.3 resolved AST 区分函数直接调用与函数值引用（R7）；
- §3.1 跨层唯一性扩展：泛型形参、嵌套类型声明不得与可见模块 / 类型同名，值绑定不得与可见值声明同名；诊断改名 `NAME_SHADOWS_OUTER_NAME`；同一作用域内模块 / 类型 / 值声明两两不得同名（R8 / E4）；
- §4 `PathHead` 接受 `Self`；§3.2 泛型实参只许附着于泛型类型 / 关联类型段，模块段报 `GENERIC_ARGS_ON_MODULE`；补 `T.Iter.Item` 多级投影解析（R10）。
