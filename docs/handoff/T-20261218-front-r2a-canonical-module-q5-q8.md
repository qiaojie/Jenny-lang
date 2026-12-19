# 任务交接单：`T-20261218-front-r2a-canonical-module-q5-q8`（前端重构 `R2a`：纯 `.jni` 全局声明表、三段式 Phase 2、`CanonicalModule` 唯一合并与 Q5/Q8）

- **任务 ID**：`T-20261218-front-r2a-canonical-module-q5-q8`
- **所属批次**：`B-20261218-front-r2-two-phase-ast`（Wave 2 第 1 单 `R2a`，前置 `R2b`、`R2c`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P0（前端声明统一重构的核心架构基石）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：**必填（`step0_required: true`）**——涉及 `module/package.ts`、`canonical_merge.ts`、`check_file.ts`、`blueprint_signature.ts`、`R05`/`R15`/`R03` 规范同步与全量内存适配器重构，开工前须先提交第 0 步设计卡（写明 `GlobalDeclTable` / `CanonicalModule` 类型定义、Phase 1/2a/2b/2c 时序、影子对拍方案与全仓触点表）过审后再改代码
- **必读与权威依据**：
  - 总计划：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)（§2.1、§2.3 Phase 0–2、§3.1 Q5/Q8、§4.1 字段归属真值表、§4.3、§5 `R2a`）
  - 关联台账：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D513`、`D515`）
  - 现行规范：[`R05`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R03`](../design/specs/reference/03_traits_and_generics.md)、[`R15`](../design/specs/reference/15_diagnostics_registry.md)、[`R08`](../design/specs/reference/08_ownership_and_borrowing.md)
  - 前置交接与复核留档：[`docs/tests/2026-12-16_front_r1_2_r05_checks_d497_acceptance_rework.md`](../tests/2026-12-16_front_r1_2_r05_checks_d497_acceptance_rework.md)（告知项 #1：`pub import` 按模块身份比对）、[`docs/log/tasks/T-20261216-front-r0-ledger-stdmath.md`](../log/tasks/T-20261216-front-r0-ledger-stdmath.md)（Q8 诊断码 `E0115` 口径）
  - 工程规范：[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 背景与目标

Wave 1（`R0` / `R1-1` / `R1-2`）已完成 `R05 §1` 规范收紧（Q1–Q4、Q6）与全仓 623 个包内夹具 `.jni` 存根补齐，如今包模式下所有对外模块均 100% 具备配对 `.jni`。

本单正式进入 **Wave 2 核心重构第 1 刀（`R2a`）**：
1. 落地 **Phase 1（100% 纯 `.jni` 解析 → 只读 `GlobalDeclTable`）** 与 **Phase 2a / 2b / 2c（独立 `.jn` 解析裁剪 → 全局依赖屏障 → 并行配对校验与唯一权威合并 `CanonicalModule`）**；
2. 以唯一真值源 `compiler/src/module/canonical_merge.ts#buildCanonicalModule` 取代旧的解析前 `mergePairedAst`，彻底消除入口与依赖两套分裂 AST 与 `check_file.ts:102-107` 按段重解析；
3. 落地此前依赖入口合并而延后的 **Q5（`impl` 关联类型绑定沿用 `.jni`，禁重述报 `E0317`，删 `buildImAssocView`）** 与 **Q8（对外可见类型的 `fn drop` 与对外 `impl Trait` 必在 `.jni` 声明，违者报 `E0115`，补全 `R05`/`R15` 规范文字）**；
4. 顺手根治并关闭 2 条高度同源基线缺陷：**`D513`**（删除 `module/package.ts` 中按源码文字比对的 `implEntityKey` 合并路径）与 **`D515`**（`.jni` 仅带解析期警告如 `W0304` 时不再跳过配对蓝图侧检查），以及处理 `R1-2` 告知项 #1（`pub import` 省略包名写法如 `case.sub` vs `sub` 改按解析后模块身份比对）。

---

## 2. 要做什么（严格按 `第 0 步设计卡 → plan → log → tests`）

### 2.1 规范同步（Q5 与 Q8，遵循 `spec_change_sop.md`）
1. **[`docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)（`R05 §1`）**：
   - **Q5=5A**：更新 `impl` 关联类型绑定规则（原 L27）——配对 `impl` 中已在 `.jni` 声明的 `type Name = Type`，`.jn` 无需重述（合并自动沿用 `.jni` 绑定，不再由 trait 检查报 `E0511`）；`.jn` 重述已声明绑定一律报 `E0317_DUPLICATE_NAME`；
   - **Q8**：明确配对模块中对 `.jni` 已声明对外可见类型（`pub`/`pkg` `struct`/`enum`/`error`）的 **`fn drop(own self)` 析构钩子**，以及实现对外可见 Trait（含内建 Trait）的 **`impl Trait for T`**，均须在 `.jni` 声明；仅写在 `.jn` 报 **`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`**（私有辅助方法与实现 `.jn` 私有 Trait 的 `impl` 仍留在 `.jn`）；
   - **`pub import` 比对**：明确按解析后的目标模块身份与成员名集合比对（兼容省略本包前缀写法）。
2. **[`docs/design/specs/reference/03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md)** 与 **[`docs/design/specs/reference/15_diagnostics_registry.md`](../design/specs/reference/15_diagnostics_registry.md)**：
   - 同步 `R03` 关联类型绑定配对沿用说明与 `R15` `E0115`/`E0317`/`E0511` 登记文字，运行 `diag-sync` 保持生成物一致（严禁手改 `.gen.ts`）。

### 2.2 前端两阶段装载与 `CanonicalModule` 唯一合并
1. **新增 `compiler/src/module/global_decl_table.ts`（或并入 `module/` 清晰分层）与 `compiler/src/module/canonical_merge.ts`**：
   - **Phase 1（100% 纯 `.jni`）**：
     - `1a`：包模式下仅解析全部 `.jni`（不打开任何 `.jn`）；无清单单文件模式通过统一内存/单文件适配器进入；
     - `1b`：统一写 `declKey` 身份戳，建立只读 `GlobalDeclTable`（含 `scope`、`modules`、`declByKey`、`aliases`、`edges`〔区分 `source: "jni" | "jn"`〕、`facadeExports`、`implIndex`、`implFilterFor`、`pkgGrants`）；`.jni` 顶层 `const` 标为 `unevaluated`（推迟至 Phase 3 求值）。
   - **Phase 2（三段式）**：
     - `2a`：逐个 `.jn` 独立解析，并传入本模块 `.jni` 声明视图 + 本 `.jn` 顺序前序增量视图执行第一类静态 `@spin if` 裁剪（引用跨模块常量时失败关闭）；
     - `2b`：**全局依赖屏障**：将裁剪后新露出的 `.jn` 私有 `import`（含 `std` 挂载）补载目标 `.jni` 至不动点，统一构建全图依赖边并校验 `E0502` / `E0504` / `E0505`；
     - `2c`：逐个模块查 `GlobalDeclTable` 做名字解析与 `blueprintSignatureMismatches`（落实 Q5、Q8、`pub import` 模块身份比对），校验通过后调用唯一真值源 **`buildCanonicalModule(bpDecl, implCore, resolved)`** 严格按计划 §4.1 字段归属真值表产出唯一 `CanonicalModule`：
       - 声明侧（`vis`、声明属性、`isConst`/`isIter`/`isAsync`/`isSpin`、`typeParams`/`params`/`variadic`/`ret`、`contracts`、`StructDecl`/`EnumDecl`/`ErrorDecl`/`TraitDecl`（含默认方法体）/`TypeAliasDecl`、`ImplDecl` 块头/属性/约束/`delegate`/关联类型绑定/公开关联常量、`ConstDecl`/`StaticDecl`、`pub import`）100% 取自 `.jni`；
       - 实现侧（实现属性 `@safe`/`@trusted`、`mask`、`decreases`、`body`、配对 `impl` 块中的 `.jn` 私有关联常量与私有辅助方法、模块私有声明与私有 `impl`）100% 取自 `.jn`；
       - `import` / `import c` 取两侧并集（去重并保留来源）；`jenny_test` 暂保留为独立段供 `R2b` 升级 `TestUnit`。
2. **统一磁盘与内存装载适配器**：
   - 为 `compiler/src/backend/js/corpus.ts` 与无清单单文件模式提供纯内存装载适配器，使磁盘包、无清单单文件、内存差分测试走同一条 Phase 1 → Phase 2 主干（删除 `corpus.ts:115-158` 平行自解析与 `sema/check.ts` 末段 `pkg === null` 平行配对检查分支）。
3. **清理与缺陷根治**：
   - **删除旧 `module/package.ts#mergePairedAst`**（同时彻底消除 **`D513`** 残留的源码文字 `implEntityKey` 合并路径）；
   - **删除 `check_file.ts:102-107` 按段重解析**，并彻底修复 **`D515`**（配对 `.jni` 仅含警告如 `W0304` 而无阻断错误时绝不跳过蓝图合并与检查，验证 `V8`、`V11` 探针全过）；
   - **删除 `blueprint_signature.ts#buildImAssocView`**（随 Q5=5A 落地自然退役，同步更新 `E0511-N7` 等相关语料）。

### 2.3 新旧管线影子对拍与回归锁
1. 在临时对比脚本或专项单测中执行**新旧管线影子对拍**：对比合并前后的诊断码集合、`FlowImpl`、效果集（对 Q5/Q8/`D513`/`D515` 带来的预期正向变化逐条记录解释，其余 0 意外差异）；
2. 补齐常驻单测与语料：
   - Q5：`.jni` 声明 `type Item = str`、`.jn` 省略后零诊断且双后端通过；`.jn` 重述报 `E0317`；
   - Q8：对外可见类型的 `fn drop` 与对外 `impl Trait` 仅写在 `.jn` 报 `E0115`，写在 `.jni` 后通过；私有类型/私有 Trait 的 `impl` 留在 `.jn` 通过；
   - `D513`（`K04` / `Q05` / `Q22`）、`D515`（`V8`、`V11` + 对照 `V9`、`V12`）、`R1-2` 告知项 `R09`（`pub import` 省略包名零误报）；
   - 架构不变量锁：验证修改模块 B 的 `.jn` 私有函数不改变模块 A 的 Phase 1 `GlobalDeclTable`；入口模块与依赖模块经同一 `buildCanonicalModule` 产出同构 `FnDecl`（零模块级可变状态，过 `E37`）。
3. 更新 [`docs/ledger/compiler.md`](../ledger/compiler.md)：将 `D513`、`D515` 标为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **不在本单改造 Phase 3 顺序、删除 `withStampRollback` 补齐遍或升级 `.jnsum` v3**（留给 `R2b`）；
- **不在本单删除后端/FV 中的 `lookupFnBlueprintDecl` 回查或 `resolveEffectiveFnContracts` 双侧合取**（留给 `R2c`，避免单单跨度过大，确保本单聚焦 Phase 1/2 与 `CanonicalModule`）；
- 不触碰 `D512`、`D516`（由并行批 `B-20261218-red-majors-d512-d516` 独立修复）。

---

## 4. 完成标准（实施方提交态实测）

1. 第 0 步设计卡经独立核对过审；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁 52/52 全绿 + `node tools/regress.ts --catalog` 一致；
4. 新旧管线影子对拍报告写入任务日志（诊断、`FlowImpl`、效果集差异全解释）；
5. `node compiler/tools/docs_audit.ts` 退出码 `0`、`patch_census` 记入日志；
6. `node tools/preflight.ts --task T-20261218-front-r2a-canonical-module-q5-q8 --base develop` 退出码 `0`；
7. 补全任务日志与本交接单末尾 `## 完成情况汇总`。

---

## 人工决策记录（Q1：第 0 步核对：两阶段装载、唯一合并与失败关闭清单的结构合格，Q8 影响面清单经独立扫描（1,224 对配对文件）吻合；）

- **选择：** A（按推荐口径放行（推荐）：事项一扩大到内建和外部类型，但豁免含 .jn 私有类型的 impl；事项二把 E0104 补到 drop 和 trait impl 方法；事项三不新增 E0115）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-18 12:33:53 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q1.md`

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（分支 `orch/T-20261218-front-r2a-canonical-module-q5-q8`）
- **主要提交**：
  - `c49bc1b91`：第 0 步全量扫描与结构设计卡（`docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md`）
  - `bd1d7a727`：前端重构 R2a 核心实施（规范 `R05`/`R03`/`R15` + `global_decl_table.ts` + `canonical_merge.ts` + `package.ts` 两阶段与 `loadPackageFromMemory` + `check_file.ts`/`sema/check.ts`/`corpus.ts` 切换 + `blueprint_signature.ts`/`syntax_checker.ts` Q5/Q8/`R09`/`E0104` + 语料与 `canonical_module_tests.ts`）
  - `7b8ea0fc0`：补齐合并 `ImplDecl` 方法体区间覆盖（修复 `H16_jni_test_method` `E0801`）与父包下无清单子包入口登记（修复 `E0305-N38/N39`）并同步 `impact-predict`
  - 本次收尾提交：台账 `docs/ledger/compiler.md`（`D513`/`D515` → 待验收）、任务日志实测记录与本完成情况汇总（纯文档，不触发代码漂移）
- **核心交付核对**：
  1. **Phase 1 纯 `.jni` 只读 `GlobalDeclTable` + 三段式 Phase 2**：新增 `compiler/src/module/global_decl_table.ts`，重构 `compiler/src/module/package.ts` 为 Phase 0 → Phase 1（100% 纯 `.jni`，零 `.jn` 接触）→ Phase 2a（`.jn` 独立解析、分离 `W*` 警告、第一类 `@spin if` 裁剪）→ Phase 2b（全局依赖屏障至不动点）→ Phase 2c（名字解析、`checkBlueprintPairing`、`buildCanonicalModule`），并提供统一磁盘/内存数据源适配器 `loadPackageFromMemory`，消灭 `backend/js/corpus.ts` 与 `sema/check.ts` 平行自解析与配对分支。
  2. **`CanonicalModule` 唯一合并与关闭 `D513`**：新增 `compiler/src/module/canonical_merge.ts`，彻底删除 `package.ts#mergePairedAst` 及其源码文字 `implEntityKey` 配对与“规则 B”兜底，`verify/syntax_checker.ts#implOwner` 改为失败关闭；按总计划 §4.1 合并 `FnDecl`/`ImplDecl`/`ImportDecl`（含 `E0114` 错配毒化不嫁接体 + 独立局部自检、M10 私有关联 `const`、`mask`/`decreases`、`jenny_test` 独立 `testSegs`）。
  3. **Q5=5A、Q8（决策 Q1=A）与 `R09`**：规范 `R05 §1`、`R03 §1.1`、`R15` 与代码/语料同批切换；`AssocTypeBinding` 沿用 `.jni`、`.jn` 重述报 `E0317`、单侧不新增 `E0115`；对外 `fn drop` 与对外 `impl Trait`（豁免含 `.jn` 私有类型）仅写 `.jn` 报 `E0115`；补齐 `.jni` 无修饰符 `fn drop` 与显式 trait `impl` 方法缺体 `E0104` 及 `fn drop` 的 `E0114`；`pub import` 按解析后目标模块身份比对并保留 `F1`。
  4. **关闭 `D515`**：删除 `check_file.ts#segmentFileAst` 二次解析，统一单次物理坐标解析，`W*` 警告分离至 `parseWarnings` 且 `check_file.ts` 三处同源放行条件改为 `!isWarningCode(d.code)`。
- **提交态验证实测（提交 `7b8ea0fc0`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 1018.2s，主控已入账）
    - `preflight`：通过；`impact_scan` 预测外变化 **0**（可比 7310，相同 7236，预测内新增拒绝 4、新增接受 5、其他变化 63）
    - `patch_census`：`S=108 F=45 T=7 R=214 W=173 K=39 G=13`（较 `develop` **0 增量**）
    - `regress.ts`：**52 / 52 全绿**（含 E16 3641/3641、E19 `tsc` 0 错误、E23/E24 0 健全性/审计缺陷、E34 0 新发现、E36 0 冲突、E37 9/9 一致、E43 0 违规、E49 26/26、E50 clang+gcc 91+4 全绿、E51/E52 30/30 + 75/75）
    - `regress --catalog`：一致
  - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3663 条 × 5 遍 + CLI 壳抽检 16 条，差异 0**（264.6s）
  - 影子对比（`FlowImpl` & `EffectReport`，`develop` vs `7b8ea0fc0` 导出副本）：**13 / 13 单元 0 分叉**
  - G4 撤回变异（导出副本 7 刀：M1、M2a/M2b、M3、M4、M5 FC-6、M6 FC-13、M7 FC-5）：**7 / 7（8 处）全部击杀**
- **台账与下游交接**：`docs/ledger/compiler.md` 中 `D513`、`D515` 已标为“待验收”；Phase 3 拆遍 / `.jnsum` v3 / `TestUnit` 留 `R2b`，双侧合取与 C99/M12 消费方清理留 `R2c`；详细说明见任务日志 [`docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md`](../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线与对象：** `claude-acceptance`，2026-12-18，`aa06553d`（基准 `dbb629e5`）
- **报告：** [`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance.md)
- **实测：** 主控 `regress --full` 52/52、`impact_scan` 预测外 0、两个新种子 fuzz 健全性缺陷 0。留出探针 77 格，不符 29 格，其中 24 格基线正确；D495 旧探针 141 格中 6 格回归；撤回变异 6 刀中 4 刀改变了行为而现有测试全绿。
- **返工清单（细节见报告 §2、§7）：**
  1. `.jni` 单独做名字解析时上报 `E0347`，不得借用 `.jn` 的私有名字或私有导入（`D01`～`D12`、`D03_jni`～`D05_jni`）。
  2. 合并键展开 `impl` 约束实参里的类型别名，与 `E0114` 比对同口径（`E12`、`E12a`，D495 的 `R15`、`R18`、`S1a`、`S1b`、`S2a`、`S2b`）。
  3. `.jni` 两个固有块对 `.jn` 一个块不得误报 `E0317`（`E01`、`E01a`）。
  4. `.jni` 的 trait `impl` 漏列必需方法须报 `E0511`（`E06`、`E06_jni`、`E11`）。
  5. `jenny_test` 效果桥接不得按裸方法名合并（`F01`、`F03`）。
  6. Q8 豁免按别名展开结果判断（`B05`、`B09`、`B10`、`B13`，`B11` 仍放行）。
  7. `E0104` 默认体豁免按 trait 声明身份判断（`C03`、`C05`）。
  8. 补常驻回归锁，含原始 `V8`、`V11`；变异 `X1`、`X3`、`X4`、`X5` 须变红；固有方法豁免补规范依据或删除。
  9. 更正任务日志里 `V8`/`V9`/`V11`/`V12` 与影子对拍范围的说法；返工后重放 D494、D495、D496 的 `.jnp` 探针。
- **台账：** `D513`、`D515` 本轮不关闭；新登记基线既有的 `D521`、`D522`，不要求本单修。
- **返工完成后：** 在本文末追加 `## 完成情况汇总（返工）`。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（分支 `orch/T-20261218-front-r2a-canonical-module-q5-q8`）
- **返工提交**：
  - `99dbe572f`：返工根治独立验收 F1–F8（14 文件：纯 `.jni` 独立名字解析上报 `E0347` + 禁借用 `.jn` 私有名字/导入与禁叠报 `E0114`、`canonImplBoundsSuffix` 展开约束实参及错误域普通类型别名、多 `.jni` 固有块预认领消假 `E0317`、配对 trait `impl` 按 `.jni` 侧 `bpDeclaredFnNames` 恢复 `E0511`、`spec_purity.ts` 按语义 `impl` 键桥接效果、Q8 私有别名按展开结果判断、`syntax_checker.ts` 按 trait 声明身份查默认体并删除无规范依据的 X5 固有方法豁免、`canonical_module_tests.ts` 扩充至 15 项）
  - `0005fe267`：Phase 2a 新增无 `.jni` 模块后触发 Phase 2b 重建只读 `globalDeclTable` 且 `pureJniPackageScope` 对现存无 `.jni` 模块返回 `unloaded`（消除 `H05` 叠报假 `E0347`，`impact_scan` 预测外归零）
  - `1684a5022`：同步 `compiler/tests/core/typed_core_tests.ts` 的 `NON_CHILD_KEYS` 断言纳入 `bpDeclaredFnNames` 与 `bpTargetUnresolved`
  - 本次纯文档收口提交：更新任务日志 §11（含 F9 更正声明与提交态实测）、台账 `docs/ledger/compiler.md`（`D513`/`D515` 只追加返工与更正轨迹，保持“待验收”）及本完成情况汇总（不触碰代码，PREFLIGHT 复用 `1684a5022` 入账结果）
- **提交态验证实测（提交 `1684a5022`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 671.4s，主控已入账）
    - `preflight`：通过；`impact_scan` 预测外变化 **0**
    - `patch_census`：`S=108 F=45 T=7 R=213 W=173 K=39 G=13`（较基准 **0 增量**）
    - `regress.ts`：**52 / 52 全绿**（含 E9 `canonical_module_tests` 15/15、E16 3641/3641、E19 `tsc` 0 错误、E31 22/22、E37 9/9、E40 0 绕过、E43 0 违规、E49 28/28、E50 clang+gcc 91+4、E51/E52 全绿）
    - `regress --catalog`：一致
  - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3663 条 × 5 遍 + CLI 壳抽检 16 条，差异 0**（耗时 355.0s）
  - **全量留出探针重放**：
    - 本单 77 格验收探针（`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes`）：**76 / 77 符合**（全部 F1–F7 相关的 28 格回归与漏报全部消除；唯一 1 格 `C09a` 因按 `R05 §1` 与决策 Q1=A 删除无规范依据的 X5 固有方法豁免，实测报 `E0104,E0317`）
    - D494 探针：**258 / 258，不符 0**
    - D495 探针：**141 / 141，不符 0**（含 `R15`/`R18`/`S1a`/`S1b`/`S2a`/`S2b` 及原始 `V8`/`V9`/`V11`/`V12` 全符合）
    - D496 探针：**129 / 129，不符 0**
  - **导出副本撤回变异**：对照基线 15/15 全绿，变异 `X1`、`X3`、`X4` 与 `M-F1`～`M-F7`/`M-F6b` **10 / 10 全部击杀变红**；`X5` 已按规范删除并由 `#15` `C09a` 反向锁死必报 `E0104`。
- **台账与文档更正（F9）**：已在任务日志 §11.2 与台账 `D515` 轨迹末尾只追加更正首轮对 `V8`/`V9`/`V11`/`V12` 与影子对拍范围的表述；`D513`/`D515` 保持“待验收”待独立验收复核关闭。详情见 [`docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md`](../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md)。

## 复核结论

- **结论：** 不通过（待用户裁定）
- **验收线与对象：** `claude-acceptance`，2026-12-18，`eb803e62`（基准 `dbb629e5`）
- **报告：** [`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework.md)
- **实测：** 主控 `regress --full` 52/52、`impact_scan` 预测外 0、两个新种子 fuzz 健全性缺陷 0。首轮 77 格探针不符 0，D494、D495、D496 旧探针不符均为 0；本轮新增 88 格，不符 21 格，基线全部正确。
- **不通过的原因：**
  1. **G1（返工引入，健全性）：** `.jni` 写空块 `impl`、`.jn` 覆写有默认体的方法时，不再核对签名。`M01` 在 C99 上实跑出现 double free，`L01_run` 在 `jrt` 上 `illtyped`。基线与首轮都报 `E0511`。
  2. **G2（与首轮 F1 同一根因）：** `.jni` 的契约、常量初值、不变式、默认体仍能用 `.jn` 的私有方法和私有关联常量，下游也能读私有关联常量，共 11 格。
  3. **G3（次要）：** `J07`、`J81` 叠报。
- **待用户裁定：** 同一根因连续两轮出现，按铁律 5 停下。推荐先写结构方案，说明合并后由哪一处负责只看 `.jni` 的全部检查，再修 G1～G3。验收条件见报告 §6。
- **台账：** `D513`、`D515` 实现已核对正确，因整单未通过暂不关闭；新登记基线既有的 `D523`（🔴）、`D524`。

---

## 人工决策记录（Q2：R2a 返工复核不通过，待用户裁定：首轮 77 格探针与 D494/D495/D496 旧探针不符均为 0，但新增 88）

- **选择：** A（先写结构方案，再修 G1～G3（推荐））；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐修复
- **拍板人与时间：** human，2026-12-18 18:16:58 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q2.md`

## 第 0 步核对补充（claude-acceptance，2026-12-18）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 答复确认项 1（externalView + FC-R2-7）：同意采用方案 A1。对外视图由 `buildCanonicalModule` 单点构造，覆写方法复用 `canonical.core` 的 `FnDecl`，拿不到实际提供者的摘要时回退保守 `FlowContract`。编码时同时遵守下面第 6～8 条。
- 答复确认项 2（J42）：同意两码并报 `E0115,E0511`，不改 `cases.jnp`。这是两处独立违例，重放口径按“164/165 匹配 + J42 预期差异”写。除 J42 外再有任何不符，一律按未通过处理，不得并入预期差异。
- 答复确认项 3（CTFE `[P.C]u8` 连带修复）：同意按实施 SOP §4.3 纳入本单。依据写 R05 §1（无修饰项模块内私有）、R15 `E0344` 行（数组长度不是合法常量表达式）和 R19 §3.3 第 3 条（跨模块求值从配对 `.jn` 读函数体）。实测下游写不存在的 `[P.NOPE]u8` 现在就报 `E0344`，选码与现行一致。若实际改动明显超出约 30 行的小改动门槛，或下面第 5 条的正例保不住，就停下上报，不要硬塞。
- 更正卡内期望码：本地 `.jni` 写 `[const { P.C }]u8` 实测报 `E0105`（R05 §1 / R19 §3.1 禁止蓝图写 `const {}`），不是 `E0344`。§12.2 第 6 行、§12.3.4、FC-R2-8 和回归第 4 组第 ③ 例须写明：该写法的 `E0344` 反例只放在下游 `.jn`，`.jni` 侧期望 `E0105`。
- CTFE 门控不得误伤经 `const fn` 的合法间接求值。卡里写“`const { ... }` 块为 undefined”只适用于顶层；`const fn` 体内嵌套的 `const {}` 必须继承外层调用帧的模块键。以下写法当前副本实测均为 check 零诊断且 jrt 可运行，请全部加为正例：① `pub const fn` 体内写 `const { P.C + PK }`，下游用于常量和数组长度；② `const fn` 体内写类型位 `[P.C]u8`（`makeEvalConstInt` 每次新建求值环境，没有调用帧，最容易漏）；③ `.jn` 私有结构体的 `invariant` 读私有常量，经 `const fn` 构造；④ 固有 `pub const fn P.g()` 调私有 `const fn` 再读私有常量，下游写 `[P.g()]u8`；⑤ 两模块有同名私有常量且 `const fn` 互调；⑥ 泛型函数与泛型方法体内写 `[P.C]u8` / `[P.C]T`，下游实例化。另加一个求值次序反例：同一 `.jni` 先写 `pub const K = get_c()` 再写 `[P.C]u8`，当前双入口 0 诊断，修后双入口都须报 `E0344`，防止常量缓存绕过门控。
- 切换 `sema/check.ts` 装载集时注意对象比较：现在依赖定型和补齐遍都用 `allPkgCores.filter((f) => f !== coreOf(x.file))` 排除模块自身（第 255、347 行）。换成 externalView 后这个比较恒为真，会把模块自己的对外视图也装进来。请改为按 `LoadedModule` 排除自身。第 654 行 `checkMissingEnsures` 也在用 `allPkgCores`，应继续取完整 `canonical.core`，不要整体替换该变量。
- externalView 的构造要求：每个模块只构造一次、引用稳定；按 `stampModuleIdentity` + `registerCanonicalCore` 登记；结构体、枚举、trait 等也复用 `canonical.core` 的同一对象，因为 `decl_index.ts` 的 invariant 合并按 `StructDecl` 对象身份去重，换对象会重复合并。externalView 绝不能推入 `coreFiles` / `blueprintFiles`，避免重复发射。`impl` 块成员需过滤，必然新建 `ImplDecl`，请确认没有跨文件集按 `ImplDecl` 对象身份匹配的消费点。
- `unharvestedImplModKeys` 要写明判定口径：当前依赖收获循环只因 `parseDiags` 非空而跳过，`pairClean === false` 的模块实际仍会收获。请定义清楚哪些情形算未洁净。没有 `.jn` 的纯 `.jni` 模块、内建蓝图和标准库模块不得误列为未收获，否则合法使用 trait 默认方法的代码会被保守契约误拒。补一条正例：依赖为纯 `.jni` 模块、空块盖章并使用默认体，下游零诊断。
- 更正卡内形式化验证断言：§12.3.2 第 6 行和 FC-R2-3 写的“`fnByDecl` 100% 对象全等命中”与实测不符。当前副本中，下游 `@verify` 函数调用配对依赖的 `pub fn inc`，`check` 为 0 诊断，`jenny verify` 却报 `FV_UNSUPPORTED_CONSTRUCT`“找不到被调函数 `inc` 的模块索引记录”。从代码看，`prepareCheckedCoreProgram` 对每个依赖重新运行 `runFrontendCore`，推入的很可能不是入口定型时引用的那批节点，externalView 复用对象解决不了这一点。编码期请用同一探针对照 `develop`：若 `develop` 能通过，属本单退化，必须修好；若 `develop` 同样失败，登记台账，归后续单。两种情况都不得写成“已对齐”，日志按实测更正。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方与日期：** `agy-code`，2026-12-18
- **返工 2 代码最终提交：** `0c9b09e0c`（前序：`3edb8abab`、`5dca3ccd0`；详细改动与实测见 [`docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md`](../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md) §12～§13）
- **核心改动（全部根本解决，无临时补丁）：**
  1. **G1 健全性根治**：彻底删除 `ImplDecl.bpDeclaredFnNames` 旁路，解耦 `.jni` 侧完整性（不变量 B）与 `canonical.core` 主遍全成员签名/契约核对（`checkTraitImpl`），覆写带默认体 trait 方法必检（`L01`～`L05`/`L09`/`L10`/`L13`/`M01b` 恢复 `E0511`，`L06`/`J43` 通过）。
  2. **架构不变量 A（方案 A1 `CanonicalModule.externalView`）+ `FC-R2-7` + `D524`**：在 `buildCanonicalModule` 单点构造只读对外投影 `externalView`（复用 `canonical.core` 主声明与合并后 `FnDecl` 对象、剥除 `.jn` 私有项与私有固有成员、保留配对 trait `impl` 中对 trait 已声明方法的 `.jn` 覆写），下游一律经 `externalViewOf` 消费；同步为 `ownership/origin.ts#calleeKey` 增加 `overrideKey` 优先与 `unharvestedModKeys` 保守 `FlowContract` 失败关闭防线（纯 `.jni`、内建、`std` 纯蓝图绝不误列）；为 `PackageScope` 新增只读布尔谓词 `hasPrivateMember` 保 `E0504-N3` 不叠报 `E0347`。
  3. **架构不变量 B（本模块 `.jni` 自足隔离遍）**：在 `sema/check.ts` 对 `cloneCoreFileForCheck(bpSourceCore)` 执行单点纯 `.jni` 声明检查遍，不写回 `GlobalDeclTable`、按 `code@file:line:col` 去重，统一拦截 `.jni` 越权访问 `.jn` 私有成员与 `.jni` 侧 trait impl 完整性（`J01`～`J03`/`K01_jni`/`K05`～`K07`/`K11`/`N01`/`N02`/`N04`/`K04`/`N03` 恢复 `E0339`，`J42` 双入口并报 `E0115,E0511`）。
  4. **G3 防叠报与单一坏类型遍历**：`bpHeadUnresolved` 消除 `J07` 多报 `E0317`（不设 `malformed`），`resolver.ts` 将 `badImports` 并入 `erroredTypes` 消除 `J81` 多报 `E0114`；`core/ast.ts` 导出唯一 `typeExprHasTypeName` / `errorSpecHasTypeName` 替换三处重复副本并补齐 `syntax_checker.ts` 错误域遍历。
  5. **CTFE `[P.C]u8` 基线既有泄漏连带根治（`FC-R2-8`，SOP §4.3）**：`constPrivateConsts` 与 `ConstIntIndex` `extraImplFiles` 私有常量分桶均按纯词法 `sameConstSourceFile(refSpan, declSpan)` 收口（零 `node:path` 依赖过 `E43`），同步使 `unameOfKey` 对已有 `名字~模块` 形式幂等；封堵本地 `.jni` / 下游 `[P.C]u8`（含缓存次序反例）与 `[const { P.C }]u8`（`.jni` `E0105` / 下游 `E0339,E0355`），保留全部 6 类 `const fn` 合法正例并双端通过。
  6. **常驻回归与台账**：`canonical_module_tests.ts` 扩至 21 项（覆盖 G1～G3、`D524`、`J41`/`J20`/`J23`、2 例 `FlowImpl` UAF 反例 + 对照/正例 + 纯 `.jni` 默认体正例、跨模块 `spec_purity` 反例、CTFE 4 反例 + 6 正例、2-依赖同名私有声明探针）；`docs/ledger/compiler.md` 为 `D513`/`D515` 追加返工 2 轨迹、为 `D524` 更新为待验收并追加“已修，待独立验收”、领号新登记 `develop` 基线既有缺陷 **`D525`**（跨模块 `jenny verify` `FV_UNSUPPORTED_CONSTRUCT`）。
- **提交态实测结果（基于代码最终提交 `0c9b09e0c`）：**
  - `node tools/orchestrator.ts verify`：✅ **通过**（耗时 963.6s，已由主控入账；`regress` **52 / 52**、`regress --catalog` **一致**、`impact_scan` **预测外 0**、`patch_census` `S=108 F=45 T=7 R=213 W=173 K=39 G=13`、`formal_check` SKIP）。
  - 本单 **165 格验收探针**重放（未改动只读 `cases.jnp`）：**164 / 165 匹配**，唯一不符为核对答复 #2 已确认的预期差异 **`J42`**（实测 `E0115,E0511` vs `cases.jnp` 冻标 `E0115`）；除 `J42` 外 **0 不符**。
  - 历史 `.jnp` 探针全量重放：**D494 258/258（0 不符）**、**D495 141/141（0 不符）**、**D496 129/129（0 不符）**。
  - 导出副本撤回变异（`git archive 0c9b09e0`）：**9 / 9 全部击杀**（`Y3`、`Y8`、`M-G1`、`M-G2a`、`M-G2b`、`M-G3a`、`M-G3b`、`M-FlowImpl`、`M-CtfePriv`）。

---

## 复核结论

- **结论：** 不通过（待用户裁定）
- **验收线与对象：** `claude-acceptance`，2026-12-18，`63371d28`（基准 `dbb629e5`），返工 2 复核
- **报告：** [`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework2.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework2.md)
- **实测：** 主控 `regress --full` 52/52、`impact_scan` 预测外 0、两个新种子 fuzz 健全性缺陷 0。原有 165 格探针与 D494、D495、D496 旧探针不符均为 0，G1～G3 点名格全部修好；本轮新增 35 格，不符 4 格，另有跨包 3 格不符。
- **不通过的原因（H1，返工 2 引入，健全性）：** 依赖模块的 `.jn` 私有固有方法与下游 trait `impl` 的方法同名时，检查器看不到它，按下游实现或默认体定型；后端仍按名派发到私有方法。`S01`、`X03`、`X04` 在 C99 上实跑出现 double free，`R03`、`S04`、`S05`、`X02` 在 `jrt` 上 `illtyped`。基线与上轮都不会执行这些程序。
- **待用户裁定：** 规范没有写明私有固有方法对其他模块算不算方法提供者。三种口径见报告 §6，推荐 A（同包按 `IT-4` 字面算，跨包不算，后端按已解析的 `impl` 派发）。H1 与上轮 G1 同属“检查器与后端的方法提供者不一致”，按铁律 5 停下，定下口径后先改结构方案再实施。
- **台账：** `D513`、`D515`、`D524` 的点名格都符合，因整单未通过暂不关闭；`D350`、`D408` 追加基线既有的新现象，没有新领编号。

---

## 人工决策记录（Q3：返工 2 复核不通过，待用户裁定。上轮 G1～G3 的点名格全部修好：原有 165 格探针不符 0（J42 期望已按第 ）

- **选择：** A（同包算提供者，跨包不算，后端按已解析的 impl 派发（推荐））；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-18 21:45:23 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q3.md`

## 第 0 步核对补充（claude-acceptance，2026-12-18）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 答复确认项 1（`R04` 与 `S02`）：同意。按 R03 §1.5 IT-4 的提供者次序和 Q3 = A，同包私有固有方法算提供者，所以 `S02` 取 `5`，同包 `R04` 为 `ok`，跨包 `R04_xpkg` 报 `E0511`。`cases.jnp` 由验收线在验收时同步，实施方不改。重放口径为：`R04` 与冻标不同属预期差异，`S02` 仍按“已登记”公开实测；除此之外任何不符都按未通过处理。
- 答复确认项 2（`D350`）：同意随本单根治，并把 `h02`、`h02b`、`X01`～`X05` 锁入常驻回归。台账只追加“已修，待独立验收”，关闭与严重等级由验收线和用户定。
- 答复确认项 3（R03 增补）：只同意私有部分。Q3 裁定的对象是“私有固有方法”，没有提到 `pkg`。IT-4 增补句只写“模块私有固有方法”，删去“（及 `pkg`）”。`inherentMethodCoversTraitImpl` 对跨包 `pkg` 固有方法须维持现状（算提供者），不得返回 `false`。当前副本实测：依赖包 `pkg fn hid(self) -> i64`，下游空块盖章必需方法，`check` 零诊断、jrt 与 C99 都通过；按卡内公式会变成 `E0511`，默认体同签名时取值也会由 `5` 静默变成 `42`。请把“跨包 `pkg` 固有方法算不算提供者”登记为待用户裁定，不阻塞本单。补三条回归锁现状：同签名空块得 `5`、必需方法空块通过、签名不符报 `E0511`。
- 答复确认项 4（落点 `core/ast.ts`）：同意。该文件已在 `JRT_ALLOWED_SRC_FILES` 中，`runtime/jrt.ts` 现在也已从它导入，无需改 E43 白名单。
- 写明“涵盖”的算法：IT-4(e) 要求固有 `impl` 的目标模式单向涵盖 trait `impl` 的目标 `τ`，所以各处都须按 trait `impl` 的目标模式判断，不能按调用点的具体实例类型判断。卡内唯一函数只看模块键和可见性，没有这一半；mono、C99、jrt 若用具体类型匹配，仍会与检查器分叉。当前副本实测：依赖包 `impl W<i64> { pub fn hid(self) -> bool }`，下游 `impl<T> My for W<T> {}` 用默认体 `-> i64`，`check` 零诊断，jrt `illtyped`，C99 得错值；私有方法换成 `pub fn hid(own self)` 的版本，C99 报 `free(): double free detected`。两格都须进常驻回归，修后零诊断且双端走默认体。
- 同包覆盖提供者的登记不得扩大可见范围。卡内 #1 登记的是 `{ entity: h, fn: hm }`，而 `pickProvider` 按 `entity.target` 匹配接收者；私有 `impl<T> W<T>` 会让只给 `W<i64>` 盖章的 trait 也对 `W<u8>` 生效。当前 `W<u8>.hid()` 正确报 `E0339`，必须保住。匹配须同时满足 trait `impl` 的目标，并加两条回归：未盖章实例直接调用报 `E0339`，已盖章的 `W<i64>` 经泛型调用得私有方法的值。
- `bpClone` 一律传 `[]` 需核实：同一种 `R04` 写法放进 `c2.jni`（空块盖章必需方法，由同包另一模块 `bx.jn` 的私有方法提供），当前副本 `check c2.jni` 与 `check c2.jn` 都报 `E0511`，而卡内要求 `main.jn` 里的 `R04` 为 `ok`。请先用同一探针对照 `develop`。若 `develop` 为零诊断，自检遍应传入同包其他模块的文件，只排除本模块自己的 `.jn`；若 `develop` 本来就报错，保留 `[]` 并在日志写明。按实测结果加回归，`J41`、`J42` 不得退化。
- 补齐消费点清单：① `backend/lower/index.ts` 约 444～466 行另有一份默认体登记，供 `gc_guards.ts` 使用，且生成的 `LowerMethodInfo` 没有填 `implId`；要按 `(implModKey, traitDeclKey)` 匹配，这个文件必须列入“改”。② `backend/c99/emit_decl.ts` 的 `findManualTraitMethod` 对 `Hash`、`Eq`、`Ord`、`Clone`、`Default`、`Display`、`Debug`、`FmtWrite` 接受 `traitKey === null` 的同名方法，须逐项给出改或不改的理由。③ `gc_cycle_graph.ts` 与 `blueprint_signature.ts` 各自调用 `buildIndex`，须写明各自的输入和结论。④ `sema/check.ts` 的补齐遍也要写明是否传 `samePkgInherentFiles`。
- 效果推导不能只改默认体补齐处。`effect_inferencer.ts` 的调用点仍按“类型名.方法名”查 `methodsByType`：返回类型推断取第一个候选，其余站点对全部候选连边。补入默认体后，依赖包的私有方法与下游默认体会同时成为候选，可能推错返回类型并漏掉后续调用的效果，也可能把无关私有方法的效果算到下游。请让具体调用按已解析的提供者选择，或写明为何只会保守多算。补探针：跨包私有方法与下游方法返回类型不同，且对返回值继续调用带 `IO` 的方法。
- 补两类派发探针并进常驻回归，当前副本都失败：① trait 默认体内部调用 `self.hid()`，依赖包有同名私有方法，现在 `check` 零诊断、jrt `illtyped`、C99 得错值；FC-R3-4 的 6 类调用点没有写明默认体内的抽象 `Self`，请补上。② 泛型静态调用 `T.mk()`，依赖包有同名私有关联函数，现在 jrt 通过、C99 得错值。
- 补撤回变异：① 把“涵盖”改回按具体实例类型匹配，第 5 条两格须变红；② 去掉同包覆盖对 trait `impl` 目标的匹配，第 6 条 `W<u8>` 一格须变红；③ 让跨包 `pkg` 固有方法返回 `false`，第 3 条回归须变红；④ 撤回 `borrow_cfg/build.ts` 的同包覆盖检查，须有一条返回借用视图的 `S02` 变体变红。
- 更正卡内文字：§14.6 写 `impact-predict`“三个数组均为空”，与 §7 实际代码块不符，该块有新拒绝 4 项、新接受 5 项和数十项其他变化。应改为“沿用 §7 现有清单，本轮不新增条目”，不要清空或改写 §7 代码块。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方与日期：** `agy-code`，2026-12-18
- **返工 3 代码最终提交：** `f0d9f4cb1`（前序：`aee360f8b`、`762d379be`、`6231abc56`；详细设计、消费点审计与实测记录见 [`docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md`](../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md) §14～§15）
- **核心改动（全部根本解决，无临时补丁）：**
  1. **单一方法提供者判定（Q3 = A + IT-4(e)）**：在 `compiler/src/core/ast.ts` 导出全仓唯一 `inherentMethodCoversTraitImpl`（`pub`/`pkg` 维持现行口径返回 `true`，模块私有固有方法仅在同模块或同非空 `pkgId` 包内返回 `true`、跨包返回 `false`）及 `traitDeclKeyOfImpl`；在 `compiler/src/sema/type_subst.ts` 实现 `inherentImplCoversTraitImpl`（刚性形参单向目标模式涵盖判定）；检查器、包级重叠检查、`borrow_cfg`、`effect_inferencer`、`mono`、C99、`js/gen` 与 `runtime/jrt.ts` 全链路共享同一判定，零 `E43` 白名单改动、零新增模块状态。
  2. **双后端按已解析 `impl` 派发与稳定调用点注解（彻底消除 H1 并根治 `D350`）**：`CallInst` 新增稳定字段 `implModKey`/`traitDeclKey`/`viaDefault`（覆盖全部 7 类调用点含默认体内抽象 `Self` 与泛型静态 `T.mk()`）；`js/gen.ts` + `runtime/jrt.ts` 通过 `defineTraitImpl` 与 `DispatchHint` 按三段式派发；`lower/index.ts`、`gc_guards.ts`、`mono.ts`、`c99/emit_call.ts`、`c99/emit_decl.ts`（`findManualTraitMethod` 统一覆盖全部 8 项内建 trait）按稳定键精确单态化与发射，彻底移除无条件固有优先。
  3. **同包隔离边界与跨模块签名核对**：`decl_index.ts` 将同包私有固有覆盖仅挂在目标 trait `impl` 解析结果下，不扩大裸成员可见范围（`W<u8>.hid()` 仍报 `E0339`）；`decl_check.ts#checkPackageImplOverlap` 增跨模块覆盖签名核对使 `S05` 在 `check main.jn` 即报 `E0511`；`sema/check.ts` 对 `bpClone` 传入排除本模块 `.jn` 的同包固有文件使 `c2.jni` `R04` 与 `develop` 一致（`J41`/`J42` 零退化）；`effect_inferencer.ts` 调用点按已解析提供者筛选。
  4. **规范、台账与常驻回归同步**：`docs/design/specs/reference/03_traits_and_generics.md` §1.5 `IT-4` 仅补记模块私有固有方法跨包不充当提供者与按已解析 `impl` 派发的明文；`canonical_module_tests.ts` 扩至 **28 / 28** 双端用例（补锁同包 `R01`～`R05`/`S01`～`S05`/`gen_cov`/`c2.jni R04`、`S02` 借用流反例、跨包 `X01`～`X05`/`R04_xpkg`/`dyn`/同名私有 trait/算符/默认体 `self.hid()`/泛型静态 `T.mk()`、`D350`(`h02`/`h02b`)、IT-4(e) `it4e_bool`/`it4e_own`、跨包 `pkg` 3 条回归、效果推导链式 `IO` + 自动派生 `Hash`、以及 `R09`/`R52` 锁死 `Z1`/`Z3`）；`docs/ledger/compiler.md` 为 `D350` 更新为待验收并追加“已修，待独立验收”轨迹、`D513`/`D515`/`D524` 追加返工 3 重验轨迹；`docs/ledger/spec_gap_ledger.md` 经 `ledger_seq.ts` 领号新登记 **`G-66`**（跨包 `pkg` 固有方法是否算提供者，待用户裁定）。
- **提交态实测结果（基于代码最终提交 `f0d9f4cb1`）：**
  - `node tools/orchestrator.ts verify`：✅ **通过**（耗时 985.1s，已由主控入账；`regress` **52 / 52**、`regress --catalog` **一致**、`impact_scan` **预测外 0**、`patch_census` `S=108 F=45 T=7 R=213 W=173 K=40(+1) G=13`、`formal_check` SKIP）。
  - **跨包 5 格（`run_xpkg.mjs compiler`）**：**5 / 5 全部通过**（`X01`～`X04` 双端 0/0/0、`X05` `E0339`）。
  - **本单 200 格（`run_probes.mjs compiler`，未改动只读 `cases.jnp`）**：**199 / 200 精确匹配**，唯一差异为核对答复 #1 确认的预期差异 **`R04`**（实测 `ok` vs 冻标 `E0511`）；`S02` 双端实测返 **`5`**；除 `R04` 外 **0 不符**。
  - **历史 `.jnp` 探针全量重放**：**D494 258/258（0 不符）**、**D495 141/141（0 不符）**、**D496 129/129（0 不符）**。
  - **导出副本撤回变异（`git archive f0d9f4cb1`）**：**11 / 11 全部击杀**（`Z1`、`Z3`、`M-Q3-SamePkg`、`M-Q3-CrossPkg`、`M-Q3-JrtDispatch`、`M-Q3-C99Dispatch`、`M-Q3-OverlapCheck`、`M-IT4e-Cover`、`M-SamePkg-Scope`、`M-Xpkg-Pkg`、`M-Borrow-S02`）。

---

## 复核结论

- **结论：** 不通过（待用户裁定）
- **验收线与对象：** `claude-acceptance`，2026-12-19，`7ecee547`（基准 `dbb629e5`），返工 3 复核
- **报告：** [`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework3.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework3.md)
- **实测：** 主控 `regress --full` 52/52、`impact_scan` 预测外 0、两个新种子 fuzz 健全性缺陷 0。本单 200 格（`R04`、`S02` 期望按 Q3=A 改）、跨包 5 格与 D494、D495、D496 旧探针不符均为 0，H1 已修好；本轮新增 41 格，不符 6 格。
- **不通过的原因：**
  1. **H2（返工 2 引入，返工 3 未修，健全性）：** 依赖包内一个模块写空块 `impl`、由同包另一模块的私有方法提供实现时，下游包的检查器仍按默认体推算。`T01`、`T04`、`T40` 零诊断后在 `jrt` 报 `UAF`，`T39` 漏报 `E0801`；基线都能拒绝。
  2. **`D350` 残留（基线既有，值错误）：** 依赖包的私有 `@operator("==")` 仍会被下游比较选中，`T47` 双端不一致，`T15` 双端都错。
- **已验证定位：** `sema/check.ts#samePkgInherentFilesFor` 只传当前包的实现文件。副本里改为传全部包后，H2 四格恢复拒绝，专项套件 28/28；试改没有提交，也没有跑全量回归。
- **待用户裁定：** 同类问题连续三轮出现，按铁律 5 停下。推荐按已验证的定位直接修，并补全包组合覆盖表；验收条件见报告 §6。
- **台账：** 新登记基线既有的 `D526`、`D527`；`D350` 有残留，`D513`、`D515`、`D524` 因整单未通过，均暂不关闭。

---

## 人工决策记录（Q4：返工 3 复核不通过，待用户裁定：上轮的 H1 已修好，实施方报的探针数字都能复现；但依赖包内部由私有方法盖章时，下游包）

- **选择：** A（按已验证的定位直接修，并补全包组合覆盖表（推荐））；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-19 02:35:17 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q4.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方与日期：** `agy-code`，2026-12-19
- **返工 4 代码最终提交：** `41bfac0a3`（详细改动、全量 `(E, S, M)` 包组合 5 维覆盖矩阵与实测记录见 [`docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md`](../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md) §16）
- **核心改动（全部根本解决，无临时补丁）：**
  1. **H2 根治（Q4 = A）**：`compiler/src/sema/check.ts#samePkgInherentFilesFor` 与 `compiler/src/backend/js/gen.ts` 就地定型同步改为传入所有非 `curMod` 的有包模块核心文件（仍严格排除 `curMod` 自身保不变量 B / `J41`/`J42`，是否同包统一由 `core/ast.ts#inherentMethodCoversTraitImpl` 裁定），使下游包检查器看到依赖包内部同包私有覆盖，`T01`/`T04`/`T39`/`T40` 全部恢复拒绝。
  2. **`D350` 跨包私有 `@operator("==")` 残留根治**：`compiler/src/backend/lower/mono.ts` 向 `recordDerivedTrait` 透传 `callerModKey` 并将模块私有固有算符隔离至 `|priv|<modKey>` 槽不污染 `baseOpKey`；`compiler/src/backend/c99/emit_decl.ts` 的 `tryFindMonoOperator` 与 `ensureEqFn` 按调用方模块键与 `inherentMethodCoversTraitImpl` 过滤跨包私有 `==`（且支持同程序内外并存）；`compiler/runtime/jrt.ts#eq` 与 `builtin("eq")` 将调用方 `modKey` 经 `recHint` 递归透传至外层结构体/枚举/视图/元组字段；`T47`/`T15` 及同程序内外并存双端全通过。
  3. **`(B, A, A)` C99 泛型约束覆写查找根治**：`compiler/src/backend/lower/mono.ts#enqueueForTraitHit` 直接将合法固有覆盖登记至 `ctx.coveredTraitMethods`，`compiler/src/backend/c99/emit_call.ts` 直接查表不再对 `callInst.implModKey === undefined` 回退到调用方 `callerModKey`。
  4. **全量 `(E, S, M)` 包组合覆盖与常驻回归锁**：`compiler/tests/sema/canonical_module_tests.ts` 扩至 **32 / 32**（新增 #29～#32，锁入 `T01`/`T04`/`T39`/`T40`/`T42`〔锁 `V6`〕、`T47`/`T15`、`T25`〔锁 `V4`〕与 `(A,A,A)`/`(B,A,A)`/`(B,B,A)`/`(C,B,A)` 全部 4 类可达组合 × 签名/借用/契约/效果/取值 5 维完整矩阵）；`docs/ledger/compiler.md` 为 `D350`/`D513`/`D515`/`D524` 追加返工 4 状态轨迹。
- **提交态实测结果（基于代码最终提交 `41bfac0a3`）：**
  - `node tools/orchestrator.ts verify`：✅ **通过**（耗时 996.4s，已由主控入账；`regress` **52 / 52**、`regress --catalog` **一致**、`impact_scan` **预测外 0**、`patch_census` `S=108 F=45 T=7 R=213 W=173 K=40(+1) G=13`、`formal_check` SKIP）。
  - **本单 241 格（`run_probes.mjs compiler`）**：**合计 241 格，待验侧不符 0**。
  - **跨包 5 格（`run_xpkg.mjs compiler`）**：**5 / 5 全部通过**。
  - **历史 `.jnp` 探针全量重放**：**D494 258/258（0 不符）**、**D495 141/141（0 不符）**、**D496 129/129（0 不符）**。
  - **导出副本撤回变异（`git archive 41bfac0a3`）**：**6 / 6 全部击杀**（**`V4`**、**`V6`**、`M-H2`、`M-Eq-Mono`、`M-Eq-Jrt`、`M-Baa-C99Cov`）。

## 复核结论

- **结论：** 不通过（待用户裁定）
- **验收线与对象：** `claude-acceptance`，2026-12-19，`24a03ed8`（基准 `dbb629e5`），返工 4 复核
- **报告：** [`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework4.md`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework4.md)
- **实测：** 主控 `regress --full` 52/52、`impact_scan` 预测外 0、两个新种子 fuzz 健全性缺陷 0。本单 241 格、跨包 5 格与 D494、D495、D496 旧探针不符均为 0，H2 已根本修好，`V4`、`V6` 撤回后变红；本轮新增 50 格，不符 14 格。
- **不通过的原因：**
  1. **H3（本单引入，类型健全性）：** 类型在自己包里写的私有 `@operator("==")`，经 std 或别的包的 `T: Eq` 泛型比较时不生效，退回逐字段比较。`U42`、`U43`、`U47` 零诊断后在 `jrt` 报 `illtyped`，`U06`、`U07`、`U38`、`U41`、`U48` 双端结果错误；基线双端都正确。`jrt` 一侧由返工 3 引入，上轮复核漏测。
  2. **H4（返工 4 引入，值错误）：** 依赖包和 `app` 都比较同一外层类型时，C99 上依赖包内的比较会丢掉私有 `==`（`U31`、`U33` 基线正确）。
- **已验证定位：** H4 出在 `mono.ts#recordDerivedTrait` 的去重键没有带调用方所在包，副本里补上后 6 格全部通过；试改没有提交，也没有跑全量回归。
- **待用户裁定：** 私有 `==` 对其他包是否有效，`R03 §1.2` 没有写明。同类问题已连续四轮，按铁律 5 停下。推荐把它与 `impl Eq` 同等对待，对外类型必须写进蓝图；返工条件见报告 §6。
- **台账：** 没有新增条目；`D350`、`D513`、`D515`、`D524` 暂不关闭。

---

## 人工决策记录（Q5：返工 4 复核不通过，待用户裁定。上轮的 H2 已根本修好，T01、T04、T39、T40 恢复拒绝，V4、V6 撤回后）

- **选择：** A（与 impl Eq 同等对待：对外类型的 == 必须写进蓝图，只写在 .jn 报 E0115；不对外的类型仍可私有；每个类型只有一个 ==，在任何包里都用它（推荐））；动作：resume（→ STEP0_IMPL）
- **说明：** @operator("==") 与 impl Eq 同等纳入 Q8 E0115（含 .jn 私有类型的目标同样豁免），规范同步补写。做减法：只删除 == 与派生 Eq 的按调用方包过滤及包参数；普通方法派发的 Q3=A 过滤（私有固有方法跨包不算提供者）必须保留。另须在本单内修复一处本单引入的回退：依赖包有 pub struct W<T>，.jn 写 impl Eq for W<K>（K 为 .jn 私有类型），下游比较 W<i64> 时 develop 报 E0339，现在零诊断且 C99 编译失败；对外视图须保留“该类型已有显式 Eq”的信息（R03 IT-8），并加进常驻回归。提供者多处推算的结构债不在本单扩改，留给手动单 T-20261219-front-r2a-post-provider-debt-design。
- **拍板人与时间：** human，2026-12-19 12:03:57 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q5.md`

## 第 0 步核对补充（claude-acceptance，2026-12-19）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【答确认项 1：同意口径，但格数须更正】只读 `cases.jnp` 不改，由验收线验收时同步。预期差异应为 20 格，不是 12 格：除卡中所列，还有 U03、U04、U08、U29、U32、U35、U44、U45，它们同样是对外类型仅在 `.jn` 写 `@operator("==")`。实测依据：把这 20 格的 `==` 等价改写成已受 Q8 管辖的 `impl Eq` 后，从原入口检查全部出现 `E0115`，其中 U44、U46 为 `E0115,E0339`，其余 18 格只有 `E0115`。编码期按“20 格预期差异 + 其余 271 格 0 不符”汇报，并逐格写实测码；出现这 20 格以外的差异要停下说明。
- 【答确认项 2：同意纳入】依据是 Q5=A 的“对外类型的 == 必须写进蓝图”和 R03 §1.2 的“经 trait 默认体织入的 @operator("==") 同样等价”，属于已拍板裁定的直接推论。边界：只针对含 2 参 `@operator("==")` 的 `.jn` 私有 trait，目标为对外可见的名义类型；不含 `==` 的私有 trait 照旧留在 `.jn`。目标是内建类型（如 `impl PrivEq for i64 {}`）时本单不新增报错，因为 Q5 文字和卡中拟补的规范文字都只写“对外（可见）类型”。请加一个 `i64` 目标的对照例，锁住不误报。
- 【规范补写须消除自相矛盾】R05 §1 Q8 现文有“不含 `.jn` 模块私有 Trait”和“实现 `.jn` 私有 Trait 的 `impl` 仍留在 `.jn`”，R15 的 `E0115` 行也写“不含 `.jn` 私有 Trait”。补写时要在这几处原句上直接加例外（含 `@operator("==")` 且目标为对外可见类型的除外），不能只在后面追加一句。
- 【答确认项 3：同意】按包分缓存整体删除后 `K1` 不适用，改用 5 刀新变异。再补 2 刀：① 单独撤掉 `const_eval.ts` 对 `hiddenExplicitEqDeclKeys` 的合入，`const {}` 比较用例须变红；② 把下一条的“只收豁免目标”放宽回全收，对外类型只报 `E0115` 的用例须变红。
- 【必改：`hiddenExplicitEqDeclKeys` 只收豁免目标】§17.3.3 现写法收集全部被剥离的 `.jn` `impl Eq` / `==`，与 §17.4 “只报 `E0115`”的预期矛盾。临时原型实测：全收时上述 20 格有 16 格不再只报 `E0115`（多出 `E0339`，部分还有 `E0515`）；只收目标含 `.jn` 私有类型的 impl 后只剩 U44、U46，`W<K>` 例仍正确报 `E0339`。收集条件请与 Q8 的豁免判定共用 `typeMentionsPrivateDecl`，不要另写一套。已报 `E0115` 的写法不收。
- 【必改：路径 A 不得误拒蓝图已声明的 trait 实现】`.jni` 有 `pub trait Df { @operator("==") fn same(...) {...} }` 和空块 `impl Df for P {}`，`.jn` 在配对块里覆写 `same`：现状零诊断且双端正确，蓝图也已写明该类型有 `==`。按卡面 `!bpFns.has(`${key}.${m.name}`)` 判断会误报 `E0115`。请限定：配对 trait impl 中，覆写该 trait 已声明的方法（口径同 `canonical_merge.ts` 的 `allowedTraitOverrideNames`）不报；路径 A 主要管固有 impl。该写法加进常驻正例，双端都要跑。
- 【答确认项 4：有条件同意一并带上 `explicitDebug`】实测：依赖包 `.jn` 写 `impl Debug for W<K>`，下游以 `W<i64>` 传给 `T: Debug`，现状零诊断；同样代码放在单模块报 `E0515`。R03 第 116 行写明只有“包内未对目标类型头手写 `impl Debug`”才自动合成。请先在 `develop` 基线上复测这个跨包例：基线报 `E0515`，说明是本单引入的同类回退，按 SOP §4.3 一并修，并加 1 个用例；基线也是零诊断，则不扩单，登记台账留后续。两种情况都在日志写明基线实测结果。
- 【IT-8 用例补充】#34 除 `impl Eq for W<K>`、`==` 变体、别名、双依赖同名外，再补两例：`.jn` 私有 trait 含 `==` 对 `W<K>` 实现；同包另一模块比较 `W<i64>`。两例都应报 `E0339`。另确认 `W<K>` 自己的 `==` 在依赖包内仍可用，并双端通过。
- 【减法收尾自查】`==` 不再写 `|priv|` 槽后，`emit_decl.ts#tryFindMonoOperator` 中 `opCall` 精确键查不到的情形也要能回落到 `baseOpKey`；`mono.ts` 登记的键与 C99 读取的键须逐一对应，并在日志列表说明。再加一个同包例：无蓝图的模块给同包对外类型写私有 `==`，由另一模块比较。该例现状双端通过，减法后不得退化。
- 【影响面预测】同意不新增条目。本次扫描 `library`、`compiler`、`docs`、`benchmarks`、`formal` 共 1605 对配对文件，`.jn` 单侧写 `==` 的仅 `E0801-N14`、`E0801-P4`，目标都是 `.jn` 私有类型，应保持不变。请把扫描目录的口径补进日志（卡中只写了 `library` 和 `spec_corpus`），编码后以主控 `impact_scan` 为准。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方与日期：** `agy-code`，2026-12-19
- **返工 5 代码最终提交：** `1b11f0ee5`（完整设计、键对照表、核对补充 #1～#10 逐项核对与实测记录见 [`docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md`](../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md) §17～§18）
- **核心改动（全部根本解决，无临时补丁）：**
  1. **决策 Q5 = A：`@operator("==")` 纳入 Q8 `E0115` 并同步三卷规范**：`compiler/src/frontend/blueprint_signature.ts` 复用 `core/operator_attr.ownOperatorOf`，对配对模块中对外可见用户名义类型的 2 参 `@operator("==")`（固有 `impl` 与 `.jn` 私有 Trait 两条路径）未在 `.jni` 声明时报 `E0115`；目标含 `.jn` 私有类型与内建目标（如 `i64`）豁免，配对 trait `impl` 覆写 trait 已声明默认体方法不误报；同步更新 `R03 §1.2`、`R05 §1`（含原句直接加例外消矛盾）与 `R15` `E0115` 行。
  2. **做减法消除 H3/H4（保留普通方法与非 `==` 算符 Q3 = A 语义）**：删除 `mono.ts`（`recordDerivedTrait` `callerModKey` 参数与 `==` 过滤/`|priv|` 隔离）、`c99/emit_decl.ts`（`ensureEqFn` `::pkg@` 按包拆分缓存）与 `runtime/jrt.ts`（`eq` 的 `recHint` 及 `==#2` 调用方 `modKey` 过滤与 `builtin("eq")` `hint` 透传）；`U06`/`U07`/`U38`/`U41`/`U42`/`U43`/`U47` 7 格 H3 双端全通。
  3. **修复 `R03 IT-8`（`W<K>` 显式 `Eq` 与 `Debug`）同类回退**：在 `develop` 基线导出副本实测确认 `impl Debug for W<K>` 报 `E0515`（本单返工前为 0 诊断），属同类回退；在 `core/ast.ts`、`canonical_merge.ts`（仅收集 Q8 豁免目标，共用 `typeMentionsPrivateDecl`，不收已报 `E0115` 项）、`decl_index.ts` 与 `const_eval.ts` 中通过 `externalView.hiddenExplicitEqDeclKeys`/`hiddenExplicitDebugDeclKeys` 单源恢复下游 `E0339`/`E0515` 与编译期 `const_eval` 拒绝。
  4. **常驻回归锁与台账更新**：`compiler/tests/sema/canonical_module_tests.ts` 扩至 **34 / 34**（更新 #30 补蓝图版双端正例与无蓝图同包私有 `==` 正例；新增 #33 锁 H3 7 格与 Q8 路径 A/B/`i64`/配对默认体覆写边界；新增 #34 锁 `R03 IT-8` 7 子场景含 `const_eval` 与 `Debug`）；`docs/ledger/compiler.md` 为 `D350`/`D513`/`D515`/`D524` 追加返工 5 轨迹（关闭留待独立验收）。
- **提交态实测结果（基于代码最终提交 `1b11f0ee5`）：**
  - `node tools/orchestrator.ts verify`：✅ **通过**（提交 `1b11f0ee`，耗时 `1141.3s`，已由主控入账；`regress` **52 / 52**、`regress --catalog` **一致**、`impact_scan` **预测外 0**、`patch_census` `S=108 F=45 T=7 R=213 W=173 K=40(+1) G=13`、`formal_check` SKIP）。
  - **专项单测与守卫**：`tsc --noEmit` 0 错、`typed_core_tests` **22 / 22**、`canonical_module_tests` **34 / 34**、`state_guard` 9/0、`lower_import_guard` 159 文件 0 违例。
  - **本单 291 格（`run_probes.mjs compiler`，只读 `cases.jnp` 未改动）**：除 Q5 = A 预期的 **20 格**（`U44`/`U46` 报 `E0115,E0339`，其余 18 格 `T15`/`T47`/`U01`–`U04`/`U08`/`U29`/`U31`–`U36`/`U45`/`U48`/`U50`/`U51` 纯 `E0115`）外，**其余 271 格 0 不符**（含全部 7 格 H3 `U06`/`U07`/`U38`/`U41`/`U42`/`U43`/`U47` 双端通过）。
  - **跨包 5 格（`run_xpkg.mjs compiler`）**：**5 / 5 全部通过**。
  - **历史 `.jnp` 探针全量重放**：**D494 258/258（0 不符）**、**D495 141/141（0 不符）**、**D496 129/129（0 不符）**。
  - **导出副本撤回变异（`git archive 1b11f0ee5`）**：**7 / 7 全部击杀**（`M-Q5-E0115`、`M-Q5-PrivTraitEq`、`M-Q5-JrtEq`、`M-Q5-C99Eq`、`M-IT8-ExtView`、`M-IT8-ConstEval`、`M-IT8-ExemptOnly`；`K1` 因按包缓存逻辑已随 Q5 = A 整段删除而不适用）。

## 复核结论

- **结论：** 不通过（待用户裁定）
- **验收线与对象：** `claude-acceptance`，2026-12-19，`e3f3d059`（基准 `aab29a0a`），返工 5 复核
- **报告：** [`docs/tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md`](../tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework.md)
- **实测：** 主控 `regress --full` 52/52、`impact_scan` 预测外 0、两个新种子 fuzz 健全性缺陷 0。H3、H4 已根本修好；原有 291 格（20 格期望按 Q5=A 改）、跨包 5 格与 D494、D495、D496 旧探针不符均为 0；本轮新增 37 格，不符 10 格。没有发现内存或类型缺陷。
- **不通过的原因：**
  1. **Q5 点名的回退没有修全（本单引入）：** 公开 trait 的默认体带 `==`、`.jn` 写 `impl Df for W<K> {}` 时，下游比较 `W<i64>` 零诊断，基线报 `E0339`（`V02`、`V04`、`V07`、`V31`～`V33`）。
  2. **`E0115` 漏一种写法：** 目标是对外类型、只有 trait 实参是私有类型时不报（`V12`、`V35`、`V36`）；其中 `V35` 基线报 `E0801`，现在零诊断。`R05 §1` 的豁免原句与 `R03 §1.2` 新增文字冲突。另有 `V13` 多报一个 `E0339`。
- **已验证修法：** 见报告 §3.3，副本里专项套件 34/34、相关 57 格不符 0；试改没有提交，也没有跑全量回归。
- **待用户裁定：** 再返工一轮只做这处小改（推荐），或登记台账后交给后续手动单、本单直接收尾。
- **台账：** 新登记基线既有的 `D528`、`D529`；`D350`、`D513`、`D515`、`D524` 暂不关闭。

---

## 人工决策记录（Q6：返工 5 复核不通过，待用户裁定。上轮的 H3、H4 已根本修好，没有发现内存或类型缺陷；原有 291 格（20 格期望）

- **选择：** B（登记两处台账，交给手动单 T-20261219-front-r2a-post-provider-debt-design，本单直接收尾）；动作：resume（→ ACCEPTING）
- **说明：** 同意按 B 直接收尾：R2a 零健全性缺陷且 819 格全绿，将两处公开 trait 默认 == / 仅 trait 实参私有边角正式登记台账，连同 D528/D529/G-66 统一交由紧随其后的手动单 T-20261219-front-r2a-post-provider-debt-design 从结构上根治
- **拍板人与时间：** human，2026-12-19 15:56:34 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q6.md`

## 复核结论

- **结论：** 已验收
- **验收线与对象：** `claude-acceptance`，2026-12-19，代码提交 `1b11f0ee5`（基准 `aab29a0a`），返工 5 之后按决策 Q6=B 收尾
- **报告：** [`docs/tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework2.md`](../tests/2026-12-19_front_r2a_canonical_module_q5_q8_acceptance_rework2.md)
- **实测：** 上次复核后只改了 `docs/`，沿用主控 `regress --full` 52/52、`impact_scan` 预测外 0、两个新种子 fuzz 健全性缺陷 0。本单 328 格：符合 280，已登记或仅观察 48，不符 0。
- **关闭台账：** `D350`、`D513`、`D515`、`D524`，关闭条件本轮逐条抽跑通过。
- **按 Q6=B 转手动单的遗留：** 新登记 `D530`（公开 trait 提供的 `==` 没有进入对外视图标记，漏报 `E0339` / `E0515`）和 `D531`（仅 trait 实参私有时漏报 `E0115`，`R05 §1` 与 `R03 §1.2` 冲突）。两条都不是内存或类型缺陷，修法已在临时副本验证。
- **后续：** `D528`～`D531` 与 `G-66` 交 `T-20261219-front-r2a-post-provider-debt-design`；该单正文尚未写入 `D528`～`D531`，已在 `docs/plan/todo.md` 加待办提醒。
