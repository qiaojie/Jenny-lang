// ============================================================================
// bounds_prover —— core/04 §5.3 朴素边界证明器（S1.4 / C4）
//
// `uncheck(seq1..seqN)` 围栏内对列出序列的每次下标必须证明在界内：
//   (a) guard 路径公理——支配当前点的 guard/if/循环条件比较谓词作为已知事实；
//   (b) 线性区间代数——i64 变量在赋值与 +/- 上的常量区间传播；
//   for i in a..b 循环变量自动获得 a <= i <= b-1。
// 证明通过：下标免检且不向推导集引入 Unsafe；证明失败：E0711，不回退运行期检查。
// 围栏规则 3：列出序列结构冻结——push/remove/clear/insert/own/mut/drop/覆写
//   报 E0202 围栏变体（下标写 s[i]=v 不改变 len，不在禁令内）。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import type { BinaryExpr, Block, Expr, FnDecl, ModuleFile, Stmt, TopDecl } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";

export const E0711 = "E0711_UNPROVEN_BOUNDS_CONTAINMENT";
const FIX_E0711 = "补一条支配该访问的 guard（如 guard i < seq.len() else …），或改用围栏外受检下标 seq[i]。";
const E0202 = "E0202_VIEW_INVALIDATION";
const FIX_E0202_FENCE = "uncheck 围栏内列出序列结构冻结：把 push/remove/clear/own/mut/drop/覆写移出围栏。";

export interface BoundsDiag {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

// ---------------------------------------------------------------------------
// 线性原子与比较事实
// ---------------------------------------------------------------------------

/** 线性原子：v + c 或 len(v) + c 或纯常量 c（v/len 不同时出现） */
interface Atom {
  readonly c: bigint;
  readonly v?: string;
  readonly len?: string;
}

/** 规范化的 <= 约束边：from.expr <= to.expr + w（from/to 已把 .c 折入 w） */
interface Edge {
  readonly from: string; // key：v:name 或 l:name
  readonly to: string;
  readonly w: bigint;
  readonly seq: number; // 建立序号（与失效墓碑比序：先建后杀=死，先杀后建=活）
}

const keyOf = (a: Atom): string | null =>
  a.v !== undefined ? `v:${a.v}` : a.len !== undefined ? `l:${a.len}` : null;

/** 表达式 → 线性原子；无法成形的归 null（保守=证明失败） */
function atomOf(e: Expr | null): Atom | null {
  if (e === null) return null;
  switch (e.kind) {
    case "IdentExpr":
      return { c: 0n, v: e.name };
    case "LiteralExpr":
      return e.litKind === "int" ? { c: BigInt(e.value.replace(/_/g, "")) } : null;
    case "CallExpr": {
      const len = lenTargetOf(e);
      return len !== null ? { c: 0n, len } : null;
    }
    case "FieldExpr":
      if (e.name === "len" && e.target.kind === "IdentExpr") return { c: 0n, len: e.target.name };
      return null;
    case "UnaryExpr":
      if (e.op === "-" && e.operand.kind === "LiteralExpr" && e.operand.litKind === "int") {
        return { c: -BigInt(e.operand.value.replace(/_/g, "")) };
      }
      return null;
    case "BinaryExpr": {
      if (e.op !== "+" && e.op !== "-") return null;
      const l = atomOf(e.left);
      const r = atomOf(e.right);
      if (l === null || r === null || r.v !== undefined || r.len !== undefined) return null;
      return { c: l.c + (e.op === "+" ? r.c : -r.c), v: l.v, len: l.len };
    }
    default:
      return null;
  }
}

/** `x.len()` → 序列名 */
function lenTargetOf(e: Expr): string | null {
  if (e.kind !== "CallExpr") return null;
  const cal = e.callee;
  if (cal.kind === "FieldExpr" && cal.name === "len" && cal.target.kind === "IdentExpr") return cal.target.name;
  return null;
}

const CMP_OPS = new Set(["<", "<=", ">", ">=", "=="]);

/** 事实序号时钟：边/下界事实建立时刻；失效墓碑记时刻——墓碑晚于事实=死，事实晚于墓碑=活（先杀后建） */
let SEQ = 0;

/** 统一复位入口（`state_reset.ts`）：事实序号时钟归零（只有相对先后有意义，各次检查的事实表互不相通） */
export function resetBoundsProverState(): void {
  SEQ = 0;
}

/** 比较谓词 → 约束边。`a <= b + c` 形（右侧可含常量偏移）；原子含 .c 的全部折入边权 */
function edgesOfCond(e: Expr | null, out: Edge[], loOut?: Map<string, { v: bigint; seq: number }>): void {
  if (e === null) return;
  if (e.kind === "BinaryExpr" && e.op === "&&") {
    edgesOfCond(e.left, out, loOut);
    edgesOfCond(e.right, out, loOut);
    return;
  }
  if (e.kind !== "BinaryExpr" || !CMP_OPS.has(e.op)) return;
  const l = atomOf(e.left);
  const r = atomOf(e.right);
  if (l === null || r === null) return;
  const push = (a: Atom, b: Atom, w: bigint): void => {
    // a <= b + w；常量→变量边补充变量下界
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka === null && kb !== null && loOut !== undefined) {
      const lo = a.c - w - b.c; // a.c <= b.expr + w → b.expr >= a.c - w
      const prev = loOut.get(kb);
      if (prev === undefined || lo > prev.v) loOut.set(kb, { v: lo, seq: ++SEQ });
    }
    if (ka !== null && kb !== null) out.push({ from: ka, to: kb, w: w + b.c - a.c, seq: ++SEQ });
  };
  switch (e.op) {
    case "<":
      push(l, r, -1n);
      break;
    case "<=":
      push(l, r, 0n);
      break;
    case ">":
      push(r, l, -1n);
      break;
    case ">=":
      push(r, l, 0n);
      break;
    case "==":
      push(l, r, 0n);
      push(r, l, 0n);
      break;
  }
}

