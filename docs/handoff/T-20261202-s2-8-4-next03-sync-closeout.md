# T-20261202-s2-8-4-next03-sync-closeout：`S2.8` 第 4 片 —— `next/03` 同步单线程主体文书闭环、全四卷 `G-05` 清零与 `E0208`/`E0213`/`E0215` 绕检验证

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-s2-8-prep`](../orchestrator/batches/B-20261202-s2-8-prep/plan.md) 第 4 单（本批收官单），依赖 [`T-20261202-s2-8-3-next04-cross-sync`](./T-20261202-s2-8-3-next04-cross-sync.md)，**带第 0 步（`step0_required: true`）**。
- **所属计划：** [`s2_8_promotion_plan.md`](../plan/archive/s2_8_promotion_plan.md) §2.4、§3.2 `S2.8-4`。
- **分支和起点：** 编排器从合入第 3 单后的基准创建 `orch/T-20261202-s2-8-4-next03-sync-closeout`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** C 级同步主体文书闭环与绕检测试补齐（`next/03` 成熟度仍为“候选”，但更新为“候选（同步单线程主体已于 Wave 2 闭环验收，完整升格留 v0.4）”）。
- **落地的提案：** 无。
- **台账：** 收口关闭 [`G-05`](../ledger/spec_gap_ledger.md)（目标四卷 `next/07`、`05`、`04`、`03` 示例代码块 `D3/D3f` 全部归零并由 `ZERO_DEBT_VOLUMES` 锁死）。

## 用户已定

1. **`next/03` 同步单线程主体 6 处滞后清理**：
   - 更新 [`docs/design/specs/README.md`](../design/archive/v0.2-working-specs/specs/README.md) §2 `next/03` 行（~L53）：去掉早已废止的“对象头 `root_rc`、写屏障 / 推演结论‘不通过’”，准确描述为“统一 RC + 影子帧/复合根后备追踪、隐式守卫 `KA`/`KB`、两遍清扫与 `gc_policy`；候选（同步单线程主体已完成，完整升格留 `v0.4`）”；
   - 在 [`next/03_gc_and_managed_heap.md`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 清理 L170（§3 验证状态 `【待 dry-run 裁定】`，已由 `W2-4` 关闭）、L348（§5 验证状态 `【待 dry-run 裁定】`，已由 `Q5` 关闭）、附录 B #13–#14（补齐行内已关闭注记）、§10 场景 4（修正 `gc dyn` retain 措辞）及卷首状态说明；
   - 在 [`defect_ledger.md`](../design/specs/tests/defect_ledger.md) 同步更新 §A.4（`03/F-6`–`F-9`）与 §C.1（`#6`）历史滞后状态格。
2. **`next/03` 示例块清零并纳入 `ZERO_DEBT_VOLUMES`（收口 `G-05`）**：
   - 将 `next/03` 段#1（~L545 顶层脱糖伪代码，报 11 条解析错误计 `D3f = 1`）改为 `text` 伪代码块或包入合法函数骨架；
   - 将 `docs/design/specs/next/03_gc_and_managed_heap.md` 加入 `spec_audit.ts` `ZERO_DEBT_VOLUMES`（锁死 `D1=0, D2=0, D3=0, D3f=0, D5=0`），并将 `spec_gap_ledger.md` 中 `G-05` 在 `S2.8` 四卷范围标为“已修，待验收”（若 `G-05` 还覆盖其他旧卷残留则写清阶段 2 四卷子项已全清并附准确状态）。
