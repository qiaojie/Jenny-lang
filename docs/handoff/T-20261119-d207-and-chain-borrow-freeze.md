# T-20261119-d207-and-chain-borrow-freeze：`&&` 链里 `is` 的借用绑定冻结被测值（D207）

- **来自 / 交给：** claude-acceptance → antigravity-noen（用户 2026-11-19 定：排在 `T-20261119-d201-d199-paired` 之前，现在就做）
- **分支和起点：** 分支 `fix-1118`，起点是本文档所在提交（接在 `65abfa7d` 之后）。不另拉分支，不直接提交在 `develop` 上，不改写已有提交。
- **必读：**
  - 台账 `D207`（[`docs/tests/2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md)）；
  - [验收报告](../tests/2026-11-19_checker_minors_acceptance.md) §3.1；
  - 探针 [`2026-11-19_checker_minors_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/)；
  - [实施 SOP](../rules/implementation_sop.md) §3（G0～G4）、§4、§4.1、§5；
  - [架构图纸](../rules/compiler_architecture_guide.md) 中借用 IR（`verify/borrow_cfg/`）与 `ownership_checker` 的部分。
- **规范依据：**
  - core/02 §4.1：借用绑定 $b$ 存活期间宿主被锁定，禁止对宿主做 `own`、`mut`、重新赋值；只有 `UniqueMove` 载荷的绑定锁宿主，`TrivialCopy` 载荷是复制、不锁。
  - core/02 §4.3：`D158` 那一段。
  - next/00 优先级表第 10 级、§5 第 394 行：`&&` 左侧 `x is P(v)` 的绑定传给右侧。

  三条合起来可以推出：右侧求值期间，`v` 存活，宿主被锁定。**不需要改规范。**
- **结构设计卡：** 不适用。预计只改一处构造点，见下文“定位”。改动面如果超出这一处，按停点 2 处理。
- **停点：** 逐条读完“要做什么”再开工。停点要求必须遵守（前两单各漏读过一次停点）。

## 问题

`e` 是 `UniqueMove` 枚举（`enum E { A(Vec<i64>, i64), B }`），下面几种写法检查器都接受，运行时出错：

| 写法 | `jrt` |
| :-- | :-- |
| `val b: bool = e is E.A(v, k) && sink(own e) && v.len() > 0` | `STALE_REF` |
| `if e is E.A(v, k) && sink(own e) && v.len() > 0 { … }` | `STALE_REF` |
| `if e is E.A(v, k) && sink(own e) { return v.len() }` | `STALE_REF` |
| `… && m(mut e) && v.len() > 0`，`m` 里写 `e = E.B` | `illtyped` |

同样的写法放在 `match` 臂守卫里，或者把 `sink(own e)` 写进 `if` 体，都报 `E0202`（探针 `x_match_guard`、`x_body`）。只有 `&&` 链的右侧漏了，条件位和值位置都是这样。起点就有。

## 定位（验收线读代码所见，供参考，以你实测为准）

`verify/borrow_cfg/build.ts` 的 `andBranch`：`&&` 收成 `branch`，右臂开头只把左侧 `collectCond` 收集到的 **`own`（`consume`）绑定**按借用登记（`D158` 的修法：`filter((b) => b.borrow === "consume")`）。左侧**不带 `own` 的借用绑定**没有在右臂登记，所以右侧对宿主做 `own`、`mut` 时，看不到冻结。

`buildCondBcExpr`（`if` / `while` / `guard` 条件）和 `buildBcExprNode` 的 `BinaryExpr`（值位置）都经 `andBranch`，所以预计**一处改动同时覆盖条件位和值位置**。

## 要做什么

1. **先写修复表（停点 1）。** 按 SOP §4 的格式写进任务日志，然后再动代码。“同类路径全集”要列出：
   - `is` 的绑定流入“之后的求值”的所有构造点：`if`、`while`、`guard` 条件里的 `&&` 链，值位置的 `&&` 链，括号分组，多层左结合链 `a is P(v) && b is Q(w) && …`，右结合嵌套 `a is P(v) && (f && g)`；
   - `match` 臂守卫里的 `&&`；
   - 已经正确的对照：`if` 体、`match` 守卫。

   每条写明现状（实测码）和修后期望。
