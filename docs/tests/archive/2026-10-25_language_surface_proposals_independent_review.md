# 四份语言表面提案独立评审（2026-10-25）

> **评审对象**：[`drop_statement_proposal.md`](../../plan/archive/drop_statement_proposal.md)、[`new_expression_proposal.md`](../../plan/archive/new_expression_proposal.md)、[`declared_type_visibility_proposal.md`](../../plan/archive/declared_type_visibility_proposal.md)、[`dot_path_unification_proposal.md`](../../plan/archive/dot_path_unification_proposal.md)。
>
> **方法**：只读审查四份提案，交叉核对 MVP `core/00–04`、vNext `next/00–07`、现有 parser/desugar 与已登记推演缺口；以可执行反例检查规则组合。未修改提案或现行规范，未运行编译器测试——本次结论是静态规范评审，不是实现验收。
>
> **总评**：四个方向都不必推翻，但**不建议按当前文本进入合并迁移**。需要先关闭 6 组阻塞项，再补齐字面量约束求解、名字解析和迁移边界。尤其不能把“方向已拍板”直接等同于“规则已写全”。

---

## 1. 总结与分提案结论

| 提案 | 独立结论 | 主要原因 |
| :--- | :--- | :--- |
| `drop x` | **方向可行，补规则后实施** | 统一“提前执行出口动作”与现有 σ/RAII 模型契合；但 `drop self` 可递归、Handle pointee 析构缺失、异步析构未分流 |
| `new <类型头> <值>` | **方向可行，需重建操作数与结果类型规则** | 创建语法可统一；但操作数白名单互相冲突、`new stack` 有视图溯源风险、`shared` 解壳与 arena 求值规则未闭合 |
| 声明处类型可见 | **保留目标，重写为完整定型算法后再实施** | “声明处可见”有助于 AI 可读性；但当前白名单不是自洽判定函数，九条上下文规则也不足以唯一确定字面量类型 |
| `.` 统一路径 | **方向可行，保留表达力后实施** | 消除源码分隔符分裂是合理简化；但新 `TypePath` 丢失泛型基类型投影，resolver、ABI 名称和 desugar 边界尚未写全 |

**建议的总闸口**：先修订提案并做一小组联合正反例，再执行一次合并迁移；不要先改语料再补语义。

---

## 2. 阻塞实施的问题

### 🔴 B1. `new` 的操作数“类型可见”规则在四组正例上互相否定

**证据**：

- 声明提案只允许 struct/变体记录字面量、类型构造和特定 `new` 免标注，并明确排除变量引用、静态函数调用、普通函数调用和运算表达式：[`declared_type_visibility_proposal.md:24-34`](../../plan/archive/declared_type_visibility_proposal.md)。
- 同一提案又接受 `new heap own p` / `new shared(mutex) acct`，理由是变量在**先前声明处**有类型：[`declared_type_visibility_proposal.md:83-91`](../../plan/archive/declared_type_visibility_proposal.md)。
- `new` 提案同时把函数返回值列为可直接移入的临时值，把 `new heap Vec.new()` 写成合法示例，并用 `new heap (a + b)` 解释括号归属：[`new_expression_proposal.md:40-46,65,69-72`](../../plan/archive/new_expression_proposal.md)。

因此下列写法无法由同一套规则一致判定：

```jenny
val q = new heap own p
val v = new heap Vec.new()
val n = new heap make_packet()
val x = new heap (a + b)
```

前两行违反“操作数必须自带类型名”，后两行同时违反该白名单；而 `val q` 也不满足“结果类型在声明这一行看得见”——本行只能看见 `heap`，看不见 `Packet`。

**建议修法**：把规则改成“**创建结果类型必须在本行可见**”，不要再给操作数另设一套冲突白名单：

1. 无标注时，只接受结果类型完整可见的名义构造，如 `new heap Packet {...}`、`new heap [3]i64 {...}` 和 `new stack [n]u8 {...}`；
2. 其他操作数允许用声明标注提供期望点类型，例如 `val q: heap Packet = new heap own p`、`val v: heap Vec<i64> = new heap Vec.new()`；
3. `E0111` 仍可作声明形态的语法检查；操作数是否匹配期望类型交给语义检查，不宣称整个类型检查都能纯语法完成。

---

### 🔴 B2. `new stack` 固定 `Origin = {LocalFrame}`，遗漏 `fill` 的视图源，可能打开 UAF 通道

