// ============================================================================
// ref_exec —— M2b-1 参考执行差分统计（R5），只读
//
// 依据：docs/plan/archive/m2b_reference_execution_plan.md §3.2。对规范语料、35 号语料与 seed_10
// 逐单元取现行检查器的结论（有无错误级诊断），逐函数用参考执行运行（零参函数直接调用，
// 其余自动驱动；另跑蓝图测试），按差分矩阵归类：
//   接受 ∧ 无违例         一致
//   接受 ∧ 违例 / 泄漏    内存健全性缺陷（须为 0）；若单元是“规则尚未实现”的反例（gap N），记为已知缺口
//   接受 ∧ illtyped       类型健全性缺陷（须为 0，2026-10-30 验收 M6 单列）
//   拒绝 ∧ 违例 / 泄漏    一致（拒绝有据）；拒绝 ∧ illtyped 单列（类型层有据，
//                          不计入内存规则的拒绝有据数与误拒率分母，第四轮验收 m-4-1）
//   拒绝 ∧ 无违例         疑似误拒（一次执行只覆盖一条路径）
// 单元的执行结论（unitOutcome）：任一运行违例或泄漏为“有违例”；任一运行 illtyped 为
// “illtyped”；否则每个函数与测试都至少有一次运行为 pass 才算“干净”；其余（不可执行、
// 超时、故障、测试失败或 ? 传出错误、无任何运行）为“未验证”，单列，不计入接受且干净、
// 疑似误拒及误拒率分母（2026-10-29 独立复验 M1）。
// 另记：vnext（门禁拦下，不执行）。
//
// 运行：node tools/ref_exec.ts [--verbose] [--neg]
// --neg（S2.2-4 第 4 项）：句柄 / 围栏 / 借用形态的反例（规范语料 -N 单元与 35 号反例，源码含 handle / rcheck / borrow，被检查器接受或拒绝均绕过检查器送进 jrt）
//   按“jrt 独立捕获了后果”归类：RUNTIME_BORROW_VIOLATION、FENCE_ESCAPE、HandleError.Invalid、DOUBLE_DROP、READ_MOVED、UAF、STALE_REF、illtyped 算捕获；
//   轻微事件（TestOutcome.minor）单列，不算捕获也不算干净；其余（别的故障、无后果、不可执行）逐类列出。
// 退出码：健全性缺陷（内存或类型）非 0 即为 1。
// ============================================================================

import { isBad, checkerVerdict, corpus35, MEMORY_CODES, seed10, specCorpus, type Unit, unitOutcome, type Verdict } from "../src/backend/js/corpus.ts";
import { statSync } from "node:fs";
import { join } from "node:path";
import { collectDecls, dependencyInputs, drive, load, runOne, type TestOutcome, VARIANTS } from "../src/backend/js/run.ts";
import type { ModuleFile } from "../src/frontend/surface_ast.ts";

interface Result {
  readonly unit: Unit;
  readonly verdict: Verdict;
  readonly codes: readonly string[];
  readonly outcomes: readonly TestOutcome[];
}

// ---- 参考执行 --------------------------------------------------------------------

function execute(u: Unit, asts: ModuleFile[], variants = 1): TestOutcome[] {
  const inputs = asts.map((ast) => ({ file: ast.span.file, ast }));
  let ld;
  try {
    // 带依赖包的单元与 `jenny run` 同样装载依赖模块和包图（台账 D60）
    const dep = u.src !== undefined ? dependencyInputs(statSync(u.src).isDirectory() ? join(u.src, "case.jn") : u.src, inputs.map((i) => i.file)) : null;
    ld = load([...inputs, ...(dep?.extra ?? [])], 200_000, dep?.pkg ?? null);
  } catch (e) {
    return [{ name: u.id, kind: "unrunnable", detail: `装载失败：${(e as Error).message}` }];
  }
  const d = collectDecls(asts);
  const out: TestOutcome[] = [];
  for (const decl of d.fns.values()) for (let k = 0; k < variants; k++) out.push(drive(ld, decl, d, k));
  for (const t of ld.tests) out.push(runOne(ld, t.name, t.fn));
  return out;
}


// ---- S2.2-4：反例的运行级归类 -----------------------------------------------------

/** 算 jrt 独立捕获后果的标签（S2.2-4 句柄口径）；不在其中的违例标签单列为“其他违例” */
const CAPTURE_TAGS: ReadonlySet<string> = new Set(["RUNTIME_BORROW_VIOLATION", "FENCE_ESCAPE", "HandleError.Invalid", "DOUBLE_DROP", "READ_MOVED", "UAF", "STALE_REF", "illtyped"]);

