# T-20261123-s2-3-1a-arena-gate-typing：S2.3-1a 放开无品牌 Arena 门禁，补全定型、`ArenaStorable` 与语句级 `@safe`

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排（批次 `B-20261122-s2-wave1` 第 2 单，依赖第 1 单 `T-20261122-s2-3-0-arena-spec`，已合入 `develop` `51625ff8`）
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) §4 Wave 1 `S2.3-1` 的前半；后半是 [`T-20261123-s2-3-1b-arena-brand-rules`](./T-20261123-s2-3-1b-arena-brand-rules.md)
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261123-s2-3-1a-arena-gate-typing`
- **工作位置：** 编排模式独立 worktree（不碰主工作区）
- **规范变更级别：** A（P-33 §9 落地：规范卷、真值源、生成物、编译器、语料同批切换，[spec_change_sop](../rules/spec_change_sop.md) §3 第 3～5 步）；其余为按现行规范补编译器检查
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）

## 为什么拆成 1a / 1b

收官计划原写一单 `S2.3-1`。起草时清点：放开 5 种无品牌类型头和 `new arena`、补定型，`ArenaStorable` 落地（P-33 §9），9 个错误码（`E0321`～`E0325`、`E0327`～`E0329`、`E0331`）加 3 个警告（`W0204`、`W0306`、`W0307`），语句级 `@safe`，品牌铸造与 kill 点溯源。S2.3-0 只改规范就用了 47 分钟，这些放在一单里明显超量。按 `S2.2-1`（门禁与定型）/ `S2.2-2`（规则）的先例，并按[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 2“品牌单独收口”，沿**品牌**这条线切开：

- **1a（本单）：** 无品牌 Arena 族的门禁、定型和不依赖品牌溯源的规则，`ArenaStorable`，语句级 `@safe`。
- **1b：** 品牌（`BumpArena<'a>`、`arena('a) …`）、kill 点实例化溯源、直接访问证明（`E0329` 放宽）、`E0321` / `E0322` / `E0330`。

## 必读

- [next/04](../design/archive/v0.2-working-specs/specs/next/04_arena.md) §1.3、§4.1、§4.2、§4.7、§6.1～§6.6（S2.3-0 合入后的现行文字）；next/00 §1.7.1 与附录 A `AnnotatedStmt`；next/01 §1.1、§1.2、§4.1 第 4 条、§4.3；[next/08](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0323`～`E0325`、`E0327`、`E0328`、`E0329`、`E0331`、`E0515`、`W0204`、`W0306`、`W0307`；next/09 `@safe`；next/10 与 [`library/builtin/arena.jni`](../../library/builtin/arena.jni)
- [P-33 §9](../design/archive/v0.2-working-specs/proposals/owned_and_boxable_marker_traits_proposal.md#9-增补arenastorable-标记特征v22026-11-23-已拍板待随-s23-1-落地)（§9.2～§9.7 全文）与附录 I（A1～A5 拍板）
- [P-07](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) §3.3.2～§3.3.5、§3.4（含 §3.4.3 白名单、§3.4.4 `W0307`）
- S2.3-0 验收报告：[首轮](../tests/2026-11-23_s2_3_0_arena_spec_acceptance.md)、[返工复核](../tests/2026-11-23_s2_3_0_arena_spec_acceptance_rework.md) §6（补充要求）
- 先例：[`T-20261112-s2-2-1-gate-typing`](./T-20261112-s2-2-1-gate-typing.md) 与其[验收报告](../tests/2026-11-12_s2_2_1_acceptance.md)
- 规则：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 2、坑 5 与 §5.1 五维探针模板

---

## 用户已定

- P-33 §9 `ArenaStorable`：2026-11-23 用户“全部按推荐”，A1～A5 均取 A（附录 I.2）。A5 写明随 `S2.3-1` 同批切换；本单是 `S2.3-1` 的前半，`ArenaStorable` 全部在本单落地，不留到 1b。
- P-07 §3.3、§3.4 与 P-21 乙：已拍板，S2.3-0 已合入规范卷。

## 范围

### 本单放开门禁的构造

`arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T`（均**无品牌**）；`new arena(a) T { … }`（`a` 是无品牌 `BumpArena`）；无品牌 `BumpArena` 类型与 `arena.jni` 中不涉及品牌的方法（`new`、`alloc_str`、`alloc_slice`、`alloc_slice_fill`、`alloc_slice_mut`、`empty_slice`、`get`、`get_opt`、`get_mut`、`set`、`at` 等，以第 0 步对 `arena.jni` 的逐条清点为准）；语句级 `@safe`（`AnnotatedStmt`）。

### 本单仍关着门禁的构造（1b 放开）

品牌实参 `'a` 所在的一切写法：`BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) T`、`arena('a) str`、`arena('a) []T`、`arena(mut, 'a) []T`、`arena('a)? …`，以及 `narrow_to()`。文法里品牌实参已经单独标为 deferred（`ebnf_sync.ts` 中 `TypeArg` 的“Brand 实参 deferred”），第 0 步核实能否只放开无品牌形态；**放不开就停下问**（见“需要停下来问”）。

### 本单实现的规则

| 规则 | 码 | 依据 |
| :--- | :--- | :--- |
| `ArenaStorable` 自动标记特征：`marker.jni` 声明、`predicates.ts` 判定改造（删 `FROZEN_STORABLE`、`paramAnswer` 答“否”）、`bounds.ts` / `type_utils.ts` / `check.ts` 约束落点、`arena []T` 只查元素、`arena.jni` 泛型方法加 `<T: ArenaStorable>`、用户超 trait 白名单加入、去重与优先级、泛型别名展开报码 | `E0327`（具体类型）、`E0515`（泛型）、`E0513`、`E0343`、`E0304` / `E0305` 优先 | P-33 §9.2～§9.7 全部 |
| `arena(mut) str` 禁止 | `E0323` | next/04 §4.2、§6.5 |
| 经只读 `arena T` / `arena []T` 写入、调 `mut self`、当可写版使用；`arena(mut) T → arena T` 隐式降级允许、反向拒绝 | `E0324` | next/04 §4.2 |
| 从平凡 arena 对象取视图（内联数组切片、`for` 元素借用）；整段可写切片 `arena(mut) []T` 及 `Origin = {m}` 派生位置以 `mut` 交出 | `E0325` | next/04 §4.2 第 5 类、§6.6 |
| `get()` / `get_mut()` 产出的局部借用绑定是自己的来源根（`Origin = {b}`，局部令牌），派生视图经返回或 `mut` 去向逃出所在函数 | `E0328` | next/04 §4.1、§4.2；core/03 §3.3、§3.3a |
| 无品牌 `arena? T` / `arena? []T` / `arena(mut)? []T` 冗余（源码写出） | `E0331` | next/04 §4.1 |
| 同一函数内派生借用存活时对域所有者重绑定 / `drop` / 覆写 | `E0202` | next/04 §4.2“词法可判者编译期拒绝” |
| 胖指针 `==` 比身份；无品牌 C15 规范化 `Eq`、禁 `Hash`；与值类型混写 | `E0345` | next/04 §4.2“相等 / 哈希总原则”；next/01 §1.2 |
| 切片下标路径永不窄化；经 `arena` 胖指针字段路径不窄化 | `E0345` / `E0329` | next/04 §4.2“可空窄化三类对齐” |
| 无品牌指针逃逸（`return`、存入更长寿位置、被会逃逸的闭包捕获）告警，可由 `@safe` 消除 | `W0204` | next/04 §4.7 |
| `arena(mut) []T` 窄化为只读，或借出只读 `[]T` 视图 | `W0306` | next/04 §6.6 |
| 语句级 `@safe` 放开；`@safe` 覆盖范围内没有可消除警告 | `W0307` | P-07 §3.4.4；next/09 |
| **直接访问失败关闭（临时）：** 本单不做 kill 点溯源，证明不了“域存活”，所以无品牌 `arena` 值的字段读写、方法调用、当 `str` 用，一律报 `E0329`，提示改写 `get()?` / `get_opt()` | `E0329` | next/04 §4.1“直接访问”；本条按 SOP §4.1 登记为临时措施，退役时点 1b |

### 本单不做（1b 或之后）

- 品牌：`E0321`（虚假品牌）、`E0303` 的新位置、`E0330`（`narrow_to`）、品牌收窄与展宽、`gc` 路径上的品牌展宽（next/04 §4.5，`gc` 本身到 `S2.4` 才开）、泛型实参携带品牌、`typeid` / `sizeof` 含品牌（`E0340`）、品牌指针跨模块别名与配对 `.jni`：**1b**。
- kill 点实例化溯源、直接访问证明（放宽本单的 `E0329` 失败关闭）：**1b**。
- `E0322`（返回或外存局部 `BumpArena` 的产物）：判定要靠指针的域溯源，与 kill 点同一模块，放在 **1b**。本单期间这类写法只报 `W0204`。无品牌指针每次访问都经 `get()` 校验，所以不会出现悬空访问；但 core/00 A15 要求编译期可判的必然失效写法一律拒绝，本单期间这条做不到。在任务日志“已知未实现”一节写明，`E0322` 语料保持 `gap`（归属 1b）。
- `jrt` 运行时（`KR`、活跃 `mut` 集合、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`、`ArenaError` 运行期行为）：**`S2.3-2`**。正例一律 `exec: skip`。
- `D127` 的其余部分（`TreeOnly`、`DomainBound`、`E0213`、`typeid<T>`、外层 `T?`）、`D232`（泛型 `T?` 代入后成 `arena? U` 的实例化点漏报）、`D236`、`D241` / `D166`。
- 不改编排器与钩子脚本。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在任务日志 `docs/log/tasks/T-20261123-s2-3-1a-arena-gate-typing.md` 交以下内容：

1. **台账扫描（坑 5）：** 用 `arena`、`Arena`、`BumpArena`、`品牌`、`brand`、`ArenaStorable`、`@safe`、`E032`、`W0204`、`W0306`、`W0307` 检索 [`docs/ledger/compiler.md`](../ledger/compiler.md) 与 [`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 的开放条目，逐条标“本单处理 / 1b / `S2.3-2` / 不相关”，并写理由。
2. **触点清单：** 用 grep 列出放开构造会经过的全部触点：门禁规则、名字解析、`typeOf` / 定型、`compat`、`walkTypes` / `bounds`、`predicates`、`ownership_checker` 的 `Origin` 与借用绑定、`effect_inferencer`、`skip_audit`（`GATED_CTOR_OWNER` 中 `arena` 与 `BumpArena` 归 `S2.3`）、`backend/js/gen.ts`、`ty_coverage`，以及 `arena.jni` 每个方法的签名在定型中的消费点。逐处写“改 / 不改 / 只放无品牌”。
3. **落点与拆分决定（坑 1）：** `ownership_checker.ts` 现 3,889 行，`gen.ts` 3,964 行。说明本单的 Arena 规则（`E0323`～`E0325`、`E0328`、`W0204`、`W0306`、`W0307`）放在哪里。建议新建 `verify/arena/`（或同等的单一模块）承载 Arena 专属判定，现有文件只留调用点；若必须先从 `ownership_checker.ts` 等价拆出某一职责，按 [`decl_check_split_design.md`](../plan/archive/decl_check_split_design.md) 的零漂移范式做，拆分提交单独成刀，并配 `zero_diff` 校验。**不要**把品牌或 kill 点的状态预先放进来（1b 的结构设计卡统一定）。
4. **`@safe` 消警的单一入口：** `W0201`（既有）、`W0204`、`W0306` 都可被 `@safe` 消除，`W0307` 要知道“覆盖范围内是否真的消除过警告”。说明消警与 `W0307` 的判定放在哪一处，函数级、语句级共用同一套，不各写一份。
5. **失败关闭清单：** 列出放开门禁后、1b 之前，检查器会接受而规范要拒绝的写法。每条写明本单怎么失败关闭（报哪个码、在哪里报），并登记为临时措施（退役时点 1b）。至少覆盖：直接访问（`E0329`）、`E0322` 情形（只记录，见“本单不做”）。凡是会导致悬空访问或越权写入的情形，**一律失败关闭，不许放行**。
6. **先红用例：** 按下面“语料与探针”列出的用例，在放开前（`--allow-vnext`）实测并记录现状，标出哪些是红的（漏报 / 误报）。
7. **```json impact-predict``` 清单：** 预期的语料变化（`gap` → `run` 的条目、期望码改变的条目，如 `E0112-N16`～`N18` 去掉 `E0109`），以及 `predicates` 单测两处翻转。全仓 `.jn` / `.jni`（含 `docs/tests/` 与提案探针目录）里凡是写了无品牌 Arena 写法的文件，放开后诊断都会变化，要逐个列出。
8. **规模评估：** 若第 2～5 项显示本单仍超出一单的承载量，提出再拆的方案（例如把 `ArenaStorable` 单独提前），用 `NEED_HUMAN` 请用户定，不自行拆单。

### 编码实现（`IMPLEMENTING`）

顺序：**先红 → 真值源与规范卷（P-33 §9）→ 放开门禁与定型 → 规则 → 语料与回测清单**。

1. **先红：** 第 0 步第 6 项的反例先作为语料落盘，并在任务日志记下红的状态。
2. **P-33 §9 规范与真值源同批切换：** 按 §9.7 的触点表逐项落地，范围包括 `marker.jni`、`arena.jni` 泛型方法签名、`USER_ALLOWED_SUPERTRAIT_MARKERS` 与 `E0105` 提示，以及规范卷 next/00 §1.7.1、next/01 §1.1 / §1.1.1 / §1.2 / §4.1 第 4 条 / §4.3、next/04 §6.2 末段、next/08 `E0327` / `E0343`（标记特征由 7 项变为 8 项）/ `E0513` / `E0515`、next/10，最后跑 `builtin-sync`、`diag-sync`，四个 `*-check` 全通过。每处改写注明“P-33 §9，2026-11-23 拍板，S2.3-1a 落地”。
3. **放开门禁与定型：** 放开的每个构造都要有完整类型，推不出就报 `E0348`，不许落进 `gated` / `capability` 放行；`compat` 对 `arena` 族的放行写成肯定式（未命中即 `E0345`）；`skip_audit` 中归属 `S2.3` 的无品牌跳过点改成真实判定，品牌相关的保留到 1b。语句级 `@safe` 的 `AnnotatedStmt` 门禁放开，白名单（S2.3-0 已实现）保持不变。
4. **规则：** 按“本单实现的规则”表逐条实现。每条按 SOP §5 G2 至少一格反例，撤回后变红；`k` 个独立判定分支各至少一格。
5. **`E0112` 语料拆分（S2.3-0 返工复核 §6 的补充要求）：** `E0112-N16`～`N18` 拆成一种写法一个文件，期望从 `E0109, E0112` 改为 `E0112`，让白名单外的每一种语句（非块尾 `if`、`match`、`guard`、`while`、`for`、`raise`、`break`、`continue`、`yield`）都被单独锁住。复做 S2.3-0 验收的 M7（把 `raise`、`break` 误加进白名单）必须变红。
6. **语料与回测：** 见下节；登记回测清单，`--catalog` 一致。
7. **台账：** `D127` 状态列末尾追加“→ `ArenaStorable` 移出两阶段名单（P-33 §9，`T-20261123-s2-3-1a-arena-gate-typing`），范围再缩小”；第 0 步扫描中标为“本单处理”的条目按处理结果追加。只许追加。
8. **提案状态：** P-33 卷首状态行与提案总表 P-33 一行，§9 部分追加“已落地（`S2.3-1a`），待独立验收”。

### 语料与探针

- **P-33 §9.6 的 13 行正反例**全部落为语料（正例 `exec: skip`，第 2 行的 `jrt` 真执行断言留 `S2.3-2`，在语料头注明）。
- **现有 `gap` 语料：** `E0323`、`E0324`、`E0325`、`E0327`、`E0328`、`E0331`、`W0204`、`W0306`、`W0307` 中不含品牌的条目转 `run`；含品牌或依赖 kill 点的条目保持 `gap`，归属改为 1b 的任务 ID。逐条在日志列出处理结果。
- **五维探针（防坑指南 §5.1）：** 至少对 `ArenaStorable` 缺约束（`E0515`）和 `E0324` 两条规则，分别做本地、成员导入、模块限定、跨包同名、配对 `.jni` 五种写法。
- **成对同构探针：** 同一规则在类型别名、括号分组、字段路径、闭包捕获下的写法至少各一对。
- **`predicates` 单测：** `Vec<i64>` 的 `arenaStorable` 预期翻转为“否”；无约束 `T` 的预期改为 `"no"`。

## 需要停下来问（`NEED_HUMAN`）

- 门禁只能整体放开 `arena`，做不到“只放无品牌、品牌仍报 `E0109`”；
- 某条规则在 next/04 / P-33 §9 / P-07 §3.3 中找不到依据，或几处之间矛盾；
- `arena.jni` 的方法签名与 next/04 / next/10 不一致，且规范没写以哪边为准；
- 第 0 步第 8 项认为需要再拆；
- 放开后语料或 35 号推演出现成片的新接受或新拒绝；`impact_scan` 出现预测之外的变化；
- 同一根因类修一处破一处（AGENTS.md 铁律 5）。

## 完成标准

1. 第 0 步先红的反例在放开前全红，放开后全按规范报码；成对的正例接受。
2. 四个 `*-check` 通过。
3. 门禁（实施 SOP §5 分档）：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261123-s2-3-1a-arena-gate-typing --base origin/develop` 退出码 `0`；`node compiler/tools/docs_audit.ts` 失效链接 0。
4. 准出指标：`E34` 被接受单元 `capability` 0；`E36` 写入冲突 0；`skip_gate --census` 与起点对照（`gated` 中归属 `S2.3` 的**无品牌**跳过点清零，其余不上升，逐项说明）；新种子 `fuzz.ts --n 3000` 不崩（`fuzz` 算子至少能生成无品牌 `arena` 写法；做不到就在日志写明，留 `S2.3-3`）。
5. 每个根因至少一刀撤回变异，门禁变红；修法性质逐项标“根本 / 补丁 / 临时措施”，临时措施登记退役时点；`patch_census` 对起点的增减逐项说明。
6. 文档闭环：任务日志写全（含“## 流程摩擦”和“## 已知未实现”两节）；本交接单文末追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261123-s2-3-1a-arena-gate-typing`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261123-s2-3-1a-arena-gate-typing` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-23）

实施时一并做，不再折返重写第 0 步：

- E0109-N17 优先改测一个仍处于 deferred 的构造（例如 ChannelError 或 gc 头），不要直接删除。确实要退役的话，同批更新 regression_catalog 与 --catalog，并在任务日志写明 E0109 覆盖面有没有缩小。
- library/builtin/domains.jni 里 ArenaError 的 stage 要不要从 vnext 改成 mvp，编码时二选一并写进任务日志，不要留成“若改则……”的两可状态。改的话要跑 builtin-sync 和四个 *-check，并把该文件列进 impact_scan 的 contentDiffers。
- skip_gate 起点实测里 gated/S2.3 本来就是 0（起点 37 条 = 36 条 S3.4 + 1 条 E0221），所以准出时 gated/S2.3 = 0 不能算作已清零的证据。验收依据要换成两条：一是 §2.1a 那 5 处跳过点各自的反例在放开后真实报码；二是对 Arena 语料单独统计，确认放开后没有新出现 gated/S2.3 或 capability 记录，两个数字都写进日志。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施 Agent：** `agy-code`
- **工作分支：** `orch/T-20261123-s2-3-1a-arena-gate-typing`
- **任务日志：** [`T-20261123-s2-3-1a-arena-gate-typing.md`](../log/tasks/T-20261123-s2-3-1a-arena-gate-typing.md)

### 主要产出与提交
1. **`4b08a6a4`（第 1 刀，`W0201` 零漂移迁移）：** 新建 `compiler/src/verify/safe_attr.ts` 单一消警入口，全仓 `4,067` 个 `.jn`/`.jni` 文件实测 `54 == 54` 逐条 `file:line:col` 零漂移。
2. **`ce4856c2`（第 2 刀，P-33 §9 规范与真值源同批切换）：** 同步更新 `next/00`、`01`、`04`、`08`、`09`、`10` 与 `library/builtin/{marker,arena,domains}.jni`（`domains.jni` 中 `ArenaError` 定案切为 `现行`/`stage = "mvp"` 并补 `impl Clone`），更新 `builtin_sync.ts` 与 `ebnf_sync.ts`，生成全部四类真值源产物。
3. **`c82a882b`（第 3+4 刀，编译器放开与规则实现）：** 放开无品牌 `arena`、`new arena(a)`、`BumpArena`、`ArenaError`、`AnnotatedStmt` 门禁（品牌写法继续由 `TypeRef(brand !== null)` / `TypeBrand` 报 `E0109`）；新建 `compiler/src/verify/arena/`（`748` 行，消费 `BASE_BUILTIN_INDEX` 零平行表）与完整 `safe_attr.ts`（`238` 行）；实现 `ArenaStorable`、肯定式 `compat`/`E0216`、5 处无品牌 `gated` 跳过点清零、`E0323`/`E0324`/`E0325`/`E0327`/`E0328`/`E0329`（`TEMP(T13)`）/`E0331`/`E0202`/`W0204`/`W0306`/`W0307`。
4. **`f6c5bd27`（第 5 刀，语料、单测、台账与提案状态）：** 更新 6 组单测与 `35_k0_axiom_examples.md`，拆分 `E0112-N15..N23` 一种写法一文件，保留 `E0109-N17` 改测品牌门禁，转 `run` 非品牌既有 `gap` 语料并新增 38 条 `run` 语料（覆盖 P-33 §9.6 全 13 行、五维探针、FC-1、§2.1a 5 处跳过点反例与成对同构探针）；只追加更新 `docs/ledger/compiler.md`（`D126`、`D127`、新增 `T13`）；同步 P-33 卷首与 `proposal/README.md` 状态为自检通过待独立验收。
5. **`90c4f70c`（第 6 刀，用户同名遮蔽修复）：** 修复 `member_access.ts:347` 使同模块用户 `struct BumpArena` 优先于 `BUILTIN_HOSTS`，恢复 `h05_arena_names_five_dims/acme/mod.jn` 为 `0` 诊断。

### 实测验证摘要
- **`cd compiler && node tools/regress.ts`：** **40 / 40 ✅ PASS**（`--catalog` `309/309` 一致，`npm run typecheck` `0` 错误，四大 `*-check` 全过，`E16` spec_corpus `1886` 项 `run 1842/1842`，`E34` 被接受单元 `capability = 0`，`E36` 冲突 `0`，`E37` `14/14`，`E40` 绕过 `0`）。
- **Arena `skip_gate` 双轨核对：** §2.1a 全部 5 处跳过点反例 5/5 真实报码；52 个 Arena `run` 语料 `gated/S2.3 = 0`、总 `gated = 0`、被接受单元 `capability = 0`。
- **Fuzz（`fuzz.ts --n 3000`，实跑种子 `1784`）：** `2,365` 变体 / `391,533` 步 `ref_exec`，`0` 内存缺陷、`0` 类型缺陷。
- **`patch_census`：** `S=51(+0) F=22(+0) T=6(+0) R=270(+0) W=105(+2) K=35(-1) G=9(+0)`。
- **撤回变异：** 导出副本上验证 `M1`～`M9`（共 10 项，含 `M7a`/`M7b`）10/10 变红击杀。
- **`docs_audit.ts`：** `135` 篇文档 `0` 处失效链接。

### 交接给后续单
- **交 `T-20261123-s2-3-1b-arena-brand-rules`（1b）：** 品牌体系（`BumpArena<'a>`、`arena('a) …`、`narrow_to()`、`E0321`/`E0303`/`E0330`/`E0332`/`E0333`/`E0334`/`E0340`）、kill 点实例化溯源与直接访问证明（退役 `T13`）、`E0322`（释放 `E0322-N1.jn` `mode: known` 与 `E0322-P1.jn` `gap`）以及 `E0329-P1`/`E0331-P1`/`W0204-P1` 品牌正例。
- **交 `S2.3-2`：** `jrt` Arena 运行时（`KR`、活跃 `mut` 集合、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`、`ArenaError` 运行期行为）与正例语料去 `exec: skip`（含 P-33 §9.6 第 2 行执行断言）。
- **交 `S2.3-3`：** 为 `fuzz.ts` 补齐无品牌/有品牌 Arena 生成算子。

