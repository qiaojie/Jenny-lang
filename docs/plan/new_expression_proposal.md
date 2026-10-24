# 对象创建统一提案：`new <类型头> <值>`

> **状态**：**已拍板**（2026-10-24，见 §8，§7 细节按建议采纳）；待联合评审后实施。拍板前不改现行规范与编译器。
> **动因**：用户评审 surface/03 时指出创建写法混乱、缺少明确动词。现行写法有四种形态：分配字面量 `heap T{...}`、模块函数 `shared.new(v)` / `handle.alloc(v)` / `stack.alloc<T>(n)`、类型静态函数 `Vec.new()` / `BumpArena.new(cap)`、实例方法 `arena.alloc(T{...})`；动词 `new` / `alloc` 混用，`heap` 只能分配 struct。
> **关联**：[`./dot_path_unification_proposal.md`](./dot_path_unification_proposal.md)（路径分隔符，已拍板未实施）；[`./naming_unification_proposal.md`](./naming_unification_proposal.md) §6.2 / §6.3（本提案取代其中的分配字面量与工厂函数表）。

---

## 1. 核心规则

**把对象创建到某个存储域，统一写成 `new`，后接与类型标注相同的类型头，再接一个值：**

```
new [ "(" 运行期选项 ")" ] <类型头> <值>
```

