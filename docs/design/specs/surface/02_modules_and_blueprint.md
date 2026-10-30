# MVP 规范 · surface/02：双平面模块系统与蓝图契约（Modules, Blueprint & Contracts）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L1 语义表面层（允许跟随实现迭代，迭代后回填规范）
> **验证状态**：誊写自旧卷已过推演部分 + 新 effect 模型改写；待 M0 准出
> **旧卷出处**：`archive/v2.0/specs/09_literate_blueprint_and_contracts.md`；`archive/v2.0/specs/12_package_management_and_module_system.md` §1–§3/§6
> **GAP 修复**：E0503 并入 E0204（core/04 §5.1）；`effects [...]` 签名子句全卷删除（推导制）；旧示例 `usize` 改 `i64`（S1-PATCH-1）
> **MVP 边界**：无 dylib 热替换、无 `spindle pack/.jnast`、无契约差分 semver-check（E0506–E0509 deferred）；FFI 白盒桥接（E0505/E0510）仅保留条文骨架，细则随 FFI 章节回归。

---

## 1. 双文件配对与三级可见性

每个模块由同目录同名（全小写 `snake_case`）的 `<mod>.jni`（蓝图）+ `<mod>.jn`（实现）配对组成：

| 修饰符 | 可见性 | `.jni`（`jenny_decl`） | `.jn` |
| :--- | :--- | :--- | :--- |
| 无（`fn`/`struct`/`enum`） | 模块内私有 | **严禁出现** | 直接定义实现（内部符号） |
| `pkg` | 包内跨模块 | 声明于包内共享蓝图 | 实现函数体 |
| `pub` | 公开导出 | **必须声明完整签名与契约** | 实现函数体；`.jn` 出现未在 `.jni` 声明的 `pub fn` 即报错 |

- **契约免重复**：`jenny_decl` 中的 `requires`/`ensures`/`invariant` 无需在 `.jn` 重写，编译器自动织入 `.jn` 函数入口与出口；
- **终结"为测试而 pub"反模式**：私有辅助函数留在 `.jn`；测试全部写在 `.jni` 的 `jenny_test` 区（§3）。

## 2. `.jni` 双区结构：`jenny_decl` 与 `jenny_test`

`.jni` 顶层是原生 Markdown（严禁 `///` 文档注释），形式化内容放两个职责正交的围栏区：

| 围栏 | 内容 | 工具链行为 |
| :--- | :--- | :--- |
| ```` ```jenny_decl ```` | `module`/`import`/`pub import`、`pub error`/`enum`/`struct`、`pub fn` 签名与契约。**严禁函数体与测试语句** | `jni_abi_hash`（SHA-256）仅对本区计算；`spindle context` 默认仅打包本区 |
| ```` ```jenny_test ```` | 单行断言 `<expr> => <expected>` / `<expr> => err(E.Variant)`；多行 `test "<描述>" { ... }`——块体按 `-> void!` 函数体处理，`?` 传播出的错误即该测试失败（2026-10-25；不提供后缀 `!` 解包，[文法缺口提案](../../../plan/archive/grammar_gaps_proposal.md) G8） | 仅测试模式编译执行；不导出符号、不进生产二进制 |

**测试区补充规则**（2026-10-28，[M2b-1 计划](../../../plan/m2b_reference_execution_plan.md) §8 Q1、Q2 裁定）：

- **`assert(c)`** 是测试区内建：`c` 为 `bool`，为假即本测试失败——与 `?` 传播出的错误同属测试失败，不是故障（core/04 §7），也不进生产代码；`jenny_decl` 区与 `.jn` 中没有这个名字；
- 测试区的绑定同样适用 [next/00 §2.1](../next/00_syntax_and_control_flow.md) 规则一（类型本行可见）与规则二（字面量不设默认类型）。

**签名中无 `effects [...]` 子句**（effect 全量推导，见 core/04 §5.1）；副作用能力的唯一声明点是 `Tapestry.toml` 的 `allow_effects`（§4）。

