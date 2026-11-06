#!/usr/bin/env python3
# 转换网格 v2（2026-11-06，claude-acceptance）：按 P-25 v2.2 给出逐格期望。
# 维度：族（转换）× 去向（13）× 值形态（11）；负向族在转换后破坏来源再读。
# 每格期望：`接受 <返回值>`、`拒绝 <码>`、`待定 <说明>`（条文没写清，不计入门禁）。
# 每族标注从哪一段起应当符合：S2（组 1）、S5（组 2 检查器部分、组 3）。
# 依据写在各族的 why 字段，条文编号对应 P-25 §2.1 VC-*、§2.2 DO-*、§2.3 BE-*、§6.1 例号。
# 用法：python3 2026-11-06_conversion_grid_v2.py <输出目录>，产出 grid2.cases、grid2neg.cases。
# 运行：node --experimental-strip-types 2026-11-06_conversion_grid_v2_run.ts <compiler 目录> <cases 文件> [--seg S2]
import os, sys

BASE = r'''trait Tq { fn q(self) -> i64 }
impl Tq for []i64 { fn q(self) -> i64 { return self[0] } }
impl Tq for str { fn q(self) -> i64 { return self.len().as<i64>() } }
struct Vo { s: []i64 }
impl Tq for Vo { fn q(self) -> i64 { return self.s[0] } }
struct Sc { s: []i64, n: i64 }
impl Tq for Sc { fn q(self) -> i64 { return self.n } }
struct Bg { v: Vec<i64> }
impl Tq for Bg { fn q(self) -> i64 { return self.v[0] } }
fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(own 7); return a }
fn kv(own x: Vec<i64>) -> i64 { return 1 }
'''

SHAPES = {
    "bare": lambda v: v,
    "paren": lambda v: f"({v})",
    "if": lambda v: f"if c {{ {v} }} else {{ {v} }}",
    "paren-if": lambda v: f"(if c {{ {v} }} else {{ {v} }})",
    "nest-if": lambda v: f"if c {{ if c {{ {v} }} else {{ {v} }} }} else {{ {v} }}",
    "else-if": lambda v: f"if !c {{ {v} }} else if c {{ {v} }} else {{ {v} }}",
    "match": lambda v: f"match n {{ 0 -> {{ {v} }} _ -> {{ {v} }} }}",
    "paren-match": lambda v: f"(match n {{ 0 -> {{ {v} }} _ -> {{ {v} }} }})",
    "or": lambda v: f"o ?? {v}",
    "paren-or": lambda v: f"(o ?? {v})",
    "nest-or": lambda v: f"o ?? (o ?? {v})",
}
BLOCK_SHAPES = ["if", "paren-if", "nest-if", "else-if", "match", "paren-match"]
OR_SHAPES = ["or", "paren-or", "nest-or"]
DESTS = ["bind", "assign", "field", "fieldasg", "array", "enum", "nullable",
         "argfn", "argmeth", "argclo", "argfnval", "pipe", "ret"]
STORE = ["bind", "assign", "field", "fieldasg", "array", "enum"]   # 寿命超出本语句的去向
ARGS = ["argfn", "argmeth", "argclo", "argfnval", "pipe"]           # 调用实参类去向

idx0 = lambda x: f"{x}[0]"
qcall = lambda x: f"{x}.q()"
slen = lambda x: f"{x}.len().as<i64>()"

def acc(v="7"): return ("接受", v)
def rej(code): return ("拒绝", code)
def tbd(note): return ("待定", note)

# 族：T 去向类型；decl 局部声明；src 源表达式；init 赋值类去向的初值（另一个变量，合法）；
# use 读取；oT `??` 左侧的可选类型（None = 跳过 ?? 形态）；rp/ra 返回去向 r 的形参与实参；
# ap/aa 函数值去向 ap 的形参与实参；shapes 限定形态；expect(dest, shape) -> 期望。
FAM = {}
def fam(name, seg, why, **kw):
    kw.setdefault("shapes", list(SHAPES))
    kw.setdefault("decl", "")
    kw.setdefault("rp", ""); kw.setdefault("ra", "")
    kw.setdefault("ap", ""); kw.setdefault("aa", "")
    FAM[name] = dict(seg=seg, why=why, **kw)