| 类型 | 创建 | 取代的现行写法 |
| :--- | :--- | :--- |
| `heap Packet` | `new heap Packet { id: 1, ttl: 64 }` | `heap Packet { ... }` |
| `gc DomNode` | `new gc DomNode { id: 1, children: Vec.new() }` | `gc DomNode { ... }` |
| `shared Config` | `new shared own cfg` | `shared.new(own cfg)` |
| `shared(mutex) Account` | `new shared(mutex) acct` | `shared.new_mutex(acct)` |
| `shared(rwlock) Table` | `new shared(rwlock) t` | `shared.new_rwlock(t)` |
| `shared(atomic) i64` | `new shared(atomic) i64 { 0 }` | `shared.new_atomic(0)` |
| `handle Session` | `new handle sess` | `handle.alloc(sess)` |
| `arena('a) Node` / `arena Node` | `new arena(a) Node { kind: 1 }` | `a.alloc(Node { ... })`（🔬 候选） |
| `heap i64` | `new heap i64 { 42 }` | 无（现行写不出）；`new heap 42` 不合法，见 [`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md) §4 |
| `heap [3]i64` | `new heap [3]i64 { 1, 2, 3 }` | 无 |
| 已有值搬上堆 | `new heap own p` | 无 |
| 带层级的锁 | `new(level: 3) shared(mutex) acct` | `shared.new_mutex(acct, 3)` |

**三条原则：**

1. **类型头与类型标注同形**：`val c: shared(mutex) Config = new shared(mutex) cfg`。会写类型就会写创建，不需要另记工厂函数名。
2. **类型头里只放类型里出现的东西**（模式 `mutex`、品牌对应的 arena 实例）；**运行期附加参数放 `new(...)` 选项括号**（当前只有 `level`）。
3. **`new` 是唯一的分配动词**：要找代码里所有创建对象的地方，搜 `new ` 即可（`Vec.new()` 这类方法调用后面紧跟 `(`，不会被搜到）。

## 2. 值操作数的传递语义

`new` 后面的值按普通传参规则移交给新对象（core/02 §2.1 三态）：

- **值必须类型可见**（[`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md) §4）：struct 字面量、类型构造 `T { 值 }`、已声明的变量；裸字面量 `new heap 42` 不合法；
- 字面量与临时值（struct 字面量、`[3]i64 { 1, 2, 3 }`、函数返回值）直接移入，编译器可原地构造，不产生拷贝；
- 具名的 `UniqueMove` 绑定必须写 `own`：`new heap own p`，之后 σ(p) = Moved；漏写 `own` 报现有的 `own` 缺失诊断；
- `TrivialCopy` 值按值拷贝：`new shared(atomic) n`、`new shared(atomic) i64 { 0 }`；
- `SharedValue` 值 retain。

## 3. 文法

```ebnf
UnaryExpr   = ( "!" | "-" | "~" | "own" ) , UnaryExpr
            | NewExpr
            | PostfixExpr ;
NewExpr     = "new" , [ "(" , ArgList , ")" ] , NewHead , UnaryExpr ;
NewHead     = "heap"
            | "gc"
            | "shared" , [ "(" , SharedMode , ")" ]
            | "handle"
            | "arena" , "(" , Expr , ")"
            | "stack" ;                       (* 操作数限定为运行期长度数组填充，§4.1 *)
```

- **删除** `AllocLiteral`；`ClosureExpr` 的 `[ "heap" | "gc" ]` 前缀改为经 `NewExpr` 表达（§7 第 1 条）。
- **`new` 为上下文关键字**：仅当其后紧跟 `NewHead` 的首词，或紧跟 `(…)` 且配对括号之后是 `NewHead` 首词时生效；`Vec.new()`、`shared.new` 等方法 / 函数名不受影响（与 `heap` / `weak` / `c` 的上下文化同理，AGENTS.md §4 第 11 条）。两个标识符在其他位置不可能相邻，`new heap` 不会与现有写法冲突。
- **括号归属**：`shared(` 与 `arena(` 后的 `(` 恒为构造器参数；`heap` / `gc` / `handle` 不接受参数，其后的 `(` 属于值，例如 `new heap (a + b)`。
- **优先级**：`NewExpr` 与一元前缀同级（§1.5 第 2 级），操作数是 `UnaryExpr`：`new heap a + b` 解析为 `(new heap a) + b`。
- **不能用 `new` 创建**：`gc(weak) T`、`shared(mode, weak) T`（只经 `.weak()` 降级，命名统一提案 §6.3 规则 2 不变）；`borrow T` / `borrow(mut) T`（只经 `h.get()` / `h.get_mut()` 或运行期借用围栏获得）；`raw T`（只来自 FFI）。对这些构造器写 `new` 报针对性诊断。

## 4. 不收进 `new` 的创建

- **容器与值类型的构造函数**：`Vec.new()`、`Vec.with_capacity(cap)`、`SlotBuf.new(cap)`、`String.from_str(s)`、`BumpArena.new(cap)` 造的是**值**，不是把对象分配进某个域，属于类型自己的构造函数，保持不变。把容器本身装盒写 `new heap Vec.new()`（少见）。
- **栈动态分配**：已纳入，写作 `new stack`，规则见 §4.1。

### 4.1 `new stack`：运行期长度的栈数组（取代 next/07 `stack.alloc<T>(n)`）

```jenny
fn process_request(req: Request) -> Response ! ProcessError {
    var scratch = new stack [req.hint]u8 { fill: 0 }   // 结果类型 []u8，Origin = {LocalFrame}；var 才能 mut 传参写入
    fill_scratch(mut scratch, req.body)?
    return build_response(scratch)
} // 帧出口整块回拨；循环体内分配则每次迭代回拨（next/07 §3/§4 机制不变）
```

1. **唯一合法操作数**：`[n]T { fill: v }`——长度 `n: i64` 为运行期值，填充值 `v` 必写，结果类型 `[]T`（切片视图，不是 `[n]T`）。头部 `stack` 表示分配域；这里产出切片而非引用，是与其他 `NewHead` 唯一的不同。
2. **构造头中的长度可以是运行期表达式**：仅在 `new stack` 操作数中允许（`[req.hint]u8`）；其他位置的 `[N]T` 仍要求编译期常量。本行写明元素类型，满足“声明处类型可见”。
3. **填充标记 `fill:`**：与逐元素列表 `[3]i64 { 1, 2, 3 }` 区分（`n = 1` 时 `{ 0 }` 两义）；`fill:` 只用于数组构造。
4. **元素限定 `TrivialCopy`**：填充按位拷贝；需要析构的元素（如 `String`）不允许。由此关闭 next/07 附录第 3 条后半（元素初始化语义）与第 4 条（`NeedsDrop` 析构织入）。将来有真实需求再单独提案放开。
5. **其他操作数**：
   - 非数组（`new stack Packet {...}`、`new stack i64 { 1 }`）→ **错误** `E0114_NEW_STACK_REQUIRES_ARRAY`，fix_recipe：单对象用 `val` / `var`；
   - 元素非 `TrivialCopy` → **错误** `E0115_NEW_STACK_ELEMENT_NOT_TRIVIAL`；
   - 长度是编译期常量（`new stack [256]u8 { fill: 0 }`）→ **警告** `W0303_NEW_STACK_CONSTANT_LENGTH`，fix_recipe：改写 `var buf: [256]u8 = [256]u8 { fill: 0 }`。语义仍然正确（同为帧寿命），只是 `var` 定长数组更直接，故不报错；
   - 逐元素列表（`new stack [n]u8 { 1, 2 }`）→ 错误，长度运行期才知道，列表无意义（并入 `E0114` 文案）。
6. **不变项**：Origin、逃逸拦截（core/03 既有公理）、save/restore 织入、循环折叠、线程亲和全部沿用 next/07 §3–§6；仍待拍板的是帧容量预算数值（附录第 2 条）、超预算处置（附录第 3 条前半）、跨 `.await` 核验（附录第 5 条）。
7. **定名关闭**：next/07 附录第 1 条（`stack.alloc` 定名与命名空间）随本条关闭；表达式泛型 `<u8>` 不再需要。

## 5. 顺带澄清：容器是值

MVP（core/00 §3.2）的模型是：**`Vec<T>` / `String` 是值**，24B 头部放在持有者所在处（栈、字段），缓冲区由容器自己管理、固定在原生堆。next/01 §4.2 的“容器正交组合矩阵”写成 `heap Vec<...>` / `gc Vec<...>`（给头部再装一层盒子），且 `gc Vec<gc User>` 行说缓冲区在托管堆，与 next/03 §3 复合根机制（原生缓冲区持 `gc` 元素，例 `var v: Vec<gc Node>`）矛盾。本提案落地时把该表改写为：容器是值，元素类型决定 GC 是否追踪，头部位置跟随持有者。

## 6. 影响面

| 对象 | 改动 |
| :--- | :--- |
| next/00 | 附录 A：删 `AllocLiteral`，增 `NewExpr` / `NewHead`；§1.2 上下文关键字段落增 `new`；§1.5 第 2 级说明；闭包产生式 |
| surface/03 | §1 改为“`new` 表达式”，覆盖 MVP 内的 `new heap`；标题去掉“`heap T` 创建”；附录 A 衔接承诺改写 |
| core/01、core/02 | 示例 `heap T{...}` → `new heap T{...}` |
| next/01 | §4.2 容器矩阵按 §5 重写 |
| next/02 | §6 工厂函数全部改为 `new shared(...)`；§6.4 `level` 改为 `new(level: n)` 选项 |
| next/03 | `gc T{...}` → `new gc T{...}` |
| next/04 | §1.3 分配 API 改为 `new arena(a) T{...}`，附录第 4 条随之关闭 |
| next/05 | `handle.alloc(v)` → `new handle v`，并补创建示例与传递语义（当前正文无创建示例） |
| 命名统一提案 | §6.2 / §6.3 加注“已由本提案取代” |
| 编译器 | `closures` 的 `heap` / `gc` 构造前缀 nud 换成 `new` nud；`ast_printer`、`desugar`、`type_terms` 分配位点、`ebnf_sync` 上下文白名单；新增 `new` 对弱引用 / borrow / raw 的针对性诊断 |
| 语料 | seed_10 与编译器测试语料中的分配字面量与工厂调用 |

## 7. 待拍板细节

1. **堆闭包**：`heap fn[own x]() { ... }` 同样是一次分配。建议改为 `new heap fn[own x]() { ... }`，保持“搜 `new ` 找全部分配”成立；代价是闭包多一个词。
2. **arena 头的参数**：`new arena(a) Node{...}` 中 `a` 是 `BumpArena` 实例（值），而类型 `arena('a) Node` 中是品牌（`'a`）。建议接受这一对应：实例 `a` 铸造品牌 `'a`，结果在品牌宿主语境中为 `arena('a) Node`，否则为 16B 胖指针 `arena Node`（next/04 §0.1 第 26 条规则不变）。
3. **选项括号的范围**：目前只放 `level`。建议规定选项一律具名（`new(level: 3)`），未知选项报错，后续新增选项须经提案。
4. **取代的工厂函数是否保留别名**：建议**不保留**（与 `::` 彻底删除的裁定一致），旧写法直接报错并给出 `new` 写法提示。
5. ~~**栈动态分配**~~：已裁定纳入，见 §8 第 4 条与 §4.1。
6. **与路径分隔符迁移的关系**：两者都改 next/00 文法、编译器表达式解析与全部语料。建议**合并为同一迁移切片**——一次基线、一次改写、一次结构差分，避免语料被连续迁移两轮。

## 8. 拍板结论（2026-10-24，用户裁定）

> 用户原话：“我倾向于都装到 new 里去，这样比较有一致性”；对无括号形态与选项括号：“可以，这样看起来干净，跟类型的定义也保持一致了，未来要查代码哪里创建了对象，只要搜 `new ` 就可以了”。

1. **总方向**：所有存储域的对象创建统一为 `new`。
2. **形态**：`new <类型头> <值>`，类型头与类型标注同形，不加括号（不采用 `new(heap) T`、`new(shared(mutex)) T` 的嵌套形态）。
3. **运行期选项**：`level` 等非类型参数放在 `new(...)` 选项括号中，例如 `new(level: 3) shared(mutex) acct`。
4. **栈动态分配**（用户原话：“就用 new stack，只允许创建大小未知的数组，其他类型要么报错要么警告，你决定吧”）：`new stack [n]T { fill: v }` 取代 `stack.alloc<T>(n)`，结果 `[]T`。按建议同时采纳填充标记 `fill:` 与元素限定 `TrivialCopy`；非数组与非 `TrivialCopy` 元素报错，编译期常量长度给警告（§4.1 第 5 条）。
5. **§7 细节按建议采纳**（用户 2026-10-24：先把细节按建议定掉，再做联合评审）：① 堆闭包写 `new heap fn[...]`；② `new arena(a)` 中实例 `a` 对应品牌 `'a`；③ 选项一律具名，未知选项报错，新增选项须经提案；④ 取代的工厂函数不保留别名；⑥ 与路径分隔符统一、声明处类型可见、`drop` 语句合并为同一迁移切片。（第 5 条已由本节第 4 条裁定。）
