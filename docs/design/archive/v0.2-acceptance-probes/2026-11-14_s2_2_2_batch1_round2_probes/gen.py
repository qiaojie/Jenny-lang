pre='''struct S { x: i64, t: String }
struct N { y: i64 }
struct H { o: N?, s: S }
impl S {
  fn m(self) -> i64 { return self.x * 10 }
  fn add(self, k: i64) -> i64 { return self.x + k }
  fn again(self) -> S ! EA { if self.x > 100 { raise EA.X(self.x) }
    return S { x: self.x + 1, t: "b".to_string() } }
  fn maybe(self) -> N? ! EA { if self.x > 100 { raise EA.X(self.x) }
    if self.x == 0 { return null }
    return N { y: self.x } }
  fn viaSelf(self) -> i64 ! EA { return self.again()?.x }
}
impl N { fn k(self) -> i64 { return self.y } }
error EA { X(i64) }
error EB { Y(i64) }
fn mk(v: i64) -> S ! EA {
  if v < 0 { raise EA.X(v) }
  return S { x: v, t: "a".to_string() }
}
fn mkany(v: i64) -> S! {
  if v < 0 { raise EA.X(v) }
  return S { x: v, t: "a".to_string() }
}
fn mkn(v: i64) -> N? ! EA {
  if v < 0 { raise EA.X(v) }
  if v == 0 { return null }
  return N { y: v }
}
fn mkh(v: i64) -> H ! EA {
  if v < 0 { raise EA.X(v) }
  if v == 0 { return H { o: null, s: S { x: 0, t: "h".to_string() } } }
  return H { o: N { y: v }, s: S { x: v, t: "h".to_string() } }
}
fn mkopt(v: i64) -> S? { if v < 0 { return null }
  return S { x: v, t: "a".to_string() } }
fn idf(a: i64) -> i64 { return a }
fn gid<T>(a: T) -> T { return a }
fn apply(g: fn(S?) -> i64, o: S?) -> i64 { return g(o) }
'''
EA3='assert((f(3) catch -9) == %s)\n  assert((f(-1) catch -9) == -9)'
def pos(body, val): return ('fn f(v: i64) -> i64 ! EA {\n%s\n}' % body, EA3 % val, 'ok')
def neg(body, code='E0345', ret=' -> i64'): return ('fn f(v: i64)%s {\n%s\n}' % (ret, body), None, code)
C={}
# positions the implementer matrix lacks: each as EA-positive (run) and no-channel negative
POS={
 'compound': ('var a: i64 = 1\n  a += X\n  return a', 4),
 'forsrc': ('var a: i64 = 0\n  for i in 0..X { a = a + 1 }\n  return a', 3),
 'whilecond': ('var a: i64 = 0\n  while X > a { a = a + 1 }\n  return a', 3),
 'matchscrut': ('return match X { 3 -> { 30 } _ -> { 0 } }', 30),
 'matcharm': ('return match v { 3 -> { X } _ -> { X } }', 3),
 'structlit': ('val s: S = S { x: X, t: "q".to_string() }\n  return s.x', 3),
 'arrlit': ('val a: Vec<i64> = [X, 1]\n  return a[0]', 3),
 'index': ('val a: Vec<i64> = [0, 10, 20, 30, 40]\n  return a[X.as<isize>()]', 30),
 'unary': ('return -X', -3),
 'binboth': ('return X * 100 + X', 303),
 'cast': ('val k: i32 = X.as<i32>()\n  return k.as<i64>()', 3),
 'coalesce_r': ('val o: i64? = null\n  return o ?? X', 3),
 'catch_inner': ('val s: S = mk(v)?.again() catch err { return -7 }\n  return s.x', 4),
 'catch_body': ('val k: i64 = mk(0 - v) catch err { return X }\n  return 0', None),
 'ifexpr_cond': ('val k: i64 = if X > 0 { 1 } else { 2 }\n  return k', 1),
 'ifexpr_else': ('val k: i64 = if v > 100 { 1 } else { X }\n  return k', 3),
 'nested_arg': ('return mk(v)?.add(X)', 6),
 'generic_arg': ('val k: i64 = gid(X)\n  return k', 3),
 'paren': ('return (X)', 3),
 'for_body': ('var a: i64 = 0\n  for i in 0..2 { a = a + X }\n  return a', 6),
 'nested_blocks': ('var a: i64 = 0\n  if v > -5 { while a < 1 { if true { X; a = a + 1 } } }\n  return a', 1),
 'closure_in_if': ('var a: i64 = 0\n  if v > -5 { val c = fn[](w: i64) -> i64 ! EA { mk(w)?.x; return mk(w)?.m() }\n    a = c(v)? }\n  return a', 30),
 'field_then_method': ('return mkh(v)?.s.m()', 30),
 'field_then_chain': ('return mkh(v)?.s.again()?.x', 4),
 'unannot_bind': ('val a = X\n  return a + 1', 4),
 'unannot_chain': ('val a = mk(v)?.again()?.again()?\n  return a.x', 5),
 'return_bare_stmt_tail': ('X;\n  mk(v)?.m();\n  mk(v)?.again()?.again()?.m();\n  return 1', 1),
}
for k,(b,val) in POS.items():
    for form,fx,mul in (('f','mk(v)?.x',1),('m','mk(v)?.add(0)',1)):
        body='  '+b.replace('X',fx)
        if val is not None:
            C['a_%s_%s_ok'%(k,form)]=pos(body,val)
        C['a_%s_%s_nochan'%(k,form)]=neg(body)
    C['a_%s_EB'%k]=neg('  '+b.replace('X','mk(v)?.x'),ret=' -> i64 ! EB')
    C['a_%s_anynarrow'%k]=neg('  '+b.replace('X','mkany(v)?.x'),ret=' -> i64 ! EA')