**证据**：

- `new stack` 允许一切 `TrivialCopy` 元素，并把结果 Origin 固定为 `{LocalFrame}`：[`new_expression_proposal.md:74-93`](../../plan/archive/new_expression_proposal.md)。
- `str` / `[]T` 是视图；视图元素容器必须传播元素 Origin 并集：[`core/03_views_and_origin.md:15-35`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)。
- 当前特征分类尚未明确“视图不属于 `TrivialCopy`”，该缺口已在 [`02_concurrency_dry_run.md:153-159`](../../design/specs/tests/02_concurrency_dry_run.md) 登记，不能默认它已经被修复。

若实现把 `str` 当作纯位模式 `TrivialCopy`，则下例中 `xs` 不再溯源到 `s`，`drop s` 不会被视图冻结拦截：

```jenny
val s: String = String.from_str(long_input)
val xs = new stack [n]str { fill: s.as_str() }
drop s
print(xs[0])
```

**建议修法**：首版最小规则采用 `TrivialCopy(T) && !IsView(T)`，显式禁止视图及含视图元素的聚合；若希望支持 `[]str`，则结果必须满足 `Origin(result) = {LocalFrame} ∪ Origin(fill)`，并递归覆盖嵌套视图，不能只写 `{LocalFrame}`。两种方案择一写死，并加 `drop s` / `own s` 对抗例。

---

### 🔴 B3. `drop self` 在析构钩子内无条件递归，且所给 EBNF 实际不接受 `self`

**证据**：

- 提案允许 `self` 作为操作数，只要位于 `own self` 方法内：[`drop_statement_proposal.md:35-46`](../../plan/archive/drop_statement_proposal.md)。
- `pub fn drop(own self)` 本身正是 `own self` 方法；`drop self` 又会调用用户钩子，形成无限递归。
- `DropStmt = "drop", Ident` 没有包含 `self`；现行文法把 `self` 与 `Ident` 分开：[`next/00:462-463,562`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)。

```jenny
impl Packet {
    pub fn drop(own self) -> void {
        drop self       // drop self → Packet.drop(self) → …
    }
}
```

**建议修法**：在 `pub fn drop(own self)` 体内禁止 `drop self`，给专门诊断；其他 `own self` 方法可继续允许，调用后 `self = Moved`。若保留该能力，文法改为 `DropStmt = "drop", (Ident | "self")`。

---

### 🔴 B4. `new handle` 与 `invalidate` 没有规定池中值的精确一次析构

**证据**：

- `new` 允许 `UniqueMove` 经 `own` 进入新对象：[`new_expression_proposal.md:38-46`](../../plan/archive/new_expression_proposal.md)。
- `invalidate` 只规定 gen++、槽位入 freelist、物理内存延迟回收：[`drop_statement_proposal.md:62-67`](../../plan/archive/drop_statement_proposal.md)；next/05 同样没有 pointee 析构协议，池销毁协议仍待拍板：[`next/05:108-128,360`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)。

```jenny
val p = new heap Packet { id: 1, ttl: 64 }
val h: handle heap Packet = new handle own p
h.invalidate()
```

若槽位直接复用，`heap Packet` 永不释放；若只在池销毁时按位清内存，也同样泄漏。`handle gc U` 还涉及堆内边移除和 GC 写屏障，不能只翻 gen。

**建议修法**：把池定义为 `T` 的拥有者，并写清：

1. 空值/gen/锁校验通过后进入 `Invalidating`，阻止重入 `get`；
2. 对旧 `T` 执行完整合成析构及相应 GC 边移除；
3. 清空槽位后才进入 freelist；
4. 池销毁时只析构仍 occupied 的值，freelist 槽不得再次析构。

这是 next/05 已有缺口，但两提案把创建与最终释放 API 同批定型，必须在同批关闭，不能再留成无名前提。

---

### 🔴 B5. 点分 `TypePath` 丢失 `Foo<T>.Output` 的现有表达力

**证据**：提案把类型路径改为 `Ident {"." Ident} ["<" TypeArgList ">"]`，泛型实参只能出现在整条路径末尾：[`dot_path_unification_proposal.md:64-75`](../../plan/archive/dot_path_unification_proposal.md)。于是以下类型不可表示：

```jenny
fn consume(x: Foo<i64>.Output) -> void {}
fn consume2(x: std.codec.Foo<i64>.Output) -> void {}
```

