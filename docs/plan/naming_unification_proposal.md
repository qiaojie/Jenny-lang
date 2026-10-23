# Jenny 类型记号统一提案：符号 / 关键字 / 泛型三分 → 关键字统一

> **状态**：提案（2026-10-23 立项），**不改动任何现行规范**；拍板后再按计划批量迁移
> **范围**：core/00–04、surface/01–03、next/00–03、修复方案 §7/§8 中全部类型级记号
> **关联**：[`./memory_model_volume_plan.md`](./memory_model_volume_plan.md)、[`../design/mvp/specs/core/00_memory_model.md`](../design/mvp/specs/core/00_memory_model.md)、[`../design/命名.md`](../design/命名.md)

---

## 1. 现状盘点：三套记号体系并存

### 1.1 符号表示（sigil）

| 记号 | 语义 | 出处 |
| :--- | :--- | :--- |
| `*T` / `*T?` | 原生独占堆指针（UniqueMove） | core/00 §3.2 |
| `^T` / `^T?` | 托管堆对象（SharedValue，vNext） | core/00 §3.2 |
| `weak ^T` | 代际弱引用（关键字+符号拼装） | next/03 §5 |
| `*dyn Trait` / `^dyn Trait` | 原生/托管 trait 对象 | next/01 §2.1 |
| `*fn` / `^fn`（deferred） | 原生/托管闭包 | next/00 §…、surface/01 |
| `*in(local) T` / `*in(arena) T` | Arena 指针（符号+关键字参数拼装） | next/03 §3.2 |
| `*raw T`（占位） | FFI 裸指针（符号+关键字拼装） | core/00 附录 B 第 5 条 |

### 1.2 关键字标注

`own` / `mut`（参数三态）、`val` / `var`、`static` / `@tls static`、`weak`、类型上下文 `dyn`——这一轨语义最清晰，自描述、无歧义。

### 1.3 泛型表示

`Vec<T>`、`SlotBuf<T>`、`Handle<T>`、`BorrowGuard<T>`、`Shared<T, Mode>`、`WeakShared<T, Mode>`、`ThreadLocal<T>`、`FiberLocal<T>`、`BumpArena`。

### 1.4 混乱点

1. **同一语义层级记号分裂**：`*T`（符号）与 `Handle<T>`（泛型）与 `weak ^T`（关键字+符号）都是"指向堆对象的类型构造器"，却用三套拼写。
2. **符号空间已耗尽**：`*raw T`、`*in(arena) T` 说明纯符号已不够用，被迫拼装关键字——既然已经在拼装，不如正名。
3. **泛型表示误导**：`Handle<T>`/`Shared<T, Mode>` 长得像库类型，实际携带编译器内建立法（`!Send` 基例、借阅锁、gen 校验、Mode 分派）——用户会误以为自己能写出同款，且 LLM 容易按 Rust `Rc<T>`/`Arc<T>` 的先验幻觉出错误语义。
4. **符号的认知负担**：`*` 对 C 系程序员暗示"可运算裸指针"，但 `*T` 是独占 box；`^` 在主流语言语料中几乎无先验（Pascal 指针语义完全不同），直接拉高 SHR 幻觉率风险。
5. **AI 可读性**：`heap T` 一眼可读，`^T` 需要查表——与 v2.0"文学化蓝图"哲学相悖。

## 2. 统一原则（提案）

- **P1 内建语义 → 关键字类型构造器**：凡编译器立法的类型（所有权/析构/GC 追踪/借阅锁/Send 特判），一律 `keyword T` 形态。关键字保留字化，用户不可同名定义。
- **P2 纯库类型 → 保持泛型**：`Vec<T>`、`SlotBuf<T>` 是 std::core 白盒实现、无编译器特判（F1 豁免属白盒内部细节），保持泛型形态不动——**统一不等于一刀切，库类型本就该长得像库类型**。
- **P3 可空后缀 `?` 正交保留**：`heap T?`、`gc T?` 等，空位语义表（core/00 §8）不变。
- **P4 参数三态不动**：`own` / `mut` / 默认借用已是关键字轨，本提案的顺水推舟证明该轨方向正确。
- **P5 域词与 core/00 §1 六域一一对应**：每个存储域恰好一个关键字，类型记号 = 内存模型的直接拼写。

## 3. 映射提案

