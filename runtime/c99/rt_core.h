#ifndef JENNY_RT_CORE_H
#define JENNY_RT_CORE_H

/* ============================================================================
 * runtime/c99/rt_core.h —— Layer 0 核心底座（RT-01 / RT-02 / RT-03 / RT-04 / RT-12a / RT-Arith (P-42)）
 *
 * 依据：R02 §1.5/§3、R03 §2.2/§3.2、R04 §1-§2/§6、R15 §4、P-12 v2.1、P-40 v1.1、P-42 v1.1、RT-Vol.1/02
 * ============================================================================ */

#include <setjmp.h>

#include "rt_config.h"
#include "rt_golden.h"

/* ============================================================================
 * 1. RT-03b：FaultCode 18 项全集、同步清理帧链与域上下文
 * ============================================================================ */

/* 与 library/builtin/marker.jni FAULT_CODE_VARIANTS 严格按序 1:1 对应 */
typedef enum jn_fault_code {
    JN_FAULT_INTEGER_OVERFLOW            = 0,
    JN_FAULT_DIVIDE_BY_ZERO              = 1,
    JN_FAULT_INDEX_OUT_OF_BOUNDS         = 2,
    JN_FAULT_BAD_LENGTH                  = 3,
    JN_FAULT_CONTRACT_VIOLATION          = 4,
    JN_FAULT_REFCOUNT_OVERFLOW           = 5,
    JN_FAULT_OUT_OF_MEMORY               = 6,
    JN_FAULT_STACK_OVERFLOW              = 7,
    JN_FAULT_RUNTIME_BORROW_VIOLATION    = 8,
    JN_FAULT_BORROW_COUNT_OVERFLOW       = 9,
    JN_FAULT_ARENA_STALE_ACCESS          = 10,
    JN_FAULT_HANDLE_POOL_DESTROYING      = 11,
    JN_FAULT_HANDLE_DESTROY_WITH_LIVE_GUARD = 12,
    JN_FAULT_FAULT_DURING_TEARDOWN       = 13,
    JN_FAULT_DOMAIN_SEALED_ACCESS        = 14, /* v0.4 门控，v0.2/v0.3 不发射 */
    JN_FAULT_GC_CYCLE_LEAK_DETECTED      = 15,
    JN_FAULT_EXCLUSIVE_VIOLATION         = 16, /* 仅 jrt 预言机发射，C99 不发射 */
    JN_FAULT_FFI_BOUNDARY_FAULT          = 17, /* FFI 边界防火墙（FFI-4 启用发射） */
    JN_FAULT_FORMAT_ERROR_IN_MEMORY      = 18, /* P-06 v2.2：内存格式化入口收到 FmtError */
    JN_FAULT_COUNT                       = 19
} jn_fault_code_t;

typedef enum jn_fault_level {
    JN_FAULT_LEVEL_NONE        = 0,
    JN_FAULT_LEVEL_MINOR       = 1,
    JN_FAULT_LEVEL_RECOVERABLE = 2,
    JN_FAULT_LEVEL_FATAL       = 3
} jn_fault_level_t;

typedef struct jn_cleanup_frame {
    struct jn_cleanup_frame* prev;
    void (*cleanup_fn)(void* frame_ctx);
    void* frame_ctx;
} jn_cleanup_frame_t;

typedef struct jn_fault_record {
    jn_fault_code_t  code;
    jn_fault_code_t  escalated_from;
    jn_fault_level_t level;
    const char*      site;
    const char*      detail;
} jn_fault_record_t;

typedef struct jn_step_trap {
    struct jn_step_trap* prev;
    jmp_buf              env;
    jn_cleanup_frame_t*  saved_cleanup_top;
    jn_fault_record_t    caught;
} jn_step_trap_t;

typedef void (*jn_fatal_reset_hook_fn)(void);

typedef struct jn_domain_ctx {
    uint64_t               domain_id;
    jn_cleanup_frame_t*    cleanup_top;
    jn_step_trap_t*        step_trap_top;
    jn_fatal_reset_hook_fn fatal_reset_hook;
    uint32_t               in_teardown;
    bool                   fatal_diag_emitted;
    bool                   test_trap_active;
    jmp_buf*               test_trap_env;
#ifdef JENNY_RT_TEST_FATAL_TRAP
    bool                   fatal_trap_active;
    jmp_buf*               fatal_trap_env;
#endif
    bool                   strict_handles;
    bool                   strict_gc_cycles;
    size_t                 minor_count;
    jn_fault_code_t        last_minor_code;
    jn_fault_record_t      last_fault;
} jn_domain_ctx_t;

typedef void (*jn_telemetry_sink_fn)(const char* line, void* ctx);

const char*      __jn_fault_code_name(jn_fault_code_t code);
jn_fault_level_t __jn_fault_code_level(jn_fault_code_t code);
jn_domain_ctx_t* __jn_current_domain(void);

void __jn_cleanup_push(jn_cleanup_frame_t* frame);
void __jn_cleanup_pop(jn_cleanup_frame_t* frame);

void __jn_step_trap_push(jn_step_trap_t* trap);
void __jn_step_trap_pop(jn_step_trap_t* trap);
void __jn_set_fatal_reset_hook(jn_fatal_reset_hook_fn fn);

