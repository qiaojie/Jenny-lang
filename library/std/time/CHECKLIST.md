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
| **`std::time::duration`** | [`duration.jni`](./duration.jni) | `0 / 8` 🎯 | `0 / 5` ⏳ | `0 / 3` ⏳ | `0 / 1` ⏳ | **0 / 17** (`0.0%`) |
| **`std::time::instant`** | [`instant.jni`](./instant.jni) | `0 / 7` 🎯 | `0 / 4` ⏳ | `0 / 2` ⏳ | `0 / 1` ⏳ | **0 / 14** (`0.0%`) |
| **`std::time::clock`** | [`clock.jni`](./clock.jni) | `0 / 7` 🎯 | `0 / 4` ⏳ | `0 / 2` ⏳ | `0 / 1` ⏳ | **0 / 14** (`0.0%`) |
| **子域合计** | **3 个模块** | **`0 / 22` (0%)** | **`0 / 13` (0%)** | **`0 / 7` (0%)** | **`0 / 3` (0%)** | **`0 / 45` (`0.0%`)** |

---

## 3. `std::time::duration` 四阶段 API 清单 (`0 / 17`)

### 🎯 Stage 1：最小契约骨架 (`0 / 8` 待完成)
* `[ ]` `Duration.new(secs: i64, nanos: i64) -> Duration ! TimeError` — *契约：`requires secs >= 0 && nanos >= 0 && nanos < 1000000000 else TimeError.InvalidDuration`*
* `[ ]` `Duration.zero() -> Duration` — *契约：`ensures result.secs == 0 && result.nanos == 0`*
* `[ ]` `Duration.from_secs(secs: i64) -> Duration ! TimeError` — *契约：`requires secs >= 0 else TimeError.InvalidDuration`，`ensures result.nanos == 0`*
* `[ ]` `Duration.from_millis(ms: i64) -> Duration ! TimeError` — *契约：`requires ms >= 0 else TimeError.InvalidDuration`*
* `[ ]` `Duration.as_secs(self) -> i64` — *契约：`ensures result >= 0`*
* `[ ]` `Duration.subsec_nanos(self) -> i64` — *契约：`ensures result >= 0 && result < 1000000000`*
* `[ ]` `Duration.is_zero(self) -> bool` — *契约：`ensures result == (self.secs == 0 && self.nanos == 0)`*
* `[ ]` `Duration.add(self, other: Duration) -> Duration ! TimeError` — *契约：`requires 结果秒数不溢出 i64 else TimeError.Overflow`*

### ⏳ Stage 2：生产核心方法面补齐 (`0 / 5` 待完成)
> **意图说明**：补齐减法、数乘、毫秒/微秒/纳秒互转与比较，全部保持纯函数与显式溢出报错。
* `[ ]` `Duration.sub(self, other: Duration) -> Duration ! TimeError` — *契约：`requires self >= other else TimeError.Underflow`*
* `[ ]` `Duration.mul_i64(self, factor: i64) -> Duration ! TimeError` — *契约：`requires factor >= 0 else TimeError.InvalidDuration`，溢出时 `TimeError.Overflow`*
* `[ ]` `Duration.as_millis(self) -> i64 ! TimeError` — *契约：`requires 毫秒值不溢出 i64 else TimeError.Overflow`*
* `[ ]` `Duration.from_micros(us: i64) -> Duration ! TimeError` — *契约：`requires us >= 0 else TimeError.InvalidDuration`*
* `[ ]` `Duration.compare(self, other: Duration) -> i64` — *契约：`ensures result == -1 || result == 0 || result == 1`*

### ⏳ Stage 3：除法、饱和运算与浮点秒互转 (`0 / 3` 待完成)
* `[ ]` `Duration.div_i64(self, divisor: i64) -> Duration ! TimeError` — *契约：`requires divisor > 0 else TimeError.InvalidDuration`*
* `[ ]` `Duration.saturating_sub(self, other: Duration) -> Duration` — *契约：`ensures self < other ==> result.is_zero()`*
* `[ ]` `Duration.as_secs_f64(self) -> f64` — *契约：`ensures result >= 0.0`*

### ⏳ Stage 4：v1.0 加固：人类可读格式化 (`0 / 1` 待完成)
* `[ ]` `Duration.to_human_string(self) -> String` — *契约：`ensures result.len() > 0`，与 `std::str::fmt` 的 `ToStr` 约定兼容*

---

## 4. `std::time::instant` 四阶段 API 清单 (`0 / 14`)

### 🎯 Stage 1：最小契约骨架 (`0 / 7` 待完成)
* `[ ]` `Instant.now() -> Instant ! TimeError` — *契约：`ensures` 单调不减；副作用：[IO]*
* `[ ]` `Instant.elapsed(self) -> Duration ! TimeError` — *契约：`ensures result >= Duration.zero()`；副作用：[IO]*
* `[ ]` `Instant.duration_since(self, earlier: Instant) -> Duration ! TimeError` — *契约：`requires self >= earlier else TimeError.Underflow`（纯函数）*
* `[ ]` `Instant.checked_add(self, d: Duration) -> Instant ! TimeError` — *契约：溢出时 `TimeError.Overflow`（纯函数）*
* `[ ]` `Instant.checked_sub(self, d: Duration) -> Instant ! TimeError` — *契约：下溢时 `TimeError.Underflow`（纯函数）*
* `[ ]` `Instant.equals(self, other: Instant) -> bool` — *契约：自反、对称、传递（纯函数）*
* `[ ]` `Instant.compare(self, other: Instant) -> i64` — *契约：`ensures result == -1 || result == 0 || result == 1`（纯函数）*

