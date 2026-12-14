# 验收报告：T-20261125-d247-d248-trait-flow-origin（D247 + D248）第 1 轮

- **验收线**：`claude-acceptance`（2026-11-25，编排批次 `B-20261122-s2-wave1`）
- **验收对象**：`3b64a037`（相对 merge-base `60697b92`，改动 85 个文件）
- **交接单**：[`T-20261125-d247-d248-trait-flow-origin`](../handoff/T-20261125-d247-d248-trait-flow-origin.md)；任务日志：[`docs/log/tasks/T-20261125-d247-d248-trait-flow-origin.md`](../log/tasks/T-20261125-d247-d248-trait-flow-origin.md)
- **留出探针**：[`2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs)（50 格；验收对象 44/50 与期望一致，6 格不一致全在 D248 调用点代换）
- **结论**：**退回返工**（`REWORK`）。本单健全性缺陷 0；有 1 项本单新引入的误拒（R1），另登记 1 条基线既有的类型健全缺陷 `D257`。

## 1. 主控实测事实（编排器代跑，原样采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=51, F=21, T=6, R=282, W=104, K=36, G=9`（与实施方报的起点值相同，7 列都是 `+0`） |
| `impact_scan` | 可比文件 4552 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `20280021`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

## 2. 实施方数字核对（铁律 7）

- `patch_census`、`impact_scan`（新增拒绝 1、其他变化 2、预期外 0）、fuzz 0/0：与主控事实一致。
- `regress`：实施方报 `--full --with-cli` 41/41；主控 `--full` 40/40。差 1 项是 `--with-cli` 多出的 `E16x`，口径不同，不矛盾。
- 复现探针：验收线复跑 [`D236` 留出探针](../design/archive/v0.2-acceptance-probes/2026-11-24_d236_acceptance_probes/run_probes.mjs) `--only=H2`，**10/10** 与期望一致（`H21` 报 `E0202,E0207`，`H26` 报 `E0202,E0203`；`H22`、`H27`～`H29` 结论不变）。与实施方报的一致。
- 日志里有几处文字前后不一致，返工时顺手改（不影响结论）：
  - §11.1 写“在基线 `cd680938` 上跑红”，§1 写的起点是 `5c2ac15b`；
  - §6.1 第 9 条说 `state_reset.ts` 把 `typeAliases` 换成 `declIdx`，“总数保持 14 项”；§11.2 第 4 条说保留了原表，14 → 15。代码是后一种；
  - §6.2(a) 表 `build.ts` 一行还写着“与 `type_names.ts:35` 用 `·` 的名义唯一名天然不相交”，这是第 0 步核对补充 #1 要求改掉的说法（§3.2 已改，这一行没改）。

## 3. 修法性质（逐项独立判定）

| 修复点 | 位置 | 判定 | 依据 |
| :--- | :--- | :--- | :--- |
| `D247-A`：trait 默认方法体按抽象 `Self` 建模 | `borrow_cfg/build.ts` `TraitDecl` 分支 `pushFn` 传 `"Self"` 哨兵，注入 `expandTraitSelfBounds` | **根本** | 和 `decl_check` 用同一个约束展开入口；默认体的 `legalRet` 含 `in:self`、`place:self`，体内 `self.m()` 走 `FlowContract`（core/03 §3.6、§3.7） |
| `D247-A`：约束分派防同名劫持 | `borrow_cfg/types.ts#resolveBoundMethodSig`，`builtinSig` 和 `calleeKey` 共用 | **根本** | 两个入口用同一个解析结果，没有平行表 |
| `D247-B`：静态 `viaDefault` 复用默认体 `FlowImpl` | `ownership_checker.ts#calleeKey` | **根本** | 符合 core/03 §3.6 调用点选用表“未被覆盖的 trait 默认方法”一行；摘要缺失时回退 `FlowContract` |
| `D247-C`：配对 `.jni` / `dep.jni` 里的默认方法体 | `sema/check.ts` `traitDefaultOnly` | **根本**（有口径说明） | 规范没明文规定 `.jni` 能不能写默认体，实施方按失败关闭处理、不改规范，已在日志注明。可以接受 |
| `D248` 视图侧：未归一投影用 `<assoc:…>` 哨兵编码，失败关闭 | `borrow_cfg/types.ts` `ViewScope` / `abstractNameMayBeView`；`ownership_checker.ts` 9 处收口到 `isViewTy` | **根本** | 一处定义，各入口共用；`Self`、类型形参、投影同一口径（第 0 步清扫第 4 项的要求） |
| `D248` 归一侧：调用点代换 + 单源 `resolveAssocChain` | `decl_check/type_utils.ts` `substTypeParamsStatic` / `substSelf` / `replaceProjHead`；`decl_check/decl_index.ts` `resolveAssocBinding`；`decl_check/context.ts` `expandTypeAlias` | **方向是根本，但实现有缺口** | 见 §4.2 R1：代换丢掉投影所属的 trait，配对模块的重复登记没合并，解不出时退化成宿主名义类型 |

新增 `// TEMP` 0 处；`patch_census` 7 列都是 `+0`。

## 4. 五维留出探针（独立构造，实施前没公开）

脚本：`node docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs [<基线根>]`。下表是验收对象与 merge-base 基线副本 `/tmp/jenny_orch_export_NdwKjS` 的对照实测。

### 4.1 D247（20 格）：验收对象 20/20 与期望一致

| 维度 | 探针 | 期望 | 验收对象 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| 1 本地 | `A01` 静态 `viaDefault` `first()`，内层块写外层 | `E0203` | `E0203` | `E0203`（靠回退契约） |
| 1 本地 | `A02` 临时接收者 `first()`（片段里有违例的 `leak`） | `E0203,E0207` | 一致 | 只有 `E0207`（漏 `leak`） |
| 1 本地 | `A03` 默认体带方法级类型形参 `leak<V>` | `E0203` | 一致 | `-`（漏报） |
| 1 本地 | `A04` 默认体经泛型自由函数 `pick(self)` | `E0203` | 一致 | 一致 |
| 1 本地 | `A05` 默认体经 `other: Self` 调另一个默认方法 | `E0203` | 一致 | `-`（漏报） |
| 1 本地正例 | `A06` 安全默认 `tag()` 内层块写外层 | `-` | `-`，jrt 实跑通过 | `E0203`（误拒，已消除） |
| 1 本地正例 | `A07` 默认体只在本语句用 `self.get()` | `-` | 一致 | 一致 |
| 1 本地 | `A08` 类型别名 + 括号接收者 | `E0203` | 一致 | 一致 |
| 1 本地 | `A09` 泛型约束 `T: Tr` 调默认方法 | `E0207` | 一致 | 一致 |
| 2 成员导入 | `A10` / `A11` `import case.dep.{Tr}`，反例 / 正例 | `E0203` / `-` | 一致 | `A11` 误拒 `E0207` |
| 3 模块限定 | `A12` `impl dep.Tr`；`A13` 检查 `dep.jn` 默认体违例 | `E0203` / `E0203` | 一致 | `A13` 漏报 |
| 4 同名 | `A14a` 固有 `first` 覆盖 trait 默认 `first`（正例）；`A14b` 改局部名的对照 | `-` / `E0203` | 一致 | 一致 |
| 4 同名 | `A15a` / `A15b` 泛型 trait 形参叫 `T` 和改名为 `U`（成对同构） | `E0203` / `E0203` | 一致 | 两格都漏报 |
| 5 配对 | `A16` `dep.jni` 默认 `first()`；`A17` 只有 `dep.jni`；`A18` 本模块 `case.jni` | 都是 `E0203` | 一致 | 一致（靠回退契约） |

撤掉回退以后，所有静态 `viaDefault` 反例仍然被拒，说明默认体 `FlowImpl` 推导完整。

### 4.2 D248（30 格）：验收对象 24/30；6 格不一致（下表 5 行），都是误拒或类型混淆

**通过面**：本地（返回、装进结构体、嵌套调用、两层泛型转发、别名、括号、具体投影别名 `type HI = Holder.Item`、默认体 `-> Self.Item`）、成员导入、模块限定（`T: dep.Gt`、`dep.Holder.Item`）、同名（同模块 `struct Item`、局部 `t` 与形参同名、类型形参名遮蔽外层 struct 时报 `E0316`）、依赖配对 `dep.jni/dep.jn`、复合包装 `Bx<T.Item>`。这些格的反例都被拒，正例在基线有 3 格误拒（`B15`、`B17a` 报 `E0345`），现在都消除了。

**不一致的 5 格**：

| 探针 | 形态 | 期望 | 验收对象 | 基线 | 性质 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `B01_proj_nonview_mut_hs_ok` | `HS` 同时实现 `Gt`（`Item = i64`）和 `Gn`（`type Item: NonView`，`= i64`）；`put<T: Gn>(t, mut out: T.Item)` 调用 | `-` | **`E0345`** | `-` | **本单新增误拒** |
| `B26_two_traits_same_assoc_ok` | `Holder` 同时实现 `Gt`、`Gn`，两个 trait 都有 `Item`；`val v: str = via_gt(h)` | `-` | **`E0345`**（“`Holder` 不能进入 `str`”） | `-` | **本单新增误拒** |
| `B24_paired_self_via_gt_named_ok` | 同模块 `case.jni` 和 `case.jn` 各写一份 `impl Gt for Holder { type Item = str … }`；`val v: str = via_gt(h)` | `-` | **`E0345`** | `-` | **本单新增误拒** |
| `B21` / `B25` | 同上配对形态的反例 | `E0207(,E0202)` | 期望码都报了，另外多一个 `E0345` | 漏报 | 期望码正确，多出的是同一处误拒 |
| `B27_two_traits_type_confusion` | 两个 trait 都有 `Item`；`val v: OwnedBuf = via_gt(ob)` 后 `v.peek()` | `E0345` | **`-`（零诊断，run `illtyped`）** | `-`（同样混淆） | 基线既有类型混淆，本单没修全，登记 **`D257`** |

对照格 `B28_one_trait_type_confusion`（只有一个 trait 时同样写法）：验收对象报 `E0345`，基线零诊断，run `illtyped`。也就是说本单修好了单 trait 的情况，有歧义时没修好。

**根因（R1，本单引入，根因清楚，范围局部）**：

1. `decl_check/type_utils.ts` 的 `substTypeParamsStatic` / `substSelf` 通过 `replaceProjHead` 把 `T.Item` 代换成 `Holder.Item` 时，丢掉了投影属于哪个 trait（`T: Gt` 里的 `Gt`）；
2. `decl_check/decl_index.ts` 的 `resolveAssocBinding` 在 `hits.length !== 1` 时返回 `null`。宿主实现了两个带 `Item` 的 trait 时，命中 2 个，形成歧义。同模块配对 `.jni`/`.jn` 时，`buildIndex([file, ...blueprints])` 把同一个 `impl` 登记了两次，也命中 2 个；
3. 解不出的具体投影在 `decl_check` 里按宿主名义类型（`nomName` → `Holder`）参与比较。合法程序因此误报 `E0345`；宿主类型恰好被当成目标类型时（`B27`），就变成类型混淆。

基线不会误拒，是因为它根本不做这一步代换。这是本单新增代码路径上的回归，不属于第 0 步“投影保守判定带来误拒”那一类（那一类说的是视图侧的失败关闭）。`impact_scan` 没发现，是因为全仓语料里没有“同名关联类型 × 两个 trait”或“同模块配对 + 泛型投影返回”的组合。

**健全性判断**：视图侧在这些形态下仍然失败关闭（`B21`、`B25` 的 `E0207` 照报），本单范围内没有新的漏报；`B27` 的类型混淆经基线实测属于既有问题，所以 `soundness_defects` 记 0，另登记 `D257`。

## 5. 撤回变异（`/tmp` 临时副本，每次只改一处，测完已删除）

| 刀 | 撤回位置 | 结果 |
| :--- | :--- | :--- |
| MA | `ownership_checker.ts#calleeKey` 的 `viaDefault` 复用分支（`if (false && ms.ms.viaDefault)`） | 红：`E0207-P25`、`P26` 多报 `E0207`，`E0207-N71` 缺 `E0207` |
| MB | `build.ts` `pushFn` 注入 `Self` 约束（`if (false && traitSelfBounds …)`） | 红：`E0203-N30`、`N31`、`N32` 缺 `E0203`，`E0207-N71` 缺 `E0207,E0202` |
| MC | `type_utils.ts#substTypeParamsStatic` 的投影头代换 | 红：`E0207-P30` 多报 `E0207`，`E0207-P31` 多报 `E0345`（`E0202/E0203/E0207` 共 275 条，273 条通过） |
| MD | `types.ts#abstractNameMayBeView` 投影失败关闭的 `return true` 改成 `false` | 红：13 条反例缺码（`E0203-N38/N39/N43/N44`、`E0207-N67/N68/N70/N71/N72/N75～N78`） |

四个独立判定分支（默认方法 `Self` 绑定、`calleeKey` 复用、投影“可能是视图”判定、调用点代换）都被语料锁住。

## 6. 台账核对

- `docs/ledger/compiler.md` 里 `D247`、`D248` 两行：实施方在状态列末尾追加了“已修（根本…）”，原文保留，属于只追加 ✅；`D254`、`D255`、`D256` 是新增行 ✅。
- 本轮结论是退回返工，**不追加**“已验收”。
- 本轮新增 **`D257`**（Major，类型健全，基线既有）：泛型返回 `T.Item` 时，调用点结果类型在有歧义的情况下退化成宿主类型（`B27`）。来源栏写了本报告和探针名。
- 本单不涉及提案状态。

## 7. 返工项

1. **R1（必须修，本单引入的误拒）**：调用点投影代换要保留投影所属的 trait（取自被调方形参约束，比如 `T: Gt` → 解析 `Holder.Item` 时带 `traitKey = Gt`）；`resolveAssocBinding` 判歧义前，先把同模块配对 `.jni`/`.jn` 重复登记的同一个 `impl` 绑定合并成一个。修完后 `B01`、`B24`、`B26` 应零诊断，`B21`、`B25` 只报期望码。补对应规范语料：两个 trait 同名 `Item` 的正例，同模块配对 + 泛型投影返回的正例和反例。
2. **R2（R1 的锁定，顺带收掉 `D257` 的已知形态）**：`B27`（两个 trait 同名 `Item`，`val v: OwnedBuf = via_gt(ob)`）修完后应报 `E0345`，落成反例语料，`B28` 也落成反例。仍然解不出的具体投影不能退化成宿主名义类型，要失败关闭；这一步如果超出本单承载量，就保留在 `D257` 留后续单，并在日志里说明。
3. **R3（文档）**：改正 §2 列出的三处日志不一致；`decl_index.ts` 里原来 `inherentProviderFor` 的文档注释（“固有 impl 提供者…”）现在错挂在 `resolveAssocBinding` 上面，挪回原处。
4. 返工后复跑本报告的探针脚本，50 格应全部与期望一致；`impact_scan` 预测清单按新增语料更新。

## 流程摩擦

- 交接单“五维探针”第 2 维要求测“成员导入与重命名”（`use pkg.{Item as Alias}`），但现行文法不支持 `import a.b.{X as Y}`（报 `E0105`），也不支持用户 trait 写用户超 trait（`trait B: A` 报 `E0105`）。验收线把第 2 维换成具名成员导入加类型别名，用户超 trait 一格换成带方法级类型形参的默认体。验收 SOP §3 的维度表模板和现行文法不一致。
- 主控事实块里 `regress --full` 是 40/40，实施方日志写的是 `--full --with-cli` 41/41，两边口径不同。验收线按“`E16x` 只在 `--with-cli` 下跑”判断不矛盾，没有重跑。
