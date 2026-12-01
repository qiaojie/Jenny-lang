// ============================================================================
// runtime/golden_stream —— 标准黄金事件流格式 v1（NDJSON，零原始地址 C9；设计卡 §4.6、FC-16）
//
// 职责：
//   - 冻结 schema_version: 1 的流头与 13 类封闭事件类型、固定键序与严格校验器
//   - 拒绝未知 kind、缺少/多余字段以及任何原始内存地址字段或十六进制指针值（FC-16）
//   - 提供每 Runtime 独立的 GoldenStreamRecorder（默认关闭，零常态回归开销，零模块级可变状态，E37 安全）
// 依赖边界：零 src/ 依赖、零 node:* 值导入（E43 守卫）。
// ============================================================================

export const GOLDEN_STREAM_SCHEMA_VERSION = 1 as const;

export type GoldenGcPolicy = "cyclic" | "rc_only" | "forbid";
export type GoldenBackend = "jrt" | "c99";

export interface GoldenStreamHeader {
  readonly schema_version: 1;
  readonly kind: "stream_header";
  readonly backend: GoldenBackend;
  readonly unit: string;
  readonly gc_policy: GoldenGcPolicy;
}

export type GoldenRetainReason = "copy" | "upgrade" | "ka" | "other";
export type GoldenDeadCause = "rc_zero" | "sweep";
export type GoldenWeakOp = "create" | "invalidate" | "upgrade";
export type GoldenGuardOp = "enter" | "upgrade" | "exit";
export type GoldenGuardMode = "Read" | "Reserve" | "Write";
export type GoldenShadowOp = "push" | "set" | "pop";
export type GoldenCompRootOp = "link" | "unlink";
export type GoldenCompHostKind = "stack_local" | "stack_param" | "stack_temp" | "stack_closure_env" | "handle_table";
export type GoldenSweepPhase = "begin" | "detach" | "end";
export type GoldenDiagLevel = "minor" | "fault" | "violation";
export type GoldenDomainOutcome = "pass" | "fail" | "fault" | "violation";

export type GoldenStreamEvent =
  | {
      readonly seq: number;
      readonly kind: "gc_alloc";
      readonly objId: number;
      readonly typeName: string;
      readonly typeIdx: number;
      readonly rc: 1;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_retain";
      readonly objId: number;
      readonly rcAfter: number;
      readonly reason: GoldenRetainReason;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_release";
      readonly objId: number;
      readonly rcAfter: number;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_dead";
      readonly objId: number;
      readonly typeName: string;
      readonly cause: GoldenDeadCause;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_weak";
      readonly op: GoldenWeakOp;
      readonly objId: number;
      readonly entryIdx: number;
      readonly gen: number;
      readonly ok?: boolean;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_guard";
      readonly op: GoldenGuardOp;
      readonly guardId: number;
      readonly objId: number;
      readonly mode: GoldenGuardMode;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_shadow";
      readonly op: GoldenShadowOp;
      readonly frameId: number;
      readonly fnName?: string;
      readonly slotIdx?: number;
      readonly objId?: number | null;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_comp_root";
      readonly op: GoldenCompRootOp;
      readonly rootId: number;
      readonly hostKind: GoldenCompHostKind;
      readonly hostName: string;
      readonly typeIdx: number;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_safepoint_audit";
      readonly liveCount: number;
      readonly markedCount: number;
      readonly unmarkedCount: number;
      readonly missedRoots: number;
      readonly danglingRoots: number;
      readonly missedTraces: number;
      readonly missedDetaches: number;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "gc_sweep";
      readonly phase: GoldenSweepPhase;
      readonly whiteCount?: number;
      readonly objId?: number;
      readonly targetId?: number;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "drop_event";
      readonly what: string;
      readonly type: string;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "diag_event";
      readonly level: GoldenDiagLevel;
      readonly code: string;
      readonly site: string;
    }
  | {
      readonly seq: number;
      readonly kind: "domain_end";
      readonly residualCount: number;
      readonly leakedGuardCount: number;
      readonly outcome: GoldenDomainOutcome;
    };

export type GoldenEventPayload =
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_alloc" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_retain" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_release" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_dead" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_weak" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_guard" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_shadow" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_comp_root" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_safepoint_audit" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "gc_sweep" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "drop_event" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "diag_event" }>, "seq">
  | Omit<Extract<GoldenStreamEvent, { kind: "domain_end" }>, "seq">;

