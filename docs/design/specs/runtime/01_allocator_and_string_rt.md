# 运行期设计 · 01：对齐分配器、字符串 RC 头与旁路帧栈运行时（Allocator, String & Frame Stack Runtime）

> **所属分卷**：`RT-Vol.1`（覆盖 `RT-01` 基础对齐分配器、`RT-02` 字符串与字面量池、`RT-05` 旁路可扩容帧栈）
> **状态**：草案 v1（2026-10-30）
> **关联语言规范**：[`../core/01_types.md`](../reference/02_type_system.md) §3、[`../next/07_stack_dynamic_alloc.md`](../reference/10_stack_dynamic_alloc.md)、[`../proposal/target_abi_and_32_64_layout_proposal.md`](../proposal/target_abi_and_32_64_layout_proposal.md)（P-01）、[`../proposal/string_encoding_ascii_tag_and_utf16_proposal.md`](../../archive/v0.2-working-specs/proposals/string_encoding_ascii_tag_and_utf16_proposal.md)（P-05）、[`../proposal/string_formatting_builder_and_literals_proposal.md`](../proposal/string_formatting_builder_and_literals_proposal.md)（P-06）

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
    _Atomic uint32_t rc;          // ptr - 8: 引用计数（静态池固定为 UINT32_MAX）
    _Atomic uint32_t hash_cache;  // ptr - 4: 32-bit FNV-1a 哈希缓存（0 表示尚未计算）
} jn_str_hdr_t;
```

### 2.2 原子引用计数与 `REFCOUNT_OVERFLOW` 撤回协议（对应 [`core/00`](../reference/06_memory_model_and_axioms.md) A16）

```c
#define JN_STR_RC_LIMIT ((uint32_t)0x7FFFFFFFu) // 预留高半区作为并发递增撤回余量

static inline void __jn_str_retain(const uint8_t* ptr, uintptr_t meta) {
    // 仅当 bit (W-2) is_rc == 1 时执行原子递增；0b00 字面量态直接跳过
    if ((meta & JN_STR_IS_RC_MASK) == 0) return;
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)(ptr - 8);
    uint32_t old_rc = atomic_fetch_add_explicit(&hdr->rc, 1u, memory_order_relaxed);
    if (__builtin_expect(old_rc >= JN_STR_RC_LIMIT, 0)) {
        // 撤回本次递增，防止回绕，并抛出可恢复级故障 REFCOUNT_OVERFLOW
        atomic_fetch_sub_explicit(&hdr->rc, 1u, memory_order_relaxed);
        __jn_fault_recoverable(JN_FAULT_REFCOUNT_OVERFLOW, "String rc overflow");
    }
}

static inline void __jn_str_release(uint8_t* ptr, uintptr_t meta) {
    if ((meta & JN_STR_IS_RC_MASK) == 0) return;
    jn_str_hdr_t* hdr = (jn_str_hdr_t*)(ptr - 8);
    if (atomic_fetch_sub_explicit(&hdr->rc, 1u, memory_order_release) == 1u) {
        atomic_thread_fence(memory_order_acquire);
        size_t byte_len = (size_t)(meta & JN_STR_LEN_MASK);
        __jn_free(hdr, 8u + byte_len, 8u);
    }
}
```

### 2.3 `StringBuf -> String` 的 $O(1)$ 零拷贝冻结实现

1. `StringBuf` 在分配底层缓冲区时，始终按 `8 + cap` 字节分配，并将 `buf.ptr` 指向 `(uint8_t*)raw_block + 8`；
2. 在 `buf.into_string(own self)` 时：
   * 若 `buf.len == 0`：释放 `raw_block`（若有）并返回静态空串 `{ ro_empty_ptr, meta = IS_ASCII_BIT }`；
   * 若 `buf.len > 0`：原地向 `buf.ptr - 8` 写入 `{ rc = 1, hash_cache = 0 }`，直接返回 `{ ptr = buf.ptr, meta = (buf.is_ascii << (W-1)) | IS_RC_BIT | buf.len }`，**零内存分配、零字节复制**！

### 2.4 动态字面量驻留池（Dynamic Literal Pool）

* 默认关闭（`g_dyn_lit_pool_enabled == false`），调用 `s.create_literal()` 直接返回 `err(StrError.DynamicLiteralPoolDisabled)`；
* 显式调用 `literal.enable_dynamic_pool()` 后，初始化全局并发读写锁分片哈希表（16 分片 `rwlock`），驻留块以永生标记 `rc = UINT32_MAX` 分配并预填非零 `hash_cache`，生命周期与进程同寿。

---

## 3. `RT-05`：旁路可扩容帧栈（Frame Stack `local_arena`，对应 [`next/07`](../reference/10_stack_dynamic_alloc.md)）

为支持 `new stack [n]T { fill: v }` 而不招致 OS 主调用栈溢出（Stack Overflow）：

1. **每执行载体（OS 线程或纤程）独立维护 `jn_frame_stack_t`**：
   * **64 位平台**：使用 `mmap(..., PROT_NONE)` / `VirtualAlloc(..., MEM_RESERVE)` 预留连续虚拟地址段（默认上限 `16 MiB`），维护当前水位 `top` 与已提交页水位 `committed`；当 `top + req > committed` 时按 `64 KiB` 步长按需提交物理页；
   * **32 位平台**：采用按需分配的分块链表（Chunked Stack Arena），单次或累计超上限触发致命故障 `STACK_ALLOC_FAILED`。
2. **函数退栈与异步挂起点回拨**：
   * 含有 `new stack` 的同步函数在入口执行 `uintptr_t __mark = __jn_stack_save()`，在所有 `return` / `raise` / 拆栈出口执行 `__jn_stack_restore(__mark)`；
   * 在 `async fn` 中，视图与 `new stack` 切片禁止跨越 `.await` 挂起点，编译器在进入 `.await` 前即插入 `__jn_stack_restore(__mark)` 回收本拍临时栈数组。
