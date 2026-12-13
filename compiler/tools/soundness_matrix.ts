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

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, unitOutcome, type Unit, specCorpus, corpus35, seed10 } from "../src/backend/js/corpus.ts";
import { collectDecls, drive, driveRet, load, parseSource, type Decls, type Loaded, type TestOutcome } from "../src/backend/js/run.ts";
import { skipByRule, skipCounts, SKIP_CATEGORY_NAMES } from "../src/verify/skip_audit.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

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
  /** R8-M5：在全新解析的 AST 上装载运行（jenny run 路径——AST 上没有检查器注解） */
  readonly fresh?: boolean;
  /** R11：这些码出现即算未通过（级联诊断锁；expectCode 只要求出现，不管多出来的码） */
  readonly forbid?: readonly string[];
  /** 台账 D152：这些告警码出现即算未通过（接受格里断言“告警被消掉 / 没有多余告警”）；告警码由 checkerVerdict 的 warnings 给出 */
  readonly forbidWarn?: readonly string[];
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
    case "vec_slice": return { pre: [`var v: Vec<u8> = Vec.new()`, `v.push(7)`], e: `v.as_slice()` };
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

/** 数组来源的「整体取切片 a.as_slice()」中转（demote；2026-11-06 P-25 取消隐式降级，改测显式切片的逃逸）。 */
function demoteSrc(src: string): { pre: string[]; e: string } | null {
  if (src === "arr_ann") return { pre: [`var a: [3]u8 = [3]u8 { fill: 7 }`], e: `a.as_slice()` };
  if (src === "arr_unann") return { pre: [`var a: [3]u8 = [3]u8 { fill: 7 }`], e: `a.as_slice()` };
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
        // 台账 D233：mut_param 去向把 d 作 `mut []u8` 实参传给 setv；d 的初值取自形参 p，
        // 须是可写源（mut p: []u8），避免合法矩阵格被只读视图写入规则 E0106 误伤
        const pDecl = sk === "mut_param" && vt === "[]u8" ? `mut p: ${vt}` : `p: ${vt}`;
        const text = [
          ...helpersBase(vt),
          ...k.helpers,
          `fn f(n: isize, ${pDecl}) -> ${rvt} {`,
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
    `impl<T> Gb<T> { pub fn get(self) -> T { return self.v } pub fn gm<U>(self, u: U) -> i64 { return 0 } pub fn me(self) -> Self { return self } }`,
    `struct Gn<const N: isize> { d: [N]u8 }`,
    `fn gn<const N: isize>(a: [N]u8) -> i64 { return 0 }`,
    `fn gn2<const N: isize>(a: [N]u8) -> [N]u8 { return a }`,
    `fn ge<T>(x: T) -> i64 { return 0 }`,
    `enum Gt<T> { S(T), N }`,
    `fn ti(a: Gb<i64>) -> i64 { return 0 }`,
    `fn mk2() -> heap Ib2 { return new heap Ib2 { x: 1 } }`,
    `fn mkf() -> fn(isize) -> i64 { return fn[](x: isize) -> i64 => 7 }`,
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
  // B1 第三路径：文件级 `out.length` 把警告计入——另一函数的 W0303 不能豁免本函数的错误
  // （S2.1b-4 第 3 步：用户结构体缺成员由 E0348 改报 E0339，被掩盖的是同一类“本函数有错误级诊断”，期望码随之改为 E0339）
  {
    const text = [
      `fn g() { val s = new stack [3]u8 { fill: 0 } }`,
      `struct Ib { x: bool }`,
      `fn f(w: Ib) -> i64 { return w.nope }`,
    ].join("\n");
    out.push({ cell: { id: `extra/w0303_mask`, source: text, expect: "reject", expectCode: "E0339" }, unit: unitOf(`type/extra/w0303_mask`, text) });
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
  // 台账 D71（S2.1c T4）：切片视图进可空位。`?` 属于紧邻的完整类型（core/04 类型修饰符结合规则）：`([]T)?` 与 `[]? T` 是可空切片，`[](T?)`（裸写 `[]T?`，报 W0304）是元素可空的切片，
  // 所以 `[]T → ([]T)?` 是可空提升（接受），`[]T → [](T?)` 是元素类型不同（切片元素位不变式，拒）。str 的对照格同在
  add("slice/nullable_promote", `val o: ([]u8)? = p; return 0`, "accept", undefined, `fn f(p: []u8) -> i64 {`);
  add("slice/nullable_promote_new_stack", `val o: ([]u8)? = new stack [n]u8 { fill: 0 }; return 0`, "accept", undefined, `fn f(n: isize) -> i64 {`);
  add("slice/nullable_elem_invariant", `val o: [](u8?) = p; return 0`, "reject", "E0345", `fn f(p: []u8) -> i64 {`);
  // P-27：前缀形 `[]? u8` 与括号形 `([]u8)?` 是同一个类型——可空提升接受、`new stack` 结果同样接受；null 进入接受
  add("slice/nullable_prefix_promote", `val o: []? u8 = p; return 0`, "accept", undefined, `fn f(p: []u8) -> i64 {`);
  add("slice/nullable_prefix_promote_new_stack", `val o: []? u8 = new stack [n]u8 { fill: 0 }; return 0`, "accept", undefined, `fn f(n: isize) -> i64 {`);
  add("slice/nullable_prefix_null", `val o: []? u8 = null; return 0`, "accept", undefined, `fn f() -> i64 {`);
  add("str/nullable_promote", `val o: str? = p; return 0`, "accept", undefined, `fn f(p: str) -> i64 {`);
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
  add("tail/view_slice", `var v: Vec<i64> = Vec.new(); v.push(7); v.push(8); var w: Vec<i64> = Vec.new(); for x in v.as_slice() { w.push(own x) } assert(w.len() == 2)`, "accept");
  add("tail/vec", `var v: Vec<i64> = Vec.new(); v.push(7); v.push(8); var w: Vec<i64> = Vec.new(); for x in v { w.push(own x) } assert(w.len() == 2)`, "accept");
  add("tail/array", `val a: [3]u8 = [3]u8 { fill: 5 }; var w: Vec<i64> = Vec.new(); for x in a { w.push(own x.as<i64>()) } assert(w.len() == 3)`, "accept");
  add("tail/iterate", `var v: Vec<i64> = Vec.new(); v.push(7); v.push(8); var w: Vec<i64> = Vec.new(); for x in v.iterate() { w.push(own x) } assert(w.len() == 2)`, "accept");
  add("tail/enumerate", `var v: Vec<i64> = Vec.new(); v.push(7); v.push(8); var w: Vec<i64> = Vec.new(); for i, x in v.enumerate() { w.push(own i.as<i64>() + x) } assert(w.len() == 2)`, "accept");
  add("tail/string", `var w: Vec<i64> = Vec.new(); for ch in "ab" { w.push(1) } assert(w.len() == 2)`, "accept");
  add("tail/for_own", `var v: Vec<i64> = Vec.new(); v.push(7); v.push(8); var w: Vec<i64> = Vec.new(); for own x in own v { w.push(own x) } assert(w.len() == 2)`, "accept");
  add("tail/while_is", `var o: Ib2? = Ib2 { x: 5 }; var w: Vec<i64> = Vec.new(); while o is some(v) { o = null; w.push(own v.x) } assert(w.len() == 1)`, "accept");
  add("tail/nested", `var v: Vec<i64> = Vec.new(); v.push(7); v.push(8); var w: Vec<i64> = Vec.new(); for i in 0..2 { for x in v { w.push(own x) } } assert(w.len() == 4)`, "accept");
  // 尾表达式故障暴露：修复前静默丢弃 → 接受且干净（假绿）；修复后 fail/fault 须出现
  add("tail/assert_fail", `for i in 0..2 { assert(false) }`, "accept", undefined, undefined, "fail");
  add("tail/oob_index", `val a: [1]i64 = [1]; for i in 0..2 { a[5] }`, "accept", undefined, undefined, "fault");
  add("tail/oob_view", `var v: Vec<i64> = Vec.new(); v.push(7); v.push(8); var w: Vec<i64> = Vec.new(); for x in v { w[9] }`, "accept", undefined, undefined, "fault");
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

/** A 型值进入 W 型位是否合法（core/01 §1.4 兼容性放行全集；其余一律 fail-closed 拒绝）。
 *  2026-11-06 P-25 VC-1：`String` ↔ `str`、`Vec<T>` / `[N]T` → `[]T` 不再隐式兼容（4 格转拒绝，期望 E0345） */
function xtypeLegal(w: string, a: string): boolean {
  if (w === a) return true;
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
      const viewConv = (w.k === "str" && a.k === "String") || (w.k === "String" && a.k === "str") || (w.k === "slice" && (a.k === "Vec" || a.k === "arr"));
      out.push({ cell: { id, source: text, expect: legal ? "accept" : "reject", expectCode: viewConv ? "E0345" : undefined }, unit: unitOf(`type/${id}`, text) });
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
  `impl<T> Gb<T> {`,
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
 *  synth 对推导调用得 null → assertCompat 跳过分支静默放行；显式形已可拒（对照格） */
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
  `impl<T: NonView> Sz for Vec<T> {`,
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
// R15 S6-4（台账 D29）：`Drop` 不是语言里的 trait（析构钩子是固有 impl 里的 `pub fn drop(own self)`，core/02 §3.4），
// 原先写成 `impl<T> Drop for G2D<T>` 时 `Drop` 是未声明名，如今报 E0347；改成规范写法
const G2_DROP_PRE = [
  `struct G2D<T> { v: T }`,
  `impl<T> G2D<T> {`,
  `  pub fn drop(own self) { assert(sizeof<T>() == 4) }`,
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

// ============================================================================
// R8 字典传递 + P-24 不相交特化矩阵（T-20261104-r8-dict-fix）
//
// 用例来源：验收报告 §15 探针（gen1–gen6 / sp/*.cases）与 P-24 §6 正反例表（按“落地后”列）。
// 每格一个完整程序，`fn f` 为驱动入口；expectRet 断言返回值（wrong-code 探针），
// expectOutcome 断言执行结论（契约违例等故障暴露），fresh=true 在全新解析的 AST 上装载
// （jenny run 无注解路径）。
// ============================================================================

interface R8Case {
  readonly id: string;
  readonly src: string;
  readonly expect: "reject" | "accept";
  readonly code?: string;
  readonly ret?: string;
  readonly outcome?: "fail" | "fault";
  readonly fresh?: boolean;
  /** 这些诊断码出现即算本格未通过（R11 级联锁） */
  readonly forbid?: readonly string[];
}

const R8_W = `struct W<T> { v: T }`;
const R8_PR = `struct Pr<A, B> { a: A, b: B }`;
const R8_TR = `trait Tr { fn t(self) -> i64 }`;

const R8_CASES: R8Case[] = [
  // ---- P-24 §6.1 内存和类型安全 ------------------------------------------
  { id: "p24/t1", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i32 { return self.v } }\nfn f() -> i32 { val s: String = "abc"; val w: W<String> = W { v: s }; return w.a() + 1 }`, expect: "reject", code: "E0339" },
  { id: "p24/t2", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i32 { return self.v } }\nfn f() -> i32 { val w: W<f64> = W { v: 1.5 }; return w.a() }`, expect: "reject", code: "E0339" },
  { id: "p24/t3", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i32 { return self.v } }\nfn f() -> i32 { val w: W<heap i64> = W { v: new heap i64 { 1 } }; return w.a() }`, expect: "reject", code: "E0339" },
  { id: "p24/t4", src: `${R8_W}\nimpl W<i32> { fn dup(self) -> i32 { val x: i32 = self.v; val y: i32 = self.v; return x + y } }\nfn f() -> i32 { val w: W<heap i64> = W { v: new heap i64 { 1 } }; return w.dup() }`, expect: "reject", code: "E0339" },
  { id: "p24/t4d", src: `${R8_W}\nimpl W<i32> { fn dup(self) -> i32 { val x: i32 = self.v; val y: i32 = self.v; return x + y } }\nfn f() -> i32 { val w: W<i32> = W { v: 1 }; return w.dup() }`, expect: "accept", ret: "2" },
  { id: "p24/t4e", src: `${R8_W}\nimpl<T> W<T> { fn dup(self) -> i32 { val x: T = self.v; val y: T = self.v; return 1 } }\nfn f() -> i32 { return 1 }`, expect: "reject", code: "E0211" },
  { id: "p24/t5", src: `${R8_W}\nimpl W<heap i64> { fn dup(self) -> i64 { val a: heap i64 = self.v; val b: heap i64 = self.v; return 1 } }\nfn f() -> i64 { val w: W<heap i64> = W { v: new heap i64 { 1 } }; return w.dup() }`, expect: "reject", code: "E0211" },
  { id: "p24/t6", src: `${R8_W}\nimpl<X> W<X> { fn dup(self) -> i64 { val a: X = self.v; val b: X = self.v; return 1 } }\nfn f() -> i64 { val w: W<heap i64> = W { v: new heap i64 { 1 } }; return w.dup() }`, expect: "reject", code: "E0211" },
  { id: "p24/t7", src: `${R8_PR}\nimpl<A: TrivialCopy, B> Pr<B, A> { fn dup(self) -> i64 { val x: B = self.a; val y: B = self.a; return 1 } }\nfn f() -> i64 { val p: Pr<heap i64, i32> = Pr { a: new heap i64 { 1 }, b: 2 }; return p.dup() }`, expect: "reject", code: "E0211" },
  { id: "p24/t8", src: `${R8_W}\nimpl W<[]i64> { fn bad(mut self, n: isize) { val arr = new stack [n]i64 { fill: 99 }; self.v = arr } }\nfn f() -> i64 { val a: [2]i64 = [1, 2]; var w: W<[]i64> = W { v: a }; w.bad(2); return w.v[0] }`, expect: "reject", code: "E0203" },
  { id: "p24/o1", src: `${R8_W}\nimpl W<i32> { fn a(mut self) { self.v = 1 } }\nimpl W<u8> { fn a(self) { } }\nfn f() -> i64 { val w: W<i32> = W { v: 0 }; w.a(); return 1 }`, expect: "reject", code: "E0106" },
  { id: "p24/o2", src: `${R8_W}\nimpl W<i32> { fn pick(self, a: []i64, b: []i64) -> []i64 { return a } }\nimpl W<u8> { fn pick(self, a: []i64, b: []i64) -> []i64 { return b } }\nfn g(ext: []i64) -> []i64 { val w: W<i32> = W { v: 1 }; val l: []i64 = new stack [2]i64 { fill: 7 }; return w.pick(l, ext) }\nfn f() -> i64 { val e: [1]i64 = [1]; val r: []i64 = g(e); return r[0] }`, expect: "reject", code: "E0207" },
  { id: "p24/o2c", src: `${R8_W}\nimpl W<i32> { fn pick(self, a: []i64, b: []i64) -> []i64 { return a } }\nfn g(ext: []i64) -> []i64 { val w: W<i32> = W { v: 1 }; val l: []i64 = new stack [2]i64 { fill: 7 }; return w.pick(l, ext) }\nfn f() -> i64 { val e: [1]i64 = [1]; val r: []i64 = g(e); return r[0] }`, expect: "reject", code: "E0207" },

  // ---- P-24 §6.2 适用性 ---------------------------------------------------
  { id: "p24/a1", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 1 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a() }`, expect: "accept", ret: "1" },
  { id: "p24/a2", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 1 } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0339" },
  { id: "p24/a5", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 1 } }\nfn g<T>(w: W<T>) -> i64 { return w.a() }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return g(w) }`, expect: "reject", code: "E0339" },
  { id: "p24/a6", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i32 { return self.v } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; assert(w.a() == 1); return 1 }`, expect: "accept", ret: "1" },
  { id: "p24/a7", src: `${R8_W}\nimpl W<i32> { fn a(self) -> bool { return self.v } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return 0 }`, expect: "reject", code: "E0345" },
  { id: "p24/a8", src: `${R8_W}\nimpl W<i32> { fn a(self) -> usize { return sizeof<i32>() } }\nfn f() -> usize { val w: W<i32> = W { v: 1 }; return w.a() }`, expect: "accept", ret: "4" },
  { id: "p24/a9", src: `${R8_W}\nimpl W<i32> { fn a(self) -> usize { return sizeof<i32>() } }\nfn f() -> usize { val w: W<u8> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0339" },
  { id: "p24/a11", src: `struct X { b: u8 }\n${R8_W}\nimpl W<X> { fn a(self) -> usize { return sizeof<X>() } }\nfn f() -> usize { val w: W<X> = W { v: X { b: 1 } }; return w.a() }`, expect: "accept", ret: "1" },
  { id: "p24/a12", src: `struct X { b: u8 }\n${R8_W}\nimpl W<X> { fn a(self) -> usize { return sizeof<X>() } }\nfn f() -> usize { val w: W<i64> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0339" },
  { id: "p24/i1", src: `${R8_W}\nimpl<T> W<T> { fn a(self) -> i64 { return 1 } }\nimpl W<i32> { fn b(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a() + w.b() }`, expect: "accept", ret: "3" },
  { id: "p24/i2", src: `${R8_W}\nimpl<T> W<T> { fn a(self) -> i64 { return 1 } }\nimpl W<i32> { fn b(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return w.b() }`, expect: "reject", code: "E0339" },
  { id: "p24/i4", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 1 } }\nfn f() -> i64 { val w: heap W<i32> = new heap W<i32> { v: 1 }; return w.a() }`, expect: "accept", ret: "1" },
  { id: "p24/i5", src: `${R8_W}\nimpl W<u8> { fn a(self) -> usize { return sizeof<u8>() } }\nfn f() -> usize { val w = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0339" },
  { id: "p24/h1", src: `enum O<T> { N, S(T) }\nimpl O<i32> { fn a(self) -> i64 { return 1 } }\nfn f() -> i64 { val o: O<u8> = O.S(1); return o.a() }`, expect: "reject", code: "E0339" },

  // ---- P-24 §6.3 目标形态 -------------------------------------------------
  { id: "p24/b1", src: `${R8_PR}\nimpl<X> Pr<i32, X> { fn x(self) -> usize { return sizeof<X>() } }\nfn f() -> usize { val p: Pr<i32, u8> = Pr { a: 1, b: 2 }; return p.x() }`, expect: "accept", ret: "1" },
  { id: "p24/b2", src: `${R8_PR}\nimpl<X> Pr<i32, X> { fn x(self) -> usize { return sizeof<X>() } }\nfn f() -> usize { val p: Pr<u8, u8> = Pr { a: 1, b: 2 }; return p.x() }`, expect: "reject", code: "E0339" },
  { id: "p24/b3", src: `${R8_PR}\nimpl<T> Pr<T, T> { fn x(self) -> usize { return sizeof<T>() } }\nfn f() -> usize { val p: Pr<i32, u8> = Pr { a: 1, b: 2 }; return p.x() }`, expect: "reject", code: "E0339" },
  { id: "p24/b4", src: `${R8_PR}\nimpl<T> Pr<T, T> { fn x(self) -> usize { return sizeof<T>() } }\nfn f() -> usize { val p: Pr<i32, i32> = Pr { a: 1, b: 2 }; return p.x() }`, expect: "accept", ret: "4" },
  { id: "p24/b5", src: `${R8_PR}\nimpl<X, Y> Pr<Y, X> { fn x(self) -> usize { return sizeof<X>() } }\nfn f() -> usize { val p: Pr<i64, u8> = Pr { a: 1, b: 2 }; return p.x() }`, expect: "accept", ret: "1" },
  { id: "p24/b6", src: `${R8_W}\nimpl<T> W<W<T>> { fn x(self) -> usize { return sizeof<T>() } }\nfn f() -> usize { val w: W<W<u8>> = W { v: W { v: 1 } }; return w.x() }`, expect: "accept", ret: "1" },
  { id: "p24/b7", src: `${R8_W}\nimpl<T> W<W<T>> { fn x(self) -> usize { return sizeof<T>() } }\nfn f() -> usize { val w: W<u8> = W { v: 1 }; return w.x() }`, expect: "reject", code: "E0339" },
  { id: "p24/b8", src: `${R8_W}\nimpl<T> W<[2]T> { fn x(self) -> usize { return sizeof<T>() } }\nfn f() -> usize { val w: W<[2]u8> = W { v: [1, 2] }; return w.x() }`, expect: "accept", ret: "1" },
  { id: "p24/b9", src: `${R8_W}\nimpl<U> W<i32> { fn x(self) -> usize { return sizeof<U>() } }\nfn f() -> usize { val w: W<i32> = W { v: 1 }; return w.x() }`, expect: "reject", code: "E0516" },
  { id: "p24/b10", src: `struct S { v: i32 }\nimpl<U> S { fn x(self) -> usize { return sizeof<U>() } }\nfn f() -> usize { val s: S = S { v: 1 }; return s.x() }`, expect: "reject", code: "E0516" },
  { id: "p24/b11", src: `trait It { type Item }\n${R8_W}\nimpl<T: It> W<T.Item> { fn x(self) -> i64 { return 1 } }\nfn f() -> i64 { return 0 }`, expect: "reject", code: "E0516" },
  { id: "p24/b12", src: `struct A<T, const N: isize> { v: T }\nimpl A<i32, 3> { fn x(self) -> i64 { return 1 } }\nfn f() -> i64 { val a: A<i32, 3> = A { v: 1 }; return a.x() }`, expect: "accept", ret: "1" },
  { id: "p24/b13", src: `struct A<T, const N: isize> { v: T }\nimpl A<i32, 3> { fn x(self) -> i64 { return 1 } }\nfn f() -> i64 { val a: A<i32, 4> = A { v: 1 }; return a.x() }`, expect: "reject", code: "E0339" },
  { id: "p24/b14", src: `struct A<T, const N: isize> { v: T }\nimpl<const M: isize> A<i32, M> { fn x(self) -> isize { return M } }\nfn f() -> isize { val a: A<i32, 3> = A { v: 1 }; return a.x() }`, expect: "accept", ret: "3" },
  { id: "p24/a10", src: `${R8_W}\nimpl W<T> { fn a(self) -> usize { return sizeof<T>() } }\nfn f() -> usize { val w: W<u8> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0516" },
  { id: "p24/a13", src: `${R8_W}\nimpl W { fn a(self) -> i64 { return 1 } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0516" },
  { id: "p24/b15", src: `${R8_W}\nimpl W { fn a(self) -> T { return self.v } }\nfn f() -> i64 { val w: W<i64> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0516" },
  { id: "p24/c8b", src: `${R8_TR}\nimpl<T> Tr for T { fn t(self) -> i64 { return 1 } }\nfn f() -> i64 { return 0 }`, expect: "reject", code: "E0516" },
  { id: "p24/p1", src: `${R8_PR}\nimpl<X> Pr<i32, X> { fn x(self) -> usize { return sizeof<X>() } }\nfn g<U>(p: Pr<i32, U>) -> usize { return p.x() }\nfn f() -> usize { val p: Pr<i32, u8> = Pr { a: 1, b: 2 }; return g(p) }`, expect: "accept", ret: "1" },
  { id: "p24/p2", src: `${R8_PR}\nimpl<X> Pr<i32, X> { fn x(self) -> usize { return sizeof<X>() } }\nfn g<A, B>(p: Pr<A, B>) -> usize { return p.x() }\nfn f() -> usize { val p: Pr<u8, u8> = Pr { a: 1, b: 2 }; return g(p) }`, expect: "reject", code: "E0339" },

  // ---- P-24 §6.4 不相交 ---------------------------------------------------
  { id: "p24/a3a", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 1 } }\nimpl W<u8> { fn a(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a() }`, expect: "accept", ret: "1" },
  { id: "p24/a3b", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 1 } }\nimpl W<u8> { fn a(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return w.a() }`, expect: "accept", ret: "2" },
  { id: "p24/a3c", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 1 } }\nimpl W<u8> { fn a(self) -> bool { return true } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a() }`, expect: "accept", ret: "1" },
  { id: "p24/a4", src: `${R8_W}\nimpl<T> W<T> { fn a(self) -> i64 { return 1 } }\nimpl W<i32> { fn a(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0317" },
  { id: "p24/a4r", src: `${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 2 } }\nimpl<T> W<T> { fn a(self) -> i64 { return 1 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0317" },
  { id: "p24/c3", src: `${R8_TR}\nimpl Tr for Vec<i64> { fn t(self) -> i64 { return 1 } }\nimpl Tr for Vec<u8> { fn t(self) -> i64 { return 2 } }\nfn f() -> i64 { val v: Vec<u8> = Vec.new(); return v.t() }`, expect: "accept", ret: "2" },
  { id: "p24/c4", src: `${R8_TR}\n${R8_W}\nimpl Tr for W<i64> { fn t(self) -> i64 { return 1 } }\nimpl Tr for W<u8> { fn t(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return w.t() }`, expect: "accept", ret: "2" },
  { id: "p24/c7", src: `${R8_TR}\n${R8_W}\nimpl<T> Tr for W<T> { fn t(self) -> i64 { return 1 } }\nimpl Tr for W<i64> { fn t(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i64> = W { v: 1 }; return w.t() }`, expect: "reject", code: "E0317" },
  { id: "p24/c11", src: `trait Tr { type I  fn t(self) -> Self.I }\n${R8_W}\nimpl Tr for W<i64> { type I = i64  fn t(self) -> i64 { return 1 } }\nimpl Tr for W<u8> { type I = bool  fn t(self) -> bool { return true } }\nfn f() -> usize { val w: W<i64> = W { v: 1 }; val x: i64 = w.t(); return sizeof<i64>() }`, expect: "accept", ret: "8" },
  { id: "p24/c13", src: `${R8_W}\nimpl W<isize> { fn a(self) -> i64 { return 1 } }\nimpl W<i64> { fn a(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i64> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0317" },
  { id: "p24/c14", src: `${R8_TR}\nimpl Tr for isize { fn t(self) -> i64 { return 1 } }\nimpl Tr for i64 { fn t(self) -> i64 { return 2 } }\nfn f() -> i64 { val a: i64 = 1; return a.t() }`, expect: "reject", code: "E0317" },
  { id: "p24/c15", src: `type I = i32\n${R8_W}\nimpl W<i32> { fn a(self) -> i64 { return 1 } }\nimpl W<I> { fn a(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0317" },
  { id: "p24/e1", src: `${R8_W}\nimpl W<i32> { @operator("+") pub fn add(self, r: W<i32>) -> i64 { return 1 } }\nimpl W<u8> { @operator("+") pub fn add(self, r: W<u8>) -> i64 { return 2 } }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<u8> = W { v: 1 }; return a + b }`, expect: "accept", ret: "2" },
  { id: "p24/g3", src: `${R8_W}\nimpl<T: SignedInt> W<T> { fn a(self) -> i64 { return 1 } }\nimpl<T: UnsignedInt> W<T> { fn a(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a() }`, expect: "reject", code: "E0317" },

  // ---- P-24 §6.5 动态分派和约束 -------------------------------------------
  { id: "p24/c1", src: `${R8_TR}\nimpl Tr for Vec<i64> { fn t(self) -> i64 { return 1 } }\nfn f() -> i64 { val v: Vec<i64> = Vec.new(); return v.t() }`, expect: "accept", ret: "1" },
  { id: "p24/c2", src: `${R8_TR}\nimpl Tr for Vec<i64> { fn t(self) -> i64 { return 1 } }\nfn f() -> i64 { val v: Vec<u8> = Vec.new(); return v.t() }`, expect: "reject", code: "E0339" },
  { id: "p24/c5", src: `${R8_TR}\n${R8_W}\nimpl Tr for W<i64> { fn t(self) -> i64 { return 1 } }\nfn g<T: Tr>(x: T) -> i64 { return x.t() }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return g(w) }`, expect: "reject", code: "E0515" },
  { id: "p24/c6", src: `${R8_TR}\n${R8_W}\nimpl Tr for W<i64> { fn t(self) -> i64 { return 1 } }\nfn g(x: dyn Tr) -> i64 { return x.t() }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return g(w) }`, expect: "reject", code: "E0512" },
  { id: "p24/h2", src: `${R8_TR}\n${R8_W}\nimpl Tr for W<i64> { fn t(self) -> i64 { return 1 } }\nfn g(x: dyn Tr) -> i64 { return x.t() }\nfn f() -> i64 { val w: W<i64> = W { v: 1 }; return g(w) }`, expect: "accept", ret: "1" },
  { id: "p24/c10d", src: `${R8_TR}\nimpl Tr for i64 { fn t(self) -> i64 { return 1 } }\nfn f() -> i64 { val a: i64 = 1; return a.t() }`, expect: "accept", ret: "1" },
  { id: "p24/c10e", src: `${R8_TR}\nimpl Tr for i64 { fn t(self) -> i64 { return 1 } }\nfn g<T: Tr>(x: T) -> i64 { return x.t() }\nfn f() -> i64 { val a: u8 = 1; return g(a) }`, expect: "reject", code: "E0515" },
  { id: "p24/i3", src: `${R8_TR}\nimpl<T: NonView> Tr for Vec<T> { fn t(self) -> i64 { return 1 } }\nfn f() -> i64 { val v: Vec<u8> = Vec.new(); return v.t() }`, expect: "accept", ret: "1" },

  // ---- P-24 §6.6 析构、相等、契约、关联函数 --------------------------------
  { id: "p24/d1b", src: `${R8_W}\nimpl W<i64> { pub fn drop(own self) { assert(false) } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return 1 }`, expect: "reject", code: "E0517" },
  { id: "p24/d3b", src: `${R8_W}\nimpl W<i64> { pub fn drop(own self) { assert(false) } }\nfn g<T>(own w: W<T>) -> i64 { return 1 }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return g(own w) }`, expect: "reject", code: "E0517" },
  { id: "p24/d4b", src: `${R8_W}\nimpl W<i64> { pub fn drop(own self) { } }\nimpl W<u8> { pub fn drop(own self) { assert(false) } }\nfn f() -> i64 { val w: W<i64> = W { v: 1 }; return 1 }`, expect: "reject", code: "E0517" },
  { id: "p24/c12b", src: `${R8_W}\nimpl Eq for W<i64> { pub fn eq(self, other: Self) -> bool { return false } }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<u8> = W { v: 1 }; assert(a == b); return 1 }`, expect: "reject" },
  { id: "p24/c12c", src: `${R8_W}\nimpl Eq for W<i64> { pub fn eq(self, other: Self) -> bool { return false } }\nfn f() -> i64 { val a: W<i64> = W { v: 1 }; val b: W<i64> = W { v: 1 }; assert(!(a == b)); return 1 }`, expect: "accept", ret: "1" },
  { id: "p24/r1", src: `${R8_W}\nimpl W<i32> { fn a(self, n: i64) -> i64 requires n > 0 { return n } }\nimpl W<u8> { fn a(self, n: i64) -> i64 { return n } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a(-1) }`, expect: "accept", outcome: "fault" },
  { id: "p24/r2", src: `${R8_W}\nimpl W<i32> { fn a(self, n: i64) -> i64 requires n > 0 { return n } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a(-1) }`, expect: "accept", outcome: "fault" },
  { id: "p24/s1", src: `${R8_W}\nimpl W<i32> { fn mk() -> W<i32> { return W { v: 1 } } }\nfn f() -> i64 { val w: W<i32> = W.mk(); return 1 }`, expect: "accept", ret: "1" },
  { id: "p24/s2", src: `${R8_W}\nimpl W<i32> { fn mk() -> W<i32> { return W { v: 1 } } }\nfn f() -> i64 { val w: W<u8> = W.mk(); return 1 }`, expect: "reject", code: "E0345" },
  { id: "p24/s3", src: `${R8_W}\nimpl W<i32> { fn mk() -> i64 { return 1 } }\nimpl W<u8> { fn mk() -> i64 { return 2 } }\nfn f() -> i64 { return W.mk() }`, expect: "reject", code: "E0518" },
  { id: "p24/f1", src: `${R8_W}\nimpl W<i32> { const K: i64 = 1 }\nimpl W<u8> { const K: i64 = 2 }\nfn f() -> i64 { return W.K }`, expect: "reject", code: "E0518" },
  { id: "p24/f1b", src: `${R8_W}\nimpl W<i32> { const K: i64 = 1 }\nimpl W<u8> { const K: i64 = 2 }\nfn f() -> i64 { val k: i64 = W.K; return k }`, expect: "reject", code: "E0518" },

  // ---- P-24 §6.7 同名成员与空块盖章 ---------------------------------------
  { id: "p24/m1", src: `trait A { fn m(self) -> i64 }\ntrait B { fn m(self) -> i64 }\nstruct S { v: i32 }\nimpl A for S { fn m(self) -> i64 { return 1 } }\nimpl B for S { fn m(self) -> i64 { return 2 } }\nfn g<T: A>(x: T) -> i64 { return x.m() }\nfn f() -> i64 { val s: S = S { v: 1 }; return g(s) }`, expect: "reject", code: "E0317" },
  { id: "p24/m2", src: `trait A { fn m(self) -> i64 }\nstruct S { v: i32 }\nimpl S { fn m(self) -> i64 { return 1 } }\nimpl A for S { fn m(self) -> i64 { return 2 } }\nfn f() -> i64 { val s: S = S { v: 1 }; return s.m() }`, expect: "reject", code: "E0317" },
  { id: "p24/c16", src: `${R8_TR}\n${R8_W}\nimpl W<u8> { fn t(self) -> i64 { return 1 } }\nimpl Tr for W<i32> {}\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.t() }`, expect: "reject", code: "E0511" },
  { id: "p24/d1", src: `trait A { fn m(self) -> i64 { return 1 } }\ntrait B { fn m(self) -> i64 { return 2 } }\nstruct S { v: i32 }\nimpl A for S {}\nimpl B for S {}\nfn g<T: A>(x: T) -> i64 { return x.m() }\nfn f() -> i64 { val s: S = S { v: 1 }; return g(s) }`, expect: "reject", code: "E0317" },
  { id: "p24/d2", src: `trait A { fn m(self) -> i64 { return 1 } }\ntrait B { fn m(self) -> i64 }\nstruct S { v: i32 }\nimpl A for S {}\nimpl B for S { fn m(self) -> i64 { return 2 } }\nfn g<T: A>(x: T) -> i64 { return x.m() }\nfn f() -> i64 { val s: S = S { v: 1 }; return g(s) }`, expect: "reject", code: "E0317" },
  { id: "p24/d3a", src: `trait A { fn m(self) -> i64 { return 1 } }\nstruct S { v: i32 }\nimpl S { fn m(self) -> i64 { return 2 } }\nimpl A for S {}\nfn f() -> i64 { val s: S = S { v: 1 }; return s.m() }`, expect: "accept", ret: "2" },
  { id: "p24/d3b", src: `trait A { fn m(self) -> i64 { return 1 } }\nstruct S { v: i32 }\nimpl S { fn m(self) -> i64 { return 2 } }\nimpl A for S {}\nfn g<T: A>(x: T) -> i64 { return x.m() }\nfn f() -> i64 { val s: S = S { v: 1 }; return g(s) }`, expect: "accept", ret: "2" },
  { id: "p24/d3c", src: `trait A { fn m(self) -> i64 { return 1 } }\nstruct S { v: i32 }\nimpl A for S {}\nimpl S { fn m(self) -> i64 { return 2 } }\nfn f() -> i64 { val s: S = S { v: 1 }; return s.m() }`, expect: "accept", ret: "2" },
  { id: "p24/d3d", src: `trait A { fn m(self) -> i64 }\nstruct S { v: i32 }\nimpl S { fn m(self) -> i64 { return 2 } }\nimpl A for S {}\nfn g<T: A>(x: T) -> i64 { return x.m() }\nfn f() -> i64 { val s: S = S { v: 1 }; return g(s) }`, expect: "accept", ret: "2" },
  { id: "p24/d3e", src: `trait A { fn m(self) -> i64 { return 1 } }\nstruct S { v: i32 }\nimpl S { fn m(self) -> i64 { return 2 } }\nimpl A for S { fn m(self) -> i64 { return 3 } }\nfn f() -> i64 { val s: S = S { v: 1 }; return s.m() }`, expect: "reject", code: "E0317" },
  { id: "p24/d4", src: `${R8_TR}\n${R8_W}\nimpl W<u8> { fn t(self) -> i64 { return 1 } }\nimpl Tr for W<i32> { fn u(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.u() }`, expect: "reject", code: "E0511" },
  { id: "p24/d4t", src: `trait Tr { fn t(self) -> i64  fn u(self) -> i64 }\n${R8_W}\nimpl W<u8> { fn t(self) -> i64 { return 1 } }\nimpl Tr for W<i32> { fn u(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.u() }`, expect: "reject", code: "E0511" },
  { id: "p24/d5", src: `trait A { fn m(self) -> i64 { return 1 } }\n${R8_W}\nimpl A for W<i32> {}\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; return w.m() }`, expect: "reject", code: "E0339" },
  { id: "p24/d6", src: `trait A { fn q(self) -> i64  fn m(self) -> i64 { return self.q() } }\n${R8_W}\nimpl A for W<i32> { fn q(self) -> i64 { return 1 } }\nimpl A for W<u8> { fn q(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.m() }`, expect: "accept", ret: "1" },
  { id: "p24/d1b2", src: `trait A { fn m(self) -> i64 { return 1 } }\ntrait B { fn m(self) -> i64 { return 2 } }\nstruct S { v: i32 }\nimpl B for S {}\nimpl A for S {}\nfn g<T: A>(x: T) -> i64 { return x.m() }\nfn f() -> i64 { val s: S = S { v: 1 }; return g(s) }`, expect: "reject", code: "E0317" },

  // ---- P-24 §6.8 边界（R8 字典修复负责） ------------------------------------
  { id: "p24/e3", src: `${R8_W}\nimpl W<i32> { @operator("+") pub fn add(self, r: W<i32>) -> i64 { return 1 } }\nfn f() -> i64 { val a: W<i32> = W { v: 1 }; val b: W<i32> = W { v: 1 }; return a + b }`, expect: "accept", ret: "1" },
  { id: "p24/e2", src: `${R8_W}\nimpl W<i32> { @operator("+") pub fn add(self, r: W<i32>) -> i64 { return 1 } }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<u8> = W { v: 1 }; return a + b }`, expect: "reject", code: "E0339" },
  { id: "p24/g2", src: `${R8_W}\nimpl<T: Int> W<T> { fn a(self) -> i64 { return 1 } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return w.a() }`, expect: "accept", ret: "1" },
  { id: "p24/q1", src: `trait Cv<T> { fn c(self) -> i64 }\nstruct Pl { v: i32 }\nimpl<T> Cv<T> for Pl { fn c(self) -> i64 { return 1 } }\nfn f() -> i64 { val p: Pl = Pl { v: 1 }; return p.c() }`, expect: "reject", code: "E0516" },

  // ---- R8-B1 单元变体 × 调用方式（含方法用不用 T） ---------------------------
  { id: "r8/u_static", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn z(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val o: O<i32> = O.N; assert(o.z() == 4); return 0 }`, expect: "accept" },
  { id: "r8/u_bound", src: `enum O<T> { N, S(T) }\ntrait Sz { fn sz(self) -> usize }\nimpl<T> Sz for O<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn bs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val o: O<i32> = O.N; assert(bs(o) == 4); return 0 }`, expect: "accept" },
  { id: "r8/u_dyn", src: `enum O<T> { N, S(T) }\ntrait Sz { fn sz(self) -> usize }\nimpl<T> Sz for O<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn dd(a: dyn Sz) -> usize { return a.sz() }\nfn f() -> i64 { val o: O<i32> = O.N; assert(dd(o) == 4); return 0 }`, expect: "accept" },
  { id: "r8/u_k", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn k(self) -> i64 { return 7 } }\nfn f() -> i64 { val o: O<i32> = O.N; assert(o.k() == 7); return 0 }`, expect: "accept" },
  { id: "r8/u_ret", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn z(self) -> usize { return sizeof<T>() } }\nfn mkn() -> O<i32> { return O.N }\nfn f() -> i64 { val r: usize = mkn().z(); assert(r == 4); return 0 }`, expect: "accept" },
  { id: "r8/u_gen", src: `enum O<T> { N, S(T) }\ntrait Sz { fn sz(self) -> usize }\nimpl<T> Sz for O<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn bs<T: Sz>(a: T) -> usize { return a.sz() }\nfn mkn<T>() -> O<T> { return O.N }\nfn f() -> i64 { val o: O<i32> = mkn<i32>(); val r: usize = bs(o); assert(r == 4); return 0 }`, expect: "accept" },
  { id: "r8/u_match", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn k(self) -> i64 { return 7 } fn g<U>(self) -> usize { return sizeof<T>() + sizeof<U>() } }\nfn f() -> i64 { val o: O<i32> = O.N; match o { O.N -> { assert(o.k() == 7); assert(o.g<u8>() == 5) } _ -> { } } return 0 }`, expect: "accept" },
  { id: "r8/u_copy", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn k(self) -> i64 { return 7 } }\nfn f() -> i64 { var o: O<i32> = O.S(1); assert(o.k() == 7); o = O.N; assert(o.k() == 7); return 0 }`, expect: "accept" },
  { id: "r8/u_sibling", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn k(self) -> i64 { return 7 } fn g<U>(self) -> usize { return sizeof<T>() + sizeof<U>() } }\nfn f() -> i64 { val o: O<i32> = O.S(1); assert(o.k() == 7); assert(o.g<u8>() == 5); return 0 }`, expect: "accept" },
  { id: "r8/u_field", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn k(self) -> i64 { return 7 } }\nstruct H { o: O<i64> }\nfn f() -> i64 { val h = H { o: O.N }; assert(h.o.k() == 7); return 0 }`, expect: "accept" },
  { id: "r8/u_isnon", src: `enum Op<T> { Non, Som(T) }\nimpl<T> Op<T> { fn is_non(self) -> bool { return match self { Op.Non -> { true } _ -> { false } } } fn k(self) -> i64 { return 7 } }\nfn f() -> i64 { val o: Op<i32> = Op.Non; assert(o.is_non()); assert(o.k() == 7); return 0 }`, expect: "accept" },
  { id: "r8/u_arr", src: `enum Opt<T> { Non, Som(T) }\nimpl<T> Opt<T> { fn is_some(self) -> bool { return match self { Opt.Som(x) -> { true } _ -> { false } } } fn map_len(self) -> i64 { if self.is_some() { return 1 } return 0 } }\nfn f() -> i64 { val a: [2]Opt<i32> = [Opt.Non, Opt.Som(1)]; assert(a[0].map_len() == 0); return 0 }`, expect: "accept" },
  { id: "r8/r_ann", src: `enum O<T> { N, S(T), R { a: T } }\nimpl<T> O<T> { fn z(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val o: O<i32> = O.R { a: 1 }; assert(o.z() == 4); return 0 }`, expect: "accept" },
  { id: "r8/em_struct", src: `struct Em<T> { }\nimpl<T> Em<T> { fn k(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val e: Em<u8> = Em { }; assert(e.k() == 1); return 0 }`, expect: "accept" },
  { id: "r8/em_default", src: `struct Ed<T> { x: i64 = 1 }\nimpl<T> Ed<T> { fn k(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val e: Ed<u8> = Ed { }; assert(e.k() == 1); return 0 }`, expect: "accept" },

  // ---- R8-B2 impl 层类型集约束 × 方法/关联函数/trait impl ---------------------
  { id: "r8/i_int", src: `${R8_W}\nimpl<T: Int> W<T> { fn b(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<i64> = W<i64> { v: 1 }; assert(w.b() == 2); return 0 }`, expect: "accept" },
  { id: "r8/i_int_sz", src: `${R8_W}\nimpl<T: Int> W<T> { fn b(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val w: W<u8> = W<u8> { v: 1 }; assert(w.b() == 1); return 0 }`, expect: "accept" },
  { id: "r8/i_int_gen", src: `${R8_W}\nimpl<T: Int> W<T> { fn b<U>(self) -> usize { return sizeof<T>() + sizeof<U>() } }\nfn f() -> i64 { val w: W<u8> = W<u8> { v: 1 }; assert(w.b<i32>() == 5); return 0 }`, expect: "accept" },
  { id: "r8/i_set", src: `${R8_W}\nimpl<T: i32 | u8> W<T> { fn b(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<u8> = W<u8> { v: 1 }; assert(w.b() == 2); return 0 }`, expect: "accept" },
  { id: "r8/i_trait", src: `${R8_W}\ntrait Tk { fn t(self) -> i64 }\nimpl<T: Int> Tk for W<T> { fn t(self) -> i64 { return 2 } }\nfn g<U: Tk>(a: U) -> i64 { return a.t() }\nfn f() -> i64 { val w: W<u8> = W<u8> { v: 1 }; assert(g(w) == 2); return 0 }`, expect: "accept" },
  { id: "r8/i_ord", src: `${R8_W}\nimpl<T: Ord> W<T> { fn b(self) -> i64 { return 2 } }\nfn f() -> i64 { val w: W<u8> = W<u8> { v: 1 }; assert(w.b() == 2); return 0 }`, expect: "accept" },
  { id: "r8/i_assoc", src: `${R8_W}\nimpl<T: Int> W<T> { fn mk(a: T) -> W<T> { return W { v: a } } fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val n: u8 = 1; val w: W<u8> = W.mk(n); assert(w.sz() == 1); return 0 }`, expect: "accept", ret: "0" },
  { id: "r8/i_arith", src: `${R8_W}\nimpl<T: Int> W<T> { fn inc(self) -> T { return self.v + 1 } }\nfn f() -> i64 { val w: W<u8> = W<u8> { v: 1 }; val r: u8 = w.inc(); assert(r == 2); return 0 }`, expect: "accept" },
  { id: "r8/i_assoc2", src: `struct Z<T> { n: usize }\nimpl<T: Int> Z<T> { fn mk() -> Z<T> { return Z { n: sizeof<T>() } } }\nfn f() -> i64 { val z: Z<i64> = Z.mk(); assert(z.n == 8); val y: Z<u8> = Z.mk(); assert(y.n == 1); return 0 }`, expect: "accept", ret: "0" },
  { id: "r8/i_assoc3", src: `struct Z<T> { n: usize }\nimpl<T: Int> Z<T> { fn mk() -> Z<T> { return Z { n: sizeof<T>() } } }\nfn f() -> i64 { val n: usize = Z.mk().n; return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/i_assoc4", src: `struct Z<T> { n: usize }\nimpl<T: Int> Z<T> { fn mk() -> Z<T> { return Z { n: sizeof<T>() } } }\nfn f() -> i64 { val z: Z<f64> = Z.mk(); return 0 }`, expect: "reject", code: "E0515" },

  // ---- R8-B3 泛型 impl 上的算符 ---------------------------------------------
  { id: "r8/op_add", src: `struct V<T> { v: i64, t: T }\nimpl<T> V<T> { @operator("+") fn add(self, o: V<T>) -> i64 { return self.v + o.v } }\nfn f() -> i64 { val a: V<u8> = V { v: 1, t: 1 }; val b: V<u8> = V { v: 2, t: 1 }; val r: i64 = a + b; assert(r == 3); return 0 }`, expect: "accept" },
  { id: "r8/op_eq", src: `struct V<T> { v: i64, t: T }\nimpl<T> V<T> { @operator("==") fn eq(self, o: V<T>) -> bool { return self.v == o.v } }\nfn f() -> i64 { val a: V<u8> = V { v: 1, t: 1 }; val b: V<u8> = V { v: 1, t: 2 }; assert(a == b); return 0 }`, expect: "accept" },
  { id: "r8/op_idx", src: `struct V<T> { v: T }\nimpl<T> V<T> { @operator("[]") fn at(self, i: i64) -> i64 { return i } }\nfn f() -> i64 { val a: V<u8> = V { v: 1 }; val r: i64 = a[3]; assert(r == 3); return 0 }`, expect: "accept" },
  { id: "r8/op_sz", src: `struct V<T> { v: T }\nimpl<T> V<T> { @operator("+") fn add(self, o: V<T>) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val a: V<u8> = V { v: 1 }; val b: V<u8> = V { v: 2 }; val r: usize = a + b; assert(r == 1); return 0 }`, expect: "accept" },
  { id: "r8/op_add_i", src: `struct V<T> { v: i64, t: T }\nimpl<T: Int> V<T> { @operator("+") fn add(self, o: V<T>) -> i64 { return self.v + o.v } }\nfn f() -> i64 { val a: V<u8> = V { v: 1, t: 1 }; val b: V<u8> = V { v: 2, t: 1 }; val r: i64 = a + b; assert(r == 3); return 0 }`, expect: "accept" },

  // ---- R8-B6 T.f()：bound 关联函数（T 为泛型实例/方法带泛型/二级转发） --------
  { id: "r8/tf_pl", src: `trait Mk { fn mk() -> usize }\nstruct Pl { x: i64 }\nimpl Mk for Pl { fn mk() -> usize { return 99 } }\nfn g<T: Mk>() -> usize { return T.mk() }\nfn f() -> i64 { assert(g<Pl>() == 99); return 0 }`, expect: "accept" },
  { id: "r8/tf_w", src: `trait Mk { fn mk() -> usize }\n${R8_W}\nimpl<T> Mk for W<T> { fn mk() -> usize { return sizeof<T>() } }\nfn g<T: Mk>() -> usize { return T.mk() }\nfn f() -> i64 { assert(g<W<u8>>() == 1); return 0 }`, expect: "accept" },
  { id: "r8/tf_wi", src: `trait Mk { fn mk() -> usize }\n${R8_W}\nimpl<T> Mk for W<T> { fn mk() -> usize { return sizeof<T>() } }\nfn g<T: Mk>() -> usize { return T.mk() }\nfn f() -> i64 { assert(g<W<i32>>() == 4); return 0 }`, expect: "accept" },
  { id: "r8/tf_gen", src: `trait Mk { fn mk() -> usize; fn mg<U>() -> usize }\n${R8_W}\nimpl<T> Mk for W<T> { fn mk() -> usize { return sizeof<T>() } fn mg<U>() -> usize { return sizeof<T>() + sizeof<U>() } }\nfn gg<T: Mk>() -> usize { return T.mg<i32>() }\nfn f() -> i64 { assert(gg<W<u8>>() == 5); return 0 }`, expect: "accept" },
  { id: "r8/tf_fwd", src: `trait Mk { fn mk() -> usize }\n${R8_W}\nimpl<T> Mk for W<T> { fn mk() -> usize { return sizeof<T>() } }\nfn g<T: Mk>() -> usize { return T.mk() }\nfn fg<T: Mk>() -> usize { return g<T>() }\nfn f() -> i64 { assert(fg<W<u8>>() == 1); return 0 }`, expect: "accept" },
  { id: "r8/tf_va", src: `trait Mk { fn mk() -> usize }\n${R8_W}\nimpl<T> Mk for W<T> { fn mk() -> usize { return sizeof<T>() } }\nfn va<T: Mk>(a: T) -> usize { return T.mk() }\nfn f() -> i64 { assert(va(W<u8> { v: 1 }) == 1); return 0 }`, expect: "accept" },
  { id: "r8/tf_static", src: `trait Mk { fn mk() -> usize }\n${R8_W}\nimpl<T> Mk for W<T> { fn mk() -> usize { return sizeof<T>() } }\nfn g<T: Mk>() -> usize { return T.mk() }\nfn f() -> i64 { assert(g<W<u8>>() == 1); assert(g<W<i64>>() == 8); return 0 }`, expect: "accept", ret: "0" },
  { id: "r8/tf_amb", src: `trait Mk { fn mk() -> usize }\n${R8_W}\nimpl<T> Mk for W<T> { fn mk() -> usize { return sizeof<T>() } }\nfn f() -> i64 { assert(W.mk() == 0); return 0 }`, expect: "reject", code: "E0345" },

  // ---- R8-M1 元组/函数类型实参与内建容器 ------------------------------------
  { id: "r8/u_vec_tup", src: `fn f() -> i64 { var v: Vec<(i32, i64)> = Vec.new(); v.push(own (1, 2)); assert(v.len() == 1); return 0 }`, expect: "accept" },
  { id: "r8/u_vec_fn", src: `fn idd(a: i64) -> i64 { return a }\nfn f() -> i64 { var v: Vec<fn(i64) -> i64> = Vec.new(); v.push(own idd); assert(v.len() == 1); return 0 }`, expect: "reject", code: "E0203" },
  { id: "r8/u_wrap_tup", src: `${R8_W}\nfn f() -> i64 { val w: W<(i32, i64)> = W { v: (1, 2) }; return 0 }`, expect: "accept" },
  { id: "r8/u_wrap_fn", src: `fn idd(a: i64) -> i64 { return a }\n${R8_W}\nfn f() -> i64 { val w: W<fn(i64) -> i64> = W { v: idd }; return 0 }`, expect: "accept" },
  { id: "r8/u_gen_tup", src: `fn tk<T>(a: T) -> i64 { return 1 }\nfn f() -> i64 { val x: (i32, i64) = (1, 2); assert(tk(x) == 1); return 0 }`, expect: "accept" },
  { id: "r8/u_gen_fn", src: `fn idd(a: i64) -> i64 { return a }\nfn tk<T>(a: T) -> i64 { return 1 }\nfn f() -> i64 { val x: fn(i64) -> i64 = idd; assert(tk(x) == 1); return 0 }`, expect: "accept" },
  { id: "r8/u_vec_str", src: `fn f() -> i64 { var v: Vec<str> = Vec.new(); return 0 }`, expect: "reject", code: "E0203" },
  { id: "r8/u_vec_slice", src: `fn f() -> i64 { var v: Vec<[]u8> = Vec.new(); return 0 }`, expect: "reject", code: "E0203" },
  { id: "r8/u_vec_opt", src: `fn f() -> i64 { var v: Vec<i32?> = Vec.new(); v.push(own null); assert(v.len() == 1); return 0 }`, expect: "accept" },
  { id: "r8/u_vec_vec", src: `fn f() -> i64 { var v: Vec<Vec<i32>> = Vec.new(); assert(v.len() == 0); return 0 }`, expect: "accept" },
  { id: "r8/u_vec_heap", src: `fn f() -> i64 { var v: Vec<heap i32> = Vec.new(); assert(v.len() == 0); return 0 }`, expect: "accept" },
  { id: "r8/u_vec_dyn", src: `trait Tk { fn t(self) -> i64 }\nfn f() -> i64 { var v: Vec<heap dyn Tk> = Vec.new(); assert(v.len() == 0); return 0 }`, expect: "accept" },
  { id: "r8/u_vec_cap", src: `fn f() -> i64 { var v: Vec<i32> = Vec.with_capacity(2); assert(v.len() == 0); return 0 }`, expect: "accept" },

  // ---- R8-M2 fn 字段调用（无标注/var/字段/括号/heap/返回值） -------------------
  { id: "r8/m2_noann", src: `fn idd(a: i64) -> i64 { return a }\nstruct Wf { h: fn(i64) -> i64 }\nfn f() -> i64 { val n: i64 = 1; val w = Wf { h: idd }; assert(w.h(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/m2_ann", src: `fn idd(a: i64) -> i64 { return a }\nstruct Wf { h: fn(i64) -> i64 }\nfn f() -> i64 { val n: i64 = 1; val w: Wf = Wf { h: idd }; assert(w.h(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/m2_var", src: `fn idd(a: i64) -> i64 { return a }\nstruct Wf { h: fn(i64) -> i64 }\nfn f() -> i64 { val n: i64 = 1; var w = Wf { h: idd }; assert(w.h(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/m2_gen", src: `fn idd(a: i64) -> i64 { return a }\nstruct Wg<T> { h: fn(T) -> T, v: T }\nfn f() -> i64 { val n: i64 = 1; val w = Wg { h: idd, v: 2 }; assert(w.h(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/m2_mk", src: `fn idd(a: i64) -> i64 { return a }\nstruct Wf { h: fn(i64) -> i64 }\nfn mk() -> Wf { return Wf { h: idd } }\nfn f() -> i64 { val n: i64 = 1; assert(mk().h(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/m2_fld", src: `fn idd(a: i64) -> i64 { return a }\nstruct Wf { h: fn(i64) -> i64 }\nstruct Q { w: Wf }\nfn f() -> i64 { val n: i64 = 1; val q = Q { w: Wf { h: idd } }; assert(q.w.h(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/m2_heap", src: `fn idd(a: i64) -> i64 { return a }\nstruct Wf { h: fn(i64) -> i64 }\nfn f() -> i64 { val n: i64 = 1; val w = new heap Wf { h: idd }; assert(w.h(n) == 1); return 0 }`, expect: "reject", code: "E0203" },
  { id: "r8/m2_grp", src: `fn idd(a: i64) -> i64 { return a }\nstruct Wf { h: fn(i64) -> i64 }\nfn f() -> i64 { val n: i64 = 1; assert((Wf { h: idd }).h(n) == 1); return 0 }`, expect: "accept" },

  // ---- R8-M3 内建宿主分派与 driver 造值 --------------------------------------
  { id: "r8/v_slot", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for SlotBuf<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val x: SlotBuf<u8> = SlotBuf.new(2); assert(x.sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_nongen", src: `trait Sz { fn sz(self) -> usize }\nimpl Sz for Vec<i32> { fn sz(self) -> usize { return 4 } }\nfn f() -> i64 { val x: Vec<i32> = Vec.new(); assert(x.sz() == 4); return 0 }`, expect: "accept" },
  { id: "r8/v_str", src: `trait Sz { fn sz(self) -> usize }\nimpl Sz for String { fn sz(self) -> usize { return 2 } }\nfn f() -> i64 { val x: String = "a"; assert(x.sz() == 2); return 0 }`, expect: "accept" },
  { id: "r8/v_i32", src: `trait Sz { fn sz(self) -> usize }\nimpl Sz for i32 { fn sz(self) -> usize { return 4 } }\nimpl Sz for u8 { fn sz(self) -> usize { return 1 } }\nfn bs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val x: u8 = 1; assert(x.sz() == 1); assert(bs(x) == 1); val y: i32 = 1; assert(bs(y) == 4); return 0 }`, expect: "accept" },
  { id: "r8/v_nested", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { var x: Vec<Vec<u8>> = Vec.new(); x.push(own Vec.new()); assert(x[0].sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_outer", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { var x: Vec<Vec<u8>> = Vec.new(); assert(x.sz() == 24); return 0 }`, expect: "accept" },
  { id: "r8/v_fld", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nstruct H { d: Vec<u8> }\nfn f() -> i64 { val x = H { d: Vec.new() }; assert(x.d.sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_arg", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn tk(own a: Vec<u8>) -> usize { return a.sz() }\nfn f() -> i64 { assert(tk(own Vec.new()) == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_ret", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn rv() -> Vec<u8> { return Vec.new() }\nfn f() -> i64 { assert(rv().sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_push", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { var y: Vec<u8> = Vec.new(); y.push(9); assert(y.sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_heapv", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val y: Vec<u8> = Vec.new(); val x: heap Vec<u8> = new heap own y; assert(x.sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_bound", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn bs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val x: Vec<u8> = Vec.new(); assert(bs(x) == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_noann", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val m: u8 = 1; var x: Vec<u8> = Vec.new(); x.push(own m); assert(x.sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/v_exp", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val x = Vec.new<u8>(); assert(x.sz() == 1); return 0 }`, expect: "reject" },

  // ---- driver 造的 Vec / 枚举 / 结构体（sampleValue 携带 dicts） ---------------
  { id: "r8/dr_enum", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn k(self) -> i64 { return 7 } }\nfn f(o: O<i32>) -> i64 { return o.k() }`, expect: "accept" },
  { id: "r8/dr_vec", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f(v: Vec<u8>) -> i64 { assert(v.sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/dr_struct", src: `${R8_W}\nimpl<T> W<T> { fn k(self) -> i64 { return 7 } }\nfn f(w: W<i32>) -> i64 { return w.k() }`, expect: "accept" },
  { id: "r8/dr_struct_sz", src: `${R8_W}\nimpl<T> W<T> { fn k(self) -> usize { return sizeof<T>() } }\nfn f(w: W<u8>) -> i64 { assert(w.k() == 1); return 0 }`, expect: "accept" },

  // ---- m3 占位名不得漏到运行期 ------------------------------------------------
  { id: "r8/n_free", src: `fn nn<T>() -> usize { return sizeof<T>() }\nfn f() -> i64 { val r: usize = nn(); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/n_free_arg", src: `fn nr<T>(a: i64) -> usize { return sizeof<T>() }\nfn f() -> i64 { val r: usize = nr(1); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/n_meth", src: `struct P { x: i64 }\nimpl P { fn mm<T>(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val p = P { x: 1 }; val r: usize = p.mm(); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/n_assoc", src: `struct P { x: i64 }\nimpl P { fn am<T>() -> usize { return sizeof<T>() } }\nfn f() -> i64 { val r: usize = P.am(); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/n_implassoc", src: `${R8_W}\nimpl<T> W<T> { fn az() -> usize { return sizeof<T>() } }\nfn f() -> i64 { val r: usize = W.az(); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/n_outer", src: `fn nn<T>() -> usize { return sizeof<T>() }\nfn o<T>(a: T) -> usize { return nn() }\nfn f() -> i64 { val n: u8 = 1; val r: usize = o(n); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/n_ts", src: `fn gen<T: i32 | u8>() -> usize { return sizeof<T>() }\nfn f() -> i64 { val r: usize = gen(); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/n_vecnew", src: `fn nv<T>(a: Vec<T>) -> usize { return sizeof<T>() }\nfn f() -> i64 { val r: usize = nv(Vec.new()); return 0 }`, expect: "reject" },
  { id: "r8/n_stmt", src: `fn nn<T>() -> usize { return sizeof<T>() }\nfn f() -> i64 { nn(); return 0 }`, expect: "reject", code: "E0345" },

  // ---- m2：常量/类型种类混用 ---------------------------------------------------
  { id: "r8/k_sz_n", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn cf<const N: isize>() -> usize { return sz<N>() }\nfn f() -> i64 { val r: usize = cf<3>(); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/k_sz_w", src: `fn sz<T>() -> usize { return sizeof<T>() }\n${R8_W}\nfn cf<const N: isize>() -> usize { return sz<W<i32>>() }\nfn f() -> i64 { val r: usize = cf<3>(); assert(r == 4); return 0 }`, expect: "accept" },
  { id: "r8/k_cn_n", src: `fn cn<const N: isize>() -> isize { return N }\nfn cf<const N: isize>() -> isize { return cn<N>() }\nfn f() -> i64 { assert(cf<7>() == 7); return 0 }`, expect: "accept" },
  { id: "r8/k_cn_t", src: `fn cn<const N: isize>() -> isize { return N }\nfn cf<T>() -> isize { return cn<T>() }\nfn f() -> i64 { return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/k_cn_loc", src: `fn cn<const N: isize>() -> isize { return N }\nfn f() -> i64 { val N: isize = 3; val r: isize = cn<N>(); return 0 }`, expect: "reject", code: "E0345" },
  { id: "r8/k_arrt", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn cf<const N: isize, T>(a: [N]T) -> usize { return sz<[N]T>() }\nfn f() -> i64 { val b: [3]i32 = [1, 2, 3]; assert(cf(b) == 12); return 0 }`, expect: "accept" },
  { id: "r8/k_arrn", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn cf<const N: isize>() -> usize { return sz<[N]u8>() }\nfn f() -> i64 { assert(cf<3>() == 3); return 0 }`, expect: "accept" },

  // ---- R8-M4 / m5 静态查询真值 ----------------------------------------------
  { id: "r8/m4_1000", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn f() -> i64 { val r: usize = sz<[1_000]u8>(); assert(r == 1000); return 0 }`, expect: "accept" },
  { id: "r8/m4_hex", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn f() -> i64 { val r: usize = sz<[0x10]u8>(); assert(r == 16); return 0 }`, expect: "accept" },
  { id: "r8/m5_nest", src: `${R8_W}\nfn f() -> usize { return sizeof<W<W<u8>>>() }`, expect: "accept", ret: "1" },
  { id: "r8/m5_alias", src: `${R8_W}\ntype AG<T> = W<T>\nfn f() -> usize { return sizeof<AG<u8>>() }`, expect: "accept", ret: "1" },
  { id: "r8/m5_al_arr", src: `${R8_W}\nfn f() -> usize { return alignof<[2]W<u8>>() }`, expect: "accept", ret: "1" },

  // ---- 字段默认值（R8-M6 + F 族，声明处检查 E0345/E0313） ---------------------
  { id: "fd/f1", src: `struct Fd { a: usize = "x" }\nfn f() -> usize { val d: Fd = Fd { }; return d.a }`, expect: "reject", code: "E0345" },
  { id: "fd/f2", src: `struct Fd { a: usize = 3 }\nfn f() -> usize { val d: Fd = Fd { }; return d.a }`, expect: "accept", ret: "3" },
  { id: "fd/f3", src: `struct Fd { a: i32 = true }\nfn f() -> i32 { return 1 }`, expect: "reject", code: "E0345" },
  { id: "fd/f4", src: `const K: i64 = 300\nstruct Fd { a: i8 = K }\nfn f() -> i32 { return 1 }`, expect: "reject", code: "E0345" },
  { id: "fd/f5", src: `struct Fd { a: u8 = 300 }\nfn f() -> i32 { return 1 }`, expect: "reject", code: "E0313" },
  { id: "fd/f6", src: `fn sz<T>() -> usize { return sizeof<T>() }\nstruct Fd { a: usize = sz<u8>() }\nfn f() -> usize { val d: Fd = Fd { }; return d.a }`, expect: "accept", ret: "1" },
  { id: "fd/f7", src: `fn sz<T>() -> usize { return sizeof<T>() }\nstruct Fd { a: bool = sz<u8>() }\nfn f() -> i32 { return 1 }`, expect: "reject", code: "E0345" },
  { id: "fd/f8", src: `struct G<T> { a: T = 1 }\nfn f() -> i32 { return 1 }`, expect: "reject" },
  { id: "fd/f11", src: `struct Fd { a: usize = 3 }\nfn f() -> usize { val d: Fd = Fd { a: 5 }; return d.a }`, expect: "accept", ret: "5" },
  { id: "fd/f12", src: `struct Fd { a: usize = "x" }\nfn f() -> usize { val d: Fd = Fd { a: 5 }; return d.a }`, expect: "reject", code: "E0345" },
  { id: "fd/nongen", src: `fn sz<T>() -> usize { return sizeof<T>() }\nstruct Fd { a: usize = sz<i32>() }\nfn f() -> i64 { val a = Fd { }; assert(a.a == 4); return 0 }`, expect: "accept" },
  { id: "fd/nongen2", src: `fn id(a: usize) -> usize { return a }\nstruct Fd { a: usize = id(4) }\nfn f() -> i64 { val a = Fd { }; assert(a.a == 4); return 0 }`, expect: "accept" },
  { id: "fd/n9", src: `struct Fd { a: i32 = nope }\nfn f() -> i32 { return 1 }`, expect: "reject", code: "E0347" },

  // ---- R8-M5 优先级写入与管道注解（变异探针） ----------------------------------
  { id: "r8/p_nest", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { val x: u8 = id(id(1)); return 0 }`, expect: "accept" },
  { id: "r8/p_arg", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn tk8(a: u8) -> u8 { return a }\nfn f() -> i64 { val x: u8 = tk8(id(1)); return 0 }`, expect: "accept" },
  { id: "r8/p_pipe", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { val a: u8 = 1; val x: u8 = a |> id(); return 0 }`, expect: "accept" },
  { id: "r8/p_pipe2", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn tk8(a: u8) -> u8 { return a }\nfn f() -> i64 { val a: u8 = 1; val x: u8 = a |> id() |> tk8(); return 0 }`, expect: "accept" },
  { id: "r8/p_var", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { var x: u8 = id(1); return 0 }`, expect: "accept" },
  { id: "r8/p_asg", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { var x: u8 = 0; x = id(1); return 0 }`, expect: "accept" },
  { id: "r8/p_add", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { val a: u8 = 1; val x: u8 = a + id<u8>(1); return 0 }`, expect: "accept" },
  { id: "r8/p_addr", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { val a: u8 = 1; val x: u8 = id<u8>(1) + a; return 0 }`, expect: "accept" },
  { id: "r8/p_if", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { val c: bool = true; val x: u8 = if c { id(1) } else { id(2) }; return 0 }`, expect: "accept" },
  { id: "r8/p_match", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { val k: i64 = 0; val x: u8 = match k { 0 -> { id(1) } _ -> { id(2) } }; return 0 }`, expect: "accept" },
  { id: "r8/p_ret", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn ru() -> u8 { return id(1) }\nfn f() -> i64 { val x: u8 = ru(); return 0 }`, expect: "accept" },
  { id: "r8/p_vecp", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn f() -> i64 { var v: Vec<u8> = Vec.new(); v.push(own id(1)); return 0 }`, expect: "accept" },
  { id: "r8/p_nul", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 1); return a }\nfn mk<T>() -> T? { assert(sizeof<T>() == 1); return null }\nfn f() -> i64 { val x: u8? = mk(); return 0 }`, expect: "accept" },
  { id: "r8/p_widen", src: `fn id<T>(a: T) -> T { assert(sizeof<T>() == 4); return a }\nfn f() -> i64 { val x: i32 = id<i32>(1); return 0 }`, expect: "accept" },
  { id: "r8/p_const", src: `fn gn<const N: isize>(a: [N]u8) -> i64 { return N.as<i64>() }\nfn f() -> i64 { var a4: [4]u8 = [4]u8 { fill: 0 }; gn(a4); return 0 }`, expect: "accept" },

  // ---- jenny run 路径（AST 无注解，fresh） -------------------------------------
  { id: "r8/fresh_meth", src: `${R8_W}\nimpl<T> W<T> { fn wz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; assert(w.wz() == 1); return 0 }`, expect: "accept", fresh: true },
  { id: "r8/fresh_unit", src: `enum O<T> { N, S(T) }\nimpl<T> O<T> { fn k(self) -> i64 { return 7 } }\nfn f() -> i64 { val o: O<i32> = O.N; assert(o.k() == 7); return 0 }`, expect: "accept", fresh: true },
  { id: "r8/fresh_vec", src: `trait Sz { fn sz(self) -> usize }\nimpl<T: NonView> Sz for Vec<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val v: Vec<u8> = Vec.new(); assert(v.sz() == 1); return 0 }`, expect: "accept", fresh: true },
  { id: "r8/fresh_fd", src: `fn sz<T>() -> usize { return sizeof<T>() }\nstruct Fd { a: usize = sz<i32>() }\nfn f() -> i64 { val a = Fd { }; assert(a.a == 4); return 0 }`, expect: "accept", fresh: true },
  { id: "r8/fresh_spec", src: `${R8_PR}\nimpl<X> Pr<i32, X> { fn x(self) -> usize { return sizeof<X>() } }\nfn f() -> i64 { val p: Pr<i32, u8> = Pr { a: 1, b: 2 }; assert(p.x() == 1); return 0 }`, expect: "accept", fresh: true },

  // ---- 历史探针收编（two_impl / t_single） ------------------------------------
  { id: "r8/two_impl", src: `${R8_W}\nimpl<T: Int> W<T> { fn b(self) -> i64 { return 2 } }\nimpl<T: Int> W<T> { fn c(self) -> i64 { return self.b() + 1 } }\nfn f() -> i64 { val w: W<i64> = W<i64> { v: 1 }; assert(w.b() == 2); assert(w.c() == 3); return 0 }`, expect: "accept" },
  { id: "r8/t_single", src: `fn tk<T>(a: T) -> i64 { return 1 }\nfn f() -> i64 { val x: (isize, i64) = (1, 2); assert(tk(x) == 1); return 0 }`, expect: "accept" },

  // ---- 期望类型驱动构造 × 分派（payload 变体走 bound/dyn） ----------------------
  { id: "r8/s_bound", src: `enum O<T> { N, S(T) }\ntrait Sz { fn sz(self) -> usize }\nimpl<T> Sz for O<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn bs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val o: O<i32> = O.S(1); assert(bs(o) == 4); return 0 }`, expect: "accept" },
  { id: "r8/s_dyn", src: `enum O<T> { N, S(T) }\ntrait Sz { fn sz(self) -> usize }\nimpl<T> Sz for O<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn dd(a: dyn Sz) -> usize { return a.sz() }\nfn f() -> i64 { val o: O<i32> = O.S(1); assert(dd(o) == 4); return 0 }`, expect: "accept" },
  { id: "r8/r_bound", src: `enum O<T> { N, S(T), R { a: T } }\ntrait Sz { fn sz(self) -> usize }\nimpl<T> Sz for O<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn bs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val o: O<i32> = O.R { a: 1 }; assert(bs(o) == 4); return 0 }`, expect: "accept" },
  { id: "r8/r_dyn", src: `enum O<T> { N, S(T), R { a: T } }\ntrait Sz { fn sz(self) -> usize }\nimpl<T> Sz for O<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn dd(a: dyn Sz) -> usize { return a.sz() }\nfn f() -> i64 { val o: O<i32> = O.R { a: 1 }; assert(dd(o) == 4); return 0 }`, expect: "accept" },
  { id: "r8/et_decl", src: `${R8_W}\nfn mkw() -> W<u8> { return W { v: 1 } }\nimpl<T> W<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val w: W<u8> = mkw(); assert(w.sz() == 1); return 0 }`, expect: "accept" },
  { id: "r8/et_genfn", src: `${R8_W}\nfn mkw<T>(own v: T) -> W<T> { return W { v: own v } }\nimpl<T> W<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val w: W<u8> = mkw<u8>(own 1); assert(w.sz() == 1); return 0 }`, expect: "accept" },

  // ---- 组合转发（二级/三级泛型转发字典链） --------------------------------------
  { id: "r8/e_fwd2", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn l1<T>(a: T) -> usize { return sz<T>() }\nfn l2<T>(a: T) -> usize { return l1<T>(a) }\nfn f() -> i64 { val n: u8 = 1; assert(l2(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/e_fwd3", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn l1<T>(a: T) -> usize { return sz<T>() }\nfn l2<T>(a: T) -> usize { return l1<T>(a) }\nfn l3<T>(a: T) -> usize { return l2<T>(a) }\nfn f() -> i64 { val n: u8 = 1; assert(l3(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/e_wrap", src: `${R8_W}\nfn sz<T>(a: W<T>) -> usize { return sizeof<T>() }\nfn pass<T>(a: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; assert(sz(w) == 1); assert(pass(w) == 1); return 0 }`, expect: "accept" },
  { id: "r8/e_mixed", src: `fn id<T>(a: T) -> T { return a }\nfn sz<T>(a: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val n: u8 = 1; assert(sz(id(id(n))) == 1); return 0 }`, expect: "accept" },
  { id: "r8/e_body_sz", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn outer<T>(a: T) -> usize { return sz<T>() + sz<u8>() }\nfn f() -> i64 { val n: i32 = 1; assert(outer(n) == 5); return 0 }`, expect: "accept" },

  // ---- impl 内 self 分派（方法调方法，含特化） ----------------------------------
  { id: "r8/self_meth", src: `${R8_W}\nimpl<T> W<T> { fn a(self) -> usize { return sizeof<T>() } fn b(self) -> usize { return self.a() + 1 } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; assert(w.b() == 2); return 0 }`, expect: "accept" },
  { id: "r8/self_spec", src: `${R8_PR}\nimpl<X> Pr<i32, X> { fn x(self) -> usize { return sizeof<X>() } fn y(self) -> usize { return self.x() + 1 } }\nfn f() -> i64 { val p: Pr<i32, u8> = Pr { a: 1, b: 2 }; assert(p.y() == 2); return 0 }`, expect: "accept" },
  { id: "r8/self_generic", src: `${R8_W}\nimpl<T> W<T> { fn g<U>(self) -> usize { return sizeof<T>() + sizeof<U>() } fn h(self) -> usize { return self.g<i32>() } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; assert(w.h() == 5); return 0 }`, expect: "accept" },
  { id: "r8/self_trait", src: `trait A { fn m(self) -> i64 { return self.q() } fn q(self) -> i64 }\nstruct S { v: i32 }\nimpl A for S { fn q(self) -> i64 { return 9 } }\nfn f() -> i64 { val s: S = S { v: 1 }; return s.m() }`, expect: "accept", ret: "9" },

  // ---- impl 类型集 × 分派（__ts 见证通道） --------------------------------------
  { id: "r8/ts_bound", src: `${R8_W}\nimpl<T: i32 | u8> W<T> { fn b(self) -> usize { return sizeof<T>() } }\nfn g<X: i32 | u8>(w: W<X>) -> usize { return w.b() }\nfn f() -> i64 { val w: W<u8> = W<u8> { v: 1 }; assert(g(w) == 1); return 0 }`, expect: "accept" },
  { id: "r8/ts_dyn2", src: `trait Sz { fn sz(self) -> usize }\n${R8_W}\nimpl<T: i32 | u8> Sz for W<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn dd(a: dyn Sz) -> usize { return a.sz() }\nfn f() -> i64 { val w: W<u8> = W<u8> { v: 1 }; assert(dd(w) == 1); return 0 }`, expect: "accept" },
  { id: "r8/ts_meth_set", src: `fn pick<T: i32 | u8>(a: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val n: u8 = 1; assert(pick(n) == 1); return 0 }`, expect: "accept" },
  { id: "r8/ts_meth_set2", src: `fn pick<T: i32 | u8>(a: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val n: i32 = 1; assert(pick(n) == 4); return 0 }`, expect: "accept" },
  { id: "r8/ts_out", src: `fn pick<T: i32 | u8>(a: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val n: i64 = 1; assert(pick(n) == 8); return 0 }`, expect: "reject", code: "E0515" },

  // ---- 布局真值（typeid / alignof / 静态↔动态一致） -----------------------------
  { id: "r8/d_al", src: `${R8_W}\nimpl<T> W<T> { fn al(self) -> usize { return alignof<T>() } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; assert(w.al() == 1); return 0 }`, expect: "accept" },
  { id: "r8/d_tid", src: `${R8_W}\nimpl<T> W<T> { fn tid(self) -> u64 { return typeid<T>() } }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<u8> = W { v: 2 }; assert(a.tid() == b.tid()); return 0 }`, expect: "accept" },
  { id: "r8/d_tid2", src: `${R8_W}\nimpl<T> W<T> { fn tid(self) -> u64 { return typeid<T>() } }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<i32> = W { v: 2 }; assert(a.tid() != b.tid()); return 0 }`, expect: "accept" },
  { id: "r8/d_agree", src: `${R8_W}\nimpl<T> W<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; assert(w.sz() == sizeof<W<u8>>()); return 0 }`, expect: "accept" },
  { id: "r8/d_arr2", src: `${R8_W}\nimpl<T> W<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn f() -> i64 { val w: W<[2]u8> = W { v: [1, 2] }; assert(w.sz() == 2); return 0 }`, expect: "accept" },
  { id: "r8/d_arrw", src: `${R8_W}\nfn arrw(a: [2]W<u8>) -> usize { return sizeof<W<u8>>() }\nfn f() -> i64 { val a: [2]W<u8> = [W { v: 1 }, W { v: 2 }]; assert(arrw(a) == 1); return 0 }`, expect: "accept" },
  { id: "r8/d_big", src: `fn sz<T>() -> usize { return sizeof<T>() }\nfn f() -> i64 { assert(sz<[16]u8>() == 16); return 0 }`, expect: "accept" },

  // ---- dyn 路径的实例化选择与多 trait -------------------------------------------
  { id: "r8/dyn_sel", src: `trait Sz { fn sz(self) -> usize }\n${R8_W}\nimpl Sz for W<u8> { fn sz(self) -> usize { return 1 } }\nimpl Sz for W<i32> { fn sz(self) -> usize { return 4 } }\nfn dd(a: dyn Sz) -> usize { return a.sz() }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<i32> = W { v: 1 }; assert(dd(a) == 1); assert(dd(b) == 4); return 0 }`, expect: "accept" },
  { id: "r8/dyn_gen", src: `trait Sz { fn sz(self) -> usize }\n${R8_W}\nimpl<T> Sz for W<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn dd(a: dyn Sz) -> usize { return a.sz() }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<i32> = W { v: 1 }; assert(dd(a) == 1); assert(dd(b) == 4); return 0 }`, expect: "accept" },
  { id: "r8/bound_sel", src: `trait Sz { fn sz(self) -> usize }\n${R8_W}\nimpl Sz for W<u8> { fn sz(self) -> usize { return 1 } }\nimpl Sz for W<i32> { fn sz(self) -> usize { return 4 } }\nfn bs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<i32> = W { v: 1 }; assert(bs(a) == 1); assert(bs(b) == 4); return 0 }`, expect: "accept" },
  { id: "r8/bound_gen", src: `trait Sz { fn sz(self) -> usize }\n${R8_W}\nimpl<T> Sz for W<T> { fn sz(self) -> usize { return sizeof<T>() } }\nfn bs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val a: W<u8> = W { v: 1 }; val b: W<i32> = W { v: 1 }; assert(bs(a) == 1); assert(bs(b) == 4); return 0 }`, expect: "accept" },
];

// ============================================================================
// R9 返工矩阵（验收报告 §16）
// ============================================================================

const R9_HOOK = `${R8_W}\nimpl<T> W<T> { pub fn drop(own self) { } }`;

const R9_CASES: R8Case[] = [
  // ---- R9-B1：裸泛型形参不可判定存储类 → 不得隐式复制（core/02 §3.3，E0211） ----------
  { id: "r9/u1", src: `${R8_W}\nfn mkw<T>(v: T) -> W<T> { return W { v: v } }\nfn f() -> i64 { val h: Vec<i64> = Vec.new(); val w: W<Vec<i64>> = mkw(h); return 1 }`, expect: "reject", code: "E0211" },
  { id: "r9/u2", src: `${R8_W}\nfn dd<T>(own v: T) -> i64 { val a: W<T> = W { v: v }; val b: W<T> = W { v: v }; return 1 }\nfn f() -> i64 { val h: heap i64 = new heap i64 { 1 }; return dd(own h) }`, expect: "reject", code: "E0211" },
  { id: "r9/u3", src: `${R8_W}\nfn dd<T>(own v: T) -> i64 { val c: T = own v; val a: W<T> = W { v: c }; val b: W<T> = W { v: c }; return 1 }\nfn f() -> i64 { val h: heap i64 = new heap i64 { 1 }; return dd(own h) }`, expect: "reject", code: "E0211" },
  { id: "r9/u4", src: `${R8_W}\nimpl<T> W<T> { fn mk(v: T) -> W<T> { return W { v: v } } }\nfn f() -> i64 { val h: heap i64 = new heap i64 { 1 }; val w: W<heap i64> = W.mk(h); return 1 }`, expect: "reject", code: "E0211" },
  { id: "r9/u5", src: `fn c<T>(own a: T) -> i64 { val x: T = a; val y: T = a; return 1 }\nfn f() -> i64 { val h: heap i64 = new heap i64 { 1 }; return c(own h) }`, expect: "reject", code: "E0211" },
  { id: "r9/u6", src: `${R8_W}\nfn mkw<T>(own v: T) -> W<T> { return W { v: own v } }\nfn f() -> i64 { val h: heap i64 = new heap i64 { 1 }; val w: W<heap i64> = mkw(own h); return 1 }`, expect: "accept", ret: "1" },
  { id: "r9/u7", src: `fn c<T>(own a: T) -> i64 { val x: T = own a; return 1 }\nfn f() -> i64 { val h: heap i64 = new heap i64 { 1 }; return c(own h) }`, expect: "accept", ret: "1" },

  // ---- R9-M2：钩子禁令按实例化检查（core/02 §3.4 第 9 条，E0226） -------------------
  { id: "r9/dr1", src: `${R9_HOOK}\nfn f() -> i64 { val w: W<i64> = W<i64> { v: 1 }; return 1 }`, expect: "accept", ret: "1" },
  { id: "r9/dr2", src: `${R9_HOOK}\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val w: W<[]i64> = W<[]i64> { v: b[0..2] }; return 1 }`, expect: "accept", ret: "1" },
  { id: "r9/dr3", src: `${R9_HOOK}\nfn g<T>(own a: T) -> i64 { val w: W<T> = W<T> { v: own a }; return 1 }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; return g(own b[0..2]) }`, expect: "accept", ret: "1" },
  { id: "r9/dr4", src: `${R9_HOOK}\nfn g<T>(own a: T) -> i64 { val w: W<T> = W<T> { v: own a }; return 1 }\nfn h<U>(own a: U) -> i64 { return g(own a) }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; return h(own b[0..2]) }`, expect: "accept", ret: "1" },
  { id: "r9/dr5", src: `${R9_HOOK}\nfn g<T>(own a: T) -> i64 { val w: W<T> = W<T> { v: own a }; return 1 }\nfn h<U>(own a: U) -> i64 { return g(own a) }\nfn f() -> i64 { return h<i64>(own 5) }`, expect: "accept", ret: "1" },
  { id: "r9/dr6", src: `${R9_HOOK}\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val w = W { v: b[0..2] }; return 1 }`, expect: "accept", ret: "1" },
  { id: "r9/dr7", src: `${R9_HOOK}\nfn mkw<T>(own v: T) -> W<T> { return W { v: own v } }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; mkw(own b[0..2]); return 1 }`, expect: "accept", ret: "1" },
  { id: "r9/dr8", src: `${R9_HOOK}\nstruct P2<T> { w: W<T> }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val p: P2<[]i64> = P2 { w: W { v: b[0..2] } }; return 1 }`, expect: "accept", ret: "1" },
  { id: "r9/dr9", src: `${R9_HOOK}\nstruct Bx<T> { v: T }\nimpl<T> Bx<T> { fn wrap(self, own a: T) -> i64 { val w: W<T> = W<T> { v: own a }; return 1 } }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: [2]i64 = [3, 4]; val x: Bx<[]i64> = Bx { v: b[0..2] }; return x.wrap(own c[0..2]) }`, expect: "accept", ret: "1" },
  { id: "r9/dr10", src: `${R9_HOOK}\nstruct Bx<T> { v: T }\nimpl<T> Bx<T> { fn wrap(self, own a: T) -> i64 { val w: W<T> = W<T> { v: own a }; return 1 } }\nfn f() -> i64 { val x: Bx<i64> = Bx { v: 3 }; return x.wrap(own 4) }`, expect: "accept", ret: "1" },

  // ---- 裁定 2：drop 目标换序合法；特化/非线性仍拒（IT-7） ----------------------------
  { id: "r9/drp1", src: `${R8_PR}\nimpl<X, Y> Pr<Y, X> { pub fn drop(own self) { assert(false) } }\nfn f() -> i64 { val p: Pr<i64, u8> = Pr { a: 1, b: 2 }; return 1 }`, expect: "accept", outcome: "fail" },
  { id: "r9/drp2", src: `${R8_PR}\nimpl<X, Y> Pr<Y, X> { pub fn drop(own self) { drop self.a } }\nfn f() -> i64 { val p: Pr<heap i64, i64> = Pr { a: new heap i64 { 1 }, b: 2 }; return 1 }`, expect: "accept", ret: "1" },
  { id: "r9/drp3", src: `${R8_PR}\nimpl<T> Pr<T, T> { pub fn drop(own self) { } }\nfn f() -> i64 { return 1 }`, expect: "reject", code: "E0517" },
  { id: "r9/drp4", src: `${R8_W}\nimpl W<i32> { pub fn drop(own self) { } }\nfn f() -> i64 { return 1 }`, expect: "reject", code: "E0517" },
  { id: "r9/drp5", src: `${R8_W}\nimpl<T> W<Vec<T>> { pub fn drop(own self) { } }\nfn f() -> i64 { return 1 }`, expect: "reject", code: "E0517" },

  // ---- R9-M1（裁定 1）：IT-5 按期望类型绑定（`W<u8>.mk()` 的解析拒绝见语料 E0105-N3/N4） ----
  { id: "r9/m1_exp", src: `${R8_W}\nimpl W<i32> { fn mk() -> W<i32> { return W { v: 1 } } }\nimpl W<u8> { fn mk() -> W<u8> { return W { v: 2 } } }\nfn f() -> i64 { val w: W<u8> = W.mk(); assert(w.v == 2); val x: W<i32> = W.mk(); assert(x.v == 1); return 0 }`, expect: "accept", ret: "0" },

  // ---- R9-m2：变体字段默认值走字段默认值同一检查（core/01 §1.4） ---------------------
  { id: "r9/fdv1", src: `enum E { R { a: usize = "x" }, K }\nfn f() -> i64 { val e: E = E.K; return 1 }`, expect: "reject", code: "E0345" },
  { id: "r9/fdv2", src: `enum E { R { a: u8 = 300 }, K }\nfn f() -> i64 { val e: E = E.K; return 1 }`, expect: "reject", code: "E0313" },
  { id: "r9/fdv3", src: `enum E { R { a: usize = "x" }, K }\nfn f() -> i64 { val e: E = E.R { a: 5 }; return 1 }`, expect: "reject", code: "E0345" },
  { id: "r9/fdv4", src: `enum E { R { a: usize = 3 }, K }\nfn f() -> i64 { val e: E = E.R { a: 5 }; var r: i64 = 0; match e { E.R { a } -> { r = a.as<i64>() } E.K -> { r = 9 } }; return r }`, expect: "accept", ret: "5" },
  { id: "r9/fdv5", src: `enum E<T> { R { a: T = 1 }, K }\nfn f() -> i64 { val e: E<i64> = E.K; return 1 }`, expect: "reject", code: "E0345" },

  // ---- R9-M5：泛型函数名作值按期望 fn 类型绑定 ------------------------------------
  { id: "r9/fv_val", src: `fn szv<T>(a: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val g: fn(i32) -> usize = szv; val n: i32 = 1; assert(g(n) == 4); return 0 }`, expect: "accept", ret: "0" },
  { id: "r9/fv_val8", src: `fn szv<T>(a: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val g: fn(u8) -> usize = szv; val n: u8 = 1; assert(g(n) == 1); return 0 }`, expect: "accept", ret: "0" },
  { id: "r9/fv_arg", src: `fn szv<T>(a: T) -> usize { return sizeof<T>() }\nfn ap(g: fn(u8) -> usize, a: u8) -> usize { return g(a) }\nfn f() -> i64 { val n: u8 = 1; assert(ap(szv, n) == 1); return 0 }`, expect: "accept", ret: "0" },
  { id: "r9/fv_gen", src: `fn szv<T>(a: T) -> usize { return sizeof<T>() }\nfn ap<T>(g: fn(T) -> usize, a: T) -> usize { return g(a) }\nfn f() -> i64 { val n: i32 = 1; assert(ap(szv, n) == 4); return 0 }`, expect: "accept", ret: "0" },
  { id: "r9/fv_two", src: `fn pk<T>(a: T, b: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val g: fn(i64, i64) -> usize = pk; assert(g(1, 2) == 8); return 0 }`, expect: "accept", ret: "0" },
  { id: "r9/fv_conf", src: `fn pk<T>(a: T, b: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val g: fn(i64, u8) -> usize = pk; return 0 }`, expect: "reject", code: "E0345" },
  { id: "r9/fv_bound", src: `trait Sz { fn sz(self) -> usize }\nimpl Sz for u8 { fn sz(self) -> usize { return 11 } }\nfn cs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val g: fn(u8) -> usize = cs; val n: u8 = 1; assert(g(n) == 11); return 0 }`, expect: "accept", ret: "0" },
  { id: "r9/fv_boundx", src: `trait Sz { fn sz(self) -> usize }\nimpl Sz for u8 { fn sz(self) -> usize { return 11 } }\nfn cs<T: Sz>(a: T) -> usize { return a.sz() }\nfn f() -> i64 { val g: fn(i32) -> usize = cs; return 0 }`, expect: "reject", code: "E0515" },
  { id: "r9/fv_fresh", src: `fn szv<T>(a: T) -> usize { return sizeof<T>() }\nfn f() -> i64 { val g: fn(i32) -> usize = szv; val n: i32 = 1; assert(g(n) == 4); return 0 }`, expect: "accept", ret: "0", fresh: true },
];

// ============================================================================
// R10 返工矩阵（验收报告 §17）
// ============================================================================

const R10_HOOK = `${R8_W}\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct C<T> { t: T }\ntrait Tr { fn w(self) -> i64 }\nimpl<T> Tr for C<T> { fn w(self) -> i64 { val o: W<T>? = null; return 1 } }`;

const R10_CASES: R8Case[] = [
  // ---- R10-M1：钩子禁令覆盖 bound / dyn / T.f() 动态分派（E0226） ---------------------
  { id: "r10/v1", src: `${R10_HOOK}\nfn g<U: Tr>(a: U) -> i64 { return a.w() }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: C<[]i64> = C { t: b[0..2] }; return g(c) }`, expect: "accept", ret: "1" },
  { id: "r10/v2", src: `${R10_HOOK}\nfn g(a: dyn Tr) -> i64 { return a.w() }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: C<[]i64> = C { t: b[0..2] }; return g(c) }`, expect: "accept", ret: "1" },
  { id: "r10/v3", src: `${R8_W}\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct C<T> { t: T? }\ntrait Mk { type I; fn w(own a: Self.I) -> i64 }\nimpl<T> Mk for C<T> { type I = T; fn w(own a: T) -> i64 { val w: W<T> = W<T> { v: own a }; return 1 } }\nfn g<U: Mk>(own a: U.I) -> i64 { return U.w(own a) }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; return g<C<[]i64>>(own b[0..2]) }`, expect: "accept", ret: "1" },
  { id: "r10/x6", src: `${R8_W}\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct C<T> { t: T }\ntrait Mk { fn mk() -> i64 }\nimpl<T> Mk for C<T> { fn mk() -> i64 { val w: W<T>? = null; return 1 } }\nfn g<U: Mk>() -> i64 { return U.mk() }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: C<[]i64> = C { t: b[0..2] }; return g<C<[]i64>>() }`, expect: "accept", ret: "1" },
  { id: "r10/v_local", src: `${R10_HOOK}\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: C<[]i64> = C { t: b[0..2] }; val d: dyn Tr = c; return d.w() }`, expect: "accept", ret: "1" },
  { id: "r10/v_chain", src: `${R10_HOOK}\nfn g(a: dyn Tr) -> i64 { return a.w() }\nfn h(a: dyn Tr) -> i64 { return g(a) }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: C<[]i64> = C { t: b[0..2] }; return h(c) }`, expect: "accept", ret: "1" },
  { id: "r10/v_def", src: `${R8_W}\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct C<T> { t: T }\ntrait Tr { fn w(self) -> i64 { val o: W<Self>? = null; return 1 } }\nimpl Tr for C<[]i64> { }\nfn g<U: Tr>(a: U) -> i64 { return a.w() }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: C<[]i64> = C { t: b[0..2] }; return g(c) }`, expect: "accept", ret: "1" },
  { id: "r10/v_def2", src: `${R8_W}\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct C<T> { t: T }\ntrait Tr { fn w(self) -> i64 { val o: W<Self>? = null; return 1 } }\nimpl Tr for C<[]i64> { }\nfn h(a: dyn Tr) -> i64 { return a.w() }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: C<[]i64> = C { t: b[0..2] }; return h(c) }`, expect: "accept", ret: "1" },
  { id: "r10/v_ok", src: `${R10_HOOK}\nfn g<U: Tr>(a: U) -> i64 { return a.w() }\nfn h(a: dyn Tr) -> i64 { return a.w() }\nfn f() -> i64 { val c: C<i64> = C { t: 3 }; return g(c) + h(c) }`, expect: "accept", ret: "2" },
  { id: "r10/v_ok2", src: `${R10_HOOK}\nfn g(a: dyn Tr) -> i64 { return a.w() }\nfn h(a: dyn Tr) -> i64 { return g(a) }\nfn f() -> i64 { val c: C<i64> = C { t: 3 }; val d: dyn Tr = c; return h(d) + d.w() }`, expect: "accept", ret: "2" },

  // ---- R10-M2：trait 默认方法的 Self 查询（织入 impl 时 Self := impl 目标） -------------
  { id: "r10/self_p", src: `struct P { x: i64 }\ntrait Sz { fn ds(self) -> usize { return sizeof<Self>() } }\nimpl Sz for P { }\nfn f() -> usize { val p: P = P { x: 1 }; return p.ds() }`, expect: "accept", ret: "8" },
  { id: "r10/self_w", src: `${R8_W}\ntrait Sz { fn ds(self) -> usize { return sizeof<Self>() } }\nimpl<T> Sz for W<T> { }\nfn f() -> usize { val w: W<u8> = W { v: 1 }; return w.ds() }`, expect: "accept", ret: "1" },
  { id: "r10/self_q", src: `${R8_W}\nfn sz<T>() -> usize { return sizeof<T>() }\nfn al<T>() -> usize { return alignof<T>() }\nfn ti<T>() -> u64 { return typeid<T>() }\ntrait Sz { fn ds(self) -> usize { return sizeof<Self>() } fn dz(self) -> usize { return sz<Self>() } fn da(self) -> usize { return al<Self>() } fn dt(self) -> u64 { return ti<Self>() } }\nimpl<T> Sz for W<T> { }\nfn f() -> i64 { val w: W<u8> = W { v: 1 }; assert(w.ds() == sizeof<W<u8>>()); assert(w.dz() == sizeof<W<u8>>()); assert(w.da() == alignof<W<u8>>()); assert(w.dt() == typeid<W<u8>>()); return 0 }`, expect: "accept", ret: "0" },
  { id: "r10/self_dyn", src: `${R8_W}\ntrait Sz { fn ds(self) -> usize { return sizeof<Self>() } }\nimpl<T> Sz for W<T> { }\nfn dd(a: dyn Sz) -> usize { return a.ds() }\nfn f() -> usize { val w: W<u8> = W { v: 1 }; return dd(w) }`, expect: "accept", ret: "1" },
  { id: "r10/self_ovr", src: `${R8_W}\ntrait Sz { fn ds(self) -> usize { return sizeof<Self>() } }\nimpl<T> Sz for W<T> { fn ds(self) -> usize { return sizeof<T>() } }\nfn f() -> usize { val w: W<u8> = W { v: 1 }; return w.ds() }`, expect: "accept", ret: "1" },

  // ---- R10-M3：trait impl 的关联函数走 IT-5 同一静态路径（用户裁定 2026-11-04） --------
  { id: "r10/mk_p", src: `struct P { x: i64 }\ntrait Mk { fn mk() -> i64 }\nimpl Mk for P { fn mk() -> i64 { return 1 } }\nfn f() -> i64 { return P.mk() }`, expect: "accept", ret: "1" },
  { id: "r10/mk_w", src: `${R8_W}\ntrait Mk { fn mk() -> i64 }\nimpl Mk for W<u8> { fn mk() -> i64 { return 1 } }\nfn f() -> i64 { return W.mk() }`, expect: "accept", ret: "1" },
  { id: "r10/mk_sel", src: `${R8_W}\ntrait Mk { type O; fn mk() -> Self.O }\nimpl Mk for W<i32> { type O = W<i32>; fn mk() -> W<i32> { return W { v: 1 } } }\nimpl Mk for W<u8> { type O = W<u8>; fn mk() -> W<u8> { return W { v: 2 } } }\nfn f() -> i64 { val w: W<u8> = W.mk(); assert(w.v == 2); val x: W<i32> = W.mk(); assert(x.v == 1); return 0 }`, expect: "accept", ret: "0" },
  { id: "r10/mk_amb", src: `${R8_W}\ntrait Mk { type O; fn mk() -> Self.O }\nimpl Mk for W<i32> { type O = W<i32>; fn mk() -> W<i32> { return W { v: 1 } } }\nimpl Mk for W<u8> { type O = W<u8>; fn mk() -> W<u8> { return W { v: 2 } } }\nfn f() -> i64 { val w = W.mk(); return 0 }`, expect: "reject", code: "E0518" },
  { id: "r10/mk_amb2", src: `${R8_W}\ntrait Mk { fn mk() -> i64 }\nimpl Mk for W<i32> { fn mk() -> i64 { return 1 } }\nimpl Mk for W<u8> { fn mk() -> i64 { return 2 } }\nfn f() -> i64 { return W.mk() }`, expect: "reject", code: "E0518" },
  { id: "r10/mk_gen", src: `${R8_W}\ntrait Mk { type I; type O; fn mk(own a: Self.I) -> Self.O }\nimpl<T> Mk for W<T> { type I = T; type O = W<T>; fn mk(own a: T) -> W<T> { return W { v: own a } } }\nfn f() -> i64 { val n: u8 = 1; val w: W<u8> = W.mk(own n); assert(w.v == 1); return 0 }`, expect: "accept", ret: "0" },
  { id: "r10/mk_gen2", src: `${R8_W}\ntrait Mk { type I; type O; fn mk(own a: Self.I) -> Self.O }\nimpl<T> Mk for W<T> { type I = T; type O = W<T>; fn mk(own a: T) -> W<T> { assert(sizeof<T>() == 1); return W { v: own a } } }\nfn f() -> i64 { val n: u8 = 1; val w: W<u8> = W.mk(own n); return 0 }`, expect: "accept", ret: "0" },
  { id: "r10/mk_unb", src: `${R8_W}\ntrait Mk { fn mk() -> i64 }\nimpl<T> Mk for W<T> { fn mk() -> i64 { return 1 } }\nfn f() -> i64 { return W.mk() }`, expect: "reject", code: "E0345" },
  { id: "r10/mk_dual", src: `struct P { x: i64 }\nimpl P { fn mk() -> i64 { return 1 } }\ntrait Mk { fn mk() -> i64 }\nimpl Mk for P { fn mk() -> i64 { return 2 } }\nfn f() -> i64 { return P.mk() }`, expect: "reject", code: "E0317" },
  // 锁定：trait 默认体提供者仍按 viaDefault 排除，P.mk() 报 E0348（用户裁定不开启）
  { id: "r10/mk_def", src: `struct P { x: i64 }\ntrait Mk { fn mk() -> i64 { return 7 } }\nimpl Mk for P { }\nfn f() -> i64 { return P.mk() }`, expect: "reject", code: "E0348" },
];

/** R9-B2：类型实参 × 转发方式 × sizeof/alignof/typeid，与静态查询差分（assert 断言转发值 == 静态值） */
const R9_LAY_PRE = [
  `struct W<T> { v: T }`,
  `struct Pr<A, B> { a: A, b: B }`,
  `enum O<T> { N, S(T) }`,
  `type AG<T> = W<T>`,
  `fn sz<T>() -> usize { return sizeof<T>() }`,
  `fn al<T>() -> usize { return alignof<T>() }`,
  `fn ti<T>() -> u64 { return typeid<T>() }`,
  `fn sz2<T>() -> usize { return sz<T>() }`,
  `fn al2<T>() -> usize { return al<T>() }`,
  `fn ti2<T>() -> u64 { return ti<T>() }`,
].join("\n");

/** t：类型实参；comp：把一处叶子换成 T 的复合写法；leaf：T 的实参；noTid：静态 typeid 报 E0340 的视图/函数类型 */
const R9_LAY_TYPES: readonly { key: string; t: string; comp: string; leaf: string; noTid?: boolean; bound?: string }[] = [
  { key: "u8", t: "u8", comp: "T", leaf: "u8" },
  { key: "u8q", t: "u8?", comp: "T?", leaf: "u8" },
  { key: "wu8q", t: "W<u8>?", comp: "W<T>?", leaf: "u8" },
  { key: "tu8u8", t: "(u8, u8)", comp: "(T, u8)", leaf: "u8" },
  { key: "ti32u8", t: "(i32, u8)", comp: "(T, u8)", leaf: "i32" },
  { key: "twi64", t: "(W<u8>, i64)", comp: "(W<T>, i64)", leaf: "u8" },
  { key: "fn", t: "fn(i32) -> i32", comp: "fn(T) -> i32", leaf: "i32", noTid: true },
  { key: "slice", t: "[]u8", comp: "[]T", leaf: "u8", noTid: true },
  { key: "arrtup", t: "[2](u8, i32)", comp: "[2](T, i32)", leaf: "u8" },
  { key: "ag", t: "AG<u8>", comp: "AG<T>", leaf: "u8" },
  { key: "wu8", t: "W<u8>", comp: "W<T>", leaf: "u8" },
  { key: "wi32", t: "W<i32>", comp: "W<T>", leaf: "i32" },
  { key: "ww", t: "W<W<u8>>", comp: "W<W<T>>", leaf: "u8" },
  { key: "arrw", t: "[2]W<u8>", comp: "[2]W<T>", leaf: "u8" },
  { key: "warr", t: "W<[2]u8>", comp: "W<[2]T>", leaf: "u8" },
  { key: "heap", t: "heap i64", comp: "heap T", leaf: "i64", bound: "Boxable" },
  { key: "vecw", t: "Vec<W<u8>>", comp: "Vec<W<T>>", leaf: "u8", bound: "NonView" },
  { key: "ou8", t: "O<u8>", comp: "O<T>", leaf: "u8" },
  { key: "oo", t: "O<O<u8>>", comp: "O<O<T>>", leaf: "u8" },
  { key: "pr", t: "Pr<u8, i64>", comp: "Pr<T, i64>", leaf: "u8" },
  { key: "big", t: "[1_000]u8", comp: "[1_000]T", leaf: "u8" },
];

function r9LayoutCases(): R8Case[] {
  const out: R8Case[] = [];
  const qs = [
    { q: "sz", st: "sizeof", fw: "sz", fw2: "sz2", ty: "usize" },
    { q: "al", st: "alignof", fw: "al", fw2: "al2", ty: "usize" },
    { q: "ti", st: "typeid", fw: "ti", fw2: "ti2", ty: "u64" },
  ] as const;
  for (const T of R9_LAY_TYPES) {
    for (const q of qs) {
      if (q.q === "ti" && T.noTid === true) continue;
      const stat = `${q.st}<${T.t}>()`;
      out.push({ id: `r9/lay/${T.key}/${q.q}/d`, src: `${R9_LAY_PRE}\nfn f() -> i64 { assert(${q.fw}<${T.t}>() == ${stat}); return 0 }`, expect: "accept", ret: "0" });
      out.push({ id: `r9/lay/${T.key}/${q.q}/f2`, src: `${R9_LAY_PRE}\nfn f() -> i64 { assert(${q.fw2}<${T.t}>() == ${stat}); return 0 }`, expect: "accept", ret: "0" });
      const tpDecl = "bound" in T && T.bound ? `T: ${T.bound}` : "T";
      out.push({
        id: `r9/lay/${T.key}/${q.q}/c`,
        src: `${R9_LAY_PRE}\nfn cq<${tpDecl}>() -> ${q.ty} { return ${q.fw}<${T.comp}>() }\nfn f() -> i64 { assert(cq<${T.leaf}>() == ${stat}); return 0 }`,
        expect: "accept",
        ret: "0",
      });
    }
  }
  // 静态值本身（报告 §16.2 表左列）
  const lit: readonly [string, string, string][] = [
    ["u8q", "sizeof<u8?>()", "2"], ["u8q_a", "alignof<u8?>()", "1"], ["tu8u8", "sizeof<(u8, u8)>()", "2"],
    ["ti32u8_a", "alignof<(i32, u8)>()", "4"], ["twi64", "sizeof<(W<u8>, i64)>()", "16"], ["fn", "sizeof<fn(i32) -> i32>()", "16"],
    ["slice", "sizeof<[]u8>()", "16"], ["arrtup_a", "alignof<[2](u8, i32)>()", "4"], ["ww", "sizeof<W<W<u8>>>()", "1"],
  ];
  for (const [k, e, v] of lit) {
    out.push({ id: `r9/lay/lit/${k}`, src: `${R9_LAY_PRE}\nfn f() -> usize { return ${e} }`, expect: "accept", ret: v });
    out.push({ id: `r9/lay/litfw/${k}`, src: `${R9_LAY_PRE}\nfn f() -> usize { return ${e.replace("sizeof<", "sz<").replace("alignof<", "al<")} }`, expect: "accept", ret: v });
  }
  // 方法路径：值上的字典（构造点）→ impl 层 T
  const meth = `${R8_W}\nimpl<T> W<T> { fn z(self) -> usize { return sizeof<T>() } fn za(self) -> usize { return alignof<T>() } fn zt(self) -> u64 { return typeid<T>() } }\ntrait Q { fn q(self) -> usize }\nimpl<T> Q for W<T> { fn q(self) -> usize { return sizeof<T>() } }\nfn bq<X: Q>(a: X) -> usize { return a.q() }\nfn dq(a: dyn Q) -> usize { return a.q() }`;
  const vals: readonly { key: string; t: string; mk: string; noTid?: boolean }[] = [
    { key: "u8q", t: "u8?", mk: "val a: u8? = 1" },
    { key: "tu8u8", t: "(u8, u8)", mk: "val a: (u8, u8) = (1, 2)" },
    { key: "ti32u8", t: "(i32, u8)", mk: "val a: (i32, u8) = (1, 2)" },
    { key: "slice", t: "[]u8", mk: "val b: [2]u8 = [1, 2]; val a: []u8 = b[0..2]", noTid: true },
    { key: "wu8", t: "W<u8>", mk: "val a: W<u8> = W { v: 1 }" },
    { key: "arrw", t: "[2]W<u8>", mk: "val a: [2]W<u8> = [W { v: 1 }, W { v: 2 }]" },
  ];
  for (const v of vals) {
    const mk = `${v.mk}; val w: W<${v.t}> = W<${v.t}> { v: a }`;
    out.push({ id: `r9/lay/m/${v.key}/sz`, src: `${meth}\nfn f() -> i64 { ${mk}; assert(w.z() == sizeof<${v.t}>()); return 0 }`, expect: "accept", ret: "0" });
    out.push({ id: `r9/lay/m/${v.key}/al`, src: `${meth}\nfn f() -> i64 { ${mk}; assert(w.za() == alignof<${v.t}>()); return 0 }`, expect: "accept", ret: "0" });
    if (v.noTid !== true) {
      out.push({ id: `r9/lay/m/${v.key}/ti`, src: `${meth}\nfn f() -> i64 { ${mk}; assert(w.zt() == typeid<${v.t}>()); return 0 }`, expect: "accept", ret: "0" });
    }
    out.push({ id: `r9/lay/m/${v.key}/bound`, src: `${meth}\nfn f() -> i64 { ${mk}; assert(bq(w) == sizeof<${v.t}>()); return 0 }`, expect: "accept", ret: "0" });
    out.push({ id: `r9/lay/m/${v.key}/dyn`, src: `${meth}\nfn f() -> i64 { ${mk}; assert(dq(w) == sizeof<${v.t}>()); return 0 }`, expect: "accept", ret: "0" });
  }
  // jenny run 路径（AST 无注解）
  for (const k of ["u8q", "tu8u8", "ww", "slice"]) {
    const T = R9_LAY_TYPES.find((x) => x.key === k)!;
    out.push({ id: `r9/lay/fresh/${k}`, src: `${R9_LAY_PRE}\nfn cq<T>() -> usize { return sz<${T.comp}>() }\nfn f() -> i64 { assert(cq<${T.leaf}>() == sizeof<${T.t}>()); assert(sz<${T.t}>() == sizeof<${T.t}>()); return 0 }`, expect: "accept", ret: "0", fresh: true });
  }
  return out;
}

// ============================================================================
// R11 调用形态 × 模态（验收报告 §18）
//
// 每格一个完整程序，`fn f` 为驱动入口。模态列用 UniqueMove（Vec<i64>），
// 结果绑定写明 i64，避免 E0311 把所有权洞盖住。
//
// 不适用、不生成格（原因写在这里，不留空格）：
// - 算符 `+` / `[]` ×「mut 传只读绑定」：`mut` 不是表达式。`p + mut v`、`p[mut v]`
//   解析失败（E0105）。调用实参的 mut 只在调用括号里由文法吃掉；函数类型 `fn(mut T)` 可以。
// - 算符 `+` / `[]` ×「mut 借用期间读」：二元与下标各只有一个操作数，同一次运算写不出
//   “先 mut 再读同一绑定”。
// - 管道左侧不能写 `mut v |>`（同样 E0105）。mut 列改按脱糖后的形参模态测：
//   `val v |> takem()`（r11/pipe/mut），正例 `var v |> takem()`（r11/pipe/mutok）。
// 钩子禁令 R11-M1 的格在 r11m1Cases()：先按实例化可达集的裁定写期望，再改检查器。
// ============================================================================

interface R11ModeForm {
  readonly id: string;
  readonly pre: string;
  /** 写在 val/var v 之前，各列共用（见证值等） */
  readonly setup?: string;
  readonly ownSetup?: string;
  readonly omitSetup?: string;
  readonly mutSetup?: string;
  readonly durSetup?: string;
  readonly posSetup?: string;
  /** 消费 v、结果为 i64 的表达式 */
  readonly own: string;
  readonly omit: string;
  readonly mut?: string;
  readonly dur?: string;
  /** 模态语句写在内层函数里，f 只负责用具体类型调用 */
  readonly wrap?: { readonly sig: string; readonly call: string };
}

function r11Cases(): R8Case[] {
  const out: R8Case[] = [];
  const look = "fn look(x: Vec<i64>) -> i64 { return 1 }";
  const addMode = (form: R11ModeForm): void => {
    const pre = `${look}\n${form.pre}`;
    const mk = (
      col: string,
      setup: string,
      decl: string,
      rest: string,
      expect: "reject" | "accept",
      code?: string,
      ret?: string,
    ): void => {
      const body = [setup, decl, rest].filter((s) => s !== "").join("\n  ");
      const src = form.wrap === undefined
        ? `${pre}\nfn f() -> i64 {\n  ${body}\n}`
        : `${pre}\n${form.wrap.sig} {\n  ${body}\n}\nfn f() -> i64 {\n  ${form.wrap.call}\n}`;
      out.push({ id: `r11/${form.id}/${col}`, src, expect, code, ret });
    };
    const ownS = form.ownSetup ?? form.setup ?? "";
    const omitS = form.omitSetup ?? ownS;
    const posS = form.posSetup ?? ownS;
    const mutS = form.mutSetup ?? form.setup ?? "";
    const durS = form.durSetup ?? form.setup ?? "";
    const v = "val v: Vec<i64> = Vec.new();";
    // 结果绑定不用 a/b：bound 与 dyn 的接收者参数就叫 a，同名会把第二次调用打到 i64 上。
    mk("own2", ownS, v, `val x: i64 = ${form.own}; val y: i64 = ${form.own}; return x + y`, "reject", "E0201");
    mk("read", ownS, v, `val x: i64 = ${form.own}; return x + look(v)`, "reject", "E0201");
    mk("omit", omitS, v, `return ${form.omit}`, "reject", "E0211");
    if (form.mut !== undefined) mk("mut", mutS, v, `return ${form.mut}`, "reject", "E0106");
    if (form.dur !== undefined) mk("dur", durS, "var v: Vec<i64> = Vec.new();", `return ${form.dur}`, "reject", "E0106");
    mk("pos", posS, v, `return ${form.own}`, "accept", undefined, "1");
  };

  const freePre = [
    "fn take(own v: Vec<i64>) -> i64 { return 1 }",
    "fn takem(mut v: Vec<i64>) -> i64 { return 1 }",
    "fn freem(mut a: Vec<i64>, b: Vec<i64>) -> i64 { return 1 }",
  ].join("\n");
  addMode({
    id: "free",
    pre: freePre,
    own: "take(own v)",
    omit: "take(v)",
    mut: "takem(mut v)",
    dur: "freem(mut v, v)",
  });
  addMode({
    id: "gfn",
    pre: [
      "fn gtake<T>(own v: Vec<i64>, x: T) -> i64 { return 1 }",
      "fn gtakem<T>(mut v: Vec<i64>, x: T) -> i64 { return 1 }",
      "fn gfreem<T>(mut a: Vec<i64>, b: Vec<i64>, x: T) -> i64 { return 1 }",
    ].join("\n"),
    own: "gtake(own v, 1)",
    omit: "gtake(v, 1)",
    mut: "gtakem(mut v, 1)",
    dur: "gfreem(mut v, v, 1)",
  });

  const methPre = [
    "struct P { x: i64 }",
    "impl P {",
    "  fn m(self, own v: Vec<i64>) -> i64 { return 1 }",
    "  fn mm(self, mut v: Vec<i64>) -> i64 { return 1 }",
    "  fn md(self, mut a: Vec<i64>, b: Vec<i64>) -> i64 { return 1 }",
    "}",
  ].join("\n");
  addMode({
    id: "meth",
    pre: methPre,
    setup: "val p: P = P { x: 1 };",
    own: "p.m(own v)",
    omit: "p.m(v)",
    mut: "p.mm(mut v)",
    dur: "p.md(mut v, v)",
  });

  const trPre = [
    "struct P { x: i64 }",
    "trait Tr {",
    "  fn m(self, own v: Vec<i64>) -> i64",
    "  fn mm(self, mut v: Vec<i64>) -> i64",
    "  fn md(self, mut a: Vec<i64>, b: Vec<i64>) -> i64",
    "}",
    "impl Tr for P {",
    "  fn m(self, own v: Vec<i64>) -> i64 { return 1 }",
    "  fn mm(self, mut v: Vec<i64>) -> i64 { return 1 }",
    "  fn md(self, mut a: Vec<i64>, b: Vec<i64>) -> i64 { return 1 }",
    "}",
  ].join("\n");
  addMode({
    id: "tr",
    pre: trPre,
    setup: "val p: P = P { x: 1 };",
    own: "p.m(own v)",
    omit: "p.m(v)",
    mut: "p.mm(mut v)",
    dur: "p.md(mut v, v)",
  });
  addMode({
    id: "bound",
    pre: trPre,
    own: "a.m(own v)",
    omit: "a.m(v)",
    mut: "a.mm(mut v)",
    dur: "a.md(mut v, v)",
    wrap: { sig: "fn g<T: Tr>(a: T) -> i64", call: "val p: P = P { x: 1 }; return g(p)" },
  });
  addMode({
    id: "dyn",
    pre: trPre,
    own: "a.m(own v)",
    omit: "a.m(v)",
    mut: "a.mm(mut v)",
    dur: "a.md(mut v, v)",
    wrap: { sig: "fn d(a: dyn Tr) -> i64", call: "val p: P = P { x: 1 }; return d(p)" },
  });

  addMode({
    id: "inh",
    pre: [
      "struct P { x: i64 }",
      "impl P {",
      "  fn am(own v: Vec<i64>) -> i64 { return 1 }",
      "  fn ama(mut v: Vec<i64>) -> i64 { return 1 }",
      "  fn ama2(mut a: Vec<i64>, b: Vec<i64>) -> i64 { return 1 }",
      "}",
    ].join("\n"),
    own: "P.am(own v)",
    omit: "P.am(v)",
    mut: "P.ama(mut v)",
    dur: "P.ama2(mut v, v)",
  });
  addMode({
    id: "ginh",
    pre: [
      "struct Q<T> { x: T }",
      "impl<T> Q<T> {",
      "  fn am(t: T, own v: Vec<i64>) -> i64 { return 1 }",
      "  fn ama(t: T, mut v: Vec<i64>) -> i64 { return 1 }",
      "  fn ama2(t: T, mut a: Vec<i64>, b: Vec<i64>) -> i64 { return 1 }",
      "}",
    ].join("\n"),
    setup: "val n: i64 = 1;",
    own: "Q.am(n, own v)",
    omit: "Q.am(n, v)",
    mut: "Q.ama(n, mut v)",
    dur: "Q.ama2(n, mut v, v)",
  });

  const amPre = (owner: string): string => [
    `struct ${owner} { x: i64 }`,
    "trait Am {",
    "  fn am(own v: Vec<i64>) -> i64",
    "  fn ama(mut v: Vec<i64>) -> i64",
    "  fn ama2(mut a: Vec<i64>, b: Vec<i64>) -> i64",
    "}",
    `impl Am for ${owner} {`,
    "  fn am(own v: Vec<i64>) -> i64 { return 1 }",
    "  fn ama(mut v: Vec<i64>) -> i64 { return 1 }",
    "  fn ama2(mut a: Vec<i64>, b: Vec<i64>) -> i64 { return 1 }",
    "}",
  ].join("\n");
  addMode({
    id: "tassoc",
    pre: amPre("R"),
    own: "R.am(own v)",
    omit: "R.am(v)",
    mut: "R.ama(mut v)",
    dur: "R.ama2(mut v, v)",
  });
  addMode({
    id: "tf",
    pre: amPre("P"),
    own: "T.am(own v)",
    omit: "T.am(v)",
    mut: "T.ama(mut v)",
    dur: "T.ama2(mut v, v)",
    wrap: { sig: "fn tf<T: Am>() -> i64", call: "return tf<P>()" },
  });

  addMode({
    id: "fv",
    pre: freePre,
    ownSetup: "val g: fn(own Vec<i64>) -> i64 = take;",
    mutSetup: "val g: fn(mut Vec<i64>) -> i64 = takem;",
    durSetup: "val g: fn(mut Vec<i64>, Vec<i64>) -> i64 = freem;",
    own: "g(own v)",
    omit: "g(v)",
    mut: "g(mut v)",
    dur: "g(mut v, v)",
  });
  addMode({
    id: "gfv",
    pre: [
      "fn gtake<T>(x: T, own v: Vec<i64>) -> i64 { return 1 }",
      "fn gtakem<T>(x: T, mut v: Vec<i64>) -> i64 { return 1 }",
      "fn gfreem<T>(x: T, mut a: Vec<i64>, b: Vec<i64>) -> i64 { return 1 }",
    ].join("\n"),
    ownSetup: "val g: fn(i64, own Vec<i64>) -> i64 = gtake;",
    mutSetup: "val g: fn(i64, mut Vec<i64>) -> i64 = gtakem;",
    durSetup: "val g: fn(i64, mut Vec<i64>, Vec<i64>) -> i64 = gfreem;",
    own: "g(1, own v)",
    omit: "g(1, v)",
    mut: "g(1, mut v)",
    dur: "g(1, mut v, v)",
  });
  addMode({
    id: "clo",
    pre: "",
    ownSetup: "val g: fn(own Vec<i64>) -> i64 = fn(own x: Vec<i64>) -> i64 { return 1 };",
    mutSetup: "val g: fn(mut Vec<i64>) -> i64 = fn(mut x: Vec<i64>) -> i64 { return 1 };",
    durSetup: "val g: fn(mut Vec<i64>, Vec<i64>) -> i64 = fn(mut x: Vec<i64>, y: Vec<i64>) -> i64 { return 1 };",
    own: "g(own v)",
    omit: "g(v)",
    mut: "g(mut v)",
    dur: "g(mut v, v)",
  });
  addMode({
    id: "cloimm",
    pre: "",
    // 形参名避开结果绑定 x：写在 `val x = (fn(own x: …)…)` 里会把形参和绑定打成 E0345。
    own: "(fn(own z: Vec<i64>) -> i64 { return 1 })(own v)",
    omit: "(fn(own z: Vec<i64>) -> i64 { return 1 })(v)",
    mut: "(fn(mut z: Vec<i64>) -> i64 { return 1 })(mut v)",
    dur: "(fn(mut z: Vec<i64>, w: Vec<i64>) -> i64 { return 1 })(mut v, v)",
  });
  addMode({
    id: "pipe",
    pre: freePre,
    own: "own v |> take()",
    omit: "v |> take()",
    mut: "v |> takem()",
    dur: "v |> freem(_, v)",
  });
  // mut / dur 不适用，原因见本节头注。
  addMode({
    id: "opadd",
    pre: `struct P { x: i64 }\nimpl P { @operator("+") fn add(self, own v: Vec<i64>) -> i64 { return 1 } }`,
    setup: "val p: P = P { x: 1 };",
    own: "p + own v",
    omit: "p + v",
  });
  addMode({
    id: "opidx",
    pre: `struct P { x: i64 }\nimpl P { @operator("[]") fn at(self, own v: Vec<i64>) -> i64 { return 1 } }`,
    setup: "val p: P = P { x: 1 };",
    own: "p[own v]",
    omit: "p[v]",
  });

  // 管道 mut 正例：var 可以，关键字写不出，按形参模态合成后仍应接受。
  out.push({
    id: "r11/pipe/mutok",
    src: `fn takem(mut v: Vec<i64>) -> i64 { return 1 }\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); return v |> takem() }`,
    expect: "accept",
    ret: "1",
  });

  // 管道类型：脱糖后的实参必须和直接调用同一套相容规则。f 的返回类型与被调返回类型一致，避免返回类型先把格染绿。
  const idTk = `fn id64(a: i64) -> i64 { return a }\nfn tk8(a: u8) -> u8 { return a }`;
  out.push({ id: "r11/pipe/ty/u8", src: `${idTk}\nfn f() -> u8 { return id64(300) |> tk8() }`, expect: "reject", code: "E0345" });
  out.push({ id: "r11/pipe/ty/u8direct", src: `${idTk}\nfn f() -> u8 { return tk8(id64(300)) }`, expect: "reject", code: "E0345" });
  out.push({
    id: "r11/pipe/ty/bool",
    src: `fn tb() -> bool { return true }\nfn tk(a: i64) -> i64 { return a + 1 }\nfn f() -> i64 { return tb() |> tk() }`,
    expect: "reject",
    code: "E0345",
  });
  out.push({
    id: "r11/pipe/ty/str",
    src: `fn tk(a: i64) -> i64 { return a + 1 }\nfn f() -> i64 { return "x" |> tk() }`,
    expect: "reject",
    code: "E0345",
  });
  // heap T 传给 T：compat 故意放过，归 E0216，不归 E0345（与直接调用 tk(th()) 相同）。
  out.push({
    id: "r11/pipe/ty/heap",
    src: `fn th() -> heap i64 { return new heap i64 { 1 } }\nfn tk(a: i64) -> i64 { return a + 1 }\nfn f() -> i64 { return th() |> tk() }`,
    expect: "reject",
    code: "E0216",
  });
  out.push({
    id: "r11/pipe/ty/hole",
    src: `fn tb() -> bool { return true }\nfn tk2(a: i64, b: bool) -> i64 { return a }\nfn f() -> i64 { return tb() |> tk2(_, true) }`,
    expect: "reject",
    code: "E0345",
  });
  out.push({
    id: "r11/pipe/ty/ok",
    src: `fn id64(a: i64) -> i64 { return a }\nfn f() -> i64 { return id64(1) |> id64() }`,
    expect: "accept",
    ret: "1",
  });

  // m2：泛型 impl 把 Self 写成 W<T> 不应 E0511；写 Self、写裸 P 是锁；写死 W<i32> 仍拒绝。
  const m2w = `struct W<T> { v: T }\ntrait Mk { fn mk(own a: Self) -> Self }`;
  out.push({
    id: "r11/m2/wt",
    src: `${m2w}\nimpl<T> Mk for W<T> { fn mk(own a: W<T>) -> W<T> { return a } }\nfn f() -> i64 { val n: u8 = 1; val w: W<u8> = W { v: n }; val o: W<u8> = W.mk(own w); return o.v.as<i64>() }`,
    expect: "accept",
    ret: "1",
  });
  out.push({
    id: "r11/m2/self",
    src: `${m2w}\nimpl<T> Mk for W<T> { fn mk(own a: Self) -> Self { return a } }\nfn f() -> i64 { val n: u8 = 1; val w: W<u8> = W { v: n }; val o: W<u8> = W.mk(own w); return o.v.as<i64>() }`,
    expect: "accept",
    ret: "1",
  });
  out.push({
    id: "r11/m2/p",
    src: `struct P { x: i64 }\ntrait Mk { fn mk(own a: Self) -> Self }\nimpl Mk for P { fn mk(own a: P) -> P { return a } }\nfn f() -> i64 { val p: P = P { x: 7 }; val q: P = P.mk(own p); return q.x }`,
    expect: "accept",
    ret: "7",
  });
  out.push({
    id: "r11/m2/bad",
    src: `${m2w}\nimpl<T> Mk for W<T> { fn mk(own a: W<i32>) -> W<i32> { return a } }\nfn f() -> i64 { return 1 }`,
    expect: "reject",
    code: "E0511",
  });
  // 嵌套位置同样把与 for 类型相同的写法当成 Self（sigKey 须递归，不只比根）。
  out.push({
    id: "r11/m2/nest",
    src: `struct Hold<T> { v: T }\nstruct W<T> { v: T }\ntrait Nest { fn mk(own a: Hold<Self>) -> Hold<Self> }\nimpl<T> Nest for W<T> { fn mk(own a: Hold<W<T>>) -> Hold<W<T>> { return a } }\nfn f() -> i64 { return 1 }`,
    expect: "accept",
    ret: "1",
  });

  // m3：级联诊断。forbid 命中即失败；无参歧义调用只有 E0518，用来锁住“不要把真 E0518 一起删掉”。
  out.push({
    id: "r11/m3/over",
    src: `struct P { x: i64 }\nimpl P { fn mk() -> i64 { return 1 } }\ntrait Mk { fn mk() -> i64 }\nimpl Mk for P { fn mk() -> i64 { return 2 } }\nfn f() -> i64 { return P.mk() }`,
    expect: "reject",
    code: "E0317",
    forbid: ["E0518", "E0346"],
  });
  out.push({
    id: "r11/m3/args",
    src: `struct W<T> { v: T }\nimpl W<i32> { fn z(a: W<i32>) -> i64 { return a.v.as<i64>() } }\nimpl W<u8> { fn z(a: W<u8>) -> i64 { return a.v.as<i64>() } }\nfn f() -> i64 { val w: W<i32> = W { v: 1 }; return W.z(w) }`,
    expect: "reject",
    code: "E0518",
    forbid: ["E0346"],
  });
  out.push({
    id: "r11/m3/zero",
    src: `struct W<T> { v: T }\nimpl W<i32> { fn z() -> i64 { return 1 } }\nimpl W<u8> { fn z() -> i64 { return 2 } }\nfn f() -> i64 { return W.z() }`,
    expect: "reject",
    code: "E0518",
    forbid: ["E0346"],
  });
  return out;
}

/**
 * R11-M1：实例化可达集（core/02 §3.4 第 9 条，用户 2026-11-04 裁定）。
 * 公共定义用 R10_HOOK；`c` 是 `C<[]i64>`。期望按裁定写，不照抄当前检查器。
 * 规范里的擦除入口（core/03 §3.1）能到达钩子判定的都有格；
 * 泛型形参擦除是 E0512，超 trait 写不成，这两类不加。
 */
function r11m1Cases(): R8Case[] {
  const out: R8Case[] = [];
  const hook = R10_HOOK;
  const cset = `val b: [2]i64 = [1, 2]; val c: C<[]i64> = C<[]i64> { t: b[0..2] };`;
  const i64 = `val c: C<i64> = C<i64> { t: 3 };`;
  // R1-D（2026-11-05）：这些格不再因泛型钩子实例化拒绝，改成接受。
  const rej = (id: string, src: string): void => {
    out.push({ id, src, expect: "accept", ret: "1" });
  };
  const ok = (id: string, src: string, ret = "1"): void => {
    out.push({ id, src, expect: "accept", ret });
  };
  const nest = (n: number, inner: string): string => {
    let t = inner;
    for (let i = 0; i < n; i++) t = `O<${t}>`;
    return `${t}?`;
  };
  /** n 个泛型函数 g0..g(n-1)，末级写下 W<T>。callerFirst 为假时被调方写在前面。 */
  const chain = (n: number, callerFirst: boolean): string => {
    const fns: string[] = [];
    for (let i = 0; i < n; i++) {
      const body = i === n - 1 ? `val o: W<T>? = null; return 1` : `return g${i + 1}<T>()`;
      fns.push(`fn g${i}<T>() -> i64 { ${body} }`);
    }
    const ordered = callerFirst ? fns : [...fns].reverse();
    return `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\n${ordered.join("\n")}\nfn f() -> i64 { return g0<[]i64>() }`;
  };
  const many = (n: number): string => {
    const lines: string[] = [];
    for (let i = 0; i < n; i++) lines.push(`val a${i}: O<[${i + 1}]i64>? = null;`);
    lines.push(`val w: W<[]i64>? = null;`, `return 1`);
    return `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct O<T> { x: T? }\nfn f() -> i64 {\n  ${lines.join("\n  ")}\n}`;
  };
  const mw = `fn mw<T>() -> i64 { val o: W<T>? = null; return 1 }`;
  const two = `struct W<T> { v: T }
impl<T> W<T> { pub fn drop(own self) { } }
struct C<T> { t: T }
trait Tr { fn a(self) -> i64; fn w(self) -> i64 }
impl<T> Tr for C<T> { fn a(self) -> i64 { return 1 } fn w(self) -> i64 { val o: W<T>? = null; return 1 } }`;

  // ---- 应报 E0226：擦除来源进字段 / 数组 / 返回值 / 泛型宿主，调不调用都算 ----
  rej("r11m1/field/call", `${hook}\nstruct H { d: dyn Tr }\nfn f() -> i64 { ${cset} val h: H = H { d: c }; return h.d.w() }`);
  rej("r11m1/field/idle", `${hook}\nstruct H { d: dyn Tr }\nfn f() -> i64 { ${cset} val h: H = H { d: c }; return 1 }`);
  rej("r11m1/field/copy", `${hook}\nstruct H { d: dyn Tr }\nfn f() -> i64 { ${cset} val h: H = H { d: c }; val e: dyn Tr = h.d; return e.w() }`);
  rej("r11m1/local/idle", `${hook}\nfn f() -> i64 { ${cset} val d: dyn Tr = c; return 1 }`);
  rej("r11m1/arr/call", `${hook}\nfn f() -> i64 { ${cset} val a: [1]dyn Tr = [c]; return a[0].w() }`);
  // P-25 DO-1 收窄 1（S5e）：`C<[]i64>` 是 TrivialCopy 只读形参，Place(p) ∉ Legal(ret)，擦除后返回报 E0207
  out.push({ id: "r11m1/ret/call", src: `${hook}\nfn mk(p: C<[]i64>) -> dyn Tr { return p }\nfn f() -> i64 { ${cset} val d: dyn Tr = mk(c); return d.w() }`, expect: "reject", code: "E0207" });
  rej("r11m1/host/call", `${hook}\nstruct Bx<U> { x: U }\nfn f() -> i64 { ${cset} val h: Bx<dyn Tr> = Bx<dyn Tr> { x: c }; return h.x.w() }`);
  rej("r11m1/dyn/other", `${two}\nfn f() -> i64 { ${cset} val d: dyn Tr = c; return d.a() }`);
  // 规范另列的擦除入口：赋值、枚举载荷、调用实参（不调方法）、闭包形参、元组元素。
  rej("r11m1/asg/idle", `${hook}\nfn f() -> i64 { ${cset} val z: C<i64> = C<i64> { t: 1 }; var d: dyn Tr = z; d = c; return 1 }`);
  rej("r11m1/enum/idle", `${hook}\nenum Wrap { Item(dyn Tr), No }\nfn f() -> i64 { ${cset} val w: Wrap = Wrap.Item(c); return 1 }`);
  rej("r11m1/call/idle", `${hook}\nfn g(a: dyn Tr) -> i64 { return 1 }\nfn f() -> i64 { ${cset} return g(c) }`);
  rej("r11m1/clo/idle", `${hook}\nfn f() -> i64 { ${cset} val g = fn[](a: dyn Tr) -> i64 { return 1 }; return g(c) }`);
  rej("r11m1/tup/idle", `${hook}\nfn f() -> i64 { ${cset} val t: (dyn Tr, i64) = (c, 1); return 1 }`);

  // ---- 默认体转发 Self：泛型 impl 只有调用才查；非泛型 impl 不调用也查 ----
  const defBody = `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct C<T> { t: T }\n${mw}\ntrait Tr { fn w(self) -> i64 { return mw<Self>() } }`;
  rej("r11m1/def/call", `${defBody}\nimpl<T> Tr for C<T> { }\nfn f() -> i64 { ${cset} return c.w() }`);
  ok("r11m1/def/idle", `${defBody}\nimpl<T> Tr for C<T> { }\nfn f() -> i64 { ${cset} return 1 }`);
  // §18.4 第三例：V 含 []i64。交接写“构造后 c.w()”，接收者是这个 V，不是 C。
  const vhook = `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\n${mw}\nstruct V { s: []i64 }\ntrait Tr { fn w(self) -> i64 { return mw<Self>() } }\nimpl Tr for V { }`;
  rej("r11m1/v/call", `${vhook}\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val v: V = V { s: b[0..2] }; return v.w() }`);
  rej("r11m1/v/idle", `${vhook}\nfn f() -> i64 { return 1 }`);
  ok("r11m1/v/ok", `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\n${mw}\nstruct V { s: i64 }\ntrait Tr { fn w(self) -> i64 { return mw<Self>() } }\nimpl Tr for V { }\nfn f() -> i64 { val v: V = V { s: 4 }; return v.w() }`);

  // ---- 深度、转发链、单函数类型数、多态递归 ----
  rej("r11m1/deep/w8", `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct O<T> { x: T? }\nfn f() -> i64 { val o: ${nest(8, "W<[]i64>")} = null; return 1 }`);
  ok("r11m1/deep/wi8", `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct O<T> { x: T? }\nfn f() -> i64 { val o: ${nest(8, "W<i64>")} = null; return 1 }`);
  ok("r11m1/deep/i10", `struct O<T> { x: T? }\nfn f() -> i64 { val o: ${nest(10, "i64")} = null; return 1 }`);
  // 调用方先声明：实测 9 级已报 E0226（8 轮的最后一轮还能再传给 f），10 级起才放行。9 级作锁，12 与 20 是洞。
  rej("r11m1/ch/c9", chain(9, true));
  rej("r11m1/ch/c12", chain(12, true));
  rej("r11m1/ch/c20", chain(20, true));
  rej("r11m1/ch/k3", chain(3, true));
  rej("r11m1/ch/k7", chain(7, true));
  rej("r11m1/ch/e12", chain(12, false));
  rej("r11m1/cap/n419", many(419));
  rej("r11m1/cap/n10", many(10));
  rej("r11m1/rec/arr", `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nfn r<T>(n: i64) -> i64 { val o: W<T>? = null; if n == 0 { return 1 } return r<[1]T>(n - 1) }\nfn f() -> i64 { return r<i64>(0) }`);
  rej("r11m1/rec/slice", `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nfn r<T>(n: i64) -> i64 { val o: W<T>? = null; if n == 0 { return 1 } return r<[]T>(n - 1) }\nfn f() -> i64 { return r<i64>(1) }`);
  ok("r11m1/rec/plain", `fn r<T>(n: i64) -> i64 { if n == 0 { return 1 } return r<[1]T>(n - 1) }\nfn f() -> i64 { return r<i64>(0) }`);

  // ---- 锁：不该因为“有这个值”就查泛型方法；bound 只算实际调用的方法 ----
  ok("r11m1/only/c", `${hook}\nfn f() -> i64 { ${cset} return 1 }`);
  ok("r11m1/bound/a", `${two}\nfn g<U: Tr>(x: U) -> i64 { return x.a() }\nfn f() -> i64 { ${cset} return g(c) }`);
  ok("r11m1/ok/field", `${hook}\nstruct H { d: dyn Tr }\nfn f() -> i64 { ${i64} val h: H = H { d: c }; return h.d.w() }`);
  ok("r11m1/ok/arr", `${hook}\nfn f() -> i64 { ${i64} val a: [1]dyn Tr = [c]; return a[0].w() }`);
  ok("r11m1/ok/host", `${hook}\nstruct Bx<U> { x: U }\nfn f() -> i64 { ${i64} val h: Bx<dyn Tr> = Bx<dyn Tr> { x: c }; return h.x.w() }`);
  ok("r11m1/ok/asg", `${hook}\nfn f() -> i64 { ${i64} var d: dyn Tr = c; d = c; return d.w() }`);
  ok("r11m1/ok/enum", `${hook}\nenum Wrap { Item(dyn Tr), No }\nfn f() -> i64 { ${i64} val w: Wrap = Wrap.Item(c); return 1 }`);
  ok("r11m1/ok/call", `${hook}\nfn g(a: dyn Tr) -> i64 { return 1 }\nfn f() -> i64 { ${i64} return g(c) }`);
  ok("r11m1/ok/clo", `${hook}\nfn f() -> i64 { ${i64} val g = fn[](a: dyn Tr) -> i64 { return 1 }; return g(c) }`);
  ok("r11m1/ok/tup", `${hook}\nfn f() -> i64 { ${i64} val t: (dyn Tr, i64) = (c, 1); return 1 }`);

  // ---- 锁：写死的 W<[]i64> 在哪都查，含未调用 ----
  const bare = `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }`;
  rej("r11m1/hard/fn", `${bare}\nfn hidden() -> i64 { val o: W<[]i64>? = null; return 1 }\nfn f() -> i64 { return 1 }`);
  rej("r11m1/hard/impl", `${bare}\nstruct P { x: i64 }\nimpl P { fn hidden(self) -> i64 { val o: W<[]i64>? = null; return 1 } }\nfn f() -> i64 { return 1 }`);
  rej("r11m1/hard/mw", `${bare}\n${mw}\nfn hidden() -> i64 { return mw<[]i64>() }\nfn f() -> i64 { return 1 }`);
  rej("r11m1/hard/gfn", `${bare}\nfn g<T>() -> i64 { val o: W<[]i64>? = null; return 1 }\nfn f() -> i64 { return 1 }`);
  rej("r11m1/hard/gimp", `${bare}\nstruct C<T> { t: T }\nimpl<T> C<T> { fn hidden(self) -> i64 { val o: W<[]i64>? = null; return 1 } }\nfn f() -> i64 { return 1 }`);
  rej("r11m1/hard/tdef", `${bare}\ntrait Tr { fn w(self) -> i64 { val o: W<[]i64>? = null; return 1 } }\nfn f() -> i64 { return 1 }`);
  rej("r11m1/hard/clo", `${hook}\nfn g(a: dyn Tr) -> i64 { val k = fn[a]() -> i64 { return a.w() }; return k() }\nfn f() -> i64 { ${cset} return g(c) }`);
  return out;
}

/**
 * R12（2026-11-05 裁定 R1-D / R12-B1 / R12-B2 / R2-A / R9-A）。
 * 语句临时值与同根写入报 E0202；函数值按被调表达式的类型查模态；
 * 视图擦成 heap dyn 报 E0203。
 */
function r12Cases(): R8Case[] {
  const pre = [
    "struct S { s: []i64 }",
    "trait Rd { fn r(self) -> i64 }",
    "impl Rd for S { fn r(self) -> i64 { return self.s[0] } }",
    "struct W<T> { v: T }",
    "impl<T: Rd> W<T> { pub fn drop(own self) { assert(self.v.r() == 7) } }",
    "fn kv(own v: Vec<i64>) -> void { }",
    "fn kn(own v: Vec<i64>) -> i64 { return 1 }",
    "fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(7); return a }",
    "fn mkw(s: []i64) -> W<S> { return W<S> { v: S { s: s } } }",
    "fn u(w: W<S>) -> i64 { return 1 }",
  ].join("\n");
  const a = "var a: Vec<i64> = mkv7();";
  const out: R8Case[] = [];
  const rej = (id: string, body: string, code: string): void => {
    out.push({ id, src: `${pre}\n${body}`, expect: "reject", code });
  };
  const ok = (id: string, body: string, ret = "1"): void => {
    out.push({ id, src: `${pre}\n${body}`, expect: "accept", ret });
  };
  rej("r12/tmp/own", `fn tk(w: W<S>, own v: Vec<i64>) -> i64 { return 1 }\nfn f() -> i64 { ${a} return tk(mkw(a.as_slice()), own a) }`, "E0201");
  rej("r12/tmp/mut", `fn tk(w: W<S>, mut v: Vec<i64>) -> i64 { v.clear(); return 1 }\nfn f() -> i64 { ${a} return tk(mkw(a.as_slice()), mut a) }`, "E0106");
  rej("r12/tmp/add", `fn f() -> i64 { ${a} return u(mkw(a.as_slice())) + kn(own a) }`, "E0202");
  rej("r12/tmp/asg", `fn rb(w: W<S>) -> Vec<i64> { return Vec.new() }\nfn f() -> i64 { ${a} a = rb(mkw(a.as_slice())); return 1 }`, "E0202");
  rej("r12/tmp/eat", `impl<T: Rd> W<T> { fn eat(self, own v: Vec<i64>) -> i64 { return 1 } }\nfn f() -> i64 { ${a} return mkw(a.as_slice()).eat(own a) }`, "E0202");
  rej("r12/tmp/if", `fn f() -> i64 { ${a} if u(mkw(a.as_slice())) > 0 { kv(own a) } return 1 }`, "E0202");
  rej("r12/tmp/bx", `struct Bx { w: W<S> }\nfn tb(b: Bx, own v: Vec<i64>) -> i64 { return 1 }\nfn f() -> i64 { ${a} return tb(Bx { w: mkw(a.as_slice()) }, own a) }`, "E0201");
  rej("r12/tmp/te", `fn te(own w: W<S>, own v: Vec<i64>) -> i64 { return 1 }\nfn f() -> i64 { ${a} return te(own mkw(a.as_slice()), own a) }`, "E0201");
  rej("r12/tmp/gen", `fn mkg<T: Rd>(own x: T) -> W<T> { return W<T> { v: own x } }\nfn tg<T: Rd>(w: W<T>, own v: Vec<i64>) -> i64 { return 1 }\nfn f() -> i64 { ${a} return tg(mkg(own S { s: a.as_slice() }), own a) }`, "E0202");
  rej("r12/xf/direct", `struct P3 { w: W<S>?, src: Vec<i64> }\nfn f() -> i64 { var p: P3 = P3 { w: null, src: mkv7() }; p.w = W<S> { v: S { s: p.src.as_slice() } }; return 1 }`, "E0202");
  rej("r12/xf/local", `struct P3 { w: W<S>?, src: Vec<i64> }\nfn f() -> i64 { var p: P3 = P3 { w: null, src: mkv7() }; val s: []i64 = p.src.as_slice(); p.w = W<S> { v: S { s: s } }; return 1 }`, "E0202");
  rej("r12/xf/vec", `struct P5 { ws: Vec<W<S>>, src: Vec<i64> }\nfn f() -> i64 { var p: P5 = P5 { ws: Vec.new(), src: mkv7() }; p.ws.push(own W<S> { v: S { s: p.src.as_slice() } }); return 1 }`, "E0202");
  rej("r12/xf/nest", `struct In { w: W<S>? }\nstruct P6 { i: In, src: Vec<i64> }\nfn f() -> i64 { var p: P6 = P6 { i: In { w: null }, src: mkv7() }; p.i.w = W<S> { v: S { s: p.src.as_slice() } }; return 1 }`, "E0202");
  rej("r12/xf/order", `struct P4 { src: Vec<i64>, w: W<S>? }\nfn f() -> i64 { var p: P4 = P4 { src: mkv7(), w: null }; p.w = W<S> { v: S { s: p.src.as_slice() } }; return 1 }`, "E0202");
  ok("r12/ok/bind", `fn f() -> i64 { ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; return 1 }`);
  ok("r12/ok/next", `fn f() -> i64 { ${a} val n: i64 = u(mkw(a.as_slice())); kv(own a); return n }`);
  ok("r12/ok/mutnext", `fn f() -> i64 { ${a} val n: i64 = u(mkw(a.as_slice())); a.clear(); a.push(7); return n }`);
  rej("r12/ok/nohook", `struct Nw<T> { v: T }\nfn mnw(s: []i64) -> Nw<S> { return Nw<S> { v: S { s: s } } }\nfn tn(w: Nw<S>, own v: Vec<i64>) -> i64 { return 1 }\nfn f() -> i64 { ${a} return tn(mnw(a.as_slice()), own a) }`, "E0201");
  ok("r12/ok/fwd", `fn mk(s: []i64) -> W<S> { return W<S> { v: S { s: s } } }\nfn f() -> i64 { ${a} val w: W<S> = mk(a.as_slice()); return 1 }`);
  ok("r12/ok/param", `fn g(own a: Vec<i64>) -> i64 { val w: W<S> = W<S> { v: S { s: a.as_slice() } }; return 1 }\nfn f() -> i64 { return g(own mkv7()) }`);
  ok("r12/ok/str", `struct Z { s: str }\nimpl Rd for Z { fn r(self) -> i64 { return self.s.len().as<i64>() } }\nfn f() -> i64 { var t: String = "abcdefg"; val w: W<Z> = W<Z> { v: Z { s: t.as_str() } }; return 1 }`);
  rej("r12/lock/own", `fn f() -> i64 { ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; kv(own a); return 1 }`, "E0202");
  rej("r12/lock/drop", `fn f() -> i64 { ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; drop a; return 1 }`, "E0202");
  rej("r12/lock/reasg", `fn f() -> i64 { ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; a = Vec.new(); return 1 }`, "E0202");
  rej("r12/lock/mut", `fn cl(mut v: Vec<i64>) -> i64 { return 1 }\nfn f() -> i64 { ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; return cl(mut a) }`, "E0202");
  rej("r12/lock/both", `fn g(own w: W<S>, own v: Vec<i64>) -> i64 { return 1 }\nfn f() -> i64 { ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; return g(own w, own a) }`, "E0202");
  rej("r12/lock/lit", `struct P2 { w: W<S>, a: Vec<i64> }\nfn f() -> i64 { ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; val p: P2 = P2 { w: own w, a: own a }; return 1 }`, "E0202");
  rej("r12/lock/vecfirst", `fn f() -> i64 { var xs: Vec<W<S>> = Vec.new(); ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; xs.push(own w); return 1 }`, "E0203");
  rej("r12/lock/heapret", `fn g() -> heap W<S> { ${a} val w: W<S> = W<S> { v: S { s: a.as_slice() } }; return new heap own w }\nfn f() -> i64 { return 1 }`, "E0203");
  rej("r12/lock/e22v", `struct V<T> { s: []T }\nimpl<T> V<T> { pub fn drop(own self) { } }\nfn f() -> i64 { return 1 }`, "E0226");
  rej("r12/lock/e22d", `struct D<T> { w: W<[]T> }\nimpl<T> D<T> { pub fn drop(own self) { } }\nfn f() -> i64 { return 1 }`, "E0226");
  rej("r12/lock/e22s", `struct D2 { x: S }\nimpl D2 { pub fn drop(own self) { } }\nfn f() -> i64 { return 1 }`, "E0226");
  const fr = `fn fr(own v: Vec<i64>) -> i64 { return 1 }`;
  rej("r12/b1/field2", `${fr}\nstruct Hk { k: fn(own Vec<i64>) -> i64 }\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); val h: Hk = Hk { k: fr }; val x: i64 = h.k(own v); val y: i64 = h.k(own v); return x + y }`, "E0201");
  rej("r12/b1/idx2", `${fr}\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); val h: [1]fn(own Vec<i64>) -> i64 = [fr]; val x: i64 = h[0](own v); val y: i64 = h[0](own v); return x + y }`, "E0201");
  rej("r12/b1/fieldomit", `${fr}\nstruct Hk { k: fn(own Vec<i64>) -> i64 }\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); val h: Hk = Hk { k: fr }; return h.k(v) }`, "E0211");
  rej("r12/b1/idxomit", `${fr}\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); val h: [1]fn(own Vec<i64>) -> i64 = [fr]; return h[0](v) }`, "E0211");
  rej("r12/b1/or", `${fr}\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); val h: fn(own Vec<i64>) -> i64? = null; return (h ?? fr)(v) }`, "E0211");
  rej("r12/b1/if", `${fr}\nfn g(own v: Vec<i64>) -> i64 { return 2 }\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); return (if true { g } else { fr })(v) }`, "E0211");
  rej("r12/b2/ret", `struct C<T> { t: T }\ntrait Tr { fn w(self) -> i64 }\nimpl Tr for C<[]i64> { fn w(self) -> i64 { return self.t[0] } }\nfn mk() -> heap dyn Tr { val b: [1]i64 = [5]; val c: heap C<[]i64> = new heap C<[]i64> { t: b[0..1] }; return own c }\nfn f() -> i64 { return 1 }`, "E0203");
  rej("r12/b2/new", `struct C<T> { t: T }\ntrait Tr { fn w(self) -> i64 }\nimpl Tr for C<[]i64> { fn w(self) -> i64 { return self.t[0] } }\nfn f() -> i64 { val b: [1]i64 = [5]; val c: C<[]i64> = C<[]i64> { t: b[0..1] }; val h: heap dyn Tr = new heap own c; return 1 }`, "E0203");
  ok("r12/r2/slice", `trait Tr { fn w(self) -> i64 }\nimpl Tr for []i64 { fn w(self) -> i64 { return self[0] } }\nfn f() -> i64 { val b: [2]i64 = [7, 8]; val s: []i64 = b[0..2]; val d: dyn Tr = s; return d.w() }`, "7");
  ok("r12/r2/str", `trait Tr { fn w(self) -> i64 }\nimpl Tr for str { fn w(self) -> i64 { return self.len().as<i64>() } }\nfn f() -> i64 { val d: dyn Tr = "abc"; return d.w() }`, "3");
  rej("r12/r9/bare", `fn g<T>(a: T) -> i64 { if a is some(v) { return 1 } return 0 }\nfn f() -> i64 { return g(1) }`, "E0345");
  ok("r12/r9/null", `fn g(a: i64?) -> i64 { if a is some(v) { return v } return 0 }\nfn f() -> i64 { val x: i64? = null; return g(x) }`, "0");
  ok("r12/pipe/own1", `fn o64(own a: i64) -> i64 { return a }\nfn f() -> i64 { return own 1 |> o64() }`);
  rej("r12/ap/conf", `fn idd(a: i64) -> i64 { return a }\nfn ap<T>(k: fn(T) -> i64, c: T) -> i64 { return k(c) }\nfn f() -> i64 { val c: bool = true; return ap(idd, c) }`, "E0345");
  const raw = (id: string, src: string, ret = "1"): void => {
    out.push({ id, src, expect: "accept", ret });
  };
  raw("r12/x4", `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nfn m2<T>(a: T) -> i64 { val o: W<T>? = null; return 1 }\nfn f() -> i64 { val k: fn([]i64) -> i64 = m2; val b: [2]i64 = [1, 2]; return k(b[0..2]) }`);
  raw("r12/h9", `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nstruct C<T> { t: T }\ntrait Tr { fn w(self) -> i64 }\nimpl<T> Tr for C<T> { fn w(self) -> i64 { val o: W<T>? = null; return 1 } }\nfn g<U: Tr>(a: U) -> i64 { return a.w() }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; val c: C<[]i64> = C<[]i64> { t: b[0..2] }; val k: fn(C<[]i64>) -> i64 = g; return k(c) }`);
  out.push({
    id: "r12/m1/res",
    src: `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nfn f() -> i64!W<[]i64> { return 1 }`,
    expect: "accept",
  });
  raw("r12/m1/pipe", `struct W<T> { v: T }\nimpl<T> W<T> { pub fn drop(own self) { } }\nfn m2<T>(a: T) -> i64 { val o: W<T>? = null; return 1 }\nfn f() -> i64 { val b: [2]i64 = [1, 2]; return b[0..2] |> m2() }`);
  return out;
}

/** 验收附件 295 条。拒绝只断言被拒；接受断言检查通过且 jrt 干净。 */
function r13ProbeCases(): R8Case[] {
  const text = readFileSync(join(repoRoot, "docs/tests/2026-11-05_r13_probes.cases"), "utf8");
  const out: R8Case[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/\n(?=\/\/# )/)) {
    const head = part.match(/^\/\/# (\S+) .*\| (接受|拒绝)/);
    if (head === null) continue;
    const id = `r13/${head[1]}`;
    if (seen.has(id)) throw new Error(`R13 探针 ID 重复：${id}`);
    seen.add(id);
    const src = part.slice(part.indexOf("\n") + 1).trim();
    // -C1 的 own 在 while 体里，条件临时值按补充裁定在条件求值后析构，体又 return，没有回边使用。
    if (id === "r13/-C1") {
      out.push({ id, src, expect: "accept" });
      continue;
    }
    out.push(head[2] === "接受" ? { id, src, expect: "accept" } : { id, src, expect: "reject" });
  }
  if (out.length !== 295) throw new Error(`R13 探针应为 295 条，实际 ${out.length}`);
  return out;
}

/**
 * 值形态 × 去向 × 根。期望按 R13 语义，不按当前编译器。
 *
 * 放不进去的组合：
 * - 元组 / 数组 / 枚举不是 `W`，不能当 `eat` 的接收者，也不能写入 `W<S>?` 或 `Vec<W<S>>`。
 * - `own` 形参不能再 `mut` 借出。
 * - `self` 的类型不是 `Vec`，不能整值覆写。
 * - 形参声明序只对“写入的槽是 `W<S>?`、源是后声明的 `Vec`”有意义，装进元组的值对不上这个槽。
 * 无 `drop` 的切片字段另有 3 格（`own` / `mut` 形参、`own self`）：带钩子的 `W` 和 `push` 还会被语句临时值或调用内借用挡住，形参同根规则不是唯一拒绝原因。
 */
function r13DimCases(): R8Case[] {
  const pre = [
    "struct S { s: []i64 }",
    "trait Rd { fn r(self) -> i64 }",
    "impl Rd for S { fn r(self) -> i64 { return self.s[0] } }",
    "struct W<T> { v: T }",
    "impl<T: Rd> W<T> { pub fn drop(own self) { assert(self.v.r() == 7) } }",
    "impl<T: Rd> W<T> { fn eat(self, own v: Vec<i64>) -> i64 { return 1 } }",
    "fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(7); return a }",
    "fn mkw(s: []i64) -> W<S> { return W<S> { v: S { s: s } } }",
    "fn mo(s: []i64) -> W<S>? { return null }",
    "fn rb(w: W<S>) -> Vec<i64> { return mkv7() }",
    "fn tk(w: W<S>, own v: Vec<i64>) -> i64 { return 1 }",
    "fn tkm(w: W<S>, mut v: Vec<i64>) -> i64 { v.clear(); return 1 }",
    "fn tkt(t: (W<S>, i64), own v: Vec<i64>) -> i64 { return 1 }",
    "fn tkmt(t: (W<S>, i64), mut v: Vec<i64>) -> i64 { v.clear(); return 1 }",
    "fn tka(t: [1]W<S>, own v: Vec<i64>) -> i64 { return 1 }",
    "fn tkma(t: [1]W<S>, mut v: Vec<i64>) -> i64 { v.clear(); return 1 }",
    "enum Ew { A(W<S>), B }",
    "fn tke(e: Ew, own v: Vec<i64>) -> i64 { return 1 }",
    "fn tkme(e: Ew, mut v: Vec<i64>) -> i64 { v.clear(); return 1 }",
    "struct P3 { w: W<S>?, src: Vec<i64> }",
    "struct Host { src: Vec<i64>, w: W<S>? }",
  ].join("\n");
  const p5Def = "struct P5 { ws: Vec<W<S>>, src: Vec<i64> }";
  const hostVDef = "struct HostV { src: Vec<i64>, ws: Vec<W<S>> }";
  const wForms: readonly (readonly [string, (sl: string) => string])[] = [
    ["call", (sl) => `mkw(${sl})`],
    ["struct", (sl) => `W<S> { v: S { s: ${sl} } }`],
    ["if", (sl) => `(if true { mkw(${sl}) } else { mkw(${sl}) })`],
    ["or", (sl) => `(mo(${sl}) ?? mkw(${sl}))`],
  ];
  const boxForms: readonly (readonly [string, (sl: string) => string, string, string])[] = [
    ["tuple", (sl) => `(mkw(${sl}), 1)`, "tkt", "tkmt"],
    ["array", (sl) => `[mkw(${sl})]`, "tka", "tkma"],
    ["enum", (sl) => `Ew.A(mkw(${sl}))`, "tke", "tkme"],
  ];
  const out: R8Case[] = [];
  const rej = (id: string, body: string, code: string): void => {
    out.push({ id, src: `${pre}\n${body}`, expect: "reject", code });
  };
  const ok = (id: string, body: string): void => {
    out.push({ id, src: `${pre}\n${body}`, expect: "accept", ret: "1" });
  };
  const boxCall = (fid: string): readonly [string, string] => {
    const hit = boxForms.find((b) => b[0] === fid);
    return [hit![2], hit![3]];
  };
  for (const [fid, ex] of wForms) {
    const e = ex("a.as_slice()");
    rej(`r13d/loc/${fid}/own`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); return tk(${e}, own a) }`, "E0201");
    rej(`r13d/loc/${fid}/mut`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); return tkm(${e}, mut a) }`, "E0106");
    rej(`r13d/loc/${fid}/asg`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); a = rb(${e}); return 1 }`, "E0202");
    rej(`r13d/loc/${fid}/recv`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); return (${e}).eat(own a) }`, "E0202");
    rej(`r13d/loc/${fid}/field`, `fn f() -> i64 { var p: P3 = P3 { w: null, src: mkv7() }; p.w = ${ex("p.src.as_slice()")}; return 1 }`, "E0202");
    rej(`r13d/loc/${fid}/vec`, `${p5Def}\nfn f() -> i64 { var p: P5 = P5 { ws: Vec.new(), src: mkv7() }; p.ws.push(own ${ex("p.src.as_slice()")}); return 1 }`, "E0202");
    rej(`r13d/loc/${fid}/xfer`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); val w: W<S> = ${e}; return tk(w, own a) }`, "E0202");
    rej(`r13d/loc/${fid}/bare`, `fn f() -> i64 { var p: P3 = P3 { w: null, src: mkv7() }; val w = ${ex("p.src.as_slice()")}; p.w = own w; return 1 }`, "E0202");
    rej(`r13d/own/${fid}/own`, `fn g(own a: Vec<i64>) -> i64 { return tk(${e}, own a) }\nfn f() -> i64 { return g(own mkv7()) }`, "E0201");
    rej(`r13d/own/${fid}/asg`, `fn g(own a: Vec<i64>) -> i64 { a = rb(${e}); return 1 }\nfn f() -> i64 { return g(own mkv7()) }`, "E0202");
    rej(`r13d/own/${fid}/recv`, `fn g(own a: Vec<i64>) -> i64 { return (${e}).eat(own a) }\nfn f() -> i64 { return g(own mkv7()) }`, "E0202");
    rej(`r13d/own/${fid}/field`, `fn g(own p: P3) -> i64 { p.w = ${ex("p.src.as_slice()")}; return 1 }\nfn f() -> i64 { return g(own P3 { w: null, src: mkv7() }) }`, "E0202");
    rej(`r13d/own/${fid}/vec`, `${p5Def}\nfn g(own p: P5) -> i64 { p.ws.push(own ${ex("p.src.as_slice()")}); return 1 }\nfn f() -> i64 { return g(own P5 { ws: Vec.new(), src: mkv7() }) }`, "E0202");
    rej(`r13d/own/${fid}/order`, `fn g(own w: W<S>?, own a: Vec<i64>) -> i64 { w = ${e}; return 1 }\nfn f() -> i64 { return g(own null, own mkv7()) }`, "E0203");
    ok(`r13d/own/${fid}/ordok`, `fn g(own a: Vec<i64>, own w: W<S>?) -> i64 { w = ${ex("a.as_slice()")}; return 1 }\nfn f() -> i64 { return g(own mkv7(), own null) }`);
    rej(`r13d/mut/${fid}/own`, `fn g(mut a: Vec<i64>) -> i64 { return tk(${e}, own a) }\nfn f() -> i64 { var a: Vec<i64> = mkv7(); return g(mut a) }`, "E0201");
    rej(`r13d/mut/${fid}/mut`, `fn g(mut a: Vec<i64>) -> i64 { return tkm(${e}, mut a) }\nfn f() -> i64 { var a: Vec<i64> = mkv7(); return g(mut a) }`, "E0106");
    rej(`r13d/mut/${fid}/asg`, `fn g(mut a: Vec<i64>) -> i64 { a = rb(${e}); return 1 }\nfn f() -> i64 { var a: Vec<i64> = mkv7(); return g(mut a) }`, "E0202");
    rej(`r13d/mut/${fid}/recv`, `fn g(mut a: Vec<i64>) -> i64 { return (${e}).eat(own a) }\nfn f() -> i64 { var a: Vec<i64> = mkv7(); return g(mut a) }`, "E0201");
    rej(`r13d/mut/${fid}/field`, `fn g(mut p: P3) -> i64 { p.w = ${ex("p.src.as_slice()")}; return 1 }\nfn f() -> i64 { var p: P3 = P3 { w: null, src: mkv7() }; return g(mut p) }`, "E0202");
    rej(`r13d/mut/${fid}/vec`, `${p5Def}\nfn g(mut p: P5) -> i64 { p.ws.push(own ${ex("p.src.as_slice()")}); return 1 }\nfn f() -> i64 { var p: P5 = P5 { ws: Vec.new(), src: mkv7() }; return g(mut p) }`, "E0202");
    const se = ex("self.src.as_slice()");
    rej(
      `r13d/self/${fid}/field`,
      `impl Host { fn go(mut self) -> i64 { self.w = ${se}; return 1 } }\nfn f() -> i64 { var h: Host = Host { src: mkv7(), w: null }; return h.go() }`,
      "E0202",
    );
    rej(
      `r13d/self/${fid}/vec`,
      `${hostVDef}\nimpl HostV { fn go(mut self) -> i64 { self.ws.push(own ${se}); return 1 } }\nfn f() -> i64 { var h: HostV = HostV { src: mkv7(), ws: Vec.new() }; return h.go() }`,
      "E0202",
    );
    rej(
      `r13d/self/${fid}/recv`,
      `impl Host { fn go(mut self) -> i64 { return (${se}).eat(own self.src) } }\nfn f() -> i64 { var h: Host = Host { src: mkv7(), w: null }; return h.go() }`,
      "E0201",
    );
    rej(
      `r13d/self/${fid}/own`,
      `impl Host { fn go(mut self) -> i64 { return tk(${se}, own self.src) } }\nfn f() -> i64 { var h: Host = Host { src: mkv7(), w: null }; return h.go() }`,
      "E0201",
    );
    rej(
      `r13d/self/${fid}/mut`,
      `impl Host { fn go(mut self) -> i64 { return tkm(${se}, mut self.src) } }\nfn f() -> i64 { var h: Host = Host { src: mkv7(), w: null }; return h.go() }`,
      "E0106",
    );
  }
  for (const [fid, ex] of boxForms) {
    const [ownFn, mutFn] = boxCall(fid);
    const e = ex("a.as_slice()");
    rej(`r13d/loc/${fid}/own`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); return ${ownFn}(${e}, own a) }`, "E0201");
    rej(`r13d/loc/${fid}/mut`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); return ${mutFn}(${e}, mut a) }`, "E0106");
    rej(`r13d/own/${fid}/own`, `fn g(own a: Vec<i64>) -> i64 { return ${ownFn}(${e}, own a) }\nfn f() -> i64 { return g(own mkv7()) }`, "E0201");
    rej(`r13d/mut/${fid}/own`, `fn g(mut a: Vec<i64>) -> i64 { return ${ownFn}(${e}, own a) }\nfn f() -> i64 { var a: Vec<i64> = mkv7(); return g(mut a) }`, "E0201");
    rej(`r13d/mut/${fid}/mut`, `fn g(mut a: Vec<i64>) -> i64 { return ${mutFn}(${e}, mut a) }\nfn f() -> i64 { var a: Vec<i64> = mkv7(); return g(mut a) }`, "E0106");
    const ty = fid === "tuple" ? "(W<S>, i64)" : fid === "array" ? "[1]W<S>" : "Ew";
    rej(`r13d/loc/${fid}/xfer`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); val w: ${ty} = ${e}; return ${ownFn}(w, own a) }`, "E0202");
    const se = ex("self.src.as_slice()");
    rej(
      `r13d/self/${fid}/own`,
      `impl Host { fn go(mut self) -> i64 { return ${ownFn}(${se}, own self.src) } }\nfn f() -> i64 { var h: Host = Host { src: mkv7(), w: null }; return h.go() }`,
      "E0201",
    );
  }
  // 切片没有用户 drop。own 形参写入不走 mut 去向的 E0203，同根规则是唯一拒绝。
  const pv = "struct Pv { v: []i64, src: Vec<i64> }";
  rej(
    "r13d/own/slice/field",
    `${pv}\nfn g(own p: Pv) -> i64 { p.v = p.src.as_slice(); return p.v[0] }\nfn f() -> i64 { return g(own Pv { v: mkv7().as_slice(), src: mkv7() }) }`,
    "E0202",
  );
  rej(
    "r13d/mut/slice/field",
    `${pv}\nfn g(mut p: Pv) -> i64 { p.v = p.src.as_slice(); return p.v[0] }\nfn f() -> i64 { var src: Vec<i64> = mkv7(); var p: Pv = Pv { v: src.as_slice(), src: mkv7() }; return g(mut p) }`,
    "E0202",
  );
  rej(
    "r13d/self/slice/field",
    `${pv}\nimpl Pv { fn go(own self) -> i64 { self.v = self.src.as_slice(); return self.v[0] } }\nfn f() -> i64 { return Pv { v: mkv7().as_slice(), src: mkv7() }.go() }`,
    "E0202",
  );
  return out;
}

/** 验收附件 308 条。拒绝只断言被拒；接受断言检查通过且 jrt 干净。 */
function r14ProbeCases(): R8Case[] {
  const text = readFileSync(join(repoRoot, "docs/tests/2026-11-05_r14_probes.cases"), "utf8");
  const out: R8Case[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/\n(?=\/\/# )/)) {
    const head = part.match(/^\/\/# (\S+) .*\| (接受|拒绝)/);
    if (head === null) continue;
    const id = `r14/${head[1]}`;
    if (seen.has(id)) throw new Error(`R14 探针 ID 重复：${id}`);
    seen.add(id);
    const src = part.slice(part.indexOf("\n") + 1).trim();
    out.push(head[2] === "接受" ? { id, src, expect: "accept" } : { id, src, expect: "reject" });
  }
  if (out.length !== 308) throw new Error(`R14 探针应为 308 条，实际 ${out.length}`);
  return out;
}

/**
 * 期望按 R14 裁定，不按当前编译器。
 *
 * 放不进去的组合：
 * - 不含视图字段的根没有可写的视图槽，也不能 `Vec.push` 一个视图，字段和 push 不生成。
 * - `mut self` 不是拥有值，不能整值覆写，也不能 `own self`。
 * - 数组元素必须同型。`own a` 是 `Vec`，返回 `S` 的函数又不能把切片带出函数，所以数组的 `own` / `own` 调用 / `mut` 调用不生成。合法对照是两个局部 `Vec` 的切片。
 * - `self` 做字面量的源时，整值 `own self` 会先移走接收者，和“同级字段”不是同一条，不生成。
 * - 返回位的 `dyn` 还要过逃逸，和“擦除之后再用宿主”叠在一起，不进网格（探针 T2、T14 覆盖）。
 * - 元组入口同样不生成：`own` 进 `(dyn, i64)` 的来源会被判成临时。探针 T16 覆盖。
 * - 单独 `Vec.push` 一个带局部切片的 `W` 会先报逃逸或 `E0203`，不作为同根断言的期望码。
 */
function r14DimCases(): R8Case[] {
  const pre = [
    "struct S { s: []i64 }",
    "trait Rd { fn r(self) -> i64 }",
    "impl Rd for S { fn r(self) -> i64 { return self.s[0] } }",
    "struct W<T> { v: T }",
    "impl<T: Rd> W<T> { pub fn drop(own self) { assert(self.v.r() == 7) } }",
    "fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(7); return a }",
    "fn mkw(s: []i64) -> W<S> { return W<S> { v: S { s: s } } }",
    "fn mo(s: []i64) -> W<S>? { return null }",
    "fn u(w: W<S>) -> i64 { return 1 }",
    "fn kv(own v: Vec<i64>) -> i64 { return 1 }",
    "fn sinkVo(own v: Vo) -> i64 { return 1 }",
    "fn sinkSc(own v: Sc) -> i64 { return 1 }",
    "fn sinkVv(own v: Vv) -> i64 { return 1 }",
    "fn rb(w: W<S>) -> Vec<i64> { return mkv7() }",
    "struct Pw { buf: Vec<i64>, w: W<S>? }",
    "fn pw(p: Pw) -> W<S> { return mkw(p.buf.as_slice()) }",
    "fn kpw(own p: Pw) -> i64 { return 1 }",
    "fn cl(mut v: Vec<i64>) -> i64 { v.clear(); return 1 }",
    "fn idv(own v: Vec<i64>) -> Vec<i64> { return v }",
    "struct Ps { s: []i64, o: Vec<i64> }",
    "struct Pn { s: []i64, n: i64 }",
    "struct Psw { w: W<S>, o: Vec<i64> }",
    "struct Pnw { w: W<S>, n: i64 }",
    "enum Eb { A([]i64, Vec<i64>), B }",
    "enum Ew { A(W<S>, Vec<i64>), B }",
    "enum Ebi { A([]i64, i64), B }",
    "enum Ewi { A(W<S>, i64), B }",
    "trait Tq { fn q(self) -> i64 }",
    "impl Tq for []i64 { fn q(self) -> i64 { return self[0] } }",
    "trait Tm { fn inc(mut self) -> i64 fn get(self) -> i64 }",
    "struct Vo { s: []i64 }",
    "impl Tq for Vo { fn q(self) -> i64 { return self.s[0] } }",
    "impl Tm for Vo { fn inc(mut self) -> i64 { self.s = self.s[0..0]; return 1 } fn get(self) -> i64 { return self.s.len().as<i64>() } }",
    "struct Sc { s: []i64, n: i64 }",
    "impl Tq for Sc { fn q(self) -> i64 { return self.n } }",
    "impl Tm for Sc { fn inc(mut self) -> i64 { self.n = self.n + 1; return self.n } fn get(self) -> i64 { return self.n } }",
    "struct Vv { s: []i64, o: Vec<i64> }",
    "impl Tq for Vv { fn q(self) -> i64 { return self.o[0] } }",
    "impl Tm for Vv { fn inc(mut self) -> i64 { self.o.push(8); return self.o.len().as<i64>() } fn get(self) -> i64 { return self.o[0] } }",
    "fn td(x: dyn Tq) -> i64 { return x.q() }",
    "fn bump(mut d: dyn Tm) -> i64 { return d.inc() }",
    "struct Hb { d: dyn Tq }",
    "enum Ed { A(dyn Tq), B }",
    "fn gslice(s: []i64) -> i64 { return s[0] }",
    "struct Hs { s: []i64 }",
  ].join("\n");
  const out: R8Case[] = [];
  const rej = (id: string, body: string, code?: string): void => {
    out.push({ id, src: `${pre}\n${body}`, expect: "reject", ...(code !== undefined ? { code } : {}) });
  };
  const ok = (id: string, body: string, ret?: string): void => {
    out.push({ id, src: `${pre}\n${body}`, expect: "accept", ...(ret !== undefined ? { ret } : {}) });
  };
  const forms: readonly (readonly [string, (slot: string) => string])[] = [
    ["call", (slot) => `pw(${slot})`],
    ["lit", (slot) => `W<S> { v: S { s: ${slot}.buf.as_slice() } }`],
    ["if", (slot) => `(if true { pw(${slot}) } else { pw(${slot}) })`],
    ["or", (slot) => `(mo(${slot}.buf.as_slice()) ?? pw(${slot}))`],
    ["xfer", (slot) => `pw(${slot})`],
  ];
  const roots: readonly (readonly [string, string, string])[] = [
    ["loc", "var p: Pw = Pw { buf: mkv7(), w: null };", "p"],
    ["own", "", "p"],
    ["mut", "", "p"],
    ["self", "", "self"],
  ];
  const wrap = (root: string, body: string): string => {
    if (root === "loc") return `fn f() -> i64 { ${body} }`;
    if (root === "own") return `fn g(own p: Pw) -> i64 { ${body} }\nfn f() -> i64 { return g(own Pw { buf: mkv7(), w: null }) }`;
    if (root === "mut") return `fn g(mut p: Pw) -> i64 { ${body} }\nfn f() -> i64 { var p: Pw = Pw { buf: mkv7(), w: null }; return g(mut p) }`;
    return `impl Pw { fn go(mut self) -> i64 { ${body} } }\nfn f() -> i64 { var p: Pw = Pw { buf: mkv7(), w: null }; return p.go() }`;
  };
  for (const [fid, ex] of forms) {
    for (const [rid, _pre, slot] of roots) {
      const e = ex(slot);
      const xfer = fid === "xfer";
      if (rid !== "self") {
        rej(`r14d/sr/v/${fid}/field/${rid}`, wrap(rid, `${rid === "loc" ? "var p: Pw = Pw { buf: mkv7(), w: null }; " : ""}${xfer ? `val t: W<S> = ${e}; ` : ""}${slot}.w = ${xfer ? "own t" : e}; return 1`), "E0202");
        // 推进另一条 Vec：视图来源先按逃逸/E0203 拒绝，不是同根 E0202。
        rej(`r14d/sr/v/${fid}/vec/${rid}`, wrap(rid, `${rid === "loc" ? "var p: Pw = Pw { buf: mkv7(), w: null }; var vs: Vec<W<S>> = Vec.new(); " : "var vs: Vec<W<S>> = Vec.new(); "}${xfer ? `val t: W<S> = ${e}; ` : ""}vs.push(own ${xfer ? "t" : e}); return 1`));
        rej(`r14d/sr/v/${fid}/asg/${rid}`, wrap(rid, `${rid === "loc" ? "var p: Pw = Pw { buf: mkv7(), w: null }; " : ""}${slot} = Pw { buf: rb(${xfer ? `pw(${slot})` : e}), w: null }; return 1`), "E0202");
      } else {
        rej(`r14d/sr/v/${fid}/field/self`, wrap("self", `${xfer ? `val t: W<S> = ${e}; ` : ""}self.w = ${xfer ? "own t" : e}; return 1`), "E0202");
        rej(`r14d/sr/v/${fid}/vec/self`, wrap("self", `var vs: Vec<W<S>> = Vec.new(); ${xfer ? `val t: W<S> = ${e}; ` : ""}vs.push(own ${xfer ? "t" : e}); return 1`));
      }
      if (rid === "self") {
        rej(
          `r14d/sr/v/${fid}/tmp/self`,
          `impl Pw { fn go(own self) -> i64 { return u(${e}) + kpw(own self) } }\nfn f() -> i64 { return Pw { buf: mkv7(), w: null }.go() }`,
          "E0202",
        );
      } else if (rid === "loc") {
        rej(`r14d/sr/v/${fid}/tmp/loc`, `fn f() -> i64 { var p: Pw = Pw { buf: mkv7(), w: null }; return u(${e}) + kpw(own p) }`, "E0202");
      } else if (rid === "own") {
        rej(`r14d/sr/v/${fid}/tmp/own`, `fn g(own p: Pw) -> i64 { return u(${e}) + kpw(own p) }\nfn f() -> i64 { return g(own Pw { buf: mkv7(), w: null }) }`, "E0202");
      } else {
        // mut 形参不能整值 own，先报 E0211。
        rej(`r14d/sr/v/${fid}/tmp/mut`, `fn g(mut p: Pw) -> i64 { return u(${e}) + kpw(own p) }\nfn f() -> i64 { var p: Pw = Pw { buf: mkv7(), w: null }; return g(mut p) }`);
      }
    }
    rej(`r14d/sr/n/${fid}/asg/loc`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); a = rb(${fid === "lit" ? "W<S> { v: S { s: a.as_slice() } }" : fid === "if" ? "(if true { mkw(a.as_slice()) } else { mkw(a.as_slice()) })" : fid === "or" ? "(mo(a.as_slice()) ?? mkw(a.as_slice()))" : "mkw(a.as_slice())"}); return 1 }`, "E0202");
    rej(`r14d/sr/n/${fid}/tmp/loc`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); return u(${fid === "lit" ? "W<S> { v: S { s: a.as_slice() } }" : fid === "if" ? "(if true { mkw(a.as_slice()) } else { mkw(a.as_slice()) })" : fid === "or" ? "(mo(a.as_slice()) ?? mkw(a.as_slice()))" : "mkw(a.as_slice())"}) + kv(own a) }`, "E0202");
  }
  const lits: readonly (readonly [string, (view: string, later: string) => string])[] = [
    ["struct", (view, later) => view.startsWith("W") || view.startsWith("mkw") ? `Psw { w: ${view}, o: ${later} }` : `Ps { s: ${view}, o: ${later} }`],
    ["tuple", (view, later) => `(${view}, ${later})`],
    ["array", (view, later) => `[${view}, ${later}]`],
    ["enum", (view, later) => view.startsWith("W") || view.startsWith("mkw") ? `Ew.A(${view}, ${later})` : `Eb.A(${view}, ${later})`],
  ];
  const views: readonly (readonly [string, string, string])[] = [
    ["bare", "a.as_slice()", "takeS(own a)"],
    ["nom", "mkw(a.as_slice())", "takeW(own a)"],
  ];
  for (const [lid, lex] of lits) {
    for (const [vid, bare, ownCall] of views) {
      const view = lid === "array" ? (vid === "bare" ? "S { s: a.as_slice() }" : "mkw(a.as_slice())") : (vid === "bare" ? bare : "mkw(a.as_slice())");
      const ownExpr = lid === "array" ? (vid === "bare" ? "takeS(own a)" : ownCall) : "own a";
      const ownCallExpr = lid === "array" ? (vid === "bare" ? "takeS(idv(own a))" : "takeW(idv(own a))") : "idv(own a)";
      for (const rid of ["loc", "own", "mut"] as const) {
        const slot = rid === "loc" ? "a" : "a";
        const v = view.replaceAll("a.", `${slot}.`).replaceAll("own a", `own ${slot}`).replaceAll("(a)", `(${slot})`);
        const ownE = ownExpr.replaceAll("own a", `own ${slot}`);
        const ownC = ownCallExpr.replaceAll("own a", `own ${slot}`);
        const mutE = vid === "nom" && (lid === "struct" || lid === "enum")
          ? (lid === "struct" ? `Pnw { w: mkw(${slot}.as_slice()), n: cl(mut ${slot}) }` : `Ewi.A(mkw(${slot}.as_slice()), cl(mut ${slot}))`)
          : (lid === "struct" ? `Pn { s: ${slot}.as_slice(), n: cl(mut ${slot}) }`
            : lid === "tuple" ? `(${vid === "nom" ? `mkw(${slot}.as_slice())` : `${slot}.as_slice()`}, cl(mut ${slot}))`
            : lid === "array" ? `[${vid === "nom" ? `mkw(${slot}.as_slice())` : `S { s: ${slot}.as_slice() }` }, S { s: mkv7().as_slice() }]`
            : `Ebi.A(${slot}.as_slice(), cl(mut ${slot}))`);
        const bodyOwn = `val _g = ${lex(v, ownE)}; return 1`;
        const bodyCall = `val _g = ${lex(v, ownC)}; return 1`;
        const bodyMut = `val _g = ${mutE}; return 1`;
        const wrapR = (body: string): string => {
          if (rid === "loc") return `fn f() -> i64 { var a: Vec<i64> = mkv7(); ${body} }`;
          if (rid === "own") return `fn g(own a: Vec<i64>) -> i64 { ${body} }\nfn f() -> i64 { return g(own mkv7()) }`;
          return `fn g(mut a: Vec<i64>) -> i64 { ${body} }\nfn f() -> i64 { var a: Vec<i64> = mkv7(); return g(mut a) }`;
        };
        // 数组元素必须同型。own a 是 Vec，返回 S 的函数又不能把切片带出去，所以 own / owncall / mut 都不生成。
        if (lid !== "array") {
          rej(`r14d/lit/${lid}/own/${vid}/${rid}`, wrapR(bodyOwn), "E0201");
          rej(`r14d/lit/${lid}/owncall/${vid}/${rid}`, wrapR(bodyCall), "E0201");
          rej(`r14d/lit/${lid}/mut/${vid}/${rid}`, wrapR(bodyMut), "E0106");
        }
      }
    }
  }
  // 数组的 mut 调用无法装进同型元素，改成“第二个元素是不碰 a 的值”作合法对照，避免空轴。
  ok("r14d/lit/array/mutok/bare/loc", `fn f() -> i64 { var a: Vec<i64> = mkv7(); var b: Vec<i64> = mkv7(); val g: [2]S = [S { s: a.as_slice() }, S { s: b.as_slice() }]; return g[0].s[0] }`, "7");
  const dynRec = [
    // P-25 DO-1 收窄 2（S5e）：只含视图的记录擦除后同样借宿主位置，dyn 活跃期内写、移交宿主报 E0202
    ["vo", "Vo", "Vo { s: a.as_slice() }", true],
    ["sc", "Sc", "Sc { s: a.as_slice(), n: 1 }", true],
    ["vv", "Vv", "Vv { s: a.as_slice(), o: mkv7() }", true],
  ] as const;
  // 元组入口不生成：own 进 `(dyn, i64)` 会被判成临时来源（E0207）。探针 T16 覆盖。
  const dynEntry = ["bind", "asg", "arg", "field", "enum"] as const;
  for (const [rid, _ty, expr, borrows] of dynRec) {
    for (const entry of dynEntry) {
      for (const after of ["read", "write", "own"] as const) {
        const live = entry !== "arg";
        // D114：`own` 只移交 NeedsDrop；vo / sc 是可平凡复制的记录，`sinkVo(own r)` 是复制（空操作），不动被 dyn 借着的源，接受（W0203）。
        // 只有含 Vec 的 vv（UniqueMove）的 own 才是移走被借源，报 E0202
        const reject = live && borrows && (after === "write" || (after === "own" && rid === "vv"));
        const hostRead = rid === "vo" ? "a[0]" : rid === "sc" ? "r.n" : "r.o[0]";
        const hostWrite = rid === "vo" ? "r.s = a.as_slice()[0..0]" : rid === "sc" ? "r.n = 5" : "r.o = mkv7()";
        const hostOwn = rid === "vv" ? "sinkVv(own r)" : rid === "sc" ? "sinkSc(own r)" : "sinkVo(own r)";
        const intro = entry === "bind" ? `val d: dyn Tq = r;`
          // P-25 DO-1 收窄 3（S5e）：初值先绑定再擦除，右值临时直接擦除进绑定是 E0207（不是本格要测的）
          : entry === "asg" ? `val r0: Vo = Vo { s: a.as_slice() }; var d: dyn Tq = r0; d = r;`
          : entry === "arg" ? `val n0: i64 = td(r);`
          : entry === "field" ? `val h: Hb = Hb { d: r };`
          : `val e: Ed = Ed.A(r);`;
        const readExpr = entry === "arg" ? `n0 + ${hostRead}`
          : entry === "bind" || entry === "asg" ? `d.q() + ${hostRead}`
          : hostRead;
        const tail = after === "read" ? `return ${readExpr}`
          : after === "write" ? `${hostWrite}; return 1`
          : `${hostOwn}; return 1`;
        const body = `fn f() -> i64 { var a: Vec<i64> = mkv7(); var r: ${_ty} = ${expr}; ${intro} ${tail} }`;
        const id = `r14d/dyn/${rid}/${entry}/${after}`;
        if (reject) rej(id, body, "E0202");
        else ok(id, body);
      }
    }
    ok(`r14d/dyn/${rid}/mutw/arg`, `fn f() -> i64 { var a: Vec<i64> = mkv7(); var r: ${_ty} = ${expr}; return bump(mut r) }`);
  }
  const branches: readonly (readonly [string, string])[] = [
    ["if", "if true { r } else { r }"],
    ["match", "match n { 0 -> { r } _ -> { r } }"],
    ["or", "o ?? r"],
  ];
  for (const [bid, bex] of branches) {
    const setup = `var r: [2]i64 = [1, 2]; var n: i64 = 0; val o: ([]i64)? = null;`;
    // 2026-11-06 P-25 VC-1、VC-5 第 2 类：分支汇合 `([N]T, []T)` 没有公共类型，`[N]T` 也不隐式进 `[]T` 位
    rej(`r14d/arr/${bid}/bind`, `fn f() -> i64 { ${setup} val t: []i64 = ${bex}; return t[0] }`, "E0345");
    rej(`r14d/arr/${bid}/asg`, `fn f() -> i64 { ${setup} var t: []i64 = r; t = ${bex}; return t[0] }`, "E0345");
    rej(`r14d/arr/${bid}/field`, `fn f() -> i64 { ${setup} val h: Hs = Hs { s: ${bex} }; return h.s[0] }`, "E0345");
    rej(`r14d/arr/${bid}/arg`, `fn f() -> i64 { ${setup} return gslice(${bex}) }`, "E0345");
  }
  return out;
}

/**
 * R15 S0（T-20261106-r15-s0）。期望按规范，不按当前编译器。
 *
 * 一、impl 约束（next/01 §1.5 IT-2 第 5、6 条；next/08 `E0512`、`E0515` 两行）：
 *   目标模式匹配之后再校验 impl 形参约束。匹配上但约束不满足报 `E0515`，三条路径（擦除、`<T: Tr>` 实参、方法调用）一致；
 *   目标模式不匹配，擦除报 `E0512`。
 *   去向 × 实例：去向是 7 类擦除入口里能写成局部的 6 类（绑定、赋值、实参、字段、枚举载荷、数组元素）加返回位、
 *   泛型约束实参、方法调用；实例是约束满足 / 不满足、刚性形参带约束 / 不带约束、嵌套递归（`Bo<Nw<_>>`）、类型集约束。
 *   正例断言返回值：值由选中的 impl 决定（`Nw` 加 100，`Bo` 再加 1000，`Kx` 固定 53）。
 * 二、同级字段预约（core/02 §2 第 2 条，2026-11-05：“其 `Origin` 的根”；R13 补充裁定第 1 条）：
 *   字面量种类（结构、`new heap` 结构、元组、数组、枚举元组载荷、枚举记录载荷）× 前一字段的值形态 × 后一字段的动作。
 *   这些形态在检查器里都走 `evalSiblings`（结构 / alloc、无算符 seq、arrlit、变体构造）。
 *   标量字段求值时已复制，没有 `Origin`，后面的 `own` / `mut` 不受影响；正例断言返回值能区分求值次序。
 *   带 `own` 的视图来源（`own mkn(a.as_slice())`、`own a.as_slice()`）剥掉 `own` 后照常预约 `Origin` 的根。
 *   字面量乱序（`Hd { n: 3, d: r }`）：位型按字段名查，不按下标（S0-B1 返工，3 格）。
 * 三、同级字段 × 去向为栈 `dyn`（S0 第一次验收退回 S0-B1，`sdyn/*` 60 格）：
 *   字段的 `Origin` 按去向类型计算，非视图源擦除为 `dyn` 借源位置（core/03 §3.1 第 2 条），后面同级的 `own` 报 `E0201`、
 *   `mut` 报 `E0106`，只读接受。位置 × 源 × 动作，见下方生成段的注释。
 *
 * 放不进去的组合：
 * - 返回位的栈 `dyn` 借形参或局部，正例会撞返回逃逸，只生成反例。刚性形参的返回位同理不生成。
 * - 元组字面量须标注类型（`E0311`），统一写标注；元组没有取字段的写法，元组正例只断言运行干净。
 * - 数组元素同型：`own` 根的数组格要两个元素都是 `Nw<S>`，后一个元素用 `kn(mut a, b.as_slice())` 产出。
 */
function r15s0Cases(): R8Case[] {
  const out: R8Case[] = [];
  // ---- 一、impl 约束 ----
  const preB = [
    "struct S { s: []i64 }",
    "trait Rd { fn r(self) -> i64 }",
    "impl Rd for S { fn r(self) -> i64 { return self.s[0] } }",
    "struct Bx { n: i64 }",
    "impl Rd for Bx { fn r(self) -> i64 { return self.n } }",
    "struct Nw<T> { v: T }",
    "struct Bo<T> { v: T }",
    "struct Kx<T> { v: T }",
    "trait Tq { fn q(self) -> i64 }",
    "impl Tq for i64 { fn q(self) -> i64 { return self } }",
    "impl<T: Rd> Tq for Nw<T> { fn q(self) -> i64 { return self.v.r() + 100 } }",
    "impl<T: Tq> Tq for Bo<T> { fn q(self) -> i64 { return self.v.q() + 1000 } }",
    "impl<T: i64 | u8> Tq for Kx<T> { fn q(self) -> i64 { return 53 } }",
    "fn td(x: dyn Tq) -> i64 { return x.q() }",
    "fn need<T: Tq>(x: T) -> i64 { return x.q() }",
    "struct Hb { d: dyn Tq }",
    "enum Ed { A(dyn Tq), B }",
  ].join("\n");
  // 实例：id、类型、构造、期望（null = 拒绝 E0515）
  const insts: readonly (readonly [string, string, string, string | null])[] = [
    ["sat", "Nw<Bx>", "Nw<Bx> { v: Bx { n: 7 } }", "107"],
    ["unsat", "Nw<i64>", "Nw<i64> { v: 1 }", null],
    ["nest", "Bo<Nw<Bx>>", "Bo<Nw<Bx>> { v: Nw<Bx> { v: Bx { n: 7 } } }", "1107"],
    ["nestbad", "Bo<Nw<i64>>", "Bo<Nw<i64>> { v: Nw<i64> { v: 1 } }", null],
    ["set", "Kx<i64>", "Kx<i64> { v: 3 }", "53"],
    ["setbad", "Kx<bool>", "Kx<bool> { v: true }", null],
  ];
  const sites: readonly (readonly [string, string])[] = [
    ["bind", "val d: dyn Tq = w; return d.q()"],
    ["asg", "val z: i64 = 0; var d: dyn Tq = z; d = w; return d.q()"],
    ["arg", "return td(w)"],
    ["field", "val h: Hb = Hb { d: w }; return h.d.q()"],
    ["enum", "val e: Ed = Ed.A(w); return match e { Ed.A(d) -> { d.q() } Ed.B -> { 0 } }"],
    ["arr", "val t: [1]dyn Tq = [w]; return t[0].q()"],
    ["need", "return need(w)"],
    ["method", "return w.q()"],
  ];
  for (const [iid, ty, ctor, ret] of insts) {
    for (const [sid, body] of sites) {
      const src = `${preB}\nfn f() -> i64 { val w: ${ty} = ${ctor}; ${body} }`;
      out.push(ret === null
        ? { id: `r15s0/bound/${iid}/${sid}`, src, expect: "reject", code: "E0515" }
        : { id: `r15s0/bound/${iid}/${sid}`, src, expect: "accept", ret });
    }
    if (ret === null) {
      out.push({
        id: `r15s0/bound/${iid}/ret`,
        src: `${preB}\nfn mk(w: ${ty}) -> dyn Tq { return w }\nfn f() -> i64 { val w: ${ty} = ${ctor}; return mk(w).q() }`,
        expect: "reject",
        code: "E0515",
      });
    }
  }
  // 刚性形参：外层 `U: Rd` 满足 impl 约束；不带约束的 `U` 不满足（IT-2 第 3 条）
  for (const [sid, body] of sites) {
    out.push({
      id: `r15s0/bound/rigid/${sid}`,
      src: `${preB}\nfn g<U: Rd>(w: Nw<U>) -> i64 { ${body} }\nfn f() -> i64 { return g(Nw<Bx> { v: Bx { n: 7 } }) }`,
      expect: "accept",
      ret: "107",
    });
    out.push({
      id: `r15s0/bound/rigidbad/${sid}`,
      src: `${preB}\nfn g<U>(w: Nw<U>) -> i64 { ${body} }\nfn f() -> i64 { return g(Nw<Bx> { v: Bx { n: 7 } }) }`,
      expect: "reject",
      code: "E0515",
    });
  }
  // 目标模式不匹配：擦除报 E0512（对照）
  out.push({
    id: "r15s0/bound/nomatch/bind",
    src: `${preB}\nfn f() -> i64 { val w: Bx = Bx { n: 7 }; val d: dyn Tq = w; return d.q() }`,
    expect: "reject",
    code: "E0512",
  });

  // ---- 二、同级字段预约 ----
  const preS = [
    "struct S { s: []i64 }",
    "struct Nw<T> { v: T }",
    "fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(7); return a }",
    "fn mkn(s: []i64) -> Nw<S> { return Nw<S> { v: S { s: s } } }",
    "fn kn(mut v: Vec<i64>, s: []i64) -> Nw<S> { v.clear(); return mkn(s) }",
    "fn cl3(mut v: Vec<i64>) -> i64 { v.clear(); return 3 }",
    "fn kv(own v: Vec<i64>) -> i64 { return 4 }",
    "fn inc2(mut x: i64) -> i64 { x = x + 1; return x }",
    "struct Pi { n: i64, o: Vec<i64> }",
    "struct Pi2 { n: i64, h: Pi }",
    "struct Pm { n: i64, m: i64 }",
    "struct Psn { w: Nw<S>, o: Vec<i64> }",
    "struct Pn2 { w: Nw<S>, n: i64 }",
    "struct Ps { s: []i64, o: Vec<i64> }",
    "enum Ei { A(i64, Vec<i64>), B }",
    "enum Em { A(i64, i64), B }",
    "enum Ewn { A(Nw<S>, Vec<i64>), B }",
    "enum Ewm { A(Nw<S>, i64), B }",
    "enum Er { A { n: i64, o: Vec<i64> }, B }",
    "enum Erw { A { w: Nw<S>, o: Vec<i64> }, B }",
    "enum Erm { A { w: Nw<S>, n: i64 }, B }",
    // 同级字段 × 去向为栈 dyn（S0-B1 返工）
    "trait Tq { fn q(self) -> i64 }",
    "struct P0 { x: i64 }",
    "struct Sc0 { s: []i64, n: i64 }",
    "impl Tq for P0 { fn q(self) -> i64 { return self.x } }",
    "impl Tq for Sc0 { fn q(self) -> i64 { return self.n + self.s[0] } }",
    "impl Tq for []i64 { fn q(self) -> i64 { return self[0] } }",
    "impl Tq for str { fn q(self) -> i64 { return self.len().as<i64>() } }",
    "impl Tq for i64 { fn q(self) -> i64 { return self } }",
    "struct Hd { d: dyn Tq, n: i64 }",
    "enum Etd { A(dyn Tq, i64), B }",
    "enum Erd { A { d: dyn Tq, n: i64 }, B }",
    "fn sinkP0(own p: P0) -> i64 { return 2 }",
    "fn bumpP0(mut p: P0) -> i64 { p.x = 9; return 2 }",
    "fn sinkSc0(own p: Sc0) -> i64 { return 2 }",
    "fn bumpSc0(mut p: Sc0) -> i64 { p.n = 9; return 2 }",
    "fn sinkV0(own v: Vec<i64>) -> i64 { return 2 }",
    "fn clV0(mut v: Vec<i64>) -> i64 { v.clear(); return 2 }",
    "fn sinkS0(own s: String) -> i64 { return 2 }",
    "fn mS0(mut s: String) -> i64 { s = \"zz\"; return 2 }",
    "fn odP0(own p: P0, z: dyn Tq) -> dyn Tq { return z }",
    "fn mdP0(mut p: P0, z: dyn Tq) -> dyn Tq { p.x = 9; return z }",
    "fn rdP0(p: P0, z: dyn Tq) -> dyn Tq { return z }",
    "fn odSc0(own p: Sc0, z: dyn Tq) -> dyn Tq { return z }",
    "fn mdSc0(mut p: Sc0, z: dyn Tq) -> dyn Tq { p.n = 9; return z }",
    "fn rdSc0(p: Sc0, z: dyn Tq) -> dyn Tq { return z }",
    "fn odV0(own v: Vec<i64>, z: dyn Tq) -> dyn Tq { return z }",
    "fn mdV0(mut v: Vec<i64>, z: dyn Tq) -> dyn Tq { v.clear(); return z }",
    "fn rdV0(v: Vec<i64>, z: dyn Tq) -> dyn Tq { return z }",
    "fn odS0(own s: String, z: dyn Tq) -> dyn Tq { return z }",
    "fn mdS0(mut s: String, z: dyn Tq) -> dyn Tq { s = \"zz\"; return z }",
    "fn rdS0(s: String, z: dyn Tq) -> dyn Tq { return z }",
  ].join("\n");
  const okS = (id: string, body: string, ret?: string): void => {
    out.push({ id: `r15s0/sib/${id}`, src: `${preS}\nfn f() -> i64 { ${body} }`, expect: "accept", ...(ret !== undefined ? { ret } : {}) });
  };
  const rejS = (id: string, body: string, code: string): void => {
    out.push({ id: `r15s0/sib/${id}`, src: `${preS}\nfn f() -> i64 { ${body} }`, expect: "reject", code });
  };
  const va = "var a: Vec<i64> = mkv7();";
  const vab = "var a: Vec<i64> = mkv7(); val b: Vec<i64> = mkv7();";
  // 标量字段（M1）：下标、字段、标量绑定 × own / mut
  okS("struct/idx/own", `${va} val g = Pi { n: a[0], o: own a }; return g.n`, "7");
  okS("struct/idx/mut", `${va} val g = Pm { n: a[0], m: cl3(mut a) }; return g.n * 10 + g.m`, "73");
  okS("struct/fld/own", `var q: Pi = Pi { n: 5, o: mkv7() }; val g = Pi2 { n: q.n, h: own q }; return g.n * 10 + g.h.n`, "55");
  okS("struct/var/mut", `var n: i64 = 5; val g = Pm { n: n, m: inc2(mut n) }; return g.n * 10 + g.m`, "56");
  okS("tuple/idx/own", `${va} val g: (i64, Vec<i64>) = (a[0], own a); return 1`);
  okS("tuple/var/mut", `var n: i64 = 5; val g: (i64, i64) = (n, inc2(mut n)); return n`, "6");
  okS("arr/idx/mut", `${va} val g: [2]i64 = [a[0], cl3(mut a)]; return g[0] * 10 + g[1]`, "73");
  okS("arr/var/mut", `var n: i64 = 5; val g: [2]i64 = [n, inc2(mut n)]; return g[0] * 10 + g[1]`, "56");
  okS("enum/idx/own", `${va} val g: Ei = Ei.A(a[0], own a); return match g { Ei.A(x, o) -> { x } Ei.B -> { 0 } }`, "7");
  okS("enum/var/mut", `var n: i64 = 5; val g: Em = Em.A(n, inc2(mut n)); return match g { Em.A(x, y) -> { x * 10 + y } Em.B -> { 0 } }`, "56");
  okS("erec/idx/own", `${va} val g: Er = Er.A { n: a[0], o: own a }; return match g { Er.A { n, o } -> { n } Er.B -> { 0 } }`, "7");
  okS("heap/idx/own", `${va} val h: heap Pi = new heap Pi { n: a[0], o: own a }; return h.n`, "7");
  okS("heap/idx/mut", `${va} val h: heap Pm = new heap Pm { n: a[0], m: cl3(mut a) }; return h.n * 10 + h.m`, "73");
  // 带 own 的视图来源（B3）：剥掉 own 后预约 Origin 的根
  rejS("struct/owncall/own", `${va} val g = Psn { w: own mkn(a.as_slice()), o: own a }; return g.w.v.s[0]`, "E0201");
  rejS("struct/owncall/mut", `${va} val g = Pn2 { w: own mkn(a.as_slice()), n: cl3(mut a) }; return g.w.v.s[0]`, "E0106");
  rejS("struct/owncall/owncall", `${va} val g = Pn2 { w: own mkn(a.as_slice()), n: kv(own a) }; return g.w.v.s[0]`, "E0201");
  rejS("struct/ownview/own", `${va} val g = Ps { s: own a.as_slice(), o: own a }; return g.s[0]`, "E0201");
  rejS("tuple/owncall/own", `${va} val g: (Nw<S>, Vec<i64>) = (own mkn(a.as_slice()), own a); return 1`, "E0201");
  rejS("tuple/owncall/mut", `${va} val g: (Nw<S>, i64) = (own mkn(a.as_slice()), cl3(mut a)); return 1`, "E0106");
  rejS("arr/owncall/mut", `${vab} val g: [2]Nw<S> = [own mkn(a.as_slice()), kn(mut a, b.as_slice())]; return g[0].v.s[0]`, "E0106");
  rejS("enum/owncall/own", `${va} val g: Ewn = Ewn.A(own mkn(a.as_slice()), own a); return match g { Ewn.A(w, o) -> { w.v.s[0] } Ewn.B -> { 0 } }`, "E0201");
  rejS("enum/owncall/mut", `${va} val g: Ewm = Ewm.A(own mkn(a.as_slice()), cl3(mut a)); return match g { Ewm.A(w, n) -> { w.v.s[0] } Ewm.B -> { 0 } }`, "E0106");
  rejS("erec/owncall/own", `${va} val g: Erw = Erw.A { w: own mkn(a.as_slice()), o: own a }; return 1`, "E0201");
  rejS("erec/owncall/mut", `${va} val g: Erm = Erm.A { w: own mkn(a.as_slice()), n: cl3(mut a) }; return 1`, "E0106");
  // 对照：不写 own 的同一形态（已拒绝），以及根不同的 own 调用（接受）
  rejS("struct/call/own", `${va} val g = Psn { w: mkn(a.as_slice()), o: own a }; return g.w.v.s[0]`, "E0201");
  okS("struct/owncall/other", `${vab} val g = Psn { w: own mkn(b.as_slice()), o: own a }; return g.w.v.s[0] * 10 + g.o.len().as<i64>()`, "71");
  okS("arr/owncall/other", `${vab} var c: Vec<i64> = mkv7(); val g: [2]Nw<S> = [own mkn(b.as_slice()), kn(mut c, a.as_slice())]; return g[0].v.s[0] * 10 + c.len().as<i64>()`, "70");
  okS("enum/owncall/other", `${vab} val g: Ewm = Ewm.A(own mkn(b.as_slice()), cl3(mut a)); return match g { Ewm.A(w, n) -> { w.v.s[0] * 10 + n } Ewm.B -> { 0 } }`, "73");
  // 字面量乱序：位型按字段名查（S0-B1 返工）。合法，起点版本按下标错位误报 E0207
  okS("struct/order/dyn", `var r: P0 = P0 { x: 1 }; val h: Hd = Hd { n: 3, d: r }; return h.d.q() * 10 + h.n`, "13");
  rejS("struct/order/dynwrite", `var r: P0 = P0 { x: 1 }; val h: Hd = Hd { n: 3, d: r }; r = P0 { x: 2 }; return h.d.q()`, "E0202");
  okS("struct/order/mutfirst", `var r: P0 = P0 { x: 1 }; val h: Hd = Hd { n: bumpP0(mut r), d: r }; return h.d.q() * 10 + h.n`, "92");

  // ---- 三、同级字段 × 去向为栈 dyn（S0-B1 返工）----
  // 字段的 Origin 按去向类型计算：非视图源擦除为 dyn 借源位置（core/03 §3.1 第 2 条），后面同级的 own / mut 命中。
  // 位置：结构字段、元组、数组元素、枚举元组载荷、枚举记录载荷。`new heap` 字段不能放栈 dyn（E0203），不生成。
  // 源：非视图记录 P0、含视图记录 Sc0、切片、str；动作作用在源的宿主上（记录本身；切片和 str 的底层 Vec / String）。
  // 数组元素同型，后一个元素用 `<宿主动作>(…, z) -> dyn Tq` 透传一个与宿主无关的 dyn。元组没有取字段的写法，只读格断言返回 1。
  const srcs: readonly (readonly [string, string, string, string, string, string, string, number])[] = [
    // id, 宿主类型, 准备, 源表达式, own 动作, mut 动作, 只读动作, 只读格 d.q() 的值
    ["rec", "P0", "var h: P0 = P0 { x: 1 };", "h", "sinkP0(own h)", "bumpP0(mut h)", "h.x", 1],
    ["sc", "Sc0", "var a: Vec<i64> = mkv7(); var h: Sc0 = Sc0 { s: a.as_slice(), n: 1 };", "h", "sinkSc0(own h)", "bumpSc0(mut h)", "h.n", 8],
    ["slice", "Vec<i64>", "var h: Vec<i64> = mkv7(); val s: []i64 = h.as_slice();", "s", "sinkV0(own h)", "clV0(mut h)", "h[0]", 7],
    ["str", "String", "var h: String = \"abc\"; val s: str = h.as_str();", "s", "sinkS0(own h)", "mS0(mut h)", "h.len().as<i64>()", 3],
  ];
  const readVal: Record<string, number> = { rec: 1, sc: 1, slice: 7, str: 3 };
  for (const [sid, hty, setup, src, actOwn, actMut, actRead, qv] of srcs) {
    for (const [aid, act] of [["own", actOwn], ["mut", actMut], ["read", actRead]] as const) {
      // D114：rec（P0）、sc（Sc0）是可平凡复制的记录，`sinkP0(own h)` 是复制（空操作、W0203），不动被 dyn 借着的源，接受且 own 动作的值是 2；
      // slice / str 的宿主是 Vec / String（NeedsDrop），own 仍是移走被借源，报 E0201
      const ownIsCopy = aid === "own" && (sid === "rec" || sid === "sc");
      const code = ownIsCopy ? null : aid === "own" ? "E0201" : aid === "mut" ? "E0106" : null;
      const two = ownIsCopy ? `${qv * 10 + 2}` : `${qv * 10 + readVal[sid]!}`;
      const cell = (pos: string, body: string, ret: string): void => {
        const id = `sdyn/${pos}/${sid}/${aid}`;
        if (code === null) okS(id, `${setup} ${body}`, ret);
        else rejS(id, `${setup} ${body}`, code);
      };
      cell("struct", `val g: Hd = Hd { d: ${src}, n: ${act} }; return g.d.q() * 10 + g.n`, two);
      cell("tuple", `val g: (dyn Tq, i64) = (${src}, ${act}); return 1`, "1");
      const arrAct = aid === "own" ? `od${hty === "Vec<i64>" ? "V0" : hty === "String" ? "S0" : hty}(own h, z)`
        : aid === "mut" ? `md${hty === "Vec<i64>" ? "V0" : hty === "String" ? "S0" : hty}(mut h, z)`
        : `rd${hty === "Vec<i64>" ? "V0" : hty === "String" ? "S0" : hty}(h, z)`;
      cell("arr", `val k: i64 = 4; val z: dyn Tq = k; val g: [2]dyn Tq = [${src}, ${arrAct}]; return g[0].q() * 10 + g[1].q()`, `${qv * 10 + 4}`);
      cell("enumt", `val g: Etd = Etd.A(${src}, ${act}); return match g { Etd.A(d, n) -> { d.q() * 10 + n } Etd.B -> { 0 } }`, two);
      cell("enumr", `val g: Erd = Erd.A { d: ${src}, n: ${act} }; return match g { Erd.A { d, n } -> { d.q() * 10 + n } Erd.B -> { 0 } }`, two);
    }
  }
  return out;
}

/**
 * R15 S2：P-25 §6.1 组 1 的 22 例（取消视图隐式构造，VC-1～VC-5）。
 * 期望照抄 P-25 §6.1“落地后（检查器）”一栏；接受格的返回值由显式转换决定（7），能区分对错。
 */
function r15s2Cases(): R8Case[] {
  const out: R8Case[] = [];
  const ok = (id: string, src: string, ret: string): void => { out.push({ id: `p25g1/${id}`, src, expect: "accept", ret }); };
  const rej = (id: string, src: string, code: string): void => { out.push({ id: `p25g1/${id}`, src, expect: "reject", code }); };
  const tq = "trait Tq { fn q(self) -> i64 }\nimpl Tq for []i64 { fn q(self) -> i64 { return self[0] } }";
  rej("N1", "fn f() -> i64 { val a: [2]i64 = [7, 2]; val s: []i64 = a; return s[0] }", "E0345");
  ok("P1", "fn f() -> i64 { val a: [2]i64 = [7, 2]; val s: []i64 = a.as_slice(); return s.len() + s[0] - 2 }", "7");
  rej("N2", "fn bad() -> []i64 { val a: [2]i64 = [7, 2]; return a.as_slice() }\nfn f() -> i64 { return bad()[0] }", "E0207");
  rej("N3", "fn f() -> i64 { var a: [2]i64 = [7, 2]; val s: []i64 = a.as_slice(); a = [9, 9]; return s[0] }", "E0202");
  const ts = "fn take_slice(s: []i64) -> i64 { return s[0] }";
  rej("N4", `${ts}\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); v.push(7); return take_slice(v) }`, "E0345");
  ok("P2", `${ts}\nfn f() -> i64 { var v: Vec<i64> = Vec.new(); v.push(7); return take_slice(v.as_slice()) }`, "7");
  const tstr = "fn take_str(s: str) -> i64 { return s.len() }";
  rej("N5", `${tstr}\nfn f() -> i64 { val s: String = String.from_str("abcdefg"); return take_str(s) }`, "E0345");
  ok("P3", `${tstr}\nfn f() -> i64 { val s: String = String.from_str("abcdefg"); return take_str(s.as_str()) }`, "7");
  rej("N6", `fn g(s: str) -> i64 { val x: String = s; return x.len() }\nfn f() -> i64 { return g("abcdefg") }`, "E0345");
  ok("P4", `fn g(s: str) -> i64 { val x: String = String.from_str(s); return x.len() }\nfn f() -> i64 { return g("abcdefg") }`, "7");
  ok("P5", `fn f() -> i64 { val a: str = "abc"; val b: String = "abcd"; return a.len() + b.len() }`, "7");
  rej("N7", `fn g(s: str) -> i64 { val o: String = String.from_str("abc"); if o == s { return 7 } return 0 }\nfn f() -> i64 { return g("abc") }`, "E0345");
  ok("P6", `fn g(s: str) -> i64 { val o: String = String.from_str("abc"); if o == "abc" && s == "abc" { return 7 } return 0 }\nfn f() -> i64 { return g("abc") }`, "7");
  rej("N8", `fn g(c: bool, sv: str) -> i64 { val o: String = String.from_str("abc"); val x: str = if c { o } else { sv }; return x.len() }\nfn f() -> i64 { return g(true, "zz") }`, "E0345");
  rej("N9", "fn g(c: bool, sl: []i64) -> i64 { val arr: [2]i64 = [7, 2]; val x: []i64 = if c { arr } else { sl }; return x[0] }\nfn f() -> i64 { val b: [1]i64 = [3]; return g(true, b[0..1]) }", "E0345");
  ok("P7", `fn g(c: bool, sv: str) -> i64 { val s2: String = String.from_str("hello"); val j1: str = if c { "a" } else { sv }; val j2: String = if c { "a" } else { s2 }; return j1.len() + j2.len() }\nfn f() -> i64 { return g(false, "zz") }`, "7");
  rej("N10", "fn g<T>(s: []T) -> i64 { return s.len() }\nfn f() -> i64 { val a: [2]i64 = [7, 2]; return g(a) }", "E0345");
  ok("P8", "fn g<T>(s: []T) -> i64 { return s.len() }\nfn f() -> i64 { val a: [2]i64 = [7, 2]; return g(a.as_slice()) + 5 }", "7");
  rej("N11a", "fn f() -> i64 { val s: []i64 = [7, 2]; return s[0] }", "E0345");
  rej("N11b", "fn g(s: []i64) -> i64 { return s[0] }\nfn f() -> i64 { return g([7, 2]) }", "E0345");
  rej("N12", `${tq}\nfn f() -> i64 { val a: [2]i64 = [7, 2]; return a.q() }`, "E0339");
  rej("N13", `${tq}\nfn f() -> i64 { val a: [2]i64 = [7, 2]; val d: dyn Tq = a; return d.q() }`, "E0512");
  // P39-1/P39-2 + D395 补行（InlineBuf 无 Eq/Ord、切片无 for own、InlineBuf P39-2 for own 正例、D395 sizeof trait impl 正例）
  rej("P39_N1", "fn f() -> i64 { val a: InlineBuf<i64, 4> = InlineBuf.new(); val b: InlineBuf<i64, 4> = InlineBuf.new(); if a == b { return 1 } return 0 }", "E0339");
  rej("P39_N2", "fn f() -> i64 { val a: InlineBuf<i64, 4> = InlineBuf.new(); val b: InlineBuf<i64, 4> = InlineBuf.new(); if a < b { return 1 } return 0 }", "E0339");
  rej("P39_N3", "struct Plain { x: i64 }\nfn f() -> i64 { val b = Plain { x: 1 }; for own x in own b { return x } return 0 }", "E0345");
  ok("P39_P2", "fn f() -> i64 { var b: InlineBuf<i64, 4> = InlineBuf.new(); b.push(1); for own x in own b { return x } return 0 }", "1");
  ok("P39_P1", "trait Tsz { fn sz(self) -> i64 }\nstruct CB<T: NonView, const N: isize> { v: Vec<T> }\nimpl<T: NonView> Tsz for CB<T, 4> { pub fn sz(self) -> i64 { return 7 } }\nfn f() -> i64 { val b: CB<i64, (sizeof<i32>().as<isize>())> = CB { v: Vec.new() }; return b.sz() }", "7");
  return out;
}

function r8MatrixCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  for (const c of [...R8_CASES, ...R9_CASES, ...R10_CASES, ...r9LayoutCases(), ...r11Cases(), ...r11m1Cases(), ...r12Cases(), ...r13ProbeCases(), ...r13DimCases(), ...r14ProbeCases(), ...r14DimCases(), ...r15s0Cases(), ...r15s2Cases()]) {
    out.push({
      cell: { id: c.id, source: c.src, expect: c.expect, expectCode: c.code, expectRet: c.ret, expectOutcome: c.outcome, fresh: c.fresh, forbid: c.forbid },
      unit: unitOf(`type/${c.id}`, c.src),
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
    `fn mo() -> i64? { return null }`,
    `fn mb() -> bool { return true }`,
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
    // S2.1b-4 第 5 步：原写 `val q = 300`（无标注）按规范本身就是 E0311 + E0312（字面量在无标注绑定处没有类型约束，
    // core/01 §1.1、next/00 §2.1），到不了 E0313；E0313 只管字面量。标注 `i64` 后它是 i64 值，进 `u8` 位是 E0345，不是范围错误，
    // 所以这一格只断言“必须拒绝”，不再要求 E0313
    { name: "rebind", pre: [`val q: i64 = 300`], e: `q`, provable: null },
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
  // S2.1b 阶段复验条件项（复验报告 §3.2）：E0337 的可空、结果、bool 三个分支此前没有任何格或语料守着，撤回不报
  const optForms: { name: string; pre: string[]; e: string }[] = [
    { name: "bind_ann", pre: [`val o: i64? = null`], e: `o` },
    { name: "fn_call", pre: [], e: `mo()` },
    { name: "clo_call", pre: [`val c = fn[]() -> i64? { return null }`], e: `c()` },
  ];
  for (const fo of optForms) add("E0337_opt", fo.name, body(fo.pre, `match ${fo.e} { some(v) -> { } }`), "E0337");
  const resForms: { name: string; pre: string[]; e: string }[] = [
    { name: "fn_call", pre: [], e: `e300()` },
    { name: "clo_call", pre: [`val c = fn[]() -> i64 ! E1 { raise E1.X }`], e: `c()` },
  ];
  for (const fo of resForms) add("E0337_res", fo.name, body(fo.pre, `match ${fo.e} { ok(v) -> { } }`), "E0337");
  const boolForms: { name: string; pre: string[]; e: string }[] = [
    { name: "bind_ann", pre: [`val b: bool = n > 0`], e: `b` },
    { name: "cmp", pre: [], e: `(n > 0)` },
    { name: "fn_call", pre: [], e: `mb()` },
  ];
  for (const fo of boolForms) add("E0337_bool", fo.name, body(fo.pre, `match ${fo.e} { true -> { } }`), "E0337");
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
    body([`var v = [2](i64?) { fill: 1 }`], `if v[0] != null { val t: i64 = v[0] }`),
    "E0345",
  );
  return out;
}

// ---- `?.` 去糖矩阵（S2.2-2 第 1 批 `D96`，返工 T-20261114-s2-2-2-batch1-rework） ----------------
//
// 不变式：左侧静态类型是 `T ! E` 的 `?.`，在它被定型或检查之前已经去糖，且去糖出来的传播一定过通道相容检查。
// 维度：位置（11）× 当前函数返回类型（6）× 形态（字段 / 方法 / 链 / 括号链）× 来源（`T ! EA`、`T!`）。
// 期望：通道相容的零诊断、运行结果可区分（正常路径与出错路径都断言）；没有通道或不相容的报 E0345；任何一格都不得出现 E0351 / E0348。
// 观察量：g(v, mut acc) 的返回值与 acc.n（语句位置里 `X;` 之后才 `acc.n += 1`，出错路径不增）；f 把正常路径返回值 p、
// 出错路径返回值 q（catch -9）和 acc.n 编成一个数。

interface OcRet { readonly id: string; readonly ret: string; /** 有错误通道 */ readonly chan: "none" | "EA" | "EB" | "any"; readonly value: boolean }
const OC_RETS: readonly OcRet[] = [
  { id: "plain", ret: ` -> i64`, chan: "none", value: true },
  { id: "unit", ret: ``, chan: "none", value: false },
  { id: "void_EA", ret: ` -> void ! EA`, chan: "EA", value: false },
  { id: "i64_EA", ret: ` -> i64 ! EA`, chan: "EA", value: true },
  { id: "i64_EB", ret: ` -> i64 ! EB`, chan: "EB", value: true },
  { id: "i64_any", ret: ` -> i64!`, chan: "any", value: true },
];

/** 来源 `T ! EA`（src=ea）能否进当前通道；`T!`（src=any）只能进 `i64!`（AnyError 不收窄） */
function ocCompat(src: "ea" | "any", ch: OcRet["chan"]): boolean {
  return src === "ea" ? ch === "EA" || ch === "any" : ch === "any";
}

interface OcForm { readonly id: string; readonly src: "ea" | "any"; /** v 的函数 → 表达式文本 */ readonly x: (v: string) => string; /** v=3 时的值 */ readonly val: number; readonly chain: boolean }

function ocForms(): OcForm[] {
  const out: OcForm[] = [];
  for (const [sid, mkf] of [["ea", "mk"], ["any", "mka"]] as const) {
    out.push({ id: `${sid}_f`, src: sid, x: (v) => `${mkf}(${v})?.x`, val: 3, chain: false });
    out.push({ id: `${sid}_m`, src: sid, x: (v) => `${mkf}(${v})?.m()`, val: 30, chain: false });
  }
  // 链（来源 `T ! EA`）：每个 again() 把 x 加 1；括号写法与不加括号等价
  out.push({ id: "c2_f", src: "ea", x: (v) => `mk(${v})?.again()?.x`, val: 4, chain: true });
  out.push({ id: "c2_m", src: "ea", x: (v) => `mk(${v})?.again()?.m()`, val: 40, chain: true });
  out.push({ id: "c3_f", src: "ea", x: (v) => `mk(${v})?.again()?.again()?.x`, val: 5, chain: true });
  out.push({ id: "c3_m", src: "ea", x: (v) => `mk(${v})?.again()?.again()?.m()`, val: 50, chain: true });
  out.push({ id: "p2_f", src: "ea", x: (v) => `((mk(${v})?).again()?).x`, val: 4, chain: true });
  out.push({ id: "p2_m", src: "ea", x: (v) => `((mk(${v})?).again()?).m()`, val: 40, chain: true });
  out.push({ id: "p3_f", src: "ea", x: (v) => `(((mk(${v})?).again()?).again()?).x`, val: 5, chain: true });
  out.push({ id: "p3_m", src: "ea", x: (v) => `(((mk(${v})?).again()?).again()?).m()`, val: 50, chain: true });
  return out;
}

interface OcPos {
  readonly id: string;
  /** 是否需要有值的返回类型 */
  readonly needValue: boolean;
  /** 渲染函数体；x 是表达式文本（v 为形参名），value=当前返回类型有值 */
  readonly body: (x: (v: string) => string, value: boolean, chan: boolean) => string[];
  /** 正常路径返回值（value=true 时）：null 表示 x 的值本身 */
  readonly rv: number | null;
  /** 正常路径 acc.n 的增量 */
  readonly incs: number;
}

const OC_POS: readonly OcPos[] = [
  { id: "stmt", needValue: false, rv: 7, incs: 1, body: (x, val) => [`${x("v")};`, `acc.n = acc.n + 1`, ...(val ? [`return 7`] : [])] },
  { id: "stmt_if", needValue: false, rv: 7, incs: 1, body: (x, val) => [`if v > -5 { ${x("v")}; }`, `acc.n = acc.n + 1`, ...(val ? [`return 7`] : [])] },
  { id: "stmt_while", needValue: false, rv: 7, incs: 1, body: (x, val) => [`var i: i64 = 0`, `while i < 1 { ${x("v")}; i = i + 1 }`, `acc.n = acc.n + 1`, ...(val ? [`return 7`] : [])] },
  { id: "stmt_match", needValue: false, rv: 7, incs: 1, body: (x, val) => [`match v { _ -> { ${x("v")}; } }`, `acc.n = acc.n + 1`, ...(val ? [`return 7`] : [])] },
  // 闭包体：闭包有自己的返回类型（与外层同一通道），外层把它的结果带出去
  {
    id: "stmt_closure", needValue: false, rv: 7, incs: 1,
    body: (x, val, chan) => {
      const cret = val ? ` -> i64` : ` -> void`;
      return [
        `val c = fn[](w: i64)${cret}@@CH@@ { ${x("w")}; ${val ? "return 7 " : ""}}`,
        val ? `val r: i64 = c(v)${chan ? "?" : ""}` : `c(v)${chan ? "?" : ""}`,
        `acc.n = acc.n + 1`,
        ...(val ? [`return r`] : []),
      ];
    },
  },
  { id: "tail", needValue: true, rv: null, incs: 0, body: (x) => [`val r: i64 = if v > -5 { ${x("v")} } else { 0 }`, `return r`] },
  { id: "return", needValue: true, rv: null, incs: 0, body: (x) => [`return ${x("v")}`] },
  { id: "arg", needValue: false, rv: null, incs: 1, body: (x, val) => [`val r: i64 = id(${x("v")})`, `acc.n = acc.n + 1`, ...(val ? [`return r`] : [])] },
  { id: "bind", needValue: false, rv: null, incs: 1, body: (x, val) => [`val r: i64 = ${x("v")}`, `acc.n = acc.n + 1`, ...(val ? [`return r`] : [])] },
  { id: "assign", needValue: false, rv: null, incs: 1, body: (x, val) => [`var r: i64 = 0`, `r = ${x("v")}`, `acc.n = acc.n + 1`, ...(val ? [`return r`] : [])] },
  { id: "cond", needValue: false, rv: 7, incs: 1, body: (x, val) => [`if ${x("v")} > 0 { acc.n = acc.n + 1 }`, ...(val ? [`return 7`] : [])] },
];

function optChainCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const prelude = [
    `struct S { x: i64, t: String }`,
    `struct Acc { n: i64 }`,
    `error EA { X(i64) }`,
    `error EB { Y(i64) }`,
    `impl S {`,
    `  fn m(self) -> i64 { return self.x * 10 }`,
    `  fn again(self) -> S ! EA { return S { x: self.x + 1, t: "b".to_string() } }`,
    `}`,
    `fn id(a: i64) -> i64 { return a }`,
    `fn mk(v: i64) -> S ! EA {`,
    `  if v < 0 { raise EA.X(v) }`,
    `  return S { x: v, t: "a".to_string() }`,
    `}`,
    `fn mka(v: i64) -> S! {`,
    `  if v < 0 { raise EA.X(v) }`,
    `  return S { x: v, t: "a".to_string() }`,
    `}`,
  ];
  for (const form of ocForms()) {
    for (const pos of OC_POS) {
      for (const r of OC_RETS) {
        if (pos.needValue && !r.value) continue;
        // 链与括号链只配 EA 通道的几种返回类型，避免组合爆炸（链的位置覆盖由 return / stmt 两个位置完成）
        if (form.chain && !["stmt", "return", "arg", "stmt_closure"].includes(pos.id)) continue;
        const compat = ocCompat(form.src, r.chan);
        const chanText = r.chan === "none" ? "" : r.chan === "any" ? "!" : ` ! ${r.chan}`;
        const lines = pos.body(form.x, r.value, r.chan !== "none").map((l) => l.replace("@@CH@@", chanText.startsWith(" !") ? chanText : chanText === "!" ? "!" : ""));
        const g = [`fn g(v: i64, mut acc: Acc)${r.ret} {`, ...lines.map((l) => `  ${l}`), `}`];
        const id = `OC/${form.id}/${pos.id}/${r.id}`;
        if (!compat) {
          const text = [...prelude, ...g].join("\n");
          out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0345", forbid: ["E0351", "E0348"] }, unit: unitOf(`rule/${id}`, text) });
          continue;
        }
        const rv = pos.rv ?? form.val;
        const f = r.value
          ? [
              `fn f() -> i64 {`,
              `  var a = Acc { n: 0 }`,
              `  val p: i64 = g(3, mut a) catch -9`,
              `  val q: i64 = g(-1, mut a) catch -9`,
              `  return p * 10000 + a.n * 100 + (q + 50)`,
              `}`,
            ]
          : [
              `fn f() -> i64 {`,
              `  var a = Acc { n: 0 }`,
              `  g(3, mut a) catch {}`,
              `  g(-1, mut a) catch {}`,
              `  return a.n`,
              `}`,
            ];
        const expectRet = r.value ? String(rv * 10000 + pos.incs * 100 + 41) : String(pos.incs);
        const text = [...prelude, ...g, ...f].join("\n");
        out.push({ cell: { id, source: text, expect: "accept", expectRet, forbid: ["E0351", "E0348", "E0345"] }, unit: unitOf(`rule/${id}`, text) });
      }
    }
  }
  // 链中段通道不相容：`mk(v)?.toB()?.x` 里 `toB` 的通道是 EB，进 `! EA` 报 E0345（括号写法同判）
  const mid = (x: string): { cell: Cell; unit: Unit } => {
    const text = [...prelude, `impl S { fn toB(self) -> S ! EB { return S { x: self.x, t: "c".to_string() } } }`, `fn g(v: i64) -> i64 ! EA { return ${x} }`].join("\n");
    const id = `OC/mid_${x.includes("(mk(v)?)") ? "paren" : "plain"}`;
    return { cell: { id, source: text, expect: "reject", expectCode: "E0345", forbid: ["E0351", "E0348"] }, unit: unitOf(`rule/${id}`, text) };
  };
  out.push(mid(`mk(v)?.toB()?.x`), mid(`((mk(v)?).toB()?).x`));
  return out;
}


// ---- 围栏 guard 逃逸与根对象冲突矩阵（`S2.2-2` 第 2 批返工：`E0227` 按值的来源判；围栏 guard 存活期内根对象的 `E0202`） ----------------
//
// 不变式 1：`rcheck` 围栏里产生的 guard，以及任何装着它的值，不能到达围栏之外——不能 `return`，不能写进围栏外已存在的位置，不能经 `own` 实参交给被调函数。
// 维度：guard 来源（具名绑定 / 直接取值进 `borrow T` 位置 / 易主后的绑定）× 载体（裸 guard / 结构体 / 元组 / 枚举 / 定长数组 /
// 结构体里的元组 / 捕获它的闭包）× 流出点（return / 赋给围栏外的参数 / 赋给围栏外参数的字段 / `if` 表达式臂值再流出 / `own` 实参交给自由函数 / `own` 实参交给容器 push）。
// 每格期望 `E0227`，且不得只有 `W0201`（`W0201` 可被 `@safe` 压掉，所以不算拦住）：forbid `W0201`。
// 不变式 2：围栏 guard 存活期内，对清单根对象（或它的持有前缀 / 内部）做 `own` 移交、`drop`、整体覆写、内部覆写、`mut` 实参、`mut self` 方法都是 `E0202`。
// 维度：操作 × 根的形态（形参 / 局部 / 字段路径 `rcheck(s)` 里取 `s.f[i]`）。对照正例（只读使用、不相交的另一个清单对象、围栏外、guard 已 drop / 已结束）
// 需要 jrt 之外的 `rcheck` 支持，进语料（`E0202-P13`），不进本矩阵（本矩阵的接受格要 jrt 干净）。

function fenceCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const prelude = [
    `struct T { v: i64 }`,
    `struct Hold { slot: borrow T }`,
    `enum Eg { A(borrow T), B }`,
    `struct Deep { p: (i64, borrow T) }`,
  ];
  interface Src { id: string; pre: string[]; gv: string; named: boolean }
  const srcs: Src[] = [
    { id: "named", pre: [`val g: borrow T = v[i]`], gv: `own g`, named: true },
    { id: "direct", pre: [], gv: `v[i]`, named: false },
    { id: "moved", pre: [`val g0: borrow T = v[i]`, `val g: borrow T = own g0`], gv: `own g`, named: true },
  ];
  interface Car { id: string; ty: string; mk: (gv: string, named: boolean) => string | null }
  const cars: Car[] = [
    { id: "bare", ty: `borrow T`, mk: (gv) => gv },
    { id: "struct", ty: `Hold`, mk: (gv) => `Hold { slot: ${gv} }` },
    { id: "tuple", ty: `(i64, borrow T)`, mk: (gv) => `(1, ${gv})` },
    { id: "enum", ty: `Eg`, mk: (gv) => `Eg.A(${gv})` },
    { id: "array", ty: `[1]borrow T`, mk: (gv) => `[${gv}]` },
    { id: "nested", ty: `Deep`, mk: (gv) => `Deep { p: (1, ${gv}) }` },
    { id: "closure", ty: `fn() -> i64`, mk: (_gv, named) => (named ? `fn[g]() -> i64 { return g.v }` : null) },
  ];
  for (const sr of srcs) {
    for (const c of cars) {
      const e = c.mk(sr.gv, sr.named);
      if (e === null) continue;
      const sink = `fn sink(own x: ${c.ty}) -> void {}`;
      const exits: { id: string; params: string; ret: string; stmts: string[]; extra?: string[] }[] = [
        { id: "return", params: ``, ret: c.ty, stmts: [`return ${e}`] },
        { id: "assign", params: `, mut out: ${c.ty}`, ret: `void`, stmts: [`out = ${e}`] },
        { id: "assign_field", params: `, mut w: W`, ret: `void`, stmts: [`w.c = ${e}`], extra: [`struct W { c: ${c.ty} }`] },
        { id: "if_value", params: `, mut out: ${c.ty}, k: bool`, ret: `void`, stmts: [`out = if k { ${e} } else { ${e} }`] },
        { id: "own_arg", params: ``, ret: `void`, stmts: [`sink(own ${e.replace(/^own /, "")})`], extra: [sink] },
        { id: "own_push", params: `, mut acc: Vec<${c.ty}>`, ret: `void`, stmts: [`acc.push(own ${e.replace(/^own /, "")})`] },
      ];
      for (const ex of exits) {
        if (ex.id === "own_arg" && !sr.named) continue; // `own` 实参需要一个可易主的值：直接取值的位置不是 own 值
        if (ex.id === "own_push" && !sr.named) continue;
        const lines = [...prelude, ...(ex.extra ?? []), `fn f(v: Vec<T>, i: i64${ex.params}) -> ${ex.ret} {`, `  rcheck(v) {`, ...sr.pre.map((l) => `    ${l}`), ...ex.stmts.map((l) => `    ${l}`), `  }`, ...(ex.ret === "void" ? [] : [`  raise_unreachable()`]), `}`];
        // 非 void 返回：围栏之后要有一条合法出口，用 `fn` 外的 unreachable 占位会引入别的错误——改成围栏里 return 后不再需要出口：
        const text = ex.ret === "void"
          ? lines.join("\n")
          : [...prelude, ...(ex.extra ?? []), `fn f(v: Vec<T>, i: i64${ex.params}) -> ${ex.ret} {`, `  rcheck(v) {`, ...sr.pre.map((l) => `    ${l}`), ...ex.stmts.map((l) => `    ${l}`), `  }`, `}`].join("\n");
        const id = `FG/${sr.id}/${c.id}/${ex.id}`;
        out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0227", forbid: ["W0201"] }, unit: unitOf(`rule/${id}`, text) });
      }
    }
  }
  // 嵌套围栏：内层 guard 写进外层围栏里的位置（内层围栏之外）
  for (const sr of srcs.filter((x) => x.named)) {
    const text = [...prelude, `fn f(v: Vec<T>, w: Vec<T>, i: i64, mut out: Hold) -> void {`, `  rcheck(v) {`, `    rcheck(w) {`, ...sr.pre.map((l) => `      ${l.replace(/v\[i\]/, "w[i]")}`), `      out = Hold { slot: ${sr.gv} }`, `    }`, `  }`, `}`].join("\n");
    const id = `FG/${sr.id}/nested_fence`;
    out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0227", forbid: ["W0201"] }, unit: unitOf(`rule/${id}`, text) });
  }
  // 根对象冲突：存活的围栏 guard 之后做冲突操作
  interface Root { id: string; params: string; open: string; guard: string; ops: { id: string; stmt: string; extra?: string[] }[] }
  const cOps = (r: string, inner: string): { id: string; stmt: string; extra?: string[] }[] => [
    { id: "own", stmt: `consume(own ${r})`, extra: [`fn consume(own x: ${r === "v" ? "Vec<T>" : "S"}) -> void {}`] },
    { id: "drop", stmt: `drop ${r}` },
    { id: "assign_whole", stmt: `${r} = ${r === "v" ? "Vec.new()" : "other"}` },
    { id: "mut_arg", stmt: `grow(mut ${r})`, extra: [`fn grow(mut x: ${r === "v" ? "Vec<T>" : "S"}) -> void {}`] },
    ...(r === "v" ? [{ id: "mut_self", stmt: `v.clear()` }, { id: "mut_self_push", stmt: `v.push(T { v: 1 })` }, { id: "assign_index", stmt: `v[0] = T { v: 2 }` }] : [{ id: "assign_inner", stmt: `${inner} = Vec.new()` }]),
  ];
  const roots: Root[] = [
    { id: "param", params: `own v: Vec<T>, i: i64`, open: `rcheck(v)`, guard: `val g: borrow T = v[i]`, ops: cOps("v", "") },
    { id: "local", params: `i: i64`, open: `rcheck(v)`, guard: `val g: borrow T = v[i]`, ops: cOps("v", "") },
    { id: "field", params: `own s: S, own other: S, i: i64`, open: `rcheck(s)`, guard: `val g: borrow T = s.f[i]`, ops: cOps("s", "s.f") },
  ];
  for (const r of roots) {
    for (const op of r.ops) {
      const decl = r.id === "local" ? [`  var v: Vec<T> = Vec.new()`] : [];
      const text = [
        `struct T { v: i64 }`,
        `struct S { f: Vec<T> }`,
        ...(op.extra ?? []),
        `fn f(${r.params}) -> i64 {`,
        ...decl,
        `  ${r.open} {`,
        `    ${r.guard}`,
        `    ${op.stmt}`,
        `    return g.v`,
        `  }`,
        `}`,
      ].join("\n");
      const id = `FG/root/${r.id}/${op.id}`;
      out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0202" }, unit: unitOf(`rule/${id}`, text) });
    }
  }
  return out;
}

// ---- 作用域矩阵（`D105`：闭包 / 块里的绑定不得写进外层 env） ----------------------------------------------
//
// 不变式：闭包的捕获名、形参、体内一切绑定，以及 else 块 / guard 的 else 块 / 无绑定名的 catch 体 / mask 块里的绑定，只在各自体内可见；
// 检查完它们，外层每个名字的类型与检查前相同。外层 `val s: i64 = 1`，内层同名 `s` 取 `String`（或 `N`）：
// 外层之后写 `val k: i64 = s + 1` 必须接受并算出正确值，写 `val k: String = s` 必须报 E0345。
// 维度：绑定来源（闭包形参 / 捕获重命名 / 体内 val、var / for / match 模式 / 内层闭包形参）× 闭包体形态（块体、标返回类型的箭头体、
// 未标返回类型的箭头体）× 闭包所在位置（绑定初值、实参、同一次调用里闭包之后的实参、结构字面量字段）× 外层使用点
// （闭包之后的语句、之后的另一个闭包里、同一表达式里靠后的实参）；块作用域另有 else / guard-else / catch 体 / mask 块 × 两种使用，
// 以及 while / if-then / match 臂 / for 的回归格。

interface ScCl { readonly id: string; readonly text: string; /** 闭包的函数类型家族：0=无参，S=String 形参，N=N 形参 */ readonly fam: "0" | "S" | "N" }

function scopeCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const prelude = [
    `struct N { y: i64 }`,
    `struct H0 { f: fn() -> i64 }`,
    `struct HS { f: fn(String) -> i64 }`,
    `struct HN { f: fn(N) -> i64 }`,
    `error EA { X(i64) }`,
    `fn mkv(v: i64) -> i64 ! EA { return v }`,
    `fn ap0(g: fn() -> i64, n: i64) -> i64 { return n + 10 }`,
    `fn apS(g: fn(String) -> i64, n: i64) -> i64 { return n + 10 }`,
    `fn apN(g: fn(N) -> i64, n: i64) -> i64 { return n + 10 }`,
  ];
  const cls: ScCl[] = [
    { id: "param_blk", text: `fn[](s: String) -> i64 { return 7 }`, fam: "S" },
    { id: "param_arrow", text: `fn[](s: String) -> i64 => 7`, fam: "S" },
    { id: "param_arrow_noret", text: `fn[](s: N) => s.y`, fam: "N" },
    { id: "cap_rename", text: `fn[s = q]() -> i64 { return 7 }`, fam: "0" },
    { id: "body_val", text: `fn[]() -> i64 { val s: String = "x"; return 7 }`, fam: "0" },
    { id: "body_var", text: `fn[]() -> i64 { var s: String = "x"; return 7 }`, fam: "0" },
    { id: "body_for", text: `fn[]() -> i64 { val b = [2]String { fill: "a" }; for s in b { }; return 7 }`, fam: "0" },
    { id: "body_match", text: `fn[]() -> i64 { val o: String? = null; match o { some(s) -> { } null -> { } }; return 7 }`, fam: "0" },
    { id: "inner_closure", text: `fn[]() -> i64 { val g = fn[](s: String) -> i64 { return 1 }; return 7 }`, fam: "0" },
  ];
  const typeOf = (f: ScCl["fam"]): string => (f === "0" ? "fn() -> i64" : f === "S" ? "fn(String) -> i64" : "fn(N) -> i64");
  const apOf = (f: ScCl["fam"]): string => (f === "0" ? "ap0" : f === "S" ? "apS" : "apN");
  const hOf = (f: ScCl["fam"]): string => (f === "0" ? "H0" : f === "S" ? "HS" : "HN");
  const poses: { id: string; line: (c: ScCl) => string; r: (c: ScCl) => number }[] = [
    { id: "bind", line: (c) => (c.id === "param_arrow_noret" ? `val c: ${typeOf(c.fam)} = ${c.text}` : `val c = ${c.text}`), r: () => 0 },
    { id: "arg", line: (c) => `val r: i64 = ${apOf(c.fam)}(${c.text}, 0)`, r: () => 10 },
    { id: "arg_later", line: (c) => `val r: i64 = ${apOf(c.fam)}(${c.text}, s)`, r: () => 11 },
    { id: "field", line: (c) => `val h = ${hOf(c.fam)} { f: ${c.text} }`, r: () => 0 },
  ];
  const uses: { id: string; valid: boolean; line: string }[] = [
    { id: "after", valid: true, line: `val k: i64 = s + 1` },
    { id: "after_bad", valid: false, line: `val k: String = s` },
    { id: "later_closure", valid: true, line: `val d = fn[s]() -> i64 { return s + 1 }` },
  ];
  const add = (id: string, lines: string[], valid: boolean, ret: number): void => {
    const text = [...prelude, `fn f() -> i64 {`, ...lines.map((l) => `  ${l}`), `}`].join("\n");
    if (valid) out.push({ cell: { id, source: text, expect: "accept", expectRet: String(ret), forbid: ["E0345", "E0348", "E0347"] }, unit: unitOf(`rule/${id}`, text) });
    else out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0345" }, unit: unitOf(`rule/${id}`, text) });
  };
  for (const c of cls) {
    for (const p of poses) {
      // 没有形参、不依赖外层 s 的闭包放进“实参、同一次调用里靠后的 s”照样要判对；唯一不可表达的是 noret 箭头体放字段（HN 家族已覆盖）
      for (const u of uses) {
        const rv = p.r(c);
        const lines = [`val s: i64 = 1`, `val q: String = "x"`, `val b: i64 = s`, p.line(c)];
        if (p.id.startsWith("arg") && !p.line(c).includes("val r")) lines.push(`val r: i64 = 0`);
        if (!p.id.startsWith("arg")) lines.push(`val r: i64 = 0`);
        lines.push(u.line);
        lines.push(u.valid ? `return s + 1 + r` : `return 0`);
        add(`SC/${c.id}/${p.id}/${u.id}`, lines, u.valid, 2 + rv);
      }
    }
  }
  // 块作用域：内层 `val s: String`，外层 s: i64
  const blocks: { id: string; pre: string[]; stmt: string }[] = [
    { id: "if_else", pre: [`val c: bool = true`], stmt: `if c { val a: i64 = 0 } else { val s: String = "x" }` },
    { id: "if_else_value", pre: [`val c: bool = true`], stmt: `val t: i64 = if c { 1 } else { val s: String = "x"; 2 }` },
    { id: "guard_else", pre: [`val c: bool = true`], stmt: `guard c else { val s: String = "x"; return 0 }` },
    { id: "catch_body", pre: [], stmt: `val t: i64 = mkv(1) catch { val s: String = "x"; 0 }` },
    { id: "mask_block", pre: [], stmt: `mask [IO] { val s: String = "x" }` },
    { id: "while_body", pre: [`var i: i64 = 0`], stmt: `while i < 1 { val s: String = "x"; i = i + 1 }` },
    { id: "if_then", pre: [`val c: bool = true`], stmt: `if c { val s: String = "x" }` },
    { id: "match_arm", pre: [`val m: i64 = 0`], stmt: `match m { 0 -> { val s: String = "x" } _ -> { } }` },
    { id: "for_body", pre: [`val b = [2]String { fill: "a" }`], stmt: `for e in b { val s: String = "x" }` },
    { id: "for_bind", pre: [`val b = [2]String { fill: "a" }`], stmt: `for s in b { }` },
  ];
  for (const b of blocks) {
    for (const u of [uses[0]!, uses[1]!, uses[2]!]) {
      const lines = [`val s: i64 = 1`, ...b.pre, b.stmt, u.line, u.valid ? `return s + 1` : `return 0`];
      add(`SC/blk_${b.id}/${u.id}`, lines, u.valid, 2);
    }
  }
  return out;
}

// ---- S2.2-4：句柄与借用形态（next/05；P-20；S2.2 计划 §3 第 1 项） --------------------------------------------
//
// 三个矩阵各加一族格，期望都由规范条文推出（不照抄检查器行为）：
//   E27（`GV/`）  局部主柄派生的 guard 逃出主柄所在作用域（P20-R5，next/05 §3.5 第 5 条）：必须被拒（E0202）
//   E28（`HT/`、`CMP/`） 主柄 / 弱柄 / guard / 值 / 可空主柄之间的转换（没有隐式转换，next/05 §2.3 / S2.2-1）；
//                        组合类型 × 比较运算符（next/01 §1.2 第 1、2 条，台账 D144）
//   E29（`HL/`、`FP/`、`HF/`） 主柄位置锁（next/05 §3.5 第 1～4 条：E0202）与锁解除后的对照正例；围栏对照正例
//                        （next/05 §3.2 / §6 条件 4：只读使用、另一个清单对象、围栏外、guard 已 drop、围栏已结束——`rcheck` 能执行了，
//                        进本矩阵，接受格要 jrt 干净）；`E0326`、`E0335` 的格

const H_PRELUDE = [
  `struct T { v: i64 }`,
  `struct P { owner: handle(own) T }`,
  `fn consume(own x: handle(own) T) -> void {}`,
  `fn consumeP(own x: P) -> void {}`,
];

/** 驱动只看 f 的返回值：带 `! HandleError` 的被测函数改名 gw，外包一个不可失败的 f（`catch` 兜底 0） */
function wrapFallible(lines: string[]): string[] {
  const i = lines.findIndex((l) => l.startsWith("fn f(") && l.includes("! HandleError"));
  if (i < 0) return lines;
  const out = [...lines];
  out[i] = out[i]!.replace("fn f(", "fn gw(");
  out.push(`fn f() -> i64 { return gw() catch { 0 } }`);
  return out;
}

/** E29：主柄位置锁（reject E0202）与锁解除后的对照（accept，jrt 干净，返回值断言） */
function handleRuleCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const guards: { id: string; line: string; use: string }[] = [
    { id: "read", line: `val g: borrow T = o.get()?`, use: `g.v` },
    { id: "write", line: `val g: borrow(mut) T = o.get_mut()?`, use: `g.v` },
  ];
  interface Root { id: string; head: string; setup: string[]; path: string; ops: { id: string; stmt: string }[] }
  const roots: Root[] = [
    {
      id: "local", head: `fn f() -> i64 ! HandleError {`, setup: [`var o: handle(own) T = new handle T { v: 1 }`], path: `o`,
      ops: [{ id: "drop", stmt: `drop o` }, { id: "own", stmt: `consume(own o)` }, { id: "assign", stmt: `o = new handle T { v: 2 }` }],
    },
    {
      id: "param", head: `fn f(own o: handle(own) T) -> i64 ! HandleError {`, setup: [], path: `o`,
      ops: [{ id: "drop", stmt: `drop o` }, { id: "own", stmt: `consume(own o)` }, { id: "assign", stmt: `o = new handle T { v: 2 }` }],
    },
    {
      id: "field", head: `fn f(own p: P) -> i64 ! HandleError {`, setup: [], path: `p.owner`,
      ops: [{ id: "own_prefix", stmt: `consumeP(own p)` }, { id: "own_field", stmt: `consume(own p.owner)` }, { id: "assign", stmt: `p.owner = new handle T { v: 2 }` }],
    },
  ];
  const emit = (id: string, lines: string[], expect: "reject" | "accept", ret?: string): void => {
    const text = [...H_PRELUDE, ...(expect === "accept" ? wrapFallible(lines) : lines)].join("\n");
    out.push({
      cell: expect === "reject" ? { id, source: text, expect, expectCode: "E0202" } : { id, source: text, expect, expectRet: ret, forbid: ["E0202", "E0345", "E0348", "E0347"] },
      unit: unitOf(`rule/${id}`, text),
    });
  };
  for (const r of roots) {
    for (const g of guards) {
      const gline = g.line.replace(/\bo\b/, r.path);
      for (const op of r.ops) {
        // 锁存活期内的 drop / own 移交 / 覆写：E0202
        emit(`HL/lock/${r.id}/${g.id}/${op.id}`, [r.head, ...r.setup.map((l) => `  ${l}`), `  ${gline}`, `  ${op.stmt}`, `  return ${g.use}`, `}`], "reject");
      }
    }
  }
  // 锁解除后的对照正例（只有局部根能由驱动合成）：guard 先 drop，再做同样的操作；返回 guard 取出的值
  for (const g of guards) {
    for (const op of roots[0]!.ops) {
      emit(`HL/unlock/local/${g.id}/${op.id}`, [
        `fn f() -> i64 ! HandleError {`, `  var o: handle(own) T = new handle T { v: 1 }`, `  var n: i64 = 0`, `  ${g.line}`, `  n = ${g.use}`, `  drop g`, `  ${op.stmt}`, `  return n`, `}`,
      ], "accept", "1");
    }
  }
  // 另一个主柄不受锁：锁住 o 时对 o2 的 drop / own / 覆写合法
  emit(`HL/other_root/drop`, [
    `fn f() -> i64 ! HandleError {`, `  var o: handle(own) T = new handle T { v: 1 }`, `  var o2: handle(own) T = new handle T { v: 5 }`, `  val g: borrow T = o.get()?`, `  drop o2`, `  return g.v`, `}`,
  ], "accept", "1");
  // 动态下标不加锁（next/05 §3.5 第 6 条）：v[i].get()? 之后 v.clear() 合法，走 §2.2 的 Deferred；guard 仍读到完好的对象
  emit(`HL/dynamic_index/clear`, [
    `fn f() -> i64 ! HandleError {`, `  var v: Vec<handle(own) T> = Vec.new()`, `  v.push(new handle T { v: 7 })`, `  val g: borrow T = v[0].get()?`, `  v.clear()`, `  return g.v`, `}`,
  ], "accept", "7");
  // 声明在主柄之前的 guard 槽比主柄长寿：赋值报 E0202（next/05 §3.5 第 4 条）
  // 台账 D152 ②：外层 guard 槽由另一个更早的主柄初始化（`borrow T?` 不是合法类型），再赋以较晚声明的主柄派生的 guard
  emit(`HL/outlives/assign`, [
    `fn f() -> i64 ! HandleError {`, `  val o0: handle(own) T = new handle T { v: 2 }`, `  var g: borrow T = o0.get()?`, `  val o: handle(own) T = new handle T { v: 1 }`, `  val n: borrow T = o.get()?`, `  g = own n`, `  return 0`, `}`,
  ], "reject");
  // P20-R5：局部主柄的 guard 经 return / 块尾逃出，主柄先析构：E0202（next/05 §3.5 第 5 条）
  const r5: { id: string; body: string[] }[] = [
    { id: "return_get", body: [`  val o: handle(own) T = new handle T { v: 1 }`, `  return o.get()?`] },
    { id: "return_named", body: [`  val o: handle(own) T = new handle T { v: 1 }`, `  val g: borrow T = o.get()?`, `  return g`] },
    { id: "return_weak_chain", body: [`  val o: handle(own) T = new handle T { v: 1 }`, `  return o.weak().get()?`] },
    { id: "block_tail", body: [`  val o: handle(own) T = new handle T { v: 1 }`, `  val k: bool = true`, `  if k { return o.get()? }`, `  return o.get()?`] },
  ];
  for (const c of r5) emit(`HL/r5/${c.id}`, [`fn f() -> borrow T ! HandleError {`, ...c.body, `}`], "reject");
  return out;
}

/** E29：`rcheck` 围栏对照正例（接受格要 jrt 干净）与 `E0326`、`E0335` 的格 */
function handleFenceRuleCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const pre = [`struct T { v: i64 }`, `fn mk() -> Vec<T> {`, `  var v: Vec<T> = Vec.new()`, `  v.push(T { v: 4 })`, `  v.push(T { v: 5 })`, `  return v`, `}`];
  const acc = (id: string, lines: string[], ret: string): void => {
    const text = [...pre, ...lines].join("\n");
    out.push({ cell: { id, source: text, expect: "accept", expectRet: ret, forbid: ["E0202", "E0227", "E0326", "E0345", "E0347", "E0348"] }, unit: unitOf(`rule/${id}`, text) });
  };
  const rej = (id: string, lines: string[], code: string): void => {
    const text = [...pre, ...lines].join("\n");
    out.push({ cell: { id, source: text, expect: "reject", expectCode: code }, unit: unitOf(`rule/${id}`, text) });
  };
  acc(`FP/readonly_use`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  rcheck(v) {`, `    val g: borrow T = v[0]`, `    return g.v + v.len()`, `  }`, `}`], "6");
  acc(`FP/other_list`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var w: Vec<T> = mk()`, `  var n: i64 = 0`, `  rcheck(v, w) {`, `    val g: borrow T = v[0]`, `    n = g.v`, `  }`, `  w.clear()`, `  return n`, `}`], "4");
  acc(`FP/other_list_inside`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var w: Vec<T> = mk()`, `  var n: i64 = 0`, `  rcheck(v) {`, `    val g: borrow T = v[0]`, `    n = g.v`, `    w.clear()`, `  }`, `  return n`, `}`], "4");
  acc(`FP/after_fence`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var n: i64 = 0`, `  rcheck(v) {`, `    val g: borrow T = v[0]`, `    n = g.v`, `  }`, `  v.clear()`, `  return n`, `}`], "4");
  acc(`FP/after_drop_clear`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var n: i64 = 0`, `  rcheck(v) {`, `    val g: borrow T = v[0]`, `    n = g.v`, `    drop g`, `    v.clear()`, `  }`, `  return n`, `}`], "4");
  acc(`FP/after_drop_own`, [`fn consume(own x: Vec<T>) -> void {}`, `fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var n: i64 = 0`, `  rcheck(v) {`, `    val g: borrow T = v[1]`, `    n = g.v`, `    drop g`, `    consume(own v)`, `  }`, `  return n`, `}`], "5");
  acc(`FP/after_drop_assign`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var n: i64 = 0`, `  rcheck(v) {`, `    val g: borrow T = v[0]`, `    n = g.v`, `    drop g`, `    v = Vec.new()`, `  }`, `  return n`, `}`], "4");
  acc(`FP/exit_return`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  rcheck(v) {`, `    val g: borrow T = v[1]`, `    return g.v`, `  }`, `}`], "5");
  acc(`FP/exit_break`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var n: i64 = 0`, `  var i: i64 = 0`, `  while i < 3 {`, `    i = i + 1`, `    rcheck(v) {`, `      val g: borrow T = v[0]`, `      n = n + g.v`, `      if i == 2 { break }`, `    }`, `  }`, `  v.clear()`, `  return n`, `}`], "8");
  acc(`FP/two_roots`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var w: Vec<T> = mk()`, `  var n: i64 = 0`, `  rcheck(v, w) {`, `    val a: borrow T = v[0]`, `    val b: borrow T = w[1]`, `    n = a.v + b.v`, `  }`, `  return n`, `}`], "9");
  acc(`FP/nested_same_root`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  var n: i64 = 0`, `  rcheck(v) {`, `    val g: borrow T = v[0]`, `    n = g.v`, `    rcheck(v) {`, `      val h: borrow T = v[1]`, `      n = n + h.v`, `      drop g`, `    }`, `  }`, `  v.clear()`, `  return n`, `}`], "9");
  // E0326：围栏只产生读借用，borrow(mut) 位报 E0326
  rej(`HF/e0326/bare`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  rcheck(v) {`, `    val g: borrow(mut) T = v[0]`, `    return 1`, `  }`, `}`], "E0326");
  rej(`HF/e0326/tuple`, [`fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  rcheck(v) {`, `    val t: (i64, borrow(mut) T) = (1, v[0])`, `    return 1`, `  }`, `}`], "E0326");
  // E0335：guard 进句柄载荷（非树宿主）
  const hp = [`struct Cache { g: borrow T }`];
  rej(`HF/e0335/handle_payload_fence`, [...hp, `fn f() -> i64 {`, `  var v: Vec<T> = mk()`, `  rcheck(v) {`, `    val g: borrow T = v[0]`, `    val c: handle(own) Cache = new handle Cache { g: own g }`, `    return 1`, `  }`, `}`], "E0335");
  rej(`HF/e0335/handle_payload_main`, [...hp, `fn f() -> i64 ! HandleError {`, `  val o: handle(own) T = new handle T { v: 1 }`, `  val g: borrow T = o.get()?`, `  val c: handle(own) Cache = new handle Cache { g: own g }`, `  return 1`, `}`], "E0335");
  return out;
}

/** E27：局部主柄派生的 guard 逃出主柄所在作用域（必须被拒，E0202）——与视图逃逸同法：来源 × 中转 × 去向里 next/05 §3.5 第 5 条有明文的那几格 */
function handleViewCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const pre = [`struct T { v: i64 }`];
  const srcs: { id: string; lines: string[]; e: string }[] = [
    { id: "get", lines: [`val o: handle(own) T = new handle T { v: 1 }`], e: `o.get()?` },
    { id: "get_mut", lines: [`val o: handle(own) T = new handle T { v: 1 }`], e: `o.get_mut()?` },
    { id: "weak_chain", lines: [`val o: handle(own) T = new handle T { v: 1 }`], e: `o.weak().get()?` },
    { id: "named", lines: [`val o: handle(own) T = new handle T { v: 1 }`, `val g: borrow T = o.get()?`], e: `g` },
  ];
  for (const sr of srcs) {
    const ret = sr.id === "get_mut" ? `borrow(mut) T` : `borrow T`;
    const bodies: { id: string; stmts: string[] }[] = [
      { id: "return", stmts: [`return ${sr.e}`] },
      { id: "if_return", stmts: [`val k: bool = true`, `if k { return ${sr.e} }`, `return ${sr.e}`] },
    ];
    for (const b of bodies) {
      const text = [...pre, `fn f() -> ${ret} ! HandleError {`, ...sr.lines.map((l) => `  ${l}`), ...b.stmts.map((l) => `  ${l}`), `}`].join("\n");
      const id = `GV/${sr.id}/${b.id}`;
      out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0202" }, unit: unitOf(`view/${id}`, text) });
    }
  }
  // 中转：guard 装进载体再逃出（next/05 §3.5 第 5 条对“guard 经 return 逃出”不分裸值或载体；E0202 或 E0227 之一必须拦下）
  const carriers: { id: string; ty: string; decl: string[]; wrap: (g: string) => string }[] = [
    { id: "struct", ty: `Hold`, decl: [`struct Hold { slot: borrow T }`], wrap: (g) => `Hold { slot: ${g} }` },
    { id: "tuple", ty: `(i64, borrow T)`, decl: [], wrap: (g) => `(1, ${g})` },
    { id: "enum", ty: `Eg`, decl: [`enum Eg { A(borrow T), B }`], wrap: (g) => `Eg.A(${g})` },
    { id: "array", ty: `[1]borrow T`, decl: [], wrap: (g) => `[${g}]` },
  ];
  for (const c of carriers) {
    for (const sr of srcs.filter((x) => x.id === "named")) {
      const text = [...pre, ...c.decl, `fn f() -> ${c.ty} ! HandleError {`, ...sr.lines.map((l) => `  ${l}`), `  return ${c.wrap(`own ${sr.e}`)}`, `}`].join("\n");
      const id = `GV/carrier/${c.id}/return`;
      out.push({ cell: { id, source: text, expect: "reject" }, unit: unitOf(`view/${id}`, text) });
    }
  }
  // 去向：存进外层位置（形参 / 字段）——局部主柄先于外层位置析构，guard 不许存活到出口
  const dests: { id: string; params: string; stmt: string; decl: string[] }[] = [
    // 台账 D152 ②：去向用合法类型——guard 没有可空形式（`borrow T?` 报 E0304），改成定长数组元素 / 结构体字段 `borrow T`，经 `mut` 形参写入
    { id: "param_mut", params: `mut a: [1]borrow T`, stmt: `a[0] = own g`, decl: [] },
    { id: "field_mut", params: `mut w: W`, stmt: `w.slot = own g`, decl: [`struct W { slot: borrow T }`] },
  ];
  for (const d of dests) {
    const text = [...pre, ...d.decl, `fn f(${d.params}) -> void ! HandleError {`, `  val o: handle(own) T = new handle T { v: 1 }`, `  val g: borrow T = o.get()?`, `  ${d.stmt}`, `}`].join("\n");
    const id = `GV/dest/${d.id}`;
    out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0202" }, unit: unitOf(`view/${id}`, text) });
  }
  return out;
}

/** E28：主柄 / 弱柄 / guard / 值 / 可空主柄之间的转换格——没有隐式转换：同型接受（unique 类型写 own），异型 E0345 */
function handleTypeCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  interface Ty { id: string; ty: string; mk: string[]; src: string; unique: boolean; read: boolean }
  const tys: Ty[] = [
    { id: "main", ty: `handle(own) T`, mk: [`var o: handle(own) T = new handle T { v: 1 }`], src: `o`, unique: true, read: false },
    { id: "weak", ty: `handle T`, mk: [`val o0: handle(own) T = new handle T { v: 1 }`, `val w: handle T = o0.weak()`], src: `w`, unique: false, read: false },
    { id: "guard", ty: `borrow T`, mk: [`val o1: handle(own) T = new handle T { v: 1 }`, `val g: borrow T = o1.get()?`], src: `g`, unique: true, read: true },
    { id: "guard_mut", ty: `borrow(mut) T`, mk: [`val o2: handle(own) T = new handle T { v: 1 }`, `val gm: borrow(mut) T = o2.get_mut()?`], src: `gm`, unique: true, read: true },
    { id: "value", ty: `T`, mk: [`val s: T = T { v: 1 }`], src: `s`, unique: false, read: false },
    { id: "nullable_main", ty: `handle(own)? T`, mk: [`var n: handle(own)? T = null`], src: `n`, unique: true, read: false },
  ];
  for (const a of tys) {
    for (const b of tys) {
      const srcExpr = a.unique ? `own ${a.src}` : a.src;
      const lines = [`fn f() -> i64 ! HandleError {`, ...a.mk.map((l) => `  ${l}`), `  var t: ${b.ty} = ${srcExpr}`, `  return 1`, `}`];
      const id = `HT/${a.id}_to_${b.id}`;
      // `T` 到 `T?` 的提升是合法的（next/01 §1.2）：主柄到可空主柄接受
      const same = a.id === b.id || (a.id === "main" && b.id === "nullable_main");
      const text = [`struct T { v: i64 }`, ...(same ? wrapFallible(lines) : lines)].join("\n");
      if (same) out.push({ cell: { id, source: text, expect: "accept", expectRet: "1", forbid: ["E0345", "E0348", "E0347", "E0211"] }, unit: unitOf(`type/${id}`, text) });
      else out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0345" }, unit: unitOf(`type/${id}`, text) });
    }
  }
  return out;
}

/** E28：组合类型 × 比较运算符（台账 D144）——期望按 next/01 §1.2 第 1、2 条推出：数组 / 元组按元素递归，`T?` 的 `Eq` 按内层、`Ord` 一律不满足，浮点只有标量例外 */
function cmpTypeCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  interface El { id: string; ty: string; mk: (n: number) => string; eq: boolean; ord: boolean; same?: boolean; pre?: string[]; noNullable?: boolean }
  const els: El[] = [
    { id: "int", ty: `i64`, mk: (n) => `${n}`, eq: true, ord: true },
    { id: "S", ty: `S`, mk: (n) => `S { a: ${n} }`, eq: true, ord: false },
    { id: "F", ty: `F`, mk: (n) => `F { x: ${n}.0 }`, eq: false, ord: false },
    { id: "E", ty: `E`, mk: (n) => (n === 1 ? `E.X` : `E.Y`), eq: true, ord: false },
    { id: "nint", ty: `i64?`, mk: (n) => `${n}`, eq: true, ord: false },
    // 台账 D149：只写 @operator("==") 的类型（与 impl Eq 等价，不带来 Ord / Hash）；弱柄（内建 Eq，不满足 Ord / Hash）。弱柄不能再套可空（E0301：弱柄自身已含 null）
    { id: "P", ty: `P`, mk: (n) => `P { a: ${n} }`, eq: true, ord: false },
    { id: "W", ty: `(handle N)`, mk: () => `w`, eq: true, ord: false, same: true, pre: [`val o: handle(own) N = new handle N { v: 1 }`, `val w: handle N = o.weak()`], noNullable: true },
  ];
  const prelude = [`struct S { a: i64 }`, `struct F { x: f64 }`, `enum E { X, Y }`, `struct P { a: i64 }`, `impl P { @operator("==") pub fn eq(self, other: P) -> bool { return self.a == other.a } }`, `struct N { v: i64 }`];
  interface Con { id: string; wrap: (t: string) => string; val: (e: El, n: number) => string }
  const cons: Con[] = [
    { id: "arr", wrap: (t) => `[2]${t}`, val: (e, n) => `[2]${e.ty} { ${e.mk(n)}, ${e.mk(1)} }` },
    { id: "tup", wrap: (t) => `(${t}, i64)`, val: (e, n) => `(${e.mk(n)}, 5)` },
    { id: "nullable", wrap: (t) => `${t}?`, val: (e, n) => `${e.mk(n)}` },
    { id: "arr_nullable", wrap: (t) => `[2]${t}?`, val: (e, n) => `[2]${e.ty}? { ${e.mk(n)}, null }` },
    { id: "nested", wrap: (t) => `([2]${t}, i64)`, val: (e, n) => `([2]${e.ty} { ${e.mk(n)}, ${e.mk(1)} }, 5)` },
  ];
  /** 满足性：内层规则；容器规则——数组 / 元组按元素，可空 `Eq` 按内层、`Ord` 不满足 */
  const sat = (c: Con, e: El, need: "eq" | "ord"): boolean => {
    const inner = need === "eq" ? e.eq : e.ord;
    if (c.id === "nullable") return need === "eq" ? inner : false;
    if (c.id === "arr_nullable") return need === "eq" ? inner : false;
    return inner; // arr / tup / nested：元素满足则满足（元组另一分量 i64 满足 Eq / Ord）
  };
  for (const c of cons) {
    for (const e of els) {
      // 元素类型 `i64?` 再套可空没有意义（T?? 不是类型），跳过
      if ((e.id === "nint" || e.noNullable === true) && (c.id === "nullable" || c.id === "arr_nullable")) continue;
      const ty = c.wrap(e.ty);
      for (const op of ["==", "<"] as const) {
        const need = op === "==" ? "eq" : "ord";
        const ok = sat(c, e, need);
        const id = `CMP/${c.id}/${e.id}/${op === "==" ? "eq" : "lt"}`;
        if (ok) {
          const text = [...prelude, `fn f() -> i64 {`, ...(e.pre ?? []).map((l) => `  ${l}`), `  val a: ${ty} = ${c.val(e, 1)}`, `  val b: ${ty} = ${c.val(e, 2)}`, `  if a ${op} b { return 1 }`, `  return 2`, `}`].join("\n");
          // 两个操作数相同（弱柄元素）时 == 得真
          out.push({ cell: { id, source: text, expect: "accept", expectRet: (op === "==") !== (e.same === true) ? "2" : "1", forbid: ["E0339", "E0345", "E0348", "E0347"] }, unit: unitOf(`type/${id}`, text) });
        } else {
          const text = [...prelude, `fn f(a: ${ty}, b: ${ty}) -> bool {`, `  return a ${op} b`, `}`].join("\n");
          out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0339" }, unit: unitOf(`type/${id}`, text) });
        }
      }
    }
  }
  // 台账 D150：内建名义类型直接作操作数——Vec / SlotBuf 严禁 Eq 与 Ord（next/01 §1.2 第 2 条），String 满足两者，Range 只满足 Eq
  const builtins: { id: string; ty: string; mk: string[]; eq: boolean; ord: boolean }[] = [
    { id: "Vec_i64", ty: `Vec<i64>`, mk: [], eq: false, ord: false },
    { id: "Vec_String", ty: `Vec<String>`, mk: [], eq: false, ord: false },
    { id: "SlotBuf_i64", ty: `SlotBuf<i64>`, mk: [], eq: false, ord: false },
    { id: "String", ty: `String`, mk: [`val a: String = String.from_str("ab")`, `val b: String = String.from_str("ac")`], eq: true, ord: true },
    { id: "Range_i64", ty: `Range<i64>`, mk: [`val a: Range<i64> = 1..3`, `val b: Range<i64> = 1..4`], eq: true, ord: false },
  ];
  for (const bt of builtins) {
    for (const op of ["==", "<"] as const) {
      const ok = op === "==" ? bt.eq : bt.ord;
      const id = `CMP/builtin/${bt.id}/${op === "==" ? "eq" : "lt"}`;
      if (ok) {
        const text = [`fn f() -> i64 {`, ...bt.mk.map((l) => `  ${l}`), `  if a ${op} b { return 1 }`, `  return 2`, `}`].join("\n");
        out.push({ cell: { id, source: text, expect: "accept", expectRet: op === "==" ? "2" : "1", forbid: ["E0339", "E0345", "E0348", "E0347"] }, unit: unitOf(`type/${id}`, text) });
      } else {
        const text = [`fn f(a: ${bt.ty}, b: ${bt.ty}) -> bool {`, `  return a ${op} b`, `}`].join("\n");
        out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0339" }, unit: unitOf(`type/${id}`, text) });
      }
    }
  }
  // 浮点标量例外（规范明文）：f64 的 == / < 照常接受
  for (const op of ["==", "<"] as const) {
    const id = `CMP/scalar_float/${op === "==" ? "eq" : "lt"}`;
    const text = [`fn f() -> i64 {`, `  val a: f64 = 1.5`, `  val b: f64 = 2.5`, `  if a ${op} b { return 1 }`, `  return 2`, `}`].join("\n");
    out.push({ cell: { id, source: text, expect: "accept", expectRet: op === "==" ? "2" : "1", forbid: ["E0339"] }, unit: unitOf(`type/${id}`, text) });
  }
  // f32 同样是标量例外
  for (const op of ["==", "<"] as const) {
    const id = `CMP/scalar_float32/${op === "==" ? "eq" : "lt"}`;
    const text = [`fn f() -> i64 {`, `  val a: f32 = 1.5`, `  val b: f32 = 2.5`, `  if a ${op} b { return 1 }`, `  return 2`, `}`].join("\n");
    out.push({ cell: { id, source: text, expect: "accept", expectRet: op === "==" ? "2" : "1", forbid: ["E0339"] }, unit: unitOf(`type/${id}`, text) });
  }
  // 数组里的浮点：不满足（例外只写给标量）
  for (const op of ["==", "<"] as const) {
    const id = `CMP/arr/float/${op === "==" ? "eq" : "lt"}`;
    const text = [`fn f(a: [2]f64, b: [2]f64) -> bool {`, `  return a ${op} b`, `}`].join("\n");
    out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0339" }, unit: unitOf(`type/${id}`, text) });
  }
  // 台账 D164（core/01 §1.4、next/01 §1.2、决策 Q1 选 B）：字面量元组作比较操作数（全 6 算符、单侧带类型、嵌套、跨侧定型与不可比较分量）
  const litTupAccept: { id: string; body: string[]; ret: string }[] = [
    { id: "both_int/eq", body: [`if (1, 2) == (1, 2) { return 1 }`, `return 2`], ret: "1" },
    { id: "both_int/ne", body: [`if (1, 2) != (1, 3) { return 1 }`, `return 2`], ret: "1" },
    { id: "both_int/lt", body: [`if (1, 2) < (1, 3) { return 1 }`, `return 2`], ret: "1" },
    { id: "both_int/le", body: [`if (1, 2) <= (1, 2) { return 1 }`, `return 2`], ret: "1" },
    { id: "both_int/gt", body: [`if (2, 1) > (1, 9) { return 1 }`, `return 2`], ret: "1" },
    { id: "both_int/ge", body: [`if (1, 2) >= (1, 3) { return 1 }`, `return 2`], ret: "2" },
    { id: "both_mixed/ne", body: [`if (1, true) != (1, false) { return 1 }`, `return 2`], ret: "1" },
    { id: "both_mixed/lt", body: [`if ("a", false) < ("a", true) { return 1 }`, `return 2`], ret: "1" },
    { id: "nested/eq", body: [`if ((1, true), "a") == ((1, true), "a") { return 1 }`, `return 2`], ret: "1" },
    { id: "nested/lt", body: [`if ((1, false), "a") < ((1, true), "b") { return 1 }`, `return 2`], ret: "1" },
    { id: "typed_u8/eq", body: [`val a: (u8, u16) = (1, 2)`, `if a == (1, 2) { return 1 }`, `return 2`], ret: "1" },
    { id: "typed_u8/lt", body: [`val a: (u8, u16) = (1, 2)`, `if a < (1, 3) { return 1 }`, `return 2`], ret: "1" },
    { id: "typed_u8/rev_lt", body: [`val a: (u8, u16) = (1, 5)`, `if (1, 2) < a { return 1 }`, `return 2`], ret: "1" },
    { id: "cross_typed/eq", body: [`val x: i64 = 1`, `val y: i64 = 2`, `if (x, 2) == (1, y) { return 1 }`, `return 2`], ret: "1" },
    { id: "cross_typed/lt", body: [`val x: u8 = 1`, `val y: u16 = 5`, `if (x, 2) < (1, y) { return 1 }`, `return 2`], ret: "1" },
    { id: "opt/eq", body: [`val a: (i64?, bool) = (null, true)`, `if a == (null, true) { return 1 }`, `return 2`], ret: "1" },
    { id: "struct_eq/eq", body: [`val s1: S = S { a: 7 }`, `val s2: S = S { a: 7 }`, `if (1, s1) == (1, s2) { return 1 }`, `return 2`], ret: "1" },
  ];
  for (const c of litTupAccept) {
    const id = `CMP/lit_tup/${c.id}`;
    const text = [...prelude, `fn f() -> i64 {`, ...c.body.map((l) => `  ${l}`), `}`].join("\n");
    out.push({ cell: { id, source: text, expect: "accept", expectRet: c.ret, forbid: ["E0339", "E0345", "E0348", "E0347"] }, unit: unitOf(`type/${id}`, text) });
  }
  const litTupReject: { id: string; code: string; sig: string; expr: string }[] = [
    { id: "float/eq", code: "E0339", sig: ``, expr: `(1.0, 2.0) == (1.0, 2.0)` },
    { id: "float/lt", code: "E0339", sig: ``, expr: `(1.0, 2.0) < (1.0, 3.0)` },
    { id: "struct_no_ord/lt", code: "E0339", sig: `s1: S, s2: S`, expr: `(1, s1) < (1, s2)` },
    { id: "opt/lt", code: "E0339", sig: `a: (i64?, bool)`, expr: `a < (null, true)` },
  ];
  for (const c of litTupReject) {
    const id = `CMP/lit_tup/${c.id}`;
    const text = [...prelude, `fn f(${c.sig}) -> bool {`, `  return ${c.expr}`, `}`].join("\n");
    out.push({ cell: { id, source: text, expect: "reject", expectCode: c.code }, unit: unitOf(`type/${id}`, text) });
  }
  // G-41 / D288 / D295（core/01 §1.1、next/01 §1.2）：标量、数组、嵌套字面量比较与无自然型拒绝
  const litUnifiedAccept: { id: string; body: string[]; ret: string }[] = [
    { id: "scalar/int_eq", body: [`if 1 == 2 { return 1 }`, `return 2`], ret: "2" },
    { id: "scalar/int_lt", body: [`if 1 < 2 { return 1 }`, `return 2`], ret: "1" },
    { id: "scalar/flt_eq", body: [`if 1.0 == 2.0 { return 1 }`, `return 2`], ret: "2" },
    { id: "scalar/flt_lt", body: [`if 1.5 < 2.5 { return 1 }`, `return 2`], ret: "1" },
    { id: "arr/both_int_eq", body: [`if [1, 2] == [1, 2] { return 1 }`, `return 2`], ret: "1" },
    { id: "arr/both_int_lt", body: [`if [1, 2] < [1, 3] { return 1 }`, `return 2`], ret: "1" },
    { id: "arr/typed_u8_eq", body: [`val a: [2]u8 = [1, 2]`, `if a == [1, 2] { return 1 }`, `return 2`], ret: "1" },
    { id: "arr/typed_u8_rev_eq", body: [`val a: [2]u8 = [1, 2]`, `if [1, 2] == a { return 1 }`, `return 2`], ret: "1" },
    { id: "nest/at_eq", body: [`if [(1, 2)] == [(1, 2)] { return 1 }`, `return 2`], ret: "1" },
    { id: "nest/ta_eq", body: [`if ([1, 2], 3) == ([1, 2], 3) { return 1 }`, `return 2`], ret: "1" },
    { id: "nest/typed_at_eq", body: [`val a: [1](u8, i16) = [(1, 2)]`, `if a == [(1, 2)] { return 1 }`, `return 2`], ret: "1" },
    { id: "nest/typed_ta_eq", body: [`val a: ([2]u8, i16) = ([1, 2], 3)`, `if ([1, 2], 3) == a { return 1 }`, `return 2`], ret: "1" },
  ];
  for (const c of litUnifiedAccept) {
    const id = `CMP/lit_${c.id}`;
    const text = [...prelude, `fn f() -> i64 {`, ...c.body.map((l) => `  ${l}`), `}`].join("\n");
    out.push({ cell: { id, source: text, expect: "accept", expectRet: c.ret, forbid: ["E0312", "E0339", "E0345", "E0348", "E0347"] }, unit: unitOf(`type/${id}`, text) });
  }
  const litUnifiedReject: { id: string; code: string; sig: string; expr: string; forbid?: string[] }[] = [
    { id: "arr/float_eq", code: "E0339", sig: ``, expr: `[1.0, 2.0] == [1.0, 2.0]` },
    { id: "nest/at_flt_eq", code: "E0339", sig: ``, expr: `[(1.0, 2)] == [(1.0, 2)]` },
    { id: "arr/empty_eq", code: "E0312", sig: ``, expr: `[] == []` },
    { id: "null/both_eq", code: "E0312", sig: ``, expr: `null == null` },
    { id: "arr/oob_u8", code: "E0313", sig: `a: [2]u8`, expr: `a == [1, 300]`, forbid: ["E0345"] },
    { id: "nest/oob_u8", code: "E0313", sig: `a: [1](u8, i16)`, expr: `a == [(300, 1)]`, forbid: ["E0345"] },
  ];
  for (const c of litUnifiedReject) {
    const id = `CMP/lit_${c.id}`;
    const text = [...prelude, `fn f(${c.sig}) -> bool {`, `  return ${c.expr}`, `}`].join("\n");
    out.push({ cell: { id, source: text, expect: "reject", expectCode: c.code, forbid: c.forbid }, unit: unitOf(`type/${id}`, text) });
  }
  return out;
}


// ---- T-20261117 D152：E29 的 W0201 / 实参三态 / 擦除去向，E28 的 E0211 / E0203 ------------------------------------------
//
// 期望都由条文推出：
//   W0201  next/05 §5.2：经弱柄、形参主柄等无法词法判定主柄位置的 guard 被 return、存入更长寿的位置、经 own 实参交出、被闭包捕获时默认警告；
//          `@safe("…")` 带非空申明文字消警，空串不消警；guard 只在本函数内使用不警告
//   实参三态  core/02 §3.1 第 5 条（无 own 的隐式移动 E0211）、core/02 §2.1（经只读绑定 / 形参修改 E0106）：读 guard 与写 guard 各自的只读 / mut / own
//          形参 × 实参标记 9 格——匹配的接受，own 形参缺 own 报 E0211，读 guard 上写 mut 报 E0106，其余不匹配拒绝
//   擦除去向  next/05 §5.3：从含 guard 的具体类型构造 heap dyn 在擦除点报 E0335；不擦除的 heap 独占树、栈 dyn 仍然允许
//   E0211 / E0203  unique 值（主柄、guard、可空主柄）同型移动缺 own 报 E0211；句柄 / guard 的载荷是视图（handle []T、handle(own) str、borrow(mut) []T）报 E0203

/** E29：W0201 告警格（accept + 告警出现 / 消警后不出现 / 无逃逸无告警；原 `safe_empty` 格随 P-07 §3.4.2 / S2.3-0 改为解析期报 E0112，由 E16 `W0201-N7.jn` 直接断言） */
function handleWarnCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const pre = [`struct T { v: i64 }`, `struct Hold { slot: borrow T }`, `fn sink(own g: borrow T) -> i64 { return g.v }`];
  interface Shape { id: string; sig: string; body: string[]; ret: "guard" | "int" | "void"; hold?: boolean }
  const weak = (id: string, sig: string, body: string[], ret: Shape["ret"], hold = false): Shape => ({ id: `weak/${id}`, sig: `h: handle T${sig}`, body, ret, hold });
  const shapes: Shape[] = [
    weak("return_direct", "", [`return h.get()?`], "guard"),
    weak("return_named", "", [`val g: borrow T = h.get()?`, `return g`], "guard"),
    weak("store_field", ", mut s: Hold", [`val g: borrow T = h.get()?`, `s.slot = own g`], "void", true),
    weak("closure", "", [`val g: borrow T = h.get()?`, `val c: fn() -> i64 = fn[g]() -> i64 { return g.v }`, `return c()`], "int"),
    weak("own_arg", "", [`val g: borrow T = h.get()?`, `return sink(own g)`], "int"),
    { id: "main/return_direct", sig: `o: handle(own) T`, body: [`return o.get()?`], ret: "guard" },
    { id: "main/return_named", sig: `o: handle(own) T`, body: [`val g: borrow T = o.get()?`, `return g`], ret: "guard" },
  ];
  const retTy = (r: Shape["ret"]): string => (r === "guard" ? `borrow T ! HandleError` : r === "int" ? `i64 ! HandleError` : `void ! HandleError`);
  /** 驱动 f：造主柄 / 弱柄调 gw，取回的 guard 在 f 里读一次；读到 1 */
  const driver = (sh: Shape): string[] => {
    const arg = sh.id.startsWith("weak/") ? `o.weak()` : `o`;
    if (sh.ret === "guard") return [`fn f() -> i64 {`, `  val o: handle(own) T = new handle T { v: 1 }`, `  val g: borrow T = gw(${arg}) catch e { return 0 }`, `  return g.v`, `}`];
    if (sh.ret === "int") return [`fn f() -> i64 {`, `  val o: handle(own) T = new handle T { v: 1 }`, `  val r: i64 = gw(${arg}) catch e { return 0 }`, `  return r`, `}`];
    return [`fn f() -> i64 {`, `  val o: handle(own) T = new handle T { v: 1 }`, `  val o2: handle(own) T = new handle T { v: 2 }`, `  var s: Hold = Hold { slot: o2.get() catch e { return 0 } }`, `  gw(${arg}, mut s) catch e { return 0 }`, `  return s.slot.v`, `}`];
  };
  for (const sh of shapes) {
    for (const v of [
      { id: "bare", attr: "", warn: true },
      { id: "safe", attr: `@safe("会话表保证 guard 在主柄析构前全部归还")\n`, warn: false },
    ]) {
      const id = `HW/${sh.id}/${v.id}`;
      const text = [...pre, `${v.attr}fn gw(${sh.sig}) -> ${retTy(sh.ret)} {`, ...sh.body.map((l) => `  ${l}`), `}`, ...driver(sh)].join("\n");
      const ret = sh.ret === "void" ? "1" : "1";
      out.push({
        cell: v.warn
          ? { id, source: text, expect: "accept", expectCode: "W0201", expectRet: ret, forbid: ["E0202", "E0227", "E0345", "E0347", "E0348"] }
          : { id, source: text, expect: "accept", expectRet: ret, forbid: ["E0202", "E0227", "E0345", "E0347", "E0348"], forbidWarn: ["W0201"] },
        unit: unitOf(`rule/${id}`, text),
      });
    }
  }
  // 无逃逸：guard 只在本函数内读一次，没有告警
  for (const [id, sig, line] of [[`weak`, `h: handle T`, `h.get()?`], [`main`, `o: handle(own) T`, `o.get()?`]] as const) {
    const arg = id === "weak" ? `o.weak()` : `o`;
    const text = [...pre, `fn gw(${sig}) -> i64 ! HandleError {`, `  val g: borrow T = ${line}`, `  return g.v`, `}`, `fn f() -> i64 {`, `  val o: handle(own) T = new handle T { v: 1 }`, `  return gw(${arg}) catch e { 0 }`, `}`].join("\n");
    out.push({ cell: { id: `HW/${id}/no_escape`, source: text, expect: "accept", expectRet: "1", forbid: ["E0202", "E0345", "E0348"], forbidWarn: ["W0201"] }, unit: unitOf(`rule/HW/${id}/no_escape`, text) });
  }
  return out;
}

/** E29：guard 经实参交给被调函数——只读 / mut / own 三种形参 × 三种实参标记（读 guard、写 guard 各 9 格） */
function handleArgModeCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const modes = ["ro", "mut", "own"] as const;
  type Mode = (typeof modes)[number];
  const kinds: { id: "read" | "write"; ty: string; bind: string; get: string }[] = [
    { id: "read", ty: `borrow T`, bind: `val g: borrow T = o.get()?`, get: `o.get()?` },
    { id: "write", ty: `borrow(mut) T`, bind: `var g: borrow(mut) T = o.get_mut()?`, get: `o.get_mut()?` },
  ];
  for (const k of kinds) {
    for (const pm of modes) {
      for (const cm of modes) {
        const id = `HA/${k.id}/param_${pm}/call_${cm}`;
        const pmark = pm === "ro" ? "" : `${pm} `;
        const cmark = cm === "ro" ? "" : `${cm} `;
        // mut 形参里改值只对写 guard 合法
        const body = pm === "mut" && k.id === "write" ? [`  g.v = 5`, `  return g.v`] : [`  return g.v`];
        const text = [
          `struct T { v: i64 }`,
          `fn use(${pmark}g: ${k.ty}) -> i64 {`, ...body, `}`,
          `fn f() -> i64 {`,
          `  val o: handle(own) T = new handle T { v: 1 }`,
          `  ${k.bind.replace("= o.", "= o.").replace("?", "?")}`,
          `  val r: i64 = use(${cmark}g)`,
          `  return r`,
          `}`,
        ].join("\n").replace(`fn f() -> i64 {`, `fn gw() -> i64 ! HandleError {`).replace(/\n\}$/, `\n}\nfn f() -> i64 { return gw() catch { 0 } }`);
        const match = pm === cm;
        if (match && !(pm === "mut" && k.id === "read")) {
          // 匹配：读 guard 的 mut 不合法（读 guard 是只读绑定）；其余接受，jrt 干净，返回值断言
          const ret = pm === "mut" ? "5" : "1";
          out.push({ cell: { id, source: text, expect: "accept", expectRet: ret, forbid: ["E0106", "E0202", "E0211", "E0345", "E0347", "E0348"] }, unit: unitOf(`rule/${id}`, text) });
        } else if (pm === "own" && cm !== "own") {
          out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0211" }, unit: unitOf(`rule/${id}`, text) });
        } else if (k.id === "read" && (pm === "mut" || cm === "mut")) {
          out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0106" }, unit: unitOf(`rule/${id}`, text) });
        } else {
          out.push({ cell: { id, source: text, expect: "reject" }, unit: unitOf(`rule/${id}`, text) });
        }
      }
    }
  }
  return out;
}

/** E29：guard 的去向 heap dyn（擦除点 E0335）与不擦除的对照（heap 独占树、栈 dyn 允许） */
function handleErasureCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const srcs: { id: string; ty: string; setup: string[]; get: string }[] = [
    { id: "read", ty: `borrow T`, setup: [`val o: handle(own) T = new handle T { v: 1 }`], get: `o.get()?` },
    { id: "write", ty: `borrow(mut) T`, setup: [`val o: handle(own) T = new handle T { v: 1 }`], get: `o.get_mut()?` },
    { id: "weak", ty: `borrow T`, setup: [`val o: handle(own) T = new handle T { v: 1 }`, `val w: handle T = o.weak()`], get: `w.get()?` },
  ];
  for (const sr of srcs) {
    const pre = [`struct T { v: i64 }`, `struct Hold { slot: ${sr.ty} }`, `trait Show { fn show(self) -> i64 }`, `impl Show for Hold { fn show(self) -> i64 { return self.slot.v } }`];
    const mk = (id: string, tail: string[], expect: "reject" | "accept"): void => {
      const lines = [...pre, `fn gw() -> i64 ! HandleError {`, ...sr.setup.map((l) => `  ${l}`), `  val g: ${sr.ty} = ${sr.get}`, ...tail.map((l) => `  ${l}`), `}`, `fn f() -> i64 { return gw() catch { 0 } }`];
      const text = lines.join("\n");
      out.push({
        cell: expect === "reject" ? { id, source: text, expect, expectCode: "E0335" } : { id, source: text, expect, expectRet: "1", forbid: ["E0335", "E0202", "E0345", "E0347", "E0348"] },
        unit: unitOf(`rule/${id}`, text),
      });
    };
    mk(`HD/${sr.id}/heap_dyn`, [`val d: heap dyn Show = new heap Hold { slot: own g }`, `return 1`], "reject");
    mk(`HD/${sr.id}/heap_plain`, [`val h: heap Hold = new heap Hold { slot: own g }`, `return h.slot.v`], "accept");
    mk(`HD/${sr.id}/stack_dyn`, [`val h: Hold = Hold { slot: own g }`, `val d: dyn Show = h`, `return d.show()`], "accept");
  }
  return out;
}

/** E28：unique 值同型移动缺 own（E0211）与句柄 / guard 载荷是视图（E0203） */
function handleMoveViewCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  interface Ty { id: string; ty: string; mk: string[]; src: string; unique: boolean }
  const tys: Ty[] = [
    { id: "main", ty: `handle(own) T`, mk: [`var o: handle(own) T = new handle T { v: 1 }`], src: `o`, unique: true },
    { id: "guard", ty: `borrow T`, mk: [`val o1: handle(own) T = new handle T { v: 1 }`, `val g: borrow T = o1.get()?`], src: `g`, unique: true },
    { id: "guard_mut", ty: `borrow(mut) T`, mk: [`val o2: handle(own) T = new handle T { v: 1 }`, `val gm: borrow(mut) T = o2.get_mut()?`], src: `gm`, unique: true },
    { id: "nullable_main", ty: `handle(own)? T`, mk: [`var n: handle(own)? T = null`], src: `n`, unique: true },
    { id: "weak", ty: `handle T`, mk: [`val o0: handle(own) T = new handle T { v: 1 }`, `val w: handle T = o0.weak()`], src: `w`, unique: false },
  ];
  for (const a of tys) {
    const lines = [`struct T { v: i64 }`, `fn f() -> i64 ! HandleError {`, ...a.mk.map((l) => `  ${l}`), `  var t: ${a.ty} = ${a.src}`, `  return 1`, `}`];
    const id = `HT/${a.id}_to_${a.id}_noown`;
    if (a.unique) out.push({ cell: { id, source: lines.join("\n"), expect: "reject", expectCode: "E0211" }, unit: unitOf(`type/${id}`, lines.join("\n")) });
    else {
      const text = wrapFallible(lines).join("\n");
      out.push({ cell: { id, source: text, expect: "accept", expectRet: "1", forbid: ["E0211", "E0345", "E0348", "E0347"] }, unit: unitOf(`type/${id}`, text) });
    }
  }
  // 载荷是视图：三种类型 × 两个位置（形参、结构体字段）报 E0203；对照：载荷是结构体的句柄 / guard 合法
  const views = [`handle []i64`, `handle(own) str`, `borrow(mut) []i64`];
  for (const [i, vt] of views.entries()) {
    const param = [`fn f(h: ${vt}) -> i64 { return 1 }`];
    const field = [`struct W { h: ${vt} }`, `fn f(w: W) -> i64 { return 1 }`];
    for (const [pos, lines] of [["param", param], ["field", field]] as const) {
      const id = `HV/view_payload${i}/${pos}`;
      const text = lines.join("\n");
      out.push({ cell: { id, source: text, expect: "reject", expectCode: "E0203" }, unit: unitOf(`type/${id}`, text) });
    }
  }
  for (const [pos, lines] of [["param", [`struct T { v: i64 }`, `fn f(h: handle T, g: borrow T, m: borrow(mut) T) -> i64 { return 1 }`]], ["field", [`struct T { v: i64 }`, `struct W { h: handle T, g: borrow T }`, `fn f(w: W) -> i64 { return 1 }`]]] as const) {
    const id = `HV/struct_payload/${pos}`;
    const text = lines.join("\n");
    out.push({ cell: { id, source: text, expect: "accept", forbid: ["E0203", "E0345", "E0347", "E0348"] }, unit: unitOf(`type/${id}`, text) });
  }
  return out;
}

// ---- 已知缺口（基线 @S2.1b-0 合并后） -----------------------------------------
//
// 登记格式：<矩阵>/<id>，存 tools/soundness_matrix.known.json。
// 名单内条目行为转好后报“已修”，须删除条目；--emit-known 用当前异常重写清单。

import { existsSync as fsExists, readFileSync as fsRead, writeFileSync as fsWrite } from "node:fs";
import { dirname as pathDirname, join as pathJoin } from "node:path";

interface KnownFile {
  readonly view_miss: string[];
  readonly view_false_reject: string[];
  readonly type_miss: string[];
  readonly rule_miss: string[];
}
// ---- S2.3-3：Arena 矩阵扩格（E27 `AV/`、E28 `AT/`、E29 `AL/` / `AR/`）--------------------------------------------------
//
// 规范依据：next/04 §2, §3.2, §4.1–§4.5, §6.5–§6.6；core/02 §2.3.1, §3.5；P-35；台账 D261、G-39、G-40。
// 所有被接受格均进入 jrt 执行并做精确返回值或故障结果断言（expectRet / expectOutcome）。

const A_PRELUDE = [
  `struct Sub { v: i64 }`,
  `impl Sub {`,
  `  fn bump(mut self, d: i64) -> i64 { self.v = self.v + d; return self.v }`,
  `}`,
  `struct T { v: i64, sub: Sub }`,
  `impl T {`,
  `  fn score(self) -> i64 { return self.v }`,
  `  fn bump(mut self, d: i64) -> i64 { self.v = self.v + d; return self.v }`,
  `}`,
  `struct Doc { a: BumpArena, root: arena(mut) T }`,
  `fn consumeArena(own x: BumpArena) -> void {}`,
  `fn resetArena(mut x: BumpArena) -> void { x = BumpArena.new(64) }`,
  `fn consumeDoc(own x: Doc) -> void {}`,
  `fn incI64(mut x: i64) -> void { x = x + 1 }`,
];

/** S2.3-3 集中期望推导（E27 Arena 视图逃逸）：按 (中转形态, 去向形态) 推导期望结论与诊断码 */
function deriveArenaViewExpect(
  transfer: "direct" | "val" | "var" | "if" | "struct" | "tuple" | "array" | "closure" | "arg_ro" | "arg_mut" | "arg_own",
  sink: "return" | "mut_dest" | "kill_drop" | "kill_rebind" | "kill_own" | "kill_mut_arg" | "ok",
): { expect: "accept" | "reject"; code?: string } {
  if (sink === "ok" || sink === "kill_mut_arg") return { expect: "accept" };
  if (transfer === "closure" && sink === "return") return { expect: "reject", code: "E0205" };
  if (sink === "return" || sink === "mut_dest") return { expect: "reject", code: "E0328" };
  if (sink === "kill_drop" || sink === "kill_rebind" || sink === "kill_own") return { expect: "reject", code: "E0202" };
  return { expect: "reject", code: "E0202" };
}

/** S2.3-3 集中期望推导（E28 Arena 类型与静态规则）：按规则类别推导期望诊断码 */
function deriveArenaStaticRuleCode(
  rule: "local_escape" | "mut_str" | "ro_write" | "trivial_borrow" | "non_storable" | "unproven_direct" | "redundant_nullable" | "drop_ptr" | "partial_move" | "implicit_unbox" | "null_pattern",
): string {
  switch (rule) {
    case "local_escape": return "E0322";
    case "mut_str": return "E0323";
    case "ro_write": return "E0324";
    case "trivial_borrow": return "E0325";
    case "non_storable": return "E0327";
    case "unproven_direct": return "E0329";
    case "redundant_nullable": return "E0331";
    case "drop_ptr": return "E0221";
    case "partial_move": return "E0214";
    case "implicit_unbox": return "E0216";
    case "null_pattern": return "E0345";
  }
}

/** S2.3-3 集中期望推导（E29 Arena 规则交互）：按交互类别推导期望诊断码 */
function deriveArenaRuleCode(
  rule: "domain_lock" | "g39_ro_get" | "g39_mut_arg" | "g39_ro_arena" | "g39_temp_lock" | "safe_closure" | "safe_stmt_scope" | "safe_ro_write" | "safe_unbox" | "view_in_ref",
): string {
  switch (rule) {
    case "domain_lock": return "E0202";
    case "g39_ro_get": return "E0106";
    case "g39_mut_arg": return "E0106";
    case "g39_ro_arena": return "E0324";
    case "g39_temp_lock": return "E0202";
    case "safe_closure": return "E0329";
    case "safe_stmt_scope": return "E0329";
    case "safe_ro_write": return "E0324";
    case "safe_unbox": return "E0216";
    case "view_in_ref": return "E0203";
  }
}

/** 将带 `! ArenaError` 的无参被测函数 f 包装为不可失败驱动 f（catch 返回 -999 暴露非预期错误） */
function wrapArenaFallible(lines: string[]): string[] {
  const i = lines.findIndex((l) => l.startsWith("fn f(") && l.includes("! ArenaError"));
  if (i < 0) return lines;
  const out = [...lines];
  out[i] = out[i]!.replace("fn f(", "fn gw(");
  out.push(`fn f() -> i64 { return gw() catch { -999 } }`);
  return out;
}

/** E27（`AV/`）：Arena 派生视图 / 借用逃逸（E0328 / E0202）与不逃逸对照正例（jrt 精确返回值） */
function arenaViewCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const rej = (id: string, lines: string[], code: string): void => {
    const text = [...A_PRELUDE, ...lines].join("\n");
    out.push({ cell: { id, source: text, expect: "reject", expectCode: code }, unit: unitOf(`view/${id}`, text) });
  };
  const acc = (id: string, lines: string[], ret: string, extraForbid: string[] = []): void => {
    const text = [...A_PRELUDE, ...wrapArenaFallible(lines)].join("\n");
    out.push({
      cell: { id, source: text, expect: "accept", expectRet: ret, forbid: ["E0202", "E0328", "E0345", "E0347", "E0348", ...extraForbid] },
      unit: unitOf(`view/${id}`, text),
    });
  };

  // 1) 派生视图经 return 逃出所在函数（直接 / 重绑 val / 重绑 var / if 分支 / 结构体包裹）：E0328
  rej(`AV/escape/str_get/return`, [
    `fn f(a: BumpArena) -> str ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  return ts.get()?`,
    `}`,
  ], "E0328");
  rej(`AV/escape/str_get/val_rebind`, [
    `fn f(a: BumpArena) -> str ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  val s2: str = s`,
    `  return s2`,
    `}`,
  ], "E0328");
  rej(`AV/escape/str_get/var_rebind`, [
    `fn f(a: BumpArena) -> str ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  var s: str = ts.get()?`,
    `  return s`,
    `}`,
  ], "E0328");
  rej(`AV/escape/str_get/if_branch`, [
    `fn f(a: BumpArena, c: bool) -> str ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  if c { return s }`,
    `  return "ok"`,
    `}`,
  ], "E0328");
  rej(`AV/escape/str_get/struct_wrap`, [
    `struct SW { s: str }`,
    `fn f(a: BumpArena) -> SW ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  return SW { s: s }`,
    `}`,
  ], "E0328");
  rej(`AV/escape/slice_get/return`, [
    `fn f(a: BumpArena) -> []T ! ArenaError {`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  return s.get()?`,
    `}`,
  ], "E0328");
  rej(`AV/escape/slice_get/val_rebind`, [
    `fn f(a: BumpArena) -> []T ! ArenaError {`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  val xs: []T = s.get()?`,
    `  return xs`,
    `}`,
  ], "E0328");
  rej(`AV/escape/slice_get/struct_wrap`, [
    `struct XW { xs: []T }`,
    `fn f(a: BumpArena) -> XW ! ArenaError {`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  val xs: []T = s.get()?`,
    `  return XW { xs: xs }`,
    `}`,
  ], "E0328");
  rej(`AV/escape/mslice_get_mut/return`, [
    `fn f(a: BumpArena) -> []T ! ArenaError {`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 4, sub: Sub { v: 1 } })`,
    `  val m: []T = s.get_mut()?`,
    `  return m`,
    `}`,
  ], "E0328");
  rej(`AV/escape/mslice_get_mut/subslice`, [
    `fn f(a: BumpArena) -> []T ! ArenaError {`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(3, T { v: 4, sub: Sub { v: 1 } })`,
    `  val m: []T = s.get_mut()?`,
    `  return m[0..2]`,
    `}`,
  ], "E0328");
  rej(`AV/escape/safe_deref_str/return`, [
    `@safe("test escape")`,
    `fn f(a: BumpArena) -> str {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = *ts`,
    `  return s`,
    `}`,
  ], "E0328");
  rej(`AV/escape/safe_deref_slice/return`, [
    `@safe("test escape")`,
    `fn f(a: BumpArena) -> []T {`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  val xs: []T = *s`,
    `  return xs`,
    `}`,
  ], "E0328");
  rej(`AV/escape/str_mut_dest`, [
    `fn f(a: BumpArena, mut out: str) -> void ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  out = s`,
    `}`,
  ], "E0328");
  rej(`AV/escape/slice_mut_dest`, [
    `fn f(a: BumpArena, mut out: []T) -> void ! ArenaError {`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  val xs: []T = s.get()?`,
    `  out = xs`,
    `}`,
  ], "E0328");

  // 2) 第 0 步核对补充 #5：补充中转维度（元组字段、定长数组字段、闭包捕获、实参三态）与去向（own 交出、mut BumpArena 传参）
  rej(`AV/escape/str_get/tuple_wrap`, [
    `fn f(a: BumpArena) -> (i64, str) ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  return (1, s)`,
    `}`,
  ], deriveArenaViewExpect("tuple", "return").code!);
  rej(`AV/escape/slice_get/tuple_wrap`, [
    `fn f(a: BumpArena) -> (i64, []T) ! ArenaError {`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  val xs: []T = s.get()?`,
    `  return (1, xs)`,
    `}`,
  ], deriveArenaViewExpect("tuple", "return").code!);
  rej(`AV/escape/str_get/array_wrap`, [
    `fn f(a: BumpArena) -> [1]str ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  return [s]`,
    `}`,
  ], deriveArenaViewExpect("array", "return").code!);
  rej(`AV/escape/slice_get/array_wrap`, [
    `fn f(a: BumpArena) -> [1][]T ! ArenaError {`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  val xs: []T = s.get()?`,
    `  return [xs]`,
    `}`,
  ], deriveArenaViewExpect("array", "return").code!);
  rej(`AV/escape/str_get/closure_cap`, [
    `fn f(a: BumpArena) -> fn() -> isize ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  return fn[s]() -> isize { return s.len() }`,
    `}`,
  ], deriveArenaViewExpect("closure", "return").code!);
  rej(`AV/escape/str_get/arg_ro_ret`, [
    `fn id_str(x: str) -> str { return x }`,
    `fn f(a: BumpArena) -> str ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  return id_str(s)`,
    `}`,
  ], deriveArenaViewExpect("arg_ro", "return").code!);
  rej(`AV/escape/str_get/arg_mut_out`, [
    `fn put_str(mut dst: str, src: str) -> void { dst = src }`,
    `fn f(a: BumpArena, mut out: str) -> void ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  put_str(mut out, s)`,
    `}`,
  ], deriveArenaViewExpect("arg_mut", "mut_dest").code!);
  rej(`AV/escape/str_get/arg_own_ret`, [
    `fn id_own(own x: str) -> str { return x }`,
    `fn f(a: BumpArena) -> str ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  return id_own(own s)`,
    `}`,
  ], deriveArenaViewExpect("arg_own", "return").code!);

  // 3) 派生视图/借用存活期间销毁、重绑、own 交出或 mut 传出所属 BumpArena：E0202
  rej(`AV/kill/str_get/drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  drop a`,
    `  return s.len()`,
    `}`,
  ], deriveArenaViewExpect("val", "kill_drop").code!);
  rej(`AV/kill/str_get/own_arena`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  consumeArena(own a)`,
    `  return s.len()`,
    `}`,
  ], deriveArenaViewExpect("val", "kill_own").code!);
  // 按用户决策 Q2 选 A 对齐现行规范：mut 实参交出 BumpArena 不静态拦截（deriveArenaViewExpect("val", "kill_mut_arg").expect === "accept"）
  if (deriveArenaViewExpect("val", "kill_mut_arg").expect === "accept") {
    acc(`AV/kill/str_get/mut_arena`, [
      `fn f() -> i64 ! ArenaError {`,
      `  var a: BumpArena = BumpArena.new(64)`,
      `  val ts: arena str = a.alloc_str("hi")`,
      `  val s: str = ts.get()?`,
      `  resetArena(mut a)`,
      `  return s.len()`,
      `}`,
    ], "2");
    acc(`AV/kill/slice_get/mut_arena`, [
      `fn f() -> i64 ! ArenaError {`,
      `  var a: BumpArena = BumpArena.new(64)`,
      `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
      `  val xs: []T = s.get()?`,
      `  resetArena(mut a)`,
      `  return xs.len()`,
      `}`,
    ], "2");
  }
  rej(`AV/kill/slice_get/drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  val xs: []T = s.get()?`,
    `  drop a`,
    `  return xs.len()`,
    `}`,
  ], "E0202");
  rej(`AV/kill/mslice_get_mut/rebind`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 3, sub: Sub { v: 1 } })`,
    `  val m: []T = s.get_mut()?`,
    `  a = BumpArena.new(64)`,
    `  return m.len()`,
    `}`,
  ], "E0202");
  rej(`AV/kill/obj_val_get/rebind`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 5, sub: Sub { v: 1 } }`,
    `  val r: T = p.get()?`,
    `  a = BumpArena.new(64)`,
    `  return r.v`,
    `}`,
  ], "E0202");

  // 3) 不逃逸对照正例（jrt 精确返回值断言）
  acc(`AV/ctrl/str_len_then_drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val ts: arena str = a.alloc_str("abc")`,
    `  var n: i64 = 0`,
    `  if true {`,
    `    val s: str = ts.get()?`,
    `    n = s.len()`,
    `  }`,
    `  drop a`,
    `  return n`,
    `}`,
  ], "3");
  acc(`AV/ctrl/slice_sum_then_drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 4, sub: Sub { v: 1 } })`,
    `  var sum: i64 = 0`,
    `  if true {`,
    `    val xs: []T = s.get()?`,
    `    sum = xs[0].v + xs[1].v`,
    `  }`,
    `  drop a`,
    `  return sum`,
    `}`,
  ], "8");
  acc(`AV/ctrl/var_get_copy_then_drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 9, sub: Sub { v: 2 } }`,
    `  var r: T = p.get()?`,
    `  drop a`,
    `  return r.v`,
    `}`,
  ], "9");
  acc(`AV/ctrl/return_arena_obj_from_param`, [
    `fn mk(a: BumpArena) -> arena T {`,
    `  return new arena(a) T { v: 11, sub: Sub { v: 1 } }`,
    `}`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = mk(a)`,
    `  val r: T = p.get()?`,
    `  return r.v`,
    `}`,
  ], "11");
  acc(`AV/ctrl/return_arena_str_from_param`, [
    `fn mk(a: BumpArena) -> arena str {`,
    `  return a.alloc_str("hello")`,
    `}`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val ts: arena str = mk(a)`,
    `  val s: str = ts.get()?`,
    `  return s.len()`,
    `}`,
  ], "5");
  acc(`AV/ctrl/return_arena_slice_from_param`, [
    `fn mk(a: BumpArena) -> arena []T {`,
    `  return a.alloc_slice_fill(3, T { v: 2, sub: Sub { v: 1 } })`,
    `}`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena []T = mk(a)`,
    `  val xs: []T = s.get()?`,
    `  return xs.len()`,
    `}`,
  ], "3");
  acc(`AV/ctrl/safe_subslice_no_escape`, [
    `@safe("a lives in block")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena []T = a.alloc_slice_fill(4, T { v: 5, sub: Sub { v: 1 } })`,
    `  var n: i64 = 0`,
    `  if true {`,
    `    val xs: []T = *s`,
    `    val sub: []T = xs[1..3]`,
    `    n = sub.len()`,
    `  }`,
    `  drop a`,
    `  return n`,
    `}`,
  ], "2");
  acc(`AV/ctrl/call_ro_arg_then_drop`, [
    `fn peek(x: T) -> i64 { return x.v }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 13, sub: Sub { v: 1 } }`,
    `  val n: i64 = peek(p.get()?)`,
    `  drop a`,
    `  return n`,
    `}`,
  ], "13");
  return out;
}

/** E28（`AT/`）：5 种 Arena 胖指针 + 值转换矩阵 + 静态规则（E0322–E0329、E0331、E0214、E0216、E0221、G-40 E0345） */
function arenaTypeCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const rej = (id: string, lines: string[], code: string): void => {
    const text = [...A_PRELUDE, ...lines].join("\n");
    out.push({ cell: { id, source: text, expect: "reject", expectCode: code }, unit: unitOf(`type/${id}`, text) });
  };
  const acc = (id: string, lines: string[], ret: string): void => {
    const text = [...A_PRELUDE, ...wrapArenaFallible(lines)].join("\n");
    out.push({
      cell: { id, source: text, expect: "accept", expectRet: ret, forbid: ["E0322", "E0323", "E0324", "E0325", "E0327", "E0328", "E0329", "E0331", "E0216", "E0221", "E0345", "E0347", "E0348"] },
      unit: unitOf(`type/${id}`, text),
    });
  };

  // 1) 转换矩阵：6 类源 × 关键目标（含同型、合法降级、E0324 反向、E0216 隐式脱壳、E0345 跨型）
  interface ATy { id: string; ty: string; mk: string; use: string }
  const atys: ATy[] = [
    { id: "ro_obj", ty: "arena T", mk: `val src: arena T = new arena(a) T { v: 3, sub: Sub { v: 1 } }`, use: `val r: T = dst.get()?; return r.v` },
    { id: "mut_obj", ty: "arena(mut) T", mk: `val src: arena(mut) T = new arena(a) T { v: 4, sub: Sub { v: 1 } }`, use: `val r: T = dst.get()?; return r.v` },
    { id: "astr", ty: "arena str", mk: `val src: arena str = a.alloc_str("ok")`, use: `val s: str = dst.get()?; return s.len()` },
    { id: "ro_slice", ty: "arena []T", mk: `val src: arena []T = a.alloc_slice_fill(2, T { v: 5, sub: Sub { v: 1 } })`, use: `return dst.len()` },
    { id: "mut_slice", ty: "arena(mut) []T", mk: `val src: arena(mut) []T = a.alloc_slice_fill(3, T { v: 6, sub: Sub { v: 1 } })`, use: `return dst.len()` },
    { id: "val_t", ty: "T", mk: `val src: T = T { v: 7, sub: Sub { v: 1 } }`, use: `return dst.v` },
  ];
  const expectedConv = (s: string, d: string): { ok: true; ret: string } | { ok: false; code: string } => {
    if (s === d) {
      return { ok: true, ret: s === "ro_obj" ? "3" : s === "mut_obj" ? "4" : s === "astr" ? "2" : s === "ro_slice" ? "2" : s === "mut_slice" ? "3" : "7" };
    }
    if (s === "mut_obj" && d === "ro_obj") return { ok: true, ret: "4" };
    if (s === "mut_slice" && d === "ro_slice") return { ok: true, ret: "3" };
    if (s === "ro_obj" && d === "mut_obj") return { ok: false, code: "E0324" };
    if (s === "ro_slice" && d === "mut_slice") return { ok: false, code: "E0324" };
    if ((s === "ro_obj" || s === "mut_obj") && d === "val_t") return { ok: false, code: "E0216" };
    return { ok: false, code: "E0345" };
  };
  for (const s of atys) {
    for (const d of atys) {
      const exp = expectedConv(s.id, d.id);
      const id = `AT/conv/${s.id}_to_${d.id}`;
      const lines = [
        `fn f() -> i64 ! ArenaError {`,
        `  var a: BumpArena = BumpArena.new(128)`,
        `  ${s.mk}`,
        `  val dst: ${d.ty} = src`,
        `  ${d.use}`,
        `}`,
      ];
      if (exp.ok) acc(id, lines, exp.ret);
      else rej(id, lines, exp.code);
    }
  }
  // 视图隐式脱壳（arena str → str、arena []T → []T）报 E0216
  rej(`AT/unbox/astr_to_str`, [
    `fn f(a: BumpArena) -> i64 {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts`,
    `  return s.len()`,
    `}`,
  ], "E0216");
  rej(`AT/unbox/aslice_to_slice`, [
    `fn f(a: BumpArena) -> i64 {`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 1, sub: Sub { v: 1 } })`,
    `  val xs: []T = s`,
    `  return xs.len()`,
    `}`,
  ], "E0216");

  // 2) 静态规则格：E0322 / E0323 / E0325 / E0327 / E0329 / E0331 / E0221 / E0214 / G-40 E0345
  rej(`AT/e0322/return_local_obj`, [
    `fn f() -> arena T {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  return new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `}`,
  ], deriveArenaStaticRuleCode("local_escape"));
  rej(`AT/e0322/return_local_str`, [
    `fn f() -> arena str {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  return a.alloc_str("x")`,
    `}`,
  ], deriveArenaStaticRuleCode("local_escape"));
  rej(`AT/e0322/return_local_slice`, [
    `fn f() -> arena []T {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  return a.alloc_slice_fill(1, T { v: 1, sub: Sub { v: 1 } })`,
    `}`,
  ], deriveArenaStaticRuleCode("local_escape"));
  rej(`AT/e0322/return_after_drop`, [
    `fn f() -> arena T {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  drop a`,
    `  return p`,
    `}`,
  ], deriveArenaStaticRuleCode("local_escape"));
  rej(`AT/e0323/mut_str_param`, [`fn f(s: arena(mut) str) -> i64 { return s.len() }`], deriveArenaStaticRuleCode("mut_str"));
  rej(`AT/e0323/str_get_mut`, [
    `fn f(s: arena str) -> i64 ! ArenaError {`,
    `  val x: str = s.get_mut()?`,
    `  return x.len()`,
    `}`,
  ], deriveArenaStaticRuleCode("mut_str"));
  rej(`AT/e0325/inline_arr_view`, [
    `struct Buf { ids: [4]i64 }`,
    `fn sum(xs: []i64) -> i64 { return xs.len() }`,
    `fn f(b: arena(mut) Buf) -> i64 ! ArenaError { return sum(b.get_mut()?.ids.as_slice()) }`,
  ], deriveArenaStaticRuleCode("trivial_borrow"));
  rej(`AT/e0325/inline_arr_range_view`, [
    `struct Buf { ids: [4]i64 }`,
    `fn sum(xs: []i64) -> i64 { return xs.len() }`,
    `fn f(b: arena(mut) Buf) -> i64 ! ArenaError { return sum(b.get_mut()?.ids[0..2]) }`,
  ], deriveArenaStaticRuleCode("trivial_borrow"));
  rej(`AT/e0327/string_in_arena`, [
    `struct Bad { s: String }`,
    `fn f(a: BumpArena) -> arena Bad { return new arena(a) Bad { s: String.from_str("x") } }`,
  ], deriveArenaStaticRuleCode("non_storable"));
  rej(`AT/e0327/heap_in_arena`, [
    `struct BadH { h: heap T }`,
    `fn f(a: BumpArena) -> arena BadH { return new arena(a) BadH { h: new heap T { v: 1, sub: Sub { v: 1 } } } }`,
  ], deriveArenaStaticRuleCode("non_storable"));
  rej(`AT/e0327/slice_string_in_arena`, [
    `struct Bad { s: String }`,
    `fn f(a: BumpArena) -> arena []Bad { return a.alloc_slice_fill(1, Bad { s: String.from_str("x") }) }`,
  ], deriveArenaStaticRuleCode("non_storable"));
  rej(`AT/e0329/field_read`, [`fn f(p: arena T) -> i64 { return p.v }`], deriveArenaStaticRuleCode("unproven_direct"));
  rej(`AT/e0329/field_write`, [`fn f(p: arena(mut) T) -> void { p.v = 2 }`], deriveArenaStaticRuleCode("unproven_direct"));
  rej(`AT/e0329/deref_read`, [`fn f(p: arena T) -> i64 { val x: T = *p; return x.v }`], deriveArenaStaticRuleCode("unproven_direct"));
  rej(`AT/e0329/slice_index_read`, [`fn f(s: arena []T) -> i64 { return s[0].v }`], deriveArenaStaticRuleCode("unproven_direct"));
  rej(`AT/e0329/slice_index_write`, [`fn f(s: arena(mut) []T) -> void { s[0].v = 2 }`], deriveArenaStaticRuleCode("unproven_direct"));
  rej(`AT/e0329/slice_for`, [`fn f(s: arena []T) -> i64 { var n: i64 = 0; for x in s { n = n + x.v }; return n }`], deriveArenaStaticRuleCode("unproven_direct"));
  rej(`AT/e0329/method_call`, [`fn f(p: arena T) -> i64 { return p.score() }`], deriveArenaStaticRuleCode("unproven_direct"));
  rej(`AT/e0331/nullable_ro`, [`fn f(p: arena? T) -> i64 { return 0 }`], deriveArenaStaticRuleCode("redundant_nullable"));
  rej(`AT/e0331/nullable_mut`, [`fn f(p: arena(mut)? T) -> i64 { return 0 }`], deriveArenaStaticRuleCode("redundant_nullable"));
  rej(`AT/e0331/nullable_slice`, [`fn f(s: arena? []T) -> i64 { return 0 }`], deriveArenaStaticRuleCode("redundant_nullable"));
  rej(`AT/e0331/nullable_mut_slice`, [`fn f(s: arena(mut)? []T) -> i64 { return 0 }`], deriveArenaStaticRuleCode("redundant_nullable"));
  rej(`AT/e0221/drop_ro_obj`, [`fn f(p: arena T) -> void { drop p }`], deriveArenaStaticRuleCode("drop_ptr"));
  rej(`AT/e0221/drop_mut_obj`, [`fn f(p: arena(mut) T) -> void { drop p }`], deriveArenaStaticRuleCode("drop_ptr"));
  rej(`AT/e0221/drop_str`, [`fn f(s: arena str) -> void { drop s }`], deriveArenaStaticRuleCode("drop_ptr"));
  rej(`AT/e0221/drop_ro_slice`, [`fn f(s: arena []T) -> void { drop s }`], deriveArenaStaticRuleCode("drop_ptr"));
  rej(`AT/e0221/drop_mut_slice`, [`fn f(s: arena(mut) []T) -> void { drop s }`], deriveArenaStaticRuleCode("drop_ptr"));
  acc(`AT/e0221/drop_bump_arena_ok`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  drop a`,
    `  return 1`,
    `}`,
  ], "1");
  rej(`AT/e0214/own_doc_arena_field`, [
    `fn f(own d: Doc) -> void { consumeArena(own d.a) }`,
  ], deriveArenaStaticRuleCode("partial_move"));
  // G-40：is null / match null 限 T?
  rej(`AT/g40/arena_is_null`, [`fn f(p: arena T) -> bool { return p is null }`], deriveArenaStaticRuleCode("null_pattern"));
  rej(`AT/g40/arena_match_null`, [`fn f(p: arena T) -> i64 {`, `  return match p {`, `    null -> 1`, `    _ -> 2`, `  }`, `}`], deriveArenaStaticRuleCode("null_pattern"));
  rej(`AT/g40/handle_is_null`, [`fn f(h: handle T) -> bool { return h is null }`], deriveArenaStaticRuleCode("null_pattern"));
  rej(`AT/g40/handle_match_null`, [`fn f(h: handle T) -> i64 {`, `  return match h {`, `    null -> 1`, `    _ -> 2`, `  }`, `}`], deriveArenaStaticRuleCode("null_pattern"));
  acc(`AT/g40/arena_eq_null_ok`, [
    `fn f() -> i64 {`,
    `  val p: arena T = null`,
    `  return if p == null { 1 } else { 0 }`,
    `}`,
  ], "1");
  return out;
}

/** E29（`AL/`、`AR/`）：Arena 生命周期锁、D261、默认轨错误面、G-39 链式可写、`@safe` 直访与告警/故障断言 */
function arenaRuleCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const rej = (id: string, lines: string[], code: string): void => {
    const text = [...A_PRELUDE, ...lines].join("\n");
    out.push({ cell: { id, source: text, expect: "reject", expectCode: code }, unit: unitOf(`rule/${id}`, text) });
  };
  const acc = (id: string, lines: string[], ret: string, opts?: { expectCode?: string; forbidWarn?: string[] }): void => {
    const text = [...A_PRELUDE, ...wrapArenaFallible(lines)].join("\n");
    out.push({
      cell: {
        id,
        source: text,
        expect: "accept",
        expectRet: ret,
        ...(opts?.expectCode !== undefined ? { expectCode: opts.expectCode } : {}),
        ...(opts?.forbidWarn !== undefined ? { forbidWarn: opts.forbidWarn } : {}),
        forbid: ["E0202", "E0106", "E0322", "E0324", "E0325", "E0328", "E0329", "E0345", "E0347", "E0348"],
      },
      unit: unitOf(`rule/${id}`, text),
    });
  };
  const accFault = (id: string, lines: string[]): void => {
    const text = [...A_PRELUDE, ...wrapArenaFallible(lines)].join("\n");
    out.push({
      cell: {
        id,
        source: text,
        expect: "accept",
        expectOutcome: "fault",
        forbid: ["E0202", "E0322", "E0324", "E0329", "E0345", "E0347", "E0348"],
      },
      unit: unitOf(`rule/${id}`, text),
    });
  };

  // ---- 1) 域生命周期锁（AL/）----
  for (const [opId, opStmt] of [["drop", "drop a"], ["rebind", "a = BumpArena.new(64)"], ["own", "consumeArena(own a)"]] as const) {
    rej(`AL/lock/val_get/${opId}`, [
      `fn f() -> i64 ! ArenaError {`,
      `  var a: BumpArena = BumpArena.new(64)`,
      `  val p: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
      `  val r: T = p.get()?`,
      `  ${opStmt}`,
      `  return r.v`,
      `}`,
    ], "E0202");
    rej(`AL/lock/val_get_mut/${opId}`, [
      `fn f() -> i64 ! ArenaError {`,
      `  var a: BumpArena = BumpArena.new(64)`,
      `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
      `  val g: T = p.get_mut()?`,
      `  ${opStmt}`,
      `  return g.v`,
      `}`,
    ], "E0202");
  }
  rej(`AL/lock/slice_get/drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 1, sub: Sub { v: 1 } })`,
    `  val xs: []T = s.get()?`,
    `  drop a`,
    `  return xs.len()`,
    `}`,
  ], "E0202");
  rej(`AL/lock/slice_get_mut/drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 1, sub: Sub { v: 1 } })`,
    `  val m: []T = s.get_mut()?`,
    `  drop a`,
    `  return m.len()`,
    `}`,
  ], "E0202");
  rej(`AL/lock/str_get/drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  drop a`,
    `  return s.len()`,
    `}`,
  ], "E0202");
  rej(`AL/lock/doc_prefix/drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  val d: Doc = Doc { a: BumpArena.new(64), root: null }`,
    `  val ts: arena str = d.a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  consumeDoc(own d)`,
    `  return s.len()`,
    `}`,
  ], "E0202");

  // 复制位（D261）与解锁对照正例
  acc(`AL/copy/var_get_drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 7, sub: Sub { v: 1 } }`,
    `  var r: T = p.get()?`,
    `  drop a`,
    `  r.v = r.v + 3`,
    `  return r.v`,
    `}`,
  ], "10");
  acc(`AL/copy/coalesce_get_drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 7, sub: Sub { v: 1 } }`,
    `  val opt: T? = null`,
    `  val r: T = opt ?? p.get()?`,
    `  drop a`,
    `  return r.v`,
    `}`,
  ], "7");
  acc(`AL/copy/get_opt_drop`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 8, sub: Sub { v: 1 } }`,
    `  val o: T? = p.get_opt()`,
    `  drop a`,
    `  return match o {`,
    `    some(x) -> x.v`,
    `    null -> 0`,
    `  }`,
    `}`,
  ], "8");
  acc(`AL/unlock/inner_block_drop`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 4, sub: Sub { v: 1 } }`,
    `  var out: i64 = 0`,
    `  if true {`,
    `    val g: T = p.get_mut()?`,
    `    g.v = 12`,
    `    out = g.v`,
    `  }`,
    `  drop a`,
    `  return out`,
    `}`,
  ], "12");
  acc(`AL/other_arena/drop_b`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a1: BumpArena = BumpArena.new(64)`,
    `  var a2: BumpArena = BumpArena.new(64)`,
    `  val p1: arena T = new arena(a1) T { v: 7, sub: Sub { v: 1 } }`,
    `  val r1: T = p1.get()?`,
    `  drop a2`,
    `  return r1.v`,
    `}`,
  ], "7");
  acc(`AL/pack/return_doc`, [
    `fn make_doc() -> Doc {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val r: arena(mut) T = new arena(a) T { v: 15, sub: Sub { v: 2 } }`,
    `  return Doc { a: own a, root: r }`,
    `}`,
    `fn f() -> i64 ! ArenaError {`,
    `  val d: Doc = make_doc()`,
    `  val r: T = d.root.get()?`,
    `  return r.v`,
    `}`,
  ], "15");

  // ---- 2) 默认轨读写与身份判等（AR/def/）----
  acc(`AR/def/get_read`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 11, sub: Sub { v: 1 } }`,
    `  val r: T = p.get()?`,
    `  return r.v`,
    `}`,
  ], "11");
  acc(`AR/def/get_opt_some`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 11, sub: Sub { v: 1 } }`,
    `  return match p.get_opt() {`,
    `    some(x) -> x.v`,
    `    null -> 0`,
    `  }`,
    `}`,
  ], "11");
  acc(`AR/def/get_opt_null`, [
    `fn f() -> i64 {`,
    `  val p: arena T = null`,
    `  return match p.get_opt() {`,
    `    some(x) -> x.v`,
    `    null -> 0`,
    `  }`,
    `}`,
  ], "0");
  acc(`AR/def/get_mut_write`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 10, sub: Sub { v: 1 } }`,
    `  if true {`,
    `    val g: T = p.get_mut()?`,
    `    g.v = 15`,
    `  }`,
    `  val r: T = p.get()?`,
    `  return r.v`,
    `}`,
  ], "15");
  acc(`AR/def/place_call_field`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 10, sub: Sub { v: 1 } }`,
    `  p.get_mut()?.v = 19`,
    `  val r: T = p.get()?`,
    `  return r.v`,
    `}`,
  ], "19");
  acc(`AR/def/set_obj`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 10, sub: Sub { v: 1 } }`,
    `  p.set(T { v: 23, sub: Sub { v: 2 } })?`,
    `  val r: T = p.get()?`,
    `  return r.v`,
    `}`,
  ], "23");
  acc(`AR/def/slice_get_read`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 7, sub: Sub { v: 1 } })`,
    `  val xs: []T = s.get()?`,
    `  return xs[0].v + xs[1].v`,
    `}`,
  ], "14");
  acc(`AR/def/slice_get_mut_elem`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 7, sub: Sub { v: 1 } })`,
    `  if true {`,
    `    val m: mut []T = s.get_mut()?`,
    `    m[1].v = 30`,
    `  }`,
    `  val xs: []T = s.get()?`,
    `  return xs[0].v + xs[1].v`,
    `}`,
  ], "37");
  acc(`AR/def/slice_at_get_mut`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 7, sub: Sub { v: 1 } })`,
    `  val e: arena(mut) T = s.at(1)`,
    `  e.get_mut()?.v = 40`,
    `  val r: T = e.get()?`,
    `  return r.v`,
    `}`,
  ], "40");
  acc(`AR/def/str_get_len`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val ts: arena str = a.alloc_str("jenny")`,
    `  val s: str = ts.get()?`,
    `  return s.len()`,
    `}`,
  ], "5");
  acc(`AR/def/eq_same`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p1: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  val p2: arena T = p1`,
    `  return if p1 == p2 { 1 } else { 0 }`,
    `}`,
  ], "1");
  acc(`AR/def/eq_diff`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val p1: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  val p2: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  return if p1 == p2 { 1 } else { 0 }`,
    `}`,
  ], "0");
  acc(`AR/def/eq_null_stale`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  drop a`,
    `  return if p == null { 1 } else { 0 }`,
    `}`,
  ], "1");

  // ---- 3) G-39 临时链式 get_mut()?.m() 双侧正反例（AR/g39/）----
  acc(`AR/g39/arena_chain_bump`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 10, sub: Sub { v: 1 } }`,
    `  return p.get_mut()?.bump(5)`,
    `}`,
  ], "15");
  acc(`AR/g39/arena_nested_bump`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 10, sub: Sub { v: 3 } }`,
    `  return p.get_mut()?.sub.bump(4)`,
    `}`,
  ], "7");
  acc(`AR/g39/slice_elem_bump`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 10, sub: Sub { v: 1 } })`,
    `  return s.get_mut()?[0].bump(6)`,
    `}`,
  ], "16");
  acc(`AR/g39/handle_chain_bump`, [
    `fn run_h() -> i64 ! HandleError {`,
    `  val o: handle(own) T = new handle T { v: 10, sub: Sub { v: 1 } }`,
    `  val w: handle T = o.weak()`,
    `  return w.get_mut()?.bump(4)`,
    `}`,
    `fn f() -> i64 { return run_h() catch { -1 } }`,
  ], "14");
  rej(`AR/g39/arena_ro_get_bump`, [
    `fn f(p: arena(mut) T) -> i64 ! ArenaError { return p.get()?.bump(1) }`,
  ], deriveArenaRuleCode("g39_ro_get"));
  rej(`AR/g39/handle_ro_get_bump`, [
    `fn f(h: handle T) -> i64 ! HandleError { return h.get()?.bump(1) }`,
  ], deriveArenaRuleCode("g39_ro_get"));
  rej(`AR/g39/arena_mut_arg_reject`, [
    `fn take(mut n: T) -> i64 { return n.v }`,
    `fn f(p: arena(mut) T) -> i64 ! ArenaError { return take(mut p.get_mut()?) }`,
  ], deriveArenaRuleCode("g39_mut_arg"));
  rej(`AR/g39/ro_arena_get_mut_bump`, [
    `fn f(ro: arena T) -> i64 ! ArenaError { return ro.get_mut()?.bump(1) }`,
  ], deriveArenaRuleCode("g39_ro_arena"));
  // G-39 临时接收者域锁边界（按用户决策 Q2 选 A 对齐现行规范）：
  // Arena 临时接收者 + own a 仍报 E0202；mut a 交出与句柄临时 guard + own o 不加静态锁（走运行期延迟释放 / Deferred）
  rej(`AR/g39/arena_temp_lock_own_a`, [
    `impl T { fn eat_a(mut self, own a: BumpArena) -> i64 { drop a; return self.v } }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  return p.get_mut()?.eat_a(own a)`,
    `}`,
  ], deriveArenaRuleCode("g39_temp_lock"));
  acc(`AR/g39/arena_temp_lock_mut_a`, [
    `impl T { fn eat_mut_a(mut self, mut a: BumpArena) -> i64 { a = BumpArena.new(64); self.v = self.v + 5; return self.v } }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  return p.get_mut()?.eat_mut_a(mut a)`,
    `}`,
  ], "6");
  rej(`AR/g39/slice_temp_lock_own_a`, [
    `impl T { fn eat_a(mut self, own a: BumpArena) -> i64 { drop a; return self.v } }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 1, sub: Sub { v: 1 } })`,
    `  return s.get_mut()?[0].eat_a(own a)`,
    `}`,
  ], deriveArenaRuleCode("g39_temp_lock"));
  acc(`AR/g39/handle_temp_lock_own_o`, [
    `impl T { fn eat_o(mut self, own o: handle(own) T) -> i64 { drop o; self.v = self.v + 5; return self.v } }`,
    `fn run_h() -> i64 ! HandleError {`,
    `  val o: handle(own) T = new handle T { v: 1, sub: Sub { v: 1 } }`,
    `  return o.get_mut()?.eat_o(own o)`,
    `}`,
    `fn f() -> i64 { return run_h() catch { -1 } }`,
  ], "6");
  rej(`AR/e0203/view_into_vec_from_arena`, [
    `fn f(a: BumpArena) -> i64 ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  var v: Vec<str> = Vec.new()`,
    `  v.push(s)`,
    `  return v.len()`,
    `}`,
  ], deriveArenaRuleCode("view_in_ref"));
  rej(`AR/e0203/view_into_heap_from_arena`, [
    `struct VBox { s: str }`,
    `fn f(a: BumpArena) -> i64 ! ArenaError {`,
    `  val ts: arena str = a.alloc_str("hi")`,
    `  val s: str = ts.get()?`,
    `  val b: heap VBox = new heap VBox { s: s }`,
    `  return b.s.len()`,
    `}`,
  ], deriveArenaRuleCode("view_in_ref"));

  // ---- 4) 默认轨运行期错误通道（ArenaError.Invalid / ArenaError.Borrowed，零隐式故障，AR/err/）----
  const errHelper = [
    `fn tag_err(e: ArenaError) -> i64 {`,
    `  return match e {`,
    `    ArenaError.Invalid -> 1`,
    `    ArenaError.Borrowed -> 2`,
    `  }`,
    `}`,
  ];
  acc(`AR/err/stale_get`, [
    ...errHelper,
    `fn try_get(p: arena T) -> i64 ! ArenaError { val r: T = p.get()?; return r.v }`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  drop a`,
    `  return try_get(p) catch e { tag_err(e) }`,
    `}`,
  ], "1");
  acc(`AR/err/stale_get_mut`, [
    ...errHelper,
    `fn try_gm(p: arena(mut) T) -> i64 ! ArenaError { val g: T = p.get_mut()?; return g.v }`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  drop a`,
    `  return try_gm(p) catch e { tag_err(e) }`,
    `}`,
  ], "1");
  acc(`AR/err/stale_set`, [
    ...errHelper,
    `fn try_set(p: arena(mut) T) -> i64 ! ArenaError { p.set(T { v: 2, sub: Sub { v: 1 } })?; return 9 }`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  drop a`,
    `  return try_set(p) catch e { tag_err(e) }`,
    `}`,
  ], "1");
  acc(`AR/err/stale_get_opt`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  drop a`,
    `  return match p.get_opt() {`,
    `    some(x) -> x.v`,
    `    null -> 1`,
    `  }`,
    `}`,
  ], "1");
  acc(`AR/err/null_get`, [
    ...errHelper,
    `fn try_get(p: arena T) -> i64 ! ArenaError { val r: T = p.get()?; return r.v }`,
    `fn f() -> i64 {`,
    `  val p: arena T = null`,
    `  return try_get(p) catch e { tag_err(e) }`,
    `}`,
  ], "1");
  acc(`AR/err/borrowed_mut_mut`, [
    ...errHelper,
    `fn try_gm(p: arena(mut) T) -> i64 ! ArenaError { val g: T = p.get_mut()?; return g.v }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  val g: T = p.get_mut()?`,
    `  val res: i64 = try_gm(p) catch e { tag_err(e) }`,
    `  return res + g.v - 1`,
    `}`,
  ], "2");
  acc(`AR/err/borrowed_read_mut`, [
    ...errHelper,
    `fn try_gm(p: arena(mut) T) -> i64 ! ArenaError { val g: T = p.get_mut()?; return g.v }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  val r: T = p.get()?`,
    `  val res: i64 = try_gm(p) catch e { tag_err(e) }`,
    `  return res + r.v - 1`,
    `}`,
  ], "2");
  acc(`AR/err/borrowed_mut_read`, [
    ...errHelper,
    `fn try_get(p: arena T) -> i64 ! ArenaError { val r: T = p.get()?; return r.v }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  val g: T = p.get_mut()?`,
    `  val res: i64 = try_get(p) catch e { tag_err(e) }`,
    `  return res + g.v - 1`,
    `}`,
  ], "2");
  acc(`AR/err/borrowed_mut_set`, [
    ...errHelper,
    `fn try_set(p: arena(mut) T) -> i64 ! ArenaError { p.set(T { v: 9, sub: Sub { v: 1 } })?; return 9 }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  val g: T = p.get_mut()?`,
    `  val res: i64 = try_set(p) catch e { tag_err(e) }`,
    `  return res + g.v - 1`,
    `}`,
  ], "2");
  acc(`AR/err/borrowed_mut_chain`, [
    ...errHelper,
    `fn try_bump(p: arena(mut) T) -> i64 ! ArenaError { return p.get_mut()?.bump(1) }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  val g: T = p.get_mut()?`,
    `  val res: i64 = try_bump(p) catch e { tag_err(e) }`,
    `  return res + g.v - 1`,
    `}`,
  ], "2");
  acc(`AR/err/borrowed_read_read_ok`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 10, sub: Sub { v: 1 } }`,
    `  val r1: T = p.get()?`,
    `  val r2: T = p.get()?`,
    `  return r1.v + r2.v`,
    `}`,
  ], "20");
  acc(`AR/err/borrowed_mut_get_opt_null`, [
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 10, sub: Sub { v: 1 } }`,
    `  val g: T = p.get_mut()?`,
    `  val res: i64 = match p.get_opt() {`,
    `    some(x) -> x.v`,
    `    null -> 1`,
    `  }`,
    `  return res + g.v - 10`,
    `}`,
  ], "1");

  // ---- 5) @safe 直访、告警 W0306/W0307 与运行期故障（AR/safe/）----
  acc(`AR/safe/fn_field_rw`, [
    `@safe("a lives in f")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 5, sub: Sub { v: 1 } }`,
    `  p.v = p.v + 7`,
    `  return p.v`,
    `}`,
  ], "12", { forbidWarn: ["W0307"] });
  acc(`AR/safe/stmt_field_rw`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 6, sub: Sub { v: 1 } }`,
    `  @safe("a alive") p.v = 13`,
    `  @safe("a alive") val x: i64 = p.v`,
    `  return x`,
    `}`,
  ], "13", { forbidWarn: ["W0307"] });
  acc(`AR/safe/deref_rw`, [
    `@safe("a alive")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  *p = T { v: 9, sub: Sub { v: 2 } }`,
    `  val x: T = *p`,
    `  return x.v`,
    `}`,
  ], "9", { forbidWarn: ["W0307"] });
  acc(`AR/safe/method_call`, [
    `@safe("a alive")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 10, sub: Sub { v: 1 } }`,
    `  return p.bump(4)`,
    `}`,
  ], "14", { forbidWarn: ["W0307"] });
  acc(`AR/safe/slice_elem_rw`, [
    `@safe("a alive")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 1, sub: Sub { v: 1 } })`,
    `  s[0].v = 8`,
    `  s[1].v = 9`,
    `  return s[0].v + s[1].v`,
    `}`,
  ], "17", { forbidWarn: ["W0307"] });
  acc(`AR/safe/slice_for_sum`, [
    `@safe("a alive")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena []T = a.alloc_slice_fill(2, T { v: 5, sub: Sub { v: 1 } })`,
    `  var acc: i64 = 0`,
    `  for x in s { acc = acc + x.v }`,
    `  return acc`,
    `}`,
  ], "10", { forbidWarn: ["W0307"] });
  acc(`AR/safe/mut_arg_field`, [
    `@safe("a alive")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 10, sub: Sub { v: 1 } }`,
    `  incI64(mut p.v)`,
    `  return p.v`,
    `}`,
  ], "11", { forbidWarn: ["W0307"] });
  rej(`AR/safe/closure_not_inherited`, [
    `@safe("fn safe does not enter closure")`,
    `fn f(p: arena T) -> i64 {`,
    `  val c: fn() -> i64 = fn[p]() -> i64 { return p.v }`,
    `  return c()`,
    `}`,
  ], "E0329");
  rej(`AR/safe/stmt_scope_not_leaked`, [
    `fn f(p: arena T) -> i64 {`,
    `  @safe("only first stmt") val x: i64 = p.v`,
    `  return x + p.v`,
    `}`,
  ], "E0329");
  rej(`AR/safe/ro_write_still_e0324`, [
    `@safe("cannot waive E0324")`,
    `fn f(ro: arena T) -> void { ro.v = 2 }`,
  ], "E0324");
  rej(`AR/safe/unbox_still_e0216`, [
    `@safe("cannot waive E0216")`,
    `fn f(p: arena T) -> i64 { val x: T = p; return x.v }`,
  ], "E0216");
  acc(`AR/safe/w0307_unused`, [
    `@safe("unused attr")`,
    `fn f() -> i64 { return 1 }`,
  ], "1", { expectCode: "W0307" });
  acc(`AR/safe/w0306_narrow_slice`, [
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 1, sub: Sub { v: 1 } })`,
    `  val ro: arena []T = s`,
    `  return ro.len()`,
    `}`,
  ], "2", { expectCode: "W0306" });
  acc(`AR/safe/w0306_suppressed_by_safe`, [
    `@safe("no aliasing write")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(128)`,
    `  val s: arena(mut) []T = a.alloc_slice_fill(2, T { v: 1, sub: Sub { v: 1 } })`,
    `  val ro: arena []T = s`,
    `  return ro.len()`,
    `}`,
  ], "2", { forbidWarn: ["W0306", "W0307"] });
  accFault(`AR/safe/stale_access_fault`, [
    `@safe("deliberate stale access")`,
    `fn f() -> i64 {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  drop a`,
    `  return p.v`,
    `}`,
  ]);
  accFault(`AR/safe/borrow_conflict_fault`, [
    `@safe("deliberate write while mut borrowed")`,
    `fn write_p(p: arena(mut) T) -> void { p.v = 9 }`,
    `fn f() -> i64 ! ArenaError {`,
    `  var a: BumpArena = BumpArena.new(64)`,
    `  val p: arena(mut) T = new arena(a) T { v: 1, sub: Sub { v: 1 } }`,
    `  val g: T = p.get_mut()?`,
    `  write_p(p)`,
    `  return g.v`,
    `}`,
  ]);
  return out;
}

/** E29（`TUP/`）：P-29 §5.2 元组 × 参数三态 × 分量操作全表（与结构体同形格并列 + D233 视图分量 + Q1 拍板兄弟分量） */
function tupleRuleCells(): { cell: Cell; unit: Unit }[] {
  const out: { cell: Cell; unit: Unit }[] = [];
  const PRE = [
    `struct Hold { v: Vec<i64>, n: i64 }`,
    `struct Hold2 { a: Vec<i64>, b: Vec<i64> }`,
    `struct ViewHold { s: []i64, n: i64 }`,
    `enum PairE { A(Vec<i64>, Vec<i64>), K(Vec<i64>, i64), B }`,
    `fn sink_v(own v: Vec<i64>) -> void {}`,
    `fn write_s(mut s: []i64) -> void {}`,
  ];
  const rej = (id: string, lines: string[], code: string, forbid?: string[]): void => {
    const text = [...PRE, ...lines].join("\n");
    out.push({
      cell: { id, source: text, expect: "reject", expectCode: code, ...(forbid !== undefined ? { forbid } : {}) },
      unit: unitOf(`rule/${id}`, text),
    });
  };
  const acc = (id: string, lines: string[], ret?: string): void => {
    const text = [...PRE, ...lines].join("\n");
    out.push({
      cell: {
        id,
        source: text,
        expect: "accept",
        ...(ret !== undefined ? { expectRet: ret } : {}),
        forbid: ["E0105", "E0106", "E0201", "E0211", "E0214", "E0216", "E0339", "E0345", "E0348"],
      },
      unit: unitOf(`rule/${id}`, text),
    });
  };

  // 1) 读 / 写 / own 部分移出（元组 vs 结构体并列）
  acc("TUP/ro/read_tup", [`fn g(t: (i64, bool)) -> i64 { return t.p0 }`, `fn f() -> i64 { return g((7, true)) }`], "7");
  acc("TUP/ro/read_struct", [`fn g(h: Hold) -> i64 { return h.n }`, `fn f() -> i64 { return g(Hold { v: Vec.new(), n: 7 }) }`], "7");
  rej("TUP/ro/write_tup", [`fn f(t: (i64, bool)) -> void { t.p0 = 5 }`], "E0106", ["E0348"]);
  rej("TUP/ro/write_struct", [`fn f(h: Hold) -> void { h.n = 5 }`], "E0106", ["E0348"]);
  acc("TUP/mut/write_tup", [`fn g(mut t: (i64, bool)) -> i64 { t.p0 = 9; return t.p0 }`, `fn f() -> i64 { var t: (i64, bool) = (1, true); return g(mut t) }`], "9");
  acc("TUP/own/write_tup", [`fn g(own t: (i64, bool)) -> i64 { var u: (i64, bool) = t; u.p0 = 11; return u.p0 }`, `fn f() -> i64 { return g((1, true)) }`], "11");
  rej("TUP/val/write_tup", [`fn f() -> void { val t: (i64, bool) = (1, true); t.p0 = 2 }`], "E0106", ["E0348"]);

  rej("TUP/ro/own_field_tup", [`fn f(t: (Vec<i64>, i64)) -> void { sink_v(own t.p0) }`], "E0211");
  rej("TUP/ro/own_field_struct", [`fn f(h: Hold) -> void { sink_v(own h.v) }`], "E0211");
  rej("TUP/mut/own_field_tup", [`fn f(mut t: (Vec<i64>, i64)) -> void { sink_v(own t.p0) }`], "E0211");
  rej("TUP/own/own_field_tup", [`fn f(own t: (Vec<i64>, i64)) -> void { sink_v(own t.p0) }`], "E0214");
  rej("TUP/own/own_field_struct", [`fn f(own h: Hold) -> void { sink_v(own h.v) }`], "E0214");
  rej("TUP/heap/own_field_tup", [`fn f(own h: heap (Vec<i64>, i64)) -> void { sink_v(own h.p0) }`], "E0214");
  rej("TUP/heap/own_field_struct", [`fn f(own h: heap Hold) -> void { sink_v(own h.v) }`], "E0214");
  rej("TUP/oob/read_tup", [`fn f(t: (i64, bool)) -> i64 { return t.p5 }`], "E0339", ["E0348"]);
  rej("TUP/oob/write_tup", [`fn f(mut t: (i64, bool)) -> void { t.p5 = 1 }`], "E0339", ["E0348"]);

  // 2) 可空 ?. 与 heap 自动解引用
  acc("TUP/opt/read_tup", [`fn g(t: (i64, bool)?) -> i64 { return t?.p0 ?? 0 }`, `fn f() -> i64 { return g((8, true)) }`], "8");
  acc("TUP/heap/read_tup", [`fn f() -> i64 { val h: heap (i64, bool) = new heap (13, true); return h.p0 }`], "13");
  acc("TUP/heap/write_tup", [`fn f() -> i64 { var h: heap (i64, bool) = new heap (1, true); h.p0 = 14; return h.p0 }`], "14");
  rej("TUP/heap/pattern_tup", [`fn f(h: heap (i64, bool)) -> i64 { val (a, b) = h; return a }`], "E0216");

  // 3) D233 S4a 视图分量（元组 vs 结构体并列）
  rej("TUP/view/idx_write_tup", [`fn f(a: [2]i64) -> void { var t: ([]i64, i64) = (a.as_slice(), 1); t.p0[0] = 2 }`], "E0106", ["E0348"]);
  rej("TUP/view/idx_write_struct", [`fn f(a: [2]i64) -> void { var h: ViewHold = ViewHold { s: a.as_slice(), n: 1 }; h.s[0] = 2 }`], "E0106", ["E0348"]);
  rej("TUP/view/mut_pass_tup", [`fn f(a: [2]i64) -> void { var t: ([]i64, i64) = (a.as_slice(), 1); write_s(mut t.p0) }`], "E0106", ["E0348"]);
  rej("TUP/view/mut_pass_struct", [`fn f(a: [2]i64) -> void { var h: ViewHold = ViewHold { s: a.as_slice(), n: 1 }; write_s(mut h.s) }`], "E0106", ["E0348"]);

  // 4) val 解构（不带 own 借用 vs 带 own 消费 vs M2 宿主复用 vs D165 不可消费宿主）
  acc("TUP/val/borrow_ro_tup", [`fn g(t: (Vec<i64>, i64)) -> i64 { val (v, n) = t; return v.len() + n + t.p1 }`, `fn f() -> i64 { return g((Vec.new(), 5)) }`], "10");
  acc("TUP/val/borrow_own_tup", [`fn g(own t: (Vec<i64>, i64)) -> i64 { val (v, n) = t; return v.len() + n + t.p1 }`, `fn f() -> i64 { return g((Vec.new(), 5)) }`], "10");
  acc("TUP/val/own_ok_tup", [`fn g(own t: (Vec<i64>, i64)) -> i64 { val (own v, n) = t; return v.len() + n }`, `fn f() -> i64 { return g((Vec.new(), 6)) }`], "6");
  acc("TUP/val/own_ok_struct", [`fn g(own h: Hold) -> i64 { val Hold { own v, n } = h; return v.len() + n }`, `fn f() -> i64 { return g(Hold { v: Vec.new(), n: 6 }) }`], "6");

  rej("TUP/val/own_ro_tup", [`fn f(t: (Vec<i64>, i64)) -> i64 { val (own v, n) = t; return v.len() + n }`], "E0211");
  rej("TUP/val/own_ro_struct", [`fn f(h: Hold) -> i64 { val Hold { own v, n } = h; return v.len() + n }`], "E0211");
  rej("TUP/val/own_mut_tup", [`fn f(mut t: (Vec<i64>, i64)) -> i64 { val (own v, n) = t; return v.len() + n }`], "E0211");
  rej("TUP/val/own_mut_struct", [`fn f(mut h: Hold) -> i64 { val Hold { own v, n } = h; return v.len() + n }`], "E0211");
  rej("TUP/val/own_reuse_tup", [`fn f(own t: (Vec<i64>, i64)) -> i64 { val (own v, n) = t; return v.len() + n + t.p1 }`], "E0201");
  rej("TUP/val/own_reuse_struct", [`fn f(own h: Hold) -> i64 { val Hold { own v, n } = h; return v.len() + n + h.n }`], "E0201");

  // 5) Q1=B 混用 own + 非 own UniqueMove 兄弟分量（val / match / is）
  rej("TUP/q1/val_mixed_tup", [`fn f(own t: (Vec<i64>, Vec<i64>)) -> i64 { val (own a, b) = t; return a.len() + b.len() }`], "E0201");
  rej("TUP/q1/val_mixed_struct", [`fn f(own h: Hold2) -> i64 { val Hold2 { own a, b } = h; return a.len() + b.len() }`], "E0201");
  rej("TUP/q1/match_mixed_tup", [`fn f(own t: (Vec<i64>, Vec<i64>)) -> i64 { return match t { (own a, b) -> a.len() + b.len() } }`], "E0201");
  rej("TUP/q1/match_mixed_enum", [`fn f(own e: PairE) -> i64 { return match e { PairE.A(own a, b) -> a.len() + b.len() _ -> 0 } }`], "E0201");
  rej("TUP/q1/if_is_mixed_enum", [`fn f(own e: PairE) -> i64 { if e is PairE.A(own a, b) { return a.len() + b.len() }; return 0 }`], "E0201");
  acc("TUP/q1/val_wild_ok", [`fn f() -> i64 { var a: Vec<i64> = Vec.new(); a.push(1); var b: Vec<i64> = Vec.new(); b.push(2); val t: (Vec<i64>, Vec<i64>) = (own a, own b); val (own x, _) = t; return x.len() }`], "1");

  return out;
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

/** 只驱动被测函数 f：帮手（ev/take/id 等）的运行不干扰矩阵结论；
    fresh=true 时重解析源码——AST 上没有检查器注解，与 `jenny run` 同路径 */
function execute(u: Unit, asts: import("../src/frontend/surface_ast.ts").ModuleFile[], expectRet?: string, fresh = false, source?: string): { outcomes: TestOutcome[]; retDetail?: string } {
  const inputs = fresh && source !== undefined
    ? parseSource(source, `${u.id}.jn`).inputs.map((i) => ({ file: i.ast.span.file, ast: i.ast }))
    : asts.map((ast) => ({ file: ast.span.file, ast }));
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
    const { verdict, codes, asts, warnings } = checkerVerdict(unit);
    // 台账 D152：expectCode 是告警码（W 开头）的格——被接受（零错误）、jrt 干净，且告警必须出现；矩阵此前不记告警
    const warnCell = cell.expectCode !== undefined && cell.expectCode.startsWith("W");
    let v: Verdict;
    if (verdict === "rejected") {
      const codeOk = cell.expectCode === undefined || codes.some((c) => c.startsWith(cell.expectCode!));
      v = codeOk
        ? { id: cell.id, matrix, status: "reject", codes, detail: "" }
        : { id: cell.id, matrix, status: "wrongcode", codes, detail: `拒绝但期望码 ${cell.expectCode} 未命中（实得 ${codes.join(",")}）` };
    } else if (verdict === "accepted") {
      const { outcomes, retDetail } = execute(unit, asts, cell.expectRet, cell.fresh ?? false, cell.source);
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
    // R11：forbid 命中即缺陷（级联诊断锁）。expectCode 只要求出现，多出来的码本来不算失败。
    const forbidHit = cell.forbid?.find((fc) => [...codes, ...warnings].some((c) => c.startsWith(fc)));
    const warnHit = cell.forbidWarn?.find((fc) => warnings.some((c) => c.startsWith(fc)));
    if (warnCell) {
      const got = warnings.some((c) => c.startsWith(cell.expectCode!));
      if (v.status !== "accept_clean" || !got || forbidHit !== undefined) {
        v = { ...v, status: "wrongcode", detail: [v.detail, got ? "" : `期望告警 ${cell.expectCode} 未出现（告警：${warnings.join(",") || "无"}）`, forbidHit !== undefined ? `出现禁止码 ${forbidHit}` : ""].filter((x) => x !== "").join(" ") };
        bad.push(v);
      }
    } else if (warnHit !== undefined) {
      v = { ...v, status: "wrongcode", detail: [v.detail, `出现禁止告警 ${warnHit}`].filter((x) => x !== "").join(" ") };
      bad.push(v);
    } else if (forbidHit !== undefined) {
      v = {
        ...v,
        status: "wrongcode",
        detail: [v.detail, `出现禁止码 ${forbidHit}`].filter((s) => s !== "").join(" "),
      };
      bad.push(v);
    } else if (cell.expectCode !== undefined) {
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

// ============================================================================
// SH/ 段（B2a T-20261127-jrt-strict-eq-binop）：控制流四壳正交矩阵（80 格）
// 维度：{if, match, catch, ??} × {exp, noexp, top_disc, nest_disc} × {lit, typed, mix_cont, cross_fam}
// 接受格全部断言 expectRet 精确值并锁 forbid 诊断码；拒绝格锁 E0313 / E0345。
// ============================================================================
function shellTypeCells(): { cell: Cell; unit: Unit }[] {
  const pre = [
    `pub error E1 { X }`,
    `fn ei64(fail: bool) -> i64 ! E1 { if fail { raise E1.X }; return 10 }`,
    `fn ef64(fail: bool) -> f64 ! E1 { if fail { raise E1.X }; return 1.5 }`,
    `fn etup(fail: bool) -> (i64, i64) ! E1 { if fail { raise E1.X }; return (10, 20) }`,
    `fn eu8t(fail: bool) -> (u8, u8) ! E1 { if fail { raise E1.X }; return (10, 20) }`,
    `fn fi() -> i64 { return 1 }`,
    `fn fb() -> bool { return true }`,
  ].join("\n");
  interface ShCase {
    readonly id: string;
    readonly body: string;
    readonly expect: "accept" | "reject";
    readonly code?: string;
    readonly ret?: string;
    readonly retTy?: string;
  }
  const cases: readonly ShCase[] = [
    // if (20 格：exp 6 + noexp 6 + top_disc 4 + nest_disc 4)
    { id: "SH/if/exp/lit", body: `val r: i64 = if true { 7 } else { 8 }\nreturn r`, expect: "accept", ret: "7" },
    { id: "SH/if/exp/lit_oob", body: `val r: u8 = if true { 1 } else { 300 }\nreturn 0`, expect: "reject", code: "E0313" },
    { id: "SH/if/exp/typed", body: `val a: i64 = 3\nval b: i64 = 9\nval r: i64 = if false { a } else { b }\nreturn r`, expect: "accept", ret: "9" },
    { id: "SH/if/exp/mix_cont_ok", body: `val t: (i64, i64) = (1, 2)\nval r: (i64, i64) = if false { t } else { (3, 4) }\nreturn r.p0`, expect: "accept", ret: "3" },
    { id: "SH/if/exp/mix_cont_bad", body: `val t: (i64, i64) = (1, 2)\nval r: (i64, i64) = if false { t } else { (2.5, 4) }\nreturn r.p0`, expect: "reject", code: "E0313" },
    { id: "SH/if/exp/cross_fam", body: `val r: i64 = if true { 1 } else { true }\nreturn r`, expect: "reject", code: "E0345" },
    { id: "SH/if/noexp/lit", body: `return (if true { 7 } else { 8 }) + 1`, expect: "accept", ret: "8" },
    { id: "SH/if/noexp/typed", body: `val a: i64 = 3\nval b: i64 = 9\nreturn (if false { a } else { b }) + 1`, expect: "accept", ret: "10" },
    { id: "SH/if/noexp/mix_cont_ok", body: `val t: (i64, i64) = (1, 2)\nreturn (if false { t } else { (3, 4) }).p0`, expect: "accept", ret: "3" },
    { id: "SH/if/noexp/mix_cont_bad_f", body: `val t: (i64, i64) = (1, 2)\nreturn (if false { t } else { (2.5, 4) }).p0`, expect: "reject", code: "E0313" },
    { id: "SH/if/noexp/mix_cont_bad_u8", body: `val t: (u8, u8) = (1, 2)\nreturn (if false { t } else { (300, 4) }).p0.as<i64>()`, expect: "reject", code: "E0313" },
    { id: "SH/if/noexp/cross_fam", body: `val b: bool = (if true { 1 } else { true }) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", code: "E0345" },
    { id: "SH/if/top_disc/lit", body: `if true { 1 } else { 2 }\nreturn 11`, expect: "accept", ret: "11" },
    { id: "SH/if/top_disc/typed", body: `if true { fi() } else { fi() }\nreturn 12`, expect: "accept", ret: "12" },
    { id: "SH/if/top_disc/mix_cont", body: `val t: (i64, i64) = (1, 2)\nif true { t } else { (3, 4) }\nreturn 13`, expect: "accept", ret: "13" },
    { id: "SH/if/top_disc/cross_fam", body: `if true { fi() } else { fb() }\nreturn 14`, expect: "accept", ret: "14" },
    { id: "SH/if/nest_disc/lit", body: `if true { if false { 1 } else { 2 } } else { }\nreturn 21`, expect: "accept", ret: "21" },
    { id: "SH/if/nest_disc/typed", body: `if true { if false { fi() } else { fi() } } else { }\nreturn 22`, expect: "accept", ret: "22" },
    { id: "SH/if/nest_disc/mix_cont", body: `val t: (i64, i64) = (1, 2)\nif true { if false { t } else { (3, 4) } } else { }\nreturn 23`, expect: "accept", ret: "23" },
    { id: "SH/if/nest_disc/cross_fam", body: `if true { if false { fi() } else { fb() } } else { }\nreturn 24`, expect: "accept", ret: "24" },

    // match (19 格：exp 6 + noexp 5 + top_disc 4 + nest_disc 4)
    { id: "SH/match/exp/lit", body: `val k: i64 = 1\nval r: i64 = match k { 0 -> { 7 } _ -> { 8 } }\nreturn r`, expect: "accept", ret: "8" },
    { id: "SH/match/exp/lit_oob", body: `val k: i64 = 1\nval r: u8 = match k { 0 -> { 1 } _ -> { 300 } }\nreturn 0`, expect: "reject", code: "E0313" },
    { id: "SH/match/exp/typed", body: `val k: i64 = 0\nval a: i64 = 3\nval b: i64 = 9\nval r: i64 = match k { 0 -> { a } _ -> { b } }\nreturn r`, expect: "accept", ret: "3" },
    { id: "SH/match/exp/mix_cont_ok", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nval r: (i64, i64) = match k { 0 -> { t } _ -> { (5, 6) } }\nreturn r.p0`, expect: "accept", ret: "5" },
    { id: "SH/match/exp/mix_cont_bad", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nval r: (i64, i64) = match k { 0 -> { t } _ -> { (2.5, 6) } }\nreturn r.p0`, expect: "reject", code: "E0313" },
    { id: "SH/match/exp/cross_fam", body: `val k: i64 = 1\nval r: i64 = match k { 0 -> { 1 } _ -> { true } }\nreturn r`, expect: "reject", code: "E0345" },
    { id: "SH/match/noexp/lit", body: `val k: i64 = 1\nreturn (match k { 0 -> { 7 } _ -> { 8 } }) + 1`, expect: "accept", ret: "9" },
    { id: "SH/match/noexp/typed", body: `val k: i64 = 0\nval a: i64 = 3\nval b: i64 = 9\nreturn (match k { 0 -> { a } _ -> { b } }) + 1`, expect: "accept", ret: "4" },
    { id: "SH/match/noexp/mix_cont_ok", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nreturn (match k { 0 -> { t } _ -> { (5, 6) } }).p0`, expect: "accept", ret: "5" },
    { id: "SH/match/noexp/mix_cont_bad", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nreturn (match k { 0 -> { t } _ -> { (2.5, 6) } }).p0`, expect: "reject", code: "E0313" },
    { id: "SH/match/noexp/cross_fam", body: `val k: i64 = 1\nval b: bool = (match k { 0 -> { 1 } _ -> { true } }) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", code: "E0345" },
    { id: "SH/match/top_disc/lit", body: `val k: i64 = 1\nmatch k { 0 -> { 1 } _ -> { 2 } }\nreturn 31`, expect: "accept", ret: "31" },
    { id: "SH/match/top_disc/typed", body: `val k: i64 = 1\nmatch k { 0 -> { fi() } _ -> { fi() } }\nreturn 32`, expect: "accept", ret: "32" },
    { id: "SH/match/top_disc/mix_cont", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nmatch k { 0 -> { t } _ -> { (3, 4) } }\nreturn 33`, expect: "accept", ret: "33" },
    { id: "SH/match/top_disc/cross_fam", body: `val k: i64 = 1\nmatch k { 0 -> { fi() } _ -> { fb() } }\nreturn 34`, expect: "accept", ret: "34" },
    { id: "SH/match/nest_disc/lit", body: `val k: i64 = 1\nif true { match k { 0 -> { 1 } _ -> { 2 } } } else { }\nreturn 41`, expect: "accept", ret: "41" },
    { id: "SH/match/nest_disc/typed", body: `val k: i64 = 1\nif true { match k { 0 -> { fi() } _ -> { fi() } } } else { }\nreturn 42`, expect: "accept", ret: "42" },
    { id: "SH/match/nest_disc/mix_cont", body: `val k: i64 = 1\nval t: (i64, i64) = (1, 2)\nif true { match k { 0 -> { t } _ -> { (3, 4) } } } else { }\nreturn 43`, expect: "accept", ret: "43" },
    { id: "SH/match/nest_disc/cross_fam", body: `val k: i64 = 1\nif true { match k { 0 -> { fi() } _ -> { fb() } } } else { }\nreturn 44`, expect: "accept", ret: "44" },

    // catch (19 格：exp 6 + noexp 5 + top_disc 4 + nest_disc 4)
    { id: "SH/catch/exp/lit", body: `val r: i64 = ei64(true) catch 7\nreturn r`, expect: "accept", ret: "7" },
    { id: "SH/catch/exp/lit_oob", body: `val r: (u8, u8) = eu8t(true) catch (300, 1)\nreturn 0`, expect: "reject", code: "E0313" },
    { id: "SH/catch/exp/typed", body: `val b: i64 = 9\nval r: i64 = ei64(true) catch b\nreturn r`, expect: "accept", ret: "9" },
    { id: "SH/catch/exp/mix_cont_ok", body: `val r: (i64, i64) = etup(true) catch (5, 6)\nreturn r.p0`, expect: "accept", ret: "5" },
    { id: "SH/catch/exp/mix_cont_bad", body: `val r: (i64, i64) = etup(true) catch (2.5, 6)\nreturn r.p0`, expect: "reject", code: "E0313" },
    { id: "SH/catch/exp/cross_fam", body: `val r: i64 = ei64(true) catch true\nreturn r`, expect: "reject", code: "E0345" },
    { id: "SH/catch/noexp/lit", body: `return (ei64(true) catch 7) + 1`, expect: "accept", ret: "8" },
    { id: "SH/catch/noexp/typed", body: `val b: i64 = 9\nreturn (ei64(true) catch b) + 1`, expect: "accept", ret: "10" },
    { id: "SH/catch/noexp/mix_cont_ok", body: `return (etup(true) catch (5, 6)).p0`, expect: "accept", ret: "5" },
    { id: "SH/catch/noexp/mix_cont_bad", body: `return (etup(true) catch (2.5, 6)).p0`, expect: "reject", code: "E0313" },
    { id: "SH/catch/noexp/cross_fam", body: `val b: bool = (ei64(true) catch true) == true\nreturn if b { 1 } else { 0 }`, expect: "reject", code: "E0345" },
    { id: "SH/catch/top_disc/lit", body: `ei64(true) catch 7\nreturn 51`, expect: "accept", ret: "51" },
    { id: "SH/catch/top_disc/typed", body: `ei64(true) catch fi()\nreturn 52`, expect: "accept", ret: "52" },
    { id: "SH/catch/top_disc/mix_cont", body: `etup(true) catch (3, 4)\nreturn 53`, expect: "accept", ret: "53" },
    { id: "SH/catch/top_disc/cross_fam", body: `ei64(true) catch fb()\nreturn 54`, expect: "accept", ret: "54" },
    { id: "SH/catch/nest_disc/lit", body: `if true { ei64(true) catch 7 } else { }\nreturn 61`, expect: "accept", ret: "61" },
    { id: "SH/catch/nest_disc/typed", body: `if true { ei64(true) catch fi() } else { }\nreturn 62`, expect: "accept", ret: "62" },
    { id: "SH/catch/nest_disc/mix_cont", body: `if true { etup(true) catch (3, 4) } else { }\nreturn 63`, expect: "accept", ret: "63" },
    { id: "SH/catch/nest_disc/cross_fam", body: `if true { ei64(true) catch fb() } else { }\nreturn 64`, expect: "accept", ret: "64" },

    // ?? (22 格：exp 6 + noexp 8 + top_disc 4 + nest_disc 4)
    { id: "SH/coal/exp/lit", body: `val o: i64? = null\nval r: i64 = o ?? 7\nreturn r`, expect: "accept", ret: "7" },
    { id: "SH/coal/exp/lit_oob", body: `val o: u8? = null\nval r: u8 = o ?? 300\nreturn 0`, expect: "reject", code: "E0313" },
    { id: "SH/coal/exp/typed", body: `val o: i64? = null\nval b: i64 = 9\nval r: i64 = o ?? b\nreturn r`, expect: "accept", ret: "9" },
    { id: "SH/coal/exp/mix_cont_ok", body: `val o: (i64, i64)? = null\nval r: (i64, i64) = o ?? (5, 6)\nreturn r.p0`, expect: "accept", ret: "5" },
    { id: "SH/coal/exp/mix_cont_bad", body: `val o: (i64, i64)? = null\nval r: (i64, i64) = o ?? (2.5, 6)\nreturn r.p0`, expect: "reject", code: "E0313" },
    { id: "SH/coal/exp/cross_fam", body: `val o: i64? = null\nval r: i64 = o ?? true\nreturn r`, expect: "reject", code: "E0345" },
    { id: "SH/coal/noexp/lit", body: `val o: i64? = null\nreturn (o ?? 7) + 1`, expect: "accept", ret: "8" },
    { id: "SH/coal/noexp/typed", body: `val o: i64? = null\nval b: i64 = 9\nreturn (o ?? b) + 1`, expect: "accept", ret: "10" },
    { id: "SH/coal/noexp/mix_cont_ok", body: `val o: (i64, i64)? = null\nreturn (o ?? (5, 6)).p0`, expect: "accept", ret: "5" },
    { id: "SH/coal/noexp/mix_cont_bad_f", body: `val o: (i64, i64)? = null\nreturn (o ?? (2.5, 6)).p0`, expect: "reject", code: "E0313" },
    { id: "SH/coal/noexp/mix_cont_bad_u8", body: `val o: (u8, u8)? = null\nreturn (o ?? (300, 6)).p0.as<i64>()`, expect: "reject", code: "E0313" },
    { id: "SH/coal/noexp/cross_fam_cmp", body: `val o: i64? = 10\nval b: bool = (o ?? true) == 10\nreturn if b { 1 } else { 0 }`, expect: "reject", code: "E0345" },
    { id: "SH/coal/noexp/cross_fam_add", body: `val o: i64? = 10\nreturn (o ?? true) + 1`, expect: "reject", code: "E0345" },
    { id: "SH/coal/noexp/cross_fam_tup", body: `val o: (i64, i64)? = (1, 2)\nreturn (o ?? (true, 2)).p1`, expect: "reject", code: "E0345" },
    { id: "SH/coal/top_disc/lit", body: `val o: i64? = null\no ?? 7\nreturn 71`, expect: "accept", ret: "71" },
    { id: "SH/coal/top_disc/typed", body: `val o: i64? = null\no ?? fi()\nreturn 72`, expect: "accept", ret: "72" },
    { id: "SH/coal/top_disc/mix_cont", body: `val o: (i64, i64)? = null\no ?? (3, 4)\nreturn 73`, expect: "accept", ret: "73" },
    { id: "SH/coal/top_disc/cross_fam", body: `val o: i64? = null\no ?? fb()\nreturn 74`, expect: "accept", ret: "74" },
    { id: "SH/coal/nest_disc/lit", body: `val o: i64? = null\nif true { o ?? 7 } else { }\nreturn 81`, expect: "accept", ret: "81" },
    { id: "SH/coal/nest_disc/typed", body: `val o: i64? = null\nif true { o ?? fi() } else { }\nreturn 82`, expect: "accept", ret: "82" },
    { id: "SH/coal/nest_disc/mix_cont", body: `val o: (i64, i64)? = null\nif true { o ?? (3, 4) } else { }\nreturn 83`, expect: "accept", ret: "83" },
    { id: "SH/coal/nest_disc/cross_fam", body: `val o: i64? = null\nif true { o ?? fb() } else { }\nreturn 84`, expect: "accept", ret: "84" },

    // B2b 浮点族接受格（4 壳 × {exp, noexp} = 8 格，回应 B2a 验收告知）
    { id: "SH/if/exp/flt_mix", body: `val r: f64 = if false { 2.5 } else { 3 }\nreturn r + 0.5`, expect: "accept", ret: "3.5", retTy: "f64" },
    { id: "SH/if/noexp/flt_mix", body: `val a: f64 = 1.5\nreturn (if false { a } else { 3 }) + 0.5`, expect: "accept", ret: "3.5", retTy: "f64" },
    { id: "SH/match/exp/flt_mix", body: `val k: i64 = 1\nval r: f64 = match k { 0 -> { 2.5 } _ -> { 4 } }\nreturn r + 0.5`, expect: "accept", ret: "4.5", retTy: "f64" },
    { id: "SH/match/noexp/flt_mix", body: `val k: i64 = 1\nval a: f64 = 1.5\nreturn (match k { 0 -> { a } _ -> { 4 } }) + 0.5`, expect: "accept", ret: "4.5", retTy: "f64" },
    { id: "SH/catch/exp/flt_mix", body: `val r: f64 = ef64(true) catch 5\nreturn r + 0.5`, expect: "accept", ret: "5.5", retTy: "f64" },
    { id: "SH/catch/noexp/flt_mix", body: `return (ef64(true) catch 5) + 0.5`, expect: "accept", ret: "5.5", retTy: "f64" },
    { id: "SH/coal/exp/flt_mix", body: `val o: f64? = null\nval r: f64 = o ?? 6\nreturn r + 0.5`, expect: "accept", ret: "6.5", retTy: "f64" },
    { id: "SH/coal/noexp/flt_mix", body: `val o: f64? = null\nreturn (o ?? 6) + 0.5`, expect: "accept", ret: "6.5", retTy: "f64" },
  ];
  return cases.map((c) => {
    const text = `${pre}\nfn f() -> ${c.retTy ?? "i64"} {\n${c.body}\n}\n`;
    const cell: Cell =
      c.expect === "reject"
        ? { id: c.id, source: text, expect: "reject", expectCode: c.code }
        : { id: c.id, source: text, expect: "accept", expectRet: c.ret, forbid: ["E0313", "E0345", "E0348"] };
    return { cell, unit: unitOf(`type/${c.id}`, text) };
  });
}

// ============================================================================
// B2b 槽位写入与返回边界类型族矩阵（SL/ 段，设计卡 §0.7）
// 9 位置 × 6 槽位族 {i64, u8, f64, f32, bool, char} × 3 来源 {lit, typed, cross} = 162 全格可执行（0 跳过）：
//   - unann_decl 按 E0311 可见类型规则：lit 用显式类型头 `T { lit }`，typed 用 `T { v }`，
//     cross 用无注解 `var x = T { init }` 后再向 `x` 写入异族值 `bad`（同时验证无注解 `var` 槽位族记录，无 E0311 干扰）。
//   - 另补 5 格整型拓宽/窄化/跨符号 + 6 格元组同符号拓宽/窄化/跨符号（含 FC-13 与撤回变异 M7 目标格），共 173 格。
// ============================================================================
function slotWriteTypeCells(): { cell: Cell; unit: Unit }[] {
  interface FamSpec {
    readonly ty: string;
    readonly lit: string;
    readonly init: string;
    readonly retExpr: (v: string) => string;
    readonly retTy: string;
    readonly expectRet: string;
    readonly crossDecl: string;
  }
  const fams: readonly FamSpec[] = [
    { ty: "i64", lit: "7", init: "1", retExpr: (v) => v, retTy: "i64", expectRet: "7", crossDecl: "val bad: f64 = 2.5" },
    { ty: "u8", lit: "9", init: "1", retExpr: (v) => v, retTy: "u8", expectRet: "9", crossDecl: "val bad: f64 = 2.5" },
    { ty: "f64", lit: "2.5", init: "1.0", retExpr: (v) => v, retTy: "f64", expectRet: "2.5", crossDecl: "val bad: i64 = 2" },
    { ty: "f32", lit: "1.5", init: "1.0", retExpr: (v) => v, retTy: "f32", expectRet: "1.5", crossDecl: "val bad: i64 = 2" },
    { ty: "bool", lit: "true", init: "false", retExpr: (v) => v, retTy: "bool", expectRet: "true", crossDecl: "val bad: i64 = 1" },
    { ty: "char", lit: "'a'", init: "'b'", retExpr: (v) => `${v}.as<i64>()`, retTy: "i64", expectRet: "97", crossDecl: "val bad: i64 = 97" },
  ];
  type Pos = "ann_decl" | "unann_decl" | "assign" | "field" | "tuple" | "array" | "enum" | "param" | "ret";
  const positions: readonly Pos[] = ["ann_decl", "unann_decl", "assign", "field", "tuple", "array", "enum", "param", "ret"];
  type Src = "lit" | "typed" | "cross";
  const sources: readonly Src[] = ["lit", "typed", "cross"];
  const out: { cell: Cell; unit: Unit }[] = [];
  const push = (id: string, source: string, expect: "accept" | "reject", opts: { code?: string; ret?: string } = {}): void => {
    const cell: Cell =
      expect === "reject"
        ? { id, source, expect: "reject", expectCode: opts.code }
        : { id, source, expect: "accept", expectRet: opts.ret, forbid: ["E0313", "E0345", "E0348"] };
    out.push({ cell, unit: unitOf(`type/${id}`, source) });
  };

  for (const pos of positions) {
    for (const fam of fams) {
      for (const src of sources) {
        const id = `SL/${pos}/${fam.ty}/${src}`;
        const srcSetup = src === "typed" ? `val v: ${fam.ty} = ${fam.lit}\n` : src === "cross" ? `${fam.crossDecl}\n` : "";
        const rhs = src === "lit" ? fam.lit : src === "typed" ? "v" : "bad";
        let code = "";
        switch (pos) {
          case "ann_decl":
            code = `fn f() -> ${fam.retTy} {\n${srcSetup}val x: ${fam.ty} = ${rhs}\nreturn ${fam.retExpr("x")}\n}\n`;
            break;
          case "unann_decl":
            if (src === "lit") {
              code = `fn f() -> ${fam.retTy} {\nval x = ${fam.ty} { ${fam.lit} }\nreturn ${fam.retExpr("x")}\n}\n`;
            } else if (src === "typed") {
              code = `fn f() -> ${fam.retTy} {\nval v: ${fam.ty} = ${fam.lit}\nval x = ${fam.ty} { v }\nreturn ${fam.retExpr("x")}\n}\n`;
            } else {
              code = `fn f() -> ${fam.retTy} {\n${fam.crossDecl}\nvar x = ${fam.ty} { ${fam.init} }\nx = bad\nreturn ${fam.retExpr("x")}\n}\n`;
            }
            break;
          case "assign":
            code = `fn f() -> ${fam.retTy} {\n${srcSetup}var x: ${fam.ty} = ${fam.init}\nx = ${rhs}\nreturn ${fam.retExpr("x")}\n}\n`;
            break;
          case "field":
            code = `struct S { x: ${fam.ty} }\nfn f() -> ${fam.retTy} {\n${srcSetup}var s: S = S { x: ${fam.init} }\ns.x = ${rhs}\nreturn ${fam.retExpr("s.x")}\n}\n`;
            break;
          case "tuple":
            code = `fn f() -> ${fam.retTy} {\n${srcSetup}var t: (${fam.ty}, i64) = (${fam.init}, 0)\nt.p0 = ${rhs}\nreturn ${fam.retExpr("t.p0")}\n}\n`;
            break;
          case "array":
            code = `fn f() -> ${fam.retTy} {\n${srcSetup}var a: [2]${fam.ty} = [${fam.init}, ${fam.init}]\na[0] = ${rhs}\nreturn ${fam.retExpr("a[0]")}\n}\n`;
            break;
          case "enum":
            code = `enum E { V(${fam.ty}) }\nfn f() -> ${fam.retTy} {\n${srcSetup}val e: E = E.V(${rhs})\nreturn match e { E.V(x) -> { ${fam.retExpr("x")} } }\n}\n`;
            break;
          case "param":
            code = `fn take_p(x: ${fam.ty}) -> ${fam.retTy} { return ${fam.retExpr("x")} }\nfn f() -> ${fam.retTy} {\n${srcSetup}return take_p(${rhs})\n}\n`;
            break;
          case "ret":
            code = `fn give() -> ${fam.ty} {\n${srcSetup}return ${rhs}\n}\nfn f() -> ${fam.retTy} { return ${fam.retExpr("give()")} }\n`;
            break;
        }
        if (src === "cross") {
          push(id, code, "reject", { code: "E0345" });
        } else {
          push(id, code, "accept", { ret: fam.expectRet });
        }
      }
    }
  }

  // 整型同符号无损拓宽（策略 W，core/01 §1）与窄化/跨符号拒绝格（5 格）
  push("SL/widen/i8_to_i64", `fn f() -> i64 {\nval a: i8 = 7\nvar b: i64 = a\nreturn b\n}\n`, "accept", { ret: "7" });
  push("SL/widen/u8_to_u64", `fn f() -> u64 {\nval a: u8 = 9\nvar b: u64 = a\nreturn b\n}\n`, "accept", { ret: "9" });
  push("SL/narrow/i64_to_i32", `fn f() -> i32 {\nval a: i64 = 7\nval b: i32 = a\nreturn b\n}\n`, "reject", { code: "E0345" });
  push("SL/narrow/i64_to_u8", `fn f() -> u8 {\nval a: i64 = 7\nval b: u8 = a\nreturn b\n}\n`, "reject", { code: "E0345" });
  push("SL/xsign/u8_to_i64", `fn f() -> i64 {\nval a: u8 = 7\nval b: i64 = a\nreturn b\n}\n`, "reject", { code: "E0345" });

  // 元组同符号拓宽重挂标签接受格与窄化/跨符号拒绝格（6 格，设计卡 FC-13 / M7）
  push(
    "SL/tup_widen/decl",
    `fn f() -> i64 {\nval a: (i32, i32) = (1, 2)\nvar t: (i64, i64) = a\nt.p0 = 5000000000\nreturn t.p0\n}\n`,
    "accept",
    { ret: "5000000000" },
  );
  push(
    "SL/tup_widen/struct_field",
    `struct Hold { t: (i64, i64) }\nfn f() -> i64 {\nval a: (i32, i32) = (1, 2)\nvar h: Hold = Hold { t: a }\nh.t.p0 = 5000000001\nh.t = a\nh.t.p1 = 5000000002\nreturn h.t.p1\n}\n`,
    "accept",
    { ret: "5000000002" },
  );
  push(
    "SL/tup_widen/return",
    `fn widen_ret(a: (i32, i32)) -> (i64, i64) { return a }\nfn f() -> i64 {\nval a: (i32, i32) = (1, 2)\nvar r: (i64, i64) = widen_ret(a)\nr.p0 = 5000000003\nreturn r.p0\n}\n`,
    "accept",
    { ret: "5000000003" },
  );
  push(
    "SL/tup_widen/nested",
    `fn f() -> i64 {\nval na: ((i32, u8), i8) = ((1, 2), 3)\nvar nt: ((i64, u16), i64) = na\nnt.p0.p0 = 5000000005\nnt.p0.p1 = 300\nnt.p1 = 1000\nreturn nt.p0.p0\n}\n`,
    "accept",
    { ret: "5000000005" },
  );
  push(
    "SL/tup_widen/narrow_reject",
    `fn f() -> i32 {\nval a: (i64, i64) = (1, 2)\nval t: (i32, i32) = a\nreturn t.p0\n}\n`,
    "reject",
    { code: "E0345" },
  );
  push(
    "SL/tup_widen/xsign_reject",
    `fn f() -> i64 {\nval a: (u8, u8) = (1, 2)\nval t: (i64, i64) = a\nreturn t.p0\n}\n`,
    "reject",
    { code: "E0345" },
  );

  return out;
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
  // --show=<格 id 子串>：打印命中格的源码与检查器结论（调试生成器用）
  const showId = argv.find((a) => a.startsWith("--show="))?.slice("--show=".length);
  if (showId !== undefined) {
    for (const { cell, unit } of [...ruleCells(), ...optChainCells(), ...scopeCells(), ...fenceCells(), ...handleRuleCells(), ...handleFenceRuleCells(), ...handleWarnCells(), ...handleArgModeCells(), ...handleErasureCells(), ...handleTypeCells(), ...cmpTypeCells(), ...shellTypeCells(), ...slotWriteTypeCells(), ...handleMoveViewCells(), ...handleViewCells(), ...arenaViewCells(), ...arenaTypeCells(), ...arenaRuleCells(), ...tupleRuleCells()]) {
      if (!cell.id.includes(showId)) continue;
      const { verdict, codes } = checkerVerdict(unit);
      console.log(`== ${cell.id}（期望 ${cell.expect}${cell.expectCode !== undefined ? " " + cell.expectCode : ""}${cell.expectRet !== undefined ? " ret=" + cell.expectRet : ""}）→ ${verdict} ${codes.join(",")}\n${cell.source}`);
    }
    return 0;
  }
  // 切片 C 离线双树逐节点对拍（tools/solver_diff.ts）：只读写出全部矩阵单元源码 JSONL（含 SH/ 88 格 + E28 + E29）
  const emitUnitsPath = argv.find((a) => a.startsWith("--emit-units="))?.slice("--emit-units=".length);
  if (emitUnitsPath !== undefined) {
    const typeEntries = [...typeMatrixCells(), ...positiveCells(), ...extraCells(), ...xtypeCells(), ...gencallMatrixCells(), ...g2MatrixCells(), ...r8MatrixCells(), ...handleTypeCells(), ...cmpTypeCells(), ...shellTypeCells(), ...slotWriteTypeCells(), ...handleMoveViewCells(), ...arenaTypeCells()];
    const ruleEntries = [...ruleCells(), ...optChainCells(), ...scopeCells(), ...fenceCells(), ...handleRuleCells(), ...handleFenceRuleCells(), ...handleWarnCells(), ...handleArgModeCells(), ...handleErasureCells(), ...arenaRuleCells(), ...tupleRuleCells()];
    const lines: string[] = [];
    for (const { cell, unit } of typeEntries) {
      lines.push(JSON.stringify({ id: `matrix/type/${cell.id}`, files: unit.files }));
    }
    for (const { cell, unit } of ruleEntries) {
      lines.push(JSON.stringify({ id: `matrix/rule/${cell.id}`, files: unit.files }));
    }
    fsWrite(emitUnitsPath, lines.join("\n") + "\n");
    return 0;
  }
  const only = argv.find((a) => a.startsWith("--matrix="))?.slice("--matrix=".length);
  const view = only === undefined || only === "view" ? runCells("view", [...viewMatrixCells(), ...handleViewCells(), ...arenaViewCells()], verbose) : empty;
  const type = only === undefined || only === "type"
    ? runCells("type", [...typeMatrixCells(), ...positiveCells(), ...extraCells(), ...xtypeCells(), ...gencallMatrixCells(), ...g2MatrixCells(), ...r8MatrixCells(), ...handleTypeCells(), ...cmpTypeCells(), ...shellTypeCells(), ...slotWriteTypeCells(), ...handleMoveViewCells(), ...arenaTypeCells()], verbose)
    : empty;
  const rule = only === undefined || only === "rule" ? runCells("rule", [...ruleCells(), ...optChainCells(), ...scopeCells(), ...fenceCells(), ...handleRuleCells(), ...handleFenceRuleCells(), ...handleWarnCells(), ...handleArgModeCells(), ...handleErasureCells(), ...arenaRuleCells(), ...tupleRuleCells()], verbose) : empty;
  // R15 S4 零差异比对（tools/zero_diff.ts）：逐格写出状态、码、细节，一行一格
  const dumpPath = argv.find((a) => a.startsWith("--dump="))?.slice("--dump=".length);
  if (dumpPath !== undefined) {
    const lines = [...view.results, ...type.results, ...rule.results].map((v) =>
      JSON.stringify({ id: `${v.matrix}/${v.id}`, status: v.status, codes: v.codes, detail: v.detail }));
    fsWrite(dumpPath, lines.join("\n") + "\n");
  }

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
