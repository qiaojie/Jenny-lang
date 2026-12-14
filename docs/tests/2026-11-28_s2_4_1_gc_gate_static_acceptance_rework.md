# S2.4-1 放开 `gc` 族门禁、定型与静态规则——返工复核报告

- **任务**：`T-20261128-s2-4-1-gc-gate-static`（批次 `B-20261128-s2-4-1-gc-gate-static`）
- **交接单**：[`docs/handoff/T-20261128-s2-4-1-gc-gate-static.md`](../handoff/T-20261128-s2-4-1-gc-gate-static.md)；任务日志：[`docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md`](../log/tasks/T-20261128-s2-4-1-gc-gate-static.md)
- **首轮报告**：[`2026-11-28_s2_4_1_gc_gate_static_acceptance.md`](./2026-11-28_s2_4_1_gc_gate_static_acceptance.md)（退回返工，必改清单 R1～R4）
- **验收线**：`claude-acceptance`，2026-11-28
- **验收对象**：`261e110d`（已合入 `origin/develop` `1b2269c1`，合并提交 `8775b838`；`3427dd46` 只追加了 fuzz 种子登记）；基线对照：merge-base `1b2269c1` 只读导出副本
- **结论**：**已验收**（首轮 R1～R4 全部落实，撤回变异 4/4 被抓红；用户决策 Q3 要求的补记已落实；编译器实现与首轮验收对象逐字节一致，首轮 `gc` 主体结论继续有效）

---

## 1. 合并解冲突清单

本轮验收前由验收线以唯一一笔 Merge commit `8775b838` 合入最新基准 `1b2269c1`。四个冲突文件都是双方各自追加或撞号，没有规范或代码语义冲突。

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `compiler/tests/spec_corpus/E0305/E0305-N40.jn` | add/add 撞号：基准 `T-20261128-next00-matrix-sync` 新增 `E0305-N40`（`G-45`，`AliasArena1<ViewS>`），本单也新增了 `E0305-N40`（`type Opt<T> = T?` 代入 `gc(weak) S`） | 按“撞号保留基准、本单顺延”：基准文件原样保留；本单用例改为 `E0305-N41`（只改 `// case:` 头）。本单文档没有引用旧编号 |
| `docs/ledger/spec_gap_ledger.md` | 表格行相邻改动：本单在 `G-43`、`G-44` 状态列追加“已回填并实现，待独立验收”，基准在 `G-45` 状态列追加“已验收” | 三方比对：`G-43` / `G-44` 只有本单改、`G-45` 只有基准改，各取改动方 |
| `docs/ledger/compiler.md` | `D126` 状态轨迹同一位置双方各自追加：基准两条（① 已回填、① 已验收），本单一条（② 中 `gc(weak) dyn` / `fn` 两格推进） | 并集保留：基准两条在前，本单一条在后；其余部分自动合并，相对基准只改了本单 `D297` 总览短状态 |
| `docs/design/specs/tests/regression_catalog.md` | `E16`、`E42` 两行双方在同一位置各插一条实测记录 | 按时间链拼接（本单记录 → 基准记录 → 原历史），最前面补一条合并后验收线实测：`spec_corpus` 2692 条 run 2670/2670、gap 18、known 4；`formal_diff` 120/120、198/198、compiler_lags=16、formal_lags=0 |

合并后实测：四个 `*-check` 零漂移；`compiler` 与 `tools` `tsc` 0 错误；`--catalog` 309/309 一致；台账编号与语料 `// case:` 无重复。

## 2. 门禁实测（主控在 `261e110d` 导出副本上确定性实测，原样采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 通过 42 / 42（`E16` 2692 条 run 2670/2670、gap 18、known 4；`E20` 108 passed；`E23` 健全性缺陷 0 / 0；`E24` 0 / 0；`E27` / `E29` 异常 0；`E34` capability 0；`E36` 冲突 0；`E37` 15 项一致；`E38` 3/3；`E40` 绕过 0；`E42` 120/120、198/198（compiler_lags=16、formal_lags=0）；`E16x` 2692 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 54 / F 22 / T 7 / R 282（-1）/ W 113 / K 39（+1）/ G 9`（与首轮一致） |
| `impact_scan` | 可比文件 6136 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `420293003`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径） |
| 相对首轮验收提交的增量 | 编译器源码与 `library/` 零改动 |

