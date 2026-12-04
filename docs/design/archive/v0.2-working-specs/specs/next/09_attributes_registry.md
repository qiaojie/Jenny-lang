# 属性登记表（MVP 与 vNext 共用，单一真值源）

> **成熟度**：现行（单一真值源）（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **定位**：全语言属性（`@名字` / `@名字(参数, …)`）的**唯一登记处**（2026-10-25 [文法缺口提案](../../../plan/archive/grammar_gaps_proposal.md) G4，用户提出单独成卷）。在此之前属性散落在 next/00–06 各卷，无处可查全貌。
> **规则出处不变**：本卷只登记“有哪些属性、能附着在哪里、参数是什么、状态如何”；属性的语义规则仍写在“定义处”所指的专卷，本卷不复述。
> **文法**：属性的外形由 [next/00 附录 A](./00_syntax_and_control_flow.md) `AttributeList` / `Attribute` / `AttrArg` / `AnnotatedStmt` 给出，附着位置为 `FnDecl`、`StructDecl`、`EnumDecl`、`ErrorDecl`、`TraitDecl`、`TypeAliasDecl`、`ConstDecl`、`StaticDecl`、`Stmt`；§2 表格中的“附着位置”只能取这些位置的子集。多附着位置属性的阶段差异以“作用”列注记为准。
> **诊断**：未登记的属性名、附着位置不在登记范围内、参数形态不符，报 `E0112_UNKNOWN_ATTRIBUTE`；登记状态为 `vnext` 的属性在 MVP 编译中报 `E0109`（deferred 门禁）；`退役` 属性报 `E0112` 并给出替代写法。
> **机器校验**：`cd compiler && node src/jenny.ts attr-sync` 由 §2 表格生成 `compiler/src/attributes/registry.gen.ts`；`attr-check` 校验生成物一致，且 `docs/design/specs/` 下 core / surface / next 三个卷组（不含 `tests/` 推演报告） 正文代码块中出现的每个 `@名字` 均已登记（保留名同样计入）。

---

## 1. 状态

| 状态 | 含义 |
| :--- | :--- |
| `现行` | MVP 规范中的属性，当前生效 |
| `vnext` | vNext 候选规范中的属性，随对应特性回归生效；MVP 编译报 `E0109` |
| `预留` | 名字已被规范提及，尚无附着位置与语义条文；写了报 `E0112` |
| `退役` | 已废除的写法；写了报 `E0112`，诊断给出替代写法 |
| `保留名` | 有独立产生式的元编程标记，不是普通属性；不得被登记为属性或被同名属性占用 |

## 2. 登记表

