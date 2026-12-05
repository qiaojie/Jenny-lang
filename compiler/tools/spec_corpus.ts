// ============================================================================
// spec_corpus —— 规范语料（按诊断码组织的正反例）执行脚本，只读
//
// 依据：docs/plan/spec_corpus_plan.md §3。不改编译器、不改规范。
// 语料：tests/spec_corpus/<码>/<ID>.jn，或目录 <ID>/case.jn（同目录 case.jni 按 jenny check 配对）。
// 豁免：tests/spec_corpus/EXEMPT.md 中“| 码 | N/P | 理由 |”表行，记写不出合法用例的码（须引用计划 §8 的发现编号）。
// 文件头注释：
//   // case: E0207-N1        ID = <码>-<N|P><序号>
//   // spec: core/03 §3.3    规范出处
//   // expect: E0207         期望码集合，逗号分隔；"-" 表示零诊断
//   // mode: run | gap | known
//                            run：须给出且只给出 expect；gap：规则未实现，意外码记误报；
//                            known：已知编译器缺陷（实际结果与规范不符），须带 known 说明，单独计数
//   // known: 缺陷说明      mode 为 known 时必填
//   // milestone: M2         实现该规则的里程碑
//   // vnext: true           可选；以 --allow-vnext 运行，越过 E0109 门禁跑语义
//   // exec: driver <原因>   可选；正例执行门禁豁免——自动驱动合成不出实参（dyn/
//   //                         泛型/外部类型等），注明原因；执行仍跑，跑通则标陈旧
//   // exec: skip <原因>     可选；无可执行内容或设计上不执行（死循环等），注明原因
//   //                       run 模式正例（expect: - 且检查器接受）默认须 jrt 跑通
//   //                       （S2.1b-3 R6-M2：正例“跑不通”算失败）
//
// 运行：node tools/spec_corpus.ts               逐条进程内执行，打印汇总
//       node tools/spec_corpus.ts --verbose     另打印逐条结果表
//       node tools/spec_corpus.ts --strict      覆盖缺失也算失败（T5 起由 regress 使用）
//       node tools/spec_corpus.ts --only=<列表> 仅运行匹配的语料（逗号分隔，可重复传参）：
//                                               纯码（如 E0322）匹配该码全部用例；码+类（如 E0322-P）匹配前缀；
//                                               具体 ID（如 E0322-P4）精确匹配（末尾带 * 做前缀匹配）；
//                                               自动跳过全量覆盖率检查（标注“部分运行，非门禁结论”），未命中任何用例返回退出码 2
//       node tools/spec_corpus.ts --self-test   判定逻辑的锁定测试
//       node tools/spec_corpus.ts --cross-check 进程内顺序 / 进程内倒序 / 进程内固定种子随机排列（3 个种子）
//                                               各跑一遍，逐条比对退出码与诊断码，任何差异即失败（回归提速切片
//                                               §3.1 等价性验收）。进程内连续检查的干净状态由
//                                               `src/state_reset.ts` 的统一复位保证（T-20261114-compiler-state-reset），
//                                               所以平常**不再逐条起进程**
//       node tools/spec_corpus.ts --cross-check --with-cli
//                                               另加逐条起进程一遍（CLI --ai-json 真实路径，标准答案）：
//                                               合入 develop 前、里程碑复验、以及改了复位 / 登记表之后跑。
//                                               逐条起进程并发跑：并发数默认 os.availableParallelism()，可用
//                                               `--jobs=N` 或环境变量 JENNY_XCHECK_JOBS=N 覆盖（命令行优先；
//                                               1 = 串行）。每条语料仍是独立的 CLI 进程，结果按语料原顺序归位；
//                                               进程内各遍保持串行
//                                               `--dump=<文件>`：另把“语料 ID → 各遍的键”逐行写成 JSON
//                                               （fwd / rev / perm 各种子 / cli），供改前 / 改后逐条比对
// 退出码：run 失败、gap 误报、元数据错误，或 --strict 下覆盖缺失，即为 1。
// ============================================================================

import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { checkFile, loadFile, siblingPath, type FrontendResult } from "../src/check_file.ts";
import { collectDecls, dependencyInputs, drive, load, type TestOutcome } from "../src/backend/js/run.ts";
import { unitOutcome } from "../src/backend/js/corpus.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..");
const repo = join(compilerDir, "..");
const corpusDir = join(compilerDir, "tests", "spec_corpus");
const registryPath = join(repo, "docs", "design", "specs", "reference", "15_diagnostics_registry.md");
const exemptPath = join(corpusDir, "EXEMPT.md");
/** Node 编译缓存目录（与 regress.ts 同一处，.jenny-cache/ 已在 .gitignore） */
const compileCacheDir = join(compilerDir, ".jenny-cache", "node-compile");