// ---------------------------------------------------------------------------
// 环境：变量常量下界 + 事实边（分块层叠）
// ---------------------------------------------------------------------------

interface Env {
  readonly lo: Map<string, { v: bigint; seq: number }>; // key "v:name"|"l:name" → 最大已知下界（带建立序号）
  readonly edges: Edge[];
  readonly killed: Map<string, number>; // 失效键 → 墓碑序号（赋值/分支合流/循环回写/结构修改后作废）
  readonly parent: Env | null;
}

function childEnv(parent: Env | null): Env {
  return { lo: new Map(parent?.lo ?? []), edges: [], killed: new Map(), parent };
}

/** 变量/序列失效：v:name 与 l:name 两个事实键同时作废（赋值可能改值也可能改指） */
function killVar(e: Env, name: string): void {
  e.killed.set(`v:${name}`, ++SEQ);
  e.killed.set(`l:${name}`, ++SEQ);
}

/** 仅作废序列长度事实（结构修改：push/clear/mut/own/drop——变量绑定本身未变） */
function killLen(e: Env, name: string): void {
  e.killed.set(`l:${name}`, ++SEQ);
}

/** 仅作废上界/关系边（单调增赋值保留下界：x = x + 正常量 迭代间下界仍有效，上界不可信） */
function killEdges(e: Env, name: string): void {
  e.killed.set(`x:v:${name}`, ++SEQ);
  e.killed.set(`x:l:${name}`, ++SEQ);
}

/** 链上各键的最大墓碑序号 */
function killSeqs(e: Env | null): Map<string, number> {
  const out = new Map<string, number>();
  for (let cur = e; cur !== null; cur = cur.parent) {
    for (const [k, sq] of cur.killed) out.set(k, Math.max(sq, out.get(k) ?? -1));
  }
  return out;
}

function allEdges(e: Env | null): Edge[] {
  const dead = killSeqs(e);
  const edgeDead = (k: string): number => Math.max(dead.get(k) ?? -1, dead.get(`x:${k}`) ?? -1);
  const out: Edge[] = [];
  for (let cur = e; cur !== null; cur = cur.parent) {
    for (const ed of cur.edges) {
      if (ed.seq > edgeDead(ed.from) && ed.seq > edgeDead(ed.to)) out.push(ed);
    }
  }
  return out;
}

function loOf(e: Env | null, k: string): bigint | null {
  // 先算全链最大墓碑：子层 lo 复制自父层，父层在其后立的墓碑仍须作废复制项（B1′：循环头杀 i、体内入口下界不可复活）
  const dead = killSeqs(e).get(k) ?? -1;
  for (let cur = e; cur !== null; cur = cur.parent) {
    const l = cur.lo.get(k);
    if (l !== undefined) return l.seq > dead ? l.v : null; // 先杀后建=活；先建后杀=死，父层更旧不可达
  }
  return null;
}

