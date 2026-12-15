// ============================================================================
// 诊断码注册表自检（表面统一 S2）：node tests/diagnostics/run_tests.ts
// 正例：注册表解析统计、生成物一致、编译器与规范引用全部登记；
// 反例：篡改注册表 / 编译器样本 / 规范样本 → 必须检出并点名。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFiles, frontendRun, needFix } from "../../src/check_file.ts";
import { parseSource } from "../../src/backend/js/run.ts";
import { runSpecAudit } from "../../tools/spec_audit_lib.ts";
import { repoRoot } from "../../src/grammar/ebnf_sync.ts";
import {
  checkRegistry,
  generateRegistryTs,
  loadCompilerSources,
  loadSpecDocs,
  parseRegistry,
  scanCompilerSources,
  scanSpecDocs,
  REGISTRY_DOC_REL,
  REGISTRY_GEN_REL,
} from "../../src/diagnostics/registry_sync.ts";
import { DIAGNOSTICS, PANIC_LEVELS, VARIANT_NAMES } from "../../src/diagnostics/registry.gen.ts";

const root = repoRoot();
const doc = readFileSync(join(root, REGISTRY_DOC_REL), "utf8");
const reg = parseRegistry(doc);
let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/** 把注册表中的一行替换掉，返回解析违规 */
function tamper(from: string, to: string): readonly string[] {
  assert.ok(doc.includes(from), `样本行不存在：${from}`);
  return parseRegistry(doc.replace(from, to)).violations;
}

// ---- 正例 -------------------------------------------------------------------
test("注册表自洽、无违规", () => {
  assert.deepEqual(reg.violations, []);
});

test("统计：166 码（退役 16），29 别名，29 故障名（2026-12-15 S3-Spin-4：新增 E0356_SPIN_USER_ERROR / E0521_SPIN_TEMPLATE_PRIVATE_REF / W0309_UNINSTANTIATED_PUB_SPIN_FN〔现行〕；2026-12-15 P-06 v2.2 P06-2：新增 FORMAT_ERROR_IN_MEMORY 可恢复故障名〔现行〕；2026-12-14 P-06 v2.2 P06-1：新增 E0119_MULTILINE_STRING_INDENT〔现行〕；2026-12-14 P-23b：新增 E0120_YIELD_OUTSIDE_ITER_FN / E0229_YIELD_IN_RESTRICTED_BLOCK / E0354_ITER_FN_RECURSION_OR_DEPTH〔现行〕；2026-12-13 S3-Spin-3：新增 E0355_SPIN_EVAL_ERROR〔现行〕；2026-12-13 FVM-1：新增 E08xx 码族与 E0801_IMPURE_SPEC_EXPR〔现行〕；2026-12-11 FFI-1：新增 E0601～E0613 共 13 码〔其中 E0608 退役、旧名入退役别名〕与 FFI_BOUNDARY_FAULT 致命故障；2026-12-04 S2.8-Z / Q7=A：next/07·05·04 升格现行，14 编译码 E0227/E0326/W0201/E0322～E0325/E0327～E0329/E0331/W0306/E0335/W0308 与 5 运行期故障 HANDLE_POOL_DESTROYING/HANDLE_DESTROY_WITH_LIVE_GUARD/ARENA_STALE_ACCESS/RUNTIME_BORROW_VIOLATION/BORROW_COUNT_OVERFLOW 翻为现行；2026-12-04 P-38 Q16 / P38-2：登记可恢复预言机故障 EXCLUSIVE_VIOLATION；2026-11-27 S2.4-0：登记 E0353 / E0520 / W0308 为已分配与轻微级故障 GC_CYCLE_LEAK_DETECTED；2026-11-26 P-29：E0116 / E0117 登记；2026-11-26 P-26 / 台账 D61、D77：E0118 / E0519 登记；2026-11-26 G-37：登记 BAD_LENGTH，原两项长度故障名并入后退役；2026-11-24 S2.3-1d / P-35：W0204 退役入退役名，ARENA_STALE_ACCESS 恢复为可恢复故障名；2026-11-24 S2.3-1b / P-35：E0303/E0321/E0330/E0332/E0333/E0334 退役，6 个最后全名入退役名；2026-11-23 S2.3-0：W0204/W0306/W0307 登记；2026-11-22 G-04 / F9：E0706 退役，最后全名入退役名；D198：E0115 登记；P-28：W0305 登记；P-27：W0304 登记；D178：E0114 登记；D124：E0352 登记；D115：E0228 登记；D114：W0203 登记；R15 S6-4 台账 D25：W0301 退役，最后全名入退役名；S1.6：E0345/E0346/E0347 登记；P-17：E0342/E0343/E0344 登记；S1.5：E0509 退役入退役名，E0506/E0507/E0508/E0512 随 next/01 升格转现行；S1.3：E0511 登记；S1.4：E0513 登记；S1.4 验收修复增 E0514；S1.4b-1：E0905 退役，最后全名入退役名；S1.4b-2：E0514 更名 E0514_INVALID_PACKAGE_MANIFEST，旧名入退役别名；S1.4b-3：E0339 登记；S1.4c-1：E0340/E0341/E0515 登记、E0513 转现行；S2.1b-3：E0348 登记；P-23：E0349 登记；S5b0-5：E0113 登记；S2.1b-4 台账 D43：E0350 登记；S2.1c T6 R5c：E0351 登记）；（2026-10-30 内存简化 M-S1：E0712 退役，最后全名入退役名；S1.1：E0336 登记；S1-4：E0337 登记；2026-10-30 补充裁定：E0338 登记、MATCH_NO_ARM_HIT / GUARD_ELSE_NOT_DIVERGING 撤出为退役故障名）原计数基线见下行（2026-10-28 B0：E0226 / E0714 / W0201 / W0202、两个变体名、REFCOUNT_OVERFLOW；B5：E0712 旧名退役；B6b：E0328 旧名退役；B6c：E0227 登记、E0335 旧名退役）", () => {
  assert.equal(reg.diagnostics.length, 166);
  assert.equal(reg.diagnostics.filter((d) => d.status === "退役").length, 16);
  assert.equal(reg.aliases.length, 29);
  assert.equal(reg.panics.length, 29);
  const byCode = new Map(reg.diagnostics.map((d) => [d.code, d.status]));
  // K5 后落地批次与 S2.8-Z（Q7=A）升格码状态：14 个 next/05·04 独有及共享码翻为现行，纯 next/03·02 码维持 vnext 对照
  const landing: Record<string, string> = {
    E0226: "现行", W0202: "现行", E0506: "现行", E0507: "现行", E0508: "现行", E0512: "现行",
    // S2.8-Z（Q7=A）翻转现行：next/05 独有 3 码、next/04 独有 9 码、跨卷共享 2 码
    E0227: "现行", E0326: "现行", W0201: "现行",
    E0322: "现行", E0323: "现行", E0324: "现行", E0325: "现行", E0327: "现行", E0328: "现行", E0329: "现行", E0331: "现行", W0306: "现行",
    E0335: "现行", W0308: "现行",
    // FFI-1（2026-12-11 P-02 v3.2 + 用户决策 Q1(3)）：E0611/E0612 现行、E0610 vnext、E0601 已分配
    E0611: "现行", E0612: "现行", E0610: "vnext", E0601: "已分配",
    // FVM-1（2026-12-13 P-41）：E0801 规约纯度现行
    E0801: "现行",
    // S3-Spin-3（2026-12-13 P-30）：E0355 编译期求值错误现行
    E0355: "现行",
    // P-23b v1.2（2026-12-14）：E0120 / E0229 / E0354 现行
    E0120: "现行", E0229: "现行", E0354: "现行",
    // P-06 v2.2 P06-1（2026-12-14）：E0119 多行反引号字符串缩进违例现行
    E0119: "现行",
    // S3-Spin-4（2026-12-15 P-30）：E0356 / E0521 / W0309 现行
    E0356: "现行", E0521: "现行", W0309: "现行",
    // 未升格对照组：纯 next/03 / next/02 码维持 vnext
    E0208: "vnext", E0213: "vnext", E0215: "vnext", E0353: "vnext", E0520: "vnext", E0713: "vnext", E0714: "vnext",
    // 退役码对照组
    W0204: "退役", E0712: "退役", E0706: "退役", E0905: "退役", E0509: "退役", E0303: "退役", E0321: "退役", E0330: "退役", E0332: "退役", E0333: "退役", E0334: "退役",
  };
  for (const [c, st] of Object.entries(landing)) assert.equal(byCode.get(c), st, c);
  // E0712（B5 改名，2026-10-30 M-S1 退役）、E0328（B6b）、E0335（B6c）均已改名落地，见 landing 表
});