/** 逐条起进程那一遍的子进程环境：默认继承 Node 编译缓存，省掉每个进程重新编译 TS 源（实测单进程约 0.77s → 0.31s）；
 *  调用方已设置 NODE_COMPILE_CACHE（含空串，即显式关闭）时以其值为准。直接跑本脚本（不经 regress）时同样生效。 */
export function cliEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...base, NODE_COMPILE_CACHE: base.NODE_COMPILE_CACHE ?? compileCacheDir };
}

type Mode = "run" | "gap" | "known";

interface Case {
  readonly id: string;
  readonly code: string;
  readonly kind: "N" | "P";
  readonly file: string;
  readonly spec: string;
  readonly expect: readonly string[];
  readonly mode: Mode;
  readonly milestone: string;
  readonly vnext: boolean;
  readonly known: string;
  /** `// exec:` 头注——`driver <原因>` 或 `skip <原因>`；null = 正例默认须执行干净 */
  readonly exec: string | null;
}

export interface Verdict {
  readonly ok: boolean;
  readonly label: string;
  readonly hit: boolean;
}

// ---------------------------------------------------------------------------
// 判定
// ---------------------------------------------------------------------------

/** run 须集合相等；gap 只要求没有意外码，命中全部期望时提示可升 run。 */
export function judge(mode: Mode, expect: readonly string[], actual: readonly string[]): Verdict {
  const unexpected = actual.filter((c) => !expect.includes(c));
  const missing = expect.filter((c) => !actual.includes(c));
  if (mode === "run") {
    if (unexpected.length === 0 && missing.length === 0) return { ok: true, label: "✅ 通过", hit: true };
    const parts = [
      missing.length > 0 ? `缺 ${missing.join(", ")}` : "",
      unexpected.length > 0 ? `多 ${unexpected.join(", ")}` : "",
    ].filter((x) => x !== "");
    return { ok: false, label: `❌ 失败（${parts.join("；")}）`, hit: false };
  }
  if (mode === "known") {
    if (unexpected.length === 0 && missing.length === 0) return { ok: true, label: "⚠️ 缺陷已修复，可改为 run", hit: true };
    return { ok: true, label: "◆ 已知缺陷", hit: false };
  }
  if (unexpected.length > 0) return { ok: false, label: `❌ 现行误报（意外码 ${unexpected.join(", ")}）`, hit: false };
  if (expect.length > 0 && missing.length === 0) return { ok: true, label: "⚠️ 已命中，可升为 run", hit: true };
  return { ok: true, label: expect.length === 0 ? "◐ 零诊断（规则未实现）" : "◐ 漏报（规则未实现）", hit: false };
}

/** 解析 --only=<列表> / --only <列表> 参数（支持逗号分隔与多次出现）。 */
export function parseOnlyTokens(argv: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    let raw: string | null = null;
    if (a.startsWith("--only=")) raw = a.slice("--only=".length);
    else if (a === "--only" && i + 1 < argv.length) {
      raw = argv[i + 1]!;
      i += 1;
    }
    if (raw !== null) {
      for (const tok of raw.split(",")) {
        const t = tok.trim();
        if (t !== "") out.push(t);
      }
    }
  }
  return out;
}

/** 判定单条语料是否命中 --only 过滤列表：纯码按 code 匹配、码+N/P 按前缀匹配、具体 ID 精确匹配（末尾 * 做前缀匹配）。 */
export function matchesOnly(c: Pick<Case, "id" | "code">, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  for (const tok of tokens) {
    if (/^[EW]\d{4}$/.test(tok)) {
      if (c.code === tok) return true;
    } else if (/^[EW]\d{4}-[NP]$/.test(tok)) {
      if (c.id.startsWith(tok)) return true;
    } else if (tok.endsWith("*")) {
      if (c.id.startsWith(tok.slice(0, -1))) return true;
    } else if (c.id === tok) {
      return true;
    }
  }
  return false;
}

