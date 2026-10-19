# `std::hash` 子域意图蓝图与四阶段 API 检查清单 (`std/hash/CHECKLIST.md`)

> **所属层级**：Layer 1（哈希特征契约、FNV-1a 与 SipHash 默认哈希器，无副作用）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：`hasher.jni`、`fnv.jni`、`siphash.jni`（待建）  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain hash`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::hash` 对标 Rust `std::hash` / `core::hash`：
1. **`std::hash::hasher`**：定义 `Hasher`（增量写入 + `finish`）、`Hash`（值向哈希器喂入字节）、`BuildHasher`（哈希器工厂）三大 trait 契约，以及 `combine` 混合原语；
2. **`std::hash::fnv`**：FNV-1a 32/64 位一次性与流式实现，非加密、极速，适用于编译器内部符号表；
3. **`std::hash::siphash`**：带密钥的 SipHash-1-3，抗 HashDoS 的默认哈希器。

**边界与去重**：现有 `StringBuf.fnv1a_hash` 保留在 `std::str`，本子域**不重复**扩展；本子域的 FNV 以 `Fnv32` / `Fnv64` 类型与 `fnv1a_32` / `fnv1a_64` 一次性函数提供。

**与 `std::collections::hash_map` 的衔接**：`hash_map` 在其 Stage 3 须通过 `BuildHasher` 泛型参数切换为 `std::hash::siphash` 的 `SipBuildHasher` 作为默认哈希器；在此之前的 Stage 1~2 可继续使用内联 FNV 以最小化依赖。

