# 提案：Send / Sync 判定补全（vNext 成熟化 1A）

> **状态**：**已拍板并落地**（2026-10-25）。
>
> **拍板结论**（用户 2026-10-25）：Q1 `ContainsManaged` 退役；Q2 由[错误载荷提案](./error_payload_plain_value_proposal.md)消解，`AnyError` 恒 `Send ∧ Sync`；Q3 不支持用户自定义“要求可发送闭包”的 API；Q4 `raw T` 默认 `¬Send ∧ ¬Sync`，豁免随阶段 4；Q5 `fn[copy v]` 捕获视图报 `E0225`。另：用户要求把“`Send` 是许可、交出方式由 `own` 决定”写进规范（next/02 §5.1 判定原则第 3 条）。
> **计划**：[vNext 存储域成熟化计划](../vnext_domain_maturation_plan.md) 阶段 1 切片 1A。
> **依据**：[02 并发推演](../../design/specs/tests/02_concurrency_dry_run.md) F-01 / F-02 / F-03 / F-15；[05 结构归纳全类型核查](../../design/specs/tests/05_structural_induction_coverage.md) SI-1、SI-1′、SI-2、SI-3、SI-4、SI-5、SI-9、SI-10、SI-11、SI-12、SI-14；core/00 附录 B 第 2、7 条。
> **层级**：L0（跨线程 / 跨域拦截是静态硬保证，MVP Q2 裁定）。

---

## 1. 问题

next/02 §5.1 用五路规则判定 `Send` / `Sync`：基例名单、`heap U`、`gc` 族、聚合、擦除类型。核查（05 号）确认它是**正向枚举 + 默认放行**：

1. **视图漏判**（SI-1，🔴）：`str` / `[]T` / 栈闭包不在任何一路，按位宽读成“两个标量的聚合”就会判为 `Send`，跨线程 UAF。规范自带示例 `async fn fetch(url: str)` 的帧恰好含 `str`。
2. **否定标记无基例**（SI-1′，🔴）：`handle`、`borrow` 族、`arena` 族、`BumpArena` 的 `!Send` 写在 core/00、next/04、next/05，但 §5.1 没有对应规则，结构归纳会把这些标量 / 指针聚合误判为 `Send`；它们都没写 `Sync`。
3. **`Sync` 只写了“同理”**（SI-5）：`heap U` 等构造器无 `Sync` 规则，`Sync` 的语义和使用点也没有定义。
4. **`shared(mode) U` 自相矛盾**（SI-4）：基例无条件 `Send ∧ Sync`，同节又要求 `Send(U) ∧ ¬ContainsManaged(U)`；只读和读写锁模式让多个线程同时读 `U`，还需要 `Sync(U)`。
5. **`ContainsManaged` 无定义**（SI-3）：五处引用，没有一处定义。
6. **容器、`AnyError`、栈 `dyn`、`String` 原子性**（SI-12、SI-9、SI-10、SI-11）各缺一条。
7. **`Send` 约束无文法落点**（02/F-03）：§5.1 的擦除类型放行条件要求“接收方签名显式声明 `Send` 约束”，现有文法写不出来。

## 2. 取舍（AGENTS.md §4 第 1 条）

- **A（心智负担）**：不增加任何用户标注。`Send` / `Sync` 仍全部由编译器推导；新增的只是规则条文。
- **B（静态安全）**：增强。改为**封闭判定**：每种类型构造都有点名规则，未点名的构造是规范缺陷，编译器不得按最宽规则放行。
- **C（零成本）**：不涉及。唯一的运行期相关项是 `String` RC 原子增减，它已是 next/02 的现行裁定，本提案只回填 MVP 文本。

## 3. 规则草案（拟替换 next/02 §5.1）

### 3.1 判定原则

