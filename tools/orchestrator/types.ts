// ============================================================================
// types —— 编排器 V1 的核心契约（设计 §4.1～§4.4）
//
// BatchSpec / TaskSpec：批次清单（batch.json）；TaskRunState / BatchState：运行态缓存（.orchestrator/state/<batch>.json，可由 git + 交接单重建）；
// AgentReceipt：异构 CLI 统一结构化回执；WorkerRunner：执行器抽象（V1 LocalRunner，V3 SshRunner 零重写接入）。
// 零第三方依赖；严格兼容 erasableSyntaxOnly（不用 enum / 参数属性）。
// ============================================================================

// ---------------------------------------------------------------------------
// 状态机
// ---------------------------------------------------------------------------

/** 设计 §4.2 的流转态（含 std_factory 的 DESIGNING / BLUEPRINT_REVIEW）+ 终态 / 挂起态（已移除独立 MERGE_GATE，合并对齐与全量回归并入 ACCEPTING） */
export const FLOW_STATES = [
  "PENDING", "PREPARE", "DESIGNING", "BLUEPRINT_REVIEW", "STEP0_IMPL", "STEP0_REVIEW", "IMPLEMENTING", "PREFLIGHT", "ACCEPTING", "READY_TO_MERGE",
] as const;
export const TASK_STATES = [...FLOW_STATES, "MERGED", "BLOCKED_HUMAN", "ABORTED"] as const;
export type TaskState = (typeof TASK_STATES)[number];

export const GATE_TYPES = [
  "SPEC_RULING", "SCOPE_CHANGE", "UNEXPECTED_IMPACT", "REWORK_LIMIT", "SOUNDNESS_REDLINE", "MERGE_APPROVAL", "RUNTIME_ERROR",
] as const;
export type GateType = (typeof GATE_TYPES)[number];

/** 🔴 熔断卡（异常 / 红线）；其余为 🟠 决策卡 */
export const RED_GATES: readonly GateType[] = ["REWORK_LIMIT", "SOUNDNESS_REDLINE", "RUNTIME_ERROR"];

export const VERDICTS = ["PASS", "PASS_WITH_NOTES", "MINOR_FIX", "REWORK", "NEED_HUMAN"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** 决策单选项可选的精确去向：支持同张决策单内不同选项路由到不同阶段（如直达 ACCEPTING 收尾 vs 退回 IMPLEMENTING/DESIGNING 修改） */
export const OPTION_NEXT_STAGES = [
  "DESIGNING", "BLUEPRINT_REVIEW", "STEP0_IMPL", "IMPLEMENTING", "ACCEPTING", "HOLD", "ABORT",
] as const;
export type OptionNextStage = (typeof OPTION_NEXT_STAGES)[number];

// ---------------------------------------------------------------------------
// 批次清单（设计 §4.1 + std_factory 扩展 §2.1）
// ---------------------------------------------------------------------------

/** 一期仅开放 compiler / std_factory；二期 Orch-Pkg-5 再扩 pkg_factory */
export const WORKFLOW_KINDS = ["compiler", "std_factory"] as const;
export type WorkflowKind = (typeof WORKFLOW_KINDS)[number];

/** std_factory 蓝图模式："frozen"（人工交互冻结 .jni，仅盲写 .jn）| "design"（兼容自动 DESIGNING，供二期非标包/旧测试） */
export const BLUEPRINT_MODES = ["frozen", "design"] as const;
export type BlueprintMode = (typeof BLUEPRINT_MODES)[number];
export const DEFAULT_STD_BLUEPRINT_MODE: BlueprintMode = "design";

export const AGENT_CLIS = ["agy", "claude", "openai-chat"] as const;
export type AgentCli = (typeof AGENT_CLIS)[number];

export const SKILL_PREFIX_TIERS = ["full_skill", "syntax_card"] as const;
export type SkillPrefixTier = (typeof SKILL_PREFIX_TIERS)[number];

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

/** 横向盲测附加小模型配置（同一打包上下文盲跑采语料与表现指标，不写回主任务分支） */
export interface ShadowCoderSpec {
  readonly label: string;
  readonly cli: AgentCli;
  readonly model: string;
  readonly effort?: string;
  readonly prefix_tier?: SkillPrefixTier;
  readonly api_base_url?: string;
  readonly api_key_env?: string;
  readonly temperature?: number;
  readonly seed?: number;
  readonly max_tokens?: number;
  readonly max_compile_heal_rounds?: number;
  readonly max_blind_heal_rounds?: number;
  readonly timeout_sec?: number;
}

export const FRICTION_CATEGORIES = [
  "SKILL_GAP", "DIAG_RECIPE_WEAK", "COMPILER_DEFECT", "SPEC_FRICTION", "MODEL_FLOOR",
] as const;
export type FrictionCategory = (typeof FRICTION_CATEGORIES)[number];

/** std_factory 验收线回执中的结构化 AI 编码摩擦条目（对应 5 向摩擦归因与 docs/ledger/ai_friction.md） */
export interface FrictionItem {
  readonly category: FrictionCategory;
  readonly summary: string;
  readonly diag_codes?: readonly string[];
  readonly root_cause?: string;
  readonly action_taken?: string;
  readonly ledger_id?: string;
}

export interface BatchDefaults {
  impl_cli: AgentCli;
  impl_agent_id: string;
  impl_model?: string;
  impl_effort?: EffortLevel;
  accept_cli: "claude" | "agy";
  accept_agent_id: string;
  accept_model?: string;
  accept_effort?: EffortLevel;
  max_preflight_retries: number;
  /** 验收退回后无条件自动返工的轮数（基础额度） */
  max_auto_rework: number;
  /**
   * 返工总上限（含基础额度与人工拍板后的返工轮）。超出基础额度、未达总上限时，
   * 由验收线回执 rework_assessment 判定可否自动续返工（见 decideAutoRework），否则熔断交用户。
   */
  max_rework_rounds: number;
  impl_timeout_sec: number;
  accept_timeout_sec: number;
  /** 超时后先发消息预警并宽限等待用户操作，超时无操作再自动熔断（默认 1800 秒 = 30 分钟；0 = 立即硬超时） */
  timeout_grace_sec?: number;
  /** Agent 撞额度上限后同一次调用最多自动等待几次，超出熔断（默认 4；T-20261202-orch-rate-limit-wait） */
  rate_limit_max_waits?: number;
  /** 单次额度等待的最长秒数，需要等更久（如周额度）直接熔断（默认 28800 = 8 小时） */
  rate_limit_max_wait_sec?: number;
  /**
   * 关闭主控回归（T-20261130-skip-regress-switch，用户 2026-11-30 要求）：为 true 时 PREFLIGHT 不跑全量 regress、ACCEPTING 不跑
   * regress --full / --fast / E16x（preflight 与 --catalog 照跑），供文档设计类任务使用；需要额外测试由验收线自行判断、在报告写明。
   * 失败关闭：任务改动里只要有一个文件不在回归中性路径内（gates.isRegressNeutralPath），开关自动失效、照常全量。可用 override 按任务设置。
   */
  skip_regress?: boolean;
  /**
   * 定向门禁回归白名单（如 `["E19", "E37", "E43", "E48"]`，用于独立纯 C 运行时等不触及编译器前端的批次）：
   * 仅在改动全部位于回归中性路径内（按 `regress_affecting_paths` 或默认口径）时生效，主控在 VERIFY / PREFLIGHT / ACCEPTING
   * 执行 `node tools/regress.ts --only <ids>` 与 `--catalog`（跳过其余前端套组与 E16x），不写入全量 regress 复用缓存；
   * 失败关闭：改动只要触及任一回归影响路径即自动失效、照常跑全量回归。与 `skip_regress: true` 互斥。
   */
  regress_only?: string[];
  /**
   * 影响回归/门禁测试的路径白名单（可选，支持在 batch.json defaults 或单任务 override 中配置）：
   * - 以 `/` 结尾按目录前缀匹配（如 `"compiler/"`），不以 `/` 结尾按精确路径匹配（如 `"docs/design/specs/README.md"`）；
   * - 未配置时走 `tools/lib/neutral_paths.ts` 的失败关闭默认口径（`docs/design/specs/proposal/*.md` 默认中性）；
   * - 配置时按纯白名单覆写（`validate` 若发现未覆盖 `compiler/` 或 `library/` 仅报预警不阻塞）。
   */
  regress_affecting_paths?: string[];
  /**
   * ACCEPTING 阶段是否加跑 GC/故障注入选开档 `fuzz.ts --gc-fault`（T-20261207-orch-gc-fault-fuzz）：
   * - `"auto"`（缺省）：改动触及 `GC_FAULT_FUZZ_PATHS`（`compiler/runtime/`、`compiler/src/backend/lower/`、`compiler/src/backend/js/`、`compiler/tools/fuzz.ts`）时自动加跑；
   * - `"on"`：改动触及 `FUZZ_DIRS` 或 `GC_FAULT_FUZZ_PATHS` 即强制加跑；
   * - `"off"`：显式关闭 `--gc-fault` 选开档（仍照常跑常规默认档 fuzz）。
   */
  fuzz_gc_fault?: "auto" | "on" | "off";
  /** `--gc-fault` 选开档变异体数（缺省 1000，正整数，上限 20000） */
  fuzz_gc_fault_n?: number;
  // ---- 以下为 workflow === "std_factory" 扩展字段（compiler 工作流下不使用） ----
  blueprint_mode?: BlueprintMode;
  design_cli?: "agy" | "claude";
  design_agent_id?: string;
  design_model?: string;
  design_effort?: EffortLevel;
  design_timeout_sec?: number;
  prefix_tier?: SkillPrefixTier;
  max_compile_heal_rounds?: number;
  max_blind_heal_rounds?: number;
  std_test_cmd?: string;
  allowed_api_hosts?: readonly string[];
  max_batch_cost_usd?: number;
  impl_temperature?: number;
  impl_max_tokens?: number;
  impl_api_base_url?: string;
  impl_api_key_env?: string;
  impl_matrix?: readonly ShadowCoderSpec[];
}

export interface TaskSpec {
  id: string;
  title: string;
  /** V1 必填：须先由验收线起草并经用户确认交接单再启动（守铁律 8） */
  handoff_path: string;
  step0_required: boolean;
  depends_on: string[];
  probes_script?: string;
  worker?: string;
  override?: Partial<BatchDefaults>;
  // ---- 以下为 workflow === "std_factory" 扩展字段 ----
  target_module?: string;
  blueprint_mode?: BlueprintMode;
  confirm_blueprint?: boolean;
  std_test_cmd?: string;
  design_cli?: "agy" | "claude";
  design_agent_id?: string;
  design_model?: string;
  design_effort?: EffortLevel;
  prefix_tier?: SkillPrefixTier;
  impl_api_base_url?: string;
  impl_api_key_env?: string;
  impl_matrix?: readonly ShadowCoderSpec[];
}

export interface BatchSpec {
  batch_id: string;
  /** 工作流类型：一期支持 "compiler"（默认）| "std_factory"；"pkg_factory" 属二期扩展 */
  workflow?: WorkflowKind;
  base_branch: string;
  mode: "serial";
  auto_push_work_branch: true;
  /** 验收通过后自动合入本地基准分支（默认 true，只合入与提交本地 develop、绝不推送）；显式 false 时保留 READY_TO_MERGE 等用户手动合并 */
  auto_merge_develop: boolean;
  /** 类型层与运行时校验双重锁死为 false：develop / master 的推送永远由用户执行 */
  auto_push_develop: false;
  defaults: BatchDefaults;
  tasks: TaskSpec[];
}

export const DEFAULT_TIMEOUT_GRACE_SEC = 1800;
export const DEFAULT_STD_DESIGN_TIMEOUT_SEC = 1800;
export const DEFAULT_STD_PREFIX_TIER: SkillPrefixTier = "full_skill";
export const DEFAULT_STD_MAX_COMPILE_HEAL_ROUNDS = 3;
export const DEFAULT_STD_MAX_BLIND_HEAL_ROUNDS = 1;

export const DEFAULT_DEFAULTS: BatchDefaults = {
  impl_cli: "agy",
  impl_agent_id: "agy-code",
  accept_cli: "claude",
  accept_agent_id: "claude-acceptance",
  max_preflight_retries: 2,
  max_auto_rework: 1,
  max_rework_rounds: 3,
  impl_timeout_sec: 1800,
  accept_timeout_sec: 1500,
  timeout_grace_sec: DEFAULT_TIMEOUT_GRACE_SEC,
};

export const TASK_ID_RE = /^T-\d{8}-[a-z0-9-]+$/;
export const BATCH_ID_RE = /^B-\d{8}-[a-z0-9-]+$/;
/** 只允许推送的工作分支（设计 §6.1 第 2 条） */
export const WORK_BRANCH_RE = /^orch\/T-\d{8}-[a-z0-9-]+$/;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

const ENV_NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const PLAINTEXT_SECRET_KEY_RE = /^(?:(?:[a-z0-9_]+_)?api_?key|authorization|bearer_token|access_token|secret_key|api_secret|private_key|password)$/i;
const SUSPECTED_SECRET_VALUE_RE = /\b(?:sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,})\b|^\s*Bearer\s+\S{12,}/i;
const DESIGN_ACCEPT_CLIS: readonly string[] = ["agy", "claude"];

