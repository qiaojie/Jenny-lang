# 《Spinning Jenny (`std`) 标准库生产级完备度目标与二维检查清单 (`v0.2` $\rightarrow$ `v1.0`)》

> **文档状态**：🟢 已立项并绑定 `spindle std-check` 自动化审计（`2026-10-18`）  
> **关联规范**：[`../design/哲学与总纲.md`](../design/哲学与总纲.md) · [`../roadmap/roadmap_v0.2.md`](../roadmap/roadmap_v0.2.md) · [`../../std/Tapestry.toml`](../../std/Tapestry.toml)  
> **核心目标**：解决早期 `v0.2-alpha2` 标准库模块“仅有 8~14 个算法骨架方法、单态 `i64` 简化、手工 `drop_xxx` 释放、缺乏系统 I/O 层而无法直接用于生产环境”的问题；建立**四级成熟度水位（`Tier 0 ~ Tier 3`）**、**横向六维工程门禁（`G1 ~ G6`）**与**纵向 23 模块 472 项 API 逐方法核对清单**，并通过 `spindle std-check` 实现机械化完备度追踪。

---

## 1. 标准库四级成熟度模型 (`Maturity Tiers: Tier 0 -> Tier 3`)

为兼顾“早期快速验证编译器与契约机制”与“终局达到工业生产与编译器自举水位”，Jenny 标准库每个模块的演进严格划分为 **4 个刚性成熟度等级（Maturity Tiers）**：

| 等级 | 阶段代号 | 允许的阶段性简化 | 必须满足的刚性准出红线 (`Exit Gate Criteria`) | 对应里程碑 |
| :--- | :--- | :--- | :--- | :---: |
| **`Tier 0`** | **`Prototype / Stub`**<br>*(契约与算法骨架级)* | • 允许容器元素硬编码为单态 `i64`<br>• 允许使用显式 `drop_vec(mut self)` 释放内存<br>• 仅实现 **8 ~ 14 个**核心状态转换方法（覆盖率 ~35% ~ 50%） | • 100% `.jni` 霍尔契约覆盖（`requires`/`ensures`/`invariant`）<br>• 正向与负向 `@example` 沙箱 100% 通过<br>• `--fuzz v2` 随机序列测试 `active_native_boxes() == 0` 零泄漏 | `v0.2-alpha2`<br>*(当前基线)* |
| **`Tier 1`** | **`API-Complete`**<br>*(方法面完备级)* | • 允许底层仍基于单态或受限特化字典<br>• 暂不要求 SIMD 向量化极限调优 | • **本清单规定的生产高频 API 100% 补齐**（如 `Vec` 32/32 方法、`HashMap` 24/24 方法、`StrSliceView` 24/24 方法）<br>• 字符串与编解码模块支持**真实字节流与 UTF-8 边界校验**<br>• 每个新增方法均配备契约与边界测试 | `v0.2-beta` |
| **`Tier 2`** | **`Self-Host Ready`**<br>*(泛型与自举就绪级)* | • 消除单态 `i64` 与手工 `drop_xxx` 简化 | • **全面升级为真泛型**（`Vec<T>`、`VecDeque<T>`、`HashMap<K: Hash + Eq, V>`）<br>• **100% 收口至自动 RAII `fn drop(own self)`**<br>• 实现 `iter fn` 零分配迭代器与 `Eq`/`Hash`/`Clone`/`Formattable` 标准特征<br>• 打通 `std::{core, math, time, fs, env}` 真实系统调用 | `v0.3 ~ v0.4` |
| **`Tier 3`** | **`Production v1.0`**<br>*(工业生产级)* | • **零简化**（完整生产环境可用） | • 跨平台（Windows / Linux / macOS / Wasm）边界行为一致<br>• 100 万步长稳状态机 Fuzzing 零崩溃、零泄漏<br>• `clang -O3` 原生吞吐量达 Rust `std` (`rustc -O3`) 的 **$0.90\times \sim 1.05\times$**<br>• 通过 `spindle semver-check` 锁定 `1.0` 稳定契约指纹 | `v1.0` |

---

## 2. 横向六维工程质量门禁 (`Per-Module Quality Gates G1 ~ G6`)

任何一个 `std` 模块在晋升成熟度等级时，必须由 `spindle std-check` 自动核验以下 **6 项工程门禁**：

* **`[G1-API]` 方法面完备度门禁**：模块在 `.jni` 中公开导出的 `pub fn` 数量与签名，是否 100% 覆盖本清单第 4/5 节规定的目标方法集（`Target APIs`）？
* **`[G2-Contract]` 形式化契约门禁**：模块结构体是否声明了非平凡 `invariant`？每个有边界约束的 `pub fn` 是否具备显式 `effects [...]`、`requires ... else Error` 与 `ensures` 后置断言？
* **`[G3-RAII]` 自动生命期门禁**：对于持有原生堆（`RawBuf` / `*T`）或系统句柄（FD/Socket）的类型，是否已从手工 `drop_xxx(mut self)` 升级为编译器自动织入的 **`pub fn drop(own self)`**？
* **`[G4-Generic]` 泛型与真实编码门禁**：容器模块是否已支持泛型类型参数 `<T>`（或 `<K: Hash + Eq, V>`）？字符串与流模块是否已支持完整 `u8` / UTF-8 码点操作而非仅限 ASCII / `i64` 模拟？
* **`[G5-Iter]` 零分配迭代器门禁**：集合、切片与流模块是否提供 `pub iter fn iter(self) -> T`（或 `keys` / `values` / `lines`），支持 `for item in container` 零堆分配遍历？
* **`[G6-Verify]` 双向验证与 Fuzz 门禁**：是否同时包含正向功能 `@example`、负向错误拦截 `@example`、变异故障拦截（`--mutate`）以及 $\ge 10,000$ 步有状态随机方法序列 Fuzzing？

---

## 3. 标准库全景完成度总表 (`23 Modules Master Dashboard`)

全量生产级标准库共规划 **3 大波次（Waves）、23 个模块、472 个核心方法/函数**：
* **Wave A（现有 15 个核心模块）**：当前已实现 **169 / 352** 个方法（Wave A 完备度 **48.01%**），全部通过 `G2-Contract` 与 `G6-Verify`，处于 **`Tier 0 (Prototype)`**；
* **Wave B（待建 4 个基础算法与编解码模块）**：当前 **0 / 60** 个方法（规划 `v0.2-beta` 落地）；
* **Wave C（待建 4 个操作系统与并发模块）**：当前 **0 / 60** 个方法（规划 `v0.3 ~ v0.4` 落地）；
* **全标准库总进度**：**169 / 472（35.81%）**。

