// ============================================================================
// runtime/arena_rt —— Arena 抽象机运行期本体（next/04、next/08、P-35）
//
// 职责：
//   - 全局分段表 `GlobalArenaTable`（单线程单例、LIFO 复用、`owner_domain`、R1 先增后判 `gen` 饱和退役）
//   - 首块头部侧表 `ArenaHeader`（`active_muts` / `active_reads` / `active_slice_reads` 区间求交）
//   - 可观测块释放 `ArenaChunk`（释放后置 `freed = true` + `cell.dead = true` 且零钩子不调 `dropValue`）
//   - `BumpArenaV` / `ArenaPtrV` / `ArenaGuardV` / `ArenaStaleEvent`
//   - 全部默认轨 / 可选轨 / `@safe` 直访轨运行期操作与冲突分流（R2 严格规范三条件谓词）
// 依赖边界：只 import `./jrt.ts` 基础类型与错误类，零 `verify/` 依赖。
// ============================================================================

import {
  BUILTIN_ALLOC_CAP,
  Cell,
  Fault,
  Res,
  TypeConfusion,
  Violation,
  isInt,
  isLoc,
  resolveRecKey,
  type Loc,
  type Rec,
  type ResV,
  type StrBuf,
  type Value,
  type View,
} from "./jrt.ts";
import type { ArenaOpKind } from "../src/core/arena_access.ts";

// ---------------------------------------------------------------------------
// 数据结构与抽象机表示（设计卡 §2.2）
// ---------------------------------------------------------------------------

export interface ArenaObjId {
  readonly chunkId: number;
  readonly slot: number;
}

export interface ArenaSliceInterval {
  /** 空切片（`chunk === null`）记 -1，不与任何槽位求交 */
  readonly chunkId: number;
  readonly lo: number;
  readonly hi: number;
}

export interface ArenaStrBuf extends StrBuf {
  readonly chunk: ArenaChunk;
  freed: boolean;
}

export interface ArenaChunk {
  readonly id: number;
  readonly res: Res;
  readonly cells: Cell[];
  readonly strBufs: ArenaStrBuf[];
  freed: boolean;
}

export interface ArenaHeader {
  readonly idx: number;
  readonly gen: number;
  readonly chunks: ArenaChunk[];
  readonly activeMuts: ArenaObjId[];
  readonly activeReads: ArenaObjId[];
  readonly activeSliceReads: ArenaSliceInterval[];
  /** P-38 Q13：整段可写切片借用 `s.get_mut()?` 登记的活跃可写区间表（全入口按区间反向求交） */
  readonly activeSliceMuts: ArenaSliceInterval[];
}

export interface ArenaEntry {
  ownerDomain: bigint;
  gen: number;
  borrow: number;
  pending: boolean;
  prevOwned: number;
  nextOwned: number;
  head: ArenaHeader | null;
  pendingHead: ArenaHeader | null;
  state: "Free" | "Live" | "Pending" | "Retired";
}

export interface BumpArenaV {
  readonly k: "arena";
  readonly res: Res;
  readonly idx: number;
  readonly gen: number;
  readonly head: ArenaHeader;
}

export interface ArenaPtrV {
  readonly k: "arena_ptr";
  readonly mut: boolean;
  readonly sub: "obj" | "str" | "slice";
  readonly idx: number;
  readonly gen: number;
  readonly chunk: ArenaChunk | null;
  readonly strBuf: ArenaStrBuf | null;
  readonly base: number;
  readonly len: number;
  readonly elemType: string;
}

export interface ArenaSliceMutInfo {
  readonly idx: number;
  readonly gen: number;
  readonly header: ArenaHeader;
  readonly chunk: ArenaChunk | null;
  readonly base: number;
}

export interface ArenaSliceElemInfo {
  readonly idx: number;
  readonly gen: number;
  readonly header: ArenaHeader;
  readonly chunk: ArenaChunk;
  readonly slot: number;
}

export interface ArenaGuardV {
  readonly k: "guard";
  readonly chan: "arena";
  readonly mode: "read" | "mut";
  readonly arenaKind: "obj_read" | "obj_mut" | "slice_read" | "slice_mut";
  readonly res: Res;
  readonly at: Loc;
  readonly view: View | null;
  readonly idx: number;
  readonly gen0: number;
  readonly header: ArenaHeader;
  readonly objId: ArenaObjId | null;
  readonly sliceSpan: ArenaSliceInterval | null;
  readonly elidedBorrow?: boolean;
}

export interface ArenaStaleEvent {
  readonly fault: "ARENA_STALE_ACCESS";
  readonly site: string;
  readonly idx: number | "null";
  readonly gen: number | null;
  readonly tableGen: number | null;
  readonly reason: "null" | "stale_gen" | "domain_mismatch" | "invalid_idx";
  readonly safeSite: string | null;
  readonly safeReason: string | null;
}

export type ArenaTrack = "default_err" | "default_opt" | "safe_direct";

export interface ArenaAccessOpts {
  readonly index?: Value;
  readonly fieldPath?: readonly string[];
  readonly rhs?: Value;
  readonly compoundOp?: string;
  readonly safeSite?: string | null;
  readonly safeReason?: string | null;
  readonly elideCheck?: boolean;
  readonly elideBorrow?: boolean;
}

export interface ArenaTableOptions {
  readonly arenaGenCap?: number;
  readonly arenaBorrowCap?: number;
  readonly arenaAllocCap?: number;
}

/** 宿主 Runtime 向 arena_rt 暴露的最小原语接口（解耦循环依赖） */
export interface ArenaHost {
  readonly atab: GlobalArenaTable;
  readonly arenaFaultEvents: ArenaStaleEvent[];
  readonly dropValueCalls: number;
  readonly userDropHookCalls: number;
  nextCellId(): number;
  newRes(kind: "arena" | "arena_chunk" | "guard", type: string, site: string): Res;
  release(r: Res, what: string, site: string): void;
  assertion(msg: string): never;
  val(v: Value, site: string): Value;
  deref(v: Value, site: string): Value;
  copy(v: Value): Value;
  ok(v: Value): ResV;
  err(v: Value): ResV;
  enumv(t: string, v: string, p: Value[]): Value;
  int(v: bigint, w: "isize" | "usize" | "i64" | "u64" | null): Value;
  text(v: Value, site: string): string;
  field(v: Value, name: string, site: string): Value;
  lwrite(l: Loc, v: Value, site: string): void;
  lread(l: Loc, site: string): Value;
  binop(op: string, a: Value, b: Value, site: string): Value;
  viewCellsOf(v: Value, site: string): readonly Cell[];
  checkStrBoundary(bytes: Uint8Array, lo: number, hi: number, site: string): void;
  utf8Encode(txt: string): Uint8Array;
  coerceSlot(v: Value, ty: string | null, site: string): Value;
  coerceCellWrite(c: Cell, v: Value, site: string): Value;
  coerceFieldWrite(r: Rec, key: string, v: Value, site: string): Value;
  recOfVal(v: Value, site: string): Rec;
  /** JrtProfiler 切片 A1 旁路只读回调（默认未挂载，零常态开销） */
  readonly onProfArenaNew?: (firstChunk: ArenaChunk) => void;
  readonly onProfArenaBumpSlot?: (chunk: ArenaChunk, slot: number, val: Value) => void;
  readonly onProfArenaBumpStr?: (chunk: ArenaChunk, text: string) => void;
  readonly onProfArenaCheck?: () => void;
  readonly onProfArenaAccess?: (chunk: ArenaChunk, slot: number) => void;
  readonly onProfBoundsCheck?: () => void;
  /** P-38 Q16：仅在 get_mut() 产出的 mut []T 视图上挂视图间独占标签树根（不建 ArenaChunk 重复宿主表，不抢先 active_slice_muts） */
  readonly attachArenaMutViewTag?: (view: View, site: string) => void;
}

