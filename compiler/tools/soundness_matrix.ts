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
import { collectDecls, drive, driveRet, load, type Decls, type Loaded, type TestOutcome } from "../src/backend/js/run.ts";
import { skipByRule, skipCounts, SKIP_CATEGORY_NAMES } from "../src/verify/skip_audit.ts";

// ---- 生成 --------------------------------------------------------------------

interface Cell {
  readonly id: string;
  readonly source: string;
  /** 期望：reject=必须被拒（非法）；accept=必须被接受且 jrt 干净（合法） */
  readonly expect: "reject" | "accept";
  /** 规则矩阵：期望出现的诊断码 */
  readonly expectCode?: string;
  /** 正例返回值断言（R6）：接受格驱动的 f 返回值经 rt.val 压平后须等于此串 */
  readonly expectRet?: string;
  /** 执行结论断言（R7-B1）：接受格的驱动结论中须出现此 kind（`fail`=测试失败暴露、`fault`=故障暴露） */
  readonly expectOutcome?: "fail" | "fault";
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
    // `(${vt})?`：可空须分组——`[]T?` 的 `?` 按规范属于元素类型，`some` 模式要求宿主本身可空（二次复验 R-B3 模式形态检查抓出）
    case "if_is": return { pre: [...s.pre, `val ov: (${vt})? = ${s.e}`], e: `if ov is some(v) { v } else { ${p} }` };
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
    case "rebind": return { pre: [`val q: bool = !b`], e: `q`, needsErr: false };
    case "arr_lit": return { pre: [], e: `[true, false]`, needsErr: false };
    // 验收 M1/B5/B6：补 heap 字段访问、箭头闭包调用、泛型字段
    case "heap_field": return { pre: [`val h = new heap Ib { x: true }`], e: `h.x`, needsErr: false };
    case "clo_arrow": return { pre: [`val ca = fn[b]() -> bool => b`], e: `ca()`, needsErr: false };
    case "gen_field": return { pre: [`val gb = Gb<bool> { v: true }`], e: `gb.v`, needsErr: false };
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
    // 验收 M1：标注写法——未标注 `val` 会先触 E0311，类型规则走不到
    case "index": return `var a: [3]i64 = [3]i64 { fill: 0 }; val t: i64 = a[${e}]`;
    case "binop": return `val x: i64 = 1 + ${e}`;
    default: throw new Error(pos);
  }
}

const VALUE_FORMS = [
  "lit", "param", "not", "cmp", "and", "call", "clo_call", "method", "field", "index",
  "null_coal", "catch", "propagate", "if_expr", "match_expr", "paren", "cast", "rebind", "arr_lit",
  "heap_field", "clo_arrow", "gen_field",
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
        `struct Gb<T> { v: T }`,
        `fn f(b: bool, n: isize) -> ${ret} {`,
        `  ${[...f.pre, posStmt(pos, f.e), ...tail].join("\n  ")}`,
        `}`,
      ].join("\n");
      out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0345" }, unit: unitOf(`type/${id}`, text) });
    }
  }
  return out;
}

// ---- 正例组（验收 M1：同形态、类型匹配 → 必须接受且 jrt 干净） ------------------
//
// 每个值形态按位置期望类型取对应产出；产不出该类型的形态跳过。
// `index`/`stack_len` 位的下标/长度表达式加 `& 3` 掩码：任何 isize 形态都落进
// 运行时界内（[0,3]），保证 accept 格 jrt 干净。`propagate` 无正例——
// `?` 传错必然 fail，没有干净的观察路径。

type PosTy = "i64" | "isize" | "bool" | "[2]i64";

/** 正例值形态：产出 ty 类型的表达式（产不出返回 null）。 */
function posForm(v: string, ty: PosTy): { pre: string[]; e: string; needsErr: boolean } | null {
  const i64: Record<string, { pre: string[]; e: string }> = {
    lit: { pre: [], e: `3` },
    param: { pre: [], e: `m` },
    not: { pre: [], e: `-m` },
    call: { pre: [], e: `mi()` },
    clo_call: { pre: [`val c = fn[]() -> i64 { return 1 }`], e: `c()` },
    clo_arrow: { pre: [`val ca = fn[m]() -> i64 => m`], e: `ca()` },
    method: { pre: [`val ib = Ib2 { x: 3 }`], e: `ib.get()` },
    field: { pre: [`val ib = Ib2 { x: 3 }`], e: `ib.x` },
    heap_field: { pre: [`val h = new heap Ib2 { x: 3 }`], e: `h.x` },
    index: { pre: [`var ai = [2]i64 { fill: 1 }`], e: `ai[0]` },
    null_coal: { pre: [`val oi: i64? = null`], e: `(oi ?? 3)` },
    catch: { pre: [], e: `(ei() catch 3)` },
    propagate: { pre: [], e: `ei()?` },
    if_expr: { pre: [], e: `if b { 1 } else { 2 }` },
    match_expr: { pre: [], e: `match b { true -> { 1 } _ -> { 2 } }` },
    paren: { pre: [], e: `(m)` },
    cast: { pre: [], e: `n.as<i64>()` },
    rebind: { pre: [`val q: i64 = m`], e: `q` },
    gen_field: { pre: [`val gb = Gb<i64> { v: 3 }`], e: `gb.v` },
  };
  const iz: Record<string, { pre: string[]; e: string }> = {
    lit: { pre: [], e: `3` },
    param: { pre: [], e: `n` },
    not: { pre: [], e: `-n` },
    call: { pre: [], e: `mz()` },
    clo_call: { pre: [`val cz = fn[]() -> isize { return 1 }`], e: `cz()` },
    clo_arrow: { pre: [`val cz = fn[n]() -> isize => n`], e: `cz()` },
    method: { pre: [`val iz = Iz { x: 3 }`], e: `iz.getz()` },
    field: { pre: [`val iz = Iz { x: 3 }`], e: `iz.x` },
    heap_field: { pre: [`val hz = new heap Iz { x: 3 }`], e: `hz.x` },
    index: { pre: [`var az = [2]isize { fill: 1 }`], e: `az[0]` },
    null_coal: { pre: [`val oz: isize? = null`], e: `(oz ?? 3)` },
    catch: { pre: [], e: `(ez() catch 3)` },
    propagate: { pre: [], e: `ez()?` },
    if_expr: { pre: [], e: `if b { 1 } else { 2 }` },
    match_expr: { pre: [], e: `match b { true -> { 1 } _ -> { 2 } }` },
    paren: { pre: [], e: `(n)` },
    cast: { pre: [], e: `m.as<isize>()` },
    rebind: { pre: [`val qz: isize = n`], e: `qz` },
    gen_field: { pre: [`val gz = Gb<isize> { v: 3 }`], e: `gz.v` },
  };
  switch (ty) {
    case "i64": {
      const f = i64[v]; return f === undefined ? null : { ...f, needsErr: v === "propagate" };
    }
    case "isize": {
      const f = iz[v]; return f === undefined ? null : { ...f, needsErr: v === "propagate" };
    }
    case "bool": {
      if (v === "arr_lit" || v === "cast") return null; // 产不出 bool（数组形态；数值→bool 无合法转换）
      const f = valueForm(v); return { pre: f.pre, e: f.e, needsErr: f.needsErr };
    }
    case "[2]i64": {
      if (v === "arr_lit") return { pre: [], e: `[1, 2]`, needsErr: false };
      if (v === "param") return { pre: [], e: `pa`, needsErr: false };
      return null;
    }
  }
}

/** 正例位置：渲染为语句；ty 为位置期望类型，`ret` 另行改签名。 */
function posPos(pos: string, e: string, ty: PosTy): string | null {
  const zero = ty === "bool" ? "true" : "1";
  switch (pos) {
    case "val_ann": return `val x: ${ty} = ${e}`;
    case "assign": return `var x: ${ty} = ${zero}; x = ${e}`;
    case "arg": return `take${ty === "bool" ? "b" : ty === "isize" ? "z" : ty === "[2]i64" ? "a" : "i"}(${e})`;
    case "ret": return `return ${e}`;
    case "field": return `val tgt = ${ty === "bool" ? "Ib" : ty === "isize" ? "Iz" : "Ib2"} { x: ${e} }`;
    case "stack_fill": return `val s = new stack [n]${ty} { fill: ${e} }`;
    case "stack_len": return ty === "isize" ? `val s = new stack [(${e}) & 3]i64 { fill: 0 }` : null;
    case "arr_fill": return `val a = [3]${ty} { fill: ${e} }`;
    case "arr_elem": return `val a = [2]${ty} { ${e}, ${zero} }`;
    case "index": return ty === "isize" ? `var a: [4]i64 = [4]i64 { fill: 0 }; val t: i64 = a[(${e}) & 3]` : null;
    case "binop": return ty === "bool" ? `val x: bool = b && (${e})` : `val x: ${ty} = (${e}) + 1`;
    case "val_bool": return ty === "bool" ? `val x: bool = ${e}` : null;
    case "ret_bool": return ty === "bool" ? `return ${e}` : null;
    case "arr_bind": return ty === "[2]i64" ? `val a: [2]i64 = ${e}` : null;
    default: throw new Error(pos);
  }
}