JN_NORETURN void __jn_fault_fatal(jn_fault_code_t code, const char* detail, const char* site);
JN_NORETURN void __jn_fault_recoverable(jn_fault_code_t code, const char* detail, const char* site);
void             __jn_fault_minor_record(jn_fault_code_t code, const char* detail, const char* site);
void             __jn_fault_minor(jn_fault_code_t code, const char* detail, const char* site);

JN_NORETURN void __jn_panic_oob(int64_t index, int64_t len, const char* site);
JN_NORETURN void __jn_panic_bad_length(int64_t len, const char* site);
JN_NORETURN void __jn_panic_arith(jn_fault_code_t code, const char* detail, const char* site);

/* RT-12a：契约违例单行 JSON 遥测（零裸地址），随后转可恢复 CONTRACT_VIOLATION */
void __jn_set_telemetry_sink(jn_telemetry_sink_fn fn, void* ctx);
JN_NORETURN void __jn_contract_fail(
    const char* kind,
    const char* module,
    const char* fn_name,
    const char* expr,
    const char* loc,
    const char* fix_recipe);

/* 单测域隔离可恢复故障锚点（P12-Q4） */
void __jn_test_trap_begin(jmp_buf* env);
void __jn_test_trap_end(void);
/* 多用例测试驱动域上下文复位（仅由 tests / all_fns 入口在相邻用例间调用，main 零引用） */
void __jn_domain_reset_for_next_test(bool strict_handles, bool strict_gc_cycles);

/* ============================================================================
 * 2. RT-01：基础对齐内存分配器与确定性活块审计
 * ============================================================================ */

void* __jn_alloc(size_t size, size_t align);
void* __jn_try_alloc(size_t size, size_t align);
void* __jn_realloc(void* ptr, size_t old_size, size_t new_size, size_t align);
void* __jn_try_realloc(void* ptr, size_t old_size, size_t new_size, size_t align);
void  __jn_free(void* ptr, size_t size, size_t align);

void* __jn_alloc_at(size_t size, size_t align, const char* site);
void* __jn_try_alloc_at(size_t size, size_t align, const char* site);
void* __jn_realloc_at(void* ptr, size_t old_size, size_t new_size, size_t align, const char* site);
void* __jn_try_realloc_at(void* ptr, size_t old_size, size_t new_size, size_t align, const char* site);
void  __jn_free_at(void* ptr, size_t size, size_t align, const char* site);

#if JENNY_RT_AUDIT_ALLOC
size_t __jn_audit_live_allocs(void);
size_t __jn_audit_live_bytes(void);
void   __jn_audit_dump_leaks(void);
#endif

/* ============================================================================
 * 3. RT-02：字符串头、P-40 32 位哈希、UTF-8 校验与动态字面量池
 * ============================================================================ */

#define JN_HASH32_BASIS ((uint32_t)0x811c9dc5u)
#define JN_HASH32_PRIME ((uint32_t)0x01000193u)
#define JN_HASH32_NULL  ((uint32_t)0xFFFFFFFFu)

#define JN_STR_RC_LIMIT    ((uint32_t)0x7FFFFFFFu)
#define JN_STR_RC_IMMORTAL ((uint32_t)0xFFFFFFFFu)

#define JN_STR_IS_ASCII_MASK ((uintptr_t)1u << (JN_PTR_BITS - 1))
#define JN_STR_IS_RC_MASK    ((uintptr_t)1u << (JN_PTR_BITS - 2))
#define JN_STR_LEN_MASK      (JN_STR_IS_RC_MASK - (uintptr_t)1u)

typedef struct jn_str_hdr {
#if JENNY_RT_SINGLE_THREADED
    JN_ALIGN8 uint32_t rc;
    uint32_t           hash_cache;
#else
    JN_ALIGN8 _Atomic uint32_t rc;
    _Atomic uint32_t           hash_cache;
#endif
} jn_str_hdr_t;

typedef struct jn_str {
    const uint8_t* ptr;
    uintptr_t      meta;
} jn_str_t;

_Static_assert(sizeof(jn_str_hdr_t) == 8, "jn_str_hdr_t must be 8 bytes");
_Static_assert(_Alignof(jn_str_hdr_t) == 8, "jn_str_hdr_t must be 8-byte aligned");
_Static_assert(sizeof(jn_str_t) == 2 * sizeof(void*), "jn_str_t must be 2P bytes");

static inline size_t jn_str_len(jn_str_t s) {
    return (size_t)(s.meta & JN_STR_LEN_MASK);
}

static inline bool jn_str_is_ascii(jn_str_t s) {
    return (s.meta & JN_STR_IS_ASCII_MASK) != 0u;
}

static inline bool jn_str_is_rc(jn_str_t s) {
    return (s.meta & JN_STR_IS_RC_MASK) != 0u;
}

/* 裸 FNV-1a-32（严禁终混，仅用于 R03 §2.2 typeid 与 R04 §1.1 ErrorCode64） */
uint32_t __jn_fnv1a32(const uint8_t* ptr, size_t len);
uint64_t __jn_error_code64(const char* norm_type_key, const char* variant_name);

/* P-40 v1.1 §3.2 全雪崩 32 位哈希原语 */
uint32_t __jn_fmix32(uint32_t h);
uint32_t __jn_hash_mix32(uint32_t seed, uint32_t word);
uint32_t __jn_str_hash32_finalize(uint32_t raw_fnv1a);
uint32_t __jn_str_hash32_nonzero(const uint8_t* ptr, size_t len);

