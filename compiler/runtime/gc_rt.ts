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
  type InlineBufV,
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
/** S2.7-1 后备追踪默认触发阈值（自上次收集以来的分配数，next/03 §6.1） */
export const JN_GC_COLLECT_DEFAULT_THRESHOLD = 64;
/** S2.7-1 后备追踪默认阈值增长倍数（无回收时倍增，有回收时按存活对象数回落） */
export const JN_GC_COLLECT_DEFAULT_GROWTH = 2;
/** S2.7-1 后备追踪动态阈值上限 */
export const JN_GC_COLLECT_MAX_THRESHOLD = 65_536;
/**
 * 致命级故障码镜像集合（镜像自 src/diagnostics/registry.gen.ts PANIC_LEVELS 级别为“致命”的 6 项；
 * 受 E43 守卫 runtime/ 不得导入 src/diagnostics/，由 E18 jrt_tests.ts 漂移断言锁死与真值源严格相等，见核对补充 1）。
 */
export const JN_GC_FATAL_FAULT_CODES: ReadonlySet<string> = new Set([
  "OUT_OF_MEMORY",
  "STACK_OVERFLOW",
  "DOMAIN_SEALED_ACCESS",
  "HANDLE_POOL_DESTROYING",
  "FAULT_DURING_TEARDOWN",
  "FFI_BOUNDARY_FAULT",
]);

/** P-40 v1.1：统一 32 位全雪崩哈希基值与混合原语（与 C99 __jn_fmix32 / __jn_hash_mix32 逐位同构） */
export const HASH32_BASIS = 0x811c9dc5;

export function fmix32(h0: number): number {
  let h = h0 >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h;
}

export function mixHash32(seed0: number, word0: number): number {
  const seed = seed0 >>> 0;
  const word = word0 >>> 0;
  const sum = (word + 0x9e3779b9 + ((seed << 6) >>> 0) + (seed >>> 2)) >>> 0;
  return fmix32((seed ^ sum) >>> 0);
}

// ---------------------------------------------------------------------------
// 数据结构（next/03 §2.1、§2.4、§5.1）
// ---------------------------------------------------------------------------

export type GcAuditMode = "off" | "normal" | "stress";
export type GcRuntimePolicy = "cyclic" | "rc_only" | "forbid";

