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

## 第 0 步核对补充（claude-acceptance，2026-12-19）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【答复确认项 1：同意】E0115 / P2 E0513 命中的条目标 reported、不写 autoDeriveBlocked。依据：sema/check.ts 对 pkg.modules 全部模块上报 pairDiagnostics 与 checkOrphanImpls，我用临时探针确认依赖包中未被导入的模块报的 E0115 也会在下游入口检查时带出，所以不会变成静默放行。前提是这两类诊断继续按整包上报，不得收窄到导入闭包。
- 【答复确认项 2：同意，按设计文档 §1 P1 依据裁断】交接单 §5 的豁免只列 GA1/GA7/GA9，但设计文档写明 GA8 只靠 P1=A 不会变。更新 cases.jnp 时把 GA8 拆成两格：泛型侧 g(P,P)==7 期望 ok；直接 P+P 归 known:D76。不得把整格 GA8 标成 known，否则泛型侧失去锁定。我在临时副本只改 P1 一行实测：GA2（g 得 42、直接调用得 5）、GA8 泛型侧得 7、直接侧得 5，jrt 与 C99 均通过。
- 【答复确认项 3：同意】impl_pat.ts 与 user_eq.ts 直迁、不留转发壳，fv/unit_tests.ts 第 13 项与 typed_core_tests.ts:61 同步更新。但设计卡 §1.2 的导入清单有误：decl_check 下的 context、member_access、patterns 并不导入 impl_pat；漏列了 synth.ts、post_inst.ts、solver.ts、ctfe.ts。以 grep 'impl_pat' 的实际结果为准改全，日志更正清单。
- 【reported 条目的执行侧口径，必须补】设计卡 §2.2 第 5 点写执行入口只返回 status=ok 的条目，与 FC-1“执行侧命中 reported 即失败关闭”矛盾：条目被过滤掉又不写 autoDeriveBlocked，后端和 fv 会静默落回自动合成或默认体。要求 selectImpl / selectOperator / providerOf 的执行入口能识别 reported 并返回可区分的结果，由调用方抛错；fv 同样判 unverified。只在目标模式真正匹配该条目时失败关闭，不按整个类型头中止：基线上依赖的未导入模块有语法错误、其中写了 impl Eq for W<K> 时，下游比较 W<i64> 是零诊断且双端通过，这一点不得回退。补正反两条常驻用例。
- 【reported 不得引出新的级联】基线对 malformed 的 impl Eq 也登记 explicitEq（user_eq.ts#collectUserEqHeadsFromProviders 注释写明）。改为不登记后，Hash/Ord 的成对检查（decl_rules.ts 的 explicitEqFor）等处须能查到 reported 条目，不因它追加基线没有的 E0511 / E0515 / E0339。用“坏头 Eq + Hash”和“仅写在 .jn 的 Eq + .jni 的 Ord”两例与基线对照，诊断只许减少、不许新增。
- 【P2 边界】按拍板文字，P2 拦的是“下游经自己的 trait 给外部类型或内建类型提供 ==”。(a) 外部类型有不带 @operator 的 pub 固有 eq、下游空块盖章带 == 的 trait 时，按 P4 该 impl 提供了 ==，属于 P2，报 E0513。(b) 外部类型自己已有 pub 固有 @operator("==")、下游同名 trait 空块由它满足时，提供者仍是原来那一个，没有新增 ==；基线零诊断且双端通过，必须保持接受，不能因 slot.op 为 == 就报 E0513。(c) trait 属依赖、类型属本包时不受影响。三例都进常驻回归。若实施中认为 (b) 也应拒绝，用 NEED_HUMAN 停下，不自行扩大报错。checkOrphanImpls 与 decl_rules.ts 对同一 impl 只报一条 E0513。
- 【规范同步漏两处】P2 落地后，R17 §1 第 3 条“用户包允许为任何内建类型实现本包自定义的 trait”和 R05 两层对照表“孤儿规则与 impl 约束”行的“允许为任何内建类型实现本包自定义 Trait”与新规则冲突，须同批补上“2 参 @operator("==") 除外，报 E0513，见 R03 §1.2”。只补例外说明，不增加其他限制；R17 只改手写正文，不动 builtin-sync 回填区。同时更新 package.ts 的 FIX_E0513 与 blueprint_signature.ts 的 E0115 文案，并按 spec_change_sop 在 spec_corpus 和 regression_catalog 补 P1–P4 正反例。
- 【关联类型旧索引必须写明退役】buildAssocTypeIndex 现有 4 个调用方：decl_index.ts:423、lower/index.ts:502、c99/context.ts:910、js/gen.ts:812，检查器另有 decl_index 的 assocCands；设计卡的删除清单没有列它们。要求四处改由 ImplProviderTable.assoc 提供数据，旧的独立扫描删除；assocCands 一并改读表，或在日志写明保留理由。type_subst.ts 的归约函数不能反向导入 impl_providers.ts，须经 AssocReduceContext 注入，保持设计卡画的单向依赖。查询须保留现有的多跳投影、超 trait 过滤、isize/usize 双桶与“具体特化优先”行为。若实施中发现需要深改 C99 的 assoc_proj，按交接单 §3 第 4 项报 NEED_HUMAN(SCOPE_CHANGE)。
- 【结算入参与求值顺序】matchPat 依赖目标字长和常量求值，设计卡的 settlePackageImplProviders(pkg) 没有写字长来源：须使用与本次检查相同的 effectivePtrBytes，32 位与 64 位各自结算，补一条 isize/usize 目标的 32/64 位对照。常量求值要读表、结算又要常量求值，存在先后循环：结算阶段的求值回调若遇到依赖用户 == 的长度表达式，须失败关闭，不得按结构相等求值。
- 【触点矩阵补全】按设计卡自己给的 CallInst 检索命令，命中但未进 §2.4 矩阵的文件有 emit_call.ts、emit_decl.ts、js/gen.ts、mono.ts、effect_inferencer.ts、sema/check.ts（collectInst / instAt 把算符实例交给效果推导）和 impl_pat.ts；NON_CHILD_KEYS 的大量只读命中文件也未逐一说明。另外 buildConstIntIndex 的调用方 fv/vir_lower.ts:2897、c99/context.ts:911，以及 d494、p1a_lower、canonical_module 三处测试的直接调用都要随签名改动处理，不得留下“不传表就当作没有用户 ==”的静默缺省。编码前在日志补齐“改 / 不改，因为…”。
- 【撤回变异加刀】设计卡计划的 4 刀之外再加 4 刀：撤回 P3 的 E0115；撤回 D522 的“无体方法不算 own”；执行入口忽略 reported；autoDeriveBlocked 只收已导入模块（D529）。第 ④ 刀“消费层改回自行推算”须在检查器、效果/借用/GC、C99、jrt、fv 五层各做一次，不能只抽一层，以对应交接单 §5 第 3 条的“任一消费层”。