/** S2.3-3 Arena 反例捕获标签：涵盖 Arena 失效/借用故障、ArenaError、以及非 ArenaStorable 入域导致的 LEAK 与内存/类型违例 */
const ARENA_CAPTURE_TAGS: ReadonlySet<string> = new Set([
  "ARENA_STALE_ACCESS",
  "RUNTIME_BORROW_VIOLATION",
  "ARENA_SLICE_BAD_LENGTH",
  "ArenaError.Invalid",
  "ArenaError.Borrowed",
  "DOUBLE_DROP",
  "READ_MOVED",
  "UAF",
  "LEAK",
  "illtyped",
]);

type NegClass = "captured" | "otherViolation" | "minorOnly" | "otherFault" | "noConsequence" | "unrunnable";

/** 一个单元所有运行的后果：捕获标签（去重）与其余现象 */
function consequence(outcomes: readonly TestOutcome[], captureTags: ReadonlySet<string> = CAPTURE_TAGS): { cls: NegClass; tags: string[]; note: string } {
  const tags = new Set<string>();
  const other = new Set<string>();
  let minor = 0;
  let unrunnable = 0;
  for (const o of outcomes) {
    minor += o.minor ?? 0;
    if (o.kind === "illtyped") tags.add("illtyped");
    else if (o.kind === "violation" || o.kind === "leak") {
      const m = /^\[([A-Z_]+)\]/.exec(o.detail);
      const t = m?.[1] ?? (o.kind === "leak" ? "LEAK" : "违例");
      (captureTags.has(t) ? tags : other).add(t);
    } else if (o.kind === "fault") {
      const t = o.fault ?? "故障";
      (captureTags.has(t) ? tags : other).add(t);
    } else if (o.kind === "fail" || o.kind === "pass") {
      if (o.detail.includes("HandleError.Invalid") && captureTags.has("HandleError.Invalid")) tags.add("HandleError.Invalid");
      if (o.detail.includes("ArenaError.Invalid") && captureTags.has("ArenaError.Invalid")) tags.add("ArenaError.Invalid");
      if (o.detail.includes("ArenaError.Borrowed") && captureTags.has("ArenaError.Borrowed")) tags.add("ArenaError.Borrowed");
    } else if (o.kind === "unrunnable" || o.kind === "timeout") unrunnable += 1;
  }
  if (tags.size > 0) return { cls: "captured", tags: [...tags].sort(), note: [...other].sort().join("/") };
  if (other.size > 0) {
    const onlyFault = [...other].every((t) => !/^[A-Z_]+$/.test(t) || t === "INDEX_OUT_OF_BOUNDS" || t === "BORROW_COUNT_OVERFLOW");
    return { cls: onlyFault ? "otherFault" : "otherViolation", tags: [], note: [...other].sort().join("/") };
  }
  if (minor > 0) return { cls: "minorOnly", tags: [], note: `轻微事件 ${minor}` };
  // 有非泛型函数跑不了（生成器不支持的构造、超时）：同文件里别的函数通过不能说明反例的后果为零，归“不可执行”
  if (outcomes.length === 0 || unrunnable > 0) return { cls: "unrunnable", tags: [], note: [...new Set(outcomes.filter((o) => o.kind === "unrunnable" || o.kind === "timeout").map((o) => o.detail.replace(/（[^（）]*\.jn:\d+）/, "").replace(/^[^：]*：/, "").slice(0, 30)))].join("/") };
  return { cls: "noConsequence", tags: [], note: "" };
}

/** 句柄 / 围栏 / 借用形态的反例单元：规范语料 -N 单元与 35 号 run 反例（期望里有诊断码），源码里出现 handle / rcheck / borrow */
function isHandleNegative(u: Unit): boolean {
  const base = u.id.split("/").pop()!.replace(/\.jn$/, "");
  const neg = u.corpus === "spec_corpus" ? /-N\d+$/.test(base) : u.corpus === "35 号" ? /-N\d+$/.test(u.id) : false;
  if (!neg) return false;
  return /\bhandle\b|\brcheck\b|\bborrow\b/.test(u.files.map((f) => f.text).join("\n"));
}

