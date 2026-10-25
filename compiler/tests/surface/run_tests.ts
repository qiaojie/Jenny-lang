// ============================================================================
// 语言表面统一 S3 自检：node tests/surface/run_tests.ts
// 投影：专用映射语料 corpus_old.jn 逐流精确命中（旧写法 → 语义项）；
// 防漂移：全量导出 ≡ pre-surface-unification 基线（S4 前不得变化，基线冻结不重生成）；
// 比较器：篡改项 / 增删段 / 缺文件 / ABI 串 / 围栏外盘点变化均被检出并点名。
// ============================================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compareSurface,
  countOutsideForms,
  exportFileSurface,
  fnv1a32,
  STREAMS,
  type SurfaceExport,
  type SurfaceFile,
} from "../../src/frontend/surface_terms.ts";
import { BASELINE_PATH, exportCorpus, repoRootDir } from "./corpus.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

const CORPUS_REL = "compiler/tests/surface/corpus_old.jn";
const corpus = exportFileSurface(readFileSync(join(repoRootDir, CORPUS_REL), "utf8"), CORPUS_REL);
const terms = (s: (typeof STREAMS)[number]): string[] => corpus.segments[0].streams[s].map((x) => x.term);

test("专用映射语料：单段、零诊断", () => {
  assert.equal(corpus.segments.length, 1);
  assert.equal(corpus.segments[0].diagnostics, 0);
});

test("path 流：模块 / 导入 / `::` 路径 / 点分链 / 记录头 / 模式变体", () => {
  assert.deepEqual(terms("path"), [
    "module(net.http)",
    "import(std.io.{read,write})",
    "import(std.collections)",
    "path(http.get)",
    "path(NetError.Refused)",
    "path(NetEvent.Ping)",
    "record(NetEvent.Message)",
    "chain(Vec.new)",
    "chain(shared.lock_pair)",
    "chain(v.push)",
    "variant(NetEvent.Ping)",
    "variant(NetEvent.Message)",
    "path(NetError.Timeout)",
  ]);
});

test("new 流：分配字面量 / shared 工厂 / handle / arena / stack（含旧文法误解析形状）/ heap 闭包", () => {
  assert.deepEqual(terms("new"), [
    "new(heap, Packet)",
    "new(gc, Packet)",
    "new(shared)",
    "new(shared[mutex])",
    "new(shared[rwlock])",
    "new(shared[atomic])",
    "new(handle)",
    "new(arena, Packet)",
    "new(stack, []u8)",
    "new(heap, closure)",
  ]);
});

test("drop 流：x.drop() → drop(x)，h.release() → invalidate(h)，调用链不再计入 path 流", () => {
  assert.deepEqual(terms("drop"), ["drop(p)", "invalidate(h)"]);
  assert.ok(!terms("path").some((t) => t.includes(".drop") || t.includes(".release") || t.startsWith("chain(shared.new")));
});

test("decl 流：val / var / for 与是否带标注", () => {
  const d = terms("decl");
  assert.equal(d.length, 17);
  assert.deepEqual(d.slice(0, 3), ["val resp: T", "val e", "val ev"]);
  assert.ok(d.includes("var buf") && d.includes("for i") && d.includes("val w: T"));
});

test("type 流：类型位置的模块路径以 `.` 连接", () => {
  assert.ok(terms("type").includes("std.io.Reader"));
  assert.ok(!terms("type").some((t) => t.includes("::")));
});

test("ABI：fnv1a32 标准向量；具名错误哈希输入为 \"模块路径::错误名\"", () => {
  assert.equal(fnv1a32(""), "811c9dc5");
  assert.equal(fnv1a32("a"), "e40c292c");
  assert.equal(fnv1a32("foobar"), "bf9cf968");
  assert.deepEqual(corpus.abi, [{ key: "net::http::NetError", code: fnv1a32("net::http::NetError") }]);
});

test("围栏外盘点：只计 jenny 围栏之外，按类别计数", () => {
  const md = "正文 `a::b` 与 `heap Node { }`\n```jenny\nval x = a::b\n```\n```rust\nfoo::bar()\n```\n`p.drop()`、`h.release()`、`[0; 256]`、`shared.new_mutex(x)`\n";
  assert.deepEqual(countOutsideForms(md), {
    coloncolon: 2,
    alloc_literal: 1,
    drop_call: 1,
    release_call: 1,
    repeat_init: 1,
    factory: 1,
  });
});

test("防漂移：全量导出与 pre-surface-unification 基线完全一致", () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as SurfaceExport;
  const diffs = compareSurface(baseline, exportCorpus());
  assert.deepEqual(diffs, [], `基线漂移：\n${diffs.join("\n")}`);
});

test("compareSurface：篡改项 / 增删段 / 缺文件 / ABI / 围栏外盘点均被检出并点名", () => {
  const seg = (over: Partial<Record<(typeof STREAMS)[number], { line: number; term: string }[]>> = {}) => ({
    index: 0,
    fenceKind: "jn",
    diagnostics: 0,
    streams: { type: [], path: [{ line: 1, term: "path(a.b)" }], new: [], drop: [], decl: [], ...over },
  });
  const a: SurfaceFile = { file: "a.jn", segments: [seg()], abi: [{ key: "m::E", code: fnv1a32("m::E") }], outside: {} };
  const b: SurfaceFile = { file: "b.md", segments: [], abi: [], outside: { coloncolon: 3 } };
  const base: SurfaceExport = { files: [a, b] };
  assert.deepEqual(compareSurface(base, base), []);
  // 行号变化不算差异
  assert.deepEqual(compareSurface(base, { files: [{ ...a, segments: [seg({ path: [{ line: 7, term: "path(a.b)" }] })] }, b] }), []);
  const d1 = compareSurface(base, { files: [{ ...a, segments: [seg({ path: [{ line: 1, term: "chain(a.b)" }] })] }, b] });
  assert.deepEqual(d1, ["a.jn#0[path]：L1 path(a.b) ≠ L1 chain(a.b)"]);
  assert.ok(compareSurface(base, { files: [{ ...a, segments: [seg(), seg()] }, b] })[0].includes("段数 1 → 2"));
  assert.ok(compareSurface(base, { files: [a] })[0].includes("b.md：当前导出缺少该文件"));
  const abi = compareSurface(base, { files: [{ ...a, abi: [{ key: "m.E", code: fnv1a32("m.E") }] }, b] });
  assert.ok(abi[0].startsWith("a.jn[abi]：m::E="), abi.join("\n"));
  assert.deepEqual(compareSurface(base, { files: [a, { ...b, outside: {} }] }), ["b.md[outside]：coloncolon 3 → 0"]);
  assert.ok(compareSurface(base, { files: [a, b, { ...b, file: "c.md" }] }).includes("c.md：基线中没有该文件"));
});

console.log(`\n${passed} 个自检用例全部通过。`);
