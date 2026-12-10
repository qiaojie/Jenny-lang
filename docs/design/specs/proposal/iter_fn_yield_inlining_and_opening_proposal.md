# P-23b：`iter fn` / `yield` 借用迭代原位展开、控制流析构推演与开放范围提案（`v1`）

- **提案编号**：`P-23b`
- **版本**：`v1`（2026-12-11 补全 L0 形式化控制流/析构/视图推演、正反例与触点清单，承接已归档原案 [`P-23` (`P-23a`)](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) §8.0 第 3～5 步）
- **提案级别**：A 级（放开 `.jn` 源码中的 `iter fn` 函数体与 `yield` 语句 `E0109` 门禁，确立原位展开语义、提前退出 LIFO 析构规则与跨模块展开机制）
- **状态**：⏳ **`v1` 起草完成，待独立评审与 `P23b-Q1`～`Q4` 拍板**
- **优先级**：**P0（`v0.3` 标准库 `std.collections` / `std.str` / `std.path` 正式版核心阻塞项）**
- **建议实施阶段**：**`v0.3` Wave 2B（与已拍板的 [`P-39 v1.2`](./container_extensibility_and_inline_buf_proposal.md) `P39-2` `into_iterate(own self)` 协同落地，见 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）**
- **关联规范与提案**：
  - 前序已落地（只读归档）：[`P-23` (`P-23a`)](../../archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) 第 1～2 步（内建 `iter fn` `iterate`/`enumerate` 登记、`for` 三路径边界、`for own x in own c`、`E0349` 与 `E0109` 门禁均已合入 `R01`/`R08`/`R09`/`R14`/`R15`/`R17`）
  - 现行参考：[`R01` §6.2](../reference/01_declarations_expressions_and_control_flow.md)、[`R04` §5](../reference/04_errors_and_effects.md)、[`R08` §4.4–§4.5](../reference/08_ownership_and_borrowing.md)、[`R09` §3–§4](../reference/09_views_and_origin.md)、[`R14`](../reference/14_grammar_reference.md)、[`R15`](../reference/15_diagnostics_registry.md)
  - 协同提案：[`P-39 v1.2`](./container_extensibility_and_inline_buf_proposal.md)（`P39-2` 消费式迭代协议 `into_iterate(own self)` 与 `yield own`）、[`P-30 v2`](./spin_metaprogramming_proposal.md)（第三平面 AST 复用对比）
- **拍板前**：不修改任何现行规范卷、生成物、编译器源码或语料（[`AGENTS.md`](../../../../AGENTS.md) 铁律 3）。

---

## 1. 动机与现行基线

`v0.2` 已落地内建类型（`Vec`、`[]T`、`mut []T`、`[N]T`、`Range`、`RangeInclusive`、`String`/`str`/`literal`）的 `iter fn` 遍历协议，但用纯 `.jn` 编写的 `iter fn` 函数体与 `yield` 语句仍在 `feature_gate.ts` 中受 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` 拦截：
- [`R14` 附录 A](../reference/14_grammar_reference.md) 第 191 行 `FnHeader`（`"iter" , "fn"`）与第 269 行 `YieldStmt = "yield" , Expr` 产生式均已现行在位；
- [`R15`](../reference/15_diagnostics_registry.md) 已落地 `E0349`（禁止将 `iter fn` 调用置于非 `for` 值位置）；
- 缺失 `.jn` 侧 `iter fn` / `yield` 实现，直接阻塞了标准库批次 S2 的全部容器（`std.collections` 的 `HashMap`/`HashSet`/`VecDeque`/`BinaryHeap`/`FlatMap`/`BitSet`/`LruCache`/`ArrayVec`/`SmallVec`）与零分配惰性切分迭代器（`std.str` 的 `split`/`lines`/`split_whitespace`/`chars` 与 `std.path.components`）。

本提案补齐原 `P-23` §8.0 剩余第 3～5 步的完整 L0 语义推演、控制流析构闭环与跨模块展开设计，与 `P-39 v1.2` `P39-2` 一次打穿检查器、`jrt` 与 C99 原生后端。

---

## 2. A / B / C 三角取舍与“原位展开 vs 外部状态机”对比

| 维度 | 取舍决策与代价透明化 |
| :--- | :--- |
| **A（低心智负担与零 `'a` 生命周期）** | 1. **彻底消除手写 `struct Iter<'a, T>` 状态机样板**：写容器迭代器只需在 `impl` 里写一个常规循环函数 `pub iter fn iterate(self) -> T { var i: isize = 0; while i < self.len { yield self.buf[i]; i = i + 1 } }`，不需要暴露额外的迭代器结构体、生命周期参数或 `Option<&'a T>` 借用引用；<br>2. **语义直觉统一**：`yield` 就是把当前元素交给调用方 `for` 循环体执行一次，调用方 `break`/`return`/`?` 与普通嵌套循环完全同构。 |
| **B（L0 形式化安全公理 100% 守恒）** | 1. **原位展开天然守恒 $\Omega_1$（单次析构）与 `R08 §4.4`（迭代冻结）**：无需为悬空迭代器状态机发明跨帧借用证明；宿主冻结作用域严格等同于 `for` 语句块寿命；<br>2. **精确 LIFO 析构与零泄漏**：无论正常结束、调用方 `break`/`continue`/`return`/`?`/带标签跳出还是触发可恢复故障，`iter fn` 体内活跃局部变量与 `P39-2` 消费迭代剩余槽位均按严格 LIFO 顺序精确析构一次；<br>3. **展开必终止**：静态构造 `iter fn` 调用图禁止直接或间接递归环，保证编译期展开 100% 终止。 |
| **C（零堆分配与 C99 零开销抽象）** | 原位展开消除迭代器堆分配、虚表分发与闭包捕获开销（与手写循环等价为 **L2 目标值（待实测）**）；对含多个 `yield` 站点的 `iter fn`，后端通过局部状态标签（C99 `goto` / 状态分发）避免重复克隆循环体导致的代码体积膨胀。 |

