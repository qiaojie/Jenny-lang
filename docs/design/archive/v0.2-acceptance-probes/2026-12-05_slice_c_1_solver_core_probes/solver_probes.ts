// ============================================================================
// 切片 C-1 验收留出探针（claude-acceptance，2026-12-05）
// 对象：compiler/src/verify/decl_check/solver.ts（未接入生产主流程，按“纯引擎”映射五维为合流顺序 / 嵌套 / 别名 / 对侧镜像 / 泛型边界）
// 运行：node docs/tests/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts [--compiler <compiler 目录>]
// 输出：每格一行 “H.. 符合 / 不符”，末行汇总；任一格不符退出码 1。
// ============================================================================
import { pathToFileURL } from "node:url";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ci = process.argv.indexOf("--compiler");
const C = resolve(ci >= 0 ? process.argv[ci + 1]! : resolve(here, "../../../compiler"));
const imp = async (p: string) => await import(pathToFileURL(resolve(C, p)).href);

const lower = await imp("src/core/lower.ts");
const lexer = await imp("src/frontend/lexer.ts");
const parser = await imp("src/frontend/rd_parser.ts");
const ctxMod = await imp("src/verify/decl_check/context.ts");
const codes = await imp("src/verify/decl_check/codes.ts");
const ctfe = await imp("src/verify/decl_check/ctfe.ts");
const tu = await imp("src/verify/decl_check/type_utils.ts");
const S = await imp("src/verify/decl_check/solver.ts");
const { E0312, E0313, E0345 } = codes;

let seq = 1;
const sp = () => { const l = seq++; return { file: "p.jn", startLine: l, startCol: 1, endLine: l, endCol: 4 }; };
const intL = (v: string) => ({ kind: "LiteralExpr", litKind: "int", value: v, span: sp() });
const fltL = (v: string) => ({ kind: "LiteralExpr", litKind: "float", value: v, span: sp() });
const nulL = () => ({ kind: "NullExpr", span: sp() });
const dum = (n: string) => ({ kind: "IdentExpr", name: n, span: sp() });
const nm = (n: string) => tu.nameTy(n, sp());
const opt = (t: unknown) => ({ kind: "TypeNullable", inner: t, span: sp() });
function mkDc(src = "fn dummy() -> i64 { return 0 }\n") {
  const lx = lexer.lex(src, "p.jn");
  const pr = parser.parseTokens(lx.tokens, "p.jn");
  if (lx.diagnostics.length + pr.diagnostics.length > 0) throw new Error("探针夹具解析失败");
  return ctxMod.createDeclCheckCtx(lower.coreOf(pr.file), [], [], new Map());
}
const codesOf = (dc: any): string[] => dc.ledger.out.map((d: any) => d.code).sort();
const show = (dc: any, t: any) => (t === undefined ? "<无>" : ctfe.showType(dc, t));
const coShow = (e: any) => (e.coerce ?? []).map((c: any) => c.kind).join("+") || "-";

let bad = 0;
const rows: string[] = [];
function check(id: string, desc: string, ok: boolean, obs: string): void {
  if (!ok) bad += 1;
  rows.push(`${id} ${ok ? "符合" : "不符"} | ${desc} | 实测：${obs}`);
}
function perms<T>(xs: readonly T[]): T[][] {
  if (xs.length <= 1) return [xs.slice()];
  const out: T[][] = [];
  xs.forEach((x, i) => { for (const p of perms([...xs.slice(0, i), ...xs.slice(i + 1)])) out.push([x, ...p]); });
  return out;
}

