# T-20261201-s2-6-1-neutral-layer 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-01 01:14:21 +09:00
- 现象：验收线退回：compiler/tools/lower_import_guard.ts 的 normalizeTarget：先把说明符解析成绝对路径（相对路径按导入方文件位置解析，绝对路径直接用，file: URL 先 fileURLToPath），再对 compiler 根取相对 POSIX 路径；使 ../../../../compiler/src/verify/x.ts、<compiler>/src/verify/x.ts、file://<compiler>/src/verify/x.ts 都规范化为 src/verify/x.ts。；失败关闭兜底：规范化后仍在 compiler 根外的相对或绝对路径（node:* 与裸包名除外），在六类受管文件中一律报违规（现有受管文件实测没有越出根的导入）。；--self-test 补 H04（越根折回）、H05（绝对路径）、H06（file:// URL）三格违规正例，至少覆盖规则 6 backend/js。；重跑 --self-test、node tools/regress.ts --only E43、npm --prefix tools run typecheck、compiler tsc、preflight，以及验收探针 docs/design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh（H04–H06 必须变红、漏报格数为 0），并在任务日志补记实测输出与修法性质。

