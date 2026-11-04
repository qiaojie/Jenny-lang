# `impl` 目标模式与不相交特化提案（P-24）

> **提案编号**：P-24（`v1.2`，2026-11-04；`v1` 初稿、`v1.1` 评审修订均为同日）
> **状态**：已实施，验收未通过（[验收报告](../../../tests/2026-11-03_s2_1b_3_acceptance.md) §18）（2026-11-04 完成独立评审，用户全部按建议拍板；评审发现已并入正文；定点复核新增的 §10 第 8 项已于同日裁定（固有方法优先）。随 `S2.1b-3` / `T-20261104-r8-dict-fix` 同批实施完毕：§7.1 规范条目已写入 next/01 §1.5 与各卷交叉引用，`E0516`/`E0517`/`E0518` 已登记 next/08）。
> **变更级别**：A 语言变更（[`spec_change_sop.md`](../../../rules/spec_change_sop.md) §1）。规范有缺口，补缺时要定新规则，所以走全流程。
> **来源**：[S2.1b-3 验收报告](../../../tests/2026-11-03_s2_1b_3_acceptance.md) §15（R8-B5 与待裁定项）；用户 2026-11-04 要求评估代价并写提案。
> **影响的规范卷**：next/01、next/08、next/10、core/02、surface/02。不改文法，不改公理。
> **影响的编译器**：`verify/decl_check.ts`、`verify/syntax_checker.ts`、`verify/ownership_checker.ts`、`verify/effect_inferencer.ts`、`verify/bounds_prover.ts`、`hir/desugar.ts`、`sema/types.ts`、`sema/sema_notes.ts`、`module/package.ts`、`backend/js/gen.ts`、`runtime/jrt.ts`。
> **关联任务**：[`T-20261104-r8-dict-fix`](../../../handoff/T-20261104-r8-dict-fix.md)。本提案的裁定决定它的 `impl` 目标矩阵怎么写。

---

## 0. 结论

“泛型类型特化”其实是四个方案，代价差别很大：

| 方案 | 写法 | 新增运行期或 ABI 代价 | 破坏定义处检查 | 建议 |
| :--- | :--- | :--- | :--- | :--- |
| **N 禁止** | 目标实参只能是互异形参 | 无 | 否 | 备选 |
| **D 不相交特化** | `impl W<i32>`、`impl<X> Pr<i32, X>`；同名成员的目标不得相交 | 无 | 否 | **采纳** |
| **O 重叠特化** | `impl<T> W<T>` 和 `impl W<i32>` 同名，最具体者胜 | 有：字典、摘要、契约都要改 | 是 | 不做 |
| **L 布局特化** | `struct W<i32> { … }` 换一套字段 | 有：布局、特征、字面量定型都要改 | 是 | 不做 |

**建议采纳方案 D。** 它的代价全部在编译器和规范，没有运行期代价：方法表、`impl` 关系表和成对检查都要从“类型头名”改成“`impl` 实体 + 目标模式”。相关的 8 类索引共 68 行引用，其中 2 类的键不变（§2.2）。

**不管选哪个方案，下面的问题都要修。** 实测发现，检查器在查方法时丢掉了 `impl` 目标的实参，已经造成内存违例（§1.2）：

```jenny
struct W<T> { v: T }
impl W<i32> { fn dup(self) -> i32 { val x: i32 = self.v; val y: i32 = self.v; return x + y } }
fn f() -> i32 { val w: W<heap i64> = W { v: new heap i64 { 1 } }; return w.dup() }
// 现状：检查器接受，jrt 报 DOUBLE_DROP
```

---

## 1. 动机

### 1.1 规范现状

| 内容 | 规范怎么写 | 出处 |
| :--- | :--- | :--- |
| `impl` 的文法 | `"impl" , [ TypeParams ] , TypePath , [ "for" , TypeExpr ]`，目标实参不限形态 | next/00 附录 A |
| trait 绑定到具体实例 | **明文允许：** `impl MyTrait for Vec<i64>` 合法 | next/01 §1.1 第 3 条、next/10 §1 |
| 固有 `impl` 绑定到具体实例 | 没写 | — |
| 部分特化、换序、嵌套、非线性目标 | 没写 | — |
| 未约束的 `impl` 形参（`impl<U> W<i32>`） | 没写 | — |
| 目标重叠 | 没写。只有 `(算符, 形参个数)` 的“同一目标类型至多一次”，而“同一目标类型”未定义 | next/01 §1.2 第 3 条 |
| 一个 `impl` 对哪些实例生效 | 没写 | — |
| `drop` 钩子写在特化 `impl` 上 | 没写 | core/02 §3.4 |
| 关联类型归一 | 要求“存在唯一 `impl Trait for ConcreteT`”，但没有规则保证唯一 | next/01 §1.1 第 3 点 |

可以看出，**具体实例上的 trait `impl` 已经是现行规范**。不允许特化不是“维持现状”，而是要收回一条现行规则。

### 1.2 现状实测

环境：`500b138`（编译器与 `ae7ff3d` 相同），用 `checkerVerdict` + `driveRet` 驱动。完整程序见 §6。

**内存违例和类型混淆（检查器全部接受）：**

| 用例 | 现象 | 对照 |
| :--- | :--- | :--- |
| T4 | `W<heap i64>` 调 `impl W<i32>` 的方法，`jrt` 报 `DOUBLE_DROP` | `W<i32>` 上同一方法通过；`impl<T> W<T>` 上同一方法体报 `E0211` |
| T3 | 同上，只读一次字段，`jrt` 报 `UAF` | 不调方法时 `W<heap i64>` 干净 |
| T2 | `W<f64>` 调 `-> i32` 的方法，得到 `1.5` | — |
| T1 | `W<String>` 调 `-> i32` 的方法，`jrt` 报 illtyped | — |
| T5 | `impl W<heap i64>` 体内两次 `val a: heap i64 = self.v`，检查器 0 诊断，`jrt` 报 `DOUBLE_DROP`（只读 `own self.v` 两次报 `READ_MOVED`） | `desugar.ts` 把 `self` 脱糖为 `W<>`（`args: []`），`self.v` 落回未绑定的 `T` 并被判成 `trivial` |
| T6 | `struct W<T>` 配 `impl<X> W<X>`（形参改名 `X != T`），体内两次 `val a: X = self.v`，检查器 0 诊断，`jrt` 报 `DOUBLE_DROP` | 即使在方案 N 下也触发：`self` 缺目标实参，`fieldType` 返回 `T` 而非 `X` |
| T7 | `struct Pr<A, B>` 配 `impl<A: TrivialCopy, B> Pr<B, A>`（形参换序），体内两次复制 `self.a: B`，检查器 0 诊断，`jrt` 报 `DOUBLE_DROP` | `self.a` 按结构体原形参名 `A` 查到了 `A: TrivialCopy` |
| T8 | `impl W<[]i64>` 体内把局部 `new stack` 切片赋给 `mut self.v`，检查器 0 诊断（漏报 `E0203`），`jrt` 报 `STALE_REF` | `self.v` 未代换为 `[]i64`，`isView` 判假 |
| O1 | `impl W<i32> { fn a(mut self) }` + `impl W<u8> { fn a(self) }`，只读 `val w: W<i32>` 调 `w.a()` 修改自身，检查器 0 诊断（漏报 `E0106`） | `desugar.ts` / `sema/types.ts` 的 `sigs["W.a"]` 被后写的只读 `self` 覆盖 |
| O2 | `impl W<i32> { fn pick(self, a, b) -> []i64 { return a } }` + `impl W<u8> { fn pick(…) { return b } }`，`w.pick(local_stack, ext)` 返回局部栈视图，检查器 0 诊断（漏报 `E0207`） | `ownership_checker.ts` 的 `this.impls["W.pick"]`（`FlowImpl`）被后写的 `in:b` 覆盖 |

**静默算错（检查器全部接受）：**

| 用例 | 现象 | 应为 |
| :--- | :--- | :--- |
| A3a | `impl W<i32>` 和 `impl W<u8>` 都有 `a`，`W<i32>.a()` 得 2（后写的覆盖前写的） | 1 |
| A9 | `impl W<i32>` 体内的 `sizeof<i32>()` 由 `W<u8>` 调用，得 1（`i32` 被当成形参名） | 拒绝调用 |
| B1 | `impl<X> Pr<i32, X>` 的 `sizeof<X>()`，接收者 `Pr<i32, u8>`，得 4 | 1 |
| B3 | `impl<T> Pr<T, T>` 被 `Pr<i32, u8>` 调用 | 拒绝 |
| D1b | `impl W<i64>` 的 `drop` 钩子，在 `W<u8>` 析构时也被调用 | 不调用 |
| C12b | `impl Eq for W<i64>` 被 `W<u8>` 的 `==` 调用，结果错误 | 见 IT-8 |
| R1 | 同名方法中后写的没有 `requires`，先写的 `requires n > 0` 不生效，`w.a(-1)` 通过 | 契约错 |
| M1 | `g<T: A>` 里的 `x.m()` 调到了 trait `B` 的同名方法 | 调 `A.m` |

**该接受的被拒绝：** `impl Tr for Vec<i64>` 和 `impl Tr for Vec<u8>` 同时存在时报 `E0317`（C3、C4），因为重复键只看类型头。规范明文允许前者，后者是同一规则的自然延伸。

### 1.3 根因

实例信息在**登记**和**HIR 脱糖**时就丢了，后面的分派、所有权/视图检查、字典都无法补回：

