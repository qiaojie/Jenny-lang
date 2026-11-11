// ============================================================================
// skip_gate —— 能力缺口计数门禁（S2.1b-4 第 1 步；计划 b-5 第 3 项提前；台账 D44）
//
// 对规范语料、35 号、seed_10 逐单元跑检查器，统计**被接受的单元**里 `capability` 类
// `skip()` 的次数，按规则名列出。准出要求为 0（“接受 = 证明过”：被接受的程序里
// 检查器不能有“推不出就放行”的点）。
//
// 已装载模块（蓝图可用）上的“外部成员放行”记 `capability`（台账 D48，`decl_check.extCat`），所以“已装载模块上的 external 放行为 0”由本门禁一并守住；
// 未装载（蓝图不可用）的外部成员仍记 `external`，是 surface/02 §7 第 7 条允许的。
// 决策 R4b（台账 D68，S2.1c T2）：被接受单元里**本地类型与已装载模块上的 `external` 放行也为 0**——单元没有任何蓝图不可用的导入时，
// 它出现的每一次 `external` 都按违规计（`unitHasUnloadedImport`，不读 decl_check 的归类）。
//
// 已登记名单 `tools/skip_gate.known.json`：逐条 `单元|规则|位置`。名单内的缺口不算新发现，
// 但名单里已经不再出现的条目要从名单删除（报“名单内已修”，同样使门禁变红），
// 所以名单只会缩短、不会悄悄变长。**S2.1b-4 准出时名单必须为空。**
//
// `--census`（S2.1b-5 第 5 项；总计划 §3.2、§3.4）：公开 `skip()` 四类（reported、gated、external、capability）在全部单元与被接受单元里的次数，不设门禁；
// 阶段末复验报告列这张表，每片验收对照“无上升，门禁内的跳过随切片减少”。
//
// 运行：node tools/skip_gate.ts [--verbose] [--emit-known] [--census]
// 退出码：有新发现或名单内已修为 1；名单非空本身不使退出码变化（由准出条件单独要求），
//        但摘要里会写明“登记 N 条”。
// ============================================================================

import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, corpus35, seed10, specCorpus } from "../src/backend/js/corpus.ts";
import { resetSkips, skipEvents } from "../src/verify/skip_audit.ts";
import { coreOf } from "../src/core/lower.ts";
import { loadPackage, resolveImportInPkg } from "../src/module/package.ts";
import { scopeForPkg } from "../src/resolve/stamp_package.ts";
import { ModulePaths, type PackageScope } from "../src/resolve/module_paths.ts";
import type { ModuleFile } from "../src/core/ast.ts";
import type { Unit } from "../src/backend/js/corpus.ts";

const here = dirname(fileURLToPath(import.meta.url));
const knownPath = join(here, "skip_gate.known.json");

interface Hit {
  readonly unit: string;
  readonly rule: string;
  readonly site: string;
}

const key = (h: Hit): string => `${h.unit}|${h.rule}|${h.site}`;

/**
 * 独立判定（D48）：一条 `external` 放行的站点，路径根是否落在蓝图可用的模块上。
 * 不读 decl_check 的归类，直接用 resolver 的 `ModulePaths` 对单元自己的导入与已装载的包模块再解析一次：
 * 解析结果不是 `unloaded`（模块、成员、缺失都算蓝图可用）就是违规——外部成员只适用于蓝图不可用的模块。
 * 这样即使 decl_check 里的归类被改成恒记 external，也能被这里查出来
 */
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
  // 被检单元的视角：和检查器一样带着入口模块的包身份，导入按它所属包的名字空间解析（防线 FC-6）
  const merged = { kind: "ModuleFile", items: asts.flatMap((a) => a.items), module: null, ...(pkgId !== undefined ? { pkgId } : {}) } as unknown as ModuleFile;
  const paths = new ModulePaths(merged, [], loaded, scope);
  if (paths.interpretations(segs[0]!).size !== 1) return false;
  return paths.resolve(segs).kind !== "unloaded";
}

