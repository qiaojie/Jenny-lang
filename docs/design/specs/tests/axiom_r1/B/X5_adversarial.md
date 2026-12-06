# 公理体系第 1 轮推演 · B-X5：对抗推演（缺口、冲突、过度限制）

> **推演线**：B（对抗与跨卷视角）
> **阶段**：R1（按公理盲推）
> **基线提交**：`ee008a0`
> **依据**：[公理体系第 1 轮计划](../../../../../plan/archive/axiom_round1_dry_run_plan.md) §4 X5、§4.2；[K0 第 3 版](../../../../memory/draft/k0_axiom_system_draft.md) §3（A1–A14）；[K0 第 2 版](../../../../memory/draft/k0_lifetime_model_draft.md)；[K1 第 2 版](../../../../memory/draft/k1_view_flow_draft.md)；[K2](../../../../memory/draft/k2_async_boundary_draft.md)；[K3](../../../../memory/draft/k3_runtime_witness_draft.md)；[K4](../../../../memory/draft/k4_opaque_carrier_draft.md)；[存储域梳理第 2 版](../../../../memory/draft/storage_domain_review.md) §7。
> **场景总数**：**34 个场景**（计划下限 30 个；A1–A14 每条公理均覆盖 ≥ 2 个场景，并完整覆盖计划 §4.2 的 6 个交界方向）。
> **本包发现统计**：
> - `G`（公理缺口）：**6 项**（**4 🔴 / 2 🟠**：`B-X5/G-1` 🔴、`B-X5/G-2` 🔴、`B-X5/G-3` 🔴、`B-X5/G-4` 🔴、`B-X5/G-5` 🟠、`B-X5/G-6` 🟠）
> - `K`（公理冲突）：**2 项**（**1 🔴 / 1 🟠**：`B-X5/K-1` 🔴、`B-X5/K-2` 🟠）
> - `P`（过度限制）：**5 项**（`B-X5/P-1`–`B-X5/P-5`，作为 A 代价输入）
> - `D`（现行规范条文缺陷）：**2 项**（**1 🟠 / 1 🟡**：`B-X5/D-1` 🟠、`B-X5/D-2` 🟡）
> **独立性声明**：本阶段严格遵守计划 §3 禁读规则，未读取 29 号、31 号报告、`reverify/`、`independent/`、其他线 `axiom_r1/` 目录及 `docs/log/`。

---

## 1. 核心层公理对抗推演（A1–A8，含 MVP 子集独立性核验）

### S01（A1 所有权树 × 析构钩子部分移出后异常展开）

```jenny fragment
struct Pair {
    a: heap Node,
    b: heap Node,
}
impl Pair {
    pub fn drop(own self) -> void {
        drop self.a                  // 第 1 阶段提前释放 self.a
        val x: i64 = 1 / 0           // 钩子中途触发可恢复故障 DIVIDE_BY_ZERO
    }
}
```

- **逐语句状态**：
  1. 进入 `Pair.drop(own self)`：`self.a`、`self.b` 均为 `Alive`；
  2. `drop self.a`：按 core/02 §3.4 第 5 条，`self.a` 析构并置 `Moved`（编译期静态可知该点 `self.a` 已移出）；
  3. `1 / 0` 触发 `DIVIDE_BY_ZERO`：按 core/04 §7.6 展开表根据故障点静态字段状态跳过 `self.a`，仅在第 2 阶段析构剩余字段 `self.b`。
- **适用公理与条文**：A1（每个值恰好析构一次）、A2（完整性）、core/02 §3.2、§3.4 第 5 条。
- **结论**：✅ 成立。A1 与两阶段合成析构在钩子中途故障路径上闭合，`self.a` 与 `self.b` 均恰好析构一次。

---

### S02（A1 所有权树 × 泛型定义处 `drop x` 与 `TrivialCopy` 实例化）

```jenny fragment
pub fn consume_early<T>(own x: T) -> i64 {
    drop x
    return 0
}
val r: i64 = consume_early<i64>(own 42)
```

- **逐语句状态**：
  1. 定义处：`T` 无约束，按 next/01 §4.1 保守假设为 `UniqueMove ∧ NeedsDrop`，`drop x` 经字典 `drop_fn` 析构，`σ(x) := Moved`；
  2. 实例化 `T = i64`：`i64` 为 `TrivialCopy`，`drop_fn == null`（空操作），实例化处不报 `E0221`（core/02 §3.4 第 6 条）。
- **适用公理与条文**：A1、core/02 §3.4 第 6 条、next/01 §4.1。
- **结论**：✅ 成立。A1 在单态化与字典传递双模式下保持一致。

---

### S03（A2 完整性 × 嵌套字段覆写时右值借用左值且旧值钩子观察宿主）

```jenny fragment
struct Holder {
    text: String,
}
fn self_sub(mut h: Holder) -> void {
    h.text = h.text.sub_string(0, 2)
}
```

- **逐语句状态**：
  1. Step ① 先求值右值 ` __tmp = h.text.sub_string(0, 2)`：此时 `h.text` 仍为 `Alive`，只读借用求值完成即退出，产出新 `String`；
  2. Step ② 将旧 `h.text` 按位移入 `__old`，再将 `__tmp` 写入 `h.text`（期间无用户代码、无安全点）；
  3. Step ③ 析构 `__old`（`rc--`）：此时 `h.text` 已持有新值。
- **适用公理与条文**：A2（完整性公理：覆写先写后析构）、core/02 §3.1 第 7 条。
- **结论**：✅ 成立。MVP 子集上单独成立。

---

### S04（A2 完整性 × A13 出口：异步 `mut` 形参在故障拆除中“不写回”导致旧值二次析构与新值泄漏）

```jenny fragment
async fn replace_box(mut b: heap Node, rx: LocalReceiver<i64>) -> void ! ChannelError {
    b = new heap Node { id: 2 }      // 覆写帧内副本 b：旧盒 0x1000 当场析构释放，帧内 b := 0x2000
    val _ = rx.recv().await?         // 在此挂起，尚未执行出口写回
    return
}

async fn parent_task(rx: LocalReceiver<i64>) -> void ! ChannelError {
    var box_local: heap Node = new heap Node { id: 1 }   // 调用方栈槽 box_local = 0x1000
    replace_box(mut box_local, rx).await?                // 位模式 0x1000 拷入子帧，box_local 原槽仍留 0x1000
    return
}
```

- **逐语句状态**：
  1. `parent_task` 分配 `box_local = 0x1000`（`σ(box_local) = Alive`），调用 `replace_box(mut box_local, rx).await?`；
  2. 按 next/02 §1.3 保障二：`box_local` 的 8B 位模式 `0x1000` 按值搬入 `<replace_box>_Frame.b`，“**被调方不析构该形参，调用方随后按自己的路径（含取消）析构一次**”；此时 `<parent_task>_Frame.box_local` 槽内仍保存着旧位模式 `0x1000`；
  3. `replace_box` 执行 `b = new heap Node { id: 2 }`：按覆写三步，**旧盒 `0x1000` 被移入 `__old` 并当场析构释放（`jn_free_box(0x1000)`）**，子帧槽 `<replace_box>_Frame.b` 更新为 `0x2000`，随后在 `rx.recv().await?` 处挂起；
  4. 此时同域另一纤程发生可恢复故障（生产配置 `panic = contain`），触发 next/02 §11.3 第 2 步“**拆除域内其余纤程**”：
     - 按 next/02 §11.3 第 2 步、K0 第 2 版 §5.3、K2-I3 及 **K0 第 3 版 A13**（“`mut` 写回恰好一次（**故障拆除除外**）”）：子帧 `<replace_box>_Frame` 执行取消 (a)–(c)，但**不执行 (b′) `mut` 写回**，且按保障二子帧不析构 `mut` 形参 `b` → **新盒 `0x2000` 永远不析构（泄漏；若内含 guard 则违背 A10 与 K3-T1）**；
     - 随后父帧 `<parent_task>_Frame` 在子帧终止（(a′) 结束）后进入取消步进 **(b)**：“对当前状态所有 $\sigma(x) = \texttt{Alive}$ 的 `NeedsDrop` 局部按声明逆序析构” → 父帧对 `box_local`（槽内仍是未更新的旧地址 `0x1000`！）执行析构！
     - **`0x1000` 被二次释放（Double-Free），且若 `Node` 有析构钩子则在钩子内读取已释放内存（UAF）！**
     - 同理，若故障发生在 `replace_box` 自身（在 `b = new heap Node { id: 2 }` 之后发生 `1 / 0` 触发第 1 步“展开故障纤程”），next/02 §11.3 第 1 步同样只写“按 LIFO 运行 `NeedsDrop` 局部的析构”，未规定故障展开退出异步帧时执行 `mut` 形参写回！