| 波次 | 模块 ID | 源码路径 | 当前 Tier | 已实现 / 目标 API | 完成度 | `G1` API | `G2` 契约 | `G3` RAII | `G4` 泛型/UTF8 | `G5` Iter | `G6` Fuzz |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Wave A** | `std::rt::intrinsics` | [`std/rt/intrinsics.jni`](../../std/rt/intrinsics.jni) | `Tier 0` | **22 / 32** | `68.8%` | 🟡 | ✅ | ✅ | 🟡 | ➖ | ✅ |
| **Wave A** | `std::ffi::c_abi` | [`std/ffi/c_abi.jni`](../../std/ffi/c_abi.jni) | `Tier 0` | **13 / 24** | `54.2%` | 🟡 | ✅ | ✅ | 🟡 | ➖ | ✅ |
| **Wave A** | `std::mem::raw_buf` | [`std/mem/raw_buf.jni`](../../std/mem/raw_buf.jni) | `Tier 0` | **7 / 18** | `38.9%` | 🔴 | ✅ | 🔴 | 🔴 | ➖ | ✅ |
| **Wave A** | `std::mem::arena` | [`std/mem/arena.jni`](../../std/mem/arena.jni) | `Tier 0` | **7 / 18** | `38.9%` | 🔴 | ✅ | 🔴 | 🔴 | ➖ | ✅ |
| **Wave A** | `std::collections::vec` | [`std/collections/vec.jni`](../../std/collections/vec.jni) | `Tier 0` | **14 / 32** | `43.8%` | 🔴 | ✅ | 🔴 | 🔴 | 🔴 | ✅ |
| **Wave A** | `std::collections::vec_deque` | [`std/collections/vec_deque.jni`](../../std/collections/vec_deque.jni) | `Tier 0` | **13 / 26** | `50.0%` | 🟡 | ✅ | 🔴 | 🔴 | 🔴 | ✅ |
| **Wave A** | `std::collections::hash_map` | [`std/collections/hash_map.jni`](../../std/collections/hash_map.jni) | `Tier 0` | **11 / 24** | `45.8%` | 🔴 | ✅ | 🔴 | 🔴 | 🔴 | ✅ |
| **Wave A** | `std::collections::lru_cache` | [`std/collections/lru_cache.jni`](../../std/collections/lru_cache.jni) | `Tier 0` | **7 / 20** | `35.0%` | 🔴 | ✅ | 🔴 | 🔴 | 🔴 | ✅ |
| **Wave A** | `std::str::str_view` | [`std/str/str_view.jni`](../../std/str/str_view.jni) | `Tier 0` | **8 / 24** | `33.3%` | 🔴 | ✅ | ✅ | 🔴 | 🔴 | ✅ |
| **Wave A** | `std::str::string_buf` | [`std/str/string_buf.jni`](../../std/str/string_buf.jni) | `Tier 0` | **13 / 26** | `50.0%` | 🟡 | ✅ | 🔴 | 🔴 | 🔴 | ✅ |
| **Wave A** | `std::str::fmt` | [`std/str/fmt.jni`](../../std/str/fmt.jni) | `Tier 0` | **25 / 34** | `73.5%` | 🟡 | ✅ | 🔴 | 🟡 | ➖ | ✅ |
| **Wave A** | `std::io::cursor` | [`std/io/cursor.jni`](../../std/io/cursor.jni) | `Tier 0` | **8 / 20** | `40.0%` | 🔴 | ✅ | 🔴 | 🔴 | ➖ | ✅ |
| **Wave A** | `std::io::buf_io` | [`std/io/buf_io.jni`](../../std/io/buf_io.jni) | `Tier 0` | **7 / 18** | `38.9%` | 🔴 | ✅ | 🔴 | 🔴 | ➖ | ✅ |
| **Wave A** | `std::io::path_buf` | [`std/io/path_buf.jni`](../../std/io/path_buf.jni) | `Tier 0` | **7 / 18** | `38.9%` | 🔴 | ✅ | 🔴 | 🔴 | 🔴 | ✅ |
| **Wave A** | `std::codec::varint` | [`std/codec/varint.jni`](../../std/codec/varint.jni) | `Tier 0` | **7 / 18** | `38.9%` | 🔴 | ✅ | 🔴 | 🟡 | ➖ | ✅ |
| **Wave B** | `std::core::cmp_hash` | *(待建 `std/core/cmp_hash.jni`)* | `Unbuilt` | **0 / 15** | `0.0%` | ⚪ | ⚪ | ➖ | ⚪ | ➖ | ⚪ |
| **Wave B** | `std::math::num` | *(待建 `std/math/num.jni`)* | `Unbuilt` | **0 / 15** | `0.0%` | ⚪ | ⚪ | ➖ | ⚪ | ➖ | ⚪ |
| **Wave B** | `std::codec::hex_base64` | *(待建 `std/codec/hex_base64.jni`)* | `Unbuilt` | **0 / 15** | `0.0%` | ⚪ | ⚪ | ⚪ | ⚪ | ➖ | ⚪ |
| **Wave B** | `std::codec::json_scan` | *(待建 `std/codec/json_scan.jni`)* | `Unbuilt` | **0 / 15** | `0.0%` | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ |
| **Wave C** | `std::time::clock` | *(待建 `std/time/clock.jni`)* | `Unbuilt` | **0 / 14** | `0.0%` | ⚪ | ⚪ | ➖ | ⚪ | ➖ | ⚪ |
| **Wave C** | `std::fs::file` | *(待建 `std/fs/file.jni`)* | `Unbuilt` | **0 / 16** | `0.0%` | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ |
| **Wave C** | `std::env::args` | *(待建 `std/env/args.jni`)* | `Unbuilt` | **0 / 14** | `0.0%` | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ |
| **Wave C** | `std::fiber::channel` | *(待建 `std/fiber/channel.jni`)* | `Unbuilt` | **0 / 16** | `0.0%` | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ | ⚪ |
| **合计** | **共 23 个标准库模块** | **Wave A (15) + Wave B (4) + Wave C (4)** | — | **169 / 472** | **`35.81%`** | — | — | — | — | — | — |

---

## 4. Wave A 现有 15 模块逐方法检查清单 (`Detailed Per-Module API Checklist`)

> **图例说明**：
> * `[x]`：已在当前 `std/**/*.jni` 与 `.jn` 中实现并通过契约测试；
> * `[ ]`：尚待补齐的生产级必选方法（标注 `[Tier 1]` 表示应在单态方法扩充阶段补齐，标注 `[Tier 2]` 表示需配合泛型 `<T>`、自动 `drop(own self)` 或 `iter fn` 升级时补齐）。

