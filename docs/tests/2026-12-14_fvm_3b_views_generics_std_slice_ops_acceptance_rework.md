# 返工复核报告：`T-20261214-fvm-3b-views-generics-std-slice-ops`（`FVM-3b`）

- **复核方**：`claude-acceptance`（独立验收线）
- **日期**：2026-12-14
- **复核对象提交**：`c507d6f0`（相对 merge-base `062f1be4`）；验收 worktree 起点 `24685b20`
- **首轮报告**：[`2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance.md`](./2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance.md)（退回返工：非零父偏移与 BitVec `start + count` 求和漏测）
- **留出探针与脚本**：[`2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/`](./2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/README.md)（沿用首轮，本轮未新增格）
- **结论**：**已验收**

## 一句话结论

返工只补了测试（`compiler/tests/fv/z3_soundness_tests.ts` +252 行，`compiler/src/fv/**` 相对首轮验收提交 `d5dc1c65` 零改动）。新增的“非零父偏移成对锁”和“BitVec 档 `start + count` 数学求和锁”在 64/32 位下都能击杀首轮漏掉的 5 刀撤回变异；复跑首轮已被击杀的 3 刀也仍被击杀。实现首轮已核对正确，本轮套件和 40 格留出探针在合并新基准后仍全绿。

## 1. 门禁实测

| 项目 | 结果 | 来源 |
| :--- | :--- | :--- |
| `regress --only E8,E19,E37,E38,E43` | ✅ 5/5（E8 38 个自检用例；E19 tsc 0 错误；E37 9/9；E38 5 个探针在阈值内；E43 扫描 158 文件、0 处违规） | 主控事实块 |
| `regress --catalog` | ✅ 一致 | 主控事实块 |
| `patch_census` | 合计 `108 / 45 / 7 / 214 / 171 / 39 / 13`（与首轮相同，返工只改测试） | 主控事实块 |
| `impact_scan` | 可比文件 6107 个，预测外变化 0 处 | 主控事实块 |
| 新种子 `fuzz` | 种子 `1049648001`，退出码 0，健全性缺陷 0 / 0，GC 审计 0，R5b 0 | 主控事实块 |
| `fuzz --gc-fault` / `formal_check` | 未跑（未触及触发路径） | 主控事实块 |
| `cd compiler && node tests/fv/run_tests.ts`（Z3 `5.4.1`） | 纯 Node **19/19**；Z3 **59/59**（首轮 57 + 新增 2）；非线性乘除 5 目标（证毕 4、证伪 1、unknown 0） | 复核线实跑（`24685b20`） |
| `std.slice.ops` 副本逐函数（本机实测） | 64 位：`chunks_mut` 16ms、`reverse` 10ms、`rotate_left` 9ms、`rotate_right` 10ms、`split_at` 7ms、`split_first_mut` 7ms；32 位：20 / 10 / 10 / 9 / 8 / 7ms，全部证毕 | 复核线实跑 |
| 留出探针 `H01`～`H32` | **40/40** 符合预期 | 复核线实跑（合并新基准后复测） |

实施方返工汇总报的 19/19 + 59/59、5 刀全杀与本轮实测一致。

## 2. 撤回变异复测（`mutate.py`，`/tmp` 临时副本，测完已删）

| 刀 | 撤回内容 | 首轮套件 | 本轮套件 | 击杀用例 |
| :-: | :--- | :--- | :--- | :--- |
| V1 | `lowerViewSliceOp` 父偏移累加 | 全绿（漏测） | ✅ 击杀（Z3 58/59） | 非零父偏移成对锁 |
| V4 | `start + count` 去 `mathOnly`（BitVec 回绕） | 全绿（漏测） | ✅ 击杀 | BitVec 档 `start+count` 数学求和溢出锁 |
| V7 | `lowerIndexExpr` 读偏移 | 全绿（漏测） | ✅ 击杀 | 非零父偏移成对锁 |
| V8 | `lowerViewSplitAtMut` 尾偏移 | 全绿（漏测） | ✅ 击杀 | 非零父偏移成对锁 |
| V9 | `lowerViewSwap` 偏移 | 全绿（漏测） | ✅ 击杀 | 非零父偏移成对锁 |
| V2 | 跨根合并失败关闭（回归复测） | 击杀 | ✅ 击杀（单元 18/19） | FC 失败关闭矩阵 |
| V5 | 默认模式 `mut []T` havoc（回归复测） | 击杀 | ✅ 击杀 | `x15/S3` 锁 |
| V6 | F1 `d0` 采样位置（回归复测） | 击杀 | ✅ 击杀 | 单元 F1 锁 + `cs03` |

新锁的写法：非零父偏移锁在 64/32 位下对每个形态成对断言，正确落点 `verified`、错误落点 `falsified` 且有 `fn_ensures` 证伪；BitVec 锁额外断言 `encoding === "bitvec"`，确认测的确实是 BitVec 档，没有退回 Int 档被误判通过。V1/V7/V8/V9 由同一个测试函数击杀，但各形态在该测试里分别成对断言，撤回任一处都会变红（已逐刀实测）。

## 3. 修法性质

与首轮判定相同：7 项交付全部为**根本**解决；本轮只增测试锁，没有改实现、没有临时措施、没有新 `TEMP(` 标记。

## 4. 收尾

- **台账**：交接单写明本单不开、不关台账条目；本轮未发现需新登记的范围外缺陷。
- **提案**：`P-41` 只由本单部分落地（`FVM-3b` 一个切片），已在提案卷首最新状态行和提案总表 `P-41` 行末追加“本单部分已验收（报告 2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md）”。
- **待办**：`docs/plan/todo.md` 中没有本单对应的 `- [ ]` 待办行，未改。

## 需留意事项（告知）

1. **跨模块调用仍一律失败关闭**（`H16`/`H17`）：基线既有，`FVM-3a` 已告知；设计 MVP 能力表含跨模块纯函数调用，需在后续切片排期。
2. **`@trusted` 回调保守 havoc**：`mut []T` 变量经只读 `fn([]T)` 形参传入时仍 havoc 整根，属安全侧不完备。
3. **门禁覆盖面**：本批 `regress --only` 不跑 `fv` 的 Z3 套件（`E51`/`E52` 留待 `FVM-4`），本报告的 `run_tests.ts`、探针与变异都是复核线手动实跑；`FVM-4` 接入常驻门禁前，`fv` 改动须继续手动实跑。
4. **`P-42` 差分**（首轮）：64/32 位共 10064 例与独立 BigInt 参考实现全部一致，本轮实现未改，不重跑。

## 流程摩擦

无。