const POS_POSITIONS: { pos: string; ty: PosTy }[] = [
  { pos: "val_ann", ty: "i64" }, { pos: "assign", ty: "i64" }, { pos: "arg", ty: "i64" },
  { pos: "ret", ty: "i64" }, { pos: "field", ty: "i64" }, { pos: "stack_fill", ty: "i64" },
  { pos: "stack_len", ty: "isize" }, { pos: "arr_fill", ty: "i64" }, { pos: "arr_elem", ty: "i64" },
  { pos: "index", ty: "isize" }, { pos: "binop", ty: "i64" },
  { pos: "val_bool", ty: "bool" }, { pos: "ret_bool", ty: "bool" },
  { pos: "arg", ty: "bool" }, { pos: "field", ty: "bool" }, { pos: "arr_fill", ty: "bool" },
  { pos: "arr_elem", ty: "bool" }, { pos: "binop", ty: "bool" },
  { pos: "arr_bind", ty: "[2]i64" },
];

function positiveCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  for (const v of VALUE_FORMS) {
    if (v === "propagate") continue; // `?` 传错必 fail——没有干净观察路径，不产正例
    for (const { pos, ty } of POS_POSITIONS) {
      const f = posForm(v, ty);
      if (f === null) continue;
      const stmt = posPos(pos, f.e, ty);
      if (stmt === null) continue;
      const id = `pos/${v}/${pos}`;
      const ret = pos === "ret_bool" ? "bool" : pos === "ret" ? (f.needsErr ? `${ty} ! E1` : ty) : "i64";
      const tail = pos === "ret" || pos === "ret_bool" ? [] : [`return 0`];
      const text = [
        `pub error E1 { X }`,
        `fn eb() -> bool ! E1 { raise E1.X }`,
        `fn ei() -> i64 ! E1 { raise E1.X }`,
        `fn ez() -> isize ! E1 { raise E1.X }`,
        `fn fb() -> bool { return true }`,
        `fn mi() -> i64 { return 1 }`,
        `fn mz() -> isize { return 1 }`,
        `fn takei(x: i64) { }`,
        `fn takez(x: isize) { }`,
        `fn takeb(x: bool) { }`,
        `fn takea(x: [2]i64) { }`,
        `struct Ib { x: bool }`,
        `struct Ib2 { x: i64 }`,
        `struct Iz { x: isize }`,
        `impl Ib2 { pub fn get(self) -> i64 { return self.x } }`,
        `impl Iz { pub fn getz(self) -> isize { return self.x } }`,
        `struct Gb<T> { v: T }`,
        `fn f(b: bool, n: isize, m: i64, pa: [2]i64) -> ${ret} {`,
        `  ${[...f.pre, stmt, ...tail].join("\n  ")}`,
        `}`,
      ].join("\n");
      out.push({ cell: { id, source: text, expect: "accept" }, unit: unitOf(`type/${id}`, text) });
    }
  }
  return out;
}

// ---- 验收 B 系列与 M5 点名单元格 --------------------------------------------------
//
// 均站在类型/规则硬位置上：非法必须被拒（expectCode 标出期望诊断），合法必须被接受。

function extraCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const pre = [
    `pub error E1 { X }`,
    `fn ei() -> i64 ! E1 { raise E1.X }`,
    `fn eb() -> bool ! E1 { raise E1.X }`,
    `struct Ib { x: bool }`,
    `struct Ib2 { x: i64 }`,
    `struct Wa { a: [3]u8 }`,
    `struct Wh { h: heap Ib2 }`,
    `struct Wf { hf: fn(isize) -> i64 }`,
    `struct Gb<T> { v: T }`,
    `impl Gb<T> { pub fn get(self) -> T { return self.v } pub fn gm<U>(self, u: U) -> i64 { return 0 } pub fn me(self) -> Self { return self } }`,
    `struct Gn<const N: isize> { d: [N]u8 }`,
    `fn gn<const N: isize>(a: [N]u8) -> i64 { return 0 }`,
    `fn gn2<const N: isize>(a: [N]u8) -> [N]u8 { return a }`,
    `fn ge<T>(x: T) -> i64 { return 0 }`,
    `enum Gt<T> { S(T), N }`,
    `fn ti(a: Gb<i64>) -> i64 { return 0 }`,
    `fn mk2() -> heap Ib2 { return new heap Ib2 { x: 1 } }`,
    `fn mkf() -> fn(isize) -> i64 { return fn[]() -> i64 => 7 }`,
    `fn takei(x: i64) { }`,
    `fn ga(a: [3]u8) { }`,
    `enum Ep { A(heap Ib2), B }`,
  ];
  const add = (id: string, body: string, expect: "reject" | "accept", code?: string, sig?: string, outcome?: "fail" | "fault"): void => {
    const text = [...pre, sig ?? `fn f(b: bool, n: isize, m: i64, m32: i32, m8: i8, x8: u8, uz: usize, fd: f64, p: []u8) -> i64 {`, `  ${body}`, `  return 0`, `}`].join("\n");
    out.push({ cell: { id: `extra/${id}`, source: text, expect, expectCode: code, expectOutcome: outcome }, unit: unitOf(`type/extra/${id}`, text) });
  };
  // B3：数组长度（能求值的按值比较）
  add("arrlen/val_ann", `val a: [4]u8 = [3]u8 { fill: 0 }`, "reject", "E0345");
  add("arrlen/lit", `val a: [3]u8 = [1, 2, 3, 4]`, "reject", "E0345");
  add("arrlen/ret", `return [4]u8 { fill: 0 }`, "reject", "E0345", `fn f() -> [3]u8 {`);
  add("arrlen/arg", `var b: [4]u8 = [4]u8 { fill: 0 }; ga(b)`, "reject", "E0345");
  add("arrlen/field", `val w = Wa { a: [4]u8 { fill: 0 } }`, "reject", "E0345");
  add("arrlen/hex_eq", `val a: [3]u8 = [0x3]u8 { fill: 0 }`, "accept");
  // B6：?? 右操作数、catch 体绑定、箭头闭包返回、泛型、复合赋值、bool 字面量运算
  add("qq/right", `val o: i64? = null; val y: i64 = o ?? true`, "reject", "E0345");
  add("qq/left_gap", `val w = Ib { x: true }; val t: i64 = w.nope ?? m`, "reject");
  add("catch/bind", `val y: i64 = ei() catch { val t: bool = true; t }`, "reject", "E0345");
  add("catch/err_bind", `val y: i64 = ei() catch err { err }`, "reject");
  add("catch/null_join", `val y: i64 = (eb() catch null) ?? true`, "reject", "E0345");
  add("arrow/ret", `val c: fn() -> i64 = fn[]() -> i64 => true`, "reject", "E0345");
  add("gen/field", `val gb = Gb<bool> { v: true }; val y: i64 = gb.v`, "reject", "E0345");
  add("gen/method", `val gb = Gb<bool> { v: true }; val y: i64 = gb.get()`, "reject", "E0345");
  // 二次复验 R-B2：常量泛型——调用点按实参数组长度推 N，实例化字段类型把 N 替换为实参后再比长度
  add("genc/call_ok", `var a3: [3]u8 = [3]u8 { fill: 0 }; gn(a3)`, "accept");
  add("genc/call_ok4", `var a4: [4]u8 = [4]u8 { fill: 0 }; gn(a4)`, "accept");
  add("genc/inst_ok", `val g = Gn<3> { d: [3]u8 { fill: 0 } }`, "accept");
  add("genc/inst_bad", `val g = Gn<3> { d: [4]u8 { fill: 0 } }`, "reject", "E0345");
  add("genc/inst_read", `val g = Gn<3> { d: [3]u8 { fill: 0 } }; val t: [3]u8 = g.d`, "accept");
  add("genc/elem_infer", `ge(true)`, "accept");
  // 三次复验 R3-B3：用户名义类型的实例实参逐个比较（B<bool> ≠ B<i64>、A<3> ≠ A<4>、enum 同规）
  add("gix/assign", `val c: Gb<i64> = Gb<bool> { v: true }`, "reject", "E0345");
  add("gix/ret", `var a: Gb<bool> = Gb<bool> { v: true }; val c: Gb<i64> = a; return 0`, "reject", "E0345", `fn f() -> i64 {`);
  add("gix/arg", `ti(Gb<bool> { v: true })`, "reject", "E0345");
  add("gix/param_pair", `val c: Gb<W> = a; return 0`, "reject", "E0345", `fn f<U, W>(a: Gb<U>) -> i64 {`);
  add("gix/param_self", `val c: Gb<i64> = sid(Gb<i64> { v: 1 }); return c.v`, "accept", undefined, `fn sid<T>(a: Gb<T>) -> Gb<T> { return a }\nfn f() -> i64 {`);
  add("gix/enum", `var a: Gt<bool> = Gt.N; val c: Gt<i64> = a; return 0`, "reject", "E0345", `fn f() -> i64 {`);
  add("gix/const", `var a: Gn<3> = Gn<3> { d: [3]u8 { fill: 0 } }; val c: Gn<4> = a; return 0`, "reject", "E0345", `fn f() -> i64 {`);
  add("gix/mixed", `val c: Gb<bool> = a; return 0`, "reject", "E0345", `fn f<T>(a: Gb<T>) -> i64 {`);
  add("gix/ok", `var a: Gb<i64> = Gb<i64> { v: 1 }; val c: Gb<i64> = a; return 0`, "accept", undefined, `fn f() -> i64 {`);
  add("gix/const_ok", `var a: Gn<3> = Gn<3> { d: [3]u8 { fill: 0 } }; val c: Gn<3> = a; return 0`, "accept", undefined, `fn f() -> i64 {`);
  add("gix/field_ok", `var a: Gb<i64> = Gb<i64> { v: 1 }; return a.v`, "accept", undefined, `fn f() -> i64 {`);
  // 三次复验 R3-B2：常量形参转发（`N := M`）、`A<M>` 字段、省略实参构造头、显式 `gn<3>(x)` 调用实参
  add("genc/fwd_arg", `var a3: [3]u8 = [3]u8 { fill: 0 }; return hfwd(a3)`, "accept", undefined, `fn hfwd<const M: isize>(a: [M]u8) -> i64 { return gn(a) }\nfn f() -> i64 {`);
  add("genc/fwd_ret", `var a3: [3]u8 = [3]u8 { fill: 0 }; val r: [3]u8 = hfwd2(a3); return r[0].as<i64>()`, "accept", undefined, `fn hfwd2<const M: isize>(a: [M]u8) -> [M]u8 { return gn2(a) }\nfn f() -> i64 {`);
  add("genc/fwd_field", `var a = Gn<3> { d: [3]u8 { fill: 0 } }; val r: [3]u8 = hfwd3(a); return r[0].as<i64>()`, "accept", undefined, `fn hfwd3<const M: isize>(a: Gn<M>) -> [M]u8 { return a.d }\nfn f() -> i64 {`);
  add("genc/ctor_infer", `val a = Gn { d: [3]u8 { fill: 0 } }; return a.d[0].as<i64>()`, "accept");
  add("genc/explicit", `var a3: [3]u8 = [3]u8 { fill: 0 }; gn<3>(a3)`, "accept");
  add("genc/explicit_bad", `var a4: [4]u8 = [4]u8 { fill: 0 }; gn<3>(a4)`, "reject", "E0345");
  add("genc/explicit_cnt", `var a3: [3]u8 = [3]u8 { fill: 0 }; gn<3, 4>(a3)`, "reject", "E0346");
  add("comp/assign_bool", `var x: i64 = 0; x += true`, "reject", "E0345");
  add("comp/assign_str", `var x: i64 = 0; x += "a"`, "reject", "E0345");
  add("comp/assign_narrow", `var x: u8 = 1; x += n`, "reject", "E0345");
  add("binop/bool_rhs", `val x: i64 = 1 + true`, "reject", "E0345");
  add("binop/bool_lhs", `val x: i64 = m + true`, "reject", "E0345");
  add("binop/bool_lhs2", `val x: i64 = true + m`, "reject", "E0345");
  // B4：无尾值分支进值位
  add("if/notail", `val y: i64 = if b { } else { 1 }`, "reject", "E0345");
  add("if/noelse", `val y: i64 = if b { 1 }`, "reject", "E0345");
  add("if/stmt_only", `val y: i64 = if b { val t: i64 = 1 } else { 1 }`, "reject", "E0345");
  add("if/while_only", `val y: i64 = if b { while false { } } else { 1 }`, "reject", "E0345");
  add("match/notail", `val y: i64 = match n { 0 -> { } _ -> { 1 } }`, "reject", "E0345");
  add("catch/notail", `val y: i64 = ei() catch { }`, "reject", "E0345");
  // B1：块内未标注绑定遮蔽外部同名
  add("block/shadow", `val t: i64 = 1; val y: i64 = if b { val t = Ib2 { x: 1 }; t } else { 1 }`, "reject", "E0345");
  add("match/scrut_gap", `val s = Ib { x: true }; val t: i64 = match s.nope { x -> { x } }`, "reject");
  // B2：下标类型（P-22 裁定选 A：兼容 isize——i64/i32/i8 正例；bool/f64/str/u8/usize 反例）
  add("idx/bool", `var a: [3]i64 = [3]i64 { fill: 0 }; val t: i64 = a[b]`, "reject", "E0345");
  add("idx/f64", `var a: [3]i64 = [3]i64 { fill: 0 }; val t: i64 = a[fd]`, "reject", "E0345");
  add("idx/str", `var a: [3]i64 = [3]i64 { fill: 0 }; val t: i64 = a["x"]`, "reject", "E0345");
  add("idx/u8", `var a: [3]i64 = [3]i64 { fill: 0 }; val t: i64 = a[x8]`, "reject", "E0345");
  add("idx/usize", `var a: [3]i64 = [3]i64 { fill: 0 }; val t: i64 = a[uz]`, "reject", "E0345");
  add("idx/range_u8", `val t: []u8 = p[x8..x8]`, "reject", "E0345");
  add("idx/range_usize", `val t: []u8 = p[uz..uz]`, "reject", "E0345");
  add("idx/lit", `var a: [4]i64 = [4]i64 { fill: 0 }; val t: i64 = a[2]`, "accept");
  add("idx/isize", `var a: [4]i64 = [4]i64 { fill: 0 }; val t: i64 = a[n & 3]`, "accept");
  add("idx/i64", `var a: [4]i64 = [4]i64 { fill: 0 }; val t: i64 = a[m & 3]`, "accept");
  add("idx/i32", `var a: [4]i64 = [4]i64 { fill: 0 }; val t: i64 = a[m32 & 3]`, "accept");
  add("idx/i8", `var a: [4]i64 = [4]i64 { fill: 0 }; val t: i64 = a[m8 & 3]`, "accept");
  add("idx/range_i64", `val t: []u8 = p[(m & 3)..(m & 3)]`, "accept");
  // B1 第三路径：文件级 `out.length` 把警告计入——另一函数的 W0303 不能豁免本函数的 E0348
  {
    const text = [
      `fn g() { val s = new stack [3]u8 { fill: 0 } }`,
      `struct Ib { x: bool }`,
      `fn f(w: Ib) -> i64 { return w.nope }`,
    ].join("\n");
    out.push({ cell: { id: `extra/w0303_mask`, source: text, expect: "reject", expectCode: "E0348" }, unit: unitOf(`type/extra/w0303_mask`, text) });
  }
  // B5：heap 宿主字段/调用（正例必须全接受）
  add("heap/field", `val h = new heap Ib2 { x: 1 }; return h.x`, "accept", undefined, `fn f() -> i64 {`);
  add("heap/field_paren", `val h = new heap Ib2 { x: 1 }; return (h).x`, "accept", undefined, `fn f() -> i64 {`);
  add("heap/param", `return h.x`, "accept", undefined, `fn f(h: heap Ib2) -> i64 {`);
  add("heap/field_bool", `if h.x { return 1 }`, "accept", undefined, `fn f(h: heap Ib) -> i64 {`);
  add("heap/nested", `return w.h.x`, "accept", undefined, `fn f(w: Wh) -> i64 {`);
  add("heap/call_result", `return mk2().x`, "accept", undefined, `fn f() -> i64 {`);
  add("heap/alias", `val h: HP = new heap Ib2 { x: 1 }; return h.x`, "accept", undefined, `type HP = heap Ib2\nfn f() -> i64 {`);
  add("heap/nullable", `if h != null { return h.x }`, "accept", undefined, `fn f(h: heap? Ib2) -> i64 {`);
  // 二次复验 R-B1：可空宿主未窄化读字段须拒（memberTyOf 不再剥 TypeNullable）；窄化与 ?. 链仍接受
  add("nullh/field", `return h.x`, "reject", "E0345", `fn f(h: heap? Ib2) -> i64 {`);
  add("nullh/plain", `return h.x`, "reject", "E0345", `fn f(h: Ib2?) -> i64 {`);
  add("nullh/opt_chain", `return h?.x ?? 0`, "accept", undefined, `fn f(h: heap? Ib2) -> i64 {`);
  add("nullh/is_narrow", `if h is some(v) { return v.x } return 0`, "accept", undefined, `fn f(h: Ib2?) -> i64 {`);
  // R3-B4：`?.` 读可空字段压平（`a?.b` 于 `b: B?` 是 `B?` 非 `B??`）；两级链定型走通（jrt 装载缺口另登记总计划 §8.8）
  add("nullh/flatten", `val r: Nb? = a?.b`, "accept", undefined, `struct Nb { x: i64 }\nstruct Na { b: Nb? }\nfn f(a: Na?) -> i64 {`);
  add("nullh/qq_nullable", `return a?.b ?? n`, "accept", undefined, `struct Na2 { b: i64? }\nfn f(a: Na2?, n: i64) -> i64 {`);
  add("nullh/flatten_bad", `val r: Nb = a?.b`, "reject", "E0345", `struct Nb { x: i64 }\nstruct Na { b: Nb? }\nfn f(a: Na?) -> i64 {`);
  // 两级链 `a?.b?.x` 定型正确但 jrt 装载抛 `l.path is not iterable`（后端缺口登记总计划 §8.8）——矩阵不收正例格，语料层覆盖
  // R3-B1：可空宿主的字段写/复合赋值/下标写与读同一条判定
  add("nullh/write", `o.x = 1`, "reject", "E0345", `fn f(mut o: Ib2?) -> i64 {`);
  add("nullh/write_add", `o.x += 1`, "reject", "E0345", `fn f(mut o: Ib2?) -> i64 {`);
  add("nullh/write_heap", `h.x = 1`, "reject", "E0345", `fn f(mut h: heap? Ib2) -> i64 {`);
  add("nullh/write_nested", `a.b.x = 1`, "reject", "E0345", `struct Na3 { b: Ib2? }\nfn f(mut a: Na3) -> i64 {`);
  add("nullh/write_index", `p[0] = 1`, "reject", "E0345", `fn f(mut p: ([]u8)?) -> i64 {`);
  // R3-M2：for 迭代源可迭代性（core/01 §1.4 第 1 条裁定）——可空/标量/struct 拦，切片/区间/类型形参放行
  add("for/nullable", `var o: ([]u8)? = null; for x in o { val y: u8 = x }`, "reject", "E0345");
  add("for/bool", `for x in b { val y: i64 = 1 }`, "reject", "E0345");
  add("for/int", `for x in m { val y: i64 = 1 }`, "reject", "E0345");
  add("for/struct", `var s0 = Ib2 { x: 1 }; for x in s0 { val y: i64 = 1 }`, "reject", "E0345");
  add("for/slice", `for x in p { val y: u8 = x }`, "accept");
  add("for/range", `for i in 0..n { val y: isize = i }`, "accept");
  // P-23 §2.3 第 5 条（Q6）：泛型类型形参不论约束一律不可迭代
  add("for/generic", `var a3: [3]u8 = [3]u8 { fill: 0 }; return fg(a3)`, "reject", "E0345", `fn fg<T>(v: T) -> i64 { for x in v { return 1 } return 0 }\nfn f() -> i64 {`);
  // R4-M2：heap/引用包装容器按内层判定可迭代（可空仍拒）
  add("for/heap_vec", `var s: i64 = 0; for x in hv { s = s + x } return s`, "accept", undefined, `fn f(hv: heap Vec<i64>) -> i64 {`);
  add("for/heap_null", `for x in hv { val y: i64 = x }`, "reject", "E0345", `fn f(hv: heap? Vec<i64>) -> i64 {`);
  // R4-M3：enumerate 内建 iter fn——双绑定解构 (isize, T) 二元负载，非二元负载 fail-closed
  add("for/enumerate", `var s: i64 = 0; for i, x in p.enumerate() { s = s + i.as<i64>() + x.as<i64>() } return s`, "accept");
  add("for/enumerate_vec", `var s: i64 = 0; for i, x in v.enumerate() { s = s + i.as<i64>() + x } return s`, "accept", undefined, `fn f(v: Vec<i64>) -> i64 {`);
  add("for/enumerate_arr", `var s: i64 = 0; for i, x in a.enumerate() { s = s + i.as<i64>() + x.as<i64>() } return s`, "accept", undefined, `fn f(a: [3]u8) -> i64 {`);
  add("for/dual_nontuple", `for i, x in p { val y: u8 = x }`, "reject", "E0345");
  add("for/dual_range", `for i, x in 0..n { val y: i64 = x }`, "reject", "E0345");
  add("for/dual_ann_idx", `for i: bool, x in p.enumerate() { val y: u8 = x }`, "reject", "E0345");
  add("for/dual_ann_val", `for i, x: bool in p.enumerate() { val y: i64 = i.as<i64>() }`, "reject", "E0345");
  // P-23 §2.3：iter fn 位置/配对/own 形态/Int 约束矩阵
  add("for/iterate", `for x in p.iterate() { val y: u8 = x }`, "accept");
  add("for/iterate_str", `for ch in s.iterate() { val y: i64 = 1 }`, "accept", undefined, `fn f(s: str) -> i64 {`);
  add("for/iter_assign", `val e = p.iterate()`, "reject", "E0349");
  add("for/iter_stmt", `p.iterate(); val y: i64 = 1`, "reject", "E0349");
  add("for/enum_single", `for q in p.enumerate() { val y: i64 = 1 }`, "reject", "E0345");
  add("for/dual_iterate", `for i, x in p.iterate() { val y: i64 = i }`, "reject", "E0345");
  add("for/pipe_iter", `p.enumerate() |> idf()`, "reject", "E0109", `fn idf(x: (isize, u8)) -> i64 { return 0 }\nfn f(b: bool, n: isize, m: i64, m32: i32, m8: i8, x8: u8, uz: usize, fd: f64, p: []u8) -> i64 {`);
  add("for/own_vec", `for own x in own v { val y: i64 = x } return 0`, "accept", undefined, `fn f(own v: Vec<i64>) -> i64 {`);
  add("for/own_one", `for own x in v { val y: i64 = x }`, "reject", "E0211", `fn f(v: Vec<i64>) -> i64 {`);
  add("for/own_slice", `for own x in own p { val y: u8 = x }`, "reject", "E0211");
  add("for/own_iter", `for own x in own p.iterate() { val y: u8 = x }`, "reject", "E0211");
  add("for/own_struct", `var s0 = Ib2 { x: 1 }; for own x in own s0 { val y: i64 = x }`, "reject", "E0345");
  add("for/range_char", `for c in 'a'..'z' { val y: i64 = 1 }`, "reject", "E0515");
  add("for/range_annot_iter", `for i: i64 in (0..n).iterate() { val y: i64 = i }`, "accept");
  add("for/unknown", `for x in c { val y: i64 = 1 }`, "reject", "E0348", `fn f(c: Mystery) -> i64 {`);
  // R6：迭代源形态 × 宿主 × 绑定 × own 移出（A1 规范化 / A2 jrt / A3 内建名义 / A4 区间接收者）
  // 复杂接收者——iter 调用形态识别不得靠 gen 侧弱化定型（R6-B4）
  add("for/src_method_chain", `var s: i64 = 0; for i, x in v.as_slice().enumerate() { s = s + i.as<i64>() + x } return s`, "accept", undefined, `fn f(v: Vec<i64>) -> i64 {`);
  add("for/src_chain_single", `var s: i64 = 0; for x in v.as_slice().iterate() { s = s + x } return s`, "accept", undefined, `fn f(v: Vec<i64>) -> i64 {`);
  add("for/src_field", `val w = Wa { a: [3]u8 { fill: 7 } }; var s: i64 = 0; for i, x in w.a.enumerate() { s = s + i.as<i64>() + x.as<i64>() } return s`, "accept");
  add("for/src_index", `var s: i64 = 0; for x in vv[0].iterate() { s = s + x } return s`, "accept", undefined, `fn f(vv: Vec<Vec<i64>>) -> i64 {`);
  add("for/src_slice", `var s: i64 = 0; for i, x in a[0..2].enumerate() { s = s + i.as<i64>() + x.as<i64>() } return s`, "accept", undefined, `fn f(a: [3]u8) -> i64 {`);
  // 区间值为迭代源 / 含端点区间（R6-B5：jrt iterView 覆盖 Range/RangeInclusive）
  add("for/range_val", `var r: Range<i64> = 0..3; var s: i64 = 0; for i in r { s = s + i.as<i64>() } return s`, "accept");
  add("for/range_incl", `var s: i64 = 0; for i in 0..=2 { s = s + i.as<i64>() } return s`, "accept");
  // `..=` 上界为 i64.MAX：先自增后比序会在 i+1 处溢出（R6-B5）——须先测出口再自增
  add("for/range_incl_max", `var s: i64 = 0; for i in 9223372036854775806..=9223372036854775807 { s = s + 1 } return s`, "accept");
  // 定长数组消费遍历（drainAt/len 须支持 [N]T）
  add("for/own_arr", `for own x in own a { val y: u8 = x } return 0`, "accept", undefined, `fn f(own a: [3]u8) -> i64 {`);
  // R6-B1：iter 调用源的借用绑定被 own 移出必须拒（宿主规范化断裂时 owned=true 放行）；
  // String 平凡可复制不作探针，用 heap Ib2；direct 格为对照（同一规则在直接迭代源上已生效）
  add("for/own_move_iter", `for i, x in v.enumerate() { val y: heap Ib2 = own x } return 0`, "reject", "E0211", `fn f(v: Vec<heap Ib2>) -> i64 {`);
  add("for/own_move_direct", `for x in v { val y: heap Ib2 = own x } return 0`, "reject", "E0211", `fn f(v: Vec<heap Ib2>) -> i64 {`);
  // R6-B5 末行：内建名义但无登记表 iterate 的宿主（SlotBuf/SlotPut）须静态拒
  add("for/slotbuf", `for x in b { val y: u8 = x }`, "reject", "E0345", `fn f(b: SlotBuf<u8>) -> i64 {`);
  // R4-B3：显式泛型调用（next/00 §1.5.1——`>` 后随 `(` 即采纳，否则回落比较）
  add("gcall/fn", `return ge<i64>(m)`, "accept");
  add("gcall/method", `var a = Gb<i64> { v: 1 }; return a.gm<bool>(true)`, "accept");
  add("gcall/nongeneric", `return ti<i64>(Gb<i64> { v: 1 })`, "reject", "E0346");
  add("gcall/cmp_shift", `if m < n >> 1 { return 1 }`, "accept");
  // R4-B4：递归位相同性——切片/定长数组元素与名义实参不变式；元组/标量拓宽保持
  add("inv/slice_widen", `val s: []i64 = p32`, "reject", "E0345", `fn f(p32: []i32) -> i64 {`);
  add("inv/arr_widen", `val w: [3]i64 = a3`, "reject", "E0345", `fn f(a3: [3]i32) -> i64 {`);
  add("inv/vec_widen", `val v: Vec<i64> = vb`, "reject", "E0345", `fn f(vb: Vec<bool>) -> i64 {`);
  add("inv/tuple_ok", `val t: (i64, bool) = t32`, "accept", undefined, `fn f(t32: (i32, bool)) -> i64 {`);
  // R7-B1：循环体尾表达式（分号可选、末位裸调用解析成 tail）必须执行——
  // 尾表达式副作用 × 各 for 路径 × 出环 assert 观察；故障尾表达式（assert(false)/下标越界）必须暴露。
  // 容器一律字面量构建、断言定长——合成容器长度不定会让空容器变体假绿（det=c）
  add("tail/range_open", `var w: Vec<i64> = Vec.new(); for i in 0..3 { w.push(own i) } assert(w.len() == 3)`, "accept");
  add("tail/range_incl", `var w: Vec<i64> = Vec.new(); for i in 0..=2 { w.push(own i) } assert(w.len() == 3)`, "accept");
  add("tail/view_slice", `var v: Vec<i64> = Vec.new(); v.push(own 7); v.push(own 8); var w: Vec<i64> = Vec.new(); for x in v.as_slice() { w.push(own x) } assert(w.len() == 2)`, "accept");
  add("tail/vec", `var v: Vec<i64> = Vec.new(); v.push(own 7); v.push(own 8); var w: Vec<i64> = Vec.new(); for x in v { w.push(own x) } assert(w.len() == 2)`, "accept");
  add("tail/array", `val a: [3]u8 = [3]u8 { fill: 5 }; var w: Vec<i64> = Vec.new(); for x in a { w.push(own x.as<i64>()) } assert(w.len() == 3)`, "accept");
  add("tail/iterate", `var v: Vec<i64> = Vec.new(); v.push(own 7); v.push(own 8); var w: Vec<i64> = Vec.new(); for x in v.iterate() { w.push(own x) } assert(w.len() == 2)`, "accept");
  add("tail/enumerate", `var v: Vec<i64> = Vec.new(); v.push(own 7); v.push(own 8); var w: Vec<i64> = Vec.new(); for i, x in v.enumerate() { w.push(own i.as<i64>() + x) } assert(w.len() == 2)`, "accept");
  add("tail/string", `var w: Vec<i64> = Vec.new(); for ch in "ab" { w.push(own 1) } assert(w.len() == 2)`, "accept");
  add("tail/for_own", `var v: Vec<i64> = Vec.new(); v.push(own 7); v.push(own 8); var w: Vec<i64> = Vec.new(); for own x in own v { w.push(own x) } assert(w.len() == 2)`, "accept");
  add("tail/while_is", `var o: Ib2? = Ib2 { x: 5 }; var w: Vec<i64> = Vec.new(); while o is some(v) { o = null; w.push(own v.x) } assert(w.len() == 1)`, "accept");
  add("tail/nested", `var v: Vec<i64> = Vec.new(); v.push(own 7); v.push(own 8); var w: Vec<i64> = Vec.new(); for i in 0..2 { for x in v { w.push(own x) } } assert(w.len() == 4)`, "accept");
  // 尾表达式故障暴露：修复前静默丢弃 → 接受且干净（假绿）；修复后 fail/fault 须出现
  add("tail/assert_fail", `for i in 0..2 { assert(false) }`, "accept", undefined, undefined, "fail");
  add("tail/oob_index", `val a: [1]i64 = [1]; for i in 0..2 { a[5] }`, "accept", undefined, undefined, "fault");
  add("tail/oob_view", `var v: Vec<i64> = Vec.new(); v.push(own 7); v.push(own 8); var w: Vec<i64> = Vec.new(); for x in v { w[9] }`, "accept", undefined, undefined, "fault");
  // R4-B1/B2：枚举载荷与构造头按期望类型定型
  add("genctor/payload_ok", `val o: Gt<i64> = Gt.S(1)`, "accept");
  add("genctor/payload_bad", `val o: Gt<i64> = Gt.S(true)`, "reject", "E0345");
  add("genctor/nil_ok", `val o: Gt<i64> = Gt.N`, "accept");
  add("genctor/bare_ok", `val b: Gb<u8> = Gb { v: 1 }; return b.v.as<i64>()`, "accept");
  add("genctor/bare_range", `val b: Gb<u8> = Gb { v: 999999 }`, "reject", "E0313");
  // R4-M1：Self 返回代入接收者实例实参
  add("self/mismatch", `var a = Gb<bool> { v: true }; val c: Gb<i64> = a.me()`, "reject", "E0345");
  add("self/ok", `var a = Gb<bool> { v: true }; val c: Gb<bool> = a.me(); if c.v { return 1 }`, "accept");
  add("heap/payload", `match e { Ep.A(p) -> { return p.x } _ -> { return 0 } }`, "accept", undefined, `fn f(e: Ep) -> i64 {`);
  add("heap/fn_field", `val w: Wf = Wf { hf: fn[](x: isize) -> i64 => x }; return w.hf(1)`, "accept", undefined, `fn f() -> i64 {`);
  add("heap/fn_call_result", `return mkf()(n)`, "accept", undefined, `fn f(n: isize) -> i64 {`);
  return out;
}

