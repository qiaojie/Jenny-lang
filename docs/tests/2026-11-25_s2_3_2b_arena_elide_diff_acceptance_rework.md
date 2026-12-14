# S2.3-2b 复核报告：Arena 后端检查消除开关与差分对抗测试（返工第 1 轮）

- **任务：** `T-20261125-s2-3-2b-arena-elide-diff`（批次 `B-20261125-s2-3-2-arena-jrt` 第 2 单）
- **验收线：** `claude-acceptance`，2026-11-25（编排模式 `ACCEPTING`，复核轮）
- **验收对象：** `fac88d1f`（merge-base `6e0b9fd8`，改动 75 个文件；相对上轮 `8dff6eb9` 的代码增量是 `compiler/src/backend/js/arena_elide.ts` 与 `compiler/tools/arena_elide_diff.ts`）
- **上轮报告：** [`2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md`](./2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md)（退回原因：`FC2-8` 控制流防线漏测、E41 用例过不了 `check`）
- **留出探针：** [`2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/README.md)（沿用首轮，追加复核轮结果一节）
- **结论：** **已验收**

---

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 通过 41 / 41（`E18` 94 passed、`E19` tsc 0 错误、`E20` 90 passed、`E23` / `E24` 健全性缺陷 0 / 0、`E27`～`E29` 异常 0、`E37` 15 项一致、`E16x` 2088 条 × 5 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census`（合计行） | `51 / 21 / 6 / 301（-1）/ 106 / 38 / 9`（与首轮相同，返工没有新增补丁标记） |
| `impact_scan` | 可比文件 4777 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `437641001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |
| `E41` | 73 例（对抗 51：`check` 过检 50 / 例外 1；语料正例 22）分歧 0；访问点 139；消除 ① 30 / ② 12；站点碰撞 0；`E-M1` 抓 8、`E-M2` 抓 16、`E-M3` 抓 13、`E-M4` 抓 4；CLI 开关通过 |

实施方在交接单“完成情况汇总（返工）”里报的 `E41` 数字（73 例、① 30 / ② 12、`E-M1`～`E-M4` 8 / 16 / 13 / 4、碰撞 0）、`E18` 94、`E20` 90、41 / 41、`patch_census` `R -1` 与主控事实一致。实施方报的 `--catalog` “309 / 309”与 `docs_audit` 0、`preflight` 0 不在主控事实块中，未单独复核（主控 `--catalog` 结论为“一致”）。

## 2. 返工改动审阅与修法性质

| 必改项（上轮 §7） | 返工做法 | 核对 | 性质 |
| :-- | :-- | :-- | :-: |
| 1. `FC2-8` 控制流防线锁进 `E41` | 新增 `fc2_8_while_loop_kill`、`fc2_8_for_loop_kill`、`fc2_8_if_merge_kill`、`fc2_8_inner_block_arena_drop` 四条，`expectOff` 断言 `ARENA_STALE_ACCESS`；新增变异 `ignore_cf_merge_and_loop_clear`（`E-M4`）纳入自验 | `arena_elide.ts` 的改动只在 `WhileStmt`、`walkForStmt`、`IfExpr` 三处加上 `mutant === "ignore_cf_merge_and_loop_clear"` 判断；`mutant` 默认 `none` 时三处仍是原先的“先清空、循环体从空集起算、汇合后清空”，真实判定逻辑没变 | 测试补锁 |
| 2. `E41` 用例过 `check` | 内联与跨模块用例补齐类型标注、去掉对无资源值的 `drop`；新增 `verifyCheckGate` + 例外表 `CHECK_EXEMPTIONS`（只有 `t12b_base_default_same`，理由是 `D267`），断言非例外用例 `check` 零错误、例外表里没有已经过检的过期条目、也没有不存在的用例 ID | 门禁覆盖 `GROUP_A_INLINE`、`GROUP_B_DROP_HOOK`、`GROUP_C_ELISION_AND_INTERACTION`、`GROUP_D_E2E` 与 `GROUP_A_CROSS_MOD` 全部用例；其余 `t12b_*` 变体把回调里的 `?` 改写成 `@safe` 直写，仍是“回调写同一对象”的形态 | 测试补锁 |

首轮判定的实现部分（判定器、`arena_rt.ts` B1-A 微调、四层开关透传）这次没有改动，修法性质维持**根本**。

## 3. 撤回变异复测（验收线自做，`/tmp` 临时副本，每刀只动一处）

| 刀 | 撤回内容（改真实路径，不经变异开关） | 上轮 `E41` | 本轮 `E41` |
| :-: | :-- | :-- | :-- |
| MB | `WhileStmt` 循环头不清空，条件与循环体继承前导证明 | 绿 | **红**（退出码 1）：`fc2_8_while_loop_kill` `fault(ARENA_STALE_ACCESS)` vs `violation(UAF)` |
| ME | `walkForStmt` 循环头不清空，循环体继承前导证明 | 绿 | **红**：`fc2_8_for_loop_kill`，同上 |
| MD | `IfExpr` 分支汇合不清空 | 绿 | **红**：`fc2_8_if_merge_kill`、`fc2_8_inner_block_arena_drop`，同上 |
| MF | 从 `CHECK_EXEMPTIONS` 删掉 `t12b_base_default_same` | — | **红**：“不在 CHECK_EXEMPTIONS 内，但 check 未通过……`TyCoverageError`” |

另外，验收线按 `id … source:` 自行抽出 46 段内联源码，逐段跑 `jenny check`：45 段零错误；唯一失败的是 `t12b_base_default_same`（`TyCoverageError`，即 `D267`），与例外表一致。

## 4. 留出探针复跑

首轮 29 个单文件探针 + 7 条 `well_typed` 复核版，在 `fac88d1f` 真实判定器下 **36 / 36 开 / 关一致**；`xmod` 4 个入口（`x1_same_name_drop` 的 `run` / `run2`、`x2_paired_drop_hook` 的 `run` / `run2`）经 CLI 开 / 关结果相同。各变异判定器下本目录探针抓到的分歧数：`E-M1` 8、`E-M2` 2、`E-M3` 11、`E-M4` 4（`h07`、`h19`、`h21`、`h30`）。五维覆盖见首轮报告 §3，复核轮未新增维度。

## 5. 健全性与台账

- **本单健全性缺陷：0。** 主控 `fuzz` 0 / 0；`E23`、`E24`、`E27`～`E29` 全绿；留出探针全部一致。
- **台账：** 交接单没有点名要关闭的台账条目，本轮不追加“已验收”。上轮登记的 `D267`、`D268` 仍开放（基线既有、与本单无关，不重复计入）；`docs/ledger/compiler.md` 相对基线只多出这两行，没有改写或删除既有内容。
- **提案收尾：** P-35 由本单落地第 2 步第 2 条的 `jrt` 一侧，已在卷首 `S2.3-2b` 状态行和提案总表 P-35 一行的状态栏末尾追加“已验收（报告 2026-11-25_s2_3_2b_arena_elide_diff_acceptance_rework.md）”，正文未动。

## 6. 结论

**已验收**（`PASS_WITH_NOTES`）。上轮两项必改都已完成并经撤回变异证实有效，实现部分未变、未发现健全性缺陷。

## 需留意事项（告知）

1. `D267`（闭包体 `expr?` 语句让检查器 `TyCoverageError` 崩溃）、`D268`（用户自定义 `fn assert` 被 `jrt` 静默替换为内建断言，规范未写 `assert` 是否保留）仍开放，待排期 / 裁定。`E41` 的 `t12b_base_default_same` 因 `D267` 列在 `CHECK_EXEMPTIONS`，`D267` 修好后例外表守卫会报“过期例外”，需要同步移出。
2. `elideBorrow: true` 跳过 `checkBorrowCap`，调小 `arenaBorrowCap` 时开 / 关消除对借用计数溢出故障的表现会不同；这是 `next/04 §4.5` 允许的 KR 消除差异，`E41` 只在默认上限下运行。
3. 补齐标注后，`E41` 实测消除率从首轮的 ① 31 / ② 11（131 个访问点）变为 ① 30 / ② 12（139 个访问点），都是实测值，不设门槛。

## 流程摩擦

无（首轮已报过“差分用例没要求先过 `check`”，不重复上报）。
