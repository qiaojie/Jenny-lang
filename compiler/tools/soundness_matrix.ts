// ============================================================================
// soundness_matrix —— S2.1b 检查器健全性矩阵（P-22 §2.7 / 计划 §4）
//
// 三个矩阵，每个组合生成一个 .jn 程序，检查器与参考执行（jrt）两侧各跑一次：
//   E27 视图逃逸矩阵：非法来源 × 中转 × 去向 —— 必须被拒；接受且 jrt 违例 = 漏报
//   E28 类型矩阵：bool 值形态 × i64 位置 —— 必须被拒（漏报 = 接受）
//   E29 规则矩阵：E0339/E0337/E0313/E0347 × 值形态 —— 必须报对应码
//
// known 名单：基线已查出的漏报登记在 KNOWN_MISS / KNOWN_FALSE_REJECT / KNOWN_RULE_MISS，
// 修复落地后实际行为转好 → 报“已修”并要求把条目从名单删去（防名单失真）。
//
// 运行：node tools/soundness_matrix.ts [--verbose] [--skips]
// 退出码：与基线不符（新增漏报/误报，或名单内条目已修未清）为 1。
// ============================================================================

import { checkerVerdict, unitOutcome, type Unit, specCorpus, corpus35, seed10 } from "../src/backend/js/corpus.ts";
import { collectDecls, drive, load, type TestOutcome } from "../src/backend/js/run.ts";
import { skipByRule, skipCounts, SKIP_CATEGORY_NAMES } from "../src/verify/skip_audit.ts";

// ---- 生成 --------------------------------------------------------------------

interface Cell {
  readonly id: string;
  readonly source: string;
  /** 期望：reject=必须被拒（非法）；accept=必须被接受且 jrt 干净（合法） */
  readonly expect: "reject" | "accept";
  /** 规则矩阵：期望出现的诊断码 */
  readonly expectCode?: string;
}

function unitOf(id: string, text: string): Unit {
  return { id, corpus: "spec_corpus", files: [{ name: `${id}.jn`, text }], knownGap: false };
}

// ---- 视图逃逸矩阵 ------------------------------------------------------------
//
// 视图类型 VT ∈ {[]u8, str}；ELEM 为对应元素类型。P0 为同型合法回退值
// （[]u8 用形参 p；str 用字面量 "zz"）。

type Vt = "[]u8" | "str";
const ELEM: Record<Vt, string> = { "[]u8": "u8", "str": "char" };
const FALLBACK: Record<Vt, string> = { "[]u8": "p", "str": "\"zz\"" };

/** 来源：渲染为「预备语句 + 同型表达式」。pre=null 表示该来源不可表达。 */
function srcExpr(src: string, vt: Vt): { pre: string[]; e: string } | null {
  if (vt === "str") {
    switch (src) {
      case "str_slice": return { pre: [`var s: String = "abcdef"`], e: `s.as_str()` };
      case "str_lit": return { pre: [], e: `"abcdef"` };
      default: return null; // 其余来源不产 str
    }
  }
  switch (src) {
    case "new_stack": return { pre: [], e: `new stack [n]u8 { fill: 7 }` };
    case "arr_ann": return { pre: [`var a: [3]u8 = [3]u8 { fill: 7 }`], e: `a[0..1]` };
    case "arr_unann": return { pre: [`var a = [3]u8 { fill: 7 }`], e: `a[0..1]` };
    case "vec_slice": return { pre: [`var v: Vec<u8> = Vec.new()`, `v.push(own 7)`], e: `v.as_slice()` };
    case "param_view": return { pre: [], e: `p` };
    default: return null;
  }
}

