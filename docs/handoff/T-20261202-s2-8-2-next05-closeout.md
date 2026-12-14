# T-20261202-s2-8-2-next05-closeout：`S2.8` 第 2 片 —— `next/05` 四项裁定同批落地（`G-49`～`G-51`）、示例拆块清零与 `E0335` 绕检验证

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-s2-8-prep`](../orchestrator/batches/B-20261202-s2-8-prep/plan.md) 第 2 单，依赖 [`T-20261202-s2-8-1-audit-next07`](./T-20261202-s2-8-1-audit-next07.md)，**带第 0 步（`step0_required: true`）**。
- **所属计划：** [`s2_8_promotion_plan.md`](../plan/archive/s2_8_promotion_plan.md) §2.2、§3.2 `S2.8-2`、§4.1（`Q1=A`、`Q2=A`、`Q3=A`、`Q4=A`）。
- **分支和起点：** 编排器从合入第 1 单后的基准创建 `orch/T-20261202-s2-8-2-next05-closeout`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** B 级规范缺陷裁定回填（`G-49`/`G-50`/`G-51` 已由用户拍板，追认现行已验收编译器行为；同批更新 `next/05`、`core/02 §3.5`、`next/08` `E0348` 描述并跑 `diag-sync` + 补 `spec_corpus/E0348`）。
- **落地的提案：** 无。
- **台账：** 关闭 [`G-49`](../ledger/spec_gap_ledger.md)、[`G-50`](../ledger/spec_gap_ledger.md)、[`G-51`](../ledger/spec_gap_ledger.md)；推进 [`G-05`](../ledger/spec_gap_ledger.md)（`next/05` 清零）。

## 用户已定（2026-12-02 拍板）

1. **`Q1 = A`（关 `G-49`）**：在 [`next/05_handle_and_runtime_borrow.md`](../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §5.1（L401–402）与卷首 L16 删去“`rcheck` 内只读方法调用”表述，明确 `rcheck(x) { ... }` 隐式取读 guard 仅限清单对象的**下标与字段访问路径**（`v[i]`、`v.f`、`v.f[i].g`），与现行编译器 100% 对齐。
2. **`Q2 = A`（关 `G-50`）**：在 [`core/02_ownership_and_borrowing.md`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §3.5（~L297）、`next/05` L16 与 [`next/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0348_INVALID_LVALUE` 触发条件中正式写明：非 `PlaceCall` 白名单的内建方法（如 `weak()`、`is_borrowed()`）或非句柄/非 Arena 接收者的方法调用作左值前缀（如 `h.weak().f = v`、`s.foo().f = v`）统一报 **`E0348_INVALID_LVALUE`**；同批运行 `node src/jenny.ts diag-sync` 并向 `compiler/tests/spec_corpus/E0348/` 补齐这两类负例语料。
3. **`Q3 = A` & `Q4 = A`（关 `G-51`）**：从 `next/05` §4.1（~L344）删去未分配码号的“只读借入写 guard 从未写入给出警告”承诺，从 `next/05` §5.2（~L421）撤出未登记无设计的“另设禁 fallback 标注供性能关键区强制静态”语句。
4. **`next/05` 滞后标记清理、示例拆块清零与 `E0335` 绕检验证**：
   - 清理 `next/05` 全部 10 处类 ① 陈旧标记（L4–5、L9、L12、L18、L52、L393、L399、L420 已退役 `W0204`、L549、L599）与 2 处 `D1` 深层列表项引用（L342/L375 改为引用 `core/02 §3.1`），同步更新 [`defect_ledger.md`](../design/specs/tests/defect_ledger.md) §D `RISK-1` 滞后状态；
   - 按 `G-05` 拆分 `next/05` 三处混写代码块（段#3 L319 拆为正例 + `expect=E0202` 反例并包入函数体；段#6 L424 拆为 `checkout_ok` 正例 + `expect=E0112` 反例；段#7 L523 拆为 `skip=m6` 异步逃逸块 + `expect=E0704` 静态句柄反例块），将段#2 伪签名改为合法 `.jni` 或 `text`，为段#1/#4/#5 补最小桩声明并转为正式可检块；
   - 将 `docs/design/specs/next/05_handle_and_runtime_borrow.md` 加入 `spec_audit.ts` 的 `ZERO_DEBT_VOLUMES` 硬门禁（锁死 **`D1=0, D2=0, D3=0, D3f=0, D5=0`**）；
   - 在 `compiler/tests/runtime/s2_8_bypass_tests.ts` 追加 **`E0335`**（将 `TreeOnly` 的 `borrow T` guard 绕检塞入 `handle(own)` 载荷或 `gc` 对象并在宿主/主柄生命周期变化时访问）运行期后果验证用例（同时评估是否将 `E0335` 纳入 `corpus.ts` `MEMORY_CODES`）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. 实时核对 `next/05`、`core/02 §3.5`、`next/08` `E0348` 的当前行号与措辞，确认 `h.weak().f = 1` 与普通结构体 `s.get_mut().f = 1` 在当前编译器确报 `E0348_INVALID_LVALUE`；
2. 逐段核对 `next/05` 全部 8 个代码块的拆分与补桩方案，以及 `E0335` 绕检后在 `jrt` 触发的具体故障码（如 `HANDLE_DESTROY_WITH_LIVE_GUARD` / `UAF` / `FENCE_ESCAPE`）；`## 待用户裁定项` 若为空写“无”。

