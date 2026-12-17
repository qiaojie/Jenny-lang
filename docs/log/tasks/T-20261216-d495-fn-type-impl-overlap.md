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
- 返工轮顺带效应（`D513` / `K04`）：F2 返工在 `type_subst.ts#canonicalImplPairKey` 中按声明身份（`declKey`）+ 别名展开统一编码全部 `TypeName`（未做错误域特判），除修复 `P01`/`P10` 外，独立验收留出探针中的基线既有项 `K04`（`D513`，`.jni` 写 `m.S1`、`.jn` 写成员导入 `S1`）实测亦已达到 `check=0 诊断 jrt=ok c99=ok`；本单未改写 `D513` 台账状态，供验收线与项目负责人裁定是否顺手关闭。
- 返工轮门禁触发提醒：因 F2 须向 `checkMissingImpls` / `checkMissingEnsures` 传入已贴 `declKey` 的文件 AST，本轮触及 `compiler/src/check_file.ts`（位于 `gates.ts` `E16X_FULL_TRIGGERS`），已按实施 SOP §5 额外实跑 `cd compiler && node tools/spec_corpus.ts --cross-check`（3650 条 × 5 遍 + CLI 16 条差异 0）。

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

---

## 9. 返工轮实施与实测记录（F1–F4）

### 9.1 返工修复摘要（全部为根本解决，无临时补丁）

| 项 | 根因 | 根治方案与落点 | 性质 |
| :--- | :--- | :--- | :-: |
| **F1** | 函数形参模态与类型间以空格拼接（`mut `），导致 `fn(mut []i64)`（可变切片类型，只读形参）与 `fn(mut ([]i64))`（`mut` 模态，只读切片）及 `mut dyn` 键碰撞 | 在 `compiler/src/sema/type_subst.ts` 抽公用 `formatFnParamKey`（`mut:`/`own:` 冒号分隔），统一接入 `type_subst.ts`（`computeImplId` / `normPatternKey`）、`impl_pat.ts`（`serPat`）、`surface_ast.ts`（`implEntityKey`，同步保留 `TypeDyn` 的 `mut `）、`decl_index.ts`（`assocBoundKey`）、`context.ts`（`tyNoteKey`）与 `lower/layout.ts`（`fallbackTypeKey`） | 根本 |
| **F2** | `.jni`/`.jn` 配对检查仍按未贴 `declKey` 的源码文本键（`implEntityKey`）比对，跨模块限定名 `m.E1` vs 成员导入 `E1`（`P01`）及错误别名 `EA`（`P10`）误报 `E0104` | 在 `compiler/src/sema/type_subst.ts` 建立 `canonicalImplPairKey` / `collectPairTypeAliases` / `collectPairLocalDeclKeys`（`declKey` + `expandAliasWithMap` + impl 形参位置归一 `?0`/`?1` + `formatFnParamKey` + `canonicalErrorSpecKey`），由 `verify/syntax_checker.ts`（`E0104`/`E0108`）与 `verify/decl_check/decl_index.ts#pairKeyOf` 唯一共用；`check_file.ts` / `sema/check.ts` / `backend/js/corpus.ts` 传入已贴 `declKey` 的 `jniFileAsts`/`jnFileAsts` 与包模块列表；未改动 `blueprint_signature.ts` | 根本 |
| **F3** | 首轮用例未覆盖 `implEntityKey` / 配对模态与错误域缺实现反例以及 `type_id.ts` 联合错误去重 | 新增 7 条常驻语料（`E0317-P14`、`E0317-P15`、`E0104-N3`、`E0104-N4`、`E0104-P4`、`E0211-N143`、`E0201-N93`），并将 `compiler/tests/c99/d495_fn_type_impl_overlap_tests.ts` 从 6 项扩至 9 项（同步更新 E49 `T25` 标题） | 根本 |
| **F4** | `ctfe.ts#showType` 对 `fn(mut []i64)` 与 `fn(mut ([]i64))` 均打印为 `fn(mut []i64)`，且 `TypeDyn` 落入 `default` 丢失 `mut` 与 trait 名 | `compiler/src/verify/decl_check/ctfe.ts#showType` 补齐 `case "TypeDyn"`，并对 `mode === "mut"` 下的 `TypeSlice` / `TypeDyn` 形参套括号打印；在 `d495` T5 补充 `N01`/`N02` 与 `mut dyn`/`mut (dyn)` 正反文案断言 | 根本 |

### 9.2 返工轮提交

- `ce37968fd`：`[agy-code] fix(compiler): D495 返工修复 F1 键歧义、F2 配对身份展开、F4 诊断打印并补齐 F3 语料与单测`
- `b272c592d`：`[agy-code] docs(ledger): 登记 D495 返工轨迹与本批次 fuzz 种子 862887012`（主控 `verify` 入账提交）

