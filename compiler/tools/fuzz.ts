// ============================================================================
// fuzz —— M2b-1 差分模糊（R6），只读
//
// 依据：docs/plan/archive/m2b_reference_execution_plan.md §3.2、§4 第 3 条。以规范语料、35 号、
// seed_10 中可执行的 .jn 为种子，在 AST 上做针对内存模型的变异（打印后重新解析，保证可解析），
// 每个变异体同时交给现行检查器与参考执行（每个自由函数跑 VARIANTS 组输入，另跑蓝图测试），按差分矩阵归类：
//   接受 ∧ 违例 / 泄漏   健全性缺陷：逐条删语句最小化后输出
//   拒绝（内存规则）∧ 各组输入均无违例   疑似误拒（计入误拒率）
// 伪随机固定种子，结果可复现。
// S2.1b-5 起另有四种结构算子（块形态分支、分支内新绑定、箭头闭包、去类型标注），输出里逐算子给出变异体 / 接受 / 拒绝；
// `--legacy-ops` 只用此前的 16 个算子，供同语料对照（此前的“字段路径 own 两次”因 PatternBinding 缺 mode 恒被跳过，已修，该算子现在会产生变异体；
// 修之前的提交 01ae575 上 `--legacy-ops` 与 9e063f0 逐变异体相同）。
//
// 运行：node tools/fuzz.ts [--n 变异体数] [--seed 种子] [--show 条数] [--legacy-ops] [--gc-audit=<off|normal|stress>] [--out 目录]
// 退出码：健全性缺陷、GC 审计缺陷或 R5b 违例非 0 即为 1。
// --out <目录>：写出全部健全性缺陷的最小化程序 defect_<n>.jn / type_defect_<n>.jn（不受 --show 限制），并写缺陷清单
//   defects.json = { schema: 1, seed, defects: [{ id: "defect_<n>" | "type_defect_<n>", kind: "memory" | "type", unit, desc, detail,
//   main, files: [{ name, text }] }] }——files 是缺陷单元的全部文件（主文件 main 替换为最小化程序），零缺陷时 defects 为空表。
//   编排器主控据此在 merge-base 基线与待验两棵树上重放判定（tools/orchestrator/fuzz_replay.ts，T-20261127-orch-fuzz-baseline-replay）。
// ============================================================================

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkerVerdict,
  classifyFuzzEval,
  corpus35,
  isBad,
  isGcAuditViolation,
  MEMORY_CODES,
  parseGcAuditCliArg,
  seed10,
  specCorpus,
  type Unit,
  unitOutcome,
} from "../src/backend/js/corpus.ts";
import type { GcAuditMode } from "../runtime/gc_rt.ts";
import { collectDecls, drive, load, parseSource, runOne, type TestOutcome, VARIANTS } from "../src/backend/js/run.ts";
import { printModule } from "../src/frontend/ast_printer.ts";
import { TyCoverageError } from "../src/verify/ty_coverage.ts";
import type { Block, Expr, FnDecl, ModuleFile, Stmt } from "../src/frontend/surface_ast.ts";

// ---- 伪随机 ----------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, xs: readonly T[]): T | undefined {
  return xs[Math.floor(rng() * xs.length)];
}

// ---- 变异（AST 上做；节点为只读类型，变异体是克隆，按可写对象改） --------------------

type W = Record<string, unknown>;

interface Sites {
  readonly blocks: W[]; // Block（stmts 可改）
  readonly args: W[]; // CallArg
  readonly params: W[]; // 非 self 的 Param
  readonly calls: W[]; // CallExpr（S1.6：增删实参）
  readonly values: { holder: W; key: string }[]; // 值位置上的表达式（ValStmt.value、ReturnStmt.value）
  readonly closures: W[]; // ClosureExpr（S2.1b-5：块体改箭头）
  readonly typed: W[]; // 带类型标注的 ValStmt / VarStmt（S2.1b-5：去掉标注）
  readonly bodies: { block: W; params: W[] }[]; // 自由函数 / 方法体与其非 self 形参（S2.2-4：句柄算子要看形参类型）
  readonly rchecks: W[]; // RcheckStmt（S2.2-4）
  readonly places: W[]; // 目标带路径的 AssignStmt（S2.2-4：位置调用前缀）
  /** T-20261117 D151：块在父块里的位置（函数体为 null）与语句在所属块里的位置——句柄算子按“此处可见的绑定及其类型”挑目标 */
  readonly blockLoc: Map<W, Loc | null>;
  readonly stmtLoc: Map<W, Loc>;
  /** S2.3-3：自由函数 / 方法节点（供 Arena `@safe` 属性切换算子使用） */
  readonly fns: W[];
}

interface Loc { readonly block: W; readonly idx: number }

function collect(ast: ModuleFile): Sites {
  const s: Sites = { blocks: [], args: [], params: [], values: [], calls: [], closures: [], typed: [], bodies: [], rchecks: [], places: [], blockLoc: new Map(), stmtLoc: new Map(), fns: [] };
  const fns: FnDecl[] = [];
  for (const it of ast.items) {
    if (it.kind === "FnDecl" && it.body !== null) fns.push(it);
    if (it.kind === "ImplDecl") for (const m of it.members) if (m.kind === "FnDecl" && m.body !== null) fns.push(m);
  }
  const walk = (n: unknown): void => {
    if (n === null || typeof n !== "object") return;
    if (Array.isArray(n)) {
      for (const x of n) walk(x);
      return;
    }
    const w = n as W;
    if (w.kind === "Block") s.blocks.push(w);
    if (w.kind === "CallArg") s.args.push(w);
    if (w.kind === "CallExpr") s.calls.push(w);
    if (w.kind === "ClosureExpr") s.closures.push(w);
    if (w.kind === "RcheckStmt") s.rchecks.push(w);
    if (w.kind === "AssignStmt" && ((w.target as W).path as unknown[]).length > 0) s.places.push(w);
    if ((w.kind === "ValStmt" || w.kind === "VarStmt") && w.typeAnn !== null && w.typeAnn !== undefined) s.typed.push(w);
    if ((w.kind === "ValStmt" || w.kind === "ReturnStmt") && w.value !== null && w.value !== undefined) s.values.push({ holder: w, key: "value" });
    for (const [k, v] of Object.entries(w)) if (k !== "span") walk(v);
  };
  // 位置索引（与上面的收集分开遍历，不改 blocks 等列表的顺序——`--legacy-ops` 的随机序列依赖它）
  const locate = (n: unknown, ctx: Loc | null): void => {
    if (n === null || typeof n !== "object") return;
    if (Array.isArray(n)) {
      for (const x of n) locate(x, ctx);
      return;
    }
    const w = n as W;
    if (w.kind === "Block") {
      s.blockLoc.set(w, ctx);
      (w.stmts as W[]).forEach((st, i) => {
        s.stmtLoc.set(st, { block: w, idx: i });
        locate(st, { block: w, idx: i });
      });
      locate(w.tail, { block: w, idx: (w.stmts as W[]).length });
      return;
    }
    for (const [k, v] of Object.entries(w)) if (k !== "span") locate(v, ctx);
  };
  for (const f of fns) {
    s.fns.push(f as unknown as W);
    for (const p of f.params) if (!p.isSelf) s.params.push(p as unknown as W);
    s.bodies.push({ block: f.body as unknown as W, params: f.params.filter((p) => !p.isSelf && p.kind === "Param") as unknown as W[] });
    walk(f.body);
    locate(f.body, null);
  }
  return s;
}

const MODES = [null, "own", "mut"] as const;

/** 语句内出现的字段链（克隆用）；不进闭包体之外的语句块。 */
function fieldsIn(n: unknown, out: W[] = []): W[] {
  if (n === null || typeof n !== "object") return out;
  if (Array.isArray(n)) {
    for (const x of n) fieldsIn(x, out);
    return out;
  }
  const w = n as W;
  if (w.kind === "Block") return out;
  if (w.kind === "CallExpr") {
    // 被调者 x.m 不是字段读取，但 x.f.m 的 x.f 是
    const c = w.callee as W;
    if (c.kind === "FieldExpr") fieldsIn(c.target, out);
    else fieldsIn(c, out);
    fieldsIn(w.args, out);
    return out;
  }
  if (w.kind === "FieldExpr") {
    let cur: W = w;
    while (cur.kind === "FieldExpr") cur = cur.target as W;
    if (cur.kind === "IdentExpr" || cur.kind === "SelfExpr") out.push(w);
    return out;
  }
  for (const [k, v] of Object.entries(w)) if (k !== "span") fieldsIn(v, out);
  return out;
}

/** 与类型多半不兼容的值（S1.6：类型健全性算子）。 */
function badLiteral(rng: () => number, span: unknown): W {
  const r = rng();
  if (r < 0.4) return { kind: "LiteralExpr", litKind: "bool", value: "true", span };
  if (r < 0.7) return { kind: "LiteralExpr", litKind: "string", value: "s", span };
  if (r < 0.85) return { kind: "NullExpr", span };
  return { kind: "LiteralExpr", litKind: "int", value: "1", span };
}

function bindingNames(stmts: readonly Stmt[], upto: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < upto; i++) {
    const st = stmts[i];
    if (st?.kind === "ValStmt" && st.pattern.kind === "PatternBinding") out.push(st.pattern.name);
    if (st?.kind === "VarStmt") out.push(st.name);
  }
  return out;
}

/**
 * 终止语句（next/00 §2.2 第 1 条的语法可见部分，决策 R5b）：`return` / `raise` / `break` / `continue`，发散的 `?:` 语句，
 * 以及含终止语句的块（第 2 条）。其后的同层语句静态不可达，所有权状态机不遍历——变异算子不往那里插语句，
 * 否则差分里的「接受」「拒绝」在不可达代码上没有对照意义。返回 `never` 的调用需要类型，AST 上看不出，不判。
 */
