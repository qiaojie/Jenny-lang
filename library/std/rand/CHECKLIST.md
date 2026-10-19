# `std::rand` 子域意图蓝图与四阶段 API 检查清单 (`std/rand/CHECKLIST.md`)

> **所属层级**：Layer 2（确定性种子随机数与操作系统熵源层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`seeded.jni`](./seeded.jni)、[`entropy.jni`](./entropy.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain rand`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::rand` 将“可复现随机”与“不可预测随机”在类型与副作用层面彻底分离：
1. **`std::rand::seeded`**：`SplitMix64`（种子扩展）与 `SeededRng`（xoshiro256\*\*）确定性伪随机数生成器，相同种子在任何平台产出逐位相同的序列，**纯函数、无 `effects`**，适合测试、基准与可复现构建；
2. **`std::rand::entropy`**：`EntropyRng` 读取操作系统 CSPRNG，所有读取类函数标记 `effects [IO]`，禁止出现在 `@spin` 编译期上下文。

边界：`SeededRng` 非密码学安全；密码学用途必须使用 `EntropyRng`。`SeededRng` 不得隐式从 `EntropyRng` 取种，需显式调用 `EntropyRng.seed_u64`。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (进阶) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::rand::seeded`** | [`seeded.jni`](./seeded.jni) | `8 / 8` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **18 / 18** (`100%` ✅) |
| **`std::rand::entropy`** | [`entropy.jni`](./entropy.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100%` ✅) |
| **子域合计** | **2 个模块** | **`15 / 15` (`100%` ✅)** | **`10 / 10` (`100%` ✅)** | **`5 / 5` (`100%` ✅)** | **`2 / 2` (`100%` ✅)** | **`32 / 32` (`100%` ✅)** |

---

## 3. `std::rand::seeded` 四阶段 API 清单 (`18 / 18`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `SplitMix64.new(seed: u64) -> SplitMix64` — *契约：纯函数，`ensures` 相同 `seed` 产出相同序列*
* `[x]` `SplitMix64.next_u64(mut self) -> u64` — *契约：`ensures` 按 SplitMix64 参考算法推进 64 位状态，逐位确定*
* `[x]` `SeededRng.from_seed(seed: u64) -> SeededRng` — *契约：`ensures` 以 `SplitMix64` 展开 4 个状态字，且状态非全零*
* `[x]` `SeededRng.next_u64(mut self) -> u64` — *契约：`ensures` 按 xoshiro256\*\* 参考算法推进，逐位确定*
* `[x]` `SeededRng.next_u32(mut self) -> u32` — *契约：`ensures` 取 `next_u64` 的高 32 位*
* `[x]` `SeededRng.next_bool(mut self) -> bool` — *契约：`ensures` 取 `next_u64` 的最高位*
* `[x]` `SeededRng.next_f64(mut self) -> f64` — *契约：`ensures result >= 0.0 && result < 1.0`（53 位尾数均匀）*
* `[x]` `SeededRng.range_u64(mut self, lo: u64, hi: u64) -> u64 ! RandError` — *契约：`requires lo < hi else RandError.EmptyRange`，`ensures result >= lo && result < hi`*

### 🟢 Stage 2：无偏区间与洗牌辅助 (`6 / 6` 已完成 ✅)
* `[x]` `SeededRng.range_i64(mut self, lo: i64, hi: i64) -> i64 ! RandError` — *契约：`requires lo < hi else RandError.EmptyRange`，`ensures result >= lo && result < hi`*
* `[x]` `SeededRng.below(mut self, bound: u64) -> u64 ! RandError` — *契约：`requires bound > 0 else RandError.EmptyRange`；采用拒绝采样，`ensures result < bound` 且无模偏差*
* `[x]` `SeededRng.shuffle_index(mut self, i: i64) -> i64 ! RandError` — *契约：`requires i > 0 else RandError.EmptyRange`，`ensures result >= 0 && result <= i`（Fisher–Yates 单步）*
* `[x]` `SeededRng.fill_u64(mut self, mut buf: []u64) -> i64` — *契约：`ensures` 每个元素依序取自 `next_u64`，返回写入个数 `== buf.len()`*
* `[x]` `SeededRng.fork(mut self) -> SeededRng` — *契约：`ensures` 子生成器由父生成器一次 `next_u64` 播种，父子序列确定且互不相同*
* `[x]` `SeededRng.jump(mut self) -> i64` — *契约：`ensures` 状态前进 2^128 步（xoshiro256\*\* 参考 jump 多项式）*

