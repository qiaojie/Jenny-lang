// ============================================================================
// lexer + fence_extractor 自检语料（C1.2）：node tests/lexer/run_tests.ts
// 正例：§1 词法类别 / ASI 三条规则 / 围栏提取行号映射；
// 反例：未闭合字符串·字符·块注释·围栏、非法转义、非法 `_` 分隔。
// ============================================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lex, type Token } from "../../src/frontend/lexer.ts";
import { decodeJennyCharCodePoint, decodeJennyCharLit, decodeJennyStringLit, encodeJennyStringLit } from "../../src/core/string_lit.ts";
import { E0119 } from "../../src/frontend/forbid.ts";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { renderSpan } from "../../src/frontend/span.ts";
import { KEYWORDS } from "../../src/grammar/jenny_grammar.spec.ts";

const corpusDir = join(import.meta.dirname);
let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/** 便捷：取 token 流（剔除 eof），并断言零诊断 */
function tokensOf(src: string, file = "test.jn"): Token[] {
  const r = lex(src, file);
  assert.deepEqual(r.diagnostics, [], r.diagnostics.map((d) => d.message).join("\n"));
  return r.tokens.filter((t) => t.kind !== "eof");
}

/** semi token 的值序列（asi 标记保持） */
const semiFlags = (ts: Token[]) => ts.filter((t) => t.kind === "semi").map((t) => t.asi);

// ---------------------------------------------------------------------------
// 关键字与标识符
// ---------------------------------------------------------------------------

test("关键字查表识别（含 Self 保留字；try 自 2026-11-02 是普通标识符；ident 不误判）", () => {
  const ts = tokensOf("try Self own mut val fn if else match guard yield uncheck mask some ok err null never void literalx tryx");
  const kw = ts.filter((t) => t.kind === "keyword").map((t) => t.value);
  assert.deepEqual(kw, ["Self", "own", "mut", "val", "fn", "if", "else", "match", "guard", "yield", "uncheck", "mask", "null", "never", "void"]);
  assert.deepEqual(
    ts.filter((t) => t.kind === "ident").map((t) => t.value),
    ["try", "some", "ok", "err", "literalx", "tryx"], // some/ok/err 自 2026-10-25 为上下文关键字（E1）；前缀命中不得误判：literalx/tryx 是 ident
  );
});

test("语法表 49 个关键字全部被识别为 keyword", () => {
  const src = KEYWORDS.map((k) => k.word).join(" ");
  const ts = tokensOf(src);
  assert.equal(ts.filter((t) => t.kind === "keyword").length, 49);
});

// ---------------------------------------------------------------------------
// 字面量
// ---------------------------------------------------------------------------

test("整数：十进制 / 0x / 0b / 0o / 下划线分隔", () => {
  const ts = tokensOf("0 42 1_000_000 0xFF_A0 0b1010 0o777");
  assert.deepEqual(
    ts.map((t) => [t.kind, t.value]),
    [
      ["int", "0"], ["int", "42"], ["int", "1_000_000"],
      ["int", "0xFF_A0"], ["int", "0b1010"], ["int", "0o777"],
    ],
  );
});

test("浮点：小数 / 指数；`1..5` 不切成浮点（区间算符优先）", () => {
  const ts = tokensOf("3.14 6.02e23 1.5e-3 1..5 0..=9");
  assert.deepEqual(
    ts.map((t) => [t.kind, t.value]),
    [
      ["float", "3.14"], ["float", "6.02e23"], ["float", "1.5e-3"],
      ["int", "1"], ["op", ".."], ["int", "5"],
      ["int", "0"], ["op", "..="], ["int", "9"],
    ],
  );
});

test("反例：进制前缀缺数字 / `_` 两侧非数字 → 诊断", () => {
  assert.ok(lex("0x", "t.jn").diagnostics.some((d) => d.message.includes("0x")));
  assert.ok(lex("1_", "t.jn").diagnostics.some((d) => d.message.includes("`_`")));
  assert.ok(lex("1__2", "t.jn").diagnostics.some((d) => d.message.includes("`_`")));
});