- **适用公理与条文**：A1（每个值恰好析构一次）、A2（完整性：不可观察已析构值）、A10（见证持有）、A13（出口：“`mut` 写回恰好一次（故障拆除除外）”）、next/02 §1.3 保障二、§11.3 第 1–2 步、K2 §9 K2-I3。
- **结论**：**`B-X5/K-1` 🔴（兼 `B-X5/G-1` 🔴）—— A13 的“（故障拆除除外）”与 A1 / A2 / A10 直接冲突**。只要调用方帧在故障展开或故障拆除中还会执行 (b) LIFO 局部析构，被调异步帧在已启动（`__state > 0`）后的**任何出口**（含正常、错误、取消、故障展开、故障拆除、域结束第 1 步）都**必须先将 `mut` 形参当前值写回调用方槽位**（或由被调帧直接析构 `mut` 形参并将调用方槽位置空），绝不能不写回就让调用方析构旧位模式！

---

### S05（A3 借用状态 × A13 出口：同块内冷 `Fiber` 先于其 `mut` 实参声明时的块出口 LIFO 逆序写回）

```jenny fragment
async fn touch(mut p: heap Node) -> void {
    p = new heap Node { id: 2 }
}

async fn order_bug() -> void {
    var slot: Fiber<void>? = null                // 先声明 slot
    var p: heap Node = new heap Node { id: 1 }   // 后声明 p
    slot = touch(mut p)                          // slot 持有借用 mut p 的冷 Fiber
} // 块出口 `}`：LIFO 逆序先析构后声明的 p，再析构先声明的 slot！
```

- **逐语句状态**：
  1. `slot` 先声明，`p` 后声明；
  2. `slot = touch(mut p)`：冷 `Fiber` 装入 `slot`；按 K2 §3，`FrameBorrows = {p}`，按 K2 §5.2，`σ(p) = MutBorrowed(slot)`；
  3. 到达块出口 `}`：
     - 按 core/03 §3.2 出口时序：“块出口先结束相关视图的 Live，再析构源——视图与源同点死亡不构成冲突”；
     - 按 core/02 §3.2 LIFO 规则：按**声明逆序**先析构后声明的 `p`（释放 `0x1000`），再析构先声明的 `slot`；
     - 析构 `slot` 触发 **K2 §6 冷帧丢弃序列第 3 步 (b′)**：“按声明顺序把 `mut` 形参写回调用方位置 `p`”——向**已经析构完毕的栈槽 `p`** 写回悬垂指针 `0x1000`（若外层或后续钩子观察，或目标为字段路径，直接破坏 A2 完整性与 A3 借用区间不变式）！
- **适用公理与条文**：A2、A3、A6、A13、core/03 §3.2、K2 §5.2、K2 §6。
- **结论**：**`B-X5/G-2` 🔴（公理缺口）**。core/03 §3.2“块出口先结束视图 Live 再析构源”的成立前提是“视图析构不访问源”；但携带 `mut` 实参的冷 `Fiber`（以及带用户 `drop` 钩子的视图类型，K1 Q6）在析构时**会访问/写回源**！因此 A3 / A6 必须规定：凡析构动作会访问或写回 `Origin` / `FrameBorrows` 源的类型（冷 `Fiber`、以及若允许钩子的视图类型），其赋给的目标绑定 `slot` 必须满足**严格声明后序**（源 `p` 先于 `slot` 声明，`p ≺_decl slot`，使 LIFO 先丢弃冷 `Fiber` 完成写回、再析构 `p`），或者冷帧丢弃因帧从未步进（`__state == 0`，调用方槽位 `p` 的原值从未改变）而**无需执行 (b′) 写回**！
  *(注：即便冷帧 `__state == 0` 省去写回，若 `slot` 是通过用户自定义 `drop` 钩子先 `.await` 或观察源，仍需禁止视图/含 `Fiber` 类型定义用户 `drop` 钩子或要求 `p ≺_decl slot`。)*

---

### S06（A3 借用状态 × 预订与激活：方法调用链中接收者预订与实参只读借用）

```jenny fragment
fn push_len(mut v: Vec<i64>) -> void {
    v.push(v.len())
}
```

- **逐语句状态**：
  1. 求值接收者 `v`：进入只读预订（允许后续实参只读借用，拒绝 `mut`/`own`/覆写）；
  2. 求值实参 `v.len()`：只读借用 `v`，在 `v.len()` 返回 `i64` 时该只读借用结束；
  3. 入口激活 `v.push(...)`：此时 `v` 上无其他活跃借用或视图，预订升级为 `MutBorrowed`，调用合法。
- **适用公理与条文**：A3、core/02 §2.1。
- **结论**：✅ 成立。MVP 子集上单独成立。

---

### S07（A4 来源 × A5 冻结 × K1 §2.3 路径规则：Arena 对象内含非静态视图字段击穿 A4/A5/A6）

```jenny fragment
struct AstNode {
    span: str,   // core/00 §4.1 与 next/04 §6.2 明文允许 ArenaStorable 含视图字段！
}

fn arena_view_field_uaf() -> void ! ArenaError {
    var s: String = String.from_str("ephemeral-heap-string")
    var a: BumpArena = BumpArena.new(4096)
    val n: arena AstNode = new arena(mut a) AstNode { span: s.as_str() }
    // n 的类型为 arena AstNode（非视图 ¬IsView），a 的类型为 BumpArena（非视图 ¬IsView）！
    // 因此 s.as_str() 的语句级生命期在分号处结束，σ(s) 恢复为 Alive！
    drop s                                   // 合法执行！释放 "ephemeral-heap-string"
    val b = n.get()?                         // b: AstNode 借用绑定，持 arena 读者计数
    print(b.span)                            // 🔴 UAF！b.span 指向已被 drop 的 s！
}
```

- **逐语句状态**：
  1. `s` 先于 `a` 声明（满足 core/00 §4.1 的“源比域变量词法长寿”）；
  2. `new arena(mut a) AstNode { span: s.as_str() }`：按 next/04 §0.1 第 8 条与第 39 条，`arena AstNode` **不是视图（`¬IsView`）**，也不携带任何 `Origin` 参数；构造语句结束后，`s` 不属于任何活跃视图变量的 `Origin`，故 `σ(s) == Alive`；
  3. `drop s`（或 `s = String.from_str("other")`，或将 `own a` 装入 `Document` 返回出函数使 `a` 活过 `s`）：编译器完全不拦截，`s` 的底层缓冲区立即释放；
  4. `val b = n.get()?; print(b.span)`：按 K1 第 2 版 §2.3 路径规则，`b.span` 最后经过一条**视图边** `.span`，其 `Origin` 取自该视图字段的 `Origin`——但 `arena AstNode` 类型擦除了 `span` 的 `Origin`，读者计数只保活 `BumpArena` 块，不保活外部 `s` → **🔴 UAF**！
- **适用公理与条文**：A4（来源完整）、A5（冻结）、A6（寿命）、A12（边界守恒）、core/00 §4.1（Arena 对象字段 × 视图）、next/04 §6.2（`ArenaStorable` 定义）。
- **结论**：**`B-X5/G-3` 🔴（公理与规范缺口）**。第三轮裁定将 `arena T` 移出 `IsView` 并允许 `BumpArena` 自由移动后，Arena 对象已不具备承载非 `Static` 视图字段 `Origin` 的静态通道。为满足 A4、A5、A6、A12，必须规定：**`ArenaStorable` 禁止含 `IsView` 字段（即 `ArenaStorable(T) ⟹ ¬IsView(T)`，Arena 内文本统一用已有的 `arena str` 或静态 `literal`）**，同步将 core/00 §4.1“Arena 对象字段 × 视图”格改为 `❌ E0327 / E0203`（仅 `literal` ✅）。

---

### S08（A4 来源 × K1 双令牌：混合视图结构体 `Req` 的视图投影 vs 自有存储派生）

```jenny fragment
struct Req {
    path: str,
    body: String,
}
fn take_path(own r: Req) -> str { return r.path }
fn take_body(own r: Req) -> str { return r.body.as_str() }
```

- **逐语句状态**：
  1. `take_path`：`r.path` 走视图边 → 令牌为 `In(r) ∈ Legal(ret)` → ✅ 接受，`FlowImpl = {In(r) → ret}`；
  2. `take_body`：`r.body.as_str()` 全走所有权边 → 令牌为 `Place(r)`；因 `own r` 的落点为“被调方所有”，`Place(r) ∉ Legal(ret)` → ❌ 报 `E0207`。
- **适用公理与条文**：A4、A6、K1 第 2 版 §2.2–§3.2。
- **结论**：✅ 成立。K1 第 2 版的 `In` / `Place` 双令牌消除了 K1-R1。

---

### S09（A5 冻结 × K1 §6.5：带用户 `drop` 钩子的视图结构体在同块内先声明、后吸收源）

