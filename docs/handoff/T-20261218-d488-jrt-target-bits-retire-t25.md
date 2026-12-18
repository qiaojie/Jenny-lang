# 任务交接单：`T-20261218-d488-jrt-target-bits-retire-t25`（`D488`：`jrt` 按目标字长建模 `isize`/`usize` 并彻底退役临时措施 `T25`）

- **任务 ID**：`T-20261218-d488-jrt-target-bits-retire-t25`
- **所属批次**：`B-20261218-const-generic-and-jrt32`（第 1 单；**建议在 `B-20261218-front-r2-two-phase-ast` 全部合入 `develop` 后起跑**，避免与 `R2c` 同碰 `backend/js/gen.ts`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P1（根治 32 位 `jrt` 目标字长建模缺口，**退役编译器源码最后一条在用临时措施 `T25`**，使全仓编译器 `TEMP` 归零）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——定向把 `targetPtrBytes` 贯通至 `Runtime` / `run.ts` / `gen.ts` 并恢复 3 处 `c99_diff.ts` 32 位黄金差分）
- **必读与权威依据**：
  - 缺陷与临时措施卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md#d488)（`D488`）与 [`T25`](../ledger/compiler.md#临时措施)
  - 复现探针与报告：[`docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance.md`](../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md)、`docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/defect/run_defects.sh`（`f1_jrt32_*.jn` 共 4 项）
  - 规范条文：[`R02`](../design/specs/reference/02_type_system.md)（`isize`/`usize` 按目标平台指针位宽定宽，32 位目标下为 32 位、64 位目标下为 64 位）、[`R19`](../design/specs/reference/19_comptime_and_spin.md)（`--target-bits=32|64`）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)（§4.1 临时措施退役）

---

## 1. 背景与根因

`jrt` 参考执行器尚未接收目标指针字长（`targetPtrBytes = 4 | 8`），导致在 `--target-bits=32` 模式下始终按固定 64 位运行：
1. `compiler/runtime/jrt.ts`：`RuntimeOptions` 无目标字长字段，`normHead` 固定把 `isize → i64`、`usize → u64`，`intInfo` 中 `isize`/`usize` 固定按 64 位算范围与溢出；
2. `compiler/src/backend/js/run.ts`：未将 `targetPtrBytes`（来自 CLI `--target-bits` 或包 `targetConfig`）下传给 `Runtime` 与代码生成；
3. `compiler/src/backend/js/gen.ts`：字典头与类型键归一中对 `isize`/`usize` 写死 64 位归一；
4. 因此在 `x86_64` 宿主上跑 32 位双端差分时，3 处 `c99_diff.ts` 用例被迫挂了临时措施 **`T25`**（`alsoBits32Native: false`）：
   - `G5:D487-isize-usize-headkey`（已标 `// TEMP(T25)`）；
   - `G5:D491-const-recv-method`（已标 `// TEMP(T25)`）；
   - `G5:D496-trait-const-param-rebind`（未标注释，见 `docs/ledger/compiler.md` `T25` 补记与 `docs/plan/todo.md` §3）。

---

## 2. 要做什么（根本解决，按 `plan → log → tests` 执行）

1. **先建日志并跑红复现**：
   - 新建任务日志 `docs/log/tasks/T-20261218-d488-jrt-target-bits-retire-t25.md`；
   - 运行 `bash docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/defect/run_defects.sh .`，确认 4 条 `f1_jrt32_*.jn` 在基线上均复现失败。
2. **贯通 `targetPtrBytes`（4 / 8）至 `jrt` 全链路**：
   - 为 `RuntimeOptions` / `Runtime`（`compiler/runtime/jrt.ts`）增加 `targetPtrBytes: 4 | 8`（默认 `8`），并经 `compiler/src/backend/js/run.ts`、`compiler/src/backend/js/gen.ts`（含 `c99_diff.ts`、CLI `jenny run --target-bits=32`、测试运行器等全部 `jrt` 入口）统一透传；
   - `jrt.ts` 中 `normHead`、`intInfo`（`isize`/`usize` 位宽、上下界、溢出/截断/移位/位宽方法如 `leading_zeros` / `trailing_zeros` / `count_ones` / `bit_width` 等）与 `gen.ts` 字典头、类型键、字面量定型全面复用按 `targetPtrBytes` 的单一规范化口径（与 `impl_pat.ts#normHead(n, ptrBytes)`、`type_subst.ts#canonScalarForMatch` 严格同源）；
   - 确保 64 位下默认行为 100% 不变，32 位下 `isize == i32`、`usize == u32`，且 `impl Ov for isize` 与 `impl Ov for i64` 分属 `i32` / `i64` 两个互不干扰的桶。
3. **彻底退役临时措施 `T25`（全仓 3 处一并恢复！）**：
   - 在 `compiler/tools/c99_diff.ts` 将以下 **3 处** `alsoBits32Native` 全部恢复为 `has32`，并移除所有 `// TEMP(T25)` 标注：
     1. `G5:D487-isize-usize-headkey`；
     2. `G5:D491-const-recv-method`；
     3. `G5:D496-trait-const-param-rebind`；
   - 核实全仓 `grep -rn 'TEMP(T25)' compiler/` 为 0 命中。
4. **常驻测试与撤回变异自证**：
   - 将 `f1_jrt32_isize_to_i32_param`、`f1_jrt32_isize_on_i32_impl`、`f1_jrt32_isize_overflow`、`f1_jrt32_isize_i64_dual_impl` 以及 `usize` 32 位溢出/位方法（`leading_zeros` 等）与 `isize`/`usize` 32/64 双目标对比纳入常驻单测（覆盖 `jrt` 与 C99 双端）；
   - 实测 `cd compiler && node tools/c99_diff.ts --filter D487`、`--filter D491`、`--filter D496` 在 64 位与 32 位原生双端全绿；
   - 在导出副本上对核心改动逐刀执行撤回变异，确保 100% 击杀；
   - 更新 `docs/ledger/compiler.md`：`D488` 推进为 `待验收`、`T25` 状态更新为 `待验收（拟退役）` 并追加轨迹。

---

## 3. 不做什么（范围边界）

- **严禁修改** `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/**`、`compiler/src/module/**`；
- 不触碰 `D489`、`D517`–`D520`。

---

## 4. 完成标准（实施方提交态实测）

1. `f1_jrt32_*.jn` 4 项探针在 `--target-bits=32` 下 `jrt` 与 C99 全部符合预期；
2. `G5:D487`、`G5:D491`、`G5:D496` 三组双端黄金差分 64/32 位全绿，全仓无残留 `TEMP(T25)`；
3. `cd compiler && npm run typecheck`（`E19` 0 错误）；
4. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿（含 `E50` 32 位双端）；
5. `node compiler/tools/docs_audit.ts` 退出码 `0`；
6. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
7. 新种子 fuzz 3000 跑健全性缺陷 0，撤回变异 100% 击杀；
8. `node tools/preflight.ts --task T-20261218-d488-jrt-target-bits-retire-t25 --base develop` 退出码 `0`；
9. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
