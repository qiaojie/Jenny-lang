# 验收报告：`T-20261205-slice-c-2-literals-shells`（切片 C-2：字面量、容器与控制流四壳统一迁移，退役 `FlexMask`，关 `D327`/`D348`/`D349`）

- **验收线：** `claude-acceptance`（编排批次 `B-20261205-slice-c-solver` 第 2 / 4 单，`ACCEPTING` 首轮）
- **验收对象：** `d7848fb8`（相对 merge-base `2fac4229`，改动 29 个文件）；验收 worktree 起点 `513092d6` = 待验提交 + 主控登记 fuzz 种子
- **基线对照：** merge-base 只读副本 `/tmp/jenny_orch_export_fW8jHP`（逐条两侧实跑）
- **留出探针：** [`2026-12-06_slice_c_2_literals_shells_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/)（`bash run.sh <仓库根>`，真实 CLI `jenny check` / `jenny run`；目录含 `case.jni` 时以 `.jni` 为入口检查配对 `.jn`）
- **结论：** **退回返工**——留出探针检出 **1 处本单引入的回归**（同一根因，9 个探针命中）：字面量移位 `1 << 3` 嵌在 `.as<T>()` 接收者、元组分量、两元素均为移位的数组字面量、泛型实参元组里时，新求解器只读入口推不出类型；`.as<T>()` 位抛 `TyCoverageError` 内部崩溃，元组 / 数组位误报 `E0348`。基线同样的程序零诊断通过且实跑正确。其余交付（`FlexMask` 清零、`D327`/`D348`/`D349` 主路径、`S-3`、`coerce` 合并单写、台账只追加）核对通过。

---

## 1. 门禁实测（主控事实块，验收线未重跑，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 47/47（复用 `PREFLIGHT` `190e7783` 实测，`E16x` 本次实跑 3121 条 × 2 遍差异 0）；E16 `3099/3099`、E23 健全性缺陷 `0/0`、E24 `0/0`、E27 1206 组合异常 0、E28 通过、E29 960 组合异常 0、E32 3143 格全过、E36 写入冲突 0、E37 一致、E47 40 项通过 |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 78 / F 29（+1）/ T 9 / R 262（-2）/ W 127（-1）/ K 47 / G 12` |
| `impact_scan` | 可比 8142 个文件，预测外变化 **0** |
| 新种子 `fuzz` | 种子 `464971003`：退出码 0，健全性缺陷 `0/0`，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 `PREFLIGHT` 判定） |

**实施方数字核对（铁律 7）：** 实施日志 §6.3 所报 47/47、E16 `3099/3099`、`impact_scan` 预测外 0、`patch_census` 合计与 `decl_check/` 分项（`T=4`、`K=0`）与主控事实块一致。实施方 `ty_audit` 求值次数 772,144 与事实块 E36 的 772,183 不同，是因为两者测的提交不同（实施方测 `9faf207f`，事实块测合入 `develop` 后的 `190e7783`），不算矛盾。`FlexMask` 系列符号：验收线在待验树上跑 `git grep -nE 'FlexMask|FlexType|fixedFlex|joinFlexFallbackTy|unifyFlexForParam|resolveExprTypeFlex' compiler/`，命中 **0**（实施方报 132 → 0，一致）。验收线另在待验树全量跑 `spec_corpus`（顺带）：3121 条，run `3099/3099`，与事实块一致。

---

## 2. 五维留出探针（待验树 / 基线两侧实测）

> 运行：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/run.sh <仓库根>`。`expect` 是按规范应得的诊断码集合（`-` 为零诊断，`!CRASH` 表示内部异常）。
> 合计：待验树 **57 项 OK、22 项 MISMATCH**（MISMATCH 全部来自同一处移位回归，见 §3）；基线 51 项 OK、28 项 MISMATCH（基线的 MISMATCH 全是本单要修的 `D327`/`D348`/`D349`/`S-3`，本单修好了）。

### 2.1 维度 1：本地（`local/`，44 个文件）

| 编号 | 攻击点 | 期望 | 待验树 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| H01–H07 | `FC-9`/`D327`：`*1.5`、`*true`、`*null`、`*(if…)`、`*(1, 2)`、语句位 `*2`、实参位 `g(*3)` | `E0345`（H03 另有基线既有 `E0312`；H06 另有 `W0305`） | ✅ 全部符合 | 6 条 `TyCoverageError`，H03 只报 `E0312` |
| H08–H13 | `FC-11`/`D348`：`catch`/`??`/嵌套 `if`+`match`/丢弃位作 `.as` 接收者；壳内 `null`→`E0312`、已定型 `i64 ⊔ 2.5`→`E0313` | 见文件 | ✅ 全部符合 | H12/H13 `TyCoverageError` |
| H14–H19、H43、H44 | `D349`：`catch` 恢复臂、`return` 位、实参位、赋值位、字段初值、`[2]i64?` 数组元素、嵌套壳、`??` 链 | `E0313` | ✅ 全部符合 | 全部零诊断放行 |
| H20、H23 | `unwrapLitTarget` 同根：`300` 进 `u8?`、`-1` 进 `u8?` | `E0313` | ✅ | 零诊断放行 |
| H21、H22、H42 | 对照：`f64?` 去向合法；`1.5` 进 `i64 ! E`（基线已报）；`(if c { null } else { 1.5 }) ?? 2.0` 合法 | `-` / `E0313` / `-` | ✅ | ✅ |
| H24、H25、H26、H39 | `S-3`/`FC-3`：`match` 壳元组、嵌套数组 `[[x], [2.5]]`、`[if…, 2.5]`、壳元组 `.p1.as<i64>()` | `E0313` | ✅ | H24/H39 报 `E0345`（本单按 `Q1=A` 统一改为 `E0313`） |
| H27、H29、H32 | 对照：全字面量元组合流宽化 `f64`（实跑）、`id2(1, 2.5)` 推 `f64`、丢弃位混型壳不报 | `-` | ✅ | ✅ |
| H28、H30、H31、H33、H35、H40、H41 | `1 + a`（`a: i64?`）、`id2(x, 2.5)`、`o ?? 2.5`、浮点区间端点、`null == 1`、`-(128)` 进 `i8`、`-128` 进 `i8` | 见文件 | ✅ | ✅ |
| H36、H37、H38 | 嵌套壳合流 `f64` 实跑、数组字面量与 `-(128)` 实跑、`(if c { 300 } else { 2 }).as<u8>()` | `-` | ✅ | H36/H38 `TyCoverageError` |
| **H34** | **字面量移位作 `.as` 接收者 `(1 << 3).as<i64>()`** | `-` + 实跑 8 | ❌ **`TyCoverageError`** | ✅ 零诊断、实跑通过 |

### 2.2 维度 2 / 3 / 4：成员导入、模块限定、同名异源（`mod/M01`–`M08`，配 `lib/mod.jni` + `lib/mod.jn`）

| 编号 | 攻击点 | 期望 | 待验树 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| M01 | 模块限定 `lib.K`（`i64`）与 `2.5` 同壳合流作 `.as` 接收者 | `E0313` | ✅ | ✅ |
| M02 | 成员导入 `id2(K, 2.5)` 报；`id2(1, 2.5)` 推 `f64` 合法 | `E0313` | ✅ | ✅ |
| M03 | 模块限定四壳（`lib.K`/`lib.may`/`lib.opt`）作 `.as` 接收者 | `-` | ✅ | ✅ |
| M04 | 成员导入 `opt(c)`（`i64?`）与 `1.5` 合流进 `i64?` | `E0313` | ✅ | ❌ 零诊断放行（本单修好） |
| M05 | `1 + *lib.K` | `E0345` | ✅ | ✅ |
| M06 | 同名异源：本地 `id2<T>(a: T, b: f64)` 遮蔽，`id2(lib.K, 2.5)` 合法；`lib.id2(lib.K, 2.5)` 报 | `E0313` | ✅ | ✅ |
| **M07** | **成员导入 `(K << 2).as<i64>()` 与 `(1 << 2).as<i64>()`**（实跑 12 / 4） | `-` | ❌ **`TyCoverageError`** | ✅ 零诊断、实跑通过 |
| M08 | 模块限定 `S-3`：`(if c { (lib.K, 1) } else { (2.5, 3) }).p1` | `E0313` | ✅ | `E0345` |

> M03 未挂实跑：跨包模块限定常量 `lib.K` 在 `jrt` 报 unrunnable“未定义的名字 lib”，两侧相同，是已登记的 `D292`/`D294`（基线既有，与本单无关，不重复登记）。

### 2.3 维度 5：配对 `.jni`/`.jn`（`mod/M09`–`M11`，以 `.jni` 为入口）

| 编号 | 攻击点 | 期望 | 待验树 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| M09 | `.jni` 声明 `pick -> i64?`，`.jn` 体 `if c { null } else { 1.5 }` | `E0313` | ✅ | 零诊断放行 |
| **M10** | **`.jn` 体 `(1 << 3).as<i64>()`** | `-` | ❌ **`TyCoverageError`** | ✅ |
| M11 | `.jn` 体 `return *7` | `E0345` | ✅ | `TyCoverageError` |

### 2.4 回归定点（`regress/R01`–`R09`）

| 编号 | 写法 | 期望 | 待验树 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| R01 | `(1 << 3).as<i64>()` | `-` + 实跑 | ❌ `TyCoverageError` | ✅ |
| R02 | `(1 << 3).as<f64>().as<i64>()` | `-` + 实跑 | ❌ `TyCoverageError` | ✅ |
| R03 | `(-(1 << 2)).as<i64>()` | `-` + 实跑 | ❌ `TyCoverageError` | ✅ |
| R04 | `(1 << 3, 2).p0` | `-` + 实跑 | ❌ 误报 `E0348` | ✅ |
| R05 | `[1 << 1, 2 << 1][0]` | `-` + 实跑 | ❌ 误报 `E0348` | ✅ |
| R06 | `[(1 << 1, 2)][0].p0` | `-` + 实跑 | ❌ 误报 `E0348` | ✅ |
| R07 | `id((1 << 3, 2)).p0` | `-` + 实跑 | ❌ 误报 `E0345,E0348` | ✅ |
| R08 | `(x << 1, 1 << 1).p1` | `-` + 实跑 | ❌ 误报 `E0348` | ✅ |
| R09 | `val u: u8 = (1 << 2, 3).p0` | `E0345` | ❌ 码变成 `E0348` | ✅ |

> 对照：`1 << 3` 在有期望位（`val y: i64 = 1 << 3`、`return 1 << 3`）、比较、`id(1 << 3)`、`(1 << 3) + x`、`[1 << 3, 2][0]`（只有一个元素是移位）、`for i in 0..(1 << 3)` 等位置两侧都正常；其他二元算符（`+ - * / % & | ^ ~`）放进元组、`.as` 接收者两侧都正常。问题只出在“字面量移位 + 无期望的只读求解”这一种组合。

---

## 3. 本单引入的回归（退回原因）

- **现象：** 见 §2.4。`.as<T>()` 位是覆盖不变式崩溃（`TyCoverageError`，与 `D327`/`D348` 同一类内部错误），元组 / 数组 / 泛型位是误报 `E0348`“类型推不出（检查器能力缺口）”。都是**合法程序被拒或检查器崩溃**，不是放行坏程序，所以不计入健全性缺陷；但它是本单迁移“二元/移位”进 `solver.ts` 后新出现的回归，属本单范围。
- **根因（验收线读码定位）：** `solver.ts` 的 `collectExprInfer` 对 `<<`/`>>` 生成一个 `general`（`container_elem`）结果变量加一条挂起的 `Shift` 约束；左操作数是自由 `?int` 时，`Shift` 在 Phase 2a 解不出来。只读入口 `solveInferExpr` 的 Phase 2b 只看结果类型本身，`hasNaturalType` 对自由的 `general` 变量返回 `false`，所以既不会把 `Shift` 左侧的 `?int` 默认化为 `i64`，最后 `zonk` 得 `null`。`solveArrayLitInfer`（数组元素全是移位时）和 `collectProbeInfers`/`solveParamFallbackInfer`（泛型兜底）同样只看结果变量。只有 `solveBinaryOperandsInfer` 的移位分支自己显式默认化了左侧，所以 `return 1 << 3` 这类直接位置没事。基线走 `resolveExprTypeFlex`，移位左侧按自然型兜底，所以不出问题。
- **为什么门禁没抓到：** `spec_corpus`、`SH/` 矩阵、`E32` 网格和 `solver_diff` 的 10,967 个单元里都没有“字面量移位嵌在元组 / `.as` / 双移位数组 / 泛型元组实参里”的程序；`impact_scan` 全仓可比文件也没有这种写法。

---

## 4. 撤回变异（验收线在 `/tmp` 临时副本上自做，测完已删除）

| 编号 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| MX-1 | `literals.ts` `litRangeCheck`/`negLitRangeCheck` 撤回 `unwrapLitTarget`（恢复 `scalarOf(expected)`） | `E0313-N36`/`N37`/`N38` 三条全红（缺 `E0313`）；留出探针 H14–H20、H23 全部退回零诊断。说明 `D349` 修复的落点就是 `unwrapLitTarget` 这一处（实施日志把 `solver.ts` 规则 N.1 也列为落点，单撤 `unwrapLitTarget` 就足以让全部 `D349` 用例变红） |
| MX-2 | `check.ts` `UnaryExpr("*")` 撤回 `resolveExprType` 兜底与 `*null` 的 `derefOf` | `E0345-N431` 变红（`TyCoverageError`）；H01、H02、H04–H07 退回 `TyCoverageError`，H03 退回只报 `E0312` |
| MX-3 | `solver.ts` `commitSession` 撤回 `combineCoerces` 与 `pendingCoerces` 并入 | `solver_tests`（E47）断言失败（写入次数 ≠ 1） |
| MX-4 | 撤回 `9faf207f` 算术结果“不得是 `TypeNullable`/`TypeResult`”的守卫 | `spec_corpus` 全量仍 **3099/3099 全绿**；`docs/design/archive/v0.2-acceptance-probes/2026-11-18_d172_acceptance_probes/e9_lit_plus_nullable.jn` 从 `E0345` 变成 `E0339`（仍拒，只是码变了）。**这个守卫只有 `impact_scan` 看的探针在锁，`spec_corpus` 没有语料锁**（见返工条目 3） |

实施方 7 刀（`M2-1`～`M2-6`，`M2-4` 两种方式）：日志写明了每刀的撤回位置与变红语料。验收线复核了 MX-1 / MX-2 / MX-3，分别和实施方的 `M2-6` / `M2-3` / `E47 #40` 结论一致。

---

## 5. 每项修复的修法性质

| 修复 | 落点 | 性质 | 说明 |
| :--- | :--- | :--- | :--- |
| `FlexMask` 系列退役 | `compat.ts`/`synth.ts`/`check.ts`/`operators.ts`/`call_sig.ts` | 根本 | 132 → 0；兜底合流统一走 `solver.ts` 的 `unifyJoin`，`T`/`K` 未增 |
| `D327`（`FC-9`） | `check.ts` `UnaryExpr("*")` | 根本 | 操作数推不出时先走只读求解，字面量统一交给 `derefOf` 报 `E0345` |
| `D348`（`FC-11`） | `check.ts` 新增 `CastExpr` 分支 + `synth.ts` | 根本（但有本次回归） | 接收者推不出时（如字面量移位，见 §3）不写 `ty`，会触发覆盖崩溃——根因在 `solver.ts`，不在 `CastExpr` 分支本身 |
| `D349` | `literals.ts` `unwrapLitTarget` | 根本 | 范围 / 精度检查和 `literalTyOf` 用同一套“剥 `! E` / `?`”口径；顺带关掉了越界整数进可空整型（H20、H23）、`u15` 浮点进 `i64?` 赋值 |
| `S-3`（`Q1=A`） | `solver.ts` `unifyJoin` / `bindNumericClassToFixed` | 根本 | 元组 / 数组 / 壳里的 `Fixed(Int) ⊔ ?float` 统一报 `E0313` |
| `coerce` 单写（确认项 3） | `solver.ts` `commitSession` `combineCoerces` | 根本 | E47 #40 锁住 |
| 算术不提升到可空（`9faf207f`） | `solver.ts` `solveBinaryOperandsInfer` 末端按结果形状判 | **补丁性质** | 在一个入口的结果上按 `TypeNullable`/`TypeResult` 形状排除，而不是让算术 `Join` 本身不产生可空提升；`collectExprInfer` 的算术分支靠另一条 `InferNullable → OPAQUE` 判断。验收线探针 A01–A11（`(1 + a).as`、`(1 + a, 2)`、`id(1 + a)`、`[1 + a]`、壳内、`??`、`catch`、移位）两侧码一致，目前没发现漏网；但它没有语料锁（MX-4） |
| 泛型兜底 3b（确认项 2） | `solver.ts` `solveParamFallbackInfer` | 过渡 | 已登记随 `C-3` 单趟实例化退场；探阶段零写入，`T`/`K` 未增 |
| 四壳收口 | `check.ts` `collectShell` + 桥接函数 `checkShellRules` | 结构收口但留桥 | `collectShell` 放在 `check.ts`，签名是 `(dc, e, sh, ctx, env)`，不是设计卡写的 `solver.ts` 里的 `collectShell(session, …)`；两个旧调用点经“薄兼容桥接”`checkShellRules` 转三态。壳的合流类型由 `solver.ts` `solveShellValueJoin` 求，臂检查仍在 `check.ts`。`solver_diff` 0 差异，`patch_census` 未增（告知，不作返工条目） |

`patch_census` 增量：`F +1`（`solver.ts` 对 `sh.form === "coalesce"` 的结构分派）、`R -2`、`W -1`，没有增加补丁。

---

## 6. 台账与范围

- `docs/ledger/compiler.md`：实施方把 `D327`/`D348`/`D349` 总览状态改为“已修，待独立验收”，并在状态轨迹末尾追加一行，格式合规。**本轮结论是退回返工，验收线不追加“已验收”。**
- 范围：没有改 `core/ast.ts`、`backend/lower/`、`runtime/jrt.ts`、`docs/design/specs/`、`library/`、`formal/`；没有新增 `TEMP(Txx)`；`D41` 四张表保留。
- 本轮没有新登记台账：验收中看到的跨包常量 unrunnable 是既有的 `D292`/`D294`。

---

## 7. 返工条目

1. **修好字面量移位在只读求解中的自然型兜底（根本修复，落在 `solver.ts`）。** `solveInferExpr` 的 Phase 2b、`solveArrayLitInfer` 和泛型兜底（`collectProbeInfers` / `solveParamFallbackInfer`）在结果是挂起 `Shift` 的 `general` 变量时，要能把 `Shift` 左操作数的 `?int` 默认化为 `i64`（比如让 Phase 2b 和 `PeerEq` 一样遍历未完成的 `Shift` 约束，或者让 `hasNaturalType` 能看穿挂起 `Shift` 的结果变量）。不要在 `CastExpr` 或元组分支按语法形状特判。验收标准：本报告留出探针 `regress/R01`–`R09`、`local/H34`、`mod/M07`、`mod/M10` 在待验树上全部符合（R09 恢复报 `E0345`），`run.sh` 全绿。
2. **补语料锁（先红后绿，一分支一文件）：** 在 `compiler/tests/spec_corpus/` 为上一条补正例，至少覆盖 `.as<T>()` 接收者、元组分量、两元素都是移位的数组字面量、泛型实参元组这四个位置，带 `test` 实跑断言。
3. **给 `9faf207f` 的算术守卫补语料锁：** 新增一条反例（如 `val c: i64? = 1 + a`，`a: i64?`，期望 `E0345`），让 MX-4 这类撤回能让 `spec_corpus` 变红，而不是只靠 `impact_scan` 探针。
4. 修完后重跑 `solver_diff --base <merge-base>`（白名单外差异须仍为 0）、`regress`、本报告 `run.sh`，并在任务日志里记录条目 1 的撤回变异（撤回后条目 2 的语料须变红）。

---

## 需留意事项（告知）

1. **本单引入回归 1 处（退回原因）：** 字面量移位在无期望的只读求解里推不出类型，`.as` 位 `TyCoverageError`、元组 / 数组 / 泛型位误报 `E0348`（9 个探针，基线全部通过）。属合法程序被拒，不是放行坏程序，不计入健全性缺陷。
2. **`*null` 现在报两条：** H03 `val x: i64? = *null` 待验树报 `E0312`（基线就有）和 `E0345`（本单按设计卡 `FC-9` 点名 `*null` 新增）两条，指向同一个表达式。两条都是拒绝，设计卡明文要 `*null` 报 `E0345`，所以不退回，只是诊断偏啰嗦。
3. **`unwrapLitTarget` 的作用比 `D349` 本身大：** 它还顺带让越界整数进可空整型（`val r: u8? = 300`、`val r: u8? = -1`）以及已定型可空值与浮点合流进 `i64?`（M04）从零诊断变成 `E0313`。这三种基线都是放行坏程序，现在改对了；全仓 `impact_scan` 只有 `u15` 一处受影响，已经在预测清单里。
4. **`9faf207f` 算术守卫是按结果形状判断的补丁，而且没有语料锁**（MX-4 撤回后 `spec_corpus` 全绿），已列为返工条目 3。
5. **四壳收口和设计卡签名不完全一样：** `collectShell` 在 `check.ts`、不带 `session`，旧入口 `checkShellRules` 作为桥接保留。行为零差异，留给 `C-3`/`C-4` 收口时一起看。
6. **门禁覆盖面：** `SH/*/noexp/mix_cont_bad_f` 只断言“拒绝”，不锁 `E0313`（实施方已告知）；`solver_diff` 的 10,967 个单元也不含“字面量移位嵌套”这种写法，所以本次回归要靠留出探针才能发现。

## 流程摩擦

无。
