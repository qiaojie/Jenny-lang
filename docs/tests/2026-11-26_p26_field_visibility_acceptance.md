# P-26 结构体字段可见性落地 —— 独立验收报告

- **任务：** `T-20261117-p26-field-visibility`（批次 `B-20261126-p26-field-visibility`）
- **验收线：** `claude-acceptance`（2026-11-26，编排模式 `ACCEPTING`）
- **验收对象：** `9700a7e6`（核心实现提交 `67b077a4`；相对 merge-base `26794597` 改动 262 个文件，其中 `compiler/src` 18 个文件 +251 / −23 行）
- **依据：** [交接单](../handoff/T-20261117-p26-field-visibility.md)（含 2026-11-26 用户已定两项、第 0 步核对补充 8 项）、[P-26 `v2`](../design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md)、现行 [surface/02 §1 / §1.1](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)、[验收 SOP](../rules/acceptance_sop.md)
- **结论：** **已验收**（附告知项：新登记台账 `D284`，基线既有能力缺口，不计入本单健全性缺陷）

---

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 通过 41/41（含 E16x 语料 5 遍交叉校验，差异 0） |
| `regress --catalog` | 一致 |
| E16 规范语料 | 2288 条：run 2259/2259；gap 25；known 4 |
| E23 参考执行差分 | 健全性缺陷 0（内存）/ 0（类型）；已知缺口 0 |
| E24 差分模糊 | 健全性缺陷 0 / 0 |
| E27 / E29 健全性矩阵 | 异常 0 / 0 |
| E34 能力缺口门禁 | 2372 单元，被接受单元里 capability 跳过 0 |
| E36 typeOf 写入冲突 | 冲突 0 |
| E2 诊断登记 | 139 码 / 28 别名 / 24 panic 名，一致 |
| `patch_census` | 合计 `S 51 / F 21 / T 6 / R 301 / W 107 / K 38 / G 9`（实施日志报基线同值，净变化 0） |
| `impact_scan` | 可比文件 5183 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `941491002`，退出码 0，健全性缺陷 0 / 0，R5b 不可达语句变多 0 |

**实施方数字核对（铁律 7）：** 日志报的 `regress` 41/41、E16 2288 条（run 2259/2259）、E2 139 码、E34 2372 单元、`impact_scan` 零意外，都与主控事实块一致；`patch_census` 净 0 与事实块合计相符；实施期 fuzz 种子 `941491000`、`941491001` 已登记在批次 `fuzz_seeds.json`，主控另跑 `941491002` 结果为 0 / 0。没有发现把未跑项写成实测的情况。

## 2. 撤回变异（验收线自做，每刀单独 `/tmp` 副本；跑 `spec_corpus --only=E0519,E0114,E0118,E0105,E0513` 与本报告留出探针）

| 刀 | 变异内容 | 结果 |
| :-- | :-- | :-- |
| W1 | `canSeeInModule`：`pkg` 一律视为可见（去掉同包比较） | ❌ 变红：`E0519-N2`、`E0519-N13` 缺 `E0519`；探针 `H30`/`H31`/`H32` 缺 `E0519` |
| W2 | `checkConstruct`：省略不可见且无默认值字段时退回报 `E0314`（撤 FV-5(b) 取代分支） | ❌ 变红：`E0519-N24` 缺 `E0519`、多 `E0314`；探针 `H10` 同 |
| W3 | `typeBodyDiffs`：字段可见性比较退回旧式（两侧都写才比） | ❌ 变红：`E0114-N36` 缺 `E0114` |
| W5 | 类型集投影只判第一个候选 | ❌ 变红：`E0519-N39`/`N40`/`N41` 缺 `E0519` |
| W6 | `checkFieldAccess` 的 `Self` 宿主分支不判可见（实施方连带修复 #3） | 语料全绿；仅留出探针 `H35` 变红（`E0519` → `E0348`）。说明见 §6 第 2 条 |
| W4 | `checkPrivateInBlueprint` 去掉 `@builtin` 豁免 | 语料与探针全绿；`library/builtin/arena.jni` 直检多出 5 条 `E0118`（该文件按用户文件直检本来就有 `E0112` 等 41 条诊断）。说明见 §6 第 3 条 |

实施方自报的 11 刀（M1～M11）覆盖读、写、构造 FV-5(a)、模式、`mergePairedAst` 退回 `.jn`、`impl` 特权、类型集、`delegate`、函数字段调用、`E0118`、`VariantField`，与交接单 §3 的 7 刀及第 0 步补充的 2 刀一一对应。验收线另做的 W1/W2/W3/W5 都精准变红，位置和原因与被撤回的逻辑一致。

## 3. 五维留出探针

