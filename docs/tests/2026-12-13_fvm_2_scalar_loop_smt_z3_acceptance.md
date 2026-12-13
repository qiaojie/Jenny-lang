# 验收报告：T-20261213-fvm-2-scalar-loop-smt-z3（`FVM-2` 标量与控制流验证核）

- **验收方**：`claude-acceptance`（独立验收，编排批次 `B-20261213-fvm-2`）
- **日期**：2026-12-13
- **待验提交**：`afd54915`（实现 `98aed6739` + `1a73bbea6`；验收 worktree 起点 `ab3bc9cc`）；对照基线 merge-base `453b9ec0`（只读副本 `/tmp/jenny_orch_export_PVJIkg`）
- **交接单**：[`T-20261213-fvm-2-scalar-loop-smt-z3.md`](../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md)；任务日志：[`T-20261213-fvm-2-scalar-loop-smt-z3.md`](../log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md)
- **留出探针**：[`2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/`](./2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/)（`bash run_probes.sh`，`expect.tsv` 92 条）
- **Z3**：`Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`（`/home/ubuntu/.local/bin/z3`）

## 结论

**退回返工（REWORK）**。验证核主体扎实：模块分层、四步循环剪切、`for` 去糖、短路、线性 SSA、双档编码、Z3 驱动与退出码都核对正确，87 条留出探针符合期望。但留出探针在本单新增代码里找出 **2 个健全性缺陷**：两种写法下，验证器会把违反契约的函数判成“证毕”（退出码 `0`）。另有 3 个撤回变异没被现有测试套件杀死（测试锁缺口）。两个缺陷都是局部修复，根因清楚，属首轮返工。

