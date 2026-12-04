# 阶段 1 · `S1.4c`（批次 1 提案：`P-14` + `P-15` + `P-03 前半`）准出验收报告

> **日期**：2026-10-31
> **关联计划**：[`../plan/s1_4c_batch1_implementation_plan.md`](../plan/archive/s1_4c_batch1_implementation_plan.md)
> **实施日志**：[`../log/2026-10-31_s1_4c_batch1_implementation.md`](../log/2026-10-31_s1_4c_batch1_implementation.md)
> **分支与提交**：`S1.4c`（`S1.4c-1`: `b01b2cd` / `ec8a659`；`S1.4c-2`: `881caf2` / `33a61ab`；`S1.4c-3`: `ded2fba`）
> **验收结论**：**PASS（26/26 全量回归套件通过，4 大真值源零漂移，内存与类型健全性缺陷 = 0 / 0，正式解锁 `S1.5` 阶段 1 独立复验与 `next/01` 升格）**

---

## 1. 验收范围与三大子切片完成度

| 子切片 | 对应提案 | 核心交付物 | 专项测试套件 | 状态 |
| :---: | :--- | :--- | :--- | :---: |
| **`S1.4c-1`** | [`P-14 v5`](../design/archive/v0.2-working-specs/proposals/builtin_types_jni_blueprint_proposal.md) | • 第四单一真值源 [`next/10_builtins_registry.md`](../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)<br>• `builtin-sync` / `builtin-check` 双路生成 `library/builtin/*.jni` 与 `builtins.gen.ts`<br>• `AnyError`（`UniqueMove ∧ NeedsDrop`）与 `Range<T>`/`RangeInclusive<T>`（`Structural(T)`）所有权修复<br>• 标量关联常量、内建错误通道与 `E0515_TRAIT_BOUND_UNSATISFIED` / `E0513_ORPHAN_IMPL` | [`compiler/tests/builtins/run_tests.ts`](../../compiler/tests/builtins/run_tests.ts)（10/10 通过）<br>`spec_corpus/E0515/`（3/3 通过） | ✅ PASS |
| **`S1.4c-2`** | [`P-15 v3`](../design/archive/v0.2-working-specs/proposals/operators_and_overloading_proposal.md) | • 14 级运算符优先级与 14 个 `@operator` 受控重载白名单<br>• 下标读 `[]` / 下标写 `[]=` / 区间切片 `Range<usize>`、`RangeInclusive<usize>` 视图溯源<br>• 复合赋值 `lv op= rhs` 左值单次求值与同根读写冲突拦截<br>• `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` / `.dyn_type_id()` 及 64-bit FNV-1a 碰撞检测（`E0340` / `E0341`） | [`compiler/tests/operators/run_tests.ts`](../../compiler/tests/operators/run_tests.ts)（7/7 通过）<br>`spec_corpus/E0340/`、`E0341/`（4/4 通过） | ✅ PASS |
| **`S1.4c-3`** | [`P-03 v3 前半`](../design/archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md) | • `Eq` / `Ord` / `Hash` 全类型支持与自动合成矩阵（排除 `f32`/`f64` 与 `handle T`）<br>• 名义 `struct`/`enum` 递归合成 `Eq`+`Hash`（`enum` 先混入判别标签）及成组覆写双向一致性（`E0511` / `E0515`）<br>• `literal` / `str` / `String` 非零 32-bit FNV-1a 零扩展哈希恒等<br>• 定宽整数/浮点字节序转换与 `f32`/`f64` `total_cmp`/`to_bits`/`from_bits`<br>• 标准库 [`library/std/mem/`](../../library/std/mem/mod.jni)（`swap`、`replace`、`take`）白盒内建与零中间析构语义 | [`compiler/tests/mem_and_traits/run_tests.ts`](../../compiler/tests/mem_and_traits/run_tests.ts)（9/9 通过）<br>`jenny run library/std/mem/mod.jni`（1/1 通过，0 泄漏） | ✅ PASS |

---

## 2. 专项验收测试矩阵（26 组新增门禁测试）

