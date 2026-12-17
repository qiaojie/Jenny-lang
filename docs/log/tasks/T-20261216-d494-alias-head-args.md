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

---

## 9. 返工轮记录（F1 / F2 / F3 / 测试锁，推进 `D502` 与 `D504`）

### 9.1 返工修复表（实施 SOP §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **F1（健全性）+ `D502`** | `borrow_cfg/types.ts#assocFnCandidate` 与 `ownership/context.ts#variantPayload` 直接拿别名原名查底层宿主表，查不到返回 `null` 被调用方静默放行 | 单具体 `impl`、两不相交 `impl`、泛型 `impl<T>`（含 `D454`）、非泛型别名、跨模块限定别名、trait `impl`、泛型别名（`D417`）、用户枚举别名、嵌套/泛型别名链、非名义目标别名 | 在 `verify/borrow_cfg/types.ts` 新增 `resolveBcAssocOwner` 与 `implIdMatches`，于 `assocFnCandidate` 唯一入口展开宿主别名并优先按 `implId` 精准选定 `impl`；`ownership/context.ts#variantPayload` 同步展开枚举别名；`ownership/call.ts` 对已解析类型头仍取不到签名时失败关闭记录 `capability` 跳过 | **根本**（唯一入口展开 + `implId` 匹配 + 失败关闭，零特判/零补丁） | 探针 `S01`～`S17`、`H04`～`H06`、`H25` 全过；规范语料新增 `E0211-N135`/`N136`、`E0201-N90`、`E0106-N117`、`E0207-N94`、`E0202-N163` |
| **F2（结果错误）+ `D504`** | `lookupConstMethod` 仅接收裸宿主名 `hostKey`，查按裸头建键的扁平表导致两不相交 `impl` 同名静态/实例 `const fn` 互相覆盖 | `verify/decl_check/ctfe.ts`、`sema/const_eval.ts`、`sema/spin_prune.ts` 三处静态 `const fn` 与实例 `const fn`（含跨模块配对 `.jni`/`.jn` 同源去重） | 为 `lookupConstMethod` 增加完整宿主类型参数 `hostType`；三处统一维护按规范 `computeImplId` 去重（`.jn` 实现体优先）的 `implConstMethods`，按 `pickMatchingImplDecl(..., { strictMatch: true })` 精确选 `impl`，无精确类型且存在多个不同 `implId` 时失败关闭；`RtVal` 的 `struct`/`enum` 保留 `typeExpr`（`cloneRtVal` 透传），使实例 `const fn`（`D504`）由同一机制自然覆盖 | **根本**（单一完整类型匹配路径覆盖静态与实例 `const fn`，并按规范 `implId` 去重配对 `.jni`/`.jn`） | 探针 `K03`、`K04`、`K05`、`K06` 及 `D504` 探针 `K07`、`K08` 双端全过；新增 `E0339-P70`、`d494_alias_head_args_tests` Case 8 与 `E50` `G5:D494-alias-head-args` 扩充 |
| **F3（回归）** | C99 `backend/c99/emit_agg.ts` 忽略检查器已写入的 `e.inst.call.implId`，独立按未展开的泛型别名头重选导致 `UNKNOWN_STATIC_MEMBER` | 泛型别名头（部分特化 `IntPair<T> = Pair<i64, T>`、全泛型 `My<T> = Bx<T>`）访问具体 `impl` 关联常量（单/双 `impl` 双序） | 在中立层 `sema/type_subst.ts` 新增与 `implIdOf` 逐字同口径的 `computeImplId`（零 `verify/` 依赖，过 `E43`）；`backend/c99/context.ts` 为 `implConstDecls` 预计算 `implId`；`emit_agg.ts` 优先按 `e.inst.call.implId` 直接选定唯一 `impl`（并优先复用 `e.inst.call.implArgs`），仅在缺失 `implId` 时回退完整类型匹配 | **根本**（单源复核检查器写入的 `implId`，消除 C99 独立重选分叉） | 探针 `C01`、`C03`、`H07`、`H08` 双端全过；新增 `d494_alias_head_args_tests` Case 9 与 `E50` `G5:D494-alias-head-args` 扩充 |
| **测试锁清理（V2 / V3 / V4 / V6）** | V2 配对 `.jni`/`.jn` `implConsts` 去重因 `R05 §1 Q4=4A`（`E0317`）禁止 `.jn` 重复常量而不可达；V3/V4 合写于同文件导致单边撤回不红；V6 缺泛型别名头常量反例 | `decl_index.ts`、`E0515`、`E0339`、`d494_alias_head_args_tests.ts` | 删除 `decl_index.ts` 中不可达的 V2 配对 `implConsts` 去重死代码；将 `E0515` 常量与关联函数拆分为独立语料与独立测试程序；补齐泛型别名头常量不可合一反例与可合一正例 | **根本**（删死代码 + 一分支一文件独立测试锁） | `E0515-N102`（杀 V4）、`E0515-N103`（杀 V3）、`E0339-N237`（杀 V6）、`E0339-P70`、`d494_alias_head_args_tests` Case 4/9 |