/** from <= to 可证：最小偏移路径存在且满足 bound；常量左式用下界代数 */
function provableLE(a: Atom, b: Atom, edges: readonly Edge[], e: Env | null): boolean {
  const ka = keyOf(a);
  const kb = keyOf(b);
  if (ka === null) {
    if (kb === null) return a.c <= b.c;
    // a.c <= b.expr：需 b.expr 的下界 lo => a.c <= lo + b.c
    const lo = loOf(e, kb);
    return lo !== null && a.c <= lo + b.c;
  }
  if (kb === null) return false;
  // 最短路（边数有限、负权可能——迭代至收敛上界 n 轮）
  const keys = new Set<string>();
  for (const ed of edges) {
    keys.add(ed.from);
    keys.add(ed.to);
  }
  const dist = new Map<string, bigint>([[ka, 0n]]);
  for (let i = 0; i < keys.size; i++) {
    let changed = false;
    for (const ed of edges) {
      const d = dist.get(ed.from);
      if (d === undefined) continue;
      const nd = d + ed.w;
      const prev = dist.get(ed.to);
      if (prev === undefined || nd < prev) {
        dist.set(ed.to, nd);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const w = dist.get(kb);
  // a.expr <= b.expr + w；b.expr = b.var + b.c，a.expr = a.var + a.c
  return w !== undefined && w + b.c - a.c <= 0n;
}

function provableGE0(a: Atom, e: Env | null): boolean {
  const k = keyOf(a);
  if (k === null) return a.c >= 0n;
  if (a.len !== undefined) return a.c >= 0n; // len(x) >= 0 恒真
  const lo = loOf(e, k);
  return lo !== null && a.c + lo >= 0n;
}

// ---------------------------------------------------------------------------
// 遍历
// ---------------------------------------------------------------------------

interface Ctx {
  readonly diags: BoundsDiag[];
  /** 当前函数内闭包变量名 → 该闭包体可变捕获（赋值或结构修改）的变量/序列集合（K5） */
  readonly closureWrites: Map<string, Set<string>>;
  /** 当前函数内任一闭包体可变捕获的全部变量/序列并集（未知可调用值调用时保守失效，K5） */
  readonly allClosureWrites: Set<string>;
}

function diag(ctx: Ctx, code: string, message: string, fix: string, span: SourceSpan): void {
  ctx.diags.push({ code, message, fixRecipe: fix, span });
}

const MUT_METHODS = new Set(["push", "remove", "clear", "insert", "set_len", "pop", "truncate", "reserve", "push_str"]);

/** 列出序列的结构冻结：s∈S 上的结构方法调用 / own / mut 实参 / drop / 覆写 */
function freezeCheck(ctx: Ctx, x: Expr | null, listed: ReadonlySet<string>): void {
  if (x === null) return;
  switch (x.kind) {
    case "CallExpr": {
      const cal = x.callee;
      if (cal.kind === "FieldExpr" && cal.target.kind === "IdentExpr" && listed.has(cal.target.name) && MUT_METHODS.has(cal.name)) {
        diag(ctx, E0202, `uncheck 围栏内列出序列 ${cal.target.name} 结构冻结：禁 ${cal.name}（len 不变式是证明前提）`, FIX_E0202_FENCE, x.span);
      }
      for (const a of x.args) {
        if (a.mode !== null && a.value.kind === "IdentExpr" && listed.has(a.value.name)) {
          diag(ctx, E0202, `uncheck 围栏内列出序列 ${a.value.name} 结构冻结：禁 ${a.mode} 实参`, FIX_E0202_FENCE, a.span);
        }
      }
      break;
    }
    case "OwnExpr":
      if (x.inner.kind === "IdentExpr" && listed.has(x.inner.name)) {
        diag(ctx, E0202, `uncheck 围栏内列出序列 ${x.inner.name} 结构冻结：禁 own`, FIX_E0202_FENCE, x.span);
      }
      break;
    default:
      break;
  }
  for (const [key, v] of Object.entries(x)) {
    if (NON_CHILD_KEYS.has(key)) continue;
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k.endsWith("Expr") || k === "DivergeExpr") freezeCheck(ctx, v as Expr, listed);
      else if (k === "Block") walkFreezeBlock(ctx, v as Block, listed);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "CallArg") freezeCheck(ctx, (it as { value: Expr }).value, listed);
          else if (k.endsWith("Expr")) freezeCheck(ctx, it as Expr, listed);
        }
      }
    }
  }
}

function walkFreezeBlock(ctx: Ctx, b: Block, listed: ReadonlySet<string>): void {
  for (const s of b.stmts) freezeStmt(ctx, s, listed);
  if (b.tail !== null) freezeCheck(ctx, b.tail, listed);
}

