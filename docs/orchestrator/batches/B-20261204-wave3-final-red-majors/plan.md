# 批次 `B-20261204-wave3-final-red-majors` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261204-wave3-final-red-majors | Wave 3 出口前最后 5 条 🔴 Major（D372～D376）全清零 + 同区近邻 D377/D378 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261204-wave3-final-red-majors | [交接单](../../../handoff/T-20261204-wave3-final-red-majors.md) · [流水](runs/T-20261204-wave3-final-red-majors.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261204-wave3-final-red-majors | 完成 T-20261204-wave3-final-red-majors 第 0 步设计卡、全仓 8,050 文件 im：任务 T-20261204-wave3 | 低 | 已处理 | [issues/T-20261204-wave3-final-red-majors.md](issues/T-20261204-wave3-final-red-majors.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261204-wave3-final-red-majors | 规范裁定：完成 T-20261204-wave3-final-red-majors 第 0 步设计卡、全仓 8,050 文件 im | 已拍板 | 选 A2：按推荐 | [decisions/T-20261204-wave3-final-red-majors_Q1.md](decisions/T-20261204-wave3-final-red-majors_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批解决什么问题**：一次性清零 Wave 3 `S2.8-Z` 出口前全仓最后 **5 条开放 🔴 Major**（并顺手清理同文件 2 条近邻 🟡 Minor），实现全仓 **开放 🔴 Major = 0、在用 `Txx` = 0、`FMxx` = 0**，直接解锁 `S2.8-Z` 正式升格：
  1. **`D372`**（`gen.ts`）：非 `gc` 宿主上的 `gc? T`/`gc? fn` `.take()` 按位置走可空方法，不做 `gc` 载荷自动解引用；
  2. **`D373`**（`gen.ts` `whileStmt`）：`while` 模式匹配条件临时寿命延至本轮循环体出口（含 `break`/`continue` 展开）并补 `rt.consumeMatchHost`；
  3. **`D374`**（`gen.ts` + `jrt.ts` + `ownership_checker.ts`）：`OptChainExpr` 临时宿主走 `gplace` 托管防 `[LEAK]`，对齐 `w?.r`（`UniqueMove` 字段）只读语义防 `[DOUBLE_DROP]`；
  4. **`D375`**（`gen.ts` `closure`）：带初值的 `new heap fn[own x = r]()` 走 `rt.take` 移交并清 GC 根，根除 `[DOUBLE_DROP]`；
  5. **`D376`**（`ownership_checker.ts`）：元组/模式借用解构 `val (c, d) = own tmp` 将右值 `own <place>` 判作语句临时报 `E0207`，根除 `[UAF]`；
  6. **顺手捎带**：`D377`（`OwnExpr` 对 `SharedValue`/`gc` 句柄对齐检查器，根除 `stress` 审计残留根）与 `D378`（`E0106`/`E0202` 去掉不存在的裸块 `{ ... }` 引导文案）。
- **并发安全性**：当前无其他在跑编排批次，推送 `origin/develop` 后即可直接启动 `node tools/orchestrator.ts run B-20261204-wave3-final-red-majors`！

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-04 18:42:22 +09:00）

- **做了什么**：本轮完成了全部 7 条既定缺陷的基线复现、代码落点扫描、设计卡撰写和全仓 8,050 份文件的影响面预扫，还顺手在同类检查中揪出并登记了 1 条新的严重缺陷 D379（对结构体或数组里的共享值字段写 own 会导致后续读取误报已移出），拟按连带修复一并根治以保证 Wave 3 出口清零。另外查实 D377 已被检查器拦下、属于纯后端清根疏漏，不需要语言裁定；唯一需要您拍板的是 D374a：对可空对象用问号点读取独占字段并直接传给只读参数，规范尚未写明该静态拒绝还是运行期特殊借用，推荐按方案 A2 静态拒绝直接传独占字段、同时放行末尾落到普通字段的多级链式读取。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m41s · 测试耗时 0s · Token 512.2k（in 418.1k / out 94.1k / think 57.5k / cache 11.33M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261204-wave3-final-red-majors.md](../../../log/tasks/T-20261204-wave3-final-red-majors.md)

#### 步骤 2：人工决策 Q1（选 A2）（2026-12-04 18:44:11 +09:00）