- `decl_check.ts:554` 把方法登记到 `idx.methods["W.a"]`，后写的覆盖前写的，`W<i32>`、`W<u8>` 共用一个键。
- `decl_check.ts:2502–2523` 按位置把接收者实参绑到 `impl` 形参，不检查目标能否匹配接收者。
- `decl_check.ts:6498` 的 `seenTraitImpls` 只按 `Trait::类型头` 判重复。
- `desugar.ts:964,1001` 把 `impl` 方法的 `self` 参数类型硬编码为 `{ kind: "name", name: owner, args: [] }`，丢掉了 `impl` 目标上的类型实参，导致 `sema/types.ts:94` 的 `fieldType` 无法代换字段类型（T5–T8 的成因）；同时 `desugar.ts:968`、`sema/types.ts:519`、`ownership_checker.ts:214,1646` 全部按 `Owner.method` 单值索引 `FnSig` 与 `FlowImpl`（O1、O2 的成因）。
- `gen.ts:795` 的 `implTypeParamsOf` 在 `impl` 没写 `<…>` 时，把目标里的单段名字都当成形参名，包括 `i32`。这就是 A9 的成因。
- `jrt.ts:2330` 的 `instDicts` 按位置截取值上的字典（R8-B5）。

所以这不是字典传递的又一个补丁点，而是 R8-B5 的上游：**只修字典，A2、T3–T8、O1–O2、A3a 仍然存在。**

### 1.4 用户实际需要什么

| 需求 | 现有或建议的手段 |
| :--- | :--- |
| 只给部分实例加方法（`W<i32>.sum()`） | 方案 D |
| 同一 trait 对不同实例有不同实现 | 方案 D（规范已允许一半） |
| 按元素特征优化（`TrivialCopy` 走 `memcpy`） | `@spin if T is …`（next/01 §4.2，目前 deferred） |
| 闭合数值集合内分流 | `<T: A \| B>` + `__ts_T`（next/01 §3.3 第 3 条，现行） |
| Release 下的性能 | 单态化（next/01 §3，目标值待实测） |
| 按实参换布局（`Vec<bool>` 位压缩） | 另写具名类型，或用关联类型作字段 |

没有哪个需求必须靠方案 O 或 L 才能满足。

---

## 2. 四个方案的代价

### 2.1 方案 N：禁止

规则：目标实参必须是互异的已声明形参（允许换序）。其他形态报错。

| 代价 | 内容 |
| :--- | :--- |
| 规范 | 要收回 next/01 §1.1 第 3 条和 next/10 §1 的 `impl MyTrait for Vec<i64>`，改写 `tests/builtins/run_tests.ts:115` |
| 用户 | 要按实例实现 trait，只能写 `struct IntVec { v: Vec<i64> }` 再手写转发。这和 next/01 §1.3 “消灭样板”的方向相反，而 `delegate` 还是 deferred |
| 编译器 | 最小：`impl` 头加一项检查，A9 的隐式形参路径也要删；方法表可以继续按类型头索引 |
| 兼容性 | 将来放宽到方案 D 不破坏旧程序 |

### 2.2 方案 D：不相交特化（建议）

规则见 §4。

| 代价 | 内容 |
| :--- | :--- |
| 运行期 | **无新增。** 分派在静态匹配点确定（§5 SP-3），字典十元组和 `__td` 约定都不变 |
| 编译时间 | 增加目标匹配和成对合一检查，只比较同一类型头下的同名成员。量级未实测，落地时测 |
| 规范 | next/01 新增一节，并改相关交叉引用；新增 3 个诊断码（§7.1） |
| 用户心智 | 方法是否可用取决于实例，要靠诊断说明（“该方法属于 `impl W<i32>`，接收者是 `W<u8>`”）；要多学一条不相交规则 |
| 语言能力限制 | 不支持“通用实现 + 个别覆写”，必须把两者写成不相交的目标 |
| 语料迁移 | 2 个 `.jn` 和 2 处内联测试用了未声明形参的 `impl Gb<T>`，要改成 `impl<T> Gb<T>` |

**编译器改动量（`compiler/src`、`compiler/runtime` 实测 grep 行数）：**

| 索引 | 引用行数 | 现键 | 改为 |
| :--- | :-: | :--- | :--- |
| `idx.methods` | 18 | `类型头.方法` | `类型头.方法` → 候选 `impl` 列表 |
| `idx.operators` | 15 | `类型头.算符.元数` | 同上 |
| `idx.impls` | 9 | `Trait` → 类型头集合 | `Trait` → 目标模式列表 |
| `implOwner()`（`syntax_checker`、`desugar`、`gen`） | 9 | 类型头 | `impl` 实体 ID |
| `idx.customDrops` | 5 | 类型头 | 不变（IT-7 使钩子对全部实例生效） |
| `idx.explicitEq` | 5 | 类型头 | 不变（IT-8 的整头语义） |
| `idx.methodImpls` | 4 | `类型头.方法` | 并入候选列表 |
| `seenTraitImpls` | 3 | `Trait::类型头` | 改成合一检查 |

合计 68 行，其中 10 行的键不变。这只是直接引用，不等于工作量：`FlowImpl`、`EffectSummary`、`.jni` 配对也按方法名关联（§7），未单独计数。

**它和 `T-20261104-r8-dict-fix` 是同一段代码。** R8-B5 要做的“按 `impl` 目标匹配字典”正是这里的匹配函数，一起做可以避免改两遍。

### 2.3 方案 O：重叠特化（不建议）

```jenny fragment
impl<T> W<T> { fn a(self) -> i64 { return 1 } }
impl W<i32>  { fn a(self) -> i64 { return 2 } }
fn g<T>(w: W<T>) -> i64 { return w.a() }   // g(W<i32>) 应该得几？
```

在方案 D 的全部代价之上，还要增加：

| 代价 | 内容 |
| :--- | :--- |
| 两种语义二选一 | 按定义处选：`g(w)` 得 1，`w.a()` 得 2，同一方法两个答案。按实例化选：下面各项都要付出 |
| 字典 ABI | `JnTypeDict` 没有方法表。泛型体内每个 `W<T>` 方法调用都要多一个见证或按 `type_id` 分派，而且 `.jni` 要暴露“这个方法被特化过” |
| 双模式等价 | next/01 §3.2 要求 Debug 和 Release 逐指令等价，分派路径要多一组验证义务 |
| 定义处检查 | 特化方法的 `self` 模式、返回类型、错误通道都要和通用版逐项比对，否则 §3 “定义处 100% 检查”失效 |
| 关联类型 | `W<T>.Item` 在定义处无法归一，投影要推迟到实例化，影响借用和视图判定 |
| 效果摘要 | `EffectSummary` 要多一种参数化依赖：泛型体的效果取决于实例化选中的方法（core/04 §5.1） |
| 视图摘要 | `FlowContract` 要求特化版不超出通用版，要给 core/03 §3.6 新增规则 |
| 契约 | 特化版和通用版之间要有里氏校验（`E0507`、`E0508` 的新维度） |
| 析构 | `NeedsDrop` 不再能从定义判定 |
| 判定复杂度 | 要定义偏序“更具体”，还要处理两个 `impl` 互不更具体的交叉情况 |
| 品牌 | 按 `arena('a) U` 这类带品牌的类型特化时，要判定特化不依赖品牌（Rust 的同类问题见 §2.5） |

收益只有“少写一个不相交目标”。

### 2.4 方案 L：布局特化（不建议）

```jenny fragment
struct W<T> { v: T }
struct W<bool> { bits: u64 }   // 假想写法，现行文法不接受
```

在方案 O 的全部代价之上，还要增加：

| 代价 | 内容 |
| :--- | :--- |
| 文法 | 改 `StructDecl` |
| 定义处检查 | `fn g<T>(w: W<T>) { w.v }` 无法检查，字段可能不存在 |
| 字面量定型 | `W { v: 1 }` 无法先定头再定实参 |
| 布局 | `sizeof<W<T>>` 在字典模式下要按实参选定义；排序键（core/01 §4、`is_direct_gc`）要逐实例算 |
| 特征推导 | `TrivialCopy`、`UniqueMove`、`NeedsDrop`、`GcTrace`、`Send` 都要逐实例算；泛型体的保守判定要改 |
| 擦除 | `Vec<gc User>` 的同构指针擦除（next/01 §3 第 1 条）要排除被特化的实例 |

这实际是一个新类型。**要不同的布局，就声明不同的类型名。**

### 2.5 其他语言的经验

依据公开资料，未在本提案实测：

| 语言 | 做法 | 启示 |
| :--- | :--- | :--- |
| Rust | 允许 `impl Foo<i32>` 和不相交 trait `impl`，重叠报 `E0119`、`E0592`；未约束形参报 `E0207`；特化的 `Drop` 报 `E0366`。重叠特化（RFC 1210，跟踪 #31844）2016 年至今未稳定，存在健全性问题 | 方案 D 和这里基本一致；方案 O 代价高 |
| C++ | 全特化、偏特化，甚至可以换布局（`std::vector<bool>`），但模板定义处不做完整检查 | 方案 L 与“定义处 100% 检查”不相容 |
| Go | 方法接收者不能绑定具体实参。`func (w W[int]) a()` 里的 `int` 是新形参名 | 和 A9 同样的陷阱，所以 IT-1 禁止隐式形参 |
| Swift | `extension Array where Element == Int`，泛型上下文按静态信息选重载 | 近似方案 D，且选择在静态点完成 |

---

## 3. 取舍