### 9.3 返工轮提交态实测（@ `b272c592d`）

1. **验收留出探针**：`node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler` → **合计 50 格，不符 0**（计分 46 / 46 全部 `PASS`，含 `H02`/`H03`/`H17`/`N09`/`N10`/`N12`/`P01`/`P10`/`P03`/`P07`/`P08`/`P09`/`H19`/`H20`/`N01`/`N02`；基线 `K01`–`K03` 仍标 `KNOWN D512`，`K04` 标 `KNOWN D513` 但实测已 `check=0 诊断 jrt=ok c99=ok`）；`--only=N01 --verbose` 打印 `W<fn(mut []i64) -> i64>`、`--only=N02 --verbose` 打印 `W<fn(mut ([]i64)) -> i64>`。
2. **专项单测与语料**：
   - `cd compiler && npm run typecheck`：0 错误；
   - `cd compiler && node tests/sema/syntax_tests.ts`：**70 / 70 通过**（`seed_10` 30 段 `E0107 0 / E0104 0 / 配对 E0108 0`）；
   - `cd compiler && node tests/c99/d495_fn_type_impl_overlap_tests.ts`：**9 / 9 通过**（5250 ms）；
   - `cd compiler && node tools/spec_corpus.ts --only E0317,E0104,E0201,E0211`：**347 / 347 通过**；
   - `cd compiler && node tools/regress.ts --only E43`：159 文件 0 处违规（47/47）；`state_guard.ts`：src 9 / runtime 0 一致（27/27）；
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3650 条 × 5 遍 + CLI 壳抽检 16 条差异 0**（299.6 s）。
3. **新种子模糊测试**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 862887012 --show 0`（已登记本批次 `fuzz_seeds.json`，`phase: "IMPLEMENTING"`）：语料种子 3160，变异体 2070（跳过 930），参考执行 328732 步，不可达语句变多 0，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0。
4. **导出副本撤回变异自证（`git archive HEAD` @ `ce37968fd`，9 / 9 击杀率 100%）**：
   - `M1_F1_colon`（`formatFnParamKey` `:` 改空格）→ `KILLED`（`spec_corpus E0317/E0201/E0211` + `d495`）；
   - `M2a_F2_pair_identity`（`canonicalImplPairKey` 去 `declKey`）→ `KILLED`（`d495` T8）；
   - `M2b_F2_pair_err_alias`（`canonicalImplPairKey` 错误域去别名展开）→ `KILLED`（`d495` T8）；
   - `M3_V1_implEntityKey_mode`（`surface_ast.ts#implEntityKey` 去模态）→ `KILLED`（`d495` T6）；
   - `M4_V1b_canonicalPair_mode`（`canonicalImplPairKey` 去模态）→ `KILLED`（`spec_corpus E0104-N3` + `d495` T8）；
   - `M5_V2_implEntityKey_err`（`surface_ast.ts#implEntityKey` 去错误域）→ `KILLED`（`d495` T6）；
   - `M6_V2b_canonicalPair_err`（`canonicalImplPairKey` 去错误域）→ `KILLED`（`spec_corpus E0104-N4` + `d495` T8）；
   - `M7_V7_typeid_dedup`（`type_id.ts` 去联合错误去重）→ `KILLED`（`d495` T9）；
   - `M8_F4_showType_paren`（`ctfe.ts#showType` 去 `mut` 下切片/`dyn` 括号）→ `KILLED`（`d495` T5）。
