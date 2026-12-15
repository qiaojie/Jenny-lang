// ============================================================================
// grammar 层自检语料（C1.1）：node tests/grammar/run_tests.ts
// 正例：真值源 + 生成物四方一致；反例：篡改语法表 / 篡改规范文档 → 必须检出。
// 零依赖（node:assert 为内置模块），Node v24 原生 TS 直接运行。
// ============================================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  repoRoot,
  analyzeSpec,
  generateArtifacts,
  checkArtifacts,
  diffLines,
  SPEC_DOC_REL,
  SPEC_TABLE_REL,
  CHECKLIST_REL,
  loadEvidence,
} from "../../src/grammar/ebnf_sync.ts";
import { collectProductions, PRODUCTION_PROBES } from "../../src/grammar/production_probes.ts";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";

const root = repoRoot();
const doc = readFileSync(join(root, SPEC_DOC_REL), "utf8");
const ev = await loadEvidence(root);
let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

// ---- 正例 1：真值源解析统计量（对齐 §1.2 / §1.5 / 附录 A） ------------------
const analysis = analyzeSpec(doc);
await test("附录 A 解析出 157 条产生式（2026-12-15 S3-Spin-4 增 MetaIdent / SpinErrorStmt；此前 155：P-06 v2.2 P06-2 增 InterpString；154：P06-1 增 RawStringLit；153：P-23b 增 IterFnDecl / IterReturnSpec）", () => {
  assert.equal(analysis.productions.length, 157);
});
await test("§1.2 关键字表 = 49 项（2026-11-02 P-07 删 try），且与标题声明数一致", () => {
  assert.equal(analysis.keywords.length, 49);
  assert.equal(analysis.declaredKeywordTotal, 49);
});
await test("§1.5 优先级表 = 14 级，级号 1..14 连续", () => {
  assert.equal(analysis.operatorLevels.length, 14);
  assert.deepEqual(
    analysis.operatorLevels.map((l) => l.level),
    Array.from({ length: 14 }, (_, i) => i + 1),
  );
});
await test("一致性校验零违规（白名单豁免仅作提示）", () => {
  assert.deepEqual(analysis.violations, []);
  assert.ok(analysis.notes.length > 0); // DelegateClause 等豁免提示存在
});
await test("deferred tier：DelegateClause / NewHeadRecovery 为 vnext，其余 mvp（P-23b 放开 YieldStmt）", () => {
  const vnext = analysis.productions.filter((p) => p.tier === "vnext").map((p) => p.name);
  assert.deepEqual(vnext.sort(), ["DelegateClause", "NewHeadRecovery"]);
});

// ---- 正例 2：当前工作区 grammar-check 四方一致 ------------------------------
await test("checkArtifacts：真实工作区零漂移", async () => {
  const r = await checkArtifacts(root);
  assert.ok(r.ok, r.problems.join("\n"));
});

// ---- 正例 3：生成幂等 --------------------------------------------------------
await test("generateArtifacts 两次生成逐字节一致（幂等）", () => {
  const a = generateArtifacts(root, ev);
  const b = generateArtifacts(root, ev);
  assert.deepEqual([...a.entries()], [...b.entries()]);
});


// ---- 正例 4：清单证据列（T-20261117 D163） -----------------------------------
const productionsUsed = (src: string): Set<string> => {
  const out = new Set<string>();
  for (const seg of extractSegments(src, "t.jn").segments) collectProductions(parseTokens(lex(seg.code, "t.jn").tokens, "t.jn").file, out);
  return out;
};
const checklistRow = (name: string): string[] => {
  const text = generateArtifacts(root, ev).get(CHECKLIST_REL)!;
  const line = text.split("\n").find((l) => l.startsWith(`| \`${name}\` |`));
  assert.ok(line !== undefined, `清单缺 ${name} 行`);
  return line.split("|").slice(1, -1).map((c) => c.trim());
};
await test("识别谓词覆盖附录 A 全部产生式，且在 coverage_table 正例上自检零问题", () => {
  assert.deepEqual(Object.keys(PRODUCTION_PROBES).sort(), analysis.productions.map((p) => p.name).sort());
  assert.deepEqual(ev.problems, []);
});
await test("识别谓词按运算符区分二元产生式：&& 链里的比较算 LogicAndExpr / CompareExpr，不算 AddExpr", () => {
  const got = productionsUsed("module t\nfn f(k: i64) -> bool {\n  return k > 0 && k < 9\n}\n");
  assert.ok(got.has("LogicAndExpr") && got.has("CompareExpr"));
  assert.ok(!got.has("AddExpr") && !got.has("LogicOrExpr"));
});
await test("识别谓词看得到没有 span 的子节点：PlaceCall 段、标量构造头", () => {
  const got = productionsUsed("module t\nfn f(o: handle(own) N) {\n  o.get_mut()?.v = i64 { 1 }\n}\n");
  assert.ok(got.has("PlaceCall") && got.has("ConstructableScalar"));
});
await test("清单行：门禁 / 检查器 / jrt 三列与证据一致（抽查）", () => {
  // 列序：产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99
  assert.deepEqual(checklistRow("RcheckStmt").slice(1), ["mvp", "—", "✅", "✅", "✅", "—"]); // S2.2 放开并落地
  assert.deepEqual(checklistRow("YieldStmt").slice(1), ["mvp", "—", "✅", "✅", "✅", "—"]); // P-23b 放开并落地
  assert.deepEqual(checklistRow("DelegateClause").slice(1), ["vnext", "🚫", "✅", "⬜", "⬜", "—"]); // 仍整个门禁，无正例
  assert.equal(checklistRow("RefCtor")[2], "◐"); // gc / raw / arena / shared 分支门禁，heap / handle / borrow 放开
  assert.equal(checklistRow("RefCtor")[4], "✅");
  assert.deepEqual(checklistRow("Expr").slice(4), ["—", "—", "—"]); // 选择产生式
  assert.deepEqual(checklistRow("Ident").slice(3, 6), ["—", "—", "—"]); // 词法元素
});
await test("证据为空时清单全部回落为 ⬜（证据列不是写死的）", () => {
  const empty = { ...ev, checker: new Set<string>(), jrt: new Set<string>() };
  const text = generateArtifacts(root, empty).get(CHECKLIST_REL)!;
  const line = text.split("\n").find((l) => l.startsWith("| `RcheckStmt` |"))!;
  assert.ok(line.includes("| ⬜ | ⬜ |"), line);
});

