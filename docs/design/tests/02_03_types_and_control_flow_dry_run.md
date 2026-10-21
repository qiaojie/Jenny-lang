# 全量语言规范推演 · Step 1：基础类型系统、序列/字符串、模式匹配与控制流（分卷 02 / 03 + 形式化规范 §1–§3）纸面推演报告

> **推演方法**：延续模块一/十六验证成功的“场景构造 → 逐语句降级推演 → 跨卷规则碰撞 → 缺陷收敛闭环”方法论。
> **推演基线**：HEAD = `0c5f361`（含分卷 16 重写版 616 行、分卷 01 v2.0、分卷 07 `Shared<T, Mode>` 四态）。
> **覆盖范围**：[分卷 02](../specs/02_types_and_adt.md)（437 行全量）、[分卷 03](../specs/03_syntax_and_control_flow.md)（186 行全量）、[形式化规范 §1–§3](../specs/JENNY_FORMAL_SPEC_v2.0.md)（兼及 §4–§9 交叉引用），并按跨卷碰撞需要对 [分卷 01](../specs/01_memory_and_ownership.md)、[分卷 04](../specs/04_traits_and_generics.md)、[分卷 05](../specs/05_errors_and_effects.md)、[分卷 00](../specs/00_index_and_overview.md) 做了关键词级清扫。
> **严重度约定**：🔴 致命（内存安全正确性无规可依 / 规范自相矛盾且任选一解释都会出错）；🟠 高危（核心场景语义缺失或跨卷矛盾，编译器无法实现）；🟡 中低危（文档级不一致、边缘场景未规定）。

---

## 0. 旧版残留清扫核验（路线图场景 1/4 的“清理残留”前置核验）

| 核验项 | 方法 | 结果 |
| :--- | :--- | :--- |
| 旧版 “24B SSO” 字符串残留 | 全 `specs/` 目录检索 `24B` / `SSO` 全部 20 处命中 | ✅ **通过**。`00`/`02`/`05`/`08`/`10`/`13` 卷及形式化规范 §8 全部统一为 “16 字节四态 SSO”；所有 `24B` 命中均为 `Vec<T>` 24B 布局或 24B Arena 清理/追踪节点，无字符串残留 |
| 旧版 `move` 闭包捕获关键字残留（如 `*fn[move ptr]`） | 全 `specs/` 目录检索 `\bmove\b` | ⚠️ **部分残留**。闭包语法已全部统一为 `[own p]` / `[copy v]`，`00` 卷亦无 `*fn[move ptr]`；但形式化规范 §1.2 关键字表仍将 `move` 列为“三态参数与绑定”保留关键字，而 §2 全部 EBNF 产生式中 `move` **零使用** → 见 **S1-GAP-7** |
| 保留关键字计数 | 逐行清点 §1.2 表格 | ❌ **不自洽**。表内实际列出 6+8+9+8+14+8 = **53** 个关键字，正文却声称“共 **42** 个” → 见 **S1-GAP-7** |
| `if let` / `let` / 三元符 / `++` 残留 | 检索禁用语法 | ✅ **通过**。仅在 §1.2 禁用清单与 E0102 诊断说明中以否定形式出现 |

---

## 1. 场景一推演：16B 四态 `String` 与 `literal <: String <: str`

### 1.1 四态转换矩阵逐格推演（✅ 主干自洽）

对 `get_literal() -> literal?`（只读探测）与 `create_literal() -> literal ! StrError`（注册）在 **4 种源形态 × 2 种池模式（默认静态 / 已开启动态池）** 下逐格推演：

| 源形态 | `get_literal()`（静态池未命中且动态池关闭） | `create_literal()`（动态池关闭） |
| :--- | :--- | :--- |
| `0b00` literal 完整态 | $O(1)$ 返回 `some(s)` ✅ | $O(1)$ 返回自身 ✅ |
| `0b10` SSO（≤15B） | 哈希探测 `.rodata` 未命中 → `null`，0 分配 ✅ | 报错 `StrError.DynamicLiteralPoolDisabled`（零隐式魔法）✅ |
| `0b01` 堆母串 | 同上 ✅ | 同上 ✅ |
| `0b11` 共享子串（`hdr_offset == 0`，母串为字面量） | **按内容哈希探测**而非按指针——子串并非池中完整条目，不能 $O(1)$ 直接返回 ✅ 语义自洽 | 同上 ✅ |

