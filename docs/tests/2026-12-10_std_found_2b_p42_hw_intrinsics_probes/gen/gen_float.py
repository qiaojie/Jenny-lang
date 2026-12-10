#!/usr/bin/env python3
"""H02 生成器：f32/f64 mul_add 与 round_ties_even 随机+边界网格；期望值取自 glibc fma/fmaf/nearbyint(f)（./fref）。
用法：gcc -O0 -ffp-contract=off -o fref fref.c -lm && python3 gen_float.py > h02_float_grid.jn"""
import random, struct, subprocess
random.seed(42001210)
def f64b(x): return struct.unpack('<Q', struct.pack('<d', x))[0]
def special64():
    return random.choice([0, 1<<63, 0x7FF0000000000000, 0xFFF0000000000000, 0x7FF8000000000000, 1, 0x000FFFFFFFFFFFFF,
        0x0010000000000000, 0x7FEFFFFFFFFFFFFF, f64b(1.0), f64b(-1.0), f64b(0.5), f64b(-0.5), f64b(2.5), f64b(-2.5),
        f64b(1.5), f64b(4503599627370495.5), f64b(4503599627370496.0), f64b(-0.49999999999999994), 0x3FF0000000000001, 0x3FEFFFFFFFFFFFFE])
def special32():
    return random.choice([0, 1<<31, 0x7F800000, 0xFF800000, 0x7FC00000, 1, 0x007FFFFF, 0x00800000, 0x7F7FFFFF,
        0x3F800000, 0xBF800000, 0x3F000000, 0xBF000000, 0x40200000, 0xC0200000, 0x4B000000, 0x4AFFFFFF, 0x3F800001, 0x3F7FFFFE])
def r64():
    k = random.random()
    if k < 0.3: return special64()
    if k < 0.5: e = random.choice([0, 1, 2, 1022, 1023, 1024, 2045, 2046, random.randint(0,60), random.randint(1000,1100)]); return (random.getrandbits(1)<<63)|(e<<52)|random.getrandbits(52)
    if k < 0.7: return f64b(random.choice([-1,1]) * random.randint(0, 10**6) / random.choice([1,2,4,8,10,1024]))
    return random.getrandbits(64)
def r32():
    k = random.random()
    if k < 0.3: return special32()
    if k < 0.5: e = random.choice([0,1,2,126,127,128,253,254,random.randint(0,30),random.randint(100,150)]); return (random.getrandbits(1)<<31)|(e<<23)|random.getrandbits(23)
    if k < 0.7: x = random.choice([-1,1]) * random.randint(0, 10**5) / random.choice([1,2,4,8,10,64]); return struct.unpack('<I', struct.pack('<f', x))[0]
    return random.getrandbits(32)
cases = []
for _ in range(1500): cases.append(('d', r64(), r64(), r64()))
for _ in range(1500): cases.append(('f', r32(), r32(), r32()))
# 构造“乘积近似抵消 c”的困难 FMA 用例（双舍入鉴别）
for _ in range(400):
    a = r64() & 0x800FFFFFFFFFFFFF | (random.randint(900,1100) << 52); b = r64() & 0x800FFFFFFFFFFFFF | (random.randint(900,1100) << 52)
    import math
    x = struct.unpack('<d', struct.pack('<Q', a))[0] * struct.unpack('<d', struct.pack('<Q', b))[0]
    if math.isfinite(x): cases.append(('d', a, b, f64b(-x)))
    a32 = random.getrandbits(23) | (random.randint(110,140) << 23); b32 = random.getrandbits(23) | (random.randint(110,140) << 23)
    fa = struct.unpack('<f', struct.pack('<I', a32))[0]; fb = struct.unpack('<f', struct.pack('<I', b32))[0]
    p = struct.unpack('<I', struct.pack('<f', fa*fb))[0] if abs(fa*fb) < 3e38 else 0
    cases.append(('f', a32, b32, p | (1<<31)))
inp = "".join(f"{k} {a:x} {b:x} {c:x}\n" for (k,a,b,c) in cases)
res = subprocess.run(["./fref"], input=inp, capture_output=True, text=True, check=True).stdout.split("\n")
def isnan64(v): return (v >> 52) & 0x7FF == 0x7FF and (v & ((1<<52)-1)) != 0
def isnan32(v): return (v >> 23) & 0xFF == 0xFF and (v & ((1<<23)-1)) != 0
out = ["// H02：f32/f64 mul_add 与 round_ties_even 网格（gen_float.py 生成，期望取自 glibc fma/fmaf/nearbyint/nearbyintf，NaN 只断言 is_nan）", ""]
chunk = 0; L = []
def flush():
    global chunk, L
    if L: out.append(f"fn h02_float_{chunk}() {{"); out.extend(L); out.append("}"); out.append(""); chunk += 1; L = []
for i,((k,a,b,c), line) in enumerate(zip(cases, res)):
    rf, rt = (int(x,16) for x in line.split())
    T, U, nan = ("f64","u64",isnan64) if k == 'd' else ("f32","u32",isnan32)
    xa, xb, xc = (f"{T}.from_bits({U} {{ {v} }})" for v in (a,b,c))
    e1 = f"{xa}.mul_add({xb}, {xc}).is_nan()" if nan(rf) else f"{xa}.mul_add({xb}, {xc}).to_bits() == {U} {{ {rf} }}"
    e2 = f"{xa}.round_ties_even().is_nan()" if nan(rt) else f"{xa}.round_ties_even().to_bits() == {U} {{ {rt} }}"
    L.append(f"  assert({e1})"); L.append(f"  assert({e2})")
    if len(L) >= 400: flush()
flush()
print("\n".join(out))
