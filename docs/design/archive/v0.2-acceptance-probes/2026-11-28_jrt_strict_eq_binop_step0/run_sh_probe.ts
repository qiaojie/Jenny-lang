// Step 0 probe runner: 80-cell E28 SH/ control-flow shell matrix + 28 adversarial
// ?? / catch / typed-variable probes (108 cases total).
// Run from repository root:
//   node docs/tests/2026-11-28_jrt_strict_eq_binop_step0/run_sh_probe.ts

import { checkerVerdict, type Unit } from "../../../compiler/src/backend/js/corpus.ts";
import { collectDecls, driveRet, load, type Decls, type Loaded } from "../../../compiler/src/backend/js/run.ts";

const PRE = `
pub error E1 { X }
fn ei64(fail: bool) -> i64 ! E1 { if fail { raise E1.X }; return 10 }
fn etup(fail: bool) -> (i64, i64) ! E1 { if fail { raise E1.X }; return (10, 20) }
fn eu8t(fail: bool) -> (u8, u8) ! E1 { if fail { raise E1.X }; return (10, 20) }
fn earr(fail: bool) -> [2]i64 ! E1 { if fail { raise E1.X }; return [10, 20] }
fn fi() -> i64 { return 1 }
fn fb() -> bool { return true }
`;

interface Case {
  readonly id: string;
  readonly body: string;
  readonly retTy?: string;
  readonly expect: "accept" | "reject";
  readonly expectCode?: string;
  readonly expectRet?: string;
}

