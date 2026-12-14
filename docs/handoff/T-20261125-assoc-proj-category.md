# T-20261125-assoc-proj-category：修复 D256 + D255 + D254——抽象关联类型投影的类别与约束判定统一

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261125-s2-wave1b` 第 1 单，无依赖。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261125-assoc-proj-category`，起点含 `D247` + `D248` 修复。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **规范变更级别：** 不改规范。按现行 next/01 §1.1（关联类型声明与约束、点号投影）、§4.1“抽象形参判定层级”、core/02 §1（K1）与 surface/02 §7 第 5 条修编译器。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。三条缺陷涉及类型类别判定的多个入口（`ownership_checker`、`borrow_cfg/types`、`predicates`、`decl_check/call_sig`），按实施 SOP §4.2 交设计卡。
- **落地的提案：** 无。

## 背景

三条都是 `D247` + `D248` 第 0 步查出、根因与那一单不同的既有缺陷，用户 2026-11-25 定另开一单处理。2026-11-25 在 `develop` @ `e433041b` 上复现，见[复现探针](../design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md)。

共同点：**抽象关联类型投影**（`T.Item`、`Self.Item`、多级 `T.It.Item`）在各个类别判定入口没有像类型形参那样按约束判定，而是各走各的路：

| 台账 | 严重度 | 入口 | 现状 |
| :-- | :-- | :-- | :-- |
| **`D256`** | Major（健全性） | `ownership_checker.ts` `classify` → `borrow_cfg/types.ts` `storageClass` | 只有裸类型形参按 K1 归 `unique`，投影落到末尾默认 `trivial`。实例化为 `String` / `Vec` 后重复 `own` 移交，`check` 零诊断，`run --unchecked` 报 `[READ_MOVED]` |
| **`D255`** | Minor（误拒） | `verify/predicates.ts` 8 个 K-2 谓词；`decl_check/type_utils.ts` `showType` / `typeHeadName` | 投影经 `nomName` 截成末段裸名 `"Item"`，撞上同模块 `struct Item`，误报 `E0203`；诊断里 `A.Out` 只显示 `Out` |
| **`D254`** | Minor（误拒） | `decl_check/call_sig.ts` 接收者方法查找 | 只查裸类型形参的约束表，不展开关联类型声明的约束（`type It: Iter`），`it.next()` 误报 `E0348` |

`D247` + `D248` 返工已在 `decl_index.ts` 加了经唯一约束展开入口 `expandTypeParamConstraints` 的 `assocTraitOfParam` / `assocTraitLookup`，并给 `TypeName` 加了 `projTrait`。本单在这套机制上修，不另起一套。

## 必读

