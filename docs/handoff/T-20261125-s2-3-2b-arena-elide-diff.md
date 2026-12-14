# T-20261125-s2-3-2b-arena-elide-diff：`S2.3-2` 第 2 单——Arena 后端检查消除开关与“开消除 vs 关消除”差分对抗测试

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261125-s2-3-2-arena-jrt` 第 2 单，依赖第 1 单 [`T-20261125-s2-3-2a-arena-jrt-runtime`](./T-20261125-s2-3-2a-arena-jrt-runtime.md)。
- **分支和起点：** 编排器在第 1 单合入 `origin/develop` 后，从最新 `origin/develop` 自动创建 `orch/T-20261125-s2-3-2b-arena-elide-diff`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **规范变更级别：** 不改规范。按 next/04 §4.3、§4.5、§9.2 与 P-35 R2 / Q3 实现。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。在第 1 单的设计卡 `docs/plan/archive/s2_3_2_arena_jrt_design.md` 上复核本单相关部分并增补，不另起新卡。
- **落地的提案：** [P-35](../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md) §7 第 2 步第 2 条（差分测试，A-M3、D-M1）在 `jrt` 一侧的部分。阶段 4 C99 后端的那一组差分测试不在本单。

## 背景

next/04 §4.3 规定：运行期校验是 L0 安全兜底，不可旁路；后端只能按 §9.2 的两类前提**消除冗余检查指令**，这是纯优化，语言可见语义零变化。P-35 Q3 拍板时要求配一组“开消除 vs 关消除”的差分测试，专门盯住会让优化出错的写法：

| 用例 | 盯住什么 |
| :-- | :-- |
| `review/cx01_ro_method_kill.jn`（P-35 T12） | 只读方法调用期间，回调把宿主整体重建。区间内有用户调用，不得消除校验与登记 |
| `review/cx03_elide_borrow_entry_alias_write.jn`（P-35 N19） | 区间内无调用、无 `.await`、不碰 `BumpArena`，但有可能别名的写检查点 `q.set(z)?`。不得消除 `g` 的 `active_muts` 登记；`p == q` 时必须返回 `Err(ArenaError.Borrowed)`，不能让已窄化的 `g.opt` 读出 `null` |
| P-35 T12b | 只读方法内回调经别名写同对象，破坏 `T?` 窄化 |
| P-35 T1（`D244` 泛型 `replace<T>`） | 泛型 `mut` 实参整体重建宿主 |
| P-35 T3（`fn[mut a]` 闭包重绑） | 闭包内重绑 `BumpArena` |

第 1 单做完后，`jrt` 的检查一律不消除，而且块释放后绕过校验的访问会判为违例。本单在这个基础上加消除开关，并证明开、关两种模式的可观测结果完全一致。

## 必读

- **next/04：** §4.3、§4.5（后端检查消除前提表）、§9.2（两类前提）；对照 [next/03](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) L584 的 KB 消除条件 E-2（P-35 附录 D.4 第 5 点）；
- **P-35：** R2、§4.1 T1、T3、T12、T12b、§5 N19、§7 第 2 步第 2 条、附录 A 的 A-M3、附录 D 的 D-M1、附录 B Q3；探针 [`review/cx01`、`cx03`](../design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/README.md)；
- **第 1 单：** 设计卡 `docs/plan/archive/s2_3_2_arena_jrt_design.md`（重点是“给第 2 单留的接口”与块释放可观测）、任务日志、验收报告；
- **独立性护栏：** [next/ 全量实现计划](../plan/next_full_implementation_plan.md) 第 25 行；本单的前提判定器不得 import `verify/` 的任何结论；
- **规则：** [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 2。

## 用户已定

- 2026-11-24：P-35 Q3 选 A，后端消除按 R2 的两类前提执行，并配含 `cx03` 的差分测试。
- 2026-11-25：用户确认拆成两单，与 `B-20261125-s2-wave1b` 并行执行（记录见第 1 单“用户已定”）。
- 2026-11-25 18:39（第 1 单决策单 `Q1` A6）：`jrt` 默认关闭 Arena 检查消除（`elideArenaChecks: false`），由显式开关开启并做差分对抗测试。
- 2026-11-25 22:31（本单决策单 `Q1` 选 A）：B1 选 A（仅微调 `arena_rt.ts` 中 `elideBorrow: true` 预留分支约 12 行，保留入口冲突检查与写检查点，仅跳过 `checkBorrowCap` / 侧表登记 / `KR`，默认 `elideBorrow: false` 路径零改动）；B2 确认沿用 Q1 A6 与四层开关命名（`GenOptions.elideArenaChecks`、`run.ts` `load(..., genOpts)`、`jenny run --elide-arena-checks`、`JENNY_ELIDE_ARENA_CHECKS=1`），并落实第 0 步补充 #1～#5。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在第 1 单设计卡上增补“第 2 单”一节，并建任务日志 `docs/log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md`：

1. **复核起点：** 第 1 单留下的单一出口是否如设计卡所写；不一致的逐条写明。复跑第 1 单的 Arena 语料，确认起点全绿。
2. **两类前提的精确定义：** 逐字摘录 next/04 §4.5、§9.2，写成判定器的输入输出：
   - **第 ① 类**（代际 / 空值校验）：前导校验支配当前访问，且区间内没有 kill 点。kill 点包括重绑定、覆写、`drop`、`mut BumpArena` 传参、未知用户调用；
   - **第 ② 类**（侧表登记项与 `KR`）：在第 ① 类之上，区间内还不能有 `.await`，也不能有任何**可能别名的写检查点**（如 `q.set(z)?`、`q.f = v`，`cx03` 约束）。

   说明判定器的作用范围（例如只做基本块内、只做无调用直线段），宁可少消除，不可错消除。
3. **判定器放在哪里：** 放在后端（如 `backend/js/` 下的新模块），不 import `verify/`；说明以后怎样平移到 `S2.6` 的共用降级层 `backend/lower/`，供 C99 后端复用。
4. **开关形态：** `jrt` 作为参考执行，默认应保持“不消除”（列入待裁定，给建议）；消除模式经 `run` 选项或环境开关打开，差分测试同时跑两种模式。
5. **差分判据：** 两种模式比较哪些可观测量：返回值、`Err` 变体、故障码、违例、测试结果。另说明如何报告消除率：只报实测数，没有实测的写“目标值（待实测）”。
6. **证明测试有牙：** 设计至少三个故意写错的判定器变异，每个都必须被差分测试抓到：
   - 忽略第 ② 类的“可能别名写检查点”前提 → `cx03` 两种模式结果不同；
   - 忽略“未知用户调用”kill 点 → `cx01` 或 T12b 不同；
   - 忽略 `mut` 实参 / 闭包重绑 kill 点 → T1 或 T3 不同。

   其中“结果不同”包括出现违例，例如块释放后访问。
7. **用例集：** 上表 5 个用例各配同构变体（类型别名展开、括号包裹、跨模块），再加第 1 单全部 Arena 正例。
8. **规模评估：** 超出单次实施时限时，用 `NEED_HUMAN` 给出再拆方案。

### 编码实现（`IMPLEMENTING`）

1. **先红：** 差分测试框架与变异判定器先落地。在“消除模式 = 故意写错的判定器”下，用例必须红；任务日志记录。
2. **判定器与开关：** 实现两类前提判定，接到第 1 单的单一出口上。不改第 1 单的运行期语义。
3. **差分测试：** 进 `regress`（或其子项），两种模式逐用例比较；消除率实测写进任务日志。
4. **台账：** 过程中发现的新问题新增条目（先核对当前最大 D 号与最近提交）。

## 不做什么

- 不做阶段 4 C99 后端的消除与差分测试。
- 不抽 `backend/lower/`（属 `S2.6`）。
- 不改第 1 单的运行期语义。需要改的，说明理由并停下问。
- 不改规范、检查器（`verify/`）、编排器与钩子脚本。

## 需要停下来问（`NEED_HUMAN`）

- 第 1 单留下的出口不足以承载消除，需要重构第 1 单的代码；
- 两类前提在某个写法上规范期望不明确；
- 故意写错的判定器有一个没被抓到，且补用例也抓不到；
- 规模超出时限需要再拆。

## 完成标准

1. 上表 5 个用例及其同构变体，在开、关两种模式下可观测结果完全一致；第 1 单全部 Arena 正例同样一致。
2. 三个故意写错的判定器变异各自被至少一个用例抓到，结果写进任务日志。
3. 撤回变异：
   - 撤掉第 ② 类的别名写检查点前提，`cx03` 差分转红；
   - 撤掉 kill 点判定，`cx01`、T1、T3 中至少一个转红。
4. 消除率按实测报告（不设门槛，只报实测）。
5. 门禁：
   - 四个 `*-check` 通过；
   - `cd compiler && node tools/regress.ts` 全部通过，且 `--catalog` 一致；
   - `npm run typecheck` 0 错误；
   - `node tools/preflight.ts --task T-20261125-s2-3-2b-arena-elide-diff --base origin/develop` 退出码 `0`；
   - `docs_audit` 失效链接 0；
   - 新种子 `fuzz.ts --n 3000` 健全性缺陷 0。
6. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明。
7. 文档闭环：
   - 任务日志含“## 流程摩擦”；
   - 本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261125-s2-3-2b-arena-elide-diff`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261125-s2-3-2b-arena-elide-diff` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：第 0 步设计卡（共用设计卡 §11 加任务日志）结构合格：单一出口、3 处差距、两类前提判定器、12 条失败关闭防线、）

- **选择：** A（（推荐）B1 选 A：只改 arena_rt.ts 中 elideBorrow:true 分支的约 12 行，保留入口冲突检查和写检查，只跳过 checkBorrowCap、登记和 KR，默认关闭路径不变；B2 确认沿用 Q1 的 A6 和四层开关命名；step0_notes 追加进交接单后直接进入编码）；动作：resume（→ IMPLEMENTING）
- **说明：** 继续
- **拍板人与时间：** human，2026-11-25 22:31:13 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2b-arena-elide-diff_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **完成方与日期：** `agy-code`，2026-11-25
- **分支与主要提交：** `orch/T-20261125-s2-3-2b-arena-elide-diff`；代码提交 `6aab889e`（另含第 0 步设计卡 `fe71dc7d` 与收尾文档提交）
- **任务日志：** [`docs/log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md`](../log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md)

### 核心产出

1. **`compiler/src/backend/js/arena_elide.ts`（新增，根本解决）**：实现 `ArenaElideAnalyzer implements ArenaElidePolicy`（零 `verify/`、零 `sema/` 导入，零模块级可变状态，已入 `jrt_tests.ts` 导入守卫，未来 `S2.6` 可平移至 `backend/lower/`），涵盖两类检查消除、补充 #1 用户 `fn drop` 析构钩子（`DropStmt`/覆写旧值/内层块出口/同块 LIFO 后续声明/语句末临时值）、补充 #2 `prepare` 阶段站点键碰撞失败关闭、补充 #3 局部借用绑定逃逸白名单，及 3 个故障注入变异（`E-M1`/`E-M2`/`E-M3`）。
2. **`compiler/runtime/arena_rt.ts`、`arena_emit.ts`、`gen.ts`、`run.ts`、`jenny.ts`（根本解决）**：按 Q1 B1-A 仅微调 `arena_rt.ts` 中 `elideBorrow: true` 预留分支保留入口冲突检查与写检查点（`elideBorrow: false` 默认语义零变化）；`arena_emit.ts` 增加 `preparePolicy` 与 `emitAccess` 碰撞防线；打通 `GenOptions.elideArenaChecks`、`run.ts` `load(..., genOpts)`、`jenny run --elide-arena-checks`、`JENNY_ELIDE_ARENA_CHECKS=1` 四层开关（默认关）。
3. **`compiler/tools/arena_elide_diff.ts`（新增，`E41`）与 `compiler/tests/runtime/jrt_tests.ts`**：差分对抗测试进 `regress.ts` 作为 `E41` 并同步 `regression_catalog.md` §1；`jrt_tests.ts` 补锁补充 #1/#2/#3/#4（94 passed）。
4. **文档闭环**：同步设计卡 `docs/plan/archive/s2_3_2_arena_jrt_design.md` §11（含 G4 `文件:行号` 回填）、提案 P-35 卷首与总表 `README.md` 状态（不改正文）。无需更新 R15 台账。

### 实测验证（提交态 `6aab889e` 导出副本）

- **`E41`（`tools/arena_elide_diff.ts`）**：**69 例（对抗 47 + 语料正例 22）分歧 0**，访问点 **131**，实测消除 ① **31（23.7%）** / ② **11（8.4%）**，站点碰撞 **0**；3 个故障注入变异全抓（`E-M1` 7 例、`E-M2` 16 例、`E-M3` 13 例）；CLI 开关端到端通过。
- **2 刀导出副本撤回变异**：`R-M1`（撤别名写检查点）转红 **7** 例（全部 `cx03`）；`R-M2`（撤 kill 点判定）转红 **17** 例（`cx01`、`T1`、`T3`、`drop_hook_class1_kill`，全由 `ARENA_STALE_ACCESS`/`Invalid` 变为 `violation(UAF)`）。
- **全量回归**：`node tools/regress.ts --full --with-cli` **41 / 41 项通过**（`E18` 94 passed、`E19` tsc 0 错误、`E20` 90 passed、`E37` 15/15 一致、`E40` 0 绕过、`E41` 69/69 分歧 0、`E16x` 2088 条 × 6 遍差异 0）；`--catalog` **309 / 309 一致**。
- **新种子模糊**：`fuzz.ts --n 3000 --seed 20290101 --show 0` 接受 374，**健全性缺陷 0（内存）/ 0（类型）**。
- **`patch_census`**：对 `origin/develop`（`6e0b9fd8`）为 **`R -1`（`gen.ts` 55 (-1)），其余 S/F/T/W/K/G 全为 `+0`**。
- **`docs_audit` & `preflight`**：失效链接 **0**；`preflight.ts` 退出码 **0**。

### 未做 / 交接给后续

- 阶段 4 C99 后端的消除与差分测试不在本单（待阶段 4）；抽 `backend/lower/` 不在本单（待 `S2.6`）；`D261`、`G-35`～`G-37`/`T14` 保持原状态不触碰。

---

## 验收结论

- **结论：** 退回返工
- **验收线与日期：** `claude-acceptance`，2026-11-25（编排模式首轮，验收对象 `8dff6eb9`）
- **报告：** [`docs/tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md`](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md)；留出探针 [`2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/README.md)
- **实现：** 判定器、`arena_rt.ts` B1-A 微调、四层开关透传审阅合格，修法性质均为根本；29 个单文件留出探针 + 4 个跨模块 / 配对入口 + 7 条过检复核版，开 / 关消除全部一致，本单健全性缺陷 0。
- **退回原因（漏测）：** 撤回设计卡 `FC2-8` 的三处控制流防线（`while` 循环头清空、`for` 循环头清空、`if` 分支汇合清空）后，`E41` 与 `jrt_tests` 全绿，开消除模式会产生 `violation(UAF)`，只有验收线探针 `h07` / `h30` / `h19` / `h21` 能抓到。
- **必改清单：**
  1. 把上述四种控制流形态加进 `E41` 对抗用例（`expectOff` 断言 `ARENA_STALE_ACCESS`），最好配一个“汇合 / 循环头不清空”的显式变异纳入自验；任务日志记录三刀撤回转红实测。
  2. `E41` 内联与跨模块用例补齐类型标注、去掉对无资源值的 `drop`，做到 `jenny check` 零错误；确属检查器静态拒绝或受 `D267` 阻挡的用例（`t3_base_closure_rebind_default`、`t12b_*`）列例外名单并写理由，建议加“除例外外 `check` 零错误”断言。
