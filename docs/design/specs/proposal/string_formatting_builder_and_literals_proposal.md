# 可变字符串构建器 `StringBuf`、类型安全格式化与多行/原始字符串提案

> **状态（2026-11-10 核对）**：**未拍板，待修订到 `v2`**：[阶段 2 评审](../../../tests/2026-11-02_stage2_proposals_review.md) §3.7 要求解决码号、解糖示例、`Format` 与 `error.format()` 的关系，尚未修订；归批次 2D 第 1 步（多行与原始字符串）、第 4 步（`StringBuf`、`Format`、`str.fmt`），S2.7b。下一行是此前的状态记录。
> **状态**：待评审（v1，2026-10-30 起草）
> **优先级**：**P1（高频开发体验与字符串性能核心项）**
> **建议实施阶段**：**阶段 2 / 阶段 4（多行/原始字符串文法随阶段 2 回填；`StringBuf` 与 `Format` 随标准库及阶段 4 C99 运行时落地）**
> **关联规范卷**：[`../surface/03_stdlib_surface.md`](../reference/05_modules_blueprints_and_stdlib_surface.md) §4、[`../core/01_types.md`](../reference/02_type_system.md) §3、[`../next/00_syntax_and_control_flow.md`](../reference/01_declarations_expressions_and_control_flow.md) §1.6 / 附录 B.2 #5、[`./string_encoding_ascii_tag_and_utf16_proposal.md`](../../archive/v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md)

---

## 1. 背景与动机

在 [`core/01_types.md`](../reference/02_type_system.md) §3 与 [`surface/03_stdlib_surface.md`](../reference/05_modules_blueprints_and_stdlib_surface.md) §4 中，`String` 被定义为不可变共享字符串（`SharedValue`，两态：`0b00` 字面量与 `0b01` RC 堆串）。这一设计极大简化了字符串的借用与跨线程共享，但留下了三个必须配套解决的工程问题：

1. **循环拼接的 $O(N^2)$ 分配问题**：
   * 若仅靠 `s1 + s2` 拼接，循环构造 JSON、日志、SQL 或编译器诊断信息时每次都会分配新的 RC 堆块并拷贝前缀；
   * 亟需一个独占可变构建器 **`StringBuf`（`UniqueMove`）**，且在构建完成后能够**零字节拷贝（$O(1)$）直接冻结转换为不可变 `String`**。
2. **结构化格式化与数值格式控制缺失**：
   * 现行 `surface/03 §4` 仅有无参数的标量 `.to_string()`，缺少十六进制（`{:x}`）、零填充宽度（`{:08}`）、浮点小数精度（`{:.2}`）以及自定义结构体的统一格式化契约。
3. **多行字符串与免转义原始字符串字面量挂账（[`next/00`](../reference/14_grammar_reference.md) 附录 B.2 #5）**：
   * 在编写正则表达式、Windows 路径、内嵌 SQL/HTML 或 `.jni` 文学化蓝图的多行黄金测试断言时，单行转义字符串 `"a\\nb\\tc"` 可读性差且极易引发大模型转义斜杠计数幻觉。

---

## 2. `StringBuf`：支持 $O(1)$ 零拷贝冻结的可变字符串构建器

### 2.1 物理布局与“预置 RC 头”零拷贝冻结技巧（L1/L2）

`StringBuf` 是 `UniqueMove` 值类型（64 位下 24B，32 位下 12B）：

```text
StringBuf (64-bit, 24B):
+------------------------+------------------------+------------------------+
| ptr: raw(mut) u8 (8B)  | len_and_flags: u64(8B) | cap: i64 (8B)          |
+------------------------+------------------------+------------------------+
```

* **与 `String` `0b01` 堆块完全同构的底层内存布局**：
  * 当 `StringBuf` 在堆上分配缓冲区时，分配器在 `ptr - 8` 处**预先留出 8 字节前置头 `{ rc: u32 = 1, hash_cache: u32 = 0 }`**（基址 8 字节对齐）；
  * 在每次 `push_str(s)` / `push_char(c)` / `push_int(n)` 时，`StringBuf` 增量维护 `is_ascii` 标志位：
    $$\text{buf.is\_ascii} \;\gets\; \text{buf.is\_ascii} \;\land\; \text{s.is\_ascii()}$$
  * **`into_string(own self) -> String` 的 $O(1)$ 零拷贝转移**：
    * 若 `self.len() == 0`：释放缓冲区（若有）并直接返回 `0b00` 静态空串 `""`；
    * 若 `self.len() > 0`：无需重新分配或拷贝任何字符字节！直接将 `{ ptr, meta = (is_ascii << 63) | (1 << 62) | len }` 组装为 16B `String` 返回，同时消费掉 `StringBuf` 所有权！

### 2.2 `StringBuf` 标准 API 表面

```jenny
// 构造
StringBuf.new() -> StringBuf
StringBuf.with_capacity(cap: i64) -> StringBuf

// 写入追加（链式友好，原地修改）
buf.push_str(mut self, s: str)
buf.push_char(mut self, c: char)
buf.push_int(mut self, v: i64)
buf.push_uint(mut self, v: u64)
buf.push_hex(mut self, v: u64, width: i64, uppercase: bool)
buf.push_float(mut self, v: f64, precision: i64)
buf.push_line(mut self, s: str)

// 观察与容量管理
buf.len(self) -> i64
buf.is_empty(self) -> bool
buf.is_ascii(self) -> bool
buf.as_str(self) -> str              // 借用为只读视图（Origin 锚定 buf）
buf.clear(mut self)                  // 重置 len = 0, is_ascii = true，保留底层容量

// 零拷贝冻结为不可变 String（消费自身）
buf.into_string(own self) -> String
```