1. **封闭**：下表对每一类类型构造给出 `Send` 与 `Sync` 的规则；新增类型构造必须同批补行。实现遇到无规则的构造报内部错误（规范缺口），不得默认放行。
2. **三个否定来源**，优先于一切结构归纳：
   - **视图**：`IsView(τ) ⇒ ¬Send(τ) ∧ ¬Sync(τ)`。视图无 retain，离开源所在的帧即悬垂；同域内借给子任务走 `fiber.scope` / `spawn_local` 的既有协议，不损失表达力。
   - **域绑定**：值的有效性依赖其所属堆域里的非原子结构（对象头计数、池、控制块、复合根链表）。内建名单见 3.2 第 3 行，`⇒ ¬Send ∧ ¬Sync`。
   - **外来指针**：`raw U ⇒ ¬Send ∧ ¬Sync`（默认）。显式担保豁免的机制随 FFI 专章（阶段 4）定义。
3. **`Send` 是许可，不是传递方式**：`Send(τ)` 只回答“`τ` 的值能否交给另一个域”，不规定怎么交。怎么交由执行点的参数模式决定：内建投递入口一律接收 `own`（`spawn_parallel(own fiber)`、`complete_ok(own self, own val: T)`），于是按值的特征走现行 `own` 规则——`UniqueMove` 是所有权移交（发送方绑定置 `Moved`，堆对象本身不搬、不拷贝，只交出指针）；`TrivialCopy` 按位复制；`SharedValue` 是零计数移动（core/02 §1）。发送方想保留一份时，先赋值得到副本（`String` / `shared` 为原子 retain），再 `own` 交出副本。没有隐式深拷贝。
4. **`Sync` 的含义**：`Sync(τ)` 指同一个 `τ` 值可以被多个线程**同时只读访问**。Jenny 没有共享引用，`Sync` 只在语言自己让多个线程共享同一个值的位置被要求：`shared(readonly) U` 与 `shared(rwlock) U` 的载荷（3.2 第 7 行）、全局 `static` 常量。`Send` 与 `Sync` 分别判定，互不蕴含。

### 3.2 判定表

| # | 类型构造 | `Send` | `Sync` |
| :-: | :--- | :--- | :--- |
| 1 | 标量、`bool`、`char`、`literal`、`String` | 是 | 是（`String` 的前提：`0b01` 态 RC 原子增减，回填 core/01 §3.2） |
| 2 | 视图：`str`、`[]T`、`fn(A) -> B`（栈接口与栈闭包）、`dyn Trait` / `mut dyn Trait`（栈胖指针）、含视图字段或载荷的聚合 | 否 | 否 |
| 3 | 域绑定：`gc U`、`gc? U`、`gc(weak) U`、`gc fn`、`gc dyn Trait`、`handle U`、`borrow U`、`borrow(mut) U`、`arena U`、`arena('a) U`、`BumpArena`、`BumpArena<'a>` | 否 | 否 |
| 4 | `raw U` | 否（默认，豁免机制见阶段 4） | 否 |
| 5 | `heap U`、`heap? U` | `⟺ Send(U)` | `⟺ Sync(U)` |
| 6 | 聚合与和类型：struct、元组、`[N]T`、enum、`T?`、`T ! E`、具名 `error` | 全部字段 / 元素 / 变体载荷均 `Send` | 全部均 `Sync` |
| 7 | `shared(readonly) U`、`shared(rwlock) U` 及其 `weak` | `⟺ Send(U) ∧ Sync(U)` | 同左 |
| 7′ | `shared(mutex) U` 及其 `weak` | `⟺ Send(U)` | 同左 |
| 7″ | `shared(atomic) U` | 是（`U` 限原子可用标量，next/00 §1.7.1） | 是 |
| 8 | 标准库白盒容器：`Vec<T>`、`SlotBuf<T>`、`VecDeque<T>`、`HashMap<K, V>`、`LruCache<K, V>` | 按类型实参：`Send(T)`（`HashMap` 为 `Send(K) ∧ Send(V)`）；内部缓冲指针不参与判定 | 按类型实参的 `Sync` |
| 9 | 擦除类型：`heap fn(A) -> B`、`heap dyn Trait` | 默认否；在内建投递入口（3.3）的构造点逐个检查捕获项 / 具体类型，全部 `Send` 则放行 | 否（独占值，不被共享） |
| 10 | `Fiber<T ! E>` | `⟺ Send(<Fn>_Frame)`，帧类型按第 6 行归纳其活跃变量 | 否 |
| 11 | `AnyError` | 载荷类型被擦除，类型层不可判定；在跨域汇聚点按**推导出的可能载荷集**判定（§7 Q2） | 同左 |
| 12 | 泛型形参 `T` | 定义处只有声明了 `T: Send` / `T: Sync` 约束才可当作满足；实例化处检查 | 同左 |
| 13 | `FiberScope` | 不可持有（next/02 §4 规则 2），不出现在跨域位置 | — |
| 14 | `CancelToken`、`CompletionSender`、`CompletionFuture` | 本提案不定，转阶段 3（SI-13） | — |

