// ============================================================================
// state_guard —— 模块级状态登记守卫（regress E37；T-20261114-compiler-state-reset 第 3 步）
//
// 把 tools/state_scan.ts 扫出的 `compiler/src` 模块级可变状态与 src/state_reset.ts 的登记表逐项比对，
// 并独立对 `compiler/runtime` 执行零模块级可变状态守卫（严守 E43：src/state_reset.ts 绝不导入 runtime/）：
//   1. 扫到了、没登记      → 红（谁加了模块级状态却没接复位，当场拦住）
//   2. 登记了、已不存在    → 红（状态删了或改名了，登记表要同步）
//   3. 登记为“复位”的项，所属复位函数（登记表里写明函数名与文件）必须真的存在，且函数体里写到了这个变量
//      （赋值、`.length = 0`、`.clear()` 之一）——防止“登记了但复位函数漏了这一项”
//   4. 登记为“豁免”的项必须写理由（非空）
//   5. 登记表里的每个复位函数都被 `resetCompilerState()` 调用（登记表里的函数引用就是被调用的那一个）
//
// `--self-test`：用临时目录里的夹具源码验证扫描规则——每种形态（let / container / instance / iife / static / global）
//   各有“会报”的正例，只读常量、加载期才写的表、对象字面量值单例各有“不会报”的反例。
// 运行：node tools/state_guard.ts [--self-test] [--list]
// 退出码：有任何一条红为 1。
// ============================================================================

import ts from "typescript";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runtimeDir, scanState, srcDir, type StateFinding } from "./state_scan.ts";
import { STATE_REGISTRY } from "../src/state_reset.ts";

/** `compiler/runtime/` 专属只读豁免表（原则上为空；严守 E43 不挂进 src/state_reset.ts） */
export interface RuntimeStateExemption {
  readonly file: string;
  readonly name: string;
  readonly reason: string;
}

export const RUNTIME_STATE_EXEMPTIONS: readonly RuntimeStateExemption[] = [];

/** 函数体里被写到的标识符名：赋值左侧（含 `x.length = 0`、`x[k] = …` 的根）、`++/--`、`x.clear()` / `x.length = 0` */
function writtenNames(fnBody: ts.Node): Set<string> {
  const out = new Set<string>();
  const rootName = (e: ts.Expression): string | null => {
    let cur: ts.Expression = e;
    while (ts.isPropertyAccessExpression(cur) || ts.isElementAccessExpression(cur) || ts.isParenthesizedExpression(cur) || ts.isNonNullExpression(cur)) cur = cur.expression;
    return ts.isIdentifier(cur) ? cur.text : null;
  };
  const visit = (n: ts.Node): void => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const r = rootName(n.left);
      if (r !== null) out.add(r);
    }
    if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) {
      const r = rootName(n.operand);
      if (r !== null) out.add(r);
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "clear") {
      const r = rootName(n.expression.expression);
      if (r !== null) out.add(r);
    }
    ts.forEachChild(n, visit);
  };
  visit(fnBody);
  return out;
}

/** `file` 里名为 `fnName` 的顶层函数声明体里被写到的标识符；找不到函数返回 null */
function resetWrites(file: string, fnName: string): Set<string> | null {
  const sf = ts.createSourceFile(file, readFileSync(join(srcDir, file), "utf8"), ts.ScriptTarget.ES2024, true);
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name?.text === fnName && st.body !== undefined) return writtenNames(st.body);
  }
  return null;
}

export function guard(findings: readonly StateFinding[]): string[] {
  const problems: string[] = [];
  const registered = new Map<string, string>();
  for (const e of STATE_REGISTRY) {
    for (const v of e.vars) {
      const key = `${e.file}#${v}`;
      if (registered.has(key)) problems.push(`登记重复：${key}`);
      registered.set(key, e.kind);
    }
    if (e.kind === "exempt" && e.reason.trim() === "") problems.push(`豁免项 ${e.file}#${e.vars.join(",")} 没写理由`);
    if (e.kind === "reset") {
      if (e.resetName === undefined || e.reset === undefined) {
        problems.push(`复位项 ${e.file}#${e.vars.join(",")} 缺复位函数`);
      } else {
        if (e.reset.name !== e.resetName) problems.push(`复位项 ${e.file}：登记的函数名 ${e.resetName} 与函数引用 ${e.reset.name} 不符`);
        const w = resetWrites(e.file, e.resetName);
        if (w === null) problems.push(`复位项 ${e.file}：文件里找不到顶层函数 ${e.resetName}`);
        else for (const v of e.vars) if (!w.has(v.split(".").pop()!)) problems.push(`复位函数 ${e.file}#${e.resetName} 没有写到登记的变量 ${v}`);
      }
    }
  }
  const found = new Map(findings.map((f) => [f.key, f]));
  for (const f of findings) {
    if (!registered.has(f.key)) problems.push(`未登记的模块级状态：${f.key}（${f.form}，行 ${f.line}；${f.detail}）——接上复位并登记到 src/state_reset.ts，或写理由豁免`);
  }
  for (const key of registered.keys()) {
    if (!found.has(key)) problems.push(`登记了但扫描不到：${key}（状态已删除或改名，同步登记表）`);
  }
  return problems;
}

