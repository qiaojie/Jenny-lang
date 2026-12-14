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
     - **复现**：`node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn`（实测 0 诊断；`run --fn u_vec_drop` / `u_stack_loop` / `u_vec_realloc` 均报 `[STALE_REF]`）。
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
- 基线探针：[`docs/design/archive/v0.2-acceptance-probes/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn`](../design/archive/v0.2-acceptance-probes/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn)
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

## 第 0 步核对补充（claude-acceptance，2026-12-06）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：放行】E0302-N1 的 expect 同步为 `E0203, E0302`：验收线实测基线在结构体字段位 `struct H { a: heap dyn Show? }` 已报 E0302+E0203，仅有体函数签名位因 inFnWithBody 跳过而少报，与 formal/vectors/f1_predicates.json `mat.heap.opt.dyn` 一致，属统一既有口径；E0515-N40 补 `E0203` 依据 R02 §8.2 `heap × 视图 ❌ E0203`（str 为视图），放行。两处改动须在日志与 impact-predict 中维持“内容不同”的说明。
- 【确认项 2 答复：放行，附失败关闭要求】同意删除 ownership_checker.checkViewContainer 及 alloc 分支（约 :5780）的平行 E0203 判定，统一归口 decl_check。但删除前必须补以下留出用例并入 spec_corpus/E0203（一分支一文件），确认删除后仍报 E0203（至少不得出现新增接受）：(a) 推断泛型实参 `struct W<T> { x: T }` + `val w = new heap W { x: v.as_slice() }`（基线唯一靠 alloc 分支报错）；(b) 同形 `new gc W { x: v.as_slice() }`（基线零诊断，D381 同源漏报，本单一并修复）；(c) 跨模块导入的视图结构体与经 `use … as` 重命名后的 `gc Alias`；(d) 具体关联类型投影 `heap X.Item`（Item = []i64）与 `impl` 内 `gc Self`（Self 为视图结构体）；(e) 闭包类型内层 `fn(gc Box)`。若 decl_check 合成类型对 (a)(b) 给出 unknown，必须失败关闭（报 E0203 或 E0515），不得静默放行；skip_gate 的 `E0203-container` 能力计数随删除归零需在日志记录。
- 【确认项 3 答复：放行】build.ts:1680 补齐 canonImplBoundsSuffix 满足 §4.3 四项门槛，纳入本单。但其作用域是所有 forType 为空且带约束的固有 impl（不止常量泛型）：须补一组非常量泛型留出探针 `impl<T: NonView> W<T>` 返回视图（`as_slice(self) -> []T`），反例确认活跃切片期 `clear()` 仍报 E0202、正例 0 诊断，并在任务日志“需留意事项（告知）”写明该影响面；PREFLIGHT impact_scan 中这类语料若出现任何 new_accept 须逐条说明。
- 【D386 触点普查补全】设计卡 FC-8 未列出 effect_inferencer.ts 的 :332、:366/:371（固有/trait impl 方法节点 mk 的 implTps 与 typeParams）、:386/:390（trait 形参）、:820/:822（dictArgs/implArgs 按长度相等才建映射，常量位是否计入长度须核实）、:1419（declArgMap 按位置跳过常量位），以及 build.ts:1262/:1367/:1424（BcFn/FnSig typeParams 按 FC-7 保留过滤）。实施日志须逐处列出“改/保留 + 理由”，确保常量位不会造成位置错位或长度不等而静默丢边。
- 【D381 语料构造】分支位反例不要用无标注绑定接 if 表达式（基线触发 E0311 噪声，见 d381_local_and_expr_gc_view.jn:13），改用实参直传 `take_gc(if flag { new gc Box {…} } else { new gc Box {…} })` 或 match 尾值等形态，保证每个反例文件只出现预期的 E0203。
- 【D387 补充】E20 正例里除 mut []T / mut dyn / mut []T ! E 外，补一例 ensures 引用 `result` 并在 ensures 表达式内对 result 做只读重借（如 `result[0] >= 0`）后，调用方仍能写入并在作用域出口后再次独占借用成功；另补一个反向对照：普通 `mut` 形参 / 闭包借用捕获槽（owned=false 但 preserveExcl=false）离开作用域后标签仍按原样释放（防 preserveExcl 误扩散）。M3 撤回变异按交接单执行。
- 【撤回变异补点】M1 除还原 inFnWithBody 分支外，再单独撤回 checkNewExprRules 对 checkRefCtorInnerBoxable 的调用一刀，确认 new gc / new heap 表达式位反例（含上述推断泛型 a/b）变红；M2 除还原 !tp.isConst 过滤外，再单独撤回 1680 的 suffix 一刀，确认带约束常量泛型 impl 的 FlowImpl 冻结用例（E0202）变红。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **提交**：`001c25e1`（第 0 步设计卡与探针）、`c5a5deb9`（`D381`/`D386`/`D387` 根本修复、25 条语料与单测/执行测试、台账与批次 `fuzz_seeds.json`）、`eeb03cf4`（对齐 `syntax_tests.ts` `E0302` 断言至 `D381` 与 Lean 4 口径），及随后纯文档收口提交。
- **修复概要（全部为根本解决，0 临时补丁、0 新平行表）**：
  - **`D381`**：删除 `decl_check/bounds.ts` `inFnWithBody` 分流与 `ownership_checker.ts` `checkViewContainer`/`alloc:5780` 平行实现，统一归口 `checkRefCtorInnerBoxable` + `walkTypes` + `checkNewExprRules`（`dedupSameLine` 防叠报）；补齐 `E0203-N69`～`N84` / `P17`（覆盖推断泛型 `new heap/gc W`、跨模块别名、具体关联投影、impl 内 `Self`、闭包参数位、`new stack` 切片、分支壳、`gc(weak)` 与 `gc dyn/fn` 正例），同步 `E0302-N1.jn`、`E0515-N40.jn` 与 `syntax_tests.ts:579`。
  - **`D386`**：`core/types.ts` 新增 `CoreType { kind: "const" }`；`borrow_cfg/build.ts` 保留 `TypeConstArg` 与 `isConst` 位置对齐（`FnSig`/`BcFn.typeParams` 仍按 FC-7 过滤），统一 Pass 1/2 `coreImplId` 约束后缀；`effect_inferencer.ts` 同步位置对齐与 `unifyImplTarget` 常量匹配；补齐 `E0106-N104/N105/P30`、`E0201-N86`、`E0202-N155/N156/N157/P33`、`flow_summary_tests` `T63` 与 `exec_tests` #199。
  - **`D387`**：`jrt.ts` `Cell` 增 `preserveExcl` 只读标志（默认 `false`），`gen.ts:2683` 仅为 `ensures` `"result"` 槽透传 `true`（失败拆栈仍由 `abortReturnOnFault` 释放）；补齐 `exec_tests` #200（含 `result` 只读重借、`old`、`mut dyn`、`mut []i64 ! E`、元组、普通 `mut` 形参/闭包借用捕获反向对照、`CONTRACT_VIOLATION` 零泄漏与 `--unchecked` 双独占冲突）与 `jrt_tests` #145。