### 9.2 返工提交记录

- `6c61a4a57`：`[agy-code] feat(compiler): 返工根治别名头关联函数所有权/const fn/C99 implId 复用并补齐测试锁`
- `1af276db4`：`[agy-code] refactor(compiler): implConstMethods 按源码位置去重，避免重复加载同文件副本误判多 impl`
- `c8aa112b2`：`[agy-code] docs(ledger): 推进 D502/D504 至待验收并追加 D494/D454 返工轨迹`
- `b8e0def1a`：`[agy-code] refactor(compiler): implConstMethods 改按规范 implId 去重并优先保留 .jn 实现体`

### 9.3 返工提交态实测（`HEAD` @ `b8e0def1a`）

1. **主控自检 `node tools/orchestrator.ts verify`（提交 `b8e0def1`，已入账）**：
   - 总结果：`✅ verify 通过（提交 b8e0def1，耗时 1249.5s，已由主控入账）`
   - `[PASS] 6 impact_scan 预测比对`：0 处预测外变化（原 `impact-predict` 3 项完全覆盖，无需扩改预测清单；返工中间经 `impact_scan` 捕获的 6 处单/跨模块裸头 `const fn` 误报已由 `1af276db4` 与 `b8e0def1a` 根治清零）
   - `[PASS] 8 patch_census 自动实跑`（当前树 vs `develop` 基准树，合计）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**（7 项全 `+0`）
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径
   - **`regress` 全量常驻门禁**：**`52 / 52` 通过**
   - **`regress --catalog`**：一致
2. **留出探针矩阵（`b8e0def1a` 实跑）**：
   - `node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`：**`合计 75 格，不符 0`**
   - 其中 `S01`～`S17`、`H04`～`H06`、`H25` 全过，`K03`～`K06` 全过，`C01`/`C03`/`H07`/`H08` 双端全过，`D504` 对应探针 `K07_constfn_instance` 与 `K08_constfn_instance_rev` 均实测 `check=0 诊断 jrt=ok c99=ok`
3. **专项与守卫实测**：
   - `cd compiler && npm run typecheck`：0 错误；`state_guard.ts` 0 违规；`lower_import_guard.ts` 159 文件 0 违规（自检 47/47）
   - `cd compiler && node tests/c99/d494_alias_head_args_tests.ts`：**9 / 9 通过**（5167 ms）
   - `cd compiler && node tools/c99_diff.ts --filter D494`：`runtimeDiffPassed=1, failed=0`（`bits32_native=NATIVE_OK`）
   - `cd compiler && node tools/skip_gate.ts`（`E34`）：3706 单元，接受 1011，capability 跳过 **0 次**
4. **导出副本撤回变异自证（在 `git archive HEAD` 临时副本上执行，100% 击杀）**：
   - `V3`（撤回 `call_sig.ts` 关联函数受约束 `impl` 校验）：**KILLED ✅**（`E0515-N103` 挂）
   - `V4`（撤回 `member_access.ts` 关联常量受约束 `impl` 校验）：**KILLED ✅**（`E0515-N102` 挂）
   - `V6`（撤回 `decl_index.ts` `genericAlias` 常量合一分支）：**KILLED ✅**（`E0339-N237` 挂）
   - `F1`（撤回 `borrow_cfg/types.ts#assocFnCandidate` 别名展开与 `implId` 扫描）：**KILLED ✅**（`E0211`、`E0201`、`E0106`、`E0207`、`E0202` 五类语料全部变红）
   - `F2`（撤回 `ctfe.ts#lookupConstMethod` 完整 `hostType` 匹配分支）：**KILLED ✅**（`d494_alias_head_args_tests` Case 8 挂）
   - `F3`（撤回 `backend/c99/emit_agg.ts` 的 `annotatedImplId` 复用分支）：**KILLED ✅**（`d494_alias_head_args_tests` Case 9 挂）
   - `V2`（`decl_index.ts` 配对 `.jni`/`.jn` `implConsts` 去重死代码）：已直接删除（`R05 §1 Q4=4A` / `E0317` 已静态禁止 `.jn` 重复 `.jni` 常量）