---

## 3. 类型安全格式化契约（`Format` Trait 与编译期 `str.fmt`）

### 3.1 `Format` 契约与自动合成

1. **单一正交契约**：不拆分 Rust 式繁琐的 `Display` / `Debug` / `LowerHex` / `Octal` 多个 Trait，统一为一个轻量的 `Format` 契约：
   ```jenny
   pub trait Format {
       fn fmt(self, mut buf: StringBuf)
   }
   ```
2. **内建实现与自动合成**：
   * 所有标量（整数、浮点、`bool`、`char`）、`str` / `String` / `literal`、具名 `error` / `AnyError` 均内建实现 `Format`；
   * 任意满足 `T: Format` 的类型自动获得通用扩展方法 `x.to_string() -> String`（内部等价于创建 `StringBuf`、调用 `x.fmt(mut buf)` 并 `buf.into_string()`）；
   * 若用户 `struct` / `enum` 的所有字段均满足 `Format`，且未手写 `impl Format`，编译器自动合成可读的结构化输出（如 `Point { x: 10, y: 20 }`）。

### 3.2 编译期解糖的 `str.fmt(...)` 格式化调用

为兼顾格式化书写的简洁性（Token 经济学）与编译期 100% 类型安全：

```jenny
val msg: String = str.fmt("User {} (id={:06x}) score={:.2}", name, user_id, score)
```

* **编译期静态校验与零开销展开**：
  * 第一个参数**必须是编译期字符串字面量**（非字面量报 `E0341_FMT_TEMPLATE_NOT_LITERAL`）；
  * 编译器前端在编译期解析占位符 `{}`、`{:x}`、`{:X}`、`{:b}`、`{:0N}`、`{:.P}`：
    * 若占位符数量与后续实参个数不匹配，报 `E0342_FMT_ARG_COUNT_MISMATCH`；
    * 若进制说明符 `{:x}`/`{:b}` 作用于非整数类型，或精度 `{:.2}` 作用于非浮点类型，报 `E0343_FMT_SPECIFIER_TYPE_MISMATCH`；
  * **直接解糖为 `StringBuf` 顺序调用**：上述调用在降级层直接展开为：
    ```jenny
    {
        var __b = StringBuf.with_capacity(48)
        __b.push_str("User ")
        name.fmt(mut __b)
        __b.push_str(" (id=")
        __b.push_hex(user_id.as<u64>(), 6, false)
        __b.push_str(") score=")
        __b.push_float(score, 2)
        own __b.into_string()
    }
    ```
  * **运行期零格式串解析开销**，且无任何可变参数（varargs）类型擦除成本！

---

## 4. 多行字符串字面量与原始字符串字面量（销项 [`next/00`](../reference/14_grammar_reference.md) 附录 B.2 #5）

### 4.1 三引号多行字符串（`""" ... """`）

* **语法**：以三个双引号 `"""` 开头并换行，以独立行或行尾的 `"""` 结束：
  ```jenny
  val query: literal = """
      SELECT id, username
      FROM users
      WHERE active = true
      """
  ```
* **公共前导缩进剥离规则（Indentation Stripping）**：
  * 以闭合 `"""` 所在行的前导空白字符数 $K$ 为基准，自动剥离每一行开头的 $K$ 个空白字符（若某非空行的前导空白少于 $K$，报词法错误 `E0112_MULTILINE_STRING_INDENT`）；
  * 首行 `"""` 紧跟的换行符与末行闭合 `"""` 前紧邻的换行符自动剥离；
  * 行尾换行符在编译期统一归一化为 `\n`（`0x0A`），确保跨 Windows（CRLF）与 Linux（LF）源码仓库的 `.rodata` 字面量哈希 `TypeHash` / 内容 100% 恒定！

### 4.2 免转义原始字符串（`r"..."` 与 `r#"..."#`）

* **语法**：
  * `r"..."`：引号内的一切反斜杠 `\` 均视为普通字符（不触发转义），适用于正则表达式与 Windows 路径：
    ```jenny
    val re_digits: literal = r"^\d{4}-\d{2}-\d{2}$"
    val win_path: literal = r"C:\Users\Admin\config.json"
    ```
  * `r#"..."#`（最多支持 1~3 个 `#` 定界）：允许在原始字符串内部直接包含未转义的双引号 `"`，适用于 `.jni` 测试块中的内嵌 JSON 文本：
    ```jenny
    val payload: literal = r#"{"status": "ok", "code": 200}"#
    ```
* **类型与物理表示**：多行字符串与原始字符串在编译期完成缩进剥离与定界解析后，与普通字符串字面量完全同构，类型均为 `literal`（16B / 32 位 8B，编译期自动计算 `is_ascii` 位与 `ptr - 4` 预置哈希）。

---

## 5. 新增诊断码登记预览（[`next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md)）

| 诊断码 | 名称 | 触发条件 |
| :--- | :--- | :--- |
| `E0112` | `E0112_MULTILINE_STRING_INDENT` | 三引号多行字符串中某非空行的前导缩进少于闭合 `"""` 基准缩进 |
| `E0341` | `E0341_FMT_TEMPLATE_NOT_LITERAL` | `str.fmt` 的第一个格式模板参数不是编译期字符串字面量 |
| `E0342` | `E0342_FMT_ARG_COUNT_MISMATCH` | `str.fmt` 格式模板中的 `{}` 占位符数量与提供的实参个数不一致 |
| `E0343` | `E0343_FMT_SPECIFIER_TYPE_MISMATCH` | `str.fmt` 占位符格式说明符（如 `{:x}` / `{:.2}`）与对应实参类型不兼容 |