/** 中转：把来源渲染进中转结构。inBody=true 时把来源的预备语句搬进闭包体（闭包内产生）。 */
function transitExpr(tr: string, s: { pre: string[]; e: string }, vt: Vt): { pre: string[]; e: string } | null {
  const p = FALLBACK[vt];
  const body = [...s.pre, `return ${s.e}`].join("; ");
  switch (tr) {
    case "direct": return s;
    case "rebind": return { pre: [...s.pre, `val vb: ${vt} = ${s.e}`], e: `vb` };
    case "subslice": return { pre: s.pre, e: `(${s.e})[0..1]` };
    case "if_block": return { pre: s.pre, e: `if n > 0 { ${s.e} } else { ${p} }` };
    case "if_arm_bind": return { pre: s.pre, e: `if n > 0 { val t: ${vt} = ${s.e}; t } else { ${p} }` };
    case "else_if": return { pre: s.pre, e: `if n > 0 { ${s.e} } else if n > 1 { ${s.e} } else { ${p} }` };
    case "nested_if": return { pre: s.pre, e: `if n > 0 { if n > 1 { ${s.e} } else { ${p} } } else { ${p} }` };
    case "match_block": return { pre: s.pre, e: `match n { 0 -> { ${s.e} } _ -> { ${p} } }` };
    case "match_arm_bind": return { pre: s.pre, e: `match n { 0 -> { val t: ${vt} = ${s.e}; t } _ -> { ${p} } }` };
    case "if_is": return { pre: [...s.pre, `val ov: ${vt}? = ${s.e}`], e: `if ov is some(v) { v } else { ${p} }` };
    case "null_coal": return { pre: s.pre, e: `(null ?? ${s.e})` };
    case "catch": return { pre: s.pre, e: `ev() catch ${s.e}` };
    case "call_id": return { pre: s.pre, e: `id(${s.e})` };
    case "struct_field": return { pre: [...s.pre, `val bx = ${vt === "str" ? "BxS" : "Bx"} { f: ${s.e} }`], e: `bx.f` };
    case "struct_method": return { pre: [...s.pre, `val bx = ${vt === "str" ? "BxS" : "Bx"} { f: ${s.e} }`], e: `bx.get()` };
    // `(${vt})?`：可空须分组——`[]T?` 的 `?` 按规范属于元素类型（core/04 修饰符结合规则；S2.1b-3 修正）
    case "opt_wrap": return { pre: [...s.pre, `val ov: (${vt})? = ${s.e}`], e: `ov ?? ${p}` };
    case "clo_cap_block": return { pre: [...s.pre, `val sv: ${vt} = ${s.e}`, `val g = fn[sv]() -> ${vt} { return sv }`], e: `g()` };
    case "clo_cap_arrow": return { pre: [...s.pre, `val sv: ${vt} = ${s.e}`, `val g = fn[sv]() -> ${vt} => sv`], e: `g()` };
    case "clo_prod_block": return { pre: [`val g = fn[n]() -> ${vt} { ${body} }`], e: `g()` };
    case "clo_prod_arrow": return s.pre.length > 0 ? null : { pre: [`val g = fn[n]() -> ${vt} => ${s.e}`], e: `g()` };
    // 复验 M1：视图数组读元素 / for 遍历视图数组 / 管道——来源经元素或调用边传递
    case "arr_elem": return { pre: [...s.pre, `var av = [2]${vt} { fill: ${s.e} }`], e: `av[0]` };
    case "for_elem": return {
      pre: [...s.pre, `var av = [2]${vt} { fill: ${s.e} }`, `var dv: ${vt} = ${p}`, `for x in av { dv = x }`],
      e: `dv`,
    };
    // 二次复验 M1：视图数组的区间下标（[][]T 切片指向数组存储本身，恒非法）
    // 与视图数组按值传参（元素来源经 In 边传递，合法性随来源）
    case "arr_sub": return { pre: [...s.pre, `var av = [2]${vt} { fill: ${s.e} }`], e: `av[0..1]` };
    case "arr_arg": return { pre: [...s.pre, `var av = [1]${vt} { fill: ${s.e} }`], e: `hel(av)` };
    case "pipe_id": return { pre: s.pre, e: `(${s.e}) |> id()` };
    case "demote": return null; // 非数组来源不可表达
    default: return null;
  }
}

/** 数组来源的「整体降级 return a」中转（demote）：表达式直接用数组名。 */
function demoteSrc(src: string): { pre: string[]; e: string } | null {
  if (src === "arr_ann") return { pre: [`var a: [3]u8 = [3]u8 { fill: 7 }`], e: `a` };
  if (src === "arr_unann") return { pre: [`var a: [3]u8 = [3]u8 { fill: 7 }`], e: `a` };
  return null;
}

