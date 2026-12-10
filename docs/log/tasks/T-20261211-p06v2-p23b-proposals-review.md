# 任务日志：`T-20261211-p06v2-p23b-proposals-review`（`P-06 v2` 与 `P-23b v1` 联合独立红队评审）

- **日期**：2026-12-11
- **Agent**：`claude-acceptance`（非提案作者；两份提案由 `agy-design` 起草）
- **交接单**：[`T-20261211-p06v2-p23b-proposals-review`](../../handoff/T-20261211-p06v2-p23b-proposals-review.md)
- **基线**：`develop` @ `df7d0c6eb`
- **工作位置**：独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261211-p06v2-p23b-proposals-review`，分支 `T-20261211-p06v2-p23b-proposals-review`

## 1. 计划

1. 复测 `P-06 v2` §1.3 的基线探针 B1～B3，以及 `P-23b` §1 的 `E0109` 门禁现状；
2. 逐条核对两份提案引用的 R01/R03/R04/R08/R09/R13/R14/R15、`RT-Vol.1`、`library/builtin/*.jni`、`runtime/c99/rt_core.c` 与 `compiler/src/backend/c99/` 源码位置；
3. 针对交接单 §2 的攻击面编写只读 `check` 探针；
4. 在两份提案文末追加评审附录，补交接单汇总。

## 2. 实测记录（提交态）

- 探针目录 [`docs/tests/2026-12-11_p06_p23b_review_probes/`](../../tests/2026-12-11_p06_p23b_review_probes/run_probes.sh)：`bash run_probes.sh <仓库根>` 实测 **9/9**，退出码 `0`：
  - B1/B2/B3 复现提案 §1.3（`E0105` / `E0347` / `E0339`）；q5 复现 `iter fn` / `yield` 报 `E0109`；
  - q1 `val s = "abc"` 报 `E0311`，说明 `f"…"` 免标注与现行规则一冲突；
  - q2 泛型按值装入借用形参报 `E0211`，说明 `DebugAdapter<T>` / `Padded<T>` 按原签名写不出；
  - q3 同名固有方法 + trait 默认体静默通过（无 `E0317`）；q4 `dyn` 视图字段适配器 0 诊断，可作为修订方案；
  - r1 `String` 不能进入 `str` 形参，报 `E0345`。
- 源码核对：
  - `rt_core.c:505-535` 审计模式下释放尺寸不符即 `abort`；`RT-Vol.1` §2.2 `__jn_str_release` 按 `8 + byte_len` 释放；
  - `emit_decl.ts:2047-2062` / `context.ts:1135-1144` / `emit_modules.ts:105-185`：私有自由函数发为 `static`，公开头不含私有原型。

## 3. 结论

- **`P-06 v2`：需修订后再拍板**。Blocker 2（`f"…"` 定型 `String` 不能进 `str` 形参；`into_string` 在 `cap > len` 时与运行时释放尺寸冲突）/ Major 8 / Minor 9；新增 `P06-Q6`～`Q11`。
- **`P-23b v1`：需修订后再拍板**。Blocker 2（`gc` 路径接收者冻结可被别名绕过；多 `yield` 的 `goto` 回跳在 C 中是 UB、在 JS 中不可实现）/ Major 5 / Minor 6；新增 `P23b-Q5`～`Q8`。
- 详见两份提案的评审附录。`P-06` B-2 同时是现行 `RT-Vol.1` §2.3 的既有缺口；按交接单范围，本单未改专卷与台账，待用户裁定后处理。

## 4. 范围与门禁

- 未修改任何现行规范卷、真值源、生成物、编译器源码或语料；只在两份提案文末追加附录，新增探针目录、本日志和交接单汇总。
- `node compiler/tools/docs_audit.ts`：退出码 `0`，失效链接 0。
