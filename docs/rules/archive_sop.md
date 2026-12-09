# 归档 SOP

> **何时读**：阶段或里程碑收尾时；`node compiler/tools/docs_audit.ts` 报警时。
> **状态**：📋 草案（2026-11-03），首轮归档已按此执行。
> **执行方式**：作为一个独立任务做，提交类型 `docs(archive)`，不和功能改动混在一起。

---

## 1. 什么时候做

- 每个阶段或大切片验收通过之后。
- `docs_audit` 报 `MEMORY.md` 超限，或列出待归档的计划之后。

## 2. 计划文档

**归档条件（同时满足）：**
1. 状态是已完成或已验收，并且**验收线确认过**。
2. 没有进行中的切片还依赖它。

**不归档：** 总计划和路线（`next_full_implementation_plan.md`）、进行中的计划（持续维护的台账统一存放在 `docs/ledger/`，不在 `docs/plan/` 下归档）。

**怎么做：**
运行 `node compiler/tools/docs_links.ts --move docs/plan/<文件> docs/plan/archive/<文件>`。它会移动文件，并改写全仓的链接和行内路径；`docs/design/archive/` 是只读证据存档，不改。之后用 `docs_audit` 确认核心文档没有失效链接。

**状态行统一写法：** `📋 待实施`、`🚧 进行中`、`🔎 自检通过，待独立验收`、`✅ 已验收`、`⏸ 暂缓`。只有验收线能写 `✅ 已验收`。

## 3. MEMORY.md

**上限：** 全文 40 KB，§1 “当前状态” 8 KB。超限就归档。

| 内容 | 放哪里 |
| :--- | :--- |
| 进行中的切片、下一步、未决项 | §1，每条尽量一两行，细节用链接 |
| 完成的里程碑 | §6 一行索引，原文移到 `docs/memo/` |
| 现行语言裁定的提要 | §3；细则在规范卷，不在这里展开 |
| 被取代的裁定、过程记录 | `docs/memo/`，不和新说法并存 |

**怎么做：**
1. 原文一字不改地移到 `docs/memo/memory_archive_<日期>.md`，并在 `docs/memo/README.md` 登记范围。
2. §6 留一行：结论加链接。
3. 更新 `MEMORY.md` 的“最后更新”。

归档内容只作历史查证，不作现行依据，也不再修改；修复失效链接除外。

## 4. 日志、报告和交接文档

| 内容 | 处理 |
| :--- | :--- |
| `docs/log/`、`docs/log/tasks/`、`docs/tests/` | 不归档，它们本身就是记录。确需移动或改名 `docs/tests/` 下文件时，先 `rg -n "docs/tests/" compiler tools` 查引用：常驻用例与工具直接读其中一些文件（如 `exec_tests.ts`、`c99/p1b_codegen_tests.ts`、`soundness_matrix.ts`、转换网格生成器），移走会让门禁变红（2026-12-09 补） |
| `docs/ledger/` | 现行台账里已关闭的条目（状态轨迹已追加“已验收”“已关闭”“已回填”）、已退役的临时措施，归档到同模块归档台账（编译器：`compiler.md` → `compiler_archive.md`；规范缺口：`spec_gap_ledger.md` → `spec_gap_ledger_archive.md`）：卡片模式将总览行与整张 `### <ID>` 卡片一并剪切到归档对应节（`## 总览` 与 `## 条目详情（已关闭）`），表格模式（含临时措施）整行剪切到归档对应表末尾；状态轨迹原样保留，在现行台账“变更记录”记一行；部分关闭、还有余项的条目留在现行。单独一个 `docs(archive)` 提交，`preflight` 第 7 项按编号跨文件核对 |
| `docs/handoff/` | 阶段收尾时，把已闭环（有完成情况汇总，需要验收的还要有验收结论）的文档用 `docs_links.ts --move` 移到 `docs/handoff/archive/`（[`agent_collaboration.md`](./agent_collaboration.md) §4） |

## 5. 检查命令

```bash
node compiler/tools/docs_audit.ts        # 核心文档体积和链接、待归档计划、未闭环的交接文档、提交标记
node compiler/tools/docs_audit.ts --all  # 另外列出全仓失效链接
```

**失效链接批量处理：**

```bash
node compiler/tools/docs_links.ts        # 列出能确定的修复、有多个候选的、找不到目标的
node compiler/tools/docs_links.ts --fix  # 应用能确定的修复，其余由人判断
```

只有目标能唯一确定时才自动修。代码块和行内代码里的链接是示例，不算失效。

退出码 1 只在核心问题时出现：`AGENTS.md`、`MEMORY.md` 超限，或者 `AGENTS.md`、`MEMORY.md`、`docs/rules/`、`docs/handoff/` 里有失效链接。其余只提示，由人判断。

## 6. 设计归档目录 `docs/design/archive/`

> 用户 2026-12-02 拍板（`SC-Q1 = A`，[归档方案](../plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md)）。守卫实现在 `tools/preflight.ts`（`pre-commit`、`commit-msg` 钩子与 preflight 第 3 项共用）。

| 改动 | 处理 |
| :--- | :--- |
| 修改、删除、改名移出已入库的归档文件 | 任何提交都拒绝（含 `docs(archive)` 与人工提交；修失效链接也不例外） |
| 向已入库的归档子目录追加文件 | 拒绝 |
| 向还不存在的子目录 `docs/design/archive/<新子目录>/` 新增或 `git mv` 迁入 | 只放行主题为 `docs(archive): …`（可带 `[<Agent>]` 前缀）的提交 |

- **一个归档子目录一次提交写全**：它一旦入库就不能再追加或改字。提交后发现要返工，撤销该提交重做（`git reset --soft`），不叠加修补提交。
- **迁入并改链接**：`node compiler/tools/docs_links.ts --move --into-archive <旧路径> <docs/design/archive/新子目录/…>`。它改写归档外的引用；同批已迁入、尚未提交的归档文件一并改，已入库的归档文件零修改。需要原样保存的快照，在全部迁移做完之后再复制。
- 应急跳过仍是 `JENNY_SKIP_HOOKS=1`，事后 preflight 第 3 项会照样拦下。

