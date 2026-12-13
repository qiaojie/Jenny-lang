# 返工复核报告（第 2 轮）：T-20261213-s3-spin-3-const-fn-eval-g65（`P-30` 切片 3）

- **验收方**：`claude-acceptance`（独立验收，编排批次 `B-20261213-s3-spin-3`）
- **复核对象**：`834f75cc`（返工轮 2 代码提交 `5cd0d1f5`；相对 merge-base `a569bf44` 改动 228 个文件）
- **依据**：用户决策 Q1 选 A（[决策单](../orchestrator/batches/B-20261213-s3-spin-3/decisions/T-20261213-s3-spin-3-const-fn-eval-g65_Q1.md)）——任意深度 `arr_fill` 槽位写回、支持 `OwnExpr`、补 `const { f() } == f()` 双后端系统性差分守卫
- **前两轮报告**：[首轮](./2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance.md)（A–E 退回）、[返工复核 1](./2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework.md)（F、G 硬熔断）
- **基线对照副本**：`/tmp/jenny_orch_export_ICRLxV`（merge-base，只读）
- **结论**：**已验收**

---

## 1. 门禁事实（主控代跑，直接采用）

| 项 | 实测 | 判读 |
| :--- | :--- | :--- |
| `regress --full` | 50/50（复用 PREFLIGHT `5cd0d1f5`；`E16x --full` 本次实跑通过） | ✅ |
| `regress --catalog` | 一致 | ✅ |
| `patch_census` | 合计 `S=102(+1) F=43(+1) T=5 R=214 W=166(+1) K=33 G=13`，与前两轮相同，返工轮 2 没有新增补丁形态 | ✅ |
| `impact_scan` | 可比 9860 个文件，预测外变化 0 处 | ✅ |
| 新种子 fuzz `821093005` / `821093006`（`--gc-fault`） | 均为 0 / 0，GC 审计 0，R5b 0 | ✅ |
| `formal_check` | 未触及 `formal/` | ✅ |

实施方自报 `const_fn_tests` 8/8（与事实块 `E9` `[const_fn] 8 - 8` 一致）、`E16` 3466 条（run 3444/3444）、`E50` `runtimeDiffPassed=85`（比上一轮多 1 条，即新增的 `G8:const_fn:const_fn_systematic_parity`），均与事实块吻合。

---

## 2. 上一轮缺陷复核

| 项 | 复核方法 | 结果 | 修法性质 |
| :--- | :--- | :--- | :--- |
| **F** 嵌套 `fill` 数组写入丢失 | 上一轮的 `rework/defect/q10`、`q11`、`q12` 三端复跑。`q12` 原第 29 行 `[fil()]u8 = [4]u8` 是按旧错值写的，现在正确报 `E0345`，验收线已把它改成按正确值 `[9]u8` 断言。新增 `rework2/pos/s01_fill_alias`，覆盖 7 种写法：二维 `fill` 写入后检查其他行没有被共享引用连带改写、整体复制后写副本不影响原值、`fill` 结构体数组元素的字段数组写入、`mut self` 方法写嵌套字段数组、`as_mut_slice()` 传入 `const fn` 写嵌套数组、双重循环写 `[3][3]` 数组、对嵌套行做 `swap`。另有 `rework2/cross/s03_cross_fill`：依赖模块 `.jni` 中 `pub const TBL = build(4)`，`build` 在 `.jn` 内写 `[2][3]u8` 嵌套 `fill` 数组 | ✅ 全部符合，编译期与运行期在 `jrt`、C99 64 位、C99 32 位三端一致（`s01` 的 7 项编译期 / 运行期取值：5070、1310、40009、1423、8360、246、90，两侧相等）；`q12` 的 `[fil()]u8` 正确定型为 `[9]u8` | 根本：`AssignStmt`、`evalLValueCell`、`ensureBacking` 都改走同一套带父槽位 getter / setter 的 `Cell` 机制（`stepSlotField`、`stepSlotIndex`、`materializeArr`），物化后的数组写回只有这一个实现点 |
| **F 配套** 系统性差分守卫 | 撤回变异 M_slot：把 `stepSlotIndex` 的写回改成写到最后一个元素（静默错值，不产生任何诊断） | ✅ `const_fn_tests` 用例 8 的 `__const_parity_entry` 对拍断言变红，`E0355-P4` 运行期断言失败；说明守卫能抓住零诊断的静默错值，不只是靠报错兜底 | 守卫有效 |
| **G** `OwnExpr` | 上一轮 `rework/defect/q9b` 复跑；新增 `rework2/pos/s02_own_edges`：`Wr.make(own a)` 包装 `fill` 后改写过的数组和含数组的元组，以及 `const { Wr.make(i64 { 3 }) }` | ✅ 零错误（只有 `W0203` 多余 `own` 提示，属既有 lint），三端一致 | 根本：`evalConstIntExpr` 与 `evalExprRt` 都把 `OwnExpr` 按值求值 |

