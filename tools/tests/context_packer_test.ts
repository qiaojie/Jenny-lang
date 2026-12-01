// ============================================================================
// context_packer_test —— Orch-Std-2a 上下文打包器与脱敏/摘要格式化器单测
//
// 用法：node tools/tests/context_packer_test.ts
// 覆盖交接单 T-20261201-orch-std-2a-context-packer §2.4 全部 6 大场景及 FC-1～FC-3 防线。
// ============================================================================

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { extractSegments, isBlueprintFence } from "../../compiler/src/frontend/fence_extractor.ts";
import {
  buildModuleContextPack,
  collectReachableDepDeclarations,
  formatBlindTestFailureSummary,
  mergeAiJsonDiagnostics,
  parseCoderReply,
  stripJennyTestPreserveLines,
  validateBlueprintFile,
} from "../orchestrator/context_packer.ts";

let passed = 0;
const failures: string[] = [];

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    passed += 1;
    console.log("  ok    " + name);
    return;
  }
  failures.push(name);
  console.log("  FAIL  " + name + (detail === "" ? "" : "\n        " + detail.split("\n").join("\n        ")));
}

function expectThrows(name: string, fn: () => unknown, pattern?: RegExp): void {
  try {
    fn();
    expect(name, false, "期望抛错，但正常返回");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (pattern !== undefined && !pattern.test(msg)) {
      expect(name, false, `报错信息不匹配 ${pattern}: ${msg}`);
    } else {
      expect(name, true);
    }
  }
}

function runGroup(title: string, fn: () => void): void {
  console.log(`\n== ${title} ==`);
  try {
    fn();
  } catch (err) {
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    expect(`${title}（未捕获异常）`, false, msg);
  }
}

const byScript = resolve(import.meta.dirname, "../..");
const repoRoot = existsSync(join(byScript, "compiler/src/jenny.ts")) ? byScript : "";
if (repoRoot === "") {
  console.error("找不到源码仓库根目录");
  process.exit(1);
}

const tmpRoot = mkdtempSync(join(tmpdir(), "jenny_ctx_packer_test_"));
const writeRel = (root: string, rel: string, content: string): void => {
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, "utf8");
};

