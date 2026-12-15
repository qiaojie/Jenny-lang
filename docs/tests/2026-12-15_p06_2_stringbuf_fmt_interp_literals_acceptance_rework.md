# `P06-2` 返工复核报告（插值槽预约健全性 / `const` 初值 `E0105` / `@std_fmt_sink` 单源）

- **任务**：`T-20261215-p06-2-stringbuf-fmt-interp-literals`（批次 `B-20261215-p06-2`）
- **验收线**：`claude-acceptance`，2026-12-15
- **验收对象**：`49590246`（返工代码提交 `4be704c20`，日志与汇总 `469146acc`）；基线副本 `/tmp/jenny_orch_export_oiipaw`（只读）；`D480` 对照用 merge-base `498ef641`
- **首轮报告**：[`2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md`](./2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md)（退回返工，R1～R3）
- **交接单**：[`docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md`](../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)
- **留出探针**：[`2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/`](./2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/)。本轮新增 `rework/`、`sink_mock/`、`sound/s04_block_assign_in_arg.jn`，说明见目录 `README.md`。
- **结论**：**退回返工（只缺测试锁）**。R1～R3 三项修法都是根本修法，本单健全性缺陷 **0**；首轮 3 个健全性探针全部翻转为拒绝，新写的 10 个插值槽变体、10 个 `@std_fmt_sink` 模拟用例、6 个 `const` 位置也都符合规范。但 4 刀撤回变异有 **2 刀存活**：
  - `@std_fmt_sink` 第 0 实参“两阶段 `reservedMut`”放行路径没有任何测试锁住；
  - `bind.ts#checkAssign` 新增的外层调用预约检查没有任何测试锁住。它顺手修好了一个基线既有的 UAF（本轮登记为 `D480`）。

  按 `acceptance_sop.md` §4，两刀存活都判漏测，退回补锁。

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 门禁 | 结果 |
| :--- | :--- |
| `regress --full --fast` | **52 / 52** 通过（复用 PREFLIGHT `dd674473`）；`E16` 实跑通过 |
| `regress --catalog` | 一致 |
| `E16` `spec_corpus` | 3547 条，run 3525 / 3525 |
| `E23` 差分 | 健全性缺陷 0 |
| `E49` / `E50` / `E48` | 21 / 21；`runtimeDiffPassed=86, failed=0`；13 / 13（32 位档跳过） |
| `E42` | 149 / 149 + 258 / 258 |
| `patch_census` | `108|45|7|214|173(+2)|39|13` |
| `impact_scan` | 可比 6175 个文件，预测外变化 **0** |
| 新种子 fuzz | `783879003`、`783879004`（`--gc-fault`）：均 0 缺陷，R5b 0 |
| `formal_check` | 未跑（复用） |

### 1.1 实施方自报核对（铁律 7）

- 交接单“完成情况汇总（返工）”与日志 §11 写的 52 / 52、`--catalog` 一致、`impact_scan` 0 处预测外、`patch_census` 数字，都和事实块一致。
- 自报新增语料 6 条：`E0105-N60` / `N61`、`E0106-N108` / `N109` / `N110`、`E0201-N89`。逐个打开核对，文件都在，期望码与内容相符。
- 自报 T6 扩充：`.jni` 配对夹具、`run_paired_sink` 双后端、5 个槽内别名反例。已在代码中逐项核对。
- 自报“`sound/s01` 报 `E0106`、`s02` 报 `E0201` + `E0106`、`s03` 6 / 6 报 `E0106`、`lex_n9` 报 1 条 `E0105`”与本轮实测一致（§4.1）。

## 2. 修法性质独立判定