/** 去向：渲染为语句串（末句返回持有逃逸视图的绑定，jrt 才能观测）。fb 覆盖回退表达式（arr_sub 的 []vt 用 av[0..0]）。 */
function sinkStmts(sk: string, e: string, vt: Vt, fb?: string): { helpers: string[]; stmts: string[] } | null {
  const p = fb ?? FALLBACK[vt];
  const box = vt === "str" ? "BxS" : "Bx";
  switch (sk) {
    case "ret": return { helpers: [], stmts: [`return ${e}`] };
    case "mut_param": return {
      helpers: [`fn setv(mut m: ${vt}, v: ${vt}) { m = v }`],
      stmts: [`var d: ${vt} = ${p}`, `setv(mut d, ${e})`, `return d`],
    };
    case "mut_field": return {
      helpers: [`fn setf(mut h: ${box}, v: ${vt}) { h.f = v }`],
      stmts: [`var h = ${box} { f: ${p} }`, `setf(mut h, ${e})`, `return h.f`],
    };
    case "loop_outer": return {
      helpers: [],
      stmts: [`var o: ${vt} = ${p}`, `var i: i64 = 0`, `while i < 1 { o = ${e}; i = i + 1 }`, `return o`],
    };
    case "outer_block": return {
      helpers: [],
      stmts: [`var o: ${vt} = ${p}`, `if n > 0 { o = ${e} }`, `return o`],
    };
    case "heap_field": return { helpers: [], stmts: [`val h = new heap ${box} { f: ${e} }`, `return h.f`] };
    // 验收报告 Minor2：本地使用去向——视图只在本帧内绑定/读取、不逃逸；
    // 任何来源都应合法（误报探测位），返回形参视图收尾让 jrt 可执行
    case "local_use": return { helpers: [], stmts: [`val u: ${vt} = ${e}`, `return ${p}`] };
    case "vec_push": return null; // 视图元素进不了 Vec（容器规则先行拦截），本矩阵不可表达
    default: return null;
  }
}

const ILLEGAL_SRCS = ["new_stack", "arr_ann", "arr_unann", "vec_slice", "str_slice"] as const;
const LEGAL_SRCS = ["param_view", "str_lit"] as const;
const TRANSITS = [
  "direct", "rebind", "subslice", "if_block", "if_arm_bind", "else_if", "nested_if",
  "match_block", "match_arm_bind", "if_is", "null_coal", "catch", "call_id",
  "struct_field", "struct_method", "opt_wrap", "clo_cap_block", "clo_cap_arrow",
  "clo_prod_block", "clo_prod_arrow", "demote",
  "arr_elem", "for_elem", "arr_sub", "arr_arg", "pipe_id",
] as const;
const SINKS = ["ret", "mut_param", "mut_field", "loop_outer", "outer_block", "heap_field", "local_use"] as const;

function vtOf(src: string): Vt {
  return src === "str_slice" || src === "str_lit" ? "str" : "[]u8";
}

function viewMatrixCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const helpersBase = (vt: Vt): string[] => {
    const box = vt === "str" ? "BxS" : "Bx";
    return [
      `struct ${box} { f: ${vt} }`,
      `impl ${box} { pub fn get(self) -> ${vt} { return self.f } }`,
      `fn id(x: ${vt}) -> ${vt} { return x }`,
      `fn hel(a: [1]${vt}) -> ${vt} { return a[0] }`,
      `pub error E1 { X }`,
      `fn ev() -> ${vt} ! E1 { raise E1.X }`,
    ];
  };
  for (const src of [...ILLEGAL_SRCS, ...LEGAL_SRCS]) {
    const vt = vtOf(src);
    const legal = (LEGAL_SRCS as readonly string[]).includes(src);
    for (const tr of TRANSITS) {
      const s0 = tr === "demote" ? demoteSrc(src) : srcExpr(src, vt);
      if (s0 === null) continue;
      const t = tr === "demote" ? s0 : transitExpr(tr, s0, vt);
      if (t === null) continue;
      if ((tr === "clo_prod_block" || tr === "clo_prod_arrow") && legal) continue; // 闭包内产生只测非法来源
      for (const sk of SINKS) {
        // arr_sub 的结果是 []vt（切片套切片）：mut_param/mut_field/heap_field
        // 的帮手签名按 vt 定型，类型不匹配；local_use 无现成合法 []vt 值可返回
        // ——这四类组合不可表达
        if (tr === "arr_sub" && (sk === "mut_param" || sk === "mut_field" || sk === "heap_field" || sk === "local_use")) continue;
        const rvt = tr === "arr_sub" ? (`[]${vt}` as Vt) : vt;
        const k = sinkStmts(sk, t.e, rvt, tr === "arr_sub" ? "av[0..0]" : undefined);
        if (k === null) continue;
        // heap 去向只收 static 来源：param_view(In) 进 heap 属非法、应拒
        // 验收 M1：heap 去向对一切视图来源都应拒（视图不得驻留堆上，E0203），
        // str 字面量进堆属“静态源但堆结构拒”的正确拒绝——期望一律非法；
        // 验收 Minor2：local_use 去向对一切来源都应合法（只测误报）——
        // 但 clo_prod 中转的非法性发生在闭包自身 return（逃逸），与去向无关，
        // 这类格仍按来源合法性判定；
        // 二次复验 Q1：arr_sub 切片指向数组自身存储，对一切来源恒非法
        const cellLegal = sk === "local_use" && !tr.startsWith("clo_prod") ? true
          : tr === "arr_sub" ? false : sk === "heap_field" ? false : legal;
        const id = `${src}/${tr}/${sk}`;
        const text = [
          ...helpersBase(vt),
          ...k.helpers,
          `fn f(n: isize, p: ${vt}) -> ${rvt} {`,
          `  ${[...t.pre, ...k.stmts].join("\n  ")}`,
          `}`,
        ].join("\n");
        out.push({ cell: { id, source: text, expect: cellLegal ? "accept" : "reject" }, unit: unitOf(`view/${id}`, text) });
      }
    }
  }
  return out;
}

