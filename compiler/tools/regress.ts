// ============================================================================
// regress —— 回测清单的执行脚本，只读
//
// 依据：docs/plan/regression_catalog_plan.md；清单见
// docs/design/specs/tests/regression_catalog.md。不改编译器、不改规范。
//
// 运行：node tools/regress.ts              跑清单 §1 的 E1–E52，逐项打印摘要
//       node tools/regress.ts --only E16,E28 只跑列出的项（部分运行，非门禁结论）
//       node tools/regress.ts --require-z3  若无 Z3 则将 E52 判失败（退出码 1）
//       node tools/regress.ts --full        全量 + spec_corpus --cross-check
//                                           （进程内 5 遍 + CLI 壳 16 条抽检；敏感入口 / 波次出口 / 里程碑复验）
//       node tools/regress.ts --full --fast 全量 + spec_corpus --cross-check --fast
//                                           （进程内 2 遍 + CLI 壳 16 条抽检；常规单次独立验收）
//       node tools/regress.ts --catalog     校验各出处的用例 ID 都已在清单 §3 / §4 登记
// 退出码：任一可执行项失败，或覆盖校验发现漏登 / 多登，即为 1；
//        未知参数 / 未知项号 / --only 缺参数即报用法错误，退出 2 不启动测试。
// 基线数字只在清单 §1 维护；本脚本打印摘要供逐项对照，不重复保存基线。
// 提速切片（regress_perf_plan）：孙进程一律继承 NODE_COMPILE_CACHE=
//   compiler/.jenny-cache/node-compile（用户已设置时以用户值为准）。
// ============================================================================

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUNDLE_IDS, scheduleRegressIds } from "./regress_schedule.ts";
import { detectAutoConcurrency, formatAutoConcurrencyNote } from "./runtime_concurrency.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..");
const repo = join(compilerDir, "..");
const testsDir = join(repo, "docs", "design", "specs", "tests");
const draftDir = join(repo, "docs", "design", "memory", "draft");
const catalogPath = join(testsDir, "regression_catalog.md");

function read(path: string): string {
  return readFileSync(path, "utf8");
}

// ---------------------------------------------------------------------------
// E1–E17
// ---------------------------------------------------------------------------

interface Run {
  readonly ok: boolean;
  readonly skipped?: boolean;
  readonly summary: string;
}

/** Node 编译缓存目录（.jenny-cache/ 已在 .gitignore）；用户已设置 NODE_COMPILE_CACHE 时尊重其值。 */
const compileCacheDir = join(compilerDir, ".jenny-cache", "node-compile");
/** E19 增量类型检查缓存路径（同在 .jenny-cache/，支持 JENNY_NO_TSC_CACHE=1 关闭） */
const tscBuildInfoPath = join(compilerDir, ".jenny-cache", "tsc.tsbuildinfo");

/** 当前并发池内正在运行的子进程集合（仅用于 --fail-fast 提前中止时清理整个子进程组） */
const activeChildren = new Set<ChildProcess>();
let failFastTriggered = false;

function killAllActiveChildren(): void {
  for (const child of activeChildren) {
    try {
      if (process.platform !== "win32" && child.pid !== undefined) {
        process.kill(-child.pid, "SIGTERM");
      } else {
        child.kill("SIGTERM");
      }
    } catch {
      // 子进程已退出，忽略
    }
  }
}

function spawnAsync(cmd: string, args: readonly string[], cwd = compilerDir): Promise<{ code: number; out: string }> {
  if (failFastTriggered) return Promise.resolve({ code: 1, out: "" });
  const env = { ...process.env };
  env.NODE_COMPILE_CACHE ??= compileCacheDir;
  return new Promise((resolve) => {
    let out = "";
    let settled = false;
    let child: ChildProcess | undefined;
    const done = (r: { code: number; out: string }): void => {
      if (child !== undefined) activeChildren.delete(child);
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    try {
      child = spawn(cmd, args, {
        cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
      });
      activeChildren.add(child);
    } catch (e) {
      done({ code: 1, out: String((e as Error)?.message ?? e) });
      return;
    }
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (d: string) => { out += d; });
    child.stderr?.on("data", (d: string) => { out += d; });
    child.on("error", (e) => done({ code: 1, out: `${out}${e.message}` }));
    child.on("close", (code) => done({ code: code ?? 1, out }));
  });
}

