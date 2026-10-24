// ============================================================================
// spec_audit —— 规范一致性审计的机械维度（D1–D5）
//
// 依据：docs/plan/spec_consistency_audit_plan.md §2。只读，不改规范。
// 运行：node tools/spec_audit.ts [--json]   （cwd = compiler/）
//   D1 交叉引用：卷限定的 §x.y 引用是否命中目标卷标题；仓库内相对链接是否存在
//   D2 诊断码：同码多名、只有裸码无全名、编译器实现码在规范中无定义
//   D3 示例代码：jenny 围栏解析诊断数；干净段再跑语义检查与良构检查
//   D4 残留：已删除 / 已改判机制关键词命中行（人工判定是否历史语境）
//   D5 未决项：🔬 / 待拍板 / 待裁定 行，标出“已解决/已拍板”同行仍挂标记者
// 输出为原始清单，研判结论写在审计报告里。
// ============================================================================

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../src/frontend/fence_extractor.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import { checkModule, blocksSema } from "../src/sema/check.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");

interface Doc {
  readonly rel: string; // 相对仓库根
  readonly key: string; // core/02、surface/01、next/04、mvp/README、next/README
  readonly lines: readonly string[];
  readonly sections: ReadonlySet<string>; // "3"、"3.1"、"A"、"B"
}

function listSpecs(): string[] {
  const out: string[] = [];
  for (const d of ["docs/design/mvp/specs", "docs/design/mvp/specs/core", "docs/design/mvp/specs/surface", "docs/design/next/specs"]) {
    for (const f of readdirSync(join(root, d))) if (f.endsWith(".md")) out.push(`${d}/${f}`);
  }
  return out.sort();
}

function keyOf(rel: string): string {
  const m = /(core|surface)\/(\d\d)_/.exec(rel) ?? /next\/specs\/(\d\d)_/.exec(rel);
  if (m === null) return rel.includes("/mvp/") ? "mvp/README" : "next/README";
  return m.length === 3 ? `${m[1]}/${m[2]}` : `next/${m[1]}`;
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
    const lines = readFileSync(join(root, rel), "utf8").split("\n");
    return { rel, key: keyOf(rel), lines, sections: sectionsOf(lines) };
  });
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

