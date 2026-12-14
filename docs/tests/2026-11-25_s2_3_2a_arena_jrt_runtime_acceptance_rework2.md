# `S2.3-2a` Arena `jrt` 运行期语义——第 2 次返工复核验收报告

- **任务：** [`T-20261125-s2-3-2a-arena-jrt-runtime`](../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)（批次 `B-20261125-s2-3-2-arena-jrt` 第 1 单）
- **验收线：** `claude-acceptance`，2026-11-25
- **验收对象：** `f8930893`（相对 merge-base `c64d0033`，改动 95 个文件）；导出副本 `/tmp/jenny_orch_export_9P2nYe`，基线副本 `/tmp/jenny_orch_export_uOuhub`
- **前序报告：** [`2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md`](./2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md)（对 `1cfce95a` 做了整单验收，因 V6 / V7 漏测与提案总表状态被改写退回）
- **本轮性质：** 用户 Q3 选 A（“按验收三项补锁”）后的复核。主控实测：相对 `1cfce95a`，编译器源码与 `library/` **零改动**，改的是 `exec_tests.ts`、提案总表、回归清单与文档。按前序报告 §9 的约定，本轮只核三项返工与门禁，另把前序留出探针在新提交上整套重跑一遍做回归核对。
- **结论：** **已验收**

---

## 1. 门禁实测（主控事实块，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 51 / F 21 / T 6 / R 295（+13）/ W 104 / K 38（+2）/ G 9`（与前一轮相同，增量说明见前序报告 §1） |
| `impact_scan` | 可比文件 4605 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `20280025`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |

验收线补测（`/tmp` 临时副本）：`exec_tests.ts` **90 passed**（较前一轮多 1 组，即新增补锁组）、`jrt_tests.ts` **91 passed**——与实施方所报一致。

## 2. 三项返工核对

| 项 | 要求 | 核对 | 结论 |
| :-: | :-- | :-- | :-- |
| 1 | 补锁复制位界线（V6） | `exec_tests.ts` 新增测试“Arena 返工补锁 V6…与 V7…”（程序 `p35_v6_v7_lock.jn`），V6 五格：`@safe val v = *p`、`return *p`、`Wrap { n: p.get()? }`、`o ?? p.get()?`、`@safe val elem = s[0]` 之后同对象写成功，断言精确返回值 15 / 48 / 26 / 37 / 94。验收线把这段程序抽出来跑 `jenny check --allow-vnext`：**零诊断**（是合法程序，不是靠 `--unchecked` 才能跑） | ✅ |
| 2 | 补锁调用级守卫调用返回即释放（V7），改正 P3 注释 | 同一测试 V7 四格：`p.score() + p.bump()`、`rd(*p) + inc(mut p.kind)`、`(*p).score() + (*p).bump()`、`p.get()?.score() + p.bump()`，断言 32 / 1211 / 32 / 32；P3 注释已改为“先后调用只读与可写方法（真正同语句调用级立即释放由下方 V7 独立用例锁定）”，与用例一致 | ✅ |
| 3 | 恢复提案总表 P-35 状态栏，只追加 | `proposal/README.md` P-35 状态栏已逐字恢复原文（含“→ **已验收（报告 2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md）**”），本单状态接在末尾 | ✅ |

## 3. 撤回变异复验（验收线独立执行）

在 `/tmp/acc2b/mut`（导出副本复制品，带 `library/`，补链 `node_modules`）上每刀只动一处，跑 `exec_tests.ts`，测完还原并核对与导出副本逐字节一致，最后删除临时目录。

| 刀 | 改动 | 前一轮 | 本轮实测 |
| :-: | :-- | :-- | :-- |
| V6 | `gen.ts` `UnaryExpr("*")`：`@safe` 复制位 `*p` 改发 `borrow_read_obj` | 全绿（漏测） | **退出码 1**，`RUNTIME_BORROW_VIOLATION @p35_v6_v7_lock.jn:25:3`（`v6_safe_copy_then_write` 的写） ✅ |
| V7 | `jrt.ts` `dropTempCell` 置空（调用级守卫拖到语句末释放） | 全绿（漏测） | **退出码 1**，`RUNTIME_BORROW_VIOLATION @p35_v6_v7_lock.jn:75:28`（V7 同语句可写调用） ✅ |
| V5 | `arena_rt.ts` `read_copy` 在 `@safe` 轨残留 `active_reads` | 全绿 | **退出码 1**，`RUNTIME_BORROW_VIOLATION @p35_v6_v7_lock.jn:25:3` ✅（与 V6 同一机制，一并锁住） |

