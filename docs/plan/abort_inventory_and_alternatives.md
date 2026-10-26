# 运行期 abort 盘点与替代方案（提案）

> **状态**：**待拍板**（2026-10-26）。本文件只盘点与提方案，拍板前不改规范。
> **范围**：现行与候选规范 core/、surface/、next/ 中所有会使进程终止（abort / panic / trap）的行为，以及规范没写清结果、实际只能 abort 或进入未定义行为的位置。归档卷不计。
> **口径**：Jenny 没有栈展开，abort 级 panic 不可 `catch`（next/05 §3、next/04 §4.1）。“abort”指进程终止并输出确定性诊断。

---

## 1. 盘点

### 1.1 已写明会 abort 的行为（17 项）

| # | 触发 | 出处 | 登记名（next/08 §4） | 类别 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | 内存耗尽：`new heap`、容器扩容 | surface/03 §1.1（“MVP：直接 trap，OOM 错误化 deferred”） | **未登记** | 资源耗尽 |
| 2 | arena 追加块时内存耗尽 | next/04 §3.4 | **未登记**（同 1） | 资源耗尽 |
| 3 | `new stack` 内存耗尽、`n < 0`、超过单次上限 | next/07 §2 第 4 条 | `STACK_ALLOC_FAILED` | 资源耗尽 + 实参错误 |
| 4 | 有符号整数溢出（Debug） | core/01 §1、next/00 §1.5 | **未登记** | 算术 |
| 5 | 下标 `seq[i]` 越界 | core/01 §2 下标三级模型（“语义上 100% 受边界保护”，未写结果） | **未登记** | 边界 |
| 6 | `str` / `arena str` 切片越界 | next/04 §6.5（“越界 trap（同 `str`）”） | **未登记** | 边界 |
| 7 | 契约 `requires`（无 `else`）/ `ensures` / `invariant` 违例（Debug） | surface/02 §2 | **未登记** | 契约 |
| 8 | 经 `arena T` 解引用已销毁的域 | next/04 §4.1 | `ARENA_STALE_ACCESS` | 存活校验 |
| 9 | 派生视图存活时销毁 `BumpArena` | next/04 §2、§4.2 | `ARENA_BORROW_VIOLATION` | 运行期借用 |
| 10 | 品牌字段收窄时运行期比较不等 | next/04 附录 D.9（“不等即 panic”） | **未登记** | 存活校验 |
| 11 | 普通对象通道：guard 存活时根对象被析构、移交或改写 | next/05 §3.1 第 3 条、§7 | `RUNTIME_BORROW_VIOLATION` | 运行期借用 |
| 12 | 读者计数达上限再递增 | next/04 §4.2、next/05 §3.1（D-5） | `BORROW_COUNT_OVERFLOW` | 计数 |
| 13 | 域销毁时句柄表项借用计数非零 | next/05 §2.2.1（D-3） | `HANDLE_DESTROY_WITH_LIVE_GUARD` | 运行期借用 |
| 14 | 域销毁期间 `new handle` | next/05 §2.2.1 第 1 条 | `HANDLE_POOL_DESTROYING` | 生命周期 |
| 15 | 钩子内经 `mut self` 无条件整体覆写 `self` → 无限递归 | core/02 §3.4 第 5 条（“递归至栈溢出 abort”） | **未登记**（栈溢出） | 资源耗尽 |
| 16 | 子任务未观察错误（用户把策略设为 abort） | next/02 §2.3 | —（用户选择，默认继续运行） | 可选 |
| 17 | 构建期：`type_id` 超过 `u32` | next/05 §2.1.1 | —（构建失败，不是运行期） | 构建 |

### 1.2 结果没有写明的位置（规范缺口，8 项）

“隐式可以，规则必须写全”（AGENTS.md §3.2 第 1 条）。以下各项规范没写结果，实现只能自选 abort、回绕或未定义行为：

