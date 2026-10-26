# 提案：错误类型补充——`some` / `ok` / `err` 上下文化、字符串字段、`message` 方法

> **状态**：**已拍板并落地**（2026-10-25）。E1、E2 用户采纳；E3 由用户提出，Q1–Q5 按建议（用户：“按建议落地”）：变体文案写后缀 `= "…"`；`impl` 中覆写 `message` 并可调用 `declared_message()`；兜底为类型限定的变体名；`format()` 不可覆写；surface/03 补标量 `to_string()`。
> **依据**：[缺陷台账](../../design/specs/tests/defect_ledger.md) 1C-1；[错误载荷限定平凡值提案](./error_payload_plain_value_proposal.md)；core/04 §1–§2；next/00 §1.2、附录 A、附录 B.2 第 7 条。
> **取舍**：A 改善（错误可携带字符串上下文与可读文案，`err` 可作普通名字）；B 不变（字符串字段沿用 `parent` 节点的独占释放规则，`AnyError` 仍恒可发送）；C 不涉及（寄存器载荷热路径不变，字符串字段只在 `raise` 时分配一次）。

---

## E1 `some` / `ok` / `err` 降为上下文关键字（已拍板）

- **现状**：next/00 §1.2 把三者列为全局保留字（沿用 v2.0 旧表，计数脚注未专门讨论）；附录 B.2 第 7 条记录编译器 C1.3 起只在模式位置把它们当关键字，“待追认”。规范 8 处 `catch err { … }` 因此按文法不合法（台账 1C-1）。
- **规则**：三者只在两个位置是终结符——模式（`some(p)` / `ok(p)` / `err(p)`）与构造表达式（`some(v)` / `ok(v)` / `err(e)`，即其后紧跟 `(`）；其余位置是普通标识符，可作变量、绑定、字段与参数名。保留字 52 → 49；附录 B.2 第 7 条追认销项。
- **依据**：AGENTS.md §4 第 11 条（`weak` 全局保留误伤值命名空间的先例）。
- **编译器**：关键字表由真值源生成，三者移入上下文关键字后，词法改为普通标识符，模式与构造位置按上下文识别（C1.3 现行做法）。

## E2 错误变体可带 `String` / `literal` 字段（已拍板）

- **规则**：
  1. **寄存器载荷不变**：平凡值（`TrivialCopy ∧ Send`）、≤ 8B，零分配热路径；
  2. **字符串字段进节点**：变体字段类型为 `String` 或 `literal` 时，该变体采用与 `parent` 相同的节点布局——载荷槽存 `heap ErrorNode`（8B），节点内依次放兄弟标量（≤ 8B）、字符串字段、可选 `parent`；
  3. **只放开这两种**：`heap T`、`Vec`、`handle T` 等仍按 `E0217` 拒绝；
  4. **生命期**：节点是独占树，释放节点时对 `String` 字段计数减一，沿 `parent` 链递归；带节点的错误值为 `UniqueMove`（core/04 §2.3 现行规则）；
  5. **解包**：`if err is IoError.NotFound { path }` 中 `path` 为 `SharedValue` 载荷绑定，按现行模式规则 retain 得到独立值（next/00 §5.3），不消耗错误值；
  6. **跨线程**：`String` 与 `literal` 均 `Send ∧ Sync`，`AnyError` 恒可发送的结论不变（next/02 §5.1 判定表第 11 行）；
  7. **effect**：节点分配只发生在 `raise` 处，`AllocNative` 作推导诊断事实出现（与 `parent` 相同）。
- **示例**：

```jenny
pub error IoError {
    NotFound { path: String }
    TimedOut(i64)
}

fn open_config(path: String) -> Config ! IoError {
    if !exists(path) {
        raise IoError.NotFound { path: path }      // String 字段：节点分配一次
    }
    ...
}
```

## E3 `message` 方法（方向已定，写法待裁定）

用户提出：给错误添加 `message` 方法输出可读信息；默认是用户在错误里定义的 `literal` 字符串，也可以是把载荷拼成字符串的格式化函数。

### 3.1 语义

