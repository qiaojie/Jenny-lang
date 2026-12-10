# T-20261129-std-test-profiler-plan：标准库针对性轻量级测试与 jrt 性能分析器专项方案设计

- **来自 / 交给：** human → agy-code
- **分支和起点：** `std-test-profiler-plan`（基于 `develop` @ `d8dd9d84`），手动规划文档线（不进编排器）
- **工作位置：** worktree `F:/projects/.worktrees/jenny/std-test-profiler-plan`
- **必读：** [`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（§2.4 `std_test_cmd` 预留钩子与 Q2 拍板口径）、[`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md)、[`docs/plan/2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md)、[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)、[`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)、[`compiler/src/backend/js/run.ts`](../../compiler/src/backend/js/run.ts)、[`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)
- **结构设计卡：** 不适用（专项测试与性能审计架构方案文档）
- **落地的提案：** 无

## 用户已定（2026-11-29 专项拍板结论）

1. **Q2 独立测试专案边界**：`std_factory` 不捆绑耗时的全量编译器回归（`compiler/tools/regress.ts`），走专门针对标准库质量与小模型表现评估的轻量级测试通道，单独起草本方案文档。
2. **测试数据双平面覆盖**：同时覆盖 **代码质量评估（`C1`～`C5`）**（静态与零 GC 域卫生、蓝图测试与留出探针差值、`--strict-handles` 存储域状态不变量、受影响下游模块增量联调、性能与复杂度审计）与 **模型/语言表现评估（`M1`～`M3`）**（逐诊断码通过与自愈漏斗、上下文充分度 `report_issue` 与摩擦分类、Token 经济性与代码精炼度）。
3. **P1（`jrt` 性能分析器插桩深度）**：采用 `jrt.ts` 运行时咽喉点 + `gen.ts` 可选轻量函数帧/循环头钩子（默认关闭且生成代码逐字节不变；开启 `--profile` 时产出按函数的 `calls / self_steps / inclusive_steps` 热点榜及“是否在循环内克隆/取守卫”的精确上下文判定）。
4. **P2（性能指标定位：纯记录、零门禁拦截、沉淀迭代轨迹）**：**不对性能指标设门禁阻断拦截**，只做完整确定性记录；将每一轮（同一任务内多轮自愈、影子矩阵横向模型对比、验收后迭代优化轮次、跨批次 Skill/语言演进）的性能画像与异味标签全部视为测试观测数据，为后续代码优化、模型微调（SFT / 性能感知 DPO）与 RLVR 提供连续演进轨迹数据。

## 要做什么

1. 起草独立专项计划 [`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)，完整规定：
   - 总体定位：为什么“秒级功能门禁 + 全量非阻断性能轨迹记录”最契合第一阶段标准库建设与 AI 观测；
   - 八维测试指标矩阵（`C1`～`C5` + `M1`～`M3`）及其采集时机、精确计算口径；
   - `jrt` 确定性性能分析器（`JrtProfiler`）架构设计：五大审计平面（步数与调用栈热点、五存储域分配与扩容搬移税、拷贝/克隆/析构流量、动态安全检查税与 `M0.3.3` 静态消除率联动、多尺度经验复杂度拟合）、`E37` 零模块级状态守卫、`gen.ts` 默认零改动开关与 `unwindTo` 作用域深度对齐、自动性能异味标签（`PERF_*`，纯记录不拦截）；
   - 针对性轻量级测试运行器（`tools/std_test.ts`）设计：单进程复用编译器前端与 `jrt`、增量反向依赖图裁剪（只验目标模块 + 下游可达 `std` 消费方 + 可选留出探针）、与编排器 `std_test_cmd` 的 JSON 协议对接；
   - 多轮演化轨迹数据模型（`perf_trajectories.jsonl` 与跨轮次差分对比，直接支撑性能感知 DPO 与后续迭代优化）；
   - 正交分切片落地路线（切片 A：`JrtProfiler` 与 `jenny run --profile` → 切片 B：`tools/std_test.ts` 轻量测试与轨迹采集器）。
2. 在 [`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §2.4 与 [`docs/plan/archive/2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md) 关联处补入指向本专项方案文档的交叉引用链接（不改已定结论）。

## 不做什么

- 本单只完成方案设计与交叉索引，不修改 `compiler/` 或 `tools/orchestrator/` 实现代码。

## 完成标准

1. 用户拍板的 `P1`（含 `gen.ts` 轻量帧/循环钩子且默认零改动）与 `P2`（性能指标不设门禁拦截、全轮次记录为迭代轨迹数据）在方案各章节前后严密自洽；
2. 仓库内 `.md` 零断链、零本机 `file:` 链接，所有未实测目标数字统一标注“预估 / 目标值（待实测）”；
3. `node tools/preflight.ts --task T-20261129-std-test-profiler-plan --base develop --skip-impact --skip-census` 退出码 `0`。

## 完成后

1. 补全任务日志 [`docs/log/tasks/T-20261129-std-test-profiler-plan.md`](../log/tasks/T-20261129-std-test-profiler-plan.md)，在本文档末尾写“完成情况汇总”，提交并快进合入本地 `develop`。
2. 请用户审阅专项测试与性能分析方案，确认后即可并行推进切片落地。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-11-29
- **结果：** 已完成《标准库针对性轻量级测试与 `jrt` 性能分析器专项方案》（[`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)）起草，并在编排器扩展计划与第一阶段标准库计划中补齐双向链接。完整落实 `P1`（`jrt.ts` + `gen.ts` 轻量帧/循环钩子且默认零改动）与 `P2`（性能指标不设门禁阻断拦截、全轮次记录为纵向轨迹数据 `perf_trajectories.jsonl`）。
- **提交：** `8644aa8d`（交接单）、`e651a531`（专项方案与交叉索引）及本汇总提交。
- **验证：** 全文相对路径链接实扫 0 断链、0 本机 `file:` 链接；`node tools/preflight.ts --task T-20261129-std-test-profiler-plan --base develop --skip-impact --skip-census` 退出码 `0`。
- **没做 / 遗留：** 方案审阅确认后分两步落地实现切片（切片 A：`JrtProfiler`；切片 B：`tools/std_test.ts`）。
- **下一步：** 请用户审阅本方案，确认后即可并行派发切片 A（`JrtProfiler`）与编排器首切片 `Orch-Std-1`。
- **任务日志：** [`docs/log/tasks/T-20261129-std-test-profiler-plan.md`](../log/tasks/T-20261129-std-test-profiler-plan.md)
