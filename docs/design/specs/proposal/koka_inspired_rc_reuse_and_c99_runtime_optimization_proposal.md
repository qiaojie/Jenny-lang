# P-43：吸收 Koka Perceus/`kklib` 工程精髓的引用计数优化、原地缓冲区复用与 C99 运行时/构建加速提案

- **编号**：P-43
- **状态（2026-12-10 起草）**：📋 **`v1` 草案（2026-12-10），待独立评审与论证拍板**（含 `develop @ 39319877` 四组基线探针实测与 `P43-Q1`～`P43-Q6` 集中待裁定项；**拍板前不修改任何现行规范卷、真值源、编译器与运行期库**）
- **级别**：跨层演进与实现期优化提案（组件四与组件二前半属纯编译器后端/构建实现优化；组件一、二后半、三触及 [`RT-Vol.1`](../runtime/01_allocator_and_string_rt.md)/[`RT-Vol.4`](../runtime/04_gc_dual_mode_engine_rt.md) 运行期 ABI 及 [`P-06`](./string_formatting_builder_and_literals_proposal.md) `StringBuf` 双向衔接；组件五协同 [`P-41`](./user_formal_verification_proposal.md) 验证器管线；**0 新关键字、0 新语法产生式、0 新编译期诊断码、0 新运行期故障名、0 新存储构造器**）
- **优先级**：**P1（`v0.3` 标准库规模化构建加速、`String`/`gc` 内存效率提升与 `v0.4` 并发零原子税前置底座）**
- **建议实施阶段**：分 **Phase A（`v0.3` 纯工程先行，零规范改动）→ Phase B（`v0.3` `M0.3.1` 协同 [`P-06`](./string_formatting_builder_and_literals_proposal.md) 与 `RT-Vol.4` 对象头瘦身）→ Phase C（`v0.4` 协同 [`C01`](../candidate/01_concurrency_and_fiber.md) 并发与 [`P-41`](./user_formal_verification_proposal.md) 停机推导）** 三步渐进落地
- **关联规范与调研依据**：
  - 调研报告：[`docs/research/koka_language_survey.md`](../../../research/koka_language_survey.md)
  - 正式参考：[`R02` §3](../reference/02_type_system.md)、[`R04` §5.4](../reference/04_errors_and_effects.md)、[`R06` A10/A16](../reference/06_memory_model_and_axioms.md)、[`R08` §2–§3](../reference/08_ownership_and_borrowing.md)、[`R09`](../reference/09_views_and_origin.md)、[`R13` §4–§5](../reference/13_gc_and_managed_heap.md)、[`R17`](../reference/17_builtins_registry.md)
  - 运行期专卷与候选卷：[`RT-Vol.1` `v2.2`](../runtime/01_allocator_and_string_rt.md)、[`RT-Vol.4`](../runtime/04_gc_dual_mode_engine_rt.md)、[`C01`（并发与纤程）](../candidate/01_concurrency_and_fiber.md)、[`C02`（域边界与 FFI）](../candidate/02_domain_boundary_and_ffi.md)
  - 协同提案：[`P-01 v2.2`](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)、[`P-02 v3.2`](./c_ffi_and_domain_boundary_completion_proposal.md)、[`P-06 v2`](./string_formatting_builder_and_literals_proposal.md)、[`P-12 v2.2`](../../archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md)、[`P-30 v2`](./spin_metaprogramming_proposal.md)、[`P-41 v1`](./user_formal_verification_proposal.md)

---

## 1. 背景、动机、明确不借鉴边界与基线实测

### 1.1 问题背景与明确不借鉴边界（Non-Goals）

在对 Koka（`v3.2.9` / `3.3.0-dev`）编译器与 `kklib` C 运行时的源码级拆解（[`koka_language_survey.md`](../../../research/koka_language_survey.md)）中，我们确认两门语言处于截然不同的生态位，因此首先确立**三条绝不借鉴的负向红线**：

1. **绝不引入一般代数效应处理器（`ctl` / 多发恢复）与选择性单子化双路径**：Koka 为支持多发恢复被迫将局部 `var` 堆分配为带回滚钩子的引用单元，在非纯调用后插入 `if (kk_yielding(_ctx))` 分支并产生约 $2\times$ C 代码膨胀。Jenny 坚持 [`R04`](../reference/04_errors_and_effects.md)“16B 值错误返回 + 6 标签静态能力推导”的正交设计，100% 保留原生 C 栈帧与原地 `mut` 借用。
2. **绝不改用装箱多态（Boxed Polymorphism）或强引用持有型切片**：Jenny 坚持泛型单态化紧凑内存布局与 [`R09`](../reference/09_views_and_origin.md) `IsView` 零开销静态借用视图，彻底规避 Koka 在命令式数组 COW 静默 $O(n)$ 退化与小切片钉死宿主缓冲上的短板。
3. **绝不破坏 [`R08`](../reference/08_ownership_and_borrowing.md) 具副作用类型的块末 LIFO RAII 析构与 [`R13`](../reference/13_gc_and_managed_heap.md) BFS `destroy_queue` 确定性拆除顺序**：Koka 纯值无析构副作用，故可任意提前释放或用指针反转把释放顺序翻转为 DFS；Jenny 对含用户 `drop` 钩子、`handle(own)`、`BumpArena` 及带 `golden_stream` 审计契约的 `gc T` 必须 100% 守住既有析构时序。

在上述红线之内，对照 Jenny 当前 `M0.2.3` 刚完成验收的第一版 C99 后端与 `libjenny_rt v1` 真实代码，存在 **5 处可由 Koka Perceus / `kklib` 底层技术精准破局的性能与工程痛点**。

### 1.2 当前 `develop` 基线（`39319877`）四组实测证据

在当前 `develop` 基线（`39319877`）上对 [`runtime/c99/`](../../../../runtime/c99/) 与 [`compiler/src/backend/c99/`](../../../../compiler/src/backend/c99/) 进行探针编译与代码核查，实测结果如下：

1. **探针 B1（`String` 局部拥有绑定在隐式拷贝末次使用处的冗余 `retain + release` 对）**：
   - **测试代码**：`pub fn construct_from_local(prefix: str) -> Entry { val s: String = prefix.to_string(); return Entry { label: s, len: 4 } }` vs 显式消费 `take_own(own s)`。
   - **C99 生成码实测**：显式 `own s` 调用点已生成 `__fr.s1_s_alive = false;` 零 RC 移交；但因 `String` 属于 `SharedValue`（进入结构体字面量字段、局部重绑定、赋值等值拷贝位置无需写 `own`），[`emit_expr.ts`](../../../../compiler/src/backend/c99/emit_expr.ts) L260–L266 在 `sharedValueType == "yes"` 分支无条件先于 `sourceLocalAliveFlag` 移交逻辑发射：
     ```c
     jn_str_t __sret_10 = __fr.s1_s; __jn_str_retain(__sret_10);
     __stc_9.label = __sret_10;
     // ... 紧接着函数出口：
     if (__fr.s1_s_alive) { __fr.s1_s_alive = false; jn_dp_jn_str_t_...(&__fr.s1_s); } // __jn_str_release
     ```
     尽管 `__fr.s1_s` 此后再无任何读取且无借用视图存活，编译器仍发射一对紧邻对消的 `retain + release`，不仅白耗 RC 指令，更在中间窗口将唯一缓冲的 `rc` 虚抬至 `2`。
