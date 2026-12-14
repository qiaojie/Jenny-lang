# T-20261202-d342-shell-implicit-move：根治 `D342` 控制流壳与短路求值隐式移交 `UniqueMove` 绑定致运行期 `[READ_MOVED]` / `[DOUBLE_DROP]`

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，独立批次 [`B-20261202-d342-shell-implicit-move`](../orchestrator/batches/B-20261202-d342-shell-implicit-move/plan.md)，一单，**带第 0 步（`step0_required: true`）**。
- **排期与防撞车边界：** 本单仅修改 [`ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) 消费位/分支求值逻辑与 `spec_corpus/E0211`，不触碰 `decl_check`、`gen.ts`、`jrt.ts` 或规范真值源。与 `B-20261202-s2-8-prep` 100% 零文件重叠，与 `B-20261202-builtin-prep` 的第 1、2 单零重叠（仅第 3 单 `Builtin-Prep-3` 同样修改 `ownership_checker.ts` 的 `elemFrozen` 区域——建议本单先行合入或与 `Builtin-Prep-1`/`2` 并行抢在 `Builtin-Prep-3` 之前合入）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261202-d342-shell-implicit-move`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不单独交；由第 0 步在任务日志开头核对全部产值控制流/短路构造点位与 `impact-predict`。
- **规范变更级别：** 无规范变更（严格落实 [`core/02_ownership_and_borrowing.md`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §3.1 第 4–6 条显式 `own` 消费与返回移交规则）。
- **落地的提案：** 无。
- **台账：** 关闭 [`D342`](../ledger/compiler.md#d342)（🔴 Major，Wave 3 `S2.8-Z` 出口硬门槛之一）。

## 用户已定（2026-12-02 拍板方案 A）

1. **非返回位产值壳与短路表达式（`dest === "value"` 及 `consumeInit`）**：
   - 控制流壳（`if` / `match` / `catch`）与可空短路（`a ?? b`、`a ?? return/break/continue`）在产出值（`dest !== "discard"` 且 `dest !== "ret"`）时，其结果在运行期是一个新建值槽，各臂尾表达式、`catch` 成功边 `cond`（`e.valueFromCond === true`）、`??` 左右操作数及 `coalesce` 的 `e.left` 均处于**值产出/消费位置**；
   - 因此，凡该位置为 `UniqueMove` 具名位置（`rootPath !== null`）且未显式写 `own`——无论外层是 `val y = if c { r1 } else { r2 }`、赋值/字段/数组元素，还是**只读借用实参 `peek(if c { r1 } else { r2 })`**（实测 `jrt` 同样从槽位搬走 `r1` 触发 `[READ_MOVED]`！）——均必须按 `consumeInit(..., false)` 口径静态拒绝并报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**；写 `own r1` 时按分支置 `Moved` 并经 `phiMoved` 合并（含 `D133` `mayLive` 三点格）。
2. **`return` / `raise` 位置的控制流壳（`dest === "ret"`）**：
   - 对齐 `core/02 §3.1` 第 4 条 `return r1` 免写 `own` 规则：在 `return if c { r1 } else { r2 }`（含嵌套壳）中，各臂尾表达式（及 `catch` 成功边）必须走与顶层 `checkReturn` 一致的所有权消费判定——
     - 若绑定为**拥有值（如局部 `val`/`var`、`own` 形参）**：按分支将其在对应臂内置 `Moved`，出口经 `phiMoved` 合并（使 `E0204-N13` / `P14` 的 `DropEff` 精确守恒：单边移出记 `MaybeMoved` 补析构，双边移出则 `mayLive = false` 函数出口不重复计入析构）；
     - 若绑定为**非拥有绑定（默认只读形参 `r1: Res`、`mut` 形参、模式借用绑定、`static`）**：同顶层 `return r1` 一样必须静态报 **`E0211`** 绑定变体（实测基线 `fn p2(r1: Res, own r2: Res, c: bool) -> Res { return if c { r1 } else { r2 } }` 漏报并在 `jrt` 触发 **`[DOUBLE_DROP]`**！）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **全构造点位穷举核对（严防只修 `if` 漏掉同构节点）**：
   在 [`ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) 逐一核查以下 **5 类** 产值透传点位在 `jrt` 中的真实求值语义与检查器现状（起草前基线实测均复现 `[READ_MOVED]` 或 `[DOUBLE_DROP]`）：
   - ① **`consumeInitBody`（`:2257`）与 `checkExpr` `"value"` 去向下的 `checkBranch`（`:1334`）**：`val y = if c { r1 } else { r2 }`、`match x { ... => r1 }`，以及只读实参位 `peek(if c { r1 } else { r2 })`（注意：`discard` 语句位 `if c { r1; }` 不消费值，不得误伤！视图类型 `IsView(ty)` 如 `val s: str = if c { s1 } else { s2 }` 或擦除为栈 `dyn` 如 `val d: dyn P = if c { r1 } else { r2 }` 的借用/转发语义须逐一核实不误伤！）；
   - ② **`checkReturn`（`:2284`）遇 `value.kind === "branch"`（`:2293`）**：核实各臂尾递归走 `checkReturn` 消费逻辑（含拥有绑定置 `Moved`、非拥有绑定报 `E0211`、冗余 `own` 报 `W0203`、局部 `BumpArena` `R4` `E0322`、围栏 guard `E0227`、返回视图 `E0207`）且与 `armStart` 块内局部绑定析构不双计；
   - ③ **`catch` 表达式（`branch` 且 `e.valueFromCond === true`）**：`val y: Res = r catch err { own r2 }` 中成功边 `e.cond`（当 `r: Res ! MyErr` 具名绑定不带 `own` 时）与 `catch` 臂尾的对称消费检查；
   - ④ **二元可空合并 `a ?? b`（`seq` 且 `e.op === "??"`，`:4991`）**：`val y: Res = o1 ?? r2` 与 `val y: Res = (own o1) ?? r2` 中左（可空解包为 `T`）右两侧具名 `UniqueMove` 位置缺 `own` 的拦截（注意 `TrivialCopy` / `SharedValue` / `IsView` 照常放行）；
   - ⑤ **发散可空合并 `o ?? return/break/continue`（`coalesce`，`:4671`）**：`val y: Res = o ?? return ...` 中成功边将 `o` 解包移入结果值，若 `o: Res?` 未写 `(own o) ?? return ...` 须报 `E0211`（实测基线两次 `o ?? return 0` 零诊断过检并在 `jrt` 触发 `[DOUBLE_DROP]`）。
2. **`D133` 交互与 `impact-predict`**：
   - 核实 `tmps` 透传别名（`fwd`）与 `claimTemp` 在修补后不产生多余临时析构或漏记 `DropEff`（实测 `E0204-N13`、`E0204-P14` 及全套 `E0204` 语料）；
   - 运行 `node compiler/tools/impact_scan.ts` 预扫全仓语料：确认存量正例有无未写 `own` 的 `UniqueMove` 壳/短路写法（若有则逐条列出判定依据）；`## 待用户裁定项` 若为空写“无”。

## 1. 必读

- 规范与台账：[`core/02 §3.1`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`core/04 §5.4`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`compiler.md #d342`](../ledger/compiler.md#d342)、[`2026-12-02_dropeff_inference_step0_check.md`](../tests/2026-12-02_dropeff_inference_step0_check.md) §需留意事项 #1。
- 源码与现有测试：[`ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)（`:1040-1065`、`:1334-1372`、`:2250-2360`、`:4671-4690`、`:4990-5035`）、`compiler/tests/spec_corpus/E0211/`、`compiler/tests/spec_corpus/E0204/{E0204-N13,E0204-P14}`、`compiler/tests/runtime/ownership_tests.ts`。

## 2. 要做什么

1. **在 `ownership_checker.ts` 统一收口产值壳与可空短路的所有权消费**：
   - 覆盖第 0 步核实的全部 5 类点位（`if`/`match` 值位与只读实参位、`return` 壳位、`catch` `valueFromCond`、`a ?? b`、`o ?? return/break/continue`），做到同一套规则统一分流（拒绝散落特判补丁）；
   - 确保语句丢弃位（`if c { r1; }`）、视图借用（`val s: str = if c { a.as_str() } else { b.as_str() }`）、栈 `dyn` 擦除（`val d: dyn Tr = if c { r1 } else { r2 }`）以及 `TrivialCopy` / `SharedValue` 行为 100% 保持不变。
2. **新增 `spec_corpus/E0211` 与运行期执行回归**：
   - 负例（均须报 `E0211`）：① `val y = if c { r1 } else { r2 }`；② `peek(if c { r1 } else { r2 })`（只读借用形参下的壳）；③ `fn f(r1: Res, own r2: Res, c: bool) -> Res { return if c { r1 } else { r2 } }`（非拥有形参）；④ `r catch e { own r2 }`（`r` 未 `own`）与 `(own r) catch e { r2 }`（`r2` 未 `own`）；⑤ `o1 ?? r2` / `(own o1) ?? r2` / `o1 ?? (own r2)` 与 `o ?? return ...`（缺 `own`）；⑥ 单边 `if c { own r1 } else { own r2 }` 后再次读取 `r1` 报 `E0201`；
   - 正例（`mode: run`，断言结果且 `jrt` 0 违例、GC/内存守恒）：① `val y = if c { own r1 } else { own r2 }`（验证未选中分支经 $\phi$-Join 正确析构、无泄漏无双释）；② `return if c { r1 } else { r2 }`（局部拥有绑定免写 `own` 正常返回，以及自定义 `drop` 带 `IO` 在双边返回时零误报 `E0204`、单边返回时准确计入 `E0204`）；③ `(own o1) ?? (own r2)` 与 `(own o1) ?? return ...`；④ 栈 `dyn` 与 `str`/`[]i64` 视图经 `if`/`match` 合流正例。
3. **台账同步**：在 `compiler.md` 将 `D342` 更新为“已修，待验收线关闭”并追加状态轨迹。

## 3. 不做什么

- 不改语言规范文档、真值源或生成物；
- 不碰 `ownership_checker.ts` 中与切片 `elemFrozen`（`D335`/`D337`，归 `Builtin-Prep-3`）相关的逻辑；
- 不改 `jrt.ts` 或 `gen.ts`。

## 4. 完成标准

1. `impact_scan` 除第 0 步明确预测项外 **0 预测外变化**；四个 `*-check` 零漂移。
2. `cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致；`E34` `capability` 跳过数不增。
3. 从本批次 `docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/fuzz_seeds.json` 取未用种子追加进 `allocations`（`phase: "IMPLEMENTING"`），跑 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`（及 `--gc-audit=stress`），健全性缺陷与审计缺陷均为 `0`。
4. **撤回变异（导出副本上做，每刀必红）**：
   - **M1**：撤回值位 `checkBranch` 臂尾的消费检查，确认 `val y = if c { r1 } else { r2 }` 与 `peek(if c { r1 } else { r2 })` 漏报 `E0211` 变红；
   - **M2**：撤回 `return` 壳臂尾的 `checkReturn` 消费检查，确认 `return if c { r1 } else { r2 }`（`r1` 为只读形参）漏报 `E0211` 变红；
   - **M3**：撤回 `??` / `coalesce` 的 `UniqueMove` 消费检查，确认 `(own o1) ?? r2` 或 `o ?? return` 负例漏报 `E0211` 变红。
5. `node tools/preflight.ts --task T-20261202-d342-shell-implicit-move --base origin/develop` 退出码 `0`；补全任务日志与本单末尾 `## 完成情况汇总`。

## 验收线核查要点（给 `claude-acceptance`）

- 重点用对抗留出探针攻击**多层嵌套组合**：`match` 内嵌 `if`、`if` 臂尾接 `??`、`(if c { own r1 } else { own r2 }).consume_own_self()`、泛型无约束 `T`（保守按 `UniqueMove` 判 `E0211`）vs `<T: TrivialCopy>` / `<T: SharedValue>` 放行、以及带用户 `drop`（含效果标签）在分支部分移出下的 `DropEff` 精度；
- 验收通过时将 `compiler.md` 中 `D342` 总览状态改为“已验收”并追加状态轨迹。

---

## 人工决策记录（Q1：完成 D342 第 0 步全 BcExpr 触点审计、结构设计卡、导出副本原型 7,382 文件预扫（0 新增拒绝）及 ）

- **选择：** A（（推荐）不改 gen.ts，catch 成功边即使在 return 内也要求显式 own（catch 臂尾仍免写 own））；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-03 02:19:37 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/decisions/T-20261202-d342-shell-implicit-move_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-12-02）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【必补·回归防线】ownership_checker.ts 的 checkStmtBody 里 `case "expr"` 现在只在 `tailDest === undefined` 时，才把返回 never 的调用当作原子终止语句（置 flow="return"，依据 next/00 §2.2 第 1 条、决策 R5b）。设计卡把非 discard 的 effDest 下传给所有臂后，臂尾的 never 调用会拿到 tailDest，从而丢失发散判定。验收线已在基线实测：`val y: i64 = if c { die() } else { die() }` 后连写两次 `take(own r1)`，基线零诊断（两臂都发散，后续语句不可达，对齐 E0201-P11）；如果丢了判定，就会冒出新的 E0201 误报，D133 也会多记析构。实施时必须让 never 判定对 value / ret / raise 去向的臂尾同样生效，并把这一形态（含 `return if c { r } else { die() }`、`val y: Res = if c { own r1 } else { die() }`）加进正例语料和撤回变异。
- 【必补】新增 BranchDest "raise" 后，逐处核对所有 `dest === "ret"` 的比较（checkBranch 的 toRet → blockExit 等），对 "raise" 要有明确处理。另补探针 `raise if c { e1 } else { e2 }`：拥有的局部错误绑定放行；借用 / 只读形参错误绑定报 E0211；臂尾是视图时只报 E0203，不叠报 E0202 / E0207。R4（E0322）在 raise 臂尾保持跳过。
- 【确认项 1 答复·同意】&& / || 强制 effDest="discard" 成立：checkBranch 用 checkExpr 的默认 "value" 检查 e.cond；build.ts:625/636/741 的 && / || branch 都带 BinaryExpr src，右臂要么是 bool，要么是 is own 降级出来的宿主 ident，不是产值槽。日志里补记：逻辑短路 branch 不再登记 D133 tmps（fwd），因为只涉及 bool，不影响析构记账。
- 【确认项 2 答复·同意】?? 改为真短路（克隆栈 + phiMoved）有规范依据：core/02 §2.1 求值顺序第 1 条写明“&& / || / ?? 的短路不变”。补探针：`(own o1) ?? (own r2)` 之后再用 r2 报 E0201（可能已移交）；`o ?? die()` 右侧发散时不并入 normal；`o: i64?` / `String?` / `str?` 照常放行。
- 【确认项 3 答复·同意】R4 E0322 去重落点认可（arena_provenance.ts 的 r4LocalsOf 已遍历臂尾）。补探针：`return if c { p } else { q }`（p、q 为局部 BumpArena 产物）恰好报 2 条 E0322，每臂 1 条，不重复；臂内局部 BumpArena 与 catch 的 e.cond 各报 1 条；现有 E0322 语料零漂移。
- 【补探针维度·误伤防线】需要零诊断且 run 0 违例的正例：①栈 dyn 擦除经实参位的壳 `use_d(if c { r1 } else { r2 })`（use_d 的形参为 dyn Show；验收线已在基线实测零诊断、run 通过。ToDyn 挂在各臂叶子上，必须保持不误报）；②core/04 §6 示例形态 `res catch err { ... }`（res 为 `void ! E` 的具名绑定，处在语句位）不受 catch 丢弃位升格影响；③`r: i64 ! NErr`（NErr 带 String 字段）写 `r catch _ { 0 }` 照常放行（基线 `val y = r` 也放行，口径一致）。
- 【补负例 / 运行正例】return 位的 `??`：拥有的局部 o1 写 `return o1 ?? r2` 报 E0211；`return (own o1) ?? (own r2)`、`return (own o) ?? return 0` 进 mode: run 正例，jrt 0 违例。语句位 catch 的 `r catch _ { r2 };` 与 `(own r) catch _ { r2 };` 也要各有一例，分别覆盖缺 own 报 E0211 和补齐 own 后正常运行，并在任务日志“需留意事项”写明这两条口径。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方 / 时间：** `agy-code`，2026-12-03
- **实现提交：** `71e9ed96`（`feat(compiler)`，分支 `orch/T-20261202-d342-shell-implicit-move`）
- **任务日志：** [`docs/log/tasks/T-20261202-d342-shell-implicit-move.md`](../log/tasks/T-20261202-d342-shell-implicit-move.md)
- **核心交付：**
  1. 在 [`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) 统一收口 5 类产值控制流壳与可空短路的所有权消费（根本修复，零平行表）：扩展 `BranchDest` 含 `"raise"` 并经 `checkBlock`/`fence` 透传；抽出唯一消费入口 `evalProducedValue` 与 `checkReturnConsume`；按 `Q1 = A` 使 `catch` 成功边全位置显式 `own`、`catch` 臂尾在 `return` 位免 `own`；`&&`/`||` 强制 `"discard"` 防误伤；`??` 改为真短路分支（克隆栈 + `phiMoved`）守恒 `D133` `mayLive`；`isNeverCall` 覆盖全部臂尾与 `??` 右侧；`R4` `E0322` 去重不叠报。
  2. 新增 33 条规范语料（`E0211-N95`～`N111`、`E0211-P18`～`P25`、`E0201-N84`～`N85`、`E0204-N64`～`N65` / `P35`～`P36`、`E0203-N60`、`E0322-N7`）与 3 组 `ownership_tests.ts` 运行/精确计数测试，并同步更新 2 条早期 M1 `sema/run_tests.ts` 夹具。
  3. 台账 [`docs/ledger/compiler.md`](../ledger/compiler.md)：`D342` 更新为“已修，待验收线关闭”；第 0 步新登记外围基线 🔴 Major `D359`～`D362` 另单高优排期。
  4. 批次 fuzz 登记：[`docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/fuzz_seeds.json`](../orchestrator/batches/B-20261202-d342-shell-implicit-move/fuzz_seeds.json) 追加种子 `684224000`。
- **G4 提交态实测：**
  - 导出副本 `regress.ts`：**45 / 45 通过**（`E16` `2904/2904`、`E19` `tsc 0 错误`、`E21` `18 passed`、`E34` `capability 0`、`E36` 冲突 `0`、`E37` `16/16`、`E42` `formal_lags=0`）；`--catalog` **309/309 一致**；
  - 新种子 fuzz `684224000`（常规 + `--gc-audit=stress`，`n=3000`）：健全性缺陷 **0 / 0**，审计缺陷 **0**；
  - 导出副本撤回变异 **M1～M4 全部变红**；
  - `patch_census`：`T`/`W`/`F`/`K` 净增 `0`，`R -1`，`S +2`。

---

## 验收结论

- **结论：** 已验收
- **验收线 / 时间：** `claude-acceptance`，2026-12-03；验收对象 `4d2234a6`（实现 `71e9ed96`）
- **报告：** [`2026-12-02_d342_shell_implicit_move_acceptance.md`](../tests/2026-12-02_d342_shell_implicit_move_acceptance.md)；留出探针 [`2026-12-02_d342_shell_implicit_move_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_d342_shell_implicit_move_acceptance_probes/README.md)
- **门禁（主控实测）：** `regress --full --with-cli` 45/45，`--catalog` 一致，`impact_scan` 预测外变化 0，新种子 fuzz `684224001` 健全性 / 审计缺陷 0。
- **修法性质：** 根本（值位壳、`return` / `raise` 壳、`catch` 成功边、`??`、`coalesce` 统一收口到 `evalProducedValue` / `checkReturnConsume`）；无补丁、无临时措施。
- **撤回变异：** V1～V7 共 7 刀全部变红（V4 `isLogicBin` 由 `E9` `multi_left_chain` 锁住，V6 R4 去重由 `ownership_tests` 锁住）。
- **留出探针：** 五维 + DropEff 精度 H01～H40 全部符合期望，无误伤回归。
- **台账：** `D342` → 已验收（根本）；新登记基线既有 🟡 Minor `D363`（壳臂尾 `*p` 绕过附录 C `R3`，漏报 `E0205`，与本单根因独立）。