function selfTest(): number {
  const cases: [Mode, string[], string[], boolean][] = [
    ["run", ["E0201"], ["E0201"], true],
    ["run", ["E0201"], [], false],
    ["run", [], ["E0106"], false],
    ["run", ["E0201"], ["E0201", "E0106"], false],
    ["gap", ["E0207"], [], true],
    ["gap", ["E0207"], ["E0106"], false],
    ["gap", [], ["E0106"], false],
    ["gap", ["E0207"], ["E0207"], true],
    ["known", ["E0501"], ["E0105"], true],
  ];
  let failed = 0;
  for (const [mode, expect, actual, ok] of cases) {
    const v = judge(mode, expect, actual);
    if (v.ok !== ok) {
      failed += 1;
      console.log(`❌ judge(${mode}, [${expect}], [${actual}]) 应为 ${ok}，实为 ${v.ok}`);
    }
  }
  const bad = parseHeader("// case: E0201-N1\n// expect: E0201\n// mode: maybe\n", "x.jn");
  if (typeof bad !== "string") {
    failed += 1;
    console.log("❌ 非法 mode 未被拒绝");
  }
  const onlyCases: [Pick<Case, "id" | "code">, string[], boolean][] = [
    [{ id: "E0322-P4", code: "E0322" }, ["E0322"], true],
    [{ id: "E0322-P4", code: "E0322" }, ["E0329"], false],
    [{ id: "E0322-P4", code: "E0322" }, ["E0322-P"], true],
    [{ id: "E0322-N1", code: "E0322" }, ["E0322-P"], false],
    [{ id: "E0322-P4", code: "E0322" }, ["E0322-P4"], true],
    [{ id: "E0322-P40", code: "E0322" }, ["E0322-P4"], false],
    [{ id: "E0322-P40", code: "E0322" }, ["E0322-P4*"], true],
  ];
  for (const [c, toks, want] of onlyCases) {
    const got = matchesOnly(c, toks);
    if (got !== want) {
      failed += 1;
      console.log(`❌ matchesOnly(${c.id}, [${toks}]) 应为 ${want}，实为 ${got}`);
    }
  }
  const parsedOnly = parseOnlyTokens(["--only=E0322,E0329-P3", "--only", "W0306-N"]);
  if (parsedOnly.join("|") !== "E0322|E0329-P3|W0306-N") {
    failed += 1;
    console.log(`❌ parseOnlyTokens 实得 ${parsedOnly.join("|")}`);
  }
  // 逐条起进程的子进程默认继承 Node 编译缓存（与 regress 同目录）；调用方已设置时以其值为准（T-20261130-xcheck-compile-cache）
  if (cliEnv({ PATH: "/x" }).NODE_COMPILE_CACHE !== compileCacheDir || cliEnv({ PATH: "/x" }).PATH !== "/x") {
    failed += 1;
    console.log(`❌ cliEnv 未给子进程默认设置 NODE_COMPILE_CACHE=${compileCacheDir}`);
  }
  if (cliEnv({ NODE_COMPILE_CACHE: "/u" }).NODE_COMPILE_CACHE !== "/u") {
    failed += 1;
    console.log("❌ cliEnv 覆盖了调用方已设置的 NODE_COMPILE_CACHE");
  }
  console.log(failed === 0 ? `self-test：${cases.length + onlyCases.length + 4} 项全部通过。` : `self-test：${failed} 项失败。`);
  return failed === 0 ? 0 : 1;
}

// ---------------------------------------------------------------------------
// 语料读取
// ---------------------------------------------------------------------------

/** 返回用例，或错误说明。 */
function parseHeader(src: string, file: string): Case | string {
  const meta = new Map<string, string>();
  for (const line of src.split(/\r?\n/)) {
    const m = /^\/\/\s*(case|spec|expect|mode|milestone|vnext|known|exec):\s*(.*?)\s*$/.exec(line);
    if (m !== null) meta.set(m[1] ?? "", m[2] ?? "");
    else if (line.trim() !== "" && !line.startsWith("//")) break;
  }
  const id = meta.get("case");
  if (id === undefined) return `${file}：缺 case`;
  const m = /^([EW]\d{4})-([NP])\d+$/.exec(id);
  if (m === null) return `${file}：ID ${id} 不合 <码>-<N|P><序号>`;
  const mode = meta.get("mode");
  if (mode !== "run" && mode !== "gap" && mode !== "known") return `${file}：mode 缺失或非法`;
  const known = meta.get("known") ?? "";
  if (mode === "known" && known === "") return `${file}：mode 为 known 时须写 known 说明`;
  const rawExpect = meta.get("expect");
  if (rawExpect === undefined) return `${file}：缺 expect`;
  const spec = meta.get("spec");
  if (spec === undefined || spec === "") return `${file}：缺 spec`;
  const milestone = meta.get("milestone");
  if (milestone === undefined || milestone === "") return `${file}：缺 milestone`;
  const expect = rawExpect === "-" ? [] : rawExpect.split(",").map((x) => x.trim());
  const kind = (m[2] ?? "N") as "N" | "P";
  if (kind === "N" && expect.length === 0) return `${file}：反例 ${id} 的 expect 不能为空`;
  const execRaw = meta.get("exec");
  if (execRaw !== undefined && !/^(driver|skip)\s+\S/.test(execRaw)) {
    return `${file}：exec 须为 'driver <原因>' 或 'skip <原因>'`;
  }
  return {
    id,
    code: m[1] ?? "",
    kind,
    file,
    spec,
    expect,
    mode,
    milestone,
    vnext: meta.get("vnext") === "true",
    known,
    exec: execRaw ?? null,
  };
}

function caseFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      const main = join(p, "case.jn");
      if (existsSync(main)) out.push(main);
      else out.push(...caseFiles(p));
    } else if (name.endsWith(".jn")) {
      out.push(p);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 执行
// ---------------------------------------------------------------------------

function short(code: string): string {
  const m = /^(E\d{4}|W\d{4})/.exec(code);
  return m === null ? code : (m[1] ?? code);
}

interface CliJson {
  readonly fenceDiagnostics: readonly unknown[];
  readonly segments: readonly { readonly diagnostics: readonly { readonly code: string }[] }[];
  readonly pairedDiagnostics: readonly { readonly code: string }[];
}

interface Probe {
  readonly codes: readonly string[];
  readonly exit: number;
  readonly result?: FrontendResult;
}

/** 进程内检查（与 jenny check 同一内核 check_file.ts）：取段诊断、配对诊断与
 *  围栏诊断（记为 E0105）的短码 + 等价退出码（errors > 0）。单条抛异常记为该条
 *  实际码 `<内部异常：…>`，沿用 `<CLI 输出无法解析>` 的判定路径，整轮继续。 */
function probe(c: Case, keepResult = false): Probe {
  try {
    // 语料路径按 compilerDir 解析——进程内没有 spawnSync cwd 兜底
    const r = checkFile(join(compilerDir, c.file), c.vnext);
    const codes: string[] = [];
    if (r.current.fenceDiags.length > 0) codes.push("E0105");
    for (const s of r.current.segs) for (const d of s.diagnostics) if (d.code !== null) codes.push(short(d.code));
    for (const p of r.paired) if (p.diag.code !== null) codes.push(short(p.diag.code));
    return keepResult ? { codes: [...new Set(codes)], exit: r.errors > 0 ? 1 : 0, result: r } : { codes: [...new Set(codes)], exit: r.errors > 0 ? 1 : 0 };
  } catch (e) {
    return { codes: [`<内部异常：${((e as Error).message ?? `${e}`).split("\n")[0] ?? ""}>`], exit: 1 };
  }
}

// ---------------------------------------------------------------------------
// 正例执行门禁（R6-M2）：run 模式正例须 jrt 真正跑通，跑不通算失败。
// 豁免：`// exec: driver <原因>`（驱动合成不出实参）/ `// exec: skip <原因>`。
// ---------------------------------------------------------------------------

/** 驱动实参合成失败的 unrunnable 明细样式（run.ts drive/NoDriver）——非语言缺陷 */
const DRIVER_LIMIT = /构造不出实参|泛型函数|未生成/;

interface ExecVerdict {
  readonly kind: "clean" | "driver" | "noentry" | "fail" | "skip";
  readonly detail: string;
}

function execRun(c: Case, prechecked?: FrontendResult): ExecVerdict {
  if (c.exec !== null && c.exec.startsWith("skip")) return { kind: "skip", detail: c.exec };
  let ld;
  try {
    const r = prechecked ?? checkFile(join(compilerDir, c.file), c.vnext);
    const asts = r.current.segs.map((s) => ({ file: s.ast.span.file, ast: s.ast, fenceKind: s.segment.fenceKind }));
    // 同目录同茎的配对文件并入同一 VM（与 `jenny run` 的装载一致，台账 D65）：蓝图里声明的错误类型等只在 .jni 里
    const sib = siblingPath(join(compilerDir, c.file));
    if (sib !== null && existsSync(sib)) {
      for (const s of loadFile(sib, c.vnext).segs) asts.push({ file: s.ast.span.file, ast: s.ast, fenceKind: s.segment.fenceKind });
    }
    // 带依赖包的单元与 `jenny run` 同样装载依赖模块和包图（台账 D60）
    const dep = dependencyInputs(join(compilerDir, c.file), asts.map((x) => x.file));
    ld = load([...asts, ...dep.extra], 50_000, dep.pkg);
    const d = collectDecls(asts.map((a) => a.ast));
    if (d.fns.size === 0) return { kind: "noentry", detail: "无自由函数入口" };
    const outs: TestOutcome[] = [];
    for (const decl of d.fns.values()) for (let v = 0; v < 4; v++) outs.push(drive(ld, decl, d, v));
    if (unitOutcome(outs) === "clean") return { kind: "clean", detail: "" };
    const real = outs.filter((o) => o.kind !== "pass" && !(o.kind === "unrunnable" && DRIVER_LIMIT.test(o.detail)));
    if (real.length === 0) {
      return { kind: "driver", detail: outs.find((o) => o.kind !== "pass")?.detail ?? "" };
    }
    return { kind: "fail", detail: real.map((o) => `${o.name}:${o.kind} ${o.detail}`).slice(0, 3).join(" | ") };
  } catch (e) {
    return { kind: "fail", detail: `装载异常：${(e as Error).message}` };
  }
}

/** run 正例执行结论并入判定：返回 null = 不执行（反例/gap/known/未接受） */
function execLabel(c: Case, prechecked?: FrontendResult): { ok: boolean; label: string } | null {
  if (c.kind !== "P") return null;
  const v = execRun(c, prechecked);
  switch (v.kind) {
    case "clean":
      if (c.exec !== null) return { ok: false, label: `❌ 执行豁免标注陈旧（实跑干净，请删 // exec:）` };
      return { ok: true, label: "✅ 通过" };
    case "driver":
      if (c.exec?.startsWith("driver")) return { ok: true, label: `◐ 驱动豁免（${v.detail.slice(0, 60)}）` };
      return { ok: false, label: `❌ 驱动合成不出实参（${v.detail.slice(0, 60)}）——扩驱动或标 // exec: driver` };
    case "noentry":
      if (c.exec?.startsWith("skip")) return { ok: true, label: "◐ 执行豁免（skip）" };
      return { ok: false, label: "❌ 无可执行入口——补入口函数或标 // exec: skip" };
    case "skip":
      return { ok: true, label: "◐ 执行豁免（skip）" };
    default:
      return { ok: false, label: `❌ 接受但跑不通：${v.detail.slice(0, 100)}` };
  }
}

/** 一条语料的 CLI 进程结果（stdout 整段、退出状态、起不来 / 被信号杀掉的原因） */
interface CliRun { readonly stdout: string; readonly stderr: string; readonly status: number | null; readonly fail: string | null }

/** 起一个 `node src/jenny.ts check <file> --ai-json` 进程并等它结束；起不来（`error`）、被信号杀掉都落成 `fail`，不抛 */
function runCli(c: Case): Promise<CliRun> {
  const args = ["src/jenny.ts", "check", c.file, "--ai-json"];
  if (c.vnext) args.push("--allow-vnext");
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const done = (r: CliRun): void => { if (!settled) { settled = true; resolve(r); } };
    let child;
    try {
      child = spawn(process.execPath, args, { cwd: compilerDir, stdio: ["ignore", "pipe", "pipe"], env: cliEnv(process.env) });
    } catch (e) {
      done({ stdout, stderr, status: null, fail: `起不来：${(e as Error).message}` });
      return;
    }
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => { stdout += d; });
    child.stderr.on("data", (d: string) => { stderr += d; });
    child.on("error", (e) => done({ stdout, stderr, status: null, fail: `起不来：${e.message}` }));
    child.on("close", (code, signal) => done({ stdout, stderr, status: code, fail: signal !== null ? `被信号 ${signal} 杀掉` : null }));
  });
}