const cases: readonly Case[] = [
  // ---- Part A: 80-cell SH/ matrix ({if, match, catch, ??} × 4 positions × 4 sources) ----
  // if
  { id: "SH/if/exp/lit", body: `val r: i64 = if true { 7 } else { 8 }\nreturn r`, expect: "accept", expectRet: "7" },
  { id: "SH/if/exp/lit_oob", body: `val r: u8 = if true { 1 } else { 300 }\nreturn 0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/if/exp/typed", body: `val a: i64 = 3\nval b: i64 = 9\nval r: i64 = if false { a } else { b }\nreturn r`, expect: "accept", expectRet: "9" },
  { id: "SH/if/exp/mix_cont_ok", body: `val t: (i64, i64) = (1, 2)\nval r: (i64, i64) = if false { t } else { (3, 4) }\nreturn r.p0`, expect: "accept", expectRet: "3" },
  { id: "SH/if/exp/mix_cont_bad", body: `val t: (i64, i64) = (1, 2)\nval r: (i64, i64) = if false { t } else { (2.5, 4) }\nreturn r.p0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/if/exp/cross_fam", body: `val r: i64 = if true { 1 } else { true }\nreturn r`, expect: "reject", expectCode: "E0345" },
  { id: "SH/if/noexp/lit", body: `return (if true { 7 } else { 8 }) + 1`, expect: "accept", expectRet: "8" },
  { id: "SH/if/noexp/typed", body: `val a: i64 = 3\nval b: i64 = 9\nreturn (if false { a } else { b }) + 1`, expect: "accept", expectRet: "10" },
  { id: "SH/if/noexp/mix_cont_ok", body: `val t: (i64, i64) = (1, 2)\nreturn (if false { t } else { (3, 4) }).p0`, expect: "accept", expectRet: "3" },
  { id: "SH/if/noexp/mix_cont_bad_f", body: `val t: (i64, i64) = (1, 2)\nreturn (if false { t } else { (2.5, 4) }).p0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/if/noexp/mix_cont_bad_u8", body: `val t: (u8, u8) = (1, 2)\nreturn (if false { t } else { (300, 4) }).p0.as<i64>()`, expect: "reject", expectCode: "E0313" },
  { id: "SH/if/noexp/cross_fam", body: `val b: bool = (if true { 1 } else { true }) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "SH/if/top_disc/lit", body: `if true { 1 } else { 2 }\nreturn 11`, expect: "accept", expectRet: "11" },
  { id: "SH/if/top_disc/typed", body: `if true { fi() } else { fi() }\nreturn 12`, expect: "accept", expectRet: "12" },
  { id: "SH/if/top_disc/mix_cont", body: `val t: (i64, i64) = (1, 2)\nif true { t } else { (3, 4) }\nreturn 13`, expect: "accept", expectRet: "13" },
  { id: "SH/if/top_disc/cross_fam", body: `if true { fi() } else { fb() }\nreturn 14`, expect: "accept", expectRet: "14" },
  { id: "SH/if/nest_disc/lit", body: `if true { if false { 1 } else { 2 } } else { }\nreturn 21`, expect: "accept", expectRet: "21" },
  { id: "SH/if/nest_disc/typed", body: `if true { if false { fi() } else { fi() } } else { }\nreturn 22`, expect: "accept", expectRet: "22" },
  { id: "SH/if/nest_disc/mix_cont", body: `val t: (i64, i64) = (1, 2)\nif true { if false { t } else { (3, 4) } } else { }\nreturn 23`, expect: "accept", expectRet: "23" },
  { id: "SH/if/nest_disc/cross_fam", body: `if true { if false { fi() } else { fb() } } else { }\nreturn 24`, expect: "accept", expectRet: "24" },

  // match
  { id: "SH/match/exp/lit", body: `val k: i64 = 1\nval r: i64 = match k { 0 -> { 7 } _ -> { 8 } }\nreturn r`, expect: "accept", expectRet: "8" },
  { id: "SH/match/exp/lit_oob", body: `val k: i64 = 1\nval r: u8 = match k { 0 -> { 1 } _ -> { 300 } }\nreturn 0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/match/exp/typed", body: `val k: i64 = 0\nval a: i64 = 3\nval b: i64 = 9\nval r: i64 = match k { 0 -> { a } _ -> { b } }\nreturn r`, expect: "accept", expectRet: "3" },
  { id: "SH/match/exp/mix_cont_ok", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nval r: (i64, i64) = match k { 0 -> { t } _ -> { (5, 6) } }\nreturn r.p0`, expect: "accept", expectRet: "5" },
  { id: "SH/match/exp/mix_cont_bad", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nval r: (i64, i64) = match k { 0 -> { t } _ -> { (2.5, 6) } }\nreturn r.p0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/match/exp/cross_fam", body: `val k: i64 = 1\nval r: i64 = match k { 0 -> { 1 } _ -> { true } }\nreturn r`, expect: "reject", expectCode: "E0345" },
  { id: "SH/match/noexp/lit", body: `val k: i64 = 1\nreturn (match k { 0 -> { 7 } _ -> { 8 } }) + 1`, expect: "accept", expectRet: "9" },
  { id: "SH/match/noexp/typed", body: `val k: i64 = 0\nval a: i64 = 3\nval b: i64 = 9\nreturn (match k { 0 -> { a } _ -> { b } }) + 1`, expect: "accept", expectRet: "4" },
  { id: "SH/match/noexp/mix_cont_ok", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nreturn (match k { 0 -> { t } _ -> { (5, 6) } }).p0`, expect: "accept", expectRet: "5" },
  { id: "SH/match/noexp/mix_cont_bad", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nreturn (match k { 0 -> { t } _ -> { (2.5, 6) } }).p0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/match/noexp/cross_fam", body: `val k: i64 = 1\nval b: bool = (match k { 0 -> { 1 } _ -> { true } }) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "SH/match/top_disc/lit", body: `val k: i64 = 1\nmatch k { 0 -> { 1 } _ -> { 2 } }\nreturn 31`, expect: "accept", expectRet: "31" },
  { id: "SH/match/top_disc/typed", body: `val k: i64 = 1\nmatch k { 0 -> { fi() } _ -> { fi() } }\nreturn 32`, expect: "accept", expectRet: "32" },
  { id: "SH/match/top_disc/mix_cont", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nmatch k { 0 -> { t } _ -> { (3, 4) } }\nreturn 33`, expect: "accept", expectRet: "33" },
  { id: "SH/match/top_disc/cross_fam", body: `val k: i64 = 1\nmatch k { 0 -> { fi() } _ -> { fb() } }\nreturn 34`, expect: "accept", expectRet: "34" },
  { id: "SH/match/nest_disc/lit", body: `val k: i64 = 1\nif true { match k { 0 -> { 1 } _ -> { 2 } } } else { }\nreturn 41`, expect: "accept", expectRet: "41" },
  { id: "SH/match/nest_disc/typed", body: `val k: i64 = 1\nif true { match k { 0 -> { fi() } _ -> { fi() } } } else { }\nreturn 42`, expect: "accept", expectRet: "42" },
  { id: "SH/match/nest_disc/mix_cont", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nif true { match k { 0 -> { t } _ -> { (3, 4) } } } else { }\nreturn 43`, expect: "accept", expectRet: "43" },
  { id: "SH/match/nest_disc/cross_fam", body: `val k: i64 = 1\nif true { match k { 0 -> { fi() } _ -> { fb() } } } else { }\nreturn 44`, expect: "accept", expectRet: "44" },

  // catch
  { id: "SH/catch/exp/lit", body: `val r: i64 = ei64(true) catch 7\nreturn r`, expect: "accept", expectRet: "7" },
  { id: "SH/catch/exp/lit_oob", body: `val r: (u8, u8) = eu8t(true) catch (300, 1)\nreturn 0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/catch/exp/typed", body: `val x: i64 = 9\nval r: i64 = ei64(true) catch x\nreturn r`, expect: "accept", expectRet: "9" },
  { id: "SH/catch/exp/mix_cont_ok", body: `val r: (i64, i64) = etup(true) catch (5, 6)\nreturn r.p0`, expect: "accept", expectRet: "5" },
  { id: "SH/catch/exp/mix_cont_bad", body: `val r: (i64, i64) = etup(true) catch (2.5, 6)\nreturn r.p0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/catch/exp/cross_fam", body: `val r: i64 = ei64(true) catch true\nreturn r`, expect: "reject", expectCode: "E0345" },
  { id: "SH/catch/noexp/lit", body: `return (ei64(true) catch 7) + 1`, expect: "accept", expectRet: "8" },
  { id: "SH/catch/noexp/typed", body: `val x: i64 = 9\nreturn (ei64(true) catch x) + 1`, expect: "accept", expectRet: "10" },
  { id: "SH/catch/noexp/mix_cont_ok", body: `return (etup(true) catch (5, 6)).p0`, expect: "accept", expectRet: "5" },
  { id: "SH/catch/noexp/mix_cont_bad", body: `return (etup(true) catch (2.5, 6)).p0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/catch/noexp/cross_fam", body: `val b: bool = (ei64(true) catch true) == 10\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "SH/catch/top_disc/lit", body: `ei64(true) catch 7\nreturn 51`, expect: "accept", expectRet: "51" },
  { id: "SH/catch/top_disc/typed", body: `ei64(true) catch fi()\nreturn 52`, expect: "accept", expectRet: "52" },
  { id: "SH/catch/top_disc/mix_cont", body: `etup(true) catch (3, 4)\nreturn 53`, expect: "accept", expectRet: "53" },
  { id: "SH/catch/top_disc/cross_fam", body: `ei64(true) catch fb()\nreturn 54`, expect: "accept", expectRet: "54" },
  { id: "SH/catch/nest_disc/lit", body: `if true { ei64(true) catch 7 } else { }\nreturn 61`, expect: "accept", expectRet: "61" },
  { id: "SH/catch/nest_disc/typed", body: `if true { ei64(true) catch fi() } else { }\nreturn 62`, expect: "accept", expectRet: "62" },
  { id: "SH/catch/nest_disc/mix_cont", body: `if true { etup(true) catch (3, 4) } else { }\nreturn 63`, expect: "accept", expectRet: "63" },
  { id: "SH/catch/nest_disc/cross_fam", body: `if true { ei64(true) catch fb() } else { }\nreturn 64`, expect: "accept", expectRet: "64" },

  // ??
  { id: "SH/coal/exp/lit", body: `val o: i64? = null\nval r: i64 = o ?? 7\nreturn r`, expect: "accept", expectRet: "7" },
  { id: "SH/coal/exp/lit_oob", body: `val o: u8? = null\nval r: u8 = o ?? 300\nreturn 0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/coal/exp/typed", body: `val o: i64? = null\nval x: i64 = 9\nval r: i64 = o ?? x\nreturn r`, expect: "accept", expectRet: "9" },
  { id: "SH/coal/exp/mix_cont_ok", body: `val o: (i64, i64)? = null\nval r: (i64, i64) = o ?? (5, 6)\nreturn r.p0`, expect: "accept", expectRet: "5" },
  { id: "SH/coal/exp/mix_cont_bad", body: `val o: (i64, i64)? = null\nval r: (i64, i64) = o ?? (2.5, 6)\nreturn r.p0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/coal/exp/cross_fam", body: `val o: i64? = null\nval r: i64 = o ?? true\nreturn r`, expect: "reject", expectCode: "E0345" },
  { id: "SH/coal/noexp/lit", body: `val o: i64? = null\nreturn (o ?? 7) + 1`, expect: "accept", expectRet: "8" },
  { id: "SH/coal/noexp/typed", body: `val o: i64? = null\nval x: i64 = 9\nreturn (o ?? x) + 1`, expect: "accept", expectRet: "10" },
  { id: "SH/coal/noexp/mix_cont_ok", body: `val o: (i64, i64)? = null\nreturn (o ?? (5, 6)).p0`, expect: "accept", expectRet: "5" },
  { id: "SH/coal/noexp/mix_cont_bad", body: `val o: (i64, i64)? = null\nreturn (o ?? (2.5, 6)).p0`, expect: "reject", expectCode: "E0313" },
  { id: "SH/coal/noexp/mix_cont_bad_u8", body: `val o: (u8, u8)? = null\nreturn (o ?? (300, 6)).p0.as<i64>()`, expect: "reject", expectCode: "E0313" },
  { id: "SH/coal/noexp/cross_fam_cmp", body: `val o: i64? = null\nval b: bool = (o ?? true) == 10\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "SH/coal/noexp/cross_fam_add", body: `val o: i64? = null\nreturn (o ?? true) + 1`, expect: "reject", expectCode: "E0345" },
  { id: "SH/coal/noexp/cross_fam_tup", body: `val o: (i64, bool)? = null\nval b: bool = (o ?? (1, 2)).p1\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "SH/coal/top_disc/lit", body: `val o: i64? = null\no ?? 7\nreturn 71`, expect: "accept", expectRet: "71" },
  { id: "SH/coal/top_disc/typed", body: `val o: i64? = null\no ?? fi()\nreturn 72`, expect: "accept", expectRet: "72" },
  { id: "SH/coal/top_disc/mix_cont", body: `val o: (i64, i64)? = null\no ?? (3, 4)\nreturn 73`, expect: "accept", expectRet: "73" },
  { id: "SH/coal/top_disc/cross_fam", body: `val o: i64? = null\no ?? fb()\nreturn 74`, expect: "accept", expectRet: "74" },
  { id: "SH/coal/nest_disc/lit", body: `val o: i64? = null\nif true { o ?? 7 } else { }\nreturn 81`, expect: "accept", expectRet: "81" },
  { id: "SH/coal/nest_disc/typed", body: `val o: i64? = null\nif true { o ?? fi() } else { }\nreturn 82`, expect: "accept", expectRet: "82" },
  { id: "SH/coal/nest_disc/mix_cont", body: `val o: (i64, i64)? = null\nif true { o ?? (3, 4) } else { }\nreturn 83`, expect: "accept", expectRet: "83" },
  { id: "SH/coal/nest_disc/cross_fam", body: `val o: i64? = null\nif true { o ?? fb() } else { }\nreturn 84`, expect: "accept", expectRet: "84" },

  // ---- Part B: 28 adversarial ?? / catch / typed-variable probes ----
  { id: "ADV/coal_cross_eq_rhs", body: `val o: i64? = 10\nval b: bool = (o ?? true) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_cross_eq_lhs", body: `val o: i64? = 10\nval b: bool = (o ?? true) == 10\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_float_into_i64_eq", body: `val o: i64? = 10\nval b: bool = (o ?? 2.5) == 2.5\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0313" },
  { id: "ADV/coal_float_into_i64_eq_int", body: `val o: i64? = 10\nval b: bool = (o ?? 2.5) == 10\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0313" },
  { id: "ADV/coal_arr_float_into_i64", body: `val o: [2]? i64 = [1, 2]\nreturn (o ?? [2.5, 6])[0]`, expect: "reject", expectCode: "E0313" },
  { id: "ADV/coal_tup_300_u8_cmp", body: `val o: (u8, u8)? = null\nval b: bool = (o ?? (300, 6)).p0 == 1\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0313" },
  { id: "ADV/coal_tup_float_i64_cmp", body: `val o: (i64, i64)? = null\nval b: bool = (o ?? (2.5, 6)).p0 == 1\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0313" },
  { id: "ADV/coal_tup_bool_i64_cmp", body: `val o: (i64, i64)? = null\nval b: bool = (o ?? (true, 6)).p0 == 1\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_tup_int_bool_cmp", body: `val o: (i64, bool)? = null\nval b: bool = (o ?? (1, 2)).p1 == true\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/catch_float_into_i64_eq", body: `val b: bool = (ei64(false) catch 2.5) == 2.5\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0313" },
  { id: "ADV/catch_cross_eq_rhs", body: `val b: bool = (ei64(false) catch true) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/catch_arr_float_into_i64", body: `return (earr(true) catch [2.5, 6])[0]`, expect: "reject", expectCode: "E0313" },
  { id: "ADV/catch_tup_bool_i64_cmp", body: `val b: bool = (etup(true) catch (true, 6)).p0 == 1\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_top_disc_cross", body: `val o: i64? = 10\no ?? true\nreturn 1`, expect: "accept", expectRet: "1" },
  { id: "ADV/coal_nest_disc_cross", body: `val o: i64? = 10\nif true { o ?? true } else { }\nreturn 1`, expect: "accept", expectRet: "1" },
  { id: "ADV/coal_exp_none_lit_nat", body: `val r: i64 = (null ?? 7)\nreturn r`, expect: "accept", expectRet: "7" },
  { id: "ADV/coal_noexp_none_lit_nat", body: `return (null ?? 7) + 1`, expect: "accept", expectRet: "8" },
  { id: "ADV/coal_noexp_none_cross_eq", body: `val o: bool? = null\nval b: bool = (o ?? 1) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_var_bool_eq_rhs", body: `val o: i64? = 10\nval x: bool = true\nval b: bool = (o ?? x) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_var_bool_eq_lhs", body: `val o: i64? = 10\nval x: bool = true\nval b: bool = (o ?? x) == 10\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_var_f64_eq_rhs", body: `val o: i64? = 10\nval x: f64 = 2.5\nval b: bool = (o ?? x) == 2.5\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_var_f64_eq_lhs", body: `val o: i64? = 10\nval x: f64 = 2.5\nval b: bool = (o ?? x) == 10\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_var_tup_p0", body: `val o: (i64, i64)? = (10, 20)\nval x: (bool, i64) = (true, 2)\nreturn (o ?? x).p0`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_var_tup_p0_null", body: `val o: (i64, i64)? = null\nval x: (bool, i64) = (true, 2)\nval r: i64 = (o ?? x).p0\nreturn r`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_var_tup_cmp_null", body: `val o: (i64, i64)? = null\nval x: (bool, i64) = (true, 2)\nval b: bool = (o ?? x).p0 == 1\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/coal_var_str_cmp_null", body: `val o: i64? = null\nval s: String = "hi"\nval b: bool = (o ?? s) == 1\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/catch_var_bool_eq_rhs", body: `val x: bool = true\nval b: bool = (ei64(false) catch x) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
  { id: "ADV/catch_var_f64_eq_lhs", body: `val x: f64 = 2.5\nval b: bool = (ei64(true) catch x) == 10\nreturn if b { 1 } else { 0 }`, expect: "reject", expectCode: "E0345" },
];

let bad = 0;
for (const c of cases) {
  const src = `${PRE}\nfn f() -> ${c.retTy ?? "i64"} {\n${c.body}\n}\n`;
  const u: Unit = { id: c.id, corpus: "spec_corpus", files: [{ name: `${c.id}.jn`, text: src }], knownGap: false };
  const cv = checkerVerdict(u);
  if (c.expect === "reject") {
    const ok = cv.verdict === "rejected" && (c.expectCode === undefined || cv.codes.some((x) => x.startsWith(c.expectCode!)));
    if (!ok) {
      bad++;
      console.log(`❌ ${c.id}: expect reject(${c.expectCode}), got ${cv.verdict} [${cv.codes.join(",")}]`);
    }
  } else {
    if (cv.verdict !== "accepted") {
      bad++;
      console.log(`❌ ${c.id}: expect accept, got ${cv.verdict} [${cv.codes.join(",")}]`);
    } else {
      const ld: Loaded = load(cv.asts.map((ast) => ({ file: ast.span.file, ast })), 50_000);
      const d: Decls = collectDecls(cv.asts);
      const r = driveRet(ld, d.fns.get("f")!, d, 0);
      if (r.outcome.kind !== "pass" || (c.expectRet !== undefined && r.value !== c.expectRet)) {
        bad++;
        console.log(`❌ ${c.id}: jrt failed: ${r.outcome.kind} (${r.outcome.detail}) val=${r.value} expect=${c.expectRet}`);
      }
    }
  }
}
console.log(`SH/ step0 probe: ${cases.length} cases, ${bad} mismatches.`);
process.exit(bad > 0 ? 1 : 0);
