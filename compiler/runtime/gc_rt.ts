// ============================================================================
// runtime/gc_rt —— 托管堆 GC 抽象机运行期本体（next/03、core/02 §2.3.1 / §3.1 #7）
//
// 职责（Wave 2 S2.4-3，Q9）：
//   - 托管对象头与实体 `GcObj`（统一 `rc`、标志位 `MARKED`/`HAS_WEAK`/`DEAD`/`ACCESSED`、载荷 `Cell`）
//   - 强引用 `GcRefV`（`gc T` / `gc dyn Trait` / `gc fn`）与按需弱侧表 `JnGcWeakTable` / `GcWeakV`（C15 规范化、gen 饱和退役）
//   - `JnGcHeapDomain`（每 test 独立域、显式迭代析构队列 `destroyQueue`、待归还队列 `pendingFree`、钩子故障四步拆除）
//   - `REFCOUNT_OVERFLOW` 原子回滚、原位覆写保身份与 UAF/DOUBLE_DROP 抽象机检出
// 依赖边界：只 import `./jrt.ts` 基础类型与错误类，零 `verify/`、`backend/`、`sema/` 依赖，零模块级可变状态（E37 安全）。
// ============================================================================

import {
  Cell,
  Fault,
  TypeConfusion,
  Violation,
  type Box,
  type EnumV,
  type HfnV,
  type Loc,
  type Rec,
  type ResV,
  type SlotBufV,
  type TypeDict,
  type Value,
  type VecV,
} from "./jrt.ts";
import type { GoldenEventPayload, GoldenRetainReason } from "./golden_stream.ts";

// ---------------------------------------------------------------------------
// 对象头标志位与边界常量（对齐 next/03 §2.1、§5.1）
// ---------------------------------------------------------------------------

/** 后备追踪可达标记位（预留 S2.7） */
export const JN_GC_FLAG_MARKED = 0x01;
/** 曾派生弱引用：归零即 O(1) 失效弱侧表项（next/03 §5.3） */
export const JN_GC_FLAG_HAS_WEAK = 0x02;
/** 已进入析构/尸体状态：退出计数与追踪，任何访问报 UAF（next/03 §4.3） */
export const JN_GC_FLAG_DEAD = 0x04;
/** KB 访问登记快路径标志位（next/03 §8.6 #5） */
export const JN_GC_FLAG_ACCESSED = 0x08;
/** 弱引用内建 null 哨兵下标（u32::MAX，next/03 §5.1） */
export const JN_GC_WEAK_NULL_IDX = 0xffff_ffff;
/** 默认强引用计数上限（u32::MAX，next/03 §2.1） */
export const JN_GC_RC_DEFAULT_MAX = 0xffff_ffff;
/** 默认弱表代际上限（u32::MAX，next/03 §5.3） */
export const JN_GC_GEN_DEFAULT_MAX = 0xffff_ffff;
/** 默认 KB 读计数上限（u32::MAX - 1，与 next/05 §7 普通对象通道同一载体；用户 2026-11-28 拍板选 A） */
export const JN_GC_KB_READ_DEFAULT_MAX = 0xffff_fffe;

const FNV64_BASIS = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

function mixHash64(h: bigint, v: bigint): bigint {
  return ((h ^ BigInt.asUintN(64, v)) * FNV64_PRIME) & MASK64;
}

// ---------------------------------------------------------------------------
// 数据结构（next/03 §2.1、§2.4、§5.1）
// ---------------------------------------------------------------------------

export type GcAuditMode = "off" | "normal" | "stress";

export interface GcDomainOptions {
  readonly gcRcMax?: number;
  readonly gcGenMax?: number;
  readonly gcKbReadMax?: number;
  /** S2.6 审计模式：本单默认 "off"，S2.6-3 起翻转为 "normal" */
  readonly gcAuditMode?: GcAuditMode;
  /** S2.6-2b 仅供测试：在每个静止安全点只跑 FC-17 守恒校验，不跑四项比对（不暴露为 CLI 开关） */
  readonly gcTruthCheckOnly?: boolean;
}

/**
 * 运行期 GC 类型描述符（与 backend/lower/gc_typeinfo.ts GcTypeDesc 逐字同形，14 种 kind；设计卡 §3.3 B）。
 * 受 E43 守卫约束，runtime/ 不导入 src/，在此独立定义同形契约。
 */
export type RuntimeGcTypeDesc =
  | { readonly kind: "none" }
  | { readonly kind: "gc_ref"; readonly nullable: boolean }
  | { readonly kind: "heap_box"; readonly innerIdx: number }
  | { readonly kind: "struct"; readonly typeKey: string; readonly fields: readonly { readonly name: string; readonly descIdx: number }[] }
  | { readonly kind: "tuple"; readonly items: readonly { readonly index: number; readonly descIdx: number }[] }
  | { readonly kind: "array"; readonly len: number | null; readonly elemIdx: number }
  | { readonly kind: "enum"; readonly typeKey: string; readonly variants: readonly { readonly name: string; readonly payloadKind: "tuple" | "record"; readonly fields: readonly { readonly key: string | number; readonly descIdx: number }[] }[] }
  | { readonly kind: "nullable"; readonly innerIdx: number }
  | { readonly kind: "result"; readonly okIdx: number }
  | { readonly kind: "whitebox"; readonly container: "Vec" | "SlotBuf" | "VecDeque" | "HashMap" | "LruCache"; readonly elemIdx: number; readonly valIdx?: number }
  | { readonly kind: "closure_env"; readonly closureId: string; readonly slots: readonly { readonly envIdx: number; readonly name: string; readonly descIdx: number }[] }
  | { readonly kind: "erased_heap_dyn"; readonly traitKey: string }
  | { readonly kind: "erased_heap_fn" }
  | { readonly kind: "type_param"; readonly paramName: string; readonly paramIdx: number };

export interface HandleEntryAuditView {
  readonly idx: number;
  readonly state: "Free" | "Live" | "Deferred" | "Retired";
  readonly cell: Cell | null;
  readonly gcTypeIdx: number;
  readonly typeName: string;
  /** 泛型句柄载荷的运行期类型字典（用于 type_param 解析） */
  readonly typeDicts?: readonly Value[];
}

export interface HandleTableAuditView {
  readonly entries: readonly HandleEntryAuditView[];
}

export interface JnGcShadowFrame {
  readonly id: number;
  readonly fnName: string;
  readonly site: string;
  readonly prev: JnGcShadowFrame | null;
  readonly count: number;
  readonly slots: (GcObj | null)[];
  readonly slotNames: readonly string[];
  readonly slotKinds: readonly string[];
  /** jrt 侧可选槽位绑定，仅由 jrt 自身维护，供悬根判据 ③ 独立核对死槽与 mut 覆写同步 */
  readonly boundCells: (Cell | null)[];
  popped: boolean;
}

export type CompositeRootHostKind = "stack_local" | "stack_param" | "stack_temp" | "stack_closure_env" | "handle_table";

export interface JnGcCompositeRoot {
  readonly id: number;
  readonly hostKind: CompositeRootHostKind;
  readonly hostName: string;
  readonly site: string;
  readonly target: Cell | HandleTableAuditView;
  /** 第 5 类句柄表固定为 -1（按表项各自的 gcTypeIdx 分派） */
  readonly typeIdx: number;
  /** 泛型宿主运行期字典（用于 type_param 解析） */
  readonly typeDicts?: readonly Value[];
  prev: JnGcCompositeRoot | null;
  next: JnGcCompositeRoot | null;
  unlinked: boolean;
}

export type GcMarkWorkItem =
  | { readonly kind: "gc_obj"; readonly obj: GcObj }
  | { readonly kind: "custom"; readonly value: Value; readonly typeIdx: number; readonly typeDicts?: readonly Value[] };

export interface GcAuditStats {
  safepointChecks: number;
  totalMarkedCount: number;
  missedRoots: number;
  danglingRoots: number;
  missedTraces: number;
  missedDetaches: number;
}

/** 精确强边槽位引用（traceByDesc 与 detachByDesc 共用，零重复逻辑） */
export interface GcEdgeSlotRef {
  readonly container: object;
  readonly key: string | number;
  readonly path: string;
  readonly target: GcObj;
  /** 仅在真实拆边（S2.7 第 4 步 / 专项演练）调用；审计非破坏性对账不调用 */
  clearSlot(): void;
}

/** 单点故障注入过滤器（供 B2 24 向量回放与审计单测共用唯一标记/拆边引擎） */
export interface GcTraceFilter {
  readonly omitShadowSlot?: (frame: JnGcShadowFrame, slotIdx: number) => boolean;
  readonly omitCompositeRoot?: (root: JnGcCompositeRoot) => boolean;
  readonly omitDeferredHandles?: boolean;
  readonly omitAllHandles?: boolean;
  readonly omitBoxPenetration?: boolean;
  readonly extraMarked?: readonly GcObj[];
  /** 仅供漏拆边单测注入：detachByDesc 跳过指定字段名 */
  readonly omitDetachField?: string;
}

export interface GcMarkResult {
  readonly marked: Set<GcObj>;
  readonly directRoots: Set<GcObj>;
}

/**
 * 托管堆隐式守卫阶段（对齐 core/02 §2.1 第 2、3 条与 §4.7 借用区间表）：
 * - "Read"    ：只读借用（求值完成即 KA + KB(Read)）；
 * - "Reserve" ：mut 预订（位置形成即 KA + KB 按读登记，允许后续实参只读访问，调用入口经 gcUpgradeGuard 升级为独占 "Write"）；
 * - "Write"   ：独占写借用（可直接进入如闭包 mut 捕获 / 轨迹回放，或由 "Reserve" 升级）。
 */
export type GcGuardMode = "Read" | "Reserve" | "Write";

export interface GcAccessEntry {
  /** 当前活跃读借用与 mut 预订总数（0..kbReadMax）；与 write 互斥 */
  reads: number;
  /** 当前是否持有独占写借用 */
  write: boolean;
  /** 最近一次活跃登记的源码位置（冲突报告双方位置，next/03 §8.6 #2） */
  lastSite: string;
}

/** 托管堆隐式守卫值（永不暴露给用户源码，仅驻留编译器生成的隐藏槽或调用级临时槽） */
export interface GcGuardV {
  readonly k: "gc_guard";
  readonly id: number;
  readonly obj: GcObj;
  mode: GcGuardMode;
  readonly hasKa: boolean;
  readonly site: string;
  released: boolean;
}

export interface GcDomainEndReport {
  readonly residual: readonly GcObj[];
  readonly leakedGuards: readonly GcGuardV[];
  readonly residualAccessCount: number;
}

export interface GcOverflowSnapshot {
  readonly objId: number;
  readonly rc: number;
  readonly rcMax: number;
  readonly site: string;
}

