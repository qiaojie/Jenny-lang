# 结构化分相数据并行（BSP）提案：全范围只读切片、不相交可写分块与相位同步点

> **状态**：草案（待用户评审拍板）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺、第 7 条 L0 推演）
> **关联规范**：[`next/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md) §4 / §5.1 / §7.1、[`core/01_types.md`](../core/01_types.md) §2、[`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §2 / §3.5、[`core/03_views_and_origin.md`](../core/03_views_and_origin.md)、[`core/00_memory_model.md`](../core/00_memory_model.md) §11（`A3`、`A5`、`A7`、`A14`）

---

## 1. 背景与动机

在科学计算、物理仿真（网格 Stencil / 流体模拟）、图像处理、密码学以及并行基础算法（并行前缀和、FFT、基数排序、矩阵运算）中，最核心的并行计算范式是 **分相数据并行（Bulk Synchronous Parallel, BSP）**，其核心诉求有三点：
1. **只读数据全范围任意访问**：所有并行线程可以同时对只读输入数组/切片 `src: []T` 执行 `[0..N)` 全范围随机下标读取（例如读取当前元素及其左右邻居 `src[i - 1]`、`src[i + 1]`，或读取全局查找表）；
2. **可写数据严格不重叠（Disjoint Write）**：目标输出缓冲区被严格切分为两两不交叠的区间 `[start_k, end_k)`，每个并行线程只独占写入自己分到的分块 `mut tile: []T`，编译期保证任意两个线程的写区间绝不重叠、且写区间绝不与当前正在被读取的缓冲区混叠；
3. **同步点（Barrier / Sync Point）切换**：当所有并行线程到达同步点时，前一阶段的写入全部提交并对所有线程可见；跨过同步点后，前一阶段写完的缓冲区可以安全切换为下一阶段的全范围只读输入，且工作线程组保持常驻（无需每步重新创建或入队任务）。

### 1.1 现行规范的三个卡点

在现行规范中，上述算法被以下三处规则卡住：
1. **卡点一：结构化并行作用域禁止只读捕获切片视图 `[]T` 与 `str`**
   - [`next/02 §5.1` 第 2 行](../next/02_concurrency_and_fiber.md) 为防止视图跨非结构化通道逃逸，将 `[]T` 与 `str` 标为 `¬Send ∧ ¬Sync`；
   - 连带导致 [`next/02 §4` 规则 5.2](../next/02_concurrency_and_fiber.md) 的结构化并行闭包（其生命周期明明受作用域汇合点严格包裹）也无法只读借用捕获外围的 `[]T` 切片或 `str`。
2. **卡点二：缺少可变切片形参模式 `mut s: []T` 的元素写入规则与不相交分块下发机制**
   - [`core/01 §2`](../core/01_types.md) 的切片视图 `[]T` 目前仅作为只读视图使用；用户无法将 `mut Vec<T>` 或 `mut [N]T` 交由白盒并行算子切分为多个不相交的可写子切片 `mut tile: []T` 分发给不同工作线程。
3. **卡点三：缺少编译期防死锁、防读写竞争的“结构化同步点（Phase Barrier）”**
   - 如果直接向用户暴露非结构化的裸 `barrier.wait()`，存在两大安全隐患：
     - **隐患 A（同步点前跨分块偷读导致数据竞争 `A14`）**：若线程在同步点前同时持有整条数组的读视图 `all[0..N]` 和分块写视图 `mut tile`，线程 1 可在同步点前直接读取线程 0 正在修改的元素；
     - **隐患 B（分支不一致导致 Barrier 永久死锁）**：若裸 `barrier.wait()` 写在条件分支 `if` 内，部分线程走到、部分线程未走到，整个并行池将永久死锁（GPU 编程中的经典 Divergent Barrier 故障）。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../../AGENTS.md)）

- **A（编码心智负担最低）**：
  - **不引入新的切片类型名，不引入下标区间 SMT 证明**：直接复用 Jenny 现有的参数三态——`s: []T` 为只读切片（可全范围随机读），`mut s: []T` 为可变借用切片形参（独占写本分块）；
  - 用**结构化相位块（`r.phase_mut`）**和**双缓冲乒乓循环（`par.ping_pong`）**承载同步点（Barrier），用户无需手写易死锁的裸 `barrier.wait()`。
