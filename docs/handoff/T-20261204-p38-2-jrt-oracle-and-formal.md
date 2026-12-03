# T-20261204-p38-2-jrt-oracle-and-formal：`P-38` 第 2 步收官（`P38-2`）—— `jrt` 独占标签栈预言机（`EXCLUSIVE_VIOLATION`）、四张微矩阵双轨留出全锁、形式化 `E42` 同步与编码知识包刷新

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261204-p38-mut-slice`](../orchestrator/batches/B-20261204-p38-mut-slice/plan.md) 第 2 单（收官单，**依赖 `T-20261204-p38-1-mut-slice-core` 合入**），**带第 0 步（`step0_required: true`）**。
- **分支和起点：** 编排器在 `P38-1` 合入 `develop` 后，从最新 `origin/develop` 自动创建 `orch/T-20261204-p38-2-jrt-oracle-and-formal`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** A 级已拍板提案收尾落地（第 2/2 步：在 `next/08` 与 `library/builtin/` 登记可恢复运行期故障码 `EXCLUSIVE_VIOLATION` / `FaultCode.ExclusiveViolation`，跑 `diag-sync` 与 `builtin-sync`，同步 `formal/` 与 `regression_catalog.md`）。
- **落地的提案：** [`P-38 v2.2`](../design/specs/proposal/explicit_mut_slice_proposal.md)（全案 2/2 步收官，落实 `P38-Q16=A`、§4.2、§5 四张微矩阵、附录 A.9 双轨探针锁死与 §7.2 `P38-2`；完成后将 `P-38` 卷首状态与 [`proposal/README.md`](../design/specs/proposal/README.md) 更新为“实施完成，待独立验收”，验收通过后追加“已验收”）。
- **台账与规划联动：** 清零 `P38-1` 期间可能暂登的 `formal_lags` `FMxx` 条目；同步完成 [`todo.md`](../plan/todo.md) §4.2 `Phase 1.1-G4a`（编码知识包 `SKILL.md` 与 `jenny_syntax_card.md` 同步刷新，合并 `Builtin-Prep-1`～`3` 与 `P-38` 全部新规则）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **`jrt` 独占借用标签栈与故障拆除设计卡**：
   - 明确底层缓冲载体（`Vec` 堆缓冲、`[N]T` 栈槽、`new stack` 帧缓冲、`mut dyn` 指向的宿主 `Cell`）上独占借用标签栈的数据结构与区间模型：
     - 创建独占视图（`as_mut_slice`、`new stack`、`arena(mut) []T.get_mut`、`mut dyn` 擦除）与独占重借（`slice_mut`、绑定重借、传参重借、闭包捕获）如何分配全局单调 `tag_id` 并压栈；
     - `split_at_mut` 如何将父区间 `[start, end)` 原子替换为互不相交的两个子标签 `[start, start+mid)` 与 `[start+mid, end)`（保证合法并发读写 `l[0] = 1; r[0] = 2` 不误报，越界/父标签滞留写立报 `EXCLUSIVE_VIOLATION`）；
     - 共享只读降级（`mut []T ⪯ []T`、`for x in m`、`m[0].as_slice()`、`val d: dyn Tr = m`）如何登记读冻结计数，使绕检写入立即报 `EXCLUSIVE_VIOLATION`；
     - **故障拆除安全（关键！）**：函数正常退出、提前 `return`、`?` 传播、以及可恢复故障抛栈（含 `checkFaultLeaks` 全量开启态！）时，如何确保全部已压入的独占标签与读冻结标记 100% 确定性弹栈，零标签泄漏、零误伤后续恢复路径！
2. **四张微矩阵与双轨探针覆盖缺口审计**：逐格核对提案 §5 四张微矩阵与 `docs/tests/2026-12-03_p38_review_probes/` 16 个探针，列出 `P38-1` 尚未覆盖的组合格（尤其是 `Q01`～`Q13` 的 `mut []T` + `mut dyn` 双轨对照、跨模块 `FlowContract`、`type` 别名展开、`mut []? T` 窄化锁、`dyn` 擦除转发、闭包多跳、`split_at_mut` 递归再拆与纯库包装函数）。
3. **形式化与知识包增量盘点**：核对 `formal/JennyCore/Predicates.lean`、`formal/vectors/f1_predicates.json` 与 `formal_lags.md` 的精确改动面，以及 `.agents/skills/jenny-coding/SKILL.md` 和 `benchmarks/eval/jenny_syntax_card.md` 待刷新章节。

## 1. 必读

- 提案与附录：[`docs/design/specs/proposal/explicit_mut_slice_proposal.md`](../design/specs/proposal/explicit_mut_slice_proposal.md) §4.2、§5、§7.2、附录 A.9、附录 F（`P38-Q16=A`）
- 形式化协同：[`docs/design/tools/formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)、`formal/JennyCore/Predicates.lean`、`formal/vectors/f1_predicates.json`、`docs/ledger/formal_lags.md`
- 运行时与测试：`compiler/runtime/jrt.ts`、`compiler/src/backend/js/gen.ts`、`compiler/tests/runtime/{jrt_tests,exec_tests,fuzz_ops_tests}.ts`、`compiler/tools/fuzz.ts`
- 知识包：`.agents/skills/jenny-coding/SKILL.md`、`benchmarks/eval/jenny_syntax_card.md`

