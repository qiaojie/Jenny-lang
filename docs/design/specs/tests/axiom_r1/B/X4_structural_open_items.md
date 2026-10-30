# 公理体系第 1 轮推演 · B-X4：结构未决项（U4、U5、U10）

> **推演线**：B（对抗与跨卷视角）
> **阶段**：R1（按公理盲推）
> **基线提交**：`ee008a0`
> **依据**：[公理体系第 1 轮计划](../../../../../plan/archive/axiom_round1_dry_run_plan.md) §4 X4；[K0 第 3 版](../../../../memory/draft/k0_axiom_system_draft.md) §3.1 A4/A5/A7、§3.3 A14、§3.4、§6 U4/U5/U10。
> **场景总数**：**12 个场景**（U4: 5 个；U5: 3 个；U10: 4 个；均满足每项 ≥ 3 个场景的下限）。
> **本包发现统计**：
> - `G`（公理缺口）：**2 项**（**1 🟠 / 1 🟡**：`B-X4/G-1` 🟠、`B-X4/G-2` 🟠；另有 `E0712` 漏检项已在 `B-X5/G-4` 🔴 登记，本包给出完整正向推导与修正公式）
> - `R`（可消除的循环/冗余）：**1 项**（U5 的 A4/A5 循环依赖已给出无环分层定义）
> **独立性声明**：本阶段严格遵守计划 §3 禁读规则，未读取 29 号、31 号报告、`reverify/`、`independent/`、其他线 `axiom_r1/` 目录及 `docs/log/`。

---

## 1. U4：公理 A7（地址稳定）统一四条规则的推导与边界检验

### 1.1 A7 的精确化表述（区分“视图根 `Origin`”与“视图目标存储 `TargetStorage`”）

K0 第 3 版 §3.1 A7 原文为：

> **A7 地址稳定**：视图的目标在视图 Live 内必须地址稳定。会被按值搬移的存储——异步帧（挂起点处可搬移）、`String` 的 SSO 内联字节（随 `String` 值移动）、按值传参的副本（被调方出口即失效）——不得作为跨越其搬移点或失效点的视图目标。

为避免把“视图的根变量 `x` 位于异步帧内”误读为“视图的目标存储位于异步帧内”（从而误杀 `v: Vec<i64>` 或 `p: heap Node` 的视图跨 `.await`），须给出 **`TargetStorage(v)`（视图目标存储）** 的路径判定函数：

- 对视图派生路径 $\pi = x . e_1 . e_2 \dots e_k$：
  1. 若 $\pi$ 经过至少一条**堆间接所有权边**（`heap T` 解引用、`Vec<T>` / `SlotBuf<T>` 元素缓冲、`heap dyn` / `heap fn` 解引用），且其后**未经过 `String` 内容边**，则 $\text{TargetStorage}(\pi) = \texttt{HeapIndirect}$（地址固定在原生堆，不随根变量 $x$ 的栈槽或协程帧按值搬移而改变）；
  2. 若 $\pi$ 经过 **`String` 内容边**（`.as_str()` 或字符串切片），因 `String` 可能是 `0b10` SSO 内联态（16B 值内联存储字节），则 $\text{TargetStorage}(\pi) = \texttt{InlineIn}(\text{HolderOfString}(\pi))$（地址随该 `String` 值的移动或覆写而改变，且若该 `String` 内联在帧或栈中，随帧搬移或栈弹出而改变）；
  3. 若 $\pi$ 从根 $x$ 出发**只经过内联所有权边**（struct 字段、tuple 组件、enum 载荷、定长数组 `[N]T` 元素），则 $\text{TargetStorage}(\pi) = \texttt{InlineIn}(x)$（地址即根变量 $x$ 所在栈槽/帧槽内部偏移）。

### 1.2 从 A7 推出四条规则的推导链

