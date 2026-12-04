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

- **创建与容量**：`Vec.new() -> Vec<T>`、`Vec.with_capacity(cap: isize) -> Vec<T>` 创建空容器（`len = 0`；`T` 由声明标注或调用上下文给出，如 `val v: Vec<i64> = Vec.new()`，表达式位置不写类型实参，next/00 §2.2）；`len(self) -> isize`、`cap(self) -> isize`、`is_empty(self) -> bool` 满足 `0 <= len() && len() <= cap()`；`with_capacity(cap)` 在 `cap < 0` 或超过单次分配上限（含溢出）时触发统一可恢复级故障 **`BAD_LENGTH`**（core/04 §7.5；始终检查，静态可证时省去，2026-11-26 `G-37`）；
- **可变操作与故障边界**（2026-11-26 `G-37` 统一口径；2026-12-02 `P-37` §3.6 / Q1=1A；2026-12-04 `P-38`）：`push`、`pop`、`clear`、`reserve`、`truncate`、`insert`、`remove`、`swap`、`as_mut_slice`、`extend_from_slice` 均为 `mut self` 可变借用（活跃视图存在时报 `E0202_VIEW_INVALIDATION`，迭代冻结见 core/02 §4.4）；`clear` 逐元素析构并置 `len = 0`；**原地交换 `swap`**（`Vec<T>`、`[N]T` 为 `swap(mut self, i: isize, j: isize)`，独占可变切片 `mut []T` 为 `swap(self, i: isize, j: isize)`，只读 `[]T` 不提供 `swap`）在 `0 <= i < len && 0 <= j < len`（`[N]T` 为 `< N`）时原位交换两槽元素（`i == j` 为合法无操作，支持 `UniqueMove` 非 `Copy` 元素，不移动/替换外部切片观察的槽位，越界触发 `INDEX_OUT_OF_BOUNDS`）；**条件批量追加 `extend_from_slice(mut self, src: []T)`** 声明于 `impl<T: NonView + Clone> Vec<T>`（`T` 不满足 `Clone` 静态报 `E0515_TRAIT_BOUND_UNSATISFIED`），逐元素克隆追加并在第 $k$ 个元素 `clone` 触发可恢复故障时先按逆序析构本次已克隆的 $0..k-1$ 临时副本、保持原 `Vec` 长度与已有元素完好无损再传播故障；**尺寸类参数**——`reserve(additional)` 在 `additional < 0` 或容量超单次上限/溢出时、`truncate(len)` 在 `len < 0` 时（`len >= len()` 仍是无操作）均触发 **`BAD_LENGTH`**；**下标类参数**——`insert(index, …)` 在 `index < 0 || index > len()`、`remove(index)` 在 `index < 0 || index >= len()`、`swap(i, j)` 在任一下标越界时触发 **`INDEX_OUT_OF_BOUNDS`**。内建 `.jni` 的 `requires` 保留作前置条件与静态证明依据，运行期违例始终按上述专用故障报，不报 `CONTRACT_VIOLATION`；
- **下标、受检读取与切片**：`v[i]`、`v.get(i: isize) -> T ! BoundsError`、`v.get_opt(i: isize) -> T?` 遵循 core/01 §2 下标三级模型（带错误通道的 `get` 仍按签名返回 `BoundsError`）；`v.as_slice() -> []T` 产出恒只读共享切片，`v.as_mut_slice(mut self) -> mut []T`（`[N]T` 同步提供）产出独占可变切片（`Origin = {v}`，存活期独占锁定宿主 `v`）；只读切片 `[]T` 提供 `len(self) -> isize`、`is_empty(self) -> bool`、`slice(self, start: isize, len: isize) -> []T`（`len < 0` 报 **`BAD_LENGTH`**，`start < 0` 或 `start + len > len()` 报 **`INDEX_OUT_OF_BOUNDS`**，始终检查）、`get(self, i: isize) -> T ! BoundsError`、`get_opt(self, i: isize) -> T?`；独占可变切片 `mut []T` 额外提供 `swap(self, i: isize, j: isize)`、`slice_mut(self, start: isize, len: isize) -> mut []T`、`split_at_mut(self, mid: isize) -> (mut []T, mut []T)`（`0 <= mid <= len()`，越界触发 `INDEX_OUT_OF_BOUNDS`，标 `@builtin(..., disjoint_pair = "true")` 满足 `I-Disjoint`）与 `as_slice(self) -> []T`（全部区间下标 `m[i..j]` 一律只读返回 `[]T`）；均定义为方法（字段形 `.len` 不是语言写法）；
- **遍历与元素所有权三分流（2026-10-22 F2 注明）**：支持 `for x in v`（借用）与 `for own x in own v`（消费）双范式（core/02 §4.5）。元素为 `NeedsDrop` 类型时，容器销毁自动逐元素析构（core/02 §3.2 合成析构）。`v[i]` / `v.get(i)` 的返回按元素类型分流——`TrivialCopy` 按值、`SharedValue` retain、`UniqueMove` 借用绑定（core/01 §2 表）；拿走元素只走 `pop` / `remove` / `for own` drain。`pop` 腾空槽位的合法性依据 = 外置活性边界（core/02 §3.3 第三类，白盒分层，非语法豁免）。

