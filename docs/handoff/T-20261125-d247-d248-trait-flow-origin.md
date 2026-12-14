# T-20261125-d247-d248-trait-flow-origin：修复 D247 + D248——trait 默认方法体与关联类型投影的视图来源丢失

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261122-s2-wave1`。依赖 [`T-20261124-s2-3-1d-safe-direct-access`](./T-20261124-s2-3-1d-safe-direct-access.md)。用户 2026-11-25 定：插在 1d 之后；`S2.3-2` 暂缓起草。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261125-d247-d248-trait-flow-origin`，起点含 1d。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **规范变更级别：** 不改规范。按现行 core/03 §3.3、§3.3a、§3.6、§3.7 与 next/01 §1.1 修编译器。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。两条缺陷都改 `FlowImpl` / `FlowContract` 的推导入口，按实施 SOP §4.2 交设计卡。

## 背景

两条都是健全性 Major，都会造成运行期 UAF，都是 `D236` 第 0 步与验收里查出、根因与 `D236` 不同的既有缺陷。用户 2026-11-24 两次拍板“另开独立修复单”（`D236` 决策单 Q1、Q2），2026-11-25 定两条合成一单。2026-11-25 在 `develop` @ `1d0d8506` 上复现，见 [复现探针](../design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_repro/README.md)。

**`D247`：trait 默认方法体内经 `self` 调其他 trait 方法、写进 `mut` 去向时漏报 `E0203`。**

```jenny
pub trait BadDef {
  fn get(self) -> str
  fn leak(self, mut dst: Holder) -> void { dst.s = self.get() }
}
impl BadDef for OwnedBuf { pub fn get(self) -> str { return self.buf.as_str() } }
```

调用方在内层块建 `ob` 并调用 `ob.leak(mut dst)`，出块后读 `dst.s`。`check` 零诊断，`run --unchecked` 报 UAF。台账记录的线索（第 0 步须实测核实，不能直接照抄）：

- `borrow_cfg/build.ts` 给默认方法 `pushFn` 时，没有把 `Self` 纳入 `typeParams` / `typeParamBounds`，`self.get()` 在 `builtinSig` 里查不到签名，根本没进 `FlowContract`；
- 默认方法体的 `legalRet` / `self.origin` 缺 `in:self` / `place:self`；
- 附带的既有偏差：静态解析到未覆盖的默认方法时，`calleeKey` 查 `Tr|T#m` 命不中 `Tr.m` 的 `FlowImpl`，回退到 `FlowContract`。core/03 §3.6 调用点选用表规定这时用“默认方法体在 trait 定义处推导的单份 `FlowImpl`”。现状偏保守（多拒），台账注明并入本条一起修。

**`D248`：返回类型是关联类型投影（`T.Item` / `Self.Item`）时，返回视图的来源整个丢失。**

```jenny
trait Gt {
  type Item
  fn get(self) -> Self.Item
}
impl Gt for Holder { type Item = str; fn get(self) -> str { return self.s } }
fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }
```

`val v: str = via_gt(Holder { s: buf.as_str() })` 后改写 `buf` 再读 `v`（`H21`），或内层块具名局部经 `v = via_gt(h)` 出块后改写 `buf`（`H26`），`check` 都零诊断，运行报 UAF。同一 trait 的静态解析调用能正确报 `E0202`（`H27` 对照）。台账线索：`ownership_checker.ts` `checkRetView` 在 `!isView(curRet)` 时直接返回，`borrow_cfg/types.ts` `isView` 对投影名落到末尾 `return false`，`FlowContract` 的 `retMayBeView` 也判否。core/03 §3.6 写明契约边的形参 / 返回类型“可能含视图，含 `Self`、类型形参、关联类型”。

## 必读

