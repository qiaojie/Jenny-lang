# 批次 `B-20261211-std-bugfix-1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261211-std-bugfix-1-slice-str-contract-cli | 标准库清障包 1：根治 D429（jrt 数组切片扩展 Trait）、D351（str 扩展 Trait）、D443（C99 契约串挂）、D446（单文件 import std 误报 E0513）与 D449（run --all 枚举依赖测试辅助） | — | agy-code → claude-acceptance | 实施中 | 待验收 | 独立验收与对齐基准（进度 5/7） | orch/T-20261211-std-bugfix-1-slice-str-contract-cli | [交接单](../../../handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md) · [流水](runs/T-20261211-std-bugfix-1-slice-str-contract-cli.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261211-std-bugfix-1-slice-str-contract-cli | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单验收标准第 1 条要求跑 node compiler/tools/regress.ts --full  | 低 | 已处理 | [issues/T-20261211-std-bugfix-1-slice-str-contract-cli.md](issues/T-20261211-std-bugfix-1-slice-str-contract-cli.md) | — |
| P02 | T-20261211-std-bugfix-1-slice-str-contract-cli | 【流程摩擦·agy-code·第 0 步：写设计卡】本批次 docs/orchestrator/batches/B-20261211-std-bugfix-1/ | 低 | 已处理 | [issues/T-20261211-std-bugfix-1-slice-str-contract-cli.md](issues/T-20261211-std-bugfix-1-slice-str-contract-cli.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：标准库批次 S0（`std.mem` + `std.slice`）全英文蓝图已冻结（`f062e498`）。盘点现行台账后，筛选出 5 个直接阻塞 S0 `std.slice` 与所有 `import std.*` 用户的 P0 缺陷，聚为一单集中根治：
  1. **`D429`**（`backend/js/gen.ts` + `runtime/jrt.ts`）：定长数组 `[N]T` 挂载元素类型字典 `dicts`，修复 `[N]T.as_slice()` / `.as_mut_slice()` 调用泛型/具体扩展 Trait 报 `未定义的方法`；
  2. **`D351`**（`runtime/jrt.ts`）：`recvNode` 将裸 JS `string` 归为 `str`，修复字面量初值 `str` 调扩展 Trait 失败；
  3. **`D443`**（`backend/c99/context.ts` + `emit_stmt.ts`）：彻底删除 C99 蓝图契约按裸函数名回退查找，根治跨模块同名函数串挂 `std.*` 契约；
  4. **`D446`**（`module/package.ts` + 孤儿规则）：修复无清单单文件 `import std.*` 后自声明 `struct` 固有 `impl` 被误报 `E0513`；
  5. **`D449`**（`jenny_cli.ts`）：限定 `jenny run --all`（js/c99 两路）仅枚举入口文件自身的顶层非泛型自由函数，排除依赖模块 `.jni` `jenny_test` 辅助函数。
- **防撞与衔接**：本单不修改 `library/builtin/*.jni`、现行规范卷或 `library/std/`，与 `B-20261211-ffi-1` 车道 A/B 隔离；建议先于 `B-20261211-s0-slice` 跑完并合入本地 `develop`。
- **开跑前置**：推送 `develop` 后运行 `node tools/orchestrator.ts run B-20261211-std-bugfix-1`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-11 03:26:11 +09:00）

- **做了什么**：第 0 步设计卡和全仓排查已经完成，五项阻塞标准库的缺陷都已在当前基线上复现并找到真正根因：除了定位到数组切片、蓝图契约串挂、单文件孤儿误报和全量运行枚举范围外，还查实字符串字面量在参考运行时里其实被当成了 String、而非裸字符串，因此改为统一按 str / String / literal 三态边界转换，彻底对齐检查器和原生后端。同时顺带查出栈动态分配切片和字符串字节切片也有同样的缺字典问题，改动极小、已作为连带修复纳入本单；而 Arena 切片因涉及独立运行时模块，已按规范登记为新缺陷 D450 留作另案。整体无规范争议、无需停单裁定，可进入独立核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m20s · 测试耗时 0s · Token 476.9k（in 386.5k / out 90.4k / think 57.3k / cache 16.17M） · 1 轮
- **相关产出**：提交 `e63cc8d5` · [docs/log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md](../../../log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-11 03:28:41 +09:00）

- **做了什么**：这一步只读审查了实施方给 5 个缺陷写的修复方案。方案找准了根因，还比交接单多挖出几处同源问题：mono.ts 里有第 3 处按裸名查契约的地方，字符串问题的真正原因是运行时没区分 literal、str、String 三种类型，竞技场切片缺字典的问题已另登记为 D450，这些处理都对。不过有几个细节必须在编码时补上，所以给“通过附条件”：契约查找的新键格式要让 JS 和 C99 两个后端一致，不能只改一边；孤儿规则的修法不能在查不到属主时悄悄放行；字符串三态还要补泛型场景的探针。整体方向正确，不需要退回重写，可以直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m22s · 测试耗时 0s · Token 1.18M（in 38 / out 14.6k / think 7.8k / cache 1.09M） · $1.15 · 20 轮
- **相关产出**：提交 `921199a2` · [docs/handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md](../../../handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md)

#### 步骤 3：编码与自检（2026-12-11 04:47:43 +09:00）

- **做了什么**：本次把标准库清障包 1 的 5 个阻塞缺陷（定长数组派生切片调扩展 Trait、字符串三态分派、双后端蓝图契约同名串挂、无清单单文件导入 std 误报孤儿 impl、run --all 枚举依赖与测试辅助函数）全部按根因修通，零临时补丁，并补齐了 13 组双后端回归用例。另外顺手修了同源文件里 new stack、as_bytes、to_le_bytes/to_be_bytes 的切片元素字典透传，以及基线 f062e498b 扩充 std.mem 测试数导致的两处既有硬编码计数断言漂移；arena 切片问题则登记为 D450 留作另案。提交态下主控 verify（回归 50/50、catalog 一致、impact_scan 零意外、补丁指标零新增）、跨序 cross-check（3238×5+16 差异 0）、3000 轮新种子 fuzz（0 健全性缺陷）和 8 项撤回变异均全部通过，现交付独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 45m15s · 测试耗时 33m42s · Token 937.3k（in 799.8k / out 137.4k / think 42.3k / cache 34.86M） · 2 轮
- **相关产出**：提交 `9e37c0f5` · [docs/log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md](../../../log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md) · [docs/handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md](../../../handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-11 04:48:04 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 a84abc62 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261211-std-bugfix-1-slice-str-contract-cli。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 13s
- **相关产出**：提交 `5cbdc18e`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261211-std-bugfix-1-slice-str-contract-cli · 标准库清障包 1：根治 D429（jrt 数组切片扩展 Trait）、D351（str 扩展 Trait）、D443（C99 契约串挂）、D446（单文件 import std 误报 E0513）与 D449（run --all 枚举依赖测试辅助）

- **结论**：进行中（当前阶段：独立验收与对齐基准）。
- **总耗时拆解**：总 1h37m（Agent 1h3m + 测试 33m55s）
- **累计 Token 与费用**：agy 1.41M · claude 1.18M ($1.15)
- **详细文档**：[任务日志](../../../log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md) · [交接单](../../../handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md) · [详细流水](runs/T-20261211-std-bugfix-1-slice-str-contract-cli.md)
- **需你留意的任务事项（共 5 项）**：
  - 新登记台账 D450：arena []T / arena(mut) []T 视图缺失元素字典涉及 arena_rt.ts 与 ArenaPtrV 结构，按 SOP §4.3 另案登记不扩本单范围。
  - D429 顺手连带根治三处同源极小触点：new stack allocStack、str/String.as_bytes() 与标量 to_le_bytes/to_be_bytes 均已透传元素字典。
  - D443 采用第 0 步核对方案 (a)：JS 后端 gen.ts、单态化 lower/mono.ts 与 C99 后端全部对齐 sema/type_subst.ts 唯一中立入口 blueprintContractKey / lookupFnBlueprintDecl（退役 lookupMethodBlueprintDecl）。
  - 顺手同步基线提交 f062e498b 扩充 library/std/mem/mod.jni 测试数（1→3 项）导致的两处既有硬编码断言漂移（p1b_codegen_tests.ts:869 与 exec_tests.ts:9504），恢复 E20/E49 全绿。
  - 本单触及敏感入口 jenny_cli.ts（E16X_FULL_TRIGGERS），实施期已实跑 spec_corpus --cross-check（3238×5 遍 + CLI 16 条差异 0），建议验收线同步复核 regress --full。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单验收标准第 1 条要求跑 node compiler/tools/regress.ts --full --with-cli，但 regress.ts 已于 2026-12-06 退役 --with-cli 并直接报错退出；设计卡已按现行 regress.ts --full 规划并在任务日志“流程摩擦”单列。
  - 【流程摩擦·agy-code·第 0 步：写设计卡】本批次 docs/orchestrator/batches/B-20261211-std-bugfix-1/fuzz_seeds.json 初始结构为 {batch_id, seed_range, entries: []}，与提示词 4b 及 tools/orchestrator/store.ts 要求的 {schema_version: 1, allocations: [...]} 不一致；当前表为空，实施阶段写回种子 331177000 时将按 store.ts 规范格式落盘。
<!-- ORCH:END:human_summary -->
