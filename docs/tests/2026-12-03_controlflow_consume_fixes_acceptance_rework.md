# T-20261203-controlflow-consume-fixes 返工复核报告（第 1 轮返工）

- **任务**：根治 `D359`～`D362`（及连带 `D363`）；交接单 [`T-20261203-controlflow-consume-fixes.md`](../handoff/T-20261203-controlflow-consume-fixes.md)；首轮报告 [`2026-12-03_controlflow_consume_fixes_acceptance.md`](./2026-12-03_controlflow_consume_fixes_acceptance.md)
- **验收线**：`claude-acceptance`，2026-12-04
- **验收对象**：`423978ff`（返工实现 `2436c445`；merge-base `7509b578`，相对改动 80 个文件；相对上轮验收提交 `70879a24` 增量 38 个文件）
- **基线副本**：`/tmp/jenny_orch_export_UEyHV2`（merge-base 只读导出）
- **用户裁定**：`Q1 = A`（已在首轮核对，规范措辞 `core/03 §3.1` 第 2 条已同步，本轮无变化）
- **结论**：**已验收**

---

## 1. 门禁实测（主控事实块，编排模式直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 46/46（42 项复用 PREFLIGHT `529c37c0` 实测；`E16x` 本次实跑 3029 条 × 6 遍差异 0）；`E16` 规范语料 `run 3007/3007` |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 72（+3）`、`F 27`、`T 9`、`R 272（-1）`、`W 125`、`K 41`、`G 11`（与首轮相同，返工零新增标记） |
| `impact_scan` | 可比 7800 个文件，预测外变化 0 处 |
| 新种子 `fuzz` | 种子 `675988008`：健全性缺陷 0/0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

**实施方数字核对**：返工日志所报 `regress` 46/46、`E16` 3029 条 / `run 3007/3007`、`patch_census` 合计与事实块一致；撤回变异 M1c 的 `E0211` `144/145` 与本轮 MR1 实测一致（§3）。

## 2. 退回项 R1 复核与修法性质

- **修法**：`ownership_checker.ts` 把 `return o` 的整绑定返回判定抽成 `returnWholeBinding`（已移交报 `E0201`；`unique`/`shared` 非拥有报 `E0211`、拥有 `markMoved`；随后 `notePlaceFailEdges` 保留 `D133` 失败边），`checkReturnConsume` 的普通整绑定分支和 `isViewTy(rt)` 分支里“非 `await`、非 `ToDyn` 擦除、内层为 `ident`/`self` 的 `unwrap`”共用它。返回臂尾经同一入口，`if` / `match` / `catch` 臂尾一并生效。
- **判定：根本**。没有新增平行表或旁注字段，也没有在 `case "unwrap"` 里按语法形状特判；规则唯一定义处是 `returnWholeBinding`，`return o` 与 `return o?` 共用。
- **锁定探针**：`local/h02b_ret_prop_generic.jn` 新树 0 诊断、`run --fn entry` 通过；基线 0 诊断但 run `[DOUBLE_DROP]`。
- **新增语料核对**：`E0211-P28`（泛型 `own o: T?` 的 `return o?`、`if` / `match` 臂尾、`T?` 与 `T ! E` 拥有局部、`catch` 恢复臂 `r2?`、`str?` 只读形参）与 `E0211-N121`～`N124`（泛型只读 / `mut` 形参、`if` 臂尾、`Id<T ! MyErr>` 只读形参）覆盖了首轮要求的正反两面。

## 3. 撤回变异（`/tmp` 临时副本，测完删除）

| 刀 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| MR1 | 删 `isViewTy` 分支里对 `returnWholeBinding` 的调用（回到 `checkExpr`） | `spec_corpus --only=E0211` **144/145**（`P28` 多报 `E0211`）；`h02b` 重新报 2 个 `E0211` |
| MR2 | `returnWholeBinding` 的非拥有绑定 `E0211` 判定改为恒假 | `E0211` **133/145**（12 条翻红，非拥有绑定 `return` 类反例漏报） |
| 复原 | — | `E0211` 145/145 |

首轮 8 刀（MA～MH）对应的代码本轮没有改动，结论沿用首轮报告 §3。

## 4. 五维留出探针（[`2026-12-03_controlflow_consume_fixes_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/README.md)）

首轮 16 组（H01～H11、`pkg/case.jn`、`pkg/case_pos.jn`、`pair/`、`shadow/`）在新树上复跑：**除 H02b 由“误拒”变为“0 诊断、run 通过”外，其余诊断与运行结果和首轮完全一致**（正例 run 全部通过，反例码与位置不变）。

复核轮新增一组（追加到同目录，首轮未覆盖返工改动的新分支）：

| 编号 | 维度 | 内容 | 新树 | 基线 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| H12 `v1` | 1 | 局部 `String` 派生的 `str?` 视图 `return s?` | `E0207` | `E0207` | ✅ 新分支没有绕过返回视图溯源 |
| H12 `v2` | 1 | 只读形参 `s: str?` 的 `return s?` | 0 诊断 | 0 诊断 | ✅ |
| H12 `g1` | 1 | 泛型 `own o` 先 `own` 移走再 `return o?` | `E0201` | `E0201` | ✅ |
| H12 `g2` | 1 | 泛型 `if c { return o? }` 早返后 `return o`（两条路径都跑） | 0 诊断，run 通过 | 0 诊断，run `[UAF]` | ✅ |
| H12 `g3` | 5 | 泛型 struct `impl<T>` 的 `mut self` 方法里 `.take()` 取出的拥有局部 `return o?` | 0 诊断，run 通过 | 同上 `[UAF]` | ✅ |
| H12 `g4` | 1 | 泛型只读形参 `return match k { 0 -> o? _ -> null }` | `E0211` | 0 诊断 | ✅ |
| H12 `g6` | 5 | 泛型只读 `self` 方法 `return self.v?`（投影） | `E0211` | 0 诊断 | ✅ 按投影走 `copyPlace`，与具体类型一致 |

## 5. 修法性质（全单）

`D359`（含返工 R1）、`D360`、`D361`、`D362`、`D363` 均为**根本**修复，判定依据见首轮报告 §2 与本报告 §2；无 `TEMP(` 标记，无新增模块级可变状态。台账 `D359` 返工轨迹为追加子项，总览行只改短状态与排期栏。

## 6. 台账收尾

`docs/ledger/compiler.md`：`D359`、`D360`、`D361`、`D362`、`D363` 总览表“状态”更新为“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-03_controlflow_consume_fixes_acceptance_rework.md）**”。本单不落地提案，无提案状态收尾。

## 7. 需留意事项（告知）

1. 具名 `UniqueMove` 宿主的 `match o?`、`for x in rv?`、`val (a, b) = o?`、`o?;` 以及泛型只读 `self` 的 `return self.v?` 现在按 `core/01 §6` 第 4 条消费口径报 `E0211`，要写 `(own o)?`（基线 0 诊断但运行时会重复释放）。用户写法变严，建议刷新 `jenny-coding` Skill 时补一句。
2. 第 0 步登记的 `D373`～`D375` 仍开放、属本单范围外；`E0207-P38` 里的 `while mk_opt() is some(c)` 因 `D373` 包在 `if false` 内，只做静态验证。
3. 本轮未发现范围外新缺陷，未新增台账；`soundness_defects = 0`。

## 8. 流程摩擦

无。

## 9. 结论

- **结论：已验收**。首轮退回项 R1 已按根本方式修复并有正反语料与运行回归锁定；全单门禁、撤回变异与五维留出探针均符合期望。
