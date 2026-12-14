# 返工复核报告：T-20261125-assoc-proj-category（D256 + D255 + D254，第 2 轮）

- **验收线：** `claude-acceptance`（编排批次 `B-20261125-s2-wave1b` 第 1 单，返工复核）
- **验收对象：** 提交 `eb8423b1`（相对 merge-base `858c2d49`，改动 142 个文件；返工代码提交 `9e17fdc5`、语料注释清理 `03836a09`）
- **上一轮：** [`2026-11-25_assoc_proj_category_acceptance.md`](./2026-11-25_assoc_proj_category_acceptance.md)（首轮退回，返工条目 R1～R4）
- **待验副本 / 基线副本：** `/tmp/jenny_orch_export_SwAzmN` / `/tmp/jenny_orch_export_IN0JJL`（merge-base，只读）
- **日期：** 2026-11-25
- **结论：** **待用户裁定**。R1～R4 都已根本修好，本单健全性缺陷清零（`soundness_defects = 0`）。但新查出 1 处本单引入的保守误拒（§4），交接单“需要停下来问”第 2 条明确要求这类情况停下来问，而且本轮已是第 2 轮，不能再开自动返工。

---

## 1. 门禁实测（主控事实块，编排模式下直接采用，未重跑）

| 项目 | 实测 |
| :-- | :-- |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census`（合计行） | `S=51, F=21, T=6, R=289 (+7), W=106 (+2), K=36, G=9` |
| `impact_scan` | 可比文件 4625 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `20280024`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |

实施方所报 `patch_census` 增量与主控实测一致（`R+7`、`W+2`、`T+0`）。核对 `W+2`：是 `borrow_cfg/types.ts` 新增的 `coreTypeBucket` / `serCoreType` 两个按 `CoreType.kind` 分派的辅助 `switch`，属结构化辅助函数，不是按语法形状打的特判。`R+7` 是注释里的 `R1`/`R2`/`R3` 标签被统计正则命中，属实。`E0345-N320` 的期望从 `E0345` 改成 `E0345, E0211`：首轮 R2 条目要求实施方说明是否接受叠报，实施方在日志 §9.1 交代了“无法归一的歧义具体投影失败关闭为 `unique`”。这个取舍是健全方向，验收线接受。

## 2. 首轮返工条目复核

| 条目 | 返工修法 | 复核实测 | 判定 |
| :-- | :-- | :-- | :-- |
| R1（`Vec<E<C>>` 视图容器回归，H21 / H23b） | `ViewScope.concreteOnly` + `ownership_checker.concreteViewScope()`；集合作用域里未归一投影一律失败关闭；`isView` / `subst` 先按 `impl` 绑定归一具体根投影，归一不了判为可能视图 | H21、H23b 恢复报 `E0203`，H23b 带检查 `run` 被拒，不再 `[UAF]`；新探针 R09（`heap W<C>`，`C.Item = str`）报 `E0203`，R11（跨包 `Vec<pa.E<pa.C>>`）报 `E0203` | ✅ 根本 |
| R2（具体实例化 `E<C>` / `W<C>` 存储类漏报，H19 / H22） | `BcModule.assocBindings` + `resolveConcreteCoreAssoc`，在 `subst` / `storageClass` / `isView` / `containsGuard` 统一使用；归一不了失败关闭为 `unique` | H19、H22 报 `E0201`；新探针 R02（泛型 impl `Wrap<String>`）、R04（多级具体投影 `O.It.Item = String`）、R06（宿主实现两个 trait、取 `String` 那个）报 `E0201`，`--unchecked` 运行均是 `[READ_MOVED]`，说明拦得对；R03（`Wrap<i64>` 可复制）零诊断且 jrt `pass` | ✅ 根本（另见 §4 精度问题） |
| R3（结构体字面量把 `T.Item` 字段当成 `T` 查约束，H11 / H11b） | `check.ts` 只对裸形参字段（单段、无实参）查形参约束 | H11、H11b 零诊断，H11b jrt `pass`；H01 只剩 `E0211`；新探针 R05（`W<C>` 字段塞 `String`、`C.Item = i64`）仍报 `E0345`，说明字段类型检查没有放松 | ✅ 根本 |
| R4（共用入口歧义失败关闭漏测） | 补 `E0515-N58` / `N59` | 撤回变异 M4 由实施方报告 2/2 击杀；本轮未重复这一刀，以语料存在、H24 / H24b 报 `E0515` 为准 | ✅ |
| 诊断文案提醒（H16） | `autoMarkerFailMsg` 对投影改为建议 `type Item: Boxable` | H16 仍报 `E0515`，文案已不再建议非法写法 | ✅ |

首轮 26 个留出探针在本轮复跑，全部符合期望（含 H04 类型集界回归、H08 闭包、H12～H18 成员导入 / 模块限定 / 跨包同名 / 配对 `.jni` 五维）。

## 3. 本轮新增五维留出探针（追加进 `docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/`，编号 R01～R13）

| 编号 | 维度 | 构造 | 基线 | 本单 | 规范期望 | 判定 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| R01 | 1 本地 | 疑点排查：裸形参上的 blanket impl `impl<V: Foo> Mk for V` 会不会把抽象投影错误归一 | `E0516` | `E0516` | 这种 impl 目标本身被拒 | ✅ 疑点不成立 |
| R02 | 1 本地 | 泛型 impl `impl<U> Mk for Wrap<U> { type Item = U }`，`E<Wrap<String>>` 二次 `own` | OK | `E0201` | `E0201` | ✅ |
| R03 | 1 本地 | 同上，`E<Wrap<i64>>` 复制两次，`main` 返回载荷 | OK | OK（jrt `pass`） | 接受 | ✅ |
| R04 | 1 本地 | 多级具体投影 `enum E<T: Outer> { A(T.It.Item) }`，`O.It = I`，`I.Item = String`，二次 `own` | OK | `E0201` | `E0201` | ✅ |
| R05 | 1 本地 | R3 反向检查：`W<C>`（`C.Item = i64`）字段塞 `String` | `E0345` + `E0515` | `E0345` | `E0345` | ✅ 没有放松类型检查 |
| R06 | 4 同名 | 宿主 `C` 同时实现 `A`（`Item = i64`）和 `B`（`Item = String`），`enum E<T: B>`，`E<C>` 二次 `own` | OK | `E0201` | `E0201` | ✅ 健全 |
| **R07** | 4 同名 | 同 R06，但 `A.Item = String`、`B.Item = i64`，`E<C>` 复制一次 | OK | **`E0211`** | 接受（next/01 §1.1 第 3 条：按 `T` 的约束 `B` 取唯一 `impl B for C`，归一为 `i64`） | ❌ **保守误拒**（§4） |
| R07b | 对照 | 宿主只实现 `B`（`Item = i64`），同样复制 | OK | OK | 接受 | ✅ |
| R07c | 对照 | 泛型 `fn dup<U: B>`，`B.Item: TrivialCopy`，复制 `E<U>` | OK | OK | 接受 | ✅ |
| **R07d** | 4 同名 | 泛型 `fn dup<U: A + B>`（`A.Item` 无约束，`B.Item: TrivialCopy`），复制 `E<U>`（`enum E<T: B>`） | OK | **`E0211`** | 接受（`E` 的字段 `T.Item` 声明时就确定是 `B.Item`） | ❌ **保守误拒**（§4，首轮代码同样如此，首轮漏查） |
| R08 | 1 本地 | 泛型调用方 `E<U>` 经函数返回后复制 | OK | `E0211` | `E0211` | ✅ |
| R09 | 1 本地 | `heap W<C>`，`C.Item = str` | `E0203` | `E0203` | `E0203` | ✅ |
| R10 | 2 + 3 + 4 跨包同名 | `pa` 定义 `Mk` / `E` / `C`（`String`），`pb` 定义同名 `C` 并 `impl pa.Mk`（`i64`）；`pa.E<pa.C>` 二次 `own`，`pa.E<pb.C>` 复制 | OK | 只在 `pa.C` 处报 `E0201`，`pb.C` 复制零诊断 | 同左 | ✅ 不串台 |
| R11 | 3 模块限定 | 跨包 `Vec<pa.E<pa.C>>`，`pa.C.Item = str` | `E0203` | `E0203` | `E0203` | ✅ |
| R12 | 5 配对 | 同模块 `.jni` / `.jn` 都写 `impl Mk for C { type Item = String }`，二次 `own` | OK | `E0201` | `E0201` | ✅ |
| R13 | 5 配对 | 同上，`Item = i64`，复制两次 | OK | OK | 接受 | ✅ 配对重复登记没有被误判为歧义 |

## 4. 新发现：泛型类型字段上的投影丢了所属 trait，宿主或形参有两个同名关联类型时误拒（R07 / R07d）

- **现象：** `enum E<T: B> { P(T.Item), N }`。字段 `T.Item` 声明时，`T` 只受 `B` 约束，规范上就是 `B.Item`。但只要把 `E` 实例化成“同时实现 `A` 和 `B`、两者都声明 `Item`”的宿主（R07：具体类型 `C`），或这样约束的形参（R07d：`U: A + B`），复制 `E<…>` 就报 `E0211_IMPLICIT_MOVE_FORBIDDEN`。哪怕 `B.Item` 是 `i64` 或标了 `TrivialCopy`，结论也一样。
- **规范依据：** next/01 §1.1 第 3 条：“当 `T` 已知为具体类型 `ConcreteT` 且存在唯一匹配 `ConcreteT` 的 `impl Trait` 实体……将 `ConcreteT.Name` 自动归一”。这里的 `Trait` 是 `T` 的约束 `B`，不是宿主实现的全部 trait。所以 R07、R07d 都应接受。
- **根因：** 借用层 `borrow_cfg/build.ts` 生成的结构体 / 枚举字段投影没有带上声明处所属的 trait（`projTrait` 只在 `decl_check/type_utils.ts` 调用点代换时才补）。`borrow_cfg/types.ts#subst` 把 `T` 代换成宿主或调用方形参后，`resolveConcreteCoreAssoc`（具体根）或 `resolveCoreAssocBounds`（抽象根）在宿主的全部 trait 里查 `Item`，命中 2 个，按设计失败关闭成 `unique`。
- **是否本单引入：** 是。基线在这两处都是零诊断，但那是靠“投影落到默认 `trivial`”这条不健全路径碰巧放行的（同一路径对 R06 的 `String` 版本运行时报 `[READ_MOVED]`）。R07d 的抽象版在首轮提交 `0eb19017` 上就已存在，首轮验收没测到；R07 的具体版是本轮 R2 失败关闭带出来的。
- **健全性：** 不是健全性缺陷。方向是多拒，不会放过错误程序；R06 证明同形态的 `String` 版本被正确拦住。
- **影响面：** 只在“宿主或形参同时满足两个都声明同名关联类型的 trait，再经泛型类型字段间接使用”时出现。全仓 4625 个可比文件里没有这种写法（`impact_scan` 预测外变化 0）。用户可以绕开：给关联类型换名，或不让宿主同时实现两个同名关联类型的 trait。
- **为什么不再自动返工：** 交接单“需要停下来问”第 2 条“投影的保守判定带来规范本该接受的程序被拒”；验收 SOP §5 第 4 条最多 1 轮自动小返工，本轮已是第 2 轮。

