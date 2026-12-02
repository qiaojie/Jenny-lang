# T-20261202-s2-8-4-next03-sync-closeout：`S2.8` 第 4 片 —— `next/03` 同步单线程主体文书闭环、全四卷 `G-05` 清零与 `E0208`/`E0213`/`E0215` 绕检验证

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261202-s2-8-prep`](../orchestrator/batches/B-20261202-s2-8-prep/plan.md) 第 4 单（本批收官单），依赖 [`T-20261202-s2-8-3-next04-cross-sync`](./T-20261202-s2-8-3-next04-cross-sync.md)，**带第 0 步（`step0_required: true`）**。
- **所属计划：** [`s2_8_promotion_plan.md`](../plan/s2_8_promotion_plan.md) §2.4、§3.2 `S2.8-4`。
- **分支和起点：** 编排器从合入第 3 单后的基准创建 `orch/T-20261202-s2-8-4-next03-sync-closeout`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** C 级同步主体文书闭环与绕检测试补齐（`next/03` 成熟度仍为“候选”，但更新为“候选（同步单线程主体已于 Wave 2 闭环验收，完整升格留 v0.4）”）。
- **落地的提案：** 无。
- **台账：** 收口关闭 [`G-05`](../ledger/spec_gap_ledger.md)（目标四卷 `next/07`、`05`、`04`、`03` 示例代码块 `D3/D3f` 全部归零并由 `ZERO_DEBT_VOLUMES` 锁死）。

## 用户已定

1. **`next/03` 同步单线程主体 6 处滞后清理**：
   - 更新 [`docs/design/specs/README.md`](../design/specs/README.md) §2 `next/03` 行（~L53）：去掉早已废止的“对象头 `root_rc`、写屏障 / 推演结论‘不通过’”，准确描述为“统一 RC + 影子帧/复合根后备追踪、隐式守卫 `KA`/`KB`、两遍清扫与 `gc_policy`；候选（同步单线程主体已完成，完整升格留 `v0.4`）”；
   - 在 [`next/03_gc_and_managed_heap.md`](../design/specs/next/03_gc_and_managed_heap.md) 清理 L170（§3 验证状态 `【待 dry-run 裁定】`，已由 `W2-4` 关闭）、L348（§5 验证状态 `【待 dry-run 裁定】`，已由 `Q5` 关闭）、附录 B #13–#14（补齐行内已关闭注记）、§10 场景 4（修正 `gc dyn` retain 措辞）及卷首状态说明；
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
