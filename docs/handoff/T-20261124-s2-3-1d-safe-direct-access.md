# T-20261124-s2-3-1d-safe-direct-access：S2.3-1d `@safe` 直访门控与局部溯源（P-35 第 1 步后半）

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261122-s2-wave1`。依赖 [`T-20261124-s2-3-1b-brandless-cleanup`](./T-20261124-s2-3-1b-brandless-cleanup.md)，即新 1b 无品牌清理。
- **所属波次：** [S2 收官计划](../plan/archive/s2_closure_execution_plan.md) §4 Wave 1；拆单依据见 [P-35 落地计划](../plan/archive/2026-11-24_p35_landing_plan.md) §3。编号用 1d，是为了避开已取消的 1c（P-34）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261124-s2-3-1d-safe-direct-access`，起点含新 1b。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **规范变更级别：** A。P-35 落地，规范卷、真值源、生成物、编译器、语料同批切换。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。
- **2026-11-25 调整（新 1b 合入后，claude-acceptance）：** §4.2 改为按内容定位（1b 加注记后行号下移）；“内建”一项补上后端与布局里手写的变体清单；新增“1b 遗留收尾”一项与对应完成标准；五维探针里跨包同名、配对 `.jni` 两维须手写语料。本单之后批次排 [`T-20261125-d247-d248-trait-flow-origin`](./T-20261125-d247-d248-trait-flow-origin.md)。

## 必读

- **[P-35](../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md)：**
  - §1.2、§1.4（三项被推翻裁定）；
  - R2（后端消除的两类前提，本单只写进规范，不实现）、R3（全文）、R4、R5；
  - §4.1 T8～T12b；§4.2 四张矩阵；§5 正反例 P1～P11、N1～N19；§6；§7；
  - §9 Q2、Q3、Q5、Q8、Q10～Q14；
  - **附录 B**，含“交给实施单的事项”第 1～3 条；
  - 附录 F（E-M1 → Q14、E-m1、E-m2）。
- **规范卷（新 1b 合入后的现行文字）：**
  - next/04 §3.1、§4.1～§4.3、§4.7、§6.6、§9；
  - next/09 `@safe` 行；
  - next/08：`E0216`、`E0322`、`E0329`、`E0345`、`W0204`、`W0306`、`W0307`，以及 §4 的 `ARENA_STALE_ACCESS`、`RUNTIME_BORROW_VIOLATION`；
  - core/02 §2.3、§2.3.1 第 4 条、§4.1；core/04 §7.4、§7.5；
  - next/05 §2.3（`HandleError.Borrowed` 对照）；next/03 §8.6（E-2）；
  - P-07 §3.3、§3.4。
