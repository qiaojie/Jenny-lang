// ============================================================================
// flow_summary —— C3.5 K-1 两层摘要产物化（core/03 §3.6–§3.7；m2_view_borrow §2.3）
//
// FlowImpl 按签名表键序列化为 JSON 构建产物；缓存依赖键取被调契约边界
// （签名序列）的规范化文本——被调签名变化即换键，下游随新摘要重推。
// 相邻构建差分：同一函数的 FlowImpl 边集扩大即报 W0202（“可能影响下游”），
// 收窄 / 不变不报；实现摘要不超出签名契约由 implWithinContract 校验。
// ============================================================================

import type { FnSig } from "../core/types.ts";
import type { GcPolicy } from "../module/package.ts";
import type { BcModule } from "../verify/borrow_cfg/ir.ts";
import { flowContractEdges, isExclusiveViewCore } from "./borrow_cfg/types.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import type { FlowImpl } from "./ownership_checker.ts";

/** 构建档位（next/03 §13.2 第 2 条：(gc_policy, build_profile) 纳入 .jnsum 缓存键） */
export type BuildProfile = "debug" | "release";

export interface FlowSummaryBuildKey {
  readonly gcPolicy: GcPolicy;
  readonly buildProfile: BuildProfile;
}

export const DEFAULT_FLOW_SUMMARY_BUILD_KEY: FlowSummaryBuildKey = {
  gcPolicy: "cyclic",
  buildProfile: "debug",
};

/** 产物文件中的单函数摘要（数组形式，键序稳定；version 2 含 Loan 重借边） */
export interface FlowImplData {
  readonly ret: readonly string[];
  readonly dests: Readonly<Record<string, readonly string[]>>;
  readonly reborrowRet: readonly string[];
  readonly reborrowDests: Readonly<Record<string, readonly string[]>>;
}

export interface FlowSummaryEntry {
  /** 缓存依赖键：`(gc_policy, build_profile)` + 该函数签名（模式 / 类型 / 返回，区分 `mut []T` 与 `[]T`）的规范化文本 */
  readonly key: string;
  readonly impl: FlowImplData;
}

export interface FlowSummaryFile {
  readonly version: 2;
  readonly gcPolicy: GcPolicy;
  readonly buildProfile: BuildProfile;
  readonly fns: Readonly<Record<string, FlowSummaryEntry>>;
}

/** 契约边集：FlowContract 允许的 ret / mut 去向令牌（形参名编码，core/03 §3.6；委托唯一定义处 flowContractEdges） */
export function contractEdges(model: BcModule, sig: FnSig): Set<string> {
  const out = new Set<string>(["static", "env"]);
  for (const e of flowContractEdges(model, sig, { hasEnv: true })) {
    if (e.kind === "in") out.add(`in:${sig.params[e.paramIndex]!.name}`);
    else if (e.kind === "place") out.add(`place:${sig.params[e.paramIndex]!.name}`);
  }
  return out;
}

/** 实现摘要 ⊆ 签名契约：越界令牌按人读文本列出（实现侧自检，发布校验用） */
export function implWithinContract(
  model: BcModule,
  impl: FlowImpl,
  sig: FnSig,
): string[] {
  const edges = contractEdges(model, sig);
  const bad: string[] = [];
  for (const t of impl.ret) {
    if (!edges.has(t)) bad.push(`ret ∋ 契约外令牌 ${t}`);
  }
  const isValidDestParam = (p: FnSig["params"][number] | undefined): boolean =>
    p !== undefined && (p.mode === "mut" || isExclusiveViewCore(p.ty));
  for (const [d, toks] of impl.dests) {
    const p = sig.params.find((x) => x.name === d);
    if (!isValidDestParam(p)) {
      bad.push(`dests.${d} 不是签名上的 mut / 独占视图形参`);
      continue;
    }
    for (const t of toks) {
      if (!edges.has(t)) bad.push(`dests.${d} ∋ 契约外令牌 ${t}`);
    }
  }
  const paramNames = new Set(sig.params.map((x) => x.name));
  for (const r of impl.reborrowRet ?? []) {
    if (!paramNames.has(r)) bad.push(`reborrowRet ∋ 未知形参 ${r}`);
  }
  for (const [d, srcs] of impl.reborrowDests ?? []) {
    const p = sig.params.find((x) => x.name === d);
    if (!isValidDestParam(p)) {
      bad.push(`reborrowDests.${d} 不是签名上的 mut / 独占视图形参`);
      continue;
    }
    for (const s of srcs) {
      if (!paramNames.has(s)) bad.push(`reborrowDests.${d} ∋ 未知形参 ${s}`);
    }
  }
  return bad;
}

/** 签名规范化文本作缓存依赖键：`(gc_policy, build_profile)` + 模式 + 类型形状 + 返回类型，形参名不计（next/03 §13.2 第 2 条） */
export function sigKey(sig: FnSig, buildKey: FlowSummaryBuildKey = DEFAULT_FLOW_SUMMARY_BUILD_KEY): string {
  const tyText = (t: FnSig["params"][number]["ty"]): string => (t === null ? "?" : JSON.stringify(t));
  const parts = sig.params.map((p) => `${p.mode ?? "ro"}:${tyText(p.ty)}`);
  return `[${buildKey.gcPolicy}/${buildKey.buildProfile}](${parts.join(",")})->${tyText(sig.ret)}`;
}