2. **修法（建议，你可以换，但要在修复表里说明理由）：** 在 `andBranch` 里把左侧的**全部**绑定登记进右臂：借用绑定按原样（`bindStmt(b, b.hostExpr)`），`own` 绑定照旧按 `deferredOwn` 借用登记。登记用的是同一个 `bindStmt`，所以载荷四分流（`TrivialCopy` 不锁等）自动沿用 `if` 体的口径，不要另写判定。修后右侧对宿主做 `own`、`mut` 或覆写，报 `E0202`，与 `if` 体、`match` 守卫同口径。
3. **成对同构网格（本单的主要验收矩阵）。** 每格写两种形态：A `if L { if R { 体 } }`，B `if L && R { 体 }`。期望 A、B 的诊断码相同（A 是已经正确的参照）。格子要覆盖以下几个维度：
   - **左侧绑定的载荷类别：** `UniqueMove`（`Vec`）、`TrivialCopy`（`i64`，宿主仍是 `UniqueMove` 枚举，例如 `E.C(k)`）、`String`、视图（`str` 载荷，如果可写）；
   - **右侧对宿主的操作：** 只读使用、`own` 移交、`mut` 出借、`mut` 方法；
   - **之后是否使用绑定：** 右侧的后续操作数里用、体里用、不用；
   - **位置：** 条件位 `if`、`while`、`guard`（这三种 A 形态分别写对应的嵌套）、值位置 `val b = L && R`（期望与 `if` 条件位相同）。

   格数和每格期望写进日志。网格落成单元测试或工具都可以，要进 `regress`，进哪一项由你定，在日志写明。B 形态里 A、B 码不同的格就是红格。
4. **语料：** 上面 4 个探针写法转为 `E0202` 反例（从 `E0202` 目录下一个空号起）。至少 2 条正例（`mode: run`，断言能区分对错的值）：
   - 右侧只读使用 `v` 和 `e`：`e is E.A(v, k) && v.len() > 0 && k == 1`；
   - `TrivialCopy` 绑定之后移交宿主：`e is E.C(k) && sink(own e) && k > 0`，宿主是 `UniqueMove` 枚举。这一格以 A 形态的实测为准。A 形态如果也报，说明“不用的借用绑定是否锁宿主”有现行口径，照 A 写期望，不要自己改口径。
5. **运行验证：** 4 个探针修后都被拒；正例用 `jrt` 跑通。

## 停点

1. **修复表写完之前不改代码**（第 1 条）。
2. **改动面超出预期就停下报告**：需要改 `andBranch` 以外的构造点、`ownership_checker` 的判定，或者需要新增 IR 节点种类、旁注表、按语法形状分派。写清原因，等用户确认再继续。
3. **A 形态本身有错就停下报告，不在本单扩大范围**：网格里如果发现 A 形态（`if` 体嵌套）也接受、而 `jrt` 报违例，按新发现登记，报告给用户。
4. **影响面越界就停下报告**：`impact_scan` 在 `library/`、`benchmarks/` 或既有语料上出现新增拒绝。预期的新增拒绝只有 `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/` 里的 `D207` 探针（`h200_chain_move`、`h200_cond_move`、`h200_cond_mut`、`h200_mutborrow`、`x_cond_body`、`x_mut_write`），其余 docs 探针有变化要逐条对上台账。
5. **觉得要改规范文字就停下报告**：不要动手改，等用户裁定。

## 不做什么

- 不改规范。
- 不碰 `D208`（复合赋值叠报）、`D209`（`activeCandidateSets` 平行状态）。
- 不碰配对一致性单（`T-20261119-d201-d199-paired`）的内容。
- 不改 `||`、`!` 下面 `is` 绑定的作用域规则（`D159` 已定，那些位置的绑定没有作用域）。
- 不改 `jrt`：本单是检查器漏拒，运行时的行为是对的。

## 完成标准

