# S2.7-1 验收留出探针

- `harness.ts <file.jn> <fn...>`：jenny check 零诊断前置，按“不收集 / 每次分配收集（normal、stress）/ 默认阈值”运行并打印收集统计。`ACC_ROOT` 可指向其他树的 `compiler/`（默认本仓）。
- `p1`～`p4`、`p8`：H01～H03 与 A1 分析用程序；`mod/`（含 `Tapestry.toml`）与 `pair/` 经 `jenny run` 执行（H04、H05）。
- `h_api.ts`（H06～H09）、`h10_inflight_root.ts`、`h11_inflight_fault_cleanup.ts`：Runtime API 逐步驱动。
- `p5.jn` + `leaks.ts`：Vec 元素钩子故障路径泄漏/事件对照（报告 §5）；`p6.jn`、`p7.jn` + `run6.ts`：故障出口临时值泄漏（基线同样存在）。`leaks.ts` 与 `run6.ts` 需设 `ACC_ROOT`。