### 4.1 `std::rt::intrinsics` — Layer-0 运行时原语（当前 `22 / 32 = 68.8%`）
* **原生堆与 Scratch Arena 原语 (9/13)**
  * `[x]` `rt_raw_alloc(cap: i64) -> i64`
  * `[x]` `rt_raw_realloc(old_ptr: i64, old_cap: i64, new_cap: i64) -> i64`
  * `[x]` `rt_raw_free(raw_ptr: i64) -> i64`
  * `[x]` `rt_raw_get(raw_ptr: i64, idx: i64) -> i64`
  * `[x]` `rt_raw_set(raw_ptr: i64, idx: i64, val: i64) -> i64`
  * `[x]` `rt_raw_copy(dst_ptr: i64, dst_off: i64, src_ptr: i64, src_off: i64, count: i64) -> i64`
  * `[x]` `rt_scratch_mark() -> i64`
  * `[x]` `rt_scratch_alloc(cap: i64) -> i64`
  * `[x]` `rt_scratch_release(mark: i64) -> i64`
  * `[ ]` `rt_raw_fill(raw_ptr: i64, dst_off: i64, count: i64, val: i64) -> i64` `[Tier 1]` *(批量填充)*
  * `[ ]` `rt_raw_cmp(p1: i64, off1: i64, p2: i64, off2: i64, count: i64) -> i64` `[Tier 1]` *(字典序块比较)*
  * `[ ]` `rt_raw_read_u8(raw_ptr: i64, byte_off: i64) -> i64` `[Tier 1]` *(真实单字节读取)*
  * `[ ]` `rt_raw_write_u8(raw_ptr: i64, byte_off: i64, byte_val: i64) -> i64` `[Tier 1]` *(真实单字节写入)*
* **字节格式化与 UTF-8 / SSO 字符串原语 (11/14)**
  * `[x]` `rt_raw_put_str(raw_ptr: i64, write_off: i64, s: str) -> i64`
  * `[x]` `rt_raw_put_string(raw_ptr: i64, write_off: i64, s: String) -> i64`
  * `[x]` `rt_raw_put_i64(raw_ptr: i64, write_off: i64, val: i64) -> i64`
  * `[x]` `rt_raw_put_hex_u32(raw_ptr: i64, write_off: i64, val: i64, digits: i64) -> i64`
  * `[x]` `rt_raw_put_hex_upper_u32(raw_ptr: i64, write_off: i64, val: i64, digits: i64) -> i64`
  * `[x]` `rt_raw_put_pad_zero(raw_ptr: i64, write_off: i64, val: i64, width: i64) -> i64`
  * `[x]` `rt_raw_put_bin_u32(raw_ptr: i64, write_off: i64, val: i64, bits: i64) -> i64`
  * `[x]` `rt_raw_put_grouped_i64(raw_ptr: i64, write_off: i64, val: i64, sep_byte: i64) -> i64`
  * `[x]` `rt_raw_put_bool(raw_ptr: i64, write_off: i64, flag: bool) -> i64`
  * `[x]` `rt_raw_eq_str(raw_ptr: i64, len: i64, target: str) -> bool`
  * `[x]` `rt_raw_to_sso_string(raw_ptr: i64, start: i64, len: i64) -> String`
  * `[ ]` `rt_raw_put_f64_fixed(raw_ptr: i64, write_off: i64, scaled_val: i64, frac_digits: i64) -> i64` `[Tier 1]` *(定点/浮点格式化)*
  * `[ ]` `rt_utf8_validate(raw_ptr: i64, start: i64, len: i64) -> bool` `[Tier 1]` *(UTF-8 合法性快速校验)*
  * `[ ]` `rt_utf8_next_codepoint(raw_ptr: i64, byte_off: i64, end_off: i64) -> i64` `[Tier 1]` *(UTF-8 码点步进解码)*
* **Immix GC、原子操作与系统时钟原语 (2/5)**
  * `[x]` `rt_gc_begin_mark() -> i64`
  * `[x]` `rt_gc_sweep_epoch() -> i64`
  * `[ ]` `rt_atomic_cas_i64(raw_ptr: i64, idx: i64, expected: i64, desired: i64) -> bool` `[Tier 2]`
  * `[ ]` `rt_atomic_fetch_add_i64(raw_ptr: i64, idx: i64, delta: i64) -> i64` `[Tier 2]`
  * `[ ]` `rt_monotonic_nanos() -> i64` `[Tier 2]`

### 4.2 `std::ffi::c_abi` — 白盒 C ABI 桥接与网络字节序（当前 `13 / 24 = 54.2%`）
* **C 结构体位域与联合体操作 (10/13)**
  * `[x]` `CFrameHeader.new(version: u32, ihl: u32, dscp: u32, ecn: u32, total_len: u32, seq_id: u32) -> CFrameHeader ! CAbiError`
  * `[x]` `CFrameHeader.header_byte_len(self) -> i64`
  * `[x]` `CFrameHeader.payload_byte_len(self) -> i64`
  * `[x]` `union_from_raw(raw_val: u32) -> CWord32Union`
  * `[x]` `union_from_halves(low16: u32, high16: u32) -> CWord32Union ! CAbiError`
  * `[x]` `union_low16(u: CWord32Union) -> i64`
  * `[x]` `union_high16(u: CWord32Union) -> i64`
  * `[x]` `union_as_signed(u: CWord32Union) -> i64`
  * `[x]` `c_sizeof_frame(hdr: CFrameHeader) -> i64`
  * `[x]` `c_sizeof_union(u: CWord32Union) -> i64`
  * `[ ]` `CFrameHeader.is_ipv4(self) -> bool` `[Tier 1]`
  * `[ ]` `CFrameHeader.has_options(self) -> bool` `[Tier 1]`
  * `[ ]` `CFrameHeader.with_total_len(self, new_len: u32) -> CFrameHeader ! CAbiError` `[Tier 1]`
* **C 字节序、校验和与 Null 结尾 `CStr` 互操作 (3/11)**
  * `[x]` `c_frame_word0(hdr: CFrameHeader) -> i64`
  * `[x]` `c_bswap32(x: u32) -> i64`
  * `[x]` `c_adler32_words(raw_ptr: i64, count: i64) -> i64`
  * `[ ]` `c_bswap16(x: u32) -> i64 ! CAbiError` `[Tier 1]`
  * `[ ]` `c_bswap64(x: i64) -> i64` `[Tier 1]`
  * `[ ]` `c_htons(host16: u32) -> i64 ! CAbiError` `[Tier 1]`
  * `[ ]` `c_ntohs(net16: u32) -> i64 ! CAbiError` `[Tier 1]`
  * `[ ]` `c_htonl(host32: u32) -> i64` `[Tier 1]`
  * `[ ]` `c_ntohl(net32: u32) -> i64` `[Tier 1]`
  * `[ ]` `c_crc32_words(raw_ptr: i64, count: i64) -> i64` `[Tier 1]`
  * `[ ]` `c_str_len_bounded(raw_ptr: i64, max_len: i64) -> i64 ! CAbiError` `[Tier 2]`

### 4.3 `std::mem::raw_buf` — 确定性连续原生堆缓冲区（当前 `7 / 18 = 38.9%`）
* **分配、扩缩容与释放 (4/8)**
  * `[x]` `RawBuf.new(cap: i64) -> RawBuf ! MemError`
  * `[x]` `RawBuf.capacity(self) -> i64`
  * `[x]` `RawBuf.grow(mut self, min_cap: i64) -> i64 ! MemError`
  * `[x]` `RawBuf.release(mut self) -> i64`
  * `[ ]` `RawBuf.with_zeroed(cap: i64) -> RawBuf ! MemError` `[Tier 1]` *(分配并全零初始化)*
  * `[ ]` `RawBuf.is_allocated(self) -> bool` `[Tier 1]`
  * `[ ]` `RawBuf.shrink_to(mut self, new_cap: i64) -> i64 ! MemError` `[Tier 1]` *(收缩容量释放多余内存)*
  * `[ ]` `RawBuf.drop(own self)` `[Tier 2]` *(自动 RAII 析构，替代手工 `release`)*
