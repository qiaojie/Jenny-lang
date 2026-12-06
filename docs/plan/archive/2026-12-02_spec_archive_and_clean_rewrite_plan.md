# `v0.2` 规范底稿与已完成提案归档及正式规范重排誊清方案（四步走）

- **状态**：✅ 路线与裁定已由用户拍板（2026-12-02：`SC-Q1 = A`、`SC-Q2 = A`、`SC-Q3 = B` + 四步重排切流路线）
- **排期窗口**：**紧接 Wave 3 `S2.8-Z` 与 `std` Phase 1.1 `Builtin-Prep-3` 双双合入之后启动**（此时 `v0.2` 同步语言语义与内建底座 100% 冻结），以纯文档并行轨与代码轨的 `Slice C` / `Orch-Std-4` 同步推进，**在 `M0.2.3` C99 原生后端大规模铺开前完成切流收官**
- **目标归档目录**：`docs/design/archive/v0.2-working-specs/`（`specs/` 冻结带演进批注的工作底稿 + `proposals/` 归档 20 份已完成/已撤回提案）

---

## 1. 核心设计：历史链接锁入归档 + 新正式规范自由重排 + 编译器门禁零断航

1. **为什么重排章节而不原位绑死旧节号**：
   现行 `docs/design/specs/` 带着 `core / surface / next` 的历史演进分层（例如 `surface/01` 与 `next/00` 语法控制流重复、`next/` 目录承载的 `00/01/04/05/07/08~10` 实为正式核心语言、`§0 裁定总览` 与推演附录占据节号），且正文夹杂大量删除线与提案/台账补丁注记。重新誊写正式规范时应**彻底摆脱历史目录与旧节号束缚**，建立清晰的正式章节体系。
2. **全仓链接实测分流（90%+ 历史记录 vs <10% 现行活入口）**：
   全仓指向 `docs/design/specs/` 的外部链接按性质天然分为两类：
   - **历史记录目录（约 850+ 处）**：`docs/log/`、`docs/tests/`、`docs/memo/`、`docs/plan/archive/`、已闭环 `docs/handoff/`、历史纸面推演报告 `docs/design/specs/tests/01~39`、`formal/docs/`。这些记录编写时对标的就是旧卷号与旧 `#节号锚点` $\rightarrow$ **在第 1 单归档时一次性全部改写指向 `docs/design/archive/v0.2-working-specs/specs/`**，从此永久有效、不随新规范改版失效；
   - **现行活入口与编译器脚本（约 70 处）**：`AGENTS.md`（1）、`MEMORY.md`（1）、`docs/rules/`（10）、编译器 4 个 `*-sync` + `spec_audit.ts`（6 处路径常量）、`regression_catalog.md`、`35_k0_axiom_examples.md`、`formal/README.md` 及当前活跃 `plan/` 与未完结 `proposal/` $\rightarrow$ **在第 4 单新规范全部审校就绪后，统一指向新正式规范章节**，严守铁律 11（活入口不引用 `archive/`）。
3. **新旧文件错名并存托底，保障 45 项回归全程不断航**：
   在 `docs/design/specs/` 下采用全新正式章节文件名（与旧子目录 `core/`、`surface/`、`next/` 不重名）：第 3 批分单撰写与独立验收新规范期间，旧 `core/surface/next/` 暂留原位托底，编译器 4 个 `*-check` 与 `regress.ts` 每时每刻保持 100% 绿灯；直到第 4 单完成活入口与编译器路径切流后，再 `git rm` 拆除旧 `core/surface/next/`。

---

## 2. 全部 37 份提案（`P-01`～`P-37`）归档清单（`SC-Q2 = A` 已拍板）

### 2.1 本轮迁入 `docs/design/archive/v0.2-working-specs/proposals/`（共 20 份）

1. **全案已验收落地（16 份）**：
   `P-13`（包与模块系统）、`P-14`（内建双路生成）、`P-15`（运算符与 `@operator`）、`P-17`（`const`/常量泛型/`type`/`isize`/类型集）、`P-20`（`handle(own) T` 与弱柄分离）、`P-22`（检查器默认拒绝）、`P-24`（`impl` 目标模式与不相交特化）、`P-25`（显式视图与栈 `dyn` 来源）、`P-26`（结构体字段可见性）、`P-27`（可空切片 `[]? T`）、`P-28`（显式解引用 `*expr`）、`P-31`（内建 Trait/算符显式化与预解析 AST）、`P-32`（约束别名 `type EH = Eq + Hash`）、`P-33`（`NonView`/`Boxable`/`ArenaStorable`）、`P-35`（无品牌 Arena 与 `@safe` 直访）、**`P-37`**（内建底座补缺与切片冻结收口，随 `Builtin-Prep-1～3` 合入完结）。