现行文法以 `TypePath` 末尾泛型加 `BaseType` 的投影后缀表达它：[`next/00:484,494`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)；关联类型投影是 next/01 的正式能力，不是偶然语法副产品：[`next/01:15-18`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)。

**建议修法**：保留“泛型基类型 + 投影”结构，或允许每个类型路径段携带自己的泛型实参；必须加入 `Foo<T>.Output` 与 `m.Foo<T>.Output` 往返测试，不能只测 `T.Output`。

---

### 🔴 B6. 通用 `drop x` 覆盖 `FiberScope`，但同步语句无法表达可挂起析构

**证据**：

- `drop x` 对所有拥有的 `NeedsDrop` 栈值可用，并立即令 `σ(x) = Moved`：[`drop_statement_proposal.md:12,22-31,40-41`](../../plan/archive/drop_statement_proposal.md)。
- `FiberScope` 的出口汇合必须等 `active_count == 0`，且取消/汇合是可挂起的多步过程，父帧局部在汇合前不得析构：[`next/02:61-70,160-185`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。

普通 `drop scope` 只有三种可能，均与现行规则不符：隐式挂起破坏显式 `.await`，隐式阻塞破坏并发模型，立即置 Moved 并继续则可能提前释放父帧借用源。

**建议修法**：把“同步 RAII 出口动作”与“异步汇合出口动作”分流。首版明确拒绝带异步析构协议的类型；若未来需要提前汇合，再独立设计显式可等待形式及其中间所有权状态，不把它塞进普通 `DropStmt`。

---

## 3. 重要语义缺口

### 🟠 M1. `new` 缺少一般结果类型规则，旧 `shared.new(own heap T)` 无法机械迁移

提案反复使用“类型头与类型标注同形”，但没有正式写出 `new C v` 的结果类型函数：[`new_expression_proposal.md:9-36`](../../plan/archive/new_expression_proposal.md)。现行只读共享示例消费的是 `heap AppConfig`：[`next/02:240-250`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。

若 `raw: heap AppConfig`，一般规则会得到 `shared heap AppConfig`；旧工厂却返回 `shared AppConfig`。消费式解壳目前只定义在 `own self` 接收者上：[`core/02:74-87`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)，不能自动套到 `new`。

**要求**：逐 `NewHead` 写明结果类型、允许的输入类型和是否解壳；尤其裁定 `new shared own raw` 是保留“消费 `heap T`、释放旧壳、构造 `shared T`”的特殊规则，还是改为直接传值。`new heap own p` 在 `p: heap T` 时是否产生 `heap heap T` 也应有明确规则。

### 🟠 M2. `arena(Expr)` 的求值、借用、临时所有者和品牌来源未定义

文法接受任意 `Expr`：[`new_expression_proposal.md:50-60`](../../plan/archive/new_expression_proposal.md)。因此 `new arena(BumpArena.new(4096)) Node {...}` 在语法上合法，但临时 arena 按通常语句末析构后，返回的引用只剩可预期 panic。

同时，“实例 `a` 铸造品牌”与现行“`BumpArena` 创建求值铸造品牌、签名品牌按调用实例化”不是同一规则：[`next/04:64-69`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)。`if c { a } else { b }`、函数返回 arena、同一实例重复分配时，结果品牌均无判定办法。

**建议**：首版把 arena 参数限制为命名绑定，规定只读位置、按分配所需 `mut` 借用一次、品牌来自该实例而非本次 `new`；明确 branded → unbranded 的展宽是类型转换规则，不是由目标存储语境临时猜测结果类型。若保留任意表达式，必须补齐单次求值、求值次序、临时寿命和 CFG 品牌汇合。

### 🟠 M3. 合并后的构造文法仍不能解析提案正例

`NewExpr` 操作数是 `UnaryExpr`，但 `[3]i64 { 1, 2, 3 }` 和 `[req.hint]u8 { fill: 0 }` 不是现行任何表达式产生式：[`next/00:547-571`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)。声明提案虽承认需要数组构造头和位置式初始化项，却没有给出产生式：[`declared_type_visibility_proposal.md:67-81`](../../plan/archive/declared_type_visibility_proposal.md)。

**要求**：在迁移前给出合并后的完整 EBNF，至少覆盖：

- 类型路径、标量、定长数组三种构造头；
- 仅 `new stack` 允许的动态长度构造头；
- 字段项、位置项、`fill:` 项的互斥与个数检查；
- 条件位置的大括号抑制；
- 拟议 `new heap fn[...]` 是否真能经 `UnaryExpr` 到达 `ClosureExpr`。

### 🟠 M4. 一元负号会误拒所有有符号最小值

`-` 是独立一元表达式，`IntLit` 不含符号：[`next/00:547,600`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)。若先检查正文字面量，再处理负号，`val x: i8 = -128` 会因 `128` 超出 i8 而被拒；i64 最小值同理。

**要求**：在任意精度数学整数域中组合直接作用于整数字面量的一元负号，再检查最终值。实现约束需覆盖 `i64` 最小值和 `u64` 最大值，不能依赖 JavaScript `number` 的 53 位安全整数。

### 🟠 M5. 字面量上下文清单遗漏区间、数组、元组与填充值

新增 `for i: i64 in 0..10` 并未配套“区间端点从循环变量/另一端定型”的规则，因此两个端点仍可能报 `E0112`：[`declared_type_visibility_proposal.md:36-65`](../../plan/archive/declared_type_visibility_proposal.md)。

同样缺少：

```jenny
val a: [3]i64 = [1, 2, 3]
val p: (i32, i64) = (1, 2)
```

此外，`[3]i64 { 1, 2, 3 }` 的元素应定型为 `i64`，不是提案 §3 所写的“花括号里的值定型为 `T`”；`fill: v` 也应取元素类型，并检查列表元素数与声明长度一致。

### 🟠 M6. 分支合流、泛型实参与隐式拓宽缺少顺序无关的约束规则

“取其他分支的类型”没有覆盖全未知分支、`never` 发散分支或多个已定型分支不同的情况。`max(3, i64 { 5 })` 还应与提案给出的反向锚点示例等价，不能依赖从左到右处理顺序。

现行同符号无损拓宽自动完成：[`core/01:23-26`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)。因此必须裁定：

```jenny
val small: i8 = 1
val total: i16 = small + 200   // 200 先锁成 i8 而报错，还是共同参与 i16 定型？
val wide = i64 { small }        // “必须已是 i64”是否禁止既有自动拓宽？
```

**要求**：明确期望类型向下传播、操作数联合定型、`never` 底类型和拓宽的优先级；约束求解结果不得随分支/实参排列改变。浮点的有限值边界、正常舍入和下溢也不能直接照搬整数“超范围”一句话。

### 🟠 M7. `new` 的三类操作数不是现行类型特征的完备分划

提案只处理 `UniqueMove`、`TrivialCopy`、`SharedValue`：[`new_expression_proposal.md:38-46`](../../plan/archive/new_expression_proposal.md)。现行还允许“有自定义 `drop`，但不含唯一资源”的 `NeedsDrop` 类型：[`core/02:13-24`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)。

若这种值被按位复制，原值和新值会各跑一次钩子；若被隐式移动，又绕过 `own`。这是现行特征体系的既有缺口，但 `new` 不能把三类写成穷尽规则。首版应明确这类操作数也必须 `own`，或先修复通用移动分类。

### 🟠 M8. 点路径的遮蔽与后续段解析仍不闭合

需要补三组规则：

1. **嵌套作用域**：若外层导入 `http`、内层再声明局部 `http`，前后两个 `http.get` 是否会从模块调用变成值方法调用？若是，就不能再声称消除了“含义随局部变量出现而改变”；若禁止，则“同一作用域”禁令实际跨层，迁移代价不同。
2. **绑定类别全集**：`for`、模式、`catch` 绑定未列入“值绑定”，无法判断它们是值优先还是报 `E0110`。
3. **后续段**：模块中子模块、类型、函数同名时，`a.b.C` 的 `b` 如何消歧？首段规则无法回答。类型位置是否跳过值命名空间也需写死。

证据位置：[`dot_path_unification_proposal.md:54-64,92-99`](../../plan/archive/dot_path_unification_proposal.md)。

### 🟠 M9. 源码分隔符迁移不能直接改写 canonical ABI 名称

错误码哈希输入目前固定为 `"pkg::mod::ErrorName"`：[`core/04:46-50`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)。若机械替换为点号，所有具名错误的运行期码都会改变，破坏跨产物识别；结构 AST 差分发现不了这种 ABI 变化。

**要求**：明确 `.` 只是源码表面分隔符；canonical ABI 字符串是否继续固定使用 `::`。哈希输入、错误注册表、符号表、Rust/历史证据必须单列迁移类别，不能随源码一起替换。

### 🟠 M10. 删除 `PathExpr` 后，名字解析必须发生在 desugar 之前并写入 resolved AST

当前旧 `NetError::Refused` 经 `PathExpr` 去糖为 `opaque`，`FieldExpr` 则去糖为对值根的字段访问：[`compiler/src/hir/desugar.ts:103-131`](../../../compiler/src/hir/desugar.ts)。新写法若只把 `NetError.Refused` 当普通字段链，所有权检查会寻找不存在的局部值 `NetError`。

提案 consumers 只列 parser/sema/printer 等，未覆盖这一语义分界：[`dot_path_unification_proposal.md:66-80`](../../plan/archive/dot_path_unification_proposal.md)。实施时需让 resolver 在 desugar 前把模块成员、变体、静态成员与真实字段访问区分开，不能只“先解析成 FieldExpr 再照常去糖”。

### 🟠 M11. 枚举三种构造形态的“自带类型名”待遇不一致

记录变体免标注，位置变体因形似调用而需标注，单元变体仍待拍板：[`declared_type_visibility_proposal.md:24-30,118-124`](../../plan/archive/declared_type_visibility_proposal.md)。但三者的结果类型都在本行可见：

```jenny
val a = NetEvent.Message { sender: s, payload: own b }
val b = NetEvent.Ping(1)
val c = NetEvent.Connected
```

建议统一把变体构造路径列为名义构造，并让位置载荷从变体声明获得字面量上下文；否则规则仅因变体表面形态不同而变化。

### 🟠 M12. 跨提案旗舰示例在合并后会立即变成非法代码

点路径提案的 `val resp = http.get(url)?` 与 `val buf = Vec.new()`：[`dot_path_unification_proposal.md:31-35`](../../plan/archive/dot_path_unification_proposal.md)，正好被声明提案列为必须补标注的函数/静态函数调用。后者还与声明提案自己的 `val v: Vec<i64> = Vec.new()` 示例直接冲突。

既然四者计划同批迁移，所有提案示例必须按合并后的规则复审，而不是分别自洽。

---

## 4. 次级但需要同批登记的问题

### 🟡 N1. `fill` 与长度的求值次数和次序未写

`new stack [n]T { fill: v }` 应明确：`n` 只求值一次、`v` 只求值一次再按位复制，还是先求值 `v` 再验证 `n`。否则带副作用表达式会产生不同可观测行为。数组填充规则可引用一条统一求值顺序，不必另建机制。

### 🟡 N2. “搜 `new ` 找全部分配”不是可验收性质

`Vec.with_capacity`、`SlotBuf.new`、长 `String.from_str`、`BumpArena.new` 都可能实际分配内存；字符串运算也会分配。提案只能承诺“统一显式存储域对象创建”，不能承诺“唯一分配动词”或“找全部分配”。对应措辞见 [`new_expression_proposal.md:32-36,118`](../../plan/archive/new_expression_proposal.md) 与 [`drop_statement_proposal.md:47`](../../plan/archive/drop_statement_proposal.md)。

### 🟡 N3. `String` 的 `drop` 表应按三态展开

只有 RC 堆母串态需要递减计数；字面量态与 SSO 态为空操作。当前“引用计数减 1”的总括：[`drop_statement_proposal.md:26`](../../plan/archive/drop_statement_proposal.md)，应核对 [`core/01:64-74`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 后改写。

### 🟡 N4. `E0117` 的统一 fix_recipe 可能生成另一个非法程序

字段、默认只读形参和 `mut` 形参上的 `x.drop()`，不能一律建议改成 `drop x`；它们会分别触发 `E0214` 或所有权错误。fix_recipe 应只在新语句前提满足时提供，否则引导释放整个拥有者或调整参数模式。

普通对象经 `rcheck` 借出时的 `drop x`，也必须加入 next/05 已登记的“词法可判冲突编译报错、动态别名冲突运行期 trap”规则，不能只做 σ 迁移。

### 🟡 N5. 诊断承诺需按实施阶段拆分

声明提案一方面要求 fix_recipe 给出“编译器推得的类型”，另一方面说现有编译器可纯语法实现、完整定型要等 C3 后：[`declared_type_visibility_proposal.md:30-34,63-65`](../../plan/archive/declared_type_visibility_proposal.md)。首版只能承诺缺标注诊断；类型化建议应列为类型检查器就绪后的交付。`static` 被纳入声明规则，也需补其现行 EBNF 归属，不能隐含在 `val/var` 改写中。

### 🟡 N6. 影响面清单有明确遗漏

- `new`：还应列 core/00 全域创建表、core/03 栈分配衔接、next/07 全卷、next/00 正文示例、next/02 堆闭包与堆字面量；arena 容器还需关联 next/04 §8.2 与附录第 20 条，不能在缓冲区归属未定时默认 `new arena(a) Vec.new()` 已闭合。
- `drop`：`release → invalidate` 还需覆盖 core/00 §6 正文、诊断文案和 Handle/GC 内容移除协议。
- 点路径：seed_10 的“23 个文件”包含不应迁移的 Rust 对照文件；迁移清单应按 Jenny 源码、EBNF、散文、ABI 字符串、历史证据分类计数。

---

## 5. 已核验成立的规则

以下方向与现行模型相容，建议在修订时保留：

1. **`drop x` 复用出口析构与 σ 状态机**：唯一值完整合成析构、`heap T` 追加释放堆壳、guard 提前解锁、`shared` 强弱计数分流均与现有 RAII 模型一致。
2. **禁止直接调用用户析构钩子**：避免只跑钩子体而漏掉剩余字段，也避免绕过 σ 导致二次析构。
3. **字段和数组元素不允许单独 `drop`**：与 core/02 §3.3 的结构性活位置禁令一致。
4. **`new` 排除 weak/borrow/raw 直接构造**：符合弱引用只能降级、guard 只能借入、raw 只能来自 FFI 的既有边界。
5. **`new stack` 采用必填 `fill` 并排除 `NeedsDrop`**：确实关闭了 next/07 的元素初始化与逐元素析构两项复杂度；只需再处理视图与求值规则。
6. **`.` 作为源码统一分隔符**：可以消除变体与静态成员的历史不对称，无需恢复 `::`；需要修的是泛型投影与 resolver，不是总方向。
7. **声明处优先显式类型**：与“隐式可以，规则必须写全”并不冲突；关键是把可见性规则和真正的类型推导分层，而不是把语法可见误称为完整类型检查。

---

## 6. 建议的修复与实施顺序

### 第一步：只修提案，不动规范与语料

1. 统一“结果类型本行可见”规则，删除冲突的 `new` 操作数白名单；补 `new` 结果类型矩阵与 shared 解壳裁定。
2. 关闭 `new stack` 视图 Origin、负数字面量、传播/合流/拓宽规则。
3. 禁止析构钩子内 `drop self`，补 Handle pointee 析构协议，并将异步析构类型排除出普通 `drop`。
4. 恢复 `Foo<T>.Output` 文法，补齐 resolver 全绑定类别、嵌套作用域和后续段规则。
5. 明确 canonical ABI 名称与 resolved AST/desugar 边界。

### 第二步：做联合正反例清单

至少覆盖：

- `new heap own p`、`new heap Vec.new()`、`new shared own raw`；
- `new stack [n]str { fill: s.as_str() }` 的拒绝或 Origin 并集；
- `drop` 钩子内 `drop self`、普通 `own self` 方法内 `drop self`；
- `new handle own p` 后 `invalidate`、槽位复用与池销毁的精确一次析构；
- `FiberScope` 普通 `drop` 的针对性拒绝；
- `i8 = -128`、`i64` 最小值、`u64` 最大值；
- `for i: i64 in 0..10`、数组/元组递归定型、全未知分支与 `never` 分支；
- `Foo<T>.Output`、嵌套值遮蔽、模式绑定、真实字段链与错误变体的 desugar 差分。

### 第三步：一次合并迁移

先冻结拼写无关基线，再统一修改 EBNF、规范、编译器、测试和 seed_10；额外做 ABI 字符串与 resolved AST 差分。完成前不进入 C3/C4，也不把中间态当作新现行规范。

---

## 7. 最终意见

**评审结论：有条件退回修订，不通过当前实施闸口。**

这不是要求回到“先验形式化一切”。需要补的主要是少数会改变程序含义的判定规则：创建结果是什么、视图源来自哪里、池中值何时析构、异步值如何提前死亡、点分路径如何解析、字面量如何唯一定型。把这些写成可执行规则和小型正反例即可，不需要引入新的形式化体系。
