# 待办总表

> **用途：** 汇总当前待执行的计划与任务，完成一项勾选一项。本表只是索引，各类事实以权威来源为准：任务状态看交接单与 `node tools/tickets.ts --active-only`，缺陷看[台账](../ledger/compiler.md)，排期看 [S2 收官计划](./s2_closure_execution_plan.md)，裁定看提案与交接单。
> **维护：** 完成后把 `[ ]` 改成 `[x]`，行尾补“✅ 日期 · 合入提交或报告链接”；新增待办写在对应分组末尾。整组完成后移到文末“已完成”。
> **最后更新：** 2026-11-28（Wave 2：`S2.4-1` 已合入；`S2.4-2`、`S2.4-3`、`D298` 规范单已派单可开跑；`D301` 收口与 Minor 清理批待 `S2.4-2` 合入后开）

---

## 1. 马上要做


## 2. Wave 2：`S2.4`～`S2.7` 单线程 GC 与共用降级层（前置：Wave 1 出口；P-04 `v4` 已拍板）

- [x] 开工前排雷：[GC 现状与开工前排雷](./2026-11-26_wave2_gc_readiness.md)（缺口 W2-1～W2-19；用户 2026-11-27 两批拍板，§6、§9.2） ✅ 2026-11-27 · `7c7ea194`
- [x] `S2.4-0` GC 规范与真值源前置（落实两批拍板与 P-04 第 1 步落卷，`gc` 内建登记与新诊断登记，runtime/04 同步、关 `G-42`；不放开门禁）：[交接单](../handoff/T-20261127-s2-4-0-gc-spec.md)，批次 [`B-20261127-s2-4-0-gc-spec`](../orchestrator/batches/B-20261127-s2-4-0-gc-spec/plan.md)（2026-11-27 起草；纯文档，可与 `P-29` / `G-41` 并行）。✅ 2026-11-27 · `af98bc8b` · [验收报告](../tests/2026-11-26_s2_4_0_gc_spec_acceptance.md)（关 `G-42`，P-04 第 1 步规范已验收；新登 `G-43` 待 `S2.4` 前裁定、`G-44` 随 `S2.4`）
- [x] S2.4 前编译器清障：`D127` + `D232`（泛型实例化后复查含函数体）、`D289` + `D291`（`jrt` 闭包调用）：[交接单](../handoff/T-20261127-s2-4-prep-cleanup.md)，批次 [`B-20261127-s2-4-prep-cleanup`](../orchestrator/batches/B-20261127-s2-4-prep-cleanup/plan.md) ✅ 2026-11-27 · 快进合入，收口 `13ba0c29` · [验收报告](../tests/2026-11-27_s2_4_prep_cleanup_acceptance.md)（关 `D127`、`D232`、`D289`、`D291`；新登 `D301`～`D303`；第 0 步登记 `D299`（🔴 已排入 B1）、`D300`）
- [x] **`S2.4` 前形式化先行**（[协同整体设计](../design/tools/formal_pipeline_integration_design.md) 2026-11-27 拍板 `Q1`–`Q7` @ `6e181e53`，在 `S2.4` 开工前先行实测跑通形式化管线与首个 GC 协议模型）：
  - [x] `A1` `df987bba` 基线复核 + `F1` 分极性三态定理 + 派生向量 `f1_predicates.json` + `E42` 预言机门禁与双向豁免表：[交接单](../handoff/T-20261127-formal-a1-f1-oracle.md)，批次 [`B-20261127-formal-a1-f1-oracle`](../orchestrator/batches/B-20261127-formal-a1-f1-oracle/plan.md)，**现在可开跑**（执行机需 `elan` `v4.35.0`，亦可本机手动 worktree 执行）
  - [x] `A2` `tools/formal_check.ts`（含 TLC 双后端自动探测）接入 `preflight` / `orchestrator` 与治理文档收口：[交接单](../handoff/T-20261127-formal-a2-pipeline-gates.md)，**手动单**（改编排器与钩子，依赖 `A1` 合入）
  - [x] `B1` `S2.4`/`S2.5` 形式化先行——`GcRcGuard.tla` 协议穷举、5 刀撤回变异杀伤与轨迹导出：[交接单](../handoff/T-20261127-formal-b1-gc-rc-guard.md)，批次 [`B-20261127-formal-b1-gc-rc-guard`](../orchestrator/batches/B-20261127-formal-b1-gc-rc-guard/plan.md)，**与 `A1`/`A2` 零文件重叠，现在可并行开跑**（远端用 `tlc-static` 免 JVM 二进制，本机直接用 `java` + `tla2tools.jar`）
