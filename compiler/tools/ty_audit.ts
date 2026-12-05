// ============================================================================
// ty_audit —— R15 S5a：带类型 Core 的覆盖与分歧统计（S5 设计 §3.3、§7 S5a 行）
//
// 用法（compiler/ 下）：node tools/ty_audit.ts [--sites N] [--grid <网格 v2 目录>] [--gate]
//   --gate：只判写入冲突（目标 0），一行摘要，冲突非 0 退出 1（regress E36）
//
// 只统计、不抛异常、不改任何判定。在全部输入集上跑检查器（与 zero_diff 同一批输入：规范语料单元、
// 35 号、seed_10、library/、benchmarks/、docs/tests/*.cases 探针、网格 v2），然后：
//   1. 覆盖：被接受的单元里，每个 Core 表达式节点有没有 `ty`（decl_check 的 typeOf 写入）。按节点
//      种类计数；非值的语法位置（静态被调者、类型/模块宿主名、`for` 的 iter fn 调用）单列，不算缺口。
//   2. 外部不透明：缺 `ty` 且根在导入成员 / 模块限定路径上的节点（resolver 分类 external、
//      module-member），列出处。S5a 还没有“外部不透明”类型形态，这里是 S5b 要显式标记的那批节点。
//   3. 三套推导的分歧：S5c-4 删除 gen 的自行推导，S5e 删除 ownership_checker 的自行推导，两者都只读 `ty`，
//      不再比较。
//   4. 写入冲突：同一节点被 typeOf 多次求值、写入的 `ty` 不同（两阶段写入要消除的现象）。
//   5. `inst` 与 sema_notes 的 callInst / ctorInst 一致性（S5a 并行写入，应当全等）。
// ============================================================================

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, corpus35, seed10, specCorpus, type Unit } from "../src/backend/js/corpus.ts";
import { generateJs, JsGen } from "../src/backend/js/gen.ts";
import { NON_CHILD_KEYS, type Expr, type ModuleFile as CoreFile, type TypeExpr } from "../src/core/ast.ts";
import { coreOf } from "../src/core/lower.ts";
import type { CoreType } from "../src/core/types.ts";
import type { ModuleFile } from "../src/frontend/surface_ast.ts";
import { resolveModule, type PathKind } from "../src/resolve/resolver.ts";
import type { BcExpr } from "../src/verify/borrow_cfg/ir.ts";
import { tyWriteAudit } from "../src/verify/decl_check/synth.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..");
const repo = join(compilerDir, "..");

// ---------------------------------------------------------------------------
// 输入集
// ---------------------------------------------------------------------------

function dirUnits(root: string, label: string): Unit[] {
  const out: Unit[] = [];
  const walk = (dir: string): void => {
    const names = readdirSync(dir).sort();
    const files = names.filter((n) => (n.endsWith(".jn") || n.endsWith(".jni")) && statSync(join(dir, n)).isFile());
    if (files.length > 0) {
      out.push({
        id: `${label}/${relative(root, dir).replace(/\\/g, "/") || "."}`,
        corpus: "spec_corpus",
        files: files.map((f) => ({ name: f, text: readFileSync(join(dir, f), "utf8") })),
        knownGap: false,
      });
    }
    for (const n of names) {
      const p = join(dir, n);
      if (n !== "archive" && n !== "node_modules" && statSync(p).isDirectory()) walk(p);
    }
  };
  walk(root);
  return out;
}

