# T-20261205-spec-clean-4-registries-candidates 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-12-05 11:46:11 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` 退出码 0）与 §2.4/§3/§4.2（禁止改动 `library/builtin/*.jni` 与 `compiler/tools/spec_audit.ts` 且 R17 标记内表格须与 `backfillNext10Doc` 字节级一致）互相冲突，实测当前蓝图回填的 805 处旧卷引用在单文件模式下必报 D1 导致退出码 1，已保持工作区干净并提请 NEED_HUMAN 裁定口径。

## P2：范围变更

- 发现于：IMPLEMENTING，2026-12-05 11:46:11 +09:00
- 现象：开工核查发现交接单对 R17 的单文件零债门禁与不改 library/builtin/*.jni 字节级回填要求互斥（实：任务 T-20261205-spec-clean-4-registries-candidates 的交接单完成标准存在两项互斥约束，导致 R17（docs/design/specs/reference/17_builtins_registr

## P3：流程摩擦

- 发现于：IMPLEMENTING，2026-12-05 12:16:07 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】交接单 §4.1（要求 R17 通过 `spec_audit.ts --check-file --zero-debt` 退出码 0）与 §2.4/§3/§4.2（禁改 `library/builtin/*.jni` 与 `compiler/` 且 R17 须与 `backfillNext10Doc` 字节级一致）存在口径互斥，经提请 NEED_HUMAN 由用户拍板 Q1=A 明确并存期验真口径后完成。

