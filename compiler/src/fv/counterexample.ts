// ============================================================================
// fv/counterexample —— 轻量零依赖 S-expr 解析与 Jenny 反例还原器（FVM-2/3a；§5.3）
//
// 支持：
//   - 解析 Z3 `(get-model)` 返回的 `(model (define-fun ...))` 与 `((define-fun ...))` 两种格式；
//   - 还原 Int 正负数（含 `(- 100)`）、Bool、BitVec（`#x...` / `#b...` / `(_ bvN W)`）精确补码值、
//     char Unicode 标量值、可空 T?、元组、struct 与 enum 变体；
//   - 经 PassiveVcProgram 的入参表与目标处可见变量快照，输出人类与 Coding Agent 可读的反例。
//
// 仅依赖 fv/{types,vir,vcgen}.ts，零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import type { CounterexampleModel } from "./types.ts";
import { VIEW_SLICE_ADT_ID, type VirAdtDef, type VirType } from "./vir.ts";
import type { PassiveVcProgram, VcGoalQuery } from "./vcgen.ts";

export type SExpr =
  | { readonly kind: "atom"; readonly text: string }
  | { readonly kind: "list"; readonly items: readonly SExpr[] };

/** 纯手写零依赖 SMT-LIB2 S-expression 解析器 */
export function parseSExprs(input: string): readonly SExpr[] {
  const tokens: string[] = [];
  let i = 0;
  const n = input.length;

  while (i < n) {
    const ch = input[i]!;
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i += 1;
      continue;
    }
    if (ch === ";") {
      while (i < n && input[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push(ch);
      i += 1;
      continue;
    }
    if (ch === "\"") {
      let s = "\"";
      i += 1;
      while (i < n) {
        const c = input[i]!;
        s += c;
        i += 1;
        if (c === "\"" && input[i] === "\"") {
          s += "\"";
          i += 1;
        } else if (c === "\"") {
          break;
        }
      }
      tokens.push(s);
      continue;
    }
    if (ch === "|") {
      let s = "|";
      i += 1;
      while (i < n) {
        const c = input[i]!;
        s += c;
        i += 1;
        if (c === "|") break;
      }
      tokens.push(s);
      continue;
    }
    const start = i;
    while (i < n) {
      const c = input[i]!;
      if (c === " " || c === "\t" || c === "\r" || c === "\n" || c === "(" || c === ")" || c === ";") break;
      i += 1;
    }
    tokens.push(input.slice(start, i));
  }

  let pos = 0;
  const parseOne = (): SExpr | null => {
    if (pos >= tokens.length) return null;
    const tok = tokens[pos]!;
    if (tok === ")") return null;
    if (tok === "(") {
      pos += 1;
      const items: SExpr[] = [];
      while (pos < tokens.length && tokens[pos] !== ")") {
        const item = parseOne();
        if (item === null) break;
        items.push(item);
      }
      if (pos < tokens.length && tokens[pos] === ")") pos += 1;
      return { kind: "list", items };
    }
    pos += 1;
    return { kind: "atom", text: tok };
  };

  const out: SExpr[] = [];
  while (pos < tokens.length) {
    const item = parseOne();
    if (item === null) break;
    out.push(item);
  }
  return out;
}

function unquoteSymbol(sym: string): string {
  if (sym.length >= 2 && sym.startsWith("|") && sym.endsWith("|")) {
    return sym.slice(1, -1);
  }
  return sym;
}

function decodeBvAtom(expr: SExpr): { readonly unsigned: bigint; readonly bits: number } | null {
  if (expr.kind === "atom") {
    if (expr.text.startsWith("#x")) {
      const hex = expr.text.slice(2);
      return { unsigned: BigInt(`0x${hex}`), bits: hex.length * 4 };
    }
    if (expr.text.startsWith("#b")) {
      const bin = expr.text.slice(2);
      return { unsigned: BigInt(`0b${bin}`), bits: bin.length };
    }
    return null;
  }
  if (
    expr.kind === "list" &&
    expr.items.length === 3 &&
    expr.items[0]!.kind === "atom" &&
    expr.items[0]!.text === "_" &&
    expr.items[1]!.kind === "atom" &&
    expr.items[1]!.text.startsWith("bv") &&
    expr.items[2]!.kind === "atom"
  ) {
    const val = BigInt(expr.items[1]!.text.slice(2));
    const bits = Number(expr.items[2]!.text);
    return { unsigned: val, bits };
  }
  return null;
}

function formatCharCodePoint(cp: number): string {
  if (cp >= 0x20 && cp <= 0x7e && cp !== 0x27 && cp !== 0x5c) {
    return `'${String.fromCodePoint(cp)}'`;
  }
  return `'\\u{${cp.toString(16).toUpperCase()}}'`;
}

function decodeSmtValue(
  expr: SExpr,
  ty: VirType | undefined,
  adtByCtor: ReadonlyMap<string, { readonly def: VirAdtDef; readonly ctorIdx: number }>,
): string {
  // char 渲染
  if (ty !== undefined && ty.kind === "char") {
    const bv = decodeBvAtom(expr);
    if (bv !== null) return formatCharCodePoint(Number(bv.unsigned));
    if (expr.kind === "atom" && /^\d+$/.test(expr.text)) {
      return formatCharCodePoint(Number(expr.text));
    }
  }

  // ADT 零元构造器（如 none_Opt_... 或枚举单元变体）
  if (expr.kind === "atom") {
    const sym = unquoteSymbol(expr.text);
    const ctorHit = adtByCtor.get(sym);
    if (ctorHit !== undefined) {
      const { def, ctorIdx } = ctorHit;
      const ctor = def.ctors[ctorIdx]!;
      if (def.kind === "option" && ctor.variantName === "null") return "null";
      if (def.kind === "struct") return `${def.displayName} {}`;
      if (def.kind === "enum") return `${def.displayName}.${ctor.variantName}`;
    }
    if (expr.text === "true" || expr.text === "false") return expr.text;
    const bv = decodeBvAtom(expr);
    if (bv !== null) {
      if (ty !== undefined && ((ty.kind === "int" && ty.signed) || ty.kind === "math_int")) {
        const w = ty.kind === "math_int" ? ty.bvBits : ty.bits;
        const signBit = 1n << BigInt(w - 1);
        const mod = 1n << BigInt(w);
        const signedVal = bv.unsigned >= signBit ? bv.unsigned - mod : bv.unsigned;
        return signedVal.toString(10);
      }
      return bv.unsigned.toString(10);
    }
    if (/^\d+$/.test(expr.text)) return expr.text;
    return expr.text;
  }

  // `(- 100)` 负整数
  if (
    expr.items.length === 2 &&
    expr.items[0]!.kind === "atom" &&
    expr.items[0]!.text === "-" &&
    expr.items[1]!.kind === "atom" &&
    /^\d+$/.test(expr.items[1]!.text)
  ) {
    return `-${expr.items[1]!.text}`;
  }

  // `(_ bvN W)`
  const bv = decodeBvAtom(expr);
  if (bv !== null) {
    if (ty !== undefined && ((ty.kind === "int" && ty.signed) || ty.kind === "math_int")) {
      const w = ty.kind === "math_int" ? ty.bvBits : ty.bits;
      const signBit = 1n << BigInt(w - 1);
      const mod = 1n << BigInt(w);
      const signedVal = bv.unsigned >= signBit ? bv.unsigned - mod : bv.unsigned;
      return signedVal.toString(10);
    }
    return bv.unsigned.toString(10);
  }

  // ADT 带参构造器 `(ctor arg0 arg1 ...)`
  if (expr.items.length >= 1 && expr.items[0]!.kind === "atom") {
    const sym = unquoteSymbol(expr.items[0]!.text);
    const ctorHit = adtByCtor.get(sym);
    if (ctorHit !== undefined) {
      const { def, ctorIdx } = ctorHit;
      const ctor = def.ctors[ctorIdx]!;
      const renderedArgs = ctor.fields.map((f, idx) => {
        const argNode = expr.items[idx + 1];
        return argNode !== undefined ? decodeSmtValue(argNode, f.ty, adtByCtor) : "?";
      });
      if (def.kind === "option" && ctor.variantName === "some") {
        return `some(${renderedArgs[0] ?? "?"})`;
      }
      if (def.kind === "tuple") {
        return `(${renderedArgs.join(", ")})`;
      }
      if (def.id === VIEW_SLICE_ADT_ID) {
        return `slice(off=${renderedArgs[0] ?? "?"}, len=${renderedArgs[1] ?? "?"})`;
      }
      if (def.kind === "struct") {
        const pairs = ctor.fields.map((f, idx) => `${f.fieldName}: ${renderedArgs[idx]}`);
        return `${def.displayName} { ${pairs.join(", ")} }`;
      }
      if (def.kind === "enum") {
        return `${def.displayName}.${ctor.variantName}(${renderedArgs.join(", ")})`;
      }
    }
  }

  return formatSExpr(expr);
}

function formatSExpr(e: SExpr): string {
  if (e.kind === "atom") return e.text;
  return `(${e.items.map(formatSExpr).join(" ")})`;
}

/** 从 Z3 `(get-model)` 原文提取顶层零元 `(define-fun name () Sort value)` 映射 */
export function parseZ3ModelMap(rawModel: string): ReadonlyMap<string, SExpr> {
  const out = new Map<string, SExpr>();
  const roots = parseSExprs(rawModel);
  for (const root of roots) {
    if (root.kind !== "list") continue;
    const entries =
      root.items.length > 0 && root.items[0]!.kind === "atom" && root.items[0]!.text === "model"
        ? root.items.slice(1)
        : root.items;
    for (const item of entries) {
      if (item.kind !== "list" || item.items.length < 5) continue;
      if (item.items[0]!.kind !== "atom" || item.items[0]!.text !== "define-fun") continue;
      const nameNode = item.items[1]!;
      const paramsNode = item.items[2]!;
      if (nameNode.kind !== "atom") continue;
      if (paramsNode.kind !== "list" || paramsNode.items.length !== 0) continue;
      const valNode = item.items[4]!;
      out.set(unquoteSymbol(nameNode.text), valNode);
    }
  }
  return out;
}

/** 将 Z3 模型还原为可读 Jenny 反例（入参 + 目标失败点状态 + 原始绑定） */
export function decodeCounterexample(
  rawModel: string,
  vc: PassiveVcProgram,
  goal: VcGoalQuery,
): CounterexampleModel {
  const modelMap = parseZ3ModelMap(rawModel);
  const adtByCtor = new Map<string, { readonly def: VirAdtDef; readonly ctorIdx: number }>();
  for (const def of vc.fn.adtDefs) {
    for (let i = 0; i < def.ctors.length; i += 1) {
      adtByCtor.set(def.ctors[i]!.ctorName, { def, ctorIdx: i });
    }
  }

  const rawBindings: Record<string, string> = {};
  for (const [k, v] of modelMap.entries()) {
    const decl = vc.varMap.get(k);
    rawBindings[k] = decodeSmtValue(v, decl?.ty, adtByCtor);
  }

  const inputs: Record<string, string> = {};
  for (const [paramName, ssaName] of vc.inputVars.entries()) {
    const valNode = modelMap.get(ssaName);
    const decl = vc.varMap.get(ssaName);
    if (valNode !== undefined) {
      inputs[paramName] = decodeSmtValue(valNode, decl?.ty, adtByCtor);
    }
  }

  const stateAtGoal: Record<string, string> = {};
  for (const [srcName, ssaName] of goal.visibleVars.entries()) {
    const valNode = modelMap.get(ssaName);
    const decl = vc.varMap.get(ssaName);
    if (valNode !== undefined) {
      stateAtGoal[srcName] = decodeSmtValue(valNode, decl?.ty, adtByCtor);
    }
  }

  return { inputs, stateAtGoal, rawBindings };
}