| 目标规则 | 推导前提（存储位置 + 搬移/失效事件） | 由 A7 推出的结论 | 对照现行条文 |
| :--- | :--- | :--- | :--- |
| **1. `E0712`**（帧内视图跨 `.await`） | 异步帧 `<Fn>_Frame`（未固定时）在 `.await` 挂起点可按值 `memcpy` 搬移；凡 $\text{TargetStorage}(v) = \texttt{InlineIn}(x)$ 且 $x$ 驻留在 `<Fn>_Frame` 内（含跨 `.await` 的局部绑定与落点在帧内的形参），$v$ 的目标地址在 `.await` 处改变 | $\text{Live}(v)$ 跨越 `.await` 时违背 A7 $\Rightarrow$ 静态报 `E0712`（`fiber.scope` 帧固定期间不搬移，构成受控例外） | 推出 `E0712`，且修复现行条文漏掉“帧内形参”与“`≤ 16B` 内联数组结构体”的缺陷（见 `B-X5/G-4` 🔴） |
| **2. SSO 冻结**（`String` 源在视图 Live 内禁 `own` / 重赋值） | `s: String` 的视图 $v = \text{s.as\_str()}$ 有 $\text{TargetStorage}(v) = \texttt{InlineIn}(s)$；对 `s` 执行 `own s` 按位移动或 `s = ...` 重赋值会改变 SSO 内联字节地址（或释放旧母串） | 在 $\text{Live}(v)$ 内对 `s` 执行 `own s` 或重赋值违背 A7（地址改变）与 A5（内容稳定） $\Rightarrow$ 静态报 `E0202` | 与 core/03 §3.2 完备性论证一致 |
| **3. D-1′**（`async fn` 按值入帧形参不作返回视图源） | `async fn` 中落点为“异步帧”的形参 $p$（`String`、`>16B` 值、`mut` 形参）存储在被调帧 `<Fn>_Frame` 内，帧在 `return` 完成出口处释放（且 `mut` 形参按位写回调用方槽位，地址改变） | 从 `Place(p)` 派生的视图（当 $\text{TargetStorage} = \texttt{InlineIn}(p)$，或 $p$ 在出口写回移动）跨越函数出口即失去原帧地址 $\Rightarrow$ `Place(p)` 对 `ret` 为 ❌，报 `E0207` | 推出 core/03 §3.3 D-1′（见下方 U4-S3 对 `mut p: heap Node` 的精细核查） |
| **4. N1**（按值复制的 `TrivialCopy` 形参不作源） | 同步/`async` 函数中落点为“被调方副本”的形参 $p$（如 `a: [4]u8`），其存储位于被调方栈帧/寄存器副本内，函数出口即销毁失效 | 从 `Place(p)` 派生的视图 `a[..]` 目标地址位于被调方帧副本，流出函数出口即悬垂 $\Rightarrow$ `Place(p) = ❌`，报 `E0207` | 推出 K1 Q1（新发现 N1） |

### 1.3 U4 场景推演（验证不误杀合法写法、并定位细微边界）

#### U4-S1（正例：帧内 `Vec<i64>` 与 `heap [4]u8` 的切片跨 `.await` 不触发 A7 / `E0712`）

```jenny fragment
async fn vec_slice_across_await() -> i64 {
    val v: Vec<i64> = Vec.from_slice([10, 20, 30])
    val b: heap [4]i64 = new heap [1, 2, 3, 4]
    val s1: []i64 = v.as_slice()          // 路径经 Vec 堆缓冲边 → TargetStorage(s1) = HeapIndirect
    val s2: []i64 = b[..]                 // 路径经 heap 解引用边 → TargetStorage(s2) = HeapIndirect
    io.tick().await                       // <Fn>_Frame 搬移：v 的 24B 头与 b 的 8B 指针随帧搬移，但堆上缓冲区地址不变！
    return s1[0] + s2[0]                  // ✅ 合法：A5 冻结 v 与 b 防止重分配，A7 因 TargetStorage = HeapIndirect 放行！
}
```

- **逐语句状态**：
  1. `v` 与 `b` 打包进 `<vec_slice_across_await>_Frame`，在 `s1`、`s2` 的 `Live` 内处于 `FrozenByView`（A5）；
  2. `s1` 与 `s2` 的派生路径分别经过 `Vec` 元素缓冲边与 `heap` 解引用边，故 $\text{TargetStorage} = \texttt{HeapIndirect}$；
  3. 在 `io.tick().await` 挂起点，帧按值搬移不改变堆块地址，`s1`、`s2` 的 `ptr` 保持有效。
- **适用公理与条文**：A5、A7、next/02 §1.3。
- **结论**：✅ 成立。区分 `Origin(v)` 与 `TargetStorage(v)` 后，A7 不会误杀帧内 `Vec` / `heap` 的跨 `.await` 切片。

---

#### U4-S2（反例：帧内 `heap String` 解引用后的 `.as_str()` 跨 `.await` 能否放行？）

```jenny fragment
async fn boxed_string_across_await() -> i64 {
    val bs: heap String = new heap String.from_str("short")
    val s: str = bs.as_str()   // 路径：bs (heap 解引用边) → String 内容边
    io.tick().await            // 帧搬移时，bs 指向的堆壳地址不变，String 的 SSO 字节在堆壳内部也不移动！
    return s.len()
}
```

