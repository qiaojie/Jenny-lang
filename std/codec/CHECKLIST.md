# `std::codec` 子域意图蓝图与四阶段 API 检查清单 (`std/codec/CHECKLIST.md`)

> **所属层级**：Layer 3（二进制与文本协议编解码层，依赖 `std::mem::raw_buf`）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`varint.jni`](./varint.jni) / [`varint.jn`](./varint.jn)  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain codec`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::codec` 提供带严格字节水位不变式（`0 <= read_off <= write_off <= buf.cap`）的流式协议编解码器，确保在解析外部不可信二进制流（如 Protobuf / Wasm LEB128 变长整数）时，100% 静态或运行期拦截截断（`UnexpectedEof`）与 64 位溢出（`VarintOverflow`）。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (定长编解码) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::codec::varint`** | [`varint.jni`](./varint.jni) | `7 / 7` ✅ | `0 / 8` 🎯 | `0 / 2` ⏳ | `0 / 1` ⏳ | **7 / 18** (`38.9%`) |

---

## 3. `std::codec::varint` 四阶段 API 清单 (`7 / 18`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `zigzag_encode(val: i64) -> i64`
* `[x]` `zigzag_decode(encoded: i64) -> i64 ! CodecError`
* `[x]` `VarintStream.with_capacity(cap: i64) -> VarintStream ! CodecError`
* `[x]` `VarintStream.unread_bytes(self) -> i64`
* `[x]` `VarintStream.encode_u64(mut self, val: i64) -> i64 ! CodecError`
* `[x]` `VarintStream.decode_u64(mut self) -> i64 ! CodecError`
* `[x]` `VarintStream.drop_stream(mut self) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`0 / 8` 待完成)
> **意图说明**：补齐编码长度预计算（`encoded_size_u64`/`encoded_size_sint64`）、零容量构造、空判断、有符号整数一步 ZigZag+LEB128 编解码（`encode_sint64`/`decode_sint64`）、读偏移回绕与清空重置。
* `[ ]` `encoded_size_u64(val: i64) -> i64 ! CodecError` — *契约：`requires val >= 0 else CodecError.NegativeUnsigned`，`ensures result >= 1 && result <= 10`*
* `[ ]` `encoded_size_sint64(val: i64) -> i64` — *契约：`ensures result >= 1 && result <= 10`*
* `[ ]` `VarintStream.new() -> VarintStream` — *契约：`ensures result.read_off == 0 && result.write_off == 0 && result.buf.cap == 0`*
* `[ ]` `VarintStream.is_empty(self) -> bool` — *契约：`ensures result == (self.read_off == self.write_off)`*
* `[ ]` `VarintStream.encode_sint64(mut self, val: i64) -> i64 ! CodecError` — *契约：`requires self.write_off + 10 <= 1048576 else CodecError.CapacityOverflow`，`ensures self.write_off > old(self.write_off)`*
* `[ ]` `VarintStream.decode_sint64(mut self) -> i64 ! CodecError` — *契约：`requires self.read_off < self.write_off else CodecError.UnexpectedEof`，`ensures self.read_off > old(self.read_off)`*
* `[ ]` `VarintStream.rewind_read(mut self) -> i64` — *契约：`ensures self.read_off == 0 && self.write_off == old(self.write_off)`*
* `[ ]` `VarintStream.clear(mut self) -> i64` — *契约：`ensures self.read_off == 0 && self.write_off == 0`*

### ⏳ Stage 3：定长 32 位小端序混合编解码 (`0 / 2` 待完成)
* `[ ]` `VarintStream.encode_fixed32_le(mut self, val: i64) -> i64 ! CodecError`
* `[ ]` `VarintStream.decode_fixed32_le(mut self) -> i64 ! CodecError`

### ⏳ Stage 4：首字节窥视与自动 RAII (`0 / 1` 待完成)
* `[ ]` `VarintStream.peek_byte(self) -> i64 ! CodecError`
