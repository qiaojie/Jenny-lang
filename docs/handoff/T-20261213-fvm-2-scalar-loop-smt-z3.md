# 任务交接：T-20261213-fvm-2-scalar-loop-smt-z3（`FVM-2`：标量与控制流验证核、SMT-LIB2/Z3 驱动与双字长验证）

- **任务 ID**：`T-20261213-fvm-2-scalar-loop-smt-z3`
- **所属批次**：`B-20261213-fvm-2`
- **任务类型**：独立形式化验证管线核心引擎实施（`compiler/src/fv/**` + `compiler/tests/fv/**`）
- **指派执行方**：`agy-code`（默认 `gemini-4-neon-high`）
- **独立验收方**：`claude-acceptance`（默认 `opus-high`）
- **前置已就绪**：
  - [`P-41 v2.1`](../design/specs/proposal/user_formal_verification_proposal.md) 与 [`formal_verifier_mvp_design.md v2.1`](../design/tools/formal_verifier_mvp_design.md) 已整案拍板（`2c7d7315`）；
  - `FVM-1`（`186857289`）已落地循环 `invariant`/`decreases`、`@verify`/`@trusted`、`E43` 第 9 条、`E37` 覆盖与 `jenny_cli.ts` 懒加载 `compiler/src/fv/index.ts`；
  - `S3-Spin-1`（`bdd6dc4af`）已落地 `check_file.ts#prepareCheckedCoreProgram(entryFile, { targetPtrBytes })` 的 32/64 位单源目标配置，本单直接复用；
  - **环境前置**：实施与独立验收机须预装 **`z3 >= 4.12.0`**（放于 `PATH`、`.jenny-cache/tools/z3` 或经 `JENNY_SMT_BIN` 指定）；
  - 本单占**车道 E**，与并发批次 `B-20261213-s3-spin-3` **物理 0 文件重叠**：**本单改动严格限定在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`（以及任务日志与交接汇总），严禁修改 `docs/design/specs/reference/`、`library/builtin/`、`compiler/src/frontend/`、`compiler/src/sema/`、`compiler/src/verify/`、`compiler/src/backend/`、`compiler/src/jenny_cli.ts`、`compiler/src/check_file.ts`、`compiler/runtime/`、`runtime/c99/`、`library/std/` 与 `formal/`**。

---

## 1. 背景与权威依据

1. **已拍板工程架构与语言提案**：
   - [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（`v2.1`，§1.3、§3.1–§3.4、§4.1–§4.2、§5.1–§5.3、§6.1–§6.3 `FVM-2`、§7 `S1`–`S8`/`S10`、§8 `MVP-Q1`～`Q9`、附录 D `MC1`/`MC3`/`MC4`）
   - [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md)（`v2.1`，§3.1.1、§4.1–§4.4、§9 `P41-Q4`/`Q5`/`Q7`/`Q10`/`Q11`）
2. **现行参考探针**：
   - `docs/tests/2026-12-11_p41_fv_mvp_review_probes/`（重点参考 `b4_bad_abs.jn`、`tdiv_semantics_check.ts`、`x3_trunc_div_rem.jn`、`x4_min_div_rem_neg1.jn`、`x6_inclusive_range_at_max.jn`、`x7_shift.jn`、`x8_labeled_continue.jn`、`x9_narrowing_cast.jn`、`x12_continue_in_for_skips_increment.jn`）
3. **必读工程规则**：
   - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)
   - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 2. 本单必须交付的核心内容

### 2.1 `compiler/src/fv/` 单向无环模块体系（严守 `E43` 第 9 条 & `E37`）

在 `compiler/src/fv/` 下按严格单向无环依赖实现全部核心模块：`types` ← `vir` ← `vir_lower` ← `loop_cut` ← `vcgen` ← `smt_emit` ← `solver_proc` ← `counterexample` ← `index`（**零模块级可变状态，严禁直接导入 `verify/`、`backend/`、`runtime/`、`jenny.ts`、`jenny_cli.ts`**）：

1. **`types.ts` 与 `vir.ts`（对齐设计文档 §3.2 + `MC1` + `MC3`）**：
   - 完善 `VerificationReport`、`FunctionVerifyReport`、`GoalReport`、`TcbEntry`、`CounterexampleModel` 机器可读 JSON Schema（含 `z3Version`、`targetBits`、`unknownCount`、`tcb_assumptions[]`）；
   - `vir.ts` 完整定义不可变 `VirType`、`RootId`、`VirRootStorage`、`VirViewDesc`（提前就位供 `FVM-3b` 无缝扩展）、`GoalKind`（`slice_bad_length` 仅 `count >= 0`，`slice_index_bounds` 含 `start + count <= v.len`，对齐 `MC1`/`x19`）、`VirExpr`、`VirStmt`、`VirGoal`、`VirFn`。
2. **`vir_lower.ts`（标量与控制流降级 + 严格失败关闭，对齐 §3.3–§3.4）**：
   - 消费 `check_file.ts#prepareCheckedCoreProgram(entryFile, { targetPtrBytes: targetBits === 32 ? 4 : 8 })` 产出的已类型化 `CoreModuleFile`（若前置 `jenny check` 已有静态错误，直接中止返回常规诊断与退出码 `1`，绝不在病态 AST 上运行验证）；
   - **支持子集（`FVM-2` 标量与控制流）**：全部定宽与平台整数（`i8`..`i64`/`isize`/`u8`..`u64`/`usize`，按 `targetBits` 精确映射 `isize`/`usize`）、`bool`、`void`、局部 `val`/`var`、赋值/复合赋值、一元/二元算术与比较/逻辑/位运算、整数显式转型 `.as<U>()`、`if`/`else`/`guard`/`while`/`for i in lo..hi`/`for i in lo..=hi`/无标签 `break`/`continue`/`return`、短路 `&&`/`||`、函数 `requires`/`ensures`/自递归 `decreases`、三档 `@verify` 级别（`"panic_free"` / `"contracts"` / `"full"`）、函数级与语句级 `@trusted("理由")`（**语句级 `@trusted` 跳过语句内部目标检查，但必须保留写入集 `havoc` 状态效应并记入 TCB**；函数级 `@trusted` 跳过函数体并记入 TCB）；
   - **隐式故障目标全覆盖（§3.4）**：
     - `a + b` / `a - b` / `a * b`：`arith_overflow`（`MIN(T) <= math_op <= MAX(T)`）；
     - 一元 `-a`：`arith_overflow`（`a != MIN(T)`）；
     - `a / b` / `a % b`：① `div_by_zero`（`b != 0`）；② 有符号时 `arith_overflow`（`!(a == MIN(T) && b == -1)`）；
     - `a << b` / `a >> b`：`shift_bounds`（`0 <= b && b < BITS(T)`；**`<<` 不设值溢出目标**，对齐 `x7`；移位量类型允许与 `a` 不同）；
     - `a.as<U>()`：**零溢出目标**，按模 $2^{\text{bits}(U)}$ 精确截断（对齐 `x9`）；
     - 同步支持自递归函数调用时的前置 `requires` 校验与 `full` 档 `decreases` 非负/严格字典序递减；
   - **严格失败关闭（Soundness First）**：遇到本切片尚未实现的构造（`f32`/`f64` 浮点、`char`、`struct`/`enum`/`T?`/元组、`[]T`/`mut []T`/`[N]T`、跨函数调用摘要、带标签 `break :lbl`/`continue :lbl`（`x8`）、`??` 右操作数内跳转、`raw`/`gc`/`arena`/`handle`/`static`/`@tls static`/闭包/`dyn` 等）一律报 **`FV_UNSUPPORTED_CONSTRUCT`** 并返回退出码 `1`，绝不静默跳过或假定为真！
   - **不改 `uncheck` / `E0711`（`MVP-Q3`）**：完全解耦。
