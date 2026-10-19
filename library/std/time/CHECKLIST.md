# `std::time` 子域意图蓝图与四阶段 API 检查清单 (`std/time/CHECKLIST.md`)

> **所属层级**：Layer 3（时间长度值类型、单调时钟与墙上时钟层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`duration.jni`](./duration.jni)、[`instant.jni`](./instant.jni)、[`clock.jni`](./clock.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain time`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::time` 将“时间长度”“单调时刻”“墙上时间”三种语义严格正交拆分：
1. **`std::time::duration::Duration`**：纯值类型（`secs: i64` + `nanos: i64`，不变式 `0 <= nanos < 1_000_000_000`），全部为纯函数，无副作用；
2. **`std::time::instant::Instant`**：单调时钟读数，只用于测量经过时间，不可转换为日历时间；读取系统时钟声明 `effects [IO]`；
3. **`std::time::clock::SystemTime`**：墙上时钟（相对 UNIX 纪元），可能回拨，读取声明 `effects [IO]`；与单调时钟类型不可混用。

所有溢出、回拨、越界以 `pub error TimeError { ... }` 显式报告，严禁静默回绕。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (扩展) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::time::duration`** | [`duration.jni`](./duration.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **17 / 17** (`100%`) |
| **`std::time::instant`** | [`instant.jni`](./instant.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100%`) |
| **`std::time::clock`** | [`clock.jni`](./clock.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100%`) |
| **子域合计** | **3 个模块** | **`22 / 22` (100%)** | **`13 / 13` (100%)** | **`7 / 7` (100%)** | **`3 / 3` (100%)** | **`45 / 45` (`100%`)** |

---

## 3. `std::time::duration` 四阶段 API 清单 (`17 / 17`)

### ✅ Stage 1：最小契约骨架 (`8 / 8` 已完成)
* `[x]` `Duration.new(secs: i64, nanos: i64) -> Duration ! TimeError` — *契约：`requires secs >= 0 && nanos >= 0 && nanos < 1000000000 else TimeError.InvalidDuration`*
* `[x]` `Duration.zero() -> Duration` — *契约：`ensures result.secs == 0 && result.nanos == 0`*
* `[x]` `Duration.from_secs(secs: i64) -> Duration ! TimeError` — *契约：`requires secs >= 0 else TimeError.InvalidDuration`，`ensures result.nanos == 0`*
* `[x]` `Duration.from_millis(ms: i64) -> Duration ! TimeError` — *契约：`requires ms >= 0 else TimeError.InvalidDuration`*
* `[x]` `Duration.as_secs(self) -> i64` — *契约：`ensures result >= 0`*
* `[x]` `Duration.subsec_nanos(self) -> i64` — *契约：`ensures result >= 0 && result < 1000000000`*
* `[x]` `Duration.is_zero(self) -> bool` — *契约：`ensures result == (self.secs == 0 && self.nanos == 0)`*
* `[x]` `Duration.add(self, other: Duration) -> Duration ! TimeError` — *契约：`requires 结果秒数不溢出 i64 else TimeError.Overflow`*

### ✅ Stage 2：生产核心方法面补齐 (`5 / 5` 已完成)
> **意图说明**：补齐减法、数乘、毫秒/微秒/纳秒互转与比较，全部保持纯函数与显式溢出报错。
* `[x]` `Duration.sub(self, other: Duration) -> Duration ! TimeError` — *契约：`requires self >= other else TimeError.Underflow`*
* `[x]` `Duration.mul_i64(self, factor: i64) -> Duration ! TimeError` — *契约：`requires factor >= 0 else TimeError.InvalidDuration`，溢出时 `TimeError.Overflow`*
* `[x]` `Duration.as_millis(self) -> i64 ! TimeError` — *契约：`requires 毫秒值不溢出 i64 else TimeError.Overflow`*
* `[x]` `Duration.from_micros(us: i64) -> Duration ! TimeError` — *契约：`requires us >= 0 else TimeError.InvalidDuration`*
* `[x]` `Duration.compare(self, other: Duration) -> i64` — *契约：`ensures result == -1 || result == 0 || result == 1`*

### ✅ Stage 3：除法、饱和运算与浮点秒互转 (`3 / 3` 已完成)
* `[x]` `Duration.div_i64(self, divisor: i64) -> Duration ! TimeError` — *契约：`requires divisor > 0 else TimeError.InvalidDuration`*
* `[x]` `Duration.saturating_sub(self, other: Duration) -> Duration` — *契约：`ensures self < other ==> result.is_zero()`*
* `[x]` `Duration.as_secs_f64(self) -> f64` — *契约：`ensures result >= 0.0`*

### ✅ Stage 4：v1.0 加固：人类可读格式化 (`1 / 1` 已完成)
* `[x]` `Duration.to_human_string(self) -> String` — *契约：`ensures result.len() > 0`，与 `std::str::fmt` 的 `ToStr` 约定兼容*

---

## 4. `std::time::instant` 四阶段 API 清单 (`14 / 14`)

### ✅ Stage 1：最小契约骨架 (`7 / 7` 已完成)
* `[x]` `Instant.now() -> Instant ! TimeError` — *契约：`ensures` 单调不减；副作用：[IO]*
* `[x]` `Instant.elapsed(self) -> Duration ! TimeError` — *契约：`ensures result >= Duration.zero()`；副作用：[IO]*
* `[x]` `Instant.duration_since(self, earlier: Instant) -> Duration ! TimeError` — *契约：`requires self >= earlier else TimeError.Underflow`（纯函数）*
* `[x]` `Instant.checked_add(self, d: Duration) -> Instant ! TimeError` — *契约：溢出时 `TimeError.Overflow`（纯函数）*
* `[x]` `Instant.checked_sub(self, d: Duration) -> Instant ! TimeError` — *契约：下溢时 `TimeError.Underflow`（纯函数）*
* `[x]` `Instant.equals(self, other: Instant) -> bool` — *契约：自反、对称、传递（纯函数）*
* `[x]` `Instant.compare(self, other: Instant) -> i64` — *契约：`ensures result == -1 || result == 0 || result == 1`（纯函数）*

### ✅ Stage 2：生产核心方法面补齐 (`4 / 4` 已完成)
> **意图说明**：补齐饱和差值、早于/晚于判断、原始计数读取与最大间隔检查。
* `[x]` `Instant.saturating_duration_since(self, earlier: Instant) -> Duration` — *契约：`ensures self < earlier ==> result.is_zero()`（纯函数）*
* `[x]` `Instant.is_before(self, other: Instant) -> bool` — *契约：`ensures result == (self.compare(other) < 0)`*
* `[x]` `Instant.is_after(self, other: Instant) -> bool` — *契约：`ensures result == (self.compare(other) > 0)`*
* `[x]` `Instant.as_raw_nanos(self) -> i64 ! TimeError` — *契约：`requires 原始计数不溢出 i64 else TimeError.Overflow`；仅用于调试，不得跨进程比较*

### ✅ Stage 3：计时辅助与睡眠 (`2 / 2` 已完成)
* `[x]` `Instant.sleep_for(d: Duration) -> i64 ! TimeError` — *契约：返回实际睡眠纳秒数 `>= d`；副作用：[IO]*
* `[x]` `Instant.sleep_until(self) -> i64 ! TimeError` — *契约：返回时 `Instant.now() >= self`；副作用：[IO]*

### ✅ Stage 4：v1.0 加固：时钟分辨率查询 (`1 / 1` 已完成)
* `[x]` `Instant.resolution() -> Duration ! TimeError` — *契约：`ensures result > Duration.zero()`；副作用：[IO]*

---

## 5. `std::time::clock` 四阶段 API 清单 (`14 / 14`)

### ✅ Stage 1：最小契约骨架 (`7 / 7` 已完成)
* `[x]` `SystemTime.now() -> SystemTime ! TimeError` — *契约：读取墙上时钟，可能回拨；副作用：[IO]*
* `[x]` `SystemTime.unix_epoch() -> SystemTime` — *契约：`ensures result.secs_since_epoch() == 0`（纯函数）*
* `[x]` `SystemTime.from_unix_secs(secs: i64) -> SystemTime ! TimeError` — *契约：`requires 秒数落入可表示范围 else TimeError.OutOfRange`（纯函数）*
* `[x]` `SystemTime.secs_since_epoch(self) -> i64` — *契约：`ensures` 纪元前时刻返回负数（纯函数）*
* `[x]` `SystemTime.duration_since(self, earlier: SystemTime) -> Duration ! TimeError` — *契约：`requires self >= earlier else TimeError.ClockWentBackwards`（纯函数）*
* `[x]` `SystemTime.elapsed(self) -> Duration ! TimeError` — *契约：`requires 当前时间 >= self else TimeError.ClockWentBackwards`；副作用：[IO]*
* `[x]` `SystemTime.compare(self, other: SystemTime) -> i64` — *契约：`ensures result == -1 || result == 0 || result == 1`（纯函数）*

### ✅ Stage 2：生产核心方法面补齐 (`4 / 4` 已完成)
> **意图说明**：补齐毫秒/纳秒精度读取、加减 `Duration` 与相等判断。
* `[x]` `SystemTime.millis_since_epoch(self) -> i64 ! TimeError` — *契约：`requires 毫秒值不溢出 i64 else TimeError.Overflow`（纯函数）*
* `[x]` `SystemTime.checked_add(self, d: Duration) -> SystemTime ! TimeError` — *契约：溢出时 `TimeError.Overflow`（纯函数）*
* `[x]` `SystemTime.checked_sub(self, d: Duration) -> SystemTime ! TimeError` — *契约：下溢时 `TimeError.Underflow`（纯函数）*
* `[x]` `SystemTime.equals(self, other: SystemTime) -> bool` — *契约：自反、对称、传递（纯函数）*

### ✅ Stage 3：ISO-8601 / RFC 3339 互转 (`2 / 2` 已完成)
* `[x]` `SystemTime.to_rfc3339_utc(self) -> String ! TimeError` — *契约：`ensures` 输出形如 `YYYY-MM-DDTHH:MM:SSZ`（纯函数）*
* `[x]` `SystemTime.parse_rfc3339(s: str) -> SystemTime ! TimeError` — *契约：`requires` 合法 RFC 3339 else `TimeError.ParseFailed`（纯函数）*

### ✅ Stage 4：v1.0 加固：时区偏移查询 (`1 / 1` 已完成)
* `[x]` `SystemTime.local_utc_offset_secs() -> i64 ! TimeError` — *契约：`ensures result >= -86400 && result <= 86400`；副作用：[IO]*