- [ ] `S2.4` GC 统一 RC、弱引用与 `gc_policy`（随 P-04 `v4` 第 1 步）（同批修 `D297`：`gc` 接收者方法零检查；落地 `G-44`：`gc T.weak()` 的 `T: Boxable` 约束；落地 `G-43`（2026-11-28 用户拍板方案 A：删 `next/03 §8.6`“擦除为栈 `dyn`”，经 `gc` 路径含字段位置均报 `E0215`））
  - [x] `S2.4-1` 放开 `gc` 族门禁、定型与静态规则（Q1～Q6、Q10、Q11，`E0208` / `E0213` / `E0215` / `E0335` / `E0353`，`D297`、`G-43` 回填、`G-44`）：[交接单](../handoff/T-20261128-s2-4-1-gc-gate-static.md)，批次 [`B-20261128-s2-4-1-gc-gate-static`](../orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/plan.md)（2026-11-28 起草，用户确认拆三单） ✅ 2026-11-28 · 合入 `90dee1e8`（收口 `60d4ed98`）
  - [ ] `S2.4-2` `gc_policy`：`[build]` / `--gc-policy`、`E0514`、`E0520`、$G_S$ SCC 与 `W0308`；P-04 第 1 步收尾：[交接单](../handoff/T-20261128-s2-4-2-gc-policy.md)，批次 [`B-20261128-s2-4-2-gc-policy`](../orchestrator/batches/B-20261128-s2-4-2-gc-policy/plan.md)（2026-11-28 起草，可开跑，与 `S2.4-3` 并行）
  - [ ] `S2.4-3` `jrt` 托管堆运行时（`gc_rt.ts`、统一 `rc`、`REFCOUNT_OVERFLOW`、弱侧表、`gc fn` / `gc dyn`）、§8.4 复制型元素 `for` 脱糖、10 条 `S2.4` 形式化轨迹回放、35 号 `A16-P1` / `A16-N1`、退役 `T15`：[交接单](../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md)，批次 [`B-20261128-s2-4-3-gc-jrt-runtime`](../orchestrator/batches/B-20261128-s2-4-3-gc-jrt-runtime/plan.md)（2026-11-28 起草；用户同日按推荐确认两个过渡窗口：`KA` / `KB` 窗口照常执行、`jrt` 检出 UAF 兜底，随 `S2.5` 退役；域结束残余 `gc` 对象按失败报告，随 `S2.7` 退役；可开跑，与 `S2.4-2` 并行）
- [ ] `S2.5` GC 隐式守卫 `KA` / `KB`
- [ ] `S2.6` 共用降级层 `backend/lower/` 与四项独立审计（需结构设计卡，带导入方向守卫）
- [ ] `S2.7` 后备追踪、同步域结束与 `rc_only`

## 3. Wave 3：`S2.8` 独立复验与同步卷升格

- [ ] `S2.8` next/04、05、07 跨卷复审与 `G-05` 示例块拆分；阶段 2 复验报告；三卷升格现行，解锁 `M0.2.3` C99 后端

## 4. 主线外（排期待定）