// 单次分配安全上限与前置条件校验统一复用 `./jrt.ts` 的 `BUILTIN_ALLOC_CAP` 与 `checkBuiltinPreconditions`（G-37 / D278）

// ---------------------------------------------------------------------------
// 全局分段 ArenaTable（单线程抽象机，挂载在 Runtime 实例上，零模块级状态）
// ---------------------------------------------------------------------------

export type ArenaTableMetaState = "Active" | "Released" | "Retained";

export class GlobalArenaTable {
  readonly entries: ArenaEntry[] = [];
  /** 本地确定性 LIFO 空闲表项栈（next/04 §3.2） */
  readonly free: number[] = [];
  ownedArenaHead = -1;
  currentDomainId = 1n;
  /** S2.7-2（next/03 §12 第 7 步 / K7-D9）：本域 arena 表元数据状态 */
  arenaTableMeta: ArenaTableMetaState = "Active";
  readonly genCap: number;
  readonly borrowCap: number;
  readonly allocCap: number;
  nextChunkId = 1;
  allocatedUnits = 0;

  constructor(opts: ArenaTableOptions = {}) {
    this.genCap = opts.arenaGenCap ?? 0xffff_ffff;
    this.borrowCap = opts.arenaBorrowCap ?? 0xffff_ffff;
    this.allocCap = opts.arenaAllocCap ?? Number.POSITIVE_INFINITY;
  }

  /** S2.7-2：新域启动时切换归属域并复位本域元数据状态 */
  beginDomain(domainId: bigint): void {
    this.currentDomainId = domainId;
    this.arenaTableMeta = "Active";
  }

  /** S2.7-2（next/03 §12 第 7 步 / K7-D9）：按防御保留闭包是否可达 BumpArena 分流释放或保留 arena 表元数据 */
  finishDomainMetadata(retain: boolean): "Released" | "Retained" {
    this.arenaTableMeta = retain ? "Retained" : "Released";
    return this.arenaTableMeta;
  }

  /** 仅限 `jrt_tests` 测试异域失配与撤回变异 M2 */
  setDomainForTest(id: bigint): void {
    this.currentDomainId = id;
  }

  /** 仅限 `jrt_tests` 对单个表项注入异域归属 */
  setEntryOwnerForTest(idx: number, id: bigint): void {
    const e = this.entries[idx];
    if (e === undefined) throw new Error(`jrt 测试钩子：表项 ${idx} 不存在`);
    e.ownerDomain = id;
  }

  getEntryForTest(idx: number): ArenaEntry | undefined {
    return this.entries[idx];
  }
}

// ---------------------------------------------------------------------------
// 类型守卫与区间求交工具
// ---------------------------------------------------------------------------

export function isBumpArena(v: Value): v is BumpArenaV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "arena";
}

export function isArenaPtr(v: Value): v is ArenaPtrV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "arena_ptr";
}

export function isArenaGuard(v: Value): v is ArenaGuardV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "guard" && v.chan === "arena";
}

function objIdEq(a: ArenaObjId, b: ArenaObjId): boolean {
  return a.chunkId === b.chunkId && a.slot === b.slot;
}

function objIntersectsSlice(obj: ArenaObjId, span: ArenaSliceInterval): boolean {
  return span.chunkId >= 0 && obj.chunkId === span.chunkId && obj.slot >= span.lo && obj.slot < span.hi;
}

function sliceIntersectsSlice(a: ArenaSliceInterval, b: ArenaSliceInterval): boolean {
  return a.chunkId >= 0 && b.chunkId >= 0 && a.chunkId === b.chunkId && a.lo < b.hi && b.lo < a.hi;
}

function hasReadConflictForObj(h: ArenaHeader, id: ArenaObjId): boolean {
  return (
    h.activeMuts.some((m) => objIdEq(m, id)) ||
    h.activeSliceMuts.some((s) => objIntersectsSlice(id, s))
  );
}

function hasReadConflictForSlice(h: ArenaHeader, span: ArenaSliceInterval): boolean {
  return (
    span.chunkId >= 0 &&
    (h.activeMuts.some((m) => objIntersectsSlice(m, span)) ||
      h.activeSliceMuts.some((s) => sliceIntersectsSlice(s, span)))
  );
}

export function hasWriteConflictForObj(h: ArenaHeader, id: ArenaObjId): boolean {
  return (
    h.activeMuts.some((m) => objIdEq(m, id)) ||
    h.activeReads.some((r) => objIdEq(r, id)) ||
    h.activeSliceReads.some((s) => objIntersectsSlice(id, s)) ||
    h.activeSliceMuts.some((s) => objIntersectsSlice(id, s))
  );
}

function hasWriteConflictForSlice(h: ArenaHeader, span: ArenaSliceInterval): boolean {
  return (
    span.chunkId >= 0 &&
    (h.activeMuts.some((m) => objIntersectsSlice(m, span)) ||
      h.activeReads.some((r) => objIntersectsSlice(r, span)) ||
      h.activeSliceReads.some((s) => sliceIntersectsSlice(s, span)) ||
      h.activeSliceMuts.some((s) => sliceIntersectsSlice(s, span)))
  );
}

function removeObjFromMultiset(arr: ArenaObjId[], id: ArenaObjId): boolean {
  // LIFO 优先从栈顶向栈底按值匹配摘除（RF-7，同时天然支持乱序摘除）
  for (let i = arr.length - 1; i >= 0; i--) {
    if (objIdEq(arr[i]!, id)) {
      arr.splice(i, 1);
      return true;
    }
  }
  return false;
}

function removeSliceFromMultiset(arr: ArenaSliceInterval[], span: ArenaSliceInterval): boolean {
  for (let i = arr.length - 1; i >= 0; i--) {
    const s = arr[i]!;
    if (s.chunkId === span.chunkId && s.lo === span.lo && s.hi === span.hi) {
      arr.splice(i, 1);
      return true;
    }
  }
  return false;
}

function chargeAlloc(atab: GlobalArenaTable, units: number, site: string): void {
  if (atab.allocatedUnits + units > atab.allocCap) {
    throw new Fault("OUT_OF_MEMORY", `Arena 分配超限（已用 ${atab.allocatedUnits} + 需 ${units} > 上限 ${atab.allocCap}）`, site);
  }
  atab.allocatedUnits += units;
}

// ---------------------------------------------------------------------------
// BumpArena 创建、分配与销毁（含 R1 先增后判退役与 FC-8 零钩子断言）
// ---------------------------------------------------------------------------

