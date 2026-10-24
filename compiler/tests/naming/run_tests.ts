// ============================================================================
// 命名统一 N1 自检：node tests/naming/run_tests.ts
// 投影：提案 §4 每行旧记号 → 规范语义项（表驱动）；
// 语料：专用映射语料零诊断；N3 差分——全量导出与 pre-naming-unification 基线
//       的差异恰好等于 accepted_diffs.json（逐条有据），基线冻结不重生成；
// 比较器：篡改项 / 增删段 / 缺文件能被 compareExports 检出并点名。
// ============================================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { exportFileTerms } from "../../src/frontend/term_export.ts";
import { collectTermSites, compareExports, type TermExport } from "../../src/frontend/type_terms.ts";
import { ACCEPTED_PATH, BASELINE_PATH, exportCorpus, repoRootDir } from "./corpus.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/** 单个形参类型 → 语义项（借 fn 签名承载类型表达式） */
function termOf(type: string): string {
  const src = `module t\nfn f(x: ${type}) -> void {\n}\n`;
  const lr = lex(src, "<term>");
  const pr = parseTokens(lr.tokens, "<term>");
  assert.deepEqual([...lr.diagnostics, ...pr.diagnostics].map((d) => d.message), [], `${type} 应零诊断解析`);
  return collectTermSites(pr.file)[0].term;
}

// 提案 §4 映射表（新拼写 → 语义项）。语义项与 N1 基线中旧拼写的投影逐行相同：
// 旧侧对照见 tag pre-naming-unification 的本文件（`*Node?` → ?(heap(Node)) 等）。
const MAPPING: readonly (readonly [string, string])[] = [
  ["heap Node", "heap(Node)"],
  ["heap? Node", "?(heap(Node))"],
  ["heap Node?", "heap(?(Node))"],
  ["gc Node", "gc(Node)"],
  ["gc? Node", "?(gc(Node))"],
  ["gc(weak) Node", "gc[weak](Node)"],
  ["gc(weak)? Node", "?(gc[weak](Node))"],
  ["arena Node", "arena(Node)"],
  ["handle Node", "handle(Node)"],
  ["handle Node?", "handle(?(Node))"],
  ["borrow Node", "borrow(Node)"],
  ["borrow? Node", "?(borrow(Node))"],
  ["borrow(mut) Node", "borrow[mut](Node)"],
  ["borrow(mut)? Node", "?(borrow[mut](Node))"],
  ["shared Node", "shared(Node)"],
  ["shared(readonly) Node", "shared(Node)"],
  ["shared(mutex) Node", "shared[mutex](Node)"],
  ["shared(rwlock) Node", "shared[rwlock](Node)"],
  ["shared(atomic) i64", "shared[atomic](i64)"],
  ["shared Atomic<i64>", "shared[atomic](i64)"],
  ["shared(mutex)? Node", "?(shared[mutex](Node))"],
  ["shared(weak) Node", "shared[weak](Node)"],
  ["shared(rwlock, weak) Node", "shared[rwlock,weak](Node)"],
  ["dyn Show", "dyn Show"],
  ["mut dyn Show", "dyn[mut] Show"],
  ["heap dyn Show", "heap(dyn Show)"],
  ["gc dyn Show", "gc(dyn Show)"],
  ["fn(i64) -> i64", "fn(i64) -> i64"],
  ["fn(i64) -> i64?", "fn(i64) -> ?(i64)"],
  ["heap fn(i64) -> i64 ! IoError", "heap(fn(i64) -> i64 ! IoError)"],
  ["gc fn(i64) -> i64", "gc(fn(i64) -> i64)"],
  ["Vec<heap Node>", "Vec<heap(Node)>"],
  ["handle gc Node", "handle(gc(Node))"],
  ["shared heap Node", "shared(heap(Node))"],
];

test(`投影：提案 §4 映射 ${MAPPING.length} 行逐行命中`, () => {
  const wrong = MAPPING.filter(([src, want]) => termOf(src) !== want).map(([src, want]) => `${src}: 得到 ${termOf(src)}，期望 ${want}`);
  assert.deepEqual(wrong, []);
});