2. **已撤回或剩余条款已被完全接管（4 份）**：
   - `P-34`（带品牌参数用户类型 —— 已由 `P-35` 撤回）；
   - `P-07`（`@spin` 边界与 `arena []T` 收口 —— §2.3/§3 全落地，剩余 §2.1–2.2 已由 `P-30` 接管）；
   - **`P-03`**（`SC-Q2 = A`：Part A 已落地，Part B 旧 `usize` 容器已被 `P-36` 取代；将仅剩的 `§5 try_reserve` 记入阶段 4 清单后整份归档）；
   - **`P-05`**（`SC-Q2 = A`：§3.1 已合入，字符串方法已被 `P-36`/`P-37` 取代；将仅剩的 Windows `WCStr` 补记入 `P-02` C FFI 提案承接范围后整份归档）。

### 2.2 保留在活跃 `docs/design/specs/proposal/` 的提案（共 17 份）

- **跨阶段分步推进中（6 份）**：`P-01`（§4 待 `S4.0`）、`P-04`（第 3 步 C99 裁剪待 `M0.2.3`）、`P-21`（丙跨线程 `Send` 待 `S3.x`）、`P-23`（第 3/5 步 `yield`/`iter fn` 开放范围）、`P-29`（第 2 步参数包随 `@spin`）、`P-36`（`std` 四层架构随 Phase 1 落地）；
- **已拍板待排期落地（2 份）**：`P-18`（底层整数枚举 `v3`）、`P-30`（`@spin` 与 `const fn` `v2`）；
- **待评审的未来阶段提案（9 份）**：`P-02`、`P-06`、`P-08`、`P-09`、`P-10`、`P-11`、`P-12`、`P-16`、`P-19`。

---

## 3. 四步执行流水线与任务拆单

```mermaid
flowchart LR
  Gate["前置汇合门禁\nS2.8-Z + Builtin-Prep-3 合入"] --> S1["第 1 单: T-20261202-spec-archive-v02\n(守卫升级 + 备份底稿 + 20 提案归档 + 850+ 历史链接改指归档)"]
  S1 --> S2["第 2 单: Spec-Clean-0\n(正式规范新章节大纲 + 旧→新条款映射总表)"]
  S2 --> S3["第 3 批: Spec-Clean-1 ~ 3\n(按新大纲分批誊写净版 + 1:1 防漏条独立验收)"]
  S3 --> S4["第 4 单: Spec-Clean-Cutover\n(编译器 6 处脚本与 ~70 处活入口切流 + git rm 旧目录)"]
```

| 阶段 | 任务单 | 执行方式 | 核心交付与验收护栏 |
| :---: | :--- | :---: | :--- |
| **第 1 单** | **[`T-20261202-spec-archive-v02`](../../handoff/T-20261202-spec-archive-v02.md)** ✅ `f0082f3d` | 手动单 | ① 落地 `SC-Q1=A` 升级 `pre-commit` / `preflight.ts` / `docs_links.ts`（对 `archive/` 已入库文件永久禁改删，允许 `docs(archive)` 新增子目录与 `--into-archive` 改链）；② 原样复制 `docs/design/specs/` 至 `archive/v0.2-working-specs/specs/`；③ 剥离 `P-03`/`P-05` 小尾巴并将 **20 份已完成提案**迁入 `proposals/`；④ **批量将全仓历史记录目录（`log`/`tests`/`memo`/`plan/archive`/已闭环 `handoff`/推演报告 `01`～`39`/`formal/docs`）的规范链接全部修复到 `archive/v0.2-working-specs/specs/`** |
| **第 2 单** | **[`T-20261205-spec-clean-0-outline`](../../handoff/T-20261205-spec-clean-0-outline.md)** ✅ `9133f4bb` | 手动纯文档 | 设计摆脱 `core/surface/next` 三分法的正式语言参考章节体系（实测覆盖全部 20 份源卷 + 总索引，确立 `reference/` 17 章 `R01`–`R17` + `candidate/` 2 卷 `C01`–`C02`），产出 [`spec_clean_outline_and_mapping.md`](./spec_clean_outline_and_mapping.md)（187 顶层节 + 44 展开子节 100% 映射表、写作体例卡与拆单方案），`SC0-Q1`～`SC0-Q7` 已全选 A 拍板 |
| **第 3 批** | **[`B-20261205-spec-clean-rewrite`](../../orchestrator/batches/B-20261205-spec-clean-rewrite/plan.md)（`Spec-Clean-4 → 2 → 1 → 3`）** ✅ `9b703eb2` | 自动编排 | 按 `SC0-Q4 = A` 分 4 单完成全部 17 章正式语言参考（`reference/01`～`17`，16 章零债全绿 + `R17` 标记外零债）与 2 卷远期候选（`candidate/01`～`02`）净版誊写，拆清正式章剩余 3 处 `G-05` 混写块、修正 `G-55`，全 4 单独立验收合入 |
| **第 4 单** | **[`T-20261205-spec-clean-cutover`](../../handoff/T-20261205-spec-clean-cutover.md)**（`Spec-Clean-Cutover`）🔎 自检通过，待独立验收 | 编排单 | 落地已拍板选 A 的 `G-56`–`G-58` 修订，切流四大真值源脚本、`library/builtin/*.jni` `spec` 元数据（`SC0-Q7=A`，清零 `R17` 805 处旧引用）、`spec_audit.ts`（全部 17 份正式章 `R01`–`R17` 纳入 `ZERO_DEBT_VOLUMES` + D1 新旧双检）、阻断单测与形式化向量元数据，重写 `docs/design/specs/README.md` 并全仓按 `SC0-Q6=A` 分流改写外部旧链接，随后 `git rm` 移除旧 `core/`、`surface/`、`next/` 并推进关闭 `G-05`、`G-55`–`G-58` |