// 壳合流 + 外层可空期望：members 按给定顺序进 Join，外层 Compat(want, res)；返回诊断与逐叶子注解
type Leaf = { tag: "i" | "f" | "n"; v: string };
function shellIntoWant(order: readonly Leaf[], want: (dc: any) => unknown, src?: string) {
  const dc = mkDc(src);
  const s = S.createSolveSession(dc);
  const shell = dum("if");
  const leaves = order.map((l) => {
    const e: any = l.tag === "i" ? intL(l.v) : l.tag === "f" ? fltL(l.v) : nulL();
    const v = l.tag === "i" ? S.freshIntVar(s, e) : l.tag === "f" ? S.freshFloatVar(s, e) : S.freshNullVar(s, e);
    S.recordExprSlot(s, e, S.inferVar(v));
    return { l, e, v };
  });
  const vRes = S.freshGeneralVar(s, shell, "shell_result");
  S.recordExprSlot(s, shell, S.inferVar(vRes));
  S.addConstraint(s, { kind: "Join", res: vRes, members: leaves.map((x) => S.inferVar(x.v)), shellForm: "match", hasOuterWant: false, span: shell.span, where: "match 分支" });
  S.addConstraint(s, { kind: "Compat", want: want(dc), act: S.inferVar(vRes), leaf: shell, where: "val 标注" });
  S.solveSession(s);
  let commitErr = "";
  try { S.commitSession(s); } catch (e) { commitErr = (e as Error).message.slice(0, 80); }
  const ann = leaves
    .map((x) => `${x.l.tag}${x.l.v}:${show(dc, x.e.ty)}/${coShow(x.e)}`)
    .sort()
    .join(",");
  return { codes: codesOf(dc).join("+") || "∅", ann, commitErr, shellTy: show(dc, (shell as any).ty) };
}

// ---- H01～H03：合流顺序无关（叶子级注解 + 诊断），对应设计卡表 1“严格交换律、结合律”与规则 N.1“每个整数叶子得 U 并挂 NullLift” ----
{
  const base: Leaf[] = [{ tag: "i", v: "1" }, { tag: "i", v: "2" }, { tag: "n", v: "" }];
  const res = perms(base).map((o) => ({ o: o.map((x) => x.tag + x.v).join(" "), r: shellIntoWant(o, () => opt(nm("i64"))) }));
  const sigs = new Set(res.map((x) => `${x.r.codes}|${x.r.ann}`));
  const expect = "∅|i1:i64/NullLift,i2:i64/NullLift,n:i64?/-";
  check("H01", "[1, 2, null] 六种合流顺序进 i64?：零诊断，两个整数叶子均 i64+NullLift，null 叶子 i64?", sigs.size === 1 && [...sigs][0] === expect,
    res.map((x) => `[${x.o}]→${x.r.codes}|${x.r.ann}`).join(" ; "));
}
{
  const base: Leaf[] = [{ tag: "i", v: "1" }, { tag: "f", v: "2.5" }, { tag: "n", v: "" }];
  const res = perms(base).map((o) => ({ o: o.map((x) => x.tag + x.v).join(" "), r: shellIntoWant(o, () => opt(nm("f64"))) }));
  const sigs = new Set(res.map((x) => `${x.r.codes}|${x.r.ann}`));
  const expect = "∅|f2.5:f64/NullLift,i1:f64/NullLift,n:f64?/-";
  check("H02", "[1, 2.5, null] 六种合流顺序进 f64?：零诊断，数值叶子均 f64+NullLift", sigs.size === 1 && [...sigs][0] === expect,
    res.map((x) => `[${x.o}]→${x.r.codes}|${x.r.ann}`).join(" ; "));
}
{
  const base: Leaf[] = [{ tag: "i", v: "1" }, { tag: "f", v: "2.5" }, { tag: "n", v: "" }];
  const res = perms(base).map((o) => ({ o: o.map((x) => x.tag + x.v).join(" "), r: shellIntoWant(o, () => opt(nm("i64"))) }));
  const sigs = new Set(res.map((x) => x.r.codes));
  check("H03", "[1, 2.5, null] 六种合流顺序进 i64?（D349）：诊断恒为 E0313 ×1、无 E0312", sigs.size === 1 && [...sigs][0] === E0313,
    res.map((x) => `[${x.o}]→${x.r.codes}`).join(" ; "));
}
{
  const base: Leaf[] = [{ tag: "i", v: "1" }, { tag: "i", v: "300" }, { tag: "n", v: "" }];
  const res = perms(base).map((o) => ({ o: o.map((x) => x.tag + x.v).join(" "), r: shellIntoWant(o, () => opt(nm("u8"))) }));
  const sigs = new Set(res.map((x) => x.r.codes));
  check("H04", "[1, 300, null] 六种合流顺序进 u8?：诊断恒为 E0313 ×1（300 越界），无叠报", sigs.size === 1 && [...sigs][0] === E0313,
    res.map((x) => `[${x.o}]→${x.r.codes}`).join(" ; "));
}
// ---- H05：类型别名去向（成员导入/别名维度映射）----
{
  const r = shellIntoWant([{ tag: "n", v: "" }, { tag: "i", v: "7" }], (dc) => ({ kind: "TypeName", path: ["N"], segArgs: [[]], span: sp() }), "type N = i64?\nfn dummy() -> i64 { return 0 }\n");
  check("H05", "别名 type N = i64? 作外部期望：[null, 7] 零诊断、7 得 i64+NullLift", r.codes === "∅" && r.ann === "i7:i64/NullLift,n:i64?/-", `${r.codes}|${r.ann}${r.commitErr ? "|commit异常:" + r.commitErr : ""}`);
}
// ---- H06～H08：PeerEq 左右镜像（同名异源/对侧维度映射）----
function peer(lhsBuild: (s: any) => any, rhsBuild: (s: any) => any) {
  const dc = mkDc();
  const s = S.createSolveSession(dc);
  const L = lhsBuild(s), R = rhsBuild(s);
  S.addConstraint(s, { kind: "PeerEq", lhs: L.ty, rhs: R.ty, lhsExpr: L.e, rhsExpr: R.e, span: sp() });
  S.solveSession(s);
  return codesOf(dc).join("+") || "∅";
}
const ifNullOne = (s: any) => { const e = dum("if"); const v = S.freshGeneralVar(s, e, "shell_result");
  S.addConstraint(s, { kind: "Join", res: v, members: [S.inferVar(S.freshNullVar(s, nulL())), S.inferVar(S.freshIntVar(s, intL("1")))], shellForm: "if", hasOuterWant: false, span: e.span, where: "if 分支" });
  return { e, ty: S.inferVar(v) }; };