推演确认三条跨卷一致性均成立：
1. **二进制同构链**：`literal`（02 §2.1 `JnLiteral`）≡ `String` 的 `0b00` 态（02 §2.2 位域）≡ `str`（02 §2.1 “最高 2 位为 `0b00`”）→ `literal -> String -> str` 为 0 指令转换，与形式化规范 §3.3.5 一致 ✅；
2. **Retain-Before-Publish 发布序**：02 §2.2 的 `acquire` 读 + `acq_rel` 减单所有者快路径 C 代码与形式化规范 §3.4 公理逐句一致 ✅；
3. **FFI 防悬垂铁律**：02 §2.2 “严禁构造 `0b00` 或 `hdr_offset = 0` 子串指向外部 DLL” 与 08 卷 §C FFI、13 卷 §4.1 `__jn_dylib_lit_table` 加载期重定位三方闭环 ✅。

### 1.2 🔴/🟠 发现：字符串拼接与格式化的副作用归类缺失（S1-GAP-2）

**逐语句推演 02 §5.1 的规范自带示例**：

```jenny
pub fn describe_event(ev: NetEvent) -> String {
    return match ev {
        NetEvent.Ping(ms) if ms > 1000 => "高延迟心跳: " + ms.to_string(),
        ...
    }
}
```

- 该函数**未声明 `effects [...]`** → 按形式化规范 §5.1，$\varepsilon_{\text{decl}} = \varnothing$（纯函数，仅允许局部栈分配与纯计算）；
- `"高延迟心跳: " + ms.to_string()`：`ms.to_string()` 产出 `String`；两个 `String` 相加结果长度 $> 15\text{B}$ 时必然分配 `0b01` 堆母块 → 这是 **`AllocNative` 副作用**；
- 按 §5.2 公式 $\varepsilon_{\text{body}} \setminus \mu_{\text{mask}} \subseteq \varepsilon_{\text{decl}}$：`{AllocNative} ⊄ ∅` → **规范自己的示例应报 `E0204_UNDECLARED_EFFECT`**！

同理 `str::format(...)`（02 §2.3，`> 15` 字节分配 `0b01` 堆块）与一切返回堆字符串的 API 均未声明副作用归属。**规范必须三选一**：
- (a) 显式规定 `String` 堆分配（`0b01` 母块、字面量动态池注册）属于 `AllocNative`，并给 02 卷全部相关示例补上 `effects [AllocNative]`；
- (b) 确立“`String` 分配豁免”特例（不推荐——破坏副作用系统的正交性，且 `create_literal` 永生池只增不删的内存增长必须对容量审计可见）；
- (c) 将 `str::format` / `+` 的分配归入调用方 `local_arena`/隐式帧栈轨道并改写返回类型规则（与 02 §2.3 现有“冻结为 `0b01` 堆块”描述冲突，需同步重写）。

**建议 (a)**，并在 02 §2.2 末尾增加一行铁律：“凡可能产出 `0b01` / 登记动态池的字符串操作一律携带 `effects [AllocNative]`”。

### 1.3 🟡 发现：`str` 的 `len` 位宽跨卷不一致（S1-GAP-9）

- 02 §2.1：`str` 物理布局 `{ ptr: *const u8, len: usize }`（16 字节，**最高 2 位为 `0b00`**）——即 `len` 实为 62 位，与 `String`/`literal` 的 `0b00` 态同构；
- 形式化规范 §8 ABI 表：`str` 行写作 `8..16: len: usize`（满 64 位），未标注 `tag:2`；`[]T` 行同为 `len: usize` 满宽。

若 `str` 的 `len` 按满 64 位解释，则 `String(0b00) -> str` 的“0 指令同构”在 `len ≥ 2^62` 时不成立，且 `lit1 == lit2` 单指令指针判等的位模式保证被破坏。**修复**：形式化规范 §8 `str` 行改为 `len:62, tag:2 (恒 0b00)`，并注明 `[]T`（满 64 位 `len`）与 `str`（62 位 `len`）位宽不同、二者**不**二进制同构（`[]u8` ↔ `str` 需显式转换）。

### 1.4 🟡 发现：`String` 相等与哈希的求值策略未规定（并入 S1-GAP-9 同组修复）

02 卷规定了 `literal` 的 `==`（指针判等）与 `hash()`（读 `*(ro_ptr-4)`），但未规定 **`String` 的 `==`**：双 `0b00` 指针快路 → 否则逐字节 `memcmp`？`0b01` 母串是否先读 `hash_cache` 做不等短路？`match s { "quit" => ... }`（§2.6 文法允许 `Literal` 模式）命中字符串字面量时的求值语义依赖此定义。**修复**：在 02 §2.2 增补 `Eq`/`Hash` 求值序规定（指针判等 → `len` 判等 → `hash_cache`/按需哈希判等 → `memcmp`）。

