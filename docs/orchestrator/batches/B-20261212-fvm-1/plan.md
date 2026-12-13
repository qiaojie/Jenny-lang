# 批次 `B-20261212-fvm-1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261212-fvm-1-frontend-attrs-guards-d466 | FVM-1：P-41 Phase 1 前端语法（循环 invariant/decreases）、@verify/@trusted、E08xx 码族、纯度擦除与 E43 第 9 条 + 闭环 D466 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/7） | orch/T-20261212-fvm-1-frontend-attrs-guards-d466 | [交接单](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [流水](runs/T-20261212-fvm-1-frontend-attrs-guards-d466.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261212-fvm-1-frontend-attrs-guards-d466 | 完成 FVM-1 第 0 步全仓触点扫描与设计卡并提交任务日志（473ab8eb8），因全仓实扫检出 D466 块结尾 ：本单需同步闭环已拍板选 A 的 D46 | 低 | 已处理 | [issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md](issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md) | — |
| P02 | T-20261212-fvm-1-frontend-attrs-guards-d466 | 验收线退回（含健全性缺陷 1 个，自主返工）：R1（E0801 漏报）：verify/spec_purity.ts 的方法调用解析落空时静默放行。跨模块/跨包用 | 高 | 已处理 | [issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md](issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md) | — |
| P03 | T-20261212-fvm-1-frontend-attrs-guards-d466 | FVM-1 返工复核：首轮三项返工（方法调用纯度改为读检查器的单源结果并失败关闭、子句顺序按文法收紧、R01 同步）均复：FVM-1 给循环 invariant | 低 | 已处理 | [issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md](issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md) | — |
| P04 | T-20261212-fvm-1-frontend-attrs-guards-d466 | 种子 741214003 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验 | 高 | 已处理 | [issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md](issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md) | — |
| P05 | T-20261212-fvm-1-frontend-attrs-guards-d466 | claude 撞上额度上限（You've hit your 5-hour limit · resets 5pm (Asia/Tokyo)），自动等待至 2026 | 低 | 已处理 | [issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md](issues/T-20261212-fvm-1-frontend-attrs-guards-d466.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261212-fvm-1-frontend-attrs-guards-d466 | 规范裁定：完成 FVM-1 第 0 步全仓触点扫描与设计卡并提交任务日志（473ab8eb8），因全仓实扫检出 D466 块结尾  | 已拍板 | 选 B：按推荐 | [decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q1.md](decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q1.md) |
| Q02 | T-20261212-fvm-1-frontend-attrs-guards-d466 | 返工上限：FVM-1 返工复核：首轮三项返工（方法调用纯度改为读检查器的单源结果并失败关闭、子句顺序按文法收紧、R01 同步）均复 | 已拍板 | 选 A：再修一轮 | [decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q2.md](decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：本批次为已整案拍板的 `P-41 v2.1` + `formal_verifier_mvp_design.md v2.1` 形式化验证 MVP 线第 1 刀（`FVM-1`，也是五切片中**唯一**触碰车道 B 真值源的切片），落地后将彻底解放后续 `FVM-2`～`FVM-4` 在独立目录 `compiler/src/fv/` 与主线全程零冲突并行：
  1. **文法、属性与诊断真值源（`R14`/`R15`/`R16` + `*-sync`）**：引入上下文关键字 `decreases`（0 新全局保留字）、循环头 `invariant`/`decreases` 与解析器层 `skipSemis` 换行吸收（不扩 `LINE_START_CONTINUE`）、`.jn` 函数侧 `decreases`、`@verify`（`FnDecl`/`StructDecl` + `.jn` 私有函数）/`@trusted`（`FnDecl`/`Stmt` 必填非空理由）、`R15 §1` 新增 `E08xx`/`W08xx` 形式化验证专用码族；
  2. **类型、纯度检查与零开销透明擦除**：循环 `invariant` 定型 `bool`、`decreases` 定型整型，复用契约纯度检查，`ty_coverage` 全覆盖，前后端运行期零字节生成；
  3. **架构守卫与懒加载骨架**：`E43` 新增第 9 条规则锁死 `src/fv/**` 单向只读边界并禁 `check_file.ts`/`jenny.ts` 反向导入，`E37` 覆盖 `src/fv/**`，`jenny_cli.ts` 以静态字面量 `import()` 懒加载 `src/fv/index.ts`（守 `E38` 零拖慢）；
  4. **顺收已拍板选 A 的 `D466`**：落实 `R14 §1.4` 正文，补齐附录 A `Block` 语句分隔要求，`parseBlock` 对同一行无分隔的相邻语句严格报 `E0105`。
- **防撞与并发**：占车道 B，与并发批次 `B-20261212-s3-spin-2`（车道 C：`R03`/`R19` + 泛型 `T is` + `pred_mask` 双后端）真值源与核心热区完全隔离，可并行派发。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261212-fvm-1`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-13 12:10:05 +09:00）

- **做了什么**：本轮已完成 FVM-1 第 0 步全仓触点扫描与设计卡，5 个基线探针复现、前端语法消歧、属性配对、纯度检查与架构守卫方案均已明确且零并发冲突。但在全仓扫描 9,533 个源码文件核查 D466（同行多语句禁省分号）时，意外发现仓库自身的门禁矩阵和历史探针里大量把“if/for/while 花括号结束后的同行语句”省掉了分号（共 115 个源码文件加 53 处门禁内联用例），而普通语句同行漏分号仅 17 处明显笔误。为避免擅自改写口径或大面积误拒存量单测，现停下请您拍板：是否让花括号结尾的块语句自终结免分号（推荐），还是全语句一律强制加分号。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m5s · 测试耗时 0s · Token 595.2k（in 519.2k / out 76.0k / think 36.5k / cache 15.32M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md)

#### 步骤 2：人工决策 Q1（选 B）（2026-12-13 12:11:51 +09:00）

- **做了什么**：用户拍板选择 B（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261212-fvm-1/decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q1.md](decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q1.md)

#### 步骤 3：编码与自检（2026-12-13 13:33:05 +09:00）

- **做了什么**：已按拍板后的设计卡和用户对 D466 的 Q1=B 裁定完成 FVM-1 全量落地：补齐了循环 invariant/decreases 与 .jn 专属函数 decreases 语法、@verify/@trusted 属性登记与配对校验、E08xx 码族及 E0801 单源纯度检查、E43 第 9 条架构隔离守卫与 jenny verify 懒加载占位入口，并彻底关闭 D466（块结尾语句同行免分号，非块语句同行漏分号严报 E0105）。主控统一自检（50/50 回归、预测外影响 0、补丁计数增量 0）、3401 条语料 5 遍交叉校验、3000 轮新种子模糊测试（0 健全性缺陷）、双后端擦除对拍与 4 刀撤回变异均全部通过。台账 D466 与 P-41 提案状态已同步，现交付独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 36m43s · 测试耗时 44m25s · Token 717.5k（in 567.2k / out 150.3k / think 38.9k / cache 32.75M） · 2 轮
- **相关产出**：提交 `bd0f2520` · [docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [docs/handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-13 13:47:36 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 044631cf 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261212-fvm-1-frontend-attrs-guards-d466。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 14m19s
- **相关产出**：提交 `b6d74ee2`

#### 步骤 5：独立验收（REWORK）（2026-12-13 14:12:09 +09:00）

- **做了什么**：这一单给 Jenny 加了形式化验证的前端：循环和函数可以写 invariant/decreases，新增 @verify/@trusted 属性，规约表达式要做纯度检查，另外按你拍板的 B 方案收紧了“同一行两条语句不写分号”的规则。分号规则、属性、类型检查、jrt 与 C99 双后端擦除、导入守卫都实测通过；撤回关键代码做变异测试，每处都能被测试抓到。退回的原因有两点。一是新写的纯度检查有个漏洞：调用别的模块里的类型的“会改自身”的方法、泛型约束上的这类方法、dyn 对象上的这类方法时，都不报错，它自己另写了一套方法查找，查不到就放行了。二是编译器接受把 decreases 写在 invariant/requires 前面，而文法规定 decreases 必须放最后。这两处都是本单范围内的局部修复，退回实施线修。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 18m31s · 测试耗时 5m50s · Token 10.85M（in 156 / out 67.8k / think 19.9k / cache 10.58M） · $5.11 · 80 轮
- **相关产出**：提交 `67b1e530` · [docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md](../../../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md) · [docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md](../../../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md)（共 79 个探针文件） · [docs/handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-13 14:46:11 +09:00）

- **做了什么**：已按验收返工清单一次性根治全部 3 项问题：规约纯度检查改为直接复用类型检查器已解析出的被调信息，删掉原有平行查表并对查不到声明的调用一律失败关闭，彻底堵住跨包用户类型、泛型 trait 约束和动态分派方法的漏报，同时放行同形只读调用；循环与函数头部的子句顺序也按附录 A 收紧，并补齐了 R01 条件位说明中的 decreases。全套 7 条新增正反例（含跨包依赖）、全部验收留出探针、4 刀撤回变异和主控自检（50/50 回归、预测外 0、补丁计数增量 0）均已实测通过，现可进入独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m53s · 测试耗时 15m58s · Token 470.7k（in 378.7k / out 92.1k / think 32.9k / cache 15.12M） · 3 轮
- **相关产出**：提交 `732bc078` · [docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [docs/handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md)

#### 步骤 7：主控预检（复用上一轮回归结果）（2026-12-13 14:46:34 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 e65dd0c5 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261212-fvm-1-frontend-attrs-guards-d466。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 14s
- **相关产出**：提交 `5c701612`

#### 步骤 8：验收前合并基准并解冲突（5 个文件）（2026-12-13 14:49:45 +09:00）

- **做了什么**：这一步只是把最新的 develop 合进本单分支，没有动功能。有 5 处冲突：一处剪枝代码两边都改了，我把本单的新子句处理接到基准的新参数上，两边都保留；三条类型错误测试用例跟别的单撞了编号，保留对方的，本单的往后挪成 N460、N461、P130；台账两边都加了新条目，合在一起按编号排好。合并后一致性检查、类型检查和相关的 844 条测试用例全部通过；全量回归等由主控在合并提交上再跑。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m2s · 测试耗时 0s · Token 4.30M（in 38 / out 8.9k / think 1.5k / cache 4.26M） · $1.28 · 20 轮
- **相关产出**：提交 `1d12944f`

#### 步骤 9：独立验收（健全性缺陷待用户裁定）（2026-12-13 15:21:20 +09:00）

- **做了什么**：这一轮实施方把上次退回的三处都修好了：调用跨模块、泛型、dyn 对象上“会改自身”的方法现在都能报错，子句顺序也按文法收紧了，我重放首轮全部探针并做撤回变异，确认都修到位。但复查时又发现一个同类漏洞：在循环 invariant 里用 `==` 这类用户自定义算符时，即使算符实现里在打印输出，也完全不报错，因为这条路径还是自己另外查表，而且查表的格式永远对不上，等于这项检查从没生效过。这和上次退回的问题是同一个根子，第二次出现，按规矩要停下来请你定。另外，经 trait 约束或 dyn 对象调用的只读方法，如果实现里有副作用该不该报错，规范没写清楚，也需要你给个口径。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m49s · 测试耗时 24m43s · Token 6.96M（in 50 / out 25.9k / think 6.4k / cache 6.87M） · $2.42 · 27 轮
- **相关产出**：提交 `ea7a2f8b` · [docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md](../../../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md)（共 16 个探针文件） · [docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework.md](../../../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework.md) · [docs/handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md)

#### 步骤 10：人工决策 Q2（选 A）（2026-12-13 15:22:35 +09:00）

- **做了什么**：用户拍板选择 A（resume）：再修一轮。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261212-fvm-1/decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q2.md](decisions/T-20261212-fvm-1-frontend-attrs-guards-d466_Q2.md)

#### 步骤 11：返工修改（第 2 轮）（2026-12-13 15:48:08 +09:00）

- **做了什么**：已按 Q2 裁定（选 A）与铁律 5 完成本轮全部修复：先在任务日志写清了规约纯度检查全部被调与算符路径的单源化真值表；随后把二元、一元和下标算符也统一改为直接读取类型检查器写好的单源结果并彻底删掉旧平行查表，缺失时一律失败关闭；对泛型约束和 dyn 分派的只读方法按 trait 声明包的允许效果集判定（非空即报 E0801）并同步修订了 R05 规范与正例注释，还补齐了锁定点分调用失败关闭兜底的专用语料。新增 8 条正反例、复核轮全部留出探针、4 刀撤回变异和主控自检（50/50 回归、预测外 0、补丁计数增量 0）均已实测通过，现可进入独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m49s · 测试耗时 16m39s · Token 194.7k（in 143.5k / out 51.3k / think 24.2k / cache 10.05M） · 4 轮
- **相关产出**：提交 `6b3aa30d` · [docs/log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [docs/handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md)

#### 步骤 12：主控预检（复用上一轮回归结果）（2026-12-13 15:48:29 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 1d39e617 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261212-fvm-1-frontend-attrs-guards-d466。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 14s
- **相关产出**：提交 `21b66b9c`

#### 步骤 13：主控 fuzz 缺陷基线分流（全部基线既有，不返工）（2026-12-13 15:53:27 +09:00）

- **做了什么**：新种子 741214003 报出的 1 个健全性缺陷在 merge-base 基线上同样复现，属基线既有，不占本单返工额度；已把逐条重放证据交给验收线查台账、登记或引用。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s

#### 步骤 14：独立验收与对齐基准（额度上限，自动等待）（2026-12-13 15:57:43 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 5pm (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-13 17:05:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 15：独立返工复核（PASS_WITH_NOTES）（2026-12-13 17:10:40 +09:00）

- **做了什么**：FVM-1 这轮修好了，已验收：规约里的算符、trait 方法调用现在都按编译器实际选中的实现查纯度，查不到就报错，不再漏判。顺手发现一个老问题：在允许 IO 的包里实现内建的 Eq 去做 IO，编译器不报错，已登记为 D473，留给后续单处理。fuzz 报的那个类型缺陷是测试工具没带包上下文造成的假阳性，归入已有的 D364。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 9m53s · 测试耗时 4m53s · Token 3.07M（in 60 / out 26.4k / think 3.1k / cache 2.59M） · $4.89 · 31 轮
- **相关产出**：提交 `e75c8c37` · [docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md](../../../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md)（共 10 个探针文件） · [docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md](../../../tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md) · [docs/handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md)

#### 步骤 16：合入本地 develop 并关闭（2026-12-13 17:10:43 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（92082d01，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `92082d01`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261212-fvm-1-frontend-attrs-guards-d466 · FVM-1：P-41 Phase 1 前端语法（循环 invariant/decreases）、@verify/@trusted、E08xx 码族、纯度擦除与 E43 第 9 条 + 闭环 D466

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 4h1m（Agent 1h53m + 测试 2h7m）
- **累计 Token 与费用**：agy 1.98M · claude 31.78M ($15.72)
- **详细文档**：[任务日志](../../../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [交接单](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [详细流水](runs/T-20261212-fvm-1-frontend-attrs-guards-d466.md)
- **需你留意的任务事项（共 15 项）**：
  - 基线编译器尚无既有的 R05 §2.2 契约纯度检查路径，本单新建单源模块 verify/spec_purity.ts 并顺排登记 E0801_IMPURE_SPEC_EXPR（现行），首期覆盖本单新增的循环 invariant/decreases 与函数 decreases，不回溯收紧存量 requires/ensures/struct invariant。
  - D466 按用户决策 Q1=B 落地（块结尾 } 语句自终结免 ;，非块语句同行无 ; 报 E0105），同步修复 17 个历史同行漏 ; 的 E0345 语料，并将 D466 台账与 P-41 提案状态更新为“待独立验收”。
  - 历史评审探针 b2_loop_invariant_newline.jn 与 x1_brace_on_own_line.jn 落地后解析错清零，但因探针调用未导入的 print(i) 报 E0347，在 impact_scan 中归为 expected_other_change（非 new_accept）；b3_verify_attr.jn 零诊断通过，x17 精确报 E0105。
  - 本批次 fuzz 种子 741214000（3000 轮、0 健全性缺陷）已登记至 docs/orchestrator/batches/B-20261212-fvm-1/fuzz_seeds.json，未触碰全局 docs/tests/fuzz_seeds.json 与任何并发隔离红线文件。
  - 纯度检查已彻底移除 verify/spec_purity.ts 平行方法查表（净减 84 行），改为在 core/ast.ts Inst（NON_CHILD_KEYS）写入 decl_check 解析的 callee 单源摘要并对未解析调用一律失败关闭，patch_census 全 7 列增量为 +0。
  - 本单语料撞号顺延：E0345-N456→N460、N457→N461、P129→P130（基准 S3-Spin-2 已占用原号）；任务日志 FC-9/FC-10/擦除对拍表和验收报告 M6 行里引用的地方已补注顺延。
  - 合并时 spin_prune.ts 里循环 invariants/decreases 改为透传基准新增的 allowGenericPred，函数 decreases 与函数契约一样取 true，以便和基准 S3-Spin-2 的泛型谓词剪枝口径一致。
  - 合并 develop（1d12944f）新带入的 2 处 S3-Spin-2 验收探针（own/p5_loop_then.jn、own/p6_join_after_trivial_moves.jn，同行多条 assert 缺分号）已补录进任务日志 impact-predict 的 expected_new_reject，与 D466 裁定 B 一致且 impact_scan 预测外变化归零。
  - 算符纯度与方法调用现已统一消费 e.inst.callee 单源字段（覆盖用户 @operator、显式 impl Eq/Ord、trait 约束与类型集算符及纯内建/负数字面量），verify/spec_purity.ts 已零平行查表，patch_census 相对合并基准增量为 +0。
  - 新台账 D473（🟡 Minor，基线既有，不计入 soundness_defects）：E0506 未覆盖内建 trait 的实现。包 allow_effects=["IO"] 时 impl Eq 做 IO 零诊断，连带泛型 T: Eq 的 a == b 放在 invariant 里时不报 E0801。探针 s05_builtin_trait_eq_impl_io_pkg/，基线 feb56355 用去掉循环子句的对照版复现
  - fuzz 种子 741214003 的类型缺陷（E0106-P32 变异“增加实参”为 util.take(mut x, mut x)）与 D364 同根：fuzz 检查器不带包上下文，看不到包内兄弟模块；真实 CLI 在两侧都报 E0346。只在 D364 状态轨迹追加本次实例，仍开放，不计入 soundness_defects
  - 测试缺口：spec_purity.checkOpCallee 在 callee 缺失时的失败关闭兜底没有语料锁定（撤回变异 MS2 后 E0801 全部 24 条仍全绿），建议后续补一个单测锁定
  - 观察项：decl_check/check.ts:1404–1415 在左操作数类型未定、操作数为 null 或字面量时直接写入 builtin callee，属局部补丁；目前右侧有 probe 确认，未发现漏洞
  - D471（条件位加括号的构造表达式仍报 E0105）仍开放；@verify 挂 trait 方法声明被接受（f04）的口径仍未明确，建议 FVM-2 时一并定
  - 交接单写“E0801 正反例 27 条”，E0801 目录实有 24 条，属口径差异，不影响结论
<!-- ORCH:END:human_summary -->
