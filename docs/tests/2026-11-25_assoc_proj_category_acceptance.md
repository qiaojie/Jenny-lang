# 独立验收报告：T-20261125-assoc-proj-category（D256 + D255 + D254 抽象关联类型投影的类别与约束判定统一）

- **验收线：** `claude-acceptance`（编排批次 `B-20261125-s2-wave1b` 第 1 单，首轮验收）
- **验收对象：** 提交 `0eb19017`（相对 merge-base `858c2d49`，改动 69 个文件；代码提交 `7a17dae8`）
- **待验副本 / 基线副本：** 导出副本 `/tmp/jenny_orch_export_D7Kyyy`；merge-base 只读副本 `/tmp/jenny_orch_export_hHX3dT`
- **日期：** 2026-11-25
- **结论：** **退回返工**（本单引入的健全性回归 1 处 + 本单范围内健全性漏路径 1 处 + 本单引入的误拒 1 处 + 漏测 1 处）

---

## 1. 门禁实测（主控事实块，编排模式下直接采用，未重跑）

| 项目 | 实测 |
| :-- | :-- |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census`（合计行） | `S=51, F=21, T=6, R=282, W=104, K=36, G=9`（与实施日志所报一致，相对起点 7 列 `+0`） |
| `impact_scan` | 可比文件 4626 个；预测清单之外的变化 0 处（预测来源：任务日志 `impact-predict` 代码块） |
| 新种子 `fuzz` | 种子 `20280023`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

实施方所报 `regress` 40/40、`--catalog` 一致、`patch_census` 全 `+0` 与主控实测一致。实施方自报 fuzz 种子 `2026112502` 的数字验收线没有复跑，以主控新种子为准。

门禁全绿，但留出探针查出 2 处健全性问题（§3），都是语料和 fuzz 没覆盖的路径：**泛型容器 / 枚举 / 结构体用具体类型实例化后，字段或载荷类型是具体投影 `C.Item`**。

## 2. 用户裁定 Q1 落地核对

用户 2026-11-25 18:30 选 A（决策单 `docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q1.md`）。逐项核对：

| Q1 内容 | 落地情况 |
| :-- | :-- |
| 抽象投影与类型形参同口径（交接单“用户已定”第 2 条待确认的规范口径） | 已确认。验收线只能追加交接单末尾，不能改“用户已定”一节，所以在本报告和交接单 `## 验收结论` 里补记（见“流程摩擦”） |
| 单级 / 多级投影统一，更新 `E0203-N43.jn` 为无 `NonView` 的多级失败关闭反例，并补多级正例 | 已落地：`E0203-N43` 改为 `trait Inner { type Item }`，仍报 `E0203`；补了正例 `E0203-P14` |
| `d254.jn` 消除 `E0348` 后改报 `E0207` 属于健全拦截 | 已落地：`E0207-N80`（反例）和 `E0207-P35`（正例）。撤回变异 M7 证实 `E0207-N80` 锁住了视图判定 |
| 保留 `Bx<T>` / `T?` 复合包装同源修复 | 已落地：`E0211-N59` / `N60`。撤回变异 M1 证实已锁住 |

## 3. 五维留出探针（`docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/`）

用法：`BASE=<基线副本>/compiler/src/jenny.ts bash docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/run.sh <探针>`。下表“基线 / 本单”两列是 `check --allow-vnext` 的诊断码实测。