/** 托管对象实体（地址 / 逻辑身份终身恒定） */
export interface GcObj {
  readonly id: number;
  readonly typeName: string;
  /** 指向 domain.typeTable 的类型描述符下标（0 表示不含强 gc） */
  readonly typeIdx: number;
  /** 泛型宿主对象的运行期类型字典（用于 type_param 解析） */
  readonly typeDicts?: readonly Value[];
  readonly site: string;
  readonly domain: JnGcHeapDomain;
  /** true 表示 `gc fn` 闭包环境对象：禁止 `.weak()`，不自动脱壳方法 */
  readonly isFn: boolean;
  rc: number;
  flags: number;
  /** O(1) 对象 → 弱侧表项反向定位（-1 表示尚未分配弱表项） */
  weakEntryIdx: number;
  readonly cell: Cell;
}

/** 强托管引用（8B 裸指针抽象，`gc T` / `gc dyn Trait` / `gc fn` 统一表示；`gc? T` 空值为 JS `null`） */
export interface GcRefV {
  readonly k: "gc";
  readonly obj: GcObj;
}

/** 弱托管引用（8B `{ entry_idx, gen }`，`TrivialCopy`；内建空值为 JS `null` 或 `entryIdx === u32::MAX`） */
export interface GcWeakV {
  readonly k: "gc_weak";
  entryIdx: number;
  gen: number;
  readonly domain: JnGcHeapDomain;
}

export interface JnGcWeakEntry {
  obj: GcObj | null;
  gen: number;
  retired: boolean;
}

export interface JnGcWeakTable {
  readonly entries: JnGcWeakEntry[];
  readonly free: number[];
  readonly genMax: number;
}

/** 逻辑托管堆域（next/03 §2.4，每 test 独立实例，W2-1） */
export interface JnGcHeapDomain {
  readonly id: number;
  readonly rcMax: number;
  readonly kbReadMax: number;
  readonly weakTable: JnGcWeakTable;
  nextObjId: number;
  nextGuardId: number;
  nextShadowFrameId: number;
  nextCompositeRootId: number;
  /** 影子帧 LIFO 单链（next/03 §2.4 shadow_top） */
  shadowTop: JnGcShadowFrame | null;
  /** 复合根双向链表头（next/03 §2.4 composite_roots，O(1) 任意顺序摘除） */
  compositeRootsHead: JnGcCompositeRoot | null;
  /** 显式堆工作栈（next/03 §6.2–§6.3，迭代遍历零 JS 栈递归） */
  readonly markStack: GcMarkWorkItem[];
  /** 类型描述符表（索引 0 固定为 { kind: "none" }，对齐 g_jn_gc_type_table） */
  readonly typeTable: RuntimeGcTypeDesc[];
  readonly auditMode: GcAuditMode;
  readonly truthCheckOnly: boolean;
  readonly auditStats: GcAuditStats;
  allocCount: number;
  readonly liveObjs: Set<GcObj>;
  readonly allObjs: GcObj[];
  readonly destroyQueue: GcObj[];
  readonly pendingFree: GcObj[];
  /** 稀疏访问侧表（next/03 §8.6 #5、next/05 §7 载体 a）：仅存有活跃借用登记的对象，归零即删并清 ACCESSED 位 */
  readonly accessTable: Map<GcObj, GcAccessEntry>;
  /** 本域活跃守卫 LIFO 栈：用于严格 LIFO 断言、轨迹回放 activeGuardCount 与域结束断言 */
  readonly activeGuards: GcGuardV[];
  destroying: boolean;
  inFinalizer: boolean;
  teardownFaulting: boolean;
  closed: boolean;
  lastOverflow: GcOverflowSnapshot | null;
}

/** 只读观测快照（供形式化轨迹回放与 A16 分步计数断言） */
export interface GcDomainSnapshot {
  readonly aliveIds: readonly number[];
  readonly deadIds: readonly number[];
  readonly liveCount: number;
  readonly pendingFreeCount: number;
  readonly weakEntryCount: number;
  readonly retiredWeakCount: number;
  readonly activeGuardCount: number;
  readonly accessTableSize: number;
  readonly rcById: Readonly<Record<number, number>>;
  readonly lastOverflow: GcOverflowSnapshot | null;
}

/** 宿主 Runtime 向 gc_rt 暴露的最小原语接口（解耦循环依赖） */
export interface GcHost {
  nextCellId(): number;
  dropValue(v: Value, site: string): void;
  coerceSlot(v: Value, ty: string | null, site: string): Value;
  coerceCellWrite(c: Cell, v: Value, site: string): Value;
  recordDropEvent(typeName: string, site: string): void;
  assertion(msg: string): never;
  readonly resolveEnumRecordFieldIndex?: (enumType: string, variantName: string, fieldName: string) => number | null;
  readonly recordGoldenEvent?: (payload: GoldenEventPayload) => void;
}

// ---------------------------------------------------------------------------
// 域生命周期管理
// ---------------------------------------------------------------------------

export function createGcDomain(id: number, opts: GcDomainOptions = {}): JnGcHeapDomain {
  const rcMax = opts.gcRcMax ?? JN_GC_RC_DEFAULT_MAX;
  const genMax = opts.gcGenMax ?? JN_GC_GEN_DEFAULT_MAX;
  const kbReadMax = opts.gcKbReadMax ?? JN_GC_KB_READ_DEFAULT_MAX;
  return {
    id,
    rcMax,
    kbReadMax,
    weakTable: { entries: [], free: [], genMax },
    nextObjId: 1,
    nextGuardId: 1,
    nextShadowFrameId: 1,
    nextCompositeRootId: 1,
    shadowTop: null,
    compositeRootsHead: null,
    markStack: [],
    typeTable: [{ kind: "none" }],
    auditMode: opts.gcAuditMode ?? "normal",
    truthCheckOnly: opts.gcTruthCheckOnly ?? false,
    auditStats: {
      safepointChecks: 0,
      totalMarkedCount: 0,
      missedRoots: 0,
      danglingRoots: 0,
      missedTraces: 0,
      missedDetaches: 0,
    },
    allocCount: 0,
    liveObjs: new Set(),
    allObjs: [],
    destroyQueue: [],
    pendingFree: [],
    accessTable: new Map(),
    activeGuards: [],
    destroying: false,
    inFinalizer: false,
    teardownFaulting: false,
    closed: false,
    lastOverflow: null,
  };
}

/** 关闭域并清空元数据（所有出口：正常 / fault / violation 均须调用，防跨 test 残留访问静默通过） */
export function closeGcDomain(domain: JnGcHeapDomain): void {
  if (domain.closed) return;
  for (const obj of domain.accessTable.keys()) {
    obj.flags &= ~JN_GC_FLAG_ACCESSED;
  }
  for (const obj of domain.liveObjs) {
    obj.flags &= ~JN_GC_FLAG_MARKED;
  }
  domain.accessTable.clear();
  domain.activeGuards.length = 0;
  domain.pendingFree.length = 0;
  domain.destroyQueue.length = 0;
  domain.markStack.length = 0;
  domain.shadowTop = null;
  domain.compositeRootsHead = null;
  for (const e of domain.weakTable.entries) {
    e.obj = null;
  }
  domain.weakTable.free.length = 0;
  domain.destroying = false;
  domain.inFinalizer = false;
  domain.teardownFaulting = false;
  domain.closed = true;
}

/**
 * 正常域结束（next/03 §12 第 1 步 + W2-1；过渡窗口 T17）：
 * 先快照残留守卫与侧表项，再排空 pending_free，检查主帧 LIFO 析构后仍存活的残余 gc 对象并关闭域。
 */
export function endGcDomain(domain: JnGcHeapDomain): GcDomainEndReport {
  const leakedGuards = [...domain.activeGuards];
  const residualAccessCount = domain.accessTable.size;
  // 第 6 步：排空待归还队列
  domain.pendingFree.length = 0;
  // TEMP(T17): S2.7 落地后备追踪与同步域结束第 2～7 步前，主帧 LIFO 析构后仍存活的 gc 对象（强环）一律按失败报告；随 S2.7 退役
  const residual = [...domain.liveObjs].filter((o) => (o.flags & JN_GC_FLAG_DEAD) === 0 && o.rc > 0);
  // 第 7 步：清空元数据并封闭域
  closeGcDomain(domain);
  return { residual, leakedGuards, residualAccessCount };
}

export function gcDomainSnapshot(domain: JnGcHeapDomain): GcDomainSnapshot {
  const aliveIds: number[] = [];
  const deadIds: number[] = [];
  const rcById: Record<number, number> = {};
  for (const o of domain.allObjs) {
    if ((o.flags & JN_GC_FLAG_DEAD) !== 0) {
      deadIds.push(o.id);
    } else {
      aliveIds.push(o.id);
      rcById[o.id] = o.rc;
    }
  }
  aliveIds.sort((a, b) => a - b);
  deadIds.sort((a, b) => a - b);
  let retiredWeakCount = 0;
  for (const e of domain.weakTable.entries) if (e.retired) retiredWeakCount++;
  return {
    aliveIds,
    deadIds,
    liveCount: domain.liveObjs.size,
    pendingFreeCount: domain.pendingFree.length,
    weakEntryCount: domain.weakTable.entries.length,
    retiredWeakCount,
    activeGuardCount: domain.activeGuards.length,
    accessTableSize: domain.accessTable.size,
    rcById,
    lastOverflow: domain.lastOverflow,
  };
}

// ---------------------------------------------------------------------------
// 存活检查与核心计数原语（GC-D1 / GC-D2 / GC-D3）
// ---------------------------------------------------------------------------

/** 校验托管对象处于存活态且所属域未封闭；否则报 UAF（FC-1） */
export function gcCheckAlive(ref: GcRefV, site: string): GcObj {
  const obj = ref.obj;
  if (obj.domain.closed) {
    throw new Violation("UAF", `托管对象 ${obj.typeName}#${obj.id}（分配于 ${obj.site}）所属堆域已关闭`, site);
  }
  if ((obj.flags & JN_GC_FLAG_DEAD) !== 0 || obj.rc <= 0) {
    throw new Violation("UAF", `托管对象 ${obj.typeName}#${obj.id}（分配于 ${obj.site}）已析构（DEAD）`, site);
  }
  return obj;
}

/** 分配托管对象（初始 rc = 1，GC-D1） */
export function gcAlloc(
  host: GcHost,
  domain: JnGcHeapDomain,
  typeName: string,
  val: Value,
  site: string,
  innerTy: string | null = null,
  isFn = false,
  typeIdx = 0,
  typeDicts?: readonly Value[],
): GcRefV {
  if (domain.closed) {
    throw new Violation("UAF", `不能在已关闭的托管堆域 #${domain.id} 中分配 ${typeName}`, site);
  }
  const coerced = innerTy !== null ? host.coerceSlot(val, innerTy, site) : val;
  const id = domain.nextObjId++;
  const cell = new Cell(host.nextCellId(), `gc ${typeName}#${id}`, coerced, "alive", true, site, innerTy);
  const obj: GcObj = {
    id,
    typeName,
    typeIdx,
    ...(typeDicts !== undefined ? { typeDicts } : {}),
    site,
    domain,
    isFn,
    rc: 1,
    flags: 0,
    weakEntryIdx: -1,
    cell,
  };
  cell.gcOwnerObj = obj;
  domain.liveObjs.add(obj);
  domain.allObjs.push(obj);
  domain.allocCount += 1;
  host.recordGoldenEvent?.({
    kind: "gc_alloc",
    objId: id,
    typeName,
    typeIdx,
    rc: 1,
    site,
  });
  return { k: "gc", obj };
}

