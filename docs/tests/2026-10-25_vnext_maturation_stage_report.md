# vNext 存储域成熟化阶段报告（阶段 0–3）

> **日期**：2026-10-25
> **范围**：[vNext 存储域成熟化计划](../plan/archive/vnext_domain_maturation_plan.md) 阶段 0–3 的全部工作。
> **提交区间**：`33eaba2`（成熟化计划）至 `6874973`（14 号收敛回顾），共 55 个提交；规范与编译器改动 81 个文件。
> **撰写者**：实现者（Agent）。按 AGENTS.md §4 第 10 条，准出不以实现者自报为准——本报告供**独立评审**使用：§7 列出实现者最没把握的地方，§8 给出复验命令。
> **2026-10-26 勘误（独立评审后）**：[独立评审](./2026-10-25_vnext_maturation_stage_report.independent_review.md)经主线复核，新发现 🔴 4 / 🟠 10 / 🟡 6（台账 §A.15，处置见[处置计划](../plan/archive/stage_report_review_followup.md)）。本报告中“完成”“0 🔴”的口径据此更正如下，原文保留并就地加注：阶段 0 基本完成；阶段 1、2b、3 **主体工作完成，独立验收未通过**；2a 部分完成；next/02 的 0 🔴（13 号）与 next/03 R1–R7 的 0 🔴（06 号）分别被 IR-B1、IR-B2 推翻；next/04、05、07 维持候选，不升现行。
> **姊妹文档**：[14 号收敛回顾](../design/specs/tests/archive/14_vnext_convergence_review.md)（收敛数据与各卷门禁评估）；[缺陷台账](../design/specs/tests/defect_ledger.md)（逐条状态的唯一出处）。

---

## 0. 一页摘要

- **做了什么**：建立缺陷台账；补全 `Send` / `Sync` 封闭判定、错误载荷平凡值化、文法缺口与所有权细则（阶段 1）；完成 gc 根枚举修复，回收路线并列候选待实测（2a）；handle 批量裁定（2b）；arena / `new stack` 四轮裁定、并发批量裁定、附录 C 全卷重跑、子任务错误与 `ErrorTrace`（阶段 3）。
- **结果**：next/04、next/05、next/07 由草案升为候选；next/02 推演修订后 0 🔴；增量推演 07–12 号全部 0 🔴。
- **未完成**：gc 回收路线（3 个 🔴 未关，等原型）；next/01 traits 未开始成熟化；阶段 4 跨域 / FFI 未开始。
- **编译器**：只做语法同步（`RcheckStmt`、`ArenaArgs` 两条产生式，产生式 130 → 132）与诊断注册表同步；vNext 语义检查按 2026-10-25 裁定推迟。

## 1. 阶段进度

| 阶段 | 状态 | 主要产出 |
| :--- | :--- | :--- |
| 0 台账与清障 | 完成 | 缺陷台账（六份推演 + 审计余项 + 各卷待决，逐条对照现行文本） |
| 1 基础层 | 完成（勘误：主体完成，验收未通过——`01/🟠-4` 仍为 P1 未修、SI-14 部分） | 1B 结构归纳全类型核查（05 号）；1A `Send` / `Sync` 封闭判定；错误载荷限定平凡值；错误类型补充（`message`）；1C 文法缺口；1D 所有权细则；规范目录重组 V2 |
| 2a gc | 部分 | 根枚举修复 R1–R7（06 号推演复推 0 🔴）；回收路线 A–E 并列于 next/03 附录 C，**待 C99 多路线原型实测后裁定** |
| 2b handle | 完成（勘误：主体完成，验收未通过——A-14 待 2a；IR-B3、IR-M5） | 统一句柄表、失败返回 `HandleError`、普通对象运行期借用通道（07 号推演 0 🔴） |
| 3 arena / new stack / 并发 | 完成（勘误：主体完成，验收未通过——IR-B1、IR-B4、arena 矩阵 🔬 与多品牌未决） | 3A arena 第七～十轮 + `new stack`（08–10 号）；3B 并发批量裁定（11 号）；3C 附录 C 重跑（13 号）；3D 子任务错误与 `ErrorTrace`（12 号） |
| 4 跨域 / FFI | 未开始 | — |
| 5 跨卷收口 | 未开始 | — |

