# `T-20261112-formal-f1-fix2` 独立验收报告

- **验收方：** claude-acceptance
- **被验收：** `antigravity` 的实现提交 `f20c9ccf`、日志提交 `ea75e7f5`（`formal` 分支）
- **交接单：** [`T-20261112-formal-f1-fix2`](../handoff/T-20261112-formal-f1-fix2.md)
- **结论：** ✅ 通过，带 2 项 Minor 遗留（`N1`、`N2`，都是诊断码与规范不一致）和 1 项流程问题（`P1`）

## 1. 结论

评审 Major-3 的三条空定理都换成了有内容的定理，`T ! E` 已补，对账表已交。交接单五条完成标准实测满足。

两处诊断码与规范不一致（§4），不影响“禁止形态都被拦住”这个结论，只影响“报的是哪个码”。实施方日志为其中一处给的编译器出处查无此码（`P1`）。

## 2. 实测

全部在提交态 `ea75e7f5` 上跑。变异只在 `git archive` 导出副本上做，做完与仓库文件逐字节比对一致。

| 项目 | 结果 |
| :--- | :--- |
| 导出副本从零 `lake build` | 退出码 0，23 个作业，日志 `warning` 行 0 |
| `lake exe jenny_proto` | 退出码 0，`F0 17/17 AND F1 71/71 F2 29/29 F3 74/74 PROBES PASSED` |
| `Predicates` 全量公理审计 | 43 条 `theorem`：1 条不依赖公理，32 条只用 `propext`，4 条用 `propext`、`Quot.sound`，6 条用三条标准公理；无其他公理 |
| 禁用词检索 | `Predicates.lean` 命中 0 |
| 改动范围 `git diff --name-only e3f367ed..HEAD` | 6 个文件，全在 `formal/` 下；`ArenaBrand.lean` 只加 11 行（`result` 分支） |

### 2.1 撤回变异

| 变异 | 结果 | 失败位置 |
| :--- | :--- | :--- |
| `optOuter` 的 `handle` 规则改放行（实施方变异 1a） | 构建失败 | `checkNF_complete_no_forbidden`（1520）、`checkNF_diag_exact`（1645）、`checkNF_some_has_forbidden`（1733）、`f1Probes_ok`（2756） |
| `constructDrop` 改空（实施方变异 2） | 构建失败 | `erased_construct_dropEff_sound` 六个分支（2302～2322） |
| `optOuter` 多拒一种合法形态 `heap? T`（验收线自加） | 构建失败 | `checkNF_some_has_forbidden`（1746） |
| `dropEff` 去掉 `vec` 分支（验收线自加） | 构建失败 | `val_dropEff_sound`（2242） |
| `shared` 载荷检查改放行（验收线自加） | 构建失败 | 1561、1686、2011、2042 |

实施方日志 §4 的变异 1a、2 的失败定理名和行号与我实跑一致。变异 1b 没有重跑。

### 2.2 对账表抽查

对照 `compiler/src/verify/predicates.ts` 抽查了约 40 个被引用的行号（`TypeResult` 八个分支、`TypeRef` 各构造器分支、`paramAnswer`、`shared(atomic)`、`ErrorDecl`、`Vec` 的 `isView`），全部对得上。`D-1`～`D-7` 七项差异的 `predicates.ts` 一侧属实。没有逐格复核 41 × 8 全表，也没有复核 `D-1`、`D-2` 所引 `P-20` 条文。

## 3. 定理是否承载内容

| 项目 | 判定 | 说明 |
| :--- | :--- | :--- |
| 组合矩阵完备性 | **承载** | `ForbiddenAt` 是 96 条归纳规则，不调用 `checkNF` / `cell` / `optOuter`；`checkNF_eq_none_iff_no_forbidden` 是双向等价。多拒、少拒两个方向的变异都被拦住 |
| 擦除点 `DropEff` | **承载** | 运行期值 `DVal` 带真实载荷，`execCarrierDestroy` 不读静态 `dropEff`；有未收费反例 |
| 出口 `DropEff` | **承载** | 六种出口行为不同（移走返回槽、`?` 成功不退块、覆写只析构一槽）；原来的 `[] = []` 定理已删，改成文档边界 |
| `T ! E` | 已补 | 八谓词与 `predicates.ts` 的 `TypeResult` 分支逐行一致 |

修复性质：三项都判**根本**，与实施方自报一致。

## 4. 新发现

