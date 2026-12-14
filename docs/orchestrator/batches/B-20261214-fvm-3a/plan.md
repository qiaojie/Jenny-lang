# 批次 `B-20261214-fvm-3a` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261214-fvm-3a-aggregates-invariant-calls | FVM-3a：聚合体 ADT、char 标量域、struct invariant 精确边界、模块化调用摘要、私有助手有界内联与 --tcb-report | — | agy-code → claude-acceptance | 已完成 | 退回返工 | 已并入 develop（进度 7/7） | orch/T-20261214-fvm-3a-aggregates-invariant-calls | [交接单](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md) · [流水](runs/T-20261214-fvm-3a-aggregates-invariant-calls.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261214-fvm-3a-aggregates-invariant-calls |         \| `backend/lower/abi.ts` \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \| /        | 低 | 已处理 | [issues/T-20261214-fvm-3a-aggregates-invariant-calls.md](issues/T-20261214-fvm-3a-aggregates-invariant-calls.md) | — |
| P02 | T-20261214-fvm-3a-aggregates-invariant-calls | 【流程摩擦·agy-code·编码与自检】tools/preflight.ts 第 2 项三件套闭环核对 / 提示词仅要求在任务日志写“无需更新台账” / 交接 | 低 | 已处理 | [issues/T-20261214-fvm-3a-aggregates-invariant-calls.md](issues/T-20261214-fvm-3a-aggregates-invariant-calls.md) | — |
| P03 | T-20261214-fvm-3a-aggregates-invariant-calls | 验收线退回（含健全性缺陷 1 个，自主返工）：【健全性，必改】vir_lower.ts 的 BinaryExpr 分支对聚合体 ==/!= 按操作数类型递归检查 | 高 | 已处理 | [issues/T-20261214-fvm-3a-aggregates-invariant-calls.md](issues/T-20261214-fvm-3a-aggregates-invariant-calls.md) | — |
| P04 | T-20261214-fvm-3a-aggregates-invariant-calls | 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §1 文件边界禁止改 compiler/src/sema/**，铁律 2 要求单一真 | 低 | 已处理 | [issues/T-20261214-fvm-3a-aggregates-invariant-calls.md](issues/T-20261214-fvm-3a-aggregates-invariant-calls.md) | — |
| P05 | T-20261214-fvm-3a-aggregates-invariant-calls | FVM-3a 返工复核：构造点锁已补齐（V4 现被击杀），首轮 H01/H01b 及多种变体已失败关闭；但分量的 == ：FVM-3a 给形式化验证器加上了聚合 | 高 | 已处理 | [issues/T-20261214-fvm-3a-aggregates-invariant-calls.md](issues/T-20261214-fvm-3a-aggregates-invariant-calls.md) | — |
| P06 | T-20261214-fvm-3a-aggregates-invariant-calls | 【R1 真值表第 7 行改判，健全性必改】“trait 默认体 @operator("==") 织入 + 固有同名 eq 遮蔽”在 fv 一侧必须算作“含用户  | 高 | 已处理 | [issues/T-20261214-fvm-3a-aggregates-invariant-calls.md](issues/T-20261214-fvm-3a-aggregates-invariant-calls.md) | — |
| P07 | T-20261214-fvm-3a-aggregates-invariant-calls | 种子 382505002 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验 | 高 | 已处理 | [issues/T-20261214-fvm-3a-aggregates-invariant-calls.md](issues/T-20261214-fvm-3a-aggregates-invariant-calls.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261214-fvm-3a-aggregates-invariant-calls | 健全性红线：FVM-3a 返工复核：构造点锁已补齐（V4 现被击杀），首轮 H01/H01b 及多种变体已失败关闭；但分量的 ==  | 已拍板 | 选 A：按推荐 | [decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md](decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：本批次为已整案拍板的 `P-41 v2.1` + `formal_verifier_mvp_design.md v2.1` 形式化验证 MVP 线第 3 刀（`FVM-3a`），在 `FVM-2` 标量/控制流验证核之上补齐**聚合体、不变量、模块化过程间验证与 TCB 审计闭环**：
  1. **聚合体 ADT 与 `char` Unicode 标量值域**：`struct` / `enum` / `T?` / 元组 `(A, B, ...)` 的 SMT-LIB2 `declare-datatypes` 编码（支持构造、字段读写与嵌套字段更新、`.pN`、解构、`match`、`if is`、`guard is`、`??`、`&&` 左 `is` 绑定传递），`char` Unicode 标量值域约束（`0 <= c <= 0xD7FF || 0xE000 <= c <= 0x10FFFF` 及 Havoc 重注入 `S6`）；
  2. **`struct invariant` 精确假设边界（闭环 `MB2` / `S8` / `x13` / `x16`）**：`@verify struct` 强制全字段私有（含 `pub` 字段失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`）；只在 `pub fn` 入口自动假设 `S.invariant`，**私有方法/私有函数绝不自动假设**（堵死 `x13` 循环论证）；在每个 `S { ... }` 构造位点、`pub fn` 全出口（`mut self`、非接收者 `mut s: S`、返回值 `-> S`、`own self -> S`）与模块内 `pub fn` 调用点发射 `struct_invariant` 目标；
  3. **模块化调用摘要、跨档 TCB 账本、私有助手有界内联与 SCC 互递归检测**：同模块跨函数调用（含 `mut` 实参纯函数化写回、循环内调用 `mut` 助手计入 `Modifies(body)` 闭环 `S3`）、三档 `panic_free`/`contracts`/`full` 跨档组合铁律（`unverified_ensures` / `assumes_termination` 精确记账并输出 `--tcb-report`）、非递归私有无契约助手有界内联（默认深度 `4`，展开记录进报告）、解析后调用图 SCC 互递归检测（失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`）。
- **防撞与并发**：本单代码改动**严格限定在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`**（`jenny_cli.ts` 已将 `verify` 参数原样转发至 `fv/index.ts`），与同拍并行批次 **`B-20261214-p23b-p39-2`** 物理 **0 文件重叠**，可直接并行派发。
- **开跑前置**：远端机已通过 `setup_z3.sh` 装好 Z3 5.4.1；推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261214-fvm-3a`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-14 02:58:12 +09:00）

- **做了什么**：已完成 FVM-3a 的开工触点盘点与设计卡落盘，并实测验证了配对蓝图合并、聚合体语法树形态与 Z3 5.4.1 数据类型求解能力。扫描中发现两个关键事实：配对文件里的结构体不变式与公开可见性只挂在蓝图侧需要合并，且用户手写的相等实现与自动派生相等的标记位不同，这两处均已写进失败关闭防线避免误判。设计方案把验证核拆成了十四层无环模块、零全局可变状态且严格守住文件边界，没有需要您拍板的规范或范围分歧，可交由验收线核对后进入实施。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m28s · 测试耗时 0s · Token 461.3k（in 390.2k / out 71.1k / think 32.6k / cache 7.61M） · 1 轮
- **相关产出**：提交 `e868e091` · [docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-14 03:03:12 +09:00）

- **做了什么**：这一步只审实施方的设计方案，没有改代码。方案整体靠谱：拆模块的方式合规，结构体不变式“私有方法不假设、pub 出口和模块内 pub 调用点必检”的边界也和拍板设计一致，改动面只在验证器目录，不影响现有编译检查。我用导出副本实测发现一个漏洞：trait 的具体实现方法如果自己没写契约，会继承 trait 上写的 requires/ensures，但方案只看方法自身的契约，会把它当成“私有无契约助手”直接内联，从而漏检 trait 的前置条件。所以要求改用编译器里现成的统一契约合并函数，并把 trait 实现方法排除出内联范围；另外补了 5 条工程要求，之后直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m55s · 测试耗时 0s · Token 3.02M（in 60 / out 29.7k / think 22.0k / cache 2.86M） · $2.14 · 32 轮
- **相关产出**：提交 `871a998b` · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 3：编码与自检（2026-12-14 03:39:41 +09:00）

- **做了什么**：已经完成了形式化验证器的 FVM-3a 阶段功能，现在验证器能直接处理结构体、枚举、可空类型、元组和字符的精确值域，并严格把关结构体不变式边界、模块化函数调用摘要、私有助手有界内联、互递归拦截和可信基审计报告。第 0 步核对提出的有效契约复用、标 @verify 破除内联超深链、以及低档位调用同模块公开方法补记可信基等补充项已全部落实，所有修改都严守验证器独立目录边界、没有触碰编译器其他通道。实测下来纯节点单元测试 12 项和真实 Z3 健全性测试 40 项全部通过，5 组撤回变异测试全部被立刻拦截，主控统一自检回归 50 项也全部通过，可以交给验收线独立复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 25m41s · 测试耗时 10m46s · Token 591.0k（in 415.8k / out 175.2k / think 36.6k / cache 13.79M） · 2 轮
- **相关产出**：提交 `c67a9f13` · [docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md) · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 4：主控预检未通过（2026-12-14 03:39:49 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 1），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6s

#### 步骤 5：编码与自检（2026-12-14 03:40:51 +09:00）

- **做了什么**：排查并修复了主控预检第 2 项未通过的问题：由于交接单里提到了“保留 D474 失败关闭防线”，预检脚本把 D474 当成需更新的台账，而之前日志里写的是带自定义加粗前缀的“无需更新台账”说明，没命中脚本要求的结构化格式。现已在任务日志改为标准结构化“无需更新台账”声明并补记了这条工具口径摩擦，重跑完整预检已全部通过，核心代码改动与 50 项回归、12 项单元、40 项 Z3 健全性测试及 5 组撤回变异结果均保持有效。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m · 测试耗时 0s · Token 27.9k（in 24.8k / out 3.2k / think 1.6k / cache 1.28M） · 3 轮
- **相关产出**：提交 `73e170e8` · [docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md) · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 6：主控预检与全量回归（2026-12-14 03:49:43 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（50/50），已推送工作分支 orch/T-20261214-fvm-3a-aggregates-invariant-calls。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 8m47s
- **相关产出**：提交 `10759973`

#### 步骤 7：独立验收（REWORK）（2026-12-14 04:06:08 +09:00）

- **做了什么**：这一单给形式化验证器加上了结构体、枚举、元组、可空类型、char、结构体不变式、跨函数调用和信任账本。绝大部分经实测是对的：14 组盲测探针里 12 组和参考执行结果一致，我额外做的 6 刀撤回实验也杀掉了 5 刀。但找到一个真漏洞：内层类型自己写了“相等”的判断、外层结构体（或元组、可空、枚举）用自动生成的相等时，验证器把相等当成逐字段比较，于是“证明”了一个实际运行必然失败的结论（参考执行和 C 后端都会报错）。另外“构造结构体时检查不变式”这条规则没有专门的测试锁住。两处根因都清楚、都在本单范围内，所以退回实施线修复后再验。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m14s · 测试耗时 2m6s · Token 9.78M（in 130 / out 51.7k / think 17.8k / cache 9.51M） · $4.64 · 67 轮
- **相关产出**：提交 `137b5ef8` · [docs/tests/2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md](../../../tests/2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md) · [docs/tests/2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md](../../../tests/2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md)（共 19 个探针文件） · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 8：返工修改（第 1 轮）（2026-12-14 04:27:43 +09:00）

- **做了什么**：已彻底修复本轮返工指出的两项问题：一是对结构体、枚举、元组和可空类型的相等比较按类型递归检查所有分量（包括泛型实例化后的类型），只要任一分量带有用户自定义的相等实现就严格失败关闭，不再误用结构相等；二是补齐了四种外层形态和私有函数构造点专属负例锁，并在导出副本上撤回构造点检验与递归相等检查验证了两刀变异均被立刻击杀。全套纯节点单元测试 12 项、真实 Z3 健全性测试 42 项、主控统一回归 50 项和预检门禁已全部通过，可以交给验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m3s · 测试耗时 11m29s · Token 181.8k（in 148.7k / out 33.2k / think 17.8k / cache 12.06M） · 4 轮
- **相关产出**：提交 `d27e928c` · [docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md) · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 9：主控预检（复用上一轮回归结果）（2026-12-14 04:28:41 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 8d815df7 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261214-fvm-3a-aggregates-invariant-calls。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 51s
- **相关产出**：提交 `ab2f674e`

#### 步骤 10：独立验收（健全性缺陷待用户裁定）（2026-12-14 04:40:35 +09:00）

- **做了什么**：返工把首轮发现的问题基本补上了：内层类型写了 impl Eq 或在固有 impl 里写 @operator("==") 的各种包法现在都会拒绝验证，“构造结构体时检查不变式”也有了专门的测试。但还有一种写法漏了：内层类型的“相等”不是自己写的，而是从某个 trait 的默认实现继承来的。这时把它包进元组、可空值或结构体里，验证器仍会“证明”一个实际运行必然失败的结论。根子是验证器自己另做了一张“谁有自定义相等”的表，没有用编译器里那份权威判定；要用那份判定，就得改本单被禁止改动的 sema 目录，所以请你决定是放宽边界做彻底修复，还是先把能力收窄。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 8m54s · 测试耗时 2m56s · Token 5.52M（in 44 / out 26.2k / think 5.4k / cache 5.44M） · $2.05 · 23 轮
- **相关产出**：提交 `6aa43fec` · [docs/tests/2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance_rework.md](../../../tests/2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance_rework.md) · [docs/tests/2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md](../../../tests/2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md)（共 4 个探针文件） · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 11：人工决策 Q1（选 A）（2026-12-14 11:13:50 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261214-fvm-3a/decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md](decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md)

#### 步骤 12：第 0 步：触点扫描与设计卡（2026-12-14 11:19:00 +09:00）

- **做了什么**：已经按用户 Q1 拍板的方案 A 完成了第 0 步结构设计卡，还没有改动任何实现代码。方案规划在中立语义层新建一份独立的用户相等判定模块，完整覆盖显式实现、固有运算符、特征成员继承、特征默认体织入、固有方法遮蔽以及蓝图配对，由编译器检查器和形式化验证器共同调用这一份真值源，同时彻底删掉验证器里自建的扫描表。与并行批次的冲突已核对完毕：新文件无重叠，检查器索引只做约 25 行局部替换且与迭代器改动互不干扰，可以交给核对线审核设计卡后再进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 5m8s · 测试耗时 0s · Token 404.8k（in 377.1k / out 27.7k / think 19.9k / cache 5.99M） · 5 轮
- **相关产出**：提交 `630ab8e9` · [docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 13：第 0 步独立核对（MINOR_FIX）（2026-12-14 11:22:39 +09:00）

- **做了什么**：这次审的是您拍板 A 之后的新方案：把“类型的 == 是不是用户写的”这个判断放到一个公共模块里，检查器和验证器共用一份。方向是对的，但有一处会继续漏：一个类型同时有 trait 默认的 == 和一个同名的普通方法时，方案按“没有用户 ==”处理，可我实测 jrt 和 C99 运行时都会调用用户写的 ==，当前分支的验证器也确实把一个必然违例的程序证成了“已验证”。另外方案里检查器还留着一份自己的判定逻辑，没真正做到只有一份。所以退回重写一次设计卡，改法都很具体，不需要您再拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m34s · 测试耗时 0s · Token 3.99M（in 42 / out 20.8k / think 12.6k / cache 3.76M） · $2.83 · 23 轮
- **相关产出**：[docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 14：第 0 步：触点扫描与设计卡（2026-12-14 11:28:16 +09:00）

- **做了什么**：已按核对线的全部五项修订意见和两项答复完成了第 0 步结构设计卡修订，仍未改动任何实现代码。现在设计把检查器里原本的提供者与算符枚举整段下沉到中立模块里作为唯一实现：检查器通过回调注入原有匹配逻辑保证行为逐位不变，验证器则用同一枚举器产出不做固有遮蔽过滤的类型头级保守视图，并读入包含被导入模块实现文件的完整文件集合，从而同时守住运行期健全性并避开既有分歧。排查出的固有同名方法遮蔽特征默认体三方分歧和常量求值第三份扫描表已分别领号登记进台账 D477 与 D478，不留隐性遗留，可交核对线复核后进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 5m34s · 测试耗时 0s · Token 109.1k（in 70.2k / out 38.8k / think 10.0k / cache 4.74M） · 6 轮
- **相关产出**：提交 `bc3a85b7` · [docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 15：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-14 11:29:55 +09:00）

- **做了什么**：这一轮审的是退回后重写的设计方案。上次指出的五处都改到位了：判断“类型的 == 是不是用户写的”现在只有一份实现，检查器和验证器共用；验证器对“trait 默认 == 被同名普通方法遮住”这种情况改成保守拒绝，不会再把运行时会出错的程序证成正确；运行时与规范不一致的那处问题已单独登记，等您另行裁定。还剩几处小的工程细节（例如有一处顺带改动可能悄悄改变编译期求值行为，要求保持原样），已作为补充要求附上，直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m33s · 测试耗时 0s · Token 1.43M（in 12 / out 9.8k / think 4.1k / cache 1.38M） · $0.76 · 7 轮
- **相关产出**：提交 `8f3ce30c` · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 16：返工修改（第 2 轮）（2026-12-14 12:01:46 +09:00）

- **做了什么**：已按 Q1 决策 A 完成本轮返工：把“哪些类型有用户自定义相等比较”的提供者枚举下沉到中立语义层，由静态检查器和形式化验证器共用这一份逻辑，彻底删掉了形式化验证器里原本单独维护的扫描表，并针对 trait 默认体织入、固有同名方法遮蔽以及跨模块仅在实现文件里定义相等比较等边界全部收紧为安全拒绝并补齐了真实 Z3 锁定测试。重构后对 4563 个现有文件做新旧对照检查结果零差异，13 项纯单元测试、45 项真实 Z3 健全性测试、3 项定向撤回变异以及 50/50 全量回归和预检全部通过。排查过程中发现的“trait 默认体被固有方法遮蔽时检查器与运行期不一致”以及“编译期求值第三份副本待收敛”两项既有问题已分别登记台账交后续排期，本单待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m26s · 测试耗时 16m22s · Token 708.2k（in 660.9k / out 47.3k / think 13.0k / cache 18.51M） · 7 轮
- **相关产出**：提交 `3abae32e` · [docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md) · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 17：主控预检与全量回归（2026-12-14 12:07:35 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（50/50），已推送工作分支 orch/T-20261214-fvm-3a-aggregates-invariant-calls。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m45s
- **相关产出**：提交 `cb10f815`

#### 步骤 18：验收前合并基准并解冲突（1 个文件）（2026-12-14 12:09:29 +09:00）

- **做了什么**：这一步只是把最新的 develop 合进本单分支，为正式验收做准备，没有动任何代码。唯一冲突在编译器问题台账：develop 那边新登记了一条 C99 内存泄漏问题（D476），本单这边登记了两条“自定义相等”相关的问题（D477、D478）。三条编号不重复，我按编号顺序把它们全部保留，内容一字未改。合并后的各项一致性检查、类型检查和形式化验证测试都通过了，可以进入正式验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m50s · 测试耗时 0s · Token 2.33M（in 16 / out 3.4k / think 186 / cache 2.04M） · $2.73 · 9 轮
- **相关产出**：提交 `dd3931b4`

#### 步骤 19：主控 fuzz 缺陷基线分流（全部基线既有，不返工）（2026-12-14 12:20:30 +09:00）

- **做了什么**：新种子 382505002 报出的 1 个健全性缺陷在 merge-base 基线上同样复现，属基线既有，不占本单返工额度；已把逐条重放证据交给验收线查台账、登记或引用。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s

#### 步骤 20：独立返工复核（PASS_WITH_NOTES）（2026-12-14 12:28:28 +09:00）

- **做了什么**：这一单验收通过了。按您选的方案 A，“某个类型有没有自定义 ==”现在只在一处判定，检查器和形式验证共用这一份。前两轮发现的漏洞都堵上了。我另外加了跨模块、.jni 配对和同名类型的探针，也都没问题。还有两件事要知道：D477 那个遮蔽语义仍等您裁定；fuzz 报出的那 1 条缺陷是测试工具本身的老问题，与本单无关。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m56s · 测试耗时 11m1s · Token 7.16M（in 50 / out 24.6k / think 4.8k / cache 7.03M） · $2.91 · 28 轮
- **相关产出**：提交 `5162a605` · [docs/tests/2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md](../../../tests/2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md)（共 9 个探针文件） · [docs/tests/2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md](../../../tests/2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md) · [docs/handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md)

#### 步骤 21：合入本地 develop 并关闭（2026-12-14 12:28:30 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（ae7590af，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `ae7590af`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261214-fvm-3a-aggregates-invariant-calls · FVM-3a：聚合体 ADT、char 标量域、struct invariant 精确边界、模块化调用摘要、私有助手有界内联与 --tcb-report

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h6m（Agent 1h56m + 测试 1h10m）
- **累计 Token 与费用**：agy 2.48M · claude 33.21M ($18.06)
- **详细文档**：[任务日志](../../../log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md) · [交接单](../../../handoff/T-20261214-fvm-3a-aggregates-invariant-calls.md) · [详细流水](runs/T-20261214-fvm-3a-aggregates-invariant-calls.md)
- **需你留意的任务事项（共 15 项）**：
  - 规范灰区（建议入台账）：未显式标 pub 的 impl Trait for S 方法与 pkg 函数当前按私有不变式语义处理（不作为 struct invariant 边界），与中立层显式 pub 判据对齐，建议由验收线/排期评估是否入台账跟踪。
  - 按交接单要求继续保留 D474 返回点形参遮蔽失败关闭防线，不提前放宽。
  - 无需更新台账（交接单未点名既有台账编号；P-41 提案覆盖 FVM-1..FVM-4 全线且本单严格不改规范目录）。
  - 无需更新台账（交接单仅要求保留 D474 失败关闭防线，不关闭或改写 D474；P-41 提案覆盖 FVM-1..FVM-4 全线且本单严格不改规范目录）。
  - 规范灰区（建议入台账）：未显式标 pub 的 impl Trait for S 方法与 pkg 函数当前按私有不变式语义处理（不作为 struct invariant 边界），与中立层显式 pub 判据对齐，建议评估是否入台账跟踪。
  - 排查附带发现 sema/const_eval.ts:758 对 @operator("==") 使用带引号原串比较（x.text === "=="），因本单严禁触碰 compiler/src/sema/** 未越界改动，本单在 fv/adt.ts 中改经 core/operator_attr.ts#operatorOf 完整兜底，建议后续单排查 const_eval。
  - 按交接单要求继续保留 D474 返回点形参遮蔽失败关闭防线，且无需更新台账。
  - 新登记既有台账 D477（待用户裁定）：trait 默认体 @operator("==") 被无 @operator 的固有同名 fn eq 遮蔽时，静态检查器 IT-4 过滤与 jrt/C99 运行期调用默认体存在三方分歧，不在本单修复；fv 侧已通过省略 inherentCover 过滤保守失败关闭。
  - 新登记结构债台账 D478（开放）：sema/const_eval.ts#explicitEqTypes 与 decl_index.ts#constPrivateExplicitEq（按补充 A 保持逐位不动）待后续将 src/sema/user_eq.ts 纳入 lower_import_guard.ts 的 LOWER_ALLOWED_SEMA_FILES / NEUTRAL_SEMA_GUARDED_FILES 后统一收敛。
  - 合并解冲突清单：docs/ledger/compiler.md 的总览表和条目详情各有一处冲突，都是基准的 D476 与本单的 D477/D478 同时追加在同一位置造成的；取双方并集，按编号排序，没有改号也没有改写内容。
  - 本轮只做了合并；用户对 Q1 拍板选 A（把用户 Eq 判定下沉到中立层），实施线已按此返工（日志自报单元 13/13、Z3 45/45），待下一步正式独立验收复核。
  - fuzz 种子 382505002 的 1 条类型缺陷：最小化程序是 E0106-P32 变异“删除实参”后的 util.take()。用真实 CLI 复核，待验树和基线都报 E0346，判为 D364 同根的测试工具假阳性，已追加实例，不计入健全性缺陷
  - D477（IT-4 固有同名 eq 遮蔽 trait 默认体，三方分歧）仍待用户裁定；D478（const_eval 第三份 explicitEqTypes 结构债）仍开放。fv 在 D477 场景下按保守视图一律拒绝
  - fv 的保守取舍：同一类型头下只要有任一实例写了用户 ==，该头的所有实例都会被拒（例如 impl Eq for W<i64> 会让所有 W 实例都失败关闭）
  - 首轮的告知项仍然有效：fv 对跨模块函数调用一律失败关闭；regress 和 fuzz 不覆盖 fv 的健全性；trait 实现方法与 pkg 函数的不变式边界还有灰区；导入结构体入口的不变式假设没有记入 TCB
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·编码与自检】tools/preflight.ts 第 2 项三件套闭环核对 / 提示词仅要求在任务日志写“无需更新台账” / 交接单对 D474 仅声明“保留失败关闭防线、不提前放宽”被 extractNamedLedgerIds 误判为需更新台账，且 hasStructuredLedgerExemption 拒绝带自定义加粗前缀 `- **台账与提案更新说明**：无需更新台账（...）` 的行格式 / 改为独立结构化行 `- 台账闭环：无需更新台账：...` 后重跑 preflight 全部通过。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §1 文件边界禁止改 compiler/src/sema/**，铁律 2 要求单一真值源，E43 第 9 条又只允许 fv 导入 sema/core、不能导入 verify/**；“分量是否有用户 Eq”的权威判定在 verify/decl_check 里，在本单边界内既不能复用也不能下沉，实施方只能自建判定表导致漏判复发；复核轮按铁律 5 交用户裁定。
<!-- ORCH:END:human_summary -->