/** 强引用递增（GC-D1 / GC-D2 / FC-2）：触达 rcMax 时原子撤回并抛可恢复级 REFCOUNT_OVERFLOW */
export function gcRetain(
  ref: GcRefV,
  site: string,
  host?: GcHost,
  reason: GoldenRetainReason = "copy",
): GcRefV {
  const obj = gcCheckAlive(ref, site);
  if (obj.rc >= obj.domain.rcMax) {
    obj.domain.lastOverflow = { objId: obj.id, rc: obj.rc, rcMax: obj.domain.rcMax, site };
    throw new Fault(
      "REFCOUNT_OVERFLOW",
      `托管对象 ${obj.typeName}#${obj.id} 引用计数已达上限 ${obj.domain.rcMax}，撤回递增`,
      site,
    );
  }
  obj.rc += 1;
  host?.recordGoldenEvent?.({
    kind: "gc_retain",
    objId: obj.id,
    rcAfter: obj.rc,
    reason,
    site,
  });
  return { k: "gc", obj };
}

/** 强引用递减与归零立即析构（next/03 §4.2–§4.3；GC-D3 / FC-3 / FC-4 / FC-5） */
export function gcRelease(host: GcHost, ref: GcRefV, site: string): void {
  const obj = ref.obj;
  if (obj.domain.closed) {
    throw new Violation("UAF", `托管对象 ${obj.typeName}#${obj.id} 所属堆域已关闭，不可释放`, site);
  }
  if (obj.rc < 0) {
    host.assertion(`gcRelease 内部不变量破坏：${obj.typeName}#${obj.id} rc=${obj.rc} < 0 @${site}`);
  }
  if ((obj.flags & JN_GC_FLAG_DEAD) !== 0 || obj.rc === 0) {
    throw new Violation("DOUBLE_DROP", `托管对象 ${obj.typeName}#${obj.id}（分配于 ${obj.site}）被重复释放`, site);
  }
  obj.rc -= 1;
  host.recordGoldenEvent?.({
    kind: "gc_release",
    objId: obj.id,
    rcAfter: obj.rc,
    site,
  });
  if (obj.rc > 0) return;

  // GC-D3 / FC-4（next/03 §4.2）：归零瞬间先失效弱表项，再入队，杜绝析构钩子经 upgrade() 复活
  if ((obj.flags & JN_GC_FLAG_HAS_WEAK) !== 0) {
    gcWeakInvalidate(host, obj, site);
  }

  const domain = obj.domain;
  domain.destroyQueue.push(obj);
  if (domain.destroying) return;

  domain.destroying = true;
  domain.inFinalizer = true;
  let firstFault: Fault | null = null;
  let escalatedTeardownFault: Fault | null = null;
  try {
    while (domain.destroyQueue.length > 0) {
      const cur = domain.destroyQueue.shift()!;
      cur.flags |= JN_GC_FLAG_DEAD;
      domain.liveObjs.delete(cur);
      host.recordGoldenEvent?.({
        kind: "gc_dead",
        objId: cur.id,
        typeName: cur.typeName,
        cause: "rc_zero",
        site,
      });
      host.recordDropEvent(cur.typeName, site);
      try {
        if (cur.cell.state === "alive") {
          host.dropValue(cur.cell.value, site);
        }
      } catch (err) {
        if (err instanceof Fault) {
          // next/03 §4.2 末段四步处置：完成 cur 入待归还队列、转入故障拆除态、排空剩余析构队列，
          // 期间再次故障按 core/04 §7.6 升格为致命级 FAULT_DURING_TEARDOWN
          if (firstFault === null) {
            firstFault = err;
            domain.teardownFaulting = true;
          } else if (escalatedTeardownFault === null) {
            escalatedTeardownFault = new Fault(
              "FAULT_DURING_TEARDOWN",
              `析构队列故障拆除期间再次触发故障：${err.message}`,
              site,
            );
          }
        } else {
          cur.cell.state = "moved";
          cur.cell.dead = true;
          cur.cell.gen++;
          domain.pendingFree.push(cur);
          throw err;
        }
      }
      cur.cell.state = "moved";
      cur.cell.dead = true;
      cur.cell.gen++;
      domain.pendingFree.push(cur);
    }
  } finally {
    domain.destroying = false;
    domain.inFinalizer = false;
    domain.teardownFaulting = false;
  }
  if (escalatedTeardownFault !== null) throw escalatedTeardownFault;
  if (firstFault !== null) throw firstFault;
}

// ---------------------------------------------------------------------------
// 隐式守卫 KA / KB 与全写路径检查点（next/03 §8.6、core/02 §2.1 #2/#3 / §4.7；GC-D5～GC-D9）
// ---------------------------------------------------------------------------

/**
 * 进入托管对象隐式守卫（GC-D6 / GC-D7 / FC-4）：
 * ① 存活校验；② 先 KA（retain，触顶报 REFCOUNT_OVERFLOW 不动 KB）；③ 再 KB 登记
 * （Read 与 Reserve 均按读登记，Write 要求独占；冲突报 RUNTIME_BORROW_VIOLATION、读满报 BORROW_COUNT_OVERFLOW，
 *  两种失败均立即同步回滚 KA）；④ 压入活跃守卫 LIFO 栈。
 */
export function gcEnterGuard(host: GcHost, ref: GcRefV, mode: GcGuardMode, site: string): GcGuardV {
  const obj = gcCheckAlive(ref, site);
  const domain = obj.domain;
  // 先 KA（W2-2：v0.2 一律执行 retain，不做 E-2/E-3 静态消除）
  gcRetain(ref, site, host, "ka");
  const entry = domain.accessTable.get(obj);
  if (mode === "Read" || mode === "Reserve") {
    if (entry !== undefined && entry.write) {
      obj.rc -= 1;
      throw new Fault(
        "RUNTIME_BORROW_VIOLATION",
        `托管对象 ${obj.typeName}#${obj.id} 已持有独占写借用（${entry.lastSite}），拒绝新${mode === "Reserve" ? " mut 预订" : "读"}守卫`,
        site,
      );
    }
    const curReads = entry?.reads ?? 0;
    if (curReads >= domain.kbReadMax) {
      obj.rc -= 1;
      throw new Fault(
        "BORROW_COUNT_OVERFLOW",
        `托管对象 ${obj.typeName}#${obj.id} 的 KB 读借用数已达上限 ${domain.kbReadMax}`,
        site,
      );
    }
    if (entry === undefined) {
      domain.accessTable.set(obj, { reads: 1, write: false, lastSite: site });
      obj.flags |= JN_GC_FLAG_ACCESSED;
    } else {
      entry.reads += 1;
      entry.lastSite = site;
    }
  } else {
    if (entry !== undefined) {
      obj.rc -= 1;
      throw new Fault(
        "RUNTIME_BORROW_VIOLATION",
        `托管对象 ${obj.typeName}#${obj.id} 已有活跃借用（${entry.lastSite}，reads=${entry.reads}, write=${entry.write}），拒绝独占写守卫`,
        site,
      );
    }
    domain.accessTable.set(obj, { reads: 0, write: true, lastSite: site });
    obj.flags |= JN_GC_FLAG_ACCESSED;
  }
  const guard: GcGuardV = {
    k: "gc_guard",
    id: domain.nextGuardId++,
    obj,
    mode,
    hasKa: true,
    site,
    released: false,
  };
  domain.activeGuards.push(guard);
  host.recordGoldenEvent?.({
    kind: "gc_guard",
    op: "enter",
    guardId: guard.id,
    objId: obj.id,
    mode,
    site,
  });
  return guard;
}

/**
 * 调用入口预订升级（core/02 §2.1 #3、§4.7；GC-D7 / FC-4）：
 * 仅当本对象无写登记且 reads === 1（唯一预订）时原子升级为独占 Write；
 * 升级冲突时不动 guard.mode / accessTable / obj.rc / activeGuards，直接抛 RUNTIME_BORROW_VIOLATION，
 * 由外层 try/finally 按 LIFO 正常释放。
 */
export function gcUpgradeGuard(host: GcHost, guard: GcGuardV, site: string): void {
  if (guard.released) {
    throw new Violation("DOUBLE_DROP", `托管对象 ${guard.obj.typeName}#${guard.obj.id} 的守卫 #${guard.id} 已释放，不可升级`, site);
  }
  const domain = guard.obj.domain;
  if (domain.closed) {
    throw new Violation("UAF", `托管对象 ${guard.obj.typeName}#${guard.obj.id} 所属堆域已关闭，不可升级守卫`, site);
  }
  if (guard.mode !== "Reserve") {
    host.assertion(`gcUpgradeGuard 期望 Reserve 态守卫，得到 ${guard.mode} @${site}`);
  }
  const entry = domain.accessTable.get(guard.obj);
  if (entry === undefined || entry.reads <= 0) {
    host.assertion(`gcUpgradeGuard 访问侧表状态不变量破坏：对象 #${guard.obj.id} @${site}`);
  }
  if (entry.write || entry.reads !== 1) {
    throw new Fault(
      "RUNTIME_BORROW_VIOLATION",
      `托管对象 ${guard.obj.typeName}#${guard.obj.id} 的 mut 预订升级为独占写时存在其他活跃借用（${entry.lastSite}，reads=${entry.reads}, write=${entry.write}）`,
      site,
    );
  }
  entry.reads = 0;
  entry.write = true;
  entry.lastSite = site;
  guard.mode = "Write";
  host.recordGoldenEvent?.({
    kind: "gc_guard",
    op: "upgrade",
    guardId: guard.id,
    objId: guard.obj.id,
    mode: "Write",
    site,
  });
}

/**
 * 退出隐式守卫（GC-D7 / FC-1 / FC-2）：
 * 校验未重复释放、域未关闭、严格 LIFO 栈顶；先注销 KB（归零删表项并清 ACCESSED 位），再释放 KA（允许此处归零级联析构）。
 */
