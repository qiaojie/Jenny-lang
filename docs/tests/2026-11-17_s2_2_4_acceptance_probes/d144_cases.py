# 生成 D144 邻格探针：每格一个文件，name -> (期望, 源码)。期望：A 接受 / R 拒绝（按 next/01 §1.2 第 2 条推）
import os, sys
pre = """struct S { a: i64 }
impl Eq for S { pub fn eq(self, other: S) -> bool { return self.a == other.a } }
impl Ord for S { pub fn cmp(self, other: S) -> Ordering { if self.a < other.a { return Ordering.Less } if self.a > other.a { return Ordering.Greater } return Ordering.Equal } }
struct F { x: f64 }
struct P { a: i64 }
impl P { @operator("==") pub fn eq(self, other: P) -> bool { return self.a == other.a } }
struct Q { a: i64 }
enum E { X, Y }
type Pair = (S, i64)
type FP = (F, i64)
"""
cases = {
 # 名义：S 有 Eq/Ord，Q 自动合成 Eq 无 Ord，F 不满足 Eq，P 用 @operator("==")
 "arr_q_eq": ("A", "fn t(a: [2]Q, b: [2]Q) -> bool { return a == b }"),
 "arr_q_lt": ("R", "fn t(a: [2]Q, b: [2]Q) -> bool { return a < b }"),
 "arr_s_lt": ("A", "fn t(a: [2]S, b: [2]S) -> bool { return a < b }"),
 "arr_p_eq": ("A", "fn t(a: [2]P, b: [2]P) -> bool { return a == b }"),
 "tup_p_eq": ("A", "fn t(a: (P, i64), b: (P, i64)) -> bool { return a == b }"),
 "arr_e_eq": ("A", "fn t(a: [2]E, b: [2]E) -> bool { return a == b }"),
 "arr_e_lt": ("R", "fn t(a: [2]E, b: [2]E) -> bool { return a < b }"),
 "slice_f_eq": ("R", "fn t(a: []F, b: []F) -> bool { return a == b }"),
 "slice_i_lt": ("A", "fn t(a: []i64, b: []i64) -> bool { return a < b }"),
 "arr_str_lt": ("A", "fn t(a: [2]str, b: [2]str) -> bool { return a < b }"),
 "arr_string_eq": ("A", "fn t(a: [2]String, b: [2]String) -> bool { return a == b }"),
 "tup_bool_char_lt": ("A", "fn t(a: (bool, char), b: (bool, char)) -> bool { return a < b }"),
 "arr_f32_eq": ("R", "fn t(a: [2]f32, b: [2]f32) -> bool { return a == b }"),
 "tup_f64_lt": ("R", "fn t(a: (f64, i64), b: (f64, i64)) -> bool { return a < b }"),
 "f32_lt": ("A", "fn t(a: f32, b: f32) -> bool { return a < b }"),
 "alias_pair_eq_arr": ("A", "fn t(a: [2]Pair, b: [2]Pair) -> bool { return a == b }"),
 "alias_fp_eq": ("R", "fn t(a: FP, b: FP) -> bool { return a == b }"),
 "alias_fp_eq_arr": ("R", "fn t(a: [2]FP, b: [2]FP) -> bool { return a == b }"),
 "nested_arr_tup_lt": ("A", "fn t(a: [2](i64, [2]S), b: [2](i64, [2]S)) -> bool { return a < b }"),
 "nested_arr_tup_q_lt": ("R", "fn t(a: [2](i64, [2]Q), b: [2](i64, [2]Q)) -> bool { return a < b }"),
 "nullable_arr_eq": ("A", "fn t(a: ([2]i64)?, b: ([2]i64)?) -> bool { return a == b }"),
 "nullable_arr_f_eq": ("R", "fn t(a: ([2]F)?, b: ([2]F)?) -> bool { return a == b }"),
 "nullable_tup_lt": ("R", "fn t(a: (i64, i64)?, b: (i64, i64)?) -> bool { return a < b }"),
 "mix_nullable_arr": ("A", "fn t(a: ([2]i64)?, b: [2]i64) -> bool { return a == b }"),
 "right_only_nullable_lt": ("R", "fn t(a: i64, b: i64?) -> bool { return a < b }"),
 "right_composite_left_unknown": ("R", "fn t(b: [2]F) -> bool { return [F { x: 1.0 }, F { x: 2.0 }] == b }"),
 "lit_arr_f_eq": ("R", "fn t() -> bool { return [F { x: 1.0 }, F { x: 2.0 }] == [F { x: 1.0 }, F { x: 2.0 }] }"),
 "lit_tup_f_eq": ("R", "fn t() -> bool { return (F { x: 1.0 }, 1) == (F { x: 1.0 }, 1) }"),
 "lit_arr_f64_eq": ("R", "fn t() -> bool { return [1.0, 2.0] == [1.0, 2.0] }"),
 "unit_eq": ("A", "fn t(a: (), b: ()) -> bool { return a == b }"),
 # 泛型
 "gen_eq_arr": ("A", "fn t<T: Eq>(a: [2]T, b: [2]T) -> bool { return a == b }"),
 "gen_ord_tup": ("A", "fn t<T: Ord>(a: (T, i64), b: (T, i64)) -> bool { return a < b }"),
 "gen_eq_tup_lt": ("R", "fn t<T: Eq>(a: (T, i64), b: (T, i64)) -> bool { return a < b }"),
 "gen_free_arr_eq": ("R", "fn t<T>(a: [2]T, b: [2]T) -> bool { return a == b }"),
 "gen_free_eq": ("R", "fn t<T>(a: T, b: T) -> bool { return a == b }"),
 "gen_eq_nullable": ("A", "fn t<T: Eq>(a: T?, b: T?) -> bool { return a == b }"),
 "gen_typeset_arr_eq": ("A", "fn t<T: i64 | u8>(a: [2]T, b: [2]T) -> bool { return a == b }"),
 "gen_typeset_arr_lt": ("A", "fn t<T: i64 | u8>(a: [2]T, b: [2]T) -> bool { return a < b }"),
 "gen_typeset_float_arr_eq": ("R", "fn t<T: i64 | f64>(a: [2]T, b: [2]T) -> bool { return a == b }"),
 "gen_typeset_scalar_lt": ("A", "fn t<T: i64 | f64>(a: T, b: T) -> bool { return a < b }"),
 # 句柄 / 堆 / 容器
 "weak_eq": ("A", "struct N { v: i64 }\nfn t(a: handle N, b: handle N) -> bool { return a == b }"),
 "weak_arr_eq": ("A", "struct N { v: i64 }\nfn t(a: [2](handle N), b: [2](handle N)) -> bool { return a == b }"),
 "weak_tup_eq": ("A", "struct N { v: i64 }\nfn t(a: (handle N, i64), b: (handle N, i64)) -> bool { return a == b }"),
 "weak_lt": ("R", "struct N { v: i64 }\nfn t(a: handle N, b: handle N) -> bool { return a < b }"),
 "weak_arr_lt": ("R", "struct N { v: i64 }\nfn t(a: [2](handle N), b: [2](handle N)) -> bool { return a < b }"),
 "weak_nullable_eq": ("A", "struct N { v: i64 }\nfn t(a: (handle N)?, b: (handle N)?) -> bool { return a == b }"),
 "own_eq": ("R", "struct N { v: i64 }\nfn t(a: handle(own) N, b: handle(own) N) -> bool { return a == b }"),
 "vec_eq": ("R", "fn t(a: Vec<i64>, b: Vec<i64>) -> bool { return a == b }"),
 "arr_vec_eq": ("R", "fn t(a: [2]Vec<i64>, b: [2]Vec<i64>) -> bool { return a == b }"),
 "heap_eq": ("R", "fn t(a: heap S, b: heap S) -> bool { return a == b }"),
 "range_lt": ("R", "fn t(a: Range<i64>, b: Range<i64>) -> bool { return a < b }"),
 "range_eq": ("A", "fn t(a: Range<i64>, b: Range<i64>) -> bool { return a == b }"),
 "arr_range_eq": ("A", "fn t(a: [2]Range<i64>, b: [2]Range<i64>) -> bool { return a == b }"),
 "error_arr_eq": ("R", "error Er { A, B }\nfn t(a: [2]Er, b: [2]Er) -> bool { return a == b }"),
 "anyerr_tup_eq": ("R", "fn t(a: (AnyError, i64), b: (AnyError, i64)) -> bool { return a == b }"),
}
out = sys.argv[1]
os.makedirs(out, exist_ok=True)
with open(os.path.join(out, "EXPECT.txt"), "w") as fx:
  for k, (exp, src) in cases.items():
    open(os.path.join(out, k + ".jn"), "w").write(pre + src + "\n")
    fx.write(f"{k} {exp}\n")