| 编号 | 维度 | 构造 | 基线 | 本单 | 规范期望 | 判定 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| H01 | 1 本地 | 泛型结构体字段 `W<T>{ v: T.Item }` 整体复制两次 | OK | `E0211` + `E0515` | `E0211`（K1） | `E0211` 正确；多出的 `E0515` 是 H11 的误拒 |
| H02 | 1 本地 | 元组 `(T.Item, i64)` 复制 | OK | `E0211` | `E0211` | ✅ |
| H04 | 1 本地 | 回归：`T: SignedInt` 类型集界复制（原 `classify` 的类型集分支已删） | OK | OK | 接受（P-23 §2.3 第 7 条） | ✅ 没有回退 |
| H05b | 4 同名 | 模块有 `struct Q` 且 `impl Mk for Q { type Item = i64 }`，泛型 `T.Item` 复制（遮蔽版 `struct T` 被 `E0316` 先拦，属语言既定） | OK | `E0211` | `E0211` | ✅ 没有串成具体类型 |
| H06 | 1 本地 | trait 默认方法体里 `Self.Item` 复制 | OK | `E0211` | `E0211` | ✅ |
| H07 | 1 本地 | `impl<T: Mk> Box2<T>` 方法里 `T.Item` 复制（owner 形参） | OK | `E0211` | `E0211` | ✅ |
| H08 | 1 本地 | 闭包体内对 `T.Item` 二次 `own` | `E0212` | `E0212` + `E0201` | 拒 | ✅ |
| H09 | 1 本地 | `type Item: SharedValue` 复制后各 `own` 一次 | OK | OK | 接受 | ✅ |
| H10 | 1 本地 | 约束别名 `type TC = TrivialCopy + Eq` 下 `[2]T.Item { fill: a }` 再复制 | OK | OK | 接受 | ✅ |
| **H11** | 1 本地 | `struct W<T: Mk> { v: T.Item }`，泛型函数里写 `W { v: x.make() }`（无复制） | OK | **`E0515`** | 接受 | ❌ **本单引入的误拒**（R3） |
| H11b | 1 本地 | 同上，具体实例 `W<C>`，`C.Item = i64` | `E0515` | `E0515` | 接受 | ❌ 基线已有，与 H11 同一行代码（R3） |
| H11c | 1 本地 | 对照：`type Item: Mk` 时同样的构造 | OK | OK | 接受 | ✅ |
| H12 / H12b | 2 成员导入 | `import pb.{Gt}`（无界）/ 约束别名 `type G = Gt + Eq` 包一层，`T.Item` 复制 | OK | `E0211` | `E0211` | ✅ |
| H13 | 2 成员导入 | `import pa.{Gt}`（`Item: TrivialCopy`）+ 别名，复制两次 | OK | OK | 接受 | ✅ |
| H14 | 3 模块限定 | `T: pa.Gt` 复制两次 | OK | OK | 接受 | ✅ |
| H15 | 4 同名异源 | `T: pa.Gt + pb.Gt`（两个同名 trait 都声明 `Item`）复制 | OK | `E0211` | 失败关闭 | ✅ |
| H16 | 3 模块限定 + 4 同名 | `struct Item { s: str }` 与 `struct H<T: pb.Gt> { p: heap T.Item }` | `E0203` | `E0515` | `E0515`（缺 `Boxable`） | ✅（提示文案建议写 `<T.Item: Boxable>`，这个写法在源码里不能用，记为小提醒） |
| H17 | 5 配对 | `.jni` 声明 `bad<T: Mk>`，`.jn` 函数体对 `T.Item` 二次 `own` | OK | `E0201` | `E0201` | ✅ |
| H18 | 5 配对 | `.jni` / `.jn` 配对的 `impl<T: Src> Run<T>` 方法里 `T.It` 调 `next()`，`Item: NonView` | `E0348` | OK | 接受 | ✅ |
| **H19** | 1 本地（具体实例化） | `enum E<T: Mk> { A(T.Item), N }`，`impl Mk for C { type Item = String }`，`main` 里 `sink(own e)` 两次 | OK | **OK** | `E0201` | ❌ **健全性漏报**：`run --unchecked` 报 `violation [READ_MOVED] 槽 e 已移交`（R2） |
| H22 | 1 本地（具体实例化） | 结构体版：`W<C>`，`C.Item = Vec<i64>`，`sink(own w)` 两次 | `E0515` | `E0515` | `E0201` | ❌ 被 R3 的 `E0515` 挡住；`run --unchecked` 报 `[READ_MOVED] 槽 w 已移交`，同 R2 |
| **H21** | 1 本地（具体实例化） | `C.Item = str`，`var v: Vec<E<C>> = Vec.new()` | **`E0203`** | **OK** | `E0203`（core/03 §1.3 视图元素容器） | ❌ **本单引入的回归**（R1） |
| **H23b** | 1 本地（具体实例化） | H21 加上从局部 `C` 取 `str` 放进 `Vec<E<C>>` 返回，调用方读 | **`E0203`** | **OK** | `E0203` | ❌ **本单引入的健全性回归**：`check` 通过，**带检查的 `run --fn main` 报 `violation [UAF] 字符串缓冲（分配于 :12:18）已释放`**（R1） |
| H24 / H24b | 4 同名 | 本模块两个 trait `A` / `B` 都声明 `Item`（`A.Item: Boxable`），`struct H<T: A + B> { p: heap T.Item }`，两种约束顺序 | OK | `E0515` | 失败关闭 | ✅ 行为正确，但撤回变异 M4 显示语料没锁住（R4） |

## 4. 撤回变异（临时副本 `/tmp/acc_mut_assoc`，每次只改一处，跑全量 `spec_corpus`，已删除）

