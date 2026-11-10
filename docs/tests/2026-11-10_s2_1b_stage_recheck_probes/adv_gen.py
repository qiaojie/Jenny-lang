import os,sys
out=sys.argv[1]
A3='val a: [3]u8 = [3]u8 { fill: 1 }'
C={
'v01_struct_field':('R','struct H { s: []u8 }\nfn f() -> H {\n  '+A3+'\n  return H { s: a.as_slice() }\n}'),
'v02_tuple':('R','fn f() -> ([]u8, i64) {\n  '+A3+'\n  return (a.as_slice(), 1)\n}'),
'v03_generic_id':('R','fn id<T>(x: T) -> T { return x }\nfn f() -> []u8 {\n  '+A3+'\n  return id(a.as_slice())\n}'),
'v04_closure_ret':('R','fn f() -> []u8 {\n  '+A3+'\n  val s: []u8 = a.as_slice()\n  val g = fn[s]() -> []u8 => s\n  return g()\n}'),
'v05_heap_closure':('R','fn f() -> heap fn() -> []u8 {\n  '+A3+'\n  val s: []u8 = a.as_slice()\n  return new heap (fn[s]() -> []u8 => s)\n}'),
'v06_loop_assign':('R','fn f(p: []u8) -> u8 {\n  var r: []u8 = p\n  for i in 0..1 {\n    val a: [3]u8 = [3]u8 { fill: 1 }\n    r = a.as_slice()\n  }\n  return r[0]\n}\nfn main() -> i64 {\n  val b: [2]u8 = [2]u8 { fill: 3 }\n  return f(b.as_slice()).as<i64>()\n}'),
'v07_match_arms':('R','fn f(n: i64) -> []u8 {\n  '+A3+'\n  val s: []u8 = a.as_slice()\n  return match n {\n    0 -> s\n    _ -> s\n  }\n}'),
'v08_vec_of_views':('R','fn f() -> Vec<[]u8> {\n  '+A3+'\n  var v: Vec<[]u8> = Vec.new()\n  v.push(own a.as_slice())\n  return v\n}'),
'v09_string_as_str':('R','fn f() -> str {\n  val s: String = String.from_str("x")\n  return s.as_str()\n}'),
'v10_own_param_view':('R','fn f(own v: Vec<u8>) -> []u8 {\n  return v.as_slice()\n}'),
'v11_param_subslice_ok':('A','fn f(p: []u8) -> []u8 {\n  return p[0..1]\n}\nfn main() -> i64 {\n  val b: [2]u8 = [2]u8 { fill: 3 }\n  return f(b.as_slice())[0].as<i64>()\n}'),
'v12_struct_from_param_ok':('A','struct H { s: []u8 }\nfn f(p: []u8) -> H {\n  return H { s: p }\n}\nfn main() -> i64 {\n  val b: [2]u8 = [2]u8 { fill: 3 }\n  val h: H = f(b.as_slice())\n  return h.s[0].as<i64>()\n}'),
'v13_for_mutate':('R','fn f() -> i64 {\n  var v: Vec<i64> = Vec.new()\n  v.push(own 1)\n  for x in v {\n    v.push(own x)\n  }\n  return 0\n}'),
'v14_overwrite_host':('R','fn f() -> u8 {\n  var a: [3]u8 = [3]u8 { fill: 1 }\n  val s: []u8 = a.as_slice()\n  a = [3]u8 { fill: 2 }\n  return s[0]\n}'),
'v15_move_then_use':('R','fn f() -> i64 {\n  val a: Vec<i64> = Vec.new()\n  val b: Vec<i64> = own a\n  return a.len()\n}'),
'v16_branch_move':('R','fn f(c: bool, own v: Vec<i64>) -> i64 {\n  if c {\n    val w: Vec<i64> = own v\n  }\n  return v.len()\n}'),
'v17_vec_push_while_view':('R','fn f() -> i64 {\n  var v: Vec<i64> = Vec.new()\n  v.push(own 1)\n  val s: []i64 = v.as_slice()\n  v.push(own 2)\n  return s[0]\n}'),
'v18_nested_closure':('R','fn f() -> []u8 {\n  '+A3+'\n  val s: []u8 = a.as_slice()\n  val g = fn[s]() -> []u8 {\n    val h = fn[s]() -> []u8 => s\n    return h()\n  }\n  return g()\n}'),
'v19_if_expr_both_local':('R','fn f(c: bool) -> []u8 {\n  '+A3+'\n  val b: [3]u8 = [3]u8 { fill: 2 }\n  return if c { a.as_slice() } else { b.as_slice() }\n}'),
'v20_ok_copy_out':('A','fn f() -> u8 {\n  '+A3+'\n  val s: []u8 = a.as_slice()\n  return s[0]\n}\nfn main() -> i64 { return f().as<i64>() }'),
'v21_nullable_view_ok':('A','fn f(p: []u8) -> i64 {\n  val o: []u8? = p\n  return 0\n}'),
}
for n,(e,b) in C.items():
    d=os.path.join(out,n); os.makedirs(d,exist_ok=True)
    open(d+'/case.jn','w').write(b+'\n'); open(d+'/expect','w').write(e+'\n')