- **新登记台账（范围外、基线既有）：** `D267`（闭包体 `expr?` 语句令检查器崩溃）、`D268`（用户自定义 `fn assert` 被 `jrt` 静默替换为内建断言）。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **完成方与日期：** `agy-code`，2026-11-25（对照首轮验收报告 [`2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md`](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md) §7 两项必改清单）
- **分支与返工提交：** `orch/T-20261125-s2-3-2b-arena-elide-diff`；代码提交 `b3ca01bf`（另含返工文档提交）

### 返工改动（均为根本解决 / 测试补锁，无临时补丁）

1. **把 `FC2-8` 控制流防线锁进 `E41` 并增显式变异 `E-M4`**：
   - 在 `compiler/tools/arena_elide_diff.ts` 新增 4 条控制流对抗用例（`fc2_8_while_loop_kill` 同 `h07`、`fc2_8_for_loop_kill` 同 `h30`、`fc2_8_if_merge_kill` 同 `h19`、`fc2_8_inner_block_arena_drop` 同 `h21`），每条 `expectOff` 均断言 `Fault("ARENA_STALE_ACCESS")`；
   - 在 `compiler/src/backend/js/arena_elide.ts` 新增第 4 个故障注入变异 `ignore_cf_merge_and_loop_clear`（`E-M4`），覆盖 `WhileStmt` / `walkForStmt` 循环头与 `IfExpr` 分支汇合不清空，纳入 `MUTANT_CHECKS` 必抓全部 4 条 `FC2-8` 用例。
