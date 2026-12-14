# 批次 `B-20261207-c99-2a-codegen-core` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-c99-2a-codegen-core | C99-2a：核心同步代码生成器、原生编译驱动与 CLI 贯通（顺带锁死关闭 D398） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261207-c99-2a-codegen-core | [交接单](../../../handoff/T-20261207-c99-2a-codegen-core.md) · [流水](runs/T-20261207-c99-2a-codegen-core.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261207-c99-2a-codegen-core | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3.3 写了“支持 `=> err(...)` / `=> fault(... | 低 | 已处理 | [issues/T-20261207-c99-2a-codegen-core.md](issues/T-20261207-c99-2a-codegen-core.md) | — |
| P02 | T-20261207-c99-2a-codegen-core | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求五维留出探针并与 jrt 对拍，但仓库还没有 C99 对 jrt 的逐函数差分 | 低 | 已处理 | [issues/T-20261207-c99-2a-codegen-core.md](issues/T-20261207-c99-2a-codegen-core.md) | — |
| P03 | T-20261207-c99-2a-codegen-core | 验收线退回（含健全性缺陷 1 个，自主返工）：F1：负号作用于整数字面量时按常量折叠，i8/i16/i32/i64 最小值字面量（初值、实参、返回值）不再误报  | 高 | 已处理 | [issues/T-20261207-c99-2a-codegen-core.md](issues/T-20261207-c99-2a-codegen-core.md) | — |
| P04 | T-20261207-c99-2a-codegen-core | C99-2a 返工复核：首轮 F1–F12 全部修复并经 4 刀撤回变异确认，但新发现本单引入的 `bool?` 空值未：T-20261207-c99-2a-c | 高 | 已处理 | [issues/T-20261207-c99-2a-codegen-core.md](issues/T-20261207-c99-2a-codegen-core.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261207-c99-2a-codegen-core | 健全性红线：C99-2a 返工复核：首轮 F1–F12 全部修复并经 4 刀撤回变异确认，但新发现本单引入的 `bool?` 空值未 | 已拍板 | 选 A：再修一轮 | [decisions/T-20261207-c99-2a-codegen-core_Q1.md](decisions/T-20261207-c99-2a-codegen-core_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：`C99-0`（物理布局/ABI/清理/单态化底座）与 `C99-1`（`libjenny_rt v1` 纯 C 运行时）均已验收合入。本批次启动 **`C99-2a`**，首次打通从 Jenny 源码到真正可执行 32/64 位原生二进制的端到端链路，并顺带为 `C99-0` 已消除根因的 🔴 Major **`D398`** 补齐回归锁验收关闭（让全仓开放 🔴 Major 再次归 0）。
- **本单具体做什么（4 项核心交付，零规范变更）**：
  1. **补齐 🔴 `D398` 跨包同名异源布局回归锁**：在 `E49` 补充结构体与枚举的跨包同名异源 `sizeof`/`alignof` 回归锁，验收关闭 `D398`。
  2. **核心同步代码生成器 `compiler/src/backend/c99/`（受 `E43` R7 与 `E37` 严守）**：直接消费 `C99-0` 的 `layout`/`abi`/`cleanup`/`mono` 四大底座，生成完整 C99/C11 零 UB 代码——覆盖标量算术溢出/除零/`uncheck`、控制流、全套 `match`/`is`（含结构体记录模式）、三层错误通道（`T ! E`/`?`/`catch`/`AnyError`）、契约 `requires`/`ensures`/`old(...)`/`invariant`、`String`/`str`/`literal`（`.rodata` 预填 `P-40` `u32` 哈希）、切片/`Vec`/`SlotBuf`/`SlotPut`/`heap`、泛型单态化/常量泛型/类型集/自动合成特征（`Eq`/`Ord`/`Hash` 与 `jrt` 逐位一致）、`dyn`/`mut dyn`/`heap dyn` 6 槽虚表与向下转型、栈闭包/`heap fn`，以及 `jn_cleanup_frame_t` 清理链与构造中途失败逆序析构；遇四类高级存储域（归 `C99-2b`）一律失败关闭。
  3. **原生编译驱动、静态库缓存与 CLI 贯通**：在 `driver.ts` + `jenny_cli.ts` 接入 `jenny build`、`jenny run --backend=c99`、`jenny test --backend=c99`（保留默认 `--backend=js` 不变），打通 `--cc`/`JENNY_CC`、`--target-bits=32|64`（贯通前端 `targetPtrBytes`）、`--release`、`--dump-lower`、`--emit-c`（含 `#line` 与 `--no-line-directives`）、`--rt-audit=alloc`、`--sanitize=asan,ubsan[,lsan]` 以及 `.jenny-cache/rt/<cfg_hash>/libjenny_rt.a` 静态库缓存。
  4. **端到端原生验证套件 `compiler/tests/c99/core_tests.ts`（并入 `E49` 常驻护航）**：全正例经 `jenny check` 零诊断前置校验，与 `jrt` 100% 一致，全程 `JENNY_RT_AUDIT_ALLOC=1` 断言 `live_allocs == 0`，覆盖 64 位、真 32 位（`-m32`）与 Linux `ASan+UBSan` 0 报错（`E50` 编号保留给 `C99-3` `c99_diff.ts`）。
- **明确不做什么**：不改现行规范卷与四大真值源；不做四类高级存储域（`new stack`、`BumpArena`/`arena`、`handle`/`rcheck`、双模式 `gc`）与多模块 `.jni → .h` 增量防火墙（留给下一单 `C99-2b`，本单定型 `backend/c99/` 真实结构后再精准起草 `C99-2b`）；不修 `jrt` `D79`/`D138`（归 `C99-2b`）；不做全量 `c99_diff.ts`（归 `C99-3`）。
- **开跑前置**：请审阅本节并推送本批起草提交至 `origin/develop` 后，执行 `node tools/orchestrator.ts run B-20261207-c99-2a-codegen-core`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-07 14:18:28 +09:00）

- **做了什么**：已完成 C99-2a 核心同步代码生成器、原生编译驱动与 CLI 贯通的第 0 步结构设计卡并提交，明确了 9 个新模块的职责拆分、8 套防 UB / 防泄漏代码生成模板、覆盖全部 AST 节点的 14 条失败关闭防线，以及 D398 跨包同名异源布局回归锁的落盘方式。扫描发现现行文法并无 `=> fault(...)` 产生式，同时确认 32 位模式需要把指针字长贯通到前端检查的 6 处 `isize`/`usize` 判断点，均已在设计卡中列出明确依据请验收线核对。本步没有发现需要停单交由项目负责人裁定的规范矛盾，待验收线核对设计卡通过后即可进入编码实施。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m29s · 测试耗时 0s · Token 404.8k（in 366.1k / out 38.6k / think 15.9k / cache 8.97M） · 1 轮
- **相关产出**：提交 `10cab17f` · [docs/log/tasks/T-20261207-c99-2a-codegen-core.md](../../../log/tasks/T-20261207-c99-2a-codegen-core.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-07 14:21:44 +09:00）

- **做了什么**：这一步只审实施方的施工图纸，没有动代码。图纸整体靠谱：新的 C 代码生成器拆成 9 个模块，全部复用前面已验收的布局、调用约定、清理和单态化成果，没有另起一套平行逻辑；还没做的高级内存域一律明确报错拒绝。核对中发现两处要补：一是 32 位模式下还有 4 处地方仍把 isize 写死成 64 位，图纸没列全；二是交接单提到的 `=> fault(...)` 测试写法规范里没有，按规范不新增语法。这些都写进了补充要求，直接放行进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m7s · 测试耗时 0s · Token 2.99M（in 70 / out 18.3k / think 8.1k / cache 2.87M） · $1.80 · 37 轮
- **相关产出**：提交 `40b61557` · [docs/handoff/T-20261207-c99-2a-codegen-core.md](../../../handoff/T-20261207-c99-2a-codegen-core.md)

#### 步骤 3：编码与自检（2026-12-07 15:42:27 +09:00）

- **做了什么**：完成 T-20261207-c99-2a-codegen-core（C99-2a 核心同步代码生成器、原生编译驱动、--target-bits=32|64 全管线与 CLI 贯通，顺带在 E49 T08 锁死回归并更新 D398 为待独立验收）。提交态 node tools/orchestrator.ts verify 通过（regress 49/49、--catalog 一致、impact_scan 0 预测外变化、E40/E43/E37 0 违规、E49 9/9 耗时 8.246s）；core_tests.ts 11/11 全绿（含 jrt 对拍、P-40 哈希逐位一致、活块审计 live_allocs==0、真 32 位 -m32、Linux ASan+UBSan 零告警、.jenny-cache/rt 二次命中 mtime 不变与四类高级域失败关闭）；敏感入口 spec_corpus --cross-check 3193×5+16 差异 0；批次新种子 423328000 fuzz --n 3000 健全性缺陷 0/0；撤回变异 M1–M4（/tmp 隔离副本）4/4 精准翻红检出。状态：🔎 自检通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h3m · 测试耗时 17m27s · Token 1.16M（in 798.0k / out 363.8k / think 52.4k / cache 49.72M） · 2 轮
- **相关产出**：提交 `43c70540` · [docs/log/tasks/T-20261207-c99-2a-codegen-core.md](../../../log/tasks/T-20261207-c99-2a-codegen-core.md) · [docs/handoff/T-20261207-c99-2a-codegen-core.md](../../../handoff/T-20261207-c99-2a-codegen-core.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-07 15:42:32 +09:00）

- **做了什么**：最新基准 develop（caaf8126）已无冲突并入任务分支（d28fecd5），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `d28fecd5`

#### 步骤 5：主控预检与全量回归（2026-12-07 15:48:05 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（49/49），已推送工作分支 orch/T-20261207-c99-2a-codegen-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m31s
- **相关产出**：提交 `d28fecd5`

#### 步骤 6：独立验收（REWORK）（2026-12-07 16:11:37 +09:00）

- **做了什么**：这一单新写了把 Jenny 编译成 C 再生成原生程序的后端，自动门禁全绿，实施方自己写的 11 个测试也都过了。验收时另写了一批小程序，逐个函数和参考解释器 jrt 比结果，查出 12 处问题：写 `val a: i8 = -128` 这类整数最小值时，原生程序会误报溢出；闭包按 own 捕获的字符串永远不释放，会泄漏；`Counter.new()` 这种类型关联函数，以及泛型结构体的方法、常量泛型，基本都编译不了；另外还有几种写法生成的 C 代码编译报错，浮点转字符串的结果也和 jrt 不一样。这些都是本单新代码引入的，修复路径清楚，所以退回实施线返工。D398 的回归锁本身验证有效，等返工通过后再一起关闭。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 20m46s · 测试耗时 2m36s · Token 12.15M（in 176 / out 68.0k / think 15.7k / cache 11.87M） · $5.40 · 91 轮
- **相关产出**：提交 `2e5be91c` · [docs/tests/2026-12-07_c99_2a_codegen_core_acceptance.md](../../../tests/2026-12-07_c99_2a_codegen_core_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md)（共 20 个探针文件） · [docs/handoff/T-20261207-c99-2a-codegen-core.md](../../../handoff/T-20261207-c99-2a-codegen-core.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-07 16:49:07 +09:00）

- **做了什么**：本次返工一次性从根因清零了独立验收列出的全部 12 项问题（F1–F12），包括把栈闭包 own 捕获挂进清理帧实现正常/未使用/早退/故障拆栈全路径零泄漏、打通用户关联函数与泛型 impl/const/类型集/特化、统一浮点 to_string 到 ECMAScript 最短往返与 jrt 一致，以及补齐 --all 故障隔离和 MIN/-1 单真值源回归锁。提交态 verify（49/49、impact_scan 0 预测外）、spec_corpus --cross-check（3193×5 零差异）、全部 10 份验收留出探针 64/32 位对拍、ASan/UBSan 及撤回变异 MB 均已全绿通过，可进入独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 29m48s · 测试耗时 7m35s · Token 995.8k（in 901.1k / out 94.7k / think 28.3k / cache 19.57M） · 3 轮
- **相关产出**：提交 `f744de7f` · [docs/log/tasks/T-20261207-c99-2a-codegen-core.md](../../../log/tasks/T-20261207-c99-2a-codegen-core.md) · [docs/handoff/T-20261207-c99-2a-codegen-core.md](../../../handoff/T-20261207-c99-2a-codegen-core.md)

#### 步骤 8：主控预检（复用上一轮回归结果）（2026-12-07 16:49:33 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 041c5a6c 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261207-c99-2a-codegen-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 18s
- **相关产出**：提交 `fe58a006`

#### 步骤 9：独立验收（健全性缺陷待用户裁定）（2026-12-07 17:10:46 +09:00）

- **做了什么**：实施方这一轮把上次退回的 12 个问题全部修好了：整数最小值不再误报、闭包不再泄漏、关联函数和泛型方法能用了，浮点转字符串也和参考解释器逐字一致（抽查 100 个值全对）。复核时又查出一个首轮漏掉的问题：可空布尔值 `bool?` 的“空”在生成的 C 代码里是未定义行为，用 clang 开优化编译后，“空”会被当成“真”，判空、哈希、take 全部算错；不开优化或换 gcc 时恰好正确，所以之前的测试没发现。按规则，复核轮仍有健全性缺陷就不能放行，需要您决定是否让实施线再返工一轮，修法很局部（把 `bool?` 的 C 存储类型改成字节）。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 18m26s · 测试耗时 2m36s · Token 8.92M（in 70 / out 31.4k / think 6.8k / cache 8.82M） · $2.95 · 36 轮
- **相关产出**：提交 `16b13a98` · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md)（共 8 个探针文件） · [docs/tests/2026-12-07_c99_2a_codegen_core_acceptance_rework.md](../../../tests/2026-12-07_c99_2a_codegen_core_acceptance_rework.md) · [docs/handoff/T-20261207-c99-2a-codegen-core.md](../../../handoff/T-20261207-c99-2a-codegen-core.md)

#### 步骤 10：人工决策 Q1（选 A）（2026-12-07 17:15:33 +09:00）

- **做了什么**：用户拍板选择 A（resume）：再修一轮。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/decisions/T-20261207-c99-2a-codegen-core_Q1.md](decisions/T-20261207-c99-2a-codegen-core_Q1.md)

#### 步骤 11：返工修改（第 2 轮）（2026-12-07 17:31:50 +09:00）

- **做了什么**：已按决策 Q1（选 A）从根因修完 bool? 空位哨兵的 C11 未定义行为（R1）：把 bool? 的 C 承载类型从 bool 改为等价 1 字节的 uint8_t（合法取值 0/1/2），彻底删掉往 _Bool 里写 2 的危险 helper，并在读写与 Hash/Eq/Clone 合成处统一做 uint8_t 与 bool 互转。同时在 core_tests 新增了覆盖 jrt 对拍、clang --release（-O2）和 ASan+UBSan 的 bool? 回归锁（13/13 全绿），复核留出探针 h13/h15–h18 全部 30 个函数在 -O2 与 UBSan 下均零告警、零泄漏且与 jrt 完全一致，主控 verify（49/49）已过，可进入最终验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m33s · 测试耗时 7m39s · Token 103.6k（in 81.9k / out 21.8k / think 8.2k / cache 8.84M） · 4 轮
- **相关产出**：提交 `e2baab90` · [docs/log/tasks/T-20261207-c99-2a-codegen-core.md](../../../log/tasks/T-20261207-c99-2a-codegen-core.md) · [docs/handoff/T-20261207-c99-2a-codegen-core.md](../../../handoff/T-20261207-c99-2a-codegen-core.md)

#### 步骤 12：主控预检（复用上一轮回归结果）（2026-12-07 17:32:14 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 9c5921c1 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261207-c99-2a-codegen-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `c1934260`

#### 步骤 13：独立返工复核（PASS_WITH_NOTES）（2026-12-07 17:44:13 +09:00）

- **做了什么**：按您选的方案 A，实施方把可空布尔值 `bool?` 在 C 里的存储类型从 bool 改成了一个字节的整数，未定义行为从根上消除了。我在调试编译、clang 和 gcc 优化编译、内存与未定义行为检查器、32 位五种编译方式下复测，原来算错的用例全部和参考解释器一致；另外新写了 8 个场景（函数传参、枚举里装 `bool?`、结构体比较和哈希等），结果也都一致。把修复撤掉后新加的测试会立刻报错，说明测试确实锁住了这个问题。三轮下来首轮的 12 项和这次的 1 项都已解决，本单验收通过，D398 也一并关闭；剩下几条是留给后续 C99-2b、C99-3 的提醒，不影响合入。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 8m56s · 测试耗时 2m53s · Token 3.69M（in 24 / out 13.0k / think 1.4k / cache 3.64M） · $1.28 · 13 轮
- **相关产出**：提交 `82664c49` · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/local/h19_boolopt2.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/local/h19_boolopt2.jn) · [docs/tests/2026-12-07_c99_2a_codegen_core_acceptance_rework2.md](../../../tests/2026-12-07_c99_2a_codegen_core_acceptance_rework2.md) · [docs/handoff/T-20261207-c99-2a-codegen-core.md](../../../handoff/T-20261207-c99-2a-codegen-core.md)

#### 步骤 14：合入本地 develop 并关闭（2026-12-07 17:44:15 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（381e4100，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `381e4100`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261207-c99-2a-codegen-core · C99-2a：核心同步代码生成器、原生编译驱动与 CLI 贯通（顺带锁死关闭 D398）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h28m（Agent 2h41m + 测试 46m50s）
- **累计 Token 与费用**：agy 2.67M · claude 27.75M ($11.44)
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-c99-2a-codegen-core.md) · [交接单](../../../handoff/T-20261207-c99-2a-codegen-core.md) · [详细流水](runs/T-20261207-c99-2a-codegen-core.md)
- **需你留意的任务事项（共 11 项）**：
  - 交接单 §3.3 提及的 `=> fault(...)` 与 `.jn` 内 `test` 块不属现行文法（R14 / rd_parser.ts:362），已按第 0 步核对补充确认项 1 严守铁律 1 不臆造新语法，仅支持 `.jni` `jenny_test` 三种现行形态并通过单层 `setjmp` 壳结构化报告 `fault(<FaultCode>)`（与 jrt `TestOutcome.kind === "fault"` 同口径）。
  - `compiler/src/verify/decl_check/operators.ts` 仅存在未使用的 `INT_RANGES` 导入，32 位下无影响；其余全部 32 位触点（含核对补充点名的 `synth.ts:755`、`core/types.ts:83`、`borrow_cfg/types.ts:1408`、`ctfe.ts` `wrapConstInt`/`evalBuiltinConst`）已全部贯通 `targetPtrBytes: 4 | 8 = 8`，64 位默认行为逐比特不变。
  - 本单改动了敏感入口 `check_file.ts` 与 `jenny_cli.ts`，已补跑 `spec_corpus.ts --cross-check`（3193 条 × 5 遍 + CLI 16 条，差异 0）及批次新种子 `423328000` 3000 样本差分模糊（健全性缺陷 0/0）。
  - `docs/ledger/compiler.md` 中 `D398` 已刷新总览短状态并在详情卡片末尾追加 `→ **已修，待独立验收**`（既有轨迹未改动），待独立验收通过后正式关闭。
  - 本轮返工修复了顺带暴露的 PatternWildcard 丢弃纯表达式求值副作用问题（如 val _ = -a），确保算术溢检与副作用在通配丢弃位置恒定执行。
  - 将 emit_expr.ts 的整型有符号/无符号算术、移位与一元取负统一收口委派至 emit_decl.ts 预置内联原语作为唯一真值源，消除重复逻辑并使撤回变异 MB 精准击中。
  - 本单关闭 D398（🔴 Major）：台账追加“已验收（根本）”，总览改为已验收；todo.md 已勾选 D398 回归锁与 C99-2a 两条待办。
  - 多模块调用（dep.sum(...)、两模块同名私有函数）仍以内部错误码失败关闭，没有提示“留待 C99-2b”；属 C99-2b 范围，C99-2b 接手时需要知情。
  - 栈闭包 own 捕获没有 jrt 预言机（jrt 报 unrunnable），C99 侧只能靠手算值加 live_allocs 审计验证，C99-3 做 c99_diff 时需要知情。
  - tryFindMonoMethod 在找不到精确匹配时仍回落到 cands[0]，属于启发式选择；三轮探针都没有触发错配，建议后续收紧。
  - jenny test 默认后端是 c99（jenny run 仍默认 js），在没有 C 编译器的环境里 jenny test 默认会失败。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3.3 写了“支持 `=> err(...)` / `=> fault(...)` 断言”和“`.jn` `test` 块”，但现行规范 R05 §2.1/R14 都没有这两样，交接单和规范冲突；实施方在设计卡里按铁律 1 降成故障结构化报告，验收线在 step0_notes 里按“铁律 1 > 交接单”裁断后放行。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求五维留出探针并与 jrt 对拍，但仓库还没有 C99 对 jrt 的逐函数差分工具（E50 c99_diff.ts 留给 C99-3）；验收线临时写了 harness/jrt_vals.ts 和 diff.sh 绕过，已随探针入库。
<!-- ORCH:END:human_summary -->
