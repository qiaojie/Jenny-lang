# `std` 清单补全验收报告 (2026-10-19)

> 计划：[`../plan/std_checklist_expansion_plan.md`](../../plan/archive/std_checklist_expansion_plan.md) · 日志：[`../log/2026-10-19_std_checklist_expansion_log.md`](../../log/2026-10-19_std_checklist_expansion_log.md)

## 实测（`node compiler/src/jenny.ts std-check`）
| 指标 | 补全前 | 补全后 |
| :--- | :---: | :---: |
| 子域数 | 10 | **21**（+11） |
| 模块数 | 30 | **59**（+29） |
| 计划 API 总数 | 558 | **1176**（+618） |
| 已实现 API（`.jn`） | 169 | 169（不变） |
| 整体完成度 | 30.29% | 14.37% |
| Stage 1 / 2 / 3 / 4 计划数 | 284 / 171 / 68 / 35 | **576 / 354 / 165 / 81** |

## 新增条目分布
| 子域 | 新增模块 | 新增 API |
| :--- | :--- | :---: |
| `prim` | `limits`, `cast`, `endian`, `scalar` | 69 |
| `spin` | `reflect`, `tokens`, `emit` | 50 |
| `math` | `int`, `float` | 46 |
| `slice` | `ops`, `sort`, `search` | 57 |
| `hash` | `hasher`, `fnv`, `siphash` | 54 |
| `rand` | `seeded`, `entropy` | 32 |
| `time` | `duration`, `instant`, `clock` | 45 |
| `fs` | `file`, `dir`, `meta` | 54 |
| `env` | `args`, `vars` | 30 |
| `process` | `command`, `exit` | 37 |
| `net` | `addr`, `tcp`, `udp` | 62 |
| `str`（扩充） | `chars`, `search`, `parse`, `cstr`（+ `fmt` 补 4 项） | 82 |
| **合计** | **29 个新增模块** | **618** |

`558 + 618 = 1176`，与 `std-check` 输出 100% 一致。

## 校验
- 21 个子域清单全部被 `std-check` 解析；
- 跨子域 `fn_key` 重复数：**0**；
- 根清单 [`library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md) 的分层索引与合计和 `std-check` 一致。

## 结论
Plan 层已覆盖本阶段计划范围；仍缺口见日志“本轮刻意未做”。下一步按 `Plan → .jni → .jn → Verify` 闭环推进，建议优先推进 Layer 0 的 `prim` 与 `core`。
