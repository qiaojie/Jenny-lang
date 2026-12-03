# T-20261202-builtin-prep-3 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-03 14:36:23 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准第 5 条要求跑 `preflight --base origin/develop`，但编排提示词写的对照基准和 acceptance_sop §2.3 用的都是 `--base develop`，口径不一致；核对线未改动，交实施方按编排器实际基准执行。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-03 16:11:46 +09:00
- 现象：验收线退回：在 compiler/tests/spec_corpus/E0202/ 补反例锁 retEf：单模块包装 fn first(r: []Vec<i64>) -> []i64 { return r[0].as_slice() }，调用方 val ev = first(r) 存活期经同源别名切片 s[0] = own e 或 wipe(mut s) 报 E0202（参照留出 H04/H05）；另补一条跨模块（模块限定 a.first_view(r) 或成员导入）多文件包语料，同样报 E0202（参照 H40/H41）。；在 E0202/ 补反例锁 destsEf：fn put(r: []Vec<i64>, mut h: H) { h.e = r[0].as_slice() } 后经同源别名切片覆写元素报 E0202（参照留出 H19）。；补正例锁本单顺带纠正的返回合法性：从只读切片形参返回 r[0].as_slice() 及其调用零诊断并实跑断言值（基线误报 E0207，防回退）。；在导出副本重做两刀撤回变异：撤回 recordFlowImplEdge 写 retEf、撤回写 destsEf，各自必须让上面新增用例变红，把输出行记入任务日志。；任务日志 FC-4 回填与 D335 状态轨迹中“跨函数”覆盖的说法按实补正（台账只追加更正子项，不改既有轨迹），并同步 regression_catalog.md。

