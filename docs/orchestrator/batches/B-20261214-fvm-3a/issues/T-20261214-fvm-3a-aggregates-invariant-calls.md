# T-20261214-fvm-3a-aggregates-invariant-calls 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：预检失败

- 发现于：PREFLIGHT，2026-12-14 03:39:49 +09:00
- 现象：        | `backend/lower/abi.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | /         | `backend/lower/cleanup.ts` | 6 | 2 | 0 | 0 | 4 | 3 | 0 | /         | `backend/lower/gc_guards.ts` | 7 | 3 | 0 | 0 | 5 | 0 | 1 | /         | `backend/lower/gc_roots.ts` | 6 | 2 | 2 | 0 | 5 | 0 | 0 | /         | `backend/lower/gc_typeinfo.ts` | 0 | 0 | 0 | 0 | 3 | 0 | 0 | /         | `backend/lower/index.ts` | 0 | 0 | 0 | 0 | 1 | 0 | 0 |

## P2：流程摩擦

- 发现于：IMPLEMENTING，2026-12-14 03:40:51 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】tools/preflight.ts 第 2 项三件套闭环核对 / 提示词仅要求在任务日志写“无需更新台账” / 交接单对 D474 仅声明“保留失败关闭防线、不提前放宽”被 extractNamedLedgerIds 误判为需更新台账，且 hasStructuredLedgerExemption 拒绝带自定义加粗前缀 `- **台账与提案更新说明**：无需更新台账（...）` 的行格式 / 改为独立结构化行 `- 台账闭环：无需更新台账：...` 后重跑 preflight 全部通过。