---

## 2. 场景二推演：四级序列与 `QF_LIA` 边界证明器

### 2.1 ✅ 核验通过项

- 三级下标访问模型（`get`/`get_opt` → `seq[i]` → `get_unchecked` + `mask [Unsafe]`）在 02 §1.3 与形式化规范 §6.3 之间语义一致，`E0711` 反例输出格式（具体数值赋值 + 修复建议）两卷吻合；
- `guard ... else` 的 `never` 发散性 → SSA 支配性路径公理注入（02 §1.3 第 2 节）与形式化规范 §6.3 的 $\Phi_{\text{path}}$ 构造自洽；
- 切片退化链 `[N]T -> []T`、`Array<T> -> []T`、`Vec<T> -> []T`（`[0..len]`）在 02 §1.2 与形式化规范 §3.2 表一致。

### 2.2 🟠 发现：`Vec<T>` 的 `len`/`cap` 类型跨卷自相矛盾（S1-GAP-1）

- **02 §1.2 第 5 条**：`Vec<T>` 24 字节 `{ buf: RawBuf, len: i64, cap: i64 }`（有符号！）；
- **02 §1.2 第 4 条**：`Array<T>` 16 字节 `{ ptr: *T, len: usize }`（无符号）——**同卷内部即不一致**；
- **形式化规范 §3.2 表 + §8 ABI 表**：`Vec<T>` 24B `{ ptr, len: usize, cap: usize }`（无符号）。

这不仅是文档措辞问题，而是牵一发动全身的 ABI 级矛盾：
1. `0 <= self.len` 的 `.jni` 不变量（02 §1.2）在无符号类型下恒真、失去意义；
2. `Jenny-BoundsProver` 的 VC 公式 $\neg\text{Overflow}(\text{idx}_k)$（02 §1.3）与比较指令 `cmp i, len; jae trap` 的语义依赖 `len` 的符号性建模；
3. 运行期单条无符号比较消除负数检查的技巧（负数索引解释为巨大无符号数 $\ge \text{len}$ 必然 trap）在两种符号性下均成立，但**证明器的数学建模不同**（见 2.3）。

**裁定建议（有符号 `i64` 更优）**：02 卷自带的 `s.slice(start: i64, len: i64)`（02 §2.2）、`E0711` 示例中的 `offset: i64`、`for i in 0..buf.len` 注入 $0 \le i \le \text{len}-1$（02 §1.3）等全部证据指向**有符号 `i64` 才是设计本意**；且 `guard offset >= 0 && offset <= buf.len - 4` 在 `len: i64` 下，`len < 4` 时 `len - 4` 为负数、被 `offset >= 0` 天然夹逼拒绝——**若 `len` 是无符号 `usize`，`buf.len - 4` 在 `len < 4` 时回绕为巨大正数，守卫失效**，必须靠证明器按 QF_BV 位向量语义建模才能发现（若证明器只按数学整数 QF_LIA 建模则会误判该路径不可达并消除运行期检查 → 真实越界）。**修复**：统一全部四卷为 `len: i64, cap: i64`，并在形式化规范 §6.3 显式注明“`usize`/`isize` 参与边界算术时证明器必须按 QF_BV 位向量语义建模回绕，禁止纯数学整数抽象”。

### 2.3 🟠 发现：下标表达式类型规则缺失，规范自带示例违反零隐式转换铁律（S1-GAP-4）

- 02 §1.1 铁律：跨有符号/无符号转换**强制显式** `.as<T>()`；
- 但 02 §1.3 的反例示例写 `buf.get_unchecked(offset + 0)`（`offset: i64`）与 `buf[offset + 0]`——若 `len: usize` 则 `offset + 0 <= buf.len - 4` 是 `i64` 与 `usize` 的混合符号比较，按 §1.1 **根本无法通过类型检查**，示例在触及 `E0711` 之前就应报类型错误；
- 全规范未定义 **`seq[i]` 中下标表达式 `i` 的合法类型集合**（仅 `usize`？任意整型？负值运行时 trap 还是编译期拒绝？）。

**修复**：在 02 §1.3 增补“下标表达式类型规则”：下标允许任意整型表达式，编译期统一按 `i128` 数学整数注入 VC；运行期检查对负值经无符号比较技巧单指令覆盖。配合 S1-GAP-1 统一 `len: i64` 后示例自然合法。