| 维度 | 方案 D 的影响 |
| :--- | :--- |
| **A 心智负担** | 略增：要理解“方法属于哪些实例”和不相交规则。不增加新语法。比方案 N 的包装转发轻，比方案 O 的“哪个版本胜出”轻 |
| **B 形式化安全** | **提升。** 关闭 §1.2 的内存违例，并为关联类型归一、效果摘要和视图摘要提供唯一性依据 |
| **C 零成本** | 不变。没有新的运行期分派；Release 单态化可以把选中的方法直接内联 |

符合项目取舍：保 A 和 B，不用代价换 C 上的“最具体优化”。

---

## 4. 语义规则

### IT-1 目标模式

`impl<Ps> H<A₁…Aₙ>` 或 `impl<Ps> Tr for τ` 的目标是一个**模式**，由已声明的 `impl` 形参、具体类型、常量和类型构造器组成。

| 条款 | 规则 | 违例 |
| :--- | :--- | :--- |
| (a) | 每个 `impl` 形参必须至少在目标里出现一次。只在方法体或 trait 实参里出现不算 | `E0516` |
| (b) | 不隐式声明形参。目标里的名字必须是已声明的 `impl` 形参或可见类型 | `E0516` |
| (c) | 目标不得含关联类型投影（`impl<T: It> W<T.Item>`），因为无法反解 `T` | `E0516` |
| (d) | 目标不得是裸 `impl` 形参（`impl<T> Tr for T`） | `E0516` |
| (e) | 泛型类型头不得裸写（`impl W`），要写 `impl<T> W<T>` | `E0516` |
| (f) | 类型别名先展开，常量实参先按 next/01 §3.3 第 4 条求值。类型集别名照旧报 `E0343` | — |
| (g) | 允许具体实参、部分特化、换序、嵌套、数组目标和非线性目标（`impl<T> Pr<T, T>`） | — |

### IT-2 适用性

一个 `impl` 只对**匹配**其目标模式的实例生效：

1. **单向匹配：** 只绑定 `impl` 形参，不反过来影响接收者类型。接收者先按现行规则定型，字面量不因 `impl` 反推（`val w = W { v: 1 }` 不会因为 `impl W<u8>` 变成 `W<u8>`）。
2. **脱壳：** 先按 core/02 §2.5 脱壳，再匹配。
3. **泛型上下文：** 外层的类型形参是刚性的，只和它自身或模式变量匹配。`W<U>` 匹配 `impl<T> W<T>`，不匹配 `impl W<i32>`。
4. **非线性目标：** 同一形参多次出现时，各处绑定要相等。
5. **`impl` 约束：** 匹配后再校验（`E0515`，语义不变）。

没有匹配的 `impl` 时：

| 位置 | 诊断 |
| :--- | :--- |
| 方法或算符调用 | `E0339`，文案要指出已有的 `impl` 目标和接收者实例 |
| `<T: Tr>` 实参 | `E0515` |
| 擦除为 `dyn Tr` | `E0512` |

### IT-3 方法体的类型环境

方法体只检查一次，形参按刚性处理，`Self` 等于目标。`impl W<i32>` 内 `Self = W<i32>`，`self.v: i32`，`sizeof<i32>()` 恒为 4。

### IT-4 不相交

| 条款 | 规则 | 违例 |
| :--- | :--- | :--- |
| (a) | 同一类型头的两个固有 `impl`，目标可合一且有同名成员 | `E0317` |
| (b) | 同一 trait 头、同一目标类型头的两个 `impl`，目标可合一（不论成员） | `E0317` |
| (c) | 算符沿用 next/01 §1.2 第 3 条，“同一目标类型”解释为“目标可合一” | `E0317` |
| (d) | 同一目标类型头的两个不同 trait `impl`，或固有 `impl` 与 trait `impl`，目标可合一，且同名方法有两个提供者（见下） | `E0317` |
| (e) | trait `impl` 依赖固有方法提供 trait 方法时（不限于空块），该固有 `impl` 的目标模式须单向涵盖 `τ` | `E0511` |

**提供者（v1.2）。** trait `impl` 里，方法 `m` 的提供者按下面的次序确定，只取第一个存在的：

1. 这个 `impl` 里写出的方法体；
2. 涵盖 `τ` 的固有方法（§10 第 8 项）；
3. trait 的默认方法体。

固有 `impl` 里写出的方法体是它自己的提供者。所以空块盖章本身不算方法体，但**它织入的默认方法体算**：`impl A for S {}` 和 `impl B for S {}` 都靠默认体提供 `m` 时报 `E0317`。

合一判定：

- 两个目标的形参先改名分开，做一阶合一，带出现检查（类型是有限的，`T = W<T>` 无解，算不相交）。
- **约束不参与判定。** `impl<T: SignedInt> W<T>` 和 `impl<T: UnsignedInt> W<T>` 有同名成员时算重叠（待裁定项 3）。
- **判定范围是包。** 跨包不会出现重叠（§5 SP-5）。

允许的形态：`impl<T> W<T> { fn a }` 和 `impl W<i32> { fn b }` 目标相交但成员不同名，合法。

### IT-5 关联函数

`W.mk()` 不能写实参（`W<u8>.mk()` 现行文法不接受）。选择方法：

1. 只有一个候选：沿用现行规则，用期望类型绑定 `impl` 形参；不匹配报 `E0345`。
2. 多个候选：用期望类型和返回类型筛选。筛完不唯一报 `E0518`。

`T.f()` 经见证分派，不受影响。

### IT-6 平台字长别名

`isize`、`usize` 是透明别名（core/01 §1）：

- **匹配**按当前目标展开（64 位下 `W<isize>` 匹配 `impl W<i64>`），沿用 core/01 §1.4 “可移植性边界”的裁定。
- **不相交判定**按全部支持目标的并集：`isize` 可与 `i32`、`i64` 合一，`usize` 可与 `u32`、`u64` 合一。这样程序不会只在某一字长下报重叠（待裁定项 4）。

### IT-7 析构钩子

`pub fn drop(own self)` 只能写在**目标的每个实参都是 `impl` 形参且互不相同**的 `impl` 上（不要求顺序，`impl<X, Y> Pr<Y, X>` 合法；§10 第 10 项），或者非泛型类型的 `impl` 上。否则报 `E0517`。

本条不豁免 core/02 §3.4 第 9 条：泛型钩子类型以视图实参实例化（`W<[]i64>`，含泛型转发）时在实例化点报 `E0226`（v1.2 遗漏，2026-11-04 验收报告 §16 R9-M2 补）。

理由：`NeedsDrop` 和泛型体的析构要能从定义判定，否则 `fn g<T>(own w: W<T>)` 的析构次数会依赖实例，破坏 next/01 §3.2 的逐指令等价。

### IT-8 自动合成与成组覆写

只要对 `H` 的**任一**实例显式写了 `impl Eq`（或 `@operator("==")`），`H` 的**全部**实例都不再自动合成 `Eq`、`Hash`。

理由：`fn g<U: Eq>(a: W<U>, b: W<U>)` 在定义处无法区分 `U` 是否落在显式实现上，混用就回到方案 O 的问题。

成对要求（next/01 §1.2 规则 2）按实例判定：`impl Ord for W<i64>` 要求存在目标能匹配 `W<i64>` 的显式 `Eq`。

### IT-9 动态分派

- 虚表和见证表按实例生成（next/01 §2.2 已写“每个具体类型 `T` 对 trait `I`”）。方法槽绑定匹配选中的方法；`impl` 形参的字典在匹配点确定。
- `JnTypeDict` 十元组不变，`__td` 仍是 `impl` 层在前、方法层在后。
- `fn g<T: Tr>` 以 `T := W<W<u8>>` 实例化时，`impl<U> Tr for W<W<U>>` 的 `U` 字典怎么取由实现决定（在匹配点绑定，或对字典树做模式匹配），结果必须和静态路径相同。

---

## 5. 纸面推演

本提案碰 L0 的地方是定义处检查对全部实例的覆盖（§1.2 的违例就发生在这里）。下面只做纸面论证，**未实测**。

设 `match(P, τ)` 是 IT-2 的单向匹配，`unify(P, Q)` 是 IT-4 的合一，σ 是把刚性形参换成具体类型的代换。

**SP-1 实例良型。** 方法体在 `self: P`（形参刚性）下通过检查。若调用发生，则 `match(P, τ) = θ`，于是 `τ = θ(P)`。现有泛型代换引理给出：方法体在 `self: τ` 下同样成立，所有权、视图、效果判定都不变。

反例检查：T4 的 `W<heap i64>` 不匹配 `W<i32>`，调用报 `E0339`，方法体里的 `val x: i32 = self.v` 不会作用在 `heap i64` 上。

**SP-2 唯一性。** 对任意具体类型 τ，每个成员名至多一个 `impl` 匹配，且至多一个提供者（IT-4）。

证明：若 `P`、`Q` 都匹配 τ，则 τ 是两者的公共实例，改名后 `unify(P, Q)` 有解；IT-4 已拒绝这种情况。（反向也成立：一阶合一有解就存在公共具体实例，所以 IT-4 不会误报不可能发生的重叠；唯一的例外是约束和 IT-6 的保守处理，这是有意的。）

推论：`FlowImpl`、`EffectSummary`、`requires`、关联类型归一都有唯一来源，next/01 §1.1 第 3 点的“存在唯一”成立。

**SP-3 匹配在代换下稳定（不增加 ABI 的依据）。** 若泛型上下文里 `match(P, τ) = θ`，则对任意 σ，`match(P, σ(τ)) = σ∘θ`；由 SP-2，`σ(τ)` 没有其他匹配。

因此：**定义处选中的方法 = 实例化后选中的方法。** 字典模式和单态化选到同一方法，next/01 §3.2 的等价不变式成立，不需要新见证。