### 9.4 返工轮需留意事项（告知）

1. **台账同步推进 `D502` 与 `D504`**：除原推进的 `D494`、`D454` 外，`D502`（返工 F1 同一入口根治）与 `D504`（返工 F2 `lookupConstMethod` + `RtVal.typeExpr` 同源自然覆盖，`K07`/`K08` 双端均实测 `check=0 jrt=ok c99=ok`）均已在 `docs/ledger/compiler.md` 推进至 `待验收`。
2. **删除 V2 不可达死代码**：因 `R05 §1 Q4=4A`（`E0317`）禁止 `.jn` 重复声明 `.jni` 中的关联常量，第 1 轮在 `decl_index.ts` 所写的配对 `.jni`/`.jn` `implConsts` 去重分支不可达，已按返工项 #4 直接删除。
3. **范围外既有项保持不变**：`D503`（`H41`/`J01`/`J02`，`jrt` 跨模块同名类型归属）与 `D505`（`C07`，`jrt` 裸头读泛型 `impl` 常量）属与本单根因独立的基线既有台账，保持 `开放` 未触碰。

### 9.5 返工轮流程摩擦

无。

### 9.6 返工轮没做 / 交接

- **当前状态**：🔎 自检通过，待独立验收
- **声称推进至待验收的台账**：`D494`、`D454`、`D502`、`D504`（`docs/ledger/compiler.md` 状态列均仅追加）
- **修法性质汇总（含返工）**：根本解决 **4** 项（主修复 + F1 + F2 + F3），补丁 **0** 项，临时措施 **0** 项；`patch_census` 7 项全 `+0`
- **已知未做**：未触碰 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts` 及 `D493`/`D495`/`D496`/`D497`/`D456`/`D503`/`D505`

---

## 10. 返工 2 记录（按 Q1=A 统一 `computeImplId`、失败关闭 `E0348`、收口 `D502`/`D504`/`D506`/`D507`）

### 10.1 返工 2 修复表（实施 SOP §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **F4 + `D502` + `D506`（健全性）** | `borrow_cfg/build.ts#coreImplId` 与 `decl_check/impl_pat.ts#serPat` 两套实现各自拼 `implId`（`?T` / `##4` vs `#4` / `isize` 归一 / `heap T` vs `*T`），首轮返工 `implIdMatches` 正则只抹平了一种差异；`assocFnCandidate` 失配后退回其他候选，且 `ownership/call.ts` 仅记 `capability` 跳过未发诊断 | 全部 `impl` 目标形状（类型形参、常量泛型字面量与常量名、`isize`/`usize`、`heap`/`gc`/`raw`、`fn`、可空、元组、数组、切片、约束后缀、trait `impl`、`TypeDyn` 等）及裸头按期望类型择一（`T01`～`T03`） | ① `verify/borrow_cfg/build.ts` 删除 `coreImplId`，Pass 1/Pass 2 统一调用中立层 `sema/type_subst.ts#computeImplId`（同步补齐 `TypeDyn`/表达式结构键 `astKeyOf` 对齐 `impl_pat.ts#keyOf`），并内置活体守卫 `implIdFor` 逐条校验 `computeImplId === implIdOf`；② `verify/borrow_cfg/types.ts` 删除 `implIdMatches` 正则归一，`assocFnCandidate` 遇 `implId !== undefined` 未命中立即返回 `null` 不退回其他候选；③ `verify/borrow_cfg/types.ts#builtinSig` 对降为 `opaque` 的模块限定常量/单元变体 `self` 实例方法调用按精确 `implId+member` 命中（仍不回退）；④ `verify/ownership/call.ts` 对携带 `implId` 却仍找不到签名的调用强制发出 `E0348_TYPE_NOT_PROVABLE` | **根本**（单一 `computeImplId` 真值源 + 活体一致守卫 + 零正则/零回退 + 失败关闭诊断） | `E0211-N137`～`N141`、`E0201-N91`～`N92`、`E0106-N118`、`E0207-N95`～`N97`；`d494_alias_head_args_tests` Case 11（64/32 位全目标形状 `computeImplId===implIdOf` 守卫 + 失配 `implId` 不回退且报 `E0348`） |
| **`D507`（健全性）** | `verify/ownership/origin.ts` 三处 `model.enums.get(...)` 直接拿路径中的别名原名查表，枚举别名构造视图变体漏报 `E0207`、无载荷单元变体误报 `E0207` | `origin.ts` 全部三处枚举查表位（`loanOf`、`originOf` 变体调用、`originOf` 单元变体） | 三处统一经 `resolveBcAssocOwner(ctx.in.model, rawOwner)` 展开别名后再查 `model.enums` | **根本**（唯一别名展开入口覆齐 `origin.ts` 全部三处） | `E0207-N98`（`E02`）、`E0207-P43`（`E04` 正例）、`E0202-N164`（`loanOf` 位点）、`E0211-N142`（`E01` / 杀 W3） |
| **`D504` / `I03`（结果错误）** | `ctfe.ts`、`sema/const_eval.ts`、`sema/spin_prune.ts` 的 `lookupConstMethod` 在 `hostType` 为不带实参的裸泛型 `TypeName` 时走完 `if (hostType !== null)` 后跳过 `else if (implList.length > 0)` 多 `impl` 判重，落入旧扁平表静默取错值；且 `coerceToExpected` 未把参数/局部标注的具体泛型类型透传给省略实参构造的 `RtVal` | 三处 `lookupConstMethod` + `const_eval.ts#coerceToExpected` | ① 三处移除 `else`，无精确匹配且存在多个不同 `implId` 时一律失败关闭返回 `null`；② `coerceToExpected` 为 `struct`/`enum` `RtVal` 在原 `typeExpr` 缺失类型实参时透传期望具体 `TypeName`（使 `I03` 既准确求值又不静默取错） | **根本**（失败关闭 + 具体类型透传） | `d494_alias_head_args_tests` Case 10（`I03` 双序双端 + 裸 `Bx` 多 `impl` 失败关闭 + W5 `const_eval` 锁 + W6 `@spin if` 双序锁） |