## 5. 撤回变异（临时副本 `/tmp/acc_mut_rw`，每次只改一处或一组，跑全量 `spec_corpus` 加探针，已删除）

| 刀 | 撤回点 | 结果 |
| :-- | :-- | :-- |
| MR1a | `abstractNameMayBeView` 集合作用域对未归一投影失败关闭（改成返回 `false`） | 存活（2053/2053）。`isView` 的具体根分支先于它处理，属第二道防线 |
| MR1b | `isView` 具体根分支：归一失败不再判为视图（改成返回 `false`） | 存活。R11 仍报 `E0203`，因为 `subst` 已经先归一 |
| MR-subst | 只删 `subst` 里的具体投影归一 | 存活。R03（泛型 impl 正例）误报 `E0211`，方向是多拒；语料没有泛型 impl 宿主的正例 |
| MR1 组合 | `subst` 归一 + `isView` 具体根分支一起撤 | **击杀**：`E0203-N45`、`E0203-N46` 缺 `E0203`；R11 变零诊断 |
| MR2a | `storageClass` 具体根归一失败时返回 `trivial` | **击杀**：`E0345-N320` 缺 `E0211` |
| MR2 组合 a | `subst` 归一 + `storageClass` 归一一起撤 | **击杀**：`E0211-P15` 多报 `E0211`；R03、R13 误报 |
| MR2 组合 b | `subst` 归一撤 + `storageClass` 失败关闭改 `trivial` | **击杀**：`E0345-N320` |
| MR-ambig | `resolveConcreteCoreAssoc` 的 `resolved.length !== 1` 改为只在 0 命中时失败 | **击杀**：`E0345-N320`；R06 变零诊断（证明这条分支守着健全性） |
| MR3 | `check.ts` 结构体字面量约束检查撤回“只查裸形参字段” | **击杀**：`E0201-N57`、`E0211-P15`、`E0515-P39`、`E0515-P40` 多报 `E0515` |
| MR-dedup | `resolveConcreteCoreAssoc` 去掉配对 `.jni` / `.jn` 去重 | 存活；R12、R13 结论不变（上游已经只登记一次），这条分支当前不影响结果 |

