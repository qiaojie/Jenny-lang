# 批次 `B-20261210-ref-c99-lower` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261210-ref-3-c99-emit-expr-split | Ref-3：拆薄 backend/c99/emit_expr.ts 为 4 模块并打破 C99 三角值循环 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261210-ref-3-c99-emit-expr-split | [交接单](../../../handoff/T-20261210-ref-3-c99-emit-expr-split.md) · [流水](runs/T-20261210-ref-3-c99-emit-expr-split.md) |
| T-20261210-ref-4b-lower-mega-fns | Ref-4b：拆解 backend/lower/ 4 个巨型闭包函数（单函数 ≤ 500 行，不动 arena_elide.ts） | T-20261210-ref-3-c99-emit-expr-split | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261210-ref-4b-lower-mega-fns | [交接单](../../../handoff/T-20261210-ref-4b-lower-mega-fns.md) · [流水](runs/T-20261210-ref-4b-lower-mega-fns.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261210-ref-4b-lower-mega-fns | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准第 4 条写死“E49 14/14”，与现行 c99_abi_lower_ | 低 | 已处理 | [issues/T-20261210-ref-4b-lower-mega-fns.md](issues/T-20261210-ref-4b-lower-mega-fns.md) | — |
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

- **背景与目标**：波次 0（`Ref-0`～`Ref-4a` + `Std-Found-4`）与波次 1（`Std-Found-2a` + `Std-Found-2b` `P-42` + `Ref-2`）已全部验收合入 `develop`，全仓在用 `TEMP(Txx)` 已彻底归零，`verify/ownership/` 已完成无环拆层。本批次（**批 C**）是《编译器架构巩固与排雷计划 `v2`》（[`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.7～§4.8）的**最后两张后端纯结构收官单**，收官后即刻全面解锁 `M0.3.1`（`P-02` C FFI + `P-39` `InlineBuf`）。**本批次仅触碰 `compiler/src/backend/{c99,lower}/`，与并行批 C′（`B-20261210-std-found-3-5`，纯 `tools/` + `.agents/skills/`）零文件冲突，可完全并行启动。**
- **2 张单子逐一做什么（串行顺序，均走第 0 步设计卡 + 严格 0 行为变化）**：
  1. **`Ref-3`（拆薄 `c99/emit_expr.ts` + 破三角值循环）**：把 5,052 行的 `emit_expr.ts` 拆为 `emit_coerce.ts` / `emit_call.ts` / `emit_agg.ts` / `emit_expr.ts`（单文件 ≤ 1,600 行），同时打破 `emit_expr <-> emit_stmt <-> emit_domains` 三文件值循环，使全仓 `compiler/src/` 真实运行期值循环降至 **1 处**（仅语言级 `call_sig <-> synth`）；`benchmarks/seed_10` 全 10 例 `--emit-c` 0 语义 diff；
  2. **`Ref-4b`（拆解 `backend/lower/` 4 巨函数）**：把 `mono.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts` 内的 4 个巨型闭包函数按语义阶段拆至 **单函数 ≤ 500 行**，为 `P39-1` 第 6 类 `InlineBuf` 根、`M0.3.3` 静态消检与 `FFI-3` `@repr(C)` 预留清晰插槽；严格遵守铁律 2 **不动 `backend/js/arena_elide.ts`**。
- **明确不做什么**：两单均为纯结构重构，严禁顺手夹带任何行为/缺陷修复（如 `D447`/`D443` 留另单）；绝不触碰 `tools/`、`.agents/`、`library/`、`runtime/c99/`、`backend/js/`、`verify/`、`sema/` 与 `docs/ledger/`。
- **开跑前置**：请审阅本节并推送 `develop`，随后即可与 `B-20261210-std-found-3-5` 并行启动 `node tools/orchestrator.ts run B-20261210-ref-c99-lower`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261210-ref-3-c99-emit-expr-split · Ref-3：拆薄 backend/c99/emit_expr.ts 为 4 模块并打破 C99 三角值循环

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-10 20:37:37 +09:00）

- **做了什么**：这一步只做摸底和拆解方案，还没有改任何编译器代码。我们用静态扫描把五千多行的表达式发射器、三千多行的语句发射器和存储域发射器之间的全部函数和互相引用摸清了，找到了打破三文件循环依赖的干净做法：把四个通用的作用域清理辅助挪到底层共享模块，再给上下文挂一张六项只读回调表。按这个方案拆成四个目标文件后，每个文件都能压在一千六百行以内，整个原生后端会变成零循环依赖的分层结构，也不碰并行批次占用的任何目录。设计卡已经提交，等核对通过就可以正式动手拆分。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m58s · 测试耗时 0s · Token 357.3k（in 294.3k / out 63.0k / think 26.2k / cache 7.08M） · 1 轮
- **相关产出**：提交 `c98625d6` · [docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md](../../../log/tasks/T-20261210-ref-3-c99-emit-expr-split.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-10 20:39:58 +09:00）

- **做了什么**：这一单要把 5 千多行的 C 后端表达式发射文件拆成 4 个小文件，并解开三个文件之间互相调用的循环。我用脚本把现有每个函数的调用关系重新跑了一遍：按设计卡的分法，所有“下层调上层”的地方正好就是它列出的 6 个回调，所以循环确实能解开；各文件估算体量也都在 1,600 行以内。唯一的问题是回调表里有两个函数的参数写得和现有代码不一样（漏了参数、返回类型也不对），编译器会直接报错，不影响方向，已作为补充要求写进交接单让实施方照实改。所以给“带补充点通过”，可以进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m16s · 测试耗时 0s · Token 1.49M（in 40 / out 14.8k / think 5.0k / cache 1.39M） · $1.23 · 22 轮
- **相关产出**：提交 `31f25090` · [docs/handoff/T-20261210-ref-3-c99-emit-expr-split.md](../../../handoff/T-20261210-ref-3-c99-emit-expr-split.md)

#### 步骤 3：编码与自检（2026-12-10 21:01:50 +09:00）

- **做了什么**：这次重构已经按审核通过的方案全部落地并通过提交态自检。原来的五千多行表达式代码生成器拆成了四个职责清晰的模块和一个底层共享清理模块，四个目标文件都在一千六百行以内，同时彻底拆掉了原生后端的三文件循环依赖，整个编译器剩下的唯一一处运行期循环只剩前端类型推导。我们拿全部十个基准程序在六十四位和三十二位下逐字节比对拆分前后的生成代码，做到了一字节不差，五十项回归门禁、三千次随机变异和六项撤回变异也全部通过。没有顺手夹带任何语义改动，也没有碰并行批次占用的任何目录，现在可以交给验收线独立复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m33s · 测试耗时 7m17s · Token 172.8k（in 125.9k / out 46.9k / think 9.0k / cache 12.02M） · 2 轮
- **相关产出**：提交 `16452776` · [docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md](../../../log/tasks/T-20261210-ref-3-c99-emit-expr-split.md) · [docs/handoff/T-20261210-ref-3-c99-emit-expr-split.md](../../../handoff/T-20261210-ref-3-c99-emit-expr-split.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-10 21:02:10 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 3b0c6fe2 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261210-ref-3-c99-emit-expr-split。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 13s
- **相关产出**：提交 `e078de37`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-10 22:33:26 +09:00）

- **做了什么**：这一步把 5 千行的 C 代码生成文件按职责拆成 4 个文件，加了一个共用底层文件，并用一张只读回调表打破了三个文件互相引用的循环。我逐个函数比对过，搬家时没有改动任何函数内容；又让新旧编译器对仓库里全部 7,945 个程序各生成 5 种配置的 C 代码，结果完全一样。所以判定为纯结构重构，通过。要留意一点：“C 后端没有循环引用”这个结构约束，目前只有本单附带的审计脚本在检查，常驻回归门禁查不出来，建议以后能改工具的单把它并进去。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 24m15s · 测试耗时 0s · Token 10.38M（in 164 / out 55.9k / think 11.8k / cache 10.13M） · $4.69 · 85 轮
- **相关产出**：提交 `6a0ed028` · [docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance.md](../../../tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance.md) · [docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/README.md](../../../tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/README.md)（共 21 个探针文件） · [docs/handoff/T-20261210-ref-3-c99-emit-expr-split.md](../../../handoff/T-20261210-ref-3-c99-emit-expr-split.md)

#### 步骤 6：合入本地 develop 并关闭（2026-12-10 22:33:29 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（7329633e，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `7329633e`

#### 任务 T-20261210-ref-4b-lower-mega-fns · Ref-4b：拆解 backend/lower/ 4 个巨型闭包函数（单函数 ≤ 500 行，不动 arena_elide.ts）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-10 22:41:01 +09:00）

- **做了什么**：这一步已对共用降级层 4 个待拆巨型函数做了完整的语法树普查，查清了全部外层和深层内嵌闭包及捕获状态，并落盘了第 0 步结构设计卡。方案采用同文件顶层阶段函数加显式上下文结构体，把全部函数压到 300 行以内、保持零循环依赖与对外接口不变，同时为后续内联缓冲区 GC 根、静态消检和 C 布局预留了清晰插槽且不动 Arena 消检。待用户裁定项为空，仅有三项工程口径请验收线核对后即可进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m23s · 测试耗时 0s · Token 328.1k（in 280.5k / out 47.6k / think 19.0k / cache 3.95M） · 1 轮
- **相关产出**：提交 `2018aa1a` · [docs/log/tasks/T-20261210-ref-4b-lower-mega-fns.md](../../../log/tasks/T-20261210-ref-4b-lower-mega-fns.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-10 22:42:55 +09:00）

- **做了什么**：这张单是纯结构重构：把降级层里 4 个上千行的大函数拆成多个不超过 500 行的阶段函数，行为上不能有任何变化。我重新量了一遍，实施方报的超长函数和行号全部准确；方案只在原文件内部拆分，不新建文件、不新增跨文件依赖，也没动并行禁区和 arena_elide.ts。方向正确，所以放行进入编码。另外补了几条小要求：交接单里写的“E49 14/14”已过时，实际是 16 项；补丁普查的 F 指标按行首正则归属函数，拆完后可能被动跳动，跳了要说明理由，不能为凑数硬扭代码；为 v0.3 预留的三个插槽只能是直通的结构位，不许提前塞新逻辑。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m49s · 测试耗时 0s · Token 1.14M（in 32 / out 11.0k / think 4.0k / cache 1.04M） · $1.14 · 18 轮
- **相关产出**：提交 `4b50640e` · [docs/handoff/T-20261210-ref-4b-lower-mega-fns.md](../../../handoff/T-20261210-ref-4b-lower-mega-fns.md)

#### 步骤 3：编码与自检（2026-12-10 23:15:22 +09:00）

- **做了什么**：本单已将共用降级层 4 个巨型闭包函数按清晰语义阶段全部拆解为顶层函数加显式上下文，最大单函数从 1,701 行压降至 291 行以内，零循环依赖且原封不动守住了 Arena 消检与全部并行禁区。提交态全量验证 50 项全绿、影响面与补丁指标全部零变动，22 组 64/32 位程序在降级摘要、C99 源码和 GC 根守卫快照三个维度与基线逐字节零差异，新种子模糊测试零缺陷且 4 刀撤回变异全部精准变红。所有文档、架构图纸与交接汇总均已补齐提交，可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 25m45s · 测试耗时 6m39s · Token 453.1k（in 273.4k / out 179.7k / think 11.9k / cache 16.56M） · 2 轮
- **相关产出**：提交 `9b36c4c9` · [docs/log/tasks/T-20261210-ref-4b-lower-mega-fns.md](../../../log/tasks/T-20261210-ref-4b-lower-mega-fns.md) · [docs/handoff/T-20261210-ref-4b-lower-mega-fns.md](../../../handoff/T-20261210-ref-4b-lower-mega-fns.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-10 23:15:33 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 0dba3697 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261210-ref-4b-lower-mega-fns。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5s
- **相关产出**：提交 `17ffca62`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-11 00:38:07 +09:00）

- **做了什么**：这一单把共用降级层里 4 个上千行的巨型函数按阶段拆成了小函数，现在最长 291 行，按要求不改任何行为。我用基线和新代码把全部 3,327 个语料单元和 856 个程序入口都跑了一遍，C 代码、降级摘要和 GC 计划逐字节一致。我还故意在 4 个文件里各破坏一处逻辑，现有门禁都能抓到。所以判通过。只发现实施日志里几个审计脚本的统计数字写错了，不影响结论。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1h16m · 测试耗时 5m37s · Token 14.26M（in 206 / out 72.6k / think 15.4k / cache 13.97M） · $6.02 · 106 轮
- **相关产出**：提交 `6f831171` · [docs/tests/2026-12-10_ref_4b_lower_mega_fns_acceptance.md](../../../tests/2026-12-10_ref_4b_lower_mega_fns_acceptance.md) · [docs/tests/2026-12-10_ref_4b_lower_mega_fns_acceptance_probes/README.md](../../../tests/2026-12-10_ref_4b_lower_mega_fns_acceptance_probes/README.md)（共 19 个探针文件） · [docs/handoff/T-20261210-ref-4b-lower-mega-fns.md](../../../handoff/T-20261210-ref-4b-lower-mega-fns.md)

#### 步骤 6：合入本地 develop 并关闭（2026-12-11 00:38:09 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（f6f39b89，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `f6f39b89`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261210-ref-3-c99-emit-expr-split · Ref-3：拆薄 backend/c99/emit_expr.ts 为 4 模块并打破 C99 三角值循环

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 59m38s（Agent 51m3s + 测试 8m35s）
- **累计 Token 与费用**：agy 530.1k · claude 11.87M ($5.92)
- **详细文档**：[任务日志](../../../log/tasks/T-20261210-ref-3-c99-emit-expr-split.md) · [交接单](../../../handoff/T-20261210-ref-3-c99-emit-expr-split.md) · [详细流水](runs/T-20261210-ref-3-c99-emit-expr-split.md)
- **需你留意的任务事项（共 8 项）**：
  - 按第 0 步核对补充落实 C99EmitOps 逐字签名对齐（emitExpr 7 参、emitExprWithArenaParent 5 参与结构化返回值），原样保留无调用方的 findMonoMethod 并未新增入库单测文件。
  - 现有 E43、E49 T14、patch_census 与 E37 四项守卫均已自动按目录全量覆盖 4 个新建 backend/c99 子模块（E43 扫描文件 44→48、0 违规），全程未触碰任何并行禁区目录。
  - 同步刷新架构图纸 §1、§2.7 与 §5 坑 9，并顺带清理了 §5 坑 9 中已于 Std-Found-2a 退役的 TEMP(T21) 过期备注。
  - 门禁覆盖面提醒：“backend/c99/ 0 值循环”目前只有 docs/tests/2026-12-10_ref3_c99_audit/audit.ts 守着。撤回变异 V1 实测，加回反向值导入后生成产物不变，regress 50 项都抓不到；建议在后续可改 tools/ 的单里把它并入常驻门禁（比如扩展 E43）。
  - 门禁覆盖面提醒（基线既有）：compiler/tests/c99/ 下 7 个套件共 176 例不在 regress 里。本单提交态实跑全过；实施方的变异 M1/M2 靠这些套件变红，验收线另做的 V2/V3/V5 证明 E50 也能抓到同类破坏。
  - 任务日志 §9.1 把 audit.ts 行数写成 288 行，3b0c6fe2 实测是 347 行。只是文档笔误，不影响门禁。
  - todo.md 里只有批 C 整批一行（Ref-3 + 还没做的 Ref-4b），没有只对应本单的待办行，所以不勾选，留到批次收官。
  - 全仓 C99 对拍时要注意：生成的 #line 会带标准库绝对路径，跨仓库比较前要先换掉路径。验收线的 scripts/emit_hash.ts 已处理这一点，Ref-4b 等纯结构单可以直接复用。

#### T-20261210-ref-4b-lower-mega-fns · Ref-4b：拆解 backend/lower/ 4 个巨型闭包函数（单函数 ≤ 500 行，不动 arena_elide.ts）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h4m（Agent 1h51m + 测试 12m22s）
- **累计 Token 与费用**：agy 781.2k · claude 15.40M ($7.16)
- **详细文档**：[任务日志](../../../log/tasks/T-20261210-ref-4b-lower-mega-fns.md) · [交接单](../../../handoff/T-20261210-ref-4b-lower-mega-fns.md) · [详细流水](runs/T-20261210-ref-4b-lower-mega-fns.md)
- **需你留意的任务事项（共 7 项）**：
  - E49 口径按第 0 步核对裁断以现行 16/16 为准（交接单完成标准第 4 条写 14/14），提交态实测 16/16 全绿（Linux arm64 自动跳过原生 32 位编译）。
  - 四文件拆解后 patch_census 全表 7 项指标（S=98 F=41 T=5 R=214 W=161 K=32 G=13）全部严格 +0，无 F 漂移。
  - 已按第 0 步核对补充完成 4 维零差异比对（覆盖 --dump-lower、154 份 --emit-c 文本与 22 份含 guardSites/compositeRoots/safepoints/nullifyPoints 顺序的 lowerModuleGc 快照），全部逐字节 0 diff。
  - 实施日志与完成汇总里审计脚本的数字是笔误：写的是“27/27”“G2 先红 15 FAIL / 12 PASS”“360 行”，实测为 26 项检查、445 行、基线 14 FAIL / 12 PASS；关键结论“精确报出 7 个超限函数”正确，不影响门禁。
  - 基线既有、与本单无关：C99 产物与仓库路径有关——多模块程序的名字修饰哈希含入口绝对路径，#line 带 library/std 绝对路径；跨目录做零差异对拍要统一输入路径并替换仓库根，以后做可复现构建或跨机器缓存需单独评估，本单未登记台账。
  - 门禁覆盖面提醒：布局类破坏只有 E49 抓到，mono 析构钩子单态化破坏只有 E49/E50 抓到，E44 主要锁 GC 根/守卫；三项合起来覆盖本单 4 个文件。另有一刀“不为蓝图 assert 播种”门禁全绿，查明只改变名字修饰哈希、断言体照常发射，属近似等价变异，不算漏测。
  - docs/plan/todo.md 批 C（Ref-3 + Ref-4b）整行已勾选：Ref-3 此前已验收合入，本单验收后整批完成。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单完成标准第 4 条写死“E49 14/14”，与现行 c99_abi_lower_tests.ts 的 16 项（T1～T16）不符，说明交接单模板引用门禁项数时没有随测试增长同步；我按 acceptance_sop §6.1“现行代码 > 泛泛概括”裁断，以 16/16 为准，写进 step0_notes 放行。
<!-- ORCH:END:human_summary -->