* **单点读写、块操作与比较 (3/10)**
  * `[x]` `RawBuf.read_at(self, idx: i64) -> i64 ! MemError`
  * `[x]` `RawBuf.write_at(mut self, idx: i64, val: i64) -> i64 ! MemError`
  * `[x]` `RawBuf.copy_within(mut self, src_off: i64, dst_off: i64, count: i64) -> i64 ! MemError`
  * `[ ]` `RawBuf.swap_at(mut self, idx_a: i64, idx_b: i64) -> i64 ! MemError` `[Tier 1]`
  * `[ ]` `RawBuf.fill_range(mut self, start: i64, count: i64, val: i64) -> i64 ! MemError` `[Tier 1]`
  * `[ ]` `RawBuf.zero_range(mut self, start: i64, count: i64) -> i64 ! MemError` `[Tier 1]`
  * `[ ]` `RawBuf.copy_from(mut self, dst_off: i64, other: RawBuf, src_off: i64, count: i64) -> i64 ! MemError` `[Tier 1]`
  * `[ ]` `RawBuf.equals_range(self, self_off: i64, other: RawBuf, other_off: i64, count: i64) -> bool ! MemError` `[Tier 1]`
  * `[ ]` `RawBuf.compare_range(self, self_off: i64, other: RawBuf, other_off: i64, count: i64) -> i64 ! MemError` `[Tier 1]`
  * `[ ]` `RawBuf.as_raw_ptr(self) -> i64` `[Tier 1]`

### 4.4 `std::mem::arena` — 区域线性分配器与 Immix 池（当前 `7 / 18 = 38.9%`）
* **`BumpArena` 区域分配与水位管理 (5/13)**
  * `[x]` `BumpArena.new(capacity: i64) -> BumpArena ! ArenaError`
  * `[x]` `BumpArena.alloc_aligned(mut self, size_bytes: i64) -> i64 ! ArenaError`
  * `[x]` `BumpArena.checkpoint(self) -> i64`
  * `[x]` `BumpArena.rollback(mut self, watermark: i64) -> i64 ! ArenaError`
  * `[x]` `BumpArena.reset(mut self) -> i64`
  * `[ ]` `BumpArena.capacity(self) -> i64` `[Tier 1]`
  * `[ ]` `BumpArena.used_bytes(self) -> i64` `[Tier 1]`
  * `[ ]` `BumpArena.remaining_bytes(self) -> i64` `[Tier 1]`
  * `[ ]` `BumpArena.peak_bytes(self) -> i64` `[Tier 1]`
  * `[ ]` `BumpArena.alloc_count(self) -> i64` `[Tier 1]`
  * `[ ]` `BumpArena.can_alloc(self, size_bytes: i64) -> bool` `[Tier 1]`
  * `[ ]` `BumpArena.alloc_array(mut self, elem_size: i64, count: i64) -> i64 ! ArenaError` `[Tier 1]`
  * `[ ]` `BumpArena.reset_peak(mut self) -> i64` `[Tier 1]`
* **`Immix` 块/行回收器接口 (2/5)**
  * `[x]` `immix_spawn_node(id: i64, payload: i64, next: ^ImmixNode?) -> ^ImmixNode`
  * `[x]` `immix_collect_keep_two(r1: ^ImmixNode, r2: ^ImmixNode) -> i64`
  * `[ ]` `immix_active_blocks() -> i64` `[Tier 1]`
  * `[ ]` `immix_live_lines() -> i64` `[Tier 1]`
  * `[ ]` `immix_collect_all() -> i64` `[Tier 1]`

### 4.5 `std::collections::vec` — 动态连续数组 `Vec<T>`（当前 `14 / 32 = 43.8%`）
* **构造、容量查询与扩缩容 (6/8)**
  * `[x]` `Vec.new() -> Vec`
  * `[x]` `Vec.with_capacity(cap: i64) -> Vec ! VecError`
  * `[x]` `Vec.len(self) -> i64`
  * `[x]` `Vec.capacity(self) -> i64`
  * `[x]` `Vec.is_empty(self) -> bool`
  * `[x]` `Vec.reserve(mut self, additional: i64) -> i64 ! VecError`
  * `[ ]` `Vec.shrink_to_fit(mut self) -> i64 ! VecError` `[Tier 1]`
  * `[ ]` `Vec.from_repeat(val: i64, count: i64) -> Vec ! VecError` `[Tier 1]`
* **单元素读写、首尾访问与增删 (6/10)**
  * `[x]` `Vec.push(mut self, val: i64) -> i64 ! VecError`
  * `[x]` `Vec.pop(mut self) -> i64 ! VecError`
  * `[x]` `Vec.get(self, idx: i64) -> i64 ! VecError`
  * `[x]` `Vec.set(mut self, idx: i64, val: i64) -> i64 ! VecError`
  * `[x]` `Vec.insert_at(mut self, idx: i64, val: i64) -> i64 ! VecError`
  * `[x]` `Vec.remove_at(mut self, idx: i64) -> i64 ! VecError`
  * `[ ]` `Vec.first(self) -> i64 ! VecError` `[Tier 1]`
  * `[ ]` `Vec.last(self) -> i64 ! VecError` `[Tier 1]`
  * `[ ]` `Vec.swap_remove(mut self, idx: i64) -> i64 ! VecError` `[Tier 1]` *($O(1)$ 尾部替换删除)*
  * `[ ]` `Vec.swap(mut self, idx_a: i64, idx_b: i64) -> i64 ! VecError` `[Tier 1]`
* **批量变换、截断与拼接 (1/6)**
  * `[x]` `Vec.clear(mut self) -> i64`
  * `[ ]` `Vec.truncate(mut self, new_len: i64) -> i64 ! VecError` `[Tier 1]`
  * `[ ]` `Vec.resize(mut self, new_len: i64, fill_val: i64) -> i64 ! VecError` `[Tier 1]`
  * `[ ]` `Vec.fill(mut self, val: i64) -> i64` `[Tier 1]`
  * `[ ]` `Vec.extend_from(mut self, other: Vec) -> i64 ! VecError` `[Tier 1]`
  * `[ ]` `Vec.dedup_sorted(mut self) -> i64` `[Tier 1]`
* **搜索、排序、翻转与生命周期 (1/8)**
  * `[x]` `Vec.drop_vec(mut self) -> i64` *(将在 Tier 2 升级为 `drop(own self)`)*
  * `[ ]` `Vec.contains(self, target: i64) -> bool` `[Tier 1]`
  * `[ ]` `Vec.index_of(self, target: i64) -> i64` `[Tier 1]` *(未找到返回 `-1`)*
  * `[ ]` `Vec.reverse(mut self) -> i64` `[Tier 1]`
  * `[ ]` `Vec.sort_asc(mut self) -> i64` `[Tier 1]` *(原地升序排序)*
  * `[ ]` `Vec.binary_search(self, target: i64) -> i64` `[Tier 1]`
  * `[ ]` `Vec.equals(self, other: Vec) -> bool` `[Tier 1]`
  * `[ ]` `Vec.iter(self) -> i64` (`iter fn`) `[Tier 2]`

