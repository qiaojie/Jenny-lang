import os,sys
out=sys.argv[1]
C={
'r2_closure_view_ok':('A','fn f(p: []u8) -> u8 {\n  val g = fn[p]() -> []u8 { return p }\n  return g()[0]\n}\nfn main() -> i64 {\n  val a: [3]u8 = [3]u8 { fill: 5 }\n  return f(a.as_slice()).as<i64>()\n}'),
'c1a_if_tail_local':('R','fn f(n: i64, p: []u8) -> []u8 {\n  return if n > 0 { val t: []u8 = new stack [n]u8 { fill: 7 }\n    t } else { p }\n}'),
'c1b_is_some':('R','fn g(n: i64, p: []u8) -> []u8 {\n  val o: []u8? = new stack [n]u8 { fill: 7 }\n  val s: []u8 = if o is some(v) { v } else { p }\n  return s\n}'),
'c1c_match_tail':('R','fn f(n: i64, p: []u8) -> []u8 {\n  return match n {\n    0 -> p\n    _ -> { val t: []u8 = new stack [n]u8 { fill: 7 }\n      t }\n  }\n}'),
'c1d_hold_loop':('R','fn f(n: i64, p: []u8) -> []u8 {\n  var hold: []u8 = p\n  for i in 0..2 {\n    hold = if n > 0 { val t: []u8 = new stack [n]u8 { fill: 7 }\n      t } else { p }\n  }\n  return hold\n}'),
'c2_arrow_closure':('R','fn f(n: i64) -> u8 {\n  val g = fn[n]() -> []u8 => new stack [n]u8 { fill: 0 }\n  return g()[0]\n}'),
'c3a_not_len':('R','fn f(b: bool) -> i64 {\n  val s: []u8 = new stack [!b]u8 { fill: 0 }\n  return 0\n}'),
'c3b_closure_len':('R','fn f() -> i64 {\n  val c = fn[]() -> bool => true\n  val s: []u8 = new stack [c()]u8 { fill: 0 }\n  return 0\n}'),
'c3c_qq_len':('R','fn f(o: bool?) -> i64 {\n  val s: []u8 = new stack [o ?? true]u8 { fill: 0 }\n  return 0\n}'),
'c3d_catch_len':('R','error Er { A }\nfn e() -> bool ! Er { return true }\nfn f() -> i64 {\n  val s: []u8 = new stack [e() catch true]u8 { fill: 0 }\n  return 0\n}'),
'c3e_fill_closure':('R','fn f(n: i64) -> i64 {\n  val c = fn[]() -> bool => true\n  val s: []u8 = new stack [n]u8 { fill: c() }\n  return 0\n}'),
'c3f_not_into_i64':('R','fn f(b: bool) -> i64 {\n  val x: i64 = !b\n  return x\n}'),
'n1a_untyped_array_slice':('R','fn f() -> []u8 {\n  var a = [3]u8 { fill: 0 }\n  return a[0..1]\n}'),
'n1b_typed_array_slice':('R','fn g() -> []u8 {\n  var a: [3]u8 = [3]u8 { fill: 0 }\n  return a[0..1]\n}'),
'n1h_array_as_view':('R','fn h() -> []u8 {\n  var a: [3]u8 = [3]u8 { fill: 0 }\n  return a\n}'),
'n1i_as_slice_ret':('R','fn h() -> []u8 {\n  var a: [3]u8 = [3]u8 { fill: 0 }\n  return a.as_slice()\n}'),
'n2a_len_mismatch':('R','fn f() -> i64 {\n  val a: [4]u8 = [3]u8 { fill: 0 }\n  return 0\n}'),
'n2b_fill_len':('R','fn f(n: i64) -> i64 {\n  val s: [][4]u8 = new stack [n][4]u8 { fill: [3]u8 { fill: 0 } }\n  return 0\n}'),
'n2c_arg_len':('R','fn g(a: [4]u8) -> u8 { return a[3] }\nfn f() -> u8 { return g([3]u8 { fill: 0 }) }'),
's86a_param_nope':('R','fn f(x: Nope) -> i64 { return 0 }'),
's86b_field_nope':('R','struct S { a: Nope }'),
's86c_impl_nope':('R','struct P { v: i64 }\nimpl Nope for P { }'),
's86d_bound_nope':('R','fn f<T: Nope>(x: T) -> i64 { return 0 }'),
's86e_method_nope':('R','struct P { v: i64 }\nfn f(p: P) -> i64 { return p.nope() }'),
's86f_field_nope':('R','struct P { v: i64 }\nfn f(p: P) -> i64 { return p.nope }'),
's86g_assoc_nope':('R','struct P { v: i64 }\nfn f() -> i64 { return P.nope() }'),
's86h_match_call':('R','enum E { A, B }\nfn c() -> E { return E.A }\nfn f() -> i64 {\n  return match c() {\n    E.A -> 1\n  }\n}'),
's86i_arg_range':('R','fn c(x: u8) -> u8 { return x }\nfn f() -> u8 { return c(300) }'),
}
for n,(e,b) in C.items():
    d=os.path.join(out,n); os.makedirs(d,exist_ok=True)
    open(d+'/case.jn','w').write(b+'\n'); open(d+'/expect','w').write(e+'\n')