## 3. 契约语法（`jenny_decl` 内）与两阶段验证

- **`requires <cond> [else E.Variant]`**：前置条件；返回类型为 `T ! E` 时可写 `else` 自动映射——编译器在函数入口织入 `if !(cond) { raise E.Variant }`，实现体免写参数校验样板；
- **`ensures <cond>`**：正常返回时的后置承诺；内建 `result`（返回值）与 `old(expr)`（入前快照，供 `mut` 方法）。`old(expr)` 的 `expr` 须为 `TrivialCopy` 或 `SharedValue`（快照即复制或计数加一）；`UniqueMove` 表达式无法快照，需要比较时取其标量投影，如 `old(self.items.len())`（2026-10-28 M2b-1 R0 G7）；
- **`invariant <cond>`**：`struct` 内声明，构造完成时与任何 `pub fn` 调用前后恒成立；
- **MVP 验证方式（两阶段迭代裁定）**：契约在 Debug 构建织入**运行期断言**（违例为可恢复级故障 `CONTRACT_VIOLATION`，core/04 §7，输出结构化诊断，供 AI Heal 闭环）；编译期仅做朴素静态求证（区间代数），证不了不报错；Release 构建可关闭运行期断言（性能层，L2 实测）。

## 4. 包管理与能力授予边界

- **导入规则**：禁通配符导入（`E0501`）；`pub import` 门面重导出（`pkg.jni`/`mod.jni` 聚合符号，下游 `import std.collections.{Vec}` 按需穿透、零解析无关模块）；导入未导出的内部模块报 `E0504`；
- **模块依赖图禁环**（`E0502`）；
- **永久禁绝图灵完备构建脚本**（`build.rs`/`postinstall` 类）；代码生成 100% 走 `@spin` 内存沙箱落盘 `.spun/`；
- **能力授予（`E0204`）**：`Tapestry.toml` 声明 `allow_effects`，**缺省 = 空集（无授予即无能力，F7）**——

```toml
[package]
# 根包自身的能力上限：推导集只能落在此集合内；不写 allow_effects = 空集
allow_effects = ["FileSystem"]

[dependencies]
# 依赖条目的 allow_effects 约束该依赖引入点（std 别名调用、依赖包推导集并入）
# 硬实时模块：std 可用，但不授予任何能力标签
std = { path = "../std", allow_effects = [] }
```

  - **包边界**：包 = 以其 `Tapestry.toml`（或 `pkg.jni`/`mod.jni` 门面）为根的目录树；树内全部 `.jn`/`.jni` 属同一包，子目录里的独立清单/门面自成一包（2026-10-30 S1.4 验收裁定 M2）。
  - **授予面**：根包推导集 vs `[package].allow_effects`；`std` 别名调用引入的标签 vs `[dependencies] std` 条目授予；依赖包推导集并入调用方后同样按调用方包授予面核对（依赖包推导事实是否应并入调用方推导集，规范口径待论证，暂按并入处理）。
  - **非根包清单**：依赖包目录里的 `Tapestry.toml` 只标记包边界，不得写 `[package]` 表（授予只在根包声明）——写了报 `E0514`。
  - 推导集越界（inferred − grant ≠ ∅）报 `E0204`（诊断列越界标签 + 首次引入函数 + 调用链）；过度授予（grant − inferred ≠ ∅）由 `spindle audit` 出审计警告；**发布时执行安全性校验**（产物元数据与源码重推一致性，core/04 §5.1）。

## 5. 完整范例（MVP 口径）

````markdown
# 定长环形缓冲区（`ring_buffer`）

容量 `cap` 必须大于 0；写满返回 `RingError.BufferFull`，绝不隐式扩容。