| 返工项 | 改动 | 判定 | 规则唯一定义处 |
| :--- | :--- | :-: | :--- |
| R1 健全性 | 删除 `freeze.ts#withoutTopCallReserve`。`flow.ts` `case "interp"` 不再剥离外层调用预约，每个槽先 `reserveConflict(…, "read")`，再完整 `checkExpr`。`call.ts` 只对 `FnSig.stdFmtSink` 且第 1 实参为插值串的调用，把第 0 实参登记为 `reservedMut`（复用既有接收者两阶段语义）。`bind.ts#checkAssign` 在 `callReserve` 非空时，用左值查 `"mut"` 冲突 | **根本** | 预约冲突仍只在 `reserveConflict` / `ownHitsMutReserve` 一处判定；两阶段语义复用既有 `reservedMut`，没有新增平行表 |
| R2 `const` 初值 | `parseConstDecl` 递归查找初值中的插值串，命中即报 `E0105`（`FIX_E0105`） | **根本** | `R01 §2.3` / `R14 §1.6` / `P-06 v2.2 §3.1.2`；解析层统一拦截，不按语法形状特判 |
| R3 单源 | `core/ast.ts#stdFmtSinkKindOf(fn, blueprint?, pkgId?)` 成为唯一入口。`js/gen.ts` 删除私有实现；C99 经 `blueprintContracts` 透传配对 `.jni`；`registerSig` 把识别结果写进 `FnSig.stdFmtSink` 供所有权检查使用 | **根本** | `core/ast.ts#stdFmtSinkKindOf` |

`bind.ts#checkAssign` 的检查对所有调用生效，不只针对插值槽。这一项也补上了基线既有的块内赋值漏检（§5，`D480`），属同源扩展。规则仍由 `reserveConflict` 唯一判定，判为根本修法。

## 3. 撤回变异（`/tmp/p062rw` 副本，每刀只动一处，测后还原并删除副本）

| 刀 | 撤回内容 | 运行 | 结果 |
| :--- | :--- | :--- | :--- |
| V1 | `flow.ts` `case "interp"` 恢复“检查槽前剥离外层 `callReserve`” | `spec_corpus` `E0106` / `E0201` 目录 | **击杀**：`E0106-N108` / `N109` / `N110`、`E0201-N89` 全红 |
| V2 | `call.ts` `isStdFmtSinkInterp` 恒为 `false`（`@std_fmt_sink` 第 0 实参改按普通 `mut` 预约） | `p06_2_fmt_interp_tests` T6；`E0106` / `E0201` 语料 | **存活**：T6 6 / 6 仍过，语料全绿。只有留出用例 K8 `fmt.write(mut sb, f"n={count(sb)}")` 从放行变为 `E0106`，说明两阶段放行路径无测试锁 |
| V3 | `core/ast.ts#stdFmtSinkKindOf` 不读 `blueprint` 属性 | T6 | **击杀**：`jrt` `run_paired_sink` 报 `EXCLUSIVE_VIOLATION` |
| V4 | `bind.ts#checkAssign` 外层预约冲突检查恒判不冲突 | `E0106` / `E0201` 语料 240 条；T6 | **存活**：语料与 T6 全过。留出探针 `rework/r03`、`sound/s04` 从 `E0106` 变为零诊断（重新放出 `D480` 的 UAF） |

## 4. 五维留出探针

### 4.1 首轮探针复跑（`run_probes.sh`）

- `sound/s01` 报 `E0106`；`s02` 报 `E0106` + `E0201`；`s03` 6 条全报 `E0106`，与同形无插值写法同判。首轮 3 个健全性缺陷全部关闭。
- `neg/lex_n9`（`const` 初值 `f"abc"`）改报 1 条 `E0105`，无级联。
- `pos/h01`～`h10` 不变：`check` 零诊断；`jrt` / `jrt32` / C99 64 位审计全过；`fault` 类函数按预期报可恢复故障。
- `cross/x1` 通过；`cross/x2` 仍被 `E0112` 拒绝。

### 4.2 本轮新增探针