- **提交态实测验证（`eeb03cf4`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 253.1s；`preflight` 通过、`impact_scan` 0 预测外变化、`regress` **48/48**、`regress --catalog` 一致、`skip_gate` `capability = 0`、`formal_diff` `133/133` + `238/238`）。
  - `patch_census.py`（`HEAD` vs `develop`）：`S=78 (+0) F=29 (+0) T=5 (+0) R=237 (+0) W=123 (+0) K=47 (+0) G=12 (+0)`。
  - 新种子模糊（`seed=618269000`, `n=3000`，登记于批次 `fuzz_seeds.json`）：常规档与 `--gc-audit=stress` 档均 2052 变异体、455,706 步、R5b **0**、健全性缺陷 **0/0**、审计缺陷 **0**。
  - 5 项导出副本撤回变异：`M1a`（杀 17 例）、`M1b`（杀 7 例）、`M2a`（杀 5 例）、`M2b`（杀 `E0202-P33` + `flow_summary_tests` T63）、`M3`（杀 `exec_tests` #200）全部精准杀伤。
- **台账更新**：`docs/ledger/compiler.md` 中 `D381`、`D386`、`D387` 已更新为“待验收”并追加状态轨迹。
- **详见任务日志**：[`docs/log/tasks/T-20261207-pre-c99-red-majors.md`](../log/tasks/T-20261207-pre-c99-red-majors.md)。

## 验收结论

- **结论：** 已验收
- **验收线 / 日期：** `claude-acceptance`，2026-12-07；验收对象：合并后提交 `9c64a7ea`（已合入 `develop` `6c8cd984`，冲突仅在 `docs/ledger/compiler.md`）
- **报告：** [`docs/tests/2026-12-07_pre_c99_red_majors_acceptance.md`](../tests/2026-12-07_pre_c99_red_majors_acceptance.md)
- **修法性质：** `D381`、`D386`、`D387` 均判为根本解决，没有新增临时措施。
- **门禁（主控实测）：** `regress --full --fast` 48/48；`--catalog` 一致；`impact_scan` 预测外变化 0；fuzz 种子 `618269001` 健全性缺陷 0/0、审计缺陷 0、R5b 0。
- **对抗验证：** 写了 D381 留出探针 H01–H19、D386 留出探针 K01–K17、D387 运行探针 R01–R03。凡期望拒绝的写法，新侧全部按期望码拒绝；正例全部零诊断，且运行断言通过。另做 4 刀撤回变异：V1、V2、V3 三刀精准杀伤；V4（同行去重）撤回后测试仍全绿，作为锁死缺口在告知里登记，不退回。
- **台账：** `D381`、`D386`、`D387` 已标“已验收”，`compiler.md` 开放 🔴 Major 归零。新登记两条基线既有缺陷：`D394`（`ensures` 直接读被独占借用的宿主，check 与 jrt 结论不一致，需先请用户裁定口径），`D395`（具体常量 impl 经具名或括号常量实参调用时误报 `E0339`）。
