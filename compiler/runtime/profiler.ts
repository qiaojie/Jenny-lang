// ============================================================================
// runtime/profiler —— jrt 旁路抽象机计数分析器（JrtProfiler 切片 A1）
//
// 依据：docs/plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3
//       docs/handoff/T-20261201-jrt-profiler-a1.md（含第 0 步核对补充）
//
// 架构约束：
//   - E37：严格零模块级可变状态，全部状态仅存于 JrtProfiler 实例并在单测边界清空；
//   - E43：零 compiler/src/ 导入，零 node:* 值导入（UTF-8 字节长采用纯 JS 计算）；
//   - FC-PROF-1：纯旁路只读观测，绝不触碰 Runtime 的 nextId / gen / steps / budget /
//     res / events / minorEvents / goldenRecorder。
// ============================================================================

export type ProfileOutcomeKind =
  | "pass"
  | "fail"
  | "violation"
  | "leak"
  | "fault"
  | "unrunnable"
  | "timeout"
  | "illtyped";

/** 单个值的 64 位参考 ABI 字节拆解（不含外层容器/块头税） */
export interface ValueByteSplit {
  readonly payload: number;
  readonly links: number;
  readonly padding: number;
  /** 该值在容器/数组中的槽位步长（字节，用于计算空置槽与连续块缓存行偏移） */
  readonly slotStride: number;
}

/** 单个活跃资源在 64 位参考 ABI 下的五分量字节拆解 */
interface ResourceBytes {
  readonly payload: number;
  readonly links: number;
  readonly headerTax: number;
  readonly slack: number;
  readonly padding: number;
}

export interface FnHotspotEntry {
  readonly fnKey: string;
  readonly modKey: string;
  readonly site: string;
  readonly calls: number;
  readonly selfSteps: number;
  readonly inclusiveSteps: number;
}

export interface LoopHotspotEntry {
  readonly site: string;
  readonly entries: number;
  readonly trips: number;
  readonly steps: number;
}

/**
 * jrt 抽象机参考计数集合（T1 语义/拓扑客观计数 + T2 旁路代价模型参考量）。
 *
 * `t1.totalSemanticAllocs` 聚合公式（切片 A1 核对定案）：
 *   `heapBoxes + vecInstances + strBufs + slotBufs + stackBufs + arenaInstances + handleFreshSlots + handleReusedSlots + gcObjs`
 * 排除说明：
 *   - `stackSlots` / `arenaBytes` 为槽数与字节数，非分配次数单位；
 *   - `arenaChunks`（含 `BumpArena.new` 同创首块及后续扩容块）属分配器内部块行为，
 *     不重复计入语义分配次数（与剔除 `Vec` 内部最坏情况重分配一致，确保一次 `BumpArena.new()` 仅使 `totalSemanticAllocs` 加 1）。
 */
export interface ProfileCounterSet {
  /** T1：语义与客观访存拓扑计数（与代价权重选择无关） */
  readonly t1: {
    readonly totalSemanticAllocs: number;
    readonly inLoopSemanticAllocs: number;
    readonly byDomain: {
      readonly heapBoxes: number;
      readonly vecInstances: number;
      readonly strBufs: number;
      readonly slotBufs: number;
      readonly stackBufs: number;
      readonly stackSlots: number;
      readonly arenaInstances: number;
      readonly arenaChunks: number;
      readonly arenaBytes: number;
      readonly handleFreshSlots: number;
      readonly handleReusedSlots: number;
      readonly gcObjs: number;
    };
    readonly traffic: {
      readonly aggCopyInstances: number;
      readonly aggCopyFields: number;
      readonly inLoopAggCopyFields: number;
      readonly explicitClones: number;
      readonly inLoopClones: number;
      readonly userDropHooks: number;
    };
    readonly safetyChecks: {
      readonly handleGuardAcquires: number;
      readonly inLoopHandleGuards: number;
      readonly arenaRtChecks: number;
      readonly inLoopArenaChecks: number;
      readonly arenaDynamicElidedHits: number;
      readonly fenceBorrows: number;
      readonly gcKaGuards: number;
      readonly gcKbGuards: number;
      readonly boundsChecks: number;
    };
    readonly topology: {
      readonly l1WindowOrSeqHits: number;
      readonly l2ContigRandomJumps: number;
      readonly l3SingleHopChases: number;
      readonly l4DoubleHopHandleChases: number;
    };
  };

  /** T2：依赖旁路代价模型（costModelVersion）的参考量——禁跨版本直接相减 */
  readonly t2: {
    readonly abstractSteps: number;
    readonly inLoopAbstractSteps: number;
    readonly totalCalls: number;
    readonly closureCalls: number;
    readonly maxCallDepth: number;
    readonly totalLoopTrips: number;
    readonly simVecReallocs: number;
    readonly simVecCopiedElems: number;
    readonly peakLiveSemanticRes: number;
    readonly peakTempCells: number;
    readonly memoryDomain: {
      readonly simPeakPayloadBytes: number;
      readonly simPeakLinkBytes: number;
      readonly simPeakHeaderTaxBytes: number;
      readonly simPeakSlackBytes: number;
      readonly simPeakPaddingBytes: number;
      readonly simPeakFootprintBytes: number;
      readonly spaceEfficiency: number | null;
      readonly localityScore: number | null;
    };
  };
}

