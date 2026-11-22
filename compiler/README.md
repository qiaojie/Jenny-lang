# Jenny 编译器（`jennyc`）架构与扩展指南

> **地位**：编译器工程的唯一权威文档（贡献者与 AI Agent 必读）。
> **立项计划**：[`docs/plan/archive/compiler_rearchitecture_plan.md`](../docs/plan/archive/compiler_rearchitecture_plan.md)（评估结论、里程碑 C1–C5、准出红线）。
> **语言规范真值源**：语法 = [`docs/design/specs/next/00_syntax_and_control_flow.md`](../docs/design/specs/next/00_syntax_and_control_flow.md) 附录 A（ISO EBNF）；语义公理 = [`docs/design/specs/`](../docs/design/specs/)。
> **运行环境**：Node ≥ v24.15.0 原生 TypeScript，零外部依赖；入口 `node compiler/src/jenny.ts`。

---

## 1. 四大架构法则

1. **语法真值源驱动**：全部关键字、14 级算符优先级、产生式 tier 门禁的唯一真值源是**规范附录 A 的 EBNF 文本**。`ebnf_sync.ts` 机械解析规范并生成语法表——方向是 `规范 → 编译器`，绝不反向；
2. **Surface AST / Core AST 双层隔离**（C2 起）：表面语法演进只动 `frontend/` + `syntax/`，中后端对语法糖免疫；
3. **`.jni` / `.jn` 统一解析 + Printer 双向可逆**：同一解析器消费两种平面；`ast_printer.ts` 支撑往返恒等（`parse(print(ast)) ≡ ast`）与未来的 `migrate-syntax` 全仓语法迁移；
4. **判别联合 + `assertNever` 穷尽锁**：所有 AST/类型节点为 TypeScript 判别联合；新增节点 kind 时编译期自动标出所有待补分支。

## 2. 数据链与目录

```
规范附录 A (EBNF)
   │  ebnf_sync.ts 机械解析 + 四方校验
   ▼
grammar/jenny_grammar.spec.ts 【生成物】关键字表 / 算符表 / tier 表
   │  同一次 sync 生成
   ▼
syntax/index.gen.ts 【生成物】特性注册表（扫描 syntax/*/index.ts 聚合）
compiler/GRAMMAR_CHECKLIST.md 【生成物】附录 A 全部产生式（当前 130 条）× 8 列实现状态
```

```
compiler/src/
├── jenny.ts               # CLI：grammar-sync / grammar-check / diag-sync / diag-check / attr-sync / attr-check / parse [--ai-json] [--allow-vnext]
├── grammar/ebnf_sync.ts   # 文法真值源解析、一致性校验、三类生成物生成（手写）
├── resolve/resolver.ts    # 名字解析（作用域表、唯一性诊断 E0316–E0318、点分路径分类），在 desugar 之前运行
├── diagnostics/           # registry_sync.ts 解析诊断码注册表并校验引用（手写）；registry.gen.ts 【生成物】
├── frontend/              # 骨架：span / fence_extractor / lexer(ASI) / surface_ast / rd_parser(Pratt) / ast_printer / feature_gate
├── syntax/                # 可插拔特性目录：每特性一子目录，导出 SyntaxFeature（见 §3）
│   ├── feature.ts         # SyntaxFeature 接口定义（手写）
│   └── index.gen.ts       # 【生成物】注册表
├── tests/                 # tests/{grammar,lexer,parser,c1_gate,naming,sema,diagnostics,surface}/ 正反例语料驱动
└── hir/ sema/ verify/ mir/ backend/   # C2+ 逐层落地（见立项计划 §4）
```

**三条铁律**：
1. 生成物（`jenny_grammar.spec.ts` / `syntax/index.gen.ts` / `GRAMMAR_CHECKLIST.md`）**禁止手改**，只由 `node compiler/src/jenny.ts grammar-sync` 产生；
2. **骨架零特性硬编码**：`frontend/`（及未来 `sema/`、`backend/`）不允许出现特性名硬编码分发，一切经注册表查表；
3. **规范先行**：语法改动先落规范附录 A，否则 `grammar-check` 报漂移。数据链单向：`EBNF → 语法表 → 注册表 → 清单`。