export function gcExitGuard(host: GcHost, guard: GcGuardV, site: string): void {
  if (guard.released) {
    throw new Violation("DOUBLE_DROP", `托管对象 ${guard.obj.typeName}#${guard.obj.id} 的守卫 #${guard.id} 被重复释放`, site);
  }
  const domain = guard.obj.domain;
  if (domain.closed) {
    throw new Violation("UAF", `托管对象 ${guard.obj.typeName}#${guard.obj.id} 所属堆域已关闭，不可释放守卫`, site);
  }
  const top = domain.activeGuards[domain.activeGuards.length - 1];
  if (top !== guard) {
    host.assertion(`gcExitGuard 违反严格 LIFO 顺序：栈顶守卫 #${top?.id ?? "none"}，尝试释放 #${guard.id} @${site}`);
  }
  domain.activeGuards.pop();
  guard.released = true;

  // 先注销 KB
  const entry = domain.accessTable.get(guard.obj);
  if (entry === undefined) {
    host.assertion(`gcExitGuard 访问侧表缺失：对象 #${guard.obj.id} @${site}`);
  }
  if (guard.mode === "Write") {
    if (!entry.write || entry.reads !== 0) {
      host.assertion(`gcExitGuard Write 守卫侧表计数不符：reads=${entry.reads}, write=${entry.write} @${site}`);
    }
    domain.accessTable.delete(guard.obj);
    guard.obj.flags &= ~JN_GC_FLAG_ACCESSED;
  } else {
    if (entry.write || entry.reads <= 0) {
      host.assertion(`gcExitGuard ${guard.mode} 守卫侧表计数不符：reads=${entry.reads}, write=${entry.write} @${site}`);
    }
    entry.reads -= 1;
    if (entry.reads === 0) {
      domain.accessTable.delete(guard.obj);
      guard.obj.flags &= ~JN_GC_FLAG_ACCESSED;
    }
  }

  host.recordGoldenEvent?.({
    kind: "gc_guard",
    op: "exit",
    guardId: guard.id,
    objId: guard.obj.id,
    mode: guard.mode,
    site,
  });

  // 再释放 KA（KB 与 activeGuards 已干净，此处允许归零触发级联析构）
  if (guard.hasKa) {
    gcRelease(host, { k: "gc", obj: guard.obj }, site);
  }
}

/**
 * 全写路径 KB 检查点（E-1 永不消除；GC-D8 / FC-1）：
 * 快路径检查对象头 JN_GC_FLAG_ACCESSED；置位时慢路径核对侧表并抛 RUNTIME_BORROW_VIOLATION（同时报告冲突双方位置）。
 */
export function gcWriteCheck(host: GcHost, ref: GcRefV, site: string): GcObj {
  const obj = gcCheckAlive(ref, site);
  if ((obj.flags & JN_GC_FLAG_ACCESSED) === 0) return obj;
  const entry = obj.domain.accessTable.get(obj);
  if (entry === undefined) {
    host.assertion(`gcWriteCheck 标志位与访问侧表不一致：对象 ${obj.typeName}#${obj.id} 置 ACCESSED 但侧表缺失 @${site}`);
  }
  throw new Fault(
    "RUNTIME_BORROW_VIOLATION",
    `写入托管对象 ${obj.typeName}#${obj.id} 与活跃借用（${entry.lastSite}，reads=${entry.reads}, write=${entry.write}）冲突`,
    site,
  );
}

// ---------------------------------------------------------------------------
// 访问、位置投影与原位覆写（GC-D5）
// ---------------------------------------------------------------------------

export function gcDerefVal(ref: GcRefV, site: string): Value {
  const obj = gcCheckAlive(ref, site);
  return obj.cell.value;
}

/** 取托管对象载荷位置（由 gen.ts 锚定 O 后构造 Loc，用于 *g、g.f、g[i]、g.mut_m()、*g = rhs 原位读写） */
export function gcPlaceLoc(ref: GcRefV, site: string, hostRoot: Cell | null = null): Loc {
  const obj = gcCheckAlive(ref, site);
  return hostRoot !== null && hostRoot !== obj.cell
    ? { k: "loc", cell: obj.cell, gen: obj.cell.gen, path: [], root: hostRoot }
    : { k: "loc", cell: obj.cell, gen: obj.cell.gen, path: [] };
}

/** `*g = rhs` 原位整值覆写原语（core/02 §2.3.1 / §3.1 #7；GC-D5 / GC-D8）：先过 KB 写检查点，保持对象身份、rc 与弱表项不变，先写后析构旧值 */
export function gcOverwriteInPlace(host: GcHost, ref: GcRefV, newVal: Value, site: string): void {
  const obj = gcWriteCheck(host, ref, site);
  const next = host.coerceCellWrite(obj.cell, newVal, site);
  const old = obj.cell.state === "alive" ? obj.cell.value : undefined;
  const hadOld = obj.cell.state === "alive";
  obj.cell.value = next;
  obj.cell.state = "alive";
  if (hadOld) {
    // 设计卡 §4.2 A 机制 2 镜像保根：脱离原宿主的复合旧值在 dropValue 期间挂接瞬态复合根，finally 摘除
    if (obj.typeIdx > 0 && !obj.domain.closed) {
      const transientCell = new Cell(host.nextCellId(), `<overwrite_old ${obj.typeName}#${obj.id}>`, old, "alive", false, site, null);
      const transientRoot = gcCompLink(
        obj.domain,
        transientCell,
        obj.typeIdx,
        "stack_temp",
        `<overwrite_old ${obj.typeName}#${obj.id}>`,
        site,
        host,
        obj.typeDicts,
      );
      try {
        host.dropValue(old, site);
      } finally {
        gcCompUnlink(obj.domain, transientRoot, site, host);
      }
    } else {
      host.dropValue(old, site);
    }
  }
}

// ---------------------------------------------------------------------------
// 按需弱侧表与 C15 观测规范化（next/03 §5；GC-D4 / FC-6）
// ---------------------------------------------------------------------------

/** `obj.weak()`：同对象 1:1 复用表项、不动 rc、置 HAS_WEAK（gc fn 拒绝） */
export function gcWeakCreate(host: GcHost, ref: GcRefV, site: string): GcWeakV {
  const obj = gcCheckAlive(ref, site);
  if (obj.isFn) {
    throw new TypeConfusion(`jrt：gc fn 不支持 .weak()（G-44）@${site}`);
  }
  const wt = obj.domain.weakTable;
  if (obj.weakEntryIdx >= 0) {
    const existing = wt.entries[obj.weakEntryIdx];
    if (existing === undefined || existing.obj !== obj) {
      host.assertion(`gcWeakCreate 内部不变量破坏：对象 #${obj.id} 弱表项 ${obj.weakEntryIdx} 不一致 @${site}`);
    }
    host.recordGoldenEvent?.({
      kind: "gc_weak",
      op: "create",
      objId: obj.id,
      entryIdx: obj.weakEntryIdx,
      gen: existing.gen,
      site,
    });
    return { k: "gc_weak", entryIdx: obj.weakEntryIdx, gen: existing.gen, domain: obj.domain };
  }
  let idx: number;
  if (wt.free.length > 0) {
    idx = wt.free.pop()!;
    const reused = wt.entries[idx];
    if (reused === undefined || reused.retired || reused.obj !== null) {
      host.assertion(`gcWeakCreate 内部不变量破坏：空闲弱表项 ${idx} 状态非法（retired=${reused?.retired}）@${site}`);
    }
    reused.obj = obj;
  } else {
    idx = wt.entries.length;
    if (idx >= JN_GC_WEAK_NULL_IDX) {
      throw new Fault("OUT_OF_MEMORY", "托管堆弱侧表容量耗尽", site);
    }
    wt.entries.push({ obj, gen: 1, retired: false });
  }
  obj.weakEntryIdx = idx;
  obj.flags |= JN_GC_FLAG_HAS_WEAK;
  const gen = wt.entries[idx]!.gen;
  host.recordGoldenEvent?.({
    kind: "gc_weak",
    op: "create",
    objId: obj.id,
    entryIdx: idx,
    gen,
    site,
  });
  return { k: "gc_weak", entryIdx: idx, gen, domain: obj.domain };
}

/** 对象归零进入析构时 O(1) 失效弱表项，推进代际或触顶 genMax 永久退役（GC-D4 / M-V4-02） */
export function gcWeakInvalidate(host: GcHost, obj: GcObj, site: string): void {
  const idx = obj.weakEntryIdx;
  if (idx < 0) return;
  const wt = obj.domain.weakTable;
  const entry = wt.entries[idx];
  if (entry === undefined) {
    host.assertion(`gcWeakInvalidate 内部不变量破坏：弱表项 ${idx} 缺失 @${site}`);
  }
  const prevGen = entry.gen;
  entry.obj = null;
  obj.weakEntryIdx = -1;
  if (entry.gen < wt.genMax) {
    entry.gen += 1;
    wt.free.push(idx);
  } else {
    entry.retired = true;
  }
  host.recordGoldenEvent?.({
    kind: "gc_weak",
    op: "invalidate",
    objId: obj.id,
    entryIdx: idx,
    gen: prevGen,
    site,
  });
}

function normWeakSlot(w: GcWeakV): void {
  w.entryIdx = JN_GC_WEAK_NULL_IDX;
  w.gen = 0;
}

/** 不修改槽位的只读活性判定（供轨迹观测与内部辅助） */
export function gcWeakIsLiveReadOnly(w: GcWeakV | null): boolean {
  if (w === null || w.entryIdx === JN_GC_WEAK_NULL_IDX) return false;
  if (w.domain.closed) return false;
  const entry = w.domain.weakTable.entries[w.entryIdx];
  if (entry === undefined || entry.obj === null || entry.gen !== w.gen) return false;
  return (entry.obj.flags & JN_GC_FLAG_DEAD) === 0 && entry.obj.rc > 0;
}

/** `w.upgrade() -> gc? T`：有效则 retain 返回强引用（溢出抛 REFCOUNT_OVERFLOW），失效按 C15 规范化返回 null */
export function gcWeakUpgrade(
  w: GcWeakV | null,
  currentDomain: JnGcHeapDomain,
  site: string,
  host?: GcHost,
): GcRefV | null {
  if (w === null || w.entryIdx === JN_GC_WEAK_NULL_IDX) return null;
  if (w.domain !== currentDomain || w.domain.closed) {
    throw new Violation("UAF", `gc(weak) 所属托管堆域 #${w.domain.id} 已关闭或不匹配当前域 #${currentDomain.id}`, site);
  }
  const entryIdx = w.entryIdx;
  const gen = w.gen;
  const entry = w.domain.weakTable.entries[entryIdx];
  if (entry === undefined || entry.obj === null || entry.gen !== gen || (entry.obj.flags & JN_GC_FLAG_DEAD) !== 0) {
    normWeakSlot(w);
    host?.recordGoldenEvent?.({
      kind: "gc_weak",
      op: "upgrade",
      objId: 0,
      entryIdx,
      gen,
      ok: false,
      site,
    });
    return null;
  }
  const out = gcRetain({ k: "gc", obj: entry.obj }, site, host, "upgrade");
  host?.recordGoldenEvent?.({
    kind: "gc_weak",
    op: "upgrade",
    objId: entry.obj.id,
    entryIdx,
    gen,
    ok: true,
    site,
  });
  return out;
}

/** `w.is_alive() -> bool`：不动 rc；失效按 C15 规范化并返回 false */
export function gcWeakIsAlive(w: GcWeakV | null, currentDomain: JnGcHeapDomain, site: string): boolean {
  if (w === null || w.entryIdx === JN_GC_WEAK_NULL_IDX) return false;
  if (w.domain !== currentDomain || w.domain.closed) {
    throw new Violation("UAF", `gc(weak) 所属托管堆域 #${w.domain.id} 已关闭或不匹配当前域 #${currentDomain.id}`, site);
  }
  const entry = w.domain.weakTable.entries[w.entryIdx];
  if (entry === undefined || entry.obj === null || entry.gen !== w.gen || (entry.obj.flags & JN_GC_FLAG_DEAD) !== 0) {
    normWeakSlot(w);
    return false;
  }
  return true;
}

