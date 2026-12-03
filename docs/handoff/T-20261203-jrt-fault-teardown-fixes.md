# T-20261203-jrt-fault-teardown-fixes：根治 `D352`～`D358`（`jrt` 故障拆除与 GC 审计 7 条 🔴 Major）并退役 `T19`

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261203-wave3-red-major-cleanup`](../orchestrator/batches/B-20261203-wave3-red-major-cleanup/plan.md) 第 1 单，**带第 0 步（`step0_required: true`）**。
- **排期与防撞车边界：** 本单集中修复 `T-20261202-fuzz-gc-fault-ops`（`9c9524e9`）新算子在基线上检出的全部 7 条运行时/故障拆除 🔴 Major（`D352`～`D358`），并退役临时措施 `T19`（`run.ts` `checkFaultLeaks` 门控）。本单不触碰 `ownership_checker.ts` / `decl_check/` / 规范卷，与 `P-38` 提案评审 100% 零文件重叠；同批第 2 单（`D359`～`D362`）将在本单合入并全量默认开启 `checkFaultLeaks` 后接力执行。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261203-jrt-fault-teardown-fixes`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** 无规范变更（严格落实 [`core/04 §7.6`](../design/specs/core/04_errors_and_effects.md)、[`next/03 §4.2/§8.6`](../design/specs/next/03_gc_and_managed_heap.md) 与 `D332` 已拍板口径）。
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

- 规范与台账：[`core/04 §7.6`](../design/specs/core/04_errors_and_effects.md)、[`next/03 §4.2 / §8.6`](../design/specs/next/03_gc_and_managed_heap.md)、[`compiler.md #d352`～`#d358`](../ledger/compiler.md#d352) 及文末 `T19` 条目、[`T-20261202-fuzz-gc-fault-ops` 返工复核报告](../tests/2026-12-03_fuzz_gc_fault_ops_acceptance_rework.md)。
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
