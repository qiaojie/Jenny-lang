# 任务日志：`T-20261211-v03-std-metaprog-master-plan`

- **日期**：2026-12-11
- **执行 Agent**：`agy-design`
- **任务来源**：用户当面拍板（将元编程三件套 `P-30`/`P-16`/`P-29b` 前移至 `v0.3`，并与 `library/std` 全量实施协同排期）
- **关联交接**：[`docs/handoff/T-20261211-v03-std-metaprog-master-plan.md`](../../handoff/T-20261211-v03-std-metaprog-master-plan.md)

## 1. 交付摘要

1. **新建并定稿 `v0.3` 统一调度总计划**：[`docs/plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)，按用户拍板的 A1/A2/A3 锁定：
   - 编译器轨先起跑 `FFI-1` → `P39-1`，错峰推进 `P-30` 基线校准与 `S3-Spin-1`～`3`，Wave 0/1 同步定稿评审 `P-06 v2`/`P-23b`/`P-16 v2`/`P-29b`，Wave 2B 汇合 `S3-Spin-4`（新建 `R19`）+ `P-16 v2` + `P-29b` + `P-23b`/`P39-2` + `P-06 v2`，Wave 3 完成 `FFI-2`～`4`（`C02 → R18` + `BG7` 同步 PAL）；
   - 标准库轨 17 模块分四批：**S0 样板间**（`std.mem` + `std.slice`）→ **S1 `const fn` 批**（`cmp`/`math`/`hash`/`rand`/`Duration`/`codec`）→ **S2 容器/文本/反射试金石**（`collections`/`fmt`/`str`/`path` + **`std.json`**）→ **S3 Layer 3 宿主库**（`io`/`fs`/`net`/`env`/`process`/`time` 时钟）；
   - 明确 4 条热点文件防撞车道与 Skill 阶段刷新节点。
2. **归档已收官的旧清障计划**：经 `node compiler/tools/docs_links.ts --move` 将已 6/6 收官的 `docs/plan/2026-12-08_std_foundation_remediation_plan.md` 归档至 [`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`](../../plan/archive/2026-12-08_std_foundation_remediation_plan.md)（自动重写 33 处引用）。
3. **同批刷新全部关联索引与路线文档**：
   - [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md)：将 `P-30`/`P-16`/`P-29b` 前移至 `v0.3 M0.3.1`（现 8 份），更新 Mermaid 依赖图与三梯队节奏；
   - [`docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`](../../plan/2026-12-01_std_modules_and_interfaces_plan.md)：升级至 `v5`，同步四批分波、`const fn` 契约与 `std.json` 试金石；
   - [`docs/plan/next_full_implementation_plan.md`](../../plan/next_full_implementation_plan.md)、[`docs/plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../../plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)、[`docs/roadmap/roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md)、[`docs/plan/todo.md`](../../plan/todo.md) 与 [`MEMORY.md`](../../../MEMORY.md) §1。

## 2. 实测验证

- `node compiler/tools/docs_audit.ts`：退出码 `0`（`AGENTS.md` 5.7 KB、`MEMORY.md` 19.8 KB、`MEMORY.md §1` 5.2 KB、276 份核心文档 0 失效链接、待归档计划无）；
- `node compiler/tools/spec_audit.ts`：退出码 `0`（`D1=0`、`D2=0`）；
- `docs/design/archive/` 只读归档目录：0 改动。