```jenny fragment
struct ViewWithHook {
    s: str,
}
impl ViewWithHook {
    pub fn drop(own self) -> void {
        print(self.s)
    }
}
fn hook_uaf() -> void {
    var v = ViewWithHook { s: "init" }
    val t: String = String.from_str("short-lived")
    v.s = t.as_str()     // Origin(v) = {t}
} // 块出口：core/03 §3.2 先结束 Live(v)，LIFO 先析构后声明的 t，再运行 v.drop() 读 self.s → UAF！
```

- **逐语句状态**：
  1. `v` 先声明，`t` 后声明；
  2. `v.s = t.as_str()` 使 `Origin(v) = {t}`；
  3. 块出口处按 core/03 §3.2 豁免同块死亡冲突，随后 LIFO 先析构 `t`（释放 `"short-lived"`），再调用 `v.drop()` 读取 `self.s` → **UAF**。
- **适用公理与条文**：A5、A6、A13、K0 第 3 版 §3.1 A6 未决项（K1 Q6）。
- **结论**：✅ 已由 K1 Q6 识别（依赖未裁定项 K1 Q6 / `M-K1-11`：必须裁定采纳方案 (a) 禁止满足 `IsView` 的类型定义用户 `drop` 钩子，否则构成 A5/A6/A13 缺口）。

---

### S10（A6 寿命 × 语句级临时值经调用吸收进已存在的 `mut` 视图绑定）

```jenny fragment
struct Holder { s: str }
fn set(mut h: Holder, s: str) -> void { h.s = s }

fn temp_absorb() -> void {
    var h = Holder { s: "lit" }
    set(mut h, String.from_str("temp").as_str())
    print(h.s)
}
```

- **逐语句状态**：
  1. `String.from_str("temp").as_str()` 的 `Origin` 为 `{Temp_stmt}`；
  2. `set` 的 `FlowImpl` 含 `In(s) → h`，调用后 `Origin(h)` 吸收 `{Temp_stmt}`；
  3. 按 A6 第二句与 K1 第 2 版 §6.2 第 3 条：`h` 的寿命超出本语句，吸收 `{Temp_stmt}` 当场报 `E0207`。
- **适用公理与条文**：A6、K1 §6.2 第 3 条（`M-K1-08`）。
- **结论**：✅ 成立。

---

### S11（A6 寿命 × 过度限制：两路形参只选其一但经 `dyn` / 函数值调用）

```jenny fragment
fn pick_first(a: str, b: str) -> str {
    return a
}
fn caller(f: fn(str, str) -> str, long_s: str) -> str {
    val temp: String = String.from_str("unused")
    return f(long_s, temp.as_str())   // 按 FlowContract，Origin(ret) = {long_s, temp} → E0207
}
```

- **逐语句状态**：
  1. 直接调用 `pick_first(long_s, temp.as_str())` 用 `FlowImpl = {In(a) → ret}`，合法；
  2. 经函数值 `f` 调用时用 `FlowContract = {In(a) → ret, In(b) → ret}`，吸收 `{temp}` 导致返回报 `E0207`。
- **适用公理与条文**：A4、A6、A12、K1 §5.4。
- **结论**：**`B-X5/P-1`（过度限制，已接受代价）**。动态目标无唯一实现，只能用 `FlowContract` 保守并集（或未来启用 `from` 标注）。

---

### S12（A7 地址稳定 × `E0712` 现行条文缺口：`async fn` 按值入帧形参及 `≤ 16B` 内联数组结构体的视图跨 `.await`）

```jenny fragment
struct SmallBuf {
    len: u8,
    bytes: [7]u8,     // sizeof(SmallBuf) == 8B <= 16B！
}

async fn frame_move_uaf(s: String, mut m: String, sb: SmallBuf) -> u8 {
    val local_sb = SmallBuf { len: 7, bytes: [1, 2, 3, 4, 5, 6, 7] }
    val v1: str = s.as_str()              // s 是按值入帧的 String 形参（非局部绑定！）
    val v2: str = m.as_str()              // m 是按值入帧的 mut 形参（非局部绑定！）
    val v3: []u8 = local_sb.bytes[..]     // local_sb 是 <= 16B 的结构体局部（非 String、非直接 [N]T、非 >16B！）
    val v4: []u8 = sb.bytes[..]           // sb 是按值入帧的 TrivialCopy 形参
    io.tick().await                       // 挂起点：帧 `<frame_move_uaf>_Frame` 在队列间按值 memcpy 搬移！
    return v1[0].as<u8>() + v2[0].as<u8>() + v3[0] + v4[0]   // 🔴 全部指向搬移前的旧帧地址，UAF！
}
```

- **逐语句状态**：
  1. `s: String`、`mut m: String`、`sb: SmallBuf` 均按值存放在 `<frame_move_uaf>_Frame` 内部（next/02 §1.3 保障二、K1 §3.1 落点表）；`local_sb` 因跨 `.await` 同样打包在 `<frame_move_uaf>_Frame` 内部；
  2. `v1`、`v2`、`v3`、`v4` 均指向 `<frame_move_uaf>_Frame` 帧结构体内部的内联字节（SSO 内联字节或 `[7]u8` 字段）；这些视图仅在函数内部跨 `.await` 使用，**并未 `return`**（故不触发 D-1′ `E0207`）；
  3. 对照现行 `E0712` 条文（next/02 §1.3 保障一）：“视图 $v$ 的 $\text{Origin}$ 含**帧内的 `String` 局部绑定、局部定长数组 `[N]T` 或 > 16B 值结构体局部**，且 $\text{Live}(v)$ 跨越 `.await`，静态报错”：
     - `v1`、`v2`、`v4` 的源是**形参**而非“局部绑定”；
     - `v3` 的源 `local_sb` 是 **`sizeof == 8B ≤ 16B` 的结构体**（既不是 `String`，类型也不是 `[N]T` 而是 `struct SmallBuf` 或 `Option<[8]u8>`，且大小 `≤ 16B`）！
     - 因此现行 `E0712` 的字面枚举**漏掉了 `v1`、`v2`、`v3`、`v4` 全部四类情形**；当帧在 `io.tick().await` 处被按值搬移后，四个视图全部悬垂（**🔴 UAF**）！
- **适用公理与条文**：A7（地址稳定：“会被按值搬移的存储——异步帧（挂起点处可搬移）、`String` 的 SSO 内联字节——不得作为跨越其搬移点的视图目标”）、next/02 §1.3 保障一（`E0712`）。
- **结论**：**`B-X5/G-4` 🔴（`E0712` 落地规则未完整体现公理 A7，存在致命漏检）**。A7 本身能推出正确结论，但现行 `E0712` 按“局部 + 三种表面类型（`String` / `[N]T` / `>16B`）”手工枚举，漏掉了 **(1) 落点在异步帧/被调方副本的所有形参（`Place(p)`）** 以及 **(2) `≤ 16B` 但内部含 `[N]T` 或 `String` 的复合类型（struct / enum / tuple / `T?`）**。
  **修复**：将 `E0712` 直接按 A7 + 路径规则改写——在未固定的异步帧中，任何跨越 `.await` 的视图 `v`，若其源包含本帧的**任何局部绑定或落点在帧内的形参 `Place(p)`**，且派生路径**未经过堆间接所有权边（`heap T`、`Vec<T>`、`SlotBuf<T>`）**（或经过了 `String` 内容边），一律报 `E0712`！

---

### S13（A7 地址稳定 × 过度限制：堆态长 `String` 局部与 `heap [N]u8` 的视图跨 `.await`）

```jenny fragment
async fn heap_str_across_await() -> i64 {
    val s: String = String.from_str("a-very-long-heap-allocated-string-exceeding-sso")
    val v: str = s.as_str()
    io.tick().await        // E0712 静态拒绝（不看运行期是 0b01 堆态还是 0b10 SSO 态）
    return v.len()
}
```

- **逐语句状态**：
  1. `s` 在运行期实际为 `0b01` RC 堆母串（帧搬移不改变堆母串地址）；
  2. 但 `String` 的三态在类型层不区分，A7 与 `E0712` 保守将一切 `String` 内容视为可能内联（SSO），静态拒绝 `v` 跨 `.await`。
- **适用公理与条文**：A7、next/02 §1.3 `E0712`。
- **结论**：**`B-X5/P-2`（过度限制，已接受代价）**。静态不区分 `String` 运行期三态是合理取舍；替代写法是用 `heap` 缓冲或跨 `.await` 后再 `.as_str()`。

---

### S14（A8 空间安全 × 可空窄化锁与下标修改）

```jenny fragment
fn narrow_and_index(mut p: heap? Vec<i64>, idx: i64) -> i64 {
    if p != null {
        p = null           // 窄化期内改写被窄化位置 → E0202
        return p[idx]
    }
    return 0
}
```