export function arenaNew(host: ArenaHost, capVal: Value, site: string): BumpArenaV {
  const cv = host.val(capVal, site);
  if (!isInt(cv)) {
    throw new TypeConfusion(`jrt：BumpArena.new(cap) 期望整数容量，得到 ${typeof cv} @${site}`);
  }
  const atab = host.atab;
  const initUnits = cv.v > BigInt(BUILTIN_ALLOC_CAP) ? BUILTIN_ALLOC_CAP : Number(cv.v);
  chargeAlloc(atab, Math.max(1, initUnits > 0 ? 1 : 0), site);

  let idx: number;
  let entry: ArenaEntry;
  if (atab.free.length > 0) {
    idx = atab.free.pop()!;
    entry = atab.entries[idx]!;
    if (entry.state !== "Free") {
      host.assertion(`Arena freelist 弹出非 Free 表项 idx=${idx}（state=${entry.state}）@${site}`);
    }
    if (entry.gen >= atab.genCap) {
      host.assertion(`Arena freelist 弹出已饱和退役表项 idx=${idx}（gen=${entry.gen} >= ${atab.genCap}）@${site}`);
    }
  } else {
    idx = atab.entries.length;
    entry = {
      ownerDomain: 0n,
      gen: 0,
      borrow: 0,
      pending: false,
      prevOwned: -1,
      nextOwned: -1,
      head: null,
      pendingHead: null,
      state: "Free",
    };
    atab.entries.push(entry);
  }

  const chunk: ArenaChunk = {
    id: atab.nextChunkId++,
    res: host.newRes("arena_chunk", "ArenaChunk", site),
    cells: [],
    strBufs: [],
    freed: false,
  };
  const header: ArenaHeader = {
    idx,
    gen: entry.gen,
    chunks: [chunk],
    activeMuts: [],
    activeReads: [],
    activeSliceReads: [],
    activeSliceMuts: [],
  };

  entry.ownerDomain = atab.currentDomainId;
  entry.borrow = 0;
  entry.pending = false;
  entry.head = header;
  entry.pendingHead = null;
  entry.state = "Live";

  // 插入当前域活跃 Arena 双向链表头
  entry.prevOwned = -1;
  entry.nextOwned = atab.ownedArenaHead;
  if (atab.ownedArenaHead >= 0) {
    const oldHead = atab.entries[atab.ownedArenaHead];
    if (oldHead !== undefined) oldHead.prevOwned = idx;
  }
  atab.ownedArenaHead = idx;

  const res = host.newRes("arena", "BumpArena", site);
  host.onProfArenaNew?.(chunk);
  return { k: "arena", res, idx, gen: entry.gen, head: header };
}

function unlinkOwnedArena(atab: GlobalArenaTable, idx: number, entry: ArenaEntry): void {
  if (entry.prevOwned >= 0) {
    const prev = atab.entries[entry.prevOwned];
    if (prev !== undefined) prev.nextOwned = entry.nextOwned;
  } else if (atab.ownedArenaHead === idx) {
    atab.ownedArenaHead = entry.nextOwned;
  }
  if (entry.nextOwned >= 0) {
    const next = atab.entries[entry.nextOwned];
    if (next !== undefined) next.prevOwned = entry.prevOwned;
  }
  entry.prevOwned = -1;
  entry.nextOwned = -1;
}

/** 释放 Arena 全部底层块（FC-4 可观测释放 + FC-8 零钩子不调 dropValue 断言） */
export function freeArenaChunks(host: ArenaHost, header: ArenaHeader, site: string): void {
  const beforeDrop = host.dropValueCalls;
  const beforeHook = host.userDropHookCalls;
  for (const chunk of header.chunks) {
    if (chunk.freed) {
      throw new Violation("DOUBLE_DROP", `Arena 底层块 #${chunk.id}（分配于 ${chunk.res.site}）被重复释放`, site);
    }
    chunk.freed = true;
    for (const c of chunk.cells) {
      // 严禁调用 dropValue(c.value)：ArenaStorable ⟹ TrivialCopy，域销毁零用户代码
      c.dead = true;
      c.state = "moved";
      c.gen++;
    }
    for (const sb of chunk.strBufs) {
      sb.freed = true;
    }
    host.release(chunk.res, "arena_chunk", site);
  }
  if (host.dropValueCalls !== beforeDrop || host.userDropHookCalls !== beforeHook) {
    host.assertion(
      `FC-8 违例：Arena 块释放期间触发了 dropValue（+${host.dropValueCalls - beforeDrop}）或用户 drop 钩子（+${host.userDropHookCalls - beforeHook}）@${site}`,
    );
  }
}

/** `BumpArena` 销毁三步协议（next/04 §2 + R1 先增后判退役） */
export function dropBumpArena(host: ArenaHost, v: BumpArenaV, site: string): void {
  if (!v.res.live) {
    throw new Violation("DOUBLE_DROP", `BumpArena（分配于 ${v.res.site}）被重复析构`, site);
  }
  host.release(v.res, "arena", site);

  const atab = host.atab;
  const entry = atab.entries[v.idx];
  if (entry === undefined || entry.state !== "Live" || entry.gen !== v.gen || entry.gen >= atab.genCap) {
    host.assertion(
      `FC-11：BumpArena 析构时表项不变量破损 idx=${v.idx} v.gen=${v.gen} entry.gen=${entry?.gen} state=${entry?.state} @${site}`,
    );
  }
  unlinkOwnedArena(atab, v.idx, entry);

  // 第 1 步（R1）：先 gen++，递增后达到 genCap 即永久退役（绝不归还 freelist）
  entry.gen++;
  const retired = entry.gen >= atab.genCap;

  if (entry.borrow === 0) {
    // 第 2 步：无活跃读者，立即释放全部块并归还或退役表项
    freeArenaChunks(host, v.head, site);
    entry.head = null;
    entry.ownerDomain = 0n;
    if (retired) {
      entry.state = "Retired";
    } else {
      entry.state = "Free";
      atab.free.push(v.idx);
    }
  } else {
    // 第 3 步：仍有派生借用存活，挂入 Pending 延迟释放（gen 已在第 1 步递增，新访问必判失效）
    entry.pending = true;
    entry.pendingHead = v.head;
    entry.head = null;
    entry.state = "Pending";
  }
}

function liveArenaOf(host: ArenaHost, aVal: Value, site: string): BumpArenaV {
  const v = host.deref(host.val(aVal, site), site);
  if (!isBumpArena(v)) {
    throw new TypeConfusion(`jrt：期望 BumpArena，得到 ${v === null ? "null" : typeof v === "object" && "k" in v ? v.k : typeof v} @${site}`);
  }
  if (!v.res.live) {
    throw new Violation("UAF", `BumpArena（分配于 ${v.res.site}）已销毁`, site);
  }
  return v;
}

function currentChunk(arena: BumpArenaV, site: string): ArenaChunk {
  const ch = arena.head.chunks[arena.head.chunks.length - 1];
  if (ch === undefined || ch.freed) {
    throw new Violation("UAF", `BumpArena（idx=${arena.idx}）底层块已释放`, site);
  }
  return ch;
}

/** `new arena(a) T { … }`：在当前块分配单对象槽，产出 `arena(mut) T` 胖指针 */
export function arenaAllocObj(
  host: ArenaHost,
  aVal: Value,
  typeName: string,
  val: Value,
  site: string,
  innerTy: string | null = null,
): ArenaPtrV {
  const arena = liveArenaOf(host, aVal, site);
  chargeAlloc(host.atab, 1, site);
  const chunk = currentChunk(arena, site);
  const slot = chunk.cells.length;
  const coerced = innerTy !== null ? host.coerceSlot(val, innerTy, site) : val;
  const cell = new Cell(host.nextCellId(), `arena<${typeName}>#${slot}`, coerced, "alive", false, site, innerTy);
  chunk.cells.push(cell);
  host.onProfArenaBumpSlot?.(chunk, slot, coerced);
  return {
    k: "arena_ptr",
    mut: true,
    sub: "obj",
    idx: arena.idx,
    gen: arena.gen,
    chunk,
    strBuf: null,
    base: slot,
    len: 1,
    elemType: typeName,
  };
}