---

## 3. 完整语义规范与 L0 形式化安全推演

### 3.1 `iter fn` 声明规则、签名边界与禁止递归环

沿用已拍板的 `P-23a` §2.3 / §4 硬不变量，补全完整静态合法性规则：

1. **允许与禁止的声明位置**：
   - **允许**：顶层自由函数（如 `pub iter fn split_bytes(s: []u8, sep: u8) -> []u8`）与名义类型固有 `impl` 方法（含默认借用迭代 `pub iter fn iterate(self) -> T`、默认消费迭代 `pub iter fn into_iterate(own self) -> T` 及具名迭代方法如 `pub iter fn keys(self) -> K`、`pub iter fn entries(self) -> (K, V)`）；
   - **禁止**：
     - **`trait` 声明与 `impl Trait` 方法**（虚表 `VTable` 无法在动态分发点做编译期原位展开；违者报 `E0105` 或 `E0112`）；
     - **与 `async fn` 组合**（`async iter fn` 在现行 `R14` `FnHeader` 中已为互斥 `[ "async" | "iter" ]`，异步流留待 `v0.4` `C01` 独立讨论）；
     - **与 `@spin fn` 组合**（模板函数内允许包含 `for` 消费迭代器，但不允许把一个函数同时标为 `@spin iter fn`）；
     - **带 `! E` 错误通道的 `iter fn`**：首版 `iter fn` 的 `ReturnSpec` 禁止声明 `! E`（需在迭代过程中报告错误时，令产出元素类型为 `T ! E` 并由循环体用 `?` 或 `match` 处理，清晰区分“迭代结构本身”与“每项解析错误”）。
2. **一元 vs 二元负载判别（沿用 `P-23a` 规则）**：
   - 若声明返回类型在泛型代入与别名展开前语法写成顶层二元组 `-> (A, B)`：体内全部 `yield` 必须写成二元字面量 `yield (e1, e2)`（不构造运行期元组对象，允许两个分量独立按借用绑定四分流），调用点须双绑定 `for k, v in ...`（单绑定报 `E0345`）；
   - 其余所有返回类型（含三元组或类型别名指向的二元组）均为一元 `yield e`，对应单绑定 `for x in ...`（或元组模式解构 `for (a, b) in ...`）。
3. **非 `for` 位禁令（现行 `E0349`）与 `yield` 位置门禁**：
   - `iter fn` 仅允许作为 `for ... in <iter-call>`（及协议隐式 `for ... in c` / `for own ... in own c`）的迭代源；出现在任何普通表达式位、赋给变量或作为函数值传递一律报 **`E0349`**；
   - `yield` 语句仅允许出现在 `iter fn` 函数体顶层或内部控制流（`if`/`match`/`while`/`for`）中；出现在普通 `fn`、闭包体 `fn(...) { ... }` 或契约表达式内一律报静态错误（不允许从嵌套闭包内向外部 `iter fn` 跨帧 `yield`！）。
4. **禁止递归展开（必终止公理）**：
   - 编译器对所有 `iter fn` 建有向调用依赖图 $G_{\text{iter}}$（边 $u \to v$ 表示 `iter fn u` 体内通过 `for` 直接或经协议隐式调用了 `iter fn v`）；
   - 若 $G_{\text{iter}}$ 存在任何有向环（含直接自递归 `for x in self.iterate()` 与互递归 `a -> b -> a`），在检查期立即报静态诊断（建议复用 `E0342_CYCLIC_TYPE_OR_CONST` 或分配专属码，见 §5），保证原位展开 100% 终止；
   - 设最大非递归嵌套展开深度硬上限 **`MAX_ITER_INLINE_DEPTH = 16`**、单 `iter fn` 最大 `yield` 站点上限 **`MAX_YIELD_SITES = 16`**。

---

### 3.2 精确原位展开语义与 `yield` / `yield own` 所有权分流

以方法调用 `for pat in recv.iter_m(arg_1, ..., arg_k) { body }` 为例，其在检查器语义模型与 `backend/lower/` 中的等价原位展开如下：

1. **阶段 1（进入迭代作用域与宿主冻结）**：
   - 按从左到右求值 `recv` 与 `arg_1..arg_k`：
     - **借用迭代**（`self` 只读接收者）：按 `R08 §4.4` 对 `PlaceRoot(recv)`（若 `recv` 为视图则取 `Origin(recv)`）及借用实参建立**迭代冻结锁**，覆盖整个 `for` 块寿命（`body` 内尝试修改、覆写或 `own` 移交宿主立即报 `E0202` / `E0106`）；
     - **消费迭代**（`P39-2` `own self`，仅经 `for own pat in own c` 触发）：在进入迭代块前按 `own` 消费源位置 `c`（标为 `Moved`）并移入迭代块顶层的卫生局部拥有绑定 `var __iter_self = own c`。
