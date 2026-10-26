# 四份语言表面提案修订计划（两轮评审合并处置）

> **状态**：**第三轮修订完成，待用户针对 v3 改动点复核**（2026-10-25）。D1–D11、异步析构完全禁止、构造器组合矩阵、E1（实例化后重检）、E1′ 与 E2–E4 均已拍板；四份提案已出 v3 修订稿（见 §8.5）。
> **输入**：
> - 第一轮（主线自评）：[`../tests/2026-10-24_creation_release_joint_review.md`](../../tests/archive/2026-10-24_creation_release_joint_review.md)，🔴 2 / 🟠 7 / 🟡 9；
> - 第二轮（用户独立评审）：[`../tests/2026-10-25_language_surface_proposals_independent_review.md`](../../tests/archive/2026-10-25_language_surface_proposals_independent_review.md)，🔴 B1–B6 / 🟠 M1–M12 / 🟡 N1–N6，结论“有条件退回修订”。
> **对象**：[`dot_path_unification_proposal.md`](./dot_path_unification_proposal.md)、[`new_expression_proposal.md`](./new_expression_proposal.md)、[`declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md)、[`drop_statement_proposal.md`](./drop_statement_proposal.md)。
> **原则**：方向不推翻（两轮一致）；补的是改变程序含义的判定规则，写成可执行规则与小型正反例，不引入新的形式化体系（第二轮 §7）。

---

## 1. 两轮发现对照

| 主题 | 第一轮 | 第二轮 | 处置 |
| :--- | :--- | :--- | :--- |
| `new` 操作数可见性与声明可见性冲突 | 🟠-1 | 🔴 B1 | §2-1 |
| `new stack` 视图元素 Origin | — | 🔴 B2 | §3-D1 |
| 钩子内 `drop self` 递归 / 文法不含 `self` | 🔴-2、🟡-2 | 🔴 B3 | §2-2 |
| 池中值的精确一次析构 | — | 🔴 B4 | §2-3 |
| `Foo<T>.Output` 表达力丢失 | — | 🔴 B5 | §3-D2 |
| 可挂起析构（`FiberScope`）与 `drop` | — | 🔴 B6 | §2-4 |
| 数组构造头文法缺口、`[v; N]` 重叠 | 🔴-1 | 🟠 M3 | §2-5、§3-D3 |
| `new` 结果类型函数与 `shared` 解壳 | — | 🟠 M1 | §3-D4 |
| arena 参数的求值 / 借用 / 品牌 | 🟠-3 | 🟠 M2 | §3-D5 |
| 负数字面量误拒最小值 | — | 🟠 M4 | §2-6 |
| 区间 / 数组 / 元组 / 填充的字面量上下文 | 🟡-8 | 🟠 M5 | §2-7 |
| 合流、泛型实参、拓宽的约束规则 | — | 🟠 M6 | §3-D6 |
| `new` 操作数特征分划不完备；示例漏 `own` | 🟠-4 | 🟠 M7 | §2-8 |
| 点路径遮蔽跨层 / 绑定全集 / 后续段 | — | 🟠 M8 | §3-D7 |
| canonical ABI 名称 `pkg::mod::E` | — | 🟠 M9 | §3-D8 |
| resolver 在 desugar 之前 | — | 🟠 M10 | §2-9 |
| 变体三种构造形态待遇不一 | 🟠-2 | 🟠 M11 | §2-10 |
| 跨提案示例在合并规则下非法 | — | 🟠 M12 | §2-11 |
| `shared` / `handle` 命名空间去留 | 🟠-5 | — | §3-D9 |
| 码号落错码族、缺注册表、缺码 | 🟠-6 | — | §3-D10 |
| L0 推演义务与 MVP 门禁 | 🟠-7 | — | §2-12 |
| `::` / `drop(x)` 针对性诊断复议 | 🟡-9 | — | §3-D11 |
| 花括号抑制、`new(...)` 前瞻、`W0303` 改法、弱引用不对称说明 | 🟡-1、5、4、7 | — | §2-13 |
| 求值次序、`String` 三态、`E0117` 改法、诊断分阶段、影响面遗漏、措辞过宽 | 🟡-3 | 🟡 N1–N6 | §2-14 |
| 新差分基线 | 🟡-6 | 第三步 | §5 |

## 2. 直接修订项（两轮一致或评审已给出唯一修法，不需另行裁定）

1. **统一为“结果类型本行可见”**（B1）：删除 `new` 操作数的独立白名单。无标注时只接受结果类型完整可见的名义构造（`new heap Packet {...}`、`new heap [3]i64 {...}`、`new stack [n]u8 {...}`、变体构造）；其他操作数（变量、函数返回、`Vec.new()`、运算）由声明标注提供期望类型：`val q: heap Packet = new heap own p`。`E0111` 只做声明形态检查，操作数与期望类型是否匹配交给语义检查。
2. **`drop self`**（B3）：析构钩子体内禁止 `drop self`（专门诊断）；其他 `own self` 方法允许，之后 `self` 为 Moved。文法 `DropStmt = "drop" , PostfixExpr`，语义阶段只接受局部绑定名与 `self`，字段报 `E0214`（兼顾第一轮 🟡-2）。
3. **池中值精确一次析构**（B4）：池是 `T` 的拥有者。`invalidate`：校验通过 → `Invalidating`（阻止重入 `get`）→ 对旧 `T` 完整合成析构（`gc U` 载荷做堆内边移除与写屏障）→ 清槽 → 入 freelist；池销毁只析构仍 occupied 的槽。写入 next/05 §2.2，关闭“release 只翻 gen”的缺口；物理内存延迟回收（A-1）不变。
4. **同步析构公理**（B6，用户 2026-10-25 升级）：语言中不存在异步析构——析构钩子不得 `async` / 含 `.await`；`FiberScope` 改为作用域函数形态 `fiber.scope(fn(mut s: FiberScope) -> void { … }).await?`，不可持有；next/02 附录 B-2 缩小为取消路径上的子任务等待。
5. **合并构造文法**（M3 / 🔴-1）：迁移前在提案中给出完整 EBNF——构造头（类型路径 / 标量 / 定长数组，`[ Expr ]` 后紧跟类型起始 Token 时按数组类型头重解释）、仅 `new stack` 允许的动态长度头、字段项 / 位置项 / `fill:` 项互斥与个数检查、条件位置抑制、`new heap fn[...]` 经 `UnaryExpr` 到达 `ClosureExpr` 的路径。
6. **负数字面量**（M4）：一元负号直接作用于整数字面量时，在任意精度整数域组合后再做范围检查；覆盖 `i8 = -128`、`i64` 最小值、`u64` 最大值；实现不得依赖 JS `number`（用 `bigint`）。
7. **字面量上下文补全**（M5）：区间端点从循环变量标注或另一端定型；数组字面量 / 元组按期望类型逐元素递归定型；`[3]i64 { 1, 2, 3 }` 的元素定型为 `i64`（非 `T`），列表元素数须等于长度；`fill: v` 取元素类型。`for` 标注按逐变量形态 `for own k: K, own v: V in own m`（第一轮 🟡-8）。
8. **`new` 操作数特征**（M7 / 🟠-4）：自定义 `drop` 的非唯一 `NeedsDrop` 类型也必须 `own`；规则改写为“`TrivialCopy` 按位复制，其余一律须 `own` 或为临时值”。示例统一补 `own`。
9. **resolver 先于 desugar**（M10）：名字解析在 desugar 之前完成并写入 resolved AST，区分模块成员 / 变体 / 静态成员 / 真实字段；列入编译器影响面。
10. **变体构造一律算名义构造**（M11 / 🟠-2）：记录、位置、单元三种变体构造都算结果类型可见；判据是“解析为变体”，不是“首段是类型名”（排除关联常量 `Limits.MAX`）；位置载荷从变体声明取字面量上下文。“纯语法判定”改为“语法 + 名字解析，不需类型推导”。
11. **跨提案示例复审**（M12）：四份提案全部示例按合并后规则重写（如 `val resp: Response = http.get(url)?`、`val buf: Vec<u8> = Vec.new()`）。
12. **L0 义务与门禁**（🟠-7）：迁移计划单列 L0 纸面推演（`drop` 与出口动作同一性、钩子递归、φ-Join 下的 `drop`、池析构协议）与门禁映射（MVP 只放行 `new heap` 与 `drop`；`new gc/shared/handle/arena/stack` 走 `E0109`）。
13. **第一轮 🟡**：附录 B.2 第 7 条列明四种花括号形态同样在条件位置抑制；`new (` 前瞻至配对 `)` 后一个 Token、不跨语句终结；`W0303` 改法写 `var buf = [256]u8 { fill: 0 }`；写明 `shared(mode, weak)` 可 `drop`（`SharedValue`）而 `gc(weak)` 报 `E0116`（`TrivialCopy`）的理由。
14. **第二轮 🟡**：`new stack` 中 `n`、`v` 各求值一次，先 `n` 后 `v`，再检查 `n >= 0`（N1）；措辞改为“统一显式存储域对象创建”，不承诺“找全部分配”（N2 / 🟡-3）；`String` 的 `drop` 按三态展开，仅 RC 母串态减计数（N3）；`E0117` 仅在 `drop x` 前提满足时给改写建议，`rcheck` 借出中的 `drop` 纳入 next/05 冲突规则（N4）；诊断承诺分阶段，首版只承诺缺标注，类型化建议待类型检查器，`static` 补 EBNF 归属（N5）；影响面补列 core/00、core/03、next/07、next/00 正文、next/02、next/04 §8.2 与附录第 20 条、core/00 §6，seed_10 迁移计数排除 Rust 对照文件并按源码 / EBNF / 散文 / ABI / 史证分类（N6）。

15. **构造器组合矩阵**（用户 2026-10-25）：引用构造器的直接内层只能是值类型、`dyn P` / `fn`（仅 `heap` / `gc`），不得是另一引用构造器（`NESTED_REF_CTOR`）；只查源码写出的类型（别名展开后），泛型实例化不报；矩阵落 next/00 §1.7、core/01 §6（`heap` 行）、core/00 §4.1 补列；取代命名统一提案 §5.2 “必须支持 `handle gc T`”。

`drop` 提案 §2 的两条补充规则（操作数限局部绑定名；只能 `drop` 拥有且 `Alive` 的绑定）经第二轮 §5 第 3 条核验成立，视为确认。

## 3. 待用户裁定项

| # | 问题 | 选项 | 建议 |
| :---: | :--- | :--- | :--- |
| D1 | `new stack` 元素含视图（B2） | (a) 首版限定 `TrivialCopy && !IsView`，禁止视图及含视图的聚合；(b) 允许，结果 `Origin = {LocalFrame} ∪ Origin(fill)` 递归传播 | **(a)**：scratch 缓冲用不到视图元素；视图是否 `TrivialCopy` 本身是已登记缺口（next/tests/02），不在此处叠加依赖 |
| D2 | 恢复 `Foo<T>.Output`（B5） | (a) 每个路径段可带泛型实参：`Seg [<…>] {"." Seg [<…>]}`；(b) 保留“泛型基类型 + 单段投影”结构 | **(a)**：一条规则覆盖 `Foo<T>.Output`、`m.Foo<T>.Output` 与多级投影，语义阶段按段解析；仅限类型位置，表达式泛型调用仍归附录 B.2 第 6 条 |
| D3 | 重复初始化 `[v; N]`（🔴-1） | (a) 删除，只保留 `[N]T { fill: v }`；(b) 两者并存 | **(a)**：同一件事一种写法，且 `fill:` 形态类型可见 |
| D4 | `new` 结果类型与解壳（M1） | (a) **消费式解壳**：`own` 一个 `heap T` 给非 `heap` 头时，内容移入新对象、旧壳释放，结果为 `<头> T`；`new heap own p`（`p: heap T`）报错（无意义的二次装盒）；(b) 不解壳，结果为 `<头> heap T` | **(a)**：与 core/02 `own self` 消费式解壳同义；保持旧 `shared.new(own raw)` 的语义可机械迁移；另写逐 `NewHead` 结果类型矩阵 |
| D5 | arena 参数（M2 / 🟠-3） | (a) 只接受命名绑定，显式写 `new arena(mut a)`，`mut` 借用一次，品牌来自该实例；(b) 只接受命名绑定，`mut` 隐式 | **(a)**：调用点三态要求显式 `mut`，不为头部开例外；branded → unbranded 展宽按类型转换规则处理，不由存储语境猜测 |
| D6 | 字面量约束、合流与拓宽（M6） | 建议规则：期望类型向下传播；同一运算的操作数联合定型，已定型操作数按现行同符号无损拓宽提升到期望类型（`val total: i16 = small + 200` 合法）；分支合流取各已定型分支的最小公共拓宽类型，`never` 分支不参与，全未知报 `E0112`；类型构造 `i64 { small }` 允许无损拓宽、不允许窄化；结果与分支 / 实参顺序无关；浮点另写有限值、舍入与下溢规则 | **采纳建议规则** |
| D7 | 点路径解析闭合（M8） | (a) 遮蔽禁令**跨嵌套作用域**：任何值绑定（含 `for`、模式、`catch` 绑定）不得与可见的模块 / 类型同名，`a.b` 的含义永不随局部绑定改变；同一模块内子模块、类型、函数不得同名（声明处报错），后续段因此唯一；类型位置跳过值命名空间；(b) 只禁同一作用域 | **(a)**：只有跨层禁止才兑现“含义不随局部变量改变”；迁移代价按 seed_10 实测登记 |
| D8 | canonical ABI 名称（M9） | (a) ABI 字符串同步改为 `pkg.mod.ErrorName`，作为单列迁移类别登记一次性码值变化；(b) ABI 字符串固定保留 `::`，`.` 仅为源码表面 | **(a)**：MVP 前没有已发布产物，现在改没有兼容负担，且全语言只剩一种分隔符；改动在迁移计划中单列、由 ABI 字符串差分验收 |
| D9 | `shared` / `handle` 值命名空间（🟠-5） | (a) 删除 `handle` 命名空间；`lock_pair` / `lock_all` 迁入 `std.sync`（需 `import`），构造器词在值命名空间完全空出；(b) 保留 `shared` 为预导入模块 | **(a)** |
| D10 | 诊断码（🟠-6） | (a) 合并迁移前先建诊断码注册表（审计第 5 批该项提前），新码按族定号：名字解析 / 定型、`new stack` 归 `E03xx`，`drop` 两码与钩子 `drop self` 归 `E02xx`，补 `new` 不可构造构造器、未知选项、异步析构类型 `drop` 的码；(b) 先用当前码号，注册表随后 | **(a)** |
| D11 | 他语言写法门禁（🟡-9） | (a) 为 `::` 与 `drop(x)` 补 `E01xx` 门禁码（不恢复 `::` 写法，只给改写提示）；(b) 维持不设专门诊断 | **(a)**，与 `E0101`–`E0103`、`E0107` 既有做法一致；但 `::` 是用户已裁定事项，由用户决定是否复议 |

## 4. 联合正反例清单（修订后、迁移前完成）

按第二轮 §6 第二步，补主线第一轮条目：

- `new heap own p`（需标注）、`new heap Vec.new()`、`new shared own raw`（解壳）、`new heap own p` 且 `p: heap T`（拒）；
- `new stack [n]str { fill: s.as_str() }`（拒，D1）、`new stack Packet {...}`（`E0114` 族）、常量长度（`W0303`）；
- 钩子内 `drop self`（拒）、普通 `own self` 方法内 `drop self`（准）、`drop self.f`（`E0214`）、`drop h`（`E0116`）、`x.drop()`（`E0117`）、`drop scope`（`FiberScope`，拒）；
- `new handle own p` → `invalidate` → 槽位复用 → 池销毁，析构恰好一次；
- `i8 = -128`、`i64` 最小值、`u64` 最大值、超范围；
- `for i: i64 in 0..10`、`val a: [3]i64 = [1, 2, 3]`、元组、全未知分支、`never` 分支、`val total: i16 = small + 200`、`max(3, i64 { 5 })` 与 `max(i64 { 3 }, 5)` 等价；
- `Foo<T>.Output`、`m.Foo<T>.Output`、嵌套作用域遮蔽（拒）、模式绑定遮蔽（拒）、真实字段链 vs 错误变体的 desugar 差分；
- 条件位置四种花括号形态的抑制；`new(level: 3) shared(mutex) own acct`、未知选项（拒）。
- 第三轮补充：`boxed<T>` 以 `heap U` 实例化（拒，报在实例化点）与派生事实；`new arena` 品牌化结果未标注（拒）；`Box { … }` 未写实参（拒）与 `Box<i64> { … }`（准）；`str { s }` / `void { 0 }`（拒）；`new heap own own p`（拒）；`new gc(weak)` / `new raw`（`NEW_NOT_CONSTRUCTIBLE`）；`import std.io.{read}` 后 `read()` 与局部 `read`（拒）；`fn f<http>` 遮蔽模块（拒）；`std<i64>.codec.Foo`（拒）；`Self.Frame`、`T.Iter.Item`（准）；`fiber.scope` 借用父帧（准）、子任务借用作用域体局部（拒）、两个子任务 `[mut w]`（拒）；池 `Destroying` 期 `new handle`（panic）与钩子内 `invalidate`。

## 5. 执行顺序

1. 用户裁定 §3（D1–D11）；
2. 按 §2 与裁定修订四份提案（只改提案，不动规范与语料），各提案 §“拍板结论”追加修订记录；
3. 写 §4 正反例清单为可执行语料草案（随迁移切片落入编译器测试）；
4. 主线复核修订稿，提交用户确认通过实施闸口；
5. 写合并迁移切片计划：新基线 tag（`pre-surface-unification`）、`type_terms` 增 `NewExpr` 位点、ABI 字符串差分、resolved AST 差分、L0 推演与门禁映射、诊断码注册表（若 D10 选 (a)）。

## 6. 拍板记录

- **2026-10-25**：用户对 §3 D1–D11：“其他建议都没有问题”——全部按建议采纳。
- **2026-10-25**：用户对 §2 第 4 条提出：“异步析构的类型听上去是个危险的特性，是否应该完全禁止？”主线建议完全禁止并把 `FiberScope` 改为作用域函数形态；用户随后“同意”。
- **2026-10-25**：用户提出病态域嵌套（`handle heap Packet`）应在编译器阻止并列组合矩阵；主线给出“不得直接嵌套”结构规则与矩阵；用户“同意，现在可以修订提案了”。

## 7. 修订结果（2026-10-25）

| 提案 | 版本 | 主要变化 |
| :--- | :--- | :--- |
| [`new_expression_proposal.md`](./new_expression_proposal.md) | v2 | 逐类型头结果类型矩阵与消费式解壳；操作数规则；`new stack` 元素 `¬IsView` 与求值次序；`arena(mut a)`；§5 构造器组合矩阵；MVP 门禁 |
| [`declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md) | v2 | “结果类型本行可见”与名义构造清单；字面量约束求解（含拓宽、合流、泛型、负数、浮点）；合并构造文法 `ConstructExpr`；删除 `[v; N]`；诊断分期 |
| [`drop_statement_proposal.md`](./drop_statement_proposal.md) | v2 | 钩子内禁止 `drop self`；池中值精确一次析构；同步析构公理与 `FiberScope` 作用域函数形态；`drop(x)` 门禁；L0 推演清单 |
| [`dot_path_unification_proposal.md`](./dot_path_unification_proposal.md) | v2 | 每段泛型 `PathSeg`；名字解析全集与跨层遮蔽禁令；resolved AST 先于 desugar；ABI 字符串改 `.` 并单列差分；构造器词空出值命名空间；`::` 门禁 |