/** S2.3-3：Arena 形态的反例单元：规范语料 -N 单元与 35 号反例，源码里出现 arena / BumpArena / ArenaError */
function isArenaNegative(u: Unit): boolean {
  const base = u.id.split("/").pop()!.replace(/\.jn$/, "");
  const neg = u.corpus === "spec_corpus" ? /-N\d+$/.test(base) : u.corpus === "35 号" ? /-N\d+$/.test(u.id) : false;
  if (!neg) return false;
  return /\barena\b|\bBumpArena\b|\bArenaError\b/.test(u.files.map((f) => f.text).join("\n"));
}

function negReport(units: readonly Unit[], full: boolean, mode: "handle" | "arena" = "handle"): number {
  const rows: { id: string; verdict: Verdict; codes: string; c: ReturnType<typeof consequence> }[] = [];
  let gated = 0;
  let parseRej = 0;
  const pred = mode === "arena" ? isArenaNegative : isHandleNegative;
  const captureTags = mode === "arena" ? ARENA_CAPTURE_TAGS : CAPTURE_TAGS;
  for (const u of units) {
    if (!pred(u)) continue;
    const { verdict, codes, asts } = checkerVerdict(u);
    if (verdict !== "accepted" && verdict !== "rejected") {
      if (verdict === "parse") parseRej += 1;
      else gated += 1;
      continue;
    }
    rows.push({ id: u.id, verdict, codes: [...new Set(codes.map((c) => c.slice(0, 5)))].join(","), c: consequence(execute(u, asts, VARIANTS), captureTags) });
  }
  const by = new Map<NegClass, typeof rows>();
  for (const r of rows) by.set(r.c.cls, [...(by.get(r.c.cls) ?? []), r]);
  const name: Record<NegClass, string> = {
    captured: "jrt 独立捕获后果", otherViolation: "其他违例（不在口径内）", minorOnly: "仅轻微事件（不算捕获、不算干净）",
    otherFault: "别的故障（边界检查等，与反例的规则无关）", noConsequence: "无后果（程序跑完且无任何事件）", unrunnable: "不可执行",
  };
  const label = mode === "arena" ? "Arena 形态的反例" : "句柄 / 围栏 / 借用形态的反例";
  const skippedNote = mode === "arena" ? `门禁拦下 ${gated}、解析阶段拒绝 ${parseRej}` : `门禁拦下未执行 ${gated + parseRej}`;
  console.log(`${label}：${rows.length} 个（${skippedNote}）；检查器拒绝 ${rows.filter((r) => r.verdict === "rejected").length}、接受 ${rows.filter((r) => r.verdict === "accepted").length}。`);
  for (const cls of Object.keys(name) as NegClass[]) {
    const g = by.get(cls) ?? [];
    console.log(`  ${name[cls]}：${g.length}`);
    if (cls === "captured") {
      const t = new Map<string, number>();
      for (const r of g) for (const x of r.c.tags) t.set(x, (t.get(x) ?? 0) + 1);
      console.log(`    按标签（一个单元可有多个）：${[...t.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("、")}`);
    }
    if (full || cls !== "captured") for (const r of g) console.log(`    - ${r.id} 检查器=${r.verdict}(${r.codes}) ${r.c.tags.join("+")}${r.c.note !== "" ? ` [${r.c.note}]` : ""}`);
  }
  return mode === "arena" && (by.get("otherViolation")?.length ?? 0) > 0 ? 1 : 0;
}

