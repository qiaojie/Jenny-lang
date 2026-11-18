// ============================================================================
// backend/js/corpus —— 参考执行的语料单元与检查器结论（R5 / R6 共用）
//
// 语料：规范语料（compiler/tests/spec_corpus）、35 号、seed_10。检查器结论在进程内按
// jenny check 同序计算：解析、门禁、语义。
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { featureGate } from "../../frontend/feature_gate.ts";
import { isBlueprintFence } from "../../frontend/fence_extractor.ts";
import { blueprintSignatureMismatches } from "../../frontend/blueprint_signature.ts";
import { segBlueprints, type SegInput } from "../../frontend/module_scope.ts";
import { loadPackage } from "../../module/package.ts";
import type { ModuleFile } from "../../frontend/surface_ast.ts";
import { blocksSema, checkMissingEnsures, checkMissingImpls, checkModule, isWarningCode } from "../../sema/check.ts";
import { parseSource, type TestOutcome } from "./run.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..", "..", "..");
const repo = join(compilerDir, "..");

export interface Unit {
  readonly id: string;
  readonly corpus: "spec_corpus" | "35 号" | "seed_10";
  readonly files: readonly { name: string; text: string }[];
  /** 单元是否为“规则尚未实现”的反例（现行检查器放行属预期） */
  readonly knownGap: boolean;
  /**
   * S5b0（S5 设计 §3.3“装载”）：单元在磁盘上的位置——目录单元为目录、单文件单元为文件。
   * 有它时按 jenny check 同样的方式以入口文件装载包（子目录模块、依赖包的 .jni），探针等内存单元没有
   */
  readonly src?: string;
}

export type Verdict = "accepted" | "rejected" | "vnext" | "parse";


// ---- 语料收集 --------------------------------------------------------------------

export function specCorpus(): Unit[] {
  const root = join(compilerDir, "tests", "spec_corpus");
  const out: Unit[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        const main = join(p, "case.jn");
        if (existsSync(main)) {
          const files = readdirSync(p)
            .filter((f) => f.endsWith(".jn") || f.endsWith(".jni"))
            .map((f) => ({ name: f, text: readFileSync(join(p, f), "utf8") }));
          out.push({ ...unitOf(relative(root, p), files), src: p });
        } else walk(p);
      } else if (name.endsWith(".jn")) {
        out.push({ ...unitOf(relative(root, p), [{ name, text: readFileSync(p, "utf8") }]), src: p });
      }
    }
  };
  walk(root);
  return out;
}

function unitOf(id: string, files: { name: string; text: string }[]): Unit {
  const main = files.find((f) => f.name === "case.jn") ?? files[0];
  const head = main?.text ?? "";
  const mode = /^\/\/\s*mode:\s*(\S+)/m.exec(head)?.[1] ?? "";
  const isNeg = /^\/\/\s*case:\s*[EW]\d{4}-N/m.test(head);
  return { id, corpus: "spec_corpus", files, knownGap: isNeg && (mode === "gap" || mode === "known") };
}

/** 围栏信息串：`mode=<…> expect=<…>` 之后可带其他属性（如运行级驱动 `rt=<名>`，S2.2-4）；漏掉它们会让单元悄悄退出 ref_exec / fuzz / E34 */
export function corpus35(): Unit[] {
  const text = readFileSync(join(repo, "docs", "design", "specs", "tests", "35_k0_axiom_examples.md"), "utf8");
  const out: Unit[] = [];
  for (const m of text.matchAll(/^```jenny k0 (\S+) mode=(\S+) expect=(\S+)(?: [^\n]*)?\n([\s\S]*?)^```/gm)) {
    const [, id = "", mode = "", expect = "", body = ""] = m;
    out.push({
      id,
      corpus: "35 号",
      files: [{ name: `${id}.jn`, text: body }],
      knownGap: mode !== "run" && expect !== "-",
    });
  }
  return out;
}

export function seed10(): Unit[] {
  const root = join(repo, "benchmarks", "seed_10");
  return readdirSync(root)
    .sort()
    .map((d) => ({
      id: d,
      corpus: "seed_10" as const,
      files: readdirSync(join(root, d))
        .filter((f) => f.endsWith(".jn") || f.endsWith(".jni"))
        .map((f) => ({ name: f, text: readFileSync(join(root, d, f), "utf8") })),
      knownGap: false,
    }));
}

// ---- 检查器结论（与 jenny check 同序：解析、门禁、语义；进程内） -------------------

