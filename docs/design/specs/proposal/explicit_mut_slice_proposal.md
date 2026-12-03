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
