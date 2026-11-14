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
//
// 做法：
//   · 文件清单取“当前”树里全部 .jn / .jni，排除 docs/design/archive/、node_modules/、.git/；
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
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
}

function usage(): never {
  console.error("用法：node tools/impact_scan.ts <基准树根> <当前树根> [--allow-vnext] [--filter <子串>]... [--report-only] [--json <文件>] [--reverse]");
  process.exit(2);
}

function parseArgs(argv: readonly string[]): Args {
  const pos: string[] = [];
  const filters: string[] = [];
  let allowVnext = false, reportOnly = false, reverse = false;
  let json: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--allow-vnext") allowVnext = true;
    else if (a === "--report-only") reportOnly = true;
    else if (a === "--reverse") reverse = true;
    else if (a === "--filter") { const v = argv[++i]; if (v === undefined) usage(); filters.push(v); }
    else if (a === "--json") { const v = argv[++i]; if (v === undefined) usage(); json = v; }
    else if (a.startsWith("--")) { console.error(`未知选项 ${a}`); usage(); }
    else pos.push(a);
  }
  if (pos.length !== 2) usage();
  return { base: resolve(pos[0]!), cur: resolve(pos[1]!), allowVnext, filters, reportOnly, json, reverse };
}

const SKIP_DIRS = new Set(["node_modules", ".git"]);

/** 树里全部 .jn / .jni 的相对路径（正斜杠、已排序）；排除 docs/design/archive/、node_modules/、.git/ */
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

function runTree(root: string, listFile: string, outFile: string, a: Args): Promise<TreeResult> {
  return new Promise((ok, fail) => {
    const argv = [...process.execArgv, toolPath, "--child", root, listFile, outFile, a.allowVnext ? "1" : "0", a.reverse ? "1" : "0"];
    const p = spawn(process.execPath, argv, { stdio: ["ignore", "inherit", "inherit"] });
    p.on("error", fail);
    p.on("exit", (code, sig) => {
      if (code !== 0) { fail(new Error(`子进程（${root}）异常退出：code=${code} signal=${sig}`)); return; }
      try { ok(JSON.parse(readFileSync(outFile, "utf8")) as TreeResult); } catch (e) { fail(e as Error); }
    });
  });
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
  try {
    const listFile = join(tmp, "list.json");
    writeFileSync(listFile, JSON.stringify(comparable));
    [baseRes, curRes] = await Promise.all([
      runTree(a.base, listFile, join(tmp, "base.json"), a),
      runTree(a.cur, listFile, join(tmp, "cur.json"), a),
    ]);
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
    `\n耗时：总 ${((Date.now() - t0) / 1000).toFixed(1)} 秒（两个子进程并发；基准检查 ${(baseRes.ms / 1000).toFixed(1)} 秒，当前检查 ${(curRes.ms / 1000).toFixed(1)} 秒）`,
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
