# T-20261211-s3-spin-1-platform-if-d166-d241 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-12 20:23:27 +09:00
- 现象：验收线退回：把 compiler/src/sema/target_config.ts 的 TargetOs 类型、SPIN_TARGET_OS_SET 和 parseTargetTriple 中 none/elf/eabi/wasm32-unknown 的映射目标从 "none" 改为规范的 "freestanding"（R19 §3、P-30 §3.2.1）；同步修改 jenny_cli.ts 的 --target-os 取值校验与帮助文案。；补回归：--target-os=freestanding 下 spin.target_os == "freestanding" 选中分支（正例）；spin.target_os == "none" 报 E0344（反例）；--target=riscv64-unknown-none-elf 推导出 freestanding；对 target_os/target_arch/target_endian/profile/gc_policy 的每个封闭值各做一次合法比较不报错的扫描。；spin_prune.ts：pruneStmt 的 WhileStmt 分支对 cond 调用 collectCondIsBindings，把绑定加入循环体局部集合；pruneBlock 遇到 AnnotatedStmt 时按内层 ValStmt/VarStmt 收集绑定。两种形态各补 1 条引用局部名报 E0344 的回归（参照留出探针 a03/a04），并纳入 M4 撤回变异。；更新任务日志与交接单汇总（实测数字、变异结果），重跑 regress --full。