/** CLI 进程的结果 → 诊断码集合与退出码（cross-check 第三腿的键） */
function cliProbe(r: CliRun): Probe {
  if (r.fail !== null) return { codes: [`<CLI 子进程${r.fail}>`], exit: r.status ?? 1 };
  let json: CliJson;
  try {
    json = JSON.parse(r.stdout) as CliJson;
  } catch {
    return { codes: [`<CLI 输出无法解析：${r.stderr.split("\n")[0] ?? ""}>`], exit: r.status ?? 1 };
  }
  const codes: string[] = [];
  if (json.fenceDiagnostics.length > 0) codes.push("E0105");
  for (const s of json.segments) for (const d of s.diagnostics) codes.push(short(d.code));
  for (const d of json.pairedDiagnostics) codes.push(short(d.code));
  return { codes: [...new Set(codes)], exit: r.status ?? 1 };
}

/** 逐条起进程（cross-check 第三腿）：CLI --ai-json 真实路径；`jobs` 个进程并发，结果按 `cases` 原顺序归位。
 *  结束前核对：每个槽位都有结果（没有“没跑但也没报”的条目）。 */
async function probeCliAll(cases: readonly Case[], jobs: number): Promise<Probe[]> {
  const out: (Probe | undefined)[] = new Array(cases.length).fill(undefined);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next;
      next += 1;
      if (i >= cases.length) return;
      out[i] = cliProbe(await runCli(cases[i]!));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, cases.length)) }, () => worker()));
  const missing = out.flatMap((p, i) => (p === undefined ? [cases[i]!.id] : []));
  if (missing.length > 0) throw new Error(`内部错误：${missing.length} 条语料的 CLI 进程没有结果（${missing.slice(0, 3).join("、")}…）`);
  return out as Probe[];
}

/** 并发数：`--jobs=N` > 环境变量 JENNY_XCHECK_JOBS > os.availableParallelism()；非正整数报错退出 */
function crossJobs(argv: readonly string[]): number {
  const raw = argv.find((a) => a.startsWith("--jobs="))?.slice("--jobs=".length) ?? process.env.JENNY_XCHECK_JOBS;
  if (raw === undefined || raw === "") return availableParallelism();
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    console.error(`并发数须是正整数：${raw}`);
    process.exit(2);
  }
  return n;
}

