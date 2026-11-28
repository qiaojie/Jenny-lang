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
  type Loc,
  type Value,
} from "./jrt.ts";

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

export interface GcDomainOptions {
  readonly gcRcMax?: number;
  readonly gcGenMax?: number;
  readonly gcKbReadMax?: number;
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
  domain.accessTable.clear();
  domain.activeGuards.length = 0;
  domain.pendingFree.length = 0;
  domain.destroyQueue.length = 0;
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
    site,
    domain,
    isFn,
    rc: 1,
    flags: 0,
    weakEntryIdx: -1,
    cell,
  };
  domain.liveObjs.add(obj);
  domain.allObjs.push(obj);
  return { k: "gc", obj };
}

/** 强引用递增（GC-D1 / GC-D2 / FC-2）：触达 rcMax 时原子撤回并抛可恢复级 REFCOUNT_OVERFLOW */
export function gcRetain(ref: GcRefV, site: string): GcRefV {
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
  gcRetain(ref, site);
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
  void host;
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
  if (hadOld) host.dropValue(old, site);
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
  return { k: "gc_weak", entryIdx: idx, gen: wt.entries[idx]!.gen, domain: obj.domain };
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
  entry.obj = null;
  obj.weakEntryIdx = -1;
  if (entry.gen < wt.genMax) {
    entry.gen += 1;
    wt.free.push(idx);
  } else {
    entry.retired = true;
  }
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
export function gcWeakUpgrade(w: GcWeakV | null, currentDomain: JnGcHeapDomain, site: string): GcRefV | null {
  if (w === null || w.entryIdx === JN_GC_WEAK_NULL_IDX) return null;
  if (w.domain !== currentDomain || w.domain.closed) {
    throw new Violation("UAF", `gc(weak) 所属托管堆域 #${w.domain.id} 已关闭或不匹配当前域 #${currentDomain.id}`, site);
  }
  const entry = w.domain.weakTable.entries[w.entryIdx];
  if (entry === undefined || entry.obj === null || entry.gen !== w.gen || (entry.obj.flags & JN_GC_FLAG_DEAD) !== 0) {
    normWeakSlot(w);
    return null;
  }
  return gcRetain({ k: "gc", obj: entry.obj }, site);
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
