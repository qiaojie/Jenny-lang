// ============================================================================
// tools/std_test/cli.ts —— CLI 参数解析、环境变量回退与防泄题硬门控（FC-B-4 / FC-B-5 / FC-1 / FC-2）
// ============================================================================

import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CAP_TAGS } from "../../compiler/src/verify/effect_inferencer.ts";
import type { C5BudgetLimits, StdStage, StdTestCliOptions, TriStateMode } from "./types.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const STD_TEST_REPO_ROOT = resolve(here, "../..");

export const DEFAULT_SCALE_BUDGET = 20_000_000;
export const DEFAULT_SCALE_TIME_LIMIT_SEC = 300;
export const DEFAULT_SCALE_TIME_LIMIT_MS = DEFAULT_SCALE_TIME_LIMIT_SEC * 1000;

export const STD_TEST_USAGE = `用法：
  node tools/std_test.ts [<target_module>] --stage <coding|preflight|accepting> [选项]

参数与选项：
  <target_module>              目标模块路径（如 library/std/math/mod 或 .jni/.jn）；缺省回退 JENNY_STD_TARGET_MODULE
  --stage <stage>              运行阶段（coding | preflight | accepting）；缺省回退 JENNY_STD_STAGE
  --holdout <probe.jni>        验收留出对抗探针（仅 --stage accepting 允许，coding/preflight 传入即拒）
  --scale-probe <probe.jni>    专用 @N= 规模探针（缺省自动探查 <repo>/benchmarks/std_probes/<mod>_scale.jni）
  --scale-budget <n>           规模探针单点步数预算（正整数，默认 ${DEFAULT_SCALE_BUDGET}）
  --scale-time-limit <sec>     规模探针总墙钟上限秒数（非负数字，0 为不限，默认 ${DEFAULT_SCALE_TIME_LIMIT_SEC}）
  --report-out <path>          原子写入单份独立 StdStepReport JSON 路径
  --allow-effects <csv>        允许通过 C1 效果门禁的逗号分隔能力表（默认空集，即纯计算零宿主效果）
  --allow-unsafe               仅放行 C1 unsafe_sites 纵深计数（不放行 E0112 等静态错误，也不放行 Unsafe 能力）
  --no-revdeps                 跳过 C4 包内反向依赖联调（coding 默认跳过，preflight/accepting 默认必跑）
  --c99 / --no-c99             开启或关闭 C6 原生 C99 门禁（preflight/accepting 默认开启，coding 默认关闭）
  --c99-bits32 <auto|on|off>   C6 32 位原生档策略（默认 auto；on 缺工具链时失败关闭）
  --c99-sanitize <auto|on|off> C6 Linux ASan+UBSan 消毒器策略（默认 auto；on 不支持时失败关闭）
  --max-allocs <n>             C5 硬预算覆盖：单测最大目标语义分配次数（非负整数）
  --max-steps <n>              C5 硬预算覆盖：单测最大目标抽象步数（非负整数）
  --max-scale-alpha <f>        C5 硬预算覆盖：规模组最大幂律指数 alpha（非负浮点数）
  --max-step-ratio <f>         C5 硬预算覆盖：规模组最大/最小点步数倍率上限（>= 1.0 浮点数）
  --english-only <auto|on|off> R-Std-7 全英文零 CJK 静态门禁（默认 auto；兼容别名 --check-english 等价 on）`;

export type CliParseResult =
  | { readonly ok: true; readonly options: StdTestCliOptions }
  | { readonly ok: false; readonly error: string };

function isStdStage(v: string): v is StdStage {
  return v === "coding" || v === "preflight" || v === "accepting";
}

function isTriState(v: string): v is TriStateMode {
  return v === "auto" || v === "on" || v === "off";
}

function parseNonNegIntArg(raw: string, flag: string): { readonly ok: true; readonly val: number } | { readonly ok: false; readonly err: string } {
  if (!/^\d+$/.test(raw)) {
    return { ok: false, err: `${flag} 必须为非负整数，实得 "${raw}"` };
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0) {
    return { ok: false, err: `${flag} 超出安全非负整数范围，实得 "${raw}"` };
  }
  return { ok: true, val: n };
}