所有新诊断只给名称，码号待注册表（D10）。下一步：用户确认四份 v2 → 写合并迁移切片计划（含诊断码注册表、L0 推演、门禁映射、§4 正反例、新基线）。

## 8. 第三轮（用户复审 Round 2）处置

> 输入：[`../tests/2026-10-25_language_surface_proposals_independent_review_round2.md`](../../tests/archive/2026-10-25_language_surface_proposals_independent_review_round2.md)，首轮 18 项核销、6 项有后续边界；新发现 🔴 R1–R2 / 🟠 R3–R10 / 🟡 N1–N3，结论“有条件退回修订”。

### 8.1 直接修订（修法唯一）

| 项 | 修法 |
| :--- | :--- |
| R2 `fiber.scope` 示例 | 改为借用父帧范式：`process_all(pkts: Vec<heap Packet>)` 只读接收，外层 `fn[pkts, config](mut s: FiberScope)`，`for p in pkts`，内层 `fn[p, config]`；消费式示例另用 `spawn_parallel` + `heap fn[own …]`。承接审计 🟠-7：新增结构化并发闭包例外——`FiberScope.spawn_local` 可保存栈闭包至作用域汇合，前提是子任务闭包全部捕获项的 Origin 位于 `fiber.scope` 调用之外的帧（作用域体闭包内声明的局部不得被子任务借用捕获）；列入 L0 推演 |
| R5 构造头标量全集 | 新增 `ConstructableScalar`：整数、浮点、`bool`、`char`；`literal` / `str` / `String` / `void` / `never` 不可用 `T { v }` |
| R7 自由函数 / 常量 | 名字种类新增“值声明”：自由函数、常量及其成员导入绑定（`import std.io.{read}`）；resolved AST 区分函数值引用与直接调用 |
| R9 池销毁重入 | 池增 `Destroying` 状态：销毁期 `new handle` 确定性 panic（`HANDLE_POOL_DESTROYING`）；按确定顺序逐槽 gen++ → 脱离工作集 → 析构；钩子 `invalidate` 未处理槽走普通协议并移出工作集，`invalidate` 已处理槽按陈旧句柄 panic；列入 L0 推演 |
| R10 `Self` 与段泛型 | 首段接受 `Self`；泛型实参只能附着于类型 / 关联类型段，模块段带实参报 `GENERIC_ARGS_ON_MODULE`；补 `T.Iter.Item` 正例 |
| N1 `NEW_NOT_CONSTRUCTIBLE` 不可达 | `NewHead` 为错误恢复接受 `gc(weak)` / `shared(…, weak)` / `borrow[(mut)]` / `raw`，由语义阶段报该诊断 |
| N2 `own own` | `NewOperand = UnaryExpr`（`own` 已在 `UnaryExpr` 中）；连续 `own own` 由良构检查拒绝（通用规则） |
| N3 措辞 | §2.1 改为“`new` 接管操作数：`TrivialCopy` 复制，其余为临时值或显式 `own`，不做隐式 retain” |