const ifNullX = (s: any) => { const e = dum("if"); const v = S.freshGeneralVar(s, e, "shell_result");
  S.addConstraint(s, { kind: "Join", res: v, members: [S.inferVar(S.freshNullVar(s, nulL())), nm("i64")], shellForm: "if", hasOuterWant: false, span: e.span, where: "if 分支" });
  return { e, ty: S.inferVar(v) }; };
const lit1 = (s: any) => { const e = intL("1"); return { e, ty: S.inferVar(S.freshIntVar(s, e)) }; };
const nul = (s: any) => { const e = nulL(); return { e, ty: S.inferVar(S.freshNullVar(s, e)) }; };
{
  const a = peer(ifNullOne, nul), b = peer(nul, ifNullOne);
  check("H06", "r04 左右镜像：(if c {null} else {1}) == null 与 null == (if …) 均 E0312 ×2", a === `${E0312}+${E0312}` && b === a, `正序 ${a} / 镜像 ${b}`);
}
{
  const a = peer(ifNullOne, lit1), b = peer(lit1, ifNullOne);
  check("H07", "r08 左右镜像：均 E0345 ×1", a === E0345 && b === a, `正序 ${a} / 镜像 ${b}`);
}
{
  const a = peer(ifNullX, lit1), b = peer(lit1, ifNullX);
  check("H08", "s04 左右镜像：(if c {null} else {x:i64}) == 1 与 1 == (if …) 均 E0345 ×2", a === `${E0345}+${E0345}` && b === a, `正序 ${a} / 镜像 ${b}`);
}
// ---- H09：嵌套壳（壳中壳）与扁平壳注解一致（嵌套/闭包体维度映射）----
{
  const dc = mkDc();
  const s = S.createSolveSession(dc);
  const n = nulL(), one = intL("1"), two = intL("2");
  const vn = S.freshNullVar(s, n), v1 = S.freshIntVar(s, one), v2 = S.freshIntVar(s, two);
  for (const [e, v] of [[n, vn], [one, v1], [two, v2]] as const) S.recordExprSlot(s, e, S.inferVar(v));
  const inner = dum("inner"), outer = dum("outer");
  const vi = S.freshGeneralVar(s, inner, "shell_result"), vo = S.freshGeneralVar(s, outer, "shell_result");
  S.addConstraint(s, { kind: "Join", res: vi, members: [S.inferVar(v1), S.inferVar(v2)], shellForm: "if", hasOuterWant: false, span: inner.span, where: "内层 if" });
  S.addConstraint(s, { kind: "Join", res: vo, members: [S.inferVar(vi), S.inferVar(vn)], shellForm: "if", hasOuterWant: false, span: outer.span, where: "外层 if" });
  S.addConstraint(s, { kind: "Compat", want: opt(nm("i64")), act: S.inferVar(vo), leaf: outer, where: "val 标注" });
  S.solveSession(s);
  let err = ""; try { S.commitSession(s); } catch (e) { err = (e as Error).message.slice(0, 60); }
  const ann = [`1:${show(dc, (one as any).ty)}/${coShow(one)}`, `2:${show(dc, (two as any).ty)}/${coShow(two)}`, `null:${show(dc, (n as any).ty)}`].join(",");
  const c = codesOf(dc).join("+") || "∅";
  check("H09", "if c { if d {1} else {2} } else {null} 进 i64?：零诊断，1、2 均 i64+NullLift（与扁平 Join 一致）", c === "∅" && ann === "1:i64/NullLift,2:i64/NullLift,null:i64?" && err === "", `${c}|${ann}${err ? "|commit异常:" + err : ""}`);
}
// ---- H10：[null, null] 无约束 → E0312 逐叶子（FC-4）；[null, null] 进 i64?[2] 零诊断 ----
{
  const dc = mkDc(); const s = S.createSolveSession(dc); const e = dum("arr");
  const v = S.freshGeneralVar(s, e, "container_elem");
  S.addConstraint(s, { kind: "Join", res: v, members: [S.inferVar(S.freshNullVar(s, nulL())), S.inferVar(S.freshNullVar(s, nulL()))], hasOuterWant: false, span: e.span, where: "数组元素" });
  S.solveSession(s);
  const c = codesOf(dc).join("+");
  check("H10", "[null, null] 无外部约束：每个 null 叶子 E0312（×2），不报 E0345", c === `${E0312}+${E0312}`, c || "∅");
}
// ---- H11：generic_param 遇 ?opt_float（D347 浮点支）不叠报 E0312，且只报 1 条 E0345 ----
{
  const dc = mkDc(); const s = S.createSolveSession(dc); const e = dum("if");
  const v = S.freshGeneralVar(s, e, "shell_result");
  S.addConstraint(s, { kind: "Join", res: v, members: [S.inferVar(S.freshNullVar(s, nulL())), S.inferVar(S.freshFloatVar(s, fltL("1.5")))], shellForm: "if", hasOuterWant: false, span: e.span, where: "if 分支" });
  const call = dum("call");
  const tpT = { name: "T", bounds: [], unionBounds: [], isConst: false, span: sp() };
  const pv = S.freshGeneralVar(s, call, "generic_param", { label: "id", tp: tpT, span: call.span });
  S.addConstraint(s, { kind: "InstCall", call, spec: { label: "id", span: call.span, typeParams: [tpT], paramPats: [nm("T")], retPat: nm("T"), paramVars: [pv], argExprs: [e] }, argTys: [S.inferVar(v)], expected: null });
  S.solveSession(s);
  const c = codesOf(dc).join("+");
  check("H11", "id((if c {null} else {1.5}))：E0345 ×1（D122），不叠报 E0312、不报泛型无法推断第二条", c === E0345, c || "∅");
}

