# 任务日志：`T-20261215-d487-mono-isize-headkey`（`D487` 宿主头键 `isize`/`usize` 字长规范化）

- **任务 ID**：`T-20261215-d487-mono-isize-headkey`（所属批次 `B-20261215-d487-mono-isize-headkey`）
- **执行方**：`agy-code`（实施线）
- **工作分支**：`orch/T-20261215-d487-mono-isize-headkey`（对照基准：`develop` @ `80ee7103d`）
- **实现提交**：`57d826b6c`（`[agy-code] feat(compiler): D487 宿主头键按 ptrBytes 规范化 isize/usize（同批根治 type_subst/mono/jrt/decl_check/emit_expr）——E49 T22 7/7（64+32位）与 E50 D487 Clang+ASan/GCC 1/1 全过`）
- **关联交接单**：[`docs/handoff/T-20261215-d487-mono-isize-headkey.md`](../../handoff/T-20261215-d487-mono-isize-headkey.md)
- **关联决策单**：[`T-20261215-d487-mono-isize-headkey_Q1.md`](../../orchestrator/batches/B-20261215-d487-mono-isize-headkey/decisions/T-20261215-d487-mono-isize-headkey_Q1.md)（2026-12-16 拍板选 A：扩大本单范围，同批根治 `type_subst.ts` + `mono.ts`（含 L1776）+ `compiler/runtime/jrt.ts` + `verify/decl_check/call_sig.ts`，完整交付交接单全部 `E49`/`E50` 用例）
- **关联缺陷台账**：[`docs/ledger/compiler.md#d487`](../../ledger/compiler.md#d487)（`D487`，短状态已更新为 `待验收` 并追加状态轨迹）
- **结构设计卡**：不适用（`step0_required: false`，复用既有单一真值 `canonScalarForMatch` / `normHead` / `BASE_BUILTIN_INDEX` / `ctx.substType`，不改 AST 语义身份，不新增旁注表）
- **当前状态**：🔎 **自检通过，待独立验收**

---

## 1. 影响面触点核查（G0 / G1）

### 1.1 全仓 `implTargetHeadKey` / `canonScalarForMatch` 检索清单

检索命令：`rg -n "implTargetHeadKey|canonScalarForMatch" compiler/src/`

| # | 文件:行号 | 现状 | 处置 | 理由 |
| :-: | :--- | :--- | :-: | :--- |
| 1 | `compiler/src/sema/type_subst.ts:486` | `implTargetHeadKey(t: TypeExpr)` 对 `TypeName` 原样返回 `nomName(t)` | **改** | 扩展可选参数 `targetPtrBytes?: 4 \| 8`，传入时直接复用同文件 L510 唯一真值 `canonScalarForMatch(nomName(t), targetPtrBytes)`；不传时保持原行为 |
| 2 | `compiler/src/sema/type_subst.ts:849` | `buildAssocTypeIndex` 建表处无字长上下文 | **不改** | 建表处不传 `targetPtrBytes`；查询侧 `reduceTypeWithAssocInternal`（L1044–1049）已按 `ptrBytes` 双向查桶 |
| 3 | `compiler/src/sema/type_subst.ts:1044` | `reduceTypeWithAssocInternal` 按 `ptrBytes` 展开双向别名桶 | **不改** | 已按 `ptrBytes` 双向覆盖 `isize↔i32/i64` 与 `usize↔u32/u64` |
| 4 | `compiler/src/backend/lower/mono.ts:651` | 登记固有/Trait `impl` 索引 | **改** | 经无状态助手 `monoHeadKey(ctx, resolvedTarget)` 统一传入 `ctx.implMatchOpts.targetPtrBytes ?? 8` |
| 5 | `compiler/src/backend/lower/mono.ts:690` | 登记 `bpOpStubs` 蓝图 `@operator` 桩 | **改** | 改为 `monoHeadKey(ctx, resolvedTarget)` |
| 6 | `compiler/src/backend/lower/mono.ts:701` | 登记 `operatorIndex` 用户 `@operator` 索引 | **改** | 改为 `monoHeadKey(ctx, resolvedTarget)` |
| 7 | `compiler/src/backend/lower/mono.ts:1139` | 查找用户 `@operator`（`resolveAndEnqueueOperator`） | **改** | 改为 `monoHeadKey(ctx, cur)` |
| 8 | `compiler/src/backend/lower/mono.ts:1339` | 查找 `Display`/`Debug`/`FmtWrite`（`enqueueFmtTraitImpls`） | **改** | 改为 `monoHeadKey(ctx, ty)` |
| 9 | `compiler/src/backend/lower/mono.ts:1468` | 构建 `dyn` 虚表（`recordVTable`） | **改** | 改为 `monoHeadKey(ctx, concrete)` |
| 10 | `compiler/src/backend/lower/mono.ts:1765` | 实例方法调用接收者头键 | **改** | 改为 `monoHeadKey(ctx, recvConcrete)` |
| 11 | `compiler/src/backend/lower/mono.ts:1767` | 静态关联函数调用类型头键 | **改** | 改为 `monoHeadKey(ctx, resolvedStaticHead)` |
| 12 | `compiler/src/backend/lower/mono.ts:1858` | `mut []T` 只读切片回退头键 | **改** | 改为 `monoHeadKey(ctx, roSliceTy)`（全文件零直接无字长调用） |
| 13 | `compiler/src/backend/lower/mono.ts:2405` | `iter fn` 展开 `WorkItem.ownerTypeKey` | **改** | 改为 `monoHeadKey(ctx, resolved.implDecl.forType ?? resolved.implDecl.target)` |

改动后复检 `rg -n "implTargetHeadKey" compiler/src/backend/lower/mono.ts` 仅命中 2 处（L62 import 与 L539 `monoHeadKey` 唯一封装）。

### 1.2 Q1 拍板纳入及下游复核的同源触点

| # | 文件:行号 | 现状 | 处置 | 理由 |
| :-: | :--- | :--- | :-: | :--- |
| 14 | `compiler/src/backend/lower/mono.ts:1772-1785` | 静态关联函数 `effectiveSelfTy` 仅识别 `structs`/`enums`/`errorDecls`，遗漏零形参内建具体标量，导致 `fn mk(v: Self) -> Self` 在 C99 报 `ABI_UNRESOLVED_TYPE` | **改** | 复用已导入唯一真值 `BASE_BUILTIN_INDEX.decls.{structs,enums}` 的 `typeParams.length === 0` 判定，零硬编码清单 |
| 15 | `compiler/src/backend/c99/emit_expr.ts:870-874` | 算术二元运算 `e.inst?.binop` 仅在 `ctx.activeFn.typeEnv.has(instBinop)` 时才代换，未走 `ctx.substType(...)`，导致含 `Self` 参数的静态关联函数体内 `v + 22` 生成未定义原语 `__jn_add_Self` | **改** | 统一委派给单一代换入口 `ctx.substType({ kind: "TypeName", path: [instBinop], ... })`，一次覆盖 `Self`、泛型形参与类型别名 |
| 16 | `compiler/runtime/jrt.ts:1491,8805,8835,9483,9793,9805,10132,10144` | `defineMethod`/`selectMethodForNode`/`callStatic`/`dropDispatch`/`defineOperator`/`binopForType`/`unopForType` 以未规范化宿主名读写 `this.methods`/`this.operators` | **改** | 统一复用同文件 L9560 既有唯一真值 `this.normHead(...)`（与 `defineAssoc`/`dictOfAssoc`/`matchRPat` 同口径） |
| 17 | `compiler/src/verify/decl_check/call_sig.ts:604,772,820,824,1041,1058,1096,1101` | 静态关联函数查询及 `genericArityOf`/`calleeDeclOf` 未按 `normHead(host, pb)` 规范化宿主头键，且 L604 `recvBucketOf` 漏传 `pb` | **改** | 复用 `./impl_pat.ts` 唯一真值 `normHead(host, pb)` 统一查询 `memberCands`/`methods`/`methodImpls`，并向 L604 补传 `pb` |

---

## 2. 修复表（SOP §4 / §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 结论 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `D487`（`mono.ts` 10 处头键失配） | 透明目标别名 `isize`/`usize` 未按 `ptrBytes` 规范化即作宿主头键 | `sema/type_subst.ts#implTargetHeadKey` 及 `mono.ts` 全 10 处索引/查找点 | 唯一定义处 `implTargetHeadKey` 支持 `targetPtrBytes` 并复用 `canonScalarForMatch`，`mono.ts` 全 10 处经 `monoHeadKey(ctx, t)` 统一透传 | **根本**（唯一定义处覆盖全部 10 处，零特判、零旁注表） | 已关闭（待验收） | `E49` T22（`d487_mono_isize_headkey_tests.ts` 7 项 64+32 位）+ `E50` `G5:D487-isize-usize-headkey` |
| `Q1-③`（`mono.ts:1776` 标量静态关联函数 `Self` 未代换） | 静态关联函数 `effectiveSelfTy` 未含零形参内建具体标量 | `mono.ts` 静态关联函数收集路径全集 | 复用 `BASE_BUILTIN_INDEX.decls.{structs,enums}` 零形参判定补全 `effectiveSelfTy` | **根本**（复用内建单一真值表，不写死类型清单） | 已关闭（待验收） | `E49` T22 Case 4（64+32 位）+ `E50` `G5:D487-isize-usize-headkey` |
| 下游复核发现（`emit_expr.ts:870` `instBinop` 漏代换 `Self`） | 数值二元运算 `instBinop` 绕过 `ctx.substType` 仅查 `typeEnv` | `backend/c99/` 全部 `e.inst?.binop` 消费点（grep 仅此 1 处） | 改经单一入口 `ctx.substType(...)` 统一代换 `Self`/泛型形参/类型别名 | **根本**（消除局部 `typeEnv.has` 旁路，回到单一代换入口） | 已关闭（待验收） | `E49` T22 Case 4（`v + 22`、`v + 44`、`v + isize { 5 }`）+ `E50` `G5:D487-isize-usize-headkey` |
| `Q1-①`（`jrt.ts` 方法/算符表宿主头键未规范化） | `jrt.ts` 仅 `assocDefs` 调用 `this.normHead`，`methods`/`operators` 仍用裸名 | `jrt.ts` 全部方法/算符读写入口（8 处） | 统一复用 `this.normHead(...)` 规范化读写键（`*` 保持不变） | **根本**（与 `defineAssoc`/`dictOfAssoc`/`matchRPat` 统一单一规范化函数） | 已关闭（待验收） | `E49` T22 7 项双端实跑 + `E50` `G5:D487-isize-usize-headkey` |
| `Q1-②`（`decl_check/call_sig.ts` 静态关联函数头键未规范化） | `memberCands` 按 `normHead` 建桶，静态关联函数查表仍用裸 `host` | `call_sig.ts` 静态关联函数分派、`E0339` 候选检查、`genericArityOf`/`calleeDeclOf` | 统一复用 `impl_pat.ts#normHead(host, pb)` 查询并向 `recvBucketOf` 补传 `pb` | **根本**（与 `decl_index.ts` 与 `pickProvider` 对齐同一 `normHead` 真值） | 已关闭（待验收） | `E49` T22 Case 4（64+32 位 `check` 零诊断）+ `E50` `G5:D487-isize-usize-headkey` |

修法性质汇总：**根本 5 项 / 补丁 0 项 / 临时措施 0 项**（无新登记或退役临时措施）。

---

## 3. G2 先红与 G3 实现记录

### 3.1 G2 先红实测（基线 `b8fe118fc`，未改任何编译器源码前）

- `cd compiler && node tests/c99/d487_mono_isize_headkey_tests.ts`：**1 / 7 通过，6 / 7 失败**：
  - Case 1 失败：`BUILTIN_METHOD_UNSUPPORTED (i64.is_pow2)`；
  - Case 2 失败：`BUILTIN_METHOD_UNSUPPORTED (i64.rev_s)`；
  - Case 3 失败：`jrt main 失败：illtyped jrt：未定义的方法 int.bump`；
  - Case 4 失败：`[ptrBytes=8] 前置 check 报错：2 条 E0348_TYPE_NOT_PROVABLE`（`isize.mk` / `usize.mk`）；
  - Case 5 失败：`jrt main 失败：illtyped jrt：未定义的方法 int.score`；
  - Case 6 失败：`BUILTIN_METHOD_UNSUPPORTED (i64.twice)`；
  - Case 7 通过（`Wrap<isize>` 头键为 `"Wrap"`，验证 `@operator("+")` 与 `Display` 在 64/32 位均对齐）。
- `cd compiler && node tools/c99_diff.ts --filter D487`：**0 / 1 通过，1 / 1 失败**（`FAIL [G5:D487-isize-usize-headkey] 前端 check 失败（2 错误）`）。

### 3.2 G3 实现与局部验证

- 代码与测试提交：`57d826b6c`（改动 8 个文件，+710 / -37 行）：
  - `compiler/src/sema/type_subst.ts`
  - `compiler/src/backend/lower/mono.ts`
  - `compiler/src/backend/c99/emit_expr.ts`
  - `compiler/runtime/jrt.ts`
  - `compiler/src/verify/decl_check/call_sig.ts`
  - `compiler/tests/c99/d487_mono_isize_headkey_tests.ts`（新增，7 项 64+32 位双档与双端全矩阵，全正例内置 `prepareCheckedCoreProgram` 零诊断前置校验）
  - `compiler/tests/lower/c99_abi_lower_tests.ts`（接入 T22）
  - `compiler/tools/c99_diff.ts`（新增 `G5:D487-isize-usize-headkey`）
- 局部验证实测：
  - `cd compiler && npm run typecheck`：0 错误；
  - `cd compiler && node tests/c99/d487_mono_isize_headkey_tests.ts`：**7 / 7 通过**（1740 ms，64 位 `jrt ↔ C99` 原生运行均 `auditLiveAllocs == 0`，32 位 `targetPtrBytes: 4` 单态化与 C99 生成均零错误）；
  - `cd compiler && node tools/c99_diff.ts --filter D487 --sanitize`（Clang + ASan/UBSan/LSan）：**1 / 1 通过**（0.65s）；
  - `cd compiler && JENNY_CC=gcc node tools/c99_diff.ts --filter D487`（GCC）：**1 / 1 通过**（0.47s）；
  - `cd compiler && node tools/regress.ts --only E37,E43,E49`：3 / 3 通过（`E37` src 9/9、runtime 0/0；`E43` 159 文件 0 违规；`E49` 22 / 22 通过）。

---

## 4. G4 提交态实测验证（基于提交 `57d826b6c`）

### 4.1 主控提交态自检（`node tools/orchestrator.ts verify`）

- 首次自检（提交 `57d826b6`，耗时 `578.9s`）：**✅ 通过**（`regress` 52/52、`--catalog` 一致、`impact_scan` `[PASS]`、`patch_census` `[PASS]`）；
- 复核自检（提交 `d581e22a`，含已提交台账 `docs/ledger/compiler.md`，耗时 `382.0s`，已由主控入账）：**✅ 通过**：
  - `preflight`：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
  - `6 impact_scan`：`[PASS]` 按全空预测清单比对（0 预期外差异）；
  - `8 patch_census`：`[PASS]` 当前树合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`；
  - `9 formal_check`：`[SKIP]` 未触及 `formal/`；
  - `regress`：**52 / 52 全绿**（含 `E12`、`E19`、`E37`、`E43`、`E49` 22/22、`E50` Clang + GCC 常驻档含 `G5:D487-isize-usize-headkey`；上一轮预检中 `E12` 报 `Node.js v26.12.1` 经独立复现 4 次与本轮全量 `regress` 验证为偶发瞬时子进程异常）；
  - `regress --catalog`：**一致**。

### 4.2 补丁指标实测（`python3 docs/tests/patch_census.py compiler <develop 导出副本>/compiler`）

| 指标 | S（形状分派行） | F（分派函数数） | T（旁注表） | R（轮次标记） | W（遍历入口） | K（侧信道字段） | G（全局可变） |
| :--- | --: | --: | --: | --: | --: | --: | --: |
| 当前树（`57d826b6c`） | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
| 基准树（`develop`） | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
| **净增减** | **0** | **0** | **0** | **0** | **0** | **0** | **0** |

全部 7 项补丁指标均为 **0 净增**。

### 4.3 撤回变异自证（在 `git archive HEAD` 临时导出副本上执行 5 刀）

| 变异编号 | 撤回目标 | `E49` T22 结果 | `E50` D487 结果 | 击杀判定 |
| :--- | :--- | :---: | :---: | :---: |
| `M1_withdraw_mono_targetPtrBytes` | 撤回 `mono.ts#monoHeadKey` 的 `targetPtrBytes` 透传（复原无字长 `implTargetHeadKey(t)`） | 失败（5/7 失败，rc=1） | 失败（rc=1） | ✅ 击杀 |
| `M2_withdraw_mono_builtin_static_self` | 撤回 `mono.ts:1776` `isConcreteBuiltinStaticHost` | 失败（1/7 失败，rc=1） | 失败（rc=1） | ✅ 击杀 |
| `M3_withdraw_jrt_normHead` | 撤回 `jrt.ts` `defineMethod`/`selectMethodForNode`/`callStatic` 的 `this.normHead` | 失败（5/7 失败，rc=1） | 失败（rc=1） | ✅ 击杀 |
| `M4_withdraw_decl_check_static_normHead` | 撤回 `call_sig.ts:772` `normHead(host, pb)` | 失败（1/7 失败，rc=1） | 失败（rc=1） | ✅ 击杀 |
| `M5_withdraw_c99_instBinop_Self_subst` | 撤回 `emit_expr.ts:871` `instBinop` 走 `ctx.substType` | 失败（1/7 失败，rc=1） | 失败（rc=1） | ✅ 击杀 |

撤回变异击杀率：**5 / 5（100%）**，且每一刀均同时击杀 `E49` 与 `E50`。

### 4.4 新种子模糊测试（`cd compiler && node tools/fuzz.ts --n 3000 --seed 226118000 --show 0`）

- 种子 `226118000` 取自本批次号段 `[226118000, 226119000)`，已与全局 `docs/tests/fuzz_seeds.json` 去重，并登记至 `docs/orchestrator/batches/B-20261215-d487-mono-isize-headkey/fuzz_seeds.json`（`phase: "IMPLEMENTING"`）。
- 实测结果：语料种子 3078；变异体 2044（跳过 956）；参考执行累计 257059 步；接受 305（干净 221，未验证 84，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 1739；R5b 变异后不可达语句变多 **0**；审计缺陷 **0**。

### 4.5 文档审计（`node compiler/tools/docs_audit.ts`）

- 见文末提交前实测（退出码 `0`）。

---

## 5. 没做 / 交接

- **实现提交哈希**：`57d826b6c`（工作分支 `orch/T-20261215-d487-mono-isize-headkey`）；
- **声称关闭的缺陷与验收项**：`D487`（已更新 `docs/ledger/compiler.md` 短状态为 `待验收` 并追加状态轨迹），交接单 §2.2 全部 7 类 64/32 位 `E49` 用例与 `E50` 双端黄金差分用例全部落地并通过；
- **G2 与 G4 摘要**：G2 先红 `E49` T22 6/7 红、`E50` D487 1/1 红；G4 `orchestrator.ts verify` 全绿（`regress` 52/52、`--catalog` 一致、`impact_scan` 0 预期外、`patch_census` 7 项 0 净增）、撤回变异 5/5 击杀、fuzz 种子 `226118000` 健全性缺陷 0/0；
- **修法性质**：5 项全部为**根本**解决，0 补丁，0 临时措施；
- **已知未做**：当前 Linux `aarch64` 宿主无 32 位原生 C 工具链，32 位覆盖已由 `E49` T22 `targetPtrBytes: 4` 全套单态化与 C99 代码生成验证；真 32 位原生编链运行按交接单由用户在 Windows 宿主补测；
- **给验收线（`claude-acceptance`）的核查提示**：依用户决策 Q1 选 A，本单代码 diff 除 `sema/type_subst.ts`、`backend/lower/mono.ts` 外，还包括经拍板纳入的同源修复 `compiler/runtime/jrt.ts`、`compiler/src/verify/decl_check/call_sig.ts` 与下游复核发现的 `compiler/src/backend/c99/emit_expr.ts`（L870-874，2 行统一代换 `instBinop` 中的 `Self`）。

---

## 6. 需留意事项（告知）

1. **Q1 拍板扩大范围同批根治**：按用户 2026-12-16 决策 Q1 选 A，除原交接单指定的 `sema/type_subst.ts` 与 `backend/lower/mono.ts`（含 L1776 内建具体标量 `effectiveSelfTy`）外，本单同步根治了 `compiler/runtime/jrt.ts`（方法/算符表宿主头键按 `this.normHead` 规范化）与 `compiler/src/verify/decl_check/call_sig.ts`（静态关联函数查询按 `normHead(host, pb)` 规范化），补齐了 `jrt` 侧此前被 `is_power_of_two`/`next_power_of_two` 硬编码内建回退掩盖的同源缺陷。
2. **下游复核顺手根治 `emit_expr.ts:870` `Self` 代换遗漏**：验证交接单 §2.2 要求的 `trait Mk { fn mk(v: Self) -> Self }` 静态关联函数时，发现 `compiler/src/backend/c99/emit_expr.ts` L870–874 仅在 `typeEnv.has(instBinop)` 时才代换算术运算宽，导致 `v + 22` 生成 `__jn_add_Self` 编不过；已改为统一经 `ctx.substType(...)` 代换，经撤回变异 `M5` 验证击杀且 `patch_census` 零净增。
3. **32 位原生运行覆盖面提醒**：Linux `aarch64` 宿主无 32 位原生工具链，本单 32 位已通过 `targetPtrBytes: 4` 全量单态化断言（`i32`/`u32` 精确命中、无 `i64`/`u64` 串号、混合去重 1 份、`dyn` 虚表完整）与 C99 代码生成验证；真 32 位原生编链运行由用户后续在 Windows 宿主随批次复验。

---

## 7. 流程摩擦

- 编排提示词与 `tools/lib/neutral_paths.ts` 口径不一致：提示词要求在 `verify` 通过后“仅提交文档改动（含台账更新），`PREFLIGHT` 将秒级复用本次实测结果”，但 `neutral_paths.ts` L34 将 `docs/ledger/` 划为非回归中性路径，导致在 `verify` 之后提交 `docs/ledger/compiler.md` 使缓存失效并触发重跑全量 `regress`（且碰上 `E12` 偶发子进程失败）；本轮已在含 `docs/ledger/compiler.md` 的 `d581e22a` 上重跑 `verify` 通过（52/52），随后仅更新回归中性的任务日志与交接汇总以保证 `PREFLIGHT` 秒级复用。