export const GOLDEN_EVENT_KINDS: ReadonlySet<GoldenStreamEvent["kind"]> = new Set([
  "gc_alloc",
  "gc_retain",
  "gc_release",
  "gc_dead",
  "gc_weak",
  "gc_guard",
  "gc_shadow",
  "gc_comp_root",
  "gc_safepoint_audit",
  "gc_sweep",
  "drop_event",
  "diag_event",
  "domain_end",
]);

/** 禁止出现的地址类字段名模式（FC-16，core/00 C9） */
const ADDRESS_KEY_RE = /(?:^|_)(?:addr|address|ptr|pointer|rawptr|memaddr|heapaddr|objptr|frameptr)(?:$|_)|(?:Addr|Address|Ptr|Pointer)$/;
/** 禁止在字符串字段值中出现的原始十六进制内存地址 */
const HEX_ADDR_VAL_RE = /\b0x[0-9a-fA-F]{6,}\b/;

const RETAIN_REASONS: ReadonlySet<string> = new Set(["copy", "upgrade", "ka", "other"]);
const DEAD_CAUSES: ReadonlySet<string> = new Set(["rc_zero", "sweep"]);
const WEAK_OPS: ReadonlySet<string> = new Set(["create", "invalidate", "upgrade"]);
const GUARD_OPS: ReadonlySet<string> = new Set(["enter", "upgrade", "exit"]);
const GUARD_MODES: ReadonlySet<string> = new Set(["Read", "Reserve", "Write"]);
const SHADOW_OPS: ReadonlySet<string> = new Set(["push", "set", "pop"]);
const COMP_OPS: ReadonlySet<string> = new Set(["link", "unlink"]);
const COMP_HOSTS: ReadonlySet<string> = new Set([
  "stack_local",
  "stack_param",
  "stack_temp",
  "stack_closure_env",
  "handle_table",
]);
const SWEEP_PHASES: ReadonlySet<string> = new Set(["begin", "detach", "end"]);
const DIAG_LEVELS: ReadonlySet<string> = new Set(["minor", "fault", "violation"]);
const OUTCOMES: ReadonlySet<string> = new Set(["pass", "fail", "fault", "violation"]);
const BACKENDS: ReadonlySet<string> = new Set(["jrt", "c99"]);
const GC_POLICIES: ReadonlySet<string> = new Set(["cyclic", "rc_only", "forbid"]);

function assertNoAddressLeak(obj: Record<string, unknown>, context: string): void {
  for (const [k, v] of Object.entries(obj)) {
    if (ADDRESS_KEY_RE.test(k)) {
      throw new Error(`FC-16 黄金事件流校验失败（${context}）：禁止出现地址类字段 "${k}"`);
    }
    if (typeof v === "string" && HEX_ADDR_VAL_RE.test(v)) {
      throw new Error(`FC-16 黄金事件流校验失败（${context}）：字段 "${k}" 包含疑似原始内存地址 "${v}"`);
    }
  }
}

function assertAllowedKeys(
  obj: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  context: string,
): void {
  const allowed = new Set<string>([...required, ...optional]);
  for (const k of required) {
    if (!(k in obj) || obj[k] === undefined) {
      throw new Error(`FC-16 黄金事件流校验失败（${context}）：缺少必填字段 "${k}"`);
    }
  }
  for (const k of Object.keys(obj)) {
    if (!allowed.has(k)) {
      throw new Error(`FC-16 黄金事件流校验失败（${context}）：不允许出现多余字段 "${k}"`);
    }
  }
}

function assertNonNegInt(v: unknown, field: string, context: string): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
    throw new Error(`FC-16 黄金事件流校验失败（${context}）：字段 "${field}" 须为非负整数，得到 ${String(v)}`);
  }
  return v;
}

function assertPosInt(v: unknown, field: string, context: string): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1) {
    throw new Error(`FC-16 黄金事件流校验失败（${context}）：字段 "${field}" 须为正整数，得到 ${String(v)}`);
  }
  return v;
}

function assertStr(v: unknown, field: string, context: string): string {
  if (typeof v !== "string") {
    throw new Error(`FC-16 黄金事件流校验失败（${context}）：字段 "${field}" 须为字符串，得到 ${typeof v}`);
  }
  return v;
}

function assertEnumStr(v: unknown, allowed: ReadonlySet<string>, field: string, context: string): string {
  if (typeof v !== "string" || !allowed.has(v)) {
    throw new Error(`FC-16 黄金事件流校验失败（${context}）：字段 "${field}" 取值非法 "${String(v)}"`);
  }
  return v;
}

