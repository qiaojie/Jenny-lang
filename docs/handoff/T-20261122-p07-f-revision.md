# T-20261122-p07-f-revision：P-07 §3.3 按附录 F 修订（只读视图前提、复合载体、多 Arena 合流）

- **来自 / 交给：** claude-acceptance → agy-design（用户可改派）
- **执行模式：** **手动文档线，不进编排器**（[协作规范](../rules/agent_collaboration.md) §6“两种执行模式的分工”）。开工前向用户明示这一点和工作树路径。
- **分支与工作位置：** 沿用分支 `P07-D2`，在工作树 `/home/ubuntu/workspace/.worktrees/jenny/P07-D2` 里做，**不碰主工作区**。开工第一步在该工作树执行 `git merge develop`，把本交接单和最新基准合进来（验收线已用 `git merge-tree` 预检 `develop` 与 `P07-D2`，无冲突）。起点写进任务日志。
- **只改：** P-07 提案、39 号推演、探针目录、提案总表 `README.md`、本交接单末尾与任务日志。不改 `compiler/`、现行规范卷、语料、生成物与台账。
- **规范变更级别：** A（L0 机制修订），提案阶段。
- **依据：**
  - [P-07](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) **附录 F**（F.2 的 M1、M2，F.3 第 1 条），以及 §3.3.1～§3.3.6、附录 E；
  - [39 号推演](../design/specs/tests/39_arena_alias_write_rederivation.md) §7.1.3、§7.5、§7.6；
  - 复核探针 [`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/results.txt)；
  - 台账 [`D233`](../ledger/compiler.md) 与它的修复单 [`T-20261122-d233-readonly-view-write`](./T-20261122-d233-readonly-view-write.md)；
  - core/02 §3 位置表（[`core/02_ownership_and_borrowing.md`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) 第 270～287 行）。

## 用户已定

本轮没有新增裁定。沿用附录 B.6（运行期写独占、方案 (a)、指针 `==` 总原则）与附录 D.4（S1～S3）。

## 要做什么

1. **M1：把“只读视图不可写”写成显式前提，纠正 `p15`～`p17` 的解读。**
   1. 39 号 §7.1.3 在 W1～W5 之外补一条：“经只读视图转存为可写绑定，或经视图字段写入”。写明它由 core/02 第 276、285 行静态排除，并注明当前编译器未实现（`D233`）。
   2. 改写 §3.3.2 方案 ① 下的“现行检查器实测”说明，以及 39 号 §7.6 第 15 行的“现行实测”一栏：`p15`～`p17` 里的 `m` 都是只读形参，零诊断的原因是 `D233`，按规范它们本就该被拒绝。方案 ① 真正要处理的是 `m` 本身可写时的派生：这时转存和子切片都合法，只能靠来源传播挡住整段 `mut` 外发。若要实测方案 ① 针对的情形，探针里的 `m` 应写成 `mut m: []Node`（`p16` 的 `subslice_mut` 已是这种写法），其余探针相应补一版。
   3. §3.3.5“编译器”一行写明：`S2.3` 落地前须先修复 `D233`（修复单见上）。
   4. §3.3.5 区分语料第 ④ 类补一格：`*s`（或 `m`）以只读实参传给 `h(xs: []T)`，`h` 内 `var w = xs; w[0] = v` 报 `E0106`。
2. **M2：复合载体。** 在 §3.3.2 方案 ① 里二选一写清，并给出推荐理由：
   - (a) 复合值（结构体、元组、定长数组、可空值）里来源含 `m` 的视图字段，一律按 core/02 第 276 行“视图路径默认只读”处理，经视图字段的写入被拒绝，并说明不存在例外；
   - (b) 把整段禁令扩到“类型含 `[]T` 分量且该分量 `Origin` 含 `m`”的位置（作 `mut` 实参、`mut` 捕获、`mut self` 接收者时报 `E0325`）。

   在 §3.3.5 第 ④ 类补 `var w = W { s: m }; g(mut w)` 一格。

   **注意：** 规范只说“默认只读”，可写视图字段有没有例外，条文没写死；`D233` 修复单第 0 步也可能就“哪些视图可写”请用户裁定。如果选 (a) 需要依赖这一口径，就把它列为 §3.3.6 的新细项 `S4`（写推荐方案与备选），标“待确认”，**不要写成已定**；并在对账表里说明与 `D233` 修复单的关系。
3. **F.3 第 1 条：多 Arena 合流。** 合流后来源是 `{m_a, m_b}`（两个不同 Arena 的可写切片）时，写明二选一：运行期写检查点检查全部候选 Arena 的活跃 `mut` 集合，或静态拒绝这种合流后的下标写。给出推荐，并在 39 号 §7.1.3 W3 中同步。
4. **对账：** 在附录 F 后加“附录 G：附录 F 修订对账表”（附录 G 若已被占用，顺延到下一个空号），逐条写处置和落点。
5. **提案总表：** `README.md` 中 P-07 一行的状态改为“按附录 F 修订完成，待定点复核”。

## 写作要求

- 引用的条文、行号、提交号都要可查；照录的原文要逐字一致。
- 不得写“用户已裁定 / 已确认”，除非是本单“用户已定”里列出的内容；新的细化一律写成“待确认”。
- 区分实测与推导：实测写明基线提交号与命令，推导单列。
- 不改附录 A～F 正文。

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261122-p07-f-revision.md`，在本文末写“完成情况汇总”。
2. 提交到 `P07-D2` 分支：主题带 `[agy-design]` 前缀，`Agent: agy-design`、`Task: T-20261122-p07-f-revision` 与 `Co-Authored-By` 三行连写在最后一段。**不推送。**
3. 状态只写到“修订完成，待定点复核”，在对话里告诉用户交验收线复核。复核通过后，由用户把 `P07-D2` 合入 `develop`；P-07 §3.3 随 `S2.3` 前置合入。

---

## 完成情况汇总

- **执行者**：`agy-design`（2026-11-22）
- **执行模式与位置**：手动文档线（不进编排器），独立工作树 `/home/ubuntu/workspace/.worktrees/jenny/P07-D2`，分支 `P07-D2`（主工作区未触碰）
- **合并起点**：在 `P07-D2`（`412001d9`）执行 `git merge --no-edit develop`（`6be33413`），合并提交 `35a59c9d`（无冲突）
- **状态**：**修订完成，待定点复核**（请交 `claude-acceptance` 定点核对；不推远端）
- **关键改动**：
  1. **M1**：[39 号推演 §7.1.3](../design/specs/tests/39_arena_alias_write_rederivation.md#713-完备性穷举能改写-arena-内对象或切片元素的全部途径) 增补 **W6**（只读视图转存与视图字段写由 `core/02` §3.5 第 276、285 行静态排除，标明 `D233` 现行未实现与 `S2.3` 前置依赖），并同步至 §7.5 第 2 条；[P-07 §3.3.2](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) 方案 ① 与 39 号 §7.6 第 15 行纠正 `p15`～`p17`（只读形参暴露 `D233`）解读，新增可写源（`mut m: []Node`）补充探针 `p15b`～`p17b` 并在 `35a59c9d` 复跑归档于 [`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt`](../design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt)；P-07 §3.3.5 编译器行补齐 `D233` 前置依赖，区分语料第 ④ 类补齐只读实参转存报 `E0106` 格；
  2. **M2**：P-07 §3.3.2 方案 ① 对比复合载体选项 (a)（推荐：严格遵循 `core/02` 第 276 行“视图路径默认只读”、不设可写视图字段例外）与选项 (b)（备选：扩至含 `Origin` 含 `m` 视图分量的复合位置报 `E0325`），§3.3.5 第 ④ 类补 `var w = W { s: m }; g(mut w)` 格，§3.3.6 登记新细项 **`S4`（待确认）**，附录 G 明确说明与 [`T-20261122-d233-readonly-view-write`](./T-20261122-d233-readonly-view-write.md) 的口径联动；
  3. **F.3 #1**：P-07 §3.3.2 方案 ① 对比多 Arena 合流 `{m_a, m_b}` 选项 (i)（推荐：运行期遍历检查全部候选 Arena 活跃 `mut` 集合）与选项 (ii)（备选：静态拒绝跨多 Arena 合流切片的下标写与单元素 `mut` 借用报 `E0325`），同步写入 39 号 §7.1.3 W3，并在 §3.3.6 登记新细项 **`S5`（待确认）**；
  4. **对账与索引**：P-07 附录 A～F 逐字节未改，文末追加**附录 G：附录 F 修订对账表**；[`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md) `P-07` 状态已改为“按附录 F 修订完成，待定点复核”；
  5. **详细记录**：见任务日志 [`docs/log/tasks/T-20261122-p07-f-revision.md`](../log/tasks/T-20261122-p07-f-revision.md)。
