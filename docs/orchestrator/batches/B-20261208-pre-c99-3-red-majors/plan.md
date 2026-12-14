# 批次 `B-20261208-pre-c99-3-red-majors` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-pre-c99-3-red-majors | C99-3 前红牌清零与用户算符闭环单：关闭 🔴 D404 + 🔴 D406 + ⚪ D405 + 🔴 D396（A1） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261208-pre-c99-3-red-majors | [交接单](../../../handoff/T-20261208-pre-c99-3-red-majors.md) · [流水](runs/T-20261208-pre-c99-3-red-majors.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261208-pre-c99-3-red-majors | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】任务日志 §2.1 给的检索口径（grep '"ImplDecl"'，排除生成物后 23 | 低 | 已处理 | [issues/T-20261208-pre-c99-3-red-majors.md](issues/T-20261208-pre-c99-3-red-majors.md) | — |
| P02 | T-20261208-pre-c99-3-red-majors | R1（缺触点，D396）：在 §2.2 触点矩阵和 §3.1 项 4 补入以下 ImplDecl 消费点，逐条写明“改”或“不改及理由”：① resolve/r | 高 | 已处理 | [issues/T-20261208-pre-c99-3-red-majors.md](issues/T-20261208-pre-c99-3-red-majors.md) | — |
| P03 | T-20261208-pre-c99-3-red-majors | claude 撞上额度上限（You've hit your 5-hour limit · resets 5am (Asia/Tokyo)），自动等待至 2026 | 低 | 已处理 | [issues/T-20261208-pre-c99-3-red-majors.md](issues/T-20261208-pre-c99-3-red-majors.md) | — |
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

