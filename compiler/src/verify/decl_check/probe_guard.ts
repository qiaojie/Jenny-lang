// decl_check/probe_guard.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { type Expr, type TypeExpr, NON_CHILD_KEYS } from "../../core/ast.ts";
import { probeBegin, probeEnd, skipEvents } from "../skip_audit.ts";
import { type DeclCheckCtx } from "./context.ts";
import { probeType } from "./synth.ts";

/**
 * S5b1-1 自检开关（仅测试打开）：checkDeclRules 结束时对文件内每个 Expr 跑
 * probeType 并断言效应表/节点字段零变化——探阶段纯性的门禁（S5 设计表 3b）。
 */
export const probeInvariantCheck: { on: boolean } = { on: false };

export const probeExprs = (dc: DeclCheckCtx): Expr[] => {
  if (dc.cache.probeAll !== null) return dc.cache.probeAll;
  const all: Expr[] = [];
  const seen = new Set<object>();
  const collect = (x: unknown): void => {
    if (x === null || typeof x !== "object" || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) { for (const y of x) collect(y); return; }
    const o = x as Record<string, unknown>;
    if (typeof o.kind === "string" && o.kind.endsWith("Expr")) all.push(o as unknown as Expr);
    for (const [k, v] of Object.entries(o)) if (!NON_CHILD_KEYS.has(k)) collect(v);
  };
  collect(dc.in.file);
  dc.cache.probeAll = all;
  return all;
};

/** 在探阶段执行 `run`，断言没有任何效应（写入计数 + 全文件节点字段身份快照）。 */
export const probeGuard = (dc: DeclCheckCtx, e: Expr, run: () => void): void => {
  const all = probeExprs(dc);
  let writes = 0;
  const restores: (() => void)[] = [];
  const count = (obj: object, methods: readonly string[]): void => {
    const o = obj as Record<string, unknown>;
    for (const m of methods) {
      const orig = o[m] as (...a: unknown[]) => unknown;
      o[m] = (...a: unknown[]): unknown => { writes += 1; return orig.apply(obj, a); };
      restores.push(() => { delete o[m]; });
    }
    };
    const ARR = ["push", "pop", "shift", "unshift", "splice", "fill", "sort", "reverse"] as const;
  count(dc.ledger.out, ARR);
  count(dc.ledger.typeIdEntries, ARR);
  count(dc.ledger.gatedPending, ARR);
  for (const m of [dc.ledger.callInst, dc.ledger.ctorInst, dc.ledger.assocAmbig]) count(m, ["set", "delete"]);
  for (const m of [dc.ledger.assocOverlap, dc.ledger.reportedConstCycles]) count(m, ["add", "delete", "clear"]);
  const fields = all.map((x) => [x.ty, x.coerce, x.inst] as const);
  const sk0 = skipEvents().length, iu0 = dc.ledger.instUndet, ns0 = dc.state.newStackOperand;
  probeBegin();
  try {
    run();
  } finally {
    probeEnd();
    for (const r of restores) r();
  }
  const bad = all.findIndex((x, i) => x.ty !== fields[i]![0] || x.coerce !== fields[i]![1] || x.inst !== fields[i]![2]);
  if (writes !== 0 || skipEvents().length !== sk0 || dc.ledger.instUndet !== iu0 || dc.state.newStackOperand !== ns0 || bad >= 0) {
    const at = bad >= 0 ? `；字段被改：${all[bad]!.kind}（${all[bad]!.span.file}:${all[bad]!.span.startLine}）` : "";
      throw new Error(`内部错误：探阶段在 ${e.kind}（${e.span.file}:${e.span.startLine}）产生效应（写入 ${writes} 次、skip ${skipEvents().length - sk0} 次${dc.ledger.instUndet !== iu0 ? "、instUndet 被改" : ""}${at}）`);
  }
};

/** 文件内每个 Expr 以空 env 过一次 `probeType`（`check` 入口另以真实 env 过整趟检查，见 `check`）。 */
export const probeSelfCheck = (dc: DeclCheckCtx): void => {
  const empty = new Map<string, TypeExpr>();
  for (const e of probeExprs(dc)) probeGuard(dc, e, () => { probeType(dc, e, empty); });
};
