# P-38：显式只读切片 `[]T` 与独占可变切片 `mut []T` 提案

- **编号：** `P-38`
- **状态：** **草案 `v1`（2026-12-03 起草，待独立红队评审与用户拍板）**
- **级别：** **A 级语言变更**（新增独占可变切片视图类型构造器 `mut []T`；收紧 `[]T` 为恒只读共享切片；废止 `[]T` 隐式权限跟随、`!ro` 只读传染与跨切片 `elemFrozen` 隐式追踪）
- **来源：** 2026-12-03 台账 [`D367`](../../../ledger/compiler.md#d367)（同源双切片 `g(r, mut s)` 触发 `[STALE_REF]`）根因复盘与“消除隐式暗箱、显式优先”原则复审（同步回应观察项 [`AF1`](../../../ledger/ai_friction.md#af1) 与 `D233`/`D335`/`D337`/`D367` 连环复发，符合 AGENTS.md 铁律 5 结构方案要求）
- **协同与承接关系：**
  - 对齐全语言其余 4 类视图/引用窗口的显式读写分离范式：`str`（恒只读）、`dyn Trait` / **`mut dyn Trait`**（[core/03 §3.1](../core/03_views_and_origin.md) 第 3 条）、`borrow T` / **`borrow(mut) T`**（[next/05](../next/05_handle_and_runtime_borrow.md)）、`arena []T` / **`arena(mut) []T`**（[next/04 §6.6](../next/04_arena.md)）；
  - 承接并大幅简化 [`P-37`](./builtin_stdlib_foundation_supplement_proposal.md) `BG1` / `D335` / `D337` / `AF1` 与 `D233` 的隐式追踪机制，在 **`library/std` Wave 1A（25 模块）、`v0.2` 净版规范 `Spec-Clean` 与 C99 后端开工前的最后低成本窗口**收口切片语义；
  - **拍板前纪律**：不修改任何现行规范卷（`core/`、`surface/`、`next/`）、`library/builtin/*.jni` 真值源、生成物、编译器源码或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 动机与现状实测

### 1.1 根本问题：单一 `[]T` 把两个正交维度揉进隐式状态暗箱

早期设计以“废除 `&T` / `&mut T` / `<'a>`、只用绑定（`val`/`var`）与参数三态（默认/`mut`/`own`）表达借用意图”为原则，将切片 `[]T` 类比于拥有型容器 `Vec<T>`，未拆分只读切片与可变切片类型。

经过 Stage 2 实测复盘，该原则应明确拆为三个独立命题：
1. **普通拥有值的参数三态（默认 / `mut` / `own`）**：经得起检验（与 Swift / Mojo / Hylo 趋同），应保留；
2. **废除显式生命周期 `<'a>`（改用 `Origin` + `FlowImpl`/`FlowContract`）**：85%～90% 场景显著降噪，边界可控，应保留；
3. **一等借用视图 `[]T` 不区分只读与可变**：**存在结构性裂痕**。`val`/`var` 控制的是**绑定槽自身能否重绑**；而视图是指向外部存储的窗口，**“窗口本身可重绑（游标移动）”与“透过窗口可修改外部元素”是两个正交维度**。

将二者强行合并，导致检查器在“表面单一 `[]T`”之下长出了四层用户与 AI 不可见的隐式机制，并连续引发 4 轮 🔴 Major 健全性漏洞与认知摩擦：

| 轮次 | 台账 | 现象与被迫叠加的隐式机制 |
| :-: | :--- | :--- |
| 1 | `D233`（🔴） | 只读形参 `xs: []T` 经 `var l = xs` 洗白成可写 → 被迫引入**隐藏标志 `!ro`**、跨函数传播 `FlowImpl.retRo`/`destsRo`，以及“结构体/元组内 `[]T` 字段强制只读”隐式特判 |
| 2 | `D335` / `D337`（🔴×2） | `[]T` 创建时不独占宿主，同源 `val r` 与 `var s` 共存，`r[0].as_slice()` 存活期经 `s[0] = own e` 销毁元素触发 `[STALE_REF]` → 被迫引入**第二层隐藏标志 `!ef`（`elemFrozen`）** 与跨函数传播 `FlowImpl.retEf`/`destsEf` |
| 3 | `D367`（🔴） | 同源 `val r = outer.as_slice(); var s = outer.as_slice(); g(r, mut s)` 跨函数进入两个独立形参根，绕过过程内 `!ef` 触发 `[STALE_REF]` → 又被迫准备叠加**第三道隐式防线：调用点 + 闭包捕获 `Origin` 排他** |
| 4 | `AF1`（🟡） | `P-37` 为解决内联传参新增 `as_mut_slice()`，但保留 `as_slice()` 跟随宿主可变权限，导致 `mut v.as_slice()` 报错而 `var s = v.as_slice(); f(mut s)` 却放行的认知割裂 |

与此同时，全语言其余 4 类借用窗口已全部显式化：
- `str`：恒只读；
- `dyn Trait` vs **`mut dyn Trait`**：已显式拆分，且 `mut dyn` 创建即对宿主施加 `MutBorrowed` 双向独占锁（`ownership_checker.ts:3462` `exclusiveHit`）；
- `borrow T` vs **`borrow(mut) T`**：已显式拆分；
- `arena []T` vs **`arena(mut) []T`**：已显式拆分。

### 1.2 现状实测（2026-12-03 `develop` @ `fa3e54b7`）

以下为当前 `develop` 基线真实 CLI 实测：
1. **`D367` 悬垂复现**：`node compiler/src/jenny.ts check docs/tests/2026-12-03_builtin_prep_3_acceptance_probes/baseline_gap/d367_param_slices_alias.jn` → **零诊断通过**；`jenny run --fn bad` → **`violation [STALE_REF]`**（`d367_param_slices_alias.jn:8:10`）。
2. **认知分裂实测（`AF1`）**：
   - `E0106-N86.jn`（`bump0(mut v.as_slice())`）→ `E0106`，修复建议竟同时教用户“改用 `.as_mut_slice()` 或先绑定到 `var s = x.as_slice()` 再传 `mut s`”；
   - `E0106-P26.jn`（`var s: []i64 = v.as_mut_slice(); s[0] = 9; val n = v.len()`）→ 零诊断通过（可写切片与原宿主并发共存）。
3. **既有 `mut dyn` 独占范式实测**：`E0106-N4.jn`（`val d: mut dyn Tm = s; d.shrink(); return s.len()`）→ 精准报 `E0106`“位置 `s` 被 `d` 独占借用（`mut dyn`），借用期禁只读访问”。
4. **存量语料规模实测（`compiler/tests/spec_corpus/`）**：`mut <id>: []...` 形参共 **41 处**，`new stack ` 共 **43 处**，`arena(mut) []` 共 **45 处**，涉及 `as_slice()` / `as_mut_slice()` 共 **106 个文件**。

---

## 2. A / B / C 三角取舍

| 维度 | 取舍与效果 |
| :--- | :--- |
| **A（低心智负担与消除 AI 幻觉）** | **显著提升**：遵循“显式声明优于隐式暗箱”。看到 `[]T` 100% 确定只读共享，看到 `mut []T` 100% 确定可变独占；彻底消除 `mut s: []T` 的语义二义性（区分“移动只读游标 `mut cur: []u8`”与“原地修改元素 `s: mut []i64`”）；全语言 5 类视图窗口（`str`、`[]T`/`mut []T`、`dyn`/`mut dyn`、`borrow`/`borrow(mut)`、`arena`/`arena(mut)`）统一为同一套心智模型。可接受代价：部分 API 成对出现（`as_slice`/`as_mut_slice`、`slice`/`slice_mut`、`split_at`/`split_at_mut`），且 `mut []T` 存活期内读长度须写 `m.len()` 而非 `v.len()` |
| **B（L0 内存安全与形式化简洁性）** | **质的飞跃**：从根源消灭整类切片可变别名悬垂。无需 `!ro` 隐式只读标记及其跨函数边（`retRo`/`destsRo`），无需跨切片别名 `!ef`（`elemFrozen`）及其跨函数边（`retEf`/`destsEf`），`D233`/`D335`/`D337`/`D367` 全部从结构上消亡；单根元素借用（`val ev = m[0].as_slice(); m[0] = own e`）直接由最基础的 `FrozenByView`（`E0202`）覆盖 |
| **C（零成本与原生优化潜力）** | **零运行期开销 + 正收益**：`mut []T` 与 `[]T` 物理布局完全同构（$2P$ 字节 `{ ptr, len }`，64 位 16B / 32 位 8B，零 tag、零额外运行期检查）；单向降级 `mut []T → []T` 为零指令；更关键的是，C99 后端可对 `mut []T` 形参获得严格的无别名（`restrict`）前提，开启自动向量化与冗余加载消除（目标值，待阶段 4 实测） |

---

## 3. 完整语言与类型系统设计

### 3.1 语法与 EBNF（`next/00` 附录 A）

完全复用现有 `[ "mut" ] , "dyn" , TypePath` 的前缀对称写法（记号候选对比见 §8 `Q1`）：

```ebnf
BaseType        = ScalarType
                | RefCtor , [ "?" ] , TypeExpr
                | "[" , Expr , "]" , [ "?" ] , TypeExpr
                | [ "mut" ] , "[" , "]" , [ "?" ] , TypeExpr   (* []T 只读切片 / mut []T 独占可变切片；[]? T ≡ ([]T)?，mut []? T ≡ (mut []T)?；[]T? 与 mut []T? 报 W0304 *)
                | [ "mut" ] , "dyn" , TypePath
                | ...
```

**无歧义解析规则（LL(2) / LL(3)）**：
1. `BaseType` 中 `"mut"` 后跟 `"["` + `"]"` 解析为可变切片 `TypeSlice { mutable: true, elem }`，后跟 `"dyn"` 解析为 `TypeDyn { mode: "mut" }`；
2. 可空前缀与 `P-27` 完全同构：`mut []? T` ≡ `(mut []T)?`，打印器统一规范为 `mut []? T`；裸写 `mut []T?` 在元素由后缀 `?` 产出时与 `[]T?` 同报 `W0304_AMBIGUOUS_NULLABLE_ELEMENT`（提示写 `mut [](T?)` 或 `mut []? T`）；
3. `FnTypeParam = [ ParamMode ] , TypeExpr` 与现行 `mut dyn` 保持同一条前瞻规则（`rd_parser.ts:877`）：`fn(mut []T)` 中的 `mut` 归属类型 `mut []T`（非 `ParamMode`）；确需在函数接口类型中表达“可重绑只读切片”时写 `fn(mut ([]T))`，表达“可重绑可变切片”时写 `fn(mut mut []T)`；
4. 形参声明 `Param = [ "mut" | "own" ] Ident ":" TypeExpr` 绝无歧义（冒号明确分隔参数模态与类型）：
   - `fn sum(s: []i64)`：只读切片，不可重绑 `s`，不可写元素；
   - `fn parse(mut cur: []u8)`：只读切片，**可重绑游标** `cur = cur[1..]`，不可写元素；
   - `fn sort(s: mut []i64)`：独占可变切片，不可重绑 `s`，**可写元素** `s[i] = v` / `s.swap(i, j)`；
   - `fn drain_prefix(mut s: mut []i64)`：独占可变切片，**既可重绑游标 `s = s.slice_mut(...)`，又可写元素**。

### 3.2 类型特征谓词、兼容关系与单向降级（`core/01`、`core/03`、`next/01`）

1. **特征谓词（`next/01 §4.3` 封闭表新增 `mut []T` 行，与 `mut dyn Trait` 完全一致）**：
   - `IsView(mut []T) = true`（`IsView` 传染至含其的元组/结构）；
   - **`IsExclusiveView(mut []T) = true`**（与 `mut dyn Trait` 并列构成 Jenny 的两类独占视图；`[]T`、`str`、`dyn Trait`、`fn(...)` 为非独占只读视图）；
   - `NonView = false`、`Boxable = false`、`ArenaStorable = false`、`TreeOnly = false`、`Send = false`、`Sync = false`、`DomainBound = false`、`NeedsDrop = false`、`TrivialCopy = false`、`UniqueMove = false`、`SharedValue = false`（视图与四特征正交，`fn[copy m]` 报 `E0225`）；
   - 组合矩阵（`next/00 §1.7.1`）：`heap mut []T`、`gc mut []T`、`handle mut []T`、`borrow mut []T`、`arena mut []T`、`Vec<mut []T>`、`SlotBuf<mut []T>` 全部因 `IsView` 静态拒绝（具体位置 `E0203`，泛型实例化 `E0305` / `E0515`；`arena(mut) []T` 是 `RefCtor` 自己的语法，不经 `mut []T`）。
2. **单向只读降级（`core/01 §1.4`）**：
   - **`mut []T ⪯ []T`**（与现行 `mut dyn Trait ⪯ dyn Trait` 同构）：允许在期望 `[]T` 的位置（只读实参、`val r: []T = m`、`return`、只读方法接收者 `self: []T`）直接使用 `mut []T`；
   - 反向 `[]T → mut []T` 严禁（报 `E0345_TYPE_MISMATCH`，附修复提示：如需可变切片请从可变宿主调用 `.as_mut_slice()` 或使用 `mut []T`）；
   - 泛型实参位**不协变**：`Box<mut []T>` / `Pair<mut []T, ...>` 与 `Pair<[]T, ...>` 互不兼容；
   - 可空提升：`mut []T ⪯ mut []? T`、`null ⪯ mut []? T`、`mut []? T ⪯ []? T`（单向可空降级；见 `Q7`）。
3. **`typeid` / `sizeof` / `alignof`**：
   - `sizeof<mut []T>() == 2P`、`alignof<mut []T>() == P`（与 `[]T` 同构）；
   - `typeid<mut []T>()` 因 `IsView` 报 `E0340`（与 `[]T` / `mut dyn` 一致）。

### 3.3 L0 所有权与借用公理（核心规则，零隐式状态）

#### 规则 1：只读切片 `[]T`（共享、恒只读）
- **创建**：`v.as_slice()`、`a.as_slice()`、`s.slice(start, len)`、`v[i..j]`、`a[i..j]`、`s[i..j]`、`str.as_bytes()`、`arena []T.get()?` 均产出 `[]T`。
- **锁语义**：创建时令 `Origin` 源进入 **`FrozenByView`**（允许宿主只读访问、允许并存多份只读 `[]T`，禁止写宿主/`mut`/`own`/`drop`/重赋值，`E0202`）。
- **绝对只读**：对任何 `[]T`（不论绑定是 `val` 还是 `var`，不论宿主是 `val` 还是 `var`）尝试写元素（`s[i] = rhs`、`s[i] += rhs`、`s[i].f = rhs`、`s[i].mut_m()`、`f(mut s[i])`、`s.swap(...)`）一律报 **`E0106_READONLY_PARAM_MUTATION`**（提示改用 `mut []T` / `.as_mut_slice()`）。
- **自由复制**：`val r2: []T = r1`、`var cur: []T = r1` 按位复制视图描述符，继承 `Origin`，无别名安全风险。

#### 规则 2：独占可变切片 `mut []T`（创建即 `MutBorrowed` 双向独占锁）
- **创建入口（全部显式，零隐式构造）**：
  1. `v.as_mut_slice()`（`v: Vec<T>`）与 `a.as_mut_slice()`（`a: [N]T`）：接收者要求 `mut self`（宿主须为可写且 `Alive` 未被任何视图/借用冻结，否则报 `E0106` / `E0202`），返回 `mut []T`，`Origin = PlaceRoot(self)`；
  2. `new stack [n]T { fill: v }`（`next/07`）：直接返回 `mut []T`，`Origin = {LocalFrame}`（新分配的帧内独占缓冲，无已有宿主需要锁定）；
  3. `arena(mut) []T.get_mut()?`（`next/04 §6.6`）：返回 `mut []T`，`Origin = {局部绑定}` 并持 `KR`（维持 `E0325` 禁整段传出、`E0328` 禁逃逸）；
  4. 从已有 `m: mut []T` 显式重借子切片：`m.slice_mut(start, len) -> mut []T`、`m.split_at_mut(mid) -> (mut []T, mut []T)`（区间下标 `m[i..j]` 是否产出 `mut []T` 见 `Q5`）。
- **双向独占锁（`MutBorrowed`，完全复用 `mut dyn` 的 `exclusiveHit`）**：
  - 当局部绑定 `m: mut []T` 存活于词法作用域 `Live(m)` 内，对 `Origin(m)` 中每个词法宿主根 `r` 施加 **`MutBorrowed(m)` 独占锁**：
    - 对 `r` 的任何写、`mut`、`own`、`drop`、重赋值、再取 `as_mut_slice()` → 报 **`E0202_VIEW_INVALIDATION`**；
    - 对 `r` 的任何直接只读访问、读字段、调 `self` 方法（如 `v.len()`）、再取 `as_slice()` → 报 **`E0106_READONLY_PARAM_MUTATION`**（“位置 `r` 被 `m` 独占借用（`mut []T`），借用期禁只读访问”，与 `E0106-N4.jn` 逐字对称！）。
  - 块出口 `m` 结束 `Live` 后，自动解除 `r` 的 `MutBorrowed` 锁（与 `E0106-P3.jn` 一致）。
- **可写权限在类型本身**：即使局部绑定写作 `val m: mut []T = v.as_mut_slice()` 或形参写作 `fn sort(m: mut []T)`，`m` 本身即可写元素（`m[i] = v`、`m[i] += v`、`m[i].f = v`、`m[i].mut_m()`、`f(mut m[i])`、`m.swap(i, j)`）；`var m: mut []T` / `mut m: mut []T` 仅额外开放对切片变量头自身的重赋值（如游标推进 `m = m.slice_mut(1, m.len() - 1)`）。

#### 规则 3：`mut []T` 禁止自由复制 —— 四种受控流向（重借 / 降级 / 传参 / 自重绑）
这是堵死“就算锁了 `outer`，也能 `val r = m; g(r, m)`”的核心防线：

1. **只读降级借出（`mut []T → []T`）**：
   - `val r: []T = m`、`val r: []T = m[a..b]`、`val ev: []U = m[0].as_slice()`、`read_fn(m)`：
   - 所得只读视图 `r` 的 `Origin` 为 **`{m} ∪ Origin(m)`**（既包含 `m` 自身根，又继承宿主寿命供逃逸检查）。
   - 在 `r` 存活期内，`m` 进入普通 **`FrozenByView(r)`**：禁止经 `m` 写元素、`m.swap`、再重借 `mut []T`、或把 `m` 传给 `mut []T` 形参（一律报 **`E0202`**）；允许经 `m` / `r` 只读。`r` 死亡后 `m` 恢复独占可写！
2. **可变重借（`mut []T → mut []T`）**：
   - `val sub: mut []T = m.slice_mut(a, len)`、`val m2: mut []T = m`：
   - 不产生两个并发可写副本，而是将 `sub` / `m2` 视为对 `m` 的**独占重借**：`Origin(sub) = {m} ∪ Origin(m)`，于是 **`m` 自身进入 `MutBorrowed(sub)` 双向独占锁**！在 `sub` 存活期内，经 `m` 读或写一律报 `E0106` / `E0202`；`sub` 死亡后 `m` 自动恢复可用。
3. **函数调用传参（调用期临时重借，详见 `Q3`）**：
   - 调用 `sort(m)`（形参 `s: mut []T`）时，在本次调用的求值与执行期间，`m` 进入本次调用的独占预约（`res.mut` 含 `m` 与 `Origin(m)`）：
     - 同调用内 `g(m, m)`、`g(r, m)`、`g(m, r)`、`g(outer, m)` 当场报 **`E0106`**；
     - 调用结束后临时重借归还，`m` 继续保持可用（无需写 `own m`，也不会消费 `m`）；
     - 若形参为 `mut s: mut []T`（要改调用方切片变量头），调用点写 `advance(mut m)`，同样在调用期独占锁定 `m`。
4. **自重绑推进游标（`var m: mut []T = ...; m = m.slice_mut(1, n)`）**：
   - 当赋值左值 `m` 与右值重借源是**同一绑定 `m`**（且右值未将 `m` 分叉泄露给其他存活绑定）时，属于原地收窄独占区间：旧 `m` 槽被新子切片原子覆写，`m` 的 `Origin` 保持原宿主不变（**不**把 `m` 自身加入 `Origin(m)`，避免自我锁死），合法放行！
   - 若右值来源是另一局部绑定 `m2`（`m = m2.slice_mut(...)`），按第 2 条锁定 `m2` 且受 `E0203` 寿命比较检查（若 `m2` 声明晚于 `m`，报 `E0203`）。

#### 规则 4：白盒不相交拆分 `split_at_mut`
```jenny
// library/builtin/scalars.jni（MutSlice<T> 内建白盒方法）
@builtin(builtin_fn, ret_view = "selfIn", drops = "none")
pub fn split_at_mut(self, mid: isize) -> (mut []T, mut []T)
  requires 0 <= mid && mid <= self.len()
  ensures result.p0.len() == mid && result.p1.len() == self.len() - mid
```
- **运行期前置**：`0 <= mid && mid <= self.len()`，越界触发可恢复故障 `INDEX_OUT_OF_BOUNDS`；
- **静态借用语义**：
  - `val (left, right) = m.split_at_mut(mid)`：`left` 和 `right` 均为 `mut []T`，两者的 `Origin` 均为 `{m} ∪ Origin(m)`，故 `left`、`right` 任意一个存活期间，`m` 与原宿主持续处于 `MutBorrowed` 双向独占锁；
  - **关键点**：`left` 与 `right` 属于同一次 `split_at_mut` 白盒解构出的**互不相交兄弟区间**（`[0, mid)` 与 `[mid, len)`），二者**互不锁死对方**，可同时读写 `left[i] = ...`、`right[j] = ...` 并同时传入 `merge(left, right)`！（具体防错规则：对 `val (a, b) = m.split_at_mut(mid)` 两个兄弟绑定赋予互斥区间组号 `splitGroup`，组内不同分量在调用点排他与 `exclusiveHit` 检查中互不冲突，但二者各自派生的子切片均继续共享同一 `Origin` 锁住 `m` 和原宿主、并继承各自的分量身份以防 `merge(left, left)`！）
  - **用户不得自行造假别名元组**：手写 `(m, m)` 或 `(m.slice_mut(0, 1), m.slice_mut(1, 1))` 在元组字面量构造处按 `core/02 §2.1` 第 2 条（同级字段求值即进入预约）当场报 **`E0106`**！

#### 规则 5：`mut []T` 在容器、结构体、闭包与 `for` 中的边界
1. **`for` 遍历**：`for x in m`（`m: mut []T`）对 `m` 施加只读借用遍历（`x` 借用绑定冻结 `m`，循环体内禁改 `m[i]`，普通 `E0202`）；若要边遍历边改元素，用下标循环 `for i in 0..m.len() { m[i] = ... }`（无借用绑定存活，零冲突）。
2. **单元素借用**：`val ev = m[0].as_slice()` 使 `Origin(ev) = {m} ∪ Origin(m)`，令 `m` 进入普通 `FrozenByView`，后续 `m[0] = own e` / `m.swap(...)` / `sort(m)` 一律报普通 `E0202`（**彻底删除 `!ef` 特殊标记与 `FlowImpl.retEf`/`destsEf`！**）。
3. **闭包捕获**：
   - `fn[m](...)` 捕获 `m: mut []T` 供闭包内修改元素时，闭包值自身在存活期内继承对 `m` 及 `Origin(m)` 的 `MutBorrowed` 独占锁（与 `fn[mut x]` 同口径）；
   - `fn[r, m](...)` 同时捕获同源 `r` 与 `m` 在闭包构造处即被 `MutBorrowed` 拦下（报 `E0106`/`E0202`）；
   - 逃逸到 `heap fn` / `gc fn` / 返回闭包统一报 `E0205`。
4. **结构体 / 枚举字段**：见 §8 `Q4`（推荐 4A：**与 `mut dyn Trait` 统一，支持但自动传染 `IsExclusiveView` 独占锁**，或 4B 首版先仅限元组支撑 `split_at_mut`、结构体/枚举字段报 `E0203`）。

---

## 4. 纸面推演（L0 无悬垂安全性证明草图）

**核心不变量 `I-MutSlice`（任意程序点 $p$）**：
> 对任意底层连续存储单元 $C$（`Vec<T>` 堆缓冲、`[N]T` 栈槽、`new stack` 帧栈缓冲或 `arena(mut) []T` 块槽）及其任意有效元素下标 $i$：
> 1. 若存在一个活跃的只读视图/借用绑定引用了 $C[i]$ 或 $C[i]$ 内部存储（经 `[]T`、`str`、`dyn` 或模式借用绑定），则在该程序点**不存在**任何可对 $C[i]$ 执行写操作的活跃路径；
> 2. 若存在一个活跃的 `mut []T` 绑定 $m$ 覆盖 $C[i]$，则 $m$ 是此刻唯一可达 $C[i]$ 的活跃路径（除尚未死亡的、已把 $m$ 锁住的更内层重借子视图外）。

**按入口归纳验证（全部 6 条路径）**：
1. **从宿主创建 `m: mut []T = v.as_mut_slice()`**：要求 `v` 处于 `Alive`（无任何活跃 `[]T`/`mut []T`/借用绑定指向 `v`），创建后 `v` 立即进入 `MutBorrowed(m)` 双向独占锁，禁止经 `v` 任何读写或再取切片 → 不变量成立。
2. **从 `m: mut []T` 降级出只读 `r: []T` 或元素视图 `ev = m[0].as_slice()`**：`r`/`ev` 的 `Origin` 含 `{m}`，使 `m` 立即进入 `FrozenByView`，在 `r`/`ev` 存活期禁止经 `m` 写入或重借 `mut []T` → 不变量成立（`D335`/`D337` 结构性消亡）。
3. **从 `m: mut []T` 重借 `sub: mut []T = m.slice_mut(...)`**：`sub` 的 `Origin` 含 `{m}`，使 `m` 立即进入 `MutBorrowed(sub)`，在 `sub` 存活期禁止经 `m` 任何读写 → 不变量成立。
4. **跨函数传参 `g(r, m)` / `g(m1, m2)`**：
   - 若 `r` 与 `m` 均来自宿主 `v`，则 `r` 与 `m` **根本不可能同时创建**（先 `r` 后 `m` 报 `E0202`，先 `m` 后 `r` 报 `E0106`）；
   - 若 `r` 来自 `m` 本身（`val r: []T = m`），则 `m` 已被 `r` 冻结，传 `m` 进 `g(r, m)` 当场报 `E0202`；
   - 若 `m1` 与 `m2` 为 `split_at_mut` 兄弟，内建前置 `0 <= mid <= len` 保证 $[0, \text{mid}) \cap [\text{mid}, \text{len}) = \varnothing$，不覆盖同一 $C[i]$ → 不变量成立（`D367` 结构性消亡）。
5. **跨函数返回 `fn f(s: mut []T) -> mut []T` 或 `fn f(mut v: Vec<T>) -> mut []T`**：按 `core/03 §3.3` + `§3.7`，返回的 `mut []T` 将映射后的调用方源锁定为 `MutBorrowed`，直至返回切片死亡；局部变量派生的 `mut []T` 报 `E0207` → 不变量成立。
6. **只读切片 `[]T` 转存 `var l: []T = xs`**：类型仍是 `[]T`，所有写操作在类型层直接报 `E0106` → 不变量成立（`D233` 结构性消亡，无需 `!ro`）。

**连带清理的编译器隐式机制（大减负）**：
- 删除 `ownership_checker.ts` 中面向 `[]T` 的 `!ro` 令牌标记与 `FlowImpl.retRo`/`destsRo`（注：`String`/`str.as_bytes()` 返回 `[]u8` 天生只读，也不再需要 `!ro`！）；
- 删除 `ownership_checker.ts` 中面向 `[]T` 的 `!ef`（`elemFrozen`）标记、`elemFrozenHit` 与 `FlowImpl.retEf`/`destsEf`；
- 删除 `rootPath` 中 `as_mut_slice()` 的临时右值特判（若 `Q3` 选 3A）；
- 关闭观察项 [`AF1`](../../../ledger/ai_friction.md#af1) 与开放 🔴 Major [`D367`](../../../ledger/compiler.md#d367)。

---

## 5. 四张正交微矩阵（按 `spec_change_sop.md` §3 第 1 步必填）

### 微矩阵 1：`mut []T` × 参数三态 × 方法接收者

| 位置 / 形态 | `s: mut []T`（默认借用） | `mut s: mut []T`（可重绑） | `own s: mut []T`（移交） | `jrt` 独立检出方式 |
| :--- | :--- | :--- | :--- | :--- |
| **函数形参** | 可写元素 `s[i]=v` / `s.swap`；不可重赋 `s = ...`（`E0106`）；调用期独占借出实参，返回后实参恢复可用（`Q3=3A` 调用点写 `f(m)`） | 可写元素**且**可重赋 `s = s.slice_mut(...)`（回写调用方切片头，调用点写 `f(mut m)`） | `mut []T` 是视图（非 `NeedsDrop`），`own` 作用于视图按 `core/02 §2.1` 报 `W0203`（空操作）或改为按 `mut []T` 传参；调用后原 `m` 若仍在作用域按普通规则 | `jrt` 切片由 `{ arr/buf, start, len }` + 代际/释放版本校验；绕检写已释放容器触发 `[STALE_REF]` |
| **内建只读方法** `self: []T`（`len`/`get`/`slice`/`iterate` 等） | ✅ 瞬时单向降级 `mut []T ⪯ []T` | ✅ 瞬时单向降级 | — | 越界 `INDEX_OUT_OF_BOUNDS` |
| **内建写方法** `self: mut []T`（`swap`/`slice_mut`/`split_at_mut`） | ✅ 直接调用（不改 `s` 自身头） | ✅ 直接调用 | — | `swap`/`slice_mut`/`split_at_mut` 越界报 `INDEX_OUT_OF_BOUNDS` |
| **用户扩展 Trait 方法** `impl Ext for mut []T` | `self` 方法可原地写元素；`mut self` 方法须绑定可重绑 | `self` 与 `mut self` 均可 | `own self` 按视图值转发 | `jrt` `recvNode` 按 `mut []T` 分派（见 §6） |
| **自动脱壳** | ❌ 切片无自动脱壳（同 `[]T`） | ❌ | ❌ | `illtyped` |

### 微矩阵 2：`mut []T` × 可空 / 错误传播 / `dyn` 擦除 / 泛型约束 / 特化 `impl`

| 维度 | 规则 | 诊断码 | `jrt` 独立检出 |
| :--- | :--- | :--- | :--- |
| **可空提升** | `mut []T ⪯ mut []? T`，`null ⪯ mut []? T`，`mut []? T ⪯ []? T`；访问前须窄化（`is some(m)` / `!= null`） | 未窄化报 `E0339` / `E0345`；裸写 `mut []T?` 报 `W0304` | 未窄化解包报 `illtyped` |
| **错误传播（`!` / `?` / `catch`）** | `mut []T ! E` 合法（如 `arena(mut) []T.get_mut() -> mut []T ! ArenaError`）；`?` 传播与 `catch` 合流时保持独占锁与 `Origin` 并集；逃逸局部宿主报 `E0207` | `E0345`（通道不符）、`E0207`（局部返回） | 绕检返回局部 `new stack` / `Vec` 触发 `[STALE_REF]` |
| **栈 `dyn` 擦除** | 若 `impl Tr for mut []T`（或经降级 `impl Tr for []T`）：`val d: dyn Tr = m` 冻结 `m`（`FrozenByView`）；`val d: mut dyn Tr = m` 独占锁 `m`（`MutBorrowed`）；禁 `heap dyn` / `gc dyn` | 缺 `impl` 报 `E0512`；进 `heap dyn`/`gc dyn` 报 `E0203` | `jrt.dynOf` 指向 `m` 槽位，悬垂报 `[UAF]` / `[STALE_REF]` |
| **泛型约束** | `NonView` / `Boxable` / `ArenaStorable` / `Send` / `Sync` / `TrivialCopy` / `UniqueMove` / `SharedValue` 均为 `false`；满足 `Eq`/`Ord`/`Hash`（当 `T` 满足，经只读语义按元素比较） | 不满足约束报 `E0515`；具体入 `Vec<mut []T>` / `heap mut []T` 报 `E0203` | — |
| **特化 `impl` 与孤儿规则** | 仅允许在 Trait 定义包或（未来）`library/builtin` 写 `impl Trait for mut []T`；禁止用户写固有 `impl mut []T`（`E0513`）；`impl Tr for []T` 与 `impl Tr for mut []T` 目标不相交（合法并存，`[]T` 只匹配只读、`mut []T` 优先匹配 `mut []T`，若无则可经 `Q6` 决定是否回退 `[]T`） | 固有 `impl` / 孤儿 `E0513`；重叠 `E0317`；`drop` 钩子 `E0226` | `jrt` 方法分派按类型键区分 `[]T` 与 `mut []T` |

### 微矩阵 3：`mut []T` × 模式借用绑定 / 窄化锁 / 块出口寿命归属（`Locals(B)`）

| 维度 | 规则 | 诊断码 | `jrt` 独立检出 |
| :--- | :--- | :--- | :--- |
| **`val` 解构** | `val (l, r) = m.split_at_mut(k)` 产出两个带同 `splitGroup` 的独立独占绑定，锁住 `m` 与原宿主；普通 `(mut []T, i64)` 解构同理锁定元组宿主 | 解构后未等子绑定死亡即读写 `m` 报 `E0106` / `E0202` | 同源越界或释放宿主报 `[STALE_REF]` |
| **`match` / `if is` / `guard is` 窄化** | 对 `opt: mut []? T` 写 `if opt is some(m)`：`m` 为 `mut []T`，窄化臂内锁定 `opt`（`MutBorrowed`），禁写 `opt = null` 或读 `opt` | 臂内改 `opt` 报 `E0202`，读 `opt` 报 `E0106` | 绕检置空后访问报 `illtyped` / `[STALE_REF]` |
| **`for` 循环** | `for x in m` 走只读借用遍历，循环体内 `m` 处于冻结（禁写 `m[i]`）；不提供 `for mut x in m`（用索引 `for i in 0..m.len()`） | 循环体内写 `m[i]` 报 `E0202` | 绕检析构 `m[i]` 后读 `x` 报 `[STALE_REF]` |
| **块出口 `Locals(B)`** | 块尾值 `v_tail: mut []T` 若 `Origin(v_tail) ∩ Locals(B) != ∅`：经 `return` 逃出报 `E0207`，流入外层绑定/赋值/实参报 `E0202`（含 `new stack` 帧水位 `LocalFrame` 逃出函数报 `E0207`） | `E0207` / `E0202` | 绕检返回局部缓冲在 `jrt` 立即报 `[STALE_REF]` |

### 微矩阵 4：跨模块同名异源元素 / 类型别名展开 / 可见性等价性

| 维度 | 规则 | 诊断码 | `jrt` 独立检出 |
| :--- | :--- | :--- | :--- |
| **跨模块同名异源元素** | `mut []a.Item` 与 `mut []b.Item` 严格按元素 `declKey`（`pkg_id::mod::Item`）区分，互不兼容，且 `mut []a.Item` 不可降级为 `[]b.Item` | `E0345` | `jrt` 记录类型身份校验报 `illtyped` |
| **类型别名展开** | `type MutBytes = mut []u8`、`type MutSliceOf<T> = mut []T` 透明展开，与直写 `mut []u8` 完全等价（包括独占锁、降级 `MutBytes ⪯ []u8`、可空 `MutBytes? ≡ mut []? u8` 与配对 `.jni`/`.jn` 签名比对） | 配对失配报 `E0114`；`heap MutBytes` 展开后报 `E0203`（泛型代入 `E0305`） | 与直写完全一致 |
| **字段 / 类型可见性** | 经 `m: mut []S` 读写元素字段 `m[i].f` 同样受 `P-26` `E0519` 约束；公开 `.jni` 签名中 `mut []Priv` 遵守模块可见性规则 | `E0519` | — |

---

## 6. 正反例对照表（现状实测 vs 落地后）

| # | 场景代码 | 现状（`develop` `fa3e54b7` 实测） | 落地 `P-38` 后（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- |
| 1 | `val r = outer.as_slice(); var s = outer.as_slice(); g(r, mut s)`（`D367` 探针） | `check` **零诊断** / `jrt` **`[STALE_REF]`**（实测） | `s` 类型为只读 `[]Vec<i64>` 不可传 `mut []Vec<i64>`（`E0345`）；改 `outer.as_mut_slice()` 当场报 **`E0202`**（`outer` 已被 `r` 冻结） |
| 2 | `var s = outer.as_mut_slice(); val r: []Vec<i64> = s; g(r, s)` | 同根重借放行 → `[STALE_REF]` | `r` 存活期冻结 `s`，传 `s` 给 `mut []Vec<i64>` 当场报 **`E0202`** |
| 3 | `fn f(xs: []i64) { var l: []i64 = xs; l[0] = 9 }`（`D233`） | 靠隐式 `!ro` 报 `E0106` | `[]i64` 天生只读，直接报 **`E0106`**（无需 `!ro`） |
| 4 | `var v: Vec<i64> = ...; var s: []i64 = v.as_slice(); s[0] = 9` | `check` 零诊断（`D233` 允许，`AF1` 摩擦源） | `[]i64` 恒只读，报 **`E0106`**（提示改用 `val s: mut []i64 = v.as_mut_slice()`） |
| 5 | `fn sort(s: mut []i64) { s.swap(0, 1) }; sort(v.as_mut_slice())` | 须写 `fn sort(mut s: []i64)` + `sort(mut v.as_mut_slice())`（依赖 `rootPath` 特判） | `check` 零诊断、`jrt` 断言已排序（零特判，无 `mut v.as_slice()` 误写陷阱） |
| 6 | `var m: mut []i64 = v.as_mut_slice(); m[0] = 9; val n = v.len()`（原 `E0106-P26`） | `check` 零诊断（实测） | 报 **`E0106`**（`v` 被 `m` 独占借用，提示改为 `m.len()`） |
| 7 | `var m: mut []i64 = v.as_mut_slice(); m[0] = 9; val n = m.len()` | 合法 | `check` 零诊断、`jrt` 返回 `9 + n` |
| 8 | `fn parse(mut cur: []u8) -> isize { cur = cur[1..]; return cur.len() }` | 合法但与改元素语义混写 | `check` 零诊断、`jrt` 断言长度减 1；若写 `cur[0] = 0` 立即报 **`E0106`** |
| 9 | `val (l, r) = m.split_at_mut(2); l[0] = 10; r[0] = 20` | 无此原语 | `check` 零诊断、`jrt` 断言 `m[0]==10 && m[2]==20`；期间读/写 `m` 报 `E0106`/`E0202` |
| 10 | `val buf: mut []i64 = new stack [n]i64 { fill: 0 }; buf[0] = 42` | 写 `var buf: []i64 = new stack ...` | `check` 零诊断、`jrt` 断言 `buf[0]==42`；返回 `buf` 仍报 `E0207` |
| 11 | `val ev: []i64 = m[0].as_slice(); m[0] = own e`（`m: mut []Vec<i64>`） | 靠 `!ef` 报 `E0202` | 直接靠普通 `FrozenByView` 报 **`E0202`**（零 `!ef` 逻辑） |
| 12 | `var m: mut []i64 = v.as_mut_slice(); m = m.slice_mut(1, m.len() - 1); m[0] = 7` | 需用 `m = m[1..]` | 自重绑游标收缩 `check` 零诊断、`jrt` 断言 `v[1] == 7` |

---

## 7. 落地触点清单、实施拆分与回测反查

### 7.1 受影响触点清单

| 层 | 具体文件 / 模块 | 改动要点 |
| :--- | :--- | :--- |
| **规范卷** | `next/00` §1.5/§1.7/附录 A、`core/01` §1.4/§2、`core/02` §2.1/§3.5/§4.3、`core/03` §1.1/§3.1/§3.2/§3.3、`next/01` §1.2/§4.3、`next/04` §6.6、`next/07` §0–§2、`surface/03` §2、`next/08`（必要时文案刷新）、`next/10`（自动生成） | 新增 `mut []T` 语法与独占公理；收紧 `[]T` 恒只读；删去 `core/03 §3.2` `elemFrozen` 跨别名特段与 `core/02 §3.5` `as_mut_slice` 穿透特行 |
| **内建真值源** | `library/builtin/scalars.jni`（`Slice<T>` 去 `swap`，新增 `MutSlice<T>` 含 `swap`/`slice_mut`/`split_at_mut`/`as_slice`/`index_place`/`index_mut_place`/`Eq`/`Ord`/`Hash`；`[N]T.as_mut_slice -> mut []T`；`char.encode_utf8(self, dst: mut []u8)`）、`vec.jni`（`as_mut_slice -> mut []T`）、`arena.jni`（`arena(mut) []T.get_mut -> mut []T ! ArenaError`） | 运行 `grammar-sync`、`builtin-sync`、`diag-sync`、`attr-sync` |
| **编译器前端与语义** | `core/ast.ts`（`TypeSlice.mutable?: boolean`）、`frontend/rd_parser.ts`（`parseBaseType` / `parseTypeFn`）、`sema/types.ts`（`showType` / `typeKey` / `implEntityKey`）、`sema/predicates.ts`、`sema/builtin_sync.ts`、`verify/decl_check/{compat,member_access,call_sig,check,decl_index}.ts`、`frontend/blueprint_signature.ts` | 支持 `mut []T`、`mut []T ⪯ []T` 单向降级、方法与扩展 Trait 解析、`new stack` 产出 `mut []T` |
| **所有权检查器** | `verify/ownership_checker.ts`、`verify/borrow_cfg/` | 泛化 `exclusiveHit` 至 `isExclusiveViewTy`（`mut dyn` + `mut []T`）；加 `mut []T` 重借 / 降级 / 自重绑 / `split_at_mut` 组号；**删除 `[]T` 的 `!ro`、`!ef`、`retRo`/`destsRo`/`retEf`/`destsEf` 及 `as_mut_slice` 临时 `rootPath` 特判** |
| **后端与 `jrt`** | `backend/js/gen.ts`、`runtime/jrt.ts` | `jrt.ts` 新增 `split_at_mut`、`slice_mut` 与 `recvNode` 对 `mut []T` 分派；其余物理表示与 `[]T` 共享 |
| **形式化预言机（`E42`）** | `formal/JennyCore/Predicates.lean` + `formal/vectors/f1_predicates.json` | 新增 `mut []T` 谓词行与组合矩阵格（或按 SOP 暂登 `FMxx` 再同步清零） |
| **语料与文档** | `compiler/tests/spec_corpus/`（迁移约 41 处 `mut x: []T` 与 `D233`/`P-37`/`new stack`/`arena(mut) []T` 用例 + 新增微矩阵 1～4 专测）、`compiler/tests/runtime/`、`docs/design/specs/tests/35_k0_axiom_examples.md`、`docs/design/specs/tests/regression_catalog.md`、`.agents/skills/jenny-coding/SKILL.md` | 同步关闭 `D367` 与 `AF1` |

### 7.2 建议实施拆分（2～3 单串行，零中间撕裂态）
1. **`P38-1`（规范、真值源与核心语法/类型/检查器主切换）**：同批切换规范卷、`next/00` + `library/builtin/*.jni` 生成物、`rd_parser`/`decl_check`/`ownership_checker`/`jrt` 与存量语料迁移，关闭 `D367`、`AF1`，全量门禁 `regress --full --with-cli` 46/46 通过；
2. **`P38-2`（`split_at_mut` 兄弟组精细检查、四张微矩阵全量正反例锁与形式化 `E42` 同步）**：补齐 `mut []T` 跨模块/别名/可空/窄化/闭包/扩展 Trait 五维留出级语料，`formal/` 同步清零 `formal_lags`，更新 `jenny-coding` Skill；
3. **与当前红牌清障的并行关系**：`P-38` 评审与拍板期间，可**完全并行**推进 `D352`～`D358`（`jrt` 故障拆除 + 退役 `T19`）与 `D359`～`D362`（控制流消费与 `gen.ts`）；`P38-1`/`2` 合入后再跑 `S2.8-Z` 正式升格、`v0.2` 规范归档净版重写与 `std` Wave 1A！

### 7.3 回测反查（按 `regression_catalog.md` §2）
- 触及位置：`core/01 §1.4/§2`、`core/02 §2.1/§3.5/§4`、`core/03 §1.1/§2/§3.1–§3.7`、`next/00`、`next/01 §1.2/§4.3`、`next/04 §6.6`、`next/07 §2`、`next/10`；
- 对应必回测公理：`A1`、`A2`、`A3`、`A4`、`A5`、`A6`、`A8`、`A9`、`A10`、`A12`、`A13`；
- 对应必回测套件：`E1`、`E2`、`E3`、`E4`–`E10`、`E12`–`E16`（含 `E16x`）、`E18`、`E20`、`E23`、`E24`、`E25`、`E26`、`E27`–`E29`、`E32`–`E34`、`E42`、`E46`。

---

## 8. 待用户裁定项（`P38-Q1`～`Q8`，集中一次拍板）

| 编号 | 议题 | 选项 | 建议 |
| :--- | :--- | :--- | :--- |
| **`P38-Q1`** | 可变切片的语法记号 | **A（推荐）**：**`mut []T`**（可空 `mut []? T`，与 `mut dyn Trait` 100% 同构；`FnTypeParam` 中 `fn(mut []T)` 优先按类型解析，同 `fn(mut dyn Show)`）<br>**B**：`[mut]T`（可空 `[mut]? T`，`FnTypeParam` 零特判，但易与定长数组 `[N]T` 视觉混淆，与 `mut dyn` 不对称） | **选 A** |
| **`P38-Q2`** | 只读 `[]T` 是否彻底取消宿主权限跟随（即 `var s: []i64 = v.as_slice(); s[0] = 9` 永远报 `E0106`） | **A（推荐）**：**是**，彻底废除 `!ro` 与 `AF1` 摩擦，任何 `[]T` 恒只读<br>**B**：保留兼容过渡期 | **选 A**（本提案核心意义所在） |
| **`P38-Q3`** | 传参给 `fn sort(s: mut []T)` 时调用点要不要写 `mut` | **A（推荐）**：**不强制写 `mut`**——直接写 `sort(m)` / `sort(v.as_mut_slice())`（类型 `mut []T` 与 `.as_mut_slice()` 已显式表达可变借用，零 `rootPath` 特判；仅形参声明 `mut s: mut []T` 重绑切片头时调用点写 `mut m`）<br>**B**：强制写 `sort(mut m)` / `sort(mut v.as_mut_slice())`（保留 `as_mut_slice` 的 `rootPath` 临时穿透特判） | **选 A** |
| **`P38-Q4`** | `mut []T` 能否作为 `struct` / `enum` 字段（元组 `(mut []T, mut []T)` 必放行以支撑 `split_at_mut`） | **A（推荐）**：**首版仅允许元组（支撑 `split_at_mut`），禁止 `mut []T` 进 `struct` / `enum` / `[N]T` 字段（报 `E0203`）**——极大收窄独占视图传染面，待 `std` 实测确有需求再放开<br>**B**：放开 `struct` / `enum` 字段并整结构传染 `IsExclusiveView` 独占锁 | **选 A**（极简收敛，防结构体嵌套独占锁爆炸） |
| **`P38-Q5`** | `m: mut []T` 上的区间下标 `m[i..j]` 返回类型 | **A（推荐）**：**全部区间下标 `v[i..j]` / `a[i..j]` / `s[i..j]` / `m[i..j]` 一律只读返回 `[]T`**；可变子切片显式写 `m.slice_mut(start, len)` 或 `m.slice_range_mut(i..j)`（彻底消除下标隐式拿独占锁的歧义）<br>**B**：`m[i..j]` 对 `mut []T` 返回 `mut []T`，对 `Vec`/`[N]T`/`[]T` 返回 `[]T` | **选 A**（或同步提供 `m.slice_mut` 与 `m.slice_range_mut` 兼顾区间语法） |
| **`P38-Q6`** | 用户扩展 Trait：`impl Ext for []T` 的只读方法能否在 `m: mut []T` 上直接点调用 | **A（推荐）**：**允许**——`mut []T` 经单向降级可调用 `[]T` 上的所有只读 `self` 方法（含内建方法与扩展 Trait 只读方法），`mut []T` 专属 `impl` 优先；避免 `std.slice` 把每个只读方法写两遍<br>**B**：严格不回退，要求显式写 `m.as_slice().ext_fn()` | **选 A** |
| **`P38-Q7`** | 可空可变切片的单向降级 `mut []? T ⪯ []? T` | **A（推荐）**：**允许**（与 `S ⪯ T ⇒ S? ⪯ T?` 的 `core/01 §1.4` 通用规则一致）<br>**B**：禁止，须先窄化再降级 | **选 A** |
| **`P38-Q8`** | 与 Wave 3 `S2.8-Z` 及 `std` Wave 1A 的排期衔接 | **A（推荐）**：**抢在 `S2.8-Z` 正式升格、`v0.2` 净版规范 `Spec-Clean` 与 `std` Wave 1A 之前落地 `P-38`**（并行推进 `D352`～`D362` 红牌清障），一次性把净版规范与标准库建在显式 `[]T` / `mut []T` 地基上<br>**B**：先按旧 `[]T` 补 `D367` 方案 A 升格 `S2.8-Z`，`P-38` 推迟至 `v0.3` | **选 A**（现在是成本最低的唯一黄金窗口） |

---

## 附录 A：独立红队评审报告（claude-acceptance，2026-12-03）

- **评审人：** `claude-acceptance`（非提案作者），交接单 [`T-20261203-p38-mut-slice-redteam-review`](../../../handoff/T-20261203-p38-mut-slice-redteam-review.md)
- **依据：** [规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步（独立评审 + 四张微矩阵边界预扫）
- **基线：** `develop` @ `62df1396`（含本提案 `0dd2aa1c`）；评审在独立 worktree 分支 `T-20261203-p38-mut-slice-redteam-review` 上做，未改任何现行规范卷、真值源、生成物、编译器源码或语料。
- **实测探针：** [`docs/tests/2026-12-03_p38_review_probes/`](../../../tests/2026-12-03_p38_review_probes/)（16 个 `Q*.jn`，复跑：`bash docs/tests/2026-12-03_p38_review_probes/run_probes.sh .`，提交态 16/16 与头部 `expect` / `run` 一致，退出码 `0`）。`mut []T` 尚不能解析，所以探针用现行 `mut dyn` 代替——提案 §1.1、§3.3 规则 2、§7.1 都说要“完全复用 `mut dyn` 的 `exclusiveHit`”，`mut dyn` 现状就是 P-38 打算沿用的地基。

### A.1 总体结论：需修订后再拍板（建议出 `v2`）

**方向认可。** 把“窗口能否重绑”和“能否经窗口写元素”拆成两个正交维度，让 `[]T` 恒只读、`mut []T` 独占可写，是 `D233` / `D335` / `D337` / `D367` / `AF1` 连环复发的正确根因方向，符合铁律 5 的结构方案要求。`Q1`、`Q2`、`Q5`、`Q6`、`Q7` 的推荐项本评审同意。

**但当前文本不能拍板。** 提案把健全性押在“复用 `mut dyn` 的独占锁”上，而实测表明 `mut dyn` 的独占锁只锁宿主、**不锁独占视图绑定本身**：经独占视图派生、复制、返回、闭包捕获、泛型转手出来的第二条路径都不受约束，6 个探针 `check` 零诊断、`jrt` 报 `[STALE_REF]`（B1、B2）。规则 3 的 `{m} ∪ Origin(m)` 方向对，但只写了直接绑定这几种情况，返回、闭包、泛型、`dyn` 转发、`FlowImpl` 这几条通道仍是“映射后的调用方源”即拍平语义，落地后会原样重现这些漏洞。

| 级别 | 条数 | 编号 |
| :--- | :-: | :--- |
| **Blocker** | 2 | B1 独占性缺少承载者（借链令牌未定义，`mut dyn` 基线实测 6 处漏洞）；B2 写权随类型走 + 泛型替换可复制独占视图 |
| **Major** | 7 | M1 借链与存储 Origin 混用致 `E0207`/`E0203` 误拒；M2 `splitGroup` 欠定义且多余；M3 `!ro`/`!ef` 删除清单不全、S4 选项 a 与拆分解构冲突；M4 `Q3=3A` 与 `mut dyn` 调用点规则不同构、`arena(mut) []T` 派生值成二等值；M5 词法锁摩擦未量化；M6 `jrt` 无法独立检出独占违例；M7 影响面与 `std` 迁移清单低估 |
| **Minor** | 9 | m1–m9 |

**另需登记的基线既有缺陷（建议）：** B1/B2 列出的 `mut dyn` 漏洞（探针 Q01、Q01c、Q01d、Q02、Q04、Q05、Q11）与 P-38 无关，**现行规范和编译器就有**，属于新检出的 🔴 Major。按交接单范围本评审没有改台账，建议用户确认后在 [`docs/ledger/compiler.md`](../../../ledger/compiler.md) 领号登记，并决定是否并入 P-38 一起关闭（见新增 `Q9`）。

### A.2 现状断言复测

| 提案断言 | 复测结果 |
| :--- | :--- |
| §1.2-1 `D367` 探针 `check` 零诊断、`run --fn bad` 报 `[STALE_REF]`（`:8:10`） | ✅ 复现（`62df1396`） |
| §1.2-2 `E0106-N86` 报 `E0106`，修复建议同时给出 `.as_mut_slice()` 与 `var s` 两条路 | ✅ 复现 |
| §1.2-2 `E0106-P26` 零诊断 | ✅ 复现 |
| §1.2-3 `E0106-N4` 报 `E0106`“被 `d` 独占借用” | ✅ 复现；同时说明锁是**词法**的——`d.shrink()` 已是 `d` 的末次使用，之后读 `s` 仍报错（与 M5 相关） |
| §1.2-4 语料计数：`mut <id>: []` 41 处、`new stack` 43、`arena(mut) []` 45、`as_slice`/`as_mut_slice` 106 个文件 | ⚠️ 前者实测 **42 处 / 34 个文件**，其余三项一致；且只数了 `spec_corpus/`，见 M7 |
| §1.1 “`mut dyn` 创建即对宿主施加 `MutBorrowed` 双向独占锁”（`ownership_checker.ts:3462`） | ✅ 行号对；但锁只覆盖宿主，**不覆盖 `mut dyn` 绑定自身**（B1） |
| §3.1-3 `fn(mut []T)` 与 `mut dyn` 共用 `rd_parser.ts:877` 前瞻规则 | ✅ 行号对；`mut []` 需 LL(3)（m6） |
| `Q3` “`mut []T` 与 `mut dyn` 100% 同构”、可复用 `paramEffMode` | ❌ 现行 `mut dyn` 形参的调用点**必须写 `mut`**（Q03：`use1(s)` → `E0106`“调用 mut 形参 d 必须写 mut”；`paramEffMode` 在 `ownership_checker.ts:4430` 把 `mut dyn` 形参折算成 `mut` 模式）。`3A` 恰好与之相反（M4） |
| §3.1、§6 第 8 行 `cur = cur[1..]` | ❌ 现行文法 `RangeExpr = BitOrExpr , [ ( ".." \| "..=" ) , BitOrExpr ]`（next/00 附录 A），上界必填；Q07b 报 `E0105`（m1） |

### A.3 Blocker

#### B1：独占性缺少承载者——“借链令牌”未定义，所借鉴的 `mut dyn` 基线实测 6 处漏洞

**机制证据。**

- `ownership_checker.ts:2670`：标识符的来源直接拍平为绑定的 `Origin`（`for (const t of b.origin) out.add(t)`）。从视图 `x` 再派生的视图，`Origin` 里只有宿主令牌，**没有 `x` 本身**。
- [core/03 §3.1](../core/03_views_and_origin.md) 第 2 条（L123）明文规定：源表达式已是 `dyn` / `mut dyn` 时“按值转发其胖指针（`Origin(d)` 保持不变，不叠加 `PlaceRoot(d)`）”。规范本身就允许 `mut dyn` 被复制。
- `exclusiveHit`（`:3462`）只检查“当前访问的绑定是否被某个 `mut dyn` 的 `Origin` 点名”。宿主被点名，独占视图绑定本身从不被点名。

**实测（全部 `check` 零诊断）：**

| 探针 | 写法（`d: mut dyn Tw = outer`） | `jrt` |
| :--- | :--- | :--- |
| [Q01c](../../../tests/2026-12-03_p38_review_probes/Q01c_mutdyn_single_peek_wipe.jn) | `val ev = d.peek(); d.wipe(); ev[0]`（只有一个独占视图，经它派生的只读视图不冻结它） | `[STALE_REF]` |
| [Q01d](../../../tests/2026-12-03_p38_review_probes/Q01d_mutdyn_copy_alias_noview.jn) | `val d2: mut dyn Tw = d; d.wipe(); d2.wipe()`（两个同源独占视图并存） | 无故障（违例本身无法被 `jrt` 发现，见 M6） |
| [Q01](../../../tests/2026-12-03_p38_review_probes/Q01_mutdyn_copy_alias.jn) | `val d2 = d; val ev = d.peek(); d2.wipe()` | `[STALE_REF]` |
| [Q04](../../../tests/2026-12-03_p38_review_probes/Q04_mutdyn_return_flatten.jn) | `fn pass(d: mut dyn Tw) -> mut dyn Tw { return d }`；`val d2 = pass(mut d); val ev = d2.peek(); d.wipe()` | `[STALE_REF]` |
| [Q05](../../../tests/2026-12-03_p38_review_probes/Q05_mutdyn_closure_capture.jn) | `val cb = fn[d]() -> i64 { return d.wipe() }; val ev = d.peek(); cb()` | `[STALE_REF]` |
| [Q11](../../../tests/2026-12-03_p38_review_probes/Q11_generic_id_mutdyn.jn) | `fn id<U>(x: U) -> U`；`val d2 = id(d); val ev = d2.peek(); d.wipe()` | `[STALE_REF]` |

**对 P-38 的影响。** 规则 3 给 `val r: []T = m`、`val sub = m.slice_mut(…)`、`m[0].as_slice()` 写了 `Origin = {m} ∪ Origin(m)`，方向正确，但：

1. §4 第 5 条跨函数返回写的是“将**映射后的调用方源**锁定为 `MutBorrowed`”。按现行 `FlowImpl` 映射，结果就是拍平后的宿主，等同 Q04：`fn keep(s: mut []T) -> mut []T { return s }`，`val k = keep(m)` 后 `m` 与 `k` 同时可写。
2. 规则 5.3 说闭包“与 `fn[mut x]` 同口径”，可是现行 `fn[x]` 捕获视图时复制的就是拍平后的 `Origin`，等同 Q05。
3. `dyn` 转发（`val d: mut dyn Tr = m` 之后再 `val d2 = d`）、`FlowImpl.dests` 出参（`fn stash(s: mut []T, mut out: mut []T) { out = s }`）、`FlowContract` 跨模块元数据、`?` / `catch` / `if` / `match` 合流，提案都没提到。
4. §7.1 的检查器触点只写了“泛化 `exclusiveHit` 至 `isExclusiveViewTy`”。只做这一项，`mut []T` 会完整继承上表全部漏洞；`!ef` 删除后（M3），`val ev = m[0].as_slice(); sort(m)` 一类写法也会重新放行。

**修复建议（`v2` 必写）：**

- **(a) 借链令牌。** 每个独占视图绑定 `x` 有一个 `loan:x@seq` 令牌。凡是从 `x` 派生、复制或转手出来的值，在其 `Origin` 中加入 `loan:x`（不论是只读降级还是独占重借），并保留 `x` 的存储令牌。`exclusiveHit` 与冻结判定同时认存储令牌和借链令牌。
- **(b) 流向分类表。** 对独占类型（含包含独占视图的元组、可空、错误联合）的每一种语法流向逐行规定：是“独占重借”（来源须 `Alive`，派生后来源进入 `MutBorrowed`）还是“共享重借”（来源进入 `FrozenByView`），以及加哪些令牌。流向至少包括：绑定初始化、赋值、元组字面量分量、传给 `mut []T` / `[]T` / 泛型 `U` 形参、`return`、`dests` 出参、闭包捕获、`dyn` / `mut dyn` 擦除与转发、各种合流。`FlowImpl` / `FlowContract` 要记录每条返回边是哪个形参的重借，调用点据此映射为 `loan:实参绑定 ∪ Origin(实参)`。
- **(c) 同批修 `mut dyn`。** core/03 §3.1 第 2 条“按值转发”改为“独占重借”，使 `mut dyn` 与 `mut []T` 共用同一套令牌；否则就不能说“完全复用”，§1.1 引用的“已验证范式”也不成立。

#### B2：写权随类型走 + 泛型替换 → 在只读形参位上复制出多份独占视图

**实测。** [Q02](../../../tests/2026-12-03_p38_review_probes/Q02_mutdyn_generic_dup.jn)：`fn twice<U>(f: fn(U, U) -> i64, u: U) -> i64 { return f(u, u) }`，`fn both(a: mut dyn Tw, b: mut dyn Tw)`，`twice(both, d)` → `check` 零诊断、`jrt` `[STALE_REF]`。[Q08](../../../tests/2026-12-03_p38_review_probes/Q08_generic_explicit_mut_arg.jn) 说明 `id<mut dyn Tm>(d)` 能显式实例化。[Q13](../../../tests/2026-12-03_p38_review_probes/Q13_mutdyn_generic_dup_tuple.jn) 说明泛型体内 `(x, x)` 会被 `E0211` 拦下（不透明 `U` 按可能的 `UniqueMove` 处理），但“同一只读形参传两次”与 `return x` 不会被拦。

**根因。** P-38 把写权放进类型（`s: mut []T` 是默认模式形参却可写）。泛型体对不透明 `U` 的检查是“只读借用任意多次都合法”，代入 `U = mut []T` 后，这两次只读借用就成了两份可写独占视图。`fn(mut []T, mut []T)` 这类函数类型同样可以被推断为 `fn(U, U)`。

**修复建议。** 首版禁止 `IsExclusiveView` 类型作泛型实参（含推断），按隐式约束 `¬IsExclusiveView` 报 `E0515`。函数类型 `fn(mut []T)` 的形参位不是泛型实参，不受影响。`mut dyn` 同批适用（Q08 写法将被拒），见新增 `Q10`。微矩阵 2“满足 `Eq`/`Ord`/`Hash`（当 `T` 满足）”要相应改写：`<T: Eq>` 已无法以 `mut []T` 实例化，而且 next/01 L99 本来就禁止给 `mut dyn` 自动合成 `Eq`/`Hash`。

### A.4 Major

#### M1：借链与存储 `Origin` 混为一谈 → `E0207` / `E0203` 误拒，典型游标推进写法被拒

规则 3 把局部绑定 `m` 直接放进 `Origin`，而微矩阵 3 的 `E0207` 判据是 `Origin(v) ∩ Locals(B) ≠ ∅`。于是：

- `fn head(s: mut []T) -> []T { val m: mut []T = s.slice_mut(0, 1); m[0] = 1; return m }`：`Origin = {m, in:s}`，`m ∈ Locals` → 按提案自己的规则报 `E0207`，但实际内存安全（存储根是调用方的宿主）。
- 规则 3.4“若 `m2` 声明晚于 `m`，报 `E0203`”是同一个混淆。经典游标推进写法 `var cur = v.as_mut_slice(); while … { val (h, t) = cur.split_at_mut(1); h[0] = 0; cur = t }`，`t` 声明晚于 `cur` → `E0203`。自重绑豁免又只认字面上的 `m = m.slice_mut(…)`，这条写法无路可走。
- `var m = v.as_mut_slice(); val r: []T = m; m = w.as_mut_slice()`：覆写 `m` 的头并不影响 `r`（`r` 指向 `v` 的缓冲），但“冻结期禁重赋值”会拒绝。属于完备性问题。

**建议。** 借链令牌只用于锁，不参与逃逸（`E0207` / `E0328`）和寿命先后（`E0203`）判定；出借绑定死亡时它的借链令牌直接失效，宿主由存储令牌继续锁住。规则 3.4 改写成通用替换规则：`x = e` 时 `Origin(x) := Origin(e)` 去掉 `loan:x`。`cur = t`（`t` 是 `cur` 借链上的后代）按“转移”处理：`t` 置 `Moved`，`cur` 继承 `t` 的存储来源。见新增 `Q11`。

#### M2：`splitGroup` 欠定义，而且在正确的令牌模型下是多余的

- 规则 4 只写了“组内不同分量互不冲突，但各自派生的子切片共享同一 `Origin`”，没有数据模型。现行调用点预约中，`mut` 实参只预约位置本身（`borrowRoots`，`ownership_checker.ts:3513`，来源令牌只在只读实参时并入，`:3530`），各键只有绑定名，不带路径。
- 按 B1 的借链令牌，`l`、`r` 各自只带 `loan:m` 与存储令牌，互相不点名，`merge(l, r)`、`l[0] = …; r[0] = …` 自然不冲突；`g(l, l)` 是同一个键，冲突；读写 `m` 被两者的 `loan:m` 命中。**不需要组号。**
- 健全性应该靠一条不变式而不是组号：**I-Disjoint——两个同时存活、且不在同一借链上的独占视图互不相交。** 它由两处建立：①内建 `split_at_mut` 的 `requires`；②元组 / 结构字面量的同级规则（分量 k 带 `loan:m` 后，后续分量再用 `m` 报 `E0106`）。有了它，用户在 `split_at_mut` 之上写的 `split_first_mut`、`chunks` 类包装函数返回元组也是健全的（被调方造不出重叠元组），`std.slice` 不必把所有拆分原语都做成内建。
- 不解构直接 `g(t.0, t.1)`：预约键不带路径，会误报 `E0106`。要么改成路径敏感的键，要么在规范里写明“须先解构”。
- `@builtin(…, ret_view = "selfIn")` 表达不了“两个分量互不相交”。如果保留内建特判，需要在 next/09 属性注册表或 `builtin` 表里登记（单一真值源）。

#### M3：`!ro` / `!ef` 删除清单不完整，S4 选项 a 与拆分解构直接冲突（攻击面 ⑤）

逐项核对现行全部来源：

| 来源（`ownership_checker.ts`） | 现职责 | P-38 后 |
| :--- | :--- | :--- |
| `:1012` 复合视图宿主形参 `in:p!ro` | 元组 / 结构里的 `[]T` 只读 | `[]T` 部分可删（类型已只读）；含 `mut []T` 的元组形参**不得**再打 `!ro` |
| `:1771` 模式解构 / 借用绑定 | S4 选项 a：从复合值解构出的视图一律只读 | [Q06](../../../tests/2026-12-03_p38_review_probes/Q06_tuple_destructure_ro.jn) 实测 `val (l, r) = t; l[0] = 10` 现报 `E0106`。规则 4 依赖拆分后可写，**必须对独占视图分量撤销 S4 选项 a**，core/02 §3.5“结构体/元组内 `[]T` 字段强制只读”同步改写。[Q12](../../../tests/2026-12-03_p38_review_probes/Q12_mutdyn_tuple_dup_literal.jn) 说明解构出的 `mut dyn` 绑定是 `val`，`mut self` 方法报 `E0106`；还要规定解构绑定的可写性：写元素靠类型，重绑头才需要 `var` |
| `:2701` 字段投影 `w.s` | 视图字段只读 | 可删；[Q09](../../../tests/2026-12-03_p38_review_probes/Q09_struct_slice_field.jn) 实测结构体 `[]T` 字段现行合法，`Q4A` 只禁 `mut []T` 字段，这种不对称要在规范里写明理由 |
| `:2743` `[N][]T` 单元素 | `!ro!ef` | 可删（类型） |
| `:3764` `as_bytes` | 恒只读 | 可删（返回 `[]u8`） |
| `:4085` `checkOriginWritable` 整体 | `D233` 权限跟随主体 | 对切片可整体替换为类型判定，但它还承担四项**非切片**职责，必须逐项迁出：①只读 guard `borrow T` 不可经视图写（next/05 §4.1），改成要求经只读 guard 投射调用 `as_mut_slice(mut self)` 时被接收者检查拒绝；②arena `get()` 与 `get_mut()` 的读写之分，改为由返回类型区分；③`new stack` 的 `local:<stack>` 根，改为返回 `mut []T`；④`String` / `str` 不可变。另外 `isMutableViewTy`（`:4073`）现行也把普通 `dyn` 算作可写视图，`dyn` / `mut dyn` 嵌在复合值里的读写规则要单独论证 |
| `!ef`：`:2750` / `:2909` 切片单元素、`:2743`、`:1812` `for` 元素、arena guard 绑定、`FlowImpl.retEf` / `destsEf` | 跨别名元素冻结 | **只有在 B1 借链令牌落地后才能删。** 否则 `val ev = m[0].as_slice(); sort(m)` 正是 Q01c 的翻版 |

结论：`!ro` / `!ef` 对切片部分可以全删，但前提是 B1 落地，并且上表四项非切片职责迁出、S4 选项 a 撤销。`Vec` / `[N]T` / `SlotBuf` 单元素下标、`for x in outer`、`str.as_bytes()`、结构体视图字段 `w.s` 这几条路径在上述前提下都由“宿主须 `Alive` 才能取 `as_mut_slice`”加类型只读覆盖，不再依赖标志。

#### M4：`Q3=3A` 与 `mut dyn` 现行调用点规则不同构；`arena(mut) []T` 派生的 `mut []T` 成二等值

- Q03 实测：`mut dyn` 形参现行要求调用点写 `mut`。`3A` 让 `mut []T` 不写，两者相反，提案却称“同构”。建议明确统一原则：**调用点 `mut` 只对应形参的 `ParamMode mut`（交出可重绑的位置），或者“从非独占位置隐式擦除为 `mut dyn`”（独占借用凭空产生，需要标出被借位置）；值本身已是独占视图类型（`mut []T`、已擦除的 `mut dyn` 值）时，传给同类形参不再标注。** 按这条原则，`3A` 成立，`mut dyn` 只需把“传已擦除的 `d`”一并改为不写 `mut`。
- `E0325`（arena 整段可写切片禁以 `mut` 交出）现行只在 `checkArg` 的 `mut` 实参分支里触发（`:4502`）。`3A` 之后调用点没有 `mut`，触发条件只能改成“把 arena 派生的 `mut []T` 传给 `mut []T` 形参”。这样同一个静态类型 `mut []T` 的能力会随来源不同而不同：`sort(m)` 对 arena 来源报错，对 `Vec` 来源放行。这个差别还会经泛型、`FlowImpl` 外泄，只读降级时又带 `W0306`。提案只写了“维持 `E0325`”，没说怎么维持。见新增 `Q13`。

#### M5：词法寿命锁 + `drop` 不可用 → 摩擦显著上升，提案未量化

[core/02 附录 A](../core/02_ownership_and_borrowing.md)“借用终点”一行：规范基线是词法作用域，放宽到末次使用须走规范追认。`E0106-N4` 实测证实 `mut dyn` 锁是词法的。`drop m` 也用不了：按 `drop` 提案，对无可释放内容的值报错。于是 `val m = v.as_mut_slice(); sort(m); v.push(1)` 在整个块内被拒，只能套内层块；而现行 `E0106-P26` 的同类写法是放行的。`as_mut_slice` 绑定是 P-38 的主力新写法，这是 A 维度的主要代价，§2 只提到“须写 `m.len()`”。建议在 `Q14` 里拍板寿命口径，并要求 `P38-1` 在语料迁移时统计被迫加内层块的处数，作为是否追认末次使用的实测依据。

#### M6：`jrt` 无法独立检出独占违例，SOP“每类违例 `jrt` 独立检出”未满足

[Q01d](../../../tests/2026-12-03_p38_review_probes/Q01d_mutdyn_copy_alias_noview.jn)：两个同源独占视图并存且都写，`check` 零诊断，`jrt` 也无故障，因为没有发生释放。微矩阵的 `jrt` 列只写了 `[STALE_REF]`，而它只能发现下游的释放。§2 C 维度又承诺 C99 后端对 `mut []T` 形参用 `restrict`：检查器漏掉的别名在 C99 下是静默 UB，`jrt` 预言机和 fuzz 都发现不了。建议 `jrt` 增加“独占代际”检测：缓冲区间上维护借用标签栈，每次 `mut []T` 创建或重借压入新标签，经已弹出标签访问即报新故障（如 `EXCLUSIVE_VIOLATION`，在 next/08 登记）；`E46` / fuzz 纳入。可作为 `P38-2` 交付，见新增 `Q16`。

#### M7：影响面低估，`std` 迁移清单缺失（攻击面 3）

- `spec_corpus/` 之外，`library/`、`compiler/tests/runtime`、`benchmarks/` 与 `core/`、`next/`、`surface/` 规范卷里还有 **89 处** `mut <id>: []` 写法（库、运行期测试与基准涉及 16 个文件，其余在规范卷），§1.2 与 §7.1 都没有计入。
- 语料中 **15 处 `impl … for []T`**，其 `mut self` 方法含义会分裂：`E0106-N4` 的 `shrink(mut self) { self = self[0..0] }` 是重绑头，`Slice<T>.swap(mut self, …)`（`scalars.jni:1362`）是写元素。§7.1 没有提到这类迁移。好消息是：现存语料与库中 `fn(mut []` 函数类型写法为 **0 处**，`fn(mut []T)` 的解析含义翻转不会让现有代码静默变义。
- [`std` 模块接口清单](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) `v2` 中至少 18 个签名用 `mut s: []T` 表达“写元素”：`std.slice` 的 `reverse` / `rotate_left` / `rotate_right` / `fill` / `copy_from_slice` / `sort_unstable*` / `sort*`，`std.rand` 的 `Rng.fill_bytes` / `shuffle`，`std.codec` hex / base64 的 `encode_into` / `decode_into` 与 varint 的 `encode_u64`，`std.io` 的 `Read.read(mut self, mut buf: []u8)`；另有 `char.encode_utf8(self, mut dst: []u8)`（`scalars.jni:1323`）。这些都要改成 `s: mut []T`，按 `3A` 调用点也不再写 `mut`。`std.fmt` 现有清单没有写切片的签名，不受影响。`std.slice` 还需要定下 `split_at_mut`、`split_first_mut`、`chunks_mut` 由谁提供（按 M2，后两者可写成库函数）。建议把接口清单改版列为 `P38-1` 的同批交付物。

### A.5 Minor

- **m1** §3.1 第 4 条与 §6 第 8 行的 `cur = cur[1..]` 不能解析（Q07b `E0105`，上界必填），违反[经验教训](../../../rules/lessons.md)第 9 条；改为 `cur[1..cur.len()]` 或 `cur.slice(1, cur.len() - 1)`。
- **m2** 微矩阵 1 `own s: mut []T` 一格写“报 `W0203`（空操作）**或**改为按 `mut []T` 传参”，规则没定。建议沿用 `D114`：`W0203` 空操作，按独占重借传参（新增 `Q15`）。
- **m3** 微矩阵留有空白格：矩阵 1 `own` 列两格“—”、矩阵 2 泛型约束行 `jrt` 列“—”、矩阵 4 可见性行 `jrt` 列“—”，不符合 SOP“每张无空白格”。
- **m4** `Q2` 选项 B“保留兼容过渡期”与铁律 3 / SOP §3 第 3 步“同批切换、不留中间态”冲突，不是合法选项，建议删除。
- **m5** 没写 `IsExclusiveView` 对元组、可空、错误联合的传染，也没写“复制含独占视图的复合值 = 重借”（例如 `val t2 = t`，`t: (mut []T, i64)`）。
- **m6** 文法细节：`FnTypeParam` 的前瞻要区分 `mut [ ]`（类型 `mut []T`）与 `mut [ N ]`（`ParamMode mut` + 定长数组），需 LL(3)，`rd_parser.ts:877` 的 `isMode` 条件要相应扩展；`new mut []T …` 作类型头应明确拒绝；`impl Ext for mut []T` 的 `implEntityKey` / `typeKey` / `showType` 必须带 `mutable` 位，防止与 `[]T` 撞键。[Q07](../../../tests/2026-12-03_p38_review_probes/Q07_fntype_paren_and_double_mut.jn) 实测 `fn(mut ([]i64))`、`fn(mut mut dyn Tm)` 现行均能解析，[Q08](../../../tests/2026-12-03_p38_review_probes/Q08_generic_explicit_mut_arg.jn) 实测 `Pair<mut dyn Tm, i64>`、`type MD = mut dyn Tm`、表达式位 `id<mut dyn Tm>(d)` 均能解析，说明 `mut` 开头的类型在这些位置没有既有歧义。
- **m7** `E0106_READONLY_PARAM_MUTATION` 用来报“独占借用期内只读访问”名不副实。沿用 `mut dyn` 先例可以接受，建议至少在文案里区分。
- **m8** §1.2 的计数 41 应为 42（见 A.2）。
- **m9** `slice_range_mut(i..j)`（`Q5` 备注）要把 `Range` 值当实参，可行性没有论证。建议首版只提供 `slice_mut(start, len)`。

### A.6 攻击面逐项答复（交接单 §2）

| 攻击面 | 结论 |
| :--- | :--- |
| **1 文法** `mut []T`、`mut []? T`、`mut []T?`、`fn(mut []T)`、`fn(mut ([]T))`、`fn(mut mut []T)`、`type A = mut []T`、`val m: mut []T`、`Pair<mut []i64, i64>`、`impl Ext for mut []T` | 无 LL(k) 歧义：类型位与表达式位分离，`mut` 开头的类型在泛型实参、别名、函数类型位现行都能解析（Q07、Q08）。需补的是 m6 的 LL(3) 条件、键位带 `mutable`、`new` 类型头拒绝。`mut []T?` 沿用 `W0304` 即可 |
| **2① 重借与合流** `if c { m1 } else { m2 }`、`var sub = m1; sub = m2`、循环 | 有借链令牌时：合流取并，`m1` 与 `m2` 同时被锁（保守、健全）；重赋值后 `Origin` 按流替换，`m1` 解锁（健全）；循环头取并，`m1` 在循环内保持锁定。没有令牌时（现行拍平），这一切都不成立（B1）。规则 3.4 的 `E0203` 判据会误拒（M1） |
| **2② 自重绑** `m = f(m)`、`m = m.slice_mut(1, n)` 在 `if` / `while` 中、`m = pick(m, m2)` | 用 M1 的替换规则统一处理：去掉 `loan:m`，保留 `loan:m2`。现行文本只认字面上的自重绑，`m = f(m)` 与经 `split_at_mut` 推进都无章可循 |
| **2③ `split_at_mut`** 再拆 `l`、`rl: []T = l` 后 `g(rl, r)`、`return (l, r)`、`if c { l } else { r }`、`g(l, l)` | 有借链令牌时：再拆形成 `loan:l` 链、与 `r` 无关（健全）；`g(rl, r)` 不冲突（正确，二者不相交）；`return (l, r)` 由 I-Disjoint 保证健全；合流后同时锁 `l`、`r`；`g(l, l)` 同键报 `E0106`——前提是 `paramEffMode` 扩展到 `mut []T` 类型形参（M4）。`splitGroup` 可删（M2） |
| **2④ `3A` 与间接调用** 函数值、`dyn`、泛型 `<U>` | 函数值：预约按被调类型的形参类型判定即可，健全。泛型：**不健全**（B2，Q02、Q11），须禁止独占视图作泛型实参。`id<U>` 传 `m`：按 B2 方案报 `E0515` |
| **2⑤ 删 `!ro` / `!ef`** | 见 M3 表：前提是 B1 落地、四项非切片职责迁出、S4 选项 a 撤销 |
| **2⑥ 闭包** `fn[m]`、`cb(); cb()`、`fn[r, m]`、闭包体借元素视图后再写 | `fn[m]` 须按独占重借处理，闭包值的 `Origin` 加 `loan:m`；现行拍平捕获即 Q05 漏洞。`cb(); cb()` 无问题。`fn[r, m]`：`r` 带 `loan:m`（共享），独占捕获 `m` 时 `m` 已被冻结，报 `E0202`（正确）。外层写 `m` 被闭包的 `loan:m` 拦下；闭包体内照过程内规则处理 |
| **3 存量与 `std`** | 见 M7 |

### A.7 四张微矩阵逐格核查

| 矩阵 | 格 | 核查 |
| :--- | :--- | :--- |
| 1 | 函数形参 × 三态 | 默认 / `mut` 两列需补借链令牌（B1）与调用点原则（M4）；`own` 列规则未定（m2），`jrt` 列两格空白（m3） |
| 1 | 内建只读 / 写方法 | ✅（降级经 `loan:m` 冻结 `m`）；写方法接收者的预约方式要写明（`3A` 下没有 `mut` 标注，应按接收者类型 `mut []T` 预约） |
| 1 | 用户扩展 Trait | `impl Ext for []T` 的 `mut self`（重绑头）方法不能回退到 `m: mut []T` 上（会把只读切片头写进 `mut []T` 槽）；`Q6` 回退只能限定于只读 `self` |
| 1 | 自动脱壳 | ✅ |
| 2 | 可空提升 | ✅；`if opt is some(m)` 窄化后 `m` 应带 `loan:opt` |
| 2 | 错误传播 | 合流要按借链令牌取并（B1）；`arena(mut) []T.get_mut()` 来源见 M4 |
| 2 | `dyn` 擦除 | 擦除已有 `PlaceRoot`（健全）；`dyn` 值转发须改为重借（B1-c） |
| 2 | 泛型约束 | ❌ 须禁止独占视图作泛型实参（B2）；`Eq`/`Ord`/`Hash` 一格要改写；`jrt` 列空白（m3） |
| 2 | 特化 `impl` | ✅；键位带 `mutable`（m6） |
| 3 | `val` 解构 | ❌ 与 S4 选项 a 冲突（M3，Q06）；`splitGroup` 改为 I-Disjoint（M2） |
| 3 | 窄化 | 同矩阵 2 可空一格 |
| 3 | `for` | ✅（前提 B1：`x` 带 `loan:m`） |
| 3 | 块出口 `Locals(B)` | ❌ 借链令牌须排除在 `Locals` 判定之外（M1） |
| 4 | 跨模块同名异源 | ✅ |
| 4 | 别名展开 | ✅（Q08 说明 `type MD = mut dyn Tm` 能解析，同理） |
| 4 | 可见性 | `jrt` 列空白（m3） |
| 全部 | `jrt` 独立检出 | ❌ 独占违例本身检不出（M6） |

### A.8 `P38-Q1`～`Q8` 独立建议与新增待裁定项

| 编号 | 本评审建议 |
| :--- | :--- |
| **`Q1`** | **同意 A**（`mut []T`），附 m6 的 LL(3) 条件 |
| **`Q2`** | **同意 A**；删去选项 B（m4） |
| **`Q3`** | **有条件同意 A**：同时采纳 M4 的调用点统一原则（调用点 `mut` ⇔ 形参 `ParamMode mut` 或隐式擦除为 `mut dyn`），并同批把“传已擦除的 `mut dyn` 值”改为不写 `mut`；预约改为由形参类型触发 |
| **`Q4`** | **同意 A**（首版只允许元组）；补 m5 的传染与复制语义，并写明为什么 `[]T` 能作结构字段（Q09）而 `mut []T` 不能 |
| **`Q5`** | **同意 A**；首版只提供 `slice_mut(start, len)`，不提供 `slice_range_mut`（m9） |
| **`Q6`** | **同意 A**，但回退仅限只读 `self` 接收者；`mut self` 方法不回退（A.7 矩阵 1） |
| **`Q7`** | **同意 A** |
| **`Q8`** | **有条件同意 A**：先出 `v2` 关闭 B1、B2 及各 Major，定点复核后再拍板；`P38-1` 与 `D352`～`D362` 并行，先于 `S2.8-Z`。理由：`S2.8` 升格的 next/04、next/07 正好是 P-38 的触点（`arena(mut) []T.get_mut`、`new stack` 的结果类型），升格计划 `Q9` 的留出探针还覆盖了 `D335` / `D337` 可变切片边界，先升格再改卷会让升格验收作废。若 `v2` 在红牌清障完成时仍未拍板，建议不给 `D367` 打方案 A 临时补丁，而是把 `D367` 与新检出的 `mut dyn` 漏洞以“由 P-38 结构性关闭”为由申请批准延期 |
| **`Q9`（新增）** | **借链令牌模型与流向分类表**（B1 修复），是否同批修 `mut dyn`（core/03 §3.1 第 2 条“按值转发”改为独占重借）。**建议：采纳，同批修** |
| **`Q10`（新增）** | **独占视图能否作泛型实参**（B2）。**建议：首版禁止，报 `E0515`**；`fn(mut []T)` 函数类型形参不受限；`mut dyn` 同批适用 |
| **`Q11`（新增）** | **独占视图在绑定间流动是重借还是转移**（M1）。A：默认重借，外加“借链后代回写当前绑定 = 转移”（`cur = t` 时 `t` 置 `Moved`）；B：一律按移动处理（需另议 `own` 写法，与 `D114` 冲突）。**建议 A** |
| **`Q12`（新增）** | **撤销 S4 选项 a 对独占视图分量的只读化，并规定解构绑定的可写性**（M3，Q06、Q12）。**建议：撤销；写元素随类型，重绑头需 `var`** |
| **`Q13`（新增）** | **`arena(mut) []T.get_mut()` 返回的 `mut []T` 能否整段交给 `mut []T` 形参**（M4）。A：允许，`get_mut` 时整段登记 `active_muts`，运行期写独占由 `KR` / `active_muts` 兜底，此路径上 `E0325` 退役；B：保留 `E0325`，改为按借链来源判定（同一类型能力不一）。**建议 A**，请 next/04 维护线核实 `active_muts` 整段登记的可行性 |
| **`Q14`（新增）** | **独占锁寿命口径**（M5）。**建议：首版维持词法**（与 core/02 附录 A 一致），诊断修复建议提示改用内层块；`P38-1` 实测迁移中被迫加内层块的处数，作为是否追认末次使用的依据 |
| **`Q15`（新增）** | **`own` 作用于 `mut []T`**（m2）。**建议：沿用 `D114`，`W0203` 空操作，按独占重借传参** |
| **`Q16`（新增）** | **`jrt` 独占违例检测与新故障码**（M6）。**建议：采纳，作为 `P38-2` 交付，进 `E46` 与 fuzz** |

### A.9 `v2` 修订对账要求

`v2` 须附对账表，逐条说明 B1–B2、M1–M7、m1–m9 怎么处理；定点复核时，探针目录中的 Q01、Q01c、Q01d、Q02、Q04、Q05、Q11 改写为 `mut []T` 版，与 `mut dyn` 版一起作为留出反例，落地后应全部报错（`E0106` / `E0202` / `E0515`）；Q06 改写为 `split_at_mut` 解构正例。