test("字符串：转义 \\t \\\" \\\\ \\n；字符：'x' '\\n'", () => {
  const ts = tokensOf(`"a\\tb\\"c\\\\" 'x' '\\n'`);
  assert.deepEqual(ts[0], { ...ts[0], kind: "string", value: `"a\\tb\\"c\\\\"` });
  assert.equal(ts[1].kind, "char");
  assert.equal(ts[1].value, "'x'");
  assert.equal(ts[2].value, "'\\n'");
});

test("P-35 品牌移除：'a / 'arena 触发词法迁移诊断且不产出 token，'a' 仍是字符字面量，'1x 仍报未闭合字符", () => {
  const r = lex("arena('a) BumpArena<'arena> 'a'", "t.jn");
  assert.equal(r.diagnostics.length, 2, r.diagnostics.map((d) => d.message).join("\n"));
  assert.ok(r.diagnostics.every((d) => d.message.includes("P-35") && d.message.includes("删去品牌参数")));
  const ts = r.tokens.filter((t) => t.kind !== "semi" && t.kind !== "eof");
  assert.deepEqual(ts.map((t) => [t.kind, t.value]), [
    ["ident", "arena"], ["punct", "("], ["punct", ")"],
    ["ident", "BumpArena"], ["op", "<"], ["op", ">"], ["char", "'a'"],
  ]);
  const unclosed = lex("val c: char = '1x", "t.jn");
  assert.ok(unclosed.diagnostics.some((d) => d.message.includes("未闭合的字符")));
});

test("上下文关键字：c / weak / heap 等按 ident 产出（next/00 §1.2）", () => {
  const ts = lex("c weak heap gc shared mutex", "t.jn").tokens.filter((t) => t.kind !== "semi" && t.kind !== "eof");
  assert.ok(ts.every((t) => t.kind === "ident"));
});

test("反例：未闭合字符串 / 未闭合字符 / 多字符字符 / 未知转义 → 诊断不崩溃", () => {
  assert.ok(lex('"abc', "t.jn").diagnostics.some((d) => d.message.includes("未闭合的字符串")));
  assert.ok(lex("'1", "t.jn").diagnostics.some((d) => d.message.includes("未闭合的字符")));
  assert.ok(lex("'ab'", "t.jn").diagnostics.some((d) => d.message.includes("恰好 1 个字符")));
  assert.ok(lex('"\\q"', "t.jn").diagnostics.some((d) => d.message.includes("未定义的转义")));
});

// ---------------------------------------------------------------------------
// 算符最长匹配
// ---------------------------------------------------------------------------

test("最长匹配：..= / ... / .. / . 与 |> / || / | 与 ?. / ?? / ?", () => {
  const ts = tokensOf("a..=b a...b a..b a.b a|>f a||b a|b a?.x a??b x?");
  assert.deepEqual(
    ts.filter((t) => t.kind === "op" || (t.kind === "punct" && t.value === "...")).map((t) => t.value),
    ["..=", "...", "..", ".", "|>", "||", "|", "?.", "??", "?"],
  );
});

test("最长匹配：-> => -= -= 与 :: : 与 << <= <", () => {
  const ts = tokensOf("a->b a=>b a-=b a::b a:b a<<2 a<=b a<b");
  assert.deepEqual(
    ts.filter((t) => t.kind === "op" || t.kind === "punct").map((t) => t.value),
    ["->", "=>", "-=", "::", ":", "<<", "<=", "<"],
  );
});

// ---------------------------------------------------------------------------
// 注释
// ---------------------------------------------------------------------------

test("注释：// 与 /* */ 跳过且不产生 token；注释内换行驱动 ASI", () => {
  const ts = tokensOf("val a = 1 // 注释\nval b = /* 块 */ 2");
  assert.deepEqual(ts.map((t) => t.value), ["val", "a", "=", "1", ";", "val", "b", "=", "2"]);
  assert.deepEqual(semiFlags(ts), [true]); // 行注释后的换行注入 ASI semi
});

test("反例：未闭合块注释 → 诊断；块注释不嵌套（首个 */ 闭合）", () => {
  assert.ok(lex("/* abc", "t.jn").diagnostics.some((d) => d.message.includes("未闭合的块注释")));
  // 不嵌套保守语义：/* a /* b */ 在首个 */ 闭合，残留 c */ 触发可诊断或按 token 处理
  const r = lex("val x = /* a /* b */ 1", "t.jn");
  assert.deepEqual(r.diagnostics, []);
  assert.ok(r.tokens.some((t) => t.value === "1"));
});

