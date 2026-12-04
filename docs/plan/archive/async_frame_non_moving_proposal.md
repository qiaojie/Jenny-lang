# 异步帧与纤程控制块地址固定（Non-moving Frame）化简提案（已合并）

> **状态**：已合并至 [`string_two_state_simplification_proposal.md`](./string_two_state_simplification_proposal.md)（2026-10-30）
> **合并依据**：[`2026-10-30 内存模型三份简化提案评审`](../../tests/2026-10-30_memory_simplification_proposals_review.md) §3.2、§6.3

---

## 合并说明（遵循 [`AGENTS.md §4` 第 6 条 R-E 单一真值源](../../../AGENTS.md)）

原 P-F（异步帧与纤程控制块地址固定）与原 P-S（`String` 两态化简，移除 `0b10` SSO 与 `0b11` 共享子串）相互耦合：只有当两者同时落地时，[`core/00 §10.1`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) 中的三类“可搬移存储”（未固定异步帧内联存储、`String` SSO 内容、`FiberLocal` 槽）才全部转为固定地址存储（可搬移存储集合化为空集 $\varnothing$），`E0712_ADDRESS_REF_ACROSS_SUSPEND` 也随之一步退役。

为避免两份文档对 `E0712` 与 `core/00 A7` 维护两套口径，本提案完整内容（含前提定性、`A7` 的 L0 纸面推演、取消协议 `(a′)` 保留说明、阶段 3 切片删减项、35 号语料逐条处置与回测计划）已合并至单一真值源：

- **[`docs/plan/string_two_state_simplification_proposal.md`](./string_two_state_simplification_proposal.md)**（《内存地址恒定与 `String` 两态化简合并提案（P-S + P-F 合一）》）
