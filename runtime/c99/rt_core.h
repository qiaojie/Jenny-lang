#ifndef JENNY_RT_CORE_H
#define JENNY_RT_CORE_H

/* ============================================================================
 * runtime/c99/rt_core.h —— Layer 0 核心底座（RT-01 / RT-02 / RT-03 / RT-04 / RT-12a）
 *
 * 依据：R02 §1.5/§3、R03 §2.2/§3.2、R04 §1-§2/§6、R15 §4、P-12 v2.1、P-40 v1.1、RT-Vol.1/02
 * ============================================================================ */

#include <setjmp.h>

#include "rt_config.h"
#include "rt_golden.h"

/* ============================================================================
 * 1. RT-03b：FaultCode 17 项全集、同步清理帧链与域上下文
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
    JN_FAULT_COUNT                       = 17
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

/* 2. Debug / @dynamic 字典传递模式十元组（R03 §3.2：槽 0..9） */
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
} jn_type_dict_t;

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
#else
_Static_assert(sizeof(jn_vtable_hdr_t) == 40, "jn_vtable_hdr_t 32-bit size 40");
_Static_assert(sizeof(jn_type_dict_t) == 56, "jn_type_dict_t 32-bit size 56");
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

#endif /* JENNY_RT_CORE_H */