结论：健全方向的每条失败关闭分支（R1、R2、具体投影歧义）都至少被一刀锁住。`subst` 与 `storageClass` / `isView` 两层归一是冗余防线，单层撤回语料不变红，两层一起撤会精准变红。语料缺一个“泛型 impl 宿主”的正例（R03 形态）来单独锁住 `subst` 归一，属小提醒，不阻塞。

## 6. 修法性质（本轮增量）

| 改动 | 实施方自报 | 验收线判定 |
| :-- | :-- | :-- |
| `ViewScope.concreteOnly` / `concreteViewScope()` | 根本 | **根本**：按投影根是否为当前函数类型形参区分，不按语法形状特判 |
| `BcModule.assocBindings` + `resolveConcreteCoreAssoc` | 根本 | **根本**：next/01 §1.1 第 3 条的归一在借用层有了唯一入口。`assocBindings` 是借用检查内部 IR 的只读映射，与 `methodSigs` / `assocBounds` 同构，不是公共类型表示或摘要格式，不新增模块级可变状态（主控 `regress` 的 `E37` 已覆盖）。精度缺口见 §4 |
| `check.ts` 结构体字面量只查裸形参字段 | 根本 | **根本** |
| `E0345-N320` 期望改为 `E0345, E0211` | 健全取舍 | 接受 |
| `TEMP(` 新增 | 0 | 0 |