function terminates(x: Stmt | W | undefined): boolean {
  if (x === undefined || x === null) return false;
  const k = (x as W).kind;
  if (k === "ReturnStmt" || k === "RaiseStmt" || k === "BreakStmt" || k === "ContinueStmt") return true;
  if (k === "Block") return ((x as W).stmts as Stmt[]).some((y) => terminates(y));
  return false;
}
/** 插入点 `at`（插到 `st[at]` 之前）是否落在某条终止语句之后 */
function afterTerminator(st: readonly Stmt[], at: number): boolean {
  return st.slice(0, at).some((x) => terminates(x));
}

/** 单块内排在第一条终止语句之后的不可达语句数（决策 R5b）；`deadStmtCount` 与算子守卫共用此单一定义 */
function deadStmtsIn(st: readonly Stmt[]): number {
  const k = st.findIndex((x) => terminates(x));
  return k >= 0 ? st.length - 1 - k : 0;
}

/** 各块里排在第一条终止语句之后的语句数之和（不可达语句，决策 R5b）；变异不得让它变大 */
function deadStmtCount(ast: ModuleFile): number {
  let n = 0;
  for (const b of collect(ast).blocks) n += deadStmtsIn(b.stmts as Stmt[]);
  return n;
}


// ---- S2.2-4：句柄与借用算子的辅助 ----------------------------------------------------

interface HBind { readonly name: string; readonly ty: W; readonly main: boolean; readonly nullable: boolean; readonly inner: W }

/** 类型 `handle T` / `handle(own) T` / `handle(own)? T`（可空主柄解析为 TypeNullable(TypeRef)）的识别 */
function handleOf(ty: unknown): { main: boolean; nullable: boolean; inner: W } | null {
  const t = ty as W | null | undefined;
  if (t === null || t === undefined) return null;
  if (t.kind === "TypeNullable") {
    const r = handleOf(t.inner);
    return r !== null && r.main ? { ...r, nullable: true } : null;
  }
  if (t.kind === "TypeRef" && t.ctor === "handle") return { main: (t.params as string[]).includes("own"), nullable: false, inner: t.inner as W };
  return null;
}

/** 一个可见绑定：名字、标注类型（检查器对类型不可见的绑定报 E0311，所以被接受的种子里带句柄的绑定都有标注）、形态（形参 / val / var）、形参模态 */
interface VisBind { readonly name: string; readonly ty: W | null; readonly kind: "param" | "val" | "var"; readonly mode: string | null }

/**
 * 块 `b` 的第 `upto` 条语句之前可见的绑定，由外向内排列（同名者内层遮蔽外层）：沿块的父链上行，
 * 每层只算那条“含本块的语句”之前的绑定，函数体一层再加形参（T-20261117 D151：此前只看本块，嵌套块里的句柄绑定与形参都看不见，
 * 目标选择又完全不看类型，句柄算子的变异体大多落在错误的目标上）
 */
function visibleBindings(s: Sites, b: W, upto: number): VisBind[] {
  const layers: VisBind[][] = [];
  let cur: W | undefined = b;
  let u = upto;
  while (cur !== undefined) {
    const layer: VisBind[] = [];
    const st = cur.stmts as W[];
    for (let i = 0; i < u && i < st.length; i++) {
      const x = st[i]!;
      if (x.kind === "VarStmt") layer.push({ name: x.name as string, ty: (x.typeAnn as W | null) ?? null, kind: "var", mode: null });
      else if (x.kind === "ValStmt" && (x.pattern as W).kind === "PatternBinding") layer.push({ name: (x.pattern as W).name as string, ty: (x.typeAnn as W | null) ?? null, kind: "val", mode: null });
    }
    const body = s.bodies.find((x) => x.block === cur);
    if (body !== undefined) layer.unshift(...body.params.map((p) => ({ name: p.name as string, ty: (p.type as W | null) ?? null, kind: "param" as const, mode: (p.mode as string | null) ?? null })));
    layers.push(layer);
    const loc: Loc | null | undefined = s.blockLoc.get(cur);
    if (loc === null || loc === undefined) break;
    cur = loc.block;
    u = loc.idx;
  }
  return layers.reverse().flat();
}

/** 位置 `upto` 之前可见的句柄绑定：每个名字取最内层的那一个，且它的类型是句柄（被同名的非句柄绑定遮蔽的不算） */
function handleBindings(s: Sites, b: W, upto: number): HBind[] {
  const byName = new Map<string, VisBind>();
  for (const v of visibleBindings(s, b, upto)) byName.set(v.name, v);
  const out: HBind[] = [];
  for (const v of byName.values()) {
    const h = handleOf(v.ty);
    if (h !== null) out.push({ name: v.name, ty: v.ty!, ...h });
  }
  return out;
}

// ---- S2.3-3：Arena 算子辅助（按可见绑定类型挑选目标，防 D154 式低效命中）------------------

interface ABind {
  readonly name: string;
  readonly ty: W;
  readonly mut: boolean;
  readonly inner: W;
  readonly shape: "obj" | "slice" | "str";
}

function arenaOf(ty: unknown): { mut: boolean; inner: W; shape: "obj" | "slice" | "str" } | null {
  const t = ty as W | null | undefined;
  if (t === null || t === undefined) return null;
  if (t.kind === "TypeRef" && t.ctor === "arena") {
    const inner = t.inner as W;
    const shape: "obj" | "slice" | "str" =
      inner.kind === "TypeSlice"
        ? "slice"
        : inner.kind === "TypeName" && (inner.path as string[]).length === 1 && (inner.path as string[])[0] === "str"
          ? "str"
          : "obj";
    return { mut: (t.params as string[]).includes("mut"), inner, shape };
  }
  return null;
}

function isBumpArenaTy(ty: unknown): boolean {
  const t = ty as W | null | undefined;
  return t !== null && t !== undefined && t.kind === "TypeName" && (t.path as string[]).at(-1) === "BumpArena";
}

function arenaBindings(s: Sites, b: W, upto: number): ABind[] {
  const byName = new Map<string, VisBind>();
  for (const v of visibleBindings(s, b, upto)) byName.set(v.name, v);
  const out: ABind[] = [];
  for (const v of byName.values()) {
    const a = arenaOf(v.ty);
    if (a !== null) out.push({ name: v.name, ty: v.ty!, ...a });
  }
  return out;
}

function bumpArenaBindings(s: Sites, b: W, upto: number): VisBind[] {
  const byName = new Map<string, VisBind>();
  for (const v of visibleBindings(s, b, upto)) byName.set(v.name, v);
  return [...byName.values()].filter((v) => isBumpArenaTy(v.ty));
}

// ---- P-29 第一步：元组算子辅助（分量 .pN 读写/移交、val/match 元组解构、own 解构后重用）----

interface TBind {
  readonly name: string;
  readonly elems: readonly W[];
  readonly kind: "param" | "val" | "var";
  readonly mode: string | null;
}

function tupleBindings(s: Sites, b: W, upto: number): TBind[] {
  const byName = new Map<string, VisBind>();
  for (const v of visibleBindings(s, b, upto)) byName.set(v.name, v);
  const out: TBind[] = [];
  for (const v of byName.values()) {
    const t = v.ty;
    if (t !== null && t.kind === "TypeTuple" && Array.isArray(t.items) && (t.items as W[]).length >= 2) {
      out.push({ name: v.name, elems: t.items as W[], kind: v.kind, mode: v.mode });
    }
  }
  return out;
}

const TUPLE_RULE_CODES: Readonly<Record<string, readonly string[]>> = {
  "元组分量读写（.pN）": ["E0106", "E0201", "E0202", "E0211", "E0339", "E0345"],
  "元组分量 own 移交": ["E0201", "E0202", "E0211", "E0214", "E0216"],
  "元组 val 解构": ["E0201", "E0202", "E0211", "E0216", "E0319", "E0320"],
  "元组 match 解构": ["E0201", "E0202", "E0211", "E0216", "E0319", "E0337"],
  "元组 own 解构后重用": ["E0201", "E0202", "E0211"],
};

const ARENA_RULE_CODES: Readonly<Record<string, readonly string[]>> = {
  "arena 取读借用（get）": ["E0202", "E0322", "E0328", "E0345", "W0306"],
  "arena 取写借用（get_mut）": ["E0202", "E0323", "E0324", "E0325", "E0328", "E0345"],
  "arena 整值写（set）": ["E0202", "E0323", "E0324", "E0345"],
  "arena drop 域": ["E0201", "E0202", "E0211", "E0322"],
  "arena 重绑域": ["E0106", "E0202", "E0322"],
  "arena 移交域": ["E0201", "E0202", "E0211", "E0322"],
  "arena drop 胖指针": ["E0221"],
  "arena 裸解引用": ["E0328", "E0329", "E0202", "E0216"],
  "arena 切换可变性": ["E0322", "E0323", "E0324", "E0325", "E0329", "W0306"],
  "arena 切换 @safe": ["E0329", "W0307", "W0306"],
};

/** 围栏的根里“自有”的：局部 `var`、`own` 形参（`drop v` / `v.clear()` 这类对根的写操作只有自有的根才合法；`val`、只读 / `mut` 形参上写它们只会得到 E0106 / E0211） */
function ownedRoot(s: Sites, block: W, upto: number, name: string): boolean {
  let hit: VisBind | undefined;
  for (const v of visibleBindings(s, block, upto)) if (v.name === name) hit = v;
  return hit !== undefined && (hit.kind === "var" || (hit.kind === "param" && hit.mode === "own"));
}

const hIdent = (name: string, span: unknown): W => ({ kind: "IdentExpr", name, span });
const hCall = (target: W, method: string, span: unknown): W => ({ kind: "CallExpr", callee: { kind: "FieldExpr", target, name: method, span }, args: [], span });
const hVal = (name: string, typeAnn: W | null, value: W, span: unknown): W => ({ kind: "ValStmt", pattern: { kind: "PatternBinding", mode: null, name, span }, typeAnn, value, span });
const hBorrow = (inner: W, mut: boolean, span: unknown): W => ({ kind: "TypeRef", ctor: "borrow", params: mut ? ["mut"] : [], inner, span });