- [ ] [`T-20261112-dropeff-inference`](../handoff/T-20261112-dropeff-inference.md)（`D133`，建议 `v0.3` 标准库大量用 `drop` 前落地）
- [ ] 构造头 / 字面量小单：`D123` / `D129`、`D126` ①、`D161` + `D162`（`D126` ① 已与 `G-45`、`FM01` 合成 [`T-20261128-next00-matrix-sync`](../handoff/T-20261128-next00-matrix-sync.md)，批次 [`B-20261128-next00-matrix-sync`](../orchestrator/batches/B-20261128-next00-matrix-sync/plan.md)，2026-11-28 起草，清零 `formal_lags`）
- [ ] C99 后端开工前清障窗：`D170`（`jrt` UTF-8 字节）、`D143`（`Hash` 评估）、`D79`（`gen` 结构体记录模式）
- [ ] `D241`：语句位 `@spin` 让 `check` 抛内部异常，随 `D166`（`@spin` 门禁）处理
- [ ] 既有 Minor：`D249`（泛型 trait 形参同名误报 `E0345`）、`D250`（显式类型实参 `typeid` 漏报 `E0340`）、`D251`（`jrt` `\u{…}` 转义取值错误）、`D252`（蓝图测试段 `typeid` 不一致）（`D245` ②③ 已并入批次 `B-20261125-s2-wave1b` 第 3 单）；2026-11-26 新增：`D275`（`@tls static` 漏报 `E0335`）、`D277`（`fn[own x = 位置]` 已修，缺非静态语料锁定）、`D282`（`new heap Vec.new()` 检查器崩溃）、`D284`（`impl` 内 `other: Self` 读字段报 `E0348`，能力缺口；修时同批补 P-26 `Self` 宿主可见性反例）
- [ ] 2026-11-26 新登 Minor（`D287` / `D164` 与配对收口两单验收）：`jrt` 代码生成——`D289`、`D291` 已移入 S2.4 前清障单（2026-11-27 用户拍板 Q8），剩 `D292` / `D294`（模块限定常量 `a.K` 报未定义名字，**两条疑似重复**，修时合并）；检查器两项——`D290`（配对 `.jn` 调 `.jni` 无 `self` 关联函数 `TyCoverageError` 崩溃）、`D293`（泛型实参位具体关联投影误报 `E0347`）。建议 `P-29` 合入后与 `D282`、`D284` 一起开一个 Minor 清理批（都碰 `gen.ts` / `decl_check`，与 `P-29` 同区）
- [ ] 2026-11-27 新登：`D298`（`D296` 修法比 next/01 §3.3 更严：类型集各候选同名方法须签名逐位相同才放行，`i64` / `i32` 收字面量或 `self` / `mut self` 模态不同的合法程序报 `E0345`；Minor，用户 Q5 接受严格口径后登记）。先定口径：改规范写明“签名一致”并定码，或改编译器逐候选判定 → 用户 2026-11-28 选 ①（改规范写明签名一致，编译器不改）：[交接单](../handoff/T-20261128-d298-typeset-sig-spec.md)，批次 [`B-20261128-d298-typeset-sig-spec`](../orchestrator/batches/B-20261128-d298-typeset-sig-spec/plan.md)，可开跑
- [ ] `D269`：`.jn` 里未声明用户 `assert` 时仍暂放行裸 `assert(c)`（用户 Q1 选 A 的过渡），随测试迁移按 surface/02 §2 收紧
- [ ] `S2.3-3` 复核留下的两条非阻塞小问题（未登记台账，见[返工复核报告](../tests/2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md)）：`exactGatedOwnerOfTypeExpr` 的宿主名单未复用 `DEFERRED_HOSTS`（只影响 `gated` 归属标签）；E27～E29 “拒绝但码不符”只输出文字、不影响退出码
- [ ] `D301` 收口小单（用户 2026-11-28 裁定 A：`TreeOnly` 进句柄载荷 / `gc` 对象按类型位置统一判 `E0335`，`ThreadLocal` 补报 `E0713`；`S2.4-1` 中 `gc` 先与现行 `handle` 严格对齐）：`S2.4-1` 已合入；交接单可先起草，建议等 `S2.4-2` 合入后开跑（同改 `decl_check` / `verify/gc`）（[裁定单](./2026-11-28_d301_tree_only_host_ruling.md)）
- [ ] 文档线：P-30 `v2`；next/02～05 全卷复审（[vNext 存储域成熟化计划](./vnext_domain_maturation_plan.md)）

---

## 已完成

- [x] Wave 0：`D72` + `D226`、P-33（`NonView` / `Boxable`，同批 `D231`）、`D233` 三张编码单与 P-07 §3.3 复核 ✅ 2026-11-22 · 出口实测见 [S2 收官计划](./s2_closure_execution_plan.md) §3.3
- [x] 文档线拍板：P-33 §9 `ArenaStorable`、P-29 `v2`、P-04 `v4` ✅ 2026-11-23

- [x] 推送本地 `develop` 上还没推的 D236 派单提交（`d86684a2`、`37b4f8e6`） ✅ 2026-11-23 · 推送至 `f7741b2f`
- [x] 启动批次 `B-20261122-s2-wave1` ✅ 2026-11-23 14:13（+09:00）· 后台 PID 77949，第 2 单 `S2.3-1a` 进入第 0 步；进度看 `node tools/orchestrator.ts status B-20261122-s2-wave1`