这是方案 D 和方案 O 的分界：方案 O 的 `W<T>` 匹配 `impl<T> W<T>`，但 `T := i32` 时又匹配更具体的 `impl W<i32>`，SP-3 不成立。

**SP-4 析构确定。** 由 IT-7，钩子的目标覆盖 `H` 的全部实例，`NeedsDrop(H<…>)` 不依赖 `impl` 匹配。泛型体和实例化后的析构次数相同。

**SP-5 不相交判定是包内的。** 由孤儿规则（`E0513`），`impl Tr for H<…>` 只能在 `Tr` 或 `H` 的所属包内；写这个 `impl` 要同时能引用两者。若两包不同，`impl` 所在包必须依赖另一个包；包依赖无环（`E0502`），所以只有一个包能写。于是**同一 `(Tr, H)` 的全部 `impl` 都在一个包内**，不需要链接期全局检查。固有 `impl` 只能写在 `H` 的包内，结论相同。

评审已核实（附录 B.3 第 2 项）：`seenTraitImpls` 现在是 `decl_check` 里的局部表（`decl_check.ts:6451`），要提升到包级。跨模块的情况本提案没有实测。

---

## 6. 正反例表

**现状**：`500b138` 实测，“接受 / 得 x”的 x 是 `f()` 的返回值。**落地后**：期望值，待实测。

每个用例都有前导 `struct W<T> { v: T }`；`Pr` 用例用 `struct Pr<A, B> { a: A, b: B }`；`Tr` 用例用 `trait Tr { fn t(self) -> i64 }`。程序里的 `{…}` 是省略的方法体。

### 6.1 内存和类型安全

| 用例 | 程序要点 | 现状检查器 | 现状 `jrt` | 落地后 |
| :--- | :--- | :--- | :--- | :--- |
| T1 | `impl W<i32> { fn a(self) -> i32 { return self.v } }`；`W<String>.a() + 1` | 接受 | illtyped | `E0339` |
| T2 | 同上方法；`W<f64>.a()` | 接受 | 得 1.5 | `E0339` |
| T3 | 同上方法；`W<heap i64>.a()` | 接受 | `UAF` | `E0339` |
| T4 | §0 的 `dup`；`W<heap i64>.dup()` | 接受 | `DOUBLE_DROP` | `E0339` |
| T4d | 同 T4 方法；`W<i32>.dup()` | 接受 | 得 2 | 接受，得 2 |
| T4e | `impl<T> W<T>` 里 `val x: T = self.v; val y: T = self.v` | `E0211` | — | `E0211` |
| T5 | `impl W<heap i64>` 里 `val a: heap i64 = self.v; val b: heap i64 = self.v`；`W<heap i64>` | 接受 | `DOUBLE_DROP` | `E0211` |
| T6 | `impl<X> W<X>`（形参改名 `X != T`）里 `val a: X = self.v; val b: X = self.v`；`W<heap i64>` | 接受 | `DOUBLE_DROP` | `E0211` |
| T7 | `impl<A: TrivialCopy, B> Pr<B, A>` 里 `val x: B = self.a; val y: B = self.a`；`Pr<heap i64, i32>` | 接受 | `DOUBLE_DROP` | `E0211` |
| T8 | `impl W<[]i64> { fn bad(mut self) { val arr = new stack [n]i64 { fill: 99 }; self.v = arr } }` | 接受 | `STALE_REF` | `E0203` |
| O1 | `impl W<i32> { fn a(mut self) { self.v = 1 } }` + `impl W<u8> { fn a(self) {} }`；`val w: W<i32>` 调 `w.a()` | 接受 | — | `E0106` |
| O2 | `impl W<i32> { fn pick(self, a: []i64, b: []i64) -> []i64 { return a } }` + `impl W<u8> { fn pick(…) -> []i64 { return b } }`；返回 `w.pick(local_stack, ext)` | 接受（只有前一个 `impl` 时报 `E0207`） | 得 1（运行期也走后写的方法，未复现 `STALE_REF`，见附录 C） | `E0207` |

### 6.2 适用性

| 用例 | 程序要点 | 现状检查器 | 现状 `jrt` | 落地后 |
| :--- | :--- | :--- | :--- | :--- |
| A1 | `impl W<i32> { fn a }`；`W<i32>.a()` | 接受 | 得 1 | 接受，得 1 |
| A2 | 同上；`W<u8>.a()` | 接受 | 得 1 | `E0339` |
| A5 | 同上；`fn g<T>(w: W<T>) { w.a() }` | 接受 | 得 1 | `E0339`（定义处） |
| A6 | `impl W<i32> { fn a(self) -> i32 { return self.v } }`；`W<i32>` | 接受 | 通过 | 接受 |
| A7 | `impl W<i32> { fn a(self) -> bool { return self.v } }` | `E0345` | — | `E0345` |
| A8 | `impl W<i32>` 内 `sizeof<i32>()`；`W<i32>` | 接受 | 得 4 | 接受，得 4 |
| A9 | 同上；`W<u8>` | 接受 | 得 1 | `E0339` |
| A11 | `struct X { b: u8 }`，`impl W<X>` 内 `sizeof<X>()`；`W<X>` | 接受 | 得 1 | 接受，得 1 |
| A12 | 同上；`W<i64>` | 接受 | 得 8 | `E0339` |
| I1 | `impl<T> W<T> { fn a }` + `impl W<i32> { fn b }`；`W<i32>` 调两者 | 接受 | 得 3 | 接受，得 3 |
| I2 | 同上；`W<u8>.b()` | 接受 | 得 2 | `E0339` |
| I4 | `impl W<i32> { fn a }`；`heap W<i32>.a()` | 接受 | 得 1 | 接受，得 1 |
| I5 | `impl W<u8>` 内 `sizeof<u8>()`；`val w = W { v: 1 }; w.a()` | 接受 | 得 8 | `E0339`（字面量不反推） |
| H1 | `enum O<T>`，`impl O<i32> { fn a }`；`O<u8>.a()` | 接受 | 得 1 | `E0339` |

### 6.3 目标形态

| 用例 | 程序要点 | 现状检查器 | 现状 `jrt` | 落地后 |
| :--- | :--- | :--- | :--- | :--- |
| B1 | `impl<X> Pr<i32, X>` 内 `sizeof<X>()`；`Pr<i32, u8>` | 接受 | 得 4 | 接受，得 1 |
| B2 | 同上；`Pr<u8, u8>` | 接受 | 得 1 | `E0339` |
| B3 | `impl<T> Pr<T, T>`；`Pr<i32, u8>` | 接受 | 得 4 | `E0339` |
| B4 | 同上；`Pr<i32, i32>` | 接受 | 得 4 | 接受，得 4 |
| B5 | `impl<X, Y> Pr<Y, X>` 内 `sizeof<X>()`；`Pr<i64, u8>` | 接受 | 得 8 | 接受，得 1 |
| B6 | `impl<T> W<W<T>>` 内 `sizeof<T>()`；`W<W<u8>>` | 接受 | 得 8 | 接受，得 1 |
| B7 | 同上；`W<u8>` | 接受 | 得 1 | `E0339` |
| B8 | `impl<T> W<[2]T>` 内 `sizeof<T>()`；`W<[2]u8>` | 接受 | 得 2 | 接受，得 1 |
| B9 | `impl<U> W<i32>` 内 `sizeof<U>()` | 接受 | 得 4 | `E0516` |
| B10 | `struct S`，`impl<U> S` 内 `sizeof<U>()` | 接受 | illtyped | `E0516` |
| B11 | `impl<T: It> W<T.Item>` | 接受 | 通过 | `E0516` |
| B12 | `struct A<T, const N: isize>`，`impl A<i32, 3> { fn x }`；`A<i32, 3>` | 接受 | 得 1 | 接受，得 1 |
| B13 | 同上；`A<i32, 4>` | 接受 | 得 1 | `E0339` |
| A10 | `impl W<T>`（未声明 `T`）内 `sizeof<T>()` | `E0340` | — | `E0516` |
| A13 | `impl W { fn a }`，`W<u8>.a()` | 接受 | 得 1 | `E0516` |
| B15 | `impl W { fn a(self) -> T { return self.v } }` | 接受 | 得 1 | `E0516` |
| C8b | `impl<T> Tr for T` | 接受 | 通过 | `E0516` |
| P1 | `fn g<U>(p: Pr<i32, U>) { p.x() }`，B1 的方法，`U := u8` | 接受 | 得 4 | 接受，得 1 |
| P2 | `fn g<A, B>(p: Pr<A, B>) { p.x() }` | 接受 | 得 1 | `E0339`（定义处） |

### 6.4 不相交