**实现一致性核对（验收线实测）**：本单相对各自基准的 `compiler/src` + `library` 补丁，首轮（`324684f8 → 1b202661`）与本轮（`1b2269c1 → HEAD`）的 `git patch-id` 摘要完全相同（30 个文件，+1395 / −196），首轮对 `gc` 主体的审阅、留出探针与 6 刀撤回变异结论原样有效。

## 3. 必改清单 R1～R4 落实核对

| 项 | 实施方做了什么 | 验收线核对 |
| :-- | :-- | :-- |
| **R1（D315）** | 日志补登 `ownership_checker.ts` 返回值检查对 `deref` 的分流（core/02 §2.3.1 第 4 条，标根本）；新增 `E0211-P17`（只读 `heap i64` / `heap String` 上 `return *p` 零诊断，带 `assert` 实值）、`E0211-N94`（`own p: heap U` 上 `return *p` 报 E0211） | ✅ 两条在基线上分别为 `E0211` / 零诊断（与预期相反），本树符合；`E0211-P17` 经 `jenny run --fn entry` 实跑 1/1 通过；撤回变异 MR1 抓红 |
| **R2（D316，选方案 a）** | 日志补登 `typeSame` 参数区分（标根本）；新增 `E0345-N411`～`N415`：`Vec<handle(own) N>` ↔ `Vec<handle N>` 双向、`Vec<arena(mut) N>` ↔ `Vec<arena N>` 双向、`fn(borrow(mut) Node)` 进 `fn(borrow Node)` 位 | ✅ 五条在基线上都零诊断，本树都报 E0345；撤回变异 MR2a / MR2b 分别抓红 |
| **R3（Q11 `arena` 头）** | 日志补记；新增 `E0515-N71`（`new arena(a) own p`，`p: heap Node`） | ✅ 基线零诊断，本树报 E0515；撤回变异 MR3 抓红 |
| **R4（文档与回归）** | 同步日志 §9.1 / §10、`impact-predict` 说明与回测清单 | ✅ 日志修法性质表已列三项连带修复；回测清单由合并后实测覆盖 |

## 4. 撤回变异（`/tmp` 完整副本，每刀只动一处，测完已删除）

| 编号 | 撤回点 | 跑什么 | 结果 |
| :-- | :-- | :-- | :-: |
| MR1 | `ownership_checker.ts` 返回值检查两处 `deref` 分流还原为基线 | `spec_corpus --only=E0211-P17,E0211-N94,E0208` | ✅ 变红：`E0211-P17` 多 E0211、`E0211-N94` 缺 E0211、`E0208-P3` 多 E0211 |
| MR2a | `compat.ts` `typeSame` 删去 `handle` 的 `own` 区分 | `--only=E0345-N411..N415` | ✅ 变红：`N411`、`N412` 缺 E0345 |
| MR2b | `compat.ts` `typeSame` 删去 `borrow` / `arena` 的 `mut` 区分 | 同上 | ✅ 变红：`N413`、`N414`、`N415` 缺 E0345 |
| MR3 | `gc_typing.ts` `checkNewRefOwnPayloadBoxable` 去掉 `arena` 头 | `--only=E0515-N71,E0515` | ✅ 变红：`E0515-N71` 缺 E0515 |

首轮这三处撤回后测试全绿，本轮 4/4 全部抓红，漏测已补齐。

## 5. 留出探针回放

