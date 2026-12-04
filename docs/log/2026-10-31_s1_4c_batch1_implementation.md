# 开发日志：2026-10-31 `S1.4c` 第一批特性同批落地实施

> **关联计划**：[`docs/plan/archive/s1_4c_batch1_implementation_plan.md`](../plan/archive/s1_4c_batch1_implementation_plan.md)
> **排期提案**：[`docs/plan/stage1_remaining_proposals_schedule.md`](../plan/stage1_remaining_proposals_schedule.md)
> **实施分支**：`S1.4c`

---

## 1. 子切片 `S1.4c-1`：`P-14 v5` 内建注册表与展示蓝图双路生成

### 1.1 规范与单一真值源落地

1. **第四单一真值源 [`docs/design/specs/next/10_builtins_registry.md`](../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)**：
   - 建立内建特征（§1.1 编译器自动推导特征 8 项 + §1.2 值比较与散列特征 3 项 + §1.3 错误接口特征 `Error`）、内建错误类型（§2 `BoundsError` / `StrError` / `CastError` / `ArenaError` / `HandleError` 及 `AnyError`）、标量关联常量（§3.1 整数 `MIN`/`MAX`/`BITS`、浮点 `MIN`/`MAX`/`INFINITY`/`NEG_INFINITY`/`NAN`/`EPSILON`/`MIN_POSITIVE`、`char.REPLACEMENT_CHAR`）与内建类型/方法签名总表（§3.2 标量、§4 字符串与字节切片、§5 `Vec<T>`、§6 `T?`/`T ! E`/`Range<T>`/`RangeInclusive<T>`、§7 存储域与句柄槽位）的唯一登记表。