/** S2.1b-5 之前的算子个数；新算子都排在后面，`--legacy-ops` 只取前面这些 */
const LEGACY_OPS = 16;

/** 把一串语句放进块形态的分支：`if <true|false> { … }` 或 `match true { _ -> { … } }`，作为一条表达式语句返回 */
function wrapBranch(rng: () => number, body: readonly Stmt[], span: unknown, useMatch: boolean): Stmt {
  // `return` 只包进 then 会让函数出口缺 return（E0336，一眼拒绝，没有新形态）；`if` 形态另给 else 臂放一份拷贝，两臂都返回
  const elseBlock: W | null = !useMatch && body.length === 1 && body[0]!.kind === "ReturnStmt" ? { kind: "Block", stmts: [structuredClone(body[0]!)], tail: null, span } : null;
  const block: W = { kind: "Block", stmts: [...body], tail: null, span };
  const expr: W = useMatch
    ? { kind: "MatchExpr", scrutinee: { kind: "LiteralExpr", litKind: "bool", value: "true", span }, arms: [{ kind: "MatchArm", pattern: { kind: "PatternWildcard", span }, guard: null, body: block, span }], span }
    : { kind: "IfExpr", cond: { kind: "LiteralExpr", litKind: "bool", value: rng() < 0.7 ? "true" : "false", span }, then: block, elseBranch: elseBlock, span };
  return { kind: "ExprStmt", expr, span } as unknown as Stmt;
}

/** 前 `upto` 条语句里带类型标注的绑定（名字、标注）；未标注的 `val` 在 E0311 下无法原样复述其类型，新绑定要带标注才不至于永远被拒 */
function typedBindings(stmts: readonly Stmt[], upto: number): { name: string; typeAnn: unknown }[] {
  const out: { name: string; typeAnn: unknown }[] = [];
  for (let i = 0; i < upto; i++) {
    const st = stmts[i];
    if (st?.kind === "ValStmt" && st.pattern.kind === "PatternBinding" && st.typeAnn !== null) out.push({ name: st.pattern.name, typeAnn: st.typeAnn });
    if (st?.kind === "VarStmt" && st.typeAnn !== null) out.push({ name: st.name, typeAnn: st.typeAnn });
  }
  return out;
}

/**
 * 句柄算子各自要测的规则码（T-20261117 D151）：逐算子拒绝码分布里算“规则码占比”的口径。变异体被拒绝时，诊断码里有这些码之一，说明算子落到了它要测的规则上；
 * 占比低说明目标挑错了（落在 E0348 / E0221 / E0106 这类“目标不对”的码上）
 */
const HANDLE_RULE_CODES: Readonly<Record<string, readonly string[]>> = {
  "取 guard（get）": ["E0201", "E0202", "E0203", "E0227", "E0335"],
  "取 guard（get_mut）": ["E0201", "E0202", "E0203", "E0227", "E0335"],
  "drop 主柄": ["E0201", "E0202", "E0211"],
  "移交主柄": ["E0201", "E0202", "E0211"],
  ".weak()": ["E0201", "E0202", "E0203"],
  "可空主柄 take": ["E0201", "E0202", "E0211"],
  "插入围栏": ["E0202", "E0227", "E0326"],
  "围栏内取 guard": ["E0202", "E0227", "E0326"],
  "围栏内冲突操作": ["E0202", "E0227"],
  "围栏内 drop 根": ["E0202", "E0227"],
  "位置调用前缀": ["E0106", "E0201", "E0202", "E0227", "E0335"],
};