2. **阶段 2（在 `iter fn` 体内执行至每条 `yield` 站点）**：
   - 遇到 **`yield expr`**（借用迭代）：
     - 检验 `expr` 类型与返回声明一致；
     - 若 `expr` 为 `iter fn` 内的位置路径（如 `self.buf[i]`），产出元素按 **`R08 §4.1` 四分流**绑定至调用方 `pat`（`TrivialCopy` 按位复制、`SharedValue` retain、`UniqueMove` 为只读借用绑定禁止 `own`/`mut`、视图按视图传播 `Origin`）；若 `expr` 为临时右值（如计算出的新 `String` / 切片 `self[s..e]`），移入本次迭代作用域的临时绑定；
     - 执行调用方 `body`；本次 `body` 正常结束时按 LIFO 析构本次迭代局部绑定（释放借用锁），随后恢复执行 `iter fn` 体内紧接 `yield` 的下一条语句。
   - 遇到 **`yield own expr`**（`P39-2` 消费迭代，仅限 `own self` 的 `iter fn`）：
     - 借用迭代 `iter fn (self)` 中写 `yield own` 静态报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**；
     - 消费迭代中，若产出元素为 `UniqueMove` / `SharedValue` / 未定泛型 `T`，必须写 `yield own expr`（漏写 `own` 报 `E0211`），将所有权移交给调用方 `for own pat` 的新独立所有权根；具体 `TrivialCopy` 位置多写 `own` 报 `W0203`。
3. **阶段 3（`iter fn` 内 `return` 与正常出口）**：
   - `iter fn` 体内无值 `return`（禁止写 `return expr`，违者报 `E0345`）表示“提前结束序列、不再产出更多元素”：按 LIFO 析构 `iter fn` 体内当前全部活跃局部（含消费迭代的 `__iter_self` 残余槽位），正常结束外层 `for` 循环，**绝不触发外层调用方函数返回**！

---

### 3.3 L0 控制流与提前退出析构矩阵（闭环 `P23b-Q2`）

设当前 `for` 循环展开后的嵌套作用域链由内向外依次为：
$$\text{Scope}_{\text{body}} \subset \text{Scope}_{\text{yield\_bind}} \subset \text{Scope}_{\text{iter\_inner}} \subset \dots \subset \text{Scope}_{\text{iter\_root}} \subset \text{Scope}_{\text{caller}}$$

下表严格规定调用方 `body` 与 `iter fn` 体内全部 **6 类控制流转移** 的析构与跳转语义（`jrt` 与 `C99` 100% 等价）：

| # | 控制流语句与发生位置 | 必须按 LIFO 逆序析构的作用域链 | 控制流目标位置 | 宿主冻结锁与 `P39-2` 残余元素保证 |
| :-: | :--- | :--- | :--- | :--- |
| **1** | `body` 内 **`continue`**（无标签或 `:this_for`） | $\text{Scope}_{\text{body}} \to \text{Scope}_{\text{yield\_bind}}$ | **回到当前 `yield` 站点之后的 `iter fn` 下一条语句** | 保持宿主冻结锁与 `iter fn` 局部变量完好，继续下一轮产出 |
| **2** | `body` 内 **`break`**（无标签或 `:this_for`） | $\text{Scope}_{\text{body}} \to \text{Scope}_{\text{yield\_bind}} \to \text{Scope}_{\text{iter\_inner}} \to \dots \to \text{Scope}_{\text{iter\_root}}$ | 外层 `for` 语句之后的下一条语句 | 释放宿主冻结锁；消费迭代 `__iter_self` 析构全部未产出残余元素（单次析构，零泄漏） |
| **3** | `body` 内 **`break :outer`** / **`continue :outer`** | 先拆除上述全部 `body` + `iter` 作用域链，再拆至 `:outer` 边界 | `:outer` 循环出口 / 下一轮 | 完整释放内层宿主冻结锁并析构内层 `__iter_self` |
| **4** | `body` 内 **`return expr`** / **`raise e`** / **`x?`** | 先拆除上述全部 `body` + `iter` 作用域链，再拆调用方函数栈帧 | 退出外层调用方函数 | 若 `return` 值源自借用绑定，按 §3.4 `Origin` 规则静检 `E0207`；消费迭代 `__iter_self` 残余元素完整析构 |
| **5** | `iter fn` 体内 **`break`** / **`continue`** | 仅拆除 `iter fn` 内部循环作用域 | `iter fn` 自身内部循环出口/下一轮 | 不影响外层调用方循环 |
| **6** | `body` 或 `iter fn` 内触发**可恢复故障**（如 `INDEX_OUT_OF_BOUNDS`） | 按既有栈帧异常拆除链逆序拆除 $\text{Scope}_{\text{body}} \to \dots \to \text{Scope}_{\text{iter\_root}}$ | 传播至最近隔离单元或终止进程 | 由 `E46` 故障注入门禁与 C99 ASan/LSan 验真零双释、零泄漏 |

> **多 `yield` 站点的降级防膨胀设计（`backend/lower/`）**：当一个 `iter fn` 仅含 1 个 `yield` 站点（95% 场景，如 `while` 遍历容器）时，直接单点内联 `body` 零跳转开销；当含 $2 \le m \le 16$ 个 `yield` 站点（如树/分段迭代）时，`backend/lower/` 为当前 `for` 生成唯一一份 `body` 代码块（配合整数恢复标签 `__yield_resume_id` + `switch`/`goto` 回到对应 `yield` 后继点），**彻底消除 $m$ 处重复拷贝 `body` 导致的代码指数膨胀**，同时保持 0 堆分配与完整 LIFO 析构！

---

### 3.4 视图 `Origin` 溯源、效果推导与跨模块展开边界（闭环 `P23b-Q3`）

