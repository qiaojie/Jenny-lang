# 公理体系第 1 轮推演 · B-X7：K6 / K7 公理前提探查（U6、U7）

> **推演线**：B（对抗与跨卷视角）
> **阶段**：R1（按公理盲推）
> **基线提交**：`ee008a0`
> **依据**：[公理体系第 1 轮计划](../../../../../plan/archive/axiom_round1_dry_run_plan.md) §4 X7；[K0 第 3 版](../../../../memory/draft/k0_axiom_system_draft.md) §3 A2/A3/A5/A9/A10/A11/A13、§6 U6/U7；[K0 第 2 版](../../../../memory/draft/k0_lifetime_model_draft.md) §5.4 P9/P10；[K3 论证稿](../../../../memory/draft/k3_runtime_witness_draft.md) §7.1（`K3-T1`）。
> **纪律**：按计划 §4 X7，本包**只探查并登记公理体系（A2、A3、A5、A9、A10、A11、A13）要求 K6 与 K7 提供哪些前提与不变式**，不起草 K6 / K7 的具体语法或实现方案。
> **场景总数**：**10 个场景**（U6 / K6: 5 个；U7 / K7: 5 个；满足各 ≥ 5 个场景的下限）。
> **本包发现统计**：
> - `G`（公理前提缺口）：**2 项**（**2 🟠**：`B-X7/G-1` 🟠、`B-X7/G-2` 🟠，分别为 K6 与 K7 必须向公理层交付的接口前提）
> **独立性声明**：本阶段严格遵守计划 §3 禁读规则，未读取 29 号、31 号报告、`reverify/`、`independent/`、其他线 `axiom_r1/` 目录及 `docs/log/`。

---

## 1. U6 探查：公理 A2、A3、A5、A9 对 K6（可写位置与求值次序）的前提要求

### U6-S1（嵌套 `new arena(mut a)` 初始化式中的借用进入时点）

```jenny fragment
struct Tree {
    left: arena Tree,
    val: i64,
}
fn nested_arena_alloc(mut a: BumpArena) -> arena Tree {
    return new arena(mut a) Tree {
        left: new arena(mut a) Tree { left: null, val: 1 },
        val: 2,
    }
}
```

- **逐语句状态**：
  1. 外层 `new arena(mut a) Tree { ... }` 的初始化式包含内层 `new arena(mut a) Tree { ... }`；
  2. 按 core/02 §3.2 构造事务第 3 条（A2 完整性）：“先按书写顺序把各初始化式求值到临时，全部成功后才分配壳”；
  3. 若外层 `mut a` 在初始化式求值**之前**即进入 `MutBorrowed`（或只读预订），则内层 `new arena(mut a)` 的 `mut a` 命中已预订/已借用的 `a`，误报 `E0106`；
  4. 反之，若外层 `mut a` 在全部初始化式求值完毕后、分配步骤开始时才进入 `MutBorrowed`（因为 bump 分配只推进游标、不移动已分配对象，A7 地址稳定成立），则内外层顺序分配互不干扰。
- **适用公理与条文**：A2（构造事务）、A3（借用进入时点）、A7（地址稳定）、core/02 §2.1、§3.2。
- **结论**：**公理前提 U6-P1**——A2 与 A3 要求 K6 明确区分“普通函数调用的 `mut` 实参（求值即预订）”与“`new arena(mut a)` 构造事务的分配器操作数（在初始化式全部求值完成后才进入 `a` 的 `MutBorrowed` 分配步骤）”。

---

### U6-S2（临时可写借用位置 `a.get_mut()?.succ = rhs` 的求值次序與 KR 见证区间）

```jenny fragment
struct Block {
    succ: arena Block,
    id: i64,
}
fn link_blocks(a: arena(mut) Block, b: arena(mut) Block) -> void ! ArenaError {
    a.get_mut()?.succ = compute_next(b)?
}
```

- **逐语句状态**：
  1. 按 core/02 §3.1 第 7 条（覆写三步）：“① 先求值右值 `rhs`，再定位左值”；
  2. 但左值若包含可失败的后缀调用 `a.get_mut()?`，会产生两项公理约束：
     - **约束 1（A9 / A10 见证区间）**：从 `a.get_mut()?` 校验成功并获取 KR 读者计数起，直到 `.succ = __tmp` 写入完成为止，KR 隐式守卫必须存活（若右值 `compute_next(b)?` 在 `a.get_mut()?` 之后求值，且 `compute_next` 内部销毁了 `a` 所属的 `BumpArena`，KR 守卫必须保住块不被释放；若先求值右值 `compute_next(b)?`、再求值 `a.get_mut()?`，则从 `get_mut()?` 到写入之间不跨越任何调用，KR 可按 K3 §4 静态消除！）；
     - **约束 2（语法与可写位置定义）**：现行 `next/00` 附录 A 的 `LValue` 产生式只允许 `("self" | Ident), { "." Ident | "[" Expr "]" }`，不接受后缀调用 `a.get_mut()?.succ`。