/** `w1 == w2` / `w == null`：先对两操作数执行 C15 观测规范化，失效与 null 互判相等 */
export function gcWeakEq(
  a: GcWeakV | null,
  b: GcWeakV | null,
  currentDomain: JnGcHeapDomain,
  site: string,
): boolean {
  const liveA = gcWeakIsAlive(a, currentDomain, site);
  const liveB = gcWeakIsAlive(b, currentDomain, site);
  if (!liveA && !liveB) return true;
  if (!liveA || !liveB) return false;
  return a!.entryIdx === b!.entryIdx && a!.gen === b!.gen && a!.domain === b!.domain;
}

// ---------------------------------------------------------------------------
// 强引用身份判等与散列（next/01 §1.2、next/03 §1；FC-8）
// ---------------------------------------------------------------------------

/** `g1 == g2` / `g == null`：对非空操作数先检存活（核对补充 8），再按托管对象身份比较，不解引用内容 */
export function gcRefEq(a: GcRefV | null, b: GcRefV | null, site: string): boolean {
  if (a !== null) gcCheckAlive(a, site);
  if (b !== null) gcCheckAlive(b, site);
  if (a === null || b === null) return a === b;
  return a.obj === b.obj;
}

/** `g.hash()`：先检存活，按终身恒定对象身份计算 64 位散列，与 gcRefEq 恒一致 */
export function gcRefHash(ref: GcRefV, site: string): bigint {
  const obj = gcCheckAlive(ref, site);
  return mixHash64(mixHash64(FNV64_BASIS, BigInt(obj.domain.id)), BigInt(obj.id));
}

// ---------------------------------------------------------------------------
// S2.6：类型描述符表校验与登记（设计卡 §3.3 B、§4.1）
// ---------------------------------------------------------------------------

const ALLOWED_WHITEBOX_CONTAINERS: ReadonlySet<string> = new Set([
  "Vec",
  "SlotBuf",
  "VecDeque",
  "HashMap",
  "LruCache",
]);

function assertNonNegDescIdx(v: unknown, label: string): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
    throw new Error(`defineGcType：${label} 须为非负整数（越界/非法值：${String(v)}）`);
  }
  return v;
}

function assertStrField(v: unknown, label: string): string {
  if (typeof v !== "string") {
    throw new Error(`defineGcType：${label} 须为字符串，得到 ${typeof v}`);
  }
  return v;
}

/** 严格校验单个 RuntimeGcTypeDesc 的 14 种 kind 与必填字段 */
export function validateGcTypeDesc(raw: unknown): RuntimeGcTypeDesc {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("defineGcType：描述符须为非空对象");
  }
  const d = raw as Record<string, unknown>;
  const kind = d.kind;
  if (typeof kind !== "string") {
    throw new Error(`defineGcType：缺少字符串字段 kind`);
  }
  switch (kind) {
    case "none":
      return { kind: "none" };
    case "gc_ref": {
      if (typeof d.nullable !== "boolean") {
        throw new Error(`defineGcType(gc_ref)：缺少 boolean 字段 nullable`);
      }
      return { kind: "gc_ref", nullable: d.nullable };
    }
    case "heap_box": {
      const innerIdx = assertNonNegDescIdx(d.innerIdx, "heap_box.innerIdx");
      return { kind: "heap_box", innerIdx };
    }
    case "struct": {
      const typeKey = assertStrField(d.typeKey, "struct.typeKey");
      if (!Array.isArray(d.fields)) {
        throw new Error(`defineGcType(struct)：缺少数组字段 fields`);
      }
      const fields = d.fields.map((f: unknown, i: number) => {
        if (f === null || typeof f !== "object") throw new Error(`defineGcType(struct.fields[${i}])：须为对象`);
        const fo = f as Record<string, unknown>;
        return {
          name: assertStrField(fo.name, `struct.fields[${i}].name`),
          descIdx: assertNonNegDescIdx(fo.descIdx, `struct.fields[${i}].descIdx`),
        };
      });
      return { kind: "struct", typeKey, fields };
    }
    case "tuple": {
      if (!Array.isArray(d.items)) {
        throw new Error(`defineGcType(tuple)：缺少数组字段 items`);
      }
      const items = d.items.map((it: unknown, i: number) => {
        if (it === null || typeof it !== "object") throw new Error(`defineGcType(tuple.items[${i}])：须为对象`);
        const io = it as Record<string, unknown>;
        return {
          index: assertNonNegDescIdx(io.index, `tuple.items[${i}].index`),
          descIdx: assertNonNegDescIdx(io.descIdx, `tuple.items[${i}].descIdx`),
        };
      });
      return { kind: "tuple", items };
    }
    case "array": {
      if (d.len !== null) assertNonNegDescIdx(d.len, "array.len");
      const elemIdx = assertNonNegDescIdx(d.elemIdx, "array.elemIdx");
      return { kind: "array", len: d.len as number | null, elemIdx };
    }
    case "enum": {
      const typeKey = assertStrField(d.typeKey, "enum.typeKey");
      if (!Array.isArray(d.variants)) {
        throw new Error(`defineGcType(enum)：缺少数组字段 variants`);
      }
      const variants = d.variants.map((vr: unknown, vi: number) => {
        if (vr === null || typeof vr !== "object") throw new Error(`defineGcType(enum.variants[${vi}])：须为对象`);
        const vo = vr as Record<string, unknown>;
        const name = assertStrField(vo.name, `enum.variants[${vi}].name`);
        if (vo.payloadKind !== "tuple" && vo.payloadKind !== "record") {
          throw new Error(`defineGcType(enum.variants[${vi}].payloadKind)：须为 "tuple" 或 "record"`);
        }
        if (!Array.isArray(vo.fields)) {
          throw new Error(`defineGcType(enum.variants[${vi}].fields)：须为数组`);
        }
        const fields = vo.fields.map((f: unknown, fi: number) => {
          if (f === null || typeof f !== "object") throw new Error(`defineGcType(enum.variants[${vi}].fields[${fi}])：须为对象`);
          const fo = f as Record<string, unknown>;
          if (typeof fo.key !== "string" && (typeof fo.key !== "number" || !Number.isSafeInteger(fo.key) || fo.key < 0)) {
            throw new Error(`defineGcType(enum.variants[${vi}].fields[${fi}].key)：须为 string 或非负整数`);
          }
          return {
            key: fo.key as string | number,
            descIdx: assertNonNegDescIdx(fo.descIdx, `enum.variants[${vi}].fields[${fi}].descIdx`),
          };
        });
        return { name, payloadKind: vo.payloadKind as "tuple" | "record", fields };
      });
      return { kind: "enum", typeKey, variants };
    }
    case "nullable": {
      const innerIdx = assertNonNegDescIdx(d.innerIdx, "nullable.innerIdx");
      return { kind: "nullable", innerIdx };
    }
    case "result": {
      const okIdx = assertNonNegDescIdx(d.okIdx, "result.okIdx");
      return { kind: "result", okIdx };
    }
    case "whitebox": {
      if (typeof d.container !== "string" || !ALLOWED_WHITEBOX_CONTAINERS.has(d.container)) {
        throw new Error(`defineGcType(whitebox)：不支持的容器 container="${String(d.container)}"`);
      }
      const elemIdx = assertNonNegDescIdx(d.elemIdx, "whitebox.elemIdx");
      if (d.valIdx !== undefined) {
        const valIdx = assertNonNegDescIdx(d.valIdx, "whitebox.valIdx");
        return {
          kind: "whitebox",
          container: d.container as "Vec" | "SlotBuf" | "VecDeque" | "HashMap" | "LruCache",
          elemIdx,
          valIdx,
        };
      }
      return {
        kind: "whitebox",
        container: d.container as "Vec" | "SlotBuf" | "VecDeque" | "HashMap" | "LruCache",
        elemIdx,
      };
    }
    case "closure_env": {
      const closureId = assertStrField(d.closureId, "closure_env.closureId");
      if (!Array.isArray(d.slots)) {
        throw new Error(`defineGcType(closure_env)：缺少数组字段 slots`);
      }
      const slots = d.slots.map((s: unknown, i: number) => {
        if (s === null || typeof s !== "object") throw new Error(`defineGcType(closure_env.slots[${i}])：须为对象`);
        const so = s as Record<string, unknown>;
        return {
          envIdx: assertNonNegDescIdx(so.envIdx, `closure_env.slots[${i}].envIdx`),
          name: assertStrField(so.name, `closure_env.slots[${i}].name`),
          descIdx: assertNonNegDescIdx(so.descIdx, `closure_env.slots[${i}].descIdx`),
        };
      });
      return { kind: "closure_env", closureId, slots };
    }
    case "erased_heap_dyn": {
      const traitKey = assertStrField(d.traitKey, "erased_heap_dyn.traitKey");
      return { kind: "erased_heap_dyn", traitKey };
    }
    case "erased_heap_fn":
      return { kind: "erased_heap_fn" };
    case "type_param": {
      const paramName = assertStrField(d.paramName, "type_param.paramName");
      const paramIdx = assertNonNegDescIdx(d.paramIdx, "type_param.paramIdx");
      return { kind: "type_param", paramName, paramIdx };
    }
    default:
      throw new Error(`defineGcType：未知 kind "${kind}"`);
  }
}

/** 登记单个运行期 GC 类型描述符（idx=0 固定为 none；支持 struct/enum 顺序前向引用，使用/审计时统一校验表内引用闭环） */
export function defineGcType(domain: JnGcHeapDomain, idx: number, desc: RuntimeGcTypeDesc): void {
  if (typeof idx !== "number" || !Number.isSafeInteger(idx) || idx < 0) {
    throw new Error(`defineGcType：描述符下标 idx=${String(idx)} 非法`);
  }
  if (idx > domain.typeTable.length) {
    throw new Error(`defineGcType：描述符下标 idx=${idx} 越界（当前表长 ${domain.typeTable.length}）`);
  }
  const validated = validateGcTypeDesc(desc);
  if (idx === 0 && validated.kind !== "none") {
    throw new Error(`defineGcType：idx=0 固定保留给 { kind: "none" }，禁止覆盖为 "${validated.kind}"`);
  }
  domain.typeTable[idx] = validated;
}

/** 按下标查表并严格检边界（失败关闭） */
export function lookupGcTypeDesc(host: GcHost, domain: JnGcHeapDomain, typeIdx: number, site: string): RuntimeGcTypeDesc {
  if (typeof typeIdx !== "number" || !Number.isSafeInteger(typeIdx) || typeIdx < 0 || typeIdx >= domain.typeTable.length) {
    host.assertion(`GC 描述符下标越界：typeIdx=${String(typeIdx)}（typeTable.length=${domain.typeTable.length}）@${site}`);
  }
  const desc = domain.typeTable[typeIdx];
  if (desc === undefined) {
    host.assertion(`GC 描述符表存在空洞：typeIdx=${typeIdx} @${site}`);
  }
  return desc;
}

