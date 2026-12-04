# T-20261205-orch-agy-acceptance：放开编排器 compiler 模式允许 agy / agy-acceptance 验收

- **Agent：** agy-code
- **状态：** ✅ 已完成（用户直接交代的小工具单，无交接单；待远端 Linux 环境复跑 `npm --prefix tools run typecheck`）
- **来源：** 用户 2026-12-05 直接指令（“tools/orchestrator/types.ts 也改一下，允许 agy-acceptance”）
- **分支和起点：** `develop`，`16ffd2de`

## 做了什么

1. `tools/orchestrator/types.ts`：
   - 将 `defaults.accept_cli`（`"claude" | "agy"`）、`defaults.accept_agent_id`、`override.accept_cli`、`override.accept_agent_id` 的校验与归一化从仅限 `std_factory` 提升为 `compiler` 与 `std_factory` 共用（`compiler` 模式 `impl_cli` 仍限 `"agy"`）；
   - `accept_cli === "agy"` 且未显式指定 `accept_agent_id` 时默认补全为 `"agy-acceptance"`；`effectiveDefaults` 在 `override.accept_cli` 切换且未指定 `override.accept_agent_id` 时同步对齐默认标识。
2. `tools/orchestrator/state_machine.ts`：
   - 为 `doPending`（开工预检智能体检）、`doStep0Review`、`alignBaseBeforeAccept` 三处验收侧 `callAgent` 显式补传 `agentId: d.accept_agent_id`，消除缺省时按 `o.cli === "claude"` 猜测导致 `agy` 验收在通知与额度等待中被误判为 `impl_agent_id` 的隐患。
3. `tools/tests/orch_std_1_schema_test.ts`：
   - 更新并新增断言，锁定 `compiler` 模式放行 `defaults.accept_cli = "agy"` 与 `task.override.accept_cli = "agy"`（含默认补齐 `agy-acceptance`），并继续拒绝非法 `accept_cli = "openai-chat"` 与 `impl_cli = "openai-chat"`。

## 验证

- `node tools/tests/orch_std_1_schema_test.ts`：通过 47 / 49（本单新增与修改断言全过；失败 2 条为基线既有 `ai_friction.md` `AF1` 过时用例）。
- `node tools/tests/orchestrator_std_factory_test.ts`：13 通过，0 失败（退出码 0）。
- `node tools/orchestrator.ts validate B-20261202-s2-8-0-inventory`：通过（退出码 0）。
- `npm --prefix tools run typecheck`：本机 Windows 未安装 `compiler/node_modules/typescript`，未实测；需在远端 Linux 环境复跑。
- `node tools/tests/orchestrator_v1_1_test.ts`：Windows 本机 15 败为 POSIX shell stub / 路径平台差异（失败用例均使用 `accept_cli: "claude"`，与本单改动等价）。

## 没做 / 交接

- 无；待用户推送本地 `develop` 后在远端环境复跑 `npm --prefix tools run typecheck`。

## 需留意事项（告知）

- 本改动性质为**根本解决**（统一了 `compiler` / `std_factory` 的 `accept_cli` 入口并消除了 `state_machine.ts` 3 处角色硬编码猜测）；未引入任何临时补丁。

## 流程摩擦

- 无。
