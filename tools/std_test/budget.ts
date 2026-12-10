// ============================================================================
// tools/std_test/budget.ts —— C5 唯一蓝图头部元数据解析器与可声明硬预算守卫
//
// 依据：
//   - docs/rules/std_production_bar.md（R-Std-3）
//   - docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md §3.4（Std-Found-3）
//   - 设计卡 FC-3 / FC-4 / 核对补充 1（缺数据失败关闭）/ 核对补充 5（CLI 放宽审计）
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import type {
  C5BudgetFieldSource,
  C5BudgetKey,
  C5BudgetLimits,
  C5BudgetReport,
  C5BudgetViolation,
  PerTestProfileEntry,
  ScalingGroupReport,
  StdMaturityTier,
  StdStage,
  TestCaseRecord,
} from "./types.ts";

export const EMPTY_BUDGET_LIMITS: C5BudgetLimits = {
  max_allocs: null,
  max_steps: null,
  max_scale_alpha: null,
  max_step_ratio: null,
};

const VALID_TIERS: ReadonlySet<string> = new Set<StdMaturityTier>([
  "Stub",
  "Prototype",
  "Frozen-Blueprint",
  "Production",
]);

export interface ParsedBlueprintHeaderMeta {
  readonly budget: C5BudgetLimits;
  readonly tier: StdMaturityTier | null;
  readonly parseErrors: readonly string[];
}

function splitJniHeaderAndBody(source: string): {
  readonly header: string;
  readonly afterFence: string;
} {
  const lines = source.split(/\r?\n/);
  const fenceIdx = lines.findIndex((line) => /^\s*`{3,}/.test(line));
  if (fenceIdx < 0) return { header: source, afterFence: "" };
  return {
    header: lines.slice(0, fenceIdx).join("\n"),
    afterFence: lines.slice(fenceIdx).join("\n"),
  };
}

/** 提取 `.jni` 文件首个代码围栏（```）之前的 Markdown 头部文本，避免匹配代码块正文 */
export function extractJniHeaderText(source: string): string {
  return splitJniHeaderAndBody(source).header;
}

function parseNonNegInt(raw: string, key: string): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly error: string } {
  if (!/^\d+$/.test(raw)) {
    return { ok: false, error: `蓝图元数据 ${key} 必须为非负整数，实得 "${raw}"` };
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0) {
    return { ok: false, error: `蓝图元数据 ${key} 超出安全非负整数范围，实得 "${raw}"` };
  }
  return { ok: true, value: n };
}

function parseFiniteFloat(
  raw: string,
  key: string,
  minValue: number,
): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly error: string } {
  if (raw === "" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
    return { ok: false, error: `蓝图元数据 ${key} 必须为有限数字（>= ${minValue}），实得 "${raw}"` };
  }
  const v = Number(raw);
  if (!Number.isFinite(v) || v < minValue) {
    return { ok: false, error: `蓝图元数据 ${key} 必须 >= ${minValue}，实得 "${raw}"` };
  }
  return { ok: true, value: v };
}

/**
 * 唯一蓝图头部元数据解析器（设计卡 FC-3）：
 * 仅扫描首个代码围栏前的 `<!-- std_test: key=value, ... -->` 注释；
 * 允许键白名单：`max_allocs` / `max_steps` / `max_scale_alpha` / `max_step_ratio` / `tier`；
 * 未知键、重复键、缺 `=`、空值或非法数值一律失败关闭记录 parseErrors。
 */
