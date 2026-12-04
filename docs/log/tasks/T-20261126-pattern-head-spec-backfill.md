# T-20261126-pattern-head-spec-backfill：模式类型头与静态只读绑定的规范回填

- **Agent：** `agy-design`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261126-pattern-head-spec-backfill.md`](../../handoff/T-20261126-pattern-head-spec-backfill.md)（缘起：用户 2026-11-26 拍板 [`T-20261125-d242-d245-decl-rules`](./T-20261125-d242-d245-decl-rules.md) 决策 Q1；验收报告 [`2026-11-26_d242_d245_decl_rules_acceptance_rework2.md`](../../tests/2026-11-26_d242_d245_decl_rules_acceptance_rework2.md) 附录 A）
- **分支和起点：** `T-20261126-pattern-head-spec-backfill`，基线 `origin/develop` @ `ad81ed1e`（独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261126-pattern-head-spec-backfill`，主工作区零改动）
- **性质：** 根本解决（B 级规范缺陷回填；已拍板规则与现行编译器行为对齐，无临时补丁）

## 做了什么

按交接单全部 8 条已拍板口径与 `next/08` 诊断注册表要求，核对已合入 `develop`（`1d1026a0`）的编译器实现（`compiler/src/verify/decl_check/patterns.ts`、`compiler/src/verify/ownership_checker.ts`、`compiler/src/verify/decl_check/decl_rules.ts`）与对应新增语料，确认零矛盾后完成规范回填、生成物同步与台账状态轨迹追加：

### 口径 → 规范位置对照表