### 2.4 🟡 发现：分卷 01 §3.1 的 `impl<T> Array<T>` 示例与 02 “定长” 定义矛盾（S1-GAP-13）

01 §3.1 示例为 `Array<T>` 实现了 `push(mut self, own item: T)`、`grow()`、`self.cap`——这是 **`Vec<T>` 的语义**；而 02 §1.2 明确 `Array<T>` 为“运行期定长、创建后长度固定、16B 无 `cap` 字段”。**修复**：将 01 §3.1 示例类型名改为 `Vec<T>`（24B `{buf, len, cap}`）。

---

## 3. 场景三推演：模式匹配、解构与所有权交互

### 3.1 🔴 致命发现：模式绑定的所有权模式全卷未定义（S1-GAP-3）

`match` / `if x is P(...)` / `guard x is P(...) else` 三种语法（02 §5、形式化 §2.6 `Pattern`）都引入解构绑定，但**没有任何一卷规定绑定变量的所有权语义**。逐个对抗推演：

**案例 A：`UniqueMove` 负载绑定**
```jenny
guard ev is NetEvent.Message { sender, payload } else { raise ... }
// sender: String (SharedValue), payload: *Buffer (UniqueMove)
```
- 若绑定语义是**移动**：`payload` 移出后 `ev` 处于“变体级部分移动”状态——`ev` 离开作用域时 `raii_weaver` 必须按“判别式 + 字段级 drop 旗标”跳过已移出字段。形式化规范 §4.2.5 仅规定了**无自定义 `drop` 的纯组合结构体**的 `PartiallyMoved`，**对 `enum` 变体负载的部分移出完全无规定**（需要判别式重写或运行期旗标？静态禁止？）；
- 若绑定语义是**借用**：`payload: *Buffer` 的借用绑定可以只读访问，但 Jenny 无引用类型，绑定变量类型就是 `*Buffer`——两个 `*Buffer` 绑定同时 `Alive` 直接违反定理 1（独占原生堆唯一所有者）；
- 若绑定语义是**拷贝**：`String` 可 retain 拷贝，但 `*Buffer` 不可拷贝（`E0211`）。

三条路全部撞墙——**必须引入“模式绑定模式”规则**（建议：默认只读借用绑定（`TrivialCopy`/`SharedValue` 自动拷贝，`UniqueMove` 仅允许只读借用访问且绑定期间冻结源），另设 `own` 模式修饰如 `NetEvent.Message { sender, own payload }` 触发变体级部分移动并禁止 `ev` 后续使用）。

**案例 B：`^T` 负载绑定的隐式句柄获取**
```jenny
if node.next is some(p) { ... }  // next: ^TrackNode?，堆内 8B 裸指针槽位
```
`p: ^TrackNode` 作为词法根必须持有 4B `JnGcHandle`（`root_rc >= 1`）——即从堆内裸槽位到词法绑定的**隐式 acquire（`jn_gc_slot` + `root_rc++`）** 未列入形式化规范 §3.4 操作 4 的提升点清单（与 R3-GAP-9 的 `.weak()` 隐式提升同类遗漏）。**修复**：在 §3.4 操作 4 补充“模式匹配从堆内槽位/可空裸指针绑定出 `^T` 词法根时隐式执行 acquire，绑定离开作用域对称 release”。

**案例 C：`T?` 空位优化下的解构**
`if user.email is Some(addr)`：`user.email: String?` 的物理表示未定义（见 S1-GAP-8），`addr` 绑定为 `String` retain 拷贝自嵌入槽位——若 `String?` 无空位（`String` 无全零非法态：`0b10` SSO 全零 = 空串合法），则 `String?` 是 `{tag, String}` 17~24B？规范完全未规定。

**案例 D：`match` 字符串字面量模式**
`match s { "quit" => ..., _ => ... }`（§2.6 `Pattern = Literal`）依赖 `String == literal` 求值语义——未定义（见 1.4）。

**案例 E：`match`/`is` 作用于 `*T` / `^T` 的穿透**
`match box_ptr { ... }`（`box_ptr: *Node`）是否自动穿透指针匹配 `Node` 的变体/字段？`E0216` 禁止 `*T`/`^T` 隐式脱壳传给 `: T` 形参，但模式匹配不是函数调用——**文法与语义均未规定**。

### 3.2 🟠/🟡 发现：ABI 表缺 `enum` 布局与 `String?`/`Enum?` 空位策略（S1-GAP-8）

