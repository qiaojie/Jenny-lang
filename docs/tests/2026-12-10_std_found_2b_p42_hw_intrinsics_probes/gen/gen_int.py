#!/usr/bin/env python3
"""H01 生成器：全 10 整数 × 组 2/3/4 + 既有位运算/受检算术 断言网格（Python 独立参考值）。
用法：python3 gen_int.py > h01_int_grid.jn"""
import random, sys
random.seed(20261210)
TYPES = [("i8",8,True),("i16",16,True),("i32",32,True),("i64",64,True),("isize",64,True),
         ("u8",8,False),("u16",16,False),("u32",32,False),("u64",64,False),("usize",64,False)]
def rng(b,s): return (-(1<<(b-1)), (1<<(b-1))-1) if s else (0,(1<<b)-1)
def wrap(v,b,s):
    v &= (1<<b)-1
    if s and v >= 1<<(b-1): v -= 1<<b
    return v
def lit(t,v,b,s):
    lo,hi = rng(b,s)
    if v == lo and s: return f"{t}.MIN"
    if v == hi: return f"{t}.MAX"
    if v < 0: return f"({t}.MIN + {t} {{ {v - lo} }})" if v-lo < (1<<(b-1)) else f"(-{t} {{ {-v} }})"
    return f"{t} {{ {v} }}"
def bl(x): return "true" if x else "false"
def vals(b,s):
    lo,hi = rng(b,s)
    base = {0,1,2,hi,hi-1,lo,lo+1,3,(1<<(b//2)), (1<<(b-1))-1 if not s else hi//3}
    if s: base |= {-1,-2,lo//3,-(1<<(b//2))}
    while len(base) < 14: base.add(random.randint(lo,hi))
    return sorted(base)
SH = [0,1,3,7,8,15,16,31,32,63,64,65,100,4294967295]
out = ["// H01：全 10 整数 × P-42 组 2/3/4 与既有位运算/受检算术断言网格（gen_int.py 生成，Python 独立参考值）", ""]
for (t,b,s) in TYPES:
    lo,hi = rng(b,s); vs = vals(b,s); m = (1<<b)-1
    # unary
    L=[]
    for x in vs:
        X = lit(t,x,b,s); ux = x & m
        rb = int(format(ux, f"0{b}b")[::-1], 2)
        L.append(f"  assert({X}.reverse_bits() == {lit(t,wrap(rb,b,s),b,s)})")
        L.append(f"  val n{len(L)}: ({t}, bool) = {X}.overflowing_neg()")
        L.append(f"  assert(n{len(L)-1}.p0 == {lit(t,wrap(-x,b,s),b,s)} && n{len(L)-1}.p1 == {bl((x==lo) if s else (x!=0))})")
        if s:
            L.append(f"  val (ab{len(L)}, af{len(L)}): ({t}, bool) = {X}.overflowing_abs()")
            k=len(L)-1
            L.append(f"  assert(ab{k} == {lit(t,wrap(abs(x),b,s),b,s)} && af{k} == {bl(x==lo)})")
        lz = b - ux.bit_length(); tz = b if ux==0 else (ux & -ux).bit_length()-1
        nx = (~ux) & m; lo1 = b - nx.bit_length(); to1 = b if nx==0 else (nx & -nx).bit_length()-1
        pc = bin(ux).count("1")
        L.append(f"  assert({X}.leading_zeros() == {lz} && {X}.trailing_zeros() == {tz} && {X}.leading_ones() == {lo1} && {X}.trailing_ones() == {to1} && {X}.count_ones() == {pc} && {X}.count_zeros() == {b-pc})")
        if b > 8 and t not in ("isize","usize"):
            sw = int.from_bytes(ux.to_bytes(b//8,"little"),"big")
            L.append(f"  assert({X}.swap_bytes() == {lit(t,wrap(sw,b,s),b,s)})")
        for n in SH:
            k = n & (b-1)
            shl = wrap(ux << k, b, s)
            shr = wrap((x >> k) if s else (ux >> k), b, s)
            rl = wrap(((ux << k) | (ux >> ((b-k)%b))) & m if k else ux, b, s)
            rr = wrap(((ux >> k) | (ux << ((b-k)%b))) & m if k else ux, b, s)
            L.append(f"  val (sl{len(L)}, so{len(L)}): ({t}, bool) = {X}.overflowing_shl(u32 {{ {n} }})")
            k1=len(L)-1
            L.append(f"  assert(sl{k1} == {lit(t,shl,b,s)} && so{k1} == {bl(n>=b)})")
            L.append(f"  val (sr{len(L)}, ro{len(L)}): ({t}, bool) = {X}.overflowing_shr(u32 {{ {n} }})")
            k2=len(L)-1
            L.append(f"  assert(sr{k2} == {lit(t,shr,b,s)} && ro{k2} == {bl(n>=b)})")
            L.append(f"  assert({X}.wrapping_shr(u32 {{ {n} }}) == {lit(t,shr,b,s)} && {X}.rotate_left(u32 {{ {n} }}) == {lit(t,rl,b,s)} && {X}.rotate_right(u32 {{ {n} }}) == {lit(t,rr,b,s)})")
    out.append(f"fn h01_unary_{t}() {{"); out += L; out.append("}"); out.append("")
    # binary
    L=[]
    ext = [v for v in (lo, lo+1, hi, hi-1, 0, 1, -1, 2) if lo <= v <= hi]
    bv = sorted(set(ext + [v for v in vs if v not in ext][:max(0, 11 - len(set(ext)))]))
    for x in bv:
        for y in bv:
            X=lit(t,x,b,s); Y=lit(t,y,b,s)
            for op,f in (("add",lambda a,c:a+c),("sub",lambda a,c:a-c),("mul",lambda a,c:a*c)):
                r = f(x,y); ov = not (lo <= r <= hi)
                i=len(L)
                L.append(f"  val (o{i}, f{i}): ({t}, bool) = {X}.overflowing_{op}({Y})")
                L.append(f"  assert(o{i} == {lit(t,wrap(r,b,s),b,s)} && f{i} == {bl(ov)})")
                if ov:
                    L.append(f"  assert(({X}.checked_{op}({Y}) ?? {lit(t,0,b,s)}) == {lit(t,0,b,s)} && ({X}.checked_{op}({Y}) ?? {lit(t,1,b,s)}) == {lit(t,1,b,s)})")
                else:
                    alt = 1 if r == 0 else 0
                    L.append(f"  assert(({X}.checked_{op}({Y}) ?? {lit(t,alt,b,s)}) == {lit(t,r,b,s)})")
            if not s:
                p = x*y; i=len(L)
                L.append(f"  val (wl{i}, wh{i}): ({t}, {t}) = {X}.widening_mul({Y})")
                L.append(f"  assert(wl{i} == {lit(t,p & m,b,s)} && wh{i} == {lit(t,p>>b,b,s)})")
                for c in (False, True):
                    sm = x+y+int(c); df = x-y-int(c); i=len(L)
                    L.append(f"  val (cs{i}, cc{i}): ({t}, bool) = {X}.carrying_add({Y}, {bl(c)})")
                    L.append(f"  assert(cs{i} == {lit(t,sm & m,b,s)} && cc{i} == {bl(sm>m)})")
                    L.append(f"  val (bd{i}, bb{i}): ({t}, bool) = {X}.borrowing_sub({Y}, {bl(c)})")
                    L.append(f"  assert(bd{i} == {lit(t,df & m,b,s)} && bb{i} == {bl(df<0)})")
    out.append(f"fn h01_binary_{t}() {{"); out += L; out.append("}"); out.append("")
print("\n".join(out))
