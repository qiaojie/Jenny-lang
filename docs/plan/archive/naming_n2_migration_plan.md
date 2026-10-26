# 命名统一 N2：类型文法重写与一次性迁移

> **状态**：**主切片完成**（2026-10-24）；N2.5 良构检查与 lint 已完成（[`./naming_n25_wellformed_plan.md`](./naming_n25_wellformed_plan.md)）。日志 [`../log/2026-10-24_naming_n2.md`](../../log/2026-10-24_naming_n2.md)。
> **上游**：[`./naming_unification_proposal.md`](../backlog/naming_unification_proposal.md) §8.1 N2；N1 基线 tag `pre-naming-unification`（[`./naming_n1_type_term_baseline.md`](./naming_n1_type_term_baseline.md)）。
> **下游**：N3 差分验收（`tests/naming/run_tests.ts` 第 5 项 + §8.2 用例 + §8.3 指标）。

---

## 1. 本次新增裁定（2026-10-24 用户拍板）

1. **`c` 降为上下文关键字**：只有 `import c "..." as X` 中的 `c` 是关键字，其余位置是普通标识符。
2. **`weak` 降为上下文关键字**：只在构造器参数表 `gc(weak)` / `shared(..., weak)` 中是关键字，其余位置（含 `obj.weak()` / `s.weak()` 方法名）是普通标识符。动因：`weak` 全局保留导致已拍板的 `.weak()` 无法解析。
3. §1.2 保留字由 54 个减为 **52 个**。七个域词 `heap` / `gc` / `raw` / `arena` / `handle` / `borrow` / `shared` 与 Shared Mode 词 `readonly` / `mutex` / `rwlock` / `atomic` 一并登记为类型上下文关键字（提案 P1）；`local` 移出上下文关键字。

## 2. 文法设计（next/00 附录 A）

```ebnf
TypeExpr   = BaseType , [ "?" ] ;
BaseType   = ScalarType
           | RefCtor , [ "?" ] , TypeExpr          (* 内层 TypeExpr 贪婪吸收 ?：heap T? = heap (T?)；heap? T = (heap T)? *)
           | "[" , IntLit , "]" , TypeExpr
           | "[" , "]" , TypeExpr
           | [ "mut" ] , "dyn" , TypePath
           | "(" , [ TypeExpr , { "," , TypeExpr } ] , ")"
           | "fn" , "(" , [ TypeList ] , ")" , "->" , ReturnSpec
           | TypePath , [ "." , Ident ] ;
RefCtor    = "heap" | "gc" , [ "(" , "weak" , ")" ] | "raw"
           | "arena" , [ "(" , Brand , ")" ] | "handle"
           | "borrow" , [ "(" , "mut" , ")" ]
           | "shared" , [ "(" , SharedArgs , ")" ] ;
SharedArgs = SharedMode , [ "," , "weak" ] | "weak" ;
SharedMode = "readonly" | "mutex" | "rwlock" | "atomic" ;
TypeList   = TypeArg , { "," , TypeArg } ;
TypeArg    = TypeExpr | Brand ;                      (* Brand 仅 BumpArena<'a> 品牌染色位合法，语义层判定 *)
AllocLiteral = ( "heap" | "gc" ) , TypePath , "{" , FieldInitList , "}" ;
ClosureExpr  = [ "heap" | "gc" ] , "fn" , ... ;
Brand      = "'" , Ident ;                           (* A.8 词法元素 *)
```

- 删除 `*` / `^` / `weak ^` / `*in(...)` 全部类型与表达式分支；`*dyn` / `^dyn` / `*fn` / `^fn` 由 `heap` / `gc` + 内层 `dyn` / `fn` 组合表达；
- 门禁：`heap T` 与 `heap T{...}` 为 MVP；`heap dyn` / `heap fn` 及 `gc` / `raw` / `arena` / `handle` / `borrow` / `shared` 全部 deferred（与现行门禁一一对应）；
- 修复 N1 登记的 `>>` 闭合嵌套泛型缺口（类型上下文拆分 `>>`）。

