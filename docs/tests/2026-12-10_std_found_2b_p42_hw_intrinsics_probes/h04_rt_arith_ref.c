/* H04：rt_core.h §7 RT-Arith 对独立朴素参考实现（逐位循环 + __int128）的穷举/随机网格对拍。
 * 同一源码分别在硬件路径与 -DJN_FORCE_PORTABLE_ARITH=1 路径、clang/gcc、-fsanitize=undefined 下编译运行。 */
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include "rt_core.h"

static unsigned long long fails = 0, checks = 0;
#define CK(c) do { checks++; if (!(c)) { if (fails < 20) fprintf(stderr, "FAIL line %d\n", __LINE__); fails++; } } while (0)

static uint64_t s = 0x9E3779B97F4A7C15ULL;
static uint64_t rnd(void) { s ^= s << 13; s ^= s >> 7; s ^= s << 17; return s; }
static uint64_t pick(int b) {
  uint64_t m = b == 64 ? ~0ULL : ((1ULL << b) - 1);
  switch (rnd() % 6) { case 0: return 0; case 1: return m; case 2: return 1; case 3: return m >> 1; case 4: return (m >> 1) + 1; default: return rnd() & m; }
}
static uint32_t r_clz(uint64_t v, int b) { uint32_t n = 0; for (int i = b - 1; i >= 0; i--) { if ((v >> i) & 1u) break; n++; } return n; }
static uint32_t r_ctz(uint64_t v, int b) { uint32_t n = 0; for (int i = 0; i < b; i++) { if ((v >> i) & 1u) break; n++; } return n; }
static uint32_t r_pop(uint64_t v) { uint32_t n = 0; while (v) { n += (uint32_t)(v & 1u); v >>= 1; } return n; }
static uint64_t r_rev(uint64_t v, int b) { uint64_t r = 0; for (int i = 0; i < b; i++) if ((v >> i) & 1u) r |= 1ULL << (b - 1 - i); return r; }
static uint64_t r_rotl(uint64_t v, uint32_t n, int b) { uint64_t m = b == 64 ? ~0ULL : ((1ULL << b) - 1); uint32_t k = n % (uint32_t)b; if (!k) return v & m; return ((v << k) | (v >> (b - k))) & m; }
static uint64_t r_bswap(uint64_t v, int b) { uint64_t r = 0; for (int i = 0; i < b / 8; i++) r |= ((v >> (8 * i)) & 0xFF) << (b - 8 - 8 * i); return r; }
typedef __int128 i128;
static int64_t sx(uint64_t v, int b) { if (b == 64) return (int64_t)v; uint64_t sign = 1ULL << (b - 1); return (int64_t)((v ^ sign)) - (int64_t)sign; }

#define UNARY(B, UT)                                                                    \
  static void unary##B(uint64_t v) {                                                    \
    UT x = (UT)v;                                                                       \
    CK(__jn_clz##B(x) == r_clz(x, B)); CK(__jn_ctz##B(x) == r_ctz(x, B));               \
    CK(__jn_bitreverse##B(x) == (UT)r_rev(x, B));                                       \
    CK((B == 64 ? __jn_popcount64(x) : __jn_popcount32((uint32_t)x)) == r_pop(x));      \
    uint32_t ns[] = {0, 1, 3, B - 1, B, B + 1, 63, 64, 100, 0xFFFFFFFFu};               \
    for (unsigned i = 0; i < sizeof ns / sizeof ns[0]; i++) {                           \
      CK(__jn_rotl##B(x, ns[i]) == (UT)r_rotl(x, ns[i], B));                            \
      CK(__jn_rotr##B(x, ns[i]) == (UT)r_rotl(x, (uint32_t)((B - (ns[i] % B)) % B), B)); \
    }                                                                                   \
  }
UNARY(8, uint8_t) UNARY(16, uint16_t) UNARY(32, uint32_t) UNARY(64, uint64_t)

#define BIN(B, UT, ST)                                                                  \
  static void bin##B(uint64_t a, uint64_t b) {                                          \
    UT ua = (UT)a, ub = (UT)b; ST sa = (ST)sx(ua, B), sb = (ST)sx(ub, B);                \
    i128 m = (B == 64) ? (((i128)1) << 64) : (((i128)1) << B);                          \
    i128 smin = -(((i128)1) << (B - 1)), smax = (((i128)1) << (B - 1)) - 1;            \
    UT ur; ST sr; i128 t;                                                               \
    t = (i128)ua + ub; CK(__jn_ovf_add_u##B(ua, ub, &ur) == (t >= m)); CK(ur == (UT)t); \
    t = (i128)ua - ub; CK(__jn_ovf_sub_u##B(ua, ub, &ur) == (t < 0)); CK(ur == (UT)t);  \
    { unsigned __int128 tu = (unsigned __int128)ua * ub; CK(__jn_ovf_mul_u##B(ua, ub, &ur) == ((tu >> B) != 0)); CK(ur == (UT)tu); } \
    t = (i128)sa + sb; CK(__jn_ovf_add_i##B(sa, sb, &sr) == (t < smin || t > smax)); CK((UT)sr == (UT)t); \
    t = (i128)sa - sb; CK(__jn_ovf_sub_i##B(sa, sb, &sr) == (t < smin || t > smax)); CK((UT)sr == (UT)t); \
    t = (i128)sa * sb; CK(__jn_ovf_mul_i##B(sa, sb, &sr) == (t < smin || t > smax)); CK((UT)sr == (UT)t); \
    for (int c = 0; c < 2; c++) {                                                       \
      t = (i128)ua + ub + c; CK(__jn_carrying_add_u##B(ua, ub, c, &ur) == (t >= m)); CK(ur == (UT)t); \
      t = (i128)ua - ub - c; CK(__jn_borrowing_sub_u##B(ua, ub, c, &ur) == (t < 0)); CK(ur == (UT)t); \
    }                                                                                   \
  }
BIN(8, uint8_t, int8_t) BIN(16, uint16_t, int16_t) BIN(32, uint32_t, int32_t) BIN(64, uint64_t, int64_t)

int main(void) {
  for (uint64_t v = 0; v < 256; v++) unary8(v);
  for (uint64_t v = 0; v < 65536; v++) { unary16(v); CK(__jn_bswap16((uint16_t)v) == (uint16_t)r_bswap(v, 16)); }
  for (uint64_t a = 0; a < 256; a++) for (uint64_t b = 0; b < 256; b++) bin8(a, b);
  for (int i = 0; i < 300000; i++) {
    unary32(pick(32)); unary64(pick(64)); bin16(pick(16), pick(16)); bin32(pick(32), pick(32)); bin64(pick(64), pick(64));
    uint64_t x = pick(64); CK(__jn_bswap32((uint32_t)x) == (uint32_t)r_bswap((uint32_t)x, 32)); CK(__jn_bswap64(x) == r_bswap(x, 64));
    uint64_t a = pick(64), b = pick(64), hi = 0; unsigned __int128 p = (unsigned __int128)a * b;
    uint64_t lo = __jn_u64_widening_mul(a, b, &hi); CK(lo == (uint64_t)p && hi == (uint64_t)(p >> 64));
  }
  printf("checks=%llu fails=%llu\n", checks, fails);
  return fails ? 1 : 0;
}
