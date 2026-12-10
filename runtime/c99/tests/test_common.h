#ifndef JENNY_RT_TEST_COMMON_H
#define JENNY_RT_TEST_COMMON_H

#include <setjmp.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "jn_rt.h"

static int g_test_passed = 0;
static int g_test_failed = 0;

#define JN_TEST_ASSERT(cond)                                                            \
    do {                                                                                \
        if (!(cond)) {                                                                  \
            fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond);             \
            g_test_failed++;                                                            \
            return;                                                                     \
        }                                                                               \
    } while (0)

#define JN_TEST_ASSERT_EQ_U32(actual, expected)                                         \
    do {                                                                                \
        uint32_t _a = (uint32_t)(actual);                                               \
        uint32_t _e = (uint32_t)(expected);                                             \
        if (_a != _e) {                                                                 \
            fprintf(stderr, "FAIL %s:%d: %s == 0x%08x, expected 0x%08x\n",              \
                    __FILE__, __LINE__, #actual, _a, _e);                               \
            g_test_failed++;                                                            \
            return;                                                                     \
        }                                                                               \
    } while (0)

#define JN_TEST_ASSERT_EQ_U64(actual, expected)                                         \
    do {                                                                                \
        uint64_t _a = (uint64_t)(actual);                                               \
        uint64_t _e = (uint64_t)(expected);                                             \
        if (_a != _e) {                                                                 \
            fprintf(stderr, "FAIL %s:%d: %s == 0x%016llx, expected 0x%016llx\n",        \
                    __FILE__, __LINE__, #actual,                                        \
                    (unsigned long long)_a, (unsigned long long)_e);                    \
            g_test_failed++;                                                            \
            return;                                                                     \
        }                                                                               \
    } while (0)

#define JN_TEST_ASSERT_EQ_SIZE(actual, expected)                                        \
    do {                                                                                \
        size_t _a = (size_t)(actual);                                                   \
        size_t _e = (size_t)(expected);                                                 \
        if (_a != _e) {                                                                 \
            fprintf(stderr, "FAIL %s:%d: %s == %zu, expected %zu\n",                    \
                    __FILE__, __LINE__, #actual, _a, _e);                               \
            g_test_failed++;                                                            \
            return;                                                                     \
        }                                                                               \
    } while (0)

#define JN_RUN_TEST(fn)                                                                 \
    do {                                                                                \
        int _before = g_test_failed;                                                    \
        fn();                                                                           \
        if (g_test_failed == _before) {                                                 \
            g_test_passed++;                                                            \
        } else {                                                                        \
            fprintf(stderr, "  in test %s\n", #fn);                                     \
        }                                                                               \
    } while (0)

#define JN_EXPECT_RECOVERABLE_FAULT(expected_code, stmt)                                \
    do {                                                                                \
        jmp_buf _env;                                                                   \
        volatile int _caught = 0;                                                       \
        __jn_test_trap_begin(&_env);                                                    \
        if (setjmp(_env) == 0) {                                                        \
            stmt;                                                                       \
        } else {                                                                        \
            _caught = 1;                                                                \
        }                                                                               \
        __jn_test_trap_end();                                                           \
        JN_TEST_ASSERT(_caught == 1);                                                   \
        JN_TEST_ASSERT(__jn_current_domain()->last_fault.level == JN_FAULT_LEVEL_RECOVERABLE); \
        JN_TEST_ASSERT(__jn_current_domain()->last_fault.code == (expected_code));      \
    } while (0)

#ifdef JENNY_RT_TEST_FATAL_TRAP
#define JN_EXPECT_FATAL_FAULT(expected_code, stmt)                                      \
    do {                                                                                \
        jmp_buf _fenv;                                                                  \
        volatile int _fcaught = 0;                                                      \
        __jn_test_fatal_trap_begin_for_test(&_fenv);                                    \
        if (setjmp(_fenv) == 0) {                                                       \
            stmt;                                                                       \
        } else {                                                                        \
            _fcaught = 1;                                                               \
        }                                                                               \
        __jn_test_fatal_trap_end_for_test();                                            \
        JN_TEST_ASSERT(_fcaught == 1);                                                  \
        JN_TEST_ASSERT(__jn_current_domain()->last_fault.level == JN_FAULT_LEVEL_FATAL); \
        JN_TEST_ASSERT(__jn_current_domain()->last_fault.code == (expected_code));      \
    } while (0)
#endif

static inline int jn_test_finish(const char* suite_name) {
#if JENNY_RT_AUDIT_ALLOC
    size_t live = __jn_audit_live_allocs();
    if (live != 0) {
        fprintf(stderr, "FAIL %s: live_allocs=%zu (expected 0)\n", suite_name, live);
        __jn_audit_dump_leaks();
        g_test_failed++;
    }
#endif
    printf("%s: %d passed, %d failed\n", suite_name, g_test_passed, g_test_failed);
    return g_test_failed == 0 ? 0 : 1;
}

#endif /* JENNY_RT_TEST_COMMON_H */
