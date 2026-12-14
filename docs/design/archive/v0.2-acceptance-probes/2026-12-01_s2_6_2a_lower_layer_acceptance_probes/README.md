# S2.6-2a 验收留出探针（claude-acceptance，2026-12-01）

运行前提：在 `compiler/` 已挂 `node_modules` 的树上，设 `CD=<compiler 目录>`，在本目录执行 `node <脚本>.ts`；
`guard_diff_*.ts` 第一个参数为 compiler 目录。`guard_diff_exec_tests.ts` 第二个参数为截获的 `exec_tests.ts` 源码 JSONL
（在临时副本里给 `run.ts` `parseSource` 加记录钩子后跑 `tests/runtime/exec_tests.ts` 得到，见验收报告 §3.1）。

| 文件 | 作用 |
| :--- | :--- |
| `h.ts` | 公共夹具：检查器接受 → 先 `generateJs`（与 gen.ts 同序装名字表）→ `buildLowerGcInput` + `lowerModuleGc` |
| `guard_diff_spec_corpus.ts` | 规范语料 + 35 号 + seed_10 含 `gc` 的被接受单元：lower 守卫报告点位 vs gen.ts 实际发射的守卫调用点位 |
| `guard_diff_exec_tests.ts` | 同上，输入为 `E20` `exec_tests.ts` 全部被编译源码（含 S2.5 KA/KB 语料） |
| `p_trait_default_method.ts` | trait 默认方法体：gen.ts 发射写检查点，lower 无 FnShadowPlan、无守卫条目；`Self` 在无 impl 上下文为 `deferred` 并触发 FC-3 抛错 |
| `p_drop_hook_transitive.ts` | 带 drop 钩子类型经 `Vec<Res>` / 泛型 `W<Res>` 包装时作用域退出未识别为 `user_drop_hook` 安全点 |
| `p_unnamed_temps.ts` | 6 类无名临时计划（实参、接收者、构造字段 / 数组 / 元组、宿主）正向核对 |
| `p_misc_plans.ts` | 泛型 `T` 局部 / 返回 `T ! E` / 遮蔽 / `while is` 等计划正向核对 |
| `mutations_a18_a20.py` | 撤回变异脚本样例（A18–A20），全量 A1–A20 替换对与结果见报告 §4 |
