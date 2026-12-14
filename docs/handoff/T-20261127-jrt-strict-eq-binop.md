# T-20261127-jrt-strict-eq-binop：`jrt` 比较 / 算术跨族哨兵收紧 + E28 控制流壳矩阵 + 严格 `jrt` 全仓扫雷（B2a）

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261127-jrt-strict`，一单。
- **所属计划：** [Wave 1 尾部复盘与系统性加固方案](../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §2 切片 B 的 **B2a**（用户 2026-11-27 拍板 `B-3step`）。
- **开跑前置（两条都要满足）：**
  1. A-gate [`T-20261127-orch-fuzz-baseline-replay`](./T-20261127-orch-fuzz-baseline-replay.md) 已合入 `develop`，且编排器后台进程已重启加载新代码。本单收紧后，基线里潜伏的跨族错位会在主控 fuzz 里以“类型缺陷”出现，需要基线自动重放拦住，避免假返工；
  2. B1 [`T-20261127-wave1-tail-mines`](./T-20261127-wave1-tail-mines.md) 已合入 `develop`。E28 `SH/` 段的两列丢弃位格以 `D306` 修好为前提。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261127-jrt-strict-eq-binop`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §2。
- **规范变更级别：** 不改规范。依据 core/01 §1.1（字面量定型，G-41 后）、core/01 §1.3 / §1.4 与“整型与浮点不隐式转换”的现行条款（第 0 步逐字列出）。
- **结构设计卡：** 必需（第 0 步核查结论决定 `gen.ts` 是否同批修正）。
- **落地的提案：** 无。
- **范围边界：** 只收紧 `eq()` / `binop()` 这类“同一操作内两个值族不一致”的检测。槽位写入与函数返回边界的动态族标签是 **B2b**，不在本单；B2b 交接单待本单合入后，按本单日志的“B2b 输入”一节起草。

## 1. 为什么做