首轮留出探针目录 [`2026-11-28_s2_4_1_gc_gate_static_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/) 在合并后的本树上重放（`bash run_probes.sh <仓库根>`）：`check` / `pkg` 66 项 + `run` 5 项，**失败 0 项**（含 H51 / H52 / H53 / H48 四条首轮用来暴露漏锁的探针）。合并基准没有带来回退。

## 6. 用户决策 Q3 落实核对

- 并行单 `next00-matrix-sync` 合入的探针 `l10_generic_alias_inst.jn`（`type H<T> = handle T` 配 `H<dyn P>`、`type B<T> = borrow T` 配 `B<fn(i64) -> void>`，探针自述“期望 E0305”）：实测基线报 2 条 E0305 外加 1 条 E0335，本树只报 2 条 E0305。差异来自本单在 `post_inst.ts` `handle_tree_only` 行跳过 `dyn` / `fn` 内层，去掉了与 E0305 的冗余叠报，仍然拒绝，与探针期望一致。
- 任务日志 `impact-predict` 已把该文件补入 `expected_other_change`（25 → 26），修法性质表与需留意事项已补记去叠报说明。主控 `impact_scan` 预测外 0。✅

## 7. 修法性质（复核）

首轮报告 §5 的逐项判定不变：门禁放开、`verify/gc/` 模块、`post_inst` 规则表行、Q1 / Q2 / `E0208` / `E0215` / `G-43`、Q11 均为**根本**；§2.7 `TEMP(T15)` 为**临时措施**（退役 `S2.4-3`，`exec_tests` 锁死）。首轮标为“未声明、未锁死”的三项（`D315` 返回值 `deref` 分流、`D316` `typeSame` 参数区分、Q11 `arena` 头）本轮已声明为 SOP §4.3 同触点连带修复并锁死，判定为**根本**。`handle_tree_only` 去叠报只改诊断条数、不改是否拒绝，按用户 Q3 确认处理。

## 8. 台账收尾

| 台账 | 追加内容 |
| :-- | :-- |
| `compiler.md` `D297` | 状态轨迹追加“已验收（根本，报告本文件）”，总览改“已验收” |
| `compiler.md` `D315`、`D316` | 同上 |
| `compiler.md` `D126` | 状态轨迹追加“② 中 `gc(weak) dyn` / `gc(weak) fn` 两格已验收（根本，报告本文件）；② 其余仍开放”，总览保持“部分关闭” |
| `compiler.md` `T15`（临时措施表） | 状态列追加“已验收（临时措施，报告本文件）”；仍在用，随 `S2.4-3` 退役 |
| `spec_gap_ledger.md` `G-43`、`G-44` | 状态列追加“已验收（根本，报告本文件）” |

`D317`（首轮登记，`(*p).m(...)` 同名提示覆盖面）仍开放，不属本单范围。提案 P-04 状态按交接单由 `S2.4-2` 收尾时统一改，本单不动。

## 需留意事项（告知）

- 合并基准时本单语料 `E0305-N40` 与基准同号用例撞号，本单用例已顺延为 `E0305-N41`。
- 本单顺带修好的两处基线问题随本单关闭：`D315`（`heap` 上 `return *p` 读出口径，基线 `own p: heap U` 上 `return *p` 放行致 `[UAF]`）、`D316`（嵌套位置 `handle(own)` / `borrow(mut)` / `arena(mut)` 与无参数版本被当成同一类型）。
- `post_inst.ts` `handle_tree_only` 对 `dyn` / `fn` 内层不再叠报 E0335（只剩 E0305），按用户决策 Q3 确认。
- `T15` 运行期失败关闭仍在用，`S2.4-3` 落地 `gc` 托管堆运行时后退役；本单正例一律 `exec: skip`。
- `D317` 仍开放（`arena` 基线既有，`gc` 复用同一注入点），留 Minor 清债池；`next/08` `E0213` 判定列漏写 `TreeOnly` 仍待规范清债。
- 具体非泛型类型位（如 `struct S { c: gc Cache }`）的 E0335 按用户裁定 A 与 `handle` 一起留给 `D301` 收口单。

## 流程摩擦

- `impact-predict` 是实施方在合并基准前写的，而主控 `impact_scan` 在合并最新基准后比对：基准随并行单新增的探针（`l10_generic_alias_inst.jn`）被本单既有改动影响诊断条数，实施方事先不可能列入预测；现行规则没有“合并后对基准新增文件重新预测”的口径，只能整轮退回并走一次用户决策（Q3）补登。