3. **补齐 `E0208`、`E0213`、`E0215` 三条 GC 安全码的绕检运行期后果测试**：
   - 在 `compiler/tests/runtime/s2_8_bypass_tests.ts` 追加 3 组绕过静态检查送入 `jrt`（开启 GC 审计）的测试：
     - **`E0208`**（从共享 `gc T` 位置 `own` 移出内部 `UniqueMove` 字段或消费对象）：断言运行期检出 `[READ_MOVED]` / `[DOUBLE_DROP]` / `[UAF]` 或 `GC_AUDIT_*` 违例；
     - **`E0213`**（满足 `MayContainStrongGc` 的类型定义用户 `drop` 钩子并在拆除/回收期触碰已清扫邻居或成环）：断言运行期在两遍清扫/拆除或 `rc_only` 下触发对应的生命周期/访问违例或审计捕获；
     - **`E0215`**（从 `gc` 对象派生栈切片/字符串视图后，原容器在 `gc` 共享路径下扩容/覆写）：断言运行期检出 `[STALE_REF]` / `[UAF]` 或 `RUNTIME_BORROW_VIOLATION`；
   - 同时核查是否可将这 3 个码纳入 `tools/corpus.ts` `MEMORY_CODES` 后果差分通道。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. 核实 `next/03` 全文在 `spec_audit.ts` 扩口正则下的全部命中行，确保清理同步滞后文字后 `D1=0, D2=0, D3=0, D3f=0, D5=0`，同时不误删真正属于 `v0.4` M6 / L2 实测档的边界说明（不带 `🔬`/`待拍板` 触发词）；
2. 在 `jrt` 实测绕检运行 `E0208`、`E0213`、`E0215` 最小复现程序，记录精确运行期违例码；`## 待用户裁定项` 若为空写“无”。

## 1. 要做什么

1. 完成 `next/03`、`specs/README.md` L53、`defect_ledger.md` 文书同步，修订段#1 代码块并将 `next/03` 加入 `ZERO_DEBT_VOLUMES`，同步 `regression_catalog.md` §1 `E15` 计数与 `spec_gap_ledger.md` `G-05` 状态。
2. 在 `s2_8_bypass_tests.ts` 补齐 `E0208`、`E0213`、`E0215` 绕检测试（至此 `S2.8-0` 盘点出的全部 **5 个** 绕检缺口 `E0310`/`E0335`/`E0208`/`E0213`/`E0215` 100% 闭环）。

## 2. 不做什么

- 不把 `next/03` 升格为“现行”（按路线图留 `v0.4`）；
- 不翻转 `next/08` 状态列或 `next/07`/`05`/`04` 卷首“现行”（留 `S2.8-Z`）。

## 3. 完成标准

