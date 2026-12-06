// ============================================================================
// spec_audit —— 规范一致性审计的机械维度（D1–D5）
//
// 依据：docs/plan/spec_consistency_audit_plan.md §2。只读，不改规范。
// 运行：node tools/spec_audit.ts [--json] [--check-file <md> [--zero-debt]]   （cwd = compiler/）
//   D1 交叉引用：卷限定的 §x.y 引用是否命中目标卷标题；仓库内相对链接是否存在
//   D2 诊断码：以注册表 R15（reference/15_diagnostics_registry.md）为真值源——注册表自洽、规范与编译器引用的码和全名均已登记且一致
//   D3 示例代码：jenny 围栏解析诊断数；干净段再跑语义检查与良构检查；
//                支持 `expect=CODE[,CODE]` / `expect=-` 严格集合断言与 `skip=m6`（仅解析 + 确认命中 E0109）
//   D4 残留：已删除 / 已改判机制关键词命中行（人工判定是否历史语境）
//   D5 未决项：🔬 / 待拍板 / 待裁定 / 待 dry-run / 待用户裁定 行，标出“已解决/已拍板”同行仍挂标记者
//   ZERO_DEBT_VOLUMES 硬门槛（S2.8-1）：无参及 --json 均默认校验受控清零卷的 D1/D2/D3/D3f/D5 为 0，
//     任一违例向 stderr 输出 [ZERO_DEBT] 摘要并以退出码 1 退出。
// 输出为原始清单，研判结论写在审计报告里。
// ============================================================================

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../src/frontend/fence_extractor.ts";
import { featureGate } from "../src/frontend/feature_gate.ts";
import { parseErrorCode } from "../src/frontend/forbid.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import { checkModule, blocksSema, moduleGateDiags } from "../src/sema/check.ts";
import { resetCompilerState } from "../src/state_reset.ts";
import { loadRegistry, referenceProblems } from "../src/diagnostics/registry_sync.ts";

/** 全部 17 份正式语言参考章（R01–R17）受控零债清零清单；candidate/ 2 卷暂不纳入 */
export const ZERO_DEBT_VOLUMES: ReadonlySet<string> = new Set([
  "docs/design/specs/reference/01_declarations_expressions_and_control_flow.md",
  "docs/design/specs/reference/02_type_system.md",
  "docs/design/specs/reference/03_traits_and_generics.md",
  "docs/design/specs/reference/04_errors_and_effects.md",
  "docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md",
  "docs/design/specs/reference/06_memory_model_and_axioms.md",
  "docs/design/specs/reference/07_storage_classes.md",
  "docs/design/specs/reference/08_ownership_and_borrowing.md",
  "docs/design/specs/reference/09_views_and_origin.md",
  "docs/design/specs/reference/10_stack_dynamic_alloc.md",
  "docs/design/specs/reference/11_arena_domain.md",
  "docs/design/specs/reference/12_handle_and_runtime_borrow.md",
  "docs/design/specs/reference/13_gc_and_managed_heap.md",
  "docs/design/specs/reference/14_grammar_reference.md",
  "docs/design/specs/reference/15_diagnostics_registry.md",
  "docs/design/specs/reference/16_attributes_registry.md",
  "docs/design/specs/reference/17_builtins_registry.md",
]);

/** S2.8-1：零债门禁受控维度（D4 为历史关键词审计，不入硬门禁） */
export const ZERO_DEBT_DIMS: ReadonlySet<string> = new Set(["D1", "D2", "D3", "D3f", "D5"]);

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");

function normRel(p: string): string {
  return p.replace(/\\/g, "/");
}

interface Doc {
  readonly rel: string; // 相对仓库根（或夹具路径）
  readonly abs: string; // 绝对路径，供 D1 相对链接解析
  readonly key: string; // R01..R17、C01..C02、README（总索引）
  readonly lines: readonly string[];
  readonly sections: ReadonlySet<string>; // "3"、"3.1"、"A"、"B"
}

function listSpecs(): string[] {
  const out: string[] = [];
  for (const d of ["docs/design/specs", "docs/design/specs/reference", "docs/design/specs/candidate"]) {
    const absDir = join(root, d);
    if (!existsSync(absDir)) continue;
    for (const f of readdirSync(absDir)) if (f.endsWith(".md")) out.push(`${d}/${f}`);
  }
  return out.sort();
}

