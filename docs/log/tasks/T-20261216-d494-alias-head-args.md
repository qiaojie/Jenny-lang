# 任务日志：`T-20261216-d494-alias-head-args`（`D494`：指向已实例化泛型的别名作类型头保留类型实参，顺手同根关闭 `D454`）

- **任务 ID**：`T-20261216-d494-alias-head-args`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`
- **实施 Agent**：`agy-code`
- **工作分支**：`orch/T-20261216-d494-alias-head-args`（起点 `706dc4751`，对照基准 `develop` @ `58863233c`）
- **交接单**：[`docs/handoff/T-20261216-d494-alias-head-args.md`](../../handoff/T-20261216-d494-alias-head-args.md)
- **依据**：[`docs/ledger/compiler.md`](../../ledger/compiler.md)（`D494`、`D454`）、[`R03 §1.5 IT-5`](../../design/specs/reference/03_traits_and_generics.md)、[`R15`](../../design/specs/reference/15_diagnostics_registry.md)

---

## 1. 基线复现与全仓触点表

### 1.1 基线复现（`HEAD` @ `706dc4751`）

在临时目录构造 5 组最小探针（规避 `b02` 目录内无 `.jni` 配对蓝图的 `E0115` 干扰）：

1. `b02.jn`（`impl Bx<i64> { pub const C: i64 = 77 }` + `type B = Bx<bool>` + `B.C`）：`check` 0 诊断，`jrt` 通过，`c99` 返回 `77`（期望：`E0339`）。
2. `b02_fn.jn`（同上 + `B.tg()`）：`check` 0 诊断，`jrt` 通过，`c99` 报 `UNKNOWN_STATIC_CALL`（期望：`E0339`）。
3. `b02_gen_const.jn`（`impl<T> Bx<T> { pub const C: i64 = 77 }` + `type B = Bx<bool>` + `B.C`）：`check` 0 诊断，`jrt` 报 `未定义的名字 B`（unrunnable），`c99` 返回 `77`（期望：双端均返回 `77`）。
4. `d454.jn`（`impl<T> Bx<T> { pub fn make() -> Bx<T> }` + `type BI = Bx<i64>` + `BI.make().v`）：`check` 报 `E0345`“调用的泛型实参无法从实参与期望类型推出”（期望：双端均返回 `9`，同根确认可一并关闭 `D454`）。
5. `disjoint_const.jn`（`impl Bx<i64>` + `impl Bx<bool>` 各自提供 `C` 与 `tg()`，`type BI = Bx<i64>; type BB = Bx<bool>`，`BB.C + BB.tg() + BI.C + BI.tg()`）：`check` 报 4 条 `E0518`（期望：双端精准命中各自 `impl`，返回 `168`）。

### 1.2 全仓类型头成员解析触点表

| 阶段 / 文件 | 符号 / 位置 | 现状问题 | 本单处理（改 / 不改） |
| :--- | :--- | :--- | :--- |
| `verify/decl_check/context.ts` | `resolveNominalHost` | 只返回展开后的裸宿主名字符串 `string`，丢弃别名目标携带的全部具体类型实参与非名义目标形状 | **改**：新增统一入口 `resolveTypeHost(dc, rawName)` 返回 `{ host, exactType, genericAlias }`，经 `expandAliasWithMap` 保留嵌套别名 / 泛型别名实例化后的完整类型实参 |
| `verify/decl_check/decl_index.ts` | `buildIndex`（`implConsts`） | 配对 `.jni`/`.jn` 同源 `impl` 常量未去重（会向 `implConsts` 重复登记导致配对跨模块误报 `E0518`）；缺少统一的静态类型头常量/提供者筛选入口 | **改**：配对 `.jni`/`.jn` `implConsts` 去重（`.jn` 优先），新增唯一筛选入口 `resolveStaticAssocConst` 与 `filterStaticAssocProviders`（按 `exactType` 精确 `matchPat`，按 `genericAlias` 以 `unifyPat` 过滤，裸宿主保既有行为） |
| `verify/decl_check/member_access.ts` | `checkMethodOrAssocCall` / `checkFieldAccess` | 仅取 `resolveNominalHost` 裸名并回退到扁平 `idx.methods` / `idx.constDecls`，导致 `B.C` / `B.tg()` 对不匹配 `impl` 不报 `E0339` | **改**：统一消费 `resolveTypeHost` + `resolveStaticAssocConst` / `filterStaticAssocProviders`；`exactType` 不匹配时严格报 `E0339` 且不回退扁平表；匹配受约束泛型 `impl` 时校验 `implBoundFailures`（`E0515`） |
| `verify/decl_check/synth.ts` | `synthRaw`（`FieldExpr` 关联常量 / 单元变体） | 仅按裸头名查 `implConsts` 且仅在 `entity.tps.length === 0` 时写 `e.inst.call`，导致：① 两不相交 `impl` 经别名报 `E0518`；② `impl<T> Bx<T>` 经别名访问 `B.C` 不写 `implId`/`implArgs`，`jrt` 落空报“未定义的名字 `B`”；③ 无匹配时错误回退 `idx.constDecls` | **改**：统一经 `resolveTypeHost` + `resolveStaticAssocConst` 选出唯一匹配 `impl` 并通过 `theta` 绑定 `implArgs`、写入 `e.inst.call`（含 `implId` 与 `implArgs`）并对 `Self`/形参代换常量类型；泛型枚举单元变体别名同时保留 `exactType` 实参 |
| `verify/decl_check/call_sig.ts` | `sigOf` / `genericArityOf` / `calleeDeclOf` | 静态关联函数按裸头名取 `memberCands`、不按 `exactType` 筛选并回退扁平 `idx.methods`，导致 `D494`（不匹配不报错 / 双不相交报 `E0518`）与 `D454`（`impl<T>` 未从别名实参绑定 `theta` 报 `E0345`）；`substSelf` 误用伪造 `hostInst` 而非 `entity.forType` | **改**：统一经 `resolveTypeHost` + `filterStaticAssocProviders` 按 `exactType` 严格筛选并绑定 `theta`（`D454` 与 `D494` 同根收口），校验 `implBoundFailures`（`E0515`），`substSelf` 改用 `entity.forType`，泛型枚举元组变体与内建泛型构造同步承接别名实参 |
| `verify/decl_check/ctfe.ts` | `makeDeclConstEvalEnv` / `evalConstDecl` / `checkConstDecls` | ① `lookupAssocConst` 只用裸名查扁平 `idx.constDecls`；② `checkConstDecls` 用 `${owner}.${m.name}` 作缓存键且从扁平 `constDecls` 反查，两不相交 `impl` 同名常量互相覆盖导致首项未折叠且互相串值 | **改**：`lookupAssocConst` 复用 `resolveTypeHost` + `resolveStaticAssocConst`；`checkConstDecls` 与 `evalConstDecl` 对 `impl` 常量改用唯一键 `${implId}#${m.name}` 并补齐跨模块 `implConsts` 折叠 |
| `verify/decl_check/patterns.ts` | `isNominal`（`FieldExpr`） | 用裸名查扁平 `idx.constDecls` | **改**：复用 `resolveTypeHost` + `resolveStaticAssocConst` |
| `verify/decl_check/post_inst.ts` | `calleeInstForCall` | `implId !== undefined` 分支已按精确 `entity` 与 `note.implArgs` 复查 | **不改**（`call_sig` 写入精确 `implId` 与 `implArgs` 后自动覆盖） |
| `sema/const_eval.ts` | `buildConstIntIndex` / `makeConstEvalEnvFromIndex` | 仅向扁平 `assocConstsByKey` 写入 `impl` 常量，数组长度 `[BB.C]i64` 等常量求值位丢失别名实参 | **改**：补充 `implAssocConsts` 列表（配对 `.jn` 优先），`lookupAssocConst` 展开完整别名目标类型后经 `pickMatchingImplDecl(..., { strictMatch: true })` 精确匹配 |
| `backend/js/gen.ts` | `staticField` / `constEvalEnv().lookupAssocConst` / `collectImpl` | ① 已消费 `e.inst.call.implId` + `implArgs`（`synth.ts` 补齐后 `impl<T> Bx<T>.C` 直接走 `C_..._C(dict)`）；② 无 `implId` 兜底与 `constEvalEnv().lookupAssocConst` 仅匹配无泛型实参 `impl`，且 `implConstList` 未对配对 `.jni`/`.jn` 去重 | **改**：无 `implId` 兜底与 `constEvalEnv` 经 `resolveStaticTypePathHead` + `pickMatchingImplDecl(..., { strictMatch: true })` 精确匹配（含 `arity > 0` 传字典），`collectImpl` 对配对 `.jni`/`.jn` 常量去重 |
| `backend/lower/mono.ts` | `resolveCallAndOp` / `scanExpr` | 已通过中立层 `resolveStaticTypePathHead` 保留别名展开后的 `Bx<bool>` 并经 `pickMatchingImpl(..., true)` 严格匹配 | **核查确认**（若别名展开为非 `TypeName` 目标如 `[]i64` / `i64?` 确认 `effectiveSelfTy` 透传） |
| `backend/c99/context.ts` & `emit_agg.ts` | `constDecls` / `emitFieldExpr` | `context.ts` 将 `impl` 常量扁平覆盖写入 `constDecls["Bx.C"]`，两不相交 `impl` 互相覆盖且不校验类型实参；`impl<T>` 依赖 `T` 的常量未绑定 `implEnv` | **改**：新增 `implConstDecls` + `structBodyConstDecls`，`emitFieldExpr` 经 `pickMatchingImplDecl(..., resolvedHead, { strictMatch: true })` 精确选 `impl` 并对泛型 `impl` 推入 `withSubstOverride`，具参类型头未命中时不回退扁平 `impl` 表（失败关闭） |
| `backend/c99/emit_call.ts` | `emitCallExpr` 2b 静态类型头调用 | 已通过 `resolveStaticTypePathHead` 保留具体类型实参并查 `tryFindMonoMethod` | **核查确认**（双端实测验证 `BI.tg()` / `BB.tg()` / `BI.make()` / `dep.BB.tg()`） |