try {
  // -------------------------------------------------------------------------
  // 1. stripJennyTestPreserveLines（R1 + FC-2）
  // -------------------------------------------------------------------------
  runGroup("1. stripJennyTestPreserveLines（连围栏置空保行号）", () => {
    const interleaved = [
      "# Demo Module",
      "",
      "```jenny_decl",
      "module demo.inter",
      "pub fn first(x: i64) -> i64",
      "```",
      "",
      "说明文字",
      "",
      "```jenny_test",
      "first(1) => 2",
      "test \"secret check\" {",
      "  assert(first(99) == 100)",
      "}",
      "```",
      "",
      "第二段声明：",
      "```jenny_decl",
      "pub fn second(x: i64) -> i64",
      "```",
      "",
      "````jenny_test",
      "test \"nested backticks\" {",
      "  // 内部包含三反引号不应提前闭合：",
      "  // ```",
      "  assert(second(7) == 8)",
      "}",
      "````",
      "",
      "尾部说明",
    ].join("\n");

    const before = extractSegments(interleaved, "inter.jni");
    const res = stripJennyTestPreserveLines(interleaved, "inter.jni");
    const after = extractSegments(res.stripped, "inter.jni");

    expect("1.1 总行数严格不变", res.lineCount === interleaved.split("\n").length && res.stripped.split("\n").length === res.lineCount);
    expect("1.2 剥离段数为 2", res.removedSegments === 2, `got ${res.removedSegments}`);
    expect("1.3 剥离后无围栏诊断", after.diagnostics.length === 0, JSON.stringify(after.diagnostics));
    expect(
      "1.4 剥离后 jenny_test 段数严格为 0",
      after.segments.filter((s) => s.fenceKind === "jenny_test").length === 0,
    );
    expect(
      "1.5 剥离后源码不再含测试文本或围栏标记",
      !res.stripped.includes("jenny_test") && !res.stripped.includes("secret check") && !res.stripped.includes("nested backticks"),
    );

    const beforeDecls = before.segments.filter((s) => isBlueprintFence(s.fenceKind));
    const afterDecls = after.segments.filter((s) => isBlueprintFence(s.fenceKind));
    expect("1.6 jenny_decl 段数一致", beforeDecls.length === 2 && afterDecls.length === 2);
    expect(
      "1.7 全部 jenny_decl 段 lineOffset 1:1 严格不变",
      beforeDecls.every((b, idx) => afterDecls[idx]?.lineOffset === b.lineOffset && afterDecls[idx]?.code === b.code),
      JSON.stringify({ before: beforeDecls.map((x) => x.lineOffset), after: afterDecls.map((x) => x.lineOffset) }),
    );

    // 外层四反引号非 jenny_test 文档块内含三反引号 jenny_test 示例时，不得破坏外层块且仍零 jenny_test 段
    const outerNonTestFence = [
      "# Doc",
      "````markdown",
      "```jenny_test",
      "example(1) => 1",
      "```",
      "````",
      "```jenny_decl",
      "pub fn keep() -> i64",
      "```",
      "```jenny_test",
      "keep() => 1",
      "```",
    ].join("\n");
    const resOuter = stripJennyTestPreserveLines(outerNonTestFence, "outer.jni");
    const afterOuter = extractSegments(resOuter.stripped, "outer.jni");
    expect("1.8 四反引号非测试围栏内示例不被误拆且仅剥真实 jenny_test", resOuter.removedSegments === 1 && afterOuter.diagnostics.length === 0);
    expect(
      "1.9 外层非测试围栏场景下 jenny_test 段数严格为 0 且 decl lineOffset 不变",
      afterOuter.segments.filter((s) => s.fenceKind === "jenny_test").length === 0 &&
        afterOuter.segments.find((s) => s.fenceKind === "jenny_decl")?.lineOffset === 8,
    );

    // CRLF 输入归一化并保持物理行数严格一致
    const crlfInput = interleaved.replace(/\n/g, "\r\n");
    const resCrlf = stripJennyTestPreserveLines(crlfInput, "crlf.jni");
    expect(
      "1.10 CRLF 输入归一化为 LF 且行数不变",
      !resCrlf.stripped.includes("\r") &&
        resCrlf.lineCount === interleaved.split("\n").length &&
        resCrlf.stripped === res.stripped,
    );

    // 未闭合 jenny_test 围栏必须抛错（失败关闭）
    const unclosedTest = [
      "```jenny_decl",
      "pub fn a() -> i64",
      "```",
      "```jenny_test",
      "a() => 1",
    ].join("\n");
    expectThrows("1.11 未闭合 jenny_test 围栏抛错熔断", () => stripJennyTestPreserveLines(unclosedTest, "bad.jni"), /未闭合|unclosed/i);

    // 四反引号 jenny_test 仅有三反引号闭合视为未闭合，必须抛错
    const mismatchedClose = [
      "```jenny_decl",
      "pub fn a() -> i64",
      "```",
      "````jenny_test",
      "a() => 1",
      "```",
    ].join("\n");
    expectThrows("1.12 四反引号 jenny_test 仅三反引号闭合视为未闭合并抛错", () => stripJennyTestPreserveLines(mismatchedClose, "bad4.jni"), /未闭合|unclosed/i);

    // 大小写 JENNY_TEST 与 fragment 同样剥离干净
    const upperTest = [
      "```jenny_decl",
      "pub fn a() -> i64",
      "```",
      "```JENNY_TEST",
      "a() => 1",
      "```",
      "```jenny_test fragment",
      "a() => 2",
      "```",
    ].join("\n");
    const resUpper = stripJennyTestPreserveLines(upperTest, "upper.jni");
    const afterUpper = extractSegments(resUpper.stripped, "upper.jni");
    expect(
      "1.13 大小写 JENNY_TEST 与 jenny_test fragment 均被剥离且零残留",
      resUpper.removedSegments === 2 &&
        resUpper.lineCount === upperTest.split("\n").length &&
        afterUpper.segments.filter((s) => s.fenceKind === "jenny_test").length === 0,
    );
  });

  // -------------------------------------------------------------------------
  // 2. validateBlueprintFile（FC-1）
  // -------------------------------------------------------------------------
  runGroup("2. validateBlueprintFile（FC-1 防空壳蓝图）", () => {
    const emptyDecl = [
      "```jenny_decl",
      "   ",
      "```",
      "```jenny_test",
      "f() => 1",
      "```",
    ].join("\n");
    const rEmptyDecl = validateBlueprintFile(emptyDecl, "empty_decl.jni");
    expect("2.1 空 jenny_decl 拒绝", !rEmptyDecl.ok);

    const noTest = [
      "```jenny_decl",
      "pub fn f() -> i64",
      "```",
    ].join("\n");
    const rNoTest = validateBlueprintFile(noTest, "no_test.jni");
    expect("2.2 无 jenny_test 拒绝", !rNoTest.ok);

    const emptyTest = [
      "```jenny_decl",
      "pub fn f() -> i64",
      "```",
      "```jenny_test",
      "\n  ",
      "```",
    ].join("\n");
    const rEmptyTest = validateBlueprintFile(emptyTest, "empty_test.jni");
    expect("2.3 空 jenny_test 拒绝", !rEmptyTest.ok);

    const unclosed = [
      "```jenny_decl",
      "pub fn f() -> i64",
      "```",
      "```jenny_test",
      "f() => 1",
    ].join("\n");
    const rUnclosed = validateBlueprintFile(unclosed, "unclosed.jni");
    expect("2.4 未闭合围栏拒绝", !rUnclosed.ok);

    const mathPath = join(repoRoot, "library/std/math/mod.jni");
    const memPath = join(repoRoot, "library/std/mem/mod.jni");
    const rMath = validateBlueprintFile(readFileSync(mathPath, "utf8"), mathPath);
    const rMem = validateBlueprintFile(readFileSync(memPath, "utf8"), memPath);
    expect("2.5 真实 library/std/math/mod.jni 通过", rMath.ok && rMath.declSegments >= 1 && rMath.testSegments >= 1, JSON.stringify(rMath));
    expect("2.6 真实 library/std/mem/mod.jni 通过", rMem.ok && rMem.declSegments >= 1 && rMem.testSegments >= 1, JSON.stringify(rMem));
  });

  // -------------------------------------------------------------------------
  // 3. collectReachableDepDeclarations & buildModuleContextPack（Q1, Q4, FC-2）
  // -------------------------------------------------------------------------
  runGroup("3. collectReachableDepDeclarations & buildModuleContextPack", () => {
    const packMathFull = buildModuleContextPack({ repoRoot, targetModule: "library/std/math", prefixTier: "full_skill" });
    const packMemFull = buildModuleContextPack({ repoRoot, targetModule: "library/std/mem/mod", prefixTier: "full_skill" });
    const packMathCard = buildModuleContextPack({ repoRoot, targetModule: "library/std/math", prefixTier: "syntax_card" });
    const packMemCard = buildModuleContextPack({ repoRoot, targetModule: "library/std/mem", prefixTier: "syntax_card" });

    expect(
      "3.1 full_skill 含 SKILL.md + memory_domains.md + builtins_and_stdlib.md 关键内容",
      packMathFull.systemPrompt.includes("Dual-Plane Module Architecture") &&
        packMathFull.systemPrompt.includes("BumpArena") &&
        packMathFull.systemPrompt.includes("Vec<T>"),
    );
    expect(
      "3.2 syntax_card 仅注入语法卡且比 full_skill 更短",
      packMathCard.systemPrompt.includes("Jenny Syntax Card") &&
        packMathCard.systemPrompt.length < packMathFull.systemPrompt.length,
    );
    expect(
      "3.3 同档位跨模块 prefixSha256 逐字节恒定（full_skill）",
      packMathFull.prefixSha256 === packMemFull.prefixSha256 &&
        packMathFull.systemPrompt === packMemFull.systemPrompt &&
        /^[0-9a-f]{64}$/.test(packMathFull.prefixSha256),
    );
    expect(
      "3.4 同档位跨模块 prefixSha256 逐字节恒定（syntax_card）且与 full_skill 不同",
      packMathCard.prefixSha256 === packMemCard.prefixSha256 &&
        packMathCard.prefixSha256 !== packMathFull.prefixSha256,
    );
    expect(
      "3.5 systemPrompt 含 Q1 禁止外部文件访问与双出口 report_issue 协议",
      packMathFull.systemPrompt.includes("report_issue") &&
        packMathFull.systemPrompt.includes("CONTEXT_GAP") &&
        packMathFull.systemPrompt.includes("CONTRACT_CONFLICT") &&
        packMathFull.systemPrompt.includes("SPEC_FRICTION"),
    );
    expect(
      "3.6 userPrompt 不含任何 jenny_test 段且无关兄弟模块未被打入",
      !packMathFull.userPrompt.includes("jenny_test") &&
        !packMathFull.userPrompt.includes("std.io") &&
        !packMathFull.userPrompt.includes("std.net") &&
        packMathFull.dependencies.length === 0,
    );

    // 构造带 import 的临时包夹具（验证同包依赖 + std 依赖 + 忽略未引用兄弟模块 + 忽略 .jn 实现 + 忽略 jenny_test 里的 import）
    const fakeRepo = join(tmpRoot, "fake_repo");
    writeRel(fakeRepo, ".agents/skills/jenny-coding/SKILL.md", "# Fake Skill\n");
    writeRel(fakeRepo, ".agents/skills/jenny-coding/references/memory_domains.md", "# Fake Domains\n");
    writeRel(fakeRepo, ".agents/skills/jenny-coding/references/builtins_and_stdlib.md", "# Fake Builtins\n");
    writeRel(fakeRepo, "benchmarks/eval/jenny_syntax_card.md", "# Fake Syntax Card\n");

    // fake library/std
    writeRel(
      fakeRepo,
      "library/std/Tapestry.toml",
      '[package]\nname = "std"\nversion = "0.1.0"\n\n[modules]\nmath = { vis = "pub" }\nio = { vis = "pub" }\n',
    );
    writeRel(
      fakeRepo,
      "library/std/math/mod.jni",
      [
        "# std.math",
        "```jenny_decl",
        "module std.math",
        "pub fn abs_i64(x: i64) -> i64",
        "```",
        "```jenny_test",
        "abs_i64(-1) => 1",
        "```",
      ].join("\n"),
    );
    writeRel(fakeRepo, "library/std/math/mod.jn", "module std.math\n// SECRET_MATH_IMPL_BODY\npub fn abs_i64(x: i64) -> i64 { return x }\n");
    writeRel(
      fakeRepo,
      "library/std/io/mod.jni",
      "# std.io\n```jenny_decl\nmodule std.io\npub fn UNUSED_IO_SIBLING()\n```\n```jenny_test\n```\n",
    );

    // fake package: packages/demo
    writeRel(
      fakeRepo,
      "packages/demo/Tapestry.toml",
      [
        "[package]",
        'name = "demo"',
        'version = "0.1.0"',
        "",
        "[modules]",
        'helper = { vis = "pkg" }',
        'unused_sib = { vis = "pkg" }',
        'target = { path = "sub/target.jni", vis = "pub" }',
      ].join("\n"),
    );
    writeRel(
      fakeRepo,
      "packages/demo/helper.jni",
      [
        "# demo.helper",
        "```jenny_decl",
        "module demo.helper",
        "pub fn double(x: i64) -> i64",
        "```",
        "```jenny_test",
        "double(21) => 42 // HELPER_HIDDEN_TEST_TOKEN",
        "```",
      ].join("\n"),
    );
    writeRel(fakeRepo, "packages/demo/helper.jn", "module demo.helper\n// HELPER_PRIVATE_IMPL_BODY\npub fn double(x: i64) -> i64 { return x * 2 }\n");
    writeRel(
      fakeRepo,
      "packages/demo/unused_sib.jni",
      [
        "# demo.unused_sib",
        "```jenny_decl",
        "module demo.unused_sib",
        "pub fn SHOULD_NOT_APPEAR()",
        "```",
        "```jenny_test",
        "```",
      ].join("\n"),
    );
    writeRel(
      fakeRepo,
      "packages/demo/sub/target.jni",
      [
        "# demo.target",
        "```jenny_decl",
        "module demo.target",
        "import std.math",
        "import demo.helper.{double}",
        "pub fn calc(x: i64) -> i64",
        "```",
        "```jenny_test",
        "import demo.unused_sib",
        "calc(-3) => 6 // TARGET_HIDDEN_TEST_TOKEN",
        "```",
      ].join("\n"),
    );

    const deps = collectReachableDepDeclarations(fakeRepo, "packages/demo/sub/target");
    expect(
      "3.7 仅收集直接引用依赖（demo.helper 与 std.math）且按字典序稳定排序",
      deps.length === 2 && deps[0]?.modulePath === "demo.helper" && deps[1]?.modulePath === "std.math",
      JSON.stringify(deps.map((d) => ({ mod: d.modulePath, rel: d.relPath }))),
    );
    expect(
      "3.8 上游依赖已脱敏（不含测试文本、不含 .jn 实现体、不含未引用兄弟模块）",
      deps.every((d) => !d.strippedJni.includes("HELPER_HIDDEN_TEST_TOKEN") && !d.strippedJni.includes("jenny_test")) &&
        !deps.some((d) => d.modulePath.includes("unused_sib") || d.modulePath.includes("io")),
    );

    const packedDemo = buildModuleContextPack({ repoRoot: fakeRepo, targetModule: "packages/demo/sub/target", prefixTier: "syntax_card" });
    const scanPack = extractSegments(packedDemo.userPrompt, "pack_scan.jni");
    expect(
      "3.9 打包 userPrompt 含上游声明与目标声明，且零 jenny_test、零 .jn 实现、零兄弟模块、零目标隐藏测试",
      packedDemo.userPrompt.includes("pub fn double") &&
        packedDemo.userPrompt.includes("pub fn abs_i64") &&
        packedDemo.userPrompt.includes("pub fn calc") &&
        !packedDemo.userPrompt.includes("SHOULD_NOT_APPEAR") &&
        !packedDemo.userPrompt.includes("UNUSED_IO_SIBLING") &&
        !packedDemo.userPrompt.includes("HELPER_PRIVATE_IMPL_BODY") &&
        !packedDemo.userPrompt.includes("SECRET_MATH_IMPL_BODY") &&
        !packedDemo.userPrompt.includes("HELPER_HIDDEN_TEST_TOKEN") &&
        !packedDemo.userPrompt.includes("TARGET_HIDDEN_TEST_TOKEN") &&
        scanPack.diagnostics.length === 0 &&
        scanPack.segments.filter((s) => s.fenceKind === "jenny_test").length === 0,
    );
  });

  // -------------------------------------------------------------------------
  // 4. parseCoderReply（Q1 双出口解析）
  // -------------------------------------------------------------------------
  runGroup("4. parseCoderReply（双出口解析与畸形拦截）", () => {
    const rCode = parseCoderReply("下面是实现：\n```jenny\nmodule std.math\npub fn abs_i64(x: i64) -> i64 {\n  return x\n}\n```\n");
    expect("4.1 解析唯一 jenny 代码块", rCode.kind === "code" && rCode.jnCode.includes("pub fn abs_i64"));

    const rPlain = parseCoderReply("```\nmodule std.math\npub fn f() -> i64 { return 1 }\n```");
    expect("4.2 解析无语言标签的单个非 report_issue 代码块", rPlain.kind === "code" && rPlain.jnCode.includes("pub fn f"));

    const rGap = parseCoderReply(
      '```json report_issue\n{"kind":"CONTEXT_GAP","missing_or_conflict":"std.mem.swap","detail":"依赖签名未包含"}\n```',
    );
    expect(
      "4.3 解析 report_issue (CONTEXT_GAP)",
      rGap.kind === "report_issue" && rGap.issueKind === "CONTEXT_GAP" && rGap.missingOrConflict === "std.mem.swap",
    );

    const rConflict = parseCoderReply(
      '```report_issue\n{"kind":"CONTRACT_CONFLICT","missing_or_conflict":"ensures result > 0 vs x == 0","detail":"输入 0 无法满足严格大于 0"}\n```',
    );
    expect(
      "4.4 解析 ```report_issue 兼容写法 (CONTRACT_CONFLICT)",
      rConflict.kind === "report_issue" && rConflict.issueKind === "CONTRACT_CONFLICT",
    );

    const rFriction = parseCoderReply(
      '```json\n{"kind":"SPEC_FRICTION","missing_or_conflict":"trait bound syntax","detail":"需要类型集与约束混写示例"}\n```',
    );
    expect(
      "4.5 解析单 ```json 含三字段的 report_issue (SPEC_FRICTION)",
      rFriction.kind === "report_issue" && rFriction.issueKind === "SPEC_FRICTION",
    );

    expect("4.6 空回复判 malformed", parseCoderReply("   \n\t ").kind === "malformed");
    expect("4.7 无代码块判 malformed", parseCoderReply("这里只有纯文本说明").kind === "malformed");
    expect(
      "4.8 同时包含 code 与 report_issue 判 malformed",
      parseCoderReply(
        '```jenny\npub fn f() {}\n```\n```json report_issue\n{"kind":"CONTEXT_GAP","missing_or_conflict":"x","detail":"y"}\n```',
      ).kind === "malformed",
    );
    expect(
      "4.9 多个 jenny 块判 malformed",
      parseCoderReply("```jenny\npub fn a() {}\n```\n```jenny\npub fn b() {}\n```").kind === "malformed",
    );
    expect(
      "4.10 report_issue 枚举非法判 malformed",
      parseCoderReply('```json report_issue\n{"kind":"UNKNOWN_KIND","missing_or_conflict":"x","detail":"y"}\n```').kind === "malformed",
    );
    expect(
      "4.11 report_issue 缺字段判 malformed",
      parseCoderReply('```json report_issue\n{"kind":"CONTEXT_GAP","missing_or_conflict":"x"}\n```').kind === "malformed",
    );
    expect(
      "4.12 report_issue 空字段判 malformed",
      parseCoderReply('```json report_issue\n{"kind":"CONTEXT_GAP","missing_or_conflict":"  ","detail":"y"}\n```').kind === "malformed",
    );
    const rFourTick = parseCoderReply('````jenny\npub fn fence() -> str {\n  return "```"\n}\n````');
    expect(
      "4.13 四反引号 jenny 块内含三反引号字符串可正确解析",
      rFourTick.kind === "code" && rFourTick.jnCode.includes('return "```"'),
    );
    expect("4.14 未闭合代码块判 malformed", parseCoderReply("```jenny\npub fn cut() -> i64 {\n  return 1").kind === "malformed");
    expect("4.15 非 jenny 语言标签块与普通 JSON 块均判 malformed", parseCoderReply("```rust\nfn main() {}\n```").kind === "malformed" && parseCoderReply('```json\n{"a":1}\n```').kind === "malformed");
  });

  // -------------------------------------------------------------------------
  // 5. mergeAiJsonDiagnostics（S2, S9）
  // -------------------------------------------------------------------------
  runGroup("5. mergeAiJsonDiagnostics（--ai-json 双段诊断合并）", () => {
    const sampleJn = [
      "module demo.m",
      "",
      "pub fn add(a: i64, b: i64) -> i64 {",
      "  val x = a + b",
      "  return x",
      "}",
    ].join("\n");

    // 5a. 仅 .jn 报错
    const onlySegJson = JSON.stringify({
      file: "demo/m.jn",
      fenceDiagnostics: [],
      segments: [
        {
          fenceKind: "jn",
          lineOffset: 1,
          diagnostics: [
            {
              message: "[E0311] 声明处必须可见结果类型",
              code: "E0311_TYPE_NOT_VISIBLE",
              fixRecipe: "为 val x 补全类型标注 `: i64`",
              span: { file: "demo/m.jn", startLine: 4, startCol: 3, endLine: 4, endCol: 16 },
            },
          ],
        },
      ],
      pairedDiagnostics: [],
      diagnosticCount: 1,
      errorCount: 1,
      warningCount: 0,
    });
    const mSeg = mergeAiJsonDiagnostics(onlySegJson, sampleJn);
    expect(
      "5.1 仅 .jn 报错：计数/码/shouldHeal=true/含源码切片与 fixRecipe",
      mSeg.errorCount === 1 &&
        mSeg.warningCount === 0 &&
        mSeg.shouldHeal === true &&
        mSeg.errorCodes.includes("E0311_TYPE_NOT_VISIBLE") &&
        mSeg.healPrompt.includes("val x = a + b") &&
        mSeg.healPrompt.includes("补全类型标注"),
    );

    // 5b. 仅 pairedDiagnostics 报错
    const onlyPairedJson = JSON.stringify({
      file: "demo/m.jn",
      fenceDiagnostics: [],
      segments: [{ fenceKind: "jn", lineOffset: 1, diagnostics: [] }],
      pairedDiagnostics: [
        {
          message: "[E0108] pub fn (mut self) 修改字段缺少 ensures",
          code: "E0108_MISSING_ENSURES",
          fixRecipe: "在 .jni 中为该方法补齐 ensures 子句",
          span: { file: "demo/m.jni", startLine: 10, startCol: 1, endLine: 10, endCol: 25 },
        },
      ],
      diagnosticCount: 1,
      errorCount: 1,
      warningCount: 0,
    });
    const mPaired = mergeAiJsonDiagnostics(onlyPairedJson, sampleJn);
    expect(
      "5.2 仅 pairedDiagnostics 报错：正确合并且 shouldHeal=true",
      mPaired.errorCount === 1 &&
        mPaired.warningCount === 0 &&
        mPaired.shouldHeal === true &&
        mPaired.errorCodes[0] === "E0108_MISSING_ENSURES" &&
        mPaired.diagnostics[0]?.source === "paired" &&
        mPaired.healPrompt.includes("E0108_MISSING_ENSURES"),
    );

    // 5c. 双侧同报（含错误 + 警告）
    const bothJson = JSON.stringify({
      file: "demo/m.jn",
      fenceDiagnostics: [],
      segments: [
        {
          fenceKind: "jn",
          lineOffset: 1,
          diagnostics: [
            {
              message: "[E0201] 所有权冲突",
              code: "E0201_USE_AFTER_MOVE",
              fixRecipe: "移除重复消费或改借用",
              span: { file: "demo/m.jn", startLine: 5, startCol: 10, endLine: 5, endCol: 11 },
            },
            {
              message: "[W0203] 平凡值无需 own",
              code: "W0203_REDUNDANT_OWN",
              fixRecipe: "省略 own",
              span: { file: "demo/m.jn", startLine: 4, startCol: 11, endLine: 4, endCol: 15 },
            },
          ],
        },
      ],
      pairedDiagnostics: [
        {
          message: "[E0107] 禁止使用 Option<T>",
          code: "E0107_FORBIDDEN_OPTION_RESULT",
          fixRecipe: "改用 T?",
          span: { file: "demo/m.jni", startLine: 6, startCol: 1, endLine: 6, endCol: 20 },
        },
      ],
      diagnosticCount: 3,
      errorCount: 2,
      warningCount: 1,
    });
    const mBoth = mergeAiJsonDiagnostics(bothJson, sampleJn);
    expect(
      "5.3 双侧同报：正确合并 2 错误 + 1 警告，shouldHeal=true",
      mBoth.errorCount === 2 &&
        mBoth.warningCount === 1 &&
        mBoth.shouldHeal === true &&
        mBoth.errorCodes.length === 2 &&
        mBoth.warningCodes.length === 1 &&
        mBoth.errorCodes.includes("E0201_USE_AFTER_MOVE") &&
        mBoth.errorCodes.includes("E0107_FORBIDDEN_OPTION_RESULT") &&
        mBoth.warningCodes.includes("W0203_REDUNDANT_OWN"),
    );

    // 5d. 0 错误 + 有警告时 shouldHeal === false（S2）
    const warnOnlyJson = JSON.stringify({
      file: "demo/m.jn",
      fenceDiagnostics: [],
      segments: [
        {
          fenceKind: "jn",
          lineOffset: 1,
          diagnostics: [
            {
              message: "[W0203] 平凡值无需 own",
              code: "W0203_REDUNDANT_OWN",
              fixRecipe: "省略 own",
              span: { file: "demo/m.jn", startLine: 4, startCol: 3, endLine: 4, endCol: 10 },
            },
          ],
        },
      ],
      pairedDiagnostics: [],
      diagnosticCount: 1,
      errorCount: 0,
      warningCount: 1,
    });
    const mWarn = mergeAiJsonDiagnostics(warnOnlyJson, sampleJn);
    expect(
      "5.4 0 错误 + 有警告时 shouldHeal 严格为 false（S2）",
      mWarn.errorCount === 0 &&
        mWarn.warningCount === 1 &&
        mWarn.shouldHeal === false &&
        mWarn.warningCodes.includes("W0203_REDUNDANT_OWN"),
    );

    // 5e. 多文件 --ai-json 合并 & 非法 JSON 抛错
    const multiFileJson = JSON.stringify({
      files: [
        {
          file: "demo/a.jn",
          fenceDiagnostics: [],
          segments: [{ fenceKind: "jn", lineOffset: 1, diagnostics: [] }],
          pairedDiagnostics: [
            {
              message: "[E0108] missing ensures",
              code: "E0108_MISSING_ENSURES",
              fixRecipe: "add ensures",
              span: { file: "demo/a.jni", startLine: 4, startCol: 1, endLine: 4, endCol: 10 },
            },
          ],
          diagnosticCount: 1,
          errorCount: 1,
          warningCount: 0,
        },
        {
          file: "demo/b.jn",
          fenceDiagnostics: [],
          segments: [
            {
              fenceKind: "jn",
              lineOffset: 1,
              diagnostics: [
                {
                  message: "[W0203] redundant own",
                  code: "W0203_REDUNDANT_OWN",
                  fixRecipe: "drop own",
                  span: { file: "demo/b.jn", startLine: 2, startCol: 1, endLine: 2, endCol: 5 },
                },
              ],
            },
          ],
          pairedDiagnostics: [],
          diagnosticCount: 1,
          errorCount: 0,
          warningCount: 1,
        },
      ],
      diagnosticCount: 2,
      errorCount: 1,
      warningCount: 1,
    });
    const mMulti = mergeAiJsonDiagnostics(multiFileJson);
    expect(
      "5.5 多文件 --ai-json 合并正确统计 1 错误 + 1 警告",
      mMulti.errorCount === 1 && mMulti.warningCount === 1 && mMulti.shouldHeal === true,
    );
    expectThrows("5.6 非法 --ai-json 输出抛错熔断", () => mergeAiJsonDiagnostics("not json"));
  });

  // -------------------------------------------------------------------------
  // 6. formatBlindTestFailureSummary（Q3 + FC-3 防泄题）
  // -------------------------------------------------------------------------
  runGroup("6. formatBlindTestFailureSummary（Q3 格式 + FC-3 防泄题）", () => {
    const secretJni = [
      "# foo —— 隐私测试模块",
      "",
      "```jenny_decl",
      "module std.foo",
      "",
      "pub fn decode_tag(s: str) -> i64",
      "pub fn clamp_min(x: i64) -> i64",
      "pub fn multi_step(x: i64) -> i64",
      "```",
      "",
      "```jenny_test",
      'decode_tag("SECRET_MAGIC_4291") => 7777',
      "clamp_min(-9223372036854775808) => -9223372036854775808",
      'test "secret edge case with SECRET_MAGIC_4291" {',
      '  val a: i64 = decode_tag("SECRET_MAGIC_4291")',
      "  val b: i64 = clamp_min(-9223372036854775808)",
      "  assert(a == b)",
      "}",
      'test "single line block failure" {',
      "  assert(multi_step(13579) == 24680)",
      "}",
      "```",
    ].join("\n");

    // 确认物理行号：
    // L12: decode_tag("SECRET_MAGIC_4291") => 7777
    // L13: clamp_min(-9223372036854775808) => -9223372036854775808
    // L14-L18: test "secret edge case with SECRET_MAGIC_4291" (L17 assert(a == b))
    // L19-L21: test "single line block failure" (L20 assert(multi_step(13579) == 24680))
    const runJson = JSON.stringify({
      files: ["library/std/foo.jni", "library/std/foo.jn"],
      check: "passed",
      unsupported: [],
      outcomes: [
        {
          name: "library/std/foo.jni:12",
          kind: "fail",
          detail: '蓝图断言不成立 @library/std/foo.jni:12:1 (SECRET_MAGIC_4291)',
        },
        {
          name: "library/std/foo.jni:13",
          kind: "fault",
          detail: "INT_OVERFLOW: -9223372036854775808 @library/std/foo.jni:13:1",
          fault: "INT_OVERFLOW",
        },
        {
          name: "secret edge case with SECRET_MAGIC_4291",
          kind: "violation",
          detail: "STALE_REF @library/std/foo.jni:17:3",
        },
        {
          name: "single line block failure",
          kind: "leak",
          detail: "heap leak @library/std/foo.jni:20:3",
        },
      ],
    });

    const summary = formatBlindTestFailureSummary(runJson, secretJni, "library/std/foo.jni");
    expect("6.1 失败计数与总数正确", summary.totalCount === 4 && summary.passCount === 0 && summary.failCount === 4);
    expect(
      "6.2 单行断言 #1 精准归属 decode_tag 且符合 Q3 固定格式",
      summary.failures[0]?.line === "断言 #1（被测函数 decode_tag）：fail",
      summary.failures[0]?.line ?? "",
    );
    expect(
      "6.3 单行断言 #2 精准归属 clamp_min 且保留 fault 种类",
      summary.failures[1]?.line === "断言 #2（被测函数 clamp_min）：fault",
      summary.failures[1]?.line ?? "",
    );
    expect(
      "6.4 多函数混合无法唯一归属时安全回退为 <模块入口>",
      summary.failures[2]?.line === "断言 #3（被测函数 <模块入口>）：violation",
      summary.failures[2]?.line ?? "",
    );
    expect(
      "6.5 test 块内单行失败语句精准定位被测函数 multi_step",
      summary.failures[3]?.line === "断言 #4（被测函数 multi_step）：leak",
      summary.failures[3]?.line ?? "",
    );

    const forbiddenLeaks = [
      "SECRET_MAGIC_4291",
      "-9223372036854775808",
      "9223372036854775808",
      "7777",
      "13579",
      "24680",
      "library/std/foo.jni",
      "foo.jni",
      ":12:1",
      ":13:1",
      ":17:3",
      ":20:3",
      "library/std/foo.jni:88:5",
      "secret edge case",
      "single line block failure",
      "INT_OVERFLOW",
      "STALE_REF",
    ];
    const leaked = forbiddenLeaks.filter((tok) => summary.summaryText.includes(tok));
    expect("6.6 FC-3 零泄题：摘要不含任何私密字面量、边界常数、路径、行列号或测试描述", leaked.length === 0, `leaked: ${leaked.join(", ")}`);

    // 全部通过时返回空失败列表
    const allPassJson = JSON.stringify({
      files: ["library/std/foo.jni"],
      check: "passed",
      unsupported: [],
      outcomes: [
        { name: "library/std/foo.jni:12", kind: "pass", detail: "" },
        { name: "library/std/foo.jni:13", kind: "pass", detail: "" },
      ],
    });
    const passSummary = formatBlindTestFailureSummary(allPassJson, secretJni, "library/std/foo.jni");
    expect("6.7 全通过场景 passCount=2 / failCount=0 / failures=[]", passSummary.passCount === 2 && passSummary.failCount === 0 && passSummary.failures.length === 0);

    // 6.8 impl 方法调用归属、嵌套 if 最内层定位、测试描述与函数名同名不误杀
    const methodAndNestedJni = [
      "# ring",
      "```jenny_decl",
      "module std.ring",
      "pub struct RingBuffer { cap: i64 }",
      "impl RingBuffer {",
      "  pub fn new() -> RingBuffer",
      "  pub fn push(mut self, x: i64)",
      "}",
      "pub fn helper_a(x: i64) -> i64",
      "pub fn helper_b(x: i64) -> i64",
      "```",
      "```jenny_test",
      'test "RingBuffer.push" {',
      "  var rb: RingBuffer = RingBuffer.new()",
      "  rb.push(88888)",
      "}",
      'test "nested branch" {',
      "  val a: i64 = helper_a(11111)",
      "  if a > 0 {",
      '    assert(helper_b(22222) == 33333)',
      "  }",
      "}",
      'test "fail" {',
      '  assert(helper_a(44444) == 0)',
      "}",
      "```",
    ].join("\n");
    // L15: rb.push(88888), L20: assert(helper_b(22222) == 33333), L24: assert(helper_a(44444) == 0)
    const methodRunJson = JSON.stringify({
      files: ["library/std/ring.jni"],
      check: "passed",
      unsupported: [],
      outcomes: [
        { name: "RingBuffer.push", kind: "fault", detail: "PANIC @library/std/ring.jni:15:3" },
        { name: "nested branch", kind: "fail", detail: "assert 失败 @library/std/ring.jni:20:5" },
        { name: "fail", kind: "fail", detail: "assert 失败 @library/std/ring.jni:24:3" },
      ],
    });
    const mSummary = formatBlindTestFailureSummary(methodRunJson, methodAndNestedJni, "library/std/ring.jni");
    expect(
      "6.8 impl 方法归属 RingBuffer.push 且不含私密常数 88888",
      mSummary.failures[0]?.line === "断言 #1（被测函数 RingBuffer.push）：fault" && !mSummary.summaryText.includes("88888"),
      mSummary.failures[0]?.line ?? "",
    );
    expect(
      "6.9 嵌套 if 块内失败行精准归属 helper_b 且不含 22222/33333",
      mSummary.failures[1]?.line === "断言 #2（被测函数 helper_b）：fail" &&
        !mSummary.summaryText.includes("22222") &&
        !mSummary.summaryText.includes("33333"),
      mSummary.failures[1]?.line ?? "",
    );
    expect(
      "6.10 测试描述与种类/函数名重合时不误杀 FC-3 自检且精准归属 helper_a",
      mSummary.failures[2]?.line === "断言 #3（被测函数 helper_a）：fail" && !mSummary.summaryText.includes("44444"),
      mSummary.failures[2]?.line ?? "",
    );

    // 6.11 R1（H08）：跨文件 .jn 故障行号与 .jni test 块同行碰撞，绝不张冠李戴
    const crossFileCollisionJni = [
      "# collision",
      "```jenny_decl",
      "module std.col",
      "pub fn safe_fn(x: i64) -> i64",
      "pub fn buggy_div(x: i64) -> i64",
      "pub fn solo_bug(x: i64) -> i64",
      "```",
      "```jenny_test",
      'test "combo" {',
      "  val ok: i64 = safe_fn(10)",
      "  val bad: i64 = buggy_div(0)",
      "  assert(ok + bad == 0)",
      "}",
      'test "solo" {',
      "  val r: i64 = solo_bug(0)",
      "  assert(r == 0)",
      "}",
      "```",
    ].join("\n");
    // L10: val ok: i64 = safe_fn(10), L11: val bad: i64 = buggy_div(0)
    // 故障点位在 .jn 第 10 行（与 .jni L10 safe_fn 碰撞）以及另一模块 other.jni 第 10 行（含 Windows 盘符路径）
    const crossFileRunJson = JSON.stringify({
      files: ["library/std/col/mod.jni", "library/std/col/mod.jn"],
      check: "passed",
      unsupported: [],
      outcomes: [
        {
          name: "combo",
          kind: "fault",
          detail: "DIVIDE_BY_ZERO: 除数为零 @library/std/col/mod.jn:10:10",
          fault: "DIVIDE_BY_ZERO",
        },
        {
          name: "combo",
          kind: "fault",
          detail: "DIVIDE_BY_ZERO: 除数为零 @C:\\tmp\\pkg\\library\\std\\other\\mod.jni:10:5",
          fault: "DIVIDE_BY_ZERO",
        },
        {
          name: "solo",
          kind: "fault",
          detail: "DIVIDE_BY_ZERO: 除数为零 @C:\\tmp\\pkg\\library\\std\\col\\mod.jn:15:8",
          fault: "DIVIDE_BY_ZERO",
        },
      ],
    });
    const crossSummary = formatBlindTestFailureSummary(
      crossFileRunJson,
      crossFileCollisionJni,
      "library/std/col/mod.jni",
    );
    expect(
      "6.11 R1 跨文件 .jn 同行故障不冤枉 safe_fn，多函数块安全回退 <模块入口>",
      crossSummary.failures[0]?.line === "断言 #1（被测函数 <模块入口>）：fault",
      crossSummary.failures[0]?.line ?? "",
    );
    expect(
      "6.12 R1 其他模块 other/mod.jni 同行故障不误映射到目标 .jni，回退 <模块入口>",
      crossSummary.failures[1]?.line === "断言 #2（被测函数 <模块入口>）：fault",
      crossSummary.failures[1]?.line ?? "",
    );
    expect(
      "6.13 R1 跨文件 .jn 故障落入单函数块时由块级汇总归属 solo_bug",
      crossSummary.failures[2]?.line === "断言 #3（被测函数 solo_bug）：fault",
      crossSummary.failures[2]?.line ?? "",
    );

    // 6.14 R2（H09）：常规中文测试名（与固定输出模板重合）与分行 6+ 字符函数名零误报
    const zhTemplateJni = [
      "# zh",
      "```jenny_decl",
      "module std.zh",
      "pub fn helper_fn(x: i64) -> i64",
      "```",
      "```jenny_test",
      'test "验收测试" {',
      "  assert(helper_fn(1) == 1)",
      "}",
      'test "全部通过" {',
      "  assert(helper_fn(2) == 2)",
      "}",
      'test "被测函数" {',
      "  val _ref: fn(i64) -> i64 =",
      "    helper_fn",
      "  assert(helper_fn(3) == 9999)",
      "}",
      "```",
    ].join("\n");
    const zhAllPassJson = JSON.stringify({
      files: ["library/std/zh/mod.jni", "library/std/zh/mod.jn"],
      check: "passed",
      unsupported: [],
      outcomes: [
        { name: "验收测试", kind: "pass", detail: "" },
        { name: "全部通过", kind: "pass", detail: "" },
        { name: "被测函数", kind: "pass", detail: "" },
      ],
    });
    const zhPassSummary = formatBlindTestFailureSummary(zhAllPassJson, zhTemplateJni, "library/std/zh/mod.jni");
    expect(
      "6.14 R2 中文测试名（验收测试/全部通过/被测函数）全通过时零误报",
      zhPassSummary.passCount === 3 && zhPassSummary.failCount === 0 && zhPassSummary.summaryText.includes("3/3"),
      zhPassSummary.summaryText,
    );

    const zhFailJson = JSON.stringify({
      files: ["library/std/zh/mod.jni", "library/std/zh/mod.jn"],
      check: "passed",
      unsupported: [],
      outcomes: [
        { name: "验收测试", kind: "pass", detail: "" },
        { name: "被测函数", kind: "fail", detail: "assert 失败 @library/std/zh/mod.jni:16:3" },
      ],
    });
    const zhFailSummary = formatBlindTestFailureSummary(zhFailJson, zhTemplateJni, "library/std/zh/mod.jni");
    expect(
      "6.15 R2 中文测试名 + 独立占行 6+ 字符函数名 helper_fn 失败时精准归属且零误报",
      zhFailSummary.failures[0]?.line === "断言 #2（被测函数 helper_fn）：fail" &&
        !zhFailSummary.summaryText.includes("9999") &&
        !zhFailSummary.summaryText.includes("mod.jni"),
      zhFailSummary.summaryText,
    );
  });
} finally {
  rmSync(tmpRoot, { recursive: true, force: true });
}

console.log(`\n总计：${passed} 通过，${failures.length} 失败。`);
if (failures.length > 0) {
  console.error("失败项：\n  - " + failures.join("\n  - "));
  process.exit(1);
}