/** 校验整张 typeTable 无空洞且所有内部 descIdx 引用均在合法范围内 */
export function validateGcTypeTable(host: GcHost, domain: JnGcHeapDomain, site: string): void {
  const len = domain.typeTable.length;
  const checkRef = (refIdx: number, owner: string): void => {
    if (!Number.isSafeInteger(refIdx) || refIdx < 0 || refIdx >= len || domain.typeTable[refIdx] === undefined) {
      host.assertion(`GC 描述符表引用越界：${owner} 指向不存在的 descIdx=${refIdx}（表长 ${len}）@${site}`);
    }
  };
  for (let i = 0; i < len; i++) {
    const d = domain.typeTable[i];
    if (d === undefined) host.assertion(`GC 描述符表存在空洞：idx=${i} @${site}`);
    switch (d.kind) {
      case "heap_box":
      case "nullable":
        checkRef(d.innerIdx, `typeTable[${i}](${d.kind}).innerIdx`);
        break;
      case "struct":
        for (const f of d.fields) checkRef(f.descIdx, `typeTable[${i}](struct ${d.typeKey}.${f.name})`);
        break;
      case "tuple":
        for (const it of d.items) checkRef(it.descIdx, `typeTable[${i}](tuple.${it.index})`);
        break;
      case "array":
        checkRef(d.elemIdx, `typeTable[${i}](array).elemIdx`);
        break;
      case "enum":
        for (const vr of d.variants) {
          for (const f of vr.fields) checkRef(f.descIdx, `typeTable[${i}](enum ${d.typeKey}.${vr.name}.${String(f.key)})`);
        }
        break;
      case "result":
        checkRef(d.okIdx, `typeTable[${i}](result).okIdx`);
        break;
      case "whitebox":
        checkRef(d.elemIdx, `typeTable[${i}](whitebox ${d.container}).elemIdx`);
        if (d.valIdx !== undefined) checkRef(d.valIdx, `typeTable[${i}](whitebox ${d.container}).valIdx`);
        break;
      case "closure_env":
        for (const s of d.slots) checkRef(s.descIdx, `typeTable[${i}](closure_env ${d.closureId}.${s.name})`);
        break;
      case "none":
      case "gc_ref":
      case "erased_heap_dyn":
      case "erased_heap_fn":
      case "type_param":
        break;
    }
  }
}

// ---------------------------------------------------------------------------
// S2.6：影子帧链与复合根双向链表原语（设计卡 §4.1）
// ---------------------------------------------------------------------------

export function isGcObjEntity(x: unknown): x is GcObj {
  return (
    x !== null &&
    typeof x === "object" &&
    !("k" in x) &&
    "id" in x &&
    "rc" in x &&
    "flags" in x &&
    "domain" in x &&
    "cell" in x
  );
}

/** 压入新影子帧（LIFO 单链） */
export function gcShadowPush(
  host: GcHost,
  domain: JnGcHeapDomain,
  fnName: string,
  count: number,
  slotNames: readonly string[],
  site: string,
  slotKinds?: readonly string[],
): JnGcShadowFrame {
  if (!Number.isSafeInteger(count) || count < 0) {
    host.assertion(`gcShadowPush：非法槽位数 count=${String(count)} @${site}`);
  }
  const frame: JnGcShadowFrame = {
    id: domain.nextShadowFrameId++,
    fnName,
    site,
    prev: domain.shadowTop,
    count,
    slots: new Array<GcObj | null>(count).fill(null),
    slotNames: slotNames.length === count ? [...slotNames] : Array.from({ length: count }, (_, i) => slotNames[i] ?? `s${i}`),
    slotKinds: slotKinds !== undefined && slotKinds.length === count ? [...slotKinds] : new Array<string>(count).fill("direct_local"),
    boundCells: new Array<Cell | null>(count).fill(null),
    popped: false,
  };
  domain.shadowTop = frame;
  host.recordGoldenEvent?.({
    kind: "gc_shadow",
    op: "push",
    frameId: frame.id,
    fnName,
    site,
  });
  return frame;
}

/** 写入或清零影子槽（val 为 null/undefined 时清零；非空时须为 GcRefV / GcGuardV / GcObj，禁止传入 Box，FC-11） */
export function gcShadowSet(
  host: GcHost,
  frame: JnGcShadowFrame,
  slotIdx: number,
  val: Value | GcObj,
  site: string,
): void {
  if (frame.popped) {
    host.assertion(`gcShadowSet：影子帧 #${frame.id}(${frame.fnName}) 已弹出 @${site}`);
  }
  if (!Number.isSafeInteger(slotIdx) || slotIdx < 0 || slotIdx >= frame.count) {
    host.assertion(`gcShadowSet：槽位下标越界 slotIdx=${slotIdx}（count=${frame.count}）@${site}`);
  }
  let target: GcObj | null = null;
  if (val === null || val === undefined) {
    target = null;
  } else if (isGcObjEntity(val)) {
    target = val;
  } else if (typeof val === "object" && "k" in val && val.k === "gc") {
    target = val.obj;
  } else if (typeof val === "object" && "k" in val && val.k === "gc_guard") {
    target = val.released ? null : val.obj;
  } else {
    host.assertion(`FC-11：gcShadowSet 仅接受 GcRefV / GcGuardV / GcObj / null，禁止传入非托管对象 @${site}`);
  }
  frame.slots[slotIdx] = target;
  host.recordGoldenEvent?.({
    kind: "gc_shadow",
    op: "set",
    frameId: frame.id,
    slotIdx,
    objId: target !== null ? target.id : null,
    site,
  });
}

/** 绑定影子槽对应的 jrt 侧 Cell（供悬根判据 ③ 独立核对死槽与 mut 覆写同步） */
export function gcShadowBindCell(
  host: GcHost,
  frame: JnGcShadowFrame,
  slotIdx: number,
  cell: Cell | null,
  site: string,
): void {
  if (frame.popped) {
    host.assertion(`gcShadowBindCell：影子帧 #${frame.id}(${frame.fnName}) 已弹出 @${site}`);
  }
  if (!Number.isSafeInteger(slotIdx) || slotIdx < 0 || slotIdx >= frame.count) {
    host.assertion(`gcShadowBindCell：槽位下标越界 slotIdx=${slotIdx}（count=${frame.count}）@${site}`);
  }
  frame.boundCells[slotIdx] = cell;
}

/** 弹出当前栈顶影子帧（严格 LIFO） */
export function gcShadowPop(
  host: GcHost,
  domain: JnGcHeapDomain,
  frame: JnGcShadowFrame,
  site: string,
): void {
  if (frame.popped) {
    host.assertion(`gcShadowPop：影子帧 #${frame.id}(${frame.fnName}) 被重复弹出 @${site}`);
  }
  if (domain.shadowTop !== frame) {
    host.assertion(`gcShadowPop：违反严格 LIFO 顺序，栈顶为 #${domain.shadowTop?.id ?? "none"}，尝试弹出 #${frame.id} @${site}`);
  }
  domain.shadowTop = frame.prev;
  frame.popped = true;
  host.recordGoldenEvent?.({
    kind: "gc_shadow",
    op: "pop",
    frameId: frame.id,
    fnName: frame.fnName,
    site,
  });
}

/** O(1) 头插复合根到双向链表（设计卡 §4.1） */
export function gcCompLink(
  domain: JnGcHeapDomain,
  target: Cell | HandleTableAuditView,
  typeIdx: number,
  hostKind: CompositeRootHostKind,
  hostName: string,
  site: string,
  host?: GcHost,
  typeDicts?: readonly Value[],
): JnGcCompositeRoot {
  const node: JnGcCompositeRoot = {
    id: domain.nextCompositeRootId++,
    hostKind,
    hostName,
    site,
    target,
    typeIdx,
    ...(typeDicts !== undefined ? { typeDicts } : {}),
    prev: null,
    next: domain.compositeRootsHead,
    unlinked: false,
  };
  if (domain.compositeRootsHead !== null) {
    domain.compositeRootsHead.prev = node;
  }
  domain.compositeRootsHead = node;
  host?.recordGoldenEvent?.({
    kind: "gc_comp_root",
    op: "link",
    rootId: node.id,
    hostKind,
    hostName,
    typeIdx,
    site,
  });
  return node;
}

/** O(1) 任意顺序从双向链表摘除复合根（幂等保护） */
export function gcCompUnlink(
  domain: JnGcHeapDomain,
  node: JnGcCompositeRoot,
  site: string,
  host?: GcHost,
): void {
  if (node.unlinked) return;
  if (node.prev !== null) {
    node.prev.next = node.next;
  } else if (domain.compositeRootsHead === node) {
    domain.compositeRootsHead = node.next;
  }
  if (node.next !== null) {
    node.next.prev = node.prev;
  }
  node.prev = null;
  node.next = null;
  node.unlinked = true;
  host?.recordGoldenEvent?.({
    kind: "gc_comp_root",
    op: "unlink",
    rootId: node.id,
    hostKind: node.hostKind,
    hostName: node.hostName,
    typeIdx: node.typeIdx,
    site,
  });
}

// ---------------------------------------------------------------------------
// S2.6 / S2.7 唯一共用标记与拆边遍历引擎（设计卡 §5.1、FC-6、FC-11、FC-12）
// ---------------------------------------------------------------------------

/** FC-11：唯一 visit 入口——断言参数必为 GcObj（绝不接受 Box 或 GcRefV），置 MARKED 位并压入 domain.markStack */
export function visitGcObj(
  host: GcHost,
  domain: JnGcHeapDomain,
  obj: GcObj,
  markedSet: Set<GcObj>,
  site: string,
): void {
  if (!isGcObjEntity(obj)) {
    host.assertion(`FC-11：visitGcObj 仅接受 GcObj 实体，禁止传入 Box 或其他值 @${site}`);
  }
  if (obj.domain !== domain || (obj.flags & JN_GC_FLAG_DEAD) !== 0 || obj.rc <= 0) return;
  if ((obj.flags & JN_GC_FLAG_MARKED) === 0) {
    obj.flags |= JN_GC_FLAG_MARKED;
    markedSet.add(obj);
    domain.markStack.push({ kind: "gc_obj", obj });
  }
}

interface DescWorkItem {
  readonly container: object;
  readonly key: string | number;
  readonly value: Value;
  readonly desc: RuntimeGcTypeDesc;
  readonly path: string;
  readonly typeDicts?: readonly Value[];
  readonly clearFn: () => void;
}

/**
 * 唯一共享描述符遍历核心（显式工作栈，零 JS 栈递归，FC-11）：
 * traceByDesc、detachByDesc 与 gcMarkFromRoots 全部复用同一份 14 种 kind 分派逻辑。
 */