- **逐语句状态**：
  1. `bs: heap String` 将 16B `String` 结构体分配在原生堆壳内；即使该 `String` 处于 `0b10` SSO 态，其内联字节也位于**堆壳**中，而非 `<Fn>_Frame` 中；
  2. 当 `<Fn>_Frame` 在 `.await` 处搬移时，只有 8B 指针 `bs` 随帧搬移，堆壳内的 `String`（及其 SSO 字节）地址完全不变，且 `bs` 被 `FrozenByView(s)` 冻结不可覆写；
  3. 按现行 `E0712`（只禁“帧内的 `String` 局部绑定”）与上述 `TargetStorage`（`HolderOfString` 位于 `HeapIndirect`）：`boxed_string_across_await` 合法！
- **适用公理与条文**：A5、A7、next/02 §1.3 `E0712`。
- **结论**：✅ 成立。A7 精确对应“被搬移的是帧本身，堆壳内联的 SSO 字节不随帧搬移”。

---

#### U4-S3（边界检验：`async fn` 的 `mut p: heap Node` 形参为何在 D-1′ / K1 §3.1 中 `Place(p) = ❌`？单靠 A7 能否推出？）

```jenny fragment
async fn ret_from_mut_box(mut p: heap Node) -> str {
    return p.name.as_str()   // D-1′ 与 K1 §3.1 规定：async fn 的全部 mut 形参落点为“异步帧”，Place(p) = ❌（报 E0207）
}
```

- **逐语句状态**：
  1. `mut p: heap Node` 在 `async fn` 中按值搬入帧（8B 指针拷入帧，出口写回调用方位置）；
  2. 若 `ret_from_mut_box` 内部从未覆写 `p`，直接返回 `p.name.as_str()`：其目标存储是 `p` 所指的 `heap Node`（位于堆上，地址不随帧释放而改变！）；
  3. **为什么 `Place(mut p)` 在 `async fn` 中仍然必须是 ❌**？
     - 不是因为帧搬移（A7），而是因为 `mut p` 在函数体中可能被重新赋值 `p = new heap Node { ... }`：若 `p` 被重新赋值，返回值指向的是函数内新分配、出口写回后才交给调用方的盒，或者若在子函数中借用了帧内 `mut s: String` 的 SSO 字节则在写回时移动（A7）；更重要的是，若允许 `Place(mut p) → ret`，调用方在 `.await` 处吸收 `PlaceRoot(a_p)`，语义上可行但 `next/02 §1.3` 统一将全部 `mut` 形参归为“按值入帧”。
- **适用公理与条文**：A4、A7、K1 §3.1 落点表、core/03 §3.3 D-1′。
- **结论**：**`B-X4/G-1` 🟠（推导精度说明）**。对 `async fn` 的按值 `String` / `>16B` 形参，D-1′ 完全由 A7（帧内存储随完成释放/写回搬移）推出；但对 `async fn` 的 `mut p: heap T` 形参，“一刀切禁止一切 `mut` 形参的 `Place(p)` 在 `async fn` 中流出”是结合了 A7 与简化落点分类的**保守规则（策略收敛）**，应在 K0 §3.1 A7 与 §5.1 `E0207` 推导链中注明。

---

#### U4-S4（`fiber.scope` 例外通道的进入与退出时点核验）

```jenny fragment
async fn scope_pinning_window() -> i64 ! AnyError {
    val s: String = String.from_str("pinned-sso")
    var out: i64 = 0
    // 1. 进入 fiber.scope：当前帧自此固定（不搬移），直到 .await 返回！
    fiber.scope(fn[s, mut out](mut scope: FiberScope) -> void ! AnyError {
        scope.spawn_local(fn[s, mut out]() -> void ! AnyError {
            out = s.as_str().len()   // 子任务借用父帧内的 s（SSO 字节因父帧固定而地址稳定）
        })
    }).await?
    // 2. fiber.scope(...).await? 返回后，全部子任务已终止（active_count == 0，含取消路径 (a′)），父帧解除固定！
    return out
}
```

- **逐语句状态**：
  1. `fiber.scope` 调用开始到其 `.await` 返回期间，父帧被运行时标记为固定（不按值搬移），且取消协议 (a′) 保证子任务全部终止后父帧才继续；
  2. 因此在 `fiber.scope` 汇合点之前，$\text{InlineIn}(\text{父帧})$ 的地址恒定，满足 A7；
  3. 汇合点 `.await` 返回后，子任务借用已全部结束，父帧恢复可搬移；若父帧自身另有视图 `val v = s.as_str()` 跨越 `fiber.scope(...).await?`（或跨越其后的其他 `.await`），则 `v` 跨过了解除固定后的挂起点，仍受 `E0712` 约束。
- **适用公理与条文**：A7、A13、next/02 §1.3、§1.4 (a′)、§4。
- **结论**：✅ 成立。A7 例外通道的进入时点（`fiber.scope` 调用入场）与退出时点（`active_count == 0` 汇合返回）边界严密。

---

