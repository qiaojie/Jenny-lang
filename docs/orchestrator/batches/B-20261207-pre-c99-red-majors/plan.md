# 批次 `B-20261207-pre-c99-red-majors` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-pre-c99-red-majors | C99-0 前红牌清零单：关闭 🔴 D381 + 🔴 D386 并顺带收口 🟡 D387 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261207-pre-c99-red-majors | [交接单](../../../handoff/T-20261207-pre-c99-red-majors.md) · [流水](runs/T-20261207-pre-c99-red-majors.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：在启动 `M0.2.3` 首版同步 C99 后端（`C99-0`）之前，一次性关闭全仓仅剩的 **2 条开放 🔴 Major** 健全性漏洞，并顺带收口 1 条同区 🟡 Minor，使全仓重新回到 **开放 🔴 Major = 0、在用 `Txx` = 0、`FMxx` = 0** 的干净基线，同时为 `v0.3 M0.3.1` 的 `SmallVec<T, const N>` 扫清障碍。
- **本单具体修什么（3 项均为根本解决，零规范变更）**：
  1. **🔴 [`D381`](../../../../ledger/compiler.md#d381)（`new gc` 与局部 `gc`/`gc?` 标注装入视图结构体漏报 `E0203`）**：目前函数体内局部绑定的视图容器校验误放在 `if (isViewTy(ty))` 分支内部，且 `decl_check` 在函数体内跳过 `gc` 校验，导致 `Vec` 切片或 `new stack` 产出的 `mut []T` 可以装进 `gc` 对象逃逸，运行期触发 `[STALE_REF]`。本单统一收拢到唯一检查入口，完整覆盖 `new gc` 构造与局部 `gc`/`gc?`/`heap?` 标注，同时保住 `gc dyn` / `gc fn` 合法擦除载体不被误拒。
  2. **🔴 [`D386`](../../../../ledger/compiler.md#d386)（用户常量泛型结构体 `impl<T, const N: isize>` 方法在借用检查中全量漏检）**：目前 `borrow_cfg` 在收集 `implTps` 时把 `const` 泛型形参过滤掉了，导致 `selectMethodSig` / `selectOperator` 的模式匹配对 `<T, const N>` 全部返回 `null`，使得 `mut self`（`E0106`）、`own self`（`E0211`/`E0201`）和返回视图冻结（`E0202`）全部跳过，默认模式直接触发 `[STALE_REF]` 与 `[READ_MOVED]`。本单统一将 `const` 泛型形参纳入 `borrow_cfg` / `ownership_checker` / `effect_inferencer` 模式匹配与普查，根除漏检。
  3. **🟡 [`D387`](../../../../ledger/compiler.md#d387)（返回 `mut []T` / `mut dyn` 的函数带 `ensures` 后置条件时误报 `EXCLUSIVE_VIOLATION`）**：`gen.ts` 为 `ensures` 生成的临时 `result` 作用域在 `rt.exit` 退出时提前释放了返回值携带的独占借用标签，导致合法调用方读写返回切片立刻触发假故障。本单在返回契约路径正确保留返回值的独占标签移交给调用方，并保证契约失败拆栈或调用方结束时正常归还无泄漏。
- **明确不做什么**：不改语言规范卷与四大真值源；不处理 `--allow-vnext` 下的 `D385`（已排入 `v0.3 M0.3.1` `FFI-1`）、`D126 ②` 及无关 Minor；不碰 C99 后端与 `library/std/`。
- **开跑时机与并发防撞**：本单会改动 `compiler/src/verify/decl_check/` 与 `borrow_cfg/`，**请等当前在跑的 `B-20261205-slice-c-solver`（`C-3`、`C-4`）全部合入并推送 `origin/develop` 后，再启动 `node tools/orchestrator.ts run B-20261207-pre-c99-red-majors`**（与 `Orch-Std-4` / `std` Wave 1A 零文件重叠，可完全并行）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-07 08:19:02 +09:00）

- **做了什么**：已完成 C99-0 前两项红牌缺陷（D381 托管堆装视图结构体漏报、D386 常量泛型结构体方法借用检查漏检）与 D387（带后置契约返回独占视图误报冲突）的第 0 步调研、根治设计卡与全仓影响面预扫。三项问题都在干净基线上逐一复现并在导出副本上用原型验证通过，同时顺手揪出了常量泛型约束实现漏命中精确视图流、跨包常量泛型析构效果漏传导以及同源堆装箱漏报等一并可根治的同类触点。目前零待用户拍板事项，全仓 8367 份文件仅目标红牌探针转为正确拒绝、无任何正例误拒，待核对线确认两份既有反例预期同步与方案细节后即可进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 23m28s · 测试耗时 0s · Token 611.3k（in 488.8k / out 122.4k / think 67.3k / cache 23.65M） · 1 轮
- **相关产出**：提交 `001c25e1` · [docs/log/tasks/T-20261207-pre-c99-red-majors.md](../../../log/tasks/T-20261207-pre-c99-red-majors.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-07 08:22:20 +09:00）

- **做了什么**：这一步只审实施方的修复方案，没有改代码。三个问题的根因都找对了：D381 是函数体内外两套判定各管一半导致漏报，方案是把规则收回一处统一检查，这和规范 R02 §8.2 的矩阵一致；D386 是常量泛型参数被过滤掉导致方法匹配失败；D387 是后置契约作用域退出时误释放了返回值的独占标签。我实测确认三处基线问题都能复现，并额外发现“new gc W { x: 切片 }”这种由推断得出视图类型实参的写法基线同样漏报，所以要求实施方一并补用例；另外提醒 implId 那处顺手修复其实会影响所有带约束的固有 impl，不止常量泛型，需要补探针确认没有新放行。方向和结构都对，按“带补充点放行”进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m10s · 测试耗时 0s · Token 2.06M（in 48 / out 17.8k / think 9.7k / cache 1.93M） · $1.64 · 26 轮
- **相关产出**：提交 `c6e928c2` · [docs/handoff/T-20261207-pre-c99-red-majors.md](../../../handoff/T-20261207-pre-c99-red-majors.md)

#### 步骤 3：编码与自检（2026-12-07 08:54:09 +09:00）

- **做了什么**：已完成 C99 后端开工前的最后两项严重内存安全缺陷（视图逃逸进堆上 GC 对象、常量泛型结构体上的方法所有权与借用检查失效）及后置条件返回可变视图时锁被提前释放的问题，三处均为根本修复，没有引入任何临时补丁或平行判定表。全部 48 项编译器全量回归、3000 轮新种子常规与高压模糊测试、以及 5 项撤回变异自检均已实测通过且零健全性缺陷，现已移交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 20m35s · 测试耗时 11m9s · Token 401.0k（in 320.0k / out 81.1k / think 19.3k / cache 15.89M） · 2 轮
- **相关产出**：提交 `01f4d5a1` · [docs/log/tasks/T-20261207-pre-c99-red-majors.md](../../../log/tasks/T-20261207-pre-c99-red-majors.md) · [docs/handoff/T-20261207-pre-c99-red-majors.md](../../../handoff/T-20261207-pre-c99-red-majors.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-07 08:54:27 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 eeb03cf4 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261207-pre-c99-red-majors。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 12s
- **相关产出**：提交 `5ed7bce2`

#### 步骤 5：验收前合并基准并解冲突（1 个文件）（2026-12-07 09:00:20 +09:00）

- **做了什么**：这一步只做了合并：把最新的 develop 合进本单分支，只有问题台账里相邻的两行起了冲突。D381 用本单的版本，因为本单已修好这个问题，状态是“待验收”；D382 用 develop 的版本，因为 develop 修好了表格里一个竖线没转义导致断列的问题。两边改动的代码文件没有重叠，合并后一致性检查、类型检查和 48 项回归全部通过。正式验收结论等主控在这笔合并提交上跑完全量测试后再给。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m45s · 测试耗时 0s · Token 312.8k（in 18 / out 3.5k / think 362 / cache 269.0k） · $0.45 · 10 轮
- **相关产出**：提交 `9c64a7ea`

#### 步骤 6：独立验收（PASS_WITH_NOTES）（2026-12-07 09:26:07 +09:00）

- **做了什么**：三个问题都修到了根上：gc/heap 装视图结构体的漏报改成全部由一处统一检查；带常量参数的泛型结构体上，方法的借用检查不再被跳过；带 ensures 契约的函数返回独占切片时，不再误报借用已释放。我另写了 39 个对抗探针（D381 19 个、D386 17 个、D387 3 个）对照新旧两版：旧版漏放的写法新版全部拦下，正常写法照常运行，开放的红牌问题因此清零。验收中顺带发现两个旧版就有的小问题，已登记 D394、D395，不是这次引入的。其中 D394 需要你定个规则：返回独占切片的函数，契约里能否直接读原容器（检查器放行，但运行时报冲突）。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 20m29s · 测试耗时 5m15s · Token 12.44M（in 156 / out 75.6k / think 22.5k / cache 12.18M） · $5.42 · 80 轮
- **相关产出**：提交 `3bf20e91` · [docs/tests/2026-12-07_pre_c99_red_majors_acceptance.md](../../../tests/2026-12-07_pre_c99_red_majors_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_acceptance_probes/README.md)（共 67 个探针文件） · [docs/handoff/T-20261207-pre-c99-red-majors.md](../../../handoff/T-20261207-pre-c99-red-majors.md)

#### 步骤 7：合入本地 develop 并关闭（2026-12-07 09:26:10 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（0b0d56ef，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `0b0d56ef`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261207-pre-c99-red-majors · C99-0 前红牌清零单：关闭 🔴 D381 + 🔴 D386 并顺带收口 🟡 D387

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h30m（Agent 1h13m + 测试 16m36s）
- **累计 Token 与费用**：agy 1.01M · claude 14.82M ($7.52)
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-pre-c99-red-majors.md) · [交接单](../../../handoff/T-20261207-pre-c99-red-majors.md) · [详细流水](runs/T-20261207-pre-c99-red-majors.md)
- **需你留意的任务事项（共 13 项）**：
  - 连带修复 borrow_cfg/build.ts:1697（Pass 2 coreImplId 补齐 canonImplBoundsSuffix）作用于所有 forType 为空且带泛型约束的固有 impl（不止常量泛型），已补非常量泛型反例 E0202-N157 与正例 E0202-P33 验证且全仓 8367 文件 impact_scan 新增接受为 0。
  - 移除 D381 的 inFnWithBody 平行分流后，有体函数签名位与 .jni 及 Lean 4 预言机 mat.heap.opt.dyn 口径完全一致，已同步更新 E0302-N1.jn、E0515-N40.jn（impact_scan 归入内容不同）及 compiler/tests/sema/syntax_tests.ts:579 的断言；skip_gate 原 E0203-container 能力计数随删除 checkViewContainer 归零。
  - D386 同步覆盖 effect_inferencer.ts 常量泛型形参位置对齐与 unifyImplTarget 常量匹配，顺手修复了跨包 ConstRes<4, i64>.drop 效果传导漏报 E0204 的同源缺陷（已由 flow_summary_tests T63 锁定）。
  - 编码期观察到一处与本单无关的既有基线现象：在 trait 默认方法体中调用返回 void 的同 trait 方法（如 fn reset(mut self)）时，decl_check/unprovable.ts 的 fillExtOpaque 会在已接受单文件上触发 E0345/external-without-unloaded-import 跳过（返回非 void 如 i64 则正常），特此告知留待后续 decl_check 排期关注。
  - 合并解冲突清单：唯一冲突文件 docs/ledger/compiler.md。D381 行取本单版本（状态“待验收”，去向 T-20261207-pre-c99-red-majors），D382 行取基准版本（`T ! (E1 \| AnyError)` 竖线转义修表格断列）；没有撞号，也没有重复行。
  - 基准侧改动了 compiler/src 下多个文件（gen.ts、borrow_cfg/types.ts、ownership_checker.ts 等），和本单改动的源码文件没有交集，属于自动合并。正式验收时，D381、D386、D387 的修复需要在合并后的提交 9c64a7ea 上重新实测。
  - 新登记 D394（🟡，基线既有，与 D387 根因独立）：返回 mut []T 的函数若在 ensures 里不经 old 直接读宿主（如 result.len() == self.v.len()），check 零诊断，jrt 却报 EXCLUSIVE_VIOLATION 冲突读；规范 R05 §2.2 没有写明口径，需用户裁定后再决定改检查器还是改 jrt，可用 old(...) 绕开，P-39 SmallVec 契约要注意。
  - 新登记 D395（🟡，基线既有误拒）：具体常量 impl<T> CB<T, 4> 的方法，用具名常量 CB<i64, K> 或括号表达式 CB<i64, (2 + 2)> 调用时误报 E0339，建议随 P39-1 处理，届时一并核对 borrow_cfg constExprKey 按语法拼键的问题。
  - 撤回变异 V4：删掉 checkRefCtorInnerBoxable 的同行去重早退后，语料与全量 regress 仍 48/48，只有留出探针 H18 的 E0203 从 1 条变成 3 条；只影响重复诊断条数，不影响接受或拒绝，所以没有退回，已在 todo.md 登记补一条按条数断言的锁死用例。
  - effect_inferencer.unifyImplTarget 把常量位当通配，效果推导会多给候选边（偏保守），本轮探针未观察到误拒。
  - 统一归口后顺带消除一处基线误报：泛型形参名遮蔽外层视图结构体时，基线多报的 E0203 不再出现（只剩 E0316）。
  - 实施方告知的 trait 默认方法调 void 同 trait 方法产生 E0345 能力跳过的现象，验收线没有复核，也还没有登记台账。
  - 合并解冲突：唯一冲突文件是 docs/ledger/compiler.md，D381 行取本单版本，D382 行取 develop 的竖线转义版本。
<!-- ORCH:END:human_summary -->