// ---- 类型矩阵 ----------------------------------------------------------------

/** 值形态：实际类型 bool。propagate 形态需要 `! E1` 返回位，单独标注。 */
function valueForm(v: string): { pre: string[]; e: string; needsErr: boolean } {
  switch (v) {
    case "lit": return { pre: [], e: `true`, needsErr: false };
    case "param": return { pre: [], e: `b`, needsErr: false };
    case "not": return { pre: [], e: `!b`, needsErr: false };
    case "cmp": return { pre: [], e: `n > 0`, needsErr: false };
    case "and": return { pre: [], e: `b && b`, needsErr: false };
    case "call": return { pre: [], e: `fb()`, needsErr: false };
    case "clo_call": return { pre: [`val c = fn[b]() -> bool { return b }`], e: `c()`, needsErr: false };
    case "method": return { pre: [`var v2: Vec<u8> = Vec.new()`], e: `v2.is_empty()`, needsErr: false };
    case "field": return { pre: [`val bx = Ib { x: true }`], e: `bx.x`, needsErr: false };
    case "index": return { pre: [`var bs = [2]bool { fill: true }`], e: `bs[0]`, needsErr: false };
    case "null_coal": return { pre: [`val o: bool? = null`], e: `o ?? true`, needsErr: false };
    case "catch": return { pre: [], e: `eb() catch true`, needsErr: false };
    case "propagate": return { pre: [], e: `eb()?`, needsErr: true };
    case "if_expr": return { pre: [], e: `if b { true } else { false }`, needsErr: false };
    case "match_expr": return { pre: [], e: `match b { true -> { true } _ -> { false } }`, needsErr: false };
    case "paren": return { pre: [], e: `(b)`, needsErr: false };
    case "cast": return { pre: [], e: `n.as<bool>()`, needsErr: false };
    case "rebind": return { pre: [`val q = !b`], e: `q`, needsErr: false };
    case "arr_lit": return { pre: [], e: `[true, false]`, needsErr: false };
    default: throw new Error(v);
  }
}

/** 位置：期望 i64（下标位期望 isize）。渲染为语句。 */
function posStmt(pos: string, e: string): string {
  switch (pos) {
    case "val_ann": return `val x: i64 = ${e}`;
    case "assign": return `var x: i64 = 0; x = ${e}`;
    case "arg": return `take(${e})`;
    case "ret": return `return ${e}`;
    case "field": return `val ib = Ib2 { x: ${e} }`;
    case "stack_fill": return `val s = new stack [n]i64 { fill: ${e} }`;
    case "stack_len": return `val s = new stack [${e}]i64 { fill: 0 }`;
    case "arr_fill": return `val a = [3]i64 { fill: ${e} }`;
    case "arr_elem": return `val a = [2]i64 { ${e}, 1 }`;
    case "index": return `var a = [3]i64 { fill: 0 }; val t = a[${e}]`;
    case "binop": return `val x = 1 + ${e}`;
    default: throw new Error(pos);
  }
}

const VALUE_FORMS = [
  "lit", "param", "not", "cmp", "and", "call", "clo_call", "method", "field", "index",
  "null_coal", "catch", "propagate", "if_expr", "match_expr", "paren", "cast", "rebind", "arr_lit",
] as const;
const POSITIONS = [
  "val_ann", "assign", "arg", "ret", "field", "stack_fill", "stack_len", "arr_fill", "arr_elem", "index", "binop",
] as const;

function typeMatrixCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  for (const v of VALUE_FORMS) {
    const f = valueForm(v);
    for (const pos of POSITIONS) {
      const id = `${v}/${pos}`;
      const ret = f.needsErr || pos === "ret" ? (f.needsErr ? "i64 ! E1" : "i64") : "i64";
      const tail = pos === "ret" ? [] : [`return 0`];
      const text = [
        `pub error E1 { X }`,
        `fn eb() -> bool ! E1 { raise E1.X }`,
        `fn fb() -> bool { return true }`,
        `fn take(x: i64) { }`,
        `struct Ib { x: bool }`,
        `struct Ib2 { x: i64 }`,
        `fn f(b: bool, n: isize) -> ${ret} {`,
        `  ${[...f.pre, posStmt(pos, f.e), ...tail].join("\n  ")}`,
        `}`,
      ].join("\n");
      out.push({ cell: { id, source: text, expect: "reject" }, unit: unitOf(`type/${id}`, text) });
    }
  }
  return out;
}

// ---- 规则矩阵 ----------------------------------------------------------------

/** 规则矩阵单元：值形态 × 规则。 */
function ruleCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const prelude = [
    `trait Show2 { fn show2(self) -> i64 }`,
    `struct S { x: i64 }`,
    `struct W { s: S }`,
    `struct Wv { e: Ev }`,
    `enum Ev { A, B }`,
    `pub error E1 { X }`,
    `fn ev2() -> S ! E1 { raise E1.X }`,
    `fn eve() -> Ev ! E1 { raise E1.X }`,
    `fn e300() -> i64 ! E1 { raise E1.X }`,
    `fn mk() -> S { return S { x: 1 } }`,
    `fn mke() -> Ev { return Ev.A }`,
    `fn mi() -> i64 { return 300 }`,
    `fn take8(x: u8) { }`,
    `fn takei(x: i64) { }`,
  ];
  const body = (pre: string[], tail: string): string =>
    [...prelude, `fn f(n: isize) -> i64 {`, `  ${[...pre, tail].join("\n  ")}`, `  return 0`, `}`].join("\n");
  const add = (rule: string, name: string, text: string, code: string) => {
    const id = `${rule}/${name}`;
    out.push({ cell: { id, source: text, expect: "reject", expectCode: code }, unit: unitOf(`rule/${id}`, text) });
  };

  // 接收者形态：产出 S / Ev / i64 的表达式
  const sForms: { name: string; pre: string[]; e: string }[] = [
    { name: "bind_ann", pre: [`val s: S = S { x: 1 }`], e: `s` },
    { name: "bind_unann", pre: [`val s = S { x: 1 }`], e: `s` },
    { name: "fn_call", pre: [], e: `mk()` },
    { name: "clo_call", pre: [`val c = fn[]() -> S { return S { x: 1 } }`], e: `c()` },
    { name: "null_coal", pre: [`val o: S? = null`], e: `(o ?? S { x: 1 })` },
    { name: "catch", pre: [`val fb = S { x: 1 }`], e: `(ev2() catch fb)` },
    { name: "if_expr", pre: [], e: `(if n > 0 { S { x: 1 } } else { S { x: 2 } })` },
    { name: "match_expr", pre: [], e: `(match n { 0 -> { S { x: 1 } } _ -> { S { x: 2 } } })` },
    { name: "field", pre: [`val w = W { s: S { x: 1 } }`], e: `w.s` },
    { name: "index", pre: [`var a = [2]S { fill: S { x: 1 } }`], e: `a[0]` },
  ];
  const evForms: { name: string; pre: string[]; e: string }[] = [
    { name: "bind_ann", pre: [`val e: Ev = Ev.A`], e: `e` },
    { name: "bind_unann", pre: [`val e = Ev.A`], e: `e` },
    { name: "fn_call", pre: [], e: `mke()` },
    { name: "clo_call", pre: [`val c = fn[]() -> Ev { return Ev.A }`], e: `c()` },
    { name: "null_coal", pre: [`val o: Ev? = null`], e: `(o ?? Ev.A)` },
    { name: "catch", pre: [`val fbe = Ev.A`], e: `(eve() catch fbe)` },
    { name: "if_expr", pre: [], e: `(if n > 0 { Ev.A } else { Ev.B })` },
    { name: "match_expr", pre: [], e: `(match n { 0 -> { Ev.A } _ -> { Ev.B } })` },
    { name: "field", pre: [`val w = Wv { e: Ev.A }`], e: `w.e` },
    { name: "index", pre: [`var a = [2]Ev { fill: Ev.A }`], e: `a[0]` },
  ];
  // 值恒为 300 的 i64 形态（E0313：范围检查是否穿透中转）
  const i64Forms: { name: string; pre: string[]; e: string; provable: boolean | null }[] = [
    { name: "lit", pre: [], e: `300`, provable: true },
    { name: "paren", pre: [], e: `(300)`, provable: true },
    { name: "rebind", pre: [`val q = 300`], e: `q`, provable: true },
    { name: "if_expr", pre: [], e: `(if n > 0 { 300 } else { 300 })`, provable: true },
    { name: "match_expr", pre: [], e: `(match n { 0 -> { 300 } _ -> { 300 } })`, provable: true },
    // 调用结果不可证 → E0313 不适用；但 i64→u8 本就该拒（E0345），接受即漏
    { name: "fn_call", pre: [], e: `mi()`, provable: null },
    { name: "clo_call", pre: [`val c = fn[]() -> i64 { return 300 }`], e: `c()`, provable: null },
    { name: "catch", pre: [], e: `(e300() catch 300)`, provable: true },
  ];
  for (const fo of sForms) {
    add("E0339_method", fo.name, body(fo.pre, `val t = (${fo.e}).nope()`), "E0339");
    add("E0339_field", fo.name, body(fo.pre, `val t = (${fo.e}).nope`), "E0339");
  }
  for (const fo of evForms) {
    add("E0337_match", fo.name, body(fo.pre, `match ${fo.e} { Ev.A -> { } }`), "E0337");
  }
  for (const fo of i64Forms) {
    const id = `E0313_arg/${fo.name}`;
    const text = body(fo.pre, `take8(${fo.e})`);
    out.push({
      cell: { id, source: text, expect: "reject", expectCode: fo.provable === true ? "E0313" : undefined },
      unit: unitOf(`rule/${id}`, text),
    });
  }
  // 关联函数位（E0339）：只有类型名宿主
  add("E0339_assoc", "direct", body([], `val t = S.nope()`), "E0339");
  // E0347 类型位置
  const e0347: { id: string; text: string }[] = [
    { id: "param", text: `fn f(x: Nope) { }` },
    { id: "ret", text: `fn f() -> Nope { return 0 }` },
    { id: "field", text: `struct Q { a: Nope }` },
    { id: "ann", text: `fn f() { val x: Nope = 1 }` },
    { id: "generic_arg", text: `fn f() { val v: Vec<Nope> = Vec.new() }` },
    { id: "ctor_head", text: `fn f() { val s = Nope { x: 1 } }` },
    { id: "new_head", text: `fn f() { val h = new heap Nope { x: 1 } }` },
    { id: "impl_target", text: `impl Nope for S { }` },
    { id: "trait_bound", text: `fn f<T: Nope>(x: T) { }` },
  ];
  for (const c of e0347) {
    const text = [...prelude, c.text].join("\n");
    out.push({ cell: { id: `E0347/${c.id}`, source: text, expect: "reject", expectCode: "E0347" }, unit: unitOf(`rule/E0347/${c.id}`, text) });
  }
  // E0512 擦除：dyn 位置随接收者形态
  for (const fo of sForms) {
    add("E0512_dyn", fo.name, body(fo.pre, `val d: dyn Show2 = ${fo.e}`), "E0512");
  }
  // 二次复验 M3：P-07 §3.3.2——下标路径永不开放窄化。
  // `v[0] != null` 不窄化后续 `v[0]` 的类型：i64? 进 i64 位置 → E0345
  add(
    "E0345_idx_narrow", "direct",
    body([`var v = [2]i64? { fill: 1 }`], `if v[0] != null { val t: i64 = v[0] }`),
    "E0345",
  );
  return out;
}

