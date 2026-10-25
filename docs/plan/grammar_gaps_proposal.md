# 提案：文法缺口补全（vNext 成熟化 1C）

> **状态**：**待拍板**（2026-10-25 起草）。拍板前不改文法真值源；逐项裁定见 §4。
> **计划**：[vNext 存储域成熟化计划](./vnext_domain_maturation_plan.md) 阶段 1 切片 1C。
> **依据**：[规范一致性审计](../tests/2026-10-24_spec_consistency_audit.md) 🟠-3、🟠-4、🟠-8、🟡-5；[00 语法推演](../design/next/tests/00_syntax_dry_run.md) 🟡-1/2/3/8/9；next/00 附录 B.2 第 6、9、10、11 条；[台账](../design/next/tests/defect_ledger.md) §A.1、§B、§C.2。
> **范围外**：`iter fn`（00/🟠-2，随 `iter` deferred）、多行字符串、`try` 去留、模式 / 表达式消歧追认（B.2 第 1、5、7 条，语法专项）。

---

## 1. 原则

1. **规范在用的写法必须有产生式**，否则示例不可解析、编译器无从实现（AGENTS.md §4 第 9 条“示例即规范”）。每个缺口二选一：补产生式，或改写规范用法。
2. **能由已有规则推出的不新增写法**。规则一（声明处类型可见）已经要求大多数位置写出类型，额外的类型实参写法往往多余。
3. **新增的语言词做上下文关键字**（AGENTS.md §4 第 11 条），保留字维持 52 个。
4. 取舍：A 优先。写法越少、越统一，模型越不容易写错（SHR）。B、C 不受影响。

## 2. 实质项

### G1 `async fn`（审计 🟠-3；next/02 §1.1）

- 现状：next/02 以 `async fn` 为核心语法，next/00 关键字表与 `FnHeader` 均无 `async`；`.await` 后缀已有产生式（deferred）。
- 方案：`FnHeader = [ Visibility ] , [ "async" | "iter" ] , "fn" , …`，`async` 为**上下文关键字**（只在 `fn` 之前生效），产生式 `tier: vnext`（门禁 `E0109`）。
- 不提供 `async` 闭包（`async fn[...]`）：规范没有使用，需求出现再议。

### G2 函数接口类型中的参数模式（B.2 第 11 条；next/02 §4 `fiber.scope`）

- 现状：`fn(TypeList) -> ReturnSpec` 只能列类型，写不出 `fn(mut s: FiberScope)`。
- 方案 (a)：只允许模式，不写名字——`FnTypeParam = [ ParamMode ] , TypeExpr`，写作 `fn(mut FiberScope) -> void ! TaskError`。
- 方案 (b)：模式与可选的参数名——`fn(mut s: FiberScope)`。
- 建议 **(a)**：接口类型里的名字没有语义，可写可不写会产生两种拼法；模式影响调用约定，必须能写。

### G3 `static` 声明（B.2 第 10 条；next/02 §5.2）

- 现状：next/02 / next/05 使用全局 `static` 与 `@tls static`，`TopLevelDecl` 无对应产生式。
- 方案：`StaticDecl = [ AttributeList ] , [ Visibility ] , "static" , Ident , ":" , TypeExpr , "=" , Expr ;`
  - **类型标注必写**：模块级声明与函数签名、结构体字段同属“禁止省略类型”的位置（surface/01 §1.1）；
  - **初始化式必写**：全局 `static` 按 next/02 §2.1 懒初始化，需要初始化式；
  - 可变性：`static` 绑定不可重赋值。全局 `static` 本就限常量或 `shared(mode) T`，可变状态经 `shared` 的锁访问；`@tls static` 的可变需求同样经内部可变容器表达，不引入 `static var`；
  - `static` 目前**不在**关键字表（§1.2 核实），按原则 3 做**上下文关键字**：只在顶层声明开头（含 `@tls` 之后）生效，值命名空间不受影响，保留字仍为 52 个；产生式 `tier: vnext`，MVP 只放行常量形态（next/02 §5.2 分流表第一行中的“常量”）——是否在 MVP 放行见 Q3。
- 现有反例 `static cache: HashMap<i64, i64>`（无初始化式）同步补上初始化式，保持“拒的理由只有一个”。

### G4 属性 `AttributeList`（B.2 第 6 条）