- **背景与目标**：在启动 `M0.2.3` 最终收官单 `C99-3`（`E50` 全量 `jrt ↔ C99` 黄金差分与 `v0.2` 正式准出）前，一次性清零全仓全部 **3 条开放 🔴 Major** 并补齐紧密配对的 C99 用户 `@operator` 能力，避免 `E50` 全量差分与 ASan 门禁撞墙，使全仓重新回到 **开放 🔴 Major = 0** 的干净基线。
- **本单具体修什么（4 项均为根本解决）**：
  1. **🔴 [`D404`](../../../../ledger/compiler.md#d404)（C99 `return` 局部可变 `Vec` 触发 ASan `double-free`）**：统一 `return local`（含 `var`/`val` 容器）与 `return own local` 的移出失活逻辑，返回拷贝后立刻清源槽 `_alive`（及 GC 影子槽），彻底根除二次释放。
  2. **🔴 [`D406`](../../../../ledger/compiler.md#d406)（共用 GC 降级层安全点判定漏掉用户 `==`/`!=`/`[]` 算符）**：补齐 `gc_roots.ts` `mayHitSafepoint` 对用户 `@operator`（含 `==`/`!=`/`[]` 等 14 个白名单算符）的安全点识别，消除 `jrt` 漏根并为 `D405` 扫除 UAF 隐患。
  3. **⚪ [`D405`](../../../../ledger/compiler.md#d405)（C99 后端支持 14 个白名单用户 `@operator`）**：在 `lower/mono.ts` 统一收集算符命中的用户 `@operator` 方法，并在 `backend/c99/` 补齐调用发射，与 `D406` 同批落地保证零 UAF 并打通 `spec_corpus` 用户算符正例差分。
  4. **🔴 [`D396`](../../../../ledger/compiler.md#d396)（经类型别名写固有 `impl` 绕过规则，按你 2026-12-08 拍板 **方案 A1**）**：按 `R03 §1.5 IT-1 (f)` 先展开类型别名——本包用户 `struct`/`enum` 别名合法放行且全链路（检查器/`borrow_cfg`/`jrt`/`mono`/`c99`）按真实名义类型登记；引用构造器维持 `IT-1 (h)` 报 `E0516`；非本包/内建名义类型及原语/切片/非名义类型统一报 `E0513`；同步在 `R03 §1.1` 第 2 条与 `R15` `E0513` 补写半句说明并跑 `diag-sync`。
- **明确不做什么**：不建 `c99_diff.ts`（`E50`）也不做 L2 性能基准回填（归下一单 `C99-3`）；不碰范围外 Minor（`D394`/`D395`/`D399`/`D400`/`D401`）；不改 `runtime/c99/` 纯 C 源码。
- **开跑前置**：请审阅本节并推送本批起草提交至 `origin/develop` 后，执行 `node tools/orchestrator.ts run B-20261208-pre-c99-3-red-majors`（已配 `step0_required: true`，走完整 `E1–E49` 回归 + 新种子 `fuzz`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-08 03:04:20 +09:00）

- **做了什么**：本轮完成了红牌清零单的第 0 步全链路排查与结构设计卡，四条台账都在基线上实测复现并找准了唯一根因，没有待用户拍板的悬而未决项。排查中把每项的隐藏连带缺口也一并查全：比如容器二次释放其实覆盖所有非共享局部和解包路径、C99 用户算符除单态化漏收外还有方法名硬编码和不等号未取反等五处缺口、别名写固有实现还牵涉跨包孤儿检查。设计卡已把四项方案、18 条失败关闭防线和零漂移影响面预测提交入库，交由验收线核对后即可进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m41s · 测试耗时 0s · Token 499.5k（in 421.2k / out 78.4k / think 46.4k / cache 16.88M） · 1 轮
- **相关产出**：提交 `723d294e` · [docs/log/tasks/T-20261208-pre-c99-3-red-majors.md](../../../log/tasks/T-20261208-pre-c99-3-red-majors.md)

#### 步骤 2：第 0 步独立核对（MINOR_FIX）（2026-12-08 03:09:02 +09:00）

- **做了什么**：这一步只审实施方写的修复方案，代码还没动。四个问题的修法方向都对：D404 收口到同一个所有权移交入口，D406 统一了安全点判定，D405 按规范补齐了 14 个算符，D396 按您定的 A1 口径先展开别名再判。D396 有个缺口：方案说全流水线都按展开后的真实类型处理，但还有 5 处代码仍按别名的名字登记方法、常量或析构钩子，方案里既没列出来也没说明为什么不用改。其中一处会让 jrt 漏认析构钩子，可能错误地省掉 Arena 检查，所以退回补完触点表，不涉及需要您拍板的事。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m35s · 测试耗时 0s · Token 3.17M（in 66 / out 26.7k / think 14.8k / cache 3.02M） · $2.16 · 35 轮
- **相关产出**：[docs/handoff/T-20261208-pre-c99-3-red-majors.md](../../../handoff/T-20261208-pre-c99-3-red-majors.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-08 03:14:20 +09:00）

- **做了什么**：本轮已按验收线首轮核对意见完成第 0 步设计卡修订：把遗漏的五处别名实现触点（关联常量解析与校验、Arena 检查消除器、GC 环图与签名摘要）逐条核实并纳入方案，理清了 Arena 检查消除器在不违反导入禁令下复用同一展开回调并失败关闭的边界，补充了对应的三条防线与端到端回归用例。同时吸收了验收线关于 14 算符全集、只读形参守卫、收窄枚举比较安全点、以及同步修订两卷规范措辞的全部口径补充。修订版已提交入库，交由验收线复核放行后即可开始编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 5m14s · 测试耗时 0s · Token 90.8k（in 60.3k / out 30.5k / think 9.7k / cache 4.36M） · 2 轮
- **相关产出**：提交 `5f6f2af0` · [docs/log/tasks/T-20261208-pre-c99-3-red-majors.md](../../../log/tasks/T-20261208-pre-c99-3-red-majors.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-08 03:15:16 +09:00）

- **做了什么**：实施方按上一轮意见把漏掉的 5 处代码全部补进了方案：关联常量、常量校验、jrt 的 Arena 检查消除、GC 环分析和签名摘要，现在都会先展开别名、再按真实类型处理。jrt 的 Arena 检查消除模块不能引用语义层代码，这一点改为复用已有的回调，拿不准时一律不消除检查。我核对了这几处说法，与代码一致，可以进入编码。还有一个提醒：方案把“哪些 == 比较可能执行用户代码”的判断收窄了，以减少无谓开销；我要求遇到信息不全的情况一律按“可能执行”保守处理，免得收窄后漏登记 GC 根。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 48s · 测试耗时 0s · Token 839.0k（in 10 / out 4.2k / think 1.6k / cache 781.4k） · $0.67 · 6 轮
- **相关产出**：提交 `62eb749b` · [docs/handoff/T-20261208-pre-c99-3-red-majors.md](../../../handoff/T-20261208-pre-c99-3-red-majors.md)

#### 步骤 5：编码与自检（2026-12-08 04:15:54 +09:00）

- **做了什么**：完成 T-20261208-pre-c99-3-red-majors 四项红牌与用户算符闭环（D404/D406/D405/D396 全部 4×根本解决、0 临时措施）：(1) D404 在 C99 consumeValOwnership 单一入口失活非 SharedValue 活局部并清零 GC 根，同源收口 ??/?/catch 解包、ToHeapDyn、emitBlock outerSlot 复合根与 never 尾返；(2) D406 在 backend/lower/gc_guards.ts 抽离闭世界 collectManualEqOrdTypes + 失败关闭 typeMayHaveUserEqOrOrd 共用入口，覆盖 ==/!=/[]/[]=/op= 安全点与 IndexExpr call_arg_read 守卫（JS/C99 双侧消费）；(3) D405 在 mono.ts 新增 MonoProgram.operatorFns 经 core/operator_attr.ts 单源收集全 14 串 / 15 形态与 impl Eq/Ord（含复合字段递归），C99 删 binaryOpMethodName 改经 tryFindMonoOperator/findMonoOperator 失败关闭分派并补全 != 取反、[]=、只读 self op=、自动脱壳与 KA/KB 守卫；(4) D396 按用户方案 A1 经 sema/type_subst.ts resolveImplTargetType 全流水线 16 处 + arena_elide 回调复用与 FC-19 失败关闭收口，并同步 R03 §1.1 与 R15 E0513/E0516。提交 033ccf36 通过 node tools/orchestrator.ts verify（regress 49/49、catalog 一致、impact_scan 0 预测外变化、patch_census S=79(+1) F=29 T=5 R=243 W=123(+1) K=47 G=12）、spec_corpus --cross-check 3211×5+16 差异 0、fuzz seed 503446000（n=3000）0/0 健全性缺陷、RW11/RW12/D04–D13 全探针通过及 6/6 撤回变异杀伤；文档与台账已于 b08bcf25 收口并过 preflight 全项，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 49m15s · 测试耗时 11m19s · Token 933.0k（in 729.2k / out 203.8k / think 57.7k / cache 54.37M） · 3 轮
- **相关产出**：提交 `b08bcf25` · [docs/log/tasks/T-20261208-pre-c99-3-red-majors.md](../../../log/tasks/T-20261208-pre-c99-3-red-majors.md) · [docs/handoff/T-20261208-pre-c99-3-red-majors.md](../../../handoff/T-20261208-pre-c99-3-red-majors.md)

#### 步骤 6：主控预检与全量回归（2026-12-08 04:21:03 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261208-pre-c99-3-red-majors。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m2s
- **相关产出**：提交 `d30dda3b`

#### 步骤 7：独立验收与对齐基准（额度上限，自动等待）（2026-12-08 04:29:12 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 5am (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-08 05:05:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 8：独立验收（PASS_WITH_NOTES）（2026-12-08 05:13:51 +09:00）

- **做了什么**：这一单修了四个老问题：C99 后端在 return 局部容器时重复释放内存；用户自定义 ==、[] 等运算符在 GC 下漏登记临时对象；C99 不支持用户自定义运算符；经类型别名写 impl 能绕过孤儿规则。我另写了 18 组新探针（跨模块、.jni 配对、同名类型、泛型等写法），修复后全部通过，而同样的探针在修复前的代码上会报内存错误或漏根。我还逐个撤回了 5 处关键改动，每次都有测试变红，说明新加的测试确实锁住了修复，所以给通过。验收中另发现两个修复前就存在、和本单无关的小问题，已登记为 D407 和 D408，留给后续单处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m50s · 测试耗时 2m2s · Token 8.98M（in 94 / out 39.4k / think 6.8k / cache 8.87M） · $3.15 · 49 轮
- **相关产出**：提交 `ab12304d` · [docs/tests/2026-12-07_pre_c99_3_red_majors_acceptance.md](../../../tests/2026-12-07_pre_c99_3_red_majors_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_3_red_majors_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_3_red_majors_acceptance_probes/README.md)（共 41 个探针文件） · [docs/handoff/T-20261208-pre-c99-3-red-majors.md](../../../handoff/T-20261208-pre-c99-3-red-majors.md)

#### 步骤 9：合入本地 develop 并关闭（2026-12-08 05:13:53 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（3009daec，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `3009daec`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261208-pre-c99-3-red-majors · C99-3 前红牌清零与用户算符闭环单：关闭 🔴 D404 + 🔴 D406 + ⚪ D405 + 🔴 D396（A1）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h50m（Agent 1h32m + 测试 18m24s）
- **累计 Token 与费用**：agy 1.52M · claude 16.65M ($8.31)
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-pre-c99-3-red-majors.md) · [交接单](../../../handoff/T-20261208-pre-c99-3-red-majors.md) · [详细流水](runs/T-20261208-pre-c99-3-red-majors.md)
- **需你留意的任务事项（共 8 项）**：
  - library/archive/v2.0_std/core/error.jn 在 impact_scan 中总错由 123 降至 122（已在 impact-predict expected_other_change 登记）：因 decl_index.ts knownHead 补齐 NOMINAL_BUILTIN_TYPES，impl AnyError 不再与 E0513 叠报冗余 E0516。
  - D396 保留 NOMINAL_BUILTIN_TYPES（如 SlotBuf，H38_user_named_slotbuf_reserved.jn）无条件报 E0513，对非保留内建宿主名允许模块内用户自定义同名类型（如 h05_arena_names_five_dims/acme/mod.jn 的 pub struct BumpArena 与 library/builtin/domains.jni 自声明），确保全仓 8557 文件零误伤。
  - 同源修复两处与主任务直连的底层缺口：(a) C99 emitReturnStmt 遇到 never 尾表达式（如 if flag { return a } else { return b }）不再生成 /*void*/0 赋值编译错误；(b) backend/js/gen.ts staticPath 对数组长度常量位 [S.K]i64 补齐唯一非泛型固有 impl 常量兜底（与 evalConstExpr 同口径）。
  - 新登记 D407（⚪ 能力缺口，基线既有）：C99 用类型别名名作路径头访问关联函数或关联常量（A.mk()、A.K）时失败关闭 UNRESOLVED_IDENT，jrt 正常；建议在 C99-3 的 E50 全量差分前处理。
  - 新登记 D408（🟡 Minor，基线既有）：impl Trait for 别名 中方法形参写成展开后的真实类型时误报 E0511；这也是 type T = String; impl Eq for T 在 E0513 之外多报一条 E0511 的原因。
  - D396 检查器对非保留的内建宿主名，允许本包有同名用户类型遮蔽（isUserShadowedName，按声明来源判断）；NOMINAL_BUILTIN_TYPES 仍无条件报 E0513。这是兼容既有语料的口径，后续调整内建名清单时需同步考虑。
  - patch_census 的 S+1、W+1 分别来自 gc_guards.ts 的不可重载算符排除行和 typeMayHaveUserEqOrOrd 的类型种类 switch，经核对不算补丁增长。
  - 覆盖面提醒：E49 新增的 D16 只测单模块；跨模块和 .jni 配对下的用户算符与安全点只由本轮留出探针 H09/H12 覆盖，没有入库为回归。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】任务日志 §2.1 给的检索口径（grep '"ImplDecl"'，排除生成物后 23 个文件）与 §2.2 触点矩阵对不上：矩阵只覆盖约 15 个文件，其余文件缺少“不改，因为…”的逐条结论；验收线只能按同一口径自己重扫逐个比对，才发现漏掉 5 个按宿主名建键的消费点。
<!-- ORCH:END:human_summary -->
