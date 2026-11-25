# T-20261126-d267-d268-closure-prop-assert 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-11-26 02:17:39 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】docs/handoff/T-20261126-d267-d268-closure-prop-assert.md §2 第 2 条要求仅在测试区识别内建 assert，与同单完成标准 #4（regress 全绿）及 #5（impact_scan 新增拒绝 0）直接冲突——实测仓库现有 267 个 spec_corpus .jn、5 个 sema/fixtures .jn 及 5 套 TS 测试/工具在普通 .jn 函数内调用裸 assert(c)；因不能悄悄缩小方案，按编排规则以 NEED_HUMAN 停单请用户裁定。

## P2：范围变更

- 发现于：IMPLEMENTING，2026-11-26 02:17:39 +09:00
- 现象：D267 已定位单行根本修法，但 D268“仅测试区识别内建 assert”要求与现有 272 个 .jn 语料/测试文：交接单 §2 第 2 条要求将“测试区内建 assert”的单一判定收紧为“只有在测试区（BlueprintTestBlock / BlueprintAssert）、且名字没有决议到任何用户声明时才是内建”，但同时要求完成标准 #4（全量 

## P3：流程摩擦

- 发现于：IMPLEMENTING，2026-11-26 02:35:23 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】docs/handoff/T-20261126-d267-d268-closure-prop-assert.md §2 第 2 条要求仅在测试区识别内建 assert，与同单完成标准 #4（regress 全绿）及 #5（impact_scan 新增拒绝 0）冲突（仓库现有 272 个 .jn 测试文件与 5 套 TS 测试/工具在普通 .jn 函数内调用裸 assert）；经 NEED_HUMAN 呈报后按用户决策 Q1 选 A 落地并登记 D269。