```jenny_decl
module ring_buffer

pub error RingError {
    InvalidCapacity,
    BufferFull,
}

pub struct RingBuffer<T: TrivialCopy> {
    buf: heap T,               // 元素存储（cap 个槽位）
    cap: i64,
    len: i64 = 0,
    head: i64 = 0,
    tail: i64 = 0,

    invariant self.cap > 0
    invariant self.len >= 0 && self.len <= self.cap
}

impl<T: TrivialCopy> RingBuffer<T> {
    pub fn with_capacity(cap: i64) -> heap RingBuffer<T> ! RingError
        requires cap > 0 else RingError.InvalidCapacity
        ensures  result.len == 0

    pub fn push(mut self, item: T) -> void ! RingError
        requires self.len < self.cap else RingError.BufferFull
        ensures  self.len == old(self.len) + 1

    pub fn pop(mut self) -> T?
        ensures  if old(self.len) == 0 { result == null } else { self.len == old(self.len) - 1 }
}
```

```jenny_test
RingBuffer.with_capacity(0) => err(RingError.InvalidCapacity)

test "fifo_and_full_guard" {
    var rb: RingBuffer<i64> = RingBuffer.with_capacity(2)?
    rb.push(10)?
    rb.push(20)?
    assert(rb.push(30) is err(RingError.BufferFull))
    assert(rb.pop() == 10 && rb.pop() == 20 && rb.pop() == null)
}
```
````

（实现 `.jn` 中 `requires` 校验、边界检查与 `invariant` 均由编译器织入；`buf` 的分配/释放：surface/03 目前只有单对象 `new heap T{...}`，定长连续缓冲区 API 尚未定义（规范缺口，已登记审计日志）。）

## 6. 零信任盲测隔离（AI 工程纪律）

- **编码模型盲测视角**：向 Code Agent 发起生成时物理剥离 `jenny_test`（仅见 Markdown + `jenny_decl`）；
- **自愈反馈脱敏**：契约违例只报数学契约公式；断言失败隐去测试字面量（`<REDACTED_TEST_LITERAL>`），只给测试意图描述；
- **反硬编码审计（`E0905`）**：`.jn` 的条件/返回值中出现 `jenny_test` 专用字面量（排除通用常数与 `jenny_decl` 已声明常量）即编译失败（2026-10-30 S1.4 第二轮验收裁定：「通用常数」排除口径可被零成本哑分支绕过且规则易误判，**编译器暂不输出本诊断**，规则论证后回归）；
- **三轮兜底**：`Pass@1` → `Heal@2` → `Heal@3` 均失败则升级架构模型根因审计（RC1 蓝图欠规 / RC2 测试缺陷 / RC3 算法瓶颈），严禁无脑重试。

---

## 7. 路径与名字解析（2026-10-25 表面统一 S4）

> 拍板与论证见 [路径分隔符统一提案](../../../plan/archive/dot_path_unification_proposal.md)；文法见 [next/00 附录 A](../next/00_syntax_and_control_flow.md) `ModulePath` / `ImportDecl` / `TypePath`。

1. **`.` 是唯一路径分隔符**：模块路径、导入（`import std.io.{read, write}`）、模块成员（`http.get(url)`）、类型成员（变体 `RingError.Full`、关联函数 `Vec.new()`、关联常量、关联类型 `T.Item`）、字段与方法一律用 `.`。`::` 已删除，出现即报 `E0110`，解析器按 `.` 恢复后继续报告后续错误。
2. **名字四类**：
   - **值绑定**：局部 `val` / `var`、形参、`self`、闭包捕获项与形参、`for` 绑定、模式绑定（`match` 分支、`if x is P(v)`、`guard … is`、解构）、`catch e`；
   - **值声明**：本模块的自由函数与常量，以及成员导入引入的绑定（`import std.io.{read}` 中的 `read`）；
   - **类型**：本模块声明或导入的类型、泛型形参、`Self`，以及内建名（标量、`str` / `String` / `literal`、`Vec`、`SlotBuf`、`SlotPut`（2026-10-26）、`BumpArena`、`AnyError`）；
   - **模块**：`import` 引入的模块（取路径末段）、`import c … as X` 的别名、包根 `std`。