/** `a.alloc_str(s)`：空串不分配块内存但保留 `{ idx, gen }`，非空拷贝文本入当前块 */
export function arenaAllocStr(host: ArenaHost, aVal: Value, sVal: Value, site: string): ArenaPtrV {
  const arena = liveArenaOf(host, aVal, site);
  const txt = host.text(sVal, site);
  const bytes = host.utf8Encode(txt);
  if (bytes.length === 0) {
    return {
      k: "arena_ptr",
      mut: false,
      sub: "str",
      idx: arena.idx,
      gen: arena.gen,
      chunk: null,
      strBuf: null,
      base: 0,
      len: 0,
      elemType: "str",
    };
  }
  chargeAlloc(host.atab, bytes.length, site);
  const chunk = currentChunk(arena, site);
  const sb: ArenaStrBuf = { res: chunk.res, text: txt, bytes, chunk, freed: false };
  chunk.strBufs.push(sb);
  host.onProfArenaBumpStr?.(chunk, txt);
  return {
    k: "arena_ptr",
    mut: false,
    sub: "str",
    idx: arena.idx,
    gen: arena.gen,
    chunk,
    strBuf: sb,
    base: 0,
    len: bytes.length,
    elemType: "str",
  };
}

/** `a.alloc_slice(src)` / `a.alloc_slice_mut(src)` */
export function arenaAllocSlice(
  host: ArenaHost,
  aVal: Value,
  srcVal: Value,
  mut: boolean,
  site: string,
): ArenaPtrV {
  const arena = liveArenaOf(host, aVal, site);
  const srcCells = host.viewCellsOf(srcVal, site);
  const n = srcCells.length;
  if (n === 0) {
    return {
      k: "arena_ptr",
      mut,
      sub: "slice",
      idx: arena.idx,
      gen: arena.gen,
      chunk: null,
      strBuf: null,
      base: 0,
      len: 0,
      elemType: "?",
    };
  }
  chargeAlloc(host.atab, n, site);
  const chunk = currentChunk(arena, site);
  const base = chunk.cells.length;
  for (let i = 0; i < n; i++) {
    const sc = srcCells[i]!;
    const copied = host.copy(host.lread({ k: "loc", cell: sc, gen: sc.gen, path: [] }, site));
    chunk.cells.push(new Cell(host.nextCellId(), `arena_slice[${i}]`, copied, "alive", false, site));
    host.onProfArenaBumpSlot?.(chunk, base + i, copied);
  }
  return {
    k: "arena_ptr",
    mut,
    sub: "slice",
    idx: arena.idx,
    gen: arena.gen,
    chunk,
    strBuf: null,
    base,
    len: n,
    elemType: "?",
  };
}

/** `a.alloc_slice_fill(n, fill)`：`n < 0` 或超上限由 `Runtime.builtin` 入口统一报 `BAD_LENGTH`（G-37） */
export function arenaAllocSliceFill(
  host: ArenaHost,
  aVal: Value,
  nVal: Value,
  fillVal: Value,
  site: string,
): ArenaPtrV {
  const arena = liveArenaOf(host, aVal, site);
  const nv = host.val(nVal, site);
  if (!isInt(nv)) {
    throw new TypeConfusion(`jrt：alloc_slice_fill 长度参数期望整数 @${site}`);
  }
  const n = Number(nv.v);
  const fill = host.val(fillVal, site);
  if (n === 0) {
    return {
      k: "arena_ptr",
      mut: true,
      sub: "slice",
      idx: arena.idx,
      gen: arena.gen,
      chunk: null,
      strBuf: null,
      base: 0,
      len: 0,
      elemType: "?",
    };
  }
  chargeAlloc(host.atab, n, site);
  const chunk = currentChunk(arena, site);
  const base = chunk.cells.length;
  for (let i = 0; i < n; i++) {
    chunk.cells.push(new Cell(host.nextCellId(), `arena_slice[${i}]`, host.copy(fill), "alive", false, site));
    host.onProfArenaBumpSlot?.(chunk, base + i, fill);
  }
  return {
    k: "arena_ptr",
    mut: true,
    sub: "slice",
    idx: arena.idx,
    gen: arena.gen,
    chunk,
    strBuf: null,
    base,
    len: n,
    elemType: "?",
  };
}

/** `a.empty_slice()`：零块内存分配，保留 `{ idx, gen }` 结果非空（A-S12） */
export function arenaEmptySlice(host: ArenaHost, aVal: Value, site: string): ArenaPtrV {
  const arena = liveArenaOf(host, aVal, site);
  return {
    k: "arena_ptr",
    mut: true,
    sub: "slice",
    idx: arena.idx,
    gen: arena.gen,
    chunk: null,
    strBuf: null,
    base: 0,
    len: 0,
    elemType: "?",
  };
}

// ---------------------------------------------------------------------------
// 胖指针元数据操作（不查表项）与 C15 身份判等
// ---------------------------------------------------------------------------

/** 检查胖指针是否有效（严格规范三条件，R2，不读块内存） */
export function isArenaPtrLive(atab: GlobalArenaTable, p: ArenaPtrV): boolean {
  const entry = atab.entries[p.idx];
  if (entry === undefined) return false;
  return entry.ownerDomain === atab.currentDomainId && entry.gen === p.gen;
}

/** C15 规范化胖指针身份判等（不读块内存，失效按空） */
export function arenaPtrEq(atab: GlobalArenaTable, a: Value, b: Value): boolean {
  const norm = (x: Value): ArenaPtrV | null => (isArenaPtr(x) && isArenaPtrLive(atab, x) ? x : null);
  const na = norm(a);
  const nb = norm(b);
  if (na === null || nb === null) return na === nb;
  if (na.idx !== nb.idx || na.gen !== nb.gen || na.sub !== nb.sub) return false;
  if (na.sub === "obj") {
    return na.chunk?.id === nb.chunk?.id && na.base === nb.base;
  }
  if (na.sub === "str") {
    return na.strBuf === nb.strBuf && na.base === nb.base && na.len === nb.len;
  }
  return na.chunk?.id === nb.chunk?.id && na.base === nb.base && na.len === nb.len;
}

/** `s.len()`：只读胖指针，空值得 0（A-S12） */
export function arenaPtrLen(host: ArenaHost, pVal: Value, site: string): Value {
  const v = host.deref(host.val(pVal, site), site);
  if (v === null) return host.int(0n, "isize");
  if (!isArenaPtr(v) || (v.sub !== "slice" && v.sub !== "str")) {
    throw new TypeConfusion(`jrt：arena.len() 仅适用于切片或字符串胖指针 @${site}`);
  }
  return host.int(BigInt(v.len), "isize");
}

