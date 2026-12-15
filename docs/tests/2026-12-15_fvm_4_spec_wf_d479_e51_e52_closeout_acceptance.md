# 验收报告：`T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout`（`FVM-4`）

- **验收方**：`claude-acceptance`（独立验收线）
- **日期**：2026-12-15
- **验收对象提交**：`9877d88b`（核心实现 `52cd6b0b`；相对 merge-base `37f12f19` 改动 29 个文件）；验收 worktree 起点 `27eccdeb`
- **交接单**：[`T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md`](../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)
- **任务日志**：[`T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md`](../log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)
- **留出探针**：[`2026-12-15_fvm_4_acceptance_probes/`](./2026-12-15_fvm_4_acceptance_probes/README.md)
- **结论**：**退回返工**（只缺测试锁，`kind = test_gap`；实现本身核对正确，本单健全性缺陷 0）

## 一句话结论

`spec_wf` 两类分层、动态位宽 `mathOnly`、`Fm2`/`Fm6`、`RC3`、`E51`/`E52` 接入都按设计落地，20 个留出探针文件（本地、配对 `.jni`/`.jn`、成员导入、模块限定、同名异源）结论全部正确。但 10 刀撤回变异里有 4 刀在 `E51`+`E52` 下全绿存活：规约 `if` 的 else 分支、`??` 回退臂、`match` 臂体这三处 `wf` 被整段丢掉时没有任何测试变红，`mathOnly` 除法位宽从 `w_L + 1` 改成 `w_L`（使 `BitVec` 档把 `i64.MIN / -1 < 0` 证毕）也没有测试变红。按验收 SOP §4 第 3 条判漏测，退回补锁。

## 1. 门禁实测（主控事实块，验收线未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 52/52（`E51` 24/24；`E52` 67/67，非线性目标 5：证毕 4、证伪 1、unknown 0；`E16x` 3518 条 × 5 遍 + CLI 壳 16 条差异 0，135.0 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `108 / 45 / 7 / 214 / 171 / 39 / 13`（与实施方自报一致，零增量） |
| `impact_scan` | 可比文件 6159 个，预测外变化 0 |
| 新种子 fuzz `278148000` | 退出码 1；健全性缺陷 0（内存）/ 1（类型）；GC 审计 0；R5b 0。唯一缺陷经主控 A-gate 双侧重放判为基线既有，见 §6 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

实施方日志报的 `E51` 24/24、`E52` 67/67、非线性 5 目标 4/1/0、`patch_census` 零增量、`impact_scan` 0 预测外变化，与事实块一致。验收线在 `/tmp` 副本上实跑未变异基线也是 `E51` 24/24、`E52` 67/67。

## 2. 代码审阅要点

逐文件对照 merge-base 副本审阅了 `compiler/src/fv/` 下 14 个改动文件和 `compiler/tools/regress.ts`、`regress_schedule.ts`：