- **探针：** [`2026-11-23_p35_brandless_arena_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/README.md)，作者探针 19 个，评审探针 16 个（含 `cx01`～`cx03`）。
- **规则：** [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 5 与 §5.1 五维探针模板。

---

## 用户已定

P-35 于 2026-11-24 拍板，Q1～Q14 全部按推荐（附录 B）。与本单相关的结论：

- **Q2：** 不写 `@safe` 的直访仍报 `E0329`，函数级或语句级 `@safe("理由")` 放行。
- **Q3：** 取消局部静态免检；R4 的局部溯源只作 lint 级规则。
- **Q5：** 退役 `W0204`；保留 `E0322` 与 `E0202`，`@safe` 都不能豁免。
- **Q8：** 只读借用原地借用，登记 `active_reads` 并持 `KR`。非同名方法在 `@safe` 下 `p.m()` 与 `(*p).m()` 等价。默认轨冲突返回 `ArenaError.Borrowed`，`@safe` 直访冲突报 `RUNTIME_BORROW_VIOLATION`。
- **Q10：** 函数级 `@safe` 不进入内部嵌套闭包体。
- **Q11：** `get_opt()` 遇冲突返回 `null`。
- **Q12：** `get` / `get_mut` 签名保持 `T ! ArenaError`；直接局部绑定是借用绑定，值槽位是复制。
- **Q13：** 同名时 `p.m()` 静默解析到内建方法；实参不匹配报 `E0345`，附 `(*p).m(...)` 提示。
- **Q14：** 默认轨的 `foo(p.get()?)` 与 `p.get()?.m(...)` 是借用。
- **2026-11-24 用户确认拆单，** 本单是 P-35 第 1 步后半。

## 范围

### 本单要做

| 项 | 内容 | 依据 |
| :--- | :--- | :--- |
| `@safe` 放行 `E0329` | 函数级与语句级 `@safe("非空理由")` 覆盖范围内，6 类直访不再报 `E0329`。语句级白名单不变；函数级不进入内部嵌套闭包体（Q10）。放行 `E0329` 计为“有效使用”，不报 `W0307`。消警与放行共用一处判定，函数级、语句级共用一套 | R3；P-07 §3.4；next/09 |
| 退役 `T13` | `verify/arena/arena_typing.ts` 中 6 处 `TEMP(T13)` 改为“不在 `@safe` 覆盖内才报 `E0329`”。台账 `T13` 状态改为退役，“无 `@safe` 报 `E0329`”转为正式规则 | 台账 `T13`；P-35 §6 |
| 接收者穿透与同名解析 | `@safe` 下非同名方法 `p.m()` 穿透到 `T`，等价于 `(*p).m()`。与胖指针内建闭集同名时，`p.m()` 解析到内建；实参不匹配报 `E0345`，附 `(*p).m(...)` 提示。没有 `@safe` 时，`p.m()` 与 `(*p).m()` 都报 `E0329`。`arena T` 调 `mut self` 报 `E0324` | R3；Q8、Q13；评审探针 `v05` / `v06` |
| `E0216` 边界 | 普通值或实参位置不自动脱壳，`@safe` 也不豁免 | R3；探针 `n10` |
| 窄化禁令改码 | next/04 §4.2 第 ① 类（经 arena 胖指针字段路径窄化）从 `E0329` 改为在使用处按 `T?` 报 `E0345`，确保 `@safe` 放行 `E0329` 时不会顺带放行窄化 | R3、A-m5；探针 `n11` |
| `get()` 借用与复制位置 | 按 Q12、Q14 分类：`val r = p.get()?`、`foo(p.get()?)`、`p.get()?.m(...)` 是借用；`return p.get()?`、`val v: T = *p`、字段初值是复制。检查器据此给出 `E0202` / `E0328` 的来源。单对象 `get()` 过去是复制，现在改为借用，要列出新增的拒绝，并逐条核对是否符合 P-35 | R3；Q12、Q14；附录 B 第 3 条 |
| 复制位置的冲突检查原则 | 写清“哪些位置检查借用冲突”，与 Q11（`get_opt()` 冲突返回 `null`）保持一致；本单只写进规范，运行期由 `S2.3-2` 实现 | 附录 B 第 1 条（E-m1） |
| R4 局部溯源 | 退役 `W0204`（next/08 §5）。按 R4 的封闭定义实现 `E0322`：来源、传播范围、判定、随 `own a` 打包移出的豁免，允许漏报、不许误报。保留 `E0202`（评审探针 `v10`） | R4；探针 `n05`、`p05` |
| `D246` | 修复可变性检查在 `arena(mut) []T` 下标路径中间段推不出类型、误报 `E0106` 的问题；只读 `arena []T` 仍报 `E0324` | 台账 `D246`；探针 `p03`、评审探针 `v02`～`v03c` |
| 内建 | `domains.jni` 的 `ArenaError` 增加 `Borrowed`；`marker.jni` 的 `FaultCode` 增加 `ArenaStaleAccess`（15 → 16）；`arena.jni` 方法说明按 Q8、Q12 更新；跑 `builtin-sync`，同步更新 next/10 与生成物。**手写副本同批处理：** `backend/js/gen.ts` 的 `ArenaError` 变体表现在写死为 `["Invalid"]`（1b 任务日志已注明 `Borrowed` 留本单）；`sema/type_id.ts` `evalLayout` 把 `FaultCode` 变体数写死为 14，而 `marker.jni` 起点已有 15 个，已经不一致。两处都改为从内建真值源派生（`FAULT_CODE_VARIANTS`、内建错误的变体表），不再手改数字，修法按根本解决标注；第 0 步全仓检索其他手写的 `ArenaError` / `FaultCode` 变体清单，一并列入触点 | R5；Q6、Q12；1b 验收报告 §7 提示 |
| 诊断与属性 | next/08 §4 中 `ARENA_STALE_ACCESS` 由退役恢复为“可恢复 / `vnext`”；更新 `RUNTIME_BORROW_VIOLATION` 说明（默认轨改为错误返回）；更新 `E0322`、`E0329`、`E0345`、`W0306`、`W0307` 文案；next/09 `@safe` 行按 R5 改写（“除 `E0329` 外不豁免任何错误诊断”、闭包边界）；跑 `diag-sync`、`attr-sync` | R5 |
| 规范卷 | 见下方“规范卷改写” | P-35 §6 |
| 1b 遗留收尾 | 1b 交接单“完成标准例外声明”留给本单的项逐条处理：`next/09` `@safe` 行的 `W0204` 文案；`verify/arena/arena_ownership.ts`、`verify/borrow_cfg/types.ts`、`verify/ownership_checker.ts` 中 `W0204` 与“无品牌”的文案和注释；`spec_corpus` 中头注释仍写“无品牌”的语料（起点检索 19 个文件，如 `E0216-N40`～`N44`、`E0329-N2`～`N7`、`E0331-N2/P2`、`E0339-N170`、`W0204-N1/P2`）。第 0 步列出逐文件清单，编码阶段逐项勾掉。1b 首轮就是因为“逐条加注”没有逐条列出而退回 | [1b 交接单](./T-20261124-s2-3-1b-brandless-cleanup.md)“完成标准例外声明” |
| 台账与提案 | 关闭 `D246`；退役 `T13`；P-35 卷首状态行与提案总表一行改为“第 1 步已落地，待独立验收”；顺手改正 P-35 §5 P10 的笔误（附录 F E-m2），并加注记 | 附录 B |

**规范卷改写：**

- **next/04：**
  - §3.1：首块头部增加 `active_reads`、`active_slice_reads`；
  - §4.1：访问与检查，写入 `ARENA_STALE_ACCESS` 与 `ArenaError.Borrowed`；
  - §4.2（1b 合入后行号已变，按内容定位）：“只读传参/方法调用显式写 `*p` / `p.get()?`（不写 `*` 报 `E0216`）”一条改为接收者与只读借用口径；“进入/退出保序与内部子路径”一条里命中活跃 `mut` 集合即报 `RUNTIME_BORROW_VIOLATION` 的默认轨冲突，改为返回 `ArenaError.Borrowed`；补只读借用入口；
  - §4.3：子原则按 P-35 改写；
  - §4.7：退役 `W0204`，写入 R4；
  - §9.1、§9.2：后端消除的两类前提。
- **core/02：** §2.3、§2.3.1 第 4 条、§4.1。借用绑定入口要列入 `p.get()?`、`foo(p.get()?)`、`p.get()?.m()`。
- **core/04：** §7.5 增加 `ArenaStaleAccess`。
- **P-07：** §3.3、§3.4 原则文字加注“由 P-35 局部修订”。
- **注记：** 每处改写注明“P-35，2026-11-24 拍板，`S2.3-1d` 落地”。

### 本单不做

- **`S2.3-2` 的 `jrt` 运行时：**
  - `active_reads` / `active_slice_reads` 的运行期实现；
  - `ArenaError.Borrowed` 的运行期返回；
  - `ARENA_STALE_ACCESS` 的触发与诊断事件；
  - 开关优化差分测试。
  
  本单的正例一律 `exec: skip`，在语料头注明运行期断言留给 `S2.3-2`。
- 后端消除优化：本单只把前提写进 next/04 §9.2，不实现。
- `D245` ②③、B6、`D127` / `D232`。
- 不改编排器与钩子脚本。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在任务日志 `docs/log/tasks/T-20261124-s2-3-1d-safe-direct-access.md` 交以下内容：

1. **台账扫描（坑 5）：** 用 `@safe`、`E0329`、`E0322`、`W0204`、`W0307`、`T13`、`D246`、`ArenaError`、`FaultCode`、`ARENA_STALE_ACCESS` 检索 `docs/ledger/`，逐条标出“本单处理 / `S2.3-2` / 不相关”。
2. **触点清单：** grep 列出 `safe_attr.ts`、`verify/arena/`、`ownership_checker.ts`、`decl_check`（`member_access`、`call_sig`、`synth`、`patterns`）、可变性路径检查（`D246`）、`effect_inferencer`、`skip_audit` 中与本单规则相关的全部位置，以及 `backend/js/gen.ts`、`sema/type_id.ts` 等处手写的 `ArenaError` / `FaultCode` 变体清单，逐处写“改 / 不改”。另附“1b 遗留收尾”的逐文件清单。
3. **落点（坑 1）：**
   - `@safe` 放行与 `W0307` 统计要放在同一个入口；
   - R4 局部溯源放在 `verify/arena/` 下的单一模块，状态不复制到 `ownership_checker.ts`；
   - 说明 `get()` 借用位置的分类在哪里判定，`E0202`、`E0328` 怎样消费这个结果。
4. **`get()` 改为借用的影响面：** 全仓扫描单对象 `get()?` 的用法，包括语料、`library/`、`benchmarks/`、规范示例。列出从复制改为借用后会新增 `E0202` / `E0328` 的写法，逐条判定是否符合 P-35。不符合的停下来问。
5. **失败关闭清单：** 列出本单之后、`S2.3-2` 之前，检查器会接受、但运行期语义还没实现的写法，例如 `@safe` 直访、只读借用冲突。说明这期间它们不可执行（`jrt` 没有 `BumpArena`），不会被静默放行。
6. **先红用例：** P-35 §5 中所有编译期可判的行，加上 `p02`～`p04`、`n05`、`n10`、`n11`、评审探针 `v02`～`v06`、`v10`、`cx02` / `cx03` 的编译期部分。实测并记录现状。
7. **```json impact-predict``` 清单。**
8. **规模评估：** 若超量，提出再拆方案，用 `NEED_HUMAN` 请用户定。

### 编码实现（`IMPLEMENTING`）

顺序：先红 → 真值源与规范卷 → `@safe` 放行与 `T13` 退役 → R3 静态规则 → R4 与 `W0204` 退役 → `D246` → 语料与回测 → 台账与提案状态。

- 每条规则按 SOP §5 G2 至少配一格反例，撤掉实现后这格要变红。
- `@safe` 放行与 `E0322` 两条规则要做五维探针：本地、成员导入、模块限定、跨包同名、配对 `.jni`。跨包同名与配对 `.jni` 两维必须落成手写语料：`D253` 之后，同包多 `.jn` 的目录种子已移出 fuzz 种子池，fuzz 覆盖不到这两维。
- 关键反例要补类型别名展开、括号包裹、跨模块同构变体（P-35 §5 末注）：N1、N2、N5、N6、N7、N10、N11、N14、N16、N18。

### 完成标准

- `regress --full` 全绿，四个 `*-check` 退出 0，`spec_audit` 无新增失败，`docs_audit` 失效链接为 0。
- P-35 §5 中编译期可判的各行，检查器结果与“落地后”一栏一致。
- `TEMP(T13)` 清零；`W0204` 退役；`D246` 关闭。
- 在 `compiler/src`、`compiler/tests/spec_corpus`、`docs/design/specs/next/09_attributes_registry.md` 中检索 `W0204` 与“无品牌”，除退役记录（next/08 退役表、台账、语料里的退役说明）外为 0。
- `backend/js/gen.ts`、`sema/type_id.ts` 中不再有手写的 `ArenaError` / `FaultCode` 变体清单或变体数；补单测锁定：`FaultCode` 布局用的变体数等于 `FAULT_CODE_VARIANTS.length`，`jrt` 认识的 `ArenaError` 变体与 `domains.jni` 一致。

## 需要停下来问（`NEED_HUMAN`）

- `get()` 改为借用后，出现 P-35 没有预见的新增拒绝（第 0 步第 4 项）。
- R4 局部溯源出现误报，且不能靠收窄传播范围消除。
- `@safe` 放行与既有 `W0201` / `W0306` 消警的判定合不到一个入口。
- 规模超出一单的承载量。

## 完成后

1. 任务日志写“## 流程摩擦”一节，没有就写“无”；在本文末写“完成情况汇总”。
2. 状态只写到“自检通过，待独立验收”。

---

## 人工决策记录（Q1：第 0 步核对：设计方向（@safe 单一入口事后放行 E0329、W0204 退役、D246 在 borrow_cfg）

- **选择：** A（以 next/08 为准（推荐）：个数不符报 E0346、类型不符报 E0345，两种都附 (*p).m(...) 提示；在 P-35 §5 N18 与附录 B Q13 处加注记更正（同 E-m2 笔误的处理方式），并退回实施方按返工清单重写第 0 步一次）；动作：resume（→ STEP0_IMPL）
- **说明：** 以 next/08 为准：实参个数不符报 E0346、类型不符报 E0345，两者均附 (*p).m(...) 提示；P-35 §5 N18 与附录 B Q13 加注记更正，并按第 0 步核对的返工清单与补充重写第 0 步
- **拍板人与时间：** human，2026-11-25 02:29:49 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261124-s2-3-1d-safe-direct-access_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-11-24）

实施时一并做，不再折返重写第 0 步：

- 改正 §2.5(b) 对 E0105-N21 的判定：它是目录语料（case.jn、case.jni、Tapestry.toml），头注释写的是“.jni 蓝图中的品牌写法归 E0105_JNI_PARSE_ERROR”，属退役 / 迁移提示记录，保留不改；任务日志中“仓库中无此文件”的说法要改正。
- 新语料编号避开现有文件：E0112/E0112-N12.jn 已存在，计划的 .jni 写 @safe 配对目录改用 E0112 下一个空号。其余计划编号（E0202-N92、E0322-N2～N5/P2/P3、E0329-N8/N9/P3～P8、E0324-N2、E0328-N3、W0306-N3）在建立前也要逐个确认未被占用。
- R4 采用方案 (a)：在 Binding.arenaDomainSrc 记录上附加的“局部 val/var 来源且只经 R4 允许路径传播”标志，只能由 arena_provenance.ts 的 E0322 判定使用；E0202 继续按原记录、不看该标志判定，用 r03_host_kill_variants、h15_e0202_variants、h18_e0202_host_kill 加上新增的 E0202-N92 锁定不回退。
- assertTyCoverage 预过滤补一格回归语料：同一文件既有与 @safe 无关的解析期 E0112（如未知属性 @foo），又在合法 @safe 下直访 arena，断言只出诊断、不抛 TyCoverageError，用来实测锁定设计卡 §3.1 第 2 点的论证。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **执行者 / 分支**：`agy-code` / `orch/T-20261124-s2-3-1d-safe-direct-access`
- **主要提交**：`0c2cda55`（第 0 步设计卡返工）、`d0fbc35f`（核心实现、真值源与规范、语料与单测、台账更新）及紧随的文档闭环提交
- **关键交付**：
  1. `@safe` 单一入口（`safe_attr.ts`）切换为 `{ E0329, W0201, W0306 }`，统一函数级/语句级 Q10 嵌套闭包边界；`sema/check.ts` `assertTyCoverage` 预过滤落地并以 `E0112-N24.jn` 锁定。
  2. R3 静态规则与 FC-1～FC-6 完整落地：`arena_typing.ts` 清零全部 6 处 `TEMP(T13)` 并统一 5 类只读写入单点报 `E0324`；Q13 按用户 Q1 裁定 A（个数不符 `E0346`、类型不符 `E0345`，目标有同名方法均附 `(*p).m(...)` 提示）；Q12/Q14 单对象 `get()?` 借用位置域锁（`E0202`）与 `*s` / `p.get()?.m()` 派生视图溯源（`E0328`）落地。
  3. R4 局部 `BumpArena` 溯源 `E0322` 以纯函数模块 `verify/arena/arena_provenance.ts`（复用 `Binding.arenaDomainSrc`，零平行状态表、零模块级可变状态）落地；`W0204_ARENA_ESCAPE` 退役并删除 `W0204/` 3 文件；既有 `E0202` 完整范围零回退。
  4. `D246` 根本修复（`borrow_cfg/types.ts` + `ownership_checker.ts` `placeWriteError`）并更新台账 `D246` 与 `T13`（均待独立验收）。
  5. `ArenaError.Borrowed`、`FaultCode.ArenaStaleAccess`（15→16）与 `ARENA_STALE_ACCESS`（可恢复）入真值源并经 `*-sync` 同步；根治 `gen.ts` 与 `type_id.ts` 手写变体清单并由 `builtins/run_tests.ts` T30 锁定；同步 `next/04`、`core/{02,04,05}`、`P-07`、`P-35` 与 `proposal/README.md`，清零 1b 遗留清单。
- **提交态实测**：
  - `node compiler/tools/regress.ts`：**40 / 40 通过**（E16 `spec_corpus --strict` 1984 条 `run 1955/1955`；E15 `spec_audit` 220 条 D1 22 / D2 0 / D3 20；E19 `tsc` 0 错；E23/E24 健全性缺陷 0/0；E37 14/14；E38 3/3）
  - `node compiler/tools/regress.ts --catalog`：**309 / 309 一致**
  - P-35 作者 19 探针 + 复核 16 探针：**35 / 35 全部达到目标状态**
  - FC-11 `jrt` 实测：`@safe` 直访正例构造 `BumpArena` 拒绝执行（`status=1`，`未定义的名字 BumpArena`）
  - `tools/preflight.ts`：`impact_scan` 4483 可比文件 **0 意外变化**
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261124-s2-3-1d-safe-direct-access.md`](../log/tasks/T-20261124-s2-3-1d-safe-direct-access.md) §9 与 `## 流程摩擦`。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 时间：** `claude-acceptance`，2026-11-25（首轮正式验收），对象提交 `da153049`
- **报告：** [`docs/tests/2026-11-24_s2_3_1d_safe_direct_access_acceptance.md`](../tests/2026-11-24_s2_3_1d_safe_direct_access_acceptance.md)；留出探针与撤回变异脚本在 [`docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1d_safe_direct_access_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1d_safe_direct_access_probes/run_probes.mjs)
- **门禁（主控事实）：** `regress --full` 40/40，`--catalog` 一致，`impact_scan` 意外变化 0，新种子 `20280019` fuzz 健全性缺陷 0/0。
- **通过的部分：** `@safe` 放行 `E0329` 单一入口与 Q10 闭包边界、`T13` 退役、R3 静态规则与 `E0324` 单点、`D246`、Q12 单对象 `get()` 借用、手写变体清单根治，修法均判根本；撤回变异 6 刀中 5 刀精准变红；P-35 35 个既有探针复跑全部达标；49 格五维留出探针符合 45 格。
- **必改清单：**
  1. **R1（本单引入的误报）：** P-35 R4 第 3 条原文点名豁免的“`val d = Document { arena: own a, root: r }; return d`”现在报 `E0322`（基线只是 `W0204` 警告），留出探针 H01、H02、H13（跨包）、H16（分支内 return）复现。根因在 `verify/arena/arena_provenance.ts` `collectMovedOutLocalArenas`：`return <局部绑定>` 的隐式移出没有记为移出，`holds` 传递闭包不触发。修正后补正例语料（R4 原文未标注写法、`var d`、分支内 `return d`、跨包目录语料），并确认 H05（`val a2 = own a` 未移出仍报 `E0322`）不回退。
  2. **R2（漏测）：** 用户 Q1 裁定 A 要求的 `(*p).m(...)` 提示没有测试锁住——撤回 `arenaShadowHintOfCall` 后 `spec_corpus` 仍 1955/1955 全绿。补能断言消息文字的单测：`E0346`、`E0345` 在目标类型有同名方法时含提示、无同名方法时不含。
- **小提醒（不阻塞）：** P-35 §5 N18 与附录 B Q13 除追加注记外还改了原句，建议恢复原句只留注记；任务日志 §2.2 的 P-07 文件名写错（实际改的是 `compile_time_spin_and_syntax_tail_proposal.md`，改动本身正确）。
- **台账 / 提案：** 本轮退回，`D246`、`T13` 与 P-35 状态均不追加“已验收”。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **执行者 / 分支**：`agy-code` / `orch/T-20261124-s2-3-1d-safe-direct-access`
- **返工提交**：`406eb954`（R1/R2 根治与单测语料、P-35 原句恢复）及紧随的返工文档闭环提交
- **返工完成项**：
  1. **R1（根本解决）**：修正 `compiler/src/verify/arena/arena_provenance.ts` `collectMovedOutLocalArenas`，按真实移动语义把 `return` / `raise` / `?? return` 返回值位置（含分支臂尾、嵌套块内 `return`、复合字面量与 `own` 包裹形式）的局部绑定计为移出当前函数并参与 `holds` 传递闭包，使 `val d = Document { arena: own a, root: r }; return d` 不再误报 `E0322`；闭包仅扫 `captures` 防同名遮蔽误豁免。新增正例语料 `E0322-P4.jn`（R4 原文未标注、`var d`、分支/嵌套块/`if` 与 `match` 臂尾）、跨包目录语料 `E0322-P5/`（同 H13）及不回退反例 `E0322-N6.jn`（H05）。
  2. **R2（漏测补齐）**：在 `compiler/tests/diagnostics/run_tests.ts` 新增第 21 项单测，断言消息文字锁定 `E0346`（个数不符）与 `E0345`（类型不符，覆盖 `leafCompat` 与 `checkArgs` 两路径）在目标类型有同名方法时含 `当前解析为 \`arena\` 内建方法` 与 `(*p).m(...)` 提示、无同名方法时不含；在临时副本撤回 `arenaShadowHintOfCall` 后实测退出码 1 变红。
  3. **验收小提醒落实**：P-35 §5 N18 与附录 B Q13 恢复原拍板原句仅留注记；任务日志 §2.2 修正 P-07 文件名。
- **提交态实测（`406eb954`）**：
  - `node compiler/tools/regress.ts`：**40 / 40 通过**（E11 诊断格式 **21/21**；E16 `spec_corpus --strict` 1987 条 **`run 1958/1958`**；E19 `tsc` 0 错；E23/E24 健全性缺陷 0/0；E37 14/14；E38 3/3）
  - `node compiler/tools/regress.ts --catalog`：**309 / 309 一致**
  - 独立验收 49 格五维留出探针：**49 / 49 全部符合（0 不符）**
  - 临时副本撤回 `arenaShadowHintOfCall` 变异：`diagnostics/run_tests.ts` 退出码 1（第 21 项精准变红）
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261124-s2-3-1d-safe-direct-access.md`](../log/tasks/T-20261124-s2-3-1d-safe-direct-access.md) §10 与 `## 流程摩擦`。

---

## 复核结论

- **结论：** 已验收
- **验收线 / 时间：** `claude-acceptance`，2026-11-25（返工复核轮），对象提交 `2e80395e`
- **报告：** [`docs/tests/2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md`](../tests/2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md)
- **门禁（主控事实）：** `regress --full` 40/40，`--catalog` 一致，`impact_scan` 意外变化 0，新种子 `20280020` fuzz 健全性缺陷 0/0。
- **返工项：** R1（`return d` 误报 `E0322`）已根本修复，H01/H02/H13/H16 转为零诊断，撤回修复后 `E0322-P4`、`E0322-P5` 精准变红；R2（Q13 提示漏测）已补正反对照单测，撤回提示后诊断单测变红。
- **对抗复核：** 7 刀撤回变异全部精准变红；五维留出探针 56 格全部符合（含本轮新增 7 格“豁免不过宽”检查）；本单健全性缺陷 0。
- **小提醒：** `return d.root`（局部结构体取字段返回、结构体本身留在函数内析构）静态不报，属 R4 封闭定义允许的漏报，运行期 L0 兜底。
- **台账 / 提案收尾：** `D246`、`T13` 状态列与 P-35 卷首状态行、提案总表 P-35 状态栏已追加“已验收（报告 2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md）”。