2. **`E41` 对抗用例过检与过检守卫**：
   - 补齐全部 51 条内联与跨模块对抗用例的类型标注，消除对无资源值的 `drop`（`E0221`），并修正跨模块入口文件名 `app.jn` 与 `e2e_p1_p2_p5_p8_p10_p11` 块作用域释放；
   - 在 `arena_elide_diff.ts` 新增 `verifyCheckGate` 与显式例外表 `CHECK_EXEMPTIONS`（仅 1 例 `t12b_base_default_same`，受基线 `D267` 闭包 `expr?` 语句 `TyCoverageError` 阻挡），硬断言所有非例外用例（50 / 51）通过 `jenny check` 零错误且例外表无陈旧项。

### 返工提交态实测（`b3ca01bf` 导出副本）

- **`E41`**：**73 例（对抗 51 [check 过检 50 / 例外 1] + 语料正例 22）分歧 0**，访问点 **139**，实测消除 ① **30（21.6%）** / ② **12（8.6%）**，站点碰撞 **0**；变异自验 **`E-M1` 抓 8 例、`E-M2` 抓 16 例、`E-M3` 抓 13 例、`E-M4` 抓 4 例**；CLI 开关通过。
- **验收报告 3 刀撤回变异复测（`b3ca01bf` 导出副本，每刀只动一处）**：
  - **MB**（`WhileStmt` 循环头不清空）：`E41` 转红（`exit=1`），`fc2_8_while_loop_kill` 报 `ARENA_STALE_ACCESS` vs `violation(UAF)`；
  - **ME**（`walkForStmt` 循环头不清空）：`E41` 转红（`exit=1`），`fc2_8_for_loop_kill` 报 `ARENA_STALE_ACCESS` vs `violation(UAF)`；
  - **MD**（`IfExpr` 分支汇合不清空）：`E41` 转红（`exit=1`），`fc2_8_if_merge_kill` 与 `fc2_8_inner_block_arena_drop` 共 2 处报 `ARENA_STALE_ACCESS` vs `violation(UAF)`。
