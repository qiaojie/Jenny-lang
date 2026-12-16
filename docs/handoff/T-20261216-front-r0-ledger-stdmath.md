# 任务交接单：`T-20261216-front-r0-ledger-stdmath`（前端重构 `R0`：迁回 `D493`–`D497` 台账探针 + 修复 `std.math` `max_i64` 契约缺陷）

- **任务 ID**：`T-20261216-front-r0-ledger-stdmath`
- **所属批次**：`B-20261216-front-r0-r1`（前端声明统一与两阶段解析重构第 1 单 `R0`，前置 `R1-1`、`R1-2` 与独立清债批 `B-20261216-baseline-d494-d495-d496`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P0（解锁 Wave 1 全部单据）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——纯台账探针迁移 + 1 行现网标准库契约 Bug 修复与回归断言，无架构改动）
- **必读与权威依据**：
  - 总计划：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)（§3 Q1–Q8、§4.4、§5 `R0`）
  - 源台账与探针位置（本地暂停工作树，只读引用）：
    - `/home/ubuntu/workspace/.worktrees/jenny/orch-T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 的 `HEAD:docs/ledger/compiler.md`（`D493`–`D497` 条目与总览表行）
    - 同工作树 `docs/tests/2026-12-15_s3_spin_4_spin_fn_for_spun_pipeline_probes/b01_baseline_contract_rename` ～ `b05_signature_nullable_slice`
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/ledger/README.md`](../ledger/README.md)

---

## 1. 背景与目标

`S3-Spin-4`（`B-20261215-s3-spin-4`）在第 3–4 轮独立验收中挖出了 5 条属于 `develop` 主干而非 `S3-Spin-4` 引入的基线缺陷（`D493`–`D497`），目前仅登记在暂停的工作树里，`develop` 主线台账尚未收录。同时，在审查 `R05 §1` 函数契约规则时，实测发现主干标准库 `library/std/math/mod.jn:24` 存在一处漏检的现网契约错误：`max_i64` 写成了 `ensures result >= a && result <= b`（与 `mod.jni:13` 的 `ensures result >= a && result >= b` 矛盾），调用 `max_i64(9, 3)` 直接触发运行期 `CONTRACT_VIOLATION`。

本单完成 `R0` 前置清障，为后续 `R1-1`/`R1-2` 和 `B-20261216-baseline-d494-d495-d496` 备齐干净基线。

---

## 2. 要做什么（按 `plan → log → tests` 执行）

### 2.1 新建任务日志与先写红测
1. 新建任务日志 `docs/log/tasks/T-20261216-front-r0-ledger-stdmath.md`，写明影响面触点表与修复表（修法性质：**根本**）。
2. 先在 `library/std/math/mod.jni` 的 `jenny_test` 区新增 `assert(max_i64(9, 3) == 9)` 与 `assert(max_i64(-3, -9) == -3)`，执行 `node compiler/src/jenny.ts test library/std/math/mod.jni`，**先跑红**确认精准复现 `CONTRACT_VIOLATION`。

### 2.2 迁回 `D493`–`D497` 台账与复现探针到 `develop`
1. 从本地 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 分支（可用 `git show orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline:docs/ledger/compiler.md` 读取，不要修改该分支）提取 **`D493`、`D494`、`D495`、`D496`、`D497`** 5 条完整总览行与正文卡片，合入 `develop` 的 [`docs/ledger/compiler.md`](../ledger/compiler.md)（按编号顺序插入，严禁改动既有其他条目，也不要重新领号——`D493`–`D497` 已由 `ledger_seq.ts` 正式发号）。
2. 将对应的 5 个最小复现探针目录复制到 `docs/tests/2026-12-16_baseline_d493_d497_probes/`（保持独立可读且零断链）：
   - `b01_baseline_contract_rename/`（`D493`）
   - `b02_alias_head_drops_args/`（`D494`）
   - `b03_fn_type_impl_overlap/`（`D495`）
   - `b04_trait_contract_const_rename/`（`D496`）
   - `b05_signature_nullable_slice/`（`D497`）
   并在 `docs/ledger/compiler.md` 的 `D493`–`D497` 复现命令中将路径指向新的 `docs/tests/2026-12-16_baseline_d493_d497_probes/...`（避免指向尚未合入 `develop` 的旧探针路径导致断链），逐一跑一遍复现命令并将实测现象记录到任务日志。

### 2.3 修复 `library/std/math/mod.jn:24` 现网契约 Bug
1. 将 [`library/std/math/mod.jn`](../../library/std/math/mod.jn) 第 24 行 `ensures result >= a && result <= b` 修正为 `ensures result >= a && result >= b`（或按 `R05 §1` 契约免重复直接与 `mod.jni:13` 保持一致；注：全量删除 `std` 重复契约留给 `R1-2` 随 `Q2=2B` 统一清理，本单仅修正错误契约本身）。
2. 重跑 `node compiler/src/jenny.ts test library/std/math/mod.jni`（含 `--backend=c99`）确认全绿，涵盖 `a < b`、`a > b`、`a == b` 与负数边界。