// ---- H12：?opt_float（两个数值叶子）遇 InferNullable(?T) 后再定型为 f64?：两个数值叶子都应得 f64+NullLift ----
{
  const dc = mkDc(); const s = S.createSolveSession(dc);
  const n = nulL(), one = intL("1"), f = fltL("2.5"), sh = dum("if"), g = dum("g");
  const vn = S.freshNullVar(s, n), v1 = S.freshIntVar(s, one), vf = S.freshFloatVar(s, f);
  for (const [e, v] of [[n, vn], [one, v1], [f, vf]] as const) S.recordExprSlot(s, e, S.inferVar(v));
  const vs = S.freshGeneralVar(s, sh, "shell_result");
  S.addConstraint(s, { kind: "Join", res: vs, members: [S.inferVar(vn), S.inferVar(v1), S.inferVar(vf)], shellForm: "match", hasOuterWant: false, span: sh.span, where: "match 分支" });
  const vg = S.freshGeneralVar(s, g, "shell_result");
  S.addConstraint(s, { kind: "Equal", a: S.inferVar(vs), b: S.inferNullable(S.inferVar(vg), g.span), span: g.span, where: "结构等同" });
  S.addConstraint(s, { kind: "Compat", want: opt(nm("f64")), act: S.inferVar(vs), leaf: sh, where: "val 标注" });
  S.solveSession(s);
  let err = ""; try { S.commitSession(s); } catch (e) { err = (e as Error).message.slice(0, 60); }
  const ann = [`1:${show(dc, (one as any).ty)}/${coShow(one)}`, `2.5:${show(dc, (f as any).ty)}/${coShow(f)}`].join(",");
  const c = codesOf(dc).join("+") || "∅";
  check("H12", "match {null,1,2.5} 合流后经 InferNullable(?T) 再进 f64?：零诊断，两个数值叶子均 f64+NullLift", c === "∅" && ann === "1:f64/NullLift,2.5:f64/NullLift" && err === "", `${c}|${ann}${err ? "|commit异常:" + err : ""}`);
}

