# Jenny 语言候选特性提案总索引（Feature Proposals Master Index）

> **定位**：本目录存放已完成深入设计与安全公理推演、等待最终评审合入正式规范卷（`core/`、`surface/`、`next/`）的语言与标准库演进提案。
> **规范入口**：[`../README.md`](../README.md)
> **全量实施路线对标**：表中“建议实施阶段”严格对齐 [`../../../plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) 的阶段划分（阶段 1 `M3+M4+next/01` → 阶段 2 `M5 同步存储域` → 阶段 3 `M6 并发纤程` → 阶段 4 `next/06 FFI 与 C99 原生后端` → 阶段 5 `高性能与标准库扩展`）。

---

> **2026-11-02 阶段 2 统一评审**：批次 2 及 P-18、P-19 共 10 份均需修订或拆分，详见[评审报告](../../../tests/2026-11-02_stage2_proposals_review.md)与[并入计划](../../../plan/stage2_proposal_integration_plan.md)；评审要求的用户裁定已于同日全部作出。
>
> **2026-11-17 状态核对**（验收线，[清点报告](../../../tests/2026-11-17_proposal_status_inventory.md)）：P-20、P-22 改为已落地；P-26、P-27、P-28 的前置条件都已满足，改为“待排期”；P-29 已派起草（`T-20261116-p29-variadic-type-params-proposal`），2026-11-17 提案 `v1` 已写完，待评审，已登记下表。
>
> **2026-11-10 状态核对**（验收线）：下表状态已按各提案卷首、并入计划、验收报告与提交记录逐份核对更新，各提案卷首加了“状态（2026-11-10 核对）”一行。阶段 2 待并入、尚未拍板的清单见下文 §4；§3 里“批次 2”的划分已由[并入计划](../../../plan/stage2_proposal_integration_plan.md)的批次 2A～2D 取代，以并入计划为准。

## 1. 提案全景总表（共 29 份，按优先级与实施阶段排序）

| 编号 | 提案名称与文件链接 | 优先级 | 当前状态 | 建议实施阶段 | 关联规范卷 | 核心解决的问题与关键设计 |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **P-17** | **[编译期常量 `const`、受控常量泛型 `<T, const N: isize>`、类型别名 `type`、`isize`/`usize` 平台透明别名、类型集约束 `<T: A \| B>`、`ptr<T>` 与内建蓝图直通提案](./const_and_executable_builtin_jni_proposal.md)** | **P0**<br>*(内建蓝图直通 & `const`/`type`)* | **已拍板并合入**<br>`v9` *(P17-1..5 已落地)* | **阶段 2 入口**<br>*(紧随 `S1.5` 后已落地)* | `next/00`, `next/01`, `next/08`, `next/09`, `next/10`, `core/01`, `core/04`, `surface/03`, `next/02`–`05` | • 引入 `const` 编译期常量声明（强制机器可读初值 `= Expr`，浮点特殊值复用 IEEE 754 `1.0 / 0.0` 等，`static` 收敛为 `shared(mode)`/`FiberLocal`/`ThreadLocal` 与 `@tls static`）与受控常量泛型参数 `<T, const N: isize>`（完整表达 `Array<T, const N: isize>` 及 `array(T, N)` 布局）<br>• 将 `isize`/`usize` 定义为平台字长透明别名（64位 `i64`/`u64`、32位 `i32`/`u32`，基础标量精简为 12 个定宽原语，`void`/`never` 保留字不生成 `StructDecl`），并将 `.len()`/`.cap()`/下标与内部长度字段统一为 `isize`<br>• 补齐顶层 `type` 别名（递归区分 `ValueTypeAlias` 与 `TypeSetAlias`，循环报 `E0342`）与 `<T: A \| B>` 类型集约束（字典模式候选序号 `__ts_Tj` witness + 编译期参数化效果摘要 `EffectSummary.setCalls`，值位置误用报 `E0343`）、`@builtin` 封闭 Schema、6 算子受控 `evalLayout` 与 `FaultCode` 内建枚举 |
| **P-20** | **[`handle(own) T` 唯一所有权主柄与 `handle T` 默认弱柄分离提案](./handle_unique_ownership_and_weak_split_proposal.md)** | **P0**<br>*(存储域核心增强)* | **已合入并落地**（规范 2026-11-12 `S2.2-0` 合入并验收；实现随 `S2.2`，2026-11-17 带已知项准出）<br>`v3.1` + 附录 F；2026-11-11 整案拍板<br>*(`P20-R1`～`R11` 已裁定，见[终检报告 §7](../../../tests/2026-11-11_p20_precheck_report.md)；合入记录见[任务日志](../../../log/tasks/T-20261111-s2-2-0-p20-spec-landing.md))* | **阶段 2 (`S2.2` 前)**<br>*(在 `S2.2` Handle 实现前合入 `next/05`)* | `next/05`, `next/00`, `next/01`, `next/08`, `next/10`, `core/02`, `core/05` | • 将句柄拆分为唯一所有权主柄 **`handle(own) T`（`UniqueMove ∧ NeedsDrop`）** 与默认弱柄 **`handle T`（`TrivialCopy`）**，消除手动 `invalidate()` 与观察者越权销毁隐患<br>• `new handle T { ... }` 返回 `handle(own) T`，离开作用域或 `drop h` 时自动推进 `gen++` 并析构对象（若仍有外部存活 `borrow` guard 则走延迟析构 `Deferred`）<br>• 主柄经 `.weak()` 派生 `8B` 弱句柄 `handle T`，支持 `is_borrowed()` 与 C15 规范化 `Eq` |
| **P-21** | **[全局共享 `ArenaTable`、归属域迁移（`owner_domain`）与 Arena 跨线程所有权移交（`Send`）提案](./arena_cross_thread_transfer_and_global_table_proposal.md)** | **P0**<br>*(Arena 跨线程增强)* | **甲、乙已拍板**（2026-11-17），**待合入**（S2.3 前）<br>`v2.1` *(甲已并入 `P-07 §3.3`；丙随 `S3.x`，合入前补推演)* | **阶段 2 (`S2.3`) ～ 阶段 3 (`S3.x`)**<br>*(`S2.3` 实现全局表结构；`S3.x` 合入跨线程 `Send`)* | `next/04`, `next/02`, `next/03`, `next/01`, `core/00`, `core/04`, `core/05`, `runtime/03` | • 将 `ArenaTable` 由线程私有提升为**进程级全局分段表**，表项增加 64 位单调不回绕归属域 `owner_domain` 与载体侵入式双向链表；保持 `DomainBound = true`（`WorkStealing` 投递入口禁跨 `.await`、`core/04 §2.2` 禁入错误载荷 `E0217`、禁入 `ThreadLocal` `E0713`）的同时，对 `next/02 §5.1` 封闭的静态单主路径 `BumpArena` 与品牌闭合的 `arena T` 族开放 `Send = true, Sync = false`<br>• 支持“Arena 静态节点树 + 运行期对象树（持无品牌 `arena T`）”及 `Document` 品牌宿主跨线程移交所有权：发送端校验 `borrow == 0`（非零逆序回滚并报 `RUNTIME_BORROW_VIOLATION`）置 `UNBOUND`，接收端认领 `owner_domain = current_domain`，原线程残留指针 `get()` 自动得 `Invalid` |
| **P-22** | **[检查器默认拒绝与健全性矩阵提案](./checker_fail_closed_soundness_proposal.md)** | **P0**<br>*(健全性结构修复)* | **已拍板并落地**<br>*(S2.1b 的 b-0～b-5 全部完成，2026-11-10 阶段复验通过)* | **阶段 2 (`S2.1b`，`S2.2` 前)** | `core/01`, `core/03`, `surface/02`, `next/08` | • `Origin` 全函数，算不出时拒绝<br>• “未知类型不报”改为“类型必须确定”<br>• 定长数组比较长度，下标收紧为 `isize`<br>• 视图逃逸矩阵与类型矩阵进回归 |
| **P-24** | **[`impl` 目标模式与不相交特化提案](./impl_target_patterns_and_disjoint_specialization_proposal.md)** | **P0**<br>*(健全性修复与规范补缺)* | **已拍板并落地**<br>`v1.2` *(S2.1b-3；b-3 准出 2026-11-09 有条件通过)* | **阶段 2 (`S2.1b-3` 返工同批)** | `next/01`, `next/08`, `next/10`, `core/02`, `surface/02` | • 规定 `impl` 目标是模式，只对匹配的实例生效；同名成员与 Trait 实现的目标不得相交（全部按建议采纳方案 D 不相交特化）<br>• 关闭 `W<heap i64>` 调用 `impl W<i32>` 方法及 `desugar.ts` 丢弃 `self` 目标实参造成的 `DOUBLE_DROP`/`STALE_REF` 内存违例，关闭同名方法在 `sigs`/`FlowImpl`/`gen.ts` 中后写覆盖前写与空块盖章 `impl Tr for τ {}` 漏检目标涵盖<br>• 不做重叠特化和布局特化，不改字典 ABI |
| **P-25** | **[取消视图隐式构造与统一栈 `dyn` 来源提案](./view_conversion_and_dyn_origin_proposal.md)** | **P0**<br>*(健全性修复与语言规则简化)* | **已拍板并全部落地**<br>`v2.2` *(组 1 随 S2，组 2、组 3 随 S3 / S5e；S5 验收带已知项通过)* | **阶段 2 (`S2.1b-3` R15 `S1`–`S5`)** | `core/01`, `core/03`, `next/01`, `next/08`, `next/10` | • 取消 `[N]T → []T`（含位置数组字面量进 `[]T` 位，Q9）、`Vec<T> → []T`、`String → str` 三种隐式视图构造，统一显式写 `.as_slice()` / `.as_str()` / `a[i..j]`；保留 `literal → str` 与 `literal → String`，修复 `core/01 §1.4` 与 `§3` 的矛盾；在 `next/10` 为 `[N]T` 登记 `as_slice(self) -> []T`，禁止 `[N]T`/`Vec<T>` 接收者隐式降级调 `[]T` 方法或 `impl for []T`<br>• 统一栈借用 `dyn`（及 `mut dyn`）对一切具体来源 `x` 的来源规则为 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$，规定 $\text{PlaceRoot}(\text{literal}) = \{\texttt{Static}\}$（Q7，`literal → dyn` 接受）与非字面量临时视图右值 $\text{PlaceRoot}(e) = \{\texttt{Temp\_stmt}\}$ 禁直接入栈 `dyn`（Q8，报 `E0207`），删除 `core/03 §3.1` 与 `next/01 §2.1` 中针对纯视图/只含视图记录的复制特判，同步统一 `jrt.dynOf` 为位置引用（暴露并关闭 `E28` 中 28/29 格 `UAF`/`STALE_REF`）<br>• 明确块尾值含本块局部令牌时的出口拦截诊断码（`core/03 §3.2` 末）：经 `return`/函数尾逃逸报 `E0207`，进入外层绑定/字段/实参致源失效报 `E0202` |
| **P-26** | **[结构体字段可见性提案](./struct_field_visibility_proposal.md)** | **P1**<br>*(规范缺口，A 级语言变更)* | **已拍板**（2026-11-12）<br>`v2` + 附录 C，**待排期**（前置“`S2.2` 之后”已满足，`S2.2` 2026-11-17 准出；交接单 [`T-20261117-p26-field-visibility`](../../../handoff/T-20261117-p26-field-visibility.md) 已起草，建议排在 `S2.3` 之后）<br>*(2026-11-11 `v1` 初稿 `claude-code`、`antigravity` 评审附录 B → 修订 `v2` 附录 D → 定点复核通过附录 E；2026-11-12 §9 全部 12 项按建议拍板见附录 C)* | **`S2.2` 之后**<br>*(R5f：不阻塞 `S2.2`；拍板后开独立切片)* | `surface/02`, `next/08`, `next/00`(旁注、变体载荷产生式), `next/10`(旁注) | • 来源台账 `D61`：采用**方案 B（默认模块内私有，`pkg` 包内，`pub` 公开）** + 模块级边界（`FV-7` `impl` 不带跨模块特权） + `.jni` 列出全部字段（表示 `(i)`） + 新增 `E0519_FIELD_NOT_VISIBLE` 覆盖读、写、构造、模式、函数字段调用、类型集投影、`delegate` 七类站点<br>• 构造采 `FV-5(b)`（不可见字段全有默认值可省略构造，含无默认值不可见字段禁跨模块字面量构造）；结构体模式采 `11a`（允许省略不可见字段且保持穷尽，点名不可见字段报 `E0519`）；变体载荷随变体公开并拆出不带 `Visibility` 的 `VariantField`（`FV-10`）<br>• 配对 `.jni`/`.jn` 采 `12a`（`.jn` 可省略 `struct`，若写须逐项一致且 `mergePairedAst` 以 `.jni` 为准，不一致报 `E0317`）；方法可见性拆 `D76` 另案；`P20-R12` 已闭环（仅显式 `pub` 开放主柄字段销毁权） |
| **P-27** | **[可空切片写法 `[]? T` 提案](./nullable_slice_syntax_proposal.md)** | **P1**<br>*(写法易读错，A 级语言变更)* | **已拍板**（2026-11-12）<br>`v2` + 附录 C、E，**待排期**（前置合流已于 2026-11-12 完成；交接单 [`T-20261112-p27-nullable-slice-impl`](../../../handoff/T-20261112-p27-nullable-slice-impl.md) 已起草、未执行）<br>*(2026-11-11 `v1` 初稿 `claude-code`、`antigravity` 评审附录 B → 修订 `v2` 附录 D；2026-11-12 定点复核通过附录 E，§10 共 10 项拍板见附录 C)* | **`S2.1c` 与 `S2.2-0` 合流后独立小切片**<br>*(不阻塞 `S2.2`；避免与 `S2.2-0` 真值源冲突)* | `next/00`, `core/04`, `core/01`, `next/08`, `next/10`(旁注) | • 来源台账 `D71`：新增与 `heap? T` 同构的 **`[]? T`（≡ `([]T)?`）与 `[N]? T`（≡ `([N]T)?`）**，保留 `([]T)?` 等价无警告，诊断与打印器统一显示前缀形 `[]? T` / `[N]? T`（元素后缀可空显示 `[](T?)`）<br>• 裸写 `[]T?` / `[N]T?`（含数组构造头与 `new stack`）在直接元素由后缀产生式 `TypeExpr = BaseType "?"` 产出时由解析器直接报结构化警告 **`W0304_AMBIGUOUS_NULLABLE_ELEMENT`**（含义不变，`@safe` 不可消，零新增 AST 键；`[]? T?` 报 1 次）；`[N]? T { … }` 构造头复用 `E0105` 给针对性报错<br>• 同切片一并修复四处类型拼串两义（`showType`、`implEntityKey` 改 `?(…)` 无歧义键并删 `core/ast.ts` 重复定义、`layoutInstKey`，关闭台账 `D94` 与 `D71`） |
| **P-28** | **[显式顶层解引用与整点位投影运算符（`*expr`）设计提案](./explicit_deref_place_proposal.md)** | **P1**<br>*(表达力缺口，A 级语言变更)* | **已拍板**（2026-11-13）<br>`v2` + 附录 C、E，**待排期**（前置 `S2.2-2` 已完成；交接单 [`T-20261117-p28-explicit-deref`](../../../handoff/T-20261117-p28-explicit-deref.md) 已起草，排在 P-27 之后）<br>*(2026-11-13 `v1` 初稿 `antigravity` → `claude-acceptance` 评审附录 B → 修订 `v2` 附录 A/D → 定点复核通过附录 E；同日 `Q1`～`Q7` + `R1`～`R3` 共 10 项全部按推荐拍板见附录 C)* | **`S2.2-2` 后独立切片 `S2.2b` 落地 `heap`+`borrow`**<br>*(`arena`/`gc`/`raw` 作 §3.6 方向约定随 `S2.3`/`S2.4`/`S4.1` 复核)* | `next/00`, `next/08`, `core/02`, `core/03`, `core/05`, `next/05`, `surface/01` | • 规范性范围限定于 **`heap`（`heap T` / 窄化后 `heap? T`）与 `borrow`（`borrow T` / `borrow(mut) T`）**：在 `UnaryExpr`（第 2 级前缀）与递归 `LValue` 中引入统一前缀 `*`（丢弃型纯 `*e` 语句报语义警告 `W0305_UNUSED_VALUE` 且 `@safe` 不消警；模式匹配内层变体统一显式写 `*p`；`heap T` 写权限与 `borrow(mut) T` 统一要求可变根报 `E0106`），保住 `E0216` 与“不在一般 `val` 位置引入局部借用引用（`E0211`）”<br>• 打通 `foo(*p)`（含 `heap fn` 只读借出栈闭包、`borrow Impl` 擦除入栈 `dyn`、`*a + *b` 二元算符）、`bar(mut *p)`、`sink(own *p)`（仅拥有 `heap T` 支持消费拆盒释壳）与 `*p = rhs`（严格执行 `core/02 §3.1 第 7 条` 先写后析构协议）；禁止 `heap dyn P`、`handle`、`shared`、未窄化 `T?` 上写 `*`（复用 `E0345` 附定制修复提示）<br>• 存档 21 个现状探针（`docs/tests/2026-11-13_explicit_deref_probes/`）；检出的 3 项现行 `heap T` 缺陷登记台账 `D97`～`D99`（`Q2=A` 已解锁 `D99`）并经 `T-20261113-heap-box-soundness` 独立先行修复 |
| **P-29** | **[可变个数泛型参数 `...T` 与元组声明提案](./variadic_type_params_and_tuple_declaration_proposal.md)** | **P1**<br>*(表达力缺口，A 级语言变更)* | **评审：须修订到 `v2`**（2026-11-17 `v1`，[附录 B](./variadic_type_params_and_tuple_declaration_proposal.md#附录-b评审意见)：2 Major，集中在 `val` 解构的所有权语义）<br>*(用户 2026-11-16 定起点：`t.p0`、`...T` 只用于内建声明、元组模式补齐、`t.0` 专用码、`()` 报错；2026-11-17 `claude-code` 起草，交接单 [`T-20261116-p29-variadic-type-params-proposal`](../../../handoff/T-20261116-p29-variadic-type-params-proposal.md)；评审由 `claude-acceptance` 做，通过后交用户拍板；拍板前不改现行规范、编译器、语料)* | **与台账 `D134` 同批落地**<br>*(排在 `P-27` → `P-28` → `S2.3` → `P-26` 之后、`S3.3` 通道之前；第二步随 `@spin` 回归开放，不排期)* | `next/00`, `next/08`, `next/10`, `core/01`, `core/02` | • 元组今天只能构造 / 传递 / 比较，**读不出分量**（`t.0`、`val (a, b)`、`match` / `is` / `for` 元组模式都在解析层报 `E0105`；`t.p0` 也不通：元组没有字段声明，`E0348`）；`next/10` 有元组一行却没有内部名，`()` 作类型零诊断<br>• 设计：新增只能用于 `@builtin` 声明的参数包 `<...T>` 与字段 `pub ...p: T`，`struct Tuple<...T>` 声明元组，`(A, B)` 是 `Tuple<A, B>` 的写法；`t.pN` 是普通字段访问，全部复用结构体字段规则；元组模式（至少两项）进 `Pattern` 与 `for`；`t.0` 报 `E0114` 带改写；`...T` 在用户代码里报 `E0115`；`()` 报错<br>• 布局、所有权分类、`type_id`、`jrt` 值表示零变化（元组与结构体走同一个布局函数）；待裁定 9 项（元数上限、`()` 的码、约束与 `impl`、诊断显示等） |
| **P-18** | **[无载荷 `enum` 底层整数类型绑定（`: IntType`）、显式判别值（`= ConstExpr`）与安全互转提案](./enum_backing_type_and_discriminants_proposal.md)** | **P1**<br>*(系统与协议枚举)* | **已拍板**（2026-11-10）<br>`v3`，待 S2.7b 合入<br>*(批次 2D 第 2 步，S2.7b)* | **阶段 2 / 阶段 4**<br>*(与 `P-17` CTFE 及 `P-02` C FFI 协同)* | `next/00`, `core/01`, `next/01`, `next/06`, `next/08`, `next/10` | • 支持 `pub enum Name : IntType { Variant = ConstExpr, ... }` 显式指定底层定宽整数类型与稀疏/负数判别值（CTFE 求值、未指定项自动 `+1`、判别值唯一性检查 `DUPLICATE_ENUM_DISCRIMINANT`）<br>• 轻量非对称安全互转：`e.as<IntType>()` 转整数，`n.try_as<EnumType>() -> EnumType?` 返回可空类型免抛异常（禁止免检 `.as<EnumType>()` `UNCHECKED_ENUM_CAST`，守恒 $\Omega_1$）<br>• C FFI 边界与 `@repr(C)` 字段统一使用定宽整数（`FfiSafe(Enum) = false`），跨界后用 `try_as<E>()` / `as<Int>()` 互转 |
| **P-23** | **[`enumerate` 与 `iterate` 的内建声明及统一迭代协议提案](./builtin_iteration_declaration_proposal.md)** | **P0**<br>*(单一真值源修复)* | **已拍板（实施拆分）**<br>`v2.3` *(第 1 步已落地；第 3 步 `yield` 开放范围待 S2.7a 前裁定)* | **阶段 2 (内建部分 `S2.1b` / `S2.3` 联动 / `S2.7a–b` 标准库)** | `next/00`, `next/10`, `next/08`, `core/01`, `core/02`, `core/03`, `core/05`, `next/03`, `next/04`, `surface/01`, `P-17`, `P-03` | • 以 `iter fn` 统一全语言借用迭代协议：区分借用遍历（`for ... in c` 脱糖为 `for ... in c.iterate()`）、消费式遍历（`for own x in own c`，覆盖一层 `heap` 解壳后的 `Vec<T>`/`[N]T`，不经 `iterate`）与 `next/03 §8.4` `gc` 路径独立脱糖，废除表 1 `iter_elem` 与 `P-17 §2.3` `Iterable<T>` 双轨制<br>• `next/10` 表 4 新增 `形态（kind）` 列（`iter`），一行一签名登记序列族 `iterate`/`enumerate`、整数范围族 `iterate(self) -> T`（生成独立 `impl<T: Int>` 并校验 `impl` 约束，闭区间防 `T.MAX` 溢出）与字符串族 `iterate(self) -> char`<br>• 锁死 D1–D9、Q1–Q6 与 C.5：声明处泛型代入前的顶层 `-> (A, B)` 二元负载与 `yield (e1, e2)` 字面量配对、禁递归展开、`decl_check` 对 `<iter-call> \|> ...` 报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`、未知名类型报 `E0348`、无 `iterate` 类型（含任意类型形参 `T` 与 `SlotBuf`）统一报 `E0345`、类型集 `TrivialCopy`/`¬IsView` 完整推导（有约束 `Vec<T>` 形参误报并入 `S2.1b` `R5-M4`） |
| **P-19** | **[吸收 Odin 语言优秀工程特性的语法与类型增强提案](./odin_inspired_ergonomics_proposal.md)** | **P2**<br>*(数据导向增强)* | 待评审<br>`v1` *(拆分成案，不进阶段 2)* | **阶段 2 ～ 阶段 5**<br>*(按特性分批合入)* | `next/00`, `core/01`, `core/02`, `core/04`, `next/10` | • **`[Enum]T` 枚举索引定长数组**：以紧凑枚举为数组长度与下标类型，编译期 100% 免越界检查，具名初始化强制穷尽检查<br>• **`bitset<Enum[, UInt]>` 内建位集合**：零开销强类型标志位集合，支持 `\|`/`&`/`^`/`~`/`.contains()`/`.count()` 且兼容 `@repr(C)`<br>• **词法块级 `defer { ... }`**：与自动 RAII `drop` 正交互补（禁 `return`/`raise`/`.await`），服务 C FFI 清理与状态恢复<br>• **短数组 `.xyzw`/`.rgba` 分量投影与 Swizzling**，以及与 Odin `or_return`/`#soa` 的对照 |
| **P-14** | **[语言内建基础类型（`builtin`）单一真值源、双路生成（`.jni` 展示蓝图 + 编译器规则表）与 `builtin` / `std` 分层设计提案](./builtin_types_jni_blueprint_proposal.md)** | **P0**<br>*(内建真值源)* | **已拍板并合入**<br>`v5` *(S1.4c-1 落地)* | **阶段 1 末**<br>*(S1.4c-1 已落地)* | `next/10`, `surface/02`, `surface/03`, `core/01`, `core/04`, `next/01`, `next/08` | • 确立 `docs/design/specs/next/10_builtins_registry.md` 为第四个单一真值源（含显式 `状态`/`依赖提案` 列、1-row-per-method 确定性 Schema 与 `AnyError` `UniqueMove ∧ NeedsDrop`、`Range<T>` `Structural(T)` 修正及 `E0515_TRAIT_BOUND_UNSATISFIED` 泛型约束诊断），通过 `jenny builtin-sync` **双路生成** `library/builtin/*.jni` 与 `compiler/src/sema/builtins.gen.ts`<br>• 划清 `builtin`（全局免 `import`、保留属主 `"<builtin>"`、64 位复合错误码高 32 位键 `"builtin.<ErrorName>"`）与 `std`（显式 `import std.<submod>`）的边界，补齐内建方法错误通道与孤儿规则（`E0513_ORPHAN_IMPL`） |
| **P-15** | **[语言运算符完整语义体系与 `@operator` 受控重载闭环提案](./operators_and_overloading_proposal.md)** | **P1**<br>*(算符闭环)* | **已拍板并合入**<br>`v3` *(S1.4c-2 落地)* | **阶段 1 末**<br>*(S1.4c-2 已落地)* | `next/00`, `next/01`, `core/01`, `core/02`, `core/03`, `next/08`, `next/09`, `next/10` | • 建立全语言 14 级运算符的四类划分（控制流与类型查询禁重载、`Eq`/`Ord` 比较桥接、`@operator` 算术/位运算白名单、容器下标 `FlowContract` 接入与复合赋值遵守 `core/02 §3.1/§3.2` 先覆盖写入再 `drop` 旧值的三步协议，禁止 `own self` 算符参与 `op=`）<br>• 新增编译期/泛型类型查询内建算符 `sizeof<T>() -> usize`、`alignof<T>() -> usize`、`typeid<T>() -> u64`（`JnTypeDict` 保守前置槽位 0 扩为 9 元组 + 完备 `CanonicalTypeKey` 全图碰撞检验 `E0341` + 视图禁止 `E0340`）与动态特征对象 `.dyn_type_id() -> u64`（禁设 `typeof`）<br>• 清理 `next/01 §1.2` 幽灵算符 `<=>`，明确 14 个 `@operator` 白名单、接收者三态与跨 `impl` 块包级唯一性（`E0317`） |
| **P-16** | **[编译期结构自省（`typeinfo<T>()` / `@spin for`）与 `@meta` 元数据驱动代码生成提案](./compile_time_reflection_and_meta_attributes_proposal.md)** | **P1**<br>*(静态反射与 `@meta`)* | **退回**<br>移出阶段 2 | **阶段 2 / 阶段 3**<br>*(随 `P-07` `@spin` 与 `next/01` 泛型单态化协同落地)* | `next/00`, `next/01`, `next/08`, `next/09`, `next/10`, `surface/02` | • 补齐编译期类型查询五元组（新增 `typename<T>() -> literal` 与 `typeinfo<T>() -> TypeInfo`）及 `.rodata` 静态只读描述表（`TypeKind`/`MetaAttr`/`FieldInfo`/`VariantInfo`/`TypeInfo`）<br>• 新增 `@meta(key[, value])` 受控用户自定义元数据属性（允许多个，参数限定为编译期字面量），供模板元编程读取字段/类型标注生成序列化、ORM、CLI 解析与运行期反射表<br>• 新增 `@spin for field in fields_of<T>()` 编译期静态结构展开与 `obj.(field.member)` 字段投影（封装边界内限当前模块私有字段，跨模块仅展开 `pub` 字段） |
| **P-13** | **[Jenny 包与模块系统（`Tapestry.toml` 统一索引、`mod.jni` 约定与三平面编译元数据）设计提案](./package_and_module_system_proposal.md)** | **P0**<br>*(S1.4b 阻塞项)* | **已拍板并合入**<br>`v1.3` *(S1.4b 落地)* | **阶段 1 阻塞门禁**<br>*(S1.4b-3 / S1.4b-4 规范回填与多模块打通)* | `surface/02`, `core/03`, `core/04`, `next/08` | • 以 `Tapestry.toml` 作为包的唯一物理根边界与 `[modules]` 声明式索引（裁撤 `pkg.jni`，统一 `mod.jni` + `mod.jn` 约定与 `vis = "pub" \| "pkg"` 两级可见性）<br>• 补齐模块三平面架构（`.jni` + `.jn` + 编译产物四项元数据 `jni_abi_hash` / `FlowSummary` / `EffectSummary` / `GenericCtorFacts`）与跨模块 `FlowImpl` 检查<br>• 统一全包 `[package] allow_effects`、`[ffi]` 强制显式登记（缺登记报 `E0514`）、`@scope/name` 全局标识与 SemVer 兼容约束交集解析、包配置与平台构建彻底剥离 |
| **P-01** | **[目标平台 32/64 位数据模型与物理布局 ABI 规范提案](./target_abi_and_32_64_layout_proposal.md)** | **P0**<br>*(架构底座)* | **§2–§3 已合入**<br>`v2`，§4 待 S4.0 | **阶段 1–4 贯穿**<br>*(阶段 1/2 规范回填；阶段 4 S4.0 C99 后端前冻结)* | `core/01`, `core/04`, `next/00`–`05` | • 将硬编码的 64 位字节数参数化为字长 $P \in \{4, 8\}$（32 位切片/字符串 `8B`、容器 `12B`、双字原子 `8B`）<br>• 锁定 `ptr - 8` 头 8B 对齐不变量与 `String?` 空位优化（$2P$ 零膨胀）<br>• 区分 Jenny 内部调用约定与宿主 C ABI（消解 Windows x64 vs System V 16B 寄存器差异） |
| **P-02** | **[C FFI 互操作、外源内存 `raw T` 与域际边界（`next/06`）闭环提案](./c_ffi_and_domain_boundary_completion_proposal.md)** | **P0**<br>*(草案转正阻塞项)* | 待评审<br>`v2` | **阶段 4**<br>*(S4.1–S4.2，`next/06` 与 C99 后端联调)* | `next/06`, `core/00`, `core/05`, `next/00`, `next/08`, `next/09` | • 消解 `next/06` 全部 13 项 `🔬`：砍掉复杂的跨域图克隆原语，聚焦外源内存与 FFI<br>• 明确 `raw T` / `raw(mut) T` / `raw? T`、`uncheck(ffi)` 借用冻结窗口（防容器重分配悬垂）<br>• **`@repr(C)` C11 风格数据布局**：字段默认全 `pub`、仅限 `FfiSafe` 平凡值，支持顶层与内联匿名 `union`/`struct`、`: width` 位域、`align(N)`/`packed` 及全内存域准入矩阵<br>• 定义 `FfiSafe(T)` 准入谓词（`E0601`）、`Tapestry.toml` `[ffi]` 静态/动态链接与入库权限审计、反向导出 C ABI（`@export_c`、`staticlib`/`cdylib` 与 `.h` 头文件自动生成） |
| **P-03** | **[标准库核心容器（`HashMap`/`HashSet`/`VecDeque`）、相等哈希契约与 `std.mem` 原语提案](./stdlib_collections_cmp_and_mem_proposal.md)** | **P0**<br>*(核心底座)* | **Part A 已合入 (`S1.4c-3`)**<br>Part B **未拍板**，待修订到 `v4`<br>*(批次 2D 第 5 步，S2.7b)* | **阶段 1 末 / 阶段 2**<br>*(`Eq`/`Hash`/`std.mem` 已于 S1.4c-3 落地；容器随阶段 2/4)* | `surface/03`, `core/01`, `core/02`, `next/01`, `next/05`, `next/08`, `next/10` | • 完整 `Eq`/`Ord`/`Hash` 合成矩阵（排除 `handle T` 与 `f32`/`f64`，字符串族 32 位缓存零扩展 `h32.as<u64>()`，名义 `struct`/`enum` 递归派生 `Eq`+`Hash` 不派生 `Ord`，补齐成组覆盖双向一致性与 `E0511`/`E0515`）<br>• `HashMap<K, V>` 查询与移除严格对齐 `UniqueMove` 所有权三分流<br>• 补齐 `mem.replace` / `mem.swap` / `mem.take` 编译器白盒内建与按 `core/02 §2.1` 求值即进入规则拦截同根重叠（`E0106`/`E0201`）、定宽字节序/位模式转换逐类型矩阵与 `try_reserve` 可恢复分配 |
| **P-12** | **[Jenny 运行期库（`libjenny_rt`）分层架构、按需裁剪与模块拆分提案](./runtime_library_architecture_proposal.md)** | **P0**<br>*(运行期总纲)* | 待评审<br>`v1` | **阶段 1–4 贯穿**<br>*(阶段 1–3 指导 `jrt`；阶段 4 指导 C99 `libjenny_rt`)* | `core/00`–`05`, `next/01`–`07`, [`runtime/*`](../runtime/README.md) | • 确立 `libjenny_rt` 四层 12 组件架构与 `__jn_*` 原语 ABI，支持按所用存储域与 `gc_policy` 零膨胀裁剪链接<br>• 新建 [`docs/design/specs/runtime/`](../runtime/README.md) 独立目录，将 7 个复杂运行期子系统拆分为专卷设计 |
| **P-04** | **[GC 纯引用计数编译选项（`gc_policy = "rc_only"`）提案](./gc_acyclic_compile_option_proposal.md)** | **P1**<br>*(存储域核心增强)* | **未拍板**，待修订到 `v4`<br>*(批次 2C：S2.4、S2.7；阶段 2 准出要求)* | **阶段 2**<br>*(S2.4，随 `next/03` GC 与托管堆同步落地)* | `next/03`, `surface/02`, `next/08` | • 三层协同：编译期类型图检查报非阻断警告 `W0301` → 调试/测试版域退出第 5 步精确检测残余强引用环报 `W_RT_GC_CYCLE`（0 误报） → 发布版完全关闭成环检测与后备追踪（0 Tracing GC、无影子栈） |
| **P-05** | **[String 内部编码与 ASCII 快速路径（UTF-8 + `is_ascii` + UTF-16）提案](./string_encoding_ascii_tag_and_utf16_proposal.md)** | **P1**<br>*(核心类型增强)* | **§3.1 已合入**<br>§3.2.2 API **未拍板**，待修订到 `v3`（S2.7b）；`WCStr` 待 S4.1 | **阶段 2 / 阶段 4**<br>*(API 表面随阶段 2；位域与 Windows FFI 随阶段 4)* | `core/01`, `surface/03`, `next/06` | • 利用 `String`/`str`/`literal` 第二字最高位 `bit (W-1) = is_ascii`（`bit (W-2) = is_rc`），使 ASCII 文本获得 $O(1)$ 字符索引与快速大小写转换<br>• 提供显式 UTF-16 转换与 Windows 宽字符 `WCStr`/`WCString` FFI 桥接 |
| **P-06** | **[可变字符串构建器 `StringBuf`、类型安全格式化与多行/原始字符串提案](./string_formatting_builder_and_literals_proposal.md)** | **P1**<br>*(高频开发体验)* | **未拍板**，待修订到 `v2`<br>*(批次 2D 第 1、4 步，S2.7b)* | **阶段 2 / 阶段 4**<br>*(多行/原始串文法随阶段 2；`StringBuf`/`Format` 随阶段 2/4)* | `surface/03`, `core/01`, `next/00`, `next/08` | • `StringBuf` 预置 `ptr - 8` RC 头并增量维护 `is_ascii`，实现 `into_string(own self)` **$O(1)$ 零字节拷贝冻结**<br>• 单一 `Format` 契约 + 编译期展开的 `str.fmt(...)`（零运行期格式串解析开销）<br>• 补齐 `"""..."""` 多行字符串（自动剥离缩进）与 `r"..."`/`r#"..."#` 原始字符串（销项 `next/00` B.2 #5） |
| **P-07** | **[编译期元编程 `@spin` 语义边界与语法遗留项收口提案](./compile_time_spin_and_syntax_tail_proposal.md)** | **P1**<br>*(文法未决项清零)* | **§2.3、§3.1、§3.2 已合入**<br>**§3.3、§3.4 已拍板**（2026-11-17 整节拍板），待随 S2.3 前置合入；**§3.3 的 2026-11-17 修订经复审须修订**（[附录 B](./compile_time_spin_and_syntax_tail_proposal.md#附录-b33-2026-11-17-修订复审claude-acceptance2026-11-17)：3 Major，另 2 项请用户确认），修好前不合入<br>`@spin` 语义待阶段 3 后 | **阶段 2**<br>*(`S1-8` 与 `arena []T`/`arena(mut) []T` 随 S2.3 Arena 落地)* | `next/00`, `next/04`, `next/08`, `next/09`, `next/10` | • 收敛 `@spin if` 平台谓词集与 `@spin fn`/`@spin expr` 纯函数 CTFE 沙箱（防死循环步数上限）<br>• 裁撤无产生式的 `@spin dsl` 与 `@apply`（销项 B.2 #6），移除悬空保留字 `try`（49→48，销项 B.2 #1）<br>• 将 Arena 字符串与动态切片分配统一为 `a.alloc_str(s)` / `a.alloc_slice(s)` / `a.alloc_slice_fill(n, fill)` / `a.empty_slice<T>()`，补齐可写切片 `arena(mut) []T`、元素指针 `s.at(i)`、Arena 内置活跃 `mut` 根对象首地址小栈（8B `void* obj`，放开 `mut self` 与 `mut` 实参，冲突报 `RUNTIME_BORROW_VIOLATION`）、`p == t` 统一比指针身份与 `*p == *t` / `p.get()? == t.get()?` 比内容、显式 `*s` 取视图及窄化默认警告 + `@safe("...")` 消警协议 |
| **P-08** | **[Lock-Free 无锁算法与原子指针（`AtomicHeap<T>` & `AtomicShared<T>`）提案](./lock_free_atomic_pointers_proposal.md)** | **P1**<br>*(并发底座增强)* | 待评审<br>`v2` *(已过评审修订)* | **阶段 3**<br>*(S3.2–S3.3，随 `next/02` 并发与同步原语落地)* | `core/05`, `next/01`, `next/02` | • 拆分为两类正交原语：Part A `AtomicHeap<T>`（$1P$ 独占原子槽，`swap`/`take`/初始化写）与 Part B `AtomicShared<T>`（$2P$ Split-RC 差分引用计数无锁槽，支持并发 `load` 与双内存序 `compare_exchange`）<br>• 补齐全局 `static` 许可集与 `UniqueNode` 零泄漏 Treiber Stack 范式 |
| **P-09** | **[时间原语（`Instant`/`Duration`）与结构化并发超时取消联动提案](./time_clock_and_fiber_timeout_proposal.md)** | **P2**<br>*(并发与系统支撑)* | 待评审<br>`v1` | **阶段 3**<br>*(S3.3–S3.4，随 `next/02` `FiberScope` 取消机制落地)* | `next/02`, `surface/03`, `core/04` | • 类型层隔离单调时钟 `Instant`（防时钟回拨）与日历挂钟 `SystemTime`<br>• `fiber.with_timeout` / `with_deadline` 层级化截止期取交集，到期触发结构化取消并严格等待全体子纤程完成 LIFO `drop` 析构后再返回 `TimeoutError`（守恒 A13） |
| **P-10** | **[结构化多核分相数据并行（`std.fiber.parallel`）提案](./structured_data_parallelism_proposal.md)** | **P2**<br>*(高性能并行扩展)* | 待评审<br>`v2` *(已过评审修订)* | **阶段 3 末 / 阶段 5**<br>*(在 `next/02` 基础纤程闭环后作为高级并行库落地)* | `core/01`, `core/02`, `next/02` | • 提供 `par.for_each`、`par.reduce`（要求 `TrivialCopy + Send + Sync`）、`par.ping_pong`（$O(1)$ 24B `Vec` 头指针交换实现零尾部拷贝）、`par.region` 多相复合并行与不相交分块白盒契约<br>• 定义带故障感知的 `Faulted-Barrier` 退出协议（防工作线程死锁） |
| **P-11** | **[可移植 SIMD 向量化运算支持（`std.simd` & `restrict`）提案](./portable_simd_support_proposal.md)** | **P2**<br>*(高性能计算扩展)* | 待评审<br>`v2` *(已过评审修订)* | **阶段 4 / 阶段 5**<br>*(`restrict` 导出随阶段 4 C99 后端；`std.simd` 随阶段 5)* | `core/01`, `core/04`, `surface/03` | • 层一：纯所有权路径 `mut` 切片/容器形参自动向 C99 导出 `restrict` 指针（移除不安全的自动 `ivdep`）<br>• 层二：`std.simd` 定宽向量值类型（`Simd2<T>..Simd64<T>`，复用 `next/00 §2.2` `SimdN.splat` 关联函数语法）、确定性二叉树浮点归约与防溢出 `0 <= offset && offset <= len - N` 边界证明 |

---

## 2. 阶段实施路线与依赖关系图

```mermaid
flowchart TD
    subgraph Batch0 ["已拍板落地（S1.4b 阶段 1 阻塞门禁）"]
        P13["P-13: Tapestry.toml 包与模块三平面 (已落地)"]
    end

    subgraph Batch1 ["批次 1：阶段 1 末（S1.5 next/01 升格前门禁）"]
        P14["P-14: builtin 单一真值源 next/10 与双路生成 (P0)"]
        P15["P-15: 运算符体系、@operator 与 sizeof/typeid (P1)"]
        P03A["P-03 (前半): Eq / Ord / Hash 合成与 std.mem (P0)"]
    end

    subgraph Batch2 ["批次 2：阶段 2 入口与中段（M5 同步存储域 + 静态元编程）"]
        P20["P-20: handle(own) T 唯一所有权主柄与 handle T 弱柄分离 (P0)"]
        P07["P-07: @spin 边界与 S1-8 / try 收口 (P1)"]
        P16["P-16: 编译期结构反射 typeinfo/@spin for 与 @meta (P1)"]
        P04["P-04: GC rc_only 编译选项 (P1)"]
        P01["P-01: 32/64位数据模型与 ABI 参数化 (P0)"]
        P05["P-05: String is_ascii 与 UTF-16 (P1)"]
        P06["P-06: StringBuf、Format 与多行/原始串 (P1)"]
        P03B["P-03 (后半): HashMap / HashSet / VecDeque (P0)"]
    end

    subgraph Batch3 ["批次 3：阶段 3（M6 并发、纤程与无锁原语）"]
        P08["P-08: AtomicHeap & AtomicShared (P1)"]
        P09["P-09: Instant/Duration 与并发超时联动 (P2)"]
        P10["P-10: 结构化多核分相数据并行 (P2)"]
    end

    subgraph Batch4 ["批次 4：阶段 4 ~ 阶段 5（next/06 转正、C99 libjenny_rt 与 SIMD）"]
        P02["P-02: C FFI 与 next/06 域际边界闭环 (P0)"]
        P12["P-12: libjenny_rt 运行期库四层架构 (P0)"]
        P11["P-11: 可移植 SIMD 与 C99 restrict 导出 (P2)"]
    end

    P13 --> P14
    P14 --> P15
    P15 --> P03A
    P14 --> P16
    P07 --> P16
    P03A --> P03B
    P01 --> P05 --> P06
    P01 --> P08 --> P10
    P09 --> P10
    P01 --> P02 --> P12 --> P11
```

---

## 3. 评审时间窗与进入正式规范批次（Review & Spec-Entry Schedule）

遵循 `AGENTS.md` §3.3“先评审拍板、再同批落地规范与编译器、不留部分卷新部分卷旧”的准则，结合 [`next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) 的卷升格节点（`S1.5` 升格 `next/01` → `S2.8` 升格 `next/07,05,04` → `S3.5` 升格 `next/03,02` → `S4.1` 升格 `next/06`），全体 16 份提案按以下 **5 个批次** 进行评审与合入规范：

| 批次 | 包含提案 | 评审时机（Review Window） | 进入正式规范阶段（Spec-Entry Gate） | 为什么在此节点合入规范 |
| :--- | :--- | :--- | :--- | :--- |
| **批次 0**<br>*(已完成)* | • **P-13**（包与模块系统） | ✅ 已于 `S1.4b` 完成两轮独立评审并拍板 | **阶段 1 `S1.4b-1`～`S1.4b-4`**<br>*(已合入 `surface/02`, `core/03`, `core/04`, `next/08`)* | 解决阶段 1 多模块装载、跨包 `allow_effects` 与 `[ffi]` 阻塞项。 |
| **批次 1**<br>*(当前立即启动)* | • **P-14**（`next/10` 内建真值源与双路生成）<br>• **P-15**（运算符体系、`@operator` 与 `sizeof`/`alignof`/`typeid`）<br>• **P-03 前半**（`Eq`/`Ord`/`Hash` 自动合成规则与 `std.mem`） | **现在（`S1.4b` 已收官，`S1.5` 复验启动前）**<br>*(`P-14 v5`、`P-15 v3`、`P-03 v3 (Part A)` 已完成两轮评审与自查闭环；专项实施计划见 [`s1_4c_batch1_implementation_plan.md`](../../../plan/archive/s1_4c_batch1_implementation_plan.md))* | **阶段 1 末（`S1.4c-1`～`S1.4c-3` / `S1.5` 前置）**<br>*(在 `S1.5` 将 `next/01` 升格为“现行”之前合入 `next/10`、`next/01 §1.2/§2.2`、`surface/03`、`next/00`)* | `S1.5` 的核心任务是将 `next/01`（Trait 与泛型）由“候选”升为“现行”。必须在升格前清掉 `next/01 §1.2` 的幽灵算符 `<=>`、补齐 `@operator` 与 `Eq`/`Ord`/`Hash` 规则，并建立 `next/10` 内建真值源（消除 `surface/03` 重复表）。 |
| **批次 2**<br>*(阶段 2 同步存储域与编译期元编程)* | • **P-20**（`handle(own) T` 唯一主柄与 `handle T` 弱柄分离）<br>• **P-07**（`@spin` 边界、`try`/`@spin dsl` 裁剪、`S1-8`）<br>• **P-16**（`typeinfo<T>()`、`@spin for` 与 `@meta`）<br>• **P-04**（`gc_policy = "rc_only"`）<br>• **P-01**（32/64 位数据模型参数化）<br>• **P-05** & **P-06**（`String` `is_ascii`/UTF-16、`StringBuf`/`Format`、多行/原始串）<br>• **P-03 后半**（`HashMap`/`HashSet`/`VecDeque`） | **分两小步评审**：<br>1. **阶段 2 入口（`S2.1`～`S2.2` 前）**：评审 **P-20 + P-07 + P-16 + P-01**<br>2. **阶段 2 中段（`S2.3` Arena 后、`S2.4` GC 前）**：评审 **P-04 + P-05 + P-06 + P-03 后半** | **阶段 2（`S2.1`～`S2.8`）**：<br>• `P-20` 在 **`S2.2` 开工前** 合入 `next/05`、`next/00`、`next/01`、`next/08`、`next/10`、`core/05 §8`；<br>• `P-07` + `P-16` + `P-01` 在阶段 2 初合入 `next/00`、`next/01`、`next/09`、`core/01`（彻底清空 `next/00` B.2 遗留项）；<br>• `P-04` 随 `S2.4`/`S2.7` 合入 `next/03`；<br>• `P-05`/`P-06`/`P-03 后半` 在 `S2.8` 阶段 2 复验前合入 `surface/03`。 | • **`P-20` 在 `S2.2`（Handle 与 `borrow`/`rcheck`）实现前合入规范，使编译器与 `jrt` 一次性按 `handle(own) T` + `handle T` 落地，零返工**；<br>• `P-07` 与 `P-16` 共同构成 `@spin` 编译期元编程完整闭环（`@spin if/fn/expr/for` + `@meta` + `typeinfo<T>()`），一次改完 `next/00` 与 `next/09`；<br>• `P-04` 直接检验 `S2.4`（RC）与 `S2.7`（域退出环检测）的解耦；<br>• `P-01` 为 `next/04`（Arena 16B/24B）与 `next/05`（Handle）升格提供 32/64 位统一布局表述。 |
| **批次 3**<br>*(阶段 3 M6 并发与纤程)* | • **P-08**（`AtomicHeap` & `AtomicShared`）<br>• **P-09**（`Instant`/`Duration` 与 `fiber.with_timeout`）<br>• **P-10**（`std.fiber.parallel` 结构化数据并行） | **阶段 2 准出后、阶段 3 启动前（`S2.8` → `S3.1`/`S3.3` 之间）** | **阶段 3（`S3.3`～`S3.5`）**：<br>• `P-08` 与 `P-09` 随 `S3.3`（结构化并发与 `shared` 同步原语）合入 `next/02` 与 `core/05`，随 `S3.5` 一起将 `next/02` 升为“现行”；<br>• `P-10` 在 `S3.5` 后作为高级并行标准库合入 `surface/03` / `next/02`。 | `P-08`（无锁原子槽）和 `P-09`（超时取消守恒 `A13`）直接挂钩 `next/02` 的纤程取消协议（`S3.2`/`S3.3`）与 `Send`/`Sync` 封闭表，必须在 `next/02` 升格前验证闭环。 |
| **批次 4**<br>*(阶段 4 C FFI、原生后端与阶段 5 SIMD)* | • **P-02**（C FFI、`raw T` 与 `next/06` 闭环）<br>• **P-12**（`libjenny_rt` 运行期库架构与 `runtime/*` 专卷）<br>• **P-11**（`std.simd` 与 C99 `restrict` 导出） | **阶段 3 准出后、阶段 4 启动前（`S3.5` → `S4.1` 之间）** | **阶段 4（`S4.1`～`S4.2`）与阶段 5**：<br>• `P-02` 在 **`S4.1`** 合入 `next/06`（消除全部 13 个 `🔬`，将 `next/06` 从“草案”升为“现行”）；<br>• `P-12` 与 `P-11`（层一 `restrict`）在 **`S4.2`**（C99 后端与 `libjenny_rt` 实现）合入；`P-11`（层二 `std.simd`）在阶段 5 合入。 | 严格贯彻“先在 `jrt` 解释器把 M3–M6 语言规范推至成熟，阶段 4 再集中攻克 `next/06` FFI 与 C99 原生后端（M2b-2）”的路线战略。 |

---

## 4. 阶段 2 待并入、尚未拍板（2026-11-10 核对）

> 依据：[并入计划](../../../plan/stage2_proposal_integration_plan.md) §2～§4、[阶段 2 评审报告](../../../tests/2026-11-02_stage2_proposals_review.md)、各提案卷首的“状态（2026-11-10 核对）”。
> 阶段 2 准出（S2.8）要求批次 2A、2B、2C 第 1、2 步全部完成；批次 2D 可以整批移到阶段 3 之后，不影响 `next/07`、`05`、`04` 升格。

### 4.1 未拍板，须先修订、复审再拍板

| 提案 | 部分 | 并入批次与切片 | 卡在哪里 | 是否卡阶段 2 准出 |
| :-- | :-- | :-- | :-- | :-: |
| **P-04** | 全文（`rc_only`） | 2C：S2.4（配置、`forbid`、类型图警告）、S2.7（`jrt` 环检测） | 修订到 `v4` 未做：评审 §3.4 的 B1、M1～M3，跨提案 X3（与 P-20 强边定义） | **是** |
| **P-06** | §4 多行与原始串；§2、§3 `StringBuf` / `Format` | 2D 第 1、4 步，S2.7b | 修订到 `v2` 未做（码号、解糖示例、`Format` 与 `error.format()`） | 否 |
| **P-05** | §3.2.2 `String` API | 2D 第 3 步，S2.7b | 修订到 `v3` 未做（位域、`isize`） | 否 |
| **P-03** | Part B §3 容器 | 2D 第 5 步，S2.7b（依赖 S2.7a） | 修订到 `v4` 未做（文法、迭代顺序、`KEY_NOT_FOUND`、分层）；迭代顺序与层级待裁定 | 否 |

**已移出本表：** P-18 v3 于 2026-11-10 定点复核通过、用户拍板（提案附录 A.8、A.9），随 S2.7b 合入。

### 4.2 复审已通过、裁定已定，但没有整案拍板记录（合入前请用户确认）

| 提案 | 部分 | 并入批次与切片 | 现状 | 是否卡阶段 2 准出 |
| :-- | :-- | :-- | :-- | :-: |
| **P-20** | 全文 `v3.1`（含附录 F） | 2B，S2.2 前 | **已合入并落地**（2026-11-17 核对：`S2.2-0` 已验收、`S2.2` 已准出；以下为原记录：2026-11-12 `S2.2-0`；2026-11-11 整案拍板，用户裁定 `P20-R1`～`R11`，[终检报告 §7](../../../tests/2026-11-11_p20_precheck_report.md)）；`next/05`、`core/00` 等卷已同批改写 | **是**（S2.2 开工前） |
| **P-07** | §3.3 `arena []T` / `arena(mut) []T` | 2B′，S2.3 前 | **已拍板**（2026-11-17 用户拍板活跃 `mut` 根对象栈与统一指针相等/`*` 解引用），尚未合入 | 是（S2.3 开工前） |
| **P-07** | §3.4 语句级 `@safe` | 2B′，S2.3 前 | **已拍板**，尚未合入 | 是（S2.3 开工前） |
| **P-21** | 乙：全局 `ArenaTable` 表项结构 | 2B′，S2.3 | **已拍板**（2026-11-17 用户拍板，附录 E 复审通过）；尚未合入 | 是（S2.3） |

### 4.3 已拍板，个别步骤待裁定

| 提案 | 待裁定的事 | 何时 |
| :-- | :-- | :-- |
| **P-23** | 第 3 步 `yield` 的开放范围（建议先限 `library/std`）；第 5 步是否开放用户 `iter fn` | S2.7a 开工前；第 5 步视第 3 步结果 |
| **P-22** | 不是裁定项：已全部落地（2026-11-17 核对：S2.1b 2026-11-10 阶段复验通过） | — |

### 4.4 不进阶段 2

P-16（退回，阶段 3 末复审）、P-19（拆分成案）、P-07 `@spin` 语义（阶段 3 之后）、P-01 §4（S4.0）、P-05 `WCStr`（S4.1）、P-03 §5 `try_*`（S4.2）、P-21 丙（S3）、P-02、P-08～P-12（阶段 3、4、5）。

**阶段 2 的其他待拍板项（不是提案，据 `MEMORY.md` §1，本次未逐条复核）：** GC-R6、IR-B2 待拍板，D-2 用户暂缓（[存储域成熟化计划](../../../plan/vnext_domain_maturation_plan.md)、[2026-10-26 跟进日志](../../../log/2026-10-26_stage_review_followup.md)）；next/02～05 全卷复审未做，完成前 next/04、05、07 不升现行。