前两轮的 65 条探针全部复跑：首轮 48 条、复核 1 的 17 条，结论全部符合预期。`rework/defect/` 的 4 条按返工预期转变：`q10`、`q11`、`q12` 三端通过，`q9b` 零诊断。

---

## 3. 撤回变异（`/tmp` 全量副本，每次只改一处，改完即还原）

| 刀 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| M_field | `stepSlotField` 结构体字段 setter 改为空操作 | ✅ `E0355-P4` 变红（多出 `E0355` 和 `E0345`），`const_fn_tests` 断言失败 |
| M_mat | `materializeArr` 物化后不写回 `cell.val`（与原缺陷 F 同形） | ✅ `const_fn_tests` 断言“`E0355-P4`（64 位）应零诊断”失败，`E0355-P4` 变红 |
| M_slot | `stepSlotIndex` setter 改为写到最后一个元素（静默错值） | ✅ `const_fn_tests` 用例 8 系统性对拍失败，`E0355-P4` 运行期断言失败 |

---

## 4. 修法性质汇总

本轮两项修复（F + 差分守卫、G）都是根本修复，没有新增 `TEMP` 或临时措施，`patch_census` 没有增量。前两轮各项的判定见前两份报告，本轮未变。

## 5. 台账与提案收尾

- [`D475`](../ledger/compiler.md#d475)：本单关闭，总览状态改为“已验收”，状态轨迹追加“已验收（根本，报告本文件）”
- [`G-65`](../ledger/spec_gap_ledger.md#g-65)：本单闭环，总览状态改为“已验收”，状态轨迹追加“已验收（根本，报告本文件）”；统计表按台账说明留待归档整理时刷新，本次不动
- `P-30`：本单只落地切片 3（`S3-Spin-3`），卷首最新状态行与提案总表该行都追加“本单部分已验收”
- `docs/plan/todo.md`：没有本单对应的 `- [ ]` 待办行（第 44 行是下游“批次 S1”），不勾选

---

## 需留意事项（告知）

1. **关闭台账**：`D475`（直接常量负号字面量最小值误报）与 `G-65`（`spin.target_*` 封闭集扩充）均由本单验收关闭。
2. **探针口径补记**：验收线把 `rework/defect/q12_literal_vs_fill.jn` 中原来按旧错值写的 `[fil()]u8 = [4]u8`，改成按正确值写的 `[9]u8`（实施方预测里该文件转为 `E0345`，指的是旧写法）。改动只在验收探针目录内，不影响编译器语料。
3. **门禁覆盖面**：新增的系统性差分守卫自动覆盖单文件 `E0355-P*` 正例和 `const_fn_tests` 中的程序，多文件包（如 `E0355-P2`）不在自动扫描范围内；跨模块嵌套写入目前靠验收探针 `rework2/cross/s03_cross_fill` 覆盖。后续新增跨模块 `const fn` 语料时，建议纳入守卫。
4. 本轮新增留出探针 3 条（`rework2/` 下），全部符合；三轮累计 68 条。

## 流程摩擦

无（前序轮已报的不重复上报）。
