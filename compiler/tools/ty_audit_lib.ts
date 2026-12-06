// ============================================================================
// ty_audit_lib —— E36 typeOf 写入冲突门禁纯逻辑模块（零顶层副作用）
//
// 供 `tools/ty_audit.ts` 独立 CLI 与 `tools/corpus_bundle.ts` 共享检查束共用同一真值实现。
// ============================================================================

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Unit } from "../src/backend/js/corpus.ts";
import { NON_CHILD_KEYS, type Expr, type TypeExpr } from "../src/core/ast.ts";
import { tyWriteAudit } from "../src/verify/decl_check/synth.ts";

export function dirUnits(root: string, label: string): Unit[] {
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

export function caseUnits(dir: string, label: string): Unit[] {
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

export function tyKeyOf(x: unknown): string {
  if (x === null || x === undefined) return "∅";
  if (typeof x !== "object") return String(x);
  if (Array.isArray(x)) return `[${x.map(tyKeyOf).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k)).sort().map((k) => `${k}:${tyKeyOf(o[k])}`).join(",")}}`;
}

export interface TyGateSummary {
  readonly ok: boolean;
  readonly summary: string;
  readonly unitsTotal: number;
  readonly writesTotal: number;
  readonly conflictCount: number;
  readonly flipCount: number;
  readonly flipKind: Readonly<Record<string, number>>;
  readonly conflictSites: readonly string[];
  readonly flipSites: readonly string[];
}

export function createTyGateAccumulator() {
  let unitsTotal = 0;
  let writesTotal = 0;
  let conflictCount = 0;
  let flipCount = 0;
  const flipKind: Record<string, number> = {};
  const conflictSites: string[] = [];
  const flipSites: string[] = [];
  let curWrites = new Map<Expr, (TypeExpr | null)[]>();
  let curWritesCount = 0;

  const site = (unitId: string, e: { span: { startLine: number; startCol: number } }): string =>
    `${unitId}:${e.span.startLine}:${e.span.startCol}`;

  const hook = (e: Expr, _prev: TypeExpr | undefined, next: TypeExpr | null): void => {
    writesTotal += 1;
    curWritesCount += 1;
    const arr = curWrites.get(e);
    if (arr === undefined) curWrites.set(e, [next]);
    else arr.push(next);
  };

  return {
    beginUnit(): void {
      curWrites = new Map();
      curWritesCount = 0;
      unitsTotal += 1;
      tyWriteAudit.cb = hook;
    },
    /** 撤回当前尚未结束的单元计数（供 D33 探阶段抛错后关闭探针重跑同一单元时去重，避免 N4 重复计单元/写入） */
    discardUnit(): void {
      tyWriteAudit.cb = null;
      unitsTotal -= 1;
      writesTotal -= curWritesCount;
      curWrites = new Map();
      curWritesCount = 0;
    },
    endUnit(unitId: string, checkerThrew = false): void {
      tyWriteAudit.cb = null;
      if (checkerThrew) return;
      for (const [e, vals] of curWrites) {
        if (vals.length <= 1) continue;
        const ks = vals.map((t) => (t === null ? "∅" : tyKeyOf(t)));
        const nonNull = new Set(ks.filter((k) => k !== "∅"));
        if (nonNull.size > 1) {
          conflictCount += 1;
          conflictSites.push(`${site(unitId, e)} ${e.kind} ×${ks.length} 冲突：${[...nonNull].join(" ｜ ")}（求值序：${ks.join(" → ")}）`);
        } else if (nonNull.size === 1 && ks.includes("∅")) {
          flipCount += 1;
          flipKind[e.kind] = (flipKind[e.kind] ?? 0) + 1;
          if (flipSites.length < 400) flipSites.push(`${site(unitId, e)} ${e.kind} ×${ks.length} 时有时无`);
        }
      }
    },
    finish(): TyGateSummary {
      const flips = Object.entries(flipKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("、");
      const summary =
        `typeOf 写入冲突门禁：${unitsTotal} 个单元，typeOf 求值 ${writesTotal} 次；同一节点非空结果互不相同（冲突）${conflictCount} 个；` +
        `时而推不出、时而推得出 ${flipCount} 个（只公开不设门禁：${flips || "无"}）。`;
      return {
        ok: conflictCount === 0,
        summary,
        unitsTotal,
        writesTotal,
        conflictCount,
        flipCount,
        flipKind,
        conflictSites,
        flipSites,
      };
    },
  };
}
