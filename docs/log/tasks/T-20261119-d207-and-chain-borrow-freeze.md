# 任务日志：T-20261119-d207-and-chain-borrow-freeze

- **任务：** `T-20261119-d207-and-chain-borrow-freeze`（`&&` 链里 `is` 的借用绑定冻结被测值，台账 `D207`）
- **分支 / 起点：** `fix-1118` @ `0c608d70`
- **实现提交：** `bf7b55b2`
- **执行者：** `antigravity-noen`
- **状态：** 自检通过，待独立验收

---

## 1. G0 开工检查

- 分支：`fix-1118`（起点 `0c608d70`，接在 `9aba1477` 交接单提交之后）。
- 工作区状态：仅 `jenny.code-workspace` 有工作区本地未暂存改动（未触碰、未暂存），其余干净。
- 起点全量 `regress` 基线（`node tools/regress.ts`）：**39 / 39 项通过**，总耗时 90.4 秒；E16 1682 条（run 1626/1626、gap 52、known 4）；E23、E24 健全性缺陷 0 / 0；E37 15 项一致；E39 71 格不符 0。

---

## 2. G1 修复表（停点 1，改代码前写定）

### 2.1 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `D207`（Major，运行违例 `STALE_REF` / `illtyped`） | 借用 IR 构造缺失：`borrow_cfg/build.ts` 的 `andBranch` 只把 `collectCond(leftExpr)` 中 `b.borrow === "consume"` 的 `own` 绑定登记进 `&&` 右臂，漏掉了非 `own` 的借用绑定（`b.borrow === "borrow"`），导致右侧求值期间 `ownership_checker` 看不见这些绑定的 `lockSrc` / `origin` | 见 §2.2 全集表（8 条 `&&` 链路径 + 2 条已正确对照） | 在 `borrow_cfg/build.ts` 的 `andBranch` 中将 `collectCond(leftExpr)` 收集到的**全部**绑定登记进右臂：`b.borrow === "consume"` 仍按 `{ ...b, borrow: "borrow", deferredOwn: true }` 登记，普通借用绑定按 `bindStmt(b, b.hostExpr)` 原样登记；载荷四分流（`UniqueMove` 锁宿主、`TrivialCopy` / `SharedValue` 不锁、视图按 `origin` 锁源）全部复用 `checkBind` 的既有口径 | **根本**（规则唯一定义处在 `borrow_cfg/build.ts:andBranch`，所有 `&&` 条件位与值位置共用此构造点；不新增按语法形状/具体类型/位置的特判，不新增旁注表或侧信道状态，特判净减 1 处 `.filter(...)`） | `compiler/tests/sema/and_chain_borrow_grid_tests.ts`（176 格成对同构网格 + 4 格结构形态，接入 E9）；`E0202-N68`～`N71`（4 条反例）与 `E0202-P24`～`P25`（2 条 `mode: run` 正例） | 已关闭（待独立验收） |

### 2.2 同类路径全集（起点 `0c608d70` 实测 vs 修后 `bf7b55b2` 实测）

全部路径通过 `borrow_cfg/build.ts` 中 `buildCondBcExpr`（条件位：`if` / `while` / `guard`）或 `buildBcExprNode` 的 `BinaryExpr("&&")`（值位置、`match` 臂守卫），统一汇入 `andBranch`；Core AST 在 `core/lower.ts` 已剥除 `GroupExpr`，故括号分组透明。

