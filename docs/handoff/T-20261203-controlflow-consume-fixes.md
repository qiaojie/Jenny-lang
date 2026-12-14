# T-20261203-controlflow-consume-fixes：根治 `D359`～`D362`（控制流消费与 `gen.ts` 4 条 🔴 Major）及全 `BcExpr` 消费核对

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261203-wave3-red-major-cleanup`](../orchestrator/batches/B-20261203-wave3-red-major-cleanup/plan.md) 第 2 单（依赖第 1 单 `T-20261203-jrt-fault-teardown-fixes` 合入），**带第 0 步（`step0_required: true`）**。
- **排期与防撞车边界：** 本单集中根治 `T-20261202-d342-shell-implicit-move` 第 0 步全 `BcExpr` 审计检出的 4 条基线 🔴 Major（`D359`～`D362`），并在第 0 步补做剩余 `BcExpr` 节点（`?.`、构造字面量、`guard`/`while`/`for`）与 `gen.ts` 的 1:1 消费/临时寿命核对表。本单不触碰切片模型（`!ro`/`!ef`/`D367`，归 `P-38`），与 `P-38` 红队评审 100% 零文件重叠；顺手在第 0 步确认是否可一并挂入近邻 🟡 Minor `D363`（同入口 3 行）。
- **分支和起点：** 编排器在第 1 单合入后，从最新 `origin/develop` 自动创建 `orch/T-20261203-controlflow-consume-fixes`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** 无规范变更（严格落实 [`core/02 §3.1/§4.1`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`core/03 §3.1/§3.4`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) 与 `P-25 DO-1` 现行规范；若 `D361` 或 `D362` 在第 0 步发现“静态拒绝 vs `gen.ts` 就地延寿/零拷贝”存在两种合法规范解读，立即写进第 0 步 `## 待用户裁定项` 报 `NEED_HUMAN` 拍板，不擅自择一！）。
- **落地的提案：** 无。
- **台账：** 关闭 [`D359`](../ledger/compiler.md#d359)、[`D360`](../ledger/compiler.md#d360)、[`D361`](../ledger/compiler.md#d361)、[`D362`](../ledger/compiler.md#d362) 共 4 条 🔴 Major（可依第 0 步确认是否顺带关闭同入口 🟡 Minor [`D363`](../ledger/compiler.md#d363)）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **逐条基线复现与前后端 1:1 对齐设计**：在基线导出副本上运行 [`baseline_extra_major_repro.jn`](../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) 逐条复现 `D359a`/`b`/`c`、`D360`、`D361`、`D362`，给出单一架构方案：
   - **`D359`（`PropagateExpr` `o?` / `r?` 作用于具名 `UniqueMove` 绑定）**：
     - 区分直接解包产值（`peek(o?)`、`val x = o?`、`return o?`）与 `D96` 链式借用（`r?.n` 改写的 `FieldExpr(PropagateExpr(r), n)`）：
       - 直接解包产值位（`dest === "value"`）：非 `own` 具名 `UniqueMove` 绑定（`o?` / `r?`）按消费位统一报 `E0211`（须写 `(own o)?`），且 `gen.ts` 对 `(own o)?` 按移交消费不触发 `[UAF]` / `[DOUBLE_DROP]`；
       - `return o?`（`dest === "ret"`）：与 `return r` 对齐（拥有绑定移交置 `Moved`、`gen.ts` `retValue` 同步走真移交不走 `rt.use` 复制；非拥有绑定报 `E0211`）；
       - `r?.n`（经 `D96` 改写为 `FieldExpr(PropagateExpr(r), n)`，或方法接收者 `r?.m()`）：明确核查 `gen.ts:4202` 如何对 `PropagateExpr` 做**就地只读借用解包**（不把 `r` 复制进语句临时并析构），既保活 `r?.n` 合法写法又根除 `[DOUBLE_DROP]`！
   - **`D360`（嵌套无分号丢弃块尾 `IfExpr` / `MatchExpr`）**：核查 `gen.ts` `block(b, null)`（`:2666`）、`loopBodyStmts`（`:2680`）及所有其他丢弃上下文（如 `catch` 丢弃块、`while`/`for` 块尾、`match` 丢弃臂），确保全部统一走 `this.exprStmt(b.tail)` 保持 `out = null`，零遗漏；
   - **`D361`（`val` 解构从语句级临时值派生 `UniqueMove` 借用绑定 + 壳宿主 `discard` 绕检）**：
     - ① 必修 `borrow_cfg/build.ts:486` `patternBindStmts`：非消费 `val` 解构宿主按 `"value"`（而非 `"discard"`）求值，封死 `val (a, b) = if c { p1 } else { p2 }` 绕过 `D342` 消费检查；
     - ② 对 `val (a, b) = mk_pair()`（语句级临时宿主派生 `UniqueMove` 借用绑定）：在 `core/02 §4.1`、`core/03 §3.4` 与现有 `P-29` 语料中核对期望语义——是**静态报 `E0207`**（语句临时不可借入局部绑定，引导拆行 `val tmp = mk_pair(); val (a, b) = tmp`），还是**由 `gen.ts` 将临时宿主升级为同作用域隐藏槽延长寿命**（若规范未明确规定二者之一，必须在 `## 待用户裁定项` 列出选项 A/B 报 `NEED_HUMAN` 请用户拍板！）；
   - **`D362`（`CatchExpr` 擦除为栈 `dyn` 经语句临时 `$v` 触发 `[UAF]`）**：核查 `val d: dyn Show = r catch _ { r2 }` 中 `gen.ts:4212-4229` 与 `core/03 §3.1` / `§3.4` / `P-25 DO-1`——明确是**让 `ownership_checker` 将 `CatchExpr` 擦除判为 `Temp_stmt` 报 `E0207`**（与 `r` 需先解包匹配一致），还是**让 `gen.ts` 支持就地零临时借用 `r` 成功槽**（同上，若存规范口径选择，进 `## 待用户裁定项` 请用户拍板）。
2. **剩余 `BcExpr` 消费与临时寿命全量核对表**：列出 `borrow_cfg` 全部表达式节点（重点查 `?.` 可选链、复合字面量嵌套壳、`guard is`/`while is`/`for` 临时值与 `dyn` 擦除），确认是否还有同类“检查器放行而 `gen.ts` 触发 `[UAF]`/`[READ_MOVED]`/`[DOUBLE_DROP]`”的基线缺口；若有，领号登记不越界静默吞掉。
3. **`impact-predict`**：在导出副本跑原型 `impact_scan.ts` 预扫全仓语料，确认零意外回归（若有既有语料踩中 `D359`/`D361`/`D362` 漏洞，逐条列明）。

## 1. 必读

- 规范与台账：[`core/02 §3.1 / §4.1`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`core/03 §3.1 / §3.4`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)、[`compiler.md #d359`～`#d362`](../ledger/compiler.md#d359)（及 `#d363`）、[`baseline_extra_major_repro.jn`](../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn)。
- 源码与测试：`compiler/src/verify/ownership_checker.ts`、`compiler/src/verify/borrow_cfg/build.ts`、`compiler/src/backend/js/gen.ts`、`compiler/tests/spec_corpus/{E0211,E0207,E0205}/`、`compiler/tests/runtime/{ownership_tests,exec_tests}.ts`。

## 2. 要做什么

1. **根本修复 `D359`～`D362`（及经第 0 步核准顺带处理的 `D363`）**：严格按第 0 步核准方案（及任何用户拍板结果）对齐检查器、`borrow_cfg` 与 `gen.ts`。
2. **补齐正反例语料与运行回归**：
   - `D359`：`peek(o?)` 负例与 `peek((own o)?)` 正例、`return o?`（拥有绑定正例 + 只读形参负例）、`r?.n` / `r?.m()` 运行正例（`jrt` 断言结果且 0 泄漏 0 双释）；
   - `D360`：多层嵌套无分号丢弃 `if`/`match` 块尾与循环体尾运行正例（`jrt` 断言 `r1` 仍存活且无 `[READ_MOVED]`）；
   - `D361`：壳宿主解构 `val (a, b) = if c { p1 } else { p2 }` 负例/正例，以及按裁定落地的 `val (a, b) = mk_pair()` 正例或 `E0207` 负例；
   - `D362`：按裁定落地的 `val d: dyn Show = r catch _ { r2 }` 正例或 `E0207` 负例（及对照合法写法）；
   - （若顺带修 `D363`）补 `E0205` 壳臂尾 `*p`（`heap fn`）负例与正例。
3. **台账同步**：在 `docs/ledger/compiler.md` 将 `D359`～`D362`（及若顺带修的 `D363`）推进为“已修，待验收线关闭”，只追加轨迹。

## 3. 不做什么

- 不改语言规范卷、四大真值源或生成物（除非用户第 0 步决策明确要求同步规范措辞）；
- 不碰切片模型（`!ro`/`!ef`/`D367`，由 `P-38` 承接）；
- 不碰 `jrt.ts` 故障拆除链（已由第 1 单收口）。

## 4. 完成标准

1. `impact_scan` 除第 0 步预测项外 **0 预测外变化**；`npm run typecheck` 0 错误；四个 `*-check` 零漂移。
2. 干净导出副本上 `cd compiler && node tools/regress.ts` **全项通过**，`--catalog` 一致；`E34` `capability` 0 新增；[`baseline_extra_major_repro.jn`](../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn) 中 `D359a`/`b`/`c`、`D360`、`D361`、`D362` 全部不再出现“过检后运行违例”。
3. 本批次新种子 `fuzz` 常规档、`--gc-audit=stress` 档与 `--gc-fault` 档均 `0` 健全性缺陷、`0` 审计缺陷、`0` R5b。
4. **撤回变异（导出副本上做，每刀必红）**：
   - **M1（`D359`）**：撤回 `PropagateExpr` 消费检查或 `gen.ts` `retValue`/`r?.n` 修复，确认对应语料或 `run` 用例变红；
   - **M2（`D360`）**：将 `block(b, null)` 改回 `rt.discard(this.gp(b.tail).code)`，确认嵌套无分号丢弃壳用例报 `[READ_MOVED]` 变红；
   - **M3（`D361`）**：撤回 `build.ts:486` 壳宿主 `"value"` 修复与临时解构修复，确认对应负例/运行用例变红；
   - **M4（`D362`）**：撤回 `CatchExpr` 栈 `dyn` 擦除修复，确认对应负例/运行用例变红。
5. `node tools/preflight.ts --task T-20261203-controlflow-consume-fixes --base origin/develop` 退出码 `0`；补齐任务日志与本单末尾 `## 完成情况汇总`。

## 验收线核查要点（给 `claude-acceptance`）

- 编写五维对抗留出探针攻击 `o?` / `r?.f` / `r?.m()` 在 `if`/`match`/`catch`/`??`/泛型无约束 `T` 下的嵌套组合、带自定义 `drop` 效果推导（`D133`）与 `val` 解构部分 `own` 字段组合；
- 核对第 0 步的剩余 `BcExpr` 消费核对表，抽查至少 2 个冷门节点（如 `?.` 链末段 `UniqueMove`、`guard is` 临时宿主）确认无同类前后端劈叉；
- 验收通过时将 `compiler.md` 中 `D359`～`D362`（及若顺带修的 `D363`）更新为“已验收”。

---

## 人工决策记录（Q1：第 0 步设计卡触点核对：D359 的解包消费检查、D360、D361 报 E0207、D363 连带修复在结构和规范依）

- **选择：** A（就地借用（实施方方案，推荐）：catch 的成功臂、后缀 `?` 在栈 dyn 擦除时借用宿主位置，gen.ts 用 rt.unwrapLoc 实现；同批在 core/03 §3.1 第 2 条的壳清单里补上 catch 和后缀 `?`（规范措辞随裁定同步，不另起提案））；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-04 02:28:09 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-controlflow-consume-fixes_Q1.md`

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方与时间**：`agy-code`，2026-12-04
- **关键提交**：`a2760f6e`（第 0 步设计卡、探针与 `D373`～`D375` 建账）、`ab08243f`（人工裁定 `Q1 = A`）、`054f8a1f`（根治 `D359`～`D363` 实现、24 条语料、4 条运行时用例与 `core/03 §3.1` 措辞同步）
- **核心改动（全部为根本解决，无临时补丁）**：
  1. **`D359`**：`ownership_checker.ts` `case "unwrap"` 直接位置解包纳入 `copyPlace`、`deref`/`index` 投影保持透明；`gen.ts` `PropagateExpr` 位置返回 `rt.unwrapLoc` 并补 `retValue` 拥有移交；`jrt.ts` 增 `unwrapLoc`、修 `propagate` 对位置实参的拷贝语义并保留 `anyError: true`、补 `lwrite` `ResV` `"0"` 槽就地覆写（未触碰第 1 单故障拆除链）。
  2. **`D360`**：`gen.ts` `block(b, null)` 与 `loopBodyStmts` 对丢弃块尾统一复用 `this.exprStmt(b.tail)`。
  3. **`D361`（含同源 `guard is`）**：`borrow_cfg/ir.ts` & `build.ts` 增 `produced: true` / `outlivesStmt: true`；`ownership_checker.ts` 对解构/通配壳宿主按 `"value"` 校验，并在 `checkBind` 对跨语句借用/视图绑定源自语句级临时报 `E0207`。
  4. **`D362`（按 `Q1 = A`）**：`gen.ts` `CatchExpr` 栈 `dyn` 擦除位就地借用 `rt.unwrapLoc`（错误分支走 `rt.copy`，非块臂尾走 `armTail`），同步更新 `docs/design/specs/core/03_views_and_origin.md` §3.1 第 2 条。
  5. **`D363`（连带修复）**：`ownership_checker.ts` `consumeInitBody` 调用 `checkStoredHeapFnDeref` 沿控制流壳产值叶子检查 `*p`（`p: heap fn`）报 `E0205`。
- **提交态实测摘要（`054f8a1f` 干净导出副本）**：
  - `node tools/regress.ts`：**46/46 通过**（`E16` 规范语料 `run 3002/3002`、`E21` 所有权 `22 passed`、`E23` 差分 `0/0` 健全性缺陷、`E34` `capability 0`、`E19` `tsc 0` 错、四大真值源 0 漂移）；`--catalog`：`310/310` 一致；
  - `node tools/impact_scan.ts`：可比 `7800` 文件中相同 `7798`、新增拒绝 `1`（`baseline_extra_major_repro.jn` `0→3`）、其他诊断变化 `1`（`d363_shell_heapfn_deref_r3.jn` `1→4`）、`E0201-N51.jn` 0 差分，**0 预测外变化**；
  - `node tools/fuzz.ts`（批次种子 `675988006`，已登记于批次 `fuzz_seeds.json`）：常规档、`--gc-audit=stress` 档与 `--gc-fault` 档均 **`0` 健全性缺陷、`0` 审计缺陷、`0` R5b**；
  - 独立单点撤回变异（8/8 必红）：`M1a`、`M1b`、`M1b-ret`、`M2`、`M3a`、`M3b`、`M4`、`M5(D363)` 全部独立翻红；
  - 台账：[`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D359`～`D363` 已推进至“已修，待验收线关闭”；界外新发现基线 🔴 Major `D373`～`D375` 保持“开放”。
- **详细记录**：见 [`docs/log/tasks/T-20261203-controlflow-consume-fixes.md`](../log/tasks/T-20261203-controlflow-consume-fixes.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线与时间：** `claude-acceptance`，2026-12-04；验收对象 `70879a24`（实现 `054f8a1f`）
- **报告：** [`docs/tests/2026-12-03_controlflow_consume_fixes_acceptance.md`](../tests/2026-12-03_controlflow_consume_fixes_acceptance.md)；留出探针 [`docs/design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/README.md)
- **门禁：** 主控事实块 `regress --full --with-cli` 46/46、`--catalog` 一致、`impact_scan` 预测外 0、fuzz 种子 `675988007` 健全性缺陷 0/0；验收线 8 刀撤回变异全部翻红；五维留出探针 16 组，除下条外全部符合期望。
- **必改（R1，`D359` 泛型漏路径，局部修复）：** 泛型函数里拥有绑定的 `return o?`（`own o: T?` 形参、`T?` / `T ! E` 拥有局部）及返回臂尾 `return if c { o? } else { null }` 新报 `E0211`，而同函数的 `return o` 与具体类型的 `return o?` 不报。根因是 `checkReturnConsume` / 返回臂尾在返回类型 `isViewTy` 为真时直接 `checkExpr`，落进本单新加的 `unwrap` → `copyPlace`。按 `return o` 同一套逻辑处理“`unwrap` 内层为整绑定路径”（拥有绑定 `markMoved`、非拥有报 `E0211`、保留 `D133` 失败边），补泛型正例与只读形参反例；锁定探针 `local/h02b_ret_prop_generic.jn` 返工后应 0 诊断、run 0 违例。
- **台账：** `D359`～`D363` 本轮不追加“已验收”，复核通过后收尾；`D373`～`D375` 仍开放。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方与时间**：`agy-code`，2026-12-04（返工轮 1）
- **返工提交**：`2436c445`（根治退回项 R1 与新增 5 条 `E0211` 语料 + `ownership_tests.ts` #19 泛型实跑）
- **修复内容（修法性质：根本）**：
  - [`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts#L2511-L2580)：抽出 `returnWholeBinding` 供 `checkReturnConsume` 整绑定返回与 `isViewTy(rt)` 分支下的直接整绑定 `unwrap`（非 `await`、非 `ToDyn` 擦除）共用，对拥有 `unique`/`shared` 绑定执行 `markMoved`、非拥有绑定报 `E0211` 并保留 `D133` 失败边 `notePlaceFailEdges`；未在 `case "unwrap"` 新增语法特判。
  - 新增 `spec_corpus/E0211` 正例 `E0211-P28.jn`（覆盖泛型 `own o: T?` 的 `return o?`、`if` 臂尾、`match` 臂尾、`T?`/`T ! E` 拥有局部与 `catch` 恢复臂 `r2?` 及 `str?` 对照）与 4 条单分支反例 `E0211-N121.jn`～`N124.jn`（泛型只读/`mut` 形参与 `if` 臂尾及 `Id<T ! MyErr>`）；扩展 `ownership_tests.ts` #19 实跑泛型成功与空/失败路径。
- **提交态实测摘要（`2436c445` 干净导出副本）**：
  - 锁定探针 [`h02b_ret_prop_generic.jn`](../design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/local/h02b_ret_prop_generic.jn)：`check` **0 诊断**、`run --fn entry` **`1/1` pass（0 违例 0 泄漏）**；
  - `node tools/regress.ts`：**46/46 通过**（`E16` 规范语料 `run 3007/3007`、`E21` 所有权 `22 passed`、`E23`/`E24` `0/0` 健全性缺陷、`E34` `capability 0`、四大真值源 0 漂移）；`--catalog`：`310/310` 一致；
  - `patch_census`：合计 `S 72(+3)、F 27、T 9、R 272(-1)、W 125、K 41、G 11`（较首轮零增量）；
  - 独立撤回变异 **M1c**：`E0211` `144/145`（`P28` 翻红）、`ownership_tests.ts` 翻红、`h02b_ret_prop_generic.jn` 翻红（2 条 `E0211`）；
  - 台账：[`docs/ledger/compiler.md`](../ledger/compiler.md) `D359` 已追加返工轨迹（仍为“已修，待验收线关闭”）。
- **详细记录**：见 [`docs/log/tasks/T-20261203-controlflow-consume-fixes.md`](../log/tasks/T-20261203-controlflow-consume-fixes.md)。

---

## 复核结论

- **结论：** 已验收
- **验收线与时间：** `claude-acceptance`，2026-12-04；复核对象 `423978ff`（返工实现 `2436c445`）
- **报告：** [`docs/tests/2026-12-03_controlflow_consume_fixes_acceptance_rework.md`](../tests/2026-12-03_controlflow_consume_fixes_acceptance_rework.md)（首轮报告 [`2026-12-03_controlflow_consume_fixes_acceptance.md`](../tests/2026-12-03_controlflow_consume_fixes_acceptance.md)）
- **退回项 R1：** 已根本修复（`return o` / `return o?` 共用 `returnWholeBinding`），锁定探针 `h02b_ret_prop_generic.jn` 0 诊断、run 通过；复核撤回变异 2 刀均翻红（`E0211` 144/145、133/145）。
- **门禁：** 主控 `regress --full --with-cli` 46/46、`--catalog` 一致、`impact_scan` 预测外 0、fuzz 种子 `675988008` 健全性缺陷 0/0；五维留出探针 17 组（含复核新增 H12）全部符合期望。
- **台账：** `D359`～`D363` 已追加“已验收（根本，报告 2026-12-03_controlflow_consume_fixes_acceptance_rework.md）”，总览状态改为“已验收”；`D373`～`D375` 仍开放。