### 4.6 `std::collections::vec_deque` — 环形双端队列 `VecDeque<T>`（当前 `13 / 26 = 50.0%`）
* **构造、容量与双端推入弹出 (10/12)**
  * `[x]` `VecDeque.new() -> VecDeque`
  * `[x]` `VecDeque.with_capacity(cap: i64) -> VecDeque ! DequeError`
  * `[x]` `VecDeque.len(self) -> i64`
  * `[x]` `VecDeque.capacity(self) -> i64`
  * `[x]` `VecDeque.is_empty(self) -> bool`
  * `[x]` `VecDeque.grow_ring(mut self) -> i64 ! DequeError`
  * `[x]` `VecDeque.push_back(mut self, val: i64) -> i64 ! DequeError`
  * `[x]` `VecDeque.push_front(mut self, val: i64) -> i64 ! DequeError`
  * `[x]` `VecDeque.pop_front(mut self) -> i64 ! DequeError`
  * `[x]` `VecDeque.pop_back(mut self) -> i64 ! DequeError`
  * `[ ]` `VecDeque.reserve(mut self, additional: i64) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.shrink_to_fit(mut self) -> i64 ! DequeError` `[Tier 1]`
* **首尾窥视、随机访问、旋转与线性化 (3/14)**
  * `[x]` `VecDeque.get(self, logical_idx: i64) -> i64 ! DequeError`
  * `[x]` `VecDeque.clear(mut self) -> i64`
  * `[x]` `VecDeque.drop_deque(mut self) -> i64`
  * `[ ]` `VecDeque.front(self) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.back(self) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.set(mut self, logical_idx: i64, val: i64) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.swap(mut self, idx_a: i64, idx_b: i64) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.truncate(mut self, new_len: i64) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.make_contiguous(mut self) -> i64 ! DequeError` `[Tier 1]` *(重排使 `head == 0`)*
  * `[ ]` `VecDeque.rotate_left(mut self, k: i64) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.rotate_right(mut self, k: i64) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.contains(self, target: i64) -> bool` `[Tier 1]`
  * `[ ]` `VecDeque.extend_back(mut self, other: VecDeque) -> i64 ! DequeError` `[Tier 1]`
  * `[ ]` `VecDeque.iter(self) -> i64` (`iter fn`) `[Tier 2]`

### 4.7 `std::collections::hash_map` — 开放寻址哈希表 `HashMap<K, V>`（当前 `11 / 24 = 45.8%`）
* **构造、容量、负载因子与扩容 (6/10)**
  * `[x]` `HashMap.new() -> HashMap`
  * `[x]` `HashMap.with_capacity(initial_cap: i64) -> HashMap ! MapError`
  * `[x]` `HashMap.len(self) -> i64`
  * `[x]` `HashMap.capacity(self) -> i64`
  * `[x]` `HashMap.is_empty(self) -> bool`
  * `[x]` `HashMap.rehash_to(mut self, new_cap: i64) -> i64 ! MapError`
  * `[ ]` `HashMap.reserve(mut self, additional: i64) -> i64 ! MapError` `[Tier 1]`
  * `[ ]` `HashMap.shrink_to_fit(mut self) -> i64 ! MapError` `[Tier 1]`
  * `[ ]` `HashMap.tombstone_count(self) -> i64` `[Tier 1]`
  * `[ ]` `HashMap.clear(mut self) -> i64` `[Tier 1]`
* **键值增删改查、Upsert 与集合遍历 (5/14)**
  * `[x]` `HashMap.insert(mut self, key: i64, val: i64) -> i64 ! MapError`
  * `[x]` `HashMap.get(self, key: i64) -> i64 ! MapError`
  * `[x]` `HashMap.contains_key(self, key: i64) -> bool`
  * `[x]` `HashMap.remove(mut self, key: i64) -> i64 ! MapError`
  * `[x]` `HashMap.drop_map(mut self) -> i64`
  * `[ ]` `HashMap.get_or_default(self, key: i64, default_val: i64) -> i64` `[Tier 1]`
  * `[ ]` `HashMap.try_insert(mut self, key: i64, val: i64) -> bool ! MapError` `[Tier 1]` *(仅当 key 不存在时插入)*
  * `[ ]` `HashMap.upsert_add(mut self, key: i64, delta: i64) -> i64 ! MapError` `[Tier 1]` *(计数器累加模式)*
  * `[ ]` `HashMap.extend_from(mut self, other: HashMap) -> i64 ! MapError` `[Tier 1]`
  * `[ ]` `HashMap.equals(self, other: HashMap) -> bool` `[Tier 1]`
  * `[ ]` `HashMap.keys(self) -> i64` (`iter fn`) `[Tier 2]`
  * `[ ]` `HashMap.values(self) -> i64` (`iter fn`) `[Tier 2]`
  * `[ ]` `HashMap.iter(self) -> (i64, i64)` (`iter fn`) `[Tier 2]`
  * `[ ]` `HashMap.drop(own self)` `[Tier 2]`

### 4.8 `std::collections::lru_cache` — 有界双向链表缓存 `LruCache<K, V>`（当前 `7 / 20 = 35.0%`）
* **已有方法 (7/20)**：`[x] new`, `[x] len`, `[x] promote_slot`, `[x] put`, `[x] get_promote`, `[x] peek`, `[x] drop_cache`
* **待补齐生产方法 (13/20)**：
  * `[ ]` `LruCache.capacity(self) -> i64` `[Tier 1]`
  * `[ ]` `LruCache.is_empty(self) -> bool` `[Tier 1]`
  * `[ ]` `LruCache.is_full(self) -> bool` `[Tier 1]`
  * `[ ]` `LruCache.contains_key(self, key: i64) -> bool` `[Tier 1]`
  * `[ ]` `LruCache.remove(mut self, key: i64) -> i64 ! LruError` `[Tier 1]`
  * `[ ]` `LruCache.pop_lru(mut self) -> i64 ! LruError` `[Tier 1]` *(主动淘汰并返回最久未用项)*
  * `[ ]` `LruCache.peek_mru_key(self) -> i64 ! LruError` `[Tier 1]`
  * `[ ]` `LruCache.peek_lru_key(self) -> i64 ! LruError` `[Tier 1]`
  * `[ ]` `LruCache.clear(mut self) -> i64` `[Tier 1]`
  * `[ ]` `LruCache.hit_count(self) -> i64` `[Tier 1]`
  * `[ ]` `LruCache.miss_count(self) -> i64` `[Tier 1]`
  * `[ ]` `LruCache.eviction_count(self) -> i64` `[Tier 1]`
  * `[ ]` `LruCache.reset_stats(mut self) -> i64` `[Tier 1]`