## 2. 要做什么

1. **登记 `EXCLUSIVE_VIOLATION` 与实现 `jrt` 独占借用标签栈预言机（`Q16=A`）**：
   - 在 `next/08` 与 `library/builtin/`（`FaultCode`）登记可恢复级运行期故障 `EXCLUSIVE_VIOLATION`，跑 `diag-sync` 与 `builtin-sync`；
   - 在 `jrt.ts` 与 `gen.ts` 落地独占借用标签栈（覆盖 `mut []T` 与 `mut dyn`，含重借压栈、`split_at_mut` 互不相交子标签、只读降级冻结、作用域出口与异常/故障拆除自动弹栈，零泄漏）；
   - 在 `jrt_tests.ts` 与 `fuzz_ops_tests.ts`（`E46`）补齐直接运行期预言机单测：构造绕过静态检查的 `Q01d` 场景（无释放、两个同源独占视图并发写）、父标签滞留写、只读降级存活期绕检写、以及可恢复故障拆除后正常复借不误报，全部精确断言 `EXCLUSIVE_VIOLATION` 与零泄漏；
   - 接入 `fuzz.ts`（将意外触发 `EXCLUSIVE_VIOLATION` 归类为最高优先健全性缺陷，确保未来任何检查器别名退化都能被 fuzz 独立抓出）。
2. **四张微矩阵全量正反例锁与附录 A.9 双轨探针固化**：
   - 将 `docs/tests/2026-12-03_p38_review_probes/` 中的 `Q01`/`Q01c`/`Q01d`/`Q02`/`Q04`/`Q05`/`Q11` 全部以 `mut []T` 版与 `mut dyn` 版双轨固化进 `spec_corpus/`（全报 `E0106`/`E0202`/`E0515`），`Q06` 固化为 `split_at_mut` 解构可写正例；
   - 补齐四张微矩阵（§5）剩余空白组合的正反例（跨模块同名异源 `mut []a.Item` vs `mut []b.Item`、`type` 别名展开 `MutBytes`、`mut []? T` 窄化锁、扩展 Trait `impl Ext for []T` 只读回退 vs `mut self` 不回退、闭包捕获与逃逸 `E0205`）；
   - 更新 `docs/design/specs/tests/35_k0_axiom_examples.md` 与 `docs/design/specs/tests/regression_catalog.md`。
3. **形式化预言机（`E42`）同步清零**：
   - 更新 `formal/JennyCore/Predicates.lean` 与 `formal/vectors/f1_predicates.json`，补齐 `mut []T` / `IsExclusiveView` 谓词行与组合矩阵格，清零 `formal_lags.md` 中本案登记的任何 `FMxx`，跑通 `formal_check.ts` 与 `E42`。