## 3. `SlotBuf<T>`：用户层槽位能力通道（2026-10-22 F1 落地；签名真值源：`next/10`）

> **单一真值源（2026-10-31 `S1.4c-1` / `P-14`）**：`SlotBuf<T>` 与 `SlotPut<T>` 属第 0 层语言内建层（`builtin`，全局预置免 `import`）；其完整方法签名与契约子句以 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 表 1 / 表 4 及 `library/builtin/slots.jni` 为唯一真值源。

内建白盒槽位缓冲——堆上定容量 + 逐槽占用位图，向用户层暴露与 `Vec` 内部对等的槽位腾空/填入能力（自建内联栈/freelist/对象池）；表面层依然无「从活位置移出」的语法通道（core/02 §3.3 L0 公理不动）：

- **填入与满槽交回**：`SlotBuf.new(cap: isize) -> SlotBuf<T>` 创建全空槽位（`cap < 0` 或超过单次分配上限报统一可恢复级故障 **`BAD_LENGTH`**，始终检查，2026-11-26 `G-37`）；`put(mut self, own x: T) -> SlotPut<T>` 在有空槽时占用一槽并返回 `SlotPut.Placed(idx)`，满槽时以 `SlotPut.Full(x)` 原样交回元素，不经错误通道（2026-10-26 全量推演 C-56：错误载荷限 8B 平凡值，装不下 `T`）；
- **取走、原位槽操作与查询**（2026-12-03 `P-37` Q8=A）：`take(mut self, idx: isize) -> T?` 腾空槽位（占用位清除，空槽或越界返回 `null`）；`set(mut self, idx: isize, own item: T) -> T?` 按槽下标写入 `item` 并返回该槽原值（原空则 `len + 1` 并返 `null`，原满则 `len` 不变并返旧值，`idx` 越出 `[0, cap)` 触发 `INDEX_OUT_OF_BOUNDS`）；`swap_slots(mut self, i: isize, j: isize)` 交换两槽位及其占用状态（占/空组合均合法，`i == j` 无操作，`len` 不变，任一下标越出 `[0, cap)` 触发 `INDEX_OUT_OF_BOUNDS`）；`clear(mut self)` 按完整性公理先摘槽清位再析构所有已占用槽并置 `len = 0`（保留 `cap`）；`is_occupied(self, idx: isize) -> bool`、`len(self) -> isize`、`cap(self) -> isize` 查询活槽状态；
- **已占用槽读写下标**（`P-37` Q8=A）：`buf[idx]` 与 `buf[idx] = v`（及 `mut buf[idx]`、`buf[idx].f = v`、`buf[idx].mut_m()`）仅对**已占用且在界内**的槽位有效（`idx < 0 || idx >= cap()` 或槽位未占用均触发可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**），支持原地修改字段、`mut` 借用与非 `Copy` 元素借用，且故障时原槽位占用状态与 `len` 完好不变；`SlotBuf<T>` 不支持区间切片 `buf[i..j]`（报 `E0339`），且不支持 `for x in buf` 直接迭代（`E0345`；遍历须按 `0..buf.cap()` 配合 `is_occupied`）。
- **`SlotPut<T>`**：内建枚举 `enum SlotPut<T> { Placed(isize), Full(T) }`，取回元素写 `if r is SlotPut.Full(own x) { … }`；
- **边界**：仅堆上（内联 `[N]` 槽位是结构性活位置，给不了）；较 `[N]heap T` 多一张占用位图；
- 元素为 `NeedsDrop` 时，销毁自动逐活槽析构；`GcTrace` 复合体属性随 vNext GC 规则登记（next/03 §7 按类型义务，规则 5 举例）。

