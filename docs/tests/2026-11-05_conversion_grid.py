#!/usr/bin/env python3
# 转换网格（2026-11-05，claude-acceptance）：转换 × 去向 × 值形态。
# 正向 grid.cases 全部写的是合法程序；负向 gridneg.cases 转换后破坏来源再读，全部应拒绝。
# 赋值类去向的初值用第二个变量 w：右值和初值同一变量时，后端会掩盖字段赋值的 illtyped。
# 用法：python3 2026-11-05_conversion_grid.py <输出目录>。格式同探针附件：//# ID | 期望。
import os, sys
os.chdir(sys.argv[1] if len(sys.argv) > 1 else ".")
# 系统网格：全部是合法程序。转换 × 去向 × 值形态
BASE=r'''trait Tq { fn q(self) -> i64 }
impl Tq for []i64 { fn q(self) -> i64 { return self[0] } }
impl Tq for str { fn q(self) -> i64 { return self.len().as<i64>() } }
struct Vo { s: []i64 }
impl Tq for Vo { fn q(self) -> i64 { return self.s[0] } }
struct Sc { s: []i64, n: i64 }
impl Tq for Sc { fn q(self) -> i64 { return self.n } }
fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(own 7); return a }
'''
# conv: id, 目标类型 T, 源声明(局部), 源表达式, 读取(lambda x), 期望值, 源类型(供 ?? 用), 空可选
CONVS={
 "arr2slice":dict(T="[]i64",decl="var v: [2]i64 = [7, 2]; var w: [2]i64 = [7, 2];",src="v",use=lambda x:f"{x}[0]",exp="7",srcT="[]i64"),
 "slice2dyn":dict(T="dyn Tq",decl="var a0: Vec<i64> = mkv7(); val v: []i64 = a0.as_slice(); val w: []i64 = a0.as_slice();",src="v",use=lambda x:f"{x}.q()",exp="7",srcT="[]i64"),
 "str2dyn":dict(T="dyn Tq",decl="val v: str = \"abcdefg\"; val w: str = \"abcdefg\";",src="v",use=lambda x:f"{x}.q()",exp="7",srcT="str"),
 "view2dyn":dict(T="dyn Tq",decl="var a0: Vec<i64> = mkv7(); val v: Vo = Vo { s: a0.as_slice() }; val w: Vo = Vo { s: a0.as_slice() };",src="v",use=lambda x:f"{x}.q()",exp="7",srcT="Vo"),
 "rec2dyn":dict(T="dyn Tq",decl="var a0: Vec<i64> = mkv7(); val v: Sc = Sc { s: a0.as_slice(), n: 7 }; val w: Sc = Sc { s: a0.as_slice(), n: 7 };",src="v",use=lambda x:f"{x}.q()",exp="7",srcT="Sc"),
}
SHAPES={
 "bare":lambda v:v,
 "paren":lambda v:f"({v})",
 "if":lambda v:f"if c {{ {v} }} else {{ {v} }}",
 "paren-if":lambda v:f"(if c {{ {v} }} else {{ {v} }})",
 "nest-if":lambda v:f"if c {{ if c {{ {v} }} else {{ {v} }} }} else {{ {v} }}",
 "else-if":lambda v:f"if !c {{ {v} }} else if c {{ {v} }} else {{ {v} }}",
 "match":lambda v:f"match n {{ 0 -> {{ {v} }} _ -> {{ {v} }} }}",
 "paren-match":lambda v:f"(match n {{ 0 -> {{ {v} }} _ -> {{ {v} }} }})",
 "or":lambda v:f"o ?? {v}",
 "paren-or":lambda v:f"(o ?? {v})",
 "nest-or":lambda v:f"o ?? (o ?? {v})",
}
def prog(cv,dest,val):
    C=CONVS[cv]; T=C["T"]; u=C["use"]; 
    ctx=f"val c: bool = true; var n: i64 = 0; val o: ({C['srcT']})? = null; {C['decl']}"
    tl={"T":T}
    defs=f"struct H {{ f: {T} }}\nenum E {{ A({T}), B }}\nfn g(p: {T}) -> i64 {{ return {u('p')} }}\nstruct Bo {{ k: i64 }}\nimpl Bo {{ fn m(self, p: {T}) -> i64 {{ return {u('p')} }} }}\n"
    if dest=="bind": b=f"val t: {T} = {val}; return {u('t')}"
    elif dest=="assign": b=f"var t: {T} = w; t = {val}; return {u('t')}"
    elif dest=="field": b=f"val h: H = H {{ f: {val} }}; return {u('h.f')}"
    elif dest=="fieldasg": b=f"var h: H = H {{ f: w }}; h.f = {val}; return {u('h.f')}"
    elif dest=="array": b=f"val t: [1]{T} = [{val}]; return {u('t[0]')}"
    elif dest=="enum": b=f"val e: E = E.A({val}); return match e {{ E.A(x) -> {{ {u('x')} }} E.B -> {{ 0 }} }}"
    elif dest=="nullable": b=f"val t: ({T})? = {val}; if t is null {{ return 0 }} return 7"
    elif dest=="argfn": b=f"return g({val})"
    elif dest=="argmeth": b=f"val bo: Bo = Bo {{ k: 1 }}; return bo.m({val})"
    elif dest=="argclo": b=f"val cl = fn[](p: {T}) -> i64 => {u('p')}; return cl({val})"
    elif dest=="argfnval": 
        defs+=f"fn ap(pf: fn({T}) -> i64, c: bool, n: i64, o: ({C['srcT']})?, v: {C['srcT'] if cv!='arr2slice' else '[]i64'}) -> i64 {{ return pf({val}) }}\n"
        if cv=="arr2slice": 
            return None
        b=f"return ap(g, c, n, o, v)"
    elif dest=="pipe": b=f"return {val} |> g()"
    elif dest=="ret":
        if cv=="arr2slice":
            defs+=f"fn r(mut v: [2]i64, c: bool, n: i64, o: ([]i64)?) -> {T} {{ return {val} }}\n"; b=f"return {u('r(mut v, c, n, o)')}"
        else:
            defs+=f"fn r(v: {C['srcT']}, c: bool, n: i64, o: ({C['srcT']})?) -> {T} {{ return {val} }}\n"; b=f"return {u('r(v, c, n, o)')}"
    return BASE+defs+f"fn f() -> i64 {{ {ctx} {b} }}\n"
