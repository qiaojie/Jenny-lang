# T-20261204-p38-2-jrt-oracle-and-formal：`P-38` 第 2 步收官（`P38-2`）—— `jrt` 独占标签栈预言机（`EXCLUSIVE_VIOLATION`）、四张微矩阵双轨留出全锁、形式化 `E42` 同步与编码知识包刷新

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261204-p38-mut-slice`](../orchestrator/batches/B-20261204-p38-mut-slice/plan.md) 第 2 单（收官单，**依赖 `T-20261204-p38-1-mut-slice-core` 合入**），**带第 0 步（`step0_required: true`）**。
- **分支和起点：** 编排器在 `P38-1` 合入 `develop` 后，从最新 `origin/develop` 自动创建 `orch/T-20261204-p38-2-jrt-oracle-and-formal`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** A 级已拍板提案收尾落地（第 2/2 步：在 `next/08` 与 `library/builtin/` 登记可恢复运行期故障码 `EXCLUSIVE_VIOLATION` / `FaultCode.ExclusiveViolation`，跑 `diag-sync` 与 `builtin-sync`，同步 `formal/` 与 `regression_catalog.md`）。
- **落地的提案：** [`P-38 v2.2`](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)（全案 2/2 步收官，落实 `P38-Q16=A`、§4.2、§5 四张微矩阵、附录 A.9 双轨探针锁死与 §7.2 `P38-2`；完成后将 `P-38` 卷首状态与 [`proposal/README.md`](../design/specs/proposal/README.md) 更新为“实施完成，待独立验收”，验收通过后追加“已验收”）。
- **台账与规划联动：** 清零 `P38-1` 期间可能暂登的 `formal_lags` `FMxx` 条目；同步完成 [`todo.md`](../plan/todo.md) §4.2 `Phase 1.1-G4a`（编码知识包 `SKILL.md` 与 `jenny_syntax_card.md` 同步刷新，合并 `Builtin-Prep-1`～`3` 与 `P-38` 全部新规则）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **`jrt` 独占借用标签栈与故障拆除设计卡**：
   - 明确底层缓冲载体（`Vec` 堆缓冲、`[N]T` 栈槽、`new stack` 帧缓冲、`mut dyn` 指向的宿主 `Cell`）上独占借用标签栈的数据结构与区间模型：
     - 创建独占视图（`as_mut_slice`、`new stack`、`arena(mut) []T.get_mut`、`mut dyn` 擦除）与独占重借（`slice_mut`、绑定重借、传参重借、闭包捕获）如何分配全局单调 `tag_id` 并压栈；
     - `split_at_mut` 如何将父区间 `[start, end)` 原子替换为互不相交的两个子标签 `[start, start+mid)` 与 `[start+mid, end)`（保证合法并发读写 `l[0] = 1; r[0] = 2` 不误报，越界/父标签滞留写立报 `EXCLUSIVE_VIOLATION`）；
     - 共享只读降级（`mut []T ⪯ []T`、`for x in m`、`m[0].as_slice()`、`val d: dyn Tr = m`）如何登记读冻结计数，使绕检写入立即报 `EXCLUSIVE_VIOLATION`；
     - **故障拆除安全（关键！）**：函数正常退出、提前 `return`、`?` 传播、以及可恢复故障抛栈（含 `checkFaultLeaks` 全量开启态！）时，如何确保全部已压入的独占标签与读冻结标记 100% 确定性弹栈，零标签泄漏、零误伤后续恢复路径！
2. **四张微矩阵与双轨探针覆盖缺口审计**：逐格核对提案 §5 四张微矩阵与 `docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/` 16 个探针，列出 `P38-1` 尚未覆盖的组合格（尤其是 `Q01`～`Q13` 的 `mut []T` + `mut dyn` 双轨对照、跨模块 `FlowContract`、`type` 别名展开、`mut []? T` 窄化锁、`dyn` 擦除转发、闭包多跳、`split_at_mut` 递归再拆与纯库包装函数）。
3. **形式化与知识包增量盘点**：核对 `formal/JennyCore/Predicates.lean`、`formal/vectors/f1_predicates.json` 与 `formal_lags.md` 的精确改动面，以及 `.agents/skills/jenny-coding/SKILL.md` 和 `benchmarks/eval/jenny_syntax_card.md` 待刷新章节。

## 1. 必读

- 提案与附录：[`docs/design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md`](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md) §4.2、§5、§7.2、附录 A.9、附录 F（`P38-Q16=A`）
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
   - 将 `docs/design/archive/v0.2-acceptance-probes/2026-12-03_p38_review_probes/` 中的 `Q01`/`Q01c`/`Q01d`/`Q02`/`Q04`/`Q05`/`Q11` 全部以 `mut []T` 版与 `mut dyn` 版双轨固化进 `spec_corpus/`（全报 `E0106`/`E0202`/`E0515`），`Q06` 固化为 `split_at_mut` 解构可写正例；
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

## 第 0 步核对补充（claude-acceptance，2026-12-04）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【答复确认项 1】同意 16 槽位方案：Lean SlotName 与 formal_diff.ts 的 PRED_SLOT_NAMES 都追加 isExclusiveView（exact3 极性，.param 返回 .no，配合 GroundSubst 携带 ¬IsExclusiveView 不变量）；formal_diff 编译器侧这一槽调用 predicates.ts 的 isExclusiveViewType。
- 【答复确认项 2】同意把 references/memory_domains.md 和 references/builtins_and_stdlib.md 一并刷新：tools/orchestrator/context_packer.ts 的 FULL_SKILL_REL_PATHS 会把这两份连同 SKILL.md 一起整包注入编码代理，必须同口径。
- 【答复确认项 3】同意 corpus.ts#isBad 把 fault=EXCLUSIVE_VIOLATION 判为 bad，并且绝不进 EXPECTED_INJECTED_FAULTS；ref_exec 的 CAPTURE_TAGS 与 ARENA_CAPTURE_TAGS 同步增列。fuzz_ops_tests 断言默认参数和 acceptExpectedFaults:true 两种情况下 unitOutcome 都是 bad。
- 【答复确认项 4】按 implementation_sop.md §5 执行：实施线的 G4 只跑全量 regress 和 --catalog，不带 --full、--with-cli。新增 spec_corpus 语料文件不属于例外（例外只限改 tools/spec_corpus.ts、regress.ts、state_reset.ts、state_scan/state_guard 或检查器模块级状态）；--full 由验收线跑，--with-cli 在合入 develop 前跑。交接单 §4 #2 以此为准。
- 【demote 重名必改】jrt.ts:6204 已有 demote(place, site, mutable=false)，它负责 [N]T 取切片和 mut 视图平降，gen.ts:1452（只读 TypeSlice 的 coerce）、gen.ts:2158（切片形参入槽，带 mutable）以及 jrt.ts:7391、9151-9152（as_slice/as_mut_slice）都在调用。设计卡里的 rt.demote(src, site, nullable) 不得复用这个名字并改变第三个参数的含义。二选一：(a) 在现有 demote 内按“源是否带标签、目标是否 mutable”分派出建根标签、mut 子标签、read 子标签三种动作；(b) 新起一个不重名的 API。并在日志里把上述现有调用点逐个归类：建根、独占重借、只读降级。注意 demote 内的 {...v, mutable:false} 展开会把 exclTag 原样拷进只读视图，必须改成创建 read 子标签。
- 【标签唯一持有不变量】在设计卡 §0.2 补写并落实：每个存活标签只由一个值槽持有。View/Dyn 在 JS 层被复制（use/copy/lread/tmp/stabilize/ownArg/Some 与元组包装/解构/match 与 if is 窄化绑定/return transit/envCell）时，要么转移（源槽不再释放），要么独占重借或只读降级生成新子标签，不允许两个槽共享同一个标签对象。否则 owned=false 槽（如 dynBinds）释放时会误杀仍在用的标签，制造假 EXCLUSIVE_VIOLATION。另须补明 `if opt is some(m)` 和 match 窄化 mut []? T 时为 m 建 mut 子标签，if/match/?? 合流产物按“块出口释放后重挂”处理。
- 【拆除与内部读者豁免】可恢复故障拆除期间（teardownFaulting、discardScopesAndTempsTo、exit 的 finally 链），宿主 drop 或写的独占校验不得再抛 EXCLUSIVE_VIOLATION，否则会升格成 FAULT_DURING_TEARDOWN。做法二选一：先按水位批量释放本帧已压入的标签，再拆宿主；或在拆除态下跳过宿主根校验。rt.probe、GC mark/trace、审计快照、profiler、leaks 这类内部读者一律不走 checkExclAccess。driveEx 内层作用域的改造保留，并补上 sampleValue 构造 mut []T / mut dyn 实参时的根标签建立与释放。
- 【arena 载体口径】P-38 §4.2 列的载体只有 Vec 堆缓冲、[N]T 槽、new stack 帧缓冲和 mut dyn 宿主 Cell，arena 宿主侧已有 next/04 §4.2 的 active_slice_muts 语义（默认轨返回 ArenaError.Borrowed，@safe 直访报 RUNTIME_BORROW_VIOLATION）。ArenaChunk 不另建与 active_slice_muts 重复的宿主根检查表，arena 宿主访问的判定和结果码保持现状，EXCLUSIVE_VIOLATION 不得抢先；get_mut() 产出的 mut []T 只在视图间的重借、split、降级上走标签树。
- 【形式化取值更正，必改】编译器 15 槽谓词不区分 TypeSlice 的 mutable 位，dyn 也不区分 mode（predicates.ts 第 446/479/515 行分别是 treeOnly/domainBound/mayContainStrongGc：TypeSlice 取元素的值，TypeDyn 恒为 YES）。因此 Lean 中 .mutSlice t 在全部 15 个既有槽上必须等于 .slice t（treeOnly t、domainBound t、mayContainStrongGc t 等），.mutDyn 必须等于 .dyn（treeOnly/domainBound/mayContainStrongGc 都为 true）。设计卡 §0.4 写的 treeOnly=false、domainBound 恒 true、.mutDyn 的 mayContainStrongGc=false 与编译器不符，会让 E42 变红，须改正。isExclusiveView 须按 predicates.ts:828-851 一比一沿真实 STy 构造子传播：.prod、.opt、.result、.array、.vec 与结构性内建、.struct/.enum 字段折叠为“或”，heap/gc/handle/borrow/arena 等引用构造器为 false；不要用设计卡里的 .tuple/.nullable 这类不存在的名字。
- 【语料预期码以编译器实测为准】§0.3 的新增锁一律先在基线跑 CLI 确认实际诊断码再落盘，实测与规范不一致的格子登记台账，不改检查器（交接单 §3）。已实测：mut []T 回退调用 []T 的 mut self 扩展方法报 E0339（不是 E0312）；impl mut []i64 {…} 报 E0105（next/00 的 ImplDecl 目标位只收 TypePath，与提案微矩阵 2 写的 E0513 不一致），这一格不锁 E0513，把规范内部不一致登记为待裁定缺口；mut []? T 窄化臂内写 opt 报 E0202、读 opt（val k = opt）同时报 E0202+E0106，与设计相符。
- 【规范触点补漏】core/04_errors_and_effects.md 约第 494 行写着“全部 16 个非退役故障名……FaultCode（逐个列名）”，新增 ExclusiveViolation 时同批改成 17 并补上列名；FaultCode 变体追加在末尾（GcCycleLeakDetected 之后），不打乱既有判别值。next/08 §4 新行的来源列写 P-38 §4.2 / Q16，并注明这是 jrt 参考执行的预言机故障、C99 后端不发射，级别按交接单定为可恢复（与 RUNTIME_BORROW_VIOLATION 同级）。顺带核对 builtin_sync.ts 的 FAULT_CODE_NAME_MAP（现有 15 项，未含 GcCycleLeakDetected），新增项要映射进去，既有缺项只在日志里说明，不顺手扩改。
- 【知识包与登记】文法里没有块语句，缩窄独占借用优先教“行内临时值传参”（如 sort(v.as_mut_slice())）或“抽成小函数”，`if true { … }` 只作为兜底写法提及，不当成惯用法推广。登记两条台账：①编译器 E0106/E0202 的修复建议推荐不存在的裸块 `{ ... }`（ai_friction 或 compiler 台账，关联 P38-Q14）；②提案微矩阵 2 的 E0513 与 next/00 ImplDecl 文法不一致（待用户裁定的规范缺口）。
- 【运行期影响预测】impact-predict 只覆盖静态诊断。日志里另列运行期预期变化：在 jrt_tests、exec_tests、fuzz_ops_tests 以及 ref_exec --neg 的既有基线里，凡是可写视图存活时访问宿主、原本断言 STALE_REF/UAF 的用例，逐条预测是否改报 EXCLUSIVE_VIOLATION（§4.2 规定宿主访问被覆盖区间时立即报），并给出处置口径，避免进入 ACCEPTING 后才发现。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方与日期：** `agy-code`，2026-12-04
- **详细记录与实测数据：** [`docs/log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md`](../log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md)
- **完成项：**
  1. **登记 `EXCLUSIVE_VIOLATION` 与 `jrt` 独占标签树预言机（`P38-Q16=A`）**：`next/08 §4`、`core/04`（16→17）、`library/builtin/marker.jni`（`FaultCode.ExclusiveViolation`）与 `builtin_sync.ts` 同步完成且四项 `*-check` 零漂移；`jrt.ts` / `arena_rt.ts` / `gen.ts` / `run.ts` / `corpus.ts` / `ref_exec.ts` 完整落地单持有者仙人掌栈标签树、`split_at_mut` 互不相交区间与兄弟重叠校验、只读降级读冻结、7 条销毁/故障拆除路径零泄漏豁免、`arena` 载体不抢占 `ArenaError`、`driveEx` 内层作用域释放、`J.fillArr` 临时托住源右值根治泄漏，以及 `fuzz` 健全性归类；补齐 `jrt_tests`（142）、`exec_tests`（188）、`fuzz_ops_tests`（21）。
  2. **四张微矩阵与附录 A.9 双轨锁死**：新增 33 条单分支 `spec_corpus` 语料（E16 3105 条，run 3083/3083），更新 `35_k0_axiom_examples.md`（+4 条 `A3-P5`/`A3-N10`～`N12`，E14 79 条 run 50/50）与 `regression_catalog.md`（`--catalog` 314/314 一致）。
  3. **形式化预言机（`E42`）同步清零**：`formal/JennyCore/Predicates.lean`、`formal/tools/audit_axioms.lean`（226/226 定理零 `sorry`/公理）、`formal/vectors/f1_predicates.json` 与 `compiler/tools/formal_diff.ts` 升级 16 槽位（新增 `isExclusiveView`），`formal_check.ts check --mode all` 全绿，`formal_diff.ts --no-formal-lags` 实测 `predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`，`docs/ledger/formal.md#fm2` 已更新为“已修，待独立验收”。
  4. **编码知识包刷新（`Phase 1.1-G4a`）、新台账与状态同步**：刷新 `.agents/skills/jenny-coding/{SKILL.md,references/memory_domains.md,references/builtins_and_stdlib.md}` 与 `benchmarks/eval/jenny_syntax_card.md`；取号新登记 `D378`（`compiler.md`）与 `G-54`（`spec_gap_ledger.md`）；更新 `P-38` 提案卷首、`proposal/README.md` 与 `docs/plan/todo.md` §4.2 为待独立验收。