1. **视图 `Origin` 精准溯源（解锁 `std.str.split` 零拷贝返回子串）**：
   - 检查器在分析 `iter fn` 定义体时，复用现行 `FlowImpl` 视图流引擎汇总所有 `yield` 站点的来源并集，记为 `YieldOrigin(iter_fn)`；
   - **例**：`pub iter fn split(self: str, sep: u8) -> str` 体内 `yield self[start..i]`，推导 `YieldOrigin = In(self)`。于是在 `fn first_seg(line: str) -> str? { for seg in line.split(44u8) { return seg } return null }` 中，`seg` 自动继承 `Origin = Origin(line) = In(line)`，`return seg` 经 `R09 §3.3` 合法通过！而若 `line` 来自局部 `String`，`return seg` 精确报 **`E0207`**；
   - **禁止逃逸 `iter fn` 局部视图**：若 `YieldOrigin` 包含 `iter fn` 自身局部根（`LocalFrame(iter_fn)`），该 `yield` 视图仅限当次 `body` 内部读取，严禁逃出 `for` 块（赋给块外变量报 `E0202`，`return` 报 `E0207`）。
2. **效果推导**：`iter fn` 函数体（含 `DropEff`）的效果摘要按既有 `inferEffects` 规则在调用点并入外层调用方函数的效果集（跨模块经 `.jnsum` 传递）。
3. **跨模块原位展开机制（`P23b-Q3` 关键对比）**：
   - `.jni` 蓝图只写签名 `pub iter fn iterate(self) -> T`，绝不泄露实现体到头文件契约；
   - 与 `P-30 v2` 在源码层生成 `.spun/` 不同，**`iter fn` 的检查在定义处 100% 静态完成（支持普通受约束泛型 `impl<T> VecDeque<T> { pub iter fn iterate(self) -> T }`！）**，真正的原位展开发生在 **`backend/lower/`（MIR/Lower 层，同时服务 `jrt` 与 `C99`）**；
   - **由此带来的巨大工程优势**：因为 `iter fn` 在定义模块已完成类型与可见性检查，**`pub iter fn` 函数体允许合法读取本结构体私有字段、调用本模块私有辅助函数**（如 `HashMap.iterate` 直接遍历私有 `self.buckets: SlotBuf<Bucket<K, V>>`！如果照搬源码级 `.spun` 禁引私有项规则，`HashMap.iterate` 根本写不出来！）；
   - 跨包分发时，只需在包第三平面产物（`.jnast` / 编译期模块核心 IR，与 `P-30 v2` 拍板 5A 共享载体）中随 `pub iter fn` 携带其已检查 Core AST 供下游 `lower` 原位展开，同源码仓内直接读取已装载模块的 `.jn` Core AST。

---

## 4. 正反例矩阵、触点清单与双后端验证方案

### 4.1 核心正反例对照表

| 编号 | 场景 | 期望结果（`check` / `jrt` / `C99`） |
| :-: | :--- | :--- |
| **`P1`** | `struct RingBuf<T: NonView>` 私有字段实现 `pub iter fn iterate(self) -> T`，调用 `for x in ring` | `check` 0 诊断；外部模块调用可正常遍历而不暴露 `RingBuf` 私有字段；`jrt` 与 C99 结果一致、0 堆分配 |
| **`P2`** | `pub iter fn split_byte(s: str, b: u8) -> str` 惰性产出子切片，在 `fn first(line: str) -> str?` 内直接 `return seg` | `FlowImpl` 推导 `YieldOrigin = In(s)`，`return seg` 0 诊断通过；双后端零分配运行通过 |
| **`P3`** | 含多 `yield` 站点与局部 `heap Node` 的 `iter fn`，调用方分别执行 `continue`、`break`、`break :outer`、`return`、`?` | 6 类路径在 `jrt`（`--strict-handles` / `--rt-audit=alloc`）与 C99（ASan/UBSan/LSan）均精确析构、0 泄漏、0 双释 |
| **`P4`** | 协同 `P39-2`：`Bag<heap i64>` 实现 `pub iter fn into_iterate(own self) -> heap i64`，循环中途 `break` | 已产出元素由循环体析构，未产出残余元素随 `__iter_self` LIFO 析构，`E46` 故障注入 0 泄漏 |
| **`N1`** | `for x in ring { ring.push(1) }`（迭代体修改冻结宿主） | 静态报 **`E0202_VIEW_INVALIDATION`** / **`E0106`** |
| **`N2`** | 递归 `iter fn rec(n: isize) -> isize { for x in rec(n - 1) { yield x } }` 或互递归 `a <-> b` | 静态环检测拦截报 **`E0342`**（或专属迭代环码） |
| **`N3`** | `val g = ring.iterate()`（非 `for` 位作值）或在普通 `fn` / 嵌套闭包体内写 `yield 1` | 前者报现行 **`E0349`**；后者报静态语法/语义错误 |
| **`N4`** | 借用 `iter fn (self)` 内写 `yield own self.buf[0]`；或在 `iter fn` 内写带值 `return 42`；或在 `trait` 中写 `iter fn` | 分别报 **`E0211`**、**`E0345`**、**`E0105`/`E0112`** |

### 4.2 全仓触点与实施拆分