- [x] 编排器：验收线改在 git worktree 里自己提交，写入规则只留一份、越界当场拒绝（[交接单](../handoff/T-20261126-orch-acceptance-self-commit.md)，手动单） ✅ 2026-11-26 · `109a9e4d` · [返工复核报告](../tests/2026-11-26_orch_acceptance_self_commit_acceptance_rework.md)（仓库钩子 `core.hooksPath=tools/githooks` 已启用，`a4667ceb`）
- [x] 编排器小修：台账占位号扫描把 `compiler.md` 卷首说明文字里的 `D_NEW_1` / `D_NEW_2` 当成新登记，白领了 `D280`、`D281` 两个号并改坏卷首（`a9994a59`；卷首已于 2026-11-26 手工恢复，两个号作废不复用）。改为只认验收线相对验收起点新增的行（原有行里的占位号字样不算、不替换）：`claude-code` 已在分支 `T-20261126-orch-placeholder-scope` 修好（[任务日志](../log/tasks/T-20261126-orch-placeholder-scope.md)） ✅ 2026-11-26 · `59a0b130`（用户直接合入，未做独立验收）。注：`P-26` 的编排器后台进程 18:16 启动，早于修复（18:29），仍跑旧代码，收单时又误领 `D285`、`D286` 并改坏卷首（`041626a4`），卷首已再次手工恢复，两个号作废；此后新起的进程都用新逻辑
- [x] 编排器：去掉 `MERGE_GATE`，验收前先对齐最新基准、有冲突由验收线解，验收通过后直接合入本地 `develop` 并收口 `plan.md`（不推送；主工作区不安全或 `auto_merge_develop: false` 时停在 `READY_TO_MERGE`）（[交接单](../handoff/T-20261126-orch-accept-merge-develop.md)，`agy-code`，手动单） ✅ 2026-11-26 · `579918a9`（用户直接合入，未做独立验收）

- [x] `G-41` 字面量定型统一（用户 2026-11-26 定“其他字面量一并处理”）：约束求解后仍无约束的数值字面量取自然型 `i64` / `f64`，标量、元组、数组与嵌套同一规则，规范（core/01 §1.1、next/00 §2.1、next/08 `E0312`）与编译器同批；同关 `D288`、`D295`（起草实测新登：`[(1, 2)] == [(1, 2)]`、`match (1, 2)`、`[] == []` 崩溃）。[交接单](../handoff/T-20261126-g41-literal-natural-type.md)，批次 [`B-20261126-wave1-tail`](../orchestrator/batches/B-20261126-wave1-tail/plan.md) 第 3 单，依赖 `P-29` 合入；用户 2026-11-26 定口径 (a) 全部统一、不另写提案。✅ 2026-11-27 · 快进合入，收口 `f787f818` · [第 5 次复核报告](../tests/2026-11-27_g41_literal_natural_type_acceptance_rework5.md)（关 `G-41`、`D288`、`D295`；Q2 选 A：主控 fuzz 撞出的 `D304` / `D305` 为基线既有、另登记，已排入 B1；Q5 选 A 新登 `D306`（语句位 `if` / `match` 各臂异型误报 `E0345`），已排入 B1）

### Wave 1：`S2.3` Arena + `P-26` + `P-29`（批次 [`B-20261122-s2-wave1`](../orchestrator/batches/B-20261122-s2-wave1/plan.md)）

- [x] `S2.3-0` Arena 规范前置（[交接单](../handoff/T-20261122-s2-3-0-arena-spec.md)） ✅ 2026-11-23 · `51625ff8` · [返工复核报告](../tests/2026-11-23_s2_3_0_arena_spec_acceptance_rework.md)
- [x] `S2.3-1a` 放开无品牌 Arena 门禁，补全定型、P-33 §9 `ArenaStorable`、语句级 `@safe`（[交接单](../handoff/T-20261123-s2-3-1a-arena-gate-typing.md)，批次第 2 单） ✅ 2026-11-23 · `3ae2f0b9` · [验收与返工复核报告](../tests/2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md)
- [x] ~~`S2.3-1b` 放开品牌，实现 kill 点溯源与直接访问证明；退役 1a 的 `E0329` 失败关闭（[交接单](../handoff/T-20261123-s2-3-1b-arena-brand-rules.md)，批次第 3 单）。**2026-11-23 用户定暂停实施**：规则缺口 G1～G10 集中论证后再续跑（汇总报告在 1b 工作分支 `docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-s2-3-1b-arena-brand-rules_rule_gaps_report.md`；决策单 Q2 暂不拍板）~~ ✅ 2026-11-24 · 已终止（P-35 废除品牌），由新 1b、1d 取代
  - [x] [P-35 落地计划](./2026-11-24_p35_landing_plan.md) ✅ 2026-11-24 · 用户确认拆两单、终止旧 1b（已 `abort`，分支已删）、`D236` 提前
  - [x] 新 `S2.3-1b` 无品牌清理（[交接单](../handoff/T-20261124-s2-3-1b-brandless-cleanup.md)） ✅ 2026-11-24 · `1d0d8506` · [返工复核报告](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_rework.md)（顺带 `D253`；新登既有缺陷 `D250`～`D252`）
  - [x] `S2.3-1d` `@safe` 直访门控与局部溯源（[交接单](../handoff/T-20261124-s2-3-1d-safe-direct-access.md)，批次第 6 单） ✅ 2026-11-25 · `5b5ad7b3` · [返工复核报告](../tests/2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md)（退役 `W0204`、`T13`，修复 `D246`）
  - [x] ~~集中论证 1b 品牌规则缺口 G1～G10~~ ✅ 2026-11-24 · 由 P-35 废除品牌一并消解