---

## 2. 修复表（实施 SOP §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `D494`（`B.C` / `B.tg()` 丢类型实参、`impl<T>` 别名常量 `jrt` 未定义 `B`、双不相交 `impl` 经别名报 `E0518`）+ `D454`（`BI.make()` 报 `E0345`） | 类型头解析只保留裸宿主名字符串 + `impl` 常量/方法查表退化到按裸名索引的扁平表 | 1. 静态关联常量（值位、CTFE `const`/数组长度位、`isNominal`、配对 `.jni`/`.jn`、跨模块 `dep.B.C`）<br>2. 静态关联函数（固有 `impl`、trait `impl`、泛型 `impl<T>`、`Self` 返回、方法级泛型、跨模块 `dep.B.tg()`）<br>3. 嵌套别名 / 泛型别名实例化（`type B2 = B`、`type B3 = MyBx<bool>`）<br>4. 泛型 `impl` 约束校验（`E0515`）<br>5. 双后端 `jrt` + C99（64/32 位） | 在 `decl_check` 唯一入口 `resolveTypeHost` 保留别名展开后的完整 `exactType` / `genericAlias`，由 `decl_index.ts` 唯一入口 `resolveStaticAssocConst` / `filterStaticAssocProviders` 按完整目标类型匹配 `impl` 并写入精确 `implId` + `implArgs`；`ctfe.ts` / `sema/const_eval.ts` / `gen.ts` / `c99` 全部按完整目标类型匹配，消除对扁平 `constDecls`/`methods` 的误回退 | **根本**（改在规则唯一定义处，消除按裸名扁平表误回退，不新增语法特判、旁注表或侧信道字段） | `E0339-N233`～`N236`（逐分支单文件反例）、`E0339-P69`、`E0518-P3`、`d494_alias_head_args_tests.ts`（接入 E49）与 `G5:D494-alias-head-args`（接入 E50） |