---

## 4. 为什么排在“`S2.8-Z` + `Builtin-Prep-3` 之后、`M0.2.3` C99 铺开之前”最合适

1. **不能更早（等 `v0.2` 语言规则最后两块拼图落定）**：
   当前正在推进的 `S2.8`（清理 37 处陈旧条文与 `G-49`～`G-52`）和 `Builtin-Prep-1～3`（落地 `P-37` UTF-8 字节真值、`elemFrozen` 与新增内建表）都会直接修改多卷现行规范。等这两条线合入后再拍归档快照，既能保证 `archive/v0.2-working-specs/` 冻结的是 **`v0.2` 100% 完整无错的终版工作底稿**（连 `P-37` 也能一起归档），又完全避免新规范誊写期间追赶上游变更。
2. **与代码主线 100% 零冲突并行（不占关键路径一分钟）**：
   `S2.8-Z` + `Builtin-Prep-3` 合入后，代码主线进入 **`Slice C`（内部类型推导器重构，零规范改动）** 与 **`Orch-Std-4` / `std Wave 1A`（只写 `library/std/`，零规范改动）**。此时本专项第 1～3 步纯在 `docs/` 下推进，与代码轨零文件重叠，可双轨并行满载推进。
3. **赶在三大下游消费端之前交付最大复利**：
   - **赋能 `M0.2.3` C99 原生后端与 `libjenny_rt v1`**：让实现 C99 代码生成与运行时库的 Agent 直接查阅干净无删除线干扰的正式规范，消除新旧方案混排引发的误读；
   - **赋能 AI 训练与 `jenny describe`**：直接提供高信噪比、无废弃语法幻觉源的权威语言知识底座；
   - **解锁 `v0.2` 对外 `public/` 英文开源发布**：净版正式规范就位后，同步 `public/docs/design/` 时可直接 1:1 翻译为高质量英文 Language Reference，省去二次清洗成本。

---

## 5. 用户拍板记录（2026-12-02）

- **`SC-Q1` = A**：升级 `pre-commit` / `preflight.ts` / `docs_links.ts`，对 `docs/design/archive/` 已入库文件永久禁改删，仅对 `docs(archive)` 放行新增归档子目录与 `--into-archive` 改链，同步补注 `AGENTS.md` 铁律 11。
- **`SC-Q2` = A**：剥离 `P-03`（`try_reserve` 入阶段 4 清单）与 `P-05`（`WCStr` 入 `P-02` 备忘）两条小尾巴，连同其余 18 份完结/撤回提案共 **20 份**一并归档至 `archive/v0.2-working-specs/proposals/`。
- **`SC-Q3` = B + 四步重排路线**：涵盖现行 15 卷 + `next/03` 同步单线程 GC 主体，采用“先备份归档并把历史文档链接全部改指归档 → 定正式章节大纲 → 分批誊写净版 → 活入口与脚本切流并删旧目录”四步路线。

### 5.1 2026-12-05 补充拍板（`Spec-Clean-0` §6 `SC0-Q1`～`SC0-Q7` 全按推荐选 A）

- 详表见 [`spec_clean_outline_and_mapping.md`](./spec_clean_outline_and_mapping.md) §6–§7：`reference/`（17 正式章 `R01`–`R17`）+ `candidate/`（2 候选卷 `C01`–`C02`）；`next/02` 现行 `Send`/`Sync`/`E0704`/`ThreadLocal` `E0713` 迁入 `R06 §6`；`next/03` 异步帧移入 `C01 §1.6`、历史路线附录剥离；第 3 批按四大篇拆 **4 单**（`Spec-Clean-1`～`4`）；第 3 批清零正式章剩余 `G-05` 混写块并于第 4 单将全部 17 正式章纳入 `ZERO_DEBT_VOLUMES`；B 类 324 处遗留链接按目录性质精细分流；第 4 单同步刷新 `*-sync` 头注释与 `library/builtin/*.jni` `spec` 元数据。