function freezeStmt(ctx: Ctx, s: Stmt, listed: ReadonlySet<string>): void {
  switch (s.kind) {
    case "AssignStmt": {
      // 整绑定覆写改变所指序列（len 不变式失效）；s[i]=/s.f= 不改 len 不在禁令
      if (listed.has(s.target.base) && s.target.path.length === 0) {
        diag(ctx, E0202, `uncheck 围栏内列出序列 ${s.target.base} 结构冻结：禁 覆写`, FIX_E0202_FENCE, s.span);
      }
      freezeCheck(ctx, s.value, listed);
      return;
    }
    case "DropStmt":
      if (s.target.kind === "IdentExpr" && listed.has(s.target.name)) {
        diag(ctx, E0202, `uncheck 围栏内列出序列 ${s.target.name} 结构冻结：禁 drop`, FIX_E0202_FENCE, s.span);
      }
      return;
    case "AnnotatedStmt":
      freezeStmt(ctx, s.stmt, listed);
      return;
    case "ValStmt":
    case "VarStmt":
      freezeCheck(ctx, s.value, listed);
      return;
    case "ExprStmt":
      freezeCheck(ctx, s.expr, listed);
      return;
    case "WhileStmt":
      freezeCheck(ctx, s.cond, listed);
      walkFreezeBlock(ctx, s.body, listed);
      return;
    case "ForStmt":
      freezeCheck(ctx, s.iter, listed);
      walkFreezeBlock(ctx, s.body, listed);
      return;
    case "GuardStmt":
      freezeCheck(ctx, s.cond, listed);
      walkFreezeBlock(ctx, s.elseBlock, listed);
      return;
    case "UncheckStmt":
      walkFreezeBlock(ctx, s.body, new Set([...listed, ...s.names]));
      return;
    case "MaskStmt":
    case "RcheckStmt":
      walkFreezeBlock(ctx, s.body, listed);
      return;
    default:
      for (const [key, v] of Object.entries(s)) {
        if (NON_CHILD_KEYS.has(key)) continue;
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) freezeCheck(ctx, v as Expr, listed);
          else if (k === "Block") walkFreezeBlock(ctx, v as Block, listed);
        }
      }
  }
}

/** 赋值：先作废变量全部既有事实（约束边/下界/len 事实），再按右式重算常量下界 */
function applyAssign(e: Env, name: string, rhs: Expr, op: string): void {
  killVar(e, name);
  const lo = e.lo;
  const a = atomOf(rhs);
  const k = `v:${name}`;
  if (a === null) {
    lo.delete(k);
    return;
  }
  if (op !== "=") {
    const prev = lo.get(k);
    if (prev === undefined || a.v !== undefined || a.len !== undefined) {
      lo.delete(k);
      return;
    }
    lo.set(k, { v: op === "+=" ? prev.v + a.c : op === "-=" ? prev.v - a.c : prev.v, seq: ++SEQ });
    return;
  }
  if (a.v === name && a.len === undefined) {
    const prev = lo.get(k);
    if (prev !== undefined) lo.set(k, { v: prev.v + a.c, seq: ++SEQ });
    return;
  }
  if (a.v === undefined && a.len === undefined) lo.set(k, { v: a.c, seq: ++SEQ });
  else lo.delete(k);
}

/** `x = x + 正常量` / `x += 正常量` 形态的单调增赋值（迭代间下界仍有效） */
function isIncAssign(name: string, op: string, rhs: Expr): boolean {
  const posLit = (x: Expr): boolean =>
    (x.kind === "LiteralExpr" && x.litKind === "int" && BigInt(x.value) >= 0n);
  if (op === "+=") return posLit(rhs);
  if (op !== "=" || rhs.kind !== "BinaryExpr") return false;
  if (rhs.op === "+") {
    return (rhs.left.kind === "IdentExpr" && rhs.left.name === name && posLit(rhs.right))
      || (rhs.right.kind === "IdentExpr" && rhs.right.name === name && posLit(rhs.left));
  }
  return false;
}

/** 循环/合流的定向失效名单：变量 → "inc"（全部单调增赋值，保留下界）| "other"（全杀） */
function collectAssigns(b: Block, out: Map<string, "inc" | "other">): void {
  const mark = (name: string, inc: boolean): void => {
    if (out.get(name) === "other") return;
    out.set(name, inc ? "inc" : "other");
  };
  for (const s of b.stmts) {
    if (s.kind === "AssignStmt" && s.target.path.length === 0) {
      mark(s.target.base, isIncAssign(s.target.base, s.op, s.value));
    }
    collectAssignsStmt(s, out, mark);
  }
  if (b.tail !== null) collectAssignsExpr(b.tail, out, mark);
}

/** 块内全部整绑定赋值目标名及结构修改序列名（递归嵌套块/if/match/闭包体）——分支合流、循环回写与闭包捕获失效名单 */
function collectAssigned(b: Block, out: Set<string>): void {
  for (const s of b.stmts) {
    if (s.kind === "AssignStmt" && s.target.path.length === 0) out.add(s.target.base);
    if (s.kind === "DropStmt" && s.target.kind === "IdentExpr") out.add(s.target.name);
    collectAssignedStmt(s, out);
  }
  if (b.tail !== null) collectAssignedExpr(b.tail, out);
}

function collectAssignedStmt(s: Stmt, out: Set<string>): void {
  if (s.kind === "AnnotatedStmt") { collectAssignedStmt(s.stmt, out); return; }
  if (s.kind === "DropStmt" && s.target.kind === "IdentExpr") out.add(s.target.name);
  for (const [key, v] of Object.entries(s)) {
    if (NON_CHILD_KEYS.has(key)) continue;
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k === "Block") collectAssigned(v as Block, out);
      else if (k.endsWith("Expr")) collectAssignedExpr(v as Expr, out);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "Block") collectAssigned(it as Block, out);
          else if (k === "CallArg") collectAssignedExpr((it as { value: Expr }).value, out);
          else if (k.endsWith("Expr")) collectAssignedExpr(it as Expr, out);
        }
      }
    }
  }
}

