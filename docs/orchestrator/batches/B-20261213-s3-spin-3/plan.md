# 批次 `B-20261213-s3-spin-3` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261213-s3-spin-3-const-fn-eval-g65 | P-30 切片 3：const fn / const {} 统一 ConstEval 引擎、标量原语 const 资格与双后端差分 + 闭环 G-65 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261213-s3-spin-3-const-fn-eval-g65 | [交接单](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md) · [流水](runs/T-20261213-s3-spin-3-const-fn-eval-g65.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261213-s3-spin-3-const-fn-eval-g65 | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1 #2 让实施方「核对 E0354 是否空闲」，但 R15 只登记现行码 | 低 | 已处理 | [issues/T-20261213-s3-spin-3-const-fn-eval-g65.md](issues/T-20261213-s3-spin-3-const-fn-eval-g65.md) | — |
| P02 | T-20261213-s3-spin-3-const-fn-eval-g65 | 【流程摩擦·agy-code·编码与自检】node tools/orchestrator.ts verify 在 preflight 因 impact_scan | 低 | 已处理 | [issues/T-20261213-s3-spin-3-const-fn-eval-g65.md](issues/T-20261213-s3-spin-3-const-fn-eval-g65.md) | — |
| P03 | T-20261213-s3-spin-3-const-fn-eval-g65 | 种子 821093001 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验 | 高 | 已处理 | [issues/T-20261213-s3-spin-3-const-fn-eval-g65.md](issues/T-20261213-s3-spin-3-const-fn-eval-g65.md) | — |
| P04 | T-20261213-s3-spin-3-const-fn-eval-g65 | 【流程摩擦·claude-acceptance·独立验收与对齐基准】`jenny run --fn` on the jrt backend prints onl | 低 | 已处理 | [issues/T-20261213-s3-spin-3-const-fn-eval-g65.md](issues/T-20261213-s3-spin-3-const-fn-eval-g65.md) | — |
| P05 | T-20261213-s3-spin-3-const-fn-eval-g65 | 验收线退回（含健全性缺陷 1 个，自主返工）：[A, must fix] When a generic T: Eq `==`/`!=` dispatches t | 高 | 已处理 | [issues/T-20261213-s3-spin-3-const-fn-eval-g65.md](issues/T-20261213-s3-spin-3-const-fn-eval-g65.md) | — |
| P06 | T-20261213-s3-spin-3-const-fn-eval-g65 | Rework review of S3-Spin-3: the first round's A–E and minor ：S3-Spin-3 delivers  | 高 | 已处理 | [issues/T-20261213-s3-spin-3-const-fn-eval-g65.md](issues/T-20261213-s3-spin-3-const-fn-eval-g65.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261213-s3-spin-3-const-fn-eval-g65 | 健全性红线：Rework review of S3-Spin-3: the first round's A–E and minor  | 已拍板 | 选 A：按推荐选 A：统一左值槽位写回根治任意深度 arr_fill（含 ensureBacking/slice_ref 同源排 | [decisions/T-20261213-s3-spin-3-const-fn-eval-g65_Q1.md](decisions/T-20261213-s3-spin-3-const-fn-eval-g65_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：本批次为 `P-30 v2` 元编程主线第 3 刀（`S3-Spin-3`），落地后将直接**解锁标准库批次 S1 全部 6 个模块**（`std.cmp`、泛型 `std.math`、`std.hash`、`std.rand`、`std.time` `Duration`、`std.codec`）按 `pub const fn` 终态一次性冻结 `.jni`：
  1. **`const fn` 与 `const { ... }` 语法与双栖调用**：放开自由函数、固有 `impl` 方法及标量类型集泛型 `const fn`（`.jni` 支持无体 `pub const fn` 签名配对；禁止 `trait` / `impl Trait` 内声明 `const fn`）与内联 `const { ... }` 块；
  2. **标量内建原语 `const` 资格真值源（`scalars.jni` → `builtin-sync` → `R17`）**：落实 `P-30` 附录 F.4 / G.3 #3，为纯标量确定性原语标记 `const` 资格，使泛型 `std.math`/`std.hash`/`std.codec` 通过纯度检查；
  3. **统一 `ConstEval` 引擎与 `SPIN_EVAL_ERROR`**：升级 `sema/const_eval.ts` 与 `decl_check`，落实步数 `1_000_000` / 深度 `128` 上限、纯度沙箱与捕获屏障、可回填值域（`TrivialCopy ∧ ¬IsView` 或 `literal`）、编译期 `struct invariant` 强检、跨模块 `.jn` 体装载、泛型具体调用点求值与双后端 `const { f(x) } == f(x)` 差分；
  4. **顺收已拍板选 A 的 `G-65`**：在 `R19 §3` 与 `target_config.ts` 中向 `spin.target_arch` 扩充 `"x86"`/`"arm"`、`spin.target_os` 扩充 `"freebsd"`。
- **防撞与并发**：本单严禁修改 `compiler/src/fv/**`、`compiler/tests/fv/**` 与 `library/std/`，与并行批次 `B-20261213-fvm-2`（车道 E）**物理 0 文件重叠**，可直接并行派发。
- **开跑前置**：推送本地 `develop` 后即可直接运行 `node tools/orchestrator.ts run B-20261213-s3-spin-3`（无额外外部工具依赖）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-13 21:02:03 +09:00）

- **做了什么**：这一步已完成全部触点排查和设计卡撰写，确认可以只升级一套统一的编译期求值引擎来同时覆盖常量声明、内联常量块、泛型纯标量计算和平台条件判断，不需要另起第二套求值逻辑。我们还逐条核对了内建标量原语清单和 32 位目标扩充方案，确认没有待用户拍板的规范分歧，只留了四条细节口径请核对线顺手确认，并且严格避开了形式化验证和标准库目录防止并行冲突。下一步待核对线确认设计卡后即可进入正式编码实现。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m34s · 测试耗时 0s · Token 541.6k（in 467.3k / out 74.3k / think 38.5k / cache 14.34M） · 1 轮
- **相关产出**：提交 `99492c9e` · [docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-13 21:07:44 +09:00）

- **做了什么**：实施方给 const fn / const {} 编译期求值出的整体方案方向正确：只用一套求值引擎，三处入口都接到它上面；内建标量方法用 `pub const fn` 直接在蓝图里标注，没有另建平行表；双后端常量传递和 G-65 目标平台扩充也都覆盖到了。核对中发现一个硬伤：新诊断码 E0354 已经在 12 月 11 日拍板的 iter fn 提案里被预定了（迭代函数递归超限），只是还没写进诊断登记表，所以这次要改用 E0355。另外补了几处小要求：命令行帮助文字也要加上 x86/arm/freebsd；泛型 const fn 不要在定义处就因为“T 可能是 String”而报错；浮点 NaN 不能要求编译期结果和运行期结果逐位相同。这些都是工程层面的补充，不涉及新的语言裁定，可以直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m33s · 测试耗时 0s · Token 4.37M（in 76 / out 32.7k / think 22.0k / cache 4.18M） · $2.72 · 40 轮
- **相关产出**：提交 `8ee58617` · [docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md)

#### 步骤 3：编码与自检（2026-12-13 23:13:07 +09:00）

- **做了什么**：本次完成了编译期常量函数与内联常量块的全链路落地，把原先分散的常量折叠收拢为统一求值引擎，并为标量原语统一打通了编译期资格与双后端比特级一致折叠，同时按拍板方案补全了真三十二位架构与新操作系统的目标平台识别。全量五十项回归、双后端六十四位与三十二位差分、三千次新种子模糊测试以及七刀撤回变异验证均已通过，且在差分与变异验证中顺手根治了三十二位下浮点最大值带符号零不一致和常量函数内复合赋值误拦两个真实问题。整单未触碰形式化验证目录与标准库，现已自检收口，可交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 57m57s · 测试耗时 1h7m · Token 1.55M（in 1.23M / out 319.3k / think 84.3k / cache 93.20M） · 2 轮
- **相关产出**：提交 `04abd703` · [docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md) · [docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-13 23:13:30 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 83cd4299 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261213-s3-spin-3-const-fn-eval-g65。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 15s
- **相关产出**：提交 `8ca069d2`

#### 步骤 5：主控 fuzz 缺陷基线分流（全部基线既有，不返工）（2026-12-13 23:19:15 +09:00）

- **做了什么**：新种子 821093001 报出的 1 个健全性缺陷在 merge-base 基线上同样复现，属基线既有，不占本单返工额度；已把逐条重放证据交给验收线查台账、登记或引用。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s

#### 步骤 6：独立验收（REWORK）（2026-12-13 23:39:33 +09:00）

- **做了什么**：This slice opens const fn and const { } for compile-time evaluation, unifies the evaluator, and closes G-65 (adding the x86, arm and freebsd targets). Most of it checks out: G-65 works for every target tried, the integer and float primitives give bit-identical results on jrt, C99 64-bit and C99 32-bit, and cross-module calls and blueprint pairing behave correctly. But there is one real problem. When a generic const fn compares two user types with `==`, the compile-time result can be the opposite of the runtime result, because it compares field by field instead of calling the user's equality method. There are also three cases where valid code is wrongly rejected (tuple `.p0`, `-128`, and a const fn in a generic impl returning T), and two of the bans are not locked down by any test. All of these are local fixes, so I'm sending it back for a round of rework.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 20m13s · 测试耗时 5m39s · Token 16.03M（in 206 / out 86.6k / think 22.0k / cache 15.71M） · $6.74 · 106 轮
- **相关产出**：提交 `0c8dc03f` · [docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance.md](../../../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance.md) · [docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/README.md](../../../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/README.md)（共 74 个探针文件） · [docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-14 00:21:00 +09:00）

- **做了什么**：本次返工全部根治了独立验收指出的七项问题：当泛型相等比较落到用户自定义相等实现或含此类元素的复合值时，编译期求值现已统一失败关闭报错，不再错误折出与运行期相反的结果；同时补通了元组分量读写、泛型实现块返回类型形参与调用点代入，以及一元负号直作整数字面量最小值，并顺手在同一共用入口根治了基线既有的顶层负字面量最小值误拒问题。我们也为闭包禁令与函数值间接调用禁令分别补齐了单一成因锁定语料和双后端差分用例，全量五十项回归、四十八条验收探针以及三刀撤回变异验证均已通过，现已自检收口可交复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m43s · 测试耗时 23m37s · Token 329.2k（in 253.2k / out 76.0k / think 24.1k / cache 26.94M） · 3 轮
- **相关产出**：提交 `a843985d` · [docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md) · [docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md)

#### 步骤 8：主控预检（复用上一轮回归结果）（2026-12-14 00:21:23 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 137ddccd 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261213-s3-spin-3-const-fn-eval-g65。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 15s
- **相关产出**：提交 `48eab988`

#### 步骤 9：独立验收（健全性缺陷待用户裁定）（2026-12-14 00:43:40 +09:00）

- **做了什么**：Everything I flagged last round has been fixed properly. Generic equality on user types is now refused, tuple `.p0`, generic impls and `-128` all work, and the missing tests were added. This round's adversarial probes found a new, serious problem. Inside a `const fn`, if an array written as "N copies of a value" sits inside a struct, a tuple, or another array, assignments to its elements are silently dropped. So the compile-time result is different from the runtime result (4 instead of 9, for example), with no error at all, and the wrong value can even feed into an array length. The bug already existed in the first round (I missed it then); the rework did not introduce it. The cause is clear and small to fix, but this is the second round in a row of "wrong value with zero diagnostics", so the rules require you to decide. My recommendation is to send it back for one more fix round and add an automatic check that compares compile-time and runtime results.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 16m19s · 测试耗时 5m49s · Token 9.13M（in 66 / out 37.5k / think 8.1k / cache 9.03M） · $3.10 · 34 轮
- **相关产出**：提交 `95b0563b` · [docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/rework/cross/q1_cross_eq/Tapestry.toml](../../../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/rework/cross/q1_cross_eq/Tapestry.toml)（共 30 个探针文件） · [docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework.md](../../../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework.md) · [docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md)

#### 步骤 10：人工决策 Q1（选 A）（2026-12-14 00:55:16 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐选 A：统一左值槽位写回根治任意深度 arr_fill（含 ensureBacking/slice_ref 同源排查），支持 OwnExpr，并补齐 const { f() } == f() 双后端系统性差分守卫。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261213-s3-spin-3/decisions/T-20261213-s3-spin-3-const-fn-eval-g65_Q1.md](decisions/T-20261213-s3-spin-3-const-fn-eval-g65_Q1.md)

#### 步骤 11：返工修改（第 2 轮）（2026-12-14 01:34:06 +09:00）

- **做了什么**：按 Q1 选 A 完成了返工轮 2 的全部修复与验证：统一了 ConstEval 中任意深度嵌套 fill 数组的父槽位写回（同步覆盖结构体字段、元组分量、数组元素、可变切片与 mut self 方法），补齐了 const fn 中 own 表达式的按值求值支持，并建立了自动扫描正例语料与专项用例的编译期与运行期双后端（jrt 与 C99 64/32 位）等价差分守卫。四条返工缺陷探针与撤回变异全部验证达标，主控 verify 50/50 回归、impact_scan 与目录一致性全部通过，等待独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m10s · 测试耗时 22m34s · Token 340.0k（in 266.5k / out 73.5k / think 21.9k / cache 12.17M） · 4 轮
- **相关产出**：提交 `75547618` · [docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md) · [docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md)

#### 步骤 12：主控预检（复用上一轮回归结果）（2026-12-14 01:34:28 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 5cd0d1f5 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261213-s3-spin-3-const-fn-eval-g65。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 15s
- **相关产出**：提交 `4b313b45`

#### 步骤 13：独立返工复核（PASS）（2026-12-14 02:26:38 +09:00）

- **做了什么**：The implementation team fixed the problem you ruled on last time: writing to an array nested inside a struct, tuple or another array now gives the same result at compile time as at runtime. I attacked the fix with 2D arrays, copies, method-based writes, slice writes, cross-module writes and more, and everything matched on all three backends. I also deliberately broke the code in a test copy so that it quietly produced a wrong value, and the new automatic check that compares compile-time and runtime results caught it. Accepted; the related ledger entries D475 and G-65 are closed.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 46m30s · 测试耗时 5m31s · Token 713.3k（in 8 / out 1.2k / think 72 / cache 710.0k） · $2.84 · 3 轮
- **相关产出**：提交 `271bb6ee` · [docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/rework/defect/q12_literal_vs_fill.jn](../../../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/rework/defect/q12_literal_vs_fill.jn)（共 8 个探针文件） · [docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework2.md](../../../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework2.md) · [docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md)

#### 步骤 14：合入本地 develop 并关闭（2026-12-14 02:26:41 +09:00）

- **做了什么**：独立验收通过（PASS），已自动合入本地 develop（b47eb3d4，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `b47eb3d4`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261213-s3-spin-3-const-fn-eval-g65 · P-30 切片 3：const fn / const {} 统一 ConstEval 引擎、标量原语 const 资格与双后端差分 + 闭环 G-65

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 5h24m（Agent 3h13m + 测试 2h11m）
- **累计 Token 与费用**：agy 2.76M · claude 30.25M ($15.40)
- **详细文档**：[任务日志](../../../log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md) · [交接单](../../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md) · [详细流水](runs/T-20261213-s3-spin-3-const-fn-eval-g65.md)
- **需你留意的任务事项（共 12 项）**：
  - 按第 0 步核对补充将 SPIN_EVAL_ERROR 登记为 E0355_SPIN_EVAL_ERROR（不占用已拍板 P-23b 的 E0354）。
  - 同源根治 C99 32 位 -O0 下标准库 fmax(-0.0, +0.0) 返回 -0.0 导致与 64 位/jrt/ConstEval 不一致的问题，在 emit_decl.ts 与 emit_builtin.ts 改用严格遵守 IEEE 754 -0.0 < +0.0 的内联 __jn_fmin/__jn_fmax 辅助函数。
  - M1a 撤回变异暴露 checkConstPurity 伪造 CallExpr 误将 const fn 内 +=/-= 内建复合赋值拦报 E0355，已于 83cd4299a 根本修复并补单测锁定。
  - ClosureExpr 闭包字面量与 const {} 内 return 语句在现行规范尚无独立直文条款，本单按失败关闭边界报 E0355；现行 library/builtin/scalars.jni 不含 div_euclid/rem_euclid/midpoint/整型 abs（且 i8/u8/isize/usize 无 to_le_bytes/from_le_bytes），本单不臆造新方法。
  - 单独传入 --target-arch=x86/arm 未配 --target-bits=32 时沿用现有指针宽默认口径；verify/decl_check/type_utils.ts 已含 ConstBlockExpr 无需修改；预解析 @spin if 仅放开本模块 const fn/const {}，跨模块仍报 E0109。
  - 经共用 evalNegIntLiteral 同根修复基线既有缺陷 D475（顶层 const 负号整数字面量最小值误报 E0344），已按只追加规则在 docs/ledger/compiler.md 推进 D475 为“已修，待独立验收”并纳入 E0355-P3 与 impact-predict。
  - 修复泛型 T: Eq 失败关闭时一并补齐了 neg/n08_composite_eq.jn 中此前漏拦的可空 V? == V? 分支，该探针现稳定对数组与可空两处均报 E0355；同时保留直接 == null 标签判空与内建 Ordering 比较不受影响。
  - rework/defect/q12_literal_vs_fill.jn 原文件 L29 故意将 [4]u8 赋给 [fil()]u8 以复现缺陷 F，修复后 [fil()]u8 正确定型为 [9]u8 故原文件静态报 E0345_TYPE_MISMATCH（已入 impact-predict expected_new_reject），临时改写为 [9]u8 后在 jrt/C99-64/C99-32 三端 --fn t 全通且等价正例已固化进 E0355-P4.jn。
  - 本次统一 evalLValueCell 与 ensureBacking 父槽位写回机制，连带修复嵌套 arr_fill 上的 as_mut_slice().swap、arr.swap 与 mut self 方法写回并一并纳入 E0355-P4.jn 与系统性双后端差分守卫。
  - Ledger entries D475 (negative integer literal minimum mistakenly reported as overflow) and G-65 (adding x86/arm/freebsd to the spin.target_* closed sets) are closed by this slice's acceptance; P-30 only lands slice 3, so it is marked as partially accepted.
  - The acceptance line changed probe rework/defect/q12_literal_vs_fill.jn: `[fil()]u8 = [4]u8` was written against the old wrong value and now asserts the correct `[9]u8`; the change is confined to the acceptance probe directory.
  - Coverage reminder: the new systematic differential guard only auto-scans single-file E0355-P* positive corpus files and const_fn_tests; multi-file packages are outside its scan, and nested cross-module writes are currently covered by the acceptance probe rework2/cross/s03_cross_fill.
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1 #2 让实施方「核对 E0354 是否空闲」，但 R15 只登记现行码，已拍板未落地提案预定的码号（P-23b 的 E0120/E0229/E0354）不在任何统一登记处；实施方只查了 R15，误判 E0354 空闲。核对线靠全仓 grep 提案才发现，已在 step0_notes 中裁定改用 E0355。
  - 【流程摩擦·agy-code·编码与自检】node tools/orchestrator.ts verify 在 preflight 因 impact_scan 预测外变化返回退出码 2 时，终端仅截出尾部约 60 行被 patch_census 长表占满而截断了第 6 项预测外文件列表，实施方不得不另跑一次 preflight.ts --skip-census 读取缓存结果才定位到具体差异文件。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】`jenny run --fn` on the jrt backend prints only pass/fail, not the return value (C99 does print it). For three-backend differential probes I had to rewrite every probe as an internal assertion in `--fn t` and use the C99 printout to cross-check. A return-value output switch for jrt would help.
<!-- ORCH:END:human_summary -->