## 2. 裁定总表

“来源”一栏：**用户提出** = 设计方向由用户提出；**用户裁定** = 在候选中由用户选择；**按建议** = 用户同意实现者的建议。

### 2.1 阶段 1（基础层）

| 主题 | 结论 | 来源 | 落点 |
| :--- | :--- | :--- | :--- |
| `Send` / `Sync` | 封闭判定表（每类类型构造一行）；三个否定来源（视图、域绑定、`raw`）优先于结构归纳；“`Send` 是许可，不是传递方式”；`ContainsManaged` 退役 | 按建议 | next/02 §5.1，[提案](../plan/archive/send_sync_completion_proposal.md) |
| 错误载荷 | 寄存器载荷限定 `TrivialCopy ∧ Send` 且 ≤ 8B；`String` / `literal` 字段进节点；变体消息 `= "…"`、`message()` / 不可覆写的 `format()` | 用户提出 + 按建议 | core/04 §2，[提案](../plan/archive/error_payload_plain_value_proposal.md)、[补充](../plan/archive/error_type_refinements_proposal.md) |
| 文法缺口（1C） | `StaticDecl`、`AttributeList`、`FnTypeParam`、类型实参 `!`、闭包参数等；删 `CallExpr` 死产生式；引用闭合校验（规则 ⑤） | 用户逐项裁定 | next/00 附录 A |
| 所有权细则（1D） | `for` 两处 `own` 组合、`E0208` / `E0214` 界定、`copy` 捕获边界、可反驳模式 `E0320` 等 | 用户逐项裁定 | core/02，[提案](../plan/archive/ownership_details_proposal.md) |
| 目录重组 V2 | 删 `mvp/`，MVP 只作范围索引；卷首成熟度行；目录不代表成熟度 | 用户裁定 | specs/README.md |

### 2.2 阶段 2a（gc，部分）

| 主题 | 结论 | 来源 | 落点 |
| :--- | :--- | :--- | :--- |
| 根枚举 | R1–R7：安全点活跃集公理、复合根宿主扩充、闭包环境与擦除类型 `trace_fn`、逐变量“先析构后摘根”、两遍清扫、冷纤程登记、`ThreadLocal` 禁托管引用（`E0713`） | 按建议 | next/03 §1.1、§3、§6.4、§7；06 号推演 |
| 回收路线 | A 修补 / B 逃逸位 / C 纯追踪 / D 统一 RC / E 延迟 RC 并列，**不裁定**，待原型实测 | 用户裁定（暂缓） | next/03 附录 C |

### 2.3 阶段 2b（handle，[裁定单](../plan/archive/handle_batch_decisions.md)）

| 主题 | 结论 | 来源 |
| :--- | :--- | :--- |
| 池结构 | 每域一张统一句柄表，表项 `{ptr, gen, type_id, borrow}`，对象单独分配、`invalidate` 即时回收、表项跨类型复用 | 用户提出（方案二） |
| 失败语义 | `get` / `get_mut` / `invalidate` 先校验后改状态，失败返回 `HandleError.{Invalid, Borrowed}` | 用户提出 |
| 普通对象通道 | `rcheck(x, …) {}` 上下文关键字；guard 可经 return / 容器 / 闭包 / `.await` 逃逸（须 `@safe`）；逃逸后根对象的析构 / 移交 / `mut` 改写运行期检查 | 用户裁定 |
| 堆对象侧计数载体 | 侧表 / 类型头部计数字并列为实现候选；源码不要求类型标记，检查范围由跨模块“运行期借用类型集”决定 | 用户裁定 |
| 其余 A-1～A-15 | u32 位宽、null = `u32::MAX`、guard 布局不进规范、两通道检查常开、`WorkStealing` 经 `AllocHandle` 拦截等 | 按建议 |

### 2.4 阶段 3A（arena 与 `new stack`，[裁定单](../plan/archive/arena_stack_batch_decisions.md)）