脚本：[`2026-11-26_p26_field_visibility_probes/run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-26_p26_field_visibility_probes/run_probes.mjs)（每格在 `/tmp` 生成带 `Tapestry.toml`、同包兄弟模块和 `dep` 依赖包的目录单元，对入口跑 `jenny.ts check`，按码集合比对）。

- **待验提交：** 符合 **50 / 50**
- **merge-base 基线：** 符合 14 / 50。14 条正例全部与基线一致（没有新增误拒）；36 条反例在基线上全部漏报（零诊断，或 `H10` 报旧码 `E0314`、`H35` 报 `E0348`、`H52` 只报 `E0214`）

| 维度 | 格 | 覆盖形态 |
| :-- | :-- | :-- |
| 1 本作用域 | H01～H05 | 本模块私有字段读写构造解构零诊断；跨模块函数返回值上读；闭包体内读；`match` 守卫内读；省略不可见字段的单臂 `match` 仍穷尽（11a） |
| 2 成员导入 / 别名 | H06～H11 | `import case.a.{S}` 读；门面 `pub import` 重导出后成员导入的构造与解构（反例）及 `pub`+`pkg` 正例；类型别名作模式头；泛型实例别名 `type BI = a.Box<i64>` 构造时省略无默认私有字段 |
| 3 模块限定 / 嵌套路径 | H12～H25、H51～H53、H55 | 全路径 `case.a.S`；泛型构造 `a.Box<i64> { inner }`；嵌套写 `w.inner.x = 5`（首段私有）与对照；私有字段作方法接收者；数组下标读写；`some(a.S { priv_v })` 与结构体模式嵌套；泛型函数内读；`FieldInit` 简写；`mut s.priv_v` 实参；`own w.priv_h` 移出；泛型调用返回值上读；`heap` 接收者调用私有函数字段及公开对照 |
| 4 同名异源 / 包边界 | H26～H36、H45、H47、H48 | 本地同名 `struct S` 与改名 `struct L` 成对同构（结论一致，各 1 条 `E0519`）；局部绑定与字段同名不误杀；同包异模块 `pkg` 读写、复合赋值、解构全零；跨包 `pkg` 的构造、解构、复合赋值；同包跨模块 `impl` 写 `pkg` 字段；跨模块 `impl` 里 `other: Self` 读、`self` 写、trait `impl` 读、泛型 `impl` 读（FV-7）；类型集两候选均 `pub` 对照 |
| 5 `.jni` / `.jn` 配对 | H37～H43 | `.jni` 写 `pkg y`、`.jn` 省略修饰符，同包下游读 `y` 零诊断（锁 `.jni` 为准）；`.jni` 私有 `y` 跨模块读报错；本模块 `struct invariant` 引用他模块私有字段；`.jni` 无修饰符顶层 `fn` 报 `E0118`；`.jni` `jenny_test` 读本模块私有字段零诊断；记录变体载荷写 `pkg` 报 `E0105`；`.jni` 契约 `requires` 引用他模块私有字段（以 `.jni` 为入口） |

另做的手工核对（未入脚本）：

- `E0118` 分别以 `m.jni`、`m.jn`、下游 `case.jn` 为入口时，每条无修饰符顶层声明都只报一次，行号正确；
- 无清单模式跨文件 `import a` 基线就报 `E0504`，没有可测面，`canSeeInModule` 的“`pkg_id` 为空串不算同包”分支只能靠单测和代码审阅确认；
- 写法限制（不是缺陷）：Jenny 没有 `import a.{S as T}` 成员重命名，`?.` 后面不能接调用（`E0351`），`Self { … }` 不是构造头（`E0105`），相关格已从脚本中删除。

## 4. 范围外的基线既有问题（已登记，不计入本单）

| 新台账 | 摘要 | 基线对照 | 处置 |
| :-- | :-- | :-- | :-- |
| **[`D284`](../ledger/compiler.md#d284)** | `impl` 内 `other: Self` 形参读字段推不出类型，报 `E0348`（与字面量比较时另报 `E0312`）；换成 `other: S` 或读 `self.f` 都零诊断 | merge-base `26794597` 上同一模块的 `impl S { fn a(self, other: Self) -> i64 { return other.pub_v } }` 同样报 `E0348`，非本单引入；与字段可见性根因独立 | 能力缺口（失败关闭，只误拒，没有运行违例），登记开放，不阻塞本单 |

## 5. 修法性质独立判定

| 修复 | 规则唯一定义处 | 判定 |
| :-- | :-- | :-- |
| 字段可见性判定 | `resolve/module_paths.ts` `canSeeInModule` → `decl_check/context.ts` `isFieldVisible` / `checkFieldVisible`；结构体定义模块键记在 `DeclIndex.structModKeys`（与 `structs` 同一处建表） | **根本**。七类站点都调用 `checkFieldVisible`，没有平行表，也没有按语法形状特判。`ModulePaths.canSee` 逐字未改（第 0 步核对 #4），`pub` 先短路、非 `pub` 缺键时判不可见（#5） |
| 读站点（含类型集投影、`Self` 宿主） | `member_access.ts` `checkFieldAccess` | **根本**。先判存在再判可见；`arena` 直访登记仍触发 |
| 写站点 | `check.ts` `AssignStmt` 单趟段循环 | **根本**（E-N2：`lvalueType` 保持纯定型）；连带修复 `heap Alias` 展开同属根本 |
| 构造 FV-5(b) / 模式 11a | `patterns.ts` `checkConstruct` / `checkPattern` | **根本** |
| 函数类型字段调用 | `member_access.ts` `checkMethodOrAssocCall` 结构体分支 | **根本**（`memberVisible` 只管存在，没有混入可见性） |
| `delegate` | `decl_rules.ts` `StructDecl` / `ImplDecl` 的 `DelegateClause` | **根本**（存在性 `E0339` 新增拒绝，`--allow-vnext` `impact_scan` 命中 0） |
| 配对 `struct` `E0114` | `frontend/blueprint_signature.ts` `typeBodyDiffs` | **根本**（在现有唯一比较函数里补成分，口径与用户 2026-11-26 第 1 项一致） |
| `.jni` 无修饰符顶层声明 `E0118` | `verify/syntax_checker.ts` `checkPrivateInBlueprint` | **根本**。规则函数只有一个，三处调用对应三种既有入口（直检 `.jni`、包模式、无包内存单元）。`sema/check.ts` 用“入口是 `.jni` 时交给 `check_file` 报段级坐标”避免重报，属于上报坐标的分工，不是规则特判 |
| 变体载荷 `VariantField` | `syntax/core_decl/index.ts` `parseVariantField` | **根本**（文法真值源同批切换，产生式 141 → 142） |

临时措施：本单没有新增 `TEMP(`；`patch_census` 7 列净变化 0。

## 6. 需留意事项（告知）

1. **新登记台账 `D284`**（基线既有能力缺口，不计入本单 `soundness_defects`）：`impl` 内 `other: Self` 读字段报 `E0348`，详见 §4。
2. **实施方连带修复 #3（`checkFieldAccess` 的 `Self` 宿主分支）没有语料锁定：** W6 撤掉后语料全绿，只有留出探针 `H35` 变红。因为 `D284`，这种写法撤与不撤都会被拒，变化的只是报 `E0519` 还是 `E0348`，不影响接受与拒绝，所以不退回。建议修 `D284` 时同批补 `other: Self` 跨模块读私有字段的反例。
3. **`E0118` 的 `@builtin` 豁免分支在用户代码里不可达：** 用户代码写 `@builtin` 本身就报 `E0112`；内建蓝图走内建加载器。所以 W4 撤掉豁免后语料全绿，只能靠 `impact_scan` 在 `library/builtin/` 上看到“其他诊断变化”。这是覆盖面提醒，不是漏测缺陷。
4. **`.jni` 契约只在以 `.jni` 为入口时检查：** 以配对的 `.jn` 或下游模块为入口时，`.jni` 里 `requires` 引用的字段不做检查。基线上不存在的字段 `E0339` 也是这样，属于按文件入口检查的既有口径，回归和 `impact_scan` 逐文件检查能覆盖。本单 `E0519` 以 `.jni` 为入口时正常报（`H43`）。
5. **`impact_scan` 新增拒绝全部落在只读历史目录** `docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/`（实施日志列 8 条新增拒绝、10 条其他变化），`library/`、`benchmarks/` 都是 0。主控实测预测外变化 0。
6. **`regression_catalog.md` 可能与 `S2.3-3` 并行改动冲突**（派发前核对第 2 条已知），后合入的一方手工合并。

## 7. 流程摩擦

无。

## 8. 收尾

- 台账：`D61`、`D77` 状态轨迹追加“→ **已验收（根本，报告 2026-11-26_p26_field_visibility_acceptance.md）**”，总览改为“已验收”。`D77` ②③ 按用户 2026-11-26 第 1 项沿用现行 `E0114` / `E0115`，核对属实（`mergePairedAst` 对类型体取 `.jni`，`H37` 与语料 `E0519-P8` 锁定）。新增 `D284`；
- 提案：P-26 卷首最新状态行与提案总表该行末尾追加“→ **已验收（报告 2026-11-26_p26_field_visibility_acceptance.md）**”；
- 交接单末尾追加“## 验收结论”。