## 1. 要做什么

1. 修改 `next/05`、`core/02 §3.5`、`next/08`（运行 `diag-sync`）与 `defect_ledger.md` §D `RISK-1`，补齐 `spec_corpus/E0348` 非白名单 `PlaceCall` 负例。
2. 完成 `next/05` 代码块拆分补桩，将其加入 `spec_audit.ts` `ZERO_DEBT_VOLUMES`，同步更新 `regression_catalog.md` §1 `E15` 计数。
3. 在 `s2_8_bypass_tests.ts` 追加 `E0335` 绕检运行期后果测试。
4. 在 `spec_gap_ledger.md` 将 `G-49`、`G-50`、`G-51` 状态改为“已修，待验收”（保持卷首成熟度仍为“候选”留 `S2.8-Z` 统一翻为“现行”）。

## 2. 不做什么

- 不改编译器语义检查代码；
- **暂不在本单翻转 `next/08` 中 `E0227`/`E0326`/`W0201` 等状态列或 `next/05` 卷首成熟度**（统一留 `S2.8-Z`）。

## 3. 完成标准

1. `cd compiler && node tools/spec_audit.ts` 退出码 `0`，且 `next/05` 在 `--json` 中 `D1=0, D2=0, D3=0, D3f=0, D5=0`。
2. 四个 `*-check` 全部通过；`cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致。
3. **撤回变异（导出副本上做，每刀必红）**：
   - **M1**：在 `next/05` 某负例块改错 `expect=` 码或恢复 `待用户裁定` 字样，确认 `spec_audit.ts` 返回非零退出码（`E15` 变红）；
   - **M2**：撤回 `s2_8_bypass_tests.ts` 中 `E0335` 绕检违例断言，确认 `E20` 变红。
4. `node tools/preflight.ts --task T-20261202-s2-8-2-next05-closeout --base origin/develop` 退出码 `0`；补齐任务日志与完成汇总（验收通过时由验收线将 `G-49`～`G-51` 标为“已验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-02）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：同意】交接单与计划写的“E0348_INVALID_LVALUE”和漏写 `?`，按“铁律 1（现行规范）> 更具体条文”裁断为笔误。规范、语料和台账统一写现名 E0348_TYPE_NOT_PROVABLE（码号 E0348 不变），示例统一写成带 `?` 的 `.name()?` 形式。G-50 改为“已修，待验收”时，要在台账同一格注明：拍板原文写的是 INVALID_LVALUE，按登记表现名落地，没有新增码、也没有改名。s2_8_promotion_plan.md 的拍板原文不改。
- 【确认项 2 答复：同意】段#6 拆出的反例 `checkout_bad` 标成 `expect=E0112,W0201`。依据是 next/09 的 @safe 行和 next/08 的 W0201 行：只有合法的 `@safe("…")` 才能消除 W0201，空标注本身报 E0112。spec_audit 的 expect 是严格集合比对，只写 E0112 会被判多出 W0201。同时把该块的行内注释改成同时说明“报 E0112，且 W0201 不被消除”，和 expect 保持一致。
- 【确认项 3 答复：同意】不把 E0335 加进 corpus.ts 的 MEMORY_CODES，E0335 的运行期后果由 s2_8_bypass_tests.ts 的专门场景覆盖。严格模式用 load() 现成的 RuntimeOptions.strict 参数切换，不在测试文件里新加任何模块级状态。
- 【确认项 4 答复：同意不改 call_sig.ts，但要登记】本单不碰 call_sig.ts:960/971 的报错文案。这份文案会和落地后的 core/02 §3.5 不一致（文案仍说“规范未规定…诊断码”），所以必须在 spec_gap_ledger.md 的 G-50 一格写明残留项和退役时机：下次触碰 call_sig.ts 时改成引用 core/02 §3.5。只写在任务日志里不够。
- 【core/02 §3.5 措辞边界】只把末尾的“待用户裁定”一句替换成 Q2=A 的正式条款：句柄上的 weak/is_borrowed，以及既不是句柄、也不是 Arena 的接收者，作位置调用前缀 `.name()?` 时报 E0348_TYPE_NOT_PROVABLE。设计卡括注里打算写进的 Arena 接收者分流码（“p.get()?.f = v 报 E0324、其余方法报 E0339、arena str 报 E0323”）不要写进规范。现行条文只写了“经 get() 的只读借用不形成可写位置报 E0106”和“经只读 arena T 调 get_mut() 报 E0324”，把 arenaPlaceCallType 的实现行为写成规范，超出了 Q2 的裁定范围。如果实测发现规范和编译器在 Arena `get()?` 前缀上不一致，在 spec_gap_ledger 登记新条目交用户裁定，本单不解决。“不带 ? 报 E0105”可以写成说明性括注，前提是注明出处是 next/00 的 LValue/PlaceCall 文法。
- 【卷首清理不要夸大】L12 的“回归前置条件”改写只写能核实的事实：① 附录 A 已拍板；② core/00 §6 与附录 B 第 8 条已关闭（core/00 附录 B 第 8 条已标 2026-10-25 关闭）。第 ③ 项“持证据回写定稿”写成“随 S2.8-Z 升格现行时收口”，不要说已经完成。L18“本次只改规范，不放开门禁”建议改成历史口吻（例如“当时只改规范；门禁已于 S2.2-1 放开，见上条”），不要整句删掉，这样 P-20 合入记录才完整。卷首成熟度仍写“候选”。
- 【探针补充】spec_audit 门禁之外，用 `node src/jenny.ts check` 对段#3 的三个 E0202 反例和段#7 的 `expect=E0704` 块各跑一次真实 CLI，确认只报期望的码（例如 escape 不再额外带出 W0201）。E0348-N27、N28 和 P5 的头部注释写明 `spec: core/02 §3.5（G-50，2026-12-02 拍板）`，不要再引用“待用户裁定”。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实现提交**：`7f8cc39a`（`feat(spec+compiler)`）；任务日志：[`docs/log/tasks/T-20261202-s2-8-2-next05-closeout.md`](../log/tasks/T-20261202-s2-8-2-next05-closeout.md)
- **核心产出**：
  1. 同批落地 `Q1=A`～`Q4=A`（`G-49`～`G-51`）：修订 `next/05`（§5.1/§4.1/§5.2/卷首及全部 10 处类 ① 旧标 + 2 处 `D1` 引用）、`core/02 §3.5`、`next/08` `E0348`（按核对补充 #1/#5 维持注册表唯一全名 `E0348_TYPE_NOT_PROVABLE` 与 `.name()?` 语法，不越界写 Arena 分流码），运行 `diag-sync` 幂等，刷新 `E0348-N25`/`N26` 并新增 `E0348-N27`/`N28`/`P5`；同步 `defect_ledger.md` §D `RISK-1` 为 `已修`。
  2. 完成 `next/05` 全部 8 段代码块拆分与补桩清零（段#3 拆 1 正例 + 3 独立 `expect=E0202`、段#6 拆 `checkout_ok` + `expect=E0112,W0201`、段#7 拆 `skip=m6` + `expect=E0704`、段#2 改 `text`、段#0/#1/#4/#5 正式化），将 `next/05` 纳入 `spec_audit.ts` `ZERO_DEBT_VOLUMES` 硬门禁并在 `spec_audit_tests.ts` 同步断言受控五维全 `0`。
  3. 在 `compiler/tests/runtime/s2_8_bypass_tests.ts` 追加 4 组 `E0335` 绕检运行期后果测试与近邻正例（通过 `RuntimeOptions.strict` 切换默认/严格双模式，验证 `HANDLE_DESTROY_WITH_LIVE_GUARD`、`[LEAK] hobj S`、`FAULT_DURING_TEARDOWN`、`[FENCE_ESCAPE]` 及弱柄正例返回值 `"42"`）；经实测评估不将 `E0335` 纳入 `corpus.ts` `MEMORY_CODES`。
  4. 更新 `spec_gap_ledger.md`（`G-49`～`G-51` 标“已修，待验收”并在 `G-50` 登记 `E0348_INVALID_LVALUE` 笔误纠偏与 `call_sig.ts:960/971` 文案残留退役时机；推进 `G-05`、`G-52`；按核对补充 #5 实测新登记 `G-53` Arena `p.get()?.f = v` `E0106` vs `E0324` 不一致交用户裁定）与 `regression_catalog.md` §1 基线。
- **提交态验证实测（`7f8cc39a` 导出副本）**：
  - 四个 `*-check` 全部零漂移；`spec_audit.ts` 退出码 `0`（全库 `204` 条，`next/05` `D1=0, D2=0, D3=0, D3f=0, D5=0`）；
  - `node tools/regress.ts` **45 / 45 全部通过**（`E12` 31、`E15` 204、`E16` 2896 / `run 2874/2874`、`E19` 0 错误、`E20` 164、`E23`/`E24` 健全性缺陷 `0/0`），`--catalog` **310 / 310 一致**；
  - `next/05` 全部 5 个 `expect=` 块经真实 CLI `node src/jenny.ts check` 复核精确匹配期望码；
  - 导出副本撤回变异 **M1a**（`expect=E0704` → `E0345`）、**M1b**（恢复 `待用户裁定`）与 **M2**（撤回 `E0335` `gc` 环泄漏源）均以退出码 `1` 变红。
- **未做边界**：不改编译器语义检查代码，暂不翻转 `next/05` 卷首成熟度与 `next/08` 诊断码状态列（留 `S2.8-Z` 统一执行）。

## 验收结论

- **结论：** 已验收
- **验收线**：claude-acceptance，2026-12-03；验收对象 `fb746cab`；报告 [`docs/tests/2026-12-02_s2_8_2_next05_closeout_acceptance.md`](../tests/2026-12-02_s2_8_2_next05_closeout_acceptance.md)
- **门禁**（主控事实块）：`regress --full --with-cli` 45/45；`--catalog` 一致；`impact_scan` 预测外变化 0；`E23`/`E24` 健全性缺陷 0/0。
- **撤回变异**：V1～V7 共 10 刀全部变红（`spec_audit` 期望码 / 零债门禁 / `spec_audit_tests` 双重锁定、`call_sig.ts` 两条 `E0348` 分支、`jrt` 严格模式故障 / 轻微事件 / `FENCE_ESCAPE`、检查器 `E0335` 发码）。
- **留出探针**：五维 21 条（[`2026-12-02_s2_8_2_next05_closeout_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_2_next05_closeout_probes/)），待验树与基线两侧 21/21 都符合规范；`next/05` 12 个 `jenny` 块经真实 CLI 复核，与围栏期望一致。
- **修法性质**：全部根本（规范回填追认现行行为、门禁纳管、语料与运行期用例锁定），无补丁或临时措施。
- **台账**：`G-49`、`G-50`、`G-51` 已追加“已验收（根本）”；`G-05` 追加 `S2.8-2` 阶段已验收。
- **告知**：`G-53`（Arena `p.get()?.f = v` 的 `E0324` / `E0106` 分歧）待用户裁定；`call_sig.ts` 文案与注释残留按 `G-50` 退役；`skip=m6` 块到 M6 放开时需补 `Session` 桩；`regression_catalog` `E16` 数字留波次出口刷新；`S2.8-4` 的 `RISK-1` 项已由本单完成。

## 复核结论

- **结论：** 已验收
- **复核对象**：`897a0ec5`（合并 develop `b81bb302` 后）；报告 [`docs/tests/2026-12-02_s2_8_2_next05_closeout_acceptance_rework.md`](../tests/2026-12-02_s2_8_2_next05_closeout_acceptance_rework.md)
- **合并解冲突**：只有 `regression_catalog.md` 的 `E15/E16/E20/E23/E24` 五行冲突，两单记录按并集保留，并补合并后实测（`E16` 2937 条、`E20` 167 通过等），与主控事实块一致。
- **门禁**：`regress --full --with-cli` 45/45；`--catalog` 一致；`impact_scan` 预测外变化 0；健全性缺陷 0/0。
- **复核实测**：五维留出探针 21/21 仍符合规范；撤回变异抽检 2 刀均变红；基准侧带入的 `jrt.ts`、`bounds.ts`、`call_sig.ts` 改动不涉及本单锁定的代码路径。
- **台账**：`G-49`、`G-50`、`G-51`、`G-05` 状态列追加复核记录。
