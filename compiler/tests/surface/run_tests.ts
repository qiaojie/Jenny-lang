// ============================================================================
// 语言表面统一自检：node tests/surface/run_tests.ts
// S3 起：专用映射语料、基线冻结、比较器反例；
// S5 起：相对 post_s4 基线只允许补标注（compareAnnotationOnly）；
// S4 起：迁移模式差分——全量导出对 pre-surface-unification 基线的差异恰好等于
//   accepted_diffs.json（path 流非对称等价 = resolved AST 差分；ABI 串“`::` → `.`、码值重算”）；
//   ABI 对照表 abi_strings.json 与当前导出一致；语法层正反例（S4 细化计划 §6 第 4 条）。
// ============================================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  compareAnnotationOnly,
  compareSurface,
  countOutsideForms,
  exportFileSurface,
  fnv1a32,
  migratedAbi,
  STREAMS,
  type MigrationNotes,
  type SurfaceExport,
  type SurfaceFile,
} from "../../src/frontend/surface_terms.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { featureGate } from "../../src/frontend/feature_gate.ts";
import { checkModule } from "../../src/sema/check.ts";
import { ABI_PATH, ACCEPTED_PATH, BASELINE_PATH, abiTable, exportCorpus, repoRootDir } from "./corpus.ts";
import { runSpecAuditTests } from "./spec_audit_tests.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

const CORPUS_REL = "compiler/tests/surface/corpus_old.jn";
const corpus = exportFileSurface(readFileSync(join(repoRootDir, CORPUS_REL), "utf8"), CORPUS_REL);
const terms = (s: (typeof STREAMS)[number]): string[] => corpus.segments[0].streams[s].map((x) => x.term);

// ---- 专用映射语料（S4 已迁移为新写法） ----------------------------------------
test("专用映射语料：单段、零诊断", () => {
  assert.equal(corpus.segments.length, 1);
  assert.equal(corpus.segments[0].diagnostics, 0);
});

test("path 流：模块 / 导入 / 点分路径按名字解析分类 / 记录头 / 模式变体", () => {
  assert.deepEqual(terms("path"), [
    "module(net.http)",
    "import(std.io.{read,write})",
    "import(std.collections)",
    "import(std.sync)",
    "unresolved(http.get)", // 语料未导入 http：首段不可解析，按字段链去糖、差分单列
    "path(NetError.Refused)",
    "path(NetEvent.Ping)",
    "record(NetEvent.Message)",
    "path(Vec.new)", // 旧写法即为 `.`，首段为类型 → 改判为路径
    "path(sync.lock_pair)",
    "chain(v.push)",
    "variant(NetEvent.Ping)",
    "variant(NetEvent.Message)",
    "path(NetError.Timeout)",
  ]);
});

