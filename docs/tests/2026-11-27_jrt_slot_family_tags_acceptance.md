# T-20261128-jrt-slot-family-tags 独立验收报告（B2b：`jrt` 槽位写入与返回边界类型族核对）

- **验收线：** `claude-acceptance`（2026-11-28，编排批次 `B-20261128-jrt-slot-family`，`ACCEPTING` 首轮）
- **验收对象：** 实施提交 `4277d2aa`（编排对齐后的待验提交 `0f935080`，相对 merge-base `b05bf27a` 改动 15 个文件）；验收 worktree 起点 `fc2f0689`
- **交接单：** [`T-20261128-jrt-slot-family-tags.md`](../handoff/T-20261128-jrt-slot-family-tags.md)；任务日志：[`T-20261128-jrt-slot-family-tags.md`](../log/tasks/T-20261128-jrt-slot-family-tags.md)
- **留出探针：** [`2026-11-27_jrt_slot_family_tags_acceptance_probes/`](./2026-11-27_jrt_slot_family_tags_acceptance_probes/)（复跑：`bash run.sh <compiler 目录>`）
- **结论：** **退回返工**（本单引入 3 个根因的合法程序假报，其中 4 格为“检查器接受、`jrt` 报 `illtyped`”，按差分口径属类型健全性缺陷）

---

## 1. 主控实测事实（编排器在导出副本代跑，照录不改）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 42/42（E18 100 passed；E20 106 passed；E23 接受且干净 501 / 接受但未验证 199 / 健全性缺陷 0/0 / 拒绝且 illtyped 323；E24 健全性缺陷 0/0；E28 通过；E37 15 项一致；E41 75 例分歧 0；E16x 2563 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=54 F=22 T=7 R=283(-2) W=113(+1) K=38 G=9` |
| `impact_scan` | 可比文件 6071 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `506477003`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

**用户决策 Q1（交接单不在 `origin/develop` 里）：** 选 A“继续”，本轮照常验收。

## 2. 实施方自报数字核对

| 自报项 | 核对结果 |
| :--- | :--- |
| `regress` 42/42、`--catalog` 一致、E18 100 / E20 106、E23 `501 / 199 / 0/0 / 323` | 与主控事实块一致 ✅ |
| `patch_census` `R=283(-2) W=113(+1)`，其余列 +0 | 与主控事实块一致 ✅；`W +1` 为 `gen.ts` `substTypeParams` 的 `switch (x.kind)`，属类型结构递归代换，不是按语法形状特判 |
| `impact_scan` 预测为空、静态诊断零变化 | 主控实测预测外变化 0 ✅（本单确未改检查器） |
| 批次种子 `506477000`～`506477002` 各 3000 例 0/0 | 已登记在批次 `fuzz_seeds.json`（`phase: IMPLEMENTING`）；数字为实施方自报，验收线未重跑（编排模式按主控事实块采信新种子 `506477003`） |
| 8 刀撤回变异全部转红 | 验收线独立复做 3 刀（§3），均转红，与自报一致 |
| `seed_10` 墙钟 206.1 ms（较基线 −29.6%） | **未复核、非门禁**；与第 0 步原型同机测得的 +4.6% 方向相反，量级更像机器负载波动，不能作为“性能提升”的依据 |
| “`TypeDict.name` 拼写归一锁”（第 0 步核对补充第 4 条） | **不成立**：`jrt_tests.ts` 用手写的 `name: "(i64, i64)"` 字典与手写拼写做断言，未取运行时真实产出；真实 `dictOfInst("tup", …)` 产出 `tup<i64,i64>`（嵌套为 `tup<i64,tup<u8,i32>>`），`normalizeSlotTy` 不认，见 §5 F2 |

## 3. 撤回变异（`/tmp` 副本，每刀只动一处，跑 `jrt_tests.ts` + `exec_tests.ts`）

| 刀 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| MA | `coerce()` 整数槽收到 JS `number` 改为放行 | ✅ 转红：`jrt_tests` 缺 `TypeConfusion` 断言失败；`exec_tests` `ret_bool` 失败 |
| MB | `canWidenInt` 恒真（撤回窄化 / 跨符号拒收） | ✅ 转红：`jrt_tests`“i64 -> i32 窄化必抛 TypeConfusion”；`exec_tests`“`--unchecked slot_ret_u8_to_i64` 必报 illtyped，实际 pass” |
| MC | `coerceCellWrite` 直接返回（撤回 `assign` / 顶层 `lwrite` 槽位核对） | ✅ 转红：`jrt_tests`“assign number -> i64 cell 必抛 TypeConfusion”（`exec_tests` 仍 106 passed，只由单元测试锁住） |

