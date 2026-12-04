# vNext 内存模型缺位三卷草案计划

> **状态**：v1.0（2026-10-23 创建）
> **输入依据**：用户裁定（2026-10-23 对话）："在 next 中把规范中还没有方案的内存模型补上，先生成草案，供稍后评审和推演"
> **缺口登记出处**：[`../design/mvp/specs/core/00_memory_model.md`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) 附录 B 第 1/3/5 条 + §6

---

## 1. 定位与边界

- 三卷落盘于 `docs/design/next/specs/`，编号 04/05/06，与现有 00–03 平级；
- **草案 = 评审与纸面推演对象，不是实现依据**；页首标注验证状态与出处，沿用现有 next 卷格式；
- **不改动任何现有规范卷**（mvp/ 与 next/00–03 均不动）；交叉引用按目标路径相对链接；
- 命名提案（[`./naming_unification_proposal.md`](../backlog/naming_unification_proposal.md)）未拍板，草案**沿用现行符号**（`*T`/`^T`/`*in(arena) T`），不抢先换记号。

## 2. 三卷范围与选材

| 卷 | 目标文件 | 主要选材 | 性质 |
| :--- | :--- | :--- | :--- |
| **04 Arena 双轨** | `next/specs/04_arena.md` | next/03 §3.2（机制出处）；core/00 §1 域表/§4.1 Arena 行；core/03 §1.3（视图元素容器 deferred 与回归条件）+ 附录 A（`{arena}` 根、跨区域写入先序律）；archive 旧卷 §5.2 | **固化已有机制**为专卷 |
| **05 Handle 与运行期借用** | `next/specs/05_handle_and_runtime_borrow.md` | [`./mvp_spec_remediation_plan.md`](mvp_spec_remediation_plan.md) §7/§8（权威方案）；[`../design/next/tests/04_handle_runtime_borrow_dry_run.md`](../../design/specs/tests/04_handle_runtime_borrow_dry_run.md)（推演建议）；core/00 §6 | **固化已落锤裁定**；推演建议标 🔬 待拍板 |
| **06 域际边界** | `next/specs/06_domain_boundary.md` | core/00 §4.1 铁律 2/4、附录 B 第 1/5 条；core/04 §5.3；core/03 附录 A；surface/02 FFI 骨架 | Part A 跨域迁移 API = **新提案**（无已落锤裁定，全节标 🔬）；Part B 外来内存细则 = 骨架细化 |

## 3. 撰写纪律

1. **已落锤裁定忠实固化，禁止发明新语义**；唯一例外是 06 卷 Part A（跨域迁移 API 无既有方案，作为候选提案明确标注）；
2. 待拍板项一律 🔬 标注并指回 core/00 附录 B 条目编号；
3. 每卷自带"附录：待拍板清单"，与 core/00 附录 B 双向可追；
4. Jenny v2.0 语法铁律适用于全部示例代码（禁 `&T`/`<'a>`、`own`/`mut` 显式、`if x is P`、`@spin`）；
5. L2 措辞（"零开销/100%"）一律降级为"目标值（待实测）"；
6. 仓库内 `.md` 链接一律相对路径。

## 4. 交付物与验收

1. 三卷草案 + `next/specs/README.md` 索引更新；
2. 开发日志（`docs/log/2026-10-23_next_memory_volumes_draft.md`）+ MEMORY.md 条目；
3. 验收口径：三卷与 core/00 域表/铁律/附录 B 零冲突；每条 🔬 能指回附录 B 或 04 推演条目；已落锤裁定逐条可溯源到方案 §7/§8 或 next/03；
4. 评审与纸面推演是下一轮任务（产出落 `docs/design/next/tests/`）。

## 5. 显式不做

- 不拍板任何 🔬 项；不改记号（命名提案独立流程）；不动现有卷；
- 不做 FFI 完整章节（`bindgen-c`/调用约定/回调细节仍随 FFI 专章，本批只补内存模型向骨架）；
- 不做推演与评审。