形式化规范 §8 给出了 `T?` 对 `*U`/`^U`/`bool`/`i64` 的空位规则，但：
1. **`enum`（含负载和类型）整体无 ABI 行**：判别式位宽（02 §4.1 仅说“紧凑连续序号”）、负载 union 对齐、与 `T?` 的交互（`NetEvent?` 可否借用判别式做空位？）全部缺失；
2. **`String?` 无空位可借**（`0b10` SSO 全零位模式是合法空串）→ 必须降级为带标签 24B？未规定；
3. `literal?` 的空位（`ro_ptr == NULL`）已规定 ✅，但 **`str?` / `[]T?` / `fn?` / `Shared?`** 的 `0x0` 空位仅 `Shared` 在 §8 注明，其余未规定。

### 3.3 🔴 致命发现：`String` 被分卷 03/04 误归为 `TrivialCopy`（S1-GAP-12）

- **形式化规范 §3.4**：$\text{TrivialCopy}$ = 标量、`literal`、`weak ^U`、二等视图——**不含 `String`**；`String ∈ SharedValue`（拷贝需 `jn_str_retain`，销毁需 `jn_str_release`）；
- **分卷 03 §4.1 捕获表**：`[copy v]` “要求 `v` 满足 $\text{TrivialCopy}$（标量、**`String`** 等）”；
- **分卷 04 §Trait 表（line 170）**：`TrivialCopy` 示例“标量、`Vec3`、**SSO `String`**……支持 `memcpy` 批量复制，销毁时无元素级析构”。

若编译器按 03/04 卷的表述实现，`[copy s]`（`s: String`，`0b01` 堆母串态）与 `Vec<String>` 的 `memcpy` 扩容将**按位复制而不 `rc++`** → 两个 `Alive` 副本各自 `release` → **Double-Free / UAF**。形式化规范 §4.5.2 的表述（“`copy k`（$\text{TrivialCopy}$ 变量**或织入 `retain` 拷贝 `String`**）”）才是正确的。**修复**：03 §4.1 与 04 卷相应行改为“`[copy v]` 要求 $\text{TrivialCopy}(v) \lor \text{SharedValue}(v)$；`TrivialCopy` 按位拷贝，`SharedValue`（`String`/`Shared`/`^T`）织入 `retain` 拷贝”。

---

## 4. 场景四推演：闭包捕获与管道/生成器

### 4.1 ✅ 核验通过项

- 三轨闭包 ABI（`fn` 16B / `*fn` 24B / `^fn` 16B）在 03 §4.3 与形式化 §8 一致；`*fn <: fn` 子类型向上适配与 `^fn` 禁止脱壳（形式化 §4.5.4 注）和 `E0215`/`E0216` 闭环；
- 多级嵌套四公理（逐层接力 / 权限单调 / `[own]` 宿主成员绑定消灭 `FnOnce` / 字段捕获初始化器）在 03 §4.2 与形式化 §4.5.3 逐条对应；
- `E0212` 零隐式捕获、`? :` 废除、`++/--` 废除、`while true` 替代 `loop` 等正交性声明与 §1.2 禁用表、`E0101`–`E0107` 诊断码一致。

### 4.2 🟠 发现：`^fn` 裸标识符捕获记法与四态捕获表矛盾（S1-GAP-5）

- 03 §4.1 捕获表：裸 `[v]` = **只读借用捕获**，且“**仅限二等公民栈闭包**（严禁逃逸，违者 `E0205`）”；
- 但 03 §4.3 表与形式化 §4.5.2 均给出 `^fn[copy k, gc_node](...)` ——其中 `gc_node` 是**裸标识符**，按 §4.1 表应解释为只读借用 → 与“^fn 可逃逸”直接矛盾；其真实语义显然是“拷贝 `^T` 句柄（`root_rc` 管理的词法根 acquire）”。

**修复**：在 03 §4.1 表增加第五种捕获项“**`[h]`（`h: ^T` 时）= 托管句柄捕获**（acquire 新词法根，仅限 `^fn`）”，或将形式化 §4.5.2 的 `^fn` 合法捕获项显式写为 `[copy k, h: ^T]` 并注明裸 `^T` 标识符在 `^fn` 捕获列表中重载为句柄拷贝。

### 4.3 🟠 发现：`iter fn` / `yield` 语义整体缺失，分卷 03 零覆盖（S1-GAP-10）

`iter fn` 仅在 01 §4.2 以一段 6 行示例出现（“MIR 阶段流融合 100% 内联展开为普通循环”），形式化规范仅有 `FnHeader` 的 `[ "iter" ]` 与 `YieldStmt` 两条产生式。全卷未回答：

