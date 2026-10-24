# 路径分隔符统一提案：以 `.` 取代 `::`

> **状态**：**提案，待拍板**（2026-10-24）。拍板前不改现行规范与编译器，现行文法仍为 `::`。
> **动因**：规范一致性审计 🔴-1（[`../tests/2026-10-24_spec_consistency_audit.md`](../tests/2026-10-24_spec_consistency_audit.md)）——C1.4 把变体路径定为 `::`，但规范正文与示例一直写 `.`（25 处）；用户评审认为 `::` 写法冗赘，要求给出更好的方案。
> **关联**：[`../design/next/specs/00_syntax_and_control_flow.md`](../design/next/specs/00_syntax_and_control_flow.md) 附录 A（`ModulePath` / `ImportDecl` / `TypePath`）与附录 B.2 末段 C1.4 销项；[`../design/next/specs/01_traits_and_generics.md`](../design/next/specs/01_traits_and_generics.md) §1.1（点号类型投影）。

---

## 1. 现状盘点

| 用途 | 现行写法 | 分隔符 |
| :--- | :--- | :--- |
| 模块声明 / 导入 | `module a::b`、`import std::io::{read}` | `::` |
| 模块函数 | `http::get(url)`、`fmt::format(...)` | `::` |
| 枚举 / 错误变体 | `RingError::Full`（seed_10 70 处、编译器）；规范正文写 `RingError.Full`（25 处） | **两种并存** |
| 类型的静态函数 | `Vec.new()`、`BumpArena.new(4096)`、`RingBuffer.with_capacity(2)` | `.` |
| 关联类型投影 | `T.Output`、`Self.Frame`（next/01 §1.1“告别 `<T as Trait>::Item`”） | `.` |
| 字段 / 方法 | `p.x`、`v.push(e)` | `.` |

语言已经用 `.` 访问“属于某个类型的东西”（静态函数、关联类型），变体是唯一例外。C1.4 改用 `::` 的原因是解析器实现方便（表达式 `A.B` 已能解析为字段访问，只有模式位置需要改动），并非设计取向。

## 2. 提案

**`.` 是唯一的路径分隔符；`::` 从语言中删除。** 模块路径、模块成员、类型成员（静态函数、关联类型、变体、关联常量）、字段与方法一律用 `.`。