## 3. 语法演进工作流（改语法只动哪里）

| 场景 | 改动位置 | 骨架改动 |
| :--- | :--- | :---: |
| **A. 关键字/算符/优先级调整** | 规范 §1.2/§1.5/附录 A → `grammar-sync` | 0 行 |
| **B. 修改已有特性的表面语法** | 规范附录 A → `grammar-sync` → 对应 `syntax/<feature>/index.ts` 的钩子 + 语料 | 0 行 |
| **C. 新增语法特性** | 规范附录 A 加产生式 → 新建 `syntax/<new>/index.ts` + 语料 → `grammar-sync` 聚合 | 0 行 |
| **D. deferred 特性毕业** | 规范附录 A 摘 deferred 标注 → `grammar-sync` → 特性模块补 desugar/typecheck/codegen 钩子 | 0 行（门禁自动放行） |

**特性模块契约**（`syntax/<feature>/index.ts` 导出 `SyntaxFeature`，字段定义见 `syntax/feature.ts`）：`name` / `tier` / `tokens` / `prattHooks`(nud·led) / `declParser` / `stmtParser` / `desugar` / `typecheck` / `ownership` / `codegen` / `gate`（deferred 门禁规则，命中报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`）/ `corpusDir`。接口自身数据驱动演进：C1 只启用到 stmtParser，后续钩子随 C2/C3 按需加入。

**约束**：特性模块间禁止互相 import（依赖只能经 AST 节点类型传递）；不做运行时热插拔（注册表为生成式静态聚合，保住法则四的穷尽检查）。

## 4. 常用命令

```bash
cd compiler
node src/jenny.ts grammar-sync     # 规范 → 生成物（幂等）
node src/jenny.ts grammar-check    # 只校验：EBNF↔关键字表↔算符表↔生成物↔注册表五方一致，漂移非零退出
node src/jenny.ts diag-sync        # 诊断码注册表 next/08 → diagnostics/registry.gen.ts（幂等）
node src/jenny.ts diag-check       # 只校验：注册表自洽 + 生成物 + 编译器全名 + 规范码与全名一致，问题非零退出
node src/jenny.ts attr-sync        # 属性登记表 next/09 → attributes/registry.gen.ts（幂等）
node src/jenny.ts attr-check       # 只校验：登记表自洽 + 生成物 + 规范代码块中的 @名字 均已登记
node src/jenny.ts parse <file.jn|.jni> [--ai-json] [--allow-vnext]
node tests/grammar/run_tests.ts    # 另有 lexer / parser / c1_gate / naming / sema / diagnostics / surface 同构入口
```

## 5. 演进记录

- **C1（2026-10-21 验收通过）**：前端全量——完整 EBNF 106 产生式可解析（含 deferred 构造）、E0109 门禁、seed_10 20/20 零诊断、往返恒等 24/24 段。验收数据见 [`docs/log/2026-10-21_m0_spec_freeze_execution_log.md`](../docs/log/2026-10-21_m0_spec_freeze_execution_log.md) §14–§17；
- **表面统一 S4（2026-10-25）**：路径统一为 `.`、`new` 表达式（`syntax/new_expr`）、`drop x` 语句、合并构造文法 `ConstructExpr`、名字解析器；附录 A 124 产生式。见 [`docs/log/2026-10-25_surface_unification_s4.md`](../docs/log/2026-10-25_surface_unification_s4.md)；
- **vNext 成熟化 1C 文法缺口（2026-10-25）**：`async fn`、函数接口类型参数模式、`static` 声明、属性 `AttributeList`（名单由 next/09 登记，`attributes/registry_sync.ts` + `attr-sync` / `attr-check`，未登记报 `E0112`）、类型实参错误联合 `TypeResult`、闭包参数可省略类型、成员逗号 / 尾逗号；删 `CallExpr`；`ebnf_sync` 增规则⑤引用闭合；`fence_extractor` 识别 `jenny fragment`；附录 A 130 产生式。
- **C2–C5**：语义底座 / 视图与后端 / 错误与副作用 / 门禁基准，见立项计划 §4。
