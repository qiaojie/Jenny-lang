# T-20261119-memory-archive：MEMORY.md 超限归档

- **Agent：** claude-acceptance
- **状态：** ✅ 已完成
- **来源：** 用户 2026-11-19 直接交代（“把过期的 MEMORY 做一下归档”）；[归档 SOP](../../rules/archive_sop.md) §3
- **分支和起点：** `fix-1118`，`9aba1477`

## 做了什么

- 归档前 `docs_audit`：`MEMORY.md` 56.4 KB（上限 40 KB）、§1 30.3 KB（上限 8 KB）。
- §1 全文一字不改地移到 [`docs/memo/memory_archive_2026-11-19.md`](../../memo/memory_archive_2026-11-19.md)，相对链接改为从 `docs/memo/` 出发；归档前后正文逐字比对一致。`docs/memo/README.md` 已登记。
- §1 改写为只记当前状态：当前分支、开工顺序、并行文档线、已有交接单未派的任务、台账待排期项（开放项以 R15 台账为准）、vNext、路线与编译器、其他未决、`formal` 线。
- “路线”“规范”两条是长期有效的背景，原文移到 §2 开头。
- §6 补 S2.2、S2.1c 两条里程碑和本次归档索引；“最后更新”改为 2026-11-19。§3～§5 未动。

## 验证

`node compiler/tools/docs_audit.ts --all`：`MEMORY.md` 31.5 KB、§1 3.6 KB，都在限内；核心文档失效链接 0；新档案没有失效链接。

## 没做 / 交接

- `docs/plan/` 里待归档的计划、`docs/handoff/` 里已闭环的交接文档没有动：SOP 要求阶段收尾时再移，`fix-1118` 还在进行中。
- §3 现行裁定提要有 10 KB 以上，没有超限，这次没有压缩。