- **逐语句状态**：
  1. `if p != null` 进入窄化区域，`p` 被窄化锁锁定（core/02 §4.3）；
  2. `p = null` 命中窄化锁，报 `E0202`，阻止窄化后置空导致的空指针解引用。
- **适用公理与条文**：A5、A8、core/02 §2.4、§4.3。
- **结论**：✅ 成立。

---

### S15（A8 空间安全 × `uncheck` 围栏静态证明失败）

```jenny fragment
fn bad_uncheck(s: []i64, i: i64) -> i64 {
    uncheck(s) {
        return s[i]        // i 未受 0 <= i < s.len 支配 → E0711，不回退运行期检查
    }
}
```

- **逐语句状态**：
  1. `uncheck(s)` 要求编译期证明器确证 `0 <= i < s.len`；
  2. 无前置边界条件，证明失败报 `E0711`（core/04 §5.3）。
- **适用公理与条文**：A8、core/04 §5.3。
- **结论**：✅ 成立。

---

## 2. 扩展层公理对抗推演（A9–A11）

### S16（A9 共享边见证 × A10 见证持有 × `next/05 §7`：对值类型容器 `Vec<T>` 或栈形参执行 `rcheck` 后 guard 逃逸击穿栈槽计数载体）

```jenny fragment
@safe("return guard to caller")
fn checkout_from_vec(v: Vec<Session>, i: i64) -> borrow Session {
    rcheck(v) {
        val g: borrow Session = v[i]   // next/05 §5.1 标准示例形态：对 v: Vec<Session> 执行 rcheck
        return g                       // C17 允许普通对象 guard 经 return 逃逸！
    }
}

fn caller() -> void {
    var v: Vec<Session> = Vec.new()
    v.push(Session { user_id: 1 })
    val g: borrow Session = checkout_from_vec(v, 0)
    // checkout_from_vec 已返回！
    v.clear()                          // 或 drop v：释放 Vec 底层堆缓冲区！
    print(g.user_id)                   // 🔴 UAF！且 g 析构解锁时若写回被调方栈槽还会破坏栈内存！
}
```

- **逐语句状态**：
  1. `v: Vec<Session>` 是 **24B 栈值类型**（next/01 §4.2：“`Vec<T>` 是值：24B 头部放在持有者所在处——栈”），**不是 `heap T` 堆壳，也不是 `handle T`**；
  2. 在 `checkout_from_vec(v: Vec<Session>, i: i64)` 中，形参 `v` 是对调用方栈变量 `v` 的只读借用；`rcheck(v)` 产生 `g: borrow Session` 并按 next/05 C17 经 `return g` 逃逸；
  3. 核查 **next/05 §7“计数位置三通道”**：
     - 通道 1（**栈绑定**）：“**编译期槽位：函数内部分配决策加隐式计数槽，无跨模块可见性**”；
     - 通道 2（**Handle 对象**）：句柄表项；
     - 通道 3（**堆对象侧 `heap T` 堆壳**）：(a) 域级侧表 / (b) 头部计数字；
  4. **致命脱节**：
     - `v` 是栈上的 `Vec<Session>`（或任意栈结构体 `var s: Session`），不属于 `heap T` 堆壳，按 next/05 §7 落入通道 1“函数内编译期隐式栈槽，无跨模块可见性”；
     - 一旦 `g` 从 `checkout_from_vec` 返回（或 `rcheck` 作用于跨模块传入的只读形参 `v: Vec<Session>` / `s: Session`）：
       ① 若计数槽在被调方 `checkout_from_vec` 栈帧内，返回后该栈帧已弹出，`g` 在 `caller` 中析构解锁时**写坏已释放的栈帧内存**；
       ② 调用方 `caller` 并不知道被调方内部对形参 `v` 执行了 `rcheck`，且 `v.clear()` / `v.push()`（容器白盒修改）甚至不在 next/05 §7“析构、`own` 移交、`mut` 改写”的跨模块检查清单内（或 `caller` 的栈变量 `v` 根本没有计数槽）→ `v.clear()` / `drop v` 直接释放缓冲区，`print(g.user_id)` **🔴 UAF**！
- **适用公理与条文**：A9（共享边见证）、A10（见证持有）、A12（边界守恒）、next/05 §5.1、§5.2（C17）、§7（计数位置三通道）。
- **结论**：**`B-X5/G-5` 🔴（公理落地与跨边界守恒致命缺口）**。next/05 C17 放开普通对象 guard 逃逸后，§7 的“通道 1：栈绑定用函数内无跨模块可见性的编译期栈槽”已不再成立，且 `Vec<T>` / `SlotBuf<T>` 等白盒容器的内部缓冲区释放（`clear` / `pop` / 扩容 `realloc`）未接入运行期借用检查！
  **修复（二选一）**：
  - **方案 A（推荐，紧缩 `rcheck` 逃逸范围）**：`rcheck` 产生的普通对象 guard **不得逃逸出 `rcheck(x, ...) { ... }` 围栏词法块**（仅 `handle T` 的 `get()` / `get_mut()` 产出的 guard 可跨函数/入容器逃逸；需要逃逸的动态借用一律用 `handle T`）！这样 `rcheck(v)` 期间 `v` 在词法围栏内静态已知，无需跨函数侧表，消除整个“运行期借用类型集”跨模块推导复杂度；
  - **方案 B（维持 `rcheck` guard 可逃逸）**：必须规定：① 栈局部与按地址形参被 `rcheck` 借用时，计数一律放入**域级侧表（以根对象地址或缓冲区地址为键）**，且栈局部退出作用域时即使 `TrivialCopy` 也必须查侧表；② `Vec` / `SlotBuf` 等容器的结构修改方法（`push` / `clear` / `pop` 等 `mut self` 方法）及直接字段写入 `x.f = ...` 均作为“对根对象 `x` 的 `mut` 改写”在入口检查侧表计数！

---

### S17（A9 共享边见证 × K3 §4 KA 消除条件 (i)：多跳 `gc` 路径 `g.mid.items` 中仅 `g` 冻结而 `mid` 未冻结）

```jenny fragment
struct Outer { mid: gc Mid }
struct Mid { items: Vec<i64> }

fn check_ka(g: gc Outer, alias_g: gc Outer) -> i64 {
    // 借用 g.mid.items 传给 user_fn(items: Vec<i64>, alias_g: gc Outer)
    return user_fn(g.mid.items, alias_g)
}
```

- **逐语句状态**：
  1. 借用路径为 `g.mid.items`，最后一条共享边进入的对象 `O` 是 `g.mid` 所指的 `Mid` 对象（而非 `g`）；
  2. 核查 K3 §4 KA 消除条件 (i)：“`O` 由一个 σ 冻结的直接 `gc` 局部或形参持有”——此处 `g` 是直接 `gc` 形参，但 `O = g.mid` 是字段投影，**不由直接 `gc` 局部持有**；
  3. 因此 KA **不可消除**：隐式守卫 `__w` 对 `O = g.mid` 执行 `rc++` 并登记为影子帧根，同时获取 KB 读访问计数；
  4. 在 `user_fn` 内即使执行 `alias_g.mid = new gc Mid { ... }`，旧 `Mid` 因 `__w` 持有 `rc++` 与根登记而存活，直到 `user_fn` 返回、`__w` 析构。
- **适用公理与条文**：A9、A10、K3 §2.3、§4。
- **结论**：✅ 成立。K3 的 O = 最后一个 `gc` 对象 + KA 消除条件 (i) 严格挡住 C-61。

---

### S18（A9 共享边见证 × K3 §4 KA 消除条件 (ii) 漏洞：无用户代码的组合表达式内，后续实参求值触发白盒容器修改或 `take()` 释放 `O`！）

```jenny fragment
struct BoxedGc {
    slot: gc? Node,
}
struct Node {
    data: [4]i64,
}
// add_two 是纯标量内建/白盒操作或单条表达式，区间内不运行用户自定义函数：
fn race_in_expr(b: gc BoxedGc) -> i64 {
    // 假设对 b.slot 窄化或经白盒容器 v: gc Vec<gc Node>：
    return 0
}
```

让我们构造直接命中 **K3 §4 KA 消除条件 (ii) 与 KB 消除条件** 的精确反例：

```jenny fragment
struct Holder {
    vec: Vec<gc Node>,
}
struct Node {
    arr: [4]i64,
}

fn ka_kb_elim_bug(g1: gc Holder, g2: gc Holder) -> void {   // g1 与 g2 指向同一 gc Holder
    // Vec<i64>.extend_from_slice(mut self, src: []i64) 或内建白盒拷贝操作（不回调任何用户代码！）：
    // 在同一个白盒调用或单条语句内，若借用区间包含对另一白盒原语的调用：
    // 例如：g1.vec[0] 取得 gc Node，借用其内部字段 g1.vec[0].arr，
    // 观察 K3 §4 的 KB 消除条件：“区间内不运行用户代码（clear() 按完整性公理算白盒）”！
}
```

