# T-20261210-std-found-2a-generics-invariant 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-10 13:30:03 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §4.2 #3 建议用 rg / grep 检索，但当前 Linux 环境未安装 rg（command not found），已改用 grep -rn 并在设计卡统一记录同口径命令。

## P2：规范裁定

- 发现于：STEP0_IMPL，2026-12-10 13:30:03 +09:00
- 现象：完成 Std-Found-2a 第 0 步设计卡（8 项根因、全仓触点矩阵、14 条 FC 防线与零变化 impact-：本单交接单第 2 项（D416）要求“同步确保 jenny run <entry.jni> 在 jrt 侧仅收集入口模块自身的 BlueprintTestBlock，不混跑被导入依赖包的测试块”（源自 2026-12-08 标准库差距报告，

## P3：流程摩擦

- 发现于：ACCEPTING，2026-12-10 17:02:48 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 维度 1 要求执行类正例断言可区分对错的计算值，但 jenny run --fn（含 --json）只输出 pass / fault、不输出返回值；验收线只能自写进程内对拍脚本 dual.ts（check→jrt 取返回值→C99 取 stdout）绕路，已随探针入库供复用

## P4：验收返工

- 发现于：ACCEPTING，2026-12-10 17:02:48 +09:00
- 现象：验收线退回：compiler/src/backend/c99/emit_stmt.ts#emitMonoFnDef：bpDeclForInv 不再回退裸名 ctx.blueprintContracts.get(inst.decl.name)，实例方法只按 `${ownerKey}.${name}` 取蓝图声明，与 jrt gen.ts（this.contracts.get(`${owner}.${d.name}`)）同口径，最好收进中立层两端共用；在 compiler/tests/c99/std_found_2a_tests.ts 补常驻双端回归，形态同探针 docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/pkg5_d418_c99_private_method_regression（另一模块 .jni 有带契约的 pub fn shift，入口带 invariant 的结构体私有方法 shift 中途破坏不变式、pub fn 收尾恢复），断言 jrt 与 C99 都返回 -9496；为 Q1=A 补包内非入口模块的双端条数断言，形态同探针 pkg6_d416_entry_only 的 `jenny test sub/mod.jni`（两端都只跑该模块自己的 1 条），锁住 entryFilePathsOf 与 check_file.ts entryBlueprintFiles 的等价性；能让一处直接由另一处派生更好，不强制；在交接单末尾追加 `## 完成情况汇总（返工）`，任务日志补返工记录和提交态实测数字，D418 台账卡片状态轨迹末尾追加返工说明

