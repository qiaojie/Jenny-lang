#!/usr/bin/env python3
"""Generates ext_pkg/holdout_math_mod.jni (acceptance line, T-20261215-s1-1-math-mod).

Every expected value is computed here with exact Python integers / decimals, never by calling the
Jenny library, so a swapped or mis-forwarded impl block cannot hide behind a self-comparison.

Usage: python3 gen_holdout.py > ext_pkg/holdout_math_mod.jni
"""
import math
import struct
from decimal import Decimal, getcontext
from fractions import Fraction

getcontext().prec = 80
out = []
w = out.append


def rng(t):
    bits = int(t[1:])
    return (-(1 << (bits - 1)), (1 << (bits - 1)) - 1) if t[0] == "i" else (0, (1 << bits) - 1)


def lit(t, v):
    lo, hi = rng(t)
    if v == lo and lo < 0:
        return f"{t}.MIN"
    if v == hi:
        return f"{t}.MAX"
    return f"{t} {{ {v} }}"


def opt(t, v):
    lo, hi = rng(t)
    return lit(t, v) if v is not None and lo <= v <= hi else "null"


def next_p2(n):
    p = 1
    while p < n:
        p *= 2
    return p


SIGNED = ["i8", "i16", "i32", "i64"]
UNSIGNED = ["u8", "u16", "u32", "u64"]


def int_tests():
    for t in SIGNED + UNSIGNED:
        lo, hi = rng(t)
        vals = [lo, -7, -1, 0, 4, 18, hi] if lo < 0 else [0, 1, 7, 12, 18, hi - 1, hi]
        w(f'test "H01 {t} IntMathExt against exact references" {{')
        for a in vals:
            for b in vals:
                w(f"  assert(({lit(t, a)}).midpoint({lit(t, b)}) == {lit(t, (a + b) // 2)})")
        bits = int(t[1:])
        pows = [(0, 0), (hi, 0), (hi, 1), (hi, 2), (3, 4), (2, bits - 2), (2, bits - 1), (2, bits), (1, 4000000000), (10, 2)]
        if lo < 0:
            pows += [(-2, bits - 1), (-2, bits), (-1, 4000000001), (lo, 1), (lo, 2), (-3, 3)]
        for base, e in pows:
            exact = base ** e if abs(base) > 1 else (1 if e == 0 else (base if e % 2 else base * base))
            w(f"  assert(({lit(t, base)}).checked_pow(u32 {{ {e} }}) == {opt(t, exact)})")
        for v in vals:
            for (a, b) in [(lo, hi), (4, 18), (lo, 4), (12, hi), (7, 7)] + ([(-7, -1)] if lo < 0 else []):
                w(f"  assert(({lit(t, v)}).clamp({lit(t, a)}, {lit(t, b)}) == {lit(t, min(max(v, a), b))})")
        w("}\n")

    for t in SIGNED:
        lo, hi = rng(t)
        vals = [lo, lo + 1, -12, -7, -1, 0, 4, 18, hi]
        w(f'test "H02 {t} SignedMathExt against exact references" {{')
        for a in vals:
            for b in vals:
                if b != 0:
                    r = a % abs(b)
                    q = (a - r) // b
                    if lo <= q <= hi:
                        w(f"  assert(({lit(t, a)}).div_euclid({lit(t, b)}) == {lit(t, q)})")
                    w(f"  assert(({lit(t, a)}).rem_euclid({lit(t, b)}) == {lit(t, r)})")
                w(f"  assert(({lit(t, a)}).gcd_signed({lit(t, b)}) == {opt(t, math.gcd(a, b))})")
        top = (hi + 1) // 2
        for n in [lo, -4, -1, 0, 1, 2, 3, 5, 64, 65, top - 1, top, top + 1, hi]:
            p2 = n > 0 and n & (n - 1) == 0
            w(f"  assert({'' if p2 else '!'}({lit(t, n)}).is_power_of_two())")
            w(f"  assert(({lit(t, n)}).next_power_of_two() == {opt(t, next_p2(n))})")
        w("}\n")

    for t in UNSIGNED:
        lo, hi = rng(t)
        vals = [0, 1, 7, 12, 18, 48, hi - 1, hi]
        w(f'test "H03 {t} UnsignedMathExt against exact references" {{')
        for a in vals:
            for b in vals:
                w(f"  assert(({lit(t, a)}).gcd({lit(t, b)}) == {lit(t, math.gcd(a, b))})")
                w(f"  assert(({lit(t, a)}).lcm({lit(t, b)}) == {opt(t, math.lcm(a, b))})")
        top = (hi + 1) // 2
        for n in [0, 1, 2, 3, 5, 64, 65, top - 1, top, top + 1, hi]:
            if n > 0:
                w(f"  assert(({lit(t, n)}).ilog2() == {n.bit_length() - 1})")
            p2 = n > 0 and n & (n - 1) == 0
            w(f"  assert({'' if p2 else '!'}({lit(t, n)}).is_power_of_two())")
            w(f"  assert(({lit(t, n)}).next_power_of_two() == {opt(t, next_p2(n))})")
        w("}\n")