/** 递归扫描配置块中的明文密钥键名与疑似密钥字面量（FC-6 / S4 / S5） */
function scanPlaintextSecrets(val: unknown, path: string, errors: string[]): void {
  if (Array.isArray(val)) {
    val.forEach((item, idx) => scanPlaintextSecrets(item, path + "[" + idx + "]", errors));
    return;
  }
  if (!isObj(val)) return;
  for (const [k, v] of Object.entries(val)) {
    const childPath = path + "." + k;
    if (PLAINTEXT_SECRET_KEY_RE.test(k)) {
      errors.push(childPath + "：禁止在 batch.json 中出现明文密钥或认证字段，请改用 *_api_key_env 指定环境变量名");
    } else if (typeof v === "string" && SUSPECTED_SECRET_VALUE_RE.test(v)) {
      errors.push(childPath + "：检测到疑似明文密钥字面量，禁止写入 batch.json");
    }
    if (isObj(v) || Array.isArray(v)) scanPlaintextSecrets(v, childPath, errors);
  }
}

function validateEnvNameField(val: unknown, fieldPath: string, errors: string[]): string | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== "string" || !ENV_NAME_RE.test(val)) {
    errors.push(fieldPath + " 必须是环境变量名（匹配 /^[A-Z_][A-Z0-9_]*$/，严禁填明文密钥），实得 " + JSON.stringify(val));
    return undefined;
  }
  return val;
}

function validateApiBaseUrl(
  val: unknown,
  fieldPath: string,
  allowedHosts: ReadonlySet<string>,
  errors: string[],
): string | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== "string" || val.trim() === "") {
    errors.push(fieldPath + " 必须是非空 URL 字符串");
    return undefined;
  }
  const trimmed = val.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    errors.push(fieldPath + " 不是合法的 http/https URL：" + JSON.stringify(val));
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    errors.push(fieldPath + " 仅支持 http:// 或 https:// 协议，实得 " + JSON.stringify(parsed.protocol));
    return undefined;
  }
  if (parsed.username !== "" || parsed.password !== "") {
    errors.push(fieldPath + " 禁止在 URL 中内嵌用户名或密码凭证");
    return undefined;
  }
  const host = parsed.hostname.toLowerCase();
  const bareHost = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (!LOOPBACK_HOSTS.has(host) && !LOOPBACK_HOSTS.has(bareHost)) {
    if (!allowedHosts.has(host) && !allowedHosts.has(bareHost)) {
      errors.push(
        fieldPath + "：外部域名 " + JSON.stringify(parsed.hostname) +
        " 未在 defaults.allowed_api_hosts 白名单中授权（仅本机回环 127.0.0.1 / localhost / [::1] 默认放行）",
      );
      return undefined;
    }
  }
  return trimmed;
}

function validateTargetModule(val: unknown, taskId: string, errors: string[]): string | undefined {
  if (typeof val !== "string" || val === "") {
    errors.push(taskId + "：std_factory 下 target_module 必填且必须为非空字符串（形如 library/std/<mod>/mod）");
    return undefined;
  }
  if (val !== val.trim()) {
    errors.push(taskId + "：target_module 不得包含首尾空白，实得 " + JSON.stringify(val));
    return undefined;
  }
  if (val.includes("\\") || val.includes("..")) {
    errors.push(taskId + "：target_module 不得包含反斜杠或路径穿越 ..，实得 " + JSON.stringify(val));
    return undefined;
  }
  if (!val.startsWith("library/std/") || val.length <= "library/std/".length || val.endsWith("/") || val.includes("//")) {
    errors.push(taskId + '：target_module 必须以 "library/std/" 开头并指向有效模块路径干，实得 ' + JSON.stringify(val));
    return undefined;
  }
  if (/\.jni?$/i.test(val)) {
    errors.push(taskId + "：target_module 不得携带 .jni 或 .jn 后缀，实得 " + JSON.stringify(val));
    return undefined;
  }
  return val;
}

function validateShadowMatrix(
  val: unknown,
  fieldPath: string,
  allowedHosts: ReadonlySet<string>,
  errors: string[],
): ShadowCoderSpec[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    errors.push(fieldPath + " 必须是 ShadowCoderSpec 对象数组");
    return undefined;
  }
  const out: ShadowCoderSpec[] = [];
  const labels = new Set<string>();
  val.forEach((item, idx) => {
    const p = fieldPath + "[" + idx + "]";
    if (!isObj(item)) { errors.push(p + " 必须是对象"); return; }
    const labelRaw = item["label"];
    if (typeof labelRaw !== "string" || labelRaw.trim() === "") errors.push(p + ".label 必须是非空字符串");
    else if (labels.has(labelRaw.trim())) errors.push(p + ".label 重复：" + JSON.stringify(labelRaw.trim()));
    else labels.add(labelRaw.trim());
    const cliRaw = item["cli"];
    if (typeof cliRaw !== "string" || !(AGENT_CLIS as readonly string[]).includes(cliRaw)) {
      errors.push(p + ".cli 必须为 " + AGENT_CLIS.join(" | ") + "，实得 " + JSON.stringify(cliRaw));
    }
    const modelRaw = item["model"];
    if (typeof modelRaw !== "string" || modelRaw.trim() === "") errors.push(p + ".model 必须是非空字符串");
    let effort: string | undefined;
    if (item["effort"] !== undefined) {
      if (typeof item["effort"] !== "string" || !(EFFORT_LEVELS as readonly string[]).includes(item["effort"])) {
        errors.push(p + ".effort 必须为 " + EFFORT_LEVELS.join(" | ") + "，实得 " + JSON.stringify(item["effort"]));
      } else effort = item["effort"];
    }
    let prefixTier: SkillPrefixTier | undefined;
    if (item["prefix_tier"] !== undefined) {
      if (typeof item["prefix_tier"] !== "string" || !(SKILL_PREFIX_TIERS as readonly string[]).includes(item["prefix_tier"])) {
        errors.push(p + ".prefix_tier 必须为 " + SKILL_PREFIX_TIERS.join(" | ") + "，实得 " + JSON.stringify(item["prefix_tier"]));
      } else prefixTier = item["prefix_tier"] as SkillPrefixTier;
    }
    const apiBaseUrl = validateApiBaseUrl(item["api_base_url"], p + ".api_base_url", allowedHosts, errors);
    const apiKeyEnv = validateEnvNameField(item["api_key_env"], p + ".api_key_env", errors);
    let temperature: number | undefined;
    if (item["temperature"] !== undefined) {
      const tv = item["temperature"];
      if (typeof tv !== "number" || !Number.isFinite(tv) || tv < 0 || tv > 2) errors.push(p + ".temperature 必须是 [0, 2] 范围内的有限数字");
      else temperature = tv;
    }
    let seed: number | undefined;
    if (item["seed"] !== undefined) {
      const sv = item["seed"];
      if (typeof sv !== "number" || !Number.isInteger(sv)) errors.push(p + ".seed 必须是整数");
      else seed = sv;
    }
    let maxTokens: number | undefined;
    if (item["max_tokens"] !== undefined) {
      const mt = item["max_tokens"];
      if (typeof mt !== "number" || !Number.isInteger(mt) || mt <= 0) errors.push(p + ".max_tokens 必须是正整数");
      else maxTokens = mt;
    }
    let maxCompile: number | undefined;
    if (item["max_compile_heal_rounds"] !== undefined) {
      const mc = item["max_compile_heal_rounds"];
      if (typeof mc !== "number" || !Number.isInteger(mc) || mc < 0) errors.push(p + ".max_compile_heal_rounds 必须是非负整数");
      else maxCompile = mc;
    }
    let maxBlind: number | undefined;
    if (item["max_blind_heal_rounds"] !== undefined) {
      const mb = item["max_blind_heal_rounds"];
      if (typeof mb !== "number" || !Number.isInteger(mb) || mb < 0) errors.push(p + ".max_blind_heal_rounds 必须是非负整数");
      else maxBlind = mb;
    }
    let timeoutSec: number | undefined;
    if (item["timeout_sec"] !== undefined) {
      const ts = item["timeout_sec"];
      if (typeof ts !== "number" || !Number.isFinite(ts) || ts < 0) errors.push(p + ".timeout_sec 必须是非负数字");
      else timeoutSec = ts;
    }
    if (typeof labelRaw === "string" && labelRaw.trim() !== "" && typeof cliRaw === "string" && (AGENT_CLIS as readonly string[]).includes(cliRaw) && typeof modelRaw === "string" && modelRaw.trim() !== "") {
      out.push({
        label: labelRaw.trim(),
        cli: cliRaw as AgentCli,
        model: modelRaw.trim(),
        ...(effort === undefined ? {} : { effort }),
        ...(prefixTier === undefined ? {} : { prefix_tier: prefixTier }),
        ...(apiBaseUrl === undefined ? {} : { api_base_url: apiBaseUrl }),
        ...(apiKeyEnv === undefined ? {} : { api_key_env: apiKeyEnv }),
        ...(temperature === undefined ? {} : { temperature }),
        ...(seed === undefined ? {} : { seed }),
        ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
        ...(maxCompile === undefined ? {} : { max_compile_heal_rounds: maxCompile }),
        ...(maxBlind === undefined ? {} : { max_blind_heal_rounds: maxBlind }),
        ...(timeoutSec === undefined ? {} : { timeout_sec: timeoutSec }),
      });
    }
  });
  return out;
}

