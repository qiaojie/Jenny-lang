# 结构化分相数据并行（BSP）提案：全范围只读切片、不相交可写分块与相位同步点

> **状态**：草案 v2（2026-10-30 根据首轮独立评审意见修订：补齐白盒不相交分块形式化规则、结构化相位 Barrier 故障/取消退出协议、消除 `ping_pong` 奇数步与零拷贝冲突、收紧 `reduce` 的 `R: Send + Sync` 约束）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺、第 7 条 L0 推演）
> **关联规范**：[`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §4 / §5.1 / §7.1、[`core/01_types.md`](../reference/02_type_system.md) §2、[`core/02_ownership_and_borrowing.md`](../reference/08_ownership_and_borrowing.md) §2 / §3.5、[`core/03_views_and_origin.md`](../reference/09_views_and_origin.md)、[`core/00_memory_model.md`](../reference/06_memory_model_and_axioms.md) §11（`A3`、`A5`、`A6`、`A7`、`A13`、`A14`）

---

## 1. 背景与动机

在科学计算、物理仿真（网格 Stencil / 流体模拟）、图像处理、密码学以及并行基础算法（并行前缀和、FFT、基数排序、矩阵运算）中，最核心的并行计算范式是 **分相数据并行（Bulk Synchronous Parallel, BSP）**，其核心诉求有三点：
1. **只读数据全范围任意访问**：所有并行线程可以同时对只读输入数组/切片 `src: []T` 执行 `[0..N)` 全范围随机下标读取（例如读取当前元素及其左右邻居 `src[i - 1]`、`src[i + 1]`，或读取全局查找表）；
2. **可写数据严格不重叠（Disjoint Write）**：目标输出缓冲区被严格切分为两两不交叠的区间 `[start_k, end_k)`，每个并行线程只独占写入自己分到的分块 `mut tile: []T`，编译期保证任意两个线程的写区间绝不重叠、且写区间绝不与当前正在被读取的缓冲区混叠；
3. **同步点（Phase Barrier）切换**：当所有并行线程到达相位边界时，前一阶段的写入全部提交并对所有线程可见；跨过同步点后，前一阶段写完的缓冲区可以安全切换为下一阶段的全范围只读输入，且工作线程组保持常驻。

### 1.1 现行规范的三个卡点

1. **卡点一：结构化并行作用域禁止只读捕获切片视图 `[]T` 与 `str`**
   - [`next/02 §5.1` 第 2 行](../candidate/01_concurrency_and_fiber.md) 为防止视图跨非结构化通道逃逸，将 `[]T` 与 `str` 标为全局 `¬Send ∧ ¬Sync`；
   - 连带导致 [`next/02 §4` 规则 5.2](../candidate/01_concurrency_and_fiber.md) 的结构化并行闭包（其生命周期明明受作用域汇合点严格包裹）也无法只读借用捕获外围的 `[]T` 切片或 `str`。
2. **卡点二：缺少可变切片形参模式 `mut s: []T` 的元素写入规则与白盒不相交分块形式化定义**
   - [`core/01 §2`](../reference/02_type_system.md) 的切片视图 `[]T` 目前仅作为只读视图使用；缺少将 `mut Vec<T>` 或 `mut [N]T` 交由白盒并行原语切分为多个不相交可写子切片 `mut tile: []T` 的形式化规则。
3. **卡点三：缺少防分支死锁、带结构化故障退出协议的“相位同步点（Phase Barrier）”**
   - 若直接向用户暴露非结构化的裸 `barrier.wait()`，既无法在编译期阻止同步点前跨分块偷读正在修改的缓冲（违反 `A14`），也容易因条件分支不一致引发 Divergent Barrier 死锁，或因单个工作线程发生可恢复故障而导致其余线程在 Barrier 处永久挂起。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../../AGENTS.md)）

- **A（编码心智负担最低）**：
  - **不引入新的切片类型名，不引入下标区间 SMT 证明**：直接复用 Jenny 现有的参数三态——`s: []T` 为只读切片（可全范围随机读），`mut s: []T` 为调用期可变借用切片形参（独占写本分块）；
  - 用**结构化相位块（`r.phase_mut`）**和**双缓冲乒乓循环（`par.ping_pong`）**承载同步点（Barrier），用户无需手写裸 `barrier.wait()`。
- **B（编译期与运行期形式化安全，100% 守住 `A3`、`A5`、`A6`、`A7`、`A13`、`A14`）**：
  - **保持全局 `Send` / `Sync` 封闭表不变**：`[]T` 与 `str` 在全局仍为 `¬Send ∧ ¬Sync`，仅在结构化并行闭包捕获点（`spawn_parallel` / `par.*`）作为受控例外放行 `Origin` 在作用域外的只读捕获；
  - **同相读写隔离（`A3` + `A14`）与跨相读写切换**：同一相位内 `mut dst` 处于 `MutBorrowed` 状态，禁止同时只读捕获 `dst`；相位块返回时完成全线程 `AcqRel` Barrier 同步并解除 `MutBorrowed`，下一相位即可安全只读捕获 `dst`；
  - **消除分支不一致 Barrier + 结构化故障/取消退出协议**：相位块语法静态消除条件分支漏调 Barrier；当任一工作线程发生故障或取消时，由展开落地垫（Landing Pad）自动向相位 Barrier 发送 `arrive_and_fail` 信号唤醒其余线程并协同汇合退出，守住 `A6` 与 `A13 (a′)`。
- **C（实现期优化目标，遵循 R-D）**：
  - 在 `par.region` 与 `par.ping_pong` 内部，工作线程组（Worker Team）常驻复用，相位之间仅执行轻量级原子 Barrier 同步，全程零元素拷贝；
  - 加速比为**目标值（待实测，阶段 4 S4.2 C99 后端回填）**。

---

## 3. 核心设计

### 3.1 规则一：调用期可变切片形参模式 `mut s: []T` 与白盒不相交分块公理（回应评审 §7.3 第 4 条）

#### 3.1.1 调用期可变切片形参模式 `mut s: []T`（[`core/01 §2`](../reference/02_type_system.md)、[`core/02 §2`](../reference/08_ownership_and_borrowing.md)）

1. **只读切片 vs 可变切片形参**：
   - 类型名统一为 `[]T`（16B `{ ptr: *T, len: 62bit, tag: 2bit = 0b00 }`），不新增类型构造器；
   - 当形参（含闭包形参）声明为默认只读模式 `s: []T` 时，`s[i]` 仅允许读取，禁止对 `s[i]` 赋值或取 `mut` 借用（违者报 `E0106`）；
   - 当形参（含闭包形参）声明为可变模式 **`mut s: []T`** 时，允许在函数/闭包体内原地修改元素 `s[i] = val` 或对元素发起 `mut` 借用（如 `s[i].update()`），但不能改变切片本身的长度或重绑定 `s`。
2. **非逃逸与 `A3` 排他保证**：
   - 将 `var v: Vec<T>`、`var arr: [N]T` 或外层 `mut []T` 作为实参传给 `mut s: []T` 形参时，源容器在调用期间进入 **`MutBorrowed`（独占可变借用，`A3`）** 状态（若源容器当前存在存活视图 `FrozenByView`，按 `core/02` 报 `E0202`）；
   - 由于 `mut` 只是**形参传递模式**而非类型修饰符：局部绑定 `val` / `var` 持有的 `[]T`、结构体字段以及函数返回值 `-> []T` 一律为只读视图。因此，**可变切片写权限 `mut []T` 永远只能存在于被调函数/闭包的单次调用词法期内，从语法上不可能逃逸出调用边界**。

#### 3.1.2 白盒不相交分块（Disjoint Tile Splitting）形式化内建规则

对于 `std.fiber.parallel` 中的白盒分块原语（`phase_mut`、`phase_chunks_mut`、`ping_pong`），编译器与运行时共同维护以下四条形式化不变式：

1. **宿主独占冻结（Host `MutBorrowed`）**：
   - 在分块原语调用入口（如 `r.phase_mut(mut dst, f)`），宿主容器 `dst` 在调用方作用域进入 `MutBorrowed` 状态，直至该相位所有工作线程完成汇合后才解除。
2. **区间不相交划分（Pairwise Disjoint Partition）**：
   - 设 `dst` 的底层连续元素区间为 $[0, N)$（起始地址 `base_ptr`）。运行时将其划分为 $K$ 个两两不相交的半开区间 $[s_0, e_0), [s_1, e_1), \dots, [s_{K-1}, e_{K-1})$，满足：
     $$0 = s_0 \le e_0 = s_1 \le \dots \le e_{K-1} = N \quad \Longrightarrow \quad \forall i \neq j,\; [s_i, e_i) \cap [s_j, e_j) = \emptyset$$
   - 第 $k$ 个分块描述符构造为 `tile_k = { ptr: base_ptr + s_k, len: e_k - s_k, tag: 0b00 }`，以 `mut tile: []T` 形参模式传入工作闭包 `f`。
3. **分块溯源与严禁逃逸（Tile Origin & Non-Escape）**：
   - 在工作闭包 `f(wid, off, mut tile: []T)` 体内，`tile` 的溯源集合定义为独立形参根 **`Origin(tile) = {Param(tile)}`**；
   - 由于 `f` 的返回类型强制为 `void`（无返回值逃逸通道），且 `f` 严禁 `mut` 捕获外围变量（`E0704`）、严禁访问域局部或全局可变槽（`E0704`/`E0713`），任何由 `tile` 派生的子视图（`Origin ⊇ {Param(tile)}`）**在编译期 100% 无法逃逸出 `f` 的单次调用**（违者报 `E0205`）。
4. **先汇合、后解冻（Join-Before-Unborrow，守恒 `A6` / `A13 (a′)`）**：
   - 无论正常完成还是中途发生故障/取消，分块原语必须在**全部正在执行 `f` 的工作线程均已退出 `f` 并完成 Barrier 汇合之后**，才允许从分块原语返回并解除 `dst` 的 `MutBorrowed` 状态。

---

### 3.2 规则二：结构化并行闭包捕获点允许只读捕获 `[]T`（`T: Sync`）与 `str`（回应评审 §7.2）

> **重要原则**：**不修改 [`next/02 §5.1`](../candidate/01_concurrency_and_fiber.md) 的全局 `Send` / `Sync` 封闭判定表**——`[]T` 与 `str` 在全局类型系统中仍然保持 `¬Send ∧ ¬Sync`（防止放入 `shared`、全局 `static` 或跨非结构化通道发送）。

仅在 [`next/02 §4` 规则 5.2](../candidate/01_concurrency_and_fiber.md)（`FiberScope.spawn_parallel` 及 `std.fiber.parallel` 各算子的闭包字面量捕获检查）中，增加一条**捕获点受控例外**：
- 允许结构化并行闭包只读借用捕获 `str` 以及满足 `Sync(T)` 的切片 `[]T`，当且仅当：
  1. 被捕获切片的 **`Origin` 全部位于该结构化并行作用域之外**（违者报 `E0205`）；
  2. 在整个并行作用域（或相位）执行期间，源容器处于 `FrozenByView`（`A5`）只读冻结状态。
- **安全性证明**：源容器地址在作用域内恒定（`A7`）且被 `A5` 冻结无任何并发写者；作用域严格等待全部工作线程结束后才返回（`A6` / `A13 (a′)`）；元素满足 `Sync(T)`，故多线程并发全范围读取 `src[0..N)` 100% 满足 `A14`。

---

### 3.3 规则三：`std.fiber.parallel` 原语与相位 Barrier 故障退出协议（回应评审 §7.3 第 1、2、3 条）

#### 3.3.1 多相位持久并行域 `par.region` 与相位同步点 `r.phase_mut`

```jenny fragment
pub error ParallelError {
    InvalidStepCount = "parallel ping_pong step count must be non-negative",
    InvalidChunkSize = "parallel chunk size must be positive",
    LengthMismatch = "parallel buffer lengths do not match",
    WorkerFaulted = "a parallel worker faulted or was cancelled during phase execution",
}

// 1. 开启持久并行工作线程组
pub fn region<E: Error>(body: fn(mut ParRegion) -> void ! E) -> void ! (E | ParallelError)

impl ParRegion {
    pub fn num_workers(self) -> i64

    // 2. 分块可写相位（入口分发不相交分块，出口为带故障协议的硬同步点 Barrier）
    pub fn phase_mut<T: Send>(
        mut self,
        mut dst: Vec<T>, // 或 mut []T
        f: fn(worker_id: i64, global_offset: i64, mut tile: []T) -> void
    ) -> void ! ParallelError

    // 3. 按固定块大小的分块可写相位
    pub fn phase_chunks_mut<T: Send>(
        mut self,
        mut dst: Vec<T>, // 或 mut []T
        chunk_size: i64,
        f: fn(chunk_idx: i64, global_offset: i64, mut tile: []T) -> void
    ) -> void ! ParallelError
}
```

#### 3.3.2 结构化相位 Barrier 的故障与取消退出协议（Faulted-Barrier Exit Protocol，回应评审 §7.3 第 1 条）

相位块边界从语法上 **100% 消除了“条件分支不一致导致部分线程不调 Barrier”的 Divergent Barrier 死锁**。为了进一步保证当某个工作线程在 `f` 内发生可恢复级故障（如数组越界 `INDEX_OUT_OF_BOUNDS`、算术溢出等）或取消时，其余工作线程**绝不在 Barrier 处永久死等**，运行时强制执行以下四步结构化退出协议：

1. **相位 Barrier 状态机**：
   - 每个相位 Barrier 维护原子状态 `{ expected: u32, arrived: u32, faulted: Atomic<bool>, first_fault: FaultSlot }`（初始 `expected = W, arrived = 0, faulted = false`）。
2. **故障线程的展开落地垫通知（Mandatory Unwind Notification）**：
   - 每个工作线程调用 `f(wid, off, mut tile)` 时均由运行时 `try / unwind` 守卫包裹；
   - 若工作线程 $k$ 正常执行完 `f`，调用 `barrier.arrive_and_wait()`（`arrived++`，等待 `arrived == expected`）；
   - 若工作线程 $k$ 在 `f` 内发生可恢复故障或被取消，展开路径在退出 `f` 的瞬间**无条件执行 `barrier.arrive_and_fail(fault_info)`**：
     - 原子地置 `faulted = true`，并以 CAS 记录首个故障原因到 `first_fault`；
     - 递增 `arrived++`，并立即唤醒所有正在该 Barrier 上等待的工作线程。
3. **其余工作线程的快速排空与汇合**：
   - 在 `phase_chunks_mut` 中，工作线程每领取下一个分块前先检查 `faulted` 标志；一旦发现 `faulted == true`，立即停止领取后续分块，直接进入 `barrier.arrive_and_wait()`；
   - **硬性汇合铁律（守恒 `A6` 与 `A13 (a′)`）**：即便 `faulted == true`，主线程也**必须等待全部 $W$ 个工作线程都到达 Barrier（`arrived == expected`，即所有工作线程均已退出 `f`、不再触碰 `dst` 或只读捕获切片）**后，才结束本次 `phase_mut` 调用！
4. **错误向上传播与域拆除衔接**：
   - 当全部 $W$ 个工作线程汇合完毕且 `faulted == true` 时，`phase_mut` 将 `ParRegion` 标记为 `Poisoned` 并向上抛出 `ParallelError.WorkerFaulted`（将首个工作线程的故障挂载为 `parent` 错误链，[`core/04 §3`](../reference/04_errors_and_effects.md)），触发 `par.region` 正常展开退出。

---

#### 3.3.3 原语二：双缓冲乒乓同步迭代 `par.ping_pong`（回应评审 §7.3 第 2 条：消除奇数步与零拷贝冲突）

在 v1 初稿中，声称“全程零内存拷贝”与“奇数步结束时将结果同步回 `buf_a`”存在矛盾（若输入是切片则必须拷贝，若拷贝则非零拷贝）。

v2 做出如下精确设计以 **同时守住 100% 零元素内存拷贝与直观易用性**：
1. **针对 `mut Vec<T>` 的 `ping_pong`（$O(1)$ 描述符交换，0 元素拷贝）**：
   - 当传入两个 `mut Vec<T>` 时，由于 `mut` 借用静态保证了调用点 `buf_a` 与 `buf_b` 均无任何外部存活视图（`A5`），若 `steps` 为奇数，在最后一步 Barrier 汇合后，运行时直接**交换 `buf_a` 与 `buf_b` 的 24B `Vec<T>` 头部描述符 `{ ptr, len, cap }`（仅 3 个寄存器交换，0 字节元素内存拷贝！）**，从而在完全零元素拷贝的前提下，100% 保证最终结果恒在 `buf_a` 中！
2. **针对切片 `mut []T` 的 `ping_pong_slices`（返回最终结果所在缓冲枚举，0 元素拷贝）**：
   - 当传入的是两个定长数组切片 `mut slice_a: []T, mut slice_b: []T`（切片本身不拥有缓冲，不能交换宿主指针）时，函数返回枚举 `PingPongLocation { InFirst, InSecond }`（偶数步返回 `InFirst`，奇数步返回 `InSecond`），同样 **100% 零元素内存拷贝**！

```jenny fragment
// 1. Vec<T> 版：奇数步末尾自动 O(1) 交换 24B Vec 头部，0 元素内存拷贝，最终结果恒在 buf_a！
pub fn ping_pong<T: Send + Sync>(
    steps: i64,
    mut buf_a: Vec<T>,
    mut buf_b: Vec<T>,
    step_fn: fn(step: i64, global_offset: i64, read_all: []T, mut write_tile: []T) -> void
) -> void ! ParallelError
    requires steps >= 0 else ParallelError.InvalidStepCount
    requires buf_a.len() == buf_b.len() else ParallelError.LengthMismatch

// 2. 切片版：不拷贝任何元素，返回最终结果位于 InFirst 还是 InSecond
pub enum PingPongLocation { InFirst, InSecond }

pub fn ping_pong_slices<T: Send + Sync>(
    steps: i64,
    mut slice_a: []T,
    mut slice_b: []T,
    step_fn: fn(step: i64, global_offset: i64, read_all: []T, mut write_tile: []T) -> void
) -> PingPongLocation ! ParallelError
    requires steps >= 0 else ParallelError.InvalidStepCount
    requires slice_a.len() == slice_b.len() else ParallelError.LengthMismatch
```

#### 3.3.4 原语三：单相位常用数据并行算子家族（回应评审 §7.3 第 3 条：收紧 `reduce` 约束）

在 `reduce` 中，因为初始单位元 `identity: R` 会被多个工作线程并发只读访问（或复制），故将 `R` 的约束从 `R: Send` 收紧为 **`R: TrivialCopy + Send + Sync`**（或提供按线程调用 `identity_fn: fn() -> R` 的 `reduce_with`）：

```jenny fragment
// 1. 并行原地逐元素修改
pub fn for_each_mut<T: Send>(mut xs: Vec<T>, f: fn(idx: i64, mut elem: T) -> void) -> void ! ParallelError

// 2. 并行映射生成新数组
pub fn map<T: Sync, U: Send>(xs: []T, f: fn(idx: i64, elem: T) -> U) -> Vec<U> ! ParallelError

// 3. 并行映射-结合律归约（R 要求 TrivialCopy + Send + Sync，保证多线程安全拷贝初始 identity）
pub fn reduce<T: Sync, R: TrivialCopy + Send + Sync>(
    xs: []T,
    identity: R,
    map_fn: fn(elem: T) -> R,
    combine_fn: fn(R, R) -> R
) -> R ! ParallelError

// 4. 并行原地排序
pub fn sort_by<T: Send>(mut xs: Vec<T>, cmp: fn(T, T) -> i64) -> void ! ParallelError
```

---

## 4. 完整代码示例与安全性推演

### 4.1 示例一：多相位并行算法（带同步点切换读写角色）

```jenny
import std.fiber.parallel as par

pub fn normalize_blocks(input: []f64, mut block_means: Vec<f64>, mut output: Vec<f64>) -> void ! par.ParallelError {
    val n: i64 = input.len()
    par.region(fn[input, mut block_means, mut output, copy n](mut r: par.ParRegion) -> void ! par.ParallelError {
        // ── 相位 1：全范围任意读 input[0..n]，分块独占写 block_means ──
        r.phase_mut(mut block_means, fn[input, copy n](wid: i64, off: i64, mut mean_tile: []f64) -> void {
            for i: i64 in 0..mean_tile.len() {
                val g: i64 = off + i
                mean_tile[i] = if g < n { input[g] * 0.5 } else { 0.0 }
            }
        })?
        // ▲ 同步点（Barrier）：此处所有线程已完成 block_means 写入，且 block_means 解除 MutBorrowed！

        // ── 相位 2：现在 block_means 变为全范围只读！任意线程可读整个 block_means，同时分块独占写 output ──
        val means_ro: []f64 = block_means.as_slice()
        r.phase_mut(mut output, fn[input, means_ro](wid: i64, off: i64, mut out_tile: []f64) -> void {
            val global_bias: f64 = if means_ro.len() > 0 { means_ro[0] } else { 0.0 }
            for i: i64 in 0..out_tile.len() {
                val g: i64 = off + i
                out_tile[i] = input[g] - global_bias
            }
        })?
    })?
    return
}
```

### 4.2 示例二：编译期拦截同相位读写重叠（反例推演）

```jenny fragment
// ❌ 反例：试图在同一个相位内既分块写 buf，又全范围偷读 buf
par.region(fn[mut buf](mut r: par.ParRegion) -> void ! par.ParallelError {
    val all_view: []f64 = buf.as_slice() // Origin = {buf}
    // ❌ 编译错误 E0202：buf 已被 all_view 借用冻结，不能同时作为 mut buf 传给 phase_mut！
    r.phase_mut(mut buf, fn[all_view](wid: i64, off: i64, mut tile: []f64) -> void {
        tile[0] = all_view[off - 1]
    })?
})
```

---

## 5. 受影响的规范与规划文件清单

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **L0 类型与借用规范** | [`docs/design/specs/core/01_types.md`](../reference/02_type_system.md)、[`core/02_ownership_and_borrowing.md`](../reference/08_ownership_and_borrowing.md) | 明确切片形参 `mut s: []T` 允许原地修改元素（`s[i] = v`），实参容器在调用期进入 `MutBorrowed`（`A3`），局部/返回切片视图保持只读；登记白盒不相交分块四条不变式 |
| **vNext 并发与数据并行规范** | [`docs/design/specs/next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) | • §4 规则 5.2：在保持全局 `[]T`/`str` 为 `¬Send ∧ ¬Sync` 的前提下，允许结构化并行闭包捕获点作为受控例外只读捕获 Origin 在作用域外的 `str` 与 `[]T`（`T: Sync`）；<br>• §7.1 `std.fiber.parallel`：展开 `ParRegion`、相位 Barrier 故障退出协议、`ping_pong`（$O(1)$ `Vec` 头交换）与 `reduce`（`R: TrivialCopy + Send + Sync`） |
| **全量实现规划** | [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) | 阶段 3 S3.3 纳入 `mut []T` 形参元素写检查与 `std.fiber.parallel` 原语的检查器及 `jrt` 验证 |