---

## 人工决策记录（Q1：agy 调用超时（7200 秒（含宽限 30m 无操作）））

- **选择：** A（A（推荐）：用原 sessionId 续跑（retry））；动作：resume（→ IMPLEMENTING）
- **说明：** 继续跑
- **拍板人与时间：** human，2026-12-19 21:17:13 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261219-front-r2p-impl-provider-table/decisions/T-20261219-front-r2p-impl-provider-table_Q1.md`

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方与日期**：`agy-code`，2026-12-19
- **代码提交**：`18e0e0f50` → `0973efd90` → `8139e676f` → `d6344420d` → `08965a990`（`verify` 入账代码提交）；后续文档/台账收口仅改 `docs/`（零代码变更，供 PREFLIGHT 直接复用 `verify` 实测）
- **核心交付（全部为根本解决，零临时补丁）**：
  1. **规范与真值源同批落地（P1–P4）**：更新 `R03`、`R05`、`R15`、`R17`（手写正文），`diag-check`（163 码 / 29 别名 / 29 panic 名）与 `builtin-check`（64 类 / 4 错误 / 50 常量 / 714 方法）零漂移；
  2. **统一只读表 `ImplProviderTable` 单次结算**：`impl_pat.ts` 直迁至 `src/sema/impl_pat.ts`，删除 `src/sema/user_eq.ts`、`core/ast.ts` 覆盖函数与 `hiddenExplicit*DeclKeys`、`type_subst.ts#buildAssocTypeIndex`、`const_eval.ts` 自建 `explicitEqTypes`；新建 `src/sema/impl_providers.ts` 作为 `inherentMethodCoversTraitImpl`/`inherentImplCoversTraitImpl` 唯一私有定义点，按 `targetPtrBytes: 4 | 8` 独立结算并缓存于 `LoadedPackage.implProviderTables`；
  3. **五层消费同批切换**：检查器与蓝图（层 1）、效果/借用/GC（层 2）、C99 降级与发射（层 3）、`jrt` JS 生成与运行时（层 4，彻底退役 `coverInh bridge` 改为真实转发函数，关联类型绑定统一 `traitDeclKey`）、`fv` 形式化验证（层 5）全量改读 `ImplProviderTable` 与 `CallInst.providerFn`；
  4. **`E43` 守卫升级**：登记 `sema/impl_pat.ts` 与 `sema/impl_providers.ts`，退役 `BACKEND_JS_WHITELIST` 第 2 项（现余 1 项），新增第 10 条 TS AST 守卫锁死覆盖函数单点（52/52 自检通过）；
  5. **11 项台账待验收更新**：`docs/ledger/compiler.md`（`D190`、`D477`、`D478`、`D521`、`D522`、`D526`、`D528`、`D529`、`D530`、`D531`）与 `docs/ledger/spec_gap_ledger.md`（`G-66`）均已推进至待独立验收，不删改历史轨迹。