3. **唯一性**（声明处报错）：
   - **跨层**：值绑定不得与任一可见的模块、类型、值声明同名；泛型形参与嵌套类型声明不得与任一可见的模块、类型同名。违者报 `E0316`。无论外层名字在同一作用域还是外层作用域引入，由此点分路径首段的含义**不随内层声明改变**；值绑定之间的遮蔽不受限。
   - **同层**：同一作用域内的模块、类型、值声明两两不得同名，报 `E0317`。同一模块内子模块、类型、函数、常量不得同名；同一类型的变体、关联函数、关联常量、关联类型共享一个成员命名空间。
4. **逐段解析**：首段按词法作用域由内向外查找，因第 3 条唯一性约束命中的种类唯一：
   - 值绑定 → 后续各段为字段 / 方法链；
   - 值声明 → 自由函数：后随 `(` 为直接调用，否则为函数值引用；常量：同值绑定；
   - 类型 → 下一段为类型成员（变体、关联函数、关联常量、关联类型）；
   - 模块 → 下一段为模块成员（子模块、类型、函数、常量）。
   类型位置的首段只在类型与模块中查找，跳过值绑定与值声明。命名惯例（类型 `UpperCamel`、值与模块 `lower_snake`）只是阅读线索，**不作为解析依据**。
5. **泛型实参的附着位置**：`TypePath` 每段可带泛型实参（`Foo<i64>.Output`、`std.codec.Foo<i64>.Output`），但只能附着在解析为泛型类型或泛型关联类型的段上；附着在模块段（`std<i64>.codec.Foo`）报 `E0318`。多级关联投影 `T.Iter.Item` 逐段按上一段的约束查成员。
6. **解析先于去糖**：名字解析在 desugar 之前完成，把每条点分路径分类为模块成员、变体构造、关联成员、值声明、字段链五类；只有字段链去糖为对值根的字段访问，其余去糖为对应的限定引用。所有权与类型检查只消费解析后的结果。
7. **外部成员**：被导入模块的 `.jni` 蓝图不可用时，成员导入登记为“外部成员”（种类未知）：唯一性检查照常（第 3 条与种类无关），以它为首段的路径按限定引用处理；蓝图可用后精确化。首段在可见作用域中找不到时不在本阶段报错（未声明名字的诊断随类型检查器交付），按字段链处理。
8. **构造器词不在值命名空间**：`heap` / `gc` / `shared` / `handle` / `arena` / `raw` / `borrow` / `stack` 只在类型头与 `new` 头生效，可作局部名，不参与第 3 条。

## 附录 A：诊断码对照（MVP 子集）

> 码号、全名与状态以 [诊断码注册表](../next/08_diagnostics_registry.md) 为准；本表只列本卷相关码。

| 码 | 触发 | 出处 |
| :--- | :--- | :--- |
| `E0501` | 通配符导入 / 模块缺配对文件（合并旧两义） | §4 |
| `E0502` | 模块依赖环 | §4 |
| `E0504` | 导入未导出的内部模块 | §4 |
| `E0204` | 能力越界（合并旧 `E0503`） | core/04 §5.1 |
| `E0905` | 测试字面量硬编码走捷径 | §6 |
| `E0110` | 使用已删除的 `::` 路径分隔符 | §7 |
| `E0316` | 内层名字与可见外层名字同名 | §7 |
| `E0317` | 同一作用域内模块 / 类型 / 值声明同名 | §7 |
| `E0318` | 泛型实参附着于模块段 | §7 |

## 附录 B：deferred 特性衔接承诺

- **契约差分与热替换**（`spindle semver-check`、`E0506`–`E0509`、`.jnast` 发布、`--diff` 模糊门禁）：随 dyn/热替换章节回归；
- **FFI 白盒桥接**（`E0505`/`E0510`、`bindgen-c`、`@repr(C)`）：条文骨架保留，细则随 FFI 章节回归；
- **纯 `.jni` 蓝图借用（`[blueprints]`）**：后 MVP 范式，不预留语法。