# ---------- 组 1（S2）----------
fam("arr_imp", "S2", "VC-1：[N]T 不隐式转 []T；?? 合流 ([]T,[N]T) 无公共类型（VC-5 第 2 类）；G1-N1",
    T="[]i64", decl="var v: [2]i64 = [7, 2]; var w: [2]i64 = [7, 2];", src="v", init="w.as_slice()",
    use=idx0, oT="[]i64", rp="mut v: [2]i64", ra="mut v", ap="v: [2]i64", aa="v",
    expect=lambda d, s: rej("E0345"))
fam("arr_exp", "S2", "VC-1/VC-3：显式 a.as_slice()，Origin = PlaceRoot(a)；返回位用 mut 形参（调用方位置）；G1-P1",
    T="[]i64", decl="var v: [2]i64 = [7, 2]; var w: [2]i64 = [7, 2];", src="v.as_slice()", init="w.as_slice()",
    use=idx0, oT="[]i64", rp="mut v: [2]i64", ra="mut v", ap="v: [2]i64", aa="v",
    expect=lambda d, s: acc())
fam("arrlit", "S2", "VC-5 第 4 类（Q9）：位置数组字面量不兼容 []W；G1-N11a/N11b",
    T="[]i64", decl="var w: [2]i64 = [7, 2];", src="[7, 2]", init="w.as_slice()",
    use=idx0, oT="[]i64", expect=lambda d, s: rej("E0345"))
fam("vec_imp", "S2", "VC-1：Vec<T> 不隐式转 []T；G1-N4",
    T="[]i64", decl="var a: Vec<i64> = mkv7(); var b: Vec<i64> = mkv7();", src="a", init="b.as_slice()",
    use=idx0, oT="[]i64", rp="a: Vec<i64>", ra="a", ap="a: Vec<i64>", aa="a",
    expect=lambda d, s: rej("E0345"))
fam("vec_exp", "S2", "VC-1：显式 v.as_slice()；返回位只读 Vec 形参非 TrivialCopy，Place(a) 合法（DO-1 同一判定）；G1-P2",
    T="[]i64", decl="var a: Vec<i64> = mkv7(); var b: Vec<i64> = mkv7();", src="a.as_slice()", init="b.as_slice()",
    use=idx0, oT="[]i64", rp="a: Vec<i64>", ra="a", ap="a: Vec<i64>", aa="a",
    expect=lambda d, s: acc())
fam("str_imp", "S2", "VC-1：String 不隐式转 str；G1-N5",
    T="str", decl="var s: String = \"abcdefg\"; var s2: String = \"abcdefg\";", src="s", init="s2.as_str()",
    use=slen, oT="str", rp="s: String", ra="s", ap="s: String", aa="s",
    expect=lambda d, s: rej("E0345"))
fam("str_exp", "S2", "VC-1：显式 s.as_str()；G1-P3",
    T="str", decl="var s: String = \"abcdefg\"; var s2: String = \"abcdefg\";", src="s.as_str()", init="s2.as_str()",
    use=slen, oT="str", rp="s: String", ra="s", ap="s: String", aa="s",
    expect=lambda d, s: acc())
fam("lit_str", "S2", "VC-2：literal → str 保留，Origin = {Static}；返回位 ?? 左侧是视图形参的值，In(o) 合法；G1-P5",
    T="str", src="\"abcdefg\"", init="\"zz\"", use=slen, oT="str",
    expect=lambda d, s: acc())
fam("lit_string", "S2", "VC-2：literal → String 保留；?? 左侧 String? 的消费规则不属于 P-25，跳过 ?? 形态；G1-P5",
    T="String", src="\"abcdefg\"", init="\"zz\"", use=slen, oT=None,
    shapes=[s for s in SHAPES if s not in OR_SHAPES], expect=lambda d, s: acc())

# ---------- 组 2（S5；jrt 部分 S3）----------
def dyn_named(ret):
    """具名局部源擦除到栈 dyn：Origin = {v} ∪ Origin(v)（DO-1），存活期内读取合法；
    可空 dyn 报 E0302（next/00 §1.7）；返回位按形参 TrivialCopy 判定（DO-1 / DO-4 收窄 1）。"""
    def f(d, s):
        if d == "nullable": return rej("E0302")
        if d == "ret": return ret(s)
        return acc()
    return f
fam("slice2dyn", "S5", "DO-1；返回位 []i64 形参 TrivialCopy 落点被调方，E0207（DO-4 收窄 1，G2-N4）",
    T="dyn Tq", decl="var a0: Vec<i64> = mkv7(); val v: []i64 = a0.as_slice(); val w: []i64 = a0.as_slice();",
    src="v", init="w", use=qcall, oT="[]i64", rp="v: []i64", ra="v", ap="v: []i64", aa="v",
    expect=dyn_named(lambda s: rej("E0207")))
