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
| `D495`：`impl` 目标合一、匹配、键序列化、诊断打印与双端分派忽略 `TypeFn.paramModes` 与 `TypeFn.ret.error` | `TypeFn` 结构比较/序列化/模式匹配漏计形参模态与返回错误域；泛型特化静态关联函数 `W.mk()` 在 `mono.ts`/`c99/emit_call.ts` 未复用 `e.inst.call.implId` | ① 中性层 `sema/type_subst.ts`（`structuralTypeEqForMatch` / `matchImplTargetPattern` / `normPatternKey` / `computeImplId`）；② `verify/decl_check/impl_pat.ts`（`ImplPat("fn")` / `patOfType` / `serPat` / `matchPat` / `unifyPat`）；③ `verify/decl_check/ctfe.ts`（`showType`）；④ `verify/decl_check/compat.ts`（`errorSpecSame`）、`context.ts`（`tyNoteKey`）、`decl_index.ts`（`assocBoundKey`）；⑤ `frontend/surface_ast.ts`（`implEntityKey`：配对 `.jni`/`.jn` 合并与提供者收敛）；⑥ `sema/type_id.ts`（`ErrorUnion` 去重）与 `backend/lower/layout.ts`（`fallbackTypeKey`）；⑦ `jrt` 分派 `backend/js/gen.ts`（`dictCode` / `tsDictKeyOf` / `rpatCode`）+ `runtime/jrt.ts`（`RPat("fn")` / `matchRPat`）+ `backend/js/run.ts`（`sampleDict`）；⑧ C99 侧 `lower/mono.ts` + `c99/context.ts` + `c99/emit_call.ts` 复用 `computeImplId` / `e.inst.call.implId` 精准定位泛型特化静态关联函数宿主 | 在中性层 `sema/type_subst.ts` 建立单一真值 `canonicalErrorSpecKey` / `fnParamModesEqual` / `formatFnErrorSuffix`，全链路统一消费；`jrt` 侧建立单一入口 `fnDictHead` 贯通字典头与 `RPat` 匹配；`showType` 完整渲染 `mut`/`own` 模态与 `! E` / `! (E1 \| E2)` / `! AnyError` 错误域；C99 静态关联函数调用优先消费 `e.inst.call.implId` | **根本**（唯一真值源，零形状特判/零旁注表，覆盖同类路径全集，`patch_census` 7 项全 `+0`） | `E0317-P11..P13`、`E0317-N52..N56`、`tests/c99/d495_fn_type_impl_overlap_tests.ts`（接入 E49 `T25`）、`c99_diff.ts` `G5:D495-fn-type-impl-overlap` |

### `impact_scan` 影响预测清单

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/tests/2026-12-16_baseline_d493_d497_probes/b03_fn_type_impl_overlap/b03_fn_type_impl_overlap.jn"
  ]
}
```

- 预期说明：`b03_fn_type_impl_overlap.jn` 为 `D495` 历史复现探针，修复前报 `E0317_DUPLICATE_NAME@5:1` 与 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT@6:5`（2 错），修复后 `E0317` 消除、仅余历史 `pub fn main()` 的 `E0115`（1 错）。

---

## 3. G2 先红记录（改任何编译器源码前实测）

1. `cd compiler && node tools/spec_corpus.ts --only E0317`：`66 / 69` 通过，新增 3 条正例 `E0317-P11`、`E0317-P12`、`E0317-P13` 全部跑红（均误报 `E0317`）。
2. `cd compiler && node tests/c99/d495_fn_type_impl_overlap_tests.ts`：**`0 / 6` 通过**（6 组全红：T1～T4 与 T6 误报 `E0317` 且诊断把不同目标打印成同一串 `W<fn(i64) -> i64>`；T5 断言诊断打印文案呈现模态与错误域失败）。

---

## 4. 实施与提交

- `8783fe45b`：`[agy-code] feat(compiler): D495 impl 目标重叠判定、诊断打印与双端分派计入函数类型形参模态与错误域——E0317 69/69、E49 25/25、G5 差分 1/1、fuzz 3000 零健全性缺陷`
- `19201bfdf`：`[agy-code] docs(tasks): D495 任务日志初稿、台账推进待验收与批次 fuzz 种子 862887009 登记`
- `9a956ea95`：`[agy-code] docs(tasks): D495 任务日志补齐 impact-predict 与撤回变异自证`

---

## 5. G4 提交态验证与撤回变异

1. **专项与守卫实测（提交 `8783fe45b` / `19201bfdf`）**：
   - `cd compiler && npm run typecheck`（`E19`）：0 错误；
   - `cd compiler && node tools/spec_corpus.ts --only E0317`：`69 / 69` 通过（`P11..P13` 与 `N52..N56` 全绿）；
   - `cd compiler && node tests/c99/d495_fn_type_impl_overlap_tests.ts`：**`6 / 6` 通过**（3020 ms，含 64 位双端执行、32 位 C99 代码生成、跨模块配对 `.jni`/`.jn`、`computeImplId === implIdOf` 与 `tsDictKeyOf === dictCode` 同构锁）；
   - `cd compiler && node tests/lower/c99_abi_lower_tests.ts`（`E49`）：**`25 / 25` 通过**（含新增 `T25`）；
   - `cd compiler && node tools/c99_diff.ts --filter D495`：`runtimeDiffPassed=1, failed=0`（`bits32_native=NATIVE_OK`）；
   - `cd compiler && node tools/state_guard.ts`（`E37`）：`src 9 项（复位 6、豁免 3），runtime 0 项`，自检 27/27；
   - `cd compiler && node tools/regress.ts --only E43`：159 文件 0 处导入违规（自检 47/47）；
   - `cd compiler && node tools/docs_audit.ts`：退出码 `0`（失效链接 0 个）；
   - `python3 docs/tests/patch_census.py compiler <develop 导出副本>/compiler`：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**（7 项全 `+0`）；
   - 新种子模糊测试 `cd compiler && node tools/fuzz.ts --n 3000 --seed 862887009 --show 0`（已登记到批次 `docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/fuzz_seeds.json`）：变异体 2053（跳过 947），参考执行 353736 步，不可达语句变多 0，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0。