- [next/01](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)：§1.1（关联类型声明 `type Name: Bound`、`impl` 绑定须满足声明约束、点号投影与归一）、§4.1“抽象形参判定层级”第 1、2、4 条；
- [core/02](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) §1“泛型形参”（K1）；[surface/02](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §7 第 5 条（多级投影逐段按上一段的约束查成员）；
- 台账 [`D254`、`D255`、`D256`](../ledger/compiler.md)；[D247/D248 交接单](./T-20261125-d247-d248-trait-flow-origin.md)与[任务日志](../log/tasks/T-20261125-d247-d248-trait-flow-origin.md) §2、§4、§6.2、§12；[返工复核报告](../tests/2026-11-25_d247_d248_trait_flow_origin_acceptance_rework.md)；
- 规则：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 5 与 §5.1 五维探针模板。

## 用户已定

- 2026-11-25：`D254`、`D255`、`D256` 合成一单，开新批次 `B-20261125-s2-wave1b`。
- **规范口径（开跑前请用户确认，确认结果由验收线补记在本节）：** next/01 §4.1 K1 的“没有约束的形参 `T` 按最保守假设判定”、第 2 条“声明了内建标记约束的形参按约束放行”，原文只写了类型形参，没有点名关联类型投影。本单按“**抽象投影与类型形参同口径**：投影的约束取关联类型声明上的约束（`type Item: TrivialCopy` 等），没写约束就按最保守假设”执行。这是对现行条文的直接推论，不新增规则；用户若不同意，本单停下。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在任务日志 `docs/log/tasks/T-20261125-assoc-proj-category.md` 交以下内容：

1. **复跑复现探针**：在起点提交上跑[复现探针](../design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md)的 `d254`、`d255`、`d256`，记录结果；与 README 对不上的逐条说明。
2. **台账扫描（坑 5）：** 用 `关联类型`、`投影`、`T.Item`、`Self.Item`、`AssocType`、`storageClass`、`classify`、`nomName`、`foldNamed` 检索 `docs/ledger/`，逐条标出“本单处理 / 不相关”。`D258`（配对蓝图关联类型绑定不一致）是本批第 2 单，不在本单范围。
3. **根因定位**：三条分别写明根因所在的函数与行号、违反哪一条规范；台账里的线索逐条核实，不成立的写明。判断三条是否同根（推测同根：缺一个“抽象投影 → 约束集”的共用入口，各判定入口各自处理投影）。
4. **类型类别清扫（核心）：** 列出编译器里所有按类型判定类别或约束的入口，至少包括：`classify` / `storageClass`、`predicates.ts` 的全部三态谓词（`isView`、`isTrivialCopy`、`needsDrop`、`isUniqueMove`、`isSharedValue`、`isSend`、`isSync`、`isBoxable` 等，以实际代码为准）、`satisfiesTrait`、`call_sig` 的接收者方法查找、`showType` / `typeHeadName`、`D248` 刚改过的“可能是视图”判定。逐个写它对**裸类型形参、`Self`、单级投影 `T.Item`、`Self.Item`、多级投影 `T.It.Item`** 各返回什么。修法要求“抽象投影 → 约束集”只在一处表达，各入口共用；不许按入口分别打补丁。
5. **正交扫描**（防止只修一格）：
   - **行（投影写法）**：`T.Item`、`Self.Item`（trait 默认方法体、`impl` 体）、`T.It.Item`、`T.Item?`、`[]T.Item`、`Vec<T.Item>`、`heap T.Item`、泛型结构体包住投影 `Bx<T.Item>`、带泛型实参的投影 `Foo<i64>.Item`；
   - **列（关联类型声明的约束）**：无约束、`TrivialCopy`、`SharedValue`、`UniqueMove`、`NonView`、`Boxable`、`Send`、用户 trait、约束别名；
   - **操作**：复制 `val b = a`、两次 `own` 移交、`drop`、放进 `heap` / `Vec`、方法调用（约束 trait 的方法、多级投影上的方法）、跨 `Send` 位置；
   - **形态**：本地、成员导入、模块限定、跨包同名、配对 `.jni`。
   - 每格写规范期望（引条文）与起点实测，标出全部漏报格与误拒格。格子太多时分组抽样，但每种投影写法至少覆盖 4 种约束。
6. **修法与影响面**：说明在哪一处修、为什么是根本解决。`D256` 会**增加**拒绝：泛型体里对无约束投影的复制、重复移交会改报 `E0211` / `E0201`。说明调用点实例化后的具体类型不受影响，以及已知为具体类型时投影先归一（next/01 §1.1 第 3 条）不再走保守判定。
7. **```json impact-predict``` 清单**：用 `impact_scan` 预扫全仓 `.jn` / `.jni`（含 `docs/tests/`、提案探针目录、规范示例、`library/`、`benchmarks/`），逐个列出预期新增拒绝与预期新增接受的文件，判断每一处是“规范本来就该拒 / 该收”还是“误拒 / 误收”。出现误拒就停下问。
8. **规模评估**：需要改公共类型表示（`TypeName` 结构、谓词三态协议）或摘要格式的，用 `NEED_HUMAN` 说明。

### 编码实现（`IMPLEMENTING`）

顺序：先红 → 共用入口 → `D256` → `D255` → `D254` → 语料与回测 → 台账。

1. **先红**：复现探针与正交扫描的漏报格、误拒格先落为规范语料（反例 `mode: run`，正例带 `jrt` 实跑），任务日志记下修复前的结果。
2. **根本修复**：修法性质逐项标“根本 / 补丁 / 临时措施”；只能先做补丁的，写明原因与退役计划并登记台账。
3. **近邻正例锁定**：投影约束为 `TrivialCopy` 时可复制；`SharedValue` 时复制即 retain；已知具体类型时投影归一后按具体类型判定；`D247` / `D248` 的语料（`E0203-N30`～`N44`、`E0207-N67`～`N79`、`E0345-N318`～`N320` 等）结论不变。
4. **五维探针**：跨包同名与配对 `.jni` 两维必须落成手写语料（`D253` 之后 fuzz 不覆盖同包多 `.jn`）。关键反例补类型别名、括号包裹与跨模块同构变体。
5. **台账**：`D254`、`D255`、`D256` 状态列末尾追加处理结果（只追加）；过程中发现的新问题新增条目（先核对当前最大 D 号与最近提交，防止并行线撞号）。

## 不做什么

- 不改 next/01、core/02 的规则文字；规范不明确的写法登记后停下问。
- 不做 `D258`（本批第 2 单）、`D242` 与 `D245`（本批第 3 单）、`D249`～`D252`、`D127`、`D232`。
- 不碰 Arena 与 `jrt`。
- 不改编排器与钩子脚本。

## 需要停下来问（`NEED_HUMAN`）

- 用户对“抽象投影与类型形参同口径”的规范口径没有确认，或正交扫描中某格规范期望不明确；
- 投影的保守判定带来规范本该接受的程序被拒；
- `impact_scan` 出现预测之外的变化；
- 根因需要改公共类型表示或摘要格式；
- 同一根因类修一处破一处（AGENTS.md 铁律 5）。

与本单根因不同的既有问题：按验收 SOP §6.1 登记台账后继续，不停单，写进回执 `unexpected_notes` 报用户定排期。

## 完成标准

1. `d256` 报 `E0201`（第二次 `own a`）；`d255` 零诊断；`d254` 零诊断；三者在 `check` 阶段结论与 README“修复后期望”一致，正例 `jrt` 跑通。
2. 正交扫描的漏报格、误拒格全部修复并有语料锁定；近邻正例零误拒。
3. 撤回变异：撤掉修复，新增反例语料全红；每个独立判定分支至少一刀（含：共用入口、`storageClass` 投影分支、谓词投影分支、`call_sig` 投影约束展开）。
4. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261125-assoc-proj-category --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；新种子 `fuzz.ts --n 3000` 健全性缺陷 0。
5. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明。
6. 文档闭环：任务日志（含“## 流程摩擦”，没有就写“无”）；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261125-assoc-proj-category`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261125-assoc-proj-category` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：完成 T-20261125-assoc-proj-category 第 0 步设计卡、正交与 5 维模块实测及 4627）

- **选择：** A（（推荐）确认四项口径并直进实施：统一单级/多级投影、更新 E0203-N43.jn、确认 d254.jn 报 E0207 健全、保留 Bx<T>/T? 同源修复）；动作：resume（→ IMPLEMENTING）
- **说明：** 按建议
- **拍板人与时间：** human，2026-11-25 18:30:39 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方 / 分支：** `agy-code`，`orch/T-20261125-assoc-proj-category`（代码提交 `7a17dae8`；文档收尾见后续提交）
- **核心改动（全部为根本解决，0 临时补丁，0 新增平行状态表）：**
  1. `compiler/src/verify/bound_alias.ts`：新增唯一抽象投影约束展开入口 `resolveAssocProjBounds` / `resolveAbstractTypeBounds`（单级与多级统一逐跳解析，0 命中或 ≥2 trait 歧义一律失败关闭）。
  2. `compiler/src/verify/borrow_cfg/{ir,build,types}.ts` + `ownership_checker.ts`（`D256`）：以 `BcModule.assocBounds` 替代 `assocNonView`；`ownership_checker.classify` 一行委托带 `ViewScope` 的 `storageClass`，经 `resolveCoreAssocBounds` 统一单级/多级抽象投影及 `Bx<T>`/`T?` 复合包装（按 Q1 选项 A 一并封闭裸形参复合包装漏洞）；`ownMoves` 同步豁免 `isAssocProjName`；`abstractNameMayBeView` 在 `EMPTY_PARAMS` 具体容器检查下不再误拦截或双报泛型容器 `E0203`；`resolveBoundMethodSig` 与 `subst` 支持多级 `<assoc:...>` 与 `firstTrait`。
  3. `compiler/src/verify/predicates.ts` + `decl_check/{context,bounds,ctfe,type_utils}.ts`（`D255`）：`PredIndex` 接入 `traits` 与 `resolveAssoc`（复用 `resolveAssocChain` 单源），`abstractParamBounds` 统一覆盖全部 8 个三态谓词 + `classifyStorage` + `boxableType` + `trivialCopyBlame`，杜绝碰撞同名 `struct Item`；`satisfiesTrait` 删除手写单级特判并封闭非自动标记 fail-open 分支；`showType` / `typeHeadName` 完整渲染抽象/具体投影路径。
  4. `compiler/src/verify/decl_check/{call_sig,member_access,operators,check,unprovable,decl_rules}.ts`（`D254`）：统一消费 `bounds.ts#abstractBoundsOf` / `findTraitBoundMethodInSet` / `findTraitBoundOperatorInSet`；`decl_rules.ts#keyNorm` 支持多级 `Self.It.Item` 签名归一。
  5. 语料与单测：按 Q1 选项 A 更新 `E0203-N43.jn` 并新增 31 个 `spec_corpus` 语料（含跨包同名 `E0211-N62`、配对 `.jni`/`.jn` `E0203-P16`、5 维正例 `E0339-P45`、8 个 `jrt` 实跑正例与 `D254` 健全性反例 `E0207-N80`）；新增 `predicates` #22 与 `flow_summary` T59 并更新 T54；追加更新 `docs/ledger/compiler.md` 中 `D254`/`D255`/`D256` 状态。
- **提交态实测（`7a17dae8`）：**
  - `d256.jn` 报 `E0201_USE_AFTER_OWN`、`d255.jn` 零诊断、`d254.jn` 消除 `E0348` 并按 Q1 裁定正确报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`；
  - `cd compiler && node tools/regress.ts`：**E1–E40 全 40/40 通过**（`E16` 2044/2044、`E19` `tsc` 0 错、`E25` 22/22、`E34` 0 能力跳过、`E37` 15/15、`E40` 0 绕过）；`--catalog` 309/309 一致；
  - `fuzz.ts --n 3000 --seed 2026112502`：2438 变异体、371,509 步，**健全性缺陷 0（内存）/ 0（类型）**，R5b 0；
  - `patch_census`：`S=51, F=21, T=6, R=282, W=104, K=36, G=9`（相对起点全 7 列 `+0`）；
  - 撤回变异 5 刀（共用入口、`storageClass` 投影分支、`predicates` 投影分支、`call_sig` 投影展开、`satisfiesTrait` 非自动标记分支）全部击杀；
  - `preflight.ts --task T-20261125-assoc-proj-category --base origin/develop`：文档提交后实跑校验。
- **未做 / 交接：** `D258`（同批第 2 单）、`D242`/`D245`（同批第 3 单）与值位置关联静态调用语法 `T.Item.make()` 不在本单范围，已完整保留给后续单处理。详情见 [任务日志](../log/tasks/T-20261125-assoc-proj-category.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 对象：** `claude-acceptance`，首轮验收，提交 `0eb19017`；报告 [`2026-11-25_assoc_proj_category_acceptance.md`](../tests/2026-11-25_assoc_proj_category_acceptance.md)，留出探针 [`2026-11-25_assoc_proj_category_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/)
- **规范口径补记（交接单“用户已定”第 2 条）：** 用户 2026-11-25 经 Q1 选 A，已确认“抽象投影与类型形参同口径”，以及 `E0203-N43` 改写、`d254` 改报 `E0207`、`Bx<T>` / `T?` 同源修复三项；验收核对已落地。
- **门禁（主控实测）：** `regress --full` 40/40，`--catalog` 一致，`patch_census` 7 列 `+0`，`impact_scan` 预测外变化 0，fuzz 种子 `20280023` 健全性缺陷 0/0。
- **撤回变异：** 7 刀，6 刀击杀；共用入口里的歧义失败关闭分支（M4）存活。
- **返工条目（soundness_defects = 2）：**
  1. **R1（健全性回归，本单引入）：** `abstractNameMayBeView` 在 `EMPTY_PARAMS` 下对具体根投影 `<assoc:C.Item>` 不再失败关闭。`Vec<E<C>>`（`C.Item = str`）基线报 `E0203`，本单放行；探针 H23b 带检查运行报 `[UAF]`。要求只把抽象根投影交给 `decl_check`，具体根投影要归一或失败关闭，H21 / H23b 落成反例语料。
  2. **R2（健全性漏报，本单 D256 范围）：** 泛型枚举 / 结构体具体实例化后，`storageClass` 里的具体投影 `<assoc:C.Item>`（`String` / `Vec<i64>`）仍落到默认 `trivial`，二次 `own` 漏报 `E0201`（H19 运行报 `[READ_MOVED]`）。要求借用层对具体投影按 `impl` 绑定归一，归一不了时失败关闭；补反例与近邻正例。
  3. **R3（误拒，本单引入）：** `check.ts` 结构体字面量约束检查用 `fDecl.type.path[0]` 把字段 `T.Item` 当成 `T`，`W { v: x.make() }` 新报 `E0515`（H11；H11b 是同一行代码的基线既有误拒）。要求只对裸形参字段做这项检查，H11 / H11b 落成正例并 jrt 实跑。
  4. **R4（漏测）：** `bound_alias.ts#resolveAssocProjBounds` 的歧义失败关闭没有语料锁住，补 H24 形态的反例语料，并复跑撤回变异确认变红。