- **门禁**：`node tools/regress.ts` **41 / 41 项通过**（`E18` 94 passed、`E19` tsc 0 错误、`E20` 90 passed、`E37` 15/15 一致、`E40` 0 绕过、`E41` 73/73 分歧 0）；`--catalog` **309 / 309 一致**；`patch_census` 维持 **`R -1` 其余 `+0`**；`docs_audit` 失效链接 **0**；`preflight.ts` 退出码 **0**。无需更新台账（`D267` / `D268` 已由验收线登记）。

---

## 复核结论

- **结论：** 已验收
- **验收线与日期：** `claude-acceptance`，2026-11-25（编排模式复核轮，验收对象 `fac88d1f`）
- **报告：** [`docs/tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_rework.md`](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_rework.md)
- **核对：** 上轮两项必改都已完成。首轮 MB / ME / MD 三刀撤回（`while` / `for` 循环头、`if` 汇合不清空）在新 `E41` 上全部转红；`E41` 过检守卫有效（删掉唯一例外后转红），验收线独立逐段 `check` 45 / 46 段零错误，唯一例外是 `D267`。实现部分未变，修法性质维持根本；留出探针 36 / 36 + 跨模块 4 个入口开 / 关一致；本单健全性缺陷 0。
- **收尾：** P-35 卷首 `S2.3-2b` 状态行与提案总表已追加“已验收”。交接单没有点名要关闭的台账条目；`D267`、`D268` 仍开放。
