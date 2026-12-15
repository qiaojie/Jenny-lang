# T-20261215-d487-mono-isize-headkey 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：范围变更

- 发现于：IMPLEMENTING，2026-12-16 00:07:17 +09:00
- 现象：开工实测发现 jrt.ts 方法分派与 decl_check/call_sig.ts 静态关联函数存在与 D487 同根：交接单 T-20261215-d487-mono-isize-headkey 将本单代码改动范围限定为 compiler/src/sema/type_subst.ts（implTargetHeadKey）与 compiler/src/bac

## P2：预检失败

- 发现于：PREFLIGHT，2026-12-16 00:36:42 +09:00
- 现象：regress 未全绿（退出码 1）： / | E5 | 文法自检 | ✅ | 0.7s | 17 个自检用例全部通过。 | / | E6 | 词法 | ✅ | 0.0s | 36 个自检用例全部通过。 | / | E7 | 命名基线 | ✅ | 0.1s | 7 个自检用例全部通过。 | / | E8 | 解析 | ✅ | 0.7s | 39 个自检用例全部通过。 | / | E9 | 语义 | ✅ | 16.5s | ok [const_fn] 8 - 8. 系统性 const { f(...) } == f(...) 等价差分守卫（自动扫描 E0355-P* 正例语料与 const_fn_tests，含嵌套 fill 数组/复合赋值/.pN/OwnExpr，64/32 位 jrt） |

## P3：流程摩擦

- 发现于：IMPLEMENTING，2026-12-16 00:46:04 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】编排提示词与 tools/lib/neutral_paths.ts 口径不一致：提示词要求在 verify 通过后“仅提交文档改动（含台账更新），PREFLIGHT 将秒级复用本次实测结果”，但 neutral_paths.ts L34 将 docs/ledger/ 划为非回归中性路径导致 verify 缓存失效并触发重跑全量 regress；已在含台账提交的 d581e22a 上重跑 verify 通过（52/52），随后仅提交回归中性的任务日志与交接汇总绕过。