## 4. `String` / `str` / `literal` 语义表面（签名真值源：`next/10`）

> **单一真值源（2026-10-31 `S1.4c-1` / `P-14`）**：`String`、`str`、`literal` 与 `StrError` 属第 0 层语言内建层（`builtin`）；其完整方法签名、错误通道（`! StrError`）、返回视图源（`retView`）与契约子句以 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 表 4 及 `library/builtin/string.jni` 为唯一真值源。

- **构造与子串**：`String.from_str(s: str) -> String` 拷贝入 RC 堆块（空串返回静态池空串）；`String.from_utf8(bytes: []u8) -> String ! StrError` 按 RFC 3629 严格校验构造（非法返回 `StrError.InvalidUtf8`），`String.from_utf8_lossy(bytes: []u8) -> String` 将每段最大非法字节子序列替换为 `U+FFFD`；`s.as_str() -> str` 与 `s.slice(start: isize, len: isize) -> str ! StrError` 产出借用视图（`Origin = {s}`，core/03）；`s.sub_string(start: isize, len: isize) -> String ! StrError` 返回独立拥有型子串（拷贝语义，`0b11` 共享子串随 2026-10-30 M-S1 删除，core/01 §3.2）；
- **只读字节视图与高频零分配查询（`P-37` / `P-36` 方案 C；`P-38`）**：`String`/`str`/`literal` 统一提供只读字节视图 `as_bytes(self) -> []u8`（`[]u8` 类型本身恒只读，写元素报 `E0106`，传入 `mut []u8` 报 `E0345`）、`byte_at(self, i: isize) -> u8`（越界抛 `INDEX_OUT_OF_BOUNDS`）、`is_char_boundary(self, i: isize) -> bool`（永不故障）以及 `trim(self) -> str`（剥离首尾 ASCII 空白 `0x09..=0x0D` 与 `0x20`）、`starts_with`、`ends_with`、`contains`、`find(self, pat: str) -> isize?`（返回首处匹配 UTF-8 字节偏移，空模式返回 `0`）；
- **追加与清空**：`push_str(mut self, s: str) -> void` 与 `clear(mut self) -> void`（2026-10-28 M2 Q2 裁定补登，A3-N7 锚点）。`String` 底层块不可变（core/01 §3.2）：`push_str` 让 `self` 改指内容为“原内容 + `s`”的新 `String`，`clear` 让 `self` 改指静态空串 `""`，原缓冲区按 `drop` 语义释放一份持有，其他共享者看到的内容不变（2026-10-28 M2b-1 R0 G2）；
- **查询、拼接与字面量池**：`len(self) -> isize`、`is_empty(self) -> bool`、`hash(self) -> u64`、`eq`、`to_string(self) -> String` 均定义为方法；`a + b -> String` 拼接（堆分配为推导诊断事实，core/04 §5.1）；标量（整数、浮点、`bool`、`char`）与序列提供 `.to_string() -> String`；`s.get_literal() -> literal?`、`s.create_literal() -> literal ! StrError`、`literal.enable_dynamic_pool() -> void` 见 core/01 §3.1（动态池未开启报 `StrError.DynamicLiteralPoolDisabled`）。

## 5. `T?` 与 `T ! E` 的内建类型构造语义

