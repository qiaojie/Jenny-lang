// ============================================================================
// zero_diff —— R15 S4 零差异比对（S4 设计 §5）
//
// 用法（仓库任意位置，需 git）：
//   node tools/zero_diff.ts [--base <ref>] [--cur <ref>|WORKTREE] [--keep] [--show N] [--only 集,集]
//     --base 默认 r15-s3-accepted；--cur 默认 WORKTREE（工作树的已跟踪与未忽略文件）
//
// 做法：两份编译器各导出到临时目录（compiler/node_modules 软链接到本仓库），在两份上
// 跑同一套输入、同一套测量工具，逐项比较。测量工具（tools/soundness_matrix.ts、
// tools/fuzz.ts，带 `--dump` 输出）和输入（探针、网格 v2）一律取本工具所在的工作树，
// 复制进两侧；被测的是两侧的 src/ 与 runtime/。
//
// 比较的输入集与内容：
//   file    规范语料、benchmarks/、library/（不含 archive/）全部 .jn/.jni：checkFile 的
//           诊断多重集（码 + 文案 + 文件 + 行列）
//   unit    规范语料单元、35 号、seed_10：检查结论与码；接受者逐函数自动驱动 4 组输入的
//           jrt 结论、返回值与违例细节（细节里的运行期点位 `@行:列` 不比较）
//   probe   docs/tests/*.cases 全部探针与网格 v2：结论、码；`fn f` 的 jrt 结论与返回值（不论接受与否）
//   matrix  E27、E28、E29 逐格的 status、codes、detail
//   fuzz    固定种子 20261106、n=3000：每个变异体的检查结论、内存码与 jrt 结论
//   catalog `regress --catalog` 的输出
// 不比较：生成的 JS 文本、耗时。任何一项不同都算差异。
//
// 内部模式：--dump <副本根> <输出文件> <输入目录>（由驱动在子进程里调用）
// ============================================================================

import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SETS = ["file", "unit", "probe", "matrix", "fuzz", "catalog"] as const;
type SetName = (typeof SETS)[number];

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");

// ---------------------------------------------------------------------------
// 测量（在被测副本上运行）
// ---------------------------------------------------------------------------