### 4.9 `std::str::str_view` — 零拷贝字符串切片视图 `StrSliceView`（当前 `8 / 24 = 33.3%`）
* **已有方法 (8/24)**：`[x] from_bounds`, `[x] len`, `[x] is_empty`, `[x] end_offset`, `[x] advance`, `[x] truncate_len`, `[x] sub_slice`, `[x] slice_str`
* **待补齐生产方法 (16/24)**：
  * `[ ]` `StrSliceView.from_str(s: str) -> StrSliceView` `[Tier 1]`
  * `[ ]` `StrSliceView.byte_at(self, raw: str, rel_idx: i64) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.starts_with(self, raw: str, prefix: str) -> bool ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.ends_with(self, raw: str, suffix: str) -> bool ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.contains_str(self, raw: str, needle: str) -> bool ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.find_byte(self, raw: str, target_byte: i64) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.rfind_byte(self, raw: str, target_byte: i64) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.find_str(self, raw: str, needle: str) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.trim_ascii_start(mut self, raw: str) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.trim_ascii_end(mut self, raw: str) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.trim_ascii(mut self, raw: str) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.split_once_byte(self, raw: str, delim_byte: i64) -> (StrSliceView, StrSliceView) ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.eq_ignore_ascii_case(self, raw: str, other: str) -> bool ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.parse_i64(self, raw: str) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.parse_u64(self, raw: str) -> i64 ! StrError` `[Tier 1]`
  * `[ ]` `StrSliceView.is_valid_utf8(self, raw: str) -> bool ! StrError` `[Tier 1]`

### 4.10 `std::str::string_buf` — 动态可变字符串构建器 `StringBuf`（当前 `13 / 26 = 50.0%`）
* **已有方法 (13/26)**：`[x] new`, `[x] with_capacity`, `[x] len`, `[x] capacity`, `[x] push_byte`, `[x] push_str`, `[x] push_repeat`, `[x] byte_at`, `[x] truncate`, `[x] equals_str`, `[x] to_sso_string`, `[x] fnv1a_hash`, `[x] drop_string`
* **待补齐生产方法 (13/26)**：
  * `[ ]` `StringBuf.is_empty(self) -> bool` `[Tier 1]`
  * `[ ]` `StringBuf.clear(mut self) -> i64` `[Tier 1]`
  * `[ ]` `StringBuf.reserve(mut self, additional: i64) -> i64 ! StringError` `[Tier 1]`
  * `[ ]` `StringBuf.shrink_to_fit(mut self) -> i64 ! StringError` `[Tier 1]`
  * `[ ]` `StringBuf.pop_byte(mut self) -> i64 ! StringError` `[Tier 1]`
  * `[ ]` `StringBuf.push_i64(mut self, val: i64) -> i64 ! StringError` `[Tier 1]`
  * `[ ]` `StringBuf.push_hex_u32(mut self, val: i64, digits: i64) -> i64 ! StringError` `[Tier 1]`
  * `[ ]` `StringBuf.push_utf8_codepoint(mut self, cp: i64) -> i64 ! StringError` `[Tier 1]`
  * `[ ]` `StringBuf.starts_with(self, prefix: str) -> bool` `[Tier 1]`
  * `[ ]` `StringBuf.ends_with(self, suffix: str) -> bool` `[Tier 1]`
  * `[ ]` `StringBuf.replace_byte(mut self, from_byte: i64, to_byte: i64) -> i64 ! StringError` `[Tier 1]`
  * `[ ]` `StringBuf.to_ascii_lowercase(mut self) -> i64` `[Tier 1]`
  * `[ ]` `StringBuf.to_ascii_uppercase(mut self) -> i64` `[Tier 1]`

### 4.11 `std::str::fmt` — 受限变参 `@spin` 格式化与流缓冲（当前 `25 / 34 = 73.5%`）
* **已有函数与方法 (25/34)**：`[x] format`, `[x] format_with`, `[x] RoleBadge.new`, `[x] RoleBadge.to_str`, `[x] KvTag.new`, `[x] KvTag.fmt_into`, `[x] FmtBuffer.in_arena`, `[x] FmtBuffer.with_capacity`, `[x] FmtBuffer.len`, `[x] FmtBuffer.capacity`, `[x] FmtBuffer.clear`, `[x] FmtBuffer.put_str`, `[x] FmtBuffer.put_string`, `[x] FmtBuffer.put_i64`, `[x] FmtBuffer.put_hex_u32`, `[x] FmtBuffer.put_hex_upper_u32`, `[x] FmtBuffer.put_pad_zero`, `[x] FmtBuffer.put_bin_u32`, `[x] FmtBuffer.put_grouped_i64`, `[x] FmtBuffer.put_spec`, `[x] FmtBuffer.put_bool`, `[x] FmtBuffer.equals_str`, `[x] FmtBuffer.to_sso_string`, `[x] FmtBuffer.slice_to_sso`, `[x] FmtBuffer.drop_fmt`
* **待补齐生产方法 (9/34)**：
  * `[ ]` `FmtBuffer.is_empty(self) -> bool` `[Tier 1]`
  * `[ ]` `FmtBuffer.remaining_capacity(self) -> i64` `[Tier 1]`
  * `[ ]` `FmtBuffer.put_ascii_byte(mut self, ch: i64) -> i64 ! FmtError` `[Tier 1]`
  * `[ ]` `FmtBuffer.put_repeat_byte(mut self, ch: i64, count: i64) -> i64 ! FmtError` `[Tier 1]`
  * `[ ]` `FmtBuffer.put_pad_left_str(mut self, s: str, width: i64, pad_ch: i64) -> i64 ! FmtError` `[Tier 1]`
  * `[ ]` `FmtBuffer.put_pad_right_str(mut self, s: str, width: i64, pad_ch: i64) -> i64 ! FmtError` `[Tier 1]`
  * `[ ]` `FmtBuffer.put_oct_u32(mut self, val: i64, digits: i64) -> i64 ! FmtError` `[Tier 1]`
  * `[ ]` `FmtBuffer.put_fixed_dec(mut self, scaled_val: i64, frac_digits: i64) -> i64 ! FmtError` `[Tier 1]`
  * `[ ]` `format_into_buf(mut fb: FmtBuffer, culture: Culture, ...args: Formattable) -> i64 ! FmtError` `[Tier 1]`

