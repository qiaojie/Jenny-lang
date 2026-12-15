#!/usr/bin/env python3
"""Reference table generator for the std.math.float holdout probe (acceptance line,
T-20261215-s1-1-math-float). Computes expm1 / ln_1p of exact binary inputs with Python
`decimal` at 900 significant digits and prints `ck64` / `ck32` probe lines (bit patterns of the
correctly rounded f64 reference; f32 references are rounded from the f64 value).
Usage: python3 gen_refs.py > table.txt  (the output is pasted into holdout_math_float.jni)."""
import struct
from decimal import Decimal, getcontext
getcontext().prec = 900
def f32(x): return struct.unpack('<f', struct.pack('<f', x))[0]
def b64(x): return struct.unpack('<Q', struct.pack('<d', x))[0]
def b32(x): return struct.unpack('<I', struct.pack('<f', x))[0]
def expm1_ref(x): return float(Decimal(x).exp() - 1)
def ln1p_ref(x): return float((Decimal(x) + 1).ln())
out = []
X64 = [1e-300, 5e-324, 2.2250738585072014e-308, 1e-17, 1e-15, 1e-12, 1e-9, 1e-6, 1e-4, 0.001, 0.01, 0.1, 0.2, 0.25, 0.3, 0.4,
       0.4999999999999999, 0.5, 0.5000000000000001, 0.6, 0.75, 1.0, 1.5, 2.0, 5.0, 10.0, 30.0, 100.0, 700.0, 709.0]
for s in (1, -1):
    for x in X64:
        out.append(("expm1", 64, s * x, expm1_ref(s * x)))
for x in [-20.0, -40.0, -37.0, -36.0, -745.0]:
    out.append(("expm1", 64, x, expm1_ref(x)))
L64 = [1e-300, 5e-324, 1e-17, 1e-15, 1e-12, 1e-9, 1e-6, 1e-4, 0.001, 0.01, 0.1, 0.2, 0.2499999999999999, 0.25,
       0.25000000000000006, 0.3, 0.5, 0.75, 0.9, 0.9999999999999999]
for s in (1, -1):
    for x in L64:
        out.append(("ln_1p", 64, s * x, ln1p_ref(s * x)))
for x in [1.0, 1.5, 2.0, 3.0, 10.0, 1e5, 1e10, 1e16, 1e100, 1e300, 1.7976931348623157e308, -0.5000000000000001]:
    out.append(("ln_1p", 64, x, ln1p_ref(x)))
X32 = [1e-7, 1e-6, 1e-4, 1e-3, 0.01, 0.1, 0.25, 0.4999999, 0.5, 0.5000001, 0.75, 1.0, 2.0, 10.0, 50.0, 88.0]
for s in (1, -1):
    for x in X32:
        xf = f32(s * x); out.append(("expm1", 32, xf, f32(expm1_ref(xf))))
L32 = [1e-7, 1e-6, 1e-4, 1e-3, 0.01, 0.1, 0.2499999, 0.25, 0.2500001, 0.5, 0.75, 0.9, 0.99999994]
for s in (1, -1):
    for x in L32:
        xf = f32(s * x); out.append(("ln_1p", 32, xf, f32(ln1p_ref(xf))))
for x in [1.0, 2.0, 10.0, 1e6, 1e20, 3.4028234663852886e38]:
    xf = f32(x); out.append(("ln_1p", 32, xf, f32(ln1p_ref(xf))))
for fn, w, x, r in out:
    if w == 64:
        print(f'  n += ck64({fn}(f64.from_bits({b64(x)})), {b64(r)}) // {fn}({x!r}) = {r!r}')
    else:
        print(f'  n += ck32({fn}(f32.from_bits({b32(x)})), {b32(r)}) // f32 {fn}({x!r}) = {r!r}')

# H07f: ln_1p points in (0.25, 1) where 1 + x rounds and a plain `(1 + x).ln()` (no rounding
# correction) is >= 3 ulp off while a corrected implementation stays within 1 ulp (Python glibc
# model, seed 20261215). Printed separately with `--h07f`.
import sys, math, random
if "--h07f" in sys.argv:
    def ulps(a, b): return abs(b64(a) - b64(b))
    def corrected(x):
        u = 1 + x; l = math.log(u)
        return l + (x - (u - 1)) / u if x < 1 else l + (1 - (u - x)) / u
    random.seed(20261215)
    xs = [random.uniform(0.25, 1.0) for _ in range(2000)]
    bad = [x for x in xs if ulps(math.log(1 + x), ln1p_ref(x)) >= 3 and ulps(corrected(x), ln1p_ref(x)) <= 1]
    for x in bad[:14]:
        r = ln1p_ref(x)
        print(f'  n += ck64(ln_1p_64(f64.from_bits({b64(x)})), {b64(r)}) // ln_1p({x!r}) = {r!r}')
