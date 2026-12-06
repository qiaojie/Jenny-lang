# T-20261207-pre-c99-red-majors：`C99-0`（及 `P39-1`）前红牌清零单（关 🔴 `D381` + 🔴 `D386` + 顺带 🟡 `D387`）

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261207-pre-c99-red-majors`](../orchestrator/batches/B-20261207-pre-c99-red-majors/plan.md) 唯一任务，**带第 0 步（`step0_required: true`）**。
- **开跑前置：** 须等串行批次 [`B-20261205-slice-c-solver`](../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（`C-3`、`C-4`）合入并推送 `origin/develop` 后启动，避免与切片 C 在 `decl_check/` 热点文件发生合并冲突。
- **目标与里程碑意义：** 本单合入后，全仓 [`docs/ledger/compiler.md`](../ledger/compiler.md) 开放 🔴 Major 将从 **2 条降至 0 条**（配合已清零的 `Txx = 0`、`FMxx = 0` 与已拍板 `P-12 v2.1`/`P-01 v2.2 §4`），正式满足 **`M0.2.3` 首版同步 C99 后端（`C99-0`）** 全部硬前置条件，同时清除后续 `v0.3 M0.3.1` `P39-1`（`InlineBuf` / `SmallVec<T, const N>`）的直接阻塞项。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261207-pre-c99-red-majors`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** 无规范变更（严格落实 [`R07`](../design/specs/reference/07_storage_classes.md)、[`R08`](../design/specs/reference/08_ownership_and_borrowing.md)、[`R09`](../design/specs/reference/09_views_and_origin.md)、[`R13`](../design/specs/reference/13_gc_and_managed_heap.md) 与 [`R14 §1.7.1`](../design/specs/reference/14_grammar_reference.md) 现行规范；若第 0 步发现任何规范口径二选一，立即写入 `## 待用户裁定项` 报 `NEED_HUMAN`，不擅自择一）。
- **落地的提案：** 无。
- **台账：** 关闭 **2 条 🔴 Major**（[`D381`](../ledger/compiler.md#d381)、[`D386`](../ledger/compiler.md#d386)）+ 顺带关闭 **1 条 🟡 Minor**（[`D387`](../ledger/compiler.md#d387)）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **逐条基线复现与根因落点核对**：在干净基线导出副本上复现全部 3 条台账，给出**单一权威定义处**的根治设计卡（零平行表、零按语法形状特判）：
   - **`D381`（`new gc` 构造与函数体内局部 `gc` / `gc?` 类型标注内层为视图结构体漏报 `E0203`，`jrt` 报 `[STALE_REF]`）**：
     - **复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn`（实测 0 诊断；`run --fn u_vec_drop` / `u_stack_loop` / `u_vec_realloc` 均报 `[STALE_REF]`）。
     - **已知线索核查**：
       1. `compiler/src/verify/decl_check/bounds.ts`（`checkRefCtorInnerBoxable` `:497–566`）：在 `inFnWithBody === true` 时刻意跳过 `heap`/`gc`/`arena` 的 `E0203`，注释称交由 `ownership_checker.checkViewContainer` 唯一报 `E0203`；
       2. `compiler/src/verify/ownership_checker.ts`（`:1948–1959`）：局部绑定里 `this.checkViewContainer(ty, st.span)` 被放进了 `if (this.isViewTy(ty))` 分支内部——而 `gc Box` / `gc? Box` / `gc? []i64` / `heap? Box` / `Vec<Box>` 外层并非视图，导致函数体内局部标注与表达式位 `new gc Box { ... }`（如直传实参/返回值/弃值位）全部漏检！
     - **结构收口要求**：核对 `bounds.ts:checkRefCtorInnerBoxable` 与 `ownership_checker.ts:checkViewContainer` 的唯一分工边界——要么统一收拢到 `decl_check` 唯一定义处（消除函数体内/外两套判定并避免与 `checkViewContainer` 叠报），要么同时封死局部绑定与所有表达式位 `NewExpr` / `TypeRef`；必须逐格覆盖：① `new gc Box` / `new gc? Box`（绑定位、实参位、返回位、丢弃位、分支控制流壳内）；② 局部标注 `val b: gc Box`、`var k: gc? Box = null`、`var k: gc? []i64 = null`、`var h: heap? Box = null`；③ `Vec` 切片与 `new stack` 产出的 `mut []T` 两种来源；④ 确认 `gc dyn` / `gc fn` / `heap dyn` / `heap fn` / `arena []T` 豁免项零误拒；⑤ 核查 `formal_diff` / `compiler/tools/formal_diff.gaps.json` 矩阵 `gc × view` 格是否同步覆盖（不改动 `D126 ②` 的 `shared`/`raw` 既有登记项）。
   - **`D386`（用户常量泛型结构体 `impl<T, const N: isize> S<T, N>` 实例方法在 `borrow_cfg` 未绑定 `const N` 致 `ownership_checker` 全量漏检 `mut self`/`own self`/`FlowImpl`，`jrt` 报 `[STALE_REF]`/`[READ_MOVED]`）**：
     - **复现**：按 [`docs/ledger/compiler.md#d386`](../ledger/compiler.md#d386) 构造最小 `ConstBuf<T: NonView, const N: isize>` 探针（含 `clear(mut self)`、`consume(own self)`、`as_slice(self) -> []T`），在基线确认三类违例（`ro.clear()` 漏 `E0106`、双 `ro.consume()` 漏 `E0211`/`E0201` 致 `[READ_MOVED]`、活跃切片期 `b.clear()` 漏 `E0202` 致 `[STALE_REF]`）均 0 诊断放行。
     - **已知线索核查**：
       1. `compiler/src/verify/borrow_cfg/build.ts`（`:1585` `const implTps = item.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name)` 等多处）主动过滤掉了 `isConst` 形参；
       2. `compiler/src/verify/borrow_cfg/types.ts`（`selectMethodSig` `:1113`、`selectOperator` `:1150`/`:1160`、`:113`、`:1176`）与 `compiler/src/core/types.ts`（`matchCorePattern`）在匹配 `ConstBuf<i64, 4>` 与 `ConstBuf<T, N>` 时因此失败返回 `null`；
       3. 须同步普查 `borrow_cfg/build.ts`、`borrow_cfg/types.ts`、`ownership_checker.ts` 与 `effect_inferencer.ts` 中**全部** `filter((tp) => !tp.isConst)` / `implTps` / `matchCorePattern` 触点（包括固有方法、trait `impl` 方法、trait 默认方法、算符重载、自定义 `drop` 效果推导、跨模块导入/限定与泛型套常量泛型如 `Wrap<ConstBuf<T, N>>`），确认常量泛型形参在模式匹配与类型替换中统一处理且不把常量实参误当类型形参代入类型槽。
   - **`D387`（返回独占视图 `mut []T` / `mut dyn` 的函数带 `ensures` 后置契约子句时，`jrt` 退出契约作用域提前释放返回切片的独占标签，误报 `EXCLUSIVE_VIOLATION`）**：
     - **复现**：构造含 `pub fn as_mut_slice(mut self) -> mut []T ensures true { return self.v.as_mut_slice() }`（及返回 `mut dyn` 带 `ensures`、可失败 `-> mut []T ! E ensures true`）的最小探针，在基线确认 `check` 0 诊断而 `run` 报 `EXCLUSIVE_VIOLATION: 经已释放的独占借用标签`。
     - **已知线索核查**：`compiler/src/backend/js/gen.ts`（`:2679–2690`）在 `f.ensures.length > 0` 时用 `rt.enter(); const r = rt.decl("result", v, false, st); ... rt.exit(st);` 把返回值装进临时 `"result"` 槽，退出时 `rt.exit`（`compiler/runtime/jrt.ts:2074–2082`）释放了 `v.exclTag`！
     - **结构收口要求**：在 `gen.ts` / `jrt.ts` 的返回契约路径统一复用既有的返回值独占标签豁免/借用语义（如 `result` 契约只读视图绑定不接管 `exclOwned` 或 `exit` 豁免返回值的 `exclTag`），同时核对：① 正常返回后调用方读写返回的 `mut []T` / `mut dyn` 及后续释放时标签仍精确归还（不泄漏标签、后续冲突仍正确触发 `EXCLUSIVE_VIOLATION`！）；② `ensures` 条件失败抛 `CONTRACT_VIOLATION` 拆栈时，返回值的独占标签与 GC 返回保根（`abortReturnOnFault`）正常清理无泄漏；③ `ensures` 中引用 `result` 与 `old(...)` 时行为一致。
2. **同类触点顺手核查**：检查 `D381`（其余同步引用构造器在函数体内局部标注/表达式位）、`D386`（`const N` 在 `enum` / `trait impl` / 算符 / 效果推导）、`D387`（`ensures` 作用域退出对普通借用 guard / `arena` 守卫 / `handle` 守卫返回值是否也有同类误释放）；若扫出范围外基线缺陷，领号登记不静默吞掉。
3. **`impact-predict`**：在导出副本上跑 `impact_scan.ts` 预扫全仓语料，确认 0 预测外回归（若存量误放行语料被 `D381`/`D386` 正确拦下，在设计卡逐条列出依据）。

## 1. 必读

- 台账卡片：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D381`、`D386`、`D387` 详情卡）
- 基线探针：[`docs/tests/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn`](../tests/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn)
- 现行规范：[`R07`](../design/specs/reference/07_storage_classes.md)、[`R08`](../design/specs/reference/08_ownership_and_borrowing.md)、[`R09`](../design/specs/reference/09_views_and_origin.md)、[`R13`](../design/specs/reference/13_gc_and_managed_heap.md)、[`R14 §1.7.1`](../design/specs/reference/14_grammar_reference.md)
- 关键源码：`compiler/src/verify/decl_check/bounds.ts`、`compiler/src/verify/decl_check/check.ts`、`compiler/src/verify/ownership_checker.ts`、`compiler/src/verify/borrow_cfg/{build,types,ir}.ts`、`compiler/src/core/types.ts`、`compiler/src/verify/effect_inferencer.ts`、`compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`

## 2. 要做什么

1. **根本修复 `D381`、`D386`、`D387`（2 🔴 Major + 1 🟡 Minor）**：严格按第 0 步核准设计卡落实，零临时补丁，不新增平行表或侧信道字段。
2. **补齐正反例语料与执行回归（反例一个分支一个文件）**：
   - **`D381`**：补 `spec_corpus/E0203/` 独立反例文件覆盖 `new gc Box`（绑定/实参/返回/丢弃位）、局部 `val b: gc Box`、`var k: gc? Box = null`、`var k: gc? []i64 = null`、`var h: heap? Box = null` 及 `Vec` 切片 / `new stack` 切片两种来源，并补对照正例（`gc dyn`、`gc fn`、`gc PlainStruct`）确认无误拒；按需补 `formal_diff` `gc × view` 格核对。
   - **`D386`**：补 `spec_corpus` 独立反例文件覆盖常量泛型结构体 `<T, const N: isize>` 上 `mut self`（`E0106`）、`own self`（`E0211` / `E0201`）、返回视图冻结（`E0202`）、trait `impl` 方法与算符重载，以及合法调用/消费/借用正例与 `E20` 运行测试（含跨模块导入场景与 `effect_inferencer` 效果传导用例）。
   - **`D387`**：在 `compiler/tests/runtime/exec_tests.ts`（`E20`）与/或 `jrt_tests.ts`（`E18`）补 `ensures` + 返回 `mut []T` / `mut dyn` / `mut []T ! E` 的正例（调用方读写通过、离开调用方作用域后标签正常归还、重复独占冲突仍准确触发 `EXCLUSIVE_VIOLATION`）与 `ensures` 失败触发 `CONTRACT_VIOLATION` 拆栈零泄漏对照。
3. **台账同步**：在 `docs/ledger/compiler.md` 将 `D381`、`D386`、`D387` 推进为“已修，待验收线关闭”（只追加状态轨迹）。

## 3. 不做什么

- 不改语言规范卷、四大真值源或生成物（除非用户第 0 步拍板要求）；
- 不处理 `D385`（`--allow-vnext` `raw` 脱壳穿透，已排入 `v0.3 M0.3.1` `FFI-1`）、`D126 ②`（`shared`/`raw` 既有登记项）及无关 Minor 项；
- 不改动 `C99` 后端或 `library/std/` 代码。

## 4. 完成标准

1. **优先使用主控自检**：代码与单测提交干净后运行 `node tools/orchestrator.ts verify`（显式 ≥ 15 分钟前台超时、返回前不动工作区），确认 `preflight --skip-closure`、47 项 `regress.ts` 与 `--catalog` 全绿；`impact_scan` 0 预测外变化；`npm run typecheck` / `tsc` 0 错误。
2. 3 条台账（`D381`、`D386`、`D387`）基线复现探针 100% 解决，无新增 `E34` `capability` 缺口，无新增补丁指标恶化（`patch_census` 记入日志）。
3. 从本批次 `fuzz_seeds.json` 取新种子跑 `fuzz.ts --n 3000`（常规档 + `--gc-audit=stress` 档），均 **0 健全性缺陷、0 审计缺陷、0 R5b**。
4. **撤回变异（导出副本上做，每刀必红，日志逐刀记录输出）**：
   - **M1（`D381`）**：撤回 `new gc` / 局部 `gc`/`gc?` 视图内层 `E0203` 校验，确认 `E0203` 新增反例全红；
   - **M2（`D386`）**：撤回 `borrow_cfg` 对 `const` 泛型形参的模式绑定（还原 `!tp.isConst` 过滤），确认常量泛型 `E0106`/`E0211`/`E0201`/`E0202` 回归全红；
   - **M3（`D387`）**：撤回 `gen.ts`/`jrt.ts` 对 `ensures` 返回值独占标签的保活处理，确认 `ensures` + `mut []T` / `mut dyn` 执行回归报 `EXCLUSIVE_VIOLATION` 变红。
5. 补齐任务日志 `docs/log/tasks/T-20261207-pre-c99-red-majors.md` 与本单末尾 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`），仅提交文档改动后交由 `PREFLIGHT` 秒级闭环校验。

## 验收线核查要点（给 `claude-acceptance`）

- 编写五维留出对抗探针（本地、成员导入、模块限定、同名异源、配对 `.jni/.jn`）：
  1. **`D381`**：`new gc` 装入嵌套视图结构体/泛型别名展开后的视图结构体/元组含视图/`new stack` 产出的 `mut []T`；控制流壳（`if`/`match`）与表达式直传位；`gc?` 与 `heap?` 局部未初始化/赋 `null`；确认 `gc dyn` / `gc fn` 无误拒；
  2. **`D386`**：多常量形参 `<T, const N: isize, const M: isize>`、常量位置在前 `<const N: isize, T>`、trait `impl` + trait 默认方法、算符重载、`FlowImpl` 跨函数返回视图冻结、`effect_inferencer` 效果传导，验证无 `jrt` 违例；
  3. **`D387`**：`ensures` 返回 `mut []T` / `mut dyn` / `mut []T ! E`（含 `result.len() > 0` 与 `old(...)` 引用），验证调用方修改生效、释放后独占锁真正解除（非永不释放泄漏），且 `ensures` 失败拆栈无标签/根残留；
- 核查每项修法均为根本解决（无平行判定、无特判补丁）；验收通过时将 `D381`、`D386`、`D387` 标为“已验收”，核对全仓开放 🔴 Major 正式归零（`= 0`），解锁 `M0.2.3` `C99-0`！

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标连写 `Agent: agy-code`、`Task: T-20261207-pre-c99-red-majors` 与 `Co-Authored-By`（勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执。
