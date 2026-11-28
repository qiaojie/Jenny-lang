# T-20261128-next00-matrix-sync 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-11-28 16:37:49 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】tools/formal_check.ts sync 子命令未支持 --mode lean 参数，在仅装 Lean 未装 TLC 的执行机上写出 formal/vectors/f1_predicates.json（137937 字节）后会继续跑 formal/tla/export_traces.ts 并因缺 TLC 退出码 1；本单通过先用 sync 导出 Lean 向量再跑 formal_check.ts check --mode lean（X5 逐字节核验一致）绕过完成。

## P2：验收返工

- 发现于：ACCEPTING，2026-11-28 16:54:24 +09:00
- 现象：验收线退回：改写 next/08 E0327 判定：E0305 例外只限无约束泛型别名在 arena T / arena(mut) T 对象位代入视图或含视图字段的类型（如 AP<str>、AliasArena1<ViewS>），并写明 arena []T / arena(mut) []T 元素位代入（如 AS<str>、AS<ViewS>）仍报 E0327；去掉或改写泛型别名子类的“非视图”限定，与 next/00 §1.7.1 第 3 条第 3 款、P-33 §9.3 一致；改完运行 diag-sync，确认四个 *-check 零漂移。；补语料锁边界，一例一文件，只锁现行行为（基线与待验两侧实测都报 E0327）：type AS<T> = arena []T 配 AS<str> 期望 E0327；配 AS<ViewS>（struct ViewS { s: str }）期望 E0327；同步更新 regression_catalog.md 里 E16 的条数。；任务日志 §4 的 preflight 一行改为实测结论或删去，并在“需留意事项（告知）”中记下本次返工改动。