/** `s.at(i)`：越界已由 `Runtime.builtin` / `Runtime.arenaAt` 入口统一校验报 `INDEX_OUT_OF_BOUNDS`，返回单对象胖指针 */
export function arenaPtrAt(host: ArenaHost, pVal: Value, iVal: Value, site: string): ArenaPtrV {
  const v = host.deref(host.val(pVal, site), site);
  if (v === null) {
    throw new Fault("INDEX_OUT_OF_BOUNDS", `空 arena 切片下标越界（长度 0）`, site);
  }
  if (!isArenaPtr(v) || v.sub !== "slice") {
    throw new TypeConfusion(`jrt：arena.at(i) 仅适用于 arena 切片 @${site}`);
  }
  const iv = host.val(iVal, site);
  if (!isInt(iv)) throw new TypeConfusion(`jrt：arena.at(i) 下标期望整数 @${site}`);
  return {
    k: "arena_ptr",
    mut: v.mut,
    sub: "obj",
    idx: v.idx,
    gen: v.gen,
    chunk: v.chunk,
    strBuf: null,
    base: v.base + Number(iv.v),
    len: 1,
    elemType: v.elemType,
  };
}

/** `s[i..j]`：零拷贝子切片/子串，只用 `len` 不查表项，越界 `INDEX_OUT_OF_BOUNDS` */
export function arenaSubSlice(
  host: ArenaHost,
  p: ArenaPtrV | null,
  lo: bigint,
  hi: bigint,
  site: string,
): ArenaPtrV {
  const n = p === null ? 0n : BigInt(p.len);
  host.onProfBoundsCheck?.();
  if (lo < 0n || lo > hi || hi > n) {
    throw new Fault("INDEX_OUT_OF_BOUNDS", `arena 切片区间 [${lo}, ${hi}) 不在 [0, ${n}]`, site);
  }
  if (p === null) {
    // 仅 lo === 0 && hi === 0 可达：空指针切 [0..0] 仍为空切片语义，但保持 null/空值安全
    throw new Fault("INDEX_OUT_OF_BOUNDS", `空 arena 切片不支持区间切片 [${lo}, ${hi})`, site);
  }
  if (p.sub === "str" && p.strBuf !== null) {
    const allBytes = p.strBuf.bytes ?? host.utf8Encode(p.strBuf.text);
    const sliceBytes = allBytes.subarray(p.base, p.base + p.len);
    host.checkStrBoundary(sliceBytes, Number(lo), Number(hi), site);
  }
  const newLen = Number(hi - lo);
  return {
    k: "arena_ptr",
    mut: p.mut,
    sub: p.sub,
    idx: p.idx,
    gen: p.gen,
    chunk: newLen === 0 ? null : p.chunk,
    strBuf: newLen === 0 ? null : p.strBuf,
    base: newLen === 0 ? 0 : p.base + Number(lo),
    len: newLen,
    elemType: p.elemType,
  };
}

// ---------------------------------------------------------------------------
// 校验与冲突分流（严格遵循 R2 三条规范谓词 + A-S10 四步进入保序）
// ---------------------------------------------------------------------------

interface ValidatedArena {
  readonly entry: ArenaEntry;
  readonly header: ArenaHeader;
}

function handleStale(
  host: ArenaHost,
  track: ArenaTrack,
  ptr: ArenaPtrV | null,
  tableGen: number | null,
  reason: ArenaStaleEvent["reason"],
  opts: ArenaAccessOpts,
  site: string,
): Value {
  if (track === "default_err") {
    return host.err(host.enumv("ArenaError", "Invalid", []));
  }
  if (track === "default_opt") {
    return null;
  }
  const ev: ArenaStaleEvent = {
    fault: "ARENA_STALE_ACCESS",
    site,
    idx: ptr === null ? "null" : ptr.idx,
    gen: ptr === null ? null : ptr.gen,
    tableGen,
    reason,
    safeSite: opts.safeSite ?? null,
    safeReason: opts.safeReason ?? null,
  };
  host.arenaFaultEvents.push(ev);
  const safeDesc = ev.safeSite !== null ? `，@safe(${JSON.stringify(ev.safeReason ?? "")}) @${ev.safeSite}` : "";
  throw new Fault(
    "ARENA_STALE_ACCESS",
    `Arena 失效访问（${reason}，idx=${ev.idx}, gen=${ev.gen}, tableGen=${ev.tableGen}${safeDesc}）`,
    site,
  );
}

function handleConflict(host: ArenaHost, track: ArenaTrack, detail: string, site: string): Value {
  if (track === "default_err") {
    return host.err(host.enumv("ArenaError", "Borrowed", []));
  }
  if (track === "default_opt") {
    return null;
  }
  throw new Fault("RUNTIME_BORROW_VIOLATION", detail, site);
}

function validateArenaPtr(
  host: ArenaHost,
  ptr: ArenaPtrV | null,
  track: ArenaTrack,
  opts: ArenaAccessOpts,
  site: string,
): { ok: true; data: ValidatedArena } | { ok: false; result: Value } {
  const atab = host.atab;
  if (opts.elideCheck === true) {
    // 第 2 单预留：消除代际校验后直接触达块内存；若块已释放由 FC-4 抓出 UAF
    if (ptr === null) {
      throw new Violation("UAF", `消除校验后访问了空 arena 指针`, site);
    }
    if (ptr.chunk !== null && ptr.chunk.freed) {
      throw new Violation("UAF", `消除校验后访问了已释放的 Arena 块 #${ptr.chunk.id}`, site);
    }
    if (ptr.strBuf !== null && ptr.strBuf.freed) {
      throw new Violation("UAF", `消除校验后访问了已释放的 Arena 字符串缓冲`, site);
    }
    const entry = atab.entries[ptr.idx];
    const header = entry?.head ?? entry?.pendingHead ?? null;
    if (entry === undefined || header === null) {
      throw new Violation("UAF", `消除校验后访问了已销毁的 Arena 表项 idx=${ptr.idx}`, site);
    }
    return { ok: true, data: { entry, header } };
  }

  // R2：严格规范三条校验谓词（不将 entry.state 掺入校验谓词）
  if (ptr === null) {
    return { ok: false, result: handleStale(host, track, null, null, "null", opts, site) };
  }
  const entry = atab.entries[ptr.idx];
  if (entry === undefined) {
    return { ok: false, result: handleStale(host, track, ptr, null, "invalid_idx", opts, site) };
  }
  if (entry.gen !== ptr.gen) {
    return { ok: false, result: handleStale(host, track, ptr, entry.gen, "stale_gen", opts, site) };
  }
  if (entry.ownerDomain !== atab.currentDomainId) {
    return { ok: false, result: handleStale(host, track, ptr, entry.gen, "domain_mismatch", opts, site) };
  }
  // R2 / FC-5：三条规范条件通过后的内部不变量断言（同 FC-11）
  if (entry.state !== "Live" || entry.head === null) {
    host.assertion(
      `FC-5 内部断言：表项 idx=${ptr.idx} 通过三条件校验但状态非 Live（state=${entry.state}）@${site}`,
    );
  }
  return { ok: true, data: { entry, header: entry.head } };
}

/** 块释放可观测守卫（FC-4）：任何触及块单元的操作必先检 `chunk.freed` 与 `cell.dead` */
function checkChunkCellLive(chunk: ArenaChunk | null, slot: number, site: string): Cell {
  if (chunk === null) {
    throw new Violation("UAF", `访问空/未分配的 Arena 块槽位 ${slot}`, site);
  }
  if (chunk.freed) {
    throw new Violation("UAF", `访问已释放的 Arena 底层块 #${chunk.id}（分配于 ${chunk.res.site}）`, site);
  }
  const c = chunk.cells[slot];
  if (c === undefined || c.dead) {
    throw new Violation("UAF", `访问已释放的 Arena 单元 #${chunk.id}[${slot}]`, site);
  }
  return c;
}

