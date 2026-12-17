# 短版任务交接单：`T-20261218-regress-p0-perf-c99-cache`（回归提速 P0：`HEAVY_RANK`、增量 `tsc`、`--fail-fast` 与 C99 内容寻址二进制缓存）

- **任务 ID**：`T-20261218-regress-p0-perf-c99-cache`
- **来自 / 交给**：用户当面派单 → `agy-code`（实施与实测）
- **类型**：工具链与测试效率优化（零语言语义变更）
- **目标**：
  1. 修复 `compiler/tools/regress_schedule.ts` `HEAVY_RANK` 漏登 `E49`/`E48` 导致的 2 核尾部单核空转；
  2. `compiler/tools/regress.ts` `E19` 默认开启 `tsc --incremental`（缓存落 `.jenny-cache/tsc.tsbuildinfo`，`JENNY_NO_TSC_CACHE=1` 可绕过）；
  3. `compiler/tools/regress.ts` 新增 `--fail-fast`（任一项失败即终止并发池剩余子进程组并退出 1；全绿输出与默认完全一致）并接入 `tools/orchestrator/gates.ts`；
  4. `compiler/src/backend/c99/driver.ts` 实现内容寻址二进制编译缓存（`buildC99Binary`）与 compile-only 校验缓存（`checkC99CompileOnly`），含 `#line` 临时目录前缀归一化、原子落盘、`copyFileSync` 隔离保护、`JENNY_NO_C99_BIN_CACHE=1` 绕过开关，零模块级可变状态（`E37` 安全）；
  5. `compiler/tests/c99/test_cache.ts` 统一 `E49` 全部 15 个子套件与 `E50`（`c99_diff.ts`）共享持久化缓存目录 `.jenny-cache/c99_shared`。

## 完成情况汇总

- **状态**：自检通过（实测数据见 [`docs/log/tasks/T-20261218-regress-p0-perf-c99-cache.md`](../log/tasks/T-20261218-regress-p0-perf-c99-cache.md)），待用户确认与独立验收。
- **核心实测结果（2 核 / 3.8 GiB Linux，并发 2）**：
  - `E19`（`tsc`）：冷跑 `68.6s` → 增量热跑 **`8.0s`**（-88%，-60.6s）；
  - `E49`（`c99_abi_lower_tests` 24/24）：原基线 `443.2s` → 共享 `rt` 冷跑 `341.8s` → 热跑 **`168.2s`**（-62%，-275.0s）；
  - `E50`（`c99_diff` Clang+GCC 89/89+4）：原基线 `307.3s` → 共享 `rt` 冷跑 `210.3s` → 热跑 **`112.4s`**（-63%，-194.9s）；
  - `E37`（9/9）、`E43`（0 违规）、`tools/tests/regress_efficiency_test.ts --fast`（50/50 含 8 条新增 P0 断言）全部通过。