fam("str2dyn", "S5", "DO-1；具名 str 槽规范化后取 Loc（§3 第 2 条）；返回位 str 形参 E0207（收窄 1）",
    T="dyn Tq", decl="val v: str = \"abcdefg\"; val w: str = \"abcdefg\";",
    src="v", init="w", use=qcall, oT="str", rp="v: str", ra="v", ap="v: str", aa="v",
    expect=dyn_named(lambda s: rej("E0207")))
fam("view2dyn", "S5", "DO-1：只含视图的记录不再特殊（取代 viewOnlyRecord）；返回位 Vo 形参 E0207（收窄 1，P-25 明列 Vo）",
    T="dyn Tq", decl="var a0: Vec<i64> = mkv7(); val v: Vo = Vo { s: a0.as_slice() }; val w: Vo = Vo { s: a0.as_slice() };",
    src="v", init="w", use=qcall, oT="Vo", rp="v: Vo", ra="v", ap="v: Vo", aa="v",
    expect=dyn_named(lambda s: rej("E0207")))
fam("rec2dyn", "S5", "DO-1；返回位 Sc（视图加标量字段）形参是否算 TrivialCopy 落点，P-25 只列了 Vo/Sv，待定",
    T="dyn Tq", decl="var a0: Vec<i64> = mkv7(); val v: Sc = Sc { s: a0.as_slice(), n: 7 }; val w: Sc = Sc { s: a0.as_slice(), n: 7 };",
    src="v", init="w", use=qcall, oT="Sc", rp="v: Sc", ra="v", ap="v: Sc", aa="v",
    expect=dyn_named(lambda s: tbd("Sc 只读形参擦除后返回：推断 E0207，条文未列")))
fam("bg2dyn", "S5", "DO-1；Bg 含 Vec，非 TrivialCopy，只读形参 Place(p) ∈ Legal(ret)，返回位接受（DO-1 左值位置一款）",
    T="dyn Tq", decl="var v: Bg = Bg { v: mkv7() }; var w: Bg = Bg { v: mkv7() };",
    src="v", init="w", use=qcall, oT="Bg", rp="v: Bg", ra="v", ap="v: Bg", aa="v",
    expect=dyn_named(lambda s: acc()))
fam("lit2dyn", "S5", "DO-1 字符串字面量一款（Q7）：PlaceRoot = {Static}，返回位接受；?? 形态左侧 o 是 str 形参，E0207；G2-P3",
    T="dyn Tq", src="\"abcdefg\"", init="\"zz\"", use=qcall, oT="str",
    expect=dyn_named(lambda s: rej("E0207") if s in OR_SHAPES else acc()))
def temp_expect(d, s):
    if d == "nullable": return rej("E0302")
    if d in STORE or d == "ret": return rej("E0207")
    return acc()
fam("temp2dyn", "S5", "DO-1 其他临时值一款（Q8）：PlaceRoot = {Temp_stmt}；进寿命超出本语句的位置或返回报 E0207，作调用实参在语句内消费合法（收窄 3，G2-N6/N7）",
    T="dyn Tq", decl="var a0: Vec<i64> = mkv7(); val w: []i64 = a0.as_slice();",
    src="a0.as_slice()", init="w", use=qcall, oT="[]i64", rp="a0: Vec<i64>", ra="a0", ap="a0: Vec<i64>", aa="a0",
    expect=temp_expect)

# ---------- 组 3（S5）----------
def blk_expect(nullable):
    def f(d, s):
        if d == "nullable" and nullable is not None: return rej(nullable)
        if d == "ret": return rej("E0207")
        return rej("E0202")
    return f
fam("blk_arr", "S5", "BE-1/BE-2：臂内局部 [2]i64 的 as_slice() 流出块；返回位 E0207，其余去向（含调用实参）E0202；G3-N1/N2/N3",
    T="[]i64", decl="var w: [2]i64 = [7, 2];", src="val q: [2]i64 = [7, 2]; q.as_slice()", init="w.as_slice()",
    use=idx0, oT=None, shapes=BLOCK_SHAPES, expect=blk_expect(None))