- **先红后绿：** 新语料、网格先在起点跑红，红格数写进日志；修后全绿。
- **门禁：** `regress` 全绿（含 E39），`--catalog` 一致；E23、E24 健全性缺陷 0 / 0；另跑一个新 fuzz 种子，结果 0 / 0，种子号写进日志。
- **影响面：** `impact_scan` 全仓跑一遍，新增拒绝、新增接受逐条对上台账（见停点 4）。
- **撤回变异：** 至少 2 刀，在导出副本上做，都要变红。例如撤回 `andBranch` 的登记，或者只登记 `UniqueMove` 以外的绑定。
- **修法性质：** 写明是根本、补丁还是临时；`patch_census` 逐列说明增减。预期不增加按语法形状分派的行，也不增加旁注表。
- **G4：** 在提交态导出副本上跑（SOP §5 的命令），日志只写这一步跑出的数字。本单不改 `state_scan`、`state_guard`、`regress`、`spec_corpus`，不要求 `--full`；如果改了其中任何一个，要跑 `--full --with-cli`。

验收线另有一批没有公开的留出探针。

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261119-d207-and-chain-borrow-freeze.md`：修复表、红格、网格格数、G4 数字、变异、`impact_scan` 逐条对账。
2. 在本文末写“完成情况汇总”。台账 `D207` 改为“已修，待独立验收”，写上提交号。
3. 提交带 `[antigravity-noen]` 前缀和 `Agent: antigravity-noen`、`Task: T-20261119-d207-and-chain-borrow-freeze` 标记，不推送。
4. 状态只写到“自检通过，待独立验收”。告诉用户结果，下一步交验收线（`claude-acceptance`）。

---

## 完成情况汇总

- **状态：** 自检通过，待独立验收（下一步交 `claude-acceptance`）。
- **实现提交：** `bf7b55b2`（分支 `fix-1118`，起点 `0c608d70`）；任务日志见 [`docs/log/tasks/T-20261119-d207-and-chain-borrow-freeze.md`](../log/tasks/T-20261119-d207-and-chain-borrow-freeze.md)。
- **改动与修法性质：** 仅修改 `compiler/src/verify/borrow_cfg/build.ts` 中 `andBranch` 一处，将 `collectCond(leftExpr)` 收集到的全部绑定登记进 `&&` 右臂（`own` 绑定仍按 `deferredOwn` 借用登记，普通借用绑定按 `bindStmt(b, b.hostExpr)` 原样登记），复用 `checkBind` 载荷四分流口径。修法性质：**根本**；`patch_census` 7 列全部 `0` 增减（`51 / 22 / 6 / 271 / 103 / 36 / 9`）。
- **测试与语料：**
  - 新增成对同构网格 `compiler/tests/sema/and_chain_borrow_grid_tests.ts`（接入 E9 语义门禁），共 **180 格**（核心 176 格 + 括号/左结合/右结合/`match` 守卫 4 格）；起点跑红 **70 格**，修后 **180 / 180 全绿**。
  - 新增语料 6 条：`E0202-N68`～`N71`（起点 4/4 跑红，修后全报 `E0202`）与 `E0202-P24`、`E0202-P25`（`mode: run`，`jrt` 均 `pass`）。
- **G4 导出副本自检（`git archive bf7b55b2`）：**
  - `regress` **39 / 39**（129.7s），`--catalog` 309 / 309 一致；E16 1688 条（run 1632/1632）；E23、E24 健全性缺陷 **0 / 0**；新 fuzz 种子 `20261192`（`--n 3000`）健全性缺陷 **0 / 0**、R5b 0。
  - 全仓 `impact_scan`（`0c608d70` ↔ `bf7b55b2`）：可比 3505，相同 3499，新增接受 0，其他变化 0，新增拒绝 6 条全部为停点 4 预期的 6 个 `D207` 探针。
  - 导出副本 2 刀撤回变异全红（撤回 `andBranch` 过滤红 70 格；值位 `&&` 绕过 `andBranch` 红 13 格）。
- **未触发停点：** 停点 1～5 均未越界。

## 验收结论

- **结论：** 通过
- **Agent 和时间：** claude-acceptance，2026-11-19
- **依据：** [验收报告](../tests/2026-11-19_d207_acceptance.md)，对象提交 `bf7b55b2`、`5abe6031`。修法性质为根本：只改了 `andBranch` 一处，`patch_census` 不变。实测：`regress --full --with-cli` 39 / 39；`impact_scan` 新增拒绝 6 条，正好是预期的 6 个探针；新种子 `20261193` 缺陷 0 / 0；验收线另做的一刀变异使网格红 37 格；留出探针 23 个全部符合。没有新登记项。