- **核心验证结果：**
  - `compiler` 与 `tools` `typecheck` 均 0 错误；`docs_audit.ts` 退出码 0；四项 `*-check` 零漂移；
  - `cd compiler && node tools/regress.ts`：**46 / 46 项通过**（`--catalog` 314/314 一致）；
  - 三档 `fuzz.ts --n 3000`（种子 `180747008` 常规、`180747011` `--gc-audit=stress`、`180747010` `--gc-fault`）均 EXIT 0，0 健全性缺陷、0 审计缺陷、0 R5b（另 `180747009` stress 命中既有基线 `D377`，0 健全性缺陷）；
  - 导出副本四刀撤回变异 **M1～M4 全部变红**。

## 验收结论

- **结论：** 退回返工
- **验收线与日期：** `claude-acceptance`，2026-12-04；报告 [`docs/tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance.md`](../tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance.md)，探针 [`docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/)
- **通过部分：** 门禁（`regress --full --with-cli` 46/46、`--catalog`、`impact_scan` 预测外 0、`fuzz` 种子 `180747012` 0 缺陷、`formal_check` X1–X5、`E42` 133/238）全绿；绕检反例 15/15 报 `EXCLUSIVE_VIOLATION`；形式化 16 槽零 `sorry`；登记、语料、知识包到位。
- **退回原因（本单健全性缺陷 1 类）：** 检查器零诊断、基线 `jrt` 正常 `pass` 的合法程序，在本单 `jrt` 上误报 `EXCLUSIVE_VIOLATION`（12 个探针：`fp/F01`–`F10`、`ok/K02`、`ok/K04`），例如 `once(mut c) + c.x`、`first(v.as_mut_slice()) + v[0]`、`if first(v.as_mut_slice()) > 0 { v.push(1) }`。根因是语句级临时值上的标签活到整条语句结束，比检查器的借用区间长。
- **返工清单：** ① 让 `dyn` / `mut dyn` 实参重借、被消费的右值视图、`if` 条件临时值上的标签寿命对齐检查器的借用区间（返回值携带重借时随结果转移），按根本修法记录；② 把 F01–F10、K02、K04 加入 `exec_tests` 或可执行语料，断言计算值与零泄漏，并补 `match` 被匹配表达式、`if … is`、方法接收者变体；③ 为 `jrt.ts:1934` 只读降级标签禁写分支补直接单测（撤回变异 V1 当前漏测）；④ 返工后跑探针 `run.sh` 要求全部 OK，再跑全量 `regress` 与 `--catalog`。
- **台账与提案：** 结论为退回，没有追加“已验收”，不改 `P-38` 状态，不勾 `todo.md`。

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **实施方与日期：** `agy-code`，2026-12-04
- **详细记录与实测数据：** [`docs/log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md`](../log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md)（§5）
- **返工清单落实情况（全部为根本解决，零临时补丁）：**
  1. **临时独占/读冻结标签借用区间对齐**：在 `jrt.ts` 与 `gen.ts` 引入运行期 `temps` 水位原语（`tmark()` + `releaseTempExclFrom(mark, keep)` + `evalOperand(p, mark, site)`）及 `copy()` 独占所有权 `Loc` 转移，于全部调用（含 `dyn`/`mut dyn` 实参）、二元/下标/赋值/一元/转型/可选链操作数，以及 `if`/`match`/`if ... is`/`guard` 条件与被匹配表达式边界确定性释放临时独占/读冻结标签，同时将返回或绑定持有的重借子标签自动重挂至 `parent`/`carrier.roots`；通过 `hasLiveTempExclFrom` 守卫保证黄金 GC 事件流与 `profiler_tests` 零扰动。
  2. **回归锁补齐**：`exec_tests.ts`（188 → 191）新增 #189（`F01`–`F10`、`K02` 检定正例，断言实值与 `leakedExclusiveTags === 0`）、#190（多模块 `K04_mod_qualified` CLI 正例 + `match`/`if ... is`/`guard`/`.len()`/双向顺序/赋值与复合赋值正交变体）与 #191（`B02` 降级写/`keep(m)`/`id_dyn` 返回重借护栏/同调用双独占反例）。
  3. **V1 只读降级标签禁写分支直接单测与撤回变异**：`jrt_tests.ts`（142 → 143）新增 #143 直测 `jrt.ts:1934`（`accessTag.kind === "read" && mode === "write"`）及 `releaseTempExclCells` 重挂；导出副本禁用该分支令 `jrt_tests.ts` 与 `exec_tests.ts` 双双变红。
  4. **干净导出副本验收探针与全量门禁**：`git archive 56bfbb4e` 干净副本运行 `run.sh` **51 / 51 项（33 组探针）全部 OK**；`regress.ts` **46 / 46 项通过**（`E18` 143、`E20` 191、`E23` 健全性缺陷 0/0、`E42` 133/238 `formal_lags=0`）；`--catalog` 314/314 一致；`compiler`/`tools` `typecheck` 0 错误；`docs_audit.ts` 退出码 0。

## 复核结论

- **结论：** 已验收
- **验收线与日期：** `claude-acceptance`，2026-12-04；报告 [`docs/tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_rework.md`](../tests/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_rework.md)，探针 [`docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/)（本轮新增 `rework/`）
- **核对结果：** 首轮 12 个误报全部清零；本轮另写 15 个同类合法变体全部 `pass`，8 个携带重借的绕检反例全部报 `EXCLUSIVE_VIOLATION`；探针合计 89/89 OK。撤回变异 W1–W3 变红（含上轮漏测的只读降级标签禁写分支）；W4（`if` 条件释放）为兜底层，不判漏测。门禁 `regress --full --with-cli` 46/46、`fuzz` 种子 `180747013` 0 缺陷、`E42` 133/238。修法判定为根本。
- **收尾：** `FM2` 追加“已验收（根本）”；`P-38` 卷首与提案总表追加“已验收”；`D378`、`G-54` 保持开放；`todo.md` §4.2 `Phase 1.1-G4a` 复选框不在验收线可写范围内，留给合入后或波次出口补勾。
- **告知：** 写探针时命中已登记的基线缺陷 `D373`（`while f() is some(k)` 报 UAF），与本单无关，未重复登记。
