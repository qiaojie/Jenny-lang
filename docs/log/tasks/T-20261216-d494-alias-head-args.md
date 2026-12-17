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

（待运行新增用例后回填实测红格数）

---

## 4. 改动与提交

（待实现完成后回填）

---

## 5. 提交态验证实测

（待 `orchestrator.ts verify`、撤回变异、fuzz、`patch_census`、`docs_audit` 完成后回填）

---

## 6. 需留意事项（告知）

（待收尾汇总）

---

## 7. 流程摩擦

（待收尾汇总）

---

## 8. 没做 / 交接

（待收尾汇总）
