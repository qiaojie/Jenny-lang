# 运行期设计 · 01：对齐分配器、字符串 RC 头与旁路帧栈运行时（Allocator, String & Frame Stack Runtime）

> **所属分卷**：`RT-Vol.1`（覆盖 `RT-01` 基础对齐分配器、`RT-02` 字符串与字面量池、`RT-05` 旁路可扩容帧栈）
> **状态**：✅ 已拍板冻结（`v2.2`，2026-12-07 随 [`P-40 v1.1`](../../archive/v0.2-landed-proposals/u32_hash_contract_proposal.md#81-拍板结论2026-12-07) 拍板同步修订——将 `RT-02` 字符串哈希原语升级为带 `__jn_fmix32` 缓存前终混的 `__jn_str_hash32_nonzero` 且公开返回 `uint32_t`；原 `v2.1` 于 2026-12-06 随 [`P-12 v2.1`](../../archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md#81-拍板结论2026-12-06) 整案拍板，现同步至 `P-12 v2.2`）
> **适用里程碑**：`v0.2` `M0.2.3`（`C99-1` 单线程同步 `libjenny_rt v1`；含外部 C 线程调入的 `v0.3` 构建与 `v0.4` 并发自动置 `JENNY_RT_SINGLE_THREADED = 0`）
> **关联语言规范**：[`R02` §3](../reference/02_type_system.md)、[`R10`](../reference/10_stack_dynamic_alloc.md)、[`R15` §4](../reference/15_diagnostics_registry.md)、[`P-01 v2.2`](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)、[`P-06`](../proposal/string_formatting_builder_and_literals_proposal.md)

---

## 1. `RT-01`：基础对齐内存分配器（Aligned Native Allocator）

### 1.1 C99 导出 ABI 原语

```c
// 不可恢复默认通道：分配失败立即调用 __jn_fault_fatal(JN_FAULT_OUT_OF_MEMORY, ...)
void* __jn_alloc(size_t size, size_t align);
void* __jn_realloc(void* ptr, size_t old_size, size_t new_size, size_t align);
void  __jn_free(void* ptr, size_t size, size_t align);

// 可恢复分配通道（服务 Vec.try_reserve / HashMap.try_reserve）：分配失败返回 NULL，不触发 abort
void* __jn_try_alloc(size_t size, size_t align);
void* __jn_try_realloc(void* ptr, size_t old_size, size_t new_size, size_t align);
```

### 1.2 核心设计不变量
1. **零字节分配防呆**：当 `size == 0` 时，`__jn_alloc` 不调用底层 OS 分配，直接返回对齐的哨兵悬空地址 `(void*)align`（非 `NULL`，保证空切片/空缓冲的 `ptr != NULL` 空位优化不变量！），`__jn_free` 遇到 `old_size == 0` 时为空操作。
2. **跨平台对齐保证**：
   * 当 `align <= sizeof(max_align_t)`（通常 8B 或 16B）时，直接走 `malloc` / `realloc` / `free`；
   * 当 `align > sizeof(max_align_t)`（如 SIMD `Simd8<f32>` 32B 或 `Simd16<f32>` 64B 对齐）时，POSIX 走 `aligned_alloc` / `posix_memalign`，Windows 走 `_aligned_malloc` / `_aligned_realloc` / `_aligned_free`。

---

## 2. `RT-02`：字符串与字面量池运行时（String & Literal Pool Runtime）

### 2.1 `ptr - 8` 前置头物理布局（32 位与 64 位统一）

无论目标平台是 64 位（$P = 8\text{B}$）还是 32 位（$P = 4\text{B}$），所有 `literal`（`.rodata` 静态池）与 `String` `0b01` 态（RC 堆块）的首字符地址 `ptr` 均**强制 8 字节对齐**，且 `ptr - 8` 处恒为 8 字节前置头 `jn_str_hdr_t`：

```c
typedef struct jn_str_hdr {
#if JENNY_RT_SINGLE_THREADED
    uint32_t rc;                  // ptr - 8: 纯单线程构建下对 R02 §3.2 原子语义的等价非原子实现（静态池固定为 UINT32_MAX）
    uint32_t hash_cache;          // ptr - 4: 非零全雪崩 32-bit 哈希缓存（FNV-1a 经 __jn_fmix32 终混，0 表示尚未计算，算得 0 归约为 1u）
#else
    _Atomic uint32_t rc;          // 出现 @export_c / extern("C") fn / staticlib / cdylib 或 v0.4 并发时编译器自动置 = 0 启用 C11 原子
    _Atomic uint32_t hash_cache;
#endif
} jn_str_hdr_t;
```

> **构建图自动判定规则（`P-12` `R-2 = A`）**：[`R02` §3.2](../reference/02_type_system.md) 定义 `String` 的 `rc` 为原子增减、`hash_cache` 为 relaxed 原子读写。仅当编译器静态判定全构建图为纯 Jenny `bin`/`test` 目标且不含任何 `@export_c`、`extern("C") fn` 回调、`jenny_rt_thread_enter` 或 `v0.4` 并发特性时，置 `JENNY_RT_SINGLE_THREADED = 1` 作为单线程不可观测等价优化；一旦出现任一跨线程调入入口，编译器自动强制置 `= 0`。

### 2.2 引用计数增减、`REFCOUNT_OVERFLOW` 撤回与缓存前 `fmix32` 非零哈希归一化（对齐 [`R02` §3.1/§3.2](../reference/02_type_system.md) 与 [`R06` A16](../reference/06_memory_model_and_axioms.md)）

```c
#define JN_STR_RC_LIMIT ((uint32_t)0x7FFFFFFFu) // 预留高半区作为并发递增撤回余量

static inline void __jn_str_retain(const uint8_t* ptr, uintptr_t meta) {
    // 仅当 bit (W-2) is_rc == 1 时执行递增；0b00 字面量态直接跳过
    if ((meta & JN_STR_IS_RC_MASK) == 0) return;
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)(ptr - 8);
#if JENNY_RT_SINGLE_THREADED
    if (__builtin_expect(hdr->rc >= JN_STR_RC_LIMIT, 0)) {
        __jn_fault_recoverable(JN_FAULT_REFCOUNT_OVERFLOW, "String rc overflow");
    }
    hdr->rc++;
#else
    uint32_t old_rc = atomic_fetch_add_explicit(&hdr->rc, 1u, memory_order_relaxed);
    if (__builtin_expect(old_rc >= JN_STR_RC_LIMIT, 0)) {
        // 撤回本次递增，防止回绕，并抛出可恢复级故障 REFCOUNT_OVERFLOW
        atomic_fetch_sub_explicit(&hdr->rc, 1u, memory_order_relaxed);
        __jn_fault_recoverable(JN_FAULT_REFCOUNT_OVERFLOW, "String rc overflow");
    }
#endif
}

static inline void __jn_str_release(uint8_t* ptr, uintptr_t meta) {
    if ((meta & JN_STR_IS_RC_MASK) == 0) return;
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)(ptr - 8);
#if JENNY_RT_SINGLE_THREADED
    if (--hdr->rc == 0u) {
        size_t byte_len = (size_t)(meta & JN_STR_LEN_MASK);
        __jn_free(hdr, 8u + byte_len, 8u);
    }
#else
    if (atomic_fetch_sub_explicit(&hdr->rc, 1u, memory_order_release) == 1u) {
        atomic_thread_fence(memory_order_acquire);
        size_t byte_len = (size_t)(meta & JN_STR_LEN_MASK);
        __jn_free(hdr, 8u + byte_len, 8u);
    }
#endif
}

// MurmurHash3 32 位终混器：uint32_t 上的严格双射（fmix32(0) == 0），5 条 32 位指令实现全位雪崩
static inline uint32_t __jn_fmix32(uint32_t h) {
    h ^= h >> 16;
    h *= 0x85ebca6bu;
    h ^= h >> 13;
    h *= 0xc2b2ae35u;
    h ^= h >> 16;
    return h;
}

// R02 §3.1/§3.2 跨形态哈希恒等（P-40 v1.1 方案 1a）：UTF-8 32 位 FNV-1a 经 __jn_fmix32 终混，算得 0 时归一化为 1u，公开直接返回 uint32_t
static inline uint32_t __jn_str_hash32_nonzero(const uint8_t* ptr, size_t len) {
    uint32_t h = 0x811c9dc5u;
    for (size_t i = 0; i < len; i++) {
        h ^= (uint32_t)ptr[i];
        h *= 0x01000193u;
    }
    h = __jn_fmix32(h);
    return h == 0u ? 1u : h;
}
```

### 2.3 `StringBuf -> String` 的尺寸对齐收缩冻结实现（随 `v0.3` [`P-06 v2.2`](../proposal/string_formatting_builder_and_literals_proposal.md) `P06-2` 落地，关闭 [`G-62`](../../../ledger/spec_gap_ledger.md#g-62)）

1. `StringBuf` 为 $3P$ 值类型（64 位 24B / 对齐 8B，32 位 12B / 对齐 4B：`{ data: uint8_t*, len_and_flags: uintptr_t, cap: jn_isize_t }`，其中 `len_and_flags` 编码 `[ is_ascii : 1 (bit W-1) | 0 : 1 | byte_len : W-2 ]`）；分配底层缓冲区时按 `8 + cap` 字节（`align = 8`）分配，`data` 指向 `(uint8_t*)raw_block + 8`；`cap == 0` 时 `data` 指向静态空串、不分配堆块。
2. 在 `buf.into_string(own self)` 时（严格闭合 §2.2 `__jn_str_release` 按 `8 + byte_len` 释放的尺寸契约，确保 `JENNY_RT_AUDIT_ALLOC=1` 与 C23 `free_sized` 100% 一致）：
   * 若 `byte_len == 0`：若 `cap > 0` 则按精确旧尺寸 `__jn_free(hdr, 8u + (size_t)cap, 8u)` 释放底层堆块，返回静态空串 `{ ro_empty_ptr, meta = JN_STR_IS_ASCII_MASK }`；
   * 若 `byte_len > 0` 且 `cap == byte_len`：$O(1)$ 原地零拷贝向 `data - 8` 写入 `{ rc = 1u, hash_cache = 0u }`，直接返回 `{ ptr = data, meta = (is_ascii << (W-1)) | JN_STR_IS_RC_MASK | byte_len }`；
   * 若 `byte_len > 0` 且 `cap > byte_len`：由实现强制先调用 `__jn_try_realloc(hdr, 8u + (size_t)cap, 8u + byte_len, 8u)` 将底层堆块收缩至精确 `8 + byte_len` 字节；若极罕见收缩返回 `NULL`，则回退精确分配 `__jn_alloc(8u + byte_len, 8u)`（失败触发致命级 `OUT_OF_MEMORY`）、拷贝 `byte_len` 字节并按 `8u + (size_t)cap` 释放旧块；随后写入 `{ rc = 1u, hash_cache = 0u }` 并返回 `0b01` RC 堆串。原 `StringBuf` 生命周期终结、不再触发析构。

### 2.4 动态字面量驻留池（Dynamic Literal Pool）

* 默认关闭（`g_dyn_lit_pool_enabled == false`），调用 `s.create_literal()` 直接返回 `err(StrError.DynamicLiteralPoolDisabled)`；`s.get_literal()` 只读探测返回 `null`；
* 显式调用 `literal.enable_dynamic_pool()` 后：`JENNY_RT_SINGLE_THREADED = 1` 下初始化单线程无锁开放寻址哈希表，`= 0`（含外部 C 线程调入入口的 `v0.3` 构建或 `v0.4` 并发）下切换为 16 分片锁哈希表；驻留块以永生标记 `rc = UINT32_MAX` 分配并预填非零全雪崩 `hash_cache`（`__jn_str_hash32_nonzero`），生命周期与进程同寿。

---

## 3. `RT-05`：旁路可扩容帧栈（Frame Stack `local_arena`，对齐 [`R10`](../reference/10_stack_dynamic_alloc.md) 与 `G-37` / `P-38`）

为支持 `new stack [n]T { fill: v } -> mut []T`（`P-38 Q1` 返回独占可变切片）而不招致 OS 主调用栈溢出（Stack Overflow）：

1. **尺寸合法性检查与物理分配故障严格分流（`G-37`，已废除旧 `STACK_ALLOC_FAILED`）**：
   * **第一步（始终开启的可恢复尺寸门禁 `BAD_LENGTH`）**：无论 Debug 还是 Release 构建，当 `n < 0`、超过单次分配上限或 `n * sizeof(T)` 发生算术溢出时，立即触发**可恢复级故障 `BAD_LENGTH`**（静态可证合法时由编译器省略检查）；
   * **第二步（底层内存分配与致命级 `OUT_OF_MEMORY`）**：
     - **64 位平台**：使用 `mmap(..., PROT_NONE)` / `VirtualAlloc(..., MEM_RESERVE)` 预留连续虚拟地址段（默认上限 `16 MiB`），按 `64 KiB` 步长按需提交物理页；
     - **32 位平台**：采用按需分配的分块链表（Chunked Stack Arena）；
     - 若底层虚拟页提交或块分配失败（含超出载体帧栈物理总配额），触发**致命级故障 `OUT_OF_MEMORY`**。
2. **函数退栈与异步挂起点回拨**：
   * 含有 `new stack` 的同步函数在入口执行 `uintptr_t __mark = __jn_stack_save()`，在全部正常 `return`、错误返回与清理帧拆栈出口执行 `__jn_stack_restore(__mark)`；
   * *（`v0.4` 并发衔接）* 在 `async fn` 中，视图与 `new stack` 切片禁止跨越 `.await` 挂起点，编译器在进入 `.await` 前插入 `__jn_stack_restore(__mark)` 回收本拍临时栈数组。