1. **可逃逸性**：`iter fn` 值能否赋给变量、作为参数/返回值传递？（若可，它是视图还是闭包？`IsView(iter fn)`？）
2. **非融合降级路径**：当消费者不是 `for` 循环（如存入结构体）而融合不成立时，语义是什么？还是静态禁止？
3. **可观察析构时点**：Jenny 的 RAII 是确定性且**可观察**的——若 `iter fn` 体内存在跨 `yield` 存活的 `NeedsDrop` 局部资源（如迭代期间持有打开的 `File`），“100% 内联展开”是**优化**还是**语义保证**？若是优化，则融合前后析构时点不同 → 程序语义依赖优化层级，违反确定性 RAII 铁律；
4. **提前退出清理序**：消费者在 `for` 体内 `break` / `return` / `?` 时，生成器侧跨 `yield` 局部变量的析构顺序与时机（相对消费者侧局部变量的 LIFO 交织）完全未规定；
5. **`for x in c` 与 `iter fn` 的脱糖关系**：03 §3.1 示例 `for idx, item in list.enumerate()` 与形式化 §4.3 注 2 的“槽位索引脱糖”是两条不同路径——何时走哪条？`enumerate()` 的返回类型是什么？

**修复方向**：将 `iter fn` 规定为**纯语法级原位展开构造**（文法上只能出现在 `for ... in <iter-call>` 的 `Expr` 位置或被 `|>` 管道消费，语义=宏展开而非值），从而“融合”成为定义而非优化，析构时点自然确定；并在 03 卷新增 §6 “生成器与流融合” 整节。

### 4.4 🔴 致命发现：`UniqueMove` 元素容器的遍历范式未定义（S1-GAP-15）

形式化规范 §4.3 注 2 的槽位索引脱糖为：

```jenny
var __idx = 0
while __idx < c.len() {
    val child = c.__get_unchecked(__idx)   // <-- 若 T = *Node（UniqueMove）：按值拷贝 *Node！
    ...
}
```

- 对 `Vec<^U>`：`child` 隐式 acquire 词法根 ✅（同 S1-GAP-3 案例 B）；
- 对 `Vec<String>`：`child` retain 拷贝 ✅；
- 对 **`Vec<*Node>` / `Vec<File>`（`UniqueMove` 元素）**：`val child = ...` 是无 `own` 的按值拷贝 → 按 `E0211` 应静态拒绝 → **`Vec<*T>` 在规范下根本无法被 `for` 遍历**！而 `iter fn iter(self) -> T` 按值 `yield` 对 `UniqueMove` 元素同样不成立（`yield` 出 `*Node` = 移出容器元素 → 第二次迭代/容器析构双释放）。

**修复方向**：为遍历引入“元素借用绑定”概念——`for x in c` 对 `UniqueMove(T)` 元素将 `x` 绑定为**只读借用**（类型仍写 `T`/`​*T`，但 $\sigma$ 标记为 `Borrowed` 且禁止 `own x` / `mut x`），或提供 `for mut x in mut c` / `for own x in own c`（消费式遍历）三态；该规则需同时写进 03 §3.1 与形式化 §4.3 注 2。

### 4.5 🟠/🟡 发现：管道与视图元素容器两处语义缺口（S1-GAP-6、S1-GAP-11）

- **S1-GAP-6（🟠 视图元素容器）**：03 §5.1 管道示例 `raw_text |> trim() |> split('\n') |> map(fn(line) => ...)` 中 `split` 必然返回“`str` 视图的集合”。但 `Vec<str>` 把视图元素存入**堆缓冲区**——与 `E0203`（视图禁止堆驻留/存入非视图容器）直接冲突；`[]str`（切片的切片）的缓冲归属（Arena？）、`IsView([]str)` 的元素级溯源传播均未规定。**修复**：规定“元素为视图的容器整体传染为视图（$\text{IsView}$ 穿透容器元素类型），其底层缓冲必须分配于 `*in(local)`/`*in(arena)` 轨道且 $\text{Origin}$ 并集传播”。
- **S1-GAP-11（🟡 急切 vs 惰性）**：`|> map(...) |> filter(...)` 是急切逐层构造中间集合（每层一次分配 + LIFO 析构）还是惰性融合？03 §5 完全未规定，而这直接决定中间产物的分配次数与 `drop` 时点（可观察！）。**修复**：明确“`std` 容器的 `map`/`filter` 为急切求值并返回新容器；惰性流由 `iter fn` 管道（4.3 修复后）承担”，并在 03 §5.1 给出中间集合的 LIFO 析构序示例。

---

## 5. 形式化规范 §2 文法完备性专项（S1-GAP-14，🟠）