- [x] ~~[P-34 带品牌参数的用户类型](../design/specs/proposal/arena_brand_parameterized_types_proposal.md)（`struct AstNode<'a>`，`G-34`）：~~独立评审~~（2026-11-23 不通过，2 Blocker / 5 Major / 9 Minor）→ 修订 `v2` → 定点复核 → 用户拍板~~ ✅ 2026-11-24 · 已撤回，由 P-35 Q1 取代
- [x] [P-35 废除 Arena 品牌系统与 `@safe` 运行期校验直访](../design/specs/proposal/brandless_arena_and_safe_direct_access_proposal.md)（用户 2026-11-23 提出，`agy-design` 起草；拍板后取代 P-34 与 `S2.3-1c`，`S2.3-1b` 改为无品牌清理）：~~独立评审~~（2026-11-23 不通过，1 Blocker / 5 Major / 9 Minor；用户已给推翻理由并接受 MVP 下终止进程，见附录 A.4）→ ~~修订 `v2`~~（[交接单](../handoff/T-20261123-p35-v2-revision.md)，`agy-design` 在分支 `P35-v2` 完成）→ ~~定点复核~~（2026-11-24 不通过，附录 D：1 Blocker / 1 Major / 3 Minor，复核提交 `3b6192d3` 在 `P35-v2`；Q8 侧表方案前提有误）→ 修订 `v3`（2026-11-24 用户定 Q8 维持侧表、默认轨冲突返回 `ArenaError.Borrowed`，见附录 D.4、D.5；修订单 `T-20261124-p35-v3-revision` 在 `P35-v2` 分支，`agy-design` 完成）→ ~~定点复核~~（2026-11-24 `v3` 通过，附录 F；新增 Q14）→ 用户拍板 Q1～Q14 → 用户合入 `P35-v2` ✅ 2026-11-24 · 已拍板（Q1～Q14 全部按推荐，附录 B，`P35-v2` @ `99ce1c08`）；已合入 `develop`（`ef45cee5`）
- [x] ~~`S2.3-1c` 落地 P-34（节点结构体的品牌形参）：交接单待 P-34 拍板后起草，排在 `S2.3-1b` 之后、`S2.3-2` 之前~~ ✅ 2026-11-24 · 取消（P-35 Q1）
- [x] `D236` 健全性修复：临时值作实参、被调方经签名契约返回视图时来源丢失（[交接单](../handoff/T-20261123-d236-temp-arg-view-origin.md)，批次第 4 单；根因不同的路径另登记） ✅ 2026-11-24 · `bde07762` · 新登 `D247`～`D249`
- [x] `D247` + `D248` 健全性修复（[交接单](../handoff/T-20261125-d247-d248-trait-flow-origin.md)，批次第 7 单，依赖 1d；用户 2026-11-25 定插入）：trait 默认方法体经 `self` 写 `mut` 去向漏报 `E0203`；关联类型投影返回视图来源丢失（均为运行期 UAF） ✅ 2026-11-25 · `e433041b` · [返工复核报告](../tests/2026-11-25_d247_d248_trait_flow_origin_acceptance_rework.md)（同修 `D257`；新登 `D254`～`D256`、`D258`）
- [x] 批次 `B-20261122-s2-wave1` 全部 7 单完成 ✅ 2026-11-25
- [x] 推送 `develop`（`e433041b`，含 `D247` + `D248`），编排器 `status` 标 `MERGED` 并清理工作树 ✅ 2026-11-25（`status` 收口不重写 `plan.md`，5 份批次 `plan.md` 的任务行已手工对齐，`tickets.ts` 告警清零）
- [x] ~~开批~~ ✅ 2026-11-25 · 已启动；新批次 [`B-20261125-s2-wave1b`](../orchestrator/batches/B-20261125-s2-wave1b/plan.md)（健全性清障，2026-11-25 用户定开）：用户确认 `plan.md` 附 1 的两项规范口径 → 推送派单提交 → `node tools/orchestrator.ts run B-20261125-s2-wave1b`
  - [x] 第 1 单 [`T-20261125-assoc-proj-category`](../handoff/T-20261125-assoc-proj-category.md)：`D256`（健全性 Major）+ `D255` + `D254`，抽象关联类型投影的类别与约束判定统一 ✅ 2026-11-25 · `45565179` · [返工复核报告](../tests/2026-11-25_assoc_proj_category_acceptance_rework2.md)（新登 `D259`）
  - [x] 第 2 单 [`T-20261125-d258-paired-assoc-binding`](../handoff/T-20261125-d258-paired-assoc-binding.md)：`D258`（类型健全 Major），配对蓝图关联类型绑定不一致报 `E0114` ✅ 2026-11-25 · `5b7834e5` · [返工复核报告](../tests/2026-11-25_d258_paired_assoc_binding_acceptance_rework.md)（新登 `D263`～`D266`、`G-38`）
  - [x] 第 3 单 [`T-20261125-d242-d245-decl-rules`](../handoff/T-20261125-d242-d245-decl-rules.md)：`D242` + `D245` ②③ ✅ 2026-11-26 · `1d1026a0` · [返工 2 复核报告](../tests/2026-11-26_d242_d245_decl_rules_acceptance_rework2.md)（新登 `D274`～`D277`；`D276` 并入 `D165`）