function checkBorrowCap(atab: GlobalArenaTable, entry: ArenaEntry, site: string): void {
  if (entry.borrow >= atab.borrowCap) {
    throw new Fault("BORROW_COUNT_OVERFLOW", `Arena 域读者计数 KR 已达上限 ${atab.borrowCap}`, site);
  }
}

function resolveObjSlot(
  host: ArenaHost,
  ptr: ArenaPtrV,
  opts: ArenaAccessOpts,
  site: string,
): { chunk: ArenaChunk; slot: number; cell: Cell; objId: ArenaObjId } {
  if (ptr.sub === "str") {
    throw new TypeConfusion(`jrt：arena str 不支持单对象/单点下标访问 @${site}`);
  }
  if (ptr.sub === "slice") {
    if (opts.index === undefined) {
      throw new TypeConfusion(`jrt：arena 切片单元素访问缺少下标 @${site}`);
    }
    const iv = host.val(opts.index, site);
    if (!isInt(iv)) throw new TypeConfusion(`jrt：arena 切片下标期望整数 @${site}`);
    host.onProfBoundsCheck?.();
    if (iv.v < 0n || iv.v >= BigInt(ptr.len)) {
      throw new Fault("INDEX_OUT_OF_BOUNDS", `arena 切片下标 ${iv.v} 不在 [0, ${ptr.len})`, site);
    }
    const slot = ptr.base + Number(iv.v);
    const cell = checkChunkCellLive(ptr.chunk, slot, site);
    return { chunk: ptr.chunk!, slot, cell, objId: { chunkId: ptr.chunk!.id, slot } };
  }
  const cell = checkChunkCellLive(ptr.chunk, ptr.base, site);
  return { chunk: ptr.chunk!, slot: ptr.base, cell, objId: { chunkId: ptr.chunk!.id, slot: ptr.base } };
}

function sliceIntervalOf(ptr: ArenaPtrV): ArenaSliceInterval {
  if (ptr.sub === "str") {
    // arena str 不可变（E0323），其字符缓冲 chunk.strBufs 与对象/切片槽 chunk.cells 物理存储完全不相交；
    // 使用负命名空间（-chunk.id - 1）既保留侧表登记与 FC-3 平衡断言，又不与同块对象/切片槽号碰撞
    return ptr.chunk === null
      ? { chunkId: -1, lo: 0, hi: 0 }
      : { chunkId: -ptr.chunk.id - 1, lo: ptr.base, hi: ptr.base + ptr.len };
  }
  return ptr.chunk === null || ptr.len === 0
    ? { chunkId: -1, lo: 0, hi: 0 }
    : { chunkId: ptr.chunk.id, lo: ptr.base, hi: ptr.base + ptr.len };
}

function makeSliceView(host: ArenaHost, ptr: ArenaPtrV, header: ArenaHeader, isMut: boolean, site: string): View {
  if (ptr.sub === "str") {
    if (ptr.strBuf === null || ptr.len === 0) {
      return {
        k: "view",
        sb: { res: null, text: "", bytes: new Uint8Array(0) },
        buf: null,
        cells: [],
        lo: 0,
        hi: 0,
        arenaChunk: null,
      };
    }
    if (ptr.strBuf.freed || ptr.strBuf.chunk.freed) {
      throw new Violation("UAF", `访问已释放的 Arena 字符串块 #${ptr.strBuf.chunk.id}`, site);
    }
    return {
      k: "view",
      sb: ptr.strBuf,
      buf: null,
      cells: [],
      lo: ptr.base,
      hi: ptr.base + ptr.len,
      arenaChunk: ptr.strBuf.chunk,
    };
  }
  if (ptr.len === 0 || ptr.chunk === null) {
    const emptyView: View = {
      k: "view",
      sb: null,
      buf: null,
      cells: [],
      lo: 0,
      hi: 0,
      arenaChunk: null,
      ...(isMut ? { mutable: true } : {}),
    };
    if (isMut) host.attachArenaMutViewTag?.(emptyView, site);
    return emptyView;
  }
  if (ptr.chunk.freed) {
    throw new Violation("UAF", `访问已释放的 Arena 切片块 #${ptr.chunk.id}`, site);
  }
  const cells = ptr.chunk.cells.slice(ptr.base, ptr.base + ptr.len);
  const view: View = {
    k: "view",
    sb: null,
    buf: null,
    cells,
    lo: 0,
    hi: ptr.len,
    arenaChunk: ptr.chunk,
    arenaBase: ptr.base,
    ...(isMut ? { mutable: true } : {}),
  };
  if (isMut) host.attachArenaMutViewTag?.(view, site);
  return view;
}

// ---------------------------------------------------------------------------
// 唯一运行期统一访问入口 `arenaAccess`（对应 ArenaEmitter.emitAccess）
// ---------------------------------------------------------------------------

