# T-20261203-p38-mut-slice-redteam-review：`P-38`（显式只读切片 `[]T` 与独占可变切片 `mut []T`）`v1` 独立红队评审与边界预扫

- **来自 / 交给：** agy-code（提案起草）→ `claude-acceptance`（`opus-high`，独立红队评审，非提案作者）
- **执行模式：** 手动独立评审单（不改现行规范卷、生成物、编译器源码或语料；仅在提案文末追加 `## 附录 A：独立红队评审报告（claude-acceptance，2026-12-03）`、按需在 `docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/` 留存只读实测探针、并补齐本单末尾“完成情况汇总”）。
- **分支和起点：** 从当前 `develop`（含 `0dd2aa1c` `P-38 v1` 草案）直接创建独立 worktree 分支 `T-20261203-p38-mut-slice-redteam-review`，评审完成后提交待用户审阅合入（或直接在本机按手动单流程交用户）。
- **评审对象：** [`docs/design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md`](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)（`v1`），关联 [`D367`](../ledger/compiler.md#d367)、[`AF1`](../ledger/ai_friction.md#af1)、[`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)。
- **规范变更 SOP 依据：** [`spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 2 步（独立评审 + 四张正交微矩阵边界预扫，评审结论按 **Blocker / Major / Minor** 分级，并核验/补充 §8 `P38-Q1`～`Q8` 待裁定清单）。

## 1. 必读

- 提案本体：[`docs/design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md`](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)
- 现行规范对照：[`next/00`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §1.7/附录 A、[`core/01`](../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.4/§2、[`core/02`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §2.1/§3.5/§4.3、[`core/03`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) §1.1/§3.1–§3.7、[`next/04`](../design/archive/v0.2-working-specs/specs/next/04_arena.md) §6.6、[`next/07`](../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md) §0–§2、`library/builtin/{scalars,vec,arena,string}.jni`
- 现行编译器对照（只读核查）：`compiler/src/frontend/rd_parser.ts`（`parseBaseType`/`parseTypeFn`）、`compiler/src/verify/ownership_checker.ts`（`exclusiveHit` / `paramEffMode` / `!ro` / `!ef` / `checkBranch` / `callReserve`）、`compiler/src/verify/decl_check/{compat,member_access,call_sig,decl_index}.ts`、`compiler/src/sema/predicates.ts`

## 2. 重点红队攻击面（请逐项挑刺、绝不放水）

1. **文法与歧义攻击**：
   - `mut []T`、`mut []? T`、`mut []T?`、`fn(mut []T)`、`fn(mut ([]T))`、`fn(mut mut []T)`、`type A = mut []T`、`val m: mut []T = ...`、`new stack [n]T { fill: v }`、泛型实参 `Pair<mut []i64, i64>`、`impl Ext for mut []T` 与现行 `rd_parser.ts` / `grammar-sync` 是否存在任何 LL(k) 歧义或 `showType`/`typeKey`/`implEntityKey` 撞键？
2. **L0 无悬垂与别名绕过攻击（最关键！）**：
   - 试攻击提案 §3.3 规则 2–5 与 §4 纸面推演，寻找是否还能绕过 `MutBorrowed` 造出并发别名或悬垂：
     - ① **重借与控制流合流**：`val sub: mut []T = if c { m1 } else { m2 }`、`var sub: mut []T = m1; sub = m2`（循环或分支内重绑后原 `m1` 是否提前解锁或误锁？）；
     - ② **自重绑陷阱**：`m = f(m)`（返回 `mut []T` 指向 `m` 自身 vs 指向另一个 `m2`）、`m = m.slice_mut(1, n)` 在 `if`/`while` 中；
     - ③ **`split_at_mut` 兄弟组漏洞**：`val (l, r) = m.split_at_mut(k)` 后把 `l` 再 `split_at_mut` 成 `(l1, l2)`、把 `l` 降级成只读 `rl: []T` 再与 `r` 传参、把 `(l, r)` 原样 `return` 或经条件分支合流 `val x = if c { l } else { r }`、以及 `g(l, l)` 重复传同一兄弟是否会误放行？
     - ④ **`Q3=3A`（调用点不写 `mut`）的健全性与 `FlowImpl`/`FlowContract` 交互**：`fn f(s: mut []T)` 被经 `fn(mut []T)` 函数值 / `dyn` / 泛型 `<U>(u: U)` 间接调用时，能否绕过独占锁或洗白出两个别名？泛型 `fn id<U>(x: U) -> U` 传入 `m: mut []i64` 会发生什么（复制还是重借还是禁传）？！
     - ⑤ **删除 `!ro` 和 `!ef` 的充分性检查**：真的能把 `!ro` 和 `!ef` 整块全删吗？有没有**不涉及切片、但依赖 `!ro` 或 `!ef` 的其他路径**（例如 `Vec`/`[N]T`/`SlotBuf` 单元素下标 `val ev = outer[0].as_slice(); outer[0] = own e`、或 `for x in outer { outer[0] = ... }`、或 `str.as_bytes()`、或结构体视图字段 `w.s`）？请逐一核实哪些能删、哪些仍须保留！
     - ⑥ **闭包捕获 `mut []T`**：`val cb = fn[m]() { m[0] = 1 }`、`cb(); cb()` 多次调用、`fn[r, m]()` 同源捕获、以及闭包体借出元素视图后外层或内层再写。
3. **存量语料与 `std` 工程影响核实**：
   - 核对提案 §1.2 与 §7.1 的存量影响面估算，评估 `std` Wave 1A（[模块接口清单](../plan/2026-12-01_std_modules_and_interfaces_plan.md)）中哪些签名会同步受益或需微调（特别是 `std.slice`、`std.fmt`、`std.codec`、`char.encode_utf8`）。
4. **对 §8 `P38-Q1`～`Q8` 逐项给出独立建议，并补列提案遗漏的任何需用户拍板项（`Q9+`）**。

## 3. 交付与完成标准

1. 在 [`explicit_mut_slice_proposal.md`](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md) 末尾追加 `## 附录 A：独立红队评审报告（claude-acceptance，2026-12-03）`，包含：
   - 总体结论（通过 / 需修订后再拍板 / 退回）；
   - 按 **Blocker / Major / Minor** 分级的逐条发现（每条附具体代码反例或源码位置证据）；
   - 对四张正交微矩阵（§5）的逐格核查与缺口清单；
   - 对 `P38-Q1`～`Q8` 的逐项独立评审建议（及任何新增待裁定项）；
2. 未修改任何现行规范卷、真值源、生成物、编译器源码或语料；
3. 运行 `node compiler/tools/docs_audit.ts` 退出码 `0`；补齐本单末尾“完成情况汇总”。

---

## 完成情况汇总

- **状态：** ✅ 评审完成，交用户审阅（独立评审单，不走验收线）
- **工作位置 / 分支：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261203-p38-mut-slice-redteam-review`，分支 `T-20261203-p38-mut-slice-redteam-review`（起点 `develop` @ `62df1396`），未推送、未合入 `develop`。
- **交付：**
  1. [`explicit_mut_slice_proposal.md`](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md) 文末追加 **附录 A：独立红队评审报告（claude-acceptance，2026-12-03）**；
  2. 只读实测探针 [`docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/)（16 个 `Q*.jn` + `run_probes.sh`，提交态 16/16 符合，退出码 `0`）；
  3. 任务日志 [`docs/log/tasks/T-20261203-p38-mut-slice-redteam-review.md`](../log/tasks/T-20261203-p38-mut-slice-redteam-review.md)。
- **总体结论：需修订后再拍板（建议出 `v2`）。** 方向认可（`[]T` 恒只读 / `mut []T` 独占可写是 `D233`/`D335`/`D337`/`D367`/`AF1` 的正确根因方向），但：
  - **Blocker ×2**：**B1** 提案说要沿用的 `mut dyn` 独占锁只锁宿主、不锁独占视图绑定自身。实测 6 处漏洞（派生视图不冻结、复制、经函数返回、闭包捕获、泛型 `id`，均 `check` 零诊断，其中 5 处 `jrt` 报 `[STALE_REF]`，另一处两个独占视图并存且无任何报错）；`v2` 须定义借链令牌与流向分类表，并同批修 `mut dyn`。**B2** 写权随类型走后，泛型 `f(u, u)` / `id(u)` 可复制出独占视图（Q02、Q11 实测），建议首版禁止独占视图作泛型实参。
  - **Major ×7**（M1 借链与存储 `Origin` 混用致 `E0207`/`E0203` 误拒；M2 `splitGroup` 欠定义且在正确模型下多余；M3 `!ro`/`!ef` 删除清单不全、S4 选项 a 与拆分解构冲突；M4 `Q3=3A` 与 `mut dyn` 调用点规则相反、`arena(mut) []T` 派生值成二等值；M5 词法锁摩擦未量化；M6 `jrt` 无法检出独占违例；M7 影响面与 `std` 迁移清单低估）；**Minor ×9**。
  - `Q1`/`Q2`/`Q5`/`Q6`/`Q7` 同意推荐项，`Q3`/`Q4`/`Q8` 有条件同意，**新增待裁定 `Q9`～`Q16`**（借链令牌、泛型实参、重借或转移、S4 撤销、arena `E0325`、锁寿命、`own`、`jrt` 独占检测）。
- **完成标准核对：**
  1. 附录 A 含总体结论、分级发现（附反例与源码位置）、四张微矩阵逐格核查与缺口、`Q1`～`Q8` 逐项建议及新增项 —— ✅；
  2. 未修改任何现行规范卷、真值源、生成物、编译器源码或语料 —— ✅（`git diff --stat develop` 只含提案文末、探针目录、任务日志与本交接单）；
  3. `node compiler/tools/docs_audit.ts` 退出码 `0`（失效链接 0 个）—— ✅。
- **待用户决定：**
  1. **登记新检出的基线缺陷。** `mut dyn` 漏洞（探针 Q01、Q01c、Q01d、Q02、Q04、Q05、Q11）是现行规范（core/03 §3.1 第 2 条“按值转发”）与编译器（`ownership_checker.ts:2670` 来源拍平）的既有 🔴 Major，与 P-38 是否落地无关。交接单限定范围，本单未改台账；请确认后领号登记，并决定是否并入 P-38 同批关闭（新增 `Q9`）。
  2. 是否按附录 A.9 让提案作者出 `v2` 并附对账表，再做定点复核。
  3. 本分支合入 `develop`。
