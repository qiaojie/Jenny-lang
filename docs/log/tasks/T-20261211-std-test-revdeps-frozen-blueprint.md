# 任务日志：`T-20261211-std-test-revdeps-frozen-blueprint`

- **日期**：2026-12-11
- **执行 Agent**：`agy-code`
- **任务来源**：用户指令（修复 `B-20261211-s0-slice` 首单 `ops.jn` 触发的 `C4` 反向依赖假阳性阻塞）
- **修复性质**：**根本修复**（零临时补丁）

## 1. 根因与修法

- **根因**：多子模块标准库域（如 `std.slice.{ops,search,sort,mod}`）先整域冻结全套 `.jni` 再自底向上逐单 `frozen_jni` 盲写 `.jn`。[`tools/std_test/revdeps.ts`](../../../tools/std_test/revdeps.ts) 在执行 C4 反向依赖联调时，完成第 1 步静态检查后无条件把下游 `.jni` 送进 `jrt` 跑 `jenny_test`，导致尚未生成配对 `.jn` 的冻结蓝图门面（`library/std/slice/mod.jni`，`isBlueprint === true`）报 `unrunnable: 外部蓝图方法 [].contains 没有实现体`。
- **修法**：
  1. [`tools/std_test/revdeps.ts`](../../../tools/std_test/revdeps.ts)：第 1 步全量静态检查（`frontendRun --gc-policy=forbid`）始终执行、绝不放宽；第 2 步 `jrt` 运行联调前，若 `mod.isBlueprint` 为真或 `reachableModules(pkg)` 中同包可达依赖仍含 `isBlueprint === true` 的未落盘蓝图，则跳过尚不可执行的 `jrt` 测试并放行；一旦全部 `.jn` 落齐即自动恢复完整双阶段联调。
  2. [`tools/tests/std_test_test.ts`](../../../tools/tests/std_test_test.ts)：新增 `2k2` 三段锁（未落盘冻结蓝图下游静态通过→放行；静态破坏→C4 必拦；补齐 `.jn` 后运行期破坏→自动恢复运行联调并必拦）。

## 2. 实测验证

- `node tools/tests/std_test_test.ts`（Windows 本机）：通过 42/43（`2j`、`2k`、`2k2`、`6a`、`6b`、`9b` 全绿；唯一失败项为与 C4 无关的既有 Windows 32 位 `4c` 夹具 `C6(32-bit)` 静态类型不匹配，`C4: skipped`）。
- `node compiler/tools/docs_audit.ts`：待补/见提交前检查。