/* 字符串操作 */
jn_str_t __jn_str_empty(void);
jn_str_t __jn_str_alloc(size_t len, bool is_ascii);
jn_str_t __jn_str_from_bytes_unchecked(const uint8_t* ptr, size_t len, bool is_ascii);
void     __jn_str_retain(jn_str_t s);
void     __jn_str_release(jn_str_t s);

/* 三形态分离哈希入口（str 视图绝不解引用 ptr - 8） */
uint32_t __jn_lit_hash(jn_str_t lit);
uint32_t __jn_string_hash(jn_str_t s);
uint32_t __jn_str_hash(jn_str_t view);

bool     __jn_str_eq(jn_str_t a, jn_str_t b);
jn_str_t __jn_str_concat(jn_str_t a, jn_str_t b);
jn_str_t __jn_str_to_string_f32(float v);

/* P-06 v2.2 §3.2 & RT-Vol.1 §2.3（关 G-62）：StringBuf（3P）可变 UTF-8 缓冲与收缩冻结 */
typedef struct jn_strbuf {
    uint8_t*  data;
    uintptr_t len_and_flags; /* [is_ascii:1 | 0:1 | byte_len:(W-2)] */
    intptr_t  cap;
} jn_strbuf_t;

_Static_assert(sizeof(jn_strbuf_t) == 3 * sizeof(void*), "jn_strbuf_t must be 3P bytes");

jn_strbuf_t __jn_strbuf_new(void);
jn_strbuf_t __jn_strbuf_with_capacity(int64_t cap);
jn_strbuf_t __jn_strbuf_from_str(jn_str_t s);
int64_t     __jn_strbuf_len(const jn_strbuf_t* sb);
int64_t     __jn_strbuf_cap(const jn_strbuf_t* sb);
bool        __jn_strbuf_is_empty(const jn_strbuf_t* sb);
jn_str_t    __jn_strbuf_as_str(const jn_strbuf_t* sb);
uint8_t     __jn_strbuf_byte_at(const jn_strbuf_t* sb, int64_t idx, const char* site);
bool        __jn_strbuf_is_char_boundary(const jn_strbuf_t* sb, int64_t idx);
void        __jn_strbuf_reserve(jn_strbuf_t* sb, int64_t additional);
void        __jn_strbuf_shrink_to_fit(jn_strbuf_t* sb);
void        __jn_strbuf_clear(jn_strbuf_t* sb);
bool        __jn_strbuf_truncate(jn_strbuf_t* sb, int64_t new_len);
void        __jn_strbuf_push_str(jn_strbuf_t* sb, jn_str_t s);
void        __jn_strbuf_push_char(jn_strbuf_t* sb, uint32_t cp);
jn_str_t    __jn_strbuf_to_string(const jn_strbuf_t* sb);
jn_str_t    __jn_strbuf_into_string(jn_strbuf_t sb);
jn_strbuf_t __jn_strbuf_clone(const jn_strbuf_t* sb);
void        __jn_strbuf_drop(jn_strbuf_t* sb);

/* RFC 3629 严格 UTF-8 校验、WHATWG 最大非法前缀替换与码点边界校验 */
bool     __jn_utf8_validate(const uint8_t* ptr, size_t len, bool* out_is_ascii);
bool     __jn_str_from_utf8(const uint8_t* ptr, size_t len, jn_str_t* out_str);
jn_str_t __jn_str_from_utf8_lossy(const uint8_t* ptr, size_t len);
bool     __jn_str_is_char_boundary(jn_str_t s, int64_t idx);

/* 动态字面量驻留池（默认关闭） */
void __jn_lit_enable_dynamic_pool(void);
bool __jn_lit_pool_is_enabled(void);
bool __jn_lit_get(const uint8_t* ptr, size_t len, jn_str_t* out_lit);
/* 返回 0 成功，-1 未开启（DynamicLiteralPoolDisabled），-2 非法 UTF-8（InvalidUtf8） */
int  __jn_lit_create(const uint8_t* ptr, size_t len, jn_str_t* out_lit);

/* ============================================================================
 * 4. RT-03a：16B 同构错误注册表与迭代析构 / format()
 * ============================================================================ */

typedef struct jn_error {
    JN_ALIGN8 uint64_t code;
    int64_t            payload;
} jn_error_t;

_Static_assert(sizeof(jn_error_t) == 16, "jn_error_t must be 16 bytes");
_Static_assert(_Alignof(jn_error_t) == 8, "jn_error_t must be 8-byte aligned");

typedef struct jn_error_variant_desc {
    uint64_t    code;
    const char* qualified_name;
    const char* declared_message;
    jn_str_t  (*custom_message_fn)(jn_error_t err);
    void      (*drop_payload_fn)(int64_t payload);
    bool      (*extract_parent_fn)(int64_t payload, jn_error_t* out_parent);
} jn_error_variant_desc_t;

void                           __jn_error_registry_set(const jn_error_variant_desc_t* entries, size_t count);
const jn_error_variant_desc_t* __jn_err_lookup(uint64_t code);
jn_str_t                       __jn_err_message(jn_error_t err);
jn_str_t                       __jn_err_format(jn_error_t err);
void                           __jn_err_drop(jn_error_t err);