function parseFloatArg(
  raw: string,
  flag: string,
  minValue: number,
): { readonly ok: true; readonly val: number } | { readonly ok: false; readonly err: string } {
  if (raw === "" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
    return { ok: false, err: `${flag} 必须为有限数字（>= ${minValue}），实得 "${raw}"` };
  }
  const v = Number(raw);
  if (!Number.isFinite(v) || v < minValue) {
    return { ok: false, err: `${flag} 必须 >= ${minValue}，实得 "${raw}"` };
  }
  return { ok: true, val: v };
}

function resolveInputPath(raw: string, cwd: string): string {
  if (isAbsolute(raw)) return resolve(raw);
  const fromCwd = resolve(cwd, raw);
  if (existsSync(fromCwd)) return fromCwd;
  const fromRepo = resolve(STD_TEST_REPO_ROOT, raw);
  if (existsSync(fromRepo)) return fromRepo;
  return fromCwd;
}

function resolveTargetFiles(
  rawTarget: string,
  cwd: string,
): {
  readonly jniPath: string | null;
  readonly jnPath: string | null;
  readonly primaryCheckPath: string;
  readonly normalizedModule: string;
} | null {
  const stripExt = (p: string): string => p.replace(/\.(jni|jn)$/, "");
  const tryBase = (baseAbs: string): { jni: string | null; jn: string | null } | null => {
    const jni = `${baseAbs}.jni`;
    const jn = `${baseAbs}.jn`;
    const hasJni = existsSync(jni);
    const hasJn = existsSync(jn);
    if (!hasJni && !hasJn) return null;
    return { jni: hasJni ? jni : null, jn: hasJn ? jn : null };
  };

  const candidates = isAbsolute(rawTarget)
    ? [resolve(stripExt(rawTarget))]
    : [resolve(cwd, stripExt(rawTarget)), resolve(STD_TEST_REPO_ROOT, stripExt(rawTarget))];

  for (const baseAbs of candidates) {
    const hit = tryBase(baseAbs);
    if (hit !== null) {
      const rel = relative(STD_TEST_REPO_ROOT, baseAbs).replace(/\\/g, "/");
      const normalizedModule =
        rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)
          ? rel
          : baseAbs.replace(/\\/g, "/");
      const primaryCheckPath = rawTarget.endsWith(".jn") && hit.jn !== null
        ? hit.jn
        : (hit.jni ?? hit.jn!);
      return {
        jniPath: hit.jni,
        jnPath: hit.jn,
        primaryCheckPath,
        normalizedModule,
      };
    }
  }
  return null;
}

/**
 * 推导默认规模探针路径（以工具所在仓库根 STD_TEST_REPO_ROOT 为基准，不依赖 process.cwd()）：
 *   library/std/math/mod         -> <repo>/benchmarks/std_probes/math_scale.jni
 *   library/std/slice/sort       -> <repo>/benchmarks/std_probes/slice_sort_scale.jni
 *   library/std/collections/map  -> <repo>/benchmarks/std_probes/collections_map_scale.jni
 */