const FUZZ_GC_FAULT_MODES: readonly string[] = ["auto", "on", "off"];

function validateFuzzGcFault(raw: unknown, field: string, errors: string[]): "auto" | "on" | "off" | undefined {
  if (typeof raw !== "string" || !FUZZ_GC_FAULT_MODES.includes(raw)) {
    errors.push(field + ' 必须为 "auto" | "on" | "off"，实得 ' + JSON.stringify(raw));
    return undefined;
  }
  return raw as "auto" | "on" | "off";
}

function validateFuzzGcFaultN(raw: unknown, field: string, errors: string[]): number | undefined {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 20000) {
    errors.push(field + " 必须是 [1, 20000] 范围内的正整数，实得 " + JSON.stringify(raw));
    return undefined;
  }
  return raw;
}

function validateRegressOnly(raw: unknown, field: string, errors: string[]): string[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push(field + " 必须是非空字符串数组（每项形如 E19、E48）");
    return undefined;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  let ok = true;
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== "string" || !/^E\d+$/.test(item.trim())) {
      errors.push(field + "[" + i + "] 必须形如 E<数字>（如 E48），实得 " + JSON.stringify(item));
      ok = false;
      continue;
    }
    const id = item.trim();
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return ok && out.length > 0 ? out : undefined;
}

function validateRegressAffectingPaths(raw: unknown, field: string, errors: string[]): string[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push(field + " 必须是非空字符串数组（目录前缀以 / 结尾，或精确文件路径）");
    return undefined;
  }
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== "string" || item.trim() === "") {
      errors.push(field + "[" + i + "] 必须是非空字符串");
      continue;
    }
    const norm = item.trim().replace(/\\/g, "/");
    if (norm.startsWith("/") || norm.split("/").includes("..")) {
      errors.push(field + "[" + i + "] 必须是仓库相对路径且不得包含 ..：" + JSON.stringify(item));
      continue;
    }
    out.push(norm);
  }
  return out.length === raw.length ? out : undefined;
}

/**
 * 校验并规整 batch.json 的内容。返回 errors（空 = 通过）与补全默认值后的 spec。
 * 运行时锁：auto_push_develop 必须恒为 false，auto_push_work_branch 必须为 true，mode 必须是 serial；
 * auto_merge_develop 默认 true（仅合入本地基准分支，绝不推送），显式传 false 时兼容旧批次停在 READY_TO_MERGE。
 * workflow 默认 "compiler"（V1 全部行为零变化）；"std_factory" 启用三角色/外发白名单/目标模块校验；"pkg_factory" 一期拒绝。
 * 依赖：必须引用批内存在的任务、无环，且在清单里排在被依赖任务之后（V1 严格串行，按清单顺序执行）。
 */