```jenny
module net.http
import std.io.{read, write}
import std.collections.{Vec}

pub fn fetch(url: str) -> Response ! NetError {
    val resp = http.get(url)?                 // 模块成员
    val buf = Vec.new()                       // 类型的静态函数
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
4. **顺带闭合审计 🔴-1**：规范正文的 25 处 `.` 变为正确写法；需迁移的是 seed_10 与编译器（约 70 处，可机械处理）。

## 3. 名字解析规则（本提案的核心语义）

点分名字 `a.b.c…` 在文法上是同一种结构，**由语义阶段按首段解析**：

1. **首段查找顺序**（词法作用域由内向外，同一作用域内按下列种类判定）：
   - **值绑定**（局部 `val` / `var`、形参、`self`、捕获项）→ 其后各段为字段 / 方法链；
   - **类型**（本模块声明或导入的类型、泛型形参、`Self`）→ 下一段为类型成员：变体、静态函数、关联类型、关联常量；
   - **模块**（`import` 引入的模块名或别名、包根如 `std`）→ 下一段为模块成员（子模块、类型、函数）。
2. **遮蔽禁令（新增诊断，码号待拍板，建议 `E0110_NAME_SHADOWS_MODULE_OR_TYPE`）**：同一作用域内，值绑定不得与可见的模块名或类型名同名；违者在绑定点报错，fix_recipe 建议改名。理由：确定性优先——不允许 `a.b` 的含义随局部变量是否存在而悄然改变（Go 靠 lint 处理同类问题，Jenny 定为错误）。
3. **命名惯例的地位**：类型 `UpperCamel`、值与模块 `lower_snake` 是阅读线索，**不作为文法或解析依据**；解析只依赖第 1 条的作用域查找。
4. **类型位置**：`std.collections.Vec<i64>`（模块路径 + 类型）与 `T.Item`（关联类型投影）合并为同一点分类型名产生式，语义阶段按首段种类区分。原 `TypePath ["." Ident]` 的投影后缀并入路径本身，文法变简单。

## 4. 文法与编译器改动

| 位置 | 现行 | 提案 |
| :--- | :--- | :--- |
| `ModulePath` | `Ident {"::" Ident}` | `Ident {"." Ident}` |
| `ImportDecl` | `… ModulePath ["::" "{" IdentList "}"]` | `… ModulePath ["." "{" IdentList "}"]` |
| `TypePath` | `Ident {"::" Ident} ["<" TypeArgList ">"]`，投影另写 `["." Ident]` | `Ident {"." Ident} ["<" TypeArgList ">"]`，投影并入 |
| 表达式 `PathExpr`（C1.3 保守扩展） | `a::b::C` | **删除**：`A.B` 照常解析为字段访问链，由语义阶段按 §3 解析（与 `Vec.new()` 现行机制相同） |
| 模式中的变体 | `TypePath ["(" … ")" \| "{" … "}"]` | 同产生式，路径改为点分；**单个裸标识符仍是绑定模式**，含 `.` 的才是路径 |
| 记录字面量 | `TypePath "{" FieldInitList "}"` | 点分路径后随 `{`（非条件位置）即结构体 / 变体记录字面量，如 `OrderError.Rejected { reason: 1, parent: own err }`；条件位置照旧抑制（附录 B.2 第 7 条） |
| `::` token | 结构标点 | 词法保留该 token **仅用于针对性诊断**：“`::` 路径已统一为 `.`”，附 fix_recipe（面向 Rust 训练出的模型习惯） |

编译器消费者：lexer（`::` 降为诊断专用）、`rd_parser` / `expr_core` / `core_decl`（路径与导入）、`closures`（`heap` / `gc` 构造前缀的路径判定）、`ast_printer`、`type_terms`、`jenny.ts` 摘要、`ebnf_sync` 标点白名单；生成物重新生成。名字解析与遮蔽诊断需要在 sema 增加作用域表——这是本提案唯一的新编译器能力。

**不在本提案**：表达式位置泛型调用 `Vec.new<T>()`（附录 B.2 第 6 条，独立未决）；前导点简写 `.Ping(ms)`（Swift 式，第二步候选，待本提案落地后单独评估）。

## 5. 迁移

沿用命名统一的差分路线（[`./naming_n2_migration_plan.md`](./naming_n2_migration_plan.md)）：

1. 用现行编译器导出基线（可复用 `type_terms` 导出；路径分隔符差异在比较器中按段归一化）；
2. 机械改写：seed_10（23 个文件、约 70 处）、规范中 `::` 模块路径与模块函数（约 30 处）、编译器测试语料；
3. 切换编译器，结构差分，差异逐条登记。

**吸取 N2 教训**（审计 🔴-4 / 🟠-9）：改写后对正文做“语义反转 / 映射多对一 / 嵌套围栏 / 非 jenny 围栏”专项检查，不只依赖代码差分。

## 6. 风险

| 风险 | 缓解 |
| :--- | :--- |
| `a.b.c` 单看一段不知是模块、类型还是值 | 作用域查找确定、遮蔽禁令保证唯一；命名惯例提供视觉线索 |
| 遮蔽禁令带来新的改名摩擦 | 只在同作用域同名时触发，诊断附改名建议；实测摩擦大再评估放宽 |
| 以 Rust 为主要训练来源的模型继续写 `::` | 词法保留 `::` 并给出针对性诊断与 fix_recipe |
| 与 C1.4 裁定、next/00 附录 B.2 销项冲突 | 拍板后以本提案取代 C1.4 的 `::` 裁定，附录 B.2 销项改写并注明 |

## 7. 待拍板清单

1. **总方向**：`.` 为唯一路径分隔符，删除 `::`（建议采纳）。
2. **名字解析**：首段按“值 → 类型 → 模块”种类经作用域查找解析（§3 第 1 条）。
3. **遮蔽禁令**：值绑定不得与同作用域可见的模块名 / 类型名同名，报错而非警告；码号建议 `E0110_NAME_SHADOWS_MODULE_OR_TYPE`。
4. **类型位置合并**：模块路径与关联类型投影合并为同一点分类型名产生式（§3 第 4 条）。
5. **记录字面量**：点分路径后随 `{` 即记录字面量，条件位置照旧抑制（§4）。
6. **`::` 的去留**：词法保留、仅作针对性诊断（建议），或彻底删除 token。
7. **范围**：前导点简写不在本提案，作为第二步候选。
8. **与审计关系**：本提案取代审计 🔴-1 原定的“同步到 `::`”处置；迁移时序放在审计第 1 批机械修复之后、第 2 批其余项之前。