4. **编码知识包同步刷新（同步闭环 `Phase 1.1-G4a`）**：
   - 刷新 `.agents/skills/jenny-coding/SKILL.md` 与 `benchmarks/eval/jenny_syntax_card.md`，一次性吸收 `Builtin-Prep-1`～`3`（新增内建方法、全线 `isize`、前置 `mut`/`own`、禁 `val`/`var` 作标识符）与 `P-38`（恒只读 `[]T`、独占可写 `mut []T`、`as_mut_slice` / `slice_mut` / `split_at_mut`、`Q3=3A` 调用点不写 `mut`、词法内层块最佳实践）；
   - 同步更新 `P-38` 卷首、`proposal/README.md`（“实施完成，待独立验收”）与 `docs/plan/todo.md`。

## 3. 不做什么

- 不更改 `P38-1` 已定型的静态语法、类型与双轨检查器语义（如发现 `P38-1` 残余缺陷，登记台账或按需停单报 `NEED_HUMAN`）；
- 不修改阶段 4 C99 原生后端（尚未开工）。

## 4. 完成标准

1. 四个 `*-check` 零漂移；`npm run typecheck`、`npx tsc -p .`、`npm --prefix tools run typecheck` 0 错误；`E42` 与 `formal_check.ts` 全绿且 `formal_lags.md` 无本案遗留 `FMxx`。
2. 干净导出副本上 `cd compiler && node tools/regress.ts --full --with-cli` **全项通过**，`--catalog` 一致；`docs_audit.ts` 退出码 `0`。
3. 从批次 `fuzz_seeds.json` 取新种子，跑 `fuzz.ts --n 3000` 常规档、`--gc-audit=stress` 档与 `--gc-fault` 档（全开 `EXCLUSIVE_VIOLATION` 守卫），均 **0 健全性缺陷、0 审计缺陷、0 R5b**。
4. **撤回变异（导出副本上做，每刀必红，任务日志逐刀记输出行）**：
   - **M1**：关闭 `jrt` 标签栈对已压栈父标签访问的校验，确认 `Q01d` 绕检双独占写预言机单测漏报 `EXCLUSIVE_VIOLATION` 变红；
   - **M2**：关闭可恢复故障拆除路径上的标签弹栈，确认故障恢复后复借单测误报 `EXCLUSIVE_VIOLATION` 或泄漏守卫变红；
   - **M3**：关闭 `jrt` `split_at_mut` 不相交子标签拆分（让两分量沿用同一父标签互斥），确认 `l[0] = 10; r[0] = 20` 合法执行用例误报 `EXCLUSIVE_VIOLATION` 变红；
   - **M4**：撤回 `formal/JennyCore/Predicates.lean` 或 `f1_predicates.json` 中 `mut []T` 谓词行，确认 `E42` 变红。
5. `node tools/preflight.ts --task T-20261204-p38-2-jrt-oracle-and-formal --base origin/develop` 退出码 `0`；补齐任务日志与本单末尾 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **运行期预言机真有效性核验**：直接在导出副本的 `jrt` 构造绕过静态检查的 `Q01d` 双独占写、父绑定重读、只读降级期写入、以及故障抛栈后复借场景，确认 `EXCLUSIVE_VIOLATION` 真触发且零误报、零标签泄漏；
- **形式化与知识包核验**：确认 `formal/` Lean 证明无 `sorry`/跳检、`E42` 与编译器 `predicates.ts` 1:1 匹配；抽检 `SKILL.md` 与 `jenny_syntax_card.md` 无过时 `mut s: []T` 写元素或 `var s = v.as_slice(); s[0] = 1` 旧写法；
- **全案收官**：验收通过时将 `P-38` 卷首、`proposal/README.md` 更新为“已验收”，并勾选 `todo.md` §4.2 `Phase 1.1-G4a`。

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标连写 `Agent: agy-code`、`Task: T-20261204-p38-2-jrt-oracle-and-formal` 与 `Co-Authored-By`（勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执。
