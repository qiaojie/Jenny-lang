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

## 5. 定点复核（2026-12-11，对应修订 `a2a474623`）

- **起点**：本分支 @ `abdaaa748`（`agy-design` 修订 `P-06 v2.1` / `P-23b v1.1` 及其日志）。
- **方法**：
  - 核对附录 A、B 原文未被改动，修订前后该段为逐字节前缀关系；
  - 回读修订正文，核对新引用的 `R02 §1.4`、`R09 §3.1`、`R13 §8`、`R14` 第 183/191/201/263 行、`R15`、`R16`、`rt_core.h`、`emit_decl.ts`；
  - 补跑探针 [`docs/tests/2026-12-11_p06_p23b_rereview_probes/`](../../tests/2026-12-11_p06_p23b_rereview_probes/run_probes.sh)，实测 **8/8**，退出码 `0`。
- **探针结果**：

  | 探针 | 写法 | 结果 |
  | :--- | :--- | :--- |
  | t1 | `Temp_stmt` 视图绑到 `val` | `E0207` |
  | t2 | `trait` 内写 `iter fn` | 在 `FnHeader` 报 `E0109`，即文法已接受 |
  | t3 | `iter fn ... ! E` | 在 `FnHeader` 报 `E0109`，即文法已接受 |
  | t4 | `for own (a, b) in own v` | 0 诊断 |
  | t5 | 同一调用中 `mut v` 与读取标量 `v.len()` | 0 诊断 |
  | t6 | 同一调用中 `mut b` 与取视图 `b.as_str()` | `E0106` |
  | t7 | 同一调用中 `mut b` 与经 `b` 新建的串取视图 | `E0106` |
  | t8 | `val t: Vec<isize> = v` | `E0211` |

- **结论**：
  - **`P-06 v2.1`**（[附录 D](../../design/specs/proposal/string_formatting_builder_and_literals_proposal.md#附录-dv21-定点复核claude-acceptance2026-12-11)）：2 Blocker 闭环；Major 7 闭环、M-4 部分闭环，遗留 1 Major（R-1：下沉与非下沉路径求值序、临时槽语义、`out` 与槽别名）；9 Minor 闭环，新增 Minor 2。须定点小修 §3.1.2 第 4、5 条后交用户拍板。
  - **`P-23b v1.1`**（[附录 C](../../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md#附录-cv11-定点复核claude-acceptance2026-12-11)）：2/5/6 全部闭环；新增 Minor 4（拟报 `E0105` 的写法需同步收窄文法、控制码编码冲突、`gc` 路径 `KB` 边界、`E0349` 文案同步）。可交用户拍板。
- **范围**：
  - 只在两份提案文末追加复核附录，新增探针目录，并更新本日志与交接单；
  - 未修改现行规范卷、真值源、生成物、编译器源码或语料；
  - 修订方的日志 `T-20261211-p06v2-p23b-proposals-revision.md` 未改动。
- **门禁实测（提交态）**：
  - `node compiler/tools/docs_audit.ts`：退出码 `0`，失效链接 0（279 个文件）；
  - 原探针目录 `2026-12-11_p06_p23b_review_probes` 复跑 9/9；
  - 新探针目录 8/8；
  - 四个新附录锚点均已按标题核对。

## 6. 二轮定点复核（2026-12-11，对应修订 `5a1415b08`）

- **核对**：附录 A～D（P-06）、A～C（P-23b）原文未被改动；回读 P-06 §3.1.2 第 3～5 条、§3.3.1、§4 `C-11`/`C-12`、§5，P-23b §3.1、§3.2.2、§3.3、§4。
- **新增探针**：t9（`@spin iter fn`）现行报 `E0105`。探针目录复跑 **9/9**，退出码 `0`。
- **结论**：
  - **P-06 v2.2**（附录 F）：R-1（Major）、R-2、R-3 闭环，无新增问题，**可交用户拍板**。
  - **P-23b v1.2**（附录 E）：R-1～R-4 与 3 项另记闭环，**可交用户拍板**。另有 2 处措辞留待实施第 0 步校正：`ImplTraitMethod` 不是现行产生式，需拆 `ImplDecl` 或改在语义层拒绝；`@spin iter fn` 现行已报 `E0105`。
  - 第二处同时更正了附录 C R-1 中的一句误述。
- **门禁实测（提交态）**：`node compiler/tools/docs_audit.ts` 退出码 `0`，失效链接 0 个（279 个文件）；附录 E、F 锚点已按标题核对。

## 7. 拍板记录与合入（2026-12-11）

- 用户指示：全部按推荐拍板，合入 `develop`，缺口登记台账。
- 先把 `develop` 合入本分支（`fe9dd7d27`，无冲突），再做以下更新：
  - P-06 状态行与附录 G、P-23b 状态行与附录 F；
  - 提案总索引两行、`todo.md`、总计划 §表两行、`MEMORY.md` §1。
- `node tools/ledger_seq.ts alloc G 1 --task T-20261211-p06v2-p23b-proposals-review` 领得 **`G-62`**（推送 `meta/ledger-seq`，提交 `227e3cc69`），写入 `docs/ledger/spec_gap_ledger.md` 总览行与卡片，状态“已拍板”。