1. `cd compiler && node tools/spec_audit.ts` 退出码 `0`：目标四卷（`next/07`、`05`、`04`、`03`）在 `--json` 中全部 **`D1=0, D2=0, D3=0, D3f=0, D5=0`**。
2. `cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致；四个 `*-check` 零漂移。
3. **撤回变异**：撤回 `s2_8_bypass_tests.ts` 中 `E0208`/`E0213`/`E0215` 违例断言，或向 `next/03` 注入 `【待 dry-run 裁定】`，确认 `E20` / `E15` 必红。
4. `node tools/preflight.ts --task T-20261202-s2-8-4-next03-sync-closeout --base origin/develop` 退出码 `0`；补齐任务日志与完成汇总。

## 第 0 步核对补充（claude-acceptance，2026-12-02）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 请验收线确认项 #1（MEMORY_CODES 维持不变）：同意。依据是 corpus.ts:258–271，MEMORY_CODES 只决定 suspectedFalseReject 与 rejectedUnverified 之间的分流。另请修正日志里“与 E0335/E0227/E0322–E0329 同口径”的说法：E0310 同为 S2.8 绕检码，却已在 MEMORY_CODES 中。说明 MEMORY_CODES 不以“是否为绕检码”划分，请在日志里写准，避免后人误读。
- 请验收线确认项 #2（段#1 改为 text）：同意，与 S2.8-2 处理 next/05 段#2 的口径一致。要求：围栏信息串只写 text，不残留 jenny/fragment 字样；在块前正文加半句“编译器内部降级伪代码，__ 前缀原语非用户可写”，避免读者把它当成用户态示例；段#0（DomNode 正例）保持 jenny 不动。
- 请验收线确认项 #3（L219 措辞澄清，§C.5 指针同步）：同意，属于 implementation_sop §4.3 规定的连带修复（03_gc_dry_run.md F-6 修复建议原文即为“源栈槽控制块清零（buf = NULL, len = 0）”）。§C.5 只同步状态格，不改编号与优先级列；第 13 条写“已关闭（K4，首版不放宽，§8.5）”，第 14 条写“已关闭（§7 规则 5 与 L515）”。
- 请验收线确认项 #4（G-05 落态）：同意不把整条 G-05 标为全库关闭。G-05 原始口径是“14 个 ❌/✅ 混写块”，D3/D3f 是另一种计量（块解析或诊断债），落态时不要把两者混为一谈。请写明：S2.8 四卷子项已全清并由 ZERO_DEBT_VOLUMES 锁死（自检通过，待独立验收）；四卷以外旧卷的残留按 spec_audit 提交态实测写 D3/D3f 数字；能列出原 14 个混写块中仍在其他卷的块就列出，列不出就写“待后续专题盘点”。
- defect_ledger §A.4 F-9 的“已修”证据要按现行原文引用：next/03 §8.4 里没有“非 gc 栈容器仍走 core/02 §4.4 冻结公理”这句话。实际证据是 §8.3 第 2 条（gc 路径容器名冻结不完备）、§8.4 L565 M-K3-04 段（复制型元素不登记；UniqueMove 元素每轮在 gc 对象上按 §8.6 登记读访问），以及 §8.4“双重安全收益”段（别名结构修改下每轮重读 len）。不得为 F-9 往 next/03 新增规范语句，尤其不能照抄 03 号推演里“不再适用冻结公理”的宽口径，它已被 M-K3-04 的按轮登记取代。F-6 第 (ii) 项（丢弃的返回临时量）的证据写 §2.2 L106“无名临时值”属强引用持有位置、L108“不按语法点逐条列举”，以及 §4.1“持有位置销毁”行。
- 绕检断言要锁定来源：E0213 的 illtyped 用例除断言 kind=illtyped 外，还要用正则断言 detail 含“期望记录，得到 null”或“gcRefVal 期望 gc 引用”，并断言 @位置落在 drop 钩子体内的读写行（验收线探针实测为 @case.jn:8:18 这一类钩子内坐标），防止被无关的 illtyped 冒充。E0215 场景 4 的 fault 断言要匹配 RUNTIME_BORROW_VIOLATION 文本，E0208/E0215 的 violation 断言要匹配 [READ_MOVED]/[UAF]/[STALE_REF] 前缀加字段名或类型名，不能只断言 kind。
- next/03 文字改写后，全卷任何一行都不得再出现 D5 触发词（🔬、待拍板、待裁定、待 dry-run、待用户裁定）。spec_audit 的 d5() 只要整行命中就记数，同行写了“已关闭”也照记。附录 B 导语、标题与第 2/3/4/7/10/11 条的实测档说明改写时要特别注意；L2 数字保留“目标值（待实测）”，该写法不触发 D5。卷首 L5 删去“MVP 准出前不实现”后，改写措辞只能陈述已验收事实（S2.4–S2.7、D332），不得暗示 M6/异步帧已实现。
- 撤回变异 M4 的设计需要修正：spec_audit_tests.ts 的真实仓库用例会单独断言 next/03 五维为 0，所以即使不从 ZERO_DEBT_VOLUMES 移除 next/03，注入 D5 也会让 E12 变红，这一刀分不清是哪道防线起作用。请拆成两刀：①只从 ZERO_DEBT_VOLUMES 移除 next/03、不注入 D5，确认 E12 的四卷断言和 E15 不受影响或按设计变红；②只注入 D5，确认 E15 无参与 --json 两个入口都以退出码 1 输出 [ZERO_DEBT]，同时 E12 变红。日志记录每刀的实测退出码与报错首行。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **提交**：第 0 步设计卡 `79b70911`；实现提交 `e5138a05`；落地日志与汇总随本提交落地
- **完成内容**：
  1. **`next/03` 同步主体文书闭环**：更新 `docs/design/specs/README.md` L53；清理 `docs/design/specs/next/03_gc_and_managed_heap.md` 全部 5 处 `D5` 触发行（L7/L170/L348/L763/L765）、卷首/章节滞后注记、L219 控制块清零措辞（`03/F-6`）、L643 §10 场景 4 `gc dyn` retain 措辞及附录 B #13/#14 行内关闭注记（成熟度维持“候选（同步单线程主体已于 Wave 2 闭环验收，完整升格留 `v0.4`）”）；同步 `docs/design/specs/tests/defect_ledger.md` §A.4（`03/F-6`–`F-9` → 已修）、§C.1（`#6` → 已修）及 §C.5 指针状态格。
  2. **四卷 `G-05` 零债锁死**：将 `next/03` §8.4 段#1 降级伪代码改为 `text` 并加非用户原语说明，将 `docs/design/specs/next/03_gc_and_managed_heap.md` 纳入 `compiler/tools/spec_audit.ts` `ZERO_DEBT_VOLUMES` 及 `compiler/tests/surface/spec_audit_tests.ts` 四卷零债与违例副本双入口断言；更新 `docs/ledger/spec_gap_ledger.md` `G-05`（标明 `S2.8` 四卷全清已修待验收，并单列其余旧卷 6 处混写块与 `D3=13, D3f=26` 残留）与 `docs/design/specs/tests/regression_catalog.md` §1 `E12`/`E15`/`E20`。
  3. **`E0208`/`E0213`/`E0215` 绕检测试闭环**：在 `compiler/tests/runtime/s2_8_bypass_tests.ts` 追加 6 组绕检与近邻正例（#168–#173），全套锁定静态精确单码、`normal`/`stress` 双 GC 审计档（`E0213` 另覆 `cyclic`/`rc_only` + `strictGcCycles`）、精确违例/故障前缀与 `drop` 钩子内坐标；核查确认维持 `compiler/src/backend/js/corpus.ts` `MEMORY_CODES` 不变。
