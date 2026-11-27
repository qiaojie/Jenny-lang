# T-20261128-jrt-slot-family-tags 返工复核报告（B2b：`jrt` 槽位写入与返回边界类型族核对）

- **验收线：** `claude-acceptance`（2026-11-28，编排批次 `B-20261128-jrt-slot-family`，返工复核轮）
- **复核对象：** 返工提交 `5abfe692`、`4acdd0d9`（编排对齐后的待验提交 `0c8a3c6c`，相对 merge-base `b05bf27a` 改动 55 个文件；相对上一轮待验 `0f935080` 的源码增量在 `jrt.ts`、`gen.ts`、`exec_tests.ts`、`jrt_tests.ts` 四个文件）；验收 worktree 起点 `712dedad`
- **上一轮报告：** [`2026-11-27_jrt_slot_family_tags_acceptance.md`](./2026-11-27_jrt_slot_family_tags_acceptance.md)（退回返工：F1 / F2 / F3 三个根因 + N1 / N2）
- **留出探针：** [`2026-11-27_jrt_slot_family_tags_acceptance_probes/`](./2026-11-27_jrt_slot_family_tags_acceptance_probes/)（复核轮新增格已追加进同一目录与 `run.sh`）
- **结论：** **已验收**（附告知事项）

---

## 1. 主控实测事实（编排器在导出副本代跑，照录不改）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 42/42（E18 100 passed；E19 tsc 0 错误；E20 107 passed；E23 接受且干净 501 / 接受但未验证 199 / 健全性缺陷 0/0 / 拒绝且 illtyped 324；E24 健全性缺陷 0/0；E37 15 项一致；E41 75 例分歧 0；E16x 2563 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=54 F=22 T=7 R=283(-2) W=113(+1) K=38 G=9`（与上一轮相同，返工未新增补丁指标） |
| `impact_scan` | 可比文件 6071 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `506477004`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

**用户决策 Q1（交接单不在 `origin/develop` 里）：** 选 A“继续”，本轮照常复核。

## 2. 返工条目逐项核对