### 4.12 `std::io::cursor` — 内存可寻址流游标 `IoCursor`（当前 `8 / 20 = 40.0%`）
* **已有方法 (8/20)**：`[x] new`, `[x] with_capacity`, `[x] remaining`, `[x] write_word`, `[x] read_word`, `[x] seek_to`, `[x] rewind`, `[x] drop_cursor`
* **待补齐生产方法 (12/20)**：
  * `[ ]` `IoCursor.position(self) -> i64` `[Tier 1]`
  * `[ ]` `IoCursor.filled_len(self) -> i64` `[Tier 1]`
  * `[ ]` `IoCursor.capacity(self) -> i64` `[Tier 1]`
  * `[ ]` `IoCursor.is_eof(self) -> bool` `[Tier 1]`
  * `[ ]` `IoCursor.seek_relative(mut self, delta: i64) -> i64 ! CursorError` `[Tier 1]`
  * `[ ]` `IoCursor.seek_to_end(mut self) -> i64` `[Tier 1]`
  * `[ ]` `IoCursor.peek_word(self) -> i64 ! CursorError` `[Tier 1]`
  * `[ ]` `IoCursor.write_u16_le(mut self, val: i64) -> i64 ! CursorError` `[Tier 1]`
  * `[ ]` `IoCursor.read_u16_le(mut self) -> i64 ! CursorError` `[Tier 1]`
  * `[ ]` `IoCursor.write_u32_le(mut self, val: i64) -> i64 ! CursorError` `[Tier 1]`
  * `[ ]` `IoCursor.read_u32_le(mut self) -> i64 ! CursorError` `[Tier 1]`
  * `[ ]` `IoCursor.clear(mut self) -> i64` `[Tier 1]`

### 4.13 `std::io::buf_io` — 缓冲读写通道 `BufChannel`（当前 `7 / 18 = 38.9%`）
* **已有方法 (7/18)**：`[x] with_capacity`, `[x] unread_len`, `[x] write_frame`, `[x] read_frame`, `[x] compact`, `[x] flush_all`, `[x] drop_channel`
* **待补齐生产方法 (11/18)**：
  * `[ ]` `BufChannel.new() -> BufChannel` `[Tier 1]`
  * `[ ]` `BufChannel.capacity(self) -> i64` `[Tier 1]`
  * `[ ]` `BufChannel.is_empty(self) -> bool` `[Tier 1]`
  * `[ ]` `BufChannel.available_write_cap(self) -> i64` `[Tier 1]`
  * `[ ]` `BufChannel.flushed_total(self) -> i64` `[Tier 1]`
  * `[ ]` `BufChannel.peek_frame(self) -> i64 ! BufIoError` `[Tier 1]`
  * `[ ]` `BufChannel.skip_frames(mut self, count: i64) -> i64 ! BufIoError` `[Tier 1]`
  * `[ ]` `BufChannel.reserve(mut self, additional: i64) -> i64 ! BufIoError` `[Tier 1]`
  * `[ ]` `BufChannel.write_repeat_frame(mut self, payload: i64, count: i64) -> i64 ! BufIoError` `[Tier 1]`
  * `[ ]` `BufChannel.drain_count(mut self, count: i64) -> i64 ! BufIoError` `[Tier 1]`
  * `[ ]` `BufChannel.clear_reset(mut self) -> i64` `[Tier 1]`

### 4.14 `std::io::path_buf` — 防逃逸规范化路径构建器 `PathBuf`（当前 `7 / 18 = 38.9%`）
* **已有方法 (7/18)**：`[x] new`, `[x] depth`, `[x] push_segment`, `[x] pop_segment`, `[x] normalize_parent`, `[x] leaf_segment`, `[x] drop_path`
* **待补齐生产方法 (11/18)**：
  * `[ ]` `PathBuf.is_absolute(self) -> bool` `[Tier 1]`
  * `[ ]` `PathBuf.is_relative(self) -> bool` `[Tier 1]`
  * `[ ]` `PathBuf.is_empty(self) -> bool` `[Tier 1]`
  * `[ ]` `PathBuf.root_segment(self) -> i64 ! PathError` `[Tier 1]`
  * `[ ]` `PathBuf.segment_at(self, idx: i64) -> i64 ! PathError` `[Tier 1]`
  * `[ ]` `PathBuf.parent_segment(self) -> i64 ! PathError` `[Tier 1]`
  * `[ ]` `PathBuf.has_prefix(self, prefix: PathBuf) -> bool` `[Tier 1]`
  * `[ ]` `PathBuf.join_from(mut self, child: PathBuf) -> i64 ! PathError` `[Tier 1]`
  * `[ ]` `PathBuf.equals_path(self, other: PathBuf) -> bool` `[Tier 1]`
  * `[ ]` `PathBuf.clear(mut self) -> i64` `[Tier 1]`
  * `[ ]` `PathBuf.iter_segments(self) -> i64` (`iter fn`) `[Tier 2]`

### 4.15 `std::codec::varint` — LEB128 与 ZigZag 流编解码器（当前 `7 / 18 = 38.9%`）
* **已有函数与方法 (7/18)**：`[x] zigzag_encode`, `[x] zigzag_decode`, `[x] VarintStream.with_capacity`, `[x] VarintStream.unread_bytes`, `[x] VarintStream.encode_u64`, `[x] VarintStream.decode_u64`, `[x] VarintStream.drop_stream`
* **待补齐生产方法 (11/18)**：
  * `[ ]` `encoded_size_u64(val: i64) -> i64 ! CodecError` `[Tier 1]`
  * `[ ]` `encoded_size_sint64(val: i64) -> i64` `[Tier 1]`
  * `[ ]` `VarintStream.new() -> VarintStream` `[Tier 1]`
  * `[ ]` `VarintStream.is_empty(self) -> bool` `[Tier 1]`
  * `[ ]` `VarintStream.encode_sint64(mut self, val: i64) -> i64 ! CodecError` `[Tier 1]` *(ZigZag + LEB128 一步编码)*
  * `[ ]` `VarintStream.decode_sint64(mut self) -> i64 ! CodecError` `[Tier 1]` *(LEB128 + ZigZag 一步解码)*
  * `[ ]` `VarintStream.encode_fixed32_le(mut self, val: i64) -> i64 ! CodecError` `[Tier 1]`
  * `[ ]` `VarintStream.decode_fixed32_le(mut self) -> i64 ! CodecError` `[Tier 1]`
  * `[ ]` `VarintStream.peek_byte(self) -> i64 ! CodecError` `[Tier 1]`
  * `[ ]` `VarintStream.rewind_read(mut self) -> i64` `[Tier 1]`
  * `[ ]` `VarintStream.clear(mut self) -> i64` `[Tier 1]`

---

## 5. Wave B & Wave C 待建生产模块 API 清单 (`8 New Core & System Modules`)

### 5.1 Wave B：基础数学、哈希比较与通用编解码（纯内存 `allow_effects = []`，共 60 项 API）
1. **`std::core::cmp_hash`（比较、区间裁剪与确定性哈希，目标 15 项 API）**
   * `[ ]` `min_i64`, `[ ]` `max_i64`, `[ ]` `clamp_i64`, `[ ]` `cmp_i64`, `[ ]` `abs_diff_i64`
   * `[ ]` `fnv1a_init`, `[ ]` `fnv1a_mix_i64`, `[ ]` `fnv1a_mix_str`, `[ ]` `murmur_avalanch64`
   * `[ ]` `SipHasher.new`, `[ ]` `SipHasher.write_i64`, `[ ]` `SipHasher.write_str`, `[ ]` `SipHasher.finish`, `[ ]` `SipHasher.reset`, `[ ]` `hash_combine`