2. **跨卷规范同步**：
   - 更新 [`docs/design/specs/README.md`](../design/archive/v0.2-working-specs/specs/README.md)、[`AGENTS.md`](../../AGENTS.md)、[`docs/design/specs/surface/02_modules_and_blueprint.md`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)（§3.2/§4.1 明确 `library/builtin/*.jni` 为只读展示蓝图，不进 `Tapestry.toml`）、[`docs/design/specs/surface/03_stdlib_surface.md`](../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)（§1–§3 指向 `next/10`）、[`docs/design/specs/core/01_types.md`](../design/archive/v0.2-working-specs/specs/core/01_types.md)（§1.1 标量关联常量、§4.3 `Range<T>`/`RangeInclusive<T>` `Structural(T)` 与 `for` 迭代 `T: Ord` 约束 `E0515`）、[`docs/design/specs/core/02_ownership_and_borrowing.md`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)（§1.1 `AnyError` `UniqueMove ∧ NeedsDrop` 唯一例外）、[`docs/design/specs/core/04_errors_and_effects.md`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)（§1.2/§2.2/§2.4 `to_any_error(own self) -> AnyError` 与 `AnyError` 独立方法表）、[`docs/design/specs/next/01_traits_and_generics.md`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)（§1.4 孤儿规则涵盖 `library/builtin/`）、[`docs/design/specs/next/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)（登记 `E0515_TRAIT_BOUND_UNSATISFIED`、`E0340_INVALID_TYPE_QUERY_TARGET`、`E0341_TYPE_ID_COLLISION`，将 `E0513_ORPHAN_IMPL` 升为 `现行`）。
   - 修复 `next/00_syntax_and_control_flow.md:415` 示例块 `impl<T> Vec<T>` 为局部类型 `impl<T> Seq<T>`，避免触发 `E0513_ORPHAN_IMPL`。

### 1.2 编译器与运行时实现

1. **双路生成器 [`compiler/src/sema/builtin_sync.ts`](../../compiler/src/sema/builtin_sync.ts)**：
   - 解析 `docs/design/specs/next/10_builtins_registry.md` Markdown 表格，生成 `compiler/src/sema/builtins.gen.ts` 与 `library/builtin/{marker,scalars,string,vec,slots}.jni`（排除 Stage 2 `domains.jni`）。
   - 在 `compiler/src/jenny.ts` 接入 `builtin-sync` 与 `builtin-check` 子命令，并在 `compiler/tools/spec_audit.ts` 中豁免自动生成的 `library/builtin/*.jni`。
2. **名字解析、类型推导与所有权/谓词对齐**：
   - `compiler/src/sema/builtins.ts` & `compiler/src/resolve/resolver.ts`：预置内建 Trait（`TrivialCopy`/`UniqueMove`/`SharedValue`/`Send`/`Sync`/`Eq`/`Ord`/`Hash`/`Error`）、内建 Error（`BoundsError`/`StrError`/`CastError`）、`AnyError`、`Range`/`RangeInclusive`。
   - `compiler/src/hir/desugar.ts`：不再将 `RangeExpr` 降级为二元运算符，保留 `RangeExpr` 节点供 `decl_check.ts` 与 `gen.ts` 处理。
   - `compiler/src/verify/predicates.ts`：`AnyError` 判定为 `NeedsDrop = yes`、`TrivialCopy = no`。
   - `compiler/src/verify/decl_check.ts`：
     - 注入 `BUILTIN_ERRORS` 的变体与合成方法族（含 `to_any_error(own self) -> AnyError`）及 `AnyError` 方法表；
     - 接入 `SCALAR_CONSTS_BY_TYPE` 标量关联常量类型推导（`i64.MAX`、`f64.INFINITY`、`char.REPLACEMENT_CHAR` 等）；
     - 接入 `BUILTIN_METHODS_BY_OWNER` 内建方法查表，支持 `! BoundsError` / `! StrError` / `! CastError` 错误通道返回 `TypeResult`；
     - 实现 `Range<T>` / `RangeInclusive<T>` 构造点 `Structural(T)` 检查与 `for x in r` 迭代点 `T: Ord` 约束检查（违例报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
     - 在单文件与多模块包路径中全面启用 `E0513_ORPHAN_IMPL` 孤儿规则检查（禁止外部包为内建类型实现内建特征，禁止为内建类型添加固有 `impl`）。
3. **JS 参考执行后端与 `jrt` 运行时**：
   - `compiler/src/backend/js/gen.ts` & `compiler/runtime/jrt.ts`：支持标量关联常量求值、`Range`/`RangeInclusive` 区间构造与 `for` 循环迭代、`e.to_any_error()` 装箱、`String.from_utf8`（非法 UTF-8 返回 `err(StrError.InvalidUtf8 { byte_offset })`）、`str.parse_i64`/`parse_u64`/`parse_f64`/`parse_bool`（返回 `err(CastError.InvalidFormat)` / `err(CastError.Overflow)`）、`Vec.pop_Checked`/`remove_checked`/`insert_checked`（越界返回 `err(BoundsError.IndexOutOfBounds { index, len })`），并修复 `jrt.cast` 中 `char` 与整数标量的双向转换。

### 1.3 验证与量化指标（`S1.4c-1`）

- `node compiler/src/jenny.ts builtin-check`：通过（SHA-256 一致，5 份 `.jni` 蓝图与 `builtins.gen.ts` 零漂移）。
- 新增回归套件 `E26 builtins (P-14 v5)`（[`compiler/tests/builtins/run_tests.ts`](../../compiler/tests/builtins/run_tests.ts) T1–T10 共 10 组测试）与 `spec_corpus/E0515/`（`E0515-N1.jn`、`E0515-N2.jn`、`E0515-P1.jn`）。
- `node compiler/tools/regress.ts`：**26/26 全部通过**（`E16` 300 条语料 `run` 225/225 覆盖 104/104，`E23` 385 单元健全性缺陷 0/0，`E24` 差分模糊健全性缺陷 0/0）。
- `node compiler/tools/regress.ts --catalog`：**309/309 用例 ID 完全匹配**。

---

## 2. 子切片 `S1.4c-2`：`P-15 v3` 运算符重载、下标/区间切片与编译期类型反射

### 2.1 规范与单一真值源落地

1. **文法与优先级表 [`docs/design/specs/next/00_syntax_and_control_flow.md`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) & [`docs/design/specs/surface/01_syntax_control_flow.md`](../design/archive/v0.2-working-specs/specs/surface/01_syntax_control_flow.md)**：
   - §1.2 增设上下文关键字 `sizeof`、`alignof`、`typeid`；
   - §1.5 将运算符优先级表由 12 级扩展为 **14 级**（新增第 5 级移位 `<<`/`>>`、第 8 级按位与 `&`、第 9 级按位异或 `^`、第 10 级按位或 `|`，第 2 级一元前缀补 `~`）；
   - §4.2 复合赋值扩展支持 `<<=`、`>>=`、`&=`、`^=`、`|=`；
   - 附录 A EBNF 新增 `TypeQueryExpr = ( "sizeof" | "alignof" | "typeid" ) "<" TypeExpr ">" "(" ")"` 并将 `ArrayType` 扩展为 `"[" ( INT_LIT | IDENT | TypeQueryExpr ) "]" TypeExpr`，共 **134 条产生式**（`grammar-sync`/`grammar-check` 同步通过）。
2. **所有权、视图与泛型规范同步**：
   - [`docs/design/specs/core/02_ownership_and_borrowing.md`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)：§2.2 明确运算符不支持 `own` 操作数（须走具名方法以保持调用点显式 `own`），§2.5 明确运算符接收者遵循方法接收者自动脱壳，§5 明确复合赋值 `lv op= rhs` 左值预订与同根冲突检查规则；
   - [`docs/design/specs/core/03_views_and_origin.md`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)：§2.2 明确 `c[i]`、`c[start..end]`、`c[start..=end]` 当返回 `IsView(R)` 时建立 `Origin(result) = Origin(c)` 视图边；
   - [`docs/design/specs/next/01_traits_and_generics.md`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)：§1.7–§1.8 落地 `@operator("op")` 14 个运算符白名单、下标读 `[]` / 下标写 `[]=` / 区间切片 `Range<usize>`、`RangeInclusive<usize>` 重载、复合赋值降级及左值单次求值语义；§2.2–§2.3 与 §3.2.1 落地 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` / `.dyn_type_id()` 及 64-bit FNV-1a 规范化类型名指纹算法（碰撞诊断 `E0341_TYPE_ID_COLLISION`、非法查询目标 `E0340_INVALID_TYPE_QUERY_TARGET`）。
3. **注册表升格**：
   - `next/08_diagnostics_registry.md`：`E0340_INVALID_TYPE_QUERY_TARGET`、`E0341_TYPE_ID_COLLISION` 升格为 `现行`（`diag-sync`/`diag-check` 通过）；
   - `next/09_attributes_registry.md`：`@operator` 升格为 `现行`（`attr-sync`/`attr-check` 通过）；
   - `next/10_builtins_registry.md`：`dyn_type_id`、`sizeof<T>()`、`alignof<T>()`、`typeid<T>()` 升格为 `现行`（`builtin-sync`/`builtin-check` 通过）。

### 2.2 编译器与运行时实现

1. **前端解析与文法同步**：
   - `compiler/src/syntax/feature.ts`：对齐 14 级优先级表，`tableBp`/`tableAssoc` 跳过第 2 级一元前缀以避免二元 `-` 误绑为前缀优先级；
   - `compiler/src/frontend/rd_parser.ts` & `compiler/src/syntax/expr_core/index.ts`：解析 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 为 `TypeQueryExpr`，支持在 `[sizeof<T>()]u8` 数组长度位出现；
   - `compiler/src/hir/desugar.ts`：保留 `TypeQueryExpr` 并在 `AssignStmt` 上保留 `op`（`=` / `+=` / `<<=` 等）供后端实现左值单次求值。
2. **类型查询、指纹与 `@operator` 校验（[`compiler/src/sema/type_id.ts`](../../compiler/src/sema/type_id.ts) & [`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts)）**：
   - 实现 64-bit FNV-1a 规范化类型指纹 `fnv1a64TypeId` 与编译期布局大小/对齐估算 `computeLayoutSizeAlign`（支持 `[sizeof<T>()]u8` 折叠）；
   - 拦截裸 `dyn Trait` / 裸切片 `[]T` / `void` 上的 `sizeof`/`alignof` 及含未绑定泛型形参或 `dyn` 的 `typeid`（报 `E0340_INVALID_TYPE_QUERY_TARGET`）；全模块登记的 `typeid` 指纹做碰撞检测（报 `E0341_TYPE_ID_COLLISION`）；
   - 校验 `@operator("op")` 仅挂 `impl` 方法、符号属 14 个白名单、参数个数与接收者模式合法（禁 `own` 参数、禁 `!=`/`<`/`<=`/`>`/`>=` 直接绑定），并将自定义二元/一元/下标/切片运算符接入表达式类型推导与复合赋值检查。
3. **所有权检查与运行时执行（[`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)、[`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)、[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)）**：
   - `ownership_checker.ts`：支持自定义 `c[i]` / `c[a..b]` 返回视图时建立 `Origin(c)` 借用边，支持 `c[i] = v` 与 `lv op= rhs` 的 `CallReserve` 同根读写冲突拦截（`v[0] += v[0]` 报 `E0106`）；
   - `gen.ts` & `jrt.ts`：实现 `@operator` 方法运行期分派、`[]T` / `[N]T` / `Vec<T>` / `String` / `str` 的区间切片视图 `c[start..end]` 与 `c[start..=end]`（越界或 `start > end` 触发 `INDEX_OUT_OF_BOUNDS`）、`rt.compoundAssign` 左值单次求值（区分局部 `Cell` 与复合路径 `Loc` 以保持 `mut` 借用写透且不误增外层代际号）、`typeid<T>()` 与 `.dyn_type_id()` 一致性求值。

### 2.3 验证与量化指标（`S1.4c-2`）

- 新增回归套件 `E27 operators & type queries (P-15 v3)`（[`compiler/tests/operators/run_tests.ts`](../../compiler/tests/operators/run_tests.ts) T1–T7 共 7 组测试）与 `spec_corpus/E0340/`、`spec_corpus/E0341/` 正反例。
- `node compiler/tools/regress.ts`：**26/26 全部通过**（`E5` 134/134 产生式，`E16` 304 条语料 `run` 229/229 覆盖 106/106，`E23` 393 单元健全性缺陷 0/0，`E24` 差分模糊健全性缺陷 0/0）。
- `node compiler/tools/regress.ts --catalog`：**309/309 用例 ID 完全匹配**。

---

## 3. 子切片 `S1.4c-3`：`P-03 v3 前半`（`Eq`/`Ord`/`Hash` 自动合成、标量字节序与 `std.mem` 原语）

### 3.1 规范、注册表与标准库落地

1. **规范卷回填**：
   - [`docs/design/specs/core/01_types.md`](../design/archive/v0.2-working-specs/specs/core/01_types.md) §3.1 / §3.2：回填 `literal` / `str` / `String` 的非零 32 位 FNV-1a 缓存 `h32: u32` 经 `h32.as<u64>()` 零扩展映射为公开 `Hash.hash(self) -> u64`（跨三种字符串表示形式 100% 恒等且非零）；
   - [`docs/design/specs/next/01_traits_and_generics.md`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §1.2：写入 `Eq` / `Ord` / `Hash` 全类型支持与自动合成矩阵（排除 `f32`/`f64` 与 `handle T`）、名义纯值 `struct`/`enum` 按声明序合成 `Eq`+`Hash`（`enum` 先比较/混入变体判别标签，不自动合成 `Ord`）、泛型条件合成规则以及成组覆写双向一致性规则（显式 `impl Eq` 或 `@operator("==")` 自动抑制 `Hash` 合成；手写 `impl Hash`/`impl Ord` 缺显式 `Eq` 报 `E0511_IMPL_TRAIT_METHOD_MISSING`）；
   - [`docs/design/specs/surface/03_stdlib_surface.md`](../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md) §6.2 & 附录 A：新增 `std.mem`（`swap<T>`、`replace<T>`、`take<T>`）规范章节并销项附录 A 中 `std.mem` 挂账；
   - [`docs/design/specs/next/08_diagnostics_registry.md`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) & [`docs/design/specs/next/10_builtins_registry.md`](../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)：将 `Eq`、`Ord`、`Hash`、`Ordering` 及标量字节序转换（`to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`swap_bytes`）与浮点 IEEE 754 位/全序原语（`total_cmp`/`to_bits`/`from_bits`）升为 `现行`，运行 `diag-sync`/`diag-check` 与 `builtin-sync`/`builtin-check` 通过。
2. **标准库 `library/std/mem/` 建设**：
   - 新建 [`library/std/mem/mod.jni`](../../library/std/mem/mod.jni)（含 `swap<T>`、`replace<T>`、`take<T>` 蓝图契约与 `jenny_test` 验收测试）与 [`library/std/mem/mod.jn`](../../library/std/mem/mod.jn)（对接编译器白盒内建 `__jn_mem_swap`、`__jn_mem_replace`、`__jn_mem_take`）；
   - 更新 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml)、[`library/std/mod.jni`](../../library/std/mod.jni)、[`library/std/mod.jn`](../../library/std/mod.jn) 与 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)；
   - `node compiler/src/jenny.ts check library/std/Tapestry.toml` 0 诊断通过，`node compiler/src/jenny.ts run library/std/mem/mod.jni` 1/1 测试通过（0 泄漏）。

### 3.2 编译器与运行时实现

1. **静态检查（[`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) & [`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)）**：
   - 在 `decl_check.ts` 中实现递归结构归纳判定 `satisfiesTrait(T, "Eq" | "Ord" | "Hash", tpBounds)`：
     - `f32`/`f64`、`handle T`、`raw T`、带自定义 `drop` 的 `UniqueMove` 资源及 `Vec<T>` / `heap T` 等不自动满足 `Eq`/`Ord`/`Hash`（传入泛型约束位报 `E0515_TRAIT_BOUND_UNSATISFIED`，直接调用比较或 `.eq`/`.cmp`/`.hash` 报 `E0339_UNKNOWN_MEMBER_OR_METHOD`）；
     - 名义纯值 `struct` / `enum` 按字段/变体条件合成 `Eq` 与 `Hash`（不自动合成 `Ord`）；
     - 实现成组覆写双向一致性检查：显式 `impl Eq`（或 `@operator("==")`）关闭自动 `Hash` 合成；手写 `impl Hash` 或 `impl Ord` 而未显式提供 `Eq` 报 `E0511_IMPL_TRAIT_METHOD_MISSING`；
   - 在 `ownership_checker.ts` 中对 `mem.swap`、`mem.replace`、`mem.take` 实施 `mut` 左值可写性、活跃视图冻结（`E0202_VIEW_INVALIDATION`）、`drop` 部分移出（`E0214`）、`own` 显式移交（`E0211`）及同根 `CallReserve` 重叠拦截（`E0106_READONLY_PARAM_MUTATION` / `E0201_USE_AFTER_OWN`）。
2. **代码生成与运行期（[`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts) & [`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)）**：
   - 在 `jrt.ts` 实现 `rt.valEq`、`rt.valCmp`、`rt.valHash`（`struct` 按声明序、`enum` 先混入变体标签、`literal`/`str`/`String` 走非零 32-bit FNV-1a 零扩展 `u64`）；
   - 实现 `i16`/`u16`/`i32`/`u32`/`i64`/`u64`/`f32`/`f64` 的 `to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`swap_bytes` 及 `f32`/`f64` 的 `total_cmp`/`to_bits`/`from_bits`；
   - 实现 `rt.memSwap`、`rt.memReplace`、`rt.memTake` 的零中间态析构执行语义（原地交换/替换 `Cell` 或 `Loc` 槽位，保证 `UniqueMove` 旧值与新值在各自生命周期结束时各析构恰好一次）。
3. **开发过程中定位并修复的摩擦点**：
   - **修复 1**：初版 `checkMethodOrAssocCall` 在 `TypeRef`（`ctor !== "heap"`）上无条件对未知方法报 `E0339`，导致 `spec_corpus --strict` 中 `gc`/`arena`/`shared`/`handle` 接收者方法测试出现 15 例误报；将 `TypeRef` 分支收窄为仅拦截 `eq`/`cmp`/`hash` 后，`spec_corpus.ts --strict` 229/229 全绿（0 误报）。
   - **修复 2**：验收测试 `mem_and_traits/run_tests.ts` 初稿误用函数式 `f32(1.5)` / `u16(4660)` 而非 Jenny 标量构造语法 `f32 { 1.5 }` / `u16 { 4660 }`，修正为标量大括号构造后 9/9 全绿。

### 3.3 验证与量化指标（`S1.4c-3`）

- 新增回归套件 `mem_and_traits (P-03 v3)`（[`compiler/tests/mem_and_traits/run_tests.ts`](../../compiler/tests/mem_and_traits/run_tests.ts) T1–T9 共 9 组测试，并入 `E9` 语义套件使 `E9` 达 178 通过）。
- `node compiler/tools/regress.ts`：**26/26 全部通过**（`E9` 178 通过，`E16` 304 条语料 `run` 229/229 覆盖 106/106，`E23` 388 单元健全性缺陷 0/0，`E24` 差分模糊健全性缺陷 0/0，`E26` 20 类 / 3 错误 / 50 常量 / 337 方法）。
- `node compiler/tools/regress.ts --catalog`：**309/309 用例 ID 完全匹配**。

