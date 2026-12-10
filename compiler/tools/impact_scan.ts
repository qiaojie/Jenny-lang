// ============================================================================
// impact_scan —— 影响面对比：两棵编译器树上全部 .jn / .jni 的诊断前后对比（T-20261114-impact-scan-tool）
//
// 用法（仓库任意位置，两棵树通常是两个 `git archive` 导出副本）：
//   node tools/impact_scan.ts <基准树根> <当前树根> [--allow-vnext] [--filter <子串>]... [--report-only] [--json <文件>]
//     <树根>         含 compiler/ 的仓库根目录（树里的 compiler/src/check_file.ts 就是那棵树自己的编译器）
//     --allow-vnext  检查时放开 vNext 特性门禁（与 `jenny check --allow-vnext` 一致）
//     --filter       只比相对树根的路径含该子串的文件；可重复，任一命中即比
//     --report-only  退出码始终为 0（不因“新增拒绝 / 新增接受”判 1）
//     --json         把完整结果（每个可比文件的类别与两边诊断，含“相同”的）写到该文件
//     --reverse      文件清单倒序检查（校验“与顺序无关”用，结果应与正序完全一致）
//     --base-cache <目录> --base-key <键>
//     --cur-cache  <目录> --cur-key  <键>
//                    基准树 / 当前树逐文件结果缓存（T-20261130-regress-speedup / T-20261206-orch-verify-and-cache）：
//                    <键> 由调用方给，必须唯一确定对应树中全部非中性文件内容（如提交号或 impactTreeKey）；
//                    缓存文件名再并入本脚本自身内容哈希与 --allow-vnext，脚本或口径一变自动失效。命中的文件不再检查，只补查缺的；
//                    每棵树每个文件的结果只由该树内容决定（每个文件前复位编译器状态，与顺序无关，见 --reverse），所以可安全复用。
//                    目录里按 LRU 保留最近 24 份缓存（命中时刷新 mtime）。每组 cache/key 须同时给；--reverse 时不读写缓存。
//     --jobs <正整数> 子进程并发上限（默认按运行时 CPU 与空闲内存自动检测）；单侧全命中时把全部并发配额给另一侧按轮转分片检查。
//
// 做法：
//   · 文件清单取“当前”树里全部 .jn / .jni，排除 docs/design/archive/、perf_probes/、node_modules/、.git/；
//     每个文件都当作 `jenny check` 的入口文件来检查（包形态的语料也是如此：包与依赖闭包由入口文件经 loadPackage 装载）。
//   · 只在两棵树里都有且内容相同（sha256）的文件上比较；只在一边有、内容不同的文件另列，不参与比较。
//   · 每棵树各起**一个**子进程（两个并发），子进程动态加载那棵树自己的 `compiler/src/check_file.ts`，循环调
//     `checkFile`（每个文件前调该树的 `resetCompilerState`，树里没有这个模块就跳过）。绝不在同一进程里加载两棵树。
//     子进程把“文件 → 诊断列表（文件、行、列、码）+ 错误数”写成 JSON，主进程只比较两份 JSON。
//   · 诊断的文件路径一律归一化成相对树根；比较口径是“文件:行:列 码”的多重集（顺序、文案不参与）。
//     围栏诊断记为码 `[围栏]`；检查抛异常记为码 `<内部异常：…>`（计 1 个错误）。
//
// 四类（对每个可比文件）：
//   相同           两边诊断多重集一样
//   新增拒绝       基准零错误、当前有错误
//   新增接受       基准有错误、当前零错误
//   其他诊断变化   诊断不同但不属于上两类（含警告增减、错误码或位置变化）
//
// 退出码：有“新增拒绝”或“新增接受”→ 1；否则 0；`--report-only` 始终 0。工具自身出错（子进程失败、参数错误）→ 2。
// 不并入 regress（它需要两棵树，不是单树门禁）；不改 jenny check / frontendRun 的行为。
// ============================================================================

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { detectAutoConcurrency } from "./runtime_concurrency.ts";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// ---------------------------------------------------------------------------
// 共用类型
// ---------------------------------------------------------------------------

interface Diag {
  readonly file: string;
  readonly line: number;
  readonly col: number;
  readonly code: string;
  /** 文案（只用于报告展示，已把树根替换成 `<root>`；不参与比较） */
  readonly msg: string;
}