## 4. 五维留出探针

目录 [`2026-11-27_jrt_slot_family_tags_acceptance_probes/`](./2026-11-27_jrt_slot_family_tags_acceptance_probes/)，`run.sh` 期望值一律写“正确行为”（合法程序 `pass` 且精确值 `assert` 成立；`--unchecked` 反例 `illtyped`）。

| 维度 | 探针 | 格数 | 待验提交 `0f935080` | 基线 `b05bf27a` |
| :--- | :--- | :-: | :--- | :--- |
| 1 本地 · 正例 | `h01_local_pos.jn`（拓宽、可空、`char`、元组嵌套拓宽后写分量、结构体字段、枚举载荷、泛型 `id`/`pair`、`Vec`/定长数组、`fn[mut n]` / `fn[k]` 闭包、内建返回 `checked_add`/`to_bits`/`swap_bytes`/`hash`） | 6 | 6/6 符合 | 6/6 |
| 1 本地 · 别名边界正例 | `h02_alias_edge.jn`（非泛型别名 `M`/`P2`、泛型别名 `G<T> = (T, i64)`、`GV<T> = Vec<T>`、泛型结构体深层字段） | 9 | **5/9**（4 格假报 `INTEGER_OVERFLOW`） | 9/9 |
| 1 本地 · 标量泛型别名 | `h03_generic_alias_scalar.jn`（`W<T> = T`、`O<T> = T?`，局部 / 赋值 / 字段 / `mut` 形参） | 5 | **1/5**（4 格假报） | 5/5 |
| 1 本地 · 已定宽值写入 | `h04_generic_alias_more.jn`（`W<i64>`、`G<i64>` 写已定宽 `i64`；`[2]W<i64>` 元素；`Vec<W<i64>>`；闭包形参） | 5 | **2/5**（2 格 `illtyped` + 1 格假报） | 5/5 |
| 1 本地 · 泛型结构体 | `h05_generic_struct.jn`（推断构造、`impl<T>` 方法写 `self.v`、`Bx<f32>`） | 3 | 3/3 | 3/3 |
| 1 本地 · 深层含参字段 / 泛型元组 | `h06_deep_generic_reassign.jn`、`h07_tuple_dict_typed.jn` | 5 | **1/5**（2 格 `illtyped` + 2 格假报） | 5/5 |
| 2/3/4 成员导入 / 模块限定 / 同名异源 · 正例 | `mod/case.jn`（`import case.units.{Meters, Pt}`、`units.Meters`、`type M2 = units.Meters`、`units.G<i64>`、`units.Meters = i64` vs `units2.Meters = u8`、`units.Pt` vs `units2.Pt` 字段族互换） | 4 | **3/4**（`units.G<i64>` 假报） | 4/4 |
| 2/3/4 · `--unchecked` 反例 | `mod/neg.jn`（成员导入槽 / 字段、限定槽 / 跨模块返回、导入别名、同名异源 `u8` 槽与字段） | 7 | 7/7 `illtyped` | 1/7 |
| 5 `.jni`/`.jn` 配对 | `pair/`（`invariant` 结构体 `u8` 字段 + 元组字段、类型集泛型 `grow<T: i32 \| i64>`、trait `Self` 返回、闭包、泛型别名 `G<i64>`；`jenny_test` 7 条精确值） | 1 | **6/7**（`galias` 假报 `INTEGER_OVERFLOW`） | 6/7（`galias` 断言失败，基线元组分量写键名缺陷，本单 `resolveRecKey` 已改变该行为） |
| 1 本地 · `--unchecked` 反例 | `unchk/u01`～`u23`（22 格：`assign` 浮点进 `i64`、无注解 `var` 后写、结构体字段、元组窄化、数组 `bool`、枚举载荷、返回、闭包返回、泛型返回、`Vec.push`、`char` 槽、跨符号实参、可失败 `ok` 载荷、可空槽、`mut` 形参写、`std.mem.swap` 跨族、复合赋值、trait 默认方法 `Self`、`new heap`、`for` 项、元组返回窄化；`u23` `Vec<(u8, u8)>` 推入 `(i64, i64)`） | 22 | **21/22**（`u23` 放行，F2 同根因漏拦） | 3/22 |
| **合计** | | **67** | **49 符合 / 18 不符** | 41 符合 / 26 不符 |

