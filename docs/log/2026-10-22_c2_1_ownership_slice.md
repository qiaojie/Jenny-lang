# C2.1 直线所有权 · 执行日志（2026-10-22）

> **计划**：[`../plan/compiler_rearchitecture_plan.md`](../plan/archive/compiler_rearchitecture_plan.md) §5 C2.1
> **规范**：[`../design/mvp/specs/core/02_ownership_and_borrowing.md`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §2.1 / §2.2 / §3.1；文法真值源 [`../design/next/specs/00_syntax_and_control_flow.md`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 附录 A
> **实现提交**：`7854c48`
> **本片不宣称 C2 准出**。E0101–E0108、CFG 汇合、RAII、视图留 C2.2 / C2.3 / C3。

## 1. 文法摩擦与回填

MVP core/02 要求 `f(mut x)`、`f(own x)`、`val y = own x`。附录 A 原来的 `Arg` 只有 `[ Ident , ":" ] , Expr`，`UnaryExpr` 只有 `!` / `-` / `~`。`own` / `mut` 是关键字，调用点和初始化因此解析失败。

按两阶段纪律内联回填，不新增产生式名，总数仍是 106：

- `UnaryExpr` 增加 `"own" , UnaryExpr`。`mut` 不是表达式前缀，`val y = mut x` 仍是语法错误。
- `Arg` 增加 `[ "mut" | "own" ]`，写在可选具名标签之后、表达式之前。

`f(own x)` 的 `own` 记在 `CallArg.mode` 上，值仍是标识符。若再让 `own` 的 nud 吃一次，打印往返会变成 `f(own own x)`。`val y = own x` 和 `f((own x))` 才是 `OwnExpr`；检查器在调用模式为空时把分组里的 `OwnExpr` 当成 `own`。

## 2. 实现口径

- 脱糖是 `compiler/src/hir/desugar.ts` 的集中 walker。`SyntaxFeature` 的 desugar/typecheck/ownership 钩子保持 `unknown`，避免特性模块、注册表和 `hir/` 成环。C2.2 再按 kind 拆回。
- 符号表是作用域栈。函数体是真作用域，块内绑定会遮蔽外层，对外层绑定的移交留在原对象上。`if` / `while` / `for` / `guard` / `mask` / `uncheck` / `match` 克隆整栈，体内移交不外溢。这是下近似：两个分支都移交之后，汇合点的使用本片抓不到。直线语料上规则是可靠的。循环前已经移交的绑定，循环体内能看见。
- 未解析的具名类型按 TrivialCopy，避免误报。`*T` 即使 pointee 未声明也是 UniqueMove。`Vec` 按名是 UniqueMove，`String` 按名是 SharedValue。`str` / `[]T` 按描述符的平凡复制处理。
- 字段全是平凡值、但有 `fn drop(own self)` 的结构体，规范里只是 NeedsDrop。本片把它判成 UniqueMove，`val y = x` 报 E0211，避免复制后双析构。非 drop 结构的字段级 `own` 不追踪。drop 体外的 `own x.field` 报 E0214，drop 体内允许。
- 已 Moved 再使用只报 E0201。解析不到的被调跳过模式检查。方法接收者的模态来自 `self` 声明；`*T` 上的 `mut self` 改 pointee，壳不必是 `var`。
- 不新造诊断码，不实现 E0216。

## 3. 验收

工作目录 `compiler/`。Node v24.15.0。

| 套件 | 结果 |
| :--- | :--- |
| `tests/grammar/run_tests.ts` | 11/11 |
| `tests/lexer/run_tests.ts` | 26/26 |
| `tests/parser/run_tests.ts` | 17/17 |
| `tests/c1_gate/run_tests.ts` | 6/6（往返 34/34 段） |
| `tests/sema/run_tests.ts` | 24/24 |
| `node src/jenny.ts grammar-check` | 退出码 0。仍提示保留字 `Self` / `try` 未在 EBNF 引用，以及 A.8 六条词法产生式不进 covers |

sema 语料覆盖：own 移交、String retain、平凡复制、平凡 `own` 不标 Moved、drop 体内拆字段、mut 赋值、分组 `(own x)`、`*T` 上的 `mut self`、缺 `own`、对借用 `own`、`own` 传给非 own 形参、use-after-own 只报 E0201、只读赋值、mut 调用点、val 调 mut self、E0214、自定义 drop 的复制、单分支缺口、循环看见先前移交、`CallArg.mode` 与 `OwnExpr` 分工、往返打印、`mut` 不是表达式前缀。

seed_10 冒烟：30 段（10 个模块的 `.jn` 与 `.jni` 双区）解析零诊断，所有权检查不抛，诊断 0 条。0 条只说明这批直线模块没有踩到本片规则，不是 M1 准出。

CLI：`node src/jenny.ts check <file>`。该段已有词法或语法诊断时跳过语义。

## 4. 下一片

C2.2：E0101–E0108。不把本片的分支下近似当成已修复。
