# T-20261208-orch-std-4-pilot-prep：起草 `Orch-Std-4` 标准库试水批（商业廉价模型 `2×2` 替代矩阵）并预注册模块可见性

- **Agent：** agy-design
- **状态：** ✅ 已完成
- **来源：** 用户会话交代，依据 [`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md) §4.1、[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §4.3 与 [`docs/plan/2026-12-01_std_modules_and_interfaces_plan.md`](../../plan/2026-12-01_std_modules_and_interfaces_plan.md) §3.2–§3.3
- **分支和起点：** `develop`，`e329c0a6`

## 做了什么

1. **包清单可见性预注册**：在 [`library/std/Tapestry.toml`](../../../library/std/Tapestry.toml) 预注册 `"std.cmp" = { vis = "pub" }` 与 `"std.math.int" = { vis = "pub" }`（不写 `path` 防未建 `.jni` 时报 `E0514`，同时命中 `package.ts` `modDeclPath` 键解析，保障验收期外部留出探针跨包 `import` 不撞 `E0504`）。
2. **起草两张试水交接单**：
   - [`docs/handoff/T-20261208-std-pilot-cmp.md`](../../handoff/T-20261208-std-pilot-cmp.md)（`library/std/cmp/mod`：`Reverse<T>` 5 项条件特征配对与 9 个比较/字典序原语）；
   - [`docs/handoff/T-20261208-std-pilot-math-int.md`](../../handoff/T-20261208-std-pilot-math-int.md)（`library/std/math/int`：19 个整数算术、四象限欧几里得除余、数论、无溢出下整中点、受检快速幂与 32/64 位兼容 2 的幂次函数）。
3. **落盘 `std_factory` 试水批配置与主视图**：新建 [`batch.json`](../../orchestrator/batches/B-20261208-orch-std-4-pilot/batch.json) 与 [`plan.md`](../../orchestrator/batches/B-20261208-orch-std-4-pilot/plan.md)，采用零额外密钥的商业廉价模型 `2×2` 矩阵（`claude/haiku-low` + `agy/gemini-4-carbon-low` × `full_skill`/`syntax_card`，设计线 `agy-design/gemini-4-neon-high`，验收线异构 `claude-acceptance/opus-high`），并按用户拍板设置 `confirm_blueprint: false`、`auto_merge_develop: false`。

## 提交

见 `git log --grep='^Task: T-20261208-orch-std-4-pilot-prep$'`。

## 验证

- `node compiler/src/jenny.ts check library/std/mod.jni --gc-policy=forbid`：退出码 `0`（0 错误，0 警告）；
- `node tools/std_test.ts library/std/math/mod --stage preflight` / `library/std/mem/mod --stage preflight`：退出码 `0`（PASS，378ms / 269ms）；
- `node tools/orchestrator.ts validate B-20261208-orch-std-4-pilot`：退出码 `0`（0 错误，0 预警）；
- `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 0 个）。

## 没做 / 交接

- 按要求未启动 `orchestrator.ts run`，待用户推送 `develop` 至 `origin/develop` 后在运行机开跑；两单跑至 `READY_TO_MERGE` 后先做试水评估再决定是否合入 `develop`。

## 需留意事项（告知）

- `"std.math.int"` 在试水期临时开放 `vis = "pub"` 供独立子模块验收留出探针直接导入；待后续 `Wave 1A` Batch `1A-1` 将 `library/std/math/mod.jni` 切换为门面重导出时再收紧回 `vis = "pkg"`。

## 流程摩擦

- 无。
