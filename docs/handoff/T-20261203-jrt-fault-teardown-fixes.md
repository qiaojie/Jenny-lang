# T-20261203-jrt-fault-teardown-fixes：根治 `D352`～`D358`（`jrt` 故障拆除与 GC 审计 7 条 🔴 Major）并退役 `T19`

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261203-wave3-red-major-cleanup`](../orchestrator/batches/B-20261203-wave3-red-major-cleanup/plan.md) 第 1 单，**带第 0 步（`step0_required: true`）**。
- **排期与防撞车边界：** 本单集中修复 `T-20261202-fuzz-gc-fault-ops`（`9c9524e9`）新算子在基线上检出的全部 7 条运行时/故障拆除 🔴 Major（`D352`～`D358`），并退役临时措施 `T19`（`run.ts` `checkFaultLeaks` 门控）。本单不触碰 `ownership_checker.ts` / `decl_check/` / 规范卷，与 `P-38` 提案评审 100% 零文件重叠；同批第 2 单（`D359`～`D362`）将在本单合入并全量默认开启 `checkFaultLeaks` 后接力执行。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261203-jrt-fault-teardown-fixes`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** 无规范变更（严格落实 [`core/04 §7.6`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`next/03 §4.2/§8.6`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 与 `D332` 已拍板口径）。
- **落地的提案：** 无。
- **台账：** 关闭 [`D352`](../ledger/compiler.md#d352)、[`D353`](../ledger/compiler.md#d353)、[`D354`](../ledger/compiler.md#d354)、[`D355`](../ledger/compiler.md#d355)、[`D356`](../ledger/compiler.md#d356)、[`D357`](../ledger/compiler.md#d357)、[`D358`](../ledger/compiler.md#d358) 共 7 条 🔴 Major，并**退役在用临时措施 `T19`**（删去全部 `// TEMP(T19)`）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **逐条复现与根因设计**：在当前基线导出副本上复现 `D352`～`D358` 全部 7 条（含 `fuzz.ts --gc-fault` 命中样本与 `E20` `NV-2`），并在任务日志中为以下 4 簇给出单一入口的根本设计方案（杜绝打补丁式各处 `try/catch`）：
   - **簇 A（`D352` 故障退栈期影子帧弹栈次序）**：核清 `gen.ts` 函数体 `try/finally` 的 `gcShadowPop` 与 `jrt.ts`/`run.ts` `unwindForFaultTeardown` 的真实执行时序，确保任意函数帧在异常退栈时，**本帧局部槽析构完成之后**才弹出该帧对应的影子帧（保证任意钩子内 `new gc` 安全点上，凡仍在 `rt.scopes` 存活的 `gc` 槽必被影子帧覆盖，零 `GC_AUDIT_MISSED_ROOT`）；
   - **簇 B（`D353` + `D355` + `D356` 析构期首次可恢复故障的完整性清理与 `inFlightOwners` 守恒）**：统一设计 `dropValue` / `dropDetachedCells` / 用户 `drop` 钩子在遇**首次可恢复故障**时的继续拆除协议（严格遵守 `core/04 §7.6` 17/D-3 与 `D332`：首次可恢复故障时继续完成宿主尚未析构字段的第 2 阶段合成析构、`Vec`/`SlotBuf` 脱离元素剩余清理与底层缓冲区 `freeRes` 释放，并保持 `inFlightOwners` 镜像登记直至每个 `gc` 字段完成 `gcRelease`；期间若遇**二次故障**则按 `D332` 立即升格 `FAULT_DURING_TEARDOWN` 中止）；
   - **簇 C（`D354` + `D358` 作用域 `stackbuf` 回滚与覆写冲突右值释放）**：让 `unwindForFaultTeardown` 与正常 `exit()` 共用同一作用域资源释放入口回收 `stackbuf`（含关联视图失效标记）；在 `write` / `lwrite` 检测到借用冲突或写前检查失败抛异常前，确保已求值的右值被正确 `discard`（或停放进 `rt.temps` 随退栈清理），消除 `NV-2` 与 `E0106-P9` 的故障后置泄漏；
   - **簇 D（`D357` `gc? fn` 可空方法 `.take()` 分派）**：核查 `jrt.ts` 中 `gc fn` / `gc? fn` 与 `gc? T` / `heap? T` 在 `.take()` 处的方法分派差异，统一接入可空位置 `.take()` 与 `next/03 §8.6` 第 8 条写检查点。
2. **`T19` 退役核查与 `E46` 更新计划**：确认全量删除 `Loaded.checkFaultLeaks` 门控与全部 `// TEMP(T19)` 后，现行 `E16`/`E18`/`E20`/`E23`/`E24`/`E27` 无任何既有合法用例误报故障后置泄漏，并列出 `compiler/tests/runtime/fuzz_ops_tests.ts`（`E46`）中随 `T19` 退役同步删除的 `FC-4e` 默认门控用例。`## 待用户裁定项` 若为空写“无”。

## 1. 必读

- 规范与台账：[`core/04 §7.6`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`next/03 §4.2 / §8.6`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)、[`compiler.md #d352`～`#d358`](../ledger/compiler.md#d352) 及文末 `T19` 条目、[`T-20261202-fuzz-gc-fault-ops` 返工复核报告](../tests/2026-12-03_fuzz_gc_fault_ops_acceptance_rework.md)。
- 源码与测试：`compiler/runtime/jrt.ts`、`compiler/runtime/gc_rt.ts`、`compiler/src/backend/js/gen.ts`、`compiler/src/backend/js/run.ts`、`compiler/tests/runtime/{jrt_tests,exec_tests,fuzz_ops_tests}.ts`。

## 2. 要做什么

1. **根本修复 `D352`～`D358` 全部 7 条 🔴 Major**：按第 0 步核准方案落地，保持正常路径析构序、黄金事件流（`S2.6`/`S2.7`）与 `K7` 16 条形式化轨迹 100% 守恒。
2. **正式退役 `T19`**：删除 `compiler/src/backend/js/run.ts` 中 `Loaded.checkFaultLeaks` 开关与全部 `// TEMP(T19)`，使 `runOneInner` 的故障后置泄漏守卫（`FC-4`：`leakedGuards` + `rt.leaks(mark)`）对全部运行路径默认生效；同步移除 `E46` 中仅测旧门控态的 `FC-4e` 用例（保留 `FC-4a`～`FC-4d`）并更新 `regression_catalog.md` `E46` 计数。
3. **补齐确定性回归测试**：在 `jrt_tests.ts` / `exec_tests.ts` 为 `D352`～`D358` 各增补至少 1 条确定性回归用例（每条断言非空故障码、零泄漏与零 GC 审计违例，且在修前基线上必红）。
4. **压力复测 `--gc-fault`**：用本批次 `fuzz_seeds.json` 分配的新种子跑 **3 × 3000 次** `node tools/fuzz.ts --gc-fault --n 3000 --seed <新种子> --show 0`，验证健全性缺陷 `0 / 0`、GC 审计缺陷 `0`、R5b `0`（若撞出范围外的新基线真缺陷，严格按 SOP 登记新台账并停下请示，不静默放过）。
5. **台账更新**：在 `docs/ledger/compiler.md` 将 `D352`～`D358` 推进为“已修，待验收线关闭”、`T19` 推进为“已退役，待验收线确认”，均只追加轨迹。

## 3. 不做什么

- 不改语言规范卷、四大真值源或生成物；
- 不碰 `ownership_checker.ts`、`decl_check/` 与 `D359`～`D362`、`D367`；
- 不改 `tools/orchestrator/gates.ts`（主控接入 `--gc-fault` 留待本单合入后单开手动小单）。

## 4. 完成标准

1. `git grep 'TEMP(T19)' compiler/` 为 **0 命中**；`npm run typecheck` 0 错误；四个 `*-check` 零漂移。
2. 干净导出副本上 `cd compiler && node tools/regress.ts` **46 / 46 通过**，`--catalog` 一致；`E20` `NV-2`、`E16` `E0106-P9`、`E18` `K7` 16/16 全绿。
3. 本批次新种子 `fuzz` 常规档、`--gc-audit=stress` 档与 **3×3000 `--gc-fault` 档** 均 `0` 健全性缺陷、`0` GC 审计缺陷、`0` R5b。
4. **撤回变异（导出副本上做，每刀必红）**：
   - **M1（`D352`）**：恢复 `gen.ts` 异常退出提前 `gcShadowPop`，确认 `D352` 回归用例触发 `GC_AUDIT_MISSED_ROOT` 变红；
   - **M2（`D353`/`D355`/`D356`）**：分别撤回 `inFlightOwners` 保持、容器 `buf` `finally` 释放、钩子异常后第 2 阶段合成析构，确认对应 `E18`/`E20` 用例变红；
   - **M3（`D354`/`D358`）**：分别撤回 `unwindForFaultTeardown` 释放 `stackbuf` 与覆写冲突释放右值，确认对应用例报 `[LEAK]` 变红；
   - **M4（`D357`）**：撤回 `gc fn` `.take()` 分派修复，确认 `D357` 回归用例报 `illtyped` 变红。
5. `node tools/preflight.ts --task T-20261203-jrt-fault-teardown-fixes --base origin/develop` 退出码 `0`；补齐任务日志与本单末尾 `## 完成情况汇总`。

## 验收线核查要点（给 `claude-acceptance`）

- 重点验证**二次故障升格边界（`D332` + `D356`）**：首次钩子抛可恢复故障后进入第 2 阶段合成析构期间，若第 2 个字段的钩子**再次**抛可恢复故障，必须立即升格 `FAULT_DURING_TEARDOWN` 中止（不得吞掉或无限循环）；
- 在合并工作树上跑独立新种子 `--gc-fault --n 3000`，确认 `D352`～`D358` 清零且 `T19` 彻底退役；
- 验收通过时将 `compiler.md` 中 `D352`～`D358` 更新为“已验收”、`T19` 更新为“已验收（退役）”。

## 第 0 步核对补充（claude-acceptance，2026-12-03）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【答复确认项 1】同意纳入。core/04 §7.6 末条明文规定：析构钩子内发生故障（不在拆除过程中）时，“钩子帧与其他帧一样展开”，宿主尚未析构的字段随后照常按合成析构第 2 阶段析构。台账 D353 的来源样本也包含 p03_ret_ensures.jn，所以钩子帧展开（invokeUserDropHook）和返回路径析构未交出返值（abortReturnOnFault）都属于 D352/D353 的同根触点，不涉及新语义。要求：生成代码里只在 emitReturnCode 加这一处 catch，并统一委托给 rt.abortReturnOnFault；emitFnExitUnwind 携带 ?/raise/requires else 错误值时的防漏也走同一个辅助函数，不另写 catch。
- 【答复确认项 2】同意 E46 按 20/20 → 19/19 下调。另须同步改写 regression_catalog.md E46 行的说明文字：删去“开启态 4 例 + T19 默认门控态 1 例”和“与 develop 未修缺陷 D352～D358 解耦”的表述，保留“固定种子 --gc-fault 回归项随后续 gates.ts 小单开闸”；fuzz_ops_tests.ts 文件头第 7 行的 T19 字样一并清除。
- 【补触点·FC-7】写前检查点清单漏了 Vec.insert：jrt.ts:5672 的 insertVec 先过 writeGate，再经 ownArg 接管 item，围栏或借用冲突时 item 会泄漏，与 push、slotPut、slotSet 同类。须把 insertVec 接入 discardValuesOnRecoverableFault，并在 D358 测试矩阵补一条 rcheck 下 xs.insert(0, own b) 的用例（断言 fault 且零泄漏）。实施时以 grep 全部 this.ownArg( 调用点（目前为 push、insertVec、stabilizeOwn、slotPut、slotSet）加写路径作为消费点全集来核对，不要靠手列清单。
- 【单一所有者不变量】holdRhs 停放到 rt.temps 的右值，同一时刻只能由一条清理路径负责：要么仍以 Loc 留在临时槽里，随退栈析构；要么已经 rt.take 取出，由 discardValuesOnRecoverableFault 析构，不能两条路径都跑。须补两条探针并断言零 DOUBLE_DROP、零泄漏：①右值仍在临时槽时左值下标越界（xs[99] = own b）；②take 之后 writeGate 失败（rcheck 下 xs[0] = own b）。
- 【影子帧乱序兜底】jrt.ts:4105 的 exit() 在 finally 里会用 lastIndexOf 把 top 从栈中间摘掉，即使 top 不在栈顶。新设计规定只在 scopes 栈顶等于 top 时弹出影子帧，因此 discardScopesAndTempsTo 必须对它丢弃的每个作用域按 LIFO 弹出（或标记）shadowFrame，并执行 stackMark0 的栈缓冲回收兜底。另须保证在可恢复故障路径上，exit() 永远不会遇到 top 不在栈顶的情况（该情况应由 invokeUserDropHook 先展开钩子帧来排除）。补一条探针：带 gc 槽的函数内抛 Violation 或 TypeConfusion，之后在同一个 ld 上再跑一次 runOne（gcAudit=stress），断言不出 gcShadowPop LIFO 内部断言，也不出 GC_AUDIT 违例。
- 【二次故障边界补维度】D356④ 已覆盖“第 2 阶段第 2 个字段钩子再故障”，还须补钩子帧展开期间的二次故障：钩子内的局部变量带有会抛故障的 drop 钩子，钩子本体抛首次可恢复故障后，展开钩子帧时该局部再次故障，断言立即升格 FAULT_DURING_TEARDOWN（报告中带原故障名），且宿主剩余字段的钩子没有执行。这也是交接单“验收线核查要点”第 1 条的同类边界。
- 【黄金事件流】slotbuf 析构改为委托 dropDetachedCells（会给 gc 元素新增 stack_temp 镜像复合根）、holdRhs 从只处理 PlaceCall 放宽到 t.path.length > 0（会新增临时槽），都可能改变正常路径的 golden 事件。G4 须单独跑 S2.6/S2.7 黄金事件比对和 K7 16/16，在任务日志逐项记录有无差异；凡出现差异，按交接单“正常路径析构序 100% 守恒”的要求，须停下说明原因，不得直接改写黄金基准。
- 【台账口径】T19 推进为“已退役，待验收线确认”时，须在轨迹里写明：退役条件中的“同步开启固定种子 --gc-fault 回归项”按交接单 §3 由后续 gates.ts 手动小单承接，本单未做。同时把基线检索口径更正为实测 19 行（run.ts 6、fuzz.ts 3、fuzz_ops_tests.ts 10）。
- 【撤回变异补刀】M3 外再补一刀：撤回 insertVec 的右值析构，确认对应用例报 [LEAK] 变红；M2 中撤回“钩子帧展开”（invokeUserDropHook 不展开钩子帧），确认 p03_ret_ensures 同构用例报 GC_AUDIT_MISSED_ROOT 变红。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收（注：常规档新种子 fuzz 命中范围外基线既有 🔴 Major `D371`，已登记台账并按 §2.4 呈报 `NEED_HUMAN` 请示放行进入独立验收）
- **核心提交：** `92b6235b`（第 0 步设计卡）、`41f66207`（四簇根治 `D352`～`D358` + 退役 `T19` + 回归用例与台账更新）、收尾文档提交（见任务日志）
- **完成内容（全部根本解决，零新增临时补丁）：**
  1. 根本修复 `D352`～`D358` 共 7 条 🔴 Major，并全部落实第 0 步核对补充的 9 条工程要求（含 `invokeUserDropHook` 钩子帧展开与二次故障升格、`abortReturnOnFault`/`unwindToWithHeld` 统一返回/错误传播清理、`insertVec` 全量 `ownArg` 写前清理、单一所有者不变量、非可恢复异常后 LIFO 弹影子帧与同 `ld` 复跑、`slotbuf` 原位续拆保黄金事件流 0 差异）；
  2. 正式退役 `T19`：删除 `run.ts` / `fuzz.ts` / `fuzz_ops_tests.ts` 全部 `checkFaultLeaks`、`// TEMP(T19)` 与 `FC-4e` 用例（`git grep -E 'TEMP\(T19\)|checkFaultLeaks' compiler/` 0 命中），更新 `regression_catalog.md` `E46` 为 `19 / 19`；
  3. 更新 `docs/ledger/compiler.md`：`D352`～`D358` 推进为“已修，待验收线关闭”，`T19` 推进为“已退役，待验收线确认”（注明 `gates.ts` 后续承接固定种子 `--gc-fault` 回归项），登记常规档新种子撞出的基线既有 🔴 Major **`D371`** 并追加既有 `D334` 观察记录；登记批次种子文件 `docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json`（`675988000`～`675988004`）。
- **实测验证（导出副本 `41f66207`）：**
  - `npm run typecheck` 0 错误；4 × `*-check` 0 漂移；`patch_census` `R -2`（其余零增）；
  - `cd compiler && node tools/regress.ts` **46 / 46 PASS**（`E16` 2978/2978 含 `E0106-P9`、`E18` 141 含 `K7` 16/16、`E20` 184 含 `NV-2` / `D332` / 黄金 `01`～`04` 零差异、`E23`/`E24` 0/0、`E27` 1206/1206、`E43` 0 违例、`E46` 19/19），`--catalog` **310 / 310 一致**；
  - 3 × 3000 `--gc-fault`（种子 `675988002`、`675988003`、`675988004`）全部 **EXIT 0**：健全性缺陷 **0 / 0**、GC 审计缺陷 **0**、R5b **0**；
  - 常规档 `675988000` 检出基线既有 🔴 Major `D371`（`ownership_checker.ts`，基准 `6b248469` 1:1 复现），`--gc-audit=stress` `675988001` 命中既开放 🟡 Minor `D334`（基准 `6b248469` 1:1 复现）；
  - 导出副本 9 刀撤回变异（`M1`、`M2a`～`M2d`、`M3a`～`M3c`、`M4`）**9 / 9 全部必红被杀**。
- **详细记录：** [任务日志](../log/tasks/T-20261203-jrt-fault-teardown-fixes.md)

---

## 人工决策记录（Q1：已完成 D352～D358 全部 7 条 🔴 Major 的四簇单一入口根本修复（并全部落实第 0 步核对补充 9 条）

- **选择：** A（确认 D371 与 D334 为范围外基线既有缺陷，D371 另案高优排期，本单直接放行进入独立验收（推荐））；动作：resume（→ ACCEPTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-04 00:54:02 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md`

## 验收结论

- **结论：** 已验收
- **验收线 / 日期：** claude-acceptance，2026-12-04；验收对象 `386adafd`（已合并基准 `develop` `50757e0e`）
- **报告：** [`2026-12-03_jrt_fault_teardown_fixes_acceptance.md`](../tests/2026-12-03_jrt_fault_teardown_fixes_acceptance.md)
- **要点：**
  - `D352`～`D358` 全部根本修复，`T19` 已退役；
  - 主控实测 `regress --full --with-cli` 46/46、`--catalog` 一致、`impact_scan` 预测外变化 0、新种子 fuzz `675988005` 健全性缺陷 0/0、审计缺陷 0；
  - 验收线撤回变异 14 刀，12 刀变红，2 刀未红已查明原因（冗余防线 / 只能经 `D372` 路径到达）；
  - 五维留出探针 `H01`～`H06` 在待验树上全部符合预期；
  - 二次故障升格边界（第 2 阶段字段与钩子帧展开期两种）已核实。
- **台账：** `D352`～`D358` 追加“已验收（根本）”，`T19` 追加“已验收（退役）”；新登记基线既有 🔴 Major **`D372`**（非 `gc` 宿主位置上的 `gc? T` / `gc? fn` `.take()` 报 `illtyped`，与本单根因独立，留后续排期）。
