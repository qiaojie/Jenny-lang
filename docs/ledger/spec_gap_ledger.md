# 规范缺口台账（next 全量实施期间发现）

> **状态**：持续维护（2026-10-30 建立，验收线整理；阶段 1 未决与暂行项已汇总入专项论证计划 [`s1_spec_gaps_argumentation_plan.md`](../plan/archive/s1_spec_gaps_argumentation_plan.md)，对应计划门禁切片 **`S1.4b`**）
> **范围**：[`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md)（历史 v1 原件见 [`archive/next_full_implementation_plan_v1.md`](../plan/archive/next_full_implementation_plan_v1.md)）执行中，经实现、`jrt` 反例运行级验证或验收暴露的规范问题，**包括已裁定项**。v2.0 推演缺陷见[缺陷销项台账](../design/specs/tests/defect_ledger.md)，不在此重复。
> **与计划的分工**：历史裁定原文（`S1.1`–`S2.1b`）见 v1 归档计划 §7 / §8；新暴露的规范缺口按现行总计划 §3.4 登记至本台账与 [`compiler.md`](./compiler.md) 并呈报用户裁定。阶段 1（`S1.1`–`S1.4`）的五大待论证议题（`T-1`～`T-5`）详见 [`s1_spec_gaps_argumentation_plan.md`](../plan/archive/s1_spec_gaps_argumentation_plan.md)。

## 1. 用途与状态口径

本台账为后续论证（纸面推演、正反例、跨卷核对）准备，逐条回答三个问题：裁定了没有、规范写全了没有、还需要论证什么。

| 状态 | 含义 |
| :--- | :--- |
| **已回填** | 已裁定，规范正文已按裁定改写 |
| **部分回填** | 已裁定，但规范只写了部分，或有口径只存在于计划 / 实现中 |
| **暂行** | 未裁定，实现先按某一口径运行，并已登记待论证 |
| **待裁定** | 未裁定，相关实现暂停或维持原状 |
| **待落地** | 已裁定，落地在后续切片 |

类别：缺口（规则未写）、规则不全（写了但推理规则不封闭）、跨卷冲突、不可达、表达力、示例冲突、码位。

## 2. 台账

| 编号 | 来源 | 类别 | 缺口 | 状态 | 触及卷 | 待论证要点 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| G-01 | 计划 §7 F3 → §8.1 S1-1 | 缺口（消歧） | 条件位置 `is TypePath` 后的 `{` 是字段模式还是块起始 | 已回填（next/00 附录 B.2 第 7 条；§8.2 收窄待办已落地） | next/00 | 规则 ② 依赖闭合 `}` 后的向前看集合；以后新增条件位（`for`、契约子句）时须逐一复核，不得默认继承 |
| G-02 | 计划 §7 F7 | 缺口 | 根包无法表达自身被授予的能力 | 已回填（S1.4：surface/02 §4 `[package] allow_effects`，缺省空集；非根包写包表报 `E0514`） | surface/02、core/04 | 与 G-14、G-20 一并论证授予面的完整模型 |
| G-03 | 计划 §7 F8 | 缺口（签名） | `SyncContext.block_on` 没有签名 | **已回填**（2026-11-22：next/02 §2.2 落卷 `pub fn block_on<T, E: Error>(self, own fiber: Fiber<T ! E>) -> T ! (E | TaskError)`，`self` 与 `spawn` 一致，错误通道并入 `TaskError`） | next/02 | — |
| G-04 | 计划 §7 F9 | 不可达 | `E0706` 在现行访问协议下不可达 | **已回填**（2026-11-22：`next/08` 退役 `E0706` 并入 §3 退役名，`diag-sync` 与 `codes.ts` 同步，更新 `next/02`、`next/03`、`core/05`、删除 `spec_corpus/E0706/` 并清空 `EXEMPT.md`） | next/02、next/03、core/05、next/08 | — |
| G-05 | 计划 §7 F10 | 示例冲突 | 14 个 `❌` / `✅` 块混合多条正反例，无法按块标期望码 | 待落地（方案 B，随各卷升格；`next/01 §5` 已于 2026-11-01 `S1.5` 升格时拆分为 §5.1 正例块 + §5.2 独立反例块） | 各卷 | — |
| G-06 | 计划 §7 R6-F1 | 缺口 | 没有“非 `void` 函数所有路径须返回值”的规则与诊断码 | 已回填（S1.1，并入 G-12 的终止性规则，`E0336`） | surface/01、next/00 | 见 G-12 |
| G-07 | §8.1 S1-2 | 缺口（求值次序） | 省略字段默认值与书写初始化式的相对次序 | 已回填（候选 a；core/02 §1、§3.2） | core/02 | 在 `jrt` 构造事务次序（A2-P3）用例中核验与析构次序的交互 |
| G-08 | §8.1 S1-3 | 示例冲突 | 35 号 A6-P1 用块体闭包隐式返回，与规范冲突 | 已回填（规范不变，迁移语料与单测） | tests/35 | — |
| G-09 | §8.1 S1-4 | 码位 / 规则不全 | `match` 穷尽性无专用码，且只覆盖可枚举类型 | 已回填（`E0337`；next/00 §5.2） | next/00、next/08 | 守卫臂不计入穷尽，`jrt` 侧对应 `TypeConfusion`；新增可匹配类型时须同步非有限域清单 |
| G-10 | §8.1 S1-5 | 表达力 | 可失败调用的结果无法绑定到局部变量（`val r: T ! E` 不合法） | 已回填（方案 A；next/00 §2.2、附录 A.3） | next/00 | 只放宽局部绑定；字段、形参、元素仍禁止，理由需在推演报告中写全 |
| G-11 | §8.1 S1-7 | 缺口（落地方式） | `format()` 不可覆写，但违例时如何处理未规定 | 已回填（归入 `E0218`；core/04 §2.3） | core/04、next/08 | — |
| G-12 | §8.1 S1-6 及补充裁定 | 规则不全 | 发散 / 出口集合未定义；`guard … else` 块不发散没有诊断码 | 已回填（语法级终止性六条；`E0338`） | surface/01、next/00 | `iter fn` 的 `yield` 结尾是否适用；`pipe` 尾参形态 |
| G-13 | §8.1 S1-8 | 跨卷冲突 | next/04 用 `str` 作 arena 构造头，core/01 §1.2 规定 `str` 不可构造（`E0315`） | **已回填**（S1.4b-1：next/04 §0.1 #43、§6.5 改为 `a.alloc_str(s)`，`new arena(a) str { ... }` 仍按 `E0315` 禁止） | next/04、core/01 | — |
| G-14 | §8.6 第 4 条 | 缺口 | 依赖包的推导事实是否并入调用方推导集，并按调用方授予核对 | **已回填**（S1.4b-4：core/04 §5.1–§5.2、surface/02 §4.3 锁定全包 `[package] allow_effects` 自身上界 + `[dependencies].<dep>.allow_effects` 跨包依赖边配额双重门禁、传递依赖 `A -> B -> C` 与高阶回调闭包效果归属） | surface/02 §4、core/04 §5 | — |
| G-15 | §8.5 S1-9 | 码位 | `impl` 覆盖缺失、签名不符、目标非 trait 时无诊断码 | 已回填（`E0511`，vnext） | next/01、next/08 | — |
| G-16 | §8.5 S1-10 | 表达力（文法） | `impl` 中无关联类型绑定位，`T.Item` 投影无法实现 | **已回填**（S1.4b-1：next/00 附录 A `AssocTypeBinding` + next/01 §1.1 关联类型绑定与 `Self.Name`/`T.Name` 投影归一规则） | next/00、next/01 | — |
| G-17 | §8.5 S1-11 → §8.6 第 3 条 | 码位 | 包级孤儿规则无诊断码 | **已回填**（S1.4：`E0513`，vnext；S1.4b-2：surface/02 §4 明确孤儿规则与 `pkg` 可见性一律按唯一 `pkg_id` 判定） | next/01、surface/02、next/08 | — |
| G-18 | §8.5 S1-13 | 码位 | 擦除为 `dyn` 但无对应 `impl` 时的处置 | 已回填（`E0512`，vnext） | next/01、next/08 | — |
| G-19 | §8.5 第 4 条 | 规则不全 | 里氏契约 `E0507` / `E0508` 的判定口径 | 已回填（只在可证违例时报；next/01 §1.4） | next/01 | 证明域每次扩展都要检查是否引入误报；证不出时的运行期兜底（`ensures` 织入、契约 fuzz）尚未实现 |
| G-20 | S1.4 日志 §1、§5.7 | 缺口 | 标准库能力按模块名映射（`std.net` → `Net`、`std.io` → `IO` 等），规范没有这条规则；`std.math` 这类无标签模块的效果来源同样未定 | **已回填**（S1.4b-4：core/04 §5.2 显式写入 Stage 1 最小 `std` 5+1 子模块能力映射表与 `[ffi]` 强制登记 `E0505_UNDECLARED_FFI_IMPORT`） | core/04 §5.2、surface/03 | — |
| G-21 | §8.6 第 2 条（S1.4 验收 M2） | 缺口 | “包”的边界没有定义 | **已回填**（S1.4b-2：surface/02 §4 锁定 `Tapestry.toml` 为唯一包根标识、唯一 `pkg_id`、`[modules]` 模块表与两级可见性） | surface/02 | — |
| G-22 | §8.6 第 1 条；S1.4 第二轮验收 M5；第三轮新裁定 | 规则不全 → 职责划分 | `E0905` 中的“通用常数”未定义，代拟的排除清单可被哑分支绕过 | **已回填**（S1.4b-1：surface/02 §6 与 next/08 退役 `E0905`，反硬编码审计移交 Code Review，删去 `test_literal_audit.ts` 与 `E0905/` 语料） | surface/02 §6、next/08 | — |
| G-23 | S1.4 验收 B1 / B1′ | 规则不全 | core/04 §5.3 只写了两类公理“沿赋值传播”，没有写事实何时失效（重新赋值、分支合流、循环回写、序列结构修改、整绑定覆写）；实现自拟了序号戳模型，首轮与第二轮各漏一类 | **已回填**（S1.4b-1：core/04 §5.3 回填 A 序列只读冻结、B `K1`–`K5` 封闭失效表含闭包构造点+调用点双杀、C 循环单调步进引理；补 `E0711-N9`/`N10`） | core/04 §5.3（L0） | — |
| G-24 | S1.4 首轮验收附录；S1.4 日志 §5.7 | 缺口 | 未知方法（如 `Vec.clear`，不在 surface/03 表面中）被检查器静默接受；视图冻结也因此漏报 | **已回填**（S1.4b-3：next/08 登记 `E0339_UNKNOWN_MEMBER_OR_METHOD`，surface/03 补齐 `Vec`/`String`/`str` 的 `clear`/`reserve`/`truncate`/`insert`/`remove`/`is_empty` 并在 `decl_check.ts` 对未知成员/方法及未绑定 `dyn` 7 擦除位统一拦截） | surface/01 §7、surface/03、next/08 | — |
| G-25 | S1.4 第三轮验收 M6 附 | 缺口 | 从入口向上找不到任何 `Tapestry.toml` / `pkg.jni` / `mod.jni` 时包是什么；现实现以入口目录为根，递归索引整个目录树 | **已回填**（S1.4b-2：surface/02 §4 明确从入口文件目录向上搜索 `Tapestry.toml`，未找到时进入无清单单文件模式，拒绝本地跨文件 `import`） | surface/02 §4 | — |
| G-26 | S1.4 第三轮验收 | 缺口 | 依赖包单独检查时的授予：F7 规定授予只在根包声明，非根包写 `[package]` 报 `E0514`；依赖包单独检查（以它为入口）时成为根、授予为空集，用到能力的库永远无法单独通过检查 | **已回填**（S1.4b-2 & S1.4b-4：surface/02 §4.3、core/04 §5.2、next/01 §1.4 统一要求所有包声明自身 `[package] allow_effects`，库包可独立通过 `jenny check`，跨包调用同时过双重门禁） | surface/02 §4 | — |
| G-27 | S1.4 复盘（2026-10-30 用户指出） | 缺口 + 跨模块未打通 | `FlowImpl` 两层视图流摘要与模块编译产物派生元数据在 `surface/02` 中无定义（仅散见于 `core/03 §3.6` 与 `core/04 §5.1`）；且编译器 `sema/check.ts` 在 `S1.4` 多模块装载下仍只对单文件跑 `checkOwnership`，未跨模块传递被导入函数的 `FlowImpl` 与 `FlowContract` | **已回填**（S1.4b-2：surface/02 §4、core/03 §3.6、core/04 §5.1 回填 `.jni`+`.jn`+`.jnsum` 三平面契约，`sema/check.ts` 按拓扑逆序跨模块注入 `FlowImpl` 并在纯 `.jni` 时回退 `FlowContract`） | surface/02 §4、core/03 §3.6 | — |
| G-28 | S1.4 复盘（2026-10-30 用户指出） | 规则不全 | `surface/02 §4` 包管理规范仅有 20 行摘要，缺失：① `module a.b` 声明与物理文件路径映射约束；② `Tapestry.toml` 完整 Schema 与传递依赖（A→B→C）能力授予；③ 高阶回调跨包时的能力归属；④ `pub import` 重导出类型时 `impl` 方法的伴随可见性；⑤ 包发布/入库产物结构与验真清单 | **已回填**（S1.4b-2：surface/02 §4 与附录 A 完整回填 P-13 包与模块管理架构） | surface/02 全卷 | — |
| G-29 | S1.4c 批次 1（P-14 v5） | 缺口 + 真值漂移 | 内建类型方法分散在 `surface/03`、`core/01`、`core/04` 与编译器手写表；`AnyError` 误判为 `TrivialCopy`、`Range<T>` 未标 `Structural(T)`、缺标量关联常量与泛型约束诊断 `E0515` | **已回填**（S1.4c-1：建立 `next/10_builtins_registry.md` 第四单一真值源与 `builtin-sync` 双路生成，修正 `AnyError`/`Range<T>` 所有权，登记 `E0515` 并升格 `E0513`） | next/10、surface/02、surface/03、core/01、core/04、next/08 | — |
| G-30 | S1.4c 批次 1（P-15 v3） | 规则不全 + 幽灵算符 | `next/01 §1.2` 残留幽灵算符 `<=>`，缺 14 级算符四类划分、`@operator` 白名单、`op=` 先写入新值后析构旧临时协议及 `sizeof`/`alignof`/`typeid`/`JnTypeDict` 九元组规范 | **已回填**（S1.4c-2：清理 `<=>`，合入 14 个 `@operator` 白名单、`op=` 异常安全覆写协议、`sizeof`/`alignof`/`typeid`/`dyn_type_id` 与 `E0340`/`E0341`） | next/00、next/01、core/02、core/03、next/08、next/09 | — |
| G-31 | S1.4c 批次 1（P-03 v3 前半） | 缺口 + 规则不全 | `Eq`/`Ord`/`Hash` 缺全类型支持与自动合成矩阵（浮点/句柄隔离、字符串三态零扩展哈希、成组覆写双向一致性），缺标量字节序/IEEE 754 `total_cmp` 与 `std.mem` 原语 | **已回填**（S1.4c-3：合入 `Eq`/`Ord`/`Hash` 自动合成与成组覆写检查 `E0511`/`E0515`、标量字节序与位模式方法，落地 `library/std/mem/` 白盒原语） | core/01、next/01、surface/03、next/08、next/10 | — |
| G-32 | 2026-11-22 `P-33` 独立评审 M1（探针 `r01`） | 跨卷冲突（B 级） | **视图是否属于 `TrivialCopy` 存在现行跨卷矛盾**：`core/02 §1` 第 32 行规定“视图与四特征正交，不属于 `TrivialCopy`”，而 `core/03 §3.3` 第 131 行（`D10` / `P-25`）写着“纯视图 `[]T` / `str`……都是 `TrivialCopy`”；编译器行为亦分裂（`r01` 中 `str` 不满足 `T: TrivialCopy` 报 `E0515`，但 `predicates.ts` `paramAnswer` 注释明确不让 `TrivialCopy` 排除视图） | **待落地**（2026-11-22 用户随 [`P-33`](../design/specs/proposal/owned_and_boxable_marker_traits_proposal.md) 拍板取 A：以 core/02 §1 为准，视图不属于 `TrivialCopy`；随 `P-33` 实施单回改 core/03 §3.3 第 131 行，`predicates.ts` `paramAnswer("isView")` 让 `TrivialCopy` 排除视图，`TrivialCopy: NonView` 并入 Q1-A；原状态：待裁定） → **已回填，待独立验收** → **已验收（根本，[报告](../tests/2026-11-22_p33_nonview_boxable_acceptance.md)；core/03 §3.1 第 131 行已回改，`E0207-N25` / `N28` 判定不变；2026-11-22 合入 develop `7edb4a47`）** | core/02 §1、core/03 §3.3 | 裁定以 `core/02`（视图不属于 `TrivialCopy`，推荐、对齐现行 `r01`）还是 `core/03` 为准；连带决定 `P-33` 中 `TrivialCopy` 是否蕴含 `Owned`/`NonView` |
| G-33 | 2026-11-23 P-29 `v2` 定点复核 D.2 | 跨卷冲突（B 级） | **`val` 解构的绑定方式两处现行规范说法相反**：next/00 §2.1 第 211 行“解构出的绑定语义同 §5（借用绑定 / `own` 消费绑定）”；core/02 第 503～504 行 F1 示例 `val (fa, fb) = pair_val  // 组件各成新根，宿主整体 Moved`。现行检查器对结构体按借用处理（P-29 探针 `r1`），与 next/00 一致 | **待落地**（2026-11-23 用户随 [`P-29`](../design/specs/proposal/variadic_type_params_and_tuple_declaration_proposal.md) 附录 E 第 10 项裁定取 A：以 next/00 §2.1 为准，随 P-29 第一步改 core/02 第 504 行示例并补 §4.1、§4.3 覆盖名单；原状态：待裁定） | next/00 §2.1、core/02 §4.1 / §4.3 / F1 示例 | P-29 推荐 A（以 next/00 为准，改 core/02 示例并补覆盖名单） |
| G-34 | 2026-11-23 `S2.3-1b` 第 0 步（探针 `p15`，[决策单 Q1](../orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-s2-3-1b-arena-brand-rules_Q1.md)） | 缺口 + 示例冲突（B 级） | **不含 `BumpArena<'a>` 字段的节点结构体（`AstNode`、`Ident`）写 `arena('a)` 字段时 `'a` 绑到哪里没有规则**：next/04 §4.7 / next/00 §1.7 `E0303` 字面要求拒绝，而 §4.1 推论、§4.4 / §5 / §6.5 / §6.6 示例、附录 D.10 第 3 条与 P-07 §3.3 都写出此类结构体；直接放行会在双 Arena 函数中把两个域的节点混为同一类型（起点 `5b437f71` 实测 `p15` 0 诊断） | **待裁定**（2026-11-23 用户在 1b 决策单选 B，随后否决隐式品牌参数的 B 级修订稿，改为显式 `struct AstNode<'a>`，走 A 级提案 [P-34](../design/specs/proposal/arena_brand_parameterized_types_proposal.md)；排期“甲”：`S2.3-1b` 期间旧写法按现行 §4.7 报 `E0303`，P-34 拍板后由 `S2.3-1c` 落地） → **2026-11-24 `T-20261124-s2-3-1b-brandless-cleanup` 随 [P-35](../design/specs/proposal/brandless_arena_and_safe_direct_access_proposal.md) 废除品牌系统后前提不复存在（撤回 P-34、规范与编译器已删除全部品牌规则与示例）：🔎 自检通过，待独立验收** → **已验收（根本，报告 2026-11-24_s2_3_1b_brandless_cleanup_acceptance_rework.md）** | next/04 §0.1、§4.1、§4.4～§4.7、§6.5、§6.6、附录 D.10；next/00 §1.7；next/01 §2.1、§4.3；next/08 | P-34 推荐：品牌参数化类型 `struct AstNode<'a>` / `enum Expr<'a>` / `impl<'a> AstNode<'a>`，使用处写全，每类型至多一个品牌形参 |
| G-35 | 2026-11-25 `S2.3-2a` 第 0 步核实（[`T-20261125-s2-3-2a`](../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)） | 跨卷冲突（设计草案滞后） | **`runtime/03 §1`（草案 v1，2026-10-30）落后于现行 `next/04` 与 `next/08`**：① 表项写 `{gen, readers, head_chunk}` 与饱和水位 `0xFFFFFFFE`，而 `next/04 §3.2` 为 `{owner_domain, gen, borrow, pending, prev_owned, next_owned, pending_head}` 且 `gen == u32::MAX` 退役；② 销毁遇 `readers != 0` 写报 `ARENA_BORROW_VIOLATION`，而 `next/04 §2` 已改为延迟释放且 `next/08 §4` 已退役该故障名；③ 计数溢出写 `REFCOUNT_OVERFLOW`，而 `next/04 §4.2` 与 `next/08 §4` 为 `BORROW_COUNT_OVERFLOW`；④ 缺 `active_muts`/`active_reads`/`active_slice_reads` 与 `ARENA_STALE_ACCESS`/`ArenaError.Borrowed` | **待落地**（2026-11-25 决策 Q1 拍板 A1 选 A：`S2.3-2a` 不同步 `runtime/03 §1`，按 `next/04` + `next/08` 实现，留待 C99 `M0.2.3` 或独立文档单统一更新 `runtime/03`） | runtime/03 §1、next/04 §2/§3/§4、next/08 §4 | 同步 `runtime/03 §1` 到 `next/04` 与 `next/08`（留待阶段 4 C99 `M0.2.3` 或独立文档单更新） |
| G-36 | 2026-11-25 `S2.3-2a` 第 0 步核实（[`T-20261125-s2-3-2a`](../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)） | 措辞残留（卷内局部未同步） | **`next/04 §6.6` L568 写 `s[i]` / `for x in s`“按位复制（须满足 §4.1 免检条件，否则 `E0329`）”**：该句属 `S2.3-0`（2026-11-22）旧措辞，`S2.3-1d` 合入 P-35 Q3/Q8 时已改写 `§4.1`（取消前端 L0 免检、无 `@safe` 一律 `E0329`）与 `§4.2` 第 ④ 类（`for x in s` 登记 `active_slice_reads` + 持 `KR`，每趟按位复制元素，同 P-35 矩阵 3 L352），漏改 `§6.6` L568 括号措辞 | **待落地**（已核实为措辞残留而非语义冲突；`S2.3-2a` 按 `next/04 §4.1` / `§4.2` 与 P-35 矩阵 3 执行，留待下次规范文字同步一并修订 L568） | next/04 §6.6 | 将 L568 括号改为“须在合法 `@safe` 覆盖下，否则 `E0329`；`for x in s` 登记 `active_slice_reads` 并持 `KR`，每趟按位复制元素” |
| G-37 | 2026-11-25 `S2.3-2a` 第 0 步返工（决策 Q1 拍板 A5(ii)，[`T-20261125-s2-3-2a`](../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)） | 缺口 | **`BumpArena.new(cap: isize)` 传入负 `cap` 时规范未定义行为**：[`library/builtin/arena.jni`](../../library/builtin/arena.jni) 声明 `fn new(cap: isize) -> BumpArena`，`next/04 §3.4` 仅说明 `cap` 是首块容量、用尽追加块、内存不足报 `OUT_OF_MEMORY`，未规定 `cap < 0` 应报故障（及具体故障码）、按 0 钳位，还是将签名改为 `usize` | **待裁定**（2026-11-25 决策 Q1 确认属规范缺口：`S2.3-2a` 实施先按失败关闭临时措施 `T14` 处理——`cap < 0` 抛 `Fault("OUT_OF_MEMORY")`、标注 `// TEMP(T14)`、不写任何把该行为锁死为规范的语料，待用户后续裁定后退役 `T14`） → **已拍板（用户 2026-11-26）**：签名保持 `isize`（与 P-17 统一口径一致，不改 `usize`）；内建尺寸 / 下标参数统一规则：① 尺寸类（容量、长度、增量）为负或超单次上限报统一可恢复级故障 `BAD_LENGTH`，始终检查（Release 不关，静态可证时省去），`STACK_ALLOC_BAD_LENGTH`、`ARENA_SLICE_BAD_LENGTH` 并入后退役；② 下标类越界报 `INDEX_OUT_OF_BOUNDS`，始终检查；③ 内建 `.jni` 的 `requires` 保留作文档与静态证明，其尺寸 / 下标违例按 ①② 报，不报 `CONTRACT_VIOLATION`（后者只留给用户契约）；④ `jrt` 经单一入口执行。同批消解 surface/03 §2 与 `vec.jni` `requires` 对 `truncate` / `insert` / `remove` 的故障码矛盾；排入 [`T-20261126-builtin-size-index-faults`](../handoff/T-20261126-builtin-size-index-faults.md)（台账 `D278`、`D279`，退役 `T14`） → **已落地，待独立验收**（2026-11-26，`agy-code`，`T-20261126-builtin-size-index-faults`；规范 7 卷 + 真值源 `arena.jni`/`marker.jni` + 生成物 + `jrt`/`arena_rt` 单一入口 + 正反例同批落地，`T14` 已退役） → **已验收（报告 2026-11-26_builtin_size_index_faults_acceptance_rework.md）** | next/04 §3.4、library/builtin/arena.jni | 建议裁定为 `cap < 0` 报故障（复用 `OUT_OF_MEMORY` 或 `ARENA_SLICE_BAD_LENGTH` / 改签名为 `usize`），拍板后同步 `next/04 §3.4`、`arena.jni` 并退役 `T14` |
| G-38 | 2026-11-25 `T-20261125-d258-paired-assoc-binding` 独立验收（`claude-acceptance`，[报告](../tests/2026-11-25_d258_paired_assoc_binding_acceptance.md) §4；探针 `X02_jn_writes_extra_binding_name`；merge-base `d762e24b` 基线副本与单文件写法实测同样零诊断） | 缺口 | **`impl Trait for Type` 块里写 trait 未声明的关联类型绑定（如 `type Extra = i64`）时规范未定**：next/01 §1.1 第 2 条只规定“必须为 trait 声明的每个关联类型绑定”，缺失报 `E0511`，没有说多写一条 trait 未声明的绑定算不算错、报什么码；编译器现状零诊断（单文件与配对 `.jn` 均如此） | **待裁定** | next/01 §1.1、next/08 | 是否按“`impl` 成员必须属于该 trait”报错（沿用 `E0511` 或另登记码），还是允许并规定其可见性与 `Type.Extra` 投影语义 |
| G-39 | 2026-11-26 `T-20261126-s2-3-3-arena-closeout` 第 0 步（[`T-20261126-s2-3-3-arena-closeout`](../log/tasks/T-20261126-s2-3-3-arena-closeout.md) §0.9；源自 `S2.3-2a` 独立验收告知 #1，基线 `032d744e` 实测复现） | 缺口（表达力 / 写入入口） | **临时链式 `p.get_mut()?.m(...)`（`p: arena(mut) T`）及对称的 `h.get_mut()?.m(...)`（`h: handle T`）调用 `mut self` 方法时是否合法未写明**：`next/04 §4.2`（L358–L366）明文列出 `p.get()?.m(...)`（Q14）、`val g = p.get_mut()?` 局部可写绑定及单次字段写 `p.get_mut()?.x = v`，`core/02 §3.5`（L283/L287）仅就 `LValue` 赋值定义了 PlaceCall 位置，未明文规定不先绑定局部变量的链式 `p.get_mut()?.m(...)` / `h.get_mut()?.m(...)` 应允许作语句/调用作用域可写接收者，还是按 `E0106` 拒绝；现状检查器两处均报 `E0106_READONLY_PARAM_MUTATION`，而 `jrt` 生成器（`gen.ts:4048`）与 `core/arena_access.ts:172` 已按 `method_recv` 路径实现 | **待落地（2026-11-26 用户决策 Q1 选 B 拍板：允许临时链式 `p.get_mut()?.m(...)` / `h.get_mut()?.m(...)` 作调用作用域可写 `mut self` 接收者，含后置字段与切片单元素下标路径，并直接并入 `T-20261126-s2-3-3-arena-closeout` 同批回填规范、修复 `arena`/`handle` 双侧与补语料）** → **已回填并实现，待独立验收（`T-20261126-s2-3-3-arena-closeout`，含调用期域锁/主柄锁 `E0202` 与双侧正反例 `E0106-P17/P18/N60-N63`、`E0202-N100-N103`、`E0324-N14`、`E0325-N4`、`E0211-N77`）** → **按用户决策 Q2 选 A 返工对齐现行规范，待独立验收（撤掉句柄临时 guard 静态主柄锁与 `mut` 实参 Arena 域锁，保留 Arena 临时接收者 `own a`/`drop` 报 `E0202`；`core/02 §3.5` 与 `next/05 §4.1` 注明运行期锁；`E0202-N102`/`N103` 迁为正例 `E0202-P27`/`P28`）** → **已验收（报告 2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md）** | next/04 §4.1–§4.2、next/05 §4.1、core/02 §2.5 / §3.5 / §4.1 | 已回填并落地，待独立验收 |
| G-40 | 2026-11-26 `T-20261126-s2-3-3-arena-closeout` 第 0 步（[`T-20261126-s2-3-3-arena-closeout`](../log/tasks/T-20261126-s2-3-3-arena-closeout.md) §0.9；源自 `S2.3-2a` 独立验收告知 #1，基线 `032d744e` 实测复现） | 缺口（模式匹配 / 内建可空） | **内建可空胖指针 `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` 及对称的 `handle T` 能否用于 `p is null` / `match p { null -> ... }` 模式未写明**：`core/01 §6` 3a（L259）与 `next/00 §5.1`（L366 `R5d`）规定 `null` 模式用于可空类型 `U?`（及可空引用）；`next/04 §4.1`（L312）、`next/05 §1.1–§1.2`（L75/L97）与 `P-35`（L355）规定 `arena` / `handle T` 为“内建可空”（禁止外加 `?`）且显式允许 `== null` / `!= null`（C15 布尔判等、不做类型窄化），但未说明 `is null` 与 `match` 的 `null` 臂应按 C15 判空放行还是按 `E0345` 拒绝；现状 `decl_check/patterns.ts:149` 仅放行 `TypeNullable`，对 `arena` 与 `handle` 均报 `E0345_TYPE_MISMATCH` | **待落地（2026-11-26 用户决策 Q1 选 B 拍板：维持 `null` 模式与 `some(...)` 模式仅限 `T?`，`arena`/`handle` 内建可空指针报 `E0345_TYPE_MISMATCH` 并统一以 `== null` / `!= null` 判空；并入 `T-20261126-s2-3-3-arena-closeout` 回填规范与补双侧反例语料）** → **已回填并实现，待独立验收（`T-20261126-s2-3-3-arena-closeout`，补齐 `== null` 提示与双侧反例 `E0345-N346..N349`）** → **已验收（报告 2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md）** | core/01 §6、next/00 §5.1、next/04 §4.1、next/05 §1.1–§1.2 | 已回填并落地，待独立验收 |

`G-14` 与计划 §8.6 的编号一致；以后新增的条目从 G-41 起编（统一经 `node tools/ledger_seq.ts alloc G <数量>` 取号）。台账编号 `G-nn` 与计划 §7 的 G1 / G2（GC 实现路线）无关。

## 3. 不入台账的已裁定项

以下项是实现策略或编译器修复，不改语言规则：

- F4（`.*` 报 `E0501`，解析器修复）；
- R6-F2（随类型推断收口）；
- G1（`jrt` GC 审计模式）、G2（首版不做 GC 静态消除）——计划 §7 的实现路线决定；
- M-S1、M-S2（内存简化）——走完整提案流程，见计划 §8.4。

## 4. 统计（仅在阶段准出报告前按表内实际条目汇总刷新，平时新增 `G-xx` 无需逐条手改本表）

| 状态 | 条数 |
| :--- | :-: |
| 已回填 | 32 |
| 部分回填 | 0 |
| 保守暂行 | 0 |
| 待裁定 | 1 |
| 待落地 | 4 |
| 合计 | 37 |

本表按计划 §5 第 5 条作为阶段准出报告“规范成熟度”统计的输入。