interface FileResult {
  readonly errors: number;
  readonly warnings: number;
  readonly diags: readonly Diag[];
}

interface TreeResult {
  readonly root: string;
  readonly ms: number;
  readonly files: Readonly<Record<string, FileResult>>;
}

const toolPath = fileURLToPath(import.meta.url);

/** 诊断的比较键：文件:行:列 码 */
function keyOf(d: Diag): string {
  return `${d.file}:${d.line}:${d.col} ${d.code}`;
}

// ---------------------------------------------------------------------------
// 子进程：在进程内加载一棵树自己的编译器，检查清单里的每个文件
// ---------------------------------------------------------------------------

interface ChildArgs {
  readonly root: string;
  readonly list: string;
  readonly out: string;
  readonly allowVnext: boolean;
  readonly reverse: boolean;
}

async function childMain(a: ChildArgs): Promise<number> {
  const root = resolve(a.root);
  const roots = new Set([root, realpathSync(root)]);
  const cf = (await import(pathToFileURL(join(root, "compiler/src/check_file.ts")).href)) as typeof import("../src/check_file.ts");
  const resetPath = join(root, "compiler/src/state_reset.ts");
  const reset = existsSync(resetPath)
    ? ((await import(pathToFileURL(resetPath).href)) as typeof import("../src/state_reset.ts")).resetCompilerState
    : null;

  const rel = (f: string): string => {
    const abs = resolve(f);
    for (const r of roots) {
      const x = relative(r, abs);
      if (!x.startsWith("..") && !x.startsWith(sep)) return x.split(sep).join("/");
    }
    return abs;
  };
  const scrub = (s: string): string => {
    let out = s;
    for (const r of roots) out = out.split(r).join("<root>");
    return out;
  };

  const list = (JSON.parse(readFileSync(a.list, "utf8")) as string[]).slice();
  if (a.reverse) list.reverse();
  const files: Record<string, FileResult> = {};
  const t0 = Date.now();
  for (const f of list) {
    reset?.();
    const abs = join(root, f);
    try {
      const r = cf.checkFile(abs, a.allowVnext);
      const diags: Diag[] = [];
      for (const d of r.current.fenceDiags) diags.push({ file: rel(d.file), line: d.line, col: 0, code: "[围栏]", msg: scrub(d.message) });
      for (const s of r.current.segs) {
        for (const d of s.diagnostics) {
          const sp = cf.toFileSpan(d.span, s.segment);
          diags.push({ file: rel(sp.file), line: sp.startLine, col: sp.startCol, code: d.code ?? "<无码>", msg: scrub(d.message) });
        }
      }
      for (const p of r.paired) {
        const sp = p.diag.span;
        diags.push({ file: rel(sp.file), line: sp.startLine, col: sp.startCol, code: p.diag.code ?? "<无码>", msg: scrub(p.diag.message) });
      }
      files[f] = { errors: r.errors, warnings: r.warnings, diags };
    } catch (e) {
      const first = scrub(((e as Error).message ?? `${e}`).split("\n")[0] ?? "");
      files[f] = { errors: 1, warnings: 0, diags: [{ file: f, line: 0, col: 0, code: `<内部异常：${first}>`, msg: first }] };
    }
  }
  const res: TreeResult = { root, ms: Date.now() - t0, files };
  writeFileSync(a.out, JSON.stringify(res));
  return 0;
}

// ---------------------------------------------------------------------------
// 主进程
// ---------------------------------------------------------------------------

interface Args {
  readonly base: string;
  readonly cur: string;
  readonly allowVnext: boolean;
  readonly filters: readonly string[];
  readonly reportOnly: boolean;
  readonly json: string | null;
  readonly reverse: boolean;
  readonly baseCache: string | null;
  readonly baseKey: string | null;
  readonly curCache: string | null;
  readonly curKey: string | null;
  readonly jobs: number;
}

function usage(): never {
  console.error("用法：node tools/impact_scan.ts <基准树根> <当前树根> [--allow-vnext] [--filter <子串>]... [--report-only] [--json <文件>] [--reverse] [--base-cache <目录> --base-key <键>] [--cur-cache <目录> --cur-key <键>] [--jobs <正整数>]");
  process.exit(2);
}

