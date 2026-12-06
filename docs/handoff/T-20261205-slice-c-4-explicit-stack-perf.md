# T-20261205-slice-c-4-explicit-stack-perf：切片 C-4 —— 显式工作栈根治 `D139`、性能/补丁指标实测与切片 C 收官

- **来自 / 交给：** 用户拍板（2026-12-02 确认 `C-1`～`C-4` 拆单与 `C99-0` 前合入红线）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-slice-c-solver`](../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 4 / 4 单，串行，依赖 `C-3`，`step0_required: false`）
- **分支和起点：** `orch/T-20261205-slice-c-4-explicit-stack-perf`，起点为 `C-3` 合入后的 `develop`
- **权威结构设计卡：** [`docs/plan/slice_c_inference_engine_design.md`](../plan/slice_c_inference_engine_design.md) `v3`（§3.6、§3.7、§5.3、§5.4）
- **落地的提案：** 无。
- **关联台账（本单关闭 1 条，全切片 9 条全清）：** [`docs/ledger/compiler.md`](../ledger/compiler.md) 中的 **`D139`**。

---

## 1. 要做什么

1. **显式堆工作栈去递归（设计卡 §3.6，关闭 `D139`）**：
   - 将 `verify/decl_check/solver.ts` 的 `collect` 主路径（左深二元算术/位/逻辑链、深层方法链、深层字段链）改为显式工作栈迭代 `collectIter`（JS 调用栈深度恒为 $O(1)$）；
   - 将辅助遍历同步去递归：`synth.ts` `settleOptChains` 内部 `visit` 改为显式栈、`post_inst.ts` 合并后的 `walkInstAndOps` 改为显式栈、`literals.ts` 剩余递归深度护栏（原 `d > 24`）改为显式迭代避免深树截断误判。
2. **补齐 `D139` 专项深度测试锁（先红后绿）**：
   - 在 `compiler/tests/sema/solver_tests.ts`（`E47`）新增 `D139` 左深加法链深度单测（≥ 1,500～2,000 项直接调用 `checkDeclRules` 不爆栈，且分别实测 `decl_check` 单独调用最大项数与端到端 `jenny check` CLI 最大项数并记入任务日志；目标 `decl_check` ≥ 2,000 项，较旧基线 544 项提升 ≥ 3.6×）。
3. **清理与全切片收敛验证（设计卡 §3.7 B.7 与 §5.3 C.3）**：
   - 清理 `verify/decl_check/` 中已无调用方的死代码与旧补丁注释；
   - 在两个独立 `git archive` 导出副本（切片 C 前基线 vs `C-4` 提交态）上同机串行实测并回填任务日志：
     1. `cd compiler && node tools/check_perf_guard.ts`（`E38` 已输出进程自身 CPU 时间与墙钟时间双列；各跑 3 次取中位数，同时对比 `opt16` / `add500` / `meth400` 的 CPU 时间与墙钟时间）；
     2. `node tools/spec_corpus.ts --strict`（对比墙钟耗时与进程峰值内存）；
     3. `node tools/ty_audit.ts`（对比总耗时、节点 `typeOf` 求值次数与“时而推不出、时而推得出”计数）；
     4. `python3 docs/tests/patch_census.py compiler <r15-s4-accepted 导出副本>/compiler`（对照设计卡 §5.3 表逐项核实 `T`/`S`/`F`/`W`/`K`/`G` 目标达成情况）。
4. **更新台账**：在 `docs/ledger/compiler.md` 为 `D139` 末尾追加“已修，待独立验收”。

---

## 2. 不做什么

1. 本单不改上游 `rd_parser.ts` 与下游 `borrow_cfg/build.ts` / `ownership_checker.ts` 的递归深度（仅如实记录端到端 CLI 上限）；
2. 本单**零语义差异**（`solver_diff.ts` 白名单为空，白名单外差异必须为 **0**）；
3. 严禁混修不同根台账（`D381`/`D318`/`D313`/`D293`/`D249`），严禁新增 `TEMP(Txx)`。

---

## 3. 完成标准（提交态全绿）

1. `D139` 深度单测通过，`decl_check` 左深加法链实测可检上限达到目标（≥ 2,000 项，或如实记录并确认无 `decl_check` 爆栈）；
2. 离线双树对拍 `cd compiler && node tools/solver_diff.ts --base <merge-base>`（空白名单）差异 **0**；`tools/impact_scan.ts` 预测外变化 **0**；
3. `cd compiler && node tools/regress.ts`（含 `E38 check_perf_guard` 与 `E47`）全绿，`ty_audit --gate` 覆盖率 **100.0%**、写入冲突 **0**；新种子 `fuzz --n 3000` 健全性缺陷 **0 / 0**；
4. 导出副本上执行设计卡 §5.4 `C-4` 撤回变异 **`M4-1`、`M4-2`**，两刀全部精准变红并记入日志；
5. 日志完整回填 B.7 耗时/内存实测对照表、C.3 `patch_census` 对照表及 `FC-1`～`FC-12` 终版 `文件:行号`；
6. `node tools/preflight.ts --task T-20261205-slice-c-4-explicit-stack-perf --base develop` 退出码 `0`。
7. **独立验收线收尾**：结论为“已验收”时，为 `D139` 末尾追加“已验收”，并按新规则顺手勾选 [`docs/plan/todo.md`](../plan/todo.md) 中“推导引擎重构（切片 C）”对应条目。