function d1(docs: readonly Doc[]): Finding[] {
  const out: Finding[] = [];
  const byKey = new Map(docs.map((d) => [d.key, d]));
  for (const d of docs) {
    d.lines.forEach((l, i) => {
      // 卷限定引用：core/02 §3.1、next/04 §4.5、surface/02 §2（允许中间夹括号或空格）
      for (const m of l.matchAll(/\b((?:core|surface)\/0\d|next\/0\d)\s*(?:\)|）|卷)?\s*§\s*(\d+(?:\.\d+)*|[A-Z](?:\.\d+)?)/g)) {
        const target = byKey.get(m[1]);
        if (target === undefined) {
          out.push({ dim: "D1", file: d.rel, line: i + 1, what: `引用不存在的卷 ${m[1]}`, text: m[0] });
          continue;
        }
        const sec = m[2];
        if (target.sections.has(sec)) continue;
        const parts = sec.split(".");
        const prefix = parts.slice(0, -1).join(".");
        const kind = prefix !== "" && target.sections.has(prefix) ? "深层引用（父节存在，可能指列表项）" : "目标章节不存在";
        out.push({ dim: "D1", file: d.rel, line: i + 1, what: `${kind}：${m[1]} §${sec}`, text: m[0] });
      }
      // 仓库内相对链接
      for (const m of l.matchAll(/\]\((\.{1,2}\/[^)#\s]+)(?:#[^)]*)?\)/g)) {
        const p = resolve(join(root, dirname(d.rel)), m[1]);
        if (!existsSync(p)) out.push({ dim: "D1", file: d.rel, line: i + 1, what: `失效链接 ${m[1]}`, text: relative(root, p) });
      }
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// D2 诊断码
// ---------------------------------------------------------------------------

function d2(docs: readonly Doc[]): Finding[] {
  const out: Finding[] = [];
  const names = new Map<string, Map<string, string[]>>(); // code → fullName → files
  const bare = new Map<string, string[]>();
  for (const d of docs) {
    d.lines.forEach((l, i) => {
      for (const m of l.matchAll(/\b([EW]\d{4})(_[A-Z][A-Z0-9_]*)?/g)) {
        const at = `${d.key}:${i + 1}`;
        if (m[2] !== undefined) {
          const full = m[1] + m[2];
          const byName = names.get(m[1]) ?? new Map<string, string[]>();
          byName.set(full, [...(byName.get(full) ?? []), at]);
          names.set(m[1], byName);
        } else {
          bare.set(m[1], [...(bare.get(m[1]) ?? []), at]);
        }
      }
    });
  }
  for (const [code, byName] of names) {
    if (byName.size > 1) {
      out.push({
        dim: "D2", file: "-", line: 0, what: `同码多名 ${code}`,
        text: [...byName].map(([n, at]) => `${n} @${at.slice(0, 3).join(",")}${at.length > 3 ? "…" : ""}`).join(" | "),
      });
    }
  }
  for (const [code, at] of bare) {
    if (!names.has(code)) out.push({ dim: "D2", file: "-", line: 0, what: `只有裸码、无全名定义 ${code}`, text: at.slice(0, 6).join(",") });
  }
  // 编译器实现码 ↔ 规范
  const srcCodes = new Set<string>();
  const walk = (dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith(".ts") && !f.name.endsWith(".spec.ts")) {
        for (const m of readFileSync(p, "utf8").matchAll(/"([EW]\d{4}_[A-Z0-9_]+)"/g)) srcCodes.add(m[1]);
      }
    }
  };
  walk(join(root, "compiler", "src"));
  const specFull = new Set([...names.values()].flatMap((m) => [...m.keys()]));
  for (const c of [...srcCodes].sort()) {
    if (!specFull.has(c)) out.push({ dim: "D2", file: "compiler/src", line: 0, what: `编译器码在规范中无同名定义 ${c}`, text: "" });
  }
  return out;
}

// ---------------------------------------------------------------------------
// D3 示例代码
// ---------------------------------------------------------------------------

function d3(docs: readonly Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const d of docs) {
    const src = d.lines.join("\n");
    extractSegments(src, d.rel).segments.forEach((seg, idx) => {
      const l = lex(seg.code, d.rel);
      const p = parseTokens(l.tokens, d.rel);
      const diags = [...l.diagnostics, ...p.diagnostics];
      const at = seg.lineOffset;
      if (diags.length > 0) {
        const first = diags[0];
        out.push({ dim: "D3", file: d.rel, line: at, what: `段#${idx} 解析诊断 ${diags.length}`, text: `L${first.span.startLine + at - 1}: ${first.message}` });
        return;
      }
      const sema = checkModule(p.file).filter((s) => !blocksSema(s.code));
      if (sema.length > 0) {
        out.push({ dim: "D3", file: d.rel, line: at, what: `段#${idx} 干净解析但语义诊断 ${sema.length}`, text: sema.map((s) => `L${s.span.startLine + at - 1} ${s.code}`).join("; ") });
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
      if (!/🔬|待拍板|待裁定/.test(l)) return;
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

const docs = loadDocs();
const all = [...d1(docs), ...d2(docs), ...d3(docs), ...d4(docs), ...d5(docs)];
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(all, null, 1));
} else {
  for (const dim of ["D1", "D2", "D3", "D4", "D5"]) {
    const xs = all.filter((f) => f.dim === dim);
    console.log(`\n## ${dim}（${xs.length}）`);
    for (const f of xs) console.log(`- ${f.file.replace("docs/design/", "")}${f.line ? `:${f.line}` : ""} ${f.what} :: ${f.text}`);
  }
}