export function validateBatchSpec(raw: unknown): { errors: string[]; spec?: BatchSpec } {
  const errors: string[] = [];
  if (!isObj(raw)) return { errors: ["batch.json 必须是 JSON 对象"] };
  const batchId = raw["batch_id"];
  if (typeof batchId !== "string" || !BATCH_ID_RE.test(batchId)) errors.push("batch_id 必须形如 B-YYYYMMDD-短名，实得 " + JSON.stringify(batchId));

  let workflow: WorkflowKind = "compiler";
  const rawWf = raw["workflow"];
  if (rawWf !== undefined) {
    if (rawWf === "pkg_factory") {
      errors.push('workflow "pkg_factory" 属二期扩展（Orch-Pkg-5），一期仅支持 "compiler" | "std_factory"');
    } else if (rawWf === "compiler" || rawWf === "std_factory") {
      workflow = rawWf;
    } else {
      errors.push('workflow 必须为 "compiler" | "std_factory"，实得 ' + JSON.stringify(rawWf));
    }
  }
  const isStd = workflow === "std_factory";

  const base = raw["base_branch"] ?? "origin/develop";
  if (typeof base !== "string" || base === "") errors.push("base_branch 必须是非空字符串");
  if ((raw["mode"] ?? "serial") !== "serial") errors.push("mode V1 只能是 serial");
  if ((raw["auto_push_work_branch"] ?? true) !== true) errors.push("auto_push_work_branch 必须为 true（只推 orch/<TaskID> 工作分支）");
  const autoMerge = raw["auto_merge_develop"] ?? true;
  if (typeof autoMerge !== "boolean") errors.push("auto_merge_develop 必须是布尔值（默认 true，仅合入本地基准分支，绝不推送）");
  if (raw["auto_push_develop"] !== false) errors.push("auto_push_develop 必须显式为 false：develop / master 的推送永远由用户执行");

  const dIn = raw["defaults"] ?? {};
  const defaults: BatchDefaults = { ...DEFAULT_DEFAULTS };
  const allowedHosts = new Set<string>();
  if (isStd) {
    const rawBpMode = isObj(dIn) ? dIn["blueprint_mode"] : undefined;
    const isFrozenDefault = rawBpMode === "frozen";
    if (!isFrozenDefault) {
      defaults.design_cli = "agy";
      defaults.design_agent_id = "agy-design";
      defaults.design_timeout_sec = DEFAULT_STD_DESIGN_TIMEOUT_SEC;
    }
    defaults.prefix_tier = DEFAULT_STD_PREFIX_TIER;
    defaults.max_compile_heal_rounds = DEFAULT_STD_MAX_COMPILE_HEAL_ROUNDS;
    defaults.max_blind_heal_rounds = DEFAULT_STD_MAX_BLIND_HEAL_ROUNDS;
  }

  if (!isObj(dIn)) errors.push("defaults 必须是对象");
  else {
    if (isStd) scanPlaintextSecrets(dIn, "defaults", errors);
    for (const k of ["max_preflight_retries", "max_auto_rework", "max_rework_rounds", "impl_timeout_sec", "accept_timeout_sec", "timeout_grace_sec", "rate_limit_max_waits", "rate_limit_max_wait_sec"] as const) {
      const v = dIn[k];
      if (v === undefined) continue;
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) errors.push("defaults." + k + " 必须是非负数字");
      else defaults[k] = v;
    }
    if (dIn["max_rework_rounds"] === undefined) defaults.max_rework_rounds = Math.max(defaults.max_rework_rounds, defaults.max_auto_rework);
    else if (defaults.max_rework_rounds < defaults.max_auto_rework) errors.push("defaults.max_rework_rounds（返工总上限）不能小于 max_auto_rework（基础自动额度）");
    if (dIn["impl_agent_id"] !== undefined) {
      if (typeof dIn["impl_agent_id"] !== "string" || dIn["impl_agent_id"] === "") errors.push("defaults.impl_agent_id 必须是字符串");
      else defaults.impl_agent_id = dIn["impl_agent_id"];
    }
    for (const mk of ["impl_model", "accept_model"] as const) {
      const mv = dIn[mk];
      if (mv === undefined) continue;
      if (typeof mv !== "string" || mv.trim() === "") errors.push("defaults." + mk + " 必须是非空字符串");
      else defaults[mk] = mv.trim();
    }
    for (const ek of ["impl_effort", "accept_effort"] as const) {
      const ev = dIn[ek];
      if (ev === undefined) continue;
      if (typeof ev !== "string" || !(EFFORT_LEVELS as readonly string[]).includes(ev)) {
        errors.push("defaults." + ek + " 必须为 " + EFFORT_LEVELS.join(" | ") + "，实得 " + JSON.stringify(ev));
      } else defaults[ek] = ev as EffortLevel;
    }
    if (dIn["skip_regress"] !== undefined) {
      if (typeof dIn["skip_regress"] !== "boolean") errors.push("defaults.skip_regress 必须是布尔值（true 关闭主控回归，供纯文档任务使用）");
      else defaults.skip_regress = dIn["skip_regress"];
    }
    if (dIn["regress_only"] !== undefined) {
      const ro = validateRegressOnly(dIn["regress_only"], "defaults.regress_only", errors);
      if (ro !== undefined) defaults.regress_only = ro;
    }
    if (defaults.skip_regress === true && defaults.regress_only !== undefined) {
      errors.push("defaults.skip_regress 与 defaults.regress_only 互斥，不得同时开启");
    }
    if (dIn["regress_affecting_paths"] !== undefined) {
      const rap = validateRegressAffectingPaths(dIn["regress_affecting_paths"], "defaults.regress_affecting_paths", errors);
      if (rap !== undefined) defaults.regress_affecting_paths = rap;
    }
    if (dIn["fuzz_gc_fault"] !== undefined) {
      const fgf = validateFuzzGcFault(dIn["fuzz_gc_fault"], "defaults.fuzz_gc_fault", errors);
      if (fgf !== undefined) defaults.fuzz_gc_fault = fgf;
    }
    if (dIn["fuzz_gc_fault_n"] !== undefined) {
      const fgfn = validateFuzzGcFaultN(dIn["fuzz_gc_fault_n"], "defaults.fuzz_gc_fault_n", errors);
      if (fgfn !== undefined) defaults.fuzz_gc_fault_n = fgfn;
    }
    if (dIn["accept_cli"] !== undefined) {
      if (typeof dIn["accept_cli"] !== "string" || !DESIGN_ACCEPT_CLIS.includes(dIn["accept_cli"])) {
        errors.push('defaults.accept_cli 必须为 "claude" | "agy"，实得 ' + JSON.stringify(dIn["accept_cli"]));
      } else defaults.accept_cli = dIn["accept_cli"] as "claude" | "agy";
    }
    if (dIn["accept_agent_id"] !== undefined) {
      if (typeof dIn["accept_agent_id"] !== "string" || dIn["accept_agent_id"].trim() === "") errors.push("defaults.accept_agent_id 必须是非空字符串");
      else defaults.accept_agent_id = dIn["accept_agent_id"].trim();
    } else if (defaults.accept_cli === "agy") {
      defaults.accept_agent_id = "agy-acceptance";
    }
    if (!isStd) {
      if (dIn["impl_cli"] !== undefined && dIn["impl_cli"] !== "agy") errors.push('defaults.impl_cli V1 只能是 "agy"');
    } else {
      if (dIn["impl_cli"] !== undefined) {
        if (typeof dIn["impl_cli"] !== "string" || !(AGENT_CLIS as readonly string[]).includes(dIn["impl_cli"])) {
          errors.push("defaults.impl_cli 必须为 " + AGENT_CLIS.join(" | ") + "，实得 " + JSON.stringify(dIn["impl_cli"]));
        } else defaults.impl_cli = dIn["impl_cli"] as AgentCli;
      }
      if (dIn["blueprint_mode"] !== undefined) {
        if (typeof dIn["blueprint_mode"] !== "string" || !(BLUEPRINT_MODES as readonly string[]).includes(dIn["blueprint_mode"])) {
          errors.push('defaults.blueprint_mode 必须为 "frozen" | "design"，实得 ' + JSON.stringify(dIn["blueprint_mode"]));
        } else defaults.blueprint_mode = dIn["blueprint_mode"] as BlueprintMode;
      }
      if (dIn["design_cli"] !== undefined) {
        if (typeof dIn["design_cli"] !== "string" || !DESIGN_ACCEPT_CLIS.includes(dIn["design_cli"])) {
          errors.push('defaults.design_cli 必须为 "agy" | "claude"，实得 ' + JSON.stringify(dIn["design_cli"]));
        } else defaults.design_cli = dIn["design_cli"] as "agy" | "claude";
      }
      if (dIn["design_agent_id"] !== undefined) {
        if (typeof dIn["design_agent_id"] !== "string" || dIn["design_agent_id"].trim() === "") errors.push("defaults.design_agent_id 必须是非空字符串");
        else defaults.design_agent_id = dIn["design_agent_id"].trim();
      }
      if (dIn["design_model"] !== undefined) {
        if (typeof dIn["design_model"] !== "string" || dIn["design_model"].trim() === "") errors.push("defaults.design_model 必须是非空字符串");
        else defaults.design_model = dIn["design_model"].trim();
      }
      if (dIn["design_effort"] !== undefined) {
        if (typeof dIn["design_effort"] !== "string" || !(EFFORT_LEVELS as readonly string[]).includes(dIn["design_effort"])) {
          errors.push("defaults.design_effort 必须为 " + EFFORT_LEVELS.join(" | ") + "，实得 " + JSON.stringify(dIn["design_effort"]));
        } else defaults.design_effort = dIn["design_effort"] as EffortLevel;
      }
      if (dIn["design_timeout_sec"] !== undefined) {
        const dt = dIn["design_timeout_sec"];
        if (typeof dt !== "number" || !Number.isFinite(dt) || dt < 0) errors.push("defaults.design_timeout_sec 必须是非负数字");
        else defaults.design_timeout_sec = dt;
      }
      if (dIn["prefix_tier"] !== undefined) {
        if (typeof dIn["prefix_tier"] !== "string" || !(SKILL_PREFIX_TIERS as readonly string[]).includes(dIn["prefix_tier"])) {
          errors.push("defaults.prefix_tier 必须为 " + SKILL_PREFIX_TIERS.join(" | ") + "，实得 " + JSON.stringify(dIn["prefix_tier"]));
        } else defaults.prefix_tier = dIn["prefix_tier"] as SkillPrefixTier;
      }
      for (const rk of ["max_compile_heal_rounds", "max_blind_heal_rounds"] as const) {
        const rv = dIn[rk];
        if (rv === undefined) continue;
        if (typeof rv !== "number" || !Number.isInteger(rv) || rv < 0) errors.push("defaults." + rk + " 必须是非负整数");
        else defaults[rk] = rv;
      }
      if (dIn["std_test_cmd"] !== undefined) {
        if (typeof dIn["std_test_cmd"] !== "string" || dIn["std_test_cmd"].trim() === "") errors.push("defaults.std_test_cmd 必须是非空字符串");
        else defaults.std_test_cmd = dIn["std_test_cmd"].trim();
      }
      if (dIn["allowed_api_hosts"] !== undefined) {
        const rawHosts = dIn["allowed_api_hosts"];
        if (!Array.isArray(rawHosts)) {
          errors.push("defaults.allowed_api_hosts 必须是主机名字符串数组");
        } else {
          const hosts: string[] = [];
          rawHosts.forEach((h, idx) => {
            if (typeof h !== "string" || h.trim() === "" || /\s|:\/\/|\//.test(h.trim())) {
              errors.push("defaults.allowed_api_hosts[" + idx + "] 必须是合法主机名（不含协议、斜杠或空白），实得 " + JSON.stringify(h));
            } else {
              const norm = h.trim().toLowerCase();
              hosts.push(norm);
              allowedHosts.add(norm);
              if (norm.startsWith("[") && norm.endsWith("]")) allowedHosts.add(norm.slice(1, -1));
            }
          });
          defaults.allowed_api_hosts = hosts;
        }
      }
      if (dIn["max_batch_cost_usd"] !== undefined) {
        const c = dIn["max_batch_cost_usd"];
        if (typeof c !== "number" || !Number.isFinite(c) || c <= 0) errors.push("defaults.max_batch_cost_usd 必须是正有限数");
        else defaults.max_batch_cost_usd = c;
      }
      if (dIn["impl_temperature"] !== undefined) {
        const tv = dIn["impl_temperature"];
        if (typeof tv !== "number" || !Number.isFinite(tv) || tv < 0 || tv > 2) errors.push("defaults.impl_temperature 必须是 [0, 2] 范围内的有限数字");
        else defaults.impl_temperature = tv;
      }
      if (dIn["impl_max_tokens"] !== undefined) {
        const mt = dIn["impl_max_tokens"];
        if (typeof mt !== "number" || !Number.isInteger(mt) || mt <= 0) errors.push("defaults.impl_max_tokens 必须是正整数");
        else defaults.impl_max_tokens = mt;
      }
      const baseUrl = validateApiBaseUrl(dIn["impl_api_base_url"], "defaults.impl_api_base_url", allowedHosts, errors);
      if (baseUrl !== undefined) defaults.impl_api_base_url = baseUrl;
      const keyEnv = validateEnvNameField(dIn["impl_api_key_env"], "defaults.impl_api_key_env", errors);
      if (keyEnv !== undefined) defaults.impl_api_key_env = keyEnv;
      const matrix = validateShadowMatrix(dIn["impl_matrix"], "defaults.impl_matrix", allowedHosts, errors);
      if (matrix !== undefined) defaults.impl_matrix = matrix;
    }
  }

  const tasksIn = raw["tasks"];
  const tasks: TaskSpec[] = [];
  if (!Array.isArray(tasksIn) || tasksIn.length === 0) errors.push("tasks 必须是非空数组");
  else {
    const seen = new Set<string>();
    tasksIn.forEach((t, i) => {
      if (!isObj(t)) { errors.push("tasks[" + i + "] 必须是对象"); return; }
      const id = t["id"];
      if (typeof id !== "string" || !TASK_ID_RE.test(id)) { errors.push("tasks[" + i + "].id 必须是任务 ID（T-YYYYMMDD-短名），实得 " + JSON.stringify(id)); return; }
      if (seen.has(id)) errors.push("任务 ID 重复：" + id);
      seen.add(id);
      if (isStd) scanPlaintextSecrets(t, id, errors);
      const hp = t["handoff_path"];
      if (typeof hp !== "string" || hp === "") errors.push(id + "：handoff_path 必填（V1 要求先有交接单再启动）");
      const deps = t["depends_on"] ?? [];
      if (!Array.isArray(deps) || !deps.every((d) => typeof d === "string")) errors.push(id + "：depends_on 必须是任务 ID 数组");
      const spec: TaskSpec = {
        id,
        title: typeof t["title"] === "string" ? t["title"] : id,
        handoff_path: typeof hp === "string" ? hp : "",
        step0_required: t["step0_required"] === true,
        depends_on: Array.isArray(deps) ? (deps as string[]) : [],
      };
      if (typeof t["probes_script"] === "string") spec.probes_script = t["probes_script"];
      if (typeof t["worker"] === "string") spec.worker = t["worker"];
      if (isStd) {
        const tm = validateTargetModule(t["target_module"], id, errors);
        if (tm !== undefined) spec.target_module = tm;
        if (t["blueprint_mode"] !== undefined) {
          if (typeof t["blueprint_mode"] !== "string" || !(BLUEPRINT_MODES as readonly string[]).includes(t["blueprint_mode"])) {
            errors.push(id + '.blueprint_mode 必须为 "frozen" | "design"，实得 ' + JSON.stringify(t["blueprint_mode"]));
          } else spec.blueprint_mode = t["blueprint_mode"] as BlueprintMode;
        }
        if (t["confirm_blueprint"] !== undefined) {
          if (typeof t["confirm_blueprint"] !== "boolean") errors.push(id + ".confirm_blueprint 必须是布尔值");
          else spec.confirm_blueprint = t["confirm_blueprint"];
        }
        if (t["std_test_cmd"] !== undefined) {
          if (typeof t["std_test_cmd"] !== "string" || t["std_test_cmd"].trim() === "") errors.push(id + ".std_test_cmd 必须是非空字符串");
          else spec.std_test_cmd = t["std_test_cmd"].trim();
        }
        if (t["design_cli"] !== undefined) {
          if (typeof t["design_cli"] !== "string" || !DESIGN_ACCEPT_CLIS.includes(t["design_cli"])) {
            errors.push(id + '.design_cli 必须为 "agy" | "claude"，实得 ' + JSON.stringify(t["design_cli"]));
          } else spec.design_cli = t["design_cli"] as "agy" | "claude";
        }
        if (t["design_agent_id"] !== undefined) {
          if (typeof t["design_agent_id"] !== "string" || t["design_agent_id"].trim() === "") errors.push(id + ".design_agent_id 必须是非空字符串");
          else spec.design_agent_id = t["design_agent_id"].trim();
        }
        if (t["design_model"] !== undefined) {
          if (typeof t["design_model"] !== "string" || t["design_model"].trim() === "") errors.push(id + ".design_model 必须是非空字符串");
          else spec.design_model = t["design_model"].trim();
        }
        if (t["design_effort"] !== undefined) {
          if (typeof t["design_effort"] !== "string" || !(EFFORT_LEVELS as readonly string[]).includes(t["design_effort"])) {
            errors.push(id + ".design_effort 必须为 " + EFFORT_LEVELS.join(" | ") + "，实得 " + JSON.stringify(t["design_effort"]));
          } else spec.design_effort = t["design_effort"] as EffortLevel;
        }
        if (t["prefix_tier"] !== undefined) {
          if (typeof t["prefix_tier"] !== "string" || !(SKILL_PREFIX_TIERS as readonly string[]).includes(t["prefix_tier"])) {
            errors.push(id + ".prefix_tier 必须为 " + SKILL_PREFIX_TIERS.join(" | ") + "，实得 " + JSON.stringify(t["prefix_tier"]));
          } else spec.prefix_tier = t["prefix_tier"] as SkillPrefixTier;
        }
        const tUrl = validateApiBaseUrl(t["impl_api_base_url"], id + ".impl_api_base_url", allowedHosts, errors);
        if (tUrl !== undefined) spec.impl_api_base_url = tUrl;
        const tKeyEnv = validateEnvNameField(t["impl_api_key_env"], id + ".impl_api_key_env", errors);
        if (tKeyEnv !== undefined) spec.impl_api_key_env = tKeyEnv;
        const tMatrix = validateShadowMatrix(t["impl_matrix"], id + ".impl_matrix", allowedHosts, errors);
        if (tMatrix !== undefined) spec.impl_matrix = tMatrix;
      }
      if (isObj(t["override"])) {
        const ov = t["override"];
        for (const mk of ["impl_model", "accept_model"] as const) {
          if (ov[mk] !== undefined && (typeof ov[mk] !== "string" || (ov[mk] as string).trim() === "")) {
            errors.push(id + ".override." + mk + " 必须是非空字符串");
          }
        }
        for (const ek of ["impl_effort", "accept_effort"] as const) {
          if (ov[ek] !== undefined && (typeof ov[ek] !== "string" || !(EFFORT_LEVELS as readonly string[]).includes(ov[ek] as string))) {
            errors.push(id + ".override." + ek + " 必须为 " + EFFORT_LEVELS.join(" | ") + "，实得 " + JSON.stringify(ov[ek]));
          }
        }
        if (ov["skip_regress"] !== undefined && typeof ov["skip_regress"] !== "boolean") errors.push(id + ".override.skip_regress 必须是布尔值");
        const ovRo = ov["regress_only"] === undefined
          ? undefined
          : validateRegressOnly(ov["regress_only"], id + ".override.regress_only", errors);
        const effSkip = typeof ov["skip_regress"] === "boolean" ? ov["skip_regress"] : defaults.skip_regress === true;
        const effOnly = ovRo !== undefined ? ovRo : defaults.regress_only;
        if (effSkip && effOnly !== undefined) {
          errors.push(id + "：skip_regress 与 regress_only 互斥，不得同时生效");
        }
        const ovRap = ov["regress_affecting_paths"] === undefined
          ? undefined
          : validateRegressAffectingPaths(ov["regress_affecting_paths"], id + ".override.regress_affecting_paths", errors);
        if (ov["fuzz_gc_fault"] !== undefined) validateFuzzGcFault(ov["fuzz_gc_fault"], id + ".override.fuzz_gc_fault", errors);
        if (ov["fuzz_gc_fault_n"] !== undefined) validateFuzzGcFaultN(ov["fuzz_gc_fault_n"], id + ".override.fuzz_gc_fault_n", errors);
        if (ov["accept_cli"] !== undefined && (typeof ov["accept_cli"] !== "string" || !DESIGN_ACCEPT_CLIS.includes(ov["accept_cli"]))) {
          errors.push(id + '.override.accept_cli 必须为 "claude" | "agy"，实得 ' + JSON.stringify(ov["accept_cli"]));
        }
        if (ov["accept_agent_id"] !== undefined && (typeof ov["accept_agent_id"] !== "string" || ov["accept_agent_id"].trim() === "")) {
          errors.push(id + ".override.accept_agent_id 必须是非空字符串");
        }
        if (isStd) {
          if (ov["blueprint_mode"] !== undefined && (typeof ov["blueprint_mode"] !== "string" || !(BLUEPRINT_MODES as readonly string[]).includes(ov["blueprint_mode"]))) {
            errors.push(id + '.override.blueprint_mode 必须为 "frozen" | "design"，实得 ' + JSON.stringify(ov["blueprint_mode"]));
          }
          if (ov["impl_cli"] !== undefined && (typeof ov["impl_cli"] !== "string" || !(AGENT_CLIS as readonly string[]).includes(ov["impl_cli"]))) {
            errors.push(id + ".override.impl_cli 必须为 " + AGENT_CLIS.join(" | ") + "，实得 " + JSON.stringify(ov["impl_cli"]));
          }
          if (ov["design_cli"] !== undefined && (typeof ov["design_cli"] !== "string" || !DESIGN_ACCEPT_CLIS.includes(ov["design_cli"]))) {
            errors.push(id + '.override.design_cli 必须为 "agy" | "claude"，实得 ' + JSON.stringify(ov["design_cli"]));
          }
          for (const sk of ["design_agent_id", "design_model", "std_test_cmd"] as const) {
            if (ov[sk] !== undefined && (typeof ov[sk] !== "string" || (ov[sk] as string).trim() === "")) {
              errors.push(id + ".override." + sk + " 必须是非空字符串");
            }
          }
          if (ov["design_effort"] !== undefined && (typeof ov["design_effort"] !== "string" || !(EFFORT_LEVELS as readonly string[]).includes(ov["design_effort"]))) {
            errors.push(id + ".override.design_effort 必须为 " + EFFORT_LEVELS.join(" | ") + "，实得 " + JSON.stringify(ov["design_effort"]));
          }
          if (ov["design_timeout_sec"] !== undefined && (typeof ov["design_timeout_sec"] !== "number" || !Number.isFinite(ov["design_timeout_sec"]) || ov["design_timeout_sec"] < 0)) {
            errors.push(id + ".override.design_timeout_sec 必须是非负数字");
          }
          if (ov["prefix_tier"] !== undefined && (typeof ov["prefix_tier"] !== "string" || !(SKILL_PREFIX_TIERS as readonly string[]).includes(ov["prefix_tier"]))) {
            errors.push(id + ".override.prefix_tier 必须为 " + SKILL_PREFIX_TIERS.join(" | ") + "，实得 " + JSON.stringify(ov["prefix_tier"]));
          }
          for (const rk of ["max_compile_heal_rounds", "max_blind_heal_rounds"] as const) {
            if (ov[rk] !== undefined && (typeof ov[rk] !== "number" || !Number.isInteger(ov[rk]) || (ov[rk] as number) < 0)) {
              errors.push(id + ".override." + rk + " 必须是非负整数");
            }
          }
          if (ov["max_batch_cost_usd"] !== undefined && (typeof ov["max_batch_cost_usd"] !== "number" || !Number.isFinite(ov["max_batch_cost_usd"]) || ov["max_batch_cost_usd"] <= 0)) {
            errors.push(id + ".override.max_batch_cost_usd 必须是正有限数");
          }
          if (ov["impl_temperature"] !== undefined && (typeof ov["impl_temperature"] !== "number" || !Number.isFinite(ov["impl_temperature"]) || ov["impl_temperature"] < 0 || ov["impl_temperature"] > 2)) {
            errors.push(id + ".override.impl_temperature 必须是 [0, 2] 范围内的有限数字");
          }
          if (ov["impl_max_tokens"] !== undefined && (typeof ov["impl_max_tokens"] !== "number" || !Number.isInteger(ov["impl_max_tokens"]) || ov["impl_max_tokens"] <= 0)) {
            errors.push(id + ".override.impl_max_tokens 必须是正整数");
          }
          validateApiBaseUrl(ov["impl_api_base_url"], id + ".override.impl_api_base_url", allowedHosts, errors);
          validateEnvNameField(ov["impl_api_key_env"], id + ".override.impl_api_key_env", errors);
          validateShadowMatrix(ov["impl_matrix"], id + ".override.impl_matrix", allowedHosts, errors);
        }
        spec.override = {
          ...(ov as Partial<BatchDefaults>),
          ...(ovRap === undefined ? {} : { regress_affecting_paths: ovRap }),
          ...(ovRo === undefined ? {} : { regress_only: ovRo }),
        };
      }
      tasks.push(spec);
    });
    const index = new Map(tasks.map((t, i) => [t.id, i]));
    for (const t of tasks) {
      for (const d of t.depends_on) {
        if (!index.has(d)) errors.push(t.id + "：depends_on 引用了批内不存在的任务 " + d);
        else if (d === t.id) errors.push(t.id + "：依赖了自己");
        else if (index.get(d)! > index.get(t.id)!) errors.push(t.id + "：依赖的 " + d + " 排在它后面（V1 串行，须按依赖序排列）");
      }
    }
    // 依赖环（含跨序引用造成的环）
    const color = new Map<string, number>();
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const visit = (id: string, path: string[]): void => {
      const c = color.get(id) ?? 0;
      if (c === 2) return;
      if (c === 1) { errors.push("依赖环：" + [...path.slice(path.indexOf(id)), id].join(" → ")); return; }
      color.set(id, 1);
      for (const d of byId.get(id)?.depends_on ?? []) if (byId.has(d)) visit(d, [...path, id]);
      color.set(id, 2);
    };
    for (const t of tasks) visit(t.id, []);
  }
  if (errors.length > 0) return { errors };
  const spec: BatchSpec = {
    batch_id: batchId as string,
    workflow,
    base_branch: base as string,
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: typeof autoMerge === "boolean" ? autoMerge : true,
    auto_push_develop: false,
    defaults,
    tasks,
  };
  return { errors, spec };
}