### 🟢 Stage 3：状态快照与长跳跃 (`3 / 3` 已完成 ✅)
* `[x]` `SeededRng.state_snapshot(self) -> [4]u64` — *契约：纯函数，`ensures` 不改变生成器状态*
* `[x]` `SeededRng.from_state(state: [4]u64) -> SeededRng ! RandError` — *契约：`requires` 状态非全零 else `RandError.InvalidState`；`from_state(state_snapshot(r))` 与 `r` 后续序列一致*
* `[x]` `SeededRng.long_jump(mut self) -> i64` — *契约：`ensures` 状态前进 2^192 步*

### 🟢 Stage 4：分布扩展 (`1 / 1` 已完成 ✅)
* `[x]` `SeededRng.next_gaussian(mut self) -> f64` — *契约：Box–Muller 变换，仅使用 `std::math::float` 的确定性操作，`ensures` 结果有限*

---

## 4. `std::rand::entropy` 四阶段 API 清单 (`14 / 14`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `EntropyRng.open() -> EntropyRng ! RandError` — *契约：`effects [IO]`，系统熵源不可用时 `RandError.EntropyUnavailable`*
* `[x]` `EntropyRng.close(own self) -> void` — *契约：`effects [IO]`，转移所有权并释放句柄*
* `[x]` `EntropyRng.fill_bytes(mut self, mut buf: []u8) -> i64 ! RandError` — *契约：`effects [IO]`，`ensures` 返回值 `== buf.len()`，读取失败 `RandError.EntropyUnavailable`*
* `[x]` `EntropyRng.next_u64(mut self) -> u64 ! RandError` — *契约：`effects [IO]`，取自 OS CSPRNG*
* `[x]` `EntropyRng.next_u32(mut self) -> u32 ! RandError` — *契约：`effects [IO]`，取自 OS CSPRNG*
* `[x]` `EntropyRng.next_bool(mut self) -> bool ! RandError` — *契约：`effects [IO]`，取自 OS CSPRNG*
* `[x]` `EntropyRng.seed_u64(mut self) -> u64 ! RandError` — *契约：`effects [IO]`，专供 `SeededRng.from_seed` 显式取种*

### 🟢 Stage 2：区间与浮点 (`4 / 4` 已完成 ✅)
* `[x]` `EntropyRng.range_u64(mut self, lo: u64, hi: u64) -> u64 ! RandError` — *契约：`effects [IO]`，`requires lo < hi else RandError.EmptyRange`，拒绝采样无偏*
* `[x]` `EntropyRng.next_f64(mut self) -> f64 ! RandError` — *契约：`effects [IO]`，`ensures result >= 0.0 && result < 1.0`*
* `[x]` `EntropyRng.fork_seeded(mut self) -> SeededRng ! RandError` — *契约：`effects [IO]`，`ensures` 用一次 `seed_u64` 播种得到确定性子生成器*
* `[x]` `EntropyRng.available(self) -> bool` — *契约：纯查询，仅读取已缓存的句柄状态*

### 🟢 Stage 3：批量与阻塞语义 (`2 / 2` 已完成 ✅)
* `[x]` `EntropyRng.fill_u64(mut self, mut buf: []u64) -> i64 ! RandError` — *契约：`effects [IO]`，`ensures` 返回值 `== buf.len()`*
* `[x]` `EntropyRng.is_blocking(self) -> bool` — *契约：纯查询，指示底层熵源在熵池未就绪时是否会阻塞*

### 🟢 Stage 4：自检 (`1 / 1` 已完成 ✅)
* `[x]` `EntropyRng.health_check(mut self) -> bool ! RandError` — *契约：`effects [IO]`，采样两段输出并验证非全同、非全零*