/** 严格校验黄金事件流流头（schema_version === 1，无地址类字段） */
export function validateGoldenHeader(raw: unknown): GoldenStreamHeader {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("FC-16 黄金事件流校验失败（stream_header）：流头须为非空对象");
  }
  const obj = raw as Record<string, unknown>;
  assertNoAddressLeak(obj, "stream_header");
  assertAllowedKeys(obj, ["schema_version", "kind", "backend", "unit", "gc_policy"], [], "stream_header");
  if (obj.schema_version !== GOLDEN_STREAM_SCHEMA_VERSION) {
    throw new Error(`FC-16 黄金事件流校验失败（stream_header）：schema_version 须为 1，得到 ${String(obj.schema_version)}`);
  }
  if (obj.kind !== "stream_header") {
    throw new Error(`FC-16 黄金事件流校验失败（stream_header）：kind 须为 "stream_header"，得到 ${String(obj.kind)}`);
  }
  const backend = assertEnumStr(obj.backend, BACKENDS, "backend", "stream_header") as GoldenBackend;
  const unit = assertStr(obj.unit, "unit", "stream_header");
  const gc_policy = assertEnumStr(obj.gc_policy, GC_POLICIES, "gc_policy", "stream_header") as GoldenGcPolicy;
  return { schema_version: 1, kind: "stream_header", backend, unit, gc_policy };
}