### 8.2 待用户裁定

| # | 问题 | 选项 | 建议 |
| :---: | :--- | :--- | :--- |
| E1 | 泛型 `new` 的语义（R1）与泛型产生的嵌套（R3），须一起定 | (a) **按定义处静态类型解释（参数化）**：泛型 `T` 不解壳、不判重复装盒，`new heap own x`（`x: T`）恒为 `heap T`，以 `heap U` 实例化即得 `heap heap U`；消费式解壳只对定义处已知的具体 `heap T`；实例化不重新解释 `new`。直接嵌套禁令仍只管源码，运行层须支持谓词允许的全部泛型嵌套（`handle gc T` 的池追踪、借返回与析构，保留 next/05 A-14；`heap gc T` 的 next/03 F-1 由 🔬 变为必须关闭）；(b) 实例化后重检：撤回泛型豁免，泛型函数须声明“类型实参不得为引用构造器”约束 | **(a)** |
| E2 | 品牌化 arena 结果的可见性（R4） | (a) 结果类型由 `a` 的类型决定：`a: BumpArena<'a>` → `arena('a) V`，`a: BumpArena` → `arena V`，删除“品牌宿主语境”；品牌化结果**必须标注** `val x: arena('a) Node = …`；(b) 把实例品牌列为“本行可见”的受控例外 | **(a)** |
| E3 | 泛型名义构造（R6） | (a) 免标注须写全泛型实参 `Box<i64> { value: 1 }`（构造头对 `PathSeg<…> … {` 试探解析，不触及附录 B.2 第 6 条的泛型调用）；省略实参时须声明标注；(b) 从字段推导泛型实参，免标注 | **(a)** |
| E4 | 跨层唯一性的范围（R8，连带 R7） | (a) 扩展：泛型形参、嵌套类型声明不得与任一可见模块 / 类型同名；局部值绑定也不得与可见的值声明（自由函数、常量、导入成员）同名；(b) 只扩展到泛型形参与嵌套类型，值绑定可遮蔽值声明；(c) 不扩展，收窄“含义永不改变”的承诺 | **(a)** |