2. **探针 B2（`String.push_str` 唯一持有下无条件重分配 + `JENNY_RT_SINGLE_THREADED = 0` 全量原子税）**：
   - **C99 生成码实测**：`while i < n { acc.push_str("x"); i += 1 }`（[`emit_builtin.ts`](../../../../compiler/src/backend/c99/emit_builtin.ts) L980–L989）在循环内每次无条件生成 `__jn_str_concat(__psold, rhs)` + `__jn_str_release(__psold)`——哪怕 `acc` 的 `rc == 1`（唯一持有），每次追加都重新 `malloc` 新块、全量 `memcpy` 旧前缀并 `free` 旧块，$N$ 次追加发生 $N$ 次堆分配与 $O(N^2)$ 字节拷贝。
   - **FFI / 并发原子税核查**：据 [`RT-Vol.1` §2.1](../runtime/01_allocator_and_string_rt.md)，一旦构建图出现 [`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md) 的 `@export_c` / `extern("C") fn` 回调、`staticlib`/`cdylib` 或 `v0.4` 并发，`JENNY_RT_SINGLE_THREADED` 即强制置 `0`；此时 [`rt_core.c`](../../../../runtime/c99/rt_core.c) L837–L862 对**所有从未跨线程的纯局部 `String`** 也无条件执行 `atomic_fetch_add` / `atomic_fetch_sub(..., memory_order_release)` 总线原子指令。
3. **探针 B3（`jn_gc_hdr_t` 物理字节尺寸与实例级静态元数据冗余实测）**：
   - 使用本机 Clang 18.1.8 在 `JENNY_RT_GC_MODE = 1`（`RC_ONLY_RELEASE`）下实测 `sizeof(jn_gc_hdr_t)`：
     - **64 位目标**：**`40 字节`**（`rc:4 + type_idx:2 + alloc_info:1 + flags:1 + weak_entry_idx:4 + payload_offset:4 + total_alloc_size:8 + total_alloc_align:8 + queue_next:8`）；
     - **32 位目标（`--target=i686-pc-windows-msvc`）**：**`32 字节`**（含末尾 8B 对齐填充）。
   - 对于 16B 载荷的小型托管节点（如链表/树节点），64 位 Release 对象头开销占比高达 **71.4%（40B / 56B）**；其中 `payload_offset`、`total_alloc_size`、`total_alloc_align`（64 位共 **20B**）对同一 `type_idx` 实为编译期静态常量，却在每个运行期对象实例上重复存储。
4. **探针 B4（C99 编译驱动 `driver.ts` 重复构建覆写与零 `.o` 缓存实测）**：
   - 对单文件探针在一字未改的前提下连续两次执行 `node src/jenny.ts build --release --emit-c=<dir>`：第二次虽命中 `rtCache=hit`（`.jenny-cache/rt/<hash>/libjenny_rt.a`），但 [`driver.ts`](../../../../compiler/src/backend/c99/driver.ts) L306–L369 对 `jn_common.h`、`jn_common.c`、`jn_entry.c`、`mod_main.c` **全部无条件覆写刷新 `mtime`**（实测 `LastWriteTimeUtc` 递增），并串行对全部 3 个 `.c` TU 重新调用 `clang -c` 编译（单文件热重编耗时 **744～877 ms**，`.jenny-cache/` 下无 `obj/` 缓存）。当 `v0.3` 标准库 19 个模块合入后，每个测试二进制将面临 20+ 个 TU 的串行重复编译瓶颈。

---

## 2. A/B/C 三角取舍

1. **A（编码心智负担）**：**零增加（对 `P-41` 净降低）**。组件一至四对用户源码完全透明，程序员无需像 Koka 那样学习 `^` 借用前缀或 `fip` 配额注解，无需在 `SharedValue` `String` 构造处手写冗余 `own`，即可自动获得零原子局部快路径与末次使用移交；组件五为 [`P-41`](./user_formal_verification_proposal.md) 常规递归函数免除手写 `decreases` 负担。
2. **B（L0 形式化安全与双后端可观测确定性）**：**100% 守恒**。
   - 双模态 `String` RC 严格维持 [`R06` A16](../reference/06_memory_model_and_axioms.md) 的 `REFCOUNT_OVERFLOW` 可恢复撤回故障语义，并依托 Jenny L0 封闭的 `Send` 与 FFI 边界静态覆盖全部跨线程发布点；
   - 末次使用移交严格限定于 `DropEff = ∅` 且无 `golden_stream` 事件的纯值载体（`String` 及纯标量+`String` 无钩子结构体），绝不触碰任何含用户 `drop`、`gc`、`handle(own)`、`BumpArena` 的绑定；
   - `String` 原地 `realloc` 严格保持分配字节数 `== 8 + byte_len` 不变量，100% 通过 `JENNY_RT_AUDIT_ALLOC` `audit_record_free` 尺寸一致性门禁；
   - `jn_gc_hdr_t` 瘦身完整保留侵入式 `queue_next` BFS `destroy_queue`、[`R13` §4.2](../reference/13_gc_and_managed_heap.md) 异常拆除态与 `E50` 13 类黄金事件流逐事件同构。
3. **C（实现期零成本，性能指标遵循铁律 7 标为目标值待实测）**：
   - `JENNY_RT_SINGLE_THREADED = 0` 下线程局部 `String` 热路径 `retain`/`release` 目标降至 **0 条原子 RMW 指令**（目标值，待实测）；
   - `jn_gc_hdr_t` 64 位 Release 头体积由实测 `40B` 降至 **`24B`（缩减 40%，目标布局确定值，吞吐收益待实测）**；
   - 多模块增量 C99 构建在未改动标准库 TU 上的 `cc -c` 调用次数目标降至 **0 次（`.o` 缓存命中，编译加速比待实测）**。

---

## 3. 完整语义、运行期机制与 L0/L1 等价性推演

### 3.1 组件一（`RT-02` / `C01`）：`jn_str_hdr_t` 8B 头内双模态线程局部-共享引用计数

#### 1. 32 位 `rc` 状态空间划分（物理尺寸恒保 `sizeof(jn_str_hdr_t) == 8B`）

借鉴 Koka `kklib` 有符号单分支快路径思想，并适配 Jenny [`R06` A16](../reference/06_memory_model_and_axioms.md)“触顶抛可恢复 `REFCOUNT_OVERFLOW` 并撤回递增（不进入粘滞不朽态）”的硬公理，在 `JENNY_RT_SINGLE_THREADED == 0` 构建下将 32 位 `hdr->rc` 划分为互不相交的三个区间（`JENNY_RT_SINGLE_THREADED == 1` 构建维持现行无分支代码零改动）：

| `uint32_t rc` 位模式区间 | 宏常量与掩码 | 模态语义与真实持有引用数 $K$ | `__jn_str_retain` 行为 | `__jn_str_release` 行为 |
| :--- | :--- | :--- | :--- | :--- |
| **`0x00000001 .. 0x3FFFFFFF`** | `bit 31 == 0`<br>`JN_STR_LOCAL_LIMIT = 0x3FFFFFFFu` | **线程局部独占模态**（尚未跨越 `Send`/FFI 边界，仅创建线程可达；$K = \text{rc} \in [1, 2^{30}-1]$） | **非原子快路径**：若 `rc >= JN_STR_LOCAL_LIMIT` 抛 `REFCOUNT_OVERFLOW`（未修改 `rc`）；否则普通整数 `hdr->rc = rc + 1` | **非原子快路径**：若 `rc == 1` 直接 `__jn_free_at(hdr, 8 + len, 8)`；否则普通整数 `hdr->rc = rc - 1` |
| **`0x80000001 .. 0xBFFFFFFF`** | `bit 31 == 1` (`JN_STR_SHARED_BIT = 0x80000000u`)<br>`JN_STR_SHARED_LIMIT = 0xBFFFFFFFu` | **跨线程共享原子模态**（已发布至跨线程/FFI 边界；$K = \text{rc} \ \& \ \text{0x7FFFFFFFu} \in [1, 2^{30}-1]$） | **C11 原子路径**：`old = atomic_fetch_add(&rc, 1, relaxed)`；若 `old >= JN_STR_SHARED_LIMIT` 则 `atomic_fetch_sub(&rc, 1, relaxed)` 撤回并抛 `REFCOUNT_OVERFLOW` | **C11 原子路径**：`prev = atomic_fetch_sub(&rc, 1, release)`；若 `prev == (JN_STR_SHARED_BIT \| 1u)` 则 `acquire` 栅栏后 `__jn_free_at` |
| **`0xFFFFFFFF`** | `JN_STR_RC_IMMORTAL` | **静态不朽池 / 空串单例**（伴随 `meta.is_rc == 0` 提前短路，防御性兜底） | `meta.is_rc == 0` 首行返回（若直触头亦不增减） | `meta.is_rc == 0` 首行返回 |

- **并发溢出撤回余量充足性**：共享态上限 `0xBFFFFFFFu` 与静态常量 `0xFFFFFFFFu`（及 `bit 31` 下溢边界）之间留有 **`0x3FFFFFFF`（逾 10.7 亿个并发线程同时瞬时 `fetch_add`）** 的安全撤回缓冲带，任何现实机器线程数下绝无回绕风险。
- **单比较热路径分派**：将 `rc` 视为有符号 `int32_t` 时，线程局部态恒满足 `(int32_t)rc > 0`，共享态与静态不朽态恒满足 `(int32_t)rc < 0`！因此内联热路径只需单次符号位判断 `if (JN_LIKELY((int32_t)rc > 0))` 即可走纯寄存器非原子读写，将跨线程原子操作隔离在冷分支函数 `__jn_str_retain_shared` / `__jn_str_release_shared` 中。

#### 2. 跨线程发布晋升原语 `__jn_str_mark_shared` 与 L0 无数据竞争推演

```c
static inline void __jn_str_mark_shared(jn_str_t s) {
    if ((s.meta & JN_STR_IS_RC_MASK) == 0u) return;
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)((uint8_t*)s.ptr - 8u);
    uint32_t rc = atomic_load_explicit(&hdr->rc, memory_order_relaxed);
    if ((rc & JN_STR_SHARED_BIT) == 0u) {
        // 晋升前对象受 L0 Send 边界保护，仅当前线程持有全部 K = rc 个引用，零并发写者！
        atomic_store_explicit(&hdr->rc, rc | JN_STR_SHARED_BIT, memory_order_release);
    }
}
```

- **L0 无数据竞争纸面推演（为什么晋升点绝不需要 CAS 且绝无漏标）**：
  1. `String` 是无内部子指针的叶值（`scan_fsize = 0`），晋升开销严格为 **$O(1)$**（对含 `String` 字段的复合结构体/枚举/元组/容器 `T: Send`，编译器按布局静态合成或沿 `Vec<String>` 元素遍历调用 `__jn_str_mark_shared`）。
  2. 在 Jenny 内存模型（[`C01`](../candidate/01_concurrency_and_fiber.md) + [`P-02 v3.2`](./c_ffi_and_domain_boundary_completion_proposal.md)）中，一个在线程 $T_1$ 创建的线程局部 `String` 要被另一线程 $T_2$ 观察到，**充要路径**是经过以下封闭集合之一的跨线程发布边界：
     - ① 纤程/线程派发（`fiber.spawn` 跨线程工作池闭包捕获与参数）与 `Channel<T: Send>.send`；
     - ② 写入 `shared(mutex/rwlock)` 受保护宿主或 `P-08` `AtomicShared<T>` / 全局 `static`；
     - ③ 经 `@export_c` 返回值/`mut` 出参或 `extern("C") fn` 实参交给外部 C 代码（外部 C 可能跨 OS 线程传递）。
  3. **归纳不变量 $I_{\text{modal}}$**：*任意时刻，凡可被 $\ge 2$ 个 OS 线程到达的 `is_rc == 1` 字符串块，其 `hdr->rc` 的 `JN_STR_SHARED_BIT` 必为 `1`（且单调不可逆：直到 `prev == 0x80000001u` 唯一释放前绝不退回局部态）*。
     - **基例**：`__jn_str_alloc`（及 `StringBuf.into_string`）创建时仅当前线程持有栈值，满足 $I_{\text{modal}}$；
     - **局部步**：只要未触达上述三类边界，所有拷贝引用均停留在同一线程栈/单线程域（`arena`/`handle`/`gc` 均具 `DomainBound` 或经 `P-21` `Arena` 跨线程 `Send` 迁移时由迁移入口统一晋升），故 `(int32_t)rc > 0` 的非原子读写仅有唯一访问线程 $T_1$，C11 内存模型下 **0 数据竞争**；
     - **发布步**：在发布操作自身的 `release` 同步边（如 `Channel.send` 或锁释放）**之前**，由唯一持有线程（或已处于 `SHARED` 态下的幂等读检）执行 `__jn_str_mark_shared`：若原为局部态，因尚未发布，其他线程尚不可达该块，`T_1` 独占执行 `rc | JN_STR_SHARED_BIT`；随后经通道/锁的 *happens-before* 边，接收线程 $T_2$ 及原线程 $T_1$ 留存副本后续加载 `hdr->rc` 均必看到 `bit 31 == 1`，全部走原子 `fetch_add`/`fetch_sub`！`hash_cache` 维持 32 位 `relaxed` 原子幂等写入（确定性纯函数 `__jn_str_hash32_nonzero` 多线程竞算写同一非零值无害）。$\blacksquare$

---

### 3.2 组件二（C99 降级层 + `RT-02` / `P-06`）：`String` 精确末次使用移交与 `rc == 1` 原地缓冲区复用

#### 1. 严格受限的隐式拷贝末次使用移交（Last-Use Retain-Release Elision）

- **白名单准入条件（守恒 [`R08`](../reference/08_ownership_and_borrowing.md) LIFO 与 `E50` 黄金流）**：
  某局部拥有槽位 `x`（`CleanupBindingSlot.kind` 为 `"val" | "var" | "own_param" | "pattern_own" | "for_own"`）在隐式共享拷贝去向 $u$ 处允许将“`retain(x)` + 作用域出口 `release(x)`”对消为“直接移交 `x` 并置 `x_alive = false`”，**当且仅当同时满足**：
  1. **纯内存无观测析构类型**：`T` 为 `String`、`String?`，或所有字段递归仅由 `TrivialCopy` 与 `String`/`String?` 构成且**无自定义 `drop` 钩子**（`hasUserDrop == false ∧ ¬MayContainStrongGc`——显式排除 `gc T`，因 `gc` 的每次复制与释放在 `golden_stream` 中发射可观测的 `gc_retain(COPY)` 与 `gc_release` 事件！）；
  2. **支配出口且全后续路径死变量**：在函数内控制流图（CFG）上，从求值点 $u$ 到函数所有正常出口及异常/早退清理边（`?` / `raise` / `break` / `continue` / `return`）的任意路径上，`x`（及其任何子字段）均**不再被读取、借用或覆写前读取**，且 $u$ 不位于可能回绕重读 `x` 的循环体内（除非 `x` 本身声明于该循环体本轮块内）；
  3. **零活跃派生借用视图**：在求值点 $u$ 所在的整个外围语句完成前，不存在任何以 `Place(x)` 为 `Origin` 的活跃借用实参或局部视图（例如 `foo(s, s.as_str())` 同调用双实参中，左实参 `s` 求值时右实参 `s.as_str()` 借用了 `s`，此时**严禁**在左实参处提前移交 `s`，以免 `foo` 内部消费左实参导致右实参 `str` 视图在调用期内悬垂！）。

- **观测等价性证明**：由条件 1，释放 `String` 仅调用无副作用的 `__jn_free_at` 且不产生任何 `drop_event` / `gc_*` 事件；由条件 2 与 3，移交后接收方接管了原先由 `x` 持有的那 `1` 份引用计数（$\Delta \text{rc} = +1 - 1 = 0$），在 $u$ 之后到原块末之间没有任何观察者能读取 `x` 或其派生 `str` 视图，接收方析构时正常递减该引用计数。故对一切合法 Jenny 程序与 `E50` 黄金差分预言机而言，转换前后行为 **100% 不可区分**，同时使唯一持有的 `String` 在传入新宿主后保持 `rc == 1` 而非虚高的 `2`。

#### 2. `String.push_str` / `push_char` 唯一引用原地扩容与 `JENNY_RT_AUDIT_ALLOC` 精确尺寸守恒

在 [`rt_core.h`](../../../../runtime/c99/rt_core.h) / [`rt_core.c`](../../../../runtime/c99/rt_core.c) 新增运行期原语 `__jn_str_push_bytes_mut(jn_str_t* slot, const uint8_t* rhs_ptr, size_t rhs_len, bool rhs_is_ascii)`，供 C99 后端 `String.push_str` 与 `String.push_char` 直接调用：

1. 若 `rhs_len == 0`：直接返回（0 分配、保留原 `hash_cache`）。
2. 计算 `new_len = old_len + rhs_len`（越 `JN_STR_LEN_MASK` 或 `SIZE_MAX - 8u` 报可恢复 `BAD_LENGTH`，与 `__jn_str_concat` 一致），`new_ascii = old_ascii && rhs_is_ascii`。
3. **唯一引用原地 `realloc` 快路径**：
   当 `(slot->meta & JN_STR_IS_RC_MASK) != 0` 且 `hdr->rc == 1u`（在组件一双模态下自然蕴含 `bit 31 == 0` 线程局部唯一持有！）：
   - 调用 `uint8_t* raw = (uint8_t*)__jn_realloc_at(hdr, 8u + old_len, 8u + new_len, 8u, "rt_core:__jn_str_push_inplace");`
   - **审计尺寸 100% 守恒**：`__jn_realloc_at` 内部按精确旧长 `8u + old_len` 销账、按精确新长 `8u + new_len` 登账，与后续 `__jn_str_release` 传入的 `8u + jn_str_len(*slot)` **逐字节吻合**，绝不触发 `JENNY_RT_AUDIT_ALLOC` 的 `free layout mismatch`！
   - 当底层分配器（glibc / UCRT / `mimalloc`）当前尺寸类仍有余量或后继空闲块可合并时，`realloc` 原地返回同一地址，**免除旧前缀 `old_len` 字节的 `memcpy`**，仅执行 `memcpy(raw + 8u + old_len, rhs_ptr, rhs_len)`，并将 `((jn_str_hdr_t*)raw)->hash_cache = 0u` 清零失效旧哈希缓存，回写 `*slot`！
4. **共享或字面量慢路径（`!is_rc || rc != 1u`）**：回退至现行“分配 `8u + new_len` 新块 → 拷贝前后两段 → `__jn_str_release(old)` → 回写 `*slot`”（COW 写时复制）。

#### 3. 协同 [`P-06 v2`](./string_formatting_builder_and_literals_proposal.md) 的 `String → StringBuf` 反向 $O(1)$ 唯一接管（可选扩展，见 `P43-Q3`）

[`P-06 v2`](./string_formatting_builder_and_literals_proposal.md) 已设计 `StringBuf.into_string(own self) -> String` 的正向 $O(1)$ 零拷贝冻结（预留 `ptr - 8` 头）。依托本组件二的末次使用唯一性保持，建议在 `P-06` `StringBuf` 上对称提供关联构造函数 **`StringBuf.from_string(own s: String) -> StringBuf`**：
- 当 `s` 满足 `is_rc == 1` 且 `hdr->rc == 1u` 时：**0 分配、0 拷贝**直接接管 `raw = s.ptr - 8` 作为 `StringBuf` 缓冲区（`len = s.len(), cap = s.len()`），后续循环 `write_str` 走 `cap * 2` 严格摊还 $O(1)$ 扩容，结束时 `into_string()` 执行一次 `__jn_realloc_at(raw, 8 + cap, 8 + len, 8)` 收口对齐 `audit_record_free`；
- 当 `s` 为字面量或 `rc > 1` 共享态时：拷贝为独立 `StringBuf` 并 `__jn_str_release(s)`。

---

### 3.3 组件三（`RT-08`）：静态布局元数据下沉 `jn_gc_type_desc_t`，`jn_gc_hdr_t` 对象头瘦身 `40B → 24B`

#### 1. 元数据下沉与紧凑对象头设计

核查 [`rt_gc.h`](../../../../runtime/c99/rt_gc.h) L36–L73 与 [`rt_gc.c`](../../../../runtime/c99/rt_gc.c) L490–L560：当前每个托管类型（含单态化具体 `gc T` 与编译器生成的每个托管闭包环境结构体 `gc fn`）在 C99 后端均已注册唯一的 `type_idx` 指向静态只读表 `g_gc.type_table[type_idx]`。因此其 `payload_size` 与 `payload_align` 100% 由 `type_idx` 唯一静态决定！

- **扩展静态只读描述符 `jn_gc_type_desc_t`**（每类型仅 1 份 `.rodata` 常量，不随实例数增长）：
  ```c
  typedef struct jn_gc_type_desc {
      const char*         type_name;
      size_t              payload_size;   /* 新增：静态载荷字节数 */
      uint32_t            payload_align;  /* 新增：静态载荷对齐（2 的幂） */
      uint32_t            payload_offset; /* 新增：(sizeof(jn_gc_hdr_t) + align - 1) & ~(align - 1) */
      jn_gc_drop_fn       drop_fn;
      jn_gc_drop_fn       native_teardown_fn;
      uint32_t            teardown_field_count;
      jn_gc_drop_field_fn teardown_field_fn;
  #if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
      void (*trace_fn)(void* self, jn_gc_visit_fn visit);
      void (*detach_fn)(void* self, jn_gc_detach_slot_fn detach);
  #endif
  } jn_gc_type_desc_t;
  ```
- **瘦身后的 `jn_gc_hdr_t`（`MODE == 1` Release 下 64 位精确 `24B`、32 位精确 `16B`！）**：
  ```c
  typedef struct jn_gc_hdr {
      JN_ALIGN8 uint32_t rc;             /* [0..3]   强引用计数 */
      uint16_t           type_idx;       /* [4..5]   静态类型表下标（唯一决定 size/align/offset） */
      uint8_t            alloc_info;     /* [6]      JN_GC_ALLOC_INFO_IS_FN 等标志 */
      uint8_t            flags;          /* [7]      MARKED / HAS_WEAK / DEAD / ACCESSED */
      uint32_t           weak_entry_idx; /* [8..11]  按需弱引用侧表下标（无弱引用为 JN_IDX_NONE） */
      uint32_t           _reserved_pad;  /* [12..15] 64 位下对齐 queue_next；32 位下直接放 4B queue_next！ */
      struct jn_gc_hdr*  queue_next;     /* [16..23] (64位) / [12..15] (32位)：侵入式 destroy_queue / pending_free 链指针 */
  #if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_DEBUG
      struct jn_gc_hdr*  debug_prev;
      struct jn_gc_hdr*  debug_next;
      const char*        alloc_site;
  #endif
  #if JENNY_RT_GOLDEN_STREAM || JENNY_RT_AUDIT_GC
      JN_ALIGN8 uint64_t golden_id;
  #endif
  } jn_gc_hdr_t;
  ```
  *(注：在 32 位目标 `$P = 4$` 下，省去 `_reserved_pad` 后 `rc(4) + type_idx(2) + alloc_info(1) + flags(1) + weak_entry_idx(4) + queue_next(4) = 16B`，天然满足 8 字节倍数对齐 `_Static_assert(sizeof(jn_gc_hdr_t) % 8 == 0)`，较现行 `32B` **直接减半（-50%）**；64 位 Release 由 `40B` 降至 **`24B`（-40%）**！)*

- **物理释放地址还原（零精度损失）**：
  当 `pending_free` 排空释放对象 `hdr` 时，通过 `const jn_gc_type_desc_t* desc = gc_lookup_desc(hdr->type_idx);` $O(1)$ 取得 `payload_offset`、`total_size = desc->payload_offset + desc->payload_size` 与 `align = max(8, desc->payload_align)`，`base = (uint8_t*)payload - desc->payload_offset`，调用 `__jn_free_at(base, total_size, align, "rt_gc:obj")`——与 `JENNY_RT_AUDIT_ALLOC` 100% 精确对账，且 BFS `destroy_queue`、`R13 §4.2` 异常拆除与 `E50` 黄金流 **0 行为变更**。
  *(安全断言加固：`__jn_gc_alloc` 校验传入 `(payload_size, payload_align)` 与 `type_table[type_idx]` 静态登记值完全相等，不一致立即失败关闭 `abort()`。)*

---

### 3.4 组件四（C99 编译工具链 `driver.ts`）：免覆写守卫与 `.jenny-cache/obj/` 按 TU 原子缓存 + 并行编译

针对 [`compiler/src/backend/c99/driver.ts`](../../../../compiler/src/backend/c99/driver.ts)（严守 `E37` 零模块级可变状态与 `E43` 规则 7 仅依赖 `node:*` 及 `backend/c99`）：

1. **内容不变免覆写（`writeFileIfChanged`）**：在 `--emit-c=<dir>` 持久化落盘模式下，写入 `jenny_build_cfg.h`、`*.h`、`*.c` 前若目标文件已存在且字节内容完全相等，跳过 `writeFileSync`，保护下游外部构建系统或调试器的文件时间戳。
2. **按 TU 依赖闭包精确寻址的 `.jenny-cache/obj/` 进程安全缓存**：
   - 对每个待编译 C 单元 `u`（`jn_common.c`、`jn_entry.c`、`mod_<pkg>_<mod>.c`），计算确定性缓存键：
     $$H_{\text{obj}}(u) = \text{SHA256}\big(\text{ccVersionLine} \,\|\, \text{cflags} \,\|\, \text{rt.cacheHash} \,\|\, \text{buildCfgHeader} \,\|\, H(\text{included headers of } u) \,\|\, u.\text{content}\big)$$
   - 若 `.jenny-cache/obj/<H_obj>.o` 已存在：直接复用该路径进入最终一次链接步骤，**跳过 `cc -c` 子进程调用**；
   - 若未命中：借鉴 Koka `ccompile` 原子构建模式，先调用 `cc -c` 输出至同文件系统临时文件 `.jenny-cache/obj/.tmp-<pid>-<rand>.o`，编译成功后再 `renameSync` 原子上架（Windows 下若并发进程已先上架目标文件则捕获 `EEXIST`/`EPERM` 静默复用并删临时文件），彻底杜绝 `c99_diff` 多核并发池读到半截 `.o`！
3. **异步受控并发编译池（可选异步入口或批编译）**：对同次构建中缓存未命中的多个 `.c` TU（如首次冷编 19 个标准库模块），支持按 `Math.min(os.cpus().length, 8)` 并发派发 `cc -c` 子进程，链接命令输入 `objPaths` 严格保持原确定性模块拓扑序以保证产出的二进制符号布局确定一致。

---

### 3.5 组件五（协同 [`P-41`](./user_formal_verification_proposal.md) / [`P-30`](./spin_metaprogramming_proposal.md)）：零 SMT 字典序结构/数值递减停机自动推导

当 [`P-41`](./user_formal_verification_proposal.md) 验证器管线 `compiler/src/fv/` 处理未显式书写 `decreases` 子句的直接自递归 `@verify fn` 或 `spec fn` $f(p_1, \dots, p_k)$ 时，先运行零外部求解器依赖的轻量级静态推导器 `inferLexDecreases(fnDecl)`（借鉴 Koka `src/Core/Divergent.hs`）：

1. **单参关系提取（`Lt | Eq | Unknown`）**：
   - **枚举变体结构递减**：在 `match p_i` 的某分支 `Variant(b_1, ..., b_m)` 内，若宿主 `enum` 为非空归纳代数枚举，任何绑定子载荷 $b_j$（及其直接结构体字段投影）相对于 $p_i$ 记为严格减小 `Lt`，原 $p_i$ 记为 `Eq`；
   - **有界非负整数递减**：对整数形参 $p_i$，若当前控制流分支受支配前置守卫 `p_i > c`（$c \ge 0$，或无符号整数 `p_i > 0` / `p_i != 0`）保护，则实参表达式 `p_i - k`（常整数字面量 $k \ge 1$ 且无下溢）或 `p_i / d`（常整数字面量 $d \ge 2$）相对于 $p_i$ 记为 `Lt`，原 $p_i$ 记为 `Eq`。
2. **列排列字典序检验**：
   收集函数体内全部 $M$ 个自递归调用点的关系矩阵 $R \in \{\text{Lt}, \text{Eq}, \text{Unknown}\}^{M \times k}$。对有效候选列子集（限前 $\le 5$ 个可度量参数，$5! = 120$ 种排列，耗时 $< 0.1\text{ ms}$）搜索是否存在某个排列 $\pi = (i_1, \dots, i_r)$，使得对每个递归调用点 $m \in [1, M]$ 均存在 $t \in [1, r]$ 满足 $\forall s < t,\, R_{m, i_s} = \text{Eq}$ 且 $R_{m, i_t} = \text{Lt}$。
3. **无缝回退契约**：
   - 若找到唯一最短排列 $\pi$：自动合成对应 `decreases (p_{i_1}, ..., p_{i_r})` 度量送入 `P-41` VC 生成器（由后端 SMT/Lean 做最终独立核验，推导器自身不在可信计算基 TCB 内，绝无伪证风险！）；
   - 若为互递归或未能找到排列：保持 `P-41` 原规则，提示用户显式补写 `decreases` 子句。

---

## 4. 正反例与现行/落地后行为对照表

| # | 场景与代码形态 | 现状（`develop @ 39319877`：检查器 / `jrt` / C99） | 落地后（检查器 / `jrt` / C99） |
| :-: | :--- | :--- | :--- |
| **P1** | `JENNY_RT_SINGLE_THREADED = 0`（含 FFI 或 `v0.4` 并发）下，线程内局部创建、传参与销毁 `String` | 检查器通过；C99 每次拷贝与块末释放均执行 `_Atomic` `fetch_add` / `fetch_sub(release)` 总线原子指令 | 检查器与 `jrt` 不变；C99 命中 `(int32_t)rc > 0` 局部态，**全程 0 条原子 RMW 指令** |
| **P2** | `v0.4` 将含 `String` 的 `Entry` 经 `Channel.send(own e)` 跨线程发送后，收发两线程并发复制与释放同一底层 `String` | （`v0.4` 门禁内）按现行 `RT-Vol.1` 全量原子安全但全局背负原子税 | `send` 边界调用 `__jn_str_mark_shared` 置 `bit 31 = 1`；此后两线程均命中共享原子路径，ASan/TSan 0 竞争、精确归零释放 |
| **N1** | 局部态或共享态 `String` 循环增持触达 `JN_STR_LOCAL_LIMIT` / `JN_STR_SHARED_LIMIT` | 抛可恢复故障 `REFCOUNT_OVERFLOW` 并撤回递增（`R06` A16） | **严格保持一致**：局部态先判后增、共享态超限原子撤回，同抛可恢复 `REFCOUNT_OVERFLOW` |
| **P3** | `val s = prefix.to_string(); return Entry { label: s, len: 4 }`（`s` 末次隐式共享拷贝） | 检查器通过；C99 实测先 `__jn_str_retain`（`rc: 1→2`）再在函数出口 `__jn_str_release`（`rc: 2→1`） | 检查器与 `jrt` 不变；C99 静态证出 `s` 此后全路径死且无借用视图，置 `s_alive = false` 直接移交，**0 `retain` / 0 `release`，`Entry.label` 保持 `rc == 1`** |
| **N2** | **安全防线反例**：`foo(s, s.as_str())`（`s` 在调用后虽死，但同调用右实参借用了 `Place(s)`） | 检查器通过；C99 左实参若拷贝则 `retain`，调用返回后函数出口 `release(s)`，右实参 `str` 在 `foo` 期内始终有效 | **拒绝末次移交消去**（违背 §3.2 条件 3“零活跃派生借用视图”），保留原块末 `release(s)`，杜绝 `foo` 内提前释放左实参致右实参 UAF |
| **N3** | **黄金流守恒反例**：`val g = new gc Node { v: 1 }; return Wrap { node: g }`（`gc T` 属于 `SharedValue`） | `jrt` 与 C99 均发射 `gc_retain(COPY)` + 出口 `gc_release` 黄金事件（`E50` 对齐） | **显式豁免不消去**（§3.2 条件 1 排除 `MayContainStrongGc` 与一切 `hasUserDrop` 类型），`E50` 黄金事件序列 100% 不变 |
| **P4** | 唯一持有的 `var acc = "seed".to_string()` 在循环内连续调用 `acc.push_str("x")` | C99 每次均调用 `__jn_str_concat` 重新 `malloc` + 全前缀 `memcpy` + `free` 旧块 | C99 调用 `__jn_str_push_bytes_mut`：因 `rc == 1` 走 `__jn_realloc_at(hdr, 8+old, 8+new, 8)` 原地扩展并清 `hash_cache`，`JENNY_RT_AUDIT_ALLOC` 0 偏差 |
| **N4** | 共享持有的 `var a = "hi".to_string(); val b = a; a.push_str("!")` | `a` 变为 `"hi!"`，`b` 保持 `"hi"` 不被篡改 | `a.push_str` 检测到 `hdr->rc == 2 != 1`，走 COW 慢路径分配新块并将旧块 `rc` 减为 `1`，`b` 仍为 `"hi"` 零污染 |
| **P5** | 分配并成链释放 10,000 个 `gc ListNode`（含自定义 `drop` 与弱引用失效） | 64 位 Release 每节点对象头 `40B`（32 位 `32B`），经侵入式 `queue_next` BFS 析构 | 64 位 Release 每节点对象头 **`24B`**（32 位 **`16B`**），静态尺寸查 `type_table[type_idx]`，BFS `drop_event` 与 `weak_invalidate` 顺序逐字不变 |
| **P6** | 多模块工程仅修改 `app/main.jn` 1 行代码后重跑 `jenny build` / `jenny test` | 全部 `std` 与用户 `.c` TU 无条件覆写并串行重跑 `cc -c` | 未变模块 `.c`/`.h` 免覆写且 100% 命中 `.jenny-cache/obj/<sha256>.o`，仅编译 `mod_app_main.c` 1 个 TU 后直接链接 |

---

## 5. 落地触点清单

> 按 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 1 步逐项列出；**在各阶段经用户拍板前，下述文件均不改动**。

1. **运行期设计专卷与候选规范卷**（正式语言参考 `R01`–`R17` 零语义变更）：
   - [`docs/design/specs/runtime/01_allocator_and_string_rt.md`](../runtime/01_allocator_and_string_rt.md)（`RT-Vol.1` §2.1–§2.3）：更新 `JENNY_RT_SINGLE_THREADED == 0` 下的双模态 `rc` 编码规则、`__jn_str_mark_shared` 契约及 `__jn_str_push_bytes_mut` 原地 `realloc` 说明（随 Phase B / Phase C 对应切片同步）；
   - [`docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md`](../runtime/04_gc_dual_mode_engine_rt.md)（`RT-Vol.4`）：同步 `jn_gc_hdr_t` 24B/16B 紧凑头与 `jn_gc_type_desc_t` 静态尺寸字段（随 Phase B 同步）；
   - [`docs/design/specs/candidate/01_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) & [`P-02`](./c_ffi_and_domain_boundary_completion_proposal.md)（`RT-Vol.7`）：在跨线程 `Send` 发布与 C FFI 传出降级点登记 `__jn_str_mark_shared` 钩子（随 Phase C `v0.4` 同步）；
   - [`docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md`](./string_formatting_builder_and_literals_proposal.md)（`P-06`）：若 `P43-Q3` 选 A，在 `library/builtin/string.jni` `StringBuf` 中并入 `from_string(own s: String) -> StringBuf`（随 `P06-2` 同批跑 `builtin-sync` 更新 `R17` 与 `builtins*.gen.ts`）；
   - [`docs/design/specs/proposal/user_formal_verification_proposal.md`](./user_formal_verification_proposal.md)（`P-41`）：在验证器管线章节并入组件五默认 `decreases` 字典序合成规则。