function node(args: readonly string[]): Promise<{ code: number; out: string }> {
  return spawnAsync(process.execPath, args, compilerDir);
}

function lastLine(out: string): string {
  const lines = out.trim().split(/\r?\n/);
  return lines[lines.length - 1] ?? "";
}

async function simple(args: readonly string[]): Promise<Run> {
  const r = await node(args);
  return { ok: r.code === 0, summary: lastLine(r.out) };
}

async function runFvZ3(requireZ3: boolean): Promise<Run> {
  const r = await node(["tests/fv/run_tests.ts", "--z3-only"]);
  const summary = lastLine(r.out);
  if (r.code === 0 && summary.startsWith("SKIPPED(no z3)")) {
    if (requireZ3) {
      return { ok: false, summary: `FAIL(--require-z3): ${summary}` };
    }
    return { ok: false, skipped: true, summary };
  }
  return { ok: r.code === 0, summary };
}

function seedFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...seedFiles(p));
    else if (name.endsWith(".jn") || name.endsWith(".jni")) out.push(p);
  }
  return out;
}

async function seed(jobs = 1): Promise<Run> {
  const files = seedFiles(join(repo, "benchmarks", "seed_10"));
  const okFlags = new Array<boolean>(files.length).fill(false);
  let nextIdx = 0;
  const workers = Math.max(1, Math.min(jobs, 2, files.length));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (;;) {
        const idx = nextIdx;
        nextIdx += 1;
        if (idx >= files.length) return;
        const f = files[idx]!;
        const r = await node(["src/jenny.ts", "check", f]);
        // R2：同时断言退出码 0 与 stdout 含“零诊断通过”，守住 CLI 全管线零警告（承接原 E10 CLI 循环职责）
        okFlags[idx] = r.code === 0 && r.out.includes("零诊断通过");
      }
    }),
  );
  const bad = files.filter((_, i) => !okFlags[i]);
  return { ok: bad.length === 0, summary: `${files.length - bad.length} / ${files.length} 零诊断退出码 0${bad.length > 0 ? `；失败：${bad.join(", ")}` : ""}` };
}

/** tsc 成功时无输出，摘要自拟；默认开启增量缓存（.jenny-cache/tsc.tsbuildinfo，设 JENNY_NO_TSC_CACHE=1 强制冷跑） */
async function typecheck(): Promise<Run> {
  const noCache = process.env["JENNY_NO_TSC_CACHE"] === "1";
  const args = ["node_modules/typescript/bin/tsc", "-p", "."];
  if (!noCache) {
    mkdirSync(dirname(tscBuildInfoPath), { recursive: true });
    args.push("--incremental", "--tsBuildInfoFile", tscBuildInfoPath);
  }
  const r = await node(args);
  const n = (r.out.match(/error TS\d+/g) ?? []).length;
  return { ok: r.code === 0, summary: r.code === 0 ? "tsc 0 错误" : `tsc ${n} 个错误：${lastLine(r.out)}` };
}