- [core/03](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)：§1.1（`IsView`）、§2、§3.3、§3.3a（K1-I0）、§3.4、§3.6（两层摘要与调用点选用表，尤其“未被覆盖的 trait 默认方法”一行）、§3.7；
- [next/01](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.1（默认实现与关联类型投影 `T.Item`）；
- [D236 交接单](./T-20261123-d236-temp-arg-view-origin.md)“第 0 步核对补充”与[任务日志](../log/tasks/T-20261123-d236-temp-arg-view-origin.md) §2.4、§3（`R5_default_*` 各格）、N6(b)：`flowContractEdges`、`Self` 哨兵与代换、`mapTok("in")` 的 `hasUnknown` 失败关闭守卫都是 `D236` 刚落地的，本单在其上修，不另起一套；
- 台账 [`D247`、`D248`](../ledger/compiler.md)；[D236 验收报告](../tests/2026-11-24_d236_temp_arg_view_origin_acceptance.md) §4 与[留出探针](../design/archive/v0.2-acceptance-probes/2026-11-24_d236_acceptance_probes/run_probes.mjs)（`H21`～`H29`）；
- 规则：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 5 与 §5.1 五维探针模板。

## 用户已定

- 2026-11-24 `D236` 决策单 Q1：`D247` 另开独立修复单；Q2：`D248` 同样另开。
- 2026-11-25：两条合成一单，排在 1d 之后。
- 没有新增语言裁定。规范对某种写法该报什么码不明确时，登记后停下问，不自行补规则。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在任务日志 `docs/log/tasks/T-20261125-d247-d248-trait-flow-origin.md` 交以下内容：

1. **复跑复现探针**：在起点提交（含 1d）上跑 [复现探针](../design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_repro/README.md) 与 `run_probes.mjs --only=H2`，记录结果；和 README 对不上的逐条说明。
2. **台账扫描（坑 5）：** 用 `默认方法`、`viaDefault`、`关联类型`、`投影`、`Self`、`FlowContract`、`isView`、`retMayBeView` 检索 `docs/ledger/`，逐条标出“本单处理 / 不相关”。`D249`（泛型 trait 形参同名误报 `E0345`）在 `decl_check` 签名代入，不在本单范围，除非第 0 步证明同根。
3. **根因定位，两条分开做**：用调试输出或单测打印漏报探针与对照组在同一位置的令牌集合，写明根因所在的函数与行号，以及它违反 core/03 哪一条。台账里的线索逐条核实，不成立的写明。
   - `D247`：默认方法体的 `FlowImpl` 推导、体内 `self.m()` 的签名解析、静态 `viaDefault` 调用的 `calleeKey`；
   - `D248`：`isView`、`checkRetView` / `checkBind`、`retMayBeView` 对投影类型的判定，以及调用点按实参代换后能否得到具体类型。
4. **类型类别清扫**：“可能是视图”的判定要对 `Self`、类型形参、关联类型投影统一口径。列出编译器里所有判“类型可能含视图”的入口（`isView`、`retMayBeView`、`placeCanEscape`、`hasUnknown` 相关分支等），逐个写它对这三类各返回什么。修法要求一处表达、各入口共用，不许按 `Self` / 投影分别打补丁。
5. **正交扫描**（防止只修一格）：
   - **`D247` 行**：默认方法体内经 `self` 调用的对象（必需方法、另一个默认方法、泛型 trait `Tr<U>` 的方法、带 `other: Self` 形参的方法）；**列**：去向（`return`、`mut` 形参、`mut self`、默认方法局部绑定后再写）；再分调用方式（静态解析、`dyn`、泛型约束 `T: Tr`、跨模块 `impl`、配对 `.jni` 里的 trait 声明）。
   - **`D248` 行**：投影写法（`T.Item`、`Self.Item`、`T.Item?`、`[]T.Item`、泛型结构体包住投影 `Bx<T.Item>`、带泛型实参的投影 `Foo<i64>.Item`、投影作 `mut` 形参类型）；**列**：调用形态（泛型约束、`dyn`、静态）与实例化结果（视图 `str`、含视图的结构体、非视图 `i64`）；去向分新绑定、已有绑定赋值、`mut` 去向、`return`。
   - 每格写规范期望（引条文）与起点实测，标出全部漏报格与误拒格。格子太多时分组抽样，但每个被调方形态至少覆盖 4 种实参形态。
6. **修法与影响面**：分别说明 `D247`、`D248` 在哪一处修、为什么是根本解决。`D248` 若在泛型体内把投影保守判为“可能是视图”，要说明调用点如何按实参代换后再判，确保投影实例化为非视图（如 `i64`）时调用方不被误拒；`calleeKey` 改为复用默认方法体 `FlowImpl` 会**减少**拒绝，必须在默认方法体 `FlowImpl` 推导修好之后再切，并说明二者顺序。
7. **```json impact-predict``` 清单**：用 `impact_scan` 预扫全仓 `.jn` / `.jni`（含 `docs/tests/`、提案探针目录、规范示例、`library/`、`benchmarks/`），逐个列出预期新增拒绝与预期新增接受的文件，判断每一处是“规范本来就该拒 / 该收”还是“误拒 / 误收”。出现误拒就停下问。
8. **规模评估**：两条若需要改 `FlowImpl` / `FlowContract` 的公共结构或摘要格式，用 `NEED_HUMAN` 说明；超出一单承载量的，提出拆单方案。

### 编码实现（`IMPLEMENTING`）

顺序：先红 → `D247` 默认方法体 `FlowImpl` → `D247` 静态调用复用默认方法 `FlowImpl` → `D248` 投影判定 → 语料与回测 → 台账。

1. **先红**：复现探针与第 0 步正交扫描的漏报格先落为规范语料（`E0203` / `E0207` / `E0202` 反例，`mode: run`），任务日志记下修复前全红。
2. **根本修复**：两条各自修，修法性质各标“根本 / 补丁 / 临时措施”；只能先做补丁的，写明原因与退役计划并登记台账。
3. **对照组与近邻正例锁定**：`H22`、`H27`、`H28`、`H29` 结论不变；补“修复后仍接受”的近邻正例：默认方法体返回非视图、默认方法体只在本语句内用 `self.get()`、投影实例化为 `i64`、投影实例化为含 `gc` 字段（`unknown`）的结构体（按 `D236` 的 `hasUnknown` 口径失败关闭）。
4. **`calleeKey` 偏差**：修好后，原来只因回退 `FlowContract` 而多出的拒绝会消失。逐条列出这些变化，按 core/03 §3.6 判定都应接受，再落正例锁定；判不清的停下问。
5. **五维探针**：两条规则各做本地、成员导入、模块限定、跨包同名、配对 `.jni`。跨包同名与配对 `.jni` 两维必须落成手写语料（`D253` 之后 fuzz 不覆盖同包多 `.jn`）。关键反例补类型别名、括号包裹与跨模块同构变体。
6. **台账**：`D247`、`D248` 状态列末尾追加处理结果（只追加）；过程中发现的新问题新增条目（先核对当前最大 D 号，并核对最近提交，防止并行线撞号）。

## 不做什么

- 不改 core/03 与 next/01 的规则文字；规范不明确的写法登记后停下问。
- 不做 `D249`～`D252`、`D242`、`D127`、`D232`。
- 不碰 Arena 与 `jrt`。
- 不改编排器与钩子脚本。

## 需要停下来问（`NEED_HUMAN`）

- 正交扫描中某格规范期望不明确，或规范条文之间矛盾；
- 投影保守判定带来误拒，且不能靠调用点代换消除；
- `impact_scan` 出现预测之外的变化；
- 根因需要改 `FlowImpl` / `FlowContract` 的公共结构或摘要格式；
- 第 0 步查出与 `D247`、`D248` 不同根因的漏报（登记新条目后报用户定排期，不顺手修）；
- 同一根因类修一处破一处（AGENTS.md 铁律 5）。

## 完成标准

1. `d247_default_body_bad_mut` 在 `leak` 定义处报 `E0203`；`H21` 报 `E0207, E0202`，`H26` 报 `E0203, E0202`；三个探针在 `check` 阶段被拒。`H22`、`H27`、`H28`、`H29` 结论不变。
2. 第 0 步正交扫描的漏报格全部修复并有语料锁定；近邻正例零误拒。
3. 静态解析到未覆盖默认方法时复用默认方法体 `FlowImpl`（core/03 §3.6），有正反例锁定。
4. 撤回变异：撤掉修复，新增反例语料全红；每个独立判定分支至少一刀（含：默认方法 `Self` 绑定、`calleeKey` 复用、投影“可能是视图”判定、调用点代换）。
5. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261125-d247-d248-trait-flow-origin --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；新种子 `fuzz.ts --n 3000` 健全性缺陷 0。
6. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明。
7. 文档闭环：任务日志（含“## 流程摩擦”，没有就写“无”）；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261125-d247-d248-trait-flow-origin`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261125-d247-d248-trait-flow-origin` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-25）

实施时一并做，不再折返重写第 0 步：

- 【含点判定与跨包同名】isAssocProjName 不能只靠 name.includes(".")。type_names.ts 第 161 行的包标签（[package].name、依赖别名或目录基名）没有把 ASCII 点转义成 ·，跨包同名、同模块路径、标签带点时（例如目录名 my.lib），非视图结构体的唯一名会含点，被误判为可能是视图而误拒。请任选一种做法：未归一投影改用不会与唯一名相交的专用哨兵编码（类似既有的 <...> 哨兵）；或者把投影识别改成结构化判断。不建议为此去改 type_names 的标签格式，那超出本单范围。另外改正设计卡里"type_names.ts:35 保证天然不相交"的说法，并补一格五维中的跨包同名探针：两包同模块路径、标签带点、同名非视图结构体，断言零误拒。
- 【calleeKey 跳过 selectMethodSig 的精度】现方案对所有 curTypeParams 接收者（不只 Self）都跳过 selectMethodSig。泛型 T 调用一个只由 blanket impl 提供、约束 trait 里没有的方法时，原先用 blanket impl 的 FlowImpl，改后回退 FlowContract，会多拒。建议 calleeKey 与 builtinSig 采用同一解析结果：经约束 trait 解析到的走 FlowContract 键，经 selectMethodSig 兜底解析到的仍用它的 implId 键。并补近邻正例：fn f<T: NonView>(t: T) 调用 blanket-only 方法后结论不变。
- 【P6 blanket 探针要干净】P6_blanket_impl_same_name_bad 的基线和原型都带 E0317、E0516 杂码，说明这种写法本身可能非法，做不了有效锁定。请改造成除预期 E0203 外无其他诊断的形态；如果确认同名 blanket 与 trait 方法共存必然报 E0317，就在日志注明 FC-D247-2 的实质锁定由 P6_inherent_same_name_bad 承担。
- 【typeAliases 换表需要零差异证明】build.ts 原表收集 [...externalDecls, file] 的全部 TypeAliasDecl；decl_index 的 idx.typeAliases 只收 classifyAliases 分出来的值别名，类型集别名和约束别名不在内。coreType 原先会展开单目标别名，请实测证明替换后对单目标约束别名、类型集别名、跨模块别名零差异；不能证明就保留原表、只新增 declIdx 读取，别把等价重构混进本单。
- 【门禁口径】本单改动 src/state_reset.ts，并把 build.ts 的模块级状态从 typeAliases 换成 declIdx，命中实施 SOP §5"--full 归验收线"一节的例外条款。实施线 G4 除常规门禁外，还要跑 regress --full --with-cli 并把结果写进日志。
- 【D256 报告】D256 是健全性 Major，交接单要求"登记后报用户定排期"。请在交接单完成情况汇总和回执 unexpected_notes 里显式列出 D256，不要顺手修。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施 Agent**：`agy-code`（2026-11-25）
- **修复性质**：`D247` 根本解决、`D248` 根本解决（0 临时措施、`patch_census` 7 列相对起点全 `+0`：`S=51, F=21, T=6, R=282, W=104, K=36, G=9`）
- **完成内容**：
  1. **`D247` 根本修复**：`borrow_cfg/build.ts` 对 `TraitDecl` 默认方法体注入 `"Self"` 哨兵与 `expandTraitSelfBounds`；`borrow_cfg/types.ts#resolveBoundMethodSig` 与 `ownership_checker.ts#calleeKey` 同口径优先走 trait 约束（`FlowContract`）防同名固有/blanket 劫持，并在 `viaDefault` 静态调用时复用默认方法体 `FlowImpl`（core/03 §3.6 第 2 行）；`sema/check.ts` 经 `traitDefaultOnly` 隔离检查配对 `.jni` / `dep.bpFile` 默认方法体，不泄漏也不重报无关声明诊断。
  2. **`D248` 根本修复**：`decl_check/decl_index.ts` 新增单源 `assocCands` / `resolveAssocBinding` / `resolveAssocChain`，供 `decl_check`（`expandTypeAlias`、`normalizeTy`、`substSelf`、`substTypeParamsStatic`、`isRigidAssocProj`）与 `borrow_cfg/build.ts#coreType`（经 `sharedDeclIdx` 透传，保留 `build.ts` 原 `typeAliases` 表，统一归一 `impl` 体 `Self.Name` 与具体 `Holder.Item`/`Foo<i64>.Item`）共用；未归一投影改用专用哨兵 `<assoc:...>` 编码（不撞含点包标签）并经单源 `ViewScope` 失败关闭，仅单级抽象投影命中跨模块唯一名 `assocNonView` 时豁免。
  3. **语料与单测**：新增 48 条规范语料（一分支一文件：`E0203-N30`～`N44`/`P8`～`P12`、`E0207-N67`～`N78`/`P25`～`P33`、`E0202-N93`～`N99`，含跨包带点包标签正例 `E0203-P12`）与 `flow_summary_tests.ts` T53～T57（含 9 条正例 `jrt` 实跑）；9 刀独立撤回变异（`M1`～`M8`、`M10`）在隔离副本上全部变红。
- **关键实测结果**：
  - 复现探针：`d247_default_body_bad_mut/case.jn` 报 `E0203`；`run_probes.mjs --only=H2` **10/10**（`H21` 报 `E0202, E0207`，`H26` 报 `E0202, E0203`，`H20`/`H22`～`H25`/`H27`～`H29` 不变）；
  - `npm run typecheck` **0 错误**；`regress.ts --full --with-cli` **41 / 41 通过**（含四项 `*-check`、`E16` 2035 条 `run 2006/2006`、`E34` 0 次 `capability` 跳过、`E37` 15/15、`E16x` 2035 × 6 遍含逐条起进程差异 0）；`regress.ts --catalog` **309 / 309 一致**；
  - `fuzz.ts --n 3000 --seed 2026112501`：**0（内存）/ 0（类型）** 健全性缺陷；
  - `impact_scan`（vs `origin/develop`，4552 可比文件）：相同 4549，新增拒绝 1（`d247_default_body_bad_mut/case.jn`），新增接受 0，其他诊断变化 2（`E0515-N43.jn`、`a8_assoc.jn`），预期外变化 **0**；
  - `docs_audit`：失效链接 **0**；`preflight.ts`：退出码 **0**。
- **台账更新**：`D247`、`D248` 已在 `docs/ledger/compiler.md` 状态列追加“🔎 自检通过，待独立验收”；本单不涉及提案状态更新。
- **范围外既有问题上报（待用户定排期，本单未修）**：
  - **`D256`（健全性 Major，重点提报用户定排期）**：抽象关联类型投影 `T.Item` 被 `ownership_checker.ts:606` `classify` / `storageClass` 判成 `"trivial"`，实例化为 `String` 或 `Vec<i64>` 后重复 `own` 移交 `jenny check` 零诊断、`jenny run --unchecked` 触发 `[READ_MOVED]`（与 `D247`/`D248` 视图来源追踪根因独立，已登记台账 `D256`，本单未顺手修）；
  - **`D254`（Minor）**：多层关联类型投影 `T.It` 调用关联约束赋予的 trait 方法误报 `E0348`；
  - **`D255`（Minor）**：`predicates.ts` 8 个 K-2 谓词对抽象投影 `T.Item` 截为末段裸名撞同模块 `struct Item` 误报 `E0203`，及 `showType` 末段展示失真。
- **详尽记录**：见任务日志 [`docs/log/tasks/T-20261125-d247-d248-trait-flow-origin.md`](../log/tasks/T-20261125-d247-d248-trait-flow-origin.md)。

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期 / 对象**：`claude-acceptance`，2026-11-25，`3b64a037`。报告：[`2026-11-25_d247_d248_trait_flow_origin_acceptance.md`](../tests/2026-11-25_d247_d248_trait_flow_origin_acceptance.md)；探针：[`run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs)（50 格，44/50 与期望一致）。
- **通过的部分**：`D247` 的 20 格留出探针全部符合期望（默认方法体 `Self` 建模、同名劫持防护、静态 `viaDefault` 复用默认体 `FlowImpl`、配对 `.jni` 默认体）；`D248` 视图侧失败关闭覆盖本地、成员导入、模块限定、同名、依赖配对与复合包装各形态；`H2` 组 10/10；4 刀撤回变异（`calleeKey` 复用、`Self` 约束注入、调用点投影代换、投影“可能是视图”判定）全部变红；台账只追加；修法性质中 `D247` 与 `D248` 视图侧均为根本解决。本单健全性缺陷 0。
- **退回原因（R1，本单引入的误拒）**：`decl_check` 调用点把 `T.Item` 代换成 `Host.Item` 时丢了投影所属的 trait；同模块配对 `.jni`/`.jn` 的同一个 `impl` 关联类型绑定被登记了两次。两种情况下 `resolveAssocBinding` 都因有歧义返回 `null`，随后按宿主名义类型比较，导致合法程序误报 `E0345`（`B01`、`B24`、`B26`，基线接受），配对反例也多报一个 `E0345`（`B21`、`B25`）。
- **返工项**：见报告 §7 的 R1～R3。R1 要保留投影所属 trait，并合并配对重复登记，补正例和反例语料；R2 要用语料锁住 `B27`、`B28`（类型混淆反例），仍解不出的投影要失败关闭，否则留在 `D257`；R3 改正日志里三处前后不一致，并把错挂的文档注释挪回原处。
- **新登记**：**`D257`**（Major，类型健全，基线既有）：泛型返回 `T.Item` 时，有歧义的情况下调用点结果类型退化成宿主类型，`check` 零诊断通过，run 报 `illtyped`。与 R1 是同一代码路径，返工修好后可一并复核。
- `D247`、`D248` 不追加“已验收”。范围外待排期的 `D254`、`D255`、`D256` 仍开放。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施 Agent**：`agy-code`（2026-11-25 返工）
- **修复性质**：R1 / R2（含 `D257` 收口）均为**根本解决**（0 临时措施、`patch_census` 7 列相对起点全 `+0`：`S=51, F=21, T=6, R=282, W=104, K=36, G=9`）
- **返工完成内容**：
  1. **R1（调用点/Self 投影代换保留归属 trait + 配对去重）**：`core/ast.ts` `TypeName` 新增 `projTrait` 元信息字段（列入 `NON_CHILD_KEYS` 并同步 `typed_core_tests.ts`）；`decl_index.ts` 新增经唯一约束展开入口 `expandTypeParamConstraints` 的 `assocTraitOfParam` / `assocTraitLookup`（过 `E40`），并在 `resolveAssocBinding` 中对同模块配对 `.jni`/`.jn` 重复登记的同一 `(modKey, trait, resolvedTypeKey)` 绑定合并去重；`type_utils.ts`、`call_sig.ts`、`operators.ts`、`bounds.ts`、`decl_rules.ts`、`context.ts`、`ctfe.ts`、`check.ts`、`synth.ts`、`unprovable.ts`、`borrow_cfg/build.ts` 全链路传播 `projTrait` 与 `selfTraitKey`。补正反例语料 `E0345-P83.jn`、`E0203-P13.jn`、`E0207-P34/`、`E0207-N79/` 及单测 `T58`。
  2. **R2（未归一具体投影失败关闭，一并收口 `D257`）**：对经 `normalizeTy` 仍未归一的具体宿主投影（双 trait 真歧义或缺失绑定），在 `compat.ts`（`compatCo`/`typeSame`）、`context.ts`（`unknownTypeName`/`tyNoteKey`）、`impl_pat.ts`（`matchPat`/`recvBucketOf`）、`type_utils.ts`（`recvKeyOf`）、`call_sig.ts`（`memberTyOf`/`lvalueType`）和 `ctfe.ts`（`showType`）统一失败关闭，杜绝退化为宿主名义类型；落反例语料 `E0345-N318.jn`（`B28`）、`E0345-N319.jn`（`B27`）、`E0345-N320.jn`（双 trait 真歧义具体投影失败关闭）。
  3. **R3（日志与注释修正）**：修正任务日志 §11.1 基线提交说明、§6.1 / §3.2 的 `state_reset` 15 项口径、§6.2(a) `<assoc:...>` 专用哨兵说明；将 `decl_index.ts` 中错挂在 `resolveAssocBinding` 上方的 `inherentProviderFor` 文档注释挪回原处。
- **返工实测结果**：
  - 独立验收 50 格留出探针 `run_probes.mjs`：**50 / 50 与期望一致**（`B01`/`B24`/`B26` 零诊断且 `jrt` 跑通，`B21`/`B25` 仅报期望码，`B27`/`B28` 报 `E0345`）；`D236` `--only=H2`：**10 / 10**；
  - `npm run typecheck` **0 错误**；`flow_summary_tests.ts` **58 / 58 通过**；
  - `regress.ts` **40 / 40 通过**（`E16` 2042 条 `run 2013/2013`、`E31` 21 passed、`E34` 0 capability 跳过、`E36` 0 冲突、`E37` 15/15、`E40` 0 绕过）；`regress.ts --catalog` **309 / 309 一致**；
  - `fuzz.ts --n 3000 --seed 2026112502`：**0（内存）/ 0（类型）** 健全性缺陷，R5b 不可达语句变多 0；
  - `impact_scan`（vs `origin/develop`，4552 可比文件 + 68 个本单新增 `.jn`/`.jni` 文件）：相同 4549，新增拒绝 1，新增接受 0，其他变化 2，预期外变化 **0**；
  - 返工撤回变异 `M11`～`M13`（隔离副本）：**3 / 3 全红**；
  - `docs_audit`：失效链接 **0**；`preflight.ts`：提交态实跑确认退出码 **0**。
- **台账与范围外问题**：`D248` 与 `D257` 已在 `docs/ledger/compiler.md` 状态列末尾追加返工自检通过记录（只追加）；范围外既有问题 `D254`、`D255`、**`D256`（健全性 Major，待另立切片排期）**仍保持开放。
- **详尽记录**：见任务日志 [`docs/log/tasks/T-20261125-d247-d248-trait-flow-origin.md`](../log/tasks/T-20261125-d247-d248-trait-flow-origin.md) §12。

## 复核结论

- **结论：** 已验收
- **验收线 / 日期 / 对象**：`claude-acceptance`，2026-11-25，`f540305f`。报告：[`2026-11-25_d247_d248_trait_flow_origin_acceptance_rework.md`](../tests/2026-11-25_d247_d248_trait_flow_origin_acceptance_rework.md)；探针：[`run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs)（首轮 50 格 + 复核追加 15 格，65/65 与期望一致）。
- **返工核对**：R1（投影代换保留所属 trait、配对 `.jni`/`.jn` 重复绑定合并）、R2（未归一具体投影失败关闭）、R3（日志与注释修正）都已落实，修法性质都是根本解决；3 刀撤回变异全部变红；`H2` 组 10/10。本单健全性缺陷 0。
- **台账**：`D247`、`D248`、`D257` 已追加“已验收（根本）”。新登记 **`D258`**（Major，类型健全，基线既有，与本单根因独立）：配对 `.jni`/`.jn` 写了不同的关联类型绑定时，蓝图一致性检查不报，跨模块使用会在 run 时 `illtyped`，待另开单。`D254`、`D255`、`D256` 仍开放。