// ---------------------------------------------------------------------------
// ASI 状态机（next/00 §1.4 三条否定规则）
// ---------------------------------------------------------------------------

test("ASI 注入：两条 val 语句之间注入 semi（asi=true）", () => {
  const ts = tokensOf("val x = 1\nval y = 2");
  assert.deepEqual(ts.map((t) => t.value), ["val", "x", "=", "1", ";", "val", "y", "=", "2"]);
  assert.deepEqual(semiFlags(ts), [true]);
});

test("ASI 规则①：行尾为二元算符 / 逗号 / 冒号 / 箭头 → 不注入", () => {
  assert.deepEqual(semiFlags(tokensOf("val x = 1 +\n2")), []);
  assert.deepEqual(semiFlags(tokensOf("f(a,\nb)")), []);
  assert.deepEqual(semiFlags(tokensOf("val x:\ni64 = 1")), []);
  assert.deepEqual(semiFlags(tokensOf("fn f() ->\ni64 { 0 }")), []);
  assert.deepEqual(semiFlags(tokensOf("x |>\nf(_)")), []);
});

test("ASI 规则②：未闭合 ( ) / [ ] 内部换行不注入；闭合后恢复", () => {
  const ts = tokensOf("f(a +\nb,\nc)\nval z = 9");
  // f(...) 内部零注入；右括号后换行注入 1 个
  assert.deepEqual(semiFlags(ts), [true]);
  assert.equal(ts.filter((t) => t.kind === "semi")[0].span.startLine, 3);
});

test("ASI 规则③：下一行以 . / |> / else / requires 开头 → 不注入", () => {
  assert.deepEqual(semiFlags(tokensOf("obj\n.field")), []);
  assert.deepEqual(semiFlags(tokensOf("x\n|> f(_)")), []);
  assert.deepEqual(semiFlags(tokensOf("if c { a }\nelse { b }")), []);
  // 契约子句行首续行（requires 前不注入）；`{` 不在 §1.4 规则③集合内，
  // 故契约行与块之间的换行按规范字面注入 semi（冗余 semi 由 parser 跳过）
  assert.deepEqual(semiFlags(tokensOf("fn f() -> i64\nrequires x > 0\n{ 0 }")), [true]);
});

test("ASI 边界：显式 `;` 后换行不重复注入；空行不产生多个 semi", () => {
  const ts = tokensOf("val x = 1;\n\n\nval y = 2");
  assert.deepEqual(semiFlags(ts), [false]); // 只有一个显式 `;`
  const ts2 = tokensOf("val x = 1\n\n\nval y = 2");
  assert.deepEqual(semiFlags(ts2), [true]); // 空行只注入一次
});

test("ASI 边界：文件开头与 EOF 前不注入；`}` 后换行注入", () => {
  const ts = tokensOf("\n\nif c {\n}\nval y = 2");
  assert.deepEqual(semiFlags(ts), [true, true]); // } 后、} 行内 c { 后各一处
  const raw = lex("\n\nif c {\n}\nval y = 2", "t.jn").tokens;
  assert.equal(raw[raw.length - 1].kind, "eof"); // EOF 收尾，其前不再注入 semi
});

// ---------------------------------------------------------------------------
// span 行列号抽样（人工核对）
// ---------------------------------------------------------------------------

test("span：多行 token 行列号精确（1-based，end 含末字符）", () => {
  const ts = tokensOf("val x = 12\n  val long_name = 0xFF");
  const x = ts.find((t) => t.value === "12")!;
  assert.deepEqual([x.span.startLine, x.span.startCol, x.span.endLine, x.span.endCol], [1, 9, 1, 10]);
  const ln = ts.find((t) => t.value === "long_name")!;
  assert.deepEqual([ln.span.startLine, ln.span.startCol, ln.span.endLine, ln.span.endCol], [2, 7, 2, 15]);
  const hex = ts.find((t) => t.value === "0xFF")!;
  assert.deepEqual([hex.span.startLine, hex.span.startCol, hex.span.endCol], [2, 19, 22]);
});