async function audit(): Promise<Run> {
  const r = await node(["tools/spec_audit.ts"]);
  const n = r.out.split(/\r?\n/).filter((l) => l.startsWith("- ")).length;
  const groups = [...r.out.matchAll(/^## (D\w+)（(\d+)）/gm)].map((m) => `${m[1]} ${m[2]}`).join("、");
  return { ok: r.code === 0, summary: `${n} 条（${groups}）` };
}

/**
 * E32 转换网格 v2（验收线的 `docs/tests/2026-11-06_conversion_grid_v2.py` 生成用例、`…_run.ts` 判定，只读不改）：
 * 正向、负向两份用例全部符合——期望接受的接受且 jrt pass、返回值相同，期望拒绝的拒绝且含期望码；码不符、运行违例、illtyped 都为 0。
 * 需要 python3。
 */
async function gridV2(): Promise<Run> {
  const dir = mkdtempSync(join(tmpdir(), "jenny_grid2_"));
  try {
    const gen = await spawnAsync("python3", [join(repo, "docs", "tests", "2026-11-06_conversion_grid_v2.py"), dir], compilerDir);
    if (gen.code !== 0) return { ok: false, summary: `网格生成失败：${gen.out.trim().slice(0, 200)}` };
    const parts: string[] = [];
    let total = 0;
    let okAll = true;
    for (const [name, file] of [["正向", "grid2.cases"], ["负向", "grid2neg.cases"]] as const) {
      const r = await node([join(repo, "docs", "tests", "2026-11-06_conversion_grid_v2_run.ts"), compilerDir, join(dir, file)]);
      const m = /门禁口径（不含待定）：(\d+) 格，符合 (\d+)，码不符 (\d+)，不符 (\d+)；其中运行违例 (\d+)，illtyped (\d+)/.exec(r.out);
      if (m === null) return { ok: false, summary: `${name}：运行器没有给出门禁口径行：${lastLine(r.out).slice(0, 160)}` };
      const [n, good, codeBad, bad, viol, ill] = m.slice(1).map(Number) as [number, number, number, number, number, number];
      total += n;
      if (good !== n || codeBad !== 0 || bad !== 0 || viol !== 0 || ill !== 0) okAll = false;
      parts.push(`${name} ${good}/${n}${codeBad + bad + viol + ill > 0 ? `（码不符 ${codeBad}、不符 ${bad}、运行违例 ${viol}、illtyped ${ill}）` : ""}`);
    }
    return { ok: okAll, summary: `${total} 格：${parts.join("，")}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const items: readonly [string, string, () => Promise<Run>][] = [
  ["E1", "文法真值源", () => simple(["src/jenny.ts", "grammar-check"])],
  ["E2", "诊断登记", () => simple(["src/jenny.ts", "diag-check"])],
  ["E3", "属性登记", () => simple(["src/jenny.ts", "attr-check"])],
  ["E4", "C1 门禁", () => simple(["tests/c1_gate/run_tests.ts"])],
  ["E5", "文法自检", () => simple(["tests/grammar/run_tests.ts"])],
  ["E6", "词法", () => simple(["tests/lexer/run_tests.ts"])],
  ["E7", "命名基线", () => simple(["tests/naming/run_tests.ts"])],
  ["E8", "解析", () => simple(["tests/parser/run_tests.ts"])],
  ["E9", "语义", () => simple(["tests/sema/run_tests.ts"])],
  ["E10", "M1 准出门禁", () => simple(["tests/sema/m1_gate.ts"])],
  ["E11", "诊断格式", () => simple(["tests/diagnostics/run_tests.ts"])],
  ["E12", "表面基线", () => simple(["tests/surface/run_tests.ts"])],
  ["E13", "seed_10", seed],
  ["E14", "K0 公理语料", () => simple(["tools/k0_axiom_examples.ts"])],
  ["E15", "规范审计", audit],
  ["E16", "规范语料", () => simple(["tools/spec_corpus.ts", "--strict"])],
  ["E17", "M2 准出门禁", () => simple(["tests/sema/m2_gate.ts"])],
  ["E18", "参考执行运行时", () => simple(["tests/runtime/jrt_tests.ts"])],
  ["E19", "类型检查", typecheck],
  ["E20", "参考执行", () => simple(["tests/runtime/exec_tests.ts"])],
  ["E21", "参考执行·所有权", () => simple(["tests/runtime/ownership_tests.ts"])],
  ["E22", "参考执行·视图与闭包", () => simple(["tests/runtime/view_tests.ts"])],
  ["E23", "参考执行·差分", () => simple(["tools/ref_exec.ts"])],
  ["E24", "差分模糊", () => simple(["tools/fuzz.ts", "--n", "1000", "--seed", "1", "--show", "0"])],
  ["E25", "谓词封闭表", () => simple(["tests/predicates/run_tests.ts"])],
  ["E26", "内建登记", () => simple(["src/jenny.ts", "builtin-check"])],
  ["E27", "健全性矩阵·视图逃逸", () => simple(["tools/soundness_matrix.ts", "--matrix=view"])],
  ["E28", "健全性矩阵·类型", () => simple(["tools/soundness_matrix.ts", "--matrix=type"])],
  ["E29", "健全性矩阵·规则", () => simple(["tools/soundness_matrix.ts", "--matrix=rule"])],
  ["E30", "Core 去糖", () => simple(["tests/core/lower_tests.ts"])],
  ["E31", "带类型 Core", () => simple(["tests/core/typed_core_tests.ts"])],
  ["E32", "转换网格 v2", gridV2],
  ["E33", "R15 探针按期望打分", () => simple(["tools/probe_conform.ts"])],
  ["E34", "能力缺口门禁", () => simple(["tools/skip_gate.ts"])],
  ["E35", "语法自检（禁用写法与结构良构）", () => simple(["tests/sema/syntax_tests.ts"])],
  ["E36", "typeOf 写入冲突", () => simple(["tools/ty_audit.ts", "--gate"])],
  ["E37", "模块级状态登记守卫", () => simple(["tools/state_guard.ts"])],
  ["E38", "检查耗时守卫", () => simple(["tools/check_perf_guard.ts"])],
  ["E39", "算符 / 方法成对同构矩阵", () => simple(["tools/op_method_parity.ts"])],
  ["E40", "约束展开唯一入口守卫", () => simple(["tools/bound_entry_guard.ts"])],
  ["E41", "Arena 检查消除差分对抗", () => simple(["tools/arena_elide_diff.ts"])],
  ["E42", "形式化预言机差分", () => simple(["tools/formal_diff.ts"])],
  ["E43", "降级层与运行时导入方向守卫", () => simple(["tools/lower_import_guard.ts"])],
  ["E44", "共用降级层单测", () => simple(["tests/lower/gc_lower_tests.ts"])],
  ["E45", "jrt 旁路计数分析器", () => simple(["tests/runtime/profiler_tests.ts"])],
  ["E46", "差分模糊·GC 与故障算子单测", () => simple(["tests/runtime/fuzz_ops_tests.ts"])],
  ["E47", "局部双向约束求解器底座单测", () => simple(["tests/sema/solver_tests.ts"])],
  ["E48", "libjenny_rt v1 全同步域与 GC/黄金流 C 单测", () => simple(["tests/c99_rt/run_tests.ts"])],
  ["E49", "C99-0 物理 ABI 布局、调用约定、清理计划与单态化单测", () => simple(["tests/lower/c99_abi_lower_tests.ts"])],
  ["E50", "C99-3 双后端（jrt ↔ C99）黄金差分、物理裁剪与公理回归门禁", () => simple(["tools/c99_diff.ts"])],
  ["E51", "形式化验证核纯 Node 单元与 SMT-LIB2 快照单测", () => simple(["tests/fv/run_tests.ts", "--unit-only"])],
  ["E52", "形式化验证核 Z3 实跑健全性与变异套件", () => runFvZ3(false)],
];

// ---------------------------------------------------------------------------
// --catalog：覆盖校验
// ---------------------------------------------------------------------------

/** 编号列表：从标题行起到下一个同级或更高标题为止的 `1.` `2.` …… */
function numberedList(text: string, heading: RegExp, prefix: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => heading.test(l));
  if (start < 0) throw new Error(`找不到小节 ${heading}`);
  const ids: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const l = lines[i] ?? "";
    if (/^#{1,3} /.test(l)) break;
    const m = /^(\d+)\. /.exec(l);
    if (m !== null) ids.push(`${prefix}${m[1]}`);
  }
  return ids;
}

function all(re: RegExp, text: string, map: (m: RegExpMatchArray) => string = (m) => m[1] ?? ""): string[] {
  return [...text.matchAll(re)].map(map);
}

/** 各出处的用例 ID。新增出处时在这里加抽取规则，并同步清单 §5 的出处表。 */
function sourceIds(): Map<string, string[]> {
  const src = new Map<string, string[]>();
  const t35 = read(join(testsDir, "35_k0_axiom_examples.md"));
  src.set("35 号", [...all(/^```jenny k0 (\S+)/gm, t35), ...all(/^\| (A13-R\d+) \|/gm, t35)]);
  const c = [
    ...all(/^\| (C-\d+)/gm, read(join(testsDir, "29_dry_run_consolidation.md"))),
    ...all(/^\| (C-\d+)/gm, read(join(testsDir, "31_reverify_consolidation.md"))),
  ];
  src.set("29 / 31 号", [...new Set(c)]);
  const t32 = read(join(testsDir, "32_axiom_round1_consolidation.md"));
  src.set("32 号", all(/^\| (?:\*\*)?(AX-[GKDLRP]-\d+)(?:\*\*)? \|/gm, t32));
  src.set("33 号", all(/^### S(\d+)/gm, read(join(testsDir, "33_card1_fiberlocal_workstealing_dry_run.md")), (m) => `33-S${m[1]}`));
  const t34 = read(join(testsDir, "34_k0v4_rev1_directed_reverify.md"));
  src.set("34 号", [...all(/^\| ([A-F]\d+) \|/gm, t34, (m) => `34-${m[1]}`), ...new Set(all(/^\| \*\*(RV3-\d+)\*\* \|/gm, t34))]);
  src.set("K5", all(/^### (J\d+)　/gm, read(join(draftDir, "k5_joint_verification_draft.md"))));
  src.set("H1", all(/^### S(\d+)　/gm, read(join(draftDir, "h1_async_mut_inplace_proposal.md")), (m) => `H1-S${m[1]}`));
  src.set("K6 §6", numberedList(read(join(draftDir, "k6_place_and_evaluation_draft.md")), /^## 6\. /, "K6-6."));
  src.set("访问 API §7", numberedList(read(join(draftDir, "fiberlocal_access_api_draft.md")), /^## 7\. /, "API-7."));
  return src;
}

const ID_RE = /\b(?:A\d+-[PNR]\d+|C-\d+|AX-[GKDLRP]-\d+|33-S\d+|34-[A-F]\d+|RV3-\d+|J\d+|H1-S\d+|K6-6\.\d+|API-7\.\d+)\b/g;

function catalogIds(): Set<string> {
  const text = read(catalogPath);
  const start = text.indexOf("## 3. ");
  const end = text.indexOf("## 5. ");
  if (start < 0 || end < 0) throw new Error("回测清单缺少 §3 或 §5");
  return new Set(text.slice(start, end).match(ID_RE) ?? []);
}

function checkCatalog(): boolean {
  const listed = catalogIds();
  const known = new Set<string>();
  let ok = true;
  for (const [name, ids] of sourceIds()) {
    const missing = ids.filter((id) => !listed.has(id));
    for (const id of ids) known.add(id);
    console.log(`${missing.length === 0 ? "✅" : "❌"} ${name}：${ids.length} 个 ID${missing.length > 0 ? `；未登记：${missing.join(", ")}` : ""}`);
    if (missing.length > 0) ok = false;
  }
  const extra = [...listed].filter((id) => !known.has(id));
  if (extra.length > 0) {
    ok = false;
    console.log(`❌ 清单中有出处里不存在的 ID：${extra.join(", ")}`);
  }
  console.log(`\n覆盖校验：出处 ${known.size} 个 ID，清单 ${listed.size} 个 ID，${ok ? "一致" : "不一致"}。`);
  return ok;
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 命令行（严格解析：未知参数 / 未知项号即用法错误，退出 2，不启动任何测试）
// ---------------------------------------------------------------------------

const REGRESS_USAGE = `用法：
  node tools/regress.ts                  全量门禁（E1–E52，默认并发 + 共享检查束，E38 独占收尾）
  node tools/regress.ts --jobs=N         指定并发数（默认按运行时 CPU 与空闲内存自动检测，也可设 JENNY_REGRESS_JOBS；1 = 串行）
  node tools/regress.ts --no-bundle      禁用共享全语料检查束，逐项独立运行 E23/E31/E32/E33/E34/E36
  node tools/regress.ts --fail-fast      任一项失败即提前中止剩余项并返回退出码 1（加速出错反馈；全绿输出与默认完全一致）
  node tools/regress.ts --only E16,E28   只跑列出的项（部分运行，非门禁结论）
  node tools/regress.ts --require-z3     宿主无 Z3 时将 E52 判失败并退出 1（默认显式标 ⏭️ SKIPPED(no z3) 且不计入通过分子）
  node tools/regress.ts --full           全量 + spec_corpus --cross-check（进程内 5 遍 + CLI 壳 16 条抽检；敏感入口 / 波次出口 / 里程碑档）
  node tools/regress.ts --full --fast    全量 + spec_corpus --cross-check --fast（进程内 2 遍 + CLI 壳 16 条抽检；常规单次验收档）
  node tools/regress.ts --catalog        覆盖校验（用例 ID ↔ 清单 §3/§4）
  node tools/regress.ts --help           打印本说明`;

function usageError(msg: string): never {
  console.error(`${msg}\n\n${REGRESS_USAGE}`);
  process.exit(2);
}

interface BundleJsonPayload {
  readonly results: Record<string, { readonly ok: boolean; readonly summary: string; readonly secs: number }>;
  readonly totalSecs: number;
}

async function runCorpusBundle(bundledIds: readonly string[]): Promise<{ ok: boolean; payload: BundleJsonPayload | null; err: string }> {
  const dir = mkdtempSync(join(tmpdir(), "jenny_regress_bundle_"));
  const outPath = join(dir, "bundle.json");
  try {
    const r = await node(["tools/corpus_bundle.ts", "--items", bundledIds.join(","), "--json", outPath]);
    if (r.code !== 0 || !existsSync(outPath)) {
      return { ok: false, payload: null, err: `corpus_bundle 退出 ${r.code}：${lastLine(r.out).slice(0, 180)}` };
    }
    const payload = JSON.parse(readFileSync(outPath, "utf8")) as BundleJsonPayload;
    return { ok: true, payload, err: "" };
  } catch (e) {
    return { ok: false, payload: null, err: `corpus_bundle 解析失败：${(e as Error).message}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const KNOWN_ITEM_IDS = new Set(items.map(([id]) => id));
  let wantCatalog = false;
  let wantFull = false;
  let wantFast = false;
  let wantNoBundle = false;
  let wantFailFast = false;
  let wantRequireZ3 = false;
  let onlyIds: Set<string> | null = null;
  let jobsArg: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--catalog") wantCatalog = true;
    else if (a === "--full") wantFull = true;
    else if (a === "--with-cli") usageError("`--with-cli` 已于 2026-12-06 退役，用 `--full`");
    else if (a === "--fast") wantFast = true;
    else if (a === "--no-bundle") wantNoBundle = true;
    else if (a === "--fail-fast") wantFailFast = true;
    else if (a === "--require-z3") wantRequireZ3 = true;
    else if (a === "--help" || a === "-h") {
      console.log(REGRESS_USAGE);
      process.exit(0);
    } else if (a === "--jobs") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) usageError("--jobs 需要正整数");
      jobsArg = v;
    } else if (a.startsWith("--jobs=")) {
      jobsArg = a.slice("--jobs=".length);
    } else if (a === "--only") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) usageError("--only 需要逗号分隔的项号列表");
      onlyIds = new Set(v.split(",").map((s) => s.trim()).filter((s) => s !== ""));
      if (onlyIds.size === 0) usageError("--only 项号列表为空");
    } else if (a.startsWith("--only=")) {
      const v = a.slice("--only=".length);
      onlyIds = new Set(v.split(",").map((s) => s.trim()).filter((s) => s !== ""));
      if (onlyIds.size === 0) usageError("--only 项号列表为空");
    } else {
      usageError(`未知参数 ${a}`);
    }
  }
  if (wantFast && !wantFull) usageError("--fast 只能与 --full 一起用");
  if (jobsArg !== null) {
    const n = Number(jobsArg);
    if (!Number.isInteger(n) || n < 1) usageError(`--jobs 须是正整数：${jobsArg}`);
  }
  if (onlyIds !== null) {
    for (const id of onlyIds) {
      if (!KNOWN_ITEM_IDS.has(id)) usageError(`未知项号 ${id}（可选：${[...KNOWN_ITEM_IDS].join(", ")}）`);
    }
  }

  if (wantCatalog) {
    process.exit(checkCatalog() ? 0 : 1);
  }

  // R6（H02）：JENNY_REGRESS_JOBS 仅在真正运行测试套件时读取，不挡 --catalog
  const jobsRaw = jobsArg ?? process.env["JENNY_REGRESS_JOBS"] ?? null;
  let jobs: number;
  let autoJobsNote = "";
  if (jobsRaw !== null && jobsRaw !== "") {
    const n = Number(jobsRaw);
    if (!Number.isInteger(n) || n < 1) usageError(`--jobs 须是正整数：${jobsRaw}`);
    jobs = n;
  } else {
    const auto = detectAutoConcurrency({ perWorkerMB: 512 });
    jobs = auto.jobs;
    autoJobsNote = `，${formatAutoConcurrencyNote(auto)}`;
  }

  const selected = onlyIds === null ? items : items.filter(([id]) => onlyIds.has(id));
  const idToIdx = new Map(selected.map(([id], idx) => [id, idx]));
  const bundledIds = wantNoBundle ? [] : selected.map(([id]) => id).filter((id) => BUNDLE_IDS.has(id));
  const useBundle = bundledIds.length >= 2;
  const bundledSet = new Set(useBundle ? bundledIds : []);

  const taskIds: string[] = [];
  if (useBundle) taskIds.push("BUNDLE");
  for (const [id] of selected) {
    if (!bundledSet.has(id)) taskIds.push(id);
    else if (id === "E31") taskIds.push("E31_FAST");
  }
  const plan = scheduleRegressIds(taskIds, jobs);
  const results: { row: string; ok: boolean }[] = new Array(selected.length);
  let failed = 0;
  let skipped = 0;
  const tStart = performance.now();

  let bundleOut: { ok: boolean; payload: BundleJsonPayload | null; err: string } | null = null;
  let e31FastOut: { ok: boolean; summary: string; secs: number } | null = null;

  const triggerFailFast = (): void => {
    if (!wantFailFast || failFastTriggered) return;
    failFastTriggered = true;
    killAllActiveChildren();
  };

  const runItemAt = async (idx: number): Promise<void> => {
    const [id, name, run] = selected[idx]!;
    if (failFastTriggered) return;
    const t0 = performance.now();
    const r = id === "E13" ? await seed(jobs) : id === "E52" ? await runFvZ3(wantRequireZ3) : await run();
    const secs = (performance.now() - t0) / 1000;
    if (failFastTriggered && !r.ok && !r.skipped) {
      // 被另一项的 fail-fast 强杀中断的子进程不计入真正失败项，下面统一标为中止
      return;
    }
    if (r.skipped) skipped += 1;
    else if (!r.ok) {
      failed += 1;
      triggerFailFast();
    }
    const icon = r.ok ? "✅" : r.skipped ? "⏭️" : "❌";
    results[idx] = { ok: r.ok, row: `| ${id} | ${name} | ${icon} | ${secs.toFixed(1)}s | ${r.summary} |` };
  };

  const runTask = async (taskId: string): Promise<void> => {
    if (failFastTriggered) return;
    if (taskId === "BUNDLE") {
      bundleOut = await runCorpusBundle(bundledIds);
      if (!failFastTriggered) {
        const bFailed = !bundleOut.ok || bundleOut.payload === null || bundledIds.some((id) => bundleOut!.payload!.results[id]?.ok !== true);
        if (bFailed) triggerFailFast();
      }
      return;
    }
    if (taskId === "E31_FAST") {
      const t0 = performance.now();
      const r = await simple(["tests/core/typed_core_tests.ts", "--skip-corpus-d33"]);
      e31FastOut = { ok: r.ok, summary: r.summary, secs: (performance.now() - t0) / 1000 };
      if (!r.ok && !failFastTriggered) triggerFailFast();
      return;
    }
    await runItemAt(idToIdx.get(taskId)!);
  };

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(jobs, plan.parallel.length));
  const prevParentJobs = process.env["JENNY_PARENT_JOBS"];
  process.env["JENNY_PARENT_JOBS"] = String(workerCount);
  try {
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        for (;;) {
          if (failFastTriggered) return;
          const k = cursor;
          cursor += 1;
          if (k >= plan.parallel.length) return;
          await runTask(plan.parallel[k]!);
        }
      }),
    );
  } finally {
    if (prevParentJobs === undefined) delete process.env["JENNY_PARENT_JOBS"];
    else process.env["JENNY_PARENT_JOBS"] = prevParentJobs;
  }

  // 回填共享检查束成员结果（严格保持 E1–E52 原表格行序）
  if (useBundle) {
    const bOut = bundleOut as { ok: boolean; payload: BundleJsonPayload | null; err: string } | null;
    for (const id of bundledIds) {
      const idx = idToIdx.get(id)!;
      const [, name] = selected[idx]!;
      if (failFastTriggered && (bOut === null || !bOut.ok || bOut.payload === null)) {
        results[idx] = { ok: false, row: `| ${id} | ${name} | ⏭️ | 0.0s | 因 --fail-fast 中止 |` };
        continue;
      }
      if (bOut === null || !bOut.ok || bOut.payload === null || bOut.payload.results[id] === undefined) {
        const msg = bOut?.err || `corpus_bundle 缺少 ${id} 结果`;
        failed += 1;
        results[idx] = { ok: false, row: `| ${id} | ${name} | ❌ | 0.0s | ${msg} |` };
        continue;
      }
      const itemRes = bOut.payload.results[id]!;
      if (id === "E31") {
        const fast = e31FastOut as { ok: boolean; summary: string; secs: number } | null;
        let ok = false;
        let summary = "";
        let secs = itemRes.secs + (fast?.secs ?? 0);
        if (fast === null) {
          summary = failFastTriggered ? "因 --fail-fast 中止" : "E31_FAST 未执行";
        } else if (!fast.ok) {
          summary = fast.summary;
        } else if (!itemRes.ok) {
          summary = itemRes.summary;
        } else {
          const m = /^(\d+) passed \(D33 delegated\)$/.exec(fast.summary);
          if (m !== null) {
            ok = true;
            summary = `${Number(m[1]) + 1} passed`;
          } else {
            summary = `E31_FAST 摘要格式异常：${fast.summary}`;
          }
        }
        if (!ok && !(failFastTriggered && fast === null)) failed += 1;
        const icon = ok ? "✅" : failFastTriggered && fast === null ? "⏭️" : "❌";
        results[idx] = { ok, row: `| ${id} | ${name} | ${icon} | ${secs.toFixed(1)}s | ${summary} |` };
        continue;
      }
      if (!itemRes.ok) failed += 1;
      results[idx] = { ok: itemRes.ok, row: `| ${id} | ${name} | ${itemRes.ok ? "✅" : "❌"} | ${itemRes.secs.toFixed(1)}s | ${itemRes.summary} |` };
    }
  }

  // 独占收尾（E38）等并发池清空后串行执行；--fail-fast 已触发则跳过
  if (!failFastTriggered) {
    for (const id of plan.serialTail) await runItemAt(idToIdx.get(id)!);
  }
  // 补齐因 --fail-fast 未启动或中止的表格槽位
  for (let i = 0; i < selected.length; i += 1) {
    if (results[i] === undefined) {
      const [id, name] = selected[i]!;
      results[i] = { ok: false, row: `| ${id} | ${name} | ⏭️ | 0.0s | 因 --fail-fast 中止 |` };
    }
  }

  const rows = ["| # | 项 | 结果 | 耗时 | 摘要 |", "| :-: | :--- | :-: | --: | :--- |", ...results.map((r) => r.row)];
  // --full：全量之外附跑 spec_corpus --cross-check（独立等价性腿，不计入门禁项分母）
  let extraFailed = 0;
  const xcheckFlag = wantFast ? " --fast" : "";
  if (wantFull && !failFastTriggered) {
    const t0 = performance.now();
    const r = await simple(["tools/spec_corpus.ts", "--cross-check", ...(wantFast ? ["--fast"] : [])]);
    const secs = (performance.now() - t0) / 1000;
    if (!r.ok) extraFailed += 1;
    rows.push(`| E16x | 语料交叉校验（--full${xcheckFlag}） | ${r.ok ? "✅" : "❌"} | ${secs.toFixed(1)}s | ${r.summary} |`);
  }
  const totalSecs = (performance.now() - tStart) / 1000;
  const passedCount = results.filter((r) => r.ok).length;
  const skippedNote = skipped > 0 ? `（${skipped} 项 SKIPPED(no z3)）` : "";
  const ffNote = failFastTriggered ? "（--fail-fast 提前中止）" : "";
  console.log(rows.join("\n"));
  if (onlyIds !== null) {
    console.log(
      `\n部分运行：${passedCount} / ${selected.length} 项通过${skippedNote}${ffNote}，非门禁结论。总耗时 ${totalSecs.toFixed(1)} 秒（并发 ${jobs}${autoJobsNote}）。`,
    );
  } else {
    console.log(
      `\n${passedCount} / ${items.length} 项通过${skippedNote}${ffNote}${wantFull && !failFastTriggered ? `（+ spec_corpus --cross-check${xcheckFlag} ${extraFailed === 0 ? "✅" : "❌"}）` : ""}；` +
        `摘要与回测清单 §1 基线逐项对照。总耗时 ${totalSecs.toFixed(1)} 秒（并发 ${jobs}${autoJobsNote}）。`,
    );
  }
  process.exit(failed + extraFailed > 0 || failFastTriggered ? 1 : 0);
}

await main();