/* ============================================================================
 * 5. RT-04：三族正交类型描述符（严格对齐 R03 §2.2 6 槽与 R03 §3.2 10 槽）
 * ============================================================================ */

typedef void (*jn_gc_visit_fn)(void* gc_obj);
typedef void (*jn_gc_detach_slot_fn)(void** gc_slot);

/* 1. dyn Trait / mut dyn Trait 虚表公共头（R03 §2.2：头 0..5 固定，6.. 为方法槽） */
typedef struct jn_vtable_hdr {
    JN_ALIGN8 uint64_t type_id;                                      /* 头 0 */
    void             (*drop_fn)(void* self);                         /* 头 1 */
    JN_ALIGN8 uint64_t size;                                         /* 头 2 */
    JN_ALIGN8 uint64_t align;                                        /* 头 3 */
    void             (*trace_fn)(void* self, jn_gc_visit_fn visit);  /* 头 4 */
    void             (*detach_fn)(void* self, jn_gc_detach_slot_fn detach); /* 头 5 */
} jn_vtable_hdr_t;

/* 2. Debug / @dynamic 字典传递模式十一元组（R03 §3.2：槽 0..10） */
typedef struct jn_type_dict {
    JN_ALIGN8 uint64_t type_id;                                      /* 槽 0 */
    JN_ALIGN8 uint64_t size;                                         /* 槽 1 */
    JN_ALIGN8 uint64_t align;                                        /* 槽 2 */
    void             (*copy_fn)(void* dst, const void* src);         /* 槽 3 */
    void             (*drop_fn)(void* self);                         /* 槽 4 */
    void             (*retain_fn)(void* self);                       /* 槽 5 */
    void             (*release_fn)(void* self);                      /* 槽 6 */
    void             (*trace_fn)(void* self, jn_gc_visit_fn visit);  /* 槽 7 */
    void             (*detach_fn)(void* self, jn_gc_detach_slot_fn detach); /* 槽 8 */
    bool               is_direct_gc;                                 /* 槽 9 */
    uint32_t           pred_mask;                                    /* 槽 10：10 项闭合内建谓词位掩码（bit 0..9） */
} jn_type_dict_t;

/* S3-Spin-2（R03 §3.2 / R19 §2.7）：JnTypeDict.pred_mask 10 项闭合内建谓词位号（bit 10..31 保留为 0） */
#define JN_PRED_MASK_TRIVIAL_COPY   (1u << 0)
#define JN_PRED_MASK_UNIQUE_MOVE    (1u << 1)
#define JN_PRED_MASK_SHARED_VALUE   (1u << 2)
#define JN_PRED_MASK_NEEDS_DROP     (1u << 3)
#define JN_PRED_MASK_GC_TRACE       (1u << 4)
#define JN_PRED_MASK_SEND           (1u << 5)
#define JN_PRED_MASK_SYNC           (1u << 6)
#define JN_PRED_MASK_ARENA_STORABLE (1u << 7)
#define JN_PRED_MASK_TREE_ONLY      (1u << 8)
#define JN_PRED_MASK_DOMAIN_BOUND   (1u << 9)

typedef struct jn_dyn {
    void*                  data_ptr;
    const jn_vtable_hdr_t* vtable;
} jn_dyn_t;

_Static_assert(_Alignof(jn_vtable_hdr_t) == 8, "jn_vtable_hdr_t align 8");
_Static_assert(_Alignof(jn_type_dict_t) == 8, "jn_type_dict_t align 8");
_Static_assert(sizeof(jn_dyn_t) == 2 * sizeof(void*), "jn_dyn_t must be 2P");
#if JN_PTR_BITS == 64
_Static_assert(sizeof(jn_vtable_hdr_t) == 48, "jn_vtable_hdr_t 64-bit size 48");
_Static_assert(sizeof(jn_type_dict_t) == 80, "jn_type_dict_t 64-bit size 80");
_Static_assert(offsetof(jn_type_dict_t, pred_mask) == 76, "jn_type_dict_t 64-bit pred_mask offset 76");
#else
_Static_assert(sizeof(jn_vtable_hdr_t) == 40, "jn_vtable_hdr_t 32-bit size 40");
_Static_assert(sizeof(jn_type_dict_t) == 56, "jn_type_dict_t 32-bit size 56");
_Static_assert(offsetof(jn_type_dict_t, pred_mask) == 52, "jn_type_dict_t 32-bit pred_mask offset 52");
#endif

/* ============================================================================
 * 6. 单测专用钩子（默认生产构建绝不导出）
 * ============================================================================ */
#ifdef JENNY_RT_TEST_FATAL_TRAP
void __jn_test_fatal_trap_begin_for_test(jmp_buf* env);
void __jn_test_fatal_trap_end_for_test(void);
void __jn_rt_core_reset_for_test(void);
void __jn_lit_pool_shutdown_for_test(void);
#  if JENNY_RT_AUDIT_ALLOC
void __jn_audit_reset_for_test(void);
#  endif
#endif

/* ============================================================================
 * 7. RT-Arith (P-42)：硬件位操作与溢出/进位/宽乘标量内建原语（唯一定义源）
 * ============================================================================ */

_Static_assert(sizeof(unsigned int) >= 4, "RT-Arith requires unsigned int >= 32 bits");
_Static_assert(sizeof(unsigned long long) >= 8, "RT-Arith requires unsigned long long >= 64 bits");