- **提交态实测**：
  - `e5138a05` 导出副本 `regress.ts` **45/45 通过**、`--catalog` **310/310 一致**、四大 `*-check` 零漂移；`spec_audit.ts` 退出码 `0`（177 条，`D1=20, D2=0, D3=13, D3f=26, D4=68, D5=50`，目标四卷受控五维全 `0`）；`E12` 31 通过、`E19` tsc 0 错误、`E20` 173 passed；
  - 导出副本撤回变异 M1（注入 D5）、M2（段#1 撤回 `fragment`）、M3（`E0208`/`E0213`/`E0215` 逐码撤回断言）、M4a/M4b（移除 `next/03` 自 `ZERO_DEBT_VOLUMES`）全部按预期变红；
  - 详见任务日志 [`docs/log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md`](../log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md)。

## 验收结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`，2026-12-03；验收对象 `8e15af4f`（实现 `e5138a05`）
- **报告**：[`2026-12-03_s2_8_4_next03_sync_closeout_acceptance.md`](../tests/2026-12-03_s2_8_4_next03_sync_closeout_acceptance.md)；探针 [`2026-12-03_s2_8_4_next03_sync_closeout_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_s2_8_4_next03_sync_closeout_probes/README.md)
- **门禁**（主控实测）：`regress --full --with-cli` 45/45，`--catalog` 一致，`impact_scan` 预测外变化 0，`E15` 177 条（四卷受控五维全 0），`E20` 173 passed，`E23`/`E24` 健全性缺陷 0/0。
- **修法性质**：3 项全部根本解决（文书同步、`ZERO_DEBT_VOLUMES` 四卷锁死、三码绕检测试），无临时措施。
- **留出探针**：零债六维注入 H01–H09 全部按预期失败关闭（D4 对照格不入门禁）；绕检 H10–H18（形参、遮蔽成对、`.jni`/`.jn` 配对、模块限定、`§8.4` 两轨）静态码与运行期后果全部符合预期。
- **撤回变异**：W1（移出 `ZERO_DEBT_VOLUMES` → `E12` 红）、W2（丢弃 `RuntimeOptions` → `E0213` `rc_only` 红）、W3（关 KB 写检查 → `E0215` 栈 `dyn` 红）、W4（关字段 `READ_MOVED` → `E0208` 细节断言红），4 刀全部精确变红。
- **提醒**：`G-05` 中“四卷外 6 处混写块（含 `next/00`）”实测为 5 处，`next/00` 未复现；已在 `G-05` 状态列末尾追加更正。`G-05` 整条仍留后续专题。