| 属性 | 状态 | 类别 | 附着位置 | 参数 | 定义处 | 作用 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `@tls` | vnext | 声明 | StaticDecl | 无 | next/02 §5.2、§7.2 | 域局部静态（随 `JnGcHeapDomain`，Strand 迁移时随域走）；允许含托管对象 |
| `@safe` | 现行 | 实现 | FnDecl、Stmt | 一个字符串字面量（必填且非空；空标注 `@safe` 或空串 `@safe("")` 均报 `E0112`） | next/05 §5.2、next/04 §4.1、§6.6（P-07 §3.4；P-35，2026-11-24 拍板，S2.3-1d 落地） | （`FnDecl` 与 `Stmt` 均现行，`Stmt` 随 `S2.3-1a` 放开）显式申明安全理由，封闭集合内仅作用于：① 放行 `E0329_ARENA_ACCESS_UNPROVEN`（启用 Arena 运行期校验直访；失效触发可恢复故障 `ARENA_STALE_ACCESS`，MVP 下终止进程；借用冲突触发 `RUNTIME_BORROW_VIOLATION`）；② 消除警告 `W0201`（句柄 guard 逃逸）与 `W0306`（`arena(mut) []T` 窄化/取视图）（`W0204` 已随 `P-35` 退役）；函数级 `@safe` 覆盖函数体但不进入内部嵌套闭包体 `ClosureExpr.body`（Q10），语句级仅覆盖紧跟的一条简单语句（`val`/`var`/赋值/`return`/`drop`/非 `if` 非 `match` 表达式语句，不进入闭包体、禁附着控制流与块尾表达式，违者报 `E0112`）；除 `E0329` 外不豁免任何错误诊断（`E0202`/`E0216`/`E0227`/`E0322`/`E0324`/`E0325`/`E0328`/`E0335`/`E0345` 等）与其他警告；覆盖范围内既未放行 `E0329` 也未消除 `W0201`/`W0306` 时报 `W0307_UNUSED_SAFE_ATTR`；申明位置与理由汇入诊断与 `spindle audit` |
| `@operator` | 现行 | 声明 | FnDecl | 一个字符串字面量（14 个白名单算符，见 next/01 §1.7） | next/01 §1.7 | 把 `impl` 或 `trait` 中的方法绑定到运算符（`@operator("+")`、`@operator("==")`、`@operator("[]")`、`@operator("[]=")`） |
| `@builtin` | 现行 | 声明 | FnDecl、StructDecl、EnumDecl、ErrorDecl、TraitDecl、TypeAliasDecl | 封闭键值参数表（首个标识符 `kind` + 键值属性，仅限 `ownerPkg === "<builtin>"`，用户代码使用报 `E0112`；含 `scalar` 的 `ieee_cmp`、`builtin_op` 的 `op`/`elem_mode`/`ret_view`（`"selfIn"` / `"selfPlace"` / `"static"` / `"none"`，其中 `"none"` 仅限 `ref_ctor` 宿主的 `slice_range`）/`disjoint_pair`（`"true"`，仅限 `P-38` 不相交切片拆分内建方法如 `MutSlice.split_at_mut`）/`fault`/`utf8_boundary_fault`/`drops`、`builtin_fn` 的 `ret_view`（`"selfIn"` / `"selfPlace"` / `"static"`）/`drops`、`method_meta` 的 `drops`/`ret_view`（`"selfIn"` / `"selfPlace"`）/`disjoint_pair`（`"true"`）及通用阶段键 `stage`） | next/10 §2 | 语言内建类型、特征、错误、透明别名与内建算符的唯一受信语义描述符（`P-17` / `P-31` / `P-37` / `P-38`） |
| `@dynamic` | vnext | 待定 | FnDecl | 无 | next/01 §3 | 泛型函数在 Release 下也采用字典传递，保持单份机器码 |
| `@non_suspendable` | vnext | 声明 | StructDecl | 无 | next/02 §8.1 | 标记守卫类型：其活跃区间不得跨越 `.await`（`E0705`）；结构归纳传染 |
| `@repr` | vnext | 声明 | StructDecl | 一个标识符（`C`） | surface/02 附录 B、next/06 Part B | FFI 布局约定；细则随 FFI 专章 |
| `@example` | 预留 | — | — | — | next/02 §2.1（`DeterministicSim` 表，仅提及） | 编译期沙箱与确定性重放测试的入口，形态未定 |
| `@derive` | 退役 | — | — | — | next/01 §1.2 | 已废除：`Eq` / `Hash` / `Debug` / `Clone` 等基础能力由编译器自动合成，删掉即可 |
| `@spin` | 保留名 | — | — | — | next/00 §3.6、附录 A.7 | 编译期元编程标记（`@spin if` / `@spin expr` / `@spin fn`） |
| `@apply` | 保留名 | — | — | — | next/00 §3.2 | 已退役（2026-11-02 `P-07`，不进入 v1.0）；名字保留，写出报 `E0112` |

## 3. 维护规则

1. **先登记，再使用**：规范新增属性必须先在 §2 登记（状态、类别、附着位置、参数、定义处），再在专卷写语义；`attr-check` 拒绝未登记的名字。
2. **附着位置只取文法允许的位置**（`FnDecl`、`StructDecl`、`EnumDecl`、`ErrorDecl`、`TraitDecl`、`TypeAliasDecl`、`ConstDecl`、`StaticDecl`、`Stmt`）；需要新的附着位置时先改 next/00 附录 A。
3. **语义只写一处**：本卷“作用”列是一句话摘要，规则以定义处为准；两者冲突时修本卷。
4. **退役不删行**：退役属性保留行与替代写法，名字不得复用。
5. **表格格式**：§2 每行七列，属性名用反引号包裹且以 `@` 开头，“类别”列只取 `声明`、`实现`、`待定` 或 `—`（非可用状态填 `—`）；`attr-sync` 按此解析。
6. **声明属性与实现属性**（2026-11-19 用户裁定 U1 取 B）：类别为 `声明` 的属性属于对外接口，在配对模块中按 surface/02 §1 参与签名/声明一致性检查（`.jn` 可省略沿用 `.jni`）；类别为 `实现` 的属性（如 `@safe`）只附着在 `.jn` 有函数体的实现声明上，不参与配对比较、合并时保留，写在 `.jni` 蓝图上报 `E0112_UNKNOWN_ATTRIBUTE`。
