# 任务日志：T-20261207-memory-archive

> **任务**：按 [`archive_sop.md`](../../rules/archive_sop.md) §3 整理瘦身并刷新 [`MEMORY.md`](../../../MEMORY.md)，将过期原文原样迁出至 [`docs/memo/memory_archive_2026-12-07.md`](../../memo/memory_archive_2026-12-07.md) 并在 [`docs/memo/README.md`](../../memo/README.md) 登记
> **分支与提交**：`develop`（`docs(archive)` 提交 `af8f410b`）
> **状态**：✅ 自检通过（纯文档归档与摘要刷新，零代码语义改动，`docs/design/archive/` 零触碰）

---

## 1. 归档迁出清单（→ `docs/memo/memory_archive_2026-12-07.md`）

按 `archive_sop.md` §3 要求原样迁出，相对链接统一调整为 `docs/memo/` 基准，并在 `docs/memo/README.md` 索引表新增登记行：

1. **旧 §1（2026-12-06 当前状态原文）**：`v0.2` 规范净版重排完成态、`E47` 旧基线、未更新的 `M0.2.3` 启动前状态。
2. **旧 §3.3（`Arena` 块句柄 brand 旧版条文）**：已被 `S2.3-1b` + `R10` / `P-01` 正式规格与现行裁定取代的过渡表述。
3. **旧 §3.8（`R13` / `R15` 过程条文）**：阶段 1 / 阶段 2 过渡期的零散过程说明。
4. **旧 §6（2026-11-02—2026-11-22 历史里程碑）**：已由后续归档卷与验收报告固化，迁出至归档文档保留完整索引。

---

## 2. `MEMORY.md` 刷新与瘦身摘要

- **§1（当前状态，更新至 2026-12-07）**：同步 `Spec-Clean-Cutover` 完成、`M0.2.3` `C99-1`（`runtime/c99/` `libjenny_rt` + 双遗留项关闭）、`todo.md` & `docs/plan/archive/` 归档整理、编排器 `regress_only` + `--gc-fault` 选开档接入，以及下一步红牌清零单 → `P-40` → `C99-0`/`2a`/`2b`/`3`。
- **§2–§3（规范架构与关键裁定）**：统一为现行 `R01`–`R17` / `C01`–`C02` / `RT-Vol.1`–`07` 代号，清除过时的 `core/surface/next` 目录引用与重复条文。
- **§4–§5（环境、工具链与回归口径）**：同步 `E48` 回归项数口径、Windows Clang 18.1.8 / MSYS2 GCC + Linux 交叉构建要点与 `runtime/c99/` 位置。
- **§6（里程碑索引）**：精简为近期关键里程碑 + 指向 `docs/memo/memory_archive_2026-12-07.md` 等历次归档的一行索引。

---

## 3. 实测验证结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| `MEMORY.md` 体积变化 | `node compiler/tools/docs_audit.ts` | **37.9 KB → 17.5 KB**（上限 40.0 KB，减少 20.4 KB） |
| `MEMORY.md §1` 体积变化 | `node compiler/tools/docs_audit.ts` | **5.0 KB → 3.6 KB**（上限 8.0 KB） |
| 全仓核心文档链接检查 | `node compiler/tools/docs_audit.ts` | **退出码 `0`**，失效链接 **0 个**（243 个文件） |
| 变更文件断链专项检查 | `node compiler/tools/docs_links.ts \| Select-String "MEMORY\.md\|memory_archive_2026-12-07"` | **0 命中** |
| 只读归档区保护检查 | `git status -s -- docs/design/archive/` | **0 改动** |
| Git 钩子与标记校验 | `git commit` (`af8f410b`) | **一次通过** |