| 刀 | 撤回点 | 结果 |
| :-- | :-- | :-- |
| M1 | `ownership_checker.ts#classify` 不再传 `viewScope()` | 击杀：2017/2044，27 条红（`E0201-N53`～`N55`、`E0211-N54`～`N62` 等） |
| M2 | `borrow_cfg/types.ts#abstractCoreBounds` 投影分支直接 `return null`（`storageClass` 投影分支） | 击杀：2031/2044，13 条红 |
| M3 | `predicates.ts#isParam` 退回旧的单段判断（谓词投影分支） | 击杀：2036/2044，8 条红（`E0203-P15`/`P16`、`E0352-N15`、`E0515-N54`/`N55`/`N57`/`P38`、`E0515-N43`） |
| **M4** | `bound_alias.ts#resolveAssocProjBounds` 把歧义失败关闭 `hits.length !== 1` 改成只在 0 命中时失败（共用入口，decl_check 侧） | **存活：2044/2044 全绿**。H24 / H24b 在变异版上从 `E0515` 变成零诊断，说明这条分支会影响结果，但语料没有锁住 → **漏测（R4）** |
| M5 | `borrow_cfg/types.ts#resolveCoreAssocBounds` 同样的歧义判断（借用层） | 击杀：1 条红（`E0211-N61`） |
| M6 | `call_sig.ts` 接收者只认单段形参（`call_sig` 投影约束展开） | 击杀：2038/2044，6 条红（`E0207-N80`/`P35`、`E0211-N56`/`P14`、`E0339-P45`、`E0515-P38`） |
| M7 | `abstractNameMayBeView` 的 `ViewScope` 分支对投影恒返回 `false` | 击杀：2029/2044，15 条红（`E0203-N38`/`N39`/`N43`/`N44`、`E0207-N67`～`N80`） |
| 定位刀 | `abstractNameMayBeView` 集合作用域分支 `scope.size === 0` 时，对投影恢复失败关闭 | H23b 恢复报 `E0203`；同时 `E0203-P15`、`E0207-P35`、`E0515-N57` 多报 `E0203`。说明 R1 的根因就在这里，修复时要区分抽象根和具体根，不能整体退回 |

交接单要求的四处分支（共用入口、`storageClass` 投影分支、谓词投影分支、`call_sig` 投影约束展开）都已各切一刀。共用入口里的歧义失败关闭分支（M4）存活。

## 5. 修法性质独立判定

| 改动 | 实施方自报 | 验收线判定 | 依据 |
| :-- | :-- | :-- | :-- |
| `bound_alias.ts#resolveAssocProjBounds` / `resolveAbstractTypeBounds`（唯一入口） | 根本 | **根本** | 单级 / 多级逐跳同一个循环，`predicates` 与 `decl_check` 共用；歧义失败关闭本身正确，但没有语料锁住（R4） |
| `predicates.ts` 的 `abstractParamBounds` / `resolveConcreteAssoc` | 根本 | **根本** | 8 个谓词和 `classifyStorage` / `boxableType` / blame 统一入口，M3 击杀 |
| `decl_check/bounds.ts`、`call_sig` / `member_access` / `operators` / `check` / `unprovable` 共用 `abstractBoundsOf` | 根本 | **根本，但有遗漏的入口** | `check.ts` 结构体字面量的约束检查（约 1326 行）仍用 `fDecl.type.path[0]` 把字段类型 `T.Item` 当成 `T` 查约束，没接入共用入口（R3）。这正是交接单第 0 步第 4 条要求清点的“按类型判定约束的入口”，第 0 步入口表里没有列出 |
| `borrow_cfg/types.ts#storageClass` + `classify` 委托 | 根本 | **方向是根本解决，但覆盖不全** | 只覆盖了根是作用域内形参的投影。泛型类型具体实例化后，`subst` 产生的具体投影 `<assoc:C.Item>` 既不归一也不失败关闭，仍落到末尾默认的 `trivial`（R2）。实施方为了避免 `E0345-N320` 双报，特意把 `abstractCoreBounds` 限定为 `scope.allTypeParams.has(proj.root)`（任务日志 §7 注），这就把具体投影留在了 D256 的原始漏洞路径上 |
| `abstractNameMayBeView` 集合作用域分支改写 | 根本（防双报） | **引入了回归** | 基线在 `EMPTY_PARAMS` 下对任何未归一投影都失败关闭（判为可能是视图）。改写后，空集合直接返回 `false`，具体投影 `<assoc:C.Item>`（`C.Item = str`）不再被 `checkViewContainer` 拦截（R1）。本意只是把“抽象根投影”交给 `decl_check` 报 `E0515`，实际把“具体根投影”也一起放行了 |
| `TEMP(` 新增 | 0 | 0 | 与 `patch_census` 全 `+0` 一致 |

## 6. 台账核对

