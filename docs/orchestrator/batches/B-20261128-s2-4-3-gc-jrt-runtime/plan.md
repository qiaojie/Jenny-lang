# 批次 `B-20261128-s2-4-3-gc-jrt-runtime` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-s2-4-3-gc-jrt-runtime | S2.4-3 jrt 托管堆运行时：统一 rc、REFCOUNT_OVERFLOW、弱侧表、gc fn / gc dyn、§8.4 复制型 for 脱糖、10 条形式化轨迹回放（退役 T15） | — | agy-code → claude-acceptance | 实施中 | 已验收待合入 | 等待用户合并（进度 6/7） | orch/T-20261128-s2-4-3-gc-jrt-runtime | [交接单](../../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md) · [流水](runs/T-20261128-s2-4-3-gc-jrt-runtime.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261128-s2-4-3-gc-jrt-runtime | 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge-step prompt says to run the relevant | 低 | 已处理 | [issues/T-20261128-s2-4-3-gc-jrt-runtime.md](issues/T-20261128-s2-4-3-gc-jrt-runtime.md) | — |
| P02 | T-20261128-s2-4-3-gc-jrt-runtime | 验收线退回：锁住 FC-10：补一条撤回 FC-10（jrt.ts ownArg 去掉 st === "shared" 分支）就会变红的断言。二选一：（a）改  | 低 | 已处理 | [issues/T-20261128-s2-4-3-gc-jrt-runtime.md](issues/T-20261128-s2-4-3-gc-jrt-runtime.md) | — |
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

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 Wave 2 `S2.4` 第 3 单，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 120 分钟、验收 60 分钟。`S2.4-1` 已合入；与 `S2.4-2` 并行。

#### 任务：`T-20261128-s2-4-3-gc-jrt-runtime` —— 让 `gc` 程序真正跑起来

- **要解决什么问题？** `S2.4-1` 放开了 `gc` 的静态检查，但参考执行器 `jrt` 还没有托管堆，`jenny run` 遇到 `gc` 会显式报“未实现”（临时措施 `T15`）。
- **打算怎么改？** 新建 `compiler/runtime/gc_rt.ts`：统一引用计数（复制加一、销毁减一、`own` 移交不动、归零立即析构且用队列防深链爆栈）、计数溢出原子回滚（`REFCOUNT_OVERFLOW`）、按需弱引用表（代际号防 ABA）、`*g = rhs` 原位覆写、`gc fn` / `gc dyn`；`gc` 容器的 `for` 遍历按规范脱糖；回放形式化模型导出的 10 条 `S2.4` 轨迹；退役 `T15`，35 号 `A16-P1` / `A16-N1` 转真跑。
- **会有什么影响？** `gc` 正例从“不可执行”变为真实执行；`library/`、`benchmarks/` 不应有变化。
- **不做什么？** `KA` / `KB` 守卫（`S2.5`）、根枚举与审计（`S2.6`）、后备追踪与域结束（`S2.7`）、`gc_policy`（`S2.4-2`）。

#### 开跑前需要你确认

交接单“开跑前待用户确认”两项已于 2026-11-28 按推荐确认（已勾选并写进“用户已定”）：

1. **`KA` / `KB` 守卫窗口**（本单到 `S2.5` 之间）：推荐照常放开执行，靠 `jrt` 检出 UAF 兜底，登记临时措施随 `S2.5` 退役；
2. **域结束残余对象**（本单到 `S2.7` 之间）：推荐把测试结束时仍存活的 `gc` 对象（只可能来自强引用环）按失败报告，登记临时措施随 `S2.7` 退役。

#### 开跑

确认并推送后，运行 `node tools/orchestrator.ts run B-20261128-s2-4-3-gc-jrt-runtime`。

#### 详细文档链接
- 交接单：[T-20261128-s2-4-3-gc-jrt-runtime.md](../../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md)
- 依据：next/03 §2、§4、§5、§8.4；[`formal/tla/README.md`](../../../../formal/tla/README.md) `GC-D1`～`GC-D5`

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-28 21:08:31 +09:00）