### 3.3 约束与静态执行点

- **内建投递入口是静态执行点**：`spawn_parallel`、通道 `send`、`complete_ok` / `complete_err`、跨域错误汇聚点（next/02 §1.5 第 4 条）。编译器在这些位置检查实参（及擦除类型的构造点）满足 `Send`，不满足报 `E0704`。这是现行 next/02 §2.3 的做法，本提案只把“接收方签名显式声明约束”的要求改为“入口是编译器点名的执行点”。
- **`Send` / `Sync` 作泛型约束**：`<T: Send>` / `<T: Sync>` 按内建标记特征处理，由编译器推导，用户不能实现或否定它们。这让用户写“接收可跨线程数据”的泛型 API（`fn post<T: Send>(own msg: T)`）。
- **用户自定义“要求可发送闭包”的 API**：需要在函数接口类型上挂约束，现有文法写不出来。本提案不解决，见 §7 Q3。

### 3.4 `ContainsManaged` 退役

在上表下，所有域绑定类型与含域绑定成员的类型都已 `¬Send`。现行引用 `ContainsManaged` 的三处用途：
- `shared(mode) U` 的前提；
- 全局 `static` 的允许内容；
- 跨域错误载荷拦截。

三处在新规则下都可以改写为 `¬Send`，而且更严：现行 `ContainsManaged` 按字面只覆盖托管引用，漏掉了 `handle` 与 `arena`。提议删除该谓词，各处改写为对应的 `Send` / `Sync` 条件（§7 Q1）。

### 3.5 视图与四特征（core/02 §1 补注）

视图与四特征正交：视图值赋值按位复制，得到同源的新视图（`Origin` 不变，core/03 §2），不属于 `TrivialCopy` / `UniqueMove` / `SharedValue`。推论：
- `fn[copy v]`（`v` 为视图）不满足“`TrivialCopy ∨ SharedValue`”，报错；
- 捕获视图写借用捕获 `fn[v]`。

现行规范对 `[copy k]` 的特征违规没有指定诊断码，拟在注册表新登记一个码（§7 Q5）。

## 4. 纸面推演