| 探针 | 维度 | 内容 | 基线（`oiipaw`） | 当前 |
| :--- | :--- | :--- | :--- | :--- |
| `rework/r01_slot_variants.jn` | 写法变体 | 槽内 `if` / `match` / 嵌套插值 / 方法接收者 `bump` / 字段 `grow` / 第二槽中的 `mut` 宿主，共 6 个反例；对照 `h(mut sb, f"{sb.len()}")`、`h2(mut sb, sb.len())`、`ok_other` | 10 × `E0105`（基线无插值） | 6 × `E0106`，3 个对照放行，插值版与普通版同判 ✅ |
| `rework/r02_field_sibling_pair.jn` | 跨字段 | `h2(mut hd.sb, hd.n)` 与插值版 | 1 × `E0105` | 2 × `E0106`。基线普通版同样报 `E0106`，属既有字段不敏感保守规则，同判 ✅ |
| `rework/r03_slot_block_assign.jn` | 写法变体 | 槽内单行块赋值 `if c { v = Vec.new(); 1 } else { 0 }`，与普通实参版对照 | 1 × `E0105` | 2 × `E0106` ✅（V4 下变零诊断） |
| `rework/r04_const_c1..c6.jn` | 位置 | `const` 初值中的插值串：`.len()` / 数组字面量 / `impl` 关联常量 / 局部 `const` / 数组长度位 / `if` 表达式 | 均为 `E0105` | c1～c4、c6 报 `E0105` ✅；c5（数组长度位）报 `E0344`（告知 §6.4）。`.jni` 中的 `const` 另行实测，报 `E0105` ✅ |
| `sound/s04_block_assign_in_arg.jn` | 健全性（基线既有） | 普通调用实参块内对已借出位置赋值：变量 / 字段 / 整体重绑 / `match` 臂；`own` 对照 | 1 × `E0201`（只拦住 `own`），4 处赋值零诊断 | 4 × `E0106` + 1 × `E0201` ✅ |
| `sink_mock/`（K1～K10 + K8 执行） | 跨模块 / 成员导入 / 配对 `.jni` | 复用 T6 `buildMockStdFmtPackage` | — | 见下表 |

`sink_mock` 用例（一键复跑 `bash …/sink_mock/run_sink_cases.sh`）：

| 用例 | 期望 | 实测 |
| :--- | :--- | :--- |
| K1 成员导入 `write`，槽内 `bump(mut sb)` | 拒绝 | `E0106` ✅ |
| K2 `writeln(mut sb, f"{sb}")` | 拒绝 | `E0106` ✅ |
| K3 槽内 `sb.len()` / `sb.is_empty()` | 放行 | 零诊断 ✅ |
| K4 `mut hd.sb`，槽内 `bump(mut hd.sb)` | 拒绝 | `E0106` ✅ |
| K5 `mut hd.sb`，槽读兄弟字段 `hd.n` | 与 `h(mut hd.sb, hd.n)` 同判 | `E0106`（既有字段不敏感保守规则）✅ |
| K6 槽内块 `eat(own sb)` | 拒绝 | `E0201` ✅ |
| K7 嵌套插值内 `mut` 宿主 | 拒绝 | `E0106` ✅ |
| K8 `fmt.write(mut sb, f"n={count(sb)}")`（嵌套调用只读形参） | 放行（两阶段 `reservedMut`） | 零诊断 ✅；执行：`jrt` 返回 8，C99 64 位审计输出 8、`live=0` ✅ |
| K9 普通函数 `h(mut sb, f"{count(sb)}")` | 拒绝（无两阶段） | `E0106` ✅ |
| K10 槽内 `id(sb.as_str())`（结果为宿主视图） | 拒绝 | `E0106` ✅ |

K8 / K9 是 V2 唯一能观测到差异的一对用例，返工项 RW-1 要求把它们写进门禁。

## 5. 新登记：`D480`（基线既有健全性缺陷，本单已顺手修复，待补锁）