// ---- R5-M3 生成式验收：类型形态 × 类型形态 18×18 交叉表 ------------------------
//
// 验收报告 §10.2/§10.7 第 4 项：A 型值进 W 型位（`fn g(p: W)` + `fn f(q: A) { return g(q) }`）。
// 合法对全集按 core/01 §1.4 定义：
//   同型；str ↔ String 互通；Vec<T> / [N]T → []T 降级；T → T?；T → T ! E（错误通道扩展）。
// `i64 ! AnyError` 只在返回位/泛型实参位可表达（next/00 TypeArg 语法）——res 行/列改走
// 返回位跨越（`fn f(...) -> i64 ! AnyError { return … }`），语义等价；行/列内不可表达
// 的组合不生成格。驱动不可合成的 A（泛型 struct/enum、内建 Ordering）正例格用字面量实参
// 直通；反例格仍走形参锁定实际型。

const XTYPE_FORMS = [
  { k: "i64", ty: "i64" },
  { k: "bool", ty: "bool" },
  { k: "str", ty: "str" },
  { k: "String", ty: "String" },
  { k: "S", ty: "S" },
  { k: "E1", ty: "E1" },
  { k: "Vec", ty: "Vec<i64>" },
  { k: "slice", ty: "[]i64" },
  { k: "arr", ty: "[3]i64" },
  { k: "tuple", ty: "(i64, i64)" },
  { k: "opt", ty: "i64?" },
  { k: "B", ty: "B<i64>" },
  { k: "O", ty: "O<i64>" },
  { k: "fn", ty: "fn(i64) -> i64" },
  { k: "heapS", ty: "heap S" },
  { k: "heapVec", ty: "heap Vec<i64>" },
  { k: "res", ty: "i64 ! AnyError" },
  { k: "ord", ty: "Ordering" },
] as const;