export function parseBlueprintHeaderMeta(jniSource: string): ParsedBlueprintHeaderMeta {
  const { header, afterFence } = splitJniHeaderAndBody(jniSource);
  const re = /<!--\s*std_test\s*:([\s\S]*?)-->/g;
  const parseErrors: string[] = [];
  const seenKeys = new Set<string>();

  let maxAllocs: number | null = null;
  let maxSteps: number | null = null;
  let maxScaleAlpha: number | null = null;
  let maxStepRatio: number | null = null;
  let tier: StdMaturityTier | null = null;

  let m: RegExpExecArray | null;
  while ((m = re.exec(header)) !== null) {
    const body = m[1] ?? "";
    const parts = body.split(/[,\r\n]+/);
    let anyToken = false;
    for (const rawPart of parts) {
      const part = rawPart.trim();
      if (part === "") continue;
      anyToken = true;
      const eq = part.indexOf("=");
      if (eq < 0) {
        parseErrors.push(`蓝图元数据项缺少 "="：${part}`);
        continue;
      }
      const key = part.slice(0, eq).trim();
      const val = part.slice(eq + 1).trim();
      if (key === "" || val === "") {
        parseErrors.push(`蓝图元数据键值不能为空：${part}`);
        continue;
      }
      if (seenKeys.has(key)) {
        parseErrors.push(`蓝图元数据重复声明键 "${key}"`);
        continue;
      }
      seenKeys.add(key);

      if (key === "max_allocs") {
        const r = parseNonNegInt(val, key);
        if (r.ok) maxAllocs = r.value;
        else parseErrors.push(r.error);
      } else if (key === "max_steps") {
        const r = parseNonNegInt(val, key);
        if (r.ok) maxSteps = r.value;
        else parseErrors.push(r.error);
      } else if (key === "max_scale_alpha") {
        const r = parseFiniteFloat(val, key, 0);
        if (r.ok) maxScaleAlpha = r.value;
        else parseErrors.push(r.error);
      } else if (key === "max_step_ratio") {
        const r = parseFiniteFloat(val, key, 1);
        if (r.ok) maxStepRatio = r.value;
        else parseErrors.push(r.error);
      } else if (key === "tier") {
        if (!VALID_TIERS.has(val)) {
          parseErrors.push(
            `蓝图元数据 tier 非法值 "${val}"（合法集合：Stub | Prototype | Frozen-Blueprint | Production）`,
          );
        } else {
          tier = val as StdMaturityTier;
        }
      } else {
        parseErrors.push(
          `蓝图元数据存在未知键 "${key}"（允许键：max_allocs, max_steps, max_scale_alpha, max_step_ratio, tier）`,
        );
      }
    }
    if (!anyToken) {
      parseErrors.push("蓝图元数据注释 <!-- std_test: --> 内容为空");
    }
  }

  // 失败关闭防线（设计卡 FC-3 返工补强）：
  // 1. 头部剥离已闭合合法标记后若仍残留 `<!-- std_test`（缺闭合 `-->` 或漏写冒号 `:`），必须报 parse_errors；
  // 2. 首个代码围栏之后出现 `<!-- std_test` 标记必须报 parse_errors，禁止静默丢弃导致失败开放。
  const remainingHeader = header.replace(/<!--\s*std_test\s*:[\s\S]*?-->/g, "");
  const residualHeaderMatch = /<!--\s*std_test\b/.exec(remainingHeader);
  if (residualHeaderMatch !== null) {
    const tailAfterTag = remainingHeader.slice(residualHeaderMatch.index);
    if (tailAfterTag.includes("-->")) {
      parseErrors.push(
        "蓝图头部存在格式错误的 <!-- std_test 预算标记（缺少冒号 \":\"；正确格式：<!-- std_test: key=value -->，且预算标记必须位于首个代码围栏之前）",
      );
    } else {
      parseErrors.push(
        "蓝图头部存在未闭合的 <!-- std_test 预算标记（缺少闭合 \"-->\"；预算标记必须位于首个代码围栏之前）",
      );
    }
  }
  if (/<!--\s*std_test\b/.test(afterFence)) {
    parseErrors.push("蓝图元数据 <!-- std_test ... --> 预算标记必须位于首个代码围栏之前");
  }

  return {
    budget: {
      max_allocs: maxAllocs,
      max_steps: maxSteps,
      max_scale_alpha: maxScaleAlpha,
      max_step_ratio: maxStepRatio,
    },
    tier,
    parseErrors,
  };
}

export function loadBlueprintHeaderMeta(jniPath: string | null): ParsedBlueprintHeaderMeta {
  if (jniPath === null || !existsSync(jniPath)) {
    return { budget: EMPTY_BUDGET_LIMITS, tier: null, parseErrors: [] };
  }
  return parseBlueprintHeaderMeta(readFileSync(jniPath, "utf8"));
}

function hasAnyBudget(b: C5BudgetLimits): boolean {
  return (
    b.max_allocs !== null ||
    b.max_steps !== null ||
    b.max_scale_alpha !== null ||
    b.max_step_ratio !== null
  );
}

