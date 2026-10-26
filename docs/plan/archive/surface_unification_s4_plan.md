# 语言表面统一 S4：语法切换实施细化

> **状态**：**完成**（2026-10-25，Q1–Q3 用户“按建议”；结果见 §9，日志 [`../log/2026-10-25_surface_unification_s4.md`](../../log/2026-10-25_surface_unification_s4.md)）。
> **上游**：[`./surface_unification_migration_plan.md`](./surface_unification_migration_plan.md) §5（S4 范围、验收）；四份提案 v3.1；基线 tag `pre-surface-unification`（[`../log/2026-10-25_surface_unification_s3.md`](../../log/2026-10-25_surface_unification_s3.md)）。
> **先例**：命名统一 N2（[`./naming_n2_migration_plan.md`](./naming_n2_migration_plan.md)、`compiler/tools/naming_migrate.ts`）。

---

## 1. 范围（只改语法，不改语义）

| 进 S4 | 留 S5 |
| :--- | :--- |
| 路径 `.`：`ModulePath` / `ImportDecl` / `TypePath = PathHead {"." PathSeg}`、表达式 `A.B` 链、模式中的点分变体；`::` 门禁 E0110 | — |
| 名字解析器 resolver（作用域表、四类名字、resolved 分类）与唯一性诊断 E0316 / E0317 / E0318 | 声明处类型可见 E0311 与补标注 |
| `new` 文法全部类型头与选项、`NewHeadRecovery`；门禁：仅 `new heap`（非闭包操作数）为 MVP，其余 E0109 | E0306–E0310、W0303、E0307 的非门禁形态 |
| 合并构造文法 `ConstructExpr`（记录 / 标量 / 数组构造头、`fill:`）、`ForBinding` 标注文法 | E0314 / E0315 与字面量定型 |
| `drop x` 语句（σ 迁移与作用域出口同一织入）、`drop(x)` 门禁 E0111、`own own` E0223 | E0219–E0221 |
| 全部语料机械迁移：`::`、分配字面量、工厂、`heap` / `gc` 闭包、`.drop()`、`.release()` → `.invalidate()`、`stack.alloc`、`[v; N]`、`lock_pair`、ABI 哈希串 | `fiber.scope` 示例、组合矩阵、池协议等规则条文 |
| 规范中描述这些写法的语法条文（next/00 附录 A、§1.2、§1.5、附录 B.2；surface/02 名字解析新节；core/02 中 `x.drop()` 的措辞） | 新语义规则条文 |

## 2. 工作顺序

S4 最终是一次 `feat(spec+compiler)` 提交。中间步骤较多，建议在本地分支 `s4-surface-switch` 上用 WIP 提交保存进度，完成后 squash 成一条提交并入 `develop`（**待确认 Q1**）。

1. **迁移工具**（旧解析器下编写并干跑）：`compiler/tools/surface_migrate.ts`，先 `--dry` 输出改写清单与残留清单，交用户抽查；
2. **执行迁移**：工具跑一次后冻结留档（之后旧解析器不再能解析语料）；
3. **文法真值源**：改 next/00 附录 A 与 §1.2 / §1.5 / 附录 B.2，`grammar-sync`；
4. **编译器切换**（§4）；
5. **人工改写**：EBNF 之外的规范正文、表格、行内代码（按 S3 围栏外盘点逐类处理）、LaTeX 哈希串、`stack.alloc` 填充值、`lock_pair` 补 `import std.sync`；
6. **规范条文**：surface/02 新增名字解析节，next/00 引用之；
7. **测试**：解析 / 语义套件语料迁移、naming 交接、surface 套件切到差分模式、新增语法层正反例；
8. **差分与对账**（§5），全量验收，squash 提交。

## 3. 迁移工具 `surface_migrate.ts`

运行环境与 N2 相同：在切换解析器之前用旧 AST 的 span 定位，替换原文子串，跑一次后冻结。