- **`wf` 收集机制**（`vir_ctx.ts` `specWfStack` / `withSpecWfScope` / `pushSpecWfCond`）：`lowerSpecExprWithSubst` 每次进入都另建栈并在 `finally` 恢复（`specMode`、`specWfStack` 与 `inSpecExpr` 时代的其余字段同处），嵌套构造不变式降级不会串帧。`specElemAssumes`（要假设的类型事实）和 `specWfStack`（要检查的义务）分开，符合第 0 步补充。
- **Class I**：入口 `requires` 先 `assert(spec_wf)` 再 `assume`；出口 `ensures`、构造点、模块内 `pub` 调用点、出口 `struct invariant` 三档都发 `spec_wf`，只有 `contracts`/`full` 续发 `fn_ensures`/`struct_invariant`；调用点 `callee_requires` 对已证、未证被调方都先发 `spec_wf`（`RC3`）；被调方 `ensures`（自递归、已证、未证）都按 `assume(wf ∧ E)` 注入。规约中调用用户函数仍失败关闭。
- **Class II**：`+ - * / %` 与一元负统一标 `mathOnly`，`/`、`%` 只收除数非零；下标、切片、移位界照收。`inferMathBitWidth` 位宽规则逐条与设计卡 §2.2 表一致；`smt_emit.ts#emitMathBv` 对 `/`、`%` 用 `max(W, w_L + 1, w_R)` 运算位宽后截回，`int_wrap` 在 `Int` 档按模 `2^w` 取补码、`BitVec` 档取低位，两档一致（探针 `c02` 实测）。固定位宽消费点（元组、数组、结构体、枚举字段、位运算、`P-42`、`char.from_u32`）都拦 `isMathExpr`。
- **`loop_cut.ts`**：Base → Havoc（先 `spec_wf` 再 `assume`）→ `wf0_i`/`d0_i` 快照（在 `condStmts` 之前）→ `bodyBlock` 门控 `wf0_i` 与 `0 <= d0_i` → `latchBlock`（`Fm6` 自检、按序 `spec_wf` + 归纳步、删去 `0 <= D_next`、保留 `wf(D_next)` 与严格递减）。字典序度量去掉收尾非负后仍良基：每次进体都要求各分量非负，相邻两次进体之间严格字典序递减。
- **`D474` 防线**：`collectShadowedParamsAtReturn` / `buildSignatureParamSubst` 原样保留。
- **`regress.ts`**：`E52` 无 Z3 时计 `skipped`，不进分子也不进失败数，表格打 `⏭️`；`--require-z3` 改判失败。`E1`～`E50` 行未动。单测 #24 在仓库根存在 `.jenny-cache/tools/z3` 时显式失败，不会静默假通过。

两处行为变化经核对无害：出口 `fn_ensures` 的 `assumeAfter` 由 `false` 改 `true`、调用点 `callee_requires` 显式写 `true`（与 `makeGoal` 默认值相同）——出口断言后路径即结束，只影响同一出口后续目标的前提。

## 3. 撤回变异（`/tmp/fvm4_mut` 副本，每刀只改一处，跑 `run_tests.ts --unit-only` 与 `--z3-only`，测完已删）

| 刀 | 撤回内容 | `E51` | `E52` | 结论 |
| :-: | :--- | :-: | :-: | :--- |
| M1 | `&&`/`\|\|` 右侧 `wf` 不加前件守卫，直接并入（`vir_lower.ts`） | 24/24 | 66/67 | **击杀**（短路零误报正例锁变红；探针 `b02` `ens_or` 也变为误报） |
| M2 | 未证被调方 `ensures` 退回裸 `assume(E)`（`vir_call.ts`） | 23/24 | 66/67 | **击杀**（VIR 锁 #23 与 `d479_unverified_callee_wf` 变红） |
| M3 | `inferMathBitWidth` 的 `/` 结果位宽 `w_L + 1` 改为 `w_L`（`vir.ts`） | 24/24 | 67/67 | **存活**。探针 `c13`：`BitVec` 档 `invariant x / -1 < 0`（`x = i64.MIN`）由证伪变为**证毕**，`> 0` 由证毕变为证伪 |
| M4 | `latchBlock` 恢复 `0 <= D_next`（`loop_cut.ts`，`Fm2` 撤回） | 23/24 | 66/67 | **击杀**（`loop_cut` 结构锁、`p12` 过冲锁变红） |
| M5 | 一元负位宽 `w + 1` 改为 `w`（`vir.ts`） | 24/24 | 66/67 | **击杀**（`RC2` 锁 `-i64.MIN` 变红） |
| M6 | `??` 回退臂 `wf` 整段丢弃（`vir_pat.ts`） | 24/24 | 67/67 | **存活**。探针 `b04` `coalesce_wf`、`b03` `coalesce_bad` 由 `spec_wf` 证伪变为**证毕** |
| M7 | `match` 臂体 `wf` 整段丢弃（`vir_pat.ts`） | 24/24 | 67/67 | **存活**。探针 `b04` `match_wf` 由 `spec_wf` 证伪变为**证毕** |
| M8 | 构造点 `spec_wf` 在 `panic_free` 档跳过（`vir_lower.ts`） | 24/24 | 67/67 | 等价变异：探针 `b05` 仍由 `pub fn` 出口不变式的 `spec_wf` 证伪（纵深防御的第二层），不计漏测 |
| M9 | 规约 `if` 的 else 分支 `wf` 整段丢弃（`vir_lower.ts`） | 24/24 | 67/67 | **存活**。探针 `b04` `if_else_wf` 由 `spec_wf` 证伪变为**证毕** |
| M10 | 规约 `if` 的 then 分支 `wf` 整段丢弃（`vir_lower.ts`） | 23/24 | 67/67 | **击杀**（单元锁 #20 变红） |