- **规范与真值源**：`R01 §6.2`、`R08 §4.4–§4.5`、`R09 §4`、`R14`（移除 `iter`/`yield` 的 `E0109` 门禁）、`R15`（明确迭代递归环与跨闭包 `yield` 诊断码）；
- **编译器前端与检查器**：`syntax/` 放开 `iter`/`yield` 门禁、`verify/decl_check/`（`iter fn` 合法性、调用图环检测、一元/二元 `yield` 校验）、`verify/ownership/`（`YieldOrigin` 溯源与 `for` 冻结作用域、`P39-2` `yield own`）；
- **共用降级与双后端**：`backend/lower/`（单 `yield` 直联 + 多 `yield` 状态标签降级，统一产出给 `C99`；`backend/js/gen.ts` + `jrt.ts` 同构支持并经 `E50` 双后端黄金差分与 `E46` 故障注入验真）；
- **实施建议**：在 `v0.3` Wave 2B 与 **`P-39 v1.2` `P39-2`（`into_iterate`）合批或背靠背紧邻落地**，一次打通借用迭代与消费迭代，立即解锁 `std.collections` / `std.str` / `std.path`。

---

## 5. 待裁定项（`P23b-Q1`～`Q4`，供独立评审与用户拍板）

| 编号 | 裁定议题 | 候选方案对比 | 推荐方案 |
| :---: | :--- | :--- | :---: |
| **`P23b-Q1`** | **开放范围（原 `P-23` 第 3 步 vs 第 5 步）** | **A（推荐，一步平权）**：直接向官方 `std` 与全部用户包同步放开 `.jn` 中的 `iter fn` / `yield`（避免“只有标准库能写迭代器、用户自定义容器不能写”的二等公民断层）；<br>**B（保守分步）**：先仅对 `STD_PKG_ID === "std"` 放开，待 `std.collections` 验证完后再向用户包开放。 | **选 A** |
| **`P23b-Q2`** | **多 `yield` 站点的后端降级策略与递归环诊断码** | **A（推荐）**：单 `yield` 直接内联、多 `yield`（上限 `MAX_YIELD_SITES = 16`）由 `backend/lower/` 生成单一 `body` + 恢复标签分发防代码膨胀；直接/互递归 `iter fn` 环复用现行 `E0342_CYCLIC_TYPE_OR_CONST`（或新立专属码）；<br>**B**：多 `yield` 也直接多份拷贝 `body`（代码可能随嵌套指数膨胀）。 | **选 A** |
| **`P23b-Q3`** | **跨模块 `pub iter fn` 展开位置与私有成员访问（§3.4）** | **A（推荐，IR 级原位展开）**：`iter fn` 在定义模块完成 100% 静态类型/可见性检查（**允许 `pub iter fn` 访问本模块私有字段与私有辅助函数**，如 `HashMap.iterate` 访问私有 `buckets`），跨包时随包第三平面（`.jnast`）携带已检查 Core IR 供下游 `backend/lower/` 原位展开；<br>**B**：仿源码级 `.spun` 禁引私有项（会导致 `HashMap`/`VecDeque` 无法封装私有字段，实际不可行）。 | **选 A** |
| **`P23b-Q4`** | **`|>` 惰性流管道（`<iter-call> |> ...`）处置** | **A（推荐）**：本轮维持 `<iter-call> |> ...` 继续报 `E0109` 留待后续专项，先集中把 `for ... in c` / `for own ... in own c` 借用与消费双轨迭代打透并解锁 `std` 批次 S2；<br>**B**：同批设计并放开惰性流组合子管道。 | **选 A** |

---

## 附录 A：独立红队评审报告（claude-acceptance，2026-12-11）

> **评审单**：[`T-20261211-p06v2-p23b-proposals-review`](../../../handoff/T-20261211-p06v2-p23b-proposals-review.md)；**评审基线**：`develop @ df7d0c6eb`（本附录之外正文未改动）；**评审方**：`claude-acceptance`（非提案作者）。
> **口径**：按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 2 步分 Blocker / Major / Minor；“实测”指本评审在基线上跑出的结果；源码位置均按基线提交引用。

### A.1 总体结论

**需修订后再拍板。** 共 **Blocker 2 / Major 5 / Minor 6**，另新增待裁定项 `P23b-Q5`～`Q8`。

- 方向正确：原位展开是 `R01 §6.2.2` 第 2 条的现行定义；`R14` 第 191 行 `FnHeader`、第 269 行 `YieldStmt` 与 `E0349` 的引用均属实；探针 q5 实测 `iter fn` / `yield` 现报 2 × `E0109`，与 §1 一致。
- 但“检查在定义处完成、展开在 `backend/lower/` 完成”这一分工，在两处缺少规则：
  1. **经 `gc` 路径到达的接收者**：`R13 §8.2` 已证明按名冻结在这种情形下不完备，内建 `for` 为此专门做槽位索引脱糖，用户 `iter fn` 体无法照做（A-B1）；
  2. **多 `yield` 的 `goto` 回跳方案**：在 C 中属于未定义行为，在 JS 中没有对应构造（A-B2）。
- 跨模块私有符号问题已由 C99 后端源码坐实（A-M1）。此外，`yield` 位于 `mask` / `uncheck` / `rcheck` 块内时，调用方循环体会被“包进”库方的消解区，造成效果洗白（A-M2）。

### A.2 Blocker

#### A-B1　接收者经 `gc` 路径到达时，`PlaceRoot` 冻结可被别名绕过，`iter fn` 跨 `yield` 持有的借用会悬垂