async function dumpSide(side: string, outFile: string, inputs: string, only: ReadonlySet<SetName>): Promise<void> {
  const comp = join(side, "compiler");
  const corpus = await import(join(comp, "src/backend/js/corpus.ts"));
  const run = await import(join(comp, "src/backend/js/run.ts"));
  const cf = await import(join(comp, "src/check_file.ts"));
  const out: string[] = [];
  const norm = (s: string): string => s.split(side).join("<root>");
  const put = (set: SetName, key: string, val: unknown): void => {
    out.push(JSON.stringify({ k: `${set}:${key}`, v: norm(typeof val === "string" ? val : JSON.stringify(val)) }));
  };

  // jrt 违例细节末尾的运行期点位（`@文件:行:列`）不比较：S4 设计 §5 比较 jrt 结论与返回值，点位取自生成代码里
  // 表达式的 span，括号剥除后 `(e)` 的点位落在内层表达式起点（检查器诊断的位置仍逐条比较）
  const siteless = (s: string): string => s.replace(/ @[^ ]*:\d+:\d+/g, " @<site>");
  const execAll = (asts: unknown[], onlyF: boolean): string[] => {
    const res: string[] = [];
    let ld: unknown;
    let d: { fns: Map<string, unknown> };
    try {
      ld = run.load(asts.map((a) => ({ file: (a as { span: { file: string } }).span.file, ast: a })), 50_000);
      d = run.collectDecls(asts);
    } catch (e) {
      return [`load-throw:${(e as Error)?.constructor?.name}:${String((e as Error)?.message ?? e).slice(0, 120)}`];
    }
    const names = [...d.fns.keys()].sort().filter((n) => !onlyF || n === "f");
    for (const name of names) {
      for (let v = 0; v < 4; v++) {
        try {
          const r = run.driveRet(ld, d.fns.get(name), d, v);
          res.push(`${name}#${v}:${r.outcome.kind}:${r.value ?? ""}:${siteless(String(r.outcome.detail ?? "")).slice(0, 160)}`);
        } catch (e) {
          res.push(`${name}#${v}:throw:${(e as Error)?.constructor?.name}:${String((e as Error)?.message ?? e).slice(0, 120)}`);
        }
      }
    }
    return res;
  };

  if (only.has("file")) {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const n of readdirSync(dir).sort()) {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) {
          if (n !== "archive" && n !== "node_modules") walk(p);
        } else if (n.endsWith(".jn") || n.endsWith(".jni")) files.push(p);
      }
    };
    walk(join(comp, "tests/spec_corpus"));
    walk(join(side, "benchmarks"));
    walk(join(side, "library"));
    for (const f of files) {
      let diags: string[];
      try {
        const r = cf.checkFile(f, false);
        const all = [...r.current.segs.flatMap((s: { diagnostics: unknown[] }) => s.diagnostics), ...r.paired.map((m: { diag: unknown }) => m.diag)] as {
          code: string | null; message: string; span: { file: string; line: number; col: number };
        }[];
        diags = all.map((x) => `${x.code}|${x.message}|${x.span.file}:${x.span.line}:${x.span.col}`).sort();
        diags.push(`fence:${JSON.stringify(r.current.fenceDiags)}`);
      } catch (e) {
        diags = [`throw:${String((e as Error)?.message ?? e).slice(0, 200)}`];
      }
      put("file", relative(side, f), diags);
    }
  }

  if (only.has("unit")) {
    for (const u of [...corpus.specCorpus(), ...corpus.corpus35(), ...corpus.seed10()]) {
      const r = corpus.checkerVerdict(u);
      const runs = r.verdict === "accepted" ? execAll(r.asts, false) : [];
      put("unit", u.id, { verdict: r.verdict, codes: r.codes, runs });
    }
  }

  if (only.has("probe")) {
    const caseFiles = readdirSync(inputs).filter((n) => n.endsWith(".cases")).sort();
    for (const cfName of caseFiles) {
      const text = readFileSync(join(inputs, cfName), "utf8");
      const seen = new Map<string, number>();
      for (const part of text.split(/\n(?=\/\/# )/)) {
        const m = /^\/\/# (\S+)/.exec(part);
        if (m === null) continue;
        const n = (seen.get(m[1]!) ?? 0) + 1;
        seen.set(m[1]!, n);
        const src = part.slice(part.indexOf("\n") + 1);
        const unit = { id: `p/${m[1]}`, corpus: "spec_corpus", files: [{ name: "p.jn", text: src }], knownGap: false };
        const r = corpus.checkerVerdict(unit);
        const runs = r.verdict === "parse" ? [] : execAll(r.asts, true);
        put("probe", `${cfName}/${m[1]}#${n}`, { verdict: r.verdict, codes: r.codes, runs });
      }
    }
  }

  const node = (args: string[], cwd: string): string =>
    execFileSync(process.execPath, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  const nodeOk = (args: string[], cwd: string): string => {
    try {
      return node(args, cwd);
    } catch (e) {
      const ee = e as { stdout?: string; status?: number };
      return `${ee.stdout ?? ""}\n<exit ${ee.status}>`;
    }
  };

  if (only.has("matrix")) {
    const tmp = join(dirname(outFile), `matrix_${process.pid}.jsonl`);
    nodeOk(["tools/soundness_matrix.ts", `--dump=${tmp}`], comp);
    for (const line of readFileSync(tmp, "utf8").split("\n")) {
      if (line === "") continue;
      const o = JSON.parse(line) as { id: string };
      put("matrix", o.id, line);
    }
  }

  if (only.has("fuzz")) {
    const tmp = join(dirname(outFile), `fuzz_${process.pid}.jsonl`);
    nodeOk(["tools/fuzz.ts", "--n", "3000", "--seed", "20261106", "--show", "0", `--dump=${tmp}`], comp);
    for (const line of readFileSync(tmp, "utf8").split("\n")) {
      if (line === "") continue;
      const o = JSON.parse(line) as { i: number };
      put("fuzz", String(o.i).padStart(5, "0"), line);
    }
  }

  if (only.has("catalog")) {
    const txt = nodeOk(["tools/regress.ts", "--catalog"], comp).replace(/\d+(\.\d+)? ?(秒|s)\b/g, "<t>");
    put("catalog", "output", txt);
  }

  writeFileSync(outFile, out.join("\n") + "\n");
}

// ---------------------------------------------------------------------------
// 驱动
// ---------------------------------------------------------------------------

function exportTree(ref: string, dir: string): void {
  if (ref === "WORKTREE") {
    const list = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: repoRoot, encoding: "utf8", maxBuffer: 1 << 28 })
      .split("\0").filter((f) => f !== "" && existsSync(join(repoRoot, f)) && !f.startsWith("compiler/node_modules"));
    for (const f of list) cpSync(join(repoRoot, f), join(dir, f), { recursive: false });
  } else {
    execFileSync("bash", ["-c", `git archive ${ref} | tar -x -C "${dir}"`], { cwd: repoRoot });
  }
  const nm = join(dir, "compiler/node_modules");
  if (!existsSync(nm)) symlinkSync(realNodeModules(), nm);
}

