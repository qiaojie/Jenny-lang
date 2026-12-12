// ============================================================================
// runtime/gc_audit —— jrt 独立真值四项审计与 FC-17 诊断隔离（设计卡 §4.2～§4.4、护栏 G1）
//
// 职责：
//   - 独立结构遍历器 jrtExtractTrueGcSlots（只按 jrt Value.k 分派，绝不读取 typeTable / GcTypeDesc，FC-13）
//   - 基于 JRT-INV-1 五处互斥且完备的自有登记处（scopes / temps / htab / liveObjs / inFlightOwners）
//     计算 TrueDirectRootEdges / TrueOutSlots / TrueReachable，并先于四项审计执行 FC-17 守恒前置断言
//   - 四项独立审计：漏根（GC_AUDIT_MISSED_ROOT）、悬根（GC_AUDIT_DANGLING_ROOT，6 子码）、
//     漏追踪（GC_AUDIT_MISSED_TRACE，多重集含多余伪边）、漏拆边（GC_AUDIT_MISSED_DETACH，非破坏性逐槽对账）
//   - B2 24 向量结构化快照 runGcAuditSnapshot（对齐 GcCycleAudit.lean evalAuditVector）
// 依赖边界：仅导入 runtime/*.ts，零 src/、零 node:* 值导入（E43 守卫），零模块级可变状态（E37 安全）。
// ============================================================================

import {
  Cell,
  Violation,
  type Box,
  type EnumV,
  type GcGuardV,
  type GcRefV,
  type HfnV,
  type InlineBufV,
  type Rec,
  type ResV,
  type SlotBufV,
  type Value,
  type VecV,
} from "./jrt.ts";
import {
  JN_GC_FLAG_DEAD,
  assertTraceableLiveCountConsistent,
  detachByDesc,
  gcMarkFromRoots,
  lookupGcTypeDesc,
  traceByDesc,
  validateGcTypeTable,
  type GcHost,
  type GcObj,
  type GcTraceFilter,
  type HandleTableAuditView,
  type JnGcHeapDomain,
} from "./gc_rt.ts";

/** 登记处 ⑤：jrt 唯一在途持有登记栈条目（JRT-INV-1） */
export type InFlightOwner =
  | { readonly kind: "value"; readonly value: Value; readonly tag?: string; readonly site?: string }
  | { readonly kind: "cells"; readonly cells: readonly Cell[]; readonly tag?: string; readonly site?: string };

/** jrt 暴露给独立审计器的只读快照视图（护栏 G1：零 lower/ 依赖） */
export interface RuntimeAuditView {
  readonly scopes: readonly { readonly cells: readonly Cell[] }[];
  readonly temps: readonly Cell[];
  readonly htab: HandleTableAuditView;
  readonly inFlightOwners: readonly InFlightOwner[];
  readonly domain: JnGcHeapDomain;
  /** 只读解析存活 Cell 当前真实指向的 GcObj（不改写任何状态，供悬根判据 ③ boundCells 核对） */
  resolveCellCurrentGcObj(c: Cell): GcObj | null;
}

/** 独立真值产出的精确强边槽位 */
export interface TrueGcSlot {
  readonly container: object;
  readonly key: string | number;
  readonly path: string;
  readonly target: GcObj;
}

/** FC-17 步进守恒前置校验产物 */
export interface GcTruthSnapshot {
  readonly liveObjs: readonly GcObj[];
  readonly trueDirectRootEdges: readonly TrueGcSlot[];
  readonly trueDirectRoots: ReadonlySet<GcObj>;
  readonly trueOutSlots: ReadonlyMap<GcObj, readonly TrueGcSlot[]>;
  readonly trueReachable: ReadonlySet<GcObj>;
}

/** B2 向量回放单对象结果（对齐 GcCycleAudit.lean AuditObjectEval） */
export interface GcAuditObjectSnapshot {
  readonly obj: GcObj;
  readonly marked: boolean;
  readonly rc: number;
  readonly internalInDeg: number;
  readonly balanced: boolean;
}

export type GcAuditVerdict =
  | "AUDIT_IMBALANCE_DETECTED"
  | "OVERMARK_MASKED_CYCLE"
  | "ALL_REACHABLE"
  | "UNREACHABLE_CYCLE_CLEAN";

/** B2 向量回放完整快照结果（对齐 GcCycleAudit.lean evalAuditVector） */
export interface GcAuditVectorSnapshot {
  readonly marked: readonly GcObj[];
  readonly unmarked: readonly GcObj[];
  readonly objects: readonly GcAuditObjectSnapshot[];
  readonly allBalanced: boolean;
  readonly unreachableClean: boolean;
  readonly uEmpty: boolean;
  readonly allMarkedReachable: boolean;
  readonly verdict: GcAuditVerdict;
  readonly imbalanced: readonly GcObj[];
  readonly survivingMinRcAfterDetach: number;
}

// ---------------------------------------------------------------------------
// 独立结构遍历器（设计卡 §4.2 A 第 2 条、FC-13；显式工作栈，零 JS 递归）
// ---------------------------------------------------------------------------

