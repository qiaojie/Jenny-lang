# 子任务错误回传与 `ErrorTrace` 提案（阶段 3D）

> **状态**：**已拍板并落地**（2026-10-25）。Q-E1–Q-E4 均按建议；规范落点 core/04 §2.5、next/02 §1.5 / §2.3 / §4 规则 6；纸面推演 [12 号](../../design/specs/tests/12_subtask_error_trace_dry_run.md)（D-1、D-2 已修）。诊断事件（次生错误、未观察错误）与 next/05 的诊断事件同属调试构建输出，不登记为诊断码。
> **台账**：SI-15 🟠（子任务没有错误通道）、ET-1（`ErrorTrace` 实现与语义待定）。
> **影响的规范卷**：next/02（§1.5、§2.3、§3、§4）、core/04（§2.4 第 4 条、附录 B）、surface/03（错误侧合成 API）；next/08 可能新增诊断事件名。
> **编译器消费者**：无（并发与 `ErrorTrace` 均为 vNext，编译器语义检查按 2026-10-25 裁定推迟）；签名改动只涉及标准库 `jenny_decl` 片段，不改文法。

---

## 1. 动机

1. **SI-15**：`FiberScope.spawn_local` / `spawn_parallel` 的子任务闭包类型是 `fn() -> void`，子任务没有错误通道；但 next/02 §4 规则 6 写着“`join_all` 任一失败即广播取消、抛出首个错误”，自相矛盾。非结构化投递 `SyncContext.spawn_*(own fiber: Fiber<void ! AnyError>)` 返回 `void`，任务失败后错误去向未定义。
2. **ET-1**：next/02 §1.5 规定每个纤程内嵌 16 槽 `ErrorTrace`，但何时开始、何时清空、`catch` 内再抛 / 包装 / 嵌套错误、存储后再抛、跨纤程拼接都没有规则。用户 2026-10-25 的约束：
   - 内建机制、对用户不透明；
   - 不希望引入动态对象管理；
   - 错误值保持 16B 平凡值，轨迹不进错误值。

## 2. 取舍（AGENTS.md §4 第 1 条）

- **A（心智负担）**：子任务错误沿用 `T ! E` 与 `?`，不引入新的错误收集类型；`ErrorTrace` 用户不可见，只在格式化与诊断输出中出现。
- **B（静态安全）**：子任务错误的去向静态确定，不存在“没人接收的错误”被静默吞掉。
- **C（零成本）**：轨迹只在错误路径上写入（冷路径），存储定长、不分配；精确的槽数与开销是目标值（待实测）。
- **放弃的**：轨迹与错误值的精确绑定。轨迹属于执行上下文而不是错误值，存储后再抛的错误不能恢复原轨迹（§4.4），以此换取“错误值 16B、零分配”。

## 3. SI-15：子任务错误回传

### 3.1 结构化：`fiber.scope`

```jenny_decl fragment
/// 运行作用域体（同步执行），再等待全部子任务结束后返回
pub async fn scope(body: fn(mut FiberScope) -> void ! AnyError) -> void ! AnyError

impl FiberScope {
    pub fn spawn_local(mut self, f: fn() -> void ! AnyError) -> void
    pub fn spawn_parallel(mut self, f: fn() -> void ! AnyError) -> void ! TaskError
}
```

规则：

1. **首个错误胜出**：作用域体或任一子任务以错误结束时，作用域向其余活跃子任务广播取消（两阶段取消，§1.4），等全部子任务终止后，`fiber.scope(...)` 返回**该错误本身**（保留原始错误码，调用方可用 `is` 还原具体类型），不另包一层；
2. **“首个”的定义**：按错误被作用域观察到的先后。`ThreadPinned` / `StrandSerial` / `DeterministicSim` 下确定可复现；`WorkStealing` 下多个子任务几乎同时失败时取哪一个不确定——这是并行本身的不确定性，不另作承诺；
3. **次生错误**：首个错误之后其余子任务的错误（包括取消期间析构路径之外的真实失败）不返回，每个记一条诊断事件（调试构建，携带其轨迹）；子任务因取消而结束（`TaskError.Cancelled`）不算错误；
4. **子任务的结果值**：子任务返回 `void`。需要结果的写法：`spawn_local` 用 `[mut w]` 捕获写回作用域外的变量（§4 规则 4.2），`spawn_parallel` 用 `shared(mode) T` 或 `Channel`；
5. **竞速与全量结算**：原规则 6 的 `race_first` / `settle_all` 变体移出规范，作为标准库 API 另行设计（不是语言规则）。

### 3.2 非结构化：`SyncContext.spawn_*`

```jenny_decl fragment
impl SyncContext {
    pub fn spawn_local<T, E: Error>(self, own fiber: Fiber<T ! E>) -> CompletionFuture<T, E>
    pub fn spawn_parallel<T: Send, E: Error>(self, own fiber: Fiber<T ! E>) -> CompletionFuture<T, E> ! TaskError
}
```

1. 投递返回等待端 `CompletionFuture`（复用 §3 的完成信源对），`.await` 取得结果或错误；
2. **丢弃等待端 = 分离**：任务继续运行；若之后以错误结束，错误交给所属 `SyncContext` 的**未观察错误钩子**——总是写一条诊断事件（携带轨迹），随后执行钩子策略。默认策略见 Q-E2。

## 4. ET-1：`ErrorTrace`

### 4.1 存储：执行上下文内定长，不分配