3. **`loop_cut.ts`（四步循环剪切与控制流防线，对齐 §4.1）**：
   - **`for i in lo..hi` / `lo..=hi` 确定性去糖**：端点 `lo_v := lo`、`hi_v := hi` 在循环入口求值一次（第 0 步须先用 `jrt` 实测锁定单次求值语义）；半开 `lo..hi` 自动前置隐含不变式与 `hi_v - i` 度量；闭区间 `lo..=hi` 使用独立完成标志 `done: bool` 不为内部步进发伪溢出（对齐 `x6`）；**`for` 内 `continue` 必须先跳步进块再进迭代收尾检验块**（彻底封堵 `S10` / `x12`！）；
   - **短路降 CFG**：VCGen 之前把 `&&`/`||` 降为无环 CFG 分支，确保右侧目标携带左侧路径条件；
   - **精确写入集 `Modifies(body)`**：递归收集赋值、复合赋值、语句级 `@trusted` 写入与**全部嵌套内层循环的写入集并集**；未识别写形态失败关闭；
   - **四步剪切**：① Base 基例（`loop_inv_base`）→ ② Havoc 写入集并重注入全部整型值域范围 + `assume(I)` → ③ 在 Havoc + `assume(I)` 后、按 `cond` 分叉前**只检查一次** `cond` 隐式目标；`assume(cond)` 进入循环体（`decreases` 快照 `d0` 并检 `decreases_nonneg`；`while` `continue` 走收尾检验块检 `loop_inv_inductive` 与 `decreases_strict` 后 `assume(false)`；`break` 绕过 `!cond` 直接汇入 `L_exit`；`return` 检查 `ensures` 后 `assume(false)`）→ ④ Exit 边经 `assume(!cond)` 汇入 `L_exit`。