---

## 6. 待用户拍板的决策点（v2）

1. **决策点 Q1（调用期可变切片形参模式 `mut s: []T` + 白盒不相交分块四条公理）**：
   - 复用参数三态 `mut s: []T` 表达“调用期内独占可写的切片”，并按 §3.1.2 正式化白盒分块的 `Origin(tile) = {Param(tile)}` 非逃逸与先汇合后解冻规则——是否同意？
2. **决策点 Q2（保持全局 `Send`/`Sync` 表不变，仅在结构化并行闭包捕获点放行 `[]T`（`T: Sync`）与 `str` 只读捕获）**：
   - 在 `spawn_parallel` 与 `par.*` 闭包捕获点，只要切片 `Origin` 在并行作用域之外且元素满足 `Sync(T)`，允许只读捕获并全范围随机访问——是否同意？
3. **决策点 Q3（结构化相位边界消除分支不一致 Barrier + 故障/取消结构化退出协议 + `ping_pong` $O(1)$ `Vec` 头交换）**：
   - 采用 `ParRegion.phase_mut` 消除分支不一致 Barrier，由 §3.3.2 故障退出协议保证工作线程故障时唤醒并汇合全体线程后向上传播 `ParallelError.WorkerFaulted`，且 `ping_pong` 在奇数步结束时通过交换 24B `Vec<T>` 头部实现零元素拷贝——是否同意？