| # | 位置 | 缺口 | 不写的后果 |
| :-: | :--- | :--- | :--- |
| G1 | core/01 §1 | Release 构建的整数溢出语义（只写了“Debug 默认 Trap”）；无符号溢出、移位越界未写 | Debug 与 Release 行为分叉，回绕后可能引出越界或逻辑错 |
| G2 | core/01、next/00 §1.5 | 整数除零、`MIN / -1`、`%` 的同类情形 | 硬件异常或未定义 |
| G3 | core/01 §2 | `.as<T>()` 的窄化、浮点转整（NaN、超范围）结果 | 未定义行为（C 语义） |
| G4 | core/01 §3.2 | `String` 原生 RC 头 `rc: u32` 的溢出 | 回绕到小值后提前释放，**UAF** |
| G5 | next/02 §6 | `shared(mode)` 的 `strong_rc` / `weak_rc` 位宽与溢出 | 同上，跨线程 UAF |
| G6 | next/03 §2.2 | `gc` 对象头 `root_rc` 的溢出 | 同上 |
| G7 | 全卷 | 调用栈溢出（深递归、析构链）的处置与命名 | 依赖平台 guard page；无确定性诊断 |
| G8 | next/03 §6.4 第 4 条 | `in_finalizer` 守卫“检测”到复活时怎么办（随 D-2 暂缓） | 未定义 |

另有两处只是登记缺失：表 1.1 中 7 项“未登记”的 abort 没有 panic 名，违反 next/05 §3.2“逻辑点位 + 确定性诊断”的纪律。

### 1.3 分布

- MVP 范围内（core / surface）：1、4、5、6、7、15 与 G1–G4、G7——**都是“普通程序也会碰到”的 abort**，且全部没有登记名。
- vNext 运行期借用与存活校验（next/04、05）：8–14，都是“申明过的逃生机制被违反”，已登记。
- 计数溢出：12 已定；G4–G6 未定，其中 G4 在 MVP 内。

---

## 2. 方案

按 AGENTS.md §4 第 1 条的三角取舍：A（编码心智负担）、B（分层安全）、C（零成本，已降级为实现期目标）。

### 2.1 第一类：可以完全去掉 abort

#### P1. arena 域延迟释放，删除 `ARENA_BORROW_VIOLATION`（第 9 项）

现状：派生视图存活时销毁 `BumpArena` 即 abort（next/04 §4.2）；D-10 ② 还把“字面量路径上保守持有全部候选域”导致的误 abort 列为已接受边界。

方案：销毁时照常 `gen++`（之后经 `arena T` 的访问照常得 `ARENA_STALE_ACCESS`），但读者计数非零时**不释放块**，只把表项标记为“待释放”；最后一个读者释放计数时检查标记，释放全部块，表项再进 freelist。

为什么安全且可行：
- 第九轮起 arena 域销毁**不运行任何用户代码**（第 40 条），推迟释放块在语义上不可观察，只影响内存何时归还；
- 派生借用是普通视图，受视图公理约束，存活区间是词法有界的（不能存入堆或更长寿位置，core/03 §3.1），推迟时长有界；
- 成本：读者计数递减点多一次标记判断；表项需能找到首块（+8B 指针）。

收益：第 9 项 abort 消失；D-10 ② 的误 abort 变为“块晚一点释放”；D-4 的交接协议、计数上限规则（D-5）不变。

取舍：A 提升（销毁 `BumpArena` 不再要求先确认没有视图）；B 不变；C 多一次分支（待实测）。

#### P2. RC 计数饱和而不是回绕（G4–G6）

方案：`String` 的 `rc`、`shared` 的 `strong_rc` / `weak_rc`、`gc` 的 `root_rc` 到上限后**饱和**：之后递增与递减都不再改变计数，对象永不释放（泄漏）。这是 Linux `refcount_t` 的做法。

为什么不用 abort：这些计数由赋值、复制隐式增减，用户无从避免；饱和只把极端情形变成泄漏，不终止程序，也不会 UAF。D-5 的读者计数是借用计数，域销毁检查依赖它精确归零，所以维持 abort，不在此列。

成本：每次递增多一次比较（原子计数为 `fetch_add` 后检查）。取舍：A、B 提升（从 UAF 变为泄漏）；C 微小（待实测）。

### 2.2 第二类：保留 abort，但提供不 abort 的写法

已有先例：下标有 `seq.get(i) -> T ! BoundsError` / `get_opt(i) -> T?`（core/01 §2），`.try_as<T>()`，handle 通道返回 `HandleError`。

#### P3. 整数算术：语义全构建一致 + 显式变体（G1、G2、第 4 项）

候选：

| | (a) 一律 trap | (b) Debug trap / Release 回绕（Rust 式） |
| :--- | :--- | :--- |
| 溢出 | Debug 与 Release 都 trap | Release 二进制补码回绕 |
| 除零、`MIN / -1` | trap | trap |
| 显式变体 | `wrapping_*`、`saturating_*`、`checked_* -> T?` | 同左 |
| 取舍 | A、B 好：两种构建同一语义，与契约“确定性诊断”一致；C：热循环多一条溢出检查，证明器可消去部分（待实测） | C 好；但同一程序两种构建行为不同，与“确定性、可复现”取向冲突 |