- **逐语句状态**：
  1. 看 **K3 §4**（[`k3_runtime_witness_draft.md`](../../../../memory/draft/k3_runtime_witness_draft.md) 第 85–86 行）与 **next/03 §8.6 第 4 条**（第 568 行）：
     - K3 §4 KB（访问计数）消除条件写的是：“**区间内不运行用户代码（next/03 §8.6 第 4 条现行条件；白盒按实例化后的具体类型判定）**”；
     - 而 next/03 §8.6 第 4 条明文写着：“**`clear()` 按 core/02 §3.2 完整性公理先收缩边界、再析构元素，算白盒**”！
     - 同时 K3 §4 第 92 行自己承认：“**白盒的 `clear()` 不运行用户代码，却会释放元素中的 `gc` 引用**”！
  2. 现在看：如果 `clear()`（以及 `Vec.pop()`、`SlotBuf.take()`、`Option.take()` 等标准库白盒修改原语）“**算白盒、不运行用户代码**”，那么：
     - **对 KB（内容稳定）**：在借用 `O`（如 `g1.items`）的区间内，如果只调用了白盒原语（或某个只调白盒原语的内联逻辑，如 `g2.items.clear()`），按“区间内不运行用户代码”，**KB 被静态消除（不登记访问、也不检查冲突）**，而白盒 `g2.items.clear()` 直接释放了 `g1.items` 的缓冲区！
     - 更直接地：为什么 `clear()` 能在没有登记 KB 的情况下被调用？因为如果一个函数 `fn wipe(g: gc Holder) { g.items.clear() }` 内部只调用了白盒 `clear()`，若编译器在过程间判断“不运行用户代码”时把 `wipe` 也算作无用户代码，或者在单条语句 `copy_slice(mut g1.items, g2.items)`（标准库白盒方法，内部先对 `self` 扩容/清空再从 `src` 拷贝，当 `g1 == g2` 时自别名！）中免除了 KB，就会当场 UAF！
- **适用公理与条文**：A9（共享边见证）、K3 §4（KA / KB 消除条件）、next/03 §8.6 第 4 条。
- **结论**：**`B-X5/G-6` 🟠（KB 静态消除条件表述缺口）**。K3 §4 已经意识到 KA 不能仅凭“不运行用户代码”消除（因为白盒原语也会释放强引用），但 **KB（访问互斥）的消除条件仍写着“区间内不运行用户代码”，却忘了白盒修改原语（`clear()`、`pop()`、`push()` 扩容、`take()`）本身虽然不运行用户代码，却是破坏 `O` 内容的写入操作**！
  **修复**：将 KA 与 KB 的无代码消除条件统一收紧为：“**借用区间内既不运行任何用户代码，也不执行任何可能经别名修改 `gc` 对象或释放引用的白盒写操作（即区间内仅含纯只读白盒读取）**”。

---

### S19（A10 见证持有 × K4 `TreeOnly`：尝试经二级擦除将 `borrow T` 装入 `@tls static`）

```jenny fragment
trait Task { fn run(mut self) -> void }
struct Sneaky { g: borrow Session }
impl Task for Sneaky { fn run(mut self) -> void {} }

@tls static var SLOT: (heap dyn Task)? = null

fn try_escape(h: handle Session) -> void ! HandleError {
    val g: borrow Session = h.get()?
    val d: heap dyn Task = new heap Sneaky { g: own g }   // 擦除点检查 TreeOnly(Sneaky) == true → E0335！
    SLOT = own d
}
```

- **逐语句状态**：
  1. `TreeOnly(borrow Session) == true` $\Rightarrow$ `TreeOnly(Sneaky) == true`；
  2. 在 `new heap Sneaky { ... }` 擦除为 `heap dyn Task` 的构造点，K4 §4.2 触发 R 策略检查，报 `E0335`。
- **适用公理与条文**：A10、A12、K4 §3.2、§4.2。
- **结论**：✅ 成立。R 策略在擦除入口截断。

---

### S20（A10 见证持有 × K4 §3.2 `MayContainStrongGc(Fiber) = false`：含冷 `Fiber` 的结构体定义用户 `drop` 钩子突破 `E0213`！）

```jenny fragment
async fn hold_gc(own node: gc Node) -> void {
    io.tick().await
}

struct FiberWrapper {
    fut: Fiber<void>,
}
// 按 K4 §3.2 与 §4.3：MayContainStrongGc(Fiber<void>) 被定义为“假”！
// 因此 MayContainStrongGc(FiberWrapper) == false，不触发 E0213，允许定义用户 drop 钩子！
impl FiberWrapper {
    pub fn drop(own self) -> void {
        // 用户自定义析构钩子！
    }
}
```