// ---- H13：(if c {null} else {1}) 与 InferNullable(?int) 合流（无外部期望）：应得 i64?、零诊断、不成环 ----
{
  const dc = mkDc(); const s = S.createSolveSession(dc);
  const n = nulL(), one = intL("1"), two = intL("2"), sh = dum("if"), outer = dum("match");
  const vn = S.freshNullVar(s, n), v1 = S.freshIntVar(s, one), v2 = S.freshIntVar(s, two);
  for (const [e, v] of [[n, vn], [one, v1], [two, v2]] as const) S.recordExprSlot(s, e, S.inferVar(v));
  const vs = S.freshGeneralVar(s, sh, "shell_result");
  const vo = S.freshGeneralVar(s, outer, "shell_result");
  S.recordExprSlot(s, outer, S.inferVar(vo));
  S.addConstraint(s, { kind: "Join", res: vs, members: [S.inferVar(vn), S.inferVar(v1)], shellForm: "if", hasOuterWant: false, span: sh.span, where: "if 分支" });
  S.addConstraint(s, { kind: "Join", res: vo, members: [S.inferVar(vs), S.inferNullable(S.inferVar(v2), two.span)], shellForm: "match", hasOuterWant: false, span: outer.span, where: "match 分支" });
  let err = "";
  try { S.solveSession(s); S.commitSession(s); } catch (e) { err = (e as Error).message.slice(0, 60); }
  const c = codesOf(dc).join("+") || "∅";
  const t = show(dc, (outer as any).ty);
  // 设计卡表 1 未明列 ?opt_int 遇 InferNullable 的结果，本格只断言“不崩溃、不成环”，诊断与外壳类型仅记录（报告告知项）
  check("H13", "match { a -> (if c {null} else {1}), b -> <InferNullable(?int 2)> }：不崩溃、不成环（语义结果仅记录）", err === "", `${c}|外壳=${t}${err ? "|异常:" + err : ""}`);
}