| 用例 | 程序要点 | 现状检查器 | 现状 `jrt` | 落地后 |
| :--- | :--- | :--- | :--- | :--- |
| A3a | `impl W<i32> { fn a→1 }` + `impl W<u8> { fn a→2 }`；`W<i32>` | 接受 | 得 2 | 接受，得 1 |
| A3b | 同上；`W<u8>` | 接受 | 得 2 | 接受，得 2 |
| A3c | 同上，但 `W<u8>.a` 返回 `bool`；`W<i32>` | `E0345` | — | 接受，得 1 |
| A4 | `impl<T> W<T> { fn a→1 }` + `impl W<i32> { fn a→2 }` | 接受 | 得 2 | `E0317` |
| A4r | 同上，换声明序 | 接受 | 得 1 | `E0317` |
| C3 | `impl Tr for Vec<i64>` + `impl Tr for Vec<u8>` | `E0317` | — | 接受，`Vec<u8>` 得 2 |
| C4 | `impl Tr for W<i64>` + `impl Tr for W<u8>` | `E0317` | — | 接受，`W<u8>` 得 2 |
| C7 | `impl<T> Tr for W<T>` + `impl Tr for W<i64>` | `E0317` | — | `E0317` |
| C11 | `impl Tr for W<i64> { type I = i64 … }` + `impl Tr for W<u8> { type I = bool … }` | `E0317`、`E0345` | — | 接受 |
| C13 | `impl W<isize> { fn a }` + `impl W<i64> { fn a }` | 接受 | 得 2 | `E0317`（IT-6） |
| C14 | `impl Tr for isize` + `impl Tr for i64` | 接受 | 得 2 | `E0317`（IT-6） |
| C15 | `type I = i32`，`impl W<i32> { fn a }` + `impl W<I> { fn a }` | 接受 | 得 2 | `E0317` |
| E1 | `impl W<i32>` 和 `impl W<u8>` 各写 `@operator("+")` | `E0317` | — | 接受 |
| G3 | `impl<T: SignedInt> W<T> { fn a }` + `impl<T: UnsignedInt> W<T> { fn a }` | `E0515` | — | `E0317` |

### 6.5 动态分派和约束

| 用例 | 程序要点 | 现状检查器 | 现状 `jrt` | 落地后 |
| :--- | :--- | :--- | :--- | :--- |
| C1 | `impl Tr for Vec<i64>`；`Vec<i64>.t()` | 接受 | 得 1 | 接受，得 1 |
| C2 | 同上；`Vec<u8>.t()` | 接受 | 得 1 | `E0339` |
| C5 | `impl Tr for W<i64>`；`g<T: Tr>(W<u8>)` | 接受 | 得 1 | `E0515` |
| C6 | 同上；`W<u8>` 擦除为 `dyn Tr` | 接受 | 得 1 | `E0512` |
| H2 | 同上；`W<i64>` 擦除为 `dyn Tr` | 接受 | 得 1 | 接受，得 1 |
| C10d | `impl Tr for i64`；`i64.t()` | 接受 | 得 1 | 接受，得 1 |
| C10e | 同上；`g<T: Tr>(u8)` | `E0515` | — | `E0515` |
| I3 | `impl<T> Tr for Vec<T>`；`Vec<u8>.t()` | 接受 | 得 1 | 接受，得 1 |

### 6.6 析构、相等、契约、关联函数

| 用例 | 程序要点 | 现状检查器 | 现状 `jrt` | 落地后 |
| :--- | :--- | :--- | :--- | :--- |
| D1b | `impl W<i64> { pub fn drop(own self) { assert(false) } }`；`W<u8>` 离开作用域 | 接受 | `assert` 失败 | `E0517` |
| D3c | 同上；`g<T>(own w: W<T>)`，`T := u8` | 接受 | `assert` 失败 | `E0517` |
| D4b | `impl W<i64>`、`impl W<u8>` 各写 `drop` | 接受 | 调错钩子 | `E0517` |
| C12b | `impl Eq for W<i64> { eq→false }`；`W<u8> == W<u8>` | 接受 | `assert` 失败 | 拒绝（IT-8，码随现行 `==` 规则） |
| C12c | 同上；`W<i64> == W<i64>` 得 `false` | 接受 | 通过 | 接受，通过 |
| R1 | `impl W<i32> { fn a(…) requires n > 0 }` + `impl W<u8> { fn a(…) }`；`W<i32>.a(-1)` | 接受 | 通过（契约丢失） | 接受，`CONTRACT_VIOLATION` |
| R2 | 只有前一个 `impl`；`W<i32>.a(-1)` | 接受 | `CONTRACT_VIOLATION` | 同左 |
| S1 | `impl W<i32> { fn mk() -> W<i32> }`；`val w: W<i32> = W.mk()` | 接受 | 通过 | 接受 |
| S2 | 同上；`val w: W<u8> = W.mk()` | `E0345` | — | `E0345` |
| S3 | `impl W<i32> { fn mk() -> i64 }` + `impl W<u8> { fn mk() -> i64 }`；`W.mk()` | 接受 | 得 2 | `E0518` |

### 6.7 同名成员与空块盖章（裁定项 2）

| 用例 | 程序要点 | 现状检查器 | 现状 `jrt` | 落地后（按裁定） |
| :--- | :--- | :--- | :--- | :--- |
| M1 | `impl A for S { fn m→1 }` + `impl B for S { fn m→2 }`；`g<T: A>(s)` | 接受 | 得 2 | `E0317` |
| M2 | `impl S { fn m→1 }` + `impl A for S { fn m→2 }`；`s.m()` | 接受 | 得 2 | `E0317` |
| C16 | `impl W<u8> { fn t(self) -> i64 { return 1 } }` + `impl Tr for W<i32> {}`（空块盖章，固有目标不涵盖 `W<i32>`） | 接受 | 得 1 | `E0511` |
| D1 | `trait A { fn m→1 }`、`trait B { fn m→2 }` 都有默认体；`impl A for S {}` + `impl B for S {}`；`g<T: A>(s)` | 接受 | 得 2（换声明序得 1） | `E0317` |
| D2 | A 有默认体，B 抽象；`impl A for S {}` + `impl B for S { fn m→2 }`；`g<T: A>(s)` | 接受 | 得 2 | `E0317` |
| D3a | `impl S { fn m→2 }` + `impl A for S {}`，A 的 `m` 有默认体→1；`s.m()` | 接受 | 得 1（换声明序得 2） | 接受，得 2 |
| D3b | 同上；`g<T: A>(s)` | 接受 | 得 1 | 接受，得 2 |
| D3d | 同上，但 A 的 `m` 抽象；`g<T: A>(s)` | 接受 | 得 2 | 接受，得 2 |
| D4 | `impl W<u8> { fn t }` + `impl Tr for W<i32> { fn u }`，`Tr` 要求 `t`、`u` | 接受 | `w.u()` 得 2 | `E0511` |
| D6 | `trait A { fn q(self) -> i64; fn m(self) -> i64 { return self.q() } }`；`impl A for W<i32> { q→1 }` + `impl A for W<u8> { q→2 }`；`W<i32>.m()` | `E0348`、`E0317` | — | 接受，得 1 |

### 6.8 与其他缺陷的边界

下面这些用例现在 illtyped，根因是 R8-B2、R8-B3，不靠本提案解决，但规则要覆盖：

| 用例 | 程序要点 | 现状 | 落地后（要等 R8 修复） |
| :--- | :--- | :--- | :--- |
| E3 | `impl W<i32>` 写 `@operator("+")`；`W<i32> + W<i32>` | 接受，illtyped | 接受，得 1 |
| E2 | 同上；`W<u8> + W<u8>` | 接受，illtyped | `E0339` |
| G2 | `impl<T: Int> W<T> { fn a }`；`W<i32>.a()` | 接受，illtyped | 接受，得 1 |

### 6.9 不在本提案范围

| 用例 | 现状 | 处理 |
| :--- | :--- | :--- |
| C10a–C10c：`impl Tr for [2]i32`、`[]i32`、`(i32, i32)` 的方法调用 | `E0348`、`E0339` | next/10 §1 明文允许切片目标，属于规范与编译器不一致，单独登记。IT-1 和 IT-2 的规则已经能覆盖 |
| Q1、Q2：泛型 trait（`trait Cv<T>`） | Q1 illtyped；Q2 `E0511` | 现行规范卷和 `library/builtin` 没有泛型 trait。多实参实现涉及重载，另开提案；在那之前同一 trait 头按 IT-4(b) 判定 |
| `<T: i32 \| u8>` 下对 `W<T>` 按候选集分别匹配 `impl` | 未测 | 不支持，按 IT-2 第 3 条报 `E0339` |

---

## 7. 落地触点清单

### 7.1 规范与真值源

| 位置 | 改动 |
| :--- | :--- |
| next/01 新增 §1.5 | 写入 IT-1～IT-9 |
| next/01 §1.1 | 关联类型归一的“唯一”引用 IT-4；“实现绑定”的目标引用 IT-1 |
| next/01 §1.1 第 4 条、§2.1 | `E0515`、`E0512` 按实例判定 |
| next/01 §1.2 | `@operator` 的“同一目标类型”按 IT-4(c)；自动合成和成组规则加 IT-8 |
| next/01 §2.2、§3.3 | 虚表和见证表按实例（IT-9） |
| core/02 §3.4 | 钩子位置限制（IT-7） |
| next/10 §1 | 交叉引用 IT-2 |
| surface/02 | `.jn` / `.jni` 的 `impl` 配对按目标模式，不只按类型头 |
| next/00 附录 A | 文法不变；给 `ImplDecl` 加注释，指向 next/01 §1.5 |
| next/08 | 登记 `E0516_IMPL_TARGET_MALFORMED`、`E0517_DROP_ON_SPECIALIZED_IMPL`、`E0518_AMBIGUOUS_ASSOC_FN_CALL`；扩写 `E0317`（目标相交）、`E0339`（实例不匹配）、`E0512`、`E0515` 的说明；`diag-sync` |

### 7.2 编译器

