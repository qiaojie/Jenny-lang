# 阶段 2（`S2`）剩余收官执行计划（Wave 0 $\rightarrow$ Wave 3）

> **状态**：✅ **Wave 0～Wave 3 全线收官已验收**（2026-11-22 立项，用户确认四波次排期及 `P-29` 归入 Wave 1）。**Wave 0 已于 2026-11-22 完成**（§3.3）。**Wave 1 已于 2026-11-28 完成**（§4.1）。**Wave 2 已于 2026-12-02 完成**（§5.1；延期 5 条 🔴 Major 已在 Wave 3 全清）。**Wave 3** `S2.8-0`～`S2.8-4`、`D342`、`Builtin-Prep-1`～`3`、`P-38`、全仓开放 🔴 Major 清障及汇合收官单 [`S2.8-Z`](../../handoff/T-20261202-s2-8-z-promotion-closeout.md)（2026-12-04 已验收合入 `30396c27`，[验收报告](../../tests/2026-12-04_s2_8_z_promotion_closeout_acceptance.md)）均已验收合入，正式解锁 `v0.2` 规范净版重排切流与 `M0.2.3` C99 后端（§6）。Wave 1 过程记录：`S2.3-0` 已于 2026-11-23 验收合入（`51625ff8`）；`S2.3-1` 拆为 `S2.3-1a` / `S2.3-1b` 两单（见 §4），已加入批次 `B-20261122-s2-wave1`；2026-11-24 按 P-35 重排为 1a / 新 1b / 1d，`D236` 与新 1b 已验收合入（`bde07762`、`1d0d8506`）；2026-11-25 `S2.3-1d`（`5b5ad7b3`）与 `D247` + `D248`（`e433041b`）验收合入，首批 7 单全部完成；同日用户定开健全性清障批 [`B-20261125-s2-wave1b`](../../orchestrator/batches/B-20261125-s2-wave1b/plan.md)（`D254`～`D256`、`D258`、`D242` + `D245` ②③），之后接 `S2.3-2`（批次 [`B-20261125-s2-3-2-arena-jrt`](../../orchestrator/batches/B-20261125-s2-3-2-arena-jrt/plan.md) 已起草，两单）
> **上级总计划**：[`next_full_implementation_plan.md`](../next_full_implementation_plan.md) §4.1 · [`roadmap_v0.2.md`](../../roadmap/roadmap_v0.2.md) §3.3
> **防坑参考**：[`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](../2026-11-20_compiler_stage_retrospective_and_risk_guide.md) §4–§5
> **台账真值源**：[`docs/ledger/compiler.md`](../../ledger/compiler.md) · [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)
> **编排工具**：顶层 [`tools/orchestrator.ts`](../../../tools/orchestrator.ts)（V1.1.1，默认 `gemini-4-neon-high` 实施 / `opus-high` 独立验收）

---

## 1. 目标与范围边界

**收官目标**：按四波次连续推进，完成阶段 `S2` 全部剩余同步存储域（`S2.3` Arena、`S2.4`–`S2.7` 单线程 GC 与 `backend/lower/` 共用降级层）、两项已拍板/紧邻表面提案（`P-26` 字段可见性、`P-29` 元组与可变类型参数包并退役 `TEMP(T12)`）以及 `S2.8` 独立复验与同步卷升格（**`next/07`、`next/05`、`next/04` 正式升格现行**），解锁 `M0.2.3` 第一版 C99 原生后端与 `libjenny_rt v1`。

**明确不塞入 `S2` 关键路径的延迟项**（保持备忘，视进度穿插或后置至 `S2.8` 后）：
- [`T-20261112-dropeff-inference`](../../handoff/T-20261112-dropeff-inference.md)（`D133` `DropEff` 计入，建议 `v0.3` 标准库 I/O 广泛用 `drop` 前落地）；
- 构造头/字面量小单（`D123`/`D129`/`D126` ①/`D161`+`D162`）；
- `D170`（`jrt` UTF-8 字节）/ `D143`（`Hash` 评估）/ `D79`（`gen` 结构体记录模式），统一排在 `M0.2.3` `C99-0` 开工前清障窗。
- **推导引擎重构（切片 C，`D41`）**（2026-12-02 补记；原定于 [Wave 1 尾部加固方案](./2026-11-27_wave1_tail_hardening_plan.md) §2，此前未进主线计划）：不在 `S2` 关键路径上，但**必须在 `C99-0` 开工前合入**；设计卡 [`T-20261202-slice-c-solver-design`](../../handoff/T-20261202-slice-c-solver-design.md) 与 `S2.8-0` 并行，实施窗口按 `S2.8-0` 盘点结果定（与 `S2.8` 并行或其后）。

---

## 2. 四波次总排期

```mermaid
flowchart TD
    W0C["Wave 0 编码线\n1. Batch B-20261122-s2-wave0: D72 + D226 清障\n2. P-33 (Owned / Boxable) 拍板后实施单"]
    W0D["Wave 0 文档线 (并行)\n1. P-33 v3 Owned / Boxable 提案 (关 D125/D128/D231，留 D127/D232)\n2. P-07 附录 D.2 修订与复核 (解锁 S2.3)\n3. P-04 v4 修订复审与拍板 (解锁 S2.4)\n4. P-29 v2 修订复审与拍板 (解锁 Wave 1 末)"]

    W1["Wave 1: S2.3 Arena + P-26 + P-29\nS2.3-0 规范前置 -> S2.3-1 静态 -> S2.3-2 jrt -> S2.3-3 矩阵/Fuzz\n-> P-26 字段可见性 -> P-29 元组与退役 T12"]

    W2["Wave 2: S2.4-S2.7 单线程 GC + 共用降级层\nS2.4 RC/弱引用/gc_policy -> S2.5 KA/KB 守卫\n-> S2.6 backend/lower/ + 四项独立审计 -> S2.7 后备追踪与同步域结束"]

    W3["Wave 3: S2.8 独立复验与同步卷升格\nG-05 示例块拆分 + 全卷复审 + regress --full --with-cli\nnext/07, 05, 04 正式升现行 -> 解锁 M0.2.3 C99 v1"]

    W0C --> W1
    W0D --> W1
    W1 --> W2
    W0D -. "P-04 v4" .-> W2
    W2 --> W3
```

---

## 3. Wave 0 详单：前置清障与规范卡口（当前启动）

Wave 0 分**编码线**与**文档线**两条互不冲突的轨道并行推进，消灭防坑指南 §4 坑 1/2/5 列出的全部前置阻断项。

### 3.1 Wave 0 编码线（编排批次 `B-20261122-s2-wave0`）

配置文件：[`docs/orchestrator/batches/B-20261122-s2-wave0/batch.json`](../../orchestrator/batches/B-20261122-s2-wave0/batch.json) · 批次计划：[`plan.md`](../../orchestrator/batches/B-20261122-s2-wave0/plan.md)（`mode: "serial"`，实施 `gemini-4-neon-high`，验收 `opus-high`；推送本地 `develop` 到 `origin/develop` 后执行 `node tools/orchestrator.ts run B-20261122-s2-wave0` 启动）。

| 顺序 | 任务 ID | 内容与关闭台账 | 交接单 | 第 0 步 / 设计卡 |
| :-: | :--- | :--- | :--- | :--- |
| **1** | `T-20261122-d72-d226-cleanup` | **清障小单**：① 关闭逾期临时措施 **`D72`**（依赖实现先定型求流摘要，彻底删除 `skip_audit.withSkipsMuted` 及其模块级计数状态）；② 关闭 **`D226`**（仅查入口导入闭包内依赖模块的 `.jni`/`.jn`，有词法/解析错直接按目标文件行号透传报错并跳过后续语义检查防级联误报） | [`T-20261122-d72-d226-cleanup.md`](../../handoff/T-20261122-d72-d226-cleanup.md) | `step0_required: true` |
| **2** | `T-20261122-p33-nonview-boxable`（关闭 `D125`/`D128`/`D231`，留 `D127`/`D232`） | 按 `P-33 v3` 落地内建自动标记特征 **`Owned`**（推荐命名 `NonView`：`¬IsView`，用于 `Vec`/`SlotBuf`/`SlotPut` 及条件 `impl`）与 **`Boxable: Owned`**（`¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable`，用于 `heap`/`handle`/`borrow`/`gc`/`arena`），按 Q7-B′ 对 `P-31 #18` 加内建自动标记超 trait 例外，同批修复 **`D231`**（`Send`/`Sync`/`SharedValue`/`UniqueMove` 满足性），定义处与实例化点统一报 `E0515`（`E0305` 留给泛型类型别名展开与 `T?` 外层违例），关闭 `D125`/`D128`/`D231`（取代 2026-11-16 `D128` 裁定 A）；`D127` 收窄、`D232`（`v01`/`v02`）继续开放 | [`T-20261122-p33-nonview-boxable.md`](../../handoff/T-20261122-p33-nonview-boxable.md)（批次 `B-20261122-s2-wave0` 第 2 单，依赖第 1 单）（原 [`T-20261122-generic-instantiation-check.md`](../../handoff/T-20261122-generic-instantiation-check.md) 已标取代未派发） | `step0_required: true` |

### 3.2 Wave 0 文档线（与编码线并行）

| 序号 | 提案 / 任务 | 交接单 / 路径 | 目标与解锁关系 |
| :-: | :--- | :--- | :--- |
| **D0** | **`P-33` 内建存储约束标记特征提案（`Owned` + `Boxable: Owned`）** | [`owned_and_boxable_marker_traits_proposal.md`](../../design/archive/v0.2-working-specs/proposals/owned_and_boxable_marker_traits_proposal.md)（**已拍板（2026-11-22，全部按推荐，附录 F；`Owned` 定名 `NonView`）**；`G-32` 取 A，`D231` 入同批） | 核对通过并请用户拍板 `G-32` + `Q1`–`Q8`（Q7 推荐 `B′`）后 → **关闭 `D125`/`D128`/`D231`、留 `D127`/`D232`，解锁 Wave 0 第 2 编码单** |
| **D1** | **`P-07` 附录 D.2 修订**（可写切片身份传播 + 39 号 §7 补推演 + 附录 F 对账） | [`T-20261118-p07-d2-revision.md`](../../handoff/T-20261118-p07-d2-revision.md)（已有） | 修订完交验收线定点复核 → **解锁 Wave 1 `S2.3-0`** |
| **D2** | **`P-04 v4` 修订**（解决 B1 受控例外登记、M1–M3、X1 码号、X3 `handle(own)` 强边、Minor 清理） | [`T-20261122-p04-v4-revision.md`](../../handoff/T-20261122-p04-v4-revision.md)（已建） | 复审通过并请用户拍板 → **解锁 Wave 2 `S2.4`** |
| **D3** | **`P-29 v2` 修订**（收口 2 项 Major：`val` 解构所有权语义，复审后请用户拍板 9 项） | 基于 [`T-20261116-p29-variadic-type-params-proposal.md`](../../handoff/T-20261116-p29-variadic-type-params-proposal.md) 附录 B 修订 | 拍板后 → **解锁 Wave 1 末 `P-29` 实现并退役 `T12`** |

### 3.3 Wave 0 出口门槛

1. `B-20261122-s2-wave0`（`D72`+`D226`）与后续 `P-33` 实施单均独立验收通过并合入 `develop`：`withSkipsMuted` 零残留、`D72`/`D226`/`D125`/`D128`/`D231` 关闭（`D127`/`D232` 按 `P-33 v3` 层 2 继续跟踪）、`regress` 40/40 全绿、`E34` 能力缺口为 0；
2. `P-07` 附录 D.2 通过独立定点复核，准备进入 `S2.3-0` 规范合卷。

**出口实测（2026-11-22，`claude-acceptance`，导出副本 `develop` = `baf7b1d0`）**：`regress` 40/40 通过、`--catalog` 一致；`E34` 被接受单元里 capability 跳过 0 次；`compiler/src` 中 `withSkipsMuted` 零残留；`D72`、`D226`、`D125`、`D128`、`D231`、`D233`、`G-32` 已追加“已验收（根本）”。门槛全部满足。另：`S2.3` 开工前新增 `D233`（只读视图可写）一单已完成；验收中新登记 `D236`（`K01`，健全性 Major）～`D240`，不阻塞 Wave 1。

---

## 4. Wave 1 蓝图：`S2.3` Arena + `P-26` + `P-29`（备忘，Wave 0 出口前起草交接单）

沿用 `S2.2` 的高收敛子切片范式，严守防坑指南坑 1 / 坑 2（`S2.3-1`/`S2.3-2` 第 0 步先按触点等价拆出 `ownership_checker.ts` 与 `gen.ts` 的新域落点，不往单体硬堆）：

| 切片 | 核心范围 | 前置 | 关键产线约束 |
| :--- | :--- | :--- | :--- |
| **`S2.3-0` Arena 规范前置**（✅ 2026-11-23 验收合入） | 合入 `P-07 §3.3/§3.4`（含 D.2 可写切片传播）+ `P-21 乙`（全局 `ArenaTable` 表项结构）至 `next/04`、`next/00`、`next/08`、`next/10`、`core/00`/`05`，跑全套 `*-sync`，**不放开 `E0109` 门禁** | Wave 0 D1 通过 | 同批校验 `spec_audit` 与语料解析 |
| **`S2.3-1` Arena 静态检查**（2026-11-24 按 [P-35](../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md) 重排，见 [P-35 落地计划](./2026-11-24_p35_landing_plan.md)：[`S2.3-1a`](../../handoff/T-20261123-s2-3-1a-arena-gate-typing.md) ✅ 无品牌门禁、定型、`ArenaStorable`、语句级 `@safe`；~~旧 1b 品牌与 kill 点~~ 已终止；新 [`S2.3-1b`](../../handoff/T-20261124-s2-3-1b-brandless-cleanup.md) ✅ 无品牌清理；[`S2.3-1d`](../../handoff/T-20261124-s2-3-1d-safe-direct-access.md) ✅ `@safe` 直访门控与局部溯源，2026-11-25 合入 `5b5ad7b3`） | 放开无品牌 Arena 族；废除品牌（退役 `E0303`/`E0321`/`E0330`/`E0332`～`E0334`）；`@safe` 放行 `E0329`；`E0322` 局部溯源；`W0204` 退役；`arena(mut)`（`E0323`–`E0325`）；`ArenaStorable`（`E0327`） | `S2.3-0` + Wave 0 编码线 | **需结构设计卡**：1b 按旧 1b 第 0 步的触点清单复核后删除；1d 的 `@safe` 放行与 R4 局部溯源各收口为单一入口 |
| **`D236` 健全性修复**（2026-11-23 用户定插入） | 临时值作实参、被调方经签名契约（`dyn` 方法 / 泛型约束）返回视图时来源丢失（运行期 UAF）；交接单 [`T-20261123-d236-temp-arg-view-origin`](../../handoff/T-20261123-d236-temp-arg-view-origin.md) | `S2.3-1a`（2026-11-24 改：原依赖旧 1b 已终止，提到新 1b 之前） | 第 0 步定位根因并做“被调方形态 × 实参形态 × 去向”正交扫描；一处根本修复，`dyn` / 泛型 / 函数值共用（✅ 2026-11-24 验收合入 `bde07762`） |
| **`D247` + `D248` 健全性修复**（2026-11-25 用户定插入；✅ 2026-11-25 验收，`e433041b`） | trait 默认方法体经 `self` 写 `mut` 去向漏报 `E0203`；关联类型投影返回视图来源丢失（均为运行期 UAF）；顺带修静态调用未覆盖默认方法不复用默认方法体 `FlowImpl` 的保守偏差；交接单 [`T-20261125-d247-d248-trait-flow-origin`](../../handoff/T-20261125-d247-d248-trait-flow-origin.md) | `S2.3-1d` | 第 0 步对 `Self` / 类型形参 / 关联类型投影统一“可能是视图”判定，做正交扫描；两条各自根本修复 |
| **健全性清障批 `B-20261125-s2-wave1b`**（2026-11-25 用户定开） | ① [`T-20261125-assoc-proj-category`](../../handoff/T-20261125-assoc-proj-category.md)：`D256`（Major）+ `D255` + `D254`，抽象关联类型投影的类别与约束判定统一；② [`T-20261125-d258-paired-assoc-binding`](../../handoff/T-20261125-d258-paired-assoc-binding.md)：`D258`（Major），配对蓝图关联类型绑定不一致报 `E0114`；③ [`T-20261125-d242-d245-decl-rules`](../../handoff/T-20261125-d242-d245-decl-rules.md)：`D242` + `D245` ②③ | `D247` + `D248` | 三单串行，均含第 0 步；①② 开跑前须用户确认规范口径（批次 `plan.md` 附 1） |
| ~~**`S2.3-1c` 带品牌参数的用户类型**~~（**2026-11-24 取消**：P-34 已由 P-35 Q1 取代撤回） | — | — | — |
| **`S2.3-2` Arena `jrt` 运行时**（✅ 2a 2026-11-25 `d762e24b`、2b 2026-11-26 `5cef8fef` 验收合入） | 分块 `ArenaTable`（`{gen, readers}`）、`KR` 隐式读者计数、首块活跃 `mut` 根地址小多重集；**P-35 新增**只读侧表 `active_reads` / `active_slice_reads`、默认轨冲突返回 `ArenaError.Borrowed`、`@safe` 直访冲突报 `RUNTIME_BORROW_VIOLATION`、失效报 `ARENA_STALE_ACCESS`、开关优化差分测试（`cx01`～`cx03`）、块释放零钩子解耦（独立一批 [`B-20261125-s2-3-2-arena-jrt`](../../orchestrator/batches/B-20261125-s2-3-2-arena-jrt/plan.md)，2026-11-25 起草两单，用户确认后与 wave1b 并行执行：[`2a` 运行期语义](../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)、[`2b` 检查消除开关与差分测试](../../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)） | `S2.3-1d`、`D247` + `D248` 修复单、`B-20261125-s2-wave1b` | **需结构设计卡**；独立性护栏（`jrt.ts`/`gen.ts` 不 import `verify/`） |
| **`S2.3-3` Arena 矩阵 / Fuzz / 语料收口**（批次 [`B-20261126-s2-3-3-arena-closeout`](../../orchestrator/batches/B-20261126-s2-3-3-arena-closeout/plan.md)，2026-11-26 起草：前置 [`D267` + `D268`](../../handoff/T-20261126-d267-d268-closure-prop-assert.md)，主单 [`T-20261126-s2-3-3-arena-closeout`](../../handoff/T-20261126-s2-3-3-arena-closeout.md) 并入 `D261`；起草时实测 `E0322`～`E0329` 语料已全部真跑） | `E0322`–`E0329` 全转 `run`（`E0321`、`E0330` 已随 P-35 退役）、35 号 `A9-N1`/`A15-N1` 转 `run`、矩阵扩格、绕检反例运行级验证与新种子 Fuzz | `S2.3-2` | `S2.3` 归属 `gated` 跳过清零、`E34` `capability=0` |
| **`P-26` 结构体字段可见性** | 按既有交接单 [`T-20261117-p26-field-visibility.md`](../../handoff/T-20261117-p26-field-visibility.md) 落地 `E0519_FIELD_NOT_VISIBLE` 7 类站点、配对一致性与五维探针 | `S2.3-3`（或 `S2.3-0` 后独立穿插，避免真值源冲突） | 覆盖五维探针（本地/成员导入/模块限定/跨包同名/配对 `.jni`） |
| **`P-29` 元组与可变类型参数包** | 按 `P-29 v2` 拍板落地 `@builtin` `struct Tuple<...T> { pub ...p: T }`、`t.pN`、元组模式、`t.0`/`()` 诊断，同批修复 `D134`/`D153`/`D167`（结构体 `own` 解构）并**退役 `TEMP(T12)`** | Wave 0 D3 拍板 | 完成后全仓在用临时措施清零（`T12` 退役） |

### 4.1 Wave 1 出口门槛

1. `S2.3`（`S2.3-0`～`S2.3-3`）、`P-26`、`P-29` 第一步及期间插入的健全性单、配对比较收口、`G-41` 与尾部加固 B1 / B2a / B2b 均独立验收并合入 `develop`；
2. 提案总表批次 2B′ 对账表中 `P-07` §3.3、§3.4 与 `P-21` 乙改为已落地并验收；
3. `E34` 被接受单元里 capability 跳过 0 次，`S2.3` 归属 `gated` 清零；
4. 在用临时措施清零（`T12` 随 `P-29` 退役）；`regress` 全绿。

**出口实测（2026-11-28，`claude-acceptance`，导出副本 `develop` = `27cc7570`，[核对报告](../../tests/2026-11-28_wave1_exit_check.md)）**：`regress --full --with-cli` 42/42 通过（`E16x` 2563 条 × 6 遍差异 0）、`--catalog` 309/309 一致；`E34` 2647 个单元、接受 700，capability 跳过 0 次，门禁内跳过 31 条全归 `S3.4`；`E23` / `E24` 健全性缺陷 0/0；`T12`、`T14` 均已验收退役，`compiler/src` 与 `compiler/runtime` 中 `TEMP(Txx)` 0 处；Wave 1 各单点名的台账条目均已追加“已验收”，现行台账无开放 🔴 Major。同批改正：2B′ 三行状态、提案总表 §4.1 移出已拍板的 `P-04`、回测清单 `E2` / `E11` 同步为 144 码 / 28 别名 / 26 故障名、`D147` 总览行。门槛全部满足。流程摩擦汇总见报告 §6，待用户定改哪些规则。

---

## 5. Wave 2 蓝图：`S2.4`–`S2.7` 单线程同步 GC + 共用降级层（备忘）

前置：Wave 0 D2（`P-04 v4` 拍板）+ Wave 1 出口通过。

| 切片 | 核心范围 | 关键护栏 |
| :--- | :--- | :--- |
| **`S2.4-0` GC 规范与真值源前置**（2026-11-27 排雷 §9.3） | 纯规范与真值源（不放开 `E0109`）：落实两批排雷（`W2-1`～`W2-11`、`Q1`～`Q6`/`Q10`/`Q11`）与 `P-04` 第 1 步规范落卷，`domains.jni`/`marker.jni`/`next/08` 登记（`E0353`/`E0520`/`W0308`/`GC_CYCLE_LEAK_DETECTED`），`runtime/04` 同步关 `G-42` | 四个 `*-check` 零漂移；`impact_scan` 门禁与 `--allow-vnext` 零意外变化 |
| **`S2.4` 前置编译器清障小单**（`Q8`） | 单立轻量清障单关闭 `D127` + `D232`（泛型函数体实例化复查）+ `D289` + `D291`（结构体字段闭包调用与返回闭包临时析构），与 `S2.4` 解耦 | 四项台账正反例全转 `run` |
| **`S2.4` GC 统一 RC、弱引用与 `gc_policy`** | 放开 `gc T` / `gc(weak) T` / `new gc`（拆出 `verify/gc/` + `runtime/gc_rt.ts`，`Q9`）；落地 `Q1`～`Q6`/`Q10`/`Q11`、`E0208`/`E0213`/`E0215`/`E0353`、关闭 `D297`、`§8.4` 复制元素 `for` 脱糖（`Q7`）；`Tapestry.toml [build]` 与 `gc_policy`（`forbid` 全目标 `E0520`、强环图 $G_S$ 跨界环全档位 `W0308` / 纯 `gc` 环仅 `rc_only` `W0308`）；`jrt` `JnGcHeapDomain` 统一 `rc` 与 `REFCOUNT_OVERFLOW`、C15 弱表、`gc fn`/`gc dyn` | 35 号 `A9-N1`/`A10-N1`/`A16-P1`/`A16-N1` 转 `run` |
| **`S2.5` GC 隐式守卫 `KA` / `KB`** | 经 `gc` 共享路径借用与可空窄化（`M-K3-06`）的 `KA`（保活 `rc`）/`KB`（访问登记）守卫与 `jrt` 动态守卫栈（`W2-2`：**`v0.2` 不做 `E-2`/`E-3` 静态消除**）+ `§8.4` `UniqueMove` 元素 `for` 遍历 `KB` 读登记（`Q7`） | **两条独立撤回变异（`Q9`）**：撤回 `KA` 触发 UAF；撤回 `KB` 漏报 `RUNTIME_BORROW_VIOLATION` |
| **`S2.6` 共用降级层 `backend/lower/` 与独立审计** | **结构设计卡先行**；抽出 `compiler/src/backend/lower/`（`gc_roots` 影子帧全量进槽与安全点死槽置 `NULL`，`W2-4` + `gc_typeinfo` 五类复合根 `trace_fn`/`detach_fn` 描述符）；冻结标准黄金事件流格式；`jrt` 独立真值四项审计（漏根/悬根/漏追踪/漏拆边 = 0） | **常驻导入方向守卫**：`backend/lower/` 禁止 import `verify/` 与 `backend/js/` |
| **`S2.7` 后备追踪、同步域结束与 `rc_only`** | 批次 2C 第 2 步；确定性非移动 mark-sweep 后备追踪器与两遍清扫；同步域结束第 2–7 步续点状态机（`main` 正常/错误返回与故障拆除、`jrt` per-test 域，`W2-1`）；`rc_only` 调试期跳过第 2.2 步、第 5 步精确环检测报 `GC_CYCLE_LEAK_DETECTED`（`--strict-gc-cycles`） | 35 号 `A13-R` 精确锁定 `M5` 8 条（`R2, R3, R5, R6, R7, R9, R10, R11`）故障注入单测全绿（`Q9`） |

### 5.1 Wave 2 出口门槛（2026-12-02 补定，用户同日同意先补门槛再核对）

1. **各单合入**：`S2.4-0`、`S2.4` 前清障单、`S2.4-1`～`S2.4-3`、`S2.5`、`S2.6` 结构设计卡与 `S2.6-1` / `2a` / `2b` / `3`、`S2.7-1` / `S2.7-2`、形式化 `B1` / `B2` / `B3`，以及期间插入的 `D298`、`D301`、`next00` 矩阵同步、`D332` 收口单（[`T-20261202-d332-release-abort`](../../handoff/T-20261202-d332-release-abort.md)）均独立验收并合入 `develop`。
2. **关键护栏复核**（上表“关键护栏”列）：35 号 `A9-N1` / `A10-N1` / `A16-P1` / `A16-N1` 为 `run`；`KA` / `KB` 两条独立撤回变异有用例锁住；`E43` 导入方向守卫常驻；`E18` 中 `B1` / `B2` / `K7` 三组形式化向量回放 0 跳过；35 号 `A13-R` `M5` 8 条有实跑用例并通过。
3. **提案与规范缺口状态**：`P-04` 第 1、2 步（第 2 步随 `S2.7`）在提案卷首与提案总表写为已落地并验收，第 3 步仍挂 `M0.2.3`；`G-42`、`G-43`、`G-44`、`G-48` 在规范缺口台账中已关闭。
4. **临时措施清零**：`T15`～`T18` 均已验收退役；`compiler/src`、`compiler/runtime` 中 `TEMP(Txx)` 0 处。
5. **台账**：Wave 2 各单点名条目已追加“已验收”；现行台账无开放 🔴 Major；各验收报告建议登记的问题均已登记。
6. **形式化滞后清零（硬门槛，[验收 SOP](../../rules/acceptance_sop.md) §7 第 6 条）**：`formal_lags = 0`。
7. **门禁实测**：导出副本 `regress --full --with-cli` 全绿、`--catalog` 一致、`E34` 被接受单元 capability 跳过 0 次；`E23` / `E24` 健全性缺陷 0；新种子 `fuzz` 默认档与 `--gc-audit=stress` 健全性缺陷 0、`auditDefects` 0。
8. **汇总**：`MEMORY.md` §1、`todo.md`（Wave 2 整组移入“已完成”）与本计划波次状态更新；Wave 2 各批次流程摩擦与各验收报告中的非阻塞告知项整理成清单交用户。

**出口实测（2026-12-02，`claude-acceptance`，导出副本 `develop` = `ffd195a7`，[核对报告](../../tests/2026-12-02_wave2_exit_check.md)）**：① 20 单均已独立验收并合入；② 关键护栏全部复核通过（35 号四条 `run`、`KA` / `KB` 撤回变异 M1 / M2 有用例锁住、`E43` 24 个文件 0 违规、`E18` `B1` 20 条 / `B2` 24 条 / `K7` 16 条向量回放 0 跳过、`A13-R` `M5` 8 条实跑通过）；③ `P-04` 第 1、2 步已落地并验收（本次改正提案卷首与总表），`G-42` / `G-43` / `G-44` / `G-48` 均已验收；④ `T15`～`T18` 均已验收退役，`TEMP(Txx)` 0 处；⑤ 点名台账条目均已验收，但现行台账有 5 条开放 🔴 Major（`D335`、`D337`、`D338`、`D339`、`D342`，均为 Wave 2 以外任务登记的基线既有缺陷）——**用户 2026-12-02 批准延期，目标 Wave 3 出口（`S2.8-Z`）前清零**；⑥ `formal_lags=0`；⑦ `regress --full --with-cli` 44/44 通过（`E16x` 2875 条 × 6 遍差异 0），`--catalog` 309/309 一致，`E34` 2959 个单元、接受 838、capability 跳过 0 次，`E23` / `E24` 健全性缺陷 0/0、审计缺陷 0，新种子 `20280034` `fuzz` 默认档与 `--gc-audit=stress` 健全性缺陷 0/0、审计缺陷 0；⑧ 汇总文档已更新。**Wave 2 出口（第 5 条经批准延期）。** 流程摩擦与非阻塞告知项见报告 §9、§10，待用户定改哪些规则。

---

## 6. Wave 3 蓝图与收口：`S2.8` 独立复验与同步卷升格

1. 完成 [`vnext_domain_maturation_plan.md`](../vnext_domain_maturation_plan.md) 要求的 `next/04`/`05`/`07` 跨卷复审，以及 [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) `G-05`（拆分三卷 `✅`/`❌` 示例块为可独立校验块）；
2. 独立验收线在导出副本执行 `regress --full --with-cli`、全量留出探针、多种子 Fuzz 与 GC 四项审计核验，落盘阶段 2 复验报告；
3. 按 [`next_full_implementation_plan.md`](../next_full_implementation_plan.md) §3.3 五条硬判据，将 **`next/07`、`next/05`、`next/04` 正式升格为“现行”**（`next/03` 同步主体闭环），正式解锁 **`M0.2.3` 第一版 C99 原生后端与 `libjenny_rt v1`**。

### 6.1 Wave 3 收口进展（`S2.8-Z`）

- **当前状态**：🔎 **自检通过，待独立验收**（实施单 [`T-20261202-s2-8-z-promotion-closeout`](../../handoff/T-20261202-s2-8-z-promotion-closeout.md)，任务日志 [`T-20261202-s2-8-z-promotion-closeout.md`](../../log/tasks/T-20261202-s2-8-z-promotion-closeout.md)；由独立验收线通过后将本行更新为 `✅ 已验收` 并签发阶段 2 升格复验报告）。
- **前置清零核验**：`S2.8-1`～`S2.8-4`、`D342`、`Builtin-Prep-1`～`3`、`fuzz-gc-fault-ops`、`P-38`（`P38-1`/`P38-2`）及 Wave 3 全部红色 Major 清障单均已验收合入 `develop`；`compiler.md` 开放 🔴 Major = **0**、在用 `Txx` = **0**，`formal_lags` = **0**，`G-36`/`G-46`/`G-49`～`G-52` 均已验收，`G-05` 目标四卷子项已验收并由 `ZERO_DEBT_VOLUMES` 硬门禁锁死五维全 `0`。
- **升格与翻转落地**：`next/08` 已按 `Q7 = A` 与验收报告 §4.2 翻转 14 个编译期诊断码与 5 个运行期故障名（含 `ARENA_STALE_ACCESS`）为 `现行` 并跑 `diag-sync`，`compiler/tests/diagnostics/run_tests.ts` 补齐 14 码 + 5 故障状态锁；`next/07`、`next/05`、`next/04` 卷首与 `docs/design/specs/README.md` §2 均已升格为 **`现行（v0.2 S2.8 升格）`**，`next/03` 维持候选（同步主体闭环、完整升格留 `v0.4`）。全量门禁与三档新种子 fuzz 实测结果详见任务日志。