2. **四大单一真值源与形式化预言机（`E42`）**：
   - `R14`（文法）、`R15`（诊断码与故障名）、`R16`（属性）：**0 改动**；
   - `library/builtin/*.jni` → `R17`：组件一、三、四、五 **0 改动**；仅当 `P43-Q3 = A` 新增 `StringBuf.from_string` 时随 `P-06` 更新 `string.jni` 并执行 `builtin-sync`；
   - `formal/` 与 `E42`（`f1_predicates.json`）：类型谓词与引用组合矩阵 **0 改动**，`E42` 零差异；`formal/tla/GcRcGuard.tla` 与 `GcTeardownK7.tla` 抽象状态机与对象头物理字节偏移正交，状态转移 100% 保持不变。
3. **C99 运行时（`runtime/c99/`）**：
   - [`runtime/c99/rt_core.h`](../../../../runtime/c99/rt_core.h)、[`runtime/c99/rt_core.c`](../../../../runtime/c99/rt_core.c)：实现双模态 `JN_STR_SHARED_BIT`、`__jn_str_mark_shared` 与 `__jn_str_push_bytes_mut`；
   - [`runtime/c99/rt_gc.h`](../../../../runtime/c99/rt_gc.h)、[`runtime/c99/rt_gc.c`](../../../../runtime/c99/rt_gc.c)：`jn_gc_type_desc_t` 增加 `payload_size`/`payload_align`/`payload_offset`，`jn_gc_hdr_t` 移除该三项实例冗余字段；
   - [`runtime/c99/tests/test_rt_core.c`](../../../../runtime/c99/tests/test_rt_core.c)、[`runtime/c99/tests/test_rt_gc.c`](../../../../runtime/c99/tests/test_rt_gc.c)：补齐 `E48` 纯 C 单测（32/64 位头尺寸断言、局部→共享并发压力测试、局部/共享双模态 `REFCOUNT_OVERFLOW` 撤回测试、`push_str` 唯一原地 vs 共享 COW + `JENNY_RT_AUDIT_ALLOC` 测试）。
