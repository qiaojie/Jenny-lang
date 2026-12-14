# 批次 `B-20261202-s2-8-prep` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261202-s2-8-1-audit-next07 | S2.8 第 1 片：spec_audit expect=/skip=m6 与 ZERO_DEBT_VOLUMES 硬门槛、next/07 清理拆块、35 号同步 new stack 例与 E0310 绕检测试 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261202-s2-8-1-audit-next07 | [交接单](../../../handoff/T-20261202-s2-8-1-audit-next07.md) · [流水](runs/T-20261202-s2-8-1-audit-next07.md) |
| T-20261202-s2-8-2-next05-closeout | S2.8 第 2 片：next/05 Q1～Q4 裁定同批落地（G-49～G-51）、三处混写块拆分清零与 E0335 绕检测试 | T-20261202-s2-8-1-audit-next07 | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261202-s2-8-2-next05-closeout | [交接单](../../../handoff/T-20261202-s2-8-2-next05-closeout.md) · [流水](runs/T-20261202-s2-8-2-next05-closeout.md) |
| T-20261202-s2-8-3-next04-cross-sync | S2.8 第 3 片：next/04 陈旧条文与示例清零 + core/00、core/05、next/00、next/01 跨卷对齐（G-36 / G-52 / G-46） | T-20261202-s2-8-2-next05-closeout | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261202-s2-8-3-next04-cross-sync | [交接单](../../../handoff/T-20261202-s2-8-3-next04-cross-sync.md) · [流水](runs/T-20261202-s2-8-3-next04-cross-sync.md) |
| T-20261202-s2-8-4-next03-sync-closeout | S2.8 第 4 片：next/03 同步主体文书闭环、四卷 G-05 清零收官与 E0208/E0213/E0215 绕检测试 | T-20261202-s2-8-3-next04-cross-sync | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261202-s2-8-4-next03-sync-closeout | [交接单](../../../handoff/T-20261202-s2-8-4-next03-sync-closeout.md) · [流水](runs/T-20261202-s2-8-4-next03-sync-closeout.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261202-s2-8-1-audit-next07 | claude 撞上额度上限（You've hit your 5-hour limit · resets 3:20am (Asia/Tokyo)），自动等待至 2 | 低 | 已处理 | [issues/T-20261202-s2-8-1-audit-next07.md](issues/T-20261202-s2-8-1-audit-next07.md) | — |
| P02 | T-20261202-s2-8-1-audit-next07 | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词的台账收尾口径要求在交接单点名的台账条目末尾追加“已验收”，默认该条目由本单关闭； | 低 | 已处理 | [issues/T-20261202-s2-8-1-audit-next07.md](issues/T-20261202-s2-8-1-audit-next07.md) | — |
| P03 | T-20261202-s2-8-2-next05-closeout | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §1 与“用户已定”第 2 条（来源是 s2_8_promotion_plan. | 低 | 已处理 | [issues/T-20261202-s2-8-2-next05-closeout.md](issues/T-20261202-s2-8-2-next05-closeout.md) | — |
| P04 | T-20261202-s2-8-2-next05-closeout | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §4 要求撤回变异精准变红，但 tests/runtime/exec_test | 低 | 已处理 | [issues/T-20261202-s2-8-2-next05-closeout.md](issues/T-20261202-s2-8-2-next05-closeout.md) | — |
| P05 | T-20261202-s2-8-3-next04-cross-sync | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §2 写不改四个 *-sync 生成物，但“用户已定 #3”要求删除 next/00 §6.1 L4 | 低 | 已处理 | [issues/T-20261202-s2-8-3-next04-cross-sync.md](issues/T-20261202-s2-8-3-next04-cross-sync.md) | — |
| P06 | T-20261202-s2-8-3-next04-cross-sync | claude 撞上额度上限（You've hit your 5-hour limit · resets 8:20am (Asia/Tokyo)），自动等待至 2 | 低 | 已处理 | [issues/T-20261202-s2-8-3-next04-cross-sync.md](issues/T-20261202-s2-8-3-next04-cross-sync.md) | — |
| P07 | T-20261202-s2-8-4-next03-sync-closeout | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261202-s2-8-4-next03-sync-closeou | 低 | 已处理 | [issues/T-20261202-s2-8-4-next03-sync-closeout.md](issues/T-20261202-s2-8-4-next03-sync-closeout.md) | — |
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

- **这批做什么**：按用户 2026-12-02 拍板的 [`s2_8_promotion_plan.md`](../../../plan/archive/s2_8_promotion_plan.md) §4.1（`Q1`～`Q8`）串行推进 `S2.8-1`～`S2.8-4` 四张准备切片——升级 `spec_audit.ts` 支持 `expect=` 负例机检与 `ZERO_DEBT_VOLUMES` 非零退出门禁，逐卷清零 `next/07`、`next/05`、`next/04`、`next/03` 的全部 37 处陈旧标记、`D3/D3f` 示例诊断与跨卷矛盾（`G-05`、`G-36`、`G-46`、`G-49`～`G-52`），并在独立文件 `s2_8_bypass_tests.ts` 补齐 5 条安全类诊断码（`E0310`/`E0335`/`E0208`/`E0213`/`E0215`）的绕检运行期后果验证。
- **为什么把最后一站 `S2.8-Z` 拆到独立汇合批次**：按拍板的 `Q9 = B` 与 Wave 2 出口约定，正式盖章升格的 [`B-20261202-s2-8-z-closeout`](../B-20261202-s2-8-z-closeout/plan.md) 须等待本批次、[`B-20261202-d342-shell-implicit-move`](../B-20261202-d342-shell-implicit-move/plan.md) 及 [`B-20261202-builtin-prep`](../B-20261202-builtin-prep/plan.md)（关闭 `D335`/`D337`/`D338`）全部合入 `develop` 且开放 🔴 Major 清零后再启动，避免批内抢跑撞红牌门禁。
- **零冲突并行性**：本批次不改编译器检查器、`gen.ts`、`jrt.ts` 或 `library/builtin/`，**现在即可与 `B-20261202-d342-shell-implicit-move` 及 `B-20261202-builtin-prep` 三线并行开跑**。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261202-s2-8-1-audit-next07 · S2.8 第 1 片：spec_audit expect=/skip=m6 与 ZERO_DEBT_VOLUMES 硬门槛、next/07 清理拆块、35 号同步 new stack 例与 E0310 绕检测试

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-03 02:07:26 +09:00）

- **做了什么**：本单第 0 步已完成全面盘点并写好设计方案，所有改动范围和验证路径都已核实清楚，没有需要你额外拍板的问题。实测确认围栏属性扩展对现有文档和蓝图零冲突，栈动态分配卷的 6 处陈旧标记、示例代码补桩以及 35 号公理逃逸反例都已对齐现行编译器，且绕开静态检查把非平凡或视图元素塞进动态栈数组时，运行时能稳定抓到内存泄漏或悬垂访问。接下来等验收线核对两个工程细节口径后，就可以直接开工编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m42s · 测试耗时 0s · Token 330.0k（in 282.4k / out 47.5k / think 27.8k / cache 4.76M） · 1 轮
- **相关产出**：提交 `9081691a` · [docs/log/tasks/T-20261202-s2-8-1-audit-next07.md](../../../log/tasks/T-20261202-s2-8-1-audit-next07.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-03 02:12:39 +09:00）

- **做了什么**：这一单要增强规范审计工具：示例代码块可以标“期望报哪些错”，next/07 被锁成零欠账卷，同时清理这一卷的旧标记，再补一条运行期绕过检查的测试。我核对了设计卡：改动点、防漏判的措施、影响面预测都站得住。我在只读副本上抽查了 4 项：①全仓 2318 个 md/jni 文件里，换用新的围栏正则后只有 35 号公理语料切分有变化，而且没有工具去读它；②审计工具基线实测 220 条，和设计卡一致；③示例补桩后可以零诊断；④改成 var/mut 写法也能零诊断。发现一个遗漏：编排工具 context_packer 里抄了一份旧的围栏正则，不同步改的话以后会不一致，已要求它改成直接引用同一份正则。其余都是工程细节上的补充，所以放行进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m5s · 测试耗时 0s · Token 3.48M（in 72 / out 26.4k / think 15.9k / cache 3.32M） · $2.26 · 38 轮
- **相关产出**：提交 `20144ac0` · [docs/handoff/T-20261202-s2-8-1-audit-next07.md](../../../handoff/T-20261202-s2-8-1-audit-next07.md)

#### 步骤 3：编码与自检（2026-12-03 02:43:11 +09:00）

- **做了什么**：本单已经全部开发和自检完成，正等待独立验收。我们把规范审计工具升级成了真正带硬退出码的零债门禁，并顺手消除了围栏匹配规则的两份重复代码；同时把栈动态分配卷里的 6 处过期标记、冲突表述和残缺示例全部清理补齐，补上了 35 号同步逃逸反例，以及验证动态栈禁放非平凡或视图元素的绕检测试。在干净导出副本上全量回归 45 项、目录对账、打包器单测和预检全部通过，三类刻意破坏的撤回变异也全部成功变红拦下。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 30m30s · 测试耗时 0s · Token 201.4k（in 145.3k / out 56.1k / think 13.5k / cache 11.53M） · 2 轮
- **相关产出**：提交 `3333ddc3` · [docs/log/tasks/T-20261202-s2-8-1-audit-next07.md](../../../log/tasks/T-20261202-s2-8-1-audit-next07.md) · [docs/handoff/T-20261202-s2-8-1-audit-next07.md](../../../handoff/T-20261202-s2-8-1-audit-next07.md)

#### 步骤 4：主控预检与全量回归（2026-12-03 02:51:14 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-s2-8-1-audit-next07。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m55s
- **相关产出**：提交 `0e04a8c1`

#### 步骤 5：独立验收与对齐基准（额度上限，自动等待）（2026-12-03 03:06:32 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 3:20am (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-03 03:25:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 6：独立验收（PASS_WITH_NOTES）（2026-12-03 03:31:01 +09:00）

- **做了什么**：这一单给规范审计工具加了两样东西：一是能在规范示例代码块上标注“期望报哪个错误码”，二是“零债卷”硬门禁。next/07（栈动态分配卷）被列为第一个零债卷，以后它只要冒出待决标记、坏链接或示例报错，回归就会直接变红；同时这一卷的陈旧标记已经清掉，示例补成了能编译通过的完整代码。我在仓库副本上故意弄坏 next/07 的各种地方，门禁全部拦住；把新增的关键检查逐一撤掉，测试也都会变红。另外核对了规范改动，只是向现有条文对齐，没有新增语言规则，所以判通过。台账 G-05 只记为阶段验收，要等后面三卷也清零后才关闭。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m10s · 测试耗时 15m2s · Token 4.53M（in 74 / out 31.1k / think 9.2k / cache 4.40M） · $2.33 · 39 轮
- **相关产出**：提交 `0f521082` · [docs/tests/2026-12-02_s2_8_1_audit_next07_acceptance.md](../../../tests/2026-12-02_s2_8_1_audit_next07_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_1_audit_next07_probes/run_probes.sh](../../../design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_1_audit_next07_probes/run_probes.sh) · [docs/handoff/T-20261202-s2-8-1-audit-next07.md](../../../handoff/T-20261202-s2-8-1-audit-next07.md)

#### 步骤 7：合入本地 develop 并关闭（2026-12-03 03:31:04 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（8fcd066a，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `8fcd066a`

#### 任务 T-20261202-s2-8-2-next05-closeout · S2.8 第 2 片：next/05 Q1～Q4 裁定同批落地（G-49～G-51）、三处混写块拆分清零与 E0335 绕检测试

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-03 03:39:47 +09:00）

- **做了什么**：已完成本单第 0 步全量核查并落盘设计卡，未改动任何实现代码。逐项实测确认了 `next/05` 全部 8 个代码块的拆块与补桩方案在审计工具下零违例，也验证了 `E0335` 绕检后在参考执行里稳定触发句柄泄漏、生存期冲突和围栏逃逸。另外发现两处需要留意的细节：交接单把 `E0348` 的全名误写成了不存在的 `E0348_INVALID_LVALUE` 且漏了 `?`，实际应按注册表唯一全名 `E0348_TYPE_NOT_PROVABLE` 和 `.name()?` 落地；把 `E0335` 加进差分内存码表会误伤 30 条既有静态用例，因此保留在专项绕检测试里验证。无待用户裁定项，已列出 4 条工程口径请验收线确认后进入实施。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m33s · 测试耗时 0s · Token 353.6k（in 310.9k / out 42.7k / think 17.4k / cache 4.37M） · 1 轮
- **相关产出**：提交 `17c1c09b` · [docs/log/tasks/T-20261202-s2-8-2-next05-closeout.md](../../../log/tasks/T-20261202-s2-8-2-next05-closeout.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-03 03:42:39 +09:00）

- **做了什么**：这一单要把 next/05 里您 12 月 2 日拍板的四项裁定写进规范，同时把三处混写的示例代码拆成能自动检查的正例和反例，并给 E0335 补运行期后果测试。抽查确认交接单把 E0348 的全名写成了一个并不存在的名字。编译器和诊断登记表里只有 E0348_TYPE_NOT_PROVABLE，而且写法必须带问号（例如 h.weak()?.f = v）才会报这个码；不带问号的写法在语法层就报错。实施方按现有名字落地，码号没变，也没加新码，和您“追认现行、不新增码”的本意一致，所以放行。另外提醒实施方三件事：改 core/02 时不要顺手把 Arena 接收者的报错码写进规范，卷首不要夸大“已全部完成”，编译器里过时的提示文案要在台账里留痕。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m47s · 测试耗时 0s · Token 2.48M（in 56 / out 16.1k / think 7.8k / cache 2.35M） · $1.71 · 30 轮
- **相关产出**：提交 `341b4539` · [docs/handoff/T-20261202-s2-8-2-next05-closeout.md](../../../handoff/T-20261202-s2-8-2-next05-closeout.md)

#### 步骤 3：编码与自检（2026-12-03 04:02:34 +09:00）

- **做了什么**：本单全部改动已按第 0 步设计卡和核对线的 7 条补充全部落地并自检通过，未改动任何编译器语义检查代码。我们同批收口了 `next/05` 四项用户拍板、清理了全部旧标记与深层引用、拆清了三处混写代码块并把 `next/05` 锁进零债硬门禁，同时补齐了 `E0348` 负例语料和 `E0335` 绕检运行期后果验证。另外按核对补充实测发现 Arena 的 `.get()?` 左值前缀在规范与编译器间报码不一致，已按流程新登记为 `G-53` 留待后续裁定。导出副本全量回归 45/45 全过、三刀撤回变异全红、`preflight` 全部通过，现转交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m53s · 测试耗时 0s · Token 179.3k（in 131.6k / out 47.7k / think 6.7k / cache 8.70M） · 2 轮
- **相关产出**：提交 `00dd08e7` · [docs/log/tasks/T-20261202-s2-8-2-next05-closeout.md](../../../log/tasks/T-20261202-s2-8-2-next05-closeout.md) · [docs/handoff/T-20261202-s2-8-2-next05-closeout.md](../../../handoff/T-20261202-s2-8-2-next05-closeout.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-03 04:02:37 +09:00）

- **做了什么**：最新基准 develop（e26c5ba5）已无冲突并入任务分支（211227ac），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `211227ac`

#### 步骤 5：主控预检与全量回归（2026-12-03 04:11:06 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-s2-8-2-next05-closeout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 8m27s
- **相关产出**：提交 `211227ac`

#### 步骤 6：独立验收（PASS_WITH_NOTES）（2026-12-03 04:24:41 +09:00）

- **做了什么**：这一单把用户 12 月 2 日拍板的四项决定写进了规范，都是追认编译器现在的行为，没有改编译器：rcheck 里只认下标和字段取借用；句柄的 weak/is_borrowed 以及普通对象的方法不能当可写位置的前缀，统一报 E0348；两条没人实现的承诺从规范里删掉。同时 next/05 里的示例都改成了可以自动检查的形式，并加进零欠账门禁。我写了 21 个探针，覆盖本地、导入、模块限定、同名方法、蓝图配对等五个维度，都和规范一致。又故意把相关检查逐个撤掉，测了 10 次，每次都有测试报错，说明这些测试确实起作用。放行，但有几件事要留意：Arena 的 p.get()?.f = v 报哪个码（G-53）还要用户拍板；编译器里有一段报错文案没改，下次改到那个文件时一起改；回归清单里的语料条数要等波次出口时刷新。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m21s · 测试耗时 6m10s · Token 9.11M（in 130 / out 38.2k / think 8.7k / cache 8.90M） · $3.98 · 67 轮
- **相关产出**：提交 `9a8b7012` · [docs/tests/2026-12-02_s2_8_2_next05_closeout_acceptance.md](../../../tests/2026-12-02_s2_8_2_next05_closeout_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_2_next05_closeout_probes/H01_local_weak/Tapestry.toml](../../../design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_2_next05_closeout_probes/H01_local_weak/Tapestry.toml)（共 49 个探针文件） · [docs/handoff/T-20261202-s2-8-2-next05-closeout.md](../../../handoff/T-20261202-s2-8-2-next05-closeout.md)

#### 步骤 7：验收前合并基准并解冲突（1 个文件）（2026-12-03 04:28:04 +09:00）

- **做了什么**：develop 合进来时只有回归清单这一份文档冲突。原因是本单和另一单（内建函数准备那一单）都在同几行开头写了自己的测试数字。我把两边的记录都留下了，并在合并后的代码上重跑了这几项，把实测数字写在最前面，比如运行测试现在是 167 个全过，包含两边新增的用例。合并没有改动任何代码或规范，四项一致性检查和类型检查都通过，可以进入正式验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m18s · 测试耗时 0s · Token 3.34M（in 30 / out 10.6k / think 3.1k / cache 3.29M） · $1.19 · 16 轮
- **相关产出**：提交 `897a0ec5`

#### 步骤 8：独立返工复核（PASS_WITH_NOTES）（2026-12-03 04:38:03 +09:00）

- **做了什么**：这一轮把最新的 develop 合进本单之后又查了一遍，实施方在上一轮验收后没有再改东西。合并只在回归清单这份文档上有冲突：两单都往同几格写了测试数字，两边都留下了，并补上了合并后重跑的数字。合并后全量回归 45 项都过；21 个探针仍然全部符合规范；我又故意撤掉两处检查，对应的测试都报错了，说明锁定还在。所以维持“已验收”。G-53 那条 Arena 报码分歧还等您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m18s · 测试耗时 8m39s · Token 1.78M（in 14 / out 7.5k / think 783 / cache 1.75M） · $0.70 · 8 轮
- **相关产出**：提交 `831c2b57` · [docs/tests/2026-12-02_s2_8_2_next05_closeout_acceptance_rework.md](../../../tests/2026-12-02_s2_8_2_next05_closeout_acceptance_rework.md) · [docs/handoff/T-20261202-s2-8-2-next05-closeout.md](../../../handoff/T-20261202-s2-8-2-next05-closeout.md)

#### 步骤 9：合入本地 develop 并关闭（2026-12-03 04:38:05 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（b727ddf0，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `b727ddf0`

#### 任务 T-20261202-s2-8-3-next04-cross-sync · S2.8 第 3 片：next/04 陈旧条文与示例清零 + core/00、core/05、next/00、next/01 跨卷对齐（G-36 / G-52 / G-46）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-03 04:47:29 +09:00）

- **做了什么**：本单第 0 步已经完成全量核查并写好设计方案，没有改动任何实现代码，也没有需要你额外拍板的问题。我们在临时副本里把 Arena 规范的全部 9 段示例代码按修订方案跑了一遍审计，确认都能零违例通过，同时也把跨卷需要同步修改的每一处滞后表述和行号全部对上了账。查出两件小事值得留意：一是改动语法卷的非文法正文也会让文法检查工具要求顺手刷新三份生成文件头部的校验和注释，已请验收线确认按老规矩走同步；二是核对类型集字段访问时顺带照出编译器还不接受对这类字段直接赋值，已按流程记进编译器问题台账 D365，留到以后再修，本单只如实写清现行边界并补齐一对缺失字段的正反例。接下来等验收线核对放行就可以开工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m19s · 测试耗时 0s · Token 666.6k（in 620.6k / out 45.9k / think 18.8k / cache 7.03M） · 1 轮
- **相关产出**：提交 `8f490071` · [docs/log/tasks/T-20261202-s2-8-3-next04-cross-sync.md](../../../log/tasks/T-20261202-s2-8-3-next04-cross-sync.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-03 04:50:22 +09:00）

- **做了什么**：这一单只改规范文字和示例：把 Arena 卷里过时的写法和“待拍板”标记清干净，并顺手对齐另外四卷。设计卡列的每处改动我都对照现行规范查过，依据都在（比如 W0204 已退役、冻结 Vec 已裁撤、E0706 已退役），没有改编译器，影响面预测为空。实施方提的两个确认项（只刷新文法生成物里的哈希注释、顺手在诊断登记卷补半句）都放行。另外发现一个要您留意的事：类型集泛型上能不能直接给字段赋值（v.x = n），现在编译器报错、规范也没写，已登记为 D365。我要求规范这次只照现状写，不预设以后一定放开，以后由您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m47s · 测试耗时 0s · Token 1.35M（in 36 / out 14.4k / think 8.4k / cache 1.25M） · $1.23 · 20 轮
- **相关产出**：提交 `51d191f6` · [docs/handoff/T-20261202-s2-8-3-next04-cross-sync.md](../../../handoff/T-20261202-s2-8-3-next04-cross-sync.md)

#### 步骤 3：编码与自检（2026-12-03 05:05:23 +09:00）

- **做了什么**：本单编码与自检已全部完成，正在等待独立验收。我们把 Arena 规范卷里的过期标记、4 处实质陈旧条文和全部 9 段示例代码一次性清零并锁进了零债门禁，同时把内存总纲、存储卡片、语法卷、泛型卷与诊断表里的跨卷矛盾和类型集字段访问规则全部对齐并补齐了一对缺失字段的正反例语料。按验收线核对意见，顺手在诊断表 E0345 说明列补了半句索引，并仅刷新了三份语法生成文件头部的校验和注释行（每份仅动 1 行）。干净导出副本上的 45 项全量回归、310 项目录对账、3 刀刻意破坏的撤回变异以及全仓影响面预检均一次性通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m · 测试耗时 0s · Token 163.5k（in 114.9k / out 48.7k / think 6.7k / cache 8.57M） · 2 轮
- **相关产出**：提交 `173c72bf` · [docs/log/tasks/T-20261202-s2-8-3-next04-cross-sync.md](../../../log/tasks/T-20261202-s2-8-3-next04-cross-sync.md) · [docs/handoff/T-20261202-s2-8-3-next04-cross-sync.md](../../../handoff/T-20261202-s2-8-3-next04-cross-sync.md)

#### 步骤 4：主控预检与全量回归（2026-12-03 05:10:49 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-s2-8-3-next04-cross-sync。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m21s
- **相关产出**：提交 `bf6e6182`

#### 步骤 5：独立验收与对齐基准（额度上限，自动等待）（2026-12-03 05:24:16 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 8:20am (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-03 08:25:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 6：独立验收（PASS_WITH_NOTES）（2026-12-03 08:26:49 +09:00）

- **做了什么**：这一单只改规范文字，不改编译器行为。改动内容：清掉 Arena 卷里过时的说法和示例，把它锁进“零欠账”门禁；再把另外四卷里与已拍板规则矛盾的地方改齐，包括冻结 Vec、已退役的逃逸警告、已退役的 E0706 和不存在的 arena fn。另外把“类型集泛型可以直接读字段”这条现行规则正式写进规范。我写了 27 个独立探针，覆盖本地、导入、模块限定、同名异源、蓝图配对五种写法，结果都与新条文一致；把门禁或新增用例拆掉后，回归都会变红。因此判通过。唯一遗留是实施方新登的 D365：字段直接赋值 v.x = n 目前仍会报错。规范已如实写明这一点，是否放开留到后续排期。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m41s · 测试耗时 9m31s · Token 1.20M（in 14 / out 12.9k / think 788 / cache 1.01M） · $1.87 · 9 轮
- **相关产出**：提交 `60535943` · [docs/tests/2026-12-02_s2_8_3_next04_cross_sync_acceptance.md](../../../tests/2026-12-02_s2_8_3_next04_cross_sync_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_3_next04_cross_sync_probes/A01_direct_index_read/case.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_3_next04_cross_sync_probes/A01_direct_index_read/case.jn)（共 44 个探针文件） · [docs/handoff/T-20261202-s2-8-3-next04-cross-sync.md](../../../handoff/T-20261202-s2-8-3-next04-cross-sync.md)

#### 步骤 7：合入本地 develop 并关闭（2026-12-03 08:26:51 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（d59ee50b，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `d59ee50b`

#### 任务 T-20261202-s2-8-4-next03-sync-closeout · S2.8 第 4 片：next/03 同步主体文书闭环、四卷 G-05 清零收官与 E0208/E0213/E0215 绕检测试

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-03 08:36:58 +09:00）

- **做了什么**：这一步已完成第 0 步全量排查和设计卡提交，没有改动任何实现代码。我们查清了 GC 规范卷里还留着 5 处旧的待裁定标记、1 段脱糖伪代码和几处历史表格滞后，也亲手在参考运行时里跑通了三条 GC 安全码绕检后的真实内存违例与近邻正例。本单没有需要您拍板的规范分歧，只把几项工程口径和实测结论写给核对线确认，核对通过后即可直接进入收官编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m2s · 测试耗时 0s · Token 375.3k（in 327.3k / out 48.0k / think 21.1k / cache 5.46M） · 1 轮
- **相关产出**：提交 `79b70911` · [docs/log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md](../../../log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-03 08:39:48 +09:00）

- **做了什么**：这一单负责收尾：把 GC 规范卷 next/03 里早已过时的“待裁定”等字样和状态说明清理干净，把它纳入“零债务”自动门禁，并给三条 GC 安全报错码补上“绕过静态检查后运行期确实会出事”的测试。我按现行规范和工具逐项复核了设计卡。基线数字（next/03 有 5 处待裁定标记、1 个解析不过的伪代码块）和实施方写的一致；我还用临时程序抽查了 E0213，绕过检查后运行期确实在 drop 钩子读字段的那一行出错。方向和范围都正确，只有一处要纠正：缺陷台账 F-9 的“已修”证据被写成了规范里并不存在的一句话。这个和其他几条小补充都已写进补充要求，可以直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m45s · 测试耗时 0s · Token 2.10M（in 52 / out 16.6k / think 7.0k / cache 1.98M） · $1.55 · 28 轮
- **相关产出**：提交 `0804c0e0` · [docs/handoff/T-20261202-s2-8-4-next03-sync-closeout.md](../../../handoff/T-20261202-s2-8-4-next03-sync-closeout.md)

#### 步骤 3：编码与自检（2026-12-03 08:59:18 +09:00）

- **做了什么**：S2.8 准备批次最后一片已经按核对意见全部实现完毕，并完成了导出副本全量回归与撤回变异验证。我们把 GC 规范卷里剩余的旧标记、滞后说明和脱糖伪代码全部清零并锁进了自动零债门禁，同时补齐了三条 GC 安全码的绕检运行期后果和近邻正例测试，至此盘点出的全部五个绕检缺口均已闭环。所有检查项、影响面扫描和预检门禁全部通过，现已自检通过，可以交由独立验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m29s · 测试耗时 0s · Token 176.3k（in 130.2k / out 46.1k / think 10.5k / cache 10.99M） · 2 轮
- **相关产出**：提交 `37217149` · [docs/log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md](../../../log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md) · [docs/handoff/T-20261202-s2-8-4-next03-sync-closeout.md](../../../handoff/T-20261202-s2-8-4-next03-sync-closeout.md)

#### 步骤 4：主控预检与全量回归（2026-12-03 09:03:27 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261202-s2-8-4-next03-sync-closeout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m4s
- **相关产出**：提交 `b2bdbf91`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-03 09:15:10 +09:00）

- **做了什么**：这一单把 next/03（GC 与托管堆）卷里过时的“待裁定”字样和滞后描述全部清理干净，并把这一卷加入“零债卷”名单，由门禁锁死。至此 next/07、05、04、03 四卷的示例代码和未决标记都已清零。另外补了三条 GC 安全规则的“绕过检查器硬跑”测试，证明这三条规则拦下的确实是会出内存错误的程序。我另写了 17 个探针，又故意拆掉 4 处防线做撤回试验，每次都被测试准确抓到，所以判定通过。唯一的小瑕疵是：实施方在台账里写四卷以外还有 6 处正反例混写的代码块，我实测只有 5 处，已在台账末尾追加更正，不影响本单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m40s · 测试耗时 5m · Token 6.83M（in 106 / out 34.5k / think 9.8k / cache 6.63M） · $3.36 · 55 轮
- **相关产出**：提交 `a27c61e6` · [docs/tests/2026-12-03_s2_8_4_next03_sync_closeout_acceptance.md](../../../tests/2026-12-03_s2_8_4_next03_sync_closeout_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-03_s2_8_4_next03_sync_closeout_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-03_s2_8_4_next03_sync_closeout_probes/README.md)（共 16 个探针文件） · [docs/handoff/T-20261202-s2-8-4-next03-sync-closeout.md](../../../handoff/T-20261202-s2-8-4-next03-sync-closeout.md)

#### 步骤 6：合入本地 develop 并关闭（2026-12-03 09:15:13 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（e6ba6a9b，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `e6ba6a9b`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261202-s2-8-1-audit-next07 · S2.8 第 1 片：spec_audit expect=/skip=m6 与 ZERO_DEBT_VOLUMES 硬门槛、next/07 清理拆块、35 号同步 new stack 例与 E0310 绕检测试

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h14m（Agent 51m28s + 测试 22m57s）
- **累计 Token 与费用**：agy 531.4k · claude 8.15M ($5.13)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-s2-8-1-audit-next07.md) · [交接单](../../../handoff/T-20261202-s2-8-1-audit-next07.md) · [详细流水](runs/T-20261202-s2-8-1-audit-next07.md)
- **需你留意的任务事项（共 9 项）**：
  - spec_audit 每段前加 resetCompilerState() 后，除 next/07 外各卷 D3=21、D3f=33 均无任何漂移；D5 扩口正则在尚未清理的卷上新增 8 条计数（全库 D5 75→78），因未纳入 ZERO_DEBT_VOLUMES，E15 保持通过同时锁死 next/07 零债。
  - 按第 0 步核对补充完成两项同触点连带修复：context_packer 改为直接导入 fence_extractor 的围栏匹配函数消除副本（64/64 通过），并在 next/07 卷首 L4 补 G-37 故障分级修订注记对齐 §2 第 4 条。
  - E0310 绕检在 handle(own) 上由 K7 域末拆除兜底回收、在 gc 引用上会触发 GC_AUDIT_TRUTH_INCONSISTENT，本单不碰 jrt，绕检测试覆盖 String/heap/Vec/聚合/自定义 drop 的确定性泄漏与 str/视图结构体的确定性 UAF；MEMORY_CODES（实际位于 compiler/src/backend/js/corpus.ts）加入 E0310 后 E23 疑似误拒零增量（拒绝且违例 +1 来自 35 号新例 A6-N4）。
  - 围栏正则放宽后，35 号公理语料第一次能被 extractSegments 正常切段：从误判成 1 个未闭合围栏变成 75 段，每段都带 k0/编号/mode= 这些未识别属性。它目前不在 spec_audit 扫描范围，没有影响；以后要扫 tests/ 目录前，得先给这些属性加白名单。
  - MEMORY_CODES 新加的 E0310 目前对 E23/E24 各桶零影响，也没有测试锁住，只为将来“被 E0310 拒绝但运行干净”的语料兜底。
  - 零债门禁不拦“给干净代码段加 fragment 标记”：代码没诊断时 D3f 本来就是 0，没有实际危害。
  - 绕过检查器执行 handle(own) 或 gc 元素的 new stack 时，jrt 分别是在域结束时兜底回收、触发内部断言 GC_AUDIT_TRUTH_INCONSISTENT。这只在绕检时出现，被接受的程序不受影响；以后若往语料里加 gc 元素的 E0310 反例，会被判成审计缺陷。本单没有登记台账。
  - next/07 卷首 L4 的 G-37 故障分级注记已顺手对齐 §2 第 4 条，原本留给 S2.8-Z 的这处矛盾已经消除。
  - 台账 G-05 只追加了“S2.8-1 阶段已验收”，仍是待落地状态；要等 S2.8-2/3/4 依次把 next/05、04、03 加进 ZERO_DEBT_VOLUMES 并清零后才关闭。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词的台账收尾口径要求在交接单点名的台账条目末尾追加“已验收”，默认该条目由本单关闭；但本单点名的 G-05 写明只推进、不关闭。照写会误导成已关闭，所以改为追加“S2.8-1 阶段已验收；G-05 整体仍待落地”。

#### T-20261202-s2-8-2-next05-closeout · S2.8 第 2 片：next/05 Q1～Q4 裁定同批落地（G-49～G-51）、三处混写块拆分清零与 E0335 绕检测试

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h6m（Agent 43m9s + 测试 23m16s）
- **累计 Token 与费用**：agy 532.8k · claude 16.72M ($7.59)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-s2-8-2-next05-closeout.md) · [交接单](../../../handoff/T-20261202-s2-8-2-next05-closeout.md) · [详细流水](runs/T-20261202-s2-8-2-next05-closeout.md)
- **需你留意的任务事项（共 15 项）**：
  - 交接单与计划文档将 E0348 全名误写为未登记名 E0348_INVALID_LVALUE 且漏写 `?`，已按 next/08 真值源与核对补充 #1 统一落地为 E0348_TYPE_NOT_PROVABLE 与 `.name()?` 形态，并在 spec_gap_ledger.md G-50 格注明拍板原文差异。
  - 本单严守“不改编译器语义检查代码”边界，未改动 call_sig.ts:960/971 仍含“规范未规定其余写法的诊断码”的报错文案，已按核对补充 #4 在 spec_gap_ledger.md G-50 格登记残留项与退役时机（下次触碰 call_sig.ts 时改为引用 core/02 §3.5）。
  - 按核对补充 #3 与全量语料实测评估，未将 E0335 纳入 corpus.ts MEMORY_CODES（纳入会造成 30 条既有静态语料误判 suspectedFalseReject），改由 s2_8_bypass_tests.ts 4 组默认/严格双模式用例覆盖 E0335 运行期后果。
  - 按核对补充 #5 实测发现 Arena 指针经 `.get()?` 作位置调用前缀（p.get()?.f = v）在现行编译器报 E0324，与 core/02 §3.5 写明的 E0106 不一致，已通过 ledger_seq.ts 取号新登记 spec_gap_ledger.md G-53 交用户裁定，本单不解决。
  - 新登台账 G-53（实施方经 ledger_seq 领号，验收线远端 peek 已核实归属本单，探针 H17 复现）：Arena 指针 p.get()?.f = v 现行编译器报 E0324，core/02 §3.5 写 E0106，两者不一致，待用户裁定。
  - call_sig.ts placeCallType 两处 E0348 报错文案（L960/L971）和函数注释（L945–946）仍写“规范未规定诊断码 / 登记待用户裁定”，已记在 G-50，下次碰这个文件时改为引用 core/02 §3.5。
  - next/05 段#7 的 skip=m6 块没有补 Session 桩；现在按 skip=m6 口径能通过，M6 放开后会多报 E0347，到时要补桩并改成 expect=E0704。
  - regression_catalog.md §1 E16 的文字数字还是合入前的 2896 条（合入后实测 2929，develop 侧原本就写 2893，同样滞后）；--catalog 不核对数字，建议波次出口统一刷新。
  - s2_8_promotion_plan S2.8-4 第 ③ 条的 defect_ledger RISK-1 清理本单已经做完，S2.8-4 开单时可以划掉。
  - 实施日志里的 E16 2896 / E23 607 是合入 develop 前（7f8cc39a）的实测，事实块 2929 / 615 是合入后的数字；差额来自 develop 新增的 49 个语料文件，不是虚报。
  - regression_catalog.md 的 E15/E16/E20/E23/E24 五行，在最前面补写了合并 b81bb302 之后的实测数字：E15 204 条，E16 2937 条（run 2915/2915），E20 167 通过（编号 #164～#167 是本单的 4 组用例），E23 接受且干净 617，E24 默认种子缺陷 0/0。这样也纠正了此前 E16 文字数字滞后的问题。
  - G-53 还开着，等用户裁定：Arena 的 p.get()?.f = v，编译器现在报 E0324，core/02 §3.5 写的是 E0106。
  - call_sig.ts 里的 E0348 报错文案和函数注释仍写“规范未规定”，按 G-50 定的时机退役：下次改这个文件时改为引用 core/02 §3.5。
  - next/05 的 skip=m6 块还没补 Session 桩，等 M6 放开时要补桩并改成 expect=E0704。
  - regression_catalog.md 的 E16 数字之前停在旧值，这次解冲突时已改成合并后实测的 2937 条，上一轮这条提醒可以关掉了。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §1 与“用户已定”第 2 条（来源是 s2_8_promotion_plan.md §4 Q2 拍板文本）点名要写“E0348_INVALID_LVALUE”，但 next/08 登记表没有这个名字，按铁律 2 也写不进规范。只读核对时按验收 SOP §6.1 的“交接单错漏裁断”放行，改用登记表里的现名；问题出在计划起草阶段：选项文本没有对照注册表核对全名，用户就按错的名字拍了板。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §4 要求撤回变异精准变红，但 tests/runtime/exec_tests.ts 遇到第一个失败就退出。jrt 侧变异（V4/V5）先被更早的既有用例拦下，看不出本单新增用例是否独立锁住；验收线临时写了只跑 S2.8-2 四组用例的运行器复测（测完已删）。建议 exec_tests 支持按名字过滤或失败后继续。

#### T-20261202-s2-8-3-next04-cross-sync · S2.8 第 3 片：next/04 陈旧条文与示例清零 + core/00、core/05、next/00、next/01 跨卷对齐（G-36 / G-52 / G-46）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 47m39s（Agent 32m47s + 测试 14m52s）
- **累计 Token 与费用**：agy 830.1k · claude 7.06M ($5.48)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-s2-8-3-next04-cross-sync.md) · [交接单](../../../handoff/T-20261202-s2-8-3-next04-cross-sync.md) · [详细流水](runs/T-20261202-s2-8-3-next04-cross-sync.md)
- **需你留意的任务事项（共 11 项）**：
  - 按第 0 步核对补充 #2 与 SOP §4.3 顺手在 next/08 E0345 判定说明列补半句 G-46 / next/01 §3.3 索引，未动码号/全名/级别/状态列，registry.gen.ts 零字节变化、diag-check 零漂移。
  - 按第 0 步核对补充 #1 改 next/00 §6.1 后运行 grammar-sync 仅刷新三份生成物头部 sha256 注释行（各 +1/-1 行，正文零变化），grammar-check 零漂移。
  - 第 0 步新登记的基线既有 Minor D365（类型集赋值左值 v.x = n 未接入 resolveTypeSetField 误报 E0339）本单不改编译器，next/01 §3.3 已按核对补充 #3 中性注明其现行仍报 E0339 并由 D365 跟踪。
  - 补齐 G-46 缺失的 E0339 单分支语料 E0339-N199.jn 与 E0339-P58.jn（含 good() jrt 实跑断言 42），与既有 E0345-N368 / E0519-N38..N40 构成三码闭环。
  - 台账 G-05 仅追加 S2.8-3 next/04 清零进展注记、保持待落地状态，留待 S2.8-4 清零 next/03 后统一关闭。
  - 实施方新登编译器台账 D365（开放，Minor）：类型集形参 <T: A | B> 上直接赋值字段 v.x = n 现行报 E0339，而读字段 v.x、可选链 v?.x 和 mut v.x 实参都放行；next/01 §3.3 已按现行行为写明并指向 D365，留后续排期。
  - 按第 0 步核对补充 #2 和实施 SOP §4.3，在 next/08 E0345 判定列补了半句 G-46 索引；registry.gen.ts 没有变化。
  - next/00 §6.1 改动后跑了 grammar-sync，三份文法生成物只有 sha 注释行变化（516835907524→76c39adf0626），正文没有变化。
  - next/04 段#5 自带一个用户 HashMap 最小桩（insert 是空实现），因为内建和标准库目前都没有 HashMap；标准库提供 HashMap 后需要复核这一段。
  - 语句级 @safe 不能贴在 for 语句上（会报 E0112），所以 next/04 §6.6 里“for x in s 须在 @safe 覆盖下”实际只能靠函数级 @safe 满足；条文本身不矛盾，只提醒示例作者。
  - G-05 只追加了 S2.8-3 阶段已验收，整体要等 S2.8-4 清零 next/03 后才关闭。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §2 写不改四个 *-sync 生成物，但“用户已定 #3”要求删除 next/00 §6.1 L432 的 arena fn 残留且“完成标准 #2”要求 grammar-check 退出码 0；实际 ebnf_sync.ts 对整份 next/00 计算 sha256 写入三份生成物头部注释并做字节级比对，改非文法区也必须运行 grammar-sync 仅刷新头部 sha256 注释；已对照 git_commit.md §7 写入请验收线确认项 #1 处理。

#### T-20261202-s2-8-4-next03-sync-closeout · S2.8 第 4 片：next/03 同步主体文书闭环、四卷 G-05 清零收官与 E0208/E0213/E0215 绕检测试

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 47m59s（Agent 38m55s + 测试 9m4s）
- **累计 Token 与费用**：agy 551.6k · claude 8.93M ($4.90)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md) · [交接单](../../../handoff/T-20261202-s2-8-4-next03-sync-closeout.md) · [详细流水](runs/T-20261202-s2-8-4-next03-sync-closeout.md)
- **需你留意的任务事项（共 6 项）**：
  - MEMORY_CODES（compiler/src/backend/js/corpus.ts:167）不以是否为绕检码划分（E0310 已在其中），经实测与核对线确认维持不变，避免把 13 条无别名刺激的静态反例误划入疑似误拒，三码运行期后果由 s2_8_bypass_tests.ts 独立闭环。
  - S2.8 目标四卷（next/07、05、04、03）受控五维已全清并由 ZERO_DEBT_VOLUMES 锁死（G-05 四卷子项标已修待验收），但四卷外旧卷实测仍存 6 处 ✅/❌ 混写块（core/02–04、next/00、02、06 各 1 处）及 spec_audit D3=13、D3f=26 残留，留后续专题清收。
  - 按第 0 步核对补充落实连带澄清：next/03 §3.2 L219 明确为源栈槽控制块原地清零（buf = NULL, len = 0）以实打实关闭 03/F-6，并同步 defect_ledger.md §C.5 已关闭条目状态格。
  - G-05 台账里“四卷外 6 处 ✅/❌ 混写块（含 next/00 1 处）”验收实测为 5 处（core/02 L427、core/03 L242、core/04 L348、next/02 L632、next/06 L98），next/00 那一处没能复现；已在 G-05 状态列末尾追加更正，G-05 整条仍留待后续专题。
  - 引用精度提醒：next/03 附录 B #14 的 detach_fn 依据应引 §7 开头总则（当前 L496），defect_ledger §C.5 第 14 条用的是会漂移的行号指针“L515”，后续改 next/03 时可顺手改为按节或条引用。
  - 门禁覆盖面：E0208/E0213/E0215 仍不在 MEMORY_CODES 中，三码的运行期后果只由 s2_8_bypass_tests.ts 锁住，E23/E24 差分通道不覆盖。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261202-s2-8-4-next03-sync-closeout.md §用户已定 第 3 条要求核查 tools/corpus.ts 中的 MEMORY_CODES，但仓库中不存在该文件，实际路径为 compiler/src/backend/js/corpus.ts；已通过全仓检索定位真实文件并完成实测核查。
<!-- ORCH:END:human_summary -->
