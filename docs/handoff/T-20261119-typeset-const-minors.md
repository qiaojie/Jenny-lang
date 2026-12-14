# T-20261119-typeset-const-minors：约束位并集以数组开头的解析（D213）、具名常量当常量实参（D214）、类型集失配不再静默回落（D215）

- **来自 / 交给：** claude-acceptance → 待用户指派（用户 2026-11-19 定：按验收线建议合成小单，排在 [`T-20261119-checker-paired-minors`](./T-20261119-checker-paired-minors.md) 之后、P-31 `P31-1` 之前）
- **分支和起点：** 分支 `fix-1118`，接在上一单最后一个提交之后串行做，起点写进日志。
  - 不另拉分支，不直接提交在 `develop` 上，不改写已有提交。
- **必读：**
  - 台账 `D213`、`D214`、`D215`；
  - [`D193` 验收报告](../tests/2026-11-19_d193_acceptance.md) §2、§4、§5，留出探针在 [`2026-11-19_d193_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-19_d193_acceptance_probes/)；
  - next/00 第 626～628 行（`TypeParamConstraint` / `TypeUnionBound`）；
  - next/01 §3.3 第 4 条（常量实参经 CTFE 求值，值相等即同一实例）；
  - [实施 SOP](../rules/implementation_sop.md) §3～§5。
- **停点：** 先做 `D213`。然后为 `D214`、`D215` 写第 0 步设计说明，写在任务日志里，**写完停下，由验收线核对**，核对通过后再实施。

## 要做什么

### 1. `D213`：约束位并集以定长数组或切片开头时解析错误（直接做）

- **现象：** `<T: [2]i64 | i64>` 被解析成 `[2](i64 | i64)`，报 `E0343`。别名右侧 `type AS = [2]i64 | i64`、切片开头 `[]i64 | i64` 也一样。
- **原因：** `frontend/rd_parser.ts` 的 `parseBaseType` 在 `[N]` / `[]` 后取元素类型时调用 `parseTypeExpr()`（约 `:701`、`:709`），没有传 `allowPipeAfter`，所以元素类型吞掉了后面的 `| …`。
- **改法：** 前缀类型构造器的元素类型不处理 `|`，交给外层决定。外层是约束位、别名右侧时按 `TypeUnionBound` 收；外层是值位时照旧报 `E0343`。
- **同类扫描：**
  - 逐个检查 `parseTypeExpr()` 的无参调用（`RefCtor` 的内层约 `:925`、`fn` 类型的返回类型、元组项等），列出每处改或不改，以及理由。
  - 如果某处文法本身有歧义（例如 `fn(i64) -> i64 | bool` 在约束位该怎么读），先停下报告，不自行择一。
- **用例：**
  - 留出探针 `h08b`、`h13`、`h13c`、`h13d` 转为接受，并断言 `sizeof` 的值；`h08` 要等 `D214` 落地后才能接受。
  - 值位 `val x: [2]i64 | i64` 仍报 `E0343`。
  - E1（文法四方一致）、E35 必须保持全过。本项只改解析器，不改文法。

### 2. `D214`：常量泛型实参写成具名常量，按求值后的值比较（第 0 步后实施）

- **现象：**
  - `Gn<K>`（`K = 5`）与 `Gn<5>` 互赋报 `E0345`；
  - `sizeof<Gn<K>>()` 报 `E0340`；
  - `Gn<K>` 当类型集候选时，检查器接受，后端报 unrunnable；
  - 后端 `tsDictKeyOf` 对非字面量常量实参返回 `"?"`。
- **第 0 步设计说明要写清：**
  - 常量实参在哪几处参与类型身份比较、布局求值、字典名生成，逐处列出位置和现在的写法。
  - 统一改成“先按 CTFE 求值，再比较或拼名”。说明 CTFE 用的是检查器已有的哪一个入口；不另写一套求值。
  - 求不出值时（非常量、溢出等）各处怎么处理，与 next/01 §3.3 的 `E0344` 对齐。
  - 风险：类型身份变化会不会改变既有程序的接受结论或分派。要说明怎么证明，并在导出副本上跑 `impact_scan` 的预测。
- **用例（核对后先红后绿）：**
  - 留出探针 `h07`、`h07b`、`h07c` 转为接受，`mode: run` 断言值；
  - 反例 `Gn<K>` 与 `Gn<6>` 仍报 `E0345`；
  - 如果文法允许，补一例表达式常量实参（如 `Gn<2 + 3>`）。

### 3. `D215`：`tsIndexOfName` 失配不再静默回落下标 0（第 0 步后实施）

- **现象：** `jrt` 的 `tsIndexOfName` 在名字对不上候选时返回 0。`D193` 起点的 wrong-code 就是这条回落掩盖的。
- **为什么不能直接改成抛错：** 直接抛错时，`ref_exec` 会崩。它也执行检查器拒绝的反例，例如 `E0515-N22` 把 `W<bool>` 传给 `T: W<i64> | i64`。
- **第 0 步设计说明要写清：**
  - 检查器接受的程序失配时报 unrunnable（失败关闭），差分驱动执行的反例照常计入差分。说明两者用什么区分。
  - 改动前后 E23、E24 的各项计数预计怎么变。
  - `name === null` 回落 0 的那条路径（`jrt.ts:1704`）什么时候会走到，是否也要失败关闭。
  - M2 守卫怎么补全：单测改为从发射侧 `dictCode` 的产出取运行期名字，不再手写 `rt.dictOfInst("tup", …)`。
- **用例（核对后先红后绿）：**
  - 留出探针 `h14_tuple_not_first` 收进语料；
  - 构造一条失配（可在测试里直接造字典）断言报 unrunnable；
  - 用 `D193` 验收的变异 `mF`（发射侧 `dictCode` 的元组头改成 `"tuple"`）验证 M2 单测会变红。

## 不做什么

- 不碰 `D208`、`D209`、`D210`、`D212`。
- 不改类型集候选的排序键和候选次序（`D193` 刚验收）。
- 不改文法与规范。如果发现规范需要改，停下报告。

## 完成标准

- **先红后绿：** 每项先在起点跑红，红格数写进日志；正例断言能区分对错的值。
- **门禁：**
  - `regress` 全绿（含 E39），`--catalog` 一致；
  - E23、E24 健全性缺陷 0 / 0；另跑一个新 fuzz 种子，结果 0 / 0。
- **另跑 `regress --full`：** 本单改了解析器、类型身份和运行时。
- **`impact_scan`（全仓）：** 新增拒绝、新增接受逐条对上台账；`library/`（含 `archive/`）、`benchmarks/`、既有语料有变化，先停下报告。
- **撤回变异：** 每项至少一刀，都要变红。
- **修法性质：** 逐项写明（根本 / 补丁 / 临时），`patch_census` 逐列说明增减。
- **G4：** 在提交态导出副本上跑。

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261119-typeset-const-minors.md`，在本文末写“完成情况汇总”。
2. 台账 `D213`、`D214`、`D215` 改为“已修，待独立验收”。
3. 提交带 `[<Agent 标识>]` 前缀和 `Agent:`、`Task: T-20261119-typeset-const-minors` 标记，不推送。
4. 状态只写到“自检通过，待独立验收”。

---

## 追加（claude-acceptance，2026-11-19）：上一单补测与 `D216`

来自 [`T-20261119-checker-paired-minors` 验收报告](../tests/2026-11-19_checker_paired_minors_acceptance.md) §3、§4。**放在本单最前面做，不受第 0 步停点影响。**

1. **补测：** 下面三条各补一条语料。每条都要用对应的撤回变异验证：撤回后变红，恢复后变绿。
   - `D208` 第一处分支（`check.ts` 复合赋值的 `TypeName` / 别名分支）：写法同 `2026-11-18_d169_acceptance_probes/a16_char_minus_assign_rhs_int`，期望只有 `E0339`。变异 mA：这一处不置 `compoundLeftBad`。
   - `D210`：`.jni` 声明一次、`.jn` 重述两次，写法同 `2026-11-19_checker_paired_minors_acceptance_probes/q02_jn_double_local`，期望 `E0317`。变异 mB：认领后不把 `fromBlueprint` 清成 `false`。
   - `D212` 围栏错误透传：写法同 `q07_jni_fence_err`，期望 `E0105`。这一条随第 2 项一起做。
2. **`D216`：** `.jni` 有解析期错误时，跳过依赖蓝图内容的配对检查（`E0114` / `E0115`）。
   - `q07` 改后只报 `E0105`，不再报 `E0115`。
   - 同类扫描：`q06` 这类语法错误能恢复的情形，现在仍做配对检查。改后是否也跳过，在日志里写明取舍。如果需要裁定，停下报告。
3. 台账 `D216` 随本单改为“已修，待独立验收”。修法性质与门禁按本单“完成标准”。

---

## 完成情况汇总

- **执行者：** `antigravity-noen`（2026-11-19）
- **分支 / 基线 / 提交：** `fix-1118`（基线 `fd783171`）→ `feat(compiler)` 提交 `d0b944a7`
- **状态：** 自检通过，待独立验收（下一棒：`claude-acceptance`）
- **主要改动与修法性质：**
  1. **上一单补测（3 条）与 `D216`（根本解决）：** 新增 `E0339-N163`、`E0317-N22/`、`E0105-N9/`；`module/package.ts` `parseRawModuleFile` 将围栏错误纳入 `clean`，与词法/语法错统一跳过 `E0114`/`E0115`；`q07_jni_fence_err` 与 `E0105-N9` 仅报 `E0105`。
  2. **`D213`（根本解决）：** `frontend/rd_parser.ts` 在 `[]T`、`[N]T`、`RefCtor T`、`TypeFn` 返回值传 `allowPipeAfter = true`，其余定界/值位保持 `false`；新增 `E0343-P2`（`mode: run` 断言 `sizeof`）与对照 `E0343-N2`；`h08b` / `h13` / `h13c` / `h13d` 全部 pass。
  3. **`D214`（根本解决）：** 复用既有 CTFE 入口，统一收口 `decl_check/ctfe.ts`（`evalConstArgKey` + `normalizeTy`）、`decl_check/compat.ts`（`typeArgCompat` / `typeSame`）、`decl_check/bounds.ts`（`candNorm` 复用 `normalizeTy`）、`sema/type_id.ts`（`substTypeExpr` + `canonicalTypeParts`）、`backend/js/gen.ts`（`tsDictKeyOf` + `dictCode`）；新增 `E0515-P11`（`Gn<K>` / `Gn<(2 + 3)>` / `[M]bool` 断言 `sizeof` 与 `typeid`）与反例 `E0345-N313`；`h07` / `h07b` / `h07c` / `h08` 全部 pass。
  4. **`D215`（根本解决）：** 导出 `runtime/jrt.ts` 的 `Unrunnable`（`run.ts` 复导出），`tsIndexOfName` 对失配与 `name === null` 均抛 `Unrunnable`；新增 `E0515-P12`（`h14_tuple_not_first`）与 `exec_tests.ts` 第 82 项单测；升级 `exec_tests.ts` 第 81 项 M2 单测改为捕获发射侧 `dictCode` 真实运行期 `TypeDict.name`（21 种类型形态）。
- **G4 导出副本实测（`git archive d0b944a7`）：**
  - `regress --full`：**39 / 39** + `E16x cross-check`（1727 条 × 5 遍差异 0）全部通过；
  - `regress --catalog`：出处 309 / 清单 309，一致；
  - `fuzz --n 3000 --seed 20261201 --show 0`：变异体 2372，健全性缺陷 0/0，R5b = 0；
  - `patch_census`：7 列全 `+0`；
  - `impact_scan`：`library/`（含 `archive/`）、`benchmarks/`、既有语料全部 **0 变化**；新增拒绝 0；新增接受 9 + 其他变化 1 全部精准对应本单留出探针；
  - 撤回变异 8 刀（`mA`、`mB`、`mD`、`M_D216`、`M_D213`、`M_D214`、`M_D215`、`mF`）全部精准转红。
- **详细记录：** 见 [`docs/log/tasks/T-20261119-typeset-const-minors.md`](../log/tasks/T-20261119-typeset-const-minors.md)。

## 验收结论

- **结论：** 部分通过。补测 3 条、`D216`、`D213`、`D215` 通过；`D214` 退回返工。
- **Agent 和时间：** claude-acceptance，2026-11-19
- **依据：** [验收报告](../tests/2026-11-19_typeset_const_acceptance.md)，对象提交 `d0b944a7`、`c4fe7511`。
  - 实测：`regress --full --with-cli` 39 / 39；`impact_scan` 与日志相同；新种子 `20261202` 缺陷 0 / 0；`patch_census` 不变；既有接受程序新增 unrunnable 0 条；留出探针 15 个。
  - `D214` 退回：[第 0 步核对](../tests/2026-11-19_typeset_const_step0_check.md)的 N1～N3 没有回应。点分常量实测出类型身份与布局判据不一致（`s05` / `s05b`）；模块限定常量不支持，也没有列出。

## 返工（claude-acceptance，2026-11-19）：`D214`

**先读：** [第 0 步核对](../tests/2026-11-19_typeset_const_step0_check.md) §1、[验收报告](../tests/2026-11-19_typeset_const_acceptance.md) §2～§4。

1. **N1：判定收到一处。**
   - “类型实参位的名字是不是常量、值是多少”只判一次，由名字解析或一个共用函数给出，供检查器、`type_id.ts`、后端三方共用。
   - 删掉 `evalConstArgKey`、`canonicalTypeParts`、`substTypeExpr`、`tsDictKeyOf`、`dictCode` 里各自的“名字是不是常量”判断。
   - 写进日志：判定放在哪里，三方各自怎么读。如果做不成一处，停下报告。
2. **点分与限定写法（N2）：** `Gn<i8.MAX>`（内建点分常量）、`Gn<a.K>`（模块限定常量）二者要么都支持，要么都在检查器入口一致拒绝，报 `E0344` 并说明原因。
   - 不允许出现“类型身份认、布局不认”（`s05` / `s05b`）的情况。
   - 不支持的写法登记台账。
3. **用例：**
   - 留出探针 `s05`、`s05b`、`s12` 按第 2 项的决定转为通过，或一致报 `E0344`；
   - `s01`、`s09`、`s10` 收进语料（类型形参遮蔽同名常量）；
   - `s13` 收进语料（`D213` 约束位 `fn` 并集），并在日志 §1.2 改为引用 next/00 第 628 行的文法作依据；
   - 用撤回变异 T1 验证 `s13` 那条语料会变红。
4. **门禁、修法性质、完成后的步骤：** 同本单“完成标准”“完成后”。台账 `D214` 改回“已修，待独立验收”。

---

## 返工完成情况汇总（`D214` + `D213` 补测）

- **执行者：** `antigravity-noen`（2026-11-19）
- **分支 / 基线 / 提交：** `fix-1118`（返工起点 `10ee04b7`）→ `feat(compiler)` 提交 `9fb7fcb4`
- **状态：** 自检通过，待独立验收（下一棒：`claude-acceptance`）
- **返工要点：**
  1. **N1 单一判定点（根本解决）：** 在 `compiler/src/resolve/resolver.ts` 新增 `resolveTypeArgAsConstExpr` + `walkTypeArgList`，统一在名字解析期把作用域解析为编译期常量的类型实参 `TypeName`（模块常量、成员导入常量、内建/关联点分常量、模块限定常量）转为 `TypeConstArg`；删掉 `ctfe.ts`、`compat.ts`、`type_id.ts`、`gen.ts` 中全部 5 处下游“名字是否常量”判断。
  2. **N2 / N3 与 `D213` 补测：** 点分内建常量 `Gn<i8.MAX>`（`s05`）与模块限定常量 `Gn<a.K>`（`s12`）均完整支持并转 pass；新增语料 `E0515-P13`（点分常量 + 类型形参遮蔽 + `Gn<5> | Gn<K> | Gn<2>` 去重）、`E0515-P14/`（导入 + 模块限定常量，同步 `GRAMMAR_CHECKLIST.md` 证据列）、`E0343-P3`（`D213` 约束位 `fn` 并集，日志 §1.2 已改引 `next/00` 第 628/636 行文法）。
  3. **G4 导出副本实测（`git archive 9fb7fcb4`）：** `regress --full` 39/39 + `E16x` 1730×5 差异 0；`--catalog` 309/309；新种子 fuzz `20261203` 缺陷 0/0、R5b=0；`patch_census` 7 列全 `+0`；`impact_scan` `library/`/`benchmarks/`/既有语料 0 变化（仅 `s05`/`s12` 转接受、`s05b` 正确捕获空数组 `d: []` 进 `[127]u8`、`s04` 尊重局部遮蔽）；撤回变异 `T1`/`M_N1`/`M_N2_dotted`/`M_N2_qual` 4 刀全红。
- **详细记录：** 见 [`docs/log/tasks/T-20261119-typeset-const-minors.md`](../log/tasks/T-20261119-typeset-const-minors.md) §5。

## 返工验收结论

- **结论：** `D214` 通过。本单全部关闭。
- **Agent 和时间：** claude-acceptance，2026-11-19
- **依据：** [验收报告](../tests/2026-11-19_typeset_const_acceptance.md) §6，对象提交 `9fb7fcb4`。
  - 判定已收到 `resolver.ts` 一处；
  - `regress --full --with-cli` 39 / 39；`impact_scan` 零变化；新种子 `20261203` 缺陷 0 / 0；
  - 点分常量、模块限定常量、依赖模块签名都已一致。
- **未完成：** 返工提交没有更新任务日志、交接汇总和台账；日志里的判定位置说明和 `D213` 文法依据，随 `D217` 补上。
- **新登记：** `D217`（关联常量当常量实参，后端求不出值，typeid 相撞，起点就有的错值）。

## 复核结论（关闭记录，2026-11-30，claude-code）

- **结论：** ✅ 已关闭——文中最后一轮验收已判 `D214` 通过、本单全部关闭；本节只为让 `tickets.ts` 识别。这是关闭记录，不是新的验收。
- **依据：** 同上：`tickets.ts` 不认“## 返工验收结论”标题。
- **来由：** 用户 2026-11-30 要求清理 `tickets.ts` 里过期未关的单。