/** 在克隆上施加一次变异，返回描述；没有可变异位置时返回 null */
function mutate(ast: ModuleFile, rng: () => number, legacy = false): string | null {
  const s = collect(ast);
  const pickFieldStmt = (): { st: Stmt[]; i: number; field: W } | null => {
    const b = pick(rng, s.blocks);
    if (b === undefined) return null;
    const st = b.stmts as Stmt[];
    const cands = st.flatMap((x, i) => fieldsIn(x).map((field) => ({ st, i, field })));
    return pick(rng, cands) ?? null;
  };
  const ops: (() => string | null)[] = [
    // ---- S1.6：字段路径移动与类型健全性 ----
    () => {
      const hit = pickFieldStmt();
      if (hit === null) return null;
      const span = hit.field.span;
      const mk = (n: string): Stmt =>
        ({
          kind: "ValStmt",
          pattern: { kind: "PatternBinding", mode: null, name: n, span }, // mode 缺省会被打印成 `val undefined __mv0`，重新解析失败，算子曾 100% 跳过（S2.1b-5 发现）
          typeAnn: null,
          value: { kind: "OwnExpr", inner: structuredClone(hit.field), span },
          span,
        }) as unknown as Stmt;
      if (afterTerminator(hit.st, hit.i + 1)) return null;
      hit.st.splice(hit.i + 1, 0, mk("__mv0"), mk("__mv1"));
      return "字段路径 own 两次";
    },
    () => {
      const hit = pickFieldStmt();
      if (hit === null) return null;
      const span = hit.field.span;
      // 插入的 return 自己是终止语句：只在块尾插（否则其后的原有语句成了不可达代码）
      if (hit.i + 1 !== hit.st.length || afterTerminator(hit.st, hit.i + 1)) return null;
      hit.st.splice(hit.i + 1, 0, { kind: "ReturnStmt", value: structuredClone(hit.field), span } as unknown as Stmt);
      return "返回字段";
    },
    () => {
      const v = pick(rng, s.values);
      if (v === undefined) return null;
      const e = v.holder[v.key] as Expr;
      v.holder[v.key] = badLiteral(rng, e.span);
      return "值位替换为异类字面量";
    },
    () => {
      const a = pick(rng, s.args);
      if (a === undefined) return null;
      const e = a.value as Expr;
      a.value = badLiteral(rng, e.span);
      a.mode = null;
      return "实参替换为异类字面量";
    },
    () => {
      const c = pick(rng, s.calls);
      if (c === undefined) return null;
      const args = c.args as W[];
      if (args.length === 0) return null;
      args.pop();
      return "删除实参";
    },
    () => {
      const c = pick(rng, s.calls);
      if (c === undefined) return null;
      const args = c.args as W[];
      const last = args[args.length - 1];
      if (last === undefined) return null;
      args.push(structuredClone(last));
      return "增加实参";
    },
    // ---- 既有算子 ----
    () => {
      const a = pick(rng, s.args);
      if (a === undefined) return null;
      const next = pick(rng, MODES.filter((m) => m !== a.mode)) ?? null;
      a.mode = next;
      return `实参模态 → ${next ?? "只读"}`;
    },
    () => {
      const v = pick(rng, s.values);
      if (v === undefined) return null;
      const e = v.holder[v.key] as Expr;
      if (e.kind === "OwnExpr") {
        v.holder[v.key] = e.inner;
        return "去掉 own";
      }
      if (e.kind !== "IdentExpr" && e.kind !== "FieldExpr") return null;
      v.holder[v.key] = { kind: "OwnExpr", inner: e, span: e.span };
      return "加上 own";
    },
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 2));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      const i = Math.floor(rng() * (st.length - 1));
      const [x, y] = [st[i], st[i + 1]];
      if (x === undefined || y === undefined) return null;
      // 交换不得让本块排在第一条终止语句之后的不可达语句数变大（R5b；与 deadStmtCount 共用 deadStmtsIn）
      const swapped = st.slice();
      swapped[i] = y;
      swapped[i + 1] = x;
      if (deadStmtsIn(swapped) > deadStmtsIn(st)) return null;
      st[i] = y;
      st[i + 1] = x;
      return "交换相邻语句";
    },
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      const i = Math.floor(rng() * st.length);
      const x = st[i];
      if (x === undefined || (x.kind !== "ExprStmt" && x.kind !== "AssignStmt")) return null;
      if (afterTerminator(st, i + 1)) return null;
      st.splice(i + 1, 0, structuredClone(x));
      return "复制语句";
    },
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      const at = 1 + Math.floor(rng() * st.length);
      const name = pick(rng, bindingNames(st, Math.min(at, st.length)));
      if (name === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (span === undefined) return null;
      if (afterTerminator(st, at)) return null;
      st.splice(at, 0, { kind: "DropStmt", target: { kind: "IdentExpr", name, span }, span });
      return `插入 drop ${name}`;
    },
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      const at = 1 + Math.floor(rng() * st.length);
      const name = pick(rng, bindingNames(st, Math.min(at, st.length)));
      if (name === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (span === undefined) return null;
      if (afterTerminator(st, at)) return null;
      st.splice(at, 0, { kind: "ExprStmt", expr: { kind: "IdentExpr", name, span }, span });
      return `插入使用 ${name}`;
    },
    () => {
      const p = pick(rng, s.params);
      if (p === undefined) return null;
      const next = pick(rng, MODES.filter((m) => m !== p.mode)) ?? null;
      p.mode = next;
      return `形参模态 → ${next ?? "只读"}`;
    },
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 2));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      st.splice(Math.floor(rng() * st.length), 1);
      return "删除语句";
    },
    // M4：围栏前后插入/修改赋值——uncheck 前的绑定改写应使支配事实失效（健全性探针）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).some((st) => st.kind === "UncheckStmt")));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      const ui = st.findIndex((x) => x.kind === "UncheckStmt");
      const name = pick(rng, bindingNames(st, ui));
      if (name === undefined) return null;
      const span = st[ui]!.span;
      if (afterTerminator(st, ui)) return null;
      st.splice(ui, 0, {
        kind: "AssignStmt",
        target: { kind: "LValue", base: name, path: [], span },
        op: "=",
        value: { kind: "LiteralExpr", litKind: "int", value: String(Math.floor(rng() * 8) - 2), span },
        span,
      });
      return `围栏前改写 ${name}`;
    },
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).some((st) => st.kind === "UncheckStmt")));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      const ui = st.findIndex((x) => x.kind === "UncheckStmt");
      const u = st[ui];
      if (u === undefined || u.kind !== "UncheckStmt") return null;
      const name = pick(rng, [...u.names]);
      if (name === undefined) return null;
      const span = u.span;
      if (afterTerminator(st, ui + 1)) return null;
      st.splice(ui + 1, 0, {
        kind: "AssignStmt",
        target: { kind: "LValue", base: name, path: [], span },
        op: "=",
        value: { kind: "LiteralExpr", litKind: "int", value: "0", span },
        span,
      });
      return `围栏后覆写 ${name}`;
    },
    // ---- S2.1b-5：结构算子（计划 §S2.1b-5 第 1 项）。四个算子必须排在 ops 末尾：`--legacy-ops` 按个数截断 ----
    // 1. 把语句包进块形态的分支（`if` 的 then 块、`match` 的臂块）；`val` / `var` 不包（绑定出了块，后续使用只会得到 E0347，没有新形态）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).some((st) => st.kind !== "ValStmt" && st.kind !== "VarStmt")));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      const i = pick(rng, st.map((x, k) => k).filter((k) => st[k]!.kind !== "ValStmt" && st[k]!.kind !== "VarStmt"));
      if (i === undefined) return null;
      const x = st[i]!;
      const useMatch = rng() < 0.3;
      st[i] = wrapBranch(rng, [x], x.span, useMatch);
      return useMatch ? "语句包进 match 臂" : "语句包进 if 分支";
    },
    // 2. 分支内引入新绑定：分支里 `val` 一个值（取自已有绑定，可带 own），分支内使用；三种形态：只在分支内用、分支外再用新绑定（出了作用域）、分支外再用源绑定（分支内可能已被移走）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as Stmt[];
      const at = 1 + Math.floor(rng() * st.length);
      const srcB = pick(rng, typedBindings(st, Math.min(at, st.length)));
      if (srcB === undefined) return null;
      const src = srcB.name;
      const span = (st[at - 1] ?? st[0])?.span;
      if (span === undefined) return null;
      const nb = `__bv${Math.floor(rng() * 1_000_000)}`;
      const ident = (name: string): W => ({ kind: "IdentExpr", name, span });
      const init: W = rng() < 0.5 ? { kind: "OwnExpr", inner: ident(src), span } : ident(src);
      const inner: W[] = [
        { kind: "ValStmt", pattern: { kind: "PatternBinding", mode: null, name: nb, span }, typeAnn: structuredClone(srcB.typeAnn), value: init, span },
        { kind: "ExprStmt", expr: ident(nb), span },
      ];
      const br = wrapBranch(rng, inner as unknown as Stmt[], span, rng() < 0.3);
      const form = Math.floor(rng() * 3);
      const after: W[] = form === 1 ? [{ kind: "ExprStmt", expr: ident(nb), span }] : form === 2 ? [{ kind: "ExprStmt", expr: ident(src), span }] : [];
      if (afterTerminator(st, at)) return null;
      st.splice(at, 0, br, ...(after as unknown as Stmt[]));
      return ["分支内新绑定（只在分支内用）", "分支内新绑定（分支外再用新绑定）", "分支内新绑定（分支外再用源绑定）"][form]!;
    },
    // 3. 块体只有一条 `return e` 的闭包改写成箭头形式 `fn[…](…) => e`（next/00 §6 单行闭包简写；P-22 §2 表第 4 行的脱糖路径）
    () => {
      const c = pick(rng, s.closures.filter((x) => {
        const body = x.body as W;
        const stmts = body.kind === "Block" ? (body.stmts as W[]) : [];
        return body.kind === "Block" && stmts.length === 1 && stmts[0]!.kind === "ReturnStmt" && stmts[0]!.value !== null && body.tail === null;
      }));
      if (c === undefined) return null;
      c.body = ((c.body as W).stmts as W[])[0]!.value;
      return "块体闭包改箭头";
    },
    // 4. 去掉类型标注：`val x: T = e` → `val x = e`
    () => {
      const v = pick(rng, s.typed);
      if (v === undefined) return null;
      v.typeAnn = null;
      return "去掉类型标注";
    },

    // ---- S2.2-4：句柄操作算子（S2.2 计划 §3 第 2 项）。排在 S2.1b-5 的四个结构算子之后：`--legacy-ops` 只取前 LEGACY_OPS 个 ----
    // 5. 取 guard：对句柄绑定 / 形参插入 `val __hgN: borrow T = h.get()?`（或 `borrow(mut) T` 与 `get_mut()?`）；主柄、弱柄都取
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      const h = pick(rng, handleBindings(s, b, at));
      if (h === undefined || h.nullable) return null;
      const span = (st[Math.max(0, at - 1)] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const mut = rng() < 0.4;
      st.splice(at, 0, hVal(`__hg${Math.floor(rng() * 1_000_000)}`, hBorrow(structuredClone(h.inner), mut, span), { kind: "PropagateExpr", inner: hCall(hIdent(h.name, span), mut ? "get_mut" : "get", span), span }, span));
      return mut ? "取 guard（get_mut）" : "取 guard（get）";
    },
    // 6. drop 主柄：对句柄绑定插入 `drop h`（与既有的“插入 drop”不同：只落在句柄上，且倾向于放在已有 guard 绑定之后——主柄位置锁的探针）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const h = pick(rng, handleBindings(s, b, at).filter((x) => x.main)); // 只挑主柄绑定：drop 弱柄是 TrivialCopy 上的 drop（E0221），测不到主柄位置锁
      if (h === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      st.splice(at, 0, { kind: "DropStmt", target: hIdent(h.name, span), span });
      return "drop 主柄";
    },
    // 7. 移交主柄：`val __hmN: <同型> = own h`，之后可能再用 h（E0211 / 移后读由检查器与 jrt 的差分判）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      const h = pick(rng, handleBindings(s, b, at).filter((x) => x.main));
      if (h === undefined) return null;
      const span = (st[Math.max(0, at - 1)] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const nm = `__hm${Math.floor(rng() * 1_000_000)}`;
      const ins: W[] = [hVal(nm, structuredClone(h.ty), { kind: "OwnExpr", inner: hIdent(h.name, span), span }, span)];
      if (rng() < 0.5) ins.push({ kind: "ExprStmt", expr: hIdent(h.name, span), span });
      st.splice(at, 0, ...ins);
      return "移交主柄";
    },
    // 8. `.weak()`：对主柄插入 `val __hwN: handle T = h.weak()`，有时再从弱柄取 guard `__hw.get()?`
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      const h = pick(rng, handleBindings(s, b, at).filter((x) => x.main && !x.nullable));
      if (h === undefined) return null;
      const span = (st[Math.max(0, at - 1)] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const nm = `__hw${Math.floor(rng() * 1_000_000)}`;
      const weakTy: W = { kind: "TypeRef", ctor: "handle", params: [], inner: structuredClone(h.inner), span };
      const ins: W[] = [hVal(nm, weakTy, hCall(hIdent(h.name, span), "weak", span), span)];
      if (rng() < 0.5) ins.push(hVal(`${nm}g`, hBorrow(structuredClone(h.inner), false, span), { kind: "PropagateExpr", inner: hCall(hIdent(nm, span), "get", span), span }, span));
      st.splice(at, 0, ...ins);
      return ".weak()";
    },
    // 9. 可空主柄 `.take()`：`val __htN: handle(own)? T = h.take()`
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      const h = pick(rng, handleBindings(s, b, at).filter((x) => x.nullable));
      if (h === undefined) return null;
      const span = (st[Math.max(0, at - 1)] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      st.splice(at, 0, hVal(`__ht${Math.floor(rng() * 1_000_000)}`, structuredClone(h.ty), hCall(hIdent(h.name, span), "take", span), span));
      return "可空主柄 take";
    },
    // 10. 插入围栏：把一条非绑定语句包进 `rcheck (v) { … }`，v 取自已有的 `Vec<…>` 标注绑定 / 形参
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).some((y) => y.kind !== "ValStmt" && y.kind !== "VarStmt")));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const i = pick(rng, st.map((_, k) => k).filter((k) => st[k]!.kind !== "ValStmt" && st[k]!.kind !== "VarStmt" && st[k]!.kind !== "ReturnStmt"));
      if (i === undefined) return null;
      const vecs: string[] = [];
      for (const p of s.bodies.find((x) => x.block === b)?.params ?? []) if (((p.type as W | null)?.kind === "TypeName") && ((p.type as W).path as string[]).at(-1) === "Vec") vecs.push(p.name as string);
      for (let k = 0; k < i; k++) {
        const x = st[k]!;
        const ann = x.typeAnn as W | null | undefined;
        const nm = x.kind === "VarStmt" ? (x.name as string) : x.kind === "ValStmt" && (x.pattern as W).kind === "PatternBinding" ? ((x.pattern as W).name as string) : null;
        if (nm !== null && ann?.kind === "TypeName" && (ann.path as string[]).at(-1) === "Vec") vecs.push(nm);
      }
      const v = pick(rng, vecs);
      if (v === undefined) return null;
      const x = st[i]!;
      st[i] = { kind: "RcheckStmt", names: [v], body: { kind: "Block", stmts: [x], tail: null, span: x.span }, span: x.span };
      return "插入围栏";
    },
    // 11. 围栏内取 guard：在已有 `rcheck (v)` 的体首插入 `val __rgN: borrow E = v[0]`（E 取 Vec<E> 的元素类型；取不到就跳过）
    () => {
      const r = pick(rng, s.rchecks);
      if (r === undefined) return null;
      const body = r.body as W;
      const names = r.names as string[];
      const v = pick(rng, names);
      if (v === undefined) return null;
      // 元素类型：向外找 v 的标注
      let elem: W | null = null;
      for (const bd of s.bodies) {
        const p = bd.params.find((q) => q.name === v);
        const ann = (p?.type as W | undefined) ?? ((bd.block.stmts as W[]).find((x) => (x.kind === "VarStmt" && x.name === v) || (x.kind === "ValStmt" && (x.pattern as W).kind === "PatternBinding" && (x.pattern as W).name === v))?.typeAnn as W | undefined);
        if (ann?.kind === "TypeName" && (ann.path as string[]).at(-1) === "Vec") {
          const segs = ann.segArgs as W[][];
          elem = (segs[segs.length - 1]?.[0] as W | undefined) ?? null;
          if (elem !== null) break;
        }
      }
      if (elem === null) return null;
      const span = r.span;
      const st = body.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      st.splice(at, 0, hVal(`__rg${Math.floor(rng() * 1_000_000)}`, hBorrow(structuredClone(elem), false, span), { kind: "IndexExpr", target: hIdent(v, span), index: { kind: "LiteralExpr", litKind: "int", value: "0", span }, span }, span));
      return "围栏内取 guard";
    },
    // 12. 围栏内冲突操作：在 `rcheck (v)` 体内（有时在 guard 绑定之后）插入对 v 的冲突操作 `v.clear()` / `drop v`；v 只挑自有的根（局部 var、own 形参）
    () => {
      const r = pick(rng, s.rchecks);
      if (r === undefined) return null;
      const rl = s.stmtLoc.get(r);
      if (rl === undefined) return null;
      const v = pick(rng, (r.names as string[]).filter((n) => ownedRoot(s, rl.block, rl.idx, n)));
      if (v === undefined) return null;
      const span = r.span;
      const st = (r.body as W).stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const drop = rng() < 0.4;
      st.splice(at, 0, drop ? { kind: "DropStmt", target: hIdent(v, span), span } : { kind: "ExprStmt", expr: hCall(hIdent(v, span), "clear", span), span });
      return drop ? "围栏内 drop 根" : "围栏内冲突操作";
    },
    // 13. 位置调用前缀：`h.f = v` ↔ `h.get_mut()?.f = v`——只挑根绑定是主柄 / 弱柄的字段赋值（别的根上加前缀只会得到 E0348，测不到位置调用的规则）；
    //     已带前缀的赋值则在 get_mut / get 之间翻转（get 是只读位置，写它由 E0106 拦）
    () => {
      const hit = pick(rng, s.places.flatMap((a) => {
        const loc = s.stmtLoc.get(a);
        const path = (a.target as W).path as W[];
        if (loc === undefined || (path[0]?.kind !== "field" && path[0]?.kind !== "PlaceCall")) return [];
        const root = handleBindings(s, loc.block, loc.idx).find((x) => x.name === ((a.target as W).base as string));
        return root !== undefined && !root.nullable ? [a] : [];
      }));
      if (hit === undefined) return null;
      const lv = hit.target as W;
      const path = lv.path as W[];
      if (path[0]?.kind === "PlaceCall") {
        path[0] = { ...path[0], name: path[0].name === "get_mut" ? "get" : "get_mut" };
        return "位置调用前缀";
      }
      path.unshift({ kind: "PlaceCall", name: rng() < 0.75 ? "get_mut" : "get", span: lv.span });
      return "位置调用前缀";
    },
    // 14. borrow 绑定与形参：把带 TypeName 标注的绑定 / 形参改成 `borrow T` 或 `borrow(mut) T`
    () => {
      const cands = [...s.typed.filter((x) => (x.typeAnn as W).kind === "TypeName").map((x) => ({ h: x, key: "typeAnn" })), ...s.params.filter((p) => (p.type as W | null)?.kind === "TypeName").map((p) => ({ h: p, key: "type" }))];
      const c = pick(rng, cands);
      if (c === undefined) return null;
      const ty = c.h[c.key] as W;
      const mut = rng() < 0.4;
      c.h[c.key] = hBorrow(ty, mut, ty.span);
      return mut ? "借用类型（borrow(mut)）" : "借用类型（borrow）";
    },

    // ---- S2.3-3：Arena 算子（10 个，排在 S2.2-4 算子之后，`--legacy-ops` 不受影响；全部遵守 R5b 终止语句守卫）----
    // 15. arena 取读借用（get）：插入 `val __agN: Inner = p.get()?`（30% 用 `var` 覆盖 D261 复制位）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      const a = pick(rng, arenaBindings(s, b, at));
      if (a === undefined) return null;
      const span = (st[Math.max(0, at - 1)] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const nm = `__ag${Math.floor(rng() * 1_000_000)}`;
      const rhs: W = { kind: "PropagateExpr", inner: hCall(hIdent(a.name, span), "get", span), span };
      const useVar = a.shape === "obj" && rng() < 0.3;
      const stmt: W = useVar
        ? { kind: "VarStmt", name: nm, typeAnn: structuredClone(a.inner), value: rhs, span }
        : hVal(nm, structuredClone(a.inner), rhs, span);
      st.splice(at, 0, stmt);
      return "arena 取读借用（get）";
    },
    // 16. arena 取写借用（get_mut）：优先挑 `arena(mut)`，20% 挑只读 `arena` 探 E0324 / E0323
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      const all = arenaBindings(s, b, at);
      const muts = all.filter((x) => x.mut);
      const a = muts.length > 0 && rng() < 0.8 ? pick(rng, muts) : pick(rng, all);
      if (a === undefined) return null;
      const span = (st[Math.max(0, at - 1)] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const nm = `__am${Math.floor(rng() * 1_000_000)}`;
      const rhs: W = { kind: "PropagateExpr", inner: hCall(hIdent(a.name, span), "get_mut", span), span };
      st.splice(at, 0, hVal(nm, structuredClone(a.inner), rhs, span));
      return "arena 取写借用（get_mut）";
    },
    // 17. arena 整值写（set）：`p.set(p.get()?)?`（单对象 arena 胖指针，测 E0324 / ArenaError.Borrowed / ArenaError.Invalid）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      const objs = arenaBindings(s, b, at).filter((x) => x.shape === "obj");
      const muts = objs.filter((x) => x.mut);
      const a = muts.length > 0 && rng() < 0.8 ? pick(rng, muts) : pick(rng, objs);
      if (a === undefined) return null;
      const span = (st[Math.max(0, at - 1)] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const getArg: W = { kind: "PropagateExpr", inner: hCall(hIdent(a.name, span), "get", span), span };
      const setCall: W = {
        kind: "CallExpr",
        callee: { kind: "FieldExpr", target: hIdent(a.name, span), name: "set", span },
        args: [{ kind: "CallArg", mode: null, value: getArg, span }],
        span,
      };
      st.splice(at, 0, { kind: "ExprStmt", expr: { kind: "PropagateExpr", inner: setCall, span }, span });
      return "arena 整值写（set）";
    },
    // 18. arena drop 域：对可见 `BumpArena` 插入 `drop a`（测 E0202 域锁、E0322 与运行期失效）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const ba = pick(rng, bumpArenaBindings(s, b, at));
      if (ba === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      st.splice(at, 0, { kind: "DropStmt", target: hIdent(ba.name, span), span });
      return "arena drop 域";
    },
    // 19. arena 重绑域：对可见 `BumpArena` 插入 `a = BumpArena.new(64)`（测 E0202 重绑锁 / E0106）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const allBa = bumpArenaBindings(s, b, at);
      const vars = allBa.filter((x) => x.kind === "var" || (x.kind === "param" && (x.mode === "mut" || x.mode === "own")));
      const ba = vars.length > 0 ? pick(rng, vars) : pick(rng, allBa);
      if (ba === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const rhs: W = {
        kind: "CallExpr",
        callee: { kind: "FieldExpr", target: hIdent("BumpArena", span), name: "new", span },
        args: [{ kind: "CallArg", mode: null, value: { kind: "LiteralExpr", litKind: "int", value: "64", span }, span }],
        span,
      };
      st.splice(at, 0, { kind: "AssignStmt", target: { kind: "LValue", base: ba.name, path: [], span }, op: "=", value: rhs, span });
      return "arena 重绑域";
    },
    // 20. arena 移交域：`val __adN: BumpArena = own a`（50% 后接使用 `a`，测 E0201 / E0202）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const ba = pick(rng, bumpArenaBindings(s, b, at));
      if (ba === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const nm = `__ad${Math.floor(rng() * 1_000_000)}`;
      const ins: W[] = [hVal(nm, structuredClone(ba.ty!), { kind: "OwnExpr", inner: hIdent(ba.name, span), span }, span)];
      if (rng() < 0.5) ins.push({ kind: "DropStmt", target: hIdent(ba.name, span), span });
      st.splice(at, 0, ...ins);
      return "arena 移交域";
    },
    // 21. arena drop 胖指针：对可见 `arena` 胖指针插入 `drop p`（测 E0221）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const a = pick(rng, arenaBindings(s, b, at));
      if (a === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      st.splice(at, 0, { kind: "DropStmt", target: hIdent(a.name, span), span });
      return "arena drop 胖指针";
    },
    // 22. arena 裸解引用：`val __axN: Inner = *p`（无 `@safe` 测 E0329，有 `@safe` 测直访运行期与 E0328/E0202）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = Math.floor(rng() * (st.length + 1));
      const a = pick(rng, arenaBindings(s, b, at));
      if (a === undefined) return null;
      const span = (st[Math.max(0, at - 1)] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const nm = `__ax${Math.floor(rng() * 1_000_000)}`;
      st.splice(at, 0, hVal(nm, structuredClone(a.inner), { kind: "UnaryExpr", op: "*", operand: hIdent(a.name, span), span }, span));
      return "arena 裸解引用";
    },
    // 23. arena 切换可变性：把 `arena T` / `arena []T` 与 `arena(mut) T` / `arena(mut) []T` 互翻（测 E0324 / W0306）
    () => {
      const cands = [
        ...s.typed.filter((x) => { const a = arenaOf(x.typeAnn); return a !== null && a.shape !== "str"; }).map((x) => x.typeAnn as W),
        ...s.params.filter((p) => { const a = arenaOf(p.type); return a !== null && a.shape !== "str"; }).map((p) => p.type as W),
      ];
      const t = pick(rng, cands);
      if (t === undefined) return null;
      const params = t.params as string[];
      t.params = params.includes("mut") ? params.filter((x) => x !== "mut") : [...params, "mut"];
      return "arena 切换可变性";
    },
    // 24. arena 切换 `@safe` 属性：在含 Arena 绑定/形参的函数上删去或加上 `@safe("fuzz")`（测 E0329 / W0307 / 直访运行期故障）
    () => {
      const arenaFns = s.fns.filter((fn) => {
        const body = fn.body as W | null;
        if (body === null) return false;
        const st = body.stmts as W[];
        return arenaBindings(s, body, st.length).length > 0 || bumpArenaBindings(s, body, st.length).length > 0;
      });
      const fn = pick(rng, arenaFns);
      if (fn === undefined) return null;
      const attrs = ((fn.attrs as W[] | undefined) ?? []).slice();
      const idx = attrs.findIndex((a) => a.name === "safe");
      if (idx >= 0) {
        attrs.splice(idx, 1);
      } else {
        attrs.push({ kind: "Attribute", name: "safe", hasParens: true, args: [{ text: "\"fuzz\"" }], span: fn.span });
      }
      fn.attrs = attrs;
      return "arena 切换 @safe";
    },
    // ---- P-29 第一步：元组算子（分量 .pN 读写/移交、val/match 元组解构、own 解构后重用）----
    // 25. 元组分量读写（.pN）：读取或自写可见元组的分量（或探越界 .pN）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const t = pick(rng, tupleBindings(s, b, at));
      if (t === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const idx = rng() < 0.85 ? Math.floor(rng() * t.elems.length) : t.elems.length;
      const fld = `p${idx}`;
      if (rng() < 0.5) {
        const nm = `__tf${Math.floor(rng() * 1_000_000)}`;
        const ty = idx < t.elems.length ? structuredClone(t.elems[idx]!) : null;
        st.splice(at, 0, hVal(nm, ty, { kind: "FieldExpr", target: hIdent(t.name, span), name: fld, span }, span));
      } else {
        st.splice(at, 0, {
          kind: "AssignStmt",
          target: { kind: "LValue", base: t.name, path: [{ kind: "field", name: fld }], span },
          op: "=",
          value: { kind: "FieldExpr", target: hIdent(t.name, span), name: fld, span },
          span,
        });
      }
      return "元组分量读写（.pN）";
    },
    // 26. 元组分量 own 移交：`val __toN = own t.pK`（测 E0214 / E0211 / E0201）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const t = pick(rng, tupleBindings(s, b, at));
      if (t === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const idx = Math.floor(rng() * t.elems.length);
      const nm = `__to${Math.floor(rng() * 1_000_000)}`;
      st.splice(
        at,
        0,
        hVal(nm, structuredClone(t.elems[idx]!), { kind: "OwnExpr", inner: { kind: "FieldExpr", target: hIdent(t.name, span), name: `p${idx}`, span }, span }, span),
      );
      return "元组分量 own 移交";
    },
    // 27. 元组 val 解构：`val (a, b, ...) = t` 或混合 `own`（测 D165/D276/D167/Q1=B/E0319）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const t = pick(rng, tupleBindings(s, b, at));
      if (t === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const tag = Math.floor(rng() * 1_000_000);
      const elems: W[] = t.elems.map((_, i) => ({
        kind: "PatternBinding",
        mode: i === 0 && rng() < 0.5 ? "own" : null,
        name: `__td${tag}_${i}`,
        span,
      }));
      st.splice(at, 0, {
        kind: "ValStmt",
        pattern: { kind: "PatternTuple", items: elems, span },
        typeAnn: null,
        value: hIdent(t.name, span),
        span,
      });
      return "元组 val 解构";
    },
    // 28. 元组 match 解构：`match t { (own a, b, ...) -> ..., _ -> ... }`（测 Q1=B / E0319 / E0211）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const t = pick(rng, tupleBindings(s, b, at));
      if (t === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const tag = Math.floor(rng() * 1_000_000);
      const elems: W[] = t.elems.map((_, i) => ({
        kind: "PatternBinding",
        mode: i === 0 && rng() < 0.6 ? "own" : null,
        name: `__tm${tag}_${i}`,
        span,
      }));
      const useSecond: W = { kind: "Block", stmts: [hVal(`__tu${tag}`, null, hIdent(`__tm${tag}_1`, span), span)], tail: null, span };
      const matchExpr: W = {
        kind: "MatchExpr",
        scrutinee: hIdent(t.name, span),
        arms: [{ kind: "MatchArm", pattern: { kind: "PatternTuple", items: elems, span }, guard: null, body: useSecond, span }],
        span,
      };
      st.splice(at, 0, { kind: "ExprStmt", expr: matchExpr, span });
      return "元组 match 解构";
    },
    // 29. 元组 own 解构后重用：`val (own __tx0, __tx1, ...) = t` 后紧接读取 `t.p0` 或 `__tx1`（测 D167 与 Q1=B）
    () => {
      const b = pick(rng, s.blocks.filter((x) => (x.stmts as Stmt[]).length >= 1));
      if (b === undefined) return null;
      const st = b.stmts as W[];
      const at = 1 + Math.floor(rng() * st.length);
      const t = pick(rng, tupleBindings(s, b, at));
      if (t === undefined) return null;
      const span = (st[at - 1] ?? st[0])?.span;
      if (afterTerminator(st as unknown as Stmt[], at)) return null;
      const tag = Math.floor(rng() * 1_000_000);
      const elems: W[] = t.elems.map((_, i) => ({
        kind: "PatternBinding",
        mode: i === 0 ? "own" : null,
        name: `__tr${tag}_${i}`,
        span,
      }));
      const reuseHost = rng() < 0.5;
      const useStmt: W = reuseHost
        ? hVal(`__tu${tag}`, null, { kind: "FieldExpr", target: hIdent(t.name, span), name: "p1", span }, span)
        : hVal(`__tu${tag}`, null, hIdent(`__tr${tag}_1`, span), span);
      st.splice(
        at,
        0,
        { kind: "ValStmt", pattern: { kind: "PatternTuple", items: elems, span }, typeAnn: null, value: hIdent(t.name, span), span },
        useStmt,
      );
      return "元组 own 解构后重用";
    },
  ];
  const active = legacy ? ops.slice(0, LEGACY_OPS) : ops;
  for (let tries = 0; tries < 8; tries++) {
    const op = pick(rng, active);
    const d = op?.();
    if (d !== null && d !== undefined) return d;
  }
  return null;
}

