# 时间原语（`Instant`/`Duration`）与结构化并发超时取消联动提案

> **状态**：待评审（v1，2026-10-30 起草）
> **优先级**：**P2（并发与宿主系统库支撑项）**
> **建议实施阶段**：**阶段 3（S3.3–S3.4，随 `next/02` 并发纤程与取消机制同步落地）**
> **关联规范卷**：[`../next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §3 / §6、[`../surface/03_stdlib_surface.md`](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`../core/04_errors_and_effects.md`](../reference/04_errors_and_effects.md)

---

## 1. 背景与动机

[`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) 定义了结构化并发作用域 `fiber.scope`、协作式取消检查 `fiber.check_alive()` 以及子任务首个错误胜出规则，但目前缺少**时间度量类型与作用域截止期（Deadline / Timeout）联动协议**：

1. **单调时钟与挂钟必须在类型层严格隔离**：
   * 若使用系统挂钟（Wall Clock，`gettimeofday` / `CLOCK_REALTIME`）计算超时或性能基准，NTP 校时或闰秒跳变会导致时间倒流或超时提前/无限挂起；
   * 必须在标准库类型层区分**单调时钟 `Instant`（只增不减，专用于耗时测量与超时截止期）**与**日历挂钟 `SystemTime`（专用于时间戳与日志）**。
2. **结构化并发 `fiber.scope` 需要内建层级化截止期（Hierarchical Deadline）**：
   * 在网络 I/O、RPC 调用或并行计算中，“在 500ms 内完成整个子任务树，否则自动取消全部子纤程并回收资源”是最核心的并发模式；
   * 需明确 `fiber.with_timeout` 如何与 [`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) 的结构化取消树、LIFO 析构等待及 `CancelError` / `TimeoutError` 衔接。

---

## 2. `std.time` 核心值类型设计（L1）

### 2.1 `Duration`：时间跨度（16B 或 8B `TrivialCopy` 值类型）

为兼顾百年跨度与纳秒精度，`Duration` 定义为非负时间跨度值类型：
* **物理布局**：`{ secs: i64, nanos: i32, _pad: i32 }`（16B，对齐 8B；满足 `0 <= secs` 且 `0 <= nanos < 1_000_000_000`；满足 `TrivialCopy ∧ Send ∧ Sync ∧ Eq ∧ Ord ∧ Hash`）。
* **构造与换算 API**：
  ```jenny
  Duration.from_secs(secs: i64) -> Duration
  Duration.from_millis(ms: i64) -> Duration
  Duration.from_micros(us: i64) -> Duration
  Duration.from_nanos(ns: i64) -> Duration

  d.as_secs(self) -> i64
  d.as_millis(self) -> i64
  d.as_micros(self) -> i64
  d.as_nanos(self) -> i64
  d.as_secs_f64(self) -> f64

  d.saturating_add(self, other: Duration) -> Duration
  d.saturating_sub(self, other: Duration) -> Duration
  ```
  *(注：传入负数参数构造 `Duration` 触发可恢复级故障 `INTEGER_OVERFLOW`，杜绝负超时跨度隐患。)*

### 2.2 `Instant`：单调时钟时刻（8B `TrivialCopy` 值类型）

* **物理布局**：`{ mono_nanos: i64 }`（8B，基于宿主 OS 单调时钟源：Linux `CLOCK_MONOTONIC`、macOS `mach_continuous_time`、Windows `QueryPerformanceCounter`）；
* **核心不变量**：
  * **严禁不透明算术**：`Instant` 不支持直接转为 Unix 时间戳，保证用户绝不会把单调时钟误存进数据库或跨机器传输；
  * **单调差值永不为负**：`now.duration_since(earlier)` 在单调时钟下饱和截断于 `Duration.ZERO`。
* **标准 API**：
  ```jenny
  Instant.now() -> Instant                              // 触发推导型 IO/Time 观察（允许在纯计算基准中使用）
  t.elapsed(self) -> Duration                           // 等价于 Instant.now().duration_since(t)
  t.duration_since(self, earlier: Instant) -> Duration
  t.checked_add(self, d: Duration) -> Instant?
  ```

### 2.3 `SystemTime`：系统日历挂钟（16B `TrivialCopy` 值类型）

* **物理布局**：相对于 `UNIX_EPOCH`（1970-01-01 00:00:00 UTC）的有符号 `{ secs: i64, nanos: i32, _pad: i32 }`；
* **标准 API**：
  ```jenny
  SystemTime.now() -> SystemTime
  t.unix_timestamp(self) -> i64
  t.unix_timestamp_millis(self) -> i64
  ```

---

## 3. 与 `next/02` 结构化并发的超时取消联动协议（L0/L1）

### 3.1 错误域定义

在 `std.fiber` 中增补超时错误并对接 `CancelError`：

```jenny
pub error TimeoutError {
    Expired { limit_ms: i64 } = "并发操作超出截止时间",
}
```

### 3.2 纤程休眠与带截止期的结构化作用域

```jenny
// 1. 当前纤程协作式休眠 d 时长；若休眠期间当前纤程或父作用域被取消，立即唤醒并抛出 CancelError
pub async fn sleep(d: Duration) -> void ! CancelError

// 2. 在给定相对超时 d 或绝对截止期 deadline 内运行结构化并发作用域
pub async fn with_timeout<T, E>(
    d: Duration,
    body: fn(mut FiberScope) -> T ! E
) -> T ! (E | TimeoutError | CancelError)

pub async fn with_deadline<T, E>(
    deadline: Instant,
    body: fn(mut FiberScope) -> T ! E
) -> T ! (E | TimeoutError | CancelError)
```

### 3.3 层级化截止期继承与“先取消、等析构、再返回”铁律（L0）

`with_timeout` / `with_deadline` 严格遵守 [`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) 与 [`core/00_memory_model.md`](../reference/06_memory_model_and_axioms.md) A13（子任务先于父作用域终止）的安全公理：

1. **截止期自动取交集（Deadline Inheritance）**：
   * 每个 `FiberScope` 控制块内维护一个可选的 `deadline: Instant?`；
   * 当外层作用域已有截止期 $D_{\text{outer}}$，内层嵌套调用 `with_deadline(D_{\text{inner}}, ...)` 时，内层实际生效截止期自动取最小值：
     $$D_{\text{effective}} = \min(D_{\text{outer}}, D_{\text{inner}})$$
2. **到期触发结构化取消但严禁提前释放父栈帧（A13 守恒）**：
   * 当计时器到达 $D_{\text{effective}}$ 且 `body` 尚未完成时，运行时将该 `FiberScope` 标记为 `Cancelled(ByTimeout)`，向作用域内所有未完成的子纤程广播取消信号，并唤醒所有处于 `sleep` / `Channel` / 异步 I/O 等待中的子纤程；
   * **关键安全屏障（L0）**：`with_timeout` **绝不在超时瞬间直接丢弃子纤程并返回调用方**！它必须等待作用域内所有子纤程响应取消点、沿各自调用栈执行完 LIFO `drop` 析构并彻底退出后，才销毁 `FiberScope` 并向调用方返回：
     * 若超时由本层 `d` 触发：返回 `err(TimeoutError.Expired { limit_ms: d.as_millis() })`；
     * 若由外层父作用域取消触发：返回 `err(CancelError.Cancelled)`。
   * 这一屏障保证了子纤程通过 `spawn_local` / `spawn_parallel` 借用的父栈帧局部变量在子纤程完全终止前 **100% 存活有效**，零悬垂借用风险！