- **证据**：
  - [`R13` §8.2](../reference/13_gc_and_managed_heap.md) 原文：“`for` 容器冻结同样按名冻结……对经 `gc T` 路径到达的容器 `gc_obj.items` 可被任意别名绕过，故须由 §8.3 槽位索引脱糖承接”；
  - §8.3 把内建 `iterate(self)` 在 `gc` 成员路径上的 `for` 降级为“每轮重新读 `len()`、按复制提取”；
  - §8.5 规定元素为 `UniqueMove` 时，要在 `gc` 对象上登记读访问 `KB`。
- **攻击**：`struct RingBuf<T> { buf: Vec<T>, … }` 的 `pub iter fn iterate(self) -> T { … yield self.buf[i] … }`，在调用方写成 `for x in g.ring { g2.ring.push(…) }`，其中 `g2` 是 `g` 的 `gc` 别名。
  - 提案 §3.2 阶段 1 只冻结 `PlaceRoot(recv)`，即名字 `g`；
  - `iter fn` 体在定义处按“`self` 是冻结的只读位置”完成检查，跨 `yield` 持有 `self.buf` 的位置借用（或局部 `[]T` 视图）；
  - `g2.ring.push` 触发 `realloc` 后，恢复执行的 `iter fn` 读到悬垂缓冲。
  用户 `iter fn` 体是任意代码，无法套用 §8.3 的槽位索引脱糖。
- **修订要求**（`P23b-Q5`）：
  - **推荐**：接收者或任一借用实参经 `gc` 路径到达（含 `gc T` 自动脱壳）时，对路径上的每个 `gc` 对象，在整个 `for` 寿命内登记 `R13 §8.5` 读访问 `KB`，别名写入在运行期报 `RUNTIME_BORROW_VIOLATION`；
  - **备选**：静态拒绝，作为 `E0215` 的新变体，提示先把元素复制出来；
  - 同理核对 `handle` guard 与 `arena` 指针作接收者的情形；
  - 在 §4.1 补一条对应反例。

#### A-B2　多 `yield` 的“单份 `body` + 恢复标签 `goto`”在 C 中是未定义行为，在 JS 中不可直接实现，`P23b-Q2` 方案 A 按原文不可实施

- **证据**：§3.3 末段与 `P23b-Q2` A 写的是“为当前 `for` 生成唯一一份 `body` 代码块，配合 `__yield_resume_id` + `switch`/`goto` 回到对应 `yield` 后继点”。
- **问题**：
  1. **C 的生存期规则**：C11 §6.2.4p6 规定，块内自动对象的生存期在“该块执行以任何方式结束”时终止。`body` 在 `yield` 所在嵌套块之外，从 `yield` 跳到 `body` 就结束了 `iter fn` 内层 `if`/`while` 块的执行；再 `goto` 回来时，块内局部量的值**不确定**。这不是 `-Wall -Wextra` 能拦下的错误，`-O2` 下可能被错误编译，UBSan 也不保证报出。
  2. **JS 没有 `goto`**：要回到嵌套 `while` 中间继续执行，需要把整个 `iter fn` 体变换为平坦状态机（类似 regenerator），§4.2 的“`backend/js/gen.ts` + `jrt.ts` 同构支持”没有给出任何方案。
  3. **LIFO 依赖恢复点**：提前 `break` 时需要析构哪些 `iter fn` 局部量，取决于当前停在哪个 `yield`，必须有按站点区分的析构表或 drop 标志。§3.3 表第 2、3、6 行没有交代，C99 可恢复故障的 `frameCleanupFn`（`emit_stmt.ts:1676`）同样需要覆盖这些槽位。
- **修订要求**（`P23b-Q2`）：
  - **推荐**：$m = 1$ 时直接内联，即现方案；$m \ge 2$ 时把 **`body` 外提为局部函数**（C99 为 `static` 函数 + 指向调用方局部量的环境结构体；JS 为内部函数），在每个 `yield` 站点调用，`break` / `continue :outer` / `return` / `?` 通过返回控制码回传，由站点分派。`iter fn` 局部量留在原位，既没有 C 生存期问题，JS 也天然可行，`MAX_YIELD_SITES` 随之可以取消；
  - **备选**：$m$ 较小时复制 `body`；
  - 如坚持状态标签方案，必须写明“全部 `iter fn` 局部量（含临时量）提升到展开块顶层 + 每站点 drop 标志 + JS 状态机变换”的完整规则。

### A.3 Major

#### A-M1　跨模块原位展开引用定义模块的 `static` 私有函数，C99 多 TU 下无法编译或链接（已由源码坐实）

- **证据**：
  - `compiler/src/backend/c99/emit_decl.ts:2047-2062` 的 `emitMonoFnFwdDecls` 把非外部函数一律发为 `static`，放进定义模块的 `privateFwdDecls`；
  - `context.ts:1135-1144` 的 `isExternalFn` 规定：`pub` 自由函数、全部方法（`ownerTypeKey !== null`，含私有方法）是外部的，**私有自由函数不是**；
  - `emit_modules.ts:105-127` 生成的模块 `.h` “只含对外公开 / 跨模块原型，绝不含私有 static 函数”，各模块 `.c` 独立成 TU（第 158-185 行）。
- **后果**：
  - `HashMap.iterate` 若调用本模块私有自由函数 `probe_next(...)`，在下游 TU 展开后就引用了一个不可见的 `static` 符号；
  - 模块级私有 `helpers`（闭包体、清理回调）、帧 `typedefs` 与模块私有 `static` 绑定也有同样问题；
  - 私有方法因为一律 `extern`，碰巧不受影响，但这是实现巧合，不是规范保证。