export interface EvaluateC5BudgetInput {
  readonly stage: StdStage;
  readonly staticErrors: number;
  readonly blueprintMeta: ParsedBlueprintHeaderMeta;
  readonly cliBudget: C5BudgetLimits;
  readonly blueprintTests: readonly TestCaseRecord[];
  readonly perTestEntries: readonly PerTestProfileEntry[];
  readonly scalingGroups: readonly ScalingGroupReport[];
}

/**
 * 合并蓝图头预算与 CLI 覆盖并执行 C5 硬预算判定（设计卡 FC-3 / FC-4 / 核对补充 1 / 5）：
 * - 未声明任何硬预算且无解析错误时，`enforced = false, passed = true`，严格保持既有纯记录零拦截兼容；
 * - 硬预算生效时，绝不因缺 `profile` 或 `targetInclusive === null` 静默放行（核对补充 1）；
 * - `coding` 阶段只执行蓝图测试级预算（`max_allocs` / `max_steps`），严守 Q3/FC-3 防泄题；
 * - `preflight` / `accepting` 阶段额外执行规模预算（`max_scale_alpha` / `max_step_ratio` 与 `max_allocs === 0` 规模点零分配），
 *   无规模探针或不可拟合时失败关闭（设计卡 FC-4）。
 */
export function evaluateC5Budget(input: EvaluateC5BudgetInput): C5BudgetReport {
  const bp = input.blueprintMeta.budget;
  const cli = input.cliBudget;
  const parseErrors = [...input.blueprintMeta.parseErrors];

  const pick = <K extends C5BudgetKey>(
    key: K,
  ): { readonly value: number | null; readonly source: C5BudgetFieldSource; readonly relaxed: boolean } => {
    const cliVal = cli[key];
    const bpVal = bp[key];
    if (cliVal !== null) {
      return {
        value: cliVal,
        source: "cli",
        relaxed: bpVal !== null && cliVal > bpVal,
      };
    }
    if (bpVal !== null) {
      return { value: bpVal, source: "blueprint", relaxed: false };
    }
    return { value: null, source: "none", relaxed: false };
  };

  const rAllocs = pick("max_allocs");
  const rSteps = pick("max_steps");
  const rAlpha = pick("max_scale_alpha");
  const rRatio = pick("max_step_ratio");

  const effectiveBudget: C5BudgetLimits = {
    max_allocs: rAllocs.value,
    max_steps: rSteps.value,
    max_scale_alpha: rAlpha.value,
    max_step_ratio: rRatio.value,
  };
  const fieldSources = {
    max_allocs: rAllocs.source,
    max_steps: rSteps.source,
    max_scale_alpha: rAlpha.source,
    max_step_ratio: rRatio.source,
  } as const;

  const cliRelaxedKeys: C5BudgetKey[] = [];
  if (rAllocs.relaxed) cliRelaxedKeys.push("max_allocs");
  if (rSteps.relaxed) cliRelaxedKeys.push("max_steps");
  if (rAlpha.relaxed) cliRelaxedKeys.push("max_scale_alpha");
  if (rRatio.relaxed) cliRelaxedKeys.push("max_step_ratio");

  const hasBp = hasAnyBudget(bp);
  const hasCli = hasAnyBudget(cli);
  const declaredSource: C5BudgetReport["declared_source"] =
    hasBp && hasCli ? "blueprint+cli" : hasCli ? "cli" : hasBp ? "blueprint" : "none";

  const violations: C5BudgetViolation[] = [];
  for (const err of parseErrors) {
    violations.push({
      scope: "metadata",
      metric: "metadata",
      target_name: "<blueprint-header>",
      actual: null,
      limit: null,
      message: err,
    });
  }

  const anyEffective = hasAnyBudget(effectiveBudget);
  const enforced = anyEffective || parseErrors.length > 0;

  if (!enforced) {
    return {
      declared_source: declaredSource,
      enforced: false,
      passed: true,
      parse_errors: parseErrors,
      blueprint_budget: bp,
      cli_budget: cli,
      effective_budget: effectiveBudget,
      field_sources: fieldSources,
      cli_relaxed_keys: cliRelaxedKeys,
      violations: [],
    };
  }

  // 静态检查未通过时不额外制造假性能报错，仅保留已有元数据错误
  if (input.staticErrors === 0 && anyEffective) {
    const bpTestsOnly = input.blueprintTests.filter((t) => t.source === "blueprint");
    const needPerTestCheck = effectiveBudget.max_allocs !== null || effectiveBudget.max_steps !== null;

    if (needPerTestCheck) {
      // 核对补充 1：绝不因缺少 profile 或 targetInclusive === null 放行
      if (input.perTestEntries.length !== bpTestsOnly.length) {
        const primaryMetric: C5BudgetKey = effectiveBudget.max_allocs !== null ? "max_allocs" : "max_steps";
        violations.push({
          scope: "blueprint",
          metric: primaryMetric,
          target_name: "<blueprint-suite>",
          actual: input.perTestEntries.length,
          limit: bpTestsOnly.length,
          message: `C5 硬预算无法验证：蓝图用例共 ${bpTestsOnly.length} 条，但仅采集到 ${input.perTestEntries.length} 条 profile 计数（存在缺失 profile 的用例）`,
        });
      }

      for (const entry of input.perTestEntries) {
        if (entry.targetInclusive === null) {
          if (effectiveBudget.max_allocs !== null) {
            violations.push({
              scope: "blueprint",
              metric: "max_allocs",
              target_name: entry.name,
              actual: null,
              limit: effectiveBudget.max_allocs,
              message: `C5 硬预算无法验证：用例 "${entry.name}" 缺少 targetInclusive 计数（targetInclusive=null），拒绝按 0 放行`,
            });
          }
          if (effectiveBudget.max_steps !== null) {
            violations.push({
              scope: "blueprint",
              metric: "max_steps",
              target_name: entry.name,
              actual: null,
              limit: effectiveBudget.max_steps,
              message: `C5 硬预算无法验证：用例 "${entry.name}" 缺少 targetInclusive 计数（targetInclusive=null），拒绝按 0 放行`,
            });
          }
          continue;
        }

        if (effectiveBudget.max_allocs !== null) {
          const actualAllocs = entry.targetInclusive.t1.totalSemanticAllocs;
          if (actualAllocs > effectiveBudget.max_allocs) {
            violations.push({
              scope: "blueprint",
              metric: "max_allocs",
              target_name: entry.name,
              actual: actualAllocs,
              limit: effectiveBudget.max_allocs,
              message: `C5 硬预算超标（max_allocs）：用例 "${entry.name}" 实测分配 ${actualAllocs} 次 > 上限 ${effectiveBudget.max_allocs}`,
            });
          }
        }

        if (effectiveBudget.max_steps !== null) {
          const actualSteps = entry.targetInclusive.t2.abstractSteps;
          if (actualSteps > effectiveBudget.max_steps) {
            violations.push({
              scope: "blueprint",
              metric: "max_steps",
              target_name: entry.name,
              actual: actualSteps,
              limit: effectiveBudget.max_steps,
              message: `C5 硬预算超标（max_steps）：用例 "${entry.name}" 实测抽象步数 ${actualSteps} > 上限 ${effectiveBudget.max_steps}`,
            });
          }
        }
      }
    }

    // 规模探针硬预算仅在 preflight / accepting 阶段执行（coding 阶段遵守 Q3/FC-3 防泄题）
    if (input.stage !== "coding") {
      if (effectiveBudget.max_allocs === 0 && input.scalingGroups.length > 0) {
        for (const g of input.scalingGroups) {
          for (const pt of g.point_results) {
            if (pt.kind !== "pass") continue;
            if (pt.total_semantic_allocs === null) {
              violations.push({
                scope: "scale",
                metric: "max_allocs",
                target_name: `${g.group}@N=${pt.n}`,
                actual: null,
                limit: 0,
                message: `C5 硬预算无法验证（max_allocs=0）：规模点 "${g.group}@N=${pt.n}" 缺少分配计数`,
              });
            } else if (pt.total_semantic_allocs > 0) {
              violations.push({
                scope: "scale",
                metric: "max_allocs",
                target_name: `${g.group}@N=${pt.n}`,
                actual: pt.total_semantic_allocs,
                limit: 0,
                message: `C5 硬预算超标（max_allocs=0）：规模点 "${g.group}@N=${pt.n}" 实测分配 ${pt.total_semantic_allocs} 次 > 上限 0`,
              });
            }
          }
        }
      }

      if (effectiveBudget.max_scale_alpha !== null) {
        if (input.scalingGroups.length === 0) {
          violations.push({
            scope: "scale",
            metric: "max_scale_alpha",
            target_name: "<scale-probe>",
            actual: null,
            limit: effectiveBudget.max_scale_alpha,
            message: `C5 硬预算失败关闭（max_scale_alpha=${effectiveBudget.max_scale_alpha}）：声明了规模幂律上限，但未找到或未执行任何 @N= 规模探针`,
          });
        } else {
          for (const g of input.scalingGroups) {
            if (g.aborted_timeout || g.alpha_step === null) {
              violations.push({
                scope: "scale",
                metric: "max_scale_alpha",
                target_name: g.group,
                actual: g.alpha_step,
                limit: effectiveBudget.max_scale_alpha,
                message: `C5 硬预算无法验证（max_scale_alpha）：规模组 "${g.group}" ${g.aborted_timeout ? "触发步数超时" : "有效通过规模点不足 3 个或无法拟合"}，拒绝放行`,
              });
            } else if (g.alpha_step > effectiveBudget.max_scale_alpha) {
              violations.push({
                scope: "scale",
                metric: "max_scale_alpha",
                target_name: g.group,
                actual: g.alpha_step,
                limit: effectiveBudget.max_scale_alpha,
                message: `C5 硬预算超标（max_scale_alpha）：规模组 "${g.group}" 实测 alpha=${g.alpha_step.toFixed(3)}（R²=${g.r2_step == null ? "n/a" : g.r2_step.toFixed(3)}）> 上限 ${effectiveBudget.max_scale_alpha}`,
              });
            }
          }
        }
      }

      if (effectiveBudget.max_step_ratio !== null) {
        if (input.scalingGroups.length === 0) {
          violations.push({
            scope: "scale",
            metric: "max_step_ratio",
            target_name: "<scale-probe>",
            actual: null,
            limit: effectiveBudget.max_step_ratio,
            message: `C5 硬预算失败关闭（max_step_ratio=${effectiveBudget.max_step_ratio}）：声明了步数倍率上限，但未找到或未执行任何 @N= 规模探针`,
          });
        } else {
          for (const g of input.scalingGroups) {
            const validPts = g.point_results
              .filter(
                (p): p is typeof p & { readonly abstract_steps: number } =>
                  p.kind === "pass" && p.abstract_steps !== null && Number.isFinite(p.abstract_steps),
              )
              .sort((a, b) => a.n - b.n);
            if (g.aborted_timeout || validPts.length < 2) {
              violations.push({
                scope: "scale",
                metric: "max_step_ratio",
                target_name: g.group,
                actual: null,
                limit: effectiveBudget.max_step_ratio,
                message: `C5 硬预算无法验证（max_step_ratio）：规模组 "${g.group}" ${g.aborted_timeout ? "触发步数超时" : `有效通过点仅 ${validPts.length} 个（至少需要 2 个）`}，拒绝放行`,
              });
              continue;
            }
            const first = validPts[0]!;
            const last = validPts[validPts.length - 1]!;
            const denom = Math.max(1, first.abstract_steps);
            const ratio = last.abstract_steps / denom;
            if (ratio > effectiveBudget.max_step_ratio) {
              violations.push({
                scope: "scale",
                metric: "max_step_ratio",
                target_name: g.group,
                actual: Math.round(ratio * 1_000_000) / 1_000_000,
                limit: effectiveBudget.max_step_ratio,
                message: `C5 硬预算超标（max_step_ratio）：规模组 "${g.group}" 步数倍率 ${ratio.toFixed(2)}x（N=${first.n}:${first.abstract_steps} -> N=${last.n}:${last.abstract_steps}）> 上限 ${effectiveBudget.max_step_ratio}x`,
              });
            }
          }
        }
      }
    }
  }

  return {
    declared_source: declaredSource,
    enforced,
    passed: violations.length === 0,
    parse_errors: parseErrors,
    blueprint_budget: bp,
    cli_budget: cli,
    effective_budget: effectiveBudget,
    field_sources: fieldSources,
    cli_relaxed_keys: cliRelaxedKeys,
    violations,
  };
}
