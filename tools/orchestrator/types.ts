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

/** 设计 §4.2 的 8 个流转态 + 终态 / 挂起态（已移除独立 MERGE_GATE，合并对齐与 --with-cli 并入 ACCEPTING） */
export const FLOW_STATES = [
  "PENDING", "PREPARE", "STEP0_IMPL", "STEP0_REVIEW", "IMPLEMENTING", "PREFLIGHT", "ACCEPTING", "READY_TO_MERGE",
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

/** 决策单选项可选的精确去向：支持同张决策单内不同选项路由到不同阶段（如直达 ACCEPTING 收尾 vs 退回 IMPLEMENTING 修改） */
export const OPTION_NEXT_STAGES = ["STEP0_IMPL", "IMPLEMENTING", "ACCEPTING", "HOLD", "ABORT"] as const;
export type OptionNextStage = (typeof OPTION_NEXT_STAGES)[number];

// ---------------------------------------------------------------------------
// 批次清单（设计 §4.1）
// ---------------------------------------------------------------------------

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export interface BatchDefaults {
  impl_cli: "agy";
  impl_agent_id: string;
  impl_model?: string;
  impl_effort?: EffortLevel;
  accept_cli: "claude";
  accept_agent_id: "claude-acceptance";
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
  /**
   * 关闭主控回归（T-20261130-skip-regress-switch，用户 2026-11-30 要求）：为 true 时 PREFLIGHT 不跑全量 regress、ACCEPTING 不跑
   * regress --full --with-cli / E16x（preflight 与 --catalog 照跑），供文档设计类任务使用；需要额外测试由验收线自行判断、在报告写明。
   * 失败关闭：任务改动里只要有一个文件不在回归中性路径内（gates.isRegressNeutralPath），开关自动失效、照常全量。可用 override 按任务设置。
   */
  skip_regress?: boolean;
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
}

export interface BatchSpec {
  batch_id: string;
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

/**
 * 校验并规整 batch.json 的内容。返回 errors（空 = 通过）与补全默认值后的 spec。
 * 运行时锁：auto_push_develop 必须恒为 false，auto_push_work_branch 必须为 true，mode 必须是 serial；
 * auto_merge_develop 默认 true（仅合入本地基准分支，绝不推送），显式传 false 时兼容旧批次停在 READY_TO_MERGE。
 * 依赖：必须引用批内存在的任务、无环，且在清单里排在被依赖任务之后（V1 严格串行，按清单顺序执行）。
 */
export function validateBatchSpec(raw: unknown): { errors: string[]; spec?: BatchSpec } {
  const errors: string[] = [];
  if (!isObj(raw)) return { errors: ["batch.json 必须是 JSON 对象"] };
  const batchId = raw["batch_id"];
  if (typeof batchId !== "string" || !BATCH_ID_RE.test(batchId)) errors.push("batch_id 必须形如 B-YYYYMMDD-短名，实得 " + JSON.stringify(batchId));
  const base = raw["base_branch"] ?? "origin/develop";
  if (typeof base !== "string" || base === "") errors.push("base_branch 必须是非空字符串");
  if ((raw["mode"] ?? "serial") !== "serial") errors.push("mode V1 只能是 serial");
  if ((raw["auto_push_work_branch"] ?? true) !== true) errors.push("auto_push_work_branch 必须为 true（只推 orch/<TaskID> 工作分支）");
  const autoMerge = raw["auto_merge_develop"] ?? true;
  if (typeof autoMerge !== "boolean") errors.push("auto_merge_develop 必须是布尔值（默认 true，仅合入本地基准分支，绝不推送）");
  if (raw["auto_push_develop"] !== false) errors.push("auto_push_develop 必须显式为 false：develop / master 的推送永远由用户执行");
  const dIn = raw["defaults"] ?? {};
  const defaults: BatchDefaults = { ...DEFAULT_DEFAULTS };
  if (!isObj(dIn)) errors.push("defaults 必须是对象");
  else {
    for (const k of ["max_preflight_retries", "max_auto_rework", "max_rework_rounds", "impl_timeout_sec", "accept_timeout_sec", "timeout_grace_sec"] as const) {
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
    if (dIn["impl_cli"] !== undefined && dIn["impl_cli"] !== "agy") errors.push('defaults.impl_cli V1 只能是 "agy"');
    if (dIn["accept_cli"] !== undefined && dIn["accept_cli"] !== "claude") errors.push('defaults.accept_cli V1 只能是 "claude"');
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
        spec.override = ov as Partial<BatchDefaults>;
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

/** 任务的生效参数：defaults 被 override 逐项覆盖 */
export function effectiveDefaults(spec: BatchSpec, task: TaskSpec): BatchDefaults {
  return { ...spec.defaults, ...(task.override ?? {}) };
}

const MODEL_EFFORT_SUFFIX_RE = /^(.+)-(low|medium|high|xhigh|max)$/i;
const CLAUDE_SHORT_VER_RE = /^(opus|sonnet|haiku)-(\d+)[.-](\d+)$/i;

/**
 * 解析模型与推理强度：允许在 batch.json 中直接合写（如 gemini-4-neon-high、opus-high、opus-5.5-high、claude-opus-5-5-high），
 * 也完全兼容分开写 model + effort。
 * - agy 原生模型名自带档位后缀（如 gemini-4-neon-high），model 原样透传；显式传入 effort 时再附 --effort。
 * - claude 原生 CLI 将 --model 与 --effort 拆开：若 model 末尾带 -(low|medium|high|xhigh|max)，自动拆成 base + effort，
 *   并将 opus-5.5 / sonnet-5.5 规范为 claude-opus-5-5 / claude-sonnet-5-5。
 */
export function resolveModelEffort(cli: AgentCli, model?: string, explicitEffort?: string): { model?: string; effort?: string } {
  const m = model?.trim();
  const e = explicitEffort?.trim().toLowerCase();
  const hasM = m !== undefined && m !== "";
  const hasE = e !== undefined && e !== "";
  if (cli === "agy") {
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
  if (humanGate !== undefined) receipt.human_gate = humanGate;
  return { receipt, errors };
}

// ---------------------------------------------------------------------------
// WorkerRunner（设计 §4.4）
// ---------------------------------------------------------------------------

export type AgentCli = "agy" | "claude";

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
  kind: "decision" | "meltdown" | "done" | "start" | "handover" | "watchdog" | "timeout_warn";
  taskId: string;
  payload: LarkCard;
}

export interface Notifier {
  send(msg: LarkMessage): Promise<{ ok: boolean; error?: string }>;
}