test("span：renderSpan 输出凶案现场（行号 gutter + ^ 下划线）", () => {
  const src = "val x = 12\nval y = 13";
  const r = lex(src, "demo.jn");
  const t = r.tokens.find((t) => t.value === "13")!;
  const out = renderSpan(src.split("\n"), t.span, "演示诊断");
  assert.ok(out.includes(" --> demo.jn:2:9"));
  assert.ok(out.includes("2 | val y = 13"));
  assert.ok(out.includes("^^ 演示诊断"));
});

// ---------------------------------------------------------------------------
// 语料模块：全类别零诊断 + 抽样 span 人工核对
// ---------------------------------------------------------------------------

test("语料 mvp_sample.jn：零诊断、token 流完整、抽样 span 核对", () => {
  const file = join(corpusDir, "corpus", "mvp_sample.jn");
  const src = readFileSync(file, "utf8");
  const r = lex(src, "mvp_sample.jn");
  assert.deepEqual(r.diagnostics, [], r.diagnostics.map((d) => `${d.message} @${d.span.startLine}:${d.span.startCol}`).join("\n"));
  const ts = r.tokens.filter((t) => t.kind !== "eof");
  // 抽样人工核对：第 23 行 `    val hex = 0xFF_A0`
  const hex = ts.find((t) => t.value === "0xFF_A0")!;
  assert.deepEqual([hex.span.startLine, hex.span.startCol, hex.span.endCol], [23, 15, 21]);
  // 第 1 行 `module sample.lex`：路径分隔 `.` 在 col 14（S4 起 `::` 删除）
  const dot = ts.find((t) => t.value === "." && t.span.startLine === 1)!;
  assert.deepEqual([dot.span.startLine, dot.span.startCol], [1, 14]);
  // 第 21 行 `    requires pos >= 0`：行首 requires 触发规则③ → 其前无 ASI semi
  const req = ts.find((t) => t.value === "requires")!;
  assert.equal(req.span.startLine, 21);
  const reqIdx = ts.indexOf(req);
  assert.notEqual(ts[reqIdx - 1].kind, "semi");
  // `for i in 0..10` 行（第 35 行）末尾 int 10 后注入 ASI semi
  const ten = ts.find((t) => t.value === "10" && t.span.startLine === 35)!;
  assert.equal(ts[ts.indexOf(ten) + 1].kind, "punct"); // 后跟 `{`
  // 字符串 token 原文保留（含引号与转义，供 Printer 往返）
  const str = ts.find((t) => t.kind === "string")!;
  assert.equal(str.value, '"a\\tb\\"c\\\\"');
});

// ---------------------------------------------------------------------------
// fence_extractor
// ---------------------------------------------------------------------------

test("fence：jenny_decl / jenny_test 双区提取，行号映射精确", () => {
  const jni = [
    "# 模块蓝图", // 1
    "", // 2
    "```jenny_decl", // 3
    "pub fn f(x: i64) -> i64", // 4
    "", // 5
    "```", // 6
    "说明文字", // 7
    "```jenny_test", // 8
    "f(1) => 1", // 9
    "```", // 10
  ].join("\n");
  const r = extractSegments(jni, "m.jni");
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.segments.length, 2);
  assert.equal(r.segments[0].fenceKind, "jenny_decl");
  assert.equal(r.segments[0].lineOffset, 4); // 代码第 1 行 = 原文件第 4 行
  assert.equal(r.segments[0].code, "pub fn f(x: i64) -> i64\n");
  assert.equal(r.segments[1].fenceKind, "jenny_test");
  assert.equal(r.segments[1].lineOffset, 9);
});

test("fence：兼容单块 ```jenny；信息串大小写不敏感；非 Jenny 围栏跳过", () => {
  const jni = "```JENNY\nval a = 1\n```\n\n```ebnf\nX = \"a\";\n```\n";
  const r = extractSegments(jni, "m.jni");
  assert.equal(r.segments.length, 1);
  assert.equal(r.segments[0].fenceKind, "jenny");
  assert.equal(r.segments[0].lineOffset, 2);
});