| 语法 | 语言内建语义（`builtin`） | 出处 |
| :--- | :--- | :--- |
| `T?` / `null` / `x ?? d` / `if x is some(v)` / `opt.take()` | 内建可空类型构造器 `T?`（禁止写 `Option<T>`，报 `E0107`） | core/01 §6/§8、next/10 §1 |
| `T ! E` / `expr?` / `catch` / `if r is ok(v)` / `if r is err(e)` | 内建错误结果构造器 `T ! E`（禁止写 `Result<T, E>`，报 `E0107`） | core/04 §1/§4、next/10 §1 |

内建可空类型 `T?` 提供 `some(v)` / `null`、`.take()`（可空槽位移出并置 `null`，供"单次消费"范式）等基础操作；错误侧 API（`error_code`/`variant_name`/`message`/`declared_message`/`format`/`to_any_error` 等）由编译器合成（core/04 §1.1，登记于 `next/10` 表 4）；`format_with_trace()` 随 `ErrorTrace` 回归（vNext，core/04 §2.5），只在绑定该错误的 `catch` 块内附带轨迹。

## 6. 阶段 1 最小标准库模块表与未知成员/方法检查（`E0339_UNKNOWN_MEMBER_OR_METHOD`）

1. **第 0 层语言内建（`builtin`）与第 1 层最小标准库（`library/std/`）模块边界（2026-10-31 S1.4b-3、`S1.4c-1` & `S1.4c-3` 落地）**：
   - **第 0 层语言内建预置表面（`builtin`，免 `import`）**：登记于 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md)，展示蓝图位于 `library/builtin/{marker,scalars,string,vec,slots}.jni`（覆盖标量关联常量与方法、`Vec<T>`、`String` / `str` / `literal`、`[]T`、`[N]T`、`SlotBuf<T>` / `SlotPut<T>`、`Range<T>` / `RangeInclusive<T>`、`T?`、`T ! E`、内建特征与内建错误）；
   - **第 1 层标准库包（`std`，须显式 `import std.<submod>`）**：
     - `std.io`（能力标签 `{IO}`）：终端标准输入输出（`println`、`print`、`eprintln`、`read_line`）；
     - `std.fs`（能力标签 `{FileSystem}`）：文件读写与存在性探测（`read_to_string`、`write_str`、`exists`）；
     - `std.net`（能力标签 `{Net}`）：网络套接字基础连接与收发（`connect`、`send`、`close`）；
     - `std.env`（能力标签 `{Env}`）：环境变量与命令行参数查询（`get_var`、`args_count`）；
     - `std.process`（能力标签 `{Process}`）：进程状态与退出码控制（`exit_code`、`pid`）；
     - `std.math`（能力标签 `∅`）：纯数值计算辅助函数（`abs_i64`、`min_i64`、`max_i64`、`clamp_i64`）；
     - `std.mem`（能力标签 `∅`）：受控白盒内存交换与替换原语（`swap<T>`、`replace<T>`、`take<T>`，见 §6.1）。
2. **已知类型未知成员/方法诊断（`E0339_UNKNOWN_MEMBER_OR_METHOD`）**：
   - 对任何已知类型（本包或导入包定义的 `struct`/`enum`/`error`、`dyn Trait`、内建标量、切片 `[]T`、定长数组 `[N]T`、`Vec<T>`、`String`/`str`/`literal`、`SlotBuf<T>`），访问不存在的字段、调用不存在的实例方法或调用不存在的关联函数，编译期直接报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（结构体构造字面量中的未知字段仍报专属码 `E0314_CONSTRUCT_INIT_MISMATCH`）。

### 6.1 `std.mem` 受控白盒内存原语（2026-10-31 `S1.4c-3` / `P-03` 落地）

由于普通用户函数无法仅凭表面语法从 `mut dest` 槽位中单向移出 `UniqueMove` 值而不触发 `E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`（部分移出活位置留下未初始化空洞），`std.mem` 提供三个由编译器支撑的受控白盒内建原语（在 `library/std/mem/mod.jni` 声明契约，在 `library/std/mem/mod.jn` 实现，适用于任意 `T` 含 `UniqueMove`）：