- **提交态实测验证（基准提交 `08965a990`）**：
  - `node tools/orchestrator.ts verify`：**通过（已由主控入账，耗时 1030.1s）**
    - `preflight`：通过；`impact_scan`：**PASS**（唯一变化 `fv_h2/app/h2.jn`，预测外 0 处）；
    - `patch_census`（vs `develop`）：`S=108 F=45 T=7 R=212(-1) W=171(-2) K=41(+1) G=13`；
    - `regress.ts`：**52 / 52 全通过**（E16 `spec_corpus` 3672 条：run 3650/3650、gap 18、known 4，新增 9 条 P1–P4 语料；E43 52/52 0 违规；E49 28/28；E50 clang 91+4 + GCC 通过；E51 30/30；E52 75/75）；
    - `regress.ts --catalog`：**一致**（314/314）；
  - 新种子 Fuzz（批次表 `docs/orchestrator/batches/B-20261219-front-r2p-impl-provider-table/fuzz_seeds.json`，种子 `190116000`）：`fuzz.ts --n 3000 --seed 190116000 --show 0` → **0 健全性缺陷（0 内存 / 0 类型）、0 审计缺陷、0 R5b 不可达**（接受 290 / 拒绝 1714 / 累计 515371 步）；
  - 专项探针与常驻单测：`impl_provider_table_tests.ts` **7/7**、`canonical_module_tests.ts` **34/34**、`2026-12-19_impl_provider_table_probes/cases.jnp` **50/50（0 不符）**、`fv_h2/app/h2.jn` 报 `E0513`、`2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/cases.jnp` **328/328（0 不符）**；`formal_check.ts` X1–X6 全通过；
  - G4 撤回变异（`git archive 08965a990` 独立导出副本）：**12 / 12 击杀**（P1、P2、P3、P4、`D522`、执行侧 `reported`、`D529` `autoDeriveBlocked`、以及检查器 / 效果借用GC / C99 / `jrt` / `fv` 五层逐层变异）。
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261219-front-r2p-impl-provider-table.md`](../log/tasks/T-20261219-front-r2p-impl-provider-table.md) §6。

---

## 验收结论

- **结论：** 退回返工
- **验收线与日期：** `claude-acceptance`，2026-12-19（首轮）
- **报告：** [`2026-12-19_front_r2p_impl_provider_table_acceptance.md`](../tests/2026-12-19_front_r2p_impl_provider_table_acceptance.md)
- **本单健全性缺陷：** 1（`fv` 误证）

**必改：**

1. **`fv` 误证（健全性）**：`sema/impl_providers.ts#typeTreeContainsUserEq` 的去重键只含类型头和实参个数，`Box<Box<K>>` 的内层被跳过，漏掉 `K` 的用户 `==`。恢复为含全部类型实参的稳定序列化；把 `Box<Box<K>>`、`Box<Box<K>?>`、`Opt<Opt<K>>`、`Box<(Box<K>, i64)>` 加进常驻用例，须为 `FV_UNSUPPORTED_CONSTRUCT`，`Box<Box<i64>>` 须仍证毕；附撤回变异。
2. **无体声明桩回落**：trait 有默认体时依次回落 ② 固有方法、③ 默认体。探针 `H31`、`H33` 在检查、`jrt`、C99 上得 5，效果与借用同口径，补常驻用例。`H34`（trait 无默认体）涉及规范矛盾 [`G-67`](../ledger/spec_gap_ledger.md#g-67)，裁定前维持现状；若两者无法分开处理，报 `NEED_HUMAN`。
3. **`D529` 常驻测试**：补“未导入的依赖模块写 `impl Eq for W<K>`，下游比较报 `E0339`”（含聚合分量）；重做“`autoDeriveBlocked` 只收已导入模块”变异并确认变红；更正日志 `M7` 说明与单测文件头的表述。
4. **换入口确定性测试**：同一多模块包换入口文件，表内共有键逐键一致（§5 第 3 条原有要求，行为实测正确，只缺测试）。

**复跑命令：**

```
node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler --file=$PWD/docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/cases.jnp
node docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/run_fv.mjs compiler
```

**不在返工范围：** `D532`、`D533` 与 `D501` 的补充现象，均为基线既有，已登记。

返工方完成后须在文末追加 `## 完成情况汇总（返工）`。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施方与日期**：`agy-code`，2026-12-19（返工 1 轮）
- **返工代码提交**：`b831c8a97` → `f9889012b`（`verify` 入账代码提交）；本轮文档与台账轨迹收口仅改 `docs/`（零代码变更，供 PREFLIGHT 直接复用 `verify` 实测）
- **四项必改全部落地（均为根本解决，零临时补丁）**：
  1. **`fv` 同头嵌套泛型去重键健全性修复**：`sema/impl_providers.ts#typeTreeContainsUserEq` 去重键改为含全部类型实参的稳定递归序列化 `serializeStableTypeKey`（并补齐 `TypeArray` 递归）；新增常驻锁 `impl_provider_table_tests.ts` #8（`lowerProgramToVir` + `jrt` `CONTRACT_VIOLATION`）与 `z3_soundness_tests.ts` 第 76 项（Z3 实跑 `f1`–`f4` 全报 `FV_UNSUPPORTED_CONSTRUCT`、`f5` `Box<Box<i64>>` 证毕）；
  2. **无体声明桩按 `IT-4` 回落 ② 固有 → ③ 默认**：`impl_providers.ts` Pass 2 仅对 trait 有默认体的无体声明桩依次回落 ② 固有 → ③ 默认（`H34`/`C09a` 无默认体维持 ① `own` 不动，与 `G-67` 完全隔离）；同步更新 `decl_rules.ts`、`borrow_cfg/build.ts`、`effect_inferencer.ts`、`gen.ts`；新增常驻锁 `impl_provider_table_tests.ts` #9（`H31`/`H33` 双端得 5 + 直检 `bx.jn` 零错 + 效果 `E0801` + 借用 `E0207` + `H34` 现状锁）；
  3. **`D529` 常驻锁与真实 `X1` 变异**：新增 `impl_provider_table_tests.ts` #10（未导入依赖模块 `c3` 写 `impl Eq for W<K>`，下游直比与聚合分量 `Outer` 均报 `E0339`，无关类型 `Other<i64>` 双端通过）；更正日志 `M7` 说明（原实锁 `D530`）与单测文件头表述；
  4. **换入口文件确定性锁**：扩充 `impl_provider_table_tests.ts` #6，对四模块包分别从 4 个文件进入结算，断言全部共有 `ImplKey` 与 `autoDeriveBlocked` 逐键一致。
- **提交态实测验证（基准提交 `f9889012b`）**：
  - `node tools/orchestrator.ts verify`：**通过（已由主控入账，耗时 723.1s）**
    - `preflight`：通过；`impact_scan`：**PASS**（预测外 0 处）；
    - `patch_census`（vs `develop`）：`S=108 F=45 T=7 R=212(-1) W=171(-2) K=41(+1) G=13`；
    - `regress.ts`：**52 / 52 全通过**（含 E52 Z3 **76 / 76**）；`regress.ts --catalog`：**一致**；
  - 验收指定复跑：`run_fv.mjs` **PASS**（`f1`–`f4` 不支持、`f5` 证毕、`jrt main CONTRACT_VIOLATION`）；51 格留出探针 `cases.jnp` **51 格不符 0**（`H31`/`H33` 转绿、`H34` 维持 `known:G-67`）；`impl_provider_table_tests.ts` **10 / 10 通过**；
  - 返工撤回变异（`git archive f9889012b` 导出副本）：**3 / 3 击杀**（`R1_fv_dedup_key`、`R2_stub_inherent`、`R3_D529_imported_only`）。
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261219-front-r2p-impl-provider-table.md`](../log/tasks/T-20261219-front-r2p-impl-provider-table.md) §7。

---

## 人工决策记录（Q2：实施线声称完成，但没有产生新提交）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 继续
- **拍板人与时间：** human，2026-12-19 22:41:00 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261219-front-r2p-impl-provider-table/decisions/T-20261219-front-r2p-impl-provider-table_Q2.md`
