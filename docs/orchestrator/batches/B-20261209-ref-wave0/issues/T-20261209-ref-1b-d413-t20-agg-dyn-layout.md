# T-20261209-ref-1b-d413-t20-agg-dyn-layout 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-10 02:57:33 +09:00
- 现象：验收线退回：在 compiler/tests/c99/p1a_lower_tests.ts（经 c99_abi_lower_tests T12 进入 E49）新增一项 assertDualPassInt 三端对拍用例：`fn total(xs: []dyn Show) -> i64` 遍历切片，把 `[2]dyn Show` 的 `arr[0..2]` 传进去，并断言 `sizeof<[]dyn Show>() == 16`（可直接借用留出探针 docs/tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/h06_slice_result.jn 的写法）。；在 /tmp 副本撤回 backend/lower/layout.ts `case "TypeSlice"` 里 `evalLayout(t.elem, this.ctx.query, tp, new Set(), true)` 的 `true`，确认新用例变红（C99 报 LAYOUT_UNRESOLVED），并把结果写进任务日志的撤回变异节。；在交接单末尾追加 `## 完成情况汇总（返工）`。

## P2：预检失败

- 发现于：PREFLIGHT，2026-12-10 03:07:10 +09:00
- 现象：        | `backend/c99/emit_gc.ts` | 0 | 0 | 1 | 0 | 6 | 0 | 0 | /         | `backend/c99/emit_modules.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | /         | `backend/c99/emit_pat.ts` | 0 | 0 | 0 | 0 | 3 | 0 | 0 | /         | `backend/c99/emit_stmt.ts` | 0 | 0 | 0 | 0 | 2 | 0 | 0 | /         | `backend/c99/index.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | /         | `backend/c99/types.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

