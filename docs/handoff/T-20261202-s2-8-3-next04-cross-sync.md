# T-20261202-s2-8-3-next04-cross-sync：`S2.8` 第 3 片 —— `next/04` 陈旧条文与示例清零 + 跨卷一致性对齐（`G-36` / `G-52` / `G-46`）

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-s2-8-prep`](../orchestrator/batches/B-20261202-s2-8-prep/plan.md) 第 3 单，依赖 [`T-20261202-s2-8-2-next05-closeout`](./T-20261202-s2-8-2-next05-closeout.md)，**带第 0 步（`step0_required: true`）**（因触及 `core/00`、`core/05`、`next/00`、`next/01`，保持全量回归开启，不设 `skip_regress`）。
- **所属计划：** [`s2_8_promotion_plan.md`](../plan/s2_8_promotion_plan.md) §2.3、§2.5、§3.2 `S2.8-3`、§4.1（`Q5 = A`），并顺手落盘同批拍板的 [`G-46`](../ledger/spec_gap_ledger.md)（`next/01 §3.3` 类型集字段访问追认回填）。
- **分支和起点：** 编排器从合入第 2 单后的基准创建 `orch/T-20261202-s2-8-3-next04-cross-sync`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** B 级跨卷滞后与矛盾纠正（全部依据已拍板落地的 `P-07 §3.3`、`P-35`、`G-04`、`P-33 §9`、`Q5=A` 及 `G-46` 追认，零编译器行为变更）。
- **落地的提案：** 无。
- **台账：** 关闭 [`G-36`](../ledger/spec_gap_ledger.md)、[`G-52`](../ledger/spec_gap_ledger.md)、[`G-46`](../ledger/spec_gap_ledger.md)；推进 [`G-05`](../ledger/spec_gap_ledger.md)（`next/04` 清零）。

## 用户已定（2026-12-02 拍板）

1. **`next/04` 15 处类 ① 旧标与实质陈旧条文清理（含 `G-36`）**：
   - 在 [`next/04_arena.md`](../design/specs/next/04_arena.md) 修正 4 处实质滞后条文：① §1.1（~L163/L168）删去已随 `P-35` 废除的“指针逃逸须 `@safe` 申明 / §4.7”；② §4.2（~L390）删去“非平凡 arena 对象”残留（`P-07 §3.3.3` 已裁撤）；③ §6.3（~L526）删去与 §6.2 `E0327` 直接矛盾的“冻结只读 `Vec`”；④ §6.6（~L568，**`G-36`**）删去“`s[i]` / `for x in s` 须满足 §4.1 免检条件，否则 `E0329`”旧措辞，对齐 `P-35` `Q3`；
   - 清理卷首与附录全部残留 `🔬` / `待拍板` 标记（L4、L9–10、L18、L52、L117、L306、L672/684/691/704/706/724/727/784；L2 指标统一写“目标值（待实测）”并注明后端消除无误性已由 `E41` 覆验）。
2. **`next/04` 代码块清零并纳入 `ZERO_DEBT_VOLUMES`**：
   - 删除段#0（~L190）、段#6（~L540）、段#7（~L582）中过时的逃逸 `@safe`（消除 `W0307`）；补齐段#2（~L333）与段#7（~L601）局部类型标注（消除 `E0311`）；为段#0/#2/#4/#5/#7 补齐最小辅助声明并升为可检块（段#4 标 `expect=E0322`）；将段#8（~L615）拆分为“语句级 `@safe` 消警正例”与“`expect=W0306` 窄化告警反例”；
   - 将 `docs/design/specs/next/04_arena.md` 加入 `spec_audit.ts` `ZERO_DEBT_VOLUMES`（锁死 **`D1=0, D2=0, D3=0, D3f=0, D5=0`**；注：`next/04` 安全类码绕检已由存量 `ANV-1`～`ANV-10` 100% 覆盖）。
3. **跨卷一致性同批对齐（关 `G-52`、`Q5 = A` 与 `G-46`）**：
   - [`core/00_memory_model.md`](../design/specs/core/00_memory_model.md)：去掉 §4.1 L115 的“Arena 冻结只读 `Vec`”（对齐 `E0327`），清理 §1 L22、§3.2 L92 与 §4.1 L113–133 中滞后的 `W0204` / `next/04 §4.7` 注记，清理 §7.2 L182、§12 L503/L580 中已退役的 `E0706` 引用，并在附录 B #3/#8 补齐 `S2.1`–`S2.3`/`P-35` 已落地注记；
   - [`core/05_storage_classes.md`](../design/specs/core/05_storage_classes.md) L152：将 Arena 卡片第 16 行“`ArenaStorable` 待用户裁定”更新为已于 `P-33 §9` / `S2.3-1a` 关闭；
   - [`next/00_syntax_and_control_flow.md`](../design/specs/next/00_syntax_and_control_flow.md) §6.1（~L432，**`Q5 = A`**）：删去与 §1.7.1 `arena × fn = ❌ E0304` 矛盾的 `arena fn（🔬…）`（严禁触碰 §1.2、§1.5 与附录 A 机读文法区）；
   - [`next/01_traits_and_generics.md`](../design/specs/next/01_traits_and_generics.md) §3.3（**`G-46` 追认回填**）：补写类型集泛型形参 `<T: A | B>` 直接访问字段 `x.f` 的现行规则——各候选类型均须含有可见字段 `f`（任一候选缺失报 `E0339`，不可见报 `E0519`），且各候选上字段 `f` 的类型必须逐位一致（不一致报 `E0345`），核实 `spec_corpus` 已有正反例覆盖（若缺则补齐 1 对正反例）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. 实时核对 `next/04`、`core/00`、`core/05`、`next/00 §6.1`、`next/01 §3.3` 的全部目标行号与跨卷交叉引用（确保不引入任何新 `D1` 节号失效或 `grammar-check` 差异）；
2. 核查 `spec_corpus` 中关于 `<T: A | B>` 字段访问的 `E0339` / `E0345` 现有用例覆盖情况；`## 待用户裁定项` 若为空写“无”。

## 1. 要做什么

1. 完成 `next/04` 陈旧条文清理与全部 9 个代码块规范化，将 `next/04` 纳入 `spec_audit.ts` `ZERO_DEBT_VOLUMES`。
2. 完成 `core/00`、`core/05`、`next/00 §6.1`、`next/01 §3.3` 跨卷同步（及必要时 `G-46` 语料补锁），更新 `regression_catalog.md` §1 `E15` 计数。
3. 在 `spec_gap_ledger.md` 将 `G-36`、`G-52`、`G-46` 更新为“已修，待验收”。

## 2. 不做什么

- 不改编译器源码或四个 `*-sync` 生成物；
- 不提前把 `next/04` 卷首成熟度改为“现行”（留 `S2.8-Z`）。

## 3. 完成标准

1. `cd compiler && node tools/spec_audit.ts` 退出码 `0`：全库 `D1` 不增，`next/07`、`next/05`、`next/04` 三卷全部 **`D1=0, D2=0, D3=0, D3f=0, D5=0`**。
2. 四个 `*-check` 全部退出码 `0`（确认 `next/00` 文法真值源 0 漂移）；`cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致。
3. **撤回变异**：在导出副本恢复 `next/04` 任一过时 `@safe`（触发 `W0307`），确认 `spec_audit.ts` 非零退出（`E15` 变红）。
4. `node tools/preflight.ts --task T-20261202-s2-8-3-next04-cross-sync --base origin/develop` 退出码 `0`；补齐任务日志与完成汇总（验收通过时由验收线将 `G-36`、`G-52`、`G-46` 标为“已验收”）。
