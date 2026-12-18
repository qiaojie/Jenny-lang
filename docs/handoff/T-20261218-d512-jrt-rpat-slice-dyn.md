# 任务交接单：`T-20261218-d512-jrt-rpat-slice-dyn`（🔴 Major `D512`：`jrt` 运行期 `matchRPat` 与 `rpatCode` 精确匹配切片可变性与 `dyn` 目标）

- **任务 ID**：`T-20261218-d512-jrt-rpat-slice-dyn`
- **所属批次**：`B-20261218-red-majors-d512-d516`（第 1 单）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P1（🔴 Major 运行期静默错派、双后端分叉缺陷）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向修复 `jrt` 运行期 `impl` 模式发射与匹配并穷尽审计剩余 `any` 兜底）
- **必读与权威依据**：
  - 缺陷卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md#d512)（🔴 Major `D512`）
  - 验收报告与复现探针：[`docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance.md)、[`docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md`](../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md)（探针 `K01`–`K03` 及 `R11a`）
  - 复现脚本：`docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs`
  - 规范条文：[`R03 §1.5`](../design/specs/reference/03_traits_and_generics.md)（`IT-2`：`impl` 只对匹配其目标的实例生效）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)

---

## 1. 背景与根因

当两个互不重叠的泛型特化 `impl` 同时存在时（如 `impl W<fn([]i64) -> i64>` 与 `impl W<fn(mut []i64) -> i64>`、`impl W<[]i64>` 与 `impl W<mut []i64>`、`impl W<heap dyn A>` 与 `impl W<heap dyn B>`、`impl W<heap dyn A>` 与 `impl W<heap mut dyn A>`）：
- `check` 零诊断、C99 后端分派正确；
- `jrt` 运行期总是静默调到写在前面的那个 `impl`，造成返回值错误与双后端静默分叉。

核心归属：
1. **`compiler/runtime/jrt.ts`（`matchRPat`）**：只读切片模式（`pat.k === "s"` 且 `!pat.m`）同时接受 `[]` 与 `mut []`，未精确区分只读切片与可变切片；
2. **`compiler/src/backend/js/gen.ts`（`rpatCode` 及配套运行期字典编码）**：`dyn`（以及归入 `oth` 的其他类型目标）被直接发射成 `any` 模式，导致匹配阶段什么都能命中；需同步检查 `ImplPat`（如 `compiler/src/verify/decl_check/impl_pat.ts`）是否完整保留 `dyn` 的 trait 身份（按 `declKey` 或与 `dictCode` 同源的规范身份）与可变模态（`mut dyn` vs 只读 `dyn`），以及 `dictCode` / `tsDictKeyOf` / `sampleDict` 与 `matchRPat` 是否使用完全对齐的表示。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. **先建日志并跑红复现**：
   - 新建任务日志 `docs/log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md`；
   - 运行 `node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler --only=K0` 与 `--only=R11`，确认 `K01`、`K02`、`K03`（及 `R11a`）在基线上复现 `jrt=FAIL`。
2. **精确化切片可变性匹配**：
   - 修复 `compiler/runtime/jrt.ts#matchRPat`（及对应 `rpatCode` / `dictCode` 节点头）：只读切片模式只匹配只读切片，可变切片模式只匹配可变切片；不得误伤合法的普通切片值实参传递/子类型规则，仅在 `impl` 目标模式精确匹配时严格区分 `[]T` 与 `mut []T`（含嵌套在 `fn(...)`、元组、容器、可空类型内的切片）。
3. **精确化 `dyn` 目标模式匹配**：
   - 补齐 `dyn`（Trait 对象，含只读 `dyn Tr`、`mut dyn Tr`、带泛型实参的 `dyn Tr<T>` 以及 `heap`/`arena`/`handle`/`gc` 域壳包装如 `heap dyn A` / `heap mut dyn A`）在 `ImplPat` → `rpatCode` → `jrt.ts#matchRPat`（与 `dictCode`/`run.ts`）全链路的精确编码与匹配；
   - trait 身份必须跨模块唯一（不能仅靠裸名撞车，且须与 `dictCode` 运行期字典表示完全同源）。
4. **穷尽审计 `rpatCode` / `matchRPat` 剩余 `any` / `oth` 兜底**：
   - 逐一列出 `ImplPat` / `rpatCode` 中所有会落入 `any` 或 `oth` 的目标形态，在任务日志中给出清单：
     - **能区分的**（如结果类型 `TypeResult`、可变/只读修饰、函数类型细节、数组/切片/指针/引用域壳等）：一并补齐精确编码与匹配；
     - **确实不可区分/不支持的**：按 `D512` 关闭条件改为**失败关闭**（抛显式不支持诊断或 `never`），严禁静默发射成无条件匹配的 `any`！
5. **常驻测试与撤回变异自证**：
   - 将 `K01`、`K02`、`K03`、`R11a` 以及**全部 `impl` 书写次序对调**的双后端用例（正序 + 逆序都分别命中各自正确 `impl`）加入常驻单测（可扩充 `compiler/tests/c99/d495_fn_type_impl_overlap_tests.ts` 或新建专属测试并接入 `E49` / `c99_diff.ts`），同时覆盖跨模块同名 Trait 的 `dyn` 区分、带泛型参数的 `dyn Tr<T>`、以及剩余审计补齐形态的双后端断言；
   - 在导出副本上对核心改动逐刀执行撤回变异，确保 100% 击杀；
   - 更新 `docs/ledger/compiler.md` 中 `D512` 为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/**`、`compiler/src/module/**`；
- 不触碰 `D516`、`D493`、`D513`、`D515`、`D500` 及 Wave 2 重构范围（保持与 `B-20261218-front-r2-two-phase-ast` `R2a`/`R2b` 物理零文件冲突）。

---

## 4. 完成标准（实施方提交态实测）

1. `node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler` 中 `K01`–`K03` 与 `R11a` 全部双后端 PASS（其余原通过项零退步）；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿；
4. `node compiler/tools/docs_audit.ts` 退出码 `0`；
5. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
6. 新种子 fuzz 3000 跑健全性缺陷 0，撤回变异 100% 击杀；
7. `node tools/preflight.ts --task T-20261218-d512-jrt-rpat-slice-dyn --base develop` 退出码 `0`；
8. 补全任务日志与本交接单末尾 `## 完成情况汇总`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-18）
- **关键提交**：实现与测试 `c730fe2ce`；`verify` 登记基点 `0ea5a929d`（随后仅提交本汇总与任务日志）
- **核心改动（5 项均为根本解决，零补丁/零临时措施）**：
  1. **切片可变性精确匹配**：`compiler/runtime/jrt.ts#matchRPat` 的 `case "s"` 严格区分 `"[]"` 与 `"mut []"`（合法直接接收者 `mut []T` 调只读切片方法继续由 `selectMethodForNode` 显式降级头为 `"[]"`，零误伤）；`gen.ts#tsDictKeyOf` 补齐 `mut []`。
  2. **`dyn` 目标全链路精确编码与匹配**：`impl_pat.ts` 新增一等 `k:"dyn"`（保留 `mutable`、跨模块唯一 `nomName(target)` 与泛型实参 `args`）；`gen.ts` 抽取单一规范头 `dynDictHead` 供 `dictCode`/`rpatCode`/`tsDictKeyOf`/`run.ts#sampleDict` 共用（带泛型实参走 `dictOfInst` + `dictTmpl` `$hole`）；`jrt.ts` 新增 `RPat("dyn")` 递归匹配；`decl_rules.ts#illegalTarget` 保持拒绝顶层 `dyn`/`mut dyn`（`E0516`）；`decl_index.ts#hasProj` 精准检查 `TypeDyn.target.segArgs`；同步补齐 `type_subst.ts`/`type_id.ts`/`layout.ts` 对 `dyn Tr<T>` 与 `heap/gc mut dyn` 的双端一致性。
  3. **剩余 `any`/`oth` 穷尽审计与失败关闭**：
     - 补齐 `TypeResult` 一等 `k:"res"` 变体与单源 `resDictHead`（修复 `dictCode` 将 `ErrorUnion` 退化为 `AnyError` 与 `matchImplTargetPattern` 漏比错误域）；
     - 补齐 `TypeRef` 参数修饰单源 `refDictHead`（修复 `rpatCode` 原丢弃 `handle(own)`/`arena(mut)`/`gc(weak)`/`borrow(mut)` 的 `params`）；
     - 彻底移除 `RPat` 中 `{k:"any"}` 变体与 `matchRPat` 的 `case "any"`，`rpatCode` 未识别分支失败关闭发射 `{k:"never"}`。
  4. **常驻测试与台账**：新增 `compiler/tests/c99/d512_jrt_rpat_slice_dyn_tests.ts`（10 组双端用例，覆盖正逆序对调、跨模块同名异源 `dyn`、带泛型 `dyn Tr<T>`、`.jni`/`.jn` 契约、`TypeResult`、`TypeRef` 修饰、`E0516` 拦截、不变量锁与失败关闭）并接入 `E49` T27；更新 `docs/ledger/compiler.md#d512` 状态为 `待验收` 并追加状态轨迹。
- **提交态实测结果**：
  - `node tools/orchestrator.ts verify`（@ `0ea5a929d`，661.6s，主控入账）：`preflight` 通过（`impact_scan` 0 预测外影响）、`regress` **52/52**、`regress --catalog` **一致**；
  - `node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler`：**141 格不符 0**，`K01`–`K03` 与 `R11a` 全转双端 `jrt=ok c99=ok`；
  - `cd compiler && npm run typecheck`：`E19` **0 错误**；
  - `d512_jrt_rpat_slice_dyn_tests`：**10/10**；`d495_fn_type_impl_overlap_tests`：**11/11**；`exec_tests`：**201/201**；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（0 失效链接）；
  - `patch_census.py`（vs `develop`）：S=108(+0) F=45(+0) T=7(+0) R=214(+0) W=173(+0) K=39(+0) G=13(+0)；
  - 新种子 fuzz 3000（seed `387441000`，已登记至本批次 `fuzz_seeds.json`）：变异体 2063，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0；
  - 导出副本 5 刀撤回变异：**5/5 击杀（100%）**。
- **任务日志**：[`docs/log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md`](../log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md)

---

## 验收结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`（2026-12-18），待验提交 `4bb6bf55`
- **报告**：[`docs/tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance.md`](../tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance.md)；留出探针 `docs/tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance_probes/cases.jnp`
- **要点**：主控 `regress --full --fast` 52/52、catalog 一致、`impact_scan` 预测外 0、`patch_census` 净增 0、两颗新种子 fuzz 健全性缺陷 0；验收线复测 `d512` 常驻 10/10、`d495` 常驻 11/11、D495 原探针 141 格不符 0（`K01`–`K03`、`R11a` 双端 ok）；五维留出探针 18 格不符 0（基线不符 13）；验收线自行设计的 7 刀撤回变异全部击杀。5 项修法均为根本解决，无临时措施。
- **台账**：`D512` → 已验收（根本）。fuzz 种子 `387441001` 的 1 个 GC 审计缺陷为已登记基线既有 `D384`，仍开放，不计入本单。
- **告知**：本单同源修复了 C99 与检查器两侧的 `mut dyn`、`dyn Tr<T>` 泛型实参、结果类型错误域区分，对 `impl<T> W<T ! E1>`、`impl<T> W<gc dyn Tr<T>>`、跨模块同名 trait 的 `dyn` 目标，接受集合按 `R03 §1.5 IT-1` 扩大（原为误拒）。
