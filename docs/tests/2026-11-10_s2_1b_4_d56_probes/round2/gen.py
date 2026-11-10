import os, sys
out = sys.argv[1]
LIBTOML = '[package]\nname = "lib"\n\n[modules]\na = { path = "a.jn", vis = "pub" }\nb = { path = "b.jn", vis = "pub" }\n'
MODJNI = '```jenny_decl\nmodule lib\n\npub import lib.a\npub import lib.b\n```\n'
A = '''module lib.a
pub type AM = i64
pub type V<T> = Vec<T>
pub struct Box { pub w: i64 }
pub trait Tr { fn n(self) -> i64 }
pub error Lm { P, Q }
'''
B = '''module lib.b
import lib.a
pub type AM = str
pub type V<T> = Vec<T>
pub type CM = a.AM
pub struct Bx { pub v: i64 }
'''
CASES = {
 # 别名同名异源
 'x1_bAM_to_i64': ('import lib.a\nimport lib.b\nfn f(x: b.AM) -> i64 { return x }', 'E0345'),
 'x2_aAM_to_str': ('import lib.a\nimport lib.b\nfn f(x: a.AM) -> str { return x }', 'E0345'),
 'x3_both_ok':    ('import lib.a\nimport lib.b\nfn f(x: a.AM) -> i64 { return x }\nfn g(x: b.AM) -> str { return x }', 'ACCEPT'),
 'x4_member_imp': ('import lib.b.{AM}\nfn f(x: AM) -> i64 { return x }', 'E0345'),
 'x5_chain_ok':   ('import lib.b\nfn f(x: b.CM) -> i64 { return x }', 'ACCEPT'),
 'x5b_chain_bad': ('import lib.b\nfn f(x: b.CM) -> str { return x }', 'E0345'),
 'x6_generic':    ('import lib.b\nfn f(own x: b.V<str>) -> Vec<i64> { return x }', 'E0345'),
 'x6b_generic_ok':('import lib.b\nfn f(own x: b.V<i64>) -> Vec<i64> { return x }', 'ACCEPT'),
 'x7_local_alias':('import lib.b\ntype AM = bool\nfn f(x: AM) -> str { return x }', 'E0345'),
 'x7b_local_ok':  ('import lib.b\ntype AM = bool\nfn f(x: AM, y: b.AM) -> bool { val s: str = y\n  return x }', 'ACCEPT'),
 # 失败关闭的新分支：泛型、内建、错误类型
 'g1_tparam_field':('fn f<T>(x: T) -> i64 { return x.foo }', '?'),
 'g2_err_field':  ('error Lm { A, B }\nfn f(x: Lm) -> i64 { return x.nope }', 'E0339'),
 'g3_err_msg_ok': ('error Lm { A, B }\nfn f(x: Lm) -> String { return x.message() }', 'ACCEPT'),
 'g4_ext_err_field':('import lib.a\nfn f(x: a.Lm) -> i64 { return x.nope }', 'E0339'),
 'g5_ext_err_ok': ('import lib.a\nfn f(x: a.Lm) -> String { return x.message() }', 'ACCEPT'),
 'g6_dyn_same':   ('import lib.a\ntrait Tr { fn m(self) -> i64 }\nfn f(x: heap dyn Tr) -> i64 { return x.m() }', 'ACCEPT'),
 'g6b_dyn_wrong': ('import lib.a\ntrait Tr { fn m(self) -> i64 }\nfn f(x: heap dyn Tr) -> i64 { return x.n() }', 'E0339'),
 'g7_enum_field': ('enum En { P(i64), Q }\nfn f(x: En) -> i64 { return x.nope }', 'E0339'),
 'g8_undecl':     ('fn f(x: Foo) -> i64 { return x.kind }', 'E0347'),
}
for n,(body,exp) in CASES.items():
    d = os.path.join(out, n); os.makedirs(d+'/lib', exist_ok=True)
    open(d+'/Tapestry.toml','w').write('[package]\nname = "case"\n\n[dependencies]\nlib = { path = "lib" }\n')
    open(d+'/case.jn','w').write('module case\n'+body+'\n')
    open(d+'/expect','w').write(exp+'\n')
    open(d+'/lib/Tapestry.toml','w').write(LIBTOML); open(d+'/lib/mod.jni','w').write(MODJNI)
    open(d+'/lib/a.jn','w').write(A); open(d+'/lib/b.jn','w').write(B)
