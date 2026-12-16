# 第 16 章：属性登记表（Attributes Registry）

> **短代号**：`R16` ｜ **所属篇**：第四篇 · 机读真值源与注册表 ｜ **成熟度**：现行（适用版本：`v0.2`，单一真值源）
> **定位**：全语言属性（`@名字` / `@名字(参数, …)`）的唯一机读登记处。
> **引用纪律**：本章只登记属性名、状态、类别、附着位置、参数形态与一句话作用；完整语义正文见各“定义处”所指正式章或候选卷。文法外形由 [`R14 附录 A`](./14_grammar_reference.md) `AttributeList` / `Attribute` / `AttrArg` / `AnnotatedStmt` 给出；诊断码见 [`R15`](./15_diagnostics_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。
> **机器校验**：`cd compiler && node src/jenny.ts attr-sync / attr-check`（由 §2 表格生成 `compiler/src/attributes/registry.gen.ts`，并校验规范正文代码块中的每个 `@名字` 均已登记；严禁破坏 §2 标题号与七列格式）

> **附着位置与诊断**：属性附着位置只取文法允许的九类位置（`FnDecl`、`StructDecl`、`EnumDecl`、`ErrorDecl`、`TraitDecl`、`TypeAliasDecl`、`ConstDecl`、`StaticDecl`、`Stmt`），§2 表格的“附着位置”列只能取其子集。参数列中的“字符串字面量”涵盖普通双引号串 `StringLit` 与反引号免转义串 `RawStringLit`（按 `R14 附录 A` `AttrArg -> Literal`，判空与白名单匹配均按解码后字符串值进行，空反引号串同样触发 `E0112`）。未登记的属性名、附着位置不在登记范围内、实现属性误写于 `.jni` 蓝图或参数形态不符，一律报 `E0112_UNKNOWN_ATTRIBUTE`；登记状态为 `vnext` 的属性受特性门禁保护，报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`；`退役` 属性报 `E0112` 并给出替代写法。

---

## 1. 状态

| 状态 | 含义 |
| :--- | :--- |
| `现行` | 正式语言规范中的属性，当前生效 |
| `vnext` | 远期候选或扩展特性中的属性，随对应特性放开生效；当前受 `E0109` 门禁 |
| `预留` | 名字已被规范提及，尚无附着位置与语义条文；写出报 `E0112` |
| `退役` | 已废除的写法；写出报 `E0112`，诊断给出替代写法 |
| `保留名` | 有独立产生式的元编程标记，不是普通属性；不得被登记为属性或被同名属性占用 |

## 2. 登记表

| 属性 | 状态 | 类别 | 附着位置 | 参数 | 定义处 | 作用 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `@tls` | vnext | 声明 | StaticDecl | 无 | C01 §5.2、§7.2 | 域局部静态（随 `JnGcHeapDomain`，Strand 迁移时随域走）；允许含托管对象 |
| `@safe` | 现行 | 实现 | FnDecl、Stmt | 一个字符串字面量（必填且非空；空标注 `@safe` 或空串 `@safe("")` 均报 `E0112`） | R12 §5、R11 §4、§6 | 显式申明安全理由，封闭集合内仅作用于：① 放行 `E0329_ARENA_ACCESS_UNPROVEN`（启用 Arena 运行期校验直访；失效触发可恢复故障 `ARENA_STALE_ACCESS`，无隔离单元时终止进程；借用冲突触发 `RUNTIME_BORROW_VIOLATION`）；② 消除警告 `W0201`（句柄 guard 逃逸）与 `W0306`（`arena(mut) []T` 窄化/取视图）；函数级 `@safe` 覆盖函数体但不进入内部嵌套闭包体 `ClosureExpr.body`，语句级仅覆盖紧跟的一条简单语句（`val`/`var`/赋值/`return`/`drop`/非 `if` 非 `match` 表达式语句，不进入闭包体、禁附着控制流与块尾表达式，违者报 `E0112`）；除 `E0329` 外不豁免任何错误诊断（`E0202`/`E0216`/`E0227`/`E0322`/`E0324`/`E0325`/`E0328`/`E0335`/`E0345` 等）与其他警告；覆盖范围内既未放行 `E0329` 也未消除 `W0201`/`W0306` 时报 `W0307_UNUSED_SAFE_ATTR`；申明位置与理由汇入诊断与 `spindle audit` |
| `@operator` | 现行 | 声明 | FnDecl | 一个字符串字面量（14 个白名单算符，见 R03 §1.2） | R03 §1.2 | 把 `impl` 或 `trait` 中的方法绑定到运算符（`@operator("+")`、`@operator("==")`、`@operator("[]")`、`@operator("[]=")`） |
| `@builtin` | 现行 | 声明 | FnDecl、StructDecl、EnumDecl、ErrorDecl、TraitDecl、TypeAliasDecl | 封闭键值参数表（首个标识符 `kind` + 键值属性，仅限 `ownerPkg === "<builtin>"`，用户代码使用报 `E0112`；含 `scalar` 的 `ieee_cmp`、`builtin_op` 的 `op`/`elem_mode`/`ret_view`（`"selfIn"` / `"selfPlace"` / `"static"` / `"none"`，其中 `"none"` 仅限 `ref_ctor` 宿主的 `slice_range`）/`disjoint_pair`（`"true"`，仅限不相交切片拆分内建方法如 `MutSlice.split_at_mut`）/`fault`/`utf8_boundary_fault`/`drops`、`builtin_fn` 的 `ret_view`（`"selfIn"` / `"selfPlace"` / `"static"`）/`drops`、`builtin_default`（仅限内建 `TraitDecl` 成员，标明由编译器/运行时提供默认体，如 `FmtWrite.write_char`、`Display.to_string`）、`method_meta` 的 `drops`/`ret_view`（`"selfIn"` / `"selfPlace"`）/`disjoint_pair`（`"true"`）及通用阶段键 `stage`） | R17 §0 | 语言内建类型、特征、错误、透明别名与内建算符的唯一受信语义描述符 |
| `@std_fmt_sink` | 现行 | 声明 | FnDecl | 一个字符串字面量（仅限 `"write"` 或 `"writeln"`；严格限官方 `std` 包 `pkgId === "std"` 使用，非 `std` 包或非法参数一律报 `E0112`） | R01 §2.3 | 按声明身份标记 `std.fmt` 流式格式化下沉入口，第 2 实参为直接书写的 `f"..."`/`` f`...` `` 时在降级前完成 `E0106` 别名同判并展开为 `void ! FmtError` 块值零中间堆直写 |
| `@dynamic` | vnext | 待定 | FnDecl | 无 | R03 §3 | 泛型函数在 Release 下也采用字典传递，保持单份机器码 |
| `@non_suspendable` | vnext | 声明 | StructDecl | 无 | C01 §8.1 | 标记守卫类型：其活跃区间不得跨越 `.await`（`E0705`）；结构归纳传染 |
| `@repr` | vnext | 声明 | StructDecl | 一个标识符（`C`） | C02 Part B | FFI 布局约定；细则见 C02 草案专卷 |
| `@unsafe_api` | 现行 | 声明 | FnDecl | 一个字符串字面量（必填且非空，前置条件说明；空标注 `@unsafe_api` 或空串 `@unsafe_api("")` 均报 `E0112`） | R04 §5.2、§5.3 | 声明自由函数或固有 `impl` 方法含调用方须担保的不安全前置条件（禁附着于 `trait` 或 `impl Trait` 方法，违者报 `E0112`）：调用点须位于词法 `mask [Unsafe] { ... }` 块内且禁退化为普通函数值（否则报 `E0611`），所在包 `[package] allow_effects` 须含 `"Unsafe"`（否则报 `E0612`），函数体内部底层不安全操作仍须词法 `mask [Unsafe]`；配对 `.jni`/`.jn` 参与 `E0114` 一致性比较（`.jn` 可省略沿用） |
| `@safe_send` | 现行 | 声明 | StructDecl | 一个字符串字面量（必填且非空，审计理由；空标注或空串报 `E0112`） | R06 §6.1 | 担保名义结构体的直接 `raw`/`raw(mut)`/`raw?`/`raw(mut)?` 字段可跨线程发送（所在包 `[package] allow_effects` 须含 `"Unsafe"`，否则报 `E0612`；非 `raw` 字段含 `Phantom<T>` 与泛型字段仍递归校验 `Send`）；仅附着于 `StructDecl`，配对 `.jn` 依 `R05 §1` 禁重述结构体（报 `E0317`），不再参与 `E0114` 比较 |
| `@safe_sync` | 现行 | 声明 | StructDecl | 一个字符串字面量（必填且非空，审计理由；空标注或空串报 `E0112`） | R06 §6.1 | 担保名义结构体的直接 `raw`/`raw(mut)`/`raw?`/`raw(mut)?` 字段可多线程只读共享访问（所在包 `[package] allow_effects` 须含 `"Unsafe"`，否则报 `E0612`；非 `raw` 字段含 `Phantom<T>` 与泛型字段仍递归校验 `Sync`）；仅附着于 `StructDecl`，配对 `.jn` 依 `R05 §1` 禁重述结构体（报 `E0317`），不再参与 `E0114` 比较 |
| `@verify` | 现行 | 声明 | FnDecl、StructDecl | 可选一个字符串字面量（`"panic_free"` / `"contracts"` / `"full"`，缺省 `"contracts"`；未知档位、空串、非字符串、多参或重复标注报 `E0112`） | R05 §2.2、R01 §3.1 | 声明函数或结构体纳入独立形式化验证工具（`jenny verify`）的目标验证档位；配对 `.jni`/`.jn` 中仅 `FnDecl` 参与 `E0114` 一致性比较（`.jn` 可省略沿用 `.jni`，两侧档位按缺省 `"contracts"` 归一化后须一致；`StructDecl` 依 `R05 §1` 禁在配对 `.jn` 重述报 `E0317`；仅存于 `.jn` 的私有函数/结构体仍可直接标注）；对普通编译与运行期语义完全透明擦除 |
| `@trusted` | 现行 | 实现 | FnDecl、Stmt | 一个字符串字面量（必填且非空，TCB 审计理由；空标注或空串报 `E0112`） | R05 §2.2 | 标记形式化验证 TCB 信任边界（函数级或 6 类简单语句级，禁写于 `.jni` 蓝图与控制流/块尾表达式，违者报 `E0112`）；不参与 `E0114` 配对比较，不触发 `W0307`，对普通编译与运行期语义完全透明擦除 |
| `@export_c` | vnext | 声明 | FnDecl | 可选一个非空字符串字面量（缺省取函数名，空串报 `E0112`） | C02 Part B | 将顶层 `pub fn` 按宿主 C ABI 导出并自动生成 `.h` 头文件声明（待 `FFI-4`） |
| `@extern` | vnext | 声明 | FnDecl | 一个字符串字面量（`"C"`，空串报 `E0112`） | C02 Part B | 声明具名零捕获函数采用宿主 C 调用约定并织入故障与域局部防火墙（待 `FFI-3`/`FFI-4`） |
| `@example` | 预留 | — | — | — | C01 §2.1 | 编译期沙箱与确定性重放测试的入口，形态待后续提案细化 |
| `@derive` | 退役 | — | — | — | R03 §1.2 | 已废除：`Eq` / `Hash` / `Debug` / `Clone` 等基础能力由编译器自动合成，删掉即可 |
| `@spin` | 保留名 | — | — | — | R19、R14 附录 A | 编译期元编程标记（`@spin if` / `@spin fn` / `@spin for`；原 `@spin expr` 已退役改归 `const { ... }`） |
| `@apply` | 保留名 | — | — | — | R01 §2 | 已退役；名字保留，写出报 `E0112` |

## 3. 维护规则

1. **先登记，再使用**：规范新增属性必须先在 §2 登记（状态、类别、附着位置、参数、定义处），再在专章写语义；`attr-check` 拒绝未登记的名字。
2. **附着位置只取文法允许的位置**（`FnDecl`、`StructDecl`、`EnumDecl`、`ErrorDecl`、`TraitDecl`、`TypeAliasDecl`、`ConstDecl`、`StaticDecl`、`Stmt`）；需要新的附着位置时先改 [`R14 附录 A`](./14_grammar_reference.md)。
3. **语义只写一处**：本章“作用”列是一句话摘要，规则以定义处为准；两者冲突时修本章。
4. **退役不删行**：退役属性保留行与替代写法，名字不得复用。
5. **表格格式**：§2 每行七列，属性名用反引号包裹且以 `@` 开头，“类别”列只取 `声明`、`实现`、`待定` 或 `—`（非可用状态填 `—`）；`attr-sync` 按此解析。
6. **声明属性与实现属性**：类别为 `声明` 的属性属于对外接口，在配对模块中按 `R05 §1` 参与签名/声明一致性检查（`.jn` 可省略沿用 `.jni`）；类别为 `实现` 的属性（如 `@safe`）只附着在 `.jn` 有函数体的实现声明上，不参与配对比较、合并时保留，写在 `.jni` 蓝图上报 `E0112_UNKNOWN_ATTRIBUTE`。
