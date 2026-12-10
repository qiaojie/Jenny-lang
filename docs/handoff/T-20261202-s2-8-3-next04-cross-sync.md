# T-20261202-s2-8-3-next04-cross-sync：`S2.8` 第 3 片 —— `next/04` 陈旧条文与示例清零 + 跨卷一致性对齐（`G-36` / `G-52` / `G-46`）

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-s2-8-prep`](../orchestrator/batches/B-20261202-s2-8-prep/plan.md) 第 3 单，依赖 [`T-20261202-s2-8-2-next05-closeout`](./T-20261202-s2-8-2-next05-closeout.md)，**带第 0 步（`step0_required: true`）**（因触及 `core/00`、`core/05`、`next/00`、`next/01`，保持全量回归开启，不设 `skip_regress`）。
- **所属计划：** [`s2_8_promotion_plan.md`](../plan/archive/s2_8_promotion_plan.md) §2.3、§2.5、§3.2 `S2.8-3`、§4.1（`Q5 = A`），并顺手落盘同批拍板的 [`G-46`](../ledger/spec_gap_ledger.md)（`next/01 §3.3` 类型集字段访问追认回填）。
- **分支和起点：** 编排器从合入第 2 单后的基准创建 `orch/T-20261202-s2-8-3-next04-cross-sync`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** B 级跨卷滞后与矛盾纠正（全部依据已拍板落地的 `P-07 §3.3`、`P-35`、`G-04`、`P-33 §9`、`Q5=A` 及 `G-46` 追认，零编译器行为变更）。
- **落地的提案：** 无。
- **台账：** 关闭 [`G-36`](../ledger/spec_gap_ledger.md)、[`G-52`](../ledger/spec_gap_ledger.md)、[`G-46`](../ledger/spec_gap_ledger.md)；推进 [`G-05`](../ledger/spec_gap_ledger.md)（`next/04` 清零）。

## 用户已定（2026-12-02 拍板）

1. **`next/04` 15 处类 ① 旧标与实质陈旧条文清理（含 `G-36`）**：
   - 在 [`next/04_arena.md`](../design/archive/v0.2-working-specs/specs/next/04_arena.md) 修正 4 处实质滞后条文：① §1.1（~L163/L168）删去已随 `P-35` 废除的“指针逃逸须 `@safe` 申明 / §4.7”；② §4.2（~L390）删去“非平凡 arena 对象”残留（`P-07 §3.3.3` 已裁撤）；③ §6.3（~L526）删去与 §6.2 `E0327` 直接矛盾的“冻结只读 `Vec`”；④ §6.6（~L568，**`G-36`**）删去“`s[i]` / `for x in s` 须满足 §4.1 免检条件，否则 `E0329`”旧措辞，对齐 `P-35` `Q3`；
   - 清理卷首与附录全部残留 `🔬` / `待拍板` 标记（L4、L9–10、L18、L52、L117、L306、L672/684/691/704/706/724/727/784；L2 指标统一写“目标值（待实测）”并注明后端消除无误性已由 `E41` 覆验）。
2. **`next/04` 代码块清零并纳入 `ZERO_DEBT_VOLUMES`**：
   - 删除段#0（~L190）、段#6（~L540）、段#7（~L582）中过时的逃逸 `@safe`（消除 `W0307`）；补齐段#2（~L333）与段#7（~L601）局部类型标注（消除 `E0311`）；为段#0/#2/#4/#5/#7 补齐最小辅助声明并升为可检块（段#4 标 `expect=E0322`）；将段#8（~L615）拆分为“语句级 `@safe` 消警正例”与“`expect=W0306` 窄化告警反例”；
   - 将 `docs/design/specs/next/04_arena.md` 加入 `spec_audit.ts` `ZERO_DEBT_VOLUMES`（锁死 **`D1=0, D2=0, D3=0, D3f=0, D5=0`**；注：`next/04` 安全类码绕检已由存量 `ANV-1`～`ANV-10` 100% 覆盖）。
3. **跨卷一致性同批对齐（关 `G-52`、`Q5 = A` 与 `G-46`）**：
   - [`core/00_memory_model.md`](../design/archive/v0.2-working-specs/specs/core/00_memory_model.md)：去掉 §4.1 L115 的“Arena 冻结只读 `Vec`”（对齐 `E0327`），清理 §1 L22、§3.2 L92 与 §4.1 L113–133 中滞后的 `W0204` / `next/04 §4.7` 注记，清理 §7.2 L182、§12 L503/L580 中已退役的 `E0706` 引用，并在附录 B #3/#8 补齐 `S2.1`–`S2.3`/`P-35` 已落地注记；
   - [`core/05_storage_classes.md`](../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) L152：将 Arena 卡片第 16 行“`ArenaStorable` 待用户裁定”更新为已于 `P-33 §9` / `S2.3-1a` 关闭；
   - [`next/00_syntax_and_control_flow.md`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §6.1（~L432，**`Q5 = A`**）：删去与 §1.7.1 `arena × fn = ❌ E0304` 矛盾的 `arena fn（🔬…）`（严禁触碰 §1.2、§1.5 与附录 A 机读文法区）；
   - [`next/01_traits_and_generics.md`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §3.3（**`G-46` 追认回填**）：补写类型集泛型形参 `<T: A | B>` 直接访问字段 `x.f` 的现行规则——各候选类型均须含有可见字段 `f`（任一候选缺失报 `E0339`，不可见报 `E0519`），且各候选上字段 `f` 的类型必须逐位一致（不一致报 `E0345`），核实 `spec_corpus` 已有正反例覆盖（若缺则补齐 1 对正反例）。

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

## 第 0 步核对补充（claude-acceptance，2026-12-02）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【请验收线确认项 #1 答复：放行】改 next/00 §6.1 后运行 grammar-sync 只刷新哈希注释，可以做。依据 docs/rules/git_commit.md §7（只改规范、生成物仅 sha 变化时随 docs(spec) 提交，不手改），交接单 §2“不改 *-sync 生成物”指的是不改生成物正文，按“更具体条文优先”裁断。FC-1 要更正：实测 GRAMMAR_CHECKLIST.md 的 sha 在第 4 行（jenny_grammar.spec.ts、syntax/index.gen.ts 才在第 3 行）。提交前对三份文件做 diff，确认每份只有那一行 sha 注释变化，并把 diff 行数写进日志。
- 【请验收线确认项 #2 答复：放行，限定范围】可以在 next/08 E0345 一行的判定说明列补半句 G-46 / next/01 §3.3 索引。符合实施 SOP §4.3 的 4 项门槛：同触点（关 G-46）、有明文（spec_gap_ledger G-46 修法明确写了“同步 next/08 E0345”）、改动小、边界可控（该列不进 registry.gen.ts）。限制：只改 E0345 行这一列，不动码号、全名、级别、状态列，也不动 E0339 行；改完 diag-check 必须零漂移，并在日志“需留意事项”里写明这是 §4.3 连带修复。
- 【next/01 §3.3 措辞要求】§3.3 第 1 条现行写的是：对裸泛型形参 T 的接收者，直接访问或赋值字段 x.field 报 E0339。类型集形参 <T: A | B> 也是泛型形参，所以第 3 条新补的 G-46 规则要明确写成第 1 条的例外，并在第 1 条加一句回指，避免同节自相矛盾。例外范围按现行实现写：读位置 x.f、x?.f 和 mut x.f 实参。左值赋值 x.f = v 不要写“尚未接入”，这个说法预设了一个用户没做过的放开裁定。改用中性写法，例如：现行仍按第 1 条报 E0339，是否放开另由 D365 跟踪。也不要用“待裁定/待定”等会命中 D5 的词。验收线实测（基线导出副本）：v.x = n 报 E0339；B 缺字段 x 时 return v.x 报 E0339；两候选都有同型 x 时 0 诊断。
- 【next/04 §6.6 L568（G-36）补齐写入情形】§4.1 L347 第 ④ 类把 s[i]、s[i] = v、for x in s 都列为直接访问，没有合法 @safe 覆盖时一律报 E0329。改写后的表格要同时覆盖：直接对 arena(mut) []T 写 s[i] = v / s[i].f = v 也要 @safe（否则 E0329）；经 s.get_mut()? 得到的局部绑定 m 上写 m[i] = v 走默认轨，不需要 @safe。只对齐现有条文，不新增报错。
- 【core/00 小项】① L182、L503 移除 E0706 时，按 next/08 L157/L195 注明它已由 E0709（非 async 访问闭包返回禁视图）和 E0704 覆盖；L580 参照 L567/L583 的格式改成退役划线行，保留码号不复用的说明。② §4.1 矩阵 arena T / arena str 各格从 ⚠️ 改成 ✅ 时，保留“访问须 get()? 或 @safe 直访（next/04 §4.1）”的提示。heap T 字段行里 guard borrow T 列的 ⚠️（next/05 §5.2）不在本单范围，不要动；表头图例里“⚠️ = 合法但须申明”也保留。
- 【撤回变异 M2 要定死】只选一种：把段#8b 的 expect=W0306 改成 expect=E0322，确认 spec_audit 退出码 1，并把命令和退出码记进日志。M1、M3 照原计划做。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **执行者 / 日期**：`agy-code` / 2026-12-03
- **提交记录**：第 0 步设计卡 + `D365` 登记 `8f490071`；主变更实现 `1b584505`（详见任务日志 [`docs/log/tasks/T-20261202-s2-8-3-next04-cross-sync.md`](../log/tasks/T-20261202-s2-8-3-next04-cross-sync.md)）
- **完成内容**：
  1. **`next/04` 陈旧条文清理与示例清零入零债门禁**：清理 4 处实质滞后条文（§1.1 逃逸 `@safe`、§4.2 非平凡对象、§6.3 冻结只读 `Vec`、§6.6 `G-36` 补齐读写双轨与默认轨 `m[i] = v` 边界）及全部 12 处 `D5` / 卷首与附录滞后注记（含 L2 目标值与 `E41` 覆验注记）；规范化全部 9 段示例（删 3 处过时 `@safe`、补 2 处类型标注与最小桩、段#4 标 `expect=E0322`、段#8 拆分为正例与 `expect=W0306` 反例），纳入 `spec_audit.ts` `ZERO_DEBT_VOLUMES` 并同步 `spec_audit_tests.ts` 断言；
  2. **跨卷一致性对齐与 `G-46` 追认回填**：同步 `core/00`（§1/§3.2/§4.1 删冻结 `Vec` 与 `W0204`、保留访问提示、§7.2/§11.3/§12.1 清理退役 `E0706` 并注明 `E0709`/`E0704` 覆盖与码号不复用、附录 B #3/#8 注记）、`core/05` L152（关闭 `ArenaStorable` 未决）、`next/00 §6.1` L432（`Q5=A` 删 `arena fn`，经 `grammar-sync` 仅刷新三份生成物头部 sha256 注释行各 `+1/-1`）、`next/01 §3.3`（第 1 条加回指、第 3 条补 `G-46` 表达式位字段投影例外并中性注明左值 `x.f = v` 由 `D365` 跟踪），按核对补充 #2 与 SOP §4.3 顺手在 `next/08` `E0345` 判定列补半句索引（`registry.gen.ts` 零变更）；新增 `spec_corpus/E0339/E0339-N199.jn` 与 `E0339-P58.jn`；
  3. **台账与清单**：`spec_gap_ledger.md` 将 `G-36`、`G-52`、`G-46` 更新为“已修，待验收”，`G-05` 追加 `S2.8-3` 进展注记；`regression_catalog.md` §1 刷新 `E2`/`E12`/`E15`/`E16` 实测基线；新登基线既有 Minor `D365`。
- **提交态验证实测（`1b584505` 导出副本）**：
  - `cd compiler && node tools/spec_audit.ts`：退出码 `0`，全库 `183` 条（`D1 20, D2 0, D3 13, D3f 27, D4 68, D5 55`），`next/07`/`next/05`/`next/04` 三卷全部 `D1=D2=D3=D3f=D5=0`；
  - 四个 `*-check` 全部退出码 `0`（零漂移）；`node tools/regress.ts` **45/45 通过**（`E12` 31/31、`E16` 2939 条 run 2917/2917、`E19` tsc 0 错误、`E23`/`E24` 健全性与审计缺陷 0/0），`--catalog` **310/310 一致**；
  - 三刀撤回变异（M1 恢复过时 `@safe`、M2 改段#9 `expect=W0306` → `expect=E0322`、M3 篡改 `next/00 §6.1` 不跑 `grammar-sync`）均精准退出码 `1`。


## 验收结论

- **结论：** 已验收
- **验收线 / 日期**：claude-acceptance / 2026-12-03；报告 [`2026-12-02_s2_8_3_next04_cross_sync_acceptance.md`](../tests/2026-12-02_s2_8_3_next04_cross_sync_acceptance.md)（验收对象 `9a3178fe`）
- **门禁**：主控事实块 `regress --full --with-cli` 45/45、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `fuzz` 622118001 健全性缺陷 0；实施方数字与事实块逐项一致。
- **独立核查**：留出探针 27 个（`G-46` 五维 15 个、`G-36` 直访 / 默认轨 7 个、跨卷条文 5 个）待验树与基线两侧全部符合规范期望；`next/04` 10 个代码块真实 CLI 复核全部与围栏期望一致；撤回变异 V1～V6 全部变红（含 `ZERO_DEBT_VOLUMES` 与 `E12` 双重锁定、`E0339-N199`/`P58` 语料锁）。
- **修法性质**：全部根本（规范回填 + 零债门禁纳管 + 语料锁定），无临时措施；三份文法生成物只有 sha 注释行变化。
- **台账**：`G-36`、`G-46`、`G-52` 追加“已验收（根本）”；`G-05` 追加 `S2.8-3` 阶段已验收，整体待 `S2.8-4`；`D365` 保持开放。