- **适用公理与条文**：A2、A3、A9、A10、core/02 §2.1、§3.1 第 7 条、next/04 §4.2。
- **结论**：**公理前提 U6-P2**——A3 与 A9 要求 K6 给出：(1) 可写位置（`PlaceExpr`）的合法形态集合；(2) 赋值语句中**右值求值**与**左值前缀求值（含 `get_mut()?` 守卫获取）**的严格先后次序（若坚持“先算右值、再定位左值”，则 `get_mut()?` 到写入之间恒无用户代码，KR 计数恒可静态消除；若“先算左值前缀、再算右值”，则左值前缀产生的隐式/显式守卫必须覆盖整个右值求值区间并在右值 `?` 提前退出时按 LIFO 释放）。

---

### U6-S3（下标位置 `v[i]` 作 `mut` 接收者或 `mut` 实参时的宿主借用状态与求值序）

```jenny fragment
struct Item { count: i64 }
impl Item {
    pub fn add(mut self, delta: i64) -> void { self.count += delta }
}
fn update_elem(mut v: Vec<Item>, i: i64) -> void {
    v[i].add(v.len())
}
```

- **逐语句状态**：
  1. `v[i]` 是下标位置（core/03 §2：“下标是位置”），作为 `mut self` 接收者调用 `.add(v.len())`；
  2. 按 A3 与 core/02 §2.1：接收者 `v[i]` 求值时，必须使宿主 `v` 进入**只读预订**（并完成下标 `i` 的求值与 A8 边界检查）；
  3. 随后求值实参 `v.len()`：此时 `v` 处于只读预订，允许 `v.len()` 只读借用；
  4. 实参求值完毕、入口激活 `.add` 时：`v` 升级为 `MutBorrowed`（保证 `.add` 执行期间无其他路径访问或扩容 `v`）；
  5. **关键边界**：若写 `v[i].add(push_and_get(mut v))`，实参中的 `mut v` 命中 `v` 的只读预订报 `E0106`，防止实参扩容 `v` 使接收者已算出的 `&v.buf[i]` 地址悬垂（违反 A7）！
- **适用公理与条文**：A3、A5、A7、A8、core/02 §2.1、core/03 §2。
- **结论**：**公理前提 U6-P3**——A3 与 A7 要求 K6 规定：任何以容器下标 `v[i]` 为前缀的可写位置（作左值、`mut` 接收者或 `mut` 实参），(1) 宿主容器 `v` 在 `v[i]` 求值时进入只读预订、入口激活时进入 `MutBorrowed`；(2) **物理地址 `&v.buf[i]` 的解引用或传入必须在全部可能导致 `v` 修改的操作被预订拦截的前提下进行**，绝不允许在计算出元素地址后、写入/调用完成前对 `v` 执行任何 `mut` 操作。

---

### U6-S4（经 `gc` 路径的嵌套可写位置 `g.inner.items[i] = rhs` 的 KB 检查时点与右值别名交互）

```jenny fragment
struct Inner { items: Vec<i64> }
struct Holder { inner: Inner }

fn write_gc_nested(g1: gc Holder, g2: gc Holder) -> void {   // g1 与 g2 指向同一 gc Holder
    g1.inner.items[0] = read_from(g2.inner)
}
```

- **逐语句状态**：
  1. 右值 `read_from(g2.inner)` 借用 `g2.inner`：在调用 `read_from` 期间，K3 的隐式守卫在 `O = g2`（即 `g1`）上持有 KB 读访问计数（`read_from` 返回时释放）；
  2. 若左值 `g1.inner.items[0]` 在右值求值**之前**就获取了 `O = g1` 的 KB 写锁（或检查了 KB 冲突），则右值 `read_from(g2.inner)` 会与左值写锁发生自冲突（报 `RUNTIME_BORROW_VIOLATION`）；
  3. 若按 core/02 §3.1 第 7 条“先求值右值 `__tmp = read_from(g2.inner)`（求值完释放读守卫），再定位左值 `g1.inner.items[0]`、检查 `O = g1` 的 KB 计数并执行边界检查与写入”，则右值只读借用与左值写入在时间上不重叠，既安全又不误报！