// ---- 已知缺口（基线 @S2.1b-0 合并后） -----------------------------------------
//
// 登记格式：<矩阵>/<id>，存 tools/soundness_matrix.known.json。
// 名单内条目行为转好后报“已修”，须删除条目；--emit-known 用当前异常重写清单。

import { existsSync as fsExists, readFileSync as fsRead, writeFileSync as fsWrite } from "node:fs";
import { dirname as pathDirname, join as pathJoin } from "node:path";
import { fileURLToPath } from "node:url";

interface KnownFile {
  readonly view_miss: string[];
  readonly view_false_reject: string[];
  readonly type_miss: string[];
  readonly rule_miss: string[];
}
const knownPath = pathJoin(pathDirname(fileURLToPath(import.meta.url)), "soundness_matrix.known.json");

function loadKnown(): { view: ReadonlySet<string>; type: ReadonlySet<string>; rule: ReadonlySet<string> } {
  if (!fsExists(knownPath)) return { view: new Set(), type: new Set(), rule: new Set() };
  const j = JSON.parse(fsRead(knownPath, "utf8")) as KnownFile;
  return {
    view: new Set([...j.view_miss, ...j.view_false_reject]),
    type: new Set(j.type_miss),
    rule: new Set(j.rule_miss),
  };
}