function parseArgs(argv: readonly string[]): Args {
  const pos: string[] = [];
  const filters: string[] = [];
  let allowVnext = false, reportOnly = false, reverse = false;
  let json: string | null = null;
  let baseCache: string | null = null, baseKey: string | null = null;
  let curCache: string | null = null, curKey: string | null = null;
  let jobs = detectAutoConcurrency({ perWorkerMB: 512, maxCap: 16 }).jobs;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--allow-vnext") allowVnext = true;
    else if (a === "--report-only") reportOnly = true;
    else if (a === "--reverse") reverse = true;
    else if (a === "--filter") { const v = argv[++i]; if (v === undefined) usage(); filters.push(v); }
    else if (a === "--json") { const v = argv[++i]; if (v === undefined) usage(); json = v; }
    else if (a === "--base-cache") { const v = argv[++i]; if (v === undefined) usage(); baseCache = v; }
    else if (a === "--base-key") { const v = argv[++i]; if (v === undefined || !/^[A-Za-z0-9._-]+$/.test(v)) usage(); baseKey = v; }
    else if (a === "--cur-cache") { const v = argv[++i]; if (v === undefined) usage(); curCache = v; }
    else if (a === "--cur-key") { const v = argv[++i]; if (v === undefined || !/^[A-Za-z0-9._-]+$/.test(v)) usage(); curKey = v; }
    else if (a === "--jobs") {
      const v = argv[++i];
      const n = v === undefined ? NaN : Number(v);
      if (!Number.isInteger(n) || n < 1) { console.error("--jobs 须为正整数"); usage(); }
      jobs = n;
    }
    else if (a.startsWith("--")) { console.error(`未知选项 ${a}`); usage(); }
    else pos.push(a);
  }
  if (pos.length !== 2) usage();
  if ((baseCache === null) !== (baseKey === null)) { console.error("--base-cache 与 --base-key 须同时给"); usage(); }
  if ((curCache === null) !== (curKey === null)) { console.error("--cur-cache 与 --cur-key 须同时给"); usage(); }
  return {
    base: resolve(pos[0]!), cur: resolve(pos[1]!), allowVnext, filters, reportOnly, json, reverse,
    baseCache: baseCache === null ? null : resolve(baseCache), baseKey,
    curCache: curCache === null ? null : resolve(curCache), curKey,
    jobs,
  };
}

const SKIP_DIRS = new Set(["node_modules", ".git", "perf_probes"]);

/** 树里全部 .jn / .jni 的相对路径（正斜杠、已排序）；排除 docs/design/archive/、perf_probes/、node_modules/、.git/ */
function listSources(root: string): string[] {
  const out: string[] = [];
  const archive = join(root, "docs", "design", "archive");
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(name) || p === archive) continue;
        walk(p);
      } else if (name.endsWith(".jn") || name.endsWith(".jni")) {
        out.push(relative(root, p).split(sep).join("/"));
      }
    }
  };
  walk(root);
  return out;
}

function sha(root: string, rel: string): string {
  return createHash("sha256").update(readFileSync(join(root, rel))).digest("hex");
}

function runTree(root: string, listFile: string, outFile: string, allowVnext: boolean, reverse: boolean): Promise<TreeResult> {
  return new Promise((ok, fail) => {
    const argv = [...process.execArgv, toolPath, "--child", root, listFile, outFile, allowVnext ? "1" : "0", reverse ? "1" : "0"];
    const p = spawn(process.execPath, argv, { stdio: ["ignore", "inherit", "inherit"] });
    p.on("error", fail);
    p.on("exit", (code, sig) => {
      if (code !== 0) { fail(new Error(`子进程（${root}）异常退出：code=${code} signal=${sig}`)); return; }
      try { ok(JSON.parse(readFileSync(outFile, "utf8")) as TreeResult); } catch (e) { fail(e as Error); }
    });
  });
}

/**
 * 分片并发检查一棵树的待检文件列表：
 * - 文件数 < 32 或 workers <= 1 时只起 1 个子进程，避免小规模过滤时的进程启动开销；
 * - 否则按轮转（i % w）均匀分片起 w 个子进程并发检查，合并结果（每个文件独立 resetCompilerState，结果与分片无关）。
 */