export function arenaAccess(
  host: ArenaHost,
  op: ArenaOpKind,
  track: ArenaTrack,
  ptrVal: Value,
  opts: ArenaAccessOpts,
  site: string,
): Value {
  const raw = host.deref(host.val(ptrVal, site), site);
  if (raw !== null && !isArenaPtr(raw)) {
    throw new TypeConfusion(`jrt：Arena 操作 ${op} 期望 arena 胖指针，得到 ${typeof raw} @${site}`);
  }
  const ptr = raw as ArenaPtrV | null;

  // 步骤 1：校验三条件（失效直接分流返回/抛 ARENA_STALE_ACCESS，先于越界与侧表）
  if (
    opts.elideCheck !== true ||
    (opts.elideBorrow !== true && op !== "read_field") ||
    op === "read_copy" ||
    op === "write_single"
  ) {
    host.onProfArenaCheck?.();
  }
  const vres = validateArenaPtr(host, ptr, track, opts, site);
  if (!vres.ok) return vres.result;
  const { entry, header } = vres.data;
  const p = ptr!;
  const elideBorrow = opts.elideBorrow === true;

  switch (op) {
    // 1) 单字段读取 p.f / s[i].f：不入 active_reads、不持 KR、不查 active_muts（A-S9），
    //    但按 P-38 / next/04 §4.2 反向查 active_slice_muts（整段 mut []T 免逐元素检查点期间禁止 @safe p.f 并发读）
    case "read_field": {
      const { chunk, slot, cell, objId } = resolveObjSlot(host, p, opts, site);
      if (header.activeSliceMuts.some((s) => objIntersectsSlice(objId, s))) {
        return handleConflict(host, track, `Arena 对象 #${objId.chunkId}[${objId.slot}] 正被活跃可写切片借用，不能读取字段`, site);
      }
      host.onProfArenaAccess?.(chunk, slot);
      let cur: Value = cell.value;
      const fp = opts.fieldPath ?? [];
      for (const f of fp) cur = host.field(cur, f, site);
      return cur;
    }

    // 2) 整值复制位（return p.get()? / p.get_opt() / S { f: p.get()? } / @safe val v = *p / s[i]）：
    //    查 active_muts 冲突，通过后按位复制立即结束临时借用，不留存 active_reads/KR（A-S9）；
    //    不登记侧表，elideBorrow 不跳过入口冲突检查（决策 Q1 B1-A）
    case "read_copy": {
      const { chunk, slot, cell, objId } = resolveObjSlot(host, p, opts, site);
      if (hasReadConflictForObj(header, objId)) {
        return handleConflict(host, track, `Arena 对象 #${objId.chunkId}[${objId.slot}] 正被活跃 mut 借用，不能只读访问`, site);
      }
      host.onProfArenaAccess?.(chunk, slot);
      const copied = host.copy(cell.value);
      return track === "default_err" ? host.ok(copied) : copied;
    }

    // 3) 单对象只读借用（p.m() / foo(*p) / foo(p.get()?) / p.get()?.m() / val r = p.get()?）：
    //    步骤 2 查 borrowCap → 步骤 3 查 active_muts → 步骤 4 KR++ 并入 active_reads；
    //    elideBorrow: true 仅跳过 borrowCap / KR++ / active_reads 登记，保留入口冲突检查（决策 Q1 B1-A）
    case "borrow_read_obj": {
      const { chunk, slot, cell, objId } = resolveObjSlot(host, p, opts, site);
      if (!elideBorrow) checkBorrowCap(host.atab, entry, site);
      if (hasReadConflictForObj(header, objId)) {
        return handleConflict(host, track, `Arena 对象 #${objId.chunkId}[${objId.slot}] 正被活跃 mut 借用，不能建立只读借用`, site);
      }
      if (!elideBorrow) {
        entry.borrow++;
        header.activeReads.push(objId);
      }
      host.onProfArenaAccess?.(chunk, slot);
      const at: Loc = { k: "loc", cell, gen: cell.gen, path: [] };
      const guard: ArenaGuardV = {
        k: "guard",
        chan: "arena",
        mode: "read",
        arenaKind: "obj_read",
        res: host.newRes("guard", "arena_read", site),
        at,
        view: null,
        idx: p.idx,
        gen0: p.gen,
        header,
        objId,
        sliceSpan: null,
        ...(elideBorrow ? { elidedBorrow: true } : {}),
      };
      return track === "default_err" ? host.ok(guard) : guard;
    }

    // 4) 切片/字符串只读借用（s.get()? / s.get_opt() / @safe *s / for x in s）：
    //    步骤 2 查 borrowCap → 步骤 3 区间与 active_muts 求交 → 步骤 4 KR++ 并入 active_slice_reads；
    //    elideBorrow: true 仅跳过 borrowCap / KR++ / active_slice_reads 登记，保留入口冲突检查（决策 Q1 B1-A）
    case "borrow_read_slice": {
      if (p.sub !== "slice" && p.sub !== "str") {
        throw new TypeConfusion(`jrt：borrow_read_slice 仅适用于 arena 切片或字符串 @${site}`);
      }
      const span = sliceIntervalOf(p);
      if (!elideBorrow) checkBorrowCap(host.atab, entry, site);
      if (hasReadConflictForSlice(header, span)) {
        return handleConflict(host, track, `Arena 切片区间 [${span.lo}, ${span.hi}) 与活跃 mut 借用冲突`, site);
      }
      if (!elideBorrow) {
        entry.borrow++;
        header.activeSliceReads.push(span);
      }
      const view = makeSliceView(host, p, header, false, site);
      const dummyCell = new Cell(host.nextCellId(), "<arena_slice_view>", view, "alive", false, site);
      const guard: ArenaGuardV = {
        k: "guard",
        chan: "arena",
        mode: "read",
        arenaKind: "slice_read",
        res: host.newRes("guard", "arena_slice_read", site),
        at: { k: "loc", cell: dummyCell, gen: dummyCell.gen, path: [] },
        view,
        idx: p.idx,
        gen0: p.gen,
        header,
        objId: null,
        sliceSpan: span,
        ...(elideBorrow ? { elidedBorrow: true } : {}),
      };
      return track === "default_err" ? host.ok(guard) : guard;
    }

    // 5) 单对象/单元素可写借用（写入口 1～4：mut self / mut 实参 / 闭包 mut 捕获 / val g = p.get_mut()?）：
    //    步骤 2 查 borrowCap → 步骤 3 查全侧表 → 步骤 4 KR++ 并入 active_muts；
    //    elideBorrow: true 仅跳过 borrowCap / KR++ / active_muts 登记，保留入口冲突检查（决策 Q1 B1-A）
    case "borrow_mut_obj": {
      const { chunk, slot, cell, objId } = resolveObjSlot(host, p, opts, site);
      if (!elideBorrow) checkBorrowCap(host.atab, entry, site);
      if (hasWriteConflictForObj(header, objId)) {
        return handleConflict(host, track, `Arena 对象 #${objId.chunkId}[${objId.slot}] 存在冲突的活跃读/写借用`, site);
      }
      if (!elideBorrow) {
        entry.borrow++;
        header.activeMuts.push(objId);
      }
      host.onProfArenaAccess?.(chunk, slot);
      const at: Loc = { k: "loc", cell, gen: cell.gen, path: opts.fieldPath ? [...opts.fieldPath] : [] };
      const guard: ArenaGuardV = {
        k: "guard",
        chan: "arena",
        mode: "mut",
        arenaKind: "obj_mut",
        res: host.newRes("guard", "arena_mut", site),
        at,
        view: null,
        idx: p.idx,
        gen0: p.gen,
        header,
        objId,
        sliceSpan: null,
        ...(elideBorrow ? { elidedBorrow: true } : {}),
      };
      return track === "default_err" ? host.ok(guard) : guard;
    }

    // 6) 整段切片可写借用（P-38 Q13：val m: mut []T = s.get_mut()?）：
    //    正向检查四表无区间重叠，入 active_slice_muts 并 KR++；产出一等 `mut []T` 视图，后续元素写免逐元素检查点；
    //    elideBorrow: true 仅跳过 borrowCap / KR++ / active_slice_muts 登记，保留入口冲突检查（决策 Q1 B1-A）
    case "borrow_mut_slice": {
      if (p.sub !== "slice") {
        throw new TypeConfusion(`jrt：borrow_mut_slice 仅适用于 arena 切片（arena str 恒只读）@${site}`);
      }
      const span = sliceIntervalOf(p);
      if (!elideBorrow) checkBorrowCap(host.atab, entry, site);
      if (hasWriteConflictForSlice(header, span)) {
        return handleConflict(host, track, `Arena 切片区间 [${span.lo}, ${span.hi}) 存在冲突的活跃读/写借用`, site);
      }
      if (!elideBorrow) {
        entry.borrow++;
        header.activeSliceMuts.push(span);
      }
      const view = makeSliceView(host, p, header, true, site);
      const dummyCell = new Cell(host.nextCellId(), "<arena_mut_slice_view>", view, "alive", false, site);
      const guard: ArenaGuardV = {
        k: "guard",
        chan: "arena",
        mode: "mut",
        arenaKind: "slice_mut",
        res: host.newRes("guard", "arena_slice_mut", site),
        at: { k: "loc", cell: dummyCell, gen: dummyCell.gen, path: [] },
        view,
        idx: p.idx,
        gen0: p.gen,
        header,
        objId: null,
        sliceSpan: span,
        ...(elideBorrow ? { elidedBorrow: true } : {}),
      };
      return track === "default_err" ? host.ok(guard) : guard;
    }

    // 7) 单次写入临时左值（写入口 6：p.set(v)? / p.f = v / *p = v / s[i] = v / s[i].f = v / op=）：
    //    不入 active_muts，不持 KR；写入前必过全侧表写检查点（先于破坏），按 next/03 §8.6 E-1 永不消除（决策 Q1 B1-A）
    case "write_single": {
      const { chunk, slot, cell, objId } = resolveObjSlot(host, p, opts, site);
      if (hasWriteConflictForObj(header, objId)) {
        return handleConflict(host, track, `Arena 对象 #${objId.chunkId}[${objId.slot}] 存在冲突的活跃读/写借用，写入被拒`, site);
      }
      host.onProfArenaAccess?.(chunk, slot);
      const fp = opts.fieldPath ?? [];
      const loc: Loc = { k: "loc", cell, gen: cell.gen, path: fp };
      let rhs = host.val(opts.rhs, site);
      if (opts.compoundOp !== undefined) {
        const curVal = host.lread(loc, site);
        rhs = host.binop(opts.compoundOp, curVal, rhs, site);
      }
      if (fp.length === 0) {
        cell.value = host.coerceCellWrite(cell, rhs, site);
      } else {
        let curHost: Value = cell.value;
        for (let i = 0; i < fp.length - 1; i++) curHost = host.field(curHost, fp[i]!, site);
        const last = fp[fp.length - 1]!;
        const rec = host.recOfVal(host.deref(curHost, site), site);
        const rk = resolveRecKey(rec, last);
        rec.f[rk] = host.coerceFieldWrite(rec, rk, rhs, site);
      }
      return track === "default_err" ? host.ok(undefined) : undefined;
    }

    default:
      return host.assertion(`FC-1：未识别的 ArenaOpKind ${String(op)} @${site}`);
  }
}