### 2.4 在任务日志中核定两处小口径留档（供 `R1-2` 与 `R2a` 消费）
在 `docs/log/tasks/T-20261216-front-r0-ledger-stdmath.md` 中核查 `R15` 与 `R04`/`R05` 后写明明确执行口径（不改现行规范正文，规范切换留给 `R1-2`/`R2a`）：
1. **Q8 诊断码归属**：对外可见类型（声明于 `.jni`）的 `fn drop(own self)` 钩子或对外可见 Trait（含内建 Trait）的 `impl Trait for T` 仅写在 `.jn` 未在 `.jni` 声明时，统一报 **`E0115_PUB_ITEM_NOT_IN_BLUEPRINT`**（与无 `.jni` 导出共用同一“未在蓝图声明的对外项”口径，不新造码）。
2. **Q3 `.jni` 函数头 `mask [...]` 优先级**：`.jni` 函数头出现 `mask [...]`（含 `mask [Unsafe]`）时，在 `.jni` 解析/禁令阶段直接报 **`E0105_JNI_PARSE_ERROR`**，不与 `unsafe_boundary.ts` 的 `E0611` 双报（`.jn` 函数头写 `mask [Unsafe]` 保持报 `E0611` 不变）。

---

## 3. 不做什么（范围边界）

- **严禁修改** `compiler/src/**`、`docs/design/specs/**`、`runtime/**`、`formal/**`、`tools/**`、`docs/design/archive/**`；
- 不在本单修复 `D493`–`D497`（它们分别由 `R1-2` / `R2c` 和 `B-20261216-baseline-d494-d495-d496` 修复）；
- 不顺手删改 `library/std/` 其他模块的重复契约或类型重述（留给 `R1-2` 统一处理）。

---

## 4. 完成标准（实施方提交态实测）

1. `node compiler/src/jenny.ts test library/std/math/mod.jni` 与 `--backend=c99` 全部通过（含 `max_i64(9, 3) == 9`）；
2. `docs/tests/2026-12-16_baseline_d493_d497_probes/` 5 个探针均在当前 `develop` 上实测复现，现象与 `D493`–`D497` 台账一致；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿；
4. `node compiler/tools/docs_audit.ts` 退出码 `0`（0 失效链接）；
5. `node tools/preflight.ts --task T-20261216-front-r0-ledger-stdmath --base develop` 退出码 `0`；
6. 补全任务日志与本交接单末尾 `## 完成情况汇总`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施者**：`agy-code`（2026-12-16）
- **任务日志**：[`docs/log/tasks/T-20261216-front-r0-ledger-stdmath.md`](../log/tasks/T-20261216-front-r0-ledger-stdmath.md)
- **关键提交**：
  - `ef8dbc93c`：迁回 `D493`–`D497` 台账卡片与 5 个复现探针至 `docs/tests/2026-12-16_baseline_d493_d497_probes/`；修复 `library/std/math/mod.jn:24` `max_i64` 错误契约并在 `mod.jni` 补充 `a > b` / `a == b` / 负数双向断言（先红后绿，根本解决）。
  - `28c537ccc`：按用户决策 Q1（选 A）将 `x86_64` 宿主 `develop` 基线必红的 `compiler/tools/c99_diff.ts:3396` `G5:D491-const-recv-method` 纳入既有临时措施 **`T25`**（`alsoBits32Native: false` + `// TEMP(T25)`，绑定 `D488` 修复单退役），并同步追加 `docs/ledger/compiler.md` `T25` 表格状态列。
- **提交态实测结果（`28c537ccc`）**：
  - `std.math` 双后端测试：`jenny test library/std/math/mod.jni`（`jrt` 1/1 通过，`--backend=c99` 1/1 通过；修复前双后端均先红复现 `CONTRACT_VIOLATION`）；`G2:std.math` 双端差分 `2/2` 通过。
  - `D493`–`D497` 复现探针：`b01`–`b05` 在当前 `develop` 基线 5/5 实测复现，现象与台账一致。
  - Q8 与 Q3 口径留档：已在任务日志 §4 核定落盘（Q8 统一报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`；Q3 `.jni` 函数头 `mask [...]` 统一报 `E0105_JNI_PARSE_ERROR` 不与 `E0611` 双报）。
  - 主控 `node tools/orchestrator.ts verify`（提交 `28c537ccc`，耗时 `1338.8s`，已由主控入账）：`preflight` 通过、`impact_scan` 0 预期外差异、`patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13`（未改动 `compiler/src/`）、`formal_check` 跳过、`regress` **`52/52`**、`regress --catalog` **一致**。
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（0 失效链接）。

---

## 人工决策记录（Q1：R0 本单改动（std.math max_i64 契约修复、D493–D497 台账与 5 个复现探针迁回）已提交于 e）

- **选择：** A（授权在 R0 本单顺手将 G5:D491-const-recv-method 纳入临时措施 T25（或新领号登记临时措施），把 compiler/tools/c99_diff.ts:3395 的 alsoBits32Native 暂改为 false 并绑定 D488 退役，随后重跑 verify 完成本单）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-16 18:43:16 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r0-ledger-stdmath_Q1.md`

---

## 验收结论

- **结论：** 已验收
- **验收线与日期：** `claude-acceptance`，2026-12-16；验收对象 `b3d433416`
- **报告：** [`2026-12-16_front_r0_ledger_stdmath_acceptance.md`](../tests/2026-12-16_front_r0_ledger_stdmath_acceptance.md)
- **修法性质：** `max_i64` 契约修复为根本；`G5:D491` 纳入 `T25` 为临时措施（用户 Q1 选 A，随 `D488` 修复单退役）。
- **实测：** 留出探针 H01～H04 在待验树双后端全过，基线全部 `CONTRACT_VIOLATION`；撤回变异均按预期变红；`D493`–`D497` 五个探针在待验树与基线均复现；主控 `regress --full --fast` 52/52。
- **台账：** `D493`–`D497` 只迁回、仍开放；`T25` 仍在用。
- **后续留意：** 见报告“需留意事项（告知）”。