function collectAssignedExpr(x: Expr | null, out: Set<string>): void {
  if (x === null) return;
  if (x.kind === "CallExpr") {
    const cal = x.callee;
    if (cal.kind === "FieldExpr" && cal.target.kind === "IdentExpr" && MUT_METHODS.has(cal.name)) {
      out.add(cal.target.name);
    }
    for (const a of x.args) {
      if (a.mode !== null && a.value.kind === "IdentExpr") out.add(a.value.name);
    }
  } else if (x.kind === "OwnExpr" && x.inner.kind === "IdentExpr") {
    out.add(x.inner.name);
  }
  for (const [key, v] of Object.entries(x)) {
    if (NON_CHILD_KEYS.has(key)) continue;
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k === "Block") collectAssigned(v as Block, out);
      else if (k.endsWith("Expr")) collectAssignedExpr(v as Expr, out);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "Block") collectAssigned(it as Block, out);
          else if (k === "CallArg") collectAssignedExpr((it as { value: Expr }).value, out);
          else if (k.endsWith("Expr")) collectAssignedExpr(it as Expr, out);
        }
      }
    }
  }
}

type MarkFn = (name: string, inc: boolean) => void;

function collectAssignsStmt(s: Stmt, out: Map<string, "inc" | "other">, mark: MarkFn): void {
  if (s.kind === "AnnotatedStmt") { collectAssignsStmt(s.stmt, out, mark); return; }
  if (s.kind === "DropStmt" && s.target.kind === "IdentExpr") mark(s.target.name, false);
  for (const [key, v] of Object.entries(s)) {
    if (NON_CHILD_KEYS.has(key)) continue;
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k === "Block") collectAssigns(v as Block, out);
      else if (k.endsWith("Expr")) collectAssignsExpr(v as Expr, out, mark);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "Block") collectAssigns(it as Block, out);
          else if (k === "CallArg") collectAssignsExpr((it as { value: Expr }).value, out, mark);
          else if (k.endsWith("Expr")) collectAssignsExpr(it as Expr, out, mark);
        }
      }
    }
  }
}

function collectAssignsExpr(x: Expr | null, out: Map<string, "inc" | "other">, mark: MarkFn): void {
  if (x === null) return;
  if (x.kind === "CallExpr") {
    const cal = x.callee;
    if (cal.kind === "FieldExpr" && cal.target.kind === "IdentExpr" && MUT_METHODS.has(cal.name)) {
      mark(cal.target.name, false);
    }
    for (const a of x.args) {
      if (a.mode !== null && a.value.kind === "IdentExpr") mark(a.value.name, false);
    }
  } else if (x.kind === "OwnExpr" && x.inner.kind === "IdentExpr") {
    mark(x.inner.name, false);
  }
  for (const [key, v] of Object.entries(x)) {
    if (NON_CHILD_KEYS.has(key)) continue;
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k === "Block") collectAssigns(v as Block, out);
      else if (k.endsWith("Expr")) collectAssignsExpr(v as Expr, out, mark);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "Block") collectAssigns(it as Block, out);
          else if (k === "CallArg") collectAssignsExpr((it as { value: Expr }).value, out, mark);
          else if (k.endsWith("Expr")) collectAssignsExpr(it as Expr, out, mark);
        }
      }
    }
  }
}

/** 定向失效：全部赋值为单调增形态 → 只杀上界边（下界迭代间仍有效）；否则全杀（B1′） */
function invalidateAssigned(e: Env, b: Block): void {
  const assigns = new Map<string, "inc" | "other">();
  collectAssigns(b, assigns);
  for (const [name, cls] of assigns) {
    if (cls === "inc") killEdges(e, name);
    else killVar(e, name);
  }
}