fam("blk_dyn", "S5", "BE-1/BE-2 加 DO-1：臂内局部记录擦除到 dyn 流出块，PlaceRoot 是块内局部；可空 dyn 先报 E0302",
    T="dyn Tq", decl="var a0: Vec<i64> = mkv7(); val w: Sc = Sc { s: a0.as_slice(), n: 7 };",
    src="val p: Sc = Sc { s: a0.as_slice(), n: 7 }; p", init="w", use=qcall, oT=None,
    rp="a0: Vec<i64>", ra="a0", ap="a0: Vec<i64>", aa="a0", shapes=BLOCK_SHAPES, expect=blk_expect("E0302"))
fam("blk_ok", "S5", "BE-1 近邻正例：臂内有局部，但块尾值只借块外的宿主；G3-P1",
    T="[]i64", decl="var v: [2]i64 = [7, 2]; var w: [2]i64 = [7, 2];", src="val k: i64 = 1; v.as_slice()", init="w.as_slice()",
    use=idx0, oT=None, rp="mut v: [2]i64", ra="mut v", ap="v: [2]i64", aa="v", shapes=BLOCK_SHAPES,
    expect=lambda d, s: acc())

def params(*ps): return ", ".join(p for p in ps if p)

def prog(F, dest, val):
    T, u, oT = F["T"], F["use"], F["oT"]
    ctx = "val c: bool = true; var n: i64 = 0; " + (f"val o: ({oT})? = null; " if oT else "") + F["decl"]
    defs = (f"struct H {{ f: {T} }}\nenum E {{ A({T}), B }}\nfn g(p: {T}) -> i64 {{ return {u('p')} }}\n"
            f"struct Bo {{ k: i64 }}\nimpl Bo {{ fn m(self, p: {T}) -> i64 {{ return {u('p')} }} }}\n")
    oP = f"o: ({oT})?" if oT else ""
    oA = "o" if oT else ""
    init = F["init"]
    if dest == "bind": b = f"val t: {T} = {val}; return {u('t')}"
    elif dest == "assign": b = f"var t: {T} = {init}; t = {val}; return {u('t')}"
    elif dest == "field": b = f"val h: H = H {{ f: {val} }}; return {u('h.f')}"
    elif dest == "fieldasg": b = f"var h: H = H {{ f: {init} }}; h.f = {val}; return {u('h.f')}"
    elif dest == "array": b = f"val t: [1]{T} = [{val}]; return {u('t[0]')}"
    elif dest == "enum": b = f"val e: E = E.A({val}); return match e {{ E.A(x) -> {{ {u('x')} }} E.B -> {{ 0 }} }}"
    elif dest == "nullable": b = f"val t: ({T})? = {val}; if t is null {{ return 0 }} return 7"
    elif dest == "argfn": b = f"return g({val})"
    elif dest == "argmeth": b = f"val bo: Bo = Bo {{ k: 1 }}; return bo.m({val})"
    elif dest == "argclo": b = f"val cl = fn[](p: {T}) -> i64 => {u('p')}; return cl({val})"
    elif dest == "argfnval":
        defs += f"fn ap({params(f'pf: fn({T}) -> i64', 'c: bool', 'n: i64', oP, F['ap'])}) -> i64 {{ return pf({val}) }}\n"
        b = f"return ap({params('g', 'c', 'n', oA, F['aa'])})"
    elif dest == "pipe": b = f"return {val} |> g()"
    elif dest == "ret":
        defs += f"fn r({params(F['rp'], 'c: bool', 'n: i64', oP)}) -> {T} {{ return {val} }}\n"
        b = f"return {u('r(' + params(F['ra'], 'c', 'n', oA) + ')')}"
    return BASE + defs + f"fn f() -> i64 {{ {ctx} {b} }}\n"

def head(id_, e, seg, why):
    return f"//# {id_} | {e[0]} {e[1]} | {seg}；{why}\n"

def gen_pos():
    out = []
    for name, F in FAM.items():
        for d in DESTS:
            for sh in F["shapes"]:
                if sh in OR_SHAPES and F["oT"] is None: continue
                e = F["expect"](d, sh)
                out.append(head(f"{name}/{d}/{sh}", e, F["seg"], F["why"]) + prog(F, d, SHAPES[sh](F["src"])))
    return out