def b64(x):
    return struct.unpack("<Q", struct.pack("<d", x))[0]


def b32(x):
    return struct.unpack("<I", struct.pack("<f", x))[0]


def f32_round(fr):
    """Correctly rounded binary32 of an exact Fraction (normal range only)."""
    e = math.floor(math.log2(fr)) - 23
    for k in (e - 1, e, e + 1):
        m = fr / Fraction(2) ** k
        if 2 ** 23 <= m < 2 ** 24:
            fl = m.numerator // m.denominator
            rem = m - fl
            if rem > Fraction(1, 2) or (rem == Fraction(1, 2) and fl % 2):
                fl += 1
            return float(fl * Fraction(2) ** k)
    raise ValueError(fr)


PI = Decimal("3.14159265358979323846264338327950288419716939937510582097494459230781640628620899")


def const_tests():
    two = Decimal(2)
    ln2, ln10 = two.ln(), Decimal(10).ln()
    table = {
        "PI": PI, "TAU": 2 * PI, "E": Decimal(1).exp(), "SQRT_2": two.sqrt(),
        "FRAC_1_SQRT_2": 1 / two.sqrt(), "FRAC_PI_2": PI / 2, "FRAC_PI_4": PI / 4,
        "LN_2": ln2, "LN_10": ln10, "LOG2_E": 1 / ln2, "LOG10_E": 1 / ln10,
    }
    w('test "H04 all 22 constants are the correctly rounded binary64 / binary32 values" {')
    for n, v in table.items():
        w(f"  assert({n}.to_bits() == u64 {{ {b64(float(v))} }})")
    for n, v in table.items():
        w(f"  assert({n}_F32.to_bits() == u32 {{ {b32(f32_round(Fraction(v)))} }})")
    w("}\n")
    return list(table) + [n + "_F32" for n in table]


consts = []
int_tests()
consts = const_tests()
body = "\n".join(out)

HEAD = """# `std.math` facade independent holdout probes (acceptance line, T-20261215-s1-1-math-mod)

Generated by `gen_holdout.py`; do not edit by hand. Expected integer results and constant bit patterns come from exact Python arithmetic, not from the library:
- `H01` / `H02` / `H03`: `IntMathExt` on 8 integer types, `SignedMathExt` on 4, `UnsignedMathExt` on 4, including `T.MIN` / `T.MAX`;
- `H04`: all 22 constants, bit for bit;
- `H05`: `isize` / `usize` through the transparent aliases, written to hold on 32-bit and 64-bit targets;
- `H06`: `FloatMathExt` on `f64` and `f32`: exact values, special values, and bit equality with the matching free function;
- `H07`: coexistence with the built-in scalar methods (`abs`, `sqrt`, `clamp`, `sin`, `checked_mul`, ...);
- `H08`: constant receivers, chained calls, struct-field aliasing, receiver and arguments evaluated exactly once;
- `H09`: generic dispatch through the extension-trait bounds.
"""

FREE = ("div_euclid, rem_euclid, gcd, gcd_signed, lcm, midpoint, checked_pow, ilog2, is_power_of_two, next_power_of_two, "
        "is_power_of_two_signed, next_power_of_two_signed, clamp, lerp, to_radians, to_degrees, signum, midpoint_float, approx_eq, expm1, ln_1p")

MANUAL = open(__file__.replace("gen_holdout.py", "holdout_manual.inc")).read()

print(HEAD)
print("```jenny_decl")
print("import std.math.{" + FREE + ", IntMathExt, SignedMathExt, UnsignedMathExt, FloatMathExt, " + ", ".join(consts) + "}")
print("```\n")
print("```jenny_test")
print(body)
print(MANUAL.rstrip())
print("```")