/** 严格校验单条黄金事件（FC-16：封闭 13 类 kind、禁止地址字段/值、严格键集合与类型） */
export function validateGoldenEvent(raw: unknown): GoldenStreamEvent {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("FC-16 黄金事件流校验失败：事件须为非空对象");
  }
  const obj = raw as Record<string, unknown>;
  const kind = obj.kind;
  const ctx = typeof kind === "string" ? kind : "<unknown>";
  assertNoAddressLeak(obj, ctx);
  if (typeof kind !== "string" || !GOLDEN_EVENT_KINDS.has(kind as GoldenStreamEvent["kind"])) {
    throw new Error(`FC-16 黄金事件流校验失败：未知事件 kind "${String(kind)}"`);
  }
  const seq = assertPosInt(obj.seq, "seq", kind);

  switch (kind) {
    case "gc_alloc": {
      assertAllowedKeys(obj, ["seq", "kind", "objId", "typeName", "typeIdx", "rc", "site"], [], kind);
      const objId = assertPosInt(obj.objId, "objId", kind);
      const typeName = assertStr(obj.typeName, "typeName", kind);
      const typeIdx = assertNonNegInt(obj.typeIdx, "typeIdx", kind);
      if (obj.rc !== 1) throw new Error(`FC-16 黄金事件流校验失败（gc_alloc）：rc 须为 1，得到 ${String(obj.rc)}`);
      const site = assertStr(obj.site, "site", kind);
      return { seq, kind: "gc_alloc", objId, typeName, typeIdx, rc: 1, site };
    }
    case "gc_retain": {
      assertAllowedKeys(obj, ["seq", "kind", "objId", "rcAfter", "reason", "site"], [], kind);
      const objId = assertPosInt(obj.objId, "objId", kind);
      const rcAfter = assertPosInt(obj.rcAfter, "rcAfter", kind);
      const reason = assertEnumStr(obj.reason, RETAIN_REASONS, "reason", kind) as GoldenRetainReason;
      const site = assertStr(obj.site, "site", kind);
      return { seq, kind: "gc_retain", objId, rcAfter, reason, site };
    }
    case "gc_release": {
      assertAllowedKeys(obj, ["seq", "kind", "objId", "rcAfter", "site"], [], kind);
      const objId = assertPosInt(obj.objId, "objId", kind);
      const rcAfter = assertNonNegInt(obj.rcAfter, "rcAfter", kind);
      const site = assertStr(obj.site, "site", kind);
      return { seq, kind: "gc_release", objId, rcAfter, site };
    }
    case "gc_dead": {
      assertAllowedKeys(obj, ["seq", "kind", "objId", "typeName", "cause", "site"], [], kind);
      const objId = assertPosInt(obj.objId, "objId", kind);
      const typeName = assertStr(obj.typeName, "typeName", kind);
      const cause = assertEnumStr(obj.cause, DEAD_CAUSES, "cause", kind) as GoldenDeadCause;
      const site = assertStr(obj.site, "site", kind);
      return { seq, kind: "gc_dead", objId, typeName, cause, site };
    }
    case "gc_weak": {
      assertAllowedKeys(obj, ["seq", "kind", "op", "objId", "entryIdx", "gen", "site"], ["ok"], kind);
      const op = assertEnumStr(obj.op, WEAK_OPS, "op", kind) as GoldenWeakOp;
      const objId = assertNonNegInt(obj.objId, "objId", kind);
      const entryIdx = assertNonNegInt(obj.entryIdx, "entryIdx", kind);
      const gen = assertNonNegInt(obj.gen, "gen", kind);
      const site = assertStr(obj.site, "site", kind);
      if (obj.ok !== undefined && typeof obj.ok !== "boolean") {
        throw new Error(`FC-16 黄金事件流校验失败（gc_weak）：字段 "ok" 须为 boolean`);
      }
      return obj.ok !== undefined
        ? { seq, kind: "gc_weak", op, objId, entryIdx, gen, ok: obj.ok, site }
        : { seq, kind: "gc_weak", op, objId, entryIdx, gen, site };
    }
    case "gc_guard": {
      assertAllowedKeys(obj, ["seq", "kind", "op", "guardId", "objId", "mode", "site"], [], kind);
      const op = assertEnumStr(obj.op, GUARD_OPS, "op", kind) as GoldenGuardOp;
      const guardId = assertPosInt(obj.guardId, "guardId", kind);
      const objId = assertPosInt(obj.objId, "objId", kind);
      const mode = assertEnumStr(obj.mode, GUARD_MODES, "mode", kind) as GoldenGuardMode;
      const site = assertStr(obj.site, "site", kind);
      return { seq, kind: "gc_guard", op, guardId, objId, mode, site };
    }
    case "gc_shadow": {
      assertAllowedKeys(obj, ["seq", "kind", "op", "frameId", "site"], ["fnName", "slotIdx", "objId"], kind);
      const op = assertEnumStr(obj.op, SHADOW_OPS, "op", kind) as GoldenShadowOp;
      const frameId = assertPosInt(obj.frameId, "frameId", kind);
      const site = assertStr(obj.site, "site", kind);
      const out: {
        seq: number;
        kind: "gc_shadow";
        op: GoldenShadowOp;
        frameId: number;
        fnName?: string;
        slotIdx?: number;
        objId?: number | null;
        site: string;
      } = { seq, kind: "gc_shadow", op, frameId, site };
      if (obj.fnName !== undefined) out.fnName = assertStr(obj.fnName, "fnName", kind);
      if (obj.slotIdx !== undefined) out.slotIdx = assertNonNegInt(obj.slotIdx, "slotIdx", kind);
      if (obj.objId !== undefined) {
        if (obj.objId === null) out.objId = null;
        else out.objId = assertPosInt(obj.objId, "objId", kind);
      }
      // 规范键序：{ seq, kind, op, frameId, fnName?, slotIdx?, objId?, site }
      return {
        seq: out.seq,
        kind: out.kind,
        op: out.op,
        frameId: out.frameId,
        ...(out.fnName !== undefined ? { fnName: out.fnName } : {}),
        ...(out.slotIdx !== undefined ? { slotIdx: out.slotIdx } : {}),
        ...(out.objId !== undefined ? { objId: out.objId } : {}),
        site: out.site,
      };
    }
    case "gc_comp_root": {
      assertAllowedKeys(obj, ["seq", "kind", "op", "rootId", "hostKind", "hostName", "typeIdx", "site"], [], kind);
      const op = assertEnumStr(obj.op, COMP_OPS, "op", kind) as GoldenCompRootOp;
      const rootId = assertPosInt(obj.rootId, "rootId", kind);
      const hostKind = assertEnumStr(obj.hostKind, COMP_HOSTS, "hostKind", kind) as GoldenCompHostKind;
      const hostName = assertStr(obj.hostName, "hostName", kind);
      const typeIdx = obj.typeIdx === -1 ? -1 : assertNonNegInt(obj.typeIdx, "typeIdx", kind);
      const site = assertStr(obj.site, "site", kind);
      return { seq, kind: "gc_comp_root", op, rootId, hostKind, hostName, typeIdx, site };
    }
    case "gc_safepoint_audit": {
      assertAllowedKeys(
        obj,
        ["seq", "kind", "liveCount", "markedCount", "unmarkedCount", "missedRoots", "danglingRoots", "missedTraces", "missedDetaches", "site"],
        [],
        kind,
      );
      return {
        seq,
        kind: "gc_safepoint_audit",
        liveCount: assertNonNegInt(obj.liveCount, "liveCount", kind),
        markedCount: assertNonNegInt(obj.markedCount, "markedCount", kind),
        unmarkedCount: assertNonNegInt(obj.unmarkedCount, "unmarkedCount", kind),
        missedRoots: assertNonNegInt(obj.missedRoots, "missedRoots", kind),
        danglingRoots: assertNonNegInt(obj.danglingRoots, "danglingRoots", kind),
        missedTraces: assertNonNegInt(obj.missedTraces, "missedTraces", kind),
        missedDetaches: assertNonNegInt(obj.missedDetaches, "missedDetaches", kind),
        site: assertStr(obj.site, "site", kind),
      };
    }
    case "gc_sweep": {
      assertAllowedKeys(obj, ["seq", "kind", "phase", "site"], ["whiteCount", "objId", "targetId"], kind);
      const phase = assertEnumStr(obj.phase, SWEEP_PHASES, "phase", kind) as GoldenSweepPhase;
      const site = assertStr(obj.site, "site", kind);
      const whiteCount = obj.whiteCount !== undefined ? assertNonNegInt(obj.whiteCount, "whiteCount", kind) : undefined;
      const objId = obj.objId !== undefined ? assertPosInt(obj.objId, "objId", kind) : undefined;
      const targetId = obj.targetId !== undefined ? assertPosInt(obj.targetId, "targetId", kind) : undefined;
      return {
        seq,
        kind: "gc_sweep",
        phase,
        ...(whiteCount !== undefined ? { whiteCount } : {}),
        ...(objId !== undefined ? { objId } : {}),
        ...(targetId !== undefined ? { targetId } : {}),
        site,
      };
    }
    case "drop_event": {
      assertAllowedKeys(obj, ["seq", "kind", "what", "type", "site"], [], kind);
      return {
        seq,
        kind: "drop_event",
        what: assertStr(obj.what, "what", kind),
        type: assertStr(obj.type, "type", kind),
        site: assertStr(obj.site, "site", kind),
      };
    }
    case "diag_event": {
      assertAllowedKeys(obj, ["seq", "kind", "level", "code", "site"], [], kind);
      return {
        seq,
        kind: "diag_event",
        level: assertEnumStr(obj.level, DIAG_LEVELS, "level", kind) as GoldenDiagLevel,
        code: assertStr(obj.code, "code", kind),
        site: assertStr(obj.site, "site", kind),
      };
    }
    case "domain_end": {
      assertAllowedKeys(obj, ["seq", "kind", "residualCount", "leakedGuardCount", "outcome"], [], kind);
      return {
        seq,
        kind: "domain_end",
        residualCount: assertNonNegInt(obj.residualCount, "residualCount", kind),
        leakedGuardCount: assertNonNegInt(obj.leakedGuardCount, "leakedGuardCount", kind),
        outcome: assertEnumStr(obj.outcome, OUTCOMES, "outcome", kind) as GoldenDomainOutcome,
      };
    }
    default:
      throw new Error(`FC-16 黄金事件流校验失败：未知事件 kind "${String(kind)}"`);
  }
}