function walkDescSlotsIterative(
  host: GcHost,
  domain: JnGcHeapDomain,
  rootItem: DescWorkItem,
  onSlot: (slot: GcEdgeSlotRef) => void,
  site: string,
  filter?: GcTraceFilter,
  isDetach = false,
): void {
  const stack: DescWorkItem[] = [rootItem];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    const { container, key, value, desc, path, typeDicts, clearFn } = cur;
    switch (desc.kind) {
      case "none":
        break;

      case "gc_ref": {
        if (value === null || value === undefined) break;
        if (typeof value === "object" && "k" in value) {
          if (value.k === "gc") {
            if (!isGcObjEntity(value.obj)) {
              host.assertion(`FC-11：gc_ref 槽位 ${path} 内目标不是 GcObj @${site}`);
            }
            onSlot({ container, key, path, target: value.obj, clearSlot: clearFn });
            break;
          }
          if (value.k === "gc_guard") {
            if (!value.released && value.hasKa) {
              if (!isGcObjEntity(value.obj)) {
                host.assertion(`FC-11：gc_guard 槽位 ${path} 内目标不是 GcObj @${site}`);
              }
              onSlot({ container, key, path, target: value.obj, clearSlot: clearFn });
            }
            break;
          }
          if (value.k === "box") {
            host.assertion(`FC-11：gc_ref 描述符在 ${path} 遇到 Box，严禁对 Box 本体调用 visit @${site}`);
          }
          if (value.k === "view") {
            host.assertion(`gc_ref 描述符在 ${path} 遇到非拥有视图 View（设计卡 §3.3 B 失败关闭）@${site}`);
          }
        }
        host.assertion(`gc_ref 描述符在 ${path} 遇到非托管引用值 @${site}`);
      }

      case "heap_box": {
        if (value === null || value === undefined) break;
        if (filter?.omitBoxPenetration === true) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "box") {
          host.assertion(`heap_box 描述符在 ${path} 期望 Box @${site}`);
        }
        const b = value as Box;
        if (!b.res.live || b.cell.state !== "alive") break;
        const innerDesc = lookupGcTypeDesc(host, domain, desc.innerIdx, site);
        stack.push({
          container: b.cell,
          key: "value",
          value: b.cell.value,
          desc: innerDesc,
          path: `${path}.*box`,
          typeDicts: b.typeDicts ?? typeDicts,
          clearFn: () => {
            b.cell.value = null;
          },
        });
        break;
      }

      case "struct": {
        if (value === null || value === undefined) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "rec") {
          host.assertion(`struct 描述符(${desc.typeKey}) 在 ${path} 期望 Rec @${site}`);
        }
        const r = value as Rec;
        const nextDicts = r.dicts ?? typeDicts;
        for (let i = desc.fields.length - 1; i >= 0; i--) {
          const f = desc.fields[i]!;
          if (isDetach && filter?.omitDetachField === f.name) continue;
          if (r.mv.has(f.name)) continue;
          const fDesc = lookupGcTypeDesc(host, domain, f.descIdx, site);
          const fk = f.name;
          stack.push({
            container: r.f,
            key: fk,
            value: r.f[fk],
            desc: fDesc,
            path: `${path}.${fk}`,
            typeDicts: nextDicts,
            clearFn: () => {
              r.f[fk] = null;
            },
          });
        }
        break;
      }

      case "tuple": {
        if (value === null || value === undefined) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "rec") {
          host.assertion(`tuple 描述符在 ${path} 期望 Rec @${site}`);
        }
        const r = value as Rec;
        const nextDicts = r.dicts ?? typeDicts;
        for (let i = desc.items.length - 1; i >= 0; i--) {
          const it = desc.items[i]!;
          const fk = String(it.index);
          if (r.mv.has(fk)) continue;
          const fDesc = lookupGcTypeDesc(host, domain, it.descIdx, site);
          stack.push({
            container: r.f,
            key: fk,
            value: r.f[fk],
            desc: fDesc,
            path: `${path}.${fk}`,
            typeDicts: nextDicts,
            clearFn: () => {
              r.f[fk] = null;
            },
          });
        }
        break;
      }

      case "array": {
        if (value === null || value === undefined) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "rec") {
          host.assertion(`array 描述符在 ${path} 期望 Rec @${site}`);
        }
        const r = value as Rec;
        const elemDesc = lookupGcTypeDesc(host, domain, desc.elemIdx, site);
        const keys = desc.len !== null ? Array.from({ length: desc.len }, (_, i) => String(i)) : Object.keys(r.f);
        for (let i = keys.length - 1; i >= 0; i--) {
          const fk = keys[i]!;
          if (!(fk in r.f) || r.mv.has(fk)) continue;
          stack.push({
            container: r.f,
            key: fk,
            value: r.f[fk],
            desc: elemDesc,
            path: `${path}[${fk}]`,
            typeDicts,
            clearFn: () => {
              r.f[fk] = null;
            },
          });
        }
        break;
      }

      case "enum": {
        if (value === null || value === undefined) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "enum") {
          host.assertion(`enum 描述符(${desc.typeKey}) 在 ${path} 期望 EnumV @${site}`);
        }
        const ev = value as EnumV;
        const vr = desc.variants.find((x) => x.name === ev.v);
        if (vr === undefined) break;
        const nextDicts = ev.dicts ?? typeDicts;
        for (let i = vr.fields.length - 1; i >= 0; i--) {
          const f = vr.fields[i]!;
          let pIdx: number | null = null;
          if (typeof f.key === "number") {
            pIdx = f.key;
          } else {
            pIdx = host.resolveEnumRecordFieldIndex?.(ev.t, ev.v, f.key) ?? null;
            if (pIdx === null && /^\d+$/.test(f.key)) pIdx = Number(f.key);
          }
          if (pIdx === null) {
            host.assertion(`enum 描述符(${desc.typeKey}.${ev.v}) 无法解析记录变体字段 "${String(f.key)}" 的位置下标 @${site}`);
          }
          if (ev.mv?.has(String(pIdx)) === true) continue;
          if (pIdx < 0 || pIdx >= ev.p.length) continue;
          const fDesc = lookupGcTypeDesc(host, domain, f.descIdx, site);
          const idxCapture = pIdx;
          stack.push({
            container: ev.p,
            key: idxCapture,
            value: ev.p[idxCapture],
            desc: fDesc,
            path: `${path}.${ev.v}[${idxCapture}]`,
            typeDicts: nextDicts,
            clearFn: () => {
              ev.p[idxCapture] = null;
            },
          });
        }
        break;
      }

      case "nullable": {
        if (value === null || value === undefined) break;
        const innerDesc = lookupGcTypeDesc(host, domain, desc.innerIdx, site);
        stack.push({ container, key, value, desc: innerDesc, path: `${path}?`, typeDicts, clearFn });
        break;
      }

      case "result": {
        if (value === null || value === undefined) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "res") {
          host.assertion(`result 描述符在 ${path} 期望 ResV @${site}`);
        }
        const rv = value as ResV;
        if (!rv.ok || rv.mv === true) break;
        const okDesc = lookupGcTypeDesc(host, domain, desc.okIdx, site);
        stack.push({
          container: rv,
          key: "v",
          value: rv.v,
          desc: okDesc,
          path: `${path}.ok`,
          typeDicts,
          clearFn: () => {
            (rv as { v: Value }).v = null;
          },
        });
        break;
      }

      case "whitebox": {
        if (value === null || value === undefined) break;
        const elemDesc = lookupGcTypeDesc(host, domain, desc.elemIdx, site);
        switch (desc.container) {
          case "Vec": {
            if (typeof value !== "object" || !("k" in value) || value.k !== "vec") {
              host.assertion(`whitebox(Vec) 描述符在 ${path} 期望 VecV @${site}`);
            }
            const vv = value as VecV;
            if (!vv.buf.res.live) break;
            const nextDicts = vv.dicts ?? typeDicts;
            for (let i = vv.buf.cells.length - 1; i >= 0; i--) {
              const c = vv.buf.cells[i]!;
              if (c.state !== "alive") continue;
              stack.push({
                container: c,
                key: "value",
                value: c.value,
                desc: elemDesc,
                path: `${path}[${i}]`,
                typeDicts: nextDicts,
                clearFn: () => {
                  c.value = null;
                },
              });
            }
            break;
          }
          case "SlotBuf": {
            if (typeof value !== "object" || !("k" in value) || value.k !== "slotbuf") {
              host.assertion(`whitebox(SlotBuf) 描述符在 ${path} 期望 SlotBufV @${site}`);
            }
            const sb = value as SlotBufV;
            if (!sb.res.live) break;
            const nextDicts = sb.dicts ?? typeDicts;
            for (let i = sb.cells.length - 1; i >= 0; i--) {
              const c = sb.cells[i];
              if (c === null || c === undefined || c.state !== "alive") continue;
              stack.push({
                container: c,
                key: "value",
                value: c.value,
                desc: elemDesc,
                path: `${path}[${i}]`,
                typeDicts: nextDicts,
                clearFn: () => {
                  c.value = null;
                },
              });
            }
            break;
          }
          case "VecDeque":
          case "HashMap":
          case "LruCache":
            host.assertion(`whitebox(${desc.container}) 尚未接入 jrt 原生载体，拒绝静默跳过 @${site}`);
        }
        break;
      }

      case "closure_env": {
        if (value === null || value === undefined) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "hfn") {
          host.assertion(`closure_env 描述符(${desc.closureId}) 在 ${path} 期望 HfnV @${site}`);
        }
        const hfn = value as HfnV;
        const nextDicts = hfn.dicts ?? typeDicts;
        for (let i = desc.slots.length - 1; i >= 0; i--) {
          const s = desc.slots[i]!;
          const c = hfn.env[s.envIdx];
          if (c === undefined || !c.owned || c.state !== "alive") continue;
          const sDesc = lookupGcTypeDesc(host, domain, s.descIdx, site);
          stack.push({
            container: c,
            key: "value",
            value: c.value,
            desc: sDesc,
            path: `${path}.env[${s.envIdx}:${s.name}]`,
            typeDicts: nextDicts,
            clearFn: () => {
              c.value = null;
            },
          });
        }
        break;
      }

      case "erased_heap_dyn": {
        if (value === null || value === undefined) break;
        if (filter?.omitBoxPenetration === true) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "box") {
          host.assertion(`erased_heap_dyn 描述符(${desc.traitKey}) 在 ${path} 期望 Box @${site}`);
        }
        const b = value as Box;
        if (!b.res.live || b.cell.state !== "alive") break;
        if (b.gcTypeIdx === undefined) {
          host.assertion(`FC-6：heap dyn(${desc.traitKey}) 的 Box 在 ${path} 缺少具体类型 gcTypeIdx @${site}`);
        }
        if (b.gcTypeIdx === 0) break;
        const concreteDesc = lookupGcTypeDesc(host, domain, b.gcTypeIdx, site);
        stack.push({
          container: b.cell,
          key: "value",
          value: b.cell.value,
          desc: concreteDesc,
          path: `${path}.*dyn`,
          typeDicts: b.typeDicts ?? typeDicts,
          clearFn: () => {
            b.cell.value = null;
          },
        });
        break;
      }

      case "erased_heap_fn": {
        if (value === null || value === undefined) break;
        if (filter?.omitBoxPenetration === true) break;
        if (typeof value !== "object" || !("k" in value) || value.k !== "box") {
          host.assertion(`erased_heap_fn 描述符在 ${path} 期望 Box @${site}`);
        }
        const b = value as Box;
        if (!b.res.live || b.cell.state !== "alive") break;
        const inner = b.cell.value;
        if (inner === null || typeof inner !== "object" || !("k" in inner) || inner.k !== "hfn") {
          host.assertion(`erased_heap_fn 描述符在 ${path} 的 Box 载荷期望 HfnV @${site}`);
        }
        const hfn = inner as HfnV;
        if (hfn.envTypeIdx === undefined) {
          host.assertion(`FC-6：heap fn 在 ${path} 缺少 envTypeIdx @${site}`);
        }
        if (hfn.envTypeIdx === 0) break;
        const envDesc = lookupGcTypeDesc(host, domain, hfn.envTypeIdx, site);
        stack.push({
          container: b.cell,
          key: "value",
          value: hfn,
          desc: envDesc,
          path: `${path}.*hfn`,
          typeDicts: hfn.dicts ?? b.typeDicts ?? typeDicts,
          clearFn: () => {
            b.cell.value = null;
          },
        });
        break;
      }

      case "type_param": {
        const dictVal = typeDicts?.[desc.paramIdx];
        if (
          dictVal === undefined ||
          dictVal === null ||
          typeof dictVal !== "object" ||
          !("k" in dictVal) ||
          dictVal.k !== "tdict"
        ) {
          host.assertion(`FC-6：type_param ${desc.paramName}#${desc.paramIdx} 在 ${path} 运行期缺少类型字典 __td @${site}`);
        }
        const td = dictVal as TypeDict;
        if (td.gcDesc === undefined) {
          host.assertion(`FC-6：type_param ${desc.paramName}#${desc.paramIdx} 在 ${path} 运行期缺少 __td.gcDesc @${site}`);
        }
        if (td.gcDesc === 0) break;
        const resolvedDesc = typeof td.gcDesc === "number" ? lookupGcTypeDesc(host, domain, td.gcDesc, site) : validateGcTypeDesc(td.gcDesc);
        stack.push({ container, key, value, desc: resolvedDesc, path: `${path}<${desc.paramName}>`, typeDicts, clearFn });
        break;
      }
    }
  }
}

