# T-20261112-s2-2-1-gate-typing：`S2.2-1` 放开句柄与借用门禁，补全定型

- **来自 / 交给：** claude-acceptance → claude-code
- **分支和起点：** `S2.2`，**`T-20261112-s2-2-merge-develop` 验收通过之后**的 `HEAD`
- **必读：** [S2.2 计划 v2](../plan/s2_2_handle_runtime_borrow_plan.md) §2、§3 的 `S2.2-1`、§5；[P-20 终检报告](../tests/2026-11-11_p20_precheck_report.md) §4.2（旁路放行清单，`P20-R14`）；`next/05`（合流后为 P-20 落卷版）；R15 台账 `D88`、`D89`；[实施 SOP](../rules/implementation_sop.md)；[总计划](../plan/next_full_implementation_plan.md) §3.1、§3.4
- **结构设计卡：** 不适用（放开既有门禁、补定型，不改身份表示；若做下来发现要合并平行实现，按 SOP §4.2 停下交设计卡）

## 前置条件核对（开工时在日志里逐条写现状）
- T2～T6、T3b 已验收 ✅；`D75`、`D83` 已关闭 ✅；合流任务已验收。
- `S2.2-0` 遗留的三项待裁定若用户已拍板，按拍板执行；没拍板的不动。

## 要做什么
**第 0 步：先把失败关闭的反例做出来并跑红，再放开门禁。**

1. **`P20-R14` 旁路放行清单**（终检报告 §4.2）逐项做成反例语料：`h.nonexistent()`、`h.nofield`、`val g: i64 = h.get()`、`borrow T` 复制与二次 `own` 移交、持有 guard 的类型擦除为 `heap dyn`、`impl Tr for handle S`、别名加 `?`（`type HS = handle S` 后 `HS?`）、`borrow? T`。放开门禁前它们在 `--allow-vnext` 下零诊断，放开后要按规范报对应的码。
2. **`D89`**：`handle []i64`、`handle(own) []i64`（及 `borrow`）报 `E0203`；`heap S?` 不再多报 `E0203`。
3. **`D88`**：`E0305` 在全部实例化路径上查——泛型结构体字段（已查）、泛型别名（`type Opt<T> = T?` 后 `Opt<borrow S>`；`type HB<T> = heap T` 后 `HB<S?>`）、函数与方法的显式类型实参（`g<borrow S>`）、推断出的类型实参。`heap` 那一族在 MVP 里就漏，一并修。

**第 1 步：S2.2 计划 §3 的 `S2.2-1` 三项**——放开 `handle T`、`handle(own) T`、`borrow T`、`borrow(mut) T`、`rcheck`、`PlaceCall` 门禁；`typeOf` 覆盖全部值形态，`compat` 的放行规则写成肯定式（未命中即 `E0345`）；`skip_audit.ts` `GATED_CTOR_OWNER` 里归属 S2.2 的 `handle`、`borrow` 跳过点改成真实判定。

**纪律（计划 §2、§5）：** 放开的每个构造都要有完整类型，推不出就报 `E0348`，不许落进 `gated` / `capability` 放行；新增的视图来源、中转、去向进矩阵；`skip()` 四类计数不上升，归属 S2.2 的 `gated` 清零。开工前用 grep 列出句柄相关的全部触点（类型复制、`compat`、`typeOf`、`gen`、`jrt`）写进日志。

## 不做什么
- 不做 `S2.2-2` 的检查规则（`E0202` 主柄位置锁、`E0339` 句柄脱壳、`E0211` guard 消费、`rcheck` 围栏等）和 `S2.2-3` 的 `jrt`；放开门禁后这些写法若暂时只能报 `E0348`，按失败关闭处理并登记，不放行。
- 不做 `DropEff` 推导器（另有任务 `T-20261112-dropeff-inference`）。
- 不碰 P-26、P-27。

## 停止条件
- 放开门禁后语料或 35 号出现成片的新接受或新拒绝：先报影响面。
- 第 0 步的某条反例规范里找不到依据：登记后问用户，不自己补规则。

## 完成标准
- 第 0 步的反例在放开前（`--allow-vnext`）全红、放开后全按规范报码；成对的正例接受。
- 计划 §4 的准出中与本片相关的项：E34 被接受单元 `capability` 0、E36 写入冲突 0、`skip_gate --census` 与基线对照（`gated` 中归属 S2.2 的清零，其余不上升，逐项说明）。
- 每个根因至少一刀撤回变异，门禁变红。
- G4：导出副本上 `regress --full`、`--catalog`、四个 `*-check`；新种子 `fuzz.ts --n 3000`（`fuzz` 算子覆盖新放开的语法，计划 §3 `S2.2-4` 前至少不崩）；补丁指标对起点的增减逐项说明。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261112-s2-2-1-gate-typing.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立验收”。下一步交 `claude-acceptance` 验收。