| # | 路径 | 构造点 | 起点实测码 | 修后期望 / 实测码 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `if` 条件 `&&` 链：`if e is E.A(v, k) && sink(own e) && v.len() > 0 { ... }` | `IfExpr` → `buildCondBcExpr` → `andBranch` | 零诊断（漏拒） | `E0202` / `E0202` |
| 2 | `while` 条件 `&&` 链：`while e is E.A(v, k) && sink(own e) && v.len() > 0 { break }` | `WhileStmt` → `buildCondBcExpr` → `andBranch` | 零诊断（漏拒） | `E0202` / `E0202` |
| 3 | `guard` 条件 `&&` 链：`guard e is E.A(v, k) && sink(own e) && v.len() > 0 else { return 0 }` | `GuardStmt` → `buildCondBcExpr` → `andBranch` | 零诊断（漏拒） | `E0202` / `E0202` |
| 4 | 值位置 `&&` 链：`val b: bool = e is E.A(v, k) && sink(own e) && v.len() > 0` | `BinaryExpr("&&")` → `andBranch` | 零诊断（漏拒） | `E0202` / `E0202` |
| 5 | 括号分组：`if (e is E.A(v, k)) && sink(own e) && v.len() > 0 { ... }` | `GroupExpr` 已剥除 → `andBranch` | 零诊断（漏拒） | `E0202` / `E0202` |
| 6 | 多层左结合链：`if e1 is E.A(v1, k1) && e2 is E.A(v2, k2) && sink(own e1) && ...` | 嵌套 `andBranch` + `collectCond` 递归 | 零诊断（漏拒） | `E0202` / `E0202` |
| 7 | 右结合嵌套：`if e is E.A(v, k) && (true && sink(own e)) && v.len() > 0 { ... }` | 外层 `andBranch` 入栈后进内层 `andBranch` | 零诊断（漏拒） | `E0202` / `E0202` |
| 8 | `match` 臂守卫里的 `&&`：`_ if e is E.A(v, k) && sink(own e) && v.len() > 0 -> 1` | `MatchExpr` 守卫 → `buildBcExpr` → `andBranch` | 零诊断（漏拒） | `E0202` / `E0202` |
| 9 | 对照：`if` 体：`if e is E.A(v, k) { if sink(own e) { return v.len() } }` | `IfExpr` → `isBindStmts` | `E0202`（已正确） | `E0202` / `E0202` |
| 10 | 对照：`match` 守卫：`E.A(v, k) if sink(own e) && v.len() > 0 -> 1` | `MatchExpr` → `bindStmt` | `E0202`（已正确） | `E0202` / `E0202` |

### 2.3 成对同构网格设计（进 `regress` E9 语义门禁）

落在 `compiler/tests/sema/and_chain_borrow_grid_tests.ts`，由 `compiler/tests/sema/run_tests.ts` 引入，进 `regress` 的 **E9（语义）** 门禁。

- **维度：**
  - 载荷类别（4）：`unique`（`E.A(v, k)` 中 `v: Vec<i64>`）、`trivial`（`E.C(k)` 中 `k: i64`，宿主仍为 `UniqueMove` 枚举 `E`）、`string`（`E.S(s)` 中 `s: String`）、`view`（`EV.V(h.view()) is EV.V(sv)` 中 `sv: str`，操作源 `Holder` 实例 `h`）。
  - 右侧对宿主/源的操作（4）：`read`（只读）、`own`（移交）、`mut_arg`（`mut` 出借）、`mut_method`（`mut self` 方法）。
  - 绑定后续使用（3 / `val` 2）：`rhs_use`（右侧后续操作数使用）、`body_use`（体内使用，仅 `if`/`while`/`guard`）、`no_use`（不使用）。
  - 位置（4）：`if`、`while`、`guard`（各 4×4×3 = 48 格）、`val`（4×4×2 = 32 格，A 形态参照 `if` 条件位）。
- **每格期望：** `(payload === "unique" || payload === "view") && op !== "read"` 期望 `["E0202"]`，其余（`trivial`、`string`、或 `op === "read"`）期望 `[]`；同时强制断言 A 形态本身符合期望且 A、B 诊断码集合完全一致。
- **总格数：** 核心 176 格 + 结构形态 4 格（括号分组、多层左结合链、右结合嵌套、`match` 臂守卫 `&&`）= **180 格**。

---

## 3. G2 先红实测（起点 `0c608d70`）

在未修改 `compiler/src/` 时运行新增测试与语料：
- **成对同构网格：** **180 格中红 70 格**（A 参照全部符合预期 0 不符；B 形态漏报 `E0202` 70 格 = `if`/`while`/`guard` 3×2×3×3 = 54 + `val` 1×2×3×2 = 12 + 结构形态 4）。
- **新增规范语料（6 条）：** `E0202-N68`、`E0202-N69`、`E0202-N70`、`E0202-N71` **4 条全部跑红**（期望 `E0202`，实际 `-`）；`E0202-P24`、`E0202-P25` 2 条正例通过。

---

## 4. G3 实现与运行验证

- 仅修改 `compiler/src/verify/borrow_cfg/build.ts` 中 `andBranch` 一处构造点（+12/-5 行），未动 `ownership_checker`、`jrt`、规范或任何其他编译器源码。
- 修后验证：
  - 成对同构网格：**180 / 180 格全绿**（核心 176 格 + 结构形态 4 格）。
  - 规范语料 `E0202`：6 条新增语料全绿（`run 1632/1632`）。
  - 验收探针目录（`docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/`）：`h200_chain_move`、`h200_cond_move`、`h200_cond_mut`、`h200_mutborrow`、`x_cond_body`、`x_mut_write` 全部报 `E0202`；`h200_chain_use` 零诊断。
  - `jrt` 运行正例：`E0202-P24`（`--fn good`）`✓ good：pass`；`E0202-P25`（`--fn good`）`✓ good：pass`。