2. **`std::math::num`（安全算术、位运算与整数数论，目标 15 项 API）**
   * `[ ]` `checked_add`, `[ ]` `checked_sub`, `[ ]` `checked_mul`, `[ ]` `checked_div`, `[ ]` `checked_rem`
   * `[ ]` `saturating_add`, `[ ]` `saturating_sub`, `[ ]` `saturating_mul`
   * `[ ]` `abs_i64`, `[ ]` `pow_i64`, `[ ]` `isqrt_i64`, `[ ]` `gcd_i64`, `[ ]` `lcm_i64`, `[ ]` `next_power_of_two`, `[ ]` `popcount_u64`
3. **`std::codec::hex_base64`（Hex / Base64 / CRC32 编解码，目标 15 项 API）**
   * `[ ]` `hex_char_to_nibble`, `[ ]` `nibble_to_hex_lower`, `[ ]` `nibble_to_hex_upper`
   * `[ ]` `HexCodec.encode_u64`, `[ ]` `HexCodec.decode_u64`, `[ ]` `HexCodec.encode_str`, `[ ]` `HexCodec.decode_to_buf`
   * `[ ]` `Base64Codec.encoded_len`, `[ ]` `Base64Codec.decoded_max_len`, `[ ]` `Base64Codec.encode_triplet`, `[ ]` `Base64Codec.decode_quad`
   * `[ ]` `Crc32.new`, `[ ]` `Crc32.update_byte`, `[ ]` `Crc32.update_str`, `[ ]` `Crc32.finalize`
4. **`std::codec::json_scan`（零拷贝 JSON Token 扫描与构建器，目标 15 项 API）**
   * `[ ]` `JsonScanner.new`, `[ ]` `JsonScanner.skip_whitespace`, `[ ]` `JsonScanner.peek_kind`, `[ ]` `JsonScanner.next_token`
   * `[ ]` `JsonScanner.read_string_view`, `[ ]` `JsonScanner.read_i64`, `[ ]` `JsonScanner.read_bool`, `[ ]` `JsonScanner.expect_colon`, `[ ]` `JsonScanner.expect_comma_or_end`
   * `[ ]` `JsonWriter.new`, `[ ]` `JsonWriter.begin_object`, `[ ]` `JsonWriter.end_object`, `[ ]` `JsonWriter.put_key_str`, `[ ]` `JsonWriter.put_key_i64`, `[ ]` `JsonWriter.to_sso_string`

### 5.2 Wave C：操作系统、时间与结构化并发（需受控效应权限，共 60 项 API）
5. **`std::time::clock`（单调时钟与时间跨度 `Duration` / `Instant`，`effects [Time]`，目标 14 项 API）**
   * `[ ]` `Duration.from_nanos`, `[ ]` `Duration.from_micros`, `[ ]` `Duration.from_millis`, `[ ]` `Duration.from_secs`
   * `[ ]` `Duration.as_nanos`, `[ ]` `Duration.as_millis`, `[ ]` `Duration.as_secs`, `[ ]` `Duration.checked_add`, `[ ]` `Duration.checked_sub`
   * `[ ]` `Instant.now`, `[ ]` `Instant.elapsed`, `[ ]` `Instant.duration_since`, `[ ]` `Instant.add_duration`, `[ ]` `Instant.is_before`
6. **`std::fs::file`（文件句柄、读写与目录元数据，`effects [IO]`，目标 16 项 API）**
   * `[ ]` `File.open_read`, `[ ]` `File.open_write`, `[ ]` `File.create_new`, `[ ]` `File.read_into`, `[ ]` `File.write_all`
   * `[ ]` `File.seek`, `[ ]` `File.flush`, `[ ]` `File.file_size`, `[ ]` `File.close` (`@scoped` / `drop(own self)`)
   * `[ ]` `fs_exists`, `[ ]` `fs_is_file`, `[ ]` `fs_is_dir`, `[ ]` `fs_read_to_string`, `[ ]` `fs_write_string`, `[ ]` `fs_remove_file`, `[ ]` `fs_create_dir`
7. **`std::env::args`（命令行参数、环境变量与工作目录，`effects [Env]`，目标 14 项 API）**
   * `[ ]` `args_count`, `[ ]` `arg_at`, `[ ]` `env_get`, `[ ]` `env_has`, `[ ]` `current_dir`, `[ ]` `temp_dir`
   * `[ ]` `CliParser.new`, `[ ]` `CliParser.has_flag`, `[ ]` `CliParser.get_option_str`, `[ ]` `CliParser.get_option_i64`, `[ ]` `CliParser.positional_count`, `[ ]` `CliParser.positional_at`, `[ ]` `os_name`, `[ ]` `arch_name`
8. **`std::fiber::channel`（结构化协程作用域与有界通道，`effects [Async, Parallel]`，目标 16 项 API）**
   * `[ ]` `Channel.with_capacity`, `[ ]` `Channel.send`, `[ ]` `Channel.try_send`, `[ ]` `Channel.recv`, `[ ]` `Channel.try_recv`, `[ ]` `Channel.close`, `[ ]` `Channel.is_closed`, `[ ]` `Channel.len`
   * `[ ]` `FiberScope.new`, `[ ]` `FiberScope.spawn`, `[ ]` `FiberScope.join_all`, `[ ]` `FiberScope.cancel_all`, `[ ]` `FiberScope.active_count`, `[ ]` `par_map_range`, `[ ]` `par_reduce_sum`, `[ ]` `yield_now`

---

## 6. 自动化审计工具 (`spindle std-check`) 与迭代执行纪律

为确保这份清单成为实时生效的工程标尺，我们在 `compiler/spindle/spindle.py` 中内置 **`spindle std-check`** 子命令：
1. **实时 AST 扫描与清单比对**：
   ```powershell
   python compiler/spindle/spindle.py std-check
   ```
   该命令直接解析 `std/Tapestry.toml` 及各模块的 `.jni` 蓝图 AST，将已声明的 `pub fn` 签名与清单中的 `Target APIs` 逐一核对，实时计算：
   * 每个模块的 **已实现 API 数 / 目标 API 数** 与完成百分比；
   * 已实现部分 vs 缺失方法列表（`missing_tier1_apis` / `missing_tier2_apis`）；
   * 六维质量门禁（`G1`~`G6`）的达标状态与当前所处 `Tier` 等级。
2. **分批推进策略（小步快跑）**：
   * **Step 1（Wave A `Tier 0 -> Tier 1` 补全）**：按 `collections` $\rightarrow$ `mem` $\rightarrow$ `str` $\rightarrow$ `io & codec` $\rightarrow$ `rt & ffi` 的优先级，分批补齐现有 15 个模块缺失的 180 个高频生产方法，使 Wave A 的 API 完备度从 **48.9% 提升至 100%**；
   * **Step 2（Wave B 纯计算新模块建设）**：新建 `std::core::cmp_hash`、`std::math::num`、`std::codec::hex_base64`、`std::codec::json_scan` 4 个模块；
   * **Step 3（`Tier 2` 泛型 `<T>`、自动 `drop(own self)` 与 Wave C 系统层落地）**：结合编译器泛型与 `effects [IO, Env, Time, Async]` 演进，升级 `Tier 2` 并将总完成度推向 100%。