§2 自称 “Complete Context-Free Grammar”，但逐条核对发现表达式层级残缺：

| 缺失产生式 | 影响 |
| :--- | :--- |
| `BitOrExpr` / `BitXorExpr` / `ShiftExpr` / `AddExpr` / `MulExpr` / `UnaryExpr` / `PostfixExpr` | `RangeExpr = BitOrExpr, ...` 直接引用未定义非终结符；`+ - * / << >> & \| ^` 全部二元运算与一元 `- ! ~ * ^ try` 无文法 |
| `CallExpr` | `PipeExpr = NullCoalesceExpr , { "|>" , CallExpr }` 引用未定义；函数调用、方法调用、下标 `[]`、`.await`、`expr?` 传播后缀**均无产生式** |
| `StructInitExpr` / `SpinExpr`（产生式）/ `DslRule` | `PrimaryExpr` 引用但未定义 |
| `PatternList` / `FieldPatternList` | `Pattern` 的元组/具名负载分支引用未定义 |
| 数组/切片/字符串/数字字面量 | `Literal` 未展开 |

另：§1.2 关键字表计数 “42” 与实际列出 53 个不符，且 `move` 在全部产生式中零使用（S1-GAP-7，🟡）。**修复**：补全表达式层级产生式链（或明确声明 §2 为“声明级文法，表达式层级见 §1.4 优先级表”），关键字计数改为 53 并将 `move` 移出保留字表（或注明“保留待用”）。

---

## 6. 缺陷汇总表（S1-GAP-1 ~ S1-GAP-15）

| 编号 | 严重度 | 位置 | 缺陷 | 修复建议（S1-PATCH） |
| :--- | :---: | :--- | :--- | :--- |
| S1-GAP-3 | 🔴 | 02 §5 / 形式化 §2.6, §4.2 | 模式绑定所有权语义（借用/拷贝/移动）与 `enum` 变体部分移出全卷未定义 | **PATCH-3**：新增“模式绑定三态”节：默认借用绑定；`own` 修饰模式绑定触发变体级部分移动（源变量整体置 `Moved`）；堆内 `^T` 槽位绑定隐式 acquire 列入 §3.4 操作 4 提升点 |
| S1-GAP-12 | 🔴 | 03 §4.1 / 04 line 170 vs 形式化 §3.4 | `String` 被误归为 `TrivialCopy` → `[copy s]`/`memcpy` 语义下 Double-Free | **PATCH-12**：03/04 卷改为 `[copy v]` 要求 `TrivialCopy ∨ SharedValue`，`SharedValue` 织入 `retain` |
| S1-GAP-15 | 🔴 | 形式化 §4.3 注 2 / 01 §4.2 | `Vec<*T>` 等 `UniqueMove` 元素容器无合法遍历范式（脱糖按值拷贝违 `E0211`） | **PATCH-15**：规定 `for x in c` 对 `UniqueMove` 元素的借用绑定语义及 `for own x in own c` 消费式遍历 |
| S1-GAP-1 | 🟠 | 02 §1.2 vs 形式化 §3.2/§8 | `Vec` `len/cap` 为 `i64`（02）还是 `usize`（形式化）矛盾；02 内部 `Array` 亦不一致 | **PATCH-1**：四卷统一 `len: i64, cap: i64`；形式化 §6.3 注明 `usize` 算术必须 QF_BV 建模 |
| S1-GAP-2 | 🟠 | 02 §5.1 示例 vs 形式化 §5 | 字符串 `+`/`to_string`/`str::format` 的 `AllocNative` 归类缺失，规范自带示例应报 `E0204` | **PATCH-2**：02 §2.2 增补“堆分配字符串操作携带 `effects [AllocNative]`”铁律并修订示例 |
| S1-GAP-4 | 🟠 | 02 §1.3 | 下标表达式类型规则缺失；`E0711` 示例（`offset: i64` 下标 `[]u8`）违反 §1.1 零隐式转换铁律 | **PATCH-4**：定义下标为任意整型、按 `i128` 注入 VC；随 PATCH-1 落地后示例自愈 |
| S1-GAP-5 | 🟠 | 03 §4.1/§4.3 vs 形式化 §4.5.2 | `^fn[copy k, gc_node]` 裸标识符与“裸 `[v]`=只读借用仅限栈闭包”矛盾 | **PATCH-5**：捕获表增加“`^T` 句柄捕获”行或显式重载说明 |
| S1-GAP-6 | 🟠 | 03 §5.1 / 形式化 §4.3 | `split` 返回视图集合（`Vec<str>`/`[]str`）与 `E0203` 视图禁堆驻留冲突；缓冲归属与溯源传播未定义 | **PATCH-6**：视图元素容器整体传染为视图 + Arena 轨道缓冲 + `Origin` 并集传播 |
| S1-GAP-10 | 🟠 | 01 §4.2 / 03（缺失）/ 形式化 §2 | `iter fn` 可逃逸性、非融合降级、提前退出清理序、跨 `yield` 资源析构时点全部未定义；“100% 融合”是优化还是语义未界定 | **PATCH-10**：将 `iter fn` 规定为原位展开的语法构造（非值），03 卷新增生成器整节 |
| S1-GAP-14 | 🟠 | 形式化 §2 | EBNF 表达式层级与 `CallExpr`/`StructInitExpr`/`PatternList` 等 10+ 产生式缺失，“Complete CFG” 名不副实 | **PATCH-14**：补全产生式链或降级声明为“声明级文法” |
| S1-GAP-8 | 🟡 | 形式化 §8 | `enum` 整体无 ABI 行；`String?`/`Enum?`/`str?`/`fn?` 空位策略未规定 | **PATCH-8**：§8 增补 `enum` 布局行（判别式位宽 + 负载 union + 空位借用规则）与各可空类型空位表 |
| S1-GAP-9 | 🟡 | 02 §2.1 vs 形式化 §8 | `str` 的 `len` 位宽（62+2tag vs 满 64）不一致；`String` 的 `==`/`hash` 求值序未规定 | **PATCH-9**：§8 `str` 行改 `len:62, tag:2`；02 §2.2 增补 `Eq`/`Hash` 求值序 |
| S1-GAP-11 | 🟡 | 03 §5 | `map`/`filter` 急切 vs 惰性未定义，中间集合分配/析构时点不可推导 | **PATCH-11**：明确急切语义 + 中间集合 LIFO 析构示例 |
| S1-GAP-13 | 🟡 | 01 §3.1 | `impl<T> Array<T>` 示例含 `push`/`grow`/`cap`，与 02 “`Array` 定长无 `cap`” 矛盾 | **PATCH-13**：示例类型名改为 `Vec<T>` |
| S1-GAP-7 | 🟡 | 形式化 §1.2 | 关键字计数 42 ≠ 实际 53；`move` 保留但文法零使用 | **PATCH-7**：计数改 53；`move` 移出或注明保留待用 |

