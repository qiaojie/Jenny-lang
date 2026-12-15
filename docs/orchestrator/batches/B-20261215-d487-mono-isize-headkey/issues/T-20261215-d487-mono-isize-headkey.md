# T-20261215-d487-mono-isize-headkey 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：范围变更

- 发现于：IMPLEMENTING，2026-12-16 00:07:17 +09:00
- 现象：开工实测发现 jrt.ts 方法分派与 decl_check/call_sig.ts 静态关联函数存在与 D487 同根：交接单 T-20261215-d487-mono-isize-headkey 将本单代码改动范围限定为 compiler/src/sema/type_subst.ts（implTargetHeadKey）与 compiler/src/bac