4. **编译器后端与构建驱动（`compiler/src/`）**：
   - [`compiler/src/backend/lower/cleanup.ts`](../../../../compiler/src/backend/lower/cleanup.ts)（或独立 pass `backend/lower/str_last_use.ts`）+ [`compiler/src/backend/c99/emit_expr.ts`](../../../../compiler/src/backend/c99/emit_expr.ts)：计算纯值 `String` 局部槽位末次使用集合并在无活跃视图冲突时生成 `sourceLocalAliveFlag = false` 免 `retain` 移交；
   - [`compiler/src/backend/c99/emit_builtin.ts`](../../../../compiler/src/backend/c99/emit_builtin.ts)：将 `String.push_str` / `push_char` 切换至 `__jn_str_push_bytes_mut`；
   - [`compiler/src/backend/c99/emit_gc.ts`](../../../../compiler/src/backend/c99/emit_gc.ts) & [`compiler/src/backend/lower/gc_typeinfo.ts`](../../../../compiler/src/backend/lower/gc_typeinfo.ts)：向 `jn_gc_type_desc_t` 静态表发射 `sizeof` / `_Alignof` / 预计算 `payload_offset`；
   - [`compiler/src/backend/c99/driver.ts`](../../../../compiler/src/backend/c99/driver.ts)：实现 `writeFileIfChanged`、`.jenny-cache/obj/<sha256>.o` 原子缓存与多核并发 TU 编译池。

