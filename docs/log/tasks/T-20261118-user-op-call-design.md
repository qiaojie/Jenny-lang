# T-20261118-user-op-call-design：用户算符调用统一判定结构设计卡——任务日志

- **执行：** `claude-acceptance`（用户 2026-11-18 指示“写结构方案”，依据 [D176 / D177 验收报告](../../tests/2026-11-18_d176_d177_acceptance.md) §5 第 2 条与 `AGENTS.md` §3 铁律 5）
- **分支和起点：** `D180`，从 `develop` = `fabeacde`（已合入 `D176`）拉
- **产出：** [结构设计卡](../../plan/archive/user_op_call_unification_design.md)（草案 v1）；探针 [`2026-11-18_user_op_call_design_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-18_user_op_call_design_probes/)；台账 `D180` 补测、新登记 `D181`、`D179` 归入设计卡
- **状态：** 草案 v1 已交，待独立评审（SOP §4.2：起草线不自评），评审通过并经用户确认后派编码

## 1. 做了什么

1. 逐站点核对 `decl_check.ts` 中用户算符的 9 个站点和 6 处 `idx.operators` 裸名查表，与方法调用 `sigOf` 成员分支的 6 个步骤对照（设计卡 §1.2）。
2. 按流水线逐阶段核对算符消费方：`borrow_cfg`、所有权检查、`effect_inferencer`、后端、`jrt`（设计卡 §4）。
3. 补测（`fabeacde` 与 `8e5027b3` 结果相同）：
   - `D180` 不只二元，一元、下标、复合赋值三类站点也缺约束校验（`b2`～`b4`）；
   - 新发现 `D181`：一元存在性按裸名查表，`a1` 接受后 `jrt` 报 `illtyped`；
   - 运行期按值选 impl 的对照 `c1` / `c1m` / `c3` 都选对了，没有观察到 wrong-code。
4. 核对规范：next/01 §1.5 IT-2 第 5 条、next/08 `E0515` / `E0339` 条、core/01 §1.4 第 1 条已覆盖全部判定与报码，本方案不需要改规范。

## 2. 待用户裁定

见设计卡 §9：`R1`（评审线）、`R2`（下游范围）、`R3`（成对同构矩阵是否进 `regress`）、`R4`（排期）。