export function checkerVerdict(u: Unit): { verdict: Verdict; codes: string[]; asts: ModuleFile[]; warnings: string[] } {
  const codes: string[] = [];
  const asts: ModuleFile[] = [];
  let parseFail = false;
  let gated = false;
  // 逐文件解析与门禁（stem 配对按双侧各自 clean 判定，与 jenny.ts 的 fileClean/pairOk 一致）
  const files = u.files.map((f) => {
    const p = parseSource(f.text, f.name);
    if (p.parseErrors.length > 0) parseFail = true;
    const segs: SegInput[] = p.inputs.map((i) => ({ fenceKind: i.fenceKind ?? "jn", ast: i.ast }));
    let clean = p.parseErrors.length === 0;
    for (const inp of p.inputs) {
      asts.push(inp.ast);
      if (featureGate(inp.ast).length > 0) {
        gated = true;
        clean = false;
      }
    }
    return { name: f.name, segs, clean };
  });
  if (parseFail) return { verdict: "parse", codes: ["E0105"], asts, warnings: [] };
  if (gated) return { verdict: "vnext", codes: ["E0109"], asts, warnings: [] };

  const stemOf = (n: string): string => n.replace(/\.(jn|jni)$/, "");
  // .jni 文件 → 同主干 .jn 的配对蓝图域（.jni 的非蓝图段以同文件蓝图段为域，与 jenny.ts 共用 segBlueprints）
  const blueprintFiles = new Map<string, { asts: ModuleFile[]; clean: boolean }>();
  for (const f of files) {
    if (!f.name.endsWith(".jni")) continue;
    blueprintFiles.set(stemOf(f.name), {
      asts: f.segs.filter((s) => isBlueprintFence(s.fenceKind)).map((s) => s.ast),
      clean: f.clean,
    });
  }
  const diskPath = (name: string): string | null =>
    u.src === undefined ? null : u.files.length === 1 && !statSync(u.src).isDirectory() ? u.src : join(u.src, name);
  for (const f of files) {
    const fileStem = stemOf(f.name).replace(/.*[\\/]/, "");
    // 与 check_file.frontendRun 相同：以入口文件为锚装载包（模块图、依赖、效果推导）
    const dp = diskPath(f.name);
    const pkg = dp === null ? null : loadPackage(dp);
    const pair = f.name.endsWith(".jn") ? blueprintFiles.get(stemOf(f.name)) : undefined;
    const paired = pair !== undefined && pair.clean && f.clean ? pair.asts : [];
    for (const s of f.segs) {
      const segBps = f.name.endsWith(".jn") ? paired : segBlueprints(f.name, f.segs, s.ast, []);
      for (const d of checkModule(s.ast, segBps, fileStem, pkg)) codes.push(d.code);
    }
    if (f.name.endsWith(".jn") && paired.length > 0) {
      const implAsts = f.segs.map((s) => s.ast);
      for (const d of checkMissingImpls(paired, implAsts)) codes.push(d.code);
      for (const a of implAsts) for (const d of checkMissingEnsures(a, paired)) codes.push(d.code);
      // 台账 D178：配对签名一致性（E0114）。磁盘单元经上面的 loadPackage → parsePairedModule 已报；内存单元（变异体）没有磁盘路径、不装载包，
      // 这里直接调同一个定义（frontend/blueprint_signature.ts），与 jenny check 的结论一致——否则只改 .jn 签名的变异体会被记成“检查器接受、jrt illtyped”的假健全性缺陷
      const merged = (xs: readonly ModuleFile[]): ModuleFile => ({ ...xs[0]!, items: xs.flatMap((x) => x.items) });
      if (blueprintSignatureMismatches(merged(paired), merged(implAsts)).length > 0) codes.push("E0114");
    }
  }
  const errors = codes.filter((c) => !isWarningCode(c) && !blocksSema(c));
  // 告警码单列（T-20261117 D152：矩阵要能断言 W0201 这类告警出现 / 不出现；codes 仍只含错误码，各工具的判定口径不变）
  return { verdict: errors.length > 0 ? "rejected" : "accepted", codes: [...new Set(errors)], asts, warnings: [...new Set(codes.filter((c) => isWarningCode(c)))] };
}

/** 内存安全规则：其拒绝才参与差分（其余为语法、名字、契约、类型良构等，参考执行不判） */
export const MEMORY_CODES = new Set([
  "E0106", "E0201", "E0202", "E0203", "E0205", "E0207", "E0211", "E0214", "E0219", "E0220", "E0225", "E0226",
]);

// ---- 执行结论 --------------------------------------------------------------------

/** 内存违例类结果（健全性判定所用） */
export const BAD: ReadonlySet<string> = new Set(["violation", "leak"]);

/**
 * 一次运行是否算内存违例：`BAD` 类且不是桩的产物。台账 D103：外部函数桩返回 `undefined`，不是抽象机里真实存在的值，
 * 依赖它的 `READ_UNINIT` 不判违例（`TestOutcome.viaExtern`），这样的运行既不是干净也不是缺陷，单元归入“未验证”。
 * 判据只有这一条：违例种类是 `READ_UNINIT` 且同一次运行里先调过桩；其余违例、没调过桩的 `READ_UNINIT` 都照常判违例。
 */
export function isBad(o: TestOutcome): boolean {
  return BAD.has(o.kind) && o.viaExtern !== true;
}

/**
 * 单元的执行结论（2026-10-29 独立复验 M1；2026-10-30 验收 M6 增 "illtyped"）：任一运行
 * 违例或泄漏为 "bad"（内存健全性缺陷）；任一运行 illtyped 为 "illtyped"（类型健全性缺陷，
 * 检查器接受但参考执行报类型混淆）；否则每个函数与测试至少有一次运行为 pass 才为 "clean"；
 * 其余（含无任何运行）为 "unverified"；任一运行依赖外部桩结果（`viaExtern`，台账 D103）也是 "unverified"
 */
export function unitOutcome(outcomes: readonly TestOutcome[]): "bad" | "illtyped" | "clean" | "unverified" {
  if (outcomes.some(isBad)) return "bad";
  if (outcomes.some((o) => o.kind === "illtyped")) return "illtyped";
  if (outcomes.length === 0) return "unverified";
  // 台账 D103：任一运行的违例依赖外部桩结果（viaExtern）——这个单元的行为不能由参考执行确认，不算干净，也不是缺陷；
  // 别的输入组恰好通过也不改变这一点（桩的结果没有真实值，通过的那几组只是没走到桩）
  if (outcomes.some((o) => o.viaExtern === true)) return "unverified";
  const passed = new Map<string, boolean>();
  for (const o of outcomes) passed.set(o.name, (passed.get(o.name) ?? false) || o.kind === "pass");
  return [...passed.values()].every((p) => p) ? "clean" : "unverified";
}
