// ============================================================================
// backend/js/run —— M2b-1 参考执行的装载与运行（R2）
//
// 解析 → 生成 JS（gen.ts）→ 在 node:vm 沙箱中装载 → 调用函数或蓝图测试。
// 运行结果按计划 §3.1 归类：违例（V1）、泄漏（V2）、故障（F）、测试失败、不可执行、超时（T）。
// ============================================================================

import { runInNewContext } from "node:vm";
import { extractSegments } from "../../frontend/fence_extractor.ts";
import { lex } from "../../frontend/lexer.ts";
import { parseTokens } from "../../frontend/rd_parser.ts";
import {
  Fault,
  isInt,
  Runtime,
  StepLimit,
  TestFail,
  TypeConfusion,
  type Value,
  Violation,
} from "../../../runtime/jrt.ts";
import { type GenInput, generateJs } from "./gen.ts";

/** 不支持的构造（生成器桩），归“不可执行” */
export class Unrunnable extends Error {}

/** 生成代码使用的辅助命名空间 */
const J = {
  Fault,
  TestFail,
  Unrunnable,
  typeName(v: Value): string {
    return v !== null && typeof v === "object" && "k" in v && v.k === "rec" ? v.t : "?";
  },
  errType(v: Value): string | null {
    return v !== null && typeof v === "object" && "k" in v && v.k === "enum" ? v.t : null;
  },
  mapArr(rt: Runtime, v: Value, f: (x: Value) => Value): Value {
    if (v !== null && typeof v === "object" && "k" in v && v.k === "rec" && v.t === "[]") {
      return rt.arr(Object.keys(v.f).map((k) => f(v.f[k])));
    }
    return v;
  },
  fillArr(rt: Runtime, n: Value, v: Value, site: string): Value {
    const len = rt.val(n, site);
    if (!isInt(len) || len.v < 0n) throw new Fault("INDEX_OUT_OF_BOUNDS", "数组长度为负", site);
    return rt.arr(Array.from({ length: Number(len.v) }, () => rt.copy(v)));
  },
  /** for 遍历：Vec 取切片视图（元素位置随视图失效）；定长数组与视图原样 */
  iterView(rt: Runtime, place: Value, site: string): Value {
    const base = rt.deref(rt.val(place, site), site);
    if (base !== null && typeof base === "object" && "k" in base && base.k === "vec") return rt.asSlice(place, site);
    return place;
  },
};

export interface Parsed {
  readonly inputs: GenInput[];
  readonly parseErrors: string[];
}

/** 解析源文本：.jn 整文件；.jni / .md 取 jenny_decl、jenny、jenny_test 围栏 */
export function parseSource(text: string, file: string): Parsed {
  const { segments, diagnostics } = extractSegments(text, file);
  const parseErrors = diagnostics.map((d) => `${file}:${d.line} ${d.message}`);
  const inputs: GenInput[] = [];
  for (const seg of segments) {
    // 补空行使行号对齐原文件（.jni 的围栏不从第 1 行开始），运行时点位才能直接定位
    const code = "\n".repeat(Math.max(0, seg.lineOffset - 1)) + seg.code;
    const lx = lex(code, file);
    const pr = parseTokens(lx.tokens, file);
    for (const d of [...lx.diagnostics, ...pr.diagnostics]) {
      parseErrors.push(`${file}:${d.span.startLine} ${d.message}`);
    }
    inputs.push({ file, ast: pr.file });
  }
  return { inputs, parseErrors };
}

export interface TestOutcome {
  readonly name: string;
  readonly kind: "pass" | "fail" | "violation" | "leak" | "fault" | "unrunnable" | "timeout" | "illtyped";
  readonly detail: string;
}

export interface Loaded {
  readonly rt: Runtime;
  readonly fns: Record<string, (...args: Value[]) => Value>;
  readonly tests: readonly { name: string; fn: () => Value; site: string }[];
  readonly code: string;
  readonly unsupported: readonly string[];
}

export function load(inputs: readonly GenInput[], budget = 1_000_000): Loaded {
  const { code, unsupported } = generateJs(inputs);
  const install = runInNewContext(`(function () {\n${code}\n})()`, {}) as (
    rt: Runtime,
    j: typeof J,
  ) => { fns: Record<string, (...args: Value[]) => Value>; tests: { name: string; fn: () => Value; site: string }[] };
  const rt = new Runtime(budget);
  rt.enter(); // 全局作用域（调用实参的临时与驱动绑定）
  const m = install(rt, J);
  // 生成代码在 vm 沙箱的 realm 中创建对象；测试表转成宿主 realm 的数组
  return { rt, fns: m.fns, tests: Array.from(m.tests, (t) => ({ ...t })), code, unsupported };
}

/** 执行一个零参函数并归类（蓝图测试与驱动共用） */
export function runOne(ld: Loaded, name: string, fn: () => Value): TestOutcome {
  const rt = ld.rt;
  const mark = rt.mark();
  try {
    const r = fn();
    if (r !== null && typeof r === "object" && "k" in r && r.k === "res" && !r.ok) {
      return { name, kind: "fail", detail: "? 传出错误值" };
    }
    rt.discard(r, "<驱动>");
  } catch (e) {
    if (e instanceof Violation) return { name, kind: "violation", detail: e.message };
    if (e instanceof Fault) return { name, kind: "fault", detail: e.message };
    if (e instanceof TestFail) return { name, kind: "fail", detail: e.message };
    if (e instanceof StepLimit) return { name, kind: "timeout", detail: e.message };
    if (e instanceof TypeConfusion) return { name, kind: "illtyped", detail: e.message };
    if (e instanceof Error && e.constructor.name === "Unrunnable") return { name, kind: "unrunnable", detail: e.message };
    throw e;
  }
  const leaks = rt.leaks(mark);
  if (leaks.length > 0) return { name, kind: "leak", detail: leaks.map((l) => l.message).join("; ") };
  return { name, kind: "pass", detail: "" };
}