/** 校验两份摘要的 `(gcPolicy, buildProfile)` 缓存键是否一致 */
export function summaryBuildKeyMatches(prev: FlowSummaryFile, next: FlowSummaryFile): boolean {
  return prev.gcPolicy === next.gcPolicy && prev.buildProfile === next.buildProfile;
}

/** 由检查器产物建摘要表：实现摘要经 implWithinContract 自检，越界项列 violation 键 */
export function buildSummaries(
  model: BcModule,
  impls: ReadonlyMap<string, FlowImpl>,
  buildKey: FlowSummaryBuildKey = DEFAULT_FLOW_SUMMARY_BUILD_KEY,
): { file: FlowSummaryFile; violations: string[] } {
  const fns: Record<string, FlowSummaryEntry> = {};
  const violations: string[] = [];
  for (const [name, impl] of [...impls.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const sig = model.sigs.get(name);
    if (sig === undefined) continue;
    for (const v of implWithinContract(model, impl, sig)) violations.push(`${name}: ${v}`);
    fns[name] = {
      key: sigKey(sig, buildKey),
      impl: {
        ret: [...impl.ret].sort(),
        dests: Object.fromEntries(
          [...impl.dests.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, s]) => [k, [...s].sort()]),
        ),
        reborrowRet: [...(impl.reborrowRet ?? [])].sort(),
        reborrowDests: Object.fromEntries(
          [...(impl.reborrowDests ?? new Map<string, Set<string>>()).entries()]
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, s]) => [k, [...s].sort()]),
        ),
      },
    };
  }
  return { file: { version: 2, gcPolicy: buildKey.gcPolicy, buildProfile: buildKey.buildProfile, fns }, violations };
}

export function serializeSummaries(file: FlowSummaryFile): string {
  return JSON.stringify(file, null, 2) + "\n";
}

/**
 * 解析 `.jnsum` 产物（version 2）：失败关闭——旧版（version != 2）或缺失 `reborrowRet`/`reborrowDests` 一律拒绝并要求重建，
 * 防止跨模块消费旧缓存时静默丢失 Loan 重借信息（P-38）。
 */
export function parseSummaries(json: string): FlowSummaryFile {
  const obj = JSON.parse(json) as Partial<FlowSummaryFile> & { version?: unknown };
  if (obj.version !== 2) {
    throw new Error(`FlowSummary 版本不兼容（期望 version=2，收到 ${String(obj.version)}），请重新构建 .jnsum 摘要`);
  }
  const gcPolicy: GcPolicy = obj.gcPolicy === "rc_only" || obj.gcPolicy === "forbid" ? obj.gcPolicy : "cyclic";
  const buildProfile: BuildProfile = obj.buildProfile === "release" ? "release" : "debug";
  const fns = obj.fns ?? {};
  for (const [name, entry] of Object.entries(fns)) {
    if (
      entry?.impl === undefined ||
      !Array.isArray(entry.impl.reborrowRet) ||
      entry.impl.reborrowDests === null ||
      typeof entry.impl.reborrowDests !== "object" ||
      Array.isArray(entry.impl.reborrowDests)
    ) {
      throw new Error(`FlowSummary(${name}) 缺少 reborrowRet/reborrowDests 字段（version 2 必填），请重新构建 .jnsum 摘要`);
    }
  }
  return { version: 2, gcPolicy, buildProfile, fns };
}

/**
 * 相邻构建差分（K1 §7 第 8 条；next/03 §13.2 第 2 条；P-38）：同一函数的 FlowImpl 边集（含 reborrowRet / reborrowDests）扩大即 W0202。
 * `(gc_policy, build_profile)` 不同或缓存依赖键不同步时按“换键重推”处理，不做跨策略差分以免误报 W0202。
 */
export function diffSummaries(prev: FlowSummaryFile, next: FlowSummaryFile): SemaDiagnostic[] {
  if (!summaryBuildKeyMatches(prev, next)) return [];
  const out: SemaDiagnostic[] = [];
  const span = { file: "<flow-summary-diff>", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };
  for (const [name, e2] of Object.entries(next.fns)) {
    const e1 = prev.fns[name];
    if (e1 === undefined) continue;
    const widened: string[] = [];
    const retNew = e2.impl.ret.filter((t) => !e1.impl.ret.includes(t));
    if (retNew.length > 0) widened.push(`ret += {${retNew.join(", ")}}`);
    for (const [d, toks] of Object.entries(e2.impl.dests)) {
      const old = e1.impl.dests[d] ?? [];
      const add = toks.filter((t) => !old.includes(t));
      if (add.length > 0) widened.push(`${d} += {${add.join(", ")}}`);
    }
    const rbRetNew = e2.impl.reborrowRet.filter((t) => !e1.impl.reborrowRet.includes(t));
    if (rbRetNew.length > 0) widened.push(`reborrowRet += {${rbRetNew.join(", ")}}`);
    for (const [d, srcs] of Object.entries(e2.impl.reborrowDests)) {
      const old = e1.impl.reborrowDests[d] ?? [];
      const add = srcs.filter((t) => !old.includes(t));
      if (add.length > 0) widened.push(`reborrowDests.${d} += {${add.join(", ")}}`);
    }
    if (widened.length > 0) {
      out.push({
        code: "W0202_FLOW_IMPL_WIDENED",
        message: `FlowImpl(${name}) 边集比上一构建扩大：${widened.join("；")}，可能影响下游调用点的视图判定`,
        fixRecipe: "FlowImpl 边集比上一构建扩大，可能影响下游调用点的视图判定。复核该函数的来源去向，必要时收紧实现。",
        span,
      });
    }
  }
  return out;
}
