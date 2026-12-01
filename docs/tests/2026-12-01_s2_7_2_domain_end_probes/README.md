# S2.7-2 验收留出探针（claude-acceptance，2026-12-02）

报告：[`../2026-12-01_s2_7_2_domain_end_acceptance.md`](../2026-12-01_s2_7_2_domain_end_acceptance.md)

| 文件 | 内容 | 跑法 |
| :--- | :--- | :--- |
| `h01_nested_hook_single_fault.jn` | H01/H02：析构钩子自身作用域里还有其他局部、其中一个局部析构抛**一次**可恢复故障 | `cd <root>/compiler && node <本目录>/harness.mjs <root> <本目录>/h01_nested_hook_single_fault.jn '{"gcAuditMode":"stress"}' nested_hook_fault single_level_fault` |
| `h02_phases.jn` | H03～H07：第 2.1 步钩子首次故障续做、跨阶段（2.1 → 2.2 / 5）二次故障升格、无环链 rc_only 零误报、`?` 出口、可恢复 Fault 出口第 1 步退栈 | 同上，函数 `h_first_fault_continue cross_phase_double ring3_rc q_exit_with_handle handle_then_index_fault`，opts 分别取 `gcPolicy` = `cyclic` / `rc_only` |
| `h03_nested_variants.jn` | H08～H10：H01 同根因的三种形态（局部、句柄主柄、`gc` 字段） | 函数 `outer_only handle_nested gc_release_nested` |
| `pkg/` | H11～H16：五维（导入、类型别名、模块限定、块内遮蔽、`.jni`/`.jn` 配对工厂）强环在 cyclic / rc_only / `--strict-gc-cycles` 下的结论 | `cd <root>/compiler && node src/jenny.ts run <本目录>/pkg/case.jn --all --json --gc-policy=<cyclic\|rc_only> [--strict-gc-cycles]` |

`harness.mjs` 只读调用 `<root>/compiler` 下的 `checkerVerdict` / `load` / `runOne`（与 `exec_tests.ts` 的 `compileChecked` + `run` 同口径，含检查器零诊断前置），打印 `kind / fault / minor / 钩子运行次数 / 存活 gc 数`。

## 复核轮追加（2026-12-02，报告 [`../2026-12-01_s2_7_2_domain_end_acceptance_rework.md`](../2026-12-01_s2_7_2_domain_end_acceptance_rework.md)）

| 文件 | 内容 | 跑法 |
| :--- | :--- | :--- |
| `h04_rework.jn` | H17～H21：修复后真二次故障仍须升格（退栈中嵌套钩子新故障、同层两次故障、gc 级联新故障、两次故障之间夹后备收集），单次故障临时值路径不误升格 | harness，opts `{"gcAuditMode":"stress","gcCollectThreshold":1,"gcCollectGrowthFactor":1}`，函数 `unwind_new_fault_in_nested_hook nested_two_faults_same_layer temp_single_fault gc_cascade_new_fault_on_unwind sweep_between_faults` |
| `h05_gc_cascade.jn` | H22～H23：退栈中 `gc` 级联直接抛新故障 / 正常出口 `gc` 级联单次故障 | harness，opts `{"gcAuditMode":"stress"}`，函数 `gc_direct_bomb_on_unwind gc_direct_bomb_normal` |
