
import { E0301 } from "../type_wellformed.ts";
import { FIX_E0347 } from "../../resolve/resolver.ts";

export const E0112 = "E0112_UNKNOWN_ATTRIBUTE";

export const E0117 = "E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED";

export const E0120 = "E0120_YIELD_OUTSIDE_ITER_FN";

export const E0208 = "E0208_MOVE_OUT_OF_SHARED_GC";

export const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";

export const E0213 = "E0213_DROP_HOOK_ON_GC_TYPE";

export const E0215 = "E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN";

export const E0304 = "E0304_NESTED_REF_CTOR";

export const E0305 = "E0305_NESTED_REF_CTOR_IN_INSTANTIATION";

export const E0306 = "E0306_NEW_REDUNDANT_HEAP_BOX";

export const E0307 = "E0307_NEW_NOT_CONSTRUCTIBLE";

export const E0308 = "E0308_NEW_UNKNOWN_OPTION";

export const E0309 = "E0309_NEW_STACK_REQUIRES_FILL_ARRAY";

export const E0310 = "E0310_NEW_STACK_ELEMENT_NOT_PLAIN";

export const W0303 = "W0303_NEW_STACK_CONSTANT_LENGTH";

export const W0305 = "W0305_UNUSED_VALUE";

export const E0311 = "E0311_DECL_TYPE_NOT_VISIBLE";

export const E0312 = "E0312_LITERAL_TYPE_UNDETERMINED";

export const E0313 = "E0313_LITERAL_OUT_OF_RANGE";

export const E0314 = "E0314_CONSTRUCT_INIT_MISMATCH";

export const E0315 = "E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE";

export const E0317 = "E0317_DUPLICATE_NAME";

export const E0319 = "E0319_PATTERN_SHAPE_MISMATCH";

export const E0320 = "E0320_REFUTABLE_PATTERN_IN_VAL";

export const E0217 = "E0217_PAYLOAD_NOT_PLAIN";

export const E0218 = "E0218_ERROR_PARENT_CHAIN_VIOLATION";

export const E0501 = "E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE";

export const E0203 = "E0203_VIEW_STRUCT_ESCAPE";

export const E0335 = "E0335_TREE_ONLY_IN_NON_TREE_STORAGE";

export const E0205 = "E0205_STACK_CLOSURE_ESCAPE";

export const E0336 = "E0336_MISSING_EXPLICIT_RETURN";

export const E0337 = "E0337_NON_EXHAUSTIVE_MATCH";

export const E0338 = "E0338_GUARD_ELSE_NOT_DIVERGING";

export const E0339 = "E0339_UNKNOWN_MEMBER_OR_METHOD";

export const E0340 = "E0340_INVALID_TYPE_QUERY_TARGET";

export const E0341 = "E0341_TYPE_ID_COLLISION";

export const E0342 = "E0342_CYCLIC_TYPE_OR_CONST";

export const E0343 = "E0343_TYPE_SET_IN_VALUE_POSITION";

export const E0344 = "E0344_NON_CONST_EXPR";

export const E0355 = "E0355_SPIN_EVAL_ERROR";

export const E0356 = "E0356_SPIN_USER_ERROR";

export const E0521 = "E0521_SPIN_TEMPLATE_PRIVATE_REF";

export const W0309 = "W0309_UNINSTANTIATED_PUB_SPIN_FN";

export const E0507 = "E0507_IMPL_PRECONDITION_STRENGTHENED";

export const E0508 = "E0508_IMPL_POSTCONDITION_WEAKENED";

export const E0511 = "E0511_IMPL_TRAIT_METHOD_MISSING";

export const E0512 = "E0512_DYN_ERASURE_WITHOUT_IMPL";

export const E0513 = "E0513_ORPHAN_IMPL";

export const E0515 = "E0515_TRAIT_BOUND_UNSATISFIED";

export const E0516 = "E0516_IMPL_TARGET_MALFORMED";

export const E0517 = "E0517_DROP_ON_SPECIALIZED_IMPL";

export const E0228 = "E0228_DROP_HOOK_ILLEGAL";