#if (defined(__GNUC__) || defined(__clang__)) && !defined(JN_FORCE_PORTABLE_ARITH)
#  define JN_HAVE_GNU_ARITH_BUILTINS 1
#else
#  define JN_HAVE_GNU_ARITH_BUILTINS 0
#endif

#if defined(__has_builtin) && !defined(JN_FORCE_PORTABLE_ARITH)
#  if __has_builtin(__builtin_bitreverse8) && __has_builtin(__builtin_bitreverse16) \
      && __has_builtin(__builtin_bitreverse32) && __has_builtin(__builtin_bitreverse64)
#    define JN_HAVE_BUILTIN_BITREVERSE 1
#  endif
#  if __has_builtin(__builtin_rotateleft8) && __has_builtin(__builtin_rotateleft16) \
      && __has_builtin(__builtin_rotateleft32) && __has_builtin(__builtin_rotateleft64) \
      && __has_builtin(__builtin_rotateright8) && __has_builtin(__builtin_rotateright16) \
      && __has_builtin(__builtin_rotateright32) && __has_builtin(__builtin_rotateright64)
#    define JN_HAVE_BUILTIN_ROTATE 1
#  endif
#endif
#ifndef JN_HAVE_BUILTIN_BITREVERSE
#  define JN_HAVE_BUILTIN_BITREVERSE 0
#endif
#ifndef JN_HAVE_BUILTIN_ROTATE
#  define JN_HAVE_BUILTIN_ROTATE 0
#endif

/* ---- 7.1 位计数：popcount / clz / ctz（v == 0 强制短路防 __builtin_clz/ctz UB） ---- */

static inline uint32_t __jn_popcount32(uint32_t v) {
#if JN_HAVE_GNU_ARITH_BUILTINS
    return (uint32_t)__builtin_popcount((unsigned int)v);
#else
    v = v - ((v >> 1u) & 0x55555555u);
    v = (v & 0x33333333u) + ((v >> 2u) & 0x33333333u);
    v = (v + (v >> 4u)) & 0x0F0F0F0Fu;
    return (v * 0x01010101u) >> 24u;
#endif
}

static inline uint32_t __jn_popcount64(uint64_t v) {
#if JN_HAVE_GNU_ARITH_BUILTINS
    return (uint32_t)__builtin_popcountll((unsigned long long)v);
#else
    return __jn_popcount32((uint32_t)v) + __jn_popcount32((uint32_t)(v >> 32u));
#endif
}

static inline uint32_t __jn_clz32(uint32_t v) {
    if (v == 0u) return 32u;
#if JN_HAVE_GNU_ARITH_BUILTINS
    return (uint32_t)__builtin_clz((unsigned int)v)
         - (uint32_t)(sizeof(unsigned int) * 8u - 32u);
#else
    uint32_t n = 0u;
    if ((v & 0xFFFF0000u) == 0u) { n += 16u; v <<= 16u; }
    if ((v & 0xFF000000u) == 0u) { n += 8u;  v <<= 8u;  }
    if ((v & 0xF0000000u) == 0u) { n += 4u;  v <<= 4u;  }
    if ((v & 0xC0000000u) == 0u) { n += 2u;  v <<= 2u;  }
    if ((v & 0x80000000u) == 0u) { n += 1u; }
    return n;
#endif
}

static inline uint32_t __jn_clz16(uint16_t v) {
    if (v == 0u) return 16u;
    return __jn_clz32((uint32_t)v) - 16u;
}

static inline uint32_t __jn_clz8(uint8_t v) {
    if (v == 0u) return 8u;
    return __jn_clz32((uint32_t)v) - 24u;
}

static inline uint32_t __jn_clz64(uint64_t v) {
    if (v == 0u) return 64u;
#if JN_HAVE_GNU_ARITH_BUILTINS
    return (uint32_t)__builtin_clzll((unsigned long long)v)
         - (uint32_t)(sizeof(unsigned long long) * 8u - 64u);
#else
    uint32_t hi = (uint32_t)(v >> 32u);
    if (hi != 0u) return __jn_clz32(hi);
    return 32u + __jn_clz32((uint32_t)v);
#endif
}

static inline uint32_t __jn_ctz32(uint32_t v) {
    if (v == 0u) return 32u;
#if JN_HAVE_GNU_ARITH_BUILTINS
    return (uint32_t)__builtin_ctz((unsigned int)v);
#else
    uint32_t n = 0u;
    if ((v & 0x0000FFFFu) == 0u) { n += 16u; v >>= 16u; }
    if ((v & 0x000000FFu) == 0u) { n += 8u;  v >>= 8u;  }
    if ((v & 0x0000000Fu) == 0u) { n += 4u;  v >>= 4u;  }
    if ((v & 0x00000003u) == 0u) { n += 2u;  v >>= 2u;  }
    if ((v & 0x00000001u) == 0u) { n += 1u; }
    return n;
#endif
}

static inline uint32_t __jn_ctz16(uint16_t v) {
    if (v == 0u) return 16u;
    return __jn_ctz32((uint32_t)v);
}

static inline uint32_t __jn_ctz8(uint8_t v) {
    if (v == 0u) return 8u;
    return __jn_ctz32((uint32_t)v);
}