- **现象**：调用实参内的块式表达式对同一调用中已被兄弟实参借出视图或 `mut` 预约的位置**赋值**，检查器零诊断放行。例如 `g2(v.as_mut_slice(), if c { v = Vec.new(); 1 } else { 0 })`，以及字段赋值 `hd.v = …`、整体重绑 `hd = Hd { … }`、`match` 臂块内赋值。
- **基线实测**（merge-base `498ef641` 与只读基线副本）：零诊断。`jrt` 报 `EXCLUSIVE_VIOLATION`；C99 ASan 报 `heap-use-after-free`（位置 `r3c.jn:3:55`）。`own` 写法基线已报 `E0201`。
- **归属**：`compiler/src/verify/ownership/bind.ts` `checkAssign` 未查 `callReserve` 链。与本单首轮缺陷（插值槽剥离预约）根因不同，属基线既有，**不计入本单 `soundness_defects`**。
- **当前分支**：返工提交 `4be704c20` 的 `checkAssign` 预约检查已把上述写法全部改报 `E0106`。但撤回该检查后全部门禁仍绿（V4），修复没有锁住。
- **台账**：[`docs/ledger/compiler.md#d480`](../ledger/compiler.md#d480)，状态“开放”。本单补锁后，由验收线随本单验收关闭。

## 6. 返工清单

- **RW-1（锁住 `@std_fmt_sink` 两阶段放行，V2）**：在 T6（或 `spec_corpus` 正例）加入 K8 形态 `fmt.write(mut sb, f"n={count(sb)}")`，断言 `check` 零诊断，最好双后端执行比对输出；同时加普通函数对照 K9 `h(mut sb, f"n={count(sb)}")`，断言 `E0106`。撤回 `isStdFmtSinkInterp` 后必须变红。
- **RW-2（锁住 `checkAssign` 外层预约检查，V4 / `D480`）**：在 `spec_corpus` `E0106` 目录按“一个分支一个文件”补普通调用实参块内赋值反例：变量、字段、整体重绑、`match` 臂各一，外加插值槽单行块赋值一例（形态见探针 `sound/s04`、`rework/r03`）。撤回 `checkAssign` 预约检查后必须变红。
- **RW-3（`impact-predict` 补列本轮新探针）**：下列探针在基线与当前诊断不同，须列入日志 `impact-predict`，否则下一轮 `impact_scan` 会报预测外变化：
  - `expected_new_reject`：`sound/s04_block_assign_in_arg.jn`（基线只有 1 个 `E0201`，现在另报 4 个 `E0106`）。
  - `expected_other_change`：`rework/r01_slot_variants.jn`、`rework/r02_field_sibling_pair.jn`、`rework/r03_slot_block_assign.jn`、`rework/r04_const_c3.jn`（`E0105` 个数 2 → 1）、`rework/r04_const_c5.jn`（`E0105` → `E0344`）。
  - 以 `impact_scan` 实跑为准。
- **RW-4（日志）**：在任务日志写明 `checkAssign` 改动顺手修复了 `D480`（基线既有），写明其修法性质与锁死用例；完成后在 `D480` 状态轨迹追加 `→ **已修，待独立验收**`。

## 7. 需留意事项（告知）

1. **门禁盲区**：V2、V4 两条路径，52 项门禁与 2 枚新种子 fuzz 都覆盖不到。fuzz 仍不生成插值串，也不生成“实参块内赋值”形态；是否扩充 fuzz 留后续排期。
2. **32 位 C99 未覆盖**：本机缺 32 位 C 头文件，验收探针 32 位档改跑 `jrt --target-bits=32`；主控 `E48` 32 位档同样跳过。
3. **字段不敏感保守规则**：K5 / `r02` 中 `mut hd.sb` 与读兄弟字段 `hd.n` 同调用报 `E0106`，是既有的保守误拒，与普通调用同判，不属本单问题。
4. **数组长度位的插值串**：`r04_const_c5` 在数组长度位写插值串报 `E0344`，没有报 `E0105`。规范未点名此位置，两码都失败关闭，不列入返工。
5. **`D480` 新登记**：基线既有、非本单引入，不计入 `soundness_defects`。本单分支已修好，只缺测试锁（RW-2）。

## 8. 流程摩擦

无。