| 对象 | 定位 | 改写 | 自动 / 人工 |
| :--- | :--- | :--- | :--- |
| `::` 路径分隔 | jenny 代码中的 `::` 词法记号（Jenny 代码里 `::` 只作路径分隔） | → `.` | 自动 |
| 分配字面量 `heap T{…}` / `gc T{…}` | `AllocLiteralExpr` span 起点 | 前插 `new ` | 自动 |
| `heap fn[…]` / `gc fn[…]` | `ClosureExpr.track ≠ null` 的 span 起点 | 前插 `new ` | 自动 |
| `shared.new*(x)` | 工厂 `CallExpr` | `new shared[(mode)] own x`；实参为字面量或非标识符时列入人工清单（如 `new_atomic(0)` 须写 `i64 { 0 }`，类型从声明标注取） | 自动 + 人工复核 |
| `handle.alloc(v)` | 同上 | `new handle own v` | 自动 |
| `a.alloc(T{…})` | 方法 `alloc` + 单个记录字面量实参 | `new arena(mut a) T{…}` | 自动 |
| `stack.alloc<T>(n)` | 旧文法误解析形状 `(stack.alloc < T) > (n)` | `new stack [n]T { fill: v }`；`T` 为数值标量时 `v = 0`，其余人工 | 自动 + 人工 |
| `x.drop()` 语句 | `ExprStmt` 中零实参 `drop` 方法调用 | `drop x` | 自动 |
| `h.release()` | 零实参 `release` 方法调用 | `h.invalidate()` | 自动 |
| `shared.lock_pair` / `lock_all` | 点分链 | `sync.lock_pair`，补 `import std.sync` | 人工（规模个位数） |
| `[v; N]` | 文本 | `[N]T { fill: v }` | 人工（1 处） |
| 行内代码 | `.md` 围栏外的 `` `…` ``，逐段按类型、表达式、声明尝试完整解析 | 完整解析的按上面规则改写 | 自动 |
| 其余 | 残留扫描（S3 盘点七类） | 逐条处置并登记 | 人工 |

史证语境（“原 / 旧 / 更名自 …”）、他语言写法（Rust `<T as Trait>::Item`、C++）保留原样；工具对这类段落只报告不改写。

## 4. 编译器改动

### 4.1 AST（`surface_ast.ts`）

- **`TypeName`**：`{ head: "Self" | null, path: string[], segArgs: TypeExpr[][] }`，`segArgs[i]` 是第 i 段的泛型实参；删除 `typeArgs` 与 `projection`（投影并入路径）。消费者 `type_terms`、`ast_printer`、`type_wellformed`、`ownership_checker` 的类型归类同步。
- **删除** `PathExpr`、`StructInitExpr`、`AllocLiteralExpr`。表达式中的 `A.B` 一律解析为 `FieldExpr` 链，由 resolver 分类。
- **新增**：
  - `NewExpr { options: NewOption[], head: NewHead, operand: Expr }`，`NewHead = { ctor, mode?, weak?, mutBorrow?, arena?: string, recovery: boolean }`；
  - `ConstructExpr { head: TypeName | ScalarHead | ArrayHead, init: InitList }`，`InitList` 为字段 / 位置 / `fill` 三形之一；
  - `DropStmt { target: Expr }`；
  - `ForStmt` 的两个绑定各加 `type: TypeExpr | null`。
- `ClosureExpr.track` 删除（堆闭包经 `NewExpr` 表达）。

### 4.2 解析器与特性模块

| 模块 | 改动 |
| :--- | :--- |
| `rd_parser` | `parseTypePath`：首段可为 `Self`，每段可带 `<…>`；遇 `::` 报 E0110 并按 `.` 继续 |
| `expr_core` | `pathNud` 只产出 `IdentExpr`；后缀 `.` 链照旧；`IdentExpr` / 点分链后紧跟 `{`（非条件位置）→ 转为 `ConstructExpr`，构造头为由链转换的 `TypeName`；构造头内 `<…>` 试探解析（整条路径后紧跟 `{` 才成立）；`[` 起始先试探 `"[" Expr "]" TypeExpr "{"` 数组构造头，失败回落 `ArrayLit`；标量类型关键字后随 `{` → 标量构造 |
| 新特性模块 `syntax/new_expr` | `new` nud（上下文关键字判定：后随 `NewHead` 首词，或 `(` 配对后随 `NewHead` 首词，前瞻不跨语句终结）；`NewOption`、`NewHead`、`NewHeadRecovery`、`NewOperand = UnaryExpr`；门禁规则 |
| `closures` | 删 `heap` / `gc` 前缀 nud 与 `AllocLiteral`；只保留 `ClosureExpr` |
| `core_stmt` | `DropStmt`（语句开头的 `drop` 后随表达式起始记号且不是 `(` 时生效） |
| `control_flow` | `ForBinding` 可选标注 |
| `patterns` | 变体模式路径为点分 `TypePath`；单个裸标识符仍是绑定模式 |
| `core_decl` | `ModuleDecl` / `ImportDecl` 点分 |
| `expr_core` / 通用 | `own` 连续叠用报 E0223 |

### 4.3 名字解析器 `src/resolve/resolver.ts`（新增）