const XTYPE_RES = "i64 ! AnyError";

/** A 型值进入 W 型位是否合法（core/01 §1.4 兼容性放行全集；其余一律 fail-closed 拒绝） */
function xtypeLegal(w: string, a: string): boolean {
  if (w === a) return true;
  if ((w === "str" || w === "String") && (a === "str" || a === "String")) return true;
  if (w === "slice" && (a === "Vec" || a === "arr")) return true; // Vec<T> / [N]T → []T
  if (w === "opt" && a === "i64") return true;                    // T → T?
  if (w === "res" && a === "i64") return true;                    // T → T ! E
  return false;
}

function xtypeCells(): { cell: Cell; unit: Unit }[] {
  const pre = [
    `struct S { x: i64 }`,
    `enum E1 { A, Z }`,
    `struct B<T> { v: T }`,
    `enum O<T> { N, K(T) }`,
    `fn h() -> ${XTYPE_RES} { return 0 }`,
  ];
  // 驱动不可合成的 A 形态（泛型 struct/enum、内建 Ordering）：正例格字面量实参直通
  const LIT: Record<string, string> = { B: `B { v: 1 }`, O: `O.K(1)`, ord: `Ordering.Less` };
  const out: { cell: Cell; unit: Unit }[] = [];
  for (const w of XTYPE_FORMS) {
    for (const a of XTYPE_FORMS) {
      const legal = xtypeLegal(w.k, a.k);
      const id = `xtype/${a.k}_into_${w.k}`;
      let body: string;
      if (a.k === "res" && w.k === "res") {
        body = `fn f() -> ${XTYPE_RES} { return h() }`;
      } else if (a.k === "res") {
        // res 值进非 res 返回位——不 ?/catch 解包必拒
        body = `fn f() -> ${w.ty} { return h() }`;
      } else if (w.k === "res") {
        // A 值进 res 返回位（仅 i64 扩展合法）
        body = `fn f(q: ${a.ty}) -> ${XTYPE_RES} { return q }`;
      } else {
        const call = legal && LIT[a.k] !== undefined
          ? `fn f() -> i64 { return g(${LIT[a.k]}) }`
          : `fn f(q: ${a.ty}) -> i64 { return g(q) }`;
        body = `fn g(p: ${w.ty}) -> i64 { return 0 }\n${call}`;
      }
      const text = [...pre, body].join("\n");
      out.push({ cell: { id, source: text, expect: legal ? "accept" : "reject" }, unit: unitOf(`type/${id}`, text) });
    }
  }
  return out;
}

