# vNext 纸面推演 · 24：W5 泛型与 `dyn`（2026-10-26）

> **推演对象**：next/01 §2（三种 `dyn`）、§3（泛型编译策略与 `JnTypeDict`）、§4（特征推导、抽象形参判定层级、容器）；与 core/02–03、next/00 §1.7.1、next/03 §11、next/04 §6.2 的交叉。[全量纸面推演计划](../../../plan/archive/full_dry_run_plan.md) W5。
> **规范基线**：提交 `9c3a1ef`。只登记、不修复（计划 §5 第 0 条）。
> **结论**：**1 🔴 / 0 🟠 / 1 🟡**（🟡 合并 next/01 陈旧条文 4 处）。

---

## 1. 场景

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `fn put<T>(mut a: BumpArena, own v: T) -> arena T`，以 `String` 实例化 | 类型良构谓词实例化后检查 → `E0327` 报在实例化点 | ✅ |
| 2 | `fn boxed<T>(own x: T) -> heap T`，以 `gc Node` 实例化 | `heap gc Node` → `E0305` | ✅ |
| 3 | `fn post<T>(own v: T)` 内投递含 `v` 的任务 | 保守 `¬Send` → `E0704`；`<T: Send>` 放行 | ✅ |
| 4 | `fn dup<T: TrivialCopy>(x: T)` 以 `handle U` / `arena U` 实例化 | 二者 `TrivialCopy`，约束满足 | ✅ |
| 5 | 同上以 `str` 实例化 | 视图与四特征正交，不是 `TrivialCopy` → 实例化点报约束不满足 | ✅ |
| 6 | `fn share<T: SharedValue>(x: T)` 以 `gc Node` / `shared(mutex) X` 实例化 | 复制即 `rc++` / 原子 `strong_rc++` | ✅ |
| 7 | 泛型 struct 定义钩子，以含 `gc` 的类型实例化 | `E0213`（实例化后） | ✅ |
| 8 | **把视图经 `mut` 形参带出调用**：非泛型 `struct Holder { s: str }`、`fn set(mut h: Holder, s: str) { h.s = s }`；调用方 `var h = Holder { s: "lit" }`，在内层块中 `val t: String = load(); set(mut h, t.as_str())`，块结束后读 `h.s` | 调用方：`set` 返回 `void`，core/03 §3.3 只规定返回值的 Origin，`mut` 实参调用后的 Origin 没有规则，`Origin(h)` 仍是 {Static}，块出口析构 `t` 不冲突。被调方：`h.s = s` 是否违反 §3.1 寿命比较，取决于“`mut` 形参所指位置”与“视图形参的源”的寿命关系，条文都没有定义（core/03 §1.1 (b) 的“参数层只覆盖本次调用”只针对闭包形参）。若两侧都不拦，`h.s` 悬垂 | **24/D-1 🔴** |
| 9 | 泛型版：`fn stash<T>(mut dst: Holder<T>, own x: T) { dst.val = own x }`，以 `str` 实例化，调用方同第 8 场景 | K1 第 1 条的保守假设（`UniqueMove ∧ NeedsDrop ∧ ¬Send ∧ ¬Sync`）不含 `IsView`，定义处把 `x` 当作非视图，`dst.val = own x` 无寿命问题；视图规则（`E0203` / `E0207` / `E0202`）是流规则，不在 K1 第 4 条“实例化后检查”的谓词清单里。字典模式只编译一份，实例化后也不会重查函数体。同第 8 场景悬垂，且即使非泛型版补了被调方规则，泛型版仍漏 | 并入 **24/D-1 🔴** |
| 10 | 标准库 `Vec<T>.push(mut self, own e: T)` 以 `str` 实例化（视图元素容器回归后） | core/03 §1.3 规定“容器整体传染为视图 + Origin 并集传播”，但这是写给容器的调用方规则，没有推广到任意带 `mut` 形参的函数 | ✅ 容器本身有规则；推广属 24/D-1 修复范围 |
| 11 | `heap dyn Drawable` 由 `Holder { s: str }` 擦除 | 构造点已知具体类型，`heap` × 视图 → `E0203` | ✅ |
| 12 | `gc T` 值擦除为栈 `dyn Trait` | `E0215` | ✅ |
| 13 | `render(g.btn)`（`btn: Button` 是 `gc` 对象的非 `gc` 字段，形参 `dyn Drawable`） | 擦除为栈借用，借用的是 `gc` 路径上的位置 → 依赖 22/D-2 | ⏸ 依赖 22/D-2 |
| 14 | `if d is Button(b)`（`d: heap dyn`）后 `sink(own b)` | 借用绑定 → `E0211`；`own` 模式消费 `heap dyn` 合法 | ✅ |
| 15 | `fn name<T: Named>(x: T) -> str { return x.name() }` 以 `gc Doc` 实例化，`Doc.name` 返回 `self.title.as_str()` | 泛型体内合法（单源直通）；调用方结果 Origin = {g}，`g: gc Doc` → 调用方按 `E0215` 拒绝（“从 `gc` 对象创建视图”按结果 Origin 判定） | ✅（依赖 `E0215` 按 Origin 判定，next/03 §8.1 措辞宜写明） |
| 16 | `Vec<gc User>` 与 `Vec<gc Order>` 同构擦除共享机器码 | 计数经 `rc`，追踪 / 拆边 / 析构经对象头 `type_idx`，与元素静态类型无关 | ✅ |
| 17 | 字典模式下 `Vec<T>` 析构以 `String` 实例化 | `drop_fn` 走 `release_fn`；双模式逐指令等价不变式要求与单态化一致 | ✅ |
| 18 | `heap dyn` 字段所在 struct 定义钩子 | `MayContainStrongGc` 保守为真 → `E0213`（18/D-2 已接受边界） | ✅ |
| 19 | `gc(weak) dyn` / `arena dyn` / `shared dyn` | `E0304`（K2） | ✅ |
| 20 | 泛型 `Vec<arena('a) Node>` 品牌随类型实参 | 品牌是类型的一部分，单态化 / 字典模式都保留 | ✅ |