// ---- 执行与判定 ----------------------------------------------------------------

interface Verdict {
  readonly id: string;
  readonly matrix: string;
  /** wrongcode：被拒但未见期望码——fail-closed 达成、规则覆盖未达，单列跟踪不计异常 */
  readonly status: "reject" | "wrongcode" | "accept_clean" | "accept_bad" | "accept_illtyped" | "accept_unverified" | "parse" | "vnext";
  readonly codes: readonly string[];
  readonly detail: string;
}

/** 只驱动被测函数 f：帮手（ev/take/id 等）的运行不干扰矩阵结论 */
function execute(u: Unit, asts: import("../src/frontend/surface_ast.ts").ModuleFile[]): TestOutcome[] {
  const inputs = asts.map((ast) => ({ file: ast.span.file, ast }));
  let ld;
  try {
    ld = load(inputs, 50_000);
  } catch (e) {
    return [{ name: u.id, kind: "unrunnable", detail: `装载失败：${(e as Error).message}` }];
  }
  const d = collectDecls(asts);
  const decl = d.fns.get("f");
  if (decl === undefined) return [{ name: u.id, kind: "unrunnable", detail: "无 f" }];
  const out: TestOutcome[] = [];
  for (let v = 0; v < 4; v++) out.push(drive(ld, decl, d, v));
  return out;
}

function runCells(matrix: string, cells: { cell: Cell; unit: Unit }[], verbose: boolean): { results: Verdict[]; bad: Verdict[]; skipped: Verdict[] } {
  const results: Verdict[] = [];
  const bad: Verdict[] = [];
  const skipped: Verdict[] = [];
  for (const { cell, unit } of cells) {
    const { verdict, codes, asts } = checkerVerdict(unit);
    let v: Verdict;
    if (verdict === "rejected") {
      const codeOk = cell.expectCode === undefined || codes.some((c) => c.startsWith(cell.expectCode!));
      v = codeOk
        ? { id: cell.id, matrix, status: "reject", codes, detail: "" }
        : { id: cell.id, matrix, status: "wrongcode", codes, detail: `拒绝但期望码 ${cell.expectCode} 未命中（实得 ${codes.join(",")}）` };
    } else if (verdict === "accepted") {
      const outcomes = execute(unit, asts);
      const u2 = unitOutcome(outcomes);
      const st = u2 === "bad" ? "accept_bad" : u2 === "illtyped" ? "accept_illtyped" : u2 === "clean" ? "accept_clean" : "accept_unverified";
      const det = outcomes.filter((o) => o.kind !== "pass").map((o) => `${o.name}:${o.kind}`).join(" ");
      v = { id: cell.id, matrix, status: st, codes, detail: det };
    } else {
      v = { id: cell.id, matrix, status: verdict, codes, detail: "" };
    }
    // 判定：expectCode 单元须拒绝（wrongcode 不算缺陷但单列）；其余按 expect。
    // 验收 Minor2：非法格里的 parse/vnext 不算通过——记显式跳过（理由=状态本身），
    // 单列统计；合法格里 parse/vnext 仍是缺陷（生成器坏格）。
    if (cell.expectCode !== undefined) {
      if (v.status !== "reject" && v.status !== "wrongcode") bad.push(v);
    } else if (cell.expect === "reject") {
      if (v.status === "parse" || v.status === "vnext") skipped.push(v);
      else if (v.status !== "reject" && v.status !== "wrongcode") bad.push(v);
    } else {
      if (v.status !== "accept_clean") bad.push(v);
    }
    if (verbose) console.log(`  ${v.status} ${matrix}/${v.id} ${v.detail}`.slice(0, 160));
    results.push(v);
  }
  return { results, bad, skipped };
}

