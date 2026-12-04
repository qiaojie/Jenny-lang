# 开发日志：规范目录重组 V2（2026-10-25）

> 提案：[`../plan/spec_layout_reorg_proposal.md`](../plan/archive/spec_layout_reorg_proposal.md)（用户拍板：选 V2，拆除 `mvp/` 目录，MVP 只留索引）；新总索引：[`../design/specs/README.md`](../design/archive/v0.2-working-specs/specs/README.md)。

## 1. 结果

| 旧 | 新 |
| :--- | :--- |
| `docs/design/mvp/specs/{core,surface}/` | `docs/design/specs/{core,surface}/` |
| `docs/design/next/specs/` | `docs/design/specs/next/` |
| `docs/design/{mvp,next}/tests/` | `docs/design/specs/tests/` |
| 两份旧索引 | `docs/design/specs/README.md`（卷目与成熟度、MVP 范围索引、旧路径映射） |

- 卷号全部沿用（core/0N、surface/0N、next/0N），约 2100 处文字引用无需改动。
- 每卷页首新增“成熟度”行，取值按提案 §4.1 的初始状态：
  - core / surface 全部、next/00、08、09 为现行；
  - next/01、02、03 为候选；
  - next/04–07 为草案。
- AGENTS.md §1 第 4 条改写为“规范入口 + 目录不代表成熟度”，§5 第 4 条路径同步；MEMORY 同步。
- 根 `README.md` / `ROADMAP.md` 各只改一处链接路径（提案 Q3）。

## 2. 执行

1. **映射**：30 个文件逐一映射，两份旧 README 合并，`.gitkeep` 删除。映射表存为 `compiler/tests/surface/reorg_rename_map.json`。
2. **链接改写**：脚本按旧布局解析每个相对链接（含锚点与目录链接），换算成新布局下的相对路径，共改写 201 个 md 文件中 62 个文件的 410 处链接。原本就失效的 302 处（历史日志、归档计划、论文中的旧路径，以及代码里的 `...` 占位）保持原样，不计入本次。
3. **`git mv`** 保留历史，再写回改写后的内容。
4. **编译器与工具**：
   - `ebnf_sync`、`registry_sync`、`attributes/registry_sync` 的真值源路径；
   - 规范扫描目录改为显式的 core / surface / next 三组（`docs/design/specs/` 下还有 `tests/`，推演报告中的代码块不得当作规范正文）；
   - `tests/surface` 与 `tests/naming` 的语料目录、`tests/diagnostics` 的路径断言；
   - `spec_audit` 的扫描目录与卷号解析 `keyOf`。

## 3. 验证

- **内容零变化**：重组前语料快照（即 `post_1c.json`，同一文件）与重组后快照 `post_reorg.json` 按映射表换算路径后，44 个文件除行号外逐项相等（行号偏移来自新增的成熟度行）；两份被合并的旧索引无代码段、无围栏外旧写法。已固化为 `tests/surface` 用例。
- **链接**：全仓失效链接数重组前后都是 302（均为历史文档中的既有失效链接）；规范审计 D1 为 8，即原有的深层引用。
- 8 套件全绿（surface 24）、`grammar-check` / `diag-check` / `attr-check` 通过、seed_10 20/20、类型检查零新增。审计 D4 72 → 71、D5 179 → 176，来自旧索引删除与新索引替换。

## 4. 摩擦点

- **审计 D1 一度从 8 升到 165**：`spec_audit` 用正则从路径推卷号（`next/specs/NN_`），新路径匹配不上，于是把所有 next/0N 引用报为“不存在的卷”。改为按 `specs/(core|surface|next)/NN_` 解析后恢复为 8。
- **扫描目录不能直接换成 `docs/design/specs`**：该目录下还有 `tests/`，递归扫描会把推演报告里的代码块当作规范正文，改变语料和诊断引用统计。所有扫描点都改为三个卷组的显式列表，`tests/diagnostics` 增加断言：推演报告不属规范正文。
- **重组前快照与 post_1c 字节相同**：直接复用 post_1c，不另存重复文件。
- **`docs/design/specs/` 这个路径名在 v1 时代用过**：`docs/articles` 中有指向旧 v1 卷名的失效链接（如 `specs/11_…`）。新目录下的文件名与之不重合，那些链接仍是失效状态，不会被误指向新文件。