function caseUnits(dir: string, label: string): Unit[] {
  const out: Unit[] = [];
  for (const cfName of readdirSync(dir).filter((n) => n.endsWith(".cases")).sort()) {
    const text = readFileSync(join(dir, cfName), "utf8");
    const seen = new Map<string, number>();
    for (const part of text.split(/\n(?=\/\/# )/)) {
      const m = /^\/\/# (\S+)/.exec(part);
      if (m === null) continue;
      const n = (seen.get(m[1]!) ?? 0) + 1;
      seen.set(m[1]!, n);
      out.push({ id: `${label}/${cfName}/${m[1]}#${n}`, corpus: "spec_corpus", files: [{ name: "p.jn", text: part.slice(part.indexOf("\n") + 1) }], knownGap: false });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 类型的比较键（忽略 span 与 NON_CHILD_KEYS）
// ---------------------------------------------------------------------------

function keyOf(x: unknown): string {
  if (x === null || x === undefined) return "∅";
  if (typeof x !== "object") return String(x);
  if (Array.isArray(x)) return `[${x.map(keyOf).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k)).sort().map((k) => `${k}:${keyOf(o[k])}`).join(",")}}`;
}

/** TypeExpr → CoreType 的比较键（照 borrow_cfg/build 的 coreType 形态；不展开别名、不代入 Self） */
function tyCoreKey(t: TypeExpr | null): string {
  if (t === null) return "?";
  switch (t.kind) {
    case "TypeName": {
      const args = (t.segArgs[t.segArgs.length - 1] ?? []).filter((a) => a.kind !== "TypeConstArg");
      return `${t.path[t.path.length - 1] ?? ""}${args.length > 0 ? `<${args.map(tyCoreKey).join(",")}>` : ""}`;
    }
    case "TypeRef":
      if (t.ctor === "heap" && t.inner.kind === "TypeDyn") return `*dyn<${t.inner.target.path.join(".")}>`;
      if (t.ctor === "heap" && t.inner.kind === "TypeFn") return `*${tyCoreKey(t.inner)}`;
      if (t.ctor === "heap") return `*${tyCoreKey(t.inner)}`;
      return "unknown";
    case "TypeNullable": return `${tyCoreKey(t.inner)}?`;
    case "TypeSlice": return `[]${tyCoreKey(t.elem)}`;
    case "TypeArray": return `[N]${tyCoreKey(t.elem)}`;
    case "TypeTuple": return t.items.length === 1 ? tyCoreKey(t.items[0]!) : `(${t.items.map(tyCoreKey).join(",")})`;
    case "TypeFn": return `fn(${t.params.map(tyCoreKey).join(",")})->${t.ret.type === null ? "?" : tyCoreKey(t.ret.type)}`;
    case "TypeResult": return tyCoreKey(t.ok);
    case "TypeDyn": return `${t.mode === "mut" ? "mutdyn" : "dyn"}<${t.target.path.join(".")}>`;
    default: return "unknown";
  }
}

// ---------------------------------------------------------------------------
// 统计
// ---------------------------------------------------------------------------

interface Counts { [k: string]: number }
const bump = (c: Counts, k: string, n = 1): void => { c[k] = (c[k] ?? 0) + n; };

const stats = {
  units: { total: 0, accepted: 0 } as Counts,
  exprAll: {} as Counts,           // 接受单元里全部表达式节点（按种类）
  exprNonValue: {} as Counts,      // 非值语法位置（不要求 ty）
  exprTyped: {} as Counts,         // 值位置且有 ty
  opaqueTy: {} as Counts,          // 有 ty 但含 OPAQUE 哨兵（`<opaque>`，视同未知类型）
  exprMissing: {} as Counts,       // 值位置且缺 ty（覆盖不变式的缺口）
  external: {} as Counts,          // 缺口中根在外部成员 / 模块路径上的（按 resolver 分类）
  extMarked: {} as Counts,         // S5e：decl_check 标了 `ext` 的外部不透明节点（按来源 / 种类，D13）
  writes: { total: 0, conflict: 0, flip: 0 } as Counts,
  flipKind: {} as Counts,          // 时有时无的节点按种类（S2.1b-5：只公开数字，不设门禁）
  declType: {} as Counts,          // ty vs exprDeclType
  inst: {} as Counts,              // inst vs sema_notes
};
const sites = {
  missing: new Map<string, string[]>(),
  opaqueTy: [] as string[],
  external: [] as string[],
  extMarked: [] as string[],
  conflict: [] as string[],
  flip: [] as string[],
  declTypeDiff: [] as string[],
  instDiff: [] as string[],
};
const site = (unit: string, e: { span: { startLine: number; startCol: number } }): string => `${unit}:${e.span.startLine}:${e.span.startCol}`;

// 钩子：每个单元内收集原始 TypeExpr 引用，单元结束后仅对多次写入的节点惰性序列化比较
let curWrites = new Map<Expr, (TypeExpr | null)[]>();
let curDecl = new Map<Expr, TypeExpr | null>();
tyWriteAudit.cb = (e, prev, next) => {
  stats.writes.total! += 1;
  const arr = curWrites.get(e);
  if (arr === undefined) curWrites.set(e, [next]);
  else arr.push(next);
  void prev;
};
// S5c-4：gen 不再自行推导类型（只读 ty），不再比较

function isExprKind(k: unknown): k is string {
  return typeof k === "string" && k.endsWith("Expr");
}

function auditUnit(u: Unit, gateOnly: boolean): void {
  curWrites = new Map();
  curDecl = new Map();
  stats.units.total! += 1;
  let r: { verdict: string; asts: ModuleFile[] };
  try {
    r = checkerVerdict(u);
  } catch {
    bump(stats.units, "checker-throw");
    return;
  }
  // 写入冲突对全部单元都计（不论接受与否）：同一节点多次求值，非空结果互不相同为“冲突”，
  // 有的求值推不出（null）、有的推得出为“时有时无”（附录 R 问题 2 的 8 个节点属于后一类）。
  // 只写过 1 次的节点既不可能有多个非空结果，也不可能同时含 ∅ 与非空结果，直接跳过序列化。
  for (const [e, vals] of curWrites) {
    if (vals.length <= 1) continue;
    const ks = vals.map((t) => (t === null ? "∅" : keyOf(t)));
    const nonNull = new Set(ks.filter((k) => k !== "∅"));
    if (nonNull.size > 1) {
      stats.writes.conflict! += 1;
      sites.conflict.push(`${site(u.id, e)} ${e.kind} ×${ks.length} 冲突：${[...nonNull].join(" ｜ ")}（求值序：${ks.join(" → ")}）`);
    } else if (nonNull.size === 1 && ks.includes("∅")) {
      stats.writes.flip = (stats.writes.flip ?? 0) + 1;
      bump(stats.flipKind, e.kind);
      if (sites.flip.length < 400) sites.flip.push(`${site(u.id, e)} ${e.kind} ×${ks.length} 时有时无`);
    }
  }
  // --gate 模式只判写入冲突，跳过后续不输出的 generateJs / 覆盖率 walk
  if (gateOnly) return;
  if (r.verdict !== "accepted") return;
  stats.units.accepted! += 1;
  try {
    generateJs(r.asts.map((a) => ({ file: a.span.file, ast: a })));
  } catch {
    bump(stats.units, "gen-throw");
  }

  const cores: CoreFile[] = r.asts.map((a) => coreOf(a));
  const bySpan = new Map<object, Expr[]>();
  // 单元内声明的类型名（结构、枚举、错误、trait、别名）：作字段访问的宿主时不是值
  const typeNames = new Set<string>();
  for (const cf of cores) {
    for (const it of cf.items) {
      if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ErrorDecl" || it.kind === "TraitDecl" || it.kind === "TypeAliasDecl") typeNames.add(it.name);
    }
  }
  for (const cf of cores) {
    const res = resolveModule(cf);
    const extFirst = new Map<object, PathKind>();
    for (const [outer, kind] of res.chains) {
      if (kind !== "external" && kind !== "module-member") continue;
      let cur = outer as Expr;
      while (cur.kind === "FieldExpr") { extFirst.set(cur, kind); cur = cur.target; }
    }
    // S5c-3：sema_notes 已删除；for 的 iter fn 源读 ForStmt.iterFn
    const forIterCalls = new Set<object>();
    {
      const seenF = new Set<object>();
      const scan = (v: unknown): void => {
        if (v === null || typeof v !== "object" || seenF.has(v)) return;
        seenF.add(v);
        if (Array.isArray(v)) { for (const x of v) scan(x); return; }
        const o = v as Record<string, unknown>;
        if (o.kind === "ForStmt" && o.iterFn !== undefined) forIterCalls.add(o.iter as object);
        for (const [k, x] of Object.entries(o)) if (!NON_CHILD_KEYS.has(k)) scan(x);
      };
      scan(cf);
    }

    const seen = new Set<object>();
    const walk = (v: unknown, parentKind: string | null, key: string | null, parent: Record<string, unknown> | null): void => {
      if (v === null || typeof v !== "object" || seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v)) { for (const x of v) walk(x, parentKind, key, parent); return; }
      const o = v as Record<string, unknown>;
      if (isExprKind(o.kind) && o.span !== undefined) {
        const e = o as unknown as Expr;
        const k = e.kind;
        bump(stats.exprAll, k);
        const arr = bySpan.get(e.span) ?? [];
        arr.push(e);
        bySpan.set(e.span, arr);
        // 非值语法位置（S5 设计 §3.3“不适用的节点”）
        const isCallee = parentKind === "CallExpr" && key === "callee" && (k === "IdentExpr" || k === "FieldExpr");
        // 类型 / 枚举 / 错误名作宿主（`CacheSlot.new()`、`raise ParseError.MissingPath`）：不是值。解析器的 opaque 分类在
        // 蓝图测试块等处不全，按单元内声明的类型名补（S5e）
        // 与 src/verify/ty_coverage.ts（覆盖断言）同口径：模块路径的前缀段（`std.io`）也是宿主
        const isHost = parentKind === "FieldExpr" && key === "target" && parent !== null &&
          ((k === "IdentExpr" && (res.opaque.has(parent) || typeNames.has((e as Extract<Expr, { kind: "IdentExpr" }>).name))) ||
            (k === "FieldExpr" && res.opaque.has(parent)));
        const isIterCall = forIterCalls.has(e);
        if (isCallee || isHost || isIterCall) {
          bump(stats.exprNonValue, isCallee ? "callee" : isHost ? "type/module host" : "for iter fn call");
        } else if (e.ty !== undefined) {
          if (e.ext !== undefined) {
            bump(stats.extMarked, `${e.ext}/${k}`);
            sites.extMarked.push(`${site(u.id, e)} ${k} [${e.ext}] ty=${tyCoreKey(e.ty)}`);
          }
          // 台账 D37：ty 含 OPAQUE 哨兵视同未知，覆盖率里计为缺
          if (keyOf(e.ty).includes("<opaque>")) {
            bump(stats.opaqueTy, k);
            if (sites.opaqueTy.length < 200) sites.opaqueTy.push(`${site(u.id, e)} ${k} ty=${tyCoreKey(e.ty)}`);
          } else bump(stats.exprTyped, k);
        } else {
          bump(stats.exprMissing, k);
          const list = sites.missing.get(k) ?? [];
          if (list.length < 60) list.push(site(u.id, e));
          sites.missing.set(k, list);
          // 外部不透明：节点本身或其被调者 / 宿主根在 external、module-member 路径上
          const root = k === "CallExpr" ? (e as Extract<Expr, { kind: "CallExpr" }>).callee : e;
          const pk = extFirst.get(root);
          if (pk !== undefined) {
            bump(stats.external, `${pk}/${k}`);
            sites.external.push(`${site(u.id, e)} ${k} [${pk}]`);
          }
        }
      }
      for (const [kk, val] of Object.entries(o)) {
        if (NON_CHILD_KEYS.has(kk)) continue;
        walk(val, typeof o.kind === "string" ? o.kind : parentKind, kk, o);
      }
    };
    walk(cf, null, null, null);
  }

}

// ---------------------------------------------------------------------------
// 主程序
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const arg = (k: string): string | null => { const i = argv.indexOf(k); return i >= 0 ? (argv[i + 1] ?? null) : null; };
const showSites = Number(arg("--sites") ?? "0");
let gridDir = arg("--grid");
let tmpGrid: string | null = null;
if (gridDir === null) {
  tmpGrid = mkdtempSync(join(tmpdir(), "ty_audit_grid_"));
  try {
    execFileSync(process.platform === "win32" ? "python" : "python3", [join(repo, "docs/tests/2026-11-06_conversion_grid_v2.py"), tmpGrid], { stdio: "ignore" });
    gridDir = tmpGrid;
  } catch {
    gridDir = null;
  }
}

const sets: [string, Unit[]][] = [
  ["规范语料", specCorpus()],
  ["35 号", corpus35()],
  ["seed_10", seed10()],
  ["library", dirUnits(join(repo, "library"), "library")],
  ["benchmarks", dirUnits(join(repo, "benchmarks"), "benchmarks").filter((u) => !u.id.startsWith("benchmarks/seed_10"))],
  ["探针", caseUnits(join(repo, "docs/tests"), "probe")],
  ["网格 v2", gridDir !== null && existsSync(gridDir) ? caseUnits(gridDir, "grid") : []],
];

const gateOnly = argv.includes("--gate");
const perSet: string[] = [];
for (const [name, units] of sets) {
  const before = { ...stats.units };
  const missBefore = Object.values(stats.exprMissing).reduce((a, b) => a + b, 0) + Object.values(stats.opaqueTy).reduce((a, b) => a + b, 0);
  const typedBefore = Object.values(stats.exprTyped).reduce((a, b) => a + b, 0);
  for (const u of units) auditUnit(u, gateOnly);
  const miss = Object.values(stats.exprMissing).reduce((a, b) => a + b, 0) + Object.values(stats.opaqueTy).reduce((a, b) => a + b, 0) - missBefore;
  const typed = Object.values(stats.exprTyped).reduce((a, b) => a + b, 0) - typedBefore;
  perSet.push(`| ${name} | ${(stats.units.total ?? 0) - (before.total ?? 0)} | ${(stats.units.accepted ?? 0) - (before.accepted ?? 0)} | ${typed} | ${miss} | ${typed + miss === 0 ? "—" : `${((100 * typed) / (typed + miss)).toFixed(1)}%`} |`);
}
if (tmpGrid !== null) rmSync(tmpGrid, { recursive: true, force: true });

// `--gate`（regress E36，S2.1b-5 第 3 步）：只判“同一节点被 typeOf 多次求值、非空结果互不相同”，目标 0；
// “时而推不出、时而推得出”只公开数字（按种类），不设门禁
if (argv.includes("--gate")) {
  const flips = Object.entries(stats.flipKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("、");
  for (const x of sites.conflict) console.log(`冲突：${x}`);
  console.log(
    `typeOf 写入冲突门禁：${stats.units.total} 个单元，typeOf 求值 ${stats.writes.total} 次；同一节点非空结果互不相同（冲突）${stats.writes.conflict} 个；` +
      `时而推不出、时而推得出 ${stats.writes.flip} 个（只公开不设门禁：${flips || "无"}）。`,
  );
  process.exit(stats.writes.conflict! > 0 ? 1 : 0);
}

const sum = (c: Counts): number => Object.values(c).reduce((a, b) => a + b, 0);
const table = (title: string, c: Counts): void => {
  console.log(`\n**${title}**（合计 ${sum(c)}）\n`);
  console.log("| 项 | 数 |\n| :-- | --: |");
  for (const [k, n] of Object.entries(c).sort((a, b) => b[1] - a[1])) console.log(`| ${k} | ${n} |`);
};

console.log("# ty_audit（S5a，只统计）\n");
console.log("| 输入集 | 单元 | 接受 | 值位置有 ty（不含 OPAQUE） | 值位置缺 ty（含 OPAQUE） | 覆盖率 |\n| :-- | --: | --: | --: | --: | --: |");
for (const l of perSet) console.log(l);
console.log(`\n单元合计 ${stats.units.total}，接受 ${stats.units.accepted}；检查器抛异常 ${stats.units["checker-throw"] ?? 0}，gen 抛异常 ${stats.units["gen-throw"] ?? 0}。`);
table("覆盖不变式缺口：值位置缺 ty（按种类）", stats.exprMissing);
table("值位置有 ty（不含 OPAQUE，按种类）", stats.exprTyped);
table("其中 ty 含 OPAQUE 哨兵（视同未知，覆盖不变式同样不满足）", stats.opaqueTy);
table("非值语法位置（不要求 ty）", stats.exprNonValue);
table("外部不透明候选：缺 ty 且根在导入成员 / 模块路径上", stats.external);
table("外部不透明（decl_check 标了 ext，按来源 / 种类；S5e，台账 D13、D29）", stats.extMarked);
table("时而推不出、时而推得出（按节点种类；全部单元，含被拒绝的）", stats.flipKind);
console.log(`\n**typeOf 求值**：${stats.writes.total} 次；同一节点非空结果互不相同（冲突）${stats.writes.conflict} 个，时而推不出、时而推得出 ${stats.writes.flip} 个（全部单元，含被拒绝的）。`);

if (showSites > 0) {
  const list = (title: string, xs: readonly string[]): void => {
    console.log(`\n**${title}**（列前 ${Math.min(showSites, xs.length)} / ${xs.length}）\n`);
    for (const x of xs.slice(0, showSites)) console.log(`- ${x}`);
  };
  list("外部不透明候选出处", sites.external);
  list("外部不透明（ext）出处", sites.extMarked);
  list("ty 含 OPAQUE", sites.opaqueTy);
  list("写入冲突", sites.conflict);
  list("时有时无", sites.flip);
  for (const [k, xs] of [...sites.missing.entries()].sort()) list(`缺 ty：${k}`, xs);
}
