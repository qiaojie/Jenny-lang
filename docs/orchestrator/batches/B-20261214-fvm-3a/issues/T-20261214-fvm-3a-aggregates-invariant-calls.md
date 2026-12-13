# T-20261214-fvm-3a-aggregates-invariant-calls 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：预检失败

- 发现于：PREFLIGHT，2026-12-14 03:39:49 +09:00
- 现象：        | `backend/lower/abi.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | /         | `backend/lower/cleanup.ts` | 6 | 2 | 0 | 0 | 4 | 3 | 0 | /         | `backend/lower/gc_guards.ts` | 7 | 3 | 0 | 0 | 5 | 0 | 1 | /         | `backend/lower/gc_roots.ts` | 6 | 2 | 2 | 0 | 5 | 0 | 0 | /         | `backend/lower/gc_typeinfo.ts` | 0 | 0 | 0 | 0 | 3 | 0 | 0 | /         | `backend/lower/index.ts` | 0 | 0 | 0 | 0 | 1 | 0 | 0 |