- **输入**：一个模块的 `.jn` 与配对 `.jni` 的 AST。**输出**：侧表 `Map<Node, Resolution>`（不改写 AST，打印器与差分不受影响）以及诊断。`Resolution` 五类：`module-member`、`variant`、`assoc`（关联函数 / 常量 / 类型）、`value-decl`（自由函数直接调用 / 函数值 / 常量）、`field-chain`；另有 `external`（外部导入成员，蓝图不可用时，迁移计划 Q2）。
- **作用域**：模块级（类型声明、值声明、导入的模块与成员、prelude）→ 函数级（形参、泛型形参、`Self`）→ 块级（`val` / `var`、`for`、模式绑定、`catch`、闭包捕获与形参）。
- **prelude**：`Vec`、`String`、`SlotBuf`、`BumpArena`、`Option` 系 `some` / `null` 等现行内建名，表单列在 resolver 内并注明出处。
- **唯一性**：E0316（内层名字与可见外层名字冲突，按路径提案 §3.1 第 1 条两款）、E0317（同一作用域内模块 / 类型 / 值声明同名）、E0318（泛型实参附着于模块段）。
- **调用点**：`jenny.ts check` 中在解析之后、`desugar` 之前运行；`desugar` 消费侧表：`field-chain` 去糖为字段访问，`module-member` / `variant` / `assoc` / `value-decl` / `external` 去糖为 opaque 引用（与现行 `PathExpr` 去糖一致）。
- **E0111**：`drop(x)` 形态在 resolver 确认 `drop` 未解析到用户函数后报出。

### 4.4 语义与门禁

- `desugar`：`ConstructExpr` 记录头 → 现有 `struct`；标量 / 数组头 → 各初始化项的序列；`NewExpr` → `heap` 记录操作数沿用现有 `alloc`，其余为操作数的求值（`own` 照常移交）；`DropStmt` → 对目标的 `own` 消费（σ → Moved，出口不再析构，与现行 `own x` 实参同一路径）。
- 门禁（E0109）：`new` 的非 `heap` 类型头、`new heap` 闭包操作数、`new(...)` 选项、`NewHeadRecovery`。
- 其余消费者：`ast_printer`、`type_terms`、`surface_terms`（新侧投影，见 §5）、`term_export`、`jenny.ts` 摘要、`ebnf_sync` 上下文关键字白名单（增 `new`、`stack`、`drop`、`fill`）、`coverage_table`、生成物。

### 4.5 文法真值源

附录 A 增删按迁移计划 §5.1。产生式净增约 12（删 `AllocLiteral` / `StructInitExpr` / `FieldInitList`，增 `NewExpr` 等 15 条），总数以 `grammar-sync` 实测为准写入提交主题。

## 5. 差分与对账

`surface_terms` 改为投影新 AST；`tests/surface/run_tests.ts` 的防漂移项改为差分项：

1. **结构差分**（逐流，`compareSurface` 加映射规则）：
   - `new`、`drop`、`decl`、`type` 四流必须逐项相等；
   - `path` 流**非对称等价**：旧侧 `path(…)`（`::` 写法）在新侧必须是 resolver 判定的非字段类（输出为 `path(…)`），**落为 `chain(…)` 即报错**——这就是 resolved AST 差分；旧侧 `chain(…)` 在新侧可为 `chain(…)`，或因首段是类型 / 模块而改判为 `path(…)`（`Vec.new`、规范原写 `.` 的变体），后者计数并列入报告，不算差异；
   - 其余差异必须恰好等于 `tests/surface/accepted_diffs.json`，逐条附理由（预期类别：`stack.alloc` 补的填充值、`lock_pair` 迁 `std.sync`、旧文法解析失败的段在新文法下可解析等）。
2. **ABI 串差分**：每个文件的新键等于旧键把 `::` 换成 `.`，新码值等于 `fnv1a32(新键)`；对照表写入 `tests/surface/abi_strings.json`（旧串 / 新串 / 旧码 / 新码），供 C3 后端验收引用。
3. **围栏外盘点对账**：七类旧写法逐文件计数；迁移后非零的每一项登记在 `accepted_diffs.json` 的 `outside` 段，写明理由（史证、他语言、LaTeX 等）。
4. **命名基线交接**：naming 套件第 5 项不再对比 `pre-naming-unification`（S4 会改变其中 `alloc` / `closure` / `factory` 三类位点），改为断言该基线文件冻结未变；类型项流的连续性由 surface 套件的 `type` 流承担。`compiler/tests/naming/accepted_diffs.json` 原样保留作史证。