/** 唯一描述符追踪入口：收集某个宿主值下由 typeIdx 产出的全部强 gc 槽位（零 JS 栈递归） */
export function traceByDesc(
  host: GcHost,
  domain: JnGcHeapDomain,
  container: object,
  key: string | number,
  value: Value,
  typeIdx: number,
  path: string,
  site: string,
  opts?: { readonly filter?: GcTraceFilter; readonly typeDicts?: readonly Value[] },
): GcEdgeSlotRef[] {
  const desc = lookupGcTypeDesc(host, domain, typeIdx, site);
  const out: GcEdgeSlotRef[] = [];
  walkDescSlotsIterative(
    host,
    domain,
    {
      container,
      key,
      value,
      desc,
      path,
      typeDicts: opts?.typeDicts,
      clearFn: () => {},
    },
    (slot) => out.push(slot),
    site,
    opts?.filter,
    false,
  );
  return out;
}

/**
 * 唯一拆边入口（设计卡 §5.1，S2.6 非破坏性审计对账与 S2.7 第 4 步真拆共用）：
 * 与 traceByDesc 共享同一份显式工作栈与 14 种 kind 分派逻辑，绝不释放原生 Box / Vec / SlotBuf 壳。
 */
export function detachByDesc(
  host: GcHost,
  domain: JnGcHeapDomain,
  obj: GcObj,
  desc: RuntimeGcTypeDesc,
  onEdge: (slot: GcEdgeSlotRef) => void,
  site: string,
  filter?: GcTraceFilter,
): void {
  if (!isGcObjEntity(obj)) {
    host.assertion(`FC-11：detachByDesc 仅接受 GcObj 实体 @${site}`);
  }
  if (obj.cell.state !== "alive") return;
  if (obj.isFn) {
    const v = obj.cell.value;
    if (v !== null && typeof v === "object" && "k" in v && v.k === "hfn" && v.envTypeIdx === undefined) {
      host.assertion(`FC-6：gc fn #${obj.id} 缺少 envTypeIdx @${site}`);
    }
  }
  walkDescSlotsIterative(
    host,
    domain,
    {
      container: obj.cell,
      key: "value",
      value: obj.cell.value,
      desc,
      path: `${obj.typeName}#${obj.id}`,
      clearFn: () => {
        obj.cell.value = null;
      },
    },
    onEdge,
    site,
    filter,
    true,
  );
}

/**
 * 唯一全根标记入口（设计卡 §5.1，S2.6 审计以 clearMarksAfter=true 复用，S2.7 后备清扫以 clearMarksAfter=false 复用）：
 * 扫描 shadowTop 与 compositeRootsHead（含句柄表 Live 与 Deferred 表项，FC-12），
 * 经 domain.markStack 与 typeTable 迭代置位 JN_GC_FLAG_MARKED（零 JS 栈递归，FC-11）。
 */
export function gcMarkFromRoots(
  host: GcHost,
  domain: JnGcHeapDomain,
  opts: { readonly clearMarksAfter: boolean; readonly site?: string; readonly traceFilter?: GcTraceFilter },
): GcMarkResult {
  const site = opts.site ?? "<gcMarkFromRoots>";
  const filter = opts.traceFilter;
  const marked = new Set<GcObj>();
  const directRoots = new Set<GcObj>();

  // 防御：开始标记前工作栈必须为空
  domain.markStack.length = 0;

  try {
    // 1) 扫描影子帧链（shadowTop）
    for (let frame = domain.shadowTop; frame !== null; frame = frame.prev) {
      for (let i = 0; i < frame.count; i++) {
        if (filter?.omitShadowSlot?.(frame, i) === true) continue;
        const o = frame.slots[i];
        if (o !== null && o !== undefined) {
          directRoots.add(o);
          visitGcObj(host, domain, o, marked, site);
        }
      }
    }

    // 2) 扫描复合根双向链表（含第 5 类域级句柄表）
    for (let r = domain.compositeRootsHead; r !== null; r = r.next) {
      if (r.hostKind === "handle_table") {
        if (filter?.omitAllHandles === true) continue;
        const ht = r.target as HandleTableAuditView;
        for (const e of ht.entries) {
          if (e.state !== "Live" && e.state !== "Deferred") continue;
          if (e.state === "Deferred" && filter?.omitDeferredHandles === true) continue;
          if (e.cell !== null && e.cell.state === "alive" && e.gcTypeIdx !== 0) {
            domain.markStack.push({
              kind: "custom",
              value: e.cell.value,
              typeIdx: e.gcTypeIdx,
              ...(e.typeDicts !== undefined ? { typeDicts: e.typeDicts } : {}),
            });
          }
        }
      } else {
        if (filter?.omitCompositeRoot?.(r) === true) continue;
        const cell = r.target as Cell;
        if (!cell.dead && cell.state === "alive" && r.typeIdx !== 0) {
          domain.markStack.push({
            kind: "custom",
            value: cell.value,
            typeIdx: r.typeIdx,
            ...(r.typeDicts !== undefined ? { typeDicts: r.typeDicts } : {}),
          });
        }
      }
    }

    // 3) 迭代排空 domain.markStack（零 JS 栈递归，FC-11）
    while (domain.markStack.length > 0) {
      const item = domain.markStack.pop()!;
      if (item.kind === "gc_obj") {
        const obj = item.obj;
        if (obj.cell.state !== "alive") continue;
        if (obj.isFn) {
          const v = obj.cell.value;
          if (v !== null && typeof v === "object" && "k" in v && v.k === "hfn" && v.envTypeIdx === undefined) {
            host.assertion(`FC-6：gc fn #${obj.id} 缺少 envTypeIdx @${site}`);
          }
        }
        if (obj.typeIdx === 0) continue;
        const slots = traceByDesc(host, domain, obj.cell, "value", obj.cell.value, obj.typeIdx, `${obj.typeName}#${obj.id}`, site, {
          filter,
          typeDicts: obj.typeDicts,
        });
        for (const s of slots) {
          visitGcObj(host, domain, s.target, marked, site);
        }
      } else {
        // custom 项（栈复合根或句柄表表项）：首层发现的 GcObj 既进 directRoots 又进 marked
        const slots = traceByDesc(host, domain, item, "value", item.value, item.typeIdx, "<composite_root>", site, {
          filter,
          typeDicts: item.typeDicts,
        });
        for (const s of slots) {
          directRoots.add(s.target);
          visitGcObj(host, domain, s.target, marked, site);
        }
      }
    }

    // 4) 过标记变体注入（仅用于 B2 向量 GCA-19 / GCA-20：在标记完成后并入额外标记集，对齐 Lean evalMarkFn）
    if (filter?.extraMarked !== undefined) {
      for (const extra of filter.extraMarked) {
        if (!isGcObjEntity(extra)) {
          host.assertion(`FC-11：extraMarked 仅接受 GcObj 实体 @${site}`);
        }
        if (extra.domain === domain && (extra.flags & JN_GC_FLAG_DEAD) === 0 && extra.rc > 0) {
          extra.flags |= JN_GC_FLAG_MARKED;
          marked.add(extra);
        }
      }
    }
  } finally {
    domain.markStack.length = 0;
    if (opts.clearMarksAfter) {
      for (const o of marked) {
        o.flags &= ~JN_GC_FLAG_MARKED;
      }
    }
  }

  return { marked, directRoots };
}

/** 按字段路径解析嵌套描述符下标（用于 lwrite 路径覆写与 Vec 脱离单元镜像保根） */
export function resolvePathDescIdx(
  domain: JnGcHeapDomain,
  rootTypeIdx: number,
  path: readonly string[],
  typeDicts?: readonly Value[],
): number {
  let curIdx = rootTypeIdx;
  let curDicts = typeDicts;
  const unwrapToHost = (): RuntimeGcTypeDesc | undefined => {
    for (let hops = 0; hops < 16; hops++) {
      if (curIdx <= 0 || curIdx >= domain.typeTable.length) return undefined;
      const d = domain.typeTable[curIdx];
      if (d === undefined) return undefined;
      if (d.kind === "nullable" || d.kind === "heap_box") {
        curIdx = d.innerIdx;
        continue;
      }
      if (d.kind === "type_param") {
        const td = curDicts?.[d.paramIdx];
        if (td !== undefined && td !== null && typeof td === "object" && "k" in td && td.k === "tdict" && typeof td.gcDesc === "number" && td.gcDesc > 0) {
          curIdx = td.gcDesc;
          curDicts = td.instanceDicts ?? curDicts;
          continue;
        }
        return undefined;
      }
      return d;
    }
    return undefined;
  };
  for (const seg of path) {
    const desc = unwrapToHost();
    if (desc === undefined) return 0;
    if (desc.kind === "struct") {
      const f = desc.fields.find((x) => x.name === seg);
      if (f === undefined) return 0;
      curIdx = f.descIdx;
    } else if (desc.kind === "tuple") {
      const it = desc.items.find((x) => String(x.index) === seg);
      if (it === undefined) return 0;
      curIdx = it.descIdx;
    } else if (desc.kind === "array") {
      curIdx = desc.elemIdx;
    } else {
      return 0;
    }
  }
  return curIdx;
}