- **适用公理与条文**：A2、A3、A8、A9（K3 §5 引理 W）、core/02 §3.1 第 7 条。
- **结论**：**公理前提 U6-P4**——A2 与 A9 要求 K6 保证：对经共享边（`gc`）的赋值语句 `lhs = rhs`，**KB 冲突检查与左值元素地址计算必须在右值 `rhs` 求值完成之后、实际覆写旧值之前执行**（期间不运行用户代码）。

---

### U6-S5（经显式写 guard `borrow(mut) T` 的字段/下标写入与 guard 权限）

```jenny fragment
fn write_via_guard(h: handle Node) -> void ! HandleError {
    var g: borrow(mut) Node = h.get_mut()?
    g.count = g.count + 1
}
```

- **逐语句状态**：
  1. `var g: borrow(mut) Node` 持有句柄表项的写锁（`borrow = -1`）；
  2. 先求值右值 `g.count + 1`（只读访问 `g`），再写入左值 `g.count`（需对 `g` 持 `var` / `mut` / `own` 权限，next/05 §4.1）。
- **适用公理与条文**：A3、A9、A10、next/05 §4.1。
- **结论**：**公理前提 U6-P5**——K6 的可写位置定义须涵盖解引用写 guard `g`（当 `g: borrow(mut) T` 且绑定可写时）到达的内部全所有权边路径。

---

## 2. U7 探查：公理 A1、A2、A10、A11、A13 对 K7（拆除内部续点）的前提要求

### U7-S1（后备追踪清扫第 5 步原生 teardown 中途，某不含 `gc` 字段的析构钩子触发可恢复故障）

```jenny fragment
struct FileWrap { fd: i64 }
impl FileWrap {
    pub fn drop(own self) -> void {
        val _ = 1 / 0   // 在后备追踪清扫第 5 步 native teardown 中触发可恢复故障 DIVIDE_BY_ZERO！
    }
}
struct GcNode {
    peer: gc? GcNode,
    file: FileWrap,     // FileWrap 不含 gc，允许定义用户 drop 钩子（next/03 §11 第 4 条）
}
```

- **逐语句状态**：
  1. 两个 `GcNode` 构成不可达环 `W = {o1, o2}`，进入后备追踪清扫（next/03 §6.4）：
     - 第 3 步：弱表项已失效；
     - 第 4 步：`detach_fn` 已将 `o1.peer`、`o2.peer` 置空；
     - 第 5 步：遍历 `W` 执行原生 teardown；
  2. 在执行 `o1` 的第 2 阶段字段析构时，`o1.file.drop()` 触发可恢复故障 `DIVIDE_BY_ZERO`（生产配置 `panic = contain`）；
  3. **公理 A1、A2、A11、A13 对此刻状态的要求**：
     - `o1` 的剩余未析构字段必须按展开表继续析构完毕（A1），随后 `o1` 必须置为 `DEAD` 并移入待归还队列（A11，绝不能留在活动对象链表上被后续清扫再次 teardown！）；
     - `W` 中尚未处理的其余白对象（`o2`）因为其强 `gc` 边已在第 4 步被拆空（处于半拆解状态，违反 A2 若留给外部观察），**绝不能因 `o1` 故障而中止清扫留在堆中**，必须继续完成剩余 `W` 的 teardown，并完成第 6、7 步（复位存活对象的 `MARKED` 标志与域的 `in_finalizer` 标志），然后才转入所在隔离单元的故障拆除（next/02 §11.3）！
- **适用公理与条文**：A1（恰好析构一次）、A2（半拆边对象不可残留）、A11（`DEAD` 状态单调）、A13（出口确定性）、next/03 §6.4、next/02 §11.3。
- **结论**：**公理前提 U7-P1**——A1、A2、A11、A13 要求 K7 保证后备追踪清扫具备**逐对象事务提交与标志必复位不变式**：任一白对象的原生 teardown 故障时，(1) 该对象剩余字段完成析构并置 `DEAD`；(2) 剩余 `W` 继续完成 teardown；(3) `MARKED` 与 `in_finalizer` 标志必复位；(4) 其间若再次发生可恢复故障，直接升格为致命级 `FAULT_DURING_TEARDOWN`。

---

### U7-S2（域正常结束第 2.3 步析构 `@tls static` 中途，某项析构钩子触发可恢复故障）

```jenny fragment
@tls static var TLS_1: Resource = Resource { id: 1 }
@tls static var TLS_2: FaultyResource = FaultyResource { id: 2 }   // 析构时触发可恢复故障
```

