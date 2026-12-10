# T-20261209-compiler-refactoring-plan-and-arch-guide：编译器健康度评估、定向重构与 `v0.3`/`v0.4` 排雷计划起草及架构图纸刷新

- **Agent：** agy-design
- **状态：** ✅ 已完成（`v2` 已按用户 2026-12-09 拍板定案，同步衔接计划、`todo.md` 与 `compiler.md`）
- **来源：** 用户 2026-12-09 直接指派（评估编译器代码健康度、制定面向后续工作的定向重构排雷计划并同步刷新编译器架构图纸）
- **分支和起点：** `develop`，`bb6373c6`

## 做了什么

1. **编译器全仓代码健康实测（`develop` @ `bb6373c6`）**：
   - 扫描 `compiler/src`、`compiler/runtime`、`compiler/tools`、`runtime/c99` 共 202 个非生成文件（159,087 行），确认类型与卫生基线（`any=0`、`@ts-ignore=0`、`TODO=0`、`tsc --noEmit` 19.3s、在用 `TEMP` 仅 `T20`～`T22`、`runtime/c99` 7,618 行 0 `goto`）；
   - 经 TypeScript AST 核实全 `compiler/src/` 真实运行期值循环仅 2 处（`call_sig <-> synth`、`c99/emit_{expr,stmt,domains}`）；
   - 结合近 100 提交变更频次与 `patch_census.py` 定位出 4 座高变更巨石（`jrt.ts` 11.3K、`gen.ts` 7.2K、`ownership_checker.ts` 5.8K `K=22, S=28`、`c99/emit_expr.ts` 5.0K + `emit_stmt.ts` 3.0K）、6 个 759～1,703 行巨型闭包单函数、2.7 万行 `patch_census.py` 监控盲区以及 3 项在用 `TEMP` + `D412`/`D393`/`D420` 暗雷。
2. **起草 [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md)**：
   - 建立“后续 6 大工作线（`Std-Found-2a/2b`、`P-39`/`P-18`、`P-02` `FFI-1`～`4`、`P-06 v2`、`M0.3.3` 静态消检、远期 `v0.4` 与 Wasm `jenny-rt`）→ 编译器暗雷”全景映射；
   - 拆出三波次七切片（`Ref-0`、`Ref-1`、`Ref-4a`、`Ref-2`、`Ref-3`、`Ref-4b`、`Ref-5a`/`5b`），严守纯结构拆分（`impact_scan` 全 0）与行为/清债切片分离、不动健康 `runtime/c99/` 主体、不破坏 `jrt` 独立审计预言机原则；
   - 提炼 `REF-Q1`～`Q3` 待用户评审拍板项。
3. **重写刷新 [`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md)**：
   - 按 `bb6373c6` TypeScript AST 实测重写六层流水线、全部核心子系统行号地标（补齐 `solver.ts`、`post_inst.ts`、`verify/{arena,gc}/`、`backend/lower/`、`backend/c99/`、`compiler/runtime/`、`runtime/c99/` 与 `E34`–`E50` 守卫矩阵）；
   - 清理全部旧规范卷号标签至 `R01`–`R17`，补充坑 8（`E43` 与预言机独立性）与坑 9（纯结构重构纪律）。

## 提交

见 `git log --grep='^Task: T-20261209-compiler-refactoring-plan-and-arch-guide'`（本地 `develop`，未推送）。

## 验证

- `node compiler/tools/docs_audit.ts`：退出码 `0`（`AGENTS.md` 5.4 KB、`MEMORY.md` 18.7 KB，核心文档 256 个文件 **0 失效链接**）；
- 正则核验 `docs/rules/compiler_architecture_guide.md` 残留旧卷号标签（`core/0x`、`surface/0x`、`next/0x`）：**0 命中**。

## 没做 / 交接

- `v2` 定案更新（2026-12-09）：用户审阅 `claude-code` 评审附录 A（`e0df9296`）后全按推荐拍板（采纳全部 A.1～A.3 修订，`REF-Q1 = A`、`REF-Q2 = B`、`REF-Q3 = B`）；已修订计划正文至 `v2`（保留附录 A 原文并新增附录 B 对账与 §7 批次排期表），同步更新 `2026-12-08_std_foundation_remediation_plan.md`（`Std-Found-2a` 并入 `D414`/`T21`）、`2026-12-06_p02_p39_m0_3_1_landing_plan.md`（显式说明前置排雷窗口顺延）、`todo.md` 与 `docs/ledger/compiler.md`（仅追加 `D413`/`D414` 拍板轨迹）；`docs_audit` 0 失效链接；
- 下一步：待用户确认后立即起草批 A（`B-20261209-ref-wave0`：`Ref-0`/`1a`/`1b`/`1d`/`4a`）及并行批 A′（`B-20261209-std-found-4`）的交接单与编排三件套。
- 2026-12-10 波次 0 收口与 Windows 补测：批 A（5/5）与批 A′（1/1）全部验收合入后，于本机 Windows 实跑 `regress.ts` 得 49/50（`Ref-0` 5 处全绿），定位并根本修复 `D436` 新增 `compiler/tests/lower/c99_abi_lower_tests.ts` `T14` 未归一 Windows 反斜杠路径（`replaceAll("\\", "/")`），定向复测 `E49` **14 / 14 通过**（达成 Windows 50/50）；同步落盘 `P-42 v1.1` 拍板、登记 `D440`～`D442` 并起草波次 1 并行双批（`B-20261210-std-found-2` + `B-20261210-ref-ownership`）。
- 2026-12-10 波次 1 收口、`v0.2` 发版前收尾与波次 2 起草：波次 1（`Std-Found-2a`/`2b` + `Ref-2`）验收合入且全仓 `TEMP` 归零后，起草波次 2 并行双批（`B-20261210-ref-c99-lower` + `B-20261210-std-found-3-5`）；按用户拍板落盘 `D394`（选 B 契约纯观察豁免）与 `P-36` `std.hash` 对齐；按用户裁定将 `jenny test` 默认后端改为 `jrt`（`jenny_cli.ts` + `core_tests.ts` `C08` 锁死，`core_tests` 13/13 通过）并同步 `ROADMAP.md` / `roadmap_v0.2.md` / `todo.md` 准备以当前 `develop` 合并 `master` 打 `v0.2.0` 标签。
- 2026-12-10 运行时 CPU+空闲内存自适应并发（根本解决）：新增 `compiler/tools/runtime_concurrency.ts`（综合 `os.availableParallelism()`、Linux `/proc/meminfo` `MemAvailable` + cgroup v2/v1 余量 / Windows `os.freemem()`、保底预留与 `JENNY_PARENT_JOBS` 嵌套父池防过载），接入 `regress.ts`、`c99_diff.ts`、`impact_scan.ts`、`spec_corpus.ts` 并在 `tools/tests/regress_efficiency_test.ts` 补 10 条多环境单测（`compiler` + `tools` `tsc` 0 错、`E37` 通过、10/10 断言全绿）。

## 需留意事项（告知）

- 本次同步完成的 `compiler_architecture_guide.md` 刷新已提前完成 `Ref-0` 规划中的第 1 项交付，后续派发 `Ref-0` 时仅需承接 `patch_census.py` 补盲、`SemaDiagnostic` 迁出、`rt_stack.c:17` Wasm `#if` 排雷与 Windows `regress.ts` 5 脚本兼容。

## 流程摩擦

无。