---

## 6. 分阶段实施拆分与依赖关系

为做到风险最小化、每一步收益独立可测且与当前 `v0.3` 波次排期零冲突，拆分为三个正交阶段：

| 阶段 | 建议切片代号 | 包含组件 | 前置依赖 | 是否触及规范卷 | 核心准出判据 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **Phase A**<br>*(`v0.3` 随时可并行插入)* | **`C99-Opt-1`** | **组件四**（`driver.ts` 免覆写 + `.jenny-cache/obj/` 原子缓存与并行 TU 编译）+ **组件二前半**（`String` 隐式拷贝末次使用移交） | 无（纯后端内部等价优化） | **否** | 多模块二次构建未变 TU 100% 命中 `.o` 缓存；探针 B1 消除冗余 `retain+release`；反例 N2/N3 守卫测试全绿；`c99_diff --full --sanitize` 零回归 |
| **Phase B**<br>*(`v0.3` `M0.3.1` 协同)* | **`C99-Opt-2`** | **组件二后半**（`__jn_str_push_bytes_mut` `rc == 1` 原地 `realloc` + 可选 `P-06` `StringBuf.from_string`）+ **组件三**（`jn_gc_hdr_t` `40B → 24B` / `32B → 16B`） | `P-06` 拍板（若含 `StringBuf.from_string`） | 仅同步 `RT-Vol.1` / `RT-Vol.4`（及可选 `P-06` `string.jni`） | `E48` 64/32 位 `_Static_assert` 锁定 `24B`/`16B`；`JENNY_RT_AUDIT_ALLOC` 活块与尺寸对账 0 误差；`E50` 黄金事件流 100% 逐字一致 |
| **Phase C**<br>*(`v0.4` 并发 / `P-41` 协同)* | **`RT-Conc-Str` / `FV-Term`** | **组件一**（`jn_str_hdr_t` 双模态局部-共享 RC 与 `Send`/FFI 晋升钩子）+ **组件五**（`P-41` 字典序 `decreases` 自动合成） | `P-02` C FFI 与 `v0.4` `C01` 并发通道开工 / `P-41` MVP 开工 | 同步 `RT-Vol.1`、`C01`、`P-41` | `JENNY_RT_SINGLE_THREADED = 0` 下局部 `String` 汇编级验证无 `lock xadd` / `ldadd`；多线程 `Channel` + TSan 压力测试与 `REFCOUNT_OVERFLOW` 撤回测试全绿 |

