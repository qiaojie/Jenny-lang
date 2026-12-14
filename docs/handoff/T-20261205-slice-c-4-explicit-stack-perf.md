# T-20261205-slice-c-4-explicit-stack-perf：切片 C-4 —— 显式工作栈根治 `D139`、性能/补丁指标实测与切片 C 收官

- **来自 / 交给：** 用户拍板（2026-12-02 确认 `C-1`～`C-4` 拆单与 `C99-0` 前合入红线）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-slice-c-solver`](../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 4 / 4 单，串行，依赖 `C-3`，`step0_required: false`）
- **分支和起点：** `orch/T-20261205-slice-c-4-explicit-stack-perf`，起点为 `C-3` 合入后的 `develop`
- **权威结构设计卡：** [`docs/plan/archive/slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md) `v3`（§3.6、§3.7、§5.3、§5.4）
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

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **代码提交**：`531a96ad`（显式堆工作栈主实现 + `E47` #45/#46 + `D139` 台账 + fuzz 种子 `464971009`）、`7cd26297`（补齐显式工作栈 `check` 帧 `pendingUnprovable` 分层结算消除 `tuple.jni` 差异）、`3c7dd440`（补强 `E47` #46 `settleOptChains` 12,000 层 `M4-2` 测试锁）；任务日志 [`T-20261205-slice-c-4-explicit-stack-perf.md`](../log/tasks/T-20261205-slice-c-4-explicit-stack-perf.md)
- **核心交付（零语义差异、零新增 `Txx`、全部根本解决）**：
  1. `decl_check` 全链路显式堆工作栈去递归：`solver.ts` `collectIter`（去 `depth > 24`）、`synth.ts` `settleOptChains`/`synthSettled`（含单次 `inSettleExtent` 栈式动态 `synthMemo` 消除 $O(N^2)$ 重复求值）/`isDeferrableLitExpr`/`bindCond`、`check.ts` `runCheckStack`/`checkBinaryExprRules`/`checkRulesAt`/`litFits`、`bounds.ts` `walkTypes`、`post_inst.ts` `walkInstAndOps`、`literals.ts`、`type_utils.ts` `placeKey`、`unprovable.ts` `probeRef`；清理死代码 `decl_index.ts:resolveAssocBinding`。
  2. **`D139` 极限实测**：`decl_check` 左深加法链经 `coreOf` 可检上限 **2,905 项**（直造 Core AST **5,000+ 项**无 `decl_check` 爆栈，较旧基线 544 项提升 **5.34× / >9.19×**，达 ≥ 2,000 项目标）；端到端 `jenny check` CLI 上限 **946 项**（947 项爆在下游 `ownership_checker.ts:3577`，不属本单范围）。
  3. **提交态验证（`3c7dd440`）**：
     - `node tools/orchestrator.ts verify`：**✅ 通过（耗时 394.0s，已入账）**，`regress` **47/47**（`E47` 46/46、`E37` 16/16、`E38` 3/3、`E36` 写入冲突 **0**）、`regress --catalog` 一致、`impact_scan` 全空预测清单 **0 预测外差异**；
     - `solver_diff.ts --base 7c7c9578 --cur 3c7dd440 --fuzz-seed 464971009 --fuzz-n 3000`（空白名单）：**13,071 单元、342,749 Core 节点、0 差异**；
     - `fuzz --n 3000 --seed 464971009`：变异体 2,065，**健全性缺陷 0 / 0**，审计缺陷 0，R5b = 0；
     - 导出副本撤回变异 **`M4-1`、`M4-2`** 两刀全部精准变红（`rc=1`, `RangeError`）。
  4. **B.7 / C.3 收敛实测（切片 C 前基线 `be348aa6` → `C-4` `3c7dd440`）**：
     - `E38` 3 次中位数 CPU / 墙钟：`opt16` 1.38s→1.27s（-8.0%）/ 1.10s→1.01s、`add500` 2.11s→1.57s（-25.6%）/ 1.67s→1.19s、**`meth400` 5.62s→1.62s（-71.2%）/ 4.70s→1.24s（-73.6%）**；
     - `spec_corpus --strict`：墙钟 34.70s→31.17s（-10.2%，多 34 条语料）、峰值 RSS 478.6 MB→459.7 MB（-3.9%）；
     - `ty_audit`：`typeOf` 求值 **759,260 → 297,687（-60.8%）**、冲突 **0**、不稳定 4,886→4,831（6 核心输入集覆盖率 **100.0%**，另注 `benchmarks/std_probes/math_scale.jni` 6 处既有模块路径前缀 `math`）；
     - `patch_census`：`decl_check*` `T: 4 → 0`（全仓 5，达最优目标）、`R: 124 → 97`（全仓 -27）、`W: 35 → 30`（全仓 -5）、`K = 0`。
- **台账更新**：[`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D139` 已推进至“已修，待独立验收”（切片 C 全 9 条台账齐备，待独立验收线落“已验收”并勾选 `docs/plan/todo.md`）。

---

## 验收结论

- **结论：** 已验收
- **验收线**：`claude-acceptance`（2026-12-07）；验收对象 `85e73021`；报告 [`2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md`](../tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md)；留出探针 [`2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/)
- **修法性质**：显式堆工作栈全链路去递归判**根本**；零 `TEMP`、零平行表，`patch_census` 对 merge-base R -6、W -4
- **实测核对**：`decl_check` 上限 2,905 / 2,906（爆于 `core/lower.ts:59`）与 CLI 946 / 947 精确复现；撤回变异 V1（`checkBinaryExprRules` 不传工作栈）、V2（关闭 `synthSettled` 左脊迭代）令 `E47` #45 精准 `RangeError`；V3（`literalOnly` 重加截断）、V4（记忆命中不比 env）为等价变异
- **五维探针**：300 档两侧逐条一致；900 档 `decl_check` 全部不爆栈、判定与 300 档一致，剩余爆栈均在下游 `ownership_checker.ts` / `borrow_cfg`（本单范围外，基线同）
- **台账**：`D139` → 已验收（根本）；切片 C 9 条同根台账全部已验收；`docs/plan/todo.md` 切片 C 三处待办已勾选
- **需留意**：新登记 [`D393`](../ledger/compiler.md#d393)（⚪ 结构债）——逐层二元求解重复收集左子树，纯字面量深链与带错深链检查耗时约三次方（900 项字面量链 191～227s，merge-base 3.8s；基线被 `depth > 24` 截断掩盖），结论与基线一致、非健全性问题，留推导引擎后续单