### N1（Minor）：`arena(mut)` 套视图的诊断码与规范表不一致

- **规范：** `next/00` §1.7.1 矩阵 `arena(mut)` 行、视图列写 `❌ E0323`。表前说明是“各格只写专码与条件”，所以这格的码就是 `E0323`。
- **模型：** `checkNF .source (.arenaMut .str)` 实跑得 `E0203`；`ForbiddenAt` 的 `view_in_arenaMut` 也写 `E0203`。
- **后果：** `checkNF_diag_exact` 证的是“检查器的码等于 `ForbiddenAt` 的码”，而 `ForbiddenAt` 这一格本身没照规范写。这一格在本次修复前就是 `E0203`。

### N2（Minor）：`heap dyn P?` 的诊断码与规范、编译器不一致

- **规范：** `next/00` §1.7 把 `heap dyn P?` 列在 `E0302_NULLABLE_DYN` 的触发形态里。
- **编译器：** `decl_check.ts` 第 1321～1325 行，内层是 `dyn P?` 时不报 `E0304`，由 `E0302` 报。
- **模型：** `checkNF .source (.heap (.opt .dyn))` 和 `.gc (.opt .dyn)` 实跑都得 `E0304`（外层格先于子项）。

### P1（流程）：一条编译器出处查无此码

实施方日志 §5.2 附记写“`type_wellformed.ts:91` 同样优先报 `E0203_VIEW_ESCAPE`”。该文件第 91 行在 `TypeResult` / `TypeDyn` 分支，整个文件里检索不到 `E0203` 和 `E0323`。附记据此把 `N1` 说成“规范表文字有误”，这个判断没有依据。

### 观察项（不计入结论）

1. `ForbiddenAt` 把两个未裁定的格（`stage4Raw`、`gapAtomicScalar`）也算作禁止形态。
2. 擦除盒和 `gc` / `shared` 载体在持有者离开作用域时，`execValDrop` 返回空；真实载荷的析构只出现在 `execCarrierDestroy`，没有哪种出口会触发它。对 `gc` / `shared` 这是对的（释放点不可追踪）；对独占的 `heap dyn`，持有者退出时就会销毁，模型没有把这两步连起来。结论“收费在构造点”不受影响。
3. `checkNF` 的行为有两处改动：`dyn P?` 报 `E0302`、`alias1` 的实参递归检查。前者与规范一致。
4. `checkNF_nf_complete` 的两个前提（无别名、无参数）没有被用到，它与 `checkNF_complete_no_forbidden` 是同一条定理。

## 5. 需要用户定

- `N1`、`N2` 是否单独派一张小单修（各改 `checkNF` 一处和 `ForbiddenAt` 对应规则），还是先挂着。
- 对账表的七项差异里，`D-2`（弱 `handle` 的 `treeOnly`，编译器仍按载荷归纳）和 `D-4`（`shared(atomic)` 不看载荷就判 `Send`）与主线 `S2.2-0` 有关，建议转给主线。

## 6. 用户处置（2026-11-12）与复核更正

用户决定：差异项转主线（分支 `S2.2`），`N1`、`N2` 派小单。

- **小单：** [`T-20261112-formal-f1-fix3`](../handoff/T-20261112-formal-f1-fix3.md)。
- **转主线前在 `S2.2`（`b156fe2e`）复核七项差异，结果与 §5 的建议不同：**

| 差异 | 在 `S2.2` 上 | 处置 |
| :--- | :--- | :--- |
| `D-1`、`D-2`（`handle(own)` 未拆、弱柄 `treeOnly`） | 已修：`predicates.ts` 第 332、432、464 行已按 `P-20` 拆分 | 不登记。对账用的是 `formal` 分支上的旧编译器 |
| `D-3`（`Vec<str>` 的 `isView`） | `fn f(x: Vec<str>)` 实跑报 `E0203` | 不登记 |
| `D-4`（`shared(atomic)` 不看载荷） | 属实：`--allow-vnext` 下 `shared(atomic) P`（两字段结构）、`shared(atomic) String` 零诊断；默认被 `E0109` 门禁 | 登记为主线台账 `D95`（`S2.2` 提交 `f182e8e9`） |
| `D-5`（具名错误恒 `Send`） | 与 `next/02` §5.1 第 11 行一致 | 不登记 |
| `D-6`、`D-7` | 模型的建模边界 | 不登记 |

§5 里“`D-2` 建议转主线”的说法作废：我当时没有在 `S2.2` 上核对。