// ---- R5-M3：泛型调用形态 × 错误种类 -------------------------------------------
//
// 七种调用形态：自由函数 / 方法 / 泛型 impl 方法级形参 / 关联函数 / 枚举元组变体 /
// 枚举记录变体 / 记录构造头。七种错误：实参不符、返回不符、推导冲突（E0345）、
// 约束违例（E0515）、显式实参个数（E0346）、显式实参种类（E0345）、未知名（E0347）。
// 变体构造与构造头无显式实参位——arity/kind/unknown 三类不可表达，不生成格；
// 每形态配一条正例格证明调用本身可用。

const GENCALL_PRE = [
  `struct P { x: i64 }`,
  `impl P {`,
  `  fn m<T>(self, a: T) -> T { return a }`,
  `  fn m2<T>(self, a: T, b: T) -> T { return a }`,
  `  fn mi<T: Int>(self, a: T) -> T { return a }`,
  `  fn mc<const N: i64>(self) -> i64 { return N }`,
  `  fn nm<T>(a: T) -> T { return a }`,
  `  fn nm2<T>(a: T, b: T) -> T { return a }`,
  `  fn nmi<T: Int>(a: T) -> T { return a }`,
  `}`,
  `struct Gb<T> { v: T }`,
  `impl Gb<T> {`,
  `  fn gm<U>(self, a: U) -> U { return a }`,
  `  fn gm2<U>(self, a: U, b: U) -> U { return a }`,
  `  fn gmi<U: Int>(self, a: U) -> U { return a }`,
  `}`,
  `fn gf<T>(a: T) -> T { return a }`,
  `fn gf2<T>(a: T, b: T) -> T { return a }`,
  `fn gi<T: Int>(a: T) -> T { return a }`,
  `fn gc<const N: i64>() -> i64 { return N }`,
  `enum O<T> { N, K(T) }`,
  `enum O2<T> { K2(T, T) }`,
  `enum Oi<T: Int> { K(T) }`,
  `enum OR<T> { R { v: T } }`,
  `enum ORR<T> { R { a: T, b: T } }`,
  `enum ORi<T: Int> { R { v: T } }`,
  `struct B<T> { v: T }`,
  `struct BB<T> { a: T, b: T }`,
  `struct Bi<T: Int> { v: T }`,
];

type GKind = "argbad" | "retbad" | "conflict" | "bound" | "arity" | "kind" | "unknown";

const GENCALL_SIGS = {
  free: `fn f(n: i64, b: bool) -> i64`,
  method: `fn f(p: P, n: i64, b: bool) -> i64`,
  gmethod: `fn f(g: Gb<i64>, n: i64, b: bool) -> i64`,
  assoc: `fn f(n: i64, b: bool) -> i64`,
  enumvar: `fn f(n: i64, b: bool) -> i64`,
  enumrec: `fn f(n: i64, b: bool) -> i64`,
  ctor: `fn f(n: i64, b: bool) -> i64`,
} as const;

/** 每形态 × 错误种类的违例体（null = 该形态不可表达此错误） */
const GENCALL_NEG: Record<keyof typeof GENCALL_SIGS, Partial<Record<GKind, { body: string; code: string }>>> = {
  free: {
    argbad: { body: `return gf<i64>(b)`, code: "E0345" },
    retbad: { body: `val r: bool = gf<i64>(n); return 0`, code: "E0345" },
    conflict: { body: `return gf2(n, b)`, code: "E0345" },
    bound: { body: `val r: bool = gi(b); return 0`, code: "E0515" },
    arity: { body: `return gf<i64,bool>(n)`, code: "E0346" },
    kind: { body: `return gf<3>(n)`, code: "E0345" },
    unknown: { body: `return gf<NoSuch>(n)`, code: "E0347" },
  },
  method: {
    argbad: { body: `return p.m<i64>(b)`, code: "E0345" },
    retbad: { body: `val r: bool = p.m<i64>(n); return 0`, code: "E0345" },
    conflict: { body: `return p.m2(n, b)`, code: "E0345" },
    bound: { body: `val r: bool = p.mi(b); return 0`, code: "E0515" },
    arity: { body: `return p.m<i64,bool>(n)`, code: "E0346" },
    kind: { body: `return p.m<3>(n)`, code: "E0345" },
    unknown: { body: `return p.m<NoSuch>(n)`, code: "E0347" },
  },
  gmethod: {
    argbad: { body: `return g.gm<i64>(b)`, code: "E0345" },
    retbad: { body: `val r: bool = g.gm<i64>(n); return 0`, code: "E0345" },
    conflict: { body: `return g.gm2(n, b)`, code: "E0345" },
    bound: { body: `val r: bool = g.gmi(b); return 0`, code: "E0515" },
    arity: { body: `return g.gm<i64,bool>(n)`, code: "E0346" },
    kind: { body: `return g.gm<3>(n)`, code: "E0345" },
    unknown: { body: `return g.gm<NoSuch>(n)`, code: "E0347" },
  },
  assoc: {
    argbad: { body: `return P.nm<i64>(b)`, code: "E0345" },
    retbad: { body: `val r: bool = P.nm<i64>(n); return 0`, code: "E0345" },
    conflict: { body: `return P.nm2(n, b)`, code: "E0345" },
    bound: { body: `val r: bool = P.nmi(b); return 0`, code: "E0515" },
    arity: { body: `return P.nm<i64,bool>(n)`, code: "E0346" },
    kind: { body: `return P.nm<3>(n)`, code: "E0345" },
    unknown: { body: `return P.nm<NoSuch>(n)`, code: "E0347" },
  },
  enumvar: {
    argbad: { body: `val o: O<i64> = O.K(b); return 0`, code: "E0345" },
    retbad: { body: `val o: O<bool> = O.K(n); return 0`, code: "E0345" },
    conflict: { body: `val o = O2.K2(n, b); return 0`, code: "E0345" },
    bound: { body: `val o = Oi.K(b); return 0`, code: "E0515" },
  },
  enumrec: {
    argbad: { body: `val o: OR<i64> = OR.R { v: b }; return 0`, code: "E0345" },
    retbad: { body: `val o: OR<bool> = OR.R { v: n }; return 0`, code: "E0345" },
    conflict: { body: `val o = ORR.R { a: n, b: b }; return 0`, code: "E0345" },
    bound: { body: `val o = ORi.R { v: b }; return 0`, code: "E0515" },
  },
  ctor: {
    argbad: { body: `val x: B<i64> = B { v: b }; return 0`, code: "E0345" },
    retbad: { body: `val x: B<bool> = B { v: n }; return 0`, code: "E0345" },
    conflict: { body: `val c = BB { a: n, b: b }; return 0`, code: "E0345" },
    bound: { body: `val x = Bi { v: b }; return 0`, code: "E0515" },
  },
};

/** 每形态的正例格（实参与结果位全部合法 → 必须接受且 jrt 干净） */
const GENCALL_POS: { form: keyof typeof GENCALL_SIGS; sig: string; body: string }[] = [
  { form: "free", sig: `fn f(n: i64) -> i64`, body: `return gf<i64>(n)` },
  { form: "method", sig: `fn f(p: P, n: i64) -> i64`, body: `return p.m(n)` },
  { form: "gmethod", sig: `fn f(n: i64) -> i64`, body: `val g = Gb<i64> { v: n }; return g.gm(n)` },
  { form: "assoc", sig: `fn f(n: i64) -> i64`, body: `return P.nm<i64>(n)` },
  { form: "enumvar", sig: `fn f(n: i64) -> i64`, body: `val o: O<i64> = O.K(n); return 0` },
  { form: "enumrec", sig: `fn f(n: i64) -> i64`, body: `val o: OR<i64> = OR.R { v: n }; return 0` },
  { form: "ctor", sig: `fn f(n: i64) -> i64`, body: `val x: B<i64> = B { v: n }; return 0` },
];

function gencallMatrixCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  for (const [form, kinds] of Object.entries(GENCALL_NEG) as [keyof typeof GENCALL_SIGS, Partial<Record<GKind, { body: string; code: string }>>][]) {
    for (const [kind, spec] of Object.entries(kinds) as [GKind, { body: string; code: string }][]) {
      const id = `gencall/${form}/${kind}`;
      const text = [...GENCALL_PRE, `${GENCALL_SIGS[form]} { ${spec.body} }`].join("\n");
      out.push({ cell: { id, source: text, expect: "reject", expectCode: spec.code }, unit: unitOf(`type/${id}`, text) });
    }
  }
  for (const p of GENCALL_POS) {
    const id = `gencall/${p.form}/ok`;
    const text = [...GENCALL_PRE, `${p.sig} { ${p.body} }`].join("\n");
    out.push({ cell: { id, source: text, expect: "accept" }, unit: unitOf(`type/${id}`, text) });
  }
  // R6-B2：条件位泛型调用——可定型非 bool 必须拒（assertBool 归因不得放行）
  for (const c of GENCALL_COND) {
    const id = `gencall/${c.id}`;
    const text = [...GENCALL_PRE, `${c.sig} { ${c.body} }`].join("\n");
    out.push({ cell: { id, source: text, expect: "reject", expectCode: c.code }, unit: unitOf(`type/${id}`, text) });
  }
  // R6-B3：返回值断言——实例化调用点的字典/常量实参按检查器结论传递（wrong-code 探针）
  for (const r of GENCALL_RET) {
    const id = `gencall/${r.id}`;
    const text = [...GENCALL_PRE, `${r.sig} { ${r.body} }`].join("\n");
    out.push({ cell: { id, source: text, expect: "accept", expectRet: r.ret }, unit: unitOf(`type/${id}`, text) });
  }
  return out;
}