/** 任务的生效参数：defaults 被任务级字段与 override 逐项覆盖 */
export function effectiveDefaults(spec: BatchSpec, task: TaskSpec): BatchDefaults {
  const taskLevel: Partial<BatchDefaults> = {};
  if (task.blueprint_mode !== undefined) taskLevel.blueprint_mode = task.blueprint_mode;
  if (task.std_test_cmd !== undefined) taskLevel.std_test_cmd = task.std_test_cmd;
  if (task.design_cli !== undefined) taskLevel.design_cli = task.design_cli;
  if (task.design_agent_id !== undefined) taskLevel.design_agent_id = task.design_agent_id;
  if (task.design_model !== undefined) taskLevel.design_model = task.design_model;
  if (task.design_effort !== undefined) taskLevel.design_effort = task.design_effort;
  if (task.prefix_tier !== undefined) taskLevel.prefix_tier = task.prefix_tier;
  if (task.impl_api_base_url !== undefined) taskLevel.impl_api_base_url = task.impl_api_base_url;
  if (task.impl_api_key_env !== undefined) taskLevel.impl_api_key_env = task.impl_api_key_env;
  if (task.impl_matrix !== undefined) taskLevel.impl_matrix = task.impl_matrix;
  const merged: BatchDefaults = { ...spec.defaults, ...taskLevel, ...(task.override ?? {}) };
  if (task.override?.accept_cli !== undefined && task.override.accept_agent_id === undefined) {
    if (merged.accept_cli === "agy" && merged.accept_agent_id === "claude-acceptance") merged.accept_agent_id = "agy-acceptance";
    else if (merged.accept_cli === "claude" && merged.accept_agent_id === "agy-acceptance") merged.accept_agent_id = "claude-acceptance";
  }
  return merged;
}

/** 任务生效的 std_factory 蓝图模式（单一真值源：task.override > task > batch.defaults > "design"） */
export function effectiveBlueprintMode(spec: BatchSpec, task: TaskSpec): BlueprintMode {
  if (spec.workflow !== "std_factory") return DEFAULT_STD_BLUEPRINT_MODE;
  return effectiveDefaults(spec, task).blueprint_mode ?? DEFAULT_STD_BLUEPRINT_MODE;
}