4. **`vcgen.ts`（线性被动化 SSA 与逐目标切分，对齐 §4.2）**：
   - 将无环 CFG 转为 Barnett-Leino 被动化 SSA（严格 $O(|CFG|)$ 线性规模），记录 SSA 变量名 → 源码变量名 + 行号/入口标记反向映射表；
   - 落实“断言 = 检查 + 之后假设”规则（仅对故障终止目标或同次已证目标追加假设）；
   - 按源码行号升序逐 `VirGoal` 输出精确断言条件 `(and reach_g (not <g.expr>))`。
5. **`smt_emit.ts`（SMT-LIB2 编码，对齐 §5.1–§5.2）**：
   - **默认 `Int` 编码**：头部发射 `(set-logic ALL)`，定义精确无量词向零截断除法/取余辅助函数 `jn_tdiv` / `jn_trem`（15,500 点核对 0 偏差，**严禁直接把有符号 `/` `%` 翻成欧几里得 `(div a b)` / `(mod a b)`**！）；
   - **位运算整函数切 `BitVec` 编码（`MVP-Q2 = A`）**：凡函数体或契约含位运算（`&`/`|`/`^`/`~`/`<<`/`>>`）时，整函数自动切换为精确位向量编码（`(_ BitVec N)`，`bvsdiv`/`bvsrem`/`bvudiv`/`bvurem`，移位量按位宽规则零/符号扩展后截齐至 `BITS(T)`，溢出一比特扩展判定）。
6. **`solver_proc.ts` + `counterexample.ts` + `index.ts`（对齐 §5.3 & §6.2）**：
   - **零入库 Z3 自动探测**：`--z3-bin <path>` → `JENNY_SMT_BIN` → `<repo>/.jenny-cache/tools/z3(.exe)` → `PATH` 中的 `z3`；启动前运行 `z3 --version` 校验 `>= 4.12.0` 并写入报告；缺失或版本过低时**失败关闭返回退出码 `2`** 并打印清晰跨平台安装提示；
   - **确定性与防挂死**：固定 `z3 -in -smt2` + `(set-option :random-seed 0)` + `(set-option :timeout <perGoalMs>)`（默认 `10000`）+ `(set-option :rlimit <limit>)`（默认 `5000000`）+ 逐目标 `(push 1)` / `(pop 1)` 增量栈；Node 侧墙钟看门狗（`perGoalMs + 2000` ms）超时 `kill()` 重启干净进程，**重发公共前导声明与路径约束**后继续查询该函数的剩余目标；
   - **轻量 S-expr 反例解码**：零第三方依赖手写 S-expr 解析器，还原出可读的 Jenny 源码入参、循环失败点状态及精确 `Span` / `GoalKind`；
   - **完整 `jenny verify` CLI**：支持 `--level=panic_free|contracts|full`、`--all`、`--fn <name>`、`--target-bits=32|64`、`--timeout-ms=<n>`、`--rlimit=<n>`、`--z3-bin=<path>`、`--tcb-report`、`--json`，严格遵守退出码 `0`（全证毕）/ `1`（证伪、静态错或不支持）/ `2`（Z3 缺失、版本过低、超时或 `unknown`）。

### 2.2 明确不在本单范围（严禁扩 scope）

- ❌ `struct` / `enum` / `T?` / 元组、`char`、`struct invariant`、跨函数调用摘要与私有助手有界内联（留待 `FVM-3a`）；
- ❌ `[]T` / `mut []T` / `[N]T` 视图别名描述符、透明泛型 `Elem_T` 与封闭 `R17` 内建建模表（留待 `FVM-3b`）；
- ❌ 修改 `compiler/tools/regress.ts` 接入 `E51` / `E52` 与刷新 `jenny-coding` Skill（留待 `FVM-4`）；
- ❌ 修改 `compiler/src/fv/**` 与 `compiler/tests/fv/**` 之外的任何编译器源码或规范卷。