### 10.2 返工 2 提交记录

- `18d27e40e`：`[agy-code] feat(compiler): 返工 2 统一 borrow_cfg 与 decl_check 的 implId 序列化并收口 D502/D504/D506/D507`
- `e3362ca19`：`[agy-code] feat(compiler): 补齐 D507 枚举别名变体视图借用期修改反例 E0202-N164（锁住 origin.ts loanOf 位点）`
- `3188ef20c`：`[agy-code] docs(ledger): 返工 2 推进 D502/D504/D506/D507 至待验收并追加 D494/D454 轨迹`
- `b6698a750`：`[agy-code] feat(compiler): borrow_cfg/types#builtinSig 支持按精确 implId 匹配模块限定常量/变体接收者的实例方法`

### 10.3 返工 2 提交态实测（`HEAD` @ `b6698a750`）

1. **主控自检 `node tools/orchestrator.ts verify`（提交 `b6698a75`，已入账）**：
   - 总结果：`✅ verify 通过（提交 b6698a75，耗时 1292.0s，已由主控入账）`
   - `[PASS] 6 impact_scan 预测比对`：0 处预测外变化（原 `impact-predict` 3 项无需扩改；返工 2 中间经 `impact_scan` 捕获的 `h03_mod_qualified`/`h04_same_name` 模块限定常量/变体实例方法误报 `E0348` 已由 `b6698a750` 根治清零）
   - `[PASS] 8 patch_census 自动实跑`（当前树 vs `develop` 基准树，合计）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**（7 项全 `+0`）
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径
   - **`regress` 全量常驻门禁**：**`52 / 52` 通过**
   - **`regress --catalog`**：一致
2. **留出探针矩阵（`b6698a750` 实跑全量 128 格）**：
   - `node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler`：**`合计 128 格，不符 0`**
   - 其中全部 `R_*`（29 格，含 `R_constg_*`、`R_constK_*`、`R_isize_*`、`R_heap_*`）、`T01`～`T04`（`D506`：`E0106`/`E0211`/`E0201`/`E0211`）、`E01`～`E04`（`D507`：`E0211`/`E0207`/`E0207`/`0 诊断 jrt=ok c99=ok`）、`I03`（`D504`：`0 诊断 jrt=ok c99=ok`）及首轮 75 格全部吻合
