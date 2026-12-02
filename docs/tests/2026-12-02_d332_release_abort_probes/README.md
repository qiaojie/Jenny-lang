# D332 收口验收留出探针（claude-acceptance，2026-12-02）

报告：[`../2026-12-02_d332_release_abort_acceptance.md`](../2026-12-02_d332_release_abort_acceptance.md)

| 文件 | 内容 | 跑法 |
| :--- | :--- | :--- |
| `h01_cascade.jn` | H01～H05：`gcRelease` 归零级联（子对象内联构造、`rc = 1`，真正经 `destroyQueue` 排空）里的二次故障即停、仅首故障全排空、显式置空触发级联、出队对象内嵌非 `gc` 结构体两次故障、级联深处单次故障不误升格 | `cd <root>/compiler && node <本目录>/harness.mjs <root> <本目录>/h01_cascade.jn '{"gcAuditMode":"stress"}' h01_cascade_second h02_cascade_first_only h03_reassign_second h04_nested_rec_second h05_single_deep_fault` |
| `h02_paths.jn` | H06～H09：三路径口径一致——运行中途后备追踪清扫二次故障（opts 加 `"gcCollectThreshold":1,"gcCollectGrowthFactor":1`）、域结束清扫二次故障、清扫期字段钩子内释放临时 `gc` 对象的级联新故障、第 1 步退栈时 `gc` 局部级联二次故障 | harness，函数 `h06_sweep_second_midrun`（带阈值 opts）与 `h07_domain_end_sweep_second h08_sweep_hook_temp_gc_second h09_unwind_cascade_second` |
| `h03_enum.jn` | H15：出队对象为 `gc` 枚举载荷、变体内含带钩子结构体（故障仍在最内层结构体析构环节升格） | harness，函数 `h15_enum_payload_second` |
| `h04_enum_hook.jn` | H16：出队对象为**带 `drop` 钩子的 `gc` 枚举载荷**——钩子故障不经结构体析构环节，**直达 `gcRelease` 本层二次故障分支**（撤回变异 M1 / M7 只有这条探针能抓到） | harness，函数 `h16_enum_hook_second` |
| `pkg/` | H10～H14：五维——成员导入 + 类型别名、模块限定路径、块内同名遮蔽及改名对照、`.jni` / `.jn` 配对工厂返回的级联（二次故障与仅首故障） | `bash <本目录>/runpkg.sh <root>`（经真实 CLI `jenny run --gc-audit=stress --golden-events` 入口） |

`harness.mjs` 只读调用 `<root>/compiler` 的 `checkerVerdict` / `load` / `runOne`（检查器零诊断前置，与 `exec_tests.ts` `compileChecked` 同口径），开 `goldenStream` 后打印：`kind / fault / 用户钩子次数 / fault 级 diag_event 列表 / teardownCursor.phase / claimedFullCleanup / 安全点审计异常数 / 报错是否带“原故障”名 / drop_event 序列`。