---

## 7. 结论

1. **通过项**：旧版 “24B SSO” 与 `move` 闭包捕获残留清扫基本完成（仅剩关键字表计数与 `move` 去留两处文档级尾巴）；16B 四态 `String` / `literal` / `str` 三态同构、双模式字面量池、Retain-Before-Publish、FFI 防悬垂深拷贝铁律在 02/08/13/形式化四卷间闭环一致；三级下标访问与 `QF_LIA` 反例机制两卷吻合；闭包三轨 ABI 与嵌套四公理自洽。
2. **三项致命缺口全部集中在“值从容器/枚举中被取出的那一瞬”**：模式绑定（S1-GAP-3）、`[copy]` 捕获的 `String` 误归类（S1-GAP-12）、`UniqueMove` 元素遍历（S1-GAP-15）——三者共同指向一个尚未被形式化的核心概念：**“借用绑定（Borrow Binding）”**。Jenny 废除了 `&T` 类型，但 `match` 解构、`for` 遍历、闭包借用捕获三处实际上都在 silently 依赖一个“类型仍是 `T`、状态却是 `Borrowed`”的绑定形式。建议在形式化规范 §4 新增 **§4.6 借用绑定演算（Borrow Binding Calculus）** 统一收口：绑定不引入新类型、仅在 $\sigma$ 上标记 `Borrowed(origin)`、禁止 `own`/`mut`/逃逸，从而一次性修复三项致命缺口。
3. **建议修复次序**：PATCH-3/12/15（🔴，借用绑定演算 + 特征归类修正）→ PATCH-1/2/4（🟠，类型/副作用一致性）→ PATCH-5/6/10/14（🟠，闭包/生成器/文法补全）→ PATCH-7/8/9/11/13（🟡）。
4. 本报告修复落地并经复审后，即可进入 **Step 2（分卷 04/05：Trait 契约、泛型多态、三层错误与副作用掩码）**；注意 Step 2 场景 2（Debug 字典传递 vs Release 单态化）将直接依赖本步 PATCH-1（`Vec` 布局）与 PATCH-12（`TrivialCopy` 定义）的裁定结果。