---

## 2.5 影响预测清单（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-12-11_metaprog_rereview_probes/q03b_static_path_alias.jn"
  ],
  "expected_other_change": [
    "docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/R03/case.jn",
    "docs/tests/2026-12-16_baseline_d493_d497_probes/b02_alias_head_drops_args/b02_alias_head_drops_args.jn"
  ]
}
```

说明：
- `b02_alias_head_drops_args.jn`（`D494` 基线复现探针）：由仅报包模式 `E0115` 变为按预期补报第 6 行 `B.C` 的 `E0339`；
- `R03/case.jn`（`D454` 基线复现探针）：第 14 行 `BI.make()` 消除误报 `E0345`，仅保留本探针测 `@unsafe_api` 的 `E0611`；
- `q03b_static_path_alias.jn`（`type OptI = i64?; OptI.make()`，非名义类型别名作静态路径头）：因 `resolveTypeHost` 完整保留别名目标 `i64?` 并经 `filterStaticAssocProviders` 匹配 `impl FromJ for i64?`，由 `E0348` 变为零诊断。

---

## 3. G2 先红记录

在修改任何编译器源码前，先新增 7 条 `spec_corpus` 语料（`E0339-N233`～`N236` 逐分支单文件反例、`E0339-P69`、`E0518-P3` 与对照反例 `E0518-N2`）及双后端专项套件 `compiler/tests/c99/d494_alias_head_args_tests.ts`（初版 6 项，后续补加常量泛型 / 非线性 `Pair<T, T>` 第 7 项），于基线实跑先红：

- `d494_alias_head_args_tests.ts`：**0 / 6 通过**（6 项全红：Case 1 缺 `E0339`，Case 2/4/6 报 `E0518`，Case 3/5 报 `E0345` 等）；
- `spec_corpus --only E0339`：新增 5 条（`E0339-N233`～`N236` 缺 `E0339`，`E0339-P69` 多 `E0345`）**5 / 5 全红**；
- `spec_corpus --only E0518`：新增 `E0518-P3` 多 `E0518` **红**，对照反例 `E0518-N2`（裸泛型头 `Bx.C`）按预期保持绿。

---

## 4. 改动与提交

- `1f51213b4`：`[agy-code] feat(compiler): D494/D454 指向已实例化泛型的别名作类型头保留类型实参——唯一入口 resolveTypeHost + 双后端闭环（7/7 回归全过）`
  - 核心源码：
    - `compiler/src/verify/decl_check/decl_index.ts`：新增唯一入口 `resolveTypeHostOfIndex` / `resolveStaticAssocConst` / `filterStaticAssocProviders`；配对 `.jni`/`.jn` `implConsts` 去重（`.jn` 优先）；
    - `compiler/src/verify/decl_check/context.ts`：暴露 `resolveTypeHost`；
    - `compiler/src/verify/decl_check/member_access.ts`：`checkMethodOrAssocCall` 与 `checkFieldAccess` 消费唯一入口，不匹配严格报 `E0339`、受约束 `impl` 违例报 `E0515`；
    - `compiler/src/verify/decl_check/synth.ts`：关联常量按唯一匹配 `impl` 经 `theta` 写入 `implId` 与 `implArgs`（修复泛型 `impl<T>` 别名常量在 `jrt` 报“未定义的名字 `B`”），同步保留泛型枚举单元变体别名实参；
    - `compiler/src/verify/decl_check/call_sig.ts`：`sigOf` / `genericArityOf` / `calleeDeclOf` 消费 `resolveTypeHost` + `filterStaticAssocProviders`，绑定 `theta` 同时关闭 `D494` 与 `D454`，校验 `implBoundFailures`（`E0515`），`substSelf` 改用 `entity.forType`，同步承接泛型枚举元组变体与内建泛型构造别名实参；
    - `compiler/src/verify/decl_check/ctfe.ts`：`lookupAssocConst` 复用唯一入口，`checkConstDecls` / `evalConstDecl` 对 `impl` 常量按唯一键 `${implId}#${name}` 缓存与折叠，消除两不相交 `impl` 互相覆盖；
    - `compiler/src/verify/decl_check/patterns.ts`：`isNominal` 复用 `resolveTypeHost` + `resolveStaticAssocConst`；
    - `compiler/src/sema/const_eval.ts`：`ConstIntIndex` 补 `structBodyAssocConsts*` 与 `implAssocConsts`，`lookupAssocConst` 按完整展开别名精确匹配 `impl`；
    - `compiler/src/backend/js/gen.ts`：无 `implId` 兜底与 `constEvalEnv().lookupAssocConst` 经 `resolveStaticTypePathHead` + `pickMatchingImplDecl(..., { strictMatch: true })` 精确匹配；
    - `compiler/src/backend/c99/context.ts` 与 `compiler/src/backend/c99/emit_agg.ts`：补 `structBodyConstDecls` 与 `implConstDecls`，`emitFieldExpr` 按完整目标类型精确选 `impl` 常量并对泛型 `impl` 推入 `withSubstScope`，具参未命中失败关闭。
  - 回归测试与语料：
    - `compiler/tests/c99/d494_alias_head_args_tests.ts`（7 项全矩阵，双端 64 位 + 32 位代码生成 + 跨模块 + 成对同构）并接入 `E49`（`compiler/tests/lower/c99_abi_lower_tests.ts` T24）；
    - `compiler/tools/c99_diff.ts` 新增 `G5:D494-alias-head-args` 接入 `E50` 双后端黄金差分；
    - `compiler/tests/spec_corpus/E0339/E0339-N233.jn`～`N236.jn`、`E0339-P69.jn`、`E0518/E0518-N2.jn`、`E0518/E0518-P3.jn`。
