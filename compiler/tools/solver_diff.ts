// ============================================================================
// solver_diff —— 切片 C 离线双树逐节点对拍工具（只读；设计卡 §5.1）
//
// 用法（compiler/ 或仓库根下）：
//   node tools/solver_diff.ts --base <ref|dir> [--cur <ref|dir|WORKTREE>]
//                             [--sets <spec_corpus,k0,library,benchmarks,matrix,grid,fuzz>]
//                             [--fuzz-seed <n>] [--fuzz-n <n>]
//                             [--whitelist <json>] [--show <n>] [--keep]
//
// 做法：
//   1. 基准树（--base，git ref 经 git archive 导出到临时目录并软链 node_modules）与当前树（默认 WORKTREE）
//      各自起独立子进程（串行执行防内存峰值），子进程动态加载该树自己的 compiler/src/ 模块；
//   2. 覆盖全集：
//        spec_corpus  规范语料全部单元（含目录包单元，两树同路径同内容）
//        k0           35 号 K0 公理语料全部单元
//        library      library/ 全部 .jn/.jni（两树同路径同内容）
//        benchmarks   benchmarks/ 全部 .jn/.jni（含 seed_10 20 文件，两树同路径同内容）
//        matrix       SH/ 88 格 + E28 类型矩阵 + E29 规则矩阵（工作树 soundness_matrix.ts --emit-units 统一生成）
//        grid         E32 转换网格 v2（docs/tests/2026-11-06_conversion_grid_v2.py 统一生成）
//        fuzz         可选：传 --fuzz-seed <n> 时自动启用（工作树 fuzz.ts --emit-units 统一生成）
//   3. 逐单元、逐 Core AST 节点比对规范化后的：
//        - Expr: ty / coerce / inst / ext
//        - ForStmt: iterFn / itemTy / secondTy
//        - CatchExpr: binderTy
//        - PatternLiteral: ty
//      以及完整诊断多重集（文件相对路径、行、列、码、条数）。
//   4. 退出码：白名单外差异为 0 → 0；存在任一白名单外差异 → 1；参数或子进程异常 → 2。
// ============================================================================

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ALL_SETS = ["spec_corpus", "k0", "library", "benchmarks", "matrix", "grid", "fuzz"] as const;
type SetName = (typeof ALL_SETS)[number];
const DEFAULT_SETS: readonly SetName[] = ["spec_corpus", "k0", "library", "benchmarks", "matrix", "grid"];

const toolPath = fileURLToPath(import.meta.url);
const toolsDir = dirname(toolPath);
const compilerDir = resolve(toolsDir, "..");
const repoRoot = resolve(compilerDir, "..");

// ---------------------------------------------------------------------------
// 公共数据结构与白名单
// ---------------------------------------------------------------------------

interface DiskTask {
  readonly kind: "disk";
  readonly id: string;
  readonly set: SetName;
  /** 相对树根的入口文件路径（正斜杠） */
  readonly relPath: string;
}

interface MemTask {
  readonly kind: "mem";
  readonly id: string;
  readonly set: SetName;
  readonly files: readonly { readonly name: string; readonly text: string }[];
}

type DiffTask = DiskTask | MemTask;

interface NodeSnap {
  readonly p: string;
  readonly k: string;
  readonly ty?: unknown;
  readonly coerce?: unknown;
  readonly inst?: unknown;
  readonly ext?: unknown;
  readonly iterFn?: unknown;
  readonly itemTy?: unknown;
  readonly secondTy?: unknown;
  readonly binderTy?: unknown;
}

interface UnitSnap {
  readonly id: string;
  readonly set: SetName;
  readonly diags: readonly string[];
  readonly nodes: readonly NodeSnap[];
}

export interface WhitelistEntry {
  readonly match: string;
  readonly kind?: "diag" | "node" | "any";
  readonly reason?: string;
}

export interface WhitelistConfig {
  readonly entries: readonly WhitelistEntry[];
}

export interface UnitDiff {
  readonly id: string;
  readonly set: SetName;
  readonly diagDiff: string | null;
  readonly nodeDiff: string | null;
  readonly whitelisted: boolean;
  readonly whitelistReason?: string;
}