test("fence：四反引号围栏内嵌套三反引号不误闭合", () => {
  const jni = "````jenny_decl\nval a = 1\n```\nval b = 2\n````\n";
  const r = extractSegments(jni, "m.jni");
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.segments.length, 1);
  assert.equal(r.segments[0].code, "val a = 1\n```\nval b = 2");
  assert.equal(r.segments[0].lineOffset, 2);
});

test("fence 反例：未闭合围栏 → 诊断（不崩溃，不给错位段）", () => {
  const r = extractSegments("```jenny_decl\nval a = 1\n", "m.jni");
  assert.equal(r.segments.length, 0);
  assert.equal(r.diagnostics.length, 1);
  assert.ok(r.diagnostics[0].message.includes("未闭合"));
  assert.equal(r.diagnostics[0].line, 1);
});

test("fence：CRLF/LF 混合样本行号映射保持物理行", () => {
  const jni = "# t\r\n\r\n```jenny_decl\r\nval a = 1\r\n```\r\n混合\n```jenny_test\nf => 1\n```\n";
  const r = extractSegments(jni, "crlf.jni");
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.segments[0].lineOffset, 4);
  assert.equal(r.segments[0].code, "val a = 1"); // split(/\r?\n/) 已剥离 \r，输出行尾统一 LF
  assert.equal(r.segments[1].lineOffset, 8);
  // 提取出的代码段 lex 后 span 行号 + lineOffset 应锚定回原文件
  const lr = lex(r.segments[0].code, "crlf.jni");
  const valTok = lr.tokens[0];
  assert.equal(valTok.span.startLine + r.segments[0].lineOffset - 1, 4);
});

test("fence：.jn 文件整块作为代码段（无围栏，lineOffset=1）", () => {
  const src = readFileSync(join(corpusDir, "corpus", "mvp_sample.jn"), "utf8");
  const r = extractSegments(src, "mvp_sample.jn");
  assert.equal(r.segments.length, 1);
  assert.equal(r.segments[0].fenceKind, "jn");
  assert.equal(r.segments[0].lineOffset, 1);
});

test("fence：S2.8-1 解析 expect= / expect=- / skip=m6 与非法属性落 unknownAttrs", () => {
  const md = [
    "```jenny expect=E0322,W0306",
    "val a = 1",
    "```",
    "```jenny expect=-",
    "val b = 2",
    "```",
    "```jenny skip=m6",
    "async fn c() -> void {}",
    "```",
    "```jenny foo=bar skip=m99 expect=",
    "val d = 4",
    "```",
  ].join("\n");
  const r = extractSegments(md, "spec.md");
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.segments.length, 4);
  assert.deepEqual(r.segments[0].expect, ["E0322", "W0306"]);
  assert.equal(r.segments[0].unknownAttrs, undefined);
  assert.deepEqual(r.segments[1].expect, []);
  assert.equal(r.segments[2].skip, "m6");
  assert.deepEqual(r.segments[3].unknownAttrs, ["foo=bar", "skip=m99", "expect="]);
});

// ---------------------------------------------------------------------------
// P-06 v2.2 P06-1：反引号单/多行免转义字面量、统一编解码双射、ASI 与 E0119
// ---------------------------------------------------------------------------

