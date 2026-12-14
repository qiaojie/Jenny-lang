#!/usr/bin/env python3
# 生成 D56 验收探针：每个单元两份，.same（同名异源）与 .ren（把一方改成不同名），期望两份的诊断码与放行一致
import os, shutil, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "u")

LIB_A = """module lib.a
import std.io
pub error Msg { X, Y }
pub struct Box { pub w: i64 }
impl Box {
  pub fn make(w: i64) -> Box { return Box { w: w } }
  pub fn get(self) -> i64 { return self.w }
}
pub struct Res { pub v: Vec<i64> }
pub fn mk() -> Msg { return Msg.X }
pub fn fail() -> i64 ! Msg { raise Msg.Y }
pub fn noisy() -> i64 { io.println("a"); return 1 }
pub fn take(m: Msg) -> i64 { return 1 }
"""
LIB_B = """module lib.b
import lib.a
pub error BN { Y, X }
pub struct BX { pub v: i64 }
impl BX {
  pub fn make(v: i64) -> BX { return BX { v: v } }
  pub fn get(self) -> i64 { return self.v + 1000 }
}
pub type AM = a.Msg
pub fn mk() -> BN { return BN.Y }
pub fn fail() -> i64 ! BN { raise BN.X }
pub fn BF() -> i64 { return 2 }
pub fn take(m: BN) -> i64 { return 2 }
"""
LIB_TOML = """[package]
name = "lib"
allow_effects = ["IO"]

[modules]
a = { path = "a.jn", vis = "pub" }
b = { path = "b.jn", vis = "pub" }
"""
LIB_FACADE = """```jenny_decl
module lib

pub import lib.a
pub import lib.b
```
"""
CASE_TOML = """[package]
name = "case"

[dependencies]
lib = { path = "lib" }
"""