// ---- 评估 ------------------------------------------------------------------------

interface Eval {
  readonly verdict: "accepted" | "rejected" | "skip";
  readonly memoryReject: boolean;
  /** 内存规则拒绝码（短码，去重） */
  readonly memCodes: readonly string[];
  /** 首个 GC 审计违例（`GC_AUDIT_*`，编译器/运行时缺陷，不进 `bad` / `rejectedBad`） */
  readonly audit: TestOutcome | null;
  readonly bad: TestOutcome | null;
  /** 首个 illtyped 运行（类型健全性缺陷，2026-10-30 验收 M6 单列） */
  readonly ill: TestOutcome | null;
  /** 检查器给出的全部诊断码（5 位短码，去重）；逐算子拒绝码分布用（T-20261117 D151） */
  readonly allCodes: readonly string[];
  /** 无违例且无 illtyped，但有函数或测试的各组输入都未执行完成（unitOutcome 为 unverified） */
  readonly unverified: boolean;
  /** 未验证的原因：未执行完成的函数各组输入的结果种类（去重）；无任何运行记“无运行” */
  readonly why: readonly string[];
}

/** 参考执行累计步数（计划 §7 指标 3：与 MVP 准出的 48,679 步门禁对照） */
let totalSteps = 0;

/** 无包模式下外部成员值缺 `ty` 的覆盖断言内部错误数（已知缺陷：变异体不带依赖包，std / 依赖包成了“蓝图不可用”的外部成员；S2.1b-4 D56 日志登记）。记为跳过，单独计数 */
let coverageErrors = 0;

