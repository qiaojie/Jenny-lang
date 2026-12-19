# 任务交接单：`T-20261219-front-r2p-impl-provider-table`（前端重构前置单 `R2p`：统一只读提供者解析表 `ImplProviderTable` 生产与全链路消费同批切换）

- **任务 ID**：`T-20261219-front-r2p-impl-provider-table`
- **所属批次**：`B-20261219-front-r2p-impl-provider-table`（独立前置单，按 2026-12-19 用户拍板 **P5 = A** 插在 `R2a` 之后、`R2b` 之前；`R2b` 开跑前门禁保持至本单验收合入）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P0（彻底根治 `R2a` 连续四轮暴露的“检查器/借用/效果/GC/双后端/`fv` 各自推算提供者”结构性债务，解锁 `R2b` 与 `R2c`）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：**必填（`step0_required: true`）**——涉及中立层 `impl_pat.ts` 下沉、`sema/impl_providers.ts` 单次结算表、5 层消费全切换、`E43` 守卫新增与 `R03`/`R05`/`R15` 规范同步，开工前须先提交第 0 步设计卡过审
- **权威上位依据（唯一口径）**：
  - 已拍板架构设计：[`docs/plan/2026-12-19_impl_provider_table_design.md`](../plan/2026-12-19_impl_provider_table_design.md)（2026-12-19 用户拍板 **P1–P5 全选 A**）
  - 探针与复现包：[`docs/tests/2026-12-19_impl_provider_table_probes/cases.jnp`](../tests/2026-12-19_impl_provider_table_probes/cases.jnp)（49 格）、[`docs/tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn`](../tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn)、[`docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp`](../tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp)（328 格）
  - 现行规范：[`R03`](../design/specs/reference/03_traits_and_generics.md)、[`R05`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R15`](../design/specs/reference/15_diagnostics_registry.md)
  - 关联台账：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D190`、`D477`、`D478`、`D521`、`D522`、`D526`、`D528`、`D529`、`D530`、`D531`）、[`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md#g-66)（`G-66`）
  - 工程规范：[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 背景与已拍板规则（P1–P5 全选 A）

`R2a` 已合入 `develop` 并建立 `CanonicalModule`，但目前全仓共有 14 处（含 11 个直接调用 `inherentMethodCoversTraitImpl`/`inherentImplCoversTraitImpl` 的文件）各自从原始 AST 重算“某个 `impl Trait for τ` 的方法或算符究竟由谁提供”。按已拍板设计 [`2026-12-19_impl_provider_table_design.md`](../plan/2026-12-19_impl_provider_table_design.md)，本单**同批完成生产与全链路消费切换**（绝不留“表已建好、后端仍自行推算”的中间态），并同步落地已拍板的 4 条语言规则：

1. **P1（`G-66` = A）**：依赖包的 `pkg` 固有方法与模块私有固有方法一致，**只在同包内**充当 `trait impl` 的提供者，跨包不算提供者（同步更新 `R03 §1.5 IT-4` 与 `canonical_module_tests.ts` 第 26 项；不触碰 `D76` 直接调用点可见性）；
2. **P2（`D528` = A）**：禁止下游包经自定义 `trait`（含默认体或 `impl` 写出体）给外部类型或内建类型提供 2 参 `@operator("==")`，与直接写 `impl Eq` 同报 **`E0513`**（同步更新 `R03 §1.2` 与 `R15` `E0513`，不影响 `+` 等其余 13 个算符；同步更新 `canonical_module_tests.ts` 第 33 项④的 `impl PrivEq for i64` 期望为 `E0513`；封堵 `fv_h2` 击穿已证明 `@verify` 契约的漏洞）；
3. **P3（`D531` = A）**：目标类型为对外可见名义类型（经别名展开且目标不含 `.jn` 私有类型）时，即使只有 trait 实参含私有类型，2 参 `@operator("==")` 亦不得藏于 `.jn`（一律报 **`E0115`**；同步修订 `R05 §1` 与 `R15` `E0115`，消除与 `R03 §1.2` 的文字冲突）；
4. **P4（`D477` = A）**：trait 方法带 `@operator`、在 `impl` 块中由不带 `@operator` 的固有方法（`IT-4` 第 ② 顺位）满足时，**算符属性随 trait 声明**，算符调用该固有方法（同步更新 `R03 §1.2` / `§1.5 IT-4`，使 `==` 与 `.eq()` 一致，同时根治 `R2a` 引入的 `jrt` `coverInh bridge` 回归及 `OA3`–`OA5` 泛型算符不可执行问题）。

---

## 2. 本单必须交付的核心内容

### 2.1 规范与生成物同步（`R03` / `R05` / `R15`）
- 按 P1–P4 同步更新 [`R03 §1.2` / `§1.5 IT-4`](../design/specs/reference/03_traits_and_generics.md)、[`R05 §1`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R15 §2`](../design/specs/reference/15_diagnostics_registry.md)（`E0115`、`E0513`），运行 `cd compiler && node src/jenny.ts diag-sync` 保持生成物一致（严禁手改 `.gen.ts`），确保 `E15` `spec_audit` 零漂移。

### 2.2 中立层下沉与 `ImplProviderTable` 单次结算（`E43` 合规）
1. **中立层模式匹配下沉（核验约束 #1）**：
   - 将 `compiler/src/verify/decl_check/impl_pat.ts`（及其所依赖的纯类型键函数）下沉至中立层 `compiler/src/sema/impl_pat.ts`（原路径可做兼容重导出或直接清理迁移，并顺手评估退役 `compiler/tools/lower_import_guard.ts` 中 `BACKEND_JS_WHITELIST` 第 2 条 `gen.ts -> verify/decl_check/impl_pat.ts`）；
   - 将新增中立模块 `src/sema/impl_pat.ts` 与 `src/sema/impl_providers.ts` 同步登记进 `compiler/tools/lower_import_guard.ts` 的 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`，确保 `backend/lower/**`、`backend/c99/**`、`backend/js/**`、`verify/**`、`fv/**`、`frontend/**` 合法单向导入且无任何反向导入 `verify/`。
2. **新增 `compiler/src/sema/impl_providers.ts`（由 `sema/user_eq.ts` 演进/整合）**：
   - 将 `inherentMethodCoversTraitImpl` 与 `inherentImplCoversTraitImpl` 定义直接从 `compiler/src/core/ast.ts` 迁入 `compiler/src/sema/impl_providers.ts` 并删除 `core/ast.ts` 旧导出（核验约束 #2）；
   - 按设计文档 §3.2–§3.5 落地稳定键（`ImplKey` / `FnKey`，与 `GlobalImplEntry.canonicalKey` / `.jnsum` v3 同算法、表内不含 AST 引用，内存旁挂 `FnKey → FnDecl` 对照）、`ImplEntry`（含 `exposure: "external" | "hidden"`、`status: "ok" | "reported"`、`slots`、`assoc`）、`ProviderSlot`（`kind: "own" | "inherent" | "default" | "missing"`、`providerFn`、`op`）、`autoDeriveBlocked`（`eq` / `debug`）；
   - **无函数体的 `impl` 方法不计为 `own`**，继续回落 ② 固有 / ③ 默认体（关闭 `D522`）；
   - **关联类型查询带泛型代换（核验约束 #3）**：查询 `ImplEntry.assoc` 时同步返回/应用 `matchPat` 产出的类型实参代换表，供具体关联类型投影使用；
   - **双入口隔离**：检查入口（带查询方 `(pkgId, modKey)`）只暴露可见条目与 `autoDeriveBlocked` 布尔标记（绝不外泄私有名字），执行入口暴露全部条目（含 `hidden`）；
   - **结算时机与独立入口复用**：在 `sema/check.ts` 调用 `stampPackage(pkg)` 之后、首个模块进入 `decl_check` 之前，对全部已装载模块的 `CanonicalModule.core` 整包结算一次（天然关闭 `D529` 与 `D530`），结果挂在 `LoadedPackage` 上（零模块级可变状态，过 `E37`），`prepareCheckedCoreProgram`、`inferEffects`、`check_file.ts` 等入口共享同一份；无包单文件模式对当前文件集合结算；
   - **AST 注解补全（关闭 `D190`）**：为 `CallInst` 与算符调用节点补充 `providerFn`（检查期可确定时直接写入；依赖泛型形参的留空，单态化/运行期代入具体类型后调用同一组查询函数 `providerOf` / `selectImpl` / `selectOperator`）。

### 2.3 五层消费者全量切换与旧推算代码彻底删除
严格按设计文档 §3.6 五步同批切换并删除旧推算：
1. **检查器 / 蓝图 / 常量求值**：`verify/decl_check/{decl_index,decl_rules,bounds,operators}.ts`、`frontend/blueprint_signature.ts`、`sema/const_eval.ts` → 删除 `samePkgInherentFilesFor` 及其全链路透传参数、`constPrivateExplicitEq`、`const_eval.ts` 的独立 `explicitEqTypes`（关闭 `D478`）、`canonical_merge.ts` 的 `hiddenExplicitEqDeclKeys` / `hiddenExplicitDebugDeclKeys` 临时标记（关闭 `D530`/`D531`）；
2. **效果 / 借用 / GC**：`verify/effect_inferencer.ts`、`verify/borrow_cfg/{build,types}.ts`、`verify/gc/gc_cycle_graph.ts` → 删除各自默认体补齐与覆盖判定、删除 `selectImplNodes` 筛空退回全部候选分支；
3. **降级与 C99**：`backend/lower/{index,gc_guards,mono}.ts`、`backend/c99/{emit_call,emit_decl}.ts` → 删除 `findCoveringInherentInMono` 与 `|inh|` 等键槽重复推导；按 `implKey` 查关联类型绑定（关闭 `D521`、`D526`；见第 3 节控瘦条款）；
4. **`jrt` 生成与运行时**：`backend/js/gen.ts`、`runtime/jrt.ts` → 由 `gen.ts` 查 `ImplProviderTable` 向生成代码下发解析好的槽位（`runtime/jrt.ts` 严禁导入 `sema/impl_providers.ts`，严守 `JRT_ALLOWED_SRC_FILES`）；删除 `findCoveringInherent`、`samePkgInherents`、`coverInh` 占位与 `derefCover`；
5. **形式化验证 `fv/`**：`fv/{call_graph,adt,vir_lower}.ts` → 改读 `ImplProviderTable` 执行入口，删除 `buildConservativeUserEqHeads` 冗余保守口径。
6. **新增常驻 `E43` 守卫规则（`compiler/tools/lower_import_guard.ts`）**：强制断言 `inherentMethodCoversTraitImpl` 与 `inherentImplCoversTraitImpl` 全仓仅允许出现在 `src/sema/impl_providers.ts` 1 个文件中（附自测用例）。

---

## 3. 第 0 步设计卡要求（强制，过审后方可编码）

在 `docs/log/tasks/T-20261219-front-r2p-impl-provider-table.md` 提交第 0 步设计卡，必须实测并回答以下 5 项：
1. **实测验证结算点 `declKey` 完备性**：验证 `stampPackage(pkg)` 之后，包内全部已装载模块（含隐藏私有 `impl` 与手动构造兼容包）的 `ImplDecl` 头部是否全部具备 `declKey`（内建名与 `E0347` 坏头除外），列出任何需要补戳的入口；
2. **`impl_pat.ts` 下沉与 `E43` 依赖拓扑图**：列出下沉 `sema/impl_pat.ts`、新增 `sema/impl_providers.ts`、迁出 `core/ast.ts` 覆盖函数、以及 `runtime/jrt.ts` 零直接导入方案的具体改动点；
3. **5 层消费切换清单与删除清单**：逐文件确认替换前后调用关系、算符节点 `providerFn` 字段定义，以及 `selectImpl` / `selectOperator` 在泛型/跨包/`reported` 毒化态下的失败关闭策略；
4. **`D521` / `D526` 控瘦评估（核验约束 #4）**：评估 `D521`（固有 `impl` 关联类型 C99 归一）与 `D526`（跨包同名 trait 关联类型投影）是否仅靠读 `ImplProviderTable` 即可顺带闭环；若发现牵涉 C99 `assoc_proj` 独立深改，**通过 `NEED_HUMAN(SCOPE_CHANGE)` 报批将 `D521`/`D526` 拆给独立小单**，优先确保 `R2p` 聚焦主目标一次稳过；
5. **若判断整单跨度仍过大**：立即通过 `NEED_HUMAN` 报用户协商，**严禁自行拆成“先建表、后切换”的半成品**。

---

## 4. 不做什么（范围边界）

- **不做** `R2b` 的 Phase 3 五步顺序、4 类毒化模块状态机、`TestUnit`、`.jnsum` v3 改造或磁盘缓存（留给 `R2b`/`R2d`）；
- **不做** `R2c` 的 `resolveEffectiveFnContracts` 清理、`D493`、`D525` 与跨文件 `@safe` 清理；
- **不做** `sigCompat` 签名比较缺陷（🔴 `D523`、`D527`、`D223`、`D518`）与 `D76`（跨包直接方法调用可见性）；
- 严禁修改 `library/**`、`formal/**`、`docs/design/archive/**`，严禁手改 `*.gen.ts`。

---

## 5. 完成标准（实施方提交态实测）

1. 第 0 步设计卡经独立核对过审；
2. **全部探针闭环**：
   - `docs/tests/2026-12-19_impl_provider_table_probes/cases.jnp`（49 格，按 P1–P4 拍板更新期望后，除已单列 `D76` 的 `GA1`/`GA7`/`GA9` 外全部双端 PASS）；
   - `docs/tests/2026-12-19_impl_provider_table_probes/fv_h2`：`app/h2.jn` 准确报 `E0513`；
   - `docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp`（328 格，按 P1–P4 更新期望后全部符合）+ `D494`/`D495`/`D496` 旧探针零回退；
3. **新增常驻回归与不变量锁**：
   - 覆盖 P1–P4 正反例、隐藏 `impl` `IT-8`（`D529`/`D530`）、`D522`/`D477`/`D478`/`D190`（及 `D521`/`D526` 若留本单）、`E43` 新规则自测；
   - **确定性锁**：同一多模块包换入口文件、换模块扫描顺序，产出的 `ImplProviderTable` 内容逐键一致；
   - **撤回变异自证**：任一消费层改回自行推算或撤回 P1–P4 规则，常驻回归 100% 变红击杀；
4. `cd compiler && npm run typecheck`（`E19` 0 错误）；
5. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿 + `--catalog` 一致；
6. `node tools/formal_check.ts`、`E43`（覆盖判定仅剩 `sema/impl_providers.ts` 1 个文件）、`E51`/`E52` 全绿；
7. `node compiler/tools/docs_audit.ts` 退出码 `0`，`patch_census` 净减并记入日志，新种子 fuzz 3000 健全性缺陷 0；
8. 更新 [`docs/ledger/compiler.md`](../ledger/compiler.md) 与 [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 中本单承接条目为 `待验收`；
9. `node tools/preflight.ts --task T-20261219-front-r2p-impl-provider-table --base develop` 退出码 `0`；
10. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