- 现状：`StructDecl` / `FnDecl` 引用 `AttributeList` 但无产生式；规范实际使用 `@tls`（33 处）、`@safe("…")`（16）、`@operator("+")`（6）、`@repr(C)`（5）、`@dynamic`（4）、`@non_suspendable`（3）、`@example`（1）。`@spin` 有自己的产生式。
- 方案：`AttributeList = Attribute , { Attribute } ; Attribute = "@" , Ident , [ "(" , [ AttrArg , { "," , AttrArg } ] , ")" ] ; AttrArg = Literal | Ident ;`
  - 文法只定外形，**属性名单由语义层登记**：next/00 新增一张“属性登记表”（名字、可附着位置、参数、出处卷、tier），未登记的属性名报错（新码，Q4）；
  - 附着位置补到 `StaticDecl`（`@tls`）、`FnDecl`、`StructDecl`；语句级 `@safe("…")`（next/05 §5.2 guard 逃逸申明）附着在 `ValStmt` / `VarStmt` 前；
  - `@spin` 保持独立产生式，不进属性表。
- 理由：属性是开放集合，写进 EBNF 会频繁改文法；登记表让编译器能拒绝拼错的属性名（SHR）。

### G5 表达式位置的泛型实参（B.2 第 6 条；surface/03 §2–§3；next/04）

- 现状：规范写 `Vec.new<T>()`、`SlotBuf.new<T>(cap)`、`BumpArena<'a>.new()`、`Maybe.Some(1)`，文法不支持，实测被解析为比较链。
- 方案 (a)：**不支持表达式位置的类型实参**。类型由声明处标注或调用上下文给出：`val v: Vec<i64> = Vec.new()`；规则一本来就要求这类声明写标注（调用结果不是名义构造），实参由标注推出。构造头（`Box<i64> { value: 1 }`）是类型位置，保持现状。
- 方案 (b)：允许 `Vec<i64>.new()`——路径首段带实参，靠名字解析区分类型段与比较。
- 方案 (c)：引入专用记号（如 `Vec.<i64>new()`）。
- 建议 **(a)**：零新文法；规则一已覆盖绝大多数场景；剩下的“无上下文”用法（`Vec.new<i64>().len()` 这类链式调用）先绑定再用。规范示例同步改写：surface/03 表格签名写成 `Vec.new() -> Vec<T>`（`T` 属于类型 `Vec<T>`）；next/04 写成 `var arena: BumpArena<'a> = BumpArena.new(4096)`，品牌由声明铸造（不改第 21 条“每求值新鲜铸造”的语义）。

### G6 `T ! E` 作类型实参（审计 🟠-3；next/02 §1.1、§3）

- 现状：规范写 `Fiber<T ! E>`、`CompletionSender<T ! E>`、`fn completion_channel<T ! E>()`；`TypeArg` / `TypeParam` 不允许 `!`。
- 方案：
  - **类型实参**允许错误联合：`TypeArg = TypeExpr , [ "!" , ErrorSpec ] | Brand ;`——`Fiber<void ! AnyError>`、`CompletionSender<i64 ! IoError>`；
  - **类型形参**不引入 `<T ! E>` 记法：错误类型是普通形参，写 `fn completion_channel<T, E: Error>()`，用处再组合成 `CompletionSender<T ! E>`；
  - 错误联合仍只能出现在返回位置与类型实参位置，不扩展到字段或局部类型（core/04 现状不变）。

### G7 闭包参数省略类型（审计 🟠-3；surface/01 §5、next/00 §8.2）

- 现状：MVP 示例 `fn(line) => …` 省略参数类型，`Param` 要求 `Ident ":" TypeExpr`。
- 方案 (a)：**闭包字面量直接作为实参、且形参类型是已知的函数接口类型时**，参数类型可省略，由该接口类型逐位给出；其余位置必须写。规则写全：“期望类型”只来自被调函数的形参类型（含 `|>` 注入后的形参），不来自返回值或后续使用。
- 方案 (b)：一律写类型，改写示例。
- 建议 **(a)**：管道与高阶函数是高频写法，参数类型就写在被调函数签名里，局部可查；规则只有一条，满足“隐式可以，规则必须写全”。此项属 L1 表面规则，需你判断是否与规则一的“类型在本行可见”精神冲突——在 (a) 下类型在被调函数签名里可见，不在本行。

### G8 后缀 `!` 解包（B.2 第 8 条；surface/02 §5 三处）

- 方案 (a)：**不提供**。蓝图测试已有 `表达式 => 期望值` / `=> err(E)` 的断言形态（附录 A `BlueprintTest`），不需要“失败即 panic”的解包；surface/02 §5 三处改写为该形态。
- 方案 (b)：提供 `expr!`（失败即 panic）。
- 建议 **(a)**：`!` 已经承担错误联合 `T ! E`、`T!` 与逻辑非三种含义；以 panic 处理错误也与 core/04 的错误纪律相悖。

