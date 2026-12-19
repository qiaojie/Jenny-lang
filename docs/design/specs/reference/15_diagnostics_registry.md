# 第 15 章：编译期诊断码与运行期故障名注册表（Diagnostics & Faults Registry）

> **短代号**：`R15` ｜ **所属篇**：第四篇 · 机读真值源与注册表 ｜ **成熟度**：现行（适用版本：`v0.2`，单一真值源）
> **定位**：全语言编译期诊断码（`Exxxx` / `Wxxxx`）、变体/退役别名与运行期故障名的唯一机读登记处。
> **引用纪律**：本章只登记码号、全名、状态与一句话判定；完整规则正文见各“定义处”所指正式章（`R01`–`R17`）或候选卷（[`C01`](../candidate/01_concurrency_and_fiber.md)、[`C02`](../candidate/02_domain_boundary_and_ffi.md)）。各章引用诊断码可写裸码或全名，全名必须与本章一致；语法真值见 [`R14`](./14_grammar_reference.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。
> **机器校验**：`cd compiler && node src/jenny.ts diag-sync / diag-check`（由 §2–§4 三张表生成 `compiler/src/diagnostics/registry.gen.ts`；严禁破坏 §2、§3、§4 标题号与列序）

---

## 1. 码族与状态

**码族**（码号前三位）：

| 码族 | 范围 |
| :--- | :--- |
| `E01xx` | 前端：他语言写法与禁用语法门禁、解析错误、蓝图配对、特性门禁 |
| `E02xx` | 所有权、借用、视图、闭包捕获、效果授予、错误载荷 |
| `E03xx` | 类型良构、定型、名字解析 |
| `E05xx` | 模块、包、契约差分、FFI 桥接 |
| `E06xx` | 外源内存 `raw`、块级 `mask [Unsafe]`、`@unsafe_api`、C ABI 布局 `@repr(C)` 与 FFI 互操作门禁 |
| `E07xx` | 并发、锁、`.await`、边界证明 |
| `E08xx` | 形式化验证（规约纯度与可证子集等前端静态诊断；提示类静态警告归 `W08xx`，`jenny verify` 求解结论归报告层） |
| `E09xx` | AI 工程纪律（盲测与工具链门禁） |
| `W0xxx` | 结构化警告，按所属码族编号，不计 `jenny check` 退出码（`R02 §8`） |

**状态**：

| 状态 | 含义 |
| :--- | :--- |
| `现行` | 正式语言规范中的规则，当前生效（编译器实现状态见“判定”列说明） |
| `vnext` | 远期候选或扩展特性中的规则，随对应特性放开生效 |
| `已分配` | 已拍板提案中的新诊断，码号已分配，规范与编译器尚未落地（落地后改为 `现行` / `vnext`） |
| `待重定` | 规则已登记但判定条文待重写（不得新增引用） |
| `预留` | 码号保留，暂无判定条文 |
| `退役` | 已废止；码号不得复用，正文只能在叙述历史时提及 |

## 2. 编译期诊断

| 码 | 全名 | 级别 | 状态 | 定义处 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `E0101` | `E0101_FORBIDDEN_REF_SYNTAX` | E | 现行 | R14 §1.3 | 出现 `&T` / `&mut T` / `&self` 等引用记号（已实现） |
| `E0102` | `E0102_FORBIDDEN_LET_BINDING` | E | 现行 | R14 §1.3 | 出现 `let` / `if let`（已实现） |
| `E0103` | `E0103_FORBIDDEN_RUST_CAST_AS` | E | 现行 | R14 §1.3 | 出现 `x as T` 截断转换（已实现） |
| `E0104` | `E0104_MISSING_FUNCTION_IMPLEMENTATION` | E | 现行 | R05 §1 | `.jni` 声明的 `pub fn` / `pkg fn`、固有 `impl` 中省略修饰符的 `fn drop`，以及 `impl Trait for T` 中显式声明的方法（空块盖章与由 `trait` 默认方法体提供的除外）在配对 `.jn` 中无函数体（已实现；2026-12-18 前端重构 `R2a` 决策 Q1=A 补齐无修饰符 `fn drop` 与 trait `impl` 方法） |
| `E0105` | `E0105_PARSE_ERROR` | E | 现行 | R14 附录 A、R02 §8 | 词法 / 语法错误，含构造器参数表取值与顺序错误、`()` 作类型/表达式/模式（提示无值写 `void`）、`new mut []T` / `new stack mut []T`（`P-38` Q1，提示 `new stack [n]T { fill: v }` 本身返回 `mut []T`）以及参数包形参带约束/位置不对（`P-29`）；按文件种类分 `.jn` / `.jni` 两个变体名（§3）（已实现） |
| `E0106` | `E0106_READONLY_PARAM_MUTATION` | E | 现行 | R08 §2.1、§3.1、§4.2 | 经只读形参 / 只读借用绑定 / 恒只读切片 `[]T`（`P-38` Q2） / 静态绑定（`static` / `@tls static`，本地、成员导入、模块限定均同判，整体/字段赋值、`mut self`、`mut` 实参或 `mut` 捕获；2026-11-26 台账 `D245` Q5）修改，或 `mut` 命中已借用位置，或独占视图活跃期内只读访问宿主/父独占视图（`P-38` Q14），或调用点 `mut` 标注与统一规则不符（`P-38` Q3：已有独占视图 `mut []T` / `mut dyn` 传入同类形参多写 `mut`，或 `ParamMode mut` / 非独占位置擦除至 `mut dyn` 漏写 `mut`）；句柄 guard 变体：形参写 `mut g: borrow T`（只读守卫不能经 `mut` 授权写，`borrow T` 形参只允许默认只读借入或 `own` 易主；R12 §4，`P20-R8`，2026-11-14 `S2.2-2` 落地；声明处就报，不等写入） |
| `E0107` | `E0107_FORBIDDEN_RUST_OPTION_RESULT` | E | 现行 | R14 §1.3 | 写出 `Option<T>` / `Result<T, E>` 显式枚举名（已实现） |
| `E0108` | `E0108_MISSING_ENSURES_FIELD_MUTATION` | E | 现行 | R05 §2.2 | 修改字段的 `pub fn (mut self)` 缺 `ensures`（已实现） |
| `E0109` | `E0109_DEFERRED_FEATURE_NOT_IN_MVP` | E | 现行 | R14 附录 A（产生式 tier） | 使用 MVP 范围外（`vnext`）的构造（已实现） |
| `E0110` | `E0110_FORBIDDEN_COLONCOLON_PATH` | E | 现行 | R14 §1.3、R05 §4 | 使用已删除的 `::` 路径分隔符（已实现，按 `.` 恢复） |
| `E0111` | `E0111_FORBIDDEN_FN_STYLE_DROP` | E | 现行 | R14 §1.3 | `drop(x)` 函数调用形态（未命中用户函数 `drop`）（已实现，名字解析阶段） |
| `E0112` | `E0112_UNKNOWN_ATTRIBUTE` | E | 现行 | R01 §1、R16 | 属性名未在 R16 登记、附着位置不在登记范围内（含实现属性如 `@safe` 写在 `.jni` 蓝图上，2026-11-19 用户裁定 U1）或参数形态不符；退役属性同码并给出替代写法（2026-10-25） |
| `E0113` | `E0113_PIPE_MULTIPLE_PLACEHOLDERS` | E | 现行 | R01 §6.1 | 管道右侧实参表出现多于一个 `_` 占位（解析阶段报出；2026-11-08 S5b0-5 落地，台账 D24） |
| `E0114` | `E0114_BLUEPRINT_SIGNATURE_MISMATCH` | E | 现行 | R05 §1 | 配对的 `.jni` 声明与 `.jn` 实现签名或声明不一致：函数名、`const` / `iter` / `async` 修饰符、类型形参 / 常量形参 / `...T` 参数包形参（个数、顺序、约束与逐位名字均须一致，改名即报；`impl` 配对键仍按位置归一以精准落点）、接收者模态、形参个数与顺序及每个形参的名字 / 模态 / 类型、可变参数 `...args: T` 的有无 / 名字 / 类型、返回类型、错误域 `! E`、配对函数契约（已在 `.jni` 声明的函数，`requires` / `ensures` 仅允许写在 `.jni`，`.jn` 重复写或单方面新增即报）、声明属性（`.jn` 可省略沿用 `.jni`，两侧都写须一致，`.jn` 不可新增；实现属性与 `mask`/`decreases` 不参与比较）、可见性（`.jn` 可省略以 `.jni` 为准，两侧都写须一致）；trait `impl` 中省略修饰符的方法与 `.jni` 固有 `impl` 中省略修饰符的 `fn drop` 同样参与比较，方法签名中的 `Self.Name` 按本 `impl` 的 `.jni` 绑定展开后再比较，任一成分不同即报；类型按展开别名后解析到的类型身份比较，全部复合类型序列化加括号消歧（2026-11-18、2026-11-19、2026-11-25、2026-11-26、2026-12-16、2026-12-18 用户裁定，台账 D178、D194～D195、D199、D258、D61/D77、D497；2026-12-14 `P-23b v1.2` 补 `iter`；2026-12-16 前端重构 `R1-2` 补 Q1/Q2/Q3，原 `D196`/`D197`/`D211` 重述类型体与 2026-12-18 `R2a` Q5=5A 重述关联类型绑定改归 `E0317`） |
| `E0115` | `E0115_PUB_ITEM_NOT_IN_BLUEPRINT` | E | 现行 | R05 §1 | 配对模块中 `.jn` 出现未在 `.jni` 声明的 `pub` / `pkg` 项（函数、方法、类型、常量、静态变量等）、未在 `.jni` 声明的 `pub import` 重导出（按解析后的目标模块身份与成员名集合比对，兼容同包省略包名前缀写法；整模块重导出不放行成员重导出）、对 `.jni` 对外可见类型（经别名展开）的固有 `fn drop` 析构钩子（不论是否标 `pub`/`pkg`）、对对外可见名义类型（经别名展开且目标自身不含 `.jn` 私有类型）提供 2 参 `@operator("==")` 的 `impl`（含固有 `impl`、`impl Eq` 及由任意公开 / 导入 / `.jn` 私有 Trait 提供的 2 参 `@operator("==")`，不论是否标 `pub`/`pkg`，亦不论 Trait 泛型实参是否含 `.jn` 私有类型）、或实现对外可见 Trait（含内建/导入/`.jni` `pub`/`pkg` Trait，不含无 2 参 `@operator("==")` 的 `.jn` 私有 Trait）且目标类型与 Trait 实参均不含 `.jn` 模块私有类型的 `impl Trait for T`（目标类型含 `.jni` 对外类型及内建/外部类型），或包模式（有 `Tapestry.toml`）下无配对 `.jni` 的 `.jn` 声明顶层/`impl` 内 `pub` / `pkg` 项或 `pub import`；私有项、私有辅助固有方法、私有类型/目标含私有类型实参的 `impl`（含 `@operator("==")`）、不含 2 参 `@operator("==")` 的 `.jn` 私有 Trait `impl`（或仅 Trait 实参含私有类型且不提供 2 参 `@operator("==")` 的 `impl Trait`）与无清单单文件模式豁免（2026-11-19 用户裁定，台账 D198；2026-12-16 `R1-2` Q6=6A+6A-2；2026-12-18 `R2a` Q8 与决策 Q1=A 扩充；2026-12-19 决策 Q5=A 与 P3/`D531`=A 统一收口 `@operator("==")`） |
| `E0116` | `E0116_NUMERIC_MEMBER_ACCESS` | E | 现行 | R14 附录 A、R02 §7 | `.` 后紧跟数字记号（如 `t.0`、`t.0.1`、`a.0`、`t.0 = 5`），同时提示元组分量写 `t.p0`、数组 / 切片下标写 `a[0]` 并恢复为 `.pN` 继续检查（2026-11-23 `P-29` 附录 E 第 7 项） |
| `E0117` | `E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED` | E | 现行 | R14 附录 A、R17 | 非 `@builtin` 声明中出现类型参数包 `<...T>` 或包字段 `...p: T`，或类型参数包与 `const` 泛型形参同列表（第一步仅限 `@builtin` 内建蓝图，2026-11-23 `P-29` 附录 E 第 5、7 项） |
| `E0118` | `E0118_PRIVATE_ITEM_IN_BLUEPRINT` | E | 现行 | R05 §1 | `.jni` 蓝图 `jenny_decl` 区出现无可见性修饰符（模块内私有）的顶层声明（`fn` / `struct` / `enum` / `error` / `trait` / `type` / `const` / `static`；`@builtin` 内建蓝图项豁免；`struct` 内部私有字段豁免）（2026-11-26 用户裁定，台账 D77 ①） |
| `E0119` | `E0119_MULTILINE_STRING_INDENT` | E | 现行 | R14 §1.6 | 多行反引号字符串（`RawStringLit`）的闭合反引号未独占一行，或某非空正文行的前导空白未以闭合反引号前导空白为精确字节前缀（缩进不足或 Space/Tab 混用不一致）（2026-12-14 `P-06 v2.2` `P06-1` 落地） |
| `E0120` | `E0120_YIELD_OUTSIDE_ITER_FN` | E | 现行 | R01 §6.2 | `yield` 语句出现在 `iter fn` 函数体之外（普通 `fn`、闭包体、`const fn`、规约表达式等；2026-12-14 `P-23b v1.2` 落地） |
| `E0201` | `E0201_USE_AFTER_OWN` | E | 现行 | R08 §3.1 | 使用已 `Moved` 的绑定；循环回边消费循环外变量（已实现） |
| `E0202` | `E0202_VIEW_INVALIDATION` | E | 现行 | R09 §3.2 | 视图活跃期内对源 `own` / `mut` / 重赋值，冻结宿主上的违规转移；独占视图（`mut []T` / `mut dyn`）活跃借链 `loan:x@seq#gen` 期间经父/祖先写元素或并发重借，或规则 3 #5 后代回写 `cur = t` 时 `t` 仍被衍生视图借用（非 `Alive`）（`P-38` Q9/Q11，2026-12-04）；块尾视图含块内局部令牌流入外层绑定、赋值、字段或实参（2026-11-06 `P-25`）；句柄变体（P-20，2026-11-14 `S2.2-2` 落地）：主柄位置锁——经主柄取的 guard 存活期内对该路径或其持有前缀 `drop` / `own` 移交 / 覆写，窄化后的 `handle(own)? T` 在窄化区内 `own o` / `mut o` / 重赋值（`P20-R3`），以及同函数词法可判的局部主柄派生的 guard 经块尾表达式或 `return` 逃出主柄作用域（`P20-R5`）；动态下标、容器方法、`mut` 传递与间接持有走 R12 §3 的 `Deferred` 运行期协议；`rcheck` 围栏 guard 变体（2026-11-14 裁定）：guard 存活期内对清单根对象 `own` 移交 / `drop` / 覆写 / `mut` 出借（含 `mut self` 方法） |
| `E0203` | `E0203_VIEW_STRUCT_ESCAPE` | E | 现行 | R09 §3.1、§3.4 | 视图驻留于比其 Origin 更长寿的位置（含 `arena_local:m@seq` 块寿命逃逸，`P-38` Q13）；`mut` 去向混入非法令牌（2026-10-28 B3）；独占视图 `IsExclusiveView`（`mut []T` / `mut dyn` 及含其的复合类型）作为 `struct` / `enum` / `[N]T` 字段（`P-38` Q4，首版仅允许元组）；句柄与 guard 的载荷是视图（`handle []T`、`handle(own) str`、`borrow(mut) []T`，R02 §8 矩阵“视图”列，2026-11-12 `S2.2-1`，台账 D89）；`handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)` 内层为 `dyn P` / `fn`（R02 §8 矩阵，`D126` ①，2026-11-17）；源码直接写出或经单目标非泛型别名展开的 `raw` / `raw(mut)` 直接内层为视图（`raw str`、`raw []T`、`raw(mut) str`，`P-02 v3.2` `R-1 = A`，2026-12-11 `FFI-1` 落地） |
| `E0204` | `E0204_EFFECT_GRANT_VIOLATION` | E | 现行 | R04 §5 | 效果推导集超出模块授予（合并旧 `E0503`）；析构点等于一次对 `DropEff(T)` 的调用（P-20 §3.4，R04 §5）：持有带析构钩子（含经 `handle(own) U`、`heap U`、容器成员递归可达）的值的函数，其析构点上钩子的能力标签并入推导集，诊断指出析构点与钩子所在类型 |
| `E0205` | `E0205_STACK_CLOSURE_ESCAPE` | E | 现行 | R09 §3.6、R01 §5 | 含借用捕获的栈闭包逃逸（`return`、存入、`fn` 形参被存储）；`new gc fn[x]` / `new heap fn[x]` 裸写捕获按栈借用捕获同报本码（2026-11-27 Wave 2 Q10，须显式写 `[copy x]` 或 `[own x]`） |
| `E0207` | `E0207_LOCAL_VIEW_RETURN_ESCAPE` | E | 现行 | R09 §3.3、§3.5、§4.2 | 返回 Origin 含非法令牌的视图（含块尾视图经 `return` 或函数尾逃逸）；`Temp_stmt` 混入寿命超出本语句的位置（2026-10-28 B3 按令牌改写；2026-11-06 `P-25`） |
| `E0208` | `E0208_MOVE_OUT_OF_SHARED_GC` | E | vnext | R13 §12、R08 §2.3 | `own` 的操作数路径经过 `gc` 引用（共享宿主），单独移出任何字段；以及对 `g: gc T` 写 `own *g`（含 `for own x in own *g`）、模式载荷标 `own` 或经 `*g` 按值读出 `UniqueMove`（2026-11-27 Wave 2 Q2）；宿主独占时归 `E0214`（2026-10-25 界定）（已实现） |
| `E0211` | `E0211_IMPLICIT_MOVE_FORBIDDEN` | E | 现行 | R08 §2.5、§3.1、§4.5 | `UniqueMove` 值无 `own` 的隐式移动；绑定变体：借用绑定、只读形参、静态绑定（`static` / `@tls static`，本地、成员导入、模块限定均同判：`own`、`drop`、`own self`、按值移出、整体 `return`、`own` 捕获；2026-11-26 台账 `D245` Q5）或借用来源交出所有权，含 `fn[own x = 位置]` 初值移交非拥有绑定（`D277`）与 `for` 两处 `own` 不配对（2026-10-25 补；已实现）；`iter fn` 变体（2026-12-14 `P-23b v1.2`）：借用 `iter fn` 体内写 `yield own`，或消费式 `iter fn (own self)` 体内对具名 `UniqueMove` / `SharedValue` / 无约束泛型 `T` 漏写 `yield own`；句柄 guard 变体：经 `borrow T` / `borrow(mut) T` 调用 `own self` 消费方法（guard 只持表项借用锁，不得移出表内对象；R08 §2.5、R12 §4，`P20-R4`，随 S2.2-2 落地）；托管共享引用变体：经 `g: gc T`（含 `gc dyn`）调用 `own self` 消费方法同报本码（2026-11-27 Wave 2 Q6） |
| `E0212` | `E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN` | E | 现行 | R08 §4.6、R01 §5 | 闭包体引用未列入捕获清单的外层变量 |
| `E0213` | `E0213_DROP_HOOK_ON_GC_TYPE` | E | vnext | R13 §9 | 满足 `MayContainStrongGc(T)` 的类型定义用户 `drop` 钩子（含泛型实例化后满足）；合成析构与原生 teardown 不受限（2026-10-26 重定，原“终结期副作用禁区”取消）（已实现） |
| `E0214` | `E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP` | E | 现行 | R08 §3.2–§3.3 | 钩子外对**独占宿主**的结构性活位置单独 `own`（两档文案）；经 `gc` 路径的归 `E0208`（已实现） |
| `E0215` | `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN` | E | vnext | R13 §8；调用点变体 R09 §4.2；R03 §2.1 | 从 `gc T` 托管对象创建视图；以及将 `gc dyn Trait` 或经 `gc` 路径到达的位置（含字段，如 `use_dyn(g.btn)`）擦除为栈 `dyn Trait` / `mut dyn Trait`（`G-43`，2026-11-28）、或对 `gc fn` 写 `*f` 借出栈 `fn(...)`（2026-11-27 Wave 2 Q3）（已实现） |
| `E0216` | `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` | E | 现行 | R08 §2.3 | `heap T` 隐式脱壳进入 `T` 位置：实参（只读 / `mut` / `own`）、`val` / `var` 初值、赋值右侧、`return`、字段 / 载荷 / 数组 / 元组元素初值、内建与用户算符的操作数（一元、二元左右）、内建下标与区间下标端点（用户 `@operator` 形参声明成 `heap T` 的收 `heap T`）、以及模式被测位置（顶层及 `some(...)` / 变体载荷等嵌套位置）不写 `*` 直接匹配同型结构 / 变体模式（2026-11-26 台账 `D242` Q4a / Q4b）；内层 `T` 与目标类型或模式头不相容（如异型 `heap Other` 配 `Node { .. }`）时报 `E0345`（台账 D97、D101、D242）；显式写 `*p`（只读借出）、`mut *p`（可变借出）、`own *p`（消费式拆盒）、`*p = rhs`（原位覆写）才是合法的跨壳写法（P-28，R08 §2.3），修复建议据此指引；`arena` 族（`arena T` / `arena(mut) T` / `arena []T` / `arena(mut) []T` / `arena str`）隐式脱壳进入 `T` / `[]T` / `str` 位置或直接以结构 / 变体 / 非空字面量模式解构同报本码，引导显式写 `p.get()?` 或 `@safe` 下的 `*p`（`@safe` 永不豁免本码；P-07 §3.3，2026-11-22 合入；P-35，2026-11-24 拍板，`S2.3-1d` 落地） |
| `E0217` | `E0217_PAYLOAD_NOT_PLAIN` | E | 现行 | R04 §2.2、§2.3 | 寄存器载荷超过 Tier-1 的 8B，或字段不满足 `TrivialCopy ∧ Send` 且不是可进节点的 `String` / `literal` / `parent`（2026-10-25 扩义并改名；字符串字段进节点见 R04 §2.2；已实现） |
| `E0218` | `E0218_ERROR_PARENT_CHAIN_VIOLATION` | E | 现行 | R04 §2.3、§2.4 | 错误变体 `parent` 字段声明违规；错误类型的 `impl` 手写合成方法族（`format`/`declared_message`/`into_parent`/`variant_name`/`error_code`/`to_any_error`，`message` 可覆写除外）或对 `error` / `AnyError` 手写 `impl Display` / `impl Debug`（S1-7，2026-10-29；2026-12-15 `P-06 v2.2` `P06-2` 扩充） |
| `E0219` | `E0219_DROP_HOOK_CONSUMES_SELF` | E | 现行 | R08 §3.4 | 析构钩子体内整体消费或整体覆写 `self`（已实现） |
| `E0220` | `E0220_DIRECT_DROP_HOOK_CALL` | E | 现行 | R08 §3.4 | 直接调用析构钩子 `x.drop()`（已实现） |
| `E0221` | `E0221_DROP_NOTHING_TO_RELEASE` | E | 现行 | R08 §3.4 | 对 `TrivialCopy` 值或视图写 `drop`（已实现）；弱柄 `w: handle T`（`TrivialCopy`）写 `drop w` 同报本码（弱柄无所有权，提示销毁对应的主柄 `drop owner`）；主柄 `handle(own) T`（`UniqueMove ∧ NeedsDrop`）写 `drop owner` 合法（P-20 §5.2 第 1 条） |
| `E0222` | `E0222_ASYNC_DROP_FORBIDDEN` | E | vnext | R08 §3.4（随 `C01 §1`） | 析构钩子为 `async` 或含 `.await`（规范已落地，编译器待补，台账 `D131`） |
| `E0223` | `E0223_OWN_REPEATED` | E | 现行 | R14 §1.3、附录 A `NewOperand` | `own` 连续叠用（已实现） |
| `E0224` | `E0224_SPAWN_LOCAL_REQUIRES_CLOSURE_LITERAL` | E | vnext | C01 §4 | `spawn_local` 实参不是闭包字面量（规范已落地，编译器待补，台账 `D132`） |
| `E0225` | `E0225_COPY_CAPTURE_NOT_COPYABLE` | E | 现行 | R08 §1、§3.1、§4.6 | `fn[copy k]`（含 `fn[copy x = expr]`）的捕获源不满足 `TrivialCopy ∨ SharedValue`（含视图，以及本地、成员导入、模块限定三种写法的 `UniqueMove` 静态绑定；2026-10-25 已实现，2026-11-26 台账 `D245` Q5 补齐静态） |
| `E0226` | `E0226_DROP_HOOK_ON_VIEW_TYPE` | E | 现行 | R08 §3.4 | 满足 `IsView` 的类型定义用户 `drop` 钩子（M-K1-11；2026-10-28 B2 落地）；只判定义处静态 `IsView` 的类型，实例化不再报（2026-11-05 R1-D） |
| `E0227` | `E0227_RCHECK_GUARD_ESCAPES_FENCE` | E | 现行 | R12 §5 | `rcheck` 产出的普通对象 guard（或装着它的结构体 / 元组 / 枚举 / 数组 / 捕获它的闭包）被 `return`、存入围栏外的位置、经 `own` 实参交给被调函数（2026-11-14 裁定）或被围栏外存活的闭包捕获；`@safe` 不豁免（M-K3-08；2026-10-28 B6c 登记，按落地批次计划 §7 码号规则取 E02xx 最大号之后） |
| `E0228` | `E0228_DROP_HOOK_ILLEGAL` | E | 现行 | R08 §3.4 | 名为 `drop` 的成员位置或形状非法：只有固有 `impl` 上的 `fn drop(own self) -> void` 是析构钩子；固有 `impl` 里形状不对（只读 / `mut self`、带额外参数、返回非 `void`、没有 `self`、钩子自己带类型形参 `fn drop<U>(own self)`，2026-11-16 台账 `D121` ②）、`trait` 里的 `drop`（声明与带默认体）、`impl Trait for X` 里的 `drop` 一律报本码。自由函数 `drop` 不是成员，按普通调用，不报（2026-11-05 R8 裁定 R5-A；2026-11-15 用户裁定码与范围，台账 D115） |
| `E0229` | `E0229_YIELD_IN_RESTRICTED_BLOCK` | E | 现行 | R04 §5.3、R01 §6.2 | `yield` 出现在 `mask [...] { ... }`、`uncheck (...) { ... }` 或 `rcheck (...) { ... }` 词法块内部（防止将调用方循环体拖入受限围栏，2026-12-14 `P-23b v1.2` `P23b-Q5` 落地） |
| `E0301` | `E0301_REDUNDANT_HANDLE_NULLABLE` | E | 现行 | R02 §8 | `handle? T` 弱柄冗余可空（已实现）；`handle(own)? T` 是合法的可空主柄，不报本码（`P20-R1`） |
| `E0302` | `E0302_NULLABLE_DYN` | E | 现行 | R02 §8 | `dyn P?`（已实现） |
| `E0303` | — | E | 退役 | R02 §8 | 2026-11-24 `P-35` 拍板、`S2.3-1b` 落地退役：Arena 品牌系统已删除，`'a` 记号在词法层直接报 `E0105` 并提示删去品牌；码号不复用；最后全名入 §3 退役名 |
| `E0304` | `E0304_NESTED_REF_CTOR` | E | 现行 | R02 §8、R02 §6 | 源码写出的非 `raw` 引用构造器直接嵌套，或非 `raw` 引用构造器的直接内层为 `T?`（含分组、别名展开后；2026-11-09 R15 台账 D25；已实现）；`raw` / `raw(mut)` 允许直接内层为另一引用构造器与加括号 `(U?)`（裸写 `raw U?` 告警 `W0304`），但直接内层为 `dyn Trait` 或栈 `fn(...)` 报本码（`P-02 v3.2` `R-1 = A`，2026-12-11 `FFI-1` 落地）；P-20 新增的同类形态（`P20-R1`、`R6`，2026-11-11）：`handle(own) T?`；外层 `?` 加在 `borrow` / `borrow(mut)` 上（`borrow? T`、`borrow(mut)? T`，含分组与别名展开）——引用构造器外层 `?` 仅对 `heap`、`gc`、`handle(own)`、`raw`、`raw(mut)` 合法（`P-35`，2026-11-24 拍板，`S2.3-1b` 移除 `arena('a)`）；`gc(weak) dyn Trait` / `gc(weak) fn(...)` / `gc(weak) T?` 同报本码（2026-11-27 Wave 2 Q5） |
| `E0305` | `E0305_NESTED_REF_CTOR_IN_INSTANTIATION` | E | 现行 | R02 §8 | 泛型实例化后出现非 `raw` 引用构造器直接嵌套、非 `raw` 引用构造器的直接内层为 `T?`（或经无约束泛型别名代入视图、`gc(weak) dyn` / `gc(weak) fn`、`raw dyn` / `raw fn` / `raw` 代入视图如 `CP<str>`，`P-02 v3.2` `R-1 = A`，2026-12-11 `FFI-1` 落地）、或外层 `?` 撞上禁止外层可空的构造器（`borrow? T`、`borrow(mut)? T`，以及无约束泛型外层 `T?` 代入内建可空的 `gc(weak) U` 等，2026-11-27 Wave 2 Q5），报在实例化点（2026-11-09 `D25`、`P20-R1`/`R6`、`S2.2-1` `D88`；2026-11-22 `P-33` 明确留用范围：承担无约束泛型类型别名展开如 `Opt<borrow S>` / `HB<S?>` / `HB<heap U>` / `HB<str>` / `CP<str>` 与泛型外层 `T?` 实例化违例；带 `Boxable` / `NonView` 约束的泛型结构体/函数改报 `E0515`） |
| `E0306` | `E0306_NEW_REDUNDANT_HEAP_BOX` | E | 现行 | R08 §2.2 | `new heap own p`，`p: heap T`（已实现） |
| `E0307` | `E0307_NEW_NOT_CONSTRUCTIBLE` | E | 现行 | R01 §2、R05 §6 | `new` 作用于弱引用 / `borrow` / `raw` 类型头（已实现） |
| `E0308` | `E0308_NEW_UNKNOWN_OPTION` | E | 现行 | R01 §2、R05 §6、C01 §6.4 | 未知 `new(...)` 选项或对不接受选项的类型头写选项（S2.1 落地：当前只有 shared 头接受 `level`）；`new handle(own) T { ... }` 冗余写法同报本码（提示直接写 `new handle T`，其静态类型为 `handle(own) T`；P-20 §2.2，随 S2.2-2 落地） |
| `E0309` | `E0309_NEW_STACK_REQUIRES_FILL_ARRAY` | E | 现行 | R10 §2 | `new stack` 操作数不是 `[n]T { fill: v }`（S2.1 落地） |
| `E0310` | `E0310_NEW_STACK_ELEMENT_NOT_PLAIN` | E | 现行 | R10 §2 | `new stack` 元素需要析构或含视图（S2.1 落地） |
| `E0311` | `E0311_DECL_TYPE_NOT_VISIBLE` | E | 现行 | R01 §1 | 声明的结果类型不在本行可见（已实现） |
| `E0312` | `E0312_LITERAL_TYPE_UNDETERMINED` | E | 现行 | R02 §1 | 没有自然型的字面量（`null`、空数组字面量 `[]` 及含此类无约束元素的容器等）无任何类型约束（已实现；`G-41` 2026-11-26 裁定：无约束数值字面量取自然型 `i64` / `f64`） |
| `E0313` | `E0313_LITERAL_OUT_OF_RANGE` | E | 现行 | R02 §1 | 字面量超出目标类型范围或不能精确表示（规范已落地，编译器待补，台账 `D129`）；类型集约束形参 `T` 上的字面量对每个候选逐个判，越界报本码并点名候选（2026-11-16 台账 `D86`，R03 §3） |
| `E0314` | `E0314_CONSTRUCT_INIT_MISMATCH` | E | 现行 | R02 §2 | 构造初始化项与构造头种类不符（规范已落地，编译器待补，台账 `D123`） |
| `E0315` | `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` | E | 现行 | R02 §1 | 构造头不可构造（`str` / `void` 等）（规范已落地，编译器待补，台账 `D123`） |
| `E0316` | `E0316_NAME_SHADOWS_OUTER_NAME` | E | 现行 | R05 §4 | 内层名字与可见的外层名字同名（已实现）；导入路径的首段（`import geo.shapes` 的 `geo`）也是可见的模块名（2026-11-10 台账 D47，已实现） |
| `E0317` | `E0317_DUPLICATE_NAME` | E | 现行 | R05 §1、R05 §4、R03 §1 | 同一作用域内模块 / 类型 / 值声明同名（含同名的两个自由函数、类型（2026-11-10 台账 D49 ②，已实现），同一作用域内重名的值绑定与形参、同一模式里重名的绑定（台账 D49 ①，用户 2026-11-10 裁定，已实现），两次成员导入引入同名项，导入路径的首段与同层声明同名（台账 D47）；末段相同而路径不同的两个模块可同时导入，不在此列，2026-11-10 台账 D43）；同一 `struct` 的字段名与方法名共享成员命名空间，`impl` 处重名（2026-11-09 R15 台账 D28，已实现）；亦含 impl 目标模式一阶可统一（含 occurs check、isize/usize 同义）判重叠：固有↔固有同成员、同 trait 同目标头、同名算符、trait 成员双提供者（2026-11-04 P-24 扩充）；用户名义类型声明与所实现 trait 的任一 `@builtin(builtin_default)` 成员同名之固有方法（不论签名异同，如 `Display.to_string`、`FmtWrite.write_char`，2026-12-15 `P-06 v2.2` `P06-2` 扩充）；配对模块中 `.jn` 重述 `.jni` 已声明的无体声明（`struct` / `enum` / `error` / `trait` / `type`、顶层 `const` / `static`、`impl` 关联常量或 `impl` 关联类型绑定 `type Name = Type`，不论内容或类型是否一致）一律同报本码（2026-11-26 用户裁定，台账 D264；2026-12-16 前端重构 `R1-2` Q4=4A 扩至全部无体声明，取代 `D196`/`D197`/`D211`；2026-12-18 `R2a` Q5=5A 扩至配对 `impl` 关联类型绑定） |
| `E0318` | `E0318_GENERIC_ARGS_ON_MODULE` | E | 现行 | R05 §4 | 泛型实参附着在模块路径段（已实现首段） |
| `E0319` | `E0319_PATTERN_SHAPE_MISMATCH` | E | 现行 | R01 §4；R03 §2 | 位置模式套具名字段变体、字段模式套元组变体、位置模式个数不符（2026-10-25，规范已落地；穷尽语义 2026-10-30 移交 E0337）；被匹配值的静态类型就是结构体 `R` 时，`is` / `match` 里的裸 `R` 与空记录 `R {}` 是恒成立的类型测试，同报本码（2026-11-16 台账 `D82`，R01 §4）；`dyn Trait` 向下转型只支持 `Concrete(v)`，写记录形态 `Concrete { .. }` 报本码（台账 `D92`；在 `dyn Trait` 上写限定枚举 / 错误变体模式归 `E0345`，台账 `D242` Q2） |
| `E0320` | `E0320_REFUTABLE_PATTERN_IN_VAL` | E | 现行 | R01 §1 | `val` 中使用可反驳模式（2026-10-25，已实现） |
| `E0321` | — | E | 退役 | R11 §4（已退役） | 2026-11-24 `P-35` 拍板、`S2.3-1b` 落地退役：Arena 品牌系统已删除，不再存在品牌名义失配；码号不复用；最后全名入 §3 退役名 |
| `E0322` | `E0322_ARENA_REF_OUTLIVES_DOMAIN` | E | 现行 | R11 §4 | 返回或存入更长寿位置（`mut` 形参、`heap`/`handle`、外部容器、逃逸闭包）的 `arena` 指针（或局部结构体/元组/数组字面量复合值）溯源于当前函数局部 `val`/`var` 绑定的 `BumpArena`，且该 `BumpArena` 在函数内全程未被 `own` 移出（出口必然销毁）；**`@safe` 不可豁免**（2026-10-25；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地） |
| `E0323` | `E0323_ARENA_MUT_NON_TRIVIAL` | E | 现行 | R11 §4、§6；R08 §3.5 | `arena(mut) str`，以及 `arena str` 调 `.get_mut()`（任意位置，`G-53`，2026-12-07 拍板）（裁撤冻结 `Vec` 与非平凡对象后，`ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`，只剩 `arena str` 恒只读；P-07 §3.3.3，2026-11-22 合入） |
| `E0324` | `E0324_ARENA_WRITE_THROUGH_READONLY` | E | 现行 | R11 §4；R08 §3.5 | 经只读 `arena T` / `arena []T` 写字段、写元素、调用 `mut self` 方法或调 `.get_mut()?`（`arena str` 调 `.get_mut()` 统一报 `E0323`），把 `arena T` / `arena []T` 当作可写版使用，或经任意 Arena 指针的 `.get()?` 作位置调用左值前缀（`p.get()?.f = v`，`G-53`，2026-12-07 拍板）（2026-10-25；P-07 §3.3 补切片，2026-11-22 合入） |
| `E0325` | `E0325_ARENA_BORROW_OF_TRIVIAL` | E | 现行 | R11 §4、§6 | 从平凡 arena 对象取视图 / 借用（如内联数组切片、`for` 元素借用；读字段一律复制，2026-10-25；原整段 `arena(mut) []T` 禁 `mut` 交出规则已随 `P-38` Q13 退役，由 `get_mut()? -> mut []T` 一等独占切片取代，2026-12-04） |
| `E0326` | `E0326_RCHECK_MUT_BORROW` | E | 现行 | R12 §5 | `rcheck` 围栏内把借用绑定写成 `borrow(mut) T`（围栏只产生读借用，2026-10-25）；`mut g: borrow T` 形参的写授权问题报 `E0106`（`P20-R8`），不归本码 |
| `E0327` | `E0327_ARENA_TYPE_NOT_STORABLE` | E | 现行 | R11 §6 | 具体类型（含 `BumpArena` 泛型方法的具体实参、含视图字段的具体值类型及泛型别名展开后的具体非 `ArenaStorable` 类型）作为 arena 对象或其切片元素不满足 `ArenaStorable`（需要析构、含 `gc` 内容或视图；2026-10-25；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地：泛型缺约束与泛型实参违例改报 `E0515`，具体类型维持本码；`E0305` 例外仅限无约束泛型别名在 `arena T` / `arena(mut) T` 对象位代入视图或含视图字段的类型如 `AP<str>`、`AliasArena1<ViewS>`，`arena []T` / `arena(mut) []T` 元素位代入如 `AS<str>`、`AS<ViewS>` 仍报本码，见 R02 §8、`G-45`，2026-11-28） |
| `E0328` | `E0328_ARENA_VIEW_ESCAPES_CALL` | E | 现行 | R11 §4.2；R09 §3.3、§3.4 | 从 arena 派生的视图（来源为借用绑定或直接访问的域所有者，均为局部令牌）经返回或 `mut` 去向逃出所在函数（D6-a′，M-K1-10；2026-10-28 B6b 改义，原名入 §3 退役名） |
| `E0329` | `E0329_ARENA_ACCESS_UNPROVEN` | E | 现行 | R11 §4 | 在无 `@safe("…")` 覆盖下直接访问 `arena` 族指针（字段读/写、非内建方法调用、显式 `*p`/`*s`、切片下标 `s[i]` 与 `for x in s`、`mut` 实参、闭包 `mut` 捕获）；改写为 `get()?` / `get_opt()` / `get_mut()?` / `set(v)?`，或加合法 `@safe("非空理由")` 放行并受运行期校验与 `ARENA_STALE_ACCESS` 保护（2026-10-26 abort 盘点 R8；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地） |
| `E0330` | — | E | 退役 | R11 §4.1（已退役） | 2026-11-24 `P-35` 拍板、`S2.3-1b` 落地退役：Arena 品牌系统与 `narrow_to()` 已删除；码号不复用；最后全名入 §3 退役名 |
| `E0331` | `E0331_REDUNDANT_ARENA_NULLABLE` | E | 现行 | R02 §8、R11 §4 | `arena? T` / `arena(mut)? T` / `arena? []T` / `arena(mut)? []T`：arena 指针已内建 `null`，再叠加 Option 冗余（2026-10-26；`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌）；可空主柄 `handle(own)? T` 合法（`P20-R1`，不触发本码也不触发 `E0301`） |
| `E0332` | — | E | 退役 | R11 §1（已退役） | 2026-11-24 `P-35` 拍板、`S2.3-1b` 落地退役：Arena 品牌系统已删除，struct 持有多个 `BumpArena` 字段不再受品牌字段上限约束；码号不复用；最后全名入 §3 退役名 |
| `E0333` | — | E | 退役 | R11 §4（已退役） | 2026-11-24 `P-35` 拍板、`S2.3-1b` 落地退役：Arena 品牌系统已删除，不再存在品牌宿主写一次三件套约束；码号不复用；最后全名入 §3 退役名 |
| `E0334` | — | E | 退役 | R11 §4（已退役） | 2026-11-24 `P-35` 拍板、`S2.3-1b` 落地退役：Arena 品牌系统已删除，不再存在品牌宿主禁止部分解构约束；码号不复用；最后全名入 §3 退役名 |
| `E0335` | `E0335_TREE_ONLY_IN_NON_TREE_STORAGE` | E | 现行 | R12 §5.3；C01 §3、§7.1；R03 §4.2 | `TreeOnly` 值（guard、冷 `Fiber` 及含它们的类型）进入非树宿主（R06 §9（A12） 受限宿主表：句柄载荷、`gc` 对象、`shared` 载荷、`@tls static`、`LocalChannel`、完成信源对），或被擦除为 `heap dyn` / `gc dyn` / `heap fn` / `gc fn`；`@safe` 不豁免；句柄载荷与 `gc` 对象按类型位置判（`D301`）（M-K4-03、M-K5-03；2026-10-28 B6c 改名，原名入 §3 退役名）（已实现；`R13`/`C01` 侧子分支随对应卷状态） |
| `E0336` | `E0336_MISSING_EXPLICIT_RETURN` | E | 现行 | R01 §1 | 非 `void` 具名函数与多行闭包存在未显式 `return expr` 的控制流出口（R6-F1；2026-10-30 S1.1） |
| `E0337` | `E0337_NON_EXHAUSTIVE_MATCH` | E | 现行 | R01 §4 | `match` 缺分支未穷尽：枚举缺变体、可空/结果只覆一侧、bool 缺值、不可枚举类型无 `_` 通配或不可反驳绑定；守卫臂不计入穷尽（S1-4，2026-10-29，自 E0319 拆出） |
| `E0338` | `E0338_GUARD_ELSE_NOT_DIVERGING` | E | 现行 | R01 §3 | `guard … else {…}` 的 `else` 块按 S1-6 语法级终止性判定不发散（必须 `return`/`raise`/`break`/`continue`/`never` 调用等终止）（2026-10-30 补充裁定 S1-6 第 2 条） |
| `E0339` | `E0339_UNKNOWN_MEMBER_OR_METHOD` | E | 现行 | R05 §2、§8；R03 §1.5；R08 §3.5 | 在已知类型上访问不存在的字段、调用不存在的实例方法或关联函数；Arena 指针非白名单位置调用（如 `p.get_opt()?.f = v`，`G-53`，2026-12-07 拍板）；`.jni` `jenny_test` 单行错误断言 `=> err(...)` 指定不存在的错误变体名或含多余路径段（`G-47`，2026-12-07 拍板）；句柄不自动脱壳：对 `handle(own) T` / `handle T` 直接访问 `T` 的字段或方法（`h.id`、`h.m()`）报本码，提示先调 `h.get()?` / `h.get_mut()?`（R08 §2.5、R12 §4，`P20-R4`；2026-11-12 `S2.2-1` 已落地：句柄的成员只有闭集内建方法 `weak` / `get` / `get_mut` / `is_borrowed` / `eq`，`borrow T` guard 透明投射 `T` 的成员，`own self` 经 guard 报 `E0211` 随 `S2.2-2`）；亦含方法/算符调用没有任何 impl 目标模式匹配接收者实例（含部分特化、交换、嵌套、数组、非线性目标；2026-10-31 S1.4b-3 登记，2026-11-04 P-24 扩充）；具名 `error` / `AnyError` 上的 `==` / `!=` 与有序比较 `<` / `<=` / `>` / `>=` 同报（R03 §1不自动合成 `Eq` / `Ord`），与别的未定义算符的类型在同一处判，改用 `x is Lm.A` 或 `match`，建议按实际操作数文本给出（2026-11-16 台账 `D73`、`D137`，用户裁定）；栈借用胖指针 `dyn Trait` / `mut dyn Trait` 不提供任何比较：`==` / `!=` / 有序比较的任一侧是它们即报本码，提示改为比较方法返回值（R03 §1、§2；P-07 附录 B.6；2026-11-18 台账 `D174`，用户裁定）；可空类型 `T?` 一律不满足 `Ord`，任一侧可空的 `<` / `<=` / `>` / `>=` 同报本码，`T?` 的 `==` / `!=` 按内层 `T` 的 `Eq` 判（`T` 不满足 `Eq` 时同报）（2026-11-16 台账 `D142`，R03 §1） |
| `E0340` | `E0340_INVALID_TYPE_QUERY_TARGET` | E | 现行 | R03 §2.2 | `sizeof<T>()` / `alignof<T>()` 作用于无静态定长的类型（`void`/`never`/裸 `dyn Trait`），或 `typeid<T>()` 作用于视图类型（`IsView(T)`）或 `void`/`never`（2026-10-31 S1.4c-2 落地；`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除 `ContainsBrand`） |
| `E0341` | `E0341_TYPE_ID_COLLISION` | E | 现行 | R03 §2.2 | 全构建图存在两个不同规范化类型键产生相同的 64 位 `typeid` 指纹（2026-10-31 S1.4c-2 落地） |
| `E0342` | `E0342_CYCLIC_TYPE_OR_CONST` | E | 现行 | R01 §1、R03 §1 | `type` 类型别名或 `const` 编译期常量声明存在直接或间接循环依赖（2026-11-01 `P-17` 落地） |
| `E0343` | `E0343_TYPE_SET_IN_VALUE_POSITION` | E | 现行 | R01 §1、R03 §1 | 将类型并集（如 `i32` 与 `i64` 并集）、类型集别名（如 `SignedInt`、`Numeric`）、trait 名（如 `Eq`、`Send`、用户 trait）或约束别名（如 `type EH = Eq + Hash`）用于变量、参数、返回值、字段、泛型类型实参、类型查询、`dyn`、固有 `impl`、`for` 目标、`delegate` 等非约束位置；或为类型集别名/约束别名声明泛型形参、在类型并集内写约束别名/trait、在 `+` 组合内写具体值类型；**全部 9 项内建自动标记特征（`NonView`、`Boxable`、`ArenaStorable`、`TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync`、`FfiSafe`）不含方法表，禁止用作 `dyn` 特征对象（如 `dyn NonView`、`dyn ArenaStorable`、`dyn Send`、`dyn FfiSafe`，2026-11-22 `P-33` Q5；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）**（2026-11-01 `P-17` 落地；2026-11-20 `D224` 补 trait 名、`P-32` #5A 补约束别名） |
| `E0344` | `E0344_NON_CONST_EXPR` | E | 现行 | R01 §1、R03 §3、R19 §2、§3、§4 | `const` 声明类型不满足可回填值域 `(TrivialCopy ∧ ¬IsView) ∨ literal`、`const` 初值、定长数组长度 `[N]T`、受控常量泛型实参、`const { ... }` 捕获外层运行期绑定或 `@spin if` 编译期条件不是合法常量表达式（含运行期局部变量/形参、直接调用非 `const` 函数、未知 `spin.<名>` 属性、与 `spin.*` 封闭候选集外字符串字面量比较、未覆盖宿主/三元组求值 `spin.*`、以及不经 `const fn` / `const { ... }` 的直接标量常量表达式整数除零/溢出/移位越界/负数数组长度）（2026-11-01 `P-17` 落地；2026-12-12 `S3-Spin-1` 按 `P-30 §3.8.2` 扩充 `@spin if` 条件；2026-12-13 `S3-Spin-3` 明确与 `E0355_SPIN_EVAL_ERROR` 分界） |
| `E0345` | `E0345_TYPE_MISMATCH` | E | 现行 | R02 §1；R01 §4；R03 §1、§2、§3；R05 §2；R08 §2.3 | 赋值、实参、返回、构造字段、条件、二元操作数、蓝图错误断言或模式类型头的类型不兼容（2026-11-02 `S1.6` 落地）；`.jni` `jenny_test` 单行断言 `=> err(...)` 左侧非可失败结果、操作数非错误类型或目标错误不在左侧返回错误域内（R05 §2.1，`G-47`，2026-12-07 拍板）；模式类型头按声明身份（展开别名后）与被测值静态类型比较，含显式泛型实参不符、`AnyError` 配非错误变体、错误联合（如 `E1` 与 `E2` 组成的错误联合）的 `err(...)` 配联合外变体、裸类型形参 / 类型集形参直接匹配结构 / 变体模式、`dyn Trait` 上写限定枚举 / 错误变体模式、`handle` / `handle(own)` / `borrow`（含嵌套在 `some(...)` / 变体载荷内）及 vNext `gc` / `shared` / `raw` 壳直接匹配结构 / 变体模式、异型 `heap Other` 配 `Node { .. }`（2026-11-26 台账 `D242` Q1–Q4）；主柄 `handle(own) T` 与弱柄 `handle T` 互入（无隐式退化，修复提示写 `.weak()`；反向同样不成立；P-20 §2.3，随 S2.2-1 落地）；栈 `dyn Trait` / `mut dyn Trait` 值进入非 `dyn` 位置（具体类型、标量、`T?`、元组 / 数组 / 切片、`fn`、类型形参等；R02 §1，2026-11-18 台账 `D174`）；`arena str` 与 `str`/字面量（及 `arena []T` 与 `[]T`、`arena T` 与 `T`）或 `gc T` 与 `T`（Wave 2 Q4）混写 `==`/`!=` 同报本码，修复提示引导显式解引用（`p.get()? == "x"` 或 `*p == "x"` / `*a == *b`；P-07 §3.3.2，2026-11-22 合入）；对内建可空指针（`arena` 族、`handle T`、`gc(weak) T`）写 `is null` / `match` 的 `null` 臂报本码并提示改用 `== null` / `!= null`（`G-40`；2026-11-27 Wave 2 Q5）；经 `arena` 胖指针字段或切片下标路径不可可空窄化（按未窄化 `T?` 报本码，`@safe` 不豁免；`R11 §4` 第 ① 类）；`arena` 指针或 `gc T`（Wave 2 Q6）调用与内建方法闭集同名的方法时实参类型不符报本码（个数不符报 `E0346`），若内层 `T` 存在同名方法则附 `(*p).m(...)` / `(*g).m(...)` 改写提示（`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）；对 `*gc_dyn` 解引用同 `*heap_dyn` 报本码（Wave 2 Q3）；具体关联类型投影 `Host.Name` 存在多个同名关联类型 `impl` 产生歧义无法归一时，于声明 / 类型位同报本码（R03 §1，2026-11-26 用户决策 Q1 选 A，台账 D266）；类型集约束形参上经 `T` 调用的方法 / 关联函数各候选签名不一致，或表达式位置直接访问同名字段各候选字段类型不一致（R03 §3，`D298` / `G-46`，2026-11-28 / 2026-12-02） |
| `E0346` | `E0346_ARG_COUNT_MISMATCH` | E | 现行 | R02 §1 | 调用实参个数与签名形参个数不符，或显式泛型实参个数与泛型形参个数不符（R14 §1.5.1）（2026-11-02 `S1.6` 落地）；`arena` 指针调用与内建方法闭集同名的方法且个数不符时同报本码，若内层 `T` 存在同名方法则附 `(*p).m(...)` 改写提示（`P-35`，2026-11-24 拍板，`S2.3-1d` 落地） |
| `E0347` | `E0347_UNDECLARED_NAME` | E | 现行 | R05 §4 | 值位置的名字在可见作用域中找不到（2026-11-02 `S1.6` 落地）；类型 / 构造位置的未声明裸名同样报本码，外部类型须经已导入模块限定（2026-11-09 R15 台账 D29，由 resolver 报）；值位置与类型 / 构造位置都允许导入路径的完整限定（`geo.shapes.area()`，2026-11-10 台账 D43）；蓝图可用的模块上，导入处（`import std.io.{nope}`、`import std.nope`）、模块限定引用（未知成员、没导入的路径、函数当类型、类型当值）、单独的模块名或模块路径出现在值 / 类型位置都报本码（2026-11-10 台账 D48、D55，由 resolver 报）；管道占位 `_` 出现在右侧调用顶层实参位以外（2026-11-09 R15 台账 D34）；有清单的包里 `import` 的首段既不是内置 `std`、也不是本包 `[dependencies]` 声明的别名、也不是本包自己的模块（含传递依赖、绕过局部别名写被调包内部 `module` 名、声明了本地 `path` 但路径无效的依赖别名）也报本码；别名下不存在的成员 / 子模块同报（2026-11-11 `S2.1c T3b`，台账 D60，用户裁定 R2） |
| `E0348` | `E0348_TYPE_NOT_PROVABLE` | E | 现行 | R02 §1、R08 §3.5 | 值位置的表达式类型在检查器现行建模下推不出（证明义务无法满足）；程序已有其他诊断或特性未放开时不重复报（2026-11-02 `S2.1b-3` 落地，码号 S1.6 预留后由本切片分配）；亦覆盖非 `PlaceCall` 白名单的句柄内建方法（`weak`、`is_borrowed`）或非句柄且非 Arena 接收者的方法调用作位置调用左值前缀（`.name()?`，如 `h.weak()?.f = v`、`s.foo()?.f = v`，`G-50`，2026-12-02 拍板） |
| `E0349` | `E0349_ITER_CALL_NOT_VALUE` | E | 现行 | R01 §6.2 | `iter fn` 调用（内建与用户自由/固有方法）不是值、无类型：仅允许直接作借用 `for ... in <iter-call>`、消费 `for own ... in own <iter-call>` 迭代源或惰性管道左端流源；赋给绑定、裸表达式语句、实参、链式调用、括号或条件包裹一律拒绝（2026-11-04 `P-23` 落地；2026-12-14 `P-23b v1.2` 扩至用户 `iter fn` 与消费迭代） |
| `E0350` | `E0350_AMBIGUOUS_MODULE_NAME` | E | 现行 | R05 §4 | 末段相同、路径不同的两个模块同时导入（`import geo.shapes` 加 `import ui.shapes`）后，值位置或类型 / 构造位置只写末段的引用（`shapes.area()`、`shapes.Point`）有歧义；一个导入路径的首段与另一个导入的末段同名时，以这个名字开头、又没有沿导入路径写完整的引用同样有歧义（2026-11-10 台账 D51），须写到能区分为止（`geo.shapes.area()`）；两个模块同时导入本身不报错（2026-11-10 S2.1b-4 台账 D43 用户裁定落地） |
| `E0351` | `E0351_OPT_CHAIN_METHOD_CALL` | E | 现行 | R01 §2 | 可选链 `?.` 的左侧是 `T?`（含 `T? ! E` 先传播得到的 `T?`）时只支持字段访问 `p?.field`，后面不能接调用 `p?.m(...)`（也不能接字段里的函数值调用 `p?.f(x)`）；左侧是 `T ! E` 时 `?.` 是“先传播再访问成员”，字段与方法都可（台账 D96，不报本码）；`p` 可空时先判空再调：`if p != null { p.m(...) }`、`match p { null -> … some(q) -> q.m(...) }`，或 `(p ?? default).m(...)`（2026-11-12 `S2.1c` T6，决策 `R5c`，台账 D54；此前落入笼统的 `E0348`） |
| `E0352` | `E0352_FILL_ELEMENT_NOT_TRIVIAL_COPY` | E | 现行 | R02 §2 | 数组构造 `[N]T { fill: v }` 的元素类型 `T` 不满足 `TrivialCopy`：`fill` 把 `v` 按位复制成 N 份，需要析构（或复制要 `retain`，如 `String`）的元素会在出口各析构一次——重复释放；视图元素（`[]T`、`str`）按位复制得到同源新视图，不报；填充值的静态类型是 `literal`（静态文本、不带计数，如 `fill: "a"`、`fill: ("a")`、`fill: l`）时 `String` 元素同样不报，按值的类型判、不按表达式形状判（2026-11-16 台账 `D136`，用户裁定）；视图放行经用户 2026-11-16 确认。标在 `fill:` 后面的值上，写明使 `T` 不平凡的具体位置（哪个字段 / 载荷 / 哪层类型，如 “`S` 的字段 `v`：`Vec<i64>` 拥有堆存储”）；泛型定义处没有 `TrivialCopy` 约束的 `T` 按保守假设同样报（R03 §4，声明 `<T: TrivialCopy>` 后放行）；元素类型来自无法解析的外部类型时不报（Q4 不透明）。修法：逐元素写 `[2]S { S { … }, S { … } }`，或先建空容器再逐个放入，或换成可平凡复制的元素类型。`new stack [n]T { fill: v }` 同一要求由 `E0310` 报，不重复。2026-11-16 用户裁定新开码、不并入 `E0314`（台账 `D124`，B 级）；码号取 `E03xx` 下一空号 |
| `E0353` | `E0353_REDUNDANT_GC_WEAK_NULLABLE` | E | vnext | R13 §5、R02 §8、R02 §6 | `gc(weak)? T` 冗余可空（源码与单目标非泛型别名展开报本码，无约束泛型外层 `T?` 代入后报 `E0305`；`gc(weak) T` 已内建 `null` 与 `Default = null`，`entry_idx = u32::MAX`，对齐 `E0301` / `E0331`；2026-11-27 Wave 2 Q5 拍板，`S2.4-0` 登记，随 `S2.4` 落地）（已实现） |
| `E0354` | `E0354_ITER_FN_RECURSION_OR_DEPTH` | E | 现行 | R01 §6.2 | `iter fn` 静态调用图（含 `for` 隐式 `iterate` / `into_iterate` 边）存在直接或间接递归环，或非递归嵌套展开深度超过硬上限 16 层（2026-12-14 `P-23b v1.2` `P23b-Q8` 落地） |
| `E0355` | `E0355_SPIN_EVAL_ERROR` | E | 现行 | R19 §3 | `const fn` / `const { ... }` 编译期求值与纯度违例：外部能力标签（`Net`/`FileSystem`/`Env`/`Process`/`IO`/`Unsafe`）、调用非 `const` 运行期函数或未标 `const` 的内建方法、运行期存储域分配（`new heap`/`gc`/`arena`/`handle`/`shared`/`stack`）、读写全局 `static`、`dyn`/`fiber`/`.await`/`mask`、单次根求值步数超限（`MAX_CONST_STEPS = 1_000_000`）或调用栈深度超限（`MAX_CONST_CALL_DEPTH = 128`）、编译期构造带 `invariant` 结构体断言违例、`const fn`/`const { ... }` 执行期整数溢出/除零/取模除零/`MIN % -1`/移位越界/数组或切片下标越界、编译期调用无 `.jn` 实现体的外部 `const fn`、以及 `const fn` 具体返回类型或 `const { ... }` 结果类型不满足可回填值域 `(TrivialCopy ∧ ¬IsView) ∨ literal`（2026-11-18 `P-30` 拍板 6A；2026-12-13 `S3-Spin-3` 落地，因 `P-23b` 已规划 `E0354` 故顺取空号 `E0355`） |
| `E0501` | `E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE` | E | 现行 | R05 §1、R05 §3 | 通配符导入，或模块缺配对文件（合并旧两义）；扩触发（2026-11-11 `S2.1c T3b`，台账 D60，用户裁定 R1）：同一个包里两个文件声明同一个 `module` 路径、同干 `.jni` 与 `.jn` 顶部 `module` 路径不一致、文件顶部 `module` 头与 `Tapestry.toml` `[modules]` 逻辑名不一致；以及包模式下 `import` 缺少配对 `.jni` 的本包或本地依赖包目标模块（2026-12-16 前端重构 `R1-2` Q6=6A） |
| `E0502` | `E0502_CIRCULAR_DEPENDENCY` | E | 现行 | R05 §3 | 模块依赖环 |
| `E0504` | `E0504_UNEXPORTED_MODULE` | E | 现行 | R05 §3 | 导入未导出的内部模块 |
| `E0505` | `E0505_UNDECLARED_FFI_IMPORT` | E | 现行 | R05 §3、R04 §5 | 源码 `import c "<header>" as <alias>` 所在包缺失 `Tapestry.toml`、`[ffi]` 表未登记 `<alias>`、或 `"<header>"` 未包含在 `[ffi].<alias>.headers` 中（2026-10-31 S1.4b-4 由预留转为现行） |
| `E0506` | `E0506_IMPL_EFFECT_EXCEEDS_TRAIT` | E | 现行 | R03 §1 | 实现方法推导效果集超出 trait 声明包（`allow_effects`）的效果上限（S1.4 已实现，2026-11-01 S1.5 随 `R03` 升格转现行） |
| `E0507` | `E0507_IMPL_PRECONDITION_STRENGTHENED` | E | 现行 | R03 §1 | 实现方法 `requires` 严于 trait 声明（S1.3 已实现：可证明违例才报，2026-11-01 S1.5 随 `R03` 升格转现行） |
| `E0508` | `E0508_IMPL_POSTCONDITION_WEAKENED` | E | 现行 | R03 §1 | 实现方法 `ensures` 未蕴含 trait 声明（S1.3 已实现：可证明违例才报，2026-11-01 S1.5 随 `R03` 升格转现行） |
| `E0510` | — | E | 退役 | C02 Part B（已退役） | 2026-12-06 `P-02 v3.2`（`P02-Q12`）拍板、2026-12-11 `FFI-1` 落地退役：历史预留码 `E0510_UNDECLARED_RT_INTRINSIC` 无人使用，白盒 FFI 桥接由 `[ffi]`（`E0505`）与 `E06xx` 码族取代；码号不复用；最后全名入 §3 退役名 |
| `E0511` | `E0511_IMPL_TRAIT_METHOD_MISSING` | E | 现行 | R03 §1 | `impl Trait for Type` 未满足 trait 要求：抽象方法缺失/签名不符、缺失或编写 trait 未声明的关联类型绑定（`G-38`，2026-12-07 拍板；配对模块中已在 `.jni` 声明的关联类型绑定由 `.jn` 自动沿用，省略不报本码，2026-12-18 `R2a` Q5=5A）、impl 目标解析到非 trait 声明（含约束别名 `impl EH for S`，2026-11-20 `P-32` #5A），或为名义类型显式编写 `impl Hash` / `impl Ord` 而未显式提供配套的 `impl Eq`（或 `@operator("==")`）（S1.3 登记、2026-10-31 S1.4c-3 扩充成组覆写规则并升现行） |
| `E0512` | `E0512_DYN_ERASURE_WITHOUT_IMPL` | E | 现行 | R03 §2 | 具体类型擦除为 `dyn Trait` / `heap dyn Trait` 但没有任何 trait impl 目标模式匹配该实例（S1.3 裁定登记、已实现，2026-11-01 S1.5 随 `R03` 升格转现行，2026-11-04 P-24 改述为实例匹配） |
| `E0513` | `E0513_ORPHAN_IMPL` | E | 现行 | R03 §1、R17 §1 | 包级孤儿规则违例：`impl Trait for Type` 既不在 trait 所属包也不在 type 所属包声明；或对非本包名义类型（含 `ownerPkg = "<builtin>"` 的内建名义类型 `Vec`/`String`/`SlotBuf`/`BumpArena` 等）编写固有 `impl`；或经自定义 `trait`（含默认体、`impl` 写出体或由不带 `@operator("==")` 的固有方法满足的空块）为外部包类型或内建 / 原语 / 非名义类型提供新的 2 参 `@operator("==")`（2026-12-19 P2/`D528`=A 拍板，不影响 `+` 等其余 13 个算符及沿用外部类型既有 `pub` 固有 `@operator("==")` 的空块）；或经类型别名写固有 `impl`（按 `R03 §1.5 IT-1(f)` 先展开类型别名，展开为本包用户名义类型 `struct` / `enum` / `error` 按直接写法现行规则放行、展开为引用构造器报 `E0516`）展开为外包名义类型、内建名义类型或原语 / 切片 / 非名义类型（`i64`/`bool`/`str`/`literal`/`[]T`/`mut []T`/元组/数组/可空/结果/函数/`dyn`，2026-12-08 `D396` 方案 A1 拍板落地）；或用户手写 `impl` 全部 9 项自动派生标记特征（`NonView`/`Boxable`/`ArenaStorable`/`TrivialCopy`/`SharedValue`/`UniqueMove`/`Send`/`Sync`/`FfiSafe`，2026-11-22 `P-33` 扩充，2026-12-11 `FFI-1` 补 `FfiSafe`；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）（2026-10-31 S1.4c-1 升格为现行并扩充覆盖范围） |
| `E0514` | `E0514_INVALID_PACKAGE_MANIFEST` | E | 现行 | R05 §3 | `Tapestry.toml` 清单配置非法（`[package]` 字段非法、`[modules]` 路径不存在或 `vis` 取值不在 `"pub"` / `"pkg"` 内、`[ffi]` 字段/能力名非法或含重复/悬空未使用别名、`[build]` 表含未知键或 `gc_policy` 取值不在 `"cyclic"` / `"rc_only"` / `"forbid"` 内或 `warn_gc_self_cycles` 非布尔等，2026-11-27 `S2.4-0` / `P-04` 补齐；2026-10-31 S1.4b 由 `E0514_PKG_TABLE_IN_NON_ROOT_MANIFEST` 扩充更名）；扩触发（2026-11-11 `S2.1c T3b`，台账 D60）：`[modules]` / `[dependencies]` 表内重复键、两个 `[modules]` 键指向同一文件、`[dependencies]` 别名与本包名或本包模块首段同名、`std` 被绑到别的目录或被用户包的 `module` 首段占用、声明了本地 `path` 的依赖路径不存在 |
| `E0515` | `E0515_TRAIT_BOUND_UNSATISFIED` | E | 现行 | R03 §1、§4、R17 §1、R08 §2.2 | 泛型定义处（容器元素位缺 `NonView`、引用构造器直接内层缺 `Boxable`、`arena T` 缺 `Boxable + ArenaStorable`、`arena []T` 缺 `ArenaStorable`、trait 签名/默认体 `Self` 缺标记超 trait）、泛型函数/类型/内建方法（含 `BumpArena` 切片分配泛型方法）实例化点（含全部泛型类型形参隐式约束 `¬IsExclusiveView`：显式或隐式代入 `mut []T` / `mut dyn` 及含其的复合类型一律报本码，`P-38` Q10，2026-12-04）、用户 trait 标记超 trait 的 `impl` 处（`P-33` Q7-B′ / §9）、关联类型绑定（`D222`）或受约束内建构造（如 `Range<T>` 的 `T: Ord`、`Vec<T>`/`SlotBuf<T>`/`SlotPut<T>` 的 `T: NonView`、`new <域头> own p` 对 `p: heap T` 不写 `*` 因 `heap T` 不满足 `Boxable` 并提示写 `own *p`，2026-11-27 Wave 2 Q11）的类型不满足所需的 Trait 或自动标记约束（含经约束别名展开后的约束与约束别名声明处空集，`P-32` #6A）；针对 `NonView` / `Boxable` / `ArenaStorable` / `¬IsExclusiveView` 给出具体违例原因与改写/约束别名组合提示（2026-11-22 `P-33` + `D231`；`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地）；亦含 impl 目标模式匹配后 impl 形参约束不满足（`S1.4c-1` / `P-24`）；可空类型 `T?` 作 `<K: Ord>` 实参一律报本码，作 `<K: Eq>` / `<K: Hash>` 实参按内层 `T` 判（`D142`） |
| `E0516` | `E0516_IMPL_TARGET_MALFORMED` | E | 现行 | R03 §1.5 | `impl` 目标模式非法：impl 形参未出现在目标中、目标含未声明的名字或关联类型投影、裸 impl 形参或裸泛型类型头作目标、trait impl 目标为裸形参；引用构造器（`heap` / `gc` / `handle` / `handle(own)` / `borrow` 等）作固有 / trait `impl` 的目标统一报本码（`P20-R9`，2026-11-11；2026-11-12 `S2.2-1` 已落地：引用构造器作 trait `impl` 目标报本码，直接写出作固有 `impl` 目标在语法层报 `E0105`，经类型别名展开为引用构造器时在语义层报本码，2026-12-08 `D396` 方案 A1；数组、元组、切片目标按 R03 §1 的现行规定，不在本条范围）（2026-11-04 P-24 登记） |
| `E0517` | `E0517_DROP_ON_SPECIALIZED_IMPL` | E | 现行 | R03 §1.5 | 在特化目标（含具体实参的 impl 目标模式）上编写 `drop` 钩子；`drop` 只允许出现在非泛型 impl 或目标实参全为互不相同 impl 形参（不要求顺序）的 impl 上（2026-11-04 P-24 登记；§10 第 10 项改措辞） |
| `E0518` | `E0518_AMBIGUOUS_ASSOC_FN_CALL` | E | 现行 | R03 §1.5 | 经裸类型头调用关联函数/常量时存在多个目标模式可匹配的候选 impl，期望类型与返回类型均无法唯一选定（2026-11-04 P-24 登记） |
| `E0519` | `E0519_FIELD_NOT_VISIBLE` | E | 现行 | R05 §1.1 | 访问、修改、构造（显式指名或省略无默认值私有字段）、模式解构指名、调用函数类型字段、类型集投影或委托不可见的 `struct` 字段（无修饰符仅声明模块内可见，`pkg` 仅同 `pkg_id` 包内可见，`pub` 全包可见；跨模块 `impl` 与 `pub import` 重导出均不放宽；`P-26`，2026-11-26 落地，台账 D61） |
| `E0520` | `E0520_GC_FORBIDDEN_BY_POLICY` | E | vnext | R13 §11、R05 §3 | 有效策略为 `gc_policy = "forbid"`（全目标传染，含可达依赖模块与单态化实例，P-04 Q7）的范围内出现任何 `gc T` / `gc? T` / `gc(weak) T` / `gc dyn` / `gc fn` 类型或 `new gc` 表达式，或依赖包自身声明 `forbid` 时其源码使用 `gc`（P-04 §3.1/§4.2，2026-11-27 `S2.4-0` 登记，2026-11-28 `S2.4-2` 已实现） |
| `E0601` | `E0601_NOT_FFI_SAFE` | E | 已分配 | C02 Part B、R03 §4 | `import c`、`@export_c`、`extern("C") fn` 签名或 `@repr(C)` 成员使用了不满足 `FfiSafe` 的类型（含 `bool`/`char`/`enum`/`Phantom<T>`），或在 FFI 函数参数/返回位（含泛型代入后）按值出现定长数组 `[N]U`，或按值使用不透明 `extern struct`（`P-02 v3.2` `R-4 = A`；独立签名检查入口 `verify/ffi/ffi_safe.ts` 已在 `FFI-1` 就绪，FFI 声明面于 `FFI-3`/`FFI-4` 接入；泛型 `<T: FfiSafe>` 约束违例走现行 `E0515`） |
| `E0602` | `E0602_EMPTY_REPR_C_STRUCT` | E | 已分配 | C02 Part B | 带花括号的 `@repr(C) struct / union` 无任何字段（不透明前向声明应写无花括号的 `@repr(C) extern struct Name`；待 `FFI-3`） |
| `E0603` | `E0603_CLOSURE_CAPTURES_IN_EXTERN_C` | E | 已分配 | C02 Part B | 将含环境捕获的闭包转换为 `extern("C") fn` 函数指针（待 `FFI-3`） |
| `E0604` | `E0604_ERROR_CHANNEL_IN_EXTERN_C` | E | 已分配 | C02 Part B | `extern("C") fn` 或 `@export_c` 函数签名携带 `! E` 错误通道（待 `FFI-3`/`FFI-4`） |
| `E0605` | `E0605_DUPLICATE_EXPORT_C_SYMBOL` | E | 已分配 | C02 Part B | 同一构建目标内 `@export_c` 导出符号重名，或与运行时 `__jn_*` / `jenny_rt_*` 保留名冲突（待 `FFI-4`） |
| `E0606` | `E0606_INVALID_BITFIELD` | E | 已分配 | C02 Part B | 非 `@repr(C) struct` 使用 `: width` 位域、基底类型非定宽整数（`i8..i64` / `u8..u64` / `isize` / `usize` / `c_*`），或位宽越界（待 `FFI-3`） |
| `E0607` | `E0607_UNADDRESSED_FIELD_BORROW` | E | 已分配 | C02 Part B | 对 `@repr(C)` 位域字段或 `packed` 低对齐字段调用 `ptr_to`/`mut_ptr_to` 或作 `mut` 借用传参（待 `FFI-3`） |
| `E0608` | `E0608_INVALID_REPR_ALIGN_OR_PACK` | E | 已分配 | C02 Part B | `@repr(C, align(N) / pack(K))` 或字段 `align(N)` 参数非正 2 的幂，或违反自然对齐规则（待 `FFI-3`） |
| `E0609` | `E0609_DOMAIN_LOCAL_IN_EXTERN_C` | E | 已分配 | C02 Part B | 转为 `extern("C") fn` 的回调函数推导集含有 `AllocGC`、`AllocHandle` 或 `AccessDomainLocal`（待 `FFI-3`/`FFI-4`） |
| `E0610` | `E0610_AWAIT_IN_UNSAFE_MASK` | E | vnext | R04 §5.3、C01 §1 | 词法 `mask [Unsafe] { ... }` 块内出现 `.await` 挂起点（`P-02 v3.2` `P02-Q11`，2026-12-11 `FFI-1` 已实现；随 `.await` 归 `vnext`） |
| `E0611` | `E0611_UNMASKED_UNSAFE_OP` | E | 现行 | R04 §5.2、§5.3 | 在词法块 `mask [Unsafe] { ... }` 之外执行封闭的底层不安全操作（① `raw`/`raw(mut)` 的 `read`/`write`/`offset`/`byte_offset`、② 内建取址 `.as_ptr`/`.as_mut_ptr`、③ 读 `@repr(C) union` 字段〔待 `FFI-3`〕、④ 调用 `import c` 或 `extern("C") fn`〔后者待 `FFI-3`〕、⑤ 直接调用 `@unsafe_api` 函数/方法），或将 `@unsafe_api` 函数置于值位置退化为普通函数值，或在函数头 `MaskClause` 中书写 `Unsafe`（`P-02 v3.2` `R-2 = A`、`R-2b = A`、`R-2c = (a)`，2026-12-11 `FFI-1` 落地；已实现） |
| `E0612` | `E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT` | E | 现行 | R04 §5.2、R06 §6.1、R16 §2 | 未在 `Tapestry.toml` `[package] allow_effects` 中声明 `"Unsafe"` 的包（含无清单单文件模式）定义附带 `@safe_send`、`@safe_sync` 或 `@unsafe_api` 的类型/函数（`P-02 v3.2`，2026-12-11 `FFI-1` 落地；已实现） |
| `E0613` | `E0613_GC_REF_IN_RAW_MEMORY` | E | 已分配 | C02 Part B、R13 §9 | `std.ffi` 全部 6 个裸槽/裸视图桥接原语（`ptr_write_own<T>`、`ptr_read_own<T>`、`slice_from<T>`、`mut_slice_from<T>`、`borrow_slice<H, T>`、`borrow_mut_slice<H, T>`）的 `T`（含泛型实例化代入后）满足 `MayContainStrongGc(T)`（`P-02 v3.2` `R-5 = A`，待 `FFI-2`） |
| `E0701` | `E0701_AWAIT_OUTSIDE_ASYNC` | E | vnext | C01 §9 | 非 `async fn` 中使用 `.await` |
| `E0703` | `E0703_REENTRANT_BLOCK_ON` | E | vnext | C01 §9 | Continuation 内重入 `block_on` |
| `E0704` | `E0704_CROSS_DOMAIN_SEND` | E | vnext | R06 §6.2、C01 §5、§9 | 跨域传递不满足 `Send` 的数据 |
| `E0705` | `E0705_LOCK_ACROSS_AWAIT` | E | vnext | C01 §8.1、§9 | 守卫跨 `.await`，或临界区闭包体内 `.await` |
| `E0706` | — | E | 退役 | C01 §7.2、§9 | 2026-10-29 F9 拍板、2026-11-22 G-04 落地退役：`ThreadLocal<T>` 仅经非 async 闭包访问且返回值禁视图（`E0709`），`@tls static` 在 `WorkStealing` 由 `E0704`（`AccessDomainLocal`）全拦、在 `StrandSerial` 随域迁移且绑定只读，借用跨 `.await` 不可达；码号不复用；最后全名入 §3 退役名 |
| `E0707` | `E0707_REENTRANT_LOCK_ACQUIRE` | E | vnext | C01 §8.1、§9 | 静态可证的同锁重入 / 读→写升级 |
| `E0709` | `E0709_MASKED_LOCK_ESCAPE` | E | vnext | C01 §8.2、§9 | 守卫 / 许可 / 临界区借用逃逸出 `mask [Lock]` 或临界区 |
| `E0711` | `E0711_UNPROVEN_BOUNDS_CONTAINMENT` | E | 现行 | R04 §5 | `uncheck` 围栏内访问未证明在界内 |
| `E0713` | `E0713_DOMAIN_BOUND_IN_THREAD_LOCAL` | E | vnext | R06 §6.3、C01 §7.2、R13 §9 | `ThreadLocal<T>` 的 `T` 含域绑定类型（`gc`、`gc(weak)`、`handle(own)`、`handle`、`arena` 等；2026-10-26 由“托管引用”放宽；`handle(own) U` 入 `DomainBound`，`P20-R7`） |
| `E0714` | `E0714_LOCAL_SLOT_SAME_KEY_REENTRY` | E | vnext | C01 §7.2 | 对同一 `FiberLocal` / `ThreadLocal` 键的冲突嵌套访问（`read` 内 `write`、`write` 内任意访问）经摘要可证时编译期拒绝；判不了的由槽状态在运行期检出 `RUNTIME_BORROW_VIOLATION`（M-K2-11、M-CD-06；2026-10-28 B5 落地） |
| `E0801` | `E0801_IMPURE_SPEC_EXPR` | E | 现行 | R01 §3.1、R05 §2.2 | 循环 `invariant` / `decreases` 或函数 `decreases` 规约表达式含副作用（赋值/复合赋值、`drop`、控制流跳转、堆/域分配、`mut`/`own` 实参、调用含 `mut`/`own` 形参或非空 `EffectSummary` 的函数、间接调用未知函数值）或误用仅限函数 `ensures` 的 `result` / `old(...)`（`P-41` `P41-Q6`，2026-12-13 `FVM-1` 落地；已实现） |
| `W0201` | `W0201_GUARD_ESCAPE` | W | 现行 | R12 §5 | 句柄 guard（经弱柄、临时、函数返回等无法词法判定主柄位置的 guard；主柄位置锁能判的走 `E0202`）被 `return`、存入更长寿的树形结构、经 `own` 实参交给被调函数（2026-11-14 裁定）、被闭包捕获或跨 `.await` 存活；**可由 `@safe("…")` 消除**。`rcheck` guard 逃出围栏块是错误 `E0227`（C-68、M-K8-01；2026-10-28 B6c 落地） |
| `W0202` | `W0202_FLOW_IMPL_WIDENED` | W | 现行 | R04 §5.1；R09 §4.1 | 上游 `FlowImpl` 的边集相对上次构建扩大，提示可能影响下游；只是提示，失效由缓存依赖键保证（M-K1-06；2026-10-28 B3 落地，规范已落地，编译器待补，台账 `D130`）；**`@safe` 不可消** |
| `W0203` | `W0203_REDUNDANT_OWN` | W | 现行 | R08 §2.1、§3.1、R01 §6.2 | 多写的 `own`：`own` 只作用于具名位置上的 `NeedsDrop` 值或未定泛型 `T`；写在 `TrivialCopy`、视图或临时值（字面量、构造表达式、调用返回值，以及消费式 `iter fn` 中对 `TrivialCopy`/视图/右值临时值写外层 `yield own`）上是空操作——值照常复制或原地构造，具名位置仍是 `Alive`、之后照常可用；不影响 `jenny check` 退出码（2026-11-15 用户裁定 D114；规范已落地，编译器随 `T-20261115-own-callsite-d114-d115` 落地；2026-12-14 `P-23b v1.2` 补 `yield own` 规则）。`mut` 实参传给 `own` 形参、`own` 实参传给非 `own` 形参不属于本码，仍是 `E0211`；**`@safe` 不可消** |
| `W0204` | — | W | 退役 | R11 §4 | 2026-11-24 `P-35` 拍板、`S2.3-1d` 落地退役：废除品牌系统后 `arena` 指针正常可跨函数返回/存储（默认轨访问经 `get()?` 校验、直访经 `@safe` 放行并受 `ARENA_STALE_ACCESS` 兜底），不再发逃逸警告；局部 `BumpArena` 出口必然销毁仍报 `E0322`；码号不复用；最后全名入 §3 退役名 |
| `W0301` | — | W | 退役 | R02 §6、R02 §8 | 2026-11-09 R15 台账 D25 用户裁定退役：`heap T?` / `gc T?` / `gc(weak) T?` / `handle T?` / `arena T?` / `borrow T?`（含分组 `(T?)`）不再是警告，一律报 `E0304`（源码写出）或 `E0305`（泛型实参代入后）；码号不复用；最后全名入 §3 退役名。P-20 的 `handle(own) T?`、`borrow? T` 同按 `E0304` / `E0305`，不复活本码（`P20-R1`、`R6`） |
| `W0302` | `W0302_NONCANONICAL_SHARED` | W | 现行 | R02 §8 | `shared(readonly) T` / `shared Atomic<T>` 非规范形（已实现）；**`@safe` 不可消** |
| `W0303` | `W0303_NEW_STACK_CONSTANT_LENGTH` | W | 现行 | R10 §2 | `new stack` 长度为编译期常量（S2.1 落地）；**`@safe` 不可消** |
| `W0304` | `W0304_AMBIGUOUS_NULLABLE_ELEMENT` | W | 现行 | R04 §1、R02 §8 | 切片（`[]u8?`、`mut []u8?`、`mut []? u8?`）/ 定长数组 / 数组构造头的直接元素，或原生指针（`raw u8?`、`raw(mut) u8?`、`raw? u8?`、`raw(mut)? u8?`，`P-02 v3.2` `R-1 = A`，2026-12-11 `FFI-1` 扩充）的直接内层目标由后缀 `?` 直接产出；含义不变（元素/内层目标可空），**`@safe` 不可消**（P-27 / `P-38` Q1，解析器直接发） |
| `W0305` | `W0305_UNUSED_VALUE` | W | 现行 | R01 §2 | 丢弃型表达式语句 `*e`（含语句位块尾）：自动分号常把上一行被换行截断的乘法 `*` 变成独立的前缀解引用语句；是否处于丢弃位依赖外层上下文，属语义检查（P-28 附录 C `R1`）；**`@safe` 不可消** |
| `W0306` | `W0306_ARENA_MUT_SLICE_NARROWING` | W | 现行 | R11 §6 | `arena(mut) []T` 窄化为只读 `arena []T`，或经 `*s` / `for x in s` / `s.get()?` / `s.get_mut()?` 借出只读 `[]T` 视图，提醒只读视图不排除其他可写副本写入（P-07 §3.3.2，2026-11-22 合入；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）；**可由 `@safe("…")` 消除** |
| `W0307` | `W0307_UNUSED_SAFE_ATTR` | W | 现行 | R16 §2 | 函数或语句上的 `@safe("…")` 标注覆盖范围内既未放行任何 `E0329` 也未消除任何可消除警告（`W0201` / `W0306`），防止过期申明残留在代码与审计报告中（P-07 §3.4.4，2026-11-22 合入；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）；**`@safe` 不可消** |
| `W0308` | `W0308_GC_POTENTIAL_STRONG_CYCLE` | W | 现行 | R13 §11、R12 §5.3 | 单态化强引用类型图 $G_S = (V, E_{\text{gc}} \cup E_{\text{own}})$ 含至少一条 $E_{\text{gc}}$ 边的强连通分量警告：`gc ↔ handle(own)` 跨界强环在**全部 `gc_policy` 档位**均触发（无法被托管堆后备追踪打断，P-04 附录 C Q8）；纯 `gc` 强环（含 `gc fn` 强捕获、`gc dyn` 擦除及同构自递归类型）在 `gc_policy = "rc_only"` 下触发（自递归提示可通过 `[build] warn_gc_self_cycles = false` 或 `--allow-gc-self-cycles` 静默，P-04 §3.3 / Q4-A）；**`@safe` 不可消**（2026-11-27 `S2.4-0` 登记，2026-11-28 `S2.4-2` 已实现；不复用已退役 `W0301`；`R13` 侧子分支随对应卷状态） |
| `W0708` | `W0708_NESTED_LOCK_WITHOUT_TOTAL_ORDER` | W | vnext | C01 §8.1、§9 | 嵌套加锁未走全序获取且未声明层级；**`@safe` 不可消** |
| `W0710` | `W0710_EXTERNAL_CALL_UNDER_MASKED_LOCK` | W | vnext | C01 §8.2 | `mask [Lock]` 下的外部调用；**`@safe` 不可消** |
| `E0209` | — | E | 退役 | R11 §4（已退役） | 原 `ARENA_PTR_ESCAPE` / `LOCAL_ARENA_ESCAPE` 静态禁令已废止，码号不复用 |
| `E0503` | — | E | 退役 | R04 §5 | 已并入 `E0204` |
| `E0509` | — | E | 退役 | R03 §1 | 2026-11-01 S1.5 随 `R03` 升格裁定退役：跨版本行为退化需跨版本双份构建图比对，属包发布工具链审计职责，不设单次编译期诊断码；码号不复用；最后全名入 §3 退役名 |
| `E0708` | — | E | 退役 | C01 §9 | 原悬空码号，已实体化为 `W0708` |
| `E0712` | — | E | 退役 | C01 §1.3；R06 §9（A7） | 2026-10-30 内存简化 M-S1 退役：`String` 删去 SSO、异步帧与纤程控制块地址恒定，可搬移存储为空集，“地址引用跨挂起点”不再是违例；跨挂起点的来源改写、提前释放分别由 `E0202` / `E0106`、`E0203` / `E0207` 承担。码号不复用；最后全名入 §3 退役名 |
| `E0905` | — | E | 退役 | R05 §5.1 | 2026-10-30 S1.4 第三轮验收裁定退役：字面量集合比对可被算术拆分或哑分支零成本绕过且易误伤协议魔数，反硬编码审计移交 Code Review；码号不复用；最后全名入 §3 退役名 |

## 3. 变体名与退役名

全名之外允许出现在规范或编译器中的名字。变体名与所属码同义，按语境细分；退役名只能出现在叙述历史的正文中，编译器不得使用。

| 名 | 所属码 | 种类 | 说明 |
| :--- | :--- | :--- | :--- |
| `W0301_BOXED_OPTION_SUSPECT` | `W0301` | 退役 | 2026-11-09 R15 台账 D25 随码退役：引用构造器的直接内层为 `T?` 改为错误 `E0304` / `E0305`（`heap T?`、`handle T?`、`handle(own) T?` 等；可空指针写 `heap? T`，可空主柄写 `handle(own)? T`） |
| `E0213_FINALIZER_SIDE_EFFECT_FORBIDDEN` | `E0213` | 退役 | 2026-10-26 重定为 `E0213_DROP_HOOK_ON_GC_TYPE` |
| `E0713_MANAGED_IN_THREAD_LOCAL` | `E0713` | 退役 | 2026-10-26 改名 `E0713_DOMAIN_BOUND_IN_THREAD_LOCAL` |
| `E0712_FRAME_VIEW_ACROSS_AWAIT` | `E0712` | 退役 | 2026-10-28 改名 `E0712_ADDRESS_REF_ACROSS_SUSPEND`，判定扩到一切地址引用（M-AX-09） |
| `E0712_ADDRESS_REF_ACROSS_SUSPEND` | `E0712` | 退役 | 2026-10-30 内存简化 M-S1 随码退役（可搬移存储为空集） |
| `E0706_TLS_BORROW_ACROSS_AWAIT` | `E0706` | 退役 | 2026-10-29 F9 拍板、2026-11-22 G-04 随码退役：由 `E0709`（非 async 访问闭包返回禁视图）与 `E0704`（`WorkStealing` 禁 `AccessDomainLocal`）完整覆盖，不可达 |
| `E0905_TEST_LITERAL_OVERFITTING` | `E0905` | 退役 | 2026-10-30 S1.4 第三轮验收裁定随码退役：反硬编码审计移交 Code Review |
| `E0509_SEMVER_BEHAVIORAL_REGRESSION` | `E0509` | 退役 | 2026-11-01 S1.5 随码退役：跨版本行为退化移交发布工具链审计 |
| `E0514_PKG_TABLE_IN_NON_ROOT_MANIFEST` | `E0514` | 退役 | 2026-10-31 S1.4b-2 随 `P-13` 改名为 `E0514_INVALID_PACKAGE_MANIFEST`（依赖包均须含 `[package]` 表，原“非根包禁写 `[package]`”废止） |
| `E0328_ARENA_RETURN_UNMAPPED_DOMAIN` | `E0328` | 退役 | 2026-10-28 改义为 `E0328_ARENA_VIEW_ESCAPES_CALL`：参数直通返回的计数交接删除（D6-a′，M-K1-09、M-K1-10） |
| `E0335_GUARD_IN_NON_TREE_STORAGE` | `E0335` | 退役 | 2026-10-28 改名 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`：`ContainsGuard` 并入 `TreeOnly`，非树宿主以 R06 §9（A12） 表为准（M-K4-03、M-K5-03） |
| `E0105_JN_PARSE_ERROR` | `E0105` | 变体 | `.jn` 实现文件的解析错误（编译器 `forbid.ts`） |
| `E0105_JNI_PARSE_ERROR` | `E0105` | 变体 | `.jni` 蓝图文件的解析错误 |
| `E0106_STATIC_BINDING_MUT_BORROW` | `E0106` | 变体 | 对静态绑定（`static`、`@tls static`）做 `mut` 借用（M-CD-05；R08 §3.1，2026-10-28 B2 落地） |
| `E0704_DOMAIN_LOCAL_SLOT_IN_WORK_STEALING` | `E0704` | 变体 | `WorkStealing` 中访问承载 `DomainBound` 值的 `FiberLocal` 槽（M-CD-01；C01 §7.2，2026-10-28 B5 落地） |
| `E0202_ARENA_INVALIDATION` | `E0202` | 退役 | R11（历史废止）（`reset()` 移除）；同码现行名为 `VIEW_INVALIDATION` |
| `E0209_ARENA_PTR_ESCAPE` | `E0209` | 退役 | R11（历史废止） |
| `E0209_LOCAL_ARENA_ESCAPE` | `E0209` | 退役 | R11 / R10（历史废止）（local arena 蒸发） |
| `E0709_MASKED_SYNC_ESCAPE` | `E0709` | 退役 | 2026-10-25 effect 标签 `Sync` 更名为 `Lock` |
| `W0710_EXTERNAL_CALL_UNDER_MASKED_SYNC` | `W0710` | 退役 | 同上 |
| `E0217_PAYLOAD_TIER_UNSUPPORTED` | `E0217` | 退役 | 2026-10-25 错误载荷限定平凡值，判定扩义后改名为 `PAYLOAD_NOT_PLAIN` |
| `E0303_BRAND_OUTSIDE_BUMPARENA` | `E0303` | 退役 | 2026-11-24 `P-35` 拍板、`S2.3-1b` 随码退役：Arena 品牌系统已删除，`'a` 记号在词法层报 `E0105` |
| `E0321_BRAND_MISMATCH` | `E0321` | 退役 | 2026-11-24 `P-35` 拍板、`S2.3-1b` 随码退役：Arena 品牌系统已删除 |
| `E0330_ARENA_NARROW_REQUIRES_CALL` | `E0330` | 退役 | 2026-11-24 `P-35` 拍板、`S2.3-1b` 随码退役：Arena 品牌系统与 `narrow_to()` 已删除 |
| `E0332_MULTIPLE_BRAND_FIELDS` | `E0332` | 退役 | 2026-11-24 `P-35` 拍板、`S2.3-1b` 随码退役：Arena 品牌系统已删除 |
| `E0333_BRAND_HOST_ARENA_FIELD_WRITE` | `E0333` | 退役 | 2026-11-24 `P-35` 拍板、`S2.3-1b` 随码退役：Arena 品牌系统已删除 |
| `E0334_BRAND_HOST_PARTIAL_DESTRUCTURE` | `E0334` | 退役 | 2026-11-24 `P-35` 拍板、`S2.3-1b` 随码退役：Arena 品牌系统已删除 |
| `W0204_ARENA_ESCAPE` | `W0204` | 退役 | 2026-11-24 `P-35` 拍板、`S2.3-1d` 随码退役：Arena 逃逸不再发警告（直访改由 `@safe` 放行 `E0329`，局部必然销毁仍报 `E0322`） |
| `E0510_UNDECLARED_RT_INTRINSIC` | `E0510` | 退役 | 2026-12-06 `P-02 v3.2`（`P02-Q12`）拍板、`FFI-1` 随码退役：白盒 FFI 桥接由 `[ffi]`（`E0505`）与 `E06xx` 码族取代 |

## 4. 运行期故障名

运行期故障不可 `catch`，不占编译期码号；消息携带逻辑点位与相关对象的逻辑标识（R12 §3）。**级别**按 `R04 §6` 分为致命 / 可恢复 / 轻微（2026-10-26）：致命终止进程；可恢复在开发配置与无隔离单元时终止进程，生产配置下拆除隔离单元（C01 §11）；轻微只记录诊断事件、继续执行。退役名的级别写 `—`。

| 名 | 级别 | 状态 | 定义处 | 判定 |
| :--- | :-: | :--- | :--- | :--- |
| `RUNTIME_BORROW_VIOLATION` | 可恢复 | 现行 | R12 §3.1、§6.2；R13 §8.5；R11 §4.2 | `gc` 域访问独占（2026-10-26）：经 `gc` 路径的借用登记期间，经别名写入该对象字段、进入 `mut` 借用或登记冲突访问；普通对象通道：guard 存活（含逃逸后）时根对象被析构、`own` 移交、`mut` 改写（`rcheck` 只产生读借用，2026-10-25）（handle 通道的同类冲突改为返回 `HandleError.Borrowed`）；Arena 活跃读写侧表（`active_reads` / `active_slice_reads` / `active_muts`）冲突：仅限 `@safe` 直访路径（单对象/单元素读-写或写-写冲突先于访问触发）；默认轨（`get()` / `get_mut()` / `set()`）的同类冲突改为返回 `ArenaError.Borrowed`（`get_opt()` 返回 `null`）（P-07 §3.3.1；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地；`R13`/`C01` 侧子分支随对应卷状态） |
| `HANDLE_BORROW_VIOLATION` | — | 退役 | R12 §3 | 2026-10-25：handle 通道冲突改为返回错误，普通对象通道改名为 `RUNTIME_BORROW_VIOLATION` |
| `HANDLE_STALE_RELEASE` | — | 退役 | R12 §2 | 2026-10-25 S4 随 `h.release()` 更名为下一行（该方法族已随 P-20 删除，销毁只经主柄析构或 `drop`） |
| `HANDLE_STALE_INVALIDATE` | — | 退役 | R12 §2 | 2026-10-25：空句柄或失效句柄的销毁方法改为返回 `HandleError.Invalid`（该方法已随 P-20 删除，不再有失败路径） |
| `HANDLE_POOL_DESTROYING` | 致命 | 现行 | R12 §2 | 域销毁、句柄表处于 `Destroying` 期间执行 `new handle`（发生在销毁路径上，无法再隔离） |
| `HANDLE_DESTROY_WITH_LIVE_GUARD` | 轻微 | 现行 | R12 §2 | 域销毁时句柄表项借用计数非零：跳过该表项、不释放句柄表、记录诊断事件（2026-10-26 故障分级：由 D-3 的 abort 改为轻微级，根因见 R12 §2）；**P-20 增加触发条件**：主柄析构（出作用域、`drop`、覆写、容器移除）时借用计数非零，表项 `gen++` 后进入 `Deferred`，对象延迟到最后一个 guard 归还时析构（R12 §3；严格模式按可恢复级，R04 §6） |
| `ARENA_STALE_ACCESS` | 可恢复 | 现行 | R11 §4 | `@safe("…")` 放行的 Arena 直接访问在运行期校验 `x.idx != u32::MAX && entry.owner_domain == current_domain && entry.gen == x.gen` 失败时触发（携带逻辑点位、`(idx, gen)` 与所处 `@safe` 申明位置/理由；MVP 无隔离单元按 `R04 §6` 终止进程；默认轨 `get()`/`get_mut()`/`set()` 失效仍返回 `ArenaError.Invalid`）（2026-10-26 曾退役；`P-35` Q4，2026-11-24 拍板恢复，`S2.3-1d` 落地） |
| `ARENA_BORROW_VIOLATION` | — | 退役 | R11 §2、§4 | 2026-10-26 abort 盘点 P1：派生借用存活时销毁域改为延迟释放块 |
| `BORROW_COUNT_OVERFLOW` | 可恢复 | 现行 | R11 §4.2、R12 §3.1、R13 §8.5 | 运行期借用读者计数已达上限再递增（arena 为 `u32::MAX`，handle / 普通对象通道为 `u32::MAX - 1`，`gc` 访问侧表同普通对象通道；2026-10-26 裁定 D-5，2026-11-28 `S2.5` 补齐 `gc` 措辞；`R13` 侧子分支随对应卷状态） |
| `STACK_ALLOC_FAILED` | — | 退役 | R10 §2 | 2026-10-26 abort 盘点 P5：拆为 `OUT_OF_MEMORY`（内存耗尽）与实参长度故障（后者已于 2026-11-26 `G-37` 并入 `BAD_LENGTH` 退役） |
| `INTEGER_OVERFLOW` | 可恢复 | 现行 | R02 §1 | 整数 `+ - *` / 一元 `-` 溢出、`MIN / -1`、`MIN % -1`、移位量为负或不小于位宽；开发与发布构建一致（2026-10-26） |
| `DIVIDE_BY_ZERO` | 可恢复 | 现行 | R02 §1 | 整数 `/` `%` 除数为 0（2026-10-26） |
| `INDEX_OUT_OF_BOUNDS` | 可恢复 | 现行 | R02 §2；R05 §7.1 | 下标 `seq[i]` 越界、切片 `s[i..j]` 不满足 `0 <= i <= j <= len`，以及内建下标类参数越界（`Vec.insert` / `Vec.remove`、`[]T.slice` 的 `start` 或 `start + len`、`arena []T.at` / `arena(mut) []T.at` 等）；始终检查，静态可证时省去（2026-10-26；2026-11-26 `G-37` 统一内建下标口径） |
| `BAD_LENGTH` | 可恢复 | 现行 | R04 §6；R05 §7.1；R11 §3、§6；R10 §2 | 内建尺寸类参数（容量、长度、增量，含 `Vec.with_capacity` / `Vec.reserve` / `Vec.truncate`、`[]T.slice` 的 `len`、`SlotBuf.new`、`BumpArena.new` / `BumpArena.alloc_slice_fill`、`new stack [n]T { fill: v }` 等）为负或超过单次分配上限（含 `n * sizeof(T)` 溢出）；始终检查（Release 不关），静态可证在合法范围内时可省去；不报 `CONTRACT_VIOLATION`（2026-11-26 `G-37` 拍板；并入原 `new stack` 与 `alloc_slice_fill` 长度故障名） |
| `CONTRACT_VIOLATION` | 可恢复 | 现行 | R05 §2.2 | 用户契约 `requires`（无 `else`）/ `ensures` / `invariant` 违例；内建尺寸 / 下标前置条件违例按 `BAD_LENGTH` / `INDEX_OUT_OF_BOUNDS` 报，不报本故障（2026-10-26；2026-11-26 `G-37` 明确边界） |
| `OUT_OF_MEMORY` | 致命 | 现行 | R05 §6、R04 §6 | 堆、arena、帧栈分配失败（2026-10-26；致命为暂定） |
| `STACK_OVERFLOW` | 致命 | 现行 | R04 §6 | 调用栈溢出（2026-10-26；致命为暂定） |
| `REFCOUNT_SATURATED` | — | 退役 | — | 2026-10-28 由 `REFCOUNT_OVERFLOW` 取代（M-V4-01）：计数溢出撤回递增并报可恢复级故障，不再有饱和状态；R02、R04、C01、R13 已全部改写（落地批次 B3、B5、B6a） |
| `REFCOUNT_OVERFLOW` | 可恢复 | 现行 | R02 §3、R04 §6；R06 §9（A16） | 强持有位置的计数递增将越过上限：撤回本次递增并报故障，新持有位置不产生，计数不回绕；`upgrade()` 溢出同样报本故障（M-V4-01；2026-10-28 B3 落地；`shared` 与 `gc` 的计数随 C01、R13 落地） |
| `STACK_ALLOC_BAD_LENGTH` | — | 退役 | R10 §2 | 2026-11-26 `G-37` 并入 `BAD_LENGTH` 后退役，故障名不复用（原 `new stack` 的 `n < 0` 或超上限故障） |
| `ARENA_SLICE_BAD_LENGTH` | — | 退役 | R11 §6 | 2026-11-26 `G-37` 并入 `BAD_LENGTH` 后退役，故障名不复用（原 `BumpArena.alloc_slice_fill(n, fill)` 的 `n < 0` 或溢出故障） |
| `FAULT_DURING_TEARDOWN` | 致命 | 现行 | R04 §6、C01 §11.3 | 拆除过程中发生原本属于可恢复级的故障（如析构中整数溢出），诊断记录原故障名；自身为致命级的故障照报原名，轻微级仍只记录（2026-10-26；全量推演 C-45；2026-12-06 `P-12 v2.1` 拍板、台账 `G-59` 关闭：同步单域基线已由 `R04 §6.6` 现行正文规定并在 `jrt` `S2.7` / `D332` 落地，状态由 `vnext` 改为现行） |
| `DOMAIN_SEALED_ACCESS` | 致命 | vnext | R13 §10 | 域结束中访问已析构（逐项封闭）或封闭入口后的 `@tls static` / `FiberLocal`，或域结束第 2 步开始后首次懒初始化 `@tls static`（2026-10-26 GC-20；同日全量推演 C-14 / C-25 扩到逐项封闭） |
| `GC_CYCLE_LEAK_DETECTED` | 轻微 | 现行 | R13 §10、§11 | `gc_policy = "rc_only"` 的 Debug / 测试运行期，域结束第 5 步（跳过第 2.2 步且排除防御分支保留闭包后）检测到残余 $\neg\texttt{DEAD}(o) \land \text{rc}(o) > 0$ 的强引用环对象，输出逻辑点位与环链诊断；开启 `--strict-gc-cycles` 时由测试运行器按可恢复/失败处置（P-04 §3.4 / Q5-A；2026-11-27 `S2.4-0` 登记，随 `S2.7` 落地；与 `FaultCode.GcCycleLeakDetected` 1:1 对应；2026-12-06 `P-12 v2.1` 拍板、台账 `G-59` 关闭：状态由 `vnext` 改为现行） |
| `EXCLUSIVE_VIOLATION` | 可恢复 | 现行 | R09 §2、R15 §4 | `jrt` 参考执行的独占借用标签栈预言机故障：活跃独占视图（`mut []T` / `mut dyn`）及其派生子标签/读冻结子标签存活期间，发生违反独占不变量的读写访问（绕过静态检查的同源双独占写、父标签滞留访问、只读降级期写入或宿主重叠写入）；仅由 `jrt` 参考执行发射，C99 原生后端不发射（2026-12-04 `P-38` Q16=A，`P38-2` 落地；与 `FaultCode.ExclusiveViolation` 1:1 对应） |
| `FFI_BOUNDARY_FAULT` | 致命 | vnext | R04 §6.5、C02 Part B | `extern("C")` 回调或 `@export_c` 导出函数内部发生未捕获故障试图跨 C 栈帧传播时立即终止进程（`P-02 v3.2`；2026-12-11 `FFI-1` 登记故障名与 `FaultCode.FfiBoundaryFault` 1:1 映射，防火墙运行期行为随 `FFI-4` 落地） |
| `FORMAT_ERROR_IN_MEMORY` | 可恢复 | 现行 | R03 §1.2、R04 §2.3、R15 §4 | `Display.to_string` 或内存态 `f"..."`/`` f`...` `` 插值求值写入 `StringBuf` 期间，被调用户 `impl Display.fmt_display` 返回了 `err(FmtError)`（2026-12-15 `P-06 v2.2` `P06-2` 落地；与 `FaultCode.FormatErrorInMemory` 1:1 对应） |
| `MATCH_NO_ARM_HIT` | — | 退役 | — | 未经裁定登记，2026-10-30 补充裁定第 3 条撤出：`match` 无臂命中属检查器放行后的 ill-typed（`TypeConfusion`）路径，不设独立运行期故障名 |
| `GUARD_ELSE_NOT_DIVERGING` | — | 退役 | — | 未经裁定登记，2026-10-30 补充裁定第 3 条撤出：`guard else` 不发散由静态码 `E0338` 拦截，运行期残余路径归 ill-typed（`TypeConfusion`）；故障名移入 §3 退役名 |

## 5. 维护规则

1. **新增码**：先在提案中给诊断名，拍板后在本卷登记（状态 `已分配`），码号取该码族下一个未用号；不得复用退役码号。
2. **落地**：对应切片落地时把状态改为 `现行` 或 `vnext`，定义处改为对应正式章或候选卷短代号（`Rxx §y` / `C01 §y` / `C02`）。
3. **退役**：状态改 `退役`、全名改 `—`，原全名移入 §3 作退役名。
4. **校验**：修改本章（`R15`）后须运行 `cd compiler && node src/jenny.ts diag-sync`，提交前 `diag-check` 必须退出 0。
