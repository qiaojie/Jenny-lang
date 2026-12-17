# 任务日志：`T-20261216-d495-fn-type-impl-overlap`（`D495`：`impl` 目标重叠判定与诊断打印计入函数类型形参模态与错误域）

- **任务 ID**：`T-20261216-d495-fn-type-impl-overlap`
- **所属批次**：`B-20261216-baseline-d494-d495-d496`（第 2 单）
- **分支 / 基线**：`orch/T-20261216-d495-fn-type-impl-overlap`（基线 `develop` @ `7bd61a866`，开工 `HEAD` `d470aed57`）
- **实施方**：`agy-code`
- **交接单**：[`docs/handoff/T-20261216-d495-fn-type-impl-overlap.md`](../../handoff/T-20261216-d495-fn-type-impl-overlap.md)
- **对应台账**：[`docs/ledger/compiler.md`](../../ledger/compiler.md#d495)（`D495`）

---

## 1. G0 开工核对与复现

1. 分支正确、工作区干净（`HEAD` `d470aed57`，`develop` `7bd61a866`）。
2. 实测运行复现探针 `docs/tests/2026-12-16_baseline_d493_d497_probes/b03_fn_type_impl_overlap/b03_fn_type_impl_overlap.jn`：
   - 第 5 行 `impl W<fn(i64) -> i64 ! E1>` 误报 `E0317_DUPLICATE_NAME`：
     ``impl 目标 `W<fn(i64) -> i64>` 与 `W<fn(i64) -> i64>` 在成员 `tag` 上重叠（同名方法两份提供，P-24 不相交特化）``
   - 另注：该历史探针含 `R05` 落地前的 `pub fn main()`，当前基线同时报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`（属历史探针写法，本单不改历史探针目录，常驻测试统一使用私有 `fn main()` 且做零诊断前置校验）。

---

## 2. G1 修复表与影响面

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `D495`：`impl` 目标合一、匹配、键序列化、诊断打印与双端分派忽略 `TypeFn.paramModes` 与 `TypeFn.ret.error` | `TypeFn` 结构比较/序列化/模式匹配漏计形参模态与返回错误域 | ① 中性层 `sema/type_subst.ts`（`structuralTypeEqForMatch` / `matchImplTargetPattern` / `normPatternKey` / `computeImplId`）；② `verify/decl_check/impl_pat.ts`（`ImplPat("fn")` / `patOfType` / `serPat` / `matchPat` / `unifyPat`）；③ `verify/decl_check/ctfe.ts`（`showType`）；④ `verify/decl_check/compat.ts`（`errorSpecSame`）、`context.ts`（`tyNoteKey`）、`decl_index.ts`（`assocBoundKey`）；⑤ `frontend/surface_ast.ts`（`implEntityKey`：配对 `.jni`/`.jn` 合并与提供者收敛）；⑥ `sema/type_id.ts`（`ErrorUnion` 去重）与 `backend/lower/layout.ts`（`fallbackTypeKey`）；⑦ `jrt` 分派 `backend/js/gen.ts`（`dictCode` / `tsDictKeyOf` / `rpatCode`）+ `runtime/jrt.ts`（`RPat("fn")` / `matchRPat`）+ `backend/js/run.ts`（`sampleDict`）；⑧ C99 复用中性层 `matchImplTargetPattern` 与 `canonicalTypeParts` | 在中性层 `sema/type_subst.ts` 建立单一真值 `canonicalErrorSpecKey` / `fnParamModesEqual` / `formatFnErrorSuffix`，全链路统一消费；`jrt` 侧建立单一入口 `fnDictHead` 贯通字典头与 `RPat` 匹配；`showType` 完整渲染 `mut`/`own` 模态与 `! E` / `! (E1 \| E2)` / `! AnyError` 错误域 | **根本**（唯一真值源，零形状特判/零旁注表，覆盖同类路径全集） | `E0317-P11..P13`、`E0317-N52..N56`、`tests/c99/d495_fn_type_impl_overlap_tests.ts`（接入 E49 `T25`）、`c99_diff.ts` `G5:D495-fn-type-impl-overlap` |

---

## 3. G2 先红记录

（待运行新增语料与测试套件后回填实测红格数。）

---

## 4. 实施与提交

（待实施完成后回填。）

---

## 5. G4 提交态验证与撤回变异

（待提交态实测与撤回变异后回填。）

---

## 6. 需留意事项（告知）

（待收口回填。）

---

## 7. 流程摩擦

（待收口回填。）

---

## 8. 没做 / 交接

（待收口回填。）
