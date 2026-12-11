# 批次 `B-20261211-std-bugfix-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig | 标准库清障包 2：根治 D458（std pkg 封装 E0504）、D460/AF6（前向引用 FlowImpl 误报 E0203）、D453（所有权裸名签名冲突）、D463（jrt 函数值与 std 私有同名冲突）与 D464（Trait 契约双后端织入） | — | agy-code → claude-acceptance | 实施中 | 待验收 | 编码与自检（进度 3/7） | orch/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig | [交接单](../../../handoff/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md) · [流水](runs/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig | 【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §5 规定实施方仅在触及 E16X_FUL | 低 | 已处理 | [issues/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md](issues/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md) | — |
| P02 | T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 第 1 条要求实施阶段因触及 package.ts、ownership、g | 低 | 已处理 | [issues/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md](issues/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md) | — |
| P03 | T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单写的 fuzz 号段是闭区间 [998320000, 998321000]，设计卡 | 低 | 待处理 | [issues/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md](issues/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md) | — |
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

- **背景与目标**：`B-20261211-s0-slice`（4/4 已合入）与 `B-20261211-std-bugfix-1` 验收期间共沉淀出 5 个直接影响标准库封装隔离、AI 盲写质量与 `import std.*` 用户的真实编译器缺陷，本批次聚为一单彻底根治：
  1. **`D458`**（`module/package.ts`，**直接阻塞 `std.slice` 升格 `Production`**）：补齐 `std` 包跨包导入的 `vis = "pkg"` `E0504_UNEXPORTED_MODULE` 检查，使 `R-Std-5` 封装隔离真正生效；
  2. **`D460` + `AF6`**（`verify/ownership/{origin,flow}.ts`）：按 `R09 §4.1` 落实调用图 SCC 拓扑序不动点推导 `FlowImpl`，消除前向调用私有助手函数误报 `E0203`；
  3. **`D453`**（`verify/ownership/call.ts`）：调用签名表与查询切为声明唯一身份（`declKey`），删除裸名回退，消除本模块函数与 `import std.mem` 同名冲突误报 `E0106`；
  4. **`D463`**（`backend/js/gen.ts`）：`jrt` 函数值标识符按声明身份键解析，消除本地函数值与 `std` 模块树私有函数/测试助手同名报“未定义的名字”；
  5. **`D464`**（前端契约收集 + `backend/js` / `backend/c99`）：按 `R03 §1.4` 将 Trait 方法 `requires`/`ensures` 织入实现方法并在双后端（直接点调用、泛型约束、动态分发）一致检查；顺手补齐 `h05_inv_pub` 回归锁。