---

## 7. 回测反查（对照 [`regression_catalog.md`](../tests/regression_catalog.md)）

落地各切片时除运行 `node compiler/tools/regress.ts --full` 全 50 项套件外，按改动位置定向反查以下公理与专项门禁：

1. **公理 A16（引用计数溢出可恢复撤回，`R06` / 35 号语料 `A16-P1`、`A16-N1`）**：在 `E48` 纯 C 单测中同时覆盖局部态 `JN_STR_LOCAL_LIMIT` 与共享态 `JN_STR_SHARED_LIMIT` 边界触发 `REFCOUNT_OVERFLOW` 后的精确引用计数不变性与零泄漏回收。
2. **公理 A3 / A6（视图借用有效性与防悬垂，`R08`/`R09`）**：专项构造同调用双实参 `f(s, s.as_str())`、结构体嵌套 `String` 借用字段后移动另一拷贝、分支一死一活 φ-Join、`while` 循环跨迭代读取等留出探针，在 ASan 下验证组件二末次使用分析绝不提前释放仍有视图借用的 `String`，并在导出副本上故意注释掉“活跃视图冲突抑制条件”验证探针必定触发 ASan UAF 变红。
3. **公理 A10 / K7（`gc` 确定性拆除续点与故障隔离，`R13 §4.2` / `E46` GC 故障模糊算子 / `E50` `jrt ↔ C99` 黄金差分）**：验证 `jn_gc_hdr_t` 瘦身为 `24B`/`16B` 后，含高对齐字段（`align = 16/32`）的 `gc` 结构体、`gc fn` 闭包、弱引用饱和退役以及析构期抛错转拆除态在 64 位与真 32 位下全部通过 `E48`、`E49`、`E50` 与 `--sanitize=asan,ubsan,lsan`。
4. **编译器架构门禁（`E19` TypeScript `strict + erasableSyntaxOnly`、`E37` 零模块级可变状态、`E43` 导入方向守卫）**：确认 `driver.ts` `.o` 缓存与降级层新增分析函数无任何全局可变缓存（缓存仅落文件系统 `.jenny-cache/obj/` 并走进程安全原子重命名），严格遵守 `E37` 与 `E43` 规则 7。

