# 任务日志：`T-20261203-p38-mut-slice-redteam-review`（`P-38` 显式只读切片 `[]T` / 独占可变切片 `mut []T` `v1` 独立红队评审与边界预扫）

- **日期**：2026-12-03
- **Agent**：`claude-acceptance`（非提案作者）
- **交接单**：[`T-20261203-p38-mut-slice-redteam-review`](../../handoff/T-20261203-p38-mut-slice-redteam-review.md)
- **基线**：`develop` @ `62df1396`（含 `P-38 v1` 草案 `0dd2aa1c`）
- **工作位置**：并行小单，独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261203-p38-mut-slice-redteam-review`，分支 `T-20261203-p38-mut-slice-redteam-review`

## 1. 计划

1. 逐条复测提案 §1.2 的现状断言与源码位置引用；
2. `mut []T` 尚不能解析，以提案声称“完全复用”的现行 `mut dyn` 独占范式为替身，写只读实测探针攻击交接单 §2 的各攻击面；
3. 只读核对 `ownership_checker.ts` 中 `!ro` / `!ef` / `exclusiveHit` / `callReserve` / `paramEffMode` / `originOf` 与 `rd_parser.ts` 的前瞻规则；
4. 在提案文末追加附录 A（Blocker / Major / Minor、四张微矩阵逐格核查、`Q1`～`Q8` 建议与新增 `Q9`～`Q16`）。

## 2. 实测记录（提交态）

- `D367` 探针：`check` 零诊断，`run --fn bad` 报 `[STALE_REF]`（`d367_param_slices_alias.jn:8:10`），与提案一致。
- `E0106-N86` / `E0106-P26` / `E0106-N4` 复测与提案一致；语料计数 `mut <id>: []` 实测 42 处 / 34 个文件（提案写 41），`new stack` 43、`arena(mut) []` 45、`as_slice` / `as_mut_slice` 106 个文件一致。
- 新建 16 个探针 [`docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/`](../../design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/)，`bash run_probes.sh <仓库根>` 16/16 与头部 `expect` / `run` 一致，退出码 `0`。关键结果：
  - `mut dyn` 基线既有漏洞（`check` 零诊断）：Q01c（经独占视图派生的只读视图不冻结它）、Q01（复制后一读一写）、Q04（经函数返回转手）、Q05（闭包捕获）、Q11（泛型 `id`）、Q02（泛型 `f(u, u)`）均 `jrt` 报 `[STALE_REF]`；Q01d 两个同源独占视图并存且都写，`jrt` 也无故障。
  - Q03：`mut dyn` 形参调用点现行必须写 `mut`（`E0106`），与 `P38-Q3=3A` 相反。
  - Q06：元组解构出的切片按 S4 选项 a 只读（`E0106`），与 `split_at_mut` 解构写法冲突。
  - Q07b：`cur[1..]` 解析失败（`E0105`），提案示例不可解析。
  - Q07 / Q08：`fn(mut ([]i64))`、`fn(mut mut dyn Tm)`、`Pair<mut dyn Tm, i64>`、`type MD = mut dyn Tm`、`id<mut dyn Tm>(d)` 均能解析。
  - Q09：结构体 `[]T` 字段现行合法；Q10：`s.swap(0, s.len() - 1)` 两阶段放行；Q12 / Q13：解构出的 `mut dyn` 绑定不可调 `mut self`，泛型体内 `(x, x)` 报 `E0211`。

## 3. 结论

- **总体结论：需修订后再拍板（建议出 `v2`）。** 方向认可，`Q1`/`Q2`/`Q5`/`Q6`/`Q7` 同意推荐项；`Q3`/`Q4`/`Q8` 有条件同意；新增 `Q9`～`Q16` 八项待裁定。
- **Blocker 2**：B1 独占性缺少承载者（借链令牌未定义，`mut dyn` 基线实测 6 处漏洞）；B2 写权随类型走 + 泛型替换可复制独占视图。
- **Major 7 / Minor 9**：详见 [提案附录 A](../../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)。
- **未登记的基线缺陷**：`mut dyn` 漏洞（Q01、Q01c、Q01d、Q02、Q04、Q05、Q11）属现行规范（core/03 §3.1 第 2 条“按值转发”）与编译器（`ownership_checker.ts:2670` 来源拍平）的既有 🔴 Major。交接单限定只写附录与探针，本单未改台账，待用户确认后领号登记。

## 4. 范围与门禁

- 未修改任何现行规范卷、真值源、生成物、编译器源码或语料；只改提案文末（追加附录 A）、新增探针目录、本日志与交接单汇总。
- `node compiler/tools/docs_audit.ts`：见交接单“完成情况汇总”。
