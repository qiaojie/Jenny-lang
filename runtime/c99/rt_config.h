#ifndef JENNY_RT_CONFIG_H
#define JENNY_RT_CONFIG_H

/* ============================================================================
 * runtime/c99/rt_config.h —— libjenny_rt v1 裁剪宏与跨平台抽象底座
 *
 * 依据：P-12 v2.1 §4（7 项物理裁剪宏）、P-01 v2.2（32/64 位字长参数化）
 * ============================================================================ */

#include <stdalign.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

/* 条件包含编译器生成的构建配置头（嵌套两层 #if 保障 -std=c11 跨编译器可移植） */
#if defined(JENNY_RT_USE_BUILD_CFG)
#  if defined(__has_include)
#    if __has_include("jenny_build_cfg.h")
#      include "jenny_build_cfg.h"
#    endif
#  endif
#endif

/* ---- 7 项物理裁剪宏默认值（P-12 v2.1 §4） ---- */
#ifndef JENNY_RT_SINGLE_THREADED
#  define JENNY_RT_SINGLE_THREADED 1
#endif

#ifndef JENNY_RT_ENABLE_FIBER
#  define JENNY_RT_ENABLE_FIBER 0
#endif

#ifndef JENNY_RT_ENABLE_FRAME_STACK
#  define JENNY_RT_ENABLE_FRAME_STACK 1
#endif

#ifndef JENNY_RT_ENABLE_ARENA
#  define JENNY_RT_ENABLE_ARENA 1
#endif

#ifndef JENNY_RT_ENABLE_HANDLE
#  define JENNY_RT_ENABLE_HANDLE 1
#endif

#define JN_GC_MODE_NONE            0
#define JN_GC_MODE_RC_ONLY_RELEASE 1
#define JN_GC_MODE_RC_ONLY_DEBUG   2
#define JN_GC_MODE_CYCLIC          3

#ifndef JENNY_RT_GC_MODE
#  define JENNY_RT_GC_MODE JN_GC_MODE_NONE
#endif

#ifndef JENNY_RT_AUDIT_GC
#  define JENNY_RT_AUDIT_GC 0
#endif

#ifndef JENNY_RT_GOLDEN_STREAM
#  define JENNY_RT_GOLDEN_STREAM 0
#endif

/* ---- 调试与确定性分配审计宏 ---- */
#ifndef JENNY_RT_AUDIT_ALLOC
#  define JENNY_RT_AUDIT_ALLOC 0
#endif

/* ---- C11 原子支持（仅当 JENNY_RT_SINGLE_THREADED == 0） ---- */
#if !JENNY_RT_SINGLE_THREADED
#  include <stdatomic.h>
#endif

/* ---- 指针字长判定（32 / 64 位） ---- */
#if UINTPTR_MAX == 0xFFFFFFFFu
#  define JN_PTR_BITS 32
#  define JN_PTR_BYTES 4
#else
#  define JN_PTR_BITS 64
#  define JN_PTR_BYTES 8
#endif

/* ---- 对齐、分支预测与属性宏 ---- */
#define JN_ALIGN8 _Alignas(8)
#define JN_NORETURN _Noreturn

#if defined(__GNUC__) || defined(__clang__)
#  define JN_LIKELY(x)   __builtin_expect(!!(x), 1)
#  define JN_UNLIKELY(x) __builtin_expect(!!(x), 0)
#else
#  define JN_LIKELY(x)   (x)
#  define JN_UNLIKELY(x) (x)
#endif

/* ---- 公共哨兵常量 ---- */
#define JN_IDX_NONE        ((uint32_t)0xFFFFFFFFu)
#define JN_DOMAIN_UNBOUND  ((uint64_t)0ULL)

/* ---- 零 UB 字节块操作守卫（避免 memcpy(dst, NULL, 0) 触发 UBSan） ---- */
#define JN_SAFE_MEMCPY(dst, src, n)  do { size_t _jn_n = (n); if (_jn_n > 0u) memcpy((dst), (src), _jn_n); } while (0)
#define JN_SAFE_MEMMOVE(dst, src, n) do { size_t _jn_n = (n); if (_jn_n > 0u) memmove((dst), (src), _jn_n); } while (0)

#endif /* JENNY_RT_CONFIG_H */
