import os, re, shutil
ROOT=os.path.dirname(os.path.abspath(__file__)); import sys; OUT=sys.argv[1] if len(sys.argv)>1 else os.path.join(ROOT,"rt")
A="""module case.a
pub error Msg { X, Y }
pub enum Kind { P(i64), Q }
pub struct Box { pub w: i64 }
impl Box {
  pub fn make(w: i64) -> Box { return Box { w: w } }
  pub fn get(self) -> i64 { return self.w }
}
pub fn mk() -> Msg { return Msg.X }
pub fn kind() -> Kind { return Kind.P(5) }
pub fn fail() -> i64 ! Msg { raise Msg.Y }
pub fn num() -> i64 { return 1 }
pub fn mkbox(w: i64) -> Box { return Box.make(w) }
"""
B="""module case.b
pub error BN { Y, X }
pub enum BK { Q, P(i64) }
pub struct BX { pub v: i64, pub w: i64 }
impl BX {
  pub fn make(v: i64) -> BX { return BX { v: v, w: 9 } }
  pub fn get(self) -> i64 { return self.v + 1000 }
}
pub fn mk() -> BN { return BN.Y }
pub fn kind() -> BK { return BK.Q }
pub fn fail() -> i64 ! BN { raise BN.X }
pub fn BF() -> i64 { return 2 }
pub fn mkbx(v: i64) -> BX { return BX.make(v) }
"""
TOML="""[package]
name = "case"

[modules]
a = { path = "a.jn", vis = "pkg" }
b = { path = "b.jn", vis = "pkg" }
"""
H="module case\nimport case.a\nimport case.b\n"
U={
"r1_ab": H+"""
fn tryit() -> i64 ! AnyError { val v: i64 = a.fail()?; return v }
fn tryb() -> i64 ! AnyError { val v: i64 = b.fail()?; return v }
fn main() -> i64 {
  val x: a.Box = a.mkbox(3)
  val y: b.BX = b.mkbx(4)
  assert(x.get() == 3)
  assert(y.get() == 1004)
  assert(y.w == 9)
  val m: a.Msg = a.mk()
  val n: b.BN = b.mk()
  val i: i64 = match m {
    a.Msg.X -> 1
    a.Msg.Y -> 2
  }
  assert(i == 1)
  val j: i64 = match n {
    b.BN.X -> 3
    b.BN.Y -> 4
  }
  assert(j == 4)
  val k: i64 = match a.kind() {
    a.Kind.P(z) -> z
    a.Kind.Q -> 0
  }
  assert(k == 5)
  val l: i64 = match b.kind() {
    b.BK.P(z) -> z
    b.BK.Q -> 77
  }
  assert(l == 77)
  assert(a.num() + b.BF() == 3)
  assert(c1() == 0)
  assert(c2() == 0)
  return 0
}
fn c1() -> i64 {
  val r: i64 = tryit() catch e {
    if e is b.BN.Y { return 1 }
    if e is b.BN.X { return 2 }
    if e is a.Msg.Y { return 0 }
    return 3
  }
  return 4
}
fn c2() -> i64 {
  val r2: i64 = tryb() catch e {
    if e is a.Msg.X { return 1 }
    if e is a.Msg.Y { return 2 }
    if e is b.BN.X { return 0 }
    return 3
  }
  return 4
}
""",
"r2_local": H+"""
error LM { Y, X }
struct LB { w: i64, z: i64 }
impl LB {
  fn make(w: i64) -> LB { return LB { w: w + 500, z: 1 } }
  fn get(self) -> i64 { return self.w * 2 }
}
fn mk() -> LM { return LM.X }
fn num() -> i64 { return 40 }
fn tryit() -> i64 ! AnyError { val v: i64 = a.fail()?; return v }
fn trylocal() -> i64 ! AnyError { raise LM.Y }
fn main() -> i64 {
  val x: a.Box = a.mkbox(3)
  val y: LB = LB.make(4)
  assert(x.get() == 3)
  assert(y.get() == 1008)
  assert(num() + a.num() == 41)
  val i: i64 = match mk() {
    LM.X -> 1
    LM.Y -> 2
  }
  assert(i == 1)
  assert(c1() == 0)
  assert(c2() == 0)
  return 0
}
fn c1() -> i64 {
  val r: i64 = tryit() catch e {
    if e is LM.Y { return 1 }
    if e is a.Msg.Y { return 0 }
    return 3
  }
  return 4
}
fn c2() -> i64 {
  val r2: i64 = trylocal() catch e {
    if e is a.Msg.Y { return 1 }
    if e is LM.Y { return 0 }
    return 3
  }
  return 4
}
""",
"r3_trait": H+"""
trait Show { fn show(self) -> i64 }
struct LB { w: i64 }
impl Show for LB { fn show(self) -> i64 { return self.w } }
impl Show for a.Box { fn show(self) -> i64 { return self.w + 100 } }
impl Show for b.BX { fn show(self) -> i64 { return self.v + 200 } }
fn use<T: Show>(x: T) -> i64 { return x.show() }
fn main() -> i64 {
  val x: a.Box = a.mkbox(3)
  val y: LB = LB { w: 4 }
  val z: b.BX = b.mkbx(5)
  assert(use(x) == 103)
  assert(use(y) == 4)
  assert(use(z) == 205)
  return 0
}
""",
}
SAME={"LM":"Msg","LB":"Box","BN":"Msg","BX":"Box","BK":"Kind","BF":"num"}
REN={"LM":"Lmsg","LB":"Lbox","BN":"Bmsg","BX":"Bbox","BK":"Bkind","BF":"bnum"}
sub=lambda s,t: re.sub(r"\b(LM|LB|BN|BX|BK|BF)\b",lambda m:t[m.group(1)],s)
shutil.rmtree(OUT,ignore_errors=True)
for n,body in U.items():
  for tag,t in (("same",SAME),("ren",REN)):
    d=os.path.join(OUT,f"{n}.{tag}"); os.makedirs(d)
    for fn,c in (("case.jn",body),("a.jn",A),("b.jn",B),("Tapestry.toml",TOML)):
      open(os.path.join(d,fn),"w").write(sub(c,t))