static inline uint32_t __jn_ctz64(uint64_t v) {
    if (v == 0u) return 64u;
#if JN_HAVE_GNU_ARITH_BUILTINS
    return (uint32_t)__builtin_ctzll((unsigned long long)v);
#else
    uint32_t lo = (uint32_t)v;
    if (lo != 0u) return __jn_ctz32(lo);
    return 32u + __jn_ctz32((uint32_t)(v >> 32u));
#endif
}

/* ---- 7.2 字节交换 / 循环移位 / 位反转 ---- */

static inline uint16_t __jn_bswap16(uint16_t v) {
#if JN_HAVE_GNU_ARITH_BUILTINS
    return __builtin_bswap16(v);
#else
    return (uint16_t)(((uint32_t)(v & 0x00FFu) << 8u) | ((uint32_t)v >> 8u));
#endif
}

static inline uint32_t __jn_bswap32(uint32_t v) {
#if JN_HAVE_GNU_ARITH_BUILTINS
    return __builtin_bswap32(v);
#else
    return ((v & 0x000000FFu) << 24u)
         | ((v & 0x0000FF00u) << 8u)
         | ((v & 0x00FF0000u) >> 8u)
         | ((v & 0xFF000000u) >> 24u);
#endif
}

static inline uint64_t __jn_bswap64(uint64_t v) {
#if JN_HAVE_GNU_ARITH_BUILTINS
    return __builtin_bswap64(v);
#else
    return ((uint64_t)__jn_bswap32((uint32_t)v) << 32u)
         | (uint64_t)__jn_bswap32((uint32_t)(v >> 32u));
#endif
}

static inline uint8_t __jn_rotl8(uint8_t v, uint32_t n) {
    uint32_t k = n & 7u;
#if JN_HAVE_BUILTIN_ROTATE
    return __builtin_rotateleft8(v, (uint8_t)k);
#else
    return (uint8_t)(((uint32_t)v << k) | ((uint32_t)v >> ((8u - k) & 7u)));
#endif
}

static inline uint16_t __jn_rotl16(uint16_t v, uint32_t n) {
    uint32_t k = n & 15u;
#if JN_HAVE_BUILTIN_ROTATE
    return __builtin_rotateleft16(v, (uint16_t)k);
#else
    return (uint16_t)(((uint32_t)v << k) | ((uint32_t)v >> ((16u - k) & 15u)));
#endif
}

static inline uint32_t __jn_rotl32(uint32_t v, uint32_t n) {
    uint32_t k = n & 31u;
#if JN_HAVE_BUILTIN_ROTATE
    return __builtin_rotateleft32(v, k);
#else
    return (v << k) | (v >> ((32u - k) & 31u));
#endif
}

static inline uint64_t __jn_rotl64(uint64_t v, uint32_t n) {
    uint32_t k = n & 63u;
#if JN_HAVE_BUILTIN_ROTATE
    return __builtin_rotateleft64(v, (uint64_t)k);
#else
    return (v << k) | (v >> ((64u - k) & 63u));
#endif
}

static inline uint8_t __jn_rotr8(uint8_t v, uint32_t n) {
    uint32_t k = n & 7u;
#if JN_HAVE_BUILTIN_ROTATE
    return __builtin_rotateright8(v, (uint8_t)k);
#else
    return (uint8_t)(((uint32_t)v >> k) | ((uint32_t)v << ((8u - k) & 7u)));
#endif
}

static inline uint16_t __jn_rotr16(uint16_t v, uint32_t n) {
    uint32_t k = n & 15u;
#if JN_HAVE_BUILTIN_ROTATE
    return __builtin_rotateright16(v, (uint16_t)k);
#else
    return (uint16_t)(((uint32_t)v >> k) | ((uint32_t)v << ((16u - k) & 15u)));
#endif
}

static inline uint32_t __jn_rotr32(uint32_t v, uint32_t n) {
    uint32_t k = n & 31u;
#if JN_HAVE_BUILTIN_ROTATE
    return __builtin_rotateright32(v, k);
#else
    return (v >> k) | (v << ((32u - k) & 31u));
#endif
}

static inline uint64_t __jn_rotr64(uint64_t v, uint32_t n) {
    uint32_t k = n & 63u;
#if JN_HAVE_BUILTIN_ROTATE
    return __builtin_rotateright64(v, (uint64_t)k);
#else
    return (v >> k) | (v << ((64u - k) & 63u));
#endif
}

static inline uint8_t __jn_bitreverse8(uint8_t v) {
#if JN_HAVE_BUILTIN_BITREVERSE
    return __builtin_bitreverse8(v);
#else
    uint32_t x = (uint32_t)v;
    x = ((x & 0x55u) << 1u) | ((x & 0xAAu) >> 1u);
    x = ((x & 0x33u) << 2u) | ((x & 0xCCu) >> 2u);
    x = ((x & 0x0Fu) << 4u) | ((x & 0xF0u) >> 4u);
    return (uint8_t)x;
#endif
}

static inline uint16_t __jn_bitreverse16(uint16_t v) {
#if JN_HAVE_BUILTIN_BITREVERSE
    return __builtin_bitreverse16(v);
#else
    uint32_t x = (uint32_t)v;
    x = ((x & 0x5555u) << 1u) | ((x & 0xAAAAu) >> 1u);
    x = ((x & 0x3333u) << 2u) | ((x & 0xCCCCu) >> 2u);
    x = ((x & 0x0F0Fu) << 4u) | ((x & 0xF0F0u) >> 4u);
    return __jn_bswap16((uint16_t)x);
#endif
}