`metrics.soundness_defects = 2`（缺陷 A、B，均由本单新增的 `compiler/src/fv/` 代码产生；基线副本里没有真实验证器，只有 `FVM-1` 占位实现）。

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | 50/50 通过（复用 PREFLIGHT `1a73bbea`；`E16x` 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S=101 F=42 T=5 R=214 W=165 K=33 G=13`（与实施方自报“净增 0”一致） |
| `impact_scan` | 可比 9763 个文件，预测外变化 0 |
| fuzz 新种子 412084000 | 退出码 0，健全性缺陷 0 / 0，GC 审计 0，R5b 0 |
| `formal_check` | 未触发（未改 `formal/`） |

## 2. 实施方数字核对（本线实测）

| 自报项 | 本线实测 | 结论 |
| :-- | :-- | :-- |
| `node tests/fv/run_tests.ts`：单元 8/8、Z3 26/26 | 8/8、26/26（`real 44.5s`） | ✅ 属实 |
| 非线性乘除 5 目标：证毕 4 / 证伪 1 / `unknown` 0，耗时 2,291 ms | 4 / 1 / 0，耗时 2,306 ms（多次复跑 2,136–2,306 ms） | ✅ 属实（耗时按机器波动） |
| 撤回变异 M1（`jn_tdiv`→`div`） | 在 `/tmp` 副本复跑，`S1` 变红 | ✅ 属实 |
| 撤回变异 M3（语句级 `@trusted` 去掉 `havoc`） | 复跑，`S8` 变红 | ✅ 属实 |
| Q1 授权改动只限 `compiler/tests/parser/run_tests.ts:546-564` | `git diff` 只改该用例（占位断言改为 `FV_TARGET_NOT_FOUND` / `static_error` / 退出码 1） | ✅ 合规 |
| 改动范围只限 `compiler/src/fv/**`、`compiler/tests/fv/**`、上述 Q1 文件与文档 | `git diff --stat 453b9ec0..HEAD -- compiler/`：13 个文件全在范围内 | ✅ 合规 |

## 3. 健全性缺陷（本单引入，须返工）

### 缺陷 A：`ensures` 里的形参名被返回点的同名内层局部变量劫持

- **位置**：`compiler/src/fv/vir_lower.ts` `emitReturnEnsures`（约第 1577 行）调用 `lowerSpecExprWithSubst(ens.expr, null, null, …)`，`IdentExpr` 分支（约第 484–495 行）用 `lookupLocal(ctx, e.name)` 在**返回点所在作用域**按名字查绑定。
- **规范依据**：`R05`（`05_modules_blueprints_and_stdlib_surface.md` 第 20 行）规定契约“按名引用形参”；同卷第 190 行规定“函数形参与函数体为两层作用域”，内层块遮蔽形参合法。
- **反例**（均为退出码 `0`、`status = verified`）：
  - `s/s08_shadow_mutparam.jn`：`fn f(mut x: i64) requires x == 1 ensures x == 2 { x = 7; if true { val x: i64 = 2; return 0 } return 0 }`。调用方拿回的 `x` 是 7，契约承诺的是 2，验证器却判证毕。到 `FVM-3a` 调用方按 `ensures` 做摘要时，会直接假设出错误事实。
  - `s/s03_param_shadow.jn`（只读形参 + `ensures result == x`）、`s/s10_ensures_shadow_jni.jn`（配对 `.jni` 声明契约 + `.jn` 体内遮蔽）同样判证毕。
- **与 `jrt` 的关系**：`jrt` 在返回点也按当前作用域求值 `ensures`（`jrt/s03rt.jn`、`jrt/s08rt.jn` 在基线和待验树上都判通过），所以验证器与 `jrt` 目前一致，但两者都偏离了规范口径。`jrt` 这一侧是基线既有问题，已登记 [**D474**](../ledger/compiler.md#d474) 请用户裁定口径；验证器这一侧是本单新增代码的选择。在口径裁定前，按 `formal_verifier_mvp_design.md` §1.3“绝不静默假定为真”铁律，应当**失败关闭**：这样无论最终按哪种口径，都不会把错误的程序报成证毕。
- **修法性质**：局部修复（根本），不需要先等用户裁定。

### 缺陷 B：语句级 `@trusted` 的写入集漏掉赋值右侧、`var`/`val` 初始值里经 `mut` 实参的写入

- **位置**：`compiler/src/fv/vir_lower.ts` `collectTrustedWrites`（约第 1105–1185 行）。`ExprStmt` 分支会用 `exprContainsCallOrUnsupportedMutation` 检查调用并失败关闭，但 `AssignStmt` 只收集左值 `target.base`，没检查 `stmt.value`；`ValStmt` / `VarStmt` 只登记新绑定名，没检查初始值。
- **反例**（均为退出码 `0`、`status = verified`，TCB 里只记一条 `trusted_stmt`）：
  - `w/w04_trusted_assign_call.jn`：`var x = 0; var z = 0; @trusted("ext") z = g(mut x); return x`，`ensures result == 0`。`g` 把 `x` 改成 42，验证器判证毕。
  - `w/w06_trusted_var_call.jn`：`@trusted("ext") var w: i64 = g(mut x)`，同样判证毕。
- **规范依据**：`formal_verifier_mvp_design.md` 第 63 行（`R16` 登记 `@trusted` 条）“语句级 `@trusted` 跳过证明但**保留写入集 `havoc` 状态效应**”（`PM5` / `S8`）。
- **修法性质**：局部修复（根本）。

## 4. 测试锁缺口（撤回变异存活）

在 `/tmp/fvm2mut` 副本（整个 worktree 去掉 `.git`，`node_modules` 用软链）上每次只改一处，然后跑 `node tests/fv/run_tests.ts`：

| 变异 | 改法 | 套件结果 | 本线探针 |
| :-- | :-- | :-- | :-- |
| MA | `vcgen.ts` havoc 后不重注入值域 | ✅ 击杀（`S6`） | — |
| **MB** | `smt_emit.ts` BitVec 档无符号 `<` 改成 `bvslt` | ❌ **存活**（34/34 全绿） | `v/v01_bv_ucmp_vacuous.jn`（`requires x < 2^63` 按有符号解释成空集，变异后判证毕）可击杀 |
| MC | `loop_cut.ts` `break` 改为 `halt` | ✅ 击杀（`S5`） | — |
| MD | `isize` 恒取 64 位 | ✅ 击杀（`S7`） | — |
| ME | Int 档有符号窄化不回绕成负数 | ✅ 击杀（正例 7、`S6`） | — |
| **MF** | 删掉 `void` 函数自然落尾的 `ensures` 检查 | ❌ **存活** | `r/r04_void_fallthrough.jn` 变异后判证毕，可击杀 |
| **MG** | 半开 `for` 隐含不变式 `i <= hi` 收紧为 `i < hi`（隐含不变式只假设、不检查） | ❌ **存活** | `r/r09_for_full_wrong.jn`、`p/p16_for_mod_hi.jn` 变异后判证毕，可击杀 |
| MJ | 闭区间 `done` 初值恒为 `false` | 存活 | 等价变异（`done` 在 havoc 写入集里，隐含不变式不做基例检查，初值不影响结论），不计缺口 |
| M1 / M3 | 实施方自报变异复跑 | ✅ 击杀 | — |

MB、MF、MG 三处实现本身正确（对应探针在真实代码上都判证伪），但现有套件锁不住，以后回归时可能悄悄放出错误的“证毕”。

## 5. 留出探针（五维 + 对抗）

`bash docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_probes/run_probes.sh`：**通过 87，失败 5**。失败的 5 条正是缺陷 A（`s03`、`s08`、`s10`）和缺陷 B（`w04`、`w06`）。

| 维度 / 主题 | 探针 | 结果 |
| :-- | :-- | :-- |
| 本地 | `p/`、`q/`、`r/`、`t/` 全部 | 符合期望 |
| 成员导入 | `u1/c.jn`：`import b.{f, K}`，导入的常量 `K` 证毕；导入的函数 `f` 失败关闭 | 符合期望 |
| 模块限定 | `u1/a.jn`：`b.f(n)` 失败关闭，`b.K` 失败关闭 | 符合期望 |
| 同名异源 | `u1/a.jn`：`a.f` 里调用同名的 `b.f`，没有被当成自递归（没注入 `a.f` 的 `ensures` 归纳假设） | 符合期望 |
| 配对 `.jni` / `.jn` | `s/s10_ensures_shadow_jni.*` | ❌ 缺陷 A |
| 空区间 `for` 不空真 | `p01`–`p03` | 符合期望 |
| BitVec 档有符号/无符号、扩展、移位量截断 | `p06`–`p09`、`q01`–`q09`、`v01` | 符合期望 |
| 嵌套循环 `break` / `continue` 跳转目标 | `r01`–`r03` | 符合期望 |
| 遮蔽 | `p04`、`p05`、`s01`、`s05`、`s06`、`s09` 符合期望；`ensures` 位置 ❌ 缺陷 A | — |
| 退出码 | 证伪 → 1，纯 `unknown` / `--rlimit=1` → 2，证伪与 `unknown` 混合 → 1 | 符合期望 |
| 32 / 64 位 | `r06`、`r07`、`t01`–`t03`、`t06` | 符合期望 |
| 语句级 `@trusted` | `q15`、`w01`–`w03`、`w05`、`w07` 符合期望；`w04`、`w06` ❌ 缺陷 B | — |

## 6. 修法性质判定（逐项）

| 交付项 | 判定 |
| :-- | :-- |
| `types.ts` / `vir.ts` | 根本 |
| `vir_lower.ts` | 根本；但含缺陷 A、B，须返工 |
| `loop_cut.ts` | 根本（MG 是测试锁缺口，不是实现问题） |
| `vcgen.ts` | 根本 |
| `smt_emit.ts` | 根本（MB 是测试锁缺口） |
| `solver_proc.ts` | 根本：Z3 的 `(error …)` 或非 `sat`/`unsat` 输出一律按 `unknown` 处理，不会判成证毕；看门狗用 `this.proc !== proc` 隔离旧进程 |
| `counterexample.ts` / `index.ts` | 根本 |
| `compiler/tests/fv/**` | 根本；缺 MB / MF / MG 三处锁，缺 A / B 反例 |
| `parser/run_tests.ts`（Q1） | 根本 |

`patch_census` 净增 0（事实块），本单没有新增补丁或临时措施。

## 7. 返工清单

1. **缺陷 A**：在 `emitReturnEnsures`（以及 `.jni` 契约合并路径）中，`ensures` 里除 `result` / `old(...)` 以外的 `IdentExpr`，必须解析到函数签名层的形参绑定，不能在返回点作用域按名字重查。在 `D474` 口径裁定前，最低要求是：当某个形参名在返回点被内层绑定遮蔽、且 `ensures` 引用了这个名字时，报 `FV_UNSUPPORTED_CONSTRUCT`（退出码 1）。补 `s03` / `s08` / `s10` 三类反例锁（含 `.jni` 配对）。
2. **缺陷 B**：`collectTrustedWrites` 的 `AssignStmt.value`、`ValStmt` / `VarStmt` 初始值，要和 `ExprStmt` 一样检查调用或未知副作用并失败关闭（或者精确收集 `mut` 实参写入的局部变量并入写入集）。补 `w04` / `w06` 反例锁，以及复合赋值右侧调用（`x += g(mut y)`）的变体。
3. **测试锁**：在 `z3_soundness_tests.ts` 补齐能杀死 MB（BitVec 档无符号比较）、MF（`void` 落尾 `ensures`）、MG（半开 `for` 隐含不变式上界）的反例，并在任务日志里记录对这三刀的复跑击杀结果。
4. （可选、不阻塞）`@trusted val y = …` 之后再读 `y` 会报“无法解析标识符”而失败关闭（`w02`），这是完备性缺口，可以顺手修，也可以留到 `FVM-3a`，在日志里说明即可。

## 需留意事项（告知）

- **新登记台账 `D474`**（🟡 Minor，基线既有）：`jrt` 在返回点按当前词法作用域求值 `ensures`，函数体内层遮蔽形参时契约名字被劫持；merge-base `453b9ec0` 基线与待验树实测一致。规范口径（契约名字的作用域）待用户裁定，不计入本单 `soundness_defects`。
- **已知不完备（不阻塞）**：闭区间 `for i in lo..=hi` 的完成标志 `done` 对用户不可见，用户写的 `invariant` 在最后一轮（`i == hi`、`done = true`）收尾时也要成立，所以像 `c == i` 这种计数不变式写不出来，精确计数后置无法证明（`r/r10_incl_count.jn` 判证伪）。这是健全但不完备，建议在 `FVM-4` Skill 说明里写明，或在设计卡里补充用户可见的隐含不变式。
- **小提醒**：文本摘要里的“信任 N”只统计函数级 `@trusted`；语句级 `@trusted` 只出现在 `tcb_assumptions` / `--tcb-report` 里（`w04` 摘要显示“信任 0”，TCB 清单 1 项）。口径可接受，建议在报告格式里注明。
- 本单的 `E51` / `E52` 常驻门禁要到 `FVM-4` 才接入，所以 `compiler/tests/fv/` 目前不在 `regress` 里；事实块里 50/50 的回归不覆盖验证核本身，验证核的覆盖完全靠 `tests/fv/run_tests.ts` 手动跑。

## 流程摩擦

- 无。