#### U4-S5（N1 与泛型默认只读形参落点的一致性）

```jenny fragment
fn slice_arr(a: [4]u8) -> []u8 {
    return a[..]   // a 落点为“被调方副本”，出口即失效 → 违反 A7，报 E0207（N1）
}

trait AsSlice { fn as_bytes(self) -> []u8 }
impl AsSlice for [4]u8 {
    fn as_bytes(self) -> []u8 {
        return self[..]   // self: [4]u8 在具体类型方法中也是按值 TrivialCopy 接收者 → 同样报 E0207！
    }
}
```

- **逐语句状态**：
  1. 在 `slice_arr(a: [4]u8)` 中，`a` 是按值 `TrivialCopy` 形参，落点为被调方副本，`return a[..]` 违反 A7 报 `E0207`；
  2. 同理，在 `impl AsSlice for [4]u8` 的 `fn as_bytes(self) -> []u8` 中，`self` 的具体类型是 `[4]u8`（按值 `TrivialCopy`），其落点同样是被调方副本，故 `return self[..]` 在 `impl` 定义处即被 K1-I0（A4/A7）拒绝，从而保证泛型 `fn f<T: AsSlice>(x: T) -> []u8 { return x.as_bytes() }` 永远不会从 `[4]u8` 派生出悬垂切片！
- **适用公理与条文**：A4、A7、K1 §3.1、§9 Q1/Q2。
- **结论**：✅ 成立。A7 在自由函数与 trait 实现方法上完全自洽。

---

## 2. U5：消除 A4（来源）与 A5（冻结）的循环依赖

### 2.1 循环根因剖析

在 K0 第 3 版 §3.4 中：
- **A4（来源）** 引用了“所有权边 / 视图边 / 共享边”（路径分类）；
- 而存储域梳理 §7.2 定义“所有权边 vs 共享边”时，判据写成了“冻结根变量能否稳住目标”（即 **A5 冻结**）；
- **A5（冻结）** 反过来又依赖 **A4（来源）** 计算出的根集合来施加 `FrozenByView`。

### 2.2 消除方案：将“边分类（`EdgeKind`）”纯结构化提升至 §2 基本概念

**不需要循环引用**：一条边是所有权边、视图边还是共享边，本质上由**类型构造器与存储类别的所有权拓扑（A1）**静态决定，完全不需要借用“冻结”来定义：

1. **在 K0 §2 基本概念中，仅用 A1（所有权树）与 `IsView` 给出 `EdgeKind(e)` 的纯结构定义**：
   - **所有权边（`OwnEdge`）**：边 $e: X \to Y$ 的目标存储 $Y$ 属于源对象 $X$ 的唯一所有权子树（内联字段/组件/元素、`heap T`、`Vec<T>`/`SlotBuf<T>` 缓冲、`heap dyn`/`heap fn`、或持有锁见证的 `borrow T` guard 解引用），或属于内容不可变的计数母串（`String` 内容）；
   - **视图边（`ViewEdge`）**：边 $e: X \to Y$ 解引用一个满足 `IsView` 的视图描述符（`str`、`[]T`、栈 `dyn`、栈 `fn`）；
   - **共享边（`SharedEdge`）**：边 $e: X \to Y$ 解引用一个存在外部别名或独立所有者的共享存储句柄（`gc T`/`gc dyn`/`gc fn`、`arena T`/`arena str`、`handle T`、`shared(mode) T`、`raw T`）。
2. **A4（来源）只依赖 `EdgeKind`（§2 基本概念）**：
   - 全 `OwnEdge` 路径归结为根（`Place(x)` 或 `{x}`）；最后经 `ViewEdge` 归结为该视图的 `Origin`（形参上为 `In(x)`）；最后经 `SharedEdge` 按该共享类别规则（`gc` 禁创视图 `E0215`、arena 为局部令牌）。**A4 对 A5 的依赖归零**。
3. **A5（冻结）单向依赖 A1、A3、A4 与 `EdgeKind`**：
   - A5 陈述：对任意视图 $v$，将其 `Origin(v)`（由 A4 算出）中的全部词法根置于 `FrozenByView(v)`（由 A3 状态机执行），则由 A1 的唯一所有者链性质，凡沿 `OwnEdge` 到达的目标存储在 $\text{Live}(v)$ 内必存活且内容不变。
4. **消除后的依赖有向无环图（DAG）**：
   $$\texttt{EdgeKind (§2)} + \text{A1} \;\longrightarrow\; \text{A4 (来源)} \;\longrightarrow\; \text{A5 (冻结)} \;\longrightarrow\; \text{A6 (寿命)}$$

### 2.3 U5 验证场景（3 个场景核验单向分层）