G-41 返工里，S2（已定型 `i64` 静默宽化 `f64`）、S3（`i64` 装 `2.5`、`u8` 装 `300`）都是检查器放过的类型错误。参考执行没报，41 项回归与 E23 / E24 差分全绿，只能靠验收线人工多轮盲测剥出来（计划 §1.2 第 2 条）。直接原因在 [`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)：

- `eq()`：`if (isInt(a) || isInt(b)) return Number(...) === Number(...)`，把 `Int` 与 `boolean`、`string`、JS `number`（浮点）用 `Number()` 强转后比较，`Number(1n) === Number(true)` 为真；
- `binop()`：`(typeof a === "number" || isInt(a)) && (typeof b === "number" || isInt(b))` 时把 `Int` 转成浮点混算。

## 2. 第 0 步（`STEP0_IMPL`）要交的东西

1. **跨族强转点清单：** 全文件检索 `jrt.ts`（及 `arena_rt.ts` 等运行时模块）里所有把 `Int` 与 JS `number` / `boolean` / `string` / `char` 跨族比较或混算的位置，逐处列出函数名与用途。区分两类：
   - 合法的内部换算：下标、长度、容量取 `Number(i.v)` 作 JS 数组索引；`as f64` 等显式转换；
   - 语言层面的跨族运算：只有后者在本单收紧。
2. **原型实测（导出副本上）：** 在副本里按 §3 收紧，跑：
   - `cd compiler && node tools/regress.ts` 全部项（重点 E18、E20～E24、E41）；
   - `spec_corpus` 全量；
   - `benchmarks/seed_10` 及 `library/` 中能经 `jenny run` / 蓝图测试执行的部分（列出实际执行入口与覆盖数）；
   - 本批次号段 3 个种子 × `fuzz --n 3000`。
   
   列出每一次新出现的 `TypeConfusion` / `illtyped`，逐条归类：
   - (a) `backend/js/gen.ts` 发射缺陷（漏包 `rt.int()`、漏转浮点、字面量按错族发射）；
   - (b) 检查器健全性缺陷（本应拒绝的程序被接受，如 S2 / S3 同类）；
   - (c) 运行时内部（内建方法返回 JS `number` 而非 `Int` 等）；
   - (d) 测试 / 工具自身的假设。
3. **结构设计卡：**
   - 收紧后的判定表：值族 × 值族 → 放行 / 抛 `TypeConfusion`；
   - (a)(c) 类的修法与落点；
   - 按实施 SOP §4.3 四项门槛判断哪些同批修、哪些登记台账；
   - E28 `SH/` 段格子清单；
   - 必做防线（FC）清单。
4. **影响面预测**（`impact-predict` 代码块）。本单不改检查器，静态诊断预期零变化；有变化逐条说明。
5. **“## 待裁定项”：** 规范对某类跨族运算是否合法有疑义的（例如 `char` 与整数比较），列出并给推荐；没有写“无”。

## 3. 要做什么

1. **`eq()` 收紧：** 删除 `Number(...) === Number(...)` 跨族强转。两侧都是 `Int` 按值比较；一侧 `Int`、另一侧是 `boolean` / JS `number` / 文本 / `char` / 记录 / 枚举时，抛 `TypeConfusion`（文案写清两侧值族与 `site`）。`null`、句柄、Arena 胖指针、`Result` 等前置分支保持不变。
2. **`binop()` 收紧：** 浮点分支改为两侧都是 `typeof === "number"`；`Int` 与 `number` 混算抛 `TypeConfusion`。比较算符（`< <= > >=`）同样适用。
3. **第 0 步清单中其他语言层面的跨族点**按同一口径收紧，不留第二套判定。
4. **(a)(c) 类修正：** 满足 §4.3 门槛的同批修（`gen.ts` 发射、内建返回值族）；超出门槛的登记台账，停下问是否扩单。
5. **E28 新增 `SH/` 段**（[`compiler/tools/soundness_matrix.ts`](../../compiler/tools/soundness_matrix.ts)，新增格子生成函数并入 `--matrix=type`）：
   - 维度：`{if, match, catch, ??}` × `{有期望, 无期望值位, 顶层语句丢弃位, 嵌套丢弃位}` × `{字面量, 已定型, 混合容器, 异族}`；
   - 接受格全部用 `jrt` 断言精确返回值（`expectRet`）；拒绝格锁定 `E0313` / `E0345`；规范上不可表达的格显式跳过并写明原因；
   - 不得把新发现的漏报写进 `soundness_matrix.known.json` 了事。漏报格要么本单修，要么登记台账并停下问。
6. **扫雷准出：** 严格 `jrt` 下 §2 第 2 项的全部入口复跑。新暴露的基线缺陷**收口前全部登记台账**，按严重度当单修或建卡；(b) 类检查器缺陷原则上只登记，不在本单改检查器。
7. **“B2b 输入”：** 日志单列一节，记录扫描中看到的“槽位写入 / 函数返回边界”层面的越族情形（如 `i64` 槽装浮点）及 `gen.ts` 相关发射点，供起草 B2b。

## 必读

- 计划 §1.2 第 2 条、§2 B2a / B2b；附录 A.2.4；
- G-41 返工报告中 S1 / S2 / S3 的复现（[`docs/tests/`](../tests/) `2026-11-27_g41_literal_natural_type_acceptance_rework*.md`）与探针 `H06`、`H10`～`H13`；
- core/01 §1.1、§1.3、§1.4；`TypeConfusion` 在 `compiler/src/backend/js/corpus.ts` `unitOutcome` 中按 `illtyped` 计为类型健全性缺陷；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5；A-fast 写入的控制流壳正交核查清单。

## 不做什么

- 不做槽位写入 / 函数返回边界的类型标签（B2b）。
- 不改规范、诊断码与文法；原则上不改检查器（(b) 类只登记）。
- 不为让门禁变绿而放宽收紧口径（例如把某类跨族比较重新放行），确需放行的写进待裁定项。

## 需要停下来问（`NEED_HUMAN`）

- 第 0 步发现 (a)(c) 类修正面超出 §4.3 门槛（如 `gen.ts` 大面积改发射），需要拆单；
- (b) 类检查器缺陷数量多，或其中有 🔴 Major，需要决定是否当单修；
- 规范对某类跨族运算是否合法有疑义；
- `impact_scan` 出现预测之外的差异。

## 完成标准

1. 第 0 步清单、原型实测与归类表写进日志；E28 `SH/` 段格子完整，接受格精确值断言全部通过。
2. 撤回变异：
   - 撤回 `eq()` 收紧，`SH/` 段或新增 `jrt` 断言中至少一格（如 `Int` 与 `bool` 比较）转红；
   - 撤回 `binop()` 收紧，`Int` 与浮点混算格转红；
   - 结果写进日志。
3. 门禁：
   - 四个 `*-check` 通过；
   - `cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（E23 / E24 健全性缺陷 0）；
   - `npm run typecheck` 0 错误；
   - `node tools/preflight.ts --task T-20261127-jrt-strict-eq-binop --base origin/develop` 退出码 `0`；
   - `docs_audit` 失效链接 0；
   - 从本批次 `docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json` 号段 `[114320000, 114321000)` 取**至少 3 个**未用种子各跑 `fuzz --n 3000`，健全性缺陷均 0 / 0，并逐个追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。表不存在时按 `tools/orchestrator/store.ts` 的登记表格式新建，并与全局 `docs/tests/fuzz_seeds.json` 去重；不改全局表。
4. 修法性质逐项标注；`patch_census` 增减逐项说明；`impact_scan` 符合预测。
5. 台账：扫雷新发现全部经 `node tools/ledger_seq.ts alloc` 领号登记，日志列出编号清单。
6. 文档闭环：任务日志 `docs/log/tasks/T-20261127-jrt-strict-eq-binop.md` 含“## B2b 输入”“## 需留意事项（告知）”“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261127-jrt-strict-eq-binop`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261127-jrt-strict-eq-binop` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：The B2a design card is sound for expression-level eq/binop, ）

- **选择：** A（(Recommended) Fix it in this task: the checker checks literal-pattern type and range against the matched value (wrong family → E0345, float literal in an integer position / out of range → E0313) and records the pattern literal's type; gen.ts pat() only reads that recorded type to emit floats; the implementer adds FC-11, an impact-predict with new rejections, and corpus cases）；动作：resume（→ STEP0_IMPL）
- **拍板人与时间：** human，2026-11-28 01:22:19 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261127-jrt-strict/decisions/T-20261127-jrt-strict-eq-binop_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-11-27）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- Replace the citation in design card §0.1 item 5: next/00 §5.1 has no text like 'literal patterns are checked against the matched position by type compatibility and literal typing rules …' (§5.1 only lists 'literal patterns' in the syntax inventory), so this item must not be labelled a verbatim quote. Cite the existing clauses instead: core/01 §1.1 constraint source ⑦ ('a match pattern takes the type of the value being matched') and rule 4 (float literal in an integer context / not exactly representable → E0313), core/01 §1.4 rule 3 (bool literals are only compatible with bool; integer literals only with integer and float types; string literals only with literal/str/String; literals do not go into reference-type positions; type-set T is judged per candidate), next/01 §2.3 downcast rules ②③ (dyn patterns accept only the Concrete(v) form), and user decision Q1=A (decision record T-20261127-jrt-strict-eq-binop_Q1.md). Mark the 'T ! E has no bare literal pattern' and 'dyn / []u8 reject literal patterns' rows in table 3 as derived from these clauses, not as spec text.
- Add a nested position to FC-11: for a dyn downcast, the inner pattern `Concrete(p)` currently gets OPAQUE in checkPatternShape (patterns.ts, line 179). Change it to pass in the dcast.concrete type, so that `if d is f64(1)` (d: dyn Shape, f64 implements Shape) writes p.ty = f64 and is emitted as a float, and `d is f64(true)` is rejected with E0345. Add a positive cell with an exact return value and a negative corpus case, and include it in reverse mutation 4.
- Add alias cells to FC-11: `type Meters = f64; match m: Meters { 1 -> }` and `if m is 1` must pass with exact return values, and `match k: Small { 300 -> }` with `type Small = u8` must give E0313. This confirms that both p.ty write-back and gen.ts scalarOf expand aliases.
- In the FC-11 log, list each remaining place where checkPatternShape still passes OPAQUE down (error-union / err payload fallbacks at lines 310/323/326, and missing variant / struct field types at lines 430/441) and say how each is handled: either a concrete type is now passed, or why no literal pattern of a float family can reach that position. Do not leave an unexamined path where a legal program gets a false TypeConfusion.

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方与分支：** `agy-code`，分支 `orch/T-20261127-jrt-strict-eq-binop`
- **任务日志：** [`docs/log/tasks/T-20261127-jrt-strict-eq-binop.md`](../log/tasks/T-20261127-jrt-strict-eq-binop.md)
- **核心改动（全部“根本”修法，零 `TEMP`）：**
  1. `compiler/runtime/jrt.ts`：收紧 `eq()` / `binop()` / `valCmp()` / `HandleV` / `ArenaPtrV`（含 `builtin("eq")`）/ 浮点与整数内建 / `from_bits` / `cast(-> f32/f64)` 跨族与跨类型哨兵；新增 `coerceFloatLitForType` / `litForType`（仅无位宽 `w === null` 字面量定型为浮点，已定宽 `IntV` 仍抛 `TypeConfusion`）；修正 `defaultOfType("tup")` 为 `this.arr(items)`；补齐 `matchAt` `dyn` 标量向下转型与内层模式递归匹配（支撑 `if d is f64(1)`）。
  2. `compiler/src/core/ast.ts`、`compiler/src/verify/decl_check/patterns.ts`、`compiler/src/backend/js/gen.ts`（Q1 选 A / 台账 `D309` + 核对补充 #2/#3/#4）：`PatternLiteral` 新增 `ty?: TypeExpr`；`checkPatternShape` 校验非空字面量模式族（`E0345`）与范围/精度（`E0313`）、`dynDowncast` 下传 `dcast.concrete`、`ErrorUnion` 补字面量检查、经 `effect()` 回写 `p.ty`；`gen.ts` `LiteralExpr` 与 `pat()` `PatternLiteral` 均仅读取前端 `ty` 发射浮点及类型集字面量。
  3. 测试与门禁：`compiler/tools/soundness_matrix.ts` E28 `--matrix=type` 新增 80 格 `SH/` 控制流壳矩阵（`if` 20 + `match` 19 + `catch` 19 + `??` 22，全部接受格带 `expectRet`）；新增 `D309` 规范语料 18 份（`E0345-N397`～`N406`、`E0345-P103`～`P104`、`E0313-N26`～`N30`、`E0313-P6`）；`jrt_tests.ts`（99 passed）与 `exec_tests.ts`（105 passed）补齐跨族哨兵、`valCmp`、`FC-11` 7 格、`Ev.V(1)` 构造、`edge_probes`、`Tuple.default()` 与 `--unchecked` S1/S3 `illtyped` 断言。
- **台账与批次 fuzz 登记：** 新登记范围外既有 Minor [`D307`](../ledger/compiler.md#d307)、[`D308`](../ledger/compiler.md#d308)（已归入 B2b / 清债输入）；登记并本单修复 🔴 Major [`D309`](../ledger/compiler.md#d309)（更新为“待验收”）；新建批次登记表 [`docs/orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json`](../orchestrator/batches/B-20261127-jrt-strict/fuzz_seeds.json) 记录 `114320000`、`114320001`、`114320002`（均 0/0）。
- **验证摘要：** `regress.ts` 41/41 通过、`--catalog` 一致、`npm run typecheck` 0 错误、E23/E24 健全性缺陷 0/0、E28 `3420` 组合 0 异常、E36 `7148` 单元 0 写入冲突、3 批次 fuzz 种子 × `n=3000` 均 0/0、4 项撤回变异全部击杀、`docs_audit` 失效链接 0、`preflight.ts` 退出码 0。

---

## 验收结论

- **结论：** 已验收
- **验收线 / 时间：** `claude-acceptance`，2026-11-28；验收对象 `8b62f624`（已与 `origin/develop` 对齐）
- **报告：** [`2026-11-27_jrt_strict_eq_binop_acceptance.md`](../tests/2026-11-27_jrt_strict_eq_binop_acceptance.md)；留出探针 [`2026-11-27_jrt_strict_eq_binop_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-27_jrt_strict_eq_binop_acceptance_probes/)
- **门禁（主控实测）：** `regress --full --with-cli` 41/41，`--catalog` 一致，`impact_scan` 预测外 0 处，fuzz 种子 `114320003` 健全性缺陷 0/0
- **撤回变异：** 11 刀（M1、M2、M2b、M2c、M3～M9）。M1、M2c、M3～M9 均被现有门禁抓红；M2 和 M2b 是双层防线互为兜底的等价变异，不算漏测
- **留出探针：** 五维 62 格，候选 0 不符，基线 34 不符（都是本单修复点）
- **修法性质：** 全部为根本修法，零 `TEMP`；台账 `D309` 已追加“已验收（根本）”
- **告知：** E28 `SH/` 段的接受格没有浮点族，`gen.ts` 字面量按类型发射目前只靠 E23 的 `E0345-P103` 一处锁住，建议 B2b 补格；`D307`、`D308` 仍开放