DESTS=["bind","assign","field","fieldasg","array","enum","nullable","argfn","argmeth","argclo","argfnval","pipe","ret"]
out=[];n=0
for cv,C in CONVS.items():
    for d in DESTS:
        for sh,fn in SHAPES.items():
            p=prog(cv,d,fn(C["src"]))
            if p is None: continue
            out.append(f"//# {cv}/{d}/{sh} | 接受 | \n{p}"); n+=1
open("grid.cases","w").write("".join(out)); print(n)

# 负向：转换后破坏来源，再读。全部应拒绝
AFTER={
 "arr2slice":("var v: [2]i64 = [7, 2]; var w: [2]i64 = [7, 2];","v = [1, 1];"),
 "slice2dyn":("var a0: Vec<i64> = mkv7(); val v: []i64 = a0.as_slice(); val w: []i64 = a0.as_slice();","val k: i64 = kv(own a0);"),
 "view2dyn":("var a0: Vec<i64> = mkv7(); val v: Vo = Vo { s: a0.as_slice() }; val w: Vo = Vo { s: a0.as_slice() };","val k: i64 = kv(own a0);"),
 "rec2dyn":("var a0: Vec<i64> = mkv7(); var v: Sc = Sc { s: a0.as_slice(), n: 7 }; val w: Sc = Sc { s: a0.as_slice(), n: 7 };","v = Sc { s: a0.as_slice(), n: 1 };"),
}
out=[]
for cv,(decl,aft) in AFTER.items():
    C=CONVS[cv]; T=C["T"]; u=C["use"]
    ctx=f"val c: bool = true; var n: i64 = 0; val o: ({C['srcT']})? = null; {decl}"
    defs=f"fn kv(own x: Vec<i64>) -> i64 {{ return 1 }}\nstruct H {{ f: {T} }}\nenum E {{ A({T}), B }}\n"
    for sh,fn in SHAPES.items():
        val=fn("v")
        for d,b in {
          "bind":f"val t: {T} = {val}; {aft} return {u('t')}",
          "assign":f"var t: {T} = w; t = {val}; {aft} return {u('t')}",
          "field":f"val h: H = H {{ f: {val} }}; {aft} return {u('h.f')}",
          "fieldasg":f"var h: H = H {{ f: w }}; h.f = {val}; {aft} return {u('h.f')}",
          "array":f"val t: [1]{T} = [{val}]; {aft} return {u('t[0]')}",
          "enum":f"val e: E = E.A({val}); {aft} return match e {{ E.A(x) -> {{ {u('x')} }} E.B -> {{ 0 }} }}",
        }.items():
            out.append(f"//# {cv}/{d}/{sh} | 拒绝 | \n{BASE}{defs}fn f() -> i64 {{ {ctx} {b} }}\n")
open("gridneg.cases","w").write("".join(out)); print(len(out))