| 文件 | 改动 |
| :--- | :--- |
| `verify/decl_check.ts` | `idx.*` 改为候选列表；新增目标模式解析、`match`、`unify`；`:2502–2558` 和 `:2666–2691` 走匹配结果；`:6451` 判重复改成合一并提升到包级（含 IT-4(d) 跨 trait / 固有同名方法体 `E0317`）；`:6771` 校验固有 `impl` 目标模式涵盖 trait `impl` 目标模式（`E0511`，不限空块）；计算提供者（IT-4）；IT-1、IT-7、IT-8 的检查；3 个新诊断的文案 |
| `verify/syntax_checker.ts:41` | `.jni` / `.jn` 配对按 `impl` 实体 |
| `hir/desugar.ts:944,964,1001` | `implOwner` 及其 `sigs` / `operators` 键按 `impl` 实体；**`:964` 与 `:1001` 中 `self` 的 `ty` 改为携带 `impl` 目标完整类型实参（`coreType(selfTargetType)`，而非 `args: []`），关闭 T5–T8** |
| `sema/types.ts:519` | `callSig` 按接收者 `CoreType` 匹配候选 `impl` 目标模式，并按 `impl` 目标反解出的实参映射执行 `subst`（而非盲目按 `st.typeParams` 位置代换） |
| `verify/ownership_checker.ts:214,929,963,1646,1743,2171,2430,2443` | `this.impls`（`FlowImpl` 表）、`calleeKey`、方法与算符签名查询按匹配选中的 `impl` 实体唯一定位（关闭 O1、O2） |
| `verify/effect_inferencer.ts:171,298` | `boundCalls` 的代入与具体方法调用按实例匹配选 `impl` |
| `verify/bounds_prover.ts:855` | `requires` / `ensures` 按 `impl` 实体 |
| `module/package.ts:379–421,834` | 门面重导出、`.jni`/`.jn` 合并配对、孤儿检查带目标模式 |
| `backend/js/gen.ts:126,795,839,855` | 删除 `implTypeParamsOf` 的隐式形参路径；同名方法发射不同 JS 名；调用点用注解选 `impl`；`:855` 的默认方法按 `impl` 实体织入，不再覆盖固有方法（D3a、D6） |
| `sema/sema_notes.ts` | `callInst` 增加选中的 `impl` 实体 |
| `runtime/jrt.ts:431,2312,2330,2523` | 方法表支持多个 `impl`；`rt.defineOperator` 补 `impl` 元数；值上字典按目标取（与 R8-B5 同批） |

已评审核实无需改动：`resolve/resolver.ts:502`（只将 `d.typeParams` 绑定进 `ImplDecl` 局部作用域并检查 `d.target` / `d.forType` 名字可见性，不建方法索引）。

### 7.3 语料和门禁

| 位置 | 改动 |
| :--- | :--- |
| `tests/spec_corpus/E0516`、`E0517`、`E0518` | 新增，每码至少一条反例和一条近邻正例 |
| `tests/spec_corpus/E0317`、`E0339`、`E0512`、`E0515` | 补 §6 的用例 |
| `E0345-N34.jn`、`E0346-P2.jn` 和 2 处内联测试 | `impl Gb<T>` 改成 `impl<T> Gb<T>` |
| `tools/soundness_matrix.ts` | 加维度：目标形态 × 接收者匹配与否 × 静态 / 泛型转发 / bound / `dyn` × 所有权类别（含 `heap` 字段）。运行时断言要比较值 |
| `tests/spec_corpus/` | §6 用例全部进语料，并在回测清单登记 |

**语料影响面（实测）：** `compiler/tests` 475 个可解析文件、`library/builtin` + `benchmarks` 23 个可解析文件，真正写特化目标的 `.jn` / `.jni` 是 **0**。内联测试里只有 `tests/builtins/run_tests.ts:115` 一处（`impl MyShow for Vec<i64>`）。`library/` 其余文件暂缓（`MEMORY.md` §1），解析失败的 11 + 32 个文件没有统计。

---

## 8. 实施拆分

| 步骤 | 内容 | 进哪个切片 | 依赖 |
| :--- | :--- | :--- | :--- |
| 1 | §7.1、§7.2、§7.3 全部 | `S2.1b-3` 返工，和 `T-20261104-r8-dict-fix` 同批 | 本提案拍板 |
| 2 | C99 后端的符号改名、单态化按 `impl` 实体取方法 | 阶段 4 C99 后端 | 步骤 1 |

**次序：** 现在实施线要先写 R8 的结构方案。本提案拍板后，结构方案应以“候选 `impl` 表 + 目标匹配”为第一步，字典修复放在后面。否则 R8-B5 要修两遍。

**先写用例：** §6 全部用例先跑红，再实现（AGENTS 铁律 4）。

**如果选方案 N：** 步骤 1 缩小为 `impl` 头检查、`T-20261104-r8-dict-fix` 的矩阵去掉特化维度，并改 next/01 §1.1、next/10 §1。

---

## 9. 回测反查

按[回测清单](../tests/regression_catalog.md) §2：

| 规范位置 | 公理 | 套件 |
| :--- | :--- | :--- |
| next/01 §1.4、§2.1、§4.1、§4.3 | A4、A12、A14（含 K5 J9、J14） | E14、E16、E25、E29 |
| core/01 §1.4（类型兼容） | A4 | E16、E28 |
| core/02 §3.4（析构钩子） | A6、A13 | E9、E14 |
| core/03 §3.6、§3.7（两层摘要） | A4、A12（含 K5 J4、J5、J6） | E14 |
| core/04 §5.1（推导集） | A14（含 K5 J9） | E14、E25 |
| next/08（诊断登记） | 按诊断归属 | E2、E11、E16、E29 |
| next/10（内建登记） | A1、A4、A12 | E9、E16、E25、E26 |
| surface/（表面与蓝图） | — | E4、E8、E12、E13 |

另外跑 `regress --full`、`--catalog`，并加做 4 项变异：把 `match` 改成恒真、把合一改成恒假、去掉 IT-7 检查、还原 `desugar.ts` 中 `self` 的 `args: []`，门禁必须全部转红。这是因为[验收报告](../../../tests/2026-11-03_s2_1b_3_acceptance.md) §15 里门禁 29/29 没有发现回归。

---

## 10. 裁定项（已于 2026-11-04 全部拍板；第 9、10 项为验收报告 §16 退回时新增，第 11 项为 §17 退回时新增）

| # | 问题 | 选项 | 建议 | 拍板结论（2026-11-04） |
| :-: | :--- | :--- | :--- | :--- |
| 1 | 采用哪个方案 | N / D / O / L | **D**。规范已允许具体实例上的 trait `impl`；代价只在编译期；可以和 R8 返工同批。若优先赶 b-3 进度，N 是可逆的备选，但要收回现行规则 | **采纳 D（不相交特化）** |
| 2 | 两个 trait（或固有和 trait）在同一类型上有同名方法体 | (a) `E0317` (b) 固有优先，两 trait 在调用点报歧义 (c) 按 trait 身份分派，新增限定调用语法 | **(a)**。现行文法没有限定调用语法；(a) 最简单，将来放宽不破坏旧程序。代价：两个第三方 trait 同名时要写适配包装。空块盖章（`impl Tr for S {}`）不算第二份方法体 | **采纳 (a)**（写入 IT-4(d)） |
| 3 | 约束不相交（`impl<T: SignedInt>` 和 `impl<T: UnsignedInt>`）是否算不相交 | (a) 不算 (b) 闭合类型集算，trait 约束不算 | **(a)**。先做保守版，有真实需求再放宽。可以用 `<T: Int>` + `__ts_T` 或在方法里分流代替 | **采纳 (a)** |
| 4 | `isize` 和 `i64` 的不相交判定 | (a) 全部目标的并集 (b) 按当前目标 | **(a)**。否则代码换字长才报重叠。代价：`impl Tr for isize` + `impl Tr for i64` 这个 64 位上本就重复的写法被拒绝，而它在 32 位上合法 | **采纳 (a)** |
| 5 | 显式 `Eq` 只写一个实例时，其他实例是否保留自动合成 | (a) 整头关闭 (b) 逐实例保留 | **(a)**。(b) 会让泛型体 `a == b` 依赖实例，等于方案 O | **采纳 (a)** |
| 6 | 泛型类型的裸 `impl W`、未声明的 `impl W<T>` | (a) 拒绝 (b) 当作 `impl<T> W<T>` 的语法糖 | **(a)**。(b) 正是 A9 的成因，且 `impl W<X>` 无法区分形参和类型 | **采纳 (a)** |
| 7 | 实施节奏 | (a) 随 `S2.1b-3` 与 `T-20261104-r8-dict-fix` 同批一步到位 (b) 先做方案 N 再拆切片做方案 D | **(a)**。R8-B5 的字典匹配和本提案的目标匹配是同一段逻辑，同批做免返工两次 | **采纳 (a)** |
| 8 | 固有方法和 trait 默认方法同名，且 `impl` 没有写方法体（D3a、D3b；§6.6 原同名的 `D3b` 已更名 `D3c`） | (a) 固有方法优先，作为 trait 方法的提供者 (b) `E0317` | **(a)**。符合 next/01 §1.4 “已有方法覆盖要求就盖章”；签名不符仍报 `E0511`。选 (b) 的话，给 trait 新增一个默认方法，就可能让下游已有同名固有方法的类型编译失败 | **采纳 (a)**（固有方法优先） |
| 9 | `W<u8>.mk()`、`W<i32>.K` 这类在表达式里给类型头写实参的关联路径（验收报告 §16 R9-M1，2026-11-04 新增） | (a) 不接受，回到 IT-5 (b) 走提案改文法后接受 | **(a)**。IT-5 和文法都写着不接受；实施时新增的解析分支违反铁律 1、3 | **采纳 (a)**：删除解析扩展，`W<u8>.mk()` 解析报 `E0105`；`W.mk()` 按期望类型绑定，多候选不唯一报 `E0518`（用户 2026-11-04） |
| 10 | `impl<X, Y> Pr<Y, X>` 这类换序目标上能否写 `drop`（验收报告 §16.6，2026-11-04 新增） | (a) 接受，IT-7 改为“每个实参都是互不相同的 `impl` 形参，不要求顺序” (b) 拒绝，要求直列 | **(a)**。换序目标覆盖全部实例，不破坏 IT-7 的理由 | **采纳 (a)**：去掉“直列”，next/01 §1.5 IT-7、core/02 §3.4 第 10 条、本提案 IT-7 同批改措辞（用户 2026-11-04） |
| 11 | trait `impl` 提供的关联函数能否走 `P.mk()` / `W.mk()` 静态路径（验收报告 §17 R10-M3，2026-11-04 新增） | (a) 不能，只能经约束/接收者分派 (b) 能，与固有 `impl` 同一条 IT-5 路径 | **(b)**。R9 实施时新增的 trait 排斥是规范外硬编码；IT-5 的候选筛选、期望类型绑定、E0518/E0345/E0348 语义在两类 impl 上完全一致 | **采纳 (b)**：`P.mk()`/`W.mk()` 候选含固有与 trait `impl` 提供者（viaDefault 默认体除外，仍 `E0348`）；固有 + trait 同名函数体按 IT-4(d) `E0317`；next/01 §1.5 IT-5 同批改（用户 2026-11-04） |