### 8.3 E1 裁定（2026-10-25）

> 用户原话：“编译器应该在泛型类型实例化之后做一次检查，出现病态组合予以报错，这能防止用户无意识中写出不合理的代码”。

**采纳实例化后重检**（取代 E1 建议的 (a)）。落地规则（主线展开，待用户确认 E1′）：

1. **`new` 的语义仍按定义处静态类型解释**：泛型 `T` 不解壳；`new heap own x`（`x: T`）结果为 `heap T`，`new gc own x` 为 `gc T`；消费式解壳只对定义处已知的具体 `heap T`。R1 的冲突由第 2 条消解——以 `heap U` 实例化得到的 `heap heap U` / `gc heap U` 不再是“合法但多一层”，而是被拒绝。
2. **实例化后检查**：类型实参代入后，实例化签名、函数体（含 `new` 结果类型、局部类型、字段类型）与泛型类型的字段中出现的每个类型都须通过 new 提案 §5 组合矩阵；违者报 `NESTED_REF_CTOR_IN_INSTANTIATION`，**报在实例化点**，附实例化链（泛型定义位置、出问题的类型表达式、代入关系）。三种泛型编译模式（单态化 / 字典传递 / 擦除，next/01 §3）一律在类型层检查，与代码生成方式无关。
3. **R3 随之关闭**：`handle gc T`、`heap gc T` 等在任何途径（源码、别名、泛型）都不可产生；但经字段组合的等价拓扑（`handle NodeRef`、`heap Wrapper` 含 `gc` 字段）仍存在，故 next/05 A-14 改述为“池载荷含 `gc` 内容时的复合根登记”而保留，next/03 F-1 维持 🔬 原状。
4. **E1′ 待确认——派生约束公开**：调用方只看 `.jni` 蓝图时，无法预知泛型函数体内的 `new heap own x` 会拒绝 `T = heap U`。建议编译器为每个“直接出现在引用构造器下”的类型形参派生事实“`T` 不得为引用构造器类型”，按 core/04 §5 “推导诊断事实”先例进入蓝图摘要与 `--ai-json`，不进签名、不要求手写约束；实例化点的诊断引用该事实。