5. **主控自检 `node tools/orchestrator.ts verify`（提交 `b272c592`，耗时 1272.4s，已由主控入账）**：
   - `preflight`：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
   - `[PASS] 6 impact_scan 预测比对`：0 处预测外变化；
   - `[PASS] 8 patch_census 自动实跑`（当前树 vs `develop` 基准树，合计）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**；
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/`；
   - **`regress` 全量常驻门禁**：**`52 / 52` 通过**；
   - **`regress --catalog`**：一致。
6. **返工轮修法性质汇总**：根本解决 4 项（F1–F4），补丁 0 项，临时措施 0 项；状态：**🔎 自检通过，待独立验收**。

---

## 10. 返工 2 实施与实测记录（Q1 选 A：根治 D514 + 全量类型键排查 + W5/W6 锁）

### 10.1 D514 根治与全量类型键排查清单（全部为根本解决，无临时补丁）

按用户决策 Q1 选 A（[`T-20261216-d495-fn-type-impl-overlap_Q1.md`](../../orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d495-fn-type-impl-overlap_Q1.md)），本轮根本解决 `D514`，并逐一排查全仓全部类型键 / `impl` 键函数，补齐所有同类函数类型 / `dyn` / `Result` / 可空遗漏：

| 函数与位置 | 排查结果 | 本轮处理 | 性质 |
| :--- | :--- | :--- | :-: |
| `sema/type_subst.ts#blueprintImplTargetKey`（`D514` 主因） | 缺 `TypeFn`/`TypeDyn`/`TypeResult`/`TypeConstArg` 分支（全部退化为 `?`），且未透传 `typeAliases` 展开嵌套别名、`TypeNullable` 后缀 `?` | 改为全 10 种 `TypeExpr` 穷尽分支，复用 `formatFnParamKey` + `canonicalErrorSpecKey`，透传 `typeAliases`（同步更新 `blueprintContractKey` 与 `user_eq.ts`），可空改为 `?(${inn})` | 根本 |
| `sema/type_subst.ts#normPatternKey` | `TypeResult` 漏错误域；未透传 `typeAliases` | 补齐 `canonicalErrorSpecKey(t.error, typeAliases)`，并由 `buildAssocTypeIndex` 透传 `typeAliases` | 根本 |
| `sema/user_eq.ts#serializeTypeExprKey` | `TypeFn` 漏模态与错误域、`TypeDyn` 漏 `mut`、`TypeResult` 仅用 `kind` | 复用 `formatFnParamKey` + `canonicalErrorSpecKey`，补 `mut dyn` 与 `?(${inn})` | 根本 |
| `sema/bound_alias.ts#defaultTypeExprKey` & `serImplBoundType` | `serImplBoundType`（`canonImplBoundsKey` 依赖）`TypeFn` 漏模态与错误域、`TypeResult` 漏错误域；`defaultTypeExprKey` `TypeDyn` 漏 `mut` 且 `TypeFn` 落入 `printType` | 补齐无循环的 `serBoundErrorSpec` 与 `mut:`/`own:` 编码、`mut dyn`、`?(${inn})` | 根本 |
| `sema/type_id.ts#layoutInstKey` & `canonicalTypeKey` | `layoutInstKey` 的 `TypeFn`/`TypeDyn`/`TypeResult` 全部落入 `default: return t.kind`；`canonicalTypeKey` 的 `TypeResult` 联合错误未去重 | `layoutInstKey` 改为全分支（复用 `formatFnParamKey`/`canonicalErrorSpecKey`）；`canonicalTypeKey` `TypeResult` 联合错误改 `new Set(...)` 去重 | 根本 |
| `sema/predicates.ts#predInstKey` | `TypeFn` 漏模态与错误域、`TypeResult` 漏错误域 | 复用 `formatFnParamKey` + `canonicalErrorSpecKey` | 根本 |
| `verify/decl_check/context.ts#tyNoteKey` | `TypeDyn` 漏 `mut`、`TypeResult` 落入 `default` | 补齐 `MD:`/`D:` 与 `RES:`（复用 `canonicalErrorSpecKey`） | 根本 |
| `verify/decl_check/decl_index.ts#assocBoundKey` | `TypeDyn` 落入 `keyOf`、`TypeResult` 未按规范错误域排序、`TypeNullable` 后缀 `?` | 补齐 `mut dyn`/`dyn`、`canonicalErrorSpecKey` 与 `?(${inn})` | 根本 |
| `backend/lower/layout.ts#fallbackTypeKey` | `TypeResult` 漏错误域（`TypeFn`/`TypeDyn` 已齐） | 补齐 `canonicalErrorSpecKey(t.error)` | 根本 |
| `sema/type_subst.ts#canonicalImplPairKey` / `computeImplId`、`impl_pat.ts#serPat`、`surface_ast.ts#implEntityKey`、`backend/js/gen.ts#tsDictKeyOf` | 已齐（`tsDictKeyOf` 与 `dictCode` 同构；`D512` 切片/`dyn` 属既有基线范围外） | 核对通过，无需改动 | — |

### 10.2 返工 2 常驻测试锁与提交

- **测试扩展**：`compiler/tests/c99/d495_fn_type_impl_overlap_tests.ts` 由 9 项扩至 **11 项**（同步更新 `c99_abi_lower_tests.ts` E49 `T25` 标题）：
  - T6 增加全 11 个 `impl` 的 `blueprintImplTargetKey` 非空、无 `?` 占位且 11 键互异断言；
  - 新增 T10 锁 `D514`：`Q01`（只读 / `mut` / `! E1` 三路合法 `requires` 双端通过）+ `Q02`/`Q15`/`Q17`/`Q18`（模态、形参类型、错误域、`Vec<heap fn>` 四组违约双端必触发 `CONTRACT_VIOLATION`）；
  - 新增 T11 锁 `W5`/`W6`：`Q22`（`pairKeyOf` 跨模块普通类型别名展开，`type SA = S1` + `mk`/`tag`/`C`/`Tr` 双端通过）与 `Q23`（`check_file.ts` 传入 `extraCores` 展开第三模块错误别名 `m.EA` vs `E1` 双端通过）。