interface TruthWorkItem {
  readonly container: object;
  readonly key: string | number;
  readonly value: Value;
  readonly path: string;
}

/**
 * 按 jrt.ts 运行期值标签 v.k 独立提取全部强 gc 槽位（绝不查询 typeTable / GcTypeDesc）。
 * 遇任何未识别 Value.k 立即抛 host.assertion（FC-13 失败关闭）。
 */
export function jrtExtractTrueGcSlots(
  host: GcHost,
  rootValue: Value,
  ownerPath: string,
  rootContainer: object,
  rootKey: string | number,
  site: string,
): TrueGcSlot[] {
  const out: TrueGcSlot[] = [];
  const stack: TruthWorkItem[] = [{ container: rootContainer, key: rootKey, value: rootValue, path: ownerPath }];

  while (stack.length > 0) {
    const cur = stack.pop()!;
    const v = cur.value;
    if (v === null || v === undefined || typeof v !== "object") continue;
    const tag = (v as { k?: unknown }).k;
    switch (tag) {
      case "gc": {
        const g = v as GcRefV;
        // 停止深入 g.obj.cell（堆内出边由登记处 ④ 单独扫描）
        out.push({ container: cur.container, key: cur.key, path: cur.path, target: g.obj });
        break;
      }
      case "gc_guard": {
        const gd = v as GcGuardV;
        if (!gd.released && gd.hasKa) {
          out.push({ container: cur.container, key: cur.key, path: cur.path, target: gd.obj });
        }
        break;
      }
      case "box": {
        const b = v as Box;
        if (b.res.live && b.cell.state === "alive") {
          stack.push({ container: b.cell, key: "value", value: b.cell.value, path: `${cur.path}.*box` });
        }
        break;
      }
      case "rec": {
        const r = v as Rec;
        const entries = Object.entries(r.f);
        for (let i = entries.length - 1; i >= 0; i--) {
          const [fk, fv] = entries[i]!;
          if (r.mv.has(fk)) continue;
          stack.push({ container: r.f, key: fk, value: fv, path: `${cur.path}.${fk}` });
        }
        break;
      }
      case "enum": {
        const ev = v as EnumV;
        for (let i = ev.p.length - 1; i >= 0; i--) {
          if (ev.mv?.has(String(i)) === true) continue;
          stack.push({ container: ev.p, key: i, value: ev.p[i], path: `${cur.path}[${i}]` });
        }
        break;
      }
      case "vec": {
        const vv = v as VecV;
        if (vv.buf.res.live) {
          for (let i = vv.buf.cells.length - 1; i >= 0; i--) {
            const c = vv.buf.cells[i]!;
            if (c.state === "alive") {
              stack.push({ container: c, key: "value", value: c.value, path: `${cur.path}[${i}]` });
            }
          }
        }
        break;
      }
      case "slotbuf": {
        const sb = v as SlotBufV;
        if (sb.res.live) {
          for (let i = sb.cells.length - 1; i >= 0; i--) {
            const c = sb.cells[i];
            if (c !== null && c !== undefined && c.state === "alive") {
              stack.push({ container: c, key: "value", value: c.value, path: `${cur.path}[${i}]` });
            }
          }
        }
        break;
      }
      case "inlinebuf": {
        const ib = v as InlineBufV;
        if (ib.buf.res.live) {
          for (let i = ib.buf.cells.length - 1; i >= 0; i--) {
            const c = ib.buf.cells[i]!;
            if (c.state === "alive") {
              stack.push({ container: c, key: "value", value: c.value, path: `${cur.path}[${i}]` });
            }
          }
        }
        break;
      }
      case "res": {
        const rv = v as ResV;
        if (rv.mv !== true) {
          stack.push({ container: rv, key: "v", value: rv.v, path: `${cur.path}.v` });
        }
        break;
      }
      case "hfn": {
        const hf = v as HfnV;
        for (let i = hf.env.length - 1; i >= 0; i--) {
          const c = hf.env[i];
          if (c !== undefined && c.owned && c.state === "alive") {
            stack.push({ container: c, key: "value", value: c.value, path: `${cur.path}.env[${i}]` });
          }
        }
        break;
      }
      case "handle":
      case "gc_weak":
      case "arena":
      case "arena_ptr":
      case "guard":
      case "str":
      case "view":
      case "loc":
      case "int":
      case "char":
      case "tdict":
        // 不拥有托管强引用（handle(own) 载荷由登记处 ③ 句柄表直接覆盖，与 B2 同构）
        break;
      default:
        host.assertion(`FC-13：jrtExtractTrueGcSlots 遇到未识别的 Value 标签 "${String(tag)}"（路径 ${cur.path}）@${site}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 静止安全点与抽样触发判定（设计卡 §4.3、FC-14）
// ---------------------------------------------------------------------------

/** 静止安全点五条件：!closed && !destroying && !inFinalizer && destroyQueue.length === 0 && teardownCursor.phase === "Idle"（S2.7-2 核对补充 #2 方案 a） */
export function isQuiescentSafepoint(domain: JnGcHeapDomain): boolean {
  return (
    !domain.closed &&
    !domain.destroying &&
    !domain.inFinalizer &&
    domain.destroyQueue.length === 0 &&
    domain.teardownCursor.phase === "Idle"
  );
}

/** 分配前自动安全点触发判定（对非 gc 程序零开销跳过） */
export function shouldTriggerAutoAuditOnAlloc(domain: JnGcHeapDomain): boolean {
  if (!isQuiescentSafepoint(domain)) return false;
  if (domain.allObjs.length === 0) return false;
  if (domain.truthCheckOnly) return true;
  if (domain.auditMode === "off") return false;
  if (domain.auditMode === "stress") return true;
  // normal 模式：第 1, 2, 4, 8, 16, 32, 64 次 + 每 64 次抽样
  const n = domain.allocCount;
  if (n <= 0) return false;
  return n <= 64 ? (n & (n - 1)) === 0 : n % 64 === 0;
}

// ---------------------------------------------------------------------------
// FC-17：JRT-INV-1 五处登记处真值守恒前置校验与诊断隔离（设计卡 §4.2 A 第 4 条）
// ---------------------------------------------------------------------------

function incCount(map: Map<GcObj, number>, obj: GcObj): void {
  map.set(obj, (map.get(obj) ?? 0) + 1);
}

/**
 * 计算独立真值三集合并执行 FC-17 守恒前置断言（∀ o ∈ LiveGc, o.rc === TrueTotalInDeg(o)）。
 * 失配立即中断并抛 host.assertion("GC_AUDIT_TRUTH_INCONSISTENT: ...")，绝不产出任何 GC_AUDIT_*。
 */
export function verifyGcTruthConservation(
  host: GcHost,
  view: RuntimeAuditView,
  site: string,
): GcTruthSnapshot {
  const domain = view.domain;
  // 核对补充 6：每次安全点守恒校验同步核对派生计数 traceableLiveCount 与 liveObjs 一致
  assertTraceableLiveCountConsistent(host, domain, site);
  const liveObjs = [...domain.liveObjs].sort((a, b) => a.id - b.id);
  const scopeInDeg = new Map<GcObj, number>();
  const tempInDeg = new Map<GcObj, number>();
  const handleInDeg = new Map<GcObj, number>();
  const heapInDeg = new Map<GcObj, number>();
  const inFlightInDeg = new Map<GcObj, number>();

  const trueDirectRootEdges: TrueGcSlot[] = [];

  // 登记处 ①：rt.scopes
  for (let si = 0; si < view.scopes.length; si++) {
    const scope = view.scopes[si]!;
    for (const c of scope.cells) {
      if (!c.owned || c.dead || c.state !== "alive") continue;
      const slots = jrtExtractTrueGcSlots(host, c.value, `scope[${si}].${c.name}`, c, "value", site);
      for (const s of slots) {
        trueDirectRootEdges.push(s);
        incCount(scopeInDeg, s.target);
      }
    }
  }

  // 登记处 ②：rt.temps
  for (let ti = 0; ti < view.temps.length; ti++) {
    const c = view.temps[ti]!;
    if (!c.owned || c.dead || c.state !== "alive") continue;
    const slots = jrtExtractTrueGcSlots(host, c.value, `temp[${ti}].${c.name}`, c, "value", site);
    for (const s of slots) {
      trueDirectRootEdges.push(s);
      incCount(tempInDeg, s.target);
    }
  }

  // 登记处 ③：rt.htab（Live / Deferred / DestroyingItem / Retained 表项）
  for (const e of view.htab.entries) {
    if (
      (e.state !== "Live" && e.state !== "Deferred" && e.state !== "DestroyingItem" && e.state !== "Retained") ||
      e.cell === null ||
      e.cell.state !== "alive"
    ) {
      continue;
    }
    const slots = jrtExtractTrueGcSlots(host, e.cell.value, `htab[${e.idx}:${e.state}]`, e.cell, "value", site);
    for (const s of slots) {
      trueDirectRootEdges.push(s);
      incCount(handleInDeg, s.target);
    }
  }

  // 登记处 ④：domain.liveObjs 载荷
  const trueOutSlots = new Map<GcObj, readonly TrueGcSlot[]>();
  for (const o of liveObjs) {
    const slots =
      o.cell.state === "alive"
        ? jrtExtractTrueGcSlots(host, o.cell.value, `${o.typeName}#${o.id}`, o.cell, "value", site)
        : [];
    trueOutSlots.set(o, slots);
    for (const s of slots) {
      incCount(heapInDeg, s.target);
    }
  }

  // 登记处 ⑤：rt.inFlightOwners
  for (let ii = 0; ii < view.inFlightOwners.length; ii++) {
    const item = view.inFlightOwners[ii]!;
    if (item.kind === "value") {
      const slots = jrtExtractTrueGcSlots(host, item.value, `inFlight[${ii}:${item.tag ?? "value"}]`, item, "value", site);
      for (const s of slots) {
        trueDirectRootEdges.push(s);
        incCount(inFlightInDeg, s.target);
      }
    } else {
      for (let ci = 0; ci < item.cells.length; ci++) {
        const c = item.cells[ci]!;
        if (c.dead || c.state !== "alive") continue;
        const slots = jrtExtractTrueGcSlots(host, c.value, `inFlight[${ii}].cell[${ci}]`, c, "value", site);
        for (const s of slots) {
          trueDirectRootEdges.push(s);
          incCount(inFlightInDeg, s.target);
        }
      }
    }
  }

  // FC-17 前置守恒断言：先于四项比对执行，失配立即中断，绝不产出任何 GC_AUDIT_*
  for (const o of liveObjs) {
    const sc = scopeInDeg.get(o) ?? 0;
    const tp = tempInDeg.get(o) ?? 0;
    const ht = handleInDeg.get(o) ?? 0;
    const hp = heapInDeg.get(o) ?? 0;
    const infl = inFlightInDeg.get(o) ?? 0;
    const total = sc + tp + ht + hp + infl;
    if (o.rc !== total) {
      const direction = total < o.rc ? "漏记(TrueTotalInDeg < rc)" : "重记/移出标记滞后(TrueTotalInDeg > rc)";
      host.assertion(
        `GC_AUDIT_TRUTH_INCONSISTENT: 对象 ${o.typeName}#${o.id}（分配于 ${o.site}）rc=${o.rc} != TrueTotalInDeg=${total} [${direction}]（scopes=${sc}, temps=${tp}, htab=${ht}, liveObjs=${hp}, inFlight=${infl}）@${site}`,
      );
    }
  }

  const trueDirectRoots = new Set<GcObj>();
  for (const e of trueDirectRootEdges) {
    if (domain.liveObjs.has(e.target)) trueDirectRoots.add(e.target);
  }

  // 独立 BFS 计算 TrueReachable
  const trueReachable = new Set<GcObj>();
  const queue: GcObj[] = [];
  for (const r of trueDirectRoots) {
    if (!trueReachable.has(r)) {
      trueReachable.add(r);
      queue.push(r);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    const outs = trueOutSlots.get(cur) ?? [];
    for (const s of outs) {
      if (domain.liveObjs.has(s.target) && !trueReachable.has(s.target)) {
        trueReachable.add(s.target);
        queue.push(s.target);
      }
    }
  }

  return {
    liveObjs,
    trueDirectRootEdges,
    trueDirectRoots,
    trueOutSlots,
    trueReachable,
  };
}

// ---------------------------------------------------------------------------
// 内部辅助：多重集比较、internalInDeg 计算、槽位集合比对
// ---------------------------------------------------------------------------

function countByTarget(slots: readonly { readonly target: GcObj }[]): Map<GcObj, number> {
  const m = new Map<GcObj, number>();
  for (const s of slots) m.set(s.target, (m.get(s.target) ?? 0) + 1);
  return m;
}

function compareMultisets(
  truthSlots: readonly { readonly target: GcObj }[],
  descSlots: readonly { readonly target: GcObj }[],
): { readonly kind: "missing" | "extra"; readonly target: GcObj; readonly truthCount: number; readonly descCount: number } | null {
  const tMap = countByTarget(truthSlots);
  const dMap = countByTarget(descSlots);
  for (const [obj, tc] of tMap) {
    const dc = dMap.get(obj) ?? 0;
    if (tc > dc) return { kind: "missing", target: obj, truthCount: tc, descCount: dc };
  }
  for (const [obj, dc] of dMap) {
    const tc = tMap.get(obj) ?? 0;
    if (dc > tc) return { kind: "extra", target: obj, truthCount: tc, descCount: dc };
  }
  return null;
}

/** 计算给定未标记集合 U 对目标对象 o 的内部入度 internalInDeg(U, o)（不含句柄载荷边，对齐 B2 定理 ② 与 GCA-24） */
function computeInternalInDeg(
  subset: ReadonlySet<GcObj>,
  trueOutSlots: ReadonlyMap<GcObj, readonly TrueGcSlot[]>,
): Map<GcObj, number> {
  const deg = new Map<GcObj, number>();
  for (const u of subset) {
    const outs = trueOutSlots.get(u) ?? [];
    for (const s of outs) {
      deg.set(s.target, (deg.get(s.target) ?? 0) + 1);
    }
  }
  return deg;
}

/** 计算给定容器与键的精确槽位映射（支持对象引用 + 字段/下标键精确对账） */
class SlotKeyTable {
  private readonly byContainer = new Map<object, Map<string | number, GcObj>>();

  has(container: object, key: string | number): boolean {
    return this.byContainer.get(container)?.has(key) === true;
  }

  get(container: object, key: string | number): GcObj | undefined {
    return this.byContainer.get(container)?.get(key);
  }

  /** 若该 (container, key) 已存在返回 false（重复访问），否则写入返回 true */
  add(container: object, key: string | number, target: GcObj): boolean {
    let inner = this.byContainer.get(container);
    if (inner === undefined) {
      inner = new Map<string | number, GcObj>();
      this.byContainer.set(container, inner);
    }
    if (inner.has(key)) return false;
    inner.set(key, target);
    return true;
  }

  size(): number {
    let n = 0;
    for (const m of this.byContainer.values()) n += m.size;
    return n;
  }
}

// ---------------------------------------------------------------------------
// 四项独立审计主入口（设计卡 §4.2 B、FC-14 / FC-15 / FC-17）
// ---------------------------------------------------------------------------

/**
 * 在静止安全点运行完整四项独立审计（先执行 FC-17 守恒前置校验）：
 * - 非静止态直接跳过（FC-14）
 * - truthCheckOnly 模式仅执行 FC-17 守恒校验，不跑四项比对
 * - 发现任何偏差立即抛对应 Violation("GC_AUDIT_*")
 */
export function runGcSafepointAudit(
  host: GcHost,
  view: RuntimeAuditView,
  site: string,
  filter?: GcTraceFilter,
): void {
  const domain = view.domain;
  if (!isQuiescentSafepoint(domain)) return;

  // 先校验类型描述符表本身合法（防越界 descIdx）
  validateGcTypeTable(host, domain, site);

  // FC-17：步进守恒前置校验必须最先执行；失配立即中断抛 GC_AUDIT_TRUTH_INCONSISTENT，绝不报 GC_AUDIT_*
  const truth = verifyGcTruthConservation(host, view, site);
  domain.auditStats.safepointChecks += 1;

  if (domain.truthCheckOnly) return;

  const { marked, directRoots: descDirectRoots } = gcMarkFromRoots(host, domain, {
    clearMarksAfter: true,
    site,
    traceFilter: filter,
  });
  domain.auditStats.totalMarkedCount += marked.size;

  const liveSet = domain.liveObjs;
  let danglingErr: Violation | null = null;
  let missedTraceErr: Violation | null = null;
  let missedRootErr: Violation | null = null;
  let missedDetachErr: Violation | null = null;

  // ---- 审计 2：悬根（GC_AUDIT_DANGLING_ROOT，四条件六子码） ----
  const checkTargetObj = (o: GcObj, where: string): void => {
    if (danglingErr !== null) return;
    if ((o.flags & JN_GC_FLAG_DEAD) !== 0 || o.rc <= 0 || o.domain !== domain || !liveSet.has(o)) {
      danglingErr = new Violation(
        "GC_AUDIT_DANGLING_ROOT",
        `[DEAD_TARGET] ${where} 指向已死或跨域对象 ${o.typeName}#${o.id}（rc=${o.rc}, flags=${o.flags}）`,
        site,
      );
      return;
    }
    if (!truth.trueReachable.has(o)) {
      danglingErr = new Violation(
        "GC_AUDIT_DANGLING_ROOT",
        `[UNREACHABLE_TARGET] ${where} 过标记不可达对象 ${o.typeName}#${o.id}（违反 M' ⊆ TrueReachable）`,
        site,
      );
    }
  };

  for (let frame = domain.shadowTop; frame !== null && danglingErr === null; frame = frame.prev) {
    for (let i = 0; i < frame.count; i++) {
      if (filter?.omitShadowSlot?.(frame, i) === true) continue;
      const o = frame.slots[i];
      if (o === null || o === undefined) continue;
      const where = `影子帧 #${frame.id}(${frame.fnName}) 槽位 ${frame.slotNames[i] ?? i}[${i}]`;
      checkTargetObj(o, where);
      if (danglingErr !== null) break;
      // 条件 ③：jrt 侧 boundCells 死槽与 mut 覆写一致性核对
      const bc = frame.boundCells[i];
      if (bc !== null && bc !== undefined) {
        if (bc.dead || bc.state === "moved" || bc.state === "uninit") {
          danglingErr = new Violation(
            "GC_AUDIT_DANGLING_ROOT",
            `[STALE_SLOT_NOT_NULLED] ${where} 对应宿主槽 ${bc.name} 已处于 ${bc.dead ? "dead" : bc.state}，但影子槽未置 NULL（仍指向 ${o.typeName}#${o.id}）`,
            site,
          );
          break;
        }
        const actual = view.resolveCellCurrentGcObj(bc);
        if (actual !== o) {
          danglingErr = new Violation(
            "GC_AUDIT_DANGLING_ROOT",
            `[STALE_SLOT_MISMATCH] ${where} 影子槽指向 ${o.typeName}#${o.id}，但宿主槽 ${bc.name} 当前实际指向 ${actual !== null ? `${actual.typeName}#${actual.id}` : "null"}`,
            site,
          );
          break;
        }
      }
    }
  }

  for (let r = domain.compositeRootsHead; r !== null && danglingErr === null; r = r.next) {
    if (r.hostKind === "handle_table") {
      if (filter?.omitAllHandles === true) continue;
      const ht = r.target as HandleTableAuditView;
      for (const e of ht.entries) {
        if (e.state !== "Live" && e.state !== "Deferred" && e.state !== "DestroyingItem" && e.state !== "Retained") continue;
        if (e.state === "Deferred" && filter?.omitDeferredHandles === true) continue;
        if (e.cell !== null && e.cell.state === "alive" && e.gcTypeIdx !== 0) {
          const slots = traceByDesc(host, domain, e.cell, "value", e.cell.value, e.gcTypeIdx, `htab[${e.idx}]`, site, {
            filter,
            typeDicts: e.typeDicts,
          });
          for (const s of slots) checkTargetObj(s.target, `句柄表复合根[${e.idx}:${e.state}]`);
        }
      }
    } else {
      if (filter?.omitCompositeRoot?.(r) === true) continue;
      const cell = r.target as Cell;
      const where = `复合根 #${r.id}(${r.hostKind}:${r.hostName})`;
      if (cell.dead) {
        danglingErr = new Violation(
          "GC_AUDIT_DANGLING_ROOT",
          `[DEAD_COMPOSITE_HOST] ${where} 宿主槽 ${cell.name} 存储已释放（dead=true）但未摘除复合根`,
          site,
        );
        break;
      }
      if (cell.state === "moved") {
        if (r.typeIdx !== 0) {
          const residualSlots = traceByDesc(host, domain, cell, "value", cell.value, r.typeIdx, where, site, {
            filter,
            typeDicts: r.typeDicts,
          });
          if (residualSlots.length > 0) {
            danglingErr = new Violation(
              "GC_AUDIT_DANGLING_ROOT",
              `[STALE_COMPOSITE_NOT_CLEARED] ${where} 宿主槽 ${cell.name} 已移交（moved），但 trace_fn 仍返回 ${residualSlots.length} 条残留强边`,
              site,
            );
            break;
          }
        }
      } else if (cell.state === "alive" && r.typeIdx !== 0) {
        const slots = traceByDesc(host, domain, cell, "value", cell.value, r.typeIdx, where, site, {
          filter,
          typeDicts: r.typeDicts,
        });
        for (const s of slots) checkTargetObj(s.target, where);
      }
    }
  }

  // ---- 审计 3：漏追踪（GC_AUDIT_MISSED_TRACE，多重集精确对账，含多余伪边） ----
  for (const o of truth.liveObjs) {
    if (missedTraceErr !== null) break;
    const truthSlots = truth.trueOutSlots.get(o) ?? [];
    const descSlots =
      o.cell.state === "alive"
        ? traceByDesc(host, domain, o.cell, "value", o.cell.value, o.typeIdx, `${o.typeName}#${o.id}`, site, {
            filter,
            typeDicts: o.typeDicts,
          })
        : [];
    const diff = compareMultisets(truthSlots, descSlots);
    if (diff !== null) {
      missedTraceErr = new Violation(
        "GC_AUDIT_MISSED_TRACE",
        diff.kind === "missing"
          ? `对象 ${o.typeName}#${o.id}(typeIdx=${o.typeIdx}) 漏追踪到 ${diff.target.typeName}#${diff.target.id}（真值 ${diff.truthCount} 条，描述符 ${diff.descCount} 条）`
          : `对象 ${o.typeName}#${o.id}(typeIdx=${o.typeIdx}) 产出多余伪边指向 ${diff.target.typeName}#${diff.target.id}（真值 ${diff.truthCount} 条，描述符 ${diff.descCount} 条）`,
        site,
      );
    }
  }

  for (let r = domain.compositeRootsHead; r !== null && missedTraceErr === null; r = r.next) {
    if (r.hostKind === "handle_table") {
      if (filter?.omitAllHandles === true) continue;
      const ht = r.target as HandleTableAuditView;
      for (const e of ht.entries) {
        if (e.state !== "Live" && e.state !== "Deferred" && e.state !== "DestroyingItem" && e.state !== "Retained") continue;
        if (e.state === "Deferred" && filter?.omitDeferredHandles === true) continue;
        if (e.cell === null || e.cell.state !== "alive") continue;
        const truthSlots = jrtExtractTrueGcSlots(host, e.cell.value, `htab[${e.idx}]`, e.cell, "value", site);
        const descSlots = traceByDesc(host, domain, e.cell, "value", e.cell.value, e.gcTypeIdx, `htab[${e.idx}]`, site, {
          filter,
          typeDicts: e.typeDicts,
        });
        const diff = compareMultisets(truthSlots, descSlots);
        if (diff !== null) {
          missedTraceErr = new Violation(
            "GC_AUDIT_MISSED_TRACE",
            diff.kind === "missing"
              ? `句柄表项 [${e.idx}:${e.state}](gcTypeIdx=${e.gcTypeIdx}) 漏追踪到 ${diff.target.typeName}#${diff.target.id}（真值 ${diff.truthCount} 条，描述符 ${diff.descCount} 条）`
              : `句柄表项 [${e.idx}:${e.state}](gcTypeIdx=${e.gcTypeIdx}) 产出多余伪边指向 ${diff.target.typeName}#${diff.target.id}（真值 ${diff.truthCount} 条，描述符 ${diff.descCount} 条）`,
            site,
          );
          break;
        }
      }
    } else {
      if (filter?.omitCompositeRoot?.(r) === true) continue;
      const cell = r.target as Cell;
      if (cell.dead || cell.state !== "alive") continue;
      const truthSlots = jrtExtractTrueGcSlots(host, cell.value, `comp#${r.id}:${r.hostName}`, cell, "value", site);
      const descSlots = traceByDesc(host, domain, cell, "value", cell.value, r.typeIdx, `comp#${r.id}:${r.hostName}`, site, {
        filter,
        typeDicts: r.typeDicts,
      });
      const diff = compareMultisets(truthSlots, descSlots);
      if (diff !== null) {
        missedTraceErr = new Violation(
          "GC_AUDIT_MISSED_TRACE",
          diff.kind === "missing"
            ? `复合根 #${r.id}(${r.hostName}, typeIdx=${r.typeIdx}) 漏追踪到 ${diff.target.typeName}#${diff.target.id}（真值 ${diff.truthCount} 条，描述符 ${diff.descCount} 条）`
            : `复合根 #${r.id}(${r.hostName}, typeIdx=${r.typeIdx}) 产出多余伪边指向 ${diff.target.typeName}#${diff.target.id}（真值 ${diff.truthCount} 条，描述符 ${diff.descCount} 条）`,
          site,
        );
      }
    }
  }

  // ---- 审计 1：漏根（GC_AUDIT_MISSED_ROOT，排除已归类为漏追踪的情形） ----
  for (const rootObj of truth.trueDirectRoots) {
    if (!descDirectRoots.has(rootObj)) {
      const holder = truth.trueDirectRootEdges.find((e) => e.target === rootObj)?.path ?? "<unknown>";
      missedRootErr = new Violation(
        "GC_AUDIT_MISSED_ROOT",
        `直接根对象 ${rootObj.typeName}#${rootObj.id}（分配于 ${rootObj.site}，真实持有槽 ${holder}）未被影子帧或复合根登记`,
        site,
      );
      break;
    }
  }
  if (missedRootErr === null && missedTraceErr === null) {
    const unmarkedSet = new Set<GcObj>();
    for (const o of truth.liveObjs) {
      if (!marked.has(o)) unmarkedSet.add(o);
    }
    const internalDeg = computeInternalInDeg(unmarkedSet, truth.trueOutSlots);
    for (const o of unmarkedSet) {
      const ideg = internalDeg.get(o) ?? 0;
      if (ideg < o.rc || truth.trueReachable.has(o)) {
        missedRootErr = new Violation(
          "GC_AUDIT_MISSED_ROOT",
          `未标记存活对象 ${o.typeName}#${o.id}（分配于 ${o.site}）守恒失衡：internalInDeg=${ideg} < rc=${o.rc}（trueReachable=${truth.trueReachable.has(o)}）`,
          site,
        );
        break;
      }
    }
  }

  // ---- 审计 4：漏拆边（GC_AUDIT_MISSED_DETACH，非破坏性逐槽精确对账） ----
  for (const o of truth.liveObjs) {
    if (missedDetachErr !== null) break;
    const truthSlots = truth.trueOutSlots.get(o) ?? [];
    const truthTable = new SlotKeyTable();
    for (const ts of truthSlots) {
      truthTable.add(ts.container, ts.key, ts.target);
    }
    const visitedTable = new SlotKeyTable();
    const desc = lookupGcTypeDesc(host, domain, o.typeIdx, site);
    detachByDesc(
      host,
      domain,
      o,
      desc,
      (slot) => {
        if (missedDetachErr !== null) return;
        if (!visitedTable.add(slot.container, slot.key, slot.target)) {
          missedDetachErr = new Violation(
            "GC_AUDIT_MISSED_DETACH",
            `对象 ${o.typeName}#${o.id} 拆边遍历重复访问同一槽位 ${slot.path}`,
            site,
          );
          return;
        }
        const expectedTarget = truthTable.get(slot.container, slot.key);
        if (expectedTarget === undefined || expectedTarget !== slot.target) {
          missedDetachErr = new Violation(
            "GC_AUDIT_MISSED_DETACH",
            `对象 ${o.typeName}#${o.id} 拆边遍历误触非真值强槽位 ${slot.path}（目标 ${slot.target.typeName}#${slot.target.id}）`,
            site,
          );
        }
      },
      site,
      filter,
    );
    if (missedDetachErr === null) {
      for (const ts of truthSlots) {
        if (!visitedTable.has(ts.container, ts.key)) {
          missedDetachErr = new Violation(
            "GC_AUDIT_MISSED_DETACH",
            `对象 ${o.typeName}#${o.id}(typeIdx=${o.typeIdx}) 漏拆强 gc 槽位 ${ts.path}（指向 ${ts.target.typeName}#${ts.target.id}）`,
            site,
          );
          break;
        }
      }
    }
  }

  const missedRootsCount = missedRootErr !== null ? 1 : 0;
  const danglingRootsCount = danglingErr !== null ? 1 : 0;
  const missedTracesCount = missedTraceErr !== null ? 1 : 0;
  const missedDetachesCount = missedDetachErr !== null ? 1 : 0;

  domain.auditStats.missedRoots += missedRootsCount;
  domain.auditStats.danglingRoots += danglingRootsCount;
  domain.auditStats.missedTraces += missedTracesCount;
  domain.auditStats.missedDetaches += missedDetachesCount;

  host.recordGoldenEvent?.({
    kind: "gc_safepoint_audit",
    liveCount: truth.liveObjs.length,
    markedCount: marked.size,
    unmarkedCount: truth.liveObjs.length - marked.size,
    missedRoots: missedRootsCount,
    danglingRoots: danglingRootsCount,
    missedTraces: missedTracesCount,
    missedDetaches: missedDetachesCount,
    site,
  });

  if (danglingErr !== null) throw danglingErr;
  if (missedTraceErr !== null) throw missedTraceErr;
  if (missedRootErr !== null) throw missedRootErr;
  if (missedDetachErr !== null) throw missedDetachErr;
}

// ---------------------------------------------------------------------------
// B2 24 向量回放只读快照评估（对齐 GcCycleAudit.lean evalAuditVector）
// ---------------------------------------------------------------------------

export function runGcAuditSnapshot(
  host: GcHost,
  view: RuntimeAuditView,
  site: string,
  filter?: GcTraceFilter,
): GcAuditVectorSnapshot {
  const domain = view.domain;
  validateGcTypeTable(host, domain, site);
  // 同样强制先跑 FC-17 步进守恒前置校验，确保 24 条向量构图与独立真值严格一致
  const truth = verifyGcTruthConservation(host, view, site);

  const { marked: markedSet } = gcMarkFromRoots(host, domain, {
    clearMarksAfter: true,
    site,
    traceFilter: filter,
  });

  const marked: GcObj[] = [];
  const unmarked: GcObj[] = [];
  const unmarkedSet = new Set<GcObj>();
  for (const o of truth.liveObjs) {
    if (markedSet.has(o)) {
      marked.push(o);
    } else {
      unmarked.push(o);
      unmarkedSet.add(o);
    }
  }

  const internalDeg = computeInternalInDeg(unmarkedSet, truth.trueOutSlots);
  const objects: GcAuditObjectSnapshot[] = truth.liveObjs.map((o) => {
    const isMarked = markedSet.has(o);
    const iDeg = internalDeg.get(o) ?? 0;
    const balanced = isMarked ? true : o.rc === iDeg;
    return { obj: o, marked: isMarked, rc: o.rc, internalInDeg: iDeg, balanced };
  });

  const imbalanced = unmarked.filter((o) => o.rc !== (internalDeg.get(o) ?? 0));
  const allBalanced = imbalanced.length === 0;
  const unreachableClean = unmarked.every((o) => !truth.trueReachable.has(o));
  const uEmpty = unmarked.length === 0;
  const allMarkedReachable = marked.every((o) => truth.trueReachable.has(o));

  // 对齐 formal/vectors/gc_cycle_audit_cases.json verdictRules
  let verdict: GcAuditVerdict;
  if (!allBalanced || (allMarkedReachable && !unreachableClean)) {
    verdict = "AUDIT_IMBALANCE_DETECTED";
  } else if (allBalanced && !allMarkedReachable) {
    verdict = "OVERMARK_MASKED_CYCLE";
  } else if (uEmpty) {
    verdict = "ALL_REACHABLE";
  } else {
    verdict = "UNREACHABLE_CYCLE_CLEAN";
  }

  // 对齐 GcCycleAudit.lean evalSurvivingMinRcAfterDetach：按完整可达集 M_full 计算拆白集 W_full 后的最小黑集 rc
  const whiteFull = new Set<GcObj>();
  const blackFull: GcObj[] = [];
  for (const o of truth.liveObjs) {
    if (truth.trueReachable.has(o)) blackFull.push(o);
    else whiteFull.add(o);
  }
  const whiteFullInDeg = computeInternalInDeg(whiteFull, truth.trueOutSlots);
  let survivingMinRcAfterDetach = 0;
  if (blackFull.length > 0) {
    survivingMinRcAfterDetach = Number.POSITIVE_INFINITY;
    for (const b of blackFull) {
      const after = b.rc - (whiteFullInDeg.get(b) ?? 0);
      if (after < survivingMinRcAfterDetach) survivingMinRcAfterDetach = after;
    }
  }

  return {
    marked,
    unmarked,
    objects,
    allBalanced,
    unreachableClean,
    uEmpty,
    allMarkedReachable,
    verdict,
    imbalanced,
    survivingMinRcAfterDetach,
  };
}