test("P06-1 编解码双射：7 种规范转义优先、C0/DEL 用 \\u{...}、UTF-8/emoji 无损、字符转义全集", () => {
  const samples = [
    "",
    "plain ascii",
    'quote" and \'single\' and `backtick` and \\slash\\',
    "line1\nline2\r\t\0end",
    "\x01\x1b\x7f",
    "中文 UTF-8 与 🚀 emoji 混合\n\\\"\0\x01\x1b\x7f",
  ];
  for (const s of samples) {
    const enc = encodeJennyStringLit(s);
    assert.equal(enc[0], '"');
    assert.equal(enc[enc.length - 1], '"');
    assert.equal(decodeJennyStringLit(enc), s, `双射失败：${JSON.stringify(s)} -> ${enc}`);
    // 重新过词法器零诊断且产出一致解码
    const lr = lex(enc, "rt.jn");
    assert.deepEqual(lr.diagnostics, [], `编码串应可被词法器零诊断重读：${enc}`);
    assert.equal(decodeJennyStringLit(lr.tokens[0]!.value), s);
  }
  // 优先使用 7 种规范转义（单引号不转义，仅 C0/DEL 用 \u{...}）
  assert.equal(encodeJennyStringLit("\\\"\n\t\r\0'"), '"\\\\\\"\\n\\t\\r\\0\'"');
  assert.equal(encodeJennyStringLit("\x01\x1b\x7f"), '"\\u{1}\\u{1b}\\u{7f}"');
  // 字符字面量解码全集（含 D251）
  assert.equal(decodeJennyCharCodePoint("'\\u{10FFFF}'"), 0x10ffff);
  assert.equal(decodeJennyCharCodePoint("'\\u{5A}'"), 0x5a);
  assert.equal(decodeJennyCharCodePoint("'\\0'"), 0);
  assert.equal(decodeJennyCharLit("'\"'"), '"');
  assert.equal(decodeJennyCharLit("'\\\"'"), '"');
  assert.equal(decodeJennyCharLit("'\\''"), "'");
});

test("P06-1 单行反引号免转义：空串 / 单反引号 / 双反引号转义 / 反斜杠与双引号原样保留", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["``", ""],
    ["````", "`"],
    ["`a``b`", "a`b"],
    ["```a```", "`a`"],
    ['`C:\\dir\\"a"\\``ok```', 'C:\\dir\\"a"\\`ok`'],
    ["`  keep spaces  `", "  keep spaces  "],
    ["`中文\\n不转义\\t\\0`", "中文\\n不转义\\t\\0"],
  ];
  for (const [src, want] of cases) {
    const ts = tokensOf(src);
    assert.equal(ts.length, 1, src);
    assert.equal(ts[0]!.kind, "string");
    assert.equal(ts[0]!.rawString, true);
    assert.equal(decodeJennyStringLit(ts[0]!.value), want, src);
  }
});

test("P06-1 多行反引号缩进剥离：8 项边界情形（双反引号独占行 / 首行非空 / K=0 / 纯空白行 / CRLF / 独立 CR / 空多行 / 尾随换行）", () => {
  // ③ 含连续双反引号且独占行
  const r3 = tokensOf("`\n  ````\n  ``\n  `");
  assert.equal(decodeJennyStringLit(r3[0]!.value), "``\n`");
  // ④ 首行非空且后续行剥缩进
  const r4 = tokensOf("`first\n    second\n  `");
  assert.equal(decodeJennyStringLit(r4[0]!.value), "first\n  second");
  // ⑤ 闭合 ` 在第 0 列（K=0）
  const r5 = tokensOf("`\n  a\nb\n`");
  assert.equal(decodeJennyStringLit(r5[0]!.value), "  a\nb");
  // ⑥ 含空行与纯空白正文行（短于 K 与长于 K 均归一为空串）
  const r6 = tokensOf("`\n    a\n\n  \n      \n    b\n    `");
  assert.equal(decodeJennyStringLit(r6[0]!.value), "a\n\n\n\nb");
  // ⑧ CRLF 与独立 CR 归一化
  const r8a = tokensOf("`\r\n  a\r\n  b\r\n  `");
  const r8b = tokensOf("`\r  a\r  b\r  `");
  assert.equal(decodeJennyStringLit(r8a[0]!.value), "a\nb");
  assert.equal(decodeJennyStringLit(r8b[0]!.value), "a\nb");
  // 空多行串与尾随换行
  assert.equal(decodeJennyStringLit(tokensOf("`\n`")[0]!.value), "");
  assert.equal(decodeJennyStringLit(tokensOf("`  \n  `")[0]!.value), "");
  assert.equal(decodeJennyStringLit(tokensOf("`\n  hello\n\n  `")[0]!.value), "hello\n");
});

