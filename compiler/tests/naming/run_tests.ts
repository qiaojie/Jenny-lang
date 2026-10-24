// ============================================================================
// 命名统一 N1 自检：node tests/naming/run_tests.ts
// 投影：提案 §4 每行旧记号 → 规范语义项（表驱动）；
// 语料：专用映射语料零诊断；全量导出与 pre-naming-unification 基线结构等价
//       （N2 前防漂移；N2 扩展新拼写投影后同一断言即 N3 差分判据）；
// 比较器：篡改项 / 增删段 / 缺文件能被 compareExports 检出并点名。
// ============================================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { exportFileTerms } from "../../src/frontend/term_export.ts";
import { collectTermSites, compareExports, type TermExport } from "../../src/frontend/type_terms.ts";
import { BASELINE_PATH, exportCorpus, repoRootDir } from "./corpus.ts";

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

// 提案 §4 映射表（旧拼写 → 语义项）；语义项即迁移后拼写的结构化形态
const MAPPING: readonly (readonly [string, string])[] = [
  ["*Node", "heap(Node)"],
  ["*Node?", "?(heap(Node))"],
  ["*(Node?)", "heap(?(Node))"],
  ["^Node", "gc(Node)"],
  ["^Node?", "?(gc(Node))"],
  ["weak ^Node", "gc[weak](Node)"],
  ["weak ^Node?", "?(gc[weak](Node))"],
  ["*in(arena) Node", "arena(Node)"],
  ["Handle<Node>", "handle(Node)"],
  ["Handle<Node?>", "handle(?(Node))"],
  ["BorrowGuard<Node>", "borrow(Node)"],
  ["BorrowGuard<Node>?", "?(borrow(Node))"],
  ["MutBorrowGuard<Node>", "borrow[mut](Node)"],
  ["MutBorrowGuard<Node>?", "?(borrow[mut](Node))"],
  ["Shared<Node>", "shared(Node)"],
  ["Shared<Node, ReadOnly>", "shared(Node)"],
  ["Shared<Node, Mutex>", "shared[mutex](Node)"],
  ["Shared<Node, RwLock>", "shared[rwlock](Node)"],
  ["Shared<i64, Atomic>", "shared[atomic](i64)"],
  ["Shared<Atomic<i64> >", "shared[atomic](i64)"],
  ["Shared<Node, Mutex>?", "?(shared[mutex](Node))"],
  ["WeakShared<Node>", "shared[weak](Node)"],
  ["WeakShared<Node, RwLock>", "shared[rwlock,weak](Node)"],
  ["dyn Show", "dyn Show"],
  ["mut dyn Show", "dyn[mut] Show"],
  ["*dyn Show", "heap(dyn Show)"],
  ["^dyn Show", "gc(dyn Show)"],
  ["fn(i64) -> i64", "fn(i64) -> i64"],
  ["fn(i64) -> i64?", "fn(i64) -> ?(i64)"],
  ["*fn(i64) -> i64 ! IoError", "heap(fn(i64) -> i64 ! IoError)"],
  ["^fn(i64) -> i64", "gc(fn(i64) -> i64)"],
  ["Vec<*Node>", "Vec<heap(Node)>"],
  ["Handle<^Node>", "handle(gc(Node))"],
  ["Shared<*Node>", "shared(heap(Node))"],
];

test(`投影：提案 §4 映射 ${MAPPING.length} 行逐行命中`, () => {
  const wrong = MAPPING.filter(([src, want]) => termOf(src) !== want).map(([src, want]) => `${src}: 得到 ${termOf(src)}，期望 ${want}`);
  assert.deepEqual(wrong, []);
});

test("投影：非内建构造器的同名泛型不误判（路径 / 实参数 / Mode 名不符时按结构输出）", () => {
  assert.equal(termOf("std::Handle<Node>"), "std::Handle<Node>");
  assert.equal(termOf("Handle<Node, i64>"), "Handle<Node, i64>");
  assert.equal(termOf("Shared<Node, Spin>"), "Shared<Node, Spin>");
  assert.equal(termOf("(i64, bool)"), "(i64, bool)");
});

test("位点：分配字面量 / 闭包轨道 / Shared 工厂按源序收集，new_rw 投影为 new_rwlock", () => {
  const src = "module t\nfn f() -> void {\n  val a = *Node { id: 1 }\n  val b = fn[](x: i64) => x\n  val c1 = Shared.new_rw(1)\n}\n";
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

test("全量导出与 pre-naming-unification 基线结构等价", () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as TermExport;
  const diffs = compareExports(baseline, exportCorpus());
  assert.deepEqual(diffs, [], `与基线不一致：\n${diffs.join("\n")}`);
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