---

## 附录 A：拍板结论（2026-11-04）

用户于 2026-11-04 审阅四个候选方案（N / D / O / L）的代价与收益对比及独立评审意见后，裁定**全部按建议执行**：

1. **方案选择**：采纳 **方案 D（不相交特化）**，不做重叠特化（方案 O）和布局特化（方案 L）。
2. **细则裁定（§10 第 2–6 项）**：
   - 第 2 项选 **(a)**：同一类型头下可合一目标上的不同 trait `impl`（或固有 `impl` 与 trait `impl`）存在同名方法体时报 `E0317`；空块盖章 `impl Tr for τ {}` 不算第二份方法体，但所依赖的固有 `impl` 目标模式必须单向涵盖 `τ`（否则报 `E0511`）。
   - 第 3 项选 **(a)**：类型约束与类型集约束不参与不相交合一判定（`impl<T: SignedInt> W<T>` 与 `impl<T: UnsignedInt> W<T>` 同名成员报 `E0317`）。
   - 第 4 项选 **(a)**：`isize`/`usize` 的不相交合一判定按全部支持目标字长并集处理（`isize` 与 `i32`、`i64` 均算可合一，`usize` 与 `u32`、`u64` 均算可合一）。
   - 第 5 项选 **(a)**：只要对泛型类型 `H` 的任一实例显式实现了 `Eq`（或 `@operator("==")`），`H` 的全部实例整头关闭自动合成 `Eq` 与 `Hash`（IT-8）。
   - 第 6 项选 **(a)**：泛型类型头裸写 `impl W` 或使用未声明形参 `impl W<T>` 静态报 `E0516`（IT-1(b)/(e)）。
3. **第 8 项（定点复核新增，用户同日单独裁定）**：选 **(a)**：固有方法和 trait 默认方法同名，且 `impl` 没有写方法体时，固有方法优先，作为 trait 方法的提供者（IT-4）；签名不符报 `E0511`。
4. **实施节奏（§10 第 7 项）**：采纳 **(a)**，将本提案步骤 1（含独立评审发现的 `desugar.ts`、`sema/types.ts`、`ownership_checker.ts` 触点）与 [`T-20261104-r8-dict-fix`](../../../handoff/T-20261104-r8-dict-fix.md) 同批在 `S2.1b-3` 落地。

---

## 附录 B：独立评审（2026-11-04）

> **评审 Agent**：`antigravity`（独立于提案作者 `claude-acceptance`，符合 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 2 步）。
> **实测基线**：`7f3afc4`（编译器代码与 `500b138` / `ae7ff3d` 相同），使用 `parseSource` + `checkModule` + `load` + `driveRet` 实测验证。
> **评审结论**：**方案选型与形式化推演（SP-1～SP-5）成立**；实测发现 `v1` 漏列了 HIR 脱糖与所有权/视图检查层的 **2 处 Blocker 级 L0 触点（对应 6 个新内存/借用违例探针 T5–T8、O1–O2）** 与 **1 处 Major 级空块盖章缺口（C16）**。上述发现已于 `v1.1` 直接并入正文（见 B.4 对账表），提案已闭环，具备同批实施条件。

### B.1 四个方案的代价与收益复核

| 方案 | 复核结论 | 核心依据 |
| :--- | :--- | :--- |
| **N 禁止特化** | 不推荐（仅作退路） | 虽编译器改动最小，但需撤回 `next/01 §1.1` 与 `next/10 §1` 已明文承诺的 `impl MyTrait for Vec<i64>`，迫使用户写包装类型手写转发；且**即使选 N，B.2 的 T6/T7（形参改名与换序导致 `DOUBLE_DROP`）依然存在，不能免修 HIR `self` 实参传递**。 |
| **D 不相交特化** | **推荐采纳** | 保留并闭合现行规范能力；由 SP-2 与 SP-3 保证静态分派在定义处唯一确定，**零运行期开销、零字典 ABI 变更、100% 保持定义处检查**；且目标匹配逻辑与 `T-20261104-r8-dict-fix`（R8-B5）完全同源。 |
| **O 重叠特化** | 明确排除 | 在 Debug 字典传递模式下，`JnTypeDict` 十元组不含固有方法表；若允许 `impl<T> W<T>` 与 `impl W<i32>` 同名重叠，要么泛型内外调同一方法得到不同结果，要么必须破坏字典 ABI 并推翻 `FlowImpl`、`EffectSummary`、`requires/ensures` 的定义处封闭检查。按特征分流已有 `@spin if T is …` 与 `<T: A \| B>` 正交承接。 |
| **L 布局特化** | 明确排除 | 破坏名义类型的字段确定性、特征自动推导与 `Vec<gc T>` 同构指针擦除，与“定义处 100% 检查”根本冲突。 |

### B.2 评审发现项（Blocker / Major / Minor）

#### R-B1（Blocker）：`desugar.ts` 丢弃 `impl` 目标实参，导致特化、改名、换序 `impl` 体内所有权与视图检查失灵（T5–T8）

- **代码根因**：`compiler/src/hir/desugar.ts:964`（`registerSig`）与 `:1001`（`pushFn`）将 `self` 参数的 `CoreType` 硬编码为 `{ kind: "name", name: owner, args: [] }`，丢弃了 `impl` 目标上的全部类型实参。
- **连锁后果**：`compiler/src/sema/types.ts:94` 的 `fieldType(model, self.ty, field)` 拿到空的 `cur.args = []`，无法将结构体字段类型从声明形参 `T` 代换为 `impl` 目标实参：
  1. **特化目标 `impl W<heap i64>`（T5）**：`self.v` 保持未代换的 `{ kind: "name", name: "T", args: [] }`，而该 `impl` 无类型形参（`curTypeParams` 为空），`storageClass` 将 `self.v` 判为 `"trivial"`！体内写 `val a: heap i64 = self.v; val b: heap i64 = self.v` **检查器 0 诊断放行，`jrt` 报 `DOUBLE_DROP`**（写两次 `take(own self.v)` 则报 `READ_MOVED`）。
  2. **形参改名 `struct W<T>` + `impl<X> W<X>`（T6，方案 N 下亦触发）**：`curTypeParams` 只有 `"X"`，而 `self.v` 定型为 `"T"`，同样被判为 `"trivial"`，**检查器 0 诊断放行，`jrt` 报 `DOUBLE_DROP`**。
  3. **形参换序 `struct Pr<A, B>` + `impl<A: TrivialCopy, B> Pr<B, A>`（T7，方案 N 下亦触发）**：`self.a` 的实际类型是 `B`（无约束），但因未代换而保持结构体原形参名 `A`，在 `curTypeParams` 中查到 `A: TrivialCopy` 并放行按位复制，以 `Pr<heap i64, i32>` 调用时**检查器 0 诊断放行，`jrt` 报 `DOUBLE_DROP`**。
  4. **特化视图目标 `impl W<[]i64>`（T8）**：`self.v` 未代换为 `[]i64`，`isView` 判为 `false`；体内把 `new stack [n]i64` 局部切片赋给 `mut self.v` **检查器 0 诊断（漏报 `E0203`），`jrt` 报 `STALE_REF`**。
- **修复要求**：`desugar.ts:964,1001` 中 `self` 的 `ty` 必须传入 `coreType(selfTargetType)`（携带 `impl` 目标完整类型实参）。

#### R-B2（Blocker）：§7.2 漏列 `sema/types.ts` 与 `verify/ownership_checker.ts`，不相交 `impl` 同名方法覆盖 `FnSig` 与 `FlowImpl`（O1–O2）

- **代码根因**：`v1` §7.2 列出了 `desugar.ts:944`，但未列出下游消费 `DesugarResult.sigs`、`DesugarResult.operators` 与 `FlowImpl` 的 `sema/types.ts:519`（`callSig`）和 `verify/ownership_checker.ts:214,929,963,1646,1743,2171,2430,2443`。
- **实测后果**：
  1. **`mut self` 被覆盖（O1）**：`impl W<i32> { fn a(mut self) { self.v = 1 } }` 后接 `impl W<u8> { fn a(self) {} }`，后者将 `sigs["W.a"]` 的 `self` 覆盖为只读；对不可变绑定 `val w: W<i32>` 调用 `w.a()` **检查器 0 诊断（漏报 `E0106`）**。
  2. **`FlowImpl` 被覆盖（O2）**：`impl W<i32> { fn pick(self, a: []i64, b: []i64) -> []i64 { return a } }`（`FlowImpl.ret = {"in:a"}`）后接 `impl W<u8> { fn pick(…) -> []i64 { return b } }`（`FlowImpl.ret = {"in:b"}`），后者覆盖 `this.impls["W.pick"]`；函数中对 `W<i32>` 调用 `return w.pick(local_stack, ext)` **检查器 0 诊断（漏报 `E0207`），运行期返回悬垂栈切片**。