/** 条件位泛型调用违例（R6-B2）：全部须 E0345。推导形（不显式给实参）是触发面——
 *  typeOf 对推导调用得 null → assertCompat 跳过分支静默放行；显式形已可拒（对照格） */
const GENCALL_COND: { id: string; sig: string; body: string; code: string }[] = [
  { id: "cond_if", sig: `fn f(p: P, n: i64) -> i64`, body: `if p.m(n) { return 1 } return 0`, code: "E0345" },
  { id: "cond_while", sig: `fn f(p: P, n: i64) -> i64`, body: `while p.m(n) { return 1 } return 0`, code: "E0345" },
  { id: "cond_and", sig: `fn f(b: bool, p: P, n: i64) -> i64`, body: `if b && p.m(n) { return 1 } return 0`, code: "E0345" },
  { id: "cond_or", sig: `fn f(b: bool, p: P, n: i64) -> i64`, body: `if b || p.m(n) { return 1 } return 0`, code: "E0345" },
  { id: "cond_guard", sig: `fn f(p: P, n: i64) -> i64`, body: `guard p.m(n) else { return 0 } return 1`, code: "E0345" },
  { id: "cond_ifexpr", sig: `fn f(p: P, n: i64) -> i64`, body: `val v: i64 = if p.m(n) { 1 } else { 2 }; return v`, code: "E0345" },
  { id: "cond_fn", sig: `fn f(n: i64) -> i64`, body: `if gf(n) { return 1 } return 0`, code: "E0345" },
  { id: "cond_nested", sig: `fn f(n: i64) -> i64`, body: `if gf(gf(n)) { return 1 } return 0`, code: "E0345" },
  { id: "cond_explicit", sig: `fn f(p: P, n: i64) -> i64`, body: `if p.m<i64>(n) { return 1 } return 0`, code: "E0345" },
];

/** 返回值断言正例（R6-B3）：实例化结果须按检查器结论发射 */
const GENCALL_RET: { id: string; sig: string; body: string; ret: string }[] = [
  { id: "ret_free", sig: `fn f() -> i64`, body: `return gf<i64>(7)`, ret: "7" },
  { id: "ret_free_const", sig: `fn f() -> i64`, body: `return gc<7>()`, ret: "7" },
  { id: "ret_method", sig: `fn f(p: P) -> i64`, body: `return p.m<i64>(7)`, ret: "7" },
  { id: "ret_method_const", sig: `fn f(p: P) -> i64`, body: `return p.mc<7>()`, ret: "7" },
  { id: "ret_gmethod", sig: `fn f() -> i64`, body: `val g = Gb<i64> { v: 0 }; return g.gm<i64>(7)`, ret: "7" },
  { id: "ret_assoc", sig: `fn f() -> i64`, body: `return P.nm<i64>(7)`, ret: "7" },
];

// ============================================================================
// R7-B2 字典传递矩阵（T-20261103-r7-b2）：按验收方 gen43.py G/H 族等价形态，
// 断言 sizeof<T>() / 常量实参返回值——传进字典的类型才是被测对象。
// ============================================================================

const G2_PRE = [
  `struct P { x: i64 }`,
  `impl P {`,
  `  fn sz<T>(self) -> usize { return sizeof<T>() }`,
  `  fn sa<T>(self, a: T) -> usize { return sizeof<T>() }`,
  `  fn ss<T>(self, a: []T) -> usize { return sizeof<T>() }`,
  `  fn cn<const N: isize>(self) -> isize { return N }`,
  `  fn ca<const N: isize>(self, a: [N]u8) -> isize { return N }`,
  `  fn fw<T>(self, a: T) -> usize { return self.sz<T>() }`,
  `  fn st<T>() -> usize { return sizeof<T>() }`,
  `  fn sc<const N: isize>() -> isize { return N }`,
  `  fn me<T>(self, a: T) -> usize { return sz<T>() }`,
  `}`,
  `struct W<T> { v: T }`,
  `impl<T> W<T> {`,
  `  fn wz(self) -> usize { return sizeof<T>() }`,
  `  fn wm<U>(self) -> usize { return sizeof<T>() + sizeof<U>() }`,
  `  fn nw(own v: T) -> W<T> { return W { v: own v } }`,
  `}`,
  `trait Sz {`,
  `  fn sz(self) -> usize`,
  `  fn szm<U>(self) -> usize`,
  `}`,
  `impl<T> Sz for W<T> {`,
  `  fn sz(self) -> usize { return sizeof<T>() }`,
  `  fn szm<U>(self) -> usize { return sizeof<T>() + sizeof<U>() }`,
  `}`,
  `impl<T> Sz for Vec<T> {`,
  `  fn sz(self) -> usize { return sizeof<T>() }`,
  `  fn szm<U>(self) -> usize { return sizeof<T>() + sizeof<U>() }`,
  `}`,
  `struct Q { p: P }`,
  `fn mkp() -> P { return P { x: 1 } }`,
  `fn sz<T>() -> usize { return sizeof<T>() }`,
  `fn fw<T>(a: T) -> usize { return sz<T>() }`,
  `fn fw2<T>(a: []T) -> usize { return sz<T>() }`,
  `fn fzw<T>(a: T) -> usize { return sz<[2]T>() }`,
  `fn cn<const N: isize>() -> isize { return N }`,
  `fn gm<T>(p: P, a: T) -> usize { return p.me(a) }`,
  `fn rc<T>(k: i64, a: T) -> usize { if k == 0 { return sizeof<T>() } return rc(k - 1, a) }`,
  `fn bs<T: Sz>(a: T) -> usize { return a.sz() }`,
  `fn bszm<T: Sz>(a: T) -> usize { return a.szm<i32>() }`,
  `fn clo<T>(a: T) -> usize { val g = fn[]() -> usize { return sz<T>() }; return g() }`,
  `fn takew(own a: W<i32>) -> usize { return a.sz() }`,
  `fn idu(a: usize) -> usize { return a }`,
];

/** m1 常量转发载体（现检查器对 `cn<N>()` 报 E0345——只在需要它们的格注入前导） */
const G2_M1_PRE = [
  `fn cf<const N: isize>() -> isize { return cn<N>() }`,
  `fn ca<const N: isize>(a: [N]u8) -> isize { return cn<N>() }`,
];

/** 接收者形态：预备语句 + 接收者表达式（gen43 RECV 表同构） */
const G2_RECVS: { id: string; pre: string; recv: string }[] = [
  { id: "ann", pre: `val p: P = P { x: 1 }`, recv: `p` },
  { id: "noann", pre: `val p = P { x: 1 }`, recv: `p` },
  { id: "var", pre: `var p = P { x: 1 }`, recv: `p` },
  { id: "call", pre: ``, recv: `mkp()` },
  { id: "fld", pre: `val q = Q { p: P { x: 1 } }`, recv: `q.p` },
  { id: "lit", pre: ``, recv: `(P { x: 1 })` },
  { id: "heap", pre: `val p: heap P = new heap P { x: 1 }`, recv: `p` },
  { id: "heapna", pre: `val p = new heap P { x: 1 }`, recv: `p` },
];

/** 调用形态：返回类型 × 调用串 × 期望值（gen43 CALL 表同构） */
const G2_CALLS: { id: string; ret: "usize" | "isize"; call: string; val: string }[] = [
  { id: "exp", ret: "usize", call: `{r}.sz<i32>()`, val: "4" },
  { id: "sa", ret: "usize", call: `{r}.sa(n)`, val: "4" },
  { id: "saexp", ret: "usize", call: `{r}.sa<i64>(n)`, val: "8" },
  { id: "ss", ret: "usize", call: `{r}.ss(b0[0..2])`, val: "4" },
  { id: "cn", ret: "isize", call: `{r}.cn<7>()`, val: "7" },
  { id: "ca", ret: "isize", call: `{r}.ca(b)`, val: "3" },
  { id: "fw", ret: "usize", call: `{r}.fw(n)`, val: "4" },
];