const MODEL_EFFORT_SUFFIX_RE = /^(.+)-(low|medium|high|xhigh|max)$/i;
const CLAUDE_SHORT_VER_RE = /^(opus|sonnet|haiku)-(\d+)[.-](\d+)$/i;

/**
 * 解析模型与推理强度：允许在 batch.json 中直接合写（如 gemini-4-neon-high、opus-high、opus-5.5-high、claude-opus-5-5-high），
 * 也完全兼容分开写 model + effort。
 * - agy / openai-chat：去首尾空白后原样保留 model 与可选小写 effort。
 * - claude 原生 CLI 将 --model 与 --effort 拆开：若 model 末尾带 -(low|medium|high|xhigh|max)，自动拆成 base + effort，
 *   并将 opus-5.5 / sonnet-5.5 规范为 claude-opus-5-5 / claude-sonnet-5-5。
 */
export function resolveModelEffort(cli: AgentCli, model?: string, explicitEffort?: string): { model?: string; effort?: string } {
  const m = model?.trim();
  const e = explicitEffort?.trim().toLowerCase();
  const hasM = m !== undefined && m !== "";
  const hasE = e !== undefined && e !== "";
  if (cli === "agy" || cli === "openai-chat") {
    return { ...(hasM ? { model: m } : {}), ...(hasE ? { effort: e } : {}) };
  }
  if (!hasM) return hasE ? { effort: e } : {};
  const match = MODEL_EFFORT_SUFFIX_RE.exec(m);
  let base = m;
  let inferredEffort: string | undefined;
  if (match !== null) {
    base = match[1]!;
    inferredEffort = match[2]!.toLowerCase();
  }
  const verMatch = CLAUDE_SHORT_VER_RE.exec(base);
  if (verMatch !== null) base = "claude-" + verMatch[1]!.toLowerCase() + "-" + verMatch[2]! + "-" + verMatch[3]!;
  const eff = hasE ? e : inferredEffort;
  return { model: base, ...(eff === undefined ? {} : { effort: eff }) };
}

/**
 * 报告与通知卡片里统一使用合写格式（如 gemini-4-neon-high、opus-high、claude-opus-5-5-high），避免重复后缀或 " / " 拆写。
 */
export function formatModelSpec(model?: string, effort?: string): string | undefined {
  const m = model?.trim();
  const e = effort?.trim().toLowerCase();
  const hasM = m !== undefined && m !== "";
  const hasE = e !== undefined && e !== "";
  if (!hasM) return hasE ? e : undefined;
  if (!hasE) return m;
  const match = MODEL_EFFORT_SUFFIX_RE.exec(m);
  if (match !== null) return match[2]!.toLowerCase() === e ? m : match[1]! + "-" + e;
  return m + "-" + e;
}

// ---------------------------------------------------------------------------
// 运行态
// ---------------------------------------------------------------------------

export interface StepRecord {
  readonly at: string;
  readonly commit?: string;
  readonly note?: string;
}

export interface HistoryEntry {
  readonly at: string;
  readonly from: TaskState | null;
  readonly to: TaskState;
  readonly note: string;
}

export interface DecisionOption {
  key: string;
  label: string;
  pros_cons: string;
  /** resume 续跑（默认）；hold 只记录、保持暂停；abort 终止任务 */
  action?: "resume" | "hold" | "abort";
  /** 选项级目标恢复阶段（resume 时优先于 block.resume，例如验收挂起后“直接收尾”选项指向 ACCEPTING） */
  resume?: TaskState;
}

export interface DecisionRecord {
  readonly choice: string;
  readonly note: string;
  readonly actor: string;
  readonly at: string;
  readonly action: "resume" | "hold" | "abort";
}

export interface BlockInfo {
  gate_type: GateType;
  red: boolean;
  title: string;
  background: string;
  evidence: string;
  options: DecisionOption[];
  /** 恢复时回到的状态 */
  resume: TaskState;
  /** 决策单序号 k（decisions/<TaskID>_Q<k>.md） */
  question: number;
  /** 决策单相对路径（相对其所在根：任务 worktree，或 .orchestrator/pending 兜底） */
  decisionFile: string;
  decision?: DecisionRecord;
  /** 挂起时所处阶段（决定拍板续跑是否算新的一轮返工；旧缓存缺省时按 history 回推） */
  raisedIn?: TaskState;
  /** 回到 PENDING 时不视为“用户已放行开工”（不置 prestartApproved），二级分支预检照常执行 */
  keepPrestartChecks?: boolean;
}

export interface IssueRecord {
  readonly at: string;
  readonly stage: TaskState;
  readonly kind: string;
  readonly text: string;
}

export interface DecisionLogEntry {
  readonly question: number;
  readonly gate_type: GateType;
  readonly title: string;
  readonly file: string;
  status: "待拍板" | "已拍板";
  choice?: string;
  /** 所选选项的标签（applyDecision 写入；旧状态缓存与 retry / 自动作结没有该字段） */
  choiceLabel?: string;
  note?: string;
}

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  total_tokens: number;
}

export interface AgentTelemetry {
  cli?: AgentCli;
  model?: string;
  usage?: TokenUsage;
  costUsd?: number;
  numTurns?: number;
}

export interface SessionSnapshot {
  cli: AgentCli;
  usage: TokenUsage;
  costUsd: number;
}

export interface UsageAggregate {
  usage: TokenUsage;
  costUsd: number;
  calls: number;
  turns: number;
}

export interface StepLogEntry {
  readonly at: string;
  readonly stage: TaskState | "DECIDE" | "RETRY";
  readonly title: string;
  readonly actor: string;
  readonly model?: string;
  readonly effort?: string;
  readonly agentMs: number;
  readonly testMs: number;
  readonly humanNote: string;
  readonly commit?: string;
  readonly links: string[];
  /** 可选：个别产出链接的简短补充说明（如探针目录折叠后的总文件数） */
  readonly linkNotes?: Record<string, string>;
  readonly usageDelta?: TokenUsage;
  readonly turns?: number;
  readonly costUsdDelta?: number;
}