- **逐语句状态**：
  1. 域正常结束（next/03 §12）已完成第 1 步（终止纤程）、第 2.1 步（句柄表销毁，`K3-T1` 保证此时全部运行期借用计数为 0）、第 2.2 步（封闭前后备追踪）；
  2. 第 2.3 步按初始化逆序析构 `@tls static`：先标记 `TLS_2` 为“已析构（封闭）”，再运行 `TLS_2.drop()`，其中触发可恢复故障；
  3. 按 next/02 §11.3 第 6 条（正常结束转拆除）：“从该点起按本节第 2–4 步继续拆除剩余部分（已完成的步骤不重做）”：
     - `TLS_2` 的剩余字段完成析构；
     - 尚未析构的 `TLS_1` **必须继续按逆序完成封闭与析构**（A1、A13），随后继续执行第 3–7 步（撤根、封闭入口、最终清扫、排空尸体、清空元数据与 arena 表）！
- **适用公理与条文**：A1、A10（`K3-T1`）、A11、A13、next/03 §12、next/02 §11.3 第 6 条。
- **结论**：**公理前提 U7-P2**——A1 与 A13 要求 K7 明确：域正常结束在任一子步骤（第 1 步某纤程、第 2.1 步某句柄项、第 2.2 步清扫、第 2.3 步某 `@tls` 项）发生首次可恢复故障转为故障拆除时，**续点精确到当前子步骤的下一个待析构项**（当前项剩余字段由展开表跑完，不跳过同步骤剩余未析构的纤程/句柄项/`@tls` 项），且后续再发生可恢复故障即致命级 `FAULT_DURING_TEARDOWN`。

---

### U7-S3（域结束第 2.3 步 `@tls static` 析构钩子中操作已销毁的句柄表）

```jenny fragment
@tls static var CLEANER: Cleaner = Cleaner { h: saved_handle }
impl Cleaner {
    pub fn drop(own self) -> void {
        // 此时处于域结束第 2.3 步，句柄表已在第 2.1 步处理完毕！
        val _ = self.h.get()          // 期望返回 HandleError.Invalid
        val _ = self.h.invalidate()   // 期望返回 HandleError.Invalid
    }
}
```

- **逐语句状态**：
  1. 第 2.1 步已将句柄表全部表项 `gen++`、析构对象并置表为 `Destroying`（若无跳过项则表已清空/释放前保持 `Destroying` 可查询或返回 `Invalid`）；
  2. 第 2.3 步 `@tls` 钩子调用 `self.h.get()` / `invalidate()`：
     - **关键前提**：若第 2.1 步因无跳过项而在第 2.1 步当场释放了句柄表内存，则第 2.3 步 `@tls` 钩子执行 `self.h.get()` 访问句柄表即会发生 **UAF**！
     - 检查 `next/03 §12` 第 4 步（第 649 行）：“4. 封闭域入口：此后句柄操作（`get` / `get_mut` / `invalidate`）返回 `HandleError.Invalid`，`new handle` 维持 `HANDLE_POOL_DESTROYING`”！
- **适用公理与条文**：A11（失效检出先于内存访问）、A13（域结束顺序）、next/03 §12 第 2.1、2.3、4、7 步、next/05 §2.2.1。
- **结论**：**公理前提 U7-P3（发现条文次序隐患）**——为满足 A11，在第 2.1 步处理完句柄表对象后，**在第 2.2 步与第 2.3 步期间，任何句柄的 `get` / `get_mut` / `invalidate` 也必须返回 `HandleError.Invalid`（`new handle` 报 `HANDLE_POOL_DESTROYING`），且句柄表结构体本身的内存（或“表已销毁”标志）必须保持有效直到第 7 步清空元数据**，绝不能在第 2.1 步释放表头结构后让第 2.3 步的 `@tls` 钩子解引用空悬表指针！

---

### U7-S4（域结束第 2.1 步句柄表 `Destroying` 期间，某句柄对象的析构钩子访问尚未析构的 `@tls static` 或另一句柄）

```jenny fragment
struct Session { peer: handle Session }
impl Session {
    pub fn drop(own self) -> void {
        val _ = self.peer.invalidate()   // 按 next/05 §2.2.1 第 4 条：未处理则正常析构移出工作集，已处理则得 Invalid
    }
}
```

- **逐语句状态**：
  1. 由 `K3-T1`（及 U3 选 a 封死通道计数环），进入第 2.1 步时本域全部表项 `borrow == 0`；
  2. `Session.drop` 期间对 `self.peer` 调用 `invalidate()` 或访问 `@tls static`（此时第 2.3 步尚未开始，`@tls` 仍完整存活）：按 next/05 §2.2.1 第 4–5 条确定性处理，工作集单调递减；
  3. 若 `Session.drop` 在 `Destroying` 期间对另一未处理句柄 `h2` 调用 `val g = h2.get()?` 并把 `g` 留在局部，在 `Session.drop` 返回时 `g` 即按 LIFO 析构解锁（因 `E0335` 禁止 `g` 逃入 `@tls` 或 `gc` 对象！），所以 `Session.drop` 返回后所有未处理表项的 `borrow` **依然恒为 0**！