test("S2.8-Z（设计卡 FC-2）+ G-59：运行期故障名状态锁（7 项现行，DOMAIN_SEALED_ACCESS 维持 vnext）", () => {
  const panicStatus = new Map(reg.panics.map((p) => [p.name, p.status]));
  const expected: Record<string, string> = {
    // S2.8-Z（Q7=A + 验收报告 §4.2）翻转现行：next/05 独有 2 项、next/04 独有 1 项、跨卷共享 2 项
    HANDLE_POOL_DESTROYING: "现行",
    HANDLE_DESTROY_WITH_LIVE_GUARD: "现行",
    ARENA_STALE_ACCESS: "现行",
    RUNTIME_BORROW_VIOLATION: "现行",
    BORROW_COUNT_OVERFLOW: "现行",
    // 2026-12-06 P-12 v2.1 拍板 R-1=A / 台账 G-59：R04 §6.6、R13 §10 现行正文已规定并在 jrt S2.7 / D332 落地，翻为现行
    FAULT_DURING_TEARDOWN: "现行",
    GC_CYCLE_LEAK_DETECTED: "现行",
    // 2026-12-15 P-06 v2.2 P06-2：内存格式化失败可恢复故障名翻为现行
    FORMAT_ERROR_IN_MEMORY: "现行",
    // 2026-12-11 FFI-1（P-02 v3.2 / 核对补充 #2）：FFI 边界违例致命故障（防火墙留待 FFI-4，暂标 vnext）
    FFI_BOUNDARY_FAULT: "vnext",
    // 未升格对照组：仅由 v0.4 @tls static / FiberLocal 触发（现行受 E0109 门禁），维持 vnext
    DOMAIN_SEALED_ACCESS: "vnext",
  };
  for (const [name, st] of Object.entries(expected)) assert.equal(panicStatus.get(name), st, name);
});

test("故障名级别（core/04 §7）：现行名均有级别，退役名为 —，非法级别被拒", () => {
  for (const p of reg.panics) assert.equal(p.status === "退役", p.level === "—", p.name);
  assert.equal(PANIC_LEVELS.HANDLE_DESTROY_WITH_LIVE_GUARD, "轻微");
  assert.equal(PANIC_LEVELS.GC_CYCLE_LEAK_DETECTED, "轻微"); // 2026-11-27 S2.4-0 / P-04 Q5
  assert.equal(PANIC_LEVELS.HANDLE_POOL_DESTROYING, "致命");
  assert.equal(PANIC_LEVELS.RUNTIME_BORROW_VIOLATION, "可恢复");
  assert.equal(PANIC_LEVELS.INTEGER_OVERFLOW, "可恢复");
  assert.equal(PANIC_LEVELS.OUT_OF_MEMORY, "致命");
  assert.equal(PANIC_LEVELS.REFCOUNT_SATURATED, undefined); // 2026-10-28 B6a 退役（取代为 REFCOUNT_OVERFLOW）
  assert.equal(PANIC_LEVELS.REFCOUNT_OVERFLOW, "可恢复");
  assert.equal(PANIC_LEVELS.BAD_LENGTH, "可恢复");
  assert.equal(PANIC_LEVELS.ARENA_STALE_ACCESS, "可恢复"); // 2026-11-24 S2.3-1d / P-35 恢复为现行可恢复故障名
  assert.equal(PANIC_LEVELS.EXCLUSIVE_VIOLATION, "可恢复"); // 2026-12-04 P-38 Q16 / P38-2 登记 jrt 独占借用标签栈预言机故障
  assert.equal(PANIC_LEVELS.FFI_BOUNDARY_FAULT, "致命"); // 2026-12-11 FFI-1 / P-02 v3.2 登记 FFI 边界致命故障
  assert.equal(PANIC_LEVELS.FORMAT_ERROR_IN_MEMORY, "可恢复"); // 2026-12-15 P-06 v2.2 P06-2 登记内存格式化失败可恢复故障
  const bad = parseRegistry(readFileSync(join(root, REGISTRY_DOC_REL), "utf8").replace("| `RUNTIME_BORROW_VIOLATION` | 可恢复 |", "| `RUNTIME_BORROW_VIOLATION` | 严重 |"));
  assert.ok(bad.violations.some((v) => v.includes("RUNTIME_BORROW_VIOLATION 级别非法")));
});

test("生成物与注册表一致，且可被编译器导入", () => {
  assert.equal(readFileSync(join(root, "compiler/src/diagnostics/registry.gen.ts"), "utf8"), generateRegistryTs(reg));
  assert.equal(DIAGNOSTICS.length, 166);
  assert.equal(VARIANT_NAMES.E0105_JN_PARSE_ERROR, "E0105");
});