function keyOf(rel: string): string {
  const refM = /specs\/reference\/(\d\d)_/.exec(rel);
  if (refM !== null) return `R${refM[1]}`;
  const candM = /specs\/candidate\/(\d\d)_/.exec(rel);
  if (candM !== null) return `C${candM[1]}`;
  return "README";
}

function sectionsOf(lines: readonly string[]): Set<string> {
  const s = new Set<string>();
  for (const l of lines) {
    const h = /^#{2,5}\s+(?:§\s*)?(\d+(?:\.\d+)*)[.\s、：:）)]/.exec(l);
    if (h !== null) s.add(h[1]);
    const a = /^#{2,5}\s+附录\s*([A-Z])/.exec(l);
    if (a !== null) s.add(a[1]);
    const a2 = /^#{2,5}\s+([A-Z])\.(\d+)/.exec(l); // ### D.9 …
    if (a2 !== null) s.add(`${a2[1]}.${a2[2]}`);
  }
  return s;
}

function loadDocs(): Doc[] {
  return listSpecs().map((rel) => {
    const abs = join(root, rel);
    const lines = readFileSync(abs, "utf8").split("\n");
    return { rel, abs, key: keyOf(rel), lines, sections: sectionsOf(lines) };
  });
}

function loadSingleDoc(filePath: string): Doc {
  const abs = resolve(filePath);
  const rel = normRel(relative(root, abs));
  const lines = readFileSync(abs, "utf8").split("\n");
  return { rel, abs, key: keyOf(rel), lines, sections: sectionsOf(lines) };
}

// ---------------------------------------------------------------------------
// D1 交叉引用
// ---------------------------------------------------------------------------

interface Finding {
  readonly dim: string;
  readonly file: string;
  readonly line: number;
  readonly what: string;
  readonly text: string;
}