---

## 7. 历史独立评审记录（首轮，针对 v1 初稿，2026-10-30）

> 本节保留首轮对 v1 初稿的评审记录以备溯源；其中指出的问题均已在 v2（§2–§6）中逐条补齐与修正。

### 7.1 结论（针对 v1）

**整体方向最有可行性，建议补全故障协议和少量类型约束后有条件采纳。**

### 7.2 可以成立的核心设计（已在 v2 §3.1、§3.2 锁定）

在 `Origin` 位于作用域外、源容器全程冻结、作用域等待全部工作线程结束的条件下，允许结构化并行闭包只读捕获 `[]T`／`str` 是合理的受控例外。

应保持这是 **`spawn_parallel`／`par.*` 捕获点的例外**，不要把全局 `Sync([]T)` 改成真；现行 `Send`／`Sync` 封闭表仍可保持不变。

`mut []T` 只作为调用期参数模式，配合白盒分块，也能避免引入新的引用类型。

### 7.3 必须补齐的问题（已在 v2 §3.1.2、§3.3.2–§3.3.4 全部补齐）

1. **相位边界不能承诺消灭全部死锁**。它消除了分支内裸 Barrier 的 divergent barrier，但工作线程故障、取消或不返回时，其余线程仍可能等待。需要定义故障线程如何向 Barrier 报告“已退出”，其他线程如何取消并离开相位，Barrier 的 abandoned／faulted 状态，以及与 `ParallelError` 和域拆除的衔接。
2. **`ping_pong` 的零拷贝承诺与奇数步语义冲突**。奇数步后把结果“同步回 `buf_a`”需要复制或交换所有权，不可能同时保证全程零内存拷贝。应明确选择复制成本，或改成返回当前结果缓冲区。
3. **`reduce` 的约束不足**。`identity: R` 会被多个工作线程只读共享，但只有 `R: Send`。若采用共享只读身份值，应要求 `R: Send + Sync`，或另写每线程独立构造身份的协议。
4. **白盒分块规则需要正式化**。`mut dst` 如何生成多个 `mut tile`、tile 的 Origin、生命期、汇合点，以及禁止 tile 逃逸的规则，应写成内建原语规则，不能只靠“编译期保证”一句带过。

### 7.4 决策建议（针对 v1）

Q1–Q3 都可保留，但 Q3 的拍板结论应改成“消除分支不一致 Barrier；故障与取消由结构化退出协议保证”，不要承诺绝对无死锁。