| 条目 | 返工做法（审阅 `git diff 0f935080 HEAD`） | 复核结论 |
| :--- | :--- | :--- |
| **F1** 泛型别名不展开 | `gen.ts` `slotTyCode()`、`structFieldTypeSpec()`、`coerce()`、`TupleExpr`/`ArrayLitExpr` 的期望类型改用已有的 `resolveTypeFull()` | ✅ 根本。上一轮 `h02`～`h04`、`mod/case.jn:qualified_generic_alias`、配对 `galias` 全部转为 `pass`；新增 `A<T> = G<T>`（别名套别名）、`N<T> = (T, T)?`（可空泛型别名）正反例通过 |
| **F2** 元组字典拼写 `tup<…>` 不认 | `dictSlotTy()` 由 `TypeDict.instanceDicts` 递归生成 `"(T0, T1)"` 标签（含 `T?` 可空包装）；`parseTupleSlotTy()` / `normalizeSlotTy()` 另外认 `tup<…>` / `T?<…>` 拼写；`jrt_tests.ts` 改为对 `rt.dictOfInst("tup", …)` 真实产出断言 | ✅ 根本。`Vec<(i64, i64)>`、`Vec<((i64, u16), i64)>`、`Vec<(i64, i64)?>`、`Vec<i64?>`、`SlotBuf<(i64, i64)>`、泛型函数体 `T = (i64, i64)` 正例全过；对应 `--unchecked` 窄化反例全部 `illtyped`（上一轮漏拦的 `unchk/u23` 已拦住）。两条识别路径冗余，见 §6 |
| **F3** 无标签槽按现值推断位宽 | `coerceAgainstExisting()` 只核对族（整数 / 浮点 / `bool` / `char` / 非标量），不再推位宽与符号；新增 `stripTupleFieldTys()`，元组写进无标签位置或目标分量为 `"_"` 时剥离源分量标签 | ✅ 根本。`h06`、`h07` 深层含参字段整体重赋值后写分量全过；无标签兜底的族级核对由 `jrt_tests.ts` 单元测试锁住（MR3 / MR4 撤回均转红）。F1 / F2 修好后，端到端程序里已难以构造真正无标签的标量位：`v09` 与追加实测的 `Deep<i64>` 的 `d.pair.p0 = true` 都因构造期按实例实参代换出标签而走有标签分支报 `illtyped` |
| **N1** 第二份元组分量名规则 | `resolveRecKey()` 改为复用 `core/ast.ts` `parseTupleFieldIndex`；`gen.ts` `fieldKeyFor()` / `memberTy()` 经 `resolveTypeFull()` 在生成期就发规范键；基线键名缺陷登记为 [`D314`](../ledger/compiler.md#d314) | ✅ 根本（唯一解析函数复用，生成期修正为主、运行时归一为兜底） |
| **N2** `NON_SCALAR_KINDS` 死代码 | 已删除 | ✅ |
| 探针固化 | 留出探针假报形态固化进 `exec_tests.ts`（E20 由 106 增至 107 passed，与主控事实块一致）与 `jrt_tests.ts` | ✅ |

## 3. 留出探针复跑

| 范围 | 格数 | 待验提交 `0c8a3c6c` | 基线 `b05bf27a` |
| :--- | :-: | :--- | :--- |
| 首轮 67 格（五维：本地 / 成员导入 / 模块限定 / 同名异源 / `.jni`+`.jn` 配对，正例 + `--unchecked` 反例） | 67 | **67/67 符合**（上一轮 49/67） | — |
| 复核轮新增 · 正例 `r01_rework_pos.jn`（可空标量 / 可空元组 / 嵌套元组 `Vec`、泛型函数体元组、泛型字段元组、别名套别名、可空泛型别名、`SlotBuf` 元组、无标签同族写） | 9 | 9/9 `pass`（精确值断言） | 9/9 |
| 复核轮新增 · `--unchecked` 反例 `unchk_rework/v01`～`v10`（`Vec<u8?>`、`Vec<(u8, u8)?>`、嵌套元组 `Vec`、`SlotBuf<(u8, u8)>`、别名套别名、可空泛型别名写浮点、泛型函数体元组窄化、泛型字段元组写 `bool`、深层含参字段分量写 `bool`、泛型别名字段写浮点） | 10 | 10/10 `illtyped` | 0/10 |
| **合计（`run.sh`）** | **86** | **86/86 符合** | — |

## 4. 撤回变异（`/tmp` 副本，每刀只动一处，跑 `jrt_tests.ts`、`exec_tests.ts` 与 67 格探针）

| 刀 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| MR1 | `slotTyCode()` 改回 `resolveType()`（撤回 F1） | ✅ 转红：`exec_tests` 失败；探针 7 格不符 |
| MR2a | `dictSlotTy()` 去掉 `tup` + `instanceDicts` 递归分支 | ⚠️ 全绿（`jrt_tests` 100、`exec_tests` 107、探针 67/67）：由 `parseTupleSlotTy` 认 `tup<…>` 拼写兜住 |
| MR2b | `parseTupleSlotTy()` 去掉 `tup<…>` 拼写识别 | ✅ 转红：`jrt_tests` 断言失败（`exec_tests` 与探针由 MR2a 那条路径兜住） |
| MR3 | `coerceAgainstExisting()` 恢复按现值位宽核对（撤回 F3） | ✅ 转红：`jrt_tests`、`exec_tests` 均失败；探针 2 格不符 |
| MR4 | 无标签兜底末尾去掉 `stripTupleFieldTys()` | ✅ 转红：`jrt_tests`“元组进无标签槽须剥离源 fieldTys” |

MR2a 单撤不红不是漏测：F2 有两条互为兜底的识别路径，任一条单独都足以端到端正确。只是冗余，见 §6。

## 5. 修法性质独立判定

| 修复 | 判定 | 规则唯一定义处 |
| :--- | :--- | :--- |
| `coerce()` 统一判定、删除 `checkScalarWrite` | 根本 | `Runtime.coerce()` |
| 槽位族标签（`Cell.ty` / `Rec.fieldTys`/`elemTy` / `TypeDesc.fieldTypes`） | 根本（结构） | 附着在现有运行期对象上，无平行表（E37 15 项一致） |
| F1 泛型别名展开 | 根本 | `gen.ts` `resolveTypeFull()`（既有函数，复用） |
| F2 元组 / 可空字典标签 | 根本（有冗余） | `dictSlotTy()` 结构递归 + `normalizeSlotTy()` 拼写归一 |
| F3 无标签兜底只核对族、剥离旧元组标签 | 根本 | `coerceAgainstExisting()` / `stripTupleFieldTys()` |
| `D307` `forStmt` 区间定宽与步进 | 根本 | `gen.ts` `forStmt` |
| `D310` 移位右操作数不强转 | 根本 | `binopForType`（`core/01 §1.4` 第 1 条移位量除外） |
| `D311` `call()` / `callForType()` 解多层 `Loc` | 根本 | 两处同构解引用循环 |
| `D312` `armTail` → `retValue` 不泄漏外层 `fn.ret` | 根本 | `retValue(e, want)` |
| `D314` 泛型元组别名的分量键名 | 根本 | `gen.ts` `fieldKeyFor()` + `core/ast.ts` `parseTupleFieldIndex` |

本单无 `// TEMP(`；`patch_census` 与上一轮相同（`W +1` 为 `substTypeParams` 的类型结构递归代换，已核对）。

## 6. 次要观察（不阻塞）

- **F2 两条识别路径冗余：** `dictSlotTy()` 按 `instanceDicts` 递归生成标签，`normalizeSlotTy()` 又能直接解析 `tup<…>` / `T?<…>` 拼写；运行时对字典总是先走前者。后者只在被直接传入字典名字符串时才用到。不影响正确性，后续整理时可以只留一条，减少两份拼写口径漂移的风险。
- **“不核对”位的含义已改为真正不核对位宽：** 无标签槽（设计卡 §0.4.3 列出的深层含参字段、未传字典的容器等）现在只做族级核对；同族不同位宽、跨符号写入在这些位置不报。这是返工清单要求的口径（不核对，而不是按猜测的宽度核对），属已知的放行面，不是漏洞。

## 7. 台账核对与收尾

- 实施方返工对 [`compiler.md`](../ledger/compiler.md) 的改动：新增 `D314` 总览行与详情卡片，其余只追加——**合规** ✅；上一轮验收线登记的 `D313` 未被改动。
- 交接单：返工只在末尾追加“## 完成情况汇总（返工）”，前文与上一轮“## 验收结论”未改 ✅。
- **本轮收尾（结论已验收）：** `D307`、`D310`、`D311`、`D312`、`D314` 详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-11-27_jrt_slot_family_tags_acceptance_rework.md）**”，总览行状态更新为“已验收”。
- `D308`：按交接单 §3 第 6 条由第 0 步实测决定，实施方实测零误报、维持开放，本轮不变。
- `D313`（上一轮验收线登记的检查器误拒，基线既有）：**仍开放**，不重复计入。
- 本单无落地提案，无提案状态需收尾。

## 8. 结论

**已验收。** 上一轮三个根因（F1 / F2 / F3）均为根本修复，上一轮留出探针 67/67、复核轮新增 19 格全部符合；返工后撤回变异除冗余路径外均转红；主控门禁 42/42、新种子 fuzz 0/0、`impact_scan` 预测外 0。本单范围内健全性缺陷 0。

## 需留意事项（告知）

- `D313`（泛型结构体实例 `T` 字段赋浮点字面量误报 `E0313`，检查器基线既有）仍开放，留后续排期。
- 返工新登记并已验收 `D314`（泛型元组别名的分量写进 `"p0"` 键而非 `"0"`，基线既有的错值缺陷，本单顺带根治）。
- F2 的元组 / 可空字典标签有两条互为兜底的识别路径（结构递归与拼写解析），单撤其一门禁仍全绿，后续整理可合并为一条。
- 无标签槽（深层含参字段等“不核对”位）现在只做族级核对，同族跨位宽 / 跨符号写入在这些位置不报，属已知放行面。
- 门禁覆盖面：E23 / E24 / fuzz 仍不生成泛型别名槽、`Vec<元组>` 拓宽推入、深层含参字段重赋值这几类形态；本单已把这些形态固化进 `exec_tests.ts`，但差分语料与 fuzz 生成器本身未扩展。

## 流程摩擦

无（本轮提示词仍引用验收 worktree 中不存在的 Q1 决策文件，同一摩擦上一轮已报，不重复上报）。