export interface GcDomainOptions {
  readonly gcRcMax?: number;
  readonly gcGenMax?: number;
  readonly gcKbReadMax?: number;
  /** S2.7-1：有效 gc_policy 档位（默认 "cyclic"；"rc_only" 与 "forbid" 运行中途不触发后备收集，next/03 §13.1/§13.5） */
  readonly gcPolicy?: GcRuntimePolicy;
  /** S2.7-1：自上次收集以来的分配数触发阈值（默认 64；测试传 1 配合 gcCollectGrowthFactor=1 可每次分配触发；Infinity 禁用） */
  readonly gcCollectThreshold?: number;
  /** S2.7-1：收集后阈值增长倍数（默认 2，上限 65536） */
  readonly gcCollectGrowthFactor?: number;
  /** S2.6 审计模式：本单默认 "off"，S2.6-3 起翻转为 "normal" */
  readonly gcAuditMode?: GcAuditMode;
  /** S2.6-2b 仅供测试：在每个静止安全点只跑 FC-17 守恒校验，不跑四项比对（不暴露为 CLI 开关） */
  readonly gcTruthCheckOnly?: boolean;
  /** S2.7-2：--strict-gc-cycles，rc_only Debug 域结束检出残余强环时先清理再判测试失败（next/03 §13.4） */
  readonly strictGcCycles?: boolean;
  /** S2.7-2 仅限测试入口（绝不进 CLI）：模拟 rc_only Release 第 5 步空操作，专用于回放 K7-V16 */
  readonly rcOnlyReleaseSimForTest?: boolean;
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
  | { readonly kind: "whitebox"; readonly container: "Vec" | "SlotBuf" | "InlineBuf"; readonly elemIdx: number; readonly valIdx?: number }
  | { readonly kind: "closure_env"; readonly closureId: string; readonly slots: readonly { readonly envIdx: number; readonly name: string; readonly descIdx: number }[] }
  | { readonly kind: "erased_heap_dyn"; readonly traitKey: string }
  | { readonly kind: "erased_heap_fn" }
  | { readonly kind: "type_param"; readonly paramName: string; readonly paramIdx: number };

export interface HandleEntryAuditView {
  readonly idx: number;
  readonly state: "Free" | "Live" | "Deferred" | "DestroyingItem" | "Retained" | "Retired";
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

/** S2.7-1 两遍清扫子阶段（对齐 GcTeardownK7.tla subStep 与 G-48） */
export type GcSweepSubStep = "WeakInval" | "Detach" | "Teardown" | "Reset" | "Done" | "Fatal";

/** S2.7-1 单步驱动返回结果（对齐 formal/vectors/gc_teardown_k7_vectors.json expectOutcome） */
export type GcSweepStepOutcome = "OK" | "RECOVERABLE_FAULT" | "FAULT_DURING_TEARDOWN" | string;

export interface GcSweepObjPlan {
  readonly obj: GcObj;
  /** Pass 1：由唯一 detachByDesc 懒收集的有序强出边槽位 */
  detachSlots: readonly GcEdgeSlotRef[] | null;
  /** 第 3 层续点（拆边）：已完成槽位计数（0..max） */
  detachEdgeCursor: number;
  /** Pass 2：由 host.buildTeardownSteps 懒构建的有序原生 teardown 字段步骤 */
  teardownSteps: readonly (() => void)[] | null;
  /** 第 3 层续点（原生 teardown）：已完成字段计数（0..teardownSteps.length） */
  teardownFieldCursor: number;
  /** 独立内部提交态（G-48：仅当末字段完成提交时置 true 并同步置 JN_GC_FLAG_DEAD） */
  committed: boolean;
}

export interface GcSweepState {
  readonly site: string;
  readonly prevInFinalizer: boolean;
  readonly markedSet: ReadonlySet<GcObj>;
  /** 按 obj.id 升序冻结的白集合 W */
  readonly whiteList: readonly GcObj[];
  readonly whiteSet: ReadonlySet<GcObj>;
  readonly planById: ReadonlyMap<number, GcSweepObjPlan>;
  /** 拆边阶段各存活目标的 release 次数记录（供 K7-D7 与向量断言核对） */
  readonly liveEdgeReleaseCounts: Map<string, number>;
  /** 已逐对象提交的白对象集合（G-48：仅提交时置 DEAD 并入 pendingFree） */
  readonly committedObjs: Set<GcObj>;
  subStep: GcSweepSubStep;
  /** 第 2 层续点：当前/最近处理的对象标识 */
  itemCursor: number;
  /** 第 3 层续点：当前/最近处理的边或字段下标 */
  fieldCursor: number;
  weakInvalidated: boolean;
  faultCount: number;
  firstFault: Fault | null;
  fatalCode: "NONE" | string;
  fatalFault: Fault | null;
  claimedFullCleanup: boolean;
}

export interface GcSweepStats {
  collections: number;
  nonEmptyCollections: number;
  totalCollected: number;
  lastWhiteCount: number;
}

export interface GcSweepStepResult {
  readonly outcome: GcSweepStepOutcome;
  readonly committed?: boolean;
  readonly fault?: Fault;
}

export interface GcCollectResult {
  readonly whiteCount: number;
  readonly collectedCount: number;
  readonly markedCount: number;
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

/** S2.7-2：域结束第 2～7 步第 1 层续点阶段（next/03 §12、GcTeardownK7.tla） */
export type DomainTeardownPhase =
  | "Idle"
  | "S2_1"
  | "S2_2"
  | "S2_3"
  | "S3"
  | "S4"
  | "S5"
  | "S6"
  | "S7"
  | "Done"
  | "Fatal";

/** S2.7-2：域结束清扫子阶段 */
export type DomainTeardownSubStep = "None" | "Mark" | "WeakInval" | "Detach" | "Teardown" | "Reset";

/** S2.7-2：域结束三层续点游标（阶段 → 工作项 → 字段/边展开，挂在域实例上，零模块级状态） */
export interface DomainTeardownCursor {
  phase: DomainTeardownPhase;
  subStep: DomainTeardownSubStep;
  itemCursor: number;
  fieldCursor: number;
  teardownMode: "NormalEnd" | "FaultTeardown";
  faultCount: number;
  firstFault: Fault | null;
  fatalCode: "NONE" | string;
  fatalFault: Fault | null;
  claimedFullCleanup: boolean;
  step22Ran: boolean;
  hadResidualAtS5: boolean;
  cycleLeakDetected: boolean;
  /** 有序公开诊断码日志（仅经 jrt 统一发射助手 emitTeardownDiag 写入，零平行状态） */
  readonly diagnostics: string[];
  /** 跨 S2.2 / S5 累计对存活目标释放强边次数（按目标 obj.id 聚合，供 K7 向量断言） */
  readonly liveEdgeReleaseCounts: Map<number, number>;
  /** 本域结束流程中已逐对象提交的白对象 ID 集合 */
  readonly committedObjIds: Set<number>;
  /** 第 6 步排空 pending_free 物理归还的对象 ID 集合 */
  readonly freedObjIds: Set<number>;
  /** 各白对象已完成的原生 teardown 次数（按 obj.id，供 K7 向量断言） */
  readonly teardownCountsByObjId: Map<number, number>;
}

/** S2.7-2：rc_only Debug 第 5 步 Tarjan SCC 检出的强引用环分量（零裸地址，仅逻辑源码点位） */
export interface RcOnlyCycleComponent {
  readonly objIds: readonly number[];
  readonly sites: readonly string[];
  readonly typeNames: readonly string[];
}

export interface GcDomainEndReport {
  readonly residual: readonly GcObj[];
  readonly leakedGuards: readonly GcGuardV[];
  readonly residualAccessCount: number;
  readonly terminalPhase: DomainTeardownPhase;
  readonly fatalCode: "NONE" | string;
  readonly fatalFault: Fault | null;
  readonly firstFault: Fault | null;
  readonly claimedFullCleanup: boolean;
  readonly cycleLeakDetected: boolean;
  readonly diagnostics: readonly string[];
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
  readonly gcPolicy: GcRuntimePolicy;
  readonly strictGcCycles: boolean;
  readonly rcOnlyReleaseSimForTest: boolean;
  readonly initialCollectThreshold: number;
  readonly collectGrowthFactor: number;
  collectThreshold: number;
  allocsSinceCollect: number;
  /** liveObjs 中 typeIdx > 0 的存活对象派生计数（同步维护，受断言守卫，见核对补充 6） */
  traceableLiveCount: number;
  sweepState: GcSweepState | null;
  readonly sweepStats: GcSweepStats;
  /** S2.7-2：域结束第 4 步不可逆域入口封闭标志（next/03 §12 #4） */
  sealed: boolean;
  /** S2.7-2：域结束三层续点游标（挂在域实例上，零模块级可变状态） */
  readonly teardownCursor: DomainTeardownCursor;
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
  /** 正在沿故障拆除退栈上抛的首个可恢复 Fault 实例引用，用于区分“同一在途故障续抛”与“新二次可恢复故障” */
  inFlightTeardownFault: Fault | null;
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
  /** S2.7-1（核对补充 3）：与 dropValue 共用同一套步骤生成器，将载荷原生 teardown 拆成逐字段步骤 */
  readonly buildTeardownSteps?: (v: Value, site: string) => readonly (() => void)[];
  /** S2.7-1（核对补充 3）：将正在执行原生 teardown 的对象载荷登记进 inFlightOwners（JRT-INV-1） */
  readonly withInFlightValue?: <T>(v: Value, tag: string, site: string, fn: () => T) => T;
  /** S2.7-1（核对补充 1）：致命故障码判定（由 jrt.ts 提供并经 E18 与 registry.gen.ts PANIC_LEVELS 漂移守卫锁死） */
  readonly isFatalFaultCode?: (faultCode: string) => boolean;
  /** D332：致命拆除中止时的单一诊断发射回调（由 jrt.ts emitTeardownDiag 提供，仅首次转入 Fatal 时调用） */
  readonly emitTeardownDiag?: (code: string, site: string) => void;
  /** JrtProfiler 切片 A1 旁路只读回调（默认未挂载，零常态开销） */
  readonly onProfGcAlloc?: (obj: GcObj, val: Value) => void;
  readonly onProfGcFree?: (objId: number) => void;
  readonly onProfGcGuard?: (hasKa: boolean, hasKb: boolean) => void;
  readonly onProfGcKbCheck?: () => void;
}

// ---------------------------------------------------------------------------
// 域生命周期管理
// ---------------------------------------------------------------------------

export function createGcDomain(id: number, opts: GcDomainOptions = {}): JnGcHeapDomain {
  const rcMax = opts.gcRcMax ?? JN_GC_RC_DEFAULT_MAX;
  const genMax = opts.gcGenMax ?? JN_GC_GEN_DEFAULT_MAX;
  const kbReadMax = opts.gcKbReadMax ?? JN_GC_KB_READ_DEFAULT_MAX;
  const gcPolicy: GcRuntimePolicy = opts.gcPolicy ?? "cyclic";
  if (gcPolicy !== "cyclic" && gcPolicy !== "rc_only" && gcPolicy !== "forbid") {
    throw new Error(`createGcDomain：非法 gcPolicy "${String(gcPolicy)}"`);
  }
  const initialCollectThreshold = opts.gcCollectThreshold ?? JN_GC_COLLECT_DEFAULT_THRESHOLD;
  if (
    typeof initialCollectThreshold !== "number" ||
    Number.isNaN(initialCollectThreshold) ||
    (initialCollectThreshold !== Number.POSITIVE_INFINITY &&
      (!Number.isSafeInteger(initialCollectThreshold) || initialCollectThreshold < 1))
  ) {
    throw new Error(`createGcDomain：非法 gcCollectThreshold "${String(initialCollectThreshold)}"（须为正整数或 Infinity）`);
  }
  const collectGrowthFactor = opts.gcCollectGrowthFactor ?? JN_GC_COLLECT_DEFAULT_GROWTH;
  if (typeof collectGrowthFactor !== "number" || !Number.isFinite(collectGrowthFactor) || collectGrowthFactor < 1) {
    throw new Error(`createGcDomain：非法 gcCollectGrowthFactor "${String(collectGrowthFactor)}"（须为 >= 1 的有限数）`);
  }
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
    gcPolicy,
    strictGcCycles: opts.strictGcCycles ?? false,
    rcOnlyReleaseSimForTest: opts.rcOnlyReleaseSimForTest ?? false,
    initialCollectThreshold,
    collectGrowthFactor,
    collectThreshold: initialCollectThreshold,
    allocsSinceCollect: 0,
    traceableLiveCount: 0,
    sweepState: null,
    sweepStats: {
      collections: 0,
      nonEmptyCollections: 0,
      totalCollected: 0,
      lastWhiteCount: 0,
    },
    sealed: false,
    teardownCursor: {
      phase: "Idle",
      subStep: "None",
      itemCursor: 0,
      fieldCursor: 0,
      teardownMode: "NormalEnd",
      faultCount: 0,
      firstFault: null,
      fatalCode: "NONE",
      fatalFault: null,
      claimedFullCleanup: false,
      step22Ran: false,
      hadResidualAtS5: false,
      cycleLeakDetected: false,
      diagnostics: [],
      liveEdgeReleaseCounts: new Map(),
      committedObjIds: new Set(),
      freedObjIds: new Set(),
      teardownCountsByObjId: new Map(),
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
    inFlightTeardownFault: null,
    closed: false,
    lastOverflow: null,
  };
}

/** 关闭域并清空元数据（所有出口：正常 / fault / Fatal 均须无二次断言干净关闭，核对补充 7） */
export function closeGcDomain(domain: JnGcHeapDomain): void {
  if (domain.closed) return;
  for (const obj of domain.accessTable.keys()) {
    obj.flags &= ~JN_GC_FLAG_ACCESSED;
  }
  for (const obj of domain.liveObjs) {
    obj.flags &= ~JN_GC_FLAG_MARKED;
  }
  if (domain.sweepState !== null) {
    for (const obj of domain.sweepState.markedSet) {
      obj.flags &= ~JN_GC_FLAG_MARKED;
    }
    domain.sweepState = null;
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
  domain.inFlightTeardownFault = null;
  domain.sealed = true;
  domain.closed = true;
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
  if (typeIdx > 0) domain.traceableLiveCount += 1;
  domain.allObjs.push(obj);
  domain.allocCount += 1;
  domain.allocsSinceCollect += 1;
  host.recordGoldenEvent?.({
    kind: "gc_alloc",
    objId: id,
    typeName,
    typeIdx,
    rc: 1,
    site,
  });
  host.onProfGcAlloc?.(obj, coerced);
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
  const prevInFinalizer = domain.inFinalizer;
  domain.inFinalizer = true;
  const prevTeardownFaulting = domain.teardownFaulting;
  const prevInFlightTeardownFault = domain.inFlightTeardownFault;
  let firstFault: Fault | null = null;
  try {
    while (domain.destroyQueue.length > 0) {
      const cur = domain.destroyQueue.shift()!;
      cur.flags |= JN_GC_FLAG_DEAD;
      if (domain.liveObjs.delete(cur) && cur.typeIdx > 0) {
        domain.traceableLiveCount -= 1;
      }
      host.onProfGcFree?.(cur.id);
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
        if (!(err instanceof Fault)) {
          cur.cell.state = "moved";
          cur.cell.dead = true;
          cur.cell.gen++;
          domain.pendingFree.push(cur);
          throw err;
        }
        // FC-D332-2（core/04 §7.6 C-45）：自身已登记为致命级的故障（含内层 dropValue 已升格的 FAULT_DURING_TEARDOWN）
        // 照报原名立即中止；cur 未完成析构故不推入 pendingFree，剩余队列保留在 destroyQueue
        if (isFatalSweepFault(host, err.fault)) {
          cur.cell.state = "moved";
          cur.cell.dead = true;
          cur.cell.gen++;
          commitTeardownFatal(domain, err, site, host.emitTeardownDiag);
          throw err;
        }
        // FC-D332-3（D332 / K7-D4）：经唯一入口判定二次可恢复故障 → 立即升格 FAULT_DURING_TEARDOWN 并中止，
        // 不再析构当前对象剩余字段与队列其余对象，cur 不推入 pendingFree
        if (isSecondRecoverableTeardownFault(domain, err, firstFault)) {
          cur.cell.state = "moved";
          cur.cell.dead = true;
          cur.cell.gen++;
          const fatal = new Fault(
            "FAULT_DURING_TEARDOWN",
            `析构队列故障拆除期间再次触发故障（原故障 ${err.fault}）：${err.message}`,
            site,
          );
          commitTeardownFatal(domain, fatal, site, host.emitTeardownDiag);
          throw fatal;
        }
        // next/03 §4.2 末段第 1～3 步（首次可恢复故障或同一在途故障续抛）：完成 cur 入待归还队列并转入故障拆除态继续排空
        firstFault = err;
        markInFlightTeardownFault(domain, err);
      }
      cur.cell.state = "moved";
      cur.cell.dead = true;
      cur.cell.gen++;
      domain.pendingFree.push(cur);
    }
  } finally {
    domain.destroying = false;
    domain.inFinalizer = prevInFinalizer;
    domain.teardownFaulting = prevTeardownFaulting;
    domain.inFlightTeardownFault = prevInFlightTeardownFault;
  }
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
  host.onProfGcGuard?.(true, true);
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
  host.onProfGcKbCheck?.();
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
  host.onProfGcKbCheck?.();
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

/** `g.hash()`：先检存活，按终身恒定对象身份 `(domain.id, obj.id)` 计算全位雪崩 32 位散列，与 gcRefEq 恒一致（P-40） */
export function gcRefHash(ref: GcRefV, site: string): bigint {
  const obj = gcCheckAlive(ref, site);
  return BigInt(mixHash32(mixHash32(HASH32_BASIS, obj.domain.id >>> 0), obj.id >>> 0));
}

// ---------------------------------------------------------------------------
// S2.6：类型描述符表校验与登记（设计卡 §3.3 B、§4.1）
// ---------------------------------------------------------------------------

const ALLOWED_WHITEBOX_CONTAINERS: ReadonlySet<string> = new Set([
  "Vec",
  "SlotBuf",
  "InlineBuf",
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
          container: d.container as "Vec" | "SlotBuf" | "InlineBuf",
          elemIdx,
          valIdx,
        };
      }
      return {
        kind: "whitebox",
        container: d.container as "Vec" | "SlotBuf" | "InlineBuf",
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
          case "InlineBuf": {
            if (typeof value !== "object" || !("k" in value) || value.k !== "inlinebuf") {
              host.assertion(`whitebox(InlineBuf) 描述符在 ${path} 期望 InlineBufV @${site}`);
            }
            const ib = value as InlineBufV;
            if (!ib.buf.res.live) break;
            const nextDicts = ib.dicts ?? typeDicts;
            // 变异锚点 M5（P39-1）：InlineBuf 仅扫描 [0, len) 活前缀，绝不扫描未初始化尾部
            for (let i = ib.buf.cells.length - 1; i >= 0; i--) {
              const c = ib.buf.cells[i]!;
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
  opts: {
    readonly clearMarksAfter: boolean;
    readonly site?: string;
    readonly traceFilter?: GcTraceFilter;
    readonly retainedOnlyHandleRoots?: boolean;
  },
): GcMarkResult {
  const site = opts.site ?? "<gcMarkFromRoots>";
  const filter = opts.traceFilter;
  const retainedOnly = opts.retainedOnlyHandleRoots === true;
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
          // S2.7-2（核对补充 #1 / K7-D9）：唯一标记引擎按 GcTeardownK7.tla 口径处理 Retained / DestroyingItem
          if (retainedOnly) {
            if (e.state !== "Retained") continue;
          } else {
            if (e.state !== "Live" && e.state !== "Deferred" && e.state !== "DestroyingItem" && e.state !== "Retained") {
              continue;
            }
            if (e.state === "Deferred" && filter?.omitDeferredHandles === true) continue;
          }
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

// ---------------------------------------------------------------------------
// S2.7-1：后备追踪两遍清扫状态机、6 个 K7 驱动原语与 gcCollectCycles（G-48）
// ---------------------------------------------------------------------------

/** 核对补充 6：派生计数 traceableLiveCount 与 liveObjs 实际可追踪对象数一致性断言 */
export function assertTraceableLiveCountConsistent(
  host: GcHost,
  domain: JnGcHeapDomain,
  site: string,
): void {
  let actual = 0;
  for (const o of domain.liveObjs) {
    if (o.typeIdx > 0) actual += 1;
  }
  if (actual !== domain.traceableLiveCount) {
    host.assertion(
      `traceableLiveCount 内部不变量破坏：domain.traceableLiveCount=${domain.traceableLiveCount} != 实际 typeIdx>0 活对象数 ${actual} @${site}`,
    );
  }
}

/**
 * FC-S271-1：分配安全点后备收集触发判定（完全确定性，next/03 §6.1 / §13.1 / §13.5）。
 * 仅在 cyclic 策略、静止安全点、无进行中清扫、且存在可追踪活对象（typeIdx > 0）并达到阈值时返回 true。
 */
export function shouldTriggerFallbackCollect(domain: JnGcHeapDomain): boolean {
  if (domain.gcPolicy !== "cyclic") return false;
  if (domain.closed || domain.destroying || domain.inFinalizer || domain.destroyQueue.length > 0) return false;
  // S2.7-2（核对补充 #2 方案 a）：域结束续点非 Idle 期间（如第 2.1/2.3 步钩子内 new gc）禁止触发半途后备收集
  if (domain.teardownCursor.phase !== "Idle") return false;
  if (domain.sweepState !== null) return false;
  if (domain.liveObjs.size === 0 || domain.traceableLiveCount <= 0) return false;
  return domain.allocsSinceCollect >= domain.collectThreshold;
}

function isFatalSweepFault(host: GcHost, faultCode: string): boolean {
  return host.isFatalFaultCode !== undefined
    ? host.isFatalFaultCode(faultCode)
    : JN_GC_FATAL_FAULT_CODES.has(faultCode);
}

function requireSweepState(
  host: GcHost,
  domain: JnGcHeapDomain,
  expectedSubStep: GcSweepSubStep,
  opName: string,
  site: string,
): GcSweepState {
  const st = domain.sweepState;
  if (st === null) {
    host.assertion(`FC-S271-8：${opName} 要求存在活跃清扫状态机（当前 sweepState=null）@${site}`);
  }
  if (st.subStep !== expectedSubStep) {
    host.assertion(`FC-S271-8：${opName} 期望子阶段 ${expectedSubStep}，实得 ${st.subStep} @${site}`);
  }
  return st;
}

function ensureDetachSlots(
  host: GcHost,
  domain: JnGcHeapDomain,
  plan: GcSweepObjPlan,
  site: string,
): readonly GcEdgeSlotRef[] {
  if (plan.detachSlots !== null) return plan.detachSlots;
  const slots: GcEdgeSlotRef[] = [];
  const desc = lookupGcTypeDesc(host, domain, plan.obj.typeIdx, site);
  // 唯一拆边遍历引擎：直接复用 detachByDesc（S2.6 设计卡 §5.1 / FC-S271-3）
  detachByDesc(host, domain, plan.obj, desc, (slot) => slots.push(slot), site);
  plan.detachSlots = slots;
  return slots;
}

function ensureTeardownSteps(
  host: GcHost,
  plan: GcSweepObjPlan,
  site: string,
): readonly (() => void)[] {
  if (plan.teardownSteps !== null) return plan.teardownSteps;
  const obj = plan.obj;
  if (obj.cell.state !== "alive") {
    plan.teardownSteps = [];
    return plan.teardownSteps;
  }
  if (host.buildTeardownSteps !== undefined) {
    plan.teardownSteps = host.buildTeardownSteps(obj.cell.value, site);
  } else {
    plan.teardownSteps = [() => host.dropValue(obj.cell.value, site)];
  }
  return plan.teardownSteps;
}

/**
 * G-48 / FC-S271-7：清扫路径唯一置 JN_GC_FLAG_DEAD 之处——仅在白对象原生 teardown 末字段完成提交时调用。
 */
function commitWhiteObj(
  host: GcHost,
  domain: JnGcHeapDomain,
  state: GcSweepState,
  plan: GcSweepObjPlan,
  site: string,
): void {
  const obj = plan.obj;
  if (plan.committed || (obj.flags & JN_GC_FLAG_DEAD) !== 0) {
    host.assertion(`FC-S271-7：白对象 ${obj.typeName}#${obj.id} 被重复提交 @${site}`);
  }
  obj.flags |= JN_GC_FLAG_DEAD;
  if (domain.liveObjs.delete(obj) && obj.typeIdx > 0) {
    domain.traceableLiveCount -= 1;
  }
  host.onProfGcFree?.(obj.id);
  obj.cell.state = "moved";
  obj.cell.dead = true;
  obj.cell.gen++;
  domain.pendingFree.push(obj);
  plan.committed = true;
  state.committedObjs.add(obj);
  if (domain.teardownCursor.phase !== "Idle") {
    domain.teardownCursor.committedObjIds.add(obj.id);
    domain.teardownCursor.teardownCountsByObjId.set(
      obj.id,
      (domain.teardownCursor.teardownCountsByObjId.get(obj.id) ?? 0) + 1,
    );
  }
  host.recordGoldenEvent?.({
    kind: "gc_dead",
    objId: obj.id,
    typeName: obj.typeName,
    cause: "sweep",
    site,
  });
  host.recordDropEvent(obj.typeName, site);
}

/**
 * 清扫生命周期原语 1（对应 K7 S2_2_MarkAndFreeze / S5 标记冻结）：
 * 置 inFinalizer，调用唯一 gcMarkFromRoots(domain, { clearMarksAfter: false })，冻结白集合 W（不置 DEAD）。
 */
export function gcSweepBegin(
  host: GcHost,
  domain: JnGcHeapDomain,
  site: string,
  opts?: {
    readonly traceFilter?: GcTraceFilter;
    readonly initialFaultCount?: number;
    readonly allowInFinalizer?: boolean;
    readonly retainedOnlyHandleRoots?: boolean;
  },
): GcSweepState {
  if (domain.closed) {
    throw new Violation("UAF", `不能在已关闭的托管堆域 #${domain.id} 上启动后备追踪清扫`, site);
  }
  if (domain.sweepState !== null) {
    host.assertion(`FC-S271-1：托管堆域 #${domain.id} 已有进行中的清扫状态机（subStep=${domain.sweepState.subStep}），禁止重入 @${site}`);
  }
  if (domain.destroying || domain.destroyQueue.length > 0) {
    host.assertion(`FC-S271-1：托管堆域 #${domain.id} 处于归零析构队列非静止态，禁止启动后备追踪 @${site}`);
  }
  if (domain.inFinalizer && opts?.allowInFinalizer !== true) {
    host.assertion(`FC-S271-1：托管堆域 #${domain.id} 处于 inFinalizer 态，禁止重入后备追踪 @${site}`);
  }

  const prevInFinalizer = domain.inFinalizer;
  domain.inFinalizer = true;
  // 唯一标记引擎：直接调用 gcMarkFromRoots(..., { clearMarksAfter: false })（S2.6 设计卡 §5.1 / FC-S271-3）
  const { marked } = gcMarkFromRoots(host, domain, {
    clearMarksAfter: false,
    site,
    ...(opts?.traceFilter !== undefined ? { traceFilter: opts.traceFilter } : {}),
    ...(opts?.retainedOnlyHandleRoots === true ? { retainedOnlyHandleRoots: true } : {}),
  });

  // 冻结白集合 W = 未标记且未 DEAD 的存活对象（按 obj.id 升序确定性排列；绝不在此置 DEAD，G-48）
  const whiteList = [...domain.liveObjs]
    .filter((o) => (o.flags & JN_GC_FLAG_DEAD) === 0 && (o.flags & JN_GC_FLAG_MARKED) === 0)
    .sort((a, b) => a.id - b.id);
  const whiteSet = new Set<GcObj>(whiteList);
  const planById = new Map<number, GcSweepObjPlan>();
  for (const o of whiteList) {
    planById.set(o.id, {
      obj: o,
      detachSlots: null,
      detachEdgeCursor: 0,
      teardownSteps: null,
      teardownFieldCursor: 0,
      committed: false,
    });
  }

  const state: GcSweepState = {
    site,
    prevInFinalizer,
    markedSet: marked,
    whiteList,
    whiteSet,
    planById,
    liveEdgeReleaseCounts: new Map(),
    committedObjs: new Set(),
    subStep: whiteList.length > 0 ? "WeakInval" : "Reset",
    itemCursor: 0,
    fieldCursor: 0,
    weakInvalidated: false,
    faultCount: opts?.initialFaultCount ?? 0,
    firstFault: null,
    fatalCode: "NONE",
    fatalFault: null,
    claimedFullCleanup: false,
  };
  domain.sweepState = state;
  if (whiteList.length > 0) {
    host.recordGoldenEvent?.({
      kind: "gc_sweep",
      phase: "begin",
      whiteCount: whiteList.length,
      site,
    });
  }
  return state;
}

/**
 * 清扫生命周期原语 2（对应 K7 Sweep_InvalidateWeak，next/03 §6.4 #3）：
 * 先失效 W 全部弱项（不置 DEAD，G-48），切入 Detach 遍。
 */
export function sweepInvalidateWeak(host: GcHost, domain: JnGcHeapDomain, site?: string): void {
  const s = site ?? domain.sweepState?.site ?? "<sweepInvalidateWeak>";
  const state = requireSweepState(host, domain, "WeakInval", "sweepInvalidateWeak", s);
  for (const o of state.whiteList) {
    if ((o.flags & JN_GC_FLAG_DEAD) !== 0) {
      host.assertion(`FC-S271-7：弱项失效阶段白对象 ${o.typeName}#${o.id} 不得提前置 DEAD @${s}`);
    }
    if ((o.flags & JN_GC_FLAG_HAS_WEAK) !== 0) {
      gcWeakInvalidate(host, o, s);
    }
  }
  state.weakInvalidated = true;
  state.subStep = "Detach";
  state.itemCursor = 0;
  state.fieldCursor = 0;
}

/**
 * K7 驱动原语 1（对应 Sweep_DetachEdge(o > 0, k > 0)，next/03 §6.4 #4 / K7-D7）：
 * 处理白对象 objId 的第 edgeIdx（1-based）条强出边槽位；先清槽并推进游标再处理可选故障注入。
 */
export function sweepDetachEdge(
  host: GcHost,
  domain: JnGcHeapDomain,
  objId: number,
  edgeIdx: number,
  opts?: { readonly injectFault?: boolean; readonly site?: string },
): GcSweepStepResult {
  const s = opts?.site ?? domain.sweepState?.site ?? "<sweepDetachEdge>";
  const state = requireSweepState(host, domain, "Detach", "sweepDetachEdge", s);
  if (!state.weakInvalidated) {
    host.assertion(`FC-S271-4：拆边前必须先完成 sweepInvalidateWeak @${s}`);
  }
  const plan = state.planById.get(objId);
  if (plan === undefined) {
    host.assertion(`FC-S271-8：sweepDetachEdge 目标对象 #${objId} 不在白集合 W 中 @${s}`);
  }
  if ((plan.obj.flags & JN_GC_FLAG_DEAD) !== 0) {
    host.assertion(`FC-S271-7：拆边遍中白对象 ${plan.obj.typeName}#${objId} 不得提前置 DEAD @${s}`);
  }
  if (!Number.isSafeInteger(edgeIdx) || edgeIdx < 1 || edgeIdx !== plan.detachEdgeCursor + 1) {
    host.assertion(
      `FC-S271-8：sweepDetachEdge 游标违规（obj=#${objId}, 期望 edgeIdx=${plan.detachEdgeCursor + 1}, 实得 ${edgeIdx}）@${s}`,
    );
  }

  const slots = ensureDetachSlots(host, domain, plan, s);
  if (edgeIdx > slots.length) {
    if (opts?.injectFault === true) {
      host.assertion(`FC-S271-8：sweepDetachEdge 空边槽位（obj=#${objId}, edgeIdx=${edgeIdx}）不允许注入故障 @${s}`);
    }
    plan.detachEdgeCursor = edgeIdx;
    state.itemCursor = objId;
    state.fieldCursor = edgeIdx;
    return { outcome: "OK" };
  }

  const slot = slots[edgeIdx - 1]!;
  const target = slot.target;
  if (!isGcObjEntity(target)) {
    host.assertion(`FC-S271-3：拆边回调遇到非 GcObj 目标 @${s}`);
  }
  if (target.domain !== domain) {
    host.assertion(`FC-S271-5：拆边回调遇到跨堆域目标 #${target.id}（域 #${target.domain.id} != #${domain.id}）@${s}`);
  }
  const isMarked = state.markedSet.has(target);
  const isWhite = state.whiteSet.has(target);
  if (!isMarked && !isWhite) {
    host.assertion(`FC-S271-5：拆边回调遇到未知目标 ${target.typeName}#${target.id}（既不在 M 也不在 W）@${s}`);
  }

  if (isMarked) {
    if ((target.flags & JN_GC_FLAG_DEAD) !== 0 || target.rc <= 0) {
      host.assertion(`FC-S271-5：拆边指向已标记对象 ${target.typeName}#${target.id} 时状态非法（DEAD/rc=${target.rc}）@${s}`);
    }
    target.rc -= 1;
    // next/03 §6.4 #4：存活已标记对象拆掉来自 W 的边后仍有外部计数，绝不可能归零
    if (target.rc <= 0) {
      host.assertion(
        `FC-S271-5：GC 后备追踪拆边内部不变式破坏：存活已标记对象 ${target.typeName}#${target.id} 拆边后 rc 归零（${target.rc}）@${s}`,
      );
    }
    host.recordGoldenEvent?.({
      kind: "gc_release",
      objId: target.id,
      rcAfter: target.rc,
      site: s,
    });
    host.recordGoldenEvent?.({
      kind: "gc_sweep",
      phase: "detach",
      objId: plan.obj.id,
      targetId: target.id,
      site: s,
    });
    const relKey = `${plan.obj.id}:${edgeIdx}->${target.id}`;
    state.liveEdgeReleaseCounts.set(relKey, (state.liveEdgeReleaseCounts.get(relKey) ?? 0) + 1);
    if (domain.teardownCursor.phase !== "Idle") {
      domain.teardownCursor.liveEdgeReleaseCounts.set(
        target.id,
        (domain.teardownCursor.liveEdgeReleaseCounts.get(target.id) ?? 0) + 1,
      );
    }
  } else {
    // K7-D7：指向 W 内白对象只清槽、绝不动 rc
    host.recordGoldenEvent?.({
      kind: "gc_sweep",
      phase: "detach",
      objId: plan.obj.id,
      targetId: target.id,
      site: s,
    });
  }

  // FC-S271-6：先清槽并推进游标，再处理可选故障注入，确保续做永不重复 release
  slot.clearSlot();
  plan.detachEdgeCursor = edgeIdx;
  state.itemCursor = objId;
  state.fieldCursor = edgeIdx;

  if (opts?.injectFault === true) {
    const err = new Fault("INJECTED_DETACH_FAULT", `清扫拆边阶段注入可恢复故障（obj=#${objId}, edge=${edgeIdx}）`, s);
    if (state.faultCount === 0) {
      state.faultCount = 1;
      state.firstFault = err;
      markInFlightTeardownFault(domain, err);
      return { outcome: "RECOVERABLE_FAULT", fault: err };
    }
    state.faultCount = 2;
    state.subStep = "Fatal";
    state.fatalCode = "FAULT_DURING_TEARDOWN";
    state.claimedFullCleanup = false;
    state.fatalFault = new Fault(
      "FAULT_DURING_TEARDOWN",
      `后备追踪拆边故障拆除期间再次触发故障（原故障 ${err.fault}）：${err.message}`,
      s,
    );
    return { outcome: "FAULT_DURING_TEARDOWN", fault: state.fatalFault };
  }

  return { outcome: "OK" };
}

/**
 * K7 驱动原语 2（对应 Sweep_DetachEdge(o > 0, 0)）：跳过非白集合对象，无拆边动作。
 */
export function sweepSkipNonWhiteDetach(
  host: GcHost,
  domain: JnGcHeapDomain,
  objId: number,
  site?: string,
): GcSweepStepResult {
  const s = site ?? domain.sweepState?.site ?? "<sweepSkipNonWhiteDetach>";
  const state = requireSweepState(host, domain, "Detach", "sweepSkipNonWhiteDetach", s);
  if (state.planById.has(objId)) {
    host.assertion(`FC-S271-8：sweepSkipNonWhiteDetach 禁止跳过白集合对象 #${objId} @${s}`);
  }
  state.itemCursor = objId;
  state.fieldCursor = 0;
  return { outcome: "OK" };
}

/**
 * K7 驱动原语 3（对应 Sweep_DetachEdge(0, 0)）：校验全部白对象强出边拆完，切入 Teardown 遍。
 */
export function sweepFinishDetachPass(
  host: GcHost,
  domain: JnGcHeapDomain,
  site?: string,
): GcSweepStepResult {
  const s = site ?? domain.sweepState?.site ?? "<sweepFinishDetachPass>";
  const state = requireSweepState(host, domain, "Detach", "sweepFinishDetachPass", s);
  for (const o of state.whiteList) {
    const plan = state.planById.get(o.id)!;
    const slots = ensureDetachSlots(host, domain, plan, s);
    if (plan.detachEdgeCursor < slots.length) {
      host.assertion(
        `FC-S271-8：sweepFinishDetachPass 尚有未拆边（obj=#${o.id}, 已拆 ${plan.detachEdgeCursor}/${slots.length}）@${s}`,
      );
    }
    if ((o.flags & JN_GC_FLAG_DEAD) !== 0) {
      host.assertion(`FC-S271-7：拆边遍结束时白对象 ${o.typeName}#${o.id} 不得已置 DEAD @${s}`);
    }
  }
  state.subStep = "Teardown";
  state.itemCursor = 0;
  state.fieldCursor = 0;
  return { outcome: "OK" };
}

/**
 * K7 驱动原语 4（对应 Sweep_TeardownField(o > 0, f > 0)，next/03 §6.4 #5–#6 / G-48 / K7-D4）：
 * 执行白对象 objId 的第 fieldIdx（1-based）个原生 teardown 字段步骤；末字段完成即提交置 DEAD 并入 pendingFree。
 */
export function sweepTeardownField(
  host: GcHost,
  domain: JnGcHeapDomain,
  objId: number,
  fieldIdx: number,
  opts?: { readonly injectFault?: boolean; readonly site?: string },
): GcSweepStepResult {
  const s = opts?.site ?? domain.sweepState?.site ?? "<sweepTeardownField>";
  const state = requireSweepState(host, domain, "Teardown", "sweepTeardownField", s);
  const plan = state.planById.get(objId);
  if (plan === undefined) {
    host.assertion(`FC-S271-8：sweepTeardownField 目标对象 #${objId} 不在白集合 W 中 @${s}`);
  }
  if (plan.committed || (plan.obj.flags & JN_GC_FLAG_DEAD) !== 0) {
    host.assertion(`FC-S271-8：sweepTeardownField 禁止重做已提交对象 ${plan.obj.typeName}#${objId} @${s}`);
  }
  if (!Number.isSafeInteger(fieldIdx) || fieldIdx < 1 || fieldIdx !== plan.teardownFieldCursor + 1) {
    host.assertion(
      `FC-S271-8：sweepTeardownField 游标违规（obj=#${objId}, 期望 fieldIdx=${plan.teardownFieldCursor + 1}, 实得 ${fieldIdx}）@${s}`,
    );
  }

  const steps = ensureTeardownSteps(host, plan, s);
  let stepFn: () => void;
  let isLast: boolean;
  if (steps.length === 0) {
    if (fieldIdx !== 1) {
      host.assertion(`FC-S271-8：sweepTeardownField 空字段对象 #${objId} 仅允许 fieldIdx=1，实得 ${fieldIdx} @${s}`);
    }
    stepFn = () => {};
    isLast = true;
  } else {
    if (fieldIdx > steps.length) {
      host.assertion(`FC-S271-8：sweepTeardownField 字段下标越界（obj=#${objId}, fieldIdx=${fieldIdx}/${steps.length}）@${s}`);
    }
    stepFn = steps[fieldIdx - 1]!;
    isLast = fieldIdx === steps.length;
  }

  const runStep = (): void => {
    stepFn();
    if (opts?.injectFault === true) {
      throw new Fault("INJECTED_TEARDOWN_FAULT", `原生 teardown 阶段注入可恢复故障（obj=#${objId}, field=${fieldIdx}）`, s);
    }
  };

  try {
    if (host.withInFlightValue !== undefined && plan.obj.cell.state === "alive") {
      host.withInFlightValue(plan.obj.cell.value, "gc_sweep_teardown", s, runStep);
    } else {
      runStep();
    }
  } catch (err) {
    // 核对补充 7：非 Fault 异常（Violation 或断言）原样抛出、绝不续做
    if (!(err instanceof Fault)) {
      throw err;
    }
    // core/04 §7.6 C-45：自身已登记为致命级的故障照报原名并立即中止，不提交当前未完成对象
    if (isFatalSweepFault(host, err.fault)) {
      state.subStep = "Fatal";
      state.fatalCode = err.fault;
      state.fatalFault = err;
      state.claimedFullCleanup = false;
      if (err.fault === "FAULT_DURING_TEARDOWN" && state.faultCount < 2) {
        state.faultCount = 2;
      }
      return { outcome: err.fault, committed: false, fault: err };
    }
    // 首次可恢复故障：记首因、转故障拆除态、推进游标（若为末字段仍提交对象），继续其余字段与对象
    if (state.faultCount === 0) {
      state.faultCount = 1;
      state.firstFault = err;
      markInFlightTeardownFault(domain, err);
      plan.teardownFieldCursor = fieldIdx;
      state.itemCursor = objId;
      state.fieldCursor = fieldIdx;
      if (isLast) {
        commitWhiteObj(host, domain, state, plan, s);
      }
      return { outcome: "RECOVERABLE_FAULT", committed: plan.committed, fault: err };
    }
    // K7-D4：二次可恢复故障立即升格 FAULT_DURING_TEARDOWN 并中止，当前未完成对象保持未提交
    state.faultCount = 2;
    state.subStep = "Fatal";
    state.fatalCode = "FAULT_DURING_TEARDOWN";
    state.claimedFullCleanup = false;
    state.fatalFault = new Fault(
      "FAULT_DURING_TEARDOWN",
      `后备追踪原生 teardown 故障拆除期间再次触发故障（原故障 ${err.fault}）：${err.message}`,
      s,
    );
    return { outcome: "FAULT_DURING_TEARDOWN", committed: false, fault: state.fatalFault };
  }

  plan.teardownFieldCursor = fieldIdx;
  state.itemCursor = objId;
  state.fieldCursor = fieldIdx;
  if (isLast) {
    commitWhiteObj(host, domain, state, plan, s);
  }
  return { outcome: "OK", committed: plan.committed };
}

/**
 * K7 驱动原语 5（对应 Sweep_TeardownField(o > 0, 0)）：跳过非白集合对象，无 teardown 动作。
 */
export function sweepSkipNonWhiteTeardown(
  host: GcHost,
  domain: JnGcHeapDomain,
  objId: number,
  site?: string,
): GcSweepStepResult {
  const s = site ?? domain.sweepState?.site ?? "<sweepSkipNonWhiteTeardown>";
  const state = requireSweepState(host, domain, "Teardown", "sweepSkipNonWhiteTeardown", s);
  if (state.planById.has(objId)) {
    host.assertion(`FC-S271-8：sweepSkipNonWhiteTeardown 禁止跳过白集合对象 #${objId} @${s}`);
  }
  state.itemCursor = objId;
  state.fieldCursor = 0;
  return { outcome: "OK" };
}

/**
 * K7 驱动原语 6（对应 Sweep_TeardownField(0, 0)）：校验全部白对象已提交且置 DEAD，切入 Reset 阶段。
 */
export function sweepFinishTeardownPass(
  host: GcHost,
  domain: JnGcHeapDomain,
  site?: string,
): GcSweepStepResult {
  const s = site ?? domain.sweepState?.site ?? "<sweepFinishTeardownPass>";
  const state = requireSweepState(host, domain, "Teardown", "sweepFinishTeardownPass", s);
  for (const o of state.whiteList) {
    const plan = state.planById.get(o.id)!;
    if (!plan.committed || (o.flags & JN_GC_FLAG_DEAD) === 0) {
      host.assertion(`FC-S271-8：sweepFinishTeardownPass 尚有未提交白对象 ${o.typeName}#${o.id} @${s}`);
    }
  }
  state.subStep = "Reset";
  state.itemCursor = 0;
  state.fieldCursor = 0;
  return { outcome: "OK" };
}

/**
 * 清扫生命周期原语 3（对应 K7 Sweep_ResetFlags，next/03 §6.4 #7 / K7-D8）：
 * 清除全部存活对象 MARKED 位，恢复 inFinalizer，更新阈值统计并清空 sweepState。
 */
export function sweepResetFlags(
  host: GcHost,
  domain: JnGcHeapDomain,
  site?: string,
): GcCollectResult {
  const s = site ?? domain.sweepState?.site ?? "<sweepResetFlags>";
  const state = requireSweepState(host, domain, "Reset", "sweepResetFlags", s);
  for (const o of state.markedSet) {
    o.flags &= ~JN_GC_FLAG_MARKED;
  }
  // K7-D8 / FC-S271-9：复查全部存活对象 MARKED == 0
  for (const o of domain.liveObjs) {
    if ((o.flags & JN_GC_FLAG_MARKED) !== 0) {
      host.assertion(`FC-S271-9：sweepResetFlags 后存活对象 ${o.typeName}#${o.id} 仍残留 MARKED 位 @${s}`);
    }
  }
  // 核对补充 6：复查 traceableLiveCount 与 liveObjs 严格一致
  assertTraceableLiveCountConsistent(host, domain, s);

  domain.inFinalizer = state.prevInFinalizer;
  if (!state.prevInFinalizer && domain.teardownCursor.faultCount === 0) {
    domain.teardownFaulting = false;
    domain.inFlightTeardownFault = null;
  }
  if (state.whiteList.length > 0) {
    host.recordGoldenEvent?.({
      kind: "gc_sweep",
      phase: "end",
      whiteCount: state.whiteList.length,
      site: s,
    });
  }

  domain.sweepStats.collections += 1;
  if (state.whiteList.length > 0) {
    domain.sweepStats.nonEmptyCollections += 1;
  }
  domain.sweepStats.totalCollected += state.committedObjs.size;
  domain.sweepStats.lastWhiteCount = state.whiteList.length;

  domain.allocsSinceCollect = 0;
  if (Number.isFinite(domain.initialCollectThreshold)) {
    const nextBase =
      state.whiteList.length === 0
        ? Math.floor(domain.collectThreshold * domain.collectGrowthFactor)
        : Math.floor(domain.liveObjs.size * domain.collectGrowthFactor);
    domain.collectThreshold = Math.min(
      JN_GC_COLLECT_MAX_THRESHOLD,
      Math.max(domain.initialCollectThreshold, nextBase),
    );
  }

  state.claimedFullCleanup = true;
  state.subStep = "Done";
  domain.sweepState = null;

  return {
    whiteCount: state.whiteList.length,
    collectedCount: state.committedObjs.size,
    markedCount: state.markedSet.size,
  };
}

/**
 * 后备追踪同步收集入口（next/03 §6.2–§6.4，G-48）：
 * 薄驱动循环直接复用唯一标记/拆边引擎与两遍清扫状态机全部原语。
 */
export function gcCollectCycles(
  host: GcHost,
  domain: JnGcHeapDomain,
  site: string,
  opts?: { readonly traceFilter?: GcTraceFilter },
): GcCollectResult {
  const state = gcSweepBegin(host, domain, site, opts);
  if (state.subStep === "WeakInval") {
    sweepInvalidateWeak(host, domain, site);
    // 第 1 遍：拆边遍（逐对象逐边，不置 DEAD）
    for (const o of state.whiteList) {
      const plan = state.planById.get(o.id)!;
      const slots = ensureDetachSlots(host, domain, plan, site);
      for (let k = 1; k <= slots.length; k++) {
        sweepDetachEdge(host, domain, o.id, k, { site });
      }
    }
    sweepFinishDetachPass(host, domain, site);
    // 第 2 遍：原生 teardown 遍（逐对象逐字段，对象末字段完成即提交置 DEAD 并入 pendingFree）
    for (const o of state.whiteList) {
      const plan = state.planById.get(o.id)!;
      const steps = ensureTeardownSteps(host, plan, site);
      const count = Math.max(1, steps.length);
      for (let f = 1; f <= count; f++) {
        sweepTeardownField(host, domain, o.id, f, { site });
        if (state.fatalFault !== null) {
          throw state.fatalFault;
        }
      }
    }
    sweepFinishTeardownPass(host, domain, site);
  }
  const summary = sweepResetFlags(host, domain, site);
  if (state.firstFault !== null) {
    throw state.firstFault;
  }
  return summary;
}

// ---------------------------------------------------------------------------
// S2.7-2：域结束统一故障落点（K7-D4）与 rc_only Debug 第 5 步 Tarjan SCC（K7-D11 / FC-S272-1）
// ---------------------------------------------------------------------------

/**
 * 全运行时唯一二次可恢复故障判定入口（D332 / D333 根本收敛）：
 * 区分“同一在途可恢复故障沿嵌套析构帧上抛”与“故障拆除态下新触发的二次可恢复故障”。
 */
export function isSecondRecoverableTeardownFault(
  domain: JnGcHeapDomain,
  err: Fault,
  localFirstFault: Fault | null,
): boolean {
  if (localFirstFault !== null && err !== localFirstFault) return true;
  return domain.teardownFaulting && err !== domain.inFlightTeardownFault;
}

/** 全运行时唯一在途故障拆除态登记入口 */
export function markInFlightTeardownFault(domain: JnGcHeapDomain, err: Fault): void {
  domain.teardownFaulting = true;
  if (domain.inFlightTeardownFault === null) {
    domain.inFlightTeardownFault = err;
  }
}

/**
 * 全运行时统一致命拆除落盘入口（FC-D332-2 / FC-D332-3 / 核对补充 #1）：
 * 同步写入 teardownCursor Fatal 终态与 claimedFullCleanup=false；仅在首次从非 Fatal 转入 Fatal 时发射诊断，
 * 避免内层 gcRelease 与外层 unwindForFaultTeardown / recordTeardownFault / syncCursorFromSweepStep 重复写 diag_event。
 */
export function commitTeardownFatal(
  domain: JnGcHeapDomain,
  fatal: Fault,
  site: string,
  onFatalDiag?: (code: string, site: string) => void,
): void {
  const cursor = domain.teardownCursor;
  const firstFatal = cursor.phase !== "Fatal";
  cursor.phase = "Fatal";
  cursor.fatalCode = fatal.fault;
  cursor.fatalFault = fatal;
  cursor.claimedFullCleanup = false;
  if (fatal.fault === "FAULT_DURING_TEARDOWN" && cursor.faultCount < 2) {
    cursor.faultCount = 2;
  }
  if (firstFatal) {
    onFatalDiag?.(fatal.fault, site);
  }
}

/**
 * 统一故障落点（设计卡 §0.3 B / K7-D4）：全阶段（第 2.1 / 2.2 / 2.3 / 5 步）共用同一套首次/二次/致命判定。
 * - 非 Fault（Violation / 断言）原样抛出、绝不吞掉或续做；
 * - 自身致命级故障（JN_GC_FATAL_FAULT_CODES）立即置 phase="Fatal" 照报原名即停；
 * - 首次可恢复故障置 faultCount=1 / teardownMode="FaultTeardown" / domain.teardownFaulting=true，保留三层续点；
 * - 二次可恢复故障立即置 faultCount=2 / phase="Fatal" / fatalCode="FAULT_DURING_TEARDOWN" / claimedFullCleanup=false。
 */
export function recordTeardownFault(
  host: GcHost,
  domain: JnGcHeapDomain,
  err: unknown,
  site: string,
  onFatalDiag?: (code: string, site: string) => void,
): { readonly outcome: GcSweepStepOutcome; readonly fault: Fault } {
  if (!(err instanceof Fault)) {
    throw err;
  }
  const cursor = domain.teardownCursor;
  if (isFatalSweepFault(host, err.fault)) {
    commitTeardownFatal(domain, err, site, onFatalDiag);
    return { outcome: err.fault, fault: err };
  }
  if (cursor.faultCount === 0) {
    cursor.faultCount = 1;
    cursor.firstFault = err;
    cursor.teardownMode = "FaultTeardown";
    markInFlightTeardownFault(domain, err);
    return { outcome: "RECOVERABLE_FAULT", fault: err };
  }
  const fatal = new Fault(
    "FAULT_DURING_TEARDOWN",
    `域结束故障拆除期间再次触发可恢复故障（原故障 ${err.fault}）：${err.message}`,
    site,
  );
  commitTeardownFatal(domain, fatal, site, onFatalDiag);
  return { outcome: "FAULT_DURING_TEARDOWN", fault: fatal };
}

/**
 * S2.7-2（next/03 §13.4–§13.5 / K7-D11 / FC-S272-1）：
 * 在排除防御保留闭包 M 后的残余子图上运行 Tarjan SCC，检出全部强引用环分量（含自环）。
 * 构图唯一调用 detachByDesc 只读回调（绝不调 clearSlot()、绝不写第二套遍历），并校验构图前后 rc 零变动。
 */
export function detectRcOnlyResidualCycles(
  host: GcHost,
  domain: JnGcHeapDomain,
  residualObjs: readonly GcObj[],
  site: string,
): RcOnlyCycleComponent[] {
  if (residualObjs.length === 0) return [];
  const ordered = [...residualObjs].sort((a, b) => a.id - b.id);
  const residualSet = new Set<GcObj>(ordered);
  const rcSnap = new Map<GcObj, number>();
  const adj = new Map<GcObj, GcObj[]>();

  for (const o of ordered) {
    rcSnap.set(o, o.rc);
    const outs: GcObj[] = [];
    const desc = lookupGcTypeDesc(host, domain, o.typeIdx, site);
    // FC-S272-1：唯一复用 detachByDesc 只读收集诱导子图强出边，绝不调 slot.clearSlot()
    detachByDesc(
      host,
      domain,
      o,
      desc,
      (slot) => {
        if (residualSet.has(slot.target)) {
          outs.push(slot.target);
        }
      },
      site,
    );
    adj.set(o, outs);
  }

  // FC-S272-1：只读构图不得改写任何对象 rc
  for (const o of ordered) {
    if (o.rc !== rcSnap.get(o)) {
      host.assertion(
        `FC-S272-1：rc_only Tarjan SCC 只读构图误改了对象 ${o.typeName}#${o.id} 的 rc（${rcSnap.get(o)} -> ${o.rc}）@${site}`,
      );
    }
  }

  // 标准 Tarjan SCC（确定性按 obj.id 升序遍历）
  let nextIndex = 0;
  const indexMap = new Map<GcObj, number>();
  const lowlink = new Map<GcObj, number>();
  const onStack = new Set<GcObj>();
  const stack: GcObj[] = [];
  const rawSccs: GcObj[][] = [];

  const strongConnect = (v: GcObj): void => {
    indexMap.set(v, nextIndex);
    lowlink.set(v, nextIndex);
    nextIndex += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indexMap.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indexMap.get(w)!));
      }
    }

    if (lowlink.get(v) === indexMap.get(v)) {
      const comp: GcObj[] = [];
      while (stack.length > 0) {
        const w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      rawSccs.push(comp);
    }
  };

  for (const o of ordered) {
    if (!indexMap.has(o)) strongConnect(o);
  }

  const cycles: RcOnlyCycleComponent[] = [];
  for (const comp of rawSccs) {
    const isCyclic =
      comp.length > 1 ||
      (comp.length === 1 && (adj.get(comp[0]!)?.includes(comp[0]!) === true));
    if (!isCyclic) continue;
    comp.sort((a, b) => a.id - b.id);
    cycles.push({
      objIds: comp.map((o) => o.id),
      sites: comp.map((o) => o.site),
      typeNames: comp.map((o) => o.typeName),
    });
  }
  cycles.sort((a, b) => (a.objIds[0] ?? 0) - (b.objIds[0] ?? 0));
  return cycles;
}

/**
 * S2.7-2：域结束第 2.2 / 第 5 步自动推进当前活跃 GcSweepState（WeakInval → Detach → Teardown → Reset），
 * 直接复用 S2.7-1 全部原语并把故障计数与 Fatal 状态实时同步回 domain.teardownCursor。
 */
export function runDomainSweepToReset(
  host: GcHost,
  domain: JnGcHeapDomain,
  site: string,
  onFatalDiag?: (code: string, site: string) => void,
): void {
  const state = domain.sweepState;
  if (state === null) return;
  const cursor = domain.teardownCursor;

  const syncFromSweep = (): boolean => {
    cursor.faultCount = state.faultCount;
    if (state.firstFault !== null && cursor.firstFault === null) {
      cursor.firstFault = state.firstFault;
    }
    if (cursor.faultCount >= 1) {
      cursor.teardownMode = "FaultTeardown";
    }
    if (state.subStep === "Fatal" || state.fatalFault !== null) {
      const fatal =
        state.fatalFault ??
        new Fault(state.fatalCode !== "NONE" ? state.fatalCode : "FAULT_DURING_TEARDOWN", "清扫致命终止", site);
      commitTeardownFatal(domain, fatal, site, onFatalDiag);
      return true;
    }
    return false;
  };

  if (state.subStep === "WeakInval") {
    sweepInvalidateWeak(host, domain, site);
    cursor.subStep = "Detach";
    // 第 1 遍：拆边遍
    for (const o of state.whiteList) {
      const plan = state.planById.get(o.id)!;
      const slots = ensureDetachSlots(host, domain, plan, site);
      for (let k = 1; k <= slots.length; k++) {
        sweepDetachEdge(host, domain, o.id, k, { site });
        if (syncFromSweep()) return;
      }
    }
    sweepFinishDetachPass(host, domain, site);
    cursor.subStep = "Teardown";
    // 第 2 遍：原生 teardown 遍
    for (const o of state.whiteList) {
      const plan = state.planById.get(o.id)!;
      const steps = ensureTeardownSteps(host, plan, site);
      const count = Math.max(1, steps.length);
      for (let f = 1; f <= count; f++) {
        sweepTeardownField(host, domain, o.id, f, { site });
        if (syncFromSweep()) return;
      }
    }
    sweepFinishTeardownPass(host, domain, site);
    cursor.subStep = "Reset";
  }

  if (state.subStep === "Reset") {
    sweepResetFlags(host, domain, site);
    cursor.subStep = "None";
  }
}