**建议 (a)**：Debug 与 Release 同一语义；性能敏感处用 `wrapping_*` 显式写出。

#### P4. `.as<T>()` 写全（G3）

建议：整数窄化与跨符号 = 截断（保留低位，显式转换即取位）；浮点转整 = 饱和，NaN 得 0（Rust 1.45 起的做法）。需要检查时用 `.try_as<T>()`。这样 `.as` 永不 abort、永无未定义行为。

#### P5. 内存耗尽（第 1–3 项）

维持 abort（MVP 已裁定 OOM 错误化 deferred），本提案只要求登记名 `OUT_OF_MEMORY`。另建议把第 3 项中的 `n < 0`、超过单次上限与内存耗尽分开：前两者是实参错误，可在 `new stack` 处静态证明 `0 <= n <= 上限` 时消去检查，失败时用独立名 `STACK_ALLOC_BAD_LENGTH`，便于诊断区分。

### 2.3 第三类：保留 abort（继续执行即不安全或违反申明）

| 项 | 理由 |
| :--- | :--- |
| 8 `ARENA_STALE_ACCESS` | 解引用已释放的域，无可返回的值；隐式解引用无错误通道。静态消除靠品牌（§4.5） |
| 10 品牌收窄失配 | 违反已校验的品牌证明；补登记名 `ARENA_BRAND_MISMATCH` |
| 11 `RUNTIME_BORROW_VIOLATION` | 根对象析构 / 改写与存活 guard 冲突，无法推迟（改写不能推迟）；只发生在 `@safe` 申明过的逃逸 guard 上 |
| 12 `BORROW_COUNT_OVERFLOW` | D-5 刚拍板；需 2³² 个同时存活的读者 |
| 13、14 句柄表销毁期 | 只发生在域（线程 / Strand）结束时；D-3 刚拍板 |
| 5、6 越界、7 契约违例、15 / G7 栈溢出 | 程序逻辑错误；已有或可有不 abort 的写法（`get_opt`、`requires ... else E`）；补登记名 `INDEX_OUT_OF_BOUNDS`、`CONTRACT_VIOLATION`、`STACK_OVERFLOW` |

**（2026-10-26 修正：生产环境需要容错，改由[故障隔离提案](./fault_containment_proposal.md)以域为单位隔离；以下只针对函数级 `catch` 仍成立）** **不建议**引入函数级 `catch`：需要析构在展开路径上运行、所有 `NeedsDrop` 状态在任意点可回滚，这正是 v2.0 “全路径隐式规则”失败模式（AGENTS.md §4 第 3 条）。

### 2.4 登记（随拍板同批）

next/08 §4 新增 panic 名：`OUT_OF_MEMORY`、`INTEGER_OVERFLOW`、`DIVIDE_BY_ZERO`、`INDEX_OUT_OF_BOUNDS`、`CONTRACT_VIOLATION`、`STACK_OVERFLOW`、`ARENA_BRAND_MISMATCH`，以及 P5 采纳时的 `STACK_ALLOC_BAD_LENGTH`。若 P1 采纳，`ARENA_BORROW_VIOLATION` 退役。

---

## 3. 待拍板

| # | 事项 | 建议 |
| :-: | :--- | :--- |
| Q1 | P1 arena 延迟释放，退役 `ARENA_BORROW_VIOLATION` | 采纳 |
| Q2 | P2 RC 计数饱和（`String` / `shared` / `gc root_rc`） | 采纳 |
| Q3 | P3 整数溢出：(a) 一律 trap 或 (b) Rust 式 | (a) |
| Q4 | P4 `.as<T>()`：截断 + 浮点饱和 | 采纳 |
| Q5 | P5 `new stack` 实参错误与内存耗尽分名 | 采纳 |
| Q6 | §2.4 补登记七个 panic 名 | 采纳 |
| Q7 | G8（复活检测的结果）随 D-2 一并论证 | 随 D-2 |

**影响面**：core/01（P3、P4、G4）、surface/03（P5、OOM 名）、next/02（G5）、next/03（G6）、next/04（P1）、next/07（P5）、next/08（登记）；P1 需补一号增量推演（延迟释放与 D-4 交接、D-5 上限、`gen` 饱和退役的交互）。编译器：只需 `diag-sync`（panic 名进生成物），MVP 算术检查的实现随 C3。