/** 非接收者形态的正例（gen43 FREE + F2 族 + §14.3 维度）；extraPre=格级附加声明 */
const G2_OTHER: { id: string; body: string; ret: string; fret?: string; outcome?: "fail" | "fault"; extraPre?: string[] }[] = [
  // —— 自由/关联/impl 层 ——
  { id: "x_st", fret: "usize", body: `val r: usize = P.st<i32>(); return r`, ret: "4" },
  { id: "x_sc", fret: "isize", body: `val r: isize = P.sc<7>(); return r`, ret: "7" },
  { id: "x_wz", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; val r: usize = w.wz(); return r`, ret: "4" },
  { id: "x_wm", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; val r: usize = w.wm<i64>(); return r`, ret: "12" },
  { id: "x_wn", fret: "usize", body: `val n: i32 = 1; val r: usize = W.nw(own n).wz(); return r`, ret: "4" },
  { id: "x_wna", fret: "usize", body: `val wa = W<i32> { v: 1 }; val r: usize = wa.wz(); return r`, ret: "4" },
  // —— 转发（gen43 H 族） ——
  { id: "h_fw", fret: "usize", body: `val n: i32 = 1; val r: usize = fw(n); return r`, ret: "4" },
  { id: "h_fw2", fret: "usize", body: `val b0: [2]i32 = [1, 2]; val r: usize = fw2(b0[0..2]); return r`, ret: "4" },
  { id: "h_cf", body: `val r: isize = cf<7>(); return r`, ret: "7", extraPre: G2_M1_PRE },
  { id: "h_ca", body: `val b: [3]u8 = [1, 2, 3]; val r: isize = ca(b); return r`, ret: "3", extraPre: G2_M1_PRE },
  { id: "h_gm", fret: "usize", body: `val n: i32 = 1; val pp = P { x: 1 }; val r: usize = gm(pp, n); return r`, ret: "4" },
  { id: "h_rc", fret: "usize", body: `val n: i32 = 1; val r: usize = rc(2, n); return r`, ret: "4" },
  { id: "h_lit", fret: "usize", body: `val r: usize = fw(1); return r`, ret: "8" },
  // —— §14.3：复合转发 ——
  { id: "d_fzw", fret: "usize", body: `val n: i32 = 1; val r: usize = fzw(n); return r`, ret: "8" },
  { id: "d_szc", fret: "usize", body: `val r: usize = sz<[2]u8>(); return r`, ret: "2" },
  // —— §14.3：T 约束 / dyn 分派（impl 层字典从接收者 dicts 取） ——
  { id: "d_bound_impl", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; val r: usize = bs(w); return r`, ret: "4" },
  { id: "d_bound_gen", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; val r: usize = bszm(w); return r`, ret: "8" },
  { id: "d_dyn", fret: "usize", body: `val d: heap dyn Sz = new heap W<i32> { v: 1 }; val r: usize = d.sz(); return r`, ret: "4" },
  // —— §14.3：内建宿主 trait impl（R7-B5） ——
  { id: "d_vec", fret: "usize", body: `val v: Vec<i32> = Vec.new(); val r: usize = v.sz(); return r`, ret: "4" },
  { id: "d_vec_gen", fret: "usize", body: `val v: Vec<i32> = Vec.new(); val r: usize = v.szm<i64>(); return r`, ret: "12" },
  // —— §14.3：闭包内用外层 T ——
  { id: "d_clo", fret: "usize", body: `val n: i32 = 1; val r: usize = clo(n); return r`, ret: "4" },
  // —— §14.3：调用所在位置 ——
  { id: "p_stmt", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; w.wz(); val r: usize = 4; return r`, ret: "4" },
  { id: "p_arg", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; val r: usize = idu(w.wz()); return r`, ret: "4" },
  { id: "p_cond", body: `val w: W<i32> = W<i32> { v: 1 }; if w.wz() == 4 { return 7 } return 0`, ret: "7" },
  { id: "p_ret", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; return w.wz()`, ret: "4" },
  { id: "p_looptail", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; var s: usize = 0; for i in 0..2 { s = w.wz() } return s`, ret: "4" },
  { id: "p_match", fret: "usize", body: `val w: W<i32> = W<i32> { v: 1 }; val k: i64 = 0; val r: usize = match k { 0 -> { w.wz() } _ -> { 0 } }; return r`, ret: "4" },
  // —— §14.3：实例字典不影响 == / 移动 / 复制 ——
  { id: "v_eq", body: `val a = W<i32> { v: 1 }; val c = W<i32> { v: 1 }; if a == c { return 7 } return 0`, ret: "7" },
  { id: "v_move", fret: "usize", body: `val w = W<i32> { v: 1 }; val r: usize = takew(own w); return r`, ret: "4" },
  { id: "v_copy", fret: "usize", body: `val w = W<i32> { v: 1 }; val w2: W<i32> = w; val r: usize = w2.wz(); return r`, ret: "4" },
  // —— §14.3：析构路径读 impl 字典（sizeof 错 → assert 挂 → fail） ——
  { id: "v_drop", fret: "usize", body: `val d = G2D<i32> { v: 1 }; return 0`, ret: "0", outcome: undefined },
];

/** 析构路径载体：drop 钩子断言 impl 字典取到的 sizeof<T>() */
const G2_DROP_PRE = [
  `struct G2D<T> { v: T }`,
  `impl<T> Drop for G2D<T> {`,
  `  fn drop(mut self) { assert(sizeof<T>() == 4) }`,
  `}`,
];

function g2MatrixCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  for (const rv of G2_RECVS) {
    for (const cl of G2_CALLS) {
      const id = `gencall/recv/${rv.id}_${cl.id}`;
      const body =
        `fn f() -> ${cl.ret} { val n: i32 = 1; val b: [3]u8 = [1, 2, 3]; val b0: [2]i32 = [1, 2]; ` +
        `${rv.pre}; val r: ${cl.ret} = ${cl.call.replace("{r}", rv.recv)}; return r }`;
      const text = [...G2_PRE, body].join("\n");
      out.push({ cell: { id, source: text, expect: "accept", expectRet: cl.val }, unit: unitOf(`type/${id}`, text) });
    }
  }
  for (const o of G2_OTHER) {
    const id = `gencall/${o.id}`;
    const pre = [...G2_PRE, ...(o.id === "v_drop" ? G2_DROP_PRE : []), ...(o.extraPre ?? [])];
    const text = [...pre, `fn f() -> ${o.fret ?? "i64"} { ${o.body} }`].join("\n");
    out.push({
      cell: { id, source: text, expect: "accept", expectRet: o.ret, expectOutcome: o.outcome },
      unit: unitOf(`type/${id}`, text),
    });
  }
  return out;
}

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
    // 验收 M1：标注写法——未标注 `val` 会先触 E0311，掩盖目标码
    add("E0339_method", fo.name, body(fo.pre, `val t: i64 = (${fo.e}).nope()`), "E0339");
    add("E0339_field", fo.name, body(fo.pre, `val t: i64 = (${fo.e}).nope`), "E0339");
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
  add("E0339_assoc", "direct", body([], `val t: i64 = S.nope()`), "E0339");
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
function execute(u: Unit, asts: import("../src/frontend/surface_ast.ts").ModuleFile[], expectRet?: string): { outcomes: TestOutcome[]; retDetail?: string } {
  const inputs = asts.map((ast) => ({ file: ast.span.file, ast }));
  let ld: Loaded;
  try {
    ld = load(inputs, 50_000);
  } catch (e) {
    return { outcomes: [{ name: u.id, kind: "unrunnable", detail: `装载失败：${(e as Error).message}` }] };
  }
  const d: Decls = collectDecls(asts);
  const decl = d.fns.get("f");
  if (decl === undefined) return { outcomes: [{ name: u.id, kind: "unrunnable", detail: "无 f" }] };
  const out: TestOutcome[] = [];
  let retDetail: string | undefined;
  for (let v = 0; v < 4; v++) {
    const r = expectRet === undefined ? { outcome: drive(ld, decl, d, v), value: undefined } : driveRet(ld, decl, d, v);
    out.push(r.outcome);
    if (expectRet !== undefined && r.outcome.kind === "pass" && r.value !== expectRet) {
      retDetail = `返回值 ${r.value} ≠ 期望 ${expectRet}`;
    }
  }
  return { outcomes: out, retDetail };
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
      const { outcomes, retDetail } = execute(unit, asts, cell.expectRet);
      const u2 = unitOutcome(outcomes);
      const st = u2 === "bad" ? "accept_bad" : u2 === "illtyped" ? "accept_illtyped" : u2 === "clean" ? "accept_clean" : "accept_unverified";
      const det = [outcomes.filter((o) => o.kind !== "pass").map((o) => `${o.name}:${o.kind}`).join(" "), retDetail ?? ""].join(" ").trim();
      const outMiss =
        cell.expectOutcome !== undefined && !outcomes.some((o) => o.kind === cell.expectOutcome)
          ? `期望执行结论 ${cell.expectOutcome} 未出现（实得 ${outcomes.map((o) => o.kind).join(",") || "无运行"}）`
          : undefined;
      v = {
        id: cell.id,
        matrix,
        // expectOutcome 格：期望的 fail/fault 出现即达成（执行结论本身即断言对象，unitOutcome 恒非 clean）；
        // 但 violation/illtyped 仍是健全性缺陷，不被 expectOutcome 命中掩盖
        status:
          retDetail !== undefined || outMiss !== undefined
            ? "accept_bad"
            : u2 === "bad" || u2 === "illtyped" || cell.expectOutcome === undefined
              ? st
              : "accept_clean",
        codes,
        detail: [det, outMiss ?? ""].join(" ").trim(),
      };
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
  const type = only === undefined || only === "type"
    ? runCells("type", [...typeMatrixCells(), ...positiveCells(), ...extraCells(), ...xtypeCells(), ...gencallMatrixCells(), ...g2MatrixCells()], verbose)
    : empty;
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