| 编号 | 已拍板口径 | 落点（文件与节号） | 引用语料 ID（`1d1026a0` 合入） |
| :-- | :-- | :-- | :-- |
| 通用 | 结构 / 变体模式的类型头按声明身份（展开别名后）与被测值静态类型比较，不相容报 `E0345`；模式头显式泛型实参与被测类型不同报 `E0345`；`AnyError` 只匹配具名 `error` 变体；`T ! (E1 \| E2)` 的 `err(...)` 只匹配联合成员变体 | [`core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.4 第 1 条（L74 补“模式类型头”检查位置）；[`next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §5.1（L368–373 新增“模式类型头相容”总条款）；[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0345` 行（L123） | `E0345-N323`～`N333`、`N342`～`N345`、`E0345-P95`～`P97` |
| Q1 | `handle` / `handle(own)`（含 vNext `gc` / `shared` / `raw` 壳）直接匹配结构 / 变体模式报 `E0345`；`heap` / `arena` 维持 `E0216`，`borrow` 维持 `E0345` | [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §2.3.1 第 5 条（L121–126）；[`next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §2.3（L262 “不自动脱壳”条）与 §4.1（L349 “整值位置写 `*g`”条）；[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0345` / `E0216` 行（L123、L66） | `E0345-N338`、`E0345-N339`、`E0345-N340`、`E0216-N45` |
| Q2 | `dyn Trait` 上写限定枚举 / 错误变体模式报 `E0345`；记录形态维持 `E0319`，`Concrete(v)` 向下转型不变 | [`next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.3（L384 `D92` 段扩为三项校验）；[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0319` / `E0345` 行（L97、L123） | `E0345-N336`、`E0345-N337` |
| Q3 | 裸类型形参与类型集形参作被测值直接匹配结构 / 变体模式报 `E0345` | [`core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.4 第 4 条（L85）；[`next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §5.1（L372，紧邻 `R5d`）；[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0345` 行（L123） | `E0345-N334`、`E0345-N335` |
| Q4a | `heap` / `borrow` 嵌在 `some(...)` 或变体载荷内同样适用 P-28 R2（不再限定仅顶层） | [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §2.3.1 第 5 条（L121–126）；[`next/05_handle_and_runtime_borrow.md`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §4.1（L349）；[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0216` / `E0345` 行（L66、L123） | `E0216-N45`、`E0345-N340` |
| Q4b | 异型 `heap Other` 配 `Node { .. }` 报 `E0345`；同型 `heap Node` 不写 `*` 仍报 `E0216` | [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §2.3.1 第 5 条（L122）；[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0216` / `E0345` 行（L66、L123） | `E0345-N341`、`E0216-N45` |
| Q5 | `static` / `@tls static` 按只读非拥有绑定处理：整体 / 字段赋值、`mut self`、`mut` 实参、`mut` 捕获报 `E0106`；`own`、`drop`、`own self`、按值移出、整体返回、`own` 捕获报 `E0211`；`copy` 捕获 `UniqueMove` 静态报 `E0225`；本地、成员导入、模块限定三种写法均适用 | [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §3.1 第 4 条（L192）、§3.1 第 9 条（L211–215）、§3.4 第 3 条（L261）、§4.6（L392–394）；[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0106` / `E0211` / `E0225` 行（L44、L61、L75） | `E0106-N51`～`N59`、`P14`～`P16`；`E0211-N64`～`N76`；`E0225-N3`～`N5`、`P2` |
| `D277` 关联 | `fn[own x = 位置]` 的初值按 `own` 移交处理（局部拥有值移交、非拥有源报 `E0211`、临时值按值初始化） | [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §4.6（L393）；[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0211` 行（L61） | `E0211-N76`（静态初值；非静态语料留待 `D277` 自身排期） |

### 配套同步与台账更新

- **生成物同步**：
  - `node src/jenny.ts diag-sync`：运行通过，`compiler/src/diagnostics/registry.gen.ts` 无内容变更（注册表仅改触发描述文本，码号/全名/级别/状态不变）。
  - `node src/jenny.ts grammar-sync`：因 `next/00_syntax_and_control_flow.md` 新增总条款导致真值源 sha256 变更（`8f412bb64568` → `3822830cacf0`），同步更新 `compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/src/syntax/index.gen.ts`、`compiler/GRAMMAR_CHECKLIST.md` 头部 sha256（仅此 3 处头部注释变更，产生式 / 关键字 / 优先级零变化）。
- **台账 [`docs/ledger/compiler.md`](../../ledger/compiler.md)**（只往状态轨迹末尾追加，不改写前文与状态列）：
  - `D242`：追加“规范已回填（本单，core/01 §1.4、next/00 §5.1、core/02 §2.3.1、next/01 §2.3、next/05 §2.3/§4.1、next/08）”。
  - `D245`：追加“规范已回填（本单，core/02 §3.1/§3.4/§4.6、next/08）”。
  - `D277`：追加“规范部分已回填（core/02 §4.6、next/08 `E0211`），语料仍待补”，保持 `开放`。

## 影响预测

本单只修改规范文字、台账记录与 `grammar-sync` 的真值源 sha256 头部注释，不改动编译器语义逻辑与规范语料期望，预期语料结论变更数为 0：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

## 提交

- `7f06c60a` `[agy-design] docs(spec): 回填模式类型头与静态只读绑定规则（D242/D245/D277）`（6 卷规范 + 3 份 `grammar-sync` 生成物 + `docs/ledger/compiler.md`）
- 后续紧邻提交：本任务日志与 [`docs/handoff/T-20261126-pattern-head-spec-backfill.md`](../../handoff/T-20261126-pattern-head-spec-backfill.md) 完成情况汇总

（查询：`git log --grep='^Task: T-20261126-pattern-head-spec-backfill'`）

## 验证

均在独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261126-pattern-head-spec-backfill` 提交态 `7f06c60a` 实测（并在补齐任务日志与交接汇总提交后再跑 `preflight.ts` 全项核对）：

1. **四大真值源同步与校验**：
   - `cd compiler && node src/jenny.ts grammar-check`：通过——`四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），注册表 covers 校验通过，零漂移`（产生式 141、关键字 49、运算符优先级 14）。
   - `cd compiler && node src/jenny.ts diag-check`：通过——`注册表 137 码 / 28 别名 / 24 panic 名，生成物、编译器与规范引用一致`。
   - `cd compiler && node src/jenny.ts attr-check`：通过——`登记表 11 个属性，生成物与规范引用一致`。
   - `cd compiler && node src/jenny.ts builtin-check`：通过——`真值蓝图 56 类 / 3 错误 / 50 常量 / 352 方法，builtins.gen.ts、builtins_ast.gen.ts 与 next/10 汇总表全部一致`。
2. **规范与文档审计**：
   - `cd compiler && node tools/spec_audit.ts`：220 条（`D1 22、D2 0、D3 20、D3f 35、D4 68、D5 75`），本单新增条文与引用 0 新增告警。
   - `cd compiler && node tools/docs_audit.ts`：`AGENTS.md 5.0 KB`、`MEMORY.md 36.7 KB`、`MEMORY.md §1 6.4 KB`，**失效链接 0 个（150 个文件）**。
3. **编译器类型检查与全量回归**（因 `grammar-sync` 更新了生成物头部 sha256，加跑全量回归确认零影响）：
   - `cd compiler && npm run typecheck`：`tsc -p .` 0 错误。
   - `cd compiler && node tools/regress.ts`：**41 / 41 项通过**（总耗时 117.9s；E15 规范审计 220 条、E16 规范语料 2195 条 run 2166/2166 通过、gap 25、known 4）。
   - `cd compiler && node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**。
4. **提交前全项门禁（最终 HEAD）**：见交接单完成情况汇总与 `preflight.ts` 实测。

## 没做 / 交接

- **未做（按交接单明确排除）**：
  - 未修改编译器逻辑与规范语料结论。
  - `D277` 的非静态正反例语料未补（留待 `D277` 自身排期）。
  - `D95`、`D275`、`D276` 不在本单范围。
- **下一步**：交给 `claude-acceptance` 做独立验收；本单合入 `develop` 后可解封 `P-26`（同改 `next/00` 与 `next/08`）。

## 需留意事项（告知）

- `next/08_diagnostics_registry.md` 的 Markdown 表格解析器（`diag-check` / `diag-sync`）按裸 `|` 分列且不识别转义 `\|`，因此在 `E0345` 触发描述里把错误联合写作“错误联合（如 `E1` 与 `E2` 组成的错误联合）”而非 `T ! (E1 \| E2)`，避免拆列报错。
- 改动 `next/00_syntax_and_control_flow.md` 的正文条文（未改 EBNF）也会触发 `grammar-check` 对文件整体 sha256 的校验，须同批运行 `grammar-sync` 更新 3 份生成物的头部 sha256。

## 流程摩擦

- `next/08` 表格解析不识别 Markdown 转义 `\|`，文档作者容易在触发描述里直接写错误联合 `T ! (E1 \| E2)` 导致 `diag-check` 拆列误报 `§2 行列数应为 6`。可在后续工具整理时顺手让 `diag-sync` / `diag-check` 表格分列支持转义 `\|`（非本单范围，仅记录）。