static inline uint32_t __jn_bitreverse32(uint32_t v) {
#if JN_HAVE_BUILTIN_BITREVERSE
    return __builtin_bitreverse32(v);
#else
    v = ((v & 0x55555555u) << 1u) | ((v & 0xAAAAAAAAu) >> 1u);
    v = ((v & 0x33333333u) << 2u) | ((v & 0xCCCCCCCCu) >> 2u);
    v = ((v & 0x0F0F0F0Fu) << 4u) | ((v & 0xF0F0F0F0u) >> 4u);
    return __jn_bswap32(v);
#endif
}

static inline uint64_t __jn_bitreverse64(uint64_t v) {
#if JN_HAVE_BUILTIN_BITREVERSE
    return __builtin_bitreverse64(v);
#else
    v = ((v & 0x5555555555555555ULL) << 1u) | ((v & 0xAAAAAAAAAAAAAAAAULL) >> 1u);
    v = ((v & 0x3333333333333333ULL) << 2u) | ((v & 0xCCCCCCCCCCCCCCCCULL) >> 2u);
    v = ((v & 0x0F0F0F0F0F0F0F0FULL) << 4u) | ((v & 0xF0F0F0F0F0F0F0F0ULL) >> 4u);
    return __jn_bswap64(v);
#endif
}

/* ---- 7.3 64×64→128 无符号宽乘（__int128 与 32×32→64 四乘拼装便携回退） ---- */

static inline uint64_t __jn_u64_widening_mul(uint64_t a, uint64_t b, uint64_t* out_hi) {
#if defined(__SIZEOF_INT128__) && !defined(JN_FORCE_PORTABLE_ARITH)
    __extension__ unsigned __int128 p =
        (__extension__ (unsigned __int128)a) * (__extension__ (unsigned __int128)b);
    *out_hi = (uint64_t)(p >> 64u);
    return (uint64_t)p;
#else
    uint64_t a_lo = (uint32_t)a;
    uint64_t a_hi = a >> 32u;
    uint64_t b_lo = (uint32_t)b;
    uint64_t b_hi = b >> 32u;

    uint64_t p0 = a_lo * b_lo;
    uint64_t p1 = a_lo * b_hi;
    uint64_t p2 = a_hi * b_lo;
    uint64_t p3 = a_hi * b_hi;

    uint64_t mid = (p0 >> 32u) + (uint32_t)p1 + (uint32_t)p2;
    *out_hi = p3 + (p1 >> 32u) + (p2 >> 32u) + (mid >> 32u);
    return (p0 & 0xFFFFFFFFULL) | (mid << 32u);
#endif
}

/* ---- 7.4 溢出判定原语（__builtin_*_overflow + 零 UB 便携回退，返回 true 表示溢出） ---- */

#if JN_HAVE_GNU_ARITH_BUILTINS

#define JN_DEF_OVF_ALL(SUF, CT)                                                   \
static inline bool __jn_ovf_add_##SUF(CT a, CT b, CT* out) {                      \
    return __builtin_add_overflow(a, b, out);                                     \
}                                                                                 \
static inline bool __jn_ovf_sub_##SUF(CT a, CT b, CT* out) {                      \
    return __builtin_sub_overflow(a, b, out);                                     \
}                                                                                 \
static inline bool __jn_ovf_mul_##SUF(CT a, CT b, CT* out) {                      \
    return __builtin_mul_overflow(a, b, out);                                     \
}

JN_DEF_OVF_ALL(u8,  uint8_t)
JN_DEF_OVF_ALL(u16, uint16_t)
JN_DEF_OVF_ALL(u32, uint32_t)
JN_DEF_OVF_ALL(u64, uint64_t)
JN_DEF_OVF_ALL(i8,  int8_t)
JN_DEF_OVF_ALL(i16, int16_t)
JN_DEF_OVF_ALL(i32, int32_t)
JN_DEF_OVF_ALL(i64, int64_t)

#undef JN_DEF_OVF_ALL

#else /* !JN_HAVE_GNU_ARITH_BUILTINS */

#define JN_DEF_OVF_U_NARROW(SUF, UT, UMAX)                                        \
static inline bool __jn_ovf_add_##SUF(UT a, UT b, UT* out) {                      \
    UT r = (UT)(a + b);                                                           \
    *out = r;                                                                     \
    return r < a;                                                                 \
}                                                                                 \
static inline bool __jn_ovf_sub_##SUF(UT a, UT b, UT* out) {                      \
    UT r = (UT)(a - b);                                                           \
    *out = r;                                                                     \
    return a < b;                                                                 \
}                                                                                 \
static inline bool __jn_ovf_mul_##SUF(UT a, UT b, UT* out) {                      \
    uint64_t p = (uint64_t)a * (uint64_t)b;                                       \
    *out = (UT)p;                                                                 \
    return p > (uint64_t)(UMAX);                                                  \
}

JN_DEF_OVF_U_NARROW(u8,  uint8_t,  UINT8_MAX)
JN_DEF_OVF_U_NARROW(u16, uint16_t, UINT16_MAX)
JN_DEF_OVF_U_NARROW(u32, uint32_t, UINT32_MAX)
#undef JN_DEF_OVF_U_NARROW

static inline bool __jn_ovf_add_u64(uint64_t a, uint64_t b, uint64_t* out) {
    uint64_t r = a + b;
    *out = r;
    return r < a;
}

