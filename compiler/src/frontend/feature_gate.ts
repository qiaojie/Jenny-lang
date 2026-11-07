// ============================================================================
// feature_gate —— deferred 特性门禁 Pass（C1.4）
// 单点、数据驱动：规则全部声明在各特性模块的 `gate` 数组（syntax/*/index.ts），
// 本文件不含任何节点 kind / 产生式名 / 特性名 —— 新增 deferred 特性时
// 0 行门禁代码改动。命中报 E0109_DEFERRED_FEATURE_NOT_IN_MVP，
// 附凶案现场 span + 一句话原因 + fix_recipe。
// tier 交叉校验：规则的 production 必须在语法表 FEATURE_TIERS 中登记
// （子形态 deferred 的规则指向的宿主产生式可为 mvp，由规则自身表达语义）。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import { FEATURE_TIERS } from "../grammar/jenny_grammar.spec.ts";
import { features } from "../syntax/index.gen.ts";
import type { GateRule } from "../syntax/feature.ts";
import type { SourceSpan } from "./span.ts";
import type { ModuleFile } from "./surface_ast.ts";

export const E0109 = "E0109_DEFERRED_FEATURE_NOT_IN_MVP";
export type E0109Code = typeof E0109;

export interface GateDiagnostic {
  readonly code: E0109Code;
  readonly message: string; // 一句话原因（含产生式与归属特性）
  readonly fixRecipe: string; // MVP 替代写法 / deferred 状态
  readonly span: SourceSpan;
  readonly production: string; // 附录 A 产生式名
  readonly feature: string; // 规则归属特性模块
}

interface IndexedRule extends GateRule {
  readonly feature: string;
}

/** 规则索引：nodeKind → 规则列表（每次调用重建；规则总数极小，无需缓存） */
function indexRules(): ReadonlyMap<string, readonly IndexedRule[]> {
  const byKind = new Map<string, IndexedRule[]>();
  for (const f of features) {
    for (const r of f.gate ?? []) {
      const rule: IndexedRule = { ...r, feature: f.name };
      const list = byKind.get(r.nodeKind) ?? [];
      list.push(rule);
      byKind.set(r.nodeKind, list);
    }
  }
  return byKind;
}

/** 对整棵 Surface AST 跑门禁（通用 walker：任何带 kind+span 的对象视为节点） */
export function featureGate(root: ModuleFile): GateDiagnostic[] {
  const byKind = indexRules();
  const diagnostics: GateDiagnostic[] = [];
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
      return;
    }
    const rec = v as Record<string, unknown>;
    const kind = rec.kind;
    if (typeof kind === "string" && rec.span !== undefined) {
      for (const rule of byKind.get(kind) ?? []) {
        if (rule.matches !== undefined && !rule.matches(rec)) continue;
        diagnostics.push({
          code: E0109,
          message: `${rule.reason}（产生式 ${rule.production}，特性 ${rule.feature}）`,
          fixRecipe: rule.fixRecipe,
          span: rec.span as SourceSpan,
          production: rule.production,
          feature: rule.feature,
        });
      }
    }
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(val);
    }
  };
  walk(root);
  return diagnostics;
}

/**
 * 门禁规则自洽校验（c1_gate 测试用，非编译热路径）：
 * ① 每条规则的 production 必须在语法表 FEATURE_TIERS 中登记；
 * ② 语法表中每个 vnext 产生式至少有一条门禁规则覆盖（否则 deferred 可漏网）。
 */
export function validateGateRules(): string[] {
  const problems: string[] = [];
  const rules = features.flatMap((f) => (f.gate ?? []).map((r) => ({ ...r, feature: f.name })));
  for (const r of rules) {
    if (!(r.production in FEATURE_TIERS)) {
      problems.push(`特性 ${r.feature} 的门禁规则引用了不存在的产生式 ${r.production}`);
    }
  }
  const vnextProductions = Object.entries(FEATURE_TIERS)
    .filter(([, tier]) => tier === "vnext")
    .map(([name]) => name);
  for (const name of vnextProductions) {
    if (!rules.some((r) => r.production === name)) {
      problems.push(`vnext 产生式 ${name} 无门禁规则覆盖（deferred 构造可漏网）`);
    }
  }
  return problems;
}