| # | 场景 | 现行规则 | 新规则 | 结论 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `async fn fetch(url: str)` 的 `Fiber` 交给 `spawn_parallel`（02/F-01 原例） | 帧含 `str`，`Send(str)` 无定义，可能被读成标量聚合而放行 | 第 10 行 → 帧第 6 行 → `str` 第 2 行，`¬Send`，报 `E0704` | 成立 |
| 2 | `new heap fn[copy h]` 捕获 `h: handle Session` 交给 `spawn_parallel`（02/F-02 原例） | `handle` 是标量聚合，误判 `Send` | 第 9 行构造点检查捕获项 → `handle` 第 3 行 `¬Send`，报 `E0704` | 成立 |
| 3 | 发送 `Vec<String>` / `Vec<handle T>` | 按实现字段归纳，结论取决于内部缓冲指针怎么判 | 第 8 行：`Vec<String>` 可发送；`Vec<handle T>` 不可 | 成立 |
| 4 | `new shared Config { … }`，`Config` 含 `handle` 字段 | 基例无条件 `Send ∧ Sync`；`¬ContainsManaged` 按字面不拦 `handle` | 第 7 行 `Send(Config)` 假，报 `E0704` | 成立（现行有漏洞） |
| 5 | `shared(mutex) Account`，字段均为 `String` / 标量 | 放行 | 第 7′ 行 `Send(Account)` 真，放行；只读共享另需 `Sync(Account)`，同样为真 | 无误拒 |
| 6 | `heap Doc`（`Doc` 含 `arena('a) AstNode` 字段）作为 `spawn_parallel` 捕获项 | `arena` 无规则 | 第 5 → 6 → 3 行 `¬Send` | 成立 |
| 7 | `Fiber` 帧持有 `BumpArena` 局部 | 无规则 | 第 3 行 `¬Send` | 成立 |
| 8 | `static TABLE: shared(rwlock) Registry`，`Registry` 含 `raw u8` 字段 | `raw` 无规则 | 第 4 行 → 第 7 行不满足，报 `E0704` | 成立 |
| 9 | `fn post<T: Send>(own msg: T)` 以 `T = str` 实例化 | 约束无语义 | 第 12 行实例化处检查，第 2 行 `¬Send`，报错（报在实例化点，与 `E0305` 同一做法） | 成立 |
| 10 | `.await?` 汇聚子纤程的 `AnyError`，可能载荷含 `gc Node` | §1.5 第 4 条按“载荷类型”拦截，但 `AnyError` 擦除了类型 | 第 11 行按推导的可能载荷集判定，含 `gc` 即报 `E0704` | 成立（依赖 Q2 选 a） |
| 11 | next/02 §10 正例 1：`s.spawn_parallel(new heap fn[own p]() -> void { … })`，`p: heap Packet` | 放行 | 第 9 行构造点：`Send(heap Packet) ⟺ Send(Packet)`，字段为标量，放行 | 无误拒 |
| 12 | next/02 §6.1 模式 1：`shared AppConfig`（字段 `String` / 标量）跨线程只读 | 放行 | 第 7 行 `Send ∧ Sync(AppConfig)` 真 | 无误拒 |
| 13 | `fiber.scope` 子任务借用父帧局部（`spawn_local`） | 同域，不检查 `Send` | 不变：`spawn_local` 不是跨域执行点 | 无误拒 |

13 个场景全部按新规则得到确定结论：危险场景 10 个全部拒绝，合法场景 3 个（第 5、11、12 行）不误拒。第 10 行依赖 Q2。

## 5. 影响范围

| 卷 | 修改 |
| :--- | :--- |
| next/02 | §5.1 整节替换为 §3；§5.2 `static` 分流与 §1.5 第 4 条、§2.1 同域不变式改写 `ContainsManaged`；§2.3 投递入口措辞；§6 `shared` 前提 |
| next/00 | §1.7.1 组合矩阵 `shared` 列与 §1.7 “不在本节”说明中的 `ContainsManaged` |
| next/01 | `Send` / `Sync` 作为内建标记特征出现在约束位置的说明 |
| next/04 / next/05 | §7 / §5.1 的 `!Send` 条文改为引用 next/02 判定表第 3 行，补 `¬Sync` |
| next/06 | §B.4 `raw T` 基例改为引用判定表第 4 行，保留豁免机制待定 |
| core/00 | §7.1 改写；附录 B 第 2、7 条关闭 |
| core/01 | §3.2 补 `0b01` RC 原子增减前提 |
| core/02 | §1 补视图与四特征正交注；§4.6 `[copy k]` 违规诊断码 |
| core/03 | §1.1 视图清单补 `dyn Trait` / `mut dyn Trait` |
| next/08 注册表 | 新码（Q5）；`E0704` 判定列改引判定表 |
| 台账 | 关闭 02/F-01、F-02、F-03（部分）、F-15，SI-1、1′、2（特征归属部分）、3、4、5、9、10、11、12、14（约束落点部分），core/00 附录 B 第 2、7 条 |