#### U5-S1（纯 `OwnEdge` 链：`box.vec[0].name.as_str()`）
```jenny fragment
val s: str = box.vec[0].name.as_str()
```
- **逐语句状态**：
  1. 第 1 层（`EdgeKind`）：`.vec`（内联字段）、`[0]`（`Vec` 元素）、`.name`（内联字段）、`.as_str()`（`String` 内容）全属 `OwnEdge`；
  2. 第 2 层（A4 来源）：全 `OwnEdge` 归结为根 `{box}`；
  3. 第 3 层（A5 冻结）：将 `box` 置为 `FrozenByView(s)`，封锁 `box` 及其子树路径写入。
- **适用公理与条文**：`EdgeKind` $\to$ A4 $\to$ A5。
- **结论**：✅ 单向推导无环。

#### U5-S2（`OwnEdge` 后接 `ViewEdge` 再接 `OwnEdge`：`holder.slice[0].tag.as_str()`，其中 `slice: []Item`、`tag: String`）
```jenny fragment
struct Item { tag: String }
struct SliceHolder { slice: []Item }
fn pick_tag(h: SliceHolder) -> str {
    return h.slice[0].tag.as_str()
}
```
- **逐语句状态**：
  1. 第 1 层（`EdgeKind`）：`.slice` 为 `OwnEdge`，`[0]`（解引用 `[]Item`）为 **`ViewEdge`**，`.tag` 与 `.as_str()` 为 `OwnEdge`；
  2. 第 2 层（A4 来源）：自左向右最后一条非 `OwnEdge` 是 `[0]`（`ViewEdge`），故来源取 `h.slice` 的视图来源 `In(h)`（指向调用方持有 `Item` 数组的底层容器）；
  3. 第 3 层（A5 冻结）：调用方冻结 `Origin(a_h)`（底层 `Vec<Item>`），既保住 `[]Item` 不重分配，又保住其中的 `Item.tag` 不被覆写！
- **适用公理与条文**：`EdgeKind` $\to$ A4 $\to$ A5。
- **结论**：✅ 单向推导无环。

#### U5-S3（`OwnEdge` 后接 `SharedEdge`：`box.n.get()?.title`）
```jenny fragment
val b = box.n.get()?
val s: str = b.title
```
- **逐语句状态**：
  1. 第 1 层（`EdgeKind`）：`box.n` 为 `OwnEdge`，`.get()?` 解引用 `arena Node` 为 **`SharedEdge`**；
  2. 第 2 层（A4 来源）：经 `SharedEdge` 进入 arena 借用绑定 `b`，`b` 作为见证锚定根自成局部令牌 `{b}`；
  3. 第 3 层（A5 + A9）：`b` 由 K3 的 KR 读者计数守卫保活，`s` 由 A5 冻结 `b`（使 `s` 不得活过 `b`）。
- **适用公理与条文**：`EdgeKind` $\to$ A4 $\to$ A5 + A9。
- **结论**：✅ 单向推导无环。

---

## 3. U10：从公理 A14（域隔离）推出 `Send` / `Sync` 判定表各行与数据竞争自由（DRF）

### 3.1 从 A14 + A1 + A3 + A6 到 `next/02 §5.1` 判定表全部行的逐行推导

公理前提：
- **A14（域隔离）**：(a) 域绑定值只在该执行域内创建、挂起与恢复；(b) 跨域只经 `Send` 许可的 `own` 移交；(c) 多线程同时访问只经 `Sync` 值（只读共享）或 `shared(mode) T`（同步原语保护）。
- **A1（所有权树）**：`UniqueMove` 的 `own` 移交使原域绑定置 `Moved`，移交后仅目标域持有唯一引用。
- **A6（寿命）**：视图无独立所有权与 retain，脱离词法源帧即无法静态追踪寿命。