/**
 * 独立判定（决策 R4b，台账 D68）：单元有没有蓝图不可用的导入——`import c` 的外部库，或模块路径不在已装载模块里的 `import`。
 * 外部成员放行（surface/02 §7 第 7 条）只适用于蓝图不可用的模块；单元一个这样的导入都没有时，它能用到的类型只有本地、内建和
 * 已装载模块上的，这时的 `external` 放行就是本地类型或已装载模块上的放行，按违规计。不读 decl_check 的归类，所以即使 decl_check
 * 把本地类型的成员查找改回恒记 external，这里也能查出来
 */
function unitHasUnloadedImport(u: Unit, asts: readonly { readonly items: readonly unknown[] }[]): boolean {
  const items = asts.flatMap((a) => a.items) as readonly { readonly kind: string; readonly path?: readonly string[] }[];
  if (items.some((d) => d.kind === "ImportCDecl")) return true;
  const imports = items.filter((d) => d.kind === "ImportDecl" && d.path !== undefined && d.path.length > 0).map((d) => d.path!);
  if (imports.length === 0) return false;
  if (u.src === undefined) return true;
  const entry = statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src;
  const lp = loadPackage(entry);
  // 导入的模块蓝图是否可用，按入口模块所属包的名字空间判（与检查器同一个 `resolveImportInPkg`，防线 FC-6）：
  // 只有解析结果是 `unloaded` 的才是蓝图不可用的外部模块；在包里查不到的导入是 E0347，单元会被拒，不算外部
  return imports.some((p) => resolveImportInPkg(lp, lp.entry?.pkgId ?? "", p).kind === "unloaded");
}

/** 逐单元跑，收集被接受单元里的能力缺口 */
export function collectHits(): { units: number; accepted: number; hits: Hit[]; gatedUntagged: Hit[]; gatedByOwner: Map<string, number> } {
  const hits: Hit[] = [];
  const gatedUntagged: Hit[] = [];
  const gatedByOwner = new Map<string, number>();
  let units = 0;
  let accepted = 0;
  for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
    units += 1;
    resetSkips();
    const { verdict, asts } = checkerVerdict(u);
    // 门禁内跳过点必须写明由哪一片放开（`[S2.x …]`，S2.1b-4 第 6 步）；所有单元都查，不只被接受的
    for (const e of skipEvents()) {
      if (e.category !== "gated") continue;
      const m = /\[(S\d\.\d(?:–S\d\.\d)?)/.exec(e.site);
      if (m === null) gatedUntagged.push({ unit: `${u.corpus}:${u.id}`, rule: e.rule, site: e.site });
      else gatedByOwner.set(m[1]!, (gatedByOwner.get(m[1]!) ?? 0) + 1);
    }
    if (verdict !== "accepted") continue;
    accepted += 1;
    let unloadedImport: boolean | undefined;
    for (const e of skipEvents()) {
      if (e.category === "capability") hits.push({ unit: `${u.corpus}:${u.id}`, rule: e.rule, site: e.site });
      // 根在已装载（蓝图可用）模块上的 external 放行为 0（D48）：记成 capability 同等对待，名单里也不许登记
      else if (e.category === "external" && externalOnLoadedModule(u, asts, e.site)) hits.push({ unit: `${u.corpus}:${u.id}`, rule: `${e.rule}/external-on-loaded`, site: e.site });
      // 本地类型与已装载模块上的 external 放行为 0（R4b、D68）：单元没有蓝图不可用的导入，就没有合法的外部成员
      else if (e.category === "external" && !(unloadedImport ??= unitHasUnloadedImport(u, asts))) hits.push({ unit: `${u.corpus}:${u.id}`, rule: `${e.rule}/external-without-unloaded-import`, site: e.site });
    }
  }
  resetSkips();
  return { units, accepted, hits, gatedUntagged, gatedByOwner };
}

function loadKnown(): string[] {
  if (!existsSync(knownPath)) return [];
  return (JSON.parse(readFileSync(knownPath, "utf8")) as { known: string[] }).known;
}

