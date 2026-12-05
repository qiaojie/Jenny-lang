# T-20261205-spec-clean-3-domains 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-12-05 16:07:25 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】交接单 §4.1 要求对全 17 章批量跑 --check-file --zero-debt，但未豁免同批第 1 单用户已拍板 Q1=A 的 R17（其 4 对自动回填标记内留有 805 条待第 4 单刷新 .jni 的旧卷引用）；本单对 R01–R16 逐章实跑 --zero-debt 全部 0 退出，对 R17 按 Q1=A 以 --check-file --json 复核确认 D2=D3=D3f=D5=0 且标记外 D1=0。

## P2：流程摩擦

- 发现于：IMPLEMENTING，2026-12-05 16:07:25 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】交接单 §4.3 写明 preflight --base origin/develop，而本批前序单均按授权合入本地 develop（1899a697）未推送远端（origin/develop 仍停在 20575544）；本单按提示词口径使用 --base develop 运行 preflight 并全部通过。