function realNodeModules(): string {
  return execFileSync("readlink", ["-f", join(repoRoot, "compiler/node_modules")], { encoding: "utf8" }).trim();
}

function runChild(args: string[]): Promise<number> {
  return new Promise((res) => {
    const p = spawn(process.execPath, args, { stdio: ["ignore", "inherit", "inherit"] });
    p.on("exit", (c) => res(c ?? 1));
  });
}

function load(file: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line === "") continue;
    const o = JSON.parse(line) as { k: string; v: string };
    m.set(o.k, o.v);
  }
  return m;
}

async function drive(argv: readonly string[]): Promise<number> {
  const arg = (k: string, d: string): string => {
    const i = argv.indexOf(k);
    return i >= 0 ? (argv[i + 1] ?? d) : d;
  };
  const baseRef = arg("--base", "r15-s3-accepted");
  const curRef = arg("--cur", "WORKTREE");
  const show = Number(arg("--show", "20"));
  const only = new Set(arg("--only", SETS.join(",")).split(",") as SetName[]);
  const work = mkdtempSync(join(tmpdir(), "zero_diff_"));
  const base = join(work, "base");
  const cur = join(work, "cur");
  const inputs = join(work, "inputs");
  for (const d of [base, cur, inputs]) execFileSync("mkdir", ["-p", d]);
  exportTree(baseRef, base);
  exportTree(curRef, cur);
  // 测量工具与输入一律取本工具所在的工作树，两侧相同（两侧工具只差 --dump 选项）
  for (const t of ["compiler/tools/soundness_matrix.ts", "compiler/tools/fuzz.ts"]) {
    cpSync(join(repoRoot, t), join(base, t));
    cpSync(join(repoRoot, t), join(cur, t));
  }
  for (const n of readdirSync(join(repoRoot, "docs/tests")).filter((x) => x.endsWith(".cases"))) cpSync(join(repoRoot, "docs/tests", n), join(inputs, n));
  execFileSync("python3", [join(repoRoot, "docs/tests/2026-11-06_conversion_grid_v2.py"), inputs], { stdio: "ignore" });
  console.log(`zero_diff：基准 ${baseRef}，当前 ${curRef}；比较集 ${[...only].join("、")}；工作目录 ${work}`);
  const self = fileURLToPath(import.meta.url);
  // 两侧依次测量（并行跑两份会超出 3 GB 内存，子进程被杀）
  const codes = [
    await runChild([self, "--dump", base, join(work, "base.jsonl"), inputs, [...only].join(",")]),
    await runChild([self, "--dump", cur, join(work, "cur.jsonl"), inputs, [...only].join(",")]),
  ];
  if (codes.some((c) => c !== 0)) {
    console.log(`❌ 测量子进程失败（退出码 ${codes.join(", ")}）`);
    return 2;
  }
  const a = load(join(work, "base.jsonl"));
  const b = load(join(work, "cur.jsonl"));
  const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
  const bySet = new Map<string, { n: number; diff: string[] }>();
  for (const k of keys) {
    const set = k.slice(0, k.indexOf(":"));
    const e = bySet.get(set) ?? { n: 0, diff: [] };
    e.n += 1;
    if (a.get(k) !== b.get(k)) e.diff.push(k);
    bySet.set(set, e);
  }
  let total = 0;
  for (const set of SETS) {
    const e = bySet.get(set);
    if (e === undefined) continue;
    total += e.diff.length;
    console.log(`${e.diff.length === 0 ? "✅" : "❌"} ${set}：${e.n} 项，差异 ${e.diff.length}`);
    for (const k of e.diff.slice(0, show)) {
      console.log(`   ${k}\n     基准：${(a.get(k) ?? "<无>").slice(0, 400)}\n     当前：${(b.get(k) ?? "<无>").slice(0, 400)}`);
    }
  }
  console.log(total === 0 ? "zero_diff：差异 0" : `zero_diff：差异 ${total}`);
  if (!argv.includes("--keep")) rmSync(work, { recursive: true, force: true });
  return total === 0 ? 0 : 1;
}

const argv = process.argv.slice(2);
if (argv[0] === "--dump") {
  await dumpSide(argv[1]!, argv[2]!, argv[3]!, new Set((argv[4] ?? SETS.join(",")).split(",") as SetName[]));
} else {
  process.exit(await drive(argv));
}