function d1(docs: readonly Doc[], lookupDocs?: readonly Doc[]): Finding[] {
  const out: Finding[] = [];
  const byKey = new Map((lookupDocs ?? docs).map((d) => [d.key, d]));
  for (const d of docs) {
    d.lines.forEach((l, i) => {
      // 新版卷限定引用：R08 §3.1、C01 §4、R06 §A.2（允许中间夹括号、章/卷字或空格）
      for (const m of l.matchAll(/\b([RC]\d\d)\s*(?:\)|）|章|卷)?\s*§\s*(\d+(?:\.\d+)*|[A-Z](?:\.\d+)?)/g)) {
        const target = byKey.get(m[1]!);
        if (target === undefined) {
          out.push({ dim: "D1", file: d.rel, line: i + 1, what: `引用不存在的卷 ${m[1]}`, text: m[0] });
          continue;
        }
        const sec = m[2]!;
        if (target.sections.has(sec)) continue;
        const parts = sec.split(".");
        const prefix = parts.slice(0, -1).join(".");
        const kind = prefix !== "" && target.sections.has(prefix) ? "深层引用（父节存在，可能指列表项）" : "目标章节不存在";
        out.push({ dim: "D1", file: d.rel, line: i + 1, what: `${kind}：${m[1]} §${sec}`, text: m[0] });
      }
      // 防旧卷号回流：扫描已拆除旧卷引用（core/0x、surface/0x、next/xx §...）
      for (const m of l.matchAll(/\b((?:core|surface)\/0\d|next\/\d\d)\s*(?:\)|）|卷)?\s*§\s*(\d+(?:\.\d+)*|[A-Z](?:\.\d+)?)/g)) {
        out.push({ dim: "D1", file: d.rel, line: i + 1, what: `引用已拆除的旧卷 ${m[1]} §${m[2]}`, text: m[0] });
      }
      // 仓库内相对链接
      for (const m of l.matchAll(/\]\((\.{1,2}\/[^)#\s]+)(?:#[^)]*)?\)/g)) {
        const p = resolve(dirname(d.abs), m[1]!);
        if (!existsSync(p)) out.push({ dim: "D1", file: d.rel, line: i + 1, what: `失效链接 ${m[1]}`, text: relative(root, p) });
      }
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// D2 诊断码
// ---------------------------------------------------------------------------

function d2(_docs: readonly Doc[]): Finding[] {
  // 以诊断码注册表（R15）为真值源：注册表自洽 + 规范 / 编译器引用一致（与 diag-check 同一实现）
  const reg = loadRegistry(root);
  return [...reg.violations, ...referenceProblems(root, reg)].map((what) => {
    const m = /^(\S+):(\d+) (.*)$/.exec(what);
    return m
      ? { dim: "D2", file: m[1]!, line: Number(m[2]), what: m[3]!, text: "" }
      : { dim: "D2", file: "docs/design/specs/reference/15_diagnostics_registry.md", line: 0, what, text: "" };
  });
}

// ---------------------------------------------------------------------------
// D3 示例代码
// ---------------------------------------------------------------------------

/** 短码提取：E0322_ARENA_REF_OUTLIVES_DOMAIN → E0322 */
function shortCode(code: string): string {
  const m = /^([EW]\d{4})/.exec(code);
  return m === null ? code : m[1]!;
}

/** 期望码与实际码匹配：含 `_` 按全名精确比对，5 位短码按前缀比对 */
function codeMatches(want: string, actual: string): boolean {
  return want.includes("_") ? actual === want : shortCode(actual) === want;
}

function d3(docs: readonly Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const d of docs) {
    const src = d.lines.join("\n");
    const extracted = extractSegments(src, d.rel);
    // 设计卡 FC-2：未闭合代码围栏必报 D3，不静默吞掉
    for (const fd of extracted.diagnostics) {
      out.push({ dim: "D3", file: d.rel, line: fd.line, what: "未闭合代码围栏", text: fd.message });
    }
    extracted.segments.forEach((seg, idx) => {
      resetCompilerState();
      const at = seg.lineOffset;
      // 设计卡 FC-1 / FC-3：未识别/非法围栏属性必报 D3
      if (seg.unknownAttrs !== undefined && seg.unknownAttrs.length > 0) {
        out.push({ dim: "D3", file: d.rel, line: seg.fenceLine, what: `段#${idx} 非法或未识别围栏属性`, text: seg.unknownAttrs.join(", ") });
        return;
      }
      // 设计卡 FC-3：fragment / expect= / skip= 不可混用
      if (
        (seg.expect !== undefined && seg.skip !== undefined) ||
        (seg.fragment === true && (seg.expect !== undefined || seg.skip !== undefined))
      ) {
        out.push({ dim: "D3", file: d.rel, line: seg.fenceLine, what: `段#${idx} 围栏属性冲突`, text: "fragment / expect= / skip= 不可混用" });
        return;
      }
      // 设计卡 FC-4（第 0 步确认项 1）：skip=m6 仅检词法/解析无错 + 复用 moduleGateDiags 确认命中 E0109
      if (seg.skip === "m6") {
        const l = lex(seg.code, d.rel);
        const p = parseTokens(l.tokens, d.rel);
        const diags = [...l.diagnostics, ...p.diagnostics];
        if (diags.length > 0) {
          const first = diags[0]!;
          out.push({ dim: "D3", file: d.rel, line: at, what: `段#${idx} skip=m6 解析诊断 ${diags.length}`, text: `L${first.span.startLine + at - 1}: ${first.message}` });
          return;
        }
        const e0109 = moduleGateDiags(p.file).filter((g) => g.code !== null && g.code.startsWith("E0109"));
        if (e0109.length === 0) {
          out.push({ dim: "D3", file: d.rel, line: seg.fenceLine, what: `段#${idx} skip=m6 未命中 E0109 门禁`, text: "skip=m6 仅限受 E0109 门禁的 M6 示例，不可用于同步代码" });
        }
        return;
      }
      // 设计卡 FC-5（第 0 步确认项 2）：expect= 与 k0_axiom_examples.ts codesOf 同序采集并做严格集合比对
      if (seg.expect !== undefined) {
        const l = lex(seg.code, d.rel);
        const p = parseTokens(l.tokens, d.rel);
        const actualCodes: string[] = [];
        for (const _d of l.diagnostics) actualCodes.push(parseErrorCode(d.rel));
        for (const pd of p.diagnostics) actualCodes.push(pd.code ?? parseErrorCode(d.rel));
        if (!actualCodes.some((c) => blocksSema(c))) {
          for (const g of featureGate(p.file)) actualCodes.push(g.code);
          for (const s of checkModule(p.file)) actualCodes.push(s.code);
        }
        const actualSet = [...new Set(actualCodes)];
        const wantList = [...new Set(seg.expect)];
        const missing = wantList.filter((w) => !actualSet.some((a) => codeMatches(w, a)));
        const extra = actualSet.filter((a) => !wantList.some((w) => codeMatches(w, a)));
        if (missing.length > 0 || extra.length > 0) {
          const wantDesc = wantList.length === 0 ? "-" : wantList.join(",");
          const actualDesc = actualSet.length === 0 ? "-" : actualSet.join(",");
          const parts = [`期望=[${wantDesc}]`, `实得=[${actualDesc}]`];
          if (missing.length > 0) parts.push(`缺=[${missing.join(",")}]`);
          if (extra.length > 0) parts.push(`多=[${extra.join(",")}]`);
          out.push({ dim: "D3", file: d.rel, line: at, what: `段#${idx} expect 断言不符`, text: parts.join(" ") });
        }
        return;
      }

      const l = lex(seg.code, d.rel);
      const p = parseTokens(l.tokens, d.rel);
      const diags = [...l.diagnostics, ...p.diagnostics];
      if (diags.length > 0) {
        const first = diags[0]!;
        // ```jenny fragment：有意不完整的片段，单列 D3f，不计入 D3（审计 🟡-5）
        out.push({ dim: seg.fragment ? "D3f" : "D3", file: d.rel, line: at, what: `段#${idx} 解析诊断 ${diags.length}`, text: `L${first.span.startLine + at - 1}: ${first.message}` });
        return;
      }
      const sema = checkModule(p.file).filter((s) => !blocksSema(s.code));
      // S1.6：fragment 片段有意省略辅助声明，只报未声明名字时单列 D3f
      const onlyUndeclared = sema.every((s) => s.code === "E0347_UNDECLARED_NAME");
      if (sema.length > 0) {
        out.push({ dim: seg.fragment && onlyUndeclared ? "D3f" : "D3", file: d.rel, line: at, what: `段#${idx} 干净解析但语义诊断 ${sema.length}`, text: sema.map((s) => `L${s.span.startLine + at - 1} ${s.code}`).join("; ") });
      }
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// D4 残留 / D5 未决项
// ---------------------------------------------------------------------------

const RESIDUE: readonly (readonly [RegExp, string])[] = [
  [/reset\(\)/, "reset()（第五轮已移除）"],
  [/\*in\(/, "*in(...) 旧 Arena / local 记号"],
  [/effects\s*\[/, "签名 effects [...] 子句（MVP 推导制已删除）"],
  [/移动式\s*GC|压缩搬迁|转发指针|forwarding/, "移动式 GC 相关（GC vNext 已放弃）"],
  [/4B\s*句柄|句柄\/裸指针双表示|双表示/, "4B 句柄 / 双表示（已放弃）"],
  [/\bnone\b/, "none 字面量（已统一为 null）"],
  [/@meta\b|#if\b/, "@meta / #if 旧元编程名"],
  [/view struct/, "view struct（已废止）"],
  [/\bPin\b/, "Pin"],
  [/待 N2|N2 前|未拍板，本卷沿用|命名统一提案.{0,10}未拍板/, "命名迁移过渡措辞"],
  [/\bmove\b/, "move（已移出保留字）"],
];

function d4(docs: readonly Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const d of docs) {
    d.lines.forEach((l, i) => {
      for (const [re, label] of RESIDUE) {
        if (re.test(l)) out.push({ dim: "D4", file: d.rel, line: i + 1, what: label, text: l.trim().slice(0, 140) });
      }
    });
  }
  return out;
}

function d5(docs: readonly Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const d of docs) {
    d.lines.forEach((l, i) => {
      if (!/🔬|待拍板|待裁定|待\s*dry-run|待用户裁定/.test(l)) return;
      const closed = /已解决|已拍板|已裁定|已关闭|~~/.test(l);
      const owner = /附录\s*[A-Z]\s*(?:第\s*\d+\s*条|-?\d+)|附录\s*[A-Z]-\d+|B\.\d|附录第\s*\d+\s*条/.exec(l);
      out.push({
        dim: "D5", file: d.rel, line: i + 1,
        what: closed ? "同行含“已解决/已拍板”仍挂未决标记" : owner === null ? "未决项未指明登记处" : `归属 ${owner[0]}`,
        text: l.trim().slice(0, 140),
      });
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 命令行与 ZERO_DEBT_VOLUMES 硬门槛（设计卡 FC-6 / FC-7）
// ---------------------------------------------------------------------------

interface CliOpts {
  readonly json: boolean;
  readonly checkFile: string | null;
  readonly zeroDebtFixture: boolean;
}

function parseCliArgs(argv: readonly string[]): CliOpts {
  let json = false;
  let checkFile: string | null = null;
  let zeroDebtFixture = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--json") {
      json = true;
    } else if (arg === "--check-file") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        console.error("用法错误：--check-file 缺少文件路径参数");
        process.exit(2);
      }
      checkFile = next;
      i += 1;
    } else if (arg === "--zero-debt") {
      zeroDebtFixture = true;
    } else {
      console.error(`用法错误：未知参数 ${arg}（仅支持 --json、--check-file <path>、--zero-debt）`);
      process.exit(2);
    }
  }
  if (zeroDebtFixture && checkFile === null) {
    console.error("用法错误：--zero-debt 仅用于 --check-file 夹具模式（真实仓库模式默认启用 ZERO_DEBT_VOLUMES 门禁）");
    process.exit(2);
  }
  if (checkFile !== null && !existsSync(resolve(checkFile))) {
    console.error(`用法错误：--check-file 目标文件不存在：${checkFile}`);
    process.exit(2);
  }
  return { json, checkFile, zeroDebtFixture };
}

function checkZeroDebt(
  docs: readonly Doc[],
  findings: readonly Finding[],
  targetVolumes: ReadonlySet<string>,
  requireVolumePresent: boolean,
): string[] {
  const violations: string[] = [];
  if (requireVolumePresent) {
    const present = new Set(docs.map((d) => normRel(d.rel)));
    for (const vol of targetVolumes) {
      if (!present.has(normRel(vol))) {
        violations.push(`[ZERO_DEBT] 缺失受控零债卷：${vol}`);
      }
    }
  }
  for (const f of findings) {
    const file = normRel(f.file);
    if (!targetVolumes.has(file)) continue;
    if (!ZERO_DEBT_DIMS.has(f.dim)) continue;
    violations.push(`[ZERO_DEBT] ${file}${f.line ? `:${f.line}` : ""} [${f.dim}] ${f.what} :: ${f.text}`);
  }
  return violations;
}

const opts = parseCliArgs(process.argv.slice(2));
const docs = opts.checkFile !== null ? [loadSingleDoc(opts.checkFile)] : loadDocs();
let lookupDocs: readonly Doc[] = docs;
if (opts.checkFile !== null) {
  const byKey = new Map(loadDocs().map((d) => [d.key, d]));
  const single = docs[0]!;
  if (single.key !== "README" || single.rel === "docs/design/specs/README.md") {
    byKey.set(single.key, single);
  }
  lookupDocs = [...byKey.values()];
}
const all = opts.checkFile !== null
  ? [...d1(docs, lookupDocs), ...d3(docs), ...d4(docs), ...d5(docs)]
  : [...d1(docs), ...d2(docs), ...d3(docs), ...d4(docs), ...d5(docs)];

if (opts.json) {
  console.log(JSON.stringify(all, null, 1));
} else {
  for (const dim of ["D1", "D2", "D3", "D3f", "D4", "D5"]) {
    const xs = all.filter((f) => f.dim === dim);
    console.log(`\n## ${dim}（${xs.length}）`);
    for (const f of xs) console.log(`- ${f.file.replace("docs/design/", "")}${f.line ? `:${f.line}` : ""} ${f.what} :: ${f.text}`);
  }
}

// 默认对真实仓库无参与 --json 均启用 ZERO_DEBT_VOLUMES 硬门槛；夹具模式在带 --zero-debt 时启用
const zeroDebtTargets: ReadonlySet<string> | null =
  opts.checkFile === null
    ? ZERO_DEBT_VOLUMES
    : opts.zeroDebtFixture
      ? new Set(docs.map((d) => normRel(d.rel)))
      : null;

if (zeroDebtTargets !== null) {
  const violations = checkZeroDebt(docs, all, zeroDebtTargets, opts.checkFile === null);
  if (violations.length > 0) {
    // 摘要写至 stderr 且绝不以 "- " 开头，避免干扰 --json stdout 与 regress.ts audit() 计数口径
    console.error(`[ZERO_DEBT] 受控零债卷存在 ${violations.length} 条违例，门禁失败（退出码 1）：`);
    for (const v of violations) console.error(v);
    process.exit(1);
  }
}