- `49ac7f540`：`[agy-code] docs(tasks): 登记 D494/D454 台账待验收、批次 fuzz 种子 862887000 与初始任务日志`
- `4c5266fad`：`[agy-code] docs(tasks): 修正台账仅更新 D494/D454 并补齐 impact-predict 清单`
- `fb1e561ad`：`[agy-code] feat(compiler): E0339-P69 避开既有的 Self~Bx 返回位能力跳过（E34 归零）`

---

## 5. 提交态验证实测

### 5.1 主控自检 `node tools/orchestrator.ts verify`（提交 `fb1e561a`，已入账）

- **总结果**：`✅ verify 通过（提交 fb1e561a，耗时 1311.1s，已由主控入账）`
- **preflight**：通过（已跳过第 2 项三件套闭环，留待 PREFLIGHT 秒级复核）
  - `[PASS] 6 impact_scan 预测比对`：预测清单来自本任务日志 `impact-predict` 代码块，预测外差异 **0**（3 处变化全部命中预期清单）
  - `[PASS] 8 patch_census 自动实跑`（当前树 vs `develop` 基准树，合计）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**（7 项指标全为 +0，无异常净增）
  - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径
- **`regress` 全量常驻门禁**：**`52 / 52` 全绿**（含 `E19` `tsc 0 错误`、`E16` `3585/3585`、`E34` `capability 跳过 0`、`E36` `冲突 0`、`E37` `9/9`、`E43` `0 违规`、`E49` `24/24` 含 T24、`E50` `89/89 + GCC 通过` 含 `G5:D494-alias-head-args`）
- **`regress --catalog`**：一致