export const E0229 = "E0229_YIELD_IN_RESTRICTED_BLOCK";

export const E0226 = "E0226_DROP_HOOK_ON_VIEW_TYPE";

export const E0518 = "E0518_AMBIGUOUS_ASSOC_FN_CALL";

export const E0519 = "E0519_FIELD_NOT_VISIBLE";

export const E0520 = "E0520_GC_FORBIDDEN_BY_POLICY";

export const E0601 = "E0601_NOT_FFI_SAFE";

export const E0610 = "E0610_AWAIT_IN_UNSAFE_MASK";

export const E0611 = "E0611_UNMASKED_UNSAFE_OP";

export const E0612 = "E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT";

export const W0308 = "W0308_GC_POTENTIAL_STRONG_CYCLE";

export const E0704 = "E0704_CROSS_DOMAIN_SEND";

export const E0713 = "E0713_DOMAIN_BOUND_IN_THREAD_LOCAL";

export const E0345 = "E0345_TYPE_MISMATCH";

export const E0216 = "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN";

export const E0346 = "E0346_ARG_COUNT_MISMATCH";

export const E0348 = "E0348_TYPE_NOT_PROVABLE";

export const E0347 = "E0347_UNDECLARED_NAME";

export const E0349 = "E0349_ITER_CALL_NOT_VALUE";

export const E0351 = "E0351_OPT_CHAIN_METHOD_CALL";

export const E0352 = "E0352_FILL_ELEMENT_NOT_TRIVIAL_COPY";

export const E0353 = "E0353_REDUNDANT_GC_WEAK_NULLABLE";

export const E0354 = "E0354_ITER_FN_RECURSION_OR_DEPTH";

export const E0109 = "E0109_DEFERRED_FEATURE_NOT_IN_MVP";

export const E0227 = "E0227_RCHECK_GUARD_ESCAPES_FENCE";

export const E0326 = "E0326_RCHECK_MUT_BORROW";

export const E0323 = "E0323_ARENA_MUT_NON_TRIVIAL";

export const E0324 = "E0324_ARENA_WRITE_THROUGH_READONLY";

export const E0327 = "E0327_ARENA_TYPE_NOT_STORABLE";

export const E0329 = "E0329_ARENA_ACCESS_UNPROVEN";

export const E0331 = "E0331_REDUNDANT_ARENA_NULLABLE";

export const W0306 = "W0306_ARENA_MUT_SLICE_NARROWING";

export const E0106 = "E0106_READONLY_PARAM_MUTATION";

/**
 * 本检查器报出的每个码的修复建议。台账 D113：原来是 `Record<string, string>`，查不到的码取到 `undefined`，CLI 打印“修复建议：undefined”。
 * 现在是封闭表：`diag` 的码参数限定为这张表的键（`FixCode`），报了表里没有的码是 `tsc` 错误（regress E19）；
 * 运行时 `check_file.ts` 的 `needFix` 再兜一层（动态拼出的码也不会静默带出 `undefined`）。
 */