| 现行 | 提案 | 域 / 语义 | 备注 |
| :--- | :--- | :--- | :--- |
| `*T` | **`heap T`** | 原生独占堆 | 🔬 备选 `box T`（Rust 撞词）/`own T`（与参数三态撞词，否） |
| `^T` | **`gc T`** | 托管堆 | 🔬 备选 `managed T`（长）/`ref T`（C# 撞词且语义不同，否） |
| `weak ^T` | **`weak gc T`** | 托管堆弱引用 | 关键字叠加，组合正交 |
| `*raw T` | **`raw T`** | 外来内存 | 顺带解决附录 B 第 5 条 (a) 定名 |
| `*in(arena) T` | **`arena T`** | Arena | 🔬 `*in(local) T` → `local T` 或 `arena(local) T` 待拍板 |
| `Handle<T>` | **`handle T`** | 池化子结构 | 携带 !Send/借阅锁内建立法 → 按 P1 转关键字 |
| `BorrowGuard<T>` | **`borrow T`** 或 **`guard T`** | 运行期借阅 | 🔬 与 `guard ... else` 控制流关键字撞词风险，倾向 `borrow T` |
| `Shared<T, Mode>` | **`shared T` / `shared(mutex) T`** | 跨线程共享 | 🔬 Mode 语法待拍板；`WeakShared` → `weak shared T` |
| `ThreadLocal<T>` / `FiberLocal<T>` | **`tls T` / `fls T`**？ | 线程/纤维私有 | 🔬 或保持泛型库形态（特判量小），待拍板 |
| `*dyn` / `^dyn` | **`heap dyn Trait` / `gc dyn Trait`** | trait 对象 | 由 P1+P3 正交组合自然推出，零新增记号 |
| `*fn` / `^fn`（deferred） | **`heap fn` / `gc fn`** | 闭包 | 同上 |
| `Vec<T>` / `SlotBuf<T>` | **不动** | 库容器 | P2 |
| `String` / `str` / `[]T` | **不动** | 内建但已是词 | — |

**组合律**（正交性自检）：`weak gc T?`（可空弱托管引用）、`heap dyn Drawable?`、`shared gc T` ❌（`!Send` 域禁入，规则不变只是拼写变）——所有旧记号能表达的，新记号由三个正交轴（域词 × 修饰词 × `?`）组合得出，无表达能力损失。

## 4. 代价与对冲

| 维度 | 评估 |
| :--- | :--- |
| **TCR** | `heap T` ≈ `*T`（均 2 token）；`weak gc T` 比 `weak ^T` 多 1 token——全语料增量 <1%，可忽略 |
| **SHR** | 关键字自描述，预期下降（`^T` 无语料先验 → `gc T` 有充分先验） |
| **HCS** | 显著提升（文学化蓝图可读性） |
| **迁移成本** | 规范全文机械替换 + seed_10 语料 + EBNF 终结符表；**必须在编译器承接 C3/C4 之前拍板**，否则双倍返工 |
| **品牌张力** | [`../design/命名.md`](../design/命名.md) 的"双股合捻"（`*T` 经线 / `^T` 纬线）意象失效——品牌叙事需改写为域词叙事（如 "heap 经线 / gc 纬线"），或仅保留为历史典故。🔬 待拍板 |

## 5. 待拍板清单

1. **总方向**：是否采纳 P1/P2 分裂（内建 → 关键字，库 → 泛型）？还是更激进的全关键字（含 Vec）/更保守的保留 `*T`/`^T` 双符号？
2. **域词选词**：`heap` / `gc` / `raw` / `arena` / `handle` / `borrow` / `shared` / `tls` 逐词确认（重点：`gc T` vs `managed T`；`borrow T` 与 `guard` 撞词）。
3. **修饰词组合**：`weak`/`shared` Mode 参数语法；`ThreadLocal`/`FiberLocal` 转关键字还是留库。
4. **品牌叙事**：命名.md 双股意象改写或归档。
5. **迁移时序**：建议拍板后立即出迁移计划（规范批量改写 → seed_10 同步 → EBNF 终结符表 → checklist 更新），在 C3/C4 编译器切片开工前完成。

## 6. 本提案不做的事

- 不改动任何现行规范文件（拍板前规范仍以 `*T`/`^T` 为准）；
- 不讨论参数三态、控制流关键字（已定稿）；
- 不引入新语义——本提案是纯记号变换，所有语义规则（σ 自动机、五特征、空位表、引用矩阵）原样保留。