test("编译器全部全名已登记（现有 88 个名字全覆盖，R15 S6-4 台账 D25：W0301 退役，编译器不再使用其全名；S4 增 E0110 / E0111 / E0223 / E0316–E0318，1C 增 E0112，C3.2 增 E0203 / E0205 / E0207，C3.3 增 E0202，C3.5 增 E0212 / E0216 / E0219–E0221 / E0225 / E0226 / W0202，S1.1 增 E0217 / E0218 / E0304–E0307 / E0311–E0315 / E0319 / E0320 / E0336 / E0501，S1-4 增 E0337，S1-6 增 E0338，S1.3 增 E0507 / E0508 / E0511，S1.4 增 E0204 / E0502 / E0504 / E0506 / E0513 / E0711，S1.4 验收修复增 E0514，S1.4b-1 退役 E0905，S1.4b-3 增 E0339，S1.4b-4 增 E0505，S1.4c-1 增 E0515，S1.4c-2 增 E0340 / E0341，P-17 增 E0342 / E0343 / E0344 / E0704 / E0713，S2.1 增 E0308 / E0309 / E0310 / W0303，S2.1b-3 增 E0348，P-23 增 E0349，S5b0-5 增 E0113）；S2.1c T6 R5c 增 E0351，S2.2-2 增 E0227 / E0326 / W0201", () => {
  const files = loadCompilerSources(root);
  assert.ok(files.every((f) => !f.path.includes("\\")), "相对路径一律正斜杠（Windows 下生成物曾因反斜杠未被排除）");
  assert.ok(!files.some((f) => f.path === REGISTRY_GEN_REL), "生成物不参与扫描");
  assert.deepEqual(scanCompilerSources(files, reg), []);
  const used = new Set(files.flatMap((f) => [...f.text.matchAll(/"([EW]\d{4}_[A-Z0-9_]+)"/g)].map((m) => m[1])));
  assert.equal(used.size, 132); // 2026-12-15 S3-Spin-4 增 E0356 / E0521 / W0309（129 → 132）；此前 129：2026-12-14 P-06 v2.2 P06-1 增 E0119_MULTILINE_STRING_INDENT（128 → 129）；此前 128：2026-12-14 P-23b 增 E0120 / E0229 / E0354（125 → 128）；此前 125：2026-12-13 S3-Spin-3 增 E0355_SPIN_EVAL_ERROR（124 → 125）；此前 124：2026-12-13 FVM-1 增 E0801_IMPURE_SPEC_EXPR（123 → 124）；此前 123：2026-12-11 FFI-1 增 E0601 / E0610 / E0611 / E0612（119 → 123）；此前 119：2026-11-28 S2.4-2 增 E0520 / W0308（117 → 119）；此前 117：2026-11-28 S2.4-1 增 E0208 / E0213 / E0215 / E0353（113 → 117）；此前 113：2026-11-26 P-29 增 E0116 / E0117（111 → 113）；此前 111：P-26 / 台账 D61、D77 增 E0118 / E0519（109 → 111）；此前 109：2026-11-24 S2.3-1b / P-35 退役 E0303（110 → 109）；此前 2026-11-23 S2.3-1a 增 10 码（E0323/E0324/E0325/E0327/E0328/E0329/E0331/W0204/W0306/W0307）；此前 100：2026-11-22 G-04 / F9 退役并移除未用常量 E0706；此前 101：D198 增 E0115（.jn 中未在 .jni 声明的 pub 项）；P-28 增 W0305（丢弃型 *e 的未使用值警告）；P-27 增 W0304（可空元素歧义警告，解析器直接发）；D178 增 E0114（配对签名不一致）；D124 增 E0352；D115 增 E0228；D114 增 W0203（多写的 own）；S2.2-1 增 E0335（TreeOnly 擦除 / 句柄载荷）；S2.2-2 增 E0227 / E0326（rcheck 围栏）、W0201（guard 逃逸告警）
});

test("规范正文全部码与全名一致（扫描覆盖 reference 与 candidate 两目录）", () => {
  const docs = loadSpecDocs(root);
  assert.ok(docs.some((d) => d.path.startsWith("docs/design/specs/reference/")));
  assert.ok(docs.some((d) => d.path.startsWith("docs/design/specs/candidate/")));
  assert.ok(!docs.some((d) => d.path.startsWith("docs/design/specs/tests/")), "推演报告不属规范正文");
  assert.ok(!docs.some((d) => d.path === REGISTRY_DOC_REL), "注册表自身不参与扫描");
  assert.ok(docs.every((d) => !d.path.includes("\\")));
  assert.deepEqual(scanSpecDocs(docs, reg), []);
});

test("diag-check 全量通过", () => {
  const r = checkRegistry(root);
  assert.deepEqual(r.problems, []);
});

// ---- 反例：注册表 -------------------------------------------------------------
const ROW_E0201 = "| `E0201` | `E0201_USE_AFTER_OWN` | E | 现行 |";

test("码号重复 → 检出", () => {
  const v = tamper(ROW_E0201, "| `E0202` | `E0202_USE_AFTER_OWN` | E | 现行 |");
  assert.ok(v.some((x) => x.includes("码号重复：E0202")), v.join("\n"));
});

test("全名前缀与码号不符 → 检出", () => {
  const v = tamper(ROW_E0201, "| `E0201` | `E0299_USE_AFTER_OWN` | E | 现行 |");
  assert.ok(v.some((x) => x.includes("E0201 全名须为")), v.join("\n"));
});

test("级别与前缀不符、状态非法 → 检出", () => {
  assert.ok(tamper(ROW_E0201, "| `E0201` | `E0201_USE_AFTER_OWN` | W | 现行 |").some((x) => x.includes("级别 W 与码号前缀不符")));
  assert.ok(tamper(ROW_E0201, "| `E0201` | `E0201_USE_AFTER_OWN` | E | 已实现 |").some((x) => x.includes("状态非法")));
});

test("退役码仍带全名 → 检出", () => {
  const v = tamper("| `E0503` | — | E | 退役 |", "| `E0503` | `E0503_OLD` | E | 退役 |");
  assert.ok(v.some((x) => x.includes("E0503 已退役")), v.join("\n"));
});

test("别名指向未登记的码 → 检出", () => {
  const v = tamper("| `E0105_JN_PARSE_ERROR` | `E0105` |", "| `E0199_JN_PARSE_ERROR` | `E0199` |");
  assert.ok(v.some((x) => x.includes("所属码 E0199 未在 §2 登记")), v.join("\n"));
});

// ---- 反例：编译器与规范样本 -----------------------------------------------------
test("编译器使用未登记名 / 退役名 → 检出并点名", () => {
  const out = scanCompilerSources(
    [{ path: "x.ts", text: 'const a = "E0201_USE_AFTER_MOVE";\nconst b = "E0209_ARENA_PTR_ESCAPE";\nconst c = "E0105_JN_PARSE_ERROR";' }],
    reg,
  );
  assert.deepEqual(out, ["x.ts:1 编译器诊断名未登记 E0201_USE_AFTER_MOVE", "x.ts:2 编译器使用退役名 E0209_ARENA_PTR_ESCAPE"]);
});