实施方自报的 10 刀里，本轮复跑了对应 ②（M2）、⑤（M4）、⑧（M1）三刀，结论与日志一致。

**存活原因**：`E52` 对 `if`/`??`/`match` 只放了零误报正例（`if b != 0 { a / b } else { 0 }`、`opt ?? (10 / b)` 等），这些正例在 `wf` 被丢掉时仍然证毕；缺“分支里有未守卫偏函数、本体恒真、只能靠 `spec_wf` 证伪”的负例。`RC2` 锁覆盖了 `/` 的除零与 `mid` 公式，但没有覆盖 `i64.MIN / -1` 需要 `w_L + 1` 位这一条。设计卡 §2.2 与 FC-5 都把这几条列为防漏报要点，所以按 SOP §4 第 3 条判漏测。

## 4. 五维留出探针（详见探针目录 README）

| 维度 | 探针 | 结论 |
| :--- | :--- | :--- |
| 本地 | `b02`～`b09`、`c01`～`c13`（17 个文件） | 全部符合预期；其中 `b02`/`b03`/`b04`/`b05`/`b06`/`b07`/`b09`/`c01`/`c07`/`c13` 在基线漏报或结论颠倒，待验修正 |
| 配对 `.jni`/`.jn` | `pair/pm` | 未证被调方 `requires a + b > 0` 在调用点溢出：报 `spec_wf` 证伪（基线经 `BitVec` 回绕报 `callee_requires`）；已证被调方 `half` 契约正常传递 |
| 成员导入 | `x_pkg/src/member` | 基线与待验都失败关闭为 `FV_UNSUPPORTED_CONSTRUCT`（`vir_call.ts` 找不到跨模块函数的索引记录） |
| 模块限定 | `x_pkg/src/main` 的 `util.*` | 同上，失败关闭 |
| 同名异源 | `x_pkg/src/main` 本地 `need` 与 `util.need` | 本地 `need`（`requires a - b > 0`）证毕，没有错用 `util.need` 的契约 |

`c03`（`BitVec` 档 `2 * acc == i * (i + 1)`）与 `c08`（32 位 `i * i <= n * n`）归纳步报 `unknown`，基线相同，属非线性 BitVec 不完备，结论为 `inconclusive` 而非证毕，不是健全性问题。

## 5. 修法性质

- 组件 1B（Class I / Class II）、`RC2`、`RC3`、`Fm2`、`Fm6`：**根本**。`wf` 由同一个收集栈承担，规则唯一定义处是 `vir_ctx.ts` 的 `withSpecWfScope` / `pushSpecWfCond` 与 `vir.ts` 的 `inferMathBitWidth`；`smt_emit.ts` 只消费，不另设位宽表。没有按语法形状特判，也没有平行表。
- `E51`/`E52` 接入、`probeZ3` 增 `~/.local/bin/z3`：**根本**。
- 本单无 `TEMP(` 标记，无临时措施。

## 6. 台账与文档