- **修订要求**（`P23b-Q3`）：
  - **推荐**在 A 的基础上补“**按需提升**”规则：被跨模块展开体引用的私有项，以带模块前缀的内部符号（如 `__jn_int_<mod>_<fn>`）发为外部链接，原型写入单独的内部头（不进 `.jni` 防火墙公开头）；
  - 写明这一点与 `P-30 v2` 裁定 5A（“`pub @spin fn` 定义处禁止引用私有项”）**有意不同**的理由：`iter fn` 已在定义处完成检查，只是后端复用其 IR；
  - JS 后端 `generateJs` 一次接收全部模块（`gen.ts:7473`），预计不受影响，但需实施方用探针确认。

#### A-M2　`yield` 位于 `mask [Unsafe]` / `uncheck(...)` / `rcheck(...)` 块内时，调用方 `body` 被包进库方的消解 / 守卫区

- **证据**：
  - `R01 §6.2.2` 第 2 条规定，展开后的代码**就是语义**；
  - [`R04` §5.2/§5.3](../reference/04_errors_and_effects.md) 规定 `mask [Unsafe]` 是消除 `Unsafe` 的唯一途径，并且要“阻断向上推导”。
- **攻击**：库的 `iter fn` 写成 `mask [Unsafe] { … yield x … }`。调用方模块没有 `Unsafe` 授予，却在 `for` 体里解引用裸指针：展开后这段代码位于库的 `mask` 块内，`Unsafe` 被吸收，`E0204` 漏报。`uncheck` 的免检证明（`BoundsProver`）与 `rcheck` 的守卫，也会在跨越任意调用方代码时继续生效。
- **修订要求**（`P23b-Q7`）：
  - **推荐**：`yield` **禁止**出现在 `mask` / `uncheck` / `rcheck` 块内（新诊断码）；
  - **备选**：规定 `body` 在语义上位于这些区域之外，效果推导与免检范围都不覆盖 `body`。

#### A-M3　消费式二元迭代的绑定形态三方矛盾：`HashMap.into_iterate` 写得出、用不了

- **证据**：
  - 本提案 §3.1 第 2 条：返回类型写成顶层二元组 `-> (A, B)` 时，调用点**必须双绑定** `for k, v in …`；
  - [`R08 §4.5`](../reference/08_ownership_and_borrowing.md) 现行规定：“消费式遍历仅限单绑定……双绑定任何绑定均不得带 `own`”；
  - [`P-39 v1.2`](./container_extensibility_and_inline_buf_proposal.md) §3.2 第 253 行与第 262-267 行：`pub iter fn into_iterate(own self) -> (K, V)` 以 `yield own (own entry.key, own entry.val)` 产出，调用写 `for own (k, v) in own c`（元组模式）。
- **后果**：按本提案规则，二元消费迭代只能双绑定，而双绑定又不许带 `own`。结论是 `std.collections` 映射类容器的消费式遍历**无合法写法**。
- 另有两处同类问题：
  - `R01 §6.2.2` 第 1 条现行写明“禁止 `iter fn` 调用作消费式遍历迭代源（报 `E0211`）”，§6.2.3 写明“严禁 `yield own`”。本提案 §4.2 只笼统写了“`R01 §6.2`”，没有点名要改写这两条；
  - §3.2 阶段 1 写“仅经 `for own pat in own c` 触发”，与 `P-39` 第 256 行允许 `for own … in own <iter-call>` 不一致。
- **修订要求**（`P23b-Q8`）：
  - **推荐**：消费式二元 `iter fn` 用 `for own (k, v) in own c` 元组模式，并修改 §3.1 第 2 条的判别规则（`own self` 二元生成器按元组产出），同步改写 `R08 §4.5`；
  - 与 `P-39` 统一“消费源”的语法范围；
  - 在 §4.2 触点中逐条点名 `R01 §6.2.2` 第 1 条、§6.2.3 与 `R08 §4.5`。

#### A-M4　诊断码误配与缺码（R15 单一真值源）

- `trait` 中写 `iter fn`，§3.1 写“报 `E0105` 或 `E0112`”。但 `E0112` 是 `UNKNOWN_ATTRIBUTE`（R15 第 50 行），与此无关。应只用 `E0105`，或新设专码。
- 递归环拟复用 `E0342_CYCLIC_TYPE_OR_CONST`。R15 第 123 行把它限定为“`type` 别名或 `const` 循环依赖”，语义不符。建议设专码，或正式扩写 `E0342` 的判定（须走 `diag-sync`）。
- 普通 `fn` / 闭包体内写 `yield`、超出 `MAX_ITER_INLINE_DEPTH` 或 `MAX_YIELD_SITES`，正文只写“静态语法/语义错误”，**没有码**。
- `iter fn` 内写带值 `return` 报 `E0345_TYPE_MISMATCH`，可以接受。

#### A-M5　定义处模块化检查的“`yield` 契约”没有成文；`mut self` 与其他 `own` 形参的 `iter fn` 未覆盖

- **问题**：§3.4 说“检查在定义处 100% 完成”，却没有写明检查器在 `yield` 处对外部世界作何假设。健全性依赖一条双边契约：
  1. **定义侧**：把 `yield e` 视为调用一个不透明过程，它可以执行任意代码，但**不能**触及已冻结的接收者 / 借用实参，也不能触及 `iter fn` 局部量；因此跨 `yield` 的借用和视图保持有效；
  2. **调用侧**：保证 `body` 遵守上述冻结。冻结完备性的边界正是 A-B1 的 `gc` 情形。
