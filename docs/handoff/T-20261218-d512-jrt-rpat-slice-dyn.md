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