**解读：** 运行期兜底的“拒绝面”基本扎实——29 格 `--unchecked` 反例（五维全覆盖）中 28 格按期望报 `illtyped`，基线只有 4 格能拦住；唯一漏拦的 `u23` 与 F2 同根因。主要问题在“放行面”：16 格合法程序在基线 `pass`、本单变成假故障或假 `illtyped`（另 1 格配对 `galias` 两侧都不对）。

维度 4 的“局部遮蔽”写法（局部 `val Meters` 与类型同名）被现行规则 `E0316_NAME_SHADOWS_OUTER_NAME` 静态禁止，无法构造成对执行探针；同名异源以 `units.Meters` / `units2.Meters` 两个模块覆盖。

## 5. 发现（本单引入，阻塞）

三处根因都是“值进入**没有族标签**的槽位时，旧的窄位宽 / 旧元组分量标签被保留下来，后续合法写入被按旧窄宽度核对”。每处都经 merge-base 基线对照：基线 `pass`，本单 `fault` / `illtyped`。

### F1 泛型别名没有展开，槽位拿不到标签（`gen.ts` `slotTyCode` / `structFieldTypeSpec`）

- **现象：** `type W<T> = T; val a: i32 = 3; var x: W<i64> = a; x = 5000000000` 报 `INTEGER_OVERFLOW: 5000000000 超出 i32`；写已定宽值 `val big: i64 = …; x = big` 报 `illtyped`“整数 i64 不能隐式进入 i32”。`type G<T> = (T, i64)` 的局部、结构体字段、形参、返回、模块限定 `units.G<i64>`、配对 `.jni` 声明的同名别名全部同样复现。
- **根因：** `slotTyCode()` 与 `structFieldTypeSpec()` 用的是 `resolveType()`，它只展开**无实参**别名；带实参的泛型别名要走同文件已有的 `resolveTypeFull()`（`expandAliasWithMap`）。标签为 `null` 时值按源宽度 `i32` 原样入槽（不拓宽），再由 F3 的兜底按 `i32` 核对。
- **实测：** 在 `/tmp` 副本把这两处改为 `resolveTypeFull` 后，`h02`/`h03`/`h04` 全部 19 格、`mod/case.jn:qualified_generic_alias`、配对 7/7 全部转为 `pass`（只验证根因，未在验收 worktree 改代码）。

### F2 元组 `TypeDict.name` 的真实拼写是 `tup<…>`，`normalizeSlotTy` 不认

- **现象：** `var v: Vec<(i64, i64)> = Vec.new(); v.push(sm)`（`sm: (i32, i32)`）后 `v[0].p0 = 5000000000` 报 `INTEGER_OVERFLOW`，写已定宽 `i64` 报 `illtyped`。
- **根因：** `gen.ts` 为元组发射 `rt.dictOfInst("tup", [...])`，运行时 `TypeDict.name` 为 `tup<i64,i64>`（嵌套 `tup<i64,tup<u8,i32>>`）。设计卡 §0.4.1 第 1 条“`TypeDict.name` 现已将元组类型表示为 `"(i64, i64)"`，泛型形参实例化为元组时无需额外机制即可直通”与事实不符；`Vec`/`SlotBuf` 元素、泛型结构体 `T` 字段、泛型函数体内 `T` 槽在 `T` 为元组时全部无标签。第 0 步核对补充第 4 条要求“锁定 `parseTupleSlotTy` 对 `TypeDict.name` **实际产出**的拼写”，`jrt_tests.ts` 却用手写字典 `name: "(i64, i64)"` 做断言，锁的不是真实产出，所以门禁全绿。
- **影响面提醒：** 同一原因下，`--unchecked` 反例 `Vec<(u8, u8)>` 推入 `(i64, i64)` 也拦不住（探针 `unchk/u23`，实测 `pass`；同写法的标量 `Vec<u8>` 推入 `i64` 能报 `illtyped`），属同根因的漏拦。

### F3 无标签槽的“现值兜底”按现值推断位宽，深层含参字段留下旧分量标签（`jrt.ts` `coerceAgainstExisting` / `coerceFieldWrite`）