- **台账：** `D254` / `D255` / `D256` 只追加核对通过；本轮退回，不追加“已验收”。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方 / 分支：** `agy-code`，`orch/T-20261125-assoc-proj-category`（代码提交 `9e17fdc5`、陈旧 `// exec:` 清理 `03836a09`；文档收尾见后续提交）
- **返工修复（R1–R4 全部根本解决，0 临时补丁，0 新增平行状态表）：**
  1. **R1（健全性回归，`Vec<E<C>>` 漏报 `E0203`）**：`borrow_cfg/types.ts` 新增 `ViewScope.concreteOnly`，`ownership_checker.ts` 新增 `concreteViewScope()` 用于 `checkViewContainer` 与 `drop` 自检；集合作用域对未归一 `<assoc:...>` 失败关闭返回 `true`，`concreteOnly` 仅跳过根在当前函数 `allTypeParams` 内的抽象投影（交 `decl_check` 报 `E0515`），具体根投影 `<assoc:C.Item>` 在 `subst`/`isView` 先按 `impl` 绑定归一、归一不了失败关闭返回 `true`。补 `E0203-N45.jn`（H21）、`E0203-N46.jn`（H23b）。
  2. **R2（健全性漏报，`E<C>`/`W<C>` 漏报 `E0201`）**：`BcModule` 新增借用检查内部 IR 字段 `assocBindings`（与 `methodSigs` 同构，不改公共类型表示或摘要格式）与 `resolveConcreteCoreAssoc`，统一接入 `subst`/`storageClass`/`isView`/`containsGuard`；具体根投影先按 `impl` 绑定归一，归一不了失败关闭返回 `"unique"`（`E0345-N320.jn` 接受叠报 `E0211`，已更新期望为 `E0345, E0211`）。补 `E0201-N56.jn`（H19）、`E0201-N57.jn`（H22）、`E0211-P15.jn`（`C.Item = i64` 近邻正例，自动 `jrt` 跑通）。
  3. **R3（误拒，`W { v: x.make() }` 新报 `E0515`）**：`decl_check/check.ts` 结构体字面量字段约束检查收紧为仅匹配裸类型形参字段（`path.length === 1 && segArgs[0] 为空`），不误查投影字段 `T.Item`（同源解决基线既有 H11b）。补 `E0515-P39.jn`（H11）、`E0515-P40.jn`（H11b），均自动 `jrt` 跑通。
  4. **R4（漏测，M4 歧义分支）**：补 `E0515-N58.jn`（H24）、`E0515-N59.jn`（H24b）锁定 `resolveAssocProjBounds` 歧义失败关闭，并新增 `flow_summary_tests.ts` `T60` 锁定 R1/R2/R3。
  5. **§8 UX 注记**：改进 `decl_check/bounds.ts#autoMarkerFailMsg`，抽象投影不满足自动标记时建议语法合法的 `type Item: Boxable`。