3. **专项与守卫实测**：
   - `cd compiler && npm run typecheck`：0 错误；`state_guard.ts` 0 违规；`lower_import_guard.ts` 159 文件 0 违规（自检 47/47）
   - `cd compiler && node tests/c99/d494_alias_head_args_tests.ts`：**11 / 11 通过**（6132 ms，含 64/32 位全目标形状 `computeImplId === implIdOf` 守卫、失配 `implId` 不回退且报 `E0348`、W5/W6 与 `I03`）
   - `cd compiler && node tools/skip_gate.ts`（`E34`）：3720 单元，接受 1014，capability 跳过 **0 次**（同时全量通过 `borrow_cfg/build.ts#implIdFor` 活体一致守卫，0 次偏差）
4. **导出副本撤回变异自证（在 `git archive HEAD` 临时副本上执行）**：
   - `W3`（撤回 `ownership/context.ts#variantPayload` 枚举别名展开）：**KILLED ✅**（`E0211-N142` 挂）
   - `W5`（撤回 `sema/const_eval.ts` `lookupConstMethod` 完整 `hostType` 分支）：**KILLED ✅**（`d494_alias_head_args_tests` Case 10 挂）
   - `W6`（撤回 `sema/spin_prune.ts` `lookupConstMethod` 完整 `hostType` 分支）：**KILLED ✅**（`d494_alias_head_args_tests` Case 10 挂）
   - `Item2a`（撤回 `borrow_cfg/types.ts#assocFnCandidate` 失配 `implId` 直接 `return null`）：**KILLED ✅**（Case 11 挂）
   - `Item2b`（撤回 `ownership/call.ts` 失配 `implId` 报 `E0348`）：**KILLED ✅**（Case 11 挂）
   - `Item3`（逐点撤回 `ownership/origin.ts` 枚举别名展开）：site#2（`originOf` 变体调用）**KILLED ✅**（`E0207-N98` 挂），site#3（`originOf` 单元变体）**KILLED ✅**（`E0207-P43` 挂）
   - `Item4`（撤回 `const_eval.ts` 裸宿主多 `impl` 失败关闭，恢复 `else if`）：**KILLED ✅**（Case 10 挂）

### 10.4 返工 2 需留意事项（告知）

1. **台账同步推进 `D502`、`D504`、`D506`、`D507`**：按决策 Q1=A 与返工清单第 6 条，`D502`、`D504`（`K07`/`K08`/`I03` 双端均通过且不带实参多 `impl` 失败关闭）、`D506`、`D507` 已在 `docs/ledger/compiler.md` 推进至 `待验收`；`D494`/`D454` 追加返工 2 轨迹；`D508`（及 `D503`/`D505`）保持 `开放` 未触碰。
2. **`borrow_cfg/build.ts#implIdFor` 活体守卫**：已在编译期对所有非畸形 `ImplDecl` 实时校验 `computeImplId === implIdOf`（并通过全部 3720 单元 `skip_gate` 与 52/52 回归），且在修复过程中自动捕获并根治了 `TypeDyn` 回退键格式差异（`E0513-N15.jn`）。
3. **模块限定常量/单元变体 `self` 实例方法补全**：返工 2 引入失配 `implId` 必报 `E0348` 后，`impact_scan` 暴露模块限定常量/单元变体调用 `self` 实例方法（`lib.TAU.half()`、`lib.Mode.Fast.code()`）在 `borrow_cfg` 中降为 `opaque` 路径而此前漏查签名；已在 `borrow_cfg/types.ts#builtinSig` 按精确 `implId+member` 补全命中（不放松失配失败关闭），同步清零 2 处 `impact_scan` 意外变化。

### 10.5 返工 2 流程摩擦

无。

### 10.6 返工 2 没做 / 交接

- **当前状态**：🔎 自检通过，待独立验收
- **声称推进至待验收的台账**：`D494`、`D454`、`D502`、`D504`、`D506`、`D507`（`docs/ledger/compiler.md` 状态列均仅追加）
- **修法性质汇总（全单）**：根本解决（删除首轮 `implIdMatches` 正则补丁，改为单一 `computeImplId` 真值源 + 活体守卫 + `E0348` 失败关闭），补丁 **0** 项，临时措施 **0** 项；`patch_census` 7 项全 `+0`
- **已知未做**：未触碰 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts` 及 `D493`/`D495`/`D496`/`D497`/`D456`/`D503`/`D505`/`D508`

---

## 11. 返工 3 记录（仅补 V3 / V7 / V8 三处测试锁与文字更正，未改 `compiler/src`）

### 11.1 对 §10 记录的更正说明（只追加，不改原文）

- 更正 §10.1 与提交 `e3362ca19` 关于 `E0202-N164` 的说明：`E0202-N164`（`OV.Yes(a.as_slice())` 后修改源 `Vec`）实际锁住的是 `compiler/src/verify/ownership/origin.ts` 的 `originOf` 变体调用位点（V4），单撤 `origin.ts#loanOf`（V3）时它不变红；已将 `E0202-N164.jn` 文件头更正为 `originOf 变体调用`，并新增 `E0202-N165.jn`（`N03_reborrow_ro` 形态：可写视图只读子切片 `m[0..1]` 装入 `OV.Yes(...)` 后写 `m[0] = 9`）独立锁住 `loanOf`（V3）。

