# `v0.2` 发布前历史验收探针只读归档（`v0.2-acceptance-probes`）

- **归档日期**：2026-12-14
- **归档原因**：`v0.2.0`（`66097ee3`）已正式发布且进入 `v0.3` 阶段；原 `docs/tests/` 下 `2026-11`～`2026-12-07` 的历史验收留出探针目录累计达 182 个（4,085 个 `.jn`/`.jni` 文件），拖慢全仓 `impact_scan` 近半耗时。按 [`archive_sop.md`](../../rules/archive_sop.md) §6 迁入只读证据存档，`impact_scan` 自动跳过 `docs/design/archive/`，保留全部历史验收证据可查且外部验收报告链接零断链。
- **归档范围**：`docs/tests/` 下早于 `2026-12-08` 且不被任何常驻工具/测试直接读取的 **182 个** 历史验收探针目录（共 **4,085 个** `.jn`/`.jni` 文件）。
- **刻意保留在 `docs/tests/` 原位的 10 个活跃引用目录**（避免破坏 `E20` / `fuzz --gc-fault` / `orch_verify_and_cache_test.ts`）：
  - `2026-11-14_s2_2_2_batch2_probes`（`tools/tests/orch_verify_and_cache_test.ts` 分片实测夹具）
  - `2026-11-27_g41_literal_natural_type_acceptance_probes`（`compiler/tests/runtime/exec_tests.ts` `E20`）
  - `2026-11-27_jrt_slot_family_tags_acceptance_probes`（`compiler/tests/runtime/exec_tests.ts` `E20`）
  - `2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes`（`compiler/tools/fuzz.ts` `WAVE2_GC_FAULT_PROBE_DIRS`）
  - `2026-11-28_s2_5_gc_ka_kb_guards_probes`（同上）
  - `2026-12-01_s2_6_2b_jrt_audit_probes`（同上）
  - `2026-12-01_s2_6_3_gen_integration_probes`（同上）
  - `2026-12-01_s2_7_1_fallback_trace_probes`（同上）
  - `2026-12-01_s2_7_2_domain_end_probes`（同上）
  - `2026-12-02_d332_release_abort_probes`（同上）
- **只读约束**：本目录一经入库即为只读证据存档，不作现行规范或代码回归依据，严禁修改、删除或追加文件。
