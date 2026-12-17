# 任务日志：`T-20261218-regress-p0-perf-c99-cache`

> **短版交接单**：[`docs/handoff/T-20261218-regress-p0-perf-c99-cache.md`](../../handoff/T-20261218-regress-p0-perf-c99-cache.md)
> **日期**：2026-12-18

## 1. 修复与优化清单（全部为根本解决，零临时措施）

| 项 | 触点文件 | 修法性质 | 说明 |
| :--- | :--- | :---: | :--- |
| P0-1 | `compiler/tools/regress_schedule.ts` | 根本 | `HEAVY_RANK` 补登 `E49: 1`、`E48: 9` 并按最新实测重排，消除 443s 单核长尾 |
| P0-2 | `compiler/tools/regress.ts` | 根本 | `E19` 开启 `tsc --incremental --tsBuildInfoFile .jenny-cache/tsc.tsbuildinfo`（支持 `JENNY_NO_TSC_CACHE=1` 关闭） |
| P0-3 | `compiler/tools/regress.ts`、`tools/orchestrator/gates.ts` | 根本 | 新增 `--fail-fast`（并发池任一项失败即终止活跃子进程组、快速返回退出码 1；全绿输出与默认完全一致），接入编排器 `verify`/`PREFLIGHT` |
| P0-4 | `compiler/src/backend/c99/{driver,types}.ts`、`compiler/tests/c99/test_cache.ts`、`compiler/tests/c99/*.ts`（15 文件）、`compiler/tools/c99_diff.ts` | 根本 | `buildC99Binary` 与 `checkC99CompileOnly` 落地内容寻址二进制/校验缓存（SHA-256 覆盖 `rt.cacheHash` + `cc` + `cflags` + `linkFlags` + `jenny_build_cfg.h` + `#line` 临时目录归一化后的全部 `.h`/`.c`，原子落盘、`copyFileSync` 隔离、支持 `JENNY_NO_C99_BIN_CACHE=1` 绕过、零模块级可变状态）；`E49` 全部 15 子套件与 `E50` 共用 `.jenny-cache/c99_shared` |
| 单测 | `tools/tests/regress_efficiency_test.ts` | 根本 | 新增 `[6]` 组 8 条断言覆盖 `HEAVY_RANK`、`--fail-fast`、`#line` 归一化、缓存命中/1字节失效/删输出隔离/环境变量绕过，并补 `--fast` 跳过 30m 长跑子项 |

## 2. 实测数据（2 核 / 3.8 GiB Linux，并发 2）

| 验证项 | 优化前基线（`regress_timings.log` @ `36606792`） | 优化后冷跑 | 优化后热跑 | 结果 |
| :--- | :---: | :---: | :---: | :---: |
| `E19` 类型检查（`tsc`） | 66.7s | 68.6s | **8.0s** | ✅ `tsc 0 错误`（-88%） |
| `E37` 模块级状态登记守卫 | 37.5s | 44.3s | — | ✅ 9/9 一致（0 新增状态） |
| `E43` 导入方向守卫 | 5.7s | 6.8s | — | ✅ 0 违规（47/47） |
| `E49` `c99_abi_lower_tests`（24/24） | 443.2s | 341.8s | **168.2s** | ✅ 24/24 通过（-62%） |
| `E50` `c99_diff`（Clang+GCC） | 307.3s | 210.3s | **112.4s** | ✅ 89+4 通过（-63%） |
| `tools/tests/regress_efficiency_test.ts --fast` | — | 19s | — | ✅ 50/50 通过 |
| 缓存目录体积 `.jenny-cache/c99_shared` | — | — | **414 MB** | 位于 `.gitignore` |

三项重头（`E19` + `E49` + `E50`）合计 CPU 耗时由 **817.2s（13.6m）** 降至热跑 **288.6s（4.8m）**，净省 **528.6 CPU·s（-65%）**；叠加 `HEAVY_RANK` 消除尾部单核空转与 `--fail-fast` 出错早停，日常开发与编排器反馈效率显著提升。