- **逐语句状态**：
  1. 看 **K4 §3.2 第 3 行与 §4.3**（[`k4_opaque_carrier_draft.md`](../../../../memory/draft/k4_opaque_carrier_draft.md) 第 80、135–143 行）：
     - K4 规定：`MayContainStrongGc(冷 Fiber)` **在类型层取假（`false`）**！理由是“冷帧作为根自己负责其内容的可达性，持有它的容器不必为它生成 `trace_fn`”；
  2. 再看 **next/03 §11 第 1–2 条**（[`03_gc_and_managed_heap.md`](../../../../archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 第 625–626 行）：
     - “**同一谓词 `MayContainStrongGc(T)` 决定是否生成 `trace_fn` / `detach_fn`、是否登记复合根、是否适用第 2 条（钩子禁令 `E0213`）**”！
  3. **跨卷冲突浮现**：
     - K4 为了让 `Vec<Fiber>` 不生成 `trace_fn`，把 `MayContainStrongGc(Fiber)` 设为 `false`；
     - 但 `MayContainStrongGc` 同时承担着 **`E0213`（禁止含 `gc` 的类型定义用户 `drop` 钩子）** 的职责（AGENTS.md / MEMORY.md §4 教训：“删除或替换机制前先清点它承担的全部职责”！）；
     -  മാത്രമല്ല，如果 `Vec<Fiber>` 是某个包含 `gc` 字段的局部结构体 `struct LocalState { g: gc Node, futs: Vec<Fiber<void>> }` 的一部分，或者 `FiberWrapper` 定义了用户 `drop` 钩子，甚至更直接地：**冷帧在创建时把自己的影子槽与复合根挂在域的根链表上（`next/03 §3.3` 第 5 条），当冷 `Fiber` 被放入 `Vec<Fiber<void>>` 并随 `Vec.push` 扩容 `realloc` 时，会发生什么？！**
  4. **停下来看 `Vec<Fiber<void>>` 扩容 `realloc` 时的根链表悬垂（🔴 UAF）**！
     - 看 `next/02 §1.2` 第 3 条：“子任务状态槽一律以指针形式存放（子帧独立分配）”；
     - 等等：冷 `Fiber<T ! E>` 的物理表示是**指向独立分配的 `<Fn>_Frame` 的 8B 指针（owning 句柄）**，还是内联的帧结构体？
     - 核查 `next/02 §1.1` 第 2 条与 `§1.3`：“调用 `async fn` 得到冷的 `Fiber<T ! E>` 值（owning 句柄，`UniqueMove`）；`<Fn>_Frame` 对外只暴露 opaque 句柄”、“帧在队列槽位间按值搬移（影子帧方案允许帧搬移、只重新注册帧地址）”。
     - 若冷 `Fiber` 是指向堆上帧的句柄，`Vec<Fiber>` 扩容只搬句柄；但若帧在调度器队列槽位间按值 `memcpy` 搬移，搬移方必须调用重注册协议（`next/03 §3.3`）。而 `FiberWrapper` 允许定义用户 `drop` 钩子则意味着析构期间在持有未释放 `gc Node` 强根的状态下运行用户代码！
- **适用公理与条文**：A10、A11、A12、next/03 §11 第 1–2 条（`E0213`）、K4 §3.2、§4.3。
- **结论**：**`B-X5/D-1` 🟠（谓词职责混用缺口）**。`MayContainStrongGc` 在 next/03 §11 中被声明为“同一谓词决定 `trace_fn`、复合根登记与 `E0213` 用户钩子禁令”；K4 §3.2 将冷 `Fiber` 的 `MayContainStrongGc` 设为“假”以免除容器 `trace_fn`，却连带豁免了 `E0213` 钩子禁令。应将“是否需要外部容器追踪（`NeedsExternalTrace`）”与“是否可能持有 `gc` 引用从而禁用户 `drop` 钩子（`MayContainStrongGc` / `E0213`）”区分开，或直接规定满足 `TreeOnly` 的类型同样禁止定义用户 `drop` 钩子。

---

### S21（A11 两段死亡与失效检出 × Arena 延迟释放下读者退出时释放块）

```jenny fragment
fn delayed_free() -> usize ! ArenaError {
    var a: BumpArena = BumpArena.new(4096)
    val n: arena Node = new arena(mut a) Node { id: 99 }
    val b = n.get()?        // 读者计数 := 1
    // 同函数内 drop a 由 E0202 静态拦截；若经句柄析构钩子间接销毁 a：
    return b.id
}
```

- **逐语句状态**：
  1. `b = n.get()?` 获取 KR 读者计数（`borrow = 1`）；
  2. 若期间 `a` 被间接销毁（如某局部析构钩子经 handle 销毁持有 `a` 的宿主）：`gen++`（逻辑死亡），因 `borrow == 1 > 0` 表项置“待释放”，块内存保留；
  3. `b` 离开作用域析构：KR 递减至 0，检测“待释放”标志并物理释放块。
- **适用公理与条文**：A9、A10、A11（两段死亡：回收不早于最后一个见证释放）、next/04 §2、§4.2。
- **结论**：✅ 成立。

---

### S22（A11 两段死亡与失效检出 × Handle 表项跨类型复用与 `type_id` 校验）

```jenny fragment
fn handle_reuse() -> void ! HandleError {
    val h1: handle User = new handle User { id: 1 }
    val h1_copy: handle User = h1
    h1.invalidate()?                              // gen++，对象即时回收，表项进 freelist
    val h2: handle Order = new handle Order { total: 100 } // 复用同一 idx，type_id := Order
    val _ = h1_copy.get()?                        // gen 与 type_id 均失配 → HandleError.Invalid，h1_copy 规范化为 null
}
```

- **逐语句状态**：
  1. `h1.invalidate()?` 校验 `borrow == 0` 后递增 `gen`、析构 `User` 并回收表项；
  2. `h2` 复用该表项，写入 `type_id = Order`；
  3. `h1_copy.get()` 先校验 `gen` 与 `type_id`，失配返回 `HandleError.Invalid`，并将 `h1_copy` 槽位规范化为 `idx = u32::MAX`。
- **适用公理与条文**：A11、next/05 §1.2、§2.2、§2.3。
- **结论**：✅ 成立。

---

### S23（A11 两段死亡 × `gc` 立即析构路径上弱引用升级）

```jenny fragment
fn weak_no_resurrect() -> void {
    var strong: gc Node = new gc Node { id: 1 }
    val w: gc(weak) Node = strong.weak()
    drop strong                     // rc 归零，进入析构队列前先置 DEAD 并失效弱表项
    val up: gc? Node = w.upgrade()  // 必得 null
}
```

- **逐语句状态**：
  1. `drop strong` 使 `rc` 归零，立即置对象头 `DEAD` 并递增弱表项 `gen`；
  2. `w.upgrade()` 校验失败返回 `null`，不可能复活 `DEAD` 对象。
- **适用公理与条文**：A11、next/03 §4.2、§4.3、§5。
- **结论**：✅ 成立。

---

## 3. 边界层与跨公理交界对抗推演（A12–A14 及计划 §4.2 六大方向）

### S24（A12 边界守恒 × A3 借用状态 × `next/02 §4`：`FiberScope.spawn_local` 闭包种类与 `.await` 门禁 `E0701` 自相矛盾）

```jenny fragment
async fn child_work(p: heap Packet) -> void ! AnyError {
    io.tick().await
}

async fn scope_conflict(pkts: Vec<heap Packet>) -> void ! AnyError {
    fiber.scope(fn[pkts](mut s: FiberScope) -> void ! AnyError {
        for p in pkts {
            // 想要在结构化并发子任务中调用 async fn child_work(p).await：
            s.spawn_local(fn[p]() -> void ! AnyError {
                child_work(p).await?   // ❌ 冲突：next/02 §4 规定 spawn_local 形参为同步闭包 fn() -> void ! AnyError，
                                       // 而 next/02 §1.1 规定非 async 函数/闭包内使用 .await 报 E0701！
            })
        }
    }).await?
}
```

- **逐语句状态**：
  1. 查看 `next/02 §4`（第 216 行）：`FiberScope.spawn_local(mut self, f: fn() -> void ! AnyError) -> void`，其形参类型 `f` 是普通**非 `async`** 栈闭包类型 `fn() -> void ! AnyError`；
  2. 查看 `next/02 §1.1` 第 3 条（第 40 行）与脚注：“`.await` 只能出现在 `async fn` 体内；在同步函数中对 `Fiber` 值使用 `.await` 为编译错误（`E0701_AWAIT_OUTSIDE_ASYNC`）……函数种类 `async` 是类型的组成部分，**闭包默认为非 async 种类**”；且 `next/00` EBNF 中没有 `async fn[...]` 闭包产生式；
  3. 同时，`next/02 §2.2`（第 111 行）规定 Continuation 步进期内禁止调用 `block_on`（`E0703` / `TaskError.ReentrantBlockOn`）；
  4. **矛盾后果**：
     - 如果 `spawn_local` 的子任务闭包 `f` 是非 `async` 种类，它体内既不能写 `.await`（报 `E0701`），也不能调 `block_on`（报 `ReentrantBlockOn`），那么 **`FiberScope.spawn_local` 派生的子任务永远无法执行任何异步挂起操作**！
     - 但 `next/02 §1.4 (a′)`（等待挂起中的 `fiber.scope` 子任务取消）与 `K2 §5.1`（第 108 行 `s.spawn_local(fn[own fut]() -> void ! AnyError { fut.await? })`）却又全都依赖 `spawn_local` 子任务闭包内部可以写 `.await`！
- **适用公理与条文**：A12（异步边界）、A13（取消出口 (a′)）、next/02 §1.1（`E0701`）、§1.4 (a′)、§4（`FiberScope.spawn_local` 签名）、K2 §5.1。
- **结论**：**`B-X5/K-2` 🟠（兼 `B-X5/D-2` 🟠 —— 跨节条文直接冲突）**。`next/02 §1.1` 的 `E0701`（非 `async` 闭包禁 `.await`）与 `next/02 §4` / `K2 §5.1`（在 `spawn_local` 的 `fn() -> void ! AnyError` 闭包内使用 `.await`）直接矛盾。
  **修复（二选一）**：
  - **方案 A**：在 `next/02 §4` 与 `§1.1` 明文规定 `FiberScope.spawn_local`（或新增重载/直接收冷 `Fiber`）的子任务闭包体属于异步上下文（允许 `.await`，编译为子任务协程帧）；
  - **方案 B**：让 `FiberScope.spawn_local` 直接接收冷 `Fiber<void ! AnyError>`（受控放宽：当 `Fiber` 直接作为 `s.spawn_local(child_work(p))` 的实参时，像闭包字面量一样允许借用 `fiber.scope` 之外的父帧变量直至汇合点）！方案 B 甚至无需写外层包装闭包 `fn[p]() { ... }`，Token 更省且消除闭包种类冲突！

---

### S25（A12 边界守恒 × K1 路径规则：经泛型方法或包装函数将 `gc` 对象内部 `Vec` 转为切片返回）

```jenny fragment
fn slice_of(v: Vec<i64>) -> []i64 {
    return v.as_slice()
}
fn test_gc_call(g: gc Holder) -> void {
    val s: []i64 = slice_of(g.items)   // Σ 含 Place(v) → ret，实参 g.items 穿过 gc → 调用点报 E0215！
}
```

- **逐语句状态**：
  1. `slice_of` 的 `FlowImpl` 为 `{Place(v) → ret}`；
  2. 调用点 `slice_of(g.items)`：实参 `g.items` 的路径穿过共享边 `gc`；
  3. 按 A4 与 K1 第 2 版 §6.1：因 `Σ` 含 `Place(v) → ret`，调用点报 `E0215`；而 `g.items.len()` 的 `FlowImpl = ∅`，不报错。
- **适用公理与条文**：A4、A9、A12、K1 §2.3、§6.1（`M-K1-01`）。
- **结论**：✅ 成立。

---

### S26（A12 边界守恒 × K1 D6-a′：只读借用的品牌宿主 `Document` 形参无法返回内部节点切片）

```jenny fragment
pub struct Document {
    arena: BumpArena<'a>,
    root: arena('a) AstNode,
}
pub fn root_title(doc: Document) -> str {
    return doc.root.title.get()?       // 按 K1 §2.3 与 §8：arena 直接访问/get() 来源一律是局部令牌 → 报 E0328！
}
```

- **逐语句状态**：
  1. `doc: Document` 是同步函数的只读借用形参（落点为调用方位置），且 `doc.arena` 是写一次非空拥有字段（与 `doc` 同寿）；
  2. 但在 K1 第 2 版 §2.3 与 §8 中，为保持规则极简，任何从 arena 派生的视图来源一律定为局部令牌，禁止流出函数（报 `E0328`），调用方须改为返回 `arena str` 或 `String`。
- **适用公理与条文**：A4、A12、K1 §2.3、§8（D6-a′）。
- **结论**：**`B-X5/P-3`（过度限制，K1 §8 已明文记录取舍）**。返回 `arena str` 在调用点再 `.get()?` 即可替代，作为 `M-K1-09` 的已知 A 代价。

---

### S27（A12 边界守恒 × K1 两档去向：被调函数不能把只读 `String` 形参的切片写入 `mut` 形参）

```jenny fragment
struct Holder { s: str }
fn assign_str(mut h: Holder, s: String) -> void {
    h.s = s.as_str()   // Place(s) → mut 去向 h：按 K1 §3.2 两档去向为 ❌，报 E0203！
}
```

- **逐语句状态**：
  1. `s.as_str()` 产生 `Place(s)`；
  2. 按 K1 §3.2，`Legal(mut)` 只含 `In` 与 `Static`，不含 `Place`，故报 `E0203`；须将形参 `s` 声明为 `s: str`，在调用点写 `assign_str(mut h, s.as_str())`。
- **适用公理与条文**：A4、A12、K1 §3.2（`M-K1-03`）。
- **结论**：**`B-X5/P-4`（过度限制，已接受代价）**。换取 `FlowContract` 不污染泛型/动态分派中的 `mut` 形参。

---

### S28（A12 边界守恒 × K4 `DomainBound` 封闭：不含域绑定内容的具名类型擦除为 `heap dyn` 放入 `ThreadLocal`）

```jenny fragment
trait Logger { fn log(self, msg: str) -> void }
struct ConsoleLogger { prefix: String }
impl Logger for ConsoleLogger { fn log(self, msg: str) -> void {} }

fn make_logger() -> heap dyn Logger {
    return new heap ConsoleLogger { prefix: String.from_str("INFO") }
}
// ThreadLocal<heap dyn Logger>：离开构造点后 DomainBound(heap dyn Logger) 保守为真 → E0713！
```

- **逐语句状态**：
  1. `ConsoleLogger` 只含 `String`（`¬DomainBound`）；
  2. 但擦除为 `heap dyn Logger` 后，类型层 `DomainBound(heap dyn Logger)` 按 K4 §3.2 D 策略保守为真，声明 `ThreadLocal<heap dyn Logger>` 报 `E0713`。
- **适用公理与条文**：A12、A14、K4 §3.2、§6 F1（`M-K4-04`）。
- **结论**：**`B-X5/P-5`（过度限制，已接受代价）**。`ThreadLocal` 推荐改用 `FiberLocal` 或具体类型。

---

### S29（A13 出口 × 同步错误出口的 `mut` 视图流吸收）

```jenny fragment
struct Holder { s: str }
fn set_and_fail(mut h: Holder, v: str) -> void ! IoError {
    h.s = v
    raise IoError.Disconnected
}

fn caller() -> void {
    var h = Holder { s: "init" }
    {
        val local_s: String = String.from_str("temp")
        set_and_fail(mut h, local_s.as_str()) catch err {
            // 错误出口已被 catch 恢复执行！
        }
    } // local_s 在此析构，而 h 在外层仍存活 → 因错误出口同样吸收 In(v) → h，Origin(h) ∋ local_s，此处报 E0202/E0203！
    print(h.s)
}
```

- **逐语句状态**：
  1. `set_and_fail` 的 `FlowImpl` 汇总正常与错误出口，含 `In(v) → h`；
  2. 按 K1 第 2 版 §6.3，`catch` 恢复路径同样吸收 `Origin(h) ∪= {local_s}`；
  3. 内层块出口析构 `local_s` 时命中 `FrozenByView(h)`，编译期拒绝。
- **适用公理与条文**：A4、A5、A6、A13、K1 §6.3（`M-K1-07`）。
- **结论**：✅ 成立。

---

### S30（A13 出口 × 域结束协议：第 2.3 步后析构的 `@tls` 钩子访问先析构的 `@tls`）

```jenny fragment
@tls static var A: heap Resource = new heap Resource { id: 1 }
@tls static var B: Watcher = Watcher { id: 2 }
// B 后于 A 初始化，故第 2.3 步先析构 B、后析构 A；若 A 的钩子反过来访问已析构的 B：
```

- **逐语句状态**：
  1. 域结束第 2.3 步按初始化逆序析构 `@tls static`；
  2. 析构 `B` 之前先将 `B` 标记为“已析构（封闭）”；
  3. 随后析构 `A` 时，若 `A` 的钩子访问 `B`，立即触发致命级故障 `DOMAIN_SEALED_ACCESS`，不会读到已析构内存，也不会重新懒初始化 `B`。
- **适用公理与条文**：A2、A11、A13、next/03 §12 第 2.3 步。
- **结论**：✅ 成立。

---

### S31（A14 域隔离 × 存储域 D1 不变式：`WorkStealing` 任务中使用 `BumpArena` 与 `rcheck` 尝试跨 `.await`）

```jenny fragment
async fn ws_task() -> i64 {
    var a: BumpArena = BumpArena.new(1024)
    val n: arena Node = new arena(mut a) Node { id: 1 }
    io.tick().await          // a 与 n 跨 .await 存活 → 打包进 <ws_task>_Frame
    return 0
}
// pool.spawn_parallel(own ws_task())：因 BumpArena 与 arena Node 均为 ¬Send，Send(<ws_task>_Frame) 为假 → E0704！
```

- **逐语句状态**：
  1. `a: BumpArena` 与 `n: arena Node` 跨越 `io.tick().await`，按 next/02 §1.2 第 2 条打包进帧 `<ws_task>_Frame`；
  2. 按 next/02 §5.1 第 3 行与第 10 行：`BumpArena` 与 `arena Node` 均为 `¬Send`，故 `¬Send(<ws_task>_Frame)`；
  3. 传给 `WorkPool.spawn_parallel` 时在投递入口静态报 `E0704`；若 `a`、`n` 与 `rcheck` 的 `borrow T` 在 `.await` 之前已结束作用域，则不入帧，其全部操作严格落在单次 `step` 的同一个 worker 线程表上。
- **适用公理与条文**：A12、A14、存储域梳理 D1 第 2 版不变式（`M-S03`）、next/02 §2.3、§5.1。
- **结论**：✅ 成立。

---

### S32（A14 域隔离 × A9 见证载体：`FiberScope.spawn_parallel` 多 worker 同时对共享只读对象执行 `rcheck`）

```jenny fragment
async fn parallel_rcheck(shared_vec: Vec<Session>) -> void ! AnyError {
    fiber.scope(fn[shared_vec](mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn[shared_vec]() -> void ! AnyError {
            rcheck(shared_vec) {
                val g: borrow Session = shared_vec[0]
                print(g.user_id)
            }
        })?
        s.spawn_parallel(fn[shared_vec]() -> void ! AnyError {
            rcheck(shared_vec) {
                val g: borrow Session = shared_vec[0]
                print(g.user_id)
            }
        })?
    }).await?
}
```

- **逐语句状态**：
  1. `shared_vec` 被 `spawn_parallel` 只读借用捕获（要求 `Sync(Vec<Session>)`，父帧固定且阻塞等待全部子任务汇合）；
  2. 两个 `WorkStealing` worker 同时对 `shared_vec` 执行 `rcheck`：按 next/05 §7，WorkStealing worker 固定采用 **(a) 每 worker 独立的运行期借用侧表**（不用 (b) 对象头非原子计数字），各 worker 在各自侧表增减读计数，无跨线程数据竞争；
  3. 同时父帧中 `shared_vec` 处于只读借用锁定态，直到 `fiber.scope(...).await` 汇合后才解冻。
- **适用公理与条文**：A3、A9、A14、next/02 §4 规则 5、next/05 §7。
- **结论**：✅ 成立。

---

### S33（A14 域隔离 × `StrandSerial` 上下文中 `ThreadLocal<T>` 与 `@tls static` 的分野）

```jenny fragment
@tls static var DOMAIN_CNT: gc Counter = new gc Counter { n: 0 }
static TLS_OS: ThreadLocal<i64> = ThreadLocal.new(0)

async fn strand_step() -> i64 {
    val p = TLS_OS.borrow()   // OS 线程局部借用
    io.tick().await           // StrandSerial 可在 .await 前后迁移 OS 线程 → TLS_OS 借用跨 .await 报 E0706！
    return p + DOMAIN_CNT.n   // DOMAIN_CNT 是堆域局部，随 Strand 一起迁移，合法！
}
```

- **逐语句状态**：
  1. `TLS_OS` 绑定物理 OS 线程，`StrandSerial` 在 `.await` 恢复时可能换到另一 OS 线程，故 `TLS_OS` 借用跨 `.await` 报 `E0706`；
  2. `@tls static` 绑定 `JnGcHeapDomain` 执行域，随 `StrandSerial` 一起迁移且串行执行（`active_running <= 1`），访问安全。
- **适用公理与条文**：A7、A14、next/02 §2.1、§7.2。
- **结论**：✅ 成立。

---

### S34（A14 域隔离 × `String` 跨线程只读共享与 `hash_cache` 并发访问）

```jenny fragment
async fn concurrent_hash(s: String) -> void ! AnyError {
    fiber.scope(fn[s](mut scope: FiberScope) -> void ! AnyError {
        scope.spawn_parallel(fn[s]() -> void ! AnyError { val _ = s.hash() })?
        scope.spawn_parallel(fn[s]() -> void ! AnyError { val _ = s.hash() })?
    }).await?
}
```

- **逐语句状态**：
  1. `String` 满足 `Send ∧ Sync`（next/02 §5.1 第 1 行）；
  2. 多个线程同时调用 `s.hash()`：core/01 §3.2 已规定 `0b01` 态 `rc` 原子增减且 `hash_cache` 采用原子 `Relaxed` 读写（或初始化计算），无数据竞争。
- **适用公理与条文**：A14、core/01 §3.2、next/02 §5.1。
- **结论**：✅ 成立。

---

## 4. 本包发现汇总

### 4.1 `G` 类（公理缺口）与 `K` 类（公理冲突）

| 编号 | 类别 | 级别 | 涉及公理 | 场景 | 摘要与修复方向 |
| :--- | :-: | :-: | :--- | :-: | :--- |
| **`B-X5/K-1`**<br>（兼 `B-X5/G-1`） | `K` / `G` | **🔴** | A1、A2、A10 vs **A13** | S04 | **异步 `mut` 形参在故障拆除/展开中“不写回”导致调用方二次释放旧值 + 泄漏新值**：`next/02 §1.3` 规定被调帧不析构 `mut` 形参、由调用方析构；当被调帧覆写 `mut` 形参（释放旧盒 `0x1000`、换为 `0x2000`）后遇故障拆除，A13 与 `next/02 §11.3` 第 2 步规定“故障拆除不写回”，随后调用方帧执行取消 (b) LIFO 析构时对原槽残留的 `0x1000` 二次释放（Double-Free），且 `0x2000` 永不析构。<br>**修复**：删去 A13、`K2-I3`、`K0 v2 §5.3`、`next/02 §11.3` 中“故障拆除不写回”的例外——凡已启动帧（`__state > 0`）在任何调用方仍会运行 (b) 局部析构的出口（含故障展开、故障拆除、域结束）上，均须执行 (b′) `mut` 写回。 |
| **`B-X5/G-2`** | `G` | **🔴** | A2、A3、A6、A13 | S05 | **同块内先声明 `slot: Fiber?`、后声明 `p: heap Node` 并赋 `slot = touch(mut p)` 时，块出口 LIFO 先析构 `p`、后丢弃冷帧向已死槽 `p` 写回**：`core/03 §3.2` 同块出口豁免假设视图析构不触碰源，但冷帧丢弃 (b′) 会写回源。<br>**修复**：① 冷帧（`__state == 0`）从未执行，调用方槽位原值未变，冷帧丢弃**不执行 (b′) 写回**；② 对任何析构会访问源的值（如若允许钩子的视图），要求源声明先于持有者（`p ≺_decl slot`）或禁止用户钩子（K1 Q6 选 a）。 |
| **`B-X5/G-3`** | `G` | **🔴** | A4、A5、A6、A12 | S07 | **Arena 对象含非静态视图字段（`core/00 §4.1`、`next/04 §6.2` 现行允许）击穿 A4/A5/A6**：`BumpArena` 与 `arena T` 均非视图（`¬IsView`），存入 `s.as_str()` 后 `s` 不被冻结（`drop s` 后经 `n.get()?.span` 读到悬垂指针），且 `BumpArena` 可 `own` 移出函数活过 `s`。<br>**修复**：`ArenaStorable` 增加 `¬IsView(T)` 约束（Arena 内文本用 `arena str` 或 `literal`），`core/00 §4.1`“Arena 对象字段 × 视图”改为 `❌ E0327 / E0203`。 |
| **`B-X5/G-4`** | `G` | **🔴** | **A7**（落地 `E0712`） | S12 | **现行 `E0712` 字面枚举漏掉 (1) `async fn` 按值入帧的形参（`String`、`mut` 形参、平凡副本）与 (2) `≤ 16B` 但含 `[N]T` / `String` 的复合局部（如 `struct SmallBuf { len: u8, bytes: [7]u8 }`）**：帧在 `.await` 按值搬移后视图全部悬垂。<br>**修复**：按 A7 重写 `E0712`——未固定异步帧中，任何跨 `.await` 视图若其来源含本帧局部或帧内形参 `Place(p)`，且派生路径未经过堆间接所有权边（`heap T` / `Vec` / `SlotBuf`）（或经过了 `String` 内容边），一律报 `E0712`。 |
| **`B-X5/G-5`** | `G` | **🔴→🟠**（属 vNext `rcheck`） | A9、A10、A12 | S16 | **对栈值容器 `v: Vec<Session>` 或栈形参执行 `rcheck(v)` 并让 `borrow Session` 逃逸出函数时，击穿 `next/05 §7`“栈绑定用函数内无跨模块可见性的编译期槽位”，且 `v.clear()` 不查计数致 UAF / 栈损坏**。（由于涉及编译期可构造 UAF，定级 **🔴**，归入 `G` 类第 4 项 🔴）。<br>**修复**：建议限制 `rcheck` 产出的 guard 不得逃逸出 `rcheck` 围栏块（逃逸动态借用只用 `handle T`）；若保留逃逸，栈/形参根与 `Vec` 必须改用域级侧表且容器结构修改须查侧表。 |
| **`B-X5/G-6`** | `G` | **🟠** | A9（K3 §4 KB 消除） | S18 | **K3 §4 KB（访问互斥）静态消除条件仅写“区间内不运行用户代码”，遗漏了不运行用户代码但会破坏内容的标准库白盒写原语（如 `Vec.clear()`、`pop()`、`take()`）**。<br>**修复**：KB 消除条件补上“且不执行任何可能修改目标 `gc` 对象或容器缓冲区的白盒写原语”。 |
| **`B-X5/K-2`**<br>（兼 `B-X5/D-2`） | `K` / `D` | **🟠** | A12、A13 | S24 | **`next/02 §4` 中 `FiberScope.spawn_local` 形参为非 `async` 闭包 `fn() -> void ! AnyError`，与 `next/02 §1.1` 的 `E0701`（非 `async` 内禁 `.await`）及 `K2 §5.1` / `§1.4 (a′)` 冲突**。<br>**修复**：明文规定 `spawn_local` 子任务闭包体允许 `.await`（或允许直接传入冷 `Fiber`）。 |

*(注：统计上 `B-X5/G-1` 与 `B-X5/K-1` 同源（S04），若分开计则 `G` 类为 `G-2` 🔴、`G-3` 🔴、`G-4` 🔴、`G-5` 🔴、`G-6` 🟠，外加下表 X1 中的 U3 缺口；本表编号保持清晰对应。)*

### 4.2 `P` 类（过度限制，不计缺陷）与 `D` 类（规范条文缺陷）

| 编号 | 类别 | 级别 | 场景 | 摘要 |
| :--- | :-: | :-: | :-: | :--- |
| `B-X5/P-1` | `P` | — | S11 | 多源选择函数经 `dyn` / `fn` 调用时用 `FlowContract` 保守并集（已知，待实测） |
| `B-X5/P-2` | `P` | — | S13 | 堆态长 `String` 局部的视图跨 `.await` 被 `E0712` 静态一刀切拒绝（已知） |
| `B-X5/P-3` | `P` | — | S26 | 只读借用的品牌宿主 `Document` 形参不能直接返回内部 `str` 视图（D6-a′ 已知代价） |
| `B-X5/P-4` | `P` | — | S27 | 非视图形参（`s: String`）不能在被调方派生视图写入 `mut` 形参，须调用点取 `s.as_str()`（`M-K1-03` 已知代价） |
| `B-X5/P-5` | `P` | — | S28 | 不含域绑定内容的 `heap dyn` 离开构造点后 `DomainBound` 保守为真，不可入 `ThreadLocal`（`M-K4-04` 已知代价） |
| `B-X5/D-1` | `D` | **🟠** | S20 | K4 §3.2 将冷 `Fiber` 的 `MayContainStrongGc` 定为假，连带绕过 next/03 §11 的 `E0213` 用户 `drop` 钩子禁令 |
| `B-X5/D-2` | `D` | **🟡** | S24 | 见 `B-X5/K-2`：`next/02 §4` 与 `§1.1` 关于子任务闭包 `.await` 的条文衔接缺口 |