- **修复要求**：`sema/types.ts` 的 `callSig` 与 `ownership_checker.ts` 的 `calleeKey` / `this.impls` / 算符签名查询必须按匹配到的 `impl` 实体唯一定位，且 `callSig` 的 `substEnv` 须按 `impl` 目标模式匹配结果构造（而非按 `st.typeParams` 位置对应）。

#### R-M1（Major）：空块盖章 `impl Tr for τ {}` 的固有方法覆盖未检查目标模式涵盖关系（C16）

- **代码根因**：`decl_check.ts:6771` 在检查 `impl Tr for W<i32> {}` 是否由固有方法覆盖抽象方法 `t` 时，仅查 `idx.methods.get("W.t")`。
- **后果**：若包内只有 `impl W<u8> { fn t(self) -> i64 { return 1 } }`，则 `impl Tr for W<i32> {}` 在定义处被检查器放行，而 `W<i32>` 实际上并没有 `t` 的实现。
- **修复要求**：当 `impl<Ps> Tr for τ {}` 依赖固有方法覆盖 trait 抽象方法时，必须要求该固有 `impl` 的目标模式 $P$ 单向涵盖 $\tau$（将 `Ps` 视为刚性常量时 `match(P, τ)` 成功），否则报 `E0511`。

#### R-m1（Minor）：变异门禁需覆盖 R-B1

- §9 的变异测试清单增加第 4 项：“还原 `desugar.ts` 中 `self` 的 `args: []`，门禁必须转红（由 T5–T8 检出）”。

### B.3 附录 B 指定核对项结论

1. **SP-3（匹配在代换下稳定）的推导核对**：
   - **结论：成立（在采纳裁定项 2(a) 即 IT-4(d) 后无条件成立）。**
   - 推导核验：在泛型上下文中，外层类型形参在 `τ` 中作为刚性常量参与单向匹配 `match(P, τ)`。若 `match(P, τ) = θ` 成功，则结构归纳（含 IT-2 第 4 条非线性目标相等约束）保证对任意将外层刚性形参替换为具体类型的代换 $\sigma$，必有 $\sigma(\tau) = (\sigma \circ \theta)(P)$，故 `match(P, σ(τ)) = σ ∘ θ`。又若存在另一同成员名 `impl` 的目标模式 $Q$（改名无公共变量）满足 `match(Q, σ(τ)) = η`，则 $\sigma(\tau)$ 是 $P$ 与 $Q$ 的公共实例，$P$ 与 $Q$ 必可一阶合一，已被 IT-4(a)–(d) 在声明处以 `E0317` 静态拒绝。
   - 注意点：`v1` 的 IT-4 仅写了 (a) 两固有 `impl` 与 (b) 同一 trait 的两 `impl`；若允许固有 `impl<T> W<T> { fn m }` 与 `impl Tr for W<i32> { fn m }` 共存，则在 `W<i32>.m()` 上会产生跨固有/trait 歧义。裁定项 2 选 (a) 并写入 IT-4(d) 后，该缺口完全闭合。
2. **SP-5（不相交判定是包内的）的前提核对**：
   - **结论：成立。**
   - 前提核验：Jenny 的包级孤儿规则（`next/01 §1.1` / `E0513`）只按目标类型的**最外层类型头 `H`**（而非内部类型实参）与 `Tr` 判定属主包——`impl Tr for H<…>` 只能写在 `ownerPkg(Tr)` 或 `ownerPkg(H)` 内（即使内部实参含本包类型 `S`，在第三包写 `impl OtherTrait for Vec<S>` 仍因 `Vec` 属 `<builtin>`、`OtherTrait` 属外包而被 `E0513` 拦截）。同时，任何 `impl Tr for H<…>` 必须在源码中同时引用 `Tr` 与 `H`；由包依赖无环（`E0502`），当 `ownerPkg(Tr) != ownerPkg(H)` 时，至多只有一个包（依赖另一方的那个包）能同时引用 `Tr` 与 `H`。因此同一 `(Tr, H)` 的全部 `impl` 必然位于同一个包内，无需链接期跨包全局合一检查。
   - 实现要求：`decl_check.ts:6451` 的 `seenTraitImpls` / `seenOperators` 及固有同名方法合一检查须从当前单文件循环提升到包级（跨同包全部模块与配对 `.jni`）。
3. **§7.2 遗漏触点与 `resolve/resolver.ts:502` 核对**：
   - `resolve/resolver.ts:502`：**已核实无需改动**。该处仅将 `d.typeParams` 绑定到 `ImplDecl` 局部作用域并校验 `d.target` / `d.forType` 内的标识符在类型命名空间可见，不维护按类型头的方法表。
   - 遗漏触点：已找出 `sema/types.ts:519`、`verify/ownership_checker.ts:214,929,963,1646,1743,2171,2430,2443`、`hir/desugar.ts:964,1001` 与 `verify/decl_check.ts:6771`，均已补入 §7.2。

### B.4 `v1.1` 评审修订对账表

| 评审项 | 级别 | `v1.1` 修订落点 | 状态 |
| :---: | :---: | :--- | :---: |
| **R-B1** | Blocker | §1.2 与 §6.1 新增实测反例 T5–T8；§1.3 与 §7.2 明确 `hir/desugar.ts:964,1001` 中 `self` 的 `ty` 改为 `coreType(selfTargetType)`（携带 `impl` 目标完整实参） | ✅ 已并入 |
| **R-B2** | Blocker | §1.2 与 §6.1 新增实测反例 O1–O2；§7.2 新增 `sema/types.ts:519` 与 `verify/ownership_checker.ts` 触点，按匹配的 `impl` 实体隔离 `FnSig` 与 `FlowImpl` | ✅ 已并入 |
| **R-M1** | Major | §4 IT-4(d)、§6.7 C16 与 §7.2 `decl_check.ts:6771` 补齐空块盖章 `impl Tr for τ {}` 对固有 `impl` 目标模式的涵盖（subsumption）检查（`E0511`） | ✅ 已并入 |
| **R-m1** | Minor | §9 变异清单新增第 4 项（还原 `desugar.ts` 中 `self` 的 `args: []` 须转红） | ✅ 已并入 |
| **拍板结论** | — | §10 与附录 A 记录用户对 1–7 项的全部拍板结论（全部按建议采纳方案 D 并与 `T-20261104-r8-dict-fix` 同批落地） | ✅ 已并入 |

---

## 附录 C：定点复核（2026-11-04，`v1.2`）

> **复核 Agent**：`claude-acceptance`（提案作者）。基线 `1362a90`，编译器与 `500b138` 相同。只复核 `v1.1` 的新增内容；本附录是作者复核，新增规则还没有经过独立评审。

**评审实测的复现结果：**

| 用例 | 评审结论 | 复现 |
| :--- | :--- | :--- |
| T5、T6、T7 | 接受，`DOUBLE_DROP` | 成立 |
| T8 | 接受，`STALE_REF` | 成立 |
| O1 | 接受，漏报 `E0106` | 成立 |
| O2 | 接受，漏报 `E0207`，`STALE_REF` | **检查器部分成立**（只有前一个 `impl` 时报 `E0207`）。**运行期未复现：** 按 §6.1 的写法得 1，因为运行期也走后写的方法，返回的是 `ext`。修复不受影响：落地后选中前一个方法，报 `E0207` |
| C16 | 接受 | 成立 |
| 代码位置 `desugar.ts:964,1001`、`types.ts:94,519`、`decl_check.ts:6771`、`ownership_checker.ts:214,1646` | — | 抽查都对得上 |

**对账：**

| 编号 | 级别 | 发现 | 处理 |
| :--- | :--- | :--- | :--- |
| C-M1 | Major | IT-4(d) 只看写出的方法体，漏了默认方法。D1、D2 在 `v1.1` 下仍被接受，`g<T: A>` 调到 `B.m`，SP-2 的唯一性不成立，SP-3 “无条件成立”的结论也随之不成立 | 引入“提供者”，修订 IT-4(d) 和 SP-2。这是第 2 项裁定 (a) 的直接推论 |
| C-M2 | Major | 固有方法和默认方法同名时，结果取决于声明序（D3a 得 1，换序得 2）。规范没有写谁优先 | 新增 §10 第 8 项，用户同日裁定选 (a)，固有方法优先 |
| C-M3 | Major | `E0511` 的涵盖检查只写了空块，非空的 trait `impl` 走同一段代码，有同样的缺口（D4） | 拆出 IT-4(e)，不限空块 |
| C-m1 | Minor | O2 的运行期结论未复现 | §6.1 改为实测值 |
| C-m2 | Minor | 正文引用不存在的 B.5；有 2 处繁体字；§5 还留着“待评审核对” | 已改 |

**未解决的流程项，留给用户：** `antigravity` 没有登记到 [`agent_collaboration.md`](../../../rules/agent_collaboration.md) §1；`AGENTS.md` 新增的提交格式还没有同步到 [`git_commit.md`](../../../rules/git_commit.md) §1。
