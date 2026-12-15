# 任务交接单：`T-20261215-d487-mono-isize-headkey`（`D487` 单态化宿主头键 `isize`/`usize` 字长规范化）

- **任务 ID**：`T-20261215-d487-mono-isize-headkey`
- **所属批次**：`B-20261215-d487-mono-isize-headkey`（编译器定向缺陷修复单，解除标准库批次 `B-20261215-s1-1` 第 4 单 `T-20261215-s1-1-math-mod` 阻塞）
- **来自 / 交给**：`agy-design`（根因定位、台账登记与起草） → `agy-code`（实施修复与回归） → `claude-acceptance`（独立留出探针、32/64 位校验与撤回变异验收）
- **优先级**：P0（阻塞 `v0.3` 标准库 Batch S1-1 `std.math` 门面收尾）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **执行宿主**：Linux `aarch64`（带 `clang` / `gcc` 与 ASan/UBSan/LSan，**无 32 位原生工具链**；本单 32 位覆盖由 `E49` `targetPtrBytes: 4` 单态化单测与 `generateC99Program(..., { targetPtrBytes: 4 })` 代码生成校验保证，真 32 位原生编链运行由用户在 Windows 宿主补测，不作为当前宿主硬门禁）
- **结构设计卡**：不适用（`step0_required: false`——定向单一根因缺陷修复，复用既有 `sema/type_subst.ts#canonScalarForMatch` 单一真值，不改变 AST 语义身份，不新增旁注表或平行状态）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md#d487)（`D487`）
  - 规范依据：[`docs/design/specs/reference/02_type_system.md`](../design/specs/reference/02_type_system.md)（`isize`/`usize` 为 `i32`/`i64` 与 `u32`/`u64` 平台透明目标别名）、[`docs/design/specs/reference/03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md)
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 背景与实测根因

在标准库批次 `B-20261215-s1-1` 第 4 单 `T-20261215-s1-1-math-mod` 中，冻结蓝图 `library/std/math/mod.jni` 为定宽整数（`i8`/`i16`/`i32`/`i64`/`u8`/`u16`/`u32`/`u64`）声明了扩展 Trait 实现，并在测试中调用 `isize { 16 }.is_power_of_two()` 与 `isize { 17 }.next_power_of_two()`。`jrt` 全绿，但 C99 后端报：

```text
[BUILTIN_METHOD_UNSUPPORTED] C99-2a 暂不支持 `i64.is_power_of_two`：未支持的实例方法调用：is_power_of_two
```

**根本原因（经源码逐行核实）**：
1. `compiler/src/sema/type_subst.ts` L486 的 `implTargetHeadKey(t)` 对 `TypeName("isize")` / `TypeName("usize")` 原样返回 `"isize"` / `"usize"`，而同文件 L510 已有唯一规范化函数 `canonScalarForMatch(name, ptrBytes)`（`isize → i32/i64`，`usize → u32/u64`），并在 `matchImplTargetPattern` 及 `reduceTypeWithAssocInternal`（L1044–1049）中使用。
2. `compiler/src/backend/lower/mono.ts` 在登记与预过滤 `impl` 块时全部直接调用无字长参数的 `implTargetHeadKey(...)`：
   - 登记 `impl SignedMathExt for i64` 时 `targetKey = "i64"`（32 位下 `impl SignedMathExt for i32` 为 `"i32"`）；
   - 扫描 `isize { 16 }.is_power_of_two()` 时 `ownerKey = "isize"`；
   - `x.targetKey === candOwnerKey` 预过滤把匹配 `impl` 全部滤空，导致已配置 `targetPtrBytes` 的 `pickMatchingImpl` 根本没有机会运行，单态实例缺失；
   - 到 `compiler/src/backend/c99/emit_call.ts` L1070 时，`tryFindMonoMethod` 经 `serializeTypeKey(isize)` 规范化为 `"i64"` 在 `ctx.mono.fns` 查不到实例，遂跌落内建表抛出 `BUILTIN_METHOD_UNSUPPORTED`。
3. 同一头键未规范化在 `compiler/src/backend/lower/mono.ts` 共有 **10 处触点**：
   - 登记侧：L651（固有/Trait `impl` 索引）、L690（`bpOpStubs`）、L701（`operatorIndex`）；
   - 查找侧：L1139（用户 `@operator`）、L1339（`enqueueFmtTraitImpls`：`Display`/`Debug`/`FmtWrite`）、L1468（`recordVTable`：`dyn` 虚表）、L1765 & L1767（实例方法与静态关联函数调用，含 L1776 `structs.has(ownerKey)`）、L1858（`mut []T` 只读回退，规范化后仍为 `"[]"`）、L2405（`iter fn` 宿主键）。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

### 2.1 先建任务日志与修复表，先写红测
1. 按 [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md) §4 新建任务日志 `docs/log/tasks/T-20261215-d487-mono-isize-headkey.md`，写明影响面触点表（逐项确认 `compiler/src/` 全部 `implTargetHeadKey` 与 `mono.ts` 宿主索引触点）、修复表（修法性质必须为**根本**，不新增旁注表或局部补丁分支）与验收矩阵。
2. 先在 `E49`（`compiler/tests/lower/c99_abi_lower_tests.ts`）与 `E50`（`compiler/tools/c99_diff.ts` 或其已接入的 C99 差分测试集）新增针对 `D487` 的回归用例并**先跑红**确认能复现原缺陷。

### 2.2 单一真值根本修复
1. **`compiler/src/sema/type_subst.ts`**：
   - 扩展 `implTargetHeadKey(t: TypeExpr, targetPtrBytes?: 4 | 8): string`：当 `t.kind === "TypeName"` 且传入 `targetPtrBytes` 时，直接复用同文件 `canonScalarForMatch(nomName(t), targetPtrBytes)`（不传 `targetPtrBytes` 时保持原行为，兼容无字长上下文的 `buildAssocTypeIndex` L849）。
2. **`compiler/src/backend/lower/mono.ts`**：
   - 统一通过 `ctx.implMatchOpts.targetPtrBytes ?? 8`（或文件内 1 行无状态辅助 `monoHeadKey(ctx, t) => implTargetHeadKey(t, ctx.implMatchOpts.targetPtrBytes ?? 8)`）替换 `mono.ts` 内全部 10 处 `implTargetHeadKey(...)` 调用（L651/L690/L701/L1139/L1339/L1468/L1765/L1767/L1858/L2405）；
   - 同时复核 `mono.ts` 中 `enqueueFn`、`recordDerivedTrait`、`emit_call.ts`、`emit_decl.ts` 等下游路径在 `isize`/`usize` 64 位与 32 位双向调用（`impl Trait for i64/i32/u64/u32` 经 `isize`/`usize` 调用，以及 `impl Trait for isize/usize` 经 `i64`/`i32`/`u64`/`u32` 调用，以及同一程序混合调用 `isize` 与 `i64` 时的去重与 C 符号唯一性）均无重复定义、无键失配、无类型冲突。
3. **补齐完整双端 & 双字长回归矩阵**：
   - **`E49`（`compiler/tests/lower/c99_abi_lower_tests.ts`，64 位 `targetPtrBytes: 8` + 32 位 `targetPtrBytes: 4` 双档）**：
     1. 扩展 Trait 实例方法：`impl Ext for i64` + `impl Ext for i32` + `impl Ext for u64` + `impl Ext for u32`，调用方**仅**在 `isize` / `usize` 上调用扩展方法（不预先在定宽类型上调用），验证 64 位精确命中 `i64`/`u64` 单态实例、32 位精确命中 `i32`/`u32` 单态实例，且 `generateC99Program` 在 64 位与 32 位均零错误生成；
     2. 混合去重：同一程序同时在 `isize` 与 `i64`（32 位下 `isize` 与 `i32`）调用同一扩展 Trait 方法，验证只生成**一份**单态实例且 C 符号无重定义；
     3. 扩展 Trait 静态关联函数：`trait Mk { fn mk(v: Self) -> Self }` 的 `isize.mk(...)` / `usize.mk(...)` 在 64 位与 32 位均正确收集并生成；
     4. `dyn` 虚表擦除：`val d: dyn Ext = isize { 16 }`（及 `usize`）在 64 位与 32 位均正确生成 `MonoVTableInst` 与对应方法槽；
     5. Trait 默认方法：`trait WithDef { fn twice(self) -> Self { ... } }` 在 `impl WithDef for i64/i32` 上经 `isize` 调用正确收集并生成；
     6. 自定义 `@operator` 或 `Display` 路径：若语言规范允许对目标别名触发（如用户自定义结构体包裹或 Trait 实现路径），核实规范合法场景（注意不违反内建标量孤儿/重定义规则，凡被前端合法放行的路径在 `mono.ts` 均须对齐）。
   - **`E50`（`compiler/tools/c99_diff.ts`）**：
     - 至少新增覆盖 `isize`/`usize` 调定宽整型扩展 Trait 方法（含返回 `bool`、`Self`、`Self?` 如模拟 `is_power_of_two` / `next_power_of_two`）、静态关联函数、`dyn Trait` 擦除及 `isize`+`i64` 混合调用的 `jrt ↔ C99` 黄金差分用例，确认 Clang/ASan/UBSan/LSan + GCC 常驻档双端输出一致且 `live_allocs == 0`。
   - **撤回变异自证**：在临时导出副本上撤回 `mono.ts` 的 `targetPtrBytes` 透传（复原为无字长 `implTargetHeadKey`），验证新增的 `E49` 与 `E50` 用例 100% 跑红被击杀。
4. **更新台账与文档**：
   - 在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 更新 `D487` 总览短状态为 `待验收`，并在 `### D487` `- **状态轨迹**：` 末尾追加 `- → **已修，待独立验收**（...）`（严禁改写既有历史行）；
   - 补全任务日志 `docs/log/tasks/T-20261215-d487-mono-isize-headkey.md` 与本交接单末尾“## 完成情况汇总”。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`（规范卷与生成物）、`library/**`（标准库蓝图或实现）、`runtime/**`、`formal/**`、`tools/**`、`docs/plan/**`、`MEMORY.md`、`docs/design/archive/**`；
- **严禁**通过只修 L1765 单点或新增旁注表/补丁映射表来绕过（必须经 `implTargetHeadKey(..., targetPtrBytes)` 根本统一覆盖 `mono.ts` 全部 10 处触点）；
- 不顺手改写 `D487` 之外的既有开放缺陷（如 `D477`/`D478`/`D481`）。

---

## 4. 完成标准（实施方提交态实测）

1. **回归门禁全绿（不跑 `--full`，全量常驻门禁）**：
   - `cd compiler && npm run typecheck`（`E19` 0 错误）；
   - `cd compiler && node tools/regress.ts` 全 52 项全绿（`E43`、`E49`、`E50` 含新增用例全部实跑通过）；
   - `cd compiler && node tools/regress.ts --catalog` 一致；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`；
   - `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项补丁指标无异常净增（预期全 `0` 或负增），数据记入任务日志；
   - `node tools/preflight.ts --task T-20261215-d487-mono-isize-headkey --base develop` 退出码 `0`。
2. **独立验收提示（`claude-acceptance`）**：
   - 核查 diff 仅改 `sema/type_subst.ts`、`backend/lower/mono.ts`、对应测试与 `docs/ledger/compiler.md` / 日志 / 交接汇总，验证修法性质为“根本”；
   - 编写独立留出探针（覆盖 `isize`/`usize` 64 位实跑 + `targetPtrBytes: 4` 32 位单态化与 C99 代码生成、扩展 Trait 方法/静态方法/默认方法/`dyn` 虚表、以及与 `library/std/math/mod.jni` 同构的 `isize { 16 }.is_power_of_two()` / `isize { 17 }.next_power_of_two() == 32` 场景）；
   - 执行撤回变异验证 100% 击杀，跑 `cd compiler && node tools/regress.ts --full --fast`，并在 `docs/ledger/compiler.md` `D487` 状态轨迹追加已验收结论。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方 / 分支 / 实现提交**：`agy-code` / `orch/T-20261215-d487-mono-isize-headkey` / `57d826b6c`
- **范围裁定**：按 2026-12-16 决策单 [`T-20261215-d487-mono-isize-headkey_Q1.md`](../orchestrator/batches/B-20261215-d487-mono-isize-headkey/decisions/T-20261215-d487-mono-isize-headkey_Q1.md) 选 A，同批根治 `compiler/src/sema/type_subst.ts`、`compiler/src/backend/lower/mono.ts`（10 处头键 + L1776 零形参内建标量 `effectiveSelfTy`）、`compiler/runtime/jrt.ts`（方法/算符表 `this.normHead` 规范化）、`compiler/src/verify/decl_check/call_sig.ts`（静态关联函数 `normHead(host, pb)` 规范化）及下游复核发现的 `compiler/src/backend/c99/emit_expr.ts`（L870–874 `instBinop` 经 `ctx.substType` 代换 `Self`）；全部 5 项均为**根本**解决，0 补丁、0 临时措施。
- **新增回归**：`E49` T22 [`compiler/tests/c99/d487_mono_isize_headkey_tests.ts`](../../compiler/tests/c99/d487_mono_isize_headkey_tests.ts)（7 项 64+32 位双档与双端全矩阵，全正例内置 `prepareCheckedCoreProgram` 零诊断前置校验）+ `E50` [`compiler/tools/c99_diff.ts`](../../compiler/tools/c99_diff.ts) `G5:D487-isize-usize-headkey`。
- **提交态实测（提交 `57d826b6c`）**：
  - `node tools/orchestrator.ts verify`：**✅ 通过**（`57d826b6` 首次 `578.9s` 与含台账的 `d581e22a` 复核 `382.0s` 均已由主控入账）：`regress` **52/52**、`regress --catalog` **一致**、`impact_scan` **0 预期外差异**、`patch_census` **7 项 0 净增**（`S=108 F=45 T=7 R=214 W=173 K=39 G=13`）；
  - `E49` T22 独立套件：**7 / 7 通过**（G2 先红 6/7 失败）；`E50` D487 Clang+ASan/UBSan/LSan 与 GCC：**均 1 / 1 通过**（G2 先红 1/1 失败）；
  - 导出副本撤回变异：**5 / 5 击杀（100%）**（M1 `monoHeadKey` / M2 `mono:1776` / M3 `jrt.normHead` / M4 `call_sig.normHead` / M5 `emit_expr.substType` 均同时击杀 `E49` 与 `E50`）；
  - 本批次新种子 `fuzz`（种子 `226118000`，已登记至批次 `fuzz_seeds.json`）：2044 变异体，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0；
  - `docs/ledger/compiler.md`：`D487` 短状态已更新为 `待验收` 并追加状态轨迹；`node compiler/tools/docs_audit.ts` 退出码 `0`。
- **任务日志**：[`docs/log/tasks/T-20261215-d487-mono-isize-headkey.md`](../log/tasks/T-20261215-d487-mono-isize-headkey.md)


---

## 人工决策记录（Q1：开工实测发现 jrt.ts 方法分派与 decl_check/call_sig.ts 静态关联函数存在与 D487 同根）

- **选择：** A（（推荐）扩大本单范围，同批根治 type_subst.ts + mono.ts（含 L1776）+ jrt.ts + decl_check/call_sig.ts，完整交付交接单全部 E49/E50 用例）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-16 00:08:42 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261215-d487-mono-isize-headkey/decisions/T-20261215-d487-mono-isize-headkey_Q1.md`

---

## 验收结论

- **结论：** 已验收
- **验收方 / 日期**：`claude-acceptance` / 2026-12-16；待验提交 `49d2d48d`（实现 `57d826b6c`），merge-base `80ee7103`
- **报告**：[`2026-12-15_d487_mono_isize_headkey_acceptance.md`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md)；留出探针 [`2026-12-15_d487_mono_isize_headkey_acceptance_probes/`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/README.md)
- **实测摘要**：主控 `regress --full --fast` 52/52、`--catalog` 一致、`patch_census` 0 净增、`impact_scan` 预测外 0、新种子 fuzz `226118001` / `226118002`（`--gc-fault`）健全性缺陷 0；五维留出探针 H01～H10 待验树 10/10，基线 0/10（64 位 `jrt` ↔ C99 实跑 `live=0`，32 位单态化 / C99 生成实例断言）；撤回变异 6/6 击杀（含验收自加 M6“字长写死 8”，被 32 位断言抓到）。
- **修法性质**：`type_subst.ts`、`mono.ts`（10 处头键 + L1776）、`jrt.ts`、`call_sig.ts`、`emit_expr.ts` 均判为**根本**；0 补丁、0 临时措施。
- **台账**：`D487` → 已验收（根本）；范围外新登记 `D488`（32 位 `jrt` 不按目标字长建模 `isize`/`usize`；本单使一个只在 32 位合法的双 `impl` 程序在 32 位 `jrt` 下误分派）、`D489`（C99 `dyn` 擦除含 `Self` 签名方法的 Trait 报 `LAYOUT_UNRESOLVED`）、`D490`（`u64 { 64 }` 直接擦除进栈 `dyn`：检查器放行、`jrt` 报 UAF），均不计入本单健全性缺陷。
- **留给后续**：真 32 位原生编链运行仍由用户在 Windows 宿主补测；`emit_expr.ts` 是 Q1 所列 4 个文件之外的第 5 个改动文件（下游复核所需，已核实是根本修复）。