2. **导出副本撤回变异自证（在 `git archive HEAD` @ `19201bfdf` 临时副本上执行，5 / 5 击杀率 100%）**：
   - M1 撤回 `impl_pat.ts#unifyPat` 形参模态比较 → `KILLED`（`E0317-P11`、`E0317-P13` 失败，67/69）；
   - M2 撤回 `impl_pat.ts#unifyPat` 错误域比较 → `KILLED`（`E0317-P12`、`E0317-P13` 失败，67/69）；
   - M3 撤回 `type_subst.ts#canonicalErrorSpecKey` 联合排序 → `KILLED`（`E0317-N52` 漏报 `E0317`、`E0317-P12` 多报 `E0339`，67/69）；
   - M4 撤回 `ctfe.ts#showType` 函数类型模态与错误域打印 → `KILLED`（`d495_fn_type_impl_overlap_tests` T5 诊断文案断言失败，5/6）；
   - M5 撤回 `jrt.ts#matchRPat` 函数类型头精确比较 → `KILLED`（`d495_fn_type_impl_overlap_tests` T1/T2 等 `jrt` 分派错位断言失败，2/6）。
3. **主控自检 `node tools/orchestrator.ts verify`（提交 `9a956ea9`，已由主控入账，耗时 996.5s）**：
   - 总结果：**`✅ verify 通过（提交 9a956ea9，耗时 996.5s，已由主控入账）`**；
   - `preflight`：通过（已跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
   - `[PASS] 6 impact_scan 预测比对`：0 处预测外变化（1 处预期内变化 `b03_fn_type_impl_overlap.jn` 由 `impact-predict` 覆盖）；
   - `[PASS] 8 patch_census 自动实跑`（当前树 vs `develop` 基准树，合计）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**；
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/` 触发路径；
   - **`regress` 全量常驻门禁**：**`52 / 52` 通过**；
   - **`regress --catalog`**：一致。

---

## 6. 需留意事项（告知）

- 历史复现探针 `docs/tests/2026-12-16_baseline_d493_d497_probes/b03_fn_type_impl_overlap/b03_fn_type_impl_overlap.jn` 写作于 `R05` 落地之前，包含 `pub fn main()`；本单修复后该文件的 `E0317_DUPLICATE_NAME` 已彻底消除，仅余历史 `pub fn main()` 触发的 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`。本单不改历史探针目录，常驻测试与语料均采用私有 `fn main()` 且做零诊断前置校验。
- 顺手同源修复：测试 `impl<T> W<fn(T) -> T>` / `impl<T> W<fn(mut T) -> T>` / `impl<T> W<fn(T) -> T ! E1>` 的静态关联函数 `W.mk()` 时，发现 C99 侧 `lower/mono.ts` 与 `backend/c99/emit_call.ts` 在 `e.inst.call.recvTy == null` 时仅用 `W<implArgs>` 拼宿主类型，导致嵌套泛型目标无法匹配 `impl` 而报 `UNKNOWN_STATIC_CALL`；已按与 `jrt` / `c99/emit_agg.ts` 相同的单一真值原则改为优先复用 `e.inst.call.implId` 实例化目标类型，双端全绿。

---

## 7. 流程摩擦

- 无。

---

## 8. 没做 / 交接

- **本单状态**：🔎 自检通过，待独立验收。
- **核心提交**：代码与测试实现 `8783fe45b`，主控自检入账提交 `9a956ea95`（其后仅补文档收尾提交）。
- **声称推进的台账**：[`docs/ledger/compiler.md`](../../ledger/compiler.md#d495) `D495`（已推进至 `待验收` 并追加状态轨迹）。
- **G2 先红与 G4 实测汇总**：
  - G2 先红：`E0317` 语料 `66 / 69`（新增 `P11..P13` 全红）；`d495_fn_type_impl_overlap_tests` `0 / 6`（全红）；
  - G4 实测：`verify` 通过 @ `9a956ea9`（`regress 52/52`、`--catalog` 一致、`impact_scan` 0 处预测外变化、`patch_census` 7 项全 `+0`）、`E0317` `69/69`、`E49` `25/25`、`G5:D495` 差分 `1/1`、`fuzz --n 3000 --seed 862887009` 零健全性缺陷、导出副本撤回变异 **`5 / 5`（100% 击杀）**。
- **修法性质汇总**：根本解决 1 项，补丁 0 项，临时措施 0 项（无新登记、无退役临时措施）；`patch_census` 7 项指标 `S=108 (+0) / F=45 (+0) / T=7 (+0) / R=214 (+0) / W=173 (+0) / K=39 (+0) / G=13 (+0)`。
- **未做 / 边界**：严格遵守交接单 §3，未触碰 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/blueprint_signature.ts` 以及 `D493`/`D494`/`D496`/`D497`。