| 轮 | 结论 | 来源 |
| :--- | :--- | :--- |
| 七 | 取消单独控制块，元数据入首块头部，域销毁后只留 8B 表项（gen 饱和退役）；派生借用 = 普通对象运行期借用特例（根对象 = 域）；不带品牌的 `arena T` 逃逸须 `@safe`，所有者必然先死报 `E0322`；arena 表挂执行载体 | 用户提出 / 裁定 |
| 八 | 运行期借用只读化：非平凡 arena 对象创建后只读；平凡对象经 `arena(mut) T` 可写、不可取视图；容器冻结进 arena；`rcheck` 只产生读借用；handle 保留 `get_mut` | 用户提出 |
| 九 | `ArenaStorable = ¬NeedsDrop ∧ ¬GcTrace`，域销毁不运行用户代码，arena 与 gc 解耦（`E0327`） | 用户提出 |
| 十 | 文本用 `arena str`（24B，创建复制一次、子串零拷贝）；否决 `String` `0b11` 用于 arena | 用户提出备选 |
| `new stack` | 切片不可扩容；帧栈可扩容（64 位虚拟保留 / 32 位按页）；`async fn` 挂起点前回拨标记 | 用户裁定 |

### 2.5 阶段 3B / 3C / 3D（并发，[3B 裁定单](../plan/archive/concurrency_batch_decisions.md)、[3D 提案](../plan/archive/subtask_error_and_trace_proposal.md)）

| 主题 | 结论 | 来源 |
| :--- | :--- | :--- |
| effect 标签 | `Sync` 更名 `Lock`（特征 `Sync` 不变），残留为推导诊断事实 | 按建议 |
| 死锁诊断 | `AsyncMutex` 进生产等待图（节点：线程 / 纤程）；非锁等待的环归仿真层“全体阻塞”判据 | 按建议 |
| `E0712` | 静态规则，不看 `String` 运行期态 | 按建议 |
| `mut` 形参 | `async fn` 全出口（含取消）写回——推翻 02 号推演原建议 | 按建议 |
| 通道 | `Channel<T: Send>` / 域绑定的 `LocalChannel<T>` | 按建议 |
| `spawn_parallel` | 闭包字面量；`own` 捕获须 `Send`，只读借用须 `Sync`，禁 `mut` | 按建议 |
| 投递入口（3C C-1） | `fiber.spawn_local`（当前上下文）/ `SyncContext.spawn`（帧 `Send`）/ `WorkPool.spawn_parallel`（帧 `Send` + 推导集限制） | 用户裁定 |
| 取消（3C C-5） | 结构化：任务树隐式传播；非结构化：`CompletionFuture.cancel()`；上下文关闭协议 | 按建议 |
| 子任务错误（3D） | `fiber.scope` 首个错误胜出、次生错误诊断事件；`spawn_*` 返回 `CompletionFuture`，未观察错误默认写诊断事件并继续 | 按建议 |
| `ErrorTrace`（3D） | 执行上下文 K 层 × N 帧定长、不分配、不进错误值；嵌套 `catch` 分层；存储后再抛开始新轨迹 | 按建议（用户给出约束） |

## 3. 语言表面变化汇总

| 类别 | 新增 / 变更 |
| :--- | :--- |
| 关键字 | 保留字仍 49；新增上下文关键字 `rcheck`（另有阶段 1 的 `some` / `ok` / `err` / `async` / `static`） |
| 文法产生式 | `RcheckStmt`（deferred）、`ArenaArgs = "mut" [ "," Brand ] \| Brand`；阶段 1C 若干；共 132 条 |
| 类型形态 | `arena(mut) T` / `arena(mut, 'a) T`（仅平凡类型）、`arena str`；`handle T` 改为 `{idx: u32, gen: u32}` |
| 标准库签名 | `HandleError`；`CompletionFuture.cancel`；`fiber.spawn_local` / `current_context` / `default_pool` / `check_alive`；`SyncContext.spawn`；`WorkPool.spawn_parallel`；`Channel` / `LocalChannel`；`AsyncMutex.lock` 返回 `! SyncError`；`fiber.scope` 闭包 `-> void ! AnyError`；`TaskError.{ContextClosed, NoContext}`；`format_with_trace` |
| 诊断码（本期新增） | `E0321_BRAND_MISMATCH`、`E0322_ARENA_REF_OUTLIVES_DOMAIN`、`E0323_ARENA_MUT_NON_TRIVIAL`、`E0324_ARENA_WRITE_THROUGH_READONLY`、`E0325_ARENA_BORROW_OF_TRIVIAL`、`E0326_RCHECK_MUT_BORROW`、`E0327_ARENA_TYPE_NOT_STORABLE`；注册表现 89 码 |
| 诊断码改名 | `E0709_MASKED_LOCK_ESCAPE`、`W0710_EXTERNAL_CALL_UNDER_MASKED_LOCK`（旧名登记为退役名） |
| panic 名 | 新增 `RUNTIME_BORROW_VIOLATION`、`ARENA_STALE_ACCESS`、`ARENA_BORROW_VIOLATION`、`STACK_ALLOC_FAILED`；退役 `HANDLE_BORROW_VIOLATION`、`HANDLE_STALE_INVALIDATE` |
| 推导诊断事实 | `AllocHandle`、`AccessDomainLocal`、运行期借用类型集、残留 `Lock` |