---

## 3. 第 0 步（触点扫描与设计卡）必答清单

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md` 并回答以下具体问题（附实测输出）：

1. **Z3 宿主机环境核查**：实测 `z3 --version`（确认 `>= 4.12.0`），并实测一条最小增量 `(push 1)` / `(set-option :rlimit ...)` / `(pop 1)` 脚本验证 Z3 增量栈的 `:rlimit` 计量与重置行为。
2. **`for` 区间端点求值语义实测**：用现行 `jrt` 跑最小探针锁定 `for i in lo..hi` / `lo..=hi` 端点是否单次求值，确保 `loop_cut.ts` 去糖与运行期 100% 一致。
3. **`prepareCheckedCoreProgram` 接口核查**：核对 `check_file.ts` 输出的 `CoreModuleFile` 中 `WhileStmt`/`ForStmt` `invariants`/`decreases`、`FnDecl` `decreases`/`requires`/`ensures`/`attrs`、`ty` 标注与 `targetPtrBytes: 4 | 8` 的精确读取方式。
4. **模块 DAG 与 `E43`/`E37` 合规设计**：列出 `compiler/src/fv/*.ts` 各文件精确导入表，确认 100% 遵守 `E43` 第 9 条规则与 `E37` 零模块级可变状态，且不触碰 `compiler/src/fv/**` 与 `compiler/tests/fv/**` 之外的任何代码。

---

## 4. 验收标准与门禁要求

1. **全量回归与守卫**：
   - `node compiler/tools/regress.ts --full` 全绿（特别确认 `E19` TypeScript `strict` + `erasableSyntaxOnly` 零错、`E37` 状态守卫、`E38` `jenny check` 耗时零退化、`E43` 第 9 条导入守卫）；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`。
2. **新建 `compiler/tests/fv/` 双层测试套件全绿（严格对齐 `MC4` 标量/控制流验收标尺）**：
   - **纯 Node 单元与 SMT-LIB2 快照测试**（无 Z3 亦可恒跑）：覆盖 VIR 降级、循环剪切、线性 SSA、SMT-LIB2 黄金快照（含 `jn_tdiv`/`jn_trem` 与 `BitVec` 切档）、S-expr 模型解析、Z3 缺失/超时退出码 `2` 失败关闭、`FV_UNSUPPORTED_CONSTRUCT` 退出码 `1` 失败关闭；
   - **真实 Z3 实跑健全性套件**（有 Z3 强跑全绿；无 Z3 显式打印 `SKIPPED(no z3)` 绝不冒充 PASS；本单实施与验收须在有 Z3 环境实跑全绿）：
     - **正例证毕**：纯标量饱和/安全算术、循环累加、无切片标量版二分区间缩放（`lo`/`hi` + `mid = lo + (hi - lo) / 2` + `decreases hi - lo`）、自递归 `decreases` 停机、`for i in (i64.MAX - 2)..=i64.MAX`（`x6` 不发伪溢出）、`BitVec` 档位运算（含 `x7` `1i8 << 7 == -128` 证毕）、窄化 `.as<U>()`（`x9`）、三档 `panic_free` / `contracts` / `full` 差分行为；
     - **两变量乘除实测**：纳入变量乘除正反例，在任务日志如实记录真实 Z3 耗时与 `unknown` 率；
     - **100% 变异负例 `sat` / 拒绝锁**：`N3`（`bad_abs` 输出反例 `x = 100`）、标量版 `N1`（`(lo + hi) / 2` 溢出反例）、标量版 `N2`（`lo = mid` 死循环 `decreases_strict` 反例）、`S1`（`(-3) / 2 == -2` 必证伪、`== -1` 必证毕）、`S2`（`-MIN` 与 `MIN / -1` 必证伪）、`S3`（循环体赋值 + 嵌套内层循环写入集漏算必证伪）、`S4`（`while` `continue` 漏递增必报 `decreases_strict`）、`S5`（`break` 后断言 `!cond` 必出反例 `i = 5`）、`S6`（Havoc 后标量范围重注入）、`S7`（`val x: isize = 2000000000; x + x` 64 位通过 / `--target-bits=32` 必出溢出反例）、`S8`（`@verify` 内写 `raw`/`static` 拒；语句级 `@trusted` 写入变量后断言旧值必证伪）、`S10`（`for` `continue` 跳步 `x12` 变体必在 `i == 4` 步进至 `5` 处证伪 `invariant`）、移位越界（`64`/`-1` 必证伪）、带标签 `break`/`continue`（`x8`）与浮点必报 `FV_UNSUPPORTED_CONSTRUCT`；
   - 执行撤回变异验证关键健全性防线（如撤回 `jn_tdiv` 改欧几里得 `div`、撤回 `for continue` 先步进、撤回语句级 `@trusted` 写集 havoc）均能被测试套件立刻击杀！
   - *(注：本单不改现行前端/后端代码，若跑批内 fuzz 种子区间见 `docs/orchestrator/batches/B-20261213-fvm-2/fuzz_seeds.json`：`[412084000, 412085000]`。)*
3. **文档闭环**：
   - 任务日志 `docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md` 逐项标明“根本解决 / 临时补丁”，如实填写 Z3 版本、求解耗时、变量乘除 `unknown` 率及全量实测结果；
   - 完成后在本文末追加“完成情况汇总”（实施方只写到“自检通过，待独立验收”）。

---

## 人工决策记录（Q1：完成 FVM-2 第 0 步触点扫描、Z3 5.4.1 / for 区间 / prepareCheckedCorePro）

- **选择：** A（(Recommended) 批准本单额外更新 compiler/tests/parser/run_tests.ts:546-564 后进入实施）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-13 18:29:08 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261213-fvm-2/decisions/T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md`

---

## 完成情况汇总

- **状态**：🔎 **自检通过，待独立验收**
- **执行方**：`agy-code`
- **实现提交**：`98aed6739`（9 个 `compiler/src/fv/*.ts` 核心模块 + 3 个 `compiler/tests/fv/*.ts` 双层测试套件 + 用户 Q1 授权更新 `compiler/tests/parser/run_tests.ts:546-564`）、`1a73bbea6`（加固 `S3` 嵌套内层循环外层出口 Havoc 负例锁）
- **详细任务日志**：[`docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md`](../log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md)
- **交付与修法性质**：全部 **11 项均为根本解决**（补丁 0 / 临时措施 0；`patch_census` 净增 0：`S=101 F=42 T=5 R=214 W=165 K=33 G=13`；`E37` 零模块级可变状态；`E43` 第 9 条 0 违规；无需更新台账）。
- **提交态实测结果（提交 `1a73bbea6`，Z3 版本 `Z3 version 5.4.1 - 64 bit`）**：
  - `cd compiler && node tests/fv/run_tests.ts`：纯 Node 单元与 SMT-LIB2 快照 **8 / 8 通过** + 真实 Z3 健全性套件 **26 / 26 通过**（合计 **34 / 34 通过**；非线性两变量乘除 5 目标：证毕 4、证伪 1、`unknown = 0`〔`0%`〕，耗时 `2,291 ms`）；
  - 导出副本 4 刀撤回变异：**4 / 4 全部击杀**（M1 `jn_tdiv` → `S1`；M2 `for continue` → `S10`；M3 语句级 `@trusted` havoc → `S8`；M4 嵌套 `while` 写入集 → `S3`）；
  - 主控自检 `node tools/orchestrator.ts verify`（钉定 `1a73bbea`，耗时 `1234.9s`）：`preflight` 通过、`impact_scan` 0 预期外变化、`regress` **50 / 50 通过**（含 `E8` 35/35、`E19` tsc 0 错、`E37`/`E38`/`E43` 全绿）、`regress --catalog` 一致（314/314）；
  - `cd compiler && node tools/docs_audit.ts`：退出码 `0`（0 失效链接）。
- **未做 / 后续交接**：`struct`/`enum`/`T?`/元组/`char`/`struct invariant`/跨函数摘要留待 `FVM-3a`；切片视图描述符/`Elem_T`/封闭 `R17` 内建建模表留待 `FVM-3b`；`regress.ts` `E51`/`E52` 接入与 `jenny-coding` Skill 刷新留待 `FVM-4`。

---

## 验收结论

- **结论：** 退回返工
- **验收方 / 日期**：`claude-acceptance`，2026-12-13；报告 [`2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance.md`](../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance.md)
- **核对属实**：双层套件 8/8 + 26/26、非线性 5 目标 4/1/0、撤回变异 M1/M3 复跑击杀、Q1 改动范围合规、`patch_census` 净增 0。
- **健全性缺陷 2 个（本单引入）**：
  - A：`ensures` 里的形参名在返回点按名字重查，会被函数体内层的同名局部变量劫持（`mut` 形参实写 7、`ensures x == 2` 仍判证毕；`.jni` 配对同样）；
  - B：语句级 `@trusted` 写入集漏掉赋值右侧和 `var`/`val` 初始值里通过 `mut` 实参的写入（`@trusted z = g(mut x)` 之后 `x` 没被 havoc，判证毕）。
- **测试锁缺口**：撤回变异 MB（BitVec 无符号比较）、MF（`void` 落尾 `ensures`）、MG（半开 `for` 隐含不变式上界）存活。
- **返工清单**：见报告 §7。
- **新登记台账**：`D474`（`jrt` 返回点 `ensures` 名字劫持，基线既有，口径待用户裁定）。

---

## 完成情况汇总（返工）

- **状态**：🔎 **自检通过，待独立验收**
- **执行方**：`agy-code`（返工轮 #1）
- **返工实现提交**：`e0469666f`（`compiler/src/fv/vir_lower.ts` + `compiler/tests/fv/z3_soundness_tests.ts`）
- **详细任务日志**：[`docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md`](../log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md) §12
- **返工修复与修法性质（全根本解决，0 补丁 / 0 临时措施）**：
  1. **缺陷 A（根本）**：`ensures` 经唯一入口 `buildSignatureParamSubst(ctx)` 锚定函数签名层形参（含 `.jni` 配对契约），`IdentExpr` 在契约代入模式下禁穿透 `lookupLocal`；在 `D474` 口径裁定前，对返回点被内层遮蔽且被 `ensures` 引用的形参统一报 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭；
  2. **缺陷 B（根本）**：`collectTrustedWrites` 全部表达式位（`ValStmt`/`VarStmt`/`AssignStmt` 含复合赋值/`ExprStmt`/`IfExpr`/`WhileStmt`/`ForStmt`/`Block.tail`）收敛至唯一 exhaustive 入口 `checkTrustedExpr`（全 30 种 `Expr`），拦截所有调用/重载/未知副作用；
  3. **测试锁 MB / MF / MG（根本）**：新增 3 组自包含变异锁及缺陷 A/B 反例锁；
  4. **可选完备性缺口 `w02`**：`@trusted val y = ...` 后续读取保持失败关闭，留待 `FVM-3a` 处理；本单无需更新台账（`D474` 属基线 `jrt` 既有缺陷）。
- **提交态实测结果（提交 `e0469666f`，Z3 `5.4.1`）**：
  - `cd compiler && node tests/fv/run_tests.ts`：纯 Node 单元 **8 / 8** + 真实 Z3 健全性 **31 / 31**（合计 **39 / 39 通过**；非线性两变量乘除 5 目标：证毕 4、证伪 1、`unknown = 0`）；
  - 独立验收留出探针 `run_probes.sh`：**92 / 92 通过**（0 失败）；
  - 导出副本撤回变异 MB / MF / MG：**3 / 3 全部击杀**；
  - 主控自检 `node tools/orchestrator.ts verify`（钉定 `e0469666`，耗时 `1022.5s`）：`preflight` 通过、`impact_scan` 0 预期外变化、`patch_census` 净增 0、`regress` **50 / 50**、`regress --catalog` 一致；
  - `cd compiler && node tools/docs_audit.ts`：退出码 `0`。

---

## 复核结论

- **结论：** 已验收
- **验收方 / 日期**：`claude-acceptance`，2026-12-13；报告 [`2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md`](../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md)（PASS_WITH_NOTES）
- **修复核对**：缺陷 A（`ensures` 锚定签名层形参，遮蔽时失败关闭）、缺陷 B（`@trusted` 全部表达式位经唯一穷尽闸门检查）均为根本修复；MB/MF/MG 变异锁补齐；双层套件 8/8 + 31/31、留出探针 104/104 实测通过；本轮 `soundness_defects = 0`。
- **遗留（不阻塞）**：撤回变异 RB3（`@trusted` 内 `if` 值表达式分支块尾调用的检查）在套件中存活，探针 `rw08` 可杀，已记为 `todo.md` 待办，建议随 `FVM-4` 补锁；`D474` 仍开放，待用户裁定契约名字作用域口径。