- **`message(self) -> String`**：编译器为每个 `error` 类型合成，返回**本层**错误的可读描述（不含 `parent` 链）；
- **来源优先级**：用户在 `impl` 中写的 `message` > 变体上声明的 `literal` 文案 > 兜底文案（Q3）；
- **零分配**：来自 `literal` 的消息以 `String` 的字面量态（`0b00`，core/01 §3.2）返回，不分配；格式化函数可能分配，`AllocNative` 按推导事实出现；
- **`AnyError.message()`**：经 `__jn_error_registry` 描述符动态分派（描述符增加一个 `message` 函数指针），与现行 `format()` 的冷路径查表同一机制；
- **与 `format()` 的分工**：`format()` 固定为整条链的组合——从外到内逐层输出 `message()`，以 `": "` 连接（如 `下单失败: 连接超时`）；`ErrorTrace` 回归后由 `format_with_trace` 追加轨迹。**定制点只有 `message`**，不再允许覆写整链格式（Q4）。

### 3.2 写法

**变体文案**（Q1）——候选：

| 候选 | 写法 |
| :--- | :--- |
| (a) 变体后缀 `= "…"` | `NotFound { path: String } = "配置文件不存在"` |
| (b) 属性 `@message("…")` | 在变体前写 `@message("配置文件不存在")`（next/09 新增附着位置 `ErrorVariant`） |

**格式化函数**（Q2）——在 `impl` 中写 `message`，覆盖整个类型：

```jenny
impl IoError {
    pub fn message(self) -> String {
        match self {
            IoError.NotFound { path } -> "配置文件不存在：" + path
            _ -> self.declared_message()
        }
    }
}
```

- 覆写要对全部变体给出结果（`match` 穷尽）；想沿用声明文案的变体写 `self.declared_message()`——编译器另合成的辅助方法，返回该变体声明的 `literal`（未声明时为兜底文案）。

### 3.3 依赖：标量转字符串

格式化函数要把 `TimedOut(i64)` 的整数拼进消息，需要标量转 `String`。现行 surface/03 只有 `String` 拼接（`a + b`），没有数值转字符串；`std.str.fmt` 格式化体系按用户裁定暂缓。见 Q5。

## 4. 待裁定（E3）

| # | 问题 | 建议 |
| :-: | :--- | :--- |
| Q1 | 变体文案写法：(a) 后缀 `= "…"` / (b) 属性 `@message("…")` | **(a)**：文案紧贴变体、一行看全，不需要扩展属性附着位置；Jenny 的 `enum` 变体没有显式判别值，`=` 不会与之混淆 |
| Q2 | 格式化函数：`impl` 中覆写 `message`（覆盖全部变体，可调用 `declared_message()` 沿用声明文案） | **按此方案**：定制点集中在一处，与现行 `impl` 覆写方式一致 |
| Q3 | 未声明文案、也未覆写时的兜底 | **类型限定的变体名**（`IoError.TimedOut`）；载荷不自动渲染，避免隐式格式约定 |
| Q4 | `format()` 是否还允许覆写（现行 core/04 §1 第 3 条允许经 `fmt_into` 覆写） | **不再允许**：`format()` 固定为逐层 `message()` 的组合，定制只经 `message`；`fmt_into` 覆写条款删除 |
| Q5 | 标量转字符串：(a) 本批在 surface/03 补最小 API——标量的 `to_string() -> String`；(b) 等 `std.str.fmt` 回归，期间格式化函数只能拼接字符串字段与 `literal` | **(a)**：只补一个方法，不引入格式化体系；与 `std.str.fmt` 回归时的设计不冲突 |

## 5. 影响范围

| 卷 | 修改 |
| :--- | :--- |
| next/00 | §1.2 关键字表 52 → 49、上下文关键字段补 `some` / `ok` / `err`、附录 B.2 第 7 条销项（E1）；附录 A `ErrorVariant` 增加文案后缀（E3 Q1 选 a 时） |
| core/04 | §1 第 3 条合成方法改为 `message` / `declared_message` / `format` 分工；§2.2–§2.4 字符串字段与节点布局（E2）；§6 语料 |
| core/01 / surface/03 | 标量 `to_string()`（Q5 选 a 时） |
| next/02 | §5.1 判定表第 11 行补注字符串字段 |
| next/08 注册表 | `E0217` 判定列改述（字符串字段放开） |
| 编译器 | 关键字表生成物；`ErrorVariant` 文案后缀解析；语义检查按 2026-10-25 裁定推迟 |
| 台账 | 1C-1 关闭 |