- **做了什么**：用户拍板选择 A2（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261204-wave3-final-red-majors/decisions/T-20261204-wave3-final-red-majors_Q1.md](decisions/T-20261204-wave3-final-red-majors_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-04 18:45:32 +09:00）

- **做了什么**：已将您拍板的 Q1 方案 A2 完整落入第 0 步设计卡，待用户裁定项已清零。现在全部 7 条既定缺陷加上顺手查出的 1 条同类严重缺陷 D379 都已有单一根治方案、系统性防线清单和全仓 8,050 份文件零误拒的影响面预扫，可以送入独立核对线审核第 0 步设计卡，通过后即可正式动手编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m19s · 测试耗时 0s · Token 34.0k（in 28.6k / out 5.4k / think 871 / cache 2.12M） · 2 轮
- **相关产出**：提交 `54490b99` · [docs/log/tasks/T-20261204-wave3-final-red-majors.md](../../../log/tasks/T-20261204-wave3-final-red-majors.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-04 18:50:04 +09:00）

- **做了什么**：这一步只审实施方的修复方案，没有改代码。方案对 7 条老问题的定位都和代码对得上，方向也和规范一致。实施方新发现的同类严重问题 D379（字符串、gc 字段这类共享值写 own 之后再读会报错）顺带一起修，满足连带修复的 4 项门槛，可以放行。我另外补测发现：元组分量和 Vec<String> 元素也有同样的 D379 问题，while 条件里不带绑定的模式不该延长临时值寿命。这些都写成补充要求交给实施方，不需要您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m27s · 测试耗时 0s · Token 2.99M（in 60 / out 26.1k / think 16.8k / cache 2.83M） · $2.16 · 32 轮
- **相关产出**：提交 `a6f1ceb8` · [docs/handoff/T-20261204-wave3-final-red-majors.md](../../../handoff/T-20261204-wave3-final-red-majors.md)

#### 步骤 5：编码与自检（2026-12-04 19:41:51 +09:00）

- **做了什么**：本单已全部完成并通过提交态全量门禁与预检（实现提交 d73ba929，文档/台账/种子/探针提交 f8fc296f），8 项缺陷（D372～D379，含第 0 步按 SOP §4.3 连带修复的 🔴 Major D379）均为根本解决，零新增临时措施。regress.ts 46/46、--catalog 314/314、impact_scan 8050 文件 0 预测外变化、3 档 3000 次新种子 fuzz（643230000/643230001/643230002）与历史种子 180747009 均 0 健全性缺陷 / 0 审计缺陷 / 0 R5b、12 组撤回变异（M1/M1b 三分支+exec/M2/M3a/M3b/M4/M5/M6/M7）全红、preflight.ts 8/8 全过。现状态为“🔎 自检通过，待独立验收”，可转入 claude-acceptance 独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 51m46s · 测试耗时 0s · Token 654.2k（in 523.6k / out 130.6k / think 39.4k / cache 18.05M） · 3 轮
- **相关产出**：提交 `f8fc296f` · [docs/log/tasks/T-20261204-wave3-final-red-majors.md](../../../log/tasks/T-20261204-wave3-final-red-majors.md) · [docs/handoff/T-20261204-wave3-final-red-majors.md](../../../handoff/T-20261204-wave3-final-red-majors.md)

#### 步骤 6：主控预检与全量回归（2026-12-04 19:46:21 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261204-wave3-final-red-majors。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m26s
- **相关产出**：提交 `b59d9e26`

#### 步骤 7：独立验收（PASS_WITH_NOTES）（2026-12-04 20:03:44 +09:00）

- **做了什么**：这一单修好了 8 个编译器问题：while 条件里的临时值被提前释放，?. 可选链复制独占值和泄漏，闭包 own 捕获重复释放，own 临时值解构后被借用，可空 gc 引用调 take 跑不起来，共享字段 own 之后再读报“已移出”，被拒程序进运行时留下 GC 残根，还有两处报错文案推荐了不存在的写法。我另写了一批测试，覆盖本地、跨模块导入、模块限定名、同名类型和 .jni/.jn 配对五个方面：修复后全部通过，换到修复前的代码上大量失败。我又逐个撤掉修复点：9 刀能被测试抓到，另 2 刀撤掉后在参考执行里看不出任何差别，属于观察不到的实现细节，不影响安全。所以通过，全仓开放的红色严重缺陷归零。另外发现一个旧问题：“宿主写 own、载荷也写 own”的写法会被误判报错，修复前就有，与本单无关，已登记为 D380 留后续处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 11m33s · 测试耗时 5m46s · Token 11.60M（in 150 / out 60.8k / think 16.7k / cache 11.31M） · $5.27 · 79 轮
- **相关产出**：提交 `42616348` · [docs/tests/2026-12-04_wave3_final_red_majors_acceptance.md](../../../tests/2026-12-04_wave3_final_red_majors_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_acceptance_probes/A1_gc_nullable_take.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_acceptance_probes/A1_gc_nullable_take.jn)（共 19 个探针文件） · [docs/handoff/T-20261204-wave3-final-red-majors.md](../../../handoff/T-20261204-wave3-final-red-majors.md)

#### 步骤 8：合入本地 develop 并关闭（2026-12-04 20:03:46 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（6abff8d1，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `6abff8d1`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261204-wave3-final-red-majors · Wave 3 出口前最后 5 条 🔴 Major（D372～D376）全清零 + 同区近邻 D377/D378

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h38m（Agent 1h28m + 测试 10m12s）
- **累计 Token 与费用**：agy 1.20M · claude 14.59M ($7.43)
- **详细文档**：[任务日志](../../../log/tasks/T-20261204-wave3-final-red-majors.md) · [交接单](../../../handoff/T-20261204-wave3-final-red-majors.md) · [详细流水](runs/T-20261204-wave3-final-red-majors.md)
- **需你留意的任务事项（共 9 项）**：
  - 第 0 步按实施 SOP §4.3 连带修复基线既有 🔴 Major D379（非 drop 钩子内非跨 gc 边的 SharedValue 投影 own 统一走 rt.use），并与 S2.8-4 绕检契约（经强 gc 边的 own g.s 属 E0208 仍走 rt.take 触发 [READ_MOVED]）精确对齐。
  - D377 台账事实核正已追加写入状态轨迹：基线 check 已对 make_cb(own c) 报 E0211 拒绝（非原卡片所写“零诊断放行”），复现种子为 180747009（原 180747003 因语料扩充偏移不再命中）；后端 gen.ts 无条件调用 J.compUnlinkIfMoved 并配合 jrt.ts gcClearMovedCellRoot 后，180747009 在 --gc-audit=stress 下实测 0 审计缺陷。
  - D376 根治（ownership_checker.ts placeRoots 对 ownMoves 返回 temp）同步覆盖并锁死 guard (own opt) is some(x) 同源路径（E0207-N89 / E0207-N90）。
  - patch_census.py 仅 backend/js/gen.ts F 项 +1（FnCtx 只读元数据 isDropHook?: boolean，非平行状态表），S/T/R/W/K/G 全部 +0。
  - 新登记 D380（🟡 Minor，merge-base 基线既有，与本单根因独立）：if/guard/match 宿主写 own 且载荷写 own 子绑定（如 guard (own o) is some(own x)）误报 E0201，与 val (own c, d) = own tmp 放行不一致；D376 新增 E0207 的第一条修复建议在 guard 形态下因此走不通，规范未明文写这种组合是否合法，修之前要先核规范。
  - 撤回变异 V6（optChainPath 中间段浅复制）与 V11（&& 链内无绑定 is 临时延寿）在 jrt 层观察不到差异，属于等价变异，没有回归能锁住这两处实现细节；健全性入口已由检查器 E0211 锁住。
  - own 只读或 mut gc 形参这类被拒程序在 --unchecked 下，基线因为把 own 误降成复制而显示通过，本单改为报 [STALE_REF]，fuzz 记为“拒绝且违例”，不是回归。
  - 全仓 compiler.md 开放 🔴 Major 已归零；S2.8-Z 卷状态翻转留给 B-20261202-s2-8-z-closeout 专单。
  - impact_scan 唯一新增拒绝是前序任务的历史探针 step0_new_majors_repro.jn 第 50 行两处 peek_opt(w?.r)，在预测内，与 Q1 A2 裁定一致，该文件未改动。
<!-- ORCH:END:human_summary -->