- **范围边界**：`D269`（收紧生产 `.jn` 裸 `assert`）涉及 272 份存量语料迁移，单独立项、不并入本单。
- **并发与防撞**：与 `B-20261211-s3-spin-1`（`@spin if`）零文件冲突，可并行推进；与 `B-20261211-p39-1` 在 `gen.ts` / `c99` 有轻微重叠，建议两者错峰合入。
- **批后衔接**：本单合入关闭 `D458` 后，即可把 `pub import std.slice` 挂入 `library/std/mod.jni`，并将 `std.mem` + `std.slice` 正式升格首批 **`Production`**。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261211-std-bugfix-2`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：开工预检智能体检（放行）（2026-12-12 00:14:42 +09:00）

- **做了什么**：被怀疑的提交 b0b3cd4c2 只新增了 4 个文档（交接单，以及批次目录里的 batch.json、fuzz_seeds.json、plan.md），没有动任何编译器代码或台账，属于正常的批前起草。我核对了仓库现状：编译器里 D458 的根因代码还在（检查 std 包导入时仍整体跳过可见性校验），台账里 D453、D458、D460、D463、D464 五条都还是“开放”，五个复现探针也都在。另外，本单的任务日志还没建，本地和远端都没有这单的工作分支，主工作区也是干净的，所以没有已实施或半截残留的工作，可以直接开工。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 30s · 测试耗时 0s · Token 365.0k（in 20 / out 3.2k / think 230 / cache 316.5k） · $0.49 · 14 轮

#### 步骤 2：第 0 步：触点扫描与设计卡（2026-12-12 00:31:21 +09:00）

- **做了什么**：第 0 步已完成五项标准库编译器缺陷的基线复现与全仓触点扫描，并落盘了完整的设计卡、影响面预测与防线清单。扫描过程中提前挖出两处容易踩坑的隐藏连锁问题：一是开启标准库子模块封装检查时若不补齐清单元短键匹配和不存在成员分流，会误拒公开门面或叠报多余错误；二是特征契约在双后端织入时需在入口一次性完成形参改名与类型代换，才能保住前后置快照的对象一致性。本轮零待用户裁定项，已准备好交由独立验收线核对设计卡。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m31s · 测试耗时 0s · Token 524.8k（in 436.2k / out 88.6k / think 54.7k / cache 17.09M） · 1 轮
- **相关产出**：提交 `0c733c44` · [docs/log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md](../../../log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md)

#### 步骤 3：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-12 00:36:13 +09:00）

- **做了什么**：这一步只看实施方的修复方案，没有改代码。5 个问题都在各自规则的唯一判定处根治，没有另建平行表，也不新增全局状态。我对照规范和现行代码抽查了 std 子模块封装、前向调用、同名函数签名、jrt 函数值、Trait 契约织入这几处的关键行号，和设计卡描述一致，所以放行进入编码。另外补了几条注意事项：目录短键匹配只能作用于目录门面文件，`import std.slice.{ops}` 这种写法不能绕过封装，旧的前向引用回归用例要换一条路径继续锁住，空块盖章 `impl Trait for Type {}` 的契约织入本单不做，但要登记台账。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m43s · 测试耗时 0s · Token 3.59M（in 76 / out 30.6k / think 15.9k / cache 3.43M） · $2.35 · 39 轮
- **相关产出**：提交 `47e1fe7f` · [docs/handoff/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md](../../../handoff/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig · 标准库清障包 2：根治 D458（std pkg 封装 E0504）、D460/AF6（前向引用 FlowImpl 误报 E0203）、D453（所有权裸名签名冲突）、D463（jrt 函数值与 std 私有同名冲突）与 D464（Trait 契约双后端织入）

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：总 21m45s（Agent 21m45s + 测试 0s）
- **累计 Token 与费用**：agy 524.8k · claude 3.96M ($2.84)
- **详细文档**：[任务日志](../../../log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md) · [交接单](../../../handoff/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md) · [详细流水](runs/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md)
- **需你留意的任务事项**：无。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §5 规定实施方仅在触及 E16X_FULL_TRIGGERS（10 个固定文件）或新增模块级可变状态时跑 regress --full 且禁止交接单将普通单实施门禁提升到 --full，但本单交接单 §4 第 1 条要求对常规编译器模块改动执行 regress.ts --full 与 spec_corpus --cross-check；已在设计卡“请验收线确认项”第 3 条提出口径确认，不阻塞第 0 步交付。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 第 1 条要求实施阶段因触及 package.ts、ownership、gen.ts、c99 而跑 regress --full 和 spec_corpus --cross-check，但 implementation_sop.md §5 明确写了“交接单不得把普通单的实施方门禁提升到 --full”，这几个文件也都不在 E16X_FULL_TRIGGERS 里，docs/rules 也没有任何条款提到 spec_corpus --cross-check。按更具体的 SOP 条文裁断：实施阶段只跑标准门禁，--full 归验收线，答复写在 step0_notes 第 3 条。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单写的 fuzz 号段是闭区间 [998320000, 998321000]，设计卡写成半开区间，batch fuzz_seeds.json 里只有 seed_range 数组，没写开闭口径。step0_notes 第 12 条规定以 fuzz_seeds.json 为准，首号取 998320000。
<!-- ORCH:END:human_summary -->
