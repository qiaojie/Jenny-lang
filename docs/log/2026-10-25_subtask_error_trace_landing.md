# 2026-10-25 子任务错误回传与 ErrorTrace 落地日志（阶段 3D）

> 提案：[子任务错误与 ErrorTrace 提案](../plan/archive/subtask_error_and_trace_proposal.md)；推演：[12 号](../design/specs/tests/12_subtask_error_trace_dry_run.md)。

## 裁定

用户“按你的建议来”：Q-E1（错误类型统一 `AnyError`）、Q-E2（未观察错误默认写诊断事件并继续）、Q-E3（`race` / `settle` 移出规范）、Q-E4（存储后再抛开始新轨迹）。

## 关键决策

1. **规范落点**：`ErrorTrace` 不只用于并发（同步代码同样有轨迹），规则放 core/04 新增 §2.5【vNext】，next/02 §1.5 只保留跨纤程部分并指向 core/04。
2. **用户约束的落实**：轨迹存储定长（K 层 × N 帧）、对用户无对象无分配；池耗尽只使轨迹不可用；错误值保持 16B。代价（存储后再抛无法恢复原轨迹）在规范与诊断输出中明示。
3. **诊断事件不登记诊断码**：次生错误、未观察错误与 next/05 的诊断事件同属调试构建输出，与 next/08 的编译期码 / panic 名不同类。

## 摩擦点

- 首次脚本：批量把 `-> void ! TaskError {` 改为 `AnyError` 后，`scope` 签名行（无 `{`）的匹配串写成了改后的形态，断言失败；批量替换幂等，修正后重跑通过。
- `sum_parallel` 返回类型漏改；子任务闭包是否可写 `-> void` 规范无规则——示例统一写全 `! AnyError`，并由 12/D-2 在投递入口单独放宽。
- next/05 §8 反例 1 有与 next/02 反例 2 同型的旧缺陷（`heap fn` 传给接收 `Fiber` 的入口），改写为 `fiber.scope` + 只读借用捕获（`borrow Session` 为 `¬Sync`）。

## 验收

8 套件全绿；grammar-check、diag-check、attr-check 通过；seed_10 0 失败；spec_audit D3 3（无新增）。