function registryCodes(): Map<string, string> {
  const text = readFileSync(registryPath, "utf8");
  const out = new Map<string, string>();
  for (const m of text.matchAll(/^\| `([EW]\d{4})` \| `[^`]+` \| [EW] \| ([^|]+?) \|/gm)) {
    out.set(m[1] ?? "", (m[2] ?? "").trim());
  }
  return out;
}

/** 豁免表：码 → 豁免的种类（N / P）与理由。 */
function exemptions(): Map<string, { kinds: Set<string>; why: string }> {
  const out = new Map<string, { kinds: Set<string>; why: string }>();
  if (!existsSync(exemptPath)) return out;
  for (const m of readFileSync(exemptPath, "utf8").matchAll(/^\| `([EW]\d{4})` \| ([NP]+) \| (.+?) \|$/gm)) {
    out.set(m[1] ?? "", { kinds: new Set((m[2] ?? "").split("")), why: m[3] ?? "" });
  }
  return out;
}

/** 随机排列用的固定种子（须固定：交叉校验的结果要可复现；换种子要同步改文档与日志） */
export const CROSS_PERM_SEEDS: readonly number[] = [20261114, 20260901, 7];

/** mulberry32：小而确定的伪随机数发生器（同一种子在任何机器上给出同一排列） */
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

/** 0..n-1 的确定性随机排列（Fisher–Yates）：`order[k]` = 第 k 个被检查的语料下标 */
export function seededOrder(n: number, seed: number): number[] {
  const rnd = mulberry32(seed);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** --cross-check --fast 用的 CLI 壳层代表抽样（最多 16 条）：确定性覆盖正例/反例、单文件/配对目录、vnext、警告码与错误码，守住 jenny.ts 参数与 --ai-json 外壳等价性 */
function pickCliSampleIndices(cases: readonly Case[], limit = 16): number[] {
  const picked: number[] = [];
  const used = new Set<number>();
  const addWhere = (pred: (c: Case) => boolean, max: number): void => {
    let n = 0;
    for (let i = 0; i < cases.length && n < max && picked.length < limit; i += 1) {
      if (used.has(i)) continue;
      if (pred(cases[i]!)) {
        used.add(i);
        picked.push(i);
        n += 1;
      }
    }
  };
  addWhere((c) => c.file.endsWith("/case.jn") && c.kind === "P", 3);
  addWhere((c) => c.file.endsWith("/case.jn") && c.kind === "N", 3);
  addWhere((c) => c.vnext && c.kind === "P", 2);
  addWhere((c) => c.vnext && c.kind === "N", 2);
  addWhere((c) => c.code.startsWith("W") && c.kind === "N", 2);
  addWhere((c) => c.mode === "run" && c.kind === "P" && !c.file.endsWith("/case.jn"), 2);
  addWhere((c) => c.mode === "run" && c.kind === "N" && !c.file.endsWith("/case.jn"), 2);
  // 若不足 limit，再按步长确定性补齐
  if (picked.length < Math.min(limit, cases.length)) {
    const step = Math.max(1, Math.floor(cases.length / limit));
    for (let i = 0; i < cases.length && picked.length < limit; i += step) {
      if (!used.has(i)) {
        used.add(i);
        picked.push(i);
      }
    }
  }
  return picked.sort((a, b) => a - b);
}

/** --cross-check：
 *  - 默认（full）：进程内顺序 / 倒序 / 3 个固定种子随机排列共 5 遍，逐条比对；
 *  - `--fast`（单次验收降频，2026-12-02 拍板）：进程内顺序 + 1 个固定随机种子（20261114）共 2 遍，另抽 ~16 条代表语料跑真实 CLI `--ai-json` 壳层比对；
 *  - `--with-cli`（波次出口 / 敏感入口改动）：在 5 遍进程内之外再加全量逐条起进程一遍。
 *  进程内各遍之间不手工清状态：状态隔离靠 `checkFile` 开头的 `resetCompilerState()`，这里查的就是它有没有漏。 */
async function crossCheck(cases: readonly Case[], mode: "full" | "fast" | "with-cli", jobs: number, dumpPath: string | null): Promise<number> {
  const t0 = performance.now();
  const key = (v: Probe): string => `${v.exit}|${[...v.codes].sort().join(",")}`;
  // 各遍的键，下标统一按语料原顺序归位
  const legs: { readonly name: string; readonly keys: string[] }[] = [];
  legs.push({ name: "顺序", keys: cases.map((c) => key(probe(c))) });
  if (mode === "fast") {
    const seed = CROSS_PERM_SEEDS[0]!;
    const keys: string[] = new Array(cases.length);
    for (const i of seededOrder(cases.length, seed)) keys[i] = key(probe(cases[i]!));
    legs.push({ name: `随机#${seed}`, keys });
  } else {
    {
      const keys: string[] = new Array(cases.length);
      for (let i = cases.length - 1; i >= 0; i -= 1) keys[i] = key(probe(cases[i]!));
      legs.push({ name: "倒序", keys });
    }
    for (const seed of CROSS_PERM_SEEDS) {
      const keys: string[] = new Array(cases.length);
      for (const i of seededOrder(cases.length, seed)) keys[i] = key(probe(cases[i]!));
      legs.push({ name: `随机#${seed}`, keys });
    }
    if (mode === "with-cli") legs.push({ name: "逐条起进程", keys: (await probeCliAll(cases, jobs)).map(key) });
  }
  const diffs: string[] = [];
  for (let i = 0; i < cases.length; i += 1) {
    const ref = legs[0]!.keys[i]!;
    if (legs.some((l) => l.keys[i] !== ref)) {
      diffs.push(`${cases[i]!.id}：${legs.map((l) => `${l.name} ${l.keys[i]}`).join(" / ")}`);
    }
  }
  let cliSampleCount = 0;
  if (mode === "fast") {
    const sampleIdx = pickCliSampleIndices(cases);
    cliSampleCount = sampleIdx.length;
    const sampleProbes = await probeCliAll(sampleIdx.map((i) => cases[i]!), jobs);
    for (let k = 0; k < sampleIdx.length; k += 1) {
      const idx = sampleIdx[k]!;
      const got = key(sampleProbes[k]!);
      const ref = legs[0]!.keys[idx]!;
      if (got !== ref) diffs.push(`${cases[idx]!.id}：顺序 ${ref} / CLI壳抽检 ${got}`);
    }
  }
  if (dumpPath !== null) {
    const field = (name: string): string => (name === "顺序" ? "fwd" : name === "倒序" ? "rev" : name === "逐条起进程" ? "cli" : `perm${name.slice("随机#".length)}`);
    const lines = cases.map((c, i) => JSON.stringify({ id: c.id, ...Object.fromEntries(legs.map((l) => [field(l.name), l.keys[i]])) }));
    writeFileSync(dumpPath, `${lines.join("\n")}\n`);
  }
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  const names = legs.map((l) => l.name).join(" / ");
  if (diffs.length === 0) {
    if (mode === "fast") {
      console.log(`cross-check：${cases.length} 条 × ${legs.length} 遍（${names}）+ CLI 壳抽检 ${cliSampleCount} 条差异 0，耗时 ${secs} 秒。并发 ${jobs}。`);
    } else {
      console.log(
        `cross-check：${cases.length} 条 × ${legs.length} 遍（${names}）差异 0，耗时 ${secs} 秒。` +
          (mode === "with-cli" ? `含逐条起进程，并发 ${jobs}。` : "不含逐条起进程（加 --with-cli 才跑）。"),
      );
    }
    return 0;
  }
  console.log(`cross-check：${diffs.length} 条差异（退出码|诊断码，各遍逐条比对，参照为顺序一遍）：`);
  for (const d of diffs) console.log(`  ${d}`);
  return 1;
}

