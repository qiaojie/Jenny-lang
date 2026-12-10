# T-20261205-slice-c-3-single-pass-inst 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-07 00:20:27 +09:00
- 现象：验收线退回：D347 未关：context.ts 的 isForeignPlaceholder/hasForeignPlaceholder、operators.ts instantiateSig 内联的同名函数、synth.ts CallExpr 分支、check.ts leafCompat/BinaryExpr(ltEff/rtEff)/checkBinaryCompat peerCallTy，都按“名字不是当前作用域的类型形参或已知名”判断未定占位。调用方自身有同名类型形参 T 时，被调方的未定 T 会经比较对侧期望自绑定，undet 掩码被清零，于是放行。探针 c12 `fn g<T>(a: T) -> bool { return wrap(null) == null }` 零诊断，改名 K 的 c13 正确报 E0345；c14/c16 虽被拒，但给的是 E0339 等错误理由。修法：按设计卡 FC-5，改用 instantiateSig 返回的 undet 掩码（或真实 InferVar）标识未定槽，返回类型引用了未定形参即视为推不出，不得作比较对侧期望，也不得回传自绑定；去掉按名字判断的分支。补 c12 形态 spec_corpus 反例（一分支一文件），确认 c13/c15/c16 报 E0345、c07/c17/c19 合法对照不变。；补测试锁：check.ts checkRulesAt 的 IdentExpr 分支（“泛型函数 … 作值须进入 fn 类型位置”）和 FieldExpr modFnOf 分支，撤回后全量 spec_corpus 3120/3120 与 E9/E14/E23/E28/E31/E33/E34/E47 全绿，语句位 `gid` 被静默放行。补 spec_corpus 反例：语句位 `gid`、无标注绑定 `val g = gid`（须含 E0345）、`std.mem.replace` 语句位（a13，本单起新拒绝，在日志注明）；补正例：`val g: fn(mut i64, own i64) -> i64 = std.mem.replace` 实跑（a14）。补完后两刀撤回须精准变红。；FC-4 顺序级联：`null == id(null)` 右侧报 E0345 后，左侧 null 仍叠报 E0312（探针 c01 f1）。check.ts BinaryExpr 目前只在左侧先报错时为右侧免报 E0312。改为对侧是未定泛型调用时两侧对称免报，并补反例 `null == id(null)`（只报 1 条 E0345）。