/** `compiler/runtime/` 独立零模块级可变状态守卫（JrtProfiler 切片 A1） */
export function guardRuntime(
  findings: readonly StateFinding[],
  exemptions: readonly RuntimeStateExemption[] = RUNTIME_STATE_EXEMPTIONS,
): string[] {
  const problems: string[] = [];
  const exemptMap = new Map<string, string>();
  for (const e of exemptions) {
    const key = `${e.file}#${e.name}`;
    if (exemptMap.has(key)) problems.push(`runtime 豁免重复：${key}`);
    if (e.reason.trim() === "") problems.push(`runtime 豁免项 ${key} 没写理由`);
    exemptMap.set(key, e.reason);
  }
  const found = new Map(findings.map((f) => [f.key, f]));
  for (const f of findings) {
    if (!exemptMap.has(f.key)) {
      problems.push(
        `runtime/ 禁止未豁免的模块级可变状态：runtime/${f.key}（${f.form}，行 ${f.line}；${f.detail}）——请迁入实例字段，或经评审写理由登记到 state_guard.ts RUNTIME_STATE_EXEMPTIONS`,
      );
    }
  }
  for (const key of exemptMap.keys()) {
    if (!found.has(key)) {
      problems.push(`runtime 豁免项已不存在：runtime/${key}（同步清理 RUNTIME_STATE_EXEMPTIONS）`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// 自检：夹具验证扫描规则
// ---------------------------------------------------------------------------

const FIXTURE = `
import { helper } from "./other.ts";
export let counter = 0;                                   // let（必报）
var legacy: string | null = null;                         // var（必报）
const cache = new Map<string, number>();                  // 运行期 .set → 报 container
export function put(k: string): void { cache.set(k, 1); }
const stackBuf: number[] = [];                            // 数组字面量，运行期 push → 报 container
export function push(n: number): void { stackBuf.push(n); }
const objState = { n: 0 };                                // 对象字面量，运行期 ++ → 报 container
export function bump(): void { objState.n++; }
const escaped = new Set<string>();                        // 逃逸给别的函数 → 报 container
export function leak(): void { helper(escaped); }
const loadOnly = new Map<string, number>();               // 只在加载期写 → 不报
loadOnly.set("a", 1);
for (const k of ["b", "c"]) loadOnly.set(k, 2);
export function readLoadOnly(k: string): number | undefined { return loadOnly.get(k); }
const roSet: ReadonlySet<string> = new Set(["x"]);        // 声明只读 → 不报
export function hasRo(k: string): boolean { return roSet.has(k); }
type RoTable = ReadonlyMap<string, number>;                // D206：类型别名展开后是只读类型
type RoTable2 = RoTable;                                   // 别名链
type RoList = readonly string[];
const aliasRo: RoTable = new Map([["k", 1]]);              // 别名到 ReadonlyMap → 不报
export function putAlias(k: string): number | undefined { return aliasRo.get(k) ?? helper(aliasRo) as undefined; }
const aliasRo2: RoTable2 = new Map([["k", 1]]);            // 别名链 → 不报
export function useAlias2(): unknown { return helper(aliasRo2); }
const aliasList: RoList = ["a"];                           // 别名到 readonly T[] → 不报
export function useAliasList(): unknown { return helper(aliasList); }
type MutTable = Map<string, number>;
const aliasMut: MutTable = new Map();                      // 别名到可变 Map，运行期写 → 报 container
export function putAliasMut(k: string): void { aliasMut.set(k, 1); }
const asConst = ["a", "b"] as const;                      // as const → 不报
export function pick(i: number): string { return asConst[i]!; }
const single = { kind: "Bool" };                          // 对象字面量值单例整体传递 → 不报
export function useSingle(): unknown { return helper(single); }
const spread = new Set(["p"]);                            // 展开 / for-of / new Set(x) 只读使用 → 不报
export function readSpread(): string[] { return [...spread, ...new Set(spread)]; }
class Reg { n = 0; }
const inst = new Reg();                                   // 自定义类实例 → 报 instance
export function useInst(): number { return inst.n; }
const closure = (() => { let n = 0; return () => ++n; })(); // IIFE 闭包状态 → 报 iife
export function tick(): number { return closure(); }
class S { static n = 0; static readonly K = 1; }          // 非 readonly 静态字段 → 报 static
export function useS(): number { return S.n + S.K; }
export function setEnv(): void { process.env.JENNY_X = "1"; } // 全局写入 → 报 global
`;

const FIXTURE_OTHER = `export function helper(x: unknown): unknown { return x; }\n`;

function selfTest(): number {
  const dir = mkdtempSync(join(tmpdir(), "jenny_state_scan_"));
  try {
    mkdirSync(join(dir, "sub"), { recursive: true });
    writeFileSync(join(dir, "fixture.ts"), FIXTURE);
    writeFileSync(join(dir, "other.ts"), FIXTURE_OTHER);
    const got = new Map(scanState(dir).map((f) => [f.key, f.form]));
    const want: [string, string | null][] = [
      ["fixture.ts#counter", "let"], ["fixture.ts#legacy", "let"],
      ["fixture.ts#cache", "container"], ["fixture.ts#stackBuf", "container"], ["fixture.ts#objState", "container"], ["fixture.ts#escaped", "container"],
      ["fixture.ts#inst", "instance"], ["fixture.ts#closure", "iife"], ["fixture.ts#S.n", "static"], ["fixture.ts#global:process.env", "global"],
      ["fixture.ts#aliasMut", "container"], ["fixture.ts#aliasRo", null], ["fixture.ts#aliasRo2", null], ["fixture.ts#aliasList", null],
      ["fixture.ts#loadOnly", null], ["fixture.ts#roSet", null], ["fixture.ts#asConst", null], ["fixture.ts#single", null], ["fixture.ts#spread", null], ["fixture.ts#S.K", null],
    ];
    let failed = 0;
    for (const [key, form] of want) {
      const actual = got.get(key) ?? null;
      if (actual !== form) {
        failed += 1;
        console.log(`❌ ${key}：应为 ${form ?? "不报"}，实为 ${actual ?? "不报"}`);
      }
    }
    // 守卫逻辑：未登记 / 登记已不存在 都能报
    const fake: StateFinding = { key: "no/such.ts#ghost", file: "no/such.ts", name: "ghost", line: 1, form: "let", detail: "夹具" };
    const probs = guard([fake]);
    if (!probs.some((p) => p.startsWith("未登记的模块级状态：no/such.ts#ghost"))) { failed += 1; console.log("❌ 守卫没有报出未登记项"); }
    if (STATE_REGISTRY.length > 0 && !probs.some((p) => p.startsWith("登记了但扫描不到："))) { failed += 1; console.log("❌ 守卫没有报出登记了但不存在的项"); }
    // runtime/ 守卫正反例：未豁免 let/container 必拦、空理由豁免必拦、陈旧豁免必拦、空表合法放行
    const rtLeak: StateFinding = { key: "profiler.ts#leak", file: "profiler.ts", name: "leak", line: 1, form: "let", detail: "顶层 let / var" };
    const rtProbs1 = guardRuntime([rtLeak], []);
    if (!rtProbs1.some((p) => p.includes("runtime/profiler.ts#leak"))) { failed += 1; console.log("❌ runtime 守卫没有拦截未豁免顶层 let"); }
    const rtProbs2 = guardRuntime([rtLeak], [{ file: "profiler.ts", name: "leak", reason: "   " }]);
    if (!rtProbs2.some((p) => p.includes("没写理由"))) { failed += 1; console.log("❌ runtime 守卫没有拦截空理由豁免"); }
    const rtProbs3 = guardRuntime([], [{ file: "profiler.ts", name: "ghost", reason: "测试陈旧豁免" }]);
    if (!rtProbs3.some((p) => p.includes("已不存在"))) { failed += 1; console.log("❌ runtime 守卫没有拦截陈旧豁免"); }
    const rtProbs4 = guardRuntime([], []);
    if (rtProbs4.length !== 0) { failed += 1; console.log("❌ runtime 守卫对零状态目录误报"); }
    const rtProbs5 = guardRuntime([rtLeak], [{ file: "profiler.ts", name: "leak", reason: "仅测试合法豁免" }]);
    if (rtProbs5.length !== 0) { failed += 1; console.log("❌ runtime 守卫对合法带理由豁免误报"); }
    console.log(failed === 0 ? `self-test：${want.length + 7} 项全部通过。` : `self-test：${failed} 项失败。`);
    return failed === 0 ? 0 : 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv.includes("--self-test")) process.exit(selfTest());

const findings = scanState(srcDir);
const rtFindings = scanState(runtimeDir);
if (process.argv.includes("--list")) {
  for (const f of findings) console.log(`src/${f.key}\t${f.form}\t${f.detail}`);
  for (const f of rtFindings) console.log(`runtime/${f.key}\t${f.form}\t${f.detail}`);
}
const st = selfTest();
const problems = [...guard(findings), ...guardRuntime(rtFindings)];
for (const p of problems) console.log(`❌ ${p}`);
const resetN = STATE_REGISTRY.filter((e) => e.kind === "reset").reduce((n, e) => n + e.vars.length, 0);
const exemptN = STATE_REGISTRY.filter((e) => e.kind === "exempt").reduce((n, e) => n + e.vars.length, 0);
console.log(
  `状态登记守卫：src 扫描 ${findings.length} 项（登记 ${resetN + exemptN} 项：复位 ${resetN}、豁免 ${exemptN}），` +
    `runtime 扫描 ${rtFindings.length} 项（豁免 ${RUNTIME_STATE_EXEMPTIONS.length} 项），` +
    `${problems.length === 0 ? "一致" : `${problems.length} 处不一致`}；扫描规则自检${st === 0 ? "通过" : "失败"}。`,
);
process.exit(problems.length === 0 && st === 0 ? 0 : 1);