- `docs/ledger/compiler.md` `D479`：总览改为“待验收”，详情卡状态轨迹只追加，合规。本轮结论为退回返工，**不追加**已验收轨迹。
- `P-41` 提案卷首新增状态行，合规；但 `docs/design/specs/proposal/README.md` 的 `P-41` 行状态栏被**整段改写**，此前 4 次验收追加的“→ 本单部分已验收（报告 …）”轨迹被删掉。返工时请恢复原文并在末尾追加本单状态（见返工清单第 4 条）。
- `formal_verifier_mvp_design.md` 只加状态行，并按第 0 步补充注明 §3.2 枚举扩充，合规。
- `.agents/skills/jenny-coding/SKILL.md`：未出现 `Int` 类型、`ghost`、`forall`/`exists`、`==>`、`spec fn`。小瑕疵：写了“`for` ranges auto-derive `decreases`”，实际是 `full` 档对 `for` 不要求 `decreases`（`vir_lower.ts` 只对 `while` 报 `FV_MISSING_DECREASES`），不影响使用，返工时可顺手改措辞。
- **fuzz 类型缺陷**（种子 `278148000`）：`E0106-P32` 变异“实参替换为异类字面量”得到 `util.take(true)`。验收线复制种子目录（含 `Tapestry.toml` 与 `util/`）用真实 CLI `jenny check`，待验与 merge-base 都报 `E0345_TYPE_MISMATCH`，确认是 fuzz 包装丢掉包上下文的工具假阳性，与既有台账 [`D364`](../ledger/compiler.md#d364) 同根。已在 `D364` 状态轨迹末尾追加本次实例，不新登记，不计入 `soundness_defects`。

## 7. 返工清单

1. **`E52` 补三条分支 `wf` 负例锁**（可直接取探针 `b04_branch_wf_negative.jn` 的三个函数）：`ensures if c { true } else { 100 / d == 100 / d }`、`ensures (o ?? (100 / d)) == (o ?? (100 / d))`、`ensures match o { some(v) -> 100 / v == 100 / v, null -> true }`，每个都必须报 `spec_wf` 证伪；用 M9、M6、M7 三刀撤回变异实测确认各自变红。
2. **`E52` 补 `RC2` 除法位宽锁**（可取探针 `c13_min_div_neg1.jn`）：`x = i64.MIN` 时 `invariant x / -1 > 0` 在 `Int`、`BitVec` 两档都证毕，`invariant x / -1 < 0` 两档都证伪；用 M3 实测确认变红。
3. 在任务日志 §7.5 追加上述 4 刀的变异实测（写提交态实测数字）。
4. `docs/design/specs/proposal/README.md` `P-41` 行：恢复被删掉的既有状态轨迹，本单状态改为追加在末尾。
5. （可选）`SKILL.md` 把 “`for` ranges auto-derive `decreases`” 改为 “`for` ranges need no explicit `decreases`”。

## 需留意事项（告知）

1. 本单实现核对正确，退回原因只是测试锁缺口；返工只需改 `compiler/tests/fv/` 与文档，不需要动 `compiler/src/fv/`。
2. fuzz 种子 `278148000` 的类型缺陷是既有 `D364` 的新同根实例（`util.take(true)`，真实 `check` 两侧都报 `E0345`），已追加到 `D364` 状态轨迹，不计入本单。
3. 跨模块调用（成员导入、模块限定）在 `fv` 里仍一律失败关闭为 `FV_UNSUPPORTED_CONSTRUCT`，基线相同，属 Phase 1 能力边界；本单五维探针在这两维只能验证“失败关闭”，覆盖不到跨模块契约传递。
4. 非线性 `BitVec` 循环不变式（如 `2 * acc == i * (i + 1)`、32 位 `i * i <= n * n`）归纳步报 `unknown`，结论 `inconclusive`，基线相同。

## 流程摩擦

无。
