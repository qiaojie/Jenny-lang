# T-20261122-p33-nonview-boxable：落地 P-33（内建标记 `NonView` / `Boxable`，泛型定义处检查）并同批修复 `D231`

- **来自 / 交给：** claude-acceptance → agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **所属波次：** [`docs/plan/archive/s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) Wave 0 编码线第 2 单（批次 `B-20261122-s2-wave0`，依赖 `T-20261122-d72-d226-cleanup`）
- **分支和起点：** 编排器在上一单进入基准后自动创建 `orch/T-20261122-p33-nonview-boxable`
- **工作位置：** 编排模式独立 worktree（不碰主工作区）
- **必读：**
  - 提案 [`P-33`](../design/archive/v0.2-working-specs/proposals/owned_and_boxable_marker_traits_proposal.md)：**附录 F（拍板结论）为准**；正文 §3（语义与归纳表）、§3.4（规则落点）、§4（正反例表）、§5（触点清单）。附录 A～E 是评审过程，只在需要理解来龙去脉时看。
  - **命名：** 提案正文写的 `Owned`，落地时一律写成 **`NonView`**（附录 F Q8），包括 `marker.jni`、规范卷、诊断文案、语料与代码标识符；提案正文不改。
  - 台账：[`docs/ledger/compiler.md`](../ledger/compiler.md) 的 `D125`、`D127`、`D128`、`D231`、`D232`；[`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 的 `G-32`。
  - 探针：[`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/results.txt)（`p01`～`p14`）、[`docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/results.txt)（`r` / `v` / `w` 三组）。
  - 规则：[`spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 3～5 步（同批落地、先真值源后 sync）；[`implementation_sop.md`](../rules/implementation_sop.md) §4.1、§5；[`lessons.md`](../rules/lessons.md) 第 9 条（规范示例要能被编译器解析）。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。先在任务日志 `docs/log/tasks/T-20261122-p33-nonview-boxable.md` 交触点扫描、结构方案与 ` ```json impact-predict ` 清单，验收线核对后再编码。

---

## 背景（一段话）

泛型代码里，`struct Box<T> { v: heap T }` 以 `str` 实例化能零诊断通过，并在 `jrt` 触发真实 `[UAF]`（`p14`）；规范原例 `fn boxed<T>(own x: T) -> heap T` 和最普通的 `fn mk<T>() -> Vec<T>` 却被误拒。P-33 的做法：新增两个内建自动标记——`NonView`（非视图，容器元素要求它）和 `Boxable: NonView`（可直接作引用构造器内层，`heap` / `handle` / `borrow` 等要求它）——把约束写进签名，在泛型**定义处**检查，调用点按签名校验，统一报 `E0515`。另外，`Send` / `Sync` / `SharedValue` / `UniqueMove` 约束目前对任何类型都满足不了（`D231`），与本单改同一个函数，同批修复。

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改实现代码）

在任务日志里写清以下内容，交验收线核对：

1. **触点扫描：** 逐项核实提案 §5 列出的文件与行号在当前基准上仍然成立（行号可能已漂移），补上遗漏的触点。至少包括：`decl_check/bounds.ts`（`satisfiesTrait`、`walkTypes`、`checkGenericTypeArgs`、`inDynTarget` 分支）、`decl_check/check.ts`（`NewExpr`）、`decl_check/decl_rules.ts`（`impl` 检查）、`verify/predicates.ts`（`isView`、`paramAnswer`）、`verify/ownership_checker.ts`（`checkViewContainer`、`viewParams`）、`verify/bound_alias.ts` 与 `E40` 守卫、`syntax/core_decl/index.ts`（用户超 trait 的 `E0105`）、`sema/builtin_index.ts`。
2. **结构方案**，逐条说明怎么做、为什么不会产生平行判定：
   - `NonView` / `Boxable` 的判定与 `predicates.ts` 的 `isView` 共用同一结构递归（提案 §3.2 归纳表）；
   - `satisfiesTrait` 中 `NonView`、`Boxable`、`Send`、`Sync`、`SharedValue`、`UniqueMove`、`TrivialCopy` 的分支怎样复用现有谓词与所有权分类（`D231`）；
   - 定义处检查放在哪一处（签名、字段、函数体局部标注、`new` 表达式、无标注 `new heap own x`），怎样保证只有一个入口；
   - 用户 trait 标记超 trait（Q7-B′）进入约束闭包的路径，以及 `E40` 守卫怎样相应调整；
   - Q2 去重（具体 `Vec<str>` 只报 `E0203`）的落点；
   - 泛型类型别名体在定义处豁免、展开点全检（提案 §3.4 第 4 条）。
3. **` ```json impact-predict ` 清单：** 预期改写的 5 个语料文件（`E0305-{N1,N2,P1,P2}`、`E0517-N4`）；提案 §5.3 的 33 个零改动保活文件必须不变；其余预期变化逐条列出。

### 编码实现（`IMPLEMENTING`）

按“真值源 → sync → 编译器 → 语料与文案”的顺序（spec_change_sop §3 第 3 步）：

1. **真值源与生成物**
   - `library/builtin/marker.jni`：新增 `pub trait NonView {}` 与 `pub trait Boxable: NonView {}`（`@builtin(marker_trait, auto_derive = "true")`，补文档表行）；`Send`、`Sync`、`SharedValue`、`TrivialCopy` 声明 `: NonView`（附录 F Q1 + `G-32`）。
   - `vec.jni`、`slots.jni`、`domains.jni`：按提案 §3.4 第 1 条给类型、固有 `impl` 与全部条件 `impl` 加 `NonView` / `Boxable` 约束（把 `Owned` 读作 `NonView`）。
   - 跑 `node src/jenny.ts builtin-sync`、`builtin-check`；诊断文案改动后跑 `diag-sync`、`diag-check`。
2. **规范卷**（提案 §5.1，同批切换，不留中间态）
   - next/00 §1.7.1 第 3～5 条、附录 A `TraitDecl` 旁注；
   - next/01 §1.1（用户超 trait 的内建标记例外、约束别名成员白名单补 `NonView` / `Boxable`）、§1.2、§3.1 第 4 条（示例改为 `fn boxed<T: Boxable>`）、§4.1 第 4 条（构造器组合矩阵移出“推迟检查”名单）；
   - core/01 §8、core/02 §1 第 28 行、core/03 §1.3、core/04 §5.1（删隐式派生事实）；
   - next/08：`E0515`（`NonView` / `Boxable` 的定制原因与修复提示，含约束别名组合提示）、`E0305`（留用范围）、`E0513`、`E0343`（新增独立分句：自动标记不可作 `dyn`，附录 F Q5）。
   - **`G-32` 回改 core/03 §3.3 第 131 行：** 以 core/02 §1 为准，视图不属于 `TrivialCopy`。这一条现在用 `TrivialCopy` 同时涵盖“纯视图、只含视图字段的记录、视图加按位复制字段的记录”，回改时要改写成“按位复制的值（`TrivialCopy` 或视图，以及由它们组成的记录）”一类表述，**保证 `E0207-N25`、`E0207-N28` 的判定结果不变**。如果做不到行为不变，停下（`NEED_HUMAN`）。
   - 规范里新写的示例要能被编译器解析（lessons 第 9 条）。
3. **编译器**（提案 §5.2，另加两项）
   - `predicates.ts`：`paramAnswer("isView")` 让 `TrivialCopy` 也排除视图，同步更新 `arenaStorable` 分支中“`TrivialCopy` 仍可实例化为视图”的注释与判定（`G-32` 取 A 的连带改动）；
   - `satisfiesTrait` 补齐 `NonView`、`Boxable` 与 `D231` 四个标记分支；
   - 定义处检查：泛型形参出现在 `heap` / `handle(own)` / `handle` / `borrow` / `borrow(mut)` 直接内层时要求 `Boxable`，出现在 `Vec` / `SlotBuf` / `SlotPut` 元素位时要求 `NonView`，缺约束在定义处报 `E0515`，并给出改写建议；
   - `checkViewContainer` 读约束，不再按 `viewParams` 一刀切误报 `E0203`（同时修好 `p04`）；
   - Q7-B′：放宽 `core_decl/index.ts` 中用户超 trait 的 `E0105`，只放行 `NonView` / `Boxable`（可用 `+` 组合）；`bound_alias.ts` 闭包加入“用户 trait 声明的标记超 trait”来源，`E40` 守卫同步；`impl Tr for X` 处校验 `X` 满足这些标记；
   - Q5：`dyn <自动标记>` 报 `E0343`；
   - Q2：具体 `Vec<str>` 等只报 `E0203`，不叠报 `E0515`。
4. **语料**（`compiler/tests/spec_corpus/`，正例要断言值，implementation_sop §5 G2）
   - 改写 5 个文件：`E0305-{N1,N2,P1,P2}` 迁为泛型类型别名形态，保留 `E0305` 覆盖；`struct Box<T: Boxable>` 的对应正反例补入 `E0515/`；`E0517-N4` 补 `<T: NonView>`。
   - 新增：覆盖提案 §4 表第 1～18 行（`p01`～`p14`、`r02`、`r08`、`w01`）；Q7-B′ 正反例（签名和默认方法体用 `Vec<Self>`、`<T: Rep>` 调用方免写；`impl Rep for str`、`trait Rep: A`、`trait Rep: Eq` 报错）；约束别名 `type Key = NonView + Eq + Hash`；`D231` 四个标记的正反例（具体类型、类型形参约束闭包、类型集逐候选）；Q5 `dyn NonView` / `dyn Send` 报 `E0343`、`dyn Eq` 合法。
   - 五维探针：本地、成员导入、模块限定、跨包同名异源、纯 `.jni` 蓝图（只给 `.jni` 的 `save<T: Boxable>`，调用方传 `str` 在调用点报 `E0515`）。
   - `p14_box_str_uaf` 的运行级验证：检查器拒绝；绕过检查器送 `jrt` 仍稳定报 `[UAF]`。
   - 回测清单（`regression_catalog.md`）按 spec_change_sop 第 5 步登记，`--catalog` 一致。
5. **撤回变异**（在导出副本上，每刀都要让新语料变红）：定义处 `Boxable` 检查、容器元素 `NonView` 检查、`D231` 的 `satisfiesTrait` 分支、Q7-B′ 闭包来源、Q2 去重、`paramAnswer` 的 `TrivialCopy` 分支。
6. **台账（只在状态列末尾追加，不删改原文）：** `D125`、`D128`、`D231` 追加 ` → **已修，待独立验收**`；`spec_gap_ledger.md` 的 `G-32` 追加 ` → **已回填，待独立验收**`。`D127`、`D232` 不动。

## 不做什么

- **不修 `D127`、`D232`：** 函数体内 `T?`（`r06`）、`TreeOnly` 经泛型代入（`r12`）、`T?` 实例化成 `handle?` / `dyn?`（`v01` / `v02`）都留在层 2，现状漏报保持不变。
- 不放开 `shared`、`arena`、`gc` 的特性门禁。
- 用户 trait 的超 trait 只放开 `NonView` / `Boxable`；`Send` / `Sync` / `TrivialCopy` 等不放开，用户 trait 之间的继承照旧禁止。
- 不做“签名良构蕴含约束”（附录 F Q6）：`fn f<T>(v: Vec<T>)` 仍要求显式写 `<T: NonView>`。
- 不改提案正文，不改 `tools/` 下的编排器和钩子脚本。

## 需要停下来问（`NEED_HUMAN`）

- `impact_scan` 出现 impact-predict 清单之外的变化，尤其是 33 个保活文件中有任何一个改变结果；
- `G-32` 回改无法保持 `E0207-N25` / `E0207-N28` 的判定不变；
- `TrivialCopy: NonView` 或 `paramAnswer` 的改动让既有语料改变结果；
- 规范卷之间、规范与本交接单之间出现矛盾（以规范和提案附录 F 为准，并报告）；
- `NonView` 与现有标识符冲突。

## 完成标准

1. **探针：** `p01`、`p03`、`p04` 按提案 §4 改写后零诊断（`p01`、`p03` 在 `jrt` 真执行并断言值）；`p02`、`p07`、`p08`、`p13`、`p14` 在定义处或调用点报 `E0515`；`w03`～`w05`、`w08`～`w10` 全部零诊断；`r08` 改写为 `trait Rep: NonView` 后零诊断；`p09`、`p11`、`p12` 结果不变。
2. **门禁（按实施 SOP §5 分档）：**
   - `cd compiler && node tools/regress.ts` 全部通过，且 `node tools/regress.ts --catalog` 一致；
   - `cd compiler && npm run typecheck` 0 错误；
   - `builtin-check`、`diag-check` 通过；
   - `node tools/preflight.ts --task T-20261122-p33-nonview-boxable --base origin/develop` 退出码 `0`。
3. **文档闭环：** 任务日志写全（实测数字、撤回变异、修法性质：根本解决）；台账按上面第 6 条只追加；本交接单文末追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261122-p33-nonview-boxable`（主题带 `[agy-code]` 前缀，结尾 `Agent: agy-code`、`Task: T-20261122-p33-nonview-boxable` 两行与 `Co-Authored-By` 连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`。

## 第 0 步核对补充（claude-acceptance，2026-11-22）

实施时一并做，不再折返重写第 0 步：

- 1. “哪些约束排除视图”只留一处判定：`predicates.ts` 的 `paramAnswer("isView")` 和 `ownership_checker.ts` 的 `viewParams` 不要各手写一份 6 个标记名的清单，改为都调用 `predicates.ts` 导出的同一个辅助函数，判据是“约束闭包含 `NonView`”（`Send` / `Sync` / `SharedValue` / `TrivialCopy` / `Boxable` 声明 `: NonView` 后，经 `bound_alias.ts` 传递闭包必然带上 `NonView`）。编码时实测确认 `builtin-sync` 把 `marker.jni` 的超 trait 写进了 `traitSupertraits`，并且 `markerNames`、`BcFn.typeParamBounds` 都含闭包后的 `NonView`。
- 2. 自动标记一律用生成集合 `AUTO_MARKER_TRAITS`（sync 后含 `NonView` / `Boxable`），Q5 的 `inDynTarget` 拦截和 `satisfiesTrait` 的自动标记分派都不手写 7 个名字。另补一条 `jrt` 运行级正例，覆盖 `<T: NonView>` 和 `<T: Rep>`（`trait Rep: NonView`），确认 JS 后端 `gen.ts:1669` 不为标记传字典，用户 trait 带标记超 trait 时调用约定正确。
- 3. `bounds.ts:297` 的 `Self` 收紧只对 `AUTO_MARKER_TRAITS` 生效；协议 trait 和用户 trait 保持现状放行（基准实测：trait 默认体 `same(self, o)` 调 `same<T: Eq>`，实现类型未实现 `Eq`，现状零诊断）。全面收紧不属本单范围；确需收紧时先停下报 `NEED_HUMAN`，或单独登记台账。
- 4. 结构体字段 / 枚举载荷里的具体视图（`struct Bad { v: Vec<str> }`、`{ v: heap str }`，基准实测零诊断）在 `bounds.ts` 直接报 `E0203`，可以做，与 Q2-A 及 core/03 §1.3 / §3.1 一致。要求：在任务日志和台账里明确写成“顺带关闭的既有漏报”；补字段、载荷两类正反例；`heap str` 字段复用 `bounds.ts:786-789` 已有的引用构造器载荷视图分支，不另起字段遍历器。
- 5. `G-32` 回改：core/03 §3.1 第 131 行要连公式 `¬TrivialCopy(Type(p))` 一起改写（改成“非按位复制：既非 `TrivialCopy` 也非视图及其按位组合”一类），并核对同卷 §3.3 第 157、159 行口径一致。`classifyStorage` 新增 `"param_unknown"` 时写明它在 `combineStorage` 中的优先级；在 `tests/predicates/run_tests.ts` 补 `W<T>`（含 / 不含具体 `unique` 字段）的 `UniqueMove`、`TrivialCopy`、`SharedValue` 三态单测；`trivialCopyBlame` 文案不变。
- 6. `BoundAliasContext` 构造点清单补上 `predicates.ts:28` 的 `FALLBACK_BOUND_ALIAS_CTX`，并写明缺 `userTraitSupertraits` 时按失败关闭处理（只会多拒、不会放过）。
- 7. 泛型别名使用点“展开后复走 `walkTypes`”时，复用现有的 `expandTypeAlias` / `subst` 代换，不要新写一份形参代换逻辑。


## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方：** `agy-code`（分支 `orch/T-20261122-p33-nonview-boxable`）
- **修法性质：** 根本解决（0 新增 `TEMP(...)` 标记、0 新增模块级可变状态、0 新增平行状态表）
- **核心产出：**
  1. **内建真值源与生成物**：`library/builtin/{marker,vec,slots,domains}.jni` 新增 `NonView`、`Boxable: NonView` 及 `Send`/`Sync`/`SharedValue`/`TrivialCopy: NonView`，为 `Vec`/`SlotBuf`/`SlotPut` 与句柄/guard 补全约束，运行 `builtin-sync` / `diag-sync` / `grammar-sync`，四项 `*-check` 零漂移。
  2. **规范同批切换与 `G-32` 回填**：更新 `next/00`、`next/01`、`core/01`、`core/02`、`core/03`（含 `G-32` §3.1 第 131 行与公式、§3.3 第 157 行，`E0207-N25/N28` 判定不变）、`core/04`、`next/08`。
  3. **编译器与第 0 步核对补充 #1～#7**：单源 `boundsExcludeView`、`AUTO_MARKER_TRAITS` 统一驱动 `satisfiesTrait`（同批修复 `D231`）与 Q5 `dyn` 拦截、定义处单入口 `checkRefCtorInnerBoxable` 与 `BASE_BUILTIN_INDEX.decls.structs` 容器检查（顺带关闭结构体字段与枚举载荷具体视图 `Vec<str>`/`heap str` 既有漏报，统一报 `E0203`）、Q7-B′ 用户标记超 trait 白名单与 `bound_alias.ts` 唯一闭包（同步 `E40` 守卫与 `blueprint_signature.ts`）、Q2-A 具体 `Vec<str>` 去重、泛型类型别名定义处豁免与展开点复用 `expandTypeAlias` 全检；同步修复 `gen.ts` `coerce()` 误对 `heap T` 拆盒定型的既有缺陷。
  4. **语料、探针与台账**：改写 5 个既有语料、新增 20 个 `spec_corpus` 用例（含 `jrt` 运行断言与五维多文件探针）、更新 `predicates/run_tests.ts`（21/21）、`builtins/run_tests.ts` 与 `soundness_matrix.ts`；R15 台账只追加更新 `D125`、`D128`、`D231` 与 `G-32`（`D127`、`D232` 不动）。
- **实测门禁：**
  - `cd compiler && node tools/regress.ts`：**40 / 40 通过**（`E16` `run 1752/1752`、`E19` `tsc 0 错误`、`E23`/`E24` 健全性缺陷 `0/0`、`E27`/`E28`/`E29` 异常 `0`、`E37` `14/14`、`E40` `0 绕过`）；
  - `cd compiler && node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `p14_box_str_uaf.jn`：`check` 报 `E0515` 拒绝，`run --unchecked` 稳定报 `[UAF]`；
  - 6 刀撤回变异（隔离副本）：**6 / 6 全部变红**；
  - `patch_census`：`S=51(0), F=22(0), T=6(0), R=270(-1), W=103(0), K=36(0), G=9(0)`。
- **未做 / 边界：** `D127`、`D232` 显式保留在层 2；未放开 `shared`/`arena`/`gc` 门禁；用户超 trait 仅放行 `NonView`/`Boxable`；未做 Q6 签名良构蕴含约束。
- **详细记录：** 见任务日志 [`docs/log/tasks/T-20261122-p33-nonview-boxable.md`](../log/tasks/T-20261122-p33-nonview-boxable.md)。

## 验收结论

- **结论：** 已验收
- **验收线：** claude-acceptance（`opus-high`），2026-11-22；验收对象 `96d3312e`
- **报告：** [`docs/tests/2026-11-22_p33_nonview_boxable_acceptance.md`](../tests/2026-11-22_p33_nonview_boxable_acceptance.md)；探针 [`2026-11-22_p33_nonview_boxable_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/results.txt)
- **门禁（主控实测）：** `regress --full` 40 / 40；`--catalog` 一致；`patch_census` `R 270（-1）`，其余列不变；`impact_scan` 预测外变化 0；新种子 fuzz `20280007` 健全性缺陷 0 / 0。
- **留出探针：** 五维共 63 个，应拒的全部拒绝，应过的全部通过（11 个 `jrt` 正例断言值）；健全性缺陷 0。
- **撤回变异：** 验收线另行设计 6 刀（`boxableType` 可空分支、`checkTraitImpl` 标记超 trait、Q5 `dyn` 拦截、类型集逐候选、`param_unknown`、`Self` 收紧），在门禁层全部变红。
- **修法性质：** 根本解决（与实施方自报一致）；台账 `D125` / `D128` / `D231` / `G-32` 只追加，核对通过。
- **非阻断提示（建议合入闭环时登记）：**
  1. 嵌套泛型别名 `HB2<str>`（`type HB2<T> = HB<T>`）报 `E0203`，规范写的是 `E0305`；程序照样被拒。
  2. `gen.ts` `coerce()` 的顺带修复只写在任务日志里，台账没有单独记录。
  3. `E0515-N44` 一个文件放 8 个子场景，`b8`（`UniqueMove` 拒无约束 `W<T>`）回退时语料不会变红，只靠谓词单测锁住；建议拆分。
  4. `bounds.ts` Q2-A 分支手写容器名单，建议复用 `GENERIC_NOMINAL_BUILTINS`。
