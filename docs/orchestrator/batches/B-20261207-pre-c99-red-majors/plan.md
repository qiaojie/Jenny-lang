# 批次 `B-20261207-pre-c99-red-majors` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-pre-c99-red-majors | C99-0 前红牌清零单：关闭 🔴 D381 + 🔴 D386 并顺带收口 🟡 D387 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 3/7） | orch/T-20261207-pre-c99-red-majors | [交接单](../../../handoff/T-20261207-pre-c99-red-majors.md) · [流水](runs/T-20261207-pre-c99-red-majors.md) |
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
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261207-pre-c99-red-majors · C99-0 前红牌清零单：关闭 🔴 D381 + 🔴 D386 并顺带收口 🟡 D387

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：总 26m38s（Agent 26m38s + 测试 0s）
- **累计 Token 与费用**：agy 611.3k · claude 2.06M ($1.64)
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-pre-c99-red-majors.md) · [交接单](../../../handoff/T-20261207-pre-c99-red-majors.md) · [详细流水](runs/T-20261207-pre-c99-red-majors.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
