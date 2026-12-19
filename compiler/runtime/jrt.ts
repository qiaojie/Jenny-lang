// ============================================================================
// jrt —— M2b-1 参考执行的审计运行时
//
// 依据：docs/plan/archive/m2b_reference_execution_plan.md；语义以
// docs/plan/archive/m2b_reference_execution_semantics.md（R0 对照表）为准，表中每行注明规范出处。
//
// 两层实体：
//   Cell（存储单元）：栈槽、字段、缓冲区元素、堆块内容。带代际号；移出、覆写、
//                    作用域结束、所在缓冲区释放都使取自它的位置引用失效。
//   Res（资源）：堆块、缓冲区、字符串缓冲、带析构钩子的实例、错误节点。
//                用于判定双重析构（V1）与泄漏（V2）。
// 只判真实的内存错误（R0 §0 第 1 条），不复判静态规则；不 import 检查器（计划 §2 第 2 条）。
// ============================================================================

import { BUILTIN_ERRORS_ALL, BUILTIN_PRECONDITIONS, FAULT_CODE_NAME_MAP, FAULT_CODE_VARIANTS } from "../src/sema/builtins.gen.ts";
import { lookupBuiltinMethod } from "../src/sema/builtin_index.ts";
import type { ArenaOpKind } from "../src/core/arena_access.ts";
import { inherentMethodCoversTraitImpl, parseTupleFieldIndex } from "../src/core/ast.ts";
import { BUILTIN_PRECOND_HOST, type BuiltinPrecondHost } from "../src/core/builtin_precond_hosts.ts";
import {
  GlobalArenaTable,
  arenaAccess,
  arenaAllocObj,
  arenaAllocSlice,
  arenaAllocSliceFill,
  arenaAllocStr,
  arenaEmptySlice,
  arenaNew,
  arenaPtrAt,
  arenaPtrEq,
  arenaPtrLen,
  arenaSubSlice,
  dropArenaGuard,
  dropBumpArena,
  isArenaGuard,
  isArenaPtr,
  isArenaPtrLive,
  isBumpArena,
  type ArenaAccessOpts,
  type ArenaChunk,
  type ArenaGuardV,
  type ArenaHost,
  type ArenaPtrV,
  type ArenaStaleEvent,
  type ArenaTrack,
  type BumpArenaV,
} from "./arena_rt.ts";
import {
  HASH32_BASIS,
  JN_GC_COLLECT_DEFAULT_GROWTH,
  JN_GC_COLLECT_DEFAULT_THRESHOLD,
  JN_GC_COLLECT_MAX_THRESHOLD,
  JN_GC_FATAL_FAULT_CODES,
  JN_GC_FLAG_ACCESSED,
  JN_GC_FLAG_DEAD,
  JN_GC_FLAG_HAS_WEAK,
  JN_GC_FLAG_MARKED,
  JN_GC_KB_READ_DEFAULT_MAX,
  JN_GC_WEAK_NULL_IDX,
  assertTraceableLiveCountConsistent,
  closeGcDomain,
  fmix32,
  mixHash32,
  commitTeardownFatal,
  createGcDomain,
  defineGcType,
  detectRcOnlyResidualCycles,
  gcAlloc,
  gcCheckAlive,
  gcCollectCycles,
  gcCompLink,
  gcCompUnlink,
  gcDerefVal,
  gcDomainSnapshot,
  gcEnterGuard,
  gcExitGuard,
  gcOverwriteInPlace,
  gcPlaceLoc,
  gcRefEq,
  gcRefHash,
  gcRelease,
  gcRetain,
  gcShadowBindCell,
  gcShadowPop,
  gcShadowPush,
  gcShadowSet,
  gcSweepBegin,
  gcUpgradeGuard,
  gcWeakCreate,
  gcWeakEq,
  gcWeakIsAlive,
  gcWeakIsLiveReadOnly,
  gcWeakUpgrade,
  gcWriteCheck,
  isSecondRecoverableTeardownFault,
  markInFlightTeardownFault,
  recordTeardownFault,
  resolvePathDescIdx,
  runDomainSweepToReset,
  shouldTriggerFallbackCollect,
  sweepDetachEdge,
  sweepFinishDetachPass,
  sweepFinishTeardownPass,
  sweepInvalidateWeak,
  sweepResetFlags,
  sweepSkipNonWhiteDetach,
  sweepSkipNonWhiteTeardown,
  sweepTeardownField,
  type CompositeRootHostKind,
  type DomainTeardownCursor,
  type DomainTeardownPhase,
  type DomainTeardownSubStep,
  type GcAuditMode,
  type GcAuditStats,
  type GcCollectResult,
  type GcDomainEndReport,
  type GcDomainOptions,
  type GcDomainSnapshot,
  type GcEdgeSlotRef,
  type GcGuardMode,
  type GcGuardV,
  type GcHost,
  type GcObj,
  type GcOverflowSnapshot,
  type GcRefV,
  type GcRuntimePolicy,
  type GcSweepObjPlan,
  type GcSweepState,
  type GcSweepStats,
  type GcSweepStepOutcome,
  type GcSweepStepResult,
  type GcSweepSubStep,
  type GcTraceFilter,
  type GcWeakV,
  type HandleEntryAuditView,
  type HandleTableAuditView,
  type JnGcCompositeRoot,
  type RcOnlyCycleComponent,
  type JnGcHeapDomain,
  type JnGcShadowFrame,
  type RuntimeGcTypeDesc,
} from "./gc_rt.ts";
import {
  isQuiescentSafepoint,
  runGcAuditSnapshot,
  runGcSafepointAudit,
  shouldTriggerAutoAuditOnAlloc,
  type GcAuditObjectSnapshot,
  type GcAuditVectorSnapshot,
  type GcAuditVerdict,
  type InFlightOwner,
  type RuntimeAuditView,
} from "./gc_audit.ts";
import {
  JrtProfiler,
  type ProfileOutcomeKind,
  type TestProfileReport,
  type ValueByteSplit,
} from "./profiler.ts";
import {
  GoldenStreamRecorder,
  serializeGoldenStream,
  type GoldenStreamEvent,
  type GoldenStreamHeader,
} from "./golden_stream.ts";

export {
  JN_GC_COLLECT_DEFAULT_GROWTH,
  JN_GC_COLLECT_DEFAULT_THRESHOLD,
  JN_GC_COLLECT_MAX_THRESHOLD,
  JN_GC_FATAL_FAULT_CODES,
  JN_GC_FLAG_ACCESSED,
  JN_GC_FLAG_DEAD,
  JN_GC_FLAG_HAS_WEAK,
  JN_GC_FLAG_MARKED,
  JN_GC_KB_READ_DEFAULT_MAX,
  JN_GC_WEAK_NULL_IDX,
  assertTraceableLiveCountConsistent,
  gcDomainSnapshot,
  gcWeakIsLiveReadOnly,
  isArenaGuard,
  isArenaPtr,
  isBumpArena,
  serializeGoldenStream,
  type ArenaAccessOpts,
  type ArenaGuardV,
  type ArenaPtrV,
  type ArenaStaleEvent,
  type ArenaTrack,
  type BumpArenaV,
  type CompositeRootHostKind,
  type GcAuditMode,
  type GcAuditObjectSnapshot,
  type GcAuditStats,
  type GcAuditVectorSnapshot,
  type GcAuditVerdict,
  type GcCollectResult,
  type GcDomainEndReport,
  type GcDomainOptions,
  type GcDomainSnapshot,
  type GcEdgeSlotRef,
  type GcGuardMode,
  type GcGuardV,
  type GcObj,
  type GcRuntimePolicy,
  type GcSweepObjPlan,
  type GcSweepState,
  type GcSweepStats,
  type GcSweepStepOutcome,
  type GcSweepStepResult,
  type GcSweepSubStep,
  type GcOverflowSnapshot,
  type GcRefV,
  type GcTraceFilter,
  type GcWeakV,
  type GoldenStreamEvent,
  type GoldenStreamHeader,
  type JnGcCompositeRoot,
  type JnGcHeapDomain,
  type JnGcShadowFrame,
  type RuntimeGcTypeDesc,
};

// ---------------------------------------------------------------------------
// 违例、故障与计步
// ---------------------------------------------------------------------------

/** R0 §0：V1 内存违例与 V2 泄漏 */
export type ViolationKind =
  | "UAF" //            经已释放的存储访问
  | "DOUBLE_DROP" //    重复析构
  | "READ_MOVED" //     读已移交的槽
  | "READ_UNINIT" //    读未初始化的槽
  | "STALE_REF" //      经失效的位置引用或视图访问（存储已移出、覆写或重新分配）
  | "UNCHECKED_OOB" //  uncheck 列出序列下标越界——编译期证明与运行期观测不一致（健全性缺陷）
  | "FENCE_ESCAPE" //   rcheck 围栏出口时被借根对象的计数没回到入口值：guard 逃出了围栏，E0227 的编译期证明与运行期观测不一致（健全性缺陷，设计卡 J4）
  | "LEAK" //           结束时仍存活的资源
  | "GC_AUDIT_MISSED_ROOT" //    S2.6 GC 审计：漏根
  | "GC_AUDIT_DANGLING_ROOT" //  S2.6 GC 审计：悬根（含 6 子码）
  | "GC_AUDIT_MISSED_TRACE" //   S2.6 GC 审计：漏追踪（含多余伪边）
  | "GC_AUDIT_MISSED_DETACH"; // S2.6 GC 审计：漏拆边

export class Violation extends Error {
  readonly kind: ViolationKind;
  readonly site: string;
  constructor(kind: ViolationKind, message: string, site: string) {
    super(`[${kind}] ${message} @${site}`);
    this.kind = kind;
    this.site = site;
  }
}

/** 规范定义的故障（core/04 §7.5），不是违例 */
export class Fault extends Error {
  readonly fault: string;
  readonly site: string;
  constructor(fault: string, message: string, site: string) {
    super(`${fault}: ${message} @${site}`);
    this.fault = fault;
    this.site = site;
  }
}

/**
 * 类型混淆：值的种类与操作不符（如在 Result 上取字段）。静态类型检查本应拒绝这类程序；
 * 参考执行不复判类型，归为“ill-typed”，不计内存违例
 */
export class TypeConfusion extends Error {}

/** R9-B2 / D215：字典求不出布局 / typeid 或类型集候选失配——归“不可执行”，不给兜底值 */
export class Unrunnable extends Error {}

/** R9-B2：装载器注入的类型查询器（与静态 sizeof/alignof/typeid 同一组函数）；ty 为具体类型 TypeExpr JSON */
export interface RtTypeQuery {
  layout(ty: unknown): { size: number; align: number } | null;
  typeId(ty: unknown): bigint;
  /** S3-Spin-2（R03 §3.2 槽 10）：查询具体类型的 10 位内建谓词位图（推迟或无法判定返回 null） */
  predMask?(ty: unknown): number | null;
}

/** 蓝图测试失败（assert 为假或 ? 传出错误），不是故障 */
export class TestFail extends Error {}

/** 计步预算用完（计划 §3.1 的 T 类） */
export class StepLimit extends Error {}

// ---------------------------------------------------------------------------
// 资源与存储单元
// ---------------------------------------------------------------------------

export type ResKind = "box" | "buf" | "strbuf" | "inst" | "node" | "stackbuf" | "guard" | "hobj" | "arena" | "arena_chunk";

export class Res {
  readonly id: number;
  readonly kind: ResKind;
  readonly type: string;
  readonly site: string;
  live = true;
  /** 析构钩子运行中（重入析构判定，core/02 §3.4 第 5 条） */
  dropping = false;
  /** strbuf 的引用计数（core/01 §3.2）；其余资源恒为 1 */
  rc = 1;
  constructor(id: number, kind: ResKind, type: string, site: string) {
    this.id = id;
    this.kind = kind;
    this.type = type;
    this.site = site;
  }
}

export type CellState = "uninit" | "alive" | "moved";

export class Cell {
  readonly id: number;
  readonly name: string;
  readonly site: string;
  /** 绑定是否拥有其值；只有拥有的单元在出口析构（core/02 §3.2） */
  readonly owned: boolean;
  /** D387：只读契约观察槽（ensures 的 result 绑定）：退出时不释放值携带的独占借用标签，标签所有权归外层返回或 abortReturnOnFault 清理路径 */
  readonly preserveExcl: boolean;
  state: CellState;
  value: Value;
  gen = 0;
  /** 存储本身已释放（作用域结束、所在缓冲区或堆块释放） */
  dead = false;
  /** 语句级右值临时（自定义 @operator("[]") 或区间切片产出）：rt.use 时移出而非复制 */
  rval = false;
  /** `rt.tmp` 产出的语句级临时（纯右值，没有具名位置）：传给 own 形参时由被调方移出（D114，`stabilizeOwn`） */
  stmtTemp = false;
  /**
   * `rcheck` 围栏的读借用计数（普通对象通道，next/05 §3.1 第 3 条、§7；设计卡 RF-5）：记在被借**根对象所在的单元**上，
   * 围栏内取 guard 加一、guard 析构减一；非 0 期间根对象的析构、`own` 移交、`mut` 改写经 `writeGate` 报 `RUNTIME_BORROW_VIOLATION`
   */
  rbc = 0;
  /**
   * 槽位声明族标签（B2b，设计卡 §0.4.1）：经 `normalizeSlotTy` 归一后的轻量标签
   * （10 整型 / f32 / f64 / bool / char / guard / 可空标量 `"T?"` / 递归元组 `"(T0, ...)"` / 可空元组 `"(...)?"`），
   * 其余非标量槽为 `null`，热路径只需判空。
   */
  readonly ty: string | null;
  /** S2.6：绑定到本单元的影子帧槽位列表（exit/tend/dropCell 退出时原位清零） */
  gcShadowBindings: { frame: JnGcShadowFrame; slotIdx: number }[] | null = null;
  /** S2.6：绑定到本单元的复合根链表节点（exit/tend/dropCell 退出时原位摘除；assign/lwrite 覆写时构造瞬态镜像根） */
  gcCompRoot: JnGcCompositeRoot | null = null;
  /** S2.6：若本单元为 GcObj 载荷单元，反向指向所属 GcObj（供 lwrite 与 Vec 脱离析构解析字段/元素描述符） */
  gcOwnerObj: GcObj | null = null;
  /** S2.6：若本单元为 Box / Handle / Vec / SlotBuf 元素载荷单元，记录其载荷描述符下标与类型字典（供 lwrite 瞬态镜像根复用） */
  gcElemTypeIdx = 0;
  gcElemTypeDicts?: readonly Value[];
  /** P-38 Q16：mut dyn 宿主 Cell 独占借用载体（懒初始化） */
  excl?: ExclCarrier;
  /** P37 / D336：定长数组 `[N]T` 切片视图的双向回写锚点（经切片写/swap 同步回写 `rec.f[key]`，直写数组同步刷新切片单元） */
  arrayBacking?: {
    readonly rec: Rec;
    readonly key: string;
    readonly hostCell: Cell;
    readonly hostPath: readonly string[];
  };
  constructor(id: number, name: string, value: Value, state: CellState, owned: boolean, site: string, ty: string | null = null, preserveExcl = false) {
    this.id = id;
    this.name = name;
    this.value = value;
    this.state = state;
    this.owned = owned;
    this.site = site;
    this.ty = normalizeSlotTy(ty);
    this.preserveExcl = preserveExcl;
  }
}

// ---------------------------------------------------------------------------
// 值（R0 §1）
// ---------------------------------------------------------------------------

/** 记录：struct / 元组 / 定长数组（字段名用 "0"、"1"…）；mv 记钩子体内已移出的字段 */
export interface Rec {
  readonly k: "rec";
  readonly t: string;
  readonly f: Record<string, Value>;
  /** 带析构钩子的实例身份（双重析构判定）；无钩子为 null */
  readonly res: Res | null;
  readonly mv: Set<string>;
  /** R7-B2：泛型实例的 impl 层字典（`W<i32>` → [i32 的 TypeDict]；常量位存 IntV）——
      动态/bound 分派时由 rt.call 前插进方法调用，不参与 ==/移动/复制的值语义 */
  readonly dicts?: readonly Value[];
  /** B2b：元组各分量的声明族标签（仅 `t === "[]"` 元组挂上，供 `lwrite` / `coerce` 重挂核对） */
  readonly fieldTys?: readonly (string | null)[];
  /** B2b：定长数组 `[N]T` 的精确元素族标签（`core/01 §1.4` 定长数组元素不按拓宽转换） */
  readonly elemTy?: string | null;
  /** P37 / D336：定长数组 `[N]T` 共享切片代理单元表（不随 `copy()` 复制，保证各切片与原数组双向实时同步） */
  elemCells?: Cell[];
  /** P-38 Q16：定长数组 `[N]T` 独占借用载体（懒初始化） */
  excl?: ExclCarrier;
}
export interface EnumV {
  readonly k: "enum";
  readonly t: string;
  readonly v: string;
  readonly p: Value[];
  readonly anyError?: boolean;
  /** R7-B2：同 Rec.dicts */
  readonly dicts?: readonly Value[];
  /** 台账 D121 ①：带用户 drop 钩子的枚举值已进入析构（钩子只跑一次；再次析构是 DOUBLE_DROP） */
  hooked?: boolean;
  /** 台账 D148：已被 own 模式移出的载荷位置（下标的字符串形式，与 Rec.mv 同口径）；宿主析构与再读都认它。惰性创建 */
  mv?: Set<string>;
}
export interface Box {
  readonly k: "box";
  readonly res: Res;
  readonly cell: Cell;
  /** S2.6（设计卡 §3.3 D）：具体类型的 GC 描述符下标（heap dyn 擦除追踪用；0 表示不含 gc） */
  readonly gcTypeIdx?: number;
  /** 泛型堆块载荷的运行期类型字典（用于 type_param 解析） */
  readonly typeDicts?: readonly Value[];
}
export interface Buf {
  readonly res: Res;
  readonly cells: Cell[];
  /** P-38 Q16：Vec / new stack 缓冲独占借用载体（懒初始化） */
  excl?: ExclCarrier;
}

/** P-38 Q16：独占借用标签树载体（仙人掌栈根表，仅挂在具体缓冲/数组/Cell 上，零模块级状态） */
export interface ExclCarrier {
  readonly kind: "buf" | "rec" | "cell";
  roots: ExclTagNode[];
}

/** P-38 Q16：独占借用标签树节点（单一持有者不变量：每个存活标签恰由一个值槽持有，释放时将存活子标签重挂父节点） */
export interface ExclTagNode {
  readonly id: number;
  readonly carrier: ExclCarrier;
  readonly kind: "mut" | "read";
  readonly lo: number;
  readonly hi: number;
  readonly wholeCarrier: boolean;
  parent: ExclTagNode | null;
  children: ExclTagNode[];
  alive: boolean;
  readonly site: string;
}
/** Vec 头：内联值，buf 随重新分配改指 */
export interface VecV {
  readonly k: "vec";
  readonly t: string;
  buf: Buf;
  cap: number;
  /** R7-B5：元素字典（`impl<T> Sz for Vec<T>` 的 impl 层实参） */
  readonly dicts?: readonly Value[];
}
/** SlotBuf 头：固定容量槽位缓冲区（next/10 §2.2 / library/builtin/slots.jni） */
export interface SlotBufV {
  readonly k: "slotbuf";
  readonly t: string;
  readonly cap: number;
  readonly res: Res;
  readonly cells: (Cell | null)[];
  /** S2.1b-3：元素字典（`impl<T> Tr for SlotBuf<T>` 的 impl 层实参） */
  readonly dicts?: readonly Value[];
}
/** InlineBuf 头：固定容量内联有序缓冲区（P-39 / library/builtin/slots.jni；零堆分配，活前缀 `[0, len)`） */
export interface InlineBufV {
  readonly k: "inlinebuf";
  readonly t: string;
  readonly cap: number;
  readonly buf: Buf;
  /** 实例字典（`[elemDict, capIntV]`，供扩展 impl 与 GC 描述符恢复使用） */
  readonly dicts?: readonly Value[];
}
export interface StrBuf {
  readonly res: Res | null; // null = 静态区（literal），永不释放
  readonly text: string;
  readonly bytes?: Uint8Array;
}
export interface StrV {
  readonly k: "str";
  sb: StrBuf;
  /** 关闭 D351：标记静态字符串字面量（literal），与 String 区分运行期分派与边界定型 */
  readonly lit?: true;
}
/** P-06 v2.2 §3.2：可变 UTF-8 字符串构建器 StringBuf（3P，UniqueMove，into_string 收缩冻结关 G-62） */
export interface StringBufV {
  readonly k: "strbuf";
  res: Res;
  text: string;
  bytes: Uint8Array;
  cap: number;
  isAscii: boolean;
  viewSb: StrBuf | null;
}
/** P-06 v2.2 §3.3.3：跨 jrt ↔ C99 确定性 Debug 类型描述符（静态保真 f32 / T? / Tuple / opaque 域） */
export type FmtDebugDesc =
  | "f32"
  | "f64"
  | "void"
  | "gc"
  | "gc_weak"
  | "handle_own"
  | "handle_weak"
  | "arena"
  | "borrow"
  | "raw"
  | "shared"
  | "fn"
  | "dyn_other"
  | "dyn_debug"
  | { readonly k: "opt"; readonly inner: FmtDebugDesc | null }
  | { readonly k: "res"; readonly ok: FmtDebugDesc | null; readonly err: FmtDebugDesc | null }
  | { readonly k: "tup"; readonly items: readonly (FmtDebugDesc | null)[] }
  | { readonly k: "seq"; readonly elem: FmtDebugDesc | null }
  | { readonly k: "heap"; readonly inner: FmtDebugDesc | null }
  | { readonly k: "range"; readonly elem: FmtDebugDesc | null }
  | { readonly k: "slotput"; readonly elem: FmtDebugDesc | null };
/**
 * 视图：str / []T（core/03）。字符串视图校验缓冲区存活；切片视图在创建时快照所覆盖的单元
 * （真实实现中切片长度创建即固定），访问时逐个校验——缓冲区重新分配或元素被 pop 都会暴露。
 */
export interface View {
  readonly k: "view";
  readonly sb: StrBuf | null;
  readonly buf: Buf | null;
  readonly cells: readonly Cell[];
  readonly lo: number;
  readonly hi: number;
  readonly hostCell?: Cell;
  readonly hostGen?: number;
  /** Arena 切片/串视图所属底层块（null 表示空切片/空串；块释放后访问必抛 UAF） */
  readonly arenaChunk?: ArenaChunk | null;
  /** P-38：一等可写独占切片视图标记（`mut []T` 为 true，`[]T` 为 false/undefined） */
  readonly mutable?: boolean;
  /** Arena 切片视图在块内的起始槽偏移（仅供 JrtProfiler 统计用，不做借用/写检查） */
  readonly arenaBase?: number;
  /** 切片元素类型字典（`[]i64` / `mut []i64` 擦成 dyn 时用来匹配 impl） */
  dicts?: readonly Value[];
  /** P-38 Q16：独占/读降级借用标签（单一持有者：由承载本 View 的槽或值唯一释放） */
  exclTag?: ExclTagNode;
  /** P-06 v2.2：擦除为 dyn Display / dyn Debug 时的静态类型描述符 */
  fmtDesc?: FmtDebugDesc;
}
/** 位置引用：借用绑定、mut 实参、元素位置（R0 §1 Loc） */
/**
 * `rcheck` 围栏入口记下的令牌（设计卡 §2.7.1、J4；台账 D140）：各清单根的根单元，和**这一层围栏发出、尚未释放的 guard 数**（`outstanding`）。
 * 出口审计看 `outstanding`——这一层的 guard 出口时仍有没释放的才是逃逸；根单元上的 `Cell.rbc` 只给写入关口用，不参与审计
 * （内层围栏里结束外层 guard 会让根的计数比入口少，计数快照对不上，但这一层没有任何 guard 逃出）
 */
interface FenceToken {
  readonly roots: readonly Cell[];
  outstanding: number;
  readonly site: string;
}

export interface Loc {
  readonly k: "loc";
  readonly cell: Cell;
  readonly gen: number;
  readonly path: readonly string[];
  /**
   * 被访问对象的**根单元**（设计卡 RF-6）：下标位置 / 堆块内容位置 / 切片元素位置的 `cell` 是元素自己的单元，丢了宿主；
   * 这里回指宿主的根单元，写入关口 `writeGate` 靠它找到被围栏借用的根。省略表示根就是 `cell`（命名绑定与字段路径）
   */
  readonly root?: Cell;
  /** P-38 Q16：访问凭证标签（mut dyn 胖指针或经视图/子路径派生的元素位置携带） */
  readonly exclTag?: ExclTagNode;
  /** P-38 Q16：仅当 true 时本 Loc 是 exclTag 的唯一持有者（subLoc / 方法 self 借用恒剥离） */
  readonly exclOwned?: boolean;
  /** P-38 Q16：Vec/定长数组下标直访时的底层载体与元素区间 [exclLo, exclHi) */
  readonly exclBuf?: Buf;
  readonly exclRec?: Rec;
  readonly exclLo?: number;
  readonly exclHi?: number;
  readonly exclWhole?: boolean;
  /** P-06 v2.2：擦除为 dyn Display / dyn Debug 时的静态类型描述符 */
  readonly fmtDesc?: FmtDebugDesc;
}
/** `heap fn` / 栈借用守卫闭包的载荷：生成的函数体 + 环境盒（own/copy 捕获或栈闭包 gc 守卫单元） */
export interface HfnV {
  readonly k: "hfn";
  readonly fn: (...args: Value[]) => Value;
  readonly env: Cell[];
  /** true 表示带 gc 借用捕获守卫的栈闭包：析构时逆序释放守卫，复制时剥离 env（仿 D304） */
  readonly stackGuard?: boolean;
  /** S2.6（设计卡 §3.3 D）：合成 closure_env 的 GC 描述符下标（0 表示环境不含 gc） */
  readonly envTypeIdx?: number;
  /** 泛型宿主函数创建闭包时捕获的运行期类型字典（供 closure_env / type_param 解析） */
  readonly dicts?: readonly Value[];
}
/**
 * 句柄值（next/05 §1.1；RF-1、RF-2）：主柄 `handle(own) T` 带 `own`，弱柄 `handle T` 不带；`idx` 是句柄表项序号，`gen` 是取得时的代际号，
 * `tid` 是句柄静态类型对应的类型指纹（RF-3，观测时与表项的类型比较）。空弱柄是 JS `null`，不是 HandleV
 */
export interface HandleV {
  readonly k: "handle";
  readonly own: boolean;
  readonly idx: number;
  readonly gen: number;
  readonly tid: bigint;
}
/**
 * guard 值（`borrow T` / `borrow(mut) T`，next/05 §4）：自带一个资源 `res`，解锁就是它的析构动作（§2.6）。`at` 是指向被借对象的位置引用（RF-4）；
 * `idx` / `gen0` 是句柄通道的表项序号与取得时的代际快照（只用于内部自校验，FC-1）。
 */
/** guard 的公共部分（next/05 §4.2；设计卡 §2.2）：解锁就是它的析构动作 */
interface GuardBase {
  readonly k: "guard";
  readonly mode: "read" | "mut";
  readonly res: Res;
  readonly at: Loc;
}
/** 句柄通道：计数在句柄表项上 */
export interface HandleGuardV extends GuardBase {
  readonly chan: "handle";
  readonly idx: number;
  readonly gen0: number;
}
/** 围栏（`rcheck`）通道：计数在被借根对象所在的单元 `Cell.rbc` 上（设计卡 §2.7） */
export interface FenceGuardV extends GuardBase {
  readonly chan: "fence";
  readonly root: Cell;
  /** 取得它的那一层围栏（台账 D140）；围栏已不在作用域栈上（闭包体在围栏外被调用等）时为 null，不参与审计 */
  readonly token: FenceToken | null;
}
export type GuardV = HandleGuardV | FenceGuardV | ArenaGuardV;
/** 泛型实例化类型字典与见证字典（next/01 §3.2 JnTypeDict / §3.4 JnWitnessDict 的参考执行形态） */
export interface TypeDict {
  readonly k: "tdict";
  readonly name: string | null;
  readonly id: bigint;
  readonly size: bigint;
  readonly align: bigint;
  readonly trivialCopy: boolean;
  readonly needsDrop: boolean;
  readonly allowedMethods: ReadonlySet<string> | null;
  /** R7-B2：泛型名义类型的实例实参字典（`W<i32>` 的字典 → [i32 的字典]）——
      bound 关联函数 `T.f()` 经 callBoundStatic 由此取 impl 层字典。
      R8：常量实参位存 IntV，故元素类型放宽为 Value */
  readonly instanceDicts?: readonly Value[];
  /** R8：头名（`W<i32>` → "W"、`[3]u8` → "arr"、`heap T` → "heap"）——目标模式按头分桶 */
  readonly head?: string;
  /** R8：`[N]T` 字典的长度位（arr 模式的常量匹配） */
  readonly arrLen?: bigint;
  /** R9-B2：字典代表的具体类型（TypeExpr JSON）；null = 求不出（布局/typeid 读取报不可执行） */
  readonly ty?: unknown;
  /** R9-B2：具体类型的缓存键（模板 + 子键） */
  readonly tkey?: string;
  /** R9-B2：装载器注入查询器后，布局 / typeid 是否求得（false 时 size/align/id 无意义） */
  readonly layoutKnown?: boolean;
  readonly idKnown?: boolean;
  /** S3-Spin-2（R03 §3.2 槽 10）：10 项闭合内建谓词位图（bit 0..9）与是否可求标志 */
  readonly predMask?: number;
  readonly predMaskKnown?: boolean;
  /** S2.6（设计卡 §3.2 B #1、FC-6）：泛型形参运行期 GC 描述符（typeIdx 或内联描述符；0 表示不含 gc） */
  readonly gcDesc?: number | RuntimeGcTypeDesc;
}
export type Value =
  | bigint
  | number
  | boolean
  | null
  | undefined
  | Rec
  | EnumV
  | Box
  | VecV
  | SlotBufV
  | InlineBufV
  | StrV
  | StringBufV
  | View
  | Loc
  | IntV
  | CharV
  | ResV
  | HfnV
  | HandleV
  | GuardV
  | BumpArenaV
  | ArenaPtrV
  | GcRefV
  | GcWeakV
  | GcGuardV
  | TypeDict
  | ((...args: never[]) => unknown);

/** 整数：带位宽；字面量位宽为 null，在类型边界定型（R0 §8；core/01 §1.1） */
export interface IntV {
  readonly k: "int";
  readonly w: IntTy | null;
  readonly v: bigint;
}
export interface CharV {
  readonly k: "char";
  readonly c: string;
}
/** T ! E 的调用结果：错误值是带标签的返回值，不是异常（R0 §7；计划 §2 第 4 条） */
export interface ResV {
  readonly k: "res";
  readonly ok: boolean;
  readonly v: Value;
  /** 台账 D155：载荷已被 own 模式移出（与 EnumV.mv 同口径；Result 只有一个载荷位置 "0"）；宿主析构与再读都认它 */
  mv?: boolean;
}

export type SelfMode = "read" | "mut" | "own";

/** 模式描述（生成器产出；core/02 §4.3、next/00 §5） */
export type Pat =
  | { readonly k: "_" }
  | { readonly k: "bind"; readonly name: string; readonly own: boolean }
  | { readonly k: "lit"; readonly v: Value }
  | { readonly k: "null" }
  | { readonly k: "some"; readonly p: Pat }
  | { readonly k: "ok"; readonly p: Pat }
  | { readonly k: "err"; readonly p: Pat }
  | { readonly k: "variant"; readonly t: string | null; readonly v: string; readonly ps: readonly Pat[]; readonly idx: readonly number[] }
  | { readonly k: "tuple"; readonly ps: readonly Pat[] }
  | { readonly k: "record"; readonly t: string; readonly fields: readonly { readonly name: string; readonly p: Pat }[] };

function combine(parts: readonly ("trivial" | "shared" | "unique")[]): "trivial" | "shared" | "unique" {
  if (parts.includes("unique")) return "unique";
  if (parts.includes("shared")) return "shared";
  return "trivial";
}

/** R8：impl 目标模式的运行期序列化（生成器经 patOfType 产出；jrt 仅消费） */
export type RPat =
  | { readonly k: "v"; readonly n: string }
  | { readonly k: "h"; readonly n: string; readonly a: readonly RPat[] }
  | { readonly k: "c"; readonly v: bigint | null; readonly bind: string | null }
  | { readonly k: "arr"; readonly len: bigint | null; readonly lenBind: string | null; readonly e: RPat }
  | { readonly k: "s"; readonly m?: true; readonly e: RPat }
  | { readonly k: "tup"; readonly a: readonly RPat[] }
  | { readonly k: "nul"; readonly e: RPat }
  | { readonly k: "ref"; readonly c: string; readonly e: RPat }
  | { readonly k: "fn"; readonly h?: string; readonly p: readonly RPat[]; readonly r: RPat | null }
  | { readonly k: "dyn"; readonly h: string; readonly a: readonly RPat[] }
  | { readonly k: "res"; readonly h: string; readonly o: RPat }
  | { readonly k: "never" };

/** 设计卡 FC-R3-4：运行期方法/算符分派提示（由检查器写入 e.inst.call / e.inst.opCall，jrt 严格按已解析 impl 派发） */
export interface DispatchHint {
  readonly modKey?: string;
  readonly traitKey?: string | null;
}

/** R8：方法/算符分派的 impl 元数据（emitMethodAndOp 按 impl 实体下发） */
export interface ImplMeta {
  /** impl 层形参名（__td 序）——匹配环境按此序取 impl 层字典 */
  readonly tps?: readonly string[];
  /** impl 目标模式——接收者值字典树按此选出唯一 impl */
  readonly pat?: RPat | null;
  /** 每个 __td 槽对应的顶层目标实参位——匹配环境未覆盖该形参名时按位取数 */
  readonly tpPos?: readonly (number | null)[];
  /** impl 层类型集形参候选表（与 tps 对齐；无类型集位为 null） */
  readonly implTsCands?: readonly (readonly string[] | null)[];
  /** 结构性 impl 标识（callStatic 的静态直选） */
  readonly id?: string;
  /** P-24 §10.8：trait 默认织入的提供者——固有/写明候选先行匹配 */
  readonly viaDefault?: boolean;
  /** 设计卡 FC-R3-4：impl 声明所在规范模块键（Q3=A 同包/跨包分派隔离） */
  readonly modKey?: string;
  /** 设计卡 FC-R3-4：null 表示固有 impl，非空字符串表示 trait 规范声明键 */
  readonly traitKey?: string | null;
  /** 设计卡 FC-R3-4：方法可见性（pub / pkg / null） */
  readonly vis?: "pub" | "pkg" | null;
  /** 设计卡 FC-R3-3（IT-4(e)）：空块 trait impl 编译期确认被合法固有方法覆盖时的桥接目标 */
  readonly coverInh?: { readonly modKey: string; readonly implId: string };
}

export interface AssocDef {
  readonly traitKey: string | null;
  readonly fn: (...implDicts: Value[]) => TypeDict;
  readonly impl?: ImplMeta;
}

export interface MethodDef {
  readonly self: SelfMode | null;
  readonly fn: (...args: Value[]) => Value;
  /** R7-B2：impl 层形参个数——接收者值 dicts 的前插元数（非泛型 impl 为 0） */
  readonly implArity?: number;
  /** R7-B2：方法声明层形参个数——调用点注解字典的消耗元数（非泛型方法为 0） */
  readonly dictArity?: number;
  /** R7-B2：方法层类型集约束形参的候选表（与 dictArgs 对齐；无类型集位为 null）——
      dyn/bound 分派时按注解字典名折算 __ts 序号 */
  readonly tsCands?: readonly (readonly string[] | null)[];
  readonly impl?: ImplMeta;
}

export interface OperatorDef {
  readonly op: string;
  readonly arity: 1 | 2 | 3;
  readonly self: SelfMode;
  readonly argModes: readonly ("read" | "mut" | "own")[];
  readonly fn: (...args: Value[]) => Value;
  readonly dictArity?: number;
  readonly tsCands?: readonly (readonly string[] | null)[];
  readonly impl?: ImplMeta;
}

export interface DropEvent {
  readonly what: string;
  readonly type: string;
  readonly site: string;
}

export interface TypeLayoutMeta {
  /** 枚举的用户 drop 钩子（台账 D121 ①；结构体的钩子在 `TypeDesc.hook`） */
  readonly hook?: ((self: Value) => void) | null;
  readonly size?: bigint;
  readonly align?: bigint;
  readonly id?: bigint;
  readonly variants?: readonly string[];
  /** S2.6：记录载荷枚举变体名 → 声明字段顺序（用于解析 GcTypeDesc enum record 字段名到 EnumV.p 位置下标） */
  readonly recordFields?: Readonly<Record<string, readonly string[]>>;
  /** P-06 v2.2 §3.3.3：pub/私有枚举判定与声明短名（非 pub 枚举隐藏载荷为 E.V(..)） */
  readonly isPub?: boolean;
  readonly shortName?: string;
  /** P-06 v2.2 §3.3.3：枚举变体载荷 Debug 类型描述符 */
  readonly variantDebugDescs?: Readonly<Record<string, readonly (FmtDebugDesc | null)[]>>;
}

/** 结构体字段声明族规格：具体标签串（标量/可空/元组）或泛型形参下标（含可空包装） */
export type TypeFieldSpec = string | number | { readonly tp: number; readonly nullable: true };

/** 类型描述：codegen 为每个用户类型登记（字段按声明顺序；hook 为用户 drop 钩子） */
export interface TypeDesc extends TypeLayoutMeta {
  readonly fields: readonly string[];
  readonly hook: ((self: Value) => void) | null;
  readonly fieldTypes?: Readonly<Record<string, TypeFieldSpec>>;
  /** P-06 v2.2 §3.3.3：公开字段名（按声明顺序）与字段 Debug 类型描述符 */
  readonly pubFields?: readonly string[];
  readonly fieldDebugDescs?: Readonly<Record<string, FmtDebugDesc | null>>;
}

/** 错误变体描述：声明文案与记录字段名（合成方法与 parent 链的元数据，core/04 §2.3–2.4） */
export interface ErrorVariantDesc {
  readonly msg: string | null;
  readonly rec: readonly string[] | null;
}
export type ErrorDesc = Readonly<Record<string, ErrorVariantDesc>>;

// ---------------------------------------------------------------------------
// 整数（core/01 §1.3；R0 §8）
// ---------------------------------------------------------------------------

export type IntTy = "i8" | "i16" | "i32" | "i64" | "u8" | "u16" | "u32" | "u64" | "isize" | "usize";

function bitsOf(t: IntTy): { bits: bigint; signed: boolean } {
  switch (t) {
    case "i8":
      return { bits: 8n, signed: true };
    case "i16":
      return { bits: 16n, signed: true };
    case "i32":
      return { bits: 32n, signed: true };
    case "i64":
    case "isize": // R0 G6：固定 64 位
      return { bits: 64n, signed: true };
    case "u8":
      return { bits: 8n, signed: false };
    case "u16":
      return { bits: 16n, signed: false };
    case "u32":
      return { bits: 32n, signed: false };
    case "u64":
    case "usize":
      return { bits: 64n, signed: false };
  }
}

export function intRange(t: IntTy): { min: bigint; max: bigint } {
  const { bits, signed } = bitsOf(t);
  return signed ? { min: -(1n << (bits - 1n)), max: (1n << (bits - 1n)) - 1n } : { min: 0n, max: (1n << bits) - 1n };
}

/** G-37 / D278：内建尺寸类参数单次分配上限（安全阀；参考实现统一以 2^22 计） */
export const BUILTIN_ALLOC_CAP = 1 << 22;

/**
 * G-37 单一入口尺寸校验原语：尺寸类参数（容量、长度、增量）非整数报 `TypeConfusion`，
 * 为负或超过单次分配上限（含 `baseLen + v` 超限）统一报可恢复级故障 `BAD_LENGTH`。
 */
export function checkBuiltinSize(
  v: Value,
  label: string,
  site: string,
  opts: { readonly maxCap: bigint | null; readonly baseLen?: bigint },
): bigint {
  const n = isInt(v) ? v.v : typeof v === "bigint" ? v : null;
  if (n === null) {
    throw new TypeConfusion(`jrt：${label} 期望整数，得到 ${describe(v)} @${site}`);
  }
  if (n < 0n) {
    throw new Fault("BAD_LENGTH", `${label} 收到负值 ${n}`, site);
  }
  if (opts.maxCap !== null) {
    if (n > opts.maxCap || (opts.baseLen !== undefined && opts.baseLen + n > opts.maxCap)) {
      throw new Fault("BAD_LENGTH", `${label} 长度 ${n} 超过单次分配上限 ${opts.maxCap}`, site);
    }
  }
  return n;
}

/**
 * G-37 单一入口下标校验原语：下标类参数非整数报 `TypeConfusion`，
 * 越界（`i < 0` 或 `i >= len` / `i > len`）统一报可恢复级故障 `INDEX_OUT_OF_BOUNDS`。
 */
export function checkBuiltinIndex(
  v: Value,
  len: bigint,
  inclusive: boolean,
  label: string,
  site: string,
  onBoundsCheck?: () => void,
): bigint {
  const i = isInt(v) ? v.v : typeof v === "bigint" ? v : null;
  if (i === null) {
    throw new TypeConfusion(`jrt：${label} 期望整数，得到 ${describe(v)} @${site}`);
  }
  onBoundsCheck?.();
  if (i < 0n || (inclusive ? i > len : i >= len)) {
    throw new Fault("INDEX_OUT_OF_BOUNDS", `${label} 下标 ${i} 不在 [0, ${len}${inclusive ? "]" : ")"}`, site);
  }
  return i;
}

/**
 * D283：按运行期接收者值形态求内建前置条件规范宿主名（取自 `core/builtin_precond_hosts.ts` 单一定义）。
 * 与 `builtin_sync.ts` 查 `NEXT10_HOST_TO_PRECOND_HOST` 共用同一套规范名常量。
 */
export function builtinHostOf(base: Value, scalarHint?: string): BuiltinPrecondHost | null {
  if (typeof base === "number") {
    return scalarHint === "f32" ? BUILTIN_PRECOND_HOST.f32 : BUILTIN_PRECOND_HOST.f64;
  }
  if (isBumpArena(base)) return BUILTIN_PRECOND_HOST.BumpArena;
  if (isArenaPtr(base)) {
    if (base.sub === "slice") return base.mut ? BUILTIN_PRECOND_HOST.ArenaMutSlice : BUILTIN_PRECOND_HOST.ArenaSlice;
    if (base.sub === "str") return BUILTIN_PRECOND_HOST.ArenaStr;
    return base.mut ? BUILTIN_PRECOND_HOST.ArenaMutRef : BUILTIN_PRECOND_HOST.ArenaRef;
  }
  if (base !== null && typeof base === "object" && "k" in base) {
    if (base.k === "vec") return BUILTIN_PRECOND_HOST.Vec;
    if (base.k === "slotbuf") return BUILTIN_PRECOND_HOST.SlotBuf;
    if (base.k === "inlinebuf") return BUILTIN_PRECOND_HOST.InlineBuf;
    if (base.k === "strbuf") return BUILTIN_PRECOND_HOST.StringBuf;
    if (base.k === "view" && base.sb === null) {
      return base.mutable === true ? BUILTIN_PRECOND_HOST.MutSlice : BUILTIN_PRECOND_HOST.Slice;
    }
    if (base.k === "rec" && base.t === "[]") return BUILTIN_PRECOND_HOST.Array;
  }
  if (isStr(base)) return base.sb.res === null ? BUILTIN_PRECOND_HOST.literal : BUILTIN_PRECOND_HOST.String;
  if (isView(base) && base.sb !== null) return BUILTIN_PRECOND_HOST.str;
  if (isChar(base)) return BUILTIN_PRECOND_HOST.char;
  return null;
}

/**
 * G-37 / D278 / D279：内建尺寸 / 下标前置条件单一执行入口。
 * 由 `library/builtin/*.jni` 经 `builtin-sync` 生成的 `BUILTIN_PRECONDITIONS` 驱动；
 * `Runtime.callStatic` 与 `Runtime.builtin`（及直调 `arenaAt` 路径）共用此入口，零 `verify/` 依赖；
 * 故障时按 `.jni` 派生的 `ownArgs` 统一释放本次调用的 `own` 实参，不按方法名特判；
 * 若规则依赖 `self.len()` 而宿主尚未提供对齐的运行期长度（`selfLen === null`，如待 D170 按字节对齐的 `String/str/literal`），
 * 立即抛内部错误失败关闭，不静默按码点或 0 检查（D283）。
 */
export function checkBuiltinPreconditions(
  host: string,
  method: string,
  args: readonly Value[],
  selfLen: bigint | null,
  valOf: (v: Value, site: string) => Value,
  site: string,
  dropOwnArg?: (v: Value, site: string) => void,
  onBoundsCheck?: () => void,
  sliceLenOf?: (v: Value, site: string) => bigint,
  selfCap?: bigint | null,
): void {
  const key = `${host}.${method}`;
  const entry = BUILTIN_PRECONDITIONS[key];
  if (entry === undefined) return;
  const requireSelfLen = (): bigint => {
    if (selfLen === null) {
      throw new Error(
        `jrt 内部错误：内建前置条件 ${key} 需要 self.len()，但宿主 ${host} 尚未提供对齐的运行期长度（例如 String/str/literal 尚待 D170 按 UTF-8 字节对齐）@${site}`,
      );
    }
    return selfLen;
  };
  const requireSelfCap = (): bigint => {
    if (selfCap === null || selfCap === undefined) {
      throw new Error(`jrt 内部错误：内建前置条件 ${key} 需要 self.cap()，但宿主 ${host} 未提供容量 @${site}`);
    }
    return selfCap;
  };
  try {
    for (const r of entry.rules) {
      switch (r.kind) {
        case "size_alloc":
          checkBuiltinSize(valOf(args[r.argIndex], site), `${key}(${r.paramName})`, site, {
            maxCap: BigInt(BUILTIN_ALLOC_CAP),
          });
          break;
        case "size_add_cap":
          checkBuiltinSize(valOf(args[r.argIndex], site), `${key}(${r.paramName})`, site, {
            maxCap: BigInt(BUILTIN_ALLOC_CAP),
            baseLen: requireSelfLen(),
          });
          break;
        case "size_nonneg_unbounded":
          checkBuiltinSize(valOf(args[r.argIndex], site), `${key}(${r.paramName})`, site, {
            maxCap: null,
          });
          break;
        case "index_lt_len":
          checkBuiltinIndex(valOf(args[r.argIndex], site), requireSelfLen(), false, `${key}(${r.paramName})`, site, onBoundsCheck);
          break;
        case "index_le_len":
          checkBuiltinIndex(valOf(args[r.argIndex], site), requireSelfLen(), true, `${key}(${r.paramName})`, site, onBoundsCheck);
          break;
        case "index_lt_cap":
          checkBuiltinIndex(valOf(args[r.argIndex], site), requireSelfCap(), false, `${key}(${r.paramName})`, site, onBoundsCheck);
          break;
        case "slice_start_len": {
          const len = requireSelfLen();
          const n = checkBuiltinSize(valOf(args[r.lenIndex], site), `${key}(${r.lenParam})`, site, {
            maxCap: null,
          });
          const s = checkBuiltinIndex(valOf(args[r.startIndex], site), len, true, `${key}(${r.startParam})`, site, onBoundsCheck);
          if (s + n > len) {
            throw new Fault("INDEX_OUT_OF_BOUNDS", `${key} 区间 [${s}, ${s + n}) 不在 [0, ${len}]`, site);
          }
          break;
        }
        case "float_le": {
          // 设计卡 FC-7：先验 JS number 抛 TypeConfusion（保活 jrt_tests 跨族守卫），再判 !(lo <= hi)（含 NaN）抛 CONTRACT_VIOLATION
          const lv = valOf(args[r.lhsIndex], site);
          const rv = valOf(args[r.rhsIndex], site);
          if (typeof lv !== "number") {
            throw new TypeConfusion(`jrt：浮点方法 ${key} 参数 ${r.lhsParam} 期望浮点，得到 ${describe(lv)} @${site}`);
          }
          if (typeof rv !== "number") {
            throw new TypeConfusion(`jrt：浮点方法 ${key} 参数 ${r.rhsParam} 期望浮点，得到 ${describe(rv)} @${site}`);
          }
          const lo = host === BUILTIN_PRECOND_HOST.f32 ? Math.fround(lv) : lv;
          const hi = host === BUILTIN_PRECOND_HOST.f32 ? Math.fround(rv) : rv;
          if (!(lo <= hi)) {
            throw new Fault("CONTRACT_VIOLATION", `${key} 违反前置条件 ${r.lhsParam} <= ${r.rhsParam}（${lo} vs ${hi}）`, site);
          }
          break;
        }
        case "slice_len_ge_self_utf8": {
          // 设计卡 FC-5：char.encode_utf8(self, mut dst: []u8) 要求 dst.len() >= self.len_utf8()，不足抛 INDEX_OUT_OF_BOUNDS
          const need = requireSelfLen();
          if (onBoundsCheck !== undefined) onBoundsCheck();
          if (sliceLenOf === undefined) {
            throw new Error(`jrt 内部错误：内建前置条件 ${key} 缺少 sliceLenOf 回调 @${site}`);
          }
          const dstLen = sliceLenOf(valOf(args[r.argIndex], site), site);
          if (dstLen < need) {
            throw new Fault("INDEX_OUT_OF_BOUNDS", `${key}(${r.paramName}) 缓冲长度 ${dstLen} 小于编码所需 UTF-8 字节数 ${need}`, site);
          }
          break;
        }
      }
    }
  } catch (e) {
    if (dropOwnArg !== undefined) {
      for (const idx of entry.ownArgs) {
        if (idx < args.length) dropOwnArg(args[idx], site);
      }
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// 运行时
// ---------------------------------------------------------------------------

/** `Runtime` 构造选项：全部只用于测试与 CLI 开关，语料和差分工具不开放 `genCap` / `borrowCap`（J1、J3；Q1 A2/A3） */
export interface RuntimeOptions {
  readonly strict?: boolean;
  readonly genCap?: number;
  readonly borrowCap?: number;
  readonly arenaGenCap?: number;
  readonly arenaBorrowCap?: number;
  readonly arenaAllocCap?: number;
  readonly gcRcMax?: number;
  readonly gcGenMax?: number;
  readonly gcKbReadMax?: number;
  /** S2.7-1：有效 gc_policy 档位（默认 "cyclic"；"rc_only" / "forbid" 运行中途不触发后备收集） */
  readonly gcPolicy?: GcRuntimePolicy;
  /** S2.7-1：后备追踪初始触发阈值（自上次收集以来的分配数，默认 64；测试传 1 配合 growth=1 可每次分配触发） */
  readonly gcCollectThreshold?: number;
  /** S2.7-1：后备追踪阈值增长倍数（默认 2，上限 65536） */
  readonly gcCollectGrowthFactor?: number;
  /** S2.6-3：GC 审计模式，默认 "normal"（支持 "off" | "normal" | "stress"，CLI 可用 --gc-audit 覆盖） */
  readonly gcAuditMode?: GcAuditMode;
  /** S2.6-2b 仅供测试：在每个静止安全点仅跑 FC-17 真值守恒校验，不跑四项比对（不暴露为 CLI 开关） */
  readonly gcTruthCheckOnly?: boolean;
  /** S2.6-2b：黄金事件流 v1 记录开关，默认 false（零常态开销） */
  readonly goldenStream?: boolean;
  /** S2.7-2：--strict-gc-cycles，rc_only Debug 域结束检出残余强环时先清理再判测试失败（next/03 §13.4） */
  readonly strictGcCycles?: boolean;
  /** S2.7-2 仅限测试入口（绝不进 CLI）：模拟 rc_only Release 第 5 步空操作，专用于回放 K7-V16 */
  readonly rcOnlyReleaseSimForTest?: boolean;
  /** JrtProfiler 切片 A1：开启旁路抽象机操作计数（默认 false，零常态开销） */
  readonly profile?: boolean;
}

/** 轻微级事件（next/08 §4 `HANDLE_DESTROY_WITH_LIVE_GUARD` / `GC_CYCLE_LEAK_DETECTED`）：点位用逻辑位置，不用地址（C9 / FC-S272-3） */
export interface MinorEvent {
  readonly kind: "HANDLE_DESTROY_WITH_LIVE_GUARD" | "GC_CYCLE_LEAK_DETECTED";
  readonly idx: number;
  readonly gen: number;
  readonly site: string;
  readonly lockSites: readonly string[];
  readonly objCount?: number;
  readonly cycleSites?: readonly string[];
  readonly cycleTypes?: readonly string[];
}

/** 句柄表项（next/05 §2.1；S2.7-2 扩展三层续点与保留态）：对象单独分配、不移动，表可扩容；guard 解锁时经 `idx` 重新定位 */
interface HandleEntry {
  cell: Cell | null;
  obj: Res | null;
  gen: number;
  typeId: bigint;
  typeName: string;
  /** S2.6：载荷 GC 类型描述符下标（0 表示不含强 gc；第 5 类复合根穿透用，FC-12） */
  gcTypeIdx: number;
  /** 泛型句柄载荷的运行期类型字典（用于 type_param 解析） */
  typeDicts?: readonly Value[];
  /** 0 无借用，> 0 读者数，-1 写者 */
  borrow: number;
  state: "Free" | "Live" | "Deferred" | "DestroyingItem" | "Retained" | "Retired";
  lockSites: string[];
  /** S2.7-2（K7-D1）：第 2.1 步逐字段展开续点（复用 buildValueTeardownSteps） */
  destroySteps: readonly (() => void)[] | null;
  destroyFieldCursor: number;
  /** S2.7-2：累计代际递增次数与析构提交次数（供 K7 向量断言，零平行状态表） */
  genBumps: number;
  destroys: number;
}
interface HandleTable {
  readonly entries: HandleEntry[];
  /** 空闲表项序号，升序复用（确定性，§3.2） */
  readonly free: number[];
  /**
   * 表状态（next/05 §2.2.1；next/03 §12 第 2.1 / 7 步）：
   * `Open` → `Destroying`（域销毁中，工作集推进）→ `Drained`（工作集清空，表头保留至第 7 步）
   * → `MetadataReleased`（无保留表项，第 7 步释放表头）| `MetadataRetained`（有防御保留项，第 7 步保留表头）。
   */
  state: "Open" | "Destroying" | "Drained" | "MetadataReleased" | "MetadataRetained";
  /** 销毁期的工作集：尚未处理的表项序号（进入 `Destroying` 时所有 `Live` 与 `Deferred` 表项）；处理一项就移出，工作集只减不增 */
  readonly pending: Set<number>;
}

/** S2.7-2 协议/测试级 @tls static 槽（常规 .jn 程序为空，供 K7 16 向量与第 2.3 步回放使用；M6 语言级 @tls 归 v0.4） */
export interface TlsSlotForTest {
  readonly id: number;
  state: "Live" | "Sealed" | "Destroyed";
  destroys: number;
  cell: Cell | null;
  compRoot: JnGcCompositeRoot | null;
  readonly hook?: () => void;
}

export class Runtime {
  private nextId = 1;
  /** P-38 Q16：独占借用标签树实例级状态（零模块级状态，E37 洁净） */
  private nextExclTagId = 1;
  private readonly activeExclTags = new Set<ExclTagNode>();
  private internalReadDepth = 0;
  private exclTeardownDepth = 0;
  /** D394（设计卡 FC-12）：出口契约纯只读逻辑观察深度计数器（独立于 internalReadDepth，绝不跳过失效标签与写拦截） */
  private contractReadDepth = 0;
  private readonly res: Res[] = [];
  private readonly scopes: {
    cells: Cell[];
    tmp0: number;
    fence?: FenceToken;
    shadowFrame?: JnGcShadowFrame;
    stackMark?: number;
    retCompRoot?: JnGcCompositeRoot | null;
  }[] = [];
  /** 语句级临时（core/03 §3.4 Temp_stmt）：拥有的单元，在语句出口或作用域出口逆序析构 */
  private readonly temps: Cell[] = [];
  private readonly types = new Map<string, TypeDesc>();
  private readonly typeMeta = new Map<string, { size: bigint; align: bigint; id: bigint }>();
  private readonly enumVariants = new Map<string, readonly string[]>([
    ["Ordering", ["Less", "Equal", "Greater"]],
    ["FaultCode", FAULT_CODE_VARIANTS],
    ["SlotPut", ["Placed", "Full"]],
  ]);
  private readonly operators = new Map<string, Map<string, OperatorDef[]>>();
  readonly events: DropEvent[] = [];
  private steps = 0;
  private readonly budget: number;
  private dynamicLiteralPool = false;

  /** R9-B2：类型查询器（装载器注入）；未注入时（jrt 单测直接构造）沿用按名的旧口径 */
  private typeQuery: RtTypeQuery | null = null;
  private readonly tmplCache = new Map<string, unknown>();
  private readonly tyMetaCache = new Map<string, { layout: { size: bigint; align: bigint } | null; id: bigint; predMask: number | null }>();

  setTypeQuery(q: RtTypeQuery): void {
    this.typeQuery = q;
  }

  /** 严格模式（J1）：轻微级事件按可恢复级处置（抛 Fault）；默认关 */
  private readonly strict: boolean;
  /** 代际号上限：到上限的表项退役、永不复用（next/05 §2.2；J3，只给 jrt 单元测试调小） */
  private readonly genCap: number;
  /** 读者数上限（next/05 §3.1 第 1 条；J3，只给 jrt 单元测试调小） */
  private readonly borrowCap: number;
  /** 句柄表（next/05 §2.2.1；Q1 选 A 每域独立实例，初始空表零成本） */
  private htab: HandleTable = { entries: [], free: [], state: "Open", pending: new Set() };
  /** S2.7-2 协议/测试级 @tls 槽（每域独立，常规 .jn 程序为空） */
  private readonly tlsSlots: TlsSlotForTest[] = [];
  /** S2.7-2：最近一次 K7 ProbeHandleOp 结果（非探针步重置为 "NONE"） */
  private lastHandleOpResult: "NONE" | "OK" | "Invalid" = "NONE";
  /** S2.7-2：--strict-gc-cycles 开关（仅 rc_only Debug 域结束生效） */
  readonly strictGcCycles: boolean;
  /** 全局分段 ArenaTable（单线程单例，初始空表零成本；设计卡 §2.3） */
  readonly atab: GlobalArenaTable;
  /** `ARENA_STALE_ACCESS` 诊断事件记录（带逻辑点位、`(idx, gen)` 与 `@safe` 位置/理由） */
  readonly arenaFaultEvents: ArenaStaleEvent[] = [];
  /** FC-8 零钩子解耦断言计数器 */
  private dropValueCallsCount = 0;
  private userDropHookCallsCount = 0;
  private readonly arenaHost: ArenaHost;
  /** 托管堆域（next/03 §2.4，每 test 独立实例 W2-1；核心状态机在 gc_rt.ts，jrt.ts 仅薄胶水） */
  private readonly gcOpts: GcDomainOptions;
  private nextGcDomainId = 1;
  gcDomain: JnGcHeapDomain;
  private readonly gcHost: GcHost;
  /** S2.6：模块级（每 Runtime 实例）GC 类型描述符表，跨 beginGcDomain 持久化 */
  private readonly gcTypeTable: RuntimeGcTypeDesc[] = [{ kind: "none" }];
  /** S2.6（JRT-INV-1 登记处 ⑤）：jrt 唯一在途持有登记栈 */
  private readonly inFlightOwners: InFlightOwner[] = [];
  /** S2.6（§4.6）：黄金事件流 v1 记录器（默认关闭，零常态开销） */
  private readonly goldenRecorder: GoldenStreamRecorder;
  /** JrtProfiler 切片 A1：纯旁路抽象机计数分析器（默认 null，零语义入侵） */
  private readonly prof: JrtProfiler | null;
  /** S2.6：记录载荷枚举变体字段顺序映射 */
  private readonly enumRecordFields = new Map<string, Readonly<Record<string, readonly string[]>>>();
  /** S2.6：暴露给 gc_audit.ts 的只读快照视图（护栏 G1） */
  private readonly htabAuditView: HandleTableAuditView;
  private readonly auditView: RuntimeAuditView;
  /** 轻微级诊断事件（core/04 §7.2：记录、继续执行）；不改变驱动结果的 pass 判定（J2） */
  readonly minorEvents: MinorEvent[] = [];

  constructor(budget = 1_000_000, opts: RuntimeOptions = {}) {
    this.budget = budget;
    this.strict = opts.strict ?? false;
    this.strictGcCycles = opts.strictGcCycles ?? false;
    this.genCap = opts.genCap ?? 0xffff_ffff;
    this.borrowCap = opts.borrowCap ?? 0xffff_fffe;
    this.atab = new GlobalArenaTable(opts);
    this.goldenRecorder = new GoldenStreamRecorder(opts.goldenStream ?? false);
    this.prof = opts.profile === true ? new JrtProfiler() : null;
    const truthCheckOnly = opts.gcTruthCheckOnly ?? (typeof process !== "undefined" && process.env?.JENNY_JRT_TRUTH_CHECK_ONLY === "1");
    this.gcOpts = {
      ...(opts.gcRcMax !== undefined ? { gcRcMax: opts.gcRcMax } : {}),
      ...(opts.gcGenMax !== undefined ? { gcGenMax: opts.gcGenMax } : {}),
      ...(opts.gcKbReadMax !== undefined ? { gcKbReadMax: opts.gcKbReadMax } : {}),
      ...(opts.gcPolicy !== undefined ? { gcPolicy: opts.gcPolicy } : {}),
      ...(opts.gcCollectThreshold !== undefined ? { gcCollectThreshold: opts.gcCollectThreshold } : {}),
      ...(opts.gcCollectGrowthFactor !== undefined ? { gcCollectGrowthFactor: opts.gcCollectGrowthFactor } : {}),
      ...(opts.gcAuditMode !== undefined ? { gcAuditMode: opts.gcAuditMode } : {}),
      ...(truthCheckOnly ? { gcTruthCheckOnly: true } : {}),
      ...(opts.strictGcCycles === true ? { strictGcCycles: true } : {}),
      ...(opts.rcOnlyReleaseSimForTest === true ? { rcOnlyReleaseSimForTest: true } : {}),
    };
    this.gcDomain = createGcDomain(this.nextGcDomainId++, this.gcOpts);
    const self = this;
    this.htabAuditView = {
      get entries(): readonly HandleEntryAuditView[] {
        return self.htab.entries.map((e, idx) => ({
          idx,
          state: e.state,
          cell: e.cell,
          gcTypeIdx: e.gcTypeIdx,
          typeName: e.typeName,
          ...(e.typeDicts !== undefined ? { typeDicts: e.typeDicts } : {}),
        }));
      },
    };
    this.auditView = {
      get scopes() {
        return self.scopes;
      },
      get temps() {
        return self.temps;
      },
      htab: this.htabAuditView,
      get inFlightOwners() {
        return self.inFlightOwners;
      },
      get domain() {
        return self.gcDomain;
      },
      resolveCellCurrentGcObj: (c) => self.resolveCellCurrentGcObj(c),
    };
    this.gcHost = {
      nextCellId: () => self.nextId++,
      dropValue: (v, site) => self.dropValue(v, site),
      coerceSlot: (v, ty, site) => self.coerce(v, ty, site),
      coerceCellWrite: (c, v, site) => self.coerceCellWrite(c, v, site),
      recordDropEvent: (typeName, site) => {
        self.events.push({ what: "gc", type: typeName, site });
        self.goldenRecorder.record({ kind: "drop_event", what: "gc", type: typeName, site });
      },
      assertion: (msg) => self.assertion(msg),
      resolveEnumRecordFieldIndex: (enumType, variantName, fieldName) => {
        const rec = self.enumRecordFields.get(enumType)?.[variantName];
        if (rec === undefined) return null;
        const idx = rec.indexOf(fieldName);
        return idx >= 0 ? idx : null;
      },
      recordGoldenEvent: (payload) => {
        self.goldenRecorder.record(payload);
      },
      buildTeardownSteps: (v, site) => self.buildValueTeardownSteps(v, site),
      withInFlightValue: (v, tag, site, fn) => self.withInFlightValue(v, tag, site, fn),
      isFatalFaultCode: (faultCode) => JN_GC_FATAL_FAULT_CODES.has(faultCode),
      emitTeardownDiag: (code, s) => self.emitTeardownDiag(code, s),
      ...(this.prof !== null
        ? {
            onProfGcAlloc: (obj, val) => self.prof!.onGcAlloc(obj, obj.id, self.splitValueBytes(val)),
            onProfGcFree: (objId) => self.prof!.onGcFree(objId),
            onProfGcGuard: (hasKa, hasKb) => self.prof!.onGcGuardEnter(hasKa, hasKb),
            onProfGcKbCheck: () => self.prof!.onGcKbCheck(),
          }
        : {}),
    };
    // 注册第 5 类域级句柄表复合根（next/03 §3.2 #5、FC-12）
    gcCompLink(this.gcDomain, this.htabAuditView, -1, "handle_table", "<handle_table>", "<init_domain>", this.gcHost);
    this.arenaHost = {
      atab: this.atab,
      arenaFaultEvents: this.arenaFaultEvents,
      get dropValueCalls() { return self.dropValueCallsCount; },
      get userDropHookCalls() { return self.userDropHookCallsCount; },
      nextCellId: () => self.nextId++,
      newRes: (kind, type, site) => self.newRes(kind, type, site),
      release: (r, what, site) => self.release(r, what, site),
      assertion: (msg) => self.assertion(msg),
      val: (v, site) => self.val(v, site),
      deref: (v, site) => self.deref(v, site),
      copy: (v) => self.copy(v),
      ok: (v) => self.ok(v),
      err: (v) => self.err(v),
      enumv: (t, v, p) => self.enumv(t, v, p),
      int: (v, w) => self.int(v, w),
      text: (v, site) => self.text(v, site),
      field: (v, name, site) => self.field(v, name, site),
      lwrite: (l, v, site) => self.lwrite(l, v, site),
      lread: (l, site) => self.lread(l, site),
      binop: (op, a, b, site) => self.binop(op, a, b, site),
      viewCellsOf: (v, site) => {
        const d = self.deref(self.val(v, site), site);
        if (isView(d)) return self.viewCells(d, site);
        if (d !== null && typeof d === "object" && "k" in d && d.k === "vec") return self.asSlice(d, site).cells;
        throw new TypeConfusion(`jrt：alloc_slice 期望切片视图 []T，得到 ${describe(d)} @${site}`);
      },
      checkStrBoundary: (bytes, lo, hi, site) => self.checkUtf8SliceBoundary(bytes, lo, hi, site),
      utf8Encode: (txt) => utf8Encode(txt),
      coerceSlot: (v, ty, site) => self.coerce(v, ty, site),
      coerceCellWrite: (c, v, site) => self.coerceCellWrite(c, v, site),
      coerceFieldWrite: (r, key, v, site) => self.coerceFieldWrite(r, key, v, site),
      recOfVal: (v, site) => self.recOf(v, site),
      attachArenaMutViewTag: (view, site) => {
        // 仅用于 get_mut() 产出的 mut []T 视图间重借/split/降级；ArenaChunk 宿主侧仍完全由 active_slice_muts 裁定
        const carrier: ExclCarrier = { kind: "buf", roots: [] };
        view.exclTag = self.pushExclTag(carrier, null, "mut", view.lo, view.hi, false, site);
      },
      ...(this.prof !== null
        ? {
            onProfArenaNew: (firstChunk) => self.prof!.onArenaNew(firstChunk, firstChunk.res.id),
            onProfArenaBumpSlot: (chunk, slot, val) => self.prof!.onArenaBumpSlot(chunk, slot, self.splitValueBytes(val)),
            onProfArenaBumpStr: (chunk, text) => self.prof!.onArenaBumpStr(chunk, text),
            onProfArenaCheck: () => self.prof!.onArenaRtCheck(),
            onProfArenaAccess: (chunk, slot) => self.prof!.onArenaSlotAccess(chunk, slot),
            onProfBoundsCheck: () => self.prof!.onBoundsCheck(),
          }
        : {}),
    };
    this.errors.set("HandleError", {
      Invalid: { msg: "句柄为空、已失效或类型不符", rec: null },
      Borrowed: { msg: "借用冲突：读借用遇写者，或写借用遇任何非零计数", rec: null },
    });
    // 从单一真值源 BUILTIN_ERRORS_ALL 派生登记 ArenaError（不手写变体名数组）
    const aeMeta = BUILTIN_ERRORS_ALL.find((e) => e.name === "ArenaError");
    if (aeMeta !== undefined) {
      const aeMap: Record<string, { msg: string; rec: readonly string[] | null }> = {};
      for (const v of aeMeta.variants) {
        aeMap[v] = {
          msg: v === "Invalid" ? "Arena 指针为空、归属域不匹配或所属域已销毁" : "Arena 借用冲突：目标对象或切片正处于冲突的活跃读/写借用中",
          rec: null,
        };
      }
      this.errors.set(aeMeta.name, aeMap);
      this.errorCodeNames.set(aeMeta.name, aeMeta.typeKey);
    }
    this.types.set("Range", { fields: ["start", "end"], hook: null });
    this.types.set("RangeInclusive", { fields: ["start", "end"], hook: null });
    this.errors.set("BoundsError", { OutOfBounds: { msg: "索引或切片区间越界", rec: null } });
    this.errors.set("CastError", { OutOfRange: { msg: "数值或动态类型转换超出目标范围", rec: null } });
    // 设计卡 FC-6（P-37 附录 C.2 #2）：从单一真值源 BUILTIN_ERRORS_ALL 派生登记 StrError，严禁手写旧变体表
    const seMeta = BUILTIN_ERRORS_ALL.find((e) => e.name === "StrError");
    if (seMeta !== undefined) {
      const seMsgs: Readonly<Record<string, string>> = {
        InvalidUtf8: "byte sequence is not valid UTF-8",
        InvalidUtf8Boundary: "byte range does not land on UTF-8 char boundary",
        OutOfBounds: "byte slice range out of bounds",
        DynamicLiteralPoolDisabled: "dynamic literal pool is not enabled",
      };
      const seMap: Record<string, { msg: string; rec: readonly string[] | null }> = {};
      for (const v of seMeta.variants) {
        seMap[v] = { msg: seMsgs[v] ?? v, rec: null };
      }
      this.errors.set(seMeta.name, seMap);
      this.errorCodeNames.set(seMeta.name, seMeta.typeKey);
    }
    // P-06 v2.2 §3.3.1：从单一真值源 BUILTIN_ERRORS_ALL 派生登记 FmtError
    const feMeta = BUILTIN_ERRORS_ALL.find((e) => e.name === "FmtError");
    if (feMeta !== undefined) {
      const feMsgs: Readonly<Record<string, string>> = {
        CapacityExceeded: "format buffer capacity exceeded",
        SinkFailed: "format output sink failed",
      };
      const feMap: Record<string, { msg: string; rec: readonly string[] | null }> = {};
      for (const v of feMeta.variants) {
        feMap[v] = { msg: feMsgs[v] ?? v, rec: null };
      }
      this.errors.set(feMeta.name, feMap);
      this.errorCodeNames.set(feMeta.name, feMeta.typeKey);
    }
  }

  // ---- 类型登记与计步 ---------------------------------------------------------

  defineType(name: string, desc: TypeDesc): void {
    this.types.set(name, desc);
    if (desc.size !== undefined && desc.align !== undefined && desc.id !== undefined) {
      this.typeMeta.set(name, { size: desc.size, align: desc.align, id: desc.id });
    }
  }

  defineEnum(name: string, meta?: TypeLayoutMeta): void {
    if (meta?.size !== undefined && meta.align !== undefined && meta.id !== undefined) {
      this.typeMeta.set(name, { size: meta.size, align: meta.align, id: meta.id });
    }
    if (meta?.variants !== undefined) {
      this.enumVariants.set(name, meta.variants);
    }
    if (meta?.recordFields !== undefined) {
      this.enumRecordFields.set(name, meta.recordFields);
    }
    if (meta?.isPub !== undefined) {
      this.enumIsPub.set(name, meta.isPub);
    }
    if (meta?.shortName !== undefined) {
      this.enumShortNames.set(name, meta.shortName);
    }
    if (meta?.variantDebugDescs !== undefined) {
      this.enumVariantDebugDescs.set(name, meta.variantDebugDescs);
    }
    if (meta?.hook != null) this.enumHooks.set(name, meta.hook);
  }

  /** P-06 v2.2 §3.3.3：枚举可见性与声明短名元数据 */
  private readonly enumIsPub = new Map<string, boolean>();
  private readonly enumShortNames = new Map<string, string>();
  private readonly enumVariantDebugDescs = new Map<string, Readonly<Record<string, readonly (FmtDebugDesc | null)[]>>>();
  private readonly errorShortNames = new Map<string, string>();

  /** 枚举类型的用户 drop 钩子（`defineEnum` 登记，台账 D121 ①） */
  private readonly enumHooks = new Map<string, (self: Value) => void>();

  private readonly errors = new Map<string, ErrorDesc>();

  /** `codeName`：同名异源的错误类型在错误码散列里用的限定名（包身份已归一成相对入口包根的形式，不含本机路径）；省略时散列登记名 */
  private readonly errorCodeNames = new Map<string, string>();

  defineError(name: string, desc: ErrorDesc, meta?: TypeLayoutMeta, codeName?: string): void {
    this.errors.set(name, desc);
    if (codeName !== undefined) this.errorCodeNames.set(name, codeName);
    if (meta?.shortName !== undefined) this.errorShortNames.set(name, meta.shortName);
    if (meta?.size !== undefined && meta.align !== undefined && meta.id !== undefined) {
      this.typeMeta.set(name, { size: meta.size, align: meta.align, id: meta.id });
    }
  }

  defineOperator(
    t: string,
    op: string,
    arity: 1 | 2 | 3,
    self: SelfMode,
    argModes: readonly ("read" | "mut" | "own")[],
    fn: (...args: Value[]) => Value,
    dictArity = 0,
    tsCands: readonly (readonly string[] | null)[] = [],
    impl?: ImplMeta,
  ): void {
    const hostKey = t === "*" ? "*" : this.normHead(t);
    let m = this.operators.get(hostKey);
    if (m === undefined) {
      m = new Map();
      this.operators.set(hostKey, m);
    }
    const key = `${op}#${arity}`;
    const def: OperatorDef = { op, arity, self, argModes, fn, dictArity, tsCands, impl };
    const list = m.get(key);
    if (list === undefined) m.set(key, [def]);
    else list.push(def);
  }

  /** 唯一安全预算推进入口：仅 Vec 最坏情况重分配惩罚直调本方法，不污染 T2.abstractSteps（FC-PROF-1 / FC-PROF-4） */
  private tickBudgetOnly(cost: number): void {
    this.steps += cost;
    if (this.prof !== null) this.prof.onBudgetStepOnly(cost);
    if (this.steps > this.budget) throw new StepLimit(`超出计步预算 ${this.budget}`);
  }

  tick(cost = 1): void {
    if (this.prof !== null) this.prof.onAbstractStepOnly(cost);
    this.tickBudgetOnly(cost);
  }

  get stepCount(): number {
    return this.steps;
  }

  /** JrtProfiler 单测级显式开始入口（由 run.ts runOneInner 调用） */
  profBeginTest(name: string, tempMark0 = this.temps.length, targetModKeys?: readonly string[]): void {
    if (this.prof !== null) this.prof.beginTest(name, tempMark0, targetModKeys);
  }

  /** JrtProfiler 单测级显式结算与清栈入口（单次测试最多结算一次） */
  profEndTest(outcomeKind: ProfileOutcomeKind, externCalls: number): TestProfileReport | null {
    return this.prof !== null ? this.prof.endTest(outcomeKind, externCalls) : null;
  }

  /** JrtProfiler 切片 A2：函数/方法/算符/闭包帧进入钩子（零安全状态扰动） */
  profEnter(fnKey: string, modKey: string, site: string, isClosure = false): number {
    if (this.prof === null) return 0;
    return this.prof.onFnEnter(fnKey, modKey, site, isClosure, this.scopes.length, this.temps.length);
  }

  /** JrtProfiler 切片 A2：函数/闭包正常尾退出钩子（幂等） */
  profExit(frameId: number): void {
    if (this.prof !== null) this.prof.onFnExit(frameId);
  }

  /** JrtProfiler 切片 A2：循环帧进入钩子（记录进入时刻作用域深度） */
  profLoopEnter(site: string): number {
    if (this.prof === null) return 0;
    return this.prof.onLoopEnter(site, this.scopes.length);
  }

  /** JrtProfiler 切片 A2：循环单轮迭代钩子 */
  profLoopIter(loopId: number): void {
    if (this.prof !== null) this.prof.onLoopIter(loopId);
  }

  /** JrtProfiler 切片 A2：循环标签块紧后方显式退栈钩子（幂等，连带弹出内层循环） */
  profLoopExit(loopId: number): void {
    if (this.prof !== null) this.prof.onLoopExit(loopId);
  }

  /** JrtProfiler 切片 A2：被消除 Arena 检查点动态命中钩子（唯一记账点由 arena_emit.ts 发射） */
  profArenaElided(): void {
    if (this.prof !== null) this.prof.onArenaElidedHit();
  }

  /** 显式 .clone() 唯一计数汇入入口（绝不与隐式 copy() 共用） */
  private noteExplicitClone(): void {
    if (this.prof !== null) this.prof.onExplicitClone();
  }

  private elemSizeFromDicts(dicts?: readonly Value[]): number {
    const d0 = dicts?.[0];
    if (d0 !== null && d0 !== undefined && typeof d0 === "object" && "k" in d0 && d0.k === "tdict") {
      const sz = Number(d0.size);
      if (Number.isFinite(sz) && sz > 0) return sz;
    }
    return 0;
  }

  private scalarSizeOfTag(tag: string): number {
    switch (tag) {
      case "bool":
      case "i8":
      case "u8":
        return 1;
      case "i16":
      case "u16":
        return 2;
      case "i32":
      case "u32":
      case "f32":
      case "char":
        return 4;
      case "i64":
      case "u64":
      case "isize":
      case "usize":
      case "f64":
        return 8;
      default:
        return 0;
    }
  }

  /** 64 位参考 ABI 值字节分解（纯只读旁路：不修改任何运行时状态，不递归穿透间接指针/容器堆载荷） */
  private splitValueBytes(v: Value, declaredTy?: string | null): ValueByteSplit {
    if (v === undefined) return { payload: 0, links: 0, padding: 0, slotStride: 0 };
    if (v === null) {
      if (declaredTy !== null && declaredTy !== undefined) {
        const base = declaredTy.endsWith("?") ? declaredTy.slice(0, -1) : declaredTy;
        const ssz = this.scalarSizeOfTag(base);
        if (ssz > 0) {
          const pad = ssz >= 8 ? 8 : ssz;
          return { payload: ssz, links: 0, padding: pad, slotStride: ssz + pad };
        }
      }
      // 非标量可空（heap? T / handle T / handle(own)? T / gc? T / gc(weak) T / arena? T）：8B 链接槽
      return { payload: 0, links: 8, padding: 0, slotStride: 8 };
    }
    if (typeof v === "boolean") return { payload: 1, links: 0, padding: 0, slotStride: 1 };
    if (typeof v === "number") {
      const sz = declaredTy === "f32" ? 4 : 8;
      return { payload: sz, links: 0, padding: 0, slotStride: sz };
    }
    if (typeof v === "bigint") return { payload: 8, links: 0, padding: 0, slotStride: 8 };
    if (typeof v === "function") return { payload: 0, links: 8, padding: 0, slotStride: 8 };
    if (typeof v !== "object" || !("k" in v)) return { payload: 8, links: 0, padding: 0, slotStride: 8 };
    switch (v.k) {
      case "int": {
        const sz = v.w !== null ? this.scalarSizeOfTag(v.w) || 8 : 8;
        return { payload: sz, links: 0, padding: 0, slotStride: sz };
      }
      case "char":
        return { payload: 4, links: 0, padding: 0, slotStride: 4 };
      case "view":
        return { payload: 16, links: 0, padding: 0, slotStride: 16 };
      case "str":
        // 静态字面量视为 16B 视图载荷；动态 String 已在 onStringAlloc 独立记账，仅占位 24B 防外层误算 padding
        return v.sb.res === null
          ? { payload: 16, links: 0, padding: 0, slotStride: 16 }
          : { payload: 0, links: 0, padding: 0, slotStride: 24 };
      case "box":
      case "handle":
      case "gc":
      case "gc_weak":
        return { payload: 0, links: 8, padding: 0, slotStride: 8 };
      case "arena_ptr": {
        const sz = v.sub === "obj" ? 16 : 24;
        return { payload: 0, links: sz, padding: 0, slotStride: sz };
      }
      case "vec":
      case "slotbuf":
      case "strbuf":
      case "arena":
        // 自身头与缓冲已在各自独立资源条目记账，此处仅报槽宽防外层 Rec 误计对齐空洞
        return { payload: 0, links: 0, padding: 0, slotStride: 24 };
      case "inlinebuf": {
        const elemStride = this.elemSizeFromDicts(v.dicts) || 8;
        const total = 8 + v.cap * elemStride;
        return { payload: total, links: 0, padding: 0, slotStride: total };
      }
      case "hfn": {
        let payload = 0;
        let links = 8;
        let padding = 0;
        let stride = 8;
        for (const c of v.env) {
          if (c.owned && c.state === "alive") {
            const s = this.splitValueBytes(c.value, c.ty);
            payload += s.payload;
            links += s.links;
            padding += s.padding;
            stride += s.slotStride;
          }
        }
        return { payload, links, padding, slotStride: stride };
      }
      case "res": {
        const inner = this.splitValueBytes(v.v);
        return {
          payload: inner.payload,
          links: inner.links,
          padding: inner.padding + 8,
          slotStride: Math.max(16, inner.slotStride + 8),
        };
      }
      case "rec": {
        if (v.t === "[]") {
          let payload = 0;
          let links = 0;
          let padding = 0;
          let stride = 0;
          const keys = Object.keys(v.f);
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i]!;
            const fTy = v.fieldTys?.[Number(k)] ?? v.elemTy ?? null;
            const fs = this.splitValueBytes(v.f[k], fTy);
            payload += fs.payload;
            links += fs.links;
            padding += fs.padding;
            stride += fs.slotStride;
          }
          return { payload, links, padding, slotStride: stride };
        }
        const desc = this.types.get(v.t);
        const meta = this.typeMeta.get(v.t);
        const fields = desc?.fields ?? Object.keys(v.f);
        let payload = 0;
        let links = 0;
        let padding = 0;
        let rawSum = 0;
        for (const fk of fields) {
          const spec = desc?.fieldTypes?.[fk];
          const fTy = typeof spec === "string" ? spec : null;
          const fs = this.splitValueBytes(v.f[fk], fTy);
          payload += fs.payload;
          links += fs.links;
          padding += fs.padding;
          rawSum += fs.slotStride;
        }
        const metaSize = meta !== undefined ? Number(meta.size) : 0;
        if (metaSize > rawSum) padding += metaSize - rawSum;
        return { payload, links, padding, slotStride: Math.max(metaSize, rawSum) };
      }
      case "enum": {
        const meta = this.typeMeta.get(v.t);
        let payload = 0;
        let links = 0;
        let padding = 0;
        let rawSum = 0;
        for (const pv of v.p) {
          const ps = this.splitValueBytes(pv);
          payload += ps.payload;
          links += ps.links;
          padding += ps.padding;
          rawSum += ps.slotStride;
        }
        const metaSize = meta !== undefined ? Number(meta.size) : rawSum + 1;
        const extraPad = Math.max(1, metaSize - rawSum);
        return {
          payload,
          links,
          padding: padding + extraPad,
          slotStride: Math.max(metaSize, rawSum + 1),
        };
      }
      default:
        return { payload: 0, links: 8, padding: 0, slotStride: 8 };
    }
  }

  // ---- 句柄表与 guard（next/05 §1.2、§2；设计卡 S2.2-3 §2.3～§2.6） ---------------------

  /** 内部断言：运行期自身的不变量被破坏（FC-1、FC-7、FC-2、FC-3），不是程序的违例；`run.ts` 不归类、直接中止 */
  private assertion(msg: string): never {
    throw new Error(`jrt 内部断言：${msg}`);
  }

  /** `new handle T { … }`：取空闲表项（序号升序），装入对象，返回主柄 */
  newHandle(
    typeName: string,
    v: Value,
    site: string,
    innerTy: string | null = null,
    payloadGcTypeIdx = 0,
    typeDicts?: readonly Value[],
  ): HandleV {
    const t = this.htab;
    // FC-8（S-18 第 1 条）：域销毁中（Destroying）与销毁完（Drained）的 `new handle` 是致命级故障——`new` 不可失败，只会发生在销毁中运行的析构钩子里
    if (t.state !== "Open") throw new Fault("HANDLE_POOL_DESTROYING", `句柄表已进入销毁（${t.state}），不能再 new handle`, site);
    const norm = normalizeSlotTy(innerTy);
    const val = norm !== null ? this.coerce(v, norm, site) : v;
    const tid = this.typeId(typeName);
    let idx: number;
    let e: HandleEntry;
    const reuse = t.free.shift();
    if (reuse !== undefined) {
      idx = reuse;
      e = t.entries[idx]!;
    } else {
      idx = t.entries.length;
      e = {
        cell: null,
        obj: null,
        gen: 0,
        typeId: tid,
        typeName,
        gcTypeIdx: 0,
        borrow: 0,
        state: "Free",
        lockSites: [],
        destroySteps: null,
        destroyFieldCursor: 0,
        genBumps: 0,
        destroys: 0,
      };
      t.entries.push(e);
    }
    e.cell = new Cell(this.nextId++, `handle ${typeName}[${idx}]`, val, "alive", true, site, norm);
    e.cell.gcElemTypeIdx = payloadGcTypeIdx;
    e.cell.gcElemTypeDicts = typeDicts;
    e.obj = this.newRes("hobj", typeName, site);
    e.typeId = tid;
    e.typeName = typeName;
    e.gcTypeIdx = payloadGcTypeIdx;
    e.typeDicts = typeDicts;
    e.borrow = 0;
    e.state = "Live";
    e.lockSites = [];
    e.destroySteps = null;
    e.destroyFieldCursor = 0;
    if (this.prof !== null) {
      this.prof.onHandleAlloc(e.obj, e.obj.id, reuse !== undefined, this.splitValueBytes(val, norm));
    }
    return { k: "handle", own: true, idx, gen: e.gen, tid };
  }

  /** 主柄 `.weak()`：只复制 `{ idx, gen }`，不访问表（§1.4 第 1 条） */
  private weakOf(h: HandleV): HandleV {
    return { k: "handle", own: false, idx: h.idx, gen: h.gen, tid: h.tid };
  }

  /** 句柄指向的表项；`idx` 越界（伪造）或空表按失效处理（FC-11） */
  private entryOf(h: HandleV): HandleEntry | null {
    return this.htab.entries[h.idx] ?? null;
  }

  /** 句柄是否有效：K7-D6 先检表级状态（Drained / MetadataReleased / MetadataRetained 均直接判失效），再检表项 Live、代际与类型一致（S-8） */
  private handleValid(h: HandleV): boolean {
    if (
      this.htab.state === "Drained" ||
      this.htab.state === "MetadataReleased" ||
      this.htab.state === "MetadataRetained"
    ) {
      return false;
    }
    const e = this.entryOf(h);
    return e !== null && e.state === "Live" && e.gen === h.gen && e.typeId === h.tid;
  }

  /**
   * C15 规范化写回（next/05 §1.2 第 1、4 条）：把接收者槽位的失效弱柄换成 `null`。它是内部原语，**不经过任何用户写入路径**：
   * 不调 `store` / `lwrite` / `assign`，不析构旧值（弱柄是 trivial），不 `gen++`（否则指向同一槽位的合法位置引用会被误判 `STALE_REF`）。
   * 写回不改变任何可观察结果（S-7 第 7 条），所以对后面的写入关口也必须不可见。接收者不是位置（右值）时无槽位可写
   */
  private normalizeWeakSlot(recv: Value): void {
    if (!isLoc(recv)) return;
    let l: Loc = recv;
    // 只读形参的槽里存的是调用方槽位的位置引用：写回落在被观测的那个槽位上，不是形参自己的槽（逐槽位规范化，S-7 第 4 条）
    for (let hops = 0; hops < 64; hops++) {
      if (l.cell.dead || l.cell.state !== "alive") return;
      let cur: Value = l.cell.value;
      for (const f of l.path) cur = this.field(cur, f, "<规范化>");
      if (!isLoc(cur)) break;
      l = cur;
    }
    if (l.cell.dead || l.cell.state !== "alive") return;
    if (l.path.length === 0) {
      l.cell.value = null;
      return;
    }
    let host: Value = l.cell.value;
    for (const f of l.path.slice(0, -1)) host = this.field(host, f, "<规范化>");
    const last = l.path[l.path.length - 1] ?? "";
    const b = this.deref(host, "<规范化>");
    if (b !== null && typeof b === "object" && "k" in b && b.k === "enum") b.p[Number(last)] = null;
    else this.recOf(b, "<规范化>").f[last] = null;
  }

  /**
   * `get` / `get_mut`（next/05 §2.3）：先校验、后改状态，失败不加计数、不产生 guard（S-8）。
   * 弱柄失效 → 接收者槽位规范化后 `Invalid`；主柄校验失败而表是 `Open`（S-9 说不可能）→ 内部断言（FC-7）
   */
  private handleGet(recv: Value, h: HandleV | null, mut: boolean, site: string, expectTid?: bigint): Value {
    if (this.prof !== null) this.prof.onHandleGuardAcquire();
    if (h === null) return this.err(this.enumv("HandleError", "Invalid", []));
    // 观测处的静态句柄类型（台账 D119）：句柄值带的类型与观测处声明的类型不符，同表项类型失配一样处理
    if (expectTid !== undefined && h.tid !== expectTid) return this.handleTypeMismatch(recv, h, site);
    // K7-D6：表头已释放后任何句柄访问都是 UAF 违例；表为 Drained 时先于表项查表直接返 Invalid
    if (this.htab.state === "MetadataReleased") {
      throw new Violation("UAF", `句柄表元数据已释放，禁止访问句柄 ${h.idx}#${h.gen}`, site);
    }
    if (this.htab.state === "Drained" || this.htab.state === "MetadataRetained") {
      if (!h.own) this.normalizeWeakSlot(recv);
      return this.err(this.enumv("HandleError", "Invalid", []));
    }
    const e = this.entryOf(h);
    if (e !== null && e.typeId !== h.tid) {
      // 类型不符（FC-10）：与 gen 失配同口径，Invalid
      if (!h.own) this.normalizeWeakSlot(recv);
      return this.err(this.enumv("HandleError", "Invalid", []));
    }
    if (!this.handleValid(h)) {
      // 主柄校验失败（FC-7）：合法程序里不会发生（next/05 §2.3 错误面：主柄存活时不会得到 Invalid）。绕过 E0211 复制主柄、其中一份先析构之后
      // 再经另一份观测，就是经已析构对象的主柄访问——这是内存违例（UAF），不是运行期自身的不变量被破坏；差分 / 模糊工具把它归“违例”，不能中止
      // 句柄表销毁期 / 销毁完（S-18 第 5、6 条）：主柄指向的对象已在销毁中析构，观测得 `Invalid`，不是 UAF
      if (h.own && this.htab.state === "Open") throw new Violation("UAF", `主柄 ${h.idx}#${h.gen} 指向的对象已析构（主柄被复制后其中一份先析构）`, site);
      if (!h.own) this.normalizeWeakSlot(recv);
      return this.err(this.enumv("HandleError", "Invalid", []));
    }
    const ent = e!;
    // 借用冲突：读遇写者、写遇任何非零计数
    if (mut ? ent.borrow !== 0 : ent.borrow === -1) return this.err(this.enumv("HandleError", "Borrowed", []));
    if (!mut && ent.borrow >= this.borrowCap) {
      throw new Fault("BORROW_COUNT_OVERFLOW", `句柄 ${h.idx} 的读者数已达上限 ${this.borrowCap}`, site);
    }
    ent.borrow = mut ? -1 : ent.borrow + 1;
    ent.lockSites.push(site);
    const cell = ent.cell!;
    const at: Loc = { k: "loc", cell, gen: cell.gen, path: [] };
    const g: GuardV = {
      k: "guard",
      chan: "handle",
      mode: mut ? "mut" : "read",
      res: this.newRes("guard", `${mut ? "borrow(mut)" : "borrow"} ${ent.typeName}`, site),
      at,
      idx: h.idx,
      gen0: ent.gen,
    };
    if (this.prof !== null && ent.obj !== null) {
      this.prof.onHandleGetSuccessAccess(ent.obj);
    }
    return this.ok(g);
  }

  /** `is_borrowed()`：主柄 `borrow != 0`；弱柄有效且 `borrow != 0`，空或失效先规范化再返回假（§2.2 查询） */
  private handleIsBorrowed(recv: Value, h: HandleV | null, expectTid?: bigint): boolean {
    if (h === null) return false;
    if (expectTid !== undefined && h.tid !== expectTid) {
      this.handleTypeMismatch(recv, h, "<is_borrowed>");
      return false;
    }
    if (!this.handleValid(h)) {
      if (h.own && this.htab.state === "Open") throw new Violation("UAF", `主柄 ${h.idx}#${h.gen} 指向的对象已析构（主柄被复制后其中一份先析构）`, "<is_borrowed>");
      if (!h.own) this.normalizeWeakSlot(recv);
      return false;
    }
    return this.entryOf(h)!.borrow !== 0;
  }

  /** 句柄方法分派：按值种类（HandleV 或空弱柄 null），不按语法形状 */
  private handleBuiltin(recv: Value, base: Value, name: string, args: readonly Value[], site: string, expectTid?: bigint): Value {
    const h = base === null ? null : (base as HandleV);
    switch (name) {
      case "get":
        return this.handleGet(recv, h, false, site, expectTid);
      case "get_mut":
        return this.handleGet(recv, h, true, site, expectTid);
      case "is_borrowed":
        return this.handleIsBorrowed(recv, h, expectTid);
      case "weak":
        // 只主柄有 weak()；空值不是主柄
        if (h === null || !h.own) throw new TypeConfusion(`jrt：弱柄 / 空值没有 weak() @${site}`);
        return this.weakOf(h);
      default:
        void args;
        return this.assertion(`handleBuiltin 收到非句柄方法 ${name} @${site}`);
    }
  }

  /**
   * 观测处的静态类型与句柄值带的类型不符（台账 D119，next/05 §2.3 “type_id 失配 → Invalid”，设计卡 FC-10）：
   * 弱柄规范化成 `null` 后得 `Invalid`；主柄不可能失效（S-9），对象与静态类型不符是类型混淆，失败关闭为 `illtyped`
   */
  private handleTypeMismatch(recv: Value, h: HandleV, site: string): Value {
    if (h.own) throw new TypeConfusion(`jrt：主柄指向的对象类型与观测处的静态句柄类型不符 @${site}`);
    this.normalizeWeakSlot(recv);
    return this.err(this.enumv("HandleError", "Invalid", []));
  }

  /**
   * 静态类型已知的句柄观测（`get` / `get_mut` / `is_borrowed`）：`gen` 在接收者静态类型是 `handle T` / `handle(own) T` 时发这一条，
   * `staticType` 是 `T` 的类型名（与 `new handle` 登记的类型名同口径）。观测处按静态类型校验 `type_id`（台账 D119）
   */
  callHandle(recv: Value, name: string, args: readonly Value[], site: string, staticType: string): Value {
    const base = this.deref(this.val(recv, site), site);
    if (!(isHandleV(base) || base === null) || !HANDLE_METHODS.has(name)) return this.call(recv, name, args, site);
    return this.handleBuiltin(recv, base, name, args, site, this.typeId(staticType));
  }

  // ---- `rcheck` 普通对象通道（设计卡 §2.7；S-11） -----------------------------------------

  /**
   * 清单根绑定指向的根对象所在的单元（RF-5）：只读 / `mut` 形参的槽里是调用方位置的引用、借用绑定存位置引用——被借的对象在调用方的单元里，
   * 沿引用穿过去；槽自己拥有对象时就是槽本身
   */
  private objectCellOf(b: Cell): Cell {
    let c = b;
    for (let hops = 0; hops < 16; hops++) {
      const v = c.value;
      if (c.state === "alive" && isLoc(v)) c = v.root ?? v.cell;
      else break;
    }
    return c;
  }

  /**
   * 写入关口的根单元（RF-5、RF-6）：被改写 / 析构 / 移出的存储属于哪个根对象。
   * 单元（析构、移交、覆写绑定本身）：就是这个单元——槽里存的是位置引用（引用形参、借用绑定）时它不拥有对象，析构 / 覆写它不碰被借的对象，没有根；
   * 位置：`root`（下标、堆块内容等丢了宿主的位置回指宿主），省略时是 `cell`，再沿引用绑定穿到对象所在的单元。右值没有根
   */
  private gateRoot(target: Cell | Value): Cell | null {
    // 单元目标：引用绑定（槽里存的是位置引用）不拥有对象。这条分支**只是防御**——引用绑定的单元上 `rbc` 恒为 0（`objectCellOf` 总是穿过它），
    // 返回 target 与返回 null 结果相同（验收线 Q2 是等价变异，台账 D141 ④），保留是为了让“析构 / 覆写引用绑定不碰被借对象”读得出来
    if (target instanceof Cell) return target.state === "alive" && isLoc(target.value) ? null : target;
    if (!isLoc(target)) return null;
    const c = this.objectCellOf(target.root ?? target.cell);
    // 位置落在 guard 绑定上且带字段路径（`g.v = 3`）：写经 guard 的透明投射落在被借对象上，根是 guard 的 `at` 的根（路径为空是对 guard 本身的操作——移交、重绑定——不是写被借对象）——
    // 围栏通道的 `at` 回指被借根对象（RF-6），所以经只读围栏 guard 写会撞上根上的计数；句柄通道的 `at` 是表项对象单元（计数为 0），无后果（设计卡 §3.1）
    const v = c.value;
    if (target.path.length > 0 && c.state === "alive" && isGuard(v)) return this.gateRoot(v.at);
    return c;
  }

  // =========================================================================
  // P-38 Q16：独占借用标签树（仙人掌栈）预言机（EXCLUSIVE_VIOLATION，零模块级状态）
  // =========================================================================

  /** 独占标签水印：配合 leakedExclusiveTags 做测试域/故障拆除零泄漏审计 */
  exclWatermark(): number {
    return this.nextExclTagId;
  }

  /** 统计自 watermark 起仍未释放的存活独占/读降级标签数 */
  leakedExclusiveTags(watermark = 0): number {
    let n = 0;
    for (const t of this.activeExclTags) {
      if (t.alive && t.id >= watermark) n++;
    }
    return n;
  }

  /** 描述自 watermark 起残余的未释放独占借用标签 */
  describeLeakedExclusiveTags(watermark = 0): string {
    const parts: string[] = [];
    for (const t of this.activeExclTags) {
      if (t.alive && t.id >= watermark) {
        const range = t.wholeCarrier ? "whole" : `[${t.lo}, ${t.hi})`;
        parts.push(`#${t.id}(${t.kind}:${t.carrier.kind}:${range}@${t.site})`);
      }
    }
    return parts.join(", ");
  }

  /** D394（设计卡 FC-12）：进入出口契约（ensures / invariant）纯只读观察上下文；必须与 exitContractRead 在 try/finally 中成对调用 */
  enterContractRead(): void {
    this.contractReadDepth++;
  }

  /** D394（设计卡 FC-12）：退出出口契约纯只读观察上下文；下溢立即抛内部断言 */
  exitContractRead(): void {
    if (this.contractReadDepth <= 0) {
      throw new Error("jrt: contractReadDepth 下溢（未配对的 exitContractRead）");
    }
    this.contractReadDepth--;
  }

  /** 内部读者（probe/GC/审计）或故障拆除期跳过宿主根独占校验，防止升格 FAULT_DURING_TEARDOWN */
  private isExclCheckSuppressed(): boolean {
    return this.internalReadDepth > 0 || this.exclTeardownDepth > 0 || this.gcDomain.teardownFaulting;
  }

  private exclIntervalsOverlap(
    loA: number,
    hiA: number,
    wholeA: boolean,
    loB: number,
    hiB: number,
    wholeB: boolean,
  ): boolean {
    if (wholeA || wholeB) return true;
    return loA < hiB && loB < hiA;
  }

  /**
   * 独占标签树访问校验（设计卡 §0.2）：
   * - 失效标签（!accessTag.alive）访问立报 EXCLUSIVE_VIOLATION；
   * - 只读降级标签（kind === "read"）上写入立报 EXCLUSIVE_VIOLATION；
   * - 写操作与任意重叠直接子代冲突（含 mut 子重借与 read 降级冻结）；
   * - 读操作仅与重叠 mut 直接子代冲突（允许并发 read 子代）。
   */
  private checkExclAccess(
    carrier: ExclCarrier | undefined,
    accessTag: ExclTagNode | null,
    mode: "read" | "write",
    lo: number,
    hi: number,
    wholeCarrier: boolean,
    site: string,
  ): void {
    if (this.isExclCheckSuppressed()) return;
    if (accessTag !== null) {
      if (!accessTag.alive) {
        throw new Fault(
          "EXCLUSIVE_VIOLATION",
          `经已释放的独占借用标签 #${accessTag.id}（创建于 ${accessTag.site}）执行${mode === "write" ? "写" : "读"}访问`,
          site,
        );
      }
      if (accessTag.kind === "read" && mode === "write") {
        throw new Fault(
          "EXCLUSIVE_VIOLATION",
          `经只读降级标签 #${accessTag.id}（创建于 ${accessTag.site}）执行非法写访问`,
          site,
        );
      }
      // D394（设计卡 FC-12）：出口契约纯只读观察仅豁免活跃独占标签的只读冲突，仍严拦 !accessTag.alive 与一切写访问
      if (this.contractReadDepth > 0 && mode === "read") return;
      const kids = accessTag.children;
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i]!;
        if (!c.alive) continue;
        if (mode === "read" && c.kind === "read") continue;
        if (this.exclIntervalsOverlap(lo, hi, wholeCarrier, c.lo, c.hi, c.wholeCarrier)) {
          throw new Fault(
            "EXCLUSIVE_VIOLATION",
            `父独占标签 #${accessTag.id} 在活跃${c.kind === "mut" ? "独占" : "只读降级"}子标签 #${c.id}（创建于 ${c.site}）存活期发生重叠${mode === "write" ? "写" : "读"}访问`,
            site,
          );
        }
      }
      // 兄弟标签互不相交校验（守卫 split_at_mut 等并列子标签与重挂后同层标签不得区间重叠，M3 靶标）
      const siblings = accessTag.parent !== null ? accessTag.parent.children : accessTag.carrier.roots;
      for (let i = 0; i < siblings.length; i++) {
        const s = siblings[i]!;
        if (s === accessTag || !s.alive) continue;
        if (mode === "read" && s.kind === "read") continue;
        if (this.exclIntervalsOverlap(lo, hi, wholeCarrier, s.lo, s.hi, s.wholeCarrier)) {
          throw new Fault(
            "EXCLUSIVE_VIOLATION",
            `独占标签 #${accessTag.id} 与活跃兄弟${s.kind === "mut" ? "独占" : "只读降级"}标签 #${s.id}（创建于 ${s.site}）区间重叠冲突（${mode === "write" ? "写" : "读"}访问）`,
            site,
          );
        }
      }
      return;
    }
    if (carrier === undefined || carrier.roots.length === 0) return;
    // D394（设计卡 FC-12）：出口契约纯只读观察豁免宿主载体与活跃独占标签之间的只读冲突（写访问仍严拦）
    if (this.contractReadDepth > 0 && mode === "read") return;
    const roots = carrier.roots;
    for (let i = 0; i < roots.length; i++) {
      const c = roots[i]!;
      if (!c.alive) continue;
      if (mode === "read" && c.kind === "read") continue;
      if (this.exclIntervalsOverlap(lo, hi, wholeCarrier, c.lo, c.hi, c.wholeCarrier)) {
        throw new Fault(
          "EXCLUSIVE_VIOLATION",
          `宿主载体（${carrier.kind}）在活跃${c.kind === "mut" ? "独占" : "只读降级"}标签 #${c.id}（创建于 ${c.site}）存活期发生冲突${mode === "write" ? "写" : "读"}访问`,
          site,
        );
      }
    }
  }

  private pushExclTag(
    carrier: ExclCarrier,
    parent: ExclTagNode | null,
    kind: "mut" | "read",
    lo: number,
    hi: number,
    wholeCarrier: boolean,
    site: string,
  ): ExclTagNode {
    const node: ExclTagNode = {
      id: this.nextExclTagId++,
      carrier,
      kind,
      lo,
      hi,
      wholeCarrier,
      parent,
      children: [],
      alive: true,
      site,
    };
    if (parent !== null) {
      parent.children.push(node);
    } else {
      carrier.roots.push(node);
    }
    this.activeExclTags.add(node);
    return node;
  }

  /** 幂等释放独占标签并将仍存活的子标签重挂到父节点（或载体根），永不抛异常 */
  releaseExclTag(node: ExclTagNode | undefined): void {
    if (node === undefined || !node.alive) return;
    node.alive = false;
    this.activeExclTags.delete(node);
    const parent = node.parent;
    const hostList = parent !== null ? parent.children : node.carrier.roots;
    const idx = hostList.indexOf(node);
    if (idx >= 0) hostList.splice(idx, 1);
    if (node.children.length > 0) {
      for (const ch of node.children) {
        if (!ch.alive) continue;
        ch.parent = parent;
        hostList.push(ch);
      }
      node.children.length = 0;
    }
  }

  /** 幂等释放值树中所有归本值唯一持有的独占借用标签（永不抛异常；非 owning Loc 跳过；skipTags 内的标签暂不释放） */
  releaseExclTagsInValue(v: Value, seen: Set<object> = new Set(), skipTags?: ReadonlySet<ExclTagNode>): void {
    if (v === null || v === undefined || typeof v !== "object") return;
    if (seen.has(v)) return;
    seen.add(v);
    switch (v.k) {
      case "view":
        if (v.exclTag !== undefined && skipTags?.has(v.exclTag) !== true) this.releaseExclTag(v.exclTag);
        return;
      case "loc":
        if (v.exclOwned === true && v.exclTag !== undefined && skipTags?.has(v.exclTag) !== true) this.releaseExclTag(v.exclTag);
        return;
      case "guard":
        if (v.chan === "arena" && v.view !== null && v.view.exclTag !== undefined && skipTags?.has(v.view.exclTag) !== true) {
          this.releaseExclTag(v.view.exclTag);
        }
        return;
      case "rec":
        for (const k of Object.keys(v.f)) {
          if (!v.mv.has(k)) this.releaseExclTagsInValue(v.f[k], seen, skipTags);
        }
        return;
      case "enum":
        for (let i = 0; i < v.p.length; i++) {
          if (v.mv?.has(String(i)) !== true) this.releaseExclTagsInValue(v.p[i], seen, skipTags);
        }
        return;
      case "res":
        if (v.mv !== true) this.releaseExclTagsInValue(v.v, seen, skipTags);
        return;
      case "hfn":
        if (v.stackGuard === true) {
          for (let i = v.env.length - 1; i >= 0; i--) {
            const c = v.env[i];
            if (c !== undefined && c.state === "alive") this.releaseExclTagsInValue(c.value, seen, skipTags);
          }
        }
        return;
      default:
        return;
    }
  }

  /** 判断值树中是否携带活跃的独占/只读降级借用标签 */
  private hasExclTagInValue(v: Value, seen: Set<object> = new Set()): boolean {
    if (v === null || v === undefined || typeof v !== "object") return false;
    if (seen.has(v)) return false;
    seen.add(v);
    switch (v.k) {
      case "view":
        return v.exclTag !== undefined && v.exclTag.alive;
      case "loc":
        return v.exclOwned === true && v.exclTag !== undefined && v.exclTag.alive;
      case "guard":
        return v.chan === "arena" && v.view !== null && v.view.exclTag !== undefined && v.view.exclTag.alive;
      case "rec":
        for (const k of Object.keys(v.f)) {
          if (!v.mv.has(k) && this.hasExclTagInValue(v.f[k], seen)) return true;
        }
        return false;
      case "enum":
        for (let i = 0; i < v.p.length; i++) {
          if (v.mv?.has(String(i)) !== true && this.hasExclTagInValue(v.p[i], seen)) return true;
        }
        return false;
      case "res":
        return v.mv !== true && this.hasExclTagInValue(v.v, seen);
      case "hfn":
        if (v.stackGuard === true) {
          for (let i = v.env.length - 1; i >= 0; i--) {
            const c = v.env[i];
            if (c !== undefined && c.state === "alive" && this.hasExclTagInValue(c.value, seen)) return true;
          }
        }
        return false;
      default:
        return false;
    }
  }

  /**
   * 在表达式/调用/条件借用区间终点释放临时值上持有的独占借用标签（不析构 Vec/String/heap 等拥有型载体，
   * 仅幂等释放 ExclTagNode 并自动将活跃子标签重挂到父节点/载体根，使返回重借与模式绑定自然保活）。
   * keep 为单值（如 evalOperand 产出的操作数）或绑定 Cell 数组（如 match / if is 的借用绑定）时，
   * 仍由 keep 直接借用指向的标签或临时槽暂缓释放，留待外层操作或 tend 释放。
   */
  releaseTempExclCells(ls: readonly Value[], keep?: Value | readonly Cell[]): void {
    if (ls.length === 0) return;
    let keepCells: Set<Cell> | undefined;
    let keepTags: Set<ExclTagNode> | undefined;
    const recordLocKeep = (loc: Loc): void => {
      if (keepCells === undefined) keepCells = new Set<Cell>();
      keepCells.add(loc.cell);
      if (loc.exclTag !== undefined && loc.exclOwned !== true) {
        if (keepTags === undefined) keepTags = new Set<ExclTagNode>();
        keepTags.add(loc.exclTag);
      }
    };
    if (keep !== undefined) {
      if (Array.isArray(keep)) {
        for (let i = 0; i < keep.length; i++) {
          const c = keep[i] as Cell | undefined;
          if (c !== undefined && c.state === "alive" && !c.dead && isLoc(c.value)) {
            recordLocKeep(c.value);
          }
        }
      } else if (isLoc(keep as Value)) {
        recordLocKeep(keep as Loc);
      }
    }
    for (let i = ls.length - 1; i >= 0; i--) {
      const item = ls[i];
      if (isLoc(item)) {
        if (keepCells?.has(item.cell) === true) continue;
        if (item.exclOwned === true && item.exclTag !== undefined && keepTags?.has(item.exclTag) !== true) {
          this.releaseExclTag(item.exclTag);
        }
        if (item.cell.state === "alive" && !item.cell.dead) {
          this.releaseExclTagsInValue(item.cell.value, new Set(), keepTags);
        }
      } else {
        this.releaseExclTagsInValue(item, new Set(), keepTags);
      }
    }
  }

  /**
   * 按语句临时水位释放 [mark, temps.length) 区间内所有临时槽持有的独占/只读降级借用标签：
   * - 不析构 Vec/String/heap/gc/arena 等拥有型载体，仅幂等释放 ExclTagNode 并自动重挂活跃子标签；
   * - 按运行期 temps 栈工作，天然隔离闭包体与条件分支的 JS 词法作用域；
   * - keep 为单值或绑定 Cell 数组时，跳过仍被 keep 直接借用指向的临时槽或标签。
   */
  releaseTempExclFrom(mark: number, keep?: Value | readonly Cell[]): void {
    if (this.temps.length <= mark) return;
    let keepCells: Set<Cell> | undefined;
    let keepTags: Set<ExclTagNode> | undefined;
    const recordLocKeep = (loc: Loc): void => {
      if (keepCells === undefined) keepCells = new Set<Cell>();
      keepCells.add(loc.cell);
      if (loc.exclTag !== undefined && loc.exclOwned !== true) {
        if (keepTags === undefined) keepTags = new Set<ExclTagNode>();
        keepTags.add(loc.exclTag);
      }
    };
    if (keep !== undefined) {
      if (Array.isArray(keep)) {
        for (let i = 0; i < keep.length; i++) {
          const c = keep[i] as Cell | undefined;
          if (c !== undefined && c.state === "alive" && !c.dead && isLoc(c.value)) {
            recordLocKeep(c.value);
          }
        }
      } else if (isLoc(keep as Value)) {
        recordLocKeep(keep as Loc);
      }
    }
    for (let i = this.temps.length - 1; i >= mark; i--) {
      const c = this.temps[i];
      if (c === undefined || (!c.stmtTemp && !c.rval)) continue;
      if (keepCells?.has(c) === true) continue;
      if (c.state === "alive" && !c.dead) {
        this.releaseExclTagsInValue(c.value, new Set(), keepTags);
      }
    }
  }

  private hasLiveTempExclFrom(mark: number): boolean {
    for (let i = this.temps.length - 1; i >= mark; i--) {
      const c = this.temps[i];
      if (c === undefined || (!c.stmtTemp && !c.rval)) continue;
      if (c.state === "alive" && !c.dead && this.hasExclTagInValue(c.value)) return true;
    }
    return false;
  }

  /**
   * 操作数按左→右求值序即时取值：
   * - 纯标量（int/char/bool/float/null）始终无副作用直取值（0 分配、0 GC/profiler 扰动），
   *   使 v[0] + v.as_mut_slice()[0] 与 keep(m)[0] + m[0] 均在左操作数求值点完成读取；
   * - 非标量 TrivialCopy / SharedValue 仅在 [mark, temps.length) 内确实存在活跃临时独占标签时才拷贝/retain，
   *   避免对无独占标签的 gc / 结构体操作数引入额外 retain/release 或聚合复制事件；
   * - UniqueMove 或自身携带独占标签的视图保持原位置不变。
   */
  evalOperand(p: Value, mark: number, site: string): Value {
    if (!isLoc(p)) return p;
    const v = this.lread(p, site);
    if (v === null || typeof v !== "object" || v.k === "int" || v.k === "char") return v;
    if (!this.hasLiveTempExclFrom(mark)) return p;
    const st = this.storage(v);
    if (st === "trivial" && !this.hasExclTagInValue(v)) return this.copy(v, site);
    if (st === "shared" && !this.hasExclTagInValue(v)) return this.tmp(this.copy(v, site), site);
    return p;
  }

  /** 剥离 Loc 的 exclOwned 标记（传入方法 self 或子位置时仅传递访问凭证，不转让释放权） */
  private borrowLoc(v: Value): Value {
    if (!isLoc(v) || v.exclOwned !== true) return v;
    const { exclOwned: _drop, ...rest } = v;
    return rest;
  }

  private checkBufExcl(
    buf: Buf,
    mode: "read" | "write",
    lo: number,
    hi: number,
    wholeCarrier: boolean,
    site: string,
  ): void {
    if (buf.excl === undefined) return;
    this.checkExclAccess(buf.excl, null, mode, lo, hi, wholeCarrier, site);
  }

  private checkRecExcl(
    rec: Rec,
    mode: "read" | "write",
    lo: number,
    hi: number,
    wholeCarrier: boolean,
    site: string,
  ): void {
    if (rec.excl === undefined) return;
    this.checkExclAccess(rec.excl, null, mode, lo, hi, wholeCarrier, site);
  }

  private checkLocExcl(l: Loc, mode: "read" | "write", site: string): void {
    if (this.isExclCheckSuppressed()) return;
    if (l.exclTag !== undefined) {
      const lo = l.exclLo ?? l.exclTag.lo;
      const hi = l.exclHi ?? l.exclTag.hi;
      const whole = l.exclWhole ?? l.exclTag.wholeCarrier;
      this.checkExclAccess(l.exclTag.carrier, l.exclTag, mode, lo, hi, whole, site);
      return;
    }
    if (l.cell.excl !== undefined) {
      this.checkExclAccess(l.cell.excl, null, mode, 0, Infinity, true, site);
    }
    if (l.exclBuf !== undefined && l.exclBuf.excl !== undefined) {
      this.checkExclAccess(l.exclBuf.excl, null, mode, l.exclLo ?? 0, l.exclHi ?? Infinity, l.exclWhole ?? false, site);
    }
    if (l.exclRec !== undefined && l.exclRec.excl !== undefined) {
      this.checkExclAccess(l.exclRec.excl, null, mode, l.exclLo ?? 0, l.exclHi ?? Infinity, l.exclWhole ?? false, site);
    }
  }

  /**
   * 栈闭包独占捕获辅助（P-38 Q05 / 设计卡 FC-6）：
   * 若被捕获绑定槽持活跃 mut 独占视图（mut []T / arena mut guard / mut dyn），派生归闭包 envCell 唯一持有的独占子标签；
   * 其余捕获返回 null（保持原 rt.place 零开销路径）。
   */
  capExcl(c: Cell, site: string): Value {
    if (c.dead || c.state !== "alive") return null;
    const v = c.value;
    if (isView(v) && v.sb === null && v.exclTag !== undefined && v.exclTag.kind === "mut") {
      return this.copy(v, site);
    }
    if (isArenaGuard(v) && v.view !== null && v.view.exclTag !== undefined && v.view.exclTag.kind === "mut") {
      return this.copy(v.view, site);
    }
    if (isLoc(v) && v.exclTag !== undefined && v.exclTag.kind === "mut") {
      return this.dynOf(v, site, undefined, true);
    }
    return null;
  }

  /** `mut []T.split_at_mut(mid)`（设计卡 FC-4 / M3 靶标）：先校验越界与整段父标签写权限，再原子压入两个互不相交子标签 */
  splitAtMut(w: View, mid: bigint, site: string): Rec {
    const cs = this.viewCells(w, site);
    const n = BigInt(cs.length);
    if (this.prof !== null) this.prof.onBoundsCheck();
    if (mid < 0n || mid > n) {
      throw new Fault("INDEX_OUT_OF_BOUNDS", `split_at_mut 切分点 ${mid} 不在 [0, ${n}]`, site);
    }
    const m = Number(mid);
    let leftTag: ExclTagNode | undefined;
    let rightTag: ExclTagNode | undefined;
    if (w.exclTag !== undefined) {
      this.checkExclAccess(w.exclTag.carrier, w.exclTag, "write", w.lo, w.hi, false, site);
      leftTag = this.pushExclTag(w.exclTag.carrier, w.exclTag, "mut", w.lo, w.lo + m, false, site);
      rightTag = this.pushExclTag(w.exclTag.carrier, w.exclTag, "mut", w.lo + m, w.hi, false, site);
    }
    const left: View = {
      k: "view",
      sb: null,
      buf: w.buf,
      cells: w.cells.slice(0, m),
      lo: w.lo,
      hi: w.lo + m,
      ...(w.hostCell !== undefined ? { hostCell: w.hostCell, hostGen: w.hostGen } : {}),
      ...(w.arenaChunk !== undefined ? { arenaChunk: w.arenaChunk } : {}),
      ...(w.arenaBase !== undefined ? { arenaBase: w.arenaBase } : {}),
      mutable: true,
      ...(w.dicts !== undefined ? { dicts: w.dicts } : {}),
      ...(leftTag !== undefined ? { exclTag: leftTag } : {}),
    };
    const right: View = {
      k: "view",
      sb: null,
      buf: w.buf,
      cells: w.cells.slice(m),
      lo: w.lo + m,
      hi: w.hi,
      ...(w.hostCell !== undefined ? { hostCell: w.hostCell, hostGen: w.hostGen } : {}),
      ...(w.arenaChunk !== undefined ? { arenaChunk: w.arenaChunk } : {}),
      ...(w.arenaBase !== undefined ? { arenaBase: w.arenaBase + m } : {}),
      mutable: true,
      ...(w.dicts !== undefined ? { dicts: w.dicts } : {}),
      ...(rightTag !== undefined ? { exclTag: rightTag } : {}),
    };
    return this.arr([left, right], { fieldTys: [null, null] });
  }

  /**
   * 统一写入关口（设计卡 §2.7.2）：围栏计数非 0 的根对象，其析构、`own` 移交、`mut` 改写抛可恢复级 `RUNTIME_BORROW_VIOLATION`（S-11），
   * 检查先于破坏（core/04 §7.2）。所有改写已有存储的原语在动手前调它；新增这类原语不登记，`jrt_tests` 的源码扫描变红（FC-16）。
   * 合法程序里 guard 存活期内这条通道的冲突不可达（静态 `E0202` / `E0227` 已拒，设计卡 §2.7.3），所以这里是反例运行级验证与健全性兜底
   */
  writeGate(target: Cell | Value, op: "drop" | "move" | "write", site: string): void {
    const root = this.gateRoot(target);
    if (root === null || root.rbc <= 0) return;
    throw new Fault(
      "RUNTIME_BORROW_VIOLATION",
      `根对象 ${root.name} 上有 ${root.rbc} 个存活的 rcheck guard，不能${op === "drop" ? "析构" : op === "move" ? "移交（own）" : "改写（mut）"}`,
      site,
    );
  }

  /** `mut` 实参的位置：取位置并过写入关口（被调方经它改写根对象，设计卡 §2.7.2 “`mut` 实参”） */
  mutPlace(p: Value, site: string, _callGuards?: Loc[]): Value {
    this.writeGate(p, "write", site);
    return p;
  }

  /** FC-16 / 失败关闭：生成期识别的静态绕检非法操作在运行期抛 TypeConfusion */
  typeConfusion(msg: string, site: string): never {
    throw new TypeConfusion(`${msg} @${site}`);
  }

  /** Arena 公开运行期原语（全部核心状态机在 arena_rt.ts 中，jrt.ts 仅薄胶水；经同一静态 / 实例前置条件入口校验） */
  arenaNew(cap: Value, site: string): BumpArenaV {
    return this.callStatic("BumpArena", "new", [cap], site) as BumpArenaV;
  }

  arenaAllocObj(a: Value, typeName: string, val: Value, site: string, innerTy: string | null = null): ArenaPtrV {
    return arenaAllocObj(this.arenaHost, a, typeName, val, site, innerTy);
  }

  arenaAccess(op: ArenaOpKind, track: ArenaTrack, ptr: Value, opts: ArenaAccessOpts, site: string): Value {
    return arenaAccess(this.arenaHost, op, track, ptr, opts, site);
  }

  arenaSubSlice(p: Value, lo: bigint, hi: bigint, site: string): ArenaPtrV {
    const base = this.deref(this.val(p, site), site);
    if (base !== null && !isArenaPtr(base)) {
      throw new TypeConfusion(`jrt：arenaSubSlice 期望 arena 胖指针，得到 ${describe(base)} @${site}`);
    }
    return arenaSubSlice(this.arenaHost, base as ArenaPtrV | null, lo, hi, site);
  }

  arenaLen(p: Value, site: string): Value {
    return arenaPtrLen(this.arenaHost, p, site);
  }

  arenaAt(p: Value, i: Value, site: string): ArenaPtrV {
    const base = this.deref(this.val(p, site), site);
    if (base !== null && (!isArenaPtr(base) || base.sub !== "slice")) {
      throw new TypeConfusion(`jrt：arena.at(i) 仅适用于 arena 切片 @${site}`);
    }
    // gen.ts 对 `s.at(i)`（含 null 空胖指针）直调 `rt.arenaAt`，与 `Runtime.builtin` 共用同一宿主键 + 长度入口
    this.checkInstanceBuiltinPrecond(base === null ? BUILTIN_PRECOND_HOST.ArenaSlice : undefined, base, "at", [i], site);
    return arenaPtrAt(this.arenaHost, p, i, site);
  }

  /** 闭包 `mut` 捕获位置过写入关口 */
  arenaSliceCapMut(p: Value, site: string): Value {
    this.writeGate(p, "write", site);
    return p;
  }

  /** 从调用级 ArenaGuardV 取出已授权的位置（或视图），供 `p.m()` / `foo(*p)` / `foo(p.get()?)` / `f(mut *p)` 传参 */
  arenaGuardAt(g: Value, site: string): Value {
    const d = this.val(g, site);
    if (isArenaGuard(d)) return d.view !== null ? d.view : d.at;
    return g;
  }

  /** GC 托管堆公开运行期原语（核心状态机全部在 gc_rt.ts 中，jrt.ts 仅薄胶水） */
  get gcLastOverflow(): GcOverflowSnapshot | null {
    return this.gcDomain.lastOverflow;
  }

  /** 只读观测快照（供轨迹回放与 A16-P1 逐步 rc 守恒断言使用，不改变任何状态） */
  gcSnapshot(): GcDomainSnapshot {
    return gcDomainSnapshot(this.gcDomain);
  }

  /** 只读查询弱引用存活状态（不触发 C15 写回，供轨迹回放观测） */
  gcWeakLiveReadOnly(w: GcWeakV | null): boolean {
    return gcWeakIsLiveReadOnly(w);
  }

  /** 测试观测入口：返回当前托管堆域（不改业务路径） */
  getGcDomainForTest(): JnGcHeapDomain {
    return this.gcDomain;
  }

  /** 测试观测入口：返回 gcHost（供单测直接驱动 gcMarkFromRoots / detachByDesc） */
  getGcHostForTest(): GcHost {
    return this.gcHost;
  }

  /** 为新 test / 驱动调用开启独立的 JnGcHeapDomain、独立 HandleTable 与 Arena 域归属（W2-1 / Q1 选 A） */
  beginGcDomain(): JnGcHeapDomain {
    if (!this.gcDomain.closed) closeGcDomain(this.gcDomain);
    this.gcDomain = createGcDomain(this.nextGcDomainId++, this.gcOpts);
    // Q1 选 A：每个 test 域拥有独立句柄表与 arena 域归属，避免跨 test 串扰并支持端到端第 2.1～7 步
    this.htab = { entries: [], free: [], state: "Open", pending: new Set() };
    this.tlsSlots.length = 0;
    this.lastHandleOpResult = "NONE";
    this.atab.beginDomain(BigInt(this.gcDomain.id));
    // 继承模块加载期登记的 GC 类型描述符表
    this.gcDomain.typeTable.length = 0;
    for (const d of this.gcTypeTable) this.gcDomain.typeTable.push(d);
    // 注册第 5 类域级句柄表复合根（next/03 §3.2 #5、FC-12）
    gcCompLink(this.gcDomain, this.htabAuditView, -1, "handle_table", "<handle_table>", "<begin_domain>", this.gcHost);
    return this.gcDomain;
  }

  /** 异常出口关闭当前托管堆域（不运行用户钩子，确保跨 test 访问残留引用报 UAF） */
  closeGcDomain(): void {
    closeGcDomain(this.gcDomain);
  }

  // ---- S2.7-2：域结束第 2～7 步状态机、单点诊断发射与 K7 驱动原语（next/03 §12 / §13.4–§13.5） ----

  /** 单一真值源（核对补充 #3）：从 HandleEntry.state === "Retained" 派生，绝不维护平行 retainedEntries 集合 */
  private hasRetainedHandles(): boolean {
    for (const e of this.htab.entries) {
      if (e.state === "Retained") return true;
    }
    return false;
  }

  /** 读取当前域结束阶段（跨 mutator 辅助调用时保持精确联合类型） */
  private teardownPhase(): DomainTeardownPhase {
    return this.gcDomain.teardownCursor.phase;
  }

  /** 单一诊断发射助手（核对补充 #3）：一次写入 cursor.diagnostics、rt.minorEvents 与 goldenRecorder，绝不各自追加 */
  private emitTeardownDiag(code: string, site: string, minorEvent?: MinorEvent): void {
    const cursor = this.gcDomain.teardownCursor;
    if (!cursor.diagnostics.includes(code)) {
      cursor.diagnostics.push(code);
    }
    if (minorEvent !== undefined) {
      this.minorEvents.push(minorEvent);
      this.goldenRecorder.record({ kind: "diag_event", level: "minor", code, site });
    } else if (JN_GC_FATAL_FAULT_CODES.has(code)) {
      this.goldenRecorder.record({ kind: "diag_event", level: "fault", code, site });
    }
  }

  /** K7-D9：迭代扫描防御保留句柄表项及其保留闭包是否可达任一 BumpArena（零 JS 递归） */
  private retainedClosureReachesArena(): boolean {
    const visited = new Set<object>();
    const stack: Value[] = [];
    for (const e of this.htab.entries) {
      if (e.state === "Retained" && e.cell !== null && e.cell.state === "alive") {
        stack.push(e.cell.value);
      }
    }
    while (stack.length > 0) {
      const v = stack.pop();
      if (v === null || v === undefined || typeof v !== "object") continue;
      if (visited.has(v)) continue;
      visited.add(v);
      const tag = (v as { k?: unknown }).k;
      if (tag === "arena") return true;
      switch (tag) {
        case "gc": {
          const obj = (v as GcRefV).obj;
          if ((obj.flags & JN_GC_FLAG_DEAD) === 0 && obj.cell.state === "alive") {
            stack.push(obj.cell.value);
          }
          break;
        }
        case "rec": {
          const r = v as Rec;
          for (const [fk, fv] of Object.entries(r.f)) {
            if (!r.mv.has(fk)) stack.push(fv);
          }
          break;
        }
        case "enum": {
          const ev = v as EnumV;
          for (let i = 0; i < ev.p.length; i++) {
            if (ev.mv?.has(String(i)) !== true) stack.push(ev.p[i]);
          }
          break;
        }
        case "box": {
          const b = v as Box;
          if (b.res.live && b.cell.state === "alive") stack.push(b.cell.value);
          break;
        }
        case "vec": {
          const vv = v as VecV;
          if (vv.buf.res.live) {
            for (const c of vv.buf.cells) {
              if (c.state === "alive") stack.push(c.value);
            }
          }
          break;
        }
        case "slotbuf": {
          const sb = v as SlotBufV;
          if (sb.res.live) {
            for (const c of sb.cells) {
              if (c !== null && c !== undefined && c.state === "alive") stack.push(c.value);
            }
          }
          break;
        }
        case "inlinebuf": {
          const ib = v as InlineBufV;
          if (ib.buf.res.live) {
            for (const c of ib.buf.cells) {
              if (c.state === "alive") stack.push(c.value);
            }
          }
          break;
        }
        case "res": {
          const rv = v as ResV;
          if (rv.mv !== true) stack.push(rv.v);
          break;
        }
        case "hfn": {
          const hf = v as HfnV;
          for (const c of hf.env) {
            if (c !== undefined && c.owned && c.state === "alive") stack.push(c.value);
          }
          break;
        }
        default:
          break;
      }
    }
    return false;
  }

  /** K7-D10：第 3 / 4 / 6 / 7 步绝不运行用户代码的统一断言守卫 */
  private assertNoUserCodeInStep(stepName: string, hookCallsBefore: number, site: string): void {
    if (this.userDropHookCallsCount !== hookCallsBefore) {
      this.assertion(
        `K7-D10：域结束 ${stepName} 禁止运行用户代码（钩子计数 ${hookCallsBefore} -> ${this.userDropHookCallsCount}）@${site}`,
      );
    }
  }

  /** S2.7-2 协议/测试入口：登记本域 @tls static 槽（供 K7 向量回放与第 2.3 步测试；常规 .jn 程序为空） */
  registerTlsSlotForTest(spec: {
    readonly id: number;
    readonly gcRef?: GcRefV | null;
    readonly gcRefTypeIdx?: number;
    readonly hook?: () => void;
    readonly site?: string;
  }): TlsSlotForTest {
    const site = spec.site ?? "<tls_init>";
    let cell: Cell | null = null;
    let compRoot: JnGcCompositeRoot | null = null;
    if (spec.gcRef !== undefined && spec.gcRef !== null) {
      cell = new Cell(this.nextId++, `<tls:${spec.id}>`, spec.gcRef, "alive", true, site, null);
      const tIdx = spec.gcRefTypeIdx ?? 0;
      if (tIdx <= 0) {
        this.assertion(`registerTlsSlotForTest：含 gcRef 的 tls 槽 #${spec.id} 须提供有效 gcRefTypeIdx @${site}`);
      }
      // 复用既有 stack_local 复合根类型（不改 golden_stream v1 schema），第 3 步统一摘除
      compRoot = gcCompLink(this.gcDomain, cell, tIdx, "stack_local", `<tls:${spec.id}>`, site);
      cell.gcCompRoot = compRoot;
    }
    const slot: TlsSlotForTest = {
      id: spec.id,
      state: "Live",
      destroys: 0,
      cell,
      compRoot,
      ...(spec.hook !== undefined ? { hook: spec.hook } : {}),
    };
    this.tlsSlots.push(slot);
    return slot;
  }

  /** S2.7-2 协议/测试入口：访问 @tls 槽，若域已封闭或槽已封闭/析构则报致命 DOMAIN_SEALED_ACCESS */
  accessTlsSlotForTest(id: number, site: string): TlsSlotForTest {
    const slot = this.tlsSlots.find((s) => s.id === id);
    if (this.gcDomain.sealed || slot === undefined || slot.state !== "Live") {
      throw new Fault("DOMAIN_SEALED_ACCESS", `访问已封闭的域/TLS 槽 #${id}（domain.sealed=${this.gcDomain.sealed}, state=${slot?.state ?? "missing"}）`, site);
    }
    return slot;
  }

  /** K7 驱动原语：EnterS2_1（句柄表 Open → Destroying，工作集收录全部 Live 与 Deferred） */
  domainTeardownEnterS2_1(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "Idle" && cursor.phase !== "S2_1") {
      this.assertion(`K7-D1：EnterS2_1 期望 phase=Idle|S2_1，实得 ${cursor.phase} @${site}`);
    }
    if (this.htab.state !== "Open") {
      this.assertion(`K7-D5：EnterS2_1 期望句柄表 Open，实得 ${this.htab.state} @${site}`);
    }
    this.htab.state = "Destroying";
    this.htab.pending.clear();
    this.htab.entries.forEach((e, i) => {
      if (e.state === "Live" || e.state === "Deferred") this.htab.pending.add(i);
    });
    cursor.phase = "S2_1";
    cursor.subStep = "None";
    cursor.itemCursor = 0;
    cursor.fieldCursor = 0;
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S2_1_StartItem（按序号处理单项；已级联移出则跳过；borrow!=0 走防御保留分支；否则切 DestroyingItem） */
  domainTeardownS2_1StartItem(idx: number, site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S2_1" || this.htab.state !== "Destroying") {
      this.assertion(`K7-D1：S2_1_StartItem 非法状态（phase=${cursor.phase}, htab=${this.htab.state}）@${site}`);
    }
    if (!this.htab.pending.has(idx)) {
      // 已被钩子内级联主柄析构提前处理并移出工作集：跳过不重做
      cursor.itemCursor = idx + 1;
      cursor.fieldCursor = 0;
      return { outcome: "OK" };
    }
    this.htab.pending.delete(idx);
    const e = this.htab.entries[idx];
    if (e === undefined) {
      this.assertion(`K7-D5：S2_1_StartItem 表项 ${idx} 不存在 @${site}`);
    }
    if (e.borrow !== 0) {
      // 防御分支（K7-D9 / next/05 §2.2.1）：计数非零，跳过定局并置 Retained（Live 项 gen++，Deferred 不重复）
      const prevGen = e.gen;
      if (e.state === "Live") {
        e.gen++;
        e.genBumps++;
      }
      e.state = "Retained";
      cursor.itemCursor = idx + 1;
      cursor.fieldCursor = 0;
      const ev: MinorEvent = {
        kind: "HANDLE_DESTROY_WITH_LIVE_GUARD",
        idx,
        gen: prevGen,
        site,
        lockSites: [...e.lockSites],
      };
      if (this.strict) {
        const err = new Fault(
          "HANDLE_DESTROY_WITH_LIVE_GUARD",
          `句柄表销毁时表项 ${idx}#${prevGen} 仍有存活 guard（取得于 ${e.lockSites.join("、")}）`,
          site,
        );
        const rec = recordTeardownFault(this.gcHost, this.gcDomain, err, site, (code, s) => this.emitTeardownDiag(code, s));
        return { outcome: rec.outcome, fault: rec.fault };
      }
      this.emitTeardownDiag("HANDLE_DESTROY_WITH_LIVE_GUARD", site, ev);
      return { outcome: "OK" };
    }
    // 正常开始析构：Live 项 gen++，Deferred 不重复 gen++（K7-D5）
    if (e.state === "Live") {
      e.gen++;
      e.genBumps++;
    }
    e.state = "DestroyingItem";
    // 复用唯一 buildValueTeardownSteps 展开第 3 层字段续点（K7-D1）
    e.destroySteps = e.cell !== null && e.cell.state === "alive" ? this.buildValueTeardownSteps(e.cell.value, site) : [];
    e.destroyFieldCursor = 0;
    cursor.itemCursor = idx;
    cursor.fieldCursor = 1;
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S2_1_DropField（逐字段推进第 3 层续点；首次故障记首因并推进游标，二次故障立即升格 FAULT_DURING_TEARDOWN） */
  domainTeardownS2_1DropField(
    idx: number,
    fieldIdx: number,
    opts?: { readonly injectFault?: boolean; readonly site?: string },
  ): GcSweepStepResult {
    const site = opts?.site ?? "<s2_1_drop_field>";
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S2_1" || this.htab.state !== "Destroying") {
      this.assertion(`K7-D1：S2_1_DropField 非法状态（phase=${cursor.phase}, htab=${this.htab.state}）@${site}`);
    }
    const e = this.htab.entries[idx];
    if (e === undefined || e.state !== "DestroyingItem") {
      this.assertion(`K7-D1：S2_1_DropField 表项 ${idx} 非 DestroyingItem（实得 ${e?.state ?? "missing"}）@${site}`);
    }
    if (!Number.isSafeInteger(fieldIdx) || fieldIdx < 1 || fieldIdx !== e.destroyFieldCursor + 1) {
      this.assertion(
        `K7-D1：S2_1_DropField 游标违规（idx=${idx}, 期望 fieldIdx=${e.destroyFieldCursor + 1}, 实得 ${fieldIdx}）@${site}`,
      );
    }
    const steps = e.destroySteps ?? [];
    let stepFn: () => void;
    if (steps.length === 0) {
      if (fieldIdx !== 1) {
        this.assertion(`K7-D1：S2_1_DropField 空字段表项 ${idx} 仅允许 fieldIdx=1，实得 ${fieldIdx} @${site}`);
      }
      stepFn = () => {};
    } else {
      if (fieldIdx > steps.length) {
        this.assertion(`K7-D1：S2_1_DropField 字段下标越界（idx=${idx}, fieldIdx=${fieldIdx}/${steps.length}）@${site}`);
      }
      stepFn = steps[fieldIdx - 1]!;
    }
    try {
      stepFn();
      if (opts?.injectFault === true) {
        throw new Fault("INJECTED_HANDLE_DROP_FAULT", `第 2.1 步句柄析构注入可恢复故障（idx=${idx}, field=${fieldIdx}）`, site);
      }
    } catch (err) {
      const rec = recordTeardownFault(this.gcHost, this.gcDomain, err, site, (code, s) => this.emitTeardownDiag(code, s));
      e.destroyFieldCursor = fieldIdx;
      cursor.itemCursor = idx;
      cursor.fieldCursor = fieldIdx + 1;
      return { outcome: rec.outcome, fault: rec.fault };
    }
    e.destroyFieldCursor = fieldIdx;
    cursor.itemCursor = idx;
    cursor.fieldCursor = fieldIdx + 1;
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S2_1_CommitItem（释放 cell 与 hobj，表项归 Free/Retired，推进 itemCursor） */
  domainTeardownS2_1CommitItem(idx: number, site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S2_1" || this.htab.state !== "Destroying") {
      this.assertion(`K7-D1：S2_1_CommitItem 非法状态（phase=${cursor.phase}, htab=${this.htab.state}）@${site}`);
    }
    const e = this.htab.entries[idx];
    if (e === undefined || e.state !== "DestroyingItem") {
      this.assertion(`K7-D1：S2_1_CommitItem 表项 ${idx} 非 DestroyingItem（实得 ${e?.state ?? "missing"}）@${site}`);
    }
    const expectedMin = e.destroySteps?.length ?? 0;
    if (e.destroyFieldCursor < expectedMin) {
      this.assertion(`K7-D1：S2_1_CommitItem 尚有未执行字段（idx=${idx}, 已执行 ${e.destroyFieldCursor}/${expectedMin}）@${site}`);
    }
    this.commitHandleEntry(e, idx, site);
    cursor.itemCursor = idx + 1;
    cursor.fieldCursor = 0;
    return { outcome: "OK", committed: true };
  }

  /** K7 驱动原语：S2_1_FinishToDrained（表置 Drained 保留表头至第 7 步；cyclic → S2_2，rc_only/forbid 跳过 S2_2 → S2_3） */
  domainTeardownS2_1FinishToDrained(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S2_1" || this.htab.state !== "Destroying") {
      this.assertion(`K7-D5：S2_1_FinishToDrained 非法状态（phase=${cursor.phase}, htab=${this.htab.state}）@${site}`);
    }
    if (this.htab.pending.size !== 0) {
      this.assertion(`K7-D5：S2_1_FinishToDrained 时工作集仍有 ${this.htab.pending.size} 个未处理表项 @${site}`);
    }
    this.htab.state = "Drained";
    // K7-D11：仅 cyclic 执行第 2.2 步封闭前后备追踪；rc_only（Debug/Release）与 forbid 跳过第 2.2 步直接进第 2.3 步
    if (this.gcDomain.gcPolicy === "cyclic") {
      cursor.phase = "S2_2";
      cursor.subStep = "Mark";
      cursor.itemCursor = 0;
      cursor.fieldCursor = 0;
    } else {
      cursor.phase = "S2_3";
      cursor.subStep = "None";
      cursor.itemCursor = this.tlsSlots.length;
      cursor.fieldCursor = 0;
    }
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S2_2_MarkAndFreeze（仅 cyclic 允许；复用唯一 gcSweepBegin 标记 RetainedHandleRoots ∪ ActiveTlsRoots） */
  domainTeardownS2_2MarkAndFreeze(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (this.gcDomain.gcPolicy !== "cyclic") {
      this.assertion(`K7-D11：gcPolicy=${this.gcDomain.gcPolicy} 禁止执行第 2.2 步封闭前后备追踪 @${site}`);
    }
    if (cursor.phase !== "S2_2" || cursor.subStep !== "Mark") {
      this.assertion(`K7-D2：S2_2_MarkAndFreeze 非法状态（phase=${cursor.phase}, subStep=${cursor.subStep}）@${site}`);
    }
    cursor.step22Ran = true;
    const st = gcSweepBegin(this.gcHost, this.gcDomain, site, {
      initialFaultCount: cursor.faultCount,
    });
    cursor.subStep = st.subStep === "WeakInval" ? "WeakInval" : "Reset";
    cursor.itemCursor = 0;
    cursor.fieldCursor = 0;
    return { outcome: "OK" };
  }

  /** K7 驱动原语：Sweep_InvalidateWeak（S2.2 / S5 共用） */
  domainTeardownSweepInvalidateWeak(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if ((cursor.phase !== "S2_2" && cursor.phase !== "S5") || cursor.subStep !== "WeakInval") {
      this.assertion(`K7-D7：Sweep_InvalidateWeak 非法状态（phase=${cursor.phase}, subStep=${cursor.subStep}）@${site}`);
    }
    sweepInvalidateWeak(this.gcHost, this.gcDomain, site);
    cursor.subStep = "Detach";
    cursor.itemCursor = 0;
    cursor.fieldCursor = 0;
    return { outcome: "OK" };
  }

  /** 同步 S2.7-1 清扫单步结果回 DomainTeardownCursor（K7-D4） */
  private syncCursorFromSweepStep(res: GcSweepStepResult, site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    const st = this.gcDomain.sweepState;
    if (st !== null) {
      cursor.faultCount = st.faultCount;
      if (st.firstFault !== null && cursor.firstFault === null) cursor.firstFault = st.firstFault;
      if (cursor.faultCount >= 1) cursor.teardownMode = "FaultTeardown";
      cursor.itemCursor = st.itemCursor;
      cursor.fieldCursor = st.fieldCursor;
      if (st.subStep === "Fatal" || st.fatalFault !== null) {
        const fatal =
          st.fatalFault ??
          new Fault(st.fatalCode !== "NONE" ? st.fatalCode : "FAULT_DURING_TEARDOWN", "清扫致命终止", site);
        commitTeardownFatal(this.gcDomain, fatal, site, (code, s) => this.emitTeardownDiag(code, s));
      }
    }
    return res;
  }

  /** K7 驱动原语：Sweep_DetachEdge(obj > 0, edgeIdx > 0) */
  domainTeardownSweepDetachEdge(
    objId: number,
    edgeIdx: number,
    opts?: { readonly injectFault?: boolean; readonly site?: string },
  ): GcSweepStepResult {
    const site = opts?.site ?? "<sweep_detach_edge>";
    this.lastHandleOpResult = "NONE";
    const res = sweepDetachEdge(this.gcHost, this.gcDomain, objId, edgeIdx, opts);
    return this.syncCursorFromSweepStep(res, site);
  }

  /** K7 驱动原语：Sweep_DetachEdge(obj > 0, edgeIdx = 0) 哨兵 */
  domainTeardownSweepSkipNonWhiteDetach(objId: number, site: string): GcSweepStepResult {
    this.lastHandleOpResult = "NONE";
    const res = sweepSkipNonWhiteDetach(this.gcHost, this.gcDomain, objId, site);
    return this.syncCursorFromSweepStep(res, site);
  }

  /** K7 驱动原语：Sweep_DetachEdge(obj = 0, edgeIdx = 0) 哨兵 */
  domainTeardownSweepFinishDetachPass(site: string): GcSweepStepResult {
    this.lastHandleOpResult = "NONE";
    const res = sweepFinishDetachPass(this.gcHost, this.gcDomain, site);
    this.gcDomain.teardownCursor.subStep = "Teardown";
    return this.syncCursorFromSweepStep(res, site);
  }

  /** K7 驱动原语：Sweep_TeardownField(obj > 0, fieldIdx > 0) */
  domainTeardownSweepTeardownField(
    objId: number,
    fieldIdx: number,
    opts?: { readonly injectFault?: boolean; readonly site?: string },
  ): GcSweepStepResult {
    const site = opts?.site ?? "<sweep_teardown_field>";
    this.lastHandleOpResult = "NONE";
    const res = sweepTeardownField(this.gcHost, this.gcDomain, objId, fieldIdx, opts);
    return this.syncCursorFromSweepStep(res, site);
  }

  /** K7 驱动原语：Sweep_TeardownField(obj > 0, fieldIdx = 0) 哨兵 */
  domainTeardownSweepSkipNonWhiteTeardown(objId: number, site: string): GcSweepStepResult {
    this.lastHandleOpResult = "NONE";
    const res = sweepSkipNonWhiteTeardown(this.gcHost, this.gcDomain, objId, site);
    return this.syncCursorFromSweepStep(res, site);
  }

  /** K7 驱动原语：Sweep_TeardownField(obj = 0, fieldIdx = 0) 哨兵 */
  domainTeardownSweepFinishTeardownPass(site: string): GcSweepStepResult {
    this.lastHandleOpResult = "NONE";
    const res = sweepFinishTeardownPass(this.gcHost, this.gcDomain, site);
    this.gcDomain.teardownCursor.subStep = "Reset";
    return this.syncCursorFromSweepStep(res, site);
  }

  /** K7 驱动原语：Sweep_ResetFlags（复位 MARKED 与 inFinalizer，S2_2 → S2_3，S5 → S6） */
  domainTeardownSweepResetFlags(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if ((cursor.phase !== "S2_2" && cursor.phase !== "S5") || cursor.subStep !== "Reset") {
      this.assertion(`K7-D8：Sweep_ResetFlags 非法状态（phase=${cursor.phase}, subStep=${cursor.subStep}）@${site}`);
    }
    sweepResetFlags(this.gcHost, this.gcDomain, site);
    cursor.subStep = "None";
    cursor.fieldCursor = 0;
    if (cursor.phase === "S2_2") {
      cursor.phase = "S2_3";
      cursor.itemCursor = this.tlsSlots.length;
    } else {
      cursor.phase = "S6";
      cursor.itemCursor = 0;
    }
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S2_3_SealAndDropTls（逆初始化序先封闭再释放 gc 边再跑钩子；首次故障续做，二次故障停在 Sealed 并升格） */
  domainTeardownS2_3DropTls(
    tlsId: number,
    opts?: { readonly injectFault?: boolean; readonly site?: string },
  ): GcSweepStepResult {
    const site = opts?.site ?? "<s2_3_drop_tls>";
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S2_3") {
      this.assertion(`K7-D1：S2_3_SealAndDropTls 期望 phase=S2_3，实得 ${cursor.phase} @${site}`);
    }
    const slot = this.tlsSlots.find((s) => s.id === tlsId);
    if (slot === undefined || slot.state !== "Live") {
      this.assertion(`K7-D1：S2_3_SealAndDropTls 目标 tls#${tlsId} 非 Live（实得 ${slot?.state ?? "missing"}）@${site}`);
    }
    // 先封闭再析构（next/03 §12 #2.3）
    slot.state = "Sealed";
    if (slot.compRoot !== null && !slot.compRoot.unlinked) {
      gcCompUnlink(this.gcDomain, slot.compRoot, site);
      slot.compRoot = null;
    }
    if (slot.cell !== null && slot.cell.state === "alive") {
      const val = slot.cell.value;
      slot.cell.state = "moved";
      slot.cell.dead = true;
      slot.cell.gen++;
      if (val !== null && typeof val === "object" && "k" in val && val.k === "gc") {
        gcRelease(this.gcHost, val as GcRefV, site);
      }
    }
    try {
      if (slot.hook !== undefined) {
        this.userDropHookCallsCount++;
        slot.hook();
      }
      if (opts?.injectFault === true) {
        throw new Fault("INJECTED_TLS_DROP_FAULT", `第 2.3 步 @tls#${tlsId} 析构注入可恢复故障`, site);
      }
    } catch (err) {
      const rec = recordTeardownFault(this.gcHost, this.gcDomain, err, site, (code, s) => this.emitTeardownDiag(code, s));
      if (this.teardownPhase() === "Fatal") {
        // K7-D4：二次故障保持 Sealed（未提交 Destroyed）并立即中止
        return { outcome: rec.outcome, fault: rec.fault };
      }
      // 首次故障：完成当前项提交 Destroyed 并推进到下一项 / S3
      slot.state = "Destroyed";
      slot.destroys++;
      const remaining = this.tlsSlots.filter((s) => s.state === "Live");
      if (remaining.length === 0) {
        cursor.phase = "S3";
        cursor.itemCursor = 0;
      } else {
        cursor.itemCursor = Math.max(...remaining.map((s) => s.id));
      }
      return { outcome: rec.outcome, fault: rec.fault };
    }
    slot.state = "Destroyed";
    slot.destroys++;
    const remaining = this.tlsSlots.filter((s) => s.state === "Live");
    if (remaining.length === 0) {
      cursor.phase = "S3";
      cursor.itemCursor = 0;
    } else {
      cursor.itemCursor = Math.max(...remaining.map((s) => s.id));
    }
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S3_UnregisterRoots（撤销全部普通根，有防御保留句柄时保留 handle_table 复合根，K7-D9 / K7-D10） */
  domainTeardownS3UnregisterRoots(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S3") {
      this.assertion(`K7-D9：S3_UnregisterRoots 期望 phase=S3，实得 ${cursor.phase} @${site}`);
    }
    const hookBefore = this.userDropHookCallsCount;
    this.gcDomain.shadowTop = null;
    const retainHandleRoot = this.hasRetainedHandles();
    const toUnlink: JnGcCompositeRoot[] = [];
    for (let r = this.gcDomain.compositeRootsHead; r !== null; r = r.next) {
      if (r.hostKind === "handle_table" && retainHandleRoot) continue;
      toUnlink.push(r);
    }
    for (const r of toUnlink) {
      // 不传 gcHost，避免在域结束批量摘根时污染既有 golden_stream v1 夹具
      gcCompUnlink(this.gcDomain, r, site);
      if (r.hostKind !== "handle_table") {
        const cell = r.target as Cell;
        if (cell.gcCompRoot === r) cell.gcCompRoot = null;
      }
    }
    this.assertNoUserCodeInStep("第 3 步(S3_UnregisterRoots)", hookBefore, site);
    cursor.phase = "S4";
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S4_SealDomain（不可逆封闭域入口，K7-D10） */
  domainTeardownS4SealDomain(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S4") {
      this.assertion(`K7-D10：S4_SealDomain 期望 phase=S4，实得 ${cursor.phase} @${site}`);
    }
    const hookBefore = this.userDropHookCallsCount;
    this.gcDomain.sealed = true;
    this.assertNoUserCodeInStep("第 4 步(S4_SealDomain)", hookBefore, site);
    cursor.phase = "S5";
    cursor.subStep = "None";
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S5_Dispatch（按 cyclic / rc_only Debug / rc_only Release 三分流，K7-D3 / K7-D11） */
  domainTeardownS5Dispatch(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S5" || cursor.subStep !== "None") {
      this.assertion(`K7-D11：S5_Dispatch 非法状态（phase=${cursor.phase}, subStep=${cursor.subStep}）@${site}`);
    }
    // 1) rc_only Release 模拟（仅测试入口，绝不进 CLI）：严格空操作，零标记、零诊断、零拆边、零 teardown
    if (this.gcDomain.gcPolicy === "rc_only" && this.gcDomain.rcOnlyReleaseSimForTest) {
      cursor.hadResidualAtS5 = this.gcDomain.liveObjs.size > 0;
      cursor.phase = "S6";
      cursor.subStep = "None";
      return { outcome: "OK" };
    }
    // 2) 无残余活对象：直接进第 6 步（零清扫开销）
    if (this.gcDomain.liveObjs.size === 0) {
      cursor.hadResidualAtS5 = false;
      cursor.phase = "S6";
      cursor.subStep = "None";
      return { outcome: "OK" };
    }
    // 3) cyclic / rc_only Debug：复用唯一 gcSweepBegin，仅以防御保留句柄为根标记 M，冻结白集合 W
    const st = gcSweepBegin(this.gcHost, this.gcDomain, site, {
      initialFaultCount: cursor.faultCount,
      retainedOnlyHandleRoots: true,
    });
    if (st.whiteList.length === 0) {
      cursor.hadResidualAtS5 = false;
      sweepResetFlags(this.gcHost, this.gcDomain, site);
      cursor.phase = "S6";
      cursor.subStep = "None";
      return { outcome: "OK" };
    }
    cursor.hadResidualAtS5 = true;
    if (this.gcDomain.gcPolicy === "rc_only") {
      // K7-D11 / FC-S272-1：rc_only Debug 在排除保留闭包 M 后的残余子图上跑 Tarjan SCC，先报 GC_CYCLE_LEAK_DETECTED、再拆边清扫
      const cycles: RcOnlyCycleComponent[] = detectRcOnlyResidualCycles(this.gcHost, this.gcDomain, st.whiteList, site);
      cursor.cycleLeakDetected = true;
      if (cycles.length > 0) {
        for (const comp of cycles) {
          this.emitTeardownDiag("GC_CYCLE_LEAK_DETECTED", comp.sites[0] ?? site, {
            kind: "GC_CYCLE_LEAK_DETECTED",
            idx: -1,
            gen: 0,
            site: comp.sites[0] ?? site,
            lockSites: [],
            objCount: comp.objIds.length,
            cycleSites: comp.sites,
            cycleTypes: comp.typeNames,
          });
        }
      } else {
        // 兜底：W 非空但无闭合环边时仍至少发 1 条诊断确保零漏报
        const sites = st.whiteList.map((o) => o.site);
        const types = st.whiteList.map((o) => o.typeName);
        this.emitTeardownDiag("GC_CYCLE_LEAK_DETECTED", sites[0] ?? site, {
          kind: "GC_CYCLE_LEAK_DETECTED",
          idx: -1,
          gen: 0,
          site: sites[0] ?? site,
          lockSites: [],
          objCount: st.whiteList.length,
          cycleSites: sites,
          cycleTypes: types,
        });
      }
    }
    cursor.subStep = "WeakInval";
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S6_DrainPendingFree（排空 pending_free 物理归还尸体，K7-D9 / K7-D10） */
  domainTeardownS6DrainPendingFree(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S6") {
      this.assertion(`K7-D9：S6_DrainPendingFree 期望 phase=S6，实得 ${cursor.phase} @${site}`);
    }
    const hookBefore = this.userDropHookCallsCount;
    for (const o of this.gcDomain.pendingFree) {
      cursor.freedObjIds.add(o.id);
    }
    this.gcDomain.pendingFree.length = 0;
    this.assertNoUserCodeInStep("第 6 步(S6_DrainPendingFree)", hookBefore, site);
    cursor.phase = "S7";
    return { outcome: "OK" };
  }

  /** K7 驱动原语：S7_ReleaseMetadata（释放工作栈/弱表/句柄表头/arena 表；有防御保留时按可达性分流保留，K7-D9 / K7-D10） */
  domainTeardownS7ReleaseMetadata(site: string): GcSweepStepResult {
    const cursor = this.gcDomain.teardownCursor;
    this.lastHandleOpResult = "NONE";
    if (cursor.phase !== "S7") {
      this.assertion(`K7-D9：S7_ReleaseMetadata 期望 phase=S7，实得 ${cursor.phase} @${site}`);
    }
    const hookBefore = this.userDropHookCallsCount;
    const hasRetained = this.hasRetainedHandles();
    const retReachesArena = hasRetained && this.retainedClosureReachesArena();
    this.htab.state = hasRetained ? "MetadataRetained" : "MetadataReleased";
    this.atab.finishDomainMetadata(retReachesArena);

    const anyLiveGc = [...this.gcDomain.liveObjs].some((o) => (o.flags & JN_GC_FLAG_DEAD) === 0);
    cursor.claimedFullCleanup = !hasRetained && !anyLiveGc;

    // 清空工作栈、访问侧表与弱表元数据；无保留时连同全部弱表项置空，并封闭域
    this.gcDomain.markStack.length = 0;
    this.gcDomain.accessTable.clear();
    this.gcDomain.activeGuards.length = 0;
    this.gcDomain.destroyQueue.length = 0;
    if (!hasRetained) {
      for (const we of this.gcDomain.weakTable.entries) we.obj = null;
      this.gcDomain.weakTable.free.length = 0;
    } else {
      for (const we of this.gcDomain.weakTable.entries) {
        if (we.obj !== null && (we.obj.flags & JN_GC_FLAG_DEAD) !== 0) we.obj = null;
      }
    }
    this.gcDomain.inFinalizer = false;
    this.gcDomain.teardownFaulting = false;
    this.gcDomain.inFlightTeardownFault = null;
    this.gcDomain.closed = true;

    this.assertNoUserCodeInStep("第 7 步(S7_ReleaseMetadata)", hookBefore, site);
    cursor.phase = "Done";
    cursor.subStep = "None";
    return { outcome: "OK" };
  }

  /** K7 驱动原语：ProbeHandleOp（真实调用 handleGet 观测 Destroying / Drained 表头安全与 Invalid，K7-D6） */
  domainTeardownProbeHandleOp(h: HandleV, site: string): GcSweepStepResult {
    const res = this.handleGet(h, h, false, site) as ResV;
    if (res.ok) {
      // 若取到 guard 立即释放以免泄漏
      this.dropValue(res.v, site);
      this.lastHandleOpResult = "OK";
      return { outcome: "OK" };
    }
    this.lastHandleOpResult = "Invalid";
    return { outcome: "HANDLE_ERROR_INVALID" };
  }

  /** S2.7-2 K7 测试观测入口：返回与 formal/vectors/gc_teardown_k7_vectors.json 对齐的完整状态快照 */
  getDomainTeardownObservationForTest(
    handleCount: number,
    gcObjIds: readonly number[],
  ): {
    readonly phase: DomainTeardownPhase;
    readonly handleTableState: string;
    readonly arenaTableMeta: string;
    readonly domainSealed: boolean;
    readonly inFinalizer: boolean;
    readonly faultCount: number;
    readonly fatalCode: string;
    readonly claimedFullCleanup: boolean;
    readonly diagnostics: readonly string[];
    readonly handleStates: Record<string, string>;
    readonly handleDestroyCounts: Record<string, number>;
    readonly handleGenBumps: Record<string, number>;
    readonly gcAlive: number[];
    readonly gcCommitted: number[];
    readonly gcDead: number[];
    readonly gcMarked: number[];
    readonly gcLiveRc: Record<string, number>;
    readonly gcTeardownCounts: Record<string, number>;
    readonly liveEdgeReleaseCounts: Record<string, number>;
    readonly handleOpResult: "NONE" | "OK" | "Invalid";
  } {
    const cursor = this.gcDomain.teardownCursor;
    const handleStates: Record<string, string> = {};
    const handleDestroyCounts: Record<string, number> = {};
    const handleGenBumps: Record<string, number> = {};
    for (let i = 0; i < handleCount; i++) {
      const e = this.htab.entries[i];
      const key = String(i + 1);
      if (e === undefined) {
        handleStates[key] = "Released";
        handleDestroyCounts[key] = 0;
        handleGenBumps[key] = 0;
      } else {
        handleStates[key] = e.state === "Free" || e.state === "Retired" ? "Released" : e.state;
        handleDestroyCounts[key] = e.destroys;
        handleGenBumps[key] = e.genBumps;
      }
    }
    const whiteSet = this.gcDomain.sweepState?.whiteSet ?? null;
    const gcAlive: number[] = [];
    const gcCommitted: number[] = [];
    const gcDead: number[] = [];
    const gcMarked: number[] = [];
    const gcLiveRc: Record<string, number> = {};
    const gcTeardownCounts: Record<string, number> = {};
    const objById = new Map<number, GcObj>();
    for (const o of this.gcDomain.allObjs) objById.set(o.id, o);
    for (const id of gcObjIds) {
      const o = objById.get(id);
      const isCommitted = cursor.committedObjIds.has(id);
      if (isCommitted) gcCommitted.push(id);
      else gcAlive.push(id);
      gcTeardownCounts[String(id)] = cursor.teardownCountsByObjId.get(id) ?? 0;
      if (o !== undefined) {
        if ((o.flags & JN_GC_FLAG_DEAD) !== 0) gcDead.push(id);
        if ((o.flags & JN_GC_FLAG_MARKED) !== 0) gcMarked.push(id);
        if (!isCommitted && (o.flags & JN_GC_FLAG_DEAD) === 0 && (whiteSet === null || !whiteSet.has(o))) {
          gcLiveRc[String(id)] = o.rc;
        }
      }
    }
    const liveEdgeReleaseCounts: Record<string, number> = {};
    for (const [tid, cnt] of cursor.liveEdgeReleaseCounts) {
      if (cnt > 0) liveEdgeReleaseCounts[String(tid)] = cnt;
    }
    return {
      phase: cursor.phase,
      handleTableState: this.htab.state === "Open" ? "Active" : this.htab.state,
      arenaTableMeta: this.atab.arenaTableMeta,
      domainSealed: this.gcDomain.sealed,
      inFinalizer: this.gcDomain.inFinalizer,
      faultCount: cursor.faultCount,
      fatalCode: cursor.fatalCode,
      claimedFullCleanup: cursor.claimedFullCleanup,
      diagnostics: [...cursor.diagnostics],
      handleStates,
      handleDestroyCounts,
      handleGenBumps,
      gcAlive,
      gcCommitted,
      gcDead,
      gcMarked,
      gcLiveRc,
      gcTeardownCounts,
      liveEdgeReleaseCounts,
      handleOpResult: this.lastHandleOpResult,
    };
  }

  /**
   * 完整同步域结束协议（next/03 §12 第 2～7 步、next/05 §2.2.1、next/02 §11.3 #7）：
   * - U10 前置不满足（leakedGuards > 0 或 residualAccessCount > 0）：不运行用户钩子，干净关域并按 U10 判 fail（核对补充 #6）；
   * - 正常出口且无残留守卫时先执行一次静止安全点审计；
   * - 按序推进第 2.1 → 2.2 → 2.3 → 3 → 4 → 5 → 6 → 7 步（支持首次故障续做与二次故障升格 FAULT_DURING_TEARDOWN）；
   * - 发射黄金事件流 domain_end（不改 v1 schema）。
   */
  endGcDomain(opts?: { readonly initialFault?: Fault; readonly site?: string }): GcDomainEndReport {
    const site = opts?.site ?? "<endGcDomain>";
    const leakedGuards = [...this.gcDomain.activeGuards];
    const residualAccessCount = this.gcDomain.accessTable.size;

    // 核对补充 #6：U10 前置（第 1 步借用计数归零）不满足时不运行用户钩子，直接干净关域并清理元数据
    if (leakedGuards.length > 0 || residualAccessCount > 0) {
      const residual = [...this.gcDomain.liveObjs].filter(
      (o) => (o.flags & JN_GC_FLAG_DEAD) === 0 && (o.rc > 0 || this.teardownPhase() === "Fatal"),
    );
      closeGcDomain(this.gcDomain);
      this.htab.state = "MetadataReleased";
      this.atab.finishDomainMetadata(false);
      this.goldenRecorder.record({
        kind: "domain_end",
        residualCount: residual.length,
        leakedGuardCount: leakedGuards.length,
        outcome: "fail",
      });
      return {
        residual,
        leakedGuards,
        residualAccessCount,
        terminalPhase: "Done",
        fatalCode: "NONE",
        fatalFault: null,
        firstFault: opts?.initialFault ?? null,
        claimedFullCleanup: false,
        cycleLeakDetected: false,
        diagnostics: [],
      };
    }

    // 正常出口（非故障拆除）：静止安全点审计（与既有黄金事件流 01～04 保持逐字一致）
    if (
      opts?.initialFault === undefined &&
      isQuiescentSafepoint(this.gcDomain) &&
      (this.gcDomain.auditMode !== "off" || this.gcDomain.truthCheckOnly) &&
      this.gcDomain.allObjs.length > 0
    ) {
      runGcSafepointAudit(this.gcHost, this.auditView, "<endGcDomain>");
    }

    const cursor = this.gcDomain.teardownCursor;
    if (opts?.initialFault !== undefined && cursor.faultCount === 0) {
      cursor.faultCount = 1;
      cursor.firstFault = opts.initialFault;
      cursor.teardownMode = "FaultTeardown";
      this.markInFlightTeardownFault(opts.initialFault);
    }

    // 第 2.1 步：句柄表 Destroying → Drained（表头保留至第 7 步）
    if (this.teardownPhase() === "Idle") {
      if (this.htab.state === "Open") {
        this.domainTeardownEnterS2_1(site);
        const totalEntries = this.htab.entries.length;
        for (let idx = 0; idx < totalEntries && this.teardownPhase() === "S2_1"; idx++) {
          if (!this.htab.pending.has(idx)) continue;
          this.domainTeardownS2_1StartItem(idx, site);
          if (this.teardownPhase() !== "S2_1") break;
          const e = this.htab.entries[idx];
          if (e !== undefined && e.state === "DestroyingItem") {
            const count = Math.max(1, e.destroySteps?.length ?? 0);
            for (let f = 1; f <= count && this.teardownPhase() === "S2_1"; f++) {
              this.domainTeardownS2_1DropField(idx, f, { site });
            }
            if (this.teardownPhase() === "S2_1") {
              this.domainTeardownS2_1CommitItem(idx, site);
            }
          }
        }
        if (this.teardownPhase() === "S2_1") {
          this.domainTeardownS2_1FinishToDrained(site);
        }
      } else {
        // 句柄表已被显式 destroyHandleTable 排空（如 jrt_tests）：直接衔接后续阶段
        cursor.phase = this.gcDomain.gcPolicy === "cyclic" ? "S2_2" : "S2_3";
        cursor.subStep = cursor.phase === "S2_2" ? "Mark" : "None";
      }
    }

    // 第 2.2 步：cyclic 封闭前后备追踪（仅本域分配过 gc 且有活对象时执行；rc_only 跳过）
    if (this.teardownPhase() === "S2_2") {
      if (this.gcDomain.allocCount > 0 && this.gcDomain.liveObjs.size > 0) {
        this.domainTeardownS2_2MarkAndFreeze(site);
        runDomainSweepToReset(this.gcHost, this.gcDomain, site, (code, s) => this.emitTeardownDiag(code, s));
        if (this.teardownPhase() === "S2_2") {
          cursor.phase = "S2_3";
          cursor.subStep = "None";
          cursor.itemCursor = this.tlsSlots.length;
        }
      } else {
        cursor.phase = "S2_3";
        cursor.subStep = "None";
        cursor.itemCursor = this.tlsSlots.length;
      }
    }

    // 第 2.3 步：@tls static 逆初始化序封闭并析构（常规 .jn 程序为空）
    if (this.teardownPhase() === "S2_3") {
      const liveTlsIds = this.tlsSlots
        .filter((s) => s.state === "Live")
        .map((s) => s.id)
        .sort((a, b) => b - a);
      if (liveTlsIds.length === 0) {
        cursor.phase = "S3";
      } else {
        for (const id of liveTlsIds) {
          if (this.teardownPhase() !== "S2_3") break;
          this.domainTeardownS2_3DropTls(id, { site });
        }
      }
    }

    // 第 3 步：撤销根登记（保留防御保留句柄复合根）
    if (this.teardownPhase() === "S3") {
      this.domainTeardownS3UnregisterRoots(site);
    }

    // 第 4 步：不可逆封闭域入口
    if (this.teardownPhase() === "S4") {
      this.domainTeardownS4SealDomain(site);
    }

    // 第 5 步：最终清扫（按 gc_policy 分流）
    if (this.teardownPhase() === "S5") {
      this.domainTeardownS5Dispatch(site);
      if (this.teardownPhase() === "S5" && cursor.subStep === "WeakInval") {
        runDomainSweepToReset(this.gcHost, this.gcDomain, site, (code, s) => this.emitTeardownDiag(code, s));
        if (this.teardownPhase() === "S5") {
          cursor.phase = "S6";
          cursor.subStep = "None";
        }
      }
    }

    // 第 6 步：排空 pending_free
    if (this.teardownPhase() === "S6") {
      this.domainTeardownS6DrainPendingFree(site);
    }

    // 第 7 步：清空元数据
    if (this.teardownPhase() === "S7") {
      this.domainTeardownS7ReleaseMetadata(site);
    }

    // Fatal 终态兜底关闭域，防跨 test 状态泄漏
    if (this.teardownPhase() === "Fatal" && !this.gcDomain.closed) {
      closeGcDomain(this.gcDomain);
    }

    const residual = [...this.gcDomain.liveObjs].filter(
      (o) => (o.flags & JN_GC_FLAG_DEAD) === 0 && (o.rc > 0 || this.teardownPhase() === "Fatal"),
    );
    const outcome =
      cursor.fatalFault !== null || cursor.firstFault !== null
        ? "fault"
        : leakedGuards.length > 0 || residualAccessCount > 0 || (this.strictGcCycles && cursor.cycleLeakDetected)
          ? "fail"
          : "pass";
    this.goldenRecorder.record({
      kind: "domain_end",
      residualCount: residual.length,
      leakedGuardCount: leakedGuards.length,
      outcome,
    });

    return {
      residual,
      leakedGuards,
      residualAccessCount,
      terminalPhase: cursor.phase,
      fatalCode: cursor.fatalCode,
      fatalFault: cursor.fatalFault,
      firstFault: cursor.firstFault,
      claimedFullCleanup: cursor.claimedFullCleanup,
      cycleLeakDetected: cursor.cycleLeakDetected,
      diagnostics: [...cursor.diagnostics],
    };
  }

  /** S2.6：登记运行期 GC 类型描述符（同步写入 Runtime 持久表与当前域 typeTable） */
  defineGcType(idx: number, desc: RuntimeGcTypeDesc): void {
    defineGcType(this.gcDomain, idx, desc);
    this.gcTypeTable[idx] = this.gcDomain.typeTable[idx]!;
  }

  /** S2.6 / D352：压入新影子帧；bindToScope=true 时绑定到当前根作用域，由 exit()/discardScopesAndTempsTo 唯一弹出 */
  gcShadowPush(
    fnName: string,
    count: number,
    slotNames: readonly string[],
    site: string,
    slotKinds?: readonly string[],
    bindToScope = false,
  ): JnGcShadowFrame {
    const frame = gcShadowPush(this.gcHost, this.gcDomain, fnName, count, slotNames, site, slotKinds);
    if (bindToScope) {
      const top = this.scopes[this.scopes.length - 1];
      if (top === undefined) this.assertion(`gcShadowPush(bindToScope) 前须 enter @${site}`);
      top.shadowFrame = frame;
    }
    return frame;
  }

  /** D352 / D353：将返回中复合根挂到函数根作用域，正常退出时在 stackRestore 后、gcShadowPop 前摘链以守恒黄金事件流 */
  bindScopeRetCompRoot(node: JnGcCompositeRoot | null, scopeDepth: number): void {
    const s = this.scopes[scopeDepth];
    if (s !== undefined) s.retCompRoot = node;
  }

  /** S2.6：写入或清零影子槽 */
  gcShadowSet(frame: JnGcShadowFrame, slotIdx: number, val: Value | GcObj, site: string): void {
    gcShadowSet(this.gcHost, frame, slotIdx, val, site);
  }

  /** S2.6：绑定影子槽对应的 jrt 侧 Cell（供悬根判据 ③ 核对死槽与 mut 覆写同步） */
  gcShadowBindCell(frame: JnGcShadowFrame, slotIdx: number, cell: Cell | null, site: string): void {
    gcShadowBindCell(this.gcHost, frame, slotIdx, cell, site);
    if (cell !== null) {
      (cell.gcShadowBindings ??= []).push({ frame, slotIdx });
    }
  }

  /** S2.6：弹出当前栈顶影子帧 */
  gcShadowPop(frame: JnGcShadowFrame, site: string): void {
    gcShadowPop(this.gcHost, this.gcDomain, frame, site);
  }

  /** S2.6：挂接栈复合根到双向链表（O(1)） */
  gcCompLink(
    cell: Cell,
    typeIdx: number,
    hostKind: Exclude<CompositeRootHostKind, "handle_table">,
    hostName: string,
    site: string,
    typeDicts?: readonly Value[],
  ): JnGcCompositeRoot {
    const node = gcCompLink(this.gcDomain, cell, typeIdx, hostKind, hostName, site, this.gcHost, typeDicts);
    cell.gcCompRoot = node;
    return node;
  }

  /** S2.6：从双向链表摘除复合根（O(1)，幂等） */
  gcCompUnlink(node: JnGcCompositeRoot, site: string): void {
    gcCompUnlink(this.gcDomain, node, site, this.gcHost);
    if (node.hostKind !== "handle_table") {
      const cell = node.target as Cell;
      if (cell.gcCompRoot === node) cell.gcCompRoot = null;
    }
  }

  /** S2.6（机制 3）：返回中值双轨保活——压入 jrt 唯一在途登记栈 inFlightOwners */
  pushReturnTransit(v: Value, site: string): void {
    this.inFlightOwners.push({ kind: "value", value: v, tag: "return_transit", site });
  }

  /** S2.6（机制 3）：返回中值退栈——从 inFlightOwners 弹出并归还 */
  popReturnTransit(site: string): Value {
    const top = this.inFlightOwners.pop();
    if (top === undefined || top.kind !== "value" || top.tag !== "return_transit") {
      this.assertion(`popReturnTransit 栈顶不匹配（got ${top?.kind ?? "empty"}/${top?.tag ?? ""}）@${site}`);
    }
    return top.value;
  }

  /**
   * 返回或错误传播路径（emitReturnCode / emitFnExitUnwind）在 ensures / unwindTo 抛异常时的统一清理入口（D352 / D353 / FC-3）：
   * - 仅可恢复 Fault 析构未交出的返回值/错误值 v（直返 gc 先清 __ret_slot 防悬根，复合返值保持 retCompNode 至 dropValue 结束）；
   * - 期间触发二次可恢复故障立即按 core/04 §7.6 升格 FAULT_DURING_TEARDOWN；
   * - 致命故障或非 Fault 绝不运行用户钩子，仅摘除 retCompNode 与弹出 returnTransit 后原样重抛。
   */
  abortReturnOnFault(
    err: unknown,
    v: Value,
    hasTransit: boolean,
    retCompNode: JnGcCompositeRoot | null,
    sf: JnGcShadowFrame | null,
    retSlotIdx: number,
    site: string,
  ): never {
    let outErr: unknown = err;
    this.exclTeardownDepth++;
    try {
      if (err instanceof Fault && !JN_GC_FATAL_FAULT_CODES.has(err.fault)) {
        if (this.isSecondRecoverableTeardownFault(err, null)) {
          outErr = new Fault(
            "FAULT_DURING_TEARDOWN",
            `返回退栈期间再次触发可恢复故障（原故障 ${err.fault}）：${err.message}`,
            site,
          );
        } else {
          this.markInFlightTeardownFault(err);
          if (sf !== null && retSlotIdx >= 0 && !sf.popped) {
            gcShadowSet(this.gcHost, sf, retSlotIdx, null, site);
          }
          try {
            this.dropValue(v, site, hasTransit);
          } catch (dropErr) {
            if (
              dropErr instanceof Fault &&
              !JN_GC_FATAL_FAULT_CODES.has(dropErr.fault) &&
              this.isSecondRecoverableTeardownFault(dropErr, err)
            ) {
              outErr = new Fault(
                "FAULT_DURING_TEARDOWN",
                `返回失败清理返回值期间再次触发可恢复故障（原故障 ${dropErr.fault}）：${dropErr.message}`,
                site,
              );
            } else {
              outErr = dropErr;
            }
          }
        }
      }
    } finally {
      this.releaseExclTagsInValue(v);
      this.exclTeardownDepth--;
      if (retCompNode !== null && !retCompNode.unlinked) {
        this.gcCompUnlink(retCompNode, site);
      }
      if (sf !== null && retSlotIdx >= 0 && !sf.popped) {
        gcShadowSet(this.gcHost, sf, retSlotIdx, null, site);
      }
      if (hasTransit) {
        this.popReturnTransit(site);
      }
    }
    throw outErr;
  }

  /** 错误传播 / raise / requires else 退出作用域并防漏在途错误值（复用 abortReturnOnFault，零生成期额外 catch） */
  unwindToWithHeld(depth: number, heldVal: Value, site: string): void {
    try {
      this.unwindTo(depth, site);
    } catch (err) {
      this.abortReturnOnFault(err, heldVal, false, null, null, -1, site);
    }
  }

  /** S2.6：显式在当前点触发完整四项独立审计（不依赖抽样） */
  gcAuditNow(site: string, filter?: GcTraceFilter): void {
    runGcSafepointAudit(this.gcHost, this.auditView, site, filter);
  }

  /** S2.6：B2 24 向量只读快照评估（先跑 FC-17 守恒前置校验，再计算全部向量断言字段） */
  gcAuditSnapshot(site: string, filter?: GcTraceFilter): GcAuditVectorSnapshot {
    return runGcAuditSnapshot(this.gcHost, this.auditView, site, filter);
  }

  /** S2.7-1 测试专用入口：在静止点显式触发一轮后备追踪两遍清扫（绝不暴露给 .jn，next/03 §13.4） */
  gcCollectNowForTest(site: string, filter?: GcTraceFilter): GcCollectResult {
    return gcCollectCycles(this.gcHost, this.gcDomain, site, filter !== undefined ? { traceFilter: filter } : undefined);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语包装：标记并冻结白集合 W（不置 DEAD，G-48） */
  gcSweepBegin(
    site: string,
    opts?: { readonly traceFilter?: GcTraceFilter; readonly initialFaultCount?: number; readonly allowInFinalizer?: boolean },
  ): GcSweepState {
    return gcSweepBegin(this.gcHost, this.gcDomain, site, opts);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语包装：失效 W 全部弱项 */
  sweepInvalidateWeak(site?: string): void {
    sweepInvalidateWeak(this.gcHost, this.gcDomain, site);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语 1：拆解白对象 objId 第 edgeIdx 条强出边 */
  sweepDetachEdge(
    objId: number,
    edgeIdx: number,
    opts?: { readonly injectFault?: boolean; readonly site?: string },
  ): GcSweepStepResult {
    return sweepDetachEdge(this.gcHost, this.gcDomain, objId, edgeIdx, opts);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语 2：拆边遍跳过非白对象 */
  sweepSkipNonWhiteDetach(objId: number, site?: string): GcSweepStepResult {
    return sweepSkipNonWhiteDetach(this.gcHost, this.gcDomain, objId, site);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语 3：结束拆边遍切入原生 teardown 遍 */
  sweepFinishDetachPass(site?: string): GcSweepStepResult {
    return sweepFinishDetachPass(this.gcHost, this.gcDomain, site);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语 4：执行白对象 objId 第 fieldIdx 个原生 teardown 字段（末字段提交置 DEAD） */
  sweepTeardownField(
    objId: number,
    fieldIdx: number,
    opts?: { readonly injectFault?: boolean; readonly site?: string },
  ): GcSweepStepResult {
    return sweepTeardownField(this.gcHost, this.gcDomain, objId, fieldIdx, opts);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语 5：原生 teardown 遍跳过非白对象 */
  sweepSkipNonWhiteTeardown(objId: number, site?: string): GcSweepStepResult {
    return sweepSkipNonWhiteTeardown(this.gcHost, this.gcDomain, objId, site);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语 6：结束原生 teardown 遍切入 Reset */
  sweepFinishTeardownPass(site?: string): GcSweepStepResult {
    return sweepFinishTeardownPass(this.gcHost, this.gcDomain, site);
  }

  /** S2.7-1 / S2.7-2 K7 驱动原语包装：复位 MARKED 与 inFinalizer */
  sweepResetFlags(site?: string): GcCollectResult {
    return sweepResetFlags(this.gcHost, this.gcDomain, site);
  }

  /** 测试观测入口：返回累计用户 drop 钩子调用次数（供等价探针校验，核对补充 3） */
  getUserDropHookCallsForTest(): number {
    return this.userDropHookCallsCount;
  }

  /** JRT-INV-1 登记处 ⑤ 辅助：将任意在途值压入 inFlightOwners 并在 finally 弹出 */
  private withInFlightValue<T>(v: Value, tag: string, site: string, fn: () => T): T {
    const entry: InFlightOwner = { kind: "value", value: v, tag, site };
    this.inFlightOwners.push(entry);
    try {
      return fn();
    } finally {
      const idx = this.inFlightOwners.lastIndexOf(entry);
      if (idx >= 0) this.inFlightOwners.splice(idx, 1);
    }
  }

  /** S2.6：读取已记录的黄金事件流 v1（goldenStream=false 时为空数组） */
  getGoldenEvents(): readonly GoldenStreamEvent[] {
    return this.goldenRecorder.events;
  }

  /** S2.6：将当前黄金事件流序列化为 UTF-8 NDJSON */
  serializeGoldenStream(header: GoldenStreamHeader): string {
    return serializeGoldenStream(header, this.goldenRecorder.events);
  }

  /** 仅用于 lwrite(path=[]) 写穿调用方宿主槽时，同步刷新宿主槽直绑的影子槽（对齐 C99 *p = next 原地写穿；不碰 assign 与被调方 mut 形参槽） */
  private syncDirectShadowBindings(c: Cell, next: Value, site: string): void {
    if (c.gcShadowBindings === null) return;
    const isGcSlotVal =
      next === null ||
      next === undefined ||
      (typeof next === "object" && "k" in next && (next.k === "gc" || next.k === "gc_guard"));
    if (!isGcSlotVal) return;
    for (const b of c.gcShadowBindings) {
      if (!b.frame.popped && b.frame.boundCells[b.slotIdx] === c) {
        gcShadowSet(this.gcHost, b.frame, b.slotIdx, next, site);
      }
    }
  }

  /** D377：仅由 J.compUnlinkIfMoved 在 gen.ts 显式动态清根点调用（绝不放进 rt.take），同步置空已移交槽的外层影子绑定 */
  gcClearMovedCellRoot(c: Cell, site: string): void {
    if (c.state !== "moved") return;
    this.syncDirectShadowBindings(c, null, site);
  }

  /** 原位摘除 Cell 绑定的影子槽与复合根（供 exit / tend / dropCell / hfn 在 dropValue 之后的 finally 中调用，FC-10） */
  private unlinkCellGcRoot(c: Cell, site: string): void {
    if (c.gcShadowBindings !== null) {
      for (const b of c.gcShadowBindings) {
        if (!b.frame.popped) {
          if (b.frame.boundCells[b.slotIdx] === c) {
            b.frame.slots[b.slotIdx] = null;
            b.frame.boundCells[b.slotIdx] = null;
            this.goldenRecorder.record({
              kind: "gc_shadow",
              op: "set",
              frameId: b.frame.id,
              slotIdx: b.slotIdx,
              objId: null,
              site,
            });
          }
        }
      }
      c.gcShadowBindings = null;
    }
    if (c.gcCompRoot !== null) {
      const r = c.gcCompRoot;
      c.gcCompRoot = null;
      gcCompUnlink(this.gcDomain, r, site, this.gcHost);
    }
  }

  /** 只读解析存活 Cell 当前真实指向的 GcObj（不改写任何状态，供悬根判据 ③ boundCells 核对） */
  private resolveCellCurrentGcObj(c: Cell): GcObj | null {
    if (c.dead || c.state !== "alive") return null;
    let cur: Value = c.value;
    for (let hops = 0; hops < 64; hops++) {
      if (cur === null || cur === undefined || typeof cur !== "object" || !("k" in cur)) return null;
      if (cur.k === "gc") return cur.obj;
      if (cur.k === "gc_guard") return !cur.released && cur.hasKa ? cur.obj : null;
      if (cur.k === "loc") {
        if (cur.cell.dead || cur.cell.state !== "alive" || cur.cell.gen !== cur.gen) return null;
        let v: Value = cur.cell.value;
        for (const seg of cur.path) {
          if (v !== null && typeof v === "object" && "k" in v) {
            if (v.k === "box") {
              if (!v.res.live || v.cell.state !== "alive") return null;
              v = v.cell.value;
            } else if (v.k === "gc") {
              if ((v.obj.flags & JN_GC_FLAG_DEAD) !== 0 || v.obj.cell.state !== "alive") return null;
              v = v.obj.cell.value;
            }
          }
          if (v !== null && typeof v === "object" && "k" in v && v.k === "rec") {
            const rk = resolveRecKey(v, seg);
            v = v.f[rk];
          } else if (v !== null && typeof v === "object" && "k" in v && v.k === "enum") {
            v = v.p[Number(seg)];
          } else if (v !== null && typeof v === "object" && "k" in v && v.k === "res") {
            v = v.v;
          } else {
            return null;
          }
        }
        cur = v;
        continue;
      }
      return null;
    }
    return null;
  }

  /** 统一解析宿主单元的 GC 类型描述符与泛型字典（覆盖栈复合根、GcObj 载荷与 Box/Handle/Vec 元素单元） */
  private resolveCellGcType(c: Cell): { readonly typeIdx: number; readonly typeDicts?: readonly Value[] } {
    if (c.gcCompRoot !== null && !c.gcCompRoot.unlinked && c.gcCompRoot.typeIdx > 0) {
      return {
        typeIdx: c.gcCompRoot.typeIdx,
        ...(c.gcCompRoot.typeDicts !== undefined ? { typeDicts: c.gcCompRoot.typeDicts } : {}),
      };
    }
    if (c.gcOwnerObj !== null && c.gcOwnerObj.typeIdx > 0) {
      return {
        typeIdx: c.gcOwnerObj.typeIdx,
        ...(c.gcOwnerObj.typeDicts !== undefined ? { typeDicts: c.gcOwnerObj.typeDicts } : {}),
      };
    }
    if (c.gcElemTypeIdx > 0) {
      return {
        typeIdx: c.gcElemTypeIdx,
        ...(c.gcElemTypeDicts !== undefined ? { typeDicts: c.gcElemTypeDicts } : {}),
      };
    }
    return { typeIdx: 0 };
  }

  /** 解析 Vec / SlotBuf / InlineBuf 元素类型的 GC 描述符（优先取 dicts[0].gcDesc，缺省时沿宿主 Loc 描述符路径查 whitebox.elemIdx） */
  private resolveVecElemDesc(v: VecV | SlotBufV | InlineBufV, targetLoc?: Value): { readonly typeIdx: number; readonly typeDicts?: readonly Value[] } {
    const d0 = v.dicts?.[0];
    if (d0 !== undefined && d0 !== null && typeof d0 === "object" && "k" in d0 && d0.k === "tdict") {
      if (typeof d0.gcDesc === "number" && d0.gcDesc > 0) {
        const elemDicts = d0.instanceDicts ?? v.dicts;
        return { typeIdx: d0.gcDesc, ...(elemDicts !== undefined ? { typeDicts: elemDicts } : {}) };
      }
    }
    if (targetLoc !== undefined && isLoc(targetLoc)) {
      const hostGc = this.resolveCellGcType(targetLoc.cell);
      if (hostGc.typeIdx > 0) {
        let curIdx =
          targetLoc.path.length > 0
            ? resolvePathDescIdx(this.gcDomain, hostGc.typeIdx, targetLoc.path, hostGc.typeDicts)
            : hostGc.typeIdx;
        let curDicts = hostGc.typeDicts;
        for (let hops = 0; hops < 16; hops++) {
          if (curIdx <= 0 || curIdx >= this.gcDomain.typeTable.length) break;
          const desc = this.gcDomain.typeTable[curIdx];
          if (desc === undefined) break;
          if (desc.kind === "nullable" || desc.kind === "heap_box") {
            curIdx = desc.innerIdx;
            continue;
          }
          if (desc.kind === "type_param") {
            const td = curDicts?.[desc.paramIdx];
            if (td !== undefined && td !== null && typeof td === "object" && "k" in td && td.k === "tdict" && typeof td.gcDesc === "number" && td.gcDesc > 0) {
              curIdx = td.gcDesc;
              curDicts = td.instanceDicts ?? curDicts;
              continue;
            }
            break;
          }
          if (desc.kind === "whitebox" && (desc.container === "Vec" || desc.container === "SlotBuf" || desc.container === "InlineBuf") && desc.elemIdx > 0) {
            const outDicts = v.dicts ?? curDicts;
            return { typeIdx: desc.elemIdx, ...(outDicts !== undefined ? { typeDicts: outDicts } : {}) };
          }
          break;
        }
      }
    }
    const scanCells = v.k === "slotbuf" ? v.cells : v.buf.cells;
    for (const c of scanCells) {
      if (c !== null && c.gcElemTypeIdx > 0) {
        const outDicts = c.gcElemTypeDicts ?? v.dicts;
        return { typeIdx: c.gcElemTypeIdx, ...(outDicts !== undefined ? { typeDicts: outDicts } : {}) };
      }
    }
    return { typeIdx: 0 };
  }

  /** 在脱离原宿主的复合旧值析构期间挂接瞬态 stack_temp 复合根（设计卡 §4.2 A 机制 2 镜像保根），finally 摘除 */
  private withTransientCompositeRoot(
    val: Value,
    typeIdx: number,
    name: string,
    site: string,
    fn: () => void,
    typeDicts?: readonly Value[],
  ): void {
    if (typeIdx <= 0 || this.gcDomain.closed) {
      fn();
      return;
    }
    const transientCell = new Cell(this.nextId++, name, val, "alive", false, site, null);
    const node = gcCompLink(this.gcDomain, transientCell, typeIdx, "stack_temp", name, site, this.gcHost, typeDicts);
    try {
      fn();
    } finally {
      gcCompUnlink(this.gcDomain, node, site, this.gcHost);
    }
  }

  /** S2.6（机制 3）+ S2.7-1：先在静止安全点审计，再按策略触发后备收集（载荷仍驻留 rt.temps 与临时复合根），最后原子 take 并分配 GcObj */
  gcAllocFromLoc(
    typeName: string,
    vLoc: Loc,
    site: string,
    innerTy: string | null = null,
    typeIdx = 0,
    typeDicts?: readonly Value[],
  ): GcRefV {
    if (shouldTriggerAutoAuditOnAlloc(this.gcDomain)) {
      runGcSafepointAudit(this.gcHost, this.auditView, site);
    }
    if (shouldTriggerFallbackCollect(this.gcDomain)) {
      gcCollectCycles(this.gcHost, this.gcDomain, site);
    }
    const v = this.take(vLoc, site);
    const norm = normalizeSlotTy(innerTy);
    return gcAlloc(this.gcHost, this.gcDomain, typeName, v, site, norm, false, typeIdx, typeDicts);
  }

  /** S2.6（机制 3）+ S2.7-1：先在静止安全点审计，再按策略触发后备收集（环境盒仍驻留 rt.temps 与临时复合根），最后原子 take 并分配 gc fn */
  gcFnFromLoc(hfnLoc: Loc, site: string, envTypeIdx = 0, typeDicts?: readonly Value[]): GcRefV {
    if (shouldTriggerAutoAuditOnAlloc(this.gcDomain)) {
      runGcSafepointAudit(this.gcHost, this.auditView, site);
    }
    if (shouldTriggerFallbackCollect(this.gcDomain)) {
      gcCollectCycles(this.gcHost, this.gcDomain, site);
    }
    const hfn = this.take(hfnLoc, site);
    if (hfn === null || typeof hfn !== "object" || !("k" in hfn) || hfn.k !== "hfn") {
      throw new TypeConfusion(`jrt：gcFnFromLoc 期望 hfn，得到 ${describe(hfn)} @${site}`);
    }
    const dicts = typeDicts ?? hfn.dicts;
    const tagged: HfnV = { ...hfn, envTypeIdx, ...(dicts !== undefined ? { dicts } : {}) };
    return gcAlloc(this.gcHost, this.gcDomain, "fn", tagged, site, null, true, envTypeIdx, dicts);
  }

  gcAlloc(
    typeName: string,
    v: Value,
    site: string,
    innerTy: string | null = null,
    typeIdx = 0,
    typeDicts?: readonly Value[],
  ): GcRefV {
    if (shouldTriggerAutoAuditOnAlloc(this.gcDomain)) {
      this.withInFlightValue(v, "gc_alloc_arg", site, () => {
        runGcSafepointAudit(this.gcHost, this.auditView, site);
      });
    }
    if (shouldTriggerFallbackCollect(this.gcDomain)) {
      try {
        this.withTransientCompositeRoot(
          v,
          typeIdx,
          "<gc_alloc_arg>",
          site,
          () => {
            gcCollectCycles(this.gcHost, this.gcDomain, site);
          },
          typeDicts,
        );
      } catch (err) {
        if (this.gcDomain.sweepState?.subStep !== "Fatal") {
          try {
            this.dropValue(v, site);
          } catch {
            // 保留原始收集故障
          }
        }
        throw err;
      }
    }
    const norm = normalizeSlotTy(innerTy);
    return gcAlloc(this.gcHost, this.gcDomain, typeName, v, site, norm, false, typeIdx, typeDicts);
  }

  gcFn(fn: (...args: Value[]) => Value, env: Cell[], site: string, envTypeIdx = 0, typeDicts?: readonly Value[]): GcRefV {
    if (shouldTriggerAutoAuditOnAlloc(this.gcDomain)) {
      const entry: InFlightOwner = { kind: "cells", cells: env, tag: "gc_fn_env", site };
      this.inFlightOwners.push(entry);
      try {
        runGcSafepointAudit(this.gcHost, this.auditView, site);
      } finally {
        const idx = this.inFlightOwners.lastIndexOf(entry);
        if (idx >= 0) this.inFlightOwners.splice(idx, 1);
      }
    }
    const hfn: HfnV = { k: "hfn", fn, env, envTypeIdx, ...(typeDicts !== undefined ? { dicts: typeDicts } : {}) };
    if (shouldTriggerFallbackCollect(this.gcDomain)) {
      try {
        this.withTransientCompositeRoot(
          hfn,
          envTypeIdx,
          "<gc_fn_env>",
          site,
          () => {
            gcCollectCycles(this.gcHost, this.gcDomain, site);
          },
          typeDicts,
        );
      } catch (err) {
        if (this.gcDomain.sweepState?.subStep !== "Fatal") {
          try {
            this.dropValue(hfn, site);
          } catch {
            // 保留原始收集故障
          }
        }
        throw err;
      }
    }
    return gcAlloc(this.gcHost, this.gcDomain, "fn", hfn, site, null, true, envTypeIdx, typeDicts);
  }

  gcRetain(v: Value, site: string): GcRefV {
    const d = this.val(v, site);
    if (!isGcRef(d)) throw new TypeConfusion(`jrt：gcRetain 期望 gc 引用，得到 ${describe(d)} @${site}`);
    return gcRetain(d, site, this.gcHost, "copy");
  }

  gcRelease(v: Value, site: string): void {
    const d = this.val(v, site);
    if (d === null) return;
    if (!isGcRef(d)) throw new TypeConfusion(`jrt：gcRelease 期望 gc 引用，得到 ${describe(d)} @${site}`);
    gcRelease(this.gcHost, d, site);
  }

  gcWeakCreate(v: Value, site: string): GcWeakV {
    const d = this.val(v, site);
    if (!isGcRef(d)) throw new TypeConfusion(`jrt：weak() 期望 gc 引用，得到 ${describe(d)} @${site}`);
    return gcWeakCreate(this.gcHost, d, site);
  }

  gcWeakUpgrade(v: Value, site: string): GcRefV | null {
    const d = this.val(v, site);
    if (d === null) return null;
    if (!isGcWeak(d)) throw new TypeConfusion(`jrt：upgrade() 期望 gc(weak) 引用，得到 ${describe(d)} @${site}`);
    return gcWeakUpgrade(d, this.gcDomain, site, this.gcHost);
  }

  gcWeakIsAlive(v: Value, site: string): boolean {
    const d = this.val(v, site);
    if (d === null) return false;
    if (!isGcWeak(d)) throw new TypeConfusion(`jrt：is_alive() 期望 gc(weak) 引用，得到 ${describe(d)} @${site}`);
    return gcWeakIsAlive(d, this.gcDomain, site);
  }

  gcWeakEq(a: Value, b: Value, site: string): boolean {
    const va = this.val(a, site);
    const vb = this.val(b, site);
    if ((va !== null && !isGcWeak(va)) || (vb !== null && !isGcWeak(vb))) {
      throw new TypeConfusion(`jrt：gcWeakEq 期望 gc(weak) 或 null，得到 ${describe(va)} 与 ${describe(vb)} @${site}`);
    }
    return gcWeakEq(va, vb, this.gcDomain, site);
  }

  gcOverwriteInPlace(v: Value, newVal: Value, site: string): void {
    const d = this.val(v, site);
    if (!isGcRef(d)) throw new TypeConfusion(`jrt：gcOverwriteInPlace 期望 gc 引用，得到 ${describe(d)} @${site}`);
    gcOverwriteInPlace(this.gcHost, d, newVal, site);
  }

  /** 解出强 gc 引用并校验存活（O 单次求值锚定入口） */
  gcRefVal(v: Value, site: string): GcRefV {
    const d = this.val(v, site);
    if (!isGcRef(d)) throw new TypeConfusion(`jrt：gcRefVal 期望 gc 引用，得到 ${describe(d)} @${site}`);
    gcCheckAlive(d, site);
    return d;
  }

  private profGcPlaceLoc(ref: GcRefV, site: string, hostRoot: Cell | null = null): Loc {
    const loc = gcPlaceLoc(ref, site, hostRoot);
    if (this.prof !== null) this.prof.onSingleHopAccess(ref.obj);
    return loc;
  }

  /** 由已锚定 GcRefV 构造 O.cell 位置引用（gen.ts 零重复求值 + 跨两跳断边不悬垂） */
  gcPlaceLoc(v: Value, site: string): Loc {
    const d = this.gcRefVal(v, site);
    return this.profGcPlaceLoc(d, site);
  }

  /** 进入托管对象隐式守卫（KA 先于 KB；失败同步回滚 KA） */
  gcEnterGuard(v: Value, mode: GcGuardMode, site: string): GcGuardV {
    const d = this.gcRefVal(v, site);
    return gcEnterGuard(this.gcHost, d, mode, site);
  }

  /** 调用入口将 Reserve 守卫原子升级为独占 Write（冲突时不改状态，由 finally 按 LIFO 释放） */
  gcUpgradeGuard(gLoc: Loc, site: string): void {
    const gv = this.lread(gLoc, site);
    if (!isGcGuard(gv)) this.assertion(`gcUpgradeGuard 期望 gc_guard，得到 ${describe(gv)} @${site}`);
    gcUpgradeGuard(this.gcHost, gv, site);
  }

  /** 按序升级调用入口的全部 mut 预订守卫 */
  gcUpgradeGuards(gLocs: readonly Loc[], site: string): void {
    for (let i = 0; i < gLocs.length; i++) {
      this.gcUpgradeGuard(gLocs[i]!, site);
    }
  }

  /** 退出托管对象隐式守卫（严格 LIFO；先注销 KB 再释放 KA） */
  gcExitGuard(g: GcGuardV, site: string): void {
    gcExitGuard(this.gcHost, g, site);
  }

  /**
   * `--unchecked` 运行期方法守卫兜底（设计卡 FC-7 #5）：
   * 按与 Runtime.call 同口径查 recv 上 name 的 self 模态（mut → Reserve，其余 → Read），
   * 找不到方法时立即抛 TypeConfusion 失败关闭，绝不静默跳过守卫。
   */
  gcEnterMethodGuard(gcRef: Value, recv: Value, name: string, site: string, hint?: DispatchHint): GcGuardV {
    const v0 = this.val(recv, site);
    if (v0 === null) {
      if (name === "take") return this.gcEnterGuard(gcRef, "Reserve", site);
      if (name === "is_none" || name === "is_some" || name === "unwrap" || name === "expect") {
        return this.gcEnterGuard(gcRef, "Read", site);
      }
      throw new TypeConfusion(`jrt：null 上未定义方法 ${name} @${site}`);
    }
    if (isGcRef(v0)) {
      if (name === "weak" || name === "clone" || name === "eq" || name === "hash") {
        return this.gcEnterGuard(gcRef, "Read", site);
      }
      if (v0.obj.isFn) {
        if (name === "take") return this.gcEnterGuard(gcRef, "Reserve", site);
        throw new TypeConfusion(`jrt：gc fn 上没有内建方法 ${name} @${site}`);
      }
    }
    if (isGcWeak(v0)) {
      if (name === "upgrade" || name === "is_alive" || name === "eq" || name === "clone") {
        return this.gcEnterGuard(gcRef, "Read", site);
      }
      throw new TypeConfusion(`jrt：gc(weak) 上没有内建方法 ${name} @${site}`);
    }
    const base = this.deref(v0, site);
    const node = this.recvNode(base);
    const sel = node !== null && !(name === "format" && this.errors.has(node.head))
      ? this.selectMethodForNode(node, name, hint)
      : null;
    if (sel !== null) {
      return this.gcEnterGuard(gcRef, sel.m.self === "mut" ? "Reserve" : "Read", site);
    }
    if (name === "take") return this.gcEnterGuard(gcRef, "Reserve", site);
    if (name === "dyn_type_id" || name === "format" || name === "clone" || name === "eq" || name === "hash") {
      return this.gcEnterGuard(gcRef, "Read", site);
    }
    const bh = builtinHostOf(base);
    if (bh !== null) {
      const bm = lookupBuiltinMethod(bh, name);
      if (bm !== undefined) {
        return this.gcEnterGuard(gcRef, bm.recvMode === "mut" ? "Reserve" : "Read", site);
      }
    }
    if (node !== null) {
      const bm = lookupBuiltinMethod(node.head, name);
      if (bm !== undefined) {
        return this.gcEnterGuard(gcRef, bm.recvMode === "mut" ? "Reserve" : "Read", site);
      }
    }
    throw new TypeConfusion(`jrt：gcEnterMethodGuard 未找到方法 ${node?.head ?? describe(base)}.${name} @${site}`);
  }

  /** 全写路径 KB 检查点（E-1 永不消除） */
  gcWriteCheck(v: Value, site: string): void {
    const d = this.gcRefVal(v, site);
    gcWriteCheck(this.gcHost, d, site);
  }

  /** 经 gc 路径的字段/子位置覆写（GC-D5：先过 KB 写检查点，失败同步回滚 rhsTmp，再写入） */
  gcAssignWrite(gcRef: Value, loc: Loc, rhsTmp: Loc, erased: boolean, site: string): void {
    const d = this.gcRefVal(gcRef, site);
    try {
      gcWriteCheck(this.gcHost, d, site);
    } catch (err) {
      this.dropTempCell(rhsTmp, site);
      throw err;
    }
    const rv = this.take(rhsTmp, site);
    // 设计卡 §3.2 B 规则 4：rhsTmp 已被 take 移出，必须在 lwrite 析构旧值前原子摘除其临时根
    this.unlinkCellGcRoot(rhsTmp.cell, site);
    if (erased) this.lwrite(loc, rv, site);
    else this.lwriteDyn(loc, rv, site);
  }

  /** 经 gc 路径的 `*g = rhs` 原位整值覆写（GC-D5 / GC-D8：失败同步回滚 rhsTmp） */
  gcAssignInPlace(gcRef: Value, rhsTmp: Loc, site: string): void {
    const d = this.gcRefVal(gcRef, site);
    try {
      gcWriteCheck(this.gcHost, d, site);
    } catch (err) {
      this.dropTempCell(rhsTmp, site);
      throw err;
    }
    const rv = this.take(rhsTmp, site);
    this.unlinkCellGcRoot(rhsTmp.cell, site);
    gcOverwriteInPlace(this.gcHost, d, rv, site);
  }

  /** 经 gc 路径的下标写 `g[i] = rhs` / `g.items[i] = rhs`（自定义 @operator("[]=") 走 Write 守卫，内建走写检查点 + 回滚） */
  gcIndexSet(gcRef: Value, containerLoc: Loc, idx: Value, rhsTmp: Loc, unchk: boolean, site: string, hint?: DispatchHint): void {
    const d = this.gcRefVal(gcRef, site);
    const base = this.deref(this.val(containerLoc, site), site);
    if (
      base !== null &&
      typeof base === "object" &&
      "k" in base &&
      (base.k === "rec" || base.k === "enum") &&
      base.t !== "[]"
    ) {
      const opSel = this.selectDef(this.operators.get(base.t)?.get("[]=#3"), this.recvNode(base), hint);
      if (opSel !== null) {
        let g: GcGuardV;
        try {
          g = gcEnterGuard(this.gcHost, d, "Write", site);
        } catch (err) {
          this.dropTempCell(rhsTmp, site);
          throw err;
        }
        try {
          const rv = this.take(rhsTmp, site);
          this.unlinkCellGcRoot(rhsTmp.cell, site);
          this.indexSet(containerLoc, idx, rv, unchk, site, hint);
        } finally {
          gcExitGuard(this.gcHost, g, site);
        }
        return;
      }
    }
    try {
      gcWriteCheck(this.gcHost, d, site);
    } catch (err) {
      this.dropTempCell(rhsTmp, site);
      throw err;
    }
    const rv = this.take(rhsTmp, site);
    this.unlinkCellGcRoot(rhsTmp.cell, site);
    this.indexSet(containerLoc, idx, rv, unchk, site, hint);
  }

  /** 经 gc 路径的复合赋值 `g.f op= rhs` / `*g op= rhs`（core/02 §3.1 #7：先算新值，再过 KB 写检查点并失败回滚，再写） */
  gcCompoundAssign(gcRef: Value, binOp: string, loc: Loc, rhs0: Value, site: string, hint?: DispatchHint): void {
    const d = this.gcRefVal(gcRef, site);
    const cur = this.lread(loc, site);
    const base = this.deref(cur, site);
    if (
      base !== null &&
      typeof base === "object" &&
      "k" in base &&
      (base.k === "rec" || base.k === "enum") &&
      base.t !== "[]"
    ) {
      const opSel = this.selectDef(this.operators.get(base.t)?.get(`${binOp}#2`), this.recvNode(base), hint);
      if (opSel !== null) {
        const opDef = opSel.m;
        if (opDef.self === "own") {
          gcWriteCheck(this.gcHost, d, site);
          this.compoundAssign(binOp, loc, false, rhs0, site, hint);
          return;
        }
        const opLead = this.leadOf(opDef, opSel.env, undefined, opSel.node);
        const rhsArg = this.prepOpArg(opDef.argModes[0], rhs0, site);
        const rg = gcEnterGuard(this.gcHost, d, "Read", site);
        let nextVal: Value;
        try {
          nextVal = opDef.fn(...opLead, loc, rhsArg);
        } finally {
          gcExitGuard(this.gcHost, rg, site);
        }
        try {
          gcWriteCheck(this.gcHost, d, site);
        } catch (err) {
          this.dropValue(nextVal, site);
          throw err;
        }
        if (loc.path.length === 0 && loc.cell === d.obj.cell) {
          gcOverwriteInPlace(this.gcHost, d, nextVal, site);
        } else {
          this.lwrite(loc, nextVal, site);
        }
        return;
      }
    }
    const nextVal = this.binop(binOp, loc, rhs0, site);
    try {
      gcWriteCheck(this.gcHost, d, site);
    } catch (err) {
      this.dropValue(nextVal, site);
      throw err;
    }
    if (loc.path.length === 0 && loc.cell === d.obj.cell) {
      gcOverwriteInPlace(this.gcHost, d, nextVal, site);
    } else {
      this.lwrite(loc, nextVal, site);
    }
  }

  /** 判断位置当前承载值是否为 UniqueMove（与 bindPayload 共用 storage() 单一真值源） */
  isUniqueAt(place: Loc, site: string): boolean {
    return this.storage(this.lread(place, site)) === "unique";
  }

  /** 带 gc 借用捕获守卫的栈闭包载体（析构逆序释守卫，复制剥离 env 仿 D304） */
  stackFn(fn: (...args: Value[]) => Value, env: Cell[]): HfnV {
    return { k: "hfn", fn, env, stackGuard: true };
  }

  /** 调用级借用守卫立即释放（正常返回立刻解锁；若中途异常未执行到此处，由 tend 兜底释放，绝不双解） */
  dropTempCell(l: Loc, site: string): void {
    if (l.cell.state === "alive" && !l.cell.dead) this.dropCell(l.cell, site);
  }

  dropTempCells(ls: readonly Loc[], site: string): void {
    for (let i = ls.length - 1; i >= 0; i--) {
      this.dropTempCell(ls[i]!, site);
    }
  }

  /**
   * `rcheck` 围栏入口（设计卡 §2.7.1）：令牌挂在当前作用域上，记各清单根的根单元与入口计数。`roots` 是清单根的绑定单元。
   * 出口审计在 `exit` 里、本层析构之后（J4、FC-17）
   */
  fenceEnter(roots: readonly Cell[], site: string): void {
    const top = this.scopes[this.scopes.length - 1];
    if (top === undefined) throw new Error("jrt：fenceEnter 前须 enter");
    top.fence = { roots: roots.map((b) => this.objectCellOf(b)), outstanding: 0, site };
  }

  /**
   * 围栏内取 guard（next/05 §5.1；设计卡 §2.7.1，唯一取值入口 `gp` 发）：被借的清单对象路径 `at` 记读借用，计数记在根绑定指向的根单元上。
   * 读者数达到 `borrowCap` 再取是可恢复级 `BORROW_COUNT_OVERFLOW`（S-10，计数不变）；围栏只产生读借用，读者之间不冲突，取 guard 本身不会失败（S-11）
   */
  fenceBorrow(at: Value, rootBinding: Cell, site: string): GuardV {
    if (!isLoc(at)) throw new TypeConfusion(`jrt：围栏内取 guard 的操作数不是位置 @${site}`);
    this.checkLoc(at, site); // FC-18：位置失效照 checkLoc 抛 UAF / STALE_REF，不跳过加计数
    const root = this.objectCellOf(rootBinding);
    if (root.rbc >= this.borrowCap) {
      throw new Fault("BORROW_COUNT_OVERFLOW", `根对象 ${root.name} 的围栏读者数已达上限 ${this.borrowCap}`, site);
    }
    // 取得它的围栏：由内向外第一个把这个根单元列在清单里的围栏——与检查器 E0227 认定“所属围栏”同一口径
    // （`ownership_checker.ts` 的 `fences` 由内向外找第一个清单含该根的围栏）
    let token: FenceToken | null = null;
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const t = this.scopes[i]!.fence;
      if (t !== undefined && t.roots.includes(root)) {
        token = t;
        break;
      }
    }
    root.rbc++;
    if (token !== null) token.outstanding++;
    if (this.prof !== null) this.prof.onFenceBorrow();
    return { k: "guard", chan: "fence", mode: "read", res: this.newRes("guard", `borrow ${root.name}`, site), at, root, token };
  }

  /**
   * 句柄表的销毁期协议（next/05 §2.2.1 第 1～6 条 = S-18；next/03 §12 第 2.1 步）：
   * 表置 `Destroying`；工作集 = 全部 `Live` 与 `Deferred` 表项，按表项序号升序经三层续点逐项逐字段处理；
   * 处理完表进入 `Drained`（表头保留至第 7 步）。遇首次可恢复故障继续完成其余表项后再重抛，遇二次故障或致命故障立即中止并抛出。
   */
  destroyHandleTable(site: string): void {
    const t = this.htab;
    if (t.state !== "Open") return;
    this.domainTeardownEnterS2_1(site);
    const cursor = this.gcDomain.teardownCursor;
    const total = t.entries.length;
    for (let idx = 0; idx < total && cursor.phase === "S2_1"; idx++) {
      if (!t.pending.has(idx)) continue;
      this.domainTeardownS2_1StartItem(idx, site);
      if (cursor.phase !== "S2_1") break;
      const e = t.entries[idx];
      if (e !== undefined && e.state === "DestroyingItem") {
        const count = Math.max(1, e.destroySteps?.length ?? 0);
        for (let f = 1; f <= count && cursor.phase === "S2_1"; f++) {
          this.domainTeardownS2_1DropField(idx, f, { site });
        }
        if (cursor.phase === "S2_1") {
          this.domainTeardownS2_1CommitItem(idx, site);
        }
      }
    }
    if (cursor.phase === "S2_1") {
      this.domainTeardownS2_1FinishToDrained(site);
    }
    if (cursor.fatalFault !== null) throw cursor.fatalFault;
    if (cursor.firstFault !== null) throw cursor.firstFault;
  }

  /** S2.7-2（K7-D1 / K7-D5）：钩子内级联主柄析构处理仍在工作集里的表项（不重做、不报 DOUBLE_DROP） */
  private destroyEntryCascadeInS2_1(idx: number, site: string): void {
    const t = this.htab;
    const cursor = this.gcDomain.teardownCursor;
    t.pending.delete(idx);
    const e = t.entries[idx]!;
    if (e.borrow !== 0) {
      const prevGen = e.gen;
      if (e.state === "Live") {
        e.gen++;
        e.genBumps++;
      }
      e.state = "Retained";
      const ev: MinorEvent = {
        kind: "HANDLE_DESTROY_WITH_LIVE_GUARD",
        idx,
        gen: prevGen,
        site,
        lockSites: [...e.lockSites],
      };
      if (this.strict) {
        const err = new Fault(
          "HANDLE_DESTROY_WITH_LIVE_GUARD",
          `句柄表销毁时表项 ${idx}#${prevGen} 仍有存活 guard（取得于 ${e.lockSites.join("、")}）`,
          site,
        );
        const rec = recordTeardownFault(this.gcHost, this.gcDomain, err, site, (code, s) => this.emitTeardownDiag(code, s));
        if (cursor.phase === "Fatal" && rec.fault !== undefined) throw rec.fault;
        return;
      }
      this.emitTeardownDiag("HANDLE_DESTROY_WITH_LIVE_GUARD", site, ev);
      return;
    }
    if (e.state === "Live") {
      e.gen++;
      e.genBumps++;
    }
    e.state = "DestroyingItem";
    const steps = e.cell !== null && e.cell.state === "alive" ? this.buildValueTeardownSteps(e.cell.value, site) : [];
    e.destroySteps = steps;
    e.destroyFieldCursor = 0;
    for (let i = 0; i < steps.length && this.teardownPhase() !== "Fatal"; i++) {
      try {
        steps[i]!();
      } catch (err) {
        const rec = recordTeardownFault(this.gcHost, this.gcDomain, err, site, (code, s) => this.emitTeardownDiag(code, s));
        e.destroyFieldCursor = i + 1;
        if (this.teardownPhase() === "Fatal" && rec.fault !== undefined) throw rec.fault;
      }
      e.destroyFieldCursor = i + 1;
    }
    if (this.teardownPhase() !== "Fatal") {
      this.commitHandleEntry(e, idx, site);
    }
  }

  /** 提交已完成字段析构的句柄表项：释放 cell 与 hobj、归还 Free/Retired 槽位（S-6 / K7-D1） */
  private commitHandleEntry(e: HandleEntry, idx: number, site: string): void {
    const cell = e.cell!;
    const obj = e.obj!;
    cell.state = "moved";
    cell.dead = true;
    cell.gen++;
    this.release(obj, "hobj", site);
    e.cell = null;
    e.obj = null;
    e.gcTypeIdx = 0;
    e.borrow = 0;
    e.lockSites = [];
    e.destroySteps = null;
    e.destroyFieldCursor = 0;
    e.destroys++;
    if (e.gen >= this.genCap) {
      e.state = "Retired";
    } else {
      e.state = "Free";
      const free = this.htab.free;
      free.push(idx);
      free.sort((a, b) => a - b);
    }
  }

  /** 主柄析构（`dropValue` 的 handle 分支，§2.5） */
  private dropMainHandle(h: HandleV, site: string): void {
    const e = this.entryOf(h);
    // 销毁期 / 销毁完（S-18 第 4 条 / K7-D5）：目标仍在工作集里 → 立即按销毁期协议处理并移出工作集；已处理（gen 已递增或表已 Drained）→ 静默忽略，
    // 保证每个表项至多析构一次（不报 DOUBLE_DROP）
    if (this.htab.state !== "Open") {
      if (e !== null && e.gen === h.gen && e.state === "Live" && this.htab.pending.has(h.idx)) {
        this.destroyEntryCascadeInS2_1(h.idx, site);
      }
      return;
    }
    if (e === null || e.gen !== h.gen || e.state !== "Live") {
      throw new Violation("DOUBLE_DROP", `主柄 ${h.idx}#${h.gen} 的对象已析构（主柄被复制后析构了两次）`, site);
    }
    if (e.borrow !== 0) {
      // 有存活 guard：先记事件（严格模式改抛，先于任何状态改动），再 gen++、进入 Deferred；已有 guard 继续有效，读写的是完好的对象
      const ev: MinorEvent = { kind: "HANDLE_DESTROY_WITH_LIVE_GUARD", idx: h.idx, gen: h.gen, site, lockSites: [...e.lockSites] };
      if (this.strict) {
        throw new Fault("HANDLE_DESTROY_WITH_LIVE_GUARD", `主柄 ${h.idx}#${h.gen} 析构时仍有存活 guard（取得于 ${e.lockSites.join("、")}）`, site);
      }
      this.minorEvents.push(ev);
      this.goldenRecorder.record({ kind: "diag_event", level: "minor", code: ev.kind, site });
      e.gen++;
      e.genBumps++;
      e.state = "Deferred";
      return;
    }
    e.gen++;
    e.genBumps++;
    this.finishHandleDestroy(e, h.idx, site);
  }

  /** 合成析构、释放对象、归还表项（`gen` 已递增）；到 `genCap` 退役，永不复用（S-6；D356 首故障仍释放 hobj） */
  private finishHandleDestroy(e: HandleEntry, idx: number, site: string): void {
    const cell = e.cell!;
    const savedGcTypeIdx = e.gcTypeIdx;
    e.state = "Free";
    e.gcTypeIdx = 0;
    this.runThenReleaseOnRecoverable(
      () => {
        if (cell.state === "alive") {
          // 脱离 htab 后走默认 alreadyTracked=false（进入 inFlightOwners），同步挂接瞬态复合根镜像（设计卡 §4.2 A 机制 2）
          this.withTransientCompositeRoot(cell.value, savedGcTypeIdx, `<handle_drop[${idx}]>`, site, () => {
            this.dropValue(cell.value, site);
          });
        }
      },
      () => this.commitHandleEntry(e, idx, site),
    );
  }

  /** guard 析构 = 解锁（§2.6）：`release` 兜底恰好一次；计数下溢是内部断言（FC-1） */
  private dropGuard(g: GuardV, site: string): void {
    this.release(g.res, "guard", site);
    if (g.chan === "arena") {
      try {
        dropArenaGuard(this.arenaHost, g, site);
      } finally {
        if (g.view !== null) this.releaseExclTag(g.view.exclTag);
      }
      return;
    }
    if (g.chan === "fence") {
      // 围栏通道：计数记在根单元上；下溢是 jrt 自身的不变量被破坏（FC-1）
      if (g.root.rbc <= 0) this.assertion(`围栏 guard 解锁时根单元 ${g.root.name} 的计数为 ${g.root.rbc}`);
      g.root.rbc--;
      if (g.token !== null) {
        if (g.token.outstanding <= 0) this.assertion(`围栏 guard 解锁时它的围栏令牌记账为 ${g.token.outstanding}`);
        g.token.outstanding--;
      }
      return;
    }
    const e = this.htab.entries[g.idx];
    if (e === undefined) this.assertion(`guard 的表项 ${g.idx} 不存在`);
    if (g.mode === "read") {
      if (e.borrow <= 0) this.assertion(`读 guard 解锁时计数为 ${e.borrow}`);
      e.borrow--;
    } else {
      if (e.borrow !== -1) this.assertion(`写 guard 解锁时计数为 ${e.borrow}（应为 -1）`);
      e.borrow = 0;
    }
    if (e.gen < g.gen0) this.assertion(`guard 的代际快照 ${g.gen0} 大于表项代际 ${e.gen}`);
    // 最后一个 guard 归还且表项 `Deferred`：表 `Open` 时在归还点补做析构；销毁期 / 销毁完只减计数（S-18 第 3 条：析构一律由工作集推进）
    if (e.borrow === 0 && e.state === "Deferred" && this.htab.state === "Open") this.finishHandleDestroy(e, g.idx, site);
  }

  /** 驱动用（`run.ts` 自动驱动，§2.10）：对主柄取一个读 / 写 guard；校验失败是驱动自己的错，抛内部断言 */
  sampleGuard(h: HandleV, mut: boolean, site: string): Value {
    const r = this.handleGet(h, h, mut, site);
    if (!isRes(r) || !r.ok) this.assertion(`驱动取 guard 失败 @${site}`);
    return r.v;
  }

  /** 弱柄 `==`：两边各自先判有效（失效按空），再比 `{ idx, gen }`；不写回（`eq` 收到的是值，S-7 第 7 条） */
  private handleEq(a: Value, b: Value): boolean {
    const norm = (x: Value): HandleV | null => (isHandleV(x) && this.handleValid(x) ? x : null);
    const na = norm(a);
    const nb = norm(b);
    if (na === null || nb === null) return na === nb;
    return na.idx === nb.idx && na.gen === nb.gen;
  }

  // ---- 资源 ------------------------------------------------------------------

  private newRes(kind: ResKind, type: string, site: string, _internalRealloc = false): Res {
    const r = new Res(this.nextId++, kind, type, site);
    this.res.push(r);
    return r;
  }

  private release(r: Res, what: string, site: string, internalRealloc = false): void {
    if (!r.live) throw new Violation("DOUBLE_DROP", `${what}（${r.type}，分配于 ${r.site}）被重复析构`, site);
    r.live = false;
    this.events.push({ what, type: r.type, site });
    this.goldenRecorder.record({ kind: "drop_event", what, type: r.type, site });
    if (this.prof !== null && !internalRealloc) this.prof.onReleaseRes(r.id);
  }

  /** 泄漏检查：返回 since 之后分配、至今仍存活的资源（R0 §4；G3 字符串缓冲 rc > 0 亦算） */
  leaks(since = 0): Violation[] {
    return this.res
      .filter((r) => r.id > since && r.live)
      .map((r) => new Violation("LEAK", `${r.kind} ${r.type}（分配于 ${r.site}）结束时仍存活`, r.site));
  }

  /** 当前资源水位，供蓝图测试划定范围 */
  mark(): number {
    return this.nextId - 1;
  }

  // ---- 作用域与槽（R0 §2、§4） -----------------------------------------------

  enter(recordStackMark = false): void {
    this.scopes.push({
      cells: [],
      tmp0: this.temps.length,
      ...(recordStackMark ? { stackMark: this.stackAllocs.length } : {}),
    });
  }

  /** 新建槽。owned=false 用于只读 / mut 形参与借用绑定（出口不析构）；ty 为声明族标签（B2b，设计卡 FC-4） */
  decl(name: string, value: Value, owned: boolean, site: string, ty: string | null = null, preserveExcl = false): Cell {
    const norm = normalizeSlotTy(ty);
    let v = value;
    if (norm !== null) {
      if (isLoc(v)) {
        const base = norm.endsWith("?") ? norm.slice(0, -1) : norm;
        if (norm === "guard" || parseTupleSlotTy(base) !== null || base === "str" || base === "String" || base === "literal") {
          v = this.coerce(v, norm, site);
        } else {
          // 借用形参（mut / self / 泛型只读 T 经 stabilize 保留的 Loc）：核对所指现值族，保持 Loc 不破坏借用追踪
          this.coerce(this.lread(v, site), norm, site);
        }
      } else if (v !== undefined) {
        v = this.coerce(v, norm, site);
      }
    }
    const c = new Cell(this.nextId++, name, v, v === undefined ? "uninit" : "alive", owned, site, norm, preserveExcl);
    const top = this.scopes[this.scopes.length - 1];
    if (top === undefined) throw new Error("jrt：decl 前须 enter");
    top.cells.push(c);
    return c;
  }

  /** 委托至 gc_rt.ts 唯一判定入口：区分“同一在途可恢复故障续抛”与“新二次可恢复故障”（D332 / D333 根本修复） */
  private isSecondRecoverableTeardownFault(err: Fault, localFirstFault: Fault | null): boolean {
    return isSecondRecoverableTeardownFault(this.gcDomain, err, localFirstFault);
  }

  /** 委托至 gc_rt.ts 唯一登记入口：登记当前域唯一在途可恢复故障实例并进入故障拆除态 */
  private markInFlightTeardownFault(err: Fault): void {
    markInFlightTeardownFault(this.gcDomain, err);
  }

  /** 作用域出口（JRT-INV-1 机制 1、FC-10；S2.7-2 关闭 D333）：先析构、再在 finally 中置 moved/dead/gen++、弹出并原位摘根；preserveTemps=true 时将尾表达式产出的视图宿主 Temp_stmt 留给外层语句 rt.tend 释放 */
  exit(site: string, preserveTemps = false): void {
    const top = this.scopes[this.scopes.length - 1];
    if (top === undefined) throw new Error("jrt：exit 无对应 enter");
    if (this.prof !== null) this.prof.onScopeExiting(this.scopes.length);
    let firstFault: Fault | null = null;
    try {
      if (!preserveTemps) {
        try {
          this.tend(top.tmp0, site);
        } catch (err) {
          if (!(err instanceof Fault) || JN_GC_FATAL_FAULT_CODES.has(err.fault)) throw err;
          if (this.isSecondRecoverableTeardownFault(err, firstFault)) {
            throw new Fault(
              "FAULT_DURING_TEARDOWN",
              `作用域故障拆除退栈期间再次触发可恢复故障（原故障 ${err.fault}）：${err.message}`,
              site,
            );
          }
          if (top.cells.length === 0) throw err;
          firstFault = err;
          this.markInFlightTeardownFault(err);
        }
      }
      while (top.cells.length > 0) {
        const c = top.cells[top.cells.length - 1]!;
        if (c.owned && c.state === "alive") {
          // 检查先于破坏：writeGate 抛 RUNTIME_BORROW_VIOLATION 时不破坏 c
          try {
            this.writeGate(c, "drop", site);
          } catch (err) {
            if (err instanceof Fault && !JN_GC_FATAL_FAULT_CODES.has(err.fault) && this.isSecondRecoverableTeardownFault(err, firstFault)) {
              throw new Fault("FAULT_DURING_TEARDOWN", `故障拆除退栈期间再次触发故障（原故障 ${err.fault}）：${err.message}`, site);
            }
            throw err;
          }
        }
        let cellErr: unknown = null;
        let hasCellErr = false;
        const wasAlive = c.state === "alive";
        try {
          if (c.owned && wasAlive) {
            this.dropValue(c.value, site, true);
          }
        } catch (err) {
          cellErr = err;
          hasCellErr = true;
        } finally {
          if (wasAlive && !c.preserveExcl) this.releaseExclTagsInValue(c.value);
          c.state = "moved";
          c.dead = true;
          c.gen++;
          if (top.cells[top.cells.length - 1] === c) {
            top.cells.pop();
          } else {
            const ci = top.cells.lastIndexOf(c);
            if (ci >= 0) top.cells.splice(ci, 1);
          }
          this.unlinkCellGcRoot(c, site);
        }
        if (hasCellErr) {
          if (!(cellErr instanceof Fault)) throw cellErr;
          if (JN_GC_FATAL_FAULT_CODES.has(cellErr.fault)) throw cellErr;
          if (this.isSecondRecoverableTeardownFault(cellErr, firstFault)) {
            // D333 闭环：故障拆除态下新触发的二次可恢复故障立即升格致命 FAULT_DURING_TEARDOWN
            throw new Fault(
              "FAULT_DURING_TEARDOWN",
              `作用域故障拆除退栈期间再次触发可恢复故障（原故障 ${cellErr.fault}）：${cellErr.message}`,
              site,
            );
          }
          // 若本层已无剩余局部（含 jrt_tests.ts:6571 单局部基线），直接原样抛出首次故障；否则转入故障拆除态继续退栈剩余局部
          if (top.cells.length === 0) throw cellErr;
          firstFault = cellErr;
          this.markInFlightTeardownFault(cellErr);
        }
      }
      // rcheck 围栏出口审计（J4、FC-17；台账 D140 改按令牌记账）：必须在本层语句临时与单元全部析构之后
      if (top.fence !== undefined && top.fence.outstanding !== 0) {
        throw new Violation("FENCE_ESCAPE", `围栏（${top.fence.site}）发出的 ${top.fence.outstanding} 个 rcheck guard 出口时仍未释放：guard 逃出了围栏`, site);
      }
      if (top.stackMark !== undefined) {
        this.stackRestore(top.stackMark, site);
      }
      if (firstFault === null && top.retCompRoot !== undefined && top.retCompRoot !== null) {
        this.gcCompUnlink(top.retCompRoot, site);
        top.retCompRoot = null;
      }
    } finally {
      // D352 / FC-1：仅当 top 仍在栈顶时弹出作用域、恢复帧栈缓冲并严格 LIFO 弹出绑定影子帧；
      // 若内层因致命故障或非可恢复异常中止导致内层作用域仍压在 top 之上，不越序摘除或弹栈，交由 discardScopesAndTempsTo 严格 LIFO 清理
      if (this.scopes[this.scopes.length - 1] === top) {
        this.scopes.pop();
        if (this.prof !== null) this.prof.onScopeExited(this.scopes.length);
        if (top.stackMark !== undefined) {
          this.stackRestore(top.stackMark, site);
        }
        if (top.shadowFrame !== undefined && !top.shadowFrame.popped) {
          this.gcShadowPop(top.shadowFrame, site);
        }
      }
    }
    if (firstFault !== null) throw firstFault;
  }

  /** return / ? / raise：从当前作用域起逐层退出到第 depth 层（含） */
  unwindTo(depth: number, site: string): void {
    while (this.scopes.length > depth) this.exit(site);
  }

  /**
   * S2.7-2（Q1 选 A / D333 / D354 / next/02 §11.3 #1/#3/#4）：
   * 仅用于可恢复 Fault 异常出口的第 1 步 LIFO 退栈展开：置域级故障拆除态（faultCount = 1），
   * 逐层展开进入水位之上的 scopes、temps 与 stackAllocs；期间再遇可恢复 Fault 立即升格致命 FAULT_DURING_TEARDOWN 并返回该致命故障。
   */
  unwindForFaultTeardown(
    scopeDepth0: number,
    tempMark0: number,
    initialFault: Fault,
    site: string,
    stackMark0?: number,
  ): Fault {
    const cursor = this.gcDomain.teardownCursor;
    if (cursor.faultCount === 0) {
      cursor.faultCount = 1;
      cursor.firstFault = initialFault;
      cursor.teardownMode = "FaultTeardown";
    }
    this.markInFlightTeardownFault(initialFault);
    this.exclTeardownDepth++;
    try {
      while (this.scopes.length > scopeDepth0) {
        this.exit(site);
      }
      this.tend(tempMark0, site);
      if (stackMark0 !== undefined) {
        this.stackRestore(stackMark0, site);
      }
      return initialFault;
    } catch (err) {
      if (!(err instanceof Fault)) throw err;
      const fatal = JN_GC_FATAL_FAULT_CODES.has(err.fault)
        ? err
        : new Fault(
            "FAULT_DURING_TEARDOWN",
            `第 1 步故障退栈展开期间再次触发可恢复故障（原故障 ${err.fault}）：${err.message}`,
            site,
          );
      commitTeardownFatal(this.gcDomain, fatal, site, (code, s) => this.emitTeardownDiag(code, s));
      this.discardScopesAndTempsTo(scopeDepth0, tempMark0, stackMark0);
      return fatal;
    } finally {
      this.exclTeardownDepth--;
    }
  }

  /**
   * S2.7-2（FC-S272-6 / D352 / D354）：非可恢复异常出口或 Fatal 中止后的静默水位复位，
   * 绝不运行任何用户析构钩子，严格 LIFO 截断残余 scopes/temps、释放 stackbuf 并弹出绑定影子帧以防污染同 Runtime 下一个 test。
   */
  discardScopesAndTempsTo(scopeDepth0: number, tempMark0: number, stackMark0?: number): void {
    this.exclTeardownDepth++;
    try {
      while (this.scopes.length > scopeDepth0) {
        const top = this.scopes.pop()!;
        for (let i = top.cells.length - 1; i >= 0; i--) {
          const c = top.cells[i]!;
          const wasAlive = c.state === "alive";
          if (wasAlive && !c.preserveExcl) this.releaseExclTagsInValue(c.value);
          c.state = "moved";
          c.dead = true;
          c.gen++;
          this.unlinkCellGcRoot(c, "<discard_scope>");
        }
        if (top.retCompRoot !== undefined && top.retCompRoot !== null) {
          this.gcCompUnlink(top.retCompRoot, "<discard_scope>");
          top.retCompRoot = null;
        }
        if (top.stackMark !== undefined) {
          this.stackRestore(top.stackMark, "<discard_scope>");
        }
        if (top.shadowFrame !== undefined && !top.shadowFrame.popped) {
          if (!this.gcDomain.closed && this.gcDomain.shadowTop === top.shadowFrame) {
            this.gcShadowPop(top.shadowFrame, "<discard_scope>");
          } else {
            top.shadowFrame.popped = true;
            if (this.gcDomain.shadowTop === top.shadowFrame) {
              this.gcDomain.shadowTop = top.shadowFrame.prev;
            }
          }
        }
      }
      while (this.temps.length > tempMark0) {
        const c = this.temps.pop()!;
        const wasAlive = c.state === "alive";
        if (wasAlive) this.releaseExclTagsInValue(c.value);
        c.state = "moved";
        c.dead = true;
        c.gen++;
        this.unlinkCellGcRoot(c, "<discard_temp>");
      }
      if (stackMark0 !== undefined) {
        this.stackRestore(stackMark0, "<discard_stack>");
      }
    } finally {
      this.exclTeardownDepth--;
    }
  }

  get depth(): number {
    return this.scopes.length;
  }

  // ---- 帧栈动态分配（S2.1，next/07 §2） ---------------------------------------

  /** 本帧/本次迭代内尚未恢复的 `new stack` 缓冲区（按分配序，恢复逆序） */
  private readonly stackAllocs: Buf[] = [];

  /** 帧/迭代入口的栈分配水位：生成代码在入口记 mark、出口 stackRestore */
  stackMark(): number {
    return this.stackAllocs.length;
  }

  /**
   * `new stack [n]T { fill: v }`：分配 n 个单元、各拷入 fill，返回整段切片视图。
   * 长度须为 isize：非整数按类型混淆判（验收 B1）；`n < 0` 或超过单次分配上限经单一入口
   * `checkBuiltinSize` 报统一可恢复级故障 `BAD_LENGTH`（next/07 §2 第 4 条，G-37）。
   */
  allocStack(nv: Value, fill: Value, site: string, elemTy: string | null = null, elemDict?: Value): View {
    const n = this.val(nv, site);
    const len = checkBuiltinSize(n, "`new stack`", site, { maxCap: BigInt(BUILTIN_ALLOC_CAP) });
    const count = Number(len);
    const norm = normalizeSlotTy(elemTy);
    const fval = norm !== null ? this.coerce(fill, norm, site) : fill;
    const buf: Buf = { res: this.newRes("stackbuf", "stack[]", site), cells: [] };
    for (let i = 0; i < count; i++) {
      buf.cells.push(new Cell(this.nextId++, `<stack[${i}]>`, this.copy(fval), "alive", true, site, norm));
    }
    this.stackAllocs.push(buf);
    if (this.prof !== null) {
      this.prof.onStackAlloc(buf, buf.res.id, count, this.splitValueBytes(fval, norm));
    }
    const carrier: ExclCarrier = { kind: "buf", roots: [] };
    buf.excl = carrier;
    const tag = this.pushExclTag(carrier, null, "mut", 0, count, false, site);
    return {
      k: "view",
      sb: null,
      buf,
      cells: [...buf.cells],
      lo: 0,
      hi: count,
      mutable: true,
      ...(elemDict !== undefined ? { dicts: [elemDict] } : {}),
      exclTag: tag,
    };
  }

  /** 水位恢复：mark 之后的栈缓冲区逆序失效——单元置死、缓冲资源释放，残留视图访问报 STALE_REF/UAF */
  stackRestore(mark: number, site: string): void {
    while (this.stackAllocs.length > mark) {
      const buf = this.stackAllocs.pop();
      if (buf === undefined) break;
      for (const c of buf.cells) {
        c.state = "moved";
        c.dead = true;
        c.gen++;
      }
      if (buf.res.live) this.release(buf.res, "帧栈缓冲区", site);
    }
  }

  private checkCell(c: Cell, site: string): void {
    if (c.dead) throw new Violation("UAF", `槽 ${c.name} 的存储已释放`, site);
    if (c.state === "moved") throw new Violation("READ_MOVED", `槽 ${c.name} 已移交`, site);
    if (c.state === "uninit") throw new Violation("READ_UNINIT", `槽 ${c.name} 未初始化`, site);
  }

  /** 读绑定（只读使用；不改变状态） */
  read(c: Cell, site: string): Value {
    this.checkCell(c, site);
    return c.value;
  }

  /** own x：取值并置 Moved（core/02 §2.2） */
  move(c: Cell, site: string): Value {
    this.checkCell(c, site);
    this.writeGate(c, "move", site);
    const v = c.value;
    c.state = "moved";
    c.gen++;
    return v;
  }

  /** drop x（JRT-INV-1 机制 1、FC-10）：先析构（c 留在作用域中，alreadyTracked=true），finally 中置 moved/gen++ 并原位摘根 */
  dropCell(c: Cell, site: string): void {
    this.checkCell(c, site);
    // 对 TrivialCopy 值或视图写 drop 没有效果（core/02 §3.4 第 6 条；静态为 E0221），绑定保持 Alive
    if (this.storage(c.value) === "trivial" && !isLoc(c.value)) return;
    if (c.owned) {
      this.writeGate(c, "drop", site);
      if (c.excl !== undefined) this.checkExclAccess(c.excl, null, "write", 0, Infinity, true, site);
      if (c.value !== null && typeof c.value === "object" && "k" in c.value) {
        if (c.value.k === "vec") this.checkBufExcl(c.value.buf, "write", 0, Infinity, true, site);
        else if (c.value.k === "rec") this.checkRecExcl(c.value, "write", 0, Infinity, true, site);
      }
    }
    try {
      if (c.owned) {
        this.dropValue(c.value, site, true);
      }
    } finally {
      this.releaseExclTagsInValue(c.value);
      c.state = "moved";
      c.gen++;
      this.unlinkCellGcRoot(c, site);
    }
  }

  /**
   * 写前检查抛可恢复故障时清理已接管但尚未写入宿主的非 Loc 拥有右值/实参（D358 / FC-7）：
   * - 仅在 err 为非致命可恢复 Fault 且值非 Loc 时析构，确保单一所有者不变量（Loc 仍由 rt.temps 退栈清理）；
   * - 清理期间若触发二次可恢复故障则按 core/04 §7.6 立即升格 FAULT_DURING_TEARDOWN；
   * - 非 Fault 或致命故障原样重抛、不运行用户钩子。
   */
  private discardValuesOnRecoverableFault(vals: readonly Value[], err: unknown, site: string): never {
    if (err instanceof Fault && !JN_GC_FATAL_FAULT_CODES.has(err.fault)) {
      const owned = vals.filter((x) => !isLoc(x) || x.exclOwned === true);
      if (owned.length > 0) {
        const prevFaulting = this.gcDomain.teardownFaulting;
        const prevInFlight = this.gcDomain.inFlightTeardownFault;
        this.markInFlightTeardownFault(err);
        this.exclTeardownDepth++;
        try {
          for (let i = owned.length - 1; i >= 0; i--) {
            try {
              this.dropValue(owned[i], site);
            } finally {
              this.releaseExclTagsInValue(owned[i]);
            }
          }
        } catch (dropErr) {
          if (
            dropErr instanceof Fault &&
            !JN_GC_FATAL_FAULT_CODES.has(dropErr.fault) &&
            this.isSecondRecoverableTeardownFault(dropErr, err)
          ) {
            throw new Fault(
              "FAULT_DURING_TEARDOWN",
              `写前故障清理右值期间再次触发可恢复故障（原故障 ${dropErr.fault}）：${dropErr.message}`,
              site,
            );
          }
          throw dropErr;
        } finally {
          this.exclTeardownDepth--;
          if (!prevFaulting) {
            this.gcDomain.teardownFaulting = prevFaulting;
            this.gcDomain.inFlightTeardownFault = prevInFlight;
          }
        }
      }
    }
    throw err;
  }

  /** 覆写三步（core/02 §3.1 第 7 条）：先写入新值，再析构旧值；旧值已脱离原宿主，走默认 alreadyTracked=false 与瞬态复合根镜像 */
  assign(c: Cell, v: Value, site: string): void {
    let next: Value;
    try {
      if (c.dead) throw new Violation("UAF", `槽 ${c.name} 的存储已释放`, site);
      this.writeGate(c, "write", site);
      if (c.excl !== undefined) this.checkExclAccess(c.excl, null, "write", 0, Infinity, true, site);
      if (c.state === "alive" && c.value !== null && typeof c.value === "object" && "k" in c.value) {
        if (c.value.k === "vec") this.checkBufExcl(c.value.buf, "write", 0, Infinity, true, site);
        else if (c.value.k === "rec") this.checkRecExcl(c.value, "write", 0, Infinity, true, site);
      }
      next = this.coerceCellWrite(c, v, site);
    } catch (err) {
      if (!c.dead) {
        this.syncDirectShadowBindings(c, c.state === "alive" ? c.value : null, site);
      }
      this.discardValuesOnRecoverableFault([v], err, site);
    }
    const old = c.state === "alive" ? c.value : undefined;
    const hadOld = c.state === "alive";
    const oldGc = this.resolveCellGcType(c);
    c.value = next;
    c.state = "alive";
    c.gen++;
    if (hadOld) {
      try {
        if (c.owned) {
          this.withTransientCompositeRoot(old, oldGc.typeIdx, `<assign_old ${c.name}>`, site, () => {
            this.dropValue(old, site);
          }, oldGc.typeDicts);
        }
      } finally {
        this.releaseExclTagsInValue(old);
      }
    }
  }

  // ---- 位置引用（R0 §1 Loc；core/02 §3.5） -----------------------------------

  loc(c: Cell, path: readonly string[], site: string): Loc {
    this.checkCell(c, site);
    return { k: "loc", cell: c, gen: c.gen, path };
  }

  /** 位置引用的子路径（字段访问不改变根；透传访问凭证 exclTag 但恒不转让 exclOwned 释放权） */
  subLoc(l: Loc, field: string): Loc {
    return {
      k: "loc",
      cell: l.cell,
      gen: l.gen,
      path: [...l.path, field],
      ...(l.root !== undefined ? { root: l.root } : {}),
      ...(l.exclTag !== undefined ? { exclTag: l.exclTag } : {}),
      ...(l.exclBuf !== undefined ? { exclBuf: l.exclBuf } : {}),
      ...(l.exclRec !== undefined ? { exclRec: l.exclRec } : {}),
      ...(l.exclLo !== undefined ? { exclLo: l.exclLo } : {}),
      ...(l.exclHi !== undefined ? { exclHi: l.exclHi } : {}),
      ...(l.exclWhole !== undefined ? { exclWhole: l.exclWhole } : {}),
    };
  }

  private checkLoc(l: Loc, site: string): void {
    if (l.cell.dead) throw new Violation("UAF", `位置 ${l.cell.name} 的存储已释放`, site);
    if (l.cell.gen !== l.gen) {
      throw new Violation("STALE_REF", `位置 ${l.cell.name} 取得后已被移出、覆写或重新分配`, site);
    }
    if (l.cell.state !== "alive") throw new Violation("READ_MOVED", `位置 ${l.cell.name} 已移交`, site);
  }

  /** 经位置引用读 */
  lread(l: Loc, site: string): Value {
    this.checkLoc(l, site);
    this.checkLocExcl(l, "read", site);
    let v: Value = l.cell.arrayBacking !== undefined ? l.cell.arrayBacking.rec.f[l.cell.arrayBacking.key] : l.cell.value;
    for (const f of l.path) v = this.field(v, f, site);
    return v;
  }

  /** 经位置引用写（覆写三步，作用于路径末端；R4 遇 arenaSliceElem 先过单元素写检查点；统一经 coerce 核对，设计卡 FC-5/FC-6；D358 写前失败释放右值） */
  lwrite(l: Loc, v: Value, site: string): void {
    let ab: Cell["arrayBacking"];
    let hostGc: { readonly typeIdx: number; readonly typeDicts?: readonly Value[] };
    try {
      this.checkLoc(l, site);
      this.checkLocExcl(l, "write", site);
      ab = l.cell.arrayBacking;
      if (ab !== undefined) {
        this.writeGate({ k: "loc", cell: ab.hostCell, gen: ab.hostCell.gen, path: ab.hostPath }, "write", site);
        l.cell.value = ab.rec.f[ab.key];
      }
      this.writeGate(l, "write", site);
      if (l.path.length === 0 && l.cell.value !== null && typeof l.cell.value === "object" && "k" in l.cell.value) {
        if (l.cell.value.k === "vec") this.checkBufExcl(l.cell.value.buf, "write", 0, Infinity, true, site);
        else if (l.cell.value.k === "rec") this.checkRecExcl(l.cell.value, "write", 0, Infinity, true, site);
      }
      hostGc = this.resolveCellGcType(l.cell);
    } catch (err) {
      this.discardValuesOnRecoverableFault([v], err, site);
    }
    if (l.path.length === 0) {
      let next: Value;
      try {
        next = this.coerceCellWrite(l.cell, v, site);
      } catch (err) {
        this.discardValuesOnRecoverableFault([v], err, site);
      }
      const old = l.cell.value;
      l.cell.value = next;
      if (ab !== undefined) ab.rec.f[ab.key] = next;
      this.syncDirectShadowBindings(l.cell, next, site);
      try {
        this.withTransientCompositeRoot(old, hostGc.typeIdx, `<lwrite_old ${l.cell.name}>`, site, () => {
          this.dropValue(old, site);
        }, hostGc.typeDicts);
      } finally {
        this.releaseExclTagsInValue(old);
      }
      return;
    }
    let r: Rec;
    let rk: string;
    let old: Value;
    let next: Value;
    try {
      let host: Value = l.cell.value;
      for (const f of l.path.slice(0, -1)) host = this.field(host, f, site);
      const last = l.path[l.path.length - 1] ?? "";
      const dhost = this.deref(host, site);
      if (dhost !== null && typeof dhost === "object" && "k" in dhost && dhost.k === "res" && last === "0") {
        const oldRes = dhost.v;
        (dhost as { v: Value }).v = v;
        this.dropValue(oldRes, site);
        return;
      }
      r = this.recOf(dhost, site);
      rk = resolveRecKey(r, last);
      old = r.f[rk];
      next = this.coerceFieldWrite(r, rk, v, site);
    } catch (err) {
      this.discardValuesOnRecoverableFault([v], err, site);
    }
    r.f[rk] = next;
    if (r.elemCells !== undefined) {
      const idx = Number(rk);
      if (Number.isInteger(idx) && idx >= 0 && idx < r.elemCells.length) {
        r.elemCells[idx]!.value = next;
      }
    }
    const fieldTypeIdx = hostGc.typeIdx > 0 ? resolvePathDescIdx(this.gcDomain, hostGc.typeIdx, l.path, hostGc.typeDicts) : 0;
    this.withTransientCompositeRoot(old, fieldTypeIdx, `<lwrite_old ${l.cell.name}.${l.path.join(".")}>`, site, () => {
      this.dropValue(old, site);
    }, hostGc.typeDicts);
  }

  private dictSlotTy(d: Value | undefined): string | null {
    if (d !== null && d !== undefined && typeof d === "object" && "k" in d && d.k === "tdict") {
      // 运行期 dictOfInst("tup", [...]) 产出 head="tup" + instanceDicts / name="tup<...>"；优先由结构递归生成规范标签（返工 F2）
      if (d.head === "tup" && d.instanceDicts !== undefined && d.instanceDicts.length >= 2) {
        const parts = d.instanceDicts.map((x) => this.dictSlotTy(x) ?? "_");
        if (parts.every((p) => p === "_")) return null;
        return normalizeSlotTy(`(${parts.join(", ")})`);
      }
      if ((d.head === "T?" || d.head === "nul") && d.instanceDicts?.[0] !== undefined) {
        const inner = this.dictSlotTy(d.instanceDicts[0]);
        return inner !== null ? normalizeSlotTy(`${inner}?`) : null;
      }
      if (typeof d.name === "string") return normalizeSlotTy(d.name);
    }
    return null;
  }

  private resolveRecFieldTy(r: Rec, key: string): string | null {
    if (r.t === "[]") {
      if (r.elemTy !== undefined && r.elemTy !== null) return r.elemTy;
      const idx = Number(key);
      if (Number.isInteger(idx) && r.fieldTys !== undefined && idx >= 0 && idx < r.fieldTys.length) {
        return r.fieldTys[idx] ?? null;
      }
      return null;
    }
    const spec = this.types.get(r.t)?.fieldTypes?.[key];
    if (spec === undefined) return null;
    if (typeof spec === "string") return normalizeSlotTy(spec);
    if (typeof spec === "number") return this.dictSlotTy(r.dicts?.[spec]);
    const inner = this.dictSlotTy(r.dicts?.[spec.tp]);
    return inner !== null ? normalizeSlotTy(`${inner}?`) : null;
  }

  /** 元组写入无声明标签位置（设计卡 §0.4.3 “不核对”位）时剥离源 fieldTys，避免源窄分量标签被当作目标声明继续核对（返工 F3） */
  private stripTupleFieldTys(v: Value): Value {
    if (v === null || typeof v !== "object" || !("k" in v) || v.k !== "rec" || v.t !== "[]") return v;
    if (v.elemTy !== undefined && v.elemTy !== null) return v;
    let changed = v.fieldTys !== undefined;
    const nextF: Record<string, Value> = {};
    for (const [k, fv] of Object.entries(v.f)) {
      const stripped = this.stripTupleFieldTys(fv);
      if (stripped !== fv) changed = true;
      nextF[k] = stripped;
    }
    if (!changed) return v;
    return {
      k: "rec",
      t: "[]",
      f: nextF,
      res: v.res,
      mv: new Set(v.mv),
      ...(v.dicts !== undefined ? { dicts: v.dicts } : {}),
    };
  }

  /** 无声明标签槽（设计卡 §0.4.3 “不核对”位或 4 参数手调 rt.decl）兜底：
   *  仅核对标量族（整数 / 浮点 / bool / char / 非标量），绝不按现值推断位宽或符号（返工 F3） */
  private coerceAgainstExisting(old: Value, v: Value, site: string): Value {
    if (v === null) return v;
    if (isInt(old)) {
      if (isInt(v)) return v;
      throw new TypeConfusion(`jrt：${describe(v)} 不能写入整数槽（现值 ${describe(old)}）@${site}`);
    }
    if (typeof old === "number") {
      if (typeof v === "number") return v;
      if (isInt(v) && v.w === null) return this.coerceFloatLitForType("f64", v);
      throw new TypeConfusion(`jrt：${describe(v)} 不能写入浮点槽（现值 ${describe(old)}）@${site}`);
    }
    if (typeof old === "boolean") {
      if (typeof v === "boolean") return v;
      throw new TypeConfusion(`jrt：${describe(v)} 不能写入 bool 槽（现值 ${describe(old)}）@${site}`);
    }
    if (isChar(old)) {
      if (isChar(v)) return v;
      throw new TypeConfusion(`jrt：${describe(v)} 不能写入 char 槽（现值 ${describe(old)}）@${site}`);
    }
    return this.stripTupleFieldTys(v);
  }

  /** 顶层槽位写入统一入口（assign / 顶层 lwrite / swapWriteLoc / arena write_single 共用，设计卡 FC-5） */
  coerceCellWrite(c: Cell, v: Value, site: string): Value {
    if (c.ty !== null) return this.coerce(v, c.ty, site);
    if (c.state === "alive") return this.coerceAgainstExisting(c.value, v, site);
    return this.stripTupleFieldTys(v);
  }

  /** 记录/元组/定长数组字段写入统一入口（lwrite / swapWriteLoc / arena write_single 共用，设计卡 FC-6） */
  coerceFieldWrite(r: Rec, key: string, v: Value, site: string): Value {
    const rk = resolveRecKey(r, key);
    const ty = this.resolveRecFieldTy(r, rk);
    if (ty !== null) return this.coerce(v, ty, site);
    return this.coerceAgainstExisting(r.f[rk], v, site);
  }

  private resolveTargetLoc(v: Value, site: string): Loc {
    if (!isLoc(v)) throw new TypeConfusion(`jrt：期望可变位置，得到 ${describe(v)} @${site}`);
    let cur = v;
    while (cur.path.length === 0 && isLoc(cur.cell.value)) {
      this.checkLoc(cur, site);
      cur = cur.cell.value;
    }
    return cur;
  }

  /** std.mem 白盒位置替换写：不析构旧值，直接交回旧值（surface/03 §6.1 单次析构保证；统一经 coerce 核对；dropRhsOnFault 仅 memReplace 开启防 memSwap 误释活槽） */
  swapWriteLoc(l0: Value, v: Value, site: string, dropRhsOnFault = false): Value {
    let l: Loc;
    try {
      l = this.resolveTargetLoc(l0, site);
      this.checkLoc(l, site);
      this.writeGate(l, "write", site);
    } catch (err) {
      if (dropRhsOnFault) this.discardValuesOnRecoverableFault([v], err, site);
      throw err;
    }
    if (l.path.length === 0) {
      let next: Value;
      try {
        next = this.coerceCellWrite(l.cell, v, site);
      } catch (err) {
        if (dropRhsOnFault) this.discardValuesOnRecoverableFault([v], err, site);
        throw err;
      }
      const old = l.cell.value;
      l.cell.value = next;
      this.syncDirectShadowBindings(l.cell, next, site);
      return old;
    }
    let r: Rec;
    let rk: string;
    let old: Value;
    let next: Value;
    try {
      let host: Value = l.cell.value;
      for (const f of l.path.slice(0, -1)) host = this.field(host, f, site);
      const last = l.path[l.path.length - 1] ?? "";
      const dhost = this.deref(host, site);
      if (dhost !== null && typeof dhost === "object" && "k" in dhost && dhost.k === "res" && last === "0") {
        const oldRes = dhost.v;
        (dhost as { v: Value }).v = v;
        this.dropValue(oldRes, site);
        return;
      }
      r = this.recOf(dhost, site);
      rk = resolveRecKey(r, last);
      if (r.mv.has(rk)) throw new Violation("READ_MOVED", `字段 ${r.t}.${rk} 已移出`, site);
      old = r.f[rk];
      next = this.coerceFieldWrite(r, rk, v, site);
    } catch (err) {
      if (dropRhsOnFault) this.discardValuesOnRecoverableFault([v], err, site);
      throw err;
    }
    r.f[rk] = next;
    return old;
  }

  /** std.mem.swap<T>(mut a: T, mut b: T) -> void（surface/03 §6.1；先过双端写关口防半交换） */
  memSwap(a0: Value, b0: Value, site: string): Value {
    const la = this.resolveTargetLoc(a0, site);
    const lb = this.resolveTargetLoc(b0, site);
    this.checkLoc(la, site);
    this.checkLoc(lb, site);
    this.writeGate(la, "write", site);
    this.writeGate(lb, "write", site);
    const valA = this.lread(la, site);
    const valB = this.lread(lb, site);
    this.swapWriteLoc(la, valB, site, false);
    this.swapWriteLoc(lb, valA, site, false);
    return undefined;
  }

  /** std.mem.replace<T>(mut dest: T, own src: T) -> T（surface/03 §6.1） */
  memReplace(dest0: Value, src0: Value, site: string): Value {
    const newVal = isLoc(src0) ? this.take(src0, site) : src0;
    return this.swapWriteLoc(dest0, newVal, site, true);
  }

  /** std.mem.take<T>(mut dest: T?) -> T?（surface/03 §6.1） */
  memTake(dest0: Value, site: string): Value {
    return this.memReplace(dest0, null, site);
  }

  // ---- 记录、枚举、堆块 -------------------------------------------------------

  /** 构造事务（core/02 §3.2 第 3 条）：调用方先把初始化式全部求值到 init，再调用本函数 */
  rec(t: string, init: Record<string, Value>, site: string, dicts?: readonly Value[]): Rec {
    const desc = this.types.get(t);
    const res = desc?.hook != null ? this.newRes("inst", t, site) : null;
    return { k: "rec", t, f: { ...init }, res, mv: new Set(), dicts };
  }

  enumv(t: string, v: string, p: Value[], dicts?: readonly Value[]): EnumV {
    return { k: "enum", t, v, p, dicts };
  }

  private recOf(v: Value, site: string): Rec {
    if (v !== null && typeof v === "object" && "k" in v && v.k === "rec") return v;
    throw new TypeConfusion(`jrt：期望记录，得到 ${describe(v)} @${site}`);
  }

  /** `?.` 多跳链式读（D374 / Q1 方案 A2）：根宿主一次定位，逐段判空走 subLoc 下钻，仅在最终叶子调用 use，中间 UniqueMove 零浅复制 */
  optChainPath(p: Value, names: readonly string[], site: string): Value {
    let cur: Value = p;
    for (const name of names) {
      if (this.val(cur, site) === null) return null;
      cur = isLoc(cur) ? this.subLoc(cur, name) : this.field(cur, name, site);
    }
    if (this.val(cur, site) === null) return null;
    return isLoc(cur) ? this.use(cur, site) : cur;
  }

  /** `?.` 单段读：委托单一入口 optChainPath（保留外部/单测接口） */
  optChain(p: Value, name: string, site: string): Value {
    return this.optChainPath(p, [name], site);
  }

  /** 字段读：heap 自动脱壳一层（core/02 §2.5） */
  field(v: Value, name: string, site: string): Value {
    const base = this.deref(v, site);
    if (base !== null && typeof base === "object" && "k" in base && base.k === "res") {
      if (base.mv === true) throw new Violation("READ_MOVED", `Result 的载荷已移出`, site);
      return base.v;
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "enum") {
      if (base.mv?.has(name) === true) throw new Violation("READ_MOVED", `枚举 ${base.t}.${base.v} 的载荷 ${name} 已移出`, site);
      return base.p[Number(name)];
    }
    const r = this.recOf(base, site);
    const rk = resolveRecKey(r, name);
    if (r.mv.has(rk)) throw new Violation("READ_MOVED", `字段 ${r.t}.${rk} 已移出`, site);
    return r.f[rk];
  }

  /** 钩子体内 own self.f（core/02 §3.4 第 5 条）：第 2 阶段跳过该字段 */
  moveField(v: Value, name: string, site: string): Value {
    const host = this.deref(v, site);
    // 台账 D155：Result 的载荷位置（own 模式的 ok(own g) / err(own e)）同一入口
    if (host !== null && typeof host === "object" && "k" in host && host.k === "res") {
      if (host.mv === true) throw new Violation("READ_MOVED", `Result 的载荷已移出`, site);
      host.mv = true;
      return host.v;
    }
    // 台账 D148：枚举载荷位置（own 模式绑定，core/02 §4.3 + F3）与记录字段同一语义——槽置 Moved，宿主析构跳过它
    if (host !== null && typeof host === "object" && "k" in host && host.k === "enum") {
      if (host.mv?.has(name) === true) throw new Violation("READ_MOVED", `枚举 ${host.t}.${host.v} 的载荷 ${name} 已移出`, site);
      (host.mv ??= new Set()).add(name);
      return host.p[Number(name)];
    }
    const r = this.recOf(host, site);
    const rk = resolveRecKey(r, name);
    if (r.mv.has(rk)) throw new Violation("READ_MOVED", `字段 ${r.t}.${rk} 已移出`, site);
    r.mv.add(rk);
    return r.f[rk];
  }

  /** new heap：操作数已求值完成后分配堆块（core/02 §2.2.1、§3.2 第 3 条） */
  box(
    t: string,
    v: Value,
    site: string,
    innerTy: string | null = null,
    concreteGcTypeIdx = 0,
    typeDicts?: readonly Value[],
  ): Box {
    const norm = normalizeSlotTy(innerTy);
    const val = norm !== null ? this.coerce(v, norm, site) : v;
    const res = this.newRes("box", t, site);
    const cell = new Cell(this.nextId++, `heap ${t}`, val, "alive", true, site, norm);
    cell.gcElemTypeIdx = concreteGcTypeIdx;
    cell.gcElemTypeDicts = typeDicts;
    const b: Box = { k: "box", res, cell, gcTypeIdx: concreteGcTypeIdx, ...(typeDicts !== undefined ? { typeDicts } : {}) };
    if (this.prof !== null) this.prof.onHeapBoxAlloc(b, res.id, this.splitValueBytes(val, norm));
    return b;
  }

  /** 唯一 ArenaGuardV 解包入口（设计卡 FC-1 / FC-2）：保留守卫与底层块存活校验，不解包 handle/fence borrow guard 与 box/gc/arena_ptr */
  private unwrapArenaGuard(v: Value, site: string): Value {
    if (isArenaGuard(v)) {
      if (!v.res.live) {
        throw new Violation("UAF", `Arena 读/写守卫（分配于 ${v.res.site}）已释放`, site);
      }
      if (v.view !== null) {
        if (v.view.arenaChunk !== undefined && v.view.arenaChunk !== null && v.view.arenaChunk.freed) {
          throw new Violation("UAF", `Arena 视图所属底层块 #${v.view.arenaChunk.id} 已释放`, site);
        }
        return v.view;
      }
      return this.lread(v.at, site);
    }
    return v;
  }

  /** heap 解引用：堆块须存活 */
  deref(v: Value, site: string): Value {
    if (v !== null && typeof v === "object" && "k" in v) {
      if (v.k === "box") {
        if (!v.res.live) throw new Violation("UAF", `堆块 ${v.res.type}（分配于 ${v.res.site}）已释放`, site);
        if (this.prof !== null) this.prof.onSingleHopAccess(v);
        return v.cell.value;
      }
      if (v.k === "gc") {
        const inner = gcDerefVal(v, site);
        if (this.prof !== null) this.prof.onSingleHopAccess(v.obj);
        return inner;
      }
      if (v.k === "loc") return this.deref(this.lread(v, site), site);
      // guard 透明投射（§2.2）：Arena 守卫统一经 unwrapArenaGuard 解包，其余穿过 guard 落在被借对象上
      if (v.k === "guard") {
        if (v.chan === "arena") return this.deref(this.unwrapArenaGuard(v, site), site);
        return this.deref(this.lread(v.at, site), site);
      }
    }
    return v;
  }

  /** 堆块内容的位置引用 */
  boxLoc(b: Box, site: string, host?: Value): Loc {
    if (!b.res.live) throw new Violation("UAF", `堆块 ${b.res.type} 已释放`, site);
    if (this.prof !== null) this.prof.onSingleHopAccess(b);
    // 堆块内容的位置回指持有这个 `heap T` 的单元（RF-6）：围栏根是 `x: heap T` 时，经内容位置的写要被 `x` 上的计数拦住
    const root = host === undefined ? null : this.gateRoot(host);
    return root !== null && root !== b.cell ? { k: "loc", cell: b.cell, gen: b.cell.gen, path: [], root } : { k: "loc", cell: b.cell, gen: b.cell.gen, path: [] };
  }

  /**
   * `new heap fn[…]`：环境盒单元（own/copy 捕获的拥有值、借用捕获的位置引用），
   * 随堆块释放逐个析构（S1.3 jrt 侧；next/01 §2.2 环境盒）
   */
  envCell(name: string, v: Value, owned: boolean, site: string, ty: string | null = null): Cell {
    const norm = normalizeSlotTy(ty);
    let val = v;
    if (norm !== null) {
      if (isLoc(val)) {
        const base = norm.endsWith("?") ? norm.slice(0, -1) : norm;
        if (norm === "guard" || parseTupleSlotTy(base) !== null) val = this.coerce(val, norm, site);
        else this.coerce(this.lread(val, site), norm, site);
      } else if (val !== undefined) {
        val = this.coerce(val, norm, site);
      }
    }
    return new Cell(this.nextId++, `fn env ${name}`, val, "alive", owned, site, norm);
  }

  /** 堆闭包装箱：环境盒挂进堆块值，dropValue 经 hfn 析构环境 */
  boxFn(fn: (...args: Value[]) => Value, env: Cell[], site: string, envTypeIdx = 0, typeDicts?: readonly Value[]): Box {
    const hfn: HfnV = { k: "hfn", fn, env, envTypeIdx, ...(typeDicts !== undefined ? { dicts: typeDicts } : {}) };
    return this.box("fn", hfn, site, null, envTypeIdx, typeDicts);
  }

  /**
   * 64 位类型指纹（next/01 §3.2.1）：(fnv1a32(PkgModKey) << 32) | fnv1a32(CanonicalTypeKey)。
   * 已由 defineType / defineEnum / defineError 登记的类型直接取登记 id；内建与缺省类型按公式计算。
   */
  typeId(name: string): bigint {
    const meta = this.typeMeta.get(name);
    if (meta !== undefined) return meta.id;
    const isBuiltin =
      isIntTy(name) ||
      name === "f32" ||
      name === "f64" ||
      name === "bool" ||
      name === "char" ||
      name === "void" ||
      name === "str" ||
      name === "literal" ||
      name === "String" ||
      name === "AnyError" ||
      name === "BoundsError" ||
      name === "CastError" ||
      name === "StrError" ||
      name === "Ordering" ||
      name === "Range" ||
      name === "RangeInclusive" ||
      name.startsWith("Vec<") ||
      name.startsWith("[") ||
      name.startsWith("heap ") ||
      name.startsWith("arena<") ||
      name.startsWith("arena(mut)<") ||
      name.startsWith("arena ") ||
      name.startsWith("(");
    const pkgMod = isBuiltin ? "builtin" : "<main>";
    return BigInt.asUintN(64, (fnv1a32(pkgMod) << 32n) | fnv1a32(name));
  }

  private layoutOfName(name: string): { size: bigint; align: bigint } {
    const meta = this.typeMeta.get(name);
    if (meta !== undefined) return { size: meta.size, align: meta.align };
    switch (name) {
      case "void":
        return { size: 0n, align: 1n };
      case "bool":
      case "i8":
      case "u8":
        return { size: 1n, align: 1n };
      case "i16":
      case "u16":
        return { size: 2n, align: 2n };
      case "i32":
      case "u32":
      case "f32":
      case "char":
        return { size: 4n, align: 4n };
      case "i64":
      case "u64":
      case "isize":
      case "usize":
      case "f64":
        return { size: 8n, align: 8n };
      case "str":
      case "literal":
      case "[]":
      case "fn":
        return { size: 16n, align: 8n };
      case "String":
        return { size: 16n, align: 8n };
      default:
        if (name.startsWith("Vec<")) return { size: 24n, align: 8n };
        if (name.startsWith("heap ")) return { size: 8n, align: 8n };
        // 无 typeQuery 兜底布局（唯一真值为 sema/type_id.ts evalLayout：arena str / arena []T 为 24B，单对象为 16B）
        if (name.startsWith("arena<str>") || name.startsWith("arena<[]") || name.startsWith("arena(mut)<[]")) {
          return { size: 24n, align: 8n };
        }
        if (name.startsWith("arena<") || name.startsWith("arena(mut)<") || name.startsWith("arena ")) {
          return { size: 16n, align: 8n };
        }
        return { size: 8n, align: 8n };
    }
  }

  /**
   * 泛型实例化类型字典与见证字典（next/01 §3.2 / §3.4）：由实参值推导具体类型名、布局与谓词位，
   * 并携带形参 Trait 约束允许调用的方法白名单 `allowedMethods`（null 表示未受静态本地约束限制）。
   * 值给不出类型信息（形参未以裸 `T` 出现）时 name 为 null —— 谓词位按不可知假处理。
   */
  dictOf(v: Value, site: string, allowedMethods?: readonly string[] | null, nameHint?: string | null): TypeDict {
    const allowed = allowedMethods != null ? new Set(allowedMethods) : null;
    const name = nameHint ?? this.valueTypeName(v, site);
    if (name === null) {
      return this.withTy({ k: "tdict", name: null, id: 0n, size: 0n, align: 1n, trivialCopy: false, needsDrop: false, allowedMethods: allowed }, null, "?");
    }
    const st = v !== undefined ? this.valueStorage(v, site) : this.nameStorage(name);
    const { size, align } = this.layoutOfName(name);
    const d: TypeDict = {
      k: "tdict",
      name,
      id: this.typeId(name),
      size,
      align,
      trivialCopy: st === "trivial",
      needsDrop: st === "unique" || st === "shared",
      allowedMethods: allowed,
      head: name,
    };
    // R9-B2：标识符名（标量、非泛型名义类型）即具体类型；其余（`Vec<i64>` 等按值猜出的名字）不明
    return this.withTy(d, /^[A-Za-z_][A-Za-z0-9_]*(~[^<>\[\]() ,]*)?$/.test(name) ? { kind: "TypeName", path: [name], segArgs: [[]] } : null, `N:${name}`);
  }

  dictOfType(name: string | null, site: string, allowedMethods?: readonly string[] | null, tmpl?: string): TypeDict {
    const d = this.dictOf(undefined, site, allowedMethods, name);
    // 叶子字典：标识符名即具体类型（dictOf 已挂）；`dyn X` 等由 gen 给出完整模板
    return tmpl !== undefined && name !== null ? this.withTy(d, this.parseTmpl(tmpl), `T:${tmpl}`) : d;
  }

  private parseTmpl(tmpl: string): unknown {
    let t = this.tmplCache.get(tmpl);
    if (t === undefined) {
      t = JSON.parse(tmpl) as unknown;
      this.tmplCache.set(tmpl, t);
    }
    return t;
  }

  /** 子字典 → 具体类型：TypeDict 取 ty；常量位 IntV 代入为整数字面量 */
  private kidTy(k: Value): { ty: unknown; key: string } | null {
    if (k !== null && typeof k === "object" && "k" in k) {
      if (k.k === "tdict") return k.ty !== undefined && k.ty !== null ? { ty: k.ty, key: k.tkey ?? "?" } : null;
      if (k.k === "int") return { ty: { kind: "TypeConstArg", expr: { kind: "LiteralExpr", litKind: "int", value: `${k.v}` } }, key: `#${k.v}` };
    }
    return null;
  }

  /** 一阶模板代入：`{kind:"$hole", i}` 换成第 i 个子字典的具体类型；任一子类型不明则整体不明 */
  private fillTmpl(tmpl: string, kids: readonly Value[]): { ty: unknown; key: string } | null {
    const kt = kids.map((k) => this.kidTy(k));
    if (kt.some((x) => x === null)) return null;
    const go = (x: unknown): unknown => {
      if (Array.isArray(x)) return x.map(go);
      if (x !== null && typeof x === "object") {
        const o = x as Record<string, unknown>;
        if (o.kind === "$hole") return kt[o.i as number]!.ty;
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(o)) out[key] = go(o[key]);
        return out;
      }
      return x;
    };
    return { ty: go(this.parseTmpl(tmpl)), key: `${tmpl}(${kt.map((x) => x!.key).join(",")})` };
  }

  /** 挂上具体类型，并在查询器已注入时用它改写 size/align/id/predMask（唯一真值） */
  private withTy(d: TypeDict, ty: unknown, key: string): TypeDict {
    if (this.typeQuery === null) return { ...d, ty, tkey: key };
    if (ty === null || ty === undefined) {
      return { ...d, ty: null, tkey: key, layoutKnown: false, idKnown: false, predMaskKnown: false };
    }
    let m = this.tyMetaCache.get(key);
    if (m === undefined) {
      const l = this.typeQuery.layout(ty);
      let id = -1n;
      try {
        id = this.typeQuery.typeId(ty);
      } catch {
        id = -1n;
      }
      const predMask = this.typeQuery.predMask !== undefined ? this.typeQuery.predMask(ty) : null;
      m = { layout: l !== null ? { size: BigInt(l.size), align: BigInt(l.align) } : null, id, predMask };
      this.tyMetaCache.set(key, m);
    }
    return {
      ...d,
      ty,
      tkey: key,
      size: m.layout?.size ?? -1n,
      align: m.layout?.align ?? -1n,
      id: m.id,
      layoutKnown: m.layout !== null,
      idKnown: m.id >= 0n,
      ...(m.predMask !== null ? { predMask: m.predMask } : {}),
      predMaskKnown: m.predMask !== null,
    };
  }

  /** S3-Spin-2（R03 §3.2 槽 10）：泛型体内 `@spin if T is <Pred>` 读取 `JnTypeDict.pred_mask`，不可求时失败关闭抛 Unrunnable */
  tdPredMask(d: TypeDict, site: string): number {
    if (d.predMaskKnown !== true || d.predMask === undefined) {
      throw new Unrunnable(`jrt：类型字典 ${d.name ?? "?"} 求不出 pred_mask（无具体类型或谓词推迟） @${site}`);
    }
    return d.predMask;
  }

  /** R9-B2：泛型体内 `sizeof<T>()`/`alignof<T>()`/`typeid<T>()` 读字典——求不出即不可执行 */
  tdq(d: TypeDict, prop: "size" | "align" | "id", site: string): bigint {
    if (this.typeQuery !== null) {
      const known = prop === "id" ? d.idKnown === true : d.layoutKnown === true;
      if (!known) throw new Unrunnable(`jrt：类型字典 ${d.name ?? "?"} 求不出 ${prop}（无具体类型或无静态布局） @${site}`);
    }
    return d[prop];
  }

  /** R7-B2：泛型名义类型的字典（`W<i32>` → name "W<i32>" + instanceDicts [i32 字典]）——
      bound 泛型形参 `T := W<i32>` 的字典携带 impl 层实参，`T.f()` 经此取回。
      R8：meta 由发射侧 evalLayout 给出（唯一布局真值），缺省回退按名查表 */
  dictOfInst(
    name: string,
    instDicts: readonly Value[],
    site: string,
    allowedMethods?: readonly string[] | null,
    meta?: { size: bigint; align: bigint } | null,
    tmpl?: string,
  ): TypeDict {
    const full = instDicts.length > 0
      ? `${name}<${instDicts.map((d) => this.dictName(d)).join(",")}>`
      : name;
    const d0 = this.dictOf(undefined, site, allowedMethods, full);
    const d: TypeDict = {
      ...d0,
      ...(meta !== null && meta !== undefined ? { size: meta.size, align: meta.align } : {}),
      instanceDicts: instDicts,
      head: name,
    };
    const filled = tmpl !== undefined ? this.fillTmpl(tmpl, instDicts) : null;
    return this.withTy(d, filled?.ty ?? null, filled?.key ?? `?:${full}`);
  }

  /** R7-B2：转发外层字典但换见证白名单（调用方 bound 与被调 bound 不同时换壳） */
  withAllowed(td: TypeDict, allowedMethods: readonly string[] | null): TypeDict {
    return { ...td, allowedMethods: allowedMethods === null ? null : new Set(allowedMethods) };
  }

  /** 字典名：TypeDict 取 name，常量位 IntV 取其数值文本（`W<i32,3>` 序列化）；无名或非法实参抛 Unrunnable（台账 D217，不给共享 `"?"`） */
  private dictName(d: Value): string {
    if (d !== null && typeof d === "object" && "k" in d) {
      if (d.k === "tdict") {
        if (d.name === null) throw new Unrunnable("泛型实例类型字典缺少子类型字典名");
        return d.name;
      }
      if (d.k === "int") return `${d.v}`;
    }
    throw new Unrunnable("泛型实例类型字典包含无法序列化的实参");
  }

  /** R7-B2：定长数组 `[N]T` 的字典——布局 = N × 元素布局（`sizeof<[2]T>` 须给出 2*sizeof<T>） */
  dictOfArr(n: Value, elem: TypeDict, site: string, allowedMethods?: readonly string[] | null): TypeDict {
    const nv = this.val(n, site);
    const len = isInt(nv) ? nv.v : typeof nv === "bigint" ? nv : 0n;
    if (elem.name === null) throw new Unrunnable(`定长数组字典缺少元素类型名 @${site}`);
    const name = `[${len}]${elem.name}`;
    const d: TypeDict = {
      k: "tdict",
      name,
      id: this.typeId(name),
      size: len * elem.size,
      align: elem.align,
      trivialCopy: elem.trivialCopy,
      needsDrop: elem.needsDrop,
      allowedMethods: allowedMethods == null ? null : new Set(allowedMethods),
      instanceDicts: [elem],
      head: "arr",
      arrLen: len,
    };
    const et = this.kidTy(elem);
    return this.withTy(d, et !== null ? { kind: "TypeArray", len: `${len}`, elem: et.ty } : null, `[${len}]${et?.key ?? "?"}`);
  }

  /** R7-B2 / D193 / D215：按字典名折算类型集候选序号（词边界归一 isize/usize）；失配或 name === null 均抛 Unrunnable（不再静默回落下标 0） */
  tsIndexOfName(name: string | null, candidates: readonly string[]): number {
    if (name === null) {
      throw new Unrunnable(`类型集分派缺少运行期类型字典名（候选：[${candidates.join(", ")}]）`);
    }
    const norm = name.replace(/\bisize\b/g, "i64").replace(/\busize\b/g, "u64");
    const i = candidates.indexOf(norm);
    if (i < 0) {
      throw new Unrunnable(`类型集候选失配：字典名 \`${name}\` 不在候选 [${candidates.join(", ")}] 中`);
    }
    return i;
  }

  /**
   * 计算运行期值 `v` 在规范化排序后的类型集候选列表 `candidates` 中的候选序号 `__ts_T`（P-17 §2.4 规则 4）。
   */
  tsIndexOf(v: Value, candidates: readonly string[], site: string): number {
    const raw = this.valueTypeName(v, site);
    if (raw === null) return 0;
    const norm = raw === "isize" ? "i64" : raw === "usize" ? "u64" : raw;
    const idx = candidates.indexOf(norm);
    if (idx >= 0) return idx;
    const rawIdx = candidates.indexOf(raw);
    return rawIdx >= 0 ? rawIdx : 0;
  }

  private nameStorage(name: string): "trivial" | "shared" | "unique" {
    if (
      isIntTy(name) ||
      name === "f32" ||
      name === "f64" ||
      name === "bool" ||
      name === "char" ||
      name === "void" ||
      name === "str" ||
      name === "literal" ||
      name === "Ordering"
    ) {
      return "trivial";
    }
    if (name === "String" || name.startsWith("gc ") || name.startsWith("gc<")) return "shared";
    if (name.startsWith("gc(weak)")) return "trivial";
    if (name.startsWith("arena<") || name.startsWith("arena(mut)<") || name.startsWith("arena ")) return "trivial";
    if (name.startsWith("raw<") || name.startsWith("raw(mut)<") || name.startsWith("raw ") || name.startsWith("raw(mut) ")) return "trivial";
    if (name.startsWith("Vec<") || name.startsWith("SlotBuf<") || name.startsWith("InlineBuf<") || name.startsWith("heap ") || name === "AnyError") {
      return "unique";
    }
    const desc = this.types.get(name);
    if (desc?.hook != null) return "unique";
    return "trivial";
  }

  /** 值的具体类型名（type_id 推导与 dyn 分发的诊断用）：位置与堆壳透明穿透 */
  private valueTypeName(v: Value, site: string): string | null {
    const d = this.deref(this.val(v, site), site);
    if (d === null || typeof d !== "object" || !("k" in d)) {
      if (typeof d === "boolean") return "bool";
      if (typeof d === "number") return "f64";
      if (typeof d === "bigint") return "i64";
      return null;
    }
    switch (d.k) {
      case "rec":
        return d.t;
      case "enum":
        return d.t;
      case "str":
        return d.lit === true ? "literal" : "String";
      case "strbuf":
        return "StringBuf";
      case "vec":
        return `Vec<${d.t}>`;
      case "slotbuf":
        return `SlotBuf<${d.t}>`;
      case "inlinebuf":
        return `InlineBuf<${d.t}, ${d.cap}>`;
      case "int":
        return d.w ?? "i64";
      case "char":
        return "char";
      case "hfn":
        return "fn";
      case "handle":
      case "guard":
        return null;
      case "view":
        return d.sb !== null ? "str" : "[]";
      default:
        return null;
    }
  }

  /** 值存储类的最小判定（字典谓词位用）：trivial=按位可复制；shared=计数；unique=移动 */
  private valueStorage(v: Value, site: string): "trivial" | "shared" | "unique" {
    const raw = this.val(v, site);
    if (isGcRef(raw)) return "shared";
    if (isGcWeak(raw) || isArenaPtr(raw)) return "trivial";
    const d = this.deref(raw, site);
    if (d === null || d === undefined || typeof d !== "object" || !("k" in d)) return "trivial";
    switch (d.k) {
      case "int":
      case "char":
      case "view":
      case "res":
        return "trivial";
      case "str":
        return "shared";
      case "hfn":
      case "tdict":
        return "trivial";
      default:
        return "unique";
    }
  }

  /**
   * `x.try_as<T>()` 的 dyn 向下转型（next/01 §2.3 的函数调用形态）：具体类型名相符时
   * ok(借用位置)——栈 dyn 给宿主位置、`heap dyn` 给 pointee 位置；不符 err(CastError)。
   */
  dynCast(place: Value, name: string, site: string): ResV {
    const v = this.val(place, site);
    const e = this.deref(v, site);
    const hit = e !== null && typeof e === "object" && "k" in e && e.k === "rec" && e.t === name;
    if (!hit) return this.err(this.enumv("CastError", "OutOfRange", []));
    if (isBox(v)) return this.ok(this.boxLoc(v, site, place));
    if (isGcRef(v)) return this.ok(gcRetain(v, site, this.gcHost, "copy"));
    return this.ok(isLoc(place) ? place : this.tmpBorrow(e, site));
  }

  // ---- 复制（R0 §1：TrivialCopy 按值，SharedValue 计数加一；复合值中途溢出原子回滚） ---

  copy(v: Value, site = "<copy>", depth = 0): Value {
    if (v === null || typeof v !== "object") return v;
    switch (v.k) {
      case "rec": {
        if (v.excl !== undefined) this.checkRecExcl(v, "read", 0, Infinity, true, site);
        const entries = Object.entries(v.f);
        if (this.prof !== null) {
          if (depth === 0) this.prof.onAggCopyInstance();
          this.prof.onAggCopyFields(entries.length);
        }
        const copied: [string, Value][] = [];
        try {
          for (const [n, x] of entries) {
            copied.push([n, this.copy(x, site, depth + 1)]);
          }
        } catch (err) {
          // GC-D2 / FC-2：复合值复制中途触发 REFCOUNT_OVERFLOW 时回滚前序已 retain 的字段，零幽灵计数
          for (let i = copied.length - 1; i >= 0; i--) {
            this.dropValue(copied[i]![1], site);
          }
          throw err;
        }
        return {
          k: "rec",
          t: v.t,
          f: Object.fromEntries(copied),
          res: v.res,
          mv: new Set(v.mv),
          dicts: v.dicts,
          ...(v.fieldTys !== undefined ? { fieldTys: v.fieldTys } : {}),
          ...(v.elemTy !== undefined ? { elemTy: v.elemTy } : {}),
        };
      }
      case "enum": {
        if (this.prof !== null) {
          if (depth === 0) this.prof.onAggCopyInstance();
          this.prof.onAggCopyFields(v.p.length);
        }
        const copied: Value[] = [];
        try {
          for (const x of v.p) copied.push(this.copy(x, site, depth + 1));
        } catch (err) {
          for (let i = copied.length - 1; i >= 0; i--) {
            this.dropValue(copied[i], site);
          }
          throw err;
        }
        return {
          k: "enum",
          t: v.t,
          v: v.v,
          p: copied,
          dicts: v.dicts,
          ...(v.mv !== undefined ? { mv: new Set(v.mv) } : {}),
          ...(v.anyError === true ? { anyError: true } : {}),
        };
      }
      case "res":
        // 台账 D329：Result 复制产出独立包装并复制载荷，避免多槽按引用共享同一包装被移出标记交叉改写
        return v.mv === true
          ? { k: "res", ok: v.ok, v: v.v, mv: true }
          : { k: "res", ok: v.ok, v: this.copy(v.v, site, depth + 1) };
      case "str":
        if (v.sb.res !== null) v.sb.res.rc++;
        return { k: "str", sb: v.sb, ...(v.lit === true ? { lit: true as const } : {}) };
      case "gc":
        return gcRetain(v, site, this.gcHost, "copy");
      case "gc_weak":
        return { k: "gc_weak", entryIdx: v.entryIdx, gen: v.gen, domain: v.domain };
      case "gc_guard":
        return this.assertion(`隐式 gc 守卫不可复制 @${site}`);
      case "hfn":
        // 栈闭包带 gc 借用捕获守卫时，复制剥离 env 仅传递纯函数体，守卫留在原槽/调用级临时按 LIFO 释放（仿 D304）
        return v.stackGuard === true ? v.fn : v;
      case "view": {
        if (v.sb === null && v.exclTag !== undefined) {
          const mode: "read" | "write" = v.exclTag.kind === "mut" ? "write" : "read";
          this.checkExclAccess(v.exclTag.carrier, v.exclTag, mode, v.lo, v.hi, v.exclTag.wholeCarrier, site);
          const child = this.pushExclTag(v.exclTag.carrier, v.exclTag, v.exclTag.kind, v.lo, v.hi, v.exclTag.wholeCarrier, site);
          return { ...v, exclTag: child };
        }
        return v;
      }
      case "loc": {
        if (v.exclOwned === true && v.exclTag !== undefined) {
          const mode: "read" | "write" = v.exclTag.kind === "mut" ? "write" : "read";
          this.checkExclAccess(v.exclTag.carrier, v.exclTag, mode, v.exclTag.lo, v.exclTag.hi, v.exclTag.wholeCarrier, site);
          const child = this.pushExclTag(v.exclTag.carrier, v.exclTag, v.exclTag.kind, v.exclTag.lo, v.exclTag.hi, v.exclTag.wholeCarrier, site);
          return { ...v, exclTag: child, exclOwned: true };
        }
        return v;
      }
      case "guard":
        // 设计卡 D304（候选 a）+ P-38 单一持有者不变量：Arena 守卫派生复制产出独立子标签视图/内层值，原守卫绑定在词法出口释放一次 KR 与根标签；
        // 非 Arena 守卫（handle / fence）属 UniqueMove，保持原样使非法复制触发 DOUBLE_DROP
        if (v.chan === "arena") {
          return v.view !== null ? this.copy(v.view, site, depth + 1) : this.copy(this.deref(v, site), site, depth + 1);
        }
        return v;
      default:
        // 视图、位置引用按位复制；Box / Vec 为 UniqueMove，复制即句柄重复（检查器拒绝的写法，
        // 参考执行照做，后续双重析构即 V1；R0 §2）
        return v;
    }
  }

  // ---- 析构（core/02 §3.2；R0 §4；JRT-INV-1 机制 2 与机制 4） ---------------------

  /**
   * 批量脱离容器单元的统一析构入口（JRT-INV-1 机制 2：统一覆盖 dropValue("vec") / clearVec / truncateVec）。
   * 入口将批次压入 inFlightOwners 一次，同时对含强 gc 的元素挂接影子侧瞬态 stack_temp 复合根镜像（设计卡 §4.2 A 机制 2）；
   * 逐项传 alreadyTracked=true 析构，在每项 finally 中先置 moved/dead/gen++ 再摘除该项镜像根（设计卡 FC-10），
   * 外层 finally 兜底摘除异常中途剩余的镜像根并弹出 inFlightOwners。
   */
  private dropDetachedCells(
    cells: readonly Cell[],
    site: string,
    reverse = false,
    elemTypeIdx = 0,
    elemTypeDicts?: readonly Value[],
  ): void {
    if (cells.length === 0) return;
    const entry: InFlightOwner = { kind: "cells", cells, tag: "detached_cells", site };
    this.inFlightOwners.push(entry);
    const linkRoots = elemTypeIdx > 0 && !this.gcDomain.closed;
    const mirrorRoots: (JnGcCompositeRoot | null)[] = linkRoots
      ? cells.map((c, idx) =>
          c.state === "alive" && !c.dead
            ? gcCompLink(this.gcDomain, c, elemTypeIdx, "stack_temp", `<vec_detached[${idx}]>`, site, this.gcHost, elemTypeDicts)
            : null,
        )
      : [];
    let firstFault: Fault | null = null;
    try {
      const start = reverse ? cells.length - 1 : 0;
      const end = reverse ? -1 : cells.length;
      const delta = reverse ? -1 : 1;
      for (let i = start; i !== end; i += delta) {
        const c = cells[i]!;
        const mr = linkRoots ? mirrorRoots[i] ?? null : null;
        let cellErr: unknown = null;
        let hasCellErr = false;
        try {
          if (c.state === "alive") this.dropValue(c.value, site, true);
        } catch (err) {
          cellErr = err;
          hasCellErr = true;
        } finally {
          c.state = "moved";
          c.dead = true;
          c.gen++;
          if (mr !== null) gcCompUnlink(this.gcDomain, mr, site, this.gcHost);
        }
        if (hasCellErr) {
          if (!(cellErr instanceof Fault) || JN_GC_FATAL_FAULT_CODES.has(cellErr.fault)) throw cellErr;
          if (this.isSecondRecoverableTeardownFault(cellErr, firstFault)) {
            throw new Fault(
              "FAULT_DURING_TEARDOWN",
              `脱离容器元素故障拆除期间再次触发可恢复故障（原故障 ${cellErr.fault}）：${cellErr.message}`,
              site,
            );
          }
          firstFault = cellErr;
          this.markInFlightTeardownFault(cellErr);
        }
      }
    } finally {
      for (const mr of mirrorRoots) {
        if (mr !== null && !mr.unlinked) gcCompUnlink(this.gcDomain, mr, site, this.gcHost);
      }
      const idx = this.inFlightOwners.lastIndexOf(entry);
      if (idx >= 0) this.inFlightOwners.splice(idx, 1);
    }
    if (firstFault !== null) throw firstFault;
  }

  /**
   * 用户 drop 钩子统一调用入口（core/04 §7.6 17/D-3 / D352 / D356 / FC-2）：
   * 仅首次可恢复故障先展开钩子自身帧回 (hookScopeDepth, hookTempMark)，再交外层继续第 2 阶段合成析构；
   * 钩子帧展开期遇二次可恢复故障立即升格 FAULT_DURING_TEARDOWN；入钩子时已处于拆除态的二次故障不展开、原样交由外层统一升格。
   */
  private invokeUserDropHook(hookFn: () => void, site: string): void {
    const hookScopeDepth = this.scopes.length;
    const hookTempMark = this.temps.length;
    try {
      hookFn();
    } catch (err) {
      if (!(err instanceof Fault) || JN_GC_FATAL_FAULT_CODES.has(err.fault)) {
        throw err;
      }
      if (this.isSecondRecoverableTeardownFault(err, null)) {
        throw err;
      }
      if (this.scopes.length > hookScopeDepth || this.temps.length > hookTempMark) {
        this.markInFlightTeardownFault(err);
        try {
          while (this.scopes.length > hookScopeDepth) {
            this.exit(site);
          }
          this.tend(hookTempMark, site);
        } catch (unwindErr) {
          if (
            unwindErr instanceof Fault &&
            !JN_GC_FATAL_FAULT_CODES.has(unwindErr.fault) &&
            this.isSecondRecoverableTeardownFault(unwindErr, err)
          ) {
            throw new Fault(
              "FAULT_DURING_TEARDOWN",
              `析构钩子帧展开期间再次触发可恢复故障（原故障 ${unwindErr.fault}）：${unwindErr.message}`,
              site,
            );
          }
          throw unwindErr;
        }
      }
      throw err;
    }
  }

  /**
   * 统一外层资源释放守卫（D355 / D356 / FC-5）：正常返回或非致命可恢复故障完成内部清理后执行 releaseFn，
   * 致命故障（含二次故障升格 FAULT_DURING_TEARDOWN）与非 Fault 立即中止不继续释放/提交。
   */
  private runThenReleaseOnRecoverable(body: () => void, releaseFn: () => void): void {
    let bodyErr: unknown = null;
    let hasBodyErr = false;
    try {
      body();
    } catch (err) {
      bodyErr = err;
      hasBodyErr = true;
    }
    if (!hasBodyErr) {
      releaseFn();
      return;
    }
    if (bodyErr instanceof Fault && !JN_GC_FATAL_FAULT_CODES.has(bodyErr.fault)) {
      releaseFn();
    }
    throw bodyErr;
  }

  /**
   * 全多步骤值种唯一故障续拆执行器（D353 / D356 / D332 / FC-4）：
   * 无论 inFinalizer 真假，首次可恢复故障登记在途故障并保持 inFlightOwners 存活续拆剩余字段/载荷/捕获单元，
   * 二次可恢复故障立即升格 FAULT_DURING_TEARDOWN 中止，致命或非 Fault 原样即停。
   */
  private runTeardownSteps(steps: readonly (() => void)[], site: string): void {
    if (steps.length <= 1) {
      for (const step of steps) step();
      return;
    }
    let firstFault: Fault | null = null;
    for (const step of steps) {
      try {
        step();
      } catch (err) {
        if (!(err instanceof Fault) || JN_GC_FATAL_FAULT_CODES.has(err.fault)) throw err;
        if (this.isSecondRecoverableTeardownFault(err, firstFault)) {
          // 若本对象是外层已在拆除态下进入（firstFault === null），立即中止本对象剩余步骤并原样交由外层拆除拥有者（如 gcRelease）统一升格
          if (firstFault === null) throw err;
          throw new Fault(
            "FAULT_DURING_TEARDOWN",
            `字段析构故障拆除期间再次触发故障（原故障 ${err.fault}）：${err.message}`,
            site,
          );
        }
        firstFault = err;
        this.markInFlightTeardownFault(err);
      }
    }
    if (firstFault !== null) throw firstFault;
  }

  /**
   * 唯一复合值析构步骤生成器（核对补充 3）：
   * `dropValue` 与 `S2.7-1` 两遍清扫第 5 步 `sweepTeardownField` 共用本生成器，
   * 完整保留全部 DOUBLE_DROP / dropping / hooked / userDropHookCallsCount / release / 声明逆序 / finally mv / unlinkCellGcRoot 动作，
   * 严禁两处各自维护一套析构实现。
   */
  private buildValueTeardownSteps(v: Value, site: string): (() => void)[] {
    if (v === null || v === undefined || typeof v !== "object") return [];
    switch (v.k) {
      case "rec": {
        const steps: (() => void)[] = [];
        if (v.res !== null) {
          steps.push(() => {
            if (v.res === null) return;
            // 带钩子的实例：先判重复，再运行钩子（第 1 阶段）
            if (!v.res.live) throw new Violation("DOUBLE_DROP", `${v.t}（分配于 ${v.res.site}）被重复析构`, site);
            if (v.res.dropping) {
              throw new Violation("DOUBLE_DROP", `${v.t}（分配于 ${v.res.site}）在自身析构钩子运行中被再次析构`, site);
            }
            const desc = this.types.get(v.t);
            v.res.dropping = true;
            try {
              if (desc?.hook !== null && desc?.hook !== undefined) {
                this.userDropHookCallsCount++;
                if (this.prof !== null) this.prof.onUserDropHook();
                this.invokeUserDropHook(() => desc.hook!(v), site);
              }
            } finally {
              v.res.dropping = false;
              this.release(v.res, "inst", site);
            }
          });
        }
        // 第 2 阶段（机制 4）：仍在的字段按声明逆序析构；移出标记 v.mv.add(name) 在 finally（子析构之后）
        const order = this.types.get(v.t)?.fields ?? Object.keys(v.f);
        for (let i = order.length - 1; i >= 0; i--) {
          const name = order[i] ?? "";
          if (v.mv.has(name)) continue;
          steps.push(() => {
            if (v.mv.has(name)) return;
            try {
              this.dropValue(v.f[name], site, true);
            } finally {
              v.mv.add(name);
            }
          });
        }
        return steps;
      }
      case "enum": {
        const steps: (() => void)[] = [];
        // 带用户钩子的枚举（台账 D121 ①）：先跑钩子（第 1 阶段），再按声明逆序析构载荷（机制 4：finally 标记移出）
        const hook = this.enumHooks.get(v.t);
        if (hook !== undefined) {
          steps.push(() => {
            if (v.hooked === true) throw new Violation("DOUBLE_DROP", `${v.t}.${v.v} 被重复析构`, site);
            v.hooked = true;
            this.userDropHookCallsCount++;
            if (this.prof !== null) this.prof.onUserDropHook();
            this.invokeUserDropHook(() => hook(v), site);
          });
        }
        for (let i = v.p.length - 1; i >= 0; i--) {
          if (v.mv?.has(String(i)) === true) continue;
          const idx = i;
          steps.push(() => {
            if (v.mv?.has(String(idx)) === true) return;
            try {
              this.dropValue(v.p[idx], site, true);
            } finally {
              (v.mv ??= new Set()).add(String(idx));
            }
          });
        }
        return steps;
      }
      case "box": {
        return [
          () => {
            if (!v.res.live) throw new Violation("DOUBLE_DROP", `堆块 ${v.res.type}（分配于 ${v.res.site}）被重复释放`, site);
            this.runThenReleaseOnRecoverable(
              () => {
                try {
                  if (v.cell.state === "alive") this.dropValue(v.cell.value, site, true);
                } finally {
                  v.cell.state = "moved";
                  v.cell.dead = true;
                  v.cell.gen++;
                }
              },
              () => this.release(v.res, "box", site),
            );
          },
        ];
      }
      case "vec": {
        return [
          () => {
            // 完整性公理第 2 条：先让元素脱离容器（len 收到 0），再经 dropDetachedCells 统一析构，最后释放缓冲区（D355：非致命首故障亦释放 buf）
            const buf = v.buf;
            if (!buf.res.live) throw new Violation("DOUBLE_DROP", `Vec 缓冲区（分配于 ${buf.res.site}）被重复释放`, site);
            const elemGc = this.resolveVecElemDesc(v);
            const elems = buf.cells.splice(0, buf.cells.length);
            this.runThenReleaseOnRecoverable(
              () => this.dropDetachedCells(elems, site, false, elemGc.typeIdx, elemGc.typeDicts),
              () => this.release(buf.res, "buf", site),
            );
          },
        ];
      }
      case "inlinebuf": {
        return [
          () => {
            // P-39 Q5/R-6=A：先将 len 收到 0（脱离容器，GC 不再扫描已摘前缀），再按 LIFO [len-1..0] 析构（带瞬态镜像根保 GC 零漏根），最后标记释放
            const buf = v.buf;
            if (!buf.res.live) throw new Violation("DOUBLE_DROP", `InlineBuf 缓冲区（分配于 ${buf.res.site}）被重复释放`, site);
            const elemGc = this.resolveVecElemDesc(v);
            const elems = buf.cells.splice(0, buf.cells.length);
            this.runThenReleaseOnRecoverable(
              () => this.dropDetachedCells(elems, site, true, elemGc.typeIdx, elemGc.typeDicts),
              () => this.release(buf.res, "inlinebuf", site),
            );
          },
        ];
      }
      case "slotbuf": {
        return [
          () => {
            if (!v.res.live) throw new Violation("DOUBLE_DROP", `SlotBuf 缓冲区（分配于 ${v.res.site}）被重复释放`, site);
            this.runThenReleaseOnRecoverable(
              () => {
                let firstFault: Fault | null = null;
                for (let i = v.cells.length - 1; i >= 0; i--) {
                  const c = v.cells[i];
                  if (c !== null && c !== undefined) {
                    let cellErr: unknown = null;
                    let hasCellErr = false;
                    try {
                      if (c.state === "alive") this.dropValue(c.value, site, true);
                    } catch (err) {
                      cellErr = err;
                      hasCellErr = true;
                    } finally {
                      c.state = "moved";
                      c.dead = true;
                      c.gen++;
                      v.cells[i] = null;
                    }
                    if (hasCellErr) {
                      if (!(cellErr instanceof Fault) || JN_GC_FATAL_FAULT_CODES.has(cellErr.fault)) throw cellErr;
                      if (this.isSecondRecoverableTeardownFault(cellErr, firstFault)) {
                        throw new Fault(
                          "FAULT_DURING_TEARDOWN",
                          `SlotBuf 元素故障拆除期间再次触发可恢复故障（原故障 ${cellErr.fault}）：${cellErr.message}`,
                          site,
                        );
                      }
                      firstFault = cellErr;
                      this.markInFlightTeardownFault(cellErr);
                    }
                  }
                }
                if (firstFault !== null) throw firstFault;
              },
              () => this.release(v.res, "buf", site),
            );
          },
        ];
      }
      case "res": {
        if (v.mv === true) return [];
        return [
          () => {
            // 被丢弃或出作用域的 Result：析构其中的值或错误值（D155 + 机制 4）
            if (v.mv !== true) {
              try {
                this.dropValue(v.v, site, true);
              } finally {
                v.mv = true;
              }
            }
          },
        ];
      }
      case "hfn": {
        const steps: (() => void)[] = [];
        // heap fn 环境盒：own/copy 捕获的拥有单元逆序析构（next/01 §2.2 + 机制 4）
        for (let i = v.env.length - 1; i >= 0; i--) {
          const c = v.env[i];
          if (c !== undefined) {
            steps.push(() => {
              const wasAlive = c.state === "alive";
              try {
                if (c.owned && wasAlive) this.dropValue(c.value, site, true);
              } finally {
                if (wasAlive) this.releaseExclTagsInValue(c.value);
                c.state = "moved";
                c.dead = true;
                c.gen++;
                this.unlinkCellGcRoot(c, site);
              }
            });
          }
        }
        return steps;
      }
      case "str":
        return [() => this.releaseStr(v.sb, site)];
      case "strbuf":
        return [() => this.releaseStringBuf(v, site)];
      case "handle":
        return v.own ? [() => this.dropMainHandle(v, site)] : [];
      case "arena":
        return [() => dropBumpArena(this.arenaHost, v, site)];
      case "guard":
        return [() => this.dropGuard(v, site)];
      case "gc":
        return [() => gcRelease(this.gcHost, v, site)];
      case "gc_guard":
        return [() => gcExitGuard(this.gcHost, v, site)];
      case "view":
        return v.exclTag !== undefined ? [() => this.releaseExclTag(v.exclTag)] : [];
      case "loc":
        return v.exclOwned === true && v.exclTag !== undefined ? [() => this.releaseExclTag(v.exclTag)] : [];
      case "gc_weak":
      case "arena_ptr":
      case "int":
      case "char":
      case "tdict":
        return []; // gc(weak)、Arena 胖指针、整数、字符、类型字典：不拥有
      default:
        // FC-2 / FC-S271-10：认不出的值种类不静默吞掉
        return this.assertion(`buildValueTeardownSteps 遇到未知值种类 ${describe(v)} @${site}`);
    }
  }

  /**
   * 单一析构入口（JRT-INV-1 机制 2 & 4；核对补充 3 与 buildValueTeardownSteps 共用步骤生成器）：
   * - 默认 alreadyTracked = false：已脱离原宿主的值由本入口自动压入 inFlightOwners、finally 弹出；
   * - 仍在宿主中（exit / tend / dropCell）及本函数内部复合分支递归显式传 alreadyTracked = true，绝不重复计数；
   * - 机制 4：所有复合分支递归传 true，并将移出标记放在 finally（子析构返回或抛异常之后）。
   */
  dropValue(v: Value, site: string, alreadyTracked = false): void {
    this.dropValueCallsCount++;
    if (v === null || v === undefined || typeof v !== "object") return;

    const runBody = (): void => {
      const steps = this.buildValueTeardownSteps(v, site);
      this.runTeardownSteps(steps, site);
    };

    if (alreadyTracked) {
      runBody();
      return;
    }
    this.withInFlightValue(v, "drop_value", site, runBody);
  }

  // ---- 字符串（core/01 §3：两态，无 SSO，全部为共享缓冲；R0 §6） -------------------

  literal(text: string): StrV {
    return { k: "str", sb: { res: null, text, bytes: utf8Encode(text) }, lit: true };
  }

  string(text: string, site: string): StrV {
    const res = this.newRes("strbuf", "String", site);
    if (this.prof !== null) this.prof.onStringAlloc(res.id, text);
    return { k: "str", sb: { res, text, bytes: utf8Encode(text) } };
  }

  private releaseStr(sb: StrBuf, site: string): void {
    if (sb.res === null) return;
    if (!sb.res.live) throw new Violation("DOUBLE_DROP", `字符串缓冲（分配于 ${sb.res.site}）被重复释放`, site);
    sb.res.rc--;
    if (sb.res.rc === 0) this.release(sb.res, "strbuf", site);
  }

  private liveText(sb: StrBuf, site: string): string {
    if (sb.res !== null && !sb.res.live) throw new Violation("UAF", `字符串缓冲（分配于 ${sb.res.site}）已释放`, site);
    return sb.text;
  }

  private liveBytes(sb: StrBuf, site: string): Uint8Array {
    if (sb.res !== null && !sb.res.live) throw new Violation("UAF", `字符串缓冲（分配于 ${sb.res.site}）已释放`, site);
    return strBufBytes(sb);
  }

  /** 视图或 String 的 UTF-8 字节切片（校验底层缓冲与 Arena 块存活；lo/hi 恒为 UTF-8 字节偏移） */
  private textBytes(s: Value, site: string): Uint8Array {
    const v = this.deref(s, site);
    if (isStr(v)) return this.liveBytes(v.sb, site);
    if (isView(v) && v.sb !== null) {
      if (v.arenaChunk !== undefined && v.arenaChunk !== null && v.arenaChunk.freed) {
        throw new Violation("UAF", `Arena 字符串视图所属底层块 #${v.arenaChunk.id} 已释放`, site);
      }
      const all = this.liveBytes(v.sb, site);
      return v.lo === 0 && v.hi === all.length ? all : all.subarray(v.lo, v.hi);
    }
    throw new TypeConfusion(`jrt：textBytes 期望字符串，得到 ${describe(v)} @${site}`);
  }

  /** s.as_str()：视图持有缓冲区本身（core/03；lo/hi 统一为 UTF-8 字节偏移） */
  asStr(s: Value, site: string): View {
    const v = this.deref(s, site);
    if (isStr(v)) {
      const bytes = this.liveBytes(v.sb, site);
      return { k: "view", sb: v.sb, buf: null, cells: [], lo: 0, hi: bytes.length };
    }
    if (isView(v) && v.sb !== null) return v;
    throw new TypeConfusion(`jrt：as_str 期望 String，得到 ${describe(v)} @${site}`);
  }

  /** 视图或 String 的文本（经视图访问时校验缓冲区存活，按 UTF-8 字节区间解码） */
  text(s: Value, site: string): string {
    const v = this.deref(s, site);
    if (isStr(v)) return this.liveText(v.sb, site);
    if (isView(v) && v.sb !== null) {
      if (v.arenaChunk !== undefined && v.arenaChunk !== null && v.arenaChunk.freed) {
        throw new Violation("UAF", `Arena 字符串视图所属底层块 #${v.arenaChunk.id} 已释放`, site);
      }
      const all = this.liveBytes(v.sb, site);
      if (v.lo === 0 && v.hi === all.length) return v.sb.text;
      const decoded = decodeUtf8Strict(all.subarray(v.lo, v.hi));
      if (decoded === null) throw new Error(`jrt 内部错误：字符串视图字节区间 [${v.lo}, ${v.hi}) 含非法 UTF-8 @${site}`);
      return decoded;
    }
    throw new TypeConfusion(`jrt：text 期望字符串，得到 ${describe(v)} @${site}`);
  }

  /** `gen.ts` `forStmt` 判定迭代源是否为字符串三族 / ArenaStr 视图（设计卡 FC-9） */
  isTextVal(target: Value, site: string): boolean {
    const d = this.deref(this.val(target, site), site);
    return isText(d);
  }

  /** `gen.ts` `forStmt` 字符串 UTF-8 解码游标步进（设计卡 FC-9）：按 UTF-8 字节偏移解码下一标量并推进游标 */
  strNextChar(target: Value, byteOffset: bigint, site: string): { readonly elem: Value; readonly next: bigint } | null {
    const bytes = this.textBytes(this.val(target, site), site);
    if (byteOffset < 0n) {
      throw new Fault("INDEX_OUT_OF_BOUNDS", `UTF-8 字符串迭代游标为负：${byteOffset}`, site);
    }
    if (byteOffset >= BigInt(bytes.length)) return null;
    const off = Number(byteOffset);
    if (!isUtf8CharBoundary(bytes, off)) {
      throw new Fault("INDEX_OUT_OF_BOUNDS", `UTF-8 字符串迭代游标 ${off} 不在字符边界`, site);
    }
    const step = decodeUtf8ScalarAt(bytes, off);
    if (step === null) {
      throw new Error(`jrt 内部错误：字符串缓冲偏移 ${off} 处含非法 UTF-8 序列 @${site}`);
    }
    return { elem: this.tmpRval(this.char(step.ch), site), next: byteOffset + BigInt(step.byteLen) };
  }

  /** s.push_str(t)（surface/03 §4，R0 G2）：self 改指新缓冲区，原缓冲区释放一份持有 */
  pushStr(target: Loc, t: Value, site: string): void {
    this.writeGate(target, "write", site); // 改写 String 的内容（`cur.sb`）：根对象被围栏借用时拦在动手前（台账 D141）
    const cur = this.lread(target, site);
    if (!isStr(cur)) throw new TypeConfusion(`jrt：push_str 期望 String @${site}`);
    // 最坏情况（R0 §11）：先换缓冲区并释放旧持有，再读实参——实参若是自身的视图即暴露 UAF
    const oldText = this.liveText(cur.sb, site);
    const old = cur.sb;
    this.releaseStr(old, site);
    const add = this.text(t, site);
    cur.sb = this.string(oldText + add, site).sb;
  }

  /** s.clear()（surface/03 §4）：清空字符串内容，释放旧缓冲持有 */
  clearStr(target: Loc, site: string): void {
    this.writeGate(target, "write", site); // 同 pushStr（台账 D141）
    const cur = this.lread(target, site);
    if (!isStr(cur)) throw new TypeConfusion(`jrt：clear 期望 String @${site}`);
    this.liveText(cur.sb, site);
    const old = cur.sb;
    this.releaseStr(old, site);
    cur.sb = this.string("", site).sb;
  }

  // ---- StringBuf（P-06 v2.2 §3.2 & RT-Vol.1 §2.3，关 G-62） ------------------

  stringBufNew(cap: number, site: string): StringBufV {
    const res = this.newRes("strbuf", "StringBuf", site);
    return { k: "strbuf", res, text: "", bytes: new Uint8Array(0), cap, isAscii: true, viewSb: null };
  }

  stringBufFromStr(s: Value, site: string): StringBufV {
    const bytes = new Uint8Array(this.textBytes(s, site));
    const text = this.text(s, site);
    let isAscii = true;
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i]! >= 0x80) {
        isAscii = false;
        break;
      }
    }
    const res = this.newRes("strbuf", "StringBuf", site);
    return { k: "strbuf", res, text, bytes, cap: bytes.length, isAscii, viewSb: null };
  }

  private liveStringBuf(v: StringBufV, site: string): StringBufV {
    if (!v.res.live) throw new Violation("UAF", `StringBuf 缓冲（分配于 ${v.res.site}）已释放`, site);
    return v;
  }

  private releaseStringBuf(v: StringBufV, site: string): void {
    if (!v.res.live) throw new Violation("DOUBLE_DROP", `StringBuf 缓冲（分配于 ${v.res.site}）被重复释放`, site);
    this.release(v.res, "strbuf", site);
  }

  private invalidateStringBufViews(sb: StringBufV, site: string): void {
    if (sb.viewSb !== null) {
      this.release(sb.res, "strbuf", site);
      sb.res = this.newRes("strbuf", "StringBuf", site);
      sb.viewSb = null;
    }
  }

  private stringBufGrowTo(sb: StringBufV, needed: number, site: string): void {
    if (needed > BUILTIN_ALLOC_CAP) {
      throw new Fault("BAD_LENGTH", `StringBuf 容量 ${needed} 超过单次分配上限 ${BUILTIN_ALLOC_CAP}`, site);
    }
    if (needed <= sb.cap) return;
    let next = sb.cap === 0 ? 16 : sb.cap * 2;
    while (next < needed) next *= 2;
    if (next > BUILTIN_ALLOC_CAP) next = needed;
    sb.cap = next;
  }

  private stringBufPushBytes(target: Value, sb: StringBufV, addBytes: Uint8Array, addText: string, site: string): void {
    if (isLoc(target)) this.writeGate(target, "write", site);
    this.liveStringBuf(sb, site);
    this.invalidateStringBufViews(sb, site);
    if (addBytes.length === 0) return;
    const needed = sb.bytes.length + addBytes.length;
    this.stringBufGrowTo(sb, needed, site);
    const merged = new Uint8Array(needed);
    merged.set(sb.bytes, 0);
    merged.set(addBytes, sb.bytes.length);
    if (sb.isAscii) {
      for (let i = 0; i < addBytes.length; i++) {
        if (addBytes[i]! >= 0x80) {
          sb.isAscii = false;
          break;
        }
      }
    }
    sb.bytes = merged;
    sb.text += addText;
  }

  private stringBufAsStr(sb: StringBufV, site: string): View {
    this.liveStringBuf(sb, site);
    const vsb: StrBuf = { res: sb.res, text: sb.text, bytes: sb.bytes };
    sb.viewSb = vsb;
    return { k: "view", sb: vsb, buf: null, cells: [], lo: 0, hi: sb.bytes.length };
  }

  private stringBufIntoString(recv: Value, site: string): StrV {
    const taken = this.deref(this.take(recv, site), site);
    if (!isStringBuf(taken)) throw new TypeConfusion(`jrt：StringBuf.into_string 期望 StringBuf，得到 ${describe(taken)} @${site}`);
    this.liveStringBuf(taken, site);
    const text = taken.text;
    this.releaseStringBuf(taken, site);
    return this.string(text, site);
  }

  /** P-06 v2.2 §3.3 & §3.4：格式化公共入口（jrt ↔ C99 逐字节对齐） */
  fmtWriteStr(out: Value, s: string, site: string): ResV {
    const view = this.litStr(s);
    const res = this.call(out, "write_str", [this.asStr(view, site)], site);
    if (!isRes(res)) throw new TypeConfusion(`jrt：FmtWrite.write_str 期望返回 Result，得到 ${describe(res)} @${site}`);
    return res;
  }

  fmtWriteChar(out: Value, ch: Value, site: string): ResV {
    const cv = this.val(ch, site);
    if (!isChar(cv)) throw new TypeConfusion(`jrt：FmtWrite.write_char 期望 char，得到 ${describe(cv)} @${site}`);
    return this.fmtWriteStr(out, cv.c, site);
  }

  fmtUnwrapOrFault(r: Value, site: string): void {
    const rv = this.val(r, site);
    if (!isRes(rv)) return;
    if (!rv.ok) {
      this.dropValue(rv, site);
      throw new Fault("FORMAT_ERROR_IN_MEMORY", "内存格式化缓冲写入失败（Display.to_string / f\"...\"）", site);
    }
  }

  displayToString(recv: Value, site: string, scalarHint?: string): StrV {
    const sb = this.stringBufNew(0, site);
    const sbCell = this.tmp(sb, site);
    const r = this.fmtDisplay(recv, sbCell, site, scalarHint);
    if (!r.ok) {
      this.dropValue(r, site);
      throw new Fault("FORMAT_ERROR_IN_MEMORY", "Display.to_string 写入内存 StringBuf 失败", site);
    }
    return this.stringBufIntoString(sbCell, site);
  }

  fmtInterpFinish(sbLoc: Loc, asTempStr: boolean, site: string): Value {
    const s = this.stringBufIntoString(sbLoc, site);
    if (!asTempStr) return s;
    const hold = this.tmp(s, site);
    return this.asStr(this.val(hold, site), site);
  }

  private extractFmtDesc(v: Value): FmtDebugDesc | undefined {
    let cur = v;
    for (let depth = 0; depth < 16; depth++) {
      if (isLoc(cur)) {
        if (cur.fmtDesc !== undefined) return cur.fmtDesc;
        if (cur.cell.state !== "alive") break;
        const inner = cur.cell.value;
        if (isLoc(inner)) {
          cur = inner;
          continue;
        }
        if (isView(inner) && inner.fmtDesc !== undefined) return inner.fmtDesc;
        break;
      }
      if (isView(cur) && cur.fmtDesc !== undefined) return cur.fmtDesc;
      break;
    }
    return undefined;
  }

  fmtDisplay(val: Value, out: Value, site: string, scalarHint?: string): ResV {
    const fmtDesc = this.extractFmtDesc(val);
    const effHint = scalarHint ?? (fmtDesc === "f32" ? "f32" : undefined);
    const v0 = this.val(val, site);
    const base = this.deref(v0, site);
    // 1. 具名 error / AnyError：链式 format()（不可覆写）
    if (base !== null && typeof base === "object" && "k" in base && base.k === "enum" && this.errors.has(base.t)) {
      const parts: string[] = [];
      let cur: Value = base;
      while (cur !== null && typeof cur === "object" && "k" in cur && cur.k === "enum" && this.errors.has(cur.t)) {
        parts.push(this.text(this.call(cur, "message", [], site), site));
        cur = this.errorParent(cur);
      }
      return this.fmtWriteStr(out, parts.join(": "), site);
    }
    // 2. 用户 impl Display for T：优先分派用户 fmt_display
    const node = this.recvNode(base);
    if (node !== null) {
      const sel = this.selectMethodForNode(node, "fmt_display", { traitKey: "Display" });
      if (sel !== null) {
        const res = this.call(val, "fmt_display", [out], site, effHint);
        if (!isRes(res)) throw new TypeConfusion(`jrt：Display.fmt_display 期望返回 Result，得到 ${describe(res)} @${site}`);
        return res;
      }
    }
    // 3. 内建 Display 家族
    if (isInt(base)) return this.fmtWriteStr(out, base.v.toString(), site);
    if (typeof base === "bigint") return this.fmtWriteStr(out, base.toString(), site);
    if (typeof base === "boolean") return this.fmtWriteStr(out, base ? "true" : "false", site);
    if (typeof base === "number") {
      return this.fmtWriteStr(out, effHint === "f32" ? formatF32Shortest(base) : String(base), site);
    }
    if (isChar(base)) return this.fmtWriteStr(out, base.c, site);
    if (isText(base)) return this.fmtWriteStr(out, this.text(base, site), site);
    if (isStringBuf(base)) {
      this.liveStringBuf(base, site);
      return this.fmtWriteStr(out, base.text, site);
    }
    throw new TypeConfusion(`jrt：类型 ${describe(base)} 未实现 Display.fmt_display @${site}`);
  }

  fmtDebug(val: Value, out: Value, site: string, descArg?: FmtDebugDesc | null): ResV {
    const desc = descArg !== undefined ? descArg : (this.extractFmtDesc(val) ?? null);
    let rawV = this.val(val, site);
    while (isLoc(rawV)) rawV = this.val(rawV, site);
    // 0. 检查显式用户 impl Debug for T（在任何脱壳前对用户 struct/enum 优先分派）
    if (desc === null || (typeof desc === "object" && desc.k !== "opt" && desc.k !== "res" && desc.k !== "tup" && desc.k !== "seq" && desc.k !== "heap")) {
      const baseCheck = (isBox(rawV) || isGcRef(rawV) || isGuard(rawV)) ? null : rawV;
      if (baseCheck !== null && typeof baseCheck === "object" && "k" in baseCheck && (baseCheck.k === "rec" || baseCheck.k === "enum") && baseCheck.t !== "[]" && !this.errors.has(baseCheck.t)) {
        const node = this.recvNode(baseCheck);
        const sel = node !== null ? this.selectMethodForNode(node, "fmt_debug", { traitKey: "Debug" }) : null;
        if (sel !== null) {
          const res = this.call(val, "fmt_debug", [out], site);
          if (!isRes(res)) throw new TypeConfusion(`jrt：Debug.fmt_debug 期望返回 Result，得到 ${describe(res)} @${site}`);
          return res;
        }
      }
    }
    // 1. 描述符驱动分支（精确区分 f32 / T? / Tuple / opaque 域 / void）
    if (desc === "void") return this.fmtWriteStr(out, "()", site);
    if (desc === "f32") return this.fmtWriteStr(out, formatF32Shortest(Number(this.deref(rawV, site))), site);
    if (desc === "f64") return this.fmtWriteStr(out, String(this.deref(rawV, site)), site);
    if (desc === "gc") return this.fmtWriteStr(out, rawV === null ? "null" : "gc(..)", site);
    if (desc === "gc_weak") return this.fmtWriteStr(out, "gc(weak)", site);
    if (desc === "handle_own") return this.fmtWriteStr(out, rawV === null ? "null" : "handle(own)", site);
    if (desc === "handle_weak") return this.fmtWriteStr(out, rawV === null ? "handle(null)" : "handle(weak)", site);
    if (desc === "arena") return this.fmtWriteStr(out, rawV === null ? "arena(null)" : "arena(..)", site);
    if (desc === "borrow") return this.fmtWriteStr(out, "borrow(..)", site);
    if (desc === "raw") return this.fmtWriteStr(out, rawV === null ? "raw(null)" : "raw(..)", site);
    if (desc === "shared") return this.fmtWriteStr(out, "shared(..)", site);
    if (desc === "fn") return this.fmtWriteStr(out, "fn(..)", site);
    if (desc === "dyn_other") return this.fmtWriteStr(out, "dyn(..)", site);
    if (desc === "dyn_debug") {
      return this.fmtDebug(val, out, site, this.extractFmtDesc(val) ?? null);
    }
    if (desc !== null && typeof desc === "object") {
      if (desc.k === "opt") {
        if (rawV === null) return this.fmtWriteStr(out, "null", site);
        if (desc.inner === "gc") return this.fmtWriteStr(out, "gc(..)", site);
        if (desc.inner === "handle_own") return this.fmtWriteStr(out, "handle(own)", site);
        if (desc.inner === "raw") return this.fmtWriteStr(out, "raw(..)", site);
        let r = this.fmtWriteStr(out, "some(", site);
        if (!r.ok) return r;
        r = this.fmtDebug(rawV, out, site, desc.inner);
        if (!r.ok) return r;
        return this.fmtWriteStr(out, ")", site);
      }
      if (desc.k === "heap") {
        const inner = isBox(rawV) ? this.deref(rawV, site) : rawV;
        return this.fmtDebug(inner, out, site, desc.inner);
      }
      if (desc.k === "res") {
        const rv = this.deref(rawV, site);
        if (!isRes(rv)) throw new TypeConfusion(`jrt：Debug 期望 Result，得到 ${describe(rv)} @${site}`);
        let r = this.fmtWriteStr(out, rv.ok ? "ok(" : "err(", site);
        if (!r.ok) return r;
        r = this.fmtDebug(rv.v, out, site, rv.ok ? desc.ok : desc.err);
        if (!r.ok) return r;
        return this.fmtWriteStr(out, ")", site);
      }
      if (desc.k === "tup") {
        const tv = this.deref(rawV, site);
        if (tv === null || typeof tv !== "object" || !("k" in tv) || tv.k !== "rec") {
          throw new TypeConfusion(`jrt：Debug 期望元组，得到 ${describe(tv)} @${site}`);
        }
        let r = this.fmtWriteStr(out, "(", site);
        if (!r.ok) return r;
        for (let i = 0; i < desc.items.length; i++) {
          if (i > 0) {
            r = this.fmtWriteStr(out, ", ", site);
            if (!r.ok) return r;
          }
          r = this.fmtDebug(tv.f[String(i)], out, site, desc.items[i] ?? null);
          if (!r.ok) return r;
        }
        return this.fmtWriteStr(out, ")", site);
      }
      if (desc.k === "seq") {
        return this.fmtDebugSeq(this.deref(rawV, site), out, site, desc.elem);
      }
      if (desc.k === "range") {
        const rv = this.deref(rawV, site);
        if (rv !== null && typeof rv === "object" && "k" in rv && rv.k === "rec") {
          const sep = rv.t === "RangeInclusive" ? "..=" : "..";
          let r = this.fmtDebug(rv.f["start"], out, site, desc.elem);
          if (!r.ok) return r;
          r = this.fmtWriteStr(out, sep, site);
          if (!r.ok) return r;
          return this.fmtDebug(rv.f["end"], out, site, desc.elem);
        }
      }
      if (desc.k === "slotput") {
        const sv = this.deref(rawV, site);
        if (sv !== null && typeof sv === "object" && "k" in sv && sv.k === "enum") {
          if (sv.v === "Placed") {
            const iv = sv.p[0];
            return this.fmtWriteStr(out, `SlotPut.Placed(${isInt(iv) ? iv.v.toString() : String(iv)})`, site);
          }
          let r = this.fmtWriteStr(out, "SlotPut.Full(", site);
          if (!r.ok) return r;
          r = this.fmtDebug(sv.p[0], out, site, desc.elem);
          if (!r.ok) return r;
          return this.fmtWriteStr(out, ")", site);
        }
      }
    }
    // 2. 运行期值驱动分支（无描述或穿透后）
    if (rawV === undefined) return this.fmtWriteStr(out, "()", site);
    if (rawV === null) return this.fmtWriteStr(out, "null", site);
    if (isGcRef(rawV)) return this.fmtWriteStr(out, rawV.obj.isFn ? "fn(..)" : "gc(..)", site);
    if (isGcWeak(rawV)) return this.fmtWriteStr(out, "gc(weak)", site);
    if (isHandleV(rawV)) return this.fmtWriteStr(out, rawV.own ? "handle(own)" : "handle(weak)", site);
    if (isArenaPtr(rawV)) return this.fmtWriteStr(out, "arena(..)", site);
    if (isGuard(rawV) || isGcGuard(rawV)) return this.fmtWriteStr(out, "borrow(..)", site);
    if (isBox(rawV)) {
      const inner = this.deref(rawV, site);
      if (inner !== null && typeof inner === "object" && "k" in inner && inner.k === "hfn") {
        return this.fmtWriteStr(out, "fn(..)", site);
      }
      return this.fmtDebug(inner, out, site, null);
    }
    if (typeof rawV === "function" || (typeof rawV === "object" && "k" in rawV && rawV.k === "hfn")) {
      return this.fmtWriteStr(out, "fn(..)", site);
    }
    if (isInt(rawV)) return this.fmtWriteStr(out, rawV.v.toString(), site);
    if (typeof rawV === "bigint") return this.fmtWriteStr(out, rawV.toString(), site);
    if (typeof rawV === "boolean") return this.fmtWriteStr(out, rawV ? "true" : "false", site);
    if (typeof rawV === "number") return this.fmtWriteStr(out, String(rawV), site);
    if (isChar(rawV)) return this.fmtWriteStr(out, fmtEscapedChar(rawV.c), site);
    if (isText(rawV)) return this.fmtWriteStr(out, fmtEscapedStr(this.text(rawV, site)), site);
    if (isStringBuf(rawV)) {
      this.liveStringBuf(rawV, site);
      return this.fmtWriteStr(out, fmtEscapedStr(rawV.text), site);
    }
    if (isRes(rawV)) {
      let r = this.fmtWriteStr(out, rawV.ok ? "ok(" : "err(", site);
      if (!r.ok) return r;
      r = this.fmtDebug(rawV.v, out, site, null);
      if (!r.ok) return r;
      return this.fmtWriteStr(out, ")", site);
    }
    if (typeof rawV === "object" && "k" in rawV) {
      if (rawV.k === "vec" || rawV.k === "inlinebuf" || (rawV.k === "view" && rawV.sb === null)) {
        return this.fmtDebugSeq(rawV, out, site, null);
      }
      if (rawV.k === "slotbuf") {
        if (!rawV.res.live) throw new Violation("UAF", `SlotBuf 缓冲区（分配于 ${rawV.res.site}）已释放`, site);
        let occ = 0;
        for (const c of rawV.cells) if (c !== null) occ++;
        return this.fmtWriteStr(out, `SlotBuf(len=${occ}, cap=${rawV.cap})`, site);
      }
      if (rawV.k === "enum") {
        if (rawV.t === "Ordering") return this.fmtWriteStr(out, `Ordering.${rawV.v}`, site);
        if (rawV.t === "FaultCode") return this.fmtWriteStr(out, `FaultCode.${rawV.v}`, site);
        if (rawV.t === "SlotPut") {
          if (rawV.v === "Placed") {
            const iv = rawV.p[0];
            return this.fmtWriteStr(out, `SlotPut.Placed(${isInt(iv) ? iv.v.toString() : String(iv)})`, site);
          }
          let r = this.fmtWriteStr(out, "SlotPut.Full(", site);
          if (!r.ok) return r;
          r = this.fmtDebug(rawV.p[0], out, site, null);
          if (!r.ok) return r;
          return this.fmtWriteStr(out, ")", site);
        }
        if (this.errors.has(rawV.t)) {
          const shortErr = this.errorShortNames.get(rawV.t) ?? rawV.t.split("$").pop() ?? rawV.t;
          const parts: string[] = [];
          let cur: Value = rawV;
          while (cur !== null && typeof cur === "object" && "k" in cur && cur.k === "enum" && this.errors.has(cur.t)) {
            parts.push(this.text(this.call(cur, "message", [], site), site));
            cur = this.errorParent(cur);
          }
          return this.fmtWriteStr(out, `${shortErr}.${rawV.v}(${fmtEscapedStr(parts.join(": "))})`, site);
        }
        // 用户 enum（P-06 v2.2 §3.3.3：pub enum 递归输出载荷，非 pub enum 输出 E.V(..)）
        const shortName = this.enumShortNames.get(rawV.t) ?? rawV.t.split("$").pop() ?? rawV.t;
        if (rawV.p.length === 0) {
          return this.fmtWriteStr(out, `${shortName}.${rawV.v}`, site);
        }
        const isPub = this.enumIsPub.get(rawV.t) ?? false;
        if (!isPub) {
          return this.fmtWriteStr(out, `${shortName}.${rawV.v}(..)`, site);
        }
        const recFields = this.enumRecordFields.get(rawV.t)?.[rawV.v];
        const vDescs = this.enumVariantDebugDescs.get(rawV.t)?.[rawV.v];
        if (recFields !== undefined && recFields.length > 0) {
          let r = this.fmtWriteStr(out, `${shortName}.${rawV.v} { `, site);
          if (!r.ok) return r;
          for (let i = 0; i < recFields.length; i++) {
            if (i > 0) {
              r = this.fmtWriteStr(out, ", ", site);
              if (!r.ok) return r;
            }
            r = this.fmtWriteStr(out, `${recFields[i]}: `, site);
            if (!r.ok) return r;
            r = this.fmtDebug(rawV.p[i], out, site, vDescs?.[i] ?? null);
            if (!r.ok) return r;
          }
          return this.fmtWriteStr(out, " }", site);
        }
        let r = this.fmtWriteStr(out, `${shortName}.${rawV.v}(`, site);
        if (!r.ok) return r;
        for (let i = 0; i < rawV.p.length; i++) {
          if (i > 0) {
            r = this.fmtWriteStr(out, ", ", site);
            if (!r.ok) return r;
          }
          r = this.fmtDebug(rawV.p[i], out, site, vDescs?.[i] ?? null);
          if (!r.ok) return r;
        }
        return this.fmtWriteStr(out, ")", site);
      }
      if (rawV.k === "rec") {
        if (rawV.t === "[]") {
          return this.fmtDebugSeq(rawV, out, site, null);
        }
        if (rawV.t === "Phantom") return this.fmtWriteStr(out, "Phantom", site);
        if (rawV.t === "Range" || rawV.t === "RangeInclusive") {
          const sep = rawV.t === "RangeInclusive" ? "..=" : "..";
          let r = this.fmtDebug(rawV.f["start"], out, site, null);
          if (!r.ok) return r;
          r = this.fmtWriteStr(out, sep, site);
          if (!r.ok) return r;
          return this.fmtDebug(rawV.f["end"], out, site, null);
        }
        const td = this.types.get(rawV.t);
        const shortName = td?.shortName ?? rawV.t.split("$").pop() ?? rawV.t;
        const allFields = td?.fields ?? Object.keys(rawV.f);
        const pubFields = td?.pubFields ?? [];
        const hiddenCount = allFields.length - pubFields.length;
        if (allFields.length === 0) return this.fmtWriteStr(out, `${shortName} {}`, site);
        if (pubFields.length === 0) return this.fmtWriteStr(out, `${shortName} { .. }`, site);
        let r = this.fmtWriteStr(out, `${shortName} { `, site);
        if (!r.ok) return r;
        for (let i = 0; i < pubFields.length; i++) {
          const fn = pubFields[i]!;
          if (i > 0) {
            r = this.fmtWriteStr(out, ", ", site);
            if (!r.ok) return r;
          }
          r = this.fmtWriteStr(out, `${fn}: `, site);
          if (!r.ok) return r;
          r = this.fmtDebug(rawV.f[fn], out, site, td?.fieldDebugDescs?.[fn] ?? null);
          if (!r.ok) return r;
        }
        return this.fmtWriteStr(out, hiddenCount > 0 ? ", .. }" : " }", site);
      }
    }
    return this.ok(undefined);
  }

  private fmtDebugSeq(seq: Value, out: Value, site: string, elemDesc: FmtDebugDesc | null): ResV {
    let r = this.fmtWriteStr(out, "[", site);
    if (!r.ok) return r;
    if (seq !== null && typeof seq === "object" && "k" in seq) {
      if (seq.k === "vec" || seq.k === "inlinebuf") {
        if (!seq.buf.res.live) throw new Violation("UAF", `容器缓冲区（分配于 ${seq.buf.res.site}）已释放`, site);
        for (let i = 0; i < seq.buf.cells.length; i++) {
          if (i > 0) {
            r = this.fmtWriteStr(out, ", ", site);
            if (!r.ok) return r;
          }
          const elem = this.lread({ k: "loc", cell: seq.buf.cells[i]!, gen: seq.buf.cells[i]!.gen, path: [] }, site);
          r = this.fmtDebug(elem, out, site, elemDesc);
          if (!r.ok) return r;
        }
      } else if (seq.k === "view" && seq.sb === null) {
        const cs = this.viewCells(seq, site);
        for (let i = 0; i < cs.length; i++) {
          if (i > 0) {
            r = this.fmtWriteStr(out, ", ", site);
            if (!r.ok) return r;
          }
          const elem = this.lread({ k: "loc", cell: cs[i]!, gen: cs[i]!.gen, path: [] }, site);
          r = this.fmtDebug(elem, out, site, elemDesc);
          if (!r.ok) return r;
        }
      } else if (seq.k === "rec" && seq.t === "[]") {
        const keys = Object.keys(seq.f);
        for (let i = 0; i < keys.length; i++) {
          if (i > 0) {
            r = this.fmtWriteStr(out, ", ", site);
            if (!r.ok) return r;
          }
          r = this.fmtDebug(seq.f[String(i)], out, site, elemDesc);
          if (!r.ok) return r;
        }
      }
    }
    return this.fmtWriteStr(out, "]", site);
  }

  // ---- Vec（surface/03 §2；R0 §6；最坏情况：每次 push 都重新分配） -------------

  vec(t: string, site: string, dicts?: readonly Value[], cap = 0): VecV {
    const buf: Buf = { res: this.newRes("buf", `Vec<${t}>`, site), cells: [] };
    const v: VecV = { k: "vec", t, buf, cap, dicts };
    if (this.prof !== null) {
      this.prof.onVecNew(v, buf, buf.res.id, cap, this.elemSizeFromDicts(dicts));
    }
    return v;
  }

  inlineBuf(t: string, cap: number, site: string, dicts?: readonly Value[]): InlineBufV {
    const buf: Buf = { res: this.newRes("buf", `InlineBuf<${t}, ${cap}>`, site), cells: [] };
    return { k: "inlinebuf", t, cap, buf, ...(dicts !== undefined ? { dicts } : {}) };
  }

  private inlineBufOf(v: Value, site: string): InlineBufV {
    const d = this.deref(v, site);
    if (d !== null && typeof d === "object" && "k" in d && d.k === "inlinebuf") {
      if (!d.buf.res.live) throw new Violation("UAF", `InlineBuf 缓冲区（分配于 ${d.buf.res.site}）已释放`, site);
      return d;
    }
    throw new TypeConfusion(`jrt：期望 InlineBuf，得到 ${describe(d)} @${site}`);
  }

  pushInlineBuf(target: Value, item: Value, site: string): void {
    let ib: InlineBufV;
    try {
      this.writeGate(target, "write", site);
      if (isLoc(target)) this.checkLocExcl(target, "write", site);
      ib = this.inlineBufOf(target, site);
      this.checkBufExcl(ib.buf, "write", 0, Infinity, true, site);
      if (ib.buf.cells.length >= ib.cap) {
        throw new Fault("BAD_LENGTH", `InlineBuf.push 容量已满（len=${ib.buf.cells.length}, cap=${ib.cap}）`, site);
      }
    } catch (err) {
      this.discardValuesOnRecoverableFault([item], err, site);
    }
    const elemTy = this.dictSlotTy(ib.dicts?.[0]);
    const rawVal = this.use(this.ownArg(item, site), site);
    const val = elemTy !== null ? this.coerce(rawVal, elemTy, site) : rawVal;
    const elemGc = this.resolveVecElemDesc(ib, target);
    const pushedCell = new Cell(this.nextId++, `${ib.t}[${ib.buf.cells.length}]`, val, "alive", true, site, elemTy);
    pushedCell.gcElemTypeIdx = elemGc.typeIdx;
    pushedCell.gcElemTypeDicts = elemGc.typeDicts;
    ib.buf.cells.push(pushedCell);
  }

  private tryPushInlineBuf(target: Value, item: Value, site: string): Value {
    let ib: InlineBufV;
    try {
      this.writeGate(target, "write", site);
      if (isLoc(target)) this.checkLocExcl(target, "write", site);
      ib = this.inlineBufOf(target, site);
      this.checkBufExcl(ib.buf, "write", 0, Infinity, true, site);
    } catch (err) {
      this.discardValuesOnRecoverableFault([item], err, site);
    }
    const elemTy = this.dictSlotTy(ib.dicts?.[0]);
    const rawVal = this.use(this.ownArg(item, site), site);
    const val = elemTy !== null ? this.coerce(rawVal, elemTy, site) : rawVal;
    const slotDicts = ib.dicts !== undefined && ib.dicts.length > 0 ? [ib.dicts[0]!] : undefined;
    if (ib.buf.cells.length >= ib.cap) {
      return this.enumv("SlotPut", "Full", [val], slotDicts);
    }
    const idx = ib.buf.cells.length;
    const elemGc = this.resolveVecElemDesc(ib, target);
    const pushedCell = new Cell(this.nextId++, `${ib.t}[${idx}]`, val, "alive", true, site, elemTy);
    pushedCell.gcElemTypeIdx = elemGc.typeIdx;
    pushedCell.gcElemTypeDicts = elemGc.typeDicts;
    ib.buf.cells.push(pushedCell);
    return this.enumv("SlotPut", "Placed", [this.int(BigInt(idx), "isize")], slotDicts);
  }

  private popInlineBuf(target: Value, site: string): Value {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const ib = this.inlineBufOf(target, site);
    this.checkBufExcl(ib.buf, "write", 0, Infinity, true, site);
    const c = ib.buf.cells.pop();
    if (c === undefined) return null;
    const out = c.value;
    c.state = "moved";
    c.dead = true;
    c.gen++;
    return out;
  }

  private clearInlineBuf(target: Value, site: string): void {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const ib = this.inlineBufOf(target, site);
    this.checkBufExcl(ib.buf, "write", 0, Infinity, true, site);
    const elemGc = this.resolveVecElemDesc(ib, target);
    const elems = ib.buf.cells.splice(0, ib.buf.cells.length);
    this.dropDetachedCells(elems, site, true, elemGc.typeIdx, elemGc.typeDicts);
  }

  private truncateInlineBuf(target: Value, newLen0: Value, site: string): void {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const ib = this.inlineBufOf(target, site);
    this.checkBufExcl(ib.buf, "write", 0, Infinity, true, site);
    const nv = this.val(newLen0, site);
    if (!isInt(nv)) throw new TypeConfusion(`jrt：InlineBuf.truncate 长度期望整数 @${site}`);
    const newLen = Number(nv.v);
    if (newLen >= ib.buf.cells.length) return;
    const elemGc = this.resolveVecElemDesc(ib, target);
    const elems = ib.buf.cells.splice(newLen, ib.buf.cells.length - newLen);
    this.dropDetachedCells(elems, site, true, elemGc.typeIdx, elemGc.typeDicts);
  }

  private insertInlineBuf(target: Value, idx0: Value, item: Value, site: string): void {
    let ib: InlineBufV;
    let idxNum: number;
    try {
      this.writeGate(target, "write", site);
      if (isLoc(target)) this.checkLocExcl(target, "write", site);
      ib = this.inlineBufOf(target, site);
      this.checkBufExcl(ib.buf, "write", 0, Infinity, true, site);
      const iv = this.val(idx0, site);
      if (!isInt(iv)) throw new TypeConfusion(`jrt：InlineBuf.insert 下标期望整数 @${site}`);
      idxNum = Number(iv.v);
      if (ib.buf.cells.length >= ib.cap) {
        throw new Fault("BAD_LENGTH", `InlineBuf.insert 容量已满（len=${ib.buf.cells.length}, cap=${ib.cap}）`, site);
      }
    } catch (err) {
      this.discardValuesOnRecoverableFault([item], err, site);
    }
    const elemTy = this.dictSlotTy(ib.dicts?.[0]);
    const rawVal = this.use(this.ownArg(item, site), site);
    const val = elemTy !== null ? this.coerce(rawVal, elemTy, site) : rawVal;
    const elemGc = this.resolveVecElemDesc(ib, target);
    const insertedCell = new Cell(this.nextId++, `${ib.t}[${idxNum}]`, val, "alive", true, site, elemTy);
    insertedCell.gcElemTypeIdx = elemGc.typeIdx;
    insertedCell.gcElemTypeDicts = elemGc.typeDicts;
    ib.buf.cells.splice(idxNum, 0, insertedCell);
  }

  private tryInsertInlineBuf(target: Value, idx0: Value, item: Value, site: string): Value {
    let ib: InlineBufV;
    let idxNum: number;
    try {
      this.writeGate(target, "write", site);
      if (isLoc(target)) this.checkLocExcl(target, "write", site);
      ib = this.inlineBufOf(target, site);
      this.checkBufExcl(ib.buf, "write", 0, Infinity, true, site);
      const iv = this.val(idx0, site);
      if (!isInt(iv)) throw new TypeConfusion(`jrt：InlineBuf.try_insert 下标期望整数 @${site}`);
      idxNum = Number(iv.v);
    } catch (err) {
      this.discardValuesOnRecoverableFault([item], err, site);
    }
    const elemTy = this.dictSlotTy(ib.dicts?.[0]);
    const rawVal = this.use(this.ownArg(item, site), site);
    const val = elemTy !== null ? this.coerce(rawVal, elemTy, site) : rawVal;
    const slotDicts = ib.dicts !== undefined && ib.dicts.length > 0 ? [ib.dicts[0]!] : undefined;
    if (ib.buf.cells.length >= ib.cap) {
      return this.enumv("SlotPut", "Full", [val], slotDicts);
    }
    const elemGc = this.resolveVecElemDesc(ib, target);
    const insertedCell = new Cell(this.nextId++, `${ib.t}[${idxNum}]`, val, "alive", true, site, elemTy);
    insertedCell.gcElemTypeIdx = elemGc.typeIdx;
    insertedCell.gcElemTypeDicts = elemGc.typeDicts;
    ib.buf.cells.splice(idxNum, 0, insertedCell);
    return this.enumv("SlotPut", "Placed", [this.int(BigInt(idxNum), "isize")], slotDicts);
  }

  private removeInlineBuf(target: Value, idx0: Value, site: string): Value {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const ib = this.inlineBufOf(target, site);
    this.checkBufExcl(ib.buf, "write", 0, Infinity, true, site);
    const iv = this.val(idx0, site);
    if (!isInt(iv)) throw new TypeConfusion(`jrt：InlineBuf.remove 下标期望整数 @${site}`);
    const idxNum = Number(iv.v);
    const [c] = ib.buf.cells.splice(idxNum, 1);
    if (c === undefined) throw new Fault("INDEX_OUT_OF_BOUNDS", `InlineBuf.remove 下标 ${idxNum} 越界`, site);
    const out = c.value;
    c.state = "moved";
    c.dead = true;
    c.gen++;
    return out;
  }

  private swapInlineBuf(recv: Value, base: InlineBufV, a0: Value, a1: Value, site: string): void {
    this.writeGate(recv, "write", site);
    if (isLoc(recv)) this.checkLocExcl(recv, "write", site);
    this.checkBufExcl(base.buf, "write", 0, Infinity, true, site);
    const iv = this.val(a0, site);
    const jv = this.val(a1, site);
    if (!isInt(iv) || !isInt(jv)) throw new TypeConfusion(`jrt：InlineBuf.swap 下标期望整数 @${site}`);
    const ii = Number(iv.v);
    const jj = Number(jv.v);
    if (ii === jj) return;
    const ci = base.buf.cells[ii]!;
    const cj = base.buf.cells[jj]!;
    const tmp = ci.value;
    ci.value = cj.value;
    cj.value = tmp;
    ci.gen++;
    cj.gen++;
  }

  private vecOf(v: Value, site: string): VecV {
    const d = this.deref(v, site);
    if (d !== null && typeof d === "object" && "k" in d && d.k === "vec") {
      if (!d.buf.res.live) throw new Violation("UAF", `Vec 缓冲区（分配于 ${d.buf.res.site}）已释放`, site);
      return d;
    }
    throw new TypeConfusion(`jrt：期望 Vec，得到 ${describe(d)} @${site}`);
  }

  push(target: Value, item: Value, site: string): void {
    let v: VecV;
    try {
      this.writeGate(target, "write", site);
      if (isLoc(target)) this.checkLocExcl(target, "write", site);
      v = this.vecOf(target, site);
      this.checkBufExcl(v.buf, "write", 0, Infinity, true, site);
    } catch (err) {
      this.discardValuesOnRecoverableFault([item], err, site);
    }
    const elemTy = this.dictSlotTy(v.dicts?.[0]);
    const rawVal = this.use(this.ownArg(item, site), site);
    const val = elemTy !== null ? this.coerce(rawVal, elemTy, site) : rawVal;
    const old = v.buf;
    const oldLen = old.cells.length;
    const elemGc = this.resolveVecElemDesc(v, target);
    // Vec.push 每次重分配复制 old.cells（为捕获 STALE_REF），按实际复制单元数扣安全预算，不计入 T2.abstractSteps
    if (oldLen > 0) this.tickBudgetOnly(oldLen);
    const cells = old.cells.map((c) => {
      const nc = new Cell(this.nextId++, c.name, c.value, c.state, true, site, c.ty);
      nc.gcElemTypeIdx = c.gcElemTypeIdx > 0 ? c.gcElemTypeIdx : elemGc.typeIdx;
      nc.gcElemTypeDicts = c.gcElemTypeDicts ?? elemGc.typeDicts;
      return nc;
    });
    const pushedCell = new Cell(this.nextId++, `${v.t}[${cells.length}]`, val, "alive", true, site, elemTy);
    pushedCell.gcElemTypeIdx = elemGc.typeIdx;
    pushedCell.gcElemTypeDicts = elemGc.typeDicts;
    cells.push(pushedCell);
    v.buf = { res: this.newRes("buf", `Vec<${v.t}>`, site, true), cells };
    if (cells.length > v.cap) v.cap = cells.length;
    for (const c of old.cells) {
      c.dead = true;
      c.gen++;
    }
    old.cells.length = 0;
    this.release(old.res, "buf", site, true);
    if (this.prof !== null) {
      this.prof.onVecPush(v, v.buf, v.buf.res.id, oldLen, this.splitValueBytes(val, elemTy));
    }
  }

  pop(target: Value, site: string): Value {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const v = this.vecOf(target, site);
    this.checkBufExcl(v.buf, "write", 0, Infinity, true, site);
    const c = v.buf.cells.pop();
    if (c === undefined) return null;
    if (this.prof !== null) this.prof.onVecPop(v);
    const out = c.value;
    c.state = "moved";
    c.dead = true;
    c.gen++;
    return out;
  }

  clearVec(target: Value, site: string): void {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const v = this.vecOf(target, site);
    this.checkBufExcl(v.buf, "write", 0, Infinity, true, site);
    const elemGc = this.resolveVecElemDesc(v, target);
    const old = v.buf;
    const elems = old.cells.splice(0, old.cells.length);
    this.dropDetachedCells(elems, site, false, elemGc.typeIdx, elemGc.typeDicts);
    v.buf = { res: this.newRes("buf", `Vec<${v.t}>`, site, true), cells: [] };
    this.release(old.res, "buf", site, true);
    if (this.prof !== null) this.prof.onVecClear(v, v.buf, v.buf.res.id);
  }

  reserveVec(target: Value, add0: Value, site: string): void {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const v = this.vecOf(target, site);
    this.checkBufExcl(v.buf, "write", 0, Infinity, true, site);
    const add = this.val(add0, site);
    const addNum = isInt(add) ? Number(add.v) : 0;
    const old = v.buf;
    const oldLen = old.cells.length;
    const needCap = oldLen + addNum;
    if (needCap > v.cap) v.cap = needCap;
    // Vec.reserve 每次重分配复制 old.cells（为捕获 STALE_REF），按实际复制单元数扣安全预算，不计入 T2.abstractSteps
    if (oldLen > 0) this.tickBudgetOnly(oldLen);
    const cells = old.cells.map((c) => {
      const nc = new Cell(this.nextId++, c.name, c.value, c.state, true, site, c.ty);
      nc.gcElemTypeIdx = c.gcElemTypeIdx;
      nc.gcElemTypeDicts = c.gcElemTypeDicts;
      return nc;
    });
    v.buf = { res: this.newRes("buf", `Vec<${v.t}>`, site, true), cells };
    if (cells.length > v.cap) v.cap = cells.length;
    for (const c of old.cells) {
      c.dead = true;
      c.gen++;
    }
    old.cells.length = 0;
    this.release(old.res, "buf", site, true);
    if (this.prof !== null) this.prof.onVecReserve(v, v.buf, v.buf.res.id, oldLen, addNum);
  }

  truncateVec(target: Value, len0: Value, site: string): void {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const v = this.vecOf(target, site);
    this.checkBufExcl(v.buf, "write", 0, Infinity, true, site);
    const n = this.val(len0, site);
    if (!isInt(n) || n.v >= BigInt(v.buf.cells.length)) return;
    const elemGc = this.resolveVecElemDesc(v, target);
    const keep = Number(n.v);
    const dropped = v.buf.cells.splice(keep);
    if (this.prof !== null) this.prof.onVecTruncate(v, keep);
    this.dropDetachedCells(dropped, site, true, elemGc.typeIdx, elemGc.typeDicts);
  }

  insertVec(target: Value, idx0: Value, item: Value, site: string): void {
    let v: VecV;
    try {
      this.writeGate(target, "write", site);
      if (isLoc(target)) this.checkLocExcl(target, "write", site);
      v = this.vecOf(target, site);
      this.checkBufExcl(v.buf, "write", 0, Infinity, true, site);
    } catch (err) {
      this.discardValuesOnRecoverableFault([item], err, site);
    }
    const elemGc = this.resolveVecElemDesc(v, target);
    const elemTy = this.dictSlotTy(v.dicts?.[0]);
    const rawVal = this.use(this.ownArg(item, site), site);
    const val = elemTy !== null ? this.coerce(rawVal, elemTy, site) : rawVal;
    const idx = this.val(idx0, site);
    const idxNum = isInt(idx) ? Number(idx.v) : 0;
    const old = v.buf;
    const oldLen = old.cells.length;
    // Vec.insert 每次重分配复制 old.cells（为捕获 STALE_REF），按实际复制单元数扣安全预算，不计入 T2.abstractSteps
    if (oldLen > 0) this.tickBudgetOnly(oldLen);
    const cells = old.cells.map((c) => {
      const nc = new Cell(this.nextId++, c.name, c.value, c.state, true, site, c.ty);
      nc.gcElemTypeIdx = c.gcElemTypeIdx > 0 ? c.gcElemTypeIdx : elemGc.typeIdx;
      nc.gcElemTypeDicts = c.gcElemTypeDicts ?? elemGc.typeDicts;
      return nc;
    });
    const insertedCell = new Cell(this.nextId++, `${v.t}[${idxNum}]`, val, "alive", true, site, elemTy);
    insertedCell.gcElemTypeIdx = elemGc.typeIdx;
    insertedCell.gcElemTypeDicts = elemGc.typeDicts;
    cells.splice(idxNum, 0, insertedCell);
    v.buf = { res: this.newRes("buf", `Vec<${v.t}>`, site, true), cells };
    if (cells.length > v.cap) v.cap = cells.length;
    for (const c of old.cells) {
      c.dead = true;
      c.gen++;
    }
    old.cells.length = 0;
    this.release(old.res, "buf", site, true);
    if (this.prof !== null) {
      this.prof.onVecInsert(v, v.buf, v.buf.res.id, oldLen, idxNum, this.splitValueBytes(val, elemTy));
    }
  }

  /**
   * P-37 §3.6（设计卡 FC-9）：Vec<T: NonView + Clone>.extend_from_slice(mut self, src: []T)
   * - 逐元素执行完整 valClone（含用户泛型 Clone 字典分派），暂态已克隆副本挂接 inFlightOwners + 镜像 GC 复合根防漏根；
   * - 第 k 个元素克隆触发可恢复故障时，先摘除暂态根再经 dropDetachedCells 严格逆序析构 0..k-1 副本，保持原 Vec 长度与内容零改动；
   * - 全部克隆成功后再一次性原子切换新 buf 并失效旧 cells，天然支持自别名安全。
   */
  extendVecFromSlice(target: Value, srcArg: Value, site: string): void {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const v = this.vecOf(target, site);
    this.checkBufExcl(v.buf, "write", 0, Infinity, true, site);
    const srcVal = this.val(srcArg, site);
    if (!isView(srcVal) || srcVal.sb !== null) {
      throw new TypeConfusion(`jrt：Vec.extend_from_slice 期望 []T 切片，得到 ${describe(srcVal)} @${site}`);
    }
    const srcCells = this.viewCells(srcVal, site);
    if (srcCells.length === 0) return;
    const elemTy = this.dictSlotTy(v.dicts?.[0]);
    const elemGc = this.resolveVecElemDesc(v, target);
    const clonedCells: Cell[] = [];
    const inFlightEntry: InFlightOwner = { kind: "cells", cells: clonedCells, tag: "vec_extend_staging", site };
    this.inFlightOwners.push(inFlightEntry);
    const linkRoots = elemGc.typeIdx > 0 && !this.gcDomain.closed;
    const mirrorRoots: JnGcCompositeRoot[] = [];
    let committed = false;
    const initLen = v.buf.cells.length;
    try {
      for (let i = 0; i < srcCells.length; i++) {
        const sc = srcCells[i]!;
        const clonedRaw = this.valClone({ k: "loc", cell: sc, gen: sc.gen, path: [] }, site);
        const clonedVal = elemTy !== null ? this.coerce(clonedRaw, elemTy, site) : clonedRaw;
        const nc = new Cell(this.nextId++, `${v.t}[${initLen + i}]`, clonedVal, "alive", true, site, elemTy);
        nc.gcElemTypeIdx = elemGc.typeIdx;
        nc.gcElemTypeDicts = elemGc.typeDicts;
        clonedCells.push(nc);
        if (linkRoots) {
          mirrorRoots.push(
            gcCompLink(this.gcDomain, nc, elemGc.typeIdx, "stack_temp", `<vec_extend[${i}]>`, site, this.gcHost, elemGc.typeDicts),
          );
        }
      }
      const old = v.buf;
      const oldLen = old.cells.length;
      if (oldLen > 0) this.tickBudgetOnly(oldLen);
      const cells = old.cells.map((c) => {
        const nc = new Cell(this.nextId++, c.name, c.value, c.state, true, site, c.ty);
        nc.gcElemTypeIdx = c.gcElemTypeIdx > 0 ? c.gcElemTypeIdx : elemGc.typeIdx;
        nc.gcElemTypeDicts = c.gcElemTypeDicts ?? elemGc.typeDicts;
        return nc;
      });
      for (const c of clonedCells) {
        cells.push(c);
      }
      v.buf = { res: this.newRes("buf", `Vec<${v.t}>`, site, true), cells };
      if (cells.length > v.cap) v.cap = cells.length;
      for (const c of old.cells) {
        c.dead = true;
        c.gen++;
      }
      old.cells.length = 0;
      this.release(old.res, "buf", site, true);
      committed = true;
      if (this.prof !== null) {
        this.prof.onVecExtend(
          v,
          v.buf,
          v.buf.res.id,
          oldLen,
          clonedCells.map((c) => this.splitValueBytes(c.value, elemTy)),
        );
      }
    } finally {
      for (let i = mirrorRoots.length - 1; i >= 0; i--) {
        gcCompUnlink(this.gcDomain, mirrorRoots[i]!, site, this.gcHost);
      }
      const idx = this.inFlightOwners.lastIndexOf(inFlightEntry);
      if (idx >= 0) this.inFlightOwners.splice(idx, 1);
      if (!committed && clonedCells.length > 0) {
        this.dropDetachedCells(clonedCells, site, true, elemGc.typeIdx, elemGc.typeDicts);
      }
    }
  }

  removeVec(target: Value, idx0: Value, site: string): Value {
    this.writeGate(target, "write", site);
    if (isLoc(target)) this.checkLocExcl(target, "write", site);
    const v = this.vecOf(target, site);
    this.checkBufExcl(v.buf, "write", 0, Infinity, true, site);
    const idx = this.val(idx0, site);
    const idxNum = isInt(idx) ? Number(idx.v) : 0;
    const [removed] = v.buf.cells.splice(idxNum, 1);
    if (removed === undefined) throw new Error("jrt：remove 单元缺失");
    if (this.prof !== null) this.prof.onVecRemove(v, idxNum);
    const out = removed.value;
    removed.state = "moved";
    removed.dead = true;
    removed.gen++;
    return out;
  }

  len(target: Value, site: string): bigint {
    const d = this.deref(target, site);
    // D170 根治（core/01 §3）：str / String / literal 的 len 恒为 UTF-8 字节数
    if (isStr(d) || (isView(d) && d.sb !== null)) return BigInt(this.textBytes(d, site).length);
    // 读长度也是经视图的访问（R0 §1）：与 str 一致先校验缓冲区，不依赖 {ptr, len} 布局
    if (isView(d)) {
      if (d.exclTag !== undefined) this.checkExclAccess(d.exclTag.carrier, d.exclTag, "read", d.lo, d.hi, false, site);
      return BigInt(this.viewCells(d, site).length);
    }
    if (d !== null && typeof d === "object" && "k" in d && d.k === "rec" && d.t === "[]") {
      if (d.excl !== undefined) this.checkRecExcl(d, "read", 0, Infinity, true, site);
      return BigInt(Object.keys(d.f).length);
    }
    // R6-A2：Range/RangeInclusive 值为迭代源（`for i in r`）——长度为元素个数，空/反向区间归 0
    if (d !== null && typeof d === "object" && "k" in d && d.k === "rec" && (d.t === "Range" || d.t === "RangeInclusive")) {
      const s = d.f.start;
      const e = d.f.end;
      if (isInt(s) && isInt(e)) {
        const n = e.v - s.v + (d.t === "RangeInclusive" ? 1n : 0n);
        return n < 0n ? 0n : n;
      }
    }
    if (d !== null && typeof d === "object" && "k" in d && d.k === "inlinebuf") {
      if (!d.buf.res.live) throw new Violation("UAF", `InlineBuf 缓冲区（分配于 ${d.buf.res.site}）已释放`, site);
      this.checkBufExcl(d.buf, "read", 0, Infinity, true, site);
      return BigInt(d.buf.cells.length);
    }
    const vv = this.vecOf(d, site);
    this.checkBufExcl(vv.buf, "read", 0, Infinity, true, site);
    return BigInt(vv.buf.cells.length);
  }

  /** v.as_slice() / v.as_mut_slice()：视图持有当前缓冲区与代际号；mutable=true 在 Vec/InlineBuf.buf 上建独占根标签 */
  asSlice(target: Value, site: string, mutable = false): View {
    if (isLoc(target)) this.checkLocExcl(target, mutable ? "write" : "read", site);
    const d0 = this.deref(target, site);
    const isIb = d0 !== null && typeof d0 === "object" && "k" in d0 && d0.k === "inlinebuf";
    const v: VecV | InlineBufV = isIb ? this.inlineBufOf(d0, site) : this.vecOf(target, site);
    const len = v.buf.cells.length;
    let exclTag: ExclTagNode | undefined;
    if (mutable) {
      const carrier = (v.buf.excl ??= { kind: "buf", roots: [] });
      this.checkExclAccess(carrier, null, "write", 0, len, true, site);
      exclTag = this.pushExclTag(carrier, null, "mut", 0, len, false, site);
    } else {
      this.checkBufExcl(v.buf, "read", 0, len, false, site);
    }
    const viewDicts = isIb ? (v.dicts !== undefined && v.dicts.length > 0 ? [v.dicts[0]!] : undefined) : v.dicts;
    return {
      k: "view",
      sb: null,
      buf: v.buf,
      cells: [...v.buf.cells],
      lo: 0,
      hi: len,
      ...(mutable ? { mutable: true } : {}),
      ...(viewDicts !== undefined ? { dicts: viewDicts } : {}),
      ...(exclTag !== undefined ? { exclTag } : {}),
    };
  }

  /** P37 / D336：为定长数组 `[N]T` 惰性创建并复用双向同步的代理单元表 */
  private ensureArrayElemCells(rec: Rec, root: Loc, site: string): Cell[] {
    if (rec.elemCells !== undefined) return rec.elemCells;
    const keys = Object.keys(rec.f);
    const cells: Cell[] = keys.map((k) => {
      const c = new Cell(this.nextId++, `arr[${k}]`, rec.f[k], "alive", false, site, rec.elemTy ?? null);
      c.arrayBacking = { rec, key: k, hostCell: root.cell, hostPath: root.path };
      return c;
    });
    rec.elemCells = cells;
    return cells;
  }

  /**
   * 统一降级与数组取切片入口（P-25 VC-3 + P-37 D336 + P-38 Q16）：
   * 1) [N]T → []T / mut []T：mutable=true 在 Rec.excl 建独占根标签，mutable=false 检查读冲突；
   * 2) 具名/位置上的 mut []T / arena mut guard → 只读 []T（mutable=false）：直走只读校验并压入 read 子标签（不经 use 写校验）；
   * 3) 右值 mut []T → 只读 []T（mutable=false）：原子将右值 mut 标签转为同父下的 read 标签并释放原 mut 标签（零泄漏）；
   * 4) 其余位置经 use（mutable=true 产 mut 子标签），非位置只读视图幂等原样返回。
   */
  demote(place: Value, site: string, mutable = false): Value {
    const raw = isLoc(place) ? this.lread(place, site) : place;
    const base = this.deref(raw, site);
    if (base !== null && typeof base === "object" && base.k === "rec" && base.t === "[]") {
      const root = isLoc(place) ? place : this.tmp(place, site);
      const cells = this.ensureArrayElemCells(base, root, site);
      let exclTag: ExclTagNode | undefined;
      if (mutable) {
        const carrier = (base.excl ??= { kind: "rec", roots: [] });
        this.checkExclAccess(carrier, null, "write", 0, cells.length, true, site);
        exclTag = this.pushExclTag(carrier, null, "mut", 0, cells.length, false, site);
      } else {
        this.checkRecExcl(base, "read", 0, cells.length, false, site);
      }
      const viewDicts = this.arrayElemDicts(base);
      return {
        k: "view",
        sb: null,
        buf: null,
        cells: [...cells],
        lo: 0,
        hi: cells.length,
        hostCell: root.cell,
        hostGen: root.cell.gen,
        ...(mutable ? { mutable: true } : {}),
        ...(viewDicts !== undefined ? { dicts: viewDicts } : {}),
        ...(exclTag !== undefined ? { exclTag } : {}),
      };
    }
    if (!mutable) {
      if (raw === null || raw === undefined) return raw;
      // 非位置右值 ArenaGuardV（如 `W { f: sr.get()? }`）必须保留守卫外壳归宿主析构，不得解壳丢守卫（D304）
      if (!isLoc(place) && isArenaGuard(raw)) {
        if (raw.view !== null && raw.view.sb === null && raw.view.mutable === true && raw.view.exclTag !== undefined) {
          const oldTag = raw.view.exclTag;
          this.checkExclAccess(oldTag.carrier, oldTag, "read", raw.view.lo, raw.view.hi, oldTag.wholeCarrier, site);
          const rTag = this.pushExclTag(oldTag.carrier, oldTag.parent, "read", raw.view.lo, raw.view.hi, oldTag.wholeCarrier, site);
          this.releaseExclTag(oldTag);
          (raw as { view: View }).view = { ...raw.view, mutable: false, exclTag: rTag };
        }
        return raw;
      }
      if (isView(base) && base.sb === null) {
        if (isLoc(place)) {
          // 右值临时槽（rval）直接移出后转换，普通位置建只读子标签
          if (place.path.length === 0 && place.cell.rval) {
            const moved = this.use(place, site);
            return this.demote(moved, site, false);
          }
          if (base.exclTag !== undefined) {
            this.checkExclAccess(base.exclTag.carrier, base.exclTag, "read", base.lo, base.hi, base.exclTag.wholeCarrier, site);
            const rTag = this.pushExclTag(base.exclTag.carrier, base.exclTag, "read", base.lo, base.hi, base.exclTag.wholeCarrier, site);
            return { ...base, mutable: false, exclTag: rTag };
          }
          return base.mutable === true ? { ...base, mutable: false } : base;
        }
        // 非位置右值 mut []T：原子替换为同父下的 read 标签，释放原右值 mut 标签（零泄漏）
        if (base.mutable === true) {
          if (base.exclTag !== undefined) {
            const oldTag = base.exclTag;
            this.checkExclAccess(oldTag.carrier, oldTag, "read", base.lo, base.hi, oldTag.wholeCarrier, site);
            const rTag = this.pushExclTag(oldTag.carrier, oldTag.parent, "read", base.lo, base.hi, oldTag.wholeCarrier, site);
            this.releaseExclTag(oldTag);
            return { ...base, mutable: false, exclTag: rTag };
          }
          return { ...base, mutable: false };
        }
        return base;
      }
    }
    const v = isLoc(place) ? this.use(place, site) : place;
    if (isView(v) && v.sb === null && !mutable && v.mutable === true) {
      if (v.exclTag !== undefined) {
        const oldTag = v.exclTag;
        const rTag = this.pushExclTag(oldTag.carrier, oldTag.parent, "read", v.lo, v.hi, oldTag.wholeCarrier, site);
        this.releaseExclTag(oldTag);
        return { ...v, mutable: false, exclTag: rTag };
      }
      return { ...v, mutable: false };
    }
    return v;
  }

  /**
   * 形参入槽稳定化（总计划 §8.8 J2）：右值临时槽移出值（值落入形参槽，重复读取不再误报
   * STALE_REF）；普通位置原样返回，保持对调用方存储的借用引用
   */
  stabilize(place: Value, site: string): Value {
    if (isLoc(place) && place.path.length === 0 && place.cell.rval) return this.use(place, site);
    return place;
  }

  /**
   * own 形参 / 内建 own 形参的实参取值（core/02 §2.1，D114）：调用点对 TrivialCopy 的具名位置、视图、临时值不写 `own`，实参以位置引用到达，
   * 与写了 `own` 的 `take` 要得到同样的结果——
   * - 语句级临时（`rt.tmp` 产出的纯右值，如 `pass_back(new heap Node {…})`、`v.push(mk())`）：非平凡值移出（语句出口不再析构它），平凡值复制；
   * - 右值临时（`tmpRval`）：`use` 移出；
   * - 具名位置：平凡值按位复制（own 形参归被调方、可重赋值，位置引用会让被调方的写回到调用方的槽；源保持 Alive）；
   *   非平凡值保持位置引用（检查器已拒绝不写 own 的具名 NeedsDrop 实参，这里不改它的旧行为）。
   * 非位置值原样返回。
   */
  ownArg(a: Value, site: string): Value {
    if (!isLoc(a)) return a;
    if (a.path.length === 0 && a.cell.stmtTemp) return this.take(a, site);
    if (a.path.length === 0 && a.cell.rval) return this.use(a, site);
    this.checkLoc(a, site);
    const v = this.lread(a, site);
    const st = this.storage(v);
    // 设计卡 FC-10（SOP §4.3 根本连带修复）：TrivialCopy 与 SharedValue（gc / String 等）具名位置不写 own 传入 own 形参时
    // 按类型统一复制/retain 为独立拥有值，绝不把 Loc 存入 owned=true 槽
    if (st === "trivial" || st === "shared") return this.copy(v, site);
    return a;
  }

  /** own 形参入槽：调用点不写 own 的实参按 `ownArg` 归一（D114）；其余同 `stabilize` */
  stabilizeOwn(place: Value, site: string): Value {
    return this.ownArg(place, site);
  }

  private viewCells(w: View, site: string): readonly Cell[] {
    if (w.arenaChunk !== undefined) {
      if (w.arenaChunk !== null && w.arenaChunk.freed) {
        throw new Violation("UAF", `Arena 切片视图所属底层块 #${w.arenaChunk.id} 已释放`, site);
      }
      return w.cells;
    }
    if (w.hostCell !== undefined) {
      if (w.hostCell.dead) throw new Violation("UAF", `切片视图的宿主数组 ${w.hostCell.name} 存储已释放`, site);
      if (w.hostCell.gen !== w.hostGen || w.hostCell.state !== "alive") {
        throw new Violation("STALE_REF", `切片视图的宿主数组 ${w.hostCell.name} 已被移出或覆写`, site);
      }
      return w.cells;
    }
    if (w.buf === null) throw new TypeConfusion(`jrt：期望切片视图 @${site}`);
    if (!w.buf.res.live) throw new Violation("STALE_REF", `切片视图的缓冲区（分配于 ${w.buf.res.site}）已重新分配或释放`, site);
    return w.cells;
  }

  /** 切片的子视图 s[i..j]（`s[i..j]` / `s.slice` 恒只读；`m.slice_mut` / `m.split_at_mut` 保持 `mutable: true`） */
  subSlice(w: View, i: bigint, j: bigint, site: string, mutable = false): View {
    if (w.sb !== null) {
      const bytes = this.textBytes(w, site);
      const n = BigInt(bytes.length);
      if (this.prof !== null) this.prof.onBoundsCheck();
      if (i < 0n || i > j || j > n) {
        throw new Fault("INDEX_OUT_OF_BOUNDS", `字符串切片区间 [${i}, ${j}) 不在 [0, ${n}]`, site);
      }
      this.checkUtf8SliceBoundary(bytes, Number(i), Number(j), site);
      return {
        k: "view",
        sb: w.sb,
        buf: null,
        cells: [],
        lo: w.lo + Number(i),
        hi: w.lo + Number(j),
        ...(w.arenaChunk !== undefined ? { arenaChunk: w.arenaChunk } : {}),
      };
    }
    const n = BigInt(this.viewCells(w, site).length);
    if (this.prof !== null) this.prof.onBoundsCheck();
    if (i < 0n || i > j || j > n) throw new Fault("INDEX_OUT_OF_BOUNDS", `区间 [${i}, ${j}) 不在 [0, ${n}]`, site);
    const subLo = w.lo + Number(i);
    const subHi = w.lo + Number(j);
    let exclTag: ExclTagNode | undefined;
    if (w.exclTag !== undefined) {
      this.checkExclAccess(w.exclTag.carrier, w.exclTag, mutable ? "write" : "read", subLo, subHi, false, site);
      exclTag = this.pushExclTag(w.exclTag.carrier, w.exclTag, mutable ? "mut" : "read", subLo, subHi, false, site);
    }
    return {
      k: "view",
      sb: null,
      buf: w.buf,
      cells: w.cells.slice(Number(i), Number(j)),
      lo: subLo,
      hi: subHi,
      ...(w.hostCell !== undefined ? { hostCell: w.hostCell, hostGen: w.hostGen } : {}),
      ...(w.arenaChunk !== undefined ? { arenaChunk: w.arenaChunk } : {}),
      ...(w.arenaBase !== undefined ? { arenaBase: w.arenaBase + Number(i) } : {}),
      ...(mutable ? { mutable: true } : {}),
      ...(w.dicts !== undefined ? { dicts: w.dicts } : {}),
      ...(exclTag !== undefined ? { exclTag } : {}),
    };
  }

  private checkUtf8SliceBoundary(bytes: Uint8Array, lo: number, hi: number, site: string): void {
    if (!isUtf8CharBoundary(bytes, lo) || !isUtf8CharBoundary(bytes, hi)) {
      throw new Fault("INDEX_OUT_OF_BOUNDS", `字符串切片 [${lo}, ${hi}) 落在非 UTF-8 字符边界`, site);
    }
  }

  /** 下标的元素位置（core/01 §2 + P-37 Q8=A SlotBuf 已占用槽）：越界或空槽为故障，先于访问 */
  elemLoc(target: Value, i: bigint, site: string): Loc {
    const d = this.deref(target, site);
    if (d !== null && typeof d === "object" && "k" in d && d.k === "slotbuf") {
      if (!d.res.live) throw new Violation("UAF", `SlotBuf 缓冲区（分配于 ${d.res.site}）已释放`, site);
      if (this.prof !== null) this.prof.onBoundsCheck();
      if (i < 0n || i >= BigInt(d.cap)) {
        throw new Fault("INDEX_OUT_OF_BOUNDS", `SlotBuf 下标 ${i} 不在 [0, ${d.cap})`, site);
      }
      const idx = Number(i);
      if (this.prof !== null) this.prof.onSlotBufProbe(d, idx);
      const c = d.cells[idx] ?? null;
      // 变异锚点 M4（P37 Q8=A）：SlotBuf 空槽下标必须抛 INDEX_OUT_OF_BOUNDS
      if (c === null) {
        throw new Fault("INDEX_OUT_OF_BOUNDS", `SlotBuf 槽位 ${i} 未占用`, site);
      }
      return { k: "loc", cell: c, gen: c.gen, path: [] };
    }
    const isIb = d !== null && typeof d === "object" && "k" in d && d.k === "inlinebuf";
    const cells = isView(d) ? this.viewCells(d, site) : isIb ? this.inlineBufOf(d, site).buf.cells : this.vecOf(d, site).buf.cells;
    if (this.prof !== null) this.prof.onBoundsCheck();
    if (i < 0n || i >= BigInt(cells.length)) {
      throw new Fault("INDEX_OUT_OF_BOUNDS", `下标 ${i} 不在 [0, ${cells.length})`, site);
    }
    const c = cells[Number(i)];
    if (c === undefined) throw new Error("jrt：下标单元缺失");
    const idx = Number(i);
    if (this.prof !== null) {
      if (isView(d)) {
        if (d.arenaChunk !== undefined && d.arenaChunk !== null) {
          const slot = (d.arenaBase ?? d.lo) + idx;
          this.prof.onArenaSlotAccess(d.arenaChunk, slot);
        } else if (d.buf !== null) {
          this.prof.onContigBufAccess(d.buf, d.lo + idx, this.splitValueBytes(c.value, c.ty).slotStride || 8);
        } else if (d.hostCell !== undefined) {
          this.prof.onFixedArrayAccess(d.hostCell, d.lo + idx, this.splitValueBytes(c.value, c.ty).slotStride || 8);
        }
      } else if (!isIb) {
        const vv = d as VecV;
        this.prof.onContigBufAccess(vv.buf, idx, this.elemSizeFromDicts(vv.dicts) || this.splitValueBytes(c.value, c.ty).slotStride || 8);
      }
    }
    if (isView(d)) {
      return {
        k: "loc",
        cell: c,
        gen: c.gen,
        path: [],
        ...(d.exclTag !== undefined ? { exclTag: d.exclTag, exclLo: d.lo + idx, exclHi: d.lo + idx + 1, exclWhole: false } : {}),
      };
    }
    const vv = d as VecV | InlineBufV;
    return {
      k: "loc",
      cell: c,
      gen: c.gen,
      path: [],
      ...(vv.buf.excl !== undefined ? { exclBuf: vv.buf, exclLo: idx, exclHi: idx + 1, exclWhole: false } : {}),
    };
  }

  // ---- 整数（core/01 §1.3；R0 §8） --------------------------------------------

  private fit(x: bigint, t: IntTy, site: string): bigint {
    const { min, max } = intRange(t);
    if (x < min || x > max) throw new Fault("INTEGER_OVERFLOW", `${x} 超出 ${t}`, site);
    return x;
  }

  add(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    return this.fit(a + b, t, site);
  }
  sub(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    return this.fit(a - b, t, site);
  }
  mul(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    return this.fit(a * b, t, site);
  }
  neg(a: bigint, t: IntTy, site: string): bigint {
    return this.fit(-a, t, site);
  }
  /** BigInt 的 / 与 % 向零取整，与规范一致；MIN / -1 由 fit 判溢出 */
  div(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    if (b === 0n) throw new Fault("DIVIDE_BY_ZERO", "除数为 0", site);
    return this.fit(a / b, t, site);
  }
  rem(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    if (b === 0n) throw new Fault("DIVIDE_BY_ZERO", "除数为 0", site);
    const { min } = intRange(t);
    if (a === min && b === -1n && min < 0n) throw new Fault("INTEGER_OVERFLOW", `${t} MIN % -1`, site);
    return a % b;
  }
  private shiftCheck(n: bigint, t: IntTy, site: string): void {
    if (n < 0n || n >= bitsOf(t).bits) throw new Fault("INTEGER_OVERFLOW", `移位量 ${n} 不在 [0, ${bitsOf(t).bits})`, site);
  }
  /** 左移：移出的位丢弃，不算溢出（core/01 §1.3 第 3 条） */
  shl(a: bigint, n: bigint, t: IntTy, site: string): bigint {
    this.shiftCheck(n, t, site);
    return wrap(a << n, t);
  }
  /** 右移：有符号为算术右移（BigInt >> 即算术右移） */
  shr(a: bigint, n: bigint, t: IntTy, site: string): bigint {
    this.shiftCheck(n, t, site);
    return a >> n;
  }
  /** .as<T>()：整数间截断取低位按补码解释，永不故障（core/01 §1.3 第 7 条） */
  asInt(a: bigint, t: IntTy): bigint {
    return wrap(a, t);
  }
  /** 浮点 → 整数：向零取整后饱和，NaN 得 0 */
  floatToInt(x: number, t: IntTy): bigint {
    if (Number.isNaN(x)) return 0n;
    const { min, max } = intRange(t);
    if (x === Infinity) return max;
    if (x === -Infinity) return min;
    const z = BigInt(Math.trunc(x));
    return z < min ? min : z > max ? max : z;
  }
  /** .try_as<T>()：不在范围返回 null，由调用方装成错误值（core/01 §1.3 第 8 条） */
  tryAsInt(a: bigint, t: IntTy): bigint | null {
    const { min, max } = intRange(t);
    return a < min || a > max ? null : a;
  }

  // =========================================================================
  // R2：语句级临时与值 / 位置转换（R0 §2、§3）
  // =========================================================================

  tmark(): number {
    return this.temps.length;
  }

  /** 语句出口（JRT-INV-1 机制 1、FC-10；S2.7-2 关闭 D333）：先析构（c 留在 this.temps 栈顶，alreadyTracked=true），finally 中置 moved/dead/gen++、弹出并原位摘根 */
  tend(mark: number, site: string): void {
    let firstFault: Fault | null = null;
    while (this.temps.length > mark) {
      const c = this.temps[this.temps.length - 1];
      if (c === undefined) break;
      if (c.owned && c.state === "alive") {
        try {
          this.writeGate(c, "drop", site);
        } catch (err) {
          const ti = this.temps.lastIndexOf(c);
          if (ti >= 0) this.temps.splice(ti, 1);
          if (err instanceof Fault && !JN_GC_FATAL_FAULT_CODES.has(err.fault) && this.isSecondRecoverableTeardownFault(err, firstFault)) {
            throw new Fault("FAULT_DURING_TEARDOWN", `语句临时故障拆除期间再次触发故障（原故障 ${err.fault}）：${err.message}`, site);
          }
          throw err;
        }
      }
      let tempErr: unknown = null;
      let hasTempErr = false;
      const wasAlive = c.state === "alive";
      try {
        if (c.owned && wasAlive) {
          this.dropValue(c.value, site, true);
        }
      } catch (err) {
        tempErr = err;
        hasTempErr = true;
      } finally {
        if (wasAlive) this.releaseExclTagsInValue(c.value);
        c.state = "moved";
        c.dead = true;
        c.gen++;
        if (this.temps[this.temps.length - 1] === c) {
          this.temps.pop();
        } else {
          const ti = this.temps.lastIndexOf(c);
          if (ti >= 0) this.temps.splice(ti, 1);
        }
        this.unlinkCellGcRoot(c, site);
      }
      if (hasTempErr) {
        if (!(tempErr instanceof Fault)) throw tempErr;
        if (JN_GC_FATAL_FAULT_CODES.has(tempErr.fault)) throw tempErr;
        if (this.isSecondRecoverableTeardownFault(tempErr, firstFault)) {
          throw new Fault(
            "FAULT_DURING_TEARDOWN",
            `语句临时故障拆除期间再次触发可恢复故障（原故障 ${tempErr.fault}）：${tempErr.message}`,
            site,
          );
        }
        if (this.temps.length <= mark) throw tempErr;
        firstFault = tempErr;
        this.markInFlightTeardownFault(tempErr);
      }
    }
    if (firstFault !== null) throw firstFault;
  }

  /** 右值当位置用：放入语句级临时 */
  tmp(v: Value, site: string): Loc {
    const c = new Cell(this.nextId++, "<临时>", v, "alive", true, site);
    c.stmtTemp = true;
    this.temps.push(c);
    if (this.prof !== null) this.prof.onTempLength(this.temps.length);
    return { k: "loc", cell: c, gen: c.gen, path: [] };
  }

  /** 借用的临时：随语句出口失效但不析构（值仍归原持有者，如 Result 中的错误值） */
  tmpBorrow(v: Value, site: string): Loc {
    const c = new Cell(this.nextId++, "<借用临时>", v, "alive", false, site);
    this.temps.push(c);
    if (this.prof !== null) this.prof.onTempLength(this.temps.length);
    return { k: "loc", cell: c, gen: c.gen, path: [] };
  }

  /** 右值产出的临时位置（自定义 @operator("[]") 与区间切片）：rt.use 时直接移出，不重复拷贝 */
  tmpRval(v: Value, site: string): Loc {
    const c = new Cell(this.nextId++, "<右值临时>", v, "alive", true, site);
    c.rval = true;
    this.temps.push(c);
    if (this.prof !== null) this.prof.onTempLength(this.temps.length);
    return { k: "loc", cell: c, gen: c.gen, path: [] };
  }

  /**
   * for own x in own c 的第 i 个元素（core/02 §4.5）：按槽位顺序移出；
   * 提前退出时剩余元素随容器残骸按 RAII 析构（Vec 析构只析构仍 Alive 的元素）
   */
  drainAt(place: Value, i: bigint, site: string): Value {
    this.writeGate(place, "move", site);
    // R6-A2：`for own x in own a`——定长数组（含 heap [N]T）元素按字段移出
    const d0 = this.deref(this.val(place, site), site);
    if (d0 !== null && typeof d0 === "object" && "k" in d0 && d0.k === "rec" && d0.t === "[]") {
      if (this.prof !== null) this.prof.onBoundsCheck();
      if (!(String(i) in d0.f)) throw new Fault("INDEX_OUT_OF_BOUNDS", `定长数组消费下标 ${i} 越界`, site);
      return this.moveField(d0, String(i), site);
    }
    if (d0 !== null && typeof d0 === "object" && "k" in d0 && d0.k === "inlinebuf") {
      if (!d0.buf.res.live) throw new Violation("UAF", `InlineBuf 缓冲区（分配于 ${d0.buf.res.site}）已释放`, site);
      const c = d0.buf.cells[Number(i)];
      if (c === undefined) throw new Error("jrt：InlineBuf drain 越界");
      if (c.state !== "alive") throw new Violation("READ_MOVED", `元素 ${c.name} 已移交`, site);
      c.state = "moved";
      c.gen++;
      return c.value;
    }
    const v = this.vecOf(place, site);
    const c = v.buf.cells[Number(i)];
    if (c === undefined) throw new Error("jrt：drain 越界");
    if (c.state !== "alive") throw new Violation("READ_MOVED", `元素 ${c.name} 已移交`, site);
    c.state = "moved";
    c.gen++;
    return c.value;
  }

  /** 位置当值用：复制（TrivialCopy 按值、SharedValue 计数加一）；右值临时直接移出 */
  use(p: Value, site: string): Value {
    if (isLoc(p) && p.path.length === 0 && p.cell.rval) {
      this.checkLoc(p, site);
      this.writeGate(p, "move", site);
      const v = p.cell.value;
      p.cell.state = "moved";
      p.cell.gen++;
      return v;
    }
    return isLoc(p) ? this.copy(this.lread(p, site), site) : p;
  }

  /** 读值不复制（运算、判断、比较用） */
  val(p: Value, site: string): Value {
    return isLoc(p) ? this.lread(p, site) : p;
  }

  /** own：移出位置。根单元置 Moved；字段路径按字段移出（钩子内 own self.f） */
  take(p: Value, site: string): Value {
    if (!isLoc(p)) return p;
    this.checkLoc(p, site);
    // TrivialCopy 的 own 是按位复制，源保持 Alive（core/02 §2.2.1 第 1 条）
    if (this.storage(this.lread(p, site)) === "trivial") return this.copy(this.lread(p, site));
    this.writeGate(p, "move", site);
    if (p.path.length === 0) {
      const v = p.cell.value;
      p.cell.state = "moved";
      p.cell.gen++;
      return v;
    }
    let host: Value = p.cell.value;
    for (const f of p.path.slice(0, -1)) host = this.field(host, f, site);
    return this.moveField(host, p.path[p.path.length - 1] ?? "", site);
  }

  /** return x：拥有的根绑定按移交，其余按复制（core/02 §3.1 第 4 条） */
  ret(p: Value, site: string): Value {
    if (isLoc(p) && p.path.length === 0 && p.cell.owned) return this.take(p, site);
    return this.use(p, site);
  }

  /**
   * return x / 块尾值为绑定名时：槽里是位置引用（引用形参、借用绑定）则复制；
   * 槽自己拥有则移交；其余复制（core/02 §3.1 第 4 条）
   */
  retBinding(c: Cell, site: string): Value {
    const v = this.read(c, site);
    if (isLoc(v)) return this.use(v, site);
    // FC-18：绝不把 ArenaGuardV 移出函数（按值复制内层，守卫留在槽内由出口解锁）
    if (isArenaGuard(v)) return this.copy(this.deref(v, site));
    if (v !== null && typeof v === "object" && "k" in v && v.k === "hfn" && v.stackGuard === true) return v.fn;
    if (c.owned && this.storage(v) !== "trivial") return this.move(c, site);
    return this.copy(v, site);
  }

  /** 被丢弃的右值立即析构（表达式语句） */
  discard(v: Value, site: string): void {
    if (!isLoc(v)) this.dropValue(v, site);
  }

  /**
   * 栈 `dyn` / `mut dyn` 擦除位求值（next/01 §2.1，S1.3 验收 B3/M4）：
   * gplace 产出的值归一为"借用胖指针"——位置引用逐层解到非位置值的宿主位
   * （槽里存位置引用 = 视图值 / 借用形参的胖指针，取其内层指向真正宿主）；
   * 右值（具体值）入语句临时——静态 E0207 已拦，此处兜底不扩展其寿命。
   */
  /** 每个字段都是视图，或又是这样的记录。标量、Vec 等拥有存储的记录不算。 */
  /** 字符串字面量的 `.rodata` 静态头：不借任何槽（P-25 §3 第 2 条，Q7） */
  private staticStrView(s: Extract<Value, { k: "str" }>): View {
    return { k: "view", sb: s.sb, buf: null, cells: [], lo: 0, hi: strBufBytes(s.sb).length };
  }

  /**
   * 栈 `dyn` 擦除（P-25 §3 第 2 条，`v2.2`）：一律取被擦除源的位置 `Loc`，
   * Origin(dyn(x)) = PlaceRoot(x) ∪ Origin(x)，与 16B `{ data_ptr, vtable_ptr }` 同构。
   * - 字面量源按源表达式判定：非位置的静态串右值，或解到语句临时槽里的静态串，产出静态头 `View`；
   * - 具名槽里存着静态串（`var s: str = "abc"`）不算字面量源：就地规范化为 `View` 以便分派，仍返回 `Loc`，
   *   出作用域 UAF、覆写 STALE_REF（`P25-G2-N9`）；
   * - 其余（切片、`str` 视图、只含视图的记录、有存储的记录、非视图值、右值临时）返回 `Loc`。
   */
  /**
   * 擦除位置上的 `own x`（台账 D118，core/03 §3.4）：x 是平凡值时 own 是空操作，擦除借 x 所在的位置（等同不写 own）；
   * 其余值按移交处理——`take` 移出成语句级临时，d 借临时
   */
  dynOfOwn(place: Value, site: string, hint?: Value, isMutDyn = false, fmtDesc?: FmtDebugDesc): Value {
    if (isLoc(place) && this.storage(this.lread(place, site)) === "trivial") return this.dynOf(place, site, hint, isMutDyn, fmtDesc);
    return this.dynOf(this.take(place, site), site, hint, isMutDyn, fmtDesc);
  }

  dynOf(v: Value, site: string, hint?: Value, isMutDyn = false, fmtDesc?: FmtDebugDesc): Value {
    const inheritedFmt = fmtDesc ?? this.extractFmtDesc(v);
    const attachFmt = (val: Value): Value => {
      if (inheritedFmt === undefined) return val;
      if (isLoc(val)) return { ...val, fmtDesc: inheritedFmt };
      if (isView(val)) return { ...val, fmtDesc: inheritedFmt };
      return val;
    };
    const hintHead =
      hint !== null && hint !== undefined && typeof hint === "object" && "k" in hint && hint.k === "tdict"
        ? ((hint as TypeDict).head ?? (hint as TypeDict).name ?? null)
        : null;
    if (!isLoc(v) && isStr(v) && v.lit === true && (hintHead === null || hintHead === "str")) {
      return attachFmt(this.staticStrView(v));
    }
    let cur = v;
    let srcLocTag: ExclTagNode | undefined;
    for (;;) {
      if (!isLoc(cur)) {
        cur = this.tmp(cur, site);
        break;
      }
      if (cur.exclTag !== undefined) srcLocTag = cur.exclTag;
      const inner = this.val(cur, site);
      if (!isLoc(inner)) break;
      cur = inner;
    }
    const inner = this.val(cur, site);
    const tempName = isLoc(cur) ? cur.cell.name : "";
    const temp = tempName === "<临时>" || tempName === "<右值临时>" || tempName === "<借用临时>";
    const applyHint = (view: View): void => {
      if (
        view.sb === null &&
        hint !== null && hint !== undefined && typeof hint === "object" && "k" in hint && hint.k === "tdict" &&
        ((hint as TypeDict).head === "[]" || (hint as TypeDict).head === "mut []")
      ) {
        view.dicts = (hint as TypeDict).instanceDicts ?? [];
      }
    };
    // 1) 源为带独占标签的视图（mut []T / 降级 []T 或 arena mut guard）：直接派生新 View 持子标签，防方法分派读回父槽撞子标签；
    //    保留源具体类型位 innerView.mutable（以便 dyn ReadHead 仍分派到 impl ReadHead for mut []T），读写权限由 childTag.kind 精确控制
    const innerView = isView(inner) ? inner : isArenaGuard(inner) && inner.view !== null ? inner.view : null;
    if (innerView !== null && innerView.sb === null && innerView.exclTag !== undefined) {
      const parentTag = innerView.exclTag;
      this.checkExclAccess(parentTag.carrier, parentTag, isMutDyn ? "write" : "read", innerView.lo, innerView.hi, parentTag.wholeCarrier, site);
      const childTag = this.pushExclTag(parentTag.carrier, parentTag, isMutDyn ? "mut" : "read", innerView.lo, innerView.hi, parentTag.wholeCarrier, site);
      const derived: View = { ...innerView, exclTag: childTag };
      applyHint(derived);
      return attachFmt(derived);
    }
    let out: Value = cur;
    if (isStr(inner) && inner.lit === true) {
      if (hintHead === null || hintHead === "str") {
        if (temp) {
          out = this.staticStrView(inner);
        } else if (isLoc(cur) && cur.path.length === 0) {
          cur.cell.value = this.staticStrView(inner);
        }
      } else if (hintHead === "String") {
        const asString: StrV = { k: "str", sb: inner.sb };
        if (temp) {
          out = asString;
        } else if (isLoc(cur) && cur.path.length === 0) {
          cur.cell.value = asString;
        }
      }
    }
    const view = isView(out) ? out : isLoc(out) && isView(this.val(out, site)) ? (this.val(out, site) as View) : null;
    if (view !== null) applyHint(view);
    // 2) 源为已有独占标签的 mut dyn Loc（重借 mut dyn → mut dyn 或降级 mut dyn → dyn）
    if (isLoc(out) && srcLocTag !== undefined) {
      this.checkExclAccess(srcLocTag.carrier, srcLocTag, isMutDyn ? "write" : "read", srcLocTag.lo, srcLocTag.hi, srcLocTag.wholeCarrier, site);
      const childTag = this.pushExclTag(srcLocTag.carrier, srcLocTag, isMutDyn ? "mut" : "read", srcLocTag.lo, srcLocTag.hi, srcLocTag.wholeCarrier, site);
      return attachFmt({
        k: "loc",
        cell: out.cell,
        gen: out.gen,
        path: out.path,
        ...(out.root !== undefined ? { root: out.root } : {}),
        exclTag: childTag,
        exclOwned: true,
        exclLo: childTag.lo,
        exclHi: childTag.hi,
        exclWhole: childTag.wholeCarrier,
      });
    }
    // 3) 源为具体宿主 Loc 擦除为 mut dyn：在宿主 Cell 上懒建独占载体并压入根标签
    if (isLoc(out) && isMutDyn) {
      const carrier = (out.cell.excl ??= { kind: "cell", roots: [] });
      this.checkExclAccess(carrier, null, "write", 0, Infinity, true, site);
      const rootTag = this.pushExclTag(carrier, null, "mut", 0, Infinity, true, site);
      return attachFmt({
        k: "loc",
        cell: out.cell,
        gen: out.gen,
        path: out.path,
        ...(out.root !== undefined ? { root: out.root } : {}),
        exclTag: rootTag,
        exclOwned: true,
        exclLo: 0,
        exclHi: Infinity,
        exclWhole: true,
      });
    }
    return attachFmt(out);
  }

  /**
   * dyn 视图槽重借（var d: dyn = …; d = …）：赋值换所指（重新借用），
   * 不写透进旧宿主——与 mut 形参的写透引用区分（S1.3 验收 B3）。
   */
  storeDyn(c: Cell, v: Value, site: string, hint?: Value): void {
    this.checkCell(c, site);
    // 重赋值也走擦除：槽里若已是视图值而不是位置，跳过 dynOf 会丢掉检查器记下的元素字典。
    this.assign(c, this.dynOf(v, site, hint), site);
  }

  /**
   * 字段 / 元素位 dyn 槽重借：目标位现值是位置引用（胖指针槽）→ dynOf 换所指；
   * 否则按值写入（与 lwrite 一致）。写 `h.d = g`（d: dyn）存 Loc{g} 而非拷贝（B3）。
   */
  lwriteDyn(l: Loc, v: Value, site: string): void {
    const cur = this.val(l, site);
    if (isLoc(cur)) {
      this.lwrite(l, this.dynOf(v, site), site);
      return;
    }
    this.lwrite(l, isLoc(v) ? this.use(v, site) : v, site);
  }

  // =========================================================================
  // R2：整数、运算、相等（core/01 §1、§1.3；R0 §8）
  // =========================================================================

  int(v: bigint, w: IntTy | null): IntV {
    return { k: "int", w, v };
  }

  /** 整数字面量：位宽待定（core/01 §1.1） */
  lit(raw: string): IntV {
    return { k: "int", w: null, v: BigInt(raw.replaceAll("_", "")) };
  }

  /** 设计卡 FC-6：仅将无位宽整数字面量（w === null）按目标浮点定型；已定宽 IntV 绝不转换 */
  coerceFloatLitForType(typeName: string, v: Value): Value {
    if ((typeName === "f32" || typeName === "f64") && isInt(v) && v.w === null) {
      const n = Number(v.v);
      return typeName === "f32" ? Math.fround(n) : n;
    }
    return v;
  }

  litForType(typeName: string, raw: string): Value {
    return this.coerceFloatLitForType(typeName, this.lit(raw));
  }

  char(c: string): CharV {
    return { k: "char", c };
  }

  /**
   * 类型边界唯一判定入口（B2b，设计卡 §0.4.2 / FC-1..FC-3 / FC-13）：
   * - 整数槽：无位宽字面量按目标宽度 fit（越界报 INTEGER_OVERFLOW）；同符号无损拓宽放行并定宽（core/01 §1）；窄化、跨符号及非整数一律 TypeConfusion；
   * - 浮点槽：复用唯一 coerceFloatLitForType（仅 number 与无位宽 w===null 整数字面量放行），已定宽 IntV 必 TypeConfusion；
   * - bool / char / guard / 可空标量 `"T?"`：肯定式白名单；
   * - 元组槽 `"(T0, ...)"` / 可空 `"(...)?"`：递归核对分量并复制返回重挂 fieldTys 的新 Rec（已匹配时快路径不分配，借用 Loc 解引用校验后原样返回）。
   */
  coerce(v: Value, ty: string | null, site: string): Value {
    const norm = normalizeSlotTy(ty);
    if (norm === null) return v;
    // borrow T / borrow(mut) T 前置分支保持不变
    if (norm === "guard") {
      const x = isLoc(v) ? this.lread(v, site) : v;
      if (!isGuard(x)) throw new TypeConfusion(`jrt：borrow 位置收到 ${describe(x)}，不是 guard @${site}`);
      return v;
    }
    // 台账 D103：外部函数桩返回的 undefined 须透传给 decl 标 uninit
    if (v === undefined && this.externCalls > 0) return v;
    const nullable = norm.endsWith("?");
    const base = nullable ? norm.slice(0, -1) : norm;
    if (v === null) {
      if (nullable) return null;
      throw new TypeConfusion(`jrt：null 不能定型为 ${base} @${site}`);
    }
    if (isIntTy(base)) {
      if (isInt(v)) {
        if (v.w === null) return this.int(this.fit(v.v, base, site), base);
        if (canWidenInt(v.w, base)) return v.w === base ? v : this.int(this.fit(v.v, base, site), base);
        throw new TypeConfusion(`jrt：整数 ${v.w} 不能隐式进入 ${base} @${site}`);
      }
      throw new TypeConfusion(`jrt：${describe(v)} 不能定型为 ${base} @${site}`);
    }
    if (base === "f32" || base === "f64") {
      if (typeof v === "number") return base === "f32" ? Math.fround(v) : v;
      if (isInt(v) && v.w === null) return this.coerceFloatLitForType(base, v);
      throw new TypeConfusion(`jrt：${describe(v)} 不能定型为 ${base} @${site}`);
    }
    if (base === "bool") {
      if (typeof v === "boolean") return v;
      throw new TypeConfusion(`jrt：${describe(v)} 不能定型为 bool @${site}`);
    }
    if (base === "char") {
      if (isChar(v)) return v;
      throw new TypeConfusion(`jrt：${describe(v)} 不能定型为 char @${site}`);
    }
    if (base === "str") {
      if (isLoc(v)) {
        const inner = this.lread(v, site);
        if (inner === null) {
          if (nullable) return v;
          throw new TypeConfusion(`jrt：null 不能定型为 str @${site}`);
        }
        if ((isView(inner) && inner.sb !== null) || (isArenaGuard(inner) && inner.view !== null && inner.view.sb !== null)) {
          return v;
        }
        if (isStr(inner) && inner.lit === true) return this.staticStrView(inner);
        throw new TypeConfusion(`jrt：${describe(inner)} 不能定型为 str @${site}`);
      }
      if ((isView(v) && v.sb !== null) || (isArenaGuard(v) && v.view !== null && v.view.sb !== null)) return v;
      if (isStr(v) && v.lit === true) return this.staticStrView(v);
      throw new TypeConfusion(`jrt：${describe(v)} 不能定型为 str @${site}`);
    }
    if (base === "String") {
      if (isLoc(v)) {
        const inner = this.lread(v, site);
        if (inner === null) {
          if (nullable) return v;
          throw new TypeConfusion(`jrt：null 不能定型为 String @${site}`);
        }
        if (isStr(inner)) {
          return inner.lit === true ? { k: "str", sb: inner.sb } : v;
        }
        throw new TypeConfusion(`jrt：${describe(inner)} 不能定型为 String @${site}`);
      }
      if (isStr(v)) return v.lit === true ? { k: "str", sb: v.sb } : v;
      throw new TypeConfusion(`jrt：${describe(v)} 不能定型为 String @${site}`);
    }
    if (base === "literal") {
      if (isLoc(v)) {
        const inner = this.lread(v, site);
        if (inner === null) {
          if (nullable) return v;
          throw new TypeConfusion(`jrt：null 不能定型为 literal @${site}`);
        }
        if (isStr(inner) && inner.lit === true) return v;
        throw new TypeConfusion(`jrt：${describe(inner)} 不能定型为 literal @${site}`);
      }
      if (isStr(v) && v.lit === true) return v;
      throw new TypeConfusion(`jrt：${describe(v)} 不能定型为 literal @${site}`);
    }
    const parts = parseTupleSlotTy(base);
    if (parts !== null) {
      // 只读元组形参的借用 Loc（rt.stabilize 保留）：解引用校验分量后原样返回同一 Loc，不复制、不破借用追踪
      if (isLoc(v)) {
        const inner = this.lread(v, site);
        if (inner === null && nullable) return v;
        this.coerceTupleRec(inner, parts, base, site, true);
        return v;
      }
      return this.coerceTupleRec(v, parts, base, site, false);
    }
    throw new TypeConfusion(`jrt：${describe(v)} 不能定型为 ${base} @${site}`);
  }

  private coerceTupleRec(v: Value, parts: readonly string[], base: string, site: string, checkOnly: boolean): Value {
    if (v === null || typeof v !== "object" || !("k" in v) || v.k !== "rec" || v.t !== "[]") {
      throw new TypeConfusion(`jrt：${describe(v)} 不能定型为元组 ${base} @${site}`);
    }
    const arity = Object.keys(v.f).length;
    if (arity !== parts.length) {
      throw new TypeConfusion(`jrt：${arity} 元组不能定型为 ${base} @${site}`);
    }
    const prevTys = v.fieldTys;
    let changedVal = false;
    let changedTag = !checkOnly && (prevTys === undefined || prevTys.length !== parts.length);
    const nextF: Record<string, Value> | null = checkOnly ? null : {};
    const nextTys: (string | null)[] | null = checkOnly ? null : [];
    for (let i = 0; i < parts.length; i++) {
      const k = String(i);
      const orig = v.f[k];
      const wantPart = parts[i]!;
      // "_" 表示该分量在目标位未核对（如泛型结构体字段 (T, i64) 的 T 位）：不得继承源 prevTys[i] 窄标签，并剥离嵌套源 fieldTys（返工 F3）
      const coerced = wantPart === "_" ? this.stripTupleFieldTys(orig) : this.coerce(orig, wantPart, site);
      if (!checkOnly) {
        if (coerced !== orig) changedVal = true;
        nextF![k] = coerced;
        const tag = wantPart === "_" ? null : wantPart;
        nextTys!.push(tag);
        if (!changedTag && (prevTys?.[i] ?? null) !== tag) changedTag = true;
      }
    }
    // 快路径：值与分量标签均已一致时直接返回原 Rec，避免多余分配并保持对象身份
    if (checkOnly || (!changedVal && !changedTag)) return v;
    return {
      k: "rec",
      t: "[]",
      f: nextF!,
      res: v.res,
      mv: new Set(v.mv),
      ...(v.dicts !== undefined ? { dicts: v.dicts } : {}),
      fieldTys: nextTys!,
    };
  }

  /** S1.6 B2：调用实参个数与形参个数不符（不依赖检查器；字典与候选序号形参计入 expected） */
  checkArity(got: number, expected: number, site: string): void {
    if (got !== expected) throw new TypeConfusion(`jrt：调用实参 ${got} 个，形参 ${expected} 个 @${site}`);
  }

  truth(v: Value, site: string): boolean {
    const x = this.unwrapArenaGuard(this.val(v, site), site);
    if (typeof x !== "boolean") throw new TypeConfusion(`jrt：条件须为 bool，得到 ${describe(x)} @${site}`);
    return x;
  }

  private prepOpSelf(opDef: OperatorDef, recv: Value, site: string): Value {
    const v0 = this.val(recv, site);
    const place: Value = isBox(v0)
      ? this.boxLoc(v0, site, recv)
      : isGcRef(v0)
        ? this.profGcPlaceLoc(v0, site, this.gateRoot(recv))
        : recv;
    if (opDef.self === "own") {
      if (isGcRef(v0)) throw new TypeConfusion(`jrt：gc 对象禁止经 own self 消费 @${site}`);
      if (isBox(v0)) return this.unbox(this.take(recv, site), site);
      return this.take(recv, site);
    }
    if (opDef.self === "mut") this.writeGate(place, "write", site);
    return isLoc(place) ? place : this.tmp(place, site);
  }

  private prepOpArg(mode: "read" | "mut" | "own" | undefined, arg: Value, site: string): Value {
    if (mode === "own") return this.take(arg, site);
    return isLoc(arg) ? arg : this.tmp(arg, site);
  }

  binop(op: string, a0: Value, b0: Value, site: string, hint?: DispatchHint): Value {
    const a = this.deref(this.val(a0, site), site);
    const b = this.deref(this.val(b0, site), site);
    if (op === "==") return this.eq(a0, b0, site, hint);
    if (op === "!=") return !this.eq(a0, b0, site, hint);
    const baseA = a;
    if (
      baseA !== null &&
      typeof baseA === "object" &&
      "k" in baseA &&
      (baseA.k === "rec" || baseA.k === "enum") &&
      baseA.t !== "[]"
    ) {
      const opSel = this.selectDef(this.operators.get(baseA.t)?.get(`${op}#2`), this.recvNode(baseA), hint);
      if (opSel !== null) {
        const { m: opDef, env } = opSel;
        const selfArg = this.prepOpSelf(opDef, a0, site);
        const rhsArg = this.prepOpArg(opDef.argModes[0], b0, site);
        return opDef.fn(...this.leadOf(opDef, env, undefined, opSel.node), selfArg, rhsArg);
      }
      if (op === "<" || op === "<=" || op === ">" || op === ">=") {
        const aNode = this.recvNode(baseA);
        const cmpMethod = aNode !== null && this.selectMethodForNode(aNode, "cmp", { traitKey: "Ord" }) !== null;
        if (cmpMethod) {
          const selfArg = isLoc(a0) ? a0 : this.tmp(a0, site);
          const rhsArg = isLoc(b0) ? b0 : this.tmp(b0, site);
          const ord = this.call(selfArg, "cmp", [rhsArg], site, undefined, undefined, false, { traitKey: "Ord" });
          if (ord !== null && typeof ord === "object" && "k" in ord && ord.k === "enum" && ord.t === "Ordering") {
            if (op === "<") return ord.v === "Less";
            if (op === "<=") return ord.v === "Less" || ord.v === "Equal";
            if (op === ">") return ord.v === "Greater";
            return ord.v === "Greater" || ord.v === "Equal";
          }
        }
      }
    }
    if (isInt(a) && isInt(b)) {
      const w = a.w ?? b.w ?? "i64";
      switch (op) {
        case "+":
          return this.int(this.add(a.v, b.v, w, site), w);
        case "-":
          return this.int(this.sub(a.v, b.v, w, site), w);
        case "*":
          return this.int(this.mul(a.v, b.v, w, site), w);
        case "/":
          return this.int(this.div(a.v, b.v, w, site), w);
        case "%":
          return this.int(this.rem(a.v, b.v, w, site), w);
        case "<<":
          return this.int(this.shl(a.v, b.v, w, site), w);
        case ">>":
          return this.int(this.shr(a.v, b.v, w, site), w);
        case "&":
          return this.int(a.v & b.v, w);
        case "|":
          return this.int(a.v | b.v, w);
        case "^":
          return this.int(a.v ^ b.v, w);
        case "<":
          return a.v < b.v;
        case "<=":
          return a.v <= b.v;
        case ">":
          return a.v > b.v;
        case ">=":
          return a.v >= b.v;
      }
    }
    // 设计卡 FC-5：严格跨族哨兵，整数与浮点不得混算或混比
    if ((isInt(a) && typeof b === "number") || (typeof a === "number" && isInt(b))) {
      throw new TypeConfusion(`jrt：跨族运算 ${describe(a)} ${op} ${describe(b)} @${site}`);
    }
    if (typeof a === "number" && typeof b === "number") {
      const x = a;
      const y = b;
      switch (op) {
        case "+":
          return x + y;
        case "-":
          return x - y;
        case "*":
          return x * y;
        case "/":
          return x / y;
        case "%":
          return x % y;
        case "<":
          return x < y;
        case "<=":
          return x <= y;
        case ">":
          return x > y;
        case ">=":
          return x >= y;
      }
    }
    if (isChar(a) && isChar(b)) {
      switch (op) {
        case "<":
          return a.c < b.c;
        case "<=":
          return a.c <= b.c;
        case ">":
          return a.c > b.c;
        case ">=":
          return a.c >= b.c;
      }
    }
    if (op === "+" && isText(a) && isText(b)) return this.string(this.text(a, site) + this.text(b, site), site);
    if (typeof a === "boolean" && typeof b === "boolean") {
      if (op === "&") return a && b;
      if (op === "|") return a || b;
      if (op === "^") return a !== b;
    }
    if (op === "<" || op === "<=" || op === ">" || op === ">=") {
      const ord = this.valCmp(a0, b0, site);
      if (op === "<") return ord === "Less";
      if (op === "<=") return ord === "Less" || ord === "Equal";
      if (op === ">") return ord === "Greater";
      return ord === "Greater" || ord === "Equal";
    }
    throw new TypeConfusion(`jrt：不支持的运算 ${describe(a)} ${op} ${describe(b)} @${site}`);
  }

  unop(op: string, a0: Value, site: string, hint?: DispatchHint): Value {
    const a = this.deref(this.val(a0, site), site);
    const baseA = a;
    if (
      baseA !== null &&
      typeof baseA === "object" &&
      "k" in baseA &&
      (baseA.k === "rec" || baseA.k === "enum") &&
      baseA.t !== "[]"
    ) {
      const opSel = this.selectDef(this.operators.get(baseA.t)?.get(`${op}#1`), this.recvNode(baseA), hint);
      if (opSel !== null) {
        return opSel.m.fn(...this.leadOf(opSel.m, opSel.env, undefined, opSel.node), this.prepOpSelf(opSel.m, a0, site));
      }
    }
    if (op === "!" && typeof a === "boolean") return !a;
    if (op === "-" && isInt(a)) return this.int(this.neg(a.v, a.w ?? "i64", site), a.w);
    if (op === "-" && typeof a === "number") return -a;
    if (op === "~" && isInt(a)) return this.int(wrap(~a.v, a.w ?? "i64"), a.w);
    throw new TypeConfusion(`jrt：不支持的一元运算 ${op}${describe(a)} @${site}`);
  }

  /** 按指定候选类型 `typeName` 执行二元运算（供类型集 `switch (__ts_T)` 分派，P-17 §2.4 规则 4） */
  binopForType(typeName: string, op: string, a0: Value, b0: Value, site: string, hint?: DispatchHint): Value {
    const isFlt = typeName === "f32" || typeName === "f64";
    if (op === "==" || op === "!=") {
      const av = isFlt ? this.coerceFloatLitForType(typeName, this.unwrapArenaGuard(this.val(a0, site), site)) : a0;
      const bv = isFlt ? this.coerceFloatLitForType(typeName, this.unwrapArenaGuard(this.val(b0, site), site)) : b0;
      const r = this.eq(av, bv, site, hint);
      return op === "==" ? r : !r;
    }
    const aD = this.deref(this.val(a0, site), site);
    const opSel = this.selectDef(this.operators.get(this.normHead(typeName))?.get(`${op}#2`), this.recvNode(aD), hint);
    if (opSel !== null) {
      const selfArg = this.prepOpSelf(opSel.m, a0, site);
      const rhsArg = this.prepOpArg(opSel.m.argModes[0], b0, site);
      return opSel.m.fn(...this.leadOf(opSel.m, opSel.env, undefined, opSel.node), selfArg, rhsArg);
    }
    // B-α：整数注解宽先 coerce 操作数再算；移位运算右操作数（移位量）按 core/01 §1.4 除外，不强转成左操作数宽度（设计卡 FC-11）
    const pre = isIntTy(typeName);
    const isShift = op === "<<" || op === ">>";
    const av0 = pre || isFlt ? this.unwrapArenaGuard(this.val(a0, site), site) : a0;
    const bv0 = pre || isFlt ? this.unwrapArenaGuard(this.val(b0, site), site) : b0;
    const lhsArg = pre ? this.coerce(av0, typeName, site) : isFlt ? this.coerceFloatLitForType(typeName, av0) : a0;
    const rhsArg = pre
      ? (isShift && !(isInt(bv0) && bv0.w === null) ? bv0 : this.coerce(bv0, typeName, site))
      : isFlt
        ? this.coerceFloatLitForType(typeName, bv0)
        : b0;
    const res = this.binop(op, lhsArg, rhsArg, site, hint);
    if (isIntTy(typeName) && isInt(res)) {
      return this.int(this.fit(res.v, typeName, site), typeName);
    }
    if (typeName === "f32" && typeof res === "number") {
      return Math.fround(res);
    }
    return res;
  }

  /** 按指定候选类型 `typeName` 执行一元运算（供类型集 `switch (__ts_T)` 分派，P-17 §2.4 规则 4） */
  unopForType(typeName: string, op: string, a0: Value, site: string, hint?: DispatchHint): Value {
    const aD = this.deref(this.val(a0, site), site);
    const opSel = this.selectDef(this.operators.get(this.normHead(typeName))?.get(`${op}#1`), this.recvNode(aD), hint);
    if (opSel !== null) {
      return opSel.m.fn(...this.leadOf(opSel.m, opSel.env, undefined, opSel.node), this.prepOpSelf(opSel.m, a0, site));
    }
    const isFlt = typeName === "f32" || typeName === "f64";
    const res = this.unop(op, isFlt ? this.coerceFloatLitForType(typeName, this.unwrapArenaGuard(this.val(a0, site), site)) : a0, site, hint);
    if (isIntTy(typeName) && isInt(res)) {
      return this.int(this.fit(res.v, typeName, site), typeName);
    }
    if (typeName === "f32" && typeof res === "number") {
      return Math.fround(res);
    }
    return res;
  }

  /** 相等（R0 §12 G4：标量、字符串、变体与平凡记录；支持自定义 @operator("==") 与 impl Eq） */
  eq(a0: Value, b0: Value, site: string, hint?: DispatchHint): boolean {
    const a = this.unwrapArenaGuard(this.val(a0, site), site);
    const b = this.unwrapArenaGuard(this.val(b0, site), site);
    // Result 不能直接参与比较：须先 ? / catch 解包（core/04 §4）
    if (isRes(a) || isRes(b)) throw new TypeConfusion(`jrt：Result 未解包就参与比较 @${site}`);
    // 弱柄判等（设计卡 FC-3）：只允许与弱柄或 null 比较，跨族报 TypeConfusion
    if (isHandleV(a) || isHandleV(b)) {
      const other = isHandleV(a) ? b : a;
      if (!isHandleV(other) && other !== null) {
        throw new TypeConfusion(`jrt：跨族比较 ${describe(a)} == ${describe(b)} @${site}`);
      }
      return this.handleEq(a, b);
    }
    // Arena 胖指针判等（C15 / 设计卡 FC-3）：只允许与 arena 指针或 null 比较，跨族报 TypeConfusion
    if (isArenaPtr(a) || isArenaPtr(b)) {
      const other = isArenaPtr(a) ? b : a;
      if (!isArenaPtr(other) && other !== null) {
        throw new TypeConfusion(`jrt：跨族比较 ${describe(a)} == ${describe(b)} @${site}`);
      }
      return arenaPtrEq(this.atab, a, b);
    }
    // 托管堆强引用判等（FC-8 / 核对补充 8）：先检存活，只允许与 gc 或 null 比较，按对象身份不解引用内容
    if (isGcRef(a) || isGcRef(b)) {
      const other = isGcRef(a) ? b : a;
      if (!isGcRef(other) && other !== null) {
        throw new TypeConfusion(`jrt：跨族比较 ${describe(a)} == ${describe(b)} @${site}`);
      }
      return gcRefEq(a as GcRefV | null, b as GcRefV | null, site);
    }
    // 托管堆弱引用判等（C15 / FC-8）：只允许与 gc(weak) 或 null 比较，失效与 null 互判相等
    if (isGcWeak(a) || isGcWeak(b)) {
      const other = isGcWeak(a) ? b : a;
      if (!isGcWeak(other) && other !== null) {
        throw new TypeConfusion(`jrt：跨族比较 ${describe(a)} == ${describe(b)} @${site}`);
      }
      return gcWeakEq(a as GcWeakV | null, b as GcWeakV | null, this.gcDomain, site);
    }
    if (a === null || b === null || a === undefined || b === undefined) return a === b;
    // 设计卡 FC-1 / FC-2：按同族显式分派，禁止跨族 Number() 强转与 return a === b 静默兜底
    if (isInt(a) && isInt(b)) return a.v === b.v;
    if (typeof a === "number" && typeof b === "number") return a === b;
    if (typeof a === "boolean" && typeof b === "boolean") return a === b;
    if (typeof a === "bigint" && typeof b === "bigint") return a === b;
    if (typeof a !== "object" || typeof b !== "object") {
      throw new TypeConfusion(`jrt：跨族比较 ${describe(a)} == ${describe(b)} @${site}`);
    }
    if (isChar(a) && isChar(b)) return a.c === b.c;
    if (isText(a) && isText(b)) return this.text(a, site) === this.text(b, site);
    if (isStringBuf(a) && isStringBuf(b)) {
      return this.liveStringBuf(a, site).text === this.liveStringBuf(b, site).text;
    }
    if (isView(a) && isView(b) && a.sb === null && b.sb === null) {
      const ca = this.viewCells(a, site);
      const cb = this.viewCells(b, site);
      if (ca.length !== cb.length) return false;
      for (let i = 0; i < ca.length; i++) {
        const va = this.lread({ k: "loc", cell: ca[i]!, gen: ca[i]!.gen, path: [] }, site);
        const vb = this.lread({ k: "loc", cell: cb[i]!, gen: cb[i]!.gen, path: [] }, site);
        if (!this.eq(va, vb, site)) return false;
      }
      return true;
    }
    if ((a.k === "enum" && b.k === "enum") || (a.k === "rec" && b.k === "rec")) {
      // 设计卡 FC-4：不同具名 struct / enum 类型间比较抛 TypeConfusion
      if (a.t !== b.t) throw new TypeConfusion(`jrt：跨类型比较 ${a.t} == ${b.t} @${site}`);
      if (a.t !== "[]") {
        const aNode = this.recvNode(a);
        // 决策 Q5=A：`==` 提供者全程序唯一，仅保留显式 trait/inherent opCall 提示，不按调用方 modKey 过滤
        const eqHint: DispatchHint | undefined =
          hint?.traitKey !== undefined ? { traitKey: hint.traitKey, modKey: hint.modKey } : undefined;
        const opSel = this.selectDef(this.operators.get(a.t)?.get("==#2"), aNode, eqHint);
        if (opSel !== null) {
          const selfArg = this.prepOpSelf(opSel.m, isLoc(a0) ? a0 : this.tmpBorrow(a, site), site);
          const rhsArg = this.prepOpArg(opSel.m.argModes[0], isLoc(b0) ? b0 : this.tmpBorrow(b, site), site);
          return this.truth(opSel.m.fn(...this.leadOf(opSel.m, opSel.env, undefined, opSel.node), selfArg, rhsArg), site);
        }
        const mEq = aNode !== null && this.selectMethodForNode(aNode, "eq", { traitKey: "Eq" }) !== null;
        if (mEq) {
          const selfArg = isLoc(a0) ? a0 : this.tmpBorrow(a, site);
          const rhsArg = isLoc(b0) ? b0 : this.tmpBorrow(b, site);
          return this.truth(this.call(selfArg, "eq", [rhsArg], site, undefined, undefined, false, { traitKey: "Eq" }), site);
        }
      }
      if (a.k === "enum" && b.k === "enum") {
        return a.v === b.v && a.p.length === b.p.length && a.p.every((x, i) => this.eq(x, b.p[i], site));
      }
      if (a.k === "rec" && b.k === "rec") {
        const order = this.types.get(a.t)?.fields ?? Object.keys(a.f);
        return order.every((n) => this.eq(a.f[n], b.f[n], site));
      }
    }
    throw new TypeConfusion(`jrt：跨族比较 ${describe(a)} == ${describe(b)} @${site}`);
  }

  /** Ord 全序比较（next/01 §1.2）：支持标量、字符串、切片、定长数组、元组、Ordering 与用户 impl Ord */
  valCmp(a0: Value, b0: Value, site: string): "Less" | "Equal" | "Greater" {
    const rawA = this.val(a0, site);
    const rawB = this.val(b0, site);
    if (isGcRef(rawA) || isGcRef(rawB) || isGcWeak(rawA) || isGcWeak(rawB)) {
      throw new TypeConfusion(`jrt：gc / gc(weak) 不支持全序比较 ${describe(rawA)} cmp ${describe(rawB)} @${site}`);
    }
    const a = this.deref(rawA, site);
    const b = this.deref(rawB, site);
    if (a === null && b === null) return "Equal";
    if (a === null) return "Less";
    if (b === null) return "Greater";
    if (isInt(a) && isInt(b)) return a.v < b.v ? "Less" : a.v > b.v ? "Greater" : "Equal";
    if (typeof a === "boolean" && typeof b === "boolean") return a === b ? "Equal" : !a ? "Less" : "Greater";
    if (isChar(a) && isChar(b)) {
      const ca = a.c.codePointAt(0) ?? 0;
      const cb = b.c.codePointAt(0) ?? 0;
      return ca < cb ? "Less" : ca > cb ? "Greater" : "Equal";
    }
    if (isText(a) && isText(b)) {
      const ba = new TextEncoder().encode(this.text(a, site));
      const bb = new TextEncoder().encode(this.text(b, site));
      const len = Math.min(ba.length, bb.length);
      for (let i = 0; i < len; i++) {
        if (ba[i]! < bb[i]!) return "Less";
        if (ba[i]! > bb[i]!) return "Greater";
      }
      return ba.length < bb.length ? "Less" : ba.length > bb.length ? "Greater" : "Equal";
    }
    if (isStringBuf(a) && isStringBuf(b)) {
      const ba = this.liveStringBuf(a, site).bytes;
      const bb = this.liveStringBuf(b, site).bytes;
      const len = Math.min(ba.length, bb.length);
      for (let i = 0; i < len; i++) {
        if (ba[i]! < bb[i]!) return "Less";
        if (ba[i]! > bb[i]!) return "Greater";
      }
      return ba.length < bb.length ? "Less" : ba.length > bb.length ? "Greater" : "Equal";
    }
    if (isView(a) && isView(b) && a.sb === null && b.sb === null) {
      const ca = this.viewCells(a, site);
      const cb = this.viewCells(b, site);
      const len = Math.min(ca.length, cb.length);
      for (let i = 0; i < len; i++) {
        const va = this.lread({ k: "loc", cell: ca[i]!, gen: ca[i]!.gen, path: [] }, site);
        const vb = this.lread({ k: "loc", cell: cb[i]!, gen: cb[i]!.gen, path: [] }, site);
        const c = this.valCmp(va, vb, site);
        if (c !== "Equal") return c;
      }
      return ca.length < cb.length ? "Less" : ca.length > cb.length ? "Greater" : "Equal";
    }
    if (a !== null && b !== null && typeof a === "object" && typeof b === "object" && "k" in a && "k" in b) {
      if ((a.k === "rec" && b.k === "rec") || (a.k === "enum" && b.k === "enum")) {
        // 设计卡 FC-4：与 eq() 统一口径，不同具名 struct / enum 类型间全序比较抛 TypeConfusion
        if (a.t !== b.t) throw new TypeConfusion(`jrt：跨类型全序比较 ${a.t} cmp ${b.t} @${site}`);
        if (a.t !== "[]") {
          const aNode = this.recvNode(a);
          const mCmp = aNode !== null && this.selectMethodForNode(aNode, "cmp", { traitKey: "Ord" }) !== null;
          if (mCmp) {
            const selfArg = isLoc(a0) ? a0 : this.tmpBorrow(a, site);
            const rhsArg = isLoc(b0) ? b0 : this.tmpBorrow(b, site);
            const ord = this.call(selfArg, "cmp", [rhsArg], site, undefined, undefined, false, { traitKey: "Ord" });
            if (ord !== null && typeof ord === "object" && "k" in ord && ord.k === "enum" && ord.t === "Ordering") {
              return ord.v as "Less" | "Equal" | "Greater";
            }
          }
        }
        if (a.k === "rec" && b.k === "rec" && a.t === "[]") {
          const ka = Object.keys(a.f);
          const kb = Object.keys(b.f);
          const len = Math.min(ka.length, kb.length);
          for (let i = 0; i < len; i++) {
            const c = this.valCmp(a.f[String(i)], b.f[String(i)], site);
            if (c !== "Equal") return c;
          }
          return ka.length < kb.length ? "Less" : ka.length > kb.length ? "Greater" : "Equal";
        }
        if (a.k === "enum" && b.k === "enum" && a.t === "Ordering") {
          const variants = this.enumVariants.get(a.t) ?? ["Less", "Equal", "Greater"];
          const ia = variants.indexOf(a.v);
          const ib = variants.indexOf(b.v);
          return ia < ib ? "Less" : ia > ib ? "Greater" : "Equal";
        }
      }
    }
    throw new TypeConfusion(`jrt：不支持的全序比较 ${describe(a)} cmp ${describe(b)} @${site}`);
  }

  /** Hash 哈希计算（P-40 v1.1，R03 §1.2；R02 §3.1/§3.2）：全类型 32 位全雪崩散列，支持标量、字符串缓存前 fmix32 非零哈希、数组/切片/元组、合成 struct/enum 与用户 impl Hash */
  valHash(v0: Value, site: string): bigint {
    const rawV = this.val(v0, site);
    // FC-8（R03 §1.2）：gc T 按指针身份散列，不经 deref 脱壳内层；gc(weak) T 禁 Hash
    if (isGcRef(rawV)) return gcRefHash(rawV, site);
    if (isGcWeak(rawV)) throw new TypeConfusion(`jrt：gc(weak) 不支持 Hash.hash() @${site}`);
    const v = this.deref(rawV, site);
    // 台账 D142 / P-40（R03 §1.2）：可空类型 `T?` 的 `null` 哈希恒为 `0xffffffff`（`u32::MAX`）；
    // 非空值直接取内层 `T.hash()`、不混标签。`null` 是 JS `null`，`void` 是 `undefined`（保持 HASH32_BASIS）
    if (v === null) return NULL_HASH;
    if (v === undefined) return BigInt(HASH32_BASIS);
    if (isInt(v)) return hashInt32(v.v);
    if (typeof v === "boolean") return BigInt(fmix32(((v ? 1 : 0) ^ HASH32_BASIS) >>> 0));
    if (isChar(v)) return BigInt(fmix32((((v.c.codePointAt(0) ?? 0) >>> 0) ^ HASH32_BASIS) >>> 0));
    if (isText(v)) return strHash32NonZero(this.text(v, site));
    if (isStringBuf(v)) return strHash32NonZero(this.liveStringBuf(v, site).text);
    if (isView(v) && v.sb === null) {
      const cs = this.viewCells(v, site);
      let h = mixHash32(HASH32_BASIS, cs.length >>> 0);
      for (const c of cs) {
        const elem = this.lread({ k: "loc", cell: c, gen: c.gen, path: [] }, site);
        h = mixHash32(h, Number(this.valHash(elem, site)) >>> 0);
      }
      return BigInt(h);
    }
    if (typeof v === "object" && "k" in v) {
      if (v.k === "rec") {
        if (v.t === "[]") {
          const keys = Object.keys(v.f);
          let h = mixHash32(HASH32_BASIS, keys.length >>> 0);
          for (let i = 0; i < keys.length; i++) {
            h = mixHash32(h, Number(this.valHash(v.f[String(i)], site)) >>> 0);
          }
          return BigInt(h);
        }
        const vNode = this.recvNode(v);
        const mHash = vNode !== null && this.selectMethodForNode(vNode, "hash", { traitKey: "Hash" }) !== null;
        if (mHash) {
          const selfArg = isLoc(v0) ? v0 : this.tmpBorrow(v, site);
          const res = this.call(selfArg, "hash", [], site, undefined, undefined, false, { traitKey: "Hash" });
          return isInt(res) ? BigInt.asUintN(32, res.v) : 0n;
        }
        const order = this.types.get(v.t)?.fields ?? Object.keys(v.f);
        let h = HASH32_BASIS;
        for (const f of order) {
          h = mixHash32(h, Number(this.valHash(v.f[f], site)) >>> 0);
        }
        return BigInt(h);
      }
      if (v.k === "enum") {
        const vNode = this.recvNode(v);
        const mHash = vNode !== null && this.selectMethodForNode(vNode, "hash", { traitKey: "Hash" }) !== null;
        if (mHash) {
          const selfArg = isLoc(v0) ? v0 : this.tmpBorrow(v, site);
          const res = this.call(selfArg, "hash", [], site, undefined, undefined, false, { traitKey: "Hash" });
          return isInt(res) ? BigInt.asUintN(32, res.v) : 0n;
        }
        const variants = this.enumVariants.get(v.t);
        const tag = variants !== undefined ? variants.indexOf(v.v) : -1;
        const tagVal = tag >= 0 ? tag >>> 0 : Number(fnv1a32(v.v)) >>> 0;
        let h = mixHash32(HASH32_BASIS, tagVal);
        for (const p of v.p) {
          h = mixHash32(h, Number(this.valHash(p, site)) >>> 0);
        }
        return BigInt(h);
      }
    }
    throw new TypeConfusion(`jrt：不支持哈希计算的值 ${describe(v)} @${site}`);
  }

  // =========================================================================
  // R2：Result、可空、数组、下标（core/04 §4；core/01 §2、§6）
  // =========================================================================

  ok(v: Value): ResV {
    return { k: "res", ok: true, v };
  }

  err(e: Value): ResV {
    return { k: "res", ok: false, v: e };
  }

  /**
   * 可失败函数的 `return v`：`v` 已经是 Result（转发 `return g()`、返回 `T ! E` 的绑定、壳臂里的转发）时，
   * 若带声明 ok 类型标签 `retTy` 则对 ok 载荷经同一 coerce() 核对（设计卡 FC-9），否则装 ok。
   */
  retOk(v: Value, retTy: string | null = null, site = "<retOk>"): ResV {
    const norm = normalizeSlotTy(retTy);
    if (isRes(v)) {
      if (v.ok && norm !== null) return this.ok(this.coerce(v.v, norm, site));
      return v;
    }
    return this.ok(norm !== null ? this.coerce(v, norm, site) : v);
  }

  /** 定长数组 [N]T 与元组：字段名 "0".."N-1" 的记录，可选附带分量/元素族标签与整数组字典（关闭 D429，设计卡 FC-1） */
  arr(
    items: readonly Value[],
    meta?: {
      readonly fieldTys?: readonly (string | null)[];
      readonly elemTy?: string | null;
      readonly elemDict?: Value;
      readonly dicts?: readonly Value[];
    },
  ): Rec {
    const f: Record<string, Value> = {};
    items.forEach((v, i) => (f[String(i)] = v));
    const elemTy = meta?.elemTy !== undefined ? normalizeSlotTy(meta.elemTy) : undefined;
    const fieldTys =
      meta?.fieldTys !== undefined ? meta.fieldTys.map((t) => normalizeSlotTy(t)) : undefined;
    let dicts = meta?.dicts;
    if (
      dicts === undefined &&
      meta?.elemDict !== undefined &&
      meta.elemDict !== null &&
      typeof meta.elemDict === "object" &&
      "k" in meta.elemDict &&
      meta.elemDict.k === "tdict" &&
      meta.elemDict.name !== null
    ) {
      dicts = [this.dictOfArr(BigInt(items.length), meta.elemDict, "<arr>")];
    }
    return {
      k: "rec",
      t: "[]",
      f,
      res: null,
      mv: new Set(),
      ...(dicts !== undefined ? { dicts } : {}),
      ...(elemTy !== undefined && elemTy !== null ? { elemTy } : {}),
      ...(fieldTys !== undefined && fieldTys.some((t) => t !== null) ? { fieldTys } : {}),
    };
  }

  /** 定长数组 Rec 解包元素字典（关闭 D429，设计卡 FC-1）：不作启发式首元素猜测，防止遮蔽构造方漏发字典 */
  private arrayElemDicts(base: Rec): readonly Value[] | undefined {
    const w = base.dicts;
    if (w === undefined || w.length === 0) return undefined;
    const d0 = w[0];
    if (w.length === 1 && d0 !== null && typeof d0 === "object" && "k" in d0 && d0.k === "tdict" && d0.head === "arr") {
      return d0.instanceDicts;
    }
    return w;
  }

  /** 下标位置或切片/自定义索引结果：越界为故障，先于访问（core/01 §2；next/01 §1.7 @operator("[]")） */
  index(place: Value, i0: Value, site: string, hint?: DispatchHint): Loc {
    return this.withRoot(this.indexAt(place, i0, site, hint), place);
  }

  /** 下标位置带上宿主的根单元（RF-6）：元素单元自己丢了宿主，围栏根上的计数靠它拦住元素写 */
  private withRoot(l: Loc, host: Value): Loc {
    const root = this.gateRoot(host);
    return root !== null && root !== l.cell && l.root === undefined ? { ...l, root } : l;
  }

  private indexAt(place: Value, i0: Value, site: string, hint?: DispatchHint): Loc {
    const base = this.deref(this.val(place, site), site);
    if (
      base !== null &&
      typeof base === "object" &&
      "k" in base &&
      (base.k === "rec" || base.k === "enum") &&
      base.t !== "[]"
    ) {
      const opSel = this.selectDef(this.operators.get(base.t)?.get("[]#2"), this.recvNode(base), hint);
      if (opSel !== null) {
        const selfArg = this.prepOpSelf(opSel.m, place, site);
        const idxArg = this.prepOpArg(opSel.m.argModes[0], i0, site);
        return this.tmpRval(opSel.m.fn(...this.leadOf(opSel.m, opSel.env, undefined, opSel.node), selfArg, idxArg), site);
      }
    }
    const iv = this.val(i0, site);
    if (
      iv !== null &&
      typeof iv === "object" &&
      "k" in iv &&
      iv.k === "rec" &&
      (iv.t === "Range" || iv.t === "RangeInclusive")
    ) {
      const s = iv.f.start;
      const e = iv.f.end;
      if (!isInt(s) || !isInt(e)) throw new TypeConfusion(`jrt：切片区间端点须为整数 @${site}`);
      const lo = s.v;
      const hi = iv.t === "RangeInclusive" ? e.v + 1n : e.v;
      if (isArenaPtr(base)) {
        return this.tmpRval(arenaSubSlice(this.arenaHost, base, lo, hi, site), site);
      }
      if (isText(base)) {
        return this.tmpRval(this.subSlice(this.asStr(base, site), lo, hi, site), site);
      }
      if (isView(base)) {
        return this.tmpRval(this.subSlice(base, lo, hi, site), site);
      }
      if (base !== null && typeof base === "object" && "k" in base && (base.k === "vec" || base.k === "inlinebuf")) {
        return this.tmpRval(this.subSlice(this.asSlice(base, site), lo, hi, site), site);
      }
      if (base !== null && typeof base === "object" && "k" in base && base.k === "rec" && base.t === "[]") {
        // P37 / D336：定长数组区间切片复用 demote 共享代理单元，写经子切片实时回写原数组
        const fullView = this.demote(place, site) as View;
        return this.tmpRval(this.subSlice(fullView, lo, hi, site), site);
      }
      throw new TypeConfusion(`jrt：不支持区间切片的目标 ${describe(base)} @${site}`);
    }
    // R6-A2：Range/RangeInclusive 值为迭代源（`for i in r`）——元素 i = start + i（端点定宽）
    if (base !== null && typeof base === "object" && "k" in base && base.k === "rec" && (base.t === "Range" || base.t === "RangeInclusive")) {
      const s = base.f.start;
      const e = base.f.end;
      if (!isInt(s) || !isInt(e)) throw new TypeConfusion(`jrt：区间端点须为整数 @${site}`);
      if (!isInt(iv)) throw new TypeConfusion(`jrt：下标须为整数 @${site}`);
      const n = e.v - s.v + (base.t === "RangeInclusive" ? 1n : 0n);
      if (this.prof !== null) this.prof.onBoundsCheck();
      if (iv.v < 0n || iv.v >= n) throw new Fault("INDEX_OUT_OF_BOUNDS", `区间元素下标 ${iv.v} 不在 [0, ${n < 0n ? 0n : n})`, site);
      return this.tmpRval(this.int(s.v + iv.v, s.w), site);
    }
    if (!isInt(iv)) throw new TypeConfusion(`jrt：下标须为整数 @${site}`);
    // 设计卡 FC-9（核对补充）：字符串不提供单点整数下标（静态报 E0339，for 迭代走 strNextChar UTF-8 游标），严禁码点/字节双坐标并存
    if (isText(base)) {
      throw new TypeConfusion(`jrt：字符串不支持单点整数下标（请使用区间切片 s[lo..hi]、byte_at(i) 或 for UTF-8 迭代）@${site}`);
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "rec" && base.t === "[]") {
      const n = Object.keys(base.f).length;
      if (this.prof !== null) this.prof.onBoundsCheck();
      if (iv.v < 0n || iv.v >= BigInt(n)) throw new Fault("INDEX_OUT_OF_BOUNDS", `下标 ${iv.v} 不在 [0, ${n})`, site);
      const idxNum = Number(iv.v);
      const root = isLoc(place) ? place : this.tmp(place, site);
      if (this.prof !== null) {
        const elemStride = this.splitValueBytes(base.f[String(idxNum)], base.elemTy).slotStride || 8;
        this.prof.onFixedArrayAccess(root.cell, idxNum, elemStride);
      }
      const sub = this.subLoc(root, String(idxNum));
      if (base.excl !== undefined) {
        return { ...sub, exclRec: base, exclLo: idxNum, exclHi: idxNum + 1, exclWhole: false };
      }
      return sub;
    }
    return this.elemLoc(base, iv.v, site);
  }

  /** 下标写入：优先命中自定义 @operator("[]=")，否则按内建容器位置写入 */
  indexSet(place: Value, i0: Value, rhs0: Value, unchk: boolean, site: string, hint?: DispatchHint): void {
    const base = this.deref(this.val(place, site), site);
    if (
      base !== null &&
      typeof base === "object" &&
      "k" in base &&
      (base.k === "rec" || base.k === "enum") &&
      base.t !== "[]"
    ) {
      const opSel = this.selectDef(this.operators.get(base.t)?.get("[]=#3"), this.recvNode(base), hint);
      if (opSel !== null) {
        let selfArg: Value;
        let idxArg: Value;
        let valArg: Value;
        try {
          selfArg = this.prepOpSelf(opSel.m, place, site);
          idxArg = this.prepOpArg(opSel.m.argModes[0], i0, site);
          valArg = this.prepOpArg(opSel.m.argModes[1], rhs0, site);
        } catch (err) {
          this.discardValuesOnRecoverableFault([rhs0], err, site);
        }
        const res = opSel.m.fn(...this.leadOf(opSel.m, opSel.env, undefined, opSel.node), selfArg, idxArg, valArg);
        this.discard(res, site);
        return;
      }
    }
    let loc: Loc;
    try {
      loc = unchk ? this.uindex(place, i0, site) : this.index(place, i0, site);
    } catch (err) {
      this.discardValuesOnRecoverableFault([rhs0], err, site);
    }
    this.lwriteDyn(loc, rhs0, site);
  }

  /** 复合赋值 lv op= rhs（next/00 §4.2 / next/01 §1.7）：lv 只定位一次，支持自定义 @operator(op) */
  compoundAssign(binOp: string, target: Cell | Loc, isCell: boolean, rhs0: Value, site: string, hint?: DispatchHint): void {
    const loc = isCell ? this.place(target as Cell, site) : (target as Loc);
    const cur = this.lread(loc, site);
    const base = this.deref(cur, site);
    if (
      base !== null &&
      typeof base === "object" &&
      "k" in base &&
      (base.k === "rec" || base.k === "enum") &&
      base.t !== "[]"
    ) {
      const opSel = this.selectDef(this.operators.get(base.t)?.get(`${binOp}#2`), this.recvNode(base), hint);
      if (opSel !== null) {
        const opDef = opSel.m;
        const opLead = this.leadOf(opDef, opSel.env, undefined, opSel.node);
        const rhsArg = this.prepOpArg(opDef.argModes[0], rhs0, site);
        if (opDef.self === "own") {
          this.checkLoc(loc, site);
          this.writeGate(loc, "write", site);
          if (loc.path.length === 0) {
            const oldVal = loc.cell.value;
            loc.cell.state = "moved";
            loc.cell.gen++;
            const nextVal = opDef.fn(...opLead, oldVal, rhsArg);
            loc.cell.value = nextVal;
            loc.cell.state = "alive";
            loc.cell.gen++;
            return;
          }
          let host: Value = loc.cell.value;
          for (const f of loc.path.slice(0, -1)) host = this.field(host, f, site);
          const last = loc.path[loc.path.length - 1] ?? "";
          const r = this.recOf(this.deref(host, site), site);
          if (r.mv.has(last)) throw new Violation("READ_MOVED", `字段 ${r.t}.${last} 已移出`, site);
          const oldVal = r.f[last];
          r.mv.add(last);
          const nextVal = opDef.fn(...opLead, oldVal, rhsArg);
          r.mv.delete(last);
          r.f[last] = nextVal;
          loc.cell.gen++;
          return;
        }
        const nextVal = opDef.fn(...opLead, loc, rhsArg);
        if (isCell) {
          this.store(target as Cell, nextVal, site);
        } else {
          this.lwrite(loc, nextVal, site);
        }
        return;
      }
    }
    const nextVal = this.binop(binOp, loc, rhs0, site);
    if (isCell) {
      this.store(target as Cell, nextVal, site);
    } else {
      this.lwrite(loc, nextVal, site);
    }
  }

  /** uncheck 列出序列的下标（core/04 §5.3）：编译期已证界内，运行期仍校验——越界属健全性违例而非普通故障（验收 M4：UNCHECKED_OOB 单列） */
  uindex(place: Value, i0: Value, site: string): Loc {
    return this.withRoot(this.uindexAt(place, i0, site), place);
  }

  private uindexAt(place: Value, i0: Value, site: string): Loc {
    const iv = this.val(i0, site);
    if (!isInt(iv)) throw new TypeConfusion(`jrt：下标须为整数 @${site}`);
    const base = this.deref(this.val(place, site), site);
    if (base !== null && typeof base === "object" && "k" in base && base.k === "rec" && base.t === "[]") {
      const n = Object.keys(base.f).length;
      if (iv.v < 0n || iv.v >= BigInt(n)) throw new Violation("UNCHECKED_OOB", `uncheck 列出序列下标 ${iv.v} 不在 [0, ${n})（编译期证明与运行期观测不一致）`, site);
      const idxNum = Number(iv.v);
      const root = isLoc(place) ? place : this.tmp(place, site);
      if (this.prof !== null) {
        const elemStride = this.splitValueBytes(base.f[String(idxNum)], base.elemTy).slotStride || 8;
        this.prof.onFixedArrayAccess(root.cell, idxNum, elemStride);
      }
      const sub = this.subLoc(root, String(idxNum));
      if (base.excl !== undefined) {
        return { ...sub, exclRec: base, exclLo: idxNum, exclHi: idxNum + 1, exclWhole: false };
      }
      return sub;
    }
    const d = base;
    if (d !== null && typeof d === "object" && "k" in d && d.k === "slotbuf") {
      if (!d.res.live) throw new Violation("UAF", `SlotBuf 缓冲区（分配于 ${d.res.site}）已释放`, site);
      if (iv.v < 0n || iv.v >= BigInt(d.cap)) {
        throw new Violation("UNCHECKED_OOB", `uncheck SlotBuf 下标 ${iv.v} 不在 [0, ${d.cap})`, site);
      }
      const c = d.cells[Number(iv.v)] ?? null;
      if (c === null) {
        throw new Violation("UNCHECKED_OOB", `uncheck SlotBuf 槽位 ${iv.v} 未占用`, site);
      }
      return { k: "loc", cell: c, gen: c.gen, path: [] };
    }
    const isIb = d !== null && typeof d === "object" && "k" in d && d.k === "inlinebuf";
    const cells = isView(d) ? this.viewCells(d, site) : isIb ? this.inlineBufOf(d, site).buf.cells : this.vecOf(d, site).buf.cells;
    if (iv.v < 0n || iv.v >= BigInt(cells.length)) {
      throw new Violation("UNCHECKED_OOB", `uncheck 列出序列下标 ${iv.v} 不在 [0, ${cells.length})（编译期证明与运行期观测不一致）`, site);
    }
    const c = cells[Number(iv.v)];
    if (c === undefined) throw new Error("jrt：下标单元缺失");
    if (this.prof !== null) {
      const idx = Number(iv.v);
      if (isView(d)) {
        if (d.arenaChunk !== undefined && d.arenaChunk !== null) {
          this.prof.onArenaSlotAccess(d.arenaChunk, (d.arenaBase ?? d.lo) + idx);
        } else if (d.buf !== null) {
          this.prof.onContigBufAccess(d.buf, d.lo + idx, this.splitValueBytes(c.value, c.ty).slotStride || 8);
        } else if (d.hostCell !== undefined) {
          this.prof.onFixedArrayAccess(d.hostCell, d.lo + idx, this.splitValueBytes(c.value, c.ty).slotStride || 8);
        }
      } else if (!isIb) {
        const vv = d as VecV;
        this.prof.onContigBufAccess(vv.buf, idx, this.elemSizeFromDicts(vv.dicts) || this.splitValueBytes(c.value, c.ty).slotStride || 8);
      }
    }
    return { k: "loc", cell: c, gen: c.gen, path: [] };
  }

  // =========================================================================
  // R2：方法表与调用（core/02 §2.5；surface/03）
  // =========================================================================

  private readonly methods = new Map<string, Map<string, MethodDef[]>>();
  /** R8：结构性 impl 标识 → 提供者（`implId#member`；callStatic 静态直选） */
  private readonly methodById = new Map<string, MethodDef>();
  /** 关闭 D421：运行期关联类型绑定表（normHead(owner) → assocName → AssocDef[]，复用 selectDef/implDictsOf） */
  private readonly assocDefs = new Map<string, Map<string, AssocDef[]>>();

  defineAssoc(owner: string, assocName: string, traitKey: string | null, fn: (...implDicts: Value[]) => TypeDict, impl?: ImplMeta): void {
    const key = owner === "*" ? "*" : this.normHead(owner);
    let m = this.assocDefs.get(key);
    if (m === undefined) {
      m = new Map();
      this.assocDefs.set(key, m);
    }
    const def: AssocDef = { traitKey, fn, impl };
    const list = m.get(assocName);
    if (list === undefined) m.set(assocName, [def]);
    else list.push(def);
  }

  /**
   * 关闭 D421（FC-11）：将运行期泛型类型字典上的关联类型投影 `T.Assoc` 解引用为真实目标 `TypeDict`。
   * 复用 `dictNode` / `normHead` / `selectDef` / `implDictsOf` 既有 impl 分派匹配路径；缺失绑定抛 Unrunnable 失败关闭。
   */
  dictOfAssoc(td: Value, assocName: string, traitKey: string | null, site: string): TypeDict {
    if (td === null || typeof td !== "object" || !("k" in td) || td.k !== "tdict") {
      throw new Unrunnable(`关联类型投影 ${assocName} 缺少合法宿主类型字典 @${site}`);
    }
    const node = this.dictNode(td as TypeDict);
    const normH = this.normHead(node.head);
    const direct = this.assocDefs.get(normH)?.get(assocName) ?? [];
    const blanket = normH === "*" ? [] : (this.assocDefs.get("*")?.get(assocName) ?? []);
    let cands: readonly AssocDef[] = [...direct, ...blanket];
    if (traitKey !== null) {
      const filtered = cands.filter((c) => c.traitKey === traitKey || c.traitKey === null);
      cands = filtered;
    }
    const sel = this.selectDef(cands, node);
    if (sel === null) {
      throw new Unrunnable(
        `未找到宿主 ${node.head} 的关联类型绑定 ${assocName}${traitKey !== null ? `（trait ${traitKey}）` : ""} @${site}`,
      );
    }
    const implDicts = this.implDictsOf(sel.m.impl, sel.env, sel.node);
    return sel.m.fn(...implDicts);
  }

  defineMethod(
    t: string,
    name: string,
    self: SelfMode | null,
    fn: (...args: Value[]) => Value,
    implArity = 0,
    dictArity = 0,
    tsCands: readonly (readonly string[] | null)[] = [],
    impl?: ImplMeta,
  ): void {
    const key = t === "*" ? "*" : this.normHead(t);
    let m = this.methods.get(key);
    if (m === undefined) {
      m = new Map();
      this.methods.set(key, m);
    }
    const def: MethodDef = { self, fn, implArity, dictArity, tsCands, impl };
    const list = m.get(name);
    if (list === undefined) m.set(name, [def]);
    else list.push(def);
    if (impl?.id !== undefined) this.methodById.set(`${impl.id}#${name}`, def);
  }

  // ---- R8：impl 目标模式分派 -------------------------------------------------

  /** 接收者值 → 字典树节点（{head, args}；args = 值携带的实例字典，缺省按无参模式处理） */
  private recvNode(base: Value): { head: string; args: readonly Value[]; arrLen?: bigint } | null {
    if (base !== null && typeof base === "object" && "k" in base) {
      if (base.k === "rec" || base.k === "enum") {
        if (base.t === "[]") {
          // 元组/定长数组：构造方若下发整体字典（dicts[0] 为 tdict），按其形态分派；
          // 否则定长数组（无 fieldTys 元组分量表）按 head="arr" + arrLen 匹配 `impl<T, const N> ... for [N]T`（D341）
          const w = (base as { dicts?: readonly Value[] }).dicts;
          const d0 = w?.[0];
          if (w?.length === 1 && d0 !== null && typeof d0 === "object" && "k" in d0 && d0.k === "tdict") {
            return this.dictNode(d0);
          }
          if (base.k === "rec" && base.fieldTys === undefined) {
            let elemArgs: readonly Value[] = w ?? [];
            if (elemArgs.length === 0) {
              if (base.elemTy !== undefined && base.elemTy !== null) {
                elemArgs = [this.dictOfType(base.elemTy, "<recvNode>")];
              } else if ("0" in base.f) {
                const elemNode = this.recvNode(base.f["0"]);
                if (elemNode !== null) {
                  elemArgs = [
                    elemNode.args.length > 0
                      ? this.dictOfInst(elemNode.head, [...elemNode.args], "<recvNode>")
                      : this.dictOfType(elemNode.head, "<recvNode>"),
                  ];
                }
              }
            }
            return { head: "arr", args: elemArgs, arrLen: BigInt(Object.keys(base.f).length) };
          }
          return { head: "[]", args: w ?? [] };
        }
        return { head: base.t, args: (base as { dicts?: readonly Value[] }).dicts ?? [] };
      }
      if (base.k === "vec") return { head: "Vec", args: (base as { dicts?: readonly Value[] }).dicts ?? [] };
      if (base.k === "slotbuf") return { head: "SlotBuf", args: (base as { dicts?: readonly Value[] }).dicts ?? [] };
      if (base.k === "inlinebuf") return { head: "InlineBuf", args: (base as { dicts?: readonly Value[] }).dicts ?? [] };
      if (base.k === "strbuf") return { head: "StringBuf", args: [] };
      if (base.k === "str") return { head: base.lit === true ? "literal" : "String", args: [] };
      if (base.k === "int") return { head: base.w ?? "i64", args: [] };
      if (base.k === "char") return { head: "char", args: [] };
      if (base.k === "view") {
        return {
          head: base.sb !== null ? "str" : base.mutable === true ? "mut []" : "[]",
          args: base.sb !== null ? [] : (base.dicts ?? []),
        };
      }
      if (base.k === "hfn") return { head: "fn", args: [] };
      return null;
    }
    if (typeof base === "boolean") return { head: "bool", args: [] };
    if (typeof base === "number") return { head: "f64", args: [] };
    if (typeof base === "bigint") return { head: "i64", args: [] };
    if (typeof base === "string") return { head: "str", args: [] };
    return null;
  }

  private dictNode(td: TypeDict): { head: string; args: readonly Value[]; arrLen?: bigint } {
    const head = td.head ?? (td.name !== null && td.name.includes("<") ? td.name.slice(0, td.name.indexOf("<")) : (td.name ?? "?"));
    return { head, args: td.instanceDicts ?? [], arrLen: td.arrLen };
  }

  /** 头名归一（与 decl_check normHead 同口径：isize→i64、usize→u64） */
  private normHead(n: string): string {
    return n === "isize" ? "i64" : n === "usize" ? "u64" : n;
  }

  /** 两个字典实参的相等判定（非线性模式的重复变量位）：TypeDict 按名，IntV 按值 */
  private dictArgEq(a: Value, b: Value): boolean {
    const ka = a !== null && typeof a === "object" && "k" in a ? a.k : null;
    const kb = b !== null && typeof b === "object" && "k" in b ? b.k : null;
    if (ka === "tdict" && kb === "tdict") {
      const na = (a as TypeDict).name ?? "";
      const nb = (b as TypeDict).name ?? "";
      return na === nb || this.normHead(na) === this.normHead(nb);
    }
    if (ka === "int" && kb === "int") return (a as IntV).v === (b as IntV).v;
    return a === b;
  }

  /**
   * 目标模式对运行期字典实参的匹配（pat 经 patOfType 序列化下发）：
   * `v`/`c.bind`/`arr.lenBind` 位绑入 env；非线性重复位按 dictArgEq 判等。
   * arg 可以是 TypeDict（类型位）、IntV（常量位）或字典树节点 {head,args}（顶层接收者）。
   */
  private matchRPat(
    pat: RPat,
    arg: Value | { head: string; args: readonly Value[]; arrLen?: bigint },
    env: Map<string, Value>,
  ): boolean {
    const isTd = arg !== null && typeof arg === "object" && "k" in arg && arg.k === "tdict";
    const node = isTd
      ? this.dictNode(arg as TypeDict)
      : arg !== null && typeof arg === "object" && "head" in arg && "args" in arg
        ? (arg as { head: string; args: readonly Value[]; arrLen?: bigint })
        : null;
    if (pat.k === "v") {
      const prev = env.get(pat.n);
      if (prev !== undefined) return this.dictArgEq(prev, arg as Value);
      env.set(pat.n, arg as Value);
      return true;
    }
    if (pat.k === "c") {
      // 常量位：实参须是 IntV（或 bigint）；bind 绑名，否则按值比
      const cv = isInt(arg as Value) ? (arg as IntV).v : typeof arg === "bigint" ? arg : null;
      if (cv === null) return false;
      if (pat.bind !== null) {
        const prev = env.get(pat.bind);
        if (prev !== undefined) return this.dictArgEq(prev, arg as Value);
        env.set(pat.bind, arg as Value);
        return true;
      }
      return pat.v !== null && pat.v === cv;
    }
    if (node === null) return false;
    switch (pat.k) {
      case "h": {
        if (this.normHead(node.head) !== this.normHead(pat.n)) return false;
        if (node.args.length !== pat.a.length) return false;
        return pat.a.every((p, i) => this.matchRPat(p, node.args[i]!, env));
      }
      case "arr": {
        if (node.head !== "arr") return false;
        if (pat.lenBind !== null) {
          const prev = env.get(pat.lenBind);
          const nv = this.int(node.arrLen ?? 0n, "isize");
          if (prev !== undefined) return this.dictArgEq(prev, nv);
          env.set(pat.lenBind, nv);
        } else if (pat.len !== null && (node.arrLen === undefined || node.arrLen !== pat.len)) {
          return false;
        }
        return node.args.length >= 1 && this.matchRPat(pat.e, node.args[0]!, env);
      }
      case "s":
        return (pat.m === true ? node.head === "mut []" : node.head === "[]") &&
          node.args.length >= 1 &&
          this.matchRPat(pat.e, node.args[0]!, env);
      case "tup":
        return node.head === "tup" && node.args.length === pat.a.length && pat.a.every((p, i) => this.matchRPat(p, node.args[i]!, env));
      case "nul": return node.head === "T?" && node.args.length >= 1 && this.matchRPat(pat.e, node.args[0]!, env);
      case "ref": return node.head === pat.c && node.args.length >= 1 && this.matchRPat(pat.e, node.args[0]!, env);
      case "fn": {
        if (node.head !== (pat.h ?? "fn")) return false;
        const want = pat.p.length + (pat.r !== null ? 1 : 0);
        if (node.args.length !== want) return false;
        if (!pat.p.every((p, i) => this.matchRPat(p, node.args[i]!, env))) return false;
        return pat.r === null || this.matchRPat(pat.r, node.args[pat.p.length]!, env);
      }
      case "dyn":
        return node.head === pat.h && node.args.length === pat.a.length && pat.a.every((p, i) => this.matchRPat(p, node.args[i]!, env));
      case "res":
        return node.head === pat.h && node.args.length === 1 && this.matchRPat(pat.o, node.args[0]!, env);
      default: return false;
    }
  }

  /**
   * 候选选择（设计卡 FC-R3-4）：
   * - 有 hint.traitKey 时按已解析 impl 精确分派（null=仅固有；非空=按 traitKey 匹配，命中 coverInh 桥接时展开到覆盖固有 impl 并以该固有 impl 的 pat 重新绑定 env）；
   * - 无 hint.traitKey 但有 hint.modKey 时过滤跨包私有固有方法；
   * - 写明/桥接候选先于 trait 默认织入（P-24 §10.8）。
   */
  private selectDef<M extends { impl?: ImplMeta }>(
    list: readonly M[] | undefined,
    node: { head: string; args: readonly Value[]; arrLen?: bigint } | null,
    hint?: DispatchHint,
  ): { m: M; env: Map<string, Value>; node: { head: string; args: readonly Value[]; arrLen?: bigint } | null } | null {
    if (list === undefined || list.length === 0) return null;
    const matchIn = (
      pool: readonly M[],
    ): { m: M; env: Map<string, Value>; node: { head: string; args: readonly Value[]; arrLen?: bigint } | null } | null => {
      for (const pass of [false, true]) {
        for (const m of pool) {
          if ((m.impl?.viaDefault ?? false) !== pass) continue;
          const env = new Map<string, Value>();
          if (m.impl?.pat === undefined || m.impl.pat === null) {
            if (pool.length === 1 || node === null) return { m, env, node };
            continue;
          }
          if (node === null) continue;
          if (this.matchRPat(m.impl.pat, node, env)) return { m, env, node };
        }
      }
      return null;
    };
    const derefCover = (
      sel: { m: M; env: Map<string, Value>; node: { head: string; args: readonly Value[]; arrLen?: bigint } | null } | null,
    ): { m: M; env: Map<string, Value>; node: { head: string; args: readonly Value[]; arrLen?: bigint } | null } | null => {
      if (sel === null || sel.m.impl?.coverInh === undefined) return sel;
      const cov = sel.m.impl.coverInh;
      const inhCands = list.filter(
        (x) =>
          x.impl?.id === cov.implId &&
          (x.impl.traitKey === null || x.impl.traitKey === undefined) &&
          (cov.modKey === "" || x.impl.modKey === cov.modKey),
      );
      const hit = matchIn(inhCands);
      if (hit !== null) return hit;
      const fallback = inhCands[0];
      return fallback !== undefined ? { m: fallback, env: new Map(), node } : sel;
    };

    if (hint !== undefined && hint.traitKey !== undefined) {
      if (hint.traitKey === null) {
        const inhPool = list.filter((m) => m.impl?.traitKey === null || m.impl?.traitKey === undefined);
        if (hint.modKey !== undefined && hint.modKey !== "") {
          const byMod = inhPool.filter((m) => m.impl?.modKey === hint.modKey);
          const hitMod = matchIn(byMod);
          if (hitMod !== null) return hitMod;
        }
        return matchIn(inhPool);
      }
      const tk = hint.traitKey;
      const matchesTrait = (m: M): boolean => {
        const mtk = m.impl?.traitKey;
        if (mtk === undefined || mtk === null) return false;
        return mtk === tk || (!tk.includes("::") && mtk.endsWith(`::${tk}`));
      };
      const trPool = list.filter(matchesTrait);
      if (trPool.length > 0) {
        if (hint.modKey !== undefined && hint.modKey !== "") {
          const byMod = trPool.filter((m) => m.impl?.modKey === hint.modKey);
          const hitMod = derefCover(matchIn(byMod));
          if (hitMod !== null) return hitMod;
        }
        const hitTr = derefCover(matchIn(trPool));
        if (hitTr !== null) return hitTr;
      }
      // 超 trait 方法调用回落：当 hint.traitKey 为子 trait 而实现在超 trait 上时，优先搜其他 trait 候选
      const isBuiltinTrait = tk === "Eq" || tk === "Ord" || tk === "Hash" || tk === "Clone" || tk === "Default" || tk === "Display" || tk === "Debug" || tk === "FmtWrite";
      if (isBuiltinTrait) return null;
      const otherTraitPool = list.filter((m) => m.impl?.traitKey !== null && m.impl?.traitKey !== undefined);
      const hitOther = derefCover(matchIn(otherTraitPool));
      if (hitOther !== null) return hitOther;
      return null;
    }

    if (hint?.modKey !== undefined && hint.modKey !== "") {
      const visPool = list.filter(
        (m) =>
          !(
            m.impl?.traitKey === null &&
            !inherentMethodCoversTraitImpl(m.impl.modKey ?? "", m.impl.vis ?? null, hint.modKey!)
          ),
      );
      return derefCover(matchIn(visPool));
    }

    return derefCover(matchIn(list));
  }

  /** impl 层字典：按 tps 序取——模式变量位由匹配环境绑定；具体实参位（如
      `impl Sz for Vec<i64>` 的派生形参名）按 tpPos 回取节点实参 */
  private implDictsOf(
    impl: ImplMeta | undefined,
    env: ReadonlyMap<string, Value>,
    node: { head: string; args: readonly Value[]; arrLen?: bigint } | null,
  ): Value[] {
    return (impl?.tps ?? []).map((n, i) => {
      const bound = env.get(n);
      if (bound !== undefined) return bound;
      const pos = impl?.tpPos?.[i];
      const v = pos !== null && pos !== undefined ? (node?.args[pos] ?? null) : null;
      // fail-closed：impl 形参既未被模式绑定也无目标位可取——正常程序不会到这里
      // （E0516 拒绝格才可能），发健全性违例而不是让空字典在下游崩成 TypeError
      if (v === null) throw new TypeConfusion(`jrt：impl 形参 ${n} 无字典来源（目标模式未绑定）`);
      return v;
    });
  }

  /** 前导 __ts 折算：impl 层在前、方法层在后（与 emitFn 的 tps=[implTps,own] 序一致） */
  private tsLead(
    impl: ImplMeta | undefined,
    implDicts: readonly Value[],
    mdicts: readonly Value[] | undefined,
    tsCands: readonly (readonly string[] | null)[] | undefined,
  ): number[] {
    const out: number[] = [];
    (impl?.implTsCands ?? []).forEach((c, i) => {
      if (c === null) return;
      const d = implDicts[i];
      const dn = d !== null && typeof d === "object" && "k" in d && d.k === "tdict" ? d.name : null;
      out.push(this.tsIndexOfName(dn, c));
    });
    (tsCands ?? []).forEach((c, i) => {
      if (c === null) return;
      const d = (mdicts ?? [])[i];
      const dn = d !== null && typeof d === "object" && "k" in d && d.k === "tdict" ? d.name : null;
      out.push(this.tsIndexOfName(dn, c));
    });
    return out;
  }

  /** 算符/方法的统一前导：impl 层字典 + 调用点方法层字典 + __ts 序 */
  private leadOf(
    meta: { dictArity?: number; tsCands?: readonly (readonly string[] | null)[]; impl?: ImplMeta },
    env: ReadonlyMap<string, Value>,
    mdicts: readonly Value[] | undefined,
    node: { head: string; args: readonly Value[]; arrLen?: bigint } | null = null,
  ): Value[] {
    const implDicts = this.implDictsOf(meta.impl, env, node);
    return [...implDicts, ...(mdicts ?? []), ...this.tsLead(meta.impl, implDicts, mdicts, meta.tsCands)];
  }

  /** 标量关联常量（surface/03 §4.0 / next/10 §3） */
  scalarConst(ty: string, name: string, site: string): Value {
    if (isIntTy(ty)) {
      if (name === "MIN") return this.int(intRange(ty).min, ty);
      if (name === "MAX") return this.int(intRange(ty).max, ty);
      if (name === "BITS") return this.int(bitsOf(ty).bits, "u32");
    }
    if (ty === "f32" || ty === "f64") {
      if (name === "MIN") return ty === "f32" ? -3.4028234663852886e38 : -Number.MAX_VALUE;
      if (name === "MAX") return ty === "f32" ? 3.4028234663852886e38 : Number.MAX_VALUE;
      if (name === "MIN_POSITIVE") return ty === "f32" ? 1.1754943508222875e-38 : 2.2250738585072014e-308;
      if (name === "EPSILON") return ty === "f32" ? 1.1920928955078125e-7 : Number.EPSILON;
      if (name === "INFINITY") return Infinity;
      if (name === "NEG_INFINITY") return -Infinity;
      if (name === "NAN") return NaN;
      if (name === "BITS") return this.int(ty === "f32" ? 32n : 64n, "u32");
    }
    if (ty === "char") {
      if (name === "MIN") return this.char("\u0000");
      if (name === "MAX") return this.char("\u{10FFFF}");
      if (name === "REPLACEMENT_CHAR") return this.char("\uFFFD");
      if (name === "BITS") return this.int(32n, "u32");
    }
    throw new TypeConfusion(`jrt：未定义的标量常量 ${ty}.${name} @${site}`);
  }

  private extractU8SliceBytes(arg: Value, site: string): Uint8Array {
    const d = this.deref(this.val(arg, site), site);
    if (d !== null && typeof d === "object" && "k" in d && d.k === "view" && d.sb === null) {
      const cells = this.viewCells(d, site);
      const out = new Uint8Array(cells.length);
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i]!;
        const v = this.lread({ k: "loc", cell: c, gen: c.gen, path: [] }, site);
        if (!isInt(v)) throw new TypeConfusion(`jrt：[]u8 切片元素期望整数，得到 ${describe(v)} @${site}`);
        out[i] = Number(BigInt.asUintN(8, v.v));
      }
      return out;
    }
    throw new TypeConfusion(`jrt：期望 []u8 字节切片，得到 ${describe(d)} @${site}`);
  }

  private extractBytesArray(arg: Value, site: string): Uint8Array {
    const d = this.deref(this.val(arg, site), site);
    if (d !== null && typeof d === "object" && "k" in d && d.k === "rec" && d.t === "[]") {
      const n = Object.keys(d.f).length;
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const b = this.val(d.f[String(i)], site);
        out[i] = isInt(b) ? Number(BigInt.asUintN(8, b.v)) : 0;
      }
      return out;
    }
    throw new TypeConfusion(`jrt：期望字节数组 [N]u8，得到 ${describe(d)} @${site}`);
  }

  /** 类型名.函数(...)：用户关联函数优先，其次内建（Vec.new / String.from_str 等）；
      dicts = __td 序前导字典（impl 层在前、声明层在后，R7-B2）。
      R8：t 可为 TypeDict（bound T.f() 的具体类型字典）——按目标模式选 impl；
      implId 给静态直选（检查器已证唯一提供者）；dicts 作为 __td 序前导直传 */
  callStatic(t: string | TypeDict, name: string, args: readonly Value[], site: string, dicts?: readonly Value[], implId?: string, hint?: DispatchHint): Value {
    let user: MethodDef | undefined;
    let env: ReadonlyMap<string, Value> = new Map();
    let selNode: { head: string; args: readonly Value[]; arrLen?: bigint } | null = null;
    let head: string;
    let viaDict = false;
    if (typeof t === "object" && t !== null && t.k === "tdict") {
      const node = this.dictNode(t);
      head = node.head;
      const sel = this.selectDef(this.methods.get(this.normHead(node.head))?.get(name), node, hint);
      if (sel !== null) {
        user = sel.m;
        env = sel.env;
        selNode = sel.node;
        viaDict = true;
      }
    } else {
      head = t as string;
      if (implId !== undefined) {
        const byId = this.methodById.get(`${implId}#${name}`);
        if (byId !== undefined) {
          if (byId.impl?.coverInh !== undefined) {
            user = this.methodById.get(`${byId.impl.coverInh.implId}#${name}`) ?? byId;
          } else {
            user = byId;
          }
        }
      }
      if (user === undefined) {
        // 无 implId/未命中：按 {head, dicts 前缀} 试探——dicts 的前段恰是 impl 实参位
        const sel = this.selectDef(this.methods.get(this.normHead(head))?.get(name), { head, args: (dicts ?? []) }, hint);
        if (sel !== null) {
          user = sel.m;
          env = sel.env;
          selNode = sel.node;
        }
      }
    }
    if (user !== undefined) {
      // dicts 恒为 __td 序（impl 层在前）：impl 层优先由匹配环境/节点取回，
      // 直选 implId 时取前段；方法层一律为去头后段。经见证字典调用（callBoundStatic）
      // 的 dicts 只含方法层——impl 层由 td.instanceDicts/匹配环境恢复，不可再去头
      const implN = user.impl?.tps?.length ?? 0;
      const implDicts = selNode !== null
        ? this.implDictsOf(user.impl, env, selNode)
        : (dicts ?? []).slice(0, implN);
      const mdicts = viaDict ? (dicts ?? []) : (dicts ?? []).slice(implN);
      const lead = [...implDicts, ...mdicts, ...this.tsLead(user.impl, implDicts, mdicts, user.tsCands)];
      if (name === "clone") this.noteExplicitClone();
      return user.fn(...lead, ...args);
    }
    const origDict: TypeDict | null = typeof t === "object" && t !== null && t.k === "tdict" ? t : null;
    t = head;
    checkBuiltinPreconditions(
      t,
      name,
      args,
      null,
      (v, s) => this.val(v, s),
      site,
      (arg, s) => this.dropValue(arg, s),
      this.prof !== null ? () => this.prof!.onBoundsCheck() : undefined,
    );
    if (name === "default" && args.length === 0) {
      return this.defaultOfType(t, origDict, site, dicts);
    }
    if (t === "BumpArena" && name === "new" && args.length === 1) {
      return arenaNew(this.arenaHost, args[0], site);
    }
    if (t === "Vec" && (name === "new" || name === "with_capacity")) {
      const elem = dicts?.[0];
      const tname = elem !== null && typeof elem === "object" && "k" in elem && elem.k === "tdict" ? (elem.name ?? "?") : "?";
      const cap = name === "with_capacity" ? Number((this.val(args[0], site) as IntV).v) : 0;
      return this.vec(tname, site, dicts, cap);
    }
    if (t === "InlineBuf" && name === "new") {
      const elem = dicts?.[0];
      const tname = elem !== null && typeof elem === "object" && "k" in elem && elem.k === "tdict" ? (elem.name ?? "?") : "?";
      const capV = dicts?.[1];
      const cap = isInt(capV) ? Number(capV.v) : 0;
      return this.inlineBuf(tname, cap, site, dicts);
    }
    if (t === "SlotBuf" && (name === "new" || name === "with_capacity")) {
      const cv = this.val(args[0], site);
      const cap = isInt(cv) ? Number(cv.v) : 0;
      const res = this.newRes("buf", "SlotBuf<?>", site);
      const sb: SlotBufV = {
        k: "slotbuf",
        t: "?",
        cap,
        res,
        cells: Array.from({ length: cap }, () => null),
        dicts,
      };
      if (this.prof !== null) {
        this.prof.onSlotBufNew(sb, res.id, cap, this.elemSizeFromDicts(dicts));
      }
      return sb;
    }
    if (t === "String") {
      if (name === "new" || name === "with_capacity") return this.string("", site);
      if (name === "from_str") return this.string(this.text(args[0], site), site);
      if (name === "from_utf8") {
        const bytes = this.extractU8SliceBytes(args[0], site);
        const s = decodeUtf8Strict(bytes);
        return s === null ? this.err(this.enumv("StrError", "InvalidUtf8", [])) : this.ok(this.string(s, site));
      }
      if (name === "from_utf8_lossy") {
        const bytes = this.extractU8SliceBytes(args[0], site);
        return this.string(decodeUtf8Lossy(bytes), site);
      }
    }
    if (t === "StringBuf") {
      if (name === "new" && args.length === 0) return this.stringBufNew(0, site);
      if (name === "with_capacity" && args.length === 1) {
        const cap = Number(checkBuiltinSize(this.val(args[0], site), "StringBuf.with_capacity", site, { maxCap: BigInt(BUILTIN_ALLOC_CAP) }));
        return this.stringBufNew(cap, site);
      }
      if (name === "from_str" && args.length === 1) return this.stringBufFromStr(args[0], site);
    }
    if (t === "char" && name === "from_u32") {
      const v = this.val(args[0], site);
      if (!isInt(v)) throw new TypeConfusion(`jrt：char.from_u32 期望 u32 整数，得到 ${describe(v)} @${site}`);
      const cp = v.v;
      const valid = (cp >= 0n && cp <= 0xd7ffn) || (cp >= 0xe000n && cp <= 0x10ffffn);
      return valid ? this.char(String.fromCodePoint(Number(cp))) : null;
    }
    if (t === "literal" && name === "enable_dynamic_pool") {
      this.dynamicLiteralPool = true;
      return undefined;
    }
    if (isIntTy(t) && (name === "from_le_bytes" || name === "from_be_bytes")) {
      const bytes = this.extractBytesArray(args[0], site);
      let u = 0n;
      if (name === "from_le_bytes") {
        for (let i = bytes.length - 1; i >= 0; i--) {
          u = (u << 8n) | BigInt(bytes[i]!);
        }
      } else {
        for (let i = 0; i < bytes.length; i++) {
          u = (u << 8n) | BigInt(bytes[i]!);
        }
      }
      return this.int(wrap(u, t), t);
    }
    if (t === "f32" || t === "f64") {
      if (name === "from_bits") {
        const bv = this.val(args[0], site);
        if (!isInt(bv)) throw new TypeConfusion(`jrt：${t}.from_bits 期望整数，得到 ${describe(bv)} @${site}`);
        const u = bv.v;
        const buf = new ArrayBuffer(8);
        const dv = new DataView(buf);
        if (t === "f32") {
          dv.setUint32(0, Number(BigInt.asUintN(32, u)), true);
          return dv.getFloat32(0, true);
        }
        dv.setBigUint64(0, BigInt.asUintN(64, u), true);
        return dv.getFloat64(0, true);
      }
      if (name === "from_le_bytes" || name === "from_be_bytes") {
        const bytes = this.extractBytesArray(args[0], site);
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const le = name === "from_le_bytes";
        return t === "f32" ? dv.getFloat32(0, le) : dv.getFloat64(0, le);
      }
    }
    throw new TypeConfusion(`jrt：未定义的关联函数 ${t}.${name} @${site}`);
  }

  /** Q6 / FC-7 / D357：gc T / gc dyn / gc fn 统一内建方法分派（call 与 callForType 共用单一入口） */
  private dispatchGcRefBuiltin(
    recv: Value,
    v0: GcRefV,
    name: string,
    args: readonly Value[],
    site: string,
    internalClone: boolean,
  ): { readonly handled: true; readonly value: Value } | { readonly handled: false } {
    if (name === "weak" && args.length === 0) return { handled: true, value: gcWeakCreate(this.gcHost, v0, site) };
    if (name === "clone" && args.length === 0) {
      if (!internalClone) this.noteExplicitClone();
      return { handled: true, value: gcRetain(v0, site) };
    }
    if (name === "eq" && args.length === 1) return { handled: true, value: this.eq(recv, args[0], site) };
    if (name === "hash" && args.length === 0) return { handled: true, value: this.int(gcRefHash(v0, site), "u32") };
    if (name === "fmt_debug" && args.length === 1) return { handled: true, value: this.fmtDebug(recv, args[0], site) };
    if (v0.obj.isFn) {
      if (name === "take" && args.length === 0 && isLoc(recv)) {
        return { handled: true, value: this.memTake(recv, site) };
      }
      throw new TypeConfusion(`jrt：gc fn 上没有内建方法 ${name} @${site}`);
    }
    return { handled: false };
  }

  /** 方法调用：recv 为位置或值；接收者三态由被调方法声明决定（core/02 §2.5）。
      R8：按接收者值的字典树做目标模式匹配选出唯一 impl——impl 层字典由匹配
      环境按 tps 序取回（`impl<X> Pr<i32,X>` 的 X 不再是位置切片，是模式绑定）；
      mdicts = 调用点注解的方法层字典；__ts 位 impl 层在前、方法层在后 */
  call(
    recv: Value,
    name: string,
    args: readonly Value[],
    site: string,
    scalarHint?: string,
    mdicts?: readonly Value[],
    internalClone = false,
    hint?: DispatchHint,
  ): Value {
    const v0 = this.val(recv, site);
    // P-31 #7A：heap T 的 Clone.clone(self) -> heap T 须在 deref 之前处理，深拷贝内层并分配新堆盒
    if (isBox(v0) && name === "clone" && args.length === 0) {
      if (!v0.res.live) throw new Violation("UAF", `堆对象（分配于 ${v0.res.site}）已释放`, site);
      if (!internalClone) this.noteExplicitClone();
      const innerClone = this.call(this.boxLoc(v0, site, recv), "clone", [], site, undefined, undefined, true, { traitKey: "Clone" });
      return this.box(v0.res.type, innerClone, site);
    }
    // Q6 / FC-7 / D357：gc T / gc dyn / gc fn 经唯一入口分派内建闭集与可空 gc? fn .take()
    if (isGcRef(v0)) {
      const hit = this.dispatchGcRefBuiltin(recv, v0, name, args, site, internalClone);
      if (hit.handled) return hit.value;
    }
    // Q6 / FC-7：gc(weak) T 只查内建闭集 { upgrade, is_alive, eq, clone, fmt_debug }，不自动解引用
    if (isGcWeak(v0)) {
      return this.builtin(recv, v0, name, args, site, scalarHint, internalClone);
    }
    // P-06 v2.2 §3.3.3：borrow guard / arena / handle 的 fmt_debug 不得经 deref 脱壳，直接输出无地址不透明摘要
    if (name === "fmt_debug" && args.length === 1 && (isGuard(v0) || isGcGuard(v0) || isHandleV(v0) || isArenaPtr(v0))) {
      return this.fmtDebug(recv, args[0], site);
    }
    const base = this.deref(v0, site);
    const node = this.recvNode(base);
    // format() 不可覆写（core/04 §2 第 3 条）：错误类型上跳过用户方法表直接进内建分派
    const sel = node !== null && !(name === "format" && this.errors.has(node.head))
      ? this.selectMethodForNode(node, name, hint)
      : null;
    if (sel !== null) {
      if (name === "clone" && args.length === 0 && !internalClone) this.noteExplicitClone();
      const m = sel.m;
      const lead = this.leadOf(m, sel.env, mdicts, sel.node);
      // 先循环解开多层 Loc 链（如 `[2]dyn Tq` 数组元素外层 Loc 指向内层 dyn 胖指针 Loc，设计卡 FC-11）
      let recvPlace: Value = recv;
      while (isLoc(recvPlace)) {
        const inner = this.lread(recvPlace, site);
        if (!isLoc(inner)) break;
        recvPlace = inner;
      }
      // heap T / gc T 接收者自动脱壳一层；guard 接收者同处取 `g.at`（经 guard 的透明投射，§2.2）
      const place: Value = isBox(v0)
        ? this.boxLoc(v0, site, recvPlace)
        : isGcRef(v0)
          ? this.profGcPlaceLoc(v0, site, this.gateRoot(recvPlace))
          : isGuard(v0)
            ? v0.at
            : recvPlace;
      if (m.self === "own") {
        if (isGcRef(v0)) throw new TypeConfusion(`jrt：gc 对象禁止调用 own self 方法 ${name} @${site}`);
        if (isBox(v0)) return m.fn(...lead, this.unbox(this.take(recv, site), site), ...args);
        return m.fn(...lead, this.take(recv, site), ...args);
      }
      if (m.self === "mut") {
        try {
          this.writeGate(place, "write", site); // `mut self` 方法改写接收者：根对象被围栏借用时拦在调用处（设计卡 §2.7.2）
          if (isLoc(place)) this.checkLocExcl(place, "write", site);
        } catch (err) {
          this.discardValuesOnRecoverableFault(args, err, site);
        }
        const selfArg = isLoc(place) ? this.borrowLoc(place) : this.tmp(place, site);
        return m.fn(...lead, selfArg, ...args);
      }
      if (isLoc(place)) this.checkLocExcl(place, "read", site);
      return m.fn(...lead, this.borrowLoc(place), ...args);
    }
    return this.builtin(recv, base, name, args, site, scalarHint, internalClone);
  }

  /** P-06 v2.2 §3.3.3：从泛型运行期 TypeDict 恢复精确 Debug 描述符（Tuple/T?/f32/opaque 域） */
  private fmtDebugDescFromDict(td: TypeDict | undefined, depth = 0): FmtDebugDesc | null {
    if (td === undefined || depth > 8) return null;
    const head = td.head ?? td.name ?? "";
    const nm = td.name ?? "";
    if (head === "void" || nm === "void") return "void";
    if (head === "f32" || nm === "f32") return "f32";
    if (head === "f64" || nm === "f64") return "f64";
    if (head === "gc(weak)" || nm.startsWith("gc(weak)")) return "gc_weak";
    if (head === "gc" || nm.startsWith("gc ")) {
      if (nm.includes("dyn Debug")) return "dyn_debug";
      if (nm.includes("dyn ")) return "dyn_other";
      if (nm.includes("fn(")) return "fn";
      return "gc";
    }
    if (head === "handle(own)" || nm.startsWith("handle(own)")) return "handle_own";
    if (head === "handle" || nm.startsWith("handle ")) return "handle_weak";
    if (head === "arena" || nm.startsWith("arena ") || nm.startsWith("arena(")) return "arena";
    if (head === "borrow" || nm.startsWith("borrow ") || nm.startsWith("borrow(")) return "borrow";
    if (head === "raw" || nm.startsWith("raw ") || nm.startsWith("raw(")) return "raw";
    if (head === "shared" || nm.startsWith("shared(")) return "shared";
    if (head === "fn" || nm.startsWith("fn(")) return "fn";
    if (head === "dyn" || nm.startsWith("dyn ") || nm.startsWith("mut dyn ")) {
      return nm.endsWith("Debug") ? "dyn_debug" : "dyn_other";
    }
    const inst = (td.instanceDicts ?? []).map((x) =>
      x !== null && typeof x === "object" && "k" in x && x.k === "tdict" ? (x as TypeDict) : undefined,
    );
    if (head === "nul" || head === "T?" || nm.endsWith("?") || nm.startsWith("T?<")) {
      return { k: "opt", inner: this.fmtDebugDescFromDict(inst[0], depth + 1) };
    }
    if (head === "heap" || nm.startsWith("heap ")) {
      if (nm.includes("dyn Debug")) return "dyn_debug";
      if (nm.includes("dyn ")) return "dyn_other";
      if (nm.includes("fn(")) return "fn";
      const inner = this.fmtDebugDescFromDict(inst[0], depth + 1);
      return inner !== null ? { k: "heap", inner } : null;
    }
    if (head === "tup") {
      return { k: "tup", items: inst.map((d) => this.fmtDebugDescFromDict(d, depth + 1)) };
    }
    if (head === "res" || head === "T ! E") {
      return { k: "res", ok: this.fmtDebugDescFromDict(inst[0], depth + 1), err: this.fmtDebugDescFromDict(inst[1], depth + 1) };
    }
    if (head === "Vec" || head === "InlineBuf" || head === "arr" || head === "[]" || head === "mut []") {
      const elem = this.fmtDebugDescFromDict(inst[0], depth + 1);
      return elem !== null ? { k: "seq", elem } : null;
    }
    if (head === "Range" || head === "RangeInclusive") {
      const elem = this.fmtDebugDescFromDict(inst[0], depth + 1);
      return elem !== null ? { k: "range", elem } : null;
    }
    if (head === "SlotPut") {
      const elem = this.fmtDebugDescFromDict(inst[0], depth + 1);
      return elem !== null ? { k: "slotput", elem } : null;
    }
    return null;
  }

  /** 泛型形参 `x: T` 上的受约束方法分派（next/01 §3.4 JnWitnessDict）：校验方法属于 Trait 约束见证字典 */
  callBound(td: TypeDict | undefined, recv: Value, name: string, args: readonly Value[], site: string, scalarHint?: string, mdicts?: readonly Value[], hint?: DispatchHint): Value {
    if (td !== undefined && td.allowedMethods !== null && !td.allowedMethods.has(name)) {
      throw new TypeConfusion(`jrt：泛型见证字典未包含方法 ${name} @${site}`);
    }
    if (name === "fmt_debug" && args.length === 1) {
      const fd = this.fmtDebugDescFromDict(td, 0);
      if (fd !== null) return this.fmtDebug(recv, args[0], site, fd);
    }
    return this.call(recv, name, args, site, scalarHint ?? (td?.name === "f32" ? "f32" : undefined), mdicts, false, hint);
  }

  /** S1.6 M2：泛型体内对类型形参值调用 bound 之外的方法（绕过检查器时才会到这里） */
  boundViolation(tp: string, name: string, site: string): never {
    throw new TypeConfusion(`jrt：类型形参 ${tp} 的约束不含方法 ${name} @${site}`);
  }

  /** P-38：接收者方法分派——`mut []T` 未直接命中时，仅回退 `impl Ext for []T` 的只读 `self` 方法 */
  private selectMethodForNode(
    node: { head: string; args: readonly Value[]; arrLen?: bigint } | null,
    name: string,
    hint?: DispatchHint,
  ) {
    if (node === null) return null;
    const direct = this.selectDef(this.methods.get(this.normHead(node.head))?.get(name), node, hint);
    if (direct !== null) return direct;
    if (node.head === "mut []") {
      const ro = this.selectDef(this.methods.get("[]")?.get(name), { ...node, head: "[]" }, hint);
      if (ro !== null && ro.m.self !== "mut") return ro;
    }
    return null;
  }

  /** 用户析构钩子的目标模式分派（仅限固有 impl，trait 方法不得劫持 drop，fail-closed） */
  dropDispatch(self: Value, name: string, site: string): Value {
    const node = this.recvNode(this.deref(this.val(self, site), site));
    const sel = node !== null ? this.selectDef(this.methods.get(this.normHead(node.head))?.get(name), node, { traitKey: null }) : null;
    if (sel === null) {
      throw new TypeConfusion(`jrt：未定义的析构钩子 ${name}（${node?.head ?? describe(self)}）@${site}`);
    }
    return sel.m.fn(...this.leadOf(sel.m, sel.env, undefined, sel.node), self);
  }

  /** 泛型形参 `T.f(...)` 上的受约束关联函数分派（next/01 §3.4 JnWitnessDict）——
      R8：td 本身是目标模式的匹配输入（`T := W<i32>` 时按 `W<i32>` 选 impl），
      impl 层字典由匹配环境取回，方法层字典走注解 */
  callBoundStatic(td: TypeDict | undefined, name: string, args: readonly Value[], site: string, dicts?: readonly Value[], hint?: DispatchHint): Value {
    if (td === undefined || td.name === null || (td.allowedMethods !== null && !td.allowedMethods.has(name))) {
      throw new TypeConfusion(`jrt：泛型见证字典未包含关联函数 ${name} @${site}`);
    }
    return this.callStatic(td, name, args, site, dicts, undefined, hint);
  }

  /** 按指定候选类型 `typeName` 分派实例方法（供类型集 `switch (__ts_T)` 分派，P-17 §2.4 规则 4）。
      R8：分派以接收者的具体字典树为准（typeName 仅作 format 覆写屏蔽与标量提示） */
  callForType(typeName: string, recv: Value, name: string, args: readonly Value[], site: string, mdicts?: readonly Value[], hint?: DispatchHint): Value {
    const v0 = this.val(recv, site);
    if (isGcRef(v0)) {
      const hit = this.dispatchGcRefBuiltin(recv, v0, name, args, site, false);
      if (hit.handled) return hit.value;
    }
    if (isGcWeak(v0)) {
      return this.builtin(recv, v0, name, args, site, typeName === "f32" ? "f32" : undefined);
    }
    const base0 = this.deref(v0, site);
    const node = this.recvNode(base0);
    const sel = node !== null && !(name === "format" && this.errors.has(typeName))
      ? this.selectMethodForNode(node, name, hint)
      : null;
    if (sel !== null) {
      if (name === "clone" && args.length === 0) this.noteExplicitClone();
      const m = sel.m;
      const lead = this.leadOf(m, sel.env, mdicts, sel.node);
      let recvPlace: Value = recv;
      while (isLoc(recvPlace)) {
        const inner = this.lread(recvPlace, site);
        if (!isLoc(inner)) break;
        recvPlace = inner;
      }
      const place: Value = isBox(v0)
        ? this.boxLoc(v0, site, recvPlace)
        : isGcRef(v0)
          ? this.profGcPlaceLoc(v0, site, this.gateRoot(recvPlace))
          : isGuard(v0)
            ? v0.at
            : recvPlace;
      if (m.self === "own") {
        if (isGcRef(v0)) throw new TypeConfusion(`jrt：gc 对象禁止调用 own self 方法 ${name} @${site}`);
        if (isBox(v0)) return m.fn(...lead, this.unbox(this.take(recv, site), site), ...args);
        return m.fn(...lead, this.take(recv, site), ...args);
      }
      if (m.self === "mut") {
        try {
          this.writeGate(place, "write", site); // `mut self` 方法改写接收者：根对象被围栏借用时拦在调用处（设计卡 §2.7.2）
          if (isLoc(place)) this.checkLocExcl(place, "write", site);
        } catch (err) {
          this.discardValuesOnRecoverableFault(args, err, site);
        }
        const selfArg = isLoc(place) ? this.borrowLoc(place) : this.tmp(place, site);
        return m.fn(...lead, selfArg, ...args);
      }
      if (isLoc(place)) this.checkLocExcl(place, "read", site);
      return m.fn(...lead, this.borrowLoc(place), ...args);
    }
    return this.builtin(recv, base0, name, args, site, typeName === "f32" ? "f32" : undefined);
  }

  /**
   * P-28：显式顶层解引用 `*e` 的位置（core/02 §3.5）：`heap T` 取盒内容的位置，guard 取被借表项的位置。
   * 操作数是位置（取它当前的值）或值（临时）；类型已由检查器判过，这里只防类型混淆
   */
  derefPlace(p: Value, site: string): Loc {
    const v = isLoc(p) ? this.lread(p, site) : p;
    if (isBox(v)) return this.boxLoc(v, site, p);
    if (isGcRef(v)) return this.profGcPlaceLoc(v, site, this.gateRoot(p));
    if (isGuard(v)) return v.at;
    throw new TypeConfusion(`jrt：解引用的操作数不是堆盒、gc 引用或 guard，得到 ${describe(v)} @${site}`);
  }

  /**
   * P-28：`own *p` 消费式拆盒（与 own self 作用于 heap T 同源，core/02 §2.5 第 3 条、§3.3.2）：内层 TrivialCopy 时 own 是空操作（W0203），
   * 按位复制、p 保持存活；否则盒本身移出（p 置 Moved）、内层交给消费者、堆壳立即释放，不运行内层的析构
   */
  takeDeref(p: Value, site: string): Value {
    const loc = this.derefPlace(p, site);
    const inner = this.lread(loc, site);
    if (this.storage(inner) === "trivial") return this.copy(inner);
    return this.unbox(this.take(p, site), site);
  }

  /** own self 作用于 heap T：pointee 移出，堆壳释放（消费式解壳，core/02 §2.5 第 3 条） */
  unbox(b0: Value, site: string): Value {
    if (!isBox(b0)) return b0;
    if (!b0.res.live) throw new Violation("UAF", `堆块 ${b0.res.type} 已释放`, site);
    const v = b0.cell.value;
    b0.cell.state = "moved";
    b0.cell.dead = true;
    b0.cell.gen++;
    this.release(b0.res, "box", site);
    return v;
  }

  private ltVal(a0: Value, b0: Value, site: string): boolean {
    const a = this.unwrapArenaGuard(this.val(a0, site), site);
    const b = this.unwrapArenaGuard(this.val(b0, site), site);
    if (typeof a === "number" && typeof b === "number") return a < b;
    return this.valCmp(a0, b0, site) === "Less";
  }

  /** `SlotBuf.put`（改写存储：过写入关口，设计卡 §2.7.2；入槽经 coerce 核对并记录元素族与 GC 描述符，设计卡 FC-7） */
  private slotPut(recv: Value, base: SlotBufV, a0: Value, site: string): Value {
    try {
      this.writeGate(recv, "write", site);
    } catch (err) {
      this.discardValuesOnRecoverableFault([a0], err, site);
    }
    const elemTy = this.dictSlotTy(base.dicts?.[0]);
    const elemGc = this.resolveVecElemDesc(base, recv);
    // own 形参：调用点对 TrivialCopy / 临时值不写 own（D114），实参以位置引用到达；入槽前归一成值（与 push 同口径）
    const rawItem = this.use(this.ownArg(a0, site), site);
    const item = elemTy !== null ? this.coerce(rawItem, elemTy, site) : rawItem;
    const idx = base.cells.findIndex((c) => c === null);
    if (idx < 0) return this.enumv("SlotPut", "Full", [item]);
    const cell = new Cell(this.nextId++, `SlotBuf[${idx}]`, item, "alive", true, site, elemTy);
    cell.gcElemTypeIdx = elemGc.typeIdx;
    if (elemGc.typeDicts !== undefined) cell.gcElemTypeDicts = elemGc.typeDicts;
    base.cells[idx] = cell;
    if (this.prof !== null) this.prof.onSlotBufPut(base, idx, this.splitValueBytes(item, elemTy));
    return this.enumv("SlotPut", "Placed", [this.int(BigInt(idx), "isize")]);
  }

  /** `SlotBuf.set(mut self, idx, own item) -> T?`（P-37 Q8=A）：按槽下标直接写入并返回原槽值（原空返 null，原满返旧值不析构） */
  private slotSet(recv: Value, base: SlotBufV, a0: Value, a1: Value, site: string): Value {
    try {
      this.writeGate(recv, "write", site);
    } catch (err) {
      this.discardValuesOnRecoverableFault([a1], err, site);
    }
    const idxVal = this.val(a0, site);
    if (!isInt(idxVal)) {
      throw new TypeConfusion(`jrt：SlotBuf.set 下标期望整数，得到 ${describe(idxVal)} @${site}`);
    }
    const idxNum = Number(idxVal.v);
    const elemTy = this.dictSlotTy(base.dicts?.[0]);
    const elemGc = this.resolveVecElemDesc(base, recv);
    const rawItem = this.use(this.ownArg(a1, site), site);
    const item = elemTy !== null ? this.coerce(rawItem, elemTy, site) : rawItem;
    const oldCell = base.cells[idxNum] ?? null;
    if (oldCell !== null) {
      const oldVal = oldCell.value;
      oldCell.value = item;
      oldCell.gen++;
      if (oldCell.gcElemTypeIdx === 0 && elemGc.typeIdx > 0) {
        oldCell.gcElemTypeIdx = elemGc.typeIdx;
        if (elemGc.typeDicts !== undefined) oldCell.gcElemTypeDicts = elemGc.typeDicts;
      }
      if (this.prof !== null) this.prof.onSlotBufPut(base, idxNum, this.splitValueBytes(item, elemTy));
      return oldVal;
    }
    const cell = new Cell(this.nextId++, `SlotBuf[${idxNum}]`, item, "alive", true, site, elemTy);
    cell.gcElemTypeIdx = elemGc.typeIdx;
    if (elemGc.typeDicts !== undefined) cell.gcElemTypeDicts = elemGc.typeDicts;
    base.cells[idxNum] = cell;
    if (this.prof !== null) this.prof.onSlotBufPut(base, idxNum, this.splitValueBytes(item, elemTy));
    return null;
  }

  /** `SlotBuf.swap_slots(mut self, i, j)`（P-37 Q8=A）：交换两槽位及其占用状态（占/空任意组合合法，i == j 无操作，len 不变） */
  private slotSwapSlots(recv: Value, base: SlotBufV, a0: Value, a1: Value, site: string): void {
    this.writeGate(recv, "write", site);
    const iv = this.val(a0, site);
    const jv = this.val(a1, site);
    if (!isInt(iv) || !isInt(jv)) {
      throw new TypeConfusion(`jrt：SlotBuf.swap_slots 下标期望整数 @${site}`);
    }
    const ii = Number(iv.v);
    const jj = Number(jv.v);
    if (ii === jj) return;
    const ci = base.cells[ii] ?? null;
    const cj = base.cells[jj] ?? null;
    base.cells[ii] = cj;
    base.cells[jj] = ci;
    if (ci !== null) ci.gen++;
    if (cj !== null) cj.gen++;
  }

  /** `SlotBuf.clear(mut self)`（P-37 Q8=A）：按完整性公理先摘槽清位再逐活槽析构（挂瞬态镜像根保 GC 零漏根） */
  private slotClear(recv: Value, base: SlotBufV, site: string): void {
    this.writeGate(recv, "write", site);
    const elemGc = this.resolveVecElemDesc(base, recv);
    const detached: Cell[] = [];
    for (let k = 0; k < base.cells.length; k++) {
      const c = base.cells[k] ?? null;
      if (c !== null) {
        base.cells[k] = null;
        detached.push(c);
      }
    }
    this.dropDetachedCells(detached, site, false, elemGc.typeIdx, elemGc.typeDicts);
  }

  /** `Vec.swap(mut self, i, j)`（P-37，变异锚点 M3）：原地交换两槽 `.value` 并 `gen++`，不替换 `Cell` 引用以便外部切片同步观察 */
  private swapVec(recv: Value, base: VecV, a0: Value, a1: Value, site: string): void {
    this.writeGate(recv, "write", site);
    if (isLoc(recv)) this.checkLocExcl(recv, "write", site);
    this.checkBufExcl(base.buf, "write", 0, Infinity, true, site);
    const iv = this.val(a0, site);
    const jv = this.val(a1, site);
    if (!isInt(iv) || !isInt(jv)) throw new TypeConfusion(`jrt：Vec.swap 下标期望整数 @${site}`);
    const ii = Number(iv.v);
    const jj = Number(jv.v);
    if (ii === jj) return;
    const ci = base.buf.cells[ii]!;
    const cj = base.buf.cells[jj]!;
    const tmp = ci.value;
    ci.value = cj.value;
    cj.value = tmp;
    ci.gen++;
    cj.gen++;
  }

  /** `mut []T.swap(self, i, j)`（P-38）：原地交换独占切片底槽 `.value` 并同步定长数组宿主（arena 已由入口 active_slice_muts 独占，免逐元素检查点） */
  private swapSlice(recv: Value, base: View, a0: Value, a1: Value, site: string): void {
    this.writeGate(recv, "write", site);
    const iv = this.val(a0, site);
    const jv = this.val(a1, site);
    if (!isInt(iv) || !isInt(jv)) throw new TypeConfusion(`jrt：MutSlice.swap 下标期望整数 @${site}`);
    const cs = this.viewCells(base, site);
    const ii = Number(iv.v);
    const jj = Number(jv.v);
    if (base.exclTag !== undefined) {
      this.checkExclAccess(base.exclTag.carrier, base.exclTag, "write", base.lo + ii, base.lo + ii + 1, false, site);
      this.checkExclAccess(base.exclTag.carrier, base.exclTag, "write", base.lo + jj, base.lo + jj + 1, false, site);
    }
    const ci = cs[ii]!;
    const cj = cs[jj]!;
    if (ci.arrayBacking !== undefined) {
      const ab = ci.arrayBacking;
      this.writeGate({ k: "loc", cell: ab.hostCell, gen: ab.hostCell.gen, path: ab.hostPath }, "write", site);
      ci.value = ab.rec.f[ab.key];
    }
    if (cj.arrayBacking !== undefined) {
      const ab = cj.arrayBacking;
      cj.value = ab.rec.f[ab.key];
    }
    if (ii === jj) return;
    const tmp = ci.value;
    ci.value = cj.value;
    cj.value = tmp;
    ci.gen++;
    cj.gen++;
    if (ci.arrayBacking !== undefined) ci.arrayBacking.rec.f[ci.arrayBacking.key] = ci.value;
    if (cj.arrayBacking !== undefined) cj.arrayBacking.rec.f[cj.arrayBacking.key] = cj.value;
  }

  /** `[N]T.swap(mut self, i, j)`（P-37 + D336）：原地交换定长数组元素并同步已有切片代理单元 */
  private swapArray(recv: Value, base: Rec, a0: Value, a1: Value, site: string): void {
    this.writeGate(recv, "write", site);
    if (isLoc(recv)) this.checkLocExcl(recv, "write", site);
    this.checkRecExcl(base, "write", 0, Infinity, true, site);
    const iv = this.val(a0, site);
    const jv = this.val(a1, site);
    if (!isInt(iv) || !isInt(jv)) throw new TypeConfusion(`jrt：Array.swap 下标期望整数 @${site}`);
    const ii = Number(iv.v);
    const jj = Number(jv.v);
    if (ii === jj) return;
    const ki = String(ii);
    const kj = String(jj);
    const tmp = base.f[ki];
    base.f[ki] = base.f[kj];
    base.f[kj] = tmp;
    if (base.elemCells !== undefined) {
      const ci = base.elemCells[ii];
      const cj = base.elemCells[jj];
      if (ci !== undefined) { ci.value = base.f[ki]; ci.gen++; }
      if (cj !== undefined) { cj.value = base.f[kj]; cj.gen++; }
    }
  }

  /** `SlotBuf.take`（改写存储：过写入关口；surface/03 §3 明文：空槽或越界返回 `null`） */
  private slotTake(recv: Value, base: SlotBufV, a0: Value, site: string): Value {
    this.writeGate(recv, "write", site);
    const i = this.val(a0, site);
    if (!isInt(i)) {
      throw new TypeConfusion(`jrt：SlotBuf.take 下标期望整数，得到 ${describe(i)} @${site}`);
    }
    if (this.prof !== null) this.prof.onBoundsCheck();
    if (i.v < 0n || i.v >= BigInt(base.cap)) return null;
    const idxNum = Number(i.v);
    const c = base.cells[idxNum] ?? null;
    if (c === null) {
      if (this.prof !== null) this.prof.onSlotBufProbe(base, idxNum);
      return null;
    }
    const out = c.value;
    c.state = "moved";
    c.dead = true;
    c.gen++;
    base.cells[idxNum] = null;
    if (this.prof !== null) this.prof.onSlotBufTake(base, idxNum);
    return out;
  }

  /** 内建方法：只实现 surface/03 与 core/01 写明的部分（R0 §6、G1） */
  /** P-31：内建类型 Default.default() 的统一构造实现（与 BASE_BUILTIN_INDEX.traitImpls 对齐） */
  private defaultOfType(head: string, td: TypeDict | null, site: string, dicts?: readonly Value[]): Value {
    if (isIntTy(head)) return this.int(0n, head);
    if (head === "f32" || head === "f64") return 0;
    if (head === "bool") return false;
    if (head === "char") return this.char("\0");
    if (head === "String") return this.string("", site);
    if (head === "StringBuf") return this.stringBufNew(0, site);
    if (head === "str") return this.asStr(this.litStr(""), site);
    if (head === "literal") return this.literal("");
    if (head === "Vec") {
      const ds = dicts ?? td?.instanceDicts;
      const elem = ds?.[0];
      const tname = elem !== null && typeof elem === "object" && "k" in elem && elem.k === "tdict" ? (elem.name ?? "?") : "?";
      return this.vec(tname, site, ds);
    }
    if (head === "InlineBuf") {
      const ds = dicts ?? td?.instanceDicts;
      const elem = ds?.[0];
      const tname = elem !== null && typeof elem === "object" && "k" in elem && elem.k === "tdict" ? (elem.name ?? "?") : "?";
      const capV = ds?.[1];
      const cap = isInt(capV) ? Number(capV.v) : 0;
      return this.inlineBuf(tname, cap, site, ds);
    }
    if (head === "nul" || head === "T?" || (td?.name?.endsWith("?") ?? false) || (td?.name?.startsWith("T?<") ?? false)) return null;
    if (head === "handle" || head.startsWith("handle ") || (td?.name?.startsWith("handle ") ?? false) || (td?.name?.startsWith("handle<") ?? false)) return null;
    if (head === "gc(weak)" || head.startsWith("gc(weak)") || (td?.name?.startsWith("gc(weak)") ?? false)) return null;
    if (head === "arr" && td?.arrLen !== undefined && td.instanceDicts?.[0] !== undefined) {
      const elemTd = td.instanceDicts[0] as TypeDict;
      const n = Number(td.arrLen);
      const out: Value[] = [];
      for (let i = 0; i < n; i++) out.push(this.callStatic(elemTd, "default", [], site));
      return this.arr(out, { elemTy: this.dictSlotTy(elemTd), dicts: [td] });
    }
    if (head === "tup" && td?.instanceDicts !== undefined) {
      const items = td.instanceDicts.map((d) => this.callStatic(d as TypeDict, "default", [], site));
      return this.arr(items);
    }
    throw new TypeConfusion(`jrt：类型 ${td?.name ?? head} 未实现 Default.default() @${site}`);
  }

  /** P-31：内建类型 Clone.clone(self) 的深/浅拷贝实现（与 BASE_BUILTIN_INDEX.traitImpls 对齐；用户 impl Clone 优先走 methods 表） */
  private valClone(v: Value, site: string): Value {
    const d = this.unwrapArenaGuard(this.val(v, site), site);
    if (d === null || d === undefined || typeof d === "boolean" || typeof d === "number" || typeof d === "bigint") {
      return d;
    }
    if (typeof d === "object" && "k" in d) {
      switch (d.k) {
        case "int":
          return { ...d };
        case "char":
          return { ...d };
        case "str":
          if (d.sb.res !== null && !d.sb.res.live) throw new Violation("UAF", `字符串缓冲（分配于 ${d.sb.res.site}）已释放`, site);
          if (d.sb.res !== null) d.sb.res.rc++;
          return { k: "str", sb: d.sb, ...(d.lit === true ? { lit: true as const } : {}) };
        case "strbuf": {
          this.liveStringBuf(d, site);
          const copy = new Uint8Array(d.bytes);
          return {
            k: "strbuf",
            res: this.newRes("strbuf", "StringBuf", site),
            text: d.text,
            bytes: copy,
            cap: copy.length,
            isAscii: d.isAscii,
            viewSb: null,
          };
        }
        case "vec": {
          if (!d.buf.res.live) throw new Violation("UAF", `Vec 缓冲区（分配于 ${d.buf.res.site}）已释放`, site);
          const cells = d.buf.cells.map(
            (c, idx) => new Cell(this.nextId++, `${d.t}[${idx}]`, this.valClone(c.value, site), "alive", true, site),
          );
          const buf: Buf = { res: this.newRes("buf", `Vec<${d.t}>`, site), cells };
          const cloned: VecV = {
            k: "vec",
            t: d.t,
            buf,
            cap: Math.max(d.cap, cells.length),
            ...(d.dicts ? { dicts: d.dicts } : {}),
          };
          if (this.prof !== null) {
            const elemTy = this.dictSlotTy(cloned.dicts?.[0]);
            this.prof.onVecNew(
              cloned,
              buf,
              buf.res.id,
              cloned.cap,
              this.elemSizeFromDicts(cloned.dicts),
              cells.map((c) => this.splitValueBytes(c.value, elemTy)),
            );
          }
          return cloned;
        }
        case "inlinebuf": {
          if (!d.buf.res.live) throw new Violation("UAF", `InlineBuf 缓冲区（分配于 ${d.buf.res.site}）已释放`, site);
          const elemGc = this.resolveVecElemDesc(d);
          const elemTy = this.dictSlotTy(d.dicts?.[0]);
          const clonedCells: Cell[] = [];
          try {
            for (let idx = 0; idx < d.buf.cells.length; idx++) {
              const c = d.buf.cells[idx]!;
              const cv = this.valClone(c.value, site);
              const nc = new Cell(this.nextId++, `${d.t}[${idx}]`, cv, "alive", true, site, elemTy);
              nc.gcElemTypeIdx = elemGc.typeIdx;
              nc.gcElemTypeDicts = elemGc.typeDicts;
              clonedCells.push(nc);
            }
          } catch (err) {
            if (clonedCells.length > 0) this.dropDetachedCells(clonedCells, site, true, elemGc.typeIdx, elemGc.typeDicts);
            throw err;
          }
          const buf: Buf = { res: this.newRes("buf", `InlineBuf<${d.t}, ${d.cap}>`, site), cells: clonedCells };
          return {
            k: "inlinebuf",
            t: d.t,
            cap: d.cap,
            buf,
            ...(d.dicts ? { dicts: d.dicts } : {}),
          };
        }
        case "box": {
          if (!d.res.live) throw new Violation("UAF", `堆对象（分配于 ${d.res.site}）已释放`, site);
          const innerClone = this.valClone(d.cell.value, site);
          return this.box(d.res.type, innerClone, site);
        }
        case "res":
          return { k: "res", ok: d.ok, v: this.valClone(d.v, site) };
        case "enum": {
          const node = this.recvNode(d);
          const sel = node !== null ? this.selectDef(this.methods.get(node.head)?.get("clone"), node, { traitKey: "Clone" }) : null;
          if (sel !== null) {
            return sel.m.fn(...this.leadOf(sel.m, sel.env, undefined, sel.node), d);
          }
          return {
            k: "enum",
            t: d.t,
            v: d.v,
            p: d.p.map((x) => this.valClone(x, site)),
            ...(d.dicts ? { dicts: d.dicts } : {}),
          };
        }
        case "rec": {
          const node = this.recvNode(d);
          const sel = node !== null ? this.selectDef(this.methods.get(node.head)?.get("clone"), node, { traitKey: "Clone" }) : null;
          if (sel !== null) {
            return sel.m.fn(...this.leadOf(sel.m, sel.env, undefined, sel.node), d);
          }
          const f: Record<string, Value> = {};
          for (const [k, val] of Object.entries(d.f)) f[k] = this.valClone(val, site);
          return {
            k: "rec",
            t: d.t,
            f,
            res: null,
            mv: new Set(),
            ...(d.dicts ? { dicts: d.dicts } : {}),
          };
        }
        case "handle":
          if (d.own) throw new TypeConfusion(`jrt：主柄 handle(own) T 不支持 Clone.clone() @${site}`);
          return { ...d };
        case "arena_ptr":
          return { ...d };
        case "gc":
          return gcRetain(d, site);
        case "gc_weak":
          return { k: "gc_weak", entryIdx: d.entryIdx, gen: d.gen, domain: d.domain };
        case "arena":
          throw new TypeConfusion(`jrt：BumpArena 是 UniqueMove，不支持 Clone.clone() @${site}`);
        default:
          break;
      }
    }
    throw new TypeConfusion(`jrt：不支持对 ${describe(d)} 调用 Clone.clone() @${site}`);
  }

  /**
   * G-37 返工 R1 / D283：按接收者规范宿主名求长度，在 `Runtime.builtin`（及直调 `arenaAt`）分派前唯一一次执行
   * `BUILTIN_PRECONDITIONS` 校验；仅当 `${host}.${name}` 登记了前置条件时才读取长度（无 `requires` 的方法零额外开销）。
   * 对无长度或长度口径未按 UTF-8 字节对齐的宿主（`String` / `str` / `literal`，见 D170）返回 `null`，
   * 若其登记了依赖 `self.len()` 的前置条件，由 `checkBuiltinPreconditions` 报内部错误失败关闭。
   */
  private builtinLenForPrecond(host: BuiltinPrecondHost, base: Value, site: string): bigint | null {
    switch (host) {
      case BUILTIN_PRECOND_HOST.BumpArena:
      case BUILTIN_PRECOND_HOST.ArenaRef:
      case BUILTIN_PRECOND_HOST.ArenaMutRef:
      case BUILTIN_PRECOND_HOST.f32:
      case BUILTIN_PRECOND_HOST.f64:
        return null;
      case BUILTIN_PRECOND_HOST.String:
      case BUILTIN_PRECOND_HOST.str:
      case BUILTIN_PRECOND_HOST.literal:
        return BigInt(this.textBytes(base, site).length);
      case BUILTIN_PRECOND_HOST.StringBuf:
        if (isStringBuf(base)) {
          this.liveStringBuf(base, site);
          return BigInt(base.bytes.length);
        }
        return null;
      case BUILTIN_PRECOND_HOST.char:
        return isChar(base) ? BigInt(charUtf8Len(base.c)) : null;
      case BUILTIN_PRECOND_HOST.ArenaSlice:
      case BUILTIN_PRECOND_HOST.ArenaMutSlice:
      case BUILTIN_PRECOND_HOST.ArenaStr:
        if (base === null) return 0n;
        return isArenaPtr(base) ? BigInt(base.len) : 0n;
      case BUILTIN_PRECOND_HOST.Vec:
        if (base !== null && typeof base === "object" && "k" in base && base.k === "vec") {
          if (!base.buf.res.live) throw new Violation("UAF", `Vec 缓冲区（分配于 ${base.buf.res.site}）已释放`, site);
          return BigInt(base.buf.cells.length);
        }
        return null;
      case BUILTIN_PRECOND_HOST.SlotBuf:
        if (base !== null && typeof base === "object" && "k" in base && base.k === "slotbuf") {
          if (!base.res.live) throw new Violation("UAF", `SlotBuf 缓冲区（分配于 ${base.res.site}）已释放`, site);
          let occ = 0n;
          for (const c of base.cells) if (c !== null) occ++;
          return occ;
        }
        return null;
      case BUILTIN_PRECOND_HOST.InlineBuf:
        if (base !== null && typeof base === "object" && "k" in base && base.k === "inlinebuf") {
          if (!base.buf.res.live) throw new Violation("UAF", `InlineBuf 缓冲区（分配于 ${base.buf.res.site}）已释放`, site);
          return BigInt(base.buf.cells.length);
        }
        return null;
      case BUILTIN_PRECOND_HOST.Slice:
      case BUILTIN_PRECOND_HOST.MutSlice:
        if (isView(base) && base.sb === null) {
          return BigInt(this.viewCells(base, site).length);
        }
        return null;
      case BUILTIN_PRECOND_HOST.Array:
        if (base !== null && typeof base === "object" && "k" in base && base.k === "rec" && base.t === "[]") {
          return BigInt(Object.keys(base.f).length);
        }
        return null;
    }
  }

  private builtinCapForPrecond(host: BuiltinPrecondHost, base: Value, site: string): bigint | null {
    if (host === BUILTIN_PRECOND_HOST.SlotBuf && base !== null && typeof base === "object" && "k" in base && base.k === "slotbuf") {
      if (!base.res.live) throw new Violation("UAF", `SlotBuf 缓冲区（分配于 ${base.res.site}）已释放`, site);
      return BigInt(base.cap);
    }
    if (host === BUILTIN_PRECOND_HOST.InlineBuf && base !== null && typeof base === "object" && "k" in base && base.k === "inlinebuf") {
      if (!base.buf.res.live) throw new Violation("UAF", `InlineBuf 缓冲区（分配于 ${base.buf.res.site}）已释放`, site);
      return BigInt(base.cap);
    }
    return null;
  }

  private checkInstanceBuiltinPrecond(
    hostOverride: BuiltinPrecondHost | undefined,
    base: Value,
    name: string,
    args: readonly Value[],
    site: string,
    scalarHint?: string,
  ): void {
    const host = hostOverride ?? builtinHostOf(base, scalarHint);
    if (host === null) return;
    if (BUILTIN_PRECONDITIONS[`${host}.${name}`] === undefined) return;
    const selfLen = this.builtinLenForPrecond(host, base, site);
    const selfCap = this.builtinCapForPrecond(host, base, site);
    checkBuiltinPreconditions(
      host,
      name,
      args,
      selfLen,
      (v, s) => this.val(v, s),
      site,
      (arg, s) => this.dropValue(arg, s),
      this.prof !== null ? () => this.prof!.onBoundsCheck() : undefined,
      (v, s) => {
        const d = this.deref(v, s);
        if (!isView(d) || d.sb !== null) {
          throw new TypeConfusion(`jrt：${host}.${name} 期望 []u8 切片，得到 ${describe(d)} @${s}`);
        }
        return BigInt(this.viewCells(d, s).length);
      },
      selfCap,
    );
  }

  private builtin(
    recv: Value,
    base: Value,
    name: string,
    args: readonly Value[],
    site: string,
    scalarHint?: string,
    internalClone = false,
  ): Value {
    const a0 = args[0];
    this.checkInstanceBuiltinPrecond(undefined, base, name, args, site, scalarHint);
    // BumpArena 闭集内建方法分派（FC-1 / FC-13：未知方法直接 TypeConfusion，不落兜底）
    if (isBumpArena(base)) {
      switch (name) {
        case "alloc_str":
          return arenaAllocStr(this.arenaHost, recv, a0, site);
        case "alloc_slice":
          return arenaAllocSlice(this.arenaHost, recv, a0, false, site);
        case "alloc_slice_mut":
          return arenaAllocSlice(this.arenaHost, recv, a0, true, site);
        case "alloc_slice_fill":
          return arenaAllocSliceFill(this.arenaHost, recv, a0, args[1], site);
        case "empty_slice":
          return arenaEmptySlice(this.arenaHost, recv, site);
        default:
          throw new TypeConfusion(`jrt：BumpArena 上没有方法 ${name} @${site}`);
      }
    }
    // Arena 胖指针闭集内建方法分派（FC-1 / FC-13）
    if (isArenaPtr(base)) {
      switch (name) {
        case "fmt_debug":
          if (args.length === 1) return this.fmtDebug(recv, a0, site);
          throw new TypeConfusion(`jrt：arena.fmt_debug 需要 1 个实参 @${site}`);
        case "len":
          return arenaPtrLen(this.arenaHost, recv, site);
        case "at":
          return arenaPtrAt(this.arenaHost, recv, a0, site);
        case "eq": {
          const rhs = this.unwrapArenaGuard(this.val(a0, site), site);
          if (!isArenaPtr(rhs) && rhs !== null) {
            throw new TypeConfusion(`jrt：跨族比较 ${describe(base)} == ${describe(rhs)} @${site}`);
          }
          return arenaPtrEq(this.atab, base, rhs);
        }
        case "clone":
          if (!internalClone) this.noteExplicitClone();
          return { ...base };
        case "get":
          return arenaAccess(
            this.arenaHost,
            base.sub === "obj" ? "borrow_read_obj" : "borrow_read_slice",
            "default_err",
            recv,
            {},
            site,
          );
        case "get_opt":
          return arenaAccess(
            this.arenaHost,
            base.sub === "obj" ? "read_copy" : "borrow_read_slice",
            "default_opt",
            recv,
            {},
            site,
          );
        case "get_mut":
          return arenaAccess(
            this.arenaHost,
            base.sub === "obj" ? "borrow_mut_obj" : "borrow_mut_slice",
            "default_err",
            recv,
            {},
            site,
          );
        case "set":
          return arenaAccess(this.arenaHost, "write_single", "default_err", recv, { rhs: a0 }, site);
        default:
          throw new TypeConfusion(`jrt：arena 胖指针上没有内建方法 ${name} @${site}`);
      }
    }
    // 句柄方法按值种类分派：HandleV，或空弱柄（`null`）上的观测方法（`eq` 走下面的通用判等）
    if (HANDLE_METHODS.has(name) && (isHandleV(base) || (base === null && name !== "weak"))) {
      return this.handleBuiltin(recv, base, name, args, site);
    }
    // 句柄值上只有句柄方法闭集与通用方法（`eq` 判等、可空主柄的 `take`、弱柄的 `clone` P-31 #12A）合法；其余方法名落进通用内建只会得到“未定义的方法”，
    // 直接按类型混淆失败关闭（台账 D120 ①，设计卡 FC-6 “不允许落进通用 builtin 兜底”）
    if (isHandleV(base) && name !== "eq" && name !== "take" && name !== "fmt_debug" && !(name === "clone" && !base.own)) {
      throw new TypeConfusion(`jrt：句柄值上没有方法 ${name} @${site}`);
    }
    // 托管堆弱引用闭集分派（next/03 §5.2；FC-7）：GcWeakV 或空弱引用 null 的 upgrade / is_alive
    if (isGcWeak(base) || (base === null && (name === "upgrade" || name === "is_alive"))) {
      switch (name) {
        case "fmt_debug":
          if (args.length === 1) return this.fmtDebug(recv, a0, site);
          throw new TypeConfusion(`jrt：gc(weak).fmt_debug 需要 1 个实参 @${site}`);
        case "upgrade":
          if (args.length !== 0) throw new TypeConfusion(`jrt：gc(weak).upgrade 不接受实参 @${site}`);
          return gcWeakUpgrade(base, this.gcDomain, site);
        case "is_alive":
          if (args.length !== 0) throw new TypeConfusion(`jrt：gc(weak).is_alive 不接受实参 @${site}`);
          return gcWeakIsAlive(base, this.gcDomain, site);
        case "eq":
          if (args.length !== 1) throw new TypeConfusion(`jrt：gc(weak).eq 需要 1 个实参 @${site}`);
          return this.eq(recv, a0, site);
        case "clone":
          if (args.length !== 0) throw new TypeConfusion(`jrt：gc(weak).clone 不接受实参 @${site}`);
          if (!internalClone) this.noteExplicitClone();
          return base === null ? null : { k: "gc_weak", entryIdx: base.entryIdx, gen: base.gen, domain: base.domain };
        default:
          throw new TypeConfusion(`jrt：gc(weak) 上没有内建方法 ${name} @${site}`);
      }
    }
    // Eq.eq / Ord.cmp / Hash.hash / Clone.clone 内建与合成方法分派（next/01 §1.2，P-31）
    if (name === "eq" && args.length === 1) {
      return this.eq(recv, a0, site);
    }
    if (name === "cmp" && args.length === 1) {
      return this.enumv("Ordering", this.valCmp(recv, a0, site), []);
    }
    if (name === "hash" && args.length === 0) {
      return this.int(this.valHash(recv, site), "u32");
    }
    if (name === "clone" && args.length === 0) {
      const cloned = this.valClone(recv, site);
      if (!internalClone) this.noteExplicitClone();
      return cloned;
    }
    // P-06 v2.2：StringBuf 实例方法与 FmtWrite/Display/Debug 统一分派
    if (isStringBuf(base)) {
      switch (name) {
        case "len":
          return this.int(BigInt(this.liveStringBuf(base, site).bytes.length), "isize");
        case "cap":
          return this.int(BigInt(this.liveStringBuf(base, site).cap), "isize");
        case "is_empty":
          return this.liveStringBuf(base, site).bytes.length === 0;
        case "as_str":
          return this.stringBufAsStr(base, site);
        case "as_bytes": {
          this.liveStringBuf(base, site);
          const cells = Array.from(base.bytes, (b, idx) => new Cell(this.nextId++, `sb[${idx}]`, this.int(BigInt(b), "u8"), "alive", false, site));
          const u8Dicts = [this.dictOfType("u8", site)];
          return { k: "view", sb: null, buf: { res: base.res, cells }, cells, lo: 0, hi: cells.length, dicts: u8Dicts };
        }
        case "byte_at": {
          this.liveStringBuf(base, site);
          const iv = this.val(a0, site);
          if (!isInt(iv)) throw new TypeConfusion(`jrt：StringBuf.byte_at 期望整数，得到 ${describe(iv)} @${site}`);
          return this.int(BigInt(base.bytes[Number(iv.v)]!), "u8");
        }
        case "is_char_boundary": {
          this.liveStringBuf(base, site);
          const iv = this.val(a0, site);
          if (!isInt(iv)) throw new TypeConfusion(`jrt：StringBuf.is_char_boundary 期望整数，得到 ${describe(iv)} @${site}`);
          if (iv.v < 0n || iv.v > BigInt(base.bytes.length)) return false;
          return isUtf8CharBoundary(base.bytes, Number(iv.v));
        }
        case "shrink_to_fit": {
          if (isLoc(recv)) this.writeGate(recv, "write", site);
          this.liveStringBuf(base, site);
          this.invalidateStringBufViews(base, site);
          base.cap = base.bytes.length;
          return undefined;
        }
        case "reserve": {
          const add = Number(checkBuiltinSize(this.val(a0, site), "StringBuf.reserve", site, { maxCap: BigInt(BUILTIN_ALLOC_CAP), baseLen: BigInt(base.bytes.length) }));
          if (isLoc(recv)) this.writeGate(recv, "write", site);
          this.liveStringBuf(base, site);
          this.invalidateStringBufViews(base, site);
          this.stringBufGrowTo(base, base.bytes.length + add, site);
          return undefined;
        }
        case "push_str": {
          const addBytes = this.textBytes(a0, site);
          const addText = this.text(a0, site);
          this.stringBufPushBytes(recv, base, addBytes, addText, site);
          return undefined;
        }
        case "push_char": {
          const cv = this.val(a0, site);
          if (!isChar(cv)) throw new TypeConfusion(`jrt：StringBuf.push_char 期望 char，得到 ${describe(cv)} @${site}`);
          this.stringBufPushBytes(recv, base, utf8Encode(cv.c), cv.c, site);
          return undefined;
        }
        case "clear": {
          if (isLoc(recv)) this.writeGate(recv, "write", site);
          this.liveStringBuf(base, site);
          this.invalidateStringBufViews(base, site);
          base.bytes = new Uint8Array(0);
          base.text = "";
          base.isAscii = true;
          return undefined;
        }
        case "truncate": {
          const nv = this.val(a0, site);
          const nBig = isInt(nv) ? nv.v : typeof nv === "bigint" ? nv : null;
          if (nBig === null) throw new TypeConfusion(`jrt：StringBuf.truncate 期望整数，得到 ${describe(nv)} @${site}`);
          if (nBig < 0n) throw new Fault("BAD_LENGTH", `StringBuf.truncate 收到负长度 ${nBig}`, site);
          if (isLoc(recv)) this.writeGate(recv, "write", site);
          this.liveStringBuf(base, site);
          this.invalidateStringBufViews(base, site);
          const n = Number(nBig);
          if (n >= base.bytes.length) return this.ok(undefined);
          if (n === 0) {
            base.bytes = new Uint8Array(0);
            base.text = "";
            base.isAscii = true;
            return this.ok(undefined);
          }
          if (!isUtf8CharBoundary(base.bytes, n)) {
            return this.err(this.enumv("StrError", "InvalidUtf8Boundary", []));
          }
          const sliced = base.bytes.slice(0, n);
          const decoded = decodeUtf8Strict(sliced);
          if (decoded === null) return this.err(this.enumv("StrError", "InvalidUtf8Boundary", []));
          base.bytes = sliced;
          base.text = decoded;
          // 规范 02 §3：非空截断单调保持 isAscii，不重扫
          return this.ok(undefined);
        }
        case "into_string":
          return this.stringBufIntoString(recv, site);
        case "write_str": {
          const addBytes = this.textBytes(a0, site);
          const addText = this.text(a0, site);
          this.stringBufPushBytes(recv, base, addBytes, addText, site);
          return this.ok(undefined);
        }
        case "write_char": {
          const cv = this.val(a0, site);
          if (!isChar(cv)) throw new TypeConfusion(`jrt：StringBuf.write_char 期望 char，得到 ${describe(cv)} @${site}`);
          this.stringBufPushBytes(recv, base, utf8Encode(cv.c), cv.c, site);
          return this.ok(undefined);
        }
        case "to_string":
          return this.string(this.liveStringBuf(base, site).text, site);
        case "fmt_display":
          return this.fmtDisplay(recv, a0, site);
        case "fmt_debug":
          return this.fmtDebug(recv, a0, site);
      }
    }
    if (name === "fmt_display" && args.length === 1) {
      return this.fmtDisplay(recv, a0, site, scalarHint);
    }
    if (name === "fmt_debug" && args.length === 1) {
      return this.fmtDebug(recv, a0, site);
    }
    if (name === "write_char" && args.length === 1) {
      return this.fmtWriteChar(recv, a0, site);
    }
    // dyn / heap dyn 的 .dyn_type_id(self) -> u64（next/01 §2.3）
    if (name === "dyn_type_id" && args.length === 0) {
      const tn = this.valueTypeName(base, site);
      return this.int(tn !== null ? this.typeId(tn) : 0n, "u64");
    }
    // T?.take(mut self) -> T?
    if (name === "take" && args.length === 0 && isLoc(recv)) {
      const cur = this.lread(recv, site);
      if (cur === null || (typeof cur !== "object" || !("k" in cur) || (cur.k !== "vec" && cur.k !== "view"))) {
        // S1.6：取出不是覆写，旧值所有权交给调用方，不跑覆写三步的析构（core/02 §3.4 第 8 条）
        return this.memTake(recv, site);
      }
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "rec" && (base.t === "Range" || base.t === "RangeInclusive")) {
      const s = base.f.start;
      const e = base.f.end;
      if (name === "is_empty") {
        return base.t === "Range" ? !this.ltVal(s, e, site) : this.ltVal(e, s, site);
      }
      if (name === "contains") {
        const x = this.val(a0, site);
        return base.t === "Range"
          ? !this.ltVal(x, s, site) && this.ltVal(x, e, site)
          : !this.ltVal(x, s, site) && !this.ltVal(e, x, site);
      }
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "slotbuf") {
      if (!base.res.live) throw new Violation("UAF", `SlotBuf 缓冲区（分配于 ${base.res.site}）已释放`, site);
      switch (name) {
        case "len": {
          let n = 0;
          for (const c of base.cells) if (c !== null) n++;
          return this.int(BigInt(n), "isize");
        }
        case "cap":
          return this.int(BigInt(base.cap), "isize");
        case "is_occupied": {
          const i = this.val(a0, site);
          if (this.prof !== null) this.prof.onBoundsCheck();
          if (!isInt(i) || i.v < 0n || i.v >= BigInt(base.cap)) return false;
          const idxNum = Number(i.v);
          if (this.prof !== null) this.prof.onSlotBufProbe(base, idxNum);
          return base.cells[idxNum] !== null;
        }
        case "put":
          return this.slotPut(recv, base, a0, site);
        case "take":
          return this.slotTake(recv, base, a0, site);
        case "set":
          return this.slotSet(recv, base, a0, args[1], site);
        case "swap_slots":
          this.slotSwapSlots(recv, base, a0, args[1], site);
          return undefined;
        case "clear":
          this.slotClear(recv, base, site);
          return undefined;
      }
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "inlinebuf") {
      if (!base.buf.res.live) throw new Violation("UAF", `InlineBuf 缓冲区（分配于 ${base.buf.res.site}）已释放`, site);
      switch (name) {
        case "len":
          return this.int(this.len(recv, site), "isize");
        case "cap":
          return this.int(BigInt(base.cap), "isize");
        case "is_empty":
          return this.len(recv, site) === 0n;
        case "is_full":
          return this.len(recv, site) === BigInt(base.cap);
        case "push":
          this.pushInlineBuf(recv, a0, site);
          return undefined;
        case "try_push":
          return this.tryPushInlineBuf(recv, a0, site);
        case "pop":
          return this.popInlineBuf(recv, site);
        case "clear":
          this.clearInlineBuf(recv, site);
          return undefined;
        case "truncate":
          this.truncateInlineBuf(recv, a0, site);
          return undefined;
        case "insert":
          this.insertInlineBuf(recv, a0, args[1], site);
          return undefined;
        case "try_insert":
          return this.tryInsertInlineBuf(recv, a0, args[1], site);
        case "remove":
          return this.removeInlineBuf(recv, a0, site);
        case "swap":
          this.swapInlineBuf(recv, base, a0, args[1], site);
          return undefined;
        case "as_slice":
          return this.asSlice(recv, site, false);
        case "as_mut_slice":
          return this.asSlice(recv, site, true);
        case "get":
        case "get_opt": {
          const i = this.val(a0, site);
          const n = this.len(recv, site);
          const inRange = isInt(i) && i.v >= 0n && i.v < n;
          if (!inRange && this.prof !== null) this.prof.onBoundsCheck();
          const got = inRange && isInt(i) ? this.use(this.elemLoc(base, i.v, site), site) : null;
          if (name === "get_opt") return got;
          return inRange ? this.ok(got) : this.err(this.enumv("BoundsError", "OutOfBounds", []));
        }
      }
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "vec") {
      switch (name) {
        case "push":
          this.push(recv, a0, site);
          return undefined;
        case "pop":
          return this.pop(recv, site);
        case "len":
          return this.int(this.len(recv, site), "i64");
        case "cap":
          return this.int(BigInt(Math.max(base.cap, Number(this.len(recv, site)))), "i64");
        case "is_empty":
          return this.len(recv, site) === 0n;
        case "clear":
          this.clearVec(recv, site);
          return undefined;
        case "reserve":
          this.reserveVec(recv, a0, site);
          return undefined;
        case "truncate":
          this.truncateVec(recv, a0, site);
          return undefined;
        case "insert":
          this.insertVec(recv, a0, args[1], site);
          return undefined;
        case "remove":
          return this.removeVec(recv, a0, site);
        case "as_slice":
          return this.asSlice(recv, site, false);
        case "as_mut_slice":
          return this.asSlice(recv, site, true);
        case "swap":
          this.swapVec(recv, base, a0, args[1], site);
          return undefined;
        case "extend_from_slice":
          this.extendVecFromSlice(recv, a0, site);
          return undefined;
        case "first": {
          const n = this.len(recv, site);
          return n > 0n ? this.use(this.elemLoc(base, 0n, site), site) : null;
        }
        case "last": {
          const n = this.len(recv, site);
          return n > 0n ? this.use(this.elemLoc(base, n - 1n, site), site) : null;
        }
        case "slice": {
          const i = this.val(a0, site);
          const len = this.val(args[1], site);
          const n = this.len(recv, site);
          if (this.prof !== null) this.prof.onBoundsCheck();
          if (!isInt(i) || !isInt(len) || i.v < 0n || len.v < 0n || i.v + len.v > n) {
            return this.err(this.enumv("BoundsError", "OutOfBounds", []));
          }
          return this.ok(this.subSlice(this.asSlice(recv, site), i.v, i.v + len.v, site));
        }
        case "at":
        case "get":
        case "get_opt": {
          const i = this.val(a0, site);
          const n = this.len(recv, site);
          const inRange = isInt(i) && i.v >= 0n && i.v < n;
          if (!inRange && this.prof !== null) this.prof.onBoundsCheck();
          const got = inRange && isInt(i) ? this.use(this.elemLoc(base, i.v, site), site) : null;
          if (name === "get_opt") return got;
          return inRange ? this.ok(got) : this.err(this.enumv("BoundsError", "OutOfBounds", []));
        }
      }
    }
    if (isText(base)) {
      switch (name) {
        case "len":
        case "byte_len":
          return this.int(BigInt(this.textBytes(base, site).length), "isize");
        case "is_empty":
          return this.textBytes(base, site).length === 0;
        case "as_str":
          return this.asStr(base, site);
        case "as_bytes": {
          const w = this.asStr(base, site);
          const bytes = this.textBytes(base, site);
          const cells: Cell[] = Array.from(
            bytes,
            (b, idx) => new Cell(this.nextId++, `str_bytes[${idx}]`, this.int(BigInt(b), "u8"), "alive", false, site, "u8"),
          );
          const u8Dicts = [this.dictOfType("u8", site)];
          if (w.arenaChunk !== undefined) {
            return { k: "view", sb: null, buf: null, cells, lo: 0, hi: cells.length, arenaChunk: w.arenaChunk, dicts: u8Dicts };
          }
          const res: Res =
            w.sb !== null && w.sb.res !== null
              ? w.sb.res
              : new Res(0, "strbuf", "literal", site);
          return { k: "view", sb: null, buf: { res, cells }, cells, lo: 0, hi: cells.length, dicts: u8Dicts };
        }
        case "byte_at": {
          const bytes = this.textBytes(base, site);
          const iv = this.val(a0, site);
          if (!isInt(iv)) throw new TypeConfusion(`jrt：byte_at 下标期望整数，得到 ${describe(iv)} @${site}`);
          return this.int(BigInt(bytes[Number(iv.v)]!), "u8");
        }
        case "is_char_boundary": {
          const bytes = this.textBytes(base, site);
          const iv = this.val(a0, site);
          if (!isInt(iv)) throw new TypeConfusion(`jrt：is_char_boundary 下标期望整数，得到 ${describe(iv)} @${site}`);
          if (iv.v < 0n || iv.v > BigInt(bytes.length)) return false;
          return isUtf8CharBoundary(bytes, Number(iv.v));
        }
        case "to_string":
          return this.string(this.text(base, site), site);
        case "get_literal":
          return this.dynamicLiteralPool ? this.literal(this.text(base, site)) : null;
        case "create_literal": {
          if (!this.dynamicLiteralPool) {
            return this.err(this.enumv("StrError", "DynamicLiteralPoolDisabled", []));
          }
          return this.ok(this.literal(this.text(base, site)));
        }
        case "push_str":
          this.pushStr(isLoc(recv) ? recv : this.tmp(recv, site), a0, site);
          return undefined;
        case "push_char": {
          const ch = this.val(a0, site);
          const cStr = isChar(ch) ? ch.c : "";
          this.pushStr(isLoc(recv) ? recv : this.tmp(recv, site), this.literal(cStr), site);
          return undefined;
        }
        case "clear":
          this.clearStr(isLoc(recv) ? recv : this.tmp(recv, site), site);
          return undefined;
        case "reserve":
          return undefined;
        case "contains":
          return findBytes(this.textBytes(base, site), this.textBytes(a0, site)) >= 0;
        case "starts_with":
          return startsWithBytes(this.textBytes(base, site), this.textBytes(a0, site));
        case "ends_with":
          return endsWithBytes(this.textBytes(base, site), this.textBytes(a0, site));
        case "find": {
          const idx = findBytes(this.textBytes(base, site), this.textBytes(a0, site));
          return idx < 0 ? null : this.int(BigInt(idx), "isize");
        }
        case "trim": {
          // 按 P-36 附录 D / BI1 §4.3 仅剥离首尾 ASCII 空白 0x09..=0x0D 与 0x20（含 0x0B），并保持原缓冲与 arenaChunk 追踪
          const w = this.asStr(base, site);
          const bytes = this.textBytes(base, site);
          let start = 0;
          let end = bytes.length;
          while (start < end && isTrimAsciiWhitespace(bytes[start]!)) start++;
          while (end > start && isTrimAsciiWhitespace(bytes[end - 1]!)) end--;
          return {
            k: "view",
            sb: w.sb,
            buf: null,
            cells: [],
            lo: w.lo + start,
            hi: w.lo + end,
            ...(w.arenaChunk !== undefined ? { arenaChunk: w.arenaChunk } : {}),
          };
        }
        case "trim_start": {
          const w = this.asStr(base, site);
          const bytes = this.textBytes(base, site);
          let start = 0;
          while (start < bytes.length && isTrimAsciiWhitespace(bytes[start]!)) start++;
          return {
            k: "view",
            sb: w.sb,
            buf: null,
            cells: [],
            lo: w.lo + start,
            hi: w.lo + bytes.length,
            ...(w.arenaChunk !== undefined ? { arenaChunk: w.arenaChunk } : {}),
          };
        }
        case "trim_end": {
          const w = this.asStr(base, site);
          const bytes = this.textBytes(base, site);
          let end = bytes.length;
          while (end > 0 && isTrimAsciiWhitespace(bytes[end - 1]!)) end--;
          return {
            k: "view",
            sb: w.sb,
            buf: null,
            cells: [],
            lo: w.lo,
            hi: w.lo + end,
            ...(w.arenaChunk !== undefined ? { arenaChunk: w.arenaChunk } : {}),
          };
        }
        case "to_uppercase":
          return this.string(this.text(base, site).toUpperCase(), site);
        case "to_lowercase":
          return this.string(this.text(base, site).toLowerCase(), site);
        case "repeat": {
          const n = this.val(a0, site);
          const count = isInt(n) && n.v > 0n ? Number(n.v) : 0;
          return this.string(this.text(base, site).repeat(count), site);
        }
        case "replace":
          return this.string(this.text(base, site).replaceAll(this.text(a0, site), this.text(args[1], site)), site);
        case "slice":
        case "sub_string": {
          const i = this.val(a0, site);
          const n = this.val(args[1], site);
          const bytes = this.textBytes(base, site);
          if (this.prof !== null) this.prof.onBoundsCheck();
          if (!isInt(i) || !isInt(n) || i.v < 0n || n.v < 0n || i.v + n.v > BigInt(bytes.length)) {
            return this.err(this.enumv("StrError", "OutOfBounds", []));
          }
          const lo = Number(i.v);
          const hi = Number(i.v + n.v);
          if (!isUtf8CharBoundary(bytes, lo) || !isUtf8CharBoundary(bytes, hi)) {
            return this.err(this.enumv("StrError", "InvalidUtf8Boundary", []));
          }
          if (name === "sub_string") {
            const sub = decodeUtf8Strict(bytes.subarray(lo, hi));
            if (sub === null) throw new Error(`jrt 内部错误：sub_string 字节区间 [${lo}, ${hi}) 含非法 UTF-8 @${site}`);
            return this.ok(this.string(sub, site));
          }
          const w = this.asStr(base, site);
          return this.ok({
            k: "view",
            sb: w.sb,
            buf: null,
            cells: [],
            lo: w.lo + lo,
            hi: w.lo + hi,
            ...(w.arenaChunk !== undefined ? { arenaChunk: w.arenaChunk } : {}),
          });
        }
      }
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "view" && base.sb === null) {
      if (name === "len") return this.int(this.len(base, site), "i64");
      if (name === "is_empty") return this.len(base, site) === 0n;
      if (name === "first") {
        const cs = this.viewCells(base, site);
        return cs.length > 0 ? this.use({ k: "loc", cell: cs[0]!, gen: cs[0]!.gen, path: [] }, site) : null;
      }
      if (name === "last") {
        const cs = this.viewCells(base, site);
        return cs.length > 0 ? this.use({ k: "loc", cell: cs[cs.length - 1]!, gen: cs[cs.length - 1]!.gen, path: [] }, site) : null;
      }
      if (name === "get" || name === "at" || name === "get_opt") {
        const i = this.val(a0, site);
        const cs = this.viewCells(base, site);
        const inRange = isInt(i) && i.v >= 0n && i.v < BigInt(cs.length);
        if (!inRange && this.prof !== null) this.prof.onBoundsCheck();
        const got = inRange && isInt(i) ? this.use(this.elemLoc(base, i.v, site), site) : null;
        if (name === "get_opt") return got;
        return inRange ? this.ok(got) : this.err(this.enumv("BoundsError", "OutOfBounds", []));
      }
      if (name === "as_slice") {
        if (base.exclTag !== undefined) {
          this.checkExclAccess(base.exclTag.carrier, base.exclTag, "read", base.lo, base.hi, base.exclTag.wholeCarrier, site);
          const rTag = this.pushExclTag(base.exclTag.carrier, base.exclTag, "read", base.lo, base.hi, base.exclTag.wholeCarrier, site);
          return { ...base, mutable: false, exclTag: rTag };
        }
        return base.mutable === true ? { ...base, mutable: false } : base;
      }
      if (name === "slice") {
        const i = this.val(a0, site) as IntV;
        const len = this.val(args[1], site) as IntV;
        return this.subSlice(base, i.v, i.v + len.v, site, false);
      }
      if (name === "slice_mut") {
        const i = this.val(a0, site) as IntV;
        const len = this.val(args[1], site) as IntV;
        return this.subSlice(base, i.v, i.v + len.v, site, true);
      }
      if (name === "split_at_mut") {
        const mid = this.val(a0, site) as IntV;
        return this.splitAtMut(base, mid.v, site);
      }
      if (name === "swap") {
        this.swapSlice(recv, base, a0, args[1], site);
        return undefined;
      }
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "rec" && base.t === "[]") {
      const n = BigInt(Object.keys(base.f).length);
      if (name === "len") return this.int(n, "i64");
      if (name === "is_empty") return n === 0n;
      // P-25 VC-3 + P-38：`[N]T.as_slice()` 产出只读 `[]T`，`.as_mut_slice()` 产出独占可写 `mut []T`（双向回写）
      if (name === "as_slice") return this.demote(recv, site, false);
      if (name === "as_mut_slice") return this.demote(recv, site, true);
      if (name === "swap") {
        this.swapArray(recv, base, a0, args[1], site);
        return undefined;
      }
      if (name === "first") return n > 0n ? this.copy(base.f["0"]) : null;
      if (name === "last") return n > 0n ? this.copy(base.f[String(n - 1n)]) : null;
      if (name === "get" || name === "at" || name === "get_opt") {
        const i = this.val(a0, site);
        if (this.prof !== null) this.prof.onBoundsCheck();
        const inRange = isInt(i) && i.v >= 0n && i.v < n;
        if (inRange && isInt(i) && this.prof !== null) {
          const idxNum = Number(i.v);
          const hostObj = isLoc(recv) ? recv.cell : base;
          this.prof.onFixedArrayAccess(hostObj, idxNum, this.splitValueBytes(base.f[String(idxNum)], base.elemTy).slotStride || 8);
        }
        const got = inRange && isInt(i) ? this.copy(base.f[String(i.v)]) : null;
        if (name === "get_opt") return got;
        return inRange ? this.ok(got) : this.err(this.enumv("BoundsError", "OutOfBounds", []));
      }
    }
    if (typeof base === "number") {
      const isF32 = scalarHint === "f32";
      const nar = (x: number): number => (isF32 ? Math.fround(x) : x);
      const x = nar(base);
      // 设计卡 FC-7：浮点方法拒绝非 number 跨族实参（total_cmp 仅放行无位宽 w===null 字面量）
      const expectFlt = (v: Value, allowUntypedInt = false): number => {
        if (typeof v === "number") return nar(v);
        if (allowUntypedInt && isInt(v) && v.w === null) return nar(Number(v.v));
        throw new TypeConfusion(`jrt：浮点方法 ${name} 期望浮点，得到 ${describe(v)} @${site}`);
      };
      switch (name) {
        case "is_nan": return Number.isNaN(x);
        case "is_infinite": return !Number.isFinite(x) && !Number.isNaN(x);
        case "is_finite": return Number.isFinite(x);
        case "is_sign_positive": return !floatSignBit(x, isF32);
        case "is_sign_negative": return floatSignBit(x, isF32);
        case "abs": return nar(Math.abs(x));
        case "copysign": return floatCopysign(x, expectFlt(this.val(a0, site)), isF32);
        case "floor": return nar(Math.floor(x));
        case "ceil": return nar(Math.ceil(x));
        case "round": return floatRoundTiesToAway(x, isF32);
        case "round_ties_even": return floatRoundTiesToEven(x, isF32);
        case "mul_add": return ieeeFma(x, expectFlt(this.val(a0, site)), expectFlt(this.val(args[1], site)), isF32);
        case "trunc": return nar(Math.trunc(x));
        case "fract": return nar(x - Math.trunc(x));
        case "sqrt": return nar(Math.sqrt(x));
        case "cbrt": return nar(Math.cbrt(x));
        case "hypot": return nar(Math.hypot(x, expectFlt(this.val(a0, site))));
        case "exp": return nar(Math.exp(x));
        case "exp2": return nar(Math.pow(2, x));
        case "ln": return nar(Math.log(x));
        case "log2": return nar(Math.log2(x));
        case "log10": return nar(Math.log10(x));
        case "powf": return nar(Math.pow(x, expectFlt(this.val(a0, site))));
        case "powi": {
          const nv = this.val(a0, site);
          if (!isInt(nv)) throw new TypeConfusion(`jrt：浮点方法 powi 期望整数，得到 ${describe(nv)} @${site}`);
          return nar(Math.pow(x, Number(nv.v)));
        }
        case "sin": return nar(Math.sin(x));
        case "cos": return nar(Math.cos(x));
        case "tan": return nar(Math.tan(x));
        case "asin": return nar(Math.asin(x));
        case "acos": return nar(Math.acos(x));
        case "atan": return nar(Math.atan(x));
        case "atan2": return nar(Math.atan2(x, expectFlt(this.val(a0, site))));
        case "min": return floatMinNum(x, expectFlt(this.val(a0, site)), isF32);
        case "max": return floatMaxNum(x, expectFlt(this.val(a0, site)), isF32);
        case "clamp": {
          const lo = expectFlt(this.val(a0, site));
          const hi = expectFlt(this.val(args[1], site));
          if (!(lo <= hi)) throw new Fault("CONTRACT_VIOLATION", "clamp min_val <= max_val violated", site);
          if (Number.isNaN(x)) return x;
          if (x < lo) return lo;
          if (x > hi) return hi;
          return x;
        }
        case "to_bits": {
          const buf = new ArrayBuffer(8);
          const dv = new DataView(buf);
          if (isF32) {
            dv.setFloat32(0, x, true);
            return this.int(BigInt(dv.getUint32(0, true)), "u32");
          }
          dv.setFloat64(0, x, true);
          return this.int(dv.getBigUint64(0, true), "u64");
        }
        case "to_le_bytes":
        case "to_be_bytes": {
          const le = name === "to_le_bytes";
          const byteLen = isF32 ? 4 : 8;
          const buf = new ArrayBuffer(byteLen);
          const dv = new DataView(buf);
          if (isF32) dv.setFloat32(0, x, le);
          else dv.setFloat64(0, x, le);
          const u8 = new Uint8Array(buf);
          return this.arr(Array.from(u8, (b) => this.int(BigInt(b), "u8")), { elemTy: "u8", elemDict: this.dictOfType("u8", site) });
        }
        case "total_cmp": {
          const b = expectFlt(this.val(a0, site), true);
          if (isF32) {
            const ka = floatTotalKey32(x);
            const kb = floatTotalKey32(b);
            return this.enumv("Ordering", ka < kb ? "Less" : ka > kb ? "Greater" : "Equal", []);
          }
          const ka = floatTotalKey64(x);
          const kb = floatTotalKey64(b);
          return this.enumv("Ordering", ka < kb ? "Less" : ka > kb ? "Greater" : "Equal", []);
        }
      }
    }
    if (isInt(base)) {
      const w = base.w ?? "i64";
      const { bits, signed } = bitsOf(w);
      const { min, max } = intRange(w);
      // 设计卡 FC-8：整数方法禁止非 IntV 静默兜底 0n
      const bVal = (): bigint => {
        const x = this.val(a0, site);
        if (!isInt(x)) throw new TypeConfusion(`jrt：整数方法 ${name} 期望整数，得到 ${describe(x)} @${site}`);
        return x.v;
      };
      switch (name) {
        case "abs":
          return this.int(this.fit(base.v < 0n ? -base.v : base.v, w, site), w);
        case "min": {
          const b = bVal();
          return this.int(base.v < b ? base.v : b, w);
        }
        case "max": {
          const b = bVal();
          return this.int(base.v > b ? base.v : b, w);
        }
        case "clamp": {
          const lo = bVal();
          const hiv = this.val(args[1], site);
          if (!isInt(hiv)) throw new TypeConfusion(`jrt：整数 clamp 期望整数，得到 ${describe(hiv)} @${site}`);
          const hi = hiv.v;
          if (lo > hi) throw new Fault("CONTRACT_VIOLATION", "clamp min > max", site);
          return this.int(base.v < lo ? lo : base.v > hi ? hi : base.v, w);
        }
        case "wrapping_add":
          return this.int(wrap(base.v + bVal(), w), w);
        case "wrapping_sub":
          return this.int(wrap(base.v - bVal(), w), w);
        case "wrapping_mul":
          return this.int(wrap(base.v * bVal(), w), w);
        case "wrapping_neg":
          return this.int(wrap(-base.v, w), w);
        case "wrapping_shl": {
          const s = bVal() & (bits - 1n);
          return this.int(wrap(base.v << s, w), w);
        }
        case "wrapping_shr": {
          const s = bVal() & (bits - 1n);
          const u = signed ? base.v : BigInt.asUintN(Number(bits), base.v);
          return this.int(wrap(u >> s, w), w);
        }
        case "saturating_add": {
          const s = base.v + bVal();
          return this.int(s < min ? min : s > max ? max : s, w);
        }
        case "saturating_sub": {
          const s = base.v - bVal();
          return this.int(s < min ? min : s > max ? max : s, w);
        }
        case "saturating_mul": {
          const s = base.v * bVal();
          return this.int(s < min ? min : s > max ? max : s, w);
        }
        case "checked_add": {
          const s = base.v + bVal();
          return s < min || s > max ? null : this.int(s, w);
        }
        case "checked_sub": {
          const s = base.v - bVal();
          return s < min || s > max ? null : this.int(s, w);
        }
        case "checked_mul": {
          const s = base.v * bVal();
          return s < min || s > max ? null : this.int(s, w);
        }
        case "checked_div": {
          const b = bVal();
          if (b === 0n) return null;
          const s = base.v / b;
          return s < min || s > max ? null : this.int(s, w);
        }
        case "checked_rem": {
          const b = bVal();
          if (b === 0n || (signed && base.v === min && b === -1n)) return null;
          return this.int(base.v % b, w);
        }
        case "checked_neg": {
          const s = -base.v;
          return s < min || s > max ? null : this.int(s, w);
        }
        case "checked_shl": {
          const n = bVal();
          if (n < 0n || n >= bits) return null;
          return this.int(wrap(base.v << n, w), w);
        }
        case "checked_shr": {
          const n = bVal();
          if (n < 0n || n >= bits) return null;
          const u = signed ? base.v : BigInt.asUintN(Number(bits), base.v);
          return this.int(wrap(u >> n, w), w);
        }
        case "count_ones": {
          let u = BigInt.asUintN(Number(bits), base.v);
          let c = 0n;
          while (u > 0n) { u &= u - 1n; c++; }
          return this.int(c, "isize");
        }
        case "count_zeros": {
          let u = BigInt.asUintN(Number(bits), base.v);
          let c = 0n;
          while (u > 0n) { u &= u - 1n; c++; }
          return this.int(bits - c, "isize");
        }
        case "leading_zeros": {
          const u = BigInt.asUintN(Number(bits), base.v);
          if (u === 0n) return this.int(bits, "isize");
          let c = 0n;
          for (let bit = bits - 1n; bit >= 0n; bit--) {
            if (((u >> bit) & 1n) !== 0n) break;
            c++;
          }
          return this.int(c, "isize");
        }
        case "trailing_zeros": {
          const u = BigInt.asUintN(Number(bits), base.v);
          if (u === 0n) return this.int(bits, "isize");
          let c = 0n;
          for (let bit = 0n; bit < bits; bit++) {
            if (((u >> bit) & 1n) !== 0n) break;
            c++;
          }
          return this.int(c, "isize");
        }
        case "leading_ones": {
          const u = BigInt.asUintN(Number(bits), base.v);
          let c = 0n;
          for (let bit = bits - 1n; bit >= 0n; bit--) {
            if (((u >> bit) & 1n) === 0n) break;
            c++;
          }
          return this.int(c, "isize");
        }
        case "trailing_ones": {
          const u = BigInt.asUintN(Number(bits), base.v);
          let c = 0n;
          for (let bit = 0n; bit < bits; bit++) {
            if (((u >> bit) & 1n) === 0n) break;
            c++;
          }
          return this.int(c, "isize");
        }
        case "rotate_left": {
          const shift = bVal() & (bits - 1n);
          const u = BigInt.asUintN(Number(bits), base.v);
          const rot = shift === 0n ? u : BigInt.asUintN(Number(bits), (u << shift) | (u >> (bits - shift)));
          return this.int(wrap(rot, w), w);
        }
        case "rotate_right": {
          const shift = bVal() & (bits - 1n);
          const u = BigInt.asUintN(Number(bits), base.v);
          const rot = shift === 0n ? u : BigInt.asUintN(Number(bits), (u >> shift) | (u << (bits - shift)));
          return this.int(wrap(rot, w), w);
        }
        case "checked_abs": {
          if (!signed) throw new TypeConfusion(`jrt：无符号整数 ${w} 不支持 checked_abs @${site}`);
          if (base.v === min) return null;
          return this.int(base.v < 0n ? -base.v : base.v, w);
        }
        case "wrapping_abs": {
          if (!signed) throw new TypeConfusion(`jrt：无符号整数 ${w} 不支持 wrapping_abs @${site}`);
          return this.int(wrap(base.v < 0n ? -base.v : base.v, w), w);
        }
        case "saturating_abs": {
          if (!signed) throw new TypeConfusion(`jrt：无符号整数 ${w} 不支持 saturating_abs @${site}`);
          if (base.v === min) return this.int(max, w);
          return this.int(base.v < 0n ? -base.v : base.v, w);
        }
        case "unsigned_abs": {
          if (!signed) throw new TypeConfusion(`jrt：无符号整数 ${w} 不支持 unsigned_abs @${site}`);
          const uw: IntTy =
            w === "i8" ? "u8" : w === "i16" ? "u16" : w === "i32" ? "u32" : w === "isize" ? "usize" : "u64";
          return this.int(base.v < 0n ? -base.v : base.v, uw);
        }
        case "widening_mul": {
          if (signed) throw new TypeConfusion(`jrt：有符号整数 ${w} 不支持 widening_mul @${site}`);
          const nBits = Number(bits);
          const p = BigInt.asUintN(nBits, base.v) * BigInt.asUintN(nBits, bVal());
          const lo = BigInt.asUintN(nBits, p);
          const hi = p >> bits;
          return this.arr([this.int(lo, w), this.int(hi, w)], { fieldTys: [w, w] });
        }
        case "carrying_add": {
          if (signed) throw new TypeConfusion(`jrt：有符号整数 ${w} 不支持 carrying_add @${site}`);
          const cv = this.val(args[1], site);
          if (typeof cv !== "boolean") throw new TypeConfusion(`jrt：carrying_add 期望 bool 进位，得到 ${describe(cv)} @${site}`);
          const nBits = Number(bits);
          const sum = BigInt.asUintN(nBits, base.v) + BigInt.asUintN(nBits, bVal()) + (cv ? 1n : 0n);
          const mask = (1n << bits) - 1n;
          return this.arr([this.int(sum & mask, w), sum > mask], { fieldTys: [w, "bool"] });
        }
        case "borrowing_sub": {
          if (signed) throw new TypeConfusion(`jrt：有符号整数 ${w} 不支持 borrowing_sub @${site}`);
          const bv = this.val(args[1], site);
          if (typeof bv !== "boolean") throw new TypeConfusion(`jrt：borrowing_sub 期望 bool 借位，得到 ${describe(bv)} @${site}`);
          const nBits = Number(bits);
          const diff = BigInt.asUintN(nBits, base.v) - BigInt.asUintN(nBits, bVal()) - (bv ? 1n : 0n);
          return this.arr([this.int(BigInt.asUintN(nBits, diff), w), diff < 0n], { fieldTys: [w, "bool"] });
        }
        case "reverse_bits": {
          const nBits = Number(bits);
          let u = BigInt.asUintN(nBits, base.v);
          let rev = 0n;
          for (let i = 0; i < nBits; i++) {
            rev = (rev << 1n) | (u & 1n);
            u >>= 1n;
          }
          return this.int(wrap(rev, w), w);
        }
        case "overflowing_add": {
          const s = base.v + bVal();
          return this.arr([this.int(wrap(s, w), w), s < min || s > max], { fieldTys: [w, "bool"] });
        }
        case "overflowing_sub": {
          const s = base.v - bVal();
          return this.arr([this.int(wrap(s, w), w), s < min || s > max], { fieldTys: [w, "bool"] });
        }
        case "overflowing_mul": {
          const s = base.v * bVal();
          return this.arr([this.int(wrap(s, w), w), s < min || s > max], { fieldTys: [w, "bool"] });
        }
        case "overflowing_neg": {
          const ov = signed ? base.v === min : base.v !== 0n;
          return this.arr([this.int(wrap(-base.v, w), w), ov], { fieldTys: [w, "bool"] });
        }
        case "overflowing_shl": {
          const n = bVal();
          const ov = n < 0n || n >= bits;
          const s = n & (bits - 1n);
          return this.arr([this.int(wrap(base.v << s, w), w), ov], { fieldTys: [w, "bool"] });
        }
        case "overflowing_shr": {
          const n = bVal();
          const ov = n < 0n || n >= bits;
          const s = n & (bits - 1n);
          const u = signed ? base.v : BigInt.asUintN(Number(bits), base.v);
          return this.arr([this.int(wrap(u >> s, w), w), ov], { fieldTys: [w, "bool"] });
        }
        case "overflowing_abs": {
          if (!signed) throw new TypeConfusion(`jrt：无符号整数 ${w} 不支持 overflowing_abs @${site}`);
          const ov = base.v === min;
          const abs = base.v < 0n ? -base.v : base.v;
          return this.arr([this.int(wrap(abs, w), w), ov], { fieldTys: [w, "bool"] });
        }
        case "is_power_of_two": {
          const u = BigInt.asUintN(Number(bits), base.v);
          return u > 0n && (u & (u - 1n)) === 0n;
        }
        case "next_power_of_two": {
          const u = BigInt.asUintN(Number(bits), base.v);
          if (u <= 1n) return this.int(1n, w);
          let p = 1n;
          while (p < u) p <<= 1n;
          if (p > max) throw new Fault("INTEGER_OVERFLOW", "next_power_of_two 溢出", site);
          return this.int(p, w);
        }
        case "to_le_bytes": {
          const byteLen = Number(bits) / 8;
          const u = BigInt.asUintN(Number(bits), base.v);
          const items: Value[] = [];
          for (let i = 0; i < byteLen; i++) {
            items.push(this.int((u >> BigInt(i * 8)) & 0xffn, "u8"));
          }
          return this.arr(items, { elemTy: "u8", elemDict: this.dictOfType("u8", site) });
        }
        case "to_be_bytes": {
          const byteLen = Number(bits) / 8;
          const u = BigInt.asUintN(Number(bits), base.v);
          const items: Value[] = [];
          for (let i = byteLen - 1; i >= 0; i--) {
            items.push(this.int((u >> BigInt(i * 8)) & 0xffn, "u8"));
          }
          return this.arr(items, { elemTy: "u8", elemDict: this.dictOfType("u8", site) });
        }
        case "swap_bytes": {
          const byteLen = Number(bits) / 8;
          const u = BigInt.asUintN(Number(bits), base.v);
          let swapped = 0n;
          for (let i = 0; i < byteLen; i++) {
            const b = (u >> BigInt(i * 8)) & 0xffn;
            swapped = (swapped << 8n) | b;
          }
          return this.int(wrap(swapped, w), w);
        }
      }
    }
    if (isChar(base)) {
      const cp = base.c.codePointAt(0) ?? 0;
      switch (name) {
        case "to_string":
          return this.string(base.c, site);
        case "len_utf8":
          return this.int(BigInt(charUtf8Len(base.c)), "isize");
        case "encode_utf8": {
          const enc = encodeCharUtf8(cp);
          for (let k = 0; k < enc.length; k++) {
            this.lwrite(this.elemLoc(a0, BigInt(k), site), this.int(BigInt(enc[k]!), "u8"), site);
          }
          return this.int(BigInt(enc.length), "isize");
        }
        case "is_ascii":
          return cp <= 0x7f;
        case "is_ascii_digit":
          return cp >= 0x30 && cp <= 0x39;
        case "is_ascii_alphabetic":
          return (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
        case "is_ascii_whitespace":
          return isCharAsciiWhitespace(cp);
      }
    }
    if (name === "to_string") {
      if (isInt(base)) return this.string(base.v.toString(), site);
      if (typeof base === "number") {
        const fd = this.extractFmtDesc(recv);
        const isF32 = scalarHint === "f32" || fd === "f32";
        return this.string(isF32 ? formatF32Shortest(base) : String(base), site);
      }
      if (typeof base === "boolean") return this.string(String(base), site);
      if (base !== null && typeof base === "object" && "k" in base && base.k === "enum" && this.errors.has(base.t)) {
        return this.displayToString(recv, site, scalarHint);
      }
      const dNode = this.recvNode(base);
      if (dNode !== null && this.selectMethodForNode(dNode, "fmt_display", { traitKey: "Display" }) !== null) {
        return this.displayToString(recv, site, scalarHint);
      }
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "enum" && base.t === "FaultCode") {
      if (name === "name" && args.length === 0) {
        const panicName = FAULT_CODE_NAME_MAP[base.v] ?? base.v;
        const pBytes = utf8Encode(panicName);
        return { k: "view", sb: { res: null, text: panicName, bytes: pBytes }, buf: null, cells: [], lo: 0, hi: pBytes.length };
      }
    }
    if (base !== null && typeof base === "object" && "k" in base && base.k === "enum" && this.errors.has(base.t)) {
      switch (name) {
        case "message": // impl 覆写在用户方法表先行命中；到这里即声明文案 / 兜底（core/04 §2 第 3 条）
        case "declared_message":
          return this.litStr(this.declaredText(base));
        case "format": {
          // 不可覆写：从外到内逐层 message() 以 ": " 连接（§2.4 第 4 条）
          const parts: string[] = [];
          let cur: Value = base;
          while (cur !== null && typeof cur === "object" && "k" in cur && cur.k === "enum" && this.errors.has(cur.t)) {
            parts.push(this.text(this.call(cur, "message", [], site), site));
            cur = this.errorParent(cur);
          }
          return this.string(parts.join(": "), site);
        }
        case "into_parent": {
          // 拆链唯一通道（§2.4 第 3 条）：消费外层错误，移出节点内 parent 并释放其余拥有字段；无 parent 得 null
          const outer = this.deref(this.take(recv, site), site);
          if (outer === null || typeof outer !== "object" || !("k" in outer) || outer.k !== "enum") {
            throw new TypeConfusion(`jrt：into_parent 期望错误值，得到 ${describe(outer)} @${site}`);
          }
          const rec = this.errorMeta(outer)?.rec;
          const pIdx = rec ? rec.indexOf("parent") : -1;
          for (let i = outer.p.length - 1; i >= 0; i--) {
            if (i !== pIdx) this.dropValue(outer.p[i], site);
          }
          const par = pIdx >= 0 ? (outer.p[pIdx] ?? null) : null;
          if (par !== null && typeof par === "object" && "k" in par && par.k === "enum") {
            return { ...par, anyError: true };
          }
          return par;
        }
        case "variant_name": {
          const vBytes = utf8Encode(base.v);
          return { k: "view", sb: { res: null, text: base.v, bytes: vBytes }, buf: null, cells: [], lo: 0, hi: vBytes.length };
        }
        case "error_code":
          return this.int(errorCode64(base.t, base.v, this.errorCodeNames.get(base.t)), "i64");
        case "to_any_error": {
          // E -> AnyError 消费接收者（own self，core/04 §2.3）并标记 AnyError 单所有权
          const outer = this.deref(this.take(recv, site), site);
          if (outer !== null && typeof outer === "object" && "k" in outer && outer.k === "enum") {
            return { ...outer, anyError: true };
          }
          return outer;
        }
      }
    }
    throw new TypeConfusion(`jrt：未定义的方法 ${describe(base)}.${name} @${site}`);
  }

  /** 变体元数据：未登记的类型返回 null（enum 不享错误合成方法） */
  private errorMeta(e: EnumV): ErrorVariantDesc | null {
    return this.errors.get(e.t)?.[e.v] ?? null;
  }

  /** 本层文案：声明文案，缺省为类型限定变体名（core/04 §2 第 3 条兜底） */
  private declaredText(e: EnumV): string {
    return this.errorMeta(e)?.msg ?? `${e.t}.${e.v}`;
  }

  /** parent 字段值：记录载荷中名为 parent 的位置项；无 parent 得 null（链尾） */
  private errorParent(e: EnumV): Value {
    const rec = this.errorMeta(e)?.rec;
    if (rec === null || rec === undefined) return null;
    const i = rec.indexOf("parent");
    return i >= 0 ? (e.p[i] ?? null) : null;
  }

  /** 字面量态 String：静态区缓冲，不分配（core/04 §2 第 3 条“不分配”） */
  private litStr(text: string): StrV {
    return { k: "str", sb: { res: null, text } };
  }

  // =========================================================================
  // R2：绑定、模式、转换、测试（R0 §2、§7、§10）
  // =========================================================================

  /** 绑定的位置：槽里存的是位置引用或单对象 ArenaGuardV（RF-6）则用它，否则为槽自身 */
  place(c: Cell, site: string): Loc {
    const v = this.read(c, site);
    if (isLoc(v)) return v;
    if (isArenaGuard(v) && v.view === null) return v.at;
    return this.loc(c, [], site);
  }

  /** 给绑定赋值：引用绑定经位置写，其余按覆写三步写槽 */
  store(c: Cell, v: Value, site: string): void {
    const cur = c.state === "alive" ? c.value : undefined;
    if (isLoc(cur)) this.lwrite(cur, v, site);
    else this.assign(c, v, site);
  }

  /** 值的动态存储类别（core/02 §1）：参考执行按运行时值归类 */
  storage(v: Value): "trivial" | "shared" | "unique" {
    if (v === null || v === undefined || typeof v !== "object") return "trivial";
    switch (v.k) {
      case "str":
        return v.sb.res === null ? "trivial" : "shared";
      case "gc":
        return "shared";
      case "box":
      case "vec":
      case "slotbuf":
      case "inlinebuf":
      case "strbuf":
      case "guard":
      case "arena":
      case "gc_guard":
        return "unique";
      case "hfn":
        return v.stackGuard === true || v.env.some((c) => c.owned) ? "unique" : "trivial";
      case "handle":
        return v.own ? "unique" : "trivial";
      case "rec": {
        if (v.res !== null) return "unique";
        return combine(Object.values(v.f).map((x) => this.storage(x)));
      }
      case "enum": {
        if (v.anyError === true || this.errorParent(v) !== null) return "unique";
        if (this.enumHooks.has(v.t)) return "unique";
        const c = combine(v.p.map((x) => this.storage(x)));
        if (this.errors.has(v.t) && c !== "trivial") return "unique";
        return c;
      }
      case "res":
        // 台账 D329：Result 存储类按载荷判定（已移出时不再持有资源，按 trivial）
        return v.mv === true ? "trivial" : this.storage(v.v);
      case "gc_weak":
      case "arena_ptr":
      case "view":
      case "loc":
      case "int":
      case "char":
      case "tdict":
        return "trivial";
      default:
        // FC-3：认不出的值种类不默认按 trivial
        return this.assertion(`storage 遇到未知值种类 ${describe(v)}`);
    }
  }

  /**
   * 模式载荷绑定（core/02 §4.1）：UniqueMove 载荷为借用（槽存位置引用，不拥有）；
   * TrivialCopy 复制、SharedValue 计数加一（拥有，出口析构）。consume = own 模式。
   * S2.3-2：若 `place` 是语句临时槽且值为 `ArenaGuardV`，移交所有权入绑定槽，避免 `rt.tend` 提前解锁 `KR`。
   */
  bindPayload(name: string, place: Loc, consume: boolean, site: string, ty: string | null = null): Cell {
    if (consume) return this.decl(name, this.take(place, site), true, site, ty);
    const v = this.lread(place, site);
    if (place.cell.stmtTemp && isArenaGuard(v)) {
      return this.decl(name, this.take(place, site), true, site, ty);
    }
    if (this.storage(v) === "unique") return this.decl(name, place, false, site, ty);
    return this.decl(name, this.copy(v, site), true, site, ty);
  }

  /**
   * 模式匹配：成功返回绑定列表（名字、位置、是否 own），失败返回 null。
   * Result 只接受 ok(p) / err(p)；some(p) 匹配非 null 的同一位置。
   */
  match(place: Value, pat: Pat, site: string): { name: string; place: Loc; own: boolean }[] | null {
    const root = isLoc(place) ? place : this.tmp(place, site);
    const out: { name: string; place: Loc; own: boolean }[] = [];
    return this.matchAt(root, pat, out, site) ? out : null;
  }

  private matchAt(p: Loc, pat: Pat, out: { name: string; place: Loc; own: boolean }[], site: string): boolean {
    const v = this.lread(p, site);
    switch (pat.k) {
      case "_":
        return true;
      case "bind":
        out.push({ name: pat.name, place: p, own: pat.own });
        return true;
      case "lit":
        return this.eq(v, pat.v, site);
      case "null":
        // C15：已失效的 arena 胖指针与 gc(weak) 按 null 匹配
        return (
          v === null ||
          (isArenaPtr(v) && !isArenaPtrLive(this.atab, v)) ||
          (isGcWeak(v) && !gcWeakIsAlive(v, this.gcDomain, site))
        );
      case "some":
        return (
          v !== null &&
          v !== undefined &&
          !(isArenaPtr(v) && !isArenaPtrLive(this.atab, v)) &&
          !(isGcWeak(v) && !gcWeakIsAlive(v, this.gcDomain, site)) &&
          this.matchAt(p, pat.p, out, site)
        );
      case "ok":
      case "err": {
        if (v === null || typeof v !== "object" || !("k" in v) || v.k !== "res") return false;
        if (v.ok !== (pat.k === "ok")) return false;
        return this.matchAt(this.resLoc(p, v, site), pat.p, out, site);
      }
      case "variant": {
        // Result 上只能用 ok(p) / err(p)（next/00 §5.1）；裸变体模式作用于 Result 是类型错误
        if (isRes(v)) throw new TypeConfusion(`jrt：变体模式 ${pat.v} 直接作用于 Result，应写 err(…) / ok(…) @${site}`);
        // FC-17 / FC-9：严禁对 ArenaPtrV 或 GcWeakV 自动脱壳匹配
        if (isArenaPtr(v) || isGcWeak(v)) return false;
        const tp = p;
        const e = this.deref(v, site);
        // dyn / heap dyn / gc dyn 向下转型（next/01 §2.3 / 设计卡 FC-9、FC-11）：支持结构体与标量具体类型，并递归匹配内层模式
        const dynConcreteMatch =
          pat.t === null &&
          ((e !== null && typeof e === "object" && "k" in e && e.k === "rec" && e.t === pat.v) ||
            (typeof e === "number" && (pat.v === "f32" || pat.v === "f64")) ||
            (typeof e === "boolean" && pat.v === "bool") ||
            (isChar(e) && pat.v === "char") ||
            (isInt(e) && isIntTy(pat.v) && (e.w === null || e.w === pat.v)) ||
            (isText(e) && (pat.v === "String" || pat.v === "str")));
        if (dynConcreteMatch) {
          if (pat.ps.length === 0) return true;
          if (pat.ps.length === 1) {
            const subPat = pat.ps[0]!;
            if (subPat.k === "bind") {
              out.push({ name: subPat.name, place: tp, own: subPat.own });
              return true;
            }
            const subPlace = isBox(v) ? this.boxLoc(v, site) : isGcRef(v) ? this.profGcPlaceLoc(v, site) : tp;
            return this.matchAt(subPlace, subPat, out, site);
          }
          return false;
        }
        // FC-9：非 dyn 向下转型时禁止对 GcRefV 隐式脱壳匹配枚举变体（须显式写 *g）
        if (isGcRef(v)) return false;
        if (e === null || typeof e !== "object" || !("k" in e) || e.k !== "enum") return false;
        if (e.v !== pat.v || (pat.t !== null && e.t !== pat.t)) return false;
        for (let i = 0; i < pat.ps.length; i++) {
          const sub = pat.ps[i];
          if (sub !== undefined && !this.matchAt(this.subLoc(tp, String(pat.idx[i] ?? i)), sub, out, site)) return false;
        }
        return true;
      }
      case "tuple": {
        if (isRes(v)) throw new TypeConfusion(`jrt：元组模式直接作用于 Result，应写 ok(…) / err(…) @${site}`);
        if (isArenaPtr(v) || isGcRef(v) || isGcWeak(v)) return false;
        const e = this.deref(v, site);
        if (e === null || typeof e !== "object" || !("k" in e) || e.k !== "rec") return false;
        if (Object.keys(e.f).length !== pat.ps.length) return false;
        for (let i = 0; i < pat.ps.length; i++) {
          const sub = pat.ps[i];
          if (sub !== undefined && !this.matchAt(this.subLoc(p, String(i)), sub, out, site)) return false;
        }
        return true;
      }
      case "record": {
        if (isRes(v)) throw new TypeConfusion(`jrt：结构体模式 ${pat.t} 直接作用于 Result，应写 ok(…) / err(…) @${site}`);
        if (isArenaPtr(v) || isGcRef(v) || isGcWeak(v)) return false;
        const e = this.deref(v, site);
        if (e === null || typeof e !== "object" || !("k" in e) || e.k !== "rec" || e.t !== pat.t) return false;
        for (const f of pat.fields) {
          if (!Object.prototype.hasOwnProperty.call(e.f, f.name)) {
            throw new TypeConfusion(`jrt：结构体 ${pat.t} 没有字段 ${f.name} @${site}`);
          }
          if (!this.matchAt(this.subLoc(p, f.name), f.p, out, site)) return false;
        }
        return true;
      }
    }
  }

  /**
   * 消费型模式（含 own 绑定）完成全部 bindPayload 后，将拥有且存活的宿主整槽置 moved 并按 F3 析构剩余未移出字段
   * （跳过已在 mv 中的已移出字段，零泄漏、零双析构；core/02 §4.3、P-29 / Q1=B）。
   */
  consumeMatchHost(place: Value, site: string): void {
    if (!isLoc(place) || place.path.length !== 0) return;
    const c = place.cell;
    if (!c.owned || c.state !== "alive") return;
    const v = c.value;
    if (v === null || v === undefined || typeof v !== "object" || isLoc(v)) return;
    if (this.storage(v) === "trivial") return;
    this.writeGate(place, "move", site);
    c.state = "moved";
    c.gen++;
    this.dropValue(v, site);
  }

  /** Result 的载荷位置：放入临时（Result 是调用返回的右值） */
  private resLoc(p: Loc, r: ResV, site: string): Loc {
    void r;
    void site;
    // 台账 D155：载荷是宿主 Result 里的真实位置（路径 "0"），own 绑定经 take → moveField 移出并在宿主上记 mv；
    // 此前放进临时格，own 绑定移走载荷后宿主仍持有它，出口再析构一次
    return this.subLoc(p, "0");
  }

  /** ? / catch 的判定与解包（core/04 §4） */
  isFail(v0: Value, site: string): boolean {
    const v = this.val(v0, site);
    if (v === null) return true;
    return v !== undefined && typeof v === "object" && "k" in v && v.k === "res" && !v.ok;
  }

  /** 仅判定 Result 的 err 分支（不含可空类型 T? 的合法空值 null，供蓝图单行断言使用） */
  isResultErr(v0: Value, site: string): boolean {
    const v = this.val(v0, site);
    return v !== null && v !== undefined && typeof v === "object" && "k" in v && v.k === "res" && !v.ok;
  }

  unwrap(v0: Value, site: string): Value {
    const v = this.val(v0, site);
    if (v !== null && typeof v === "object" && "k" in v && v.k === "res") return v.v;
    return v;
  }

  /** ? / catch 在位置上就地解包为内层位置（T ! E 取 subLoc("0")，非空 T? 保原 Loc，零复制；设计卡 FC-3 / FC-8） */
  unwrapLoc(l: Loc, site: string): Loc {
    const v = this.lread(l, site);
    if (v !== null && typeof v === "object" && "k" in v && v.k === "res") return this.subLoc(l, "0");
    return l;
  }

  /** `?` 提前返回的值：Result 按位置复制（不移交调用方只读实参，防 READ_MOVED/DOUBLE_DROP）；右值原样转交；T? 的 null 按当前函数是否可失败包装 */
  propagate(v0: Value, fallible: boolean, site: string): Value {
    const v = this.val(v0, site);
    if (v === null) return fallible ? this.ok(null) : null;
    return isLoc(v0) ? this.copy(v, site) : v;
  }

  /** .as<T>() / .try_as<T>()（core/01 §1.3 第 7、8 条） */
  cast(v0: Value, ty: string, checked: boolean, site: string): Value {
    const v = this.unwrapArenaGuard(this.val(v0, site), site);
    if (isIntTy(ty)) {
      if (isChar(v)) {
        const cp = BigInt(v.c.codePointAt(0) ?? 0);
        if (!checked) return this.int(this.asInt(cp, ty), ty);
        const r = this.tryAsInt(cp, ty);
        return r === null ? this.err(this.enumv("CastError", "OutOfRange", [])) : this.ok(this.int(r, ty));
      }
      if (isInt(v)) {
        if (!checked) return this.int(this.asInt(v.v, ty), ty);
        const r = this.tryAsInt(v.v, ty);
        return r === null ? this.err(this.enumv("CastError", "OutOfRange", [])) : this.ok(this.int(r, ty));
      }
      if (typeof v === "number") {
        if (!checked) return this.int(this.floatToInt(v, ty), ty);
        if (!Number.isFinite(v)) return this.err(this.enumv("CastError", "OutOfRange", []));
        const r = this.tryAsInt(BigInt(Math.trunc(v)), ty);
        return r === null ? this.err(this.enumv("CastError", "OutOfRange", [])) : this.ok(this.int(r, ty));
      }
    }
    if (ty === "char") {
      if (isChar(v)) return checked ? this.ok(v) : v;
      if (isInt(v)) {
        const cp = v.v;
        const valid = (cp >= 0n && cp <= 0xd7ffn) || (cp >= 0xe000n && cp <= 0x10ffffn);
        if (checked) {
          return valid ? this.ok(this.char(String.fromCodePoint(Number(cp)))) : this.err(this.enumv("CastError", "OutOfRange", []));
        }
        return this.char(valid ? String.fromCodePoint(Number(cp)) : "\uFFFD");
      }
    }
    if (ty === "f32" || ty === "f64") {
      // 设计卡 FC-9：禁止非数值静默产出 NaN
      if (!isInt(v) && typeof v !== "number") throw new TypeConfusion(`jrt：无法将 ${describe(v)} 转为 ${ty} @${site}`);
      const x = isInt(v) ? Number(v.v) : v;
      const y = ty === "f32" ? Math.fround(x) : x;
      return checked ? this.ok(y) : y;
    }
    throw new TypeConfusion(`jrt：不支持的转换 ${describe(v)} -> ${ty} @${site}`);
  }

  /** 蓝图测试 assert（surface/02 §2 测试区补充规则）：为假即测试失败，不是故障 */
  assertTrue(v: Value, site: string): void {
    if (!this.truth(v, site)) throw new TestFail(`assert 失败 @${site}`);
  }

  /**
   * 观察一个值（驱动在调用返回后使用）：递归读取其中的视图与位置引用，
   * 模拟调用方使用返回值与借出的实参——悬垂的结果在此暴露
   */
  probe(v0: Value, site: string, seen: Set<object> = new Set()): void {
    if (v0 === null || v0 === undefined || typeof v0 !== "object") return;
    if (seen.has(v0)) return;
    seen.add(v0);
    this.internalReadDepth++;
    try {
      switch (v0.k) {
        case "loc":
          return this.probe(this.lread(v0, site), site, seen);
        case "view":
          if (v0.sb !== null) this.text(v0, site);
          else for (const c of this.viewCells(v0, site)) this.probe(this.lread({ k: "loc", cell: c, gen: c.gen, path: [] }, site), site, seen);
          return;
        case "box":
          return this.probe(this.deref(v0, site), site, seen);
        case "gc":
          return this.probe(gcDerefVal(v0, site), site, seen);
        case "gc_weak":
          return;
        case "str":
          this.liveText(v0.sb, site);
          return;
        case "strbuf":
          this.liveStringBuf(v0, site);
          return;
        case "rec":
          for (const n of Object.keys(v0.f)) if (!v0.mv.has(n)) this.probe(v0.f[n], site, seen);
          return;
        case "enum":
          for (let i = 0; i < v0.p.length; i++) if (v0.mv?.has(String(i)) !== true) this.probe(v0.p[i], site, seen);
          return;
        case "vec":
          for (const c of this.vecOf(v0, site).buf.cells) if (c.state === "alive") this.probe(c.value, site, seen);
          return;
        case "slotbuf":
          for (const c of v0.cells) if (c !== null && c.state === "alive") this.probe(c.value, site, seen);
          return;
        case "inlinebuf":
          for (const c of this.inlineBufOf(v0, site).buf.cells) if (c.state === "alive") this.probe(c.value, site, seen);
          return;
        case "res":
          if (v0.mv === true) return;
          return this.probe(v0.v, site, seen);
        default:
          return;
      }
    } finally {
      this.internalReadDepth--;
    }
  }

  /** 经函数值调用（栈闭包、函数名、fn 形参、heap fn 装箱闭包） */
  callFn(f0: Value, args: readonly Value[], site: string): Value {
    const f = this.val(f0, site);
    // heap fn / gc fn：调用经堆块或托管对象读载荷（不消费外壳——env 随对象存活到销毁）
    if (isBox(f) || isGcRef(f)) {
      const inner = this.deref(f, site);
      if (inner !== null && typeof inner === "object" && "k" in inner && inner.k === "hfn") {
        return inner.fn(...args);
      }
      if (typeof inner === "function") return (inner as (...a: Value[]) => Value)(...args);
      throw new TypeConfusion(`jrt：${isGcRef(f) ? "gc" : "堆块"}不是闭包函数，得到 ${describe(inner)} @${site}`);
    }
    if (f !== null && typeof f === "object" && "k" in f && f.k === "hfn") return f.fn(...args);
    if (typeof f !== "function") throw new TypeConfusion(`jrt：被调值不是函数，得到 ${describe(f)} @${site}`);
    return (f as (...a: Value[]) => Value)(...args);
  }

  /**
   * 外部函数桩调用次数（台账 D103）：桩返回 `undefined`，不是抽象机里真实存在的值；`undefined` 绑进槽会被记成 uninit，
   * 之后读它报 `READ_UNINIT`。运行归类（`runOne`）靠这个计数判断一次违例是否发生在调过桩的运行里。
   */
  externCalls = 0;

  /** 外部函数桩（R0 §3 末行、G5）：校验实参可读，返回 void */
  extern(name: string, args: readonly Value[], site: string): Value {
    for (const a of args) this.val(a, site);
    void name;
    this.externCalls += 1;
    return undefined;
  }
}

/** 按 t 的位宽取模并按补码解释 */
export function wrap(a: bigint, t: IntTy): bigint {
  const { bits, signed } = bitsOf(t);
  return signed ? BigInt.asIntN(Number(bits), a) : BigInt.asUintN(Number(bits), a);
}

export function isLoc(v: Value): v is Loc {
  return v !== null && typeof v === "object" && "k" in v && v.k === "loc";
}

export function isInt(v: Value): v is IntV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "int";
}

function isRes(v: Value): v is ResV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "res";
}

function isChar(v: Value): v is CharV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "char";
}

/** 句柄方法闭集（`builtins.gen.ts` 的 `STAGE2_HANDLE_METHODS` 去掉 `eq`，`eq` 走通用判等）；其余方法名（`take`、`cmp` …）按值种类落回通用内建 */
const HANDLE_METHODS = new Set(["get", "get_mut", "is_borrowed", "weak"]);

function isHandleV(v: Value): v is HandleV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "handle";
}

function isGuard(v: Value): v is GuardV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "guard";
}

function isBox(v: Value): v is Box {
  return v !== null && typeof v === "object" && "k" in v && v.k === "box";
}

export function isGcRef(v: Value): v is GcRefV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "gc";
}

export function isGcWeak(v: Value): v is GcWeakV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "gc_weak";
}

export function isGcGuard(v: Value): v is GcGuardV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "gc_guard";
}

/** 可作文本的值：String / literal / str 视图 */
function isText(v: Value): boolean {
  return isStr(v) || (isView(v) && v.sb !== null);
}

const INT_TYS = new Set(["i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize"]);

export function isIntTy(t: string): t is IntTy {
  return INT_TYS.has(t);
}

function isStr(v: Value): v is StrV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "str";
}

function isStringBuf(v: Value): v is StringBufV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "strbuf";
}

/** P-06 v2.2 §3.3.2：IEEE-754 binary32 精确最短往返十进制渲染（与 C99 __jn_str_to_string_f32 逐字节一致） */
export function formatF32Shortest(v: number): string {
  const buf = new ArrayBuffer(4);
  const dv = new DataView(buf);
  dv.setFloat32(0, Math.fround(v), true);
  const bits = dv.getUint32(0, true);
  const neg = (bits >>> 31) !== 0;
  const expBits = (bits >>> 23) & 0xff;
  const mantBits = bits & 0x7fffff;
  if (expBits === 0xff) {
    if (mantBits !== 0) return "NaN";
    return neg ? "-Infinity" : "Infinity";
  }
  if (expBits === 0 && mantBits === 0) return "0";
  let e2: number;
  let m2: number;
  let lowerHalf: boolean;
  if (expBits === 0) {
    e2 = -149;
    m2 = mantBits;
    lowerHalf = false;
  } else {
    e2 = expBits - 127 - 23;
    m2 = (1 << 23) | mantBits;
    lowerHalf = mantBits === 0 && expBits > 1;
  }
  const acceptBounds = (m2 & 1) === 0;
  let r = BigInt(m2) * 4n;
  let mPlus = 2n;
  let mMinus = lowerHalf ? 1n : 2n;
  let s = 4n;
  if (e2 >= 0) {
    const sh = BigInt(e2);
    r <<= sh;
    mPlus <<= sh;
    mMinus <<= sh;
  } else {
    s <<= BigInt(-e2);
  }
  let k = 0;
  for (;;) {
    const tmp = r + mPlus;
    if (acceptBounds ? tmp >= s : tmp > s) {
      s *= 10n;
      k++;
    } else {
      break;
    }
  }
  for (;;) {
    const tmp = (r + mPlus) * 10n;
    if (acceptBounds ? tmp < s : tmp <= s) {
      r *= 10n;
      mPlus *= 10n;
      mMinus *= 10n;
      k--;
    } else {
      break;
    }
  }
  const digs: string[] = [];
  for (;;) {
    r *= 10n;
    mPlus *= 10n;
    mMinus *= 10n;
    const d = Number(r / s);
    r = r % s;
    const low = acceptBounds ? r <= mMinus : r < mMinus;
    const high = acceptBounds ? r + mPlus >= s : r + mPlus > s;
    if (!low && !high) {
      digs.push(String(d));
      continue;
    }
    if (low && !high) {
      digs.push(String(d));
      break;
    }
    if (!low && high) {
      digs.push(String(d + 1));
      break;
    }
    const r2 = r * 2n;
    if (r2 < s || (r2 === s && d % 2 === 0)) {
      digs.push(String(d));
    } else {
      digs.push(String(d + 1));
    }
    break;
  }
  const sign = neg ? "-" : "";
  const dlen = digs.length;
  const ds = digs.join("");
  const n = k;
  const exp10 = k - 1;
  if (dlen <= n && n <= 21) {
    return sign + ds + "0".repeat(n - dlen);
  }
  if (0 < n && n <= 21) {
    return sign + ds.slice(0, n) + "." + ds.slice(n);
  }
  if (-6 < n && n <= 0) {
    return sign + "0." + "0".repeat(-n) + ds;
  }
  const mant = dlen > 1 ? `${ds[0]}.${ds.slice(1)}` : ds[0]!;
  return `${sign}${mant}e${exp10 >= 0 ? "+" : "-"}${Math.abs(exp10)}`;
}

/** P-06 v2.2 §3.3.3：Debug 字符串确定性转义（与 C99 __jn_fmt_write_escaped_str 逐字节一致） */
function fmtEscapedStr(s: string): string {
  const bytes = utf8Encode(s);
  let out = '"';
  let run = 0;
  const dec = new TextDecoder();
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    let esc: string | null = null;
    if (b === 0x22) esc = '\\"';
    else if (b === 0x5c) esc = "\\\\";
    else if (b === 0x0a) esc = "\\n";
    else if (b === 0x0d) esc = "\\r";
    else if (b === 0x09) esc = "\\t";
    else if (b === 0x00) esc = "\\0";
    else if (b < 0x20 || b === 0x7f) esc = `\\x${b.toString(16).padStart(2, "0")}`;
    if (esc !== null) {
      if (i > run) out += dec.decode(bytes.subarray(run, i));
      out += esc;
      run = i + 1;
    }
  }
  if (bytes.length > run) out += dec.decode(bytes.subarray(run));
  return out + '"';
}

/** P-06 v2.2 §3.3.3：Debug 字符确定性转义（与 C99 __jn_fmt_write_escaped_char 逐字节一致） */
function fmtEscapedChar(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp === 0x27) return "'\\''";
  if (cp === 0x5c) return "'\\\\'";
  if (cp === 0x0a) return "'\\n'";
  if (cp === 0x0d) return "'\\r'";
  if (cp === 0x09) return "'\\t'";
  if (cp === 0x00) return "'\\0'";
  if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) return `'\\u{${cp.toString(16)}}'`;
  return `'${ch}'`;
}

function isView(v: Value): v is View {
  return v !== null && typeof v === "object" && "k" in v && v.k === "view";
}

/** 解析顶层元组族标签：同时识别 `"(T0, T1, ...)"` 与运行期 `dictOfInst("tup", ...)` 真实产出的 `"tup<T0,T1,...>"`（支持任意嵌套，设计卡 FC-13 / 返工 F2） */
export function parseTupleSlotTy(s: string): readonly string[] | null {
  const t = s.trim();
  let openCh: "(" | "<";
  let closeCh: ")" | ">";
  let bodyStart: number;
  if (t.length >= 4 && t.startsWith("(") && t.endsWith(")")) {
    openCh = "(";
    closeCh = ")";
    bodyStart = 1;
  } else if (t.length >= 6 && t.startsWith("tup<") && t.endsWith(">")) {
    openCh = "<";
    closeCh = ">";
    bodyStart = 4;
  } else {
    return null;
  }
  const parts: string[] = [];
  let paren = 0;
  let angle = 0;
  let start = bodyStart;
  for (let i = bodyStart - 1; i < t.length; i++) {
    const ch = t[i]!;
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "<") angle++;
    else if (ch === ">") angle--;
    if (paren < 0 || angle < 0) return null;
    const outerDepth = openCh === "(" ? paren : angle;
    const otherDepth = openCh === "(" ? angle : paren;
    if (outerDepth === 0 && otherDepth === 0 && i < t.length - 1) return null;
    if (ch === "," && outerDepth === 1 && otherDepth === 0) {
      parts.push(t.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (paren !== 0 || angle !== 0 || t[t.length - 1] !== closeCh) return null;
  parts.push(t.slice(start, t.length - 1).trim());
  return parts.length >= 2 && parts.every((p) => p.length > 0) ? parts : null;
}

/** 剥除运行期 `dictOfInst("T?", [inner])` / `nul<inner>` 产出的单层可空包装（确保括号平衡） */
function unwrapDictNullable(s: string): string | null {
  const prefixLen = s.startsWith("T?<") ? 3 : s.startsWith("nul<") ? 4 : 0;
  if (prefixLen === 0 || !s.endsWith(">")) return null;
  let depth = 0;
  for (let i = prefixLen - 1; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "<") depth++;
    else if (ch === ">") depth--;
    if (depth < 0) return null;
    if (depth === 0 && i < s.length - 1) return null;
  }
  return depth === 0 ? s.slice(prefixLen, -1).trim() : null;
}

/** 将类型名或 TypeDict.name 归一为唯一槽位族标签闭集（设计卡 §0.4.1 / 返工 F2）；不可核对非标量归 null */
export function normalizeSlotTy(ty: string | null | undefined): string | null {
  if (ty === null || ty === undefined) return null;
  const s = ty.trim();
  if (s.length === 0) return null;
  if (s === "guard") return "guard";
  const dictNul = unwrapDictNullable(s);
  const nullable = dictNul !== null || s.endsWith("?");
  const base = dictNul !== null ? dictNul : nullable ? s.slice(0, -1).trim() : s;
  if (isIntTy(base) || base === "f32" || base === "f64" || base === "bool" || base === "char" || base === "str" || base === "String" || base === "literal") {
    return nullable ? `${base}?` : base;
  }
  const parts = parseTupleSlotTy(base);
  if (parts !== null) {
    const normParts = parts.map((p) => (p === "_" ? "_" : (normalizeSlotTy(p) ?? "_")));
    if (normParts.every((p) => p === "_")) return null;
    const out = `(${normParts.join(", ")})`;
    return nullable ? `${out}?` : out;
  }
  return null;
}

/** core/01 §1 同符号无损拓宽判定（策略 W：同符号且源位宽 ≤ 目标位宽；isize=i64 / usize=u64） */
function canWidenInt(from: IntTy, to: IntTy): boolean {
  const a = bitsOf(from);
  const b = bitsOf(to);
  return a.signed === b.signed && a.bits <= b.bits;
}

/** 统一元组 `.pN` 与数组 `"N"` 字段键名（复用全仓唯一解析函数 core/ast.ts parseTupleFieldIndex，返工 N1） */
export function resolveRecKey(r: Rec, key: string): string {
  if (r.t === "[]" && !(key in r.f)) {
    const idx = parseTupleFieldIndex(key);
    if (idx !== null) return String(idx);
  }
  return key;
}

function describe(v: Value): string {
  if (v === null) return "null";
  if (typeof v !== "object") return typeof v;
  return "k" in v ? v.k : "object";
}

/**
 * 错误码（core/04 §2 第 2 条形态）：fnv1a32(类型名) << 32 | fnv1a32(变体名)，i64 二补数。
 * 参考执行按登记名哈希；pkg.mod 限定名属 C ABI 层（abi_strings.json），此处不建模。
 */
function fnv1a32(s: string): bigint {
  let h = 0x811c9dc5;
  for (const c of new TextEncoder().encode(s)) {
    h ^= c;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return BigInt(h);
}

/** P-40 v1.1 方案 1a：字符串三态共享的非零全雪崩 32 位哈希（缓存前 fmix32 终混，0 -> 1；不改动裸 fnv1a32） */
function strHash32NonZero(s: string): bigint {
  const h = fmix32(Number(fnv1a32(s)));
  return BigInt(h === 0 ? 1 : h);
}

/** P-40 v1.1 §3.2 第 2 条：全整数标量 32 位全雪崩哈希（32 位范围内跨宽度同值逐位恒等，64 位高 32 位完整参与雪崩） */
function hashInt32(v: bigint): bigint {
  const bits = BigInt.asUintN(64, v);
  const lo = Number(bits & 0xffff_ffffn) >>> 0;
  const hi = Number((bits >> 32n) & 0xffff_ffffn) >>> 0;
  const h = fmix32((lo ^ HASH32_BASIS) >>> 0);
  if (hi === 0) return BigInt(h);
  return BigInt(fmix32((h ^ ((hi + 0x9e3779b9) >>> 0)) >>> 0));
}

/** 可空类型 `null` 的哈希（台账 D142 / P-40）：`0xffffffff`（`u32::MAX`） */
const NULL_HASH = 0xffff_ffffn;

function floatTotalKey32(x: number): number {
  const buf = new ArrayBuffer(4);
  const dv = new DataView(buf);
  dv.setFloat32(0, Math.fround(x), true);
  let bits = dv.getInt32(0, true);
  if (bits < 0) bits ^= 0x7fffffff;
  return bits;
}

function floatTotalKey64(x: number): bigint {
  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  dv.setFloat64(0, x, true);
  let bits = dv.getBigInt64(0, true);
  if (bits < 0n) bits ^= 0x7fffffffffffffffn;
  return bits;
}

/** IEEE 754 符号位读取（精确区分 +0.0/-0.0/+NaN/-NaN） */
function floatSignBit(x: number, isF32: boolean): boolean {
  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  if (isF32) {
    dv.setFloat32(0, Math.fround(x), true);
    return (dv.getUint32(0, true) & 0x80000000) !== 0;
  }
  dv.setFloat64(0, x, true);
  return (dv.getUint32(4, true) & 0x80000000) !== 0;
}

/** IEEE 754 copysign：保留 mag 幅值位，复制 sign 符号位 */
function floatCopysign(mag: number, sign: number, isF32: boolean): number {
  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  const neg = floatSignBit(sign, isF32);
  if (isF32) {
    dv.setFloat32(0, Math.fround(mag), true);
    const bits = (dv.getUint32(0, true) & 0x7fffffff) | (neg ? 0x80000000 : 0);
    dv.setUint32(0, bits, true);
    return dv.getFloat32(0, true);
  }
  dv.setFloat64(0, mag, true);
  const hi = (dv.getUint32(4, true) & 0x7fffffff) | (neg ? 0x80000000 : 0);
  dv.setUint32(4, hi, true);
  return dv.getFloat64(0, true);
}

/** IEEE 754 roundTiesToAway（C99 round / Rust f64::round）：半值远离零，保留 -0.0，无 0.5-eps 双重舍入误差 */
function floatRoundTiesToAway(x0: number, isF32: boolean): number {
  const x = isF32 ? Math.fround(x0) : x0;
  if (!Number.isFinite(x) || x === 0) return x;
  const t = Math.trunc(x);
  if (x > 0) {
    const res = x - t >= 0.5 ? t + 1 : t;
    return isF32 ? Math.fround(res) : res;
  }
  const res = t - x >= 0.5 ? t - 1 : t;
  return isF32 ? Math.fround(res) : res;
}

/** IEEE 754 roundTiesToEven（C99 nearbyint / Rust f64::round_ties_even）：半值向偶数舍入，保留 -0.0（设计卡 FC-6） */
function floatRoundTiesToEven(x0: number, isF32: boolean): number {
  const x = isF32 ? Math.fround(x0) : x0;
  if (!Number.isFinite(x) || x === 0) return x;
  const ax = Math.abs(x);
  const limit = isF32 ? 8388608 : 4503599627370496; // 2^23 / 2^52
  if (ax >= limit) return x;
  const lo = Math.floor(ax);
  const diff = ax - lo;
  let mag: number;
  if (diff < 0.5) mag = lo;
  else if (diff > 0.5) mag = lo + 1;
  else mag = lo % 2 === 0 ? lo : lo + 1;
  const res = floatSignBit(x, isF32) ? -mag : mag;
  return isF32 ? Math.fround(res) : res;
}

function bigIntBitLength(n: bigint): number {
  let bits = 0;
  let cur = n;
  while (cur > 0n) {
    if (cur > 0xffffffffn) {
      cur >>= 32n;
      bits += 32;
    } else {
      bits += 32 - Math.clz32(Number(cur));
      break;
    }
  }
  return bits;
}

/**
 * IEEE 754-2008 精确单次舍入 fusedMultiplyAdd（f32 / f64，设计卡 FC-6）：
 * - 零模块级可变状态，用局部 DataView 解包为二进有理 BigInt 精确计算 (x * a) + b 后执行单次 roundTiesToEven；
 * - 完整覆盖 NaN / ±Inf / 0*Inf / Inf+(-Inf) / ±0.0 / 次正规进位升最小正规 / 负零下溢 / 中间积上溢回拉有限域，
 *   保证与 C99 `<math.h>` `fma` / `fmaf` 达到 0 ULP 逐位一致。
 */
function ieeeFma(x0: number, a0: number, b0: number, isF32: boolean): number {
  const p = isF32 ? 24 : 53;
  const bias = isF32 ? 127 : 1023;
  const eMin = isF32 ? -126 : -1022;
  const eMax = isF32 ? 127 : 1023;
  const expMaxField = isF32 ? 0xff : 0x7ff;
  const qMin = eMin - (p - 1);
  const fracBits = p - 1;
  const fracMask = (1n << BigInt(fracBits)) - 1n;
  const implicitBit = 1n << BigInt(fracBits);

  const buf = new ArrayBuffer(8);
  const dv = new DataView(buf);
  const unpack = (v0: number): { sign: 0 | 1; exp: number; frac: bigint; isNaN: boolean; isInf: boolean; isZero: boolean } => {
    let sign: 0 | 1;
    let exp: number;
    let frac: bigint;
    if (isF32) {
      dv.setFloat32(0, Math.fround(v0), true);
      const u = dv.getUint32(0, true);
      sign = (u >>> 31) as 0 | 1;
      exp = (u >>> 23) & 0xff;
      frac = BigInt(u & 0x7fffff);
    } else {
      dv.setFloat64(0, v0, true);
      const u = dv.getBigUint64(0, true);
      sign = Number(u >> 63n) as 0 | 1;
      exp = Number((u >> 52n) & 0x7ffn);
      frac = u & 0xfffffffffffffn;
    }
    return {
      sign,
      exp,
      frac,
      isNaN: exp === expMaxField && frac !== 0n,
      isInf: exp === expMaxField && frac === 0n,
      isZero: exp === 0 && frac === 0n,
    };
  };

  const x = unpack(x0);
  const a = unpack(a0);
  const b = unpack(b0);

  if ((x.isZero && a.isInf) || (x.isInf && a.isZero)) return Number.NaN;
  if (x.isNaN || a.isNaN || b.isNaN) return Number.NaN;

  const prodSign: 0 | 1 = (x.sign ^ a.sign) as 0 | 1;
  if (x.isInf || a.isInf) {
    if (b.isInf && b.sign !== prodSign) return Number.NaN;
    return prodSign === 1 ? -Infinity : Infinity;
  }
  if (b.isInf) return b.sign === 1 ? -Infinity : Infinity;

  if (x.isZero || a.isZero) {
    if (b.isZero) return prodSign === 1 && b.sign === 1 ? -0.0 : 0.0;
    return isF32 ? Math.fround(b0) : b0;
  }

  const mX = x.exp === 0 ? x.frac : implicitBit | x.frac;
  const qX = x.exp === 0 ? qMin : x.exp - bias - fracBits;
  const mA = a.exp === 0 ? a.frac : implicitBit | a.frac;
  const qA = a.exp === 0 ? qMin : a.exp - bias - fracBits;

  const mP = mX * mA;
  const qP = qX + qA;

  let q: number;
  let total: bigint;
  if (b.isZero) {
    q = qP;
    total = prodSign === 1 ? -mP : mP;
  } else {
    const mB = b.exp === 0 ? b.frac : implicitBit | b.frac;
    const qB = b.exp === 0 ? qMin : b.exp - bias - fracBits;
    q = qP < qB ? qP : qB;
    const sp = prodSign === 1 ? -(mP << BigInt(qP - q)) : (mP << BigInt(qP - q));
    const sb = b.sign === 1 ? -(mB << BigInt(qB - q)) : (mB << BigInt(qB - q));
    total = sp + sb;
  }

  if (total === 0n) return 0.0;

  const resSign: 0 | 1 = total < 0n ? 1 : 0;
  const mag = total < 0n ? -total : total;
  const bitLen = bigIntBitLength(mag);
  let e = q + bitLen - 1;
  const wasSubnormal = e < eMin;
  const targetQ = wasSubnormal ? qMin : e - fracBits;
  const shift = targetQ - q;

  let sig: bigint;
  if (shift <= 0) {
    sig = mag << BigInt(-shift);
  } else {
    const sBig = BigInt(shift);
    const quot = mag >> sBig;
    const half = 1n << BigInt(shift - 1);
    const rem = mag & ((1n << sBig) - 1n);
    const roundUp = rem > half || (rem === half && (quot & 1n) === 1n);
    sig = roundUp ? quot + 1n : quot;
  }

  let finalExp: number;
  let finalFrac: bigint;
  if (wasSubnormal) {
    if (sig === 0n) return resSign === 1 ? -0.0 : 0.0;
    if (sig === implicitBit) {
      finalExp = 1;
      finalFrac = 0n;
    } else {
      finalExp = 0;
      finalFrac = sig;
    }
  } else {
    if (sig === (1n << BigInt(p))) {
      sig >>= 1n;
      e += 1;
    }
    if (e > eMax) return resSign === 1 ? -Infinity : Infinity;
    finalExp = e + bias;
    finalFrac = sig & fracMask;
  }

  if (isF32) {
    const bits32 = ((resSign << 31) | (finalExp << 23) | Number(finalFrac)) >>> 0;
    dv.setUint32(0, bits32, true);
    return dv.getFloat32(0, true);
  }
  const bits64 = (BigInt(resSign) << 63n) | (BigInt(finalExp) << 52n) | finalFrac;
  dv.setBigUint64(0, bits64, true);
  return dv.getFloat64(0, true);
}

/** IEEE 754-2008 minNum：单侧 NaN 返回非 NaN 侧，保留 -0.0 < +0.0 */
function floatMinNum(a0: number, b0: number, isF32: boolean): number {
  const a = isF32 ? Math.fround(a0) : a0;
  const b = isF32 ? Math.fround(b0) : b0;
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  if (a === 0 && b === 0) return Object.is(a, -0) || Object.is(b, -0) ? -0 : 0;
  return a < b ? a : b;
}

/** IEEE 754-2008 maxNum：单侧 NaN 返回非 NaN 侧，保留 -0.0 < +0.0 */
function floatMaxNum(a0: number, b0: number, isF32: boolean): number {
  const a = isF32 ? Math.fround(a0) : a0;
  const b = isF32 ? Math.fround(b0) : b0;
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  if (a === 0 && b === 0) return Object.is(a, 0) || Object.is(b, 0) ? 0 : -0;
  return a > b ? a : b;
}

const BUILTIN_ERR_NAMES = new Set(["BoundsError", "CastError", "StrError"]);

function errorCode64(t: string, v: string, codeName?: string): bigint {
  const qName = BUILTIN_ERR_NAMES.has(t) ? `builtin.${t}` : (codeName ?? t);
  return BigInt.asIntN(64, (fnv1a32(qName) << 32n) | fnv1a32(v));
}

// ---------------------------------------------------------------------------
// UTF-8 纯函数工具集（D170 / BG2，零模块级可变状态，遵守 E37）
// ---------------------------------------------------------------------------

function utf8Encode(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function strBufBytes(sb: StrBuf): Uint8Array {
  return sb.bytes ?? utf8Encode(sb.text);
}

function isUtf8CharBoundary(bytes: Uint8Array, idx: number): boolean {
  if (idx < 0 || idx > bytes.length) return false;
  if (idx === 0 || idx === bytes.length) return true;
  return (bytes[idx]! & 0xc0) !== 0x80;
}

function charUtf8Len(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
}

function encodeCharUtf8(cp: number): number[] {
  if (cp <= 0x7f) return [cp];
  if (cp <= 0x7ff) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp <= 0xffff) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [
    0xf0 | (cp >> 18),
    0x80 | ((cp >> 12) & 0x3f),
    0x80 | ((cp >> 6) & 0x3f),
    0x80 | (cp & 0x3f),
  ];
}

/** 严格按 RFC 3629 解码单个 Unicode 标量值（拒绝过长编码、代理项 U+D800..U+DFFF 与 > U+10FFFF） */
function decodeUtf8ScalarAt(bytes: Uint8Array, offset: number): { readonly ch: string; readonly byteLen: number } | null {
  const n = bytes.length;
  if (offset < 0 || offset >= n) return null;
  const b0 = bytes[offset]!;
  if (b0 < 0x80) return { ch: String.fromCodePoint(b0), byteLen: 1 };
  if (b0 >= 0xc2 && b0 <= 0xdf) {
    if (offset + 1 >= n) return null;
    const b1 = bytes[offset + 1]!;
    if ((b1 & 0xc0) !== 0x80) return null;
    const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
    return { ch: String.fromCodePoint(cp), byteLen: 2 };
  }
  if (b0 >= 0xe0 && b0 <= 0xef) {
    if (offset + 2 >= n) return null;
    const b1 = bytes[offset + 1]!;
    const b2 = bytes[offset + 2]!;
    if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) return null;
    const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
    if (cp < 0x800) return null;
    if (cp >= 0xd800 && cp <= 0xdfff) return null;
    return { ch: String.fromCodePoint(cp), byteLen: 3 };
  }
  if (b0 >= 0xf0 && b0 <= 0xf4) {
    if (offset + 3 >= n) return null;
    const b1 = bytes[offset + 1]!;
    const b2 = bytes[offset + 2]!;
    const b3 = bytes[offset + 3]!;
    if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) return null;
    const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
    if (cp < 0x10000 || cp > 0x10ffff) return null;
    return { ch: String.fromCodePoint(cp), byteLen: 4 };
  }
  return null;
}

/** 严格 RFC 3629 UTF-8 解码（完整保留前导 BOM 0xEF 0xBB 0xBF） */
function decodeUtf8Strict(bytes: Uint8Array): string | null {
  let out = "";
  let off = 0;
  while (off < bytes.length) {
    const step = decodeUtf8ScalarAt(bytes, off);
    if (step === null) return null;
    out += step.ch;
    off += step.byteLen;
  }
  return out;
}

/** RFC 3629 / WHATWG 最大非法前缀替换解码（每段最大非法子序列替换为单个 U+FFFD，保留前导 BOM） */
function decodeUtf8Lossy(bytes: Uint8Array): string {
  const n = bytes.length;
  let out = "";
  let off = 0;
  while (off < n) {
    const step = decodeUtf8ScalarAt(bytes, off);
    if (step !== null) {
      out += step.ch;
      off += step.byteLen;
      continue;
    }
    const b0 = bytes[off]!;
    let badLen = 1;
    if (b0 === 0xe0) {
      if (off + 1 < n && bytes[off + 1]! >= 0xa0 && bytes[off + 1]! <= 0xbf) badLen = 2;
    } else if ((b0 >= 0xe1 && b0 <= 0xec) || b0 === 0xee || b0 === 0xef) {
      if (off + 1 < n && (bytes[off + 1]! & 0xc0) === 0x80) badLen = 2;
    } else if (b0 === 0xed) {
      if (off + 1 < n && bytes[off + 1]! >= 0x80 && bytes[off + 1]! <= 0x9f) badLen = 2;
    } else if (b0 === 0xf0) {
      if (off + 1 < n && bytes[off + 1]! >= 0x90 && bytes[off + 1]! <= 0xbf) {
        badLen = off + 2 < n && (bytes[off + 2]! & 0xc0) === 0x80 ? 3 : 2;
      }
    } else if (b0 >= 0xf1 && b0 <= 0xf3) {
      if (off + 1 < n && (bytes[off + 1]! & 0xc0) === 0x80) {
        badLen = off + 2 < n && (bytes[off + 2]! & 0xc0) === 0x80 ? 3 : 2;
      }
    } else if (b0 === 0xf4) {
      if (off + 1 < n && bytes[off + 1]! >= 0x80 && bytes[off + 1]! <= 0x8f) {
        badLen = off + 2 < n && (bytes[off + 2]! & 0xc0) === 0x80 ? 3 : 2;
      }
    }
    out += "\uFFFD";
    off += badLen;
  }
  return out;
}

function findBytes(hay: Uint8Array, pat: Uint8Array): number {
  const m = pat.length;
  if (m === 0) return 0;
  const limit = hay.length - m;
  outer: for (let i = 0; i <= limit; i++) {
    for (let j = 0; j < m; j++) {
      if (hay[i + j] !== pat[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function startsWithBytes(hay: Uint8Array, pat: Uint8Array): boolean {
  if (pat.length > hay.length) return false;
  for (let i = 0; i < pat.length; i++) {
    if (hay[i] !== pat[i]) return false;
  }
  return true;
}

function endsWithBytes(hay: Uint8Array, pat: Uint8Array): boolean {
  const off = hay.length - pat.length;
  if (off < 0) return false;
  for (let i = 0; i < pat.length; i++) {
    if (hay[off + i] !== pat[i]) return false;
  }
  return true;
}

/** `str.trim()` ASCII 空白集：0x09..=0x0D 与 0x20（含 0x0B，P-36 附录 D / BI1 §4.3） */
function isTrimAsciiWhitespace(b: number): boolean {
  return (b >= 0x09 && b <= 0x0d) || b === 0x20;
}

/** `char.is_ascii_whitespace()` ASCII 空白集：0x09, 0x0A, 0x0C, 0x0D, 0x20（不含 0x0B，对齐 Rust） */
function isCharAsciiWhitespace(cp: number): boolean {
  return cp === 0x09 || cp === 0x0a || cp === 0x0c || cp === 0x0d || cp === 0x20;
}