## 2. 陈旧条文（next/01，W8 范围外）

| 位置 | 问题 |
| :--- | :--- |
| §4.1 第 4 条 | “`ArenaStorable`（next/04 §6.4）”——结构归纳在 §6.2 |
| §4.1 `GcTrace` 行下方 | “容器实现须分别响应……‘追踪/屏障协议’”——写屏障 2026-10-26 已删除 |
| §4.2 末段 | “arena 内容器的缓冲区归属……未闭合（🔬）”——next/04 附录 B 第 20 条已关闭（§8.2 容器冻结） |
| 附录 B 第 3 条 | 依赖“`gc T` 借视图放宽”是否成立——收口裁定 K4 已定为首版不放宽，本条可关闭 |

## 3. 发现汇总

| 编号 | 级别 | 摘要 | 修复方向（汇总时裁定） |
| :--- | :-: | :--- | :--- |
| 24/D-1 | 🔴 | 视图可经 `mut` 形参带出调用：调用方没有“`mut` 实参吸收视图实参 Origin”的规则，被调方也没有写明“视图形参不得存入 `mut` 形参所指位置”；泛型以视图实例化时两侧都不检查 | 候选：(a) 调用方保守规则——调用后每个 `mut` 实参（及其可变子位置）的 Origin 并入全部视图实参的 Origin（含泛型实参为视图的情形），与 core/03 §1.3 容器规则同形；(b) 被调方规则——视图形参的源寿命按“本次调用”计，存入 `mut` 形参位置报 `E0203`，并把 `IsView` 加入 K1 的保守假设（泛型 `T` 值不得存入 `mut` 形参位置，除非 `T: ¬View` 类约束）。(a) 不损失表达力，(b) 更接近 Rust 无生命期参数时的默认 |
| 24/D-2 | 🟡 | next/01 陈旧条文 4 处（§2） | 文书修复 |