- **现象：** `struct Deep<T> { pair: (T, i64) }`，`d.pair = sm2`（`sm2: (i32, i32)`）后 `d.pair.p0 = 5000000000` 报 `INTEGER_OVERFLOW`，写已定宽 `i64` 报 `illtyped`。F1 修好后此格仍红（已在副本实测）。
- **根因：** 设计卡 §0.4.3 把“泛型结构体字段的深层含参嵌套”列为“不核对”位，但实现并不中立：①`coerceAgainstExisting` 把槽内现值的位宽当成声明位宽（`isInt(old) && old.w !== null → coerce(v, old.w)`），而无标签槽的现值恰恰可能是未经拓宽的窄值；② 元组值整体写进无标签位置时原样保留源 `fieldTys`（如 `["i32","i32"]`），后续写分量按旧标签核对。基线的 `checkScalarWrite` 只核对族（整数 / 浮点 / `bool`），从不核对位宽，所以基线没有这个问题。
- **性质：** “不核对”的位置变成了“按猜测的窄宽度核对”，违背设计卡 FC-12“不得隐式放行 / 不静默改变”的初衷，也违背 `core/01 §1.4` 第 5 条（检查器接受的程序 `jrt` 须能证其运行时形态）。

### 计数口径

- 不符格中，判 `illtyped` 的 4 格（`h04:t_w_typed_write`、`h04:t_g_typed_write`、`h07:t_vec_tuple_typed`、`h07:t_deep_field_typed`）为“检查器接受 ∧ `jrt` 报类型混淆”，按 E23 / fuzz 差分口径属**类型健全性缺陷**，本单引入；其余 13 格为合法程序假故障（`INTEGER_OVERFLOW`），属参考执行错判。
- `metrics.soundness_defects` 按根因计 **3**（F1、F2、F3 各自独立产生 `illtyped`）。
- 主控 E23 / E24 / 新种子 fuzz 为 0/0，是因为语料与 fuzz 生成器没有覆盖泛型别名、`Vec<元组>` 拓宽推入后写分量、深层含参字段整体重赋值这三种形态——门禁覆盖面缺口，返工时请补成语料或矩阵格。

## 6. 次要发现（随返工处理）

- **N1 第二份元组分量名规则：** `jrt.ts` `resolveRecKey` 用 `/^p\d+$/` 把 `.pN` 归一成 `"N"`，与全仓唯一解析函数 `core/ast.ts` `parseTupleFieldIndex`（拒前导零 `p00`）口径不同，等于另立第二套分量名规则。它也顺带改掉了基线元组分量写键名的缺陷（配对 `galias` 基线断言失败即此），这一修复没有在日志与台账里单列。请复用唯一解析函数（或在 `gen.ts` 发射规范键名），并把该基线缺陷与修法写进日志 / 台账。
- **N2 `NON_SCALAR_KINDS` 已无消费者：** 补齐到 15 类后改为 `export`，但 `isNonScalar` 已删、`coerce()` 改为肯定式白名单，全仓没有引用。白名单判定更严、方向正确；这只是死代码，请删除或在日志注明保留理由。

## 7. 修法性质独立判定

| 修复 | 判定 | 依据 / 规则唯一定义处 |
| :--- | :--- | :--- |
| `coerce()` 统一判定（整数槽拒 JS `number`、窄化 / 跨符号拒、同符号拓宽放行、浮点槽复用 `coerceFloatLitForType`、`bool`/`char`/`guard`/可空/元组肯定式分支），删除 `checkScalarWrite` | **根本** | 唯一入口 `Runtime.coerce()`；`checkScalarWrite` 第二套判定已删 |
| 槽位族标签挂在 `Cell.ty` / `Rec.fieldTys`/`elemTy` / `TypeDesc.fieldTypes` | **根本（结构）** | 附着在现有运行期对象上，无平行表（E37 15 项一致） |
| 无标签槽兜底 `coerceAgainstExisting`（按现值推断位宽） | **缺陷，须返工** | 见 F3；应只核对族，或无标签时不核对位宽 |
| `slotTyCode` 别名展开 | **不完整，须返工** | 见 F1；应复用 `resolveTypeFull` |
| `normalizeSlotTy` 元组拼写 | **不完整，须返工** | 见 F2；须认运行时真实拼写，或改由字典 `instanceDicts` 生成标签 |
| `D307` `forStmt` 区间定宽与步进 | **根本** | `gen.ts` `forStmt` 单点；`0..=u8.MAX` 256 轮用例 |
| `D310` 移位右操作数不强转 | **根本** | `core/01 §1.4` 第 1 条“移位量除外”；`binopForType` 单点 |
| `D311` `call()` / `callForType()` 解多层 `Loc` | **根本** | 两处同构循环解引用 |
| `D312` `armTail` → `retValue` 不泄漏外层 `fn.ret` | **根本** | `retValue(e, want)` 由调用方传期望 |
| `resolveRecKey` 元组键名归一 | **补丁** | 见 N1，另立正则，未复用 `parseTupleFieldIndex` |

本单未新增 `// TEMP(`；`patch_census` 增量（`W +1`）性质已核对，见 §2。