- [x] 批次 `B-20261125-s2-wave1b` 全部 3 单完成 ✅ 2026-11-26
- [x] `S2.3-2` Arena `jrt` 运行时（`KR`、活跃 `mut` 集合、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`，P-35 新增 `active_reads` 侧表、`ArenaError.Borrowed`、`ARENA_STALE_ACCESS` 与开关优化差分测试）：独立一批 [`B-20261125-s2-3-2-arena-jrt`](../orchestrator/batches/B-20261125-s2-3-2-arena-jrt/plan.md)，2026-11-25 起草两单，用户确认拆法，与 wave1b 并行执行：
  - [x] 第 1 单 [`T-20261125-s2-3-2a-arena-jrt-runtime`](../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)：全部运行期语义，第 0 步交两单共用的结构设计卡 ✅ 2026-11-25 · `d762e24b` · [第 3 次返工复核报告](../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework3.md)（顺修 `D260`、`D262`；新登 `D261`、`G-35`～`G-37`、`T14`）
  - [x] 第 2 单 [`T-20261125-s2-3-2b-arena-elide-diff`](../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)：后端检查消除开关与差分对抗测试 ✅ 2026-11-26 · `5cef8fef` · [返工复核报告](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_rework.md)（新登 `D267`、`D268`）
- [x] `S2.3-3` Arena 矩阵 / Fuzz / 语料收口与 `S2.3` 准出：批次 [`B-20261126-s2-3-3-arena-closeout`](../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/plan.md) ✅ 2026-11-26 · `33f91180`（`S2.3` 整体准出；`gated` 31/0 全归 `S3.4`）
  - [x] 第 1 单 [`T-20261126-d267-d268-closure-prop-assert`](../handoff/T-20261126-d267-d268-closure-prop-assert.md)：`D267`（闭包体 `expr?` 语句崩溃）+ `D268`（用户 `fn assert` 被改调内建，按用户 2026-11-26 裁定） ✅ 2026-11-26 · `d2ebba3b` · [返工 2 复核报告](../tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md)（同修 `D270`；新登 `D269`、`D271`）
  - [x] 第 2 单 [`T-20261126-s2-3-3-arena-closeout`](../handoff/T-20261126-s2-3-3-arena-closeout.md)：矩阵扩格、`fuzz` Arena 算子、35 号翻转、反例运行级验证、`gated` 清零，并入 `D261` ✅ 2026-11-26 · `33f91180` · [返工复核报告](../tests/2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md)（`D261`、`G-39`、`G-40` 已验收；用户 Q2 选 A 撤掉 `mut` 实参 Arena 域锁与句柄临时 guard 主柄锁）
- [x] 规范回填小单 [`T-20261126-pattern-head-spec-backfill`](../handoff/T-20261126-pattern-head-spec-backfill.md)（模式类型头 `E0345`、静态按只读非拥有绑定、`fn[own x = 位置]` 移交） ✅ 2026-11-26 · `3ed7d8b4` · [验收报告](../tests/2026-11-26_pattern_head_spec_backfill_acceptance.md)
- [x] 内建尺寸 / 下标统一故障规则 [`T-20261126-builtin-size-index-faults`](../handoff/T-20261126-builtin-size-index-faults.md)（`G-37` 用户 2026-11-26 裁定：尺寸报统一 `BAD_LENGTH`、下标报 `INDEX_OUT_OF_BOUNDS`、始终检查；关 `D278`、`D279`，退役 `T14`；`S2.3-3` 与回填小单已合入，本单与 `P-26` 都改 next/08，后合入的一方解冲突）：`agy-code` 实施） ✅ 2026-11-26 · `4b866685` · [返工复核报告](../tests/2026-11-26_builtin_size_index_faults_acceptance_rework.md)、[`D283` 定点复核报告](../tests/2026-11-26_builtin_size_index_faults_acceptance_rework2.md)（关 `D278`、`D279`、`D283`，退役 `T14`，`G-37` 已验收；新登 `D282`、`D287`）
- [x] `P-26` 结构体字段可见性：批次 [`B-20261126-p26-field-visibility`](../orchestrator/batches/B-20261126-p26-field-visibility/plan.md)（2026-11-26 按新基线核对交接单、建批次；用户定与 `S2.3-3` 后半段并行，配对 `struct` 以现行 surface/02 §1 的 `E0114` / `E0115` 为准、`D77` ① 对全部顶层声明检查）→ ~~推送派单提交~~（`5e2b2abb` 已在 `origin/develop`）→ `node tools/orchestrator.ts run B-20261126-p26-field-visibility`（第一张走“验收线自己提交”新流程的单） ✅ 2026-11-26 · `c8fd8ac8` · [验收报告](../tests/2026-11-26_p26_field_visibility_acceptance.md)（关 `D61`、`D77`；新登 `D284`）
- [x] `D287` 健全性小单（🔴 Major，同单带 P-29 前置 `D164`：字面量元组作比较操作数崩溃 / 误报）：`drop` 掉 `heap fn` 闭包后再调用，检查器漏报、运行期 `READ_MOVED`（基线既有，fuzz `20280030`）。改 `ownership_checker`，与 `P-29` 同区，排在 `P-29` 实施之前：[交接单](../handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md)，批次 [`B-20261126-wave1-tail`](../orchestrator/batches/B-20261126-wave1-tail/plan.md) 第 1 单（2026-11-26 起草；用户定 `D164`（字面量元组比较崩溃 / 误报，P-29 前置）并入本单） ✅ 2026-11-26 · 快进合入 `95b071e2` · [验收报告](../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md)（关 `D287`、`D164`；用户决策 Q1 选 B：无约束字面量元组比较按自然型定型，规范回填登记 `G-41`；新登 `D288`、`D289`、`D291`、`D292`）
- [x] `P-29` 元组与可变类型参数包实施单（P-29 已拍板，附录 E）：[交接单](../handoff/T-20261126-p29-tuple-step1.md)，批次 [`B-20261126-wave1-tail`](../orchestrator/batches/B-20261126-wave1-tail/plan.md) 第 2 单，依赖第 1 单合入（2026-11-26 起草）；关闭 `D134`、`D153`、`D165`（2026-11-26 并入 `D276`：静态被测值同一漏报）、`D167`（及 `D147` `val` 解构），退役 `T12`。**依赖第 1 单已合入（2026-11-26），可开工**：编排器当前没有后台进程，需重新运行 `node tools/orchestrator.ts run B-20261126-wave1-tail`（新进程会加载 `T-20261126-orch-accept-merge-develop` 的新流程） ✅ 2026-11-27 · 快进合入 `580e16bc` · [复核报告](../tests/2026-11-26_p29_tuple_step1_acceptance_rework.md)、[第二次复核报告](../tests/2026-11-26_p29_tuple_step1_acceptance_rework2.md)（关 `D134`、`D153`、`D165` + `D276`、`D167`、`G-33`，`T12` 转正退役，`D147` 的 `val` 解构部分已验收；决策 Q1 选 B：`val` 与 `match` / `is` / `guard` / `while` 同口径收紧报 `E0201`；Q3 选 B：本单扩修主控 fuzz 撞出的 `D296`（类型集方法调用只取首个候选签名，Major）；Q5 选 A：接受 `D296` 修法的严格口径，比 next/01 §3.3 更严的部分登记 `D298`）
- [x] 配对比较收口单（`P-26` 已合入，现在可开工，可与 `D287` / `P-29` 并行）：`D263`（`impl` 形参约束）、`D264`（用户 2026-11-26 裁定：`.jn` 重述 `.jni` 已声明的 `const` / `static` 报 `E0317`）、`D265` + `D266`（具体关联投影归一与歧义），都在 `blueprint_signature.ts`；同单带 `D271`（以 `.jn` 为入口时不检查配对 `.jni` 的测试区）：[交接单](../handoff/T-20261126-paired-sig-closeout.md)，批次 [`B-20261126-paired-sig-closeout`](../orchestrator/batches/B-20261126-paired-sig-closeout/plan.md)（2026-11-26 起草） ✅ 2026-11-26 · `64567fbc` · [验收报告](../tests/2026-11-26_paired_sig_closeout_acceptance.md)（关 `D263`～`D266`、`D271`；新登 `D290`、`D293`、`D294`；合入时与 `D164` 语料撞号，配对单的 `E0345-N350` / `N351` 改为 `N356` / `N357`）
- [x] Wave 1 出口核对：提案总表下方批次 2B′ 对账表中 P-07 §3.3、§3.4 与 P-21 乙三行改状态；`E34` `capability` 0；`regress` 全绿。**`P-29` 已合入，现在可以做**（`T12` 退役后在用临时措施应已清零，核对时一并确认；`S2.4-0` 合入后顺带把回测清单 E2 / E11 同步到 144 码 / 26 故障名） ✅ 2026-11-28 · [核对报告](../tests/2026-11-28_wave1_exit_check.md)（`regress --full --with-cli` 42/42、`--catalog` 一致、`E34` capability 0、`TEMP(Txx)` 0 处；流程摩擦清单见报告 §6，待用户定）
- [ ] **Wave 1 尾部加固**（[加固方案](./2026-11-27_wave1_tail_hardening_plan.md)，用户 2026-11-27 拍板 `A-split` + `B-3step` + `顺序 1`；交接单 2026-11-27 起草）：
  - [x] A-fast 编排器提示词与 SOP 四处摩擦清障（副本保留 `docs/`、注入 fuzz 号段、解冲突提示、控制流壳核查清单与铁律 5 刹车）：[交接单](../handoff/T-20261127-orch-prompt-friction.md)，手动单 ✅ 2026-11-27 · 已验收，合入 `develop` @ `ea969db0`
  - [x] A-gate 主控 fuzz 缺陷先在基线上自动重放，基线既有缺陷不触发返工、`reworkCount` 保真：[交接单](../handoff/T-20261127-orch-fuzz-baseline-replay.md)，手动单 ✅ 2026-11-27 · 已验收（[报告](../tests/2026-11-27_orch_fuzz_baseline_replay_acceptance.md)），合入本地 `develop` @ `58328f44`（未推送；合入时无批次在跑，下次 `run` 即加载新代码）
    - [x] 后续小修：用例 11(e) 断言 `includes("不稳定")` 会被计数行“不稳定 0”满足，改为断言 `cls === "unstable"`（验收 F1，轻微，已并入 [`T-20261128-orch-wave1-friction`](../handoff/T-20261128-orch-wave1-friction.md)） ✅ 2026-11-28 · 随摩擦单验收合入
  - [x] B1 基线地雷清障 `D304` + `D305` + `D299` + `D306`：[交接单](../handoff/T-20261127-wave1-tail-mines.md)，批次 [`B-20261127-wave1-tail-mines`](../orchestrator/batches/B-20261127-wave1-tail-mines/plan.md) ✅ 2026-11-27 · `db589847` · [返工复核报告](../tests/2026-11-27_wave1_tail_mines_acceptance_rework.md)
  - [x] B2a `jrt` 比较 / 算术跨族收紧 + E28 `SH/` 矩阵 + 严格 `jrt` 全仓扫雷：[交接单](../handoff/T-20261127-jrt-strict-eq-binop.md)，批次 [`B-20261127-jrt-strict`](../orchestrator/batches/B-20261127-jrt-strict/plan.md) ✅ 2026-11-28 · 收口 `54ec38fb` · [验收报告](../tests/2026-11-27_jrt_strict_eq_binop_acceptance.md)（关 `D309`；新登 `D307`、`D308`）
  - [x] B2b 槽位写入与函数返回边界类型族核对（`coerce` 规则统一、槽位族标签、返回路径全覆盖，同批关 `D307`，`D308` 由第 0 步实测定）：[交接单](../handoff/T-20261128-jrt-slot-family-tags.md)，批次 [`B-20261128-jrt-slot-family`](../orchestrator/batches/B-20261128-jrt-slot-family/plan.md) ✅ 2026-11-28 · 收口 `27cc7570` · [返工复核报告](../tests/2026-11-27_jrt_slot_family_tags_acceptance_rework.md)（关 `D307`、`D310`～`D312`、`D314`；`D308` 实测零误报维持开放；新登 `D313`）
  - [ ] 切片 C `D41` 局部双向约束求解器重构：Wave 2 阶段性稳定后、C99 后端前单独立项（准入：B2a `SH/` 矩阵全绿）
- [x] Wave 1 流程摩擦与编排器小修：[交接单](../handoff/T-20261128-orch-wave1-friction.md)（手动单，2026-11-28 起草；收口[出口核对报告](../tests/2026-11-28_wave1_exit_check.md) §6.2 未解决项 1/2/3 后半/4 后半/5c/7 验收镜像/8，及 A-fast 两条小修、A-gate 11(e) 断言）