- **B（编译期形式化安全，100% 守住 `A3`、`A5`、`A7`、`A14`）**：
  - **同相读写隔离（`A3` + `A14`）**：在同一个并行相位内，作为可写目标传入的容器 `mut dst` 处于 `MutBorrowed` 状态，编译期自动禁止该相位闭包同时按只读方式捕获 `dst`（杜绝“一边分块写 `dst`、一边跨分块读 `dst`”）；
  - **跨相读写切换**：当相位块 `r.phase_mut(mut dst, ...)` 返回时，运行期恰好完成一次全线程硬件 `AcqRel` Barrier 同步，同时编译期结束 `dst` 的 `MutBorrowed` 状态；在紧接着的下一相位中，`dst` 即可被安全地作为全范围只读切片 `[dst]` 捕获！
  - **语法级防 Barrier 死锁**：因为同步点位于相位块边界（而非任意控制流内部），所有工作线程在语法结构上 100% 必定同步到达，彻底消灭 Divergent Barrier 死锁。
- **C（实现期优化目标，遵循 R-D）**：
  - 在 `par.region` 与 `par.ping_pong` 内部，工作线程组（Worker Team）常驻复用，相位之间仅执行轻量级原子 Barrier 等待与指针交换，零任务重分配、零内存拷贝；
  - 配合 `uncheck(read_all, write_tile) { ... }` 免检围栏，分块内层循环可 100% 剥离边界检查并触发多核 + 单核 SIMD 双重加速。加速比为**目标值（待实测，阶段 4 S4.2 C99 后端回填）**。

---

## 3. 核心设计

### 3.1 规则一：可变切片形参模式 `mut s: []T`（[`core/01 §2`](../core/01_types.md)、[`core/02 §2`](../core/02_ownership_and_borrowing.md)）

1. **只读切片 vs 可变切片形参**：
   - 类型名统一为 `[]T`（16B `{ ptr: *T, len: 62bit, tag: 2bit = 0b00 }`），不新增类型构造器；
   - 当形参（含闭包形参）声明为默认只读模式 `s: []T` 时，`s[i]` 仅允许读取，禁止对 `s[i]` 赋值或取 `mut` 借用（违者报 `E0106`）；
   - 当形参（含闭包形参）声明为可变模式 **`mut s: []T`** 时，允许在函数/闭包体内原地修改元素 `s[i] = val` 或对元素调用 `mut self` 方法（如 `s[i].update()`），但不能改变切片本身的长度。
2. **生命周期与 `A3` 排他保证**：
   - 将 `Vec<T>`、`[N]T` 或外层 `mut []T` 作为实参传给 `mut s: []T` 形参时，源容器在调用期间进入 **`MutBorrowed`（独占可变借用，`A3`）** 状态；
   - 由于 `return` 返回的是值（不带形参模式 `mut`），且局部绑定 `val` / `var` 持有的 `[]T` 视图一律只读（`FrozenByView`，`A5`），**可变切片权限 `mut []T` 永远只能存在于被调函数/闭包的词法执行期内，绝对不可能逃逸出调用边界**！

---

### 3.2 规则二：结构化并行作用域允许只读借用捕获 `[]T`（当 `T: Sync`）与 `str`（[`next/02 §4` 规则 5.2](../next/02_concurrency_and_fiber.md)）

在结构化并行入口（`FiberScope.spawn_parallel` 及 §3.3 的 `std.fiber.parallel` 各算子）的闭包字面量中，放宽只读借用捕获规则：
- 除满足 `Sync(U)` 的非视图类型外，**允许只读借用捕获 `str` 以及满足 `Sync(T)` 的切片 `[]T`**，前提与既有规则 4.1 完全一致：
  1. 被捕获切片的 **`Origin` 必须位于该结构化并行作用域之外**（违者报 `E0205`）；
  2. 在整个并行作用域执行期间，源容器处于 `FrozenByView`（`A5`）冻结状态，禁止任何可变借用或修改。
- **安全性证明（`A6` + `A7` + `A13 (a′)` + `A14`）**：
  - 源容器所在帧及底层缓冲地址在作用域返回前恒定不变（M-S1 `A7`）；
  - 结构化并行作用域在所有工作线程终止（含错误/取消路径 `(a′)`）后才返回（`A6` / `A13`）；
  - 元素满足 `Sync(T)` 且源被冻结无并发写，多线程同时任意下标读取 `src[0..N)` 100% 满足 `A14`（数据竞争自由）。

