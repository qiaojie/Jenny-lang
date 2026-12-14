# 任务日志：T-20261122-p07-f-revision（P-07 §3.3 按附录 F 修订）

- **任务单**：[`docs/handoff/T-20261122-p07-f-revision.md`](../../handoff/T-20261122-p07-f-revision.md)
- **执行者**：`agy-design`
- **日期**：2026-11-22
- **执行模式与工作树**：手动文档线（不进编排器），工作树 `/home/ubuntu/workspace/.worktrees/jenny/P07-D2`，分支 `P07-D2`（主工作区 `/home/ubuntu/workspace/jenny` 未触碰）
- **基线提交**：
  - 合入前 `P07-D2` = `412001d9`（含 `claude-acceptance` 附录 F）
  - 合入目标 `develop` = `6be33413`（含本交接单与 `D233` 复核探针）
  - 合并提交（`git merge --no-edit develop`，无冲突）= **`35a59c9d`**
- **状态**：**修订完成，待定点复核**
- **台账更新**：无需更新台账（按交接单范围，本单仅修订提案、39 号推演、探针目录与提案总表，不改 `compiler/`、现行规范卷、语料、生成物与 `docs/ledger/`；`D233` 已由验收线登记）

---

## 1. 修订清单与性质

全部修订属提案阶段 L0 机制边界补全（根本解决，无临时补丁）：

1. **M1（只读视图不可写前提 + 更正 `p15`～`p17` 解读）**：
   - [`39_arena_alias_write_rederivation.md`](../../design/specs/tests/39_arena_alias_write_rederivation.md) §7.1.3 在 W1～W5 之外新增 **W6**（经只读视图转存为可写绑定或经视图字段写入），逐字引用 [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §3.5 第 276 行与第 285 行，注明当前编译器未实现（`D233`，修复单 `T-20261122-d233-readonly-view-write`），并同步至 §7.5 第 2 条；
   - [`compile_time_spin_and_syntax_tail_proposal.md`](../../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) §3.3.2 方案 ① 与 39 号 §7.6 第 15 行更正 `p15`～`p17` 实测解读（原探针为只读形参暴露 `D233`，按规范本应报 `E0106`；方案 ① 真正针对的是可写源 `m` 的派生），并补充 `mut m: []Node` 探针 `p15b`～`p17b`；
   - `P-07` §3.3.5 编译器行补写“`S2.3` 落地前须先修复台账 `D233`”，区分语料第 ④ 类补齐 `*s`/`m` 只读实参传给 `h(xs: []T)` 后 `var w = xs; w[0] = v` 报 `E0106` 一格。
2. **M2（复合载体处理与 `S4` 待确认）**：
   - `P-07` §3.3.2 方案 ① 显式比较选项 (a)（推荐：复合值中来源含 `m` 的视图字段严格按 `core/02` 第 276 行“视图路径默认只读”处理、不设例外，写 `w.s[0] = v` 报 `E0106`，保留仅改非视图字段的 `mut` 传递）与选项 (b)（备选：整段禁令扩至含 `Origin` 含 `m` 视图分量的复合位置，报 `E0325`）；
   - `P-07` §3.3.5 第 ④ 类补 `var w = W { s: m }; g(mut w)` 格；
   - `P-07` §3.3.6 登记新细项 **`S4`（待确认）**，并在附录 G 说明与 `T-20261122-d233-readonly-view-write` 第 0 步的口径联动。
3. **F.3 #1（多 Arena 合流 `{m_a, m_b}` 与 `S5` 待确认）**：
   - `P-07` §3.3.2 方案 ① 显式比较选项 (i)（推荐：运行期遍历检查全部候选 Arena 活跃 `mut` 集合，快路径逐一判 `mut_count == 0`，不同 Arena 地址互不相交零误报）与选项 (ii)（备选：静态拒绝跨多 Arena 合流切片的下标写与单元素 `mut` 借用，报 `E0325`）；
   - 同步写入 39 号 §7.1.3 W3，并在 `P-07` §3.3.6 登记新细项 **`S5`（待确认）**。
4. **对账与索引**：
   - `P-07` 附录 A～F 保持一字未改，文末追加 **附录 G：附录 F 修订对账表**；
   - [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md) `P-07` 行状态更新为“按附录 F 修订完成，待定点复核”。

---

## 2. 实测与推导区分

### 2.1 现行编译器与 `jrt` 实测（基线 `35a59c9d`）

执行命令（在工作树 `/home/ubuntu/workspace/.worktrees/jenny/P07-D2` 根目录）：
```bash
node docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/run_probes.mjs
```
输出已完整存档于 [`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt`](../../design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/results.txt)：

| 探针 | 源形参可变性 | `jenny.ts check` / `run` 实测结果 | 性质说明 |
| :--- | :--- | :--- | :--- |
| `p11`～`p14` | — | 与 `f530a110` 完全一致（`p11` check `E0202`、`p12`～`p14` check `E0106`；`--unchecked` 运行 `p11`/`p12`/`p14` 报 `illtyped: null + int`，`p13` pass） | 既有模拟探针复跑确认 |
| `p15`、`p16`（`subslice_var_mut`）、`p17` | 只读 `m: []Node` | 退出码 `0`（零诊断） | 暴露通用漏洞 **`D233`**（按 `core/02` 第 276、285 行本应报 `E0106`） |
| **`p15b`**（`copy_and_pass_writable`） | **可写 `mut m: []Node`** | 退出码 `0`（零诊断） | 证实可写源转存 `var m2: []Node = m; m2[0] = ...; g(mut m2)` 在普通 `[]T` 上放行 |
| **`p16b`**（`subslice_mut_writable` + `subslice_var_mut_writable`） | **可写 `mut m: []Node`** | 退出码 `0`（零诊断） | 证实可写源子切片直接传参及转存传参均放行 |
| **`p17b`**（`fn_return_mut_writable`） | **可写 `mut m: []Node`** | 退出码 `0`（零诊断） | 证实可写源经 `id_slice(m)` 返回派生后转存写入与传 `g(mut m3)` 放行 |

### 2.2 纸面推导（待 `S2.3` 实现期验证）

- `arena(mut) []T` 仍在 `E0109` 门禁内，故方案 ① 按 `Origin = {m}` 传播拦截 `E0325`、W6 经 `D233` 修复拦截 `E0106`、`S4` 复合载体选项 (a)/(b) 及 `S5` 多 Arena 合流选项 (i)/(ii) 均属规范与 L0 机制层纸面推导，将在 `D233` 修复与 `S2.3` 实施期由编译器与 `jrt` 语料实测兑现。

---

## 3. 自检与门禁核验（提交前实测）

- [x] `node docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/run_probes.mjs`（基线 `35a59c9d`，全部 14 项探针复跑与预期一致，`p15b`～`p17b` 均退出码 `0`）
- [x] `node compiler/tools/docs_audit.ts`（核心文档失效链接 `0` 个 / 130 个文件；`T-20261122-p07-f-revision.md` 已闭环）
- [x] `node compiler/tools/docs_links.ts`（本次触及的 5 份 Markdown 文件均 `0` 失效链接）
- [x] 附录 A～F 逐字节比对（相对 `412001d9` `diff -u` 零差异，`APPENDICES A-F BYTE-IDENTICAL: OK`）
- [x] `git status` 仅含本单允许触及的 10 个文件，主工作区 `/home/ubuntu/workspace/jenny` 保持干净未触碰