# ---------- 负向：转换后破坏来源再读，期望 E0202（core/03 §3.2；P-25 G1-N3、G2-N2/N3/N5/N9）----------
NEG = {
    "arr_exp": ("S2", "[]i64", idx0, "[]i64", "var v: [2]i64 = [7, 2]; var w: [2]i64 = [7, 2];", "v.as_slice()", "w.as_slice()", "v = [1, 1];", "G1-N3：覆写宿主"),
    "vec_exp": ("S2", "[]i64", idx0, "[]i64", "var a: Vec<i64> = mkv7(); var b: Vec<i64> = mkv7();", "a.as_slice()", "b.as_slice()", "val k: i64 = kv(own a);", "移交宿主"),
    "str_exp": ("S2", "str", slen, "str", "var s: String = \"abcdefg\"; var s2: String = \"abcdefg\";", "s.as_str()", "s2.as_str()", "s = \"zz\";", "覆写宿主"),
    "slice2dyn": ("S5", "dyn Tq", qcall, "[]i64", "var a0: Vec<i64> = mkv7(); val v: []i64 = a0.as_slice(); val w: []i64 = a0.as_slice();", "v", "w", "val k: i64 = kv(own a0);", "移交 Origin(v) 的根"),
    "view2dyn": ("S5", "dyn Tq", qcall, "Vo", "var a0: Vec<i64> = mkv7(); val v: Vo = Vo { s: a0.as_slice() }; val w: Vo = Vo { s: a0.as_slice() };", "v", "w", "val k: i64 = kv(own a0);", "G2-N3：移交 Origin(v) 的根"),
    "rec2dyn": ("S5", "dyn Tq", qcall, "Sc", "var a0: Vec<i64> = mkv7(); var v: Sc = Sc { s: a0.as_slice(), n: 7 }; val w: Sc = Sc { s: a0.as_slice(), n: 7 };", "v", "w", "v = Sc { s: a0.as_slice(), n: 1 };", "覆写源位置"),
    "bg2dyn": ("S5", "dyn Tq", qcall, "Bg", "var v: Bg = Bg { v: mkv7() }; var w: Bg = Bg { v: mkv7() };", "v", "w", "v = Bg { v: mkv7() };", "覆写源位置"),
    "slice2dyn_w": ("S5", "dyn Tq", qcall, "[]i64", "var a0: Vec<i64> = mkv7(); var a1: Vec<i64> = mkv7(); var v: []i64 = a0.as_slice(); val w: []i64 = a0.as_slice();", "v", "w", "v = a1.as_slice();", "G2-N5：覆写视图变量本身（收窄 2）"),
    "str2dyn_w": ("S5", "dyn Tq", qcall, "str", "var v: str = \"abcdefg\"; val w: str = \"abcdefg\";", "v", "w", "v = \"wxyz\";", "G2-N9：覆写存字面量的具名 str 槽"),
    "view2dyn_w": ("S5", "dyn Tq", qcall, "Vo", "var a0: Vec<i64> = mkv7(); var a1: Vec<i64> = mkv7(); var v: Vo = Vo { s: a0.as_slice() }; val w: Vo = Vo { s: a0.as_slice() };", "v", "w", "v = Vo { s: a1.as_slice() };", "G2-N2：覆写只含视图的记录"),
}

def gen_neg():
    out = []
    for name, (seg, T, u, oT, decl, src, init, aft, why) in NEG.items():
        ctx = f"val c: bool = true; var n: i64 = 0; val o: ({oT})? = null; {decl}"
        defs = f"struct H {{ f: {T} }}\nenum E {{ A({T}), B }}\n"
        for sh, fn in SHAPES.items():
            val = fn(src)
            for d, b in {
                "bind": f"val t: {T} = {val}; {aft} return {u('t')}",
                "assign": f"var t: {T} = {init}; t = {val}; {aft} return {u('t')}",
                "field": f"val h: H = H {{ f: {val} }}; {aft} return {u('h.f')}",
                "fieldasg": f"var h: H = H {{ f: {init} }}; h.f = {val}; {aft} return {u('h.f')}",
                "array": f"val t: [1]{T} = [{val}]; {aft} return {u('t[0]')}",
                "enum": f"val e: E = E.A({val}); {aft} return match e {{ E.A(x) -> {{ {u('x')} }} E.B -> {{ 0 }} }}",
            }.items():
                out.append(head(f"neg/{name}/{d}/{sh}", rej("E0202"), seg, f"core/03 §3.2，{why}") + BASE + defs + f"fn f() -> i64 {{ {ctx} {b} }}\n")
    return out

if __name__ == "__main__":
    os.chdir(sys.argv[1] if len(sys.argv) > 1 else ".")
    pos, neg = gen_pos(), gen_neg()
    open("grid2.cases", "w").write("".join(pos))
    open("grid2neg.cases", "w").write("".join(neg))
    print(f"正向 {len(pos)}，负向 {len(neg)}")