// ---------------------------------------------------------------------------
// R4 唯一封闭例外：`val m = s.get_mut()?` 派生的 `Loc.arenaSliceElem` 动态检查点与单元素 mut 借用
// ---------------------------------------------------------------------------

/** 单元素写检查点（`m[i] = v`、`m[i].f = v`、`m[i] += 1`）：先于破坏查全侧表，冲突抛 RUNTIME_BORROW_VIOLATION */
export function arenaSliceElemWriteCheck(info: ArenaSliceElemInfo, site: string): void {
  if (info.chunk.freed) {
    throw new Violation("UAF", `写入已释放的 Arena 切片块 #${info.chunk.id}`, site);
  }
  const id: ArenaObjId = { chunkId: info.chunk.id, slot: info.slot };
  if (hasWriteConflictForObj(info.header, id)) {
    throw new Fault(
      "RUNTIME_BORROW_VIOLATION",
      `Arena 切片元素 #${id.chunkId}[${id.slot}] 存在冲突的活跃读/写借用，写入被拒`,
      site,
    );
  }
}

/** 单元素 `mut` 借用进入（`f(mut m[i])`、`m[i].mut_m()`、`fn[mut x = m[i]]`）：入 `active_muts` + `KR++` */
export function arenaSliceElemBorrowMut(
  host: ArenaHost,
  info: ArenaSliceElemInfo,
  targetLoc: Loc,
  site: string,
): ArenaGuardV {
  if (info.chunk.freed) {
    throw new Violation("UAF", `对已释放的 Arena 切片块 #${info.chunk.id} 建立 mut 借用`, site);
  }
  const entry = host.atab.entries[info.idx];
  if (entry === undefined) {
    host.assertion(`Arena 切片元素借用表项 idx=${info.idx} 不存在 @${site}`);
  }
  const id: ArenaObjId = { chunkId: info.chunk.id, slot: info.slot };
  host.onProfArenaCheck?.();
  checkBorrowCap(host.atab, entry, site);
  if (hasWriteConflictForObj(info.header, id)) {
    throw new Fault(
      "RUNTIME_BORROW_VIOLATION",
      `Arena 切片元素 #${id.chunkId}[${id.slot}] 存在冲突的活跃读/写借用，不能建立 mut 借用`,
      site,
    );
  }
  entry.borrow++;
  info.header.activeMuts.push(id);
  // 产出的授权 Loc 剥除 arenaSliceElem，避免进入方法体/被调函数后内部写入撞上自身刚入集的 active_muts 条目（A-S10 末句）
  const authLoc: Loc = { k: "loc", cell: targetLoc.cell, gen: targetLoc.gen, path: targetLoc.path, ...(targetLoc.root !== undefined ? { root: targetLoc.root } : {}) };
  return {
    k: "guard",
    chan: "arena",
    mode: "mut",
    arenaKind: "obj_mut",
    res: host.newRes("guard", "arena_slice_elem_mut", site),
    at: authLoc,
    view: null,
    idx: info.idx,
    gen0: info.gen,
    header: info.header,
    objId: id,
    sliceSpan: null,
  };
}

// ---------------------------------------------------------------------------
// Arena 守卫析构（严格逆序退出：先摘侧表 → 再 KR-- → 归零且 pending 补释块）
// ---------------------------------------------------------------------------

export function dropArenaGuard(host: ArenaHost, g: ArenaGuardV, site: string): void {
  // 调用方 jrt.dropGuard 已调用 host.release(g.res, "guard", site)
  if (g.elidedBorrow === true) return;

  const atab = host.atab;
  const entry = atab.entries[g.idx];
  if (entry === undefined) {
    host.assertion(`Arena guard 解锁时表项 idx=${g.idx} 不存在 @${site}`);
  }

  // 第 1 步（严格逆序）：先按值从侧表摘除条目（FC-3：未命中必抛内部断言）
  if (g.arenaKind === "obj_read") {
    if (g.objId === null || !removeObjFromMultiset(g.header.activeReads, g.objId)) {
      host.assertion(`FC-3：Arena active_reads 摘除未命中 idx=${g.idx} @${site}`);
    }
  } else if (g.arenaKind === "obj_mut") {
    if (g.objId === null || !removeObjFromMultiset(g.header.activeMuts, g.objId)) {
      host.assertion(`FC-3：Arena active_muts 摘除未命中 idx=${g.idx} @${site}`);
    }
  } else if (g.arenaKind === "slice_read") {
    if (g.sliceSpan === null || !removeSliceFromMultiset(g.header.activeSliceReads, g.sliceSpan)) {
      host.assertion(`FC-3：Arena active_slice_reads 摘除未命中 idx=${g.idx} @${site}`);
    }
  } else if (g.arenaKind === "slice_mut") {
    if (g.sliceSpan === null || !removeSliceFromMultiset(g.header.activeSliceMuts, g.sliceSpan)) {
      host.assertion(`FC-3：Arena active_slice_muts 摘除未命中 idx=${g.idx} @${site}`);
    }
  }

  // 第 2 步：KR--（FC-2：下溢必抛内部断言）
  if (entry.borrow <= 0) {
    host.assertion(`FC-2：Arena KR 下溢 idx=${g.idx} borrow=${entry.borrow} @${site}`);
  }
  entry.borrow--;

  // 第 3 步：若归零且 pending，补做延迟块释放并归还或退役表项（R1）
  if (entry.borrow === 0 && entry.pending) {
    const head = entry.pendingHead;
    if (head === null) {
      host.assertion(`Arena 延迟释放时 pendingHead 缺失 idx=${g.idx} @${site}`);
    }
    freeArenaChunks(host, head, site);
    entry.pending = false;
    entry.pendingHead = null;
    entry.ownerDomain = 0n;
    if (entry.gen >= atab.genCap) {
      entry.state = "Retired";
    } else {
      entry.state = "Free";
      atab.free.push(g.idx);
    }
  }
}