---

### 3.3 规则三：`std.fiber.parallel` 结构化分相数据并行原语（[`next/02 §7.1`](../next/02_concurrency_and_fiber.md)）

在 `std.fiber.parallel` 模块中定义三层白盒数据并行原语：

#### 3.3.1 原语一：多相位持久并行域 `par.region` 与相位同步点 `r.phase_mut`

`ParRegion` 代表一个已绑定的并行工作线程组（与 `FiberScope` 同理：**不可持有、不可 `own` 移出、不可存入字段或返回**，仅以 `mut r: ParRegion` 出现在 `par.region` 作用域体闭包中）。

```jenny fragment
// 1. 开启持久并行工作线程组
pub fn region<E: Error>(body: fn(mut ParRegion) -> void ! E) -> void ! (E | ParallelError)

impl ParRegion {
    // 当前并行域的工作线程数 W (W >= 1)
    pub fn num_workers(self) -> i64

    // 2. 分块可写相位（入口分发不相交分块，出口为全线程硬同步点 Barrier！）
    pub fn phase_mut<T: Send>(
        mut self,
        mut dst: Vec<T>, // 或 mut []T
        f: fn(worker_id: i64, global_offset: i64, mut tile: []T) -> void
    ) -> void

    // 3. 按固定步长/块大小的分块可写相位（出口同样为硬同步点 Barrier）
    pub fn phase_chunks_mut<T: Send>(
        mut self,
        mut dst: Vec<T>,
        chunk_size: i64,
        f: fn(chunk_idx: i64, global_offset: i64, mut tile: []T) -> void
    ) -> void ! ParallelError
}
```

**编译期静态约束（与 `spawn_parallel` 同构）**：
1. `phase_mut` / `phase_chunks_mut` 的实参 `f` 必须为闭包字面量（`E0224`）；
2. `f` 的捕获列表**仅允许只读借用捕获**满足 `Sync` 的外围变量或 `[]U`（`U: Sync`）/ `str`（或 `copy` 捕获 `TrivialCopy` 标量），**严禁 `mut` 或 `own` 捕获外围变量（`E0704`）**；
3. `f` 的推导集不得包含域局部事实 `AllocGC | AllocHandle | AccessDomainLocal`（`E0704`）；
4. 在 `phase_mut(mut dst, f)` 调用期间，`dst` 处于 `MutBorrowed` 状态——若 `f` 的捕获列表同时试图捕获 `dst`（或从 `dst` 派生的切片），直接由借用检查器报 **`E0106` / `E0202`**，在编译期 100% 阻断同相位内的读写混叠！

**运行期语义（同步点保证）**：
- `phase_mut` 将 `[0, dst.len())` 划分为两两不交叠的连续区间 $[s_k, e_k)$（满足 $\bigcup_k [s_k, e_k) = [0, \text{len})$ 且 $k \neq j \Rightarrow [s_k, e_k) \cap [s_j, e_j) = \emptyset$），每个工作线程 $k$ 独占执行 `f(k, s_k, mut dst[s_k..e_k])`；
- **相位块出口即同步点（Barrier）**：所有工作线程执行完 `f` 后在硬件 `AcqRel` 屏障处汇合，`phase_mut` 才返回。返回后 `dst` 的写入对所有线程全局可见，且 `dst` 解除 `MutBorrowed`，可在下一相位中作为全范围只读输入被任意线程读取！

#### 3.3.2 原语二：双缓冲乒乓同步迭代 `par.ping_pong`（网格 / Stencil / 迭代仿真专用）

针对需要连续迭代 $S$ 步、每步“全范围读上一轮状态 + 分块写本轮状态 + 同步点翻转缓冲”的经典科学计算与仿真场景，提供零调度开销的 `ping_pong` 原语：

```jenny fragment
pub fn ping_pong<T: Send + Sync>(
    steps: i64,
    mut buf_a: Vec<T>,
    mut buf_b: Vec<T>,
    step_fn: fn(step: i64, global_offset: i64, read_all: []T, mut write_tile: []T) -> void
) -> void ! ParallelError
    requires steps >= 0 else ParallelError.InvalidStepCount
    requires buf_a.len() == buf_b.len() else ParallelError.LengthMismatch
```