- `docs/ledger/compiler.md` 里 `D254` / `D255` / `D256` 三行：逐行比对确认，原文保留，只在状态列末尾追加了“→ 2026-11-25（`agy-code`，提交 `7a17dae8`）…🔎 自检通过，待独立验收”。**符合只追加**。
- 结论是退回返工，所以**不追加“已验收”**。
- R1～R4 都在本单范围内（D256 / D255 同根：投影在类别或约束入口被截断或落到默认值），作为返工条目处理，不另开台账。

## 7. 健全性缺陷与返工清单

`soundness_defects = 2`（R1 是本单引入；R2 属本单范围：D256 的“`storageClass` 对投影落到默认 `trivial`”，交接单第 0 步第 6 条和编码第 3 条明确要求“已知为具体类型时，投影先归一，再按具体类型判定”）。

1. **R1（健全性回归，本单引入）：** `borrow_cfg/types.ts#abstractNameMayBeView` 的集合作用域分支（`checkViewContainer` / `drop` 自检传入的 `EMPTY_PARAMS`）对具体根投影 `<assoc:C.Item>` 返回 `false`。结果是 `Vec<E<C>>`（`C.Item = str`）不再报 `E0203`，H23b 带检查运行报 `[UAF]`。修法要求：只对“根是当前函数类型形参的抽象投影”交给 `decl_check`（可以让 `checkViewContainer` 拿到函数的 `allTypeParams` 来区分）；具体根投影要么先归一再判，要么失败关闭。H21 / H23b 落成反例语料（`mode: run`）。
2. **R2（健全性漏报，本单范围）：** 泛型枚举 / 结构体具体实例化后（`E<C>`、`W<C>`，`C.Item = String` / `Vec<i64>`），`storageClass` 里 `subst` 产生的具体投影 `<assoc:C.Item>` 没有归一，落到默认 `trivial`。二次 `own` 漏报 `E0201`，H19 运行报 `[READ_MOVED]`。修法要求：借用层对具体投影先按 `impl` 绑定归一（next/01 §1.1 第 3 条），归一不了时失败关闭为 `unique`。`E0345-N320` 这类已经报 `E0345` 的歧义投影，是否接受叠报 `E0211`，请在日志里说明取舍。H19 与 H22 的二次 `own` 变体落成反例语料，再补一个 `C.Item = i64` 时可复制的近邻正例。如果修法需要给 `BcModule` 增加 `impl` 关联类型绑定表，在日志里说明，并确认这不属于交接单“需要停下来问”里说的改公共类型表示或摘要格式。
3. **R3（误拒，本单引入）：** `decl_check/check.ts` 结构体字面量约束检查用 `fDecl.type.path[0]` 取字段类型的形参名，把投影字段 `T.Item` 当成 `T`，用值类型去对照 `T` 的约束。H11（泛型）是本单新增的误拒（基线靠 `satisfiesTrait` 的 fail-open 放行）；H11b（具体实例，基线已误拒）同一行代码。修法要求：只对裸形参字段（`path.length === 1`）做这项检查，投影字段不推导、也不检查 `T` 的约束；H11 / H11b 落成正例语料（带 `main`，jrt 实跑），H01 的 `E0211` 仍保留。
4. **R4（漏测）：** `bound_alias.ts#resolveAssocProjBounds` 的歧义失败关闭（`hits.length !== 1`）没有语料锁住（M4 存活）。补 H24 / H24b 形态的反例语料（同模块两个 trait 都声明 `Item`，`heap T.Item` 报 `E0515`），并复跑 M4 确认变红。

返工后，R1～R3 的探针（H11、H11b、H19、H21、H22、H23b）按上面的期望复核，并对 R1、R2 的新分支各补一刀撤回变异。

## 8. 小提醒（不阻塞）

- H16 的 `E0515` 修复建议写“补写 `<T.Item: Boxable>`”，这个写法在源码里不能用。建议提示改成“在关联类型声明上补约束（`type Item: Boxable`）”。这是诊断文案问题，可以随返工一并改，也可以不改。

## 流程摩擦

1. 交接单“用户已定”第 2 条写着“确认结果由验收线补记在本节”，但编排模式只允许验收线**追加交接单末尾的结论**，不能改“用户已定”一节。处理：Q1 的确认结果补记在本报告 §2 和交接单 `## 验收结论` 里，“用户已定”原文不动。
2. 主控事实块的门禁（`regress --full`、`impact_scan`、新种子 fuzz）全绿，`impact_scan` 预测外变化为 0，但没能发现 R1 这处健全性回归：全仓语料里没有“具体实例化的泛型容器，载荷是视图投影”的样本。处理：靠留出探针发现，并在返工条目里要求补语料。这不是规则冲突，作为门禁覆盖面的提醒上报。