## 3. 编译器改动

| 模块 | 改动 |
| :--- | :--- |
| lexer | `c` / `weak` 出关键字表（随生成物）；新增 Brand token（`'` + 标识符且其后不是 `'`，与字符字面量区分） |
| AST | `TypeStar` / `TypeCaret` 合并为 `TypeRef { ctor, params, brand, inner }`；`TypeDyn.mode` 收窄为 `"mut" \| null`；`TypeFn.track` 删除；新增 `TypeBrand`；`AllocLiteralExpr.track` / `ClosureExpr.track` 改为 `"heap" \| "gc"`，删 `arena` |
| parser | 类型位置域词一律按构造器解析；表达式起始 `heap` / `gc` 后随 `fn` 或类型起始标识符（大写首字母或 `::` 路径）时按构造解析，否则为普通标识符；`import c` 按标识符值匹配；构造器参数表顺序/取值错误给出针对性诊断；类型声明名与泛型形参名不得用域词 |
| printer / desugar / gate / ebnf_sync / coverage_table | 随 AST 与 EBNF 同步；`ebnf_sync` 上下文关键字白名单增删并附出处 |
| type_terms | 识别新拼写，投影与旧拼写同一语义项 |

## 4. 语料与文档迁移

迁移脚本 `compiler/tools/naming_migrate.ts`，**在切换解析器之前**用旧解析器定位，运行一次后冻结（之后无法重跑，脚本留档）：

1. **代码段**（`.jn`、`.jni` 围栏、规范 ```` ```jenny ```` 围栏）：旧解析器的 AST span 定位类型/分配/闭包/工厂位点，按新拼写打印器替换原文子串；
2. **行内代码**（规范散文中的 `` `...` ``）：逐段尝试按类型、再按表达式解析，完整解析的才替换；
3. **残留扫描**：替换后扫描旧标记（`*` / `^` 前缀类型、`weak ^`、`Handle<`、`Shared<`、`WeakShared<`、`BorrowGuard<`、`Shared.new_rw`），清单交人工处置；LaTeX 公式、表格、EBNF 手工改写。

范围：MVP core/surface、next/00–07 与 next README、`docs/design/命名.md`（品牌叙事，§9 第 9 条）、seed_10、`compiler/tests/**/corpus`、`compiler/tests/naming/corpus_old.jn`（路径不变，基线按路径对位）、编译器诊断文案与测试片段。

**范围外**（2026-10-24 用户裁定：`library/std/`、`README.md`、`ROADMAP.md` 暂不动，**待语言规范大致稳定、纸面推演通过后再开始构建与同步**；其余记入日志）：`README.md`、`ROADMAP.md`、`library/std/`（v0.2 旧原型语料）、`docs/design/next/tests/` dry-run 报告与全部历史日志/计划/archive。

## 5. 切片与提交

1. `docs(plan)`：本计划 + 提案登记 `c` / `weak` 裁定；
2. **`feat(spec+compiler)` N2 主切片**：迁移脚本 + 规范与语料迁移 + EBNF/生成物 + 编译器切换（旧记号入口删除）+ 测试同步。naming 基线测试要求编译器与语料同一提交切换，不可拆开；
3. `docs`：落地日志 + MEMORY；
4. 随后 **N2.5** 独立切片：类型良构检查与误用 lint（`handle? T` 拒绝、`heap dyn Trait?` 拒绝、`heap T?` / `handle T?` / `gc T?` 警告、品牌位置限制），码号届时登记。

## 6. 准出

- `grammar-check` 退出 0；八套件全绿；seed_10 20/20；
- naming 第 5 项：迁移后全量导出与 `pre-naming-unification` 基线结构等价，差异逐条有据并入日志；
- 残留扫描清单清零或逐条登记理由。