// ======================= 返工复核轮新增（2026-12-06）=======================
// 针对返工新增的合成合并变量（int⊔int / int⊔float / float⊔float 新分配根、InferNullable 分支内层数值类）与 pendingNullLiftTo 补挂路径
function nonNullShell(order: readonly Leaf[], want: unknown) {
  const dc = mkDc(); const s = S.createSolveSession(dc); const sh = dum("if");
  const leaves = order.map((l) => { const e: any = l.tag === "i" ? intL(l.v) : fltL(l.v);
    const v = l.tag === "i" ? S.freshIntVar(s, e) : S.freshFloatVar(s, e); S.recordExprSlot(s, e, S.inferVar(v)); return { l, e, v }; });
  const vr = S.freshGeneralVar(s, sh, "shell_result");
  S.addConstraint(s, { kind: "Join", res: vr, members: leaves.map((x) => S.inferVar(x.v)), shellForm: "match", hasOuterWant: false, span: sh.span, where: "match 分支" });
  S.addConstraint(s, { kind: "Compat", want, act: S.inferVar(vr), leaf: sh, where: "val 标注" });
  S.solveSession(s); let err = ""; try { S.commitSession(s); } catch (e) { err = (e as Error).message.slice(0, 60); }
  return { codes: codesOf(dc).join("+") || "∅", ann: leaves.map((x) => `${x.l.tag}${x.l.v}:${show(dc, x.e.ty)}/${coShow(x.e)}`).sort().join(","), err };
}
// H14：四叶子 [300, 1, 2, null] 24 种顺序进 u8?：合成合并根不得对首个字面量重复做 LiteralCheck（E0313 恒 ×1）
{
  const base: Leaf[] = [{ tag: "i", v: "300" }, { tag: "i", v: "1" }, { tag: "i", v: "2" }, { tag: "n", v: "" }];
  const res = perms(base).map((o) => ({ o: o.map((x) => x.tag + x.v).join(" "), r: shellIntoWant(o, () => opt(nm("u8"))) }));
  const sigs = new Set(res.map((x) => x.r.codes));
  check("H14", "[300, 1, 2, null] 24 种顺序进 u8?：E0313 恒 ×1（合成合并根不重复校验）", sigs.size === 1 && [...sigs][0] === E0313,
    [...new Set(res.map((x) => x.r.codes))].join(" / ") + `（${res.length} 序）`);
}
// H15：无 null 的 [300, 1, 2] 六种顺序进 u8：E0313 恒 ×1，1、2 叶子 u8
{
  const base: Leaf[] = [{ tag: "i", v: "300" }, { tag: "i", v: "1" }, { tag: "i", v: "2" }];
  const res = perms(base).map((o) => nonNullShell(o, nm("u8")));
  const sigs = new Set(res.map((r) => `${r.codes}|${r.ann}`));
  check("H15", "[300, 1, 2] 六种顺序进 u8：E0313 恒 ×1，注解顺序无关", sigs.size === 1 && [...sigs][0]!.startsWith(E0313 + "|"), [...sigs].join(" / "));
}
// H16：[1, 2.5, 3] 六种顺序进 f32：零诊断，三叶子均 f32（int⊔float 合成根）
{
  const base: Leaf[] = [{ tag: "i", v: "1" }, { tag: "f", v: "2.5" }, { tag: "i", v: "3" }];
  const res = perms(base).map((o) => nonNullShell(o, nm("f32")));
  const sigs = new Set(res.map((r) => `${r.codes}|${r.ann}|${r.err}`));
  check("H16", "[1, 2.5, 3] 六种顺序进 f32：零诊断，三叶子均 f32、无 NullLift", sigs.size === 1 && [...sigs][0] === "∅|f2.5:f32/-,i1:f32/-,i3:f32/-|", [...sigs].join(" / "));
}
// H17～H19：非可空数值类（无 null）经 InferNullable(?T) 后再定型
function viaInferNullable(order: readonly Leaf[], want: unknown) {
  const dc = mkDc(); const s = S.createSolveSession(dc); const sh = dum("if"); const g = dum("g");
  const leaves = order.map((l) => { const e: any = l.tag === "i" ? intL(l.v) : l.tag === "f" ? fltL(l.v) : nulL();
    const v = l.tag === "i" ? S.freshIntVar(s, e) : l.tag === "f" ? S.freshFloatVar(s, e) : S.freshNullVar(s, e); S.recordExprSlot(s, e, S.inferVar(v)); return { l, e, v }; });
  const vr = S.freshGeneralVar(s, sh, "shell_result");
  S.addConstraint(s, { kind: "Join", res: vr, members: leaves.map((x) => S.inferVar(x.v)), shellForm: "match", hasOuterWant: false, span: sh.span, where: "match 分支" });
  const vg = S.freshGeneralVar(s, g, "shell_result");
  S.addConstraint(s, { kind: "Equal", a: S.inferVar(vr), b: S.inferNullable(S.inferVar(vg), g.span), span: g.span, where: "结构等同" });
  if (want !== null) S.addConstraint(s, { kind: "Compat", want, act: S.inferVar(vr), leaf: sh, where: "val 标注" });
  let err = ""; try { S.solveSession(s); S.commitSession(s); } catch (e) { err = (e as Error).message.slice(0, 60); }
  return { codes: codesOf(dc).join("+") || "∅", ann: leaves.map((x) => `${x.l.tag}${x.l.v}:${show(dc, x.e.ty)}/${coShow(x.e)}`).sort().join(","), err };
}
{
  const res = perms<Leaf>([{ tag: "i", v: "1" }, { tag: "i", v: "2" }]).map((o) => viaInferNullable(o, opt(nm("i64"))));
  const sigs = new Set(res.map((r) => `${r.codes}|${r.ann}|${r.err}`));
  check("H17", "[1, 2] ⊔ InferNullable(?T) 再进 i64?（两序）：零诊断，两叶子均 i64+NullLift", sigs.size === 1 && [...sigs][0] === "∅|i1:i64/NullLift,i2:i64/NullLift|", [...sigs].join(" / "));
}
{
  const res = perms<Leaf>([{ tag: "i", v: "1" }, { tag: "f", v: "2.5" }, { tag: "n", v: "" }]).map((o) => viaInferNullable(o, opt(nm("i64"))));
  const sigs = new Set(res.map((r) => `${r.codes}|${r.err}`));
  check("H18", "[1, 2.5, null] ⊔ InferNullable(?T) 再进 i64?（六序）：E0313 恒 ×1（2.5），无 E0312、不崩溃", sigs.size === 1 && [...sigs][0] === `${E0313}|`, [...sigs].join(" / "));
}
{
  const res = perms<Leaf>([{ tag: "i", v: "300" }, { tag: "i", v: "1" }, { tag: "n", v: "" }]).map((o) => viaInferNullable(o, opt(nm("u8"))));
  const sigs = new Set(res.map((r) => `${r.codes}|${r.err}`));
  check("H19", "[300, 1, null] ⊔ InferNullable(?T) 再进 u8?（六序）：E0313 恒 ×1，不崩溃", sigs.size === 1 && [...sigs][0] === `${E0313}|`, [...sigs].join(" / "));
}
// H20：无外部期望的 [1, null] ⊔ InferNullable(?T)：不崩溃、顺序无关（语义结果仅记录，同 H13 口径）
{
  const res = perms<Leaf>([{ tag: "i", v: "1" }, { tag: "n", v: "" }]).map((o) => viaInferNullable(o, null));
  const sigs = new Set(res.map((r) => `${r.codes}|${r.ann}|${r.err}`));
  check("H20", "无外部期望 [1, null] ⊔ InferNullable(?T)（两序）：不崩溃、两序一致（语义仅记录）", sigs.size === 1 && [...sigs][0]!.endsWith("|"), [...sigs].join(" / "));
}

for (const r of rows) console.log(r);
console.log(`留出探针：${rows.length} 格，符合 ${rows.length - bad}，不符 ${bad}`);
process.exit(bad === 0 ? 0 : 1);