H = "module case\nimport lib.a\nimport lib.b\n"
UNITS = {
  # ---- 运行期 ----
  "r1_ab": H + """
fn tryit() -> i64 ! AnyError { val v: i64 = a.fail()?; return v }
fn main() -> i64 {
  val x: a.Box = a.Box.make(3)
  val y: b.BX = b.BX.make(4)
  var t: i64 = x.get() * 10 + y.get()
  val m: a.Msg = a.mk()
  val n: b.BN = b.mk()
  t = t * 10 + match m {
    a.Msg.X -> 1
    a.Msg.Y -> 2
  }
  t = t * 10 + match n {
    b.BN.X -> 3
    b.BN.Y -> 4
  }
  val r: i64 = tryit() catch e {
    if e is b.BN.Y { return t * 10 + 7 }
    if e is a.Msg.Y { return t * 10 + 8 }
    return t * 10 + 9
  }
  return r
}
""",
  "r2_local": H + """
error LM { Y, X }
struct LB { w: i64 }
impl LB {
  fn make(w: i64) -> LB { return LB { w: w + 500 } }
  fn get(self) -> i64 { return self.w * 2 }
}
fn tryit() -> i64 ! AnyError { val v: i64 = a.fail()?; return v }
fn trylocal() -> i64 ! AnyError { raise LM.Y }
fn main() -> i64 {
  val x: a.Box = a.Box.make(3)
  val y: LB = LB.make(4)
  var t: i64 = x.get() + y.get()
  val r: i64 = tryit() catch e {
    if e is LM.Y { return t * 10 + 7 }
    if e is a.Msg.Y { return t * 10 + 8 }
    return t * 10 + 9
  }
  return r
}
fn main2() -> i64 {
  val r: i64 = trylocal() catch e {
    if e is a.Msg.Y { return 8 }
    if e is LM.Y { return 7 }
    return 9
  }
  return r
}
""",
  "r3_trait": H + """
trait Show { fn show(self) -> i64 }
struct LB { w: i64 }
impl Show for LB { fn show(self) -> i64 { return self.w } }
impl Show for a.Box { fn show(self) -> i64 { return self.w + 100 } }
fn use<T: Show>(x: T) -> i64 { return x.show() }
fn main() -> i64 {
  val x: a.Box = a.Box.make(3)
  val y: LB = LB { w: 4 }
  return use(x) * 1000 + use(y)
}
""",
  # ---- 检查器 ----
  "c01_field": H + "struct LB { v: i64 }\nfn f(x: a.Box) -> i64 { return x.v }\n",
  "c01b_field": H + "struct LB { v: i64 }\nfn g(x: LB) -> i64 { return x.w }\n",
  "c01c_field_ok": H + "struct LB { v: i64 }\nfn f(x: a.Box, y: LB) -> i64 { return x.w + y.v }\n",
  "c02_method": H + "struct LB { v: i64 }\nimpl LB { fn twice(self) -> i64 { return self.v * 2 } }\nfn f(x: a.Box) -> i64 { return x.twice() }\n",
  "c02b_assoc": H + "struct LB { v: i64 }\nfn g() -> LB { return LB.make(1) }\n",
  "c02c_method_ok": H + "struct LB { v: i64 }\nimpl LB { fn twice(self) -> i64 { return self.v * 2 } }\nfn f(x: a.Box, y: LB) -> i64 { return x.get() + y.twice() }\n",
  "c03_bound": H + "trait Show { fn show(self) -> i64 }\nstruct LB { v: i64 }\nimpl Show for LB { fn show(self) -> i64 { return self.v } }\nfn use<T: Show>(x: T) -> i64 { return x.show() }\nfn f(x: a.Box) -> i64 { return use(x) }\n",
  "c03b_bound_ok": H + "trait Show { fn show(self) -> i64 }\nstruct LB { v: i64 }\nimpl Show for LB { fn show(self) -> i64 { return self.v } }\nfn use<T: Show>(x: T) -> i64 { return x.show() }\nfn f(x: LB) -> i64 { return use(x) }\n",
  "c04_dyn": H + "trait Show { fn show(self) -> i64 }\nstruct Pair { d: dyn Show }\nstruct LB { v: i64 }\nimpl Show for LB { fn show(self) -> i64 { return self.v } }\nfn f() -> i64 {\n  var x = a.Box.make(1)\n  val p = Pair { d: x }\n  return p.d.show()\n}\n",
  "c05_generic": H + "error LM { X }\nstruct Wrap<T> { v: T }\nfn f(w: Wrap<a.Msg>) -> Wrap<LM> { return w }\n",
  "c05b_generic_ok": H + "error LM { X }\nstruct Wrap<T> { v: T }\nfn f(w: Wrap<a.Msg>) -> Wrap<lib.a.Msg> { return w }\n",
  "c06_fntype": H + "error LM { X }\nfn f(g: fn() -> a.Msg) -> fn() -> LM { return g }\n",
  "c07_nullable": H + "error LM { X }\nfn f(x: a.Msg?) -> LM? { return x }\n",
  "c08_tuple": H + "error LM { X }\nfn f(x: (a.Msg, i64)) -> (LM, i64) { return x }\n",
  "c08b_slice": H + "error LM { X }\nfn f(x: []a.Msg) -> []LM { return x }\n",
  "c09_ab_struct": H + "fn f(x: a.Box) -> b.BX { return x }\n",
  "c09b_ab_arg": H + "fn f(m: a.Msg) -> i64 { return b.take(m) }\n",
  "c09c_ab_ok": H + "fn f(m: a.Msg, n: b.BN) -> i64 { return a.take(m) + b.take(n) }\n",
  "c10_alias_ok": H + "fn f(x: b.AM) -> a.Msg { return x }\n",
  "c10b_alias_bad": H + "fn f(x: b.AM) -> b.BN { return x }\n",
  "c11_effect_bad": H + "fn f() -> i64 { return a.noisy() }\n",
  "c11b_effect_ok": H + "fn f() -> i64 { return b.BF() }\n",
  "c11c_effect_local": H + "fn noisy() -> i64 { return 3 }\nfn f() -> i64 { return noisy() }\n",
  "c12_move": H + "fn take(own r: a.Res) -> i64 { return 1 }\nstruct LR { v: i64 }\nfn f(own r: a.Res) -> i64 {\n  val k: i64 = take(r)\n  return take(r)\n}\n",
  "c12b_move_local": H + "struct LR { v: Vec<i64> }\nfn take(own r: LR) -> i64 { return 1 }\nfn f(own r: LR) -> i64 {\n  val k: i64 = take(r)\n  return take(r)\n}\n",
  "c13_orphan": H + "struct LB { v: i64 }\nimpl a.Box { fn z(self) -> i64 { return 1 } }\n",
  "c13b_inherent_ok": H + "struct LB { v: i64 }\nimpl LB { fn z(self) -> i64 { return 1 } }\nfn f(x: LB) -> i64 { return x.z() }\n",
  "c15_gparam": H + "fn f<GB>(x: GB) -> i64 { return x.w }\n",
  "c15b_gparam_local": "module case\nstruct LB { w: i64 }\nfn f<LB>(x: LB) -> i64 { return x.w }\n",
  "c16_self": H + "struct LB { v: i64 }\nimpl LB { fn mk() -> Self { return Self { v: 1 } } fn bad() -> Self { return a.Box.make(1) } }\n",
  "c18_lit": H + "struct LB { v: i64 }\nfn f() -> a.Box { return a.Box { v: 1 } }\n",
  "c18b_lit": H + "struct LB { v: i64 }\nfn g() -> LB { return LB { w: 1 } }\n",
  "c18c_lit_ok": H + "struct LB { v: i64 }\nfn f() -> lib.a.Box { return a.Box { w: 1 } }\nfn g() -> LB { return LB { v: 1 } }\n",
  "c19_nohead": "import lib.a\nstruct LB { v: i64 }\nfn f(x: a.Box) -> LB { return x }\nfn g(x: a.Box) -> i64 { return x.v }\n",
  "c19b_nohead_ok": "import lib.a\nstruct LB { v: i64 }\nfn f(x: a.Box, y: LB) -> i64 { return x.w + y.v }\n",
  "c20_pat": H + "fn f(m: a.Msg) -> i64 {\n  return match m {\n    b.BN.X -> 1\n    b.BN.Y -> 2\n  }\n}\n",
  "c20b_pat_local": H + "error LM { X, Y }\nfn f(m: a.Msg) -> i64 {\n  return match m {\n    LM.X -> 1\n    LM.Y -> 2\n  }\n}\n",
  "c20c_is": H + "error LM { X, Y }\nfn f(m: a.Msg) -> i64 {\n  if m is LM.X { return 1 }\n  return 0\n}\n",
  "c21_val_local_fn": H + "fn mk() -> i64 { return 5 }\nfn f() -> i64 { return mk() }\nfn g() -> a.Msg { return a.mk() }\n",
  "c21b_val_local_fn_bad": H + "fn mk() -> i64 { return 5 }\nfn f() -> a.Msg { return mk() }\n",
  "c22_err_chan": H + "error LM { X }\nfn g() -> i64 ! LM { raise a.Msg.X }\n",
  "c22b_err_chan_ok": H + "error LM { X }\nfn g() -> i64 ! a.Msg { raise a.Msg.X }\nfn h() -> i64 ! LM { raise LM.X }\n",
}