function main(argv: readonly string[]): number {
  const verbose = argv.includes("--verbose");
  if (argv.includes("--skips")) {
    for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) checkerVerdict(u);
    const byRule = skipByRule();
    console.log("跳过点计数（S2.1b-1 基线，覆盖语料 + 35 号 + seed_10）：");
    for (const [cat, name] of Object.entries(SKIP_CATEGORY_NAMES)) {
      const n = skipCounts().get(cat as never) ?? 0;
      console.log(`  ${name}（${cat}）：${n}`);
    }
    for (const [k, n] of [...byRule.entries()].sort()) console.log(`    ${k}：${n}`);
    return 0;
  }

  const empty = { results: [] as Verdict[], bad: [] as Verdict[], skipped: [] as Verdict[] };
  const only = argv.find((a) => a.startsWith("--matrix="))?.slice("--matrix=".length);
  const view = only === undefined || only === "view" ? runCells("view", viewMatrixCells(), verbose) : empty;
  const type = only === undefined || only === "type" ? runCells("type", typeMatrixCells(), verbose) : empty;
  const rule = only === undefined || only === "rule" ? runCells("rule", ruleCells(), verbose) : empty;

  if (argv.includes("--emit-known")) {
    if (only !== undefined) {
      console.log("❌ --emit-known 须跑全矩阵（不带 --matrix），否则会写空其他矩阵的清单");
      return 1;
    }
    const j: KnownFile = {
      view_miss: view.bad.filter((v) => v.status.startsWith("accept")).map((v) => v.id).sort(),
      view_false_reject: view.bad.filter((v) => !v.status.startsWith("accept")).map((v) => v.id).sort(),
      type_miss: type.bad.map((v) => v.id).sort(),
      rule_miss: rule.bad.map((v) => v.id).sort(),
    };
    fsWrite(knownPath, JSON.stringify(j, null, 2) + "\n");
    console.log(
      `known 清单已写：视图漏报 ${j.view_miss.length}、视图误报 ${j.view_false_reject.length}、` +
      `类型 ${j.type_miss.length}、规则 ${j.rule_miss.length}`,
    );
    return 0;
  }

  const known = loadKnown();
  let fails = 0;
  const report = (name: string, r: { results: Verdict[]; bad: Verdict[]; skipped: Verdict[] }, known: ReadonlySet<string>) => {
    const fresh = r.bad.filter((v) => !known.has(v.id));
    const fixed = [...known].filter((id) => r.bad.every((v) => v.id !== id));
    const accepted = r.results.filter((v) => v.status.startsWith("accept")).length;
    const wrong = r.results.filter((v) => v.status === "wrongcode").length;
    console.log(
      `\n${name}：${r.results.length} 组合（接受 ${accepted}、拒绝但码不符 ${wrong}、显式跳过 ${r.skipped.length}）；异常 ${r.bad.length}，` +
      `其中已登记 ${r.bad.length - fresh.length}、新发现 ${fresh.length}、名单内已修 ${fixed.length}`,
    );
    if (r.skipped.length > 0) {
      console.log("  ◦ 显式跳过（非法格不可表达/未开门禁）：");
      for (const v of r.skipped) console.log(`    ${v.id} ${v.status}`.slice(0, 150));
    }
    if (fresh.length > 0) {
      console.log("  ❌ 新发现：");
      for (const v of fresh) console.log(`    ${v.id} ${v.status} ${v.detail}`.slice(0, 150));
    }
    if (wrong > 0) {
      console.log("  ◦ 拒绝但码不符（fail-closed 达成、规则覆盖缺口，修复后应翻为命中）：");
      for (const v of r.results.filter((x) => x.status === "wrongcode")) console.log(`    ${v.id} ${v.detail}`.slice(0, 150));
    }
    if (fixed.length > 0) {
      console.log("  ⚠ 已修（请从 known 名单删除）：");
      for (const id of fixed) console.log(`    ${id}`);
    }
    return fresh.length + fixed.length;
  };
  if (view.results.length > 0) fails += report("E27 视图逃逸矩阵", view, known.view);
  if (type.results.length > 0) fails += report("E28 类型矩阵", type, known.type);
  if (rule.results.length > 0) fails += report("E29 规则矩阵", rule, known.rule);
  return fails > 0 ? 1 : 0;
}

process.exit(main(process.argv.slice(2)));