function main(argv: readonly string[]): number {
  const verbose = argv.includes("--verbose");
  if (argv.includes("--neg-arena")) return negReport([...specCorpus(), ...corpus35()], verbose, "arena");
  if (argv.includes("--neg")) return negReport([...specCorpus(), ...corpus35()], verbose, "handle");
  const units = [...specCorpus(), ...corpus35(), ...seed10()];
  const results: Result[] = [];
  for (const u of units) {
    const { verdict, codes, asts } = checkerVerdict(u);
    const outcomes = verdict === "accepted" || verdict === "rejected" ? execute(u, asts) : [];
    results.push({ unit: u, verdict, codes, outcomes });
  }

  const cell = {
    acceptedClean: 0,
    acceptedUnverified: [] as Result[],
    soundness: [] as Result[],
    typeSoundness: [] as Result[],
    knownGap: [] as Result[],
    rejectedBad: 0,
    rejectedIlltyped: 0,
    rejectedUnverified: [] as Result[],
    suspectedFalseReject: [] as Result[],
    nonMemoryReject: 0,
  };
  const kinds = new Map<string, number>();
  let vnext = 0;
  let parse = 0;
  for (const r of results) {
    if (r.verdict === "vnext") {
      vnext += 1;
      continue;
    }
    if (r.verdict === "parse") {
      parse += 1;
      continue;
    }
    for (const o of r.outcomes) kinds.set(o.kind, (kinds.get(o.kind) ?? 0) + 1);
    const u = unitOutcome(r.outcomes);
    if (r.verdict === "accepted") {
      if (u === "clean") cell.acceptedClean += 1;
      else if (u === "illtyped") cell.typeSoundness.push(r);
      else if (u === "unverified") cell.acceptedUnverified.push(r);
      else if (r.unit.knownGap) cell.knownGap.push(r);
      else cell.soundness.push(r);
    } else if (u === "bad") cell.rejectedBad += 1;
    else if (u === "illtyped") cell.rejectedIlltyped += 1;
    else if (!r.codes.some((c) => MEMORY_CODES.has(c.slice(0, 5)))) cell.nonMemoryReject += 1;
    else if (u === "unverified") cell.rejectedUnverified.push(r);
    else cell.suspectedFalseReject.push(r);
  }

  const show = (r: Result): string => {
    const bad = r.outcomes.filter((o) => o.kind !== "pass").map((o) => `${o.name}:${o.kind}`).join(" ");
    const res = bad || (r.outcomes.length === 0 ? "无运行" : "全部通过");
    return `  - [${r.unit.corpus}] ${r.unit.id} 检查器=${r.verdict}${r.codes.length > 0 ? `(${r.codes.map((c) => c.slice(0, 5)).join(",")})` : ""} 参考执行=${res}`;
  };
  if (cell.soundness.length > 0) {
    console.log("❌ 内存健全性缺陷（检查器接受，参考执行报违例或泄漏）：");
    for (const r of cell.soundness) {
      console.log(show(r));
      for (const o of r.outcomes) if (isBad(o)) console.log(`      ${o.detail}`);
    }
  }
  if (cell.typeSoundness.length > 0) {
    console.log("❌ 类型健全性缺陷（检查器接受，参考执行 illtyped）：");
    for (const r of cell.typeSoundness) {
      console.log(show(r));
      for (const o of r.outcomes) if (o.kind === "illtyped") console.log(`      ${o.detail}`);
    }
  }
  if (verbose) {
    console.log("已知缺口（规则尚未实现的反例，参考执行报出其后果）：");
    for (const r of cell.knownGap) console.log(show(r));
    console.log("疑似误拒（检查器拒绝，本次执行无违例）：");
    for (const r of cell.suspectedFalseReject) console.log(show(r));
    console.log("未验证（未全部执行完成，不参与差分结论）：");
    for (const r of [...cell.acceptedUnverified, ...cell.rejectedUnverified]) console.log(show(r));
  }
  if (argv.includes("--details")) {
    console.log("非通过的运行明细：");
    for (const r of results) {
      for (const o of r.outcomes) {
        if (o.kind !== "pass") console.log(`  - [${r.unit.corpus}] ${r.unit.id} ${r.verdict} ${o.name}:${o.kind} ${o.detail.slice(0, 120)}`);
      }
      if (r.verdict === "parse") console.log(`  - [${r.unit.corpus}] ${r.unit.id} 解析阶段拒绝`);
    }
  }
  const runs = [...kinds.entries()].map(([k, n]) => `${k} ${n}`).join("、");
  console.log(
    `\n单元 ${results.length}（vnext ${vnext}、解析阶段拒绝 ${parse}）；函数与测试运行：${runs}。`,
  );
  console.log(
    `差分：接受且干净 ${cell.acceptedClean}；接受但未验证 ${cell.acceptedUnverified.length}；健全性缺陷 ${cell.soundness.length}（内存）/ ${cell.typeSoundness.length}（类型）；已知缺口 ${cell.knownGap.length}；` +
      `拒绝且违例 ${cell.rejectedBad}；拒绝且 illtyped ${cell.rejectedIlltyped}（类型层，单列）；疑似误拒 ${cell.suspectedFalseReject.length}（内存规则）；内存规则拒绝但未验证 ${cell.rejectedUnverified.length}；非内存规则拒绝 ${cell.nonMemoryReject}（不参与差分）。`,
  );
  return cell.soundness.length > 0 || cell.typeSoundness.length > 0 ? 1 : 0;
}

process.exit(main(process.argv.slice(2)));