## 8. 台账核对

- 实施方对 [`compiler.md`](../ledger/compiler.md) 的改动：`D307`、`D308` 总览行改短状态，详情卡片在“状态轨迹”末尾追加；新增 `D310`～`D312` 总览行与详情卡片——**只追加，合规** ✅。
- 本轮结论为退回返工，`D307`、`D310`、`D311`、`D312` **不追加“已验收”**。
- **验收线新增：** [`D313`](../ledger/compiler.md#d313)（经 `node tools/ledger_seq.ts alloc D 1` 领号）——泛型结构体实例 `Bx<f32>` 的 `T` 字段赋浮点字面量 `b.v = 2.5` 误报 `E0313`“不能定型为 `T`”。merge-base 基线同样报错，本单未改检查器，**基线既有、与本单根因独立、不计入本单**；探针 `x_e0313_generic_field.jn`。

## 9. 结论与返工清单

**结论：退回返工。** 运行期兜底的拒绝面基本合格（29 格 `--unchecked` 反例拦住 28 格、漏拦 1 格与 F2 同根因，3 刀撤回变异全红），但放行面引入 3 个根因的合法程序假报（含 4 格类型健全性缺陷口径的 `illtyped`），不满足“检查器接受的程序 `jrt` 可证其运行时形态”（`core/01 §1.4` 第 5 条）。

返工清单：

1. **F1**：`gen.ts` `slotTyCode()` 与 `structFieldTypeSpec()` 改用 `resolveTypeFull()`（展开泛型别名，含模块限定别名），使 `W<i64>`、`G<i64>`、`units.G<i64>`、`[N]W<i64>` 元素等位置拿到标签。
2. **F2**：让 `normalizeSlotTy` / `dictSlotTy` 认运行时真实产出的元组字典（`tup<…>`，含嵌套；或改由 `TypeDict.instanceDicts` 递归生成 `"(T0, T1)"` 标签）；把 `jrt_tests.ts` 的“`TypeDict.name` 拼写锁”改为对 `rt.dictOfInst("tup", …)` **真实产出**断言，并补 `Vec<(i64, i64)>` / `SlotBuf` / `Bx<(i64, i64)>` 拓宽推入后写分量的正例，以及 `Vec<(u8, u8)>` 推入窄化元组的 `--unchecked` 反例。
3. **F3**：无标签槽不得按现值推断位宽——`coerceAgainstExisting` 只核对族（整数 / 浮点 / `bool` / `char` / 非标量），不核对位宽与符号；元组整体写进无标签位置时，不得把源 `fieldTys` 当作目标声明继续核对（清空，或按实例字典代换出目标标签）。设计卡 §0.4.3 “不核对”清单逐项写明“不核对”的含义是不核对，不是按现值核对。
4. **N1**：`resolveRecKey` 复用 `core/ast.ts` `parseTupleFieldIndex`（或在 `gen.ts` 发射规范键名），把它修掉的基线元组分量写键名缺陷写进日志并领号登记台账。
5. **N2**：删除无消费者的 `NON_SCALAR_KINDS`，或在日志写明保留理由。
6. 把本报告留出探针 `h02`～`h07`、`mod/case.jn:qualified_generic_alias`、`pair` 中的假报形态固化进 `exec_tests.ts` 或 E28 `SL/` 段（精确值断言），并在日志里给出返工后的 `run.sh` 实测（期望 67/67）。

## 需留意事项（告知）

- 新登记 [`D313`](../ledger/compiler.md#d313)：泛型结构体实例 `T` 字段赋浮点字面量误报 `E0313`，检查器基线既有，与本单根因独立，留后续排期。
- 门禁覆盖面提醒：E23 / E24 / 新种子 fuzz 为 0/0，但没有覆盖泛型别名槽、`Vec<元组>` 拓宽推入、深层含参字段整体重赋值三种形态，本轮 4 格类型健全性缺陷全部只靠留出探针发现。
- 实施方报的 `seed_10` 墙钟 −29.6% 未经复核，与第 0 步原型同机实测 +4.6% 方向相反，不宜当作性能结论引用。
- 第 0 步核对补充第 4 条（锁定 `TypeDict.name` 真实拼写）实际未落实：测试用的是手写字典。

## 流程摩擦

- 本轮提示词称用户决策 Q1 “详见 `docs/orchestrator/batches/B-20261128-jrt-slot-family/decisions/T-20261128-jrt-slot-family-tags_Q1.md`”，但验收 worktree 里没有 `decisions/` 目录，无法读到决策原文；按提示词摘要“选 A：继续”执行。
