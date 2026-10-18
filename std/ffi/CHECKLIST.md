# `std::ffi` 子域意图蓝图与四阶段 API 检查清单 (`std/ffi/CHECKLIST.md`)

> **所属层级**：Layer 0（底座 FFI 桥接层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`c_abi.jni`](./c_abi.jni) / [`c_abi.jn`](./c_abi.jn)  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain ffi`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::ffi` 负责将外部 C99 数据结构（`@repr(C) struct`、`@bits(N)` 位域、`@repr(C) union`）、网络字节序转换（Endianness）与校验和计算封装为 100% 白盒可验证的 `.jni` 蓝图，消除黑盒 `#include` 头文件的内存越界与位域溢出风险。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (CStr 视图) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::ffi::c_abi`** | [`c_abi.jni`](./c_abi.jni) | `13 / 13` ✅ | `0 / 7` 🎯 | `0 / 2` ⏳ | `0 / 2` ⏳ | **13 / 24** (`54.2%`) |

---

## 3. `std::ffi::c_abi` 四阶段 API 清单 (`Stage 1 ~ Stage 4`)

### 🟢 Stage 1：最小契约骨架 (`Skeleton` — `13 / 13` 已完成 ✅)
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
* `[x]` `c_frame_word0(hdr: CFrameHeader) -> i64`
* `[x]` `c_bswap32(x: u32) -> i64`
* `[x]` `c_adler32_words(raw_ptr: i64, count: i64) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`Core Production APIs` — `0 / 7` 待完成)
> **意图说明**：补齐 `CFrameHeader` 协议字段谓词与不可变更新方法，以及 16/32 位网络字节序（`htons`/`ntohs`/`htonl`/`ntohl`）转换函数。
* `[ ]` `CFrameHeader.is_ipv4(self) -> bool` — *契约：`ensures result == (self.version == 4)`*
* `[ ]` `CFrameHeader.has_options(self) -> bool` — *契约：`ensures result == (self.ihl > 5)`*
* `[ ]` `CFrameHeader.with_total_len(self, new_len: u32) -> CFrameHeader ! CAbiError` — *契约：`requires new_len >= 20 && new_len <= 65535 && new_len >= self.ihl * 4 else CAbiError.PayloadUnderflow`，`ensures result.total_len == new_len`*
* `[ ]` `c_bswap16(x: u32) -> i64 ! CAbiError` — *契约：`requires x >= 0 && x <= 65535 else CAbiError.BitfieldOverflow`，`ensures result >= 0 && result <= 65535`*
* `[ ]` `c_htons(host16: u32) -> i64 ! CAbiError` — *契约：`requires host16 >= 0 && host16 <= 65535 else CAbiError.BitfieldOverflow`，`ensures result >= 0 && result <= 65535`*
* `[ ]` `c_ntohs(net16: u32) -> i64 ! CAbiError` — *契约：`requires net16 >= 0 && net16 <= 65535 else CAbiError.BitfieldOverflow`，`ensures result >= 0 && result <= 65535`*
* `[ ]` `c_htonl(host32: u32) -> i64` — *契约：`ensures result >= 0`*

### ⏳ Stage 3：C 字符串边界视图与 64 位字节序 (`CStr & 64-bit Endian` — `0 / 2` 待完成)
* `[ ]` `c_bswap64(x: i64) -> i64`
* `[ ]` `c_str_len_bounded(raw_ptr: i64, max_len: i64) -> i64 ! CAbiError`

### ⏳ Stage 4：硬件 CRC32 与动态符号重定位桥接 (`CRC32 & Dylib` — `0 / 2` 待完成)
* `[ ]` `c_crc32_words(raw_ptr: i64, count: i64) -> i64`
* `[ ]` `c_ntohl(net32: u32) -> i64`

---

## 4. 子 Agent 闭环执行 SOP (`Intent -> .jni -> .jn -> Verify`)
1. 先在 [`c_abi.jni`](./c_abi.jni) 中声明目标 Stage 的函数与霍尔契约，并补充 `@example`；
2. 再在 [`c_abi.jn`](./c_abi.jn) 与 [`c_abi.rs`](./c_abi.rs) 中实现；
3. 运行 `python compiler/jenny-flow/jenny_flow.py std/ffi/c_abi.jni` 与 `python compiler/spindle/spindle.py std-check --domain ffi` 验收并勾选 `[x]`。
