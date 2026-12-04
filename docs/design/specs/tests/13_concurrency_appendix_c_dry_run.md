# vNext 纸面推演 · 13：next/02 附录 C 四项推演重跑（2026-10-25）

> **推演对象**：经 3B（并发批量裁定）与 3D（子任务错误与 `ErrorTrace`）改写后的 [next/02](../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。
> **范围**：附录 C 第 3 条要求的四项——① 四种 `SyncContext` × §5.1 合法性矩阵；② §1.4 两阶段取消逐状态推演（含 `CompletionFuture` 注销）；③ §8.1 四层攻击拦截；④ §6.2 临界区借用与 core/02 §4.6 合并推演。原 [02 号推演](./02_concurrency_dry_run.md) V1–V3、V8 基于旧文本，本报告在现行文本上重跑，并补 3B / 3D 引入的新路径。
> **方法**：逐场景套用现行条文，判定能否得出确定结论、有无跨域悬垂、数据竞争或重复析构。
> **结论**：**1 🔴 / 1 🟠 / 3 🟡**。C-2、C-3、C-4 已就地修订；C-1、C-5 经用户裁定（同日）后修订，复推见 §7。修订后 **0 🔴**，附录 C 第 3 条准出标准达成。

---

## 1. ① `SyncContext` × §5.1 合法性矩阵

| 投递 ↓ / 帧内容 → | 含 `gc` / `handle` / `arena` | 仅 `own heap` + 标量 | `String`（retain 副本） | 视图实参（`str`） |
| :--- | :--- | :--- | :--- | :--- |
| `FiberScope.spawn_local`（同域，规则 4） | ✅ | ✅ | ✅ | ✅ 借用捕获，Origin 在作用域外 |
| `FiberScope.spawn_parallel`（规则 5） | ❌ `E0704`（`own` 捕获 `¬Send`；只读借用 `¬Sync`） | ✅ | ✅ | 只读借用捕获须 `Sync(str)` → ❌（视图 `¬Sync`）；借用其源（如 `String`）→ ✅ |
| `SyncContext.spawn_parallel` | ❌ `E0704`（帧 `¬Send`，第 10 行）；推导集含 `AllocGC` / `AllocHandle` / `AccessDomainLocal` → ❌ | ✅ | ✅ | ❌（视图进帧 → 帧 `¬Send`） |
| `SyncContext.spawn_local` | **无法判定**——见 C-1 | ✅ | ✅ | **见 C-1** |
| 全局 `static` | ❌（§5.2 分流） | 仅常量 / `shared(mode) T` | 常量 ✅ | ❌ |
| `@tls static` | ✅（域局部） | ✅ | ✅ | ❌（视图不入 static） |

`FiberScope.spawn_parallel` 的实参本身是闭包字面量（判定表第 2 行，`¬Send`），与 §5.1“执行点检查实参满足 `Send`”字面冲突——见 C-2。

## 2. ② 两阶段取消逐状态推演

场景：父纤程在 `fiber.scope(...).await` 处等待；作用域内子任务 A（`spawn_local`，挂起在 `rx.await`，`rx` 为 `CompletionFuture`）、B（`spawn_parallel`，正在另一线程运行，只读借用父帧的 `data: Vec<i64>`）、C（`spawn_local`，持有 `AsyncMutexGuard` 后挂起在 `io.tick().await`）、D（`spawn_local`，排在 `AsyncMutex` m 的等待队列中）。父纤程收到 `ACTION_CANCEL`。

| 步 | 条文 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | §1.4 (a) | 父帧当前挂起点等待的是 `fiber.scope` 子帧 → 递归下达取消；作用域向 A–D 广播取消 | ✅ |
| 2 | §1.4 (a)、§3 契约 4 | A 下次调度以取消步进：CAS 注销 `rx` 的 waiter；若完成已投递（CAS 失败）→ 按已完成恢复一次，取消在下一挂起点生效（F-13 已写死） | ✅ |
| 3 | §1.4 第 1 条 | B 正在运行，不可同步停止，于下一挂起点或 `fiber.check_alive` 进入取消；B 只读借用的 `data` 在父帧内，父帧固定（§1.3）且在 B 终止前不析构（(a′)） | ✅ 无悬垂 |
| 4 | §1.4 (b) | C 取消步进析构 `AsyncMutexGuard`（`NeedsDrop` 局部），m 释放，唤醒队首等待者 | ✅ |
| 5 | §1.4 (a) | D 被注销出 m 的等待队列；但 D 在等待图中的 `waiting_for = m` 登记无人清除 → 之后若有纤程在 m 上排队，遍历可能经过 D 的残留边误报环 → **C-3** | 已修 |
| 6 | §4 规则 6 | A–D 均以 `Cancelled` 结束，不算错误；作用域 `active_count == 0` 后返回 `TaskError.Cancelled`（取消本身） | ✅ |
| 7 | §1.4 (a′)、(b) | 子帧终止后父帧才析构被借用的局部（`data` 等），声明逆序 | ✅ |
| 8 | §1.3 保障二 | 若父帧的 `.await` 是对 `async fn g(mut v: Vec<i64>)` 的调用：g 在每个出口写回 `v`，父帧随后析构一次 | ✅ 无重复析构 |
| 9 | §2.2、附录 B-2 | 顶层由 `block_on` 驱动时，`block_on` 继续泵事件直到任务帧终止再返回 `Cancelled` | ✅ |

补充路径：
- **首个错误与取消**：B 在另一线程失败时作用域体仍在同步执行（作用域体可在 `spawn_parallel` 之后继续运行）——作用域体不可中途取消，取消何时生效未写 → **C-4**（已修）。
- **非结构化任务**：`SyncContext.spawn_*` 返回的 `CompletionFuture` 只能 `.await` 或丢弃（分离）；规范没有取消非结构化任务的途径，所属上下文关闭时其上的分离任务如何处置也未写 → **C-5**。

## 3. ③ §8.1 四层攻击拦截

| 攻击（持锁区间内） | 现行防线 | 结论 |
| :--- | :--- | :--- |
| ① 临界区闭包体内 `.await` | `E0705` ②：`lock` / `read` / `write` 形参为非 async 函数种类 | ✅ |
| ② 重入同一锁 | 静态可判 → `E0707`；别名 → 等待图自闭合：`Mutex` 类为线程节点 `owner == self`，`AsyncMutex` 为纤程节点 `owner == self`（3B F-08） | ✅ 两类节点均闭合 |
| ③ 嵌套加锁未走全序 | `W0708` + `LockLevel` + 等待图；`AsyncMutex` 无层级参数，嵌套顺序只由等待图兜底（3B 后已进入等待图） | ✅（`AsyncMutex` 层级参数可作后续增强，不构成缺口） |
| ④ 守卫 / 临界区借用逃逸 | §6.2：闭包返回 `¬IsView(R)`，违者 `E0709_MASKED_LOCK_ESCAPE`；`mask [Lock]` 作用域内守卫外逃同码 | ✅ |
| ⑤（新）`spawn_parallel` 只读借用期间作用域体改写被借数据 | 借用延长到汇合点（§4 规则 4.2 / 5），作用域体的 `mut` 访问按借用冲突报错 | ✅ |
| ⑥（新）只读借用带内部可变性的类型跨线程 | `handle`（观测规范化写回）、`gc(weak)`、`arena(mut)` 均为域绑定 `¬Sync`；`String` retain 原子；`shared(atomic)` `Sync` | ✅ |

## 4. ④ §6.2 临界区借用 × core/02 §4.6

- 返回通道：`R` 必须 `¬IsView`（`E0709`）——不变；
- 捕获通道：临界区借用 `a` 的视图赋给外层 `fn[mut stolen]` 捕获 → core/02 §4.6 禁逃逸——不变；
- 新通道：临界区闭包内 `s.spawn_parallel(fn[a]() …)` 借用 `a`——`a` 的 Origin 在临界区闭包内（不在 `fiber.scope` 之外）→ `E0205`（§4 规则 4.1）；且临界区闭包体不可含 `.await`，`fiber.scope(...).await` 写不进去（`E0705` ②）。✅

## 5. 发现

### C-1 🔴 `SyncContext.spawn_local` 可把 `¬Send` 帧投到另一个域

`spawn_local(self, own fiber)` 不检查 `Send`，规范只写“帧的恢复保证落在同一域”，但没有任何规则保证调用者手里的 `ctx` 就是当前域的上下文。规范也没有写 `SyncContext` 值如何获得，§5.1 判定表没有 `SyncContext` 行（违反“封闭判定”原则 1）。若 `SyncContext` 可以被传到另一线程（UI 上下文句柄的典型用法），线程 B 可以调用 `ctx_A.spawn_local(own fib)`，`fib` 的帧含 B 域的 `gc` 对象，却在 A 域恢复——跨域悬垂，正是 §5.2 要拦截的 `ThreadPinned` A → B 情形。

连带问题：`spawn_parallel` 的推导集限制（`AllocGC` 等）是为 `WorkStealing` 设的，但它定义在一般的 `SyncContext` 上；向有堆域的上下文（如 UI 线程）投递 `Send` 帧时，这些限制过严；`SyncContext.mode` 是运行期值，静态无法区分。

**候选（待用户裁定）**：
- **(a) 类型分流（建议）**：`spawn_local` 改为只作用于当前上下文的自由函数 `fiber.spawn_local(own fib)`，无 `Send` 检查；`SyncContext` 句柄为 `Send ∧ Sync`，只提供 `ctx.spawn(own fib)`（帧须 `Send`，目标有堆域，不限推导集）；`WorkStealing` 池单独为类型 `WorkPool`，`pool.spawn_parallel(own fib)` 要求帧 `Send` 且推导集不含 `AllocGC` / `AllocHandle` / `AccessDomainLocal`。投递规则全部由类型静态决定，不依赖运行期 `mode`；
- **(b) 运行期检查**：保留现有 API，`spawn_local` 在 `ctx` 不是当前上下文时返回 `TaskError`（或 abort）；`spawn_parallel` 的推导集限制维持一刀切。改动小，但把 L0 跨域保证降为运行期检查，且向 UI 线程投递仍过严。

### C-2 🟠 §5.1 执行点措辞与 §4 规则 5 冲突（已修）

§5.1 写“执行点检查实参满足 `Send`”，而 `FiberScope.spawn_parallel` 的实参是闭包字面量（第 2 行，`¬Send`），按字面恒报 `E0704`。**修订**：§5.1 写明该入口按 §4 规则 5 逐个检查捕获项，与第 9 行擦除类型在构造点逐项检查同理。

### C-3 🟡 `AsyncMutex` 等待者被取消时等待图登记未清除（已修）

见 §2 第 5 步。**修订**：§1.4 (a) 注销 `AsyncMutex` 等待登记时一并清除 `waiting_for`。

### C-4 🟡 作用域体执行期间子任务失败的取消时机未写（已修）

**修订**：§4 规则 6 第 1 条写明作用域体同步执行、不可中途取消，取消在作用域体返回后生效；作用域体自身的错误按观察先后与之竞争“首个”。

### C-5 🟡 非结构化任务无法取消，上下文关闭时的处置未写

**候选（待用户裁定）**：`CompletionFuture` 增加 `cancel(own self)`——请求取消并分离（任务按两阶段取消结束，错误不再报给未观察错误钩子）；上下文关闭时对其上全部分离任务下达取消，等它们终止后关闭。另一选择是维持“非结构化任务不可取消”，要求需要取消的任务一律放进 `fiber.scope`。

## 6. 结论

①③④ 在现行文本上闭合（C-2 修订后）；② 的状态机走通（C-3、C-4 修订后）。C-1 是 3B / 3D 之前就存在的 L0 缺口（原 02 号推演 V3 只覆盖了 `spawn_local` 同域与 `spawn_parallel` 两个入口，未考虑跨上下文调用 `spawn_local`），须裁定后修订；next/02 在 C-1 关闭前维持“候选”。

## 7. C-1 / C-5 修订后复推（2026-10-25，用户裁定：C-1 选 (a) 类型分流，C-5 选句柄取消）

| # | 场景 | 适用条文（修订后） | 结论 |
| :-: | :--- | :--- | :--- |
| R1 | 线程 B 持有 A 的 `SyncContext`，想把含 B 域 `gc` 对象的帧投到 A | 只有 `ctx_A.spawn`：帧须 `Send` → `E0704`；不存在不检查 `Send` 的跨句柄入口 | 编译期拒绝（C-1 闭合） |
| R2 | 同域投递含 `gc` 的帧 | `fiber.spawn_local`：作用于调用者所在上下文，无 `Send` 检查 | 合法 |
| R3 | 后台线程向 UI 上下文投递一个会分配 `gc` 对象的 `Send` 帧 | `ctx_ui.spawn`：帧 `Send`，目标有堆域，不限推导集 | 合法（原 `spawn_parallel` 过严的问题消失） |
| R4 | 向 `WorkPool` 投递分配 `gc` 的帧 | `pool.spawn_parallel`：推导集含 `AllocGC` → `E0704` | 编译期拒绝 |
| R5 | `SyncContext` 句柄在线程间传递 | 判定表第 15 行：`Send ∧ Sync` | 合法 |
| R6 | WorkStealing worker 上调用 `fiber.current_context()` / `fiber.spawn_local` | 无堆域上下文 → `TaskError.NoContext`；worker 上的任务本就不能持有域绑定值 | 确定 |
| R7 | UI 线程保存后台任务的 `CompletionFuture`，用户点“取消” | `future.cancel()`：下达两阶段取消并分离，结果与错误丢弃，不报未观察错误钩子 | 确定 |
| R8 | 任务已经完成后再 `cancel()` | 结果按普通流程析构，无副作用 | 确定 |
| R9 | 上下文关闭时仍有分离任务 | 先取消、等终止、再关闭；关闭开始后的投递返回 `TaskError.ContextClosed` | 确定 |
| R10 | `completion_channel` 得到的等待端调用 `cancel()` | 等同丢弃：注销登记，生产端之后的 `complete_*` 静默丢弃（§3 契约 4） | 确定 |