## 6. 验收

1. `grammar-check`、`diag-check` 退出 0；全部 8 个套件全绿；seed_10 20/20；
2. §5 四项全部满足；
3. 迁移工具残留清单清零或逐条登记；
4. 语法层正反例（迁移计划 §5.4 第 6 条）全部落入测试：`::` 门禁、`drop(x)` 门禁、`own own`、`import std.io.{read}` 后 `read()` 与同名局部（拒）、`fn f<http>`（拒）、`std<i64>.codec.Foo`（拒）、`Self.Frame` / `T.Iter.Item` / `Foo<T>.Output` / `m.Foo<T>.Output`（准）、嵌套作用域与模式绑定遮蔽（拒）、条件位置四种花括号形态、`[a][0]` 与 `[3]i64 { … }` 消歧、非 `heap` 的 `new` 被 E0109 拦截；
5. 审计脚本 D1–D3 不新增问题（D3 解析失败段数只许减少）。

## 7. 风险与对策

| 风险 | 对策 |
| :--- | :--- |
| 工作量集中在一次提交，中途难以回退 | 本地分支 WIP 提交（Q1），任何一步可回到上一个 WIP |
| resolver 是新组件，分类错误会让所有权检查读错路径 | resolved AST 差分以旧 `::` 写法为真值；seed_10 无 `import`，先在它上面跑通 |
| `TypeName` 结构变更波及面大 | 一次性改全部消费者，`tsc` 级检查靠现有套件覆盖；`type` 流逐项相等是兜底 |
| 规范正文人工改写量大（围栏外 `::` 87、工厂 36 等） | 按盘点逐文件处理，每类对账；史证语境不改并登记 |
| 规范代码块 35 段本就解析失败，工具定位不全 | 这些段走残留扫描；D3 段数只许减少 |

## 8. 待确认

| # | 问题 | 建议 |
| :---: | :--- | :--- |
| Q1 | S4 过程中的进度保存 | 本地分支 `s4-surface-switch` 上 WIP 提交，完成后 squash 为一条 `feat(spec+compiler)` 并入 `develop`；分支不推送 |
| Q2 | 迁移工具干跑后是否要你抽查 | 要：干跑输出改写清单与残留清单（预计数百条），我先自查分类，你抽查后再执行 |
| Q3 | naming 套件第 5 项的交接方式 | 按 §5 第 4 条：改为断言旧基线冻结，类型项连续性由 surface `type` 流承担 |

**裁定（2026-10-25）**：用户“按建议”——Q1–Q3 全部按建议。

## 9. 结果（2026-10-25）

- **文法**：附录 A 112 → 124 条产生式（删 `AllocLiteral` / `StructInitExpr` / `FieldInitList`，增 `PathHead` / `PathSeg` / `ForBinding` / `DropStmt` / `NewExpr` / `NewOption` / `NewHead` / `NewHeadRecovery` / `NewOperand` / `ConstructExpr` / `ConstructHead` / `ConstructableScalar` / `ArrayHead` / `InitList` / `PosInit`）；vnext 产生式增 `NewOption` / `NewHeadRecovery`。`grammar-check` 补一条防线：产生式名与 `=` 须同行（实施中检出分块器静默合并 `ConstructableScalar` 的漏检）。
- **迁移工具**：代码段 AST 115 / 正则 8，行内代码 AST 42 / 正则 24，人工 8，残留 53 行；人工项与残留全部处置（§3 表），围栏外剩余旧写法均为史证 / 他语言 / 删除说明语境。
- **编译器**：AST 与解析器切换（`TypeName.segArgs`、`NewExpr`、`ConstructExpr`、`DropStmt`、`ForBinding`），新特性模块 `syntax/new_expr`，名字解析器 `src/resolve/resolver.ts`（E0111 / E0316 / E0317 / E0318），desugar 消费解析侧表，`drop x` 按 `own` 消费（σ → Moved）。
- **差分**：结构差分 39 条全部登记（`tests/surface/accepted_diffs.json`），旧 `::` 路径无一落为字段链；`.` 链改判为路径 20 条（`Type.new()` 等）、首段不可解析 4 条（片段未声明名字）单列；ABI 串 25 条（`tests/surface/abi_strings.json`）；naming 第 5 项交接为冻结断言。
- **验收**：c1_gate 6（往返 34/34）、grammar 12、lexer 28、naming 6、parser 24、sema 50、diagnostics 13、surface 21 全过；`grammar-check`、`diag-check` 退出 0；seed_10 20/20；审计 D2 = 0、D3 35 → 34。