### G9 结构体成员分隔符（审计 🟠-4、B.2 第 9 条）

- 现状：结构体成员只能换行分隔，枚举变体与变体记录载荷用逗号；规范示例有 4 处结构体字段带逗号，解析器对变体块尾逗号宽容（EBNF 外）。
- 方案：所有花括号成员表（结构体成员、枚举 / 错误变体、变体记录载荷）统一为**逗号或换行分隔、允许尾逗号**。
- 理由：一条规则覆盖三处；兼容 Rust / Go / TS 习惯，降低模型写错概率；已有代码全部仍合法。

## 3. 机械项（无语义争议，随本切片一并处理）

| 项 | 处理 |
| :--- | :--- |
| 审计 🟠-8 | 删除 surface/01 附录 A 的第二份 EBNF，改为指向 next/00 附录 A；next/00 §5.1 重抄的 `Pattern` 产生式改为引用附录 A |
| 00/🟡-3 | 删除死产生式 `CallExpr`（无消费者） |
| 00/🟡-1 | §1.5 表后加注 `catch` 的位置：作用于其左侧完整表达式，低于 `\|>`；不加表行，避免改动生成的优先级表 |
| 00/🟡-2 | 附录 A `Arg` 处加注：调用实参中的 `mut` / `own` 按 `Arg` 修饰符解析，前缀 `own` 产生式只用于值位置 |
| 00/🟡-9 | §1.2 关键字表补 deferred 标注（`iter`、`dyn`、`weak`、`try`、`await`），格式以不破坏 `ebnf_sync` 表格解析为准 |
| 00/🟡-8 | `ebnf_sync` 增加“非终结符引用闭合”校验：附录 A 中引用而未定义的非终结符报错，A.8 词法示意符号列白名单 |
| 审计 🟡-5 | 规范代码块引入信息串 `jenny fragment`，标记依赖上下文、不可独立解析的片段；`spec_audit` D3 对其单独计数，不计入解析失败 |

## 4. 待裁定

| # | 问题 | 建议 |
| :-: | :--- | :--- |
| Q1 | G2 接口类型参数：只写模式 / 模式加可选名字 | **只写模式**：`fn(mut FiberScope) -> …` |
| Q2 | G5 表达式位置类型实参：不支持 / 首段带实参 / 专用记号 | **不支持**，由声明标注与调用上下文给出 |
| Q3 | G3 `static`：MVP 是否放行常量形态 | **放行常量**（`static MAX: i64 = 1024`）：MVP 规范已写“`static` 常量【MVP】”（core/00 §1），缺的只是产生式；`shared` 与 `@tls` 形态随 vNext |
| Q4 | G4 未登记属性名的诊断 | **新登记码**（建议 `E0112_UNKNOWN_ATTRIBUTE`，E01 文法族下一空号） |
| Q5 | G7 闭包参数省略类型：按期望函数类型省略 / 一律写 | **按期望函数类型省略**，规则限定在“闭包字面量直接作实参” |
| Q6 | G8 后缀 `!`：不提供 / 提供 | **不提供** |
| Q7 | G9 分隔符：统一逗号或换行 + 尾逗号 / 结构体仅换行 | **统一** |
| — | G1 `async`、G6 `T ! E` 实参、§3 机械项 | 按方案执行（无备选） |

## 5. 落地方式

- 同批修改：next/00（关键字表上下文关键字说明、§1.5 注、附录 A 产生式、附录 B.2 销项、属性登记表）、surface/01（删第二份 EBNF、§5 闭包示例按裁定）、surface/02 §5（G8）、surface/03（G5 签名）、next/02（G2 / G6 写法）、next/04（G5）、next/05（`@safe` 附着位置）；
- 文法真值源变更后 `grammar-sync` 生成、`grammar-check` 校验；编译器按新产生式更新解析（属语法切换，按 2026-10-25 裁定须同步），语义检查（属性登记、闭包参数推导、`static` 常量判定）推迟；
- 跨卷示例改写先导出 `surface_terms` 快照作基线，改后做结构差分，差异逐条登记；
- 验收：解析器正反例、`grammar-check`、`diag-check`、全量测试、seed_10；审计 D3 预期下降（G1、G2、G5、G6、G8 消除的解析失败段），实测回填。