- **提交态实测（`9e17fdc5` / `03836a09`）：**
  - 先红（7/9 红）后绿（10/10 全绿，3/3 正例自动 `jrt` 跑通）；验收留出探针 10 格（`h01`/`h11`/`h11b`/`h11c`/`h19`/`h21`/`h22`/`h23b`/`h24`/`h24b`）全部命中预期；
  - 撤回变异 6 刀（M4-R4 2/2、M8a-R1 2/2、M8b-R1 3/3、M9a-R2 3/3、M9b-R2 1/1、M10-R3 2/2）全部击杀；
  - `regress.ts` 全量 40/40 通过（`9e17fdc5` 跑全量 39/40 + `03836a09` 删 2 行陈旧 `// exec:` 注释后复跑 `E16` `2053/2053` 全绿，`--catalog` 309/309 一致，`E19` `tsc` 0 错，`E37` 15/15，`E40` 44 文件 0 绕过）；
  - `fuzz.ts --n 3000 --seed 2026112503`：2390 变异体、238,943 步，**健全性缺陷 0（内存）/ 0（类型）**，R5b 0；
  - `patch_census`：`S=51, F=21, T=6, R=289 (+7), W=106 (+2), K=36, G=9`（`T +0`；`W+2` 为 `coreTypeBucket`/`serCoreType` 两个辅助 `switch`、`R+7` 为注释中的 `R1`/`R2`/`R3` 标签）；
  - `docs/ledger/compiler.md` 中 `D254`/`D255`/`D256` 已只追加更新至“🔎 自检通过，待独立验收”；`docs_audit` 与 `preflight` 见最终文档提交态复核。详情见 [任务日志](../log/tasks/T-20261125-assoc-proj-category.md) §9。

