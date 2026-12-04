# T-20261111-s2-2-0-p20-spec-landing：`S2.2-0` 把 P-20（正文 + 附录 F）合入规范

- **来自 / 交给：** claude-acceptance → claude-code
- **分支和起点：** `S2.2`，从合入 `S2.1c` 之后的 `develop` 重新拉出（旧 `S2.2` 分支只有计划 v1 一个提交，已被取代，不要在它上面做）。`S2.1c` 还没合回 `develop` 时先问用户用哪个起点
- **必读：** [S2.2 计划 v2](../plan/archive/s2_2_handle_runtime_borrow_plan.md) §3 的 `S2.2-0`；[P-20 v3.1](../design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) 全文与**附录 F**；[拍板前终检报告](../tests/2026-11-11_p20_precheck_report.md) §3、§5、§7；[`spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 3、4 步；[实施 SOP](../rules/implementation_sop.md)
- **结构设计卡：** 不适用（规范落卷，不改既有身份表示，也不合并平行实现）

## 要做什么
把 P-20 落进规范卷、文法与诊断真值源、生成物和语料，**不放开门禁**（`handle` / `borrow` 仍报 `E0109`）。

1. **以“正文 + 附录 F”为准，不一致处以附录 F 为准。** P-20 正文不回改。终检报告 §7 是附录 F 的完整条文。
2. **触点按 S2.2 计划 v2 的 `S2.2-0` 表逐行做。** 特别注意终检查出的三处：
   - P-20 §5.2 第 4 条引用的 `W0301` 已退役，按 `P20-R1` 改用 `E0304` / `E0305` / `E0301`；
   - 谓词与域绑定的落点是 core/00 §3.2、next/01 §4.1、next/02 §5.1（含 `ThreadLocal` 行）、next/04 §6.2、next/05 §5.3，**不是** next/01 §4.3（`P20-R7`）；
   - `h.invalidate()` 随 P-20 删除，规范示例和语料里的用法同批改。
3. **顺序：** 先改真值源（next/00 文法、next/08 诊断、next/10 内建），跑 `grammar-sync`、`diag-sync`、`builtin-sync`、`attr-sync`，再改其余规范卷，再改编译器里随真值源走的部分（计划表里点名的 `verify/predicates.ts`、`verify/effect_inferencer.ts`），最后迁语料。
4. **回测反查：** 按 `spec_change_sop.md` 第 4 步，用 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) §2 反查每个被改规范卷对应的公理与套件。
5. **任务日志里两张表：** ① 附录 F 第 1～9 条 → 落在哪卷哪节；② S2.2 计划 `S2.2-0` 表每一行 → 改了哪些文件。验收线按这两张表核。

## 不做什么
- 不放开 `E0109` 门禁，不实现句柄的定型、检查规则和 `jrt`（那是 `S2.2-1`～`S2.2-3`）。
- 不改附录 F 的裁定。落卷时发现条文之间还有矛盾或新的空白，登记后问用户，不自己补规则。
- 不处理 `P20-R12`（随 P-26）、`P20-R14`（随 `S2.2-1`）。`P20-R13` 只在 next/05 §2.1.1 写一句“同一实例 = 含 `pkg_id` 的声明键与类型实参相同”。
- 不把 next/05 升为现行（阶段 2 末的事）。

## 停止条件
- 落卷让现有语料或 35 号出现成片的新拒绝或新接受：先报影响面。
- 与 S2.1c 的 T3b、T6 改到同一卷（`next/08`、`next/00`、`next/01`、core/04）并发生冲突：生成物一律重跑 `*-sync`，不手工合并；规范正文冲突解决不了就停下问用户。

## 完成标准
- `grammar-check`、`diag-check`、`attr-check`、`builtin-check` 通过。
- G4：导出副本上 `regress --full`、`--catalog` 全过；`zero_diff` 对起点只有逐条登记的语料差异。
- 改了 `predicates.ts` / `effect_inferencer.ts` 的话：新种子 `fuzz.ts --n 3000`，补丁指标对起点的增减写进日志，核心分支做 2～4 刀撤回变异。
- 全仓 grep：规范卷里不再有“单一 `handle T` 行”与主柄 / 弱柄两行并存的地方；不再引用 `W0301`；不再有 `h.invalidate()`（归档目录除外）。
- P-20 卷首与提案总表改为“已合入”；`docs_links.ts` 找不到目标不高于 114。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261111-s2-2-0-p20-spec-landing.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立验收”。告诉用户结果，下一步交 `claude-acceptance` 验收。

---

## 补充：`formal` 线的预警（claude-acceptance，2026-11-12）

`formal` 分支上的 Lean 形式化线（独立的验证线，只读参考）在 F1 里核出一处本任务要改的地方，验收线读代码确认属实：

- **`verify/predicates.ts` 还没有区分 `handle(own) T` 与 `handle T`。** `case "handle"` 不看 `own` 修饰，`handle(own) T` 被判为 `NeedsDrop` 假、`ArenaStorable` 真、存储分类 `trivial`（约第 431、462、587 行；`send`、`sync`、`DomainBound` 等其余几处也要逐个看）。按 P-20 与附录 F（`P20-R7`），`handle(own) T` 是 `UniqueMove ∧ NeedsDrop`、`¬ArenaStorable`、`¬TreeOnly`、`¬Send ∧ ¬Sync`。本来就在 S2.2 计划 v2 的 `S2.2-0` 触点表里，这里给出具体位置，任务日志的对照表里逐处写明。

`formal` 线引用的两个文件名 `handle_own_and_drop_effect_proposal.md`、`next/05_handle_and_borrow.md` 在主线不存在；P-20 实际是 `proposal/handle_unique_ownership_and_weak_split_proposal.md`，`next/05` 实际是 `next/05_handle_and_runtime_borrow.md`。以主线文件为准。

---

## 完成情况汇总（claude-code，2026-11-12）

**状态：自检通过，待独立验收。** 提交 `ac85b7b`（`feat(spec+compiler)`）；任务日志：[`docs/log/tasks/T-20261111-s2-2-0-p20-spec-landing.md`](../log/tasks/T-20261111-s2-2-0-p20-spec-landing.md)，里面有交接文档要求的两张对照表（附录 F 第 1～9 条 → 卷节；`S2.2-0` 计划表每行 → 改动文件）和 `predicates.ts` 逐处对照。

**做完的：** 真值源（`next/00` 文法与 §1.7 / §1.7.1、`next/08` 诊断描述 21 处、`next/10` 三行类型与八行方法、`drops(...)` 契约标记）及四个 `*-sync` / `*-check`；规范卷 `core/00～05`、`next/00～06`、`next/08`、`next/10`、`runtime/03` 同批改写，`next/05` 全卷改写；解析器认 `handle(own)`；`predicates.ts`、`type_id.ts`、`type_wellformed.ts`、`decl_check.ts` 的随真值源改动；`builtin-check` 校验 `drops(...)` 标记；35 号 `A11-N2` 迁移、新增 8 条语料；P-20 卷首与提案总表改为“已合入”。`handle` / `borrow` 仍报 `E0109`。

**提交态实测（`ac85b7b` 导出副本）：** `regress --full` 36 / 36，`--catalog` 309 = 309；`grammar-check`、`diag-check`、`attr-check`、`builtin-check` 全过；语料 764 → 772；`zero_diff` 对 `5946d67` 的 21 项差异已逐条登记（8 条新语料、`E0109-N4` / `N15` 期望码增 `E0301`、`E0301` 文案“弱柄”）；新种子 20261224 × 3000，健全性缺陷 0 / 0，与起点输出相同；补丁指标零增减；撤回变异 11 刀全红；`docs_links` 找不到目标 114（不高于起点）。

**没做（交接）：**
1. **`DropEff` 推导器**（`effect_inferencer.ts`、`.jnsum` 的 `dropCalls`）——用户 2026-11-12 裁定拆成独立任务；规范与 `drops(...)` 登记已落。
2. 门禁后的检查规则与弱柄 `==` 的编译器放开——归 `S2.2-1`、`S2.2-2`。
3. `P20-R12`、`R14`——按本文档“不做什么”。

**请用户裁定（任务日志“待裁定”第 1～9 条）：** `P20-R7` 的 `E0711` 按 `E0327` 落卷；`P20-R9` 与 `next/01` IT-1 (g) 的冲突；`P20-R6` 外层 `?` 与 `shared`；`runtime/03` 的 `abort` 旧规定；`core/00` §4.1 一格未逐条推演；`.invalidate()` 旧术语基线是否清除；`E0109-N4` / `N15` 期望码。

下一步交 `claude-acceptance` 独立验收。

## 验收结论

- **结论：** 通过
- **Agent 和时间：** claude-acceptance，2026-11-12
- **依据：** [验收报告](../tests/2026-11-12_s2_2_0_acceptance.md)（基准 `0aa0a18`）。新登记台账 `D88`、`D89`；9 项待裁定的验收线意见见报告 §4。

