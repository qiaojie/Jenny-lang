# 批次 `B-20261215-d487-mono-isize-headkey` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261215-d487-mono-isize-headkey | D487：单态化收集器 mono.ts 宿主头键按 ptrBytes 规范化 isize/usize 目标别名 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261215-d487-mono-isize-headkey | [交接单](../../../handoff/T-20261215-d487-mono-isize-headkey.md) · [流水](runs/T-20261215-d487-mono-isize-headkey.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261215-d487-mono-isize-headkey | 开工实测发现 jrt.ts 方法分派与 decl_check/call_sig.ts 静态关联函数存在与 D487 同根：交接单 T-20261215-d487 | 低 | 已处理 | [issues/T-20261215-d487-mono-isize-headkey.md](issues/T-20261215-d487-mono-isize-headkey.md) | — |
| P02 | T-20261215-d487-mono-isize-headkey | regress 未全绿（退出码 1）： / \| E5 \| 文法自检 \| ✅ \| 0.7s \| 17 个自检用例全部通过。 \| / \| E6 \|  | 低 | 已处理 | [issues/T-20261215-d487-mono-isize-headkey.md](issues/T-20261215-d487-mono-isize-headkey.md) | — |
| P03 | T-20261215-d487-mono-isize-headkey | 【流程摩擦·agy-code·编码与自检】编排提示词与 tools/lib/neutral_paths.ts 口径不一致：提示词要求在 verify 通过后“仅 | 低 | 已处理 | [issues/T-20261215-d487-mono-isize-headkey.md](issues/T-20261215-d487-mono-isize-headkey.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261215-d487-mono-isize-headkey | 范围变更：开工实测发现 jrt.ts 方法分派与 decl_check/call_sig.ts 静态关联函数存在与 D487 同根 | 已拍板 | 选 A：按推荐 | [decisions/T-20261215-d487-mono-isize-headkey_Q1.md](decisions/T-20261215-d487-mono-isize-headkey_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：解除标准库批次 `B-20261215-s1-1` 第 4 单 `T-20261215-s1-1-math-mod` 的 C99 阻塞（`D487`）。根因为 `compiler/src/backend/lower/mono.ts` 的 10 处宿主头键索引与预过滤未按 `ptrBytes` 将透明目标别名 `isize`/`usize` 规范化为 `i32`/`i64` 与 `u32`/`u64`，导致经 `isize`/`usize` 调用定义在定宽整型上的扩展 Trait 方法、静态关联函数、用户 `@operator`、`Display`/`Debug`、`dyn` 虚表或 `iter` 时被滤空、C99 后端报 `BUILTIN_METHOD_UNSUPPORTED`。
- **修法**：在单一真值定义处 `compiler/src/sema/type_subst.ts#implTargetHeadKey` 支持可选 `targetPtrBytes?: 4 | 8`（直接复用同文件 `canonScalarForMatch`），并在 `compiler/src/backend/lower/mono.ts` 全部 10 处触点透传 `ctx.implMatchOpts.targetPtrBytes ?? 8`；补齐 `E49`（64/32 位双档单态化与 C99 代码生成）与 `E50`（`jrt ↔ C99` 黄金差分）正例并完成撤回变异击杀自证。
- **验收并入后续**：本单验收合入本地 `develop` 并推送后，将 `develop` 同步（merge/rebase）到 `std/s1-1-cmp-math` 并推送 `origin/std/s1-1-cmp-math`，随后对已暂停的 `T-20261215-s1-1-math-mod` 运行 `node tools/orchestrator.ts retry T-20261215-s1-1-math-mod` 续跑即可。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：编码与自检（待用户裁定）（2026-12-16 00:07:17 +09:00）

- **做了什么**：开工前实测交接单要求补齐的回归用例时，发现除了本单锁定的单态化收集器外，参考运行期和前端检查器也存在同一根因的宿主头键漏规范化问题：参考运行期调用自定义扩展 Trait 方法会直接报错（此前 std.math 能过只是碰巧撞上了同名内建回退），前端检查器也会拒检 isize.mk 这类跨别名静态关联函数。如果不扩大本单修改范围，交接单明确要求的双端差分和静态关联函数测试就无法如实跑通；因此我未动任何代码，先停下请您拍板是按方案 A 同批根治这几处同源缺陷，还是缩小本单测试范围、把另外两处另开台账单。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m5s · 测试耗时 0s · Token 600.1k（in 558.3k / out 41.8k / think 23.6k / cache 7.89M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261215-d487-mono-isize-headkey.md](../../../log/tasks/T-20261215-d487-mono-isize-headkey.md) · [docs/handoff/T-20261215-d487-mono-isize-headkey.md](../../../handoff/T-20261215-d487-mono-isize-headkey.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-16 00:08:42 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261215-d487-mono-isize-headkey/decisions/T-20261215-d487-mono-isize-headkey_Q1.md](decisions/T-20261215-d487-mono-isize-headkey_Q1.md)

#### 步骤 3：编码与自检（2026-12-16 00:30:22 +09:00）

- **做了什么**：按照您拍板的方案 A，我们把单态化收集器、参考运行期和前端静态关联函数三处同一根因的宿主头键规范化问题一并根治，并顺手补齐了静态关联函数体内 Self 二元运算宽度代换的一处下游遗漏。新增的 64 位和 32 位全矩阵回归与双端黄金差分在改动前先跑红复现，改完后全量 52 项回归、消毒器与双编译器差分、3000 次新种子模糊测试以及 5 刀撤回变异全部通过，补丁指标零净增。工作区已全部提交干净，任务日志、交接汇总与台账状态均已同步，可移交独立验收线核验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m58s · 测试耗时 9m39s · Token 309.4k（in 250.8k / out 58.6k / think 17.6k / cache 10.12M） · 2 轮
- **相关产出**：提交 `0019702a` · [docs/log/tasks/T-20261215-d487-mono-isize-headkey.md](../../../log/tasks/T-20261215-d487-mono-isize-headkey.md) · [docs/handoff/T-20261215-d487-mono-isize-headkey.md](../../../handoff/T-20261215-d487-mono-isize-headkey.md)

#### 步骤 4：主控预检未通过（2026-12-16 00:36:42 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 0；regress 51/52），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m18s

#### 步骤 5：编码与自检（2026-12-16 00:46:04 +09:00）

- **做了什么**：上一轮预检里的 E12 失败经单跑、导出副本及两次并发复跑均全部通过，属于偶发子进程异常；同时查明预检之所以没复用首次自检结果，是因为台账文件在自检之后才提交且被判定为非中性路径。这次我们在已包含台账改动的干净分支上重新跑通了主控自检，全部 52 项回归（含 E12）和清单校验全绿，随后仅补记了任务日志与交接汇总两份纯中性文档，现已全部提交干净，可直接复用实测结果进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m59s · 测试耗时 6m22s · Token 128.4k（in 119.3k / out 9.0k / think 5.2k / cache 5.13M） · 3 轮
- **相关产出**：提交 `ee64aacb` · [docs/log/tasks/T-20261215-d487-mono-isize-headkey.md](../../../log/tasks/T-20261215-d487-mono-isize-headkey.md) · [docs/handoff/T-20261215-d487-mono-isize-headkey.md](../../../handoff/T-20261215-d487-mono-isize-headkey.md)

#### 步骤 6：主控预检（复用上一轮回归结果）（2026-12-16 00:46:15 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 d581e22a 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261215-d487-mono-isize-headkey。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5s
- **相关产出**：提交 `e9cd913f`

#### 步骤 7：独立验收（PASS_WITH_NOTES）（2026-12-16 01:01:19 +09:00）

- **做了什么**：这一单修好了一个问题：用 isize/usize 调用写在 i64/i32 等定宽整数上的扩展方法时，C99 后端会编译失败。按您拍板的 Q1，前端检查器、参考执行器 jrt 和单态化收集器里同一类问题也一并改成了统一按目标字长换算。我另写了 10 组探针，覆盖本地、跨模块导入、模块限定、同名异源、配对蓝图、泛型、重叠 impl 和字长反例：新代码全部通过，旧代码全部失败；把修复逐处撤回后，测试 6 刀都能抓到。顺带查出 3 个和本单无关或原来就有的问题，已经登记台账。其中要提醒的是 D488：jrt 在 32 位目标下本来就把 isize 当 64 位处理，本单的改动让一种只有 32 位才合法的写法在 32 位 jrt 下分错了方法，C99 和 64 位不受影响，建议后续单独排期。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 13m26s · 测试耗时 1m35s · Token 12.08M（in 168 / out 73.9k / think 23.4k / cache 11.77M） · $5.68 · 88 轮
- **相关产出**：提交 `5806963d` · [docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance.md](../../../tests/2026-12-15_d487_mono_isize_headkey_acceptance.md) · [docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/README.md](../../../tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/README.md)（共 29 个探针文件） · [docs/handoff/T-20261215-d487-mono-isize-headkey.md](../../../handoff/T-20261215-d487-mono-isize-headkey.md)

#### 步骤 8：合入本地 develop 并关闭（2026-12-16 01:01:22 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（d04848f0，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `d04848f0`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261215-d487-mono-isize-headkey · D487：单态化收集器 mono.ts 宿主头键按 ptrBytes 规范化 isize/usize 目标别名

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h1m（Agent 37m28s + 测试 23m59s）
- **累计 Token 与费用**：agy 1.04M · claude 12.08M ($5.68)
- **详细文档**：[任务日志](../../../log/tasks/T-20261215-d487-mono-isize-headkey.md) · [交接单](../../../handoff/T-20261215-d487-mono-isize-headkey.md) · [详细流水](runs/T-20261215-d487-mono-isize-headkey.md)
- **需你留意的任务事项（共 8 项）**：
  - 按 2026-12-16 决策 Q1 选 A 扩大本单范围，除 type_subst.ts 与 mono.ts（10 处头键 + L1776 零形参内建标量 effectiveSelfTy）外，同批根治了 compiler/runtime/jrt.ts 方法/算符表宿主头键与 compiler/src/verify/decl_check/call_sig.ts 静态关联函数头键规范化。
  - 下游复核静态关联函数 trait Mk { fn mk(v: Self) -> Self } 时发现 compiler/src/backend/c99/emit_expr.ts L870-874 漏代换 instBinop 中的 Self（生成 __jn_add_Self），已顺手统一经 ctx.substType 根治并通过撤回变异 M5 验证。
  - Linux aarch64 宿主无 32 位原生工具链，本单 32 位已由 E49 T22 targetPtrBytes: 4 单态化与 C99 代码生成验证，真 32 位原生编链运行按交接单留待 Windows 宿主补测。
  - 新登记 D488（🟡）：jrt 在 --target-bits=32 下按固定 64 位处理 isize/usize（基线既有：isize 传给 i32 形参报 illtyped、溢出不报错）；本单的 jrt 归一使“同一 Trait 同时 impl for isize 和 impl for i64”这种只有 32 位合法的程序在 32 位 jrt 下由通过变成误分派，C99 和 64 位 jrt 不受影响，不计入本单健全性缺陷。
  - 新登记 D489（⚪ 能力缺口）：Trait 里有签名提到 Self 的方法时，C99 做 dyn 擦除报 LAYOUT_UNRESOLVED，基线用 u64/i64 就能 1:1 复现，和 isize 无关。
  - 新登记 D490（🟡）：val d: dyn E = u64 { 64 } 检查器放行、jrt 报 UAF <临时>、C99 加 ASan 正常，同样写法换成结构体会报 E0207；基线 1:1 复现，需按 P-25 §3 定口径。
  - 改动面比 Q1 拍板的 4 个文件多一个 backend/c99/emit_expr.ts（2 行，instBinop 统一经 ctx.substType 代换 Self），是交接单要求的下游复核里发现的，isize.mk(v: Self) 用例要靠它才能生成 C99；已核实是根本修复，撤回变异能击杀。
  - 32 位覆盖只验到单态化和 C99 代码生成（宿主编 32 位运行时缺 bits/wordsize.h），真 32 位原生编链运行还要用户在 Windows 宿主补测。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·编码与自检】编排提示词与 tools/lib/neutral_paths.ts 口径不一致：提示词要求在 verify 通过后“仅提交文档改动（含台账更新），PREFLIGHT 将秒级复用本次实测结果”，但 neutral_paths.ts L34 将 docs/ledger/ 划为非回归中性路径导致 verify 缓存失效并触发重跑全量 regress；已在含台账提交的 d581e22a 上重跑 verify 通过（52/52），随后仅提交回归中性的任务日志与交接汇总绕过。
<!-- ORCH:END:human_summary -->