## 4. 留出探针回归

前序探针目录 [`2026-11-25_s2_3_2a_arena_jrt_runtime_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/README.md) 在 `f8930893` 上整套重跑：运行期 67 格（含 `RT_OPTS` 测试钩子 2 格）的结果种类、返回值与故障码，与前一轮 `results_current.txt` **逐格一致**（比对时去掉了随运行顺序变化的 `gen` / 块号 / 点位）；`D260` 检查器 9 格结论不变（5 种 `null` 进类型集写法报 `E0345`，3 个正例零诊断，坏候选整数字面量仍报）。

## 5. 修法性质

与前序报告 §6 相同（本轮编译器零改动）：中立层分类器下沉、`arena_rt.ts` 运行期本体、`ArenaEmitter` 单一出口、`gen.ts` 纯 `.jni` 方法不可执行桩、`D260` 均为**根本**；`BumpArena.new` 负 `cap` 的 `TEMP(T14)` 为已登记的**临时措施**。本轮新增内容只是测试与文档，不涉及修法。

## 6. 用户决策落实

- **Q1（A）：** 前序报告 §2 已逐项核对（`G-35`、不改 `spec_corpus.ts`、`G-37` + `T14` 不写锁定语料），本轮无变化 ✅
- **Q2（A）：** `D260` 根本修复，留出 9 格与主控新种子 `20280025` 0/0 ✅
- **Q3（A）：** 三项补锁已按验收要求完成，见 §2、§3 ✅

## 7. 台账与提案状态收尾（本轮由验收线追加）

- `docs/ledger/compiler.md`：
  - `D260` 状态列末尾追加“ → **已验收（根本，报告 2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md）**”；
  - `T14` 状态列末尾追加“ → **已验收（临时措施，报告 2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md）**”（临时措施本身验收通过，仍在用，随 `G-37` 裁定退役）；
  - `D259` 是本单登记的检查器偏严项，本单不修，**保持开放**，不追加。
- `docs/ledger/spec_gap_ledger.md`：`G-35`（待落地）、`G-36`（待落地）、`G-37`（待裁定）都不是本单关闭的项，不追加。
- 提案 P-35：卷首最新一条“> **状态**”行（第 2 步前半 `S2.3-2a`）与提案总表 P-35 状态栏末尾各追加“ → **已验收（报告 2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md）**”。

## 8. 结论

**已验收。** 运行期语义、`D260` 修复与前一轮相同且合格；前一轮指出的两处漏测已补上能区分对错的格，撤回后精准变红；提案总表状态已恢复。健全性缺陷 0。

## 需留意事项（告知）

1. `D259`（检查器对 `var r = p.get()?` 偏严挂域锁报 `E0202`）仍开放，待用户排期。
2. `G-35`（`runtime/03 §1` 落后于 next/04）、`G-36`（next/04 §6.6 措辞残留）待落地，`G-37`（`BumpArena.new` 负 `cap` 未定义）待用户裁定；`T14` 随 `G-37` 退役。
3. 前序报告 §8 的两项检查器偏严观察（`p.get_mut()?.bump()` 报 `E0106`、`arena` 胖指针 `is null` 报 `E0345`，基线相同、规范未明写）仍未定性、未登记，建议第 2 单或 `S2.3-3` 扩格时一并确认。
4. `E0329-P5` 仍 `exec: skip`（纯 `.jni` 无实现体），跨包 + 别名 + `@safe` 这一维的运行期覆盖目前只在验收线留出探针 H2 / H3 里，未进回归门禁。

## 流程摩擦

无（前一轮已报的“事实块缺单测分项数”“临时副本须带 `library/`”本轮仍存在，按约定不重复上报）。