| `next/02 §5.1` 行号 | 类型构造 | 从 A14 + A1/A6/K4 的推导链 | 结论 |
| :-: | :--- | :--- | :-: |
| **1** | 标量、`bool`、`char`、`literal`、`String` | 标量/`literal` 无可变状态、按位复制无共享可变内存；`String` 内容不可变，`0b01` 态 `rc` 原子增减、`hash_cache` 原子访问（core/01 §3.2），跨线程 `own`/复制与并发只读均无非原子竞争 | ✅ 可推出 |
| **2** | 视图（`str`、`[]T`、`fn`、栈 `dyn`、含视图聚合） | 由 A6：视图不拥有目标存储且无跨线程生命期见证；除 `fiber.scope` 的 `spawn_parallel` 受控只读借用捕获（由规则 5 单独对被借变量检查 `Sync` + 父帧汇合）外，视图值本身跨域移动或共享会脱离源帧生命周期 $\Rightarrow$ `¬Send ∧ ¬Sync` | ✅ 可推出 |
| **3** | 域绑定类型（`gc` 族、`handle`、`borrow`、`arena` 族、`BumpArena`） | 由 A14(a) 直接定义：其有效性或计数依赖所属执行域/worker 的非原子结构（非原子 `rc`、句柄表、弱侧表、arena 表、借用侧表） $\Rightarrow$ `¬Send ∧ ¬Sync` | ✅ 可推出 |
| **4** | `raw U` | 外来裸指针无 Jenny 元数据与同步保证（A14），默认 `¬Send ∧ ¬Sync` | ✅ 可推出 |
| **5** | `heap U`、`heap? U` | 由 A1：`heap U` 为唯一所有权指针，`own` 移交后原线程置 `Moved` 不再访问，故 `Send(heap U) ⟺ Send(U)`；多线程只读访问 `*p` 等价于多线程只读访问 `U`，故 `Sync(heap U) ⟺ Sync(U)` | ✅ 可推出 |
| **6** | 聚合与和类型（struct、tuple、`[N]T`、enum、`T?`、`T ! E`、`error`） | 聚合值由其全部成员组成，跨线程移交或并发只读安全当且仅当每个成员均满足 `Send` 或 `Sync`（结构归纳） | ✅ 可推出 |
| **7** | `shared(readonly) U`、`shared(rwlock) U` 及其 `weak` | 控制块 `strong_rc`/`weak_rc` 为原子计数；跨线程传递句柄后，任何线程均可析构最后一个强引用（需 `Send(U)`），且多线程可同时只读访问 `U`（`readonly` 直接读、`rwlock` 多读者并发读，需 `Sync(U)`），故 `Send ⟺ Sync ⟺ Send(U) ∧ Sync(U)` | ✅ 可推出 |
| **7′** | `shared(mutex) U` 及其 `weak` | 互斥锁保证任一时刻至多一个线程访问 `U`（无需 `Sync(U)`），但锁可在任意持有线程中被获取或最后析构 `U`（等价于跨线程转移 `U` 的访问权，需 `Send(U)`），故 `Send ⟺ Sync ⟺ Send(U)` | ✅ 可推出 |
| **7″** | `shared(atomic) U` 及其 `weak` | `U` 限定为原子可用标量（自带硬件原子指令），控制块计数原子 $\Rightarrow$ 恒 `Send ∧ Sync` | ✅ 可推出 |
| **8** | 白盒容器（`Vec<T>`、`SlotBuf<T>`、`VecDeque<T>`、`HashMap<K, V>`、`LruCache<K, V>`） | 容器头与原生堆缓冲为唯一所有权（同第 5/6 行），只读访问不修改内部结构，故按元素类型实参归纳 `Send` 与 `Sync` | ⚠️ 见 `B-X4/G-2`（`LruCache` 的只读查询若修改 LRU 链表是否满足 `Sync`？） |
| **9** | 擦除类型（`heap fn`、`heap dyn`） | 由 A12 + K4 封闭表：`Send` 采用 P 策略（类型层为假，内建投递入口构造点逐项检查捕获项/具体类型 `Send`）；因独占可调对象可能含非 `Sync` 状态且无共享只读协议，`Sync` 为假 | ✅ 可推出 |
| **10** | `Fiber<T ! E>` | 由 A12 + K2/K4：有借用实参时属第 2 行视图（`¬Send`）；零借用豁免时帧为独占聚合，按第 6 行归纳帧内跨 `.await` 活跃变量的 `Send`；帧状态机单写者步进，`Sync` 为假 | ✅ 可推出 |
| **11** | `AnyError` | 由 core/04 §2.2：寄存器载荷限 `TrivialCopy ∧ Send`，`ErrorNode` 链为 `heap` 独占只读树且字段仅含 `String`/`literal`/平凡载荷，按第 1/5/6 行恒 `Send ∧ Sync` | ✅ 可推出 |
| **12** | 泛型形参 `T` | 保守假设：定义处无约束则 `¬Send ∧ ¬Sync`，显式声明 `<T: Send>` / `<T: Sync>` 方可按满足处理 | ✅ 可推出 |
| **13** | `FiberScope` | 仅以 `mut s` 借用形参出现在作用域体闭包中，不可持有、不可 `own` | ✅ 可推出 |
| **14** | `CompletionSender<T, E>`、`CompletionFuture<T, E>`、`Sender<T>`、`Receiver<T>` | 跨线程通道/完成对：共享状态块原子同步，值 `T`/`E` 经通道跨线程移交需 `Send(T) ∧ Send(E)`；端点本身为单方消费/发送句柄，不跨线程共享只读（`¬Sync`） | ✅ 可推出 |
| **14′** | `LocalSender<T>`、`LocalReceiver<T>` | 同域通道环形缓冲非原子，属域绑定（同第 3 行） $\Rightarrow$ `¬Send ∧ ¬Sync` | ✅ 可推出 |
| **15** | `SyncContext`、`WorkPool` | 跨线程任务投递路由句柄，内部就绪队列原子同步 $\Rightarrow$ `Send ∧ Sync` | ✅ 可推出 |