// ---- 反例 1：篡改语法表生成物 → 漂移检出 ------------------------------------
await test("篡改关键字表某行（module → modul）被 diff 检出并点名", () => {
  const expected = generateArtifacts(root, ev).get(SPEC_TABLE_REL)!;
  const tampered = expected.replace('{ word: "module"', '{ word: "modul"');
  assert.notEqual(tampered, expected);
  const diff = diffLines(expected, tampered).join("\n");
  assert.ok(diff.includes('"modul"'), "差异清单应包含被篡改的关键字行");
  assert.ok(diff.includes('"module"'), "差异清单应包含原始关键字行");
});

// ---- 反例 2：篡改规范文档 §1.2（删除 guard）→ 规则① 双向违规 ----------------
await test("规范文档删掉保留字 guard → 规则①违规且点名 guard", () => {
  const tampered = doc.replace("`is` `guard`", "`is`"); // §1.2 表格中删除 guard
  assert.notEqual(tampered, doc);
  const a2 = analyzeSpec(tampered);
  assert.equal(a2.keywords.length, 48);
  // guard 仍在 EBNF（GuardStmt）中引用 → 正向规则①触发；行内计数与总数声明同时报漂移
  assert.ok(
    a2.violations.some((v) => v.includes('"guard"') && v.includes("产生式 GuardStmt")),
    `应报 guard 不在关键字表；实际：${a2.violations.join(" | ")}`,
  );
  assert.ok(a2.violations.some((v) => v.includes("声明 15 个关键字，实列 14 个")));
  assert.ok(a2.violations.some((v) => v.includes("共 49 个关键字，实列 48 个")));
});

// ---- 反例 3：规范文档 §1.5 篡改优先级 token（|> → ||>）→ 规则②违规 ---------
await test("规范文档改掉 |> 算符 → EBNF 引用的 |> 不在优先级表", () => {
  const tampered = doc.replace("`\\|>`", "`\\|\\|>`"); // §1.5 第 13 级 |> → ||>
  assert.notEqual(tampered, doc);
  const a3 = analyzeSpec(tampered);
  assert.ok(
    a3.violations.some((v) => v.includes('"|>"') && v.includes("规则②")),
    `应报 |> 不在优先级表；实际：${a3.violations.join(" | ")}`,
  );
});

// ---- 反例 4：EBNF 新增未分诊的 deferred 注释 → 规则③违规 --------------------
await test("EBNF 给 ReturnStmt 加 deferred 注释 → 规则③强制人工分诊", () => {
  const tampered = doc.replace(
    'ReturnStmt      = "return" , [ Expr ] ;',
    'ReturnStmt      = "return" , [ Expr ] ;  (* deferred *)',
  );
  assert.notEqual(tampered, doc);
  const a4 = analyzeSpec(tampered);
  assert.ok(
    a4.violations.some((v) => v.includes("ReturnStmt") && v.includes("规则③")),
    `应报 ReturnStmt 未登记；实际：${a4.violations.join(" | ")}`,
  );
});

// ---- 反例 5：产生式名独占一行 → 静默并入上一条的漏检被拦截 --------------------
await test("产生式名与 = 不同行 → 报违规（防分块器静默合并）", () => {
  const tampered = doc.replace('PosInit         = Expr ;', 'PosInit\n                = Expr ;');
  assert.notEqual(tampered, doc);
  const a5 = analyzeSpec(tampered);
  assert.ok(a5.violations.some((v) => v.includes("须与") && v.includes("PosInit")), a5.violations.join(" | "));
});

console.log(`\n${passed} 个自检用例全部通过。`);