export function defaultScaleProbePath(normalizedModule: string): string | null {
  let stem = normalizedModule.replace(/\\/g, "/").replace(/\.(jni|jn)$/, "");
  if (stem.startsWith("library/std/")) stem = stem.slice("library/std/".length);
  else return null;
  if (stem.endsWith("/mod")) stem = stem.slice(0, -"/mod".length);
  if (stem === "" || stem === "mod") return null;
  const slug = stem.replace(/\//g, "_");
  const candidate = join(STD_TEST_REPO_ROOT, "benchmarks", "std_probes", `${slug}_scale.jni`);
  return existsSync(candidate) ? candidate : null;
}

export function parseStdTestCli(
  argv: readonly string[],
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
): CliParseResult {
  let targetArg: string | null = null;
  let stageRaw: string | null = null;
  let holdoutRaw: string | null = null;
  let scaleProbeRaw: string | null = null;
  let scaleBudget = DEFAULT_SCALE_BUDGET;
  let scaleTimeLimitMs = DEFAULT_SCALE_TIME_LIMIT_MS;
  let reportOutRaw: string | null = null;
  const allowEffects: string[] = [];
  let allowUnsafe = false;
  let noRevdeps = false;

  let explicitC99 = false;
  let explicitNoC99 = false;
  let c99Bits32Mode: TriStateMode = "auto";
  let c99SanitizeMode: TriStateMode = "auto";

  let maxAllocs: number | null = null;
  let maxSteps: number | null = null;
  let maxScaleAlpha: number | null = null;
  let maxStepRatio: number | null = null;

  let englishOnlyRaw: TriStateMode | null = null;
  let checkEnglishFlag = false;

  const takeValue = (flag: string, i: number): { readonly val: string; readonly nextIdx: number } | { readonly err: string } => {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      return { err: `${flag} 缺少参数值` };
    }
    return { val: next, nextIdx: i + 1 };
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--stage") {
      const r = takeValue("--stage", i);
      if ("err" in r) return { ok: false, error: r.err };
      stageRaw = r.val;
      i = r.nextIdx;
      continue;
    }
    if (a.startsWith("--stage=")) {
      stageRaw = a.slice("--stage=".length);
      continue;
    }
    if (a === "--holdout") {
      const r = takeValue("--holdout", i);
      if ("err" in r) return { ok: false, error: r.err };
      holdoutRaw = r.val;
      i = r.nextIdx;
      continue;
    }
    if (a.startsWith("--holdout=")) {
      holdoutRaw = a.slice("--holdout=".length);
      continue;
    }
    if (a === "--scale-probe") {
      const r = takeValue("--scale-probe", i);
      if ("err" in r) return { ok: false, error: r.err };
      scaleProbeRaw = r.val;
      i = r.nextIdx;
      continue;
    }
    if (a.startsWith("--scale-probe=")) {
      scaleProbeRaw = a.slice("--scale-probe=".length);
      continue;
    }
    if (a === "--scale-budget") {
      const r = takeValue("--scale-budget", i);
      if ("err" in r) return { ok: false, error: r.err };
      const parsed = Number(r.val);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return { ok: false, error: `--scale-budget 必须为正整数，实得 "${r.val}"` };
      }
      scaleBudget = parsed;
      i = r.nextIdx;
      continue;
    }
    if (a.startsWith("--scale-budget=")) {
      const raw = a.slice("--scale-budget=".length);
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return { ok: false, error: `--scale-budget 必须为正整数，实得 "${raw}"` };
      }
      scaleBudget = parsed;
      continue;
    }
    if (a === "--scale-time-limit") {
      const r = takeValue("--scale-time-limit", i);
      if ("err" in r) return { ok: false, error: r.err };
      const parsed = parseFloatArg(r.val, "--scale-time-limit", 0);
      if (!parsed.ok) return { ok: false, error: parsed.err };
      scaleTimeLimitMs = Math.round(parsed.val * 1000);
      i = r.nextIdx;
      continue;
    }
    if (a.startsWith("--scale-time-limit=")) {
      const raw = a.slice("--scale-time-limit=".length);
      const parsed = parseFloatArg(raw, "--scale-time-limit", 0);
      if (!parsed.ok) return { ok: false, error: parsed.err };
      scaleTimeLimitMs = Math.round(parsed.val * 1000);
      continue;
    }
    if (a === "--report-out") {
      const r = takeValue("--report-out", i);
      if ("err" in r) return { ok: false, error: r.err };
      reportOutRaw = r.val;
      i = r.nextIdx;
      continue;
    }
    if (a.startsWith("--report-out=")) {
      const raw = a.slice("--report-out=".length);
      if (raw.trim() === "") return { ok: false, error: "--report-out 不能为空" };
      reportOutRaw = raw;
      continue;
    }
    if (a === "--allow-effects") {
      const r = takeValue("--allow-effects", i);
      if ("err" in r) return { ok: false, error: r.err };
      for (const item of r.val.split(",")) {
        const t = item.trim();
        if (t !== "") allowEffects.push(t);
      }
      i = r.nextIdx;
      continue;
    }
    if (a.startsWith("--allow-effects=")) {
      const raw = a.slice("--allow-effects=".length);
      for (const item of raw.split(",")) {
        const t = item.trim();
        if (t !== "") allowEffects.push(t);
      }
      continue;
    }
    if (a === "--allow-unsafe") {
      allowUnsafe = true;
      continue;
    }
    if (a === "--no-revdeps") {
      noRevdeps = true;
      continue;
    }
    if (a === "--c99") {
      explicitC99 = true;
      continue;
    }
    if (a === "--no-c99") {
      explicitNoC99 = true;
      continue;
    }
    if (a === "--c99-bits32" || a.startsWith("--c99-bits32=")) {
      let val: string;
      if (a === "--c99-bits32") {
        const r = takeValue("--c99-bits32", i);
        if ("err" in r) return { ok: false, error: r.err };
        val = r.val;
        i = r.nextIdx;
      } else {
        val = a.slice("--c99-bits32=".length);
      }
      if (!isTriState(val)) {
        return { ok: false, error: `非法 --c99-bits32 取值 "${val}"（合法值：auto | on | off）` };
      }
      c99Bits32Mode = val;
      continue;
    }
    if (a === "--c99-sanitize" || a.startsWith("--c99-sanitize=")) {
      let val: string;
      if (a === "--c99-sanitize") {
        const r = takeValue("--c99-sanitize", i);
        if ("err" in r) return { ok: false, error: r.err };
        val = r.val;
        i = r.nextIdx;
      } else {
        val = a.slice("--c99-sanitize=".length);
      }
      if (!isTriState(val)) {
        return { ok: false, error: `非法 --c99-sanitize 取值 "${val}"（合法值：auto | on | off）` };
      }
      c99SanitizeMode = val;
      continue;
    }
    if (a === "--max-allocs" || a.startsWith("--max-allocs=")) {
      let raw: string;
      if (a === "--max-allocs") {
        const r = takeValue("--max-allocs", i);
        if ("err" in r) return { ok: false, error: r.err };
        raw = r.val;
        i = r.nextIdx;
      } else {
        raw = a.slice("--max-allocs=".length);
      }
      const p = parseNonNegIntArg(raw, "--max-allocs");
      if (!p.ok) return { ok: false, error: p.err };
      maxAllocs = p.val;
      continue;
    }
    if (a === "--max-steps" || a.startsWith("--max-steps=")) {
      let raw: string;
      if (a === "--max-steps") {
        const r = takeValue("--max-steps", i);
        if ("err" in r) return { ok: false, error: r.err };
        raw = r.val;
        i = r.nextIdx;
      } else {
        raw = a.slice("--max-steps=".length);
      }
      const p = parseNonNegIntArg(raw, "--max-steps");
      if (!p.ok) return { ok: false, error: p.err };
      maxSteps = p.val;
      continue;
    }
    if (a === "--max-scale-alpha" || a.startsWith("--max-scale-alpha=")) {
      let raw: string;
      if (a === "--max-scale-alpha") {
        const r = takeValue("--max-scale-alpha", i);
        if ("err" in r) return { ok: false, error: r.err };
        raw = r.val;
        i = r.nextIdx;
      } else {
        raw = a.slice("--max-scale-alpha=".length);
      }
      const p = parseFloatArg(raw, "--max-scale-alpha", 0);
      if (!p.ok) return { ok: false, error: p.err };
      maxScaleAlpha = p.val;
      continue;
    }
    if (a === "--max-step-ratio" || a.startsWith("--max-step-ratio=")) {
      let raw: string;
      if (a === "--max-step-ratio") {
        const r = takeValue("--max-step-ratio", i);
        if ("err" in r) return { ok: false, error: r.err };
        raw = r.val;
        i = r.nextIdx;
      } else {
        raw = a.slice("--max-step-ratio=".length);
      }
      const p = parseFloatArg(raw, "--max-step-ratio", 1);
      if (!p.ok) return { ok: false, error: p.err };
      maxStepRatio = p.val;
      continue;
    }
    if (a === "--english-only" || a.startsWith("--english-only=")) {
      let val: string;
      if (a === "--english-only") {
        const r = takeValue("--english-only", i);
        if ("err" in r) return { ok: false, error: r.err };
        val = r.val;
        i = r.nextIdx;
      } else {
        val = a.slice("--english-only=".length);
      }
      if (!isTriState(val)) {
        return { ok: false, error: `非法 --english-only 取值 "${val}"（合法值：auto | on | off）` };
      }
      englishOnlyRaw = val;
      continue;
    }
    if (a === "--check-english") {
      checkEnglishFlag = true;
      continue;
    }
    if (a.startsWith("-")) {
      return { ok: false, error: `未知选项：${a}` };
    }
    if (targetArg !== null) {
      return { ok: false, error: `多余的位置参数：${a}` };
    }
    targetArg = a;
  }

  // 设计卡 FC-2：互斥开关冲突立即失败关闭
  if (explicitC99 && explicitNoC99) {
    return { ok: false, error: "参数冲突：--c99 与 --no-c99 不能同时使用" };
  }
  if (checkEnglishFlag && englishOnlyRaw === "off") {
    return { ok: false, error: "参数冲突：--check-english 与 --english-only off 不能同时使用" };
  }

  // 对称环境变量回退（JENNY_STD_STAGE / JENNY_STD_TARGET_MODULE）
  const effStage = stageRaw ?? env.JENNY_STD_STAGE ?? null;
  if (effStage === null || effStage.trim() === "") {
    return { ok: false, error: "缺少必填阶段参数 --stage（且环境变量 JENNY_STD_STAGE 未设置）；合法值：coding | preflight | accepting" };
  }
  if (!isStdStage(effStage)) {
    return { ok: false, error: `非法 --stage 取值 "${effStage}"（合法值：coding | preflight | accepting）` };
  }

  const runC99 = effStage === "coding" ? explicitC99 : !explicitNoC99;
  if (!runC99 && (c99Bits32Mode === "on" || c99SanitizeMode === "on")) {
    return {
      ok: false,
      error: `参数冲突：当前阶段未启用 C99（${explicitNoC99 ? "传入了 --no-c99" : "coding 阶段默认关闭 C99，需显式传 --c99"}），但指定了 --c99-bits32=on 或 --c99-sanitize=on`,
    };
  }

  const englishOnlyMode: TriStateMode = checkEnglishFlag ? "on" : (englishOnlyRaw ?? "auto");

  // 防泄题物理硬门禁（方案 Q3 / 编排 FC-3 / FC-B-4）：非 accepting 阶段传入 --holdout 立即拒绝
  if (holdoutRaw !== null && effStage !== "accepting") {
    return {
      ok: false,
      error: `防泄题门禁拒绝：--holdout 仅允许在 --stage accepting 阶段使用（当前阶段为 "${effStage}"）`,
    };
  }

  const effTarget = targetArg ?? env.JENNY_STD_TARGET_MODULE ?? null;
  if (effTarget === null || effTarget.trim() === "") {
    return { ok: false, error: "缺少必填目标模块路径（且环境变量 JENNY_STD_TARGET_MODULE 未设置）" };
  }

  for (const eff of allowEffects) {
    if (!CAP_TAGS.has(eff)) {
      return { ok: false, error: `非法 --allow-effects 能力名 "${eff}"（合法集合：${[...CAP_TAGS].join(", ")}）` };
    }
  }

  const resolvedTarget = resolveTargetFiles(effTarget.trim(), cwd);
  if (resolvedTarget === null) {
    return { ok: false, error: `未找到目标模块的 .jni 或 .jn 文件：${effTarget}` };
  }

  let holdoutPath: string | null = null;
  if (holdoutRaw !== null) {
    if (holdoutRaw.trim() === "") return { ok: false, error: "--holdout 路径不能为空" };
    const absHoldout = resolveInputPath(holdoutRaw.trim(), cwd);
    if (!existsSync(absHoldout)) {
      return { ok: false, error: `指定的 --holdout 探针文件不存在：${holdoutRaw}` };
    }
    holdoutPath = absHoldout;
  }

  let scaleProbePath: string | null = null;
  if (scaleProbeRaw !== null) {
    if (scaleProbeRaw.trim() === "") return { ok: false, error: "--scale-probe 路径不能为空" };
    const absScale = resolveInputPath(scaleProbeRaw.trim(), cwd);
    if (!existsSync(absScale)) {
      return { ok: false, error: `指定的 --scale-probe 文件不存在：${scaleProbeRaw}` };
    }
    scaleProbePath = absScale;
  } else {
    scaleProbePath = defaultScaleProbePath(resolvedTarget.normalizedModule);
  }

  const reportOutPath = reportOutRaw !== null ? resolve(cwd, reportOutRaw.trim()) : null;
  const runRevdeps = effStage === "coding" ? false : !noRevdeps;
  const cliBudget: C5BudgetLimits = {
    max_allocs: maxAllocs,
    max_steps: maxSteps,
    max_scale_alpha: maxScaleAlpha,
    max_step_ratio: maxStepRatio,
  };

  return {
    ok: true,
    options: {
      targetArg: effTarget.trim(),
      targetModule: resolvedTarget.normalizedModule,
      targetJniPath: resolvedTarget.jniPath,
      targetJnPath: resolvedTarget.jnPath,
      primaryCheckPath: resolvedTarget.primaryCheckPath,
      stage: effStage,
      holdoutPath,
      scaleProbePath,
      scaleBudget,
      scaleTimeLimitMs,
      reportOutPath,
      allowEffects: [...new Set(allowEffects)],
      allowUnsafe,
      runRevdeps,
      runC99,
      c99Bits32Mode,
      c99SanitizeMode,
      cliBudget,
      englishOnlyMode,
    },
  };
}