test("P06-1 ASI 交互与跨行 span：return 后多行反引号串不误插 ASI 分号，endLine/endCol 精确落闭合反引号", () => {
  const src = "fn f() -> literal {\n  return `\n    hi\n  `\n  val x = 1\n}\n";
  const ts = tokensOf(src);
  const retIdx = ts.findIndex((t) => t.value === "return");
  assert.ok(retIdx >= 0);
  const strTok = ts[retIdx + 1]!;
  assert.equal(strTok.kind, "string", "return 与多行反引号串之间不得被串内换行污染注入 ASI 分号");
  assert.equal(strTok.newlineBefore, false);
  assert.deepEqual(
    [strTok.span.startLine, strTok.span.startCol, strTok.span.endLine, strTok.span.endCol],
    [2, 10, 4, 3],
  );
  // 闭合 ` 之后换行接 val x = 1 应正常注入 ASI semi
  assert.equal(ts[retIdx + 2]!.kind, "semi");
  assert.equal(ts[retIdx + 2]!.asi, true);
});

test("P06-1 E0119 精准诊断与锚点：闭合未独占行（含双反引号）、缩进不足、Space/Tab 混用与多违规行逐行定位", () => {
  // 末行闭合未独占行（仅报 1 条 E0119，指向闭合 ` 行列）
  const rClose = lex("val s = `\n  ok\n  bad`", "c.jn");
  assert.equal(rClose.diagnostics.length, 1);
  assert.equal(rClose.diagnostics[0]!.code, E0119);
  assert.equal(rClose.diagnostics[0]!.span.startLine, 3);
  assert.equal(rClose.diagnostics[0]!.span.startCol, 6);

  // 末行闭合前仅有双写反引号 ``（反引号是非空白字符，同样报 1 条 E0119）
  const rCloseTick = lex("val s = `\n  ok\n  ```", "ct.jn");
  assert.equal(rCloseTick.diagnostics.length, 1);
  assert.equal(rCloseTick.diagnostics[0]!.code, E0119);
  assert.equal(rCloseTick.diagnostics[0]!.span.startLine, 3);

  // 含独立 CR 且闭合未独占行 → 归一多行后报 E0119
  const rCr = lex("val s = `a\rb`", "cr.jn");
  assert.equal(rCr.diagnostics.length, 1);
  assert.equal(rCr.diagnostics[0]!.code, E0119);

  // 闭合合法后，两条违规正文行逐行报 E0119，分别指向第 3 行与第 5 行（后者为等长 4 Tab vs 4 Space 混用）
  const rMulti = lex("val s = `\n    ok\n  short\n    ok2\n\t\t\t\ttab\n    `", "m.jn");
  assert.equal(rMulti.diagnostics.length, 2);
  assert.equal(rMulti.diagnostics[0]!.code, E0119);
  assert.equal(rMulti.diagnostics[0]!.span.startLine, 3);
  assert.match(rMulti.diagnostics[0]!.message, /缩进不足/);
  assert.equal(rMulti.diagnostics[1]!.code, E0119);
  assert.equal(rMulti.diagnostics[1]!.span.startLine, 5);
  assert.match(rMulti.diagnostics[1]!.message, /Space\/Tab/);

  // 反向等长混用：闭合行为 2 Tab，正文为 2 Space，同样报 E0119
  const rRevMix = lex("val s = `\n\t\tok\n  space\n\t\t`", "rm.jn");
  assert.equal(rRevMix.diagnostics.length, 1);
  assert.equal(rRevMix.diagnostics[0]!.code, E0119);
  assert.equal(rRevMix.diagnostics[0]!.span.startLine, 3);
  assert.match(rRevMix.diagnostics[0]!.message, /Space\/Tab/);

  // 未闭合反引号串报普通词法错（code === undefined，下游映 E0105，不映 E0119）
  const rEof = lex("val s = ```", "eof.jn");
  assert.equal(rEof.diagnostics.length, 1);
  assert.equal(rEof.diagnostics[0]!.code, undefined);
});

