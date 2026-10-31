# MVP 规范 · surface/03：标准库表面、`new` 表达式与释放（Stdlib Surface, `new` & `drop`）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L1 语义表面层（允许跟随实现迭代，迭代后回填规范）
> **验证状态**：誊写自旧卷已过推演部分 + 补齐 `heap T` 创建 API 缺口；待 M0 准出
> **旧卷出处**：`archive/v2.0/specs/01_memory_and_ownership.md` §6.3（分配字面量）；`archive/v2.0/specs/02_types_and_adt.md`（Vec/String API 表面）
> **GAP 修复**：core/02 誊写日志遗留缺口——"MVP 规范未写 `heap T` 的创建 API"，由本卷 §1 补齐
> **F 批次修订**（2026-10-22）：F1（§3 `SlotBuf<T>` 用户层槽位通道）、F2（§2 元素三分流注明）、F6（§1.1 构造显式 `own` 引）；方案见 [`../../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)
> **表面统一修订**（2026-10-25 S4 / S5）：§1 改为“`new` 表达式”（MVP 内 `new heap`），新增 §1.3“释放与取出”；规则本体见 core/02 §2.2.1 / §3.4。
> **MVP 边界**：仅列 core/ 四卷与 seed_10 所需的最小 API 表面；容器全家族（`HashMap`/`VecDeque` 等）、格式化体系（`std.str.fmt` 三层）、`std.mem` 原语全集均属后 MVP。

---

## 1. `new` 表达式（MVP：`new heap`）与释放

### 1.1 `new heap`

```jenny fragment
val p = new heap Packet { id: 1, ttl: 64 }     // 堆上分配并初始化，p: heap Packet，σ(p) = Alive
val n = new heap i64 { 42 }                    // 标量装盒：类型构造 i64 { 42 }
val q: heap Packet = new heap own p0           // 操作数为变量：p0 须为 Packet，声明须标注（结果类型不在本行）
```

- 形态 `new <类型头> <值>`，类型头与类型标注同形（[next/00 §3.3](../next/00_syntax_and_control_flow.md)）；MVP 只有 `heap` 类型头，`gc` / `shared` / `handle` / `arena` / `stack` 与 `new(...)` 选项为 deferred（`E0109`）。`heap` 表示分配在原生堆（底层 `jn_alloc_box(sizeof(T))` + 初始化）；
- 操作数规则见 core/02 §2.2.1：`TrivialCopy` 复制，其余为临时值或显式 `own`，不隐式 retain；`new heap own p` 且 `p: heap T` 报 `E0306`；
- 声明处类型可见（next/00 §2.1）：操作数是名义构造（记录字面量、类型构造、数组构造）时声明可免标注，否则须标注；`new heap 42` 不合法——裸字面量不是名义构造，`heap` 也不为字面量提供类型；
- 求值次序按构造事务：先求值全部初始化式，再分配、移入（core/02 §3.2 完整性公理第 3 条，2026-10-26）；
- 字段缺省值规则与栈结构体字面量一致（core/01 §4）；`UniqueMove` 字段必须显式 `own` 传入（core/02 §3.1.4 F6 规则），非空 `heap T` 字段无合法默认值；分配失败为致命级故障 `OUT_OF_MEMORY`（core/04 §7；OOM 错误化 deferred）；
- **创建即唯一所有者**：此后生命周期完全服从 core/02 状态机——借用/`mut`/`own`、作用域出口"析构 pointee + 释放堆壳"（core/02 §2.5/§3.2）、`drop p` 提前销毁；
- `heap` 的直接内层不能是另一个引用构造器（`heap heap T` 报 `E0304`，core/01 §6 第 6 条）。

### 1.2 与 `heap? T` 的配合

递归结构的空位写法：`left: heap? AstNode = null`（8B 空位优化，core/01 §6）；窄化规则见 core/02 §2.4。

### 1.3 释放与取出

- **释放**：语句 `drop x` 提前执行 `x` 的作用域出口动作，之后 σ(x) = Moved（core/02 §3.4）——`heap T` 析构 pointee 并释放堆壳，`Vec` / `SlotBuf` / 自定义 `drop` 的栈值做完整合成析构，`String` 按两态释放。用户定义的 `pub fn drop(own self)` 只是析构钩子，不能直接调用（`E0220`）；对 `TrivialCopy` 值或视图写 `drop` 报 `E0221`；`drop(x)` 函数调用形态报 `E0111`。
- **取出**：`opt.take()`（`heap? T` / `T?` 槽位取出并留 `null`）、`v.pop()`、`buf.take(idx)`（`SlotBuf`）把值交给调用方，取出的值随后按其绑定的作用域规则释放——它们不是释放操作。

```jenny fragment
var buf: Vec<u8> = Vec.with_capacity(4096)
...
drop buf                        // 提前释放缓冲区
buf = Vec.with_capacity(64)     // drop 之后可重新初始化 var 绑定
```

## 2. `Vec<T>` 与 `[]T` 语义表面（签名真值源：`next/10`）

> **单一真值源（2026-10-31 `S1.4c-1` / `P-14`）**：`Vec<T>` 与切片 `[]T` 属第 0 层语言内建层（`builtin`，全局预置免 `import`）；其完整方法签名、错误通道（`get(i) -> T ! BoundsError`）、返回视图源（`retView`）与 `requires`/`ensures` 契约子句以 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 表 4 及自动生成的只读展示蓝图 `library/builtin/vec.jni`、`library/builtin/scalars.jni` 为唯一真值源，本节仅规定核心语义与所有权规则。

- **创建与容量**：`Vec.new() -> Vec<T>`、`Vec.with_capacity(cap: i64) -> Vec<T>` 创建空容器（`len = 0`；`T` 由声明标注或调用上下文给出，如 `val v: Vec<i64> = Vec.new()`，表达式位置不写类型实参，next/00 §2.2）；`len(self) -> i64`、`cap(self) -> i64`、`is_empty(self) -> bool` 满足 `0 <= len() && len() <= cap()`；
- **可变操作与故障边界**：`push`、`pop`、`clear`、`reserve`、`truncate`、`insert`、`remove` 均为 `mut self` 可变借用（活跃视图存在时报 `E0202_VIEW_INVALIDATION`，迭代冻结见 core/02 §4.4）；`clear` 逐元素析构并置 `len = 0`；`reserve` 在 `additional < 0` 或溢出时触发故障；`truncate` 在 `len < 0`、`insert` 在 `index < 0 || index > len()`、`remove` 在 `index < 0 || index >= len()` 时触发 `INDEX_OUT_OF_BOUNDS` 故障；
- **下标、受检读取与切片**：`v[i]`、`v.get(i) -> T ! BoundsError`、`v.get_opt(i) -> T?` 遵循 core/01 §2 下标三级模型；`v.as_slice() -> []T` 产出借用视图（`Origin = {v}`）；切片视图 `[]T` 的 `len(self) -> i64`、`is_empty(self) -> bool`、`slice(self, start: i64, len: i64) -> []T`、`get(self, i: i64) -> T ! BoundsError`、`get_opt(self, i: i64) -> T?` 均定义为方法（字段形 `.len` 不是语言写法）；
- **遍历与元素所有权三分流（2026-10-22 F2 注明）**：支持 `for x in v`（借用）与 `for own x in own v`（消费）双范式（core/02 §4.5）。元素为 `NeedsDrop` 类型时，容器销毁自动逐元素析构（core/02 §3.2 合成析构）。`v[i]` / `v.get(i)` 的返回按元素类型分流——`TrivialCopy` 按值、`SharedValue` retain、`UniqueMove` 借用绑定（core/01 §2 表）；拿走元素只走 `pop` / `remove` / `for own` drain。`pop` 腾空槽位的合法性依据 = 外置活性边界（core/02 §3.3 第三类，白盒分层，非语法豁免）。

## 3. `SlotBuf<T>`：用户层槽位能力通道（2026-10-22 F1 落地；签名真值源：`next/10`）

> **单一真值源（2026-10-31 `S1.4c-1` / `P-14`）**：`SlotBuf<T>` 与 `SlotPut<T>` 属第 0 层语言内建层（`builtin`，全局预置免 `import`）；其完整方法签名与契约子句以 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 表 1 / 表 4 及 `library/builtin/slots.jni` 为唯一真值源。

内建白盒槽位缓冲——堆上定容量 + 逐槽占用位图，向用户层暴露与 `Vec` 内部对等的槽位腾空/填入能力（自建内联栈/freelist/对象池）；表面层依然无「从活位置移出」的语法通道（core/02 §3.3 L0 公理不动）：

- **填入与满槽交回**：`SlotBuf.new(cap: i64) -> SlotBuf<T>` 创建全空槽位；`put(mut self, own x: T) -> SlotPut<T>` 在有空槽时占用一槽并返回 `SlotPut.Placed(idx)`，满槽时以 `SlotPut.Full(x)` 原样交回元素，不经错误通道（2026-10-26 全量推演 C-56：错误载荷限 8B 平凡值，装不下 `T`）；
- **取走与查询**：`take(mut self, idx: i64) -> T?` 腾空槽位（占用位清除，空槽或越界返回 `null`）；`is_occupied(self, idx: i64) -> bool`、`len(self) -> i64`、`cap(self) -> i64` 查询活槽状态；支持 `for x in buf` / `for own x in own buf` 遍历；
- **`SlotPut<T>`**：内建枚举 `enum SlotPut<T> { Placed(i64), Full(T) }`，取回元素写 `if r is SlotPut.Full(own x) { … }`；
- **边界**：仅堆上（内联 `[N]` 槽位是结构性活位置，给不了）；较 `[N]heap T` 多一张占用位图；
- 元素为 `NeedsDrop` 时，销毁自动逐活槽析构；`GcTrace` 复合体属性随 vNext GC 规则登记（next/03 §7 按类型义务，规则 5 举例）。

## 4. `String` / `str` / `literal` 语义表面（签名真值源：`next/10`）

> **单一真值源（2026-10-31 `S1.4c-1` / `P-14`）**：`String`、`str`、`literal` 与 `StrError` 属第 0 层语言内建层（`builtin`）；其完整方法签名、错误通道（`! StrError`）、返回视图源（`retView`）与契约子句以 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 表 4 及 `library/builtin/string.jni` 为唯一真值源。

- **构造与子串**：`String.from_str(s: str) -> String` 拷贝入 RC 堆块（空串返回静态池空串）；`s.as_str() -> str` 与 `s.slice(start: i64, len: i64) -> str ! StrError` 产出借用视图（`Origin = {s}`，core/03）；`s.sub_string(start: i64, len: i64) -> String ! StrError` 返回独立拥有型子串（拷贝语义，`0b11` 共享子串随 2026-10-30 M-S1 删除，core/01 §3.2）；
- **追加与清空**：`push_str(mut self, s: str) -> void` 与 `clear(mut self) -> void`（2026-10-28 M2 Q2 裁定补登，A3-N7 锚点）。`String` 底层块不可变（core/01 §3.2）：`push_str` 让 `self` 改指内容为“原内容 + `s`”的新 `String`，`clear` 让 `self` 改指静态空串 `""`，原缓冲区按 `drop` 语义释放一份持有，其他共享者看到的内容不变（2026-10-28 M2b-1 R0 G2）；
- **查询、拼接与字面量池**：`len(self) -> i64`、`is_empty(self) -> bool`、`hash(self) -> u64`、`eq`、`to_string(self) -> String` 均定义为方法；`a + b -> String` 拼接（堆分配为推导诊断事实，core/04 §5.1）；标量（整数、浮点、`bool`、`char`）与序列提供 `.to_string() -> String`；`s.get_literal() -> literal?`、`s.create_literal() -> literal ! StrError`、`literal.enable_dynamic_pool() -> void` 见 core/01 §3.1（动态池未开启报 `StrError.DynamicLiteralPoolDisabled`）。

## 5. `T?` 与 `T ! E` 的内建类型构造语义

| 语法 | 语言内建语义（`builtin`） | 出处 |
| :--- | :--- | :--- |
| `T?` / `null` / `x ?? d` / `if x is some(v)` / `opt.take()` | 内建可空类型构造器 `T?`（禁止写 `Option<T>`，报 `E0107`） | core/01 §6/§8、next/10 §1 |
| `T ! E` / `expr?` / `catch` / `if r is ok(v)` / `if r is err(e)` | 内建错误结果构造器 `T ! E`（禁止写 `Result<T, E>`，报 `E0107`） | core/04 §1/§4、next/10 §1 |

内建可空类型 `T?` 提供 `some(v)` / `null`、`.take()`（可空槽位移出并置 `null`，供"单次消费"范式）等基础操作；错误侧 API（`error_code`/`variant_name`/`message`/`declared_message`/`format`/`to_any_error` 等）由编译器合成（core/04 §1.1，登记于 `next/10` 表 4）；`format_with_trace()` 随 `ErrorTrace` 回归（vNext，core/04 §2.5），只在绑定该错误的 `catch` 块内附带轨迹。

## 6. 阶段 1 最小标准库模块表与未知成员/方法检查（`E0339_UNKNOWN_MEMBER_OR_METHOD`）

1. **第 0 层语言内建（`builtin`）与第 1 层最小标准库（`library/std/`）模块边界（2026-10-31 S1.4b-3 & S1.4c-1 落地）**：
   - **第 0 层语言内建预置表面（`builtin`，免 `import`）**：登记于 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md)，展示蓝图位于 `library/builtin/{marker,scalars,string,vec,slots}.jni`（覆盖标量关联常量与方法、`Vec<T>`、`String` / `str` / `literal`、`[]T`、`[N]T`、`SlotBuf<T>` / `SlotPut<T>`、`Range<T>` / `RangeInclusive<T>`、`T?`、`T ! E`、内建特征与内建错误）；
   - **第 1 层标准库包（`std`，须显式 `import std.<submod>`）**：
     - `std.io`（能力标签 `{IO}`）：终端标准输入输出（`println`、`print`、`eprintln`、`read_line`）；
     - `std.fs`（能力标签 `{FileSystem}`）：文件读写与存在性探测（`read_to_string`、`write_str`、`exists`）；
     - `std.net`（能力标签 `{Net}`）：网络套接字基础连接与收发（`connect`、`send`、`close`）；
     - `std.env`（能力标签 `{Env}`）：环境变量与命令行参数查询（`get_var`、`args_count`）；
     - `std.process`（能力标签 `{Process}`）：进程状态与退出码控制（`exit_code`、`pid`）；
     - `std.math`（能力标签 `∅`）：纯数值计算辅助函数（`abs_i64`、`min_i64`、`max_i64`、`clamp_i64`）。
2. **已知类型未知成员/方法诊断（`E0339_UNKNOWN_MEMBER_OR_METHOD`）**：
   - 对任何已知类型（本包或导入包定义的 `struct`/`enum`/`error`、`dyn Trait`、内建标量、切片 `[]T`、定长数组 `[N]T`、`Vec<T>`、`String`/`str`/`literal`、`SlotBuf<T>`），访问不存在的字段、调用不存在的实例方法或调用不存在的关联函数，编译期直接报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（结构体构造字面量中的未知字段仍报专属码 `E0314_CONSTRUCT_INIT_MISMATCH`）。

---

## 附录 A：deferred 特性衔接承诺

- **`std.mem` 原语全集**（`alloc_array`/`free_array`/`replace`/`write_at`/`read_at`）：随 `std.mem` 誊写回归；`new heap` 表达式是唯一语言级创建入口；
- **OOM 错误化**（分配返回 `! AllocError`）：需先评『全局分配失败策略』，后 MVP；
- **容器家族与格式化体系**：`HashMap`/`VecDeque`/`StringBuf`、`std.str.fmt` 三层架构随标准库建设节奏回归；
- **Arena 与栈动态分配入口**（`BumpArena` / `new arena(a) T{...}`，next/04；`new stack [n]T { fill: v }` → `[]T`，next/07）：fast-follow，回归时本卷 §1 新增一节。