export interface TestProfileReport {
  readonly costModelVersion: 1;
  readonly aborted: boolean;
  readonly externCalls: number;
  readonly hasExternStubs: boolean;
  readonly rawJrtBudgetSteps: number;
  readonly wholeTest: ProfileCounterSet;
  readonly targetInclusive: ProfileCounterSet | null;
  readonly topFunctions: readonly FnHotspotEntry[];
  readonly topLoops: readonly LoopHotspotEntry[];
}

interface VecSimState {
  resId: number;
  readonly blockId: number;
  simCap: number;
  elemSize: number;
  readonly elemSplits: ValueByteSplit[];
  payloadSum: number;
  linksSum: number;
  paddingSum: number;
}

interface SlotBufSimState {
  readonly resId: number;
  readonly blockId: number;
  readonly cap: number;
  elemSize: number;
  occupied: number;
  readonly slots: (ValueByteSplit | null)[];
  payloadSum: number;
  linksSum: number;
  paddingSum: number;
}

interface ArenaSimState {
  readonly anchorResId: number;
  bumpedBytes: number;
  payloadSum: number;
  linksSum: number;
  paddingSum: number;
}

interface WindowSlot {
  readonly blockId: number;
  readonly line64: number;
}

interface StreamSlot {
  readonly blockId: number;
  lastLine64: number;
}

const LRU_WINDOW_CAP = 8;
const STREAM_TABLE_CAP = 4;
const CACHE_LINE_BYTES = 64;
const ARENA_CHUNK_STRIDE = 4096;

