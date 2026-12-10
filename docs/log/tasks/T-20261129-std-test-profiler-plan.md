# T-20261129-std-test-profiler-plan：标准库针对性轻量级测试与 jrt 性能分析器专项方案设计

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261129-std-test-profiler-plan.md`](../../handoff/T-20261129-std-test-profiler-plan.md)
- **分支和起点：** `std-test-profiler-plan`（基于 `develop` @ `d8dd9d84`）

## 做了什么

按用户 2026-11-29 关于 `Q2`（轻量级独立测试专案）、`P1`（`jrt` + `gen.ts` 轻量帧/循环钩子插桩深度）与 `P2`（性能评估不设门禁阻断拦截、全轮次纯记录沉淀为纵向演化轨迹数据）的三项拍板结论，完成专项方案落盘与关联计划双向链接：

1. **新增独立专项方案**：[`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)
   - **确立“对错严守门禁、性能纯记轨迹”双通道原则**：`C1`～`C4`（静态与 `--gc-policy=forbid` 域洁净度、蓝图 vs 留出探针差值、`--strict-handles` 零泄漏零违例、`Tapestry.toml` 包内反向依赖增量联调）构成秒级功能安全硬门禁；`C5`（`JrtProfiler` 确定性性能画像与 `PERF_*` 异味标签）及 `M1`～`M3`（逐码自愈转移、上下文缺口、Token 精炼度）**零拦截纯记录**，避免扭曲小模型自然编码分布并沉淀全生命周期轨迹；
   - **细化 `JrtProfiler` 五大审计平面与退栈安全机制**：① 步数与函数/循环热点（`selfSteps` / `inclusiveSteps`）；② 五存储域分配、存活峰值与 `Vec`/`String` 扩容搬移税（`vecReallocs` / `vecCopiedElemsOnGrow`）；③ 标量/聚合复制、显式 `.clone()`（含 `inLoopClones`）与析构流量；④ 动态借用/边界检查税及对照 `ArenaEmitterStats` 的静态消除率；⑤ `@N=` 多尺度经验复杂度斜率拟合。利用 `Runtime.scopes.length` 联动弹栈保证 `?` 早退、`return`、`break` 与异常出口调用栈 100% 平衡，且默认关闭时 `gen.ts` 零字节改动、严守 `E37` 零模块级可变状态；
   - **设计单进程轻量测试运行器 `tools/std_test.ts` 与纵向轨迹 Schema `perf_trajectories.jsonl`**：对接编排器 `std_test_cmd`，支撑借用修复副作用诊断、后续标准库专项性能优化、性能感知 DPO 偏好对与阶段三 RLVR 连续塑形奖励；给出切片 A（`JrtProfiler`）与切片 B（`tools/std_test.ts`）正交落地路线。
2. **补齐关联计划交叉引用**：在 [`2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §2.4 与 [`2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md) 头部补入指向本方案的链接。

## 提交

- `8644aa8d`：`[agy-code] docs(handoff): 起草T-20261129-std-test-profiler-plan标准库轻量测试与jrt性能分析器方案交接单`
- `e651a531`：`[agy-code] docs(plan): 起草标准库针对性轻量级测试与jrt性能分析器专项方案并补交叉索引`

## 验证

- 仓库相对链接与无本机路径扫描：本单全部新增/修改 Markdown 文件悬空相对链接 `0` 处、`file:` 协议链接 `0` 处；所有未实测数值均按铁律 7 标注“目标值（待实测）”或“初始参考线，待实测校准”；
- 门禁预检：`node tools/preflight.ts --task T-20261129-std-test-profiler-plan --base develop --skip-impact --skip-census` 退出码 `0`（提交态实测）。

## 没做 / 交接

- 无需更新台账（交接单提及的 `D324` 仅为说明切片 B 的上游依赖，本纯规划方案单不新增或修改任何台账条目）。
- 本单只落盘测试与性能分析器架构方案，未修改 `compiler/` 或 `tools/` 实现代码；方案经用户审阅确认后，切片 A（`JrtProfiler`）可无前置立即立项实施。

## 需留意事项（告知）

- 切片 A（`JrtProfiler`）触及 `compiler/runtime/jrt.ts` 与 `compiler/src/backend/js/gen.ts`，开工派单时注意与主线 Wave 2 若同时修改 `jrt.ts`/`gen.ts` 的切片错峰合入，避免合并冲突。

## 流程摩擦

- 无。