- **做了什么**：已完成托管堆参考执行运行时的第 0 步结构设计与全链路摸底，确认计数可以按类型统一生成、零平行状态表，也不需要改语言规范或拆单。设计里把托管堆状态和原语收拢到独立模块，补齐了向下转型、擦除、溢出回滚和线性容器免视图遍历等关键细节，并逐条核对了 24 个既有跳过语料和 10 条形式化回放轨迹。没有需要停下请示的新规范争议，另有 4 项工程口径细节已整理给验收线核对确认，核对通过后即可进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m34s · 测试耗时 0s · Token 484.4k（in 423.8k / out 60.5k / think 28.6k / cache 7.42M） · 1 轮
- **相关产出**：提交 `5b403fda` · [docs/log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md](../../../log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-28 21:13:16 +09:00）

- **做了什么**：这一步只审实施方的施工图，没改代码。整体方向是对的：托管堆状态全部集中在新文件 gc_rt.ts 里，计数按值的类型统一处理，没有按语法点逐条手写。10 条形式化轨迹的动作和观测项、弱表代际退役的口径，都与冻结向量和 TLA 模型逐条对上了。放行时补了 9 条施工要求，主要是：判断“经 gc 路径”要复用检查器已有的判定函数，不再另写一份；UniqueMove 元素的 for 和 String 的 for 要写清具体做法；计数少算导致的重复释放要报成违例，不能让运行时直接崩掉。另外，这次改动会顺带改变 String 传给 own 形参时的运行行为，要补回归探针，并在影响面说明里交代清楚。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m41s · 测试耗时 0s · Token 3.62M（in 56 / out 27.4k / think 18.0k / cache 3.42M） · $2.59 · 33 轮
- **相关产出**：提交 `b8c6ce13` · [docs/handoff/T-20261128-s2-4-3-gc-jrt-runtime.md](../../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md)

#### 步骤 3：编码与自检（2026-11-28 22:07:43 +09:00）

- **做了什么**：本单完成了 S2.4-3 的 jrt 托管堆运行时：把强引用计数、溢出撤回（REFCOUNT_OVERFLOW）、按需弱侧表与防 ABA 退役、万级深链迭代销毁与钩子故障拆除、gc fn / gc dyn、原位覆写和 §8.4 复制型 for 脱糖全部接通，并退役了 S2.4-1 的临时拦阻措施 T15。同时把 10 条形式化轨迹回放、35 号 A16-P1/A16-N1 以及 22 条 S2.4-1 的 gc 正例都跑通了，7 刀撤回变异全抓，全量 42 项回归、preflight 和批次 3000 轮模糊测试全部零缺陷通过。过渡期两个已知窗口已登记为 T16（随 S2.5 补 KA/KB 守卫退役）和 T17（随 S2.7 补环回收退役），工作树干净，请转入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 54m25s · 测试耗时 0s · Token 866.9k（in 683.0k / out 183.9k / think 49.8k / cache 42.84M） · 2 轮
- **相关产出**：提交 `88430498` · [docs/log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md](../../../log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md) · [docs/handoff/T-20261128-s2-4-3-gc-jrt-runtime.md](../../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md)

#### 步骤 4：主控预检与全量回归（2026-11-28 22:10:57 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-4-3-gc-jrt-runtime。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m12s
- **相关产出**：提交 `35c512ca`

#### 步骤 5：验收前合并基准并解冲突（2 个文件）（2026-11-28 22:17:26 +09:00）

- **做了什么**：I merged the latest develop into this task's branch and settled the two conflicting files. The code conflict was an export list: develop added two new GC policy and cycle-check modules, so I kept those exports, and this task deleted the old "GC not supported at runtime" guard, so I removed its export. The doc conflict was the corpus count row in the regression catalog: I re-ran the corpus check after the merge and wrote in the measured numbers (2750 cases, all passing), keeping both sides' history notes. Type checking, the registry consistency checks and the main test suites all pass, so the formal acceptance can start.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m26s · 测试耗时 0s · Token 1.23M（in 50 / out 8.9k / think 2.1k / cache 1.18M） · $0.75 · 26 轮
- **相关产出**：提交 `74ffd23d`

#### 步骤 6：独立验收（REWORK）（2026-11-28 22:38:29 +09:00）

- **做了什么**：本单的托管堆运行时我独立核过：计数、弱引用、原位覆写、gc fn / gc dyn、循环脱糖和两个过渡窗口都没发现问题，32 个盲测探针全部符合，全量回归和模糊测试也都是绿的。退回只有一个原因：实施方顺手修的一处“省略 own 传 String”的行为，配的回归测试把修复撤掉也照样通过，等于没锁住。我已写好能区分修没修的示例程序，实施线补一条断言就行。同时请实施线把合并带进来的 5 条“等 S2.4-3 再跑”的过期跳过标注一并刷新。另外发现一个老问题：本模块有同名类型时，按模块限定写的类型转换匹配不上；它不是本单引入的，已登记成台账 D319。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m14s · 测试耗时 6m47s · Token 16.68M（in 172 / out 66.7k / think 18.3k / cache 16.41M） · $6.29 · 88 轮
- **相关产出**：提交 `2a3348a5` · [docs/tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md](../../../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance.md) · [docs/tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/README.md](../../../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/README.md)（共 15 个探针文件） · [docs/handoff/T-20261128-s2-4-3-gc-jrt-runtime.md](../../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md)

#### 步骤 7：返工修改（第 1 轮）（2026-11-28 22:46:27 +09:00）

- **做了什么**：本轮返工完成了验收指出的两项必改：一是收紧 jrt_tests #106，直接断言 ownArg 对 String 和 gc 具名位置返回独立副本而非 Loc、底层计数加一且被调重赋不改写调用方，在 /tmp 副本撤回 FC-10 后新断言立刻变红；二是把合并 S2.4-2 带入的 5 条过期 S2.4-3 exec: skip 全部清理干净（4 条转真跑通过，W0308-P3 强环正例理由改指 T17 / S2.7）。返工后完整 42 项回归、--catalog 与 preflight 全部通过，工作树干净，请复核验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m57s · 测试耗时 0s · Token 95.0k（in 79.5k / out 15.5k / think 4.6k / cache 7.65M） · 3 轮
- **相关产出**：提交 `a5e3f807` · [docs/log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md](../../../log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md) · [docs/handoff/T-20261128-s2-4-3-gc-jrt-runtime.md](../../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md)

#### 步骤 8：主控预检与全量回归（2026-11-28 22:49:50 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-4-3-gc-jrt-runtime。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m19s
- **相关产出**：提交 `774c121b`

#### 步骤 9：独立返工复核（PASS_WITH_NOTES）（2026-11-28 22:58:16 +09:00）

- **做了什么**：这轮复核通过，本单可以收尾。上次退回的那处测试，实施线已补上能分辨“修没修”的断言：我把那处修复撤掉，测试马上报错，说明真的锁住了。5 条“等本单再跑”的旧跳过标注也已处理好：4 条改成真跑，1 条因为本身会造出循环引用，改成标明等后备回收落地再跑。上次发现的老问题（同名类型时按模块限定的类型转换匹配不上）不是本单引入的，仍挂在台账 D319 上，留给后续处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m39s · 测试耗时 6m45s · Token 2.67M（in 18 / out 8.2k / think 728 / cache 2.62M） · $0.98 · 11 轮
- **相关产出**：提交 `51dd1d4f` · [docs/tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md](../../../tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md) · [docs/handoff/T-20261128-s2-4-3-gc-jrt-runtime.md](../../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-s2-4-3-gc-jrt-runtime · S2.4-3 jrt 托管堆运行时：统一 rc、REFCOUNT_OVERFLOW、弱侧表、gc fn / gc dyn、§8.4 复制型 for 脱糖、10 条形式化轨迹回放（退役 T15）

- **结论**：独立验收与全量门禁全部通过（自动返工 1 次），分支 `orch/T-20261128-s2-4-3-gc-jrt-runtime` 已推送，待合入 develop。
- **总耗时拆解**：总 2h0m（Agent 1h40m + 测试 20m3s）
- **累计 Token 与费用**：agy 1.45M · claude 24.20M ($10.60)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-s2-4-3-gc-jrt-runtime.md) · [交接单](../../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md) · [详细流水](runs/T-20261128-s2-4-3-gc-jrt-runtime.md)
- **需你留意的任务事项（共 13 项）**：
  - 已退役临时措施 T15（删 verify/gc/gc_runtime_guard.ts 与 gen.ts TEMP(T15)，gen.ts K 回落 -1），并经 ledger_seq.ts 新登记两条过渡窗口临时措施：T16（KA/KB 隐式守卫窗口，归 S2.5 退役）与 T17（域结束残余强环归 fail 窗口，归 S2.7 退役）。
  - 35 号语料 A16-N1 原写 keep.push(n) 在 S2.4-1 Q2 后触发 E0211，参照 A11-P1 先例迁写为 keep.push(n.clone()) 后静态零诊断并在注入 gcRcMax=8 下实测触发 REFCOUNT_OVERFLOW（rc === 8）。
  - 纳入两项 SOP §4.3 连带根本修复：① jrt.ts ownArg 对 storage === "shared" 具名位置按值 copy（补 String 单测与端到端回归，零泄漏零双释）；② jrt.ts Vec.push/reserveVec/insertVec 重分配按 old.cells.length 计步（tick(cost)），根治 A16-N1 无限 push 循环在 ref_exec 中 O(N^2) 挂死问题。
  - 24 条 S2.4-1 exec: skip 语料中 22 条已转真跑通过（18 条直跑 + 4 条含泛型辅助函数的 E0106-P23/E0515-P42/E0515-P43/E0515-P45 标 exec: driver 且非泛型入口真跑通过）；剩余 2 条非 gc 阻塞（E0106-P20 受 D274 阻塞、E0215-P3 归 M6 async）保留 skip 并刷新理由。
  - 本单未在 fuzz.ts 中新增 gc 算子（仅以批次新种子 103122000 回归既有模糊测试 0/0 缺陷）；§8.4 免视图 for 脱糖覆盖全部线性容器（Vec/[N]T/String UTF-8），关联容器 HashMap 待 v0.3 标准库落地时沿同入口接入；与 S2.4-2 并行合入仅在 compiler.md 与 regression_catalog.md 存在常规文档合并点。
  - The base brings 5 new corpus cases (W0308-P2–P5 and E0520-P2) whose `exec: skip` reason says the runtime assertions come with S2.4-3. So after the merge, this task's claim that it cleared every gc exec skip pointing at S2.4-3 no longer holds: the formal acceptance step must decide whether these 5 count as unfinished work for this task.
  - The catalog E16 row now reads 2750 cases, run 2728/2728, gap 18, known 4, 128/128 codes covered (I ran spec_corpus --strict after the merge). This task added no corpus cases; the 48 new ones come from the base's S2.4-2, and none of the case IDs overlap.
  - jrt_tests #106 已锁死 FC-10（ownArg 对 shared String 与 gc 具名位置均断言非 Loc、计数 1->2、被调重赋不改写调用方），/tmp 副本撤回 FC-10 变异实测即红（M8/X1）。
  - 合并 S2.4-2 带入的 5 条过期 S2.4-3 exec: skip 已清零：W0308-P2/P4 与 E0520-P2 去 skip 真跑通过，W0308-P5 补无副作用非泛型入口 ok() 真跑通过，W0308-P3（闭包捕获强环正例）理由改指 T17 / S2.7，已同步回测清单 E16/E18 行。
  - D319（🟡 Minor，基线既有、范围外，首轮已登记）仍开放：本模块有同名类型时，模块限定向下转型模式 `d is m.Btn(b)` 不命中，栈 dyn / heap dyn / gc dyn 三族都受影响，留后续单处理。
  - W0308-P3 正例本身构造闭包捕获强环，仍保留 exec: skip（理由已改指 T17 / S2.7），等后备追踪落地、退役 T17 时再转真跑。
  - 台账收尾：T15 追加“已验收（退役）”，T16 / T17 追加“已验收（临时措施）”，报告均为 2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_rework.md。
  - fuzz 生成器仍没有 gc 算子（交接单“不做什么”），差分模糊对托管堆运行时的覆盖只来自语料与 35 号公理里的 gc 程序。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge-step prompt says to run the relevant `*-check` commands, but it doesn't say where they live: there are none in tools/ or in any package.json. I found them in spec_change_sop.md (`node src/jenny.ts grammar-check` and the rest), and spec_corpus.ts is under compiler/tools/, not the top-level tools/ path the catalog row suggests. It took some searching, but every check ran.
<!-- ORCH:END:human_summary -->