/** 围栏内表达式扫描：对列出序列的下标访问做界内证明；表达式级 if/match 走条件环境 */
function scanExpr(ctx: Ctx, x: Expr | null, e: Env, listed: ReadonlySet<string>): void {
  if (x === null) return;
  switch (x.kind) {
    case "IndexExpr": {
      if (x.target.kind === "IdentExpr" && listed.has(x.target.name)) {
        const idx = atomOf(x.index);
        const edges = allEdges(e);
        const bound: Atom = { c: -1n, len: x.target.name }; // i <= len - 1 ⟺ i < len
        const ok = idx !== null && provableGE0(idx, e) && provableLE(idx, bound, edges, e);
        if (!ok) {
          diag(
            ctx,
            E0711,
            `uncheck 围栏内下标 \`${x.target.name}[…]\` 未证明在界内（需支配 guard / 区间代数推出 0 <= i < ${x.target.name}.len()）`,
            FIX_E0711,
            x.span,
          );
        }
      }
      scanExpr(ctx, x.target, e, listed);
      scanExpr(ctx, x.index, e, listed);
      return;
    }
    case "SpinExpr": {
      if (x.form === "if") {
        // S3-Spin-2：泛型谓词条件不含运行期值/界事实，跳过 cond；两臂与 IfExpr 同构并在合流处作废被赋值变量
        const assigned = new Set<string>();
        walkBlock(ctx, x.then, childEnv(e), listed);
        collectAssigned(x.then, assigned);
        if (x.elseBranch !== null) {
          if (x.elseBranch.kind === "Block") {
            walkBlock(ctx, x.elseBranch, childEnv(e), listed);
            collectAssigned(x.elseBranch, assigned);
          } else {
            scanExpr(ctx, x.elseBranch, e, listed);
            collectAssignedExpr(x.elseBranch, assigned);
          }
        }
        for (const n of assigned) killVar(e, n);
        return;
      }
      if (x.forIter !== undefined) scanExpr(ctx, x.forIter, e, listed);
      walkBlock(ctx, x.then, childEnv(e), listed);
      return;
    }
    case "ConstBlockExpr":
      // S3-Spin-3：编译期求值块在运行期已折叠为常量，不改变外层边界事实
      return;
    case "IfExpr": {
      scanExpr(ctx, x.cond, e, listed);
      const thenEnv = childEnv(e);
      edgesOfCond(x.cond, thenEnv.edges, thenEnv.lo);
      walkBlock(ctx, x.then, thenEnv, listed);
      const assigned = new Set<string>();
      collectAssigned(x.then, assigned);
      if (x.elseBranch !== null) {
        if (x.elseBranch.kind === "Block") {
          walkBlock(ctx, x.elseBranch, e, listed);
          collectAssigned(x.elseBranch, assigned);
        } else scanExpr(ctx, x.elseBranch, e, listed);
      }
      for (const n of assigned) killVar(e, n); // 分支合流：臂内被赋值的变量事实作废
      return;
    }
    case "MatchExpr": {
      scanExpr(ctx, x.scrutinee, e, listed);
      const assigned = new Set<string>();
      for (const arm of x.arms) {
        const armEnv = childEnv(e);
        if (arm.guard !== null) {
          scanExpr(ctx, arm.guard, e, listed);
          edgesOfCond(arm.guard, armEnv.edges, armEnv.lo);
        }
        if (arm.body.kind === "Block") {
          walkBlock(ctx, arm.body, armEnv, listed);
          collectAssigned(arm.body, assigned);
        } else scanExpr(ctx, arm.body, armEnv, listed);
      }
      for (const n of assigned) killVar(e, n);
      return;
    }
    case "CallExpr": {
      // 结构修改使 len 事实失效：x.push/clear/… 与 mut/own 实参（围栏内外同样规则——冻结是围栏加严，不是豁免）
      const cal = x.callee;
      if (cal.kind === "FieldExpr" && cal.target.kind === "IdentExpr" && MUT_METHODS.has(cal.name)) {
        killLen(e, cal.target.name);
      }
      for (const a of x.args) {
        if (a.mode !== null && a.value.kind === "IdentExpr") killLen(e, a.value.name);
      }
      // K5 调用点失效：已知闭包变量调用作废其可变捕获集；其他非纯 .len() 调用保守作废全函数闭包可变捕获并集
      if (lenTargetOf(x) === null) {
        if (cal.kind === "IdentExpr" && ctx.closureWrites.has(cal.name)) {
          for (const n of ctx.closureWrites.get(cal.name)!) killVar(e, n);
        } else if (ctx.allClosureWrites.size > 0) {
          for (const n of ctx.allClosureWrites) killVar(e, n);
        }
      }
      scanExpr(ctx, x.callee, e, listed);
      for (const a of x.args) scanExpr(ctx, a.value, e, listed);
      return;
    }
    case "OwnExpr":
      if (x.inner.kind === "IdentExpr") killLen(e, x.inner.name);
      scanExpr(ctx, x.inner, e, listed);
      return;
    case "ClosureExpr": {
      const inner = childEnv(e);
      const assigned = new Set<string>();
      if (x.body.kind === "Block") {
        walkBlock(ctx, x.body, inner, listed);
        collectAssigned(x.body, assigned);
      } else {
        scanExpr(ctx, x.body, inner, listed);
        collectAssignedExpr(x.body, assigned);
      }
      for (const n of assigned) {
        ctx.allClosureWrites.add(n);
        killVar(e, n); // K5 构造点失效：闭包构造时即作废可变捕获变量事实
      }
      return;
    }
    case "CatchExpr": {
      scanExpr(ctx, x.inner, e, listed);
      const assigned = new Set<string>();
      if (x.body.kind === "Block") {
        walkBlock(ctx, x.body, childEnv(e), listed);
        collectAssigned(x.body, assigned);
      } else scanExpr(ctx, x.body, e, listed);
      for (const n of assigned) killVar(e, n);
      return;
    }
    default:
      for (const [key, v] of Object.entries(x)) {
        if (NON_CHILD_KEYS.has(key)) continue;
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr") || k === "DivergeExpr") scanExpr(ctx, v as Expr, e, listed);
          else if (k === "Block") walkBlock(ctx, v as Block, e, listed);
        } else if (Array.isArray(v)) {
          for (const it of v) {
            if (it !== null && typeof it === "object" && "kind" in it) {
              const k = (it as { kind: string }).kind;
              if (k === "CallArg") scanExpr(ctx, (it as { value: Expr }).value, e, listed);
              else if (k.endsWith("Expr")) scanExpr(ctx, it as Expr, e, listed);
            }
          }
        }
      }
  }
}