## 4. 删除或简化的机制

| 机制 | 处置 | 原因 |
| :--- | :--- | :--- |
| 每类型一池、物理回收延迟到池销毁 | 删 → 统一句柄表、即时回收 | 池内存滞留（H-2） |
| handle 违约 panic | 改为返回错误 | 先校验后改状态，失败无半改状态 |
| arena 控制块永久残留 | 删 → 8B 表项 | 残留无上界（AR-2） |
| arena 写者协议、扩容 / Spill 协议、提前 `drop` 幂等摘除 | 删 | 只读化（第八轮） |
| arena 清理链、`in_finalizer`、`gc` 追踪链与复合根 | 删 | `ArenaStorable`（第九轮） |
| `CancelToken` 值 | 删 → `fiber.check_alive` | 隐式任务树传播 |
| `SyncContext.spawn_local`（任意句柄同域投递） | 删 → `fiber.spawn_local` | 跨域缺口（C-1） |
| `race_first` / `settle_all` | 移出规范 | 归标准库 |

## 5. 验证证据

| 项 | 结果（2026-10-25 本报告提交时） |
| :--- | :--- |
| 编译器测试 8 套件（c1_gate / grammar / lexer / naming / parser / sema / diagnostics / surface） | 全部通过（parser 30 例，新增 `ArenaArgs` 正反例）。勘误：仅在 Linux 上实测；Windows 上 diagnostics 第 4 项因路径分隔符失败（IR-M10，2026-10-26 `6fc54fa` 修复） |
| `grammar-check` / `diag-check` / `attr-check` | 通过；132 产生式；89 码 / 8 别名 / 8 panic 名；10 属性 |
| seed_10 | 0 失败 |
| `spec_audit` | D1 8 / D2 0 / D3 3 / D3f 24 / D4 68 / D5 107（会话开始时 D5 177）。勘误（IR-N5）：这些数字不是成熟证明——D2 0 只说明诊断注册与引用一致；D3 同时含解析与语义失败；D3f 是带诊断的片段数；D4 / D5 是关键词原始命中，D5 含已解决文字 |
| 纸面推演 | 05、06、07–13 号；增量推演 07–12 号全部 0 🔴；13 号修订后 0 🔴（勘误：均为实现者自推；独立评审另发现 IR-B1–B4） |

## 6. 已知问题与未决

1. **gc**：03/F-1 🔴、SI-6 🔴、审计 🔴-3 及 03/F-2、F-3、SI-7 未关，等回收路线；handle 的 A-14（载荷中 `gc` 字段的析构）随之；
2. **next/01 traits**：01/🟠-1～4、审计 🟠-6 等 T 阶段条目从未处理，是并发与 gc 的上游；
3. **阶段 4**：next/06 附录 A 12 条、core/00 附录 B 第 1、5 条；
4. **编译器缺口**：next/04 §4.2 `link` 示例在现行语义层报 `E0106`（MVP 语义层不认 `arena(mut)` 写权限）——vNext 语义检查推迟，已登记日志；
5. **文档债务**（14 号回顾 §3）：next/05、next/07 页首验证状态过时；core/00 矩阵残留 A-8 🔬；next/04 附录 D 多品牌未决项未登记台账；next/04 逐轮裁定史未合并；
6. **已接受边界**（规范中明示，评审可质疑是否可接受）：同类型句柄表项 gen 回绕后串台；多个 `arena(mut)` 副本在 `mut self` 期间改写同一对象；`ErrorTrace` 嵌套超 K 层不可用、存储后再抛丢失原轨迹；`WorkStealing` 下“首个错误”不确定。