- **返工 2 提交**：
  - `a6c3a97bc`：`[agy-code] fix(compiler): D514 返工 2 补齐 blueprintImplTargetKey 与全量类型键函数类型分支并锁住 W5/W6`
  - `570f68dc9`：`[agy-code] docs(ledger): 推进 D514 为待验收、追加 D495 返工 2 轨迹并登记 fuzz 种子 862887015`（主控 `verify` 入账提交）
- **声称推进的台账**：[`docs/ledger/compiler.md`](../../ledger/compiler.md#d495) `D495`（追加返工 2 轨迹）与 [`D514`](../../ledger/compiler.md#d514)（推进为 `待验收` 并追加状态轨迹）；未改动 `D512`/`D513`。

### 10.3 返工 2 提交态实测（@ `570f68dc9`）

1. **全量 73 格留出探针**：`node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler` → **合计 73 格，不符 0**（计分 **69 / 69 全部 PASS**，含 `Q01`–`Q23` 全部 23 格与首轮 46 格；既有基线 `K01`–`K03` 标 `KNOWN D512`，`K04` 标 `KNOWN D513` 实测 `check=0 jrt=ok c99=ok`）。
2. **专项单测与守卫**：
   - `cd compiler && npm run typecheck`：0 错误；
   - `cd compiler && node tests/c99/d495_fn_type_impl_overlap_tests.ts`：**11 / 11 通过**（9140 ms）；
   - `cd compiler && node tests/sema/syntax_tests.ts`：**70 / 70 通过**（`seed_10` 30 段 `E0107 0 / E0104 0 / 配对 E0108 0`）；
   - `cd compiler && node tools/regress.ts --only E43`：159 文件 0 处违规（47/47）；`state_guard.ts`：src 9 / runtime 0 一致（27/27）；
   - `cd compiler && node tools/spec_corpus.ts --cross-check`：**3650 条 × 5 遍 + CLI 壳抽检 16 条差异 0**（391.0 s）。
3. **新种子模糊测试**：`cd compiler && node tools/fuzz.ts --n 3000 --seed 862887015 --show 0`（已登记本批次 `fuzz_seeds.json`，`phase: "IMPLEMENTING"`）：语料种子 3160，变异体 2010（跳过 990），参考执行 342617 步，不可达语句变多 0，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0。
4. **导出副本撤回变异自证（`git archive HEAD` @ `a6c3a97bc`，5 / 5 击杀率 100%）**：
   - `M_D514_no_TypeFn`（`blueprintImplTargetKey` 撤回 `TypeFn`）→ `KILLED`（`d495`）；
   - `M_D514_drop_mode`（`blueprintImplTargetKey` `TypeFn` 去模态）→ `KILLED`（`d495`）；
   - `M_D514_drop_err`（`blueprintImplTargetKey` `TypeFn` 去错误域）→ `KILLED`（`d495`）；
   - `M_W5_pairKeyOf_no_alias`（`decl_index.ts#pairKeyOf` 不展开别名）→ `KILLED`（`d495` T11 `Q22`）；
   - `M_W6_checkFile_no_extraCores`（`check_file.ts` 不传包内其他模块 `extraCores`）→ `KILLED`（`d495` T11 `Q23`）。
5. **主控自检 `node tools/orchestrator.ts verify`（提交 `570f68dc`，耗时 1339.9s，已由主控入账）**：
   - `preflight`：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
   - `[PASS] 6 impact_scan 预测比对`：0 处预测外变化；
   - `[PASS] 8 patch_census 自动实跑`（当前树 vs `develop` 基准树，合计）：**`S=108 (+0), F=45 (+0), T=7 (+0), R=214 (+0), W=173 (+0), K=39 (+0), G=13 (+0)`**；
   - `[SKIP] 9 形式化证明与向量同步门禁`：未触及 `formal/`；
   - **`regress` 全量常驻门禁**：**`52 / 52` 通过**；
   - **`regress --catalog`**：一致。
6. **返工 2 修法性质汇总**：根本解决 1 项主缺陷（`D514`）+ 同源修齐 7 处类型键 + 补锁 2 处漏测（`W5`/`W6`），补丁 0 项，临时措施 0 项；状态：**🔎 自检通过，待独立验收**。