---

## 5. G4 提交态自检、影响面与撤回变异（基于 `git archive bf7b55b2` 导出副本）

### 5.1 门禁实测

| 项 | 结果 |
| :--- | :--- |
| `node tools/regress.ts`（导出副本） | **39 / 39 项通过**（总耗时 129.7 秒） |
| `node tools/regress.ts --catalog`（导出副本） | 出处 309 个 ID，清单 309 个 ID，一致 |
| E9（语义） | 通过（含 D207 180 格成对同构网格 + FC-10） |
| E16（规范语料） | 1688 条：run 1632/1632、gap 52、known 4 |
| E19（类型检查） | `tsc 0 错误` |
| E23（参考执行·差分） | 接受且干净 368（+2），拒绝且违例 173（+3），拒绝且 illtyped 225（+1），**健全性缺陷 0（内存）/ 0（类型）** |
| E24（差分模糊） | 接受 146（干净 114，未验证 32），**健全性缺陷 0（内存）/ 0（类型）** |
| E37（模块级状态登记守卫） | 15 项一致 |
| E39（算符 / 方法成对同构矩阵） | 71 格，已登记差异 0，不符 0 |
| 新 fuzz 种子（`--n 3000 --seed 20261192 --show 0`） | 变异体 2348（种子 1591）；接受 391（干净 291，未验证 100），**健全性缺陷 0（内存）/ 0（类型）**；R5b 0 |

### 5.2 全仓 `impact_scan`（`0c608d70` ↔ `bf7b55b2` 导出副本）

- 文件：当前树 3511 个；可比 3505 个；只在当前有 6 个（新增 `E0202-N68`～`N71`、`P24`～`P25`）；内容不同 0。
- 结果：**相同 3499；新增拒绝 6；新增接受 0；其他诊断变化 0**。`library/`、`benchmarks/`、既有语料零变化。
- 新增拒绝逐条对账（全部对应台账 `D207`，与交接单停点 4 预期清单完全一致）：
  1. `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/h200_chain_move.jn`：0 → 1（`E0202_VIEW_INVALIDATION`）
  2. `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/h200_cond_move.jn`：0 → 1（`E0202_VIEW_INVALIDATION`）
  3. `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/h200_cond_mut.jn`：0 → 1（`E0202_VIEW_INVALIDATION`）
  4. `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/h200_mutborrow.jn`：0 → 1（`E0202_VIEW_INVALIDATION`）
  5. `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/x_cond_body.jn`：0 → 1（`E0202_VIEW_INVALIDATION`）
  6. `docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/x_mut_write.jn`：0 → 1（`E0202_VIEW_INVALIDATION`）

### 5.3 补丁指标（`patch_census.py`：`bf7b55b2` vs `0c608d70` 导出副本）

| 指标 | S | F | T | R | W | K | G |
| :--- | --: | --: | --: | --: | --: | --: | --: |
| 起点 `0c608d70` | 51 | 22 | 6 | 271 | 103 | 36 | 9 |
| 当前 `bf7b55b2` | 51 | 22 | 6 | 271 | 103 | 36 | 9 |
| 增减 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

逐列无增减：未增加按语法形状分派的行（S）、分派函数（F）、旁注表（T）、轮次注释（R）、遍历入口（W）或侧信道成员字段（K）。

### 5.4 撤回变异（导出副本上执行）

1. **变异 1（撤回 `andBranch` 全量登记，改回 `.filter((b) => b.borrow === "consume")`）：** 网格变红（**180 格中红 70 格**）。
2. **变异 2（值位置 `BinaryExpr("&&")` 绕过 `andBranch`）：** 网格变红（**180 格中红 13 格**，覆盖 `val` 12 格 + `match_guard_and` 1 格）。

---

## 6. 没做 / 交接

- **实现提交：** `bf7b55b2`（分支 `fix-1118`）。
- **声称关闭项：** 台账 `D207`（Major，运行违例）。
- **G2 / G4 摘要：** G2 先红 70 格（网格）+ 4 条（语料）；G4 导出副本 `regress` 39/39、`--catalog` 309/309 一致、新种子 `20261192` 健全性缺陷 0/0、`impact_scan` 新增拒绝 6 条全部对上 `D207` 探针、2 刀撤回变异全红。
- **修法性质汇总：** 根本 1 项、补丁 0 项、临时措施 0 项；`patch_census` 7 列全部 +0；无新登记/退役临时措施。
- **已知未做：** 无（不改规范、不碰 `D208`/`D209`/`T-20261119-d201-d199-paired`/`jrt`）。
- **状态：** 自检通过，待独立验收（下一步交 `claude-acceptance`）。