/** 序列化整条黄金事件流为固定键序 UTF-8 NDJSON（首行 stream_header，后续事件按 seq 严格递增） */
export function serializeGoldenStream(
  header: GoldenStreamHeader,
  events: readonly GoldenStreamEvent[],
): string {
  const validHeader = validateGoldenHeader(header);
  const lines: string[] = [JSON.stringify(validHeader)];
  let prevSeq = 0;
  for (const ev of events) {
    const validEv = validateGoldenEvent(ev);
    if (validEv.seq <= prevSeq) {
      throw new Error(`FC-16 黄金事件流校验失败：seq 必须严格单调递增（上一条 ${prevSeq}，当前 ${validEv.seq}）`);
    }
    prevSeq = validEv.seq;
    lines.push(JSON.stringify(validEv));
  }
  return `${lines.join("\n")}\n`;
}

/** 每 Runtime 独立的黄金事件记录器（默认关闭，零常态开销，零模块级状态） */
export class GoldenStreamRecorder {
  readonly enabled: boolean;
  private seq = 0;
  readonly events: GoldenStreamEvent[] = [];

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  record(payload: GoldenEventPayload): void {
    if (!this.enabled) return;
    const raw = { seq: ++this.seq, ...payload };
    const validated = validateGoldenEvent(raw);
    this.events.push(validated);
  }

  reset(): void {
    this.seq = 0;
    this.events.length = 0;
  }
}