- 每个执行上下文（纤程控制块；不在纤程内运行的代码用 OS 线程局部）有一份轨迹存储：**K 层 × N 帧**，目标值 K = 2、N = 16（待实测）；
- 帧 = 8B `{ site: u32, kind_and_state: u32 }`：`site` 是编译期分配的源码位置序号（查调试表得到函数名与行列），`kind` 为 `RAISE` / `PROPAGATE` / `AWAIT_PROP` / `RERAISE` / `WRAP` / `SPAWN_JOIN` / `COMPLETION` / `RERAISE_STORED`，`state` 为挂起点编号（饱和到 1023，原 §1.5 第 2 条）；不含地址，确定可复现；
- 存储位置（内嵌控制块或按需从载体的定长池取用）属实现；**对用户无对象、无分配、无失败**——池耗尽时该次轨迹标记为不可用，错误本身照常传播。

### 4.2 一条轨迹的生命周期

| 事件 | 动作 |
| :--- | :--- |
| `raise E.X`（新错误，不带 `parent`） | 在当前层开始新轨迹，第 0 帧 `RAISE` 钉住（根因帧，S2-PATCH-11） |
| `?` / 函数以错误返回 | 追加 `PROPAGATE` |
| `.await?` 恢复分支 | 追加 `AWAIT_PROP`（带挂起点编号） |
| `catch err { … raise err }`（原样再抛） | 追加 `RERAISE`，轨迹延续 |
| `raise E.Y { parent: own err }`（包装） | 追加 `WRAP`，轨迹延续，根因帧不变 |
| `raise err` 但 `err` 不是本层正在处理的错误（存储后再抛） | 开始新轨迹，第 0 帧 `RERAISE_STORED`（§4.4） |
| `catch` 块正常结束（错误被处理） | 清空本层轨迹 |
| 帧数超过 N | 第 0 帧保留，其余按环形覆盖最旧帧，记丢弃计数（饱和语义，S2-PATCH-11） |

### 4.3 嵌套：处理一个错误时又发生错误

进入 `catch` 块时，正在处理的错误的轨迹“冻结”在当前层；块内新发生的错误使用下一层。块正常结束时弹出。例：

```jenny
fn read_or_zero(path: str) -> i64 {
    val v: i64 = load(path) catch err {
        cleanup(path) catch e2 { log(e2.format_with_trace()) }   // e2 用第 2 层，不覆盖 err 的轨迹
        log(err.format_with_trace())                            // 仍是 err 的完整轨迹
        return 0
    }
    return v
}
```

嵌套深于 K 层时，更深层错误的轨迹不可用（`format_with_trace` 退化为 `format`），外层轨迹不受影响。

### 4.4 存储后再抛

轨迹属于执行上下文，不随错误值移动。把错误存进变量 / 字段 / `Result` 后在别处再抛，原轨迹可能已被清空或覆盖——再抛时开始新轨迹，根帧 `RERAISE_STORED` 标明“轨迹从此处重新开始”。这是“轨迹不进错误值”的直接代价，诊断输出中明示。

判定“是不是本层正在处理的错误”只看语法：`raise` 的操作数是本层 `catch` 绑定的名字（或其 `own` 移交）即为原样再抛，否则为存储后再抛。

### 4.5 跨纤程与跨线程

- **`fiber.scope` 汇合**：返回子任务错误时，把子任务的轨迹（≤ N 帧）复制进父上下文当前层，追加 `SPAWN_JOIN`，之后照常延续；子任务已终止，汇合提供先行发生关系，跨线程复制无竞争；
- **`CompletionSender.complete_err`**：生产端常在 OS 反应器线程上，不携带轨迹；等待端恢复时以 `COMPLETION` 为根帧开始新轨迹（与原 §3 契约 2“第 0 帧由等待端补写”一致）；
- **未观察错误钩子**（§3.2）：诊断事件携带任务上下文中的轨迹。

### 4.6 读取

- `err.format_with_trace() -> String`：编译器合成；只在**绑定 `err` 的 `catch` 块内**读取该层轨迹；在别处（错误已被存储）调用等同 `format()`；
- 进程以未处理错误结束、诊断事件、`spindle` 审计输出自动附带轨迹；
- 不提供轨迹的程序化遍历 API（用户不透明）。

### 4.7 构建模式

轨迹常开，不分调试 / 发布两套语义：写入只发生在错误路径上（每步一次定长存储），正常路径零成本。

## 5. 需要用户确认的项

- **Q-E1**：子任务与作用域体的错误类型统一为 `AnyError`（建议；一个作用域内的子任务错误类型各不相同，`AnyError` 保留原始码，可 `is` 还原），还是让 `fiber.scope` 泛型化。
- **Q-E2**：未观察错误钩子的默认策略：**写诊断事件并继续运行**（建议；分离任务的失败不应拖垮进程，诊断事件保证可追踪），还是默认 abort（宁可响亮）。两者都允许用户改设。
- **Q-E3**：`race_first` / `settle_all` 移出规范，改为标准库 API 另行设计（建议）。
- **Q-E4**：存储后再抛开始新轨迹（建议，§4.4），接受“轨迹不随值移动”的代价；另一选择是错误码中预留若干位做轨迹标签——会破坏错误码按值比较，不推荐。

## 6. 落地范围（拍板后同一切片）

next/02 §1.5（改写为指向本提案落地后的条文）、§2.3 签名、§3 契约 2、§4 签名与规则 6；core/04 §2.4 第 4 条与附录 B 的 `ErrorTrace` 条目改为现行条文出处；surface/03 错误侧合成 API 补 `format_with_trace`；next/08 登记诊断事件名（次生错误、未观察错误）；台账 SI-15、ET-1；纸面推演 12 号（嵌套 `catch`、包装链、存储后再抛、作用域首个错误与取消、跨线程拼接、未观察错误）。