test("P06-1 fence：四/五反引号 .jni jenny_test 围栏内嵌含三/四连续反引号独占行的多行反引号串无损提取", () => {
  // 场景 1：4 反引号外围栏内含 3 个连续反引号独占行（按 CommonMark ticks=3 < 4 不提前闭合）
  const jni4 = [
    "````jenny_test",
    "test \"raw with 3 backticks line\" {",
    "  val s: literal = `",
    "    ```",
    "  `",
    "}",
    "````",
  ].join("\n");
  const r4 = extractSegments(jni4, "raw4.jni");
  assert.deepEqual(r4.diagnostics, []);
  assert.equal(r4.segments.length, 1);
  assert.equal(r4.segments[0]!.fenceKind, "jenny_test");
  assert.ok(r4.segments[0]!.code.includes("    ```"));

  // 场景 2：5 反引号外围栏内嵌合法多行反引号串（内含 4 个连续反引号独占行 = 2 个字面反引号），提取 + lex 零诊断
  const jni5 = [
    "`````jenny_test",
    "test \"raw with 4 backticks line\" {",
    "  val s: literal = `",
    "    hello",
    "    ````",
    "  `",
    "}",
    "`````",
  ].join("\n");
  const r5 = extractSegments(jni5, "raw5.jni");
  assert.deepEqual(r5.diagnostics, []);
  assert.equal(r5.segments.length, 1);
  const lr = lex(r5.segments[0]!.code, "raw5.jni");
  assert.deepEqual(lr.diagnostics, [], lr.diagnostics.map((d) => d.message).join("\n"));
  const rawTok = lr.tokens.find((t) => t.kind === "string" && t.rawString === true)!;
  assert.equal(decodeJennyStringLit(rawTok.value), "  hello\n  ``");
});

test("P06-2 插值词法：f\"...\" 与 f`...` 令牌流、{{ / }} 转义、嵌套插值、槽内注释/换行与 E0119 多行缩进", () => {
  // 1) 普通 f"..." 多槽与 {{ / }} 转义
  const ts1 = tokensOf(`f"a={{ {x + 1} }} b={y}"`);
  assert.equal(ts1[0]?.kind, "interp_start");
  assert.equal(ts1[0]?.value, "a={ ");
  assert.equal(ts1[ts1.length - 1]?.kind, "interp_end");
  assert.equal(ts1[ts1.length - 1]?.value, "");
  assert.ok(ts1.some((t) => t.kind === "interp_mid" && t.value === " } b="));

  // 2) 零槽 f"plain {{x}}" 产出单个 interp_single
  const ts0 = tokensOf(`f"plain {{x}}"`);
  assert.equal(ts0.length, 1);
  assert.equal(ts0[0]?.kind, "interp_single");
  assert.equal(ts0[0]?.value, "plain {x}");

  // 3) 嵌套插值；槽内注释/换行被禁止（P-06 v2.2 §3.4.1）
  const tsNested = tokensOf(`f"outer {f"in {a}"} {b}"`);
  assert.equal(tsNested.filter((t) => t.kind === "interp_start").length, 2);
  assert.equal(tsNested.filter((t) => t.kind === "interp_end").length, 2);
  const badComment = lex(`f"x={a /* c */}"`, "f_cmt.jn");
  assert.ok(badComment.diagnostics.some((d) => d.message.includes("禁止注释")));
  const badNl = lex("f\"x={a\n+ b}\"", "f_nl.jn");
  assert.ok(badNl.diagnostics.length > 0);

  // 4) 多行 f`...` 缩进剥离（含反斜杠免转义与 `` 双反引号）
  const tsRaw = tokensOf("f`\n    line1 {x}\n    C:\\dir\\``ok``\n  `");
  assert.equal(tsRaw[0]?.kind, "interp_start");
  assert.equal(tsRaw[0]?.value, "  line1 ");
  assert.equal(tsRaw[tsRaw.length - 1]?.kind, "interp_end");
  assert.equal(tsRaw[tsRaw.length - 1]?.value, "\n  C:\\dir\\`ok`");

  // 5) 多行 f`...` 缩进不足报 E0119
  const badIndent = lex("val s: String = f`\n    ok {x}\n  bad\n    `", "f_indent.jn");
  assert.ok(badIndent.diagnostics.some((d) => d.code === E0119), badIndent.diagnostics.map((d) => d.message).join("\n"));

  // 6) 孤立 } 与未闭合插值槽报错
  const loneClose = lex(`f"a } b"`, "f_close.jn");
  assert.ok(loneClose.diagnostics.length > 0);
  const unclosedSlot = lex(`f"a {x"`, "f_unclosed.jn");
  assert.ok(unclosedSlot.diagnostics.length > 0);
});

console.log(`\n${passed} 个自检用例全部通过。`);