## 7. 台账核对

- `docs/ledger/compiler.md` 的 `D254` / `D255` / `D256` 三行：逐行比对，基线原文完整保留，只在状态列末尾追加了两段 `agy-code` 记录（首轮 `7a17dae8`、返工轮）。**符合只追加**。
- 结论是待用户裁定，本轮**不追加“已验收”**，也不新增台账条目：§4 是本单引入的问题，不属于“非本单引入、登记放行”的情况。用户若选方案 A，由收尾验收按裁定新增条目（当前最大号 `D258`，届时取当时最大号 +1）并追加“已验收”。

## 8. 请用户裁定

- **A（推荐）按现状收尾：** 把 R07 / R07d 登记为新的台账条目（Minor，误拒，失败关闭方向）留后续单处理，本单按“已验收（根本）”收尾。优点：本单三条缺陷（含 Major 健全性 D256）都已根本修好且健全性清零，误拒只出现在很少见的“两个 trait 同名关联类型 + 泛型类型字段”写法里，全仓没有这种写法，而且有绕开办法。代价：这种写法暂时会被多拒。
- **B 授权再返工一轮：** 让借用层生成字段投影时带上声明处所属的 trait（与 `decl_check` 调用点代换已有的 `projTrait` 同口径），把 R07 / R07d 落成正例语料、R06 保持反例。优点：本单一次做干净。代价：超出 SOP 允许的 1 轮自动返工，要改 `borrow_cfg/build.ts` 的投影编码，批次后续单要等。
- **C 暂停：** 本单挂起，等批次其他单推进后再定。

## 流程摩擦

1. 交接单“需要停下来问”第 2 条要求保守误拒时停下来问，验收 SOP §5 第 4 条又限定最多 1 轮自动返工。本轮发现的是非健全性的误拒，SOP 的结论映射只为健全性缺陷写了“第 2 轮熔断”（`SOUNDNESS_REDLINE` / `REWORK_LIMIT`），对“第 2 轮出现非健全性的本单误拒”没有明确去向。处理：按交接单条文给 `NEED_HUMAN`，`gate_type` 取 `REWORK_LIMIT`（自动返工额度已用完、剩下的是非健全性误拒，需要用户决定收尾还是再返工）。