## 验收结论

- **结论：** 不通过（待用户裁定）
- **验收线：** `claude-acceptance`（2026-11-23），验收对象 `5bdee34f`，报告 [`2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md`](../tests/2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md)，探针 [`2026-11-23_s2_3_1a_arena_gate_typing_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/)
- **门禁（主控实测）：** `regress --full` 40/40、`--catalog` 一致、`impact_scan` 预测外 0 处、新种子 `20280012` fuzz 0/0。
- **挂红原因（健全性红线，`soundness_defects = 3`）：**
  1. **F1（本单引入）：** 用结构模式解构无品牌 arena 指针（`if n is Node { kind: k }`、`match n { Node { kind: k } -> … }`，`n` 为 `null` 也一样）0 错误接受，绕过 `get()` 校验直接读字段；FC-1 失败关闭漏了这条路径（next/04 §4.1 → `E0329` / `E0216`）。
  2. **F2（本单引入）：** 域所有者是宿主字段 `h.a` 时，派生借用存活期间 `h.a = …`、`drop h`、`h = …` 不报 `E0202`（next/04 §4.2）。
  3. **`D242`（既有，已登记）：** 结构模式类型头与被测类型不相容（`i64`、`handle Node`）时不报错，`jrt` 拒绝执行。
- **其他须修：** F3 无品牌 `p.narrow_to(a)?` 让 `check` 抛 `TyCoverageError` 内部异常；F4 `E0202-N72`、`E0329-N2`、`E0324-N3` 多分支合在一个文件，撤回 drop 分支 / `for` 分支后门禁仍绿；F5 `test` 块里的语句级 `@safe` 不参与消警与 `W0307`；F6 `new arena` 同语句重复报 `E0327`；F7 重复 `E0345` 与 `showType` 丢 `(mut)`。
- **通过项：** `ArenaStorable` 五维与同名异源、`E0324` / `E0515` 五维（含跨包配对 `.jni`）、`E0323` / `E0325` / `E0327` / `E0328` / `E0331` / `W0204` / `W0306` / `W0307`、品牌形态仍报 `E0109`、FC-1 已列 6 类直接访问的 16 种变体，均按规范报码；台账只追加合规。
- **建议：** 用户裁定后退回同分支做 1 轮小返工，返工清单见报告 §8。本轮不追加台账与提案的“已验收”标记。

---

## 完成情况汇总（返工第 1 轮）

- **状态：** 🔎 自检通过，待独立验收
- **实施 Agent：** `agy-code`
- **返工提交：** `8d7320c1`（相对独立验收对象 `5bdee34f`）
- **任务日志：** [`T-20261123-s2-3-1a-arena-gate-typing.md`](../log/tasks/T-20261123-s2-3-1a-arena-gate-typing.md) §12

### 返工闭环清单（F1–F7 全部修复）
1. **F1（健全性，根本解决）：** `decl_check/patterns.ts` 对无品牌 `arena` 指针的结构/变体与非空字面量模式（顶层及嵌套）一律拒止报 `E0216` 并引导改写 `p.get()?`/`p.get_opt()`；`checkExhaustive` 同步豁免不叠 `E0337`；已补入 FC-1 清单并新增 `E0216-N41..N44` 四条单文件语料。
2. **F2（健全性，根本解决）：** `ownership_checker.ts` 将 `arenaDomainSrc`/`arenaDomainLock` 升级为带 `fields` 路径，经 `arenaDomainLockHit` 前缀匹配统一覆盖 `h.a = …`、`h = …`、`drop h`、`own h` 等任意持有前缀；新增 `E0202-N73..N77` 单分支语料。
3. **F3（崩溃，根本解决）：** `arena_typing.ts` 对无品牌 `.narrow_to()` 在 MVP 门禁下直接报 `E0109`（透传 `allowVnext` 不影响 `--allow-vnext` `E0330-P1`），`call_sig.ts` 返回合法结果型杜绝 `TyCoverageError`；新增 `E0109-N19`。
4. **F4（漏测，根本解决）：** 将 `E0202-N72`（拆为 `N72`/`N73`）、`E0329-N2`（拆为 `N2..N7`）、`E0324-N3`（拆为 `N3..N6`）拆成单分支一文件；复跑 `mutate.mjs A4,A6` 均 `exit=1` 变红击杀。
5. **F5（次要，根本解决）：** `safe_attr.ts` `collectSafeScopes` 补齐 `BlueprintTestBlock`（`test` 块）、`SpinFnDecl`、`ConstDecl`、`StaticDecl`；新增 `W0307-N3` / `W0307-P2`。
6. **F6 / F7（次要/提示，根本解决）：** `NewExpr` `arena` 同语句 `E0327` 去重；`checkArenaComparison` 报错后不向字面量回灌 `arena` 期望型消除重复 `E0345`；`ctfe.showType` 保留 `TypeRef.params` 正确显示 `arena(mut)`。
7. **提案表纯追加：** `docs/design/specs/proposal/README.md` P-33 行恢复原文并用 `→` 追加状态。

### 返工后实测验证摘要
- **`cd compiler && node tools/regress.ts`：** **40 / 40 ✅ PASS**（`spec_corpus --strict` `1906` 条 `run 1862/1862`、`0` 误报；`--catalog` `309/309` 一致；`tsc` `0` 错误；`E34` `1990` 单元 / `570` 接受 / `0` `capability`；`E36` `0` 冲突；`E37` `14/14`；`E40` `0` 绕过）。
- **验收留出探针复测（`run_probes.mjs`）：** `H12`/`H13`/`H19` 报 `E0216`；`H14` 报 `E0109`（零崩溃）；`H16` L12 仅 1 条 `E0327`；`H18` 4/4 报 `E0202`；`H22` `test` 块报 `W0307` 且显示 `arena(mut)`；`H23` L13 仅 1 条 `E0345`。
- **撤回变异：** `mutate.mjs A4,A6` 与 `R1`–`R4`（F1/F2/F3/F5）共 6 刀全部变红击杀。

## 验收结论

- **结论：** 已验收
- **轮次：** 返工第 1 轮复核（`claude-acceptance`，2026-11-23），对象 `6a79e27b`；报告 [`2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md`](../tests/2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md) §9（首轮结论“不通过（待用户裁定）”保留在上方作历史）
- **门禁（主控实测）：** `regress --full` 40/40、`--catalog` 一致、`impact_scan` 预测外 0 处、新种子 `20280013` fuzz 0/0。
- **首轮问题：** F1～F7 首轮探针原样重跑全部按规范报码；针对返工新写的 R01～R06 留出探针（7 个模式位置、两层宿主与 `own` 交出、无关字段不误伤、`test` 块消警）全部符合；撤回变异 6/6 变红（含首轮存活的 A4、A6）。
- **修法性质：** F1～F7 均判根本；FC-1 直接访问 `E0329` 仍为临时措施 `T13`，退役时点 1b。
- **台账 / 提案收尾：** `D126`（`arena` 行）、`D127`（`ArenaStorable` 部分）追加“已验收（根本）”，`T13` 追加“已验收（临时措施）”；P-33 卷首状态行与提案总表追加“已验收”。
- **注意项（交 1b / 后续，不阻塞）：** 既有 `D242` 仍开放待排期；无品牌 arena 指针上 `is null` 报 `E0345`（与 `handle` 弱柄同口径，判空写 `p == null`）；`T13` 用例栏为拆分前编号，以状态列注明为准；arena 派生借用按词法冻结，与普通视图同口径。