### ⏳ Stage 2：生产核心方法面补齐 (`0 / 4` 待完成)
> **意图说明**：补齐饱和差值、早于/晚于判断、原始计数读取与最大间隔检查。
* `[ ]` `Instant.saturating_duration_since(self, earlier: Instant) -> Duration` — *契约：`ensures self < earlier ==> result.is_zero()`（纯函数）*
* `[ ]` `Instant.is_before(self, other: Instant) -> bool` — *契约：`ensures result == (self.compare(other) < 0)`*
* `[ ]` `Instant.is_after(self, other: Instant) -> bool` — *契约：`ensures result == (self.compare(other) > 0)`*
* `[ ]` `Instant.as_raw_nanos(self) -> i64 ! TimeError` — *契约：`requires 原始计数不溢出 i64 else TimeError.Overflow`；仅用于调试，不得跨进程比较*

### ⏳ Stage 3：计时辅助与睡眠 (`0 / 2` 待完成)
* `[ ]` `Instant.sleep_for(d: Duration) -> i64 ! TimeError` — *契约：返回实际睡眠纳秒数 `>= d`；副作用：[IO]*
* `[ ]` `Instant.sleep_until(self) -> i64 ! TimeError` — *契约：返回时 `Instant.now() >= self`；副作用：[IO]*

### ⏳ Stage 4：v1.0 加固：时钟分辨率查询 (`0 / 1` 待完成)
* `[ ]` `Instant.resolution() -> Duration ! TimeError` — *契约：`ensures result > Duration.zero()`；副作用：[IO]*

---

## 5. `std::time::clock` 四阶段 API 清单 (`0 / 14`)

### 🎯 Stage 1：最小契约骨架 (`0 / 7` 待完成)
* `[ ]` `SystemTime.now() -> SystemTime ! TimeError` — *契约：读取墙上时钟，可能回拨；副作用：[IO]*
* `[ ]` `SystemTime.unix_epoch() -> SystemTime` — *契约：`ensures result.secs_since_epoch() == 0`（纯函数）*
* `[ ]` `SystemTime.from_unix_secs(secs: i64) -> SystemTime ! TimeError` — *契约：`requires 秒数落入可表示范围 else TimeError.OutOfRange`（纯函数）*
* `[ ]` `SystemTime.secs_since_epoch(self) -> i64` — *契约：`ensures` 纪元前时刻返回负数（纯函数）*
* `[ ]` `SystemTime.duration_since(self, earlier: SystemTime) -> Duration ! TimeError` — *契约：`requires self >= earlier else TimeError.ClockWentBackwards`（纯函数）*
* `[ ]` `SystemTime.elapsed(self) -> Duration ! TimeError` — *契约：`requires 当前时间 >= self else TimeError.ClockWentBackwards`；副作用：[IO]*
* `[ ]` `SystemTime.compare(self, other: SystemTime) -> i64` — *契约：`ensures result == -1 || result == 0 || result == 1`（纯函数）*

### ⏳ Stage 2：生产核心方法面补齐 (`0 / 4` 待完成)
> **意图说明**：补齐毫秒/纳秒精度读取、加减 `Duration` 与相等判断。
* `[ ]` `SystemTime.millis_since_epoch(self) -> i64 ! TimeError` — *契约：`requires 毫秒值不溢出 i64 else TimeError.Overflow`（纯函数）*
* `[ ]` `SystemTime.checked_add(self, d: Duration) -> SystemTime ! TimeError` — *契约：溢出时 `TimeError.Overflow`（纯函数）*
* `[ ]` `SystemTime.checked_sub(self, d: Duration) -> SystemTime ! TimeError` — *契约：下溢时 `TimeError.Underflow`（纯函数）*
* `[ ]` `SystemTime.equals(self, other: SystemTime) -> bool` — *契约：自反、对称、传递（纯函数）*

### ⏳ Stage 3：ISO-8601 / RFC 3339 互转 (`0 / 2` 待完成)
* `[ ]` `SystemTime.to_rfc3339_utc(self) -> String ! TimeError` — *契约：`ensures` 输出形如 `YYYY-MM-DDTHH:MM:SSZ`（纯函数）*
* `[ ]` `SystemTime.parse_rfc3339(s: str) -> SystemTime ! TimeError` — *契约：`requires` 合法 RFC 3339 else `TimeError.ParseFailed`（纯函数）*

### ⏳ Stage 4：v1.0 加固：时区偏移查询 (`0 / 1` 待完成)
* `[ ]` `SystemTime.local_utc_offset_secs() -> i64 ! TimeError` — *契约：`ensures result >= -86400 && result <= 86400`；副作用：[IO]*