test("new 流：与 S3 旧侧投影同名同序", () => {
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

test("drop 流：drop p → drop(p)，h.invalidate() → invalidate(h)", () => {
  assert.deepEqual(terms("drop"), ["drop(p)", "invalidate(h)"]);
});

test("decl 流与 type 流：与旧侧一致（S4 不加标注）", () => {
  const d = terms("decl");
  assert.equal(d.length, 17);
  assert.deepEqual(d.slice(0, 3), ["val resp: T", "val e", "val ev"]);
  assert.ok(terms("type").includes("std.io.Reader"));
});

test("ABI：fnv1a32 标准向量；新哈希输入为 \"模块路径.错误名\"", () => {
  assert.equal(fnv1a32(""), "811c9dc5");
  assert.equal(fnv1a32("a"), "e40c292c");
  assert.equal(fnv1a32("foobar"), "bf9cf968");
  assert.deepEqual(corpus.abi, [{ key: "net.http.NetError", code: fnv1a32("net.http.NetError") }]);
  assert.equal(migratedAbi("net::http::NetError"), `net.http.NetError=${fnv1a32("net.http.NetError")}`);
});

test("围栏外盘点：只计 jenny 围栏之外，新写法 new heap T { 不计", () => {
  const md = "正文 `a::b` 与 `heap Node { }`、`new heap Node { }`\n```jenny\nval x = a::b\n```\n```rust\nfoo::bar()\n```\n`p.drop()`、`h.release()`、`[0; 256]`、`shared.new_mutex(x)`\n";
  assert.deepEqual(countOutsideForms(md), {
    coloncolon: 2,
    alloc_literal: 1,
    drop_call: 1,
    release_call: 1,
    repeat_init: 1,
    factory: 1,
  });
});

// ---- 迁移差分 ---------------------------------------------------------------
const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as SurfaceExport;

test("基线冻结：pre-surface-unification 基线逐字节不变", () => {
  const sha = createHash("sha256").update(readFileSync(BASELINE_PATH)).digest("hex");
  assert.equal(sha, "b2b39bcaaaeaba8f8c0adea2808fe38e2918bc63d6e2ee998bf06efe28e2467c", "基线不得重生成（tag pre-surface-unification 版本）");
});

test("S4 迁移差分（pre-surface-unification → post_s4 快照）：差异恰好等于已确认清单；旧 `::` 路径无一落为字段链", () => {
  const accepted = (JSON.parse(readFileSync(ACCEPTED_PATH, "utf8")) as { accepted: { diff: string; reason: string }[] }).accepted;
  assert.ok(accepted.every((a) => a.reason.length > 0), "每条已确认差异必须附理由");
  const notes: MigrationNotes = { reclassified: [], unresolved: [] };
  // S4 落地后语料继续演进（S5 起），S4 的证据固定为两份冻结快照之间的差分
  const postS4 = JSON.parse(readFileSync(join(repoRootDir, "compiler/tests/surface/baseline/post_s4.json"), "utf8")) as SurfaceExport;
  const diffs = compareSurface(baseline, postS4, notes);
  assert.deepEqual(diffs, accepted.map((a) => a.diff), `与已确认清单不一致：\n${diffs.join("\n")}`);
  assert.ok(!diffs.some((d) => /\[path\]：L\d+ path\(([^)]*)\) ≠ L\d+ chain\(\1\)/.test(d)), "resolved AST 差分：旧 path 不得落为 chain");
  // 改判与不可解析单列（不算差异）：数量变化即需复核
  assert.equal(notes.reclassified.length, 20, notes.reclassified.join("\n"));
  assert.equal(notes.unresolved.length, 4, notes.unresolved.join("\n"));
});

test("ABI 对照表：abi_strings.json 与基线推导一致，新串 = 旧串 `::` → `.`，码值 = fnv1a32(新串)", () => {
  const onDisk = JSON.parse(readFileSync(ABI_PATH, "utf8"));
  assert.deepEqual(onDisk, abiTable());
  for (const e of abiTable().entries) {
    assert.equal(e.new, e.old.split("::").join("."));
    assert.equal(e.newCode, fnv1a32(e.new));
    assert.notEqual(e.newCode, e.oldCode);
  }
});

test("compareSurface 迁移模式：旧 path 落为 chain 报差异；chain → path 记改判；ABI 未改写报差异", () => {
  const seg = (path: string) => ({
    index: 0,
    fenceKind: "jn",
    diagnostics: 0,
    streams: { type: [], path: [{ line: 1, term: path }], new: [], drop: [], decl: [] },
  });
  const mk = (path: string, abi: string): SurfaceExport => ({
    files: [{ file: "a.jn", segments: [seg(path)], abi: [{ key: abi, code: fnv1a32(abi) }], outside: {} } as SurfaceFile],
  });
  const base = mk("path(E.V)", "m::E");
  const n1: MigrationNotes = { reclassified: [], unresolved: [] };
  assert.deepEqual(compareSurface(base, mk("path(E.V)", "m.E"), n1), []);
  assert.deepEqual(compareSurface(base, mk("chain(E.V)", "m.E"), n1), ["a.jn#0[path]：L1 path(E.V) ≠ L1 chain(E.V)"]);
  assert.ok(compareSurface(base, mk("path(E.V)", "m::E"), n1)[0].startsWith("a.jn[abi]"));
  const n2: MigrationNotes = { reclassified: [], unresolved: [] };
  assert.deepEqual(compareSurface(mk("chain(T.new)", "m::E"), mk("path(T.new)", "m.E"), n2), []);
  assert.equal(n2.reclassified.length, 1);
  assert.deepEqual(compareSurface(mk("path(x.y)", "m::E"), mk("unresolved(x.y)", "m.E"), n2), []);
  assert.equal(n2.unresolved.length, 1);
});

// ---- S5：相对 S4 后基线只允许补标注 ------------------------------------------
// S5 落地后语料继续演进，S5 的证据固定为两份冻结快照之间的差分（同 S4 测试）
test("S5 补标注差分（post_s4 → post_s5 快照）：差异恰好等于 accepted_diffs_s5.json；补标注 23 处", () => {
  const path = join(repoRootDir, "compiler/tests/surface/baseline/post_s4.json");
  assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"), "5fff750db4289322d341182397172b9f7a6cb0273d9e5f5393d7b0a9ed3d387e", "post_s4 基线不得重生成（tag surface-s4 内容）");
  const s5path = join(repoRootDir, "compiler/tests/surface/baseline/post_s5.json");
  assert.equal(createHash("sha256").update(readFileSync(s5path)).digest("hex"), "7540c27cb532ff83a3766303cdc2e73e39e4236b1760ec33e3a82e2321e5224c", "post_s5 基线不得重生成（tag surface-s5 内容）");
  const accepted = (JSON.parse(readFileSync(join(repoRootDir, "compiler/tests/surface/accepted_diffs_s5.json"), "utf8")) as { accepted: { diff: string; reason: string }[] }).accepted;
  assert.ok(accepted.every((a) => a.reason.length > 0));
  const r = compareAnnotationOnly(JSON.parse(readFileSync(path, "utf8")) as SurfaceExport, JSON.parse(readFileSync(s5path, "utf8")) as SurfaceExport);
  assert.deepEqual(r.diffs, accepted.map((a) => a.diff), r.diffs.join("\n"));
  assert.equal(r.annotated, 23);
});

// ---- 1C 文法缺口：pre_1c → post_1c 只许“解析得更多” -------------------------
test("1C 差分（pre_1c → post_1c 快照）：每段诊断数不增；基线零诊断段五流不变；变化段 15 个", () => {
  const load = (n: string, sha: string): SurfaceExport => {
    const path = join(repoRootDir, `compiler/tests/surface/baseline/${n}.json`);
    assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"), sha, `${n} 基线不得重生成`);
    return JSON.parse(readFileSync(path, "utf8")) as SurfaceExport;
  };
  const pre = load("pre_1c", "75bff2a29e0b421574308d959795b824d44230100a1965b30240f97cd6ea1edd");
  const post = load("post_1c", "70d2571278b1f2d85d9649894897c8bfc878fbbb182ec8de96ddc6a2d1051791");
  const byFile = new Map(post.files.map((f) => [f.file, f]));
  let changed = 0;
  for (const bf of pre.files) {
    const cf = byFile.get(bf.file);
    if (cf === undefined) throw new Error(`${bf.file} 在 post_1c 中缺失`);
    assert.equal(cf.segments.length, bf.segments.length, `${bf.file} 段数不变`);
    bf.segments.forEach((bs, i) => {
      const cs = cf.segments[i];
      assert.ok(cs.diagnostics <= bs.diagnostics, `${bf.file}#${bs.index} 诊断数增加 ${bs.diagnostics}→${cs.diagnostics}`);
      const same = (["type", "path", "new", "drop", "decl"] as const).every(
        (k) => bs.streams[k].map((x) => x.term).join("|") === cs.streams[k].map((x) => x.term).join("|"),
      );
      if (bs.diagnostics === 0) assert.ok(same, `${bf.file}#${bs.index} 原零诊断段五流变化`);
      if (!same || cs.diagnostics !== bs.diagnostics) changed += 1;
    });
  }
  assert.equal(changed, 15);
});

// ---- 2026-10-25 规范目录重组（V2）：只移动、不改内容 ---------------------------
test("目录重组差分（post_1c → post_reorg 快照，按 reorg_rename_map 换算路径）：44 文件除行号外逐项相等；被合并的两份旧索引无代码段", () => {
  const load = (n: string, sha: string): SurfaceExport => {
    const path = join(repoRootDir, `compiler/tests/surface/baseline/${n}.json`);
    assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"), sha, `${n} 基线不得重生成`);
    return JSON.parse(readFileSync(path, "utf8")) as SurfaceExport;
  };
  const pre = load("post_1c", "70d2571278b1f2d85d9649894897c8bfc878fbbb182ec8de96ddc6a2d1051791"); // 重组前语料即 post_1c，同一文件
  const post = load("post_reorg", "512fae14cdb95e7c17e50952dc558d6298631cb74c34ceedbc38bdb58a7734b1");
  const map = JSON.parse(readFileSync(join(repoRootDir, "compiler/tests/surface/reorg_rename_map.json"), "utf8")) as {
    fmap: Record<string, string>;
    merged: Record<string, string>;
  };
  const noLines = (x: unknown): string =>
    JSON.stringify(x, (k, v) => (k === "line" || k === "fenceLine" || k === "lineOffset" ? undefined : v));
  const byFile = new Map(post.files.map((f) => [f.file, f]));
  let equal = 0;
  for (const f of pre.files) {
    if (f.file in map.merged) {
      assert.equal(f.segments.length, 0, `${f.file} 被合并却含代码段`);
      continue;
    }
    const g = byFile.get(map.fmap[f.file] ?? f.file);
    if (g === undefined) throw new Error(`${f.file} 在 post_reorg 中缺失`);
    byFile.delete(g.file);
    assert.equal(noLines({ s: g.segments, o: g.outside, a: g.abi }), noLines({ s: f.segments, o: f.outside, a: f.abi }), `${f.file} 内容变化`);
    equal += 1;
  }
  assert.deepEqual([...byFile.keys()], [], "post_reorg 多出文件");
  assert.equal(equal, 44);
});

// ---- 语法层正反例（S4 细化计划 §6 第 4 条） -----------------------------------
const M = (body: string): string => `module t\n${body}\n`;
function parseDiags(src: string): string[] {
  const lr = lex(src, "t.jn");
  const pr = parseTokens(lr.tokens, "t.jn");
  return [...lr.diagnostics.map((d) => d.message), ...pr.diagnostics.map((d) => `${d.code ?? ""} ${d.message}`.trim())];
}
function semaCodes(src: string): string[] {
  const pr = parseTokens(lex(src, "t.jn").tokens, "t.jn");
  assert.deepEqual(pr.diagnostics.filter((d) => d.code === undefined), [], "语料应能解析");
  return checkModule(pr.file).map((d) => d.code);
}

test("E0110：`::` 报门禁并按 `.` 恢复（表达式、类型、导入三处）", () => {
  const ds = parseDiags(M(`import std::io::{read}\nfn f(r: std::io::Reader) -> void {\n  val e = NetError::Refused\n}`));
  assert.equal(ds.filter((d) => d.startsWith("E0110")).length, 5, ds.join("\n"));
  assert.equal(ds.filter((d) => !d.startsWith("E0110")).length, 0, ds.join("\n"));
});

test("E0223：own 连续叠用（new 操作数与调用实参）", () => {
  const ds = parseDiags(M(`fn f(own p: heap Node) -> void {\n  val q: heap Node = new heap own own p\n  g(own own p)\n}`));
  assert.equal(ds.filter((d) => d.startsWith("E0223")).length, 2, ds.join("\n"));
});

test("E0111：drop(x) 门禁；用户自定义 drop 函数按普通调用；drop x 为语句", () => {
  assert.ok(semaCodes(M(`fn f(own p: heap Node) -> void {\n  drop(p)\n}`)).includes("E0111_FORBIDDEN_FN_STYLE_DROP"));
  assert.ok(!semaCodes(M(`fn drop(x: i64) -> void {}\nfn f() -> void {\n  drop(1)\n}`)).includes("E0111_FORBIDDEN_FN_STYLE_DROP"));
  const pr = parseTokens(lex(M(`fn f(own p: heap Node) -> void {\n  drop p\n}`), "t.jn").tokens, "t.jn");
  const fn = pr.file.items[0];
  assert.ok(fn.kind === "FnDecl" && fn.body !== null && fn.body.stmts[0].kind === "DropStmt");
});

test("E0316：值绑定遮蔽导入成员 / 模块；泛型形参遮蔽模块；值绑定之间允许遮蔽", () => {
  assert.ok(semaCodes(M(`import std.io.{read}\nfn f() -> void {\n  val read = 1\n}`)).includes("E0316_NAME_SHADOWS_OUTER_NAME"));
  assert.ok(semaCodes(M(`import std.http\nfn f(http: i64) -> void {}`)).includes("E0316_NAME_SHADOWS_OUTER_NAME"));
  assert.ok(semaCodes(M(`import std.http\nfn f<http>(x: http.Frame) -> void {}`)).includes("E0316_NAME_SHADOWS_OUTER_NAME"));
  assert.ok(semaCodes(M(`struct Point {\n  x: i64\n}\nfn f() -> void {\n  match y {\n    Point -> 0\n    _ -> 1\n  }\n}`)).includes("E0316_NAME_SHADOWS_OUTER_NAME"), "模式绑定遮蔽类型");
  assert.ok(!semaCodes(M(`fn f(x: i64) -> void {\n  val x = 2\n}`)).includes("E0316_NAME_SHADOWS_OUTER_NAME"));
});

test("E0317：同一作用域内类型与值声明同名", () => {
  assert.ok(semaCodes(M(`struct Point {\n  x: i64\n}\nfn Point() -> void {}`)).includes("E0317_DUPLICATE_NAME"));
});

test("E0318：泛型实参附着于模块段；Self.Frame / T.Iter.Item / Foo<T>.Output / m.Foo<T>.Output 可解析", () => {
  assert.ok(semaCodes(M(`fn f(x: std<i64>.codec.Foo) -> void {}`)).includes("E0318_GENERIC_ARGS_ON_MODULE"));
  const ok = parseDiags(M(`fn f(a: Self.Frame, b: T.Iter.Item, c: Foo<T>.Output, d: m.Foo<T>.Output) -> void {}`));
  assert.deepEqual(ok, []);
});

test("名字解析分类：变体 / 关联函数 / 模块成员去糖为 opaque，字段链照常（所有权不读错路径）", () => {
  const src = M(`error NetError {\n  Refused\n}\nstruct S {\n  v: i64\n}\nfn take(own p: heap S) -> void {}\nfn f(own p: heap S) -> void {\n  val e = NetError.Refused\n  take(own p)\n  val n = p.v\n}`);
  assert.ok(semaCodes(src).includes("E0201_USE_AFTER_OWN"), "字段链 p.v 仍按值根检查");
  const src2 = M(`error NetError {\n  Refused\n}\nfn f() -> void {\n  val e = NetError.Refused\n  val e2 = NetError.Refused\n}`);
  assert.ok(!semaCodes(src2).includes("E0201_USE_AFTER_OWN"), "变体路径不是对局部值 NetError 的字段访问");
});

test("条件位置抑制全部构造形态；[a][0] 与 [3]i64 { … } 消歧", () => {
  for (const cond of ["x == Point", "x == i64", "ok"]) {
    assert.deepEqual(parseDiags(M(`fn f() -> void {\n  if ${cond} {\n    g()\n  }\n}`)), [], cond);
  }
  const pr = parseTokens(lex(M(`fn f() -> void {\n  val a = [x][0]\n  val b = [3]i64 { 1, 2, 3 }\n}`), "t.jn").tokens, "t.jn");
  assert.deepEqual(pr.diagnostics, []);
  const fn = pr.file.items[0];
  if (fn.kind !== "FnDecl" || fn.body === null) assert.fail("应解析出带体的 fn");
  const [a, b] = fn.body.stmts;
  assert.ok(a.kind === "ValStmt" && a.value.kind === "IndexExpr");
  assert.ok(b.kind === "ValStmt" && b.value.kind === "ConstructExpr" && b.value.head.kind === "ArrayHead");
});

test("门禁：new heap / new stack / new(...) 选项合法；其余类型头与恢复形态报 E0109（S2.1）", () => {
  const gate = (body: string): string[] => featureGate(parseTokens(lex(M(`fn f() -> void {\n  ${body}\n}`), "t.jn").tokens, "t.jn").file).map((g) => g.production);
  assert.deepEqual(gate(`val p = new heap Packet { id: 1 }`), []);
  assert.deepEqual(gate(`val p = new shared own raw`), ["NewHead"]);
  assert.deepEqual(gate(`val p = new(level: 3) heap Packet { id: 1 }`), []); // S2.1：选项括注放开，合法性归 E0308
  assert.deepEqual(gate(`val s = new stack [n]u8 { fill: 0 }`), []); // S2.1：stack 头放开
  assert.deepEqual(gate(`val c = new heap fn() => 0`), []); // S1.3：堆闭包放开
  assert.deepEqual(gate(`val w = new raw own p`), ["NewHeadRecovery"]);
});

test("new 上下文关键字：变量名 new、方法 Vec.new() 不受影响；前瞻不跨语句终结", () => {
  assert.deepEqual(parseDiags(M(`fn f() -> void {\n  val new = 1\n  val v = Vec.new()\n  val w = new + 1\n}`)), []);
});

runSpecAuditTests(test);

console.log(`\n${passed} 个自检用例全部通过。`);