### 3.2 数据竞争自由（Data-Race Freedom, DRF）定理证明与两处规范缺口（`B-X4/G-2`）

**定理（DRF）**：在满足 A1、A3、A12、A14（且无 `mask [Unsafe]` / FFI 违约）的 Jenny 程序中，任意两个不同 OS 线程上的操作不会对同一内存位置发生非原子的并发读写或写写冲突。

**证明**：
1. 内存位置按所属存储类别分两类：
   - **线程/域私有位置**：栈、异步帧、托管堆 `gc`、句柄表、Arena、`@tls static`。由 A14(a)，域绑定对象永不离开所属 `JnGcHeapDomain`（且 `ThreadPinned` 固定线程，`StrandSerial` 保证 `active_running <= 1` 串行执行，迁移有队列同步先行发生关系）；栈、异步帧与独占原生堆 `heap T` 在跨线程投递时（`ctx.spawn` / `spawn_parallel` / `Channel.send` / `complete_ok`），由 A14(b) 强制通过 `own` 移交且要求 `Send`：
     - 对 `UniqueMove`：由 A1，发送方绑定立即置 `Moved`，原线程不再访问，所有权独占移交给目标线程；
     - 对 `TrivialCopy`：按位复制出独立内存，两线程无共享地址；
   - **跨线程共享位置**：只有三条合法建立跨线程共享的途径（A14(c)）：
     - ① `SharedValue` 且满足 `Send` 的类型：仅 `String`（`0b01` 态缓冲不可变，`rc` 与 `hash_cache` 均为原子操作）与 `shared(mode[, weak]) T`（`readonly` 不可变；`mutex` / `rwlock` 由锁保证互斥；`atomic` 由硬件原子指令保证）；
     - ② 全局 `static`：由 `E0704` 分流限定为编译期不可变常量或 `shared(mode) T`；
     - ③ `FiberScope.spawn_parallel` 的只读借用捕获 `fn[x]`：由 next/02 §4 规则 5 禁止 `mut` 捕获，强制 `Sync(Type(x))`，且父帧在 `fiber.scope(...).await` 汇合前处于 `Borrowed` 锁定（A3）并固定帧地址（A7），期间无任何线程可写 `x`。
2. **推导中检出的两处判定表缺口（`B-X4/G-2` 🟠）**：
   - **缺口 1（`LruCache<K, V>` 误列为按类型实参 `Sync`）**：
     `next/02 §5.1` 第 8 行将 `LruCache<K, V>` 与 `Vec<T>`、`HashMap<K, V>` 并列，规定其 `Sync`“按类型实参的 `Sync`”。但 `LruCache` 的核心语义是在查询（`get`）时更新访问顺序链表！若 `LruCache` 仅提供 `get(mut self)`，则 `Sync` 下无害但无用；若提供只读内部可变查询，则非原子更新链表会在多线程并发只读下造成**数据竞争**；
   - **缺口 2（`next/02 §7.1` 的同步原语类型未列入 `§5.1` 封闭判定表）**：
     `next/02 §5.1` 原则 1 规定“封闭：下表对每一类类型构造给出规则；遇到无规则的构造报内部错误”，但同卷 `§7.1` 定义的 `Atomic<F>`、`WaitGroup`、`AsyncMutex<T>`、`OsMutex<T>`、`OsRwLock<T>`、`SpinLock<T>` 及各锁守卫类型（`*Guard<T>`）均未出现在 `§5.1` 的 18 行判定表中！落地时须在 `§5.1` 补齐这一行（`Atomic<F>` 恒 `Send ∧ Sync`；互斥锁 `Send ∧ Sync ⟺ Send(T)`；读写锁 `Send ∧ Sync ⟺ Send(T) ∧ Sync(T)`；锁守卫 `¬Send ∧ ¬Sync`）。

### 3.3 U10 场景推演（4 个场景）

#### U10-S1（`shared(mutex) T` 承载 `Send ∧ ¬Sync` 的独占类型跨线程共享）
```jenny fragment
// CompletionSender<i64, TaskError> 是 Send ∧ ¬Sync（第 14 行）：
fn share_sender(own tx: CompletionSender<i64, TaskError>) -> shared(mutex) CompletionSender<i64, TaskError>? {
    var opt: CompletionSender<i64, TaskError>? = own tx
    return new shared(mutex) own opt   // 第 7′ 行：shared(mutex) U 只要求 Send(U)，不要求 Sync(U) → ✅ 合法！
}
```
- **逐语句状态**：`CompletionSender` 满足 `Send` 但 `¬Sync`；经 `shared(mutex)` 包装后满足 `Send ∧ Sync`（第 7′ 行），因为互斥锁将并发访问串行化。
- **适用公理与条文**：A14、next/02 §5.1 第 7′、14 行。
- **结论**：✅ 成立。

