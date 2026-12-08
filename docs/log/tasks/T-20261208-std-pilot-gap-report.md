# T-20261208-std-pilot-gap-report：落盘 `Orch-Std-4` 标准库试水批问题复盘、编译器缺陷三端对拍与正式版差距评估报告

- **Agent：** agy-design
- **状态：** ✅ 已完成
- **来源：** 用户会话交代，复盘 [`B-20261208-orch-std-4-pilot`](../../orchestrator/batches/B-20261208-orch-std-4-pilot/plan.md) 试水成果与暴露问题
- **分支和起点：** `develop`，`9ae96ed6`

## 做了什么

1. **三端交叉实测（`verify` × `jrt` × `C99` 64/32 位）**：对 `D415`、`D416`、`D417`、`D418`、`D421` 以及试水模块 `cmp/mod.jni`、`math/int.jni` 与外部留出探针执行跨后端实测，新定位出 `D421` 在 `--backend=c99` 单态化侧同样存在原语标量宿主 `i64.Unsigned` 未归约缺陷（`ASSOC_PROJ_UNRESOLVED`），以及 `jrt` `jenny run` 混跑被导入包蓝图测试、`holdout_math_int.jni:285` 在 C99 命中多段 `&&` `is` 绑定缺口（对齐 `C99-P1b` §3.6 #3）。
2. **标准库全量代码审计与报告落盘**：核查 `library/std/` 全部模块，梳理出从“原型态”到“正式生产版”的 6 道结构性差距（5 个宿主模块为空桩且 `CHECKLIST.md` 混标、C 式类型后缀与门面割裂、弃用 $O(1)$ `leading_zeros` 的教学循环与 `C5` 零性能门禁、三大组合协议缺位、单后端测试盲区、`--unchecked` 契约擦除安全边界未立规），并收敛 `STD-Q1`～`STD-Q4` 四项待拍板决策，落盘至 [`docs/tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md`](../../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)。

## 提交

见 `git log --grep='^Task: T-20261208-std-pilot-gap-report$'`。

## 验证

- `node compiler/src/jenny.ts run library/std/cmp/mod.jni --backend=c99 [--target-bits=32] --strict-handles`：12/12 通过；
- `node compiler/src/jenny.ts run library/std/math/int.jni --backend=c99 [--target-bits=32] --strict-handles`：19/19 通过；
- `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 0 个）。

## 没做 / 交接

- 待用户审阅报告 §5 `STD-Q1`～`STD-Q4`（或交独立评审）拍板后，再起草前置编译器缺陷清障单与正式版标准库准出规范。

## 需留意事项（告知）

- 后续排单修复 [`D421`](../../ledger/compiler.md#d421) 时，须在交接单明确要求中立层（原语标量宿主 `impl` 关联类型投影归约）、`backend/js/gen.ts` 与 `backend/lower/mono.ts` 三端同修，不可仅修 `gen.ts`。

## 流程摩擦

- 无。