async function main(argv: readonly string[]): Promise<number> {
  if (argv.includes("--self-test")) return selfTest();
  const verbose = argv.includes("--verbose");
  const strict = argv.includes("--strict");
  const xcheck = argv.includes("--cross-check");
  const withCli = argv.includes("--with-cli");
  const fast = argv.includes("--fast");
  const onlyTokens = parseOnlyTokens(argv);
  const partialOnly = onlyTokens.length > 0;
  if (withCli && !xcheck) {
    console.error("--with-cli 只能与 --cross-check 一起用");
    return 2;
  }
  if (fast && !xcheck) {
    console.error("--fast 只能与 --cross-check 一起用");
    return 2;
  }
  if (fast && withCli) {
    console.error("--fast 与 --with-cli 不能同时使用");
    return 2;
  }
  if (partialOnly && xcheck) {
    console.error("--only 不能与 --cross-check 混用（交叉校验须跑全量语料）");
    return 2;
  }

  const errors: string[] = [];
  const allCases: Case[] = [];
  const seen = new Set<string>();
  for (const f of caseFiles(corpusDir)) {
    const rel = relative(compilerDir, f);
    const parsed = parseHeader(readFileSync(f, "utf8"), rel);
    if (typeof parsed === "string") {
      errors.push(parsed);
      continue;
    }
    if (seen.has(parsed.id)) errors.push(`${rel}：ID ${parsed.id} 重复`);
    seen.add(parsed.id);
    const dirCode = basename(dirname(basename(f) === "case.jn" ? dirname(f) : f));
    if (dirCode !== parsed.code) errors.push(`${rel}：放在 ${dirCode}/ 下，但 ID 属于 ${parsed.code}`);
    allCases.push({ ...parsed, file: rel });
  }
  const cases = partialOnly ? allCases.filter((c) => matchesOnly(c, onlyTokens)) : allCases;
  if (partialOnly && cases.length === 0) {
    console.error(`--only=${onlyTokens.join(",")} 未命中任何语料（请检查码号或用例 ID 拼写）`);
    return 2;
  }

  if (xcheck) {
    for (const e of errors) console.log(`❌ ${e}`);
    const mode = fast ? "fast" : withCli ? "with-cli" : "full";
    const rc = await crossCheck(cases, mode, crossJobs(argv), argv.find((a) => a.startsWith("--dump="))?.slice("--dump=".length) ?? null);
    return errors.length > 0 ? 1 : rc;
  }

  const rows = ["| ID | 模式 | 里程碑 | 期望 | 实际 | 结果 |", "| :--- | :-: | :-: | :--- | :--- | :--- |"];
  let runPass = 0;
  let runFail = 0;
  let gapFalse = 0;
  let gapHit = 0;
  let gapWait = 0;
  let knownOpen = 0;
  let knownFixed = 0;
  const knownList: string[] = [];
  for (const c of cases) {
    const needExec = c.mode === "run" && c.kind === "P" && !(c.exec !== null && c.exec.startsWith("skip"));
    const pr = probe(c, needExec);
    const actual = [...pr.codes];
    let v = judge(c.mode, c.expect, actual);
    // R6-M2：run 正例须 jrt 真正跑通——判定过码后复用刚检查完的结果进入执行门禁（避免同文件双倍 checkFile）
    if (c.mode === "run" && v.ok) {
      const ev = execLabel(c, pr.result);
      if (ev !== null) v = { ok: ev.ok, label: ev.label, hit: ev.ok };
    }
    if (c.mode === "run") {
      if (v.ok) runPass += 1;
      else runFail += 1;
    } else if (c.mode === "known") {
      if (v.hit) knownFixed += 1;
      else knownOpen += 1;
      knownList.push(`- ${c.id}：${c.known}${v.hit ? "（已修复，可改为 run）" : ""}`);
    } else if (!v.ok) gapFalse += 1;
    else if (v.hit) gapHit += 1;
    else gapWait += 1;
    if (verbose || !v.ok || (c.mode === "known" && v.hit)) {
      const show = (xs: readonly string[]) => (xs.length === 0 ? "-" : xs.join(", "));
      rows.push(`| ${c.id} | ${c.mode} | ${c.milestone} | ${show(c.expect)} | ${show(actual)} | ${v.label} |`);
    }
  }
  if (rows.length > 2) console.log(rows.join("\n") + "\n");

  if (partialOnly) {
    for (const e of errors) console.log(`❌ ${e}`);
    console.log(
      `部分运行（--only=${onlyTokens.join(",")}，跳过覆盖率检查，非门禁结论）：命中 ${cases.length} / ${allCases.length} 条；` +
        `run ${runPass}/${runPass + runFail} 通过；` +
        `gap ${gapWait + gapHit + gapFalse} 条（待实现 ${gapWait}，已命中 ${gapHit}，误报 ${gapFalse}）；` +
        `known ${knownOpen + knownFixed} 条（未修 ${knownOpen}，已修 ${knownFixed}）。`,
    );
    const failed = runFail > 0 || gapFalse > 0 || errors.length > 0;
    return failed ? 1 : 0;
  }

  // 覆盖：现行 / vnext 码各需一条 N、一条 P
  const reg = registryCodes();
  const missing: string[] = [];
  const exempted: string[] = [];
  const ex = exemptions();
  let required = 0;
  for (const [code, status] of reg) {
    if (status !== "现行" && status !== "vnext") continue;
    required += 1;
    const kinds = new Set(cases.filter((c) => c.code === code).map((c) => c.kind));
    const waived = ex.get(code);
    const lack = (["N", "P"] as const).filter((k) => !kinds.has(k) && !(waived?.kinds.has(k) ?? false));
    if (lack.length > 0) missing.push(`${code}(${lack.join("")})`);
    if (waived !== undefined) exempted.push(`- ${code} 豁免 ${[...waived.kinds].join("")}：${waived.why}`);
  }
  for (const [code, w] of ex) {
    for (const k of w.kinds) {
      if (cases.some((c) => c.code === code && c.kind === k)) errors.push(`EXEMPT.md：${code} 已有 ${k} 用例，豁免应删除`);
    }
  }
  for (const c of cases) {
    const st = reg.get(c.code);
    if (st === undefined) errors.push(`${c.file}：${c.code} 未在 next/08 登记`);
    else if (st === "退役") errors.push(`${c.file}：${c.code} 已退役`);
  }

  if (knownList.length > 0) console.log(`已知缺陷：\n${knownList.join("\n")}\n`);
  if (exempted.length > 0) console.log(`豁免：\n${exempted.join("\n")}\n`);
  for (const e of errors) console.log(`❌ ${e}`);
  const covered = required - missing.length;
  console.log(`覆盖：${covered} / ${required} 码具备正反例${missing.length > 0 ? `；缺：${missing.join(" ")}` : ""}`);
  console.log(
    `共 ${cases.length} 条：run ${runPass}/${runPass + runFail} 通过；` +
      `gap ${gapWait + gapHit + gapFalse} 条（待实现 ${gapWait}，已命中 ${gapHit}，误报 ${gapFalse}）；` +
      `known ${knownOpen + knownFixed} 条（未修 ${knownOpen}，已修 ${knownFixed}）。`,
  );
  const failed = runFail > 0 || gapFalse > 0 || errors.length > 0 || (strict && missing.length > 0);
  return failed ? 1 : 0;
}

process.exit(await main(process.argv.slice(2)));