static inline bool __jn_ovf_sub_u64(uint64_t a, uint64_t b, uint64_t* out) {
    uint64_t r = a - b;
    *out = r;
    return a < b;
}

static inline bool __jn_ovf_mul_u64(uint64_t a, uint64_t b, uint64_t* out) {
    uint64_t hi = 0u;
    *out = __jn_u64_widening_mul(a, b, &hi);
    return hi != 0u;
}

#define JN_DEF_OVF_S_NARROW(SUF, ST, UT, BITS, SMIN, SMAX)                        \
static inline bool __jn_ovf_add_##SUF(ST a, ST b, ST* out) {                      \
    UT ua = (UT)a;                                                                \
    UT ub = (UT)b;                                                                \
    UT ur = (UT)(ua + ub);                                                        \
    *out = (ST)ur;                                                                \
    return ((((uint32_t)(ua ^ ur) & (uint32_t)(ub ^ ur)) >> ((BITS) - 1u)) & 1u) != 0u; \
}                                                                                 \
static inline bool __jn_ovf_sub_##SUF(ST a, ST b, ST* out) {                      \
    UT ua = (UT)a;                                                                \
    UT ub = (UT)b;                                                                \
    UT ur = (UT)(ua - ub);                                                        \
    *out = (ST)ur;                                                                \
    return ((((uint32_t)(ua ^ ub) & (uint32_t)(ua ^ ur)) >> ((BITS) - 1u)) & 1u) != 0u; \
}                                                                                 \
static inline bool __jn_ovf_mul_##SUF(ST a, ST b, ST* out) {                      \
    int64_t p = (int64_t)a * (int64_t)b;                                          \
    *out = (ST)(UT)p;                                                             \
    return p < (int64_t)(SMIN) || p > (int64_t)(SMAX);                            \
}

JN_DEF_OVF_S_NARROW(i8,  int8_t,  uint8_t,  8u,  INT8_MIN,  INT8_MAX)
JN_DEF_OVF_S_NARROW(i16, int16_t, uint16_t, 16u, INT16_MIN, INT16_MAX)
JN_DEF_OVF_S_NARROW(i32, int32_t, uint32_t, 32u, INT32_MIN, INT32_MAX)
#undef JN_DEF_OVF_S_NARROW

static inline bool __jn_ovf_add_i64(int64_t a, int64_t b, int64_t* out) {
    uint64_t ua = (uint64_t)a;
    uint64_t ub = (uint64_t)b;
    uint64_t ur = ua + ub;
    *out = (int64_t)ur;
    return ((((ua ^ ur) & (ub ^ ur)) >> 63u) & 1u) != 0u;
}

static inline bool __jn_ovf_sub_i64(int64_t a, int64_t b, int64_t* out) {
    uint64_t ua = (uint64_t)a;
    uint64_t ub = (uint64_t)b;
    uint64_t ur = ua - ub;
    *out = (int64_t)ur;
    return ((((ua ^ ub) & (ua ^ ur)) >> 63u) & 1u) != 0u;
}

static inline bool __jn_ovf_mul_i64(int64_t a, int64_t b, int64_t* out) {
    uint64_t ua = (uint64_t)a;
    uint64_t ub = (uint64_t)b;
    *out = (int64_t)(ua * ub);
    if (a == 0 || b == 0) return false;
    bool neg = (a < 0) != (b < 0);
    uint64_t mag_a = (a < 0) ? ((uint64_t)0u - ua) : ua;
    uint64_t mag_b = (b < 0) ? ((uint64_t)0u - ub) : ub;
    uint64_t hi = 0u;
    uint64_t lo = __jn_u64_widening_mul(mag_a, mag_b, &hi);
    if (hi != 0u) return true;
    return neg ? (lo > 0x8000000000000000ULL) : (lo > 0x7FFFFFFFFFFFFFFFULL);
}

#endif /* JN_HAVE_GNU_ARITH_BUILTINS */

/* ---- 7.5 带进位加 / 带借位减（无符号全宽） ---- */

#define JN_DEF_CARRY_BORROW(SUF, UT)                                              \
static inline bool __jn_carrying_add_##SUF(UT a, UT b, bool carry, UT* out) {     \
    UT s1 = 0u;                                                                   \
    bool c1 = __jn_ovf_add_##SUF(a, b, &s1);                                      \
    bool c2 = __jn_ovf_add_##SUF(s1, (UT)(carry ? 1u : 0u), out);                 \
    return c1 || c2;                                                              \
}                                                                                 \
static inline bool __jn_borrowing_sub_##SUF(UT a, UT b, bool borrow, UT* out) {   \
    UT d1 = 0u;                                                                   \
    bool b1 = __jn_ovf_sub_##SUF(a, b, &d1);                                      \
    bool b2 = __jn_ovf_sub_##SUF(d1, (UT)(borrow ? 1u : 0u), out);                \
    return b1 || b2;                                                              \
}

JN_DEF_CARRY_BORROW(u8,  uint8_t)
JN_DEF_CARRY_BORROW(u16, uint16_t)
JN_DEF_CARRY_BORROW(u32, uint32_t)
JN_DEF_CARRY_BORROW(u64, uint64_t)
#undef JN_DEF_CARRY_BORROW

#endif /* JENNY_RT_CORE_H */