---

## 8. 集中待裁定项（`P43-Q1`～`P43-Q6`）

请审阅以下 6 项设计边界（均给出推荐方案 **A**）：

1. **`P43-Q1`（排期与拆分策略）**：是否按 §6 拆分为 **Phase A（`v0.3` 纯工程零规范改动：TU `.o` 缓存 + `String` 末次使用移交）→ Phase B（`v0.3` `M0.3.1`：`push_str` 原地 `realloc` + `jn_gc_hdr_t` `40B→24B`）→ Phase C（`v0.4`：双模态并发 `String` RC + `P-41` 停机推导）** 三步推进？
   - **A（推荐）**：按 Phase A → B → C 三步推进，Phase A 不碰任何规范卷即可立刻为即将展开的 `v0.3` 19 模块标准库建设提速 C99 编译门禁。
   - **B**：仅采纳 `v0.3` 范围内的组件二、三、四，暂不将组件一与组件五写入本提案。
2. **`P43-Q2`（组件一双模态 `String` RC 在 C FFI 传出边界的保守晋升规则）**：当 `JENNY_RT_SINGLE_THREADED == 0` 且 `String`（或指向其缓冲区的裸指针，如 `P-02` 场景）跨越 `extern("C") fn` / `@export_c` 边界时，如何处置模态晋升？
   - **A（推荐，Fail-Closed 保守晋升）**：凡经 `@export_c` 返回/写出的 `String` 必调 `__jn_str_mark_shared`；纯只读瞬时借入 `extern("C") fn` 的字节指针（C 侧按 `P-02` 契约不得跨返回保留或调 `__jn_str_retain`）无需晋升，兼顾安全与 FFI 零额外写头开销。
   - **B**：只要模块含 `[ffi]`，该模块内构造的一切 `String` 默认直接初始化为 `JN_STR_SHARED_BIT` 原子态。