### 2.1 `S1.4c-1`（`compiler/tests/builtins/run_tests.ts`，10/10 通过）
1. `T1`：`builtin-check` 双路生成物（5 份 `library/builtin/*.jni` + `builtins.gen.ts`）与 `next/10` 字节级一致且 `.jni` 零错误解析；
2. `T2`：标量关联常量（`i64.MIN`/`MAX`/`BITS`、`u32.MAX`、`f64.INFINITY`/`NEG_INFINITY`/`NAN`/`EPSILON`、`char.REPLACEMENT_CHAR`）类型推导与运行期求值；
3. `T3`：`AnyError` 满足 `UniqueMove ∧ NeedsDrop`（隐式复制报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）及具名错误 `to_any_error(own self) -> AnyError` 所有权移交；
4. `T4`：`Range<T>` / `RangeInclusive<T>` 按 `Structural(T)` 判定所有权，且 `for` 循环迭代要求 `T: Ord`（对未实现 `Ord` 的结构体区间迭代报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
5. `T5`：内建方法错误通道：`String.from_utf8`（`! StrError`）、`str.parse_i64` / `parse_u64` / `parse_f64` / `parse_bool`（`! CastError`）、`Vec.pop_checked` / `remove_checked` / `insert_checked`（`! BoundsError`）端到端运行验证；
6. `T6`：孤儿规则 `E0513_ORPHAN_IMPL` 拦截为内建类型添加固有 `impl`、跨包实现外部特征及手写自动推导特征（`TrivialCopy`/`UniqueMove`/`SharedValue`/`Send`/`Sync`）；
7. `T7`：整数溢出安全算术族（`checked_*`、`wrapping_*`、`saturating_*`）与位操作族（`count_ones`、`leading_zeros`、`trailing_zeros`、`rotate_left`、`rotate_right`）运行期验证；
8. `T8`：字符串与切片内建方法族（`trim`、`starts_with`、`ends_with`、`contains`、`find`、`split_once`、`first`、`last`）视图溯源与运行期验证；
9. `T9`：`T?` 与 `T ! E` 组合子内建方法（`is_some`/`is_none`/`unwrap`/`unwrap_or`、`is_ok`/`is_err`）运行期验证；
10. `T10`：顶层重定义内建类型名/错误名报 `E0317_DUPLICATE_NAME`，不可构造内建类型写 `T { ... }` 报 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`。

### 2.2 `S1.4c-2`（`compiler/tests/operators/run_tests.ts`，7/7 通过）
1. `T1`：14 级优先级（移位 `<<`/`>>`、按位 `&`/`^`/`|`、一元 `~`）与复合赋值（`+=`、`-=`、`*=`、`<<=`、`>>=`、`&=`、`^=`、`|=`）在标量与自定义 `@operator` 类型上的运行期验证；
2. `T2`：`@operator("[]")` 下标读、`@operator("[]=")` 下标写与 `Range<usize>` / `RangeInclusive<usize>` 区间切片重载及视图生命周期冻结（返回视图存活期间修改容器报 `E0202_VIEW_INVALIDATION`）；
3. `T3`：内建 `[]T`、`[N]T`、`Vec<T>`、`String`、`str` 的区间切片 `s[a..b]` / `s[a..=b]` 端到端执行与越界故障验证；
4. `T4`：复合赋值 `lv op= rhs` 左值单次求值（带副作用下标只求值一次）与同根读写冲突拦截（`v[0] += v[0]` 报 `E0106_READONLY_PARAM_MUTATION`）；
5. `T5`：`@operator` 静态门禁：非白名单符号（如 `<=>`、`!=`）报 `E0112`、`own` 参数报 `E0112`、重复定义同一算符报 `E0317`、未实现算符调用报 `E0339`；
6. `T6`：`sizeof<T>()`、`alignof<T>()`（含作为数组长度 `[sizeof<Header>()]u8`）与 `typeid<T>()` / `.dyn_type_id()` 动态特征对象运行期反射一致性验证；
7. `T7`：`sizeof`/`alignof`/`typeid` 非法查询目标拦截（`void`、`never`、裸 `dyn Trait`、视图类型 `str`/`[]T`、含 `~brand` 类型报 `E0340_INVALID_TYPE_QUERY_TARGET`）与 64-bit FNV-1a 碰撞注入诊断（`E0341_TYPE_ID_COLLISION`）。

### 2.3 `S1.4c-3`（`compiler/tests/mem_and_traits/run_tests.ts`，9/9 通过）
1. `T1`：`std.mem.swap`、`std.mem.replace`、`std.mem.take` 运行期语义与 `UniqueMove` 资源（自定义 `drop` 计数器）恰好单次析构无泄漏验证；
2. `T2`：`std.mem` 静态门禁：缺少 `mut` 报 `E0106`、缺少 `own` 报 `E0211`、同根重叠 `mem.swap(mut x, mut x)` / `mem.swap(mut p, mut p.a)` 报 `E0106`、已 `drop` 字段部分移出报 `E0214`、活跃视图冻结下调用 `mem.replace`/`mem.take` 报 `E0202_VIEW_INVALIDATION`；
3. `T3`：名义纯值 `struct` / `enum` 自动合成 `Eq` 与 `Hash`（支持 `==`、`!=`、`.eq()`、`.hash()`，且 `enum` 同载荷不同变体因混入判别标签具有不同哈希值）；
4. `T4`：泛型 `struct Boxed<T>` / `enum Maybe<T>` 条件合成 `Eq` / `Hash`（当 `T = i64` 时满足 `<U: Hash>`，当 `T = f64` 时报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
5. `T5`：带自定义 `drop` 的 `UniqueMove` 结构体、`Vec<T>`、`heap T` 与 `handle T` 禁止自动合成 `Eq` / `Hash`（传给 `<T: Eq>` / `<T: Hash>` 报 `E0515`，直接调用 `==` 或 `.hash()` 报 `E0339`）；
6. `T6`：成组覆写双向一致性：显式 `impl Eq for CustomId` 自动关闭 `Hash` 合成（传给 `need_hash` 报 `E0515`）；手写 `impl Hash` 或 `impl Ord` 而未显式提供 `Eq` 报 `E0511_IMPL_TRAIT_METHOD_MISSING`；配对完整时通过；
7. `T7`：`literal`、`str`、`String` 三种字符串形态跨表示 `hash()` 100% 恒等且非零，并支持字典序 `<`/`<=`/`>`/`>=` 与 `.cmp()`；
8. `T8`：`f32` / `f64` 传给 `Eq` / `Ord` / `Hash` 报 `E0515`，且 `total_cmp`（`-0.0 < +0.0 < +∞ < NaN`、`NaN.total_cmp(NaN) is Ordering.Equal`）、`to_bits`、`from_bits` 符合 IEEE 754；
9. `T9`：定长整数（`i16`/`u16`/`i32`/`u32`/`i64`/`u64`）与浮点数（`f32`/`f64`）的 `to_le_bytes`、`to_be_bytes`、`from_le_bytes`、`from_be_bytes`、`swap_bytes` 往返一致性验证。

---

## 3. 全量回归套件实测数据（`node compiler/tools/regress.ts`）

| # | 套件 | 结果 | 实测摘要 |
| :-: | :--- | :-: | :--- |
| E1 | 文法真值源 (`grammar-check`) | ✅ | 四方一致（EBNF 134 产生式 ↔ 关键字表 ↔ 14 级优先级表 ↔ 生成物），零漂移 |
| E2 | 诊断登记 (`diag-check`) | ✅ | 113 码（含 5 退役）/ 18 别名 / 23 故障名，生成物、编译器与规范引用一致 |
| E3 | 属性登记 (`attr-check`) | ✅ | 10 个属性，生成物与规范引用一致 |
| E4 | C1 门禁 | ✅ | 7 / 7 通过 |
| E5 | 文法自检 | ✅ | 12 / 12 通过 |
| E6 | 词法 | ✅ | 28 / 28 通过 |
| E7 | 命名基线 | ✅ | 6 / 6 通过 |
| E8 | 解析 | ✅ | 30 / 30 通过 |
| E9 | 语义 (`tests/sema/run_tests.ts`) | ✅ | **178 / 178 通过**（run 50 + type 24 + view 20 + freeze 22 + flow_summary 36 + builtins 10 + operators 7 + mem_and_traits 9） |
| E10 | M1 准出门禁 | ✅ | 6 / 6 通过 |
| E11 | 诊断格式 | ✅ | 14 / 14 通过 |
| E12 | 表面基线 | ✅ | 24 / 24 通过 |
| E13 | `seed_10` | ✅ | 20 / 20 退出码 0 |
| E14 | K0 公理语料 | ✅ | 74 条：run 32/32；gap 3（误报 0）；parse 39/39 |
| E15 | 规范审计 (`spec_audit.ts`) | ✅ | 退出码 0；191 条（D1 16、D2 0、D3 6、D3f 24、D4 67、D5 78） |
| E16 | 规范语料 (`spec_corpus.ts --strict`) | ✅ | **304 条：run 229/229 通过；gap 75（误报 0）；known 0；覆盖 106 / 106 码** |
| E17 | M2 准出门禁 | ✅ | 5 / 5 通过 |
| E18 | 参考执行运行时 (`jrt_tests.ts`) | ✅ | 29 / 29 通过 |
| E19 | 类型检查 (`tsc -p .`) | ✅ | 0 错误 |
| E20 | 参考执行 (`exec_tests.ts`) | ✅ | 32 / 32 通过 |
| E21 | 参考执行·所有权 | ✅ | 14 / 14 通过 |
| E22 | 参考执行·视图与闭包 | ✅ | 17 / 17 通过 |
| E23 | 参考执行·差分 (`ref_exec.ts`) | ✅ | 388 单元：接受且干净 117；接受但未验证 36；**健全性缺陷 0（内存）/ 0（类型）**；已知缺口 0 |
| E24 | 差分模糊 (`fuzz.ts`) | ✅ | 1000 变异：接受 259，拒绝 458；**健全性缺陷 0（内存）/ 0（类型）** |
| E25 | 谓词封闭表 | ✅ | 14 / 14 通过 |
| E26 | 内建登记 (`builtin-check`) | ✅ | **登记表 20 类 / 3 错误 / 50 常量 / 337 方法，双路生成物与展示蓝图解析全部一致** |
| — | 回测目录覆盖 (`regress.ts --catalog`) | ✅ | 出处 309 个 ID，清单 309 个 ID，100% 一致 |
| — | 标准库门禁 (`std`) | ✅ | `jenny check library/std/Tapestry.toml` 0 诊断；`jenny run library/std/mem/mod.jni` 1/1 通过（0 泄漏） |