async function runTreeSharded(
  root: string,
  missing: readonly string[],
  tmpDir: string,
  tag: string,
  workers: number,
  a: Args,
): Promise<TreeResult> {
  if (missing.length === 0) return { root, ms: 0, files: {} };
  const ordered = a.reverse ? [...missing].reverse() : [...missing];
  const w = ordered.length < 32 ? 1 : Math.max(1, Math.min(workers, ordered.length));
  if (w === 1) {
    const lf = join(tmpDir, `${tag}_list.json`);
    const of = join(tmpDir, `${tag}_out.json`);
    writeFileSync(lf, JSON.stringify(ordered));
    return runTree(root, lf, of, a.allowVnext, false);
  }
  const shards: string[][] = Array.from({ length: w }, () => []);
  for (let i = 0; i < ordered.length; i += 1) shards[i % w]!.push(ordered[i]!);
  const t0 = Date.now();
  const parts = await Promise.all(shards.map((shard, idx) => {
    const lf = join(tmpDir, `${tag}_list_${idx}.json`);
    const of = join(tmpDir, `${tag}_out_${idx}.json`);
    writeFileSync(lf, JSON.stringify(shard));
    return runTree(root, lf, of, a.allowVnext, false);
  }));
  const merged: Record<string, FileResult> = {};
  for (const part of parts) Object.assign(merged, part.files);
  return { root, ms: Date.now() - t0, files: merged };
}

// ---------------------------------------------------------------------------
// 树结果缓存（基准树与当前树共用同一套逻辑，LRU 保留 24 份）
// ---------------------------------------------------------------------------

const TREE_CACHE_KEEP = 24;

/** 缓存文件：<目录>/<键>.<本脚本内容哈希前 12 位>.<m|v>.json（脚本或 --allow-vnext 口径一变即换文件） */
function treeCachePath(dir: string, key: string, allowVnext: boolean): string {
  const self = createHash("sha256").update(readFileSync(toolPath)).digest("hex").slice(0, 12);
  return join(dir, key + "." + self + "." + (allowVnext ? "v" : "m") + ".json");
}

/** 读缓存；文件缺失、损坏或形状不对一律当作空缓存（失败关闭：只会多算，不会用错结果）；命中非空时刷新 mtime 供 LRU 淘汰 */
function loadTreeCache(file: string): Record<string, FileResult> {
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as unknown;
    const files = (j as { files?: unknown }).files;
    if (typeof files !== "object" || files === null) return {};
    const out: Record<string, FileResult> = {};
    let count = 0;
    for (const [k, v] of Object.entries(files as Record<string, unknown>)) {
      const r = v as Partial<FileResult> | null;
      if (r !== null && typeof r.errors === "number" && typeof r.warnings === "number" && Array.isArray(r.diags)) {
        out[k] = r as FileResult;
        count += 1;
      }
    }
    if (count > 0) {
      try { const now = new Date(); utimesSync(file, now, now); } catch { /* 只读目录忽略 */ }
    }
    return out;
  } catch { return {}; }
}

/** 写缓存（先写临时文件再改名，并发写不会留下半个文件），并按 LRU 只保留最近 TREE_CACHE_KEEP 份 */
function saveTreeCache(file: string, files: Readonly<Record<string, FileResult>>): void {
  try {
    const dir = resolve(file, "..");
    mkdirSync(dir, { recursive: true });
    const tmpFile = file + "." + process.pid + ".tmp";
    writeFileSync(tmpFile, JSON.stringify({ files }));
    renameSync(tmpFile, file);
    const all = readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => ({ n, t: statSync(join(dir, n)).mtimeMs })).sort((x, y) => y.t - x.t);
    for (const { n } of all.slice(TREE_CACHE_KEEP)) rmSync(join(dir, n), { force: true });
  } catch (e) {
    console.error("impact_scan：写缓存失败（不影响本次结果）：" + String((e as Error).message));
  }
}

type Cat = "same" | "newReject" | "newAccept" | "otherChange";

interface Compared {
  readonly file: string;
  readonly cat: Cat;
  readonly base: FileResult;
  readonly cur: FileResult;
}