function evaluate(u: Unit, gcAuditMode?: GcAuditMode): Eval {
  let cv;
  try {
    cv = checkerVerdict(u);
  } catch (e) {
    if (!(e instanceof TyCoverageError)) throw e;
    coverageErrors += 1;
    return { verdict: "skip", memoryReject: false, memCodes: [], allCodes: [], audit: null, bad: null, ill: null, unverified: false, why: [] };
  }
  const { verdict, codes, asts } = cv;
  if (verdict !== "accepted" && verdict !== "rejected") return { verdict: "skip", memoryReject: false, memCodes: [], allCodes: [], audit: null, bad: null, ill: null, unverified: false, why: [] };
  const memCodes = [...new Set(codes.map((c) => c.slice(0, 5)).filter((c) => MEMORY_CODES.has(c)))];
  const allCodes = [...new Set(codes.map((c) => c.slice(0, 5)))].sort();
  const memoryReject = memCodes.length > 0;
  let ld;
  try {
    ld = load(
      asts.map((ast) => ({ file: ast.span.file, ast })),
      50_000,
      null,
      gcAuditMode !== undefined ? { gcAuditMode } : {},
    );
  } catch {
    return { verdict: "skip", memoryReject, memCodes, allCodes, audit: null, bad: null, ill: null, unverified: false, why: [] };
  }
  const d = collectDecls(asts);
  const outcomes: TestOutcome[] = [];
  let ill: TestOutcome | null = null;
  const done = (bad: TestOutcome | null, audit: TestOutcome | null = null): Eval => {
    totalSteps += ld.rt.stepCount;
    const unverified = audit === null && bad === null && ill === null && unitOutcome(outcomes) === "unverified";
    return { verdict, memoryReject, memCodes, allCodes, audit, bad, ill, unverified, why: unverified ? whyUnverified(outcomes) : [] };
  };
  for (const decl of d.fns.values()) {
    for (let k = 0; k < VARIANTS; k++) {
      const o = drive(ld, decl, d, k);
      outcomes.push(o);
      if (isGcAuditViolation(o)) return done(null, o);
      if (isBad(o)) return done(o);
      if (o.kind === "illtyped" && ill === null) ill = o;
    }
  }
  for (const t of ld.tests) {
    const o = runOne(ld, t.name, t.fn);
    outcomes.push(o);
    if (isGcAuditViolation(o)) return done(null, o);
    if (isBad(o)) return done(o);
    if (o.kind === "illtyped" && ill === null) ill = o;
  }
  return done(null);
}

