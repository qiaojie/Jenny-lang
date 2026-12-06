// ============================================================================
// skip_gate_lib —— E34 能力缺口计数门禁纯逻辑模块（零顶层副作用）
//
// 供 `tools/skip_gate.ts` 独立 CLI 与 `tools/corpus_bundle.ts` 共享检查束共用同一真值实现。
// ============================================================================

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { coreOf } from "../src/core/lower.ts";
import type { ModuleFile } from "../src/core/ast.ts";
import { loadPackage, resolveImportInPkg } from "../src/module/package.ts";
import { ModulePaths, type PackageScope } from "../src/resolve/module_paths.ts";
import { scopeForPkg } from "../src/resolve/stamp_package.ts";
import type { Unit, Verdict } from "../src/backend/js/corpus.ts";
import type { skipEvents } from "../src/verify/skip_audit.ts";
type SkipEvent = ReturnType<typeof skipEvents>[number];

const here = dirname(fileURLToPath(import.meta.url));
export const SKIP_GATE_KNOWN_PATH = join(here, "skip_gate.known.json");

export interface SkipHit {
  readonly unit: string;
  readonly rule: string;
  readonly site: string;
}

export const skipHitKey = (h: SkipHit): string => `${h.unit}|${h.rule}|${h.site}`;

function externalOnLoadedModule(u: Unit, asts: readonly { readonly items: readonly unknown[] }[], site: string): boolean {
  const m = /^(.*):(\d+):(\d+)$/.exec(site.split(" ")[0] ?? "");
  if (m === null) return false;
  const base = m[1]!.replace(/.*[\\/]/, "");
  const text = u.files.find((f) => f.name === base || f.name.endsWith(`/${base}`))?.text;
  if (text === undefined) return false;
  const line = text.split(/\r?\n/)[Number(m[2]) - 1] ?? "";
  const chain = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/.exec(line.slice(Number(m[3]) - 1));
  if (chain === null) return false;
  const segs = chain[0].split(".");
  if (segs.length < 2) return false;
  let loaded: ModuleFile[] = [];
  let scope: PackageScope | undefined;
  let pkgId: string | undefined;
  if (u.src !== undefined) {
    const entry = statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src;
    const lp = loadPackage(entry);
    loaded = lp.modules.map((x) => coreOf(x.file));
    scope = scopeForPkg(lp);
    pkgId = lp.entry?.pkgId;
  }
  const merged = { kind: "ModuleFile", items: asts.flatMap((a) => a.items), module: null, ...(pkgId !== undefined ? { pkgId } : {}) } as unknown as ModuleFile;
  const paths = new ModulePaths(merged, [], loaded, scope);
  if (paths.interpretations(segs[0]!).size !== 1) return false;
  return paths.resolve(segs).kind !== "unloaded";
}

function unitHasUnloadedImport(u: Unit, asts: readonly { readonly items: readonly unknown[] }[]): boolean {
  const items = asts.flatMap((a) => a.items) as readonly { readonly kind: string; readonly path?: readonly string[] }[];
  if (items.some((d) => d.kind === "ImportCDecl")) return true;
  const imports = items.filter((d) => d.kind === "ImportDecl" && d.path !== undefined && d.path.length > 0).map((d) => d.path!);
  if (imports.length === 0) return false;
  if (u.src === undefined) return true;
  const entry = statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src;
  const lp = loadPackage(entry);
  return imports.some((p) => resolveImportInPkg(lp, lp.entry?.pkgId ?? "", p).kind === "unloaded");
}

export function loadSkipGateKnown(): string[] {
  if (!existsSync(SKIP_GATE_KNOWN_PATH)) return [];
  return (JSON.parse(readFileSync(SKIP_GATE_KNOWN_PATH, "utf8")) as { known: string[] }).known;
}

export interface SkipGateEvaluation {
  readonly ok: boolean;
  readonly summary: string;
  readonly units: number;
  readonly accepted: number;
  readonly hits: readonly SkipHit[];
  readonly gatedUntagged: readonly SkipHit[];
  readonly gatedByOwner: ReadonlyMap<string, number>;
  readonly fresh: readonly string[];
  readonly fixed: readonly string[];
  readonly knownSize: number;
}

export function createSkipGateAccumulator() {
  const hits: SkipHit[] = [];
  const gatedUntagged: SkipHit[] = [];
  const gatedByOwner = new Map<string, number>();
  let units = 0;
  let accepted = 0;

  return {
    feed(u: Unit, verdict: Verdict, asts: readonly { readonly items: readonly unknown[] }[], events: readonly SkipEvent[]): void {
      units += 1;
      for (const e of events) {
        if (e.category !== "gated") continue;
        const m = /\[(S\d\.\d(?:–S\d\.\d)?)/.exec(e.site);
        if (m === null) gatedUntagged.push({ unit: `${u.corpus}:${u.id}`, rule: e.rule, site: e.site });
        else gatedByOwner.set(m[1]!, (gatedByOwner.get(m[1]!) ?? 0) + 1);
      }
      if (verdict !== "accepted") return;
      accepted += 1;
      let unloadedImport: boolean | undefined;
      for (const e of events) {
        if (e.category === "capability") hits.push({ unit: `${u.corpus}:${u.id}`, rule: e.rule, site: e.site });
        else if (e.category === "external" && externalOnLoadedModule(u, asts, e.site)) hits.push({ unit: `${u.corpus}:${u.id}`, rule: `${e.rule}/external-on-loaded`, site: e.site });
        else if (e.category === "external" && !(unloadedImport ??= unitHasUnloadedImport(u, asts))) hits.push({ unit: `${u.corpus}:${u.id}`, rule: `${e.rule}/external-without-unloaded-import`, site: e.site });
      }
    },
    snapshot(): { units: number; accepted: number; hits: SkipHit[]; gatedUntagged: SkipHit[]; gatedByOwner: Map<string, number> } {
      return { units, accepted, hits, gatedUntagged, gatedByOwner };
    },
    evaluate(): SkipGateEvaluation {
      const byRule = new Map<string, number>();
      for (const h of hits) byRule.set(h.rule, (byRule.get(h.rule) ?? 0) + 1);
      const known = new Set(loadSkipGateKnown());
      const seen = new Set(hits.map(skipHitKey));
      const fresh = [...seen].filter((k) => !known.has(k)).sort();
      const fixed = [...known].filter((k) => !seen.has(k)).sort();
      const rules = [...byRule.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([r, n]) => `${r} ${n}`).join("、");
      const owners = [...gatedByOwner.entries()].sort().map(([o, n]) => `${o} ${n}`).join("、");
      const summary =
        `能力缺口门禁：${units} 个单元，接受 ${accepted}；被接受单元里的 capability 跳过 ${hits.length} 次` +
        `${rules === "" ? "" : `（${rules}）`}；登记 ${known.size} 条，新发现 ${fresh.length}，名单内已修 ${fixed.length}；门禁内跳过按归属切片 ${owners === "" ? "无" : owners}，缺归属 ${gatedUntagged.length}。`;
      const ok = fresh.length + fixed.length + gatedUntagged.length === 0;
      return { ok, summary, units, accepted, hits, gatedUntagged, gatedByOwner, fresh, fixed, knownSize: known.size };
    },
  };
}