function walkBlock(ctx: Ctx, b: Block, e: Env, listed: ReadonlySet<string>): void {
  const inner = childEnv(e);
  for (const s of b.stmts) walkStmt(ctx, s, inner, listed);
  if (b.tail !== null) scanExpr(ctx, b.tail, inner, listed);
}

/** 若右式含闭包或绑定自已知闭包变量，登记到 closureWrites（K5） */
function bindClosureWrites(ctx: Ctx, name: string, rhs: Expr): void {
  if (rhs.kind === "ClosureExpr") {
    const writes = new Set<string>();
    if (rhs.body.kind === "Block") collectAssigned(rhs.body, writes);
    else collectAssignedExpr(rhs.body, writes);
    const prev = ctx.closureWrites.get(name) ?? new Set<string>();
    for (const w of writes) prev.add(w);
    ctx.closureWrites.set(name, prev);
  } else if (rhs.kind === "IdentExpr" && ctx.closureWrites.has(rhs.name)) {
    const prev = ctx.closureWrites.get(name) ?? new Set<string>();
    for (const w of ctx.closureWrites.get(rhs.name)!) prev.add(w);
    ctx.closureWrites.set(name, prev);
  }
}

function walkStmt(ctx: Ctx, s: Stmt, e: Env, listed: ReadonlySet<string>): void {
  switch (s.kind) {
    case "ValStmt":
      if (s.pattern.kind === "PatternBinding") bindClosureWrites(ctx, s.pattern.name, s.value);
      scanExpr(ctx, s.value, e, listed);
      return;
    case "VarStmt":
      bindClosureWrites(ctx, s.name, s.value);
      scanExpr(ctx, s.value, e, listed);
      applyAssign(e, s.name, s.value, "=");
      return;
    case "AssignStmt":
      if (s.target.path.length === 0) bindClosureWrites(ctx, s.target.base, s.value);
      scanExpr(ctx, s.value, e, listed);
      if (s.target.path.length === 0) applyAssign(e, s.target.base, s.value, s.op);
      return;
    case "DropStmt":
      if (s.target.kind === "IdentExpr") killLen(e, s.target.name);
      return;
    case "AnnotatedStmt":
      walkStmt(ctx, s.stmt, e, listed);
      return;
    case "GuardStmt":
      scanExpr(ctx, s.cond, e, listed);
      walkBlock(ctx, s.elseBlock, e, listed);
      edgesOfCond(s.cond, e.edges, e.lo); // guard 公理支配其后同块语句
      return;
    case "WhileStmt": {
      scanExpr(ctx, s.cond, e, listed);
      invalidateAssigned(e, s.body); // 循环回写：体内被赋值变量的事实失效（单调增保留下界）
      const body = childEnv(e);
      edgesOfCond(s.cond, body.edges, body.lo); // 循环条件支配体
      walkBlock(ctx, s.body, body, listed);
      return;
    }
    case "ForStmt": {
      scanExpr(ctx, s.iter, e, listed);
      invalidateAssigned(e, s.body);
      const body = childEnv(e);
      if (s.item !== null && s.iter.kind === "BinaryExpr" && s.iter.op === "..") {
        const a = atomOf(s.iter.left);
        const b = atomOf(s.iter.right);
        if (a !== null && keyOf(a) === null) body.lo.set(`v:${s.item}`, { v: a.c, seq: ++SEQ });
        else if (a !== null && keyOf(a) !== null) body.edges.push({ from: `v:${s.item}`, to: keyOf(a)!, w: 0n + a.c, seq: ++SEQ });
        if (b !== null && keyOf(b) !== null) body.edges.push({ from: `v:${s.item}`, to: keyOf(b)!, w: -1n + b.c, seq: ++SEQ });
      }
      walkBlock(ctx, s.body, body, listed);
      return;
    }
    case "ReturnStmt":
    case "RaiseStmt":
      scanExpr(ctx, s.value, e, listed);
      return;
    case "ExprStmt":
      scanExpr(ctx, s.expr, e, listed);
      return;
    case "UncheckStmt": {
      const inner = new Set([...listed, ...s.names]);
      walkBlock(ctx, s.body, e, inner);
      for (const st of s.body.stmts) freezeStmt(ctx, st, inner);
      return;
    }
    case "MaskStmt":
    case "RcheckStmt":
      walkBlock(ctx, s.body, e, listed);
      return;
    default:
      for (const [key, v] of Object.entries(s)) {
        if (NON_CHILD_KEYS.has(key)) continue;
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) scanExpr(ctx, v as Expr, e, listed);
          else if (k === "Block") walkBlock(ctx, v as Block, e, listed);
        }
      }
  }
}