- **适用公理与条文**：A10（`K3-T1`、`TreeOnly`）、A11、A13、next/05 §2.2.1、§5.3。
- **结论**：**公理前提 U7-P4**——在 `TreeOnly`（含 U3 选 a）与 `K3-T1` 成立的前提下，即使第 2.1 步中的析构钩子临时调用 `h2.get()`，因钩子返回前无任何非树宿主可承接逃逸 guard，钩子退出时计数必恢复为 0，`HANDLE_DESTROY_WITH_LIVE_GUARD` 在 100% 合法 Jenny 程序（无 FFI 破坏）中严格不可达。

---

### U7-S5（域结束第 5 步最终清扫中，挂在 `@tls` 上的残留 `gc` 环内含 `BumpArena` 字段）

```jenny fragment
struct GcCycleWithArena {
    self_ref: gc? GcCycleWithArena,
    arena: BumpArena,
}
```

- **逐语句状态**：
  1. 该环曾由 `@tls static` 持有，故逃过了第 2.2 步封闭前追踪；在第 2.3 步 `@tls` 析构后变得不可达；
  2. 在第 5 步最终清扫中，该环进入白集合 `W`，第 4 步拆空 `self_ref` 后，第 5 步运行合成析构 `BumpArena_drop`；
  3. `BumpArena_drop` 访问本域的 **arena 表**（递增表项 `gen++`、释放块）；
  4. 按 next/03 §12 第 7 步：arena 表排在第 7 步（第 5、6 步之后）才释放，且由 `K3-T1` 此时读者计数必为 0，块当场释放，无悬垂访问。
- **适用公理与条文**：A10（`K3-T1`）、A11、A13、next/03 §12 第 5–7 步。
- **结论**：✅ 成立。K3-T1 与第 7 步释放 arena 表的次序完全闭合。

---

## 3. 本包登记的公理前提汇总（`B-X7/G-1`、`B-X7/G-2`）

| 编号 | 类别 | 级别 | 目标课题 | 公理体系要求该课题必须交付的前提（不预设具体方案） |
| :--- | :-: | :-: | :---: | :--- |
| **`B-X7/G-1`** | `G` | **🟠** | **K6**<br>（U6） | 为使 A2、A3、A5、A7、A9 成立，K6 必须明确规定四项前提：<br>1. **`new arena(mut a)` 分配借用进入时点**（U6-P1）：初始化式全部求值完成后才进入 `mut a` 借用；<br>2. **可写位置求值与守卫区间**（U6-P2）：明确 `lhs = rhs` 中右值求值与左值前缀（如 `get_mut()?`）求值及 KR/KB 守卫获取的先后顺序；<br>3. **下标可写位置宿主状态转换**（U6-P3）：`v[i]` 作左值/`mut` 接收者/`mut` 实参时，宿主 `v` 求值即预订、激活即 `MutBorrowed`，且计算元素地址与写入之间禁任何 `v` 的修改；<br>4. **经 `gc` 路径嵌套写入的 KB 检查点**（U6-P4）：KB 冲突检查必须在右值求值完成之后、覆写旧值之前对最后一个 `gc` 对象 `O` 执行。 |
| **`B-X7/G-2`** | `G` | **🟠** | **K7**<br>（U7） | 为使 A1、A2、A10、A11、A13 成立，K7 必须明确规定三项前提：<br>1. **后备追踪第 5 步逐对象提交状态表**（U7-P1）：某白对象钩子故障时，跑完该对象剩余字段并置 `DEAD`，继续跑完剩余 `W` 的 teardown，**必复位 `MARKED` 与 `in_finalizer`**，再转入单元拆除；其间再故障即 `FAULT_DURING_TEARDOWN`；<br>2. **域正常结束转故障拆除的精确续点**（U7-P2）：第 1 / 2.1 / 2.2 / 2.3 步中途首次可恢复故障时，从当前子步骤的下一个待析构项继续，不跳过同步骤剩余项；<br>3. **句柄表在第 2.1–7 步之间的可查询性**（U7-P3）：第 2.1 步进入 `Destroying` 处理完表项后，第 2.2–2.3 步期间对任何句柄调用 `get` / `get_mut` / `invalidate` 均须安全返回 `HandleError.Invalid`（表头元数据留至第 7 步统一释放）。 |