---

## 复核结论

- **结论：** 待用户裁定
- **验收线 / 对象：** `claude-acceptance`，返工复核（第 2 轮），提交 `eb8423b1`；报告 [`2026-11-25_assoc_proj_category_acceptance_rework.md`](../tests/2026-11-25_assoc_proj_category_acceptance_rework.md)，探针追加在 [`2026-11-25_assoc_proj_category_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/)（R01～R13）
- **门禁（主控实测）：** `regress --full` 40/40，`--catalog` 一致，`patch_census` `R+7`、`W+2`、`T+0`（已核实），`impact_scan` 预测外变化 0，fuzz 种子 `20280024` 健全性缺陷 0/0。
- **首轮 R1～R4：** 全部根本修好。首轮 26 个探针、本轮 13 个探针（泛型 impl、多级具体投影、跨包同名宿主、配对 `.jni` / `.jn` 绑定）的健全性结论全部正确；`soundness_defects = 0`。
- **撤回变异：** 10 刀。健全方向的失败关闭分支都被锁住；`subst` 与 `storageClass` / `isView` 两层归一是冗余防线，单层撤回语料不变红、两层一起撤精准变红。
- **挂起原因（本单引入的保守误拒，非健全性）：** 泛型类型字段上的投影（如 `enum E<T: B> { P(T.Item) }`）在借用层没有带上所属 trait。实例化成同时实现 `A`、`B` 两个都声明 `Item` 的宿主（探针 R07），或 `U: A + B` 的形参（R07d）时，被判为歧义并失败关闭，`B.Item` 是 `i64` 或标了 `TrivialCopy` 时也报 `E0211`；next/01 §1.1 第 3 条要求接受。交接单“需要停下来问”第 2 条要求这种情况停下来问，本轮又已是第 2 轮，不能自动返工。
- **待裁定选项：** A（推荐）登记新台账条目留后续单，本单按已验收收尾；B 授权再返工一轮，让借用层字段投影带上所属 trait；C 暂停。
- **台账：** `D254` / `D255` / `D256` 只追加核对通过；本轮不追加“已验收”，不新增条目（等裁定后由收尾验收处理）。

---

## 人工决策记录（Q2：返工复核：首轮 R1～R4 全部根本修好，健全性缺陷清零；但新查出一处本单引入的保守误拒（泛型类型字段投影丢了所属 tr）

- **选择：** A（（推荐）登记新台账条目留后续单，本单按“已验收（根本）”收尾）；动作：resume（→ ACCEPTING）
- **说明：** 继续
- **拍板人与时间：** human，2026-11-25 20:25:07 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q2.md`

---

## 复核结论

- **结论：** 已验收
- **验收线 / 对象：** `claude-acceptance`，用户 Q2 选 A 后的收尾复核，提交 `eb8423b1`（相对上一轮源码、语料零改动）；报告 [`2026-11-25_assoc_proj_category_acceptance_rework2.md`](../tests/2026-11-25_assoc_proj_category_acceptance_rework2.md)
- **门禁（主控实测）：** `regress --full` 40/40，`--catalog` 一致，`patch_census` `R+7` / `W+2` / `T+0`，`impact_scan` 预测外变化 0，fuzz 种子 `20280024` 健全性缺陷 0/0。
- **修法性质：** `D254`、`D255`、`D256` 都是根本解决，0 临时措施；`soundness_defects = 0`。
- **台账：** `D254` / `D255` / `D256` 已追加“已验收（根本，报告 2026-11-25_assoc_proj_category_acceptance_rework2.md）”；按 Q2 新增 **`D259`**（Minor，误拒：借用层泛型类型字段投影没记所属 trait，双 trait 同名关联类型时复制误报 `E0211`，探针 `r07` / `r07d`），留后续单。