/** 外层扫描：uncheck 进入证明态；guard/条件公理沿外层环境累积（uncheck 可嵌在守卫内） */
function scanTop(ctx: Ctx, s: Stmt, e: Env): void {
  switch (s.kind) {
    case "UncheckStmt": {
      const listed = new Set(s.names);
      walkBlock(ctx, s.body, e, listed);
      const fe = childEnv(e);
      for (const st of s.body.stmts) freezeStmt(ctx, st, listed);
      return;
    }
    case "GuardStmt":
      scanExpr(ctx, s.cond, e, new Set());
      scanTopBlock(ctx, s.elseBlock, e);
      edgesOfCond(s.cond, e.edges, e.lo);
      return;
    case "WhileStmt": {
      invalidateAssigned(e, s.body);
      const body = childEnv(e);
      edgesOfCond(s.cond, body.edges, body.lo);
      scanTopBlock(ctx, s.body, body);
      return;
    }
    case "ForStmt": {
      invalidateAssigned(e, s.body);
      const body = childEnv(e);
      if (s.item !== null && s.iter.kind === "BinaryExpr" && s.iter.op === "..") {
        const a = atomOf(s.iter.left);
        const b = atomOf(s.iter.right);
        if (a !== null && keyOf(a) === null) body.lo.set(`v:${s.item}`, { v: a.c, seq: ++SEQ });
        if (b !== null && keyOf(b) !== null) body.edges.push({ from: `v:${s.item}`, to: keyOf(b)!, w: -1n + b.c, seq: ++SEQ });
      }
      scanTopBlock(ctx, s.body, body);
      return;
    }
    case "ValStmt":
      if (s.pattern.kind === "PatternBinding") bindClosureWrites(ctx, s.pattern.name, s.value);
      scanExpr(ctx, s.value, e, new Set());
      return;
    case "VarStmt":
      bindClosureWrites(ctx, s.name, s.value);
      scanExpr(ctx, s.value, e, new Set());
      applyAssign(e, s.name, s.value, "=");
      return;
    case "AssignStmt":
      if (s.target.path.length === 0) bindClosureWrites(ctx, s.target.base, s.value);
      scanExpr(ctx, s.value, e, new Set());
      if (s.target.path.length === 0) applyAssign(e, s.target.base, s.value, s.op);
      return;
    case "DropStmt":
      if (s.target.kind === "IdentExpr") killLen(e, s.target.name);
      return;
    case "AnnotatedStmt":
      scanTop(ctx, s.stmt, e);
      return;
    case "ExprStmt":
      scanExpr(ctx, s.expr, e, new Set());
      return;
    case "MaskStmt":
    case "RcheckStmt":
      scanTopBlock(ctx, s.body, e);
      return;
    default:
      for (const [key, v] of Object.entries(s)) {
        if (NON_CHILD_KEYS.has(key)) continue;
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) scanExpr(ctx, v as Expr, e, new Set());
          else if (k === "Block") scanTopBlock(ctx, v as Block, e);
        }
      }
  }
}

function scanTopBlock(ctx: Ctx, b: Block, e: Env): void {
  const inner = childEnv(e);
  for (const s of b.stmts) scanTop(ctx, s, inner);
}

function walkFn(ctx: Ctx, f: FnDecl): void {
  if (f.body === null || f.isSpin === true) return;
  ctx.closureWrites.clear();
  ctx.allClosureWrites.clear();
  const outer = childEnv(null);
  for (const s of f.body.stmts) scanTop(ctx, s, outer);
  if (f.body.tail !== null) scanExpr(ctx, f.body.tail, outer, new Set());
}

export function checkBounds(file: ModuleFile): BoundsDiag[] {
  const ctx: Ctx = { diags: [], closureWrites: new Map(), allClosureWrites: new Set() };
  const go = (d: TopDecl): void => {
    if (d.kind === "FnDecl") walkFn(ctx, d);
    else if (d.kind === "ImplDecl" || d.kind === "TraitDecl") {
      for (const m of d.members) if (m.kind === "FnDecl") walkFn(ctx, m);
    }
  };
  for (const d of file.items) go(d);
  return ctx.diags;
}
