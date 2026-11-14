# 围栏来源结构设计卡：评审期间暂存的修订

- **对应文档**：[`s2_2_2_fence_provenance_design.md`](./s2_2_2_fence_provenance_design.md)，v2（`18b75ba7`），第 2 轮评审进行中
- **为什么暂存**：评审期间不改被评审文档的正文，修订先放这里，评审意见回来后与评审答复一起并入（同 R15 S5 设计的做法）
- **补丁**：[`s2_2_2_fence_provenance_design_pending.patch`](./s2_2_2_fence_provenance_design_pending.patch)，针对 `18b75ba7`，已 `git apply --check` 通过

## 待并入的修订

1. **§9 的裁定结果**（用户 2026-11-14）：`R1`～`R5` 均按建议取 A。
   - `R1`（`D110`）：围栏锁按 `next/05` §6 条件 4 锁整个根对象，规范零改动；`E0202-P13.jn` 的 `fn sibling` 改作反例（§7.1）。
   - `R2`：围栏内闭包经 `return`、`mut` 形参或闭包体内写外层绑定带出围栏 guard，一律 `E0227`（含保守的 `M-ESC-02c`）。
   - `R3`：本次不改 `next/05` §5.2、`next/08` 的措辞。
   - `R4`（`D111`）：`mask` / `uncheck` 与 `rcheck` 同批（Batch 1）改成当前栈上的块，删除 `island` 表达式变体；FC-11 不需要。
   - `R5`：`E0326` 只管围栏取出的 guard；`k1`、`k4` 由 `fenceLocalOwner` 条件 ③ 报 `E0227`。
2. **卷首**加一行“用户裁定”，说明正文里“取 A / 取 B”两支按 A 执行，B 支保留作记录。

补丁只动卷首一行与 §9 表头、表尾一列，不动其他正文；附录 A、附录 B 不动。