test("规范引用未登记码 / 全名不符 → 检出；退役名与裸码放行", () => {
  const out = scanSpecDocs(
    [{
      path: "s.md",
      text: "见 `E0299`。\n违者 `E0201_USE_AFTER_MOVE`。\n旧名 `E0202_ARENA_INVALIDATION` 已废止，现行 `E0202`。\n`W0301_BOXED_OPTION_SUSPECT`",
    }],
    reg,
  );
  assert.deepEqual(out, ["s.md:1 码未登记 E0299", "s.md:2 全名与注册表不符 E0201_USE_AFTER_MOVE（登记为 E0201_USE_AFTER_OWN）"]);
});

// ---- 台账 D113：每条诊断都带修复建议，缺了失败关闭而不是打印 undefined ------------------------

test("D113：needFix 对缺失 / 非字符串 / 空串的修复建议抛内部错误，字符串原样通过", () => {
  assert.equal(needFix("E0106", "只读借用不能改"), "只读借用不能改");
  for (const bad of [undefined, null, "", "  ", 3]) {
    assert.throws(() => needFix("E0347", bad), /内部错误：诊断 E0347 没有修复建议/);
  }
});

const D113_PRELUDE = `struct In { n: i64 }
struct S { v: i64, arr: [3]i64, i: In, name: String }
struct T { v: i64 }
`;
const D113_CASES: ReadonlyArray<readonly [string, string, string]> = [
  ["pc_get：经只读 guard 写字段", "E0106", "fn f(h: handle S) -> void ! HandleError { h.get()?.v = 3 }"],
  ["pc_get_compound：经只读 guard 复合赋值", "E0106", "fn f(h: handle S) -> void ! HandleError { h.get()?.i.n += 3 }"],
  ["r8_alias：别名后的 borrow T 形参写 mut", "E0106", "type G = borrow T\nfn f(mut g: G) -> i64 { return g.v }"],
  ["r8_closure：闭包里 mut borrow T 形参", "E0106", "fn f() -> i64 { val c = fn[](mut g: borrow T) -> i64 { return g.v }\n  return 1 }"],
  ["rc_mut：围栏里写 borrow(mut) T", "E0326", "fn f(v: Vec<T>, i: i64) -> void { rcheck(v) { var g: borrow(mut) T = v[i]\n    g.v = 3 } }"],
  ["rc_unlisted_name：围栏清单里未声明的名字", "E0347", "fn f(v: Vec<T>) -> void { rcheck(zz) { } }"],
];