/** 纯 JS UTF-8 字节长计算（不依赖 node:buffer，满足 E43 严格隔离） */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export class JrtProfiler {
  private active = false;
  private tempMarkBase = 0;

  // ---- 步数 ----
  private rawJrtBudgetSteps = 0;
  private abstractSteps = 0;

  // ---- T1 分域分配 ----
  private heapBoxes = 0;
  private vecInstances = 0;
  private strBufs = 0;
  private slotBufs = 0;
  private stackBufs = 0;
  private stackSlots = 0;
  private arenaInstances = 0;
  private arenaChunks = 0;
  private arenaBytes = 0;
  private handleFreshSlots = 0;
  private handleReusedSlots = 0;
  private gcObjs = 0;

  // ---- T1 流量 ----
  private aggCopyInstances = 0;
  private aggCopyFields = 0;
  private explicitClones = 0;
  private userDropHooks = 0;

  // ---- T1 安全检查 ----
  private handleGuardAcquires = 0;
  private arenaRtChecks = 0;
  private fenceBorrows = 0;
  private gcKaGuards = 0;
  private gcKbGuards = 0;
  private boundsChecks = 0;

  // ---- T1 访存拓扑 ----
  private l1WindowOrSeqHits = 0;
  private l2ContigRandomJumps = 0;
  private l3SingleHopChases = 0;
  private l4DoubleHopHandleChases = 0;

  // ---- T2 模拟扩容与峰值 ----
  private simVecReallocs = 0;
  private simVecCopiedElems = 0;
  private peakLiveSemanticRes = 0;
  private peakTempCells = 0;

  // ---- 实时存活资源与 64 位参考 ABI 占用 ----
  private liveRes = new Map<number, ResourceBytes>();
  private liveGcObjs = new Map<number, ResourceBytes>();
  private curPayload = 0;
  private curLinks = 0;
  private curHeaderTax = 0;
  private curSlack = 0;
  private curPadding = 0;
  private peakPayload = 0;
  private peakLinks = 0;
  private peakHeaderTax = 0;
  private peakSlack = 0;
  private peakPadding = 0;
  private peakFootprint = 0;

  // ---- 旁路对象身份映射（每次 beginTest / endTest 重置，零跨测残留、不依赖 rt.nextId） ----
  private nextBlockId = 1;
  private blockIds = new WeakMap<object, number>();
  private vecStates = new WeakMap<object, VecSimState>();
  private bufToBlockId = new WeakMap<object, number>();
  private bufElemSize = new WeakMap<object, number>();
  private slotBufStates = new WeakMap<object, SlotBufSimState>();
  private arenaByChunk = new WeakMap<object, ArenaSimState>();
  private chunkSlotOffsets = new WeakMap<object, number[]>();
  private chunkByteCursor = new WeakMap<object, number>();

  // ---- 确定性 8 槽 LRU 局部性窗口 + 4 槽连续流步进表 ----
  private readonly window: WindowSlot[] = [];
  private readonly streams: StreamSlot[] = [];

  private resetAll(): void {
    this.tempMarkBase = 0;
    this.rawJrtBudgetSteps = 0;
    this.abstractSteps = 0;
    this.heapBoxes = 0;
    this.vecInstances = 0;
    this.strBufs = 0;
    this.slotBufs = 0;
    this.stackBufs = 0;
    this.stackSlots = 0;
    this.arenaInstances = 0;
    this.arenaChunks = 0;
    this.arenaBytes = 0;
    this.handleFreshSlots = 0;
    this.handleReusedSlots = 0;
    this.gcObjs = 0;
    this.aggCopyInstances = 0;
    this.aggCopyFields = 0;
    this.explicitClones = 0;
    this.userDropHooks = 0;
    this.handleGuardAcquires = 0;
    this.arenaRtChecks = 0;
    this.fenceBorrows = 0;
    this.gcKaGuards = 0;
    this.gcKbGuards = 0;
    this.boundsChecks = 0;
    this.l1WindowOrSeqHits = 0;
    this.l2ContigRandomJumps = 0;
    this.l3SingleHopChases = 0;
    this.l4DoubleHopHandleChases = 0;
    this.simVecReallocs = 0;
    this.simVecCopiedElems = 0;
    this.peakLiveSemanticRes = 0;
    this.peakTempCells = 0;
    this.liveRes.clear();
    this.liveGcObjs.clear();
    this.curPayload = 0;
    this.curLinks = 0;
    this.curHeaderTax = 0;
    this.curSlack = 0;
    this.curPadding = 0;
    this.peakPayload = 0;
    this.peakLinks = 0;
    this.peakHeaderTax = 0;
    this.peakSlack = 0;
    this.peakPadding = 0;
    this.peakFootprint = 0;
    this.nextBlockId = 1;
    this.blockIds = new WeakMap<object, number>();
    this.vecStates = new WeakMap<object, VecSimState>();
    this.bufToBlockId = new WeakMap<object, number>();
    this.bufElemSize = new WeakMap<object, number>();
    this.slotBufStates = new WeakMap<object, SlotBufSimState>();
    this.arenaByChunk = new WeakMap<object, ArenaSimState>();
    this.chunkSlotOffsets = new WeakMap<object, number[]>();
    this.chunkByteCursor = new WeakMap<object, number>();
    this.window.length = 0;
    this.streams.length = 0;
  }

  /** 启动单条测试记账（在 runOneInner 入口调用） */
  beginTest(_name: string, tempMark0: number): void {
    this.resetAll();
    this.tempMarkBase = tempMark0;
    this.active = true;
  }

  /** 结束单条测试结算并当场清栈（单次测试最多结算一次，防 finally 重复调用） */
  endTest(outcomeKind: ProfileOutcomeKind, externCalls: number): TestProfileReport | null {
    if (!this.active) return null;
    this.active = false;

    const totalSemanticAllocs =
      this.heapBoxes +
      this.vecInstances +
      this.strBufs +
      this.slotBufs +
      this.stackBufs +
      this.arenaInstances +
      this.handleFreshSlots +
      this.handleReusedSlots +
      this.gcObjs;

    const nMem =
      this.l1WindowOrSeqHits +
      this.l2ContigRandomJumps +
      this.l3SingleHopChases +
      this.l4DoubleHopHandleChases;
    const weightedMem =
      1 * this.l1WindowOrSeqHits +
      3 * this.l2ContigRandomJumps +
      8 * this.l3SingleHopChases +
      12 * this.l4DoubleHopHandleChases;

    const spaceEfficiency =
      this.peakFootprint === 0 ? null : this.peakPayload / this.peakFootprint;
    const localityScore = nMem === 0 ? null : nMem / weightedMem;

    const wholeTest: ProfileCounterSet = {
      t1: {
        totalSemanticAllocs,
        inLoopSemanticAllocs: 0,
        byDomain: {
          heapBoxes: this.heapBoxes,
          vecInstances: this.vecInstances,
          strBufs: this.strBufs,
          slotBufs: this.slotBufs,
          stackBufs: this.stackBufs,
          stackSlots: this.stackSlots,
          arenaInstances: this.arenaInstances,
          arenaChunks: this.arenaChunks,
          arenaBytes: this.arenaBytes,
          handleFreshSlots: this.handleFreshSlots,
          handleReusedSlots: this.handleReusedSlots,
          gcObjs: this.gcObjs,
        },
        traffic: {
          aggCopyInstances: this.aggCopyInstances,
          aggCopyFields: this.aggCopyFields,
          inLoopAggCopyFields: 0,
          explicitClones: this.explicitClones,
          inLoopClones: 0,
          userDropHooks: this.userDropHooks,
        },
        safetyChecks: {
          handleGuardAcquires: this.handleGuardAcquires,
          inLoopHandleGuards: 0,
          arenaRtChecks: this.arenaRtChecks,
          inLoopArenaChecks: 0,
          arenaDynamicElidedHits: 0,
          fenceBorrows: this.fenceBorrows,
          gcKaGuards: this.gcKaGuards,
          gcKbGuards: this.gcKbGuards,
          boundsChecks: this.boundsChecks,
        },
        topology: {
          l1WindowOrSeqHits: this.l1WindowOrSeqHits,
          l2ContigRandomJumps: this.l2ContigRandomJumps,
          l3SingleHopChases: this.l3SingleHopChases,
          l4DoubleHopHandleChases: this.l4DoubleHopHandleChases,
        },
      },
      t2: {
        abstractSteps: this.abstractSteps,
        inLoopAbstractSteps: 0,
        totalCalls: 0,
        closureCalls: 0,
        maxCallDepth: 0,
        totalLoopTrips: 0,
        simVecReallocs: this.simVecReallocs,
        simVecCopiedElems: this.simVecCopiedElems,
        peakLiveSemanticRes: this.peakLiveSemanticRes,
        peakTempCells: this.peakTempCells,
        memoryDomain: {
          simPeakPayloadBytes: this.peakPayload,
          simPeakLinkBytes: this.peakLinks,
          simPeakHeaderTaxBytes: this.peakHeaderTax,
          simPeakSlackBytes: this.peakSlack,
          simPeakPaddingBytes: this.peakPadding,
          simPeakFootprintBytes: this.peakFootprint,
          spaceEfficiency,
          localityScore,
        },
      },
    };

    const report: TestProfileReport = {
      costModelVersion: 1,
      aborted: outcomeKind !== "pass",
      externCalls,
      hasExternStubs: externCalls > 0,
      rawJrtBudgetSteps: this.rawJrtBudgetSteps,
      wholeTest,
      targetInclusive: null,
      topFunctions: [],
      topLoops: [],
    };

    // 当场清栈与复位全部内部容器，确保下一条测试零残留
    this.resetAll();
    return report;
  }

  // ---- 步数与临时槽峰值 -------------------------------------------------------

  onBudgetStepOnly(cost: number): void {
    if (!this.active) return;
    this.rawJrtBudgetSteps += cost;
  }

  onAbstractStepOnly(cost: number): void {
    if (!this.active) return;
    this.abstractSteps += cost;
  }

  onTempLength(totalTemps: number): void {
    if (!this.active) return;
    const rel = totalTemps - this.tempMarkBase;
    if (rel > this.peakTempCells) this.peakTempCells = rel;
  }

  // ---- 内部存活字节水位维护 ---------------------------------------------------

  private addBytes(b: ResourceBytes): void {
    this.curPayload += b.payload;
    this.curLinks += b.links;
    this.curHeaderTax += b.headerTax;
    this.curSlack += b.slack;
    this.curPadding += b.padding;
    this.refreshPeak();
  }

  private subBytes(b: ResourceBytes): void {
    this.curPayload = Math.max(0, this.curPayload - b.payload);
    this.curLinks = Math.max(0, this.curLinks - b.links);
    this.curHeaderTax = Math.max(0, this.curHeaderTax - b.headerTax);
    this.curSlack = Math.max(0, this.curSlack - b.slack);
    this.curPadding = Math.max(0, this.curPadding - b.padding);
  }

  private refreshPeak(): void {
    const liveCount = this.liveRes.size + this.liveGcObjs.size;
    if (liveCount > this.peakLiveSemanticRes) {
      this.peakLiveSemanticRes = liveCount;
    }
    const fp =
      this.curPayload +
      this.curLinks +
      this.curHeaderTax +
      this.curSlack +
      this.curPadding;
    if (fp > this.peakFootprint || (fp === this.peakFootprint && this.curPayload > this.peakPayload)) {
      this.peakPayload = this.curPayload;
      this.peakLinks = this.curLinks;
      this.peakHeaderTax = this.curHeaderTax;
      this.peakSlack = this.curSlack;
      this.peakPadding = this.curPadding;
      this.peakFootprint = fp;
    }
  }

  private upsertRes(resId: number, next: ResourceBytes): void {
    const prev = this.liveRes.get(resId);
    if (prev !== undefined) this.subBytes(prev);
    this.liveRes.set(resId, next);
    this.addBytes(next);
  }

  onReleaseRes(resId: number): void {
    if (!this.active) return;
    const prev = this.liveRes.get(resId);
    if (prev === undefined) return;
    this.liveRes.delete(resId);
    this.subBytes(prev);
  }

  private blockIdOf(obj: object): number {
    let id = this.blockIds.get(obj);
    if (id === undefined) {
      id = this.nextBlockId++;
      this.blockIds.set(obj, id);
    }
    return id;
  }

  // ---- 分域语义分配与更新 -----------------------------------------------------

  /** new heap T / new heap fn（独立堆块：16B 分配器块头） */
  onHeapBoxAlloc(boxObj: object, resId: number, split: ValueByteSplit): void {
    if (!this.active) return;
    this.heapBoxes += 1;
    this.blockIdOf(boxObj);
    this.upsertRes(resId, {
      payload: split.payload,
      links: split.links,
      headerTax: 16,
      slack: 0,
      padding: split.padding,
    });
  }

  /** 动态 String 新建（核对确认项 2：仅 text.length > 0 计入 strBufs；静态字面量永不计入） */
  onStringAlloc(resId: number, text: string): void {
    if (!this.active || text.length === 0) return;
    this.strBufs += 1;
    this.upsertRes(resId, {
      payload: utf8ByteLength(text),
      links: 0,
      headerTax: 24 + 16,
      slack: 0,
      padding: 0,
    });
  }

  /** Vec 新建（Vec.new / Vec.with_capacity / Vec.clone） */
  onVecNew(
    vecObj: object,
    bufObj: object,
    resId: number,
    initCap: number,
    elemSizeHint: number,
    initialSplits: readonly ValueByteSplit[] = [],
  ): void {
    if (!this.active) return;
    this.vecInstances += 1;
    const blockId = this.blockIdOf(vecObj);
    this.bufToBlockId.set(bufObj, blockId);
    const simCap = Math.max(0, initCap, initialSplits.length);
    let elemSize = elemSizeHint > 0 ? elemSizeHint : 8;
    if (elemSizeHint <= 0 && initialSplits.length > 0) {
      elemSize = Math.max(1, initialSplits[0]!.slotStride);
    }
    this.bufElemSize.set(bufObj, elemSize);
    const st: VecSimState = {
      resId,
      blockId,
      simCap,
      elemSize,
      elemSplits: [...initialSplits],
      payloadSum: 0,
      linksSum: 0,
      paddingSum: 0,
    };
    for (const s of initialSplits) {
      st.payloadSum += s.payload;
      st.linksSum += s.links;
      st.paddingSum += s.padding;
    }
    this.vecStates.set(vecObj, st);
    this.syncVecBytes(st);
  }

  private syncVecBytes(st: VecSimState): void {
    const len = st.elemSplits.length;
    const headerTax = 24 + (st.simCap > 0 ? 16 : 0);
    const slack = Math.max(0, st.simCap - len) * st.elemSize;
    this.upsertRes(st.resId, {
      payload: st.payloadSum,
      links: st.linksSum,
      headerTax,
      slack,
      padding: st.paddingSum,
    });
  }

  private rebindVecBuf(st: VecSimState, newBufObj: object, newResId: number): void {
    const oldResId = st.resId;
    if (oldResId !== newResId) {
      const prev = this.liveRes.get(oldResId);
      if (prev !== undefined) {
        this.liveRes.delete(oldResId);
        this.liveRes.set(newResId, prev);
      }
      st.resId = newResId;
    }
    this.bufToBlockId.set(newBufObj, st.blockId);
    this.bufElemSize.set(newBufObj, st.elemSize);
  }

  /** Vec.push 旁路几何容量模型 + 缓冲 resId 迁移 */
  onVecPush(
    vecObj: object,
    newBufObj: object,
    newResId: number,
    oldLen: number,
    elemSplit: ValueByteSplit,
  ): void {
    if (!this.active) return;
    const st = this.vecStates.get(vecObj);
    if (st === undefined) return;
    if (st.elemSplits.length === 0 && elemSplit.slotStride > 0) {
      st.elemSize = elemSplit.slotStride;
    }
    if (oldLen + 1 > st.simCap) {
      st.simCap = Math.max(4, st.simCap * 2);
      this.simVecReallocs += 1;
      this.simVecCopiedElems += oldLen;
      this.abstractSteps += 1 + oldLen;
    } else {
      this.abstractSteps += 1;
    }
    st.elemSplits.push(elemSplit);
    st.payloadSum += elemSplit.payload;
    st.linksSum += elemSplit.links;
    st.paddingSum += elemSplit.padding;
    this.rebindVecBuf(st, newBufObj, newResId);
    this.syncVecBytes(st);
  }

  /** Vec.reserve 旁路几何容量模型 + 缓冲 resId 迁移 */
  onVecReserve(
    vecObj: object,
    newBufObj: object,
    newResId: number,
    oldLen: number,
    add: number,
  ): void {
    if (!this.active) return;
    const st = this.vecStates.get(vecObj);
    if (st === undefined) return;
    const need = oldLen + Math.max(0, add);
    if (need > st.simCap) {
      st.simCap = Math.max(need, st.simCap * 2);
      this.simVecReallocs += 1;
      this.simVecCopiedElems += oldLen;
      this.abstractSteps += oldLen;
    }
    this.rebindVecBuf(st, newBufObj, newResId);
    this.syncVecBytes(st);
  }

  /** Vec.extend_from_slice 旁路几何容量模型 + 缓冲 resId 迁移 */
  onVecExtend(
    vecObj: object,
    newBufObj: object,
    newResId: number,
    oldLen: number,
    addedSplits: readonly ValueByteSplit[],
  ): void {
    if (!this.active) return;
    const st = this.vecStates.get(vecObj);
    if (st === undefined) return;
    const add = addedSplits.length;
    const need = oldLen + add;
    if (need > st.simCap) {
      st.simCap = Math.max(need, st.simCap * 2);
      this.simVecReallocs += 1;
      this.simVecCopiedElems += oldLen;
      this.abstractSteps += oldLen;
    }
    for (const elemSplit of addedSplits) {
      st.elemSplits.push(elemSplit);
      st.payloadSum += elemSplit.payload;
      st.linksSum += elemSplit.links;
      st.paddingSum += elemSplit.padding;
      if (elemSplit.slotStride > st.elemSize) st.elemSize = elemSplit.slotStride;
    }
    this.rebindVecBuf(st, newBufObj, newResId);
    this.syncVecBytes(st);
  }

  /** Vec.insert 旁路几何容量模型 + 缓冲 resId 迁移 */
  onVecInsert(
    vecObj: object,
    newBufObj: object,
    newResId: number,
    oldLen: number,
    idx: number,
    elemSplit: ValueByteSplit,
  ): void {
    if (!this.active) return;
    const st = this.vecStates.get(vecObj);
    if (st === undefined) return;
    if (st.elemSplits.length === 0 && elemSplit.slotStride > 0) {
      st.elemSize = elemSplit.slotStride;
    }
    if (oldLen + 1 > st.simCap) {
      st.simCap = Math.max(4, st.simCap * 2);
      this.simVecReallocs += 1;
      this.simVecCopiedElems += oldLen;
      this.abstractSteps += 1 + oldLen;
    } else {
      this.abstractSteps += 1 + Math.max(0, oldLen - idx);
    }
    const pos = Math.max(0, Math.min(idx, st.elemSplits.length));
    st.elemSplits.splice(pos, 0, elemSplit);
    st.payloadSum += elemSplit.payload;
    st.linksSum += elemSplit.links;
    st.paddingSum += elemSplit.padding;
    this.rebindVecBuf(st, newBufObj, newResId);
    this.syncVecBytes(st);
  }

  /** Vec.clear：保持 simCap，清空元素并迁移内部重分配 resId */
  onVecClear(vecObj: object, newBufObj: object, newResId: number): void {
    if (!this.active) return;
    const st = this.vecStates.get(vecObj);
    if (st === undefined) return;
    st.elemSplits.length = 0;
    st.payloadSum = 0;
    st.linksSum = 0;
    st.paddingSum = 0;
    this.rebindVecBuf(st, newBufObj, newResId);
    this.syncVecBytes(st);
  }

  onVecPop(vecObj: object): void {
    if (!this.active) return;
    const st = this.vecStates.get(vecObj);
    if (st === undefined) return;
    const removed = st.elemSplits.pop();
    if (removed === undefined) return;
    st.payloadSum = Math.max(0, st.payloadSum - removed.payload);
    st.linksSum = Math.max(0, st.linksSum - removed.links);
    st.paddingSum = Math.max(0, st.paddingSum - removed.padding);
    this.syncVecBytes(st);
  }

  onVecRemove(vecObj: object, idx: number): void {
    if (!this.active) return;
    const st = this.vecStates.get(vecObj);
    if (st === undefined || idx < 0 || idx >= st.elemSplits.length) return;
    const [removed] = st.elemSplits.splice(idx, 1);
    if (removed === undefined) return;
    st.payloadSum = Math.max(0, st.payloadSum - removed.payload);
    st.linksSum = Math.max(0, st.linksSum - removed.links);
    st.paddingSum = Math.max(0, st.paddingSum - removed.padding);
    this.syncVecBytes(st);
  }

  onVecTruncate(vecObj: object, keep: number): void {
    if (!this.active) return;
    const st = this.vecStates.get(vecObj);
    if (st === undefined || keep >= st.elemSplits.length) return;
    const dropped = st.elemSplits.splice(Math.max(0, keep));
    for (const d of dropped) {
      st.payloadSum = Math.max(0, st.payloadSum - d.payload);
      st.linksSum = Math.max(0, st.linksSum - d.links);
      st.paddingSum = Math.max(0, st.paddingSum - d.padding);
    }
    this.syncVecBytes(st);
  }

  /** SlotBuf 新建（24B 容器头 + cap>0 时 16B 块头 + cap*1B 占用位图） */
  onSlotBufNew(sbObj: object, resId: number, cap: number, elemSizeHint: number): void {
    if (!this.active) return;
    this.slotBufs += 1;
    const blockId = this.blockIdOf(sbObj);
    const safeCap = Math.max(0, cap);
    const elemSize = elemSizeHint > 0 ? elemSizeHint : 8;
    const st: SlotBufSimState = {
      resId,
      blockId,
      cap: safeCap,
      elemSize,
      occupied: 0,
      slots: Array.from({ length: safeCap }, () => null),
      payloadSum: 0,
      linksSum: 0,
      paddingSum: 0,
    };
    this.slotBufStates.set(sbObj, st);
    this.syncSlotBufBytes(st);
  }

  private syncSlotBufBytes(st: SlotBufSimState): void {
    const headerTax = 24 + (st.cap > 0 ? 16 + st.cap : 0);
    const slack = Math.max(0, st.cap - st.occupied) * st.elemSize;
    this.upsertRes(st.resId, {
      payload: st.payloadSum,
      links: st.linksSum,
      headerTax,
      slack,
      padding: st.paddingSum,
    });
  }

  onSlotBufPut(sbObj: object, idx: number, split: ValueByteSplit): void {
    if (!this.active) return;
    const st = this.slotBufStates.get(sbObj);
    if (st === undefined || idx < 0 || idx >= st.cap) return;
    if (st.occupied === 0 && split.slotStride > 0) {
      st.elemSize = split.slotStride;
    }
    if (st.slots[idx] === null) {
      st.occupied += 1;
      st.slots[idx] = split;
      st.payloadSum += split.payload;
      st.linksSum += split.links;
      st.paddingSum += split.padding;
      this.syncSlotBufBytes(st);
    }
    this.recordContigAccess(st.blockId, idx * st.elemSize);
  }

  onSlotBufTake(sbObj: object, idx: number): void {
    if (!this.active) return;
    const st = this.slotBufStates.get(sbObj);
    if (st === undefined || idx < 0 || idx >= st.cap) return;
    const prev = st.slots[idx];
    if (prev !== null && prev !== undefined) {
      st.slots[idx] = null;
      st.occupied = Math.max(0, st.occupied - 1);
      st.payloadSum = Math.max(0, st.payloadSum - prev.payload);
      st.linksSum = Math.max(0, st.linksSum - prev.links);
      st.paddingSum = Math.max(0, st.paddingSum - prev.padding);
      this.syncSlotBufBytes(st);
    }
    this.recordContigAccess(st.blockId, idx * st.elemSize);
  }

  onSlotBufProbe(sbObj: object, idx: number): void {
    if (!this.active) return;
    const st = this.slotBufStates.get(sbObj);
    if (st === undefined || idx < 0 || idx >= st.cap) return;
    this.recordContigAccess(st.blockId, idx * st.elemSize);
  }

  /** new stack [n]T（16B 切片头，0B 堆分配器块头） */
  onStackAlloc(bufObj: object, resId: number, count: number, fillSplit: ValueByteSplit): void {
    if (!this.active) return;
    this.stackBufs += 1;
    this.stackSlots += count;
    const blockId = this.blockIdOf(bufObj);
    this.bufToBlockId.set(bufObj, blockId);
    this.bufElemSize.set(bufObj, Math.max(1, fillSplit.slotStride));
    this.upsertRes(resId, {
      payload: fillSplit.payload * count,
      links: fillSplit.links * count,
      headerTax: 16,
      slack: 0,
      padding: fillSplit.padding * count,
    });
  }

  /** BumpArena.new（实例头 24B + 全局表项 8B；每跨越 4096B bump 字节计 32B 块头） */
  onArenaNew(firstChunkObj: object, firstChunkResId: number): void {
    if (!this.active) return;
    this.arenaInstances += 1;
    this.arenaChunks += 1;
    this.blockIdOf(firstChunkObj);
    this.chunkSlotOffsets.set(firstChunkObj, []);
    this.chunkByteCursor.set(firstChunkObj, 0);
    const st: ArenaSimState = {
      anchorResId: firstChunkResId,
      bumpedBytes: 0,
      payloadSum: 0,
      linksSum: 0,
      paddingSum: 0,
    };
    this.arenaByChunk.set(firstChunkObj, st);
    this.syncArenaBytes(st);
  }

  private syncArenaBytes(st: ArenaSimState): void {
    const chunkHeaders =
      st.bumpedBytes > 0 ? Math.floor((st.bumpedBytes - 1) / ARENA_CHUNK_STRIDE) + 1 : 0;
    const headerTax = 24 + 8 + chunkHeaders * 32;
    this.upsertRes(st.anchorResId, {
      payload: st.payloadSum,
      links: st.linksSum,
      headerTax,
      slack: 0,
      padding: st.paddingSum,
    });
  }

  /** Arena 内部对象/切片槽分配（记录顺序 bump 字节偏移用于 L1/L2 局部性判定） */
  onArenaBumpSlot(chunkObj: object, slot: number, split: ValueByteSplit): void {
    if (!this.active) return;
    const st = this.arenaByChunk.get(chunkObj);
    const cursor = this.chunkByteCursor.get(chunkObj) ?? 0;
    const stride = Math.max(1, split.slotStride);
    const offsets = this.chunkSlotOffsets.get(chunkObj);
    if (offsets !== undefined) offsets[slot] = cursor;
    this.chunkByteCursor.set(chunkObj, cursor + stride);
    this.arenaBytes += stride;
    if (st !== undefined) {
      st.bumpedBytes += stride;
      st.payloadSum += split.payload;
      st.linksSum += split.links;
      st.paddingSum += split.padding;
      this.syncArenaBytes(st);
    }
  }

  /** Arena 内部字符串分配（不计 strBufs，仅累计 arenaBytes 与 Arena 载荷） */
  onArenaBumpStr(chunkObj: object, text: string): void {
    if (!this.active || text.length === 0) return;
    const bytes = utf8ByteLength(text);
    const cursor = this.chunkByteCursor.get(chunkObj) ?? 0;
    this.chunkByteCursor.set(chunkObj, cursor + bytes);
    this.arenaBytes += bytes;
    const st = this.arenaByChunk.get(chunkObj);
    if (st !== undefined) {
      st.bumpedBytes += bytes;
      st.payloadSum += bytes;
      this.syncArenaBytes(st);
    }
  }

  /** newHandle（16B HandleTable 表项 + 16B 独立堆块头 = 32B 块头税） */
  onHandleAlloc(resObj: object, resId: number, reused: boolean, split: ValueByteSplit): void {
    if (!this.active) return;
    if (reused) this.handleReusedSlots += 1;
    else this.handleFreshSlots += 1;
    this.blockIdOf(resObj);
    this.upsertRes(resId, {
      payload: split.payload,
      links: split.links,
      headerTax: 16 + 16,
      slack: 0,
      padding: split.padding,
    });
  }

  /** gcAlloc（16B GC 对象头 + 16B 独立堆块头 = 32B 块头税） */
  onGcAlloc(gcObj: object, objId: number, split: ValueByteSplit): void {
    if (!this.active) return;
    this.gcObjs += 1;
    this.blockIdOf(gcObj);
    const b: ResourceBytes = {
      payload: split.payload,
      links: split.links,
      headerTax: 16 + 16,
      slack: 0,
      padding: split.padding,
    };
    const prev = this.liveGcObjs.get(objId);
    if (prev !== undefined) this.subBytes(prev);
    this.liveGcObjs.set(objId, b);
    this.addBytes(b);
  }

  /** gc 对象死亡释放（RC 归零与两遍清扫 commitWhiteObj 双路径统一调用） */
  onGcFree(objId: number): void {
    if (!this.active) return;
    const prev = this.liveGcObjs.get(objId);
    if (prev === undefined) return;
    this.liveGcObjs.delete(objId);
    this.subBytes(prev);
  }

  // ---- T1 流量与安全检查 ------------------------------------------------------

  onAggCopyInstance(): void {
    if (!this.active) return;
    this.aggCopyInstances += 1;
  }

  onAggCopyFields(count: number): void {
    if (!this.active) return;
    this.aggCopyFields += count;
  }

  onExplicitClone(): void {
    if (!this.active) return;
    this.explicitClones += 1;
  }

  onUserDropHook(): void {
    if (!this.active) return;
    this.userDropHooks += 1;
  }

  onHandleGuardAcquire(): void {
    if (!this.active) return;
    this.handleGuardAcquires += 1;
  }

  onArenaRtCheck(): void {
    if (!this.active) return;
    this.arenaRtChecks += 1;
  }

  onFenceBorrow(): void {
    if (!this.active) return;
    this.fenceBorrows += 1;
  }

  onGcGuardEnter(hasKa: boolean, hasKb: boolean): void {
    if (!this.active) return;
    if (hasKa) this.gcKaGuards += 1;
    if (hasKb) this.gcKbGuards += 1;
  }

  onGcKbCheck(): void {
    if (!this.active) return;
    this.gcKbGuards += 1;
  }

  onBoundsCheck(): void {
    if (!this.active) return;
    this.boundsChecks += 1;
  }

  // ---- T1 四级访存拓扑（8 槽 64B LRU 窗口 + 4 槽连续流步进表） ----------------

  private lookupAndTouchWindow(blockId: number, line64: number): boolean {
    for (let i = 0; i < this.window.length; i++) {
      const slot = this.window[i]!;
      if (slot.blockId === blockId && slot.line64 === line64) {
        if (i > 0) {
          this.window.splice(i, 1);
          this.window.unshift(slot);
        }
        return true;
      }
    }
    this.window.unshift({ blockId, line64 });
    if (this.window.length > LRU_WINDOW_CAP) this.window.pop();
    return false;
  }

  private checkAndTouchStream(blockId: number, line64: number): boolean {
    for (let i = 0; i < this.streams.length; i++) {
      const s = this.streams[i]!;
      if (s.blockId === blockId) {
        const isAdj = Math.abs(line64 - s.lastLine64) === 1;
        s.lastLine64 = line64;
        if (i > 0) {
          this.streams.splice(i, 1);
          this.streams.unshift(s);
        }
        return isAdj;
      }
    }
    this.streams.unshift({ blockId, lastLine64: line64 });
    if (this.streams.length > STREAM_TABLE_CAP) this.streams.pop();
    return false;
  }

  private recordContigAccess(blockId: number, byteOffset: number): void {
    const line64 = Math.floor(Math.max(0, byteOffset) / CACHE_LINE_BYTES);
    const hitWin = this.lookupAndTouchWindow(blockId, line64);
    const isAdj = this.checkAndTouchStream(blockId, line64);
    if (hitWin || isAdj) {
      this.l1WindowOrSeqHits += 1;
    } else {
      this.l2ContigRandomJumps += 1;
    }
  }

  /** Vec / []T / stackbuf 连续缓冲下标访存 */
  onContigBufAccess(bufOrVecObj: object, index: number, elemSizeFallback = 8): void {
    if (!this.active) return;
    const blockId = this.bufToBlockId.get(bufOrVecObj) ?? this.blockIdOf(bufOrVecObj);
    const elemSize = this.bufElemSize.get(bufOrVecObj) ?? Math.max(1, elemSizeFallback);
    this.recordContigAccess(blockId, Math.max(0, index) * elemSize);
  }

  /** 定长数组 [N]T 连续下标访存 */
  onFixedArrayAccess(arrHostObj: object, index: number, elemSize: number): void {
    if (!this.active) return;
    const blockId = this.blockIdOf(arrHostObj);
    this.recordContigAccess(blockId, Math.max(0, index) * Math.max(1, elemSize));
  }

  /** Arena 块内槽位访存（同 chunk 内按 bump 偏移连续步进，跨 chunk 视作新块） */
  onArenaSlotAccess(chunkObj: object, slot: number): void {
    if (!this.active) return;
    const blockId = this.blockIdOf(chunkObj);
    const offsets = this.chunkSlotOffsets.get(chunkObj);
    const byteOffset = offsets?.[slot] ?? Math.max(0, slot) * 8;
    this.recordContigAccess(blockId, byteOffset);
  }

  /** 独立 heap Box / GcObj / 堆闭包环境盒的单跳指针解引用 */
  onSingleHopAccess(targetObj: object): void {
    if (!this.active) return;
    const blockId = this.blockIdOf(targetObj);
    if (this.lookupAndTouchWindow(blockId, 0)) {
      this.l1WindowOrSeqHits += 1;
    } else {
      this.l3SingleHopChases += 1;
    }
  }

  /** handleGet 成功借出时的句柄表双跳间接寻址 */
  onHandleGetSuccessAccess(handleResObj: object): void {
    if (!this.active) return;
    const blockId = this.blockIdOf(handleResObj);
    if (this.lookupAndTouchWindow(blockId, 0)) {
      this.l1WindowOrSeqHits += 1;
    } else {
      this.l4DoubleHopHandleChases += 1;
    }
  }
}