function classify(base: FileResult, cur: FileResult): Cat {
  const bk = base.diags.map(keyOf).sort();
  const ck = cur.diags.map(keyOf).sort();
  if (bk.length === ck.length && bk.every((k, i) => k === ck[i]) && (base.errors === 0) === (cur.errors === 0)) return "same";
  if (base.errors === 0 && cur.errors > 0) return "newReject";
  if (base.errors > 0 && cur.errors === 0) return "newAccept";
  return "otherChange";
}

/** 多重集差：a 里有而 b 里没有的诊断 */
function minus(a: readonly Diag[], b: readonly Diag[]): Diag[] {
  const left = new Map<string, number>();
  for (const d of b) left.set(keyOf(d), (left.get(keyOf(d)) ?? 0) + 1);
  const out: Diag[] = [];
  for (const d of a) {
    const k = keyOf(d);
    const n = left.get(k) ?? 0;
    if (n > 0) left.set(k, n - 1);
    else out.push(d);
  }
  return out;
}

async function main(argv: readonly string[]): Promise<number> {
  const a = parseArgs(argv);
  for (const [name, p] of [["基准", a.base], ["当前", a.cur]] as const) {
    if (!existsSync(join(p, "compiler/src/check_file.ts"))) { console.error(`${name}树 ${p} 里没有 compiler/src/check_file.ts`); return 2; }
  }
  const t0 = Date.now();
  const pass = (f: string): boolean => a.filters.length === 0 || a.filters.some((s) => f.includes(s));
  const curFiles = listSources(a.cur).filter(pass);
  const baseSet = new Set(listSources(a.base).filter(pass));
  const curSet = new Set(curFiles);

  const comparable: string[] = [];
  const onlyCur: string[] = [];
  const contentDiffers: string[] = [];
  for (const f of curFiles) {
    if (!baseSet.has(f)) onlyCur.push(f);
    else if (sha(a.base, f) !== sha(a.cur, f)) contentDiffers.push(f);
    else comparable.push(f);
  }
  const onlyBase = [...baseSet].filter((f) => !curSet.has(f)).sort();

  const tmp = mkdtempSync(join(tmpdir(), "impact_scan-"));
  let baseRes: TreeResult, curRes: TreeResult;
  // 双树逐文件结果缓存（--base-cache/--base-key 与 --cur-cache/--cur-key）：命中的不再检查，只补查缺的
  const baseCacheFile = a.baseCache !== null && a.baseKey !== null && !a.reverse ? treeCachePath(a.baseCache, a.baseKey, a.allowVnext) : null;
  const curCacheFile = a.curCache !== null && a.curKey !== null && !a.reverse ? treeCachePath(a.curCache, a.curKey, a.allowVnext) : null;
  const sameTreeKey = baseCacheFile !== null && curCacheFile !== null && baseCacheFile === curCacheFile;
  const baseCached = baseCacheFile === null ? {} : loadTreeCache(baseCacheFile);
  const curCached = sameTreeKey ? baseCached : (curCacheFile === null ? {} : loadTreeCache(curCacheFile));
  const baseMissing = comparable.filter((f) => baseCached[f] === undefined);
  const curMissing = sameTreeKey ? [] : comparable.filter((f) => curCached[f] === undefined);
  const baseHit = comparable.length - baseMissing.length;
  const curHit = sameTreeKey ? baseHit : comparable.length - curMissing.length;
  // 并发预算分配：两边都要跑时平分，单侧全命中或双树同键时把全部 jobs 给需要跑的那一侧做轮转分片
  let baseWorkers = 0;
  let curWorkers = 0;
  if (baseMissing.length > 0 && curMissing.length > 0) {
    baseWorkers = Math.max(1, Math.floor(a.jobs / 2));
    curWorkers = Math.max(1, a.jobs - baseWorkers);
  } else if (baseMissing.length > 0) {
    baseWorkers = a.jobs;
  } else if (curMissing.length > 0) {
    curWorkers = a.jobs;
  }
  try {
    const [baseFresh, curFresh] = await Promise.all([
      runTreeSharded(a.base, baseMissing, tmp, "base", baseWorkers, a),
      runTreeSharded(a.cur, curMissing, tmp, "cur", curWorkers, a),
    ]);
    baseRes = { root: baseFresh.root, ms: baseFresh.ms, files: { ...baseCached, ...baseFresh.files } };
    curRes = sameTreeKey
      ? { root: a.cur, ms: 0, files: baseRes.files }
      : { root: curFresh.root, ms: curFresh.ms, files: { ...curCached, ...curFresh.files } };
    if (baseCacheFile !== null && baseMissing.length > 0) saveTreeCache(baseCacheFile, baseRes.files);
    if (!sameTreeKey && curCacheFile !== null && curMissing.length > 0) saveTreeCache(curCacheFile, curRes.files);
  } catch (e) {
    console.error(`impact_scan：${(e as Error).message}`);
    return 2;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const results: Compared[] = comparable.map((f) => {
    const base = baseRes.files[f], cur = curRes.files[f];
    if (base === undefined || cur === undefined) throw new Error(`子进程漏了文件 ${f}`);
    return { file: f, cat: classify(base, cur), base, cur };
  });
  const by = (c: Cat): Compared[] => results.filter((r) => r.cat === c);
  const same = by("same"), newReject = by("newReject"), newAccept = by("newAccept"), other = by("otherChange");

  console.log(`影响面对比：基准 ${a.base}`);
  console.log(`            当前 ${a.cur}${a.allowVnext ? "（--allow-vnext）" : ""}`);
  console.log(
    `文件：当前树 ${curFiles.length} 个；可比（两边都有且内容相同）${comparable.length} 个；` +
    `只在当前有 ${onlyCur.length}；只在基准有 ${onlyBase.length}；内容不同 ${contentDiffers.length}`,
  );
  console.log(`结果：相同 ${same.length}；新增拒绝 ${newReject.length}；新增接受 ${newAccept.length}；其他诊断变化 ${other.length}`);

  const show = (title: string, rs: readonly Compared[]): void => {
    if (rs.length === 0) return;
    console.log(`\n${title}（${rs.length}）：`);
    for (const r of rs) {
      console.log(`  ${r.file}（错误 ${r.base.errors}→${r.cur.errors}，警告 ${r.base.warnings}→${r.cur.warnings}）`);
      for (const d of minus(r.cur.diags, r.base.diags)) console.log(`    + ${keyOf(d)}  ${d.msg.split("\n")[0]}`);
      for (const d of minus(r.base.diags, r.cur.diags)) console.log(`    - ${keyOf(d)}  ${d.msg.split("\n")[0]}`);
    }
  };
  show("新增拒绝", newReject);
  show("新增接受", newAccept);
  show("其他诊断变化", other);
  const list = (title: string, fs: readonly string[]): void => {
    if (fs.length === 0) return;
    console.log(`\n${title}（${fs.length}）：`);
    for (const f of fs) console.log(`  ${f}`);
  };
  list("只在当前有（未比较）", onlyCur);
  list("只在基准有（未比较）", onlyBase);
  list("两边内容不同（未比较）", contentDiffers);

  console.log(
    `\n耗时：总 ${((Date.now() - t0) / 1000).toFixed(1)} 秒（并发 jobs=${a.jobs}；基准检查 ${(baseRes.ms / 1000).toFixed(1)} 秒，当前检查 ${(curRes.ms / 1000).toFixed(1)} 秒` +
      (sameTreeKey ? "，双树同键复用" : "") +
      "）" +
      (baseCacheFile === null ? "" : `；基准缓存命中 ${baseHit} / ${comparable.length}`) +
      (curCacheFile === null ? "" : `；当前缓存命中 ${curHit} / ${comparable.length}`),
  );

  if (a.json !== null) {
    writeFileSync(
      a.json,
      JSON.stringify({ base: a.base, cur: a.cur, comparable: comparable.length, onlyCur, onlyBase, contentDiffers, results }, null, 1),
    );
  }
  const gate = newReject.length > 0 || newAccept.length > 0;
  return gate && !a.reportOnly ? 1 : 0;
}

const argv = process.argv.slice(2);
if (argv[0] === "--child") {
  const [, root, list, out, vnext, rev] = argv;
  if (root === undefined || list === undefined || out === undefined) usage();
  process.exit(await childMain({ root, list, out, allowVnext: vnext === "1", reverse: rev === "1" }));
} else {
  process.exit(await main(argv));
}