3. **`P43-Q3`（组件二与 [`P-06 v2`](./string_formatting_builder_and_literals_proposal.md) 的 `StringBuf.from_string(own s)` 联动）**：是否在 `P-06` `StringBuf` 中增补 `pub fn from_string(own s: String) -> StringBuf` 以构成 `String ↔ StringBuf` 唯一持有下的双向 $O(1)$ 零拷贝闭环？
   - **A（推荐）**：增补并入 `P-06`（`P06-2` 切片同批落地 `string.jni`），让“拿已有唯一 `String` 进 `StringBuf` 批量拼装再 `into_string()` 冻回”全程零拷贝。
   - **B**：暂不增补新 API，仅在底层做 `String.push_str` / `push_char` 的 `rc == 1` 原地 `__jn_realloc_at` 优化。
4. **`P43-Q4`（组件二末次使用移交的作用类型范围）**：Phase A 首版末次使用 `retain+release` 消除覆盖到哪一类 `SharedValue`？
   - **A（推荐）**：覆盖直接 `String` / `String?` 绑定，以及递归仅含 `TrivialCopy` + `String`/`String?` 且 `hasUserDrop == false` 的复合结构体/元组/枚举（显式排除一切含 `gc` 强引用或自定义 `drop` 的类型以 100% 守恒 `E50` 黄金流）。
   - **B**：首版仅限直接类型为 `String` / `String?` 的局部槽位，复合聚合留二期。
5. **`P43-Q5`（组件三 `jn_gc_hdr_t` 32 位与 64 位紧凑布局深度）**：64 位 Release 头压至 `24B`（32 位压至 `16B`）时，是否进一步将 `weak_entry_idx` 与死后才用的 `queue_next` 联合复用（`union`）以在 64 位下挑战 `16B`？
   - **A（推荐，稳健 `24B` / `16B`）**：**不复用** `weak_entry_idx` 与 `queue_next`（保持二者独立字段：64 位 `24B`、32 位 `16B`）。原因：保留独立字段结构最清晰，无析构期联合体状态切换心智负担，且已砍掉全部 20B 静态尺寸冗余（-40% / -50%）。
   - **B（激进 `16B`）**：因 [`R13` §4.2](../reference/13_gc_and_managed_heap.md) 规定 `rc == 0` 入 `destroy_queue` **之前** 已完成 `gc_weak_invalidate_hdr` 并将 `weak_entry_idx` 置 `JN_IDX_NONE`，生命期严格不重叠，可在 64 位下用 `union { uint32_t weak_entry_idx; struct jn_gc_hdr* queue_next; }` 将 64 位 Release 头进一步压至 **`16B`**（代价：`queue_next` 占 8B 使偏移 8..15 为该 `union`，总头 `8 + 8 = 16B`，但死后读 `weak_entry_idx` 必须先判 `JN_GC_FLAG_DEAD`）。
6. **`P43-Q6`（组件四 `.jenny-cache/obj/` 缓存淘汰上限）**：`.jenny-cache/obj/` 按内容哈希累积 `.o` 文件时，是否设置轻量级容量/数量软上限自动清理？
   - **A（推荐）**：设置默认软上限（如最近最少访问或超 2,000 个 `.o` / 512 MiB 时在构建收尾异步清理最旧条目，支持环境变量 `JENNY_OBJ_CACHE_MAX_MB` 覆盖），防止长期 `fuzz` / 变异测试撑满磁盘。
   - **B**：不做自动淘汰，仅提供 `jenny clean-cache` 手动清理子命令。