export const FIX = {
  [E0216]: "heap T 不能隐式脱壳进入 T 位置。请按借用或拆盒意图显式写 *p（只读）、mut *p（可变）或 own *p（拆盒），或把目标改成 heap T（按堆签名传）；存储跨越在每个位置都要显式。",
  [E0345]: "值的类型与该位置不兼容：改用正确类型的值；取切片或字符串视图写 .as_slice() / .as_str()，从 str 构造 String 写 String.from_str(s)；需要窄化或跨符号时显式写 .as<T>()；可空值先窄化。",
  [E0348]: "检查器推不出该表达式的类型（能力缺口）：给值加显式标注或拆开复合表达式；若属未放开特性则由门禁先拦。",
  [E0349]: "iter fn 调用（或 iter fn 名本身）不是普通函数值：只能直接作 `for ... in <iter-call>` / `for own ... in own <iter-call>` 迭代源（或 |> 左端流源）；要取序列请用容器方法取视图或收集到 Vec。",
  [E0120]: "`yield` 仅允许写在 `iter fn` 函数体顶层或常规控制流内（禁止出现在普通 `fn`、闭包体或规约表达式中）。",
  [E0229]: "`yield` 禁止出现在 `mask [...]` / `uncheck(...)` / `rcheck(...)` 受限块内部：请先在受限块内取出待产出值到局部变量，离开块后再 `yield`。",
  [E0354]: "消除 `iter fn` 静态调用图中的直接/间接递归环，或将非递归嵌套展开深度控制在 16 层以内（R01 §6.2）。",
  [E0351]: "`?.` 只支持字段访问 `p?.field`，不能接调用：先判空再调——`if p != null { p.m(...) }`、`match p { null -> … some(q) -> q.m(...) }`，或 `(p ?? default).m(...)`。",
  [E0352]: "`fill` 把同一个值按位复制成 N 份，需要析构的元素会被析构 N 次：改成逐元素写法 `[2]S { S { … }, S { … } }`；或先建空容器再逐个放入；或换成可平凡复制的元素类型（泛型元素在定义处写 `<T: TrivialCopy>`）。",
  [E0353]: "gc(weak) T 已内建 null（entry_idx = u32::MAX，Default = null），请去掉外层 `?` 直接写 `gc(weak) T`（next/03 §5.1）。",
  [E0208]: "不能从共享托管对象 `gc T` 移出所有权（`own *g`、`own g.field`、模式 `own` 或按值读出 `UniqueMove`）：改用只读/可变借用、`.clone()`、或将可空字段改用 `.take()`（next/03 §9、core/02 §2.3.1）。",
  [E0213]: "满足 `MayContainStrongGc` 或 `TreeOnly` 的类型不得定义用户 `drop` 钩子：请将需要清理的资源放进不含 `gc` / `TreeOnly` 的子包装类型，或改用显式 `close()` 方法（next/03 §11）。",
  [E0215]: "禁止从 `gc` 托管对象（含经 `gc` 路径到达的字段或调用流出）创建视图或擦除为栈 `dyn` / `fn`：需要多态请改用 `gc dyn Trait`，需要文本/切片副本请克隆或经托管引用持有（next/03 §8、next/01 §2.1）。",
  [E0109]: "该特性属 vNext/deferred 范围，MVP 门禁拦截：等待对应切片放开后再用。",
  [E0346]: "实参个数与签名不符：按签名补齐或删除实参。",
  [E0112]: "检查属性名与参数：@operator(op) 仅允许在 impl/trait 成员函数上标注 14 项白名单运算符且签名须符合规范（next/01 §1.8）。",
  [E0117]: "类型参数包 `<...T>` 与包字段 `...p: T` 第一步仅限 `@builtin` 内建蓝图，用户代码请改用固定类型形参或元组类型 `(A, B)`。",
  [E0211]: "所有权转移须显式标注 own；复合赋值 op= 的关联 @operator(op) 接收者须为只读 self。",
  [E0301]: "弱柄 handle T 已内建 null（idx = u32::MAX），去掉 ?：写 handle T；可空主柄写 handle(own)? T。",
  [E0304]: "引用构造器不能源码直接嵌套，直接内层也不能是 T?：想要二级指针或可空值写命名字段包装（如 struct Cell { inner: heap T }）；可空指针写 heap? T。",
  [E0305]: "该泛型实参让被实例化类型出现引用构造器直接嵌套、直接内层为 T?，或外层 `?` 撞上禁止外层可空的类型（borrow / 弱柄 handle / arena / gc(weak) / 裸 dyn）；换用命名字段包装、去掉外层 `?` 或改用 heap? dyn / handle(own)?。",
  [E0306]: "p 已是 heap T，直接写 own p 即可，不必再包 new heap。",
  [E0307]: "new 只接受可构造头；weak/borrow/raw 请从已有引用派生，不能用 new。",
  [E0308]: "new(...) 选项按类型头白名单：当前只有 shared 头接受 level: u16（next/02 §6.4）；其他头删去选项括号。",
  [E0309]: "new stack 的唯一合法操作数是 [n]T { fill: v }：填充值必写，逐元素列表不合法；单对象用 val / var。",
  [E0310]: "new stack 元素须为 TrivialCopy 且不含视图（按位复制填充，帧出口零析构）：换标量 / 平凡聚合元素，或改用堆上 Vec。",
  [W0303]: "new stack 长度是编译期常量时栈数组更省：改写 var buf = [N]T { fill: v }。",
  [W0305]: "丢弃型 *e 没有任何效果：检查上一行末尾的二元乘法 * 是否被换行截断，或是否漏写了 = rhs；要把盒内容交出去写 foo(*p) / own *p。",
  [E0311]: "本行写出结果类型：给绑定加类型标注，或改用名义构造（T{…} / E.V(…) / 标量构造）。",
  [E0312]: "字面量没有任何类型约束：给绑定/形参/构造头写类型标注，或让对侧操作数带类型。",
  [E0313]: "字面量超出目标类型范围或不能被目标类型精确表示：换类型或换字面量。",
  [E0314]: "构造初始化项与构造头种类不符：记录写命名字段、变体按声明形态、数组按声明个数。",
  [E0315]: "该类型头不能用 T{…} 形式构造：str/String/void 等不可构造头请走相应 API。",
  [E0317]: "同一作用域或同一 (OwnerType, op, arity) / (Trait, OwnerType) 禁止重复声明；结构体的字段名与方法名共享成员命名空间，改其中一个名字。",
  [E0319]: "模式形状与变体声明不符：具名字段变体用 {…}、元组变体用 (…)、个数一致。",
  [E0337]: "match 必须穷尽：枚举覆盖全部变体、可空/结果覆盖两侧、bool 覆盖两值；不可枚举类型写通配 `_`。",
  [E0320]: "val 只接受不可反驳模式；可反驳模式改写 guard x is P else {…} 或 if x is P {…}。",
  [E0217]: "错误载荷必须 Tier-1（TrivialCopy∧Send、总宽 ≤8B，parent 与 String 字段经节点豁免）；换 String/标量。",
  [E0218]: "parent 字段类型必须是错误类型（AnyError 或具名 error）。",
  [E0501]: "禁通配符导入，写具名导入 import a.b.{x}；module 声明需要配对的 .jni/.jn 文件。",
  [E0335]: "TreeOnly 值（guard、冷 Fiber 及含它们的类型）只能留在树形存储：不要擦除进 heap dyn / gc dyn，也不要放进句柄载荷、gc 对象等非树宿主；长期持有时存 handle T，用时再 get()。",
  [E0203]: "视图是借用，不能存进堆上擦除载体：改用栈上 dyn 参数、泛型静态分派，或先用堆值装箱再擦除。",
  [E0205]: "堆闭包只允许 own/copy 捕获：借用捕获随宿主栈帧失效。改用 own（移入）或 copy（复制）捕获。",
  [E0336]: "非 void 函数与多行闭包的所有控制流出口必须显式 return expr。",
  [E0338]: "guard 的 else 块必须发散：以 return/raise/break/continue 或 never 调用等终止语句结束。",
  [E0339]: "该类型或接收者未声明此成员或方法：核对 surface/03 内建与 std 签名，或检查拼写与 impl 声明。",
  [E0340]: "sizeof/alignof 目标须具编译期静态定长布局（禁止 void/never/dyn）；typeid 目标禁止视图类型与 void/never。",
  [E0341]: "两个不同规范化类型键产生了相同的 64 位 type_id 指纹：重命名其中一个冲突类型或模块。",
  [E0342]: "消除 type 别名展开图或 const 常量依赖图中的循环引用。",
  [E0343]: "类型集别名（如 Int / Numeric）、内联并集（A | B）、trait 名与约束别名（如 Eq + Hash）不可直接用作值类型，内建自动标记（NonView / Boxable / ArenaStorable / Send / Sync / TrivialCopy / SharedValue / UniqueMove）亦不可作 dyn 特征对象：泛型请写 <T: ...>，特征对象请写具体行为 trait。",
  [E0344]: "const 初始值、[Expr]T 数组长度与 const 泛型实参必须为编译期可求值常量表达式（禁止运行期调用、除零、整数溢出或非负越界）。",
  [E0355]: "`const fn` 与 `const { ... }` 编译期求值须满足纯粹性、可提升类型集合 `(TrivialCopy ∧ ¬IsView) ∨ literal`、步数/递归上限及结构体 `invariant` 契约，且仅可调用带可见函数体的 `const fn`；`@spin for` 禁跨边界 `break`/`continue` 且须遵守展开/递归/产物上限（R19 §3、§5）。",
  [E0356]: "检查触发 `@spin error(\"...\")` 的编译期条件、目标配置或实参类型；在普通泛型函数中按具体类型条件拒绝实例化请改用 `@spin fn`（R19 §5.5）。",
  [E0521]: "`pub @spin fn` 只能引用同样为 `pub` 的本模块项，`pkg @spin fn` 不得引用本模块私有项：请提高被引用项的可见性，或降低该 `@spin fn` 模板的可见性（R19 §5.3）。",
  [W0309]: "为该 `pub @spin fn` 在配对 `.jni` 的 `test` 块或同包模块中补充至少一个具体类型的实例化调用，以确保展开体经过全部静态安全检查（R19 §5.3）。",
  [E0507]: "impl 方法的 requires 不得严于 trait 声明：删除新增前置条件或与 trait 保持一致。",
  [E0508]: "impl 方法的 ensures 必须蕴含 trait 声明：补齐 trait 的全部后置条件条款。",
  [E0511]: "impl Trait for Type 须提供 trait 要求的全部抽象方法（块内书写或类型自身方法签名全覆盖）。",
  [E0512]: "擦除为 dyn Trait / heap dyn Trait 前须先声明 `impl Trait for 该具体类型`（或由类型自身方法经空块 impl 盖章）。",
  [E0513]: "impl 须遵守包级孤儿规则（next/01 §1.4）：禁止为内建类型写固有 impl、禁止手写自动派生标记 trait（含 NonView / Boxable / ArenaStorable）、禁止在外部包同时为外部 trait 与外部类型写 impl。",
  [E0515]: "泛型定义处或实例化点不满足形参声明的 trait / 自动标记 / 类型集约束：容器元素要求 NonView（非视图）、引用构造器直接内层要求 Boxable、arena T 要求 Boxable + ArenaStorable、arena []T 要求 ArenaStorable；在泛型定义处补写对应约束或 trait 标记超 trait，常用组合可用约束别名（如 type ArenaObj = Boxable + ArenaStorable）；或换用满足约束的具名包装类型。",
  [E0516]: "impl 目标非法：须是名义头/元组/切片/数组/闭包/可空等完整类型，禁止 dyn/heap/shared 等引用构造器与 never/void。",
  [E0228]: "只有固有 impl 上的 `fn drop(own self) -> void` 是析构钩子（`pub` 不强制）：固有 impl 里把形状改成 `(own self) -> void`，或改名；trait 里和 `impl Trait for X` 里不能写 `drop`；自由函数 `drop` 不受限。",
  [E0517]: "drop impl 禁止特化：只能为不可实例化目标（非泛型，或目标的每个实参都是 impl 形参且互不相同，不要求顺序）写 impl drop。",
  [E0226]: "视图类型不得定义 drop 钩子——视图没有自己的资源要释放。泛型钩子类型不要以视图实参实例化，或把字段换成拥有值类型（如 String）。",
  [E0518]: "经类型头调用关联函数/常量时多个 impl 目标可匹配且无法唯一选定：改写目标模式使其不相交，或给出期望类型使返回类型只匹配一个 impl（如 `val w: W<i32> = W.mk()`），或经接收者分派。",
  [E0519]: "结构体字段默认模块内私有，`pkg` 仅同包可见，`pub` 全包可见：若需跨模块访问，请在结构体定义处将字段改为 `pub` / `pkg`，或改用该模块提供的构造函数与访问方法。",
  [E0520]: "当前构建有效策略或该依赖包自身声明了 `gc_policy = \"forbid\"`，禁止使用任何 `gc` 构造器类型或 `new gc` 表达式：请改用 `heap` / `handle(own)` / `arena` 等非托管域，或调整 `[build].gc_policy` / `--gc-policy`（next/03 §13.1、§13.2）。",
  [W0308]: "强引用类型图存在潜在强引用环：请将回边改为 `gc(weak)` 弱引用或弱柄 `handle T`，或在对象离开作用域前显式置 `null` 拆边；仅 `rc_only` 下的级别 2 同构自递归提示可通过 `[build] warn_gc_self_cycles = false` 或 `--allow-gc-self-cycles` 静默，`@safe` 不可消除本警告（next/03 §13.3）。",

  [E0704]: "顶层 static 必须显式包装为 shared(mode) T、FiberLocal<T> 或 ThreadLocal<T>；编译期不可变常量请改用 const。",
  [E0713]: "ThreadLocal<T> 静态变量的载荷类型禁止含域绑定（DomainBound=yes，如 handle T、BumpArena、gc T）；需要域局部存储时请使用 @tls static 或 FiberLocal<T>。",
  [E0106]: "只读 guard `borrow T`（`get()` 取出的、`borrow T` 形参）不能形成可写位置，也不能经 `mut` 授权写：要写就取写 guard（`get_mut()`），形参写成 `borrow(mut) T`；只读使用就去掉写操作。",
  [E0326]: "`rcheck` 围栏只产生读借用，不能写成 `borrow(mut) T`：把目标改成 `borrow T`；要修改对象，在围栏外走静态 `mut`（next/05 §5.1）。",
  [E0323]: "`arena str` 恒只读（next/04 §6.5）：去掉 `mut` 写成 `arena str`。",
  [E0324]: "只读 `arena T` / `arena []T` 不允许写入、调用 `mut self` 或当作 `arena(mut)` 使用：请改用可写版 `arena(mut) T` / `arena(mut) []T` 并经 `.get_mut()?` 或 `.set()` 写入（next/04 §4.2）。",
  [E0327]: "存入 Arena 的对象与切片元素须满足 `ArenaStorable`（不需要析构、不含 `gc` 内容且非借用视图）：文本改用 `arena str`，动态列表改用 `arena []T` / `arena(mut) []T`，句柄只存弱柄 `handle T`（next/04 §6.2）。",
  [E0329]: "`arena` 指针直接访问在默认轨需要显式校验：请改写为 `x.get()?` / `x.get_opt()` / `x.get_mut()?` / `x.set(v)?`，或在函数/语句上加 `@safe(\"理由\")` 放行直访（运行期仍保留失效校验，next/04 §4.1）。",
  [E0331]: "`arena` 指针已内建 `null`：去掉 `?` 写 `arena T` / `arena []T` / `arena(mut) []T`（next/04 §4.1）。",
  [W0306]: "`arena(mut) []T` 窄化为只读 `arena []T` 或借出只读 `[]T` 视图不排除其他可写副本写入：确认此前填充已结束且无其他可写副本写入时，在语句或函数上加 `@safe(\"原因\")` 消除本警告（next/04 §6.6）。",
  [E0347]: FIX_E0347,
} as const satisfies Record<string, string>;

export type FixCode = keyof typeof FIX;

/**
 * 台账 D122（next/01 §3.5，用户 2026-11-16 裁定取 B）：`null` 字面量不参与类型实参推断。实参是 `null`、被调形参的声明类型是它自己的
 * 裸类型形参 `T`、调用没写显式类型实参，而这次调用已按去向 / 别的实参把 `T` 定成非可空类型时，通用的“`null` 不能进入 `i64` 位置”
 * 会误导——真正的修法是显式写类型实参（`gid<i64?>(null)`）。命中返回提示文案，其余 null
 */
export const NULL_ARG_FIX = "把类型实参显式写出来，如 `gid<i64?>(null)`、`choose<i64?>(c, null, v)`：`null` 不参与类型实参推断（next/01 §3.5）。";