function matchWhitelist(entries: readonly WhitelistEntry[], id: string, hasDiagDiff: boolean, hasNodeDiff: boolean): WhitelistEntry | null {
  for (const e of entries) {
    const matched = e.match.startsWith("re:") ? new RegExp(e.match.slice(3)).test(id) : id.includes(e.match);
    if (!matched) continue;
    const k = e.kind ?? "any";
    if (k === "any") return e;
    if (k === "diag" && hasDiagDiff && !hasNodeDiff) return e;
    if (k === "node" && hasNodeDiff && !hasDiagDiff) return e;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 规范化（剥离 span / lenExpr / grouped / pipe，并把树根路径归一化为 <root>）
// ---------------------------------------------------------------------------

const STRIP_KEYS: ReadonlySet<string> = new Set(["span", "lenExpr", "grouped", "pipe"]);

function canonicalize(val: unknown, scrub: (s: string) => string): unknown {
  if (val === null || val === undefined) return undefined;
  if (typeof val === "string") return scrub(val);
  if (typeof val === "number" || typeof val === "boolean") return val;
  if (Array.isArray(val)) return val.map((x) => canonicalize(x, scrub));
  if (typeof val === "object") {
    const o = val as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) {
      if (STRIP_KEYS.has(k)) continue;
      const v = canonicalize(o[k], scrub);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return String(val);
}

/** 确定性前序遍历 Core AST，采集全部 Expr / ForStmt / CatchExpr / PatternLiteral 注解 */
function collectCoreNodes(
  coreFiles: readonly unknown[],
  nonChildKeys: ReadonlySet<string>,
  scrub: (s: string) => string,
): NodeSnap[] {
  const out: NodeSnap[] = [];
  const seen = new Set<object>();

  const walk = (v: unknown, path: string): void => {
    if (v === null || v === undefined || typeof v !== "object") return;
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) walk(v[i], `${path}[${i}]`);
      return;
    }
    const o = v as Record<string, unknown>;
    const k = typeof o.kind === "string" ? o.kind : "";
    if (k.endsWith("Expr")) {
      const snap: Record<string, unknown> = { p: path, k };
      let hasAny = false;
      if (o.ty !== undefined) { snap.ty = canonicalize(o.ty, scrub); hasAny = true; }
      if (o.coerce !== undefined) { snap.coerce = canonicalize(o.coerce, scrub); hasAny = true; }
      if (o.inst !== undefined) { snap.inst = canonicalize(o.inst, scrub); hasAny = true; }
      if (o.ext !== undefined) { snap.ext = canonicalize(o.ext, scrub); hasAny = true; }
      if (k === "CatchExpr" && o.binderTy !== undefined) { snap.binderTy = canonicalize(o.binderTy, scrub); hasAny = true; }
      if (hasAny) out.push(snap as unknown as NodeSnap);
    } else if (k === "ForStmt") {
      const snap: Record<string, unknown> = { p: path, k };
      let hasAny = false;
      if (o.iterFn !== undefined) { snap.iterFn = canonicalize(o.iterFn, scrub); hasAny = true; }
      if (o.itemTy !== undefined) { snap.itemTy = canonicalize(o.itemTy, scrub); hasAny = true; }
      if (o.secondTy !== undefined) { snap.secondTy = canonicalize(o.secondTy, scrub); hasAny = true; }
      if (hasAny) out.push(snap as unknown as NodeSnap);
    } else if (k === "PatternLiteral") {
      if (o.ty !== undefined) {
        out.push({ p: path, k, ty: canonicalize(o.ty, scrub) });
      }
    }
    for (const key of Object.keys(o).sort()) {
      if (nonChildKeys.has(key) || STRIP_KEYS.has(key)) continue;
      walk(o[key], `${path}.${key}`);
    }
  };

  for (let i = 0; i < coreFiles.length; i++) {
    walk(coreFiles[i], `f${i}`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 独立子进程：加载单棵树自己的编译器，逐单元采集诊断多重集 + Core 节点快照
// ---------------------------------------------------------------------------

async function childMain(treeRoot: string, tasksFile: string, outFile: string): Promise<number> {
  const root = resolve(treeRoot);
  const roots = [...new Set([root, realpathSync(root)])].sort((a, b) => b.length - a.length);
  const rel = (f: string): string => {
    const abs = resolve(f);
    for (const r of roots) {
      const x = relative(r, abs);
      if (!x.startsWith("..") && !x.startsWith(sep)) return x.split(sep).join("/");
    }
    return f.split(sep).join("/");
  };
  const scrub = (s: string): string => {
    let out = s;
    for (const r of roots) out = out.split(r).join("<root>");
    return out;
  };

  const cf = (await import(pathToFileURL(join(root, "compiler/src/check_file.ts")).href)) as typeof import("../src/check_file.ts");
  const coreAst = (await import(pathToFileURL(join(root, "compiler/src/core/ast.ts")).href)) as typeof import("../src/core/ast.ts");
  const lower = (await import(pathToFileURL(join(root, "compiler/src/core/lower.ts")).href)) as typeof import("../src/core/lower.ts");
  const runMod = (await import(pathToFileURL(join(root, "compiler/src/backend/js/run.ts")).href)) as typeof import("../src/backend/js/run.ts");
  const fgMod = (await import(pathToFileURL(join(root, "compiler/src/frontend/feature_gate.ts")).href)) as typeof import("../src/frontend/feature_gate.ts");
  const feMod = (await import(pathToFileURL(join(root, "compiler/src/frontend/fence_extractor.ts")).href)) as typeof import("../src/frontend/fence_extractor.ts");
  const msMod = (await import(pathToFileURL(join(root, "compiler/src/frontend/module_scope.ts")).href)) as typeof import("../src/frontend/module_scope.ts");
  const semaMod = (await import(pathToFileURL(join(root, "compiler/src/sema/check.ts")).href)) as typeof import("../src/sema/check.ts");
  const resetPath = join(root, "compiler/src/state_reset.ts");
  const reset = existsSync(resetPath)
    ? ((await import(pathToFileURL(resetPath).href)) as typeof import("../src/state_reset.ts")).resetCompilerState
    : null;

  const nonChildKeys: ReadonlySet<string> = coreAst.NON_CHILD_KEYS;
  const rawLines = readFileSync(tasksFile, "utf8").split("\n").filter((l) => l.length > 0);
  const fd = openSync(outFile, "w");

  try {
    for (const line of rawLines) {
      const task = JSON.parse(line) as DiffTask;
      reset?.();
      const diags: string[] = [];
      let nodes: NodeSnap[] = [];

      if (task.kind === "disk") {
        const abs = join(root, task.relPath);
        try {
          const r = cf.checkFile(abs, false);
          for (const d of r.current.fenceDiags) {
            diags.push(`${rel(d.file)}:${d.line}:0 [围栏]`);
          }
          const coreFiles: unknown[] = [];
          for (const s of r.current.segs) {
            coreFiles.push(lower.coreOf(s.ast));
            for (const d of s.diagnostics) {
              const sp = cf.toFileSpan(d.span, s.segment);
              diags.push(`${rel(sp.file)}:${sp.startLine}:${sp.startCol} ${d.code ?? "<无码>"}`);
            }
          }
          for (const p of r.paired) {
            const sp = p.diag.span;
            diags.push(`${rel(sp.file)}:${sp.startLine}:${sp.startCol} ${p.diag.code ?? "<无码>"}`);
          }
          nodes = collectCoreNodes(coreFiles, nonChildKeys, scrub);
        } catch (e) {
          const first = scrub(((e as Error).message ?? `${e}`).split("\n")[0] ?? "");
          diags.push(`${task.relPath}:0:0 <内部异常：${first}>`);
        }
      } else {
        // 内存单元（k0 / matrix / grid / fuzz）：同 corpus.checkerVerdict 顺序运行解析、门禁、语义并保留全量诊断位置与 Core 节点
        try {
          let parseFail = false;
          let gated = false;
          const asts: import("../src/frontend/surface_ast.ts").ModuleFile[] = [];
          const parsedFiles = task.files.map((f) => {
            const p = runMod.parseSource(f.text, f.name);
            if (p.parseErrors.length > 0) {
              parseFail = true;
              for (const pe of p.parseErrors) {
                diags.push(`${f.name}:0:0 E0105:${scrub(pe).slice(0, 60)}`);
              }
            }
            const segs = p.inputs.map((inp) => ({ fenceKind: inp.fenceKind ?? "jn", ast: inp.ast }));
            let clean = p.parseErrors.length === 0;
            for (const inp of p.inputs) {
              asts.push(inp.ast);
              const gs = fgMod.featureGate(inp.ast);
              if (gs.length > 0) {
                gated = true;
                clean = false;
                for (const g of gs) {
                  diags.push(`${g.span.file}:${g.span.startLine}:${g.span.startCol} ${g.code}`);
                }
              }
            }
            return { name: f.name, segs, clean };
          });

          if (!parseFail && !gated) {
            const stemOf = (n: string): string => n.replace(/\.(jn|jni)$/, "");
            const bpFiles = new Map<string, { asts: import("../src/frontend/surface_ast.ts").ModuleFile[]; clean: boolean }>();
            for (const f of parsedFiles) {
              if (!f.name.endsWith(".jni")) continue;
              bpFiles.set(stemOf(f.name), {
                asts: f.segs.filter((s) => feMod.isBlueprintFence(s.fenceKind)).map((s) => s.ast),
                clean: f.clean,
              });
            }
            for (const f of parsedFiles) {
              const fileStem = stemOf(f.name).replace(/.*[\\/]/, "");
              const pair = f.name.endsWith(".jn") ? bpFiles.get(stemOf(f.name)) : undefined;
              const paired = pair !== undefined && pair.clean && f.clean ? pair.asts : [];
              for (const s of f.segs) {
                const segBps = f.name.endsWith(".jn") ? paired : msMod.segBlueprints(f.name, f.segs, s.ast, []);
                for (const d of semaMod.checkModule(s.ast, segBps, fileStem, null, false)) {
                  diags.push(`${d.span.file}:${d.span.startLine}:${d.span.startCol} ${d.code}`);
                }
              }
              if (f.name.endsWith(".jn") && paired.length > 0) {
                const implAsts = f.segs.map((s) => s.ast);
                for (const d of semaMod.checkMissingImpls(paired, implAsts)) {
                  diags.push(`${d.span.file}:${d.span.startLine}:${d.span.startCol} ${d.code}`);
                }
                for (const a of implAsts) {
                  for (const d of semaMod.checkMissingEnsures(a, paired)) {
                    diags.push(`${d.span.file}:${d.span.startLine}:${d.span.startCol} ${d.code}`);
                  }
                }
              }
            }
          }
          nodes = collectCoreNodes(asts.map((a) => lower.coreOf(a)), nonChildKeys, scrub);
        } catch (e) {
          const first = scrub(((e as Error).message ?? `${e}`).split("\n")[0] ?? "");
          diags.push(`${task.id}:0:0 <内部异常：${first}>`);
        }
      }

      diags.sort();
      const snap: UnitSnap = { id: task.id, set: task.set, diags, nodes };
      writeSync(fd, JSON.stringify(snap) + "\n");
    }
  } finally {
    closeSync(fd);
  }
  return 0;
}

// ---------------------------------------------------------------------------
// 比对引擎（可单独导出给单测与 M1-4 验红复用）
// ---------------------------------------------------------------------------

export function compareSnaps(base: UnitSnap, cur: UnitSnap, whitelist: readonly WhitelistEntry[]): UnitDiff | null {
  let diagDiff: string | null = null;
  if (base.diags.length !== cur.diags.length || base.diags.some((d, i) => d !== cur.diags[i])) {
    diagDiff = `基准(${base.diags.length})=[${base.diags.join("; ")}] vs 当前(${cur.diags.length})=[${cur.diags.join("; ")}]`;
  }

  let nodeDiff: string | null = null;
  const maxN = Math.max(base.nodes.length, cur.nodes.length);
  for (let i = 0; i < maxN; i++) {
    const bn = base.nodes[i];
    const cn = cur.nodes[i];
    if (bn === undefined || cn === undefined) {
      nodeDiff = `节点数不同：基准 ${base.nodes.length} vs 当前 ${cur.nodes.length}（首个差异索引 #${i}）`;
      break;
    }
    const bs = JSON.stringify(bn);
    const cs = JSON.stringify(cn);
    if (bs !== cs) {
      nodeDiff = `节点 ${bn.p} (${bn.k})：基准=${bs.slice(0, 220)} vs 当前=${cs.slice(0, 220)}`;
      break;
    }
  }

  if (diagDiff === null && nodeDiff === null) return null;
  const wl = matchWhitelist(whitelist, base.id, diagDiff !== null, nodeDiff !== null);
  return {
    id: base.id,
    set: base.set,
    diagDiff,
    nodeDiff,
    whitelisted: wl !== null,
    ...(wl?.reason !== undefined ? { whitelistReason: wl.reason } : {}),
  };
}

// ---------------------------------------------------------------------------
// 输入集构造（主进程）
// ---------------------------------------------------------------------------

function shaOfFile(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

function walkSources(root: string, subDir: string): string[] {
  const start = join(root, subDir);
  if (!existsSync(start)) return [];
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      if (name === "archive" || name === "node_modules" || name === ".git") continue;
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (name.endsWith(".jn") || name.endsWith(".jni")) {
        out.push(relative(root, p).split(sep).join("/"));
      }
    }
  };
  walk(start);
  return out;
}

function collectSpecCorpusDiskTasks(baseRoot: string, curRoot: string): { tasks: DiskTask[]; skipped: number } {
  const curCorpus = join(curRoot, "compiler/tests/spec_corpus");
  const tasks: DiskTask[] = [];
  let skipped = 0;

  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        const main = join(p, "case.jn");
        if (existsSync(main)) {
          const relMain = relative(curRoot, main).split(sep).join("/");
          const baseMain = join(baseRoot, relMain);
          if (existsSync(baseMain) && shaOfFile(main) === shaOfFile(baseMain)) {
            tasks.push({ kind: "disk", id: `spec_corpus/${relative(curCorpus, p).split(sep).join("/")}`, set: "spec_corpus", relPath: relMain });
          } else {
            skipped += 1;
          }
        } else {
          walk(p);
        }
      } else if (name.endsWith(".jn")) {
        const relFile = relative(curRoot, p).split(sep).join("/");
        const baseFile = join(baseRoot, relFile);
        if (existsSync(baseFile) && shaOfFile(p) === shaOfFile(baseFile)) {
          tasks.push({ kind: "disk", id: `spec_corpus/${relative(curCorpus, p).split(sep).join("/")}`, set: "spec_corpus", relPath: relFile });
        } else {
          skipped += 1;
        }
      }
    }
  };
  if (existsSync(curCorpus)) walk(curCorpus);
  return { tasks, skipped };
}