```jenny fragment
module std.mem

pub fn swap<T>(mut a: T, mut b: T)
pub fn replace<T>(mut dest: T, own src: T) -> T
pub fn take<T>(mut dest: T?) -> T?
```

1. **调用点静态借用与同根重叠检查（严格对齐 [core/02 §2.1 第 2 条“求值即进入”与 §4.7 借用区间表](../core/02_ownership_and_borrowing.md)）**：
   - **可写与未冻结检查**：`mut a`、`mut b`、`mut dest` 的目标必须为可写位置（根为 `var` 或 `mut` 形参，只读报 **`E0106_READONLY_PARAM_MUTATION`**），且未被跨语句活跃视图或借用绑定冻结（否则报 **`E0202_VIEW_INVALIDATION`**）；
   - **`mem.swap(mut a, mut b)` 同根重叠拦截**：第 1 个实参 `mut a` 求值后立即对 `a` 所在根绑定建立调用期预订（`CallReserve`）；当求值第 2 个实参 `mut b` 时，若 `b` 与 `a` 共享同一根绑定（如 `mem.swap(mut x, mut x)`、`mem.swap(mut s, mut s.f)`、`mem.swap(mut arr[i], mut arr[j])`），直接命中已预订根绑定不可再次可变借用规则，静态报 **`E0106_READONLY_PARAM_MUTATION`**；
   - **`mem.replace(mut dest, own src) -> T` 同根重叠拦截**：第 1 个实参 `mut dest` 先对 `dest` 根绑定建立调用期预订（`CallReserve`）；求值第 2 个实参 `own src` 时，若 `src` 试图 `own` 消费与 `dest` 共享同一根绑定的路径（如 `mem.replace(mut x, own x)` 或 `mem.replace(mut s.f, own s)`），直接命中被借出期间禁止 `own` 移动规则，静态报 **`E0201_USE_AFTER_OWN`**；若 `src` 子表达式试图再次可变借用已预订的 `dest` 根绑定，静态报 **`E0106_READONLY_PARAM_MUTATION`**；
   - **`mem.take(mut dest) -> T?`**：要求 `dest` 为类型为 `T?` 的可写且未冻结位置。
2. **运行期零空洞与单次析构状态转移保证（守恒 $\Omega_1$）**：
   - `mem.replace(mut dest, own src)`：先求值 `src` 得到新值 $v_{\text{new}}$，再将 `dest` 原值 $v_{\text{old}}$ 移入返回槽并将 $v_{\text{new}}$ 写入 `dest`，**移出 $v_{\text{old}}$ 的瞬间不调用 `drop`、不改变引用计数**；$v_{\text{old}}$ 与 $v_{\text{new}}$ 在各自最终所属绑定离开作用域时各析构恰好一次；
   - `mem.swap(mut a, mut b)`：直接原位交换 `a` 与 `b` 槽位持有的底层值，**期间不触发任何 `drop`、`retain` 或 `release`**；
   - `mem.take(mut dest)`：等价于 `mem.replace(mut dest, null)`，将 `dest` 原值作为 `T?` 移出返回并将 `dest` 原地置为 `null`（满足 `ensures dest == null`）。

---

## 附录 A：deferred 特性衔接承诺

- **`std.mem` 底层裸内存原语**（`alloc_array`/`free_array`/`write_at`/`read_at`）：安全层 `swap`/`replace`/`take` 已于 `S1.4c-3` 落地（§6.1），裸指针读写原语随阶段 4 FFI 回归；`new heap` 表达式是唯一语言级堆盒创建入口；
- **OOM 错误化**（分配返回 `! AllocError`）：需先评『全局分配失败策略』，后 MVP；
- **容器家族与格式化体系**：`HashMap`/`VecDeque`/`StringBuf`、`std.str.fmt` 三层架构随标准库建设节奏回归；
- **Arena 与栈动态分配入口**（`BumpArena` / `new arena(a) T{...}`，next/04；`new stack [n]T { fill: v }` → `[]T`，next/07）：fast-follow，回归时本卷 §1 新增一节。
