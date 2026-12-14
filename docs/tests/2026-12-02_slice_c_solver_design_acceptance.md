# 验收报告：T-20261202-slice-c-solver-design（切片 C 结构设计卡评审）

- **验收方：** `claude-acceptance`（独立验收，设计评审）
- **验收对象：** 分支 `orch/T-20261202-slice-c-solver-design` @ `8856979c`（相对 merge-base `699aaf6a` 改动 6 个文件，全部在 `docs/`）；交付物 [`docs/plan/archive/slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md)（设计卡 `c0a63db8`，570 行）、[任务日志](../log/tasks/T-20261202-slice-c-solver-design.md)
- **卡首基准 `HEAD`：** `b0381a12`；实测确认 `git diff b0381a12 8856979c -- compiler library` 为空，本报告在验收 worktree 上的编译器实测等价于在 `b0381a12` 上实测
- **基线对照副本：** `/tmp/jenny_orch_export_Nu4TZY`（merge-base `699aaf6a`，只读）
- **交接单：** [`T-20261202-slice-c-solver-design.md`](../handoff/T-20261202-slice-c-solver-design.md)
- **结论：** **待用户裁定**（`NEED_HUMAN`，`SPEC_RULING`）。设计卡的现状盘点扎实（行号、补丁指标、矩阵数字抽查全部对上），但“语义保持”一节有 3 处规则或手推样例与现行行为不一致，另外实测到 1 处“现行实现与规范不一致”（`D347`）。卡里写“待用户裁定项：无”站不住；按交接单“需要停下来问”第 2 条停下，请用户拍板。

---

## 1. 主控事实与本线补测

主控事实块（直接采用，不重跑）：`regress --catalog` 一致；`regress --full`、`patch_census`（门禁口径）、`impact_scan`、`fuzz`、`formal_check` 均因改动不触及编译器、按批次开关未跑；`preflight` 退出码 `0`（编排流水 `runs/` 记录）。

本单是纯文档，没有改编译器，所以不需要跑全量 `regress`。按交接单“验收线评审要点”，本线在验收 worktree（编译器与 `b0381a12` 相同）上补测了下面几项，用来核对设计卡里的数字：

| 补测项 | 命令 | 实测结果 | 与设计卡 |
| :--- | :--- | :--- | :---: |
| `patch_census` 对 `r15-s4-accepted` | `D=$(mktemp -d) && git archive r15-s4-accepted \| tar -x -C "$D" && python3 docs/tests/patch_census.py compiler "$D/compiler"` | 全仓 S 66(-11) / F 27(+2) / T 9(+3) / R 277(-1) / W 125(+27) / K 41(+5) / G 10(-12)；`decl_check*` 按文件累加 S 6 / F 4 / T 4 / R 124 / W 35 / K 0 / G 6 | 一致 |
| 标签核实 | `git rev-parse r15-s4-accepted r15-s4-accepted^{commit}`；`git rev-parse 3acaaf60:compiler 8b6fb48b:compiler` | 标签对象 `9a19db58` → `3acaaf60`；两提交 `compiler/` 树同为 `1bf87a95` | 一致 |
| E27 / E28 / E29 | `cd compiler && node tools/soundness_matrix.ts` | E27 1,206（接受 386，异常 0）；E28 3,601（接受 1,666，跳过 1，异常 0）；E29 960（接受 371，异常 0） | 一致 |
| `SH/` 格数 | `grep -cE 'id: "SH/' compiler/tools/soundness_matrix.ts` | 88（`if` 20、`match` 19、`catch` 19、`??` 22，另 8 个 `flt_mix`） | 一致 |
| E16 `spec_corpus` | `cd compiler && node tools/spec_corpus.ts --strict` | 128/128；2,795 条，`run` 2,773/2,773，`gap` 18，`known` 4（17.9 s） | 一致 |
| `D139` 栈深 | 生成 `fn f(a: i64) -> i64 { return a + … + a }`，`node compiler/src/jenny.ts check` | 544 项 exit 0；545 项 `RangeError: Maximum call stack size exceeded` | 一致 |
| `FlexMask` 族 / `D41` 四表 grep | 卡中两条 `git grep` 原命令 | 132 处（`synth` 81、`check` 22、`compat` 14、`operators` 11、`call_sig` 4）；38 处 | 一致 |
| `noteCall(` / `noteCtor(` grep | `git grep -nE 'noteCall\(\|noteCtor\(' compiler/src/verify/decl_check/` | **21 处**（`call_sig` 14、`check` 3、`operators` 2、`synth` 1、`unprovable` 1） | **卡写 24，不符**（卡 A.2.2 表内逐项列的也是 21 处） |

没有重跑的项：`ty_audit`（7,380 单元、647,867 次求值等）、`check_perf_guard`（耗时与机器有关）、`impact_scan` 文件数（6,938）。理由：这些数字只是基线参考，不影响本轮结论；`ty_audit` 全量跑在 3 GB 内存的机器上开销大。

## 2. `文件:行号` 断言抽查（35 处，覆盖 A.1～A.4）

在验收 worktree 上用 `sed -n` 逐行核对，下面这些全部对上：

- **A.1 推导流程**：`check.ts:2068` `stmtCheck`、`:2012` `check`、`:1984` `checkWithDiscard`、`:824-836` `checkRules`（`settleOptChains` + `fillExtOpaque`）、`:865` `checkRulesAt`、`:1815` `checkShellRules`、`:1948-1960`（只对 `if` / `match` / `catch` 跑 `checkNode`，`??` 不在其中，与卡的“不对称”描述一致）、`:977-986`（`UnaryExpr("*")` 遇 `literalOnly` 直接 `return`，即 `D327`）；`synth.ts:218/223/257/134`；`context.ts:290` `effect`；`literals.ts:23/75/95/134`；`core/ast.ts:1075` `shellOf`、`:90` `NON_CHILD_KEYS`。
- **A.2 补丁清单**：`context.ts:101-102`（`callInst` / `ctorInst` 建表）、`:144/147`（`assocAmbig` / `assocOverlap` 模块级表）；`decl_rules.ts:874-883`、`:887-889`（泛型函数作值补扫）；`call_sig.ts:641/652`；`post_inst.ts:930/938/974`；`unprovable.ts:179`；`probe_guard.ts:47-48`；`borrow_cfg/build.ts:321`（只在注释里出现）。
- **A.4 注解生产者**：`check.ts:441/993/2033`（`ty`）、`:1243/1271/1299`（`inst.binop`）、`:1930`（`binderTy`）、`:816`（`NewExpr` 操作数只走 `checkRules`，`D282` 的根因）；`context.ts:369/374/378/737-738`；`patterns.ts:314`。
- **A.5 根因定位**：`literals.ts:28-36`（`D308`：`scalarOf(T)` 不在 `INT_RANGES` 中，回落到 `i64`）；`call_sig.ts:998-1000`（`D313`：字段类型没有按实例实参代换）；`call_sig.ts:1459-1460`（`D318`：只查 `BUILTIN_FUNCS`）；`operators.ts:364-367`（`D249`：`boundMemberSig` 只代入 `Self`）。

卡里所有抽到的 `文件:行号` 都准确，没发现编造的引用。

## 3. A.5 同根缺陷分类抽查

| 编号 | 本线复现（验收 worktree） | 判定 |
| :--- | :--- | :--- |
| `D282`（同根） | `new heap Vec.new()` → `TyCoverageError` | 同意：`check.ts:816` 只走 `checkRules`，不写 `ty`；求解器单趟下推可以根治 |
| `D331`（同根） | `Bag { items: Vec.new(), n: 1 }` → `TyCoverageError`（`ConstructExpr`） | 同意 |
| `D327`（同根） | `1 +* 2` → `TyCoverageError` | 同意；台账关闭条件允许 `E0345` |
| `D313`（不同根） | `b.v = 2.5`（`Bx<f32>`）→ 1 条 `E0313` | 同意：`lvalueType` 漏代换，是单点修复 |
| `D318`（不同根） | 语句位 `T.mk(1)` → `TyCoverageError` | 同意根因不同（提供者查找）；**提醒**：重构后这条语句位崩溃的表现可能改变，`solver_diff` 白名单要预先写明 |
| `D250`（已修） | `h12` 报 4 条 `E0340`、`h13b` 报 1 条；merge-base 副本 `h12` 同样 4 条 | 同意，已满足关闭条件，只是台账还没更新 |
| `D295`（已关闭） | 台账卡片已有“已验收（根本 …）”轨迹 | 同意 |

另外新发现一条同族漏写 `ty` 的崩溃，已登记 **`D348`**（见 §5），设计卡的 A.5 没有覆盖。

## 4. 语义保持论证核对（手推合一表 vs 现行实测）

交接单要求抽 `SH/` 和 `G-41` 相关语料各 5 格，按卡里的规则手推。

**`SH/` 抽 7 格（按卡中 `ShellContext` 规则手推，结果都和矩阵锁定的期望一致）：** `SH/if/noexp/mix_cont_bad_f`（E0313）、`SH/if/noexp/cross_fam`（E0345）、`SH/if/nest_disc/cross_fam`（接受）、`SH/coal/noexp/flt_mix`（6.5）、`SH/coal/noexp/cross_fam_add`（E0345）、`SH/catch/exp/lit_oob`（E0313）、`SH/match/top_disc/cross_fam`（接受）。E28 实测 88 格全绿。

**`G-41` / 合一表抽 20 例，在 HEAD 上实测**（探针放在 [`2026-12-02_slice_c_solver_design_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/)，`bash run_probes.sh [jenny.ts]` 两侧复现，merge-base 副本结果相同）：

一致的（卡中规则推出的结果 = HEAD）：`1 < 2.5` 接受（`?int ⊔ ?float = ?float`）；`x < 2.5`、`(if c { x } else { 2.5 }) == 1` 报 E0313（`Fixed(i64) ⊔ ?float`）；`eqq(u, 300)`、`(if c { u } else { 300 }) == u` 报 E0313；`(if c { 1 } else { u }) == 1` 接受；`eqq(1, 2.5)` 报 E0515（`f64` 不满足 `Eq`）；`[1, 2.5] == [1.0, 2.0]`、`(1, x) == (2.5, 3)` 报 E0339；`val t: (f64, u8) = if c { (1, u) } else { (2.5, 3) }` 接受；`eqq(null, null)` 报 1 条 E0345。

**不一致的（卡的规则或样例与 HEAD 不符）：**

| # | 程序（探针） | 卡中规则 / 样例推出 | HEAD 实测 | 性质 |
| :-: | :--- | :--- | :--- | :--- |
| S-1 | `(if c { null } else { 1 }) == 1`（`s01`） | §3.1.3 表 `Free(?int) ⊔ Free(?null)` =“冲突，`?null` 报 **E0312**” | **E0345 ×1**（`null` 不能进入 `i64` 位置） | **卡错**：core/01 §1.1 只在“全部参与方无约束且无自然型”时报 E0312，这里 `1` 有自然型，HEAD 的 E0345 与规范一致；按卡实现会改诊断码 |
| S-2 | `(if c { null } else { null }) == 1`（`s02`） | `?null ⊔ ?null ⊔ ?int` → 冲突，报 E0312 | **E0345 ×2**（每个 `null` 臂一条） | 同 S-1，码和条数都会变 |
| S-3 | `(if c { (x, 1) } else { (2.5, 3) }).p1`（`s03`，`x: i64`） | §3.1.3 关键不变量样例“分量 0 `Fixed(i64) ⊔ ?float` 精准报 **E0313**” | **E0345 ×1**（`(i64, i64)` 与 `(f64, i64)` 没有公共类型） | **现行实现自身不一致**：臂 0 换成已定型的 `t: (i64, i64)`（即 `SH/if/noexp/mix_cont_bad_f`）时 HEAD 报 E0313。卡的规则在这里**改变诊断码**，但卡宣称“零诊断差异”，也没列进待裁定项 |
| S-4 | `(if c { null } else { x }) == 1`（`s04`） | 表中 `Free(?null) ⊔ Fixed(i64)` 报 E0345，并注“与 HEAD 一致” | E0345 **×2**（两臂不相同 1 条 + `null` 进 `i64` 1 条） | 码一致，**条数**口径卡没写；交接单 B.5 要求“码、位置、条数”都不变 |
| S-5 | `id(null) == null`、`id(null) == 5`、`id(null) == o`（`d347` f1～f3） | `FC-5` / `D122`：`?null` 不参与泛型推断 → **E0345** | **零诊断接受**（`jrt` 实跑也通过） | **现行实现与规范不一致**：next/01 §3.5（`D122`）和 core/01 §1.1（`eqq(null, null)` 报 E0345）要求拒绝。按卡实现会从“接受”变成“拒绝”，这是接受集合的变化。已登记 **`D347`** |

另外还有一处规则内部矛盾：表中 `Free(?null) ⊔ Free(?T generic_param)` 写的是“忽略，不绑定 `?T`”。这样 `?null` 会一直保持自由，按 Phase 2c 会再报一条 E0312。可是 `FC-5` 和规范都只要 E0345，HEAD 对 `eqq(null, null)` 也只报 1 条 E0345。按卡的写法实现，会多报一条 E0312。

**结论：** 卡的 §3.1.4“语义一致论证”和 §3.5“零预期诊断分歧”说得太满。合一表里 `?null` 那一行（与 `?int` 合流、与泛型形参合流）要改；S-3、S-5 属于“保持现行行为”和“按规范或一致性改正”只能选一个的情况。按交接单“需要停下来问”第 2 条和铁律 1，这两处必须交给用户裁定，不能在卡里自行决定，也不能留到实施单的 `solver_diff` 白名单里悄悄吸收。

## 5. 新登记台账（基线既有，范围外，不计入本单 `soundness_defects`）

| 编号 | 摘要 | 基线证据 |
| :--- | :--- | :--- |
| **`D347`** | `null` 实参落泛型形参位、调用结果作比较操作数（`id(null) == null` / `== 5` / `== o`）零诊断放行，违反 `D122` | merge-base 副本 `d347` 同样只报对照 `f4` 1 条 E0345 |
| **`D348`** | `(if c { 1 } else { 2 }).as<i64>()` 让 `check` 抛 `TyCoverageError`（`CastExpr` 缺 `ty`）；`match` / 浮点臂同样会崩，先绑定再 `.as` 正常 | merge-base 副本同样崩溃 |

编号经 `node tools/ledger_seq.ts alloc D 2 --task T-20261202-slice-c-solver-design` 领取。`compiler.md` 总览行和详情卡片都已补上（只追加）。

## 6. 单一真值源与注解契约

- A.4 的 10 类注解字段及其生产者和消费者，经抽查行号准确；卡中写明“不改 `core/ast.ts` 字段，不改 `NON_CHILD_KEYS`”，下游 `backend/lower/`、`gen.ts`、`borrow_cfg` 只读，迁移口径是自洽的。
- 新设计不保留旧引擎（选方案 A：离线双树对拍，不在生产代码里双跑），`D41` 四表和 `FlexMask` 都写明整体删除，没有留旧记账表的影子。**同意**（回复请验收线确认项 3）。
- **需修正一处表述**：§2.2 明确把“按节点遍历序分配的 `slots` 线性数组”当作**避开 `patch_census.py:26` 正则**的手段来写。会话内“节点 → `InferTy`”的映射是求解器本身必需的，生命周期只在一条语句内，这没有问题；问题在于不应把它设计成“让统计量不上涨”。卡里应该如实说明它是会话局部的结构，并写明 `patch_census` 怎样计（计入并说明理由，或者走 `patch_census` 规则变更），不能靠换一种写法绕开统计口径（指标是用来判断有没有补丁的，绕开统计等于掩盖问题）。

## 7. 拆单与撞车

- `C-1 → C-2 → C-3 → C-4` 串行，文件归属与撞车清单（D.2）对得上；`Std-Prep-DropEff` 的状态“待指派”与 `node tools/tickets.ts` 实测一致（交接单写的“实施中”已过时）。
- 每单都有零语义差异门禁（§5.2）和撤回刀（§5.4）。
- 需要补的内容：`C-2` / `C-3` 的白名单要把 §4 的 S-3、S-5 按用户裁定结果写进去；如果用户决定 `D348` 随切片 C 修，要把它列进 `C-2` 的关闭清单。

## 8. 回复“请验收线确认项”

1. **`r15-s4-accepted` 基线**：确认。标签存在，`3acaaf60` 和 `8b6fb48b` 的 `compiler/` 树哈希相同。交接单里“标签不存在”的说法是错的。
2. **A.5 分类**：6 条关闭、4 条不同根、`D250` 已修、`D295` 已关，这几项都确认。另外补充 `D348`（同族，建议纳入评估），`D347` 待用户裁定；`D318` 语句位崩溃在重构后的表现要预先写进白名单。
3. **离线对拍、不在生产代码里双跑**：确认。
4. **补丁指标分层目标**：口径可以接受（全仓 W 涨了，原因是 `backend/lower/` 等非 `decl_check` 增量，实测属实）。附带条件：§6 里 `slots` 的计数方式要如实说明。

## 9. 修法性质与补丁指标

本单只写文档，没有改代码，不涉及修法性质的判定。`patch_census` 相对 merge-base 的差为 0（`compiler/` 没有改动）。

## 10. 需留意事项（告知）

1. 新登记 `D347`（`id(null) == null` 等比较位泛型 `null` 实参零诊断放行，违反 `D122`）和 `D348`（四壳作 `.as<T>()` 接收者时抛 `TyCoverageError`），两条都是基线既有、范围外问题。
2. 设计卡合一表 `?null` 一行与 HEAD 和规范不一致（S-1、S-2、`?null ⊔ ?T` 会多报 E0312），需要修卡；S-3（E0313 还是 E0345）、S-5（`D347` 接受还是拒绝）待用户裁定。
3. 卡中 `noteCall` / `noteCtor` 调用点写 24 处，实测 21 处；S-4 这类条数口径要写进 B.5。
4. `D250` 实测已满足关闭条件（`h12` 4 条、`h13b` 1 条 E0340，merge-base 副本相同），可以另起一单核实后关账；`D295` 待归档。
5. 交接单写“`r15-s4-accepted` 不存在”“`SH/` 80 格”“`Std-Prep-DropEff` 实施中”，三处都与实测不符（实测为标签存在、88 格、待指派），后续单引用时以实测为准。

## 11. 流程摩擦

1. 交接单“验收线评审要点”要求把评审报告写到 `docs/tests/<日期>_slice_c_solver_design_review.md`，验收提示词却固定为 `docs/tests/2026-12-02_slice_c_solver_design_acceptance.md`，两处口径冲突；本线按提示词（编排器收单口径）落盘，交接单里的路径没有采用。

## 12. 待用户裁定

见交接单末尾“## 验收结论”和回执 `human_gate`。共两项：S-3（壳内元组含字面量与浮点字面量合流时报 E0313 还是 E0345）、S-5 / `D347`（比较位泛型 `null` 实参保持接受还是按规范拒绝），外加一个流程决定：是退回修卡后再统一呈报，还是现在就裁定、再退回修卡。