export interface TaskRunState {
  id: string;
  state: TaskState;
  branch: string | null;
  worktreePath: string | null;
  lastCommit: string | null;
  reworkCount: number;
  preflightRetries: number;
  step0Fixes: number;
  /**
   * 主控 fuzz 缺陷经基线重放全部判为基线既有、因而未退回返工的次数（A-gate，T-20261127-orch-fuzz-baseline-replay）。
   * 只增；与 reworkCount 解耦，不参与 decideAutoRework() 额度计算（铁律 7：reworkCount 永不事后减回）
   */
  baselineTriageRounds?: number;
  /** 正在等待 Agent 额度恢复（status 显示；拿到回执后清掉；T-20261202-orch-rate-limit-wait） */
  rateLimitWait?: { cli: string; until: string; message: string; waits: number };
  implSessionId?: string;
  reviewSessionId?: string;
  acceptSessionId?: string;
  /** 下次实施调用要带的补充（返工清单、预检失败尾部、用户决策说明） */
  pendingNotes: string[];
  block: BlockInfo | null;
  steps: Record<string, StepRecord>;
  history: HistoryEntry[];
  /** 主控实测的事实（门禁摘要、种子等），写进 runs/ 与 plan.md */
  measurements: Record<string, string>;
  issues: IssueRecord[];
  decisionLog: DecisionLogEntry[];
  /** 任务告知 / 需留意事项（新台账、顺手同源修复、覆盖面提醒等业务/技术事实，不含流程摩擦） */
  unexpected: string[];
  /** 流程摩擦（仅限规则/SOP/交接单模板/提示词/编排器/工具本身的问题，与 unexpected 独立存储展示） */
  frictions?: string[];
  fuzzSeed?: number;
  /** 按 sessionId 保存的上次原始遥测快照（防 --conversation / --resume 重复累加） */
  sessionSnapshots?: Record<string, SessionSnapshot>;
  /** 各 CLI 累计去重 Token 与费用 */
  usageTotals?: Partial<Record<AgentCli, UsageAggregate>>;
  /** 精确墙钟耗时累计（毫秒）：Agent 调用耗时 / 回归与门禁测试耗时 */
  agentMsTotal?: number;
  testMsTotal?: number;
  /** 结构化步骤账单（plan.md 附 2 / 附 3、runs/、status、飞书卡片共用真值源） */
  stepLogs?: StepLogEntry[];
  /** 已收口为 MERGED、但批次 plan.md 尚未同步到基准分支（worktree 已清理，无处提交）；批次全部结束后由 status 在本地基准分支补提交 */
  planSyncPending?: boolean;
  /** 开工预检已被用户人工拍板放行（避免 resume 回 PENDING 后再次触发预检循环） */
  prestartApproved?: boolean;
  /** 本阶段首次进入时的分支 HEAD（用于跨超时/重试续跑时识别该阶段已产生的真实实施提交，防二次熔断） */
  stageStartHead?: string;
  stageStartStage?: TaskState;
  /** 上一轮进入正式验收时的提交哈希（复核轮生成相对上轮的增量改动摘要，且零代码改动直达收尾时复用全绿事实） */
  lastAcceptedTip?: string;
  /**
   * 本轮验收现场（T-20261126-orch-acceptance-self-commit / T-20261126-orch-accept-merge-develop）：
   * 验收 worktree 起点、分支、路径；若本轮处于“验收前解冲突”模式，mergeTarget 记待合并的基准提交 sha、mergeConflictFiles 记冲突文件清单；
   * 回执返回后记 receipt，收单不通过续接过一次记 retried。收单通过后清除；中断恢复或越界熔断后 retry 据此复用 worktree / 直接重新收单。
   */
  accRun?: {
    tip: string;
    branch: string;
    path: string;
    retried: boolean;
    mergeTarget?: string;
    mergeConflictFiles?: string[];
    receipt?: AgentReceipt;
    deferredHandoff?: string[];
  };
  /** 本轮验收前由验收线解完冲突并并入任务分支的合并记录（供正式验收提示词与收单校验“合并解冲突清单”章节） */
  mergeResolution?: { target: string; mergeCommit: string; files: string[]; summary: string };
  /** 上一轮主控实测事实块文本（与 lastAcceptedTip 配对） */
  lastAcceptanceFactsText?: string;
  /** 最近一轮主控实测中的绝对硬红线（regressFull 失败 / formal_check 失败 / 非基线健全性缺陷）；收单防呆用，严禁带病直接 PASS */
  lastAcceptanceHardBlockers?: string[];
  /** 最近一轮主控实测是否存在任一异常项（存在时下轮不可零代码改动复用旧事实，须重算确认） */
  lastAcceptanceHasAnomalies?: boolean;
  /**
   * 最近一次 PREFLIGHT 的 formal_check 摘要（preflight 第 9 项，连同报告里的 head 提交号；T-20261127-formal-a2-pipeline-gates）。
   * ACCEPTING 时与验收对象提交同一（或其后只有编排器 plan.md 同步提交）则直接复用，不重跑。可选字段，不升级 schema_version；
   * 旧 state 没有它照常读，格式不符的由 Store.load 删掉
   */
  lastPreflightFormal?: PreflightFormalSummary;
  /** PREFLIGHT 全量 regress 的分项结果连同实测提交（T-20261130-regress-speedup）；ACCEPTING 同一棵树时复用，只补跑 E16x 交叉校验 */
  lastPreflightRegress?: PreflightRegressSummary;
  /** PREFLIGHT 第 6 项 impact_scan 摘要（T-20261205-regress-efficiency-batch1）；ACCEPTING 同提交且 mergeBase 未变时直接复用 */
  lastPreflightImpact?: PreflightImpactSummary;
  startedAt?: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// preflight 第 9 项 formal_check 摘要（T-20261127-formal-a2-pipeline-gates）
// ---------------------------------------------------------------------------

export type FormalItemState = "pass" | "fail" | "skip";

export interface PreflightFormalSummary {
  /** preflight --json 报告的 head（40 位提交号） */
  headCommit: string;
  mode: "skip" | "lean" | "tla" | "all";
  status: FormalItemState;
  checks: { id: string; status: FormalItemState }[];
  envMissing: string[];
}

const FORMAL_MODES: readonly string[] = ["skip", "lean", "tla", "all"];
const FORMAL_STATES: readonly string[] = ["pass", "fail", "skip"];

export function isFormalItemState(v: unknown): v is FormalItemState {
  return typeof v === "string" && FORMAL_STATES.includes(v);
}

/** 逐字段校验（Store.load 读旧 state、gates 读 preflight 报告共用口径）；多余字段不影响 */
export interface PreflightRegressSummary {
  /** PREFLIGHT 跑 regress 时工作分支的 HEAD（40 位提交号） */
  headCommit: string;
  /** regress 汇总行（如“42 / 42 项通过”） */
  summary: string;
  /** 分项结果（全部通过才会落盘） */
  suites: { id: string; name: string; ok: boolean; detail: string }[];
}

export function isPreflightRegressSummary(v: unknown): v is PreflightRegressSummary {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (typeof o["headCommit"] !== "string" || !/^[0-9a-f]{40}$/.test(o["headCommit"])) return false;
  if (typeof o["summary"] !== "string") return false;
  return Array.isArray(o["suites"]) && o["suites"].length > 0 && o["suites"].every((s: unknown) => {
    const x = s as Record<string, unknown> | null;
    return x !== null && typeof x === "object" && typeof x["id"] === "string" && typeof x["name"] === "string" && x["ok"] === true && typeof x["detail"] === "string";
  });
}

export interface PreflightImpactSummary {
  /** preflight --json 报告的 head（40 位提交号） */
  headCommit: string;
  /** preflight --json 报告的 mergeBase（40 位提交号） */
  mergeBase: string;
  /** 可比文件数 */
  compared: number;
  /** 预测外变化列表（仅空数组才允许缓存复用） */
  unexpected: string[];
  /** 预测来源说明 */
  predictSource: string;
}

export function isPreflightImpactSummary(v: unknown): v is PreflightImpactSummary {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (typeof o["headCommit"] !== "string" || !/^[0-9a-f]{40}$/.test(o["headCommit"])) return false;
  if (typeof o["mergeBase"] !== "string" || !/^[0-9a-f]{40}$/.test(o["mergeBase"])) return false;
  if (typeof o["compared"] !== "number" || !Number.isInteger(o["compared"]) || o["compared"] < 0) return false;
  if (!Array.isArray(o["unexpected"]) || !o["unexpected"].every((x: unknown) => typeof x === "string")) return false;
  if (typeof o["predictSource"] !== "string") return false;
  return true;
}

export function isPreflightFormalSummary(v: unknown): v is PreflightFormalSummary {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (typeof o["headCommit"] !== "string" || !/^[0-9a-f]{40}$/.test(o["headCommit"])) return false;
  if (typeof o["mode"] !== "string" || !FORMAL_MODES.includes(o["mode"])) return false;
  if (!isFormalItemState(o["status"])) return false;
  if (!Array.isArray(o["checks"]) || !o["checks"].every((c: unknown) => typeof c === "object" && c !== null && typeof (c as Record<string, unknown>)["id"] === "string" && isFormalItemState((c as Record<string, unknown>)["status"]))) return false;
  if (!Array.isArray(o["envMissing"]) || !o["envMissing"].every((x: unknown) => typeof x === "string")) return false;
  return true;
}

export interface BatchState {
  schema_version: 1;
  batch_id: string;
  updated_at: string;
  tasks: Record<string, TaskRunState>;
}

export function newTaskState(id: string, now: string): TaskRunState {
  return {
    id, state: "PENDING", branch: null, worktreePath: null, lastCommit: null,
    reworkCount: 0, preflightRetries: 0, step0Fixes: 0, pendingNotes: [], block: null,
    steps: {}, history: [], measurements: {}, issues: [], decisionLog: [], unexpected: [], frictions: [],
    sessionSnapshots: {}, usageTotals: {}, agentMsTotal: 0, testMsTotal: 0, stepLogs: [],
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// 结构化回执（设计 §4.3）
// ---------------------------------------------------------------------------

export interface HumanGate {
  gate_type: GateType;
  background: string;
  evidence: string;
  options: { key: string; label: string; pros_cons: string; next_stage?: OptionNextStage }[];
}

/** 验收退回的返工性质（rework_assessment.kind） */
export const REWORK_KINDS = ["test_gap", "doc_fix", "local_fix", "structural", "spec_gap", "scope_change"] as const;
export type ReworkKind = (typeof REWORK_KINDS)[number];
/** 超出基础额度后仍可自动续返工的性质：补测试锁、文档 / 台账修正、根因清晰的局部修复；结构性、规范、范围类一律交用户 */
export const AUTO_REWORK_KINDS: readonly ReworkKind[] = ["test_gap", "doc_fix", "local_fix"];

/** 验收线对“本次退回能否不经用户、自动交实施线返工”的判断（verdict 为 REWORK / MINOR_FIX 时填写） */
export interface ReworkAssessment {
  auto_rework_ok: boolean;
  kind: ReworkKind;
  /** 与此前任何一轮返工是同一根因（铁律 5：同类问题连续复发须停下写结构方案） */
  same_root_cause: boolean;
  reason: string;
}

export interface AgentReceipt {
  verdict: Verdict;
  commit: string | null;
  summary: string;
  /** V1.1：2～4 句通俗大白话给项目负责人看（可选，向后兼容旧回执） */
  human_note?: string;
  step0_notes?: string[];
  metrics?: {
    regress?: string;
    fuzz_seed?: number;
    soundness_defects?: number;
    impact_scan_unexpected?: number;
  };
  unexpected_notes: string[];
  /** 流程摩擦：规则、交接单、提示词、工具或权限之间互相冲突、做不到、只能绕过或跳过的地方（每条一句：哪条规则/工具、要求什么、实际遇到什么、怎么处理的） */
  process_friction?: string[];
  rework_items?: string[];
  rework_assessment?: ReworkAssessment;
  /** std_factory 验收线回执：结构化 AI 编码摩擦条目（五向归因） */
  friction_items?: readonly FrictionItem[];
  /** std_factory 验收退回目标阶段（默认 IMPLEMENTING；蓝图契约问题可退回 DESIGNING） */
  rework_target?: "DESIGNING" | "IMPLEMENTING";
  human_gate?: HumanGate;
}

/** 传给 agy / claude 的 --json-schema（两端都传内联 JSON 字符串；同时落盘 .orchestrator/schemas/agent_receipt.schema.json 备查） */
export const AGENT_RECEIPT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "commit", "summary", "unexpected_notes"],
  properties: {
    verdict: { type: "string", enum: [...VERDICTS] },
    commit: { type: ["string", "null"] },
    summary: { type: "string" },
    human_note: { type: "string" },
    step0_notes: { type: "array", items: { type: "string" } },
    metrics: {
      type: "object",
      additionalProperties: false,
      properties: {
        regress: { type: "string" },
        fuzz_seed: { type: "number" },
        soundness_defects: { type: "number" },
        impact_scan_unexpected: { type: "number" },
      },
    },
    unexpected_notes: { type: "array", items: { type: "string" } },
    process_friction: { type: "array", items: { type: "string" } },
    rework_items: { type: "array", items: { type: "string" } },
    rework_assessment: {
      type: "object",
      additionalProperties: false,
      required: ["auto_rework_ok", "kind", "same_root_cause", "reason"],
      properties: {
        auto_rework_ok: { type: "boolean" },
        kind: { type: "string", enum: [...REWORK_KINDS] },
        same_root_cause: { type: "boolean" },
        reason: { type: "string" },
      },
    },
    friction_items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["category", "summary"],
        properties: {
          category: { type: "string", enum: [...FRICTION_CATEGORIES] },
          summary: { type: "string" },
          diag_codes: { type: "array", items: { type: "string" } },
          root_cause: { type: "string" },
          action_taken: { type: "string" },
          ledger_id: { type: "string" },
        },
      },
    },
    rework_target: { type: "string", enum: ["DESIGNING", "IMPLEMENTING"] },
    human_gate: {
      type: "object",
      additionalProperties: false,
      required: ["gate_type", "background", "evidence", "options"],
      properties: {
        gate_type: { type: "string", enum: [...GATE_TYPES] },
        background: { type: "string" },
        evidence: { type: "string" },
        options: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["key", "label", "pros_cons"],
            properties: {
              key: { type: "string" },
              label: { type: "string" },
              pros_cons: { type: "string" },
              next_stage: { type: "string", enum: [...OPTION_NEXT_STAGES] },
            },
          },
        },
      },
    },
  },
} as const;

const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === "string");