### 11.2 返工 3 改动与提交

- `4e3c37282`：`[agy-code] feat(compiler): 补齐 V3(loanOf) / V7(spin_prune) / V8(ctfe) 三处单独撤回测试锁并更正 E0202-N164 文件头`（仅改 5 个测试/语料文件，零 `compiler/src` 改动）：
  - 新增 `compiler/tests/spec_corpus/E0202/E0202-N165.jn`（`N03_reborrow_ro`，期望 `E0202`，锁 V3）；
  - 更正 `compiler/tests/spec_corpus/E0202/E0202-N164.jn` 文件头为 `originOf 变体调用`；
  - `compiler/tests/c99/d494_alias_head_args_tests.ts` Case 10 补齐 `q04_spinif_local_v7`（`Q04_spinif_local`，期望 `E0355`，锁 V7）与 `k20_direct_v8`、`k21_infer_val_v8`（`K20_direct`、`K21_infer_val`，期望 `E0355`，锁 V8）；
  - 同步新增规范语料 `compiler/tests/spec_corpus/E0355/E0355-N20.jn`（`K20_direct`）与 `E0355-N21.jn`（`K21_infer_val`），双重锁住 V8。

### 11.3 返工 3 提交态实测（`HEAD` @ `4e3c37282`）

1. **三刀单独撤回变异实测（在 `git archive 4e3c37282` 导出副本上逐刀单独撤回，3/3 击杀）**：
   - **V3**（仅撤回 `compiler/src/verify/ownership/origin.ts` 第 1 处 `loanOf` 枚举别名展开）：**KILLED ✅**（`spec_corpus.ts --only=E0202` 退出码 `1`，`E0202-N165` 报 `❌ 失败（缺 E0202）`）
   - **V7**（仅撤回 `compiler/src/sema/spin_prune.ts` `lookupConstMethod` 失败关闭，恢复 `else if`）：**KILLED ✅**（`tests/c99/d494_alias_head_args_tests.ts` 退出码 `1`，Case 10 `q04_spinif_local_v7` 报 `期望失败关闭报 E0355，实得：[]`）
   - **V8**（仅撤回 `compiler/src/verify/decl_check/ctfe.ts` `lookupConstMethod` 失败关闭，恢复 `else if`）：**KILLED ✅**（`tests/c99/d494_alias_head_args_tests.ts` 退出码 `1`，Case 10 `k20_direct_v8` 报 `期望失败关闭报 E0355，实得：[]`；且 `spec_corpus.ts --only=E0355` 退出码 `1`，`E0355-N20` 与 `E0355-N21` 双双报 `❌ 失败（缺 E0355）`）
2. **主控自检 `node tools/orchestrator.ts verify`（提交 `4e3c3728`，已入账）**：
   - 总结果：`✅ verify 通过（提交 4e3c3728，耗时 1274.4s，已由主控入账）`
   - `[PASS] 6 impact_scan 预测比对`：0 处预测外变化
   - `[PASS] 8 patch_census 自动实跑`（当前树 vs `develop` 基准树，合计）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径
   - **`regress` 全量常驻门禁**：**`52 / 52` 通过**
   - **`regress --catalog`**：一致
3. **局部专项实测**：
   - `cd compiler && npm run typecheck`：0 错误
   - `cd compiler && node tests/c99/d494_alias_head_args_tests.ts`：**11 / 11 通过**（6612 ms）
   - `cd compiler && node tools/spec_corpus.ts --only=E0202,E0355`：命中 224 / 3635 条，run **224 / 224 通过**

### 11.4 返工 3 需留意事项（告知）

- 本轮仅补 V3/V7/V8 三处测试锁与文字更正，未改动任何 `compiler/src` 源码与台账文件（`D494`、`D454`、`D502`、`D504`、`D506`、`D507` 保持 `待验收`，`D503`/`D505`/`D508`/`D509`/`D510`/`D511` 保持 `开放`）。

### 11.5 返工 3 流程摩擦

无。