- **契约与语义**：
  1. 调用点同时传入 `mut buf_a` 与 `mut buf_b`：由 `core/02` 借用检查器静态保证 **`buf_a` 与 `buf_b` 绝不是同一个变量**（否则同一调用两个 `mut` 实参同根冲突报 `E0106`）；
  2. 在第 `step`（`0 <= step < steps`）步中：
     - 当 `step` 为偶数时，`read_all` 指向整个 `buf_a[0..N]`（全范围只读），`write_tile` 指向本线程在 `buf_b` 中的独占分块 `buf_b[s_k..e_k]`；
     - 当 `step` 为奇数时，`read_all` 指向整个 `buf_b[0..N]`，`write_tile` 指向本线程在 `buf_a` 中的独占分块 `buf_a[s_k..e_k]`；
  3. **每步末尾自动执行全线程硬件 Barrier（同步点）** 并翻转下一轮读写指针，全程工作线程不退出、零内存分配；若 `steps` 为奇数，结束时自动将最终结果同步回 `buf_a`，保证调用结束后最新结果恒在 `buf_a` 中。

#### 3.3.3 原语三：单相位常用数据并行算子家族

```jenny fragment
// 1. 并行原地逐元素修改
pub fn for_each_mut<T: Send>(mut xs: Vec<T>, f: fn(idx: i64, mut elem: T) -> void) -> void

// 2. 并行映射生成新数组（预分配结果缓冲，各线程写不相交槽位）
pub fn map<T: Sync, U: Send>(xs: []T, f: fn(idx: i64, elem: T) -> U) -> Vec<U>

// 3. 并行映射-结合律归约（各线程分块局部归约，最后树形合并，零原子锁争用）
pub fn reduce<T: Sync, R: Send>(
    xs: []T,
    identity: R,
    map_fn: fn(elem: T) -> R,
    combine_fn: fn(R, R) -> R
) -> R

// 4. 并行原地排序
pub fn sort_by<T: Send>(mut xs: Vec<T>, cmp: fn(T, T) -> i64) -> void
```

---

## 4. 完整代码示例与安全性推演

### 4.1 示例一：多相位并行算法（带同步点切换读写角色）

以“先分块计算局部归一化参数，经同步点后再全范围读取参数并分块写入输出矩阵”为例：

```jenny
import std.fiber.parallel as par

pub fn normalize_blocks(input: []f64, mut block_means: Vec<f64>, mut output: Vec<f64>) -> void ! par.ParallelError {
    val n: i64 = input.len()
    par.region(fn[input, mut block_means, mut output, copy n](mut r: par.ParRegion) -> void {
        // ── 相位 1：全范围任意读 input[0..n]，分块独占写 block_means ──
        r.phase_mut(mut block_means, fn[input, copy n](wid: i64, off: i64, mut mean_tile: []f64) -> void {
            for i: i64 in 0..mean_tile.len() {
                val g: i64 = off + i
                // 可以任意跨界读取 input 的任意位置！
                mean_tile[i] = if g < n { input[g] * 0.5 } else { 0.0 }
            }
        })
        // ▲ 同步点（Barrier）：此处所有线程已完成 block_means 写入，且 block_means 解除 MutBorrowed！

        // ── 相位 2：现在 block_means 变为全范围只读！任意线程可读整个 block_means，同时分块独占写 output ──
        val means_ro: []f64 = block_means.as_slice()
        r.phase_mut(mut output, fn[input, means_ro](wid: i64, off: i64, mut out_tile: []f64) -> void {
            val global_bias: f64 = if means_ro.len() > 0 { means_ro[0] } else { 0.0 } // 任意跨分块读 means_ro[0]！
            for i: i64 in 0..out_tile.len() {
                val g: i64 = off + i
                out_tile[i] = input[g] - global_bias
            }
        })
        // ▲ 同步点（Barrier）：output 全部写入完成
    })?
    return
}
```

### 4.2 示例二：编译期拦截同相位读写重叠（反例推演）

```jenny fragment
// ❌ 反例：试图在同一个相位内既分块写 buf，又全范围偷读 buf
par.region(fn[mut buf](mut r: par.ParRegion) -> void {
    val all_view: []f64 = buf.as_slice() // Origin = {buf}
    // ❌ 编译错误 E0202：buf 已被 all_view 借用冻结，不能同时作为 mut buf 传给 phase_mut！
    r.phase_mut(mut buf, fn[all_view](wid: i64, off: i64, mut tile: []f64) -> void {
        tile[0] = all_view[off - 1]
    })
})
```

