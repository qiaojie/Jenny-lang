import os, sys
out = sys.argv[1]

def mod(name, W, base):
    return f'''module case.{name}
pub struct {W}<T> {{ pub v: T }}
impl {W}<i64> {{
  pub fn k(self) -> i64 {{ return {base+1} }}
}}
impl {W}<bool> {{
  pub fn k(self) -> i64 {{ return {base+2} }}
}}
impl<T> {W}<T> {{
  pub fn g(self) -> i64 {{ return {base+7} }}
}}
pub fn mi(v: i64) -> {W}<i64> {{ return {W} {{ v: v }} }}
pub fn mb(v: bool) -> {W}<bool> {{ return {W} {{ v: v }} }}
'''

for tag, WB in (('same', 'W'), ('ren', 'Wb')):
    d = os.path.join(out, 's1_spec.' + tag)
    os.makedirs(d, exist_ok=True)
    open(d + '/Tapestry.toml', 'w').write('[package]\nname = "case"\n\n[modules]\na = { path = "a.jn", vis = "pkg" }\nb = { path = "b.jn", vis = "pkg" }\n')
    open(d + '/a.jn', 'w').write(mod('a', 'W', 0))
    open(d + '/b.jn', 'w').write(mod('b', WB, 10))
    open(d + '/case.jn', 'w').write(f'''module case
import case.a
import case.b
fn ua<T>(x: a.W<T>) -> i64 {{ return x.g() }}
fn ub<T>(x: b.{WB}<T>) -> i64 {{ return x.g() }}
fn main() -> i64 {{
  assert(a.mi(1).k() == 1)
  assert(a.mb(true).k() == 2)
  assert(b.mi(1).k() == 11)
  assert(b.mb(true).k() == 12)
  assert(a.mi(1).g() == 7)
  assert(b.mb(true).g() == 17)
  assert(ua(a.mi(1)) == 7)
  assert(ub(b.mb(true)) == 17)
  return 0
}}
''')