function whyUnverified(outcomes: readonly TestOutcome[]): string[] {
  if (outcomes.length === 0) return ["无运行"];
  const passed = new Set(outcomes.filter((o) => o.kind === "pass").map((o) => o.name));
  // 台账 D103：依赖外部桩结果的 READ_UNINIT 单列成“外部桩”，不混进 violation
  return [...new Set(outcomes.filter((o) => !passed.has(o.name)).map((o) => (o.viaExtern === true ? "外部桩" : o.kind)))].sort();
}

function withMain(u: Unit, mainName: string, text: string): Unit {
  // 变异体只在内存里：去掉磁盘位置，不按磁盘上的原文装载包（包级诊断会判到原文上）
  const { src: _disk, ...mem } = u;
  return { ...mem, files: u.files.map((f) => (f.name === mainName ? { name: f.name, text } : f)) };
}

/** 健全性缺陷最小化：逐条删语句，仍为“接受 ∧ （违例 | illtyped）”即保留删除 */
function minimize(u: Unit, mainName: string, ast: ModuleFile, gcAuditMode?: GcAuditMode): string {
  let cur = structuredClone(ast);
  let changed = true;
  while (changed) {
    changed = false;
    const blocks = collect(cur).blocks;
    outer: for (let bi = 0; bi < blocks.length; bi++) {
      const n = (blocks[bi]?.stmts as Stmt[] | undefined)?.length ?? 0;
      for (let i = 0; i < n; i++) {
        const trial = structuredClone(cur);
        const tb = collect(trial).blocks[bi];
        if (tb === undefined) continue;
        (tb.stmts as Stmt[]).splice(i, 1);
        const ev = evaluate(withMain(u, mainName, printModule(trial)), gcAuditMode);
        if (ev.verdict === "accepted" && (ev.bad !== null || ev.ill !== null)) {
          cur = trial;
          changed = true;
          break outer;
        }
      }
    }
  }
  return printModule(cur);
}

// ---- 主程序 ----------------------------------------------------------------------

function arg(argv: readonly string[], name: string, dflt: number): number {
  const i = argv.indexOf(name);
  return i >= 0 ? Number(argv[i + 1] ?? dflt) : dflt;
}

