// ============================================================================
// tools/std_test/cli.ts —— CLI 参数解析、环境变量回退与防泄题硬门控（FC-B-4 / FC-B-5）
// ============================================================================

import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CAP_TAGS } from "../../compiler/src/verify/effect_inferencer.ts";
import type { StdStage, StdTestCliOptions } from "./types.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const STD_TEST_REPO_ROOT = resolve(here, "../..");

export const DEFAULT_SCALE_BUDGET = 20_000_000;

export const STD_TEST_USAGE = `用法：
  node tools/std_test.ts [<target_module>] --stage <coding|preflight|accepting> [选项]

参数与选项：
  <target_module>              目标模块路径（如 library/std/math/mod 或 .jni/.jn）；缺省回退 JENNY_STD_TARGET_MODULE
  --stage <stage>              运行阶段（coding | preflight | accepting）；缺省回退 JENNY_STD_STAGE
  --holdout <probe.jni>        验收留出对抗探针（仅 --stage accepting 允许，coding/preflight 传入即拒）
  --scale-probe <probe.jni>    专用 @N= 规模探针（缺省自动探查 <repo>/benchmarks/std_probes/<mod>_scale.jni）
  --scale-budget <n>           规模探针单点步数预算（正整数，默认 ${DEFAULT_SCALE_BUDGET}）
  --report-out <path>          原子写入单份独立 StdStepReport JSON 路径
  --allow-effects <csv>        允许通过 C1 效果门禁的逗号分隔能力表（默认空集，即纯计算零宿主效果）
  --allow-unsafe               仅放行 C1 unsafe_sites 纵深计数（不放行 E0112 等静态错误，也不放行 Unsafe 能力）
  --no-revdeps                 跳过 C4 包内反向依赖联调（coding 默认跳过，preflight/accepting 默认必跑）`;

export type CliParseResult =
  | { readonly ok: true; readonly options: StdTestCliOptions }
  | { readonly ok: false; readonly error: string };

function isStdStage(v: string): v is StdStage {
  return v === "coding" || v === "preflight" || v === "accepting";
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
  let reportOutRaw: string | null = null;
  const allowEffects: string[] = [];
  let allowUnsafe = false;
  let noRevdeps = false;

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
    if (a.startsWith("-")) {
      return { ok: false, error: `未知选项：${a}` };
    }
    if (targetArg !== null) {
      return { ok: false, error: `多余的位置参数：${a}` };
    }
    targetArg = a;
  }

  // 对称环境变量回退（JENNY_STD_STAGE / JENNY_STD_TARGET_MODULE）
  const effStage = stageRaw ?? env.JENNY_STD_STAGE ?? null;
  if (effStage === null || effStage.trim() === "") {
    return { ok: false, error: "缺少必填阶段参数 --stage（且环境变量 JENNY_STD_STAGE 未设置）；合法值：coding | preflight | accepting" };
  }
  if (!isStdStage(effStage)) {
    return { ok: false, error: `非法 --stage 取值 "${effStage}"（合法值：coding | preflight | accepting）` };
  }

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
      reportOutPath,
      allowEffects: [...new Set(allowEffects)],
      allowUnsafe,
      runRevdeps,
    },
  };
}
