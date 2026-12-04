# C2.2 禁用语法与 ensures · 执行日志（2026-10-22）

> **计划**：[`../plan/compiler_rearchitecture_plan.md`](../plan/archive/compiler_rearchitecture_plan.md) §5 C2.2
> **规范**：[`../design/next/specs/00_syntax_and_control_flow.md`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §1.3；形式化诊断表 [`../design/archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md`](../design/archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md)（E0101–E0108 行与 §6.1 第 3 条）
> **实现提交**：`fdddbbd`
> **本片不宣称 C2 准出**。CFG 汇合、覆写三步、LIFO RAII 留 C2.3。视图留 C3。

## 1. 口径

E0108 按形式化表：改了字段的 `pub fn (mut self)` 缺少 `ensures`。论文 §3.3 的反向检查（有 `ensures` 但某条返回路径没赋值）不是本片。有任意一条 `ensures` 即通过，不核对它有没有点名该字段，也不做全路径覆盖。

E0106 仍是 C2.1 的只读修改。形式化表里另一个 `E0106_MISSING_TRY_OPERATOR` 不实现。没有新诊断码，也没有把禁用形回填成产生式。产生式总数仍是 106。

`loop` / `defer` 不是关键字。`loop { }` 今天按结构体字面量解析，本片不为此单独立码。

## 2. 实现

- E0101 / E0102 / E0103 在解析器里识别并恢复，避免连锁 E0105。按位 `&` 与 `&&` 仍走中缀。`import c "..." as` 与 `.as<T>()` / `.try_as<T>()` 不报 E0103。
- E0105 按路径后缀打在原有词法/语法诊断上，原文保留。带 E0105 的段不跑语义。E0109 仍是 E0109。
- E0107 只看类型名最后一段是否恰好为 `Option` 或 `Result`。
- E0104 / E0108 在 `verify/syntax_checker.ts`。同目录同茎的 `.jni` 与 `.jn` 都解析成功才配对。键是 `Owner.name`；`impl Trait for T` 用 `T`。trait 方法不要求本模块给出函数体。蓝图上的 `ensures` 对 `.jn` 函数体有效。
- `SyntaxFeature` 的 desugar/typecheck/ownership 钩子仍是 `unknown`。

## 3. 验收

工作目录 `compiler/`。Node v24.15.0。

| 套件 | 结果 |
| :--- | :--- |
| `tests/grammar/run_tests.ts` | 11/11 |
| `tests/lexer/run_tests.ts` | 26/26 |
| `tests/parser/run_tests.ts` | 17/17 |
| `tests/c1_gate/run_tests.ts` | 6/6（往返 34/34 段） |
| `tests/sema/run_tests.ts` | 24/24 |
| `tests/sema/syntax_tests.ts` | 33/33 |
| `node src/jenny.ts grammar-check` | 退出码 0。仍提示保留字 `Self` / `try` 未在 EBNF 引用，以及 A.8 六条词法产生式不进 covers |

seed_10：30 段，解析零诊断。E0107 = 0，E0104 = 0，配对后 E0108 = 0。只看 `.jn`、不带蓝图时 E0108 = 12，因为契约写在 `.jni` 上。`tests/sema/run_tests.ts` 的冒烟计数是这 12 条，不要求为零。这不是 C2 准出。

语法语料覆盖：`&T` / `&mut T` / `&self` / `&mut self` / `&*T` / `&^T` / `&expr`、按位与、`let` / `let mut` / `if let`、`x as T`、`import c … as`、`.as` / `.try_as`、`Option` / `Result` / `EvalResult` / `ok()`、缺函数体、trait 与私有函数不配对、E0105 挡住语义、有 ensures 的单分支漏赋值、只经 `self.method()` 改字段。