# 同名版 / 改名版的替换
SAME = {"LM": "Msg", "LB": "Box", "LR": "Res", "GB": "Box", "BN": "Msg", "BX": "Box", "BF": "noisy"}
REN = {"LM": "Lmsg", "LB": "Lbox", "LR": "Lres", "GB": "Gbox", "BN": "Bmsg", "BX": "Bbox", "BF": "bquiet"}

import re
def sub(s, table):
    return re.sub(r"\b(LM|LB|LR|GB|BN|BX|BF)\b", lambda m: table[m.group(1)], s)

shutil.rmtree(OUT, ignore_errors=True)
for name, body in UNITS.items():
    for tag, table in (("same", SAME), ("ren", REN)):
        d = os.path.join(OUT, f"{name}.{tag}")
        os.makedirs(os.path.join(d, "lib"))
        open(os.path.join(d, "case.jn"), "w").write(sub(body, table))
        open(os.path.join(d, "Tapestry.toml"), "w").write(CASE_TOML)
        open(os.path.join(d, "lib", "Tapestry.toml"), "w").write(LIB_TOML)
        open(os.path.join(d, "lib", "mod.jni"), "w").write(LIB_FACADE)
        open(os.path.join(d, "lib", "a.jn"), "w").write(LIB_A)
        open(os.path.join(d, "lib", "b.jn"), "w").write(sub(LIB_B, table))
print(len(UNITS), "units")
