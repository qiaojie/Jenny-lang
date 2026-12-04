# 阶段 1 · `S1.4c`（批次 1 提案：`P-14` + `P-15` + `P-03 前半`）规范合入与编译器/标准库同批落地实施计划

> **状态**：**已全部落地（2026-10-31，`S1.4c-1`～`S1.4c-3` 三个子切片全部完成并验证通过，实施日志见 [`../log/2026-10-31_s1_4c_batch1_implementation.md`](../../log/2026-10-31_s1_4c_batch1_implementation.md)，验收报告见 [`../tests/2026-10-31_s1_4c_acceptance.md`](../../tests/2026-10-31_s1_4c_acceptance.md)）**
> **所属里程碑**：[`docs/plan/next_full_implementation_plan.md`](../next_full_implementation_plan.md) §4.2 阶段 1 末（`S1.4b` 已收官，作为 `S1.5` 将 [`next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 由“候选”升格为“现行”的前置切片）
> **工程纪律**：严格遵循 [`AGENTS.md`](../../../AGENTS.md) §2（`plan` $\rightarrow$ `log` $\rightarrow$ `tests` 与按子切片 Git 提交）与 §3.3（受影响规范卷、真值源生成物、编译器、`jrt`、语料与回测清单在同一子切片内原子切换，不留中间态）。

---

## 1. 目标与范围界定（In-Scope vs Out-of-Scope）

### 1.1 为什么在 `S1.5`（`next/01` 升格）前实施 `S1.4c`

`S1.5` 的核心准出目标是完成阶段 1 独立复验并将 [`next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 正式升格为 **`现行`**。在此之前，必须将已完成评审闭环的**批次 1（Batch 1）**三份提案同批落地：

1. **建立第四个单一真值源 `next/10_builtins_registry.md`（[`P-14 v5`](../../design/archive/v0.2-working-specs/proposals/builtin_types_jni_blueprint_proposal.md)）**：
   * 消除 `surface/03`、`core/01`、`core/04` 与 `compiler/src/sema/builtins.ts` 之间的手工签名维护漂移；
   * 通过 `node compiler/src/jenny.ts builtin-sync` 双路自动生成只读展示蓝图 `library/builtin/{scalars,strings,collections,marker}.jni` 与编译器规则表 `compiler/src/sema/builtins.gen.ts`，并由 `builtin-check`（回测 **E26**）门禁守护；
   * 修复 `AnyError` 所有权分类为 `UniqueMove ∧ NeedsDrop`、`to_any_error(own self) -> AnyError`、`Range<T>`/`RangeInclusive<T>` 为 `Structural(T)`，并补齐标量关联常量（`i64.MAX`、`f64.NAN` 等）与内建方法错误通道（`TypeResult`）。
2. **闭环 [`next/01 §1.2 / §2.2 / §3.2`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 运算符重载与类型查询算符（[`P-15 v3`](../../design/archive/v0.2-working-specs/proposals/operators_and_overloading_proposal.md)）**：
   * 清理 `next/01 §1.2` 中的幽灵算符 `<=>`，建立 14 级运算符的四类语义划分与 14 个 `@operator` 受控重载白名单；
   * 落地复合赋值 `lv op= rhs` 的单位置求值与“先写入新值、后析构旧临时”覆写协议（严格守恒 `core/02 §3.2` 完整性公理）；
   * 落地阶段 1 类型查询三算符 `sizeof<T>() -> usize`、`alignof<T>() -> usize`、`typeid<T>() -> u64`（含 `¬IsView(T) ∧ ¬ContainsBrand(T)` 两阶段检查、`CanonicalTypeKey` 全类型规范化键、全图碰撞诊断 `E0341`）、九元组 `JnTypeDict` 以及动态特征对象 `.dyn_type_id() -> u64`。
3. **闭环 [`next/01 §1.2`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 与 [`surface/03`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md) 的 `Eq`/`Ord`/`Hash` 合成、标量字节序与 `std.mem` 原语（[`P-03 v3 前半`](../../design/archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md)）**：
   * 落地 `Eq`/`Ord`/`Hash` 全类型支持与自动合成矩阵（排除 `f32`/`f64` 与 `handle T`；字符串族 `h32.as<u64>()` 零扩展恒等；名义 `struct`/`enum` 按声明序合成 `Eq`+`Hash`、不自动合成 `Ord`；成组覆写双向一致性与通用约束诊断 `E0515_TRAIT_BOUND_UNSATISFIED`）；
   * 落地定宽整数字节序转换（`to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`swap_bytes`）与浮点 IEEE 754 位/全序原语（`total_cmp`/`to_bits`/`from_bits`）；
   * 落地 `library/std/mem/`（`mem.swap`、`mem.replace`、`mem.take`）白盒内建原语、同根 `CallReserve` 重叠拦截与运行期零中间析构执行语义。

### 1.2 严格范围边界（Out-of-Scope，防跨阶段膨胀）

* **不提前合入阶段 2 特性**：
  * `P-16`（`typename<T>()`、`typeinfo<T>()`、`@spin for`、`@meta`）与存储域内建蓝图 `library/builtin/domains.jni`（`BumpArena<'a>`、`ArenaError`、`HandleError`）严格留在阶段 2，不进入 `S1.4c` 的 `next/10` 表或生成物；
  * `P-03 后半`（`HashMap<K, V>`、`HashSet<T>`、`VecDeque<T>` 及可恢复分配 `try_reserve`/`try_push`）留在阶段 2/4，不在 `S1.4c` 实现。

---

## 2. 子切片拆分与依赖顺序（3 个原子子切片）

遵循单切片职责单一与依赖序原则，`S1.4c` 拆分为 **3 个顺序推进的子切片**（每个子切片完成后独立运行全量回归并按 `feat` + `docs` 提交 Git）：

```mermaid
flowchart LR
    S14c1["S1.4c-1 (P-14 v5)\nnext/10 内建真值源 + builtin-sync 双路生成\n+ AnyError/Range 所有权修复 + E0515/E0513"]
    S14c2["S1.4c-2 (P-15 v3)\n14 级算符与 @operator 重载 + op= 先写后析构\n+ sizeof/alignof/typeid + 九元组 JnTypeDict + E0340/E0341"]
    S14c3["S1.4c-3 (P-03 v3 前半)\nEq/Ord/Hash 自动合成与成组覆写\n+ 标量字节序/total_cmp + std.mem 白盒原语"]
    S15["S1.5\n阶段 1 独立复验与 next/01 升格"]

    S14c1 --> S14c2 --> S14c3 --> S15
```

**为什么按 `S1.4c-1` $\rightarrow$ `S1.4c-2` $\rightarrow$ `S1.4c-3` 顺序推进**：
1. `S1.4c-1` 率先建立 `next/10_builtins_registry.md` 与 `builtin-sync` 生成管线（生成 `builtins.gen.ts` 与 `library/builtin/*.jni`），并登记 `E0515_TRAIT_BOUND_UNSATISFIED`；后续 `S1.4c-2` 和 `S1.4c-3` 的内建算符、内建 Trait 与标量方法直接挂载在这套生成管线上，无需再手改硬编码表；
2. `S1.4c-2` 先打通 `@operator` 分发、`Eq`/`Ord` 比较运算符桥接与 `JnTypeDict` 九元组底座，`S1.4c-3` 即可在此基础上无缝闭合 `Eq`/`Ord`/`Hash` 的自动合成、成组覆写检查及 `std.mem` 原语。

---

## 3. 各子切片详细实施清单与交付物

### 3.1 子切片 `S1.4c-1`：`P-14 v5` —— `next/10` 内建真值源、双路生成与内建类型所有权修复

#### A. 规范卷更新清单
1. **新建 [`docs/design/specs/next/10_builtins_registry.md`](../../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)**：
   * 按 `P-14 v5` §3.2 落盘四张确定性 Markdown 真值表：
     - **表 1（`BUILTIN_TYPES`）**：23 项阶段 1 内建类型与家族（含 `状态 | 实施阶段 | 依赖提案` 列；`AnyError` 为 `UniqueMove ∧ NeedsDrop`；`Range<T>`/`RangeInclusive<T>` 为 `Structural(T)`）；
     - **表 2（`BUILTIN_TRAITS`）**：8 项内建契约与自动标记特征（`TrivialCopy`, `SharedValue`, `Send`, `Sync`, `Clone`, `Eq`, `Ord`, `Hash`）；
     - **表 3（`BUILTIN_CONSTS`）**：13 项标量关联常量（10 个整数类型的 `MIN`/`MAX`/`BITS`，`f32`/`f64` 的 `MIN`/`MAX`/`MIN_POSITIVE`/`EPSILON`/`INFINITY`/`NEG_INFINITY`/`NAN`/`BITS`，`char` 的 `MIN`/`MAX`/`REPLACEMENT_CHAR`/`BITS`）；
     - **表 4（`BUILTIN_METHODS`）**：单方法单行确定性 Schema（含 `状态 | 实施阶段 | 所属蓝图 | 泛型参数与约束 | 参数列表 | 返回类型 | retView | 契约子句 | 规范出处`；具名错误 `to_any_error(own self) -> AnyError`、`variant_name(self) -> str`；`vnext` 阶段条目随 `S1.4c-2`/`S1.4c-3` 激活）。
2. **同步修订关联规范卷**：
   * [`docs/design/specs/README.md`](../../design/archive/v0.2-working-specs/specs/README.md)：将 `next/10_builtins_registry.md` 增列为第四个单一真值源；
   * [`docs/design/specs/surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.5：写入 `builtin`（全局免 `import`、属主 `"<builtin>"`、展示蓝图 `library/builtin/*.jni`）与 `std`（显式 `import std.<submod>`）的四维边界表；
   * [`docs/design/specs/surface/03_stdlib_surface.md`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md) §1–§4：移除重复维护的方法签名大表，改为引用 `next/10` 与 `library/builtin/*.jni`，保留语义规则、复杂度与故障契约说明；
   * [`docs/design/specs/core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.3 / §2 / §3：指向 `next/10` 表 3（关联常量）与表 4（内建方法），并在 §2.1 明确 `Range<T>` / `RangeInclusive<T>` 的所有权分类为 `Structural(T)`；
   * [`docs/design/specs/core/04_errors_and_effects.md`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §1.1 / §2.3：明确内建具名错误的 64 位复合判别码高 32 位 `typeKey = "builtin.<ErrorName>"`（低 32 位 `variantKey = "<VariantName>"`），以及 `to_any_error(own self) -> AnyError`；
   * [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)：
     - 新增登记 **`E0515_TRAIT_BOUND_UNSATISFIED`**（状态：`vnext`，随 `S1.5` 升现行；定义处：`next/01 §1.1, §4.1`）；
     - 将 **`E0513_ORPHAN_IMPL`** 升为 **`现行`**，明确覆盖三类违例（跨包 `impl Trait for Type`、对非本包类型/内建名义类型写固有 `impl`、手写 `impl` 四大自动标记特征）。

#### B. 生成器、编译器与 `jrt` 实现清单
1. **`compiler/src/tools/builtin_sync.ts` 与 `compiler/src/jenny.ts`**：
   * 解析 `docs/design/specs/next/10_builtins_registry.md` 四张表，按笛卡尔积确定性展开齐次标量族；
   * 实现 `builtin-sync` 双路生成：
     - 生成 `library/builtin/{scalars,strings,collections,marker}.jni`（带只读生成头与 `requires`/`ensures` 契约子句）；
     - 生成 `compiler/src/sema/builtins.gen.ts`（导出 `BUILTIN_TYPES`、`BUILTIN_TRAITS`、`BUILTIN_CONSTS`、`BUILTIN_METHODS`）；
   * 实现 `builtin-check`：校验内存生成结果与磁盘文件字节级一致，且校验 `library/builtin/*.jni` 可被 `rd_parser.ts` 零错误解析。
2. **编译器与 `jrt` 接入 `builtins.gen.ts`**：
   * `compiler/src/sema/builtins.ts`：改为从 `builtins.gen.ts` 构建查询索引（移除手写硬编码表）；
   * `compiler/src/verify/predicates.ts`：接入 `BUILTIN_TYPES`，将 `AnyError` 判为 `UniqueMove ∧ NeedsDrop`，将 `Range<T>` / `RangeInclusive<T>` 按 `Structural(T)` 递归判定；
   * `compiler/src/verify/decl_check.ts`：
     - 支持标量关联常量访问（如 `i64.MAX`、`u32.BITS`、`f64.INFINITY`、`f64.NAN`、`char.REPLACEMENT_CHAR`）；
     - 接入 `BUILTIN_METHODS` 的完整签名与错误通道（`! BoundsError` / `! StrError` / `! CastError` 映射为 `TypeResult`）；
     - 拦截顶层重定义内建类型/特征名（`E0317_DUPLICATE_NAME`）、对不可构造内建类型写 `T { ... }`（`E0315`）、对名义内建类型写固有 `impl` 或手写自动标记特征（`E0513_ORPHAN_IMPL`）；
     - 校验 `Range<T>` / `RangeInclusive<T>` 构造与方法调用的 `T: Ord` 约束（不满足报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
   * `compiler/src/verify/ownership_checker.ts` & `flow_summary.ts` & `effect_inferencer.ts` & `module/package.ts`：统一从 `builtins.ts` 读取 `recvMode`、`retView`、纯度及 `import std.<submod>` 建议；
   * `compiler/runtime/jrt.ts` & `compiler/src/backend/js/gen.ts`：支持标量关联常量求值、`to_any_error(own self)` 节点所有权移交、`Range<T>` 结构化复制/释放与内建 64 位复合错误码。

#### C. 验证与准出门禁
* 在 `compiler/tools/regress.ts` 与 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md) 新增 **E26（`builtin-check`）**；
* 补齐 `E0515` `spec_corpus` 正反例（`E0515-N1.jn` / `E0515-P1.jn`）及 `P-14` §5 全部 10 项门禁测试；
* `regress.ts`（26/26）、`spec_corpus.ts --strict`、`ref_exec.ts`、`fuzz.ts` 全部通过，健全性缺陷 = 0。

---

### 3.2 子切片 `S1.4c-2`：`P-15 v3` —— 运算符体系、`@operator` 受控重载、`op=` 先写后析构协议与 `sizeof`/`alignof`/`typeid`

#### A. 规范卷更新清单
1. **文法真值源 [`docs/design/specs/next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 与 [`surface/01_syntax_control_flow.md`](../../design/archive/v0.2-working-specs/specs/surface/01_syntax_control_flow.md)**：
   * `next/00 §1.2` 上下文关键字表新增 `sizeof`、`alignof`、`typeid`；
   * `next/00 §1.5` 优先级表补充四类运算符语义交叉引用；
   * `next/00 附录 A.6` `PrimaryExpr` 新增 `TypeQueryExpr = ( "sizeof" | "alignof" | "typeid" ) "<" TypeExpr ">" "(" ")"` 产生式；运行 `node compiler/src/jenny.ts grammar-sync`。
2. **L0 核心规范 [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md) 与 [`core/03_views_and_origin.md`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)**：
   * `core/02 §2.1 / §3.1 / §3.2`：写入自定义类型复合赋值 `lv op= rhs` 的单位置受控求值次序、只读调用及“先写入新值、后析构旧临时”覆写协议（排除 `own self` 二元算符参与 `op=`）；
   * `core/03 §3.3`：明确 `@operator("[]")` 返回视图遵循与普通方法一致的 `FlowContract` + `FlowImpl` 溯源检查（局部副本视图逃逸报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`）。
3. **主改卷 [`docs/design/specs/next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)**：
   * `§1.2`：删除幽灵算符 `<=>`，写入 14 级运算符四类划分、14 个 `@operator` 白名单、接收者三态与返回类型良构表、包级唯一性（`E0317`）、`Eq`/`Ord` 比较桥接与 `op=` 脱糖规则；
   * `§2.2 & §4.1`：写入 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` / `dyn_type_id()` 规则（含 `¬IsView(T) ∧ ¬ContainsBrand(T)` 两阶段检查）、`CanonicalTypeKey` 全类型规范化语法与全图碰撞检测（`E0341`）；
   * `§3.2`：在原八元组基础上完整保留全部 8 个字段并前置追加第 0 槽 `type_id: u64` 组成九元组 `JnTypeDict`。
4. **注册表 [`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 与 [`next/09_attributes_registry.md`](../../design/archive/v0.2-working-specs/specs/next/09_attributes_registry.md)**：
   * `next/08`：新登记 **`E0340_INVALID_TYPE_QUERY_TARGET`** 与 **`E0341_TYPE_ID_COLLISION`**（状态：`vnext`，随 `S1.5` 升现行），运行 `diag-sync`；
   * `next/09`：明确 `@operator` 的 14 个合法算符字符串白名单，运行 `attr-check`。

#### B. 编译器与 `jrt` 实现清单
1. **前端解析（`compiler/src/frontend/rd_parser.ts`）**：
   * 在 `PrimaryExpr` 位置识别上下文关键字 `sizeof`、`alignof`、`typeid` 后跟 `<TypeExpr>()` 并解析为 `TypeQueryExpr` AST 节点（其余位置保持普通标识符可用）。
2. **静态语义与所有权检查（`decl_check.ts`、`ownership_checker.ts`、`flow_summary.ts`）**：
   * 校验 `@operator` 附着位置、14 个合法算符字符串及方法签名形态（违者报 `E0112_UNKNOWN_ATTRIBUTE`）；
   * 校验同一目标类型全包跨 `impl` 块的 `(算符, 元数)` 唯一性，以及 `@operator("==")` 与 `impl Eq for T` 互斥（违者报 `E0317_DUPLICATE_NAME`）；
   * 校验自定义类型算术/位运算/比较/下标/复合赋值表达式定型（未定义对应算符报 `E0339_UNKNOWN_MEMBER_OR_METHOD`；对 `own self` 二元算符调用 `lv op= rhs` 报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）；
   * 将 `@operator("[]")` 纳入 `FlowSummary` / `FlowImpl` 推导（`TrivialCopy` 接收者返回借用局部副本的切片报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`）与 `ownership_checker.ts` 借用冻结检查；
   * 校验 `sizeof<T>()` / `alignof<T>()`（支持具体类型用于 `[sizeof<Header>()]u8` 数组长度，拒绝 `void`/`never`/`dyn Trait` 或未单态化泛型形参用于常量位）与 `typeid<T>()`（定义处与泛型实例化点两阶段校验 `¬IsView(T) ∧ ¬ContainsBrand(T)`，违者报 `E0340_INVALID_TYPE_QUERY_TARGET`）；
   * 实现全类型 `computeTypeId64(T)`（严格遵循 `P-15 §3.5.4` 的 `(PkgModKey, CanonicalTypeKey)` 规则）及全构建图 `Map<u64, string>` 碰撞扫描（碰撞报 `E0341_TYPE_ID_COLLISION`）。
3. **代码生成与运行期（`compiler/src/backend/js/gen.ts` & `compiler/runtime/jrt.ts`）**：
   * 将自定义算符表达式、`==`/`!=`/`<`/`<=`/`>`/`>=` 桥接及 `lv op= rhs`（左值路径单次求值 + 读借用调用算符 + 先写入新值后析构旧临时 `__old`）降级为可执行调用；
   * 升级 `rt.dictOf` 为九元组 `JnTypeDict`（同步填充 64 位 `type_id`），支持 `sizeof<T>()`、`alignof<T>()`、`typeid<T>()` 与 `dyn_val.dyn_type_id()`。

#### C. 验证与准出门禁
* 补齐 `E0340`、`E0341` 的 `spec_corpus` 正反例及 `P-15` §5 全部 10 项量化验收门禁测试（含旧值 `drop` 故障注入验证目标位置完整性、`E0341` 碰撞注入测试）；
* `regress.ts`、`spec_corpus.ts --strict`、`ref_exec.ts`、`fuzz.ts` 全部通过，健全性缺陷 = 0。

---

### 3.3 子切片 `S1.4c-3`：`P-03 v3 前半` —— `Eq`/`Ord`/`Hash` 自动合成、标量字节序与 `std.mem` 原语

#### A. 规范卷与标准库更新清单
1. **规范卷回填**：
   * [`docs/design/specs/core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) §3.1 / §3.2：补充 `literal` / `str` / `String` 的非零 32 位 FNV-1a 缓存 `h32: u32` 经 `h32.as<u64>()` 零扩展映射为公开 `Hash.hash(self) -> u64` 的说明；
   * [`docs/design/specs/next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.2：写入 `Eq`/`Ord`/`Hash` 全类型支持与自动合成矩阵（排除 `f32`/`f64` 与 `handle T`）、`struct`/`enum` 按声明序合成算法、泛型条件合成规则以及成组覆写双向一致性规则；
   * [`docs/design/specs/surface/03_stdlib_surface.md`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)：新增 `std.mem`（`swap`、`replace`、`take`）章节并销项附录 A 中 `std.mem` 挂账。
2. **标准库 `library/std/mem/` 建设**：
   * 新建 `library/std/mem/mod.jni`（含 `swap<T>`、`replace<T>`、`take<T>` 蓝图契约与 `jenny_test` 验收测试）与 `library/std/mem/mod.jn`（对接 `__jn_mem_swap`、`__jn_mem_replace`、`__jn_mem_take`）；
   * 在 `library/std/Tapestry.toml` 的 `[modules]` 中登记 `"std.mem" = { path = "mem", vis = "pub" }`，并更新 `library/std/CHECKLIST.md`。

#### B. 编译器与 `jrt` 实现清单
1. **静态检查（`decl_check.ts`、`ownership_checker.ts`）**：
   * 在 `decl_check.ts` 中实现结构归纳判定 `satisfiesTrait(T, "Eq" | "Ord" | "Hash")`：
     - `f32`/`f64`、`handle T`、`UniqueMove` 资源不自动满足 `Eq`/`Ord`/`Hash`（传入 `<T: Eq>` / `<T: Ord>` / `<T: Hash>` 报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
     - 名义纯值 `struct`/`enum` 按字段/变体条件合成 `Eq` 与 `Hash`（不自动合成 `Ord`）；
     - **成组覆写一致性校验**：显式实现 `impl Eq for T`（或 `@operator("==")`）自动关闭该类型的自动 `Hash` 合成；显式编写 `impl Hash for T` 或 `impl Ord for T` 而未显式提供 `impl Eq for T`（或 `@operator("==")`）静态报 **`E0511_IMPL_TRAIT_METHOD_MISSING`**；
   * 在 `ownership_checker.ts` 中校验 `mem.swap(mut a, mut b)`、`mem.replace(mut dest, own src)`、`mem.take(mut dest)`：
     - 目标位置须为未被冻结的可写位置（只读报 `E0106_READONLY_PARAM_MUTATION`，被活跃视图/借用绑定冻结报 `E0202_VIEW_INVALIDATION`）；
     - 严格遵循 `core/02 §2.1` 求值即进入与根绑定粒度 `CallReserve`：同根重叠的 `mem.swap(mut x, mut x)` / `mem.swap(mut s, mut s.f)` 报 `E0106_READONLY_PARAM_MUTATION`；`mem.replace(mut x, own x)` / `mem.replace(mut s.f, own s)` 报 `E0201_USE_AFTER_OWN`。
2. **代码生成与运行期（`gen.ts` & `jrt.ts`）**：
   * 生成按字段声明顺序与 `enum` 变体判别标签的结构化 `eq` / `hash`；
   * 实现 `literal` / `str` / `String` 的 32 位非零 FNV-1a `h32.as<u64>()` 零扩展哈希（保证跨三种字符串形态哈希值 100% 恒等）；
   * 实现 `u16`/`i16`/`u32`/`i32`/`u64`/`i64` 的 `to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`swap_bytes` 及 `f32`/`f64` 的 `total_cmp`/`to_bits`/`from_bits`/`to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`；
   * 实现 `__jn_mem_swap`、`__jn_mem_replace`、`__jn_mem_take` 的零中间态析构执行语义（`UniqueMove` 旧值与新值在各自生命周期结束时各析构恰好一次）。

#### C. 验证与准出门禁
* 运行 `node compiler/src/jenny.ts check library/std/Tapestry.toml` 与 `node compiler/src/jenny.ts run library/std/mem/mod.jn` 全绿；
* 补齐 `P-03` §4.3 全部 9 项量化验收测试（含浮点隔离、`enum` 同载荷不同变体哈希、字符串三态哈希恒等、成组覆写双向拦截、`handle T` 拒绝、`UniqueMove` 在 `mem.replace`/`mem.swap` 下的单次析构与同根重叠拦截、全标量字节序 Round-Trip）；
* `regress.ts`、`spec_corpus.ts --strict`、`ref_exec.ts`、`fuzz.ts` 全部通过，健全性缺陷 = 0。

---

## 4. `S1.4c` 整体准出标准（解锁 `S1.5`）

当 `S1.4c-1`、`S1.4c-2`、`S1.4c-3` 全部完成并提交后，须同时满足以下门禁方可进入 `S1.5`（阶段 1 独立复验与 `next/01` 升格）：

1. **四大单一真值源全部对齐**：`grammar-check`（E1）、`diag-check`（E2）、`attr-check`（E3）、`builtin-check`（E26）100% 通过，无任何手改生成物；
2. **规范缺口台账闭环**：[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 中 `G-03`～`G-05` 及批次 1 涉及的条目全部更新状态；
3. **语料与回测全绿**：`node compiler/tools/regress.ts`（E1–E26）全绿，`regress.ts --catalog` 一致；新登记诊断码（`E0515`、`E0340`、`E0341`）在 `spec_corpus` 中均具备 `run` 态正反例；
4. **参考执行与差分模糊零健全性缺陷**：`ref_exec.ts` 与 `fuzz.ts` 内存健全性缺陷 = 0、类型健全性缺陷 = 0；
5. **文档闭环**：实施过程记录于 `docs/log/2026-10-31_s1_4c_implementation_log.md`，测试验收数据归档于 `docs/tests/`，并同步更新 `MEMORY.md`。
