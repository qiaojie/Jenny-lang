# 复核报告（第 2 轮）：`T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步 `P38-1`）

- **验收线：** `claude-acceptance`（编排批次 `B-20261204-p38-mut-slice` 第 1 单，`ACCEPTING` 返工复核第 2 轮）
- **验收对象：** `e020e49a`（相对 merge-base `4e7a94e6` 改动 274 个文件；相对上一轮验收对象 `c30dcfcd`，编译器源码与 `library/` **零改动**，只改了 `compiler/tests/runtime/exec_tests.ts` 与文档）
- **基线对照：** merge-base 只读副本 `/tmp/jenny_orch_export_GJzeE0`
- **前序报告：** 首轮 [`2026-12-04_p38_1_mut_slice_core_acceptance.md`](./2026-12-04_p38_1_mut_slice_core_acceptance.md)（退回：`gen.ts` 非 gc 回退分支 `DOUBLE_DROP`）、复核第 1 轮 [`2026-12-04_p38_1_mut_slice_core_acceptance_rework.md`](./2026-12-04_p38_1_mut_slice_core_acceptance_rework.md)（退回：D371 非 gc 原始形态缺回归锁）
- **留出探针：** [`2026-12-04_p38_1_mut_slice_core_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/)（本轮未新增，沿用前两轮共 85 项检查）
- **结论：** **已验收**（修法性质：根本）。本单健全性缺陷 0；上一轮唯一的退回项（回归锁）已补齐并经验收线撤回变异 MR2 证实生效。

---

## 1. 门禁实测（主控事实块，验收线未重跑，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 46/46（42 项复用 `PREFLIGHT` `6a818b83` 实测，`E16x` 本次实跑 3071 条 × 6 遍差异 0）；E16 `3049/3049`、E20 `186 passed`、E23 健全性缺陷 `0/0`、E24 `0/0`、E27 / E29 异常 0、E41 79 例分歧 0、E42 `120/120`、`198/198`（`formal_lags=0`） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 78（+6）/ F 27 / T 9 / R 264（-8）/ W 128（+3）/ K 42（+1）/ G 11`（与上一轮相同，本轮未改实现） |
| `impact_scan` | 可比 7795 个文件，预测外变化 **0** |
| 新种子 `fuzz` | 种子 `180747007`：退出码 0，健全性缺陷 `0/0`，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 `PREFLIGHT` 判定） |

**实施方数字核对：** 返工第 2 轮记录所报 46/46、E20 `186 passed`、`--catalog` 一致与事实块一致；所报撤回变异 M6c 的翻红输出经验收线 MR2 **逐字复现**（见 §3）。

---

## 2. 上一轮返工清单核对

| 条目 | 要求 | 核对结果 |
| :--- | :--- | :--- |
| 1 | 在 #186（不含 gc 的 `d371_non_gc.jn`）补 D371 原始形态：arena 守卫 `mut []T` 内层 `own m`，块后外层写读 `m` | ✅ 新增 `check_h70_d371_arena_nongc`，照搬留出探针 `rework/H70`，纳入同一段程序（仍断言 `checkerVerdict` 过检、`ld.gcLower === undefined`），断言 0 违例、返回值 `253`、0 泄漏 |
| 2 | 任务日志补一刀撤回变异：删去 `gen.ts` 中 `this.predIndex = createPredIndex(lowerInput)` 后须报 `READ_MOVED` | ✅ 实施方 M6c，输出 `check_h70_d371_arena_nongc 应 0 违例通过，实际：violation [READ_MOVED] 槽 m 已移交 @d371_non_gc.jn:85:5` |

---

## 3. 撤回变异（本轮，`/tmp` 独立副本，测完已删除）

| 刀 | 撤回内容 | 执行 | 结果 |
| :--- | :--- | :--- | :--- |
| **MR2**（复核第 1 轮时仍绿的那一刀） | 删去 `gen.ts` 中非 gc 程序构建 `PredIndex` 的一行（改为 `void createPredIndex;`），非 gc 程序的视图 `own` 全部退回 `rt.take` | `node tests/runtime/exec_tests.ts` | ✅ **现已变红**：退出码 1，`AssertionError [ERR_ASSERTION]: check_h70_d371_arena_nongc 应 0 违例通过，实际：violation [READ_MOVED] 槽 m 已移交 @d371_non_gc.jn:85:5`（与实施方 M6c 逐字一致） |
| 对照 | 未变异的待验副本 | 同上 | ✅ `186 passed` |

首轮（MA/MB/MC/MD/MD2/ME）与复核第 1 轮（MR1）的撤回变异结论不受本轮影响（本轮未改实现）。

---

## 4. 留出探针（待验副本 `e020e49a` 全量重跑）

`bash docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/run.sh <待验副本>`：退出码 0，**85 项检查全部符合**（`local/` 39 文件、`mod/` 7 个包、`arena/` H50/H51、`d371/` H60～H66、`rework/` H70～H73）。

---

## 5. 修法性质独立判定（汇总，三轮最终结论）

| 修复项 | 判定 | 唯一定义处 |
| :--- | :--- | :--- |
| `D367`：同源多切片调用（只读 + 可写别名） | **根本** | 双轨 `Origin`+`Loan`，规则 0 统一锁判定 `frozenHit` / `exclusiveHit` + `bindingMatchesLoan`（令牌带唯一 `Binding.seq`） |
| `D369`：`mut dyn` 借链拍平与按值转发 | **根本** | 同上，`mut dyn` 转发改为独占重借；无 `FlowImpl` 调用经 `flowContractEdges` 保守并入 Loan |
| `D370`：`mut dyn` 作泛型实参 | **根本** | `sema/predicates.ts` `isExclusiveViewType`，`decl_check` 推断 / 显式 / 运算符三个实参入口共用，报 `E0515` |
| `D371`：视图 `own` 错发 `rt.take` 致 `READ_MOVED` | **根本** | `gen.ts` `isViewExprType` 对所有程序只用检查器同一谓词 `isViewType ∧ ¬needsDropType`；`PredIndex` 唯一构造处 `backend/lower/gc_typeinfo.ts` `createPredIndex`（降级层与非 gc 后端共用） |
| `AF1`：`as_slice` 跟随宿主权限的认知割裂 | **根本** | `[]T` 恒只读、`mut []T` 显式独占，`!ro` / `!ef` 隐式追踪整块拆除 |
| `arena` `active_slice_muts` 全入口反向求交 | **根本** | `arena_rt.ts` `has{Read,Write}ConflictFor{Obj,Slice}` + `read_field` 非对称项 |

无 `TEMP(...)` 临时措施。

---

## 6. 结论与收尾

- **结论：已验收（根本）。**
- **台账收尾（只追加）：** `docs/ledger/compiler.md` 的 `D367`、`D369`、`D370`、`D371` 与 `docs/ledger/ai_friction.md` 的 `AF1`，总览表“状态”更新为“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**”。
- **提案状态收尾：** `P-38` 卷首状态行与 `proposal/README.md` 中 `P-38` 一行状态栏末尾追加“ → **已验收（报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**”（只对第 1 步 `P38-1`；第 2 步 `P38-2` 另单承接，批次对账表留波次出口核对）。

---

## 需留意事项（告知）

1. **门禁覆盖面提醒（沿用复核第 1 轮）**：参考执行对 `Vec` 派生的 `mut []T`、`[]T`、`str`、纯视图结构体做 `rt.take` 不留可观察痕迹，只有 arena 守卫形态能锁住 `gen.ts` 的视图 `own` 判定；现已由 #186 `check_h70_d371_arena_nongc`（非 gc）与 #185（gc）两侧锁住，后续改动视图 `own` 生成时须保留这两条。
2. **`gen.ts` 现对所有程序构建 `PredIndex`**（原先只有含 gc 语法的程序）：E38 耗时守卫与 E16x 六遍交叉校验均通过。
3. **防御性改动无独立锁**：`core/arena_access.ts:90`、`decl_check/post_inst.ts:264` 的 `!mutable` 撤回后 `E0327-N9/N10` 仍由 `ArenaStorable` 判定报出（首轮 MD/MD2），可观察行为已锁。
4. **依赖包按包检查口径**：依赖包内 `struct` 含 `mut []T` 字段从使用方检查时不报、直查依赖包报 `E0203`（首轮 H45），与基线对 `Vec<[]i64>` 字段同口径，非本单问题，未登记。
5. **仍开放的相关台账（不计入本单）**：实施期登记的 `D376`、`D377`（基线既有）与 `FM2`（Lean 模型缺 `mut []T` / `IsExclusiveView`，归 `P38-2` 清零）。
6. **后续单待办**：`jrt` 独占标签栈与 `EXCLUSIVE_VIOLATION`、四张微矩阵留出全锁、`formal/` 同步、Skill 与语法卡刷新均按交接单归 `P38-2`。

## 流程摩擦

无。