### 5.2 专项与独立检查实测

- `cd compiler && node tests/c99/d494_alias_head_args_tests.ts`：**7 / 7 通过**（3591 ms；64 位 `jrt` ↔ C99 全一致且 `LIVE_ALLOCS=0`，32 位 C99 代码生成零诊断）
- `cd compiler && node tools/c99_diff.ts --filter D494`：`runtimeDiffPassed=1, failed=0`（`bits32_native=NATIVE_OK`）
- `cd compiler && node tools/fuzz.ts --n 3000 --seed 862887000 --show 0`（批次种子已登记至 `docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/fuzz_seeds.json`）：变异体 `2027`（跳过 `973`），接受 `279`（干净 `207`，未验证 `72`），**健全性缺陷 `0`（内存）/ `0`（类型）**、**审计缺陷 `0`**、不可达变异体 `0`
- `node compiler/tools/docs_audit.ts`：退出码 `0`（核心文档失效链接 `0` 个）

### 5.3 导出副本撤回变异自证（在 `git archive HEAD` 临时副本上执行，5/5 击杀率 100%）

| 变异 | 撤回点 | 实测结果 | 击杀用例 |
| :--- | :--- | :--- | :--- |
| `M1` | `decl_index.ts#resolveTypeHostOfIndex` 撤回 `exactType` 保留（退化为 `null`） | **KILLED ✅**（`d494_alias_head_args_tests` `0 / 7`） | Case 1～7 全挂 |
| `M2b` | 撤回 `synth.ts` 与 `gen.ts` 对泛型 `impl<T>` 关联常量经别名发射字典路径 | **KILLED ✅**（`d494_alias_head_args_tests` `4 / 7`） | Case 3、5、7 挂（`jrt` 无法运行泛型 `impl` 别名常量） |
| `M3` | 撤回 `call_sig.ts` 经具体别名直选 `selProv` 绑定 `impl<T>` `theta`（`D454` 路径） | **KILLED ✅**（`d494_alias_head_args_tests` `4 / 7`） | Case 3、5、7 挂（报 `E0345`） |
| `M4` | 撤回 `backend/c99/emit_agg.ts` 的 `implConstDecls` 精确匹配（回退扁平 `constDecls`） | **KILLED ✅**（`d494_alias_head_args_tests` `2 / 7`） | Case 2、3、5、6、7 挂（C99 取错常数值） |
| `M5` | 撤回 `ctfe.ts#lookupAssocConst` 的具体别名精确匹配（回退扁平 `constDecls`） | **KILLED ✅**（`d494_alias_head_args_tests` `5 / 7`） | Case 2、7 挂（CTFE / `const {}` 折错值） |