function collectDirDiskTasks(baseRoot: string, curRoot: string, subDir: string, set: SetName): { tasks: DiskTask[]; skipped: number } {
  const files = walkSources(curRoot, subDir);
  const tasks: DiskTask[] = [];
  let skipped = 0;
  for (const relPath of files) {
    const bp = join(baseRoot, relPath);
    const cp = join(curRoot, relPath);
    if (existsSync(bp) && shaOfFile(bp) === shaOfFile(cp)) {
      tasks.push({ kind: "disk", id: `${set}/${relPath}`, set, relPath });
    } else {
      skipped += 1;
    }
  }
  return { tasks, skipped };
}

function collectK0Tasks(): MemTask[] {
  const text = readFileSync(join(repoRoot, "docs/design/specs/tests/35_k0_axiom_examples.md"), "utf8");
  const out: MemTask[] = [];
  for (const m of text.matchAll(/^```jenny k0 (\S+) mode=(\S+) expect=(\S+)(?: [^\n]*)?\n([\s\S]*?)^```/gm)) {
    const id = m[1] ?? "";
    const body = m[4] ?? "";
    out.push({ kind: "mem", id: `k0/${id}`, set: "k0", files: [{ name: `${id}.jn`, text: body }] });
  }
  return out;
}

function collectMatrixTasks(workDir: string): MemTask[] {
  const outFile = join(workDir, "matrix_units.jsonl");
  execFileSync(process.execPath, [join(compilerDir, "tools/soundness_matrix.ts"), `--emit-units=${outFile}`], {
    cwd: compilerDir,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const out: MemTask[] = [];
  for (const line of readFileSync(outFile, "utf8").split("\n")) {
    if (line.length === 0) continue;
    const o = JSON.parse(line) as { id: string; files: { name: string; text: string }[] };
    out.push({ kind: "mem", id: o.id, set: "matrix", files: o.files });
  }
  return out;
}

function collectGridTasks(workDir: string): MemTask[] {
  const gridDir = join(workDir, "grid_v2");
  mkdirSync(gridDir, { recursive: true });
  execFileSync("python3", [join(repoRoot, "docs/tests/2026-11-06_conversion_grid_v2.py"), gridDir], {
    cwd: repoRoot,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const out: MemTask[] = [];
  for (const cfName of readdirSync(gridDir).filter((n) => n.endsWith(".cases")).sort()) {
    const text = readFileSync(join(gridDir, cfName), "utf8");
    const seen = new Map<string, number>();
    for (const part of text.split(/\n(?=\/\/# )/)) {
      const m = /^\/\/# (\S+)/.exec(part);
      if (m === null) continue;
      const n = (seen.get(m[1]!) ?? 0) + 1;
      seen.set(m[1]!, n);
      out.push({
        kind: "mem",
        id: `grid/${cfName}/${m[1]}#${n}`,
        set: "grid",
        files: [{ name: "p.jn", text: part.slice(part.indexOf("\n") + 1) }],
      });
    }
  }
  return out;
}

function collectFuzzTasks(workDir: string, seed: number, n: number): MemTask[] {
  const outFile = join(workDir, `fuzz_${seed}_${n}.jsonl`);
  execFileSync(
    process.execPath,
    [join(compilerDir, "tools/fuzz.ts"), "--seed", String(seed), "--n", String(n), "--show", "0", `--emit-units=${outFile}`],
    { cwd: compilerDir, stdio: ["ignore", "pipe", "pipe"] },
  );
  const out: MemTask[] = [];
  for (const line of readFileSync(outFile, "utf8").split("\n")) {
    if (line.length === 0) continue;
    const o = JSON.parse(line) as { id: string; files: { name: string; text: string }[] };
    out.push({ kind: "mem", id: o.id, set: "fuzz", files: o.files });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 树导出与子进程调度
// ---------------------------------------------------------------------------

function realNodeModules(): string {
  return realpathSync(join(compilerDir, "node_modules"));
}

function prepareTree(spec: string, targetDir: string): string {
  if (spec === "WORKTREE") return repoRoot;
  if (existsSync(spec) && statSync(spec).isDirectory() && existsSync(join(spec, "compiler/src"))) {
    return resolve(spec);
  }
  mkdirSync(targetDir, { recursive: true });
  execFileSync("bash", ["-c", `git archive "${spec}" | tar -x -C "${targetDir}"`], { cwd: repoRoot });
  const nm = join(targetDir, "compiler/node_modules");
  if (!existsSync(nm)) symlinkSync(realNodeModules(), nm);
  return targetDir;
}

function runChild(treeRoot: string, tasksFile: string, outFile: string): Promise<number> {
  return new Promise((ok, fail) => {
    const p = spawn(process.execPath, [...process.execArgv, toolPath, "--child", treeRoot, tasksFile, outFile], {
      stdio: ["ignore", "inherit", "inherit"],
    });
    p.on("error", fail);
    p.on("exit", (c) => ok(c ?? 1));
  });
}

// ---------------------------------------------------------------------------
// 主驱动与 CLI 解析
// ---------------------------------------------------------------------------

interface CliArgs {
  readonly base: string;
  readonly cur: string;
  readonly sets: readonly SetName[];
  readonly fuzzSeed: number | null;
  readonly fuzzN: number;
  readonly whitelistPath: string | null;
  readonly show: number;
  readonly keep: boolean;
}

function usage(): never {
  console.error(
    "用法：node tools/solver_diff.ts --base <ref|dir> [--cur <ref|dir|WORKTREE>] [--sets <集,集>] [--fuzz-seed <n>] [--fuzz-n <n>] [--whitelist <json>] [--show <n>] [--keep]",
  );
  process.exit(2);
}

function parseArgs(argv: readonly string[]): CliArgs {
  let base: string | null = null;
  let cur = "WORKTREE";
  let setsArg: string | null = null;
  let fuzzSeed: number | null = null;
  let fuzzN = 3000;
  let whitelistPath: string | null = null;
  let show = 20;
  let keep = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--base") { base = argv[++i] ?? usage(); }
    else if (a === "--cur") { cur = argv[++i] ?? usage(); }
    else if (a === "--sets") { setsArg = argv[++i] ?? usage(); }
    else if (a === "--fuzz-seed") {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v)) usage();
      fuzzSeed = v;
    } else if (a === "--fuzz-n") {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v) || v <= 0) usage();
      fuzzN = v;
    } else if (a === "--whitelist") { whitelistPath = argv[++i] ?? usage(); }
    else if (a === "--show") {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v) || v < 0) usage();
      show = v;
    } else if (a === "--keep") { keep = true; }
    else { console.error(`未知参数：${a}`); usage(); }
  }
  if (base === null) { console.error("缺少必填参数 --base"); usage(); }

  let sets: SetName[];
  if (setsArg !== null) {
    sets = [];
    for (const s of setsArg.split(",").filter((x) => x.length > 0)) {
      if (!(ALL_SETS as readonly string[]).includes(s)) {
        console.error(`未知对拍集合：${s}（可选：${ALL_SETS.join(", ")}）`);
        usage();
      }
      sets.push(s as SetName);
    }
  } else {
    sets = [...DEFAULT_SETS];
    if (fuzzSeed !== null) sets.push("fuzz");
  }
  if (sets.includes("fuzz") && fuzzSeed === null) {
    console.error("指定 fuzz 集合时必须同时给出 --fuzz-seed <n>");
    usage();
  }
  return { base, cur, sets, fuzzSeed, fuzzN, whitelistPath, show, keep };
}

async function drive(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv);
  const whitelist: WhitelistEntry[] = [];
  if (args.whitelistPath !== null) {
    const raw = JSON.parse(readFileSync(resolve(args.whitelistPath), "utf8")) as WhitelistConfig;
    if (!Array.isArray(raw.entries)) {
      console.error("白名单 JSON 必须包含 entries 数组");
      return 2;
    }
    whitelist.push(...raw.entries);
  }

  const work = mkdtempSync(join(tmpdir(), "solver_diff_"));
  try {
    const baseRoot = prepareTree(args.base, join(work, "base"));
    const curRoot = prepareTree(args.cur, join(work, "cur"));

    const tasks: DiffTask[] = [];
    let skipped = 0;
    const setCounts = new Map<SetName, number>();
    const pushTasks = (s: SetName, ts: readonly DiffTask[]): void => {
      tasks.push(...ts);
      setCounts.set(s, (setCounts.get(s) ?? 0) + ts.length);
    };

    for (const s of args.sets) {
      if (s === "spec_corpus") {
        const r = collectSpecCorpusDiskTasks(baseRoot, curRoot);
        pushTasks(s, r.tasks);
        skipped += r.skipped;
      } else if (s === "k0") {
        pushTasks(s, collectK0Tasks());
      } else if (s === "library") {
        const r = collectDirDiskTasks(baseRoot, curRoot, "library", s);
        pushTasks(s, r.tasks);
        skipped += r.skipped;
      } else if (s === "benchmarks") {
        const r = collectDirDiskTasks(baseRoot, curRoot, "benchmarks", s);
        pushTasks(s, r.tasks);
        skipped += r.skipped;
      } else if (s === "matrix") {
        pushTasks(s, collectMatrixTasks(work));
      } else if (s === "grid") {
        pushTasks(s, collectGridTasks(work));
      } else if (s === "fuzz") {
        pushTasks(s, collectFuzzTasks(work, args.fuzzSeed!, args.fuzzN));
      }
    }

    const tasksFile = join(work, "tasks.jsonl");
    const tfd = openSync(tasksFile, "w");
    for (const t of tasks) writeSync(tfd, JSON.stringify(t) + "\n");
    closeSync(tfd);

    const baseOut = join(work, "base.jsonl");
    const curOut = join(work, "cur.jsonl");
    console.log(
      `solver_diff：基准=${args.base}，当前=${args.cur}；集合=${args.sets.map((s) => `${s}(${setCounts.get(s) ?? 0})`).join("、")}，合计 ${tasks.length} 单元（跳过双侧不同/单侧新增 ${skipped}）`,
    );

    const t0 = Date.now();
    // 串行依次测量基准树与当前树，杜绝共享状态与内存峰值翻倍
    const c1 = await runChild(baseRoot, tasksFile, baseOut);
    if (c1 !== 0) {
      console.error(`❌ 基准树子进程异常退出（code=${c1}）`);
      return 2;
    }
    const c2 = await runChild(curRoot, tasksFile, curOut);
    if (c2 !== 0) {
      console.error(`❌ 当前树子进程异常退出（code=${c2}）`);
      return 2;
    }

    const baseLines = readFileSync(baseOut, "utf8").split("\n").filter((l) => l.length > 0);
    const curLines = readFileSync(curOut, "utf8").split("\n").filter((l) => l.length > 0);
    if (baseLines.length !== curLines.length) {
      console.error(`❌ 两侧输出单元数不一致：基准 ${baseLines.length} vs 当前 ${curLines.length}`);
      return 2;
    }

    let totalNodes = 0;
    const unexpected: UnitDiff[] = [];
    const allowed: UnitDiff[] = [];
    const perSet = new Map<SetName, { units: number; nodes: number; unexpected: number; allowed: number }>();

    for (let i = 0; i < baseLines.length; i++) {
      const bs = JSON.parse(baseLines[i]!) as UnitSnap;
      const cs = JSON.parse(curLines[i]!) as UnitSnap;
      totalNodes += cs.nodes.length;
      const st = perSet.get(bs.set) ?? { units: 0, nodes: 0, unexpected: 0, allowed: 0 };
      st.units += 1;
      st.nodes += cs.nodes.length;

      const d = compareSnaps(bs, cs, whitelist);
      if (d !== null) {
        if (d.whitelisted) {
          st.allowed += 1;
          allowed.push(d);
        } else {
          st.unexpected += 1;
          unexpected.push(d);
        }
      }
      perSet.set(bs.set, st);
    }

    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    for (const s of args.sets) {
      const st = perSet.get(s) ?? { units: 0, nodes: 0, unexpected: 0, allowed: 0 };
      console.log(`  [${s}] 单元 ${st.units}，节点 ${st.nodes}，白名单命中 ${st.allowed}，预测外差异 ${st.unexpected}`);
    }
    for (const d of unexpected.slice(0, args.show)) {
      console.log(`❌ 预测外差异 [${d.set}] ${d.id}`);
      if (d.diagDiff !== null) console.log(`   诊断：${d.diagDiff}`);
      if (d.nodeDiff !== null) console.log(`   节点：${d.nodeDiff}`);
    }
    if (unexpected.length > args.show) {
      console.log(`… 其余 ${unexpected.length - args.show} 条预测外差异已省略（可用 --show 放大）`);
    }
    console.log(
      `solver_diff 汇总：${tasks.length} 单元，${totalNodes} Core 节点，白名单命中 ${allowed.length}，预测外差异 ${unexpected.length}（耗时 ${secs}s）`,
    );
    return unexpected.length === 0 ? 0 : 1;
  } finally {
    if (!args.keep) rmSync(work, { recursive: true, force: true });
    else console.log(`保留临时目录：${work}`);
  }
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  if (argv[0] === "--child") {
    const [, treeRoot, tasksFile, outFile] = argv;
    if (treeRoot === undefined || tasksFile === undefined || outFile === undefined) process.exit(2);
    childMain(treeRoot, tasksFile, outFile).then((c) => process.exit(c), (e) => {
      console.error(e);
      process.exit(2);
    });
  } else {
    drive(argv).then((c) => process.exit(c), (e) => {
      console.error(e);
      process.exit(2);
    });
  }
}
