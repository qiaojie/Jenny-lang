# 字符串编码完善提案：UTF-8 不变式、`is_ascii` 标志位快路径与 UTF-16（Windows API）支持

> **状态（2026-12-04 归档）**：整份归档（`SC-Q2 = A`）。§3.1 已合入；字符串方法已被 [`P-36`](../../../specs/proposal/stdlib_architecture_and_rust_parity_proposal.md) / [`P-37`](./builtin_stdlib_foundation_supplement_proposal.md) 取代；仅剩的 Windows 宽字符载体 `WCStr` 已补记入 [`P-02`](../../../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 承接范围。下一行是此前的状态记录。
> **状态（2026-11-10 核对）**：§3.1 已合入（S2.0）。**§3.2.2 API 未拍板**：评审要求修订到 `v3`（位域、`isize`），尚未修订；归批次 2D 第 3 步（S2.7b）。`WCStr` 随 S4.1。下一行是此前的状态记录。
> **状态**：**§3.1 不变式与位域已合入 core/01 §3（2026-11-02，S2.0）**；§3.2.2 API 随 S2.7b（签名须改 `isize`），`WCStr` 随 S4.1。原状态：草案 v2（2026-10-30 根据首轮独立评审意见修订：修正 `bit 62 = is_rc` / `bit 63 = is_ascii` 位号冲突、收敛为 UTF-16 API、明确 Windows 16-bit 宽字符载体边界）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺）
> **关联规范**：[`core/01_types.md`](../specs/core/01_types.md) §3、[`surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md) §4、[`next/06_domain_boundary.md`](../specs/next/06_domain_boundary.md) §B.3

---

## 1. 背景与动机

在 [`string_two_state_simplification_proposal.md`](../../../../plan/archive/string_two_state_simplification_proposal.md)（切片 M-S1）落地后，`String` 已简化为 **`0b00`（静态字面量池）+ `0b01`（原生 RC 堆串）** 两态。围绕字符串编码、随机访问性能与外部系统（尤其是 Windows Win32 Wide API）互操作，当前规范存在三项需要明确与补齐的设计点：

1. **现行 [`core/01 §3`](../specs/core/01_types.md) 漏写 UTF-8 编码不变式**：
   - v2.0 归档规范明确规定 `literal` / `String` / `str` 为合法 UTF-8 字节序列，但誊写至现行 `core/01 §3` 时只写了 `{ ptr: *const u8, len: 62bit, tag: 2bit }`，未明文写出“合法 UTF-8 不变式”及 `slice` / `sub_string` 的码点边界校验规则。
2. **M-S1 后 `tag` 的最高位（bit 63）闲置，可用于标记纯 ASCII 快路径（`is_ascii`）**：
   - `String` / `str` / `literal` 的第二个 64 位字 `word1` 最高 2 位为 `tag`（bits 62..63，`len` 为低 62 位）。
   - 现行 `core/01 §3.2` 中，静态池/视图为 `tag = 0b00`，RC 堆串为 `tag = 0b01`——即 **所有权位 `is_rc` 实际位于 `bit 62`**，而 M-S1 删除 `0b10`（SSO）与 `0b11`（共享子串）后，**`bit 63`（对应高位 `0b10` / `0b11` 位型）完全闲置**。
   - 利用 **`bit 63` 作为单向保守的 `is_ascii` 快路径标志位**（保留 `bit 62 = is_rc` 与现行 `0b01` 二进制完全兼容），可在不增加任何结构体积、不增加 `len()` / `as_str()` 指令数的情况下，让纯 ASCII 字符串的字符计数（`char_len`）、切片边界校验（`slice`）、大小写转换、正则匹配与 ASCII 转 UTF-16 直接走 $O(1)$ 或单字节快路径。
3. **缺少 UTF-16 标准转换与 Windows Wide FFI 桥接载体**：
   - Windows Win32 API（`LPCWSTR` / `LPWSTR`，如 `CreateFileW`、`GetModuleFileNameW`、`MessageBoxW`）、COM 以及部分跨语言运行时（JNI / V8）以 **UTF-16LE（`u16` 码元序列，BMP 范围内与 UCS-2 完全一致，C 侧以 `0x0000` 结尾）** 作为原生字符串格式；
   - 若不在标准库表面（`surface/03`）与域际边界（`next/06`）提供标准的 UTF-16 转换方法与 Windows 16-bit 零结尾宽字符载体（`WCStr` / `WCString`），Windows 平台系统编程与 FFI 调用将无据可依。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../../../AGENTS.md)）

- **A（编码心智负担最低）**：
  - **语言核心坚持单一 UTF-8 字符串体系（`literal <: String <: str`）**，不把语言内部分裂为 `str` vs `wstr` 两套一等公民类型；
  - `is_ascii` 位对用户与类型系统 100% 透明；
  - UTF-16 在标准库（`[]u16` / `Vec<u16>` 互转，天然覆盖 BMP 范围的 UCS-2）与 Windows FFI 边界（`WCStr` / `WCString`）以正交 API 提供，不重复设计冗余的独立 UCS-2 API。
- **B（编译期与运行期形式化安全）**：
  - 明确 `literal` / `String` / `str` 的 **UTF-8 编码不变式**（任何安全 API 无法构造出含非法 UTF-8 字节序列或切在码点中间的 `String` / `str`）；
  - **吸取 v2.0 教训（R-A / R-B）**：将 `bit 63` `is_ascii` 严格定义为**单向保守加速提示（Sound Hint）**而非“充要不变量”，`==` 与 `hash()` 忽略该位，切片操作永不为了维护 `is_ascii` 而重扫字节；
  - Windows FFI 16-bit 宽字符串转换强制校验内部 `0x0000` 码元（`StrError.InteriorNul`），防止 Win32 API 静默截断引发安全漏洞（如路径截断攻击），外部 `raw u16` 投影复用 `Origin = {Temp_ffi}` 防逃逸。
- **C（实现期优化目标，遵循 R-D）**：
  - `is_ascii == 1` 时，`char_len()`、`slice()` 边界校验、`ascii_at()` 均为 $O(1)$ 无循环分支；ASCII 串转 UTF-16 可走单字节零扩展（`u8 -> u16`）快路径；
  - 具体吞吐提升幅度为**目标值（待实测，阶段 4 S4.2 C99 后端回填）**。

---

## 3. 详细设计

### 3.1 部分一：UTF-8 编码不变式与 `tag` 位域定义（[`core/01 §3`](../specs/core/01_types.md)）

#### 3.1.1 UTF-8 编码不变式
1. `literal`、`String`、`str` 的底层字节序列 `[ptr, ptr + len)` **恒为合法 UTF-8 编码**，`len` 为 UTF-8 字节长度（`0 <= len < 2^62`）；
2. 单字符类型 `char`（4B）恒为合法的 **Unicode 标量值（Unicode Scalar Value）**，即 `0x0000..=0xD7FF` 或 `0xE000..=0x10FFFF`（代理区码点 `0xD800..=0xDFFF` 不是合法 `char`）；
3. 任何按字节偏移切分子串的操作（`s.slice(start, len)`、`s.sub_string(start, len)`、`arena_str[i..j]`）必须满足：
   - 范围合法：`0 <= start && 0 <= len && start + len <= s.len()`（否则报 `StrError.OutOfBounds` 或切片下标故障）；
   - 码点边界合法：`start` 与 `start + len` 均处于 UTF-8 码点边界（即偏移等于 `0`、`s.len()`，或该处字节不满足续字节特征 `(byte & 0xC0) == 0x80`；否则报 `StrError.InvalidUtf8Boundary`）。

#### 3.1.2 16B 字符串描述符的 2-Bit `tag` 布局（修正版，与现行 `0b01` 完全兼容）

`literal`、`String`、`str` 统一为 16B `{ word0: ptr (*const u8), word1: len_and_tag (u64) }`，其中 `word1` 的最高 2 位（bits 62..63，即 128-bit 描述符的 bits 126..127）定义如下：

| 位 | 名称 | 取值与含义 | 组合 `tag = (bit63 << 1) \| bit62` 对照 |
| :-: | :--- | :--- | :--- |
| **bit 63** | `is_ascii`（保守 ASCII 快路径位） | `1` = **已证明全字节 `< 0x80`（纯 ASCII）**<br>`0` = **一般 UTF-8**（可能含多字节字符，或从非 ASCII 母串切出未重扫） | • `0b00`：一般 UTF-8 字面量 / `str` 视图<br>• `0b01`：一般 UTF-8 RC 堆串（与现行 `0b01` 一致） |
| **bit 62** | `is_rc`（所有权位） | `0` = 静态 `.rodata` 字面量池或借用视图（复制/`drop` 为空操作）<br>`1` = 原生 RC 堆块（`ptr - 8` 存放 `{ rc: u32, hash_cache: u32 }`） | • `0b10`：纯 ASCII 字面量 / `str` 视图<br>• `0b11`：纯 ASCII RC 堆串 |
| **bits 0..61** | `len`（字节长度） | 62-bit 无符号字节长度（`word1 & 0x3FFFFFFFFFFFFFFF`） | `literal` / `String` / `str` 均同构 |

```
word0 (bits 0..63):   [                     ptr: *const u8 (64-bit)                     ]
word1 (bits 64..127): [ is_ascii (1b) | is_rc (1b) |          byte_len (62-bit)         ]
                           bit 63        bit 62                 bits 61..0
```

> **所有权检查统一规则**：运行时与代码生成中，凡判断 `String` 是否需要 `retain` / `release`（以及是否拥有 `ptr - 8` 处的 `{ rc, hash_cache }` 头部），**一律只检查 `bit 62 (is_rc)`**（即 `(word1 & (1ULL << 62)) != 0`），忽略 `bit 63 (is_ascii)`。

#### 3.1.3 `is_ascii` 位的四条零摩擦铁律（防 R-A / R-B 反噬）

1. **铁律 1（语义透明，不影响相等性与哈希）**：
   - `is_ascii` 仅作为运行期快路径提示（Sound Hint），**不属于值语义的一部分**；
   - `a == b` 与 `s.hash()` 只读取 `len`（`word1 & 0x3FFFFFFFFFFFFFFF`）与 `[ptr, ptr + len)` 字节内容，**严禁将 `is_ascii` 位纳入相等比较或哈希计算**；
   - `jrt` 参考执行无需感知 `is_ascii` 位，抽象机值语义零变化。
2. **铁律 2（`literal <: String <: str` 单指令退化保持不变）**：
   - `literal -> String`：零指令按位恒等（`bit 62 (is_rc) = 0`，`bit 63 (is_ascii)` 原样保留）；
   - `literal -> str`：零指令按位恒等；
   - `String -> str`（`s.as_str()`）：**仅清除 `bit 62 (is_rc)`，保留 `bit 63 (is_ascii)`**（单条位与指令 `word1 & 0xBFFFFFFFFFFFFFFF`，即 `word1 & ~(1ULL << 62)`，无分支）。
3. **铁律 3（$O(1)$ 传播，严禁为维护 `is_ascii` 而在切片时重扫字节）**：
   - **编译期字面量**：编译器在编译期判定字面量是否全字节 `< 0x80`，直接设置 `bit 63`（运行期 0 开销）；
   - **从字节构造（`String.from_utf8`）**：在单次 UTF-8 合法性扫描中同时得出 `is_ascii`（全字节 `< 0x80` 则置 `bit 63 = 1`，0 额外遍历）；
   - **子串与切片（`s.slice` / `s.sub_string`）**：直接继承母串的 `is_ascii` 位（`sub.is_ascii = s.is_ascii`，$O(1)$）。若母串 `is_ascii == 0`，即使切出的子串恰好全是 ASCII，也保守置 `0`，**绝不在 `slice` 内扫描字节**；
   - **拼接（`a + b` / `push_str`）**：`res.is_ascii = a.is_ascii & b.is_ascii`（单条位与指令）。
4. **铁律 4（避免随机访问 $O(N^2)$ 性能悬崖）**：
   - **不提供**“在 `is_ascii == 1` 时 $O(1)$、在 `is_ascii == 0` 时静默退化为 $O(N)$ 从头扫描”的 `s.char_at(i)` 方法（防止英文测试 $O(N)$、上线遇中文变成 $O(N^2)$ 卡死）；
   - 提供确定性 $O(1)$ 的 `s.ascii_at(i) -> u8 ! StrError`（仅在目标下标为 ASCII 字节时 $O(1)$ 返回，遇多字节报 `StrError.NotAscii`）与显式转定宽数组的 `s.to_chars() -> Vec<char>`（4B UCS-4，任意 Unicode 字符均 $O(1)$ 下标访问）。

#### 3.1.4 `is_ascii == 1` 触发的快路径清单

| 操作 | `is_ascii == 1`（`bit 63 == 1`）快路径 | `is_ascii == 0` 常规路径 |
| :--- | :--- | :--- |
| `s.slice(start, len)` / `s.sub_string(start, len)` | **免除 UTF-8 码点边界检查**，仅校验 `0 <= start && 0 <= len && start + len <= s.len()` | 额外检查 `start` 与 `start + len` 处字节 `(b & 0xC0) != 0x80`（亦为 $O(1)$，多两次内存读） |
| `s.char_len()` | **$O(1)$ 直接返回字节长度 `s.len()`**（0 内存读取） | $O(N)$ 统计非续字节数 |
| `s.is_ascii()` | **$O(1)$ 直接返回 `true`**（0 内存读取） | $O(N)$ 扫描检查是否全字节 `< 0x80` |
| `s.to_utf16()` / `s.to_utf16_z()` | **单字节零扩展**（`u8 -> u16`），无需 UTF-8 解码分支 | 标准 UTF-8 $\to$ UTF-16 解码与代理对编码 |
| 正则匹配 / 忽略大小写比较 | 直接进入单字节 ASCII 状态机 / 向量化比较 | 标准 UTF-8 字节自动机 |

---

### 3.2 部分二：UTF-16 标准转换与 Windows 16-Bit 宽字符 FFI 载体

#### 3.2.1 为什么收敛为 UTF-16 系列并明确 `WCStr`/`WCString` 的平台边界？（回应评审 §6.3 第 3、4 条）

1. **只保留 UTF-16 系列，不重复开设独立 UCS-2 API**：
   - UTF-16 在基本多文种平面（BMP，`U+0000..=U+D7FF` 与 `U+E000..=U+FFFF`）上与定长 UCS-2 **100% 逐码元完全相同**，且额外支持辅助平面代理对（`U+10000..=U+10FFFF`），完整覆盖现代 Windows NT/Win32 `*W` 系列 API、COM、JNI 与 DOM/V8 互操作；删除冗余的 `to_ucs2` / `from_ucs2`，保持标准库表面最小正交。
2. **明确 `WCStr` / `WCString` 的平台定位**：
   - C 语言标准中的 `wchar_t` 位宽因平台而异（Windows 下 `WCHAR` / `wchar_t` 为 **16-bit `u16` UTF-16LE**，而 Linux / macOS 等 POSIX 平台下 `wchar_t` 通常为 **32-bit `u32` UTF-32**）；
   - 因此，本提案中的 **`WCStr` / `WCString` 明确界定为 16-bit UTF-16 零结尾宽字符载体（底层指针类型为 `raw u16`，专用于对接 Windows `LPCWSTR` / `LPWSTR` 及跨平台 16-bit UTF-16 FFI 接口）**，绝不泛化混同为 POSIX 平台的 32-bit `wchar_t*`（后者直接对应 `[]char` / `Vec<char>`）。

#### 3.2.2 `String` / `str` 的 UTF-8 与 UTF-16 转换 API（[`surface/03 §4`](../specs/surface/03_stdlib_surface.md)）

在 `String` / `str` 上补齐以下正交方法：

| 方向 | 签名 | 语义与错误契约 |
| :--- | :--- | :--- |
| **UTF-8 校验构造** | `String.from_utf8(bytes: []u8) -> String ! StrError` | 校验 `bytes` 是否为合法 UTF-8，非法时报 `StrError.InvalidUtf8`；合法则拷入 RC 堆块并同时设置 `bit 63 (is_ascii)` |
| **UTF-8 字节视图** | `s.as_bytes(self) -> []u8` | 零拷贝返回底层 UTF-8 字节切片（`Origin = {s}`，只读不可变，不破坏 UTF-8 不变式） |
| **字符数与 ASCII 探测** | `s.is_ascii(self) -> bool`<br>`s.char_len(self) -> i64`<br>`s.ascii_at(self, idx: i64) -> u8 ! StrError` | `bit 63 == 1` 时 `is_ascii` 与 `char_len` 均为 $O(1)$；`ascii_at` 在越界时报 `StrError.OutOfBounds`、目标字节 `>= 0x80` 时报 `StrError.NotAscii` |
| **转 UCS-4 定宽字符数组** | `s.to_chars(self) -> Vec<char>` | 解码为 4B Unicode 标量值数组，供需要任意字符 $O(1)$ 随机下标访问的算法使用 |
| **转 UTF-16 码元数组** | `s.to_utf16(self) -> Vec<u16>` | 将 `str` 编码为 UTF-16 `u16` 序列（不带结尾 `0`）；因 `str` 必为合法 UTF-8，转换**永不失败**（`is_ascii == 1` 时走 `u8 -> u16` 快速扩展） |
| **转零结尾 UTF-16（Win32 专用）** | `s.to_utf16_z(self) -> Vec<u16> ! StrError` | 将 `str` 编码为末尾追加 `0x0000` 的 `Vec<u16>`；若 `s` 内部含有 `\0`（`U+0000`），报 **`StrError.InteriorNul`**（防止传给 Win32 API 时被静默截断） |
| **从 UTF-16 构造 `String`** | `String.from_utf16(units: []u16) -> String ! StrError`<br>`String.from_utf16_lossy(units: []u16) -> String` | 校验 UTF-16 序列（遇到孤立高/低代理项 `0xD800..=0xDFFF` 时，`from_utf16` 报 **`StrError.InvalidUtf16`**，`lossy` 替换为 `U+FFFD`），转码为 UTF-8 `String` 并设置 `bit 63 (is_ascii)` |

对应的 `StrError` 变体全集（[`surface/03 §4`](../specs/surface/03_stdlib_surface.md)）：
```jenny
pub error StrError {
    OutOfBounds = "string slice index or length out of bounds",
    InvalidUtf8Boundary = "string slice offset is not on a UTF-8 char boundary",
    InvalidUtf8 = "invalid UTF-8 byte sequence",
    InvalidUtf16 = "invalid UTF-16 code unit sequence (unpaired surrogate)",
    NotAscii = "byte at index is not an ASCII character (< 0x80)",
    InteriorNul = "string contains an interior NUL character",
    DynamicLiteralPoolDisabled = "dynamic literal pool is not enabled",
}
```

#### 3.2.3 Windows 16-Bit 宽字符 FFI 桥接载体：`WCStr` 与 `WCString`（[`next/06 §B.3`](../specs/next/06_domain_boundary.md) & `std.str.cstr`）

与 8-bit NUL 结尾 C 字符串（`CStr` / `CString`，对应 `const char*` / `raw u8`）对称，定义 **16-bit `0x0000` 结尾 UTF-16 宽字符串载体**（专用于对接 Windows `LPCWSTR` / `LPWSTR` / `raw u16`）：

1. **`WCString`（拥有型零结尾 16-bit UTF-16 缓冲，`UniqueMove`）**：
   - 内部持有末尾带 `0x0000` 哨兵且不含内部 `0x0000` 的 `u16` 原生堆缓冲区（缓冲区地址恒定，满足 `A7`）；
   - `WCString.from_str(s: str) -> WCString ! StrError`：校验无内部 `\0` 并编码为 `0x0000` 结尾的 UTF-16；
   - `w.as_ptr(self) -> raw u16`：返回指向首码元的 `raw u16` 指针（供 `mask [Unsafe]` 内传给 Win32 `*W` 函数）；
   - `w.as_units(self) -> []u16`：返回不含末尾 `0x0000` 的 `[]u16` 切片（`Origin = {w}`）；
   - `w.to_string(self) -> String`：转回 UTF-8 `String`。
2. **`WCStr`（借用型零结尾 16-bit UTF-16 视图，`IsView(WCStr) = true`）**：
   - 16B `{ ptr: *const u16, unit_len: i64 }`（`ptr[unit_len] == 0x0000`）；
   - 在 `mask [Unsafe]` 块内从外部 Win32 返回的 `raw u16` 构造：
     `WCStr.from_ptr_checked(p: raw u16, max_units: i64) -> WCStr ! StrError`
     扫描 `max_units` 内的首个 `0x0000`（若未找到报 `StrError.OutOfBounds`）并校验合法 UTF-16（非法报 `StrError.InvalidUtf16`）；赋予局部临时溯源 **`Origin = {Temp_ffi}`**（[`next/06 §B.3 (c)`](../specs/next/06_domain_boundary.md)，禁止逃逸出当前函数，`E0205`）；
   - `ws.to_string(self) -> String`：深拷贝并转码为独立拥有的 UTF-8 `String`（无生命周期束缚，可自由返回）。

**Windows Win32 API 典型调用示例**：
```jenny fragment
// 1. Jenny String/str -> Windows CreateFileW (LPCWSTR)
pub fn open_win32_file(path: str) -> i64 ! StrError {
    val wpath: WCString = WCString.from_str(path)? // 自动转 UTF-16 + 末尾 0x0000，含内部 \0 报 StrError.InteriorNul
    mask [Unsafe] {
        return CreateFileW(wpath.as_ptr(), GENERIC_READ, FILE_SHARE_READ)
    }
}

// 2. Windows GetModuleFileNameW (LPWSTR 输出缓冲) -> Jenny String
pub fn current_exe_path() -> String ! StrError {
    var buf: [260]u16 = [260]u16 { fill: 0 }
    var len: i64 = 0
    mask [Unsafe] {
        len = GetModuleFileNameW(0, buf.as_mut_ptr(), 260)
    }
    return String.from_utf16(buf[0..len])?
}
```

---

## 4. 受影响的规范、编译器与回测清单（回应评审 §6.3 第 5 条）

本提案涉及 L0 物理位域定义（[`core/01 §3.2`](../specs/core/01_types.md)）与域际边界视图溯源规则（[`next/06 §B.3`](../specs/next/06_domain_boundary.md)），落地时必须严格遵循 [`AGENTS.md §3.3`](../../../../../AGENTS.md) 改语言流程，**同步补齐正反例测试与回测清单登记**：

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **L0 类型规范** | [`docs/design/specs/core/01_types.md`](../specs/core/01_types.md) | §3.1–§3.3：明文补齐 UTF-8 编码不变式与 `char` Unicode 标量值边界；将 `word1` 的 2-bit `tag` 明确定义为 `bit 62 = is_rc`（与现行 `0b01` 一致）、`bit 63 = is_ascii`（保守快路径提示）及四条零摩擦铁律 |
| **L1 标准库表面** | [`docs/design/specs/surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md) | §4：补齐 `StrError` 变体定义，新增 `from_utf8`、`as_bytes`、`is_ascii`、`char_len`、`ascii_at`、`to_chars` 及 UTF-16 转换方法（`to_utf16`、`to_utf16_z`、`from_utf16`、`from_utf16_lossy`） |
| **vNext 域际边界** | [`docs/design/specs/next/06_domain_boundary.md`](../specs/next/06_domain_boundary.md) | §B.3 (c)：在 `CStr`（8-bit NUL 结尾）旁并列登记 `WCStr` / `WCString`（Windows 16-bit `0x0000` 结尾 UTF-16 载体，共享 `Origin = {Temp_ffi}` 防逃逸规则） |
| **编译器、正反例与回测** | `compiler/`、`docs/design/specs/tests/regression_catalog.md` | 校验所有权位读取只查 `bit 62`、`as_str()` 清除 `bit 62` 保留 `bit 63`；补齐 UTF-8 边界、`is_ascii` 传播、`WCStr` 逃逸拦截（`E0205`）正反例并登记回测清单 |

---

## 5. 待用户拍板的决策点（v2）

1. **决策点 Q1（`bit 62 = is_rc`、`bit 63 = is_ascii` 位域布局）**：
   - 保持 `bit 62 = is_rc` 与现行 `0b01` 完全兼容，将闲置的 `bit 63` 定义为单向保守的 `is_ascii` 标志位（`as_str()` 仅清 `bit 62` 保留 `bit 63`、`==` 与 `hash()` 忽略 `bit 63`）——是否同意？
2. **决策点 Q2（收敛为 UTF-16 系列 API + Windows 16-bit `WCStr`/`WCString`）**：
   - 标准库只保留正交的 `utf16` 系列方法（`to_utf16`、`to_utf16_z`、`from_utf16`、`from_utf16_lossy`，不重复提供 `ucs2`），并在 `next/06 §B.3` 登记专为 Windows 16-bit 宽字符设计的 `WCStr` / `WCString`（不泛化为 POSIX `wchar_t*`）——是否同意？
3. **决策点 Q3（不引入语法级 `w"..."` 宽字面量）**：
   - 宽字符串统一由 `WCString.from_str(...)`（或后续编译期宏）构造，不新增词法字面量——是否同意？
4. **决策点 Q4（按 L0/L1 规范修订流程带正反例落地）**：
   - 拍板后按 `AGENTS.md §3.3` 同步更新 `core/01`、`surface/03`、`next/06` 并补齐正反例与回测清单登记——是否同意？

---

## 6. 历史独立评审记录（首轮，针对 v1 初稿，2026-10-30）

> 本节保留首轮对 v1 初稿的评审记录以备溯源；其中指出的问题均已在 v2（§1–§5）中逐条修正。

### 6.1 结论（针对 v1）

**UTF-8 不变式和保守 ASCII 提示的方向合理，但位域定义存在二进制冲突，必须修正后再审。**

### 6.2 阻断问题：`is_rc` 的位号与现行 `0b01` 不兼容（已在 v2 §3.1.2 修正）

现行 [core/01](../specs/core/01_types.md) §3.2 把 RC 堆串的 `tag = 0b01` 放在 128 位描述符的 bits 126..127。映射到 `word1`：

- RC 位实际是 **bit 62**；
- 不是本提案 §3.1.2 定义的 **bit 63 `is_rc`**。

按现稿，给 ASCII 置 bit 62 还会让非 RC 值呈现旧的 `0b01` 形态，破坏现有释放、哈希和互转分支。

**最小修法**：

- `bit 62 = is_rc`；
- `bit 63 = is_ascii`；
- `as_str()` 清除 bit 62、保留 bit 63；
- 所有原来比较完整 `tag` 的代码改为检查所有权位，忽略 ASCII 位。

这也正好把已释放的 `0b10`／`0b11` 位型用于 ASCII 变体，而不恢复旧语义。

### 6.3 其余评审（已在 v2 §3.2、§4、§5 采纳修正）

1. UTF-8 合法性、码点边界和 `char` 标量值规则应补齐，属于现行规范遗漏。
2. `is_ascii` 作为单向保守提示是健全的；切片继承、相等与哈希忽略该位的设计合理。
3. 建议 Q2 **只保留 UTF-16 系列**。严格 UCS-2 与 UTF-16 在 BMP 上重复，除非已有明确消费者，不必同时扩张 API。
4. `WCStr`／`WCString` 应明确是 **Windows 16-bit 宽字符载体**，不能泛化为所有平台的 C `wchar_t*`。
5. Q4 虽不改生命期公理，但修改了 L0 物理布局和 FFI 视图规则，仍需对应正反例与回测，不能仅按“轻量文书修订”处理。
