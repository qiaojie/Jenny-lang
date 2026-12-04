# vNext 纸面推演 · 12：子任务错误回传与 `ErrorTrace`（2026-10-25）

> **推演对象**：[子任务错误与 `ErrorTrace` 提案](../../../plan/archive/subtask_error_and_trace_proposal.md) 落地后的 [core/04](../../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §2.5 与 [next/02](../../archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §1.5、§2.3、§4 规则 6。
> **方法**：逐场景套用轨迹生命周期表与错误回传规则，判定轨迹内容是否确定、错误是否有确定去向、有无被静默吞掉的错误。
> **结论**：14 个场景全部有确定结论；发现 2 项：D-1 🟡（已修）、D-2 🟡（已修）。0 🔴。

---

## 1. 场景

| # | 场景 | 适用条文 | 结论 |
| :-: | :--- | :--- | :--- |
| S1 | `f` 中 `raise IoError.TimedOut(5)`，经 `g` 的 `?`、`h` 的 `?` 到达 `main` 的 `catch` | 轨迹 `RAISE(f) → PROPAGATE(g) → PROPAGATE(h)`；`catch` 正常结束清空 | 确定 |
| S2 | `catch err { raise err }` 原样再抛 | 追加 `RERAISE`，根帧不变 | 确定 |
| S3 | `catch err { raise OrderError.Rejected { reason: 1, parent: own err } }` | 追加 `WRAP`，根帧仍为原 `RAISE` | 确定 |
| S4 | `catch err` 块内调用 `cleanup()`，其内部 `raise` 并在 `cleanup` 内 `catch` 处理 | 内层错误用第 2 层；`cleanup` 的 `catch` 结束清空第 2 层；第 1 层 `err` 的轨迹不受影响 | 确定 |
| S5 | 三层嵌套 `catch`（K = 2） | 第 3 层错误轨迹不可用，`format_with_trace` 等同 `format`；外两层完整 | 确定（降级明示） |
| S6 | `catch err { self.last = own err }`，稍后在另一函数 `raise own self.last` | 操作数不是本层 `catch` 绑定名 → `RERAISE_STORED` 新轨迹 | 确定（代价明示） |
| S7 | `catch err { val e2 = own err; raise own e2 }` | 原文“本层绑定的名字或其 `own` 移交”——`e2` 是 `err` 的 `own` 移交，按原样再抛 → `RERAISE` | 确定；判定需跟踪本层内的 `own` 移交链 → **D-1** |
| S8 | 轨迹超过 16 帧（深递归传播） | 根帧保留，其余环形覆盖，丢弃计数 | 确定 |
| S9 | `fiber.scope` 中子任务 A 失败、B 正常运行 | 广播取消 B；B 终止后返回 A 的错误，A 的轨迹复制到父上下文并追加 `SPAWN_JOIN` | 确定 |
| S10 | 同上，B 在取消生效前也失败 | B 的错误为次生错误，记诊断事件（带 B 的轨迹），不返回 | 无静默丢失 |
| S11 | 作用域体自身 `raise`，子任务仍在运行 | 作用域体错误为首个错误，同 S9 | 确定 |
| S12 | `ctx.spawn_parallel(own fib)` 返回的 `CompletionFuture` 被丢弃，任务之后失败 | 未观察错误钩子：写诊断事件（带任务轨迹），默认继续 | 无静默丢失 |
| S13 | `complete_err` 在 OS 反应器线程上调用，等待端 `.await?` 恢复 | 等待端以 `COMPLETION` 为根帧开始新轨迹，再追加 `AWAIT_PROP` | 确定 |
| S14 | 子任务闭包写成 `fn[p]() -> void { … }`（不失败） | 原文未写不失败的闭包能否传给 `fn() -> void ! AnyError` 形参 → **D-2** | 修订后合法 |

## 2. 发现

### D-1 🟡 “原样再抛”的语法判定需写明 `own` 移交链（已修）

core/04 §2.5 第 4 条写“`raise` 的操作数是本层 `catch` 绑定的名字（或其 `own` 移交）”。S7 中 `err` 移交给局部 `e2` 后再抛，属于同一错误值；判定需沿本 `catch` 块内的 `own` 移交链追踪（σ 已跟踪移交，静态可判）。移交到块外存储（字段、容器、`Result`）的则不在链上。**修订**：§2.5 第 4 条写明“沿本 `catch` 块内局部绑定之间的 `own` 移交链判定”。

### D-2 🟡 不失败的闭包能否用于可失败的函数接口类型（已修）

规则 6 把子任务闭包类型改为 `fn() -> void ! AnyError` 后，大量子任务本身不会失败。若要求一律写 `-> void ! AnyError`，噪音大；core/04 未规定 `fn() -> T` 与 `fn() -> T ! E` 的关系。示例已统一写全以免歧义；**修订**（next/02 §4 规则 6 第 6 条）：子任务实参可以是 `-> void` 的闭包字面量，按“永不以错误结束”的 `-> void ! AnyError` 处理——只在内建投递入口（`spawn_local` / `spawn_parallel`）这样放宽，不建立一般的函数类型子类型规则（后者随 next/01 函数类型规则另议）。

## 3. 结论

错误回传的每条路径都有确定去向：首个错误返回，次生错误与未观察错误必有诊断事件，无静默丢失。轨迹在定长存储内有确定内容，降级情形（嵌套超 K、存储后再抛、池耗尽）均在输出中明示。