**语法铁律**：增量写入用 `mut self`，终结 `finish` 只读 `self`；严禁 `&mut self`。随机密钥来源 `std::rand::entropy`（`IO`）仅出现在 `SipBuildHasher.new_random`，其余 API 均为纯函数（`effects []`）。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/集成) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::hash::hasher`** | [`hasher.jni`](./hasher.jni) | `10 / 10` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **19 / 19** (`100.0%`) |
| **`std::hash::fnv`** | [`fnv.jni`](./fnv.jni) | `9 / 9` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **17 / 17** (`100.0%`) |
| **`std::hash::siphash`** | [`siphash.jni`](./siphash.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | **18 / 18** (`100.0%`) |
| **子域合计** | **3 个模块** | **`27 / 27` (100%)** | **`15 / 15` (100% ✅)** | **`8 / 8` (100% ✅)** | **`4 / 4` (100% ✅)** | **`54 / 54` (`100.0%`)** |

---

## 3. `std::hash::hasher` 四阶段 API 清单 (`19 / 19`)

### ✅ Stage 1：最小契约骨架 (`10 / 10` 已完成)
* `[x]` `Hasher.write_u8(mut self, v: u8) -> void` — *契约：`effects []`，增量写入一个字节*
* `[x]` `Hasher.write_u32(mut self, v: u32) -> void` — *契约：按小端字节序写入 4 字节，跨平台结果一致*
* `[x]` `Hasher.write_u64(mut self, v: u64) -> void` — *契约：按小端字节序写入 8 字节*
* `[x]` `Hasher.write_i64(mut self, v: i64) -> void` — *契约：等价于 `write_u64(v as u64)`*
* `[x]` `Hasher.write_bytes(mut self, data: []u8) -> void` — *契约：等价于逐字节 `write_u8`，不写入长度前缀*
* `[x]` `Hasher.finish(self) -> u64` — *契约：只读，不改变状态；可重复调用得到相同结果*
* `[x]` `Hasher.reset(mut self) -> void` — *契约：`ensures` 状态等价于刚构造的哈希器*
* `[x]` `Hash.hash_into(self, mut state: Hasher) -> void` — *契约：`a == b` 蕴含 `hash(a) == hash(b)`（Eq/Hash 一致性）*
* `[x]` `BuildHasher.build_hasher(self) -> Hasher` — *契约：同一 `BuildHasher` 构造的哈希器对相同输入产出相同哈希*
* `[x]` `hasher_combine(seed: u64, h: u64) -> u64` — *契约：纯函数，非交换（顺序敏感），用于组合多个字段哈希*

### ✅ Stage 2：扩展写入与便捷入口 (`5 / 5` 已完成)
* `[x]` `Hasher.write_u16(mut self, v: u16) -> void` — *契约：小端 2 字节*
* `[x]` `Hasher.write_bool(mut self, v: bool) -> void` — *契约：等价于 `write_u8(1 / 0)`*
* `[x]` `Hasher.write_str(mut self, s: str) -> void` — *契约：写入字节后追加 `0xFF` 终止符，避免 `("ab","c")` 与 `("a","bc")` 冲突*
* `[x]` `Hasher.write_len_prefix(mut self, n: i64) -> void` — *契约：`requires n >= 0`，用于变长集合的前缀区分*
* `[x]` `BuildHasher.hash_one(self, value: Hash) -> u64` — *契约：等价于 `build_hasher` → `hash_into` → `finish`*

### ✅ Stage 3：泛型组合与无序集合 (`3 / 3` 已完成)
* `[x]` `Hash.hash_slice<T>(xs: []T, mut state: Hasher) -> void` — *契约：`T: Hash`，先写长度前缀再逐元素*
* `[x]` `Hash.hash_option<T>(v: T?, mut state: Hasher) -> void` — *契约：`T: Hash`，`none` 与 `some` 写入不同判别字节*
* `[x]` `hasher_combine_unordered(h1: u64, h2: u64) -> u64` — *契约：满足交换律与结合律，用于 `HashSet` 等无序集合的哈希*

### ✅ Stage 4：宽哈希输出 (`1 / 1` 已完成)
* `[x]` `Hasher.finish_u128(self) -> u128` — *契约：只读；低 64 位等于 `finish()` 的结果*

---

## 4. `std::hash::fnv` 四阶段 API 清单 (`17 / 17`)

### ✅ Stage 1：最小契约骨架 (`9 / 9` 已完成)
* `[x]` `fnv1a_32(data: []u8) -> u32` — *契约：offset basis `0x811C9DC5`，prime `0x01000193`；空输入返回 basis*
* `[x]` `fnv1a_64(data: []u8) -> u64` — *契约：offset basis `0xCBF29CE484222325`，prime `0x100000001B3`；空输入返回 basis*
* `[x]` `Fnv32.new() -> Fnv32` — *契约：`ensures` 状态为 32 位 offset basis*
* `[x]` `Fnv32.write_bytes(mut self, data: []u8) -> void` — *契约：与一次性 `fnv1a_32` 分块等价*
* `[x]` `Fnv32.finish(self) -> u32` — *契约：只读，可重复调用*
* `[x]` `Fnv64.new() -> Fnv64` — *契约：`ensures` 状态为 64 位 offset basis*
* `[x]` `Fnv64.write_u8(mut self, v: u8) -> void` — *契约：`state = (state ^ v) * prime`*
* `[x]` `Fnv64.write_bytes(mut self, data: []u8) -> void` — *契约：任意分块写入结果与整块一次性一致*
* `[x]` `Fnv64.finish(self) -> u64` — *契约：只读，可重复调用*

### ✅ Stage 2：重置、变体与按位写入 (`5 / 5` 已完成)
* `[x]` `Fnv32.write_u8(mut self, v: u8) -> void` — *契约：同 `Fnv64.write_u8`，32 位参数*
* `[x]` `Fnv32.reset(mut self) -> void` — *契约：回到 offset basis*
* `[x]` `Fnv64.reset(mut self) -> void` — *契约：回到 offset basis*
* `[x]` `fnv1_32(data: []u8) -> u32` — *契约：FNV-1（先乘后异或）变体，仅用于兼容外部数据*
* `[x]` `fnv1_64(data: []u8) -> u64` — *契约：FNV-1（先乘后异或）变体，仅用于兼容外部数据*

### ✅ Stage 3：特征集成 (`2 / 2` 已完成)
* `[x]` `Fnv64.as_hasher(own self) -> Hasher` — *契约：`own self` 转移所有权，实现 `Hasher` trait；`write_u32/u64` 小端*
* `[x]` `Fnv64Builder.build_hasher(self) -> Hasher` — *契约：实现 `BuildHasher`，无状态、无密钥*

### ✅ Stage 4：种子化与文档警示 (`1 / 1` 已完成)
* `[x]` `fnv1a_64_seeded(seed: u64, data: []u8) -> u64` — *契约：以 `seed` 替代 offset basis；文档须明确“非抗 HashDoS”，不得用于不受信输入*

---

## 5. `std::hash::siphash` 四阶段 API 清单 (`18 / 18`)

### ✅ Stage 1：最小契约骨架 (`8 / 8` 已完成)
* `[x]` `SipKey.from_u64s(k0: u64, k1: u64) -> SipKey` — *契约：纯函数，`ensures` 密钥保存 128 位*
* `[x]` `SipHasher13.new_with_key(key: SipKey) -> SipHasher13` — *契约：按 SipHash-1-3 初始化 `v0..v3`*
* `[x]` `SipHasher13.write_u8(mut self, v: u8) -> void` — *契约：增量缓冲，满 8 字节执行 1 轮压缩*
* `[x]` `SipHasher13.write_u32(mut self, v: u32) -> void` — *契约：小端 4 字节*
* `[x]` `SipHasher13.write_u64(mut self, v: u64) -> void` — *契约：小端 8 字节*
* `[x]` `SipHasher13.write_bytes(mut self, data: []u8) -> void` — *契约：任意分块等价于整块写入*
* `[x]` `SipHasher13.finish(self) -> u64` — *契约：只读（在副本上执行 3 轮终结），可重复调用*
* `[x]` `sip13_hash_bytes(key: SipKey, data: []u8) -> u64` — *契约：一次性入口，与流式结果一致，且与官方测试向量吻合*

### ✅ Stage 2：重置、密钥构造与特征实现 (`5 / 5` 已完成)
* `[x]` `SipHasher13.reset(mut self) -> void` — *契约：保留密钥，清空缓冲与长度计数*
* `[x]` `SipHasher13.write_i64(mut self, v: i64) -> void` — *契约：等价于 `write_u64(v as u64)`*
* `[x]` `SipKey.from_bytes(bytes: []u8) -> SipKey ! HashError` — *契约：`requires bytes.len() == 16 else HashError.InvalidKeyLen`*
* `[x]` `sip13_hash_u64(key: SipKey, v: u64) -> u64` — *契约：等价于 `write_u64` 后 `finish`，用于整数键快速路径*
* `[x]` `SipHasher13.as_hasher(own self) -> Hasher` — *契约：`own self` 转移所有权，实现 `Hasher` trait*

### ✅ Stage 3：默认 BuildHasher (`3 / 3` 已完成)
> **意图说明**：`std::collections::hash_map` 在其 Stage 3 通过 `BuildHasher` 切换为本模块的 `SipBuildHasher`。
* `[x]` `SipBuildHasher.with_keys(k0: u64, k1: u64) -> SipBuildHasher` — *契约：纯函数，确定性（测试与可复现构建用）*
* `[x]` `SipBuildHasher.new_random() -> SipBuildHasher ! EntropyError` — *契约：`effects [IO]`，密钥取自 `std::rand::entropy`，每实例独立*
* `[x]` `SipBuildHasher.build_hasher(self) -> Hasher` — *契约：实现 `BuildHasher`，同实例产出的哈希器共享同一密钥*

### ✅ Stage 4：SipHash-2-4 与加固 (`2 / 2` 已完成)
* `[x]` `SipHasher24.new_with_key(key: SipKey) -> SipHasher24` — *契约：2-4 轮变体，与官方 SipHash-2-4 测试向量吻合*
* `[x]` `sip24_hash_bytes(key: SipKey, data: []u8) -> u64` — *契约：一次性入口，用于需要更高安全裕度的场景*