#### U10-S2（`shared(rwlock) T` 拒绝承载 `Send ∧ ¬Sync` 的类型）
```jenny fragment
fn bad_rwlock(own tx: CompletionSender<i64, TaskError>) -> shared(rwlock) CompletionSender<i64, TaskError> {
    return new shared(rwlock) own tx   // 第 7 行：shared(rwlock) U 要求 Send(U) ∧ Sync(U)，因 ¬Sync(tx) 报 E0704！
}
```
- **逐语句状态**：`rwlock` 允许多个线程同时持读锁访问 `U`，而 `CompletionSender` 为 `¬Sync`，在第 7 行被拒绝（`E0704`）。
- **适用公理与条文**：A14、next/02 §5.1 第 7 行。
- **结论**：✅ 成立。

#### U10-S3（`FiberScope.spawn_parallel` 捕获 `heap Node`（`Send ∧ Sync`）只读共享）
```jenny fragment
async fn parallel_read_box() -> void ! AnyError {
    val node: heap Node = new heap Node { id: 10 }   // Node 只含 i64，故 Send(heap Node) ∧ Sync(heap Node)
    fiber.scope(fn[node](mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn[node]() -> void ! AnyError { print(node.id) })?
        s.spawn_parallel(fn[node]() -> void ! AnyError { print(node.id) })?
    }).await?
}
```
- **逐语句状态**：`heap Node` 按第 5 行满足 `Sync`；父帧在 `fiber.scope` 期间锁定 `node` 为只读借用（A3），两个 worker 线程并发只读 `*node`，汇合后父帧才可继续或析构 `node`。
- **适用公理与条文**：A3、A14、next/02 §4 规则 5、§5.1 第 5 行。
- **结论**：✅ 成立。

#### U10-S4（`next/02 §7.1` 的 `Atomic<i64>` 在结构体中参与 `Send` / `Sync` 归纳）
```jenny fragment
struct Metrics {
    hits: Atomic<i64>,
}
```
- **逐语句状态**：`Metrics` 按第 6 行归纳字段 `hits: Atomic<i64>`；现行 `next/02 §5.1` 表漏列 `Atomic<F>` 等 `§7.1` 原语（`B-X4/G-2`），补入后 `Send(Metrics) ∧ Sync(Metrics)` 成立。
- **适用公理与条文**：A14、next/02 §5.1、§7.1。
- **结论**：**`B-X4/G-2` 🟠（判定表漏列同卷 §7.1 同步原语，补行即闭合）**。

---

## 4. 本包发现汇总

| 编号 | 类别 | 级别 | 涉及项 | 摘要与建议 |
| :--- | :-: | :-: | :--- | :--- |
| `B-X4/G-1` | `G` | **🟠** | U4 / A7 | A7 推导 `E0712` 时须区分“视图根 `Origin`”与“视图目标存储 `TargetStorage`”（经 `heap T`/`Vec`/`SlotBuf` 堆间接边后目标存储在堆上，不随帧搬移）；且 D-1′ 中 `async fn` 的 `mut p: heap T` 不作源属于结合 A7 与落点表简化的保守收敛，应在推导链注明（同时 A7 检出现行 `E0712` 的漏检已记为 `B-X5/G-4` 🔴）。 |
| `B-X4/G-2` | `G` | **🟠** | U10 / A14 | 从 A14 推导 `next/02 §5.1` 封闭表时发现两处缺口：① 同卷 `§7.1` 的同步原语类型（`Atomic<F>`、`WaitGroup`、`AsyncMutex<T>`、`OsMutex<T>`、`OsRwLock<T>`、`SpinLock<T>` 及各 `*Guard<T>`）未列入 `§5.1` 封闭判定表；② 第 8 行 `LruCache<K, V>` 需确认其查询仅限 `mut self`（无内部可变链表修改），否则不能与 `Vec`/`HashMap` 同判 `Sync`。 |
| U5 结论 | `R` | — | U5 / A4–A5 | 将 `EdgeKind`（`OwnEdge` / `ViewEdge` / `SharedEdge`）按 A1 所有权拓扑在 K0 §2 基本概念中给出纯结构定义，即可彻底消除 A4 与 A5 的循环依赖，形成 `EdgeKind + A1 → A4 → A5` 的单向 DAG。 |