---

## 5. 受影响的规范与规划文件清单

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **L0 类型与借用规范** | [`docs/design/specs/core/01_types.md`](../core/01_types.md)、[`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) | 明确切片形参 `mut s: []T` 允许原地修改元素（`s[i] = v`），实参容器在调用期进入 `MutBorrowed`（`A3`），局部/返回切片视图保持只读 |
| **vNext 并发与数据并行规范** | [`docs/design/specs/next/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md) | • §4 规则 5.2：允许结构化并行闭包只读借用捕获 Origin 在作用域外的 `str` 与 `[]T`（`T: Sync`）；<br>• §7.1 `std.fiber.parallel`：展开 `ParRegion`（`region` / `phase_mut` / `phase_chunks_mut`）、`ping_pong` 及 `for_each_mut` / `map` / `reduce` / `sort_by` 的正式签名与静态检查规则 |
| **全量实现规划** | [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) | 阶段 3 S3.3 纳入 `mut []T` 形参元素写检查与 `std.fiber.parallel` 原语的检查器及 `jrt` 确定性验证 |

---

## 6. 待用户拍板的决策点

1. **决策点 Q1（可变切片采用形参模式 `mut s: []T` 而非新类型）**：
   - 复用参数三态 `mut s: []T` 表达“调用期内独占可写的切片”，不引入新的类型构造器，且禁止可变切片权限逃出函数调用——是否同意？
2. **决策点 Q2（结构化并行作用域放开 `[]T`（`T: Sync`）与 `str` 的只读借用捕获）**：
   - 在 `spawn_parallel` 与 `par.*` 闭包中，只要切片 `Origin` 在并行作用域之外且元素满足 `Sync(T)`，允许所有并行线程零拷贝共享只读捕获并全范围随机访问——是否同意？
3. **决策点 Q3（将同步点设计为 `ParRegion.phase_mut` 相位边界 + `par.ping_pong` 双缓冲迭代，不暴露裸 `barrier.wait()`）**：
   - 用相位块出口作为编译期与运行期合一的同步点（Barrier），既支持多阶段算法切换读写角色，又从语法上 100% 杜绝同相读写竞争与分支不一致死锁——是否同意？

---

## 7. 独立评审意见（2026-10-30）

> 本节为评审记录，不是拍板结论。

### 7.1 结论

**整体方向最有可行性，建议补全故障协议和少量类型约束后有条件采纳。**

### 7.2 可以成立的核心设计

在 `Origin` 位于作用域外、源容器全程冻结、作用域等待全部工作线程结束的条件下，允许结构化并行闭包只读捕获 `[]T`／`str` 是合理的受控例外。

应保持这是 **`spawn_parallel`／`par.*` 捕获点的例外**，不要把全局 `Sync([]T)` 改成真；现行 `Send`／`Sync` 封闭表仍可保持不变。

`mut []T` 只作为调用期参数模式，配合白盒分块，也能避免引入新的引用类型。

### 7.3 必须补齐的问题

1. **相位边界不能承诺消灭全部死锁**。它消除了分支内裸 Barrier 的 divergent barrier，但工作线程故障、取消或不返回时，其余线程仍可能等待。需要定义故障线程如何向 Barrier 报告“已退出”，其他线程如何取消并离开相位，Barrier 的 abandoned／faulted 状态，以及与 `ParallelError` 和域拆除的衔接。
2. **`ping_pong` 的零拷贝承诺与奇数步语义冲突**。奇数步后把结果“同步回 `buf_a`”需要复制或交换所有权，不可能同时保证全程零内存拷贝。应明确选择复制成本，或改成返回当前结果缓冲区。
3. **`reduce` 的约束不足**。`identity: R` 会被多个工作线程只读共享，但只有 `R: Send`。若采用共享只读身份值，应要求 `R: Send + Sync`，或另写每线程独立构造身份的协议。
4. **白盒分块规则需要正式化**。`mut dst` 如何生成多个 `mut tile`、tile 的 Origin、生命期、汇合点，以及禁止 tile 逃逸的规则，应写成内建原语规则，不能只靠“编译期保证”一句带过。

### 7.4 决策建议

Q1–Q3 都可保留，但 Q3 的拍板结论应改成“消除分支不一致 Barrier；故障与取消由结构化退出协议保证”，不要承诺绝对无死锁。