## 7. 建议的评审重点（实现者最没把握处）

| # | 位置 | 疑点 |
| :-: | :--- | :--- |
| 1 | next/04 §4.2“参数直通返回时计数交接” | 被调方局部析构后释放、调用方对实参域取计数——“两者之间无用户代码”是否对所有调用约定成立（内联、尾调用、`?` 提前返回）；保守持有是否造成可观察的误报 abort |
| 2 | next/04 §4.2 平凡对象“只读使用按值复制” | 大的平凡对象（如 `[4096]u8` 字段）只读调用时的复制成本；与 core/02“默认只读借用传参”的统一性 |
| 3 | next/04 §6.5 `arena str` | 24B 与 `arena T` 16B 不同形；品牌字段 16B；读取得 `str` 视图并持计数——视图经参数直通返回时与第 1 条交接规则是否一致 |
| 4 | next/05 §2.2 失败返回错误 | “先校验、后改状态”在析构钩子重入（钩子内对同一表项操作）时是否仍成立 |
| 5 | next/02 §1.3 `mut` 形参全出口写回 | 写回发生在被调方帧销毁前、(a′) 之后——与帧固定、父帧析构顺序的交互 |
| 6 | next/02 §4 规则 5 只读借用放宽 | 安全性依赖“帧固定 + 取消时等运行中子任务结束”；若子任务永不到达挂起点（死循环），父帧取消无限等待——是否需要写明 |
| 7 | next/02 §2.3 投递入口分流 | `SyncContext` 与 `WorkPool` 两种句柄是否覆盖全部宿主场景（如 Wasm 单线程、嵌入式无线程池） |
| 8 | core/04 §2.5 `ErrorTrace` | “原样再抛”的语法判定（沿 `own` 移交链）是否有反例；K = 2 是否过小 |
| 9 | next/04 第九轮 `ArenaStorable` | 禁 `String` / `heap` 后，常见 AST / IR 写法是否都能表达（文本用 `arena str` 或源码视图、拥有资源放 arena 外） |
| 10 | 全局 | 增量推演只覆盖改动；next/04、next/05、next/07 升现行前是否需要全卷独立复审（14 号回顾建议需要） |

## 8. 复验步骤

```bash
cd compiler
N=$(ls ~/.vscode-server/bin/*/node | head -1)   # 或任意 Node v24
for t in c1_gate grammar lexer naming parser sema diagnostics surface; do $N tests/$t/run_tests.ts | tail -1; done
$N src/jenny.ts grammar-check && $N src/jenny.ts diag-check && $N src/jenny.ts attr-check
for f in $(find ../benchmarks/seed_10 -name '*.jn' -o -name '*.jni'); do $N src/jenny.ts check $f >/dev/null || echo "FAIL $f"; done
$N tools/spec_audit.ts | grep '^## D'
```

逐条核对：台账中每个“已修”条目的“证据 / 说明”列指向规范位置，可抽查条文是否与描述一致。

## 9. 文件索引

| 类别 | 文件 |
| :--- | :--- |
| 计划 | [成熟化计划](../plan/archive/vnext_domain_maturation_plan.md)、[handle 裁定单](../plan/archive/handle_batch_decisions.md)、[arena / new stack 裁定单](../plan/archive/arena_stack_batch_decisions.md)、[并发裁定单](../plan/archive/concurrency_batch_decisions.md)、[子任务错误与 ErrorTrace 提案](../plan/archive/subtask_error_and_trace_proposal.md)、[gc 路线分析](../plan/archive/gc_structural_route_decision.md) |
| 推演 | [specs/tests/](../design/specs/tests/)（05–14 号为本期） |
| 日志 | [docs/log/](../log/) 中 2026-10-25 的 handle、arena / new stack、并发、3C、3D 各篇 |
| 规范 | [specs/README.md](../design/archive/v0.2-working-specs/specs/README.md)（成熟度汇总）；本期改动集中在 next/02、next/03、next/04、next/05、next/07、core/00、core/04 |