- **未覆盖**：
  - `iter fn (mut self)` 是否允许（冻结应升级为独占）；
  - `self` 以外的 `own` / `mut` 形参在展开中的所有权去向；
  - `yield` 产出右值临时量时 `own` 的写法：`P-39` 要求 `UniqueMove` 必须写 `yield own`（漏写报 `E0211`），而 `W0203` 判定 `own` 作用于“调用返回值、构造表达式”属多写。二者在 `yield own make()` 上冲突。
- **修订要求**：把双边契约写成 §3.2 的规范条款；`mut self` / 其他形参的范围列入 `P23b-Q6`；写明 `own` 的必写要求只针对具名位置，临时量一律不写。

### A.4 Minor

1. **a-1** §3.4 第 1 条“赋给块外变量报 `E0202`”：视图驻留到更长寿位置的基本判定是 `E0203`（R09 §3.1 基本形）。`E0202` 的“块尾视图……流入外层绑定”只覆盖块尾值。请按 R09 写明各情形用哪个码。
2. **a-2** `yield own (own a, own b)`（`P-39` 第 267 行）中，外层 `own` 作用于元组构造，按 `W0203` 属多写。二元消费产出的规范写法应统一为 `yield (own a, own b)`，或另定专门规则。
3. **a-3** 展开须在**已解析的 IR** 上进行，以排除名字捕获：`iter fn` 局部量 `i` 与调用方 `body` 中的 `i` 互不遮蔽。正文只给 `__iter_self` 一个卫生名，建议写成一条通用规则。
4. **a-4** 示例 `pub iter fn split(self: str, sep: u8)` 不是合法接收者写法，而且对内建 `str` 写固有 `impl` 会触发 `E0513`。`std.str.split` 应写成自由函数 `split(s: str, sep: u8)`，P2 用例同步修改。
5. **a-5** `MAX_ITER_INLINE_DEPTH = 16` / `MAX_YIELD_SITES = 16` 是语言可观测上限，应写进 `R01 §6.2` 并配码。若采纳 A-B2 的推荐方案，`MAX_YIELD_SITES` 可以删除。
6. **a-6** §3.3 表第 6 行“可恢复故障按既有栈帧异常拆除链”：C99 侧要确认提升后的 `iter fn` 槽位与 drop 标志已纳入帧清理回调，并在 `E46` 故障注入中给出多 `yield` 用例。

### A.5 实测与核对记录（基线 `df7d0c6eb`）

探针 q5 见 [`docs/tests/2026-12-11_p06_p23b_review_probes/`](../../../tests/2026-12-11_p06_p23b_review_probes/run_probes.sh)。

| 项 | 方法 | 结果 |
| :-- | :-- | :-- |
| q5 | 在 `impl R` 中写 `pub iter fn it(self) -> i64 { yield 1 }` 并 `check` | 2 × `E0109_DEFERRED_FEATURE_NOT_IN_MVP`，与 §1 一致 |
| R14 行号 | `sed -n 191p;269p` | `FnHeader`（`[ "async" \| "iter" ]`）、`YieldStmt = "yield" , Expr` 属实 |
| R15 码义 | 逐条比对 R15 第 50/58/59/64/123/126/130/165 行 | `E0349`、`E0211`、`E0345` 引用正确；`E0112`、`E0342` 误配（A-M4） |
| C99 链接 | 阅读 `emit_decl.ts:2047-2062`、`context.ts:1135-1144`、`emit_modules.ts:105-185` | 私有自由函数 `static`、公开头不含私有原型（A-M1） |
| gc 冻结 | 阅读 `R13 §8.2–§8.5` | 按名冻结对 `gc` 路径不完备，已由规范明文承认（A-B1） |
| P-39 协同 | 阅读 `P-39` 第 252-275 行 | 二元消费迭代写法与本提案 §3.1、`R08 §4.5` 冲突（A-M3） |

### A.6 待裁定项独立建议与新增项

| 编号 | 评审建议 | 理由 / 附加条件 |
| :-: | :-- | :-- |
| `P23b-Q1` | **有条件同意 A**（一步平权） | 前提：A-B1、A-B2、A-M1 先闭环。这三项与开放范围无关（`std` 自己就会踩到），选 B 也不能规避，所以没有理由为它们而保守分步 |
| `P23b-Q2` | **不同意 A 原文；推荐 A′** | $m=1$ 直接内联；$m \ge 2$ 把 `body` 外提为局部函数，配控制码返回（A-B2）。递归环**设专码**，不复用 `E0342` |
| `P23b-Q3` | **同意 A，补“私有项按需提升为内部符号”** | 见 A-M1；写明与 `P-30` 5A 的差异理由 |
| `P23b-Q4` | **同意 A** | `\|>` 惰性流继续保持 `E0109` |
| **`P23b-Q5`（新）** | `gc` 路径接收者 / 实参（A-B1）：**推荐整段 `for` 登记 `KB` 运行期读访问** | 备选：静态拒绝 |
| **`P23b-Q6`（新）** | `iter fn (mut self)` 及 `self` 以外的 `own`/`mut` 形参（A-M5）：**推荐首版只开放 `self` / `own self` 接收者与只读形参**，其余报 `E0109` | 缩小首版证明面 |
| **`P23b-Q7`（新）** | `yield` 位于 `mask` / `uncheck` / `rcheck` 块内（A-M2）：**推荐禁止并设码** | 防效果洗白与守卫外溢 |
| **`P23b-Q8`（新）** | 消费式二元迭代的绑定形态（A-M3）：**推荐 `for own (k, v) in own c`** | 与 `P-39` 合批改写 `R08 §4.5` |