test("D113：六个探针（E0106 ×4、E0326、E0347）的每条诊断都带非空修复建议，且文字里没有 undefined", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-d113-"));
  try {
    for (const [name, code, body] of D113_CASES) {
      const file = join(dir, `${code}_${name.split("：")[0]}.jn`);
      writeFileSync(file, `${D113_PRELUDE}${body}\n`);
      const { current, paired } = frontendRun(file, true, false);
      const diags = [...current.segs.flatMap((sg) => sg.diagnostics), ...paired.map((p) => p.diag)];
      assert.ok(diags.some((d) => d.code?.startsWith(code)), `${name}：应报 ${code}，实际 ${diags.map((d) => d.code).join(",")}`);
      for (const d of diags) {
        assert.equal(typeof d.fixRecipe, "string", `${name}：${d.code} 缺修复建议`);
        assert.ok((d.fixRecipe ?? "").trim().length > 0 && !(d.fixRecipe ?? "").includes("undefined"), `${name}：${d.code} 的修复建议为空或含 undefined`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 台账 D124（用户 2026-11-16 裁定）：E0352 标在 fill: 后面的值上，点名使元素需要析构的位置，给逐元素写法
test("D124：E0352 的位置在 fill 值上，原因点名字段 / 层级，修法给逐元素写法", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-d124-"));
  try {
    const cases: readonly { name: string; src: string; line: number; col: number; endCol: number; must: readonly string[] }[] = [
      { name: "结构体字段", src: "struct S { v: Vec<i64> }\nfn f() {\n  val s: S = S { v: Vec.new() }\n  val a: [2]S = [2]S { fill: own s }\n}\n",
        line: 4, col: 30, endCol: 34, must: ["`S` 的字段 `v`", "`Vec<i64>` 拥有存储", "2 份", "重复释放"] },
      { name: "两层嵌套", src: "struct In { v: Vec<i64> }\nstruct Out { k: i64, i: In }\nfn f() {\n  val a: [2]Out = [2]Out { fill: Out { k: 1, i: In { v: Vec.new() } } }\n}\n",
        line: 4, col: 34, endCol: 69, must: ["`Out` 的字段 `i` → `In` 的字段 `v`"] },
      { name: "heap", src: "fn f() {\n  val a: [3]heap i64 = [3]heap i64 { fill: new heap i64 { 1 } }\n}\n",
        line: 2, col: 44, endCol: 61, must: ["`heap i64` 拥有堆存储", "3 份"] },
      { name: "泛型形参", src: "fn f<T>(own x: T) -> [2]T {\n  return [2]T { fill: own x }\n}\n",
        line: 2, col: 23, endCol: 27, must: ["类型形参 `T` 没有 `TrivialCopy` 约束", "<T: TrivialCopy>"] },
    ];
    for (const c of cases) {
      const file = join(dir, `${c.name}.jn`);
      writeFileSync(file, c.src);
      const { current, paired } = frontendRun(file, true, false);
      const diags = [...current.segs.flatMap((sg) => sg.diagnostics), ...paired.map((p) => p.diag)].filter((d) => d.code?.startsWith("E0352"));
      assert.equal(diags.length, 1, `${c.name}：应恰报 1 条 E0352，实际 ${diags.length}`);
      const d = diags[0]!;
      assert.deepEqual([d.span.startLine, d.span.startCol, d.span.endCol], [c.line, c.col, c.endCol], `${c.name}：位置应落在 fill: 后面的值上`);
      for (const m of c.must) assert.ok(d.message.includes(m), `${c.name}：消息应含「${m}」，实际：${d.message}`);
      assert.ok((d.fixRecipe ?? "").includes("逐元素写法") && (d.fixRecipe ?? "").includes("先建空容器"), `${c.name}：修法应给逐元素写法与先建空容器`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 台账 D73 / D82 / D86（用户 2026-11-16 裁定）：位置、码、文案点名（候选 / 改写写法 / 解构提示）
test("D73 / D82 / D86：E0339 改写成 is、E0319 提示解构、E0313 点名候选", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-d73-"));
  try {
    const cases: readonly { name: string; src: string; code: string; line: number; col: number; endCol: number; must: readonly string[] }[] = [
      { name: "d73_eq", src: "error Lm { A, B }\nfn f(x: Lm) -> bool { return x == Lm.A }\n", code: "E0339", line: 2, col: 30, endCol: 38, must: ["具名 error `Lm`", "改写成 `x is Lm.A`"] },
      { name: "d73_ne", src: "error Lm { A, B }\nfn f(x: Lm) -> bool { return x != Lm.A }\n", code: "E0339", line: 2, col: 30, endCol: 38, must: ["改写成 `!(x is Lm.A)`"] },
      { name: "d73_any", src: "fn f(x: AnyError, y: AnyError) -> bool { return x == y }\n", code: "E0339", line: 1, col: 49, endCol: 54, must: ["`AnyError`", "next/01 §1.2 第 23 条"] },
      { name: "d82_is", src: "struct R { a: i64 }\nfn f(r: R) -> bool { return r is R {} }\n", code: "E0319", line: 2, col: 34, endCol: 37, must: ["结构体 `R`", "恒成立的类型测试", "写 `R { a }` 解构"] },
      { name: "d82_bare", src: "struct R { a: i64 }\nfn f(r: R) -> bool { return r is R }\n", code: "E0319", line: 2, col: 34, endCol: 34, must: ["`R` 是恒成立的类型测试"] },
      { name: "d86_ret", src: "fn g<T: i64 | u8>(x: T) -> T { return 300 }\n", code: "E0313", line: 1, col: 39, endCol: 41, must: ["超出 `u8` 范围", "类型集约束 `T` 的候选 `u8`"] },
    ];
    for (const c of cases) {
      const file = join(dir, `${c.name}.jn`);
      writeFileSync(file, c.src);
      const { current, paired } = frontendRun(file, true, false);
      const diags = [...current.segs.flatMap((sg) => sg.diagnostics), ...paired.map((p) => p.diag)].filter((d) => d.code?.startsWith(c.code));
      assert.equal(diags.length, 1, `${c.name}：应恰报 1 条 ${c.code}，实际 ${diags.length}`);
      const d = diags[0]!;
      assert.deepEqual([d.span.startLine, d.span.startCol, d.span.endCol], [c.line, c.col, c.endCol], `${c.name}：位置`);
      for (const m of c.must) assert.ok(d.message.includes(m), `${c.name}：消息应含「${m}」，实际：${d.message}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// S2.2-3 Batch 2 第 0 步（台账 D121 ② / D122 / D137）：位置与文案
test("D121 ② / D122 / D137：钩子带类型形参报 E0228；null 实参的诊断与修复建议指向显式类型实参；error 有序比较与左侧变体按实际操作数给 is 改写；类型集候选点名；别名裸模式", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-b2z-"));
  try {
    const cases: readonly { name: string; src: string; code: string; line: number; col: number; endCol: number; must: readonly string[]; fixMust?: readonly string[] }[] = [
      { name: "d121", src: "struct S { n: i64 }\nimpl S { fn drop<U>(own self) {} }\n", code: "E0228", line: 2, col: 10, endCol: 32, must: ["没有自己的类型形参"] },
      { name: "d122", src: "fn gid<T>(a: T) -> T { return a }\nfn f() -> i64 {\n  val k: i64? = gid(null)\n  return k ?? 3\n}\n", code: "E0345", line: 3, col: 21, endCol: 24, must: ["`null` 不参与类型实参推断", "gid<i64?>"], fixMust: ["gid<i64?>(null)", "choose<i64?>(c, null, v)"] },
      { name: "d137_ord", src: "error Lm { A, B }\nfn f(x: Lm) -> bool { return x < Lm.B }\n", code: "E0339", line: 2, col: 30, endCol: 37, must: ["未实现 `impl Ord`", "具名 error `Lm` 不自动合成"] },
      { name: "d137_left", src: "error Lm { A, B }\nfn f(err: Lm) -> bool { return Lm.A == err }\n", code: "E0339", line: 2, col: 32, endCol: 42, must: ["改写成 `err is Lm.A`"] },
      { name: "d137_ne", src: "error Lm { A, B }\nfn f(err: Lm) -> bool { return err != Lm.B }\n", code: "E0339", line: 2, col: 32, endCol: 42, must: ["改写成 `!(err is Lm.B)`"] },
      { name: "d137_kind", src: "fn bad<T: i64 | bool>(x: T) -> T { return 1 }\n", code: "E0345", line: 1, col: 43, endCol: 43, must: ["类型集约束 `T` 的候选 `bool` 不接受"] },
      { name: "d137_alias", src: "struct Bx<T> { v: T }\ntype A = Bx<i64>\nfn bad(a: A) -> bool { return a is A }\n", code: "E0319", line: 3, col: 36, endCol: 36, must: ["恒成立的类型测试"] },
    ];
    for (const c of cases) {
      const file = join(dir, `${c.name}.jn`);
      writeFileSync(file, c.src);
      const { current, paired } = frontendRun(file, true, false);
      const diags = [...current.segs.flatMap((sg) => sg.diagnostics), ...paired.map((p) => p.diag)].filter((d) => d.code?.startsWith(c.code));
      assert.equal(diags.length, 1, `${c.name}：应恰报 1 条 ${c.code}，实际 ${diags.length}`);
      const d = diags[0]!;
      assert.deepEqual([d.span.startLine, d.span.startCol, d.span.endCol], [c.line, c.col, c.endCol], `${c.name}：位置`);
      for (const m of c.must) assert.ok(d.message.includes(m), `${c.name}：消息应含「${m}」，实际：${d.message}`);
      for (const m of c.fixMust ?? []) assert.ok((d.fixRecipe ?? "").includes(m), `${c.name}：修复建议应含「${m}」，实际：${d.fixRecipe}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 台账 D212：检查 .jn 时整体透传 .jni 解析期错误（位置标成 .jni），同时检查 .jni 与 .jn 时同一条解析错误只报一次
test("D212：配对 .jni 解析期错误整体透传，双文件同检去重只报一次", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-d212-"));
  try {
    const jni1 = join(dir, "a.jni");
    const jn1 = join(dir, "a.jn");
    writeFileSync(jni1, "```jenny_decl\nmodule a\npub fn good() -> i64 (\n```\n");
    writeFileSync(jn1, "module a\npub fn good() -> i64 { return 1 }\n");
    const rJn1 = frontendRun(jn1, true, false);
    const e105 = rJn1.paired.filter((p) => p.diag.code?.startsWith("E0105"));
    assert.equal(e105.length, 1, "单检 .jn 应透传 1 条 E0105");
    assert.ok(e105[0]!.diag.span.file.endsWith("a.jni"), `位置应标成 .jni，实际：${e105[0]!.diag.span.file}`);

    for (const pair of [[jni1, jn1], [jn1, jni1]] as const) {
      const batch = checkFiles(pair, false);
      const allE105 = batch.flatMap((r) => [
        ...r.current.segs.flatMap((s) => s.diagnostics),
        ...r.paired.map((p) => p.diag),
      ]).filter((d) => d.code?.startsWith("E0105"));
      assert.equal(allE105.length, 1, `同检 [${pair.map((p) => p.slice(-5)).join(", ")}] 时 E0105 应去重只报 1 次，实际 ${allE105.length}`);
    }

    const jni2 = join(dir, "b.jni");
    const jn2 = join(dir, "b.jn");
    writeFileSync(jni2, "```jenny_decl\nmodule b\npub struct S { pub x: i64 }\npub fn f(x: b::S) -> i64\n```\n");
    writeFileSync(jn2, "module b\npub fn f(x: S) -> i64 { return x.x }\n");
    const batch2 = checkFiles([jni2, jn2], false);
    const allE110 = batch2.flatMap((r) => [
      ...r.current.segs.flatMap((s) => s.diagnostics),
      ...r.paired.map((p) => p.diag),
    ]).filter((d) => d.code?.startsWith("E0110"));
    assert.equal(allE110.length, 1, `同检 b.jni + b.jn 时 E0110 应去重只报 1 次，实际 ${allE110.length}`);
    assert.ok(allE110[0]!.span.file.endsWith("b.jni"), `位置应标成 .jni，实际：${allE110[0]!.span.file}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// S2.3-1d 返工 R2（用户 Q1 裁定 A）：Q13 arena 内建同名遮蔽提示文案锁定（E0346 与 E0345 正反对照）
test("S2.3-1d Q1 裁定 A：arena 内建同名遮蔽的 E0346（个数不符）与 E0345（类型不符）在目标类型有同名方法时消息含 (*p).m(...) 提示，无同名方法时不含", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-q13-hint-"));
  try {
    const cases: readonly { name: string; src: string; code: string; wantHint: string | null }[] = [
      {
        name: "e0346_with_shadow",
        src: "struct Node { kind: i64 }\nimpl Node { fn get(self, k: i64) -> i64 { return self.kind + k } }\n@safe(\"test\")\nfn bad(p: arena Node) -> i64 {\n  val k: i64 = p.kind\n  p.get(1)\n  return k\n}\n",
        code: "E0346",
        wantHint: "(*p).get(...)",
      },
      {
        name: "e0346_without_shadow",
        src: "struct Plain { kind: i64 }\n@safe(\"test\")\nfn bad(p: arena Plain) -> i64 {\n  val k: i64 = p.kind\n  p.get(1)\n  return k\n}\n",
        code: "E0346",
        wantHint: null,
      },
      {
        name: "e0345_bind_with_shadow",
        src: "struct Node { kind: i64 }\nimpl Node { fn eq(self, x: i64) -> bool { return self.kind == x } }\n@safe(\"test\")\nfn bad(p: arena Node) -> bool {\n  val k: i64 = p.kind\n  val b: bool = p.eq(k)\n  return b\n}\n",
        code: "E0345",
        wantHint: "(*p).eq(...)",
      },
      {
        name: "e0345_stmt_with_shadow",
        src: "struct Node { kind: i64 }\nimpl Node { fn eq(self, x: i64) -> bool { return self.kind == x } }\n@safe(\"test\")\nfn bad(p: arena Node) -> i64 {\n  val k: i64 = p.kind\n  p.eq(k)\n  return k\n}\n",
        code: "E0345",
        wantHint: "(*p).eq(...)",
      },
      {
        name: "e0345_bind_without_shadow",
        src: "struct Plain { kind: i64 }\n@safe(\"test\")\nfn bad(p: arena Plain) -> bool {\n  val k: i64 = p.kind\n  val b: bool = p.eq(k)\n  return b\n}\n",
        code: "E0345",
        wantHint: null,
      },
      {
        name: "e0345_stmt_without_shadow",
        src: "struct Plain { kind: i64 }\n@safe(\"test\")\nfn bad(p: arena Plain) -> i64 {\n  val k: i64 = p.kind\n  p.eq(k)\n  return k\n}\n",
        code: "E0345",
        wantHint: null,
      },
    ];
    for (const c of cases) {
      const file = join(dir, `${c.name}.jn`);
      writeFileSync(file, c.src);
      const { current, paired } = frontendRun(file, true, false);
      const diags = [...current.segs.flatMap((sg) => sg.diagnostics), ...paired.map((p) => p.diag)].filter((d) => d.code?.startsWith(c.code));
      assert.equal(diags.length, 1, `${c.name}：应恰报 1 条 ${c.code}，实际 ${diags.map((d) => `${d.code}:${d.message}`).join(" | ")}`);
      const msg = diags[0]!.message;
      if (c.wantHint !== null) {
        assert.ok(
          msg.includes("当前解析为 `arena` 内建方法") && msg.includes(c.wantHint),
          `${c.name}：消息应含「当前解析为 \`arena\` 内建方法」与「${c.wantHint}」，实际：${msg}`,
        );
      } else {
        assert.ok(
          !msg.includes("当前解析为") && !msg.includes("(*p)."),
          `${c.name}：目标类型无同名方法时消息不应含 (*p).m(...) 提示，实际：${msg}`,
        );
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// P-26 / D61 / D77（第 0 步核对 #3a 与 E0118 单报精确行号）：直检 .jni 单报 E0118 不偏移、双检去重；.jni jenny_test 在包模式与无清单模式下读写本模块私有字段均零诊断
test("P-26 / D61 / D77：直检 .jni 单报 E0118 行号不偏移且双检去重；jenny_test 在包模式与无清单模式下均可读写本模块私有字段", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-p26-jni-"));
  try {
    // 1. 直检 .jni（无清单与包模式）单报 E0118，行号精准落在声明行（第 4 行）
    const jniPriv = join(dir, "priv.jni");
    const jnPriv = join(dir, "priv.jn");
    writeFileSync(jniPriv, "```jenny_decl\nmodule priv\n\nfn hidden() -> i64\npub fn ok() -> i64\n```\n");
    writeFileSync(jnPriv, "module priv\nfn hidden() -> i64 { return 1 }\npub fn ok() -> i64 { return 1 }\n");
    const rJni = frontendRun(jniPriv, true, false);
    const jniE118 = [...rJni.current.segs.flatMap((s) => s.diagnostics.map((d) => ({ d, line: d.span.startLine + s.segment.lineOffset - 1 }))), ...rJni.paired.map((p) => ({ d: p.diag, line: p.diag.span.startLine }))].filter((x) => x.d.code?.startsWith("E0118"));
    assert.equal(jniE118.length, 1, `直检 priv.jni 应恰报 1 条 E0118，实际 ${jniE118.length}`);
    assert.equal(jniE118[0]!.line, 4, `E0118 渲染行号应为第 4 行，实际 ${jniE118[0]!.line}`);
    const batch = checkFiles([jniPriv, jnPriv], false);
    const pairE118 = batch.flatMap((r) => [
      ...r.current.segs.flatMap((s) => s.diagnostics),
      ...r.paired.map((p) => p.diag),
    ]).filter((d) => d.code?.startsWith("E0118"));
    assert.equal(pairE118.length, 1, `同检 priv.jni + priv.jn 应去重只报 1 条 E0118，实际 ${pairE118.length}`);

    // 2. 无清单模式（pkg === null）下 .jni jenny_test 读写本模块私有字段零诊断
    const jniSingle = join(dir, "solo.jni");
    const jnSingle = join(dir, "solo.jn");
    writeFileSync(jniSingle, "```jenny_decl\nmodule solo\n\npub struct S { pub x: i64, secret: i64 }\npub fn make() -> S\n```\n\n```jenny_test\ntest \"own_priv\" {\n  var s: S = make()\n  s.secret = s.secret + 1\n  assert(s.secret == 8)\n}\n```\n");
    writeFileSync(jnSingle, "module solo\npub fn make() -> S { return S { x: 1, secret: 7 } }\n");
    const rSolo = frontendRun(jniSingle, true, false);
    const soloDiags = [...rSolo.current.segs.flatMap((s) => s.diagnostics), ...rSolo.paired.map((p) => p.diag)];
    assert.deepEqual(soloDiags, [], `无清单模式 .jni jenny_test 读写本模块私有字段应零诊断，实际：${soloDiags.map((d) => `${d.code}:${d.message}`).join(" | ")}`);

    // 3. 包模式（Tapestry.toml）下 .jni jenny_test 读写本模块私有字段零诊断
    const pkgDir = mkdtempSync(join(tmpdir(), "jenny-p26-pkg-"));
    try {
      writeFileSync(join(pkgDir, "Tapestry.toml"), "[package]\nname = \"demo\"\n");
      const jniPkg = join(pkgDir, "mod.jni");
      const jnPkg = join(pkgDir, "mod.jn");
      writeFileSync(jniPkg, "```jenny_decl\nmodule demo\n\npub struct S { pub x: i64, secret: i64 }\npub fn make() -> S\n```\n\n```jenny_test\ntest \"own_priv_pkg\" {\n  var s: S = make()\n  s.secret = s.secret + 1\n  assert(s.secret == 8)\n}\n```\n");
      writeFileSync(jnPkg, "module demo\npub fn make() -> S { return S { x: 1, secret: 7 } }\n");
      const rPkg = frontendRun(jniPkg, true, false);
      const pkgDiags = [...rPkg.current.segs.flatMap((s) => s.diagnostics), ...rPkg.paired.map((p) => p.diag)];
      assert.deepEqual(pkgDiags, [], `包模式 .jni jenny_test 读写本模块私有字段应零诊断，实际：${pkgDiags.map((d) => `${d.code}:${d.message}`).join(" | ")}`);
    } finally {
      rmSync(pkgDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 台账 D271 + 用户决策 Q1 选 A（Q2）：真实命令行入口验证 .jn 与 .jni 检查/运行结论一致（无清单与包模式）
test("D271：真实 CLI 入口 check .jn / check .jni / run .jn 对配对测试区与声明区结论一致", () => {
  const jennyCli = join(root, "compiler/src/jenny.ts");
  const runCli = (args: readonly string[]) => {
    const r = spawnSync(process.execPath, [jennyCli, ...args], { encoding: "utf8" });
    return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
  };
  const dir = mkdtempSync(join(tmpdir(), "jenny-d271-cli-"));
  try {
    // 1. 无清单：测试区参数类型错（a5g 同构）→ check .jn / check .jni / run .jn 均退出 1 且报 E0345（不进 jrt illtyped）
    const jni1 = join(dir, "a5g.jni");
    const jn1 = join(dir, "a5g.jn");
    writeFileSync(jni1, "```jenny_decl\nmodule a5g\npub fn foo(x: i64) -> i64\n```\n\n```jenny_test\ntest \"t\" {\n  foo(true)\n}\n```\n");
    writeFileSync(jn1, "module a5g\npub fn foo(x: i64) -> i64 { return x }\n");
    for (const args of [["check", jn1], ["check", jni1], ["run", jn1]] as const) {
      const r = runCli(args);
      assert.equal(r.status, 1, `a5g ${args[0]} 应退出 1，实际 ${r.status}：\n${r.out}`);
      assert.ok(r.out.includes("E0345_TYPE_MISMATCH"), `a5g ${args[0]} 应报 E0345：\n${r.out}`);
      assert.ok(!r.out.includes("illtyped"), `a5g ${args[0]} 不得进入 jrt illtyped：\n${r.out}`);
    }

    // 2. 无清单：测试区调用 .jn 私有函数（a5h 同构）→ 均报 E0347
    const jni2 = join(dir, "a5h.jni");
    const jn2 = join(dir, "a5h.jn");
    writeFileSync(jni2, "```jenny_decl\nmodule a5h\npub fn run() -> i64\n```\n\n```jenny_test\ntest \"t\" {\n  foo(true)\n}\n```\n");
    writeFileSync(jn2, "module a5h\nfn foo(x: i64) -> i64 { return x }\npub fn run() -> i64 { return foo(1) }\n");
    for (const args of [["check", jn2], ["check", jni2], ["run", jn2]] as const) {
      const r = runCli(args);
      assert.equal(r.status, 1, `a5h ${args[0]} 应退出 1，实际 ${r.status}：\n${r.out}`);
      assert.ok(r.out.includes("E0347_UNDECLARED_NAME"), `a5h ${args[0]} 应报 E0347：\n${r.out}`);
      assert.ok(!r.out.includes("illtyped"), `a5h ${args[0]} 不得进入 jrt illtyped：\n${r.out}`);
    }

    // 3. 无清单：.jni 声明区错型常量（Q2-A 健全性）→ check .jn / check .jni / run .jn --fn f 均报 E0345
    const jni3 = join(dir, "badc.jni");
    const jn3 = join(dir, "badc.jn");
    writeFileSync(jni3, "```jenny_decl\nmodule badc\npub const BAD: i64 = \"hello\"\npub fn f() -> i64\n```\n");
    writeFileSync(jn3, "module badc\npub fn f() -> i64 { return BAD }\n");
    for (const args of [["check", jn3], ["check", jni3], ["run", jn3, "--fn", "f"]] as const) {
      const r = runCli(args);
      assert.equal(r.status, 1, `badc ${args[0]} 应退出 1，实际 ${r.status}：\n${r.out}`);
      assert.ok(r.out.includes("E0345_TYPE_MISMATCH"), `badc ${args[0]} 应报 E0345：\n${r.out}`);
      assert.ok(!r.out.includes("illtyped"), `badc ${args[0]} 不得进入 jrt illtyped：\n${r.out}`);
    }

    // 4. 包模式（Tapestry.toml）：合法测试区三命令全通过，错误测试区三命令同报 E0345
    const pkgOk = mkdtempSync(join(tmpdir(), "jenny-d271-pkgok-"));
    const pkgBad = mkdtempSync(join(tmpdir(), "jenny-d271-pkgbad-"));
    try {
      writeFileSync(join(pkgOk, "Tapestry.toml"), "[package]\nname = \"demo\"\n");
      const okJni = join(pkgOk, "mod.jni");
      const okJn = join(pkgOk, "mod.jn");
      writeFileSync(okJni, "```jenny_decl\nmodule demo\npub fn inc(x: i64) -> i64\n```\n\n```jenny_test\ntest \"ok\" {\n  assert(inc(41) == 42)\n}\n```\n");
      writeFileSync(okJn, "module demo\npub fn inc(x: i64) -> i64 { return x + 1 }\n");
      for (const args of [["check", okJn], ["check", okJni], ["run", okJn]] as const) {
        const r = runCli(args);
        assert.equal(r.status, 0, `pkgOk ${args[0]} 应退出 0，实际 ${r.status}：\n${r.out}`);
      }

      writeFileSync(join(pkgBad, "Tapestry.toml"), "[package]\nname = \"demo\"\n");
      const badJni = join(pkgBad, "mod.jni");
      const badJn = join(pkgBad, "mod.jn");
      writeFileSync(badJni, "```jenny_decl\nmodule demo\npub fn inc(x: i64) -> i64\n```\n\n```jenny_test\ntest \"bad\" {\n  inc(false)\n}\n```\n");
      writeFileSync(badJn, "module demo\npub fn inc(x: i64) -> i64 { return x + 1 }\n");
      for (const args of [["check", badJn], ["check", badJni], ["run", badJn]] as const) {
        const r = runCli(args);
        assert.equal(r.status, 1, `pkgBad ${args[0]} 应退出 1，实际 ${r.status}：\n${r.out}`);
        assert.ok(r.out.includes("E0345_TYPE_MISMATCH"), `pkgBad ${args[0]} 应报 E0345：\n${r.out}`);
      }
    } finally {
      rmSync(pkgOk, { recursive: true, force: true });
      rmSync(pkgBad, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P06-1 E0119 全链路透传：checkFile(.jn/.jni)、run(parseSource) 阻断执行、配对异引号属性零 E0114 与 spec_audit expect=E0119", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-p06-1-e0119-"));
  try {
    // 1. checkFile .jn 精准报 E0119_MULTILINE_STRING_INDENT（不降级为 E0105，不跑语义级联报错）
    const badJn = join(dir, "bad.jn");
    const badSrc = "module p\npub fn f() -> literal {\n  return `\n    ok\n  short\n    `\n}\n";
    writeFileSync(badJn, badSrc, "utf8");
    const rJn = frontendRun(badJn, true, false);
    const jnDiags = rJn.current.segs.flatMap((s) => s.diagnostics);
    assert.equal(jnDiags.length, 1, `应恰报 1 条 E0119，实得：${jnDiags.map((d) => `${d.code}:${d.message}`).join("; ")}`);
    assert.equal(jnDiags[0]!.code, "E0119_MULTILINE_STRING_INDENT");
    assert.ok((jnDiags[0]!.fixRecipe ?? "").length > 0);
    assert.equal(jnDiags[0]!.span.startLine, 5);

    // 2. checkFile .jni 精准报 E0119_MULTILINE_STRING_INDENT（不降级为 E0105_JNI_PARSE_ERROR）
    const badJni = join(dir, "bad.jni");
    writeFileSync(badJni, "```jenny_test\ntest \"t\" {\n  val s: literal = `\n    hi`\n}\n```\n", "utf8");
    const rJni = frontendRun(badJni, true, false);
    const jniDiags = rJni.current.segs.flatMap((s) => s.diagnostics);
    assert.equal(jniDiags.length, 1, `直检 .jni 应恰报 1 条 E0119，实得：${jniDiags.map((d) => d.code).join(",")}`);
    assert.equal(jniDiags[0]!.code, "E0119_MULTILINE_STRING_INDENT");

    // 3. run 模式（parseSource）含 E0119 文件必须阻断（parseErrors 非空，不进入运行期）
    const parsedRun = parseSource(badSrc, badJn);
    assert.ok(parsedRun.parseErrors.length > 0, "含 E0119 的文件在 run 模式 parseSource 须产生 parseErrors 阻断运行");

    // 4. 配对 .jni / .jn 异引号同值声明属性（@operator("+") vs @operator(`+`)、@verify("contracts") vs @verify(`contracts`)）零 E0114
    const pairJni = join(dir, "pair.jni");
    const pairJn = join(dir, "pair.jn");
    writeFileSync(
      pairJni,
      "```jenny_decl\nmodule pair\n@verify(\"contracts\")\npub struct N {\n  pub v: i64,\n}\nimpl N {\n  @operator(\"+\")\n  pub fn add(self, rhs: N) -> N\n}\n```\n",
      "utf8",
    );
    writeFileSync(
      pairJn,
      "module pair\n@verify(`contracts`)\npub struct N {\n  pub v: i64,\n}\nimpl N {\n  @operator(`+`)\n  pub fn add(self, rhs: N) -> N {\n    return N { v: self.v + rhs.v }\n  }\n}\n",
      "utf8",
    );
    const rPair = checkFiles([pairJni, pairJn], false);
    const pairErrs = rPair.flatMap((r) => [
      ...r.current.segs.flatMap((s) => s.diagnostics),
      ...r.paired.map((p) => p.diag),
    ]);
    assert.deepEqual(pairErrs, [], `异引号同值声明属性配对不得报 E0114：${pairErrs.map((d) => `${d.code}:${d.message}`).join("; ")}`);

    // 5. spec_audit_lib.ts 的 expect=E0119 精准匹配 E0119（撤回透传必红）
    const auditMd = join(dir, "e0119_audit.md");
    writeFileSync(
      auditMd,
      [
        "# E0119 Audit Probe",
        "",
        "````jenny expect=E0119",
        "pub fn bad() -> literal {",
        "  return `",
        "    hi`",
        "}",
        "````",
        "",
      ].join("\n"),
      "utf8",
    );
    const auditRc = runSpecAudit(["--check-file", auditMd]);
    assert.equal(auditRc, 0, "spec_audit expect=E0119 应返回 0");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

console.log(`\n${passed} 项全部通过`);