/** 校验并规整一个候选回执；errors 非空即非法（编排器一律转 BLOCKED_HUMAN / RUNTIME_ERROR） */
export function normalizeReceipt(x: unknown): { receipt?: AgentReceipt; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(x)) return { errors: ["回执不是 JSON 对象"] };
  const verdict = x["verdict"];
  if (typeof verdict !== "string" || !(VERDICTS as readonly string[]).includes(verdict)) errors.push("verdict 非法：" + JSON.stringify(verdict) + "，须为 " + VERDICTS.join(" / "));
  if (typeof x["summary"] !== "string") errors.push("summary 必须是字符串");
  if (x["human_note"] !== undefined && typeof x["human_note"] !== "string") errors.push("human_note 必须是字符串");
  const commit = x["commit"] ?? null;
  if (commit !== null && typeof commit !== "string") errors.push("commit 必须是字符串或 null");
  const notes = x["unexpected_notes"] ?? [];
  if (!isStrArr(notes)) errors.push("unexpected_notes 必须是字符串数组");
  for (const k of ["step0_notes", "rework_items", "process_friction"] as const) {
    if (x[k] !== undefined && !isStrArr(x[k])) errors.push(k + " 必须是字符串数组");
  }
  const m = x["metrics"];
  if (m !== undefined) {
    if (!isObj(m)) errors.push("metrics 必须是对象");
    else {
      if (m["regress"] !== undefined && typeof m["regress"] !== "string") errors.push("metrics.regress 必须是字符串");
      for (const k of ["fuzz_seed", "soundness_defects", "impact_scan_unexpected"]) {
        if (m[k] !== undefined && (typeof m[k] !== "number" || !Number.isFinite(m[k]))) errors.push("metrics." + k + " 必须是数字");
      }
    }
  }
  let assessment: ReworkAssessment | undefined;
  const ra = x["rework_assessment"];
  if (ra !== undefined) {
    if (!isObj(ra) || typeof ra["auto_rework_ok"] !== "boolean" || typeof ra["same_root_cause"] !== "boolean" || typeof ra["reason"] !== "string" ||
      typeof ra["kind"] !== "string" || !(REWORK_KINDS as readonly string[]).includes(ra["kind"])) {
      errors.push("rework_assessment 须含 auto_rework_ok（布尔）、kind（" + REWORK_KINDS.join(" / ") + "）、same_root_cause（布尔）、reason（字符串）");
    } else {
      assessment = { auto_rework_ok: ra["auto_rework_ok"], kind: ra["kind"] as ReworkKind, same_root_cause: ra["same_root_cause"], reason: ra["reason"] };
    }
  }
  let frictionItems: FrictionItem[] | undefined;
  const fi = x["friction_items"];
  if (fi !== undefined) {
    if (!Array.isArray(fi)) {
      errors.push("friction_items 必须是 FrictionItem 数组");
    } else {
      const parsedItems: FrictionItem[] = [];
      fi.forEach((item, idx) => {
        if (!isObj(item) || typeof item["category"] !== "string" || !(FRICTION_CATEGORIES as readonly string[]).includes(item["category"]) || typeof item["summary"] !== "string") {
          errors.push("friction_items[" + idx + "] 须含 category（" + FRICTION_CATEGORIES.join(" / ") + "）与 summary（字符串）");
          return;
        }
        if (item["diag_codes"] !== undefined && !isStrArr(item["diag_codes"])) {
          errors.push("friction_items[" + idx + "].diag_codes 必须是字符串数组");
          return;
        }
        for (const sk of ["root_cause", "action_taken", "ledger_id"] as const) {
          if (item[sk] !== undefined && typeof item[sk] !== "string") {
            errors.push("friction_items[" + idx + "]." + sk + " 必须是字符串");
            return;
          }
        }
        parsedItems.push({
          category: item["category"] as FrictionCategory,
          summary: item["summary"],
          ...(item["diag_codes"] === undefined ? {} : { diag_codes: item["diag_codes"] as string[] }),
          ...(item["root_cause"] === undefined ? {} : { root_cause: item["root_cause"] as string }),
          ...(item["action_taken"] === undefined ? {} : { action_taken: item["action_taken"] as string }),
          ...(item["ledger_id"] === undefined ? {} : { ledger_id: item["ledger_id"] as string }),
        });
      });
      frictionItems = parsedItems;
    }
  }
  let reworkTarget: "DESIGNING" | "IMPLEMENTING" | undefined;
  const rt = x["rework_target"];
  if (rt !== undefined) {
    if (rt !== "DESIGNING" && rt !== "IMPLEMENTING") {
      errors.push('rework_target 须为 "DESIGNING" | "IMPLEMENTING"，实得 ' + JSON.stringify(rt));
    } else {
      reworkTarget = rt;
    }
  }
  let humanGate: HumanGate | undefined;
  if (verdict === "NEED_HUMAN" || x["human_gate"] !== undefined) {
    const g = x["human_gate"];
    if (!isObj(g)) { if (verdict === "NEED_HUMAN") errors.push("verdict 为 NEED_HUMAN 时 human_gate 必填"); }
    else {
      const gt = g["gate_type"];
      const opts = g["options"];
      if (typeof gt !== "string" || !(GATE_TYPES as readonly string[]).includes(gt)) errors.push("human_gate.gate_type 非法：" + JSON.stringify(gt));
      if (typeof g["background"] !== "string" || typeof g["evidence"] !== "string") errors.push("human_gate.background / evidence 必须是字符串");
      const validOpt = (o: unknown): boolean =>
        isObj(o) &&
        typeof o["key"] === "string" &&
        typeof o["label"] === "string" &&
        typeof o["pros_cons"] === "string" &&
        (o["next_stage"] === undefined || (typeof o["next_stage"] === "string" && (OPTION_NEXT_STAGES as readonly string[]).includes(o["next_stage"])));
      if (!Array.isArray(opts) || opts.length === 0 || !opts.every(validOpt)) {
        errors.push("human_gate.options 必须是非空数组，每项含 key / label / pros_cons（可选 next_stage 须为 " + OPTION_NEXT_STAGES.join(" / ") + "）");
      } else if (errors.length === 0) {
        humanGate = {
          gate_type: gt as GateType,
          background: g["background"] as string,
          evidence: g["evidence"] as string,
          options: opts.map((o) => {
            const r = o as Record<string, unknown>;
            return {
              key: r["key"] as string,
              label: r["label"] as string,
              pros_cons: r["pros_cons"] as string,
              ...(typeof r["next_stage"] === "string" ? { next_stage: r["next_stage"] as OptionNextStage } : {}),
            };
          }),
        };
      }
    }
  }
  if (errors.length > 0) return { errors };
  const receipt: AgentReceipt = { verdict: verdict as Verdict, commit: commit as string | null, summary: x["summary"] as string, unexpected_notes: notes as string[] };
  if (typeof x["human_note"] === "string") receipt.human_note = x["human_note"];
  if (x["step0_notes"] !== undefined) receipt.step0_notes = x["step0_notes"] as string[];
  if (x["rework_items"] !== undefined) receipt.rework_items = x["rework_items"] as string[];
  if (x["process_friction"] !== undefined) receipt.process_friction = (x["process_friction"] as string[]).filter((s) => s.trim() !== "");
  if (m !== undefined) receipt.metrics = m as NonNullable<AgentReceipt["metrics"]>;
  if (assessment !== undefined) receipt.rework_assessment = assessment;
  if (frictionItems !== undefined) receipt.friction_items = frictionItems;
  if (reworkTarget !== undefined) receipt.rework_target = reworkTarget;
  if (humanGate !== undefined) receipt.human_gate = humanGate;
  return { receipt, errors };
}

// ---------------------------------------------------------------------------
// WorkerRunner（设计 §4.4）
// ---------------------------------------------------------------------------

export interface TimeoutControlAction {
  action: "extend" | "kill";
  extendSec?: number;
  at?: string;
}

export interface RunAgentOpts {
  cli: AgentCli;
  cwd: string;
  prompt: string;
  /** 回执 schema 文件路径（备查；调用时仍传内联 JSON 字符串） */
  schemaPath: string;
  sessionId?: string;
  model?: string;
  effort?: string;
  allowedTools?: string;
  /** 透传给 claude --permission-mode（导出副本默认 bypassPermissions，只读预检/第 0 步核对用 dontAsk） */
  permissionMode?: "dontAsk" | "bypassPermissions";
  /** 额外授予只读访问的目录（透传给 claude --add-dir，如 merge-base 基线导出副本） */
  addDirs?: readonly string[];
  /** 子进程额外环境变量（叠加在执行器环境之上；验收 worktree 用它只为该子进程启用仓库钩子） */
  env?: Record<string, string>;
  timeoutSec: number;
  /** 软超时宽限秒数（> 0 时到点先发预警回调、继续等待用户指令或任务自愈，宽限期满无操作再终止熔断） */
  timeoutGraceSec?: number;
  /** 达到软超时阈值时触发一次（用于发送飞书超时预警卡片） */
  onSoftTimeout?: (info: { elapsedSec: number; graceSec: number; pid?: number }) => void | Promise<void>;
  /** 宽限期内轮询用户指令（kill 立即熔断 / extend 延长时间） */
  pollTimeoutAction?: () => TimeoutControlAction | null;
  /** 宽限期轮询间隔毫秒（默认 2000，测试可注入更短值） */
  timeoutPollMs?: number;
  /** 日志归属：批次、任务与阶段（LocalRunner 据此建 .orchestrator/logs/<batch>/<task>/） */
  tag?: { batchId: string; taskId: string; stage: TaskState };
}

export interface RunAgentResult {
  code: number;
  sessionId?: string;
  receipt?: AgentReceipt;
  telemetry?: AgentTelemetry;
  rawLogPath: string;
  /** 超时被终止：现场（worktree、日志与会话）保留 */
  timedOut?: boolean;
  /** true 表示宽限期内由用户显式执行 timeout --kill 触发立即熔断 */
  timedOutByUser?: boolean;
  /** 回执解析 / 校验失败或进程异常的说明 */
  error?: string;
  /** Agent CLI 撞上额度上限（没有回执时才判定；T-20261202-orch-rate-limit-wait） */
  rateLimit?: { message: string; resetAt?: string };
}

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface PrepareResult {
  worktreePath: string;
  branch: string;
  /** 复用了本编排器此前建好的 worktree / 分支（断点续跑） */
  reused: boolean;
}

export interface WorkerRunner {
  readonly name: string;
  /** resume=true：state 里已有本任务分支记录，允许复用同名分支；否则同任务已有其他分支 / 活跃锁即抛 WorkspaceConflict */
  prepareWorkspace(taskId: string, baseRef: string, opts?: { resume?: boolean; batchId?: string }): Promise<PrepareResult>;
  runCommand(cwd: string, cmd: string, timeoutSec: number): Promise<CommandResult>;
  runAgent(opts: RunAgentOpts): Promise<RunAgentResult>;
  /** 导出只读验收副本，返回临时目录路径 */
  exportArchive(cwd: string, commit: string): Promise<string>;
  /** 校验白名单 /^orch\/T-/ 后推到 origin；不推 develop / master / release/*，不 --force */
  pushWorkBranch(cwd: string, branch: string): Promise<void>;
  cleanupWorkspace(worktreePath: string, branch: string): Promise<void>;
}

/** 同任务已有其他分支 / 活跃锁：转 BLOCKED_HUMAN，防重复开工 */
export class WorkspaceConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceConflict";
  }
}

// ---------------------------------------------------------------------------
// 通知
// ---------------------------------------------------------------------------

export interface LarkCard {
  msg_type: "interactive";
  card: Record<string, unknown>;
  timestamp?: string;
  sign?: string;
}

export interface LarkMessage {
  /** 用哪个 Agent 的 webhook 发（协作规范 Agent 表 lark-webhook 列） */
  agentId: string;
  kind: "decision" | "meltdown" | "done" | "start" | "handover" | "watchdog" | "timeout_warn" | "rate_limit";
  taskId: string;
  payload: LarkCard;
}

export interface Notifier {
  send(msg: LarkMessage): Promise<{ ok: boolean; error?: string }>;
}