---

## 6. 需留意事项（告知）

1. **同根顺手推进 `D454`**：相邻台账 `D454`（`type BI = Bx<i64>; BI.make()` 报 `E0345`）与 `D494` 同根（类型头解析丢弃别名展开后的类型实参），本单在 `resolveTypeHost` + `filterStaticAssocProviders` 处一次根治，已补单文件与跨模块双后端用例，并在 `docs/ledger/compiler.md` 中将 `D494` 与 `D454` 一并推进至 `待验收`。
2. **`q03b_static_path_alias.jn` 静态接受（`impact_scan` 预期内变化）**：因 `resolveTypeHost` 完整保留非名义值别名目标（`type OptI = i64?`），`docs/tests/2026-12-11_metaprog_rereview_probes/q03b_static_path_alias.jn` 检查期由 `E0348` 变为零诊断；该形态在 `jrt` 运行期经可空类型静态分派属既有独立台账 `D456` 范围，本单未扩改。
3. **`E0339-P69.jn` 规避既有 `Self~Bx` 能力跳过**：在 `impl<T> Bx<T>` 内写 `pub fn make_self() -> Self { return Bx<T> { v: 11 } }` 会触发基线既有 `compat/knownName (Self~Bx)` 能力跳过而被 `E34` 拦截；为守住范围边界不扩改 `compat.ts`，`E0339-P69.jn` 改写为显式返回 `-> Bx<T>` 保证 `E34` 归零，`-> Self` 路径由 `d494_alias_head_args_tests.ts` Case 3 与 `G5:D494-alias-head-args` 持续守护。

---

## 7. 流程摩擦

无。

---

## 8. 没做 / 交接

- **实现提交**：`1f51213b4`、`fb1e561ad`（及台账/日志提交 `49ac7f540`、`4c5266fad` 与本次收口日志提交）
- **声称关闭项**：`D494`（🔴 Major，指向已实例化泛型的别名作类型头保留类型实参，双后端闭环）与同根 `D454`（⚪ 能力缺口，`BI.make()` 不再误报 `E0345`），当前状态均为 **🔎 自检通过，待独立验收**
- **G2 红格与 G4 结果**：G2 先红 `d494_alias_head_args_tests` `0/6` + `spec_corpus` 新增 `6/6` 红；G4 `orchestrator.ts verify`（`fb1e561a`）全绿：`regress 52/52`、`--catalog` 一致、`impact_scan` 0 意外变化、`patch_census` 7 项全 `+0`、fuzz 种子 `862887000` 健全性缺陷 `0/0`、撤回变异 `5/5`（100%）击杀
- **修法性质汇总**：根本解决 **1** 项、补丁 **0** 项、临时措施 **0** 项（无新增或退役 `TEMP`）；补丁指标 `S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`
- **已知未做**：未触碰 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts` 及 `D493`/`D495`/`D496`/`D497`/`D456`