function main(argv: readonly string[]): number {
  const auditCli = parseGcAuditCliArg(argv);
  if (!auditCli.ok) {
    console.error(auditCli.error);
    return 1;
  }
  const gcAuditMode = auditCli.mode;
  const n = arg(argv, "--n", 500);
  const seed = arg(argv, "--seed", 1);
  const show = arg(argv, "--show", 5);
  const rng = mulberry32(seed);
  const legacy = argv.includes("--legacy-ops");
  const arenaOnly = argv.includes("--arena-only");
  const dumpPath = argv.find((a) => a.startsWith("--dump="))?.slice("--dump=".length);
  const dump: string[] | null = dumpPath !== undefined ? [] : null;

  // 种子：可解析、非 vnext 的单元中的 .jn 文件
  const seeds: { unit: Unit; main: string; ast: ModuleFile }[] = [];
  for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
    if (arenaOnly && !/\barena\b|\bBumpArena\b|\bArenaError\b/.test(u.files.map((f) => f.text).join("\n"))) continue;
    // 带依赖包的单元（目录里有 `lib/`）不作种子：变异体只带源码文本、不带依赖包，依赖成了“蓝图不可用”的外部成员，
    // 参考执行跑不了它们的函数（`undefined`），判出的“类型健全性缺陷”是假的
    if (u.src !== undefined && statSync(u.src).isDirectory() && existsSync(join(u.src, "lib"))) continue;
    // 带路径依赖包的目录种子：变异体是内存单元、不带依赖包（见上 coverageErrors 注），依赖里的调用成了未初始化的槽，不作种子
    if (u.src !== undefined && statSync(u.src).isDirectory() && existsSync(join(u.src, "Tapestry.toml")) && /\bpath\s*=/.test(readFileSync(join(u.src, "Tapestry.toml"), "utf8"))) continue;
    // 台账 D253 / D270（Q2 拍板；并行分支 T-20261125-d242-d245-decl-rules 原登记 D271，合入时并入 D270）：同包异茎多模块目录种子（含兄弟 `.jn` 如 E0207-P23，或纯 `.jni` 兄弟蓝图如 E0207-P24）不作种子——
    // withMain 剥离磁盘路径后 checkerVerdict 以 pkg = null 运行，异茎兄弟模块退化为未装载外部成员而放行，
    // 但 load(asts) 仍把全部文件交给 jrt 执行，二者不对称会产出假类型健全性缺陷（保留同茎 `.jni`+`.jn` 配对种子）
    if (
      u.src !== undefined &&
      statSync(u.src).isDirectory() &&
      new Set(u.files.map((f) => f.name.replace(/\.(jn|jni)$/, ""))).size > 1
    ) continue;
    const v = checkerVerdict(u);
    if (v.verdict !== "accepted" && v.verdict !== "rejected") continue;
    for (const f of u.files) {
      if (!f.name.endsWith(".jn")) continue;
      const p = parseSource(f.text, f.name);
      const ast = p.inputs[0]?.ast;
      if (ast !== undefined && p.parseErrors.length === 0) seeds.push({ unit: u, main: f.name, ast });
    }
  }

  const stat = {
    mutants: 0, skipped: 0, accepted: 0, acceptedClean: 0, acceptedUnverified: 0,
    rejected: 0, rejectedBad: 0, rejectedIlltyped: 0,
    memRejected: 0, memRejectedClean: 0, memRejectedUnverified: 0, memRejectedIlltyped: 0, nonMemReject: 0,
    /** 变异后不可达语句变多的变异体（R5b：算子不得在终止语句之后插入变异；应恒为 0） */
    deadIntroduced: 0,
  };
  /** files：缺陷单元的全部文件（主文件替换为最小化程序），供 --out 清单 defects.json 原样重放（同茎 .jni 配对种子不能只重放 .jn） */
  const defects: { desc: string; unit: string; detail: string; src: string; main: string; files: readonly { name: string; text: string }[] }[] = [];
  /** 类型健全性缺陷（接受 ∧ illtyped），与内存缺陷同规格对待：最小化并逐例归因（验收 M6） */
  const typeDefects: typeof defects = [];
  /** 编译器/运行时 GC 审计缺陷（任意 GC_AUDIT_*，无论接受或拒绝均独立成桶、强制退出码 1，不进 rejectedBad） */
  const auditDefects: typeof defects = [];
  /** 疑似误拒样本（内存规则拒绝且各组输入均无违例），供人工复核 */
  const samples: { desc: string; unit: string; codes: string; src: string }[] = [];
  const sampleN = arg(argv, "--sample", 0);
  const opCount = new Map<string, number>();
  /** 逐算子：[变异体, 接受, 拒绝, 跳过]（S2.1b-5：算子确实产生了新形态的变异体） */
  const opStat = new Map<string, [number, number, number, number]>();
  const bump = (k: string, idx: 0 | 1 | 2 | 3): void => {
    const e = opStat.get(k) ?? [0, 0, 0, 0];
    e[idx] += 1;
    opStat.set(k, e);
  };
  /** 逐句柄算子：[变异体, 接受, 拒绝, 拒绝里含本算子规则码的]，及拒绝码分布（一个变异体可计入多个码）（T-20261117 D151） */
  const handleStat = new Map<string, { m: number; acc: number; rej: number; rule: number; codes: Map<string, number> }>();
  /** 未验证变异体按原因计数（一个变异体可计入多个原因） */
  const whyCount = new Map<string, number>();
  /** 按拒绝码：[拒绝数, 其中有违例数, 其中未验证数, 其中 illtyped 数]（一个变异体可计入多个码） */
  const byCode = new Map<string, [number, number, number, number]>();
  for (let i = 0; i < n; i++) {
    const sd = seeds[Math.floor(rng() * seeds.length)];
    if (sd === undefined) break;
    const ast = structuredClone(sd.ast);
    const desc = mutate(ast, rng, legacy);
    if (desc === null) {
      stat.skipped += 1;
      continue;
    }
    if (deadStmtCount(ast) > deadStmtCount(sd.ast)) {
      stat.deadIntroduced += 1;
      console.log(`⚠ 变异在终止语句之后插入了语句（${desc}，种子 ${sd.unit.id}）——违反 R5b，算子须避开`);
    }
    const kind = desc.startsWith("插入") ? desc.replace(/ [A-Za-z_][A-Za-z0-9_]*$/, "") : desc;
    opCount.set(kind, (opCount.get(kind) ?? 0) + 1);
    let text: string;
    try {
      text = printModule(ast);
    } catch {
      stat.skipped += 1;
      bump(kind, 3);
      continue;
    }
    const mu = withMain(sd.unit, sd.main, text);
    const ev = evaluate(mu, gcAuditMode);
    // R15 S4 零差异比对（tools/zero_diff.ts）：逐个变异体记下检查结论与参考执行结论
    dump?.push(
      JSON.stringify({
        i,
        unit: sd.unit.id,
        desc,
        verdict: ev.verdict,
        memoryReject: ev.memoryReject,
        memCodes: ev.memCodes,
        bad: ev.bad?.detail ?? null,
        ill: ev.ill?.detail ?? null,
        ...(ev.audit !== null ? { audit: ev.audit.detail } : {}),
        unverified: ev.unverified,
        why: ev.why,
        src: text,
      }),
    );
    if (ev.verdict === "skip") {
      stat.skipped += 1;
      bump(kind, 3);
      continue;
    }
    stat.mutants += 1;
    const rules = HANDLE_RULE_CODES[kind] ?? ARENA_RULE_CODES[kind] ?? TUPLE_RULE_CODES[kind];
    if (rules !== undefined) {
      const hs = handleStat.get(kind) ?? { m: 0, acc: 0, rej: 0, rule: 0, codes: new Map<string, number>() };
      hs.m += 1;
      if (ev.verdict === "accepted") hs.acc += 1;
      else {
        hs.rej += 1;
        if (ev.allCodes.some((c) => rules.includes(c))) hs.rule += 1;
        for (const c of ev.allCodes) hs.codes.set(c, (hs.codes.get(c) ?? 0) + 1);
      }
      handleStat.set(kind, hs);
    }
    bump(kind, 0);
    bump(kind, ev.verdict === "accepted" ? 1 : 2);
    for (const w of ev.why) whyCount.set(w, (whyCount.get(w) ?? 0) + 1);
    const bucket = classifyFuzzEval({
      verdict: ev.verdict,
      memoryReject: ev.memoryReject,
      audit: ev.audit,
      bad: ev.bad,
      ill: ev.ill,
      unverified: ev.unverified,
    });
    if (bucket === "auditDefect") {
      auditDefects.push({ desc, unit: sd.unit.id, detail: ev.audit!.detail, src: text, main: sd.main, files: mu.files });
      continue;
    }
    if (ev.verdict === "accepted") {
      stat.accepted += 1;
      if (bucket === "acceptedUnverified") stat.acceptedUnverified += 1;
      else if (bucket === "acceptedClean") stat.acceptedClean += 1;
      else {
        const minimized = minimize(mu, sd.main, parseSource(text, sd.main).inputs[0]?.ast ?? ast, gcAuditMode);
        const d = { desc, unit: sd.unit.id, detail: (ev.bad ?? ev.ill)!.detail, src: minimized, main: sd.main, files: withMain(mu, sd.main, minimized).files };
        (bucket === "memoryDefect" ? defects : typeDefects).push(d);
      }
    } else {
      stat.rejected += 1;
      if (bucket === "rejectedBad") stat.rejectedBad += 1;
      else if (bucket === "rejectedIlltyped") stat.rejectedIlltyped += 1; // 类型层有据，单列不进内存违例数（验收 m-4-1）
      else if (bucket === "memRejectedUnverified") stat.memRejectedUnverified += 1;
      else if (bucket === "memRejectedClean") {
        stat.memRejectedClean += 1;
        if (samples.length < sampleN && rng() < 0.05) samples.push({ desc, unit: sd.unit.id, codes: ev.memCodes.join(","), src: text });
      } else stat.nonMemReject += 1;
      if (ev.memoryReject) {
        stat.memRejected += 1;
        if (ev.ill !== null) stat.memRejectedIlltyped += 1; // m1：illtyped 内存拒绝也不进误拒率分母
      }
      for (const c of ev.memCodes) {
        const e = byCode.get(c) ?? [0, 0, 0, 0];
        e[0] += 1;
        if (ev.bad !== null) e[1] += 1;
        else if (ev.unverified) e[2] += 1;
        else if (ev.ill !== null) e[3] += 1;
        byCode.set(c, e);
      }
    }
  }

  if (dumpPath !== undefined && dump !== null) writeFileSync(dumpPath, dump.join("\n") + "\n");
  const outIdx = argv.indexOf("--out");
  const outDir = outIdx >= 0 ? (argv[outIdx + 1] ?? null) : null;
  auditDefects.forEach((d, i) => {
    console.log(`❌ 编译器/运行时 GC 审计缺陷 #${i + 1}：种子 ${d.unit}，变异「${d.desc}」：${d.detail}`);
    if (i < show) console.log(`--- 触发源码 ---\n${d.src}\n`);
    if (outDir !== null) {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, `audit_defect_${i + 1}.jn`), `// 种子 ${d.unit}；变异「${d.desc}」\n// ${d.detail}\n${d.src}`);
    }
  });
  defects.forEach((d, i) => {
    console.log(`❌ 内存健全性缺陷 #${i + 1}：种子 ${d.unit}，变异「${d.desc}」：${d.detail}`);
    if (i < show) console.log(`--- 最小化后 ---\n${d.src}\n`);
    if (outDir !== null) {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, `defect_${i + 1}.jn`), `// 种子 ${d.unit}；变异「${d.desc}」\n// ${d.detail}\n${d.src}`);
    }
  });
  typeDefects.forEach((d, i) => {
    console.log(`❌ 类型健全性缺陷 #${i + 1}：种子 ${d.unit}，变异「${d.desc}」：${d.detail}`);
    if (i < show) console.log(`--- 最小化后 ---\n${d.src}\n`);
    if (outDir !== null) {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, `type_defect_${i + 1}.jn`), `// 种子 ${d.unit}；变异「${d.desc}」\n// ${d.detail}\n${d.src}`);
    }
  });
  // 缺陷清单（T-20261127-orch-fuzz-baseline-replay）：给了 --out 就写（零缺陷也写空表），编排器据此在基线与待验两棵树上重放判定
  if (outDir !== null) {
    mkdirSync(outDir, { recursive: true });
    const entry = (kind: "memory" | "type" | "audit", prefix: string) => (d: (typeof defects)[number], i: number) =>
      ({ id: `${prefix}_${i + 1}`, kind, unit: d.unit, desc: d.desc, detail: d.detail, main: d.main, files: d.files });
    const manifest = {
      schema: 1,
      seed,
      defects: [...defects.map(entry("memory", "defect")), ...typeDefects.map(entry("type", "type_defect"))],
      ...(auditDefects.length > 0 ? { auditDefects: auditDefects.map(entry("audit", "audit_defect")) } : {}),
    };
    writeFileSync(join(outDir, "defects.json"), JSON.stringify(manifest, null, 2) + "\n");
  }
  for (const [i, sm] of samples.entries()) {
    console.log(`◇ 疑似误拒样本 #${i + 1}：种子 ${sm.unit}，变异「${sm.desc}」，拒绝码 ${sm.codes}\n${sm.src}\n`);
  }
  const codes = [...byCode.entries()].sort((a, b) => b[1][0] - a[1][0]);
  console.log(`按内存规则拒绝码（拒绝数 / 其中参考执行有违例 / 其中未验证 / 其中 illtyped）：${codes.map(([c, [n, b, u, i]]) => `${c} ${n}/${b}/${u}/${i}`).join("、")}。`);
  console.log(`未验证原因（变异体数，可重叠）：${[...whyCount.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("、") || "无"}。`);
  const ops = [...opCount.entries()].map(([k, v]) => `${k} ${v}`).join("、");
  console.log(`逐算子（变异体 / 接受 / 拒绝 / 跳过）：${[...opStat.entries()].sort((a, b) => b[1][0] - a[1][0]).map(([k, [m, a, r, sk]]) => `${k} ${m}/${a}/${r}/${sk}`).join("、")}。`);
  // T-20261117 D151 + S2.3-3：逐句柄与 Arena 算子的拒绝码分布——前三名、本算子规则码占拒绝的比例、接受数
  console.log("逐句柄 / Arena 算子拒绝码分布（变异体 / 接受 / 拒绝；拒绝码前三名按含该码的变异体数；规则码占比 = 拒绝里含本算子规则码的比例）：");
  for (const [k, hs] of [...handleStat.entries()].sort((a, b) => b[1].m - a[1].m)) {
    const top = [...hs.codes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([c, v]) => `${c} ${v}`).join("、") || "-";
    const pct = hs.rej > 0 ? `${((100 * hs.rule) / hs.rej).toFixed(0)}%` : "-";
    const rlist = HANDLE_RULE_CODES[k] ?? ARENA_RULE_CODES[k] ?? TUPLE_RULE_CODES[k]!;
    console.log(`  ${k}：${hs.m} / 接受 ${hs.acc} / 拒绝 ${hs.rej}；前三 ${top}；规则码 {${rlist.join(",")}} ${hs.rule}/${hs.rej} = ${pct}`);
  }
  // 误拒率分母只含已验证的内存规则拒绝（有违例或各组输入均执行完成且无违例）；
  // illtyped 单列后同样出列（验收 m1）
  const memVerified = stat.memRejected - stat.memRejectedUnverified - stat.memRejectedIlltyped;
  const rate = memVerified > 0 ? ((100 * stat.memRejectedClean) / memVerified).toFixed(1) : "-";
  console.log(`随机种子 ${seed}；语料种子 ${seeds.length}；变异体 ${stat.mutants}（跳过 ${stat.skipped}；算子：${ops}）；参考执行累计 ${totalSteps} 步。`);
  if (coverageErrors > 0) console.log(`其中无包模式覆盖断言内部错误 ${coverageErrors} 个（外部成员值缺 ty，已知缺陷，记为跳过不入判定）。`);
  console.log(`变异后不可达语句变多的变异体 ${stat.deadIntroduced}（R5b，须为 0）。`);
  console.log(
    `差分：接受 ${stat.accepted}（干净 ${stat.acceptedClean}，未验证 ${stat.acceptedUnverified}，健全性缺陷 ${defects.length}（内存）/ ${typeDefects.length}（类型））；` +
      `拒绝 ${stat.rejected}（违例 ${stat.rejectedBad}，illtyped ${stat.rejectedIlltyped}，内存规则拒绝且无违例 ${stat.memRejectedClean}，内存规则拒绝但未验证 ${stat.memRejectedUnverified}，非内存规则 ${stat.nonMemReject}）；` +
      `疑似误拒率 ${rate}%（${stat.memRejectedClean} / ${memVerified}）；审计缺陷 ${auditDefects.length}。`,
  );
  return defects.length > 0 || typeDefects.length > 0 || auditDefects.length > 0 || stat.deadIntroduced > 0 ? 1 : 0;
}

process.exit(main(process.argv.slice(2)));