test("投影：漏迁的旧名泛型按普通泛型输出（差分中暴露），品牌参与语义项", () => {
  assert.equal(termOf("Handle<Node>"), "Handle<Node>");
  assert.equal(termOf("Shared<Node, Mutex>"), "Shared<Node, Mutex>");
  assert.equal(termOf("arena('a) Node"), "arena['a](Node)");
  assert.equal(termOf("BumpArena<'a>"), "BumpArena<'a>");
  assert.equal(termOf("(i64, bool)"), "(i64, bool)");
});

test("位点：分配字面量 / 闭包轨道 / shared 工厂按源序收集", () => {
  const src = "module t\nfn f() -> void {\n  val a = heap Node { id: 1 }\n  val b = fn[](x: i64) => x\n  val c1 = shared.new_rwlock(1)\n}\n";
  const pr = parseTokens(lex(src, "<sites>").tokens, "<sites>");
  const terms = collectTermSites(pr.file).map((s) => s.term);
  assert.deepEqual(terms, ["void", "alloc heap Node", "closure stack", "i64", "factory shared.new_rwlock"]);
});

test("专用映射语料 corpus_old.jn：零诊断，覆盖全部构造器族", () => {
  const rel = "compiler/tests/naming/corpus_old.jn";
  const fe = exportFileTerms(readFileSync(join(repoRootDir, rel), "utf8"), rel);
  assert.equal(fe.segments.length, 1);
  assert.equal(fe.segments[0].diagnostics, 0);
  const all = fe.segments[0].sites.map((s) => s.term).join("\n");
  for (const k of ["heap(", "gc(", "gc[weak](", "arena(", "handle(", "borrow(", "borrow[mut](", "shared(", "shared[mutex](", "shared[atomic,weak](", "alloc gc", "closure heap", "factory shared.new_rwlock"]) {
    assert.ok(all.includes(k), `专用语料缺少 ${k}`);
  }
});

test("N3 差分：全量导出与 pre-naming-unification 基线的差异恰好等于已确认清单（逐条有据）", () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as TermExport;
  const accepted = (JSON.parse(readFileSync(ACCEPTED_PATH, "utf8")) as { accepted: { diff: string; reason: string }[] }).accepted;
  assert.ok(accepted.every((a) => a.reason.length > 0), "每条已确认差异必须附理由");
  const diffs = compareExports(baseline, exportCorpus());
  assert.deepEqual(diffs, accepted.map((a) => a.diff), `与已确认清单不一致：\n${diffs.join("\n")}`);
});

test("compareExports：篡改语义项 / 增删段 / 缺文件均被检出并点名", () => {
  const base: TermExport = {
    files: [
      { file: "a.jn", segments: [{ index: 0, fenceKind: "jn", diagnostics: 0, sites: [{ line: 1, term: "heap(Node)" }, { line: 2, term: "i64" }] }] },
      { file: "b.md", segments: [{ index: 0, fenceKind: "jenny", diagnostics: 2, sites: [] }] },
    ],
  };
  assert.deepEqual(compareExports(base, base), []);
  // 行号变化不算差异（迁移改写会移列/移行）
  const moved: TermExport = { files: [{ ...base.files[0], segments: [{ ...base.files[0].segments[0], sites: [{ line: 9, term: "heap(Node)" }, { line: 9, term: "i64" }] }] }, base.files[1]] };
  assert.deepEqual(compareExports(base, moved), []);
  const tampered: TermExport = { files: [{ ...base.files[0], segments: [{ ...base.files[0].segments[0], sites: [{ line: 1, term: "gc(Node)" }, { line: 2, term: "i64" }] }] }, base.files[1]] };
  const d1 = compareExports(base, tampered);
  assert.equal(d1.length, 1);
  assert.ok(d1[0].includes("a.jn#0") && d1[0].includes("heap(Node)") && d1[0].includes("gc(Node)"));
  const extraSeg: TermExport = { files: [base.files[0], { ...base.files[1], segments: [...base.files[1].segments, base.files[1].segments[0]] }] };
  assert.ok(compareExports(base, extraSeg)[0].includes("段数 1 → 2"));
  const missing: TermExport = { files: [base.files[0]] };
  assert.ok(compareExports(base, missing)[0].includes("b.md"));
  const diagShift: TermExport = { files: [base.files[0], { ...base.files[1], segments: [{ ...base.files[1].segments[0], diagnostics: 3 }] }] };
  assert.ok(compareExports(base, diagShift)[0].includes("诊断数 2 → 3"));
});

console.log(`\n${passed} 个自检用例全部通过。`);