编译器：`Send` / `Sync` 属语义检查，按 2026-10-25 裁定推迟；本提案不改文法。

## 6. 不做

- 用户手写 `Send` / `Sync` 实现或否定标记；
- `raw T` 的担保豁免机制（阶段 4）；
- `CancelToken` / `CompletionSender` / `CompletionFuture` 的判定（阶段 3）；
- 函数接口类型上的约束文法（Q3 选 a 时转入长期）。

## 7. 待裁定

| # | 问题 | 选项 | 建议 |
| :-: | :--- | :--- | :--- |
| Q1 | `ContainsManaged` 去留 | (a) 退役，各处改写为 `Send` / `Sync` 条件；(b) 保留并给出定义 | **(a)**：新规则下它与 `¬Send` 重合，保留会形成两套判定，现行定义还漏掉了 `handle` / `arena` |
| Q2 | `AnyError` 的 Send 判定 | (a) 在跨域汇聚点按推导出的可能载荷集判定，复用 effect 推导与编译产物元数据通道；(b) `AnyError` 一律 `¬Send`，跨域只能传具名错误；(c) 禁止把载荷含域绑定类型的错误擦除为 `AnyError` | **(a)**，判定机制细节随阶段 3 的子任务错误回传设计一并写定：跨线程传 `AnyError` 的主场景是并行子任务失败后把错误交回父任务（`join_all` 抛出首个错误，next/02 §4 规则 6；`SyncContext.spawn_parallel` 的纤程类型为 `Fiber<void ! AnyError>`），其次是 `CompletionSender<T ! AnyError>` 跨上下文 `complete_err`。(b) 会让并行子任务的失败无法回到父任务；(c) 与 next/03 允许 `gc` 载荷的裁定冲突。注意：`fiber.scope` 的 `spawn_parallel` 现收 `heap fn() -> void`，子任务没有错误通道，与规则 6 矛盾（台账 SI-15，阶段 3） |
|  | **Q2 更新（2026-10-25）**：用户提出错误载荷限定为平凡值，已另立[错误载荷提案](./error_payload_plain_value_proposal.md)。该提案拍板后 `AnyError` 恒 `Send ∧ Sync`，判定表第 11 行随之改写，本题撤销 |  |
| Q3 | 用户自定义“要求可发送闭包”的 API | (a) 暂不支持：跨线程派发只经内建入口，用户泛型 API 用 `<T: Send>` 传数据；(b) 本阶段为函数接口类型设计约束文法 | **(a)**：不新增文法，需求出现后再立提案 |
| Q4 | `raw T` 默认判定 | (a) 默认 `¬Send ∧ ¬Sync`，豁免随阶段 4；(b) 本阶段就设计豁免 | **(a)** |
| Q5 | `fn[copy v]` 捕获视图 | (a) 报错，新登记诊断码（建议 `E0225_COPY_CAPTURE_NOT_COPYABLE`，同时覆盖其他不满足 `TrivialCopy ∨ SharedValue` 的 `copy` 捕获）；(b) 视图按位复制，允许 `copy` 捕获（闭包仍是栈闭包，受视图规则约束） | **(a)**：`copy` 捕获的语义是“与外层彻底解耦”，视图做不到；(b) 会让 `copy` 一词在视图上名不副实 |

拍板后按 AGENTS.md §3.3 同批修改 §5 所列各卷，推演结果归档到 `docs/design/next/tests/`，台账同步销项。