# catch_body positive needs special assertion
C['a_catch_body_run']=('fn f(v: i64) -> i64 ! EA {\n  val s: S = mk(0 - v) catch err { return mk(v)?.x }\n  return 0 - s.x\n}','assert((f(3) catch -9) == 3)\n  assert((f(-2) catch -9) == -2)','ok')
# other body kinds
C['b_method_body']=('fn f(v: i64) -> i64 ! EA { return mk(v)?.viaSelf()? }',EA3%4,'ok')
C['b_method_body_neg']=('impl S { fn bad(self) -> i64 { self.again()?.x; return 1 } }',None,'E0345')
C['b_method_body_neg2']=('impl S { fn bad(self) { self.again()?.m(); } }',None,'E0345')
C['b_generic_body']=('fn h<T>(a: T, v: i64) -> i64 ! EA { mk(v)?.m(); return mk(v)?.again()?.x }\nfn f(v: i64) -> i64 ! EA { return h(1, v)? }',EA3%4,'ok')
C['b_generic_body_neg']=('fn h<T>(a: T, v: i64) -> i64 { mk(v)?.x; return 1 }',None,'E0345')
C['b_test_block']=('test "t" { mk(1)?.x; mk(1)?.m(); val k: i64 = mk(1)?.again()?.x }',None,'ok')
# T? ! E
C['c_nq_field']=('fn f(v: i64) -> i64 ! EA { return mkn(v)?.y ?? -5 }','assert((f(3) catch -9) == 3)\n  assert((f(0) catch -9) == -5)\n  assert((f(-1) catch -9) == -9)','ok')
C['c_nq_paren']=('fn f(v: i64) -> i64 ! EA { return (mkn(v)?)?.y ?? -5 }','assert((f(3) catch -9) == 3)\n  assert((f(0) catch -9) == -5)\n  assert((f(-1) catch -9) == -9)','ok')
C['c_nq_method']=neg('  return mkn(v)?.k()','E0351',' -> i64 ! EA')
C['c_nq_paren_method']=neg('  return (mkn(v)?)?.k()','E0351',' -> i64 ! EA')
C['c_nq_nochan']=neg('  val k: i64? = mkn(v)?.y\n  return 1')
C['c_nq_nullable_ret']=neg('  return mkn(v)?.y','E0345',' -> i64?')
C['c_nq_stmt_nochan']=neg('  mkn(v)?.y;\n  return 1')
C['c_nq_EB']=neg('  mkn(v)?.y;\n  return 1','E0345',' -> i64 ! EB')
C['c_nq_not_i64']=neg('  val k: i64 = mkn(v)?.y\n  return k','E03',' -> i64 ! EA')
C['c_chain_maybe']=('fn f(v: i64) -> i64 ! EA { return mk(v)?.maybe()?.y ?? -5 }','assert((f(3) catch -9) == 3)\n  assert((f(0) catch -9) == -5)\n  assert((f(-1) catch -9) == -9)\n  assert((f(101) catch -9) == -9)','ok')
C['c_chain_maybe_paren']=('fn f(v: i64) -> i64 ! EA { return (((mk(v)?).maybe())?)?.y ?? -5 }','assert((f(3) catch -9) == 3)\n  assert((f(0) catch -9) == -5)\n  assert((f(-1) catch -9) == -9)','ok')
C['c_chain_maybe_method']=neg('  return mk(v)?.maybe()?.k()','E0351',' -> i64 ! EA')
C['c_res_then_nullable_field']=('fn f(v: i64) -> i64 ! EA { return mkh(v)?.o?.y ?? -5 }','assert((f(3) catch -9) == 3)\n  assert((f(0) catch -9) == -5)\n  assert((f(-1) catch -9) == -9)','ok')
C['c_res_then_nullable_method']=neg('  return mkh(v)?.o?.k()','E0351',' -> i64 ! EA')
C['c_nullable_stays']=('fn f(v: i64) -> i64 ! EA { val o: S? = mkopt(v)\n  val k: i64? = o?.x\n  return k ?? -5 }','assert((f(3) catch -9) == 3)\n  assert((f(-1) catch -9) == -5)','ok')
C['c_nullable_method']=neg('  val o: S? = mkopt(v)\n  o?.m();\n  return 1','E0351')
# shadowing across binding scopes
C['d_shadow_closure_param']=('fn f(v: i64) -> i64 ! EA {\n  val s: S ! EA = mk(v)\n  val r: i64 = apply(fn[](s: S?) -> i64 { val k: i64? = s?.x\n    return k ?? -5 }, mkopt(v - 3))\n  return r * 100 + s?.x\n}','assert((f(3) catch -9) == 3)\n  assert((f(2) catch -9) == -498)\n  assert((f(-1) catch -9) == -9)','ok')
C['d_shadow_closure_local']=('fn f(v: i64) -> i64 ! EA {\n  val s: S? = mkopt(v)\n  val c = fn[](w: i64) -> i64 ! EA { val s: S ! EA = mk(w)\n    return s?.m() }\n  val k: i64? = s?.x\n  return idf(c(v)?) + (k ?? 0)\n}',EA3%33,'ok')
C['d_shadow_if_block']=('fn f(v: i64) -> i64 ! EA {\n  val s: S ! EA = mk(v)\n  val r: i64 = 1 + (if v > -5 { val s: S? = mkopt(v)\n    val k: i64? = s?.x\n    k ?? -5 } else { 0 })\n  return r * 100 + s?.x\n}',EA3%403,'ok')
C['d_shadow_match_arm']=('fn f(v: i64) -> i64 ! EA {\n  val s: S ! EA = mk(v)\n  val o: H? = (mkh(v) catch null)\n  val r: i64 = idf(match o { null -> { -5 } some(s) -> { s.o?.y ?? -6 } })\n  return r * 100 + s?.x\n}',EA3%303,'ok')
C['d_shadow_inner_result']=neg('  val s: S? = mkopt(v)\n  val r: i64 = idf(if v > 0 { val s: S ! EA = mk(v)\n    s?.x } else { 0 })\n  return r')
C['d_closure_nochan_in_chan']=neg('  val c = fn[](w: i64) -> i64 { mk(w)?.x; return 1 }\n  return c(v)','E0345',' -> i64 ! EA')
C['d_closure_arg_nochan']=neg('  return apply(fn[](s: S?) -> i64 { mk(1)?.x; return 1 }, null)','E0345',' -> i64 ! EA')
C['d_closure_arg_nochan_m']=neg('  return apply(fn[](s: S?) -> i64 { mk(1)?.m(); return 1 }, null)','E0345',' -> i64 ! EA')
# type not lost
C['e_type_field']=neg('  val a: i64 = mk(v)?.t\n  return a','E03',' -> i64 ! EA')
C['e_type_unannot']=neg('  val a = mk(v)?.t\n  return a + 1','E03',' -> i64 ! EA')
C['e_no_q']=neg('  return mk(v).x','E03',' -> i64 ! EA')
C['e_unknown_member_stmt']=neg('  mk(v)?.nope;\n  return 1','E0',' -> i64 ! EA')
C['e_unknown_method_stmt']=neg('  mk(v)?.again()?.nope();\n  return 1','E0',' -> i64 ! EA')
C['e_mid_EB_stmt']=('impl S { fn toB(self) -> S ! EB { return S { x: self.x, t: "c".to_string() } } }\nfn f(v: i64) -> i64 ! EA { mk(v)?.toB()?.again()?.x; return 1 }',None,'E0345')
C['e_assign_target']=neg('  mk(v)?.x = 3\n  return 1','E0')
import sys
for k,(decl,asserts,exp) in C.items():
    src=pre+decl+'\n'
    if asserts: src+='fn go() -> i64 {\n  '+asserts+'\n  return 1\n}\n'
    open(k+'.jn','w').write(src)
open('expect.tsv','w').write(''.join('%s\t%s\t%s\n'%(k,v[2],'run' if v[1] else '-') for k,v in C.items()))
print(len(C))