/** 四类 `skip()` 在全部单元与被接受单元里的次数（同一批输入、同一口径） */
export function census(): { units: number; accepted: number; all: Record<string, number>; acc: Record<string, number>; byRuleAccepted: Map<string, number> } {
  const CATS = ["reported", "gated", "external", "capability"];
  const all: Record<string, number> = Object.fromEntries(CATS.map((c) => [c, 0]));
  const acc: Record<string, number> = Object.fromEntries(CATS.map((c) => [c, 0]));
  const byRuleAccepted = new Map<string, number>();
  let units = 0;
  let accepted = 0;
  for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
    units += 1;
    resetSkips();
    const { verdict } = checkerVerdict(u);
    const isAcc = verdict === "accepted";
    if (isAcc) accepted += 1;
    for (const e of skipEvents()) {
      all[e.category] = (all[e.category] ?? 0) + 1;
      if (isAcc) {
        acc[e.category] = (acc[e.category] ?? 0) + 1;
        const k = `${e.category}/${e.rule}`;
        byRuleAccepted.set(k, (byRuleAccepted.get(k) ?? 0) + 1);
      }
    }
  }
  resetSkips();
  return { units, accepted, all, acc, byRuleAccepted };
}

function main(argv: readonly string[]): number {
  const verbose = argv.includes("--verbose");
  if (argv.includes("--census")) {
    const c = census();
    console.log(`skip() 四类计数（规范语料、35 号、seed_10：${c.units} 个单元，接受 ${c.accepted}）`);
    console.log("| 类别 | 全部单元 | 被接受单元 |\n| :-- | --: | --: |");
    for (const k of ["reported", "gated", "external", "capability"]) console.log(`| ${k} | ${c.all[k]} | ${c.acc[k]} |`);
    const rules = [...c.byRuleAccepted.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([r, n]) => `${r} ${n}`).join("、");
    console.log(`被接受单元里按规则：${rules === "" ? "无" : rules}`);
    return 0;
  }
  const { units, accepted, hits, gatedUntagged, gatedByOwner } = collectHits();
  const byRule = new Map<string, number>();
  for (const h of hits) byRule.set(h.rule, (byRule.get(h.rule) ?? 0) + 1);

  if (argv.includes("--emit-known")) {
    const known = [...new Set(hits.map(key))].sort();
    writeFileSync(knownPath, JSON.stringify({ known }, null, 2) + "\n");
    console.log(`名单已写：${known.length} 条`);
    return 0;
  }

  const known = new Set(loadKnown());
  const seen = new Set(hits.map(key));
  const fresh = [...seen].filter((k) => !known.has(k)).sort();
  const fixed = [...known].filter((k) => !seen.has(k)).sort();
  const rules = [...byRule.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([r, n]) => `${r} ${n}`).join("、");
  if (verbose) for (const h of hits) console.log(`  ${key(h)}`);
  if (fresh.length > 0) {
    console.log("❌ 新发现（未登记）：");
    for (const k of fresh) console.log(`  ${k}`);
  }
  if (fixed.length > 0) {
    console.log("⚠ 名单内已修（请从 tools/skip_gate.known.json 删除）：");
    for (const k of fixed) console.log(`  ${k}`);
  }
  if (gatedUntagged.length > 0) {
    console.log("❌ 门禁内跳过点没有写归属切片（站点文本缺 `[S2.x …]`）：");
    for (const h of gatedUntagged.slice(0, 20)) console.log(`  ${key(h)}`);
  }
  const owners = [...gatedByOwner.entries()].sort().map(([o, n]) => `${o} ${n}`).join("、");
  console.log(
    `能力缺口门禁：${units} 个单元，接受 ${accepted}；被接受单元里的 capability 跳过 ${hits.length} 次` +
      `${rules === "" ? "" : `（${rules}）`}；登记 ${known.size} 条，新发现 ${fresh.length}，名单内已修 ${fixed.length}；门禁内跳过按归属切片 ${owners === "" ? "无" : owners}，缺归属 ${gatedUntagged.length}。`,
  );
  return fresh.length + fixed.length + gatedUntagged.length > 0 ? 1 : 0;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
