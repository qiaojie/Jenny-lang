# 任务日志：T-20261129-std-prep-assoc-fn

- **任务**：无 `self` 关联函数调用的定型与实例化注解——`D290` + `D320`（`D318` 第 0 步定是否并入）
- **批次 / 分支**：`B-20261129-std-prep-assoc-fn` / `orch/T-20261129-std-prep-assoc-fn`
- **基线 `HEAD`**：`1e2af0e9`（对照基准 `origin/develop` @ `395aa38a`）
- **执行方**：`agy-code`（实施线；当前状态：🔎 自检通过，待独立验收）
- **实施提交**：`5044797a`（`feat(compiler)`）
- **交接单**：[`T-20261129-std-prep-assoc-fn.md`](../../handoff/T-20261129-std-prep-assoc-fn.md)
- **关联台账**：[`D290`](../../ledger/compiler.md#d290)、[`D320`](../../ledger/compiler.md#d320)、[`D318`](../../ledger/compiler.md#d318)（第 0 步定不同根，不并入）

---

## 1. 第 0 步设计卡

### 1.1 根因定位与单文件对照（`1e2af0e9` 实测）

#### 1) 唯一根因：配对 `.jni` / `.jn` 在 `decl_index.ts:buildIndex` 重复登记两份 `ImplEntity` 提供者

在 [`compiler/src/verify/decl_check/decl_index.ts`](../../../compiler/src/verify/decl_check/decl_index.ts#L282-L416) 的 `buildIndex(files, ...)` 中：

1. 对顶层函数 `idx.fns`（L225–230）和扁平方法表 `idx.methods`（L245–250），基线已有“配对 `.jni` 蓝图桩不覆盖 `.jn` 实现体”的合并判断（`prevM === undefined || m.body !== null || prevM.body === null`）。
2. 但对 `P-24` 引入的 **`idx.implEntities`（L282–355）与提供者表 `idx.memberCands` / `idx.memberAll` / `idx.opCands`（L375–415）**，`buildIndex` 未合并同模块配对 `.jni` 蓝图桩与 `.jn` 实现体：
   - 同模块的 `.jn` `ImplDecl`（方法体非空）与 `.jni` `ImplDecl`（蓝图桩 `body === null`）被当作**两个不同的 `ImplEntity`**（例如 `id = 0` 与 `id = 1`），二者的方法都被推入 `idx.memberCands.get("${host}.${name}")`。
3. 下游 [`compiler/src/verify/decl_check/call_sig.ts`](../../../compiler/src/verify/decl_check/call_sig.ts#L598-L634) 的用户关联函数分支在 `sigOf` 里按 `p.entity.id` 去重统计候选数：
   - `dist` 得到 `[0, 1]`（长度 `2 > 1`），误入“多候选按期望类型筛选”分支；
   - 无论非泛型（`Lim.get()`，`D290`）还是泛型（`Boxy.new()` / `Boxy.with_val(x)`，`D320`），`.jn` 实体与 `.jni` 实体同时匹配期望类型（或无期望类型时均不匹配），导致 `fitting.length` 为 `2` 或 `0`（均 `!== 1`）；
   - `call_sig.ts:620-632` 写入 `dc.ledger.assocAmbig.set(e, ...)`，随后 `unifyPat(ents[0].target, ents[1].target)` 为 `true`（本就是同一目标的配对两份声明），再写入 `dc.ledger.assocOverlap.add(e)` 并 **`return null`**。
4. 后续级联静默吞错：
   - `synth`（[`synth.ts:945`](../../../compiler/src/verify/decl_check/synth.ts#L945)）拿到 `sigOf(...) === null`，**不回写 `e.ty`**；`noteCall` 从未调用，**不回写 `e.inst.call`**；
   - [`unprovable.ts:179`](../../../compiler/src/verify/decl_check/unprovable.ts#L179) 见 `dc.ledger.assocAmbig.has(e)` 跳过 `E0348`；
   - [`decl_rules.ts:880-883`](../../../compiler/src/verify/decl_check/decl_rules.ts#L880-L883) 见 `dc.ledger.assocOverlap.has(e)` 跳过 `E0518`；
   - 结果：`checkDeclRules` 零诊断退出，但 `CallExpr` 既无 `ty` 又无 `inst.call`。

#### 2) 三类现象与“为何单文件 / 跨模块没事”的完整对账

| 场景 | `buildIndex` 收到的 `files` | `memberCands` 中该关联函数的 `entity.id` 数量 | 基线实测结果 |
| :--- | :--- | :---: | :--- |
| **`D290` 配对 `.jn` 非泛型（`Lim.get()`）** | [`sema/check.ts:183`](../../../compiler/src/sema/check.ts#L183) 传 `[case.jn, case.jni]` | 2 | `checkDeclRules` 零诊断且 `CallExpr` 无 `ty` → [`sema/check.ts:199`](../../../compiler/src/sema/check.ts#L199) `assertTyCoverage` 抛 `TyCoverageError` |
| **`D320` 配对 `.jn` 泛型（`Boxy.new()` / `Boxy.with_val(x)`）** | `sema/check.ts:183` 传 `[p1.jn, p1.jni]` | 2 | 同上，抛 `TyCoverageError`（3 处 `CallExpr` 无 `ty`） |
| **`D320` 配对 `.jni` `jenny_test` 过 `check` 但 `run` 报 `unrunnable`** | `check p1.jni`（[`check_file.ts:240`](../../../compiler/src/check_file.ts#L240) `segBlueprints`）仅传 `[jenny_test, p1.jni_decl]`（不含 `p1.jn`）→ 1 个实体，过检；<br/>`run p1.jni`（[`backend/js/gen.ts:472`](../../../compiler/src/backend/js/gen.ts#L472) 调 `declsSeenBy`，[`gen.ts:1084-1097`](../../../compiler/src/backend/js/gen.ts#L1084-L1097)）传 `[jenny_test, p1.jni_decl, p1.jn]` → **2 个实体** | `check`: 1；`run`: 2 | `check p1.jni` 零诊断；`run p1.jni` 就地 `checkDeclRules` 返回 `null` 未写 `e.inst.call` → [`gen.ts:4633`](../../../compiler/src/backend/js/gen.ts#L4633) 报 `unrunnable: 泛型关联函数 Boxy.new 缺检查器实例化注解` |
| **附带发现：配对不相交特化 `impl W<i32>` + `impl W<u8>`** | `[w.jn, w.jni]` | **4**（且 `W<i32>` 与 `W<u8>` 不可合一，`assocOverlap = false`） | `check w.jn` 误报 `E0518`（“有 4 个 impl 目标可匹配”）；`run w.jni` 报 `illtyped: 未定义的关联函数 W.mk` |
| **对照：单文件 `.jn`** | `[single.jn]` | 1 | `check` 零诊断，`run` 全 pass |
| **对照：跨模块成员导入 / 模块限定（`m.Boxy.new()`）** | [`module/package.ts:640`](../../../compiler/src/module/package.ts#L640) `mergePairedAst` 已预先把依赖模块 `m.jni` + `m.jn` 合并为单份 `dep.file` | 1 | `check` 零诊断，`run` 全 pass |

- **顺带定位 `post_inst.ts` 同源顺序脆弱点**：[`post_inst.ts:596-599`](../../../compiler/src/verify/decl_check/post_inst.ts#L596-L599) 按 `dc.in.idx.implEntities.find((ent) => implIdOf(ent) === note.implId)` 找函数体做实例化后复查；当 `files` 中 `.jni` 排在 `.jn` 之前（如 `gen.ts:472` 检查 `jenny_test` 时 `[testSeg, p1.jni, p1.jn]`），`.find()` 会先命中无函数体的 `.jni` 桩而非 `.jn` 实现体。本单将在同一触点优先挑选含 `m.body !== null` 的实现实体（约 5 行，符合 SOP §4.3 同触点补齐）。

---

### 1.2 `D318` 是否同根的结论与依据

**结论：`D318` 与 `D290` / `D320` 不同根 → 本单不并入 `D318`，台账 `D318` 保持不动。**

**依据：**
1. **`D290` / `D320` 的根因不在“关联函数定型入口缺用户 `impl` 分支”**：[`call_sig.ts:591-732`](../../../compiler/src/verify/decl_check/call_sig.ts#L591-L732) 已完整覆盖用户 `impl` 的非泛型与泛型关联函数定型与 `noteCall` 实例化注解（故单文件 `.jn` 与跨模块 `Boxy.new()` / `m.Boxy.new()` 基线已全通），故障纯因 [`decl_index.ts:282-415`](../../../compiler/src/verify/decl_check/decl_index.ts#L282-L415) 在配对 `.jni` / `.jn` 同时进入 `buildIndex` 时重复登记了两份 `ImplEntity` 提供者。
2. **`D318` 是完全独立的单文件类型集能力缺口**：实测单文件探针 [`d318_check/`](../../design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/d318_check/ok_val.jn)（无任何 `.jni` 配对）在基线即复现——值位报 `E0348`、语句位抛 `TyCoverageError`——根因在 [`call_sig.ts:1419-1479`](../../../compiler/src/verify/decl_check/call_sig.ts#L1419-L1479) 的 `typeSetAssocFuncSig` 仅查 `BUILTIN_FUNCS` 未接 `pickProvider` 跨候选签名比对，属于类型集调用签名统一（`D296` / `D298` 线）的新增功能分支（约 80～100 行，超出 SOP §4.3 的同触点小改动门槛）。
3. 按交接单 §1 第 2 条：“不同根：本单不修，任务日志写明理由，台账 `D318` 不动。”

---

### 1.3 触点扫描与流水线逐阶段核对

**实际检索目录与关键词/正则：**
- 编译器：`compiler/src/` 检索 `implEntities|memberCands|memberAll|opCands|implConsts|assocCands|implIdOf|implEntityKey|assocAmbig|assocOverlap|declsSeenBy|typeSetAssocFuncSig|泛型关联函数`；`compiler/src/verify/` 与 `compiler/src/backend/js/` 检索 `"CallExpr"`；
- 规范：`docs/design/specs/next/01_traits_and_generics.md`（§1.5 IT-4/IT-5、§3.3、§3.5）、`docs/design/specs/surface/02_modules_and_blueprint.md`（§1、§2）；
- 全仓语料 / 库 / 基准：在导出副本原型上对全仓 6,617 个 `.jn` / `.jni`（覆盖 `compiler/tests/spec_corpus/`、`library/`、`benchmarks/`、`docs/tests/`）实跑 `impact_scan`（默认与 `--allow-vnext` 两遍）。

**流水线逐阶段核对（对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1，确认零新增平行状态表、零新增模块级可变状态）：**

| 流水线阶段 / 文件 | 现状与定位（`1e2af0e9`） | 本单改动 |
| :--- | :--- | :--- |
| 1. 前端解析与门禁（`rd_parser.ts` / `feature_gate.ts` / `syntax_checker.ts` / `blueprint_signature.ts`） | 解析、配对签名比对（`E0114`/`E0115`/`D258`/`D263`/`D264`）与缺失实现检查（`E0104`）均正常 | 不改 |
| 2. Core 降级与名字解析（`core/lower.ts` / `resolve/resolver.ts` / `resolve/stamp_package.ts`） | 类型身份 `TypeName.declKey` 与 `ModulePaths` `declRefs` 均已正确写入 | 不改 |
| 3. [`compiler/src/verify/decl_check/impl_pat.ts`](../../../compiler/src/verify/decl_check/impl_pat.ts#L296-L298) | 仅有保留形参原名的 `implIdOf(e)`，无按形参位置归一的实体键 | **改**：新增纯函数 `serPatCanon` 与 `canonImplIdOf(e)`（按 `e.decl.typeParams` 位置映射 `?0, ?1, ...`，与 `surface_ast.ts:58` `implEntityKey` 及 `blueprint_signature.ts:265` `implKeyOf` 同口径；可空节点按 `D94` 前缀包裹 `?(...)` 防 `([]u8)?` 与 `[](u8?)` 碰撞） |
| 3. [`compiler/src/verify/decl_check/decl_index.ts`](../../../compiler/src/verify/decl_check/decl_index.ts#L370-L416) | `buildIndex` 把同模块配对 `.jni` 蓝图桩与 `.jn` 实现体同时注册进 `memberCands` / `memberAll` / `opCands` | **改（唯一生产者）**：在提供者登记循环前按 `(modKey, canonImplIdOf)` 收集同模块 `.jn` 实现体已有函数 `jnImplFns`、已有 impl 键 `jnImplKeys` 及 `.jni` 蓝图桩 `bpStubFns`；对 `.jni` 无体桩 `m.body === null` 若 `jnImplFns` 已有同键实现则跳过重复登记；对配对 `.jni` trait `impl` 若 `jnImplKeys` 已有同键实现则跳过重复 `viaDefault` 织入；`opOfProv` 在 `.jn` 方法省略 `@operator` 时回退读取 `bpStubFns` 的 `@operator`（U1）；`ConstDecl` 与 `AssocTypeBinding` 保持既有逻辑不变（分别保 `D264` 常量与 `D258`/`E0114-N35` 冲突检出） |
| 3. [`compiler/src/verify/decl_check/post_inst.ts`](../../../compiler/src/verify/decl_check/post_inst.ts#L595-L600) | `resolveCallTargetForInst` 按 `note.implId` 查 `implEntities` 时用 `.find()`，若 `.jni` 在 `.jn` 之前可能命中无体桩 | **改**：优先选择含 `m.body !== null` 的匹配实体，再回退到含该成员的任意匹配实体 |
| 3. `call_sig.ts` / `synth.ts` / `check.ts` / `decl_rules.ts` / `ownership_checker.ts` / `bounds_prover.ts` / `effect_inferencer.ts` | 单一消费 `decl_index` 提供者表；`call_sig.ts` 已完整支持用户泛型/非泛型关联函数定型与 `noteCall` | 不改 |
| 4. [`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts#L4405-L4461) / [`gen.ts:4612-4635`](../../../compiler/src/backend/js/gen.ts#L4612-L4635) / `runtime/jrt.ts` | `emitGenericMethodCall` 与 `callLead` 已完整消费 `e.inst.call` 发射字典；不在消费端补特判 | 不改 |
| 5. 规范与生成物 / `library/` / `benchmarks/` / `formal/` | 规范已允许这些写法；`library/` 与 `benchmarks/` 0 变化 | 不改 |

- **修法性质**：**根本解决**（只在 `decl_index.ts:buildIndex` 唯一提供者生产处消除配对 `.jni`/`.jn` 重复提供者，不新增旁注表、不新增模块级可变状态、不在 `call_sig.ts` 或 `gen.ts` 消费端打补丁，不留任何临时措施）。

---

### 1.4 改什么 / 不改什么

**改什么：**
1. 编译器 3 处最小改动：`impl_pat.ts`（`canonImplIdOf`）、`decl_index.ts`（`buildIndex` 配对 `.jni`/`.jn` 提供者收敛与 U1 `@operator` 沿用）、`post_inst.ts`（`resolveCallTargetForInst` 优先有体实现实体）。
2. 语料与执行测试（按交接单 §2 与 SOP §5 G2，一分支一文件，正例内置 `jenny check` 零诊断前置校验且断言依赖实例化 `T` 的可区分结果 `sizeof<T>()` / `typeid<T>()`）：
   - 覆盖全部“写法维度 × 位置维度”矩阵及无期望类型对照；
   - 覆盖配对边界：不相交特化 `impl W<i32>` + `impl W<u8>`、形参改名 `T -> U`、`impl` 含 `.jni` `const` + U1 `@operator("==")` + `.jn` 私有方法、配对 trait `impl` 关联函数、同 `.jn` 重复 `impl` 仍报 `E0317`。
3. 门禁与闭环文档：`regression_catalog.md`、台账 `D290` / `D320` 标“已修复，待独立验收”、本批次 `docs/orchestrator/batches/B-20261129-std-prep-assoc-fn/fuzz_seeds.json`（号段 `[825644000, 825645000)`，规划首号 `825644000`，已核对全局 `docs/tests/fuzz_seeds.json` 未使用；严禁改全局表）、本任务日志与交接单文末汇总。

**不改什么：**
- 不改语言规范与四大真值源生成物；
- 不并入 `D318`（已确认不同根，台账 `D318` 不动）；
- 不碰 `jrt` 并行单（`D321`～`D323`）及 `backend/js/gen.ts` / `compiler/runtime/jrt.ts`；
- 不改关联函数可见性、重载、类型推导规则或无期望类型 `val b = Boxy.new()` 的报错口径；
- 不改 `AssocTypeBinding` 在 `buildIndex` 中的登记方式（保留 `resolveAssocBindingResult` 按绑定值去重，保住 `E0114-N35` 冲突检出）；
- 不改全局 `docs/tests/fuzz_seeds.json`。

---

### 1.5 原型改动摘要（仅在导出副本验证，原型代码不提交）

在 `git archive HEAD` 导出的临时副本上验证以下 3 处改动，实测 `npm run typecheck` **0 错误**、全部 12 组第 0 步探针（已提交至 [`docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/`](../../design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/README.md)）全部达成预期、全仓 6,617 文件 `impact_scan` 零新增拒绝、零新增接受、仅 1 条预期内其他变化（见 §1.9）：
1. `compiler/src/verify/decl_check/impl_pat.ts`：新增内部纯函数 `serPatCanon` 与导出函数 `canonImplIdOf(e)`（位置归一 `?0, ?1, ...` + `D94` 可空前缀包裹 `?(...)` + 引用构造器括号包裹 `(ctor ...)`）。
2. `compiler/src/verify/decl_check/decl_index.ts`：`buildIndex` 提供者登记循环前按 `(modKey, canonImplIdOf)` 收集 `jnImplKeys`、`jnImplFns`、`bpStubFns`；`.jni` 侧 `m.body === null` 若 `jnImplFns` 已有实现则跳过；`.jni` 侧 trait `impl` 若 `jnImplKeys` 已有实现则跳过 `viaDefault` 织入；`opOfProv` 在 `.jn` 方法未显式写 `@operator` 时回退 `bpStubFns` 的 `ownOperatorOf`。
3. `compiler/src/verify/decl_check/post_inst.ts`：`resolveCallTargetForInst` 按 `note.implId` 匹配 `idx.implEntities` 时优先选取含 `m.body !== null` 的实体。

---

### 1.6 矩阵现状实测（交接单 §2 第 1 条，基线 `1e2af0e9` vs 导出副本原型）

全部探针源文件位于 [`docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/`](../../design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/README.md)：

| 位置维度 \ 写法维度 | 非泛型 `Lim.get()` | 泛型零参 `Boxy.new()`（期望类型） | 泛型带参 `Boxy.with_val(x)`（实参定 `T`） | 对照：无期望 `val b = Boxy.new()` |
| :--- | :--- | :--- | :--- | :--- |
| **单文件 `.jn`** | 基线：check 0、run pass<br/>原型：check 0、run pass | 基线：check 0、run pass<br/>原型：check 0、run pass | 基线：check 0、run pass<br/>原型：check 0、run pass | 基线：`E0311` + `E0345`<br/>原型：`E0311` + `E0345` |
| **配对 `.jn` 函数体** | 基线：**`TyCoverageError`**（`D290`）<br/>原型：check 0、run pass | 基线：**`TyCoverageError`**（`D320`）<br/>原型：check 0、run pass | 基线：**`TyCoverageError`**<br/>原型：check 0、run pass | 基线：`E0311` + `E0348`（未定型级联）<br/>原型：`E0311` + `E0345`（与单文件一致） |
| **配对 `.jni` `jenny_test`（单行 `=>` 与 `test` 块）** | 基线：check 0、run 3/3 pass<br/>原型：check 0、run 3/3 pass | 基线：check 0、run **`unrunnable`**（`D320`）<br/>原型：check 0、run **pass**（`b1.sz==4`, `b2.sz==8`） | 基线：check 0、run **`unrunnable`**<br/>原型：check 0、run **pass**（单行与 `test` 块均 pass） | 基线：`E0311` + `E0345`<br/>原型：`E0311` + `E0345` |
| **跨模块成员导入（`import demo.m.{Lim, Boxy}`）** | 基线：check 0、run pass<br/>原型：check 0、run pass | 基线：check 0、run pass<br/>原型：check 0、run pass | 基线：check 0、run pass<br/>原型：check 0、run pass | 基线：`E0311` + `E0345`<br/>原型：`E0311` + `E0345` |
| **跨模块限定（`m.Lim.get()` / `m.Boxy.new()`）** | 基线：check 0、run pass<br/>原型：check 0、run pass | 基线：check 0、run pass<br/>原型：check 0、run pass | 基线：check 0、run pass<br/>原型：check 0、run pass | 同上 |

**附加配对边界实测（基线 → 原型）：**
- 配对不相交特化 `impl W<i32>` + `impl W<u8>` 调用 `W.mk()`：基线 `check w.jn` 误报 `E0518`（4 候选）、`run w.jni` 0/3 `illtyped` → 原型 `check` 零诊断、`run` 3/3 pass；
- 配对泛型 `impl` 形参改名（`.jni` `T` vs `.jn` `U`）：基线 `check r.jn` `TyCoverageError`、`run r.jni` 0/2 `unrunnable` → 原型 `check` 零诊断、`run` 2/2 pass；
- 配对 `impl` 含 `.jni` `pub const K` + `.jni` `@operator("==")`（`.jn` 省略）+ `.jn` 私有方法：基线 `check c.jn` `TyCoverageError` → 原型 `check` 零诊断、`run` 2/2 pass；
- 配对 trait `impl Mk for Lim` 关联函数：基线 `check t.jn` `TyCoverageError` → 原型 `check` 零诊断、`run` 2/2 pass；
- 守卫反例：同 `.jn` 重复 `impl Lim { pub fn get() }`：基线 `E0317` → 原型仍报 `E0317`；
- 对照无期望类型语句位 `Boxy.new()` 与投影位 `Boxy.new().sz`（单文件）：基线均报 `E0345`（无崩溃、无放行）。

---

### 1.7 必做失败关闭防线清单（按 AST 消费点与下游消费者系统清点）

对照 `compiler/src/core/ast.ts` 中所有 `ImplDecl` / `CallExpr` 节点及 `decl_index` / `call_sig` / `post_inst` / `gen.ts` 下游消费点，清点 8 条失败关闭防线：

| 编号 | 覆盖的 AST 消费点 / 边界 | 失败关闭动作 | 预期落点 |
| :--- | :--- | :--- | :--- |
| **FC-1** | **配对去重严格边界（`ImplDecl`）**：仅当同一 `modKey` 下 `.jni` 文件的蓝图无体桩（`m.body === null`）在 `.jn` 文件存在同 `canonImplIdOf` 且 `m.body !== null` 的实现时收敛 | 同一 `.jn` 或同一 `.jni` 内的重复/重叠 `impl`、跨不同 `modKey` 的重叠 `impl`、不同目标模式的重叠 `impl`（如 `impl<T> W<T>` 与 `impl W<i32>`）均绝不去重，继续由 `decl_rules.ts:642` 与 `checkPackageImplOverlap` 报 `E0317`；`package.ts:mergePairedAst` 已合并的依赖模块（无独立 `.jn` 文件共处 `files` 且 `body !== null`）不受影响 | `decl_index.ts:buildIndex` |
| **FC-2** | **规范化实体键结构保真（`ImplPat` 全构造子）**：`p` / `c` / `t` / `arr` / `slice` / `tup` / `nul` / `ref` / `fn` / `oth` | `canonImplIdOf` 按 `e.decl.typeParams` 声明顺序映射 `?0, ?1, ...`（兼容 `.jn` 改名形参且区分换序）；`nul` 必须前缀包裹 `?(...)`（`D94`），`ref` 必须括号包裹 `(ctor ...)`，杜绝 `W<([]u8)?>` 与 `W<[](u8?)>` 误碰导致漏报或错配 | `impl_pat.ts:canonImplIdOf` |
| **FC-3** | **伴随声明与属性不丢失（`ConstDecl` / `AssocTypeBinding` / `@operator` / 缺失实现桩）** | ① `.jni` `impl` 内的 `ConstDecl` 照常写入 `idx.implConsts`（`D264` 禁 `.jn` 重述）；② `AssocTypeBinding` 不在此处粗暴抑制，仍由 `resolveAssocBindingResult` 按绑定值去重（保住 `D258`/`E0114-N35` 双侧绑定不一致检出）；③ `.jn` 省略 `@operator` 时经 `opOfProv` 沿用配对 `.jni` 桩上的 `@operator`（U1），保证 `idx.opCands` 与 `idx.explicitEq`（IT-8）完整；④ `.jn` 漏实现（`E0104`）或仅检 `.jni` 时，无对应 `jnImplFns` 项，`.jni` 桩照常登记不级联 `E0339`/`E0348` | `decl_index.ts:buildIndex` |
| **FC-4** | **`CallExpr` 全消费位置覆盖**：`ValStmt`/`VarStmt` 绑定期望、`ReturnStmt`（含 `ResultLift`/`NullLift`）、`AssignStmt` 右端、嵌套 `CallExpr` 实参位、`ConstructExpr` 字段位、`IfExpr`/`MatchExpr`/`CatchExpr`/`??` 壳臂位、`ExprStmt` 语句丢弃位、`FieldExpr` 链式投影位、`BlueprintAssert` 单行断言与 `BlueprintTestBlock` 测试块 | 上述所有位置均经唯一前端通道 `decl_index` → `call_sig.ts:sigOf` → `commitTy` / `noteCall` 写入 `e.ty` 与 `e.inst.call`；覆盖不变式 `assertTyCoverage` 对零诊断模块强断言无遗漏；禁止在 `backend/js/gen.ts` 消费端加任何关联函数特判 | `decl_index.ts`（消费方零特判） |
| **FC-5** | **多候选与推不出 `T` 的失败关闭** | 配对不相交特化（如 `impl W<i32>` + `impl W<u8>`）收敛为真实 2 候选，按期望类型唯一选定并写 `implId`；真正无法唯一选定的多候选仍经 `assocAmbig` 结算报 `E0518`；无期望类型推不出 `T` 的 `val b = Boxy.new()` / `Boxy.new()` / `Boxy.new().sz` 统一经 `instantiateSig` + `reportUndet` 报 `E0345`（配对与单文件一致），不得崩溃或零诊断放行 | `decl_index.ts`、`call_sig.ts`、`decl_rules.ts` |
| **FC-6** | **实例化后函数体复查（`post_inst.ts`）** | `resolveCallTargetForInst` 按 `note.implId` 查 `idx.implEntities` 时，优先命中含 `m.body !== null` 的实现实体，确保 `[p1.jn, p1.jni]` 与 `[testSeg, p1.jni, p1.jn]` 两种顺序均能复查 `.jn` 关联函数体内的实例化约束（如 `p3_paired_assoc_fn` 报 `E0305`） | `post_inst.ts:resolveCallTargetForInst` |
| **FC-7** | **Trait 默认方法体 `viaDefault` 不双倍织入** | 同模块配对 `.jn` 已存在同 `canonImplIdOf` 的 trait `impl` 时，`.jni` 侧跳过 `viaDefault` 织入，防止默认方法体被登记两份 | `decl_index.ts:buildIndex` |
| **FC-8** | **无平行状态与门禁守卫** | 不新增模块级可变状态（`E37` 零违规）；不绕过 `expandTypeParamConstraints`（`E40` 零违规）；`E34` capability 跳过 0、`E36` 定型写入冲突 0；下游 `ownership_checker`、`bounds_prover`、`effect_inferencer`、`gen.ts` 只读 `e.ty`/`e.inst.call` | 全链路门禁 |

---

### 1.8 探针维度、语料与验证计划（`IMPLEMENTING` 阶段）

1. **新增语料与执行测试（一分支一文件，内置 `jenny check` 零诊断前置校验与实例化区分断言）**：
   - 规范语料（`compiler/tests/spec_corpus/`）：
     - `E0345` 正例：单文件 `Lim.get()` / `Boxy.new()` / `Boxy.with_val(x)`、配对 `.jni+.jn` 非泛型 `Lim.get()`（`D290`）、配对 `.jni+.jn` 泛型零参 `Boxy.new()` 与带参 `Boxy.with_val(x)`（`D320`，含单行 `=>` 与 `test` 块）、跨模块成员导入 `Boxy.new()` / `Boxy.with_val(x)`、跨模块限定 `m.Boxy.new()` / `m.Lim.get()`、配对形参改名 `T -> U`、配对 trait `impl` 关联函数、配对 `impl` 含 `const` + U1 `@operator("==")`；
     - `E0518` 正例：配对不相交特化 `impl W<i32>` + `impl W<u8>` 选定 `W.mk()`；
     - `E0345` 反例：配对无期望类型 `val b = Boxy.new()` 报 `E0311` + `E0345`（与单文件同码）；
     - `E0317` 反例（若既有语料未覆盖配对场景）：配对模块中同一 `.jn` 重复 `impl Lim { pub fn get() }` 仍报 `E0317`。
   - `compiler/tests/runtime/exec_tests.ts`：新增配对与跨模块正例夹具（内置 `jenny check` 零诊断校验），真跑 `jrt` 断言 `Boxy<i32>` 返回 `4`、`Boxy<i64>` 返回 `8`（不同 `T` 区分实测）及 `Lim.get()`、`W.mk()`、`m.Boxy.new()` 精确值。
2. **撤回变异计划（G4 在导出副本上执行，每刀仅动一处，须变红）**：
   - 变异 1：撤回 `decl_index.ts` 对 `.jni` 蓝图桩的配对收敛 → `D290` / `D320` 配对 `.jn` 正例变回 `TyCoverageError` 且 `D320` `jenny_test` 变回 `unrunnable`；
   - 变异 2：撤回 `post_inst.ts` 优先有体实现实体（或撤回 `impl_pat.ts` `canonImplIdOf` 位置归一）→ 配对形参改名 `T -> U` 或 `jenny_test` 实例化后复查变红；
   - 变异 3（对照交接单完成标准第 3 条）：单独模拟撤回配对路径下 `noteCall` 实例化注解回写 → `D320` `jenny_test` 正例变回 `unrunnable`。
3. **本批次 Fuzz 种子规划**：
   - 新建 `docs/orchestrator/batches/B-20261129-std-prep-assoc-fn/fuzz_seeds.json`（号段 `[825644000, 825645000)`），在 `IMPLEMENTING` 阶段分配种子 `825644000`（已核对 `docs/tests/fuzz_seeds.json` 的 `historical_used_seeds` 与 `allocations` 均未使用），跑 `node tools/fuzz.ts --n 3000 --seed 825644000 --show 0`，要求健全性缺陷 `0 / 0`，不改全局 `docs/tests/fuzz_seeds.json`。

---

### 1.9 影响面预测（`impact-predict`）

导出副本原型对照 `1e2af0e9` 实跑 `node tools/impact_scan.ts`（默认模式与 `--allow-vnext` 两遍，6,617 文件，两遍结果完全一致：相同 6,616、新增拒绝 0、新增接受 0、其他诊断变化 1）：
- `新增拒绝`：**0**；
- `新增接受`：**0**；
- `library/` 与 `benchmarks/`：**0** 变化；
- `其他诊断变化`：**1** 条——`docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p3_paired_assoc_fn/case.jn`（该留出探针首行即注明“实测现态与基线同样抛 `TyCoverageError` 崩溃，即既有台账 `D290`，留作 `D290` 关闭后的回归件”：由 `<内部异常：TyCoverageError>` 变为正确报出 `E0305_NESTED_REF_CTOR_IN_INSTANTIATION`，错误数 `1 → 1`）。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p3_paired_assoc_fn/case.jn"
  ]
}
```

---

## 待用户裁定项

无。

## 请验收线确认项

1. **`D318` 不同根、不并入本单**：交接单 §1 第 2 条明确“第 0 步核对它与 `D290` / `D320` 是否同一缺口……不同根：本单不修，任务日志写明理由，台账 `D318` 不动”。现已实测证实 `D290`/`D320` 根因在 `decl_index.ts:buildIndex` 配对 `.jni`/`.jn` 重复登记两份 `ImplEntity`（`call_sig.ts` 已完整支持用户 `impl` 关联函数），而 `D318` 是单文件 `call_sig.ts:1419` `typeSetAssocFuncSig` 仅查 `BUILTIN_FUNCS` 未接入用户 `impl` 提供者的独立缺口。请核对线确认按“不同根不并入”推进，台账 `D318` 保持不动。
2. **既有留出探针 `p3_paired_assoc_fn/case.jn` 进入 `expected_other_change` 且 `AssocTypeBinding` 保持既有去重口径**：全仓 `impact_scan` 唯一变化文件 `docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p3_paired_assoc_fn/case.jn` 原本就是 `D290` 的回归件（从 `TyCoverageError` 崩溃变为正确报出 `E0305`）；同时 `decl_index.ts` 不对 `AssocTypeBinding` 做按名抑制、仍交由 `resolveAssocBindingResult` 按绑定值去重，确保 `compiler/tests/spec_corpus/E0114/E0114-N35/case.jn` 的 `D258` 冲突诊断（`E0114, E0345`）零漂移。请核对线确认该工程口径。

---

## 需留意事项（告知）

- 导出副本原型全仓 `impact_scan` 实测确认，修复 `D290` + `D320` 后，历史留出探针 [`docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p3_paired_assoc_fn/case.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/p3_paired_assoc_fn/case.jn)（原注“留作 `D290` 关闭后的回归件”）不再触发 `TyCoverageError` 崩溃，转为正确检出 `E0305_NESTED_REF_CTOR_IN_INSTANTIATION`，已列入 `impact-predict.expected_other_change`。
- 配对模块下“无期望类型推不出 `T` 的 `val b = Boxy.new()`”在基线因撞上配对双实体缺陷而报 `E0311 + E0348`（级联），修复后与单文件 `.jn`、跨模块及 `jenny_test` 统一对齐为 `E0311 + E0345`（非崩溃、非放行，属同一根因自然收敛）。
- `D318` 已确认与 `D290`/`D320` 不同根（单文件 `typeSetAssocFuncSig` 缺用户 `impl` 提供者分支），按交接单 §1 第 2 条与第 0 步核对答复不并入本单，台账 `D318` 保持开放待后续排期。
- 按第 0 步核对补充落实两项结构收敛：① 复用既有唯一键函数 `surface_ast.implEntityKey`（`impl_pat.ts` 未改，未新建第二份键函数）；② 抽取 `decl_index.ts:findImplEntityForMethod` 供 `post_inst.ts` 与同源触点 `gc_cycle_graph.ts` 共用（避免 `.jni` 在前时 GC 强环闭包静默漏报）。
- 返工轮（`3d3ebc1c`）补锁与精简：① 既有 `E0345-P115` 使用 `==` 被结构相等兜底掩盖，返工新增非 `==` 算符配对语料 `E0339-P51`（`@operator("+")`）并纳入 `exec_tests` #124，撤回 `opOfProv` U1 回退实测报 `E0339` 变红；② 全仓 8 处 `memberCands`/`memberAll`/`opCands` 消费点逐一核查证明原 FC-7 `viaDefault` 跳过分支无可观测差异，已删除该分支与 `jnImplKeys`，使剩余全部改动分支 100% 承重且被单点撤回变异击杀。

## 流程摩擦

- `compiler/tools/docs_audit.ts` / 交接单自动追加 `step0_notes` 要求零失效链接且交接单前文不改写，但 `80d8d60b` 追加的第 0 步核对补充原文含未加反引号的 Jenny 切片类型 `[](u8?)`，被 `docs_audit.ts` 误匹配为 Markdown 失效链接 `u8?` 致退出码 1；处理方式为仅给该处类型记号补反引号（不改原文一字语义）后 `docs_audit.ts` 恢复 0 失效链接通过。

---

## 2. 实施与提交态自检（`IMPLEMENTING`）

### 2.1 G2 先写用例跑红（基线 `e250a254` 实测）

在改动任何编译器源码前，先落盘全部 14 条独立单分支语料、`exec_tests.ts` #124 与 `gc_policy_tests.ts` `GC-P11`，实测跑红：
- `spec_corpus --strict --only <14 条新语料>`：**8 / 14 红**（6 条单文件/跨模块/守卫对照绿；8 条配对用例全红——`E0345-P109`/`P110`/`P114`/`P115`/`P116` 抛 `TyCoverageError`，`E0345-P111` 误报 `E0348`，`E0345-N425` 误报 `E0311, E0348` 缺 `E0345`，`E0518-P2` 误报 `E0518`）；
- `gc_policy_tests.ts`：**`GC-P11` 红**（`.jni` 在前时 `post_inst` 漏报 `E0305`，实得 `[]`）；
- `exec_tests.ts`：**#124 红**（`E0345-P109/case.jn` 在内置 `checkFile` 抛 `TyCoverageError`）。

### 2.2 实施改动与第 0 步核对补充落实（提交 `5044797a`）

| 文件 | 改动内容 | 修法性质 |
| :--- | :--- | :--- |
| [`compiler/src/verify/decl_check/decl_index.ts`](../../../compiler/src/verify/decl_check/decl_index.ts#L371-L452) | `buildIndex` 直接复用 [`surface_ast.ts:58`](../../../compiler/src/frontend/surface_ast.ts#L58) 唯一键函数 `implEntityKey`（`impl_pat.ts` 未改），按 `(modKey, implEntityKey)` 收集 `.jn` 实现体 `jnImplKeys` / `jnImplFns` 与 `.jni` 蓝图桩 `bpStubFns`；跳过已有 `.jn` 实现体的 `.jni` 无体桩与重复 `viaDefault` 织入；`opOfProv` 在 `.jn` 省略 `@operator` 时沿用配对 `.jni` 桩上的 `@operator`（U1）；`ConstDecl` 与 `AssocTypeBinding` 维持既有逻辑 | **根本解决**（规则唯一生产者处收敛，零平行表、零特判、零临时措施） |
| [`compiler/src/verify/decl_check/decl_index.ts`](../../../compiler/src/verify/decl_check/decl_index.ts#L692-L707) | 新增并导出单源函数 `findImplEntityForMethod(idx, implId, methodName)`：按 `implId` 与成员名检索 `idx.implEntities`，优先返回 `fn.body !== null` 的实现实体，无有体实体时回退任意匹配实体 | **根本解决**（消除 `post_inst` / `gc_cycle_graph` 两处重复查找与 `.jni` 在前静默漏检） |
| [`compiler/src/verify/decl_check/post_inst.ts`](../../../compiler/src/verify/decl_check/post_inst.ts#L596-L598) | `resolveCallTargetForInst` 改调 `findImplEntityForMethod(dc.in.idx, note.implId, c.name)` | **根本解决**（共用唯一入口） |
| [`compiler/src/verify/gc/gc_cycle_graph.ts`](../../../compiler/src/verify/gc/gc_cycle_graph.ts#L700-L702) | 泛型调用体展开改调 `findImplEntityForMethod(idx, note.implId, c.name)`（落实第 0 步核对补充 #2） | **根本解决**（共用唯一入口，消除 `.jni` 在前失败开放） |

### 2.3 必做失败关闭防线逐号落点（提交 `5044797a`）

| 编号 | 落点（`文件:行号`） | 核对结果 |
| :--- | :--- | :--- |
| **FC-1** | `decl_index.ts:375-395, 410-418`（`isJniEnt` + `pairKeyOf` + `m.body === null && jnImplFns.has(...)`） | 已落实；同 `.jn` 重复 `impl`（`E0317-N28`）与跨模块重叠（`E0317-N29`）仍报 `E0317` |
| **FC-2** | `decl_index.ts:376` 复用 `surface_ast.ts:58-98` `implEntityKey`（含位置归一 `?0, ?1, ...` 与 `D94` `?(inner)` 前缀包裹） | 已落实；`E0345-P114` 改名 `T -> U` 通过且 `b1/a/m.jn`（`([]u8)?` vs `[](u8?)`）零变化 |
| **FC-3** | `decl_index.ts:398-405`（`opOfProv` 沿用 `bpStubFns` `@operator`）、`decl_index.ts:434-445`（保留 `ConstDecl` 与 `AssocTypeBinding` 原登记） | 已落实；`E0345-P115`（`const` + U1 `@operator("==")`）通过，`E0114-N35` 零漂移（`E0114, E0345`） |
| **FC-4** | `decl_index.ts:410-452` 唯一生产 → `call_sig.ts:598-731` / `synth.ts:945` / `gen.ts` 零特判消费 | 已落实；`gen.ts` 零改动，全矩阵 `E0345-P108`～`P116`、`E0518-P2` 及 `exec_tests` #124 全通 |
| **FC-5** | `decl_index.ts:418` + `call_sig.ts:602-728` + `decl_rules.ts:863-883` | 已落实；`E0518-P2` 唯一选定通过，`E0345-N424`/`N425` 统一报 `E0311, E0345` |
| **FC-6** | `decl_index.ts:692-707` `findImplEntityForMethod` → `post_inst.ts:596` 与 `gc_cycle_graph.ts:700` | 已落实；`GC-P11` 锁 `.jni` 在前时 `E0305` 与 `W0308` 双检出 |
| **FC-7** | `decl_index.ts:421`（`!(isBp && jnImplKeys.has(pk))` 跳过配对 `.jni` 重复 `viaDefault`） | 已落实 |
| **FC-8** | 零新增模块级可变状态、零绕过 `expandTypeParamConstraints` | 已落实；`E34` capability 0、`E36` 冲突 0、`E37` 15/15、`E40` 0 绕过 |

### 2.4 三刀单点撤回变异实测（`5044797a` 导出副本）

每刀仅改 1 处并立即恢复原文件，均在 `git archive 5044797a` 临时副本上实测：

| 刀次 | 单点撤回位置 | 实测变红用例与输出 |
| :---: | :--- | :--- |
| **变异 1** | `decl_index.ts:418` 撤回 `if (isBp && m.body === null && jnImplFns.has(...)) continue;` | `spec_corpus --only E0345-P109,E0345-P110` **0/2 失败**（均抛 `TyCoverageError`）；`jenny run E0345-P110/case.jni` **0/3 失败**（3 项全报 `unrunnable: 泛型关联函数 Boxy.new 缺检查器实例化注解`） |
| **变异 2** | `decl_index.ts:703-704` 撤回 `findImplEntityForMethod` 优先 `fn.body !== null`（退回直接 `return { entity, fn }` 取首匹配） | `gc_policy_tests.ts` **`GC-P11` 失败**（`post_inst` 漏报 `E0305`，实得 `[]`）；独立直调 `checkGcStrongCycles` 对同一 `GC-P11` 样本实测 **`W0308 count: 0`**（`gc_cycle_graph` 同步漏报） |
| **变异 3** | `decl_index.ts:376` 将 `pairKeyOf` 从 `implEntityKey(...)` 退回不做形参位置归一的 `implIdOf(ent)` | `spec_corpus --only E0345-P114`（`T -> U` 改名正例）**0/1 失败**（抛 `TyCoverageError`）；`jenny run E0345-P114/case.jni` **0/2 失败**（2 项全报 `unrunnable: 泛型关联函数 Boxy.new 缺检查器实例化注解`） |

### 2.5 提交态门禁、跨模块核对、`patch_census` 与 Fuzz 实测（提交 `5044797a`）

- **`npm run typecheck`**：`tsc 0 错误`；
- **G4 导出副本 `regress.ts` + `regress.ts --catalog`**：**42 / 42 通过**，`--catalog` 309 / 309 一致：
  - `E16 规范语料`：2794 条，`run 2772/2772`，`gap 18`，`known 4`（128 / 128 码）；
  - `E20 参考执行`：**124 / 124** 通过（含 #124 覆盖全部 10 组正例的 `checkFile` + `jenny run` `.jn`/`.jni`）；
  - `E23 参考执行·差分`：接受且干净 543（+10）、未验证 225、**健全性缺陷 0（内存）/ 0（类型）**、拒绝且违例 282、illtyped 327、疑似误拒 186、非内存拒绝 1054（+4）；
  - `E24 差分模糊`（默认种子 1 × 1000）：接受 120（干净 91 / 未验证 29），**健全性缺陷 0 / 0**；
  - `E34 能力缺口门禁`：2878 单元，接受 768，capability 跳过 **0**；
  - `E36 typeOf 写入冲突`：7379 单元，冲突 **0**；`E37` 15/15；`E38` 3/3；`E40` 52 文件 0 绕过；`E42` `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；
- **`gc_policy_tests.ts`**：**11 / 11** 通过（含 `GC-P11`）；
- **第 0 步核对补充点名核对（`E0114-N35` 与跨模块 `E0317` 零漂移）**：
  - `spec_corpus --strict --only E0317-N6,E0317-N19,E0317-N20,E0317-N21,E0317-N22,E0317-N23,E0317-N24,E0317-N25,E0317-N26,E0317-N28,E0317-N29,E0317-P3,E0317-P7,E0114-N35`：**14 / 14 通过**（`E0114-N35` 仍精确报 `E0114, E0345`；既有跨模块重叠 `E0317-N6` 与新增配对+跨模块重叠 `E0317-N29` 均精确报 `E0317`）；
- **批次新种子 Fuzz**（[`docs/orchestrator/batches/B-20261129-std-prep-assoc-fn/fuzz_seeds.json`](../../orchestrator/batches/B-20261129-std-prep-assoc-fn/fuzz_seeds.json)，种子 `825644000`，`phase: "IMPLEMENTING"`，未改全局表）：
  - `node tools/fuzz.ts --n 3000 --seed 825644000 --show 0`：语料种子 2487，变异体 1995（跳过 1005），累计 283,987 步，接受 301（干净 212 / 未验证 89），拒绝 1694，**健全性缺陷 0（内存）/ 0（类型）**，R5b **0**；
- **`patch_census.py`（对照 `origin/develop`）**：`S: 57 (+0)`、`F: 23 (+0)`、`T: 7 (+0)`、`R: 280 (-1)`（`decl_index.ts` 原注释净减 1 条轮次标记）、`W: 114 (+0)`、`K: 39 (+0)`、`G: 9 (+0)`——全部补丁指标零净增；
- **`impact_scan`（对照 `origin/develop`，经 `preflight.ts` 验证）**：`新增拒绝 0`、`新增接受 0`、`其他诊断变化 1`（完全命中 `impact-predict.expected_other_change` 中的 `p3_paired_assoc_fn/case.jn`，`library/` 与 `benchmarks/` 零变化）。

---

## 3. 没做 / 交接（G5）

- **实现提交**：`5044797a`（`feat(compiler)`）；文档与台账收口提交见本分支末次 `docs(tasks)` 提交。
- **声称关闭条目**：台账 [`D290`](../../ledger/compiler.md#d290)、[`D320`](../../ledger/compiler.md#d320)（状态均标“已修复，待独立验收”）；交接单 §1、§2、第 0 步核对补充 6 项全部达成。
- **G2 红格与 G4 结果**：G2 先红 `spec_corpus` 8/14 红、`GC-P11` 红、`exec_tests` #124 红；G4 导出副本 `regress` 42/42、`--catalog` 309/309、`gc_policy_tests` 11/11、3 刀单点撤回变异全红、fuzz `825644000` 缺陷 0/0、`preflight.ts` 退出码 0、`docs_audit` 失效链接 0。
- **修法性质汇总**：根本解决 2 项（`buildIndex` 配对提供者收敛；`findImplEntityForMethod` 共用有体实体选取），补丁 0 项，临时措施 0 项（新登记 0、退役 0）；`patch_census` 各项 `+0`（`R -1`）。
- **已知未做**：[`D318`](../../ledger/compiler.md#d318) 经第 0 步实测与核对确认不同根，本单不修、台账维持开放待后续类型集专项单处理。

---

## 4. 返工轮（2026-11-29，提交 `3d3ebc1c`）

回应独立验收报告 [`2026-11-28_std_prep_assoc_fn_acceptance.md`](../../tests/2026-11-28_std_prep_assoc_fn_acceptance.md) §5 必改清单（缺测试锁 `test_gap`，未涉及缺陷或架构返工，未触发铁律 5）：

### 4.1 必改项逐条落实

1. **U1 `@operator` 回退补锁（非 `==` 算符）**：
   - 新增独立单分支配对语料 [`compiler/tests/spec_corpus/E0339/E0339-P51/`](../../../compiler/tests/spec_corpus/E0339/E0339-P51/)（`case.jni` 声明 `@operator("+") pub fn add(self, o: V) -> V`；`case.jn` 省略 `@operator` 属性并实现 `self.x * 10 + o.x`；在 `.jn` 函数体 `go()` 与 `.jni` `jenny_test` 均调用 `V.mk(2) + V.mk(3)` 并断言结果为 `23`，可严格区分操作数次序与非默认运算）；
   - 将 `E0339/E0339-P51/case.jn`（`--fn go`）与 `E0339/E0339-P51/case.jni`（2 项 `outcomes`）纳入 [`compiler/tests/runtime/exec_tests.ts`](../../../compiler/tests/runtime/exec_tests.ts) #124，同步执行 `checkFile` 零错误校验与 `jenny run` 真跑断言。
2. **FC-7 `viaDefault` 跳过分支排查与清理（原 `decl_index.ts:421` `!(isBp && jnImplKeys.has(pk))`）**：
   - 逐一核查全仓消费 `memberCands` / `memberAll` / `opCands` 的全部 8 处读点，确认该分支在现行架构下**严格无可观测差异**：
     1. `call_sig.ts:603`（关联函数候选）与 `decl_index.ts:674`（`hasUserDrop`）：显式过滤 `!p.viaDefault`；
     2. `call_sig.ts:480` 与 `operators.ts:421`：仅布尔判空（`.length > 0`）；
     3. `decl_index.ts:479`（`pickProvider`）：固定取首个非默认或首个默认命中（`hits.filter(h => !h.prov.viaDefault)[0] ?? hits[0]!`），不判多候选歧义；
     4. `decl_rules.ts:646, 666`（同模块成员/算符重叠 `E0317`）：仅比对 `other.entity.id < me.id`；所有产出诊断的 `.jn` 检查入口均以 `.jn` 为 `files[0]`、`.jni` 在后（`e_jn.id < e_jni.id`），直检 `.jni` 不传入 `.jn`，因此配对 `.jni` 的 `viaDefault` 永不触发误报；
     5. `decl_check.ts:81, 92`（`checkPackageImplOverlap`）：接收经 `mergePairedAst` 合并后的单模块 AST，配对 `.jni`/`.jn` 不会分立并存；
     6. `gen.ts:472`（`jenny run` 就地定型）：丢弃诊断，且 `gen.ts:501` 对 `inputs` 中全部 `ImplDecl` 均发射 `viaDefault` 候选。
   - **处理决定**：从 [`compiler/src/verify/decl_check/decl_index.ts`](../../../compiler/src/verify/decl_check/decl_index.ts) 删除无实际作用的 `!(isBp && jnImplKeys.has(pk))` 条件与 `jnImplKeys` 集合（净减 3 行），使本单全部剩余新增分支 100% 承重且全部被单点撤回变异击杀。

### 4.2 完整撤回变异实测表（含返工补齐的第 4、5 刀）

每刀仅改 1 处并在导出副本上独立实测：

| 刀次 | 单点撤回位置 | 实测结果 |
| :---: | :--- | :--- |
| **变异 1** | `decl_index.ts:416` 撤回 `if (isBp && m.body === null && jnImplFns.has(...)) continue;` | **变红**：`spec_corpus --only E0345-P109,E0345-P110` 0/2 失败（均抛 `TyCoverageError`）；`jenny run E0345-P110/case.jni` 0/3 失败（`unrunnable`） |
| **变异 2** | `decl_index.ts:701-702` 撤回 `findImplEntityForMethod` 优先 `fn.body !== null` | **变红**：`gc_policy_tests.ts` `GC-P11` 失败（`post_inst` 漏报 `E0305`）；独立直调 `checkGcStrongCycles` 实测 `W0308 count: 0` |
| **变异 3** | `decl_index.ts:376` 将 `pairKeyOf` 从 `implEntityKey(...)` 退回 `implIdOf(ent)` | **变红**：`spec_corpus --only E0345-P114`（`T -> U` 改名）0/1 失败（`TyCoverageError`）；`jenny run E0345-P114/case.jni` 0/2 失败（`unrunnable`） |
| **变异 4（返工新增）** | `decl_index.ts:401` 撤回 `opOfProv` 中的 `if (bpFn !== undefined) return ownOperatorOf(bpFn);`（`git archive 3d3ebc1c` 导出副本实测） | **变红**：`spec_corpus --strict --only E0339-P51` **0/1 失败（多 `E0339`，退出码 1）**；`jenny check E0339-P51/case.jn` 报 `[E0339_UNKNOWN_MEMBER_OR_METHOD] 类型 'V' 未实现二元运算符 '@operator("+")'`（退出码 1） |
| **变异 5（FC-7 清理实证）** | 原 `decl_index.ts:421` 删除 `!(isBp && jnImplKeys.has(pk))` 与 `jnImplKeys`（即提交 `3d3ebc1c` 现态） | **全量存活且零差异（已正式删除该防御分支）**：`regress.ts` 42/42、`E16` 2773/2773、`E20` 124/124、`gc_policy_tests` 11/11、含配对 trait `impl` 语料 `E0345-P116` 与验收探针 `H12` 均零回归；理由见 §4.1 第 2 条 8 消费点论证 |

### 4.3 返工提交态门禁实测（提交 `3d3ebc1c` 导出副本）

- **`npm run typecheck`**：`tsc 0 错误`；
- **G4 导出副本 `regress.ts` + `regress.ts --catalog`**：**42 / 42 通过**，`--catalog` **309 / 309 一致**：
  - `E16 规范语料`：**2795 条**，`run 2773/2773`，`gap 18`，`known 4`（128 / 128 码）；
  - `E20 参考执行`：**124 / 124** 通过（#124 覆盖全部 11 组正例含 `E0339-P51` `.jn`/`.jni`）；
  - `E23 参考执行·差分`：接受且干净 **544**（+1）、未验证 225、**健全性缺陷 0（内存）/ 0（类型）**、拒绝且违例 282、illtyped 327、疑似误拒 186、非内存拒绝 1054；
  - `E24 差分模糊`（默认种子 1 × 1000）：接受 116（干净 85 / 未验证 31），**健全性缺陷 0 / 0**；
  - `E34 能力缺口门禁`：2879 单元，接受 769，capability 跳过 **0**；
  - `E36 typeOf 写入冲突`：7380 单元，冲突 **0**；`E37` 15/15；`E38` 3/3；`E40` 52 文件 0 绕过；`E42` `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；
- **`gc_policy_tests.ts`**：**11 / 11** 通过；
- **本返工轮流程摩擦**：无（前序轮已上报并解决的 `docs_audit.ts` 反引号问题不重复上报）。
