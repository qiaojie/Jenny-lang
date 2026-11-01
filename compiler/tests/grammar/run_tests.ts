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
} from "../../src/grammar/ebnf_sync.ts";

const root = repoRoot();
const doc = readFileSync(join(root, SPEC_DOC_REL), "utf8");
let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

// ---- 正例 1：真值源解析统计量（对齐 §1.2 / §1.5 / 附录 A） ------------------
const analysis = analyzeSpec(doc);
await test("附录 A 解析出 142 条产生式（2026-11-01 P-17 增 ConstDecl/TypeAliasDecl/ConstGenericParam 等）", () => {
  assert.equal(analysis.productions.length, 142);
});
await test("§1.2 关键字表 = 50 项（2026-11-01 P-17 增 const），且与标题声明数一致", () => {
  assert.equal(analysis.keywords.length, 50);
  assert.equal(analysis.declaredKeywordTotal, 50);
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
  assert.ok(analysis.notes.length > 0); // try / DelegateClause 等豁免提示存在
});
await test("deferred tier：YieldStmt / DelegateClause / NewOption / NewHeadRecovery / RcheckStmt / PlaceCall 为 vnext，其余 mvp", () => {
  const vnext = analysis.productions.filter((p) => p.tier === "vnext").map((p) => p.name);
  assert.deepEqual(vnext.sort(), ["DelegateClause", "NewHeadRecovery", "NewOption", "PlaceCall", "RcheckStmt", "YieldStmt"]);
});

// ---- 正例 2：当前工作区 grammar-check 四方一致 ------------------------------
await test("checkArtifacts：真实工作区零漂移", async () => {
  const r = await checkArtifacts(root);
  assert.ok(r.ok, r.problems.join("\n"));
});

// ---- 正例 3：生成幂等 --------------------------------------------------------
await test("generateArtifacts 两次生成逐字节一致（幂等）", () => {
  const a = generateArtifacts(root);
  const b = generateArtifacts(root);
  assert.deepEqual([...a.entries()], [...b.entries()]);
});

// ---- 反例 1：篡改语法表生成物 → 漂移检出 ------------------------------------
await test("篡改关键字表某行（module → modul）被 diff 检出并点名", () => {
  const expected = generateArtifacts(root).get(SPEC_TABLE_REL)!;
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
  assert.equal(a2.keywords.length, 49);
  // guard 仍在 EBNF（GuardStmt）中引用 → 正向规则①触发；行内计数与总数声明同时报漂移
  assert.ok(
    a2.violations.some((v) => v.includes('"guard"') && v.includes("产生式 GuardStmt")),
    `应报 guard 不在关键字表；实际：${a2.violations.join(" | ")}`,
  );
  assert.ok(a2.violations.some((v) => v.includes("声明 16 个关键字，实列 15 个")));
  assert.ok(a2.violations.some((v) => v.includes("共 50 个关键字，实列 49 个")));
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