### 8.4 E1′ 与 E2–E4 裁定（2026-10-25）

> 用户原话：“好的，按建议实施”。

- **E1′**：派生约束公开——类型形参直接出现在引用构造器下即派生“`T` 不得为引用构造器类型”，进蓝图摘要与 `--ai-json`，不进签名；
- **E2**：选 (a)——arena 结果类型只由 `a` 的类型决定，删除“品牌宿主语境”，品牌化结果须标注；
- **E3**：选 (a)——免标注的泛型名义构造须写全泛型实参，省略时须标注，不从字段推导；
- **E4**：选 (a)——泛型形参、嵌套类型声明不得与可见模块 / 类型同名，值绑定不得与可见值声明同名。

### 8.5 v3 修订结果（2026-10-25）

只改复审涉及的点位，不全文重写；各提案 §修订记录新增 v3 条目。

| 提案 | 版本 | 改动点 |
| :--- | :--- | :--- |
| [`new_expression_proposal.md`](./new_expression_proposal.md) | v3 | §2.1 措辞（N3）；§2.2 泛型形参按定义处类型（E1）；§3.1 `NewHeadRecovery`（N1）、`NewOperand = UnaryExpr`（N2）；§3.3 arena 结果类型（E2）；§5.1 检查范围、新增 §5.4 实例化后检查与派生事实（E1 / E1′，R3 关闭）；§8 正反例 |
| [`declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md) | v3 | §1 第 5 条 arena 品牌（E2）；§1 泛型名义构造须写全实参（E3）；§3 `ConstructableScalar` 与 `CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`（R5）、构造头泛型试探解析；§8 正反例 |
| [`drop_statement_proposal.md`](./drop_statement_proposal.md) | v3 | §5.2.1 池 `Destroying` 协议（R9）；§6.2 示例重写与结构化并发闭包例外（R2）；L0 清单第 3、5 项 |
| [`dot_path_unification_proposal.md`](./dot_path_unification_proposal.md) | v3 | §3.1 值声明（R7）与跨层唯一性扩展（E4）；§3.2 `Self`、泛型附着位置、`T.Iter.Item`（R10）；§3.3 resolved AST 五类；§4 `PathHead` |

**新登记的既有缺口**：函数接口类型 `fn(TypeList)` 不能写形参模式（`fiber.scope` 的 `fn(mut s: FiberScope)`、next/02 §6 `lock` 闭包 `fn(mut t: T)` 均依赖），随 next/02 修订补。

下一步：用户针对上表改动点复核 → 通过实施闸口 → 写合并迁移切片计划。
