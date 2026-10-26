# vNext 纸面推演 · 19：内存对象模型收口裁定推演（2026-10-26）

> **推演对象**：按 [收口裁定单](../../../plan/archive/memory_closure_decisions.md) K1–K4 与 S1–S6 改写后的 next/01 §1 / §2.1 / §4.1、next/00 §1.7.1、next/04 第 48 条、next/03 §8.5 / 附录 B、core/00 §4.1、core/02 §1、next/05 §2.2、next/08。
> **范围**：保守假设下的典型泛型容器与算法；三种 `dyn` 的计数与析构；双 arena 宿主的改写路径；`E0215` 维持全禁后的遍历写法。
> **结论**：**0 🔴 / 1 🟠 / 0 🟡**。19/D-1 🟠 已在同批修订（next/01 §4.1 第 4 条），复推通过。

---

## 1. K1：泛型形参

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `fn dup<T>(x: T) -> (T, T) { val y = x … }` | 无约束 → 保守按 `UniqueMove` → `val y = x` 报 `E0211` | ✅ |
| 2 | `fn dup<T: TrivialCopy>(x: T) -> (T, T)` | 约束放行按位复制；`dup<Vec<i32>>` 实例化时约束不满足，报在实例化点 | ✅ |
| 3 | `fn dup<T: SharedValue>(x: T)`，`dup<String>` / `dup<gc Node>` | 复制即 `retain`；`gc` 按统一引用计数 `rc++` | ✅ |
| 4 | 标准库 `Vec<T>.push(own elem: T)` | `own` 移交在保守假设下照常；`@spin if T is SharedValue` 分支按收窄后的特征处理 | ✅ 容器实现不受影响 |
| 5 | `fn swap<T>(mut a: T, mut b: T)` 用 `own` 交换 | 只有移交，无复制 → 合法 | ✅ |
| 6 | `fn post<T>(own v: T)` 内调用 `ctx.spawn` 投递含 `v` 的任务 | 保守 `¬Send` → 帧不满足 `Send` → `E0704`；写 `<T: Send>` 后放行 | ✅ |
| 7 | 泛型 arena 工具 `fn put<T>(mut a: BumpArena, own v: T) -> arena T { return new arena(mut a) own v }` | **初稿**：第 1 条把 `MayContainStrongGc` 列入保守假设、第 4 条写“实例化处不新增诊断”，于是 `ArenaStorable(T)` 在定义处恒为假，泛型 arena 工具无法定义；同理带钩子的泛型类型会在定义处被 `E0213` 全部拒绝，与 next/04 §6.4、next/00 §1.7.1、next/03 §11 第 3 条已落地的“实例化后再检查”冲突 → **19/D-1 🟠**。**修订后**：所有权操作定义处保守、实例化处不新增诊断；类型良构谓词（`ArenaStorable`、组合矩阵、`E0213`、约束满足）推迟到实例化后检查 → `put<i64>` 合法，`put<String>` 在实例化点报 `E0327` | ✅（修订后） |
| 8 | 泛型 `struct MyBox<T> { v: T }` 定义 `drop` 钩子 | 定义处合法；`MyBox<gc Node>` 实例化后满足 `MayContainStrongGc` → `E0213`（GC-15a） | ✅ 与 GC-15a 一致 |

## 2. K2：`dyn`

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `shared(mutex) dyn Logger` | `E0304`（第 1 条，`dyn` 内层仅限 `heap` / `gc`） | ✅ |
| 2 | 改写为 `struct Holder { inner: heap dyn Logger }`，`shared(mutex) Holder` | `shared(mutex)` 要求 `Send(Holder)` → `Send(heap dyn Logger)` 按判定表第 9 行在构造点检查具体类型 | ✅ 有合法替代写法 |
| 3 | `gc dyn Widget` 复制、存入容器、析构 | `SharedValue`：复制 `rc++`，销毁 `rc--`，归零立即析构；析构经对象头 `type_idx` | ✅ 与统一引用计数一致 |
| 4 | `struct Panel { child: gc dyn Widget }` 定义钩子 | `MayContainStrongGc(Panel)` 为真 → `E0213` | ✅ |
| 5 | `heap dyn Drawable`，具体类型不含 `gc`，所在 struct 定义钩子 | 钩子禁令按类型判定，拿不到值的构造点信息 → 保守为真 → `E0213` | ✅ 已接受边界（18/D-2） |
| 6 | 栈 `dyn Trait` 存入字段 | 视图 → `E0203` | ✅ |

## 3. K3：多品牌

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `struct Doc { a: BumpArena<'a>, b: BumpArena<'b> }` | `E0332` | ✅ |
| 2 | 改写为 `b: BumpArena`（不带品牌），节点字段 `arena Node` | 经 `b` 分配的对象为不带品牌的可空胖指针，访问须 `get()`（next/04 §4.1） | ✅ 有合法替代写法 |
| 3 | `fn merge(mut a: BumpArena<'a>, mut b: BumpArena<'b>, x: arena('a) N, y: arena('b) N)` 中 `x = y` | 品牌名义不等 → `E0321` | ✅ 函数形参多品牌合法 |
| 4 | `Doc { a: BumpArena<'a>, sub: Sub }`，`Sub { c: BumpArena<'c> }` | 规则只数直接字段；`'c` 的作用域在 `Sub` 体内，`Doc` 无法命名 `'c` | ✅ 嵌套不构成多品牌 |

## 4. K4：`E0215`

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `gc_obj.items.as_slice()` | `E0215` | ✅ |
| 2 | `for item in gc_obj.items { … }` | §8.4 槽位索引脱糖，每次迭代按索引取元素（复制即 `rc++`），不产生视图 | ✅ 只读遍历有替代写法 |

## 5. S1–S6

逐项核对清理后的条文与当前规则一致：core/00 持有矩阵 `gc` 列不再有 🔬；next/05 §2.2 第 3 步指向统一引用计数；next/03 附录 B 加状态说明；next/04 附录 D.7 的多品牌与缓冲区归属两处 🔬 关闭；next/04、05、07 页首改为“升现行前须完成全量纸面推演”。✅

## 6. 发现汇总

| 编号 | 级别 | 摘要 | 处置 |
| :--- | :-: | :--- | :--- |
| 19/D-1 | 🟠 | K1 初稿把 `MayContainStrongGc` 列入定义处保守假设，并写“实例化处不新增诊断”，与 `ArenaStorable`、组合矩阵、`E0213` 已落地的“实例化后检查”冲突，泛型 arena 工具与带钩子的泛型类型无法定义 | 已修：next/01 §4.1 第 1、4 条区分“所有权操作（定义处保守，实例化不新增诊断）”与“类型良构谓词（推迟到实例化后检查）” |
