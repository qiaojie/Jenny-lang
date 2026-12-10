// ============================================================================
// verify/skip_audit —— 检查器跳过点统一计数（P-22 §2.6 / S2.1b-1）
//
// “接受 = 证明过”之前，检查器在算不出结论的位置静默放行（M2 Q4 临时口径）。
// 本模块不改行为，只把每一处放行记到四类之一：
//   reported    已报错：别处已有诊断拒绝本程序，不重复计数语义
//   gated       门禁内：特性未放开（E0109 已拦），对应切片放开时必须补类型
//   external    外部成员：导入模块蓝图不可用，按 surface/02 §7 第 7 条不判
//   capability  能力缺口：检查器没实现的形态——回归门禁此类必须为 0
// 所有跳过必须经 skip() 留痕；新增静默 return 视为缺陷（清单 E28 门禁）。
// ============================================================================

export type SkipCategory = "reported" | "gated" | "external" | "capability";

export const SKIP_CATEGORY_NAMES: Record<SkipCategory, string> = {
  reported: "已报错",
  gated: "门禁内",
  external: "外部成员",
  capability: "能力缺口",
};

interface SkipEvent {
  readonly rule: string;
  readonly category: SkipCategory;
  readonly site: string;
}

const events: SkipEvent[] = [];

/**
 * 记一次跳过。`rule` 是被绕过的规则（诊断码或检查名），`site` 给出定位（文件:行 或
 * 源码描述）。只计数、不改变调用方行为。
 */
export function skip(rule: string, category: SkipCategory, site: string): void {
  if (probeDepth > 0) return; // 探阶段不计数（S5b1-1）
  events.push({ rule, category, site });
}

/**
 * 门禁内跳过点的归属切片（S2.1b-4 第 6 步，P-22 §2.6）：`gated` 类每个跳过点写明由哪一片放开；放开时必须同时补类型，
 * 否则该点退成静默放行。存储域构造器按 next_full_implementation_plan §4 的切片表；宿主名按其所属特性。
 */
export const GATED_CTOR_OWNER: Readonly<Record<string, string>> = {
  shared: "S3.3", // handle / borrow 随 S2.2-1 放开，arena 随 S2.3 放开，gc 随 S2.4-1 放开，raw 随 FFI-1 放开，均不再有门禁内跳过点
};
export function gatedOwnerOfHost(name: string): string {
  if (name === "ThreadLocal" || name === "FiberLocal") return "S3.4";
  return "S3.3"; // Fiber / FiberScope / 锁 / 通道 / Atomic / WaitGroup 等并发原语（S3.1–S3.3，按 S3.3 记账）
}

/** 从表面/核心 TypeExpr 中提取首个门禁内存储域或宿主的精确归属切片（S2.4 / S3.3 / S3.4 / S4.1）；找不到返回 null */
export function exactGatedOwnerOfTypeExpr(t: unknown, depth = 0): string | null {
  if (t === null || t === undefined || typeof t !== "object" || depth > 8) return null;
  const w = t as Record<string, unknown>;
  if (w.kind === "TypeRef") {
    const ctor = w.ctor as string;
    if (ctor in GATED_CTOR_OWNER) return GATED_CTOR_OWNER[ctor]!;
    return exactGatedOwnerOfTypeExpr(w.inner, depth + 1);
  }
  if (w.kind === "TypeName") {
    const path = w.path as string[] | undefined;
    const head = path?.[path.length - 1];
    if (head === "ThreadLocal" || head === "FiberLocal" || head === "Fiber" || head === "FiberScope" || head === "Channel" || head === "Mutex" || head === "RwLock" || head === "Atomic" || head === "WaitGroup") {
      return gatedOwnerOfHost(head);
    }
    const segArgs = w.segArgs as unknown[][] | undefined;
    if (segArgs !== undefined) {
      for (const seg of segArgs) for (const a of seg) { const o = exactGatedOwnerOfTypeExpr(a, depth + 1); if (o !== null) return o; }
    }
    return null;
  }
  if (w.kind === "TypeSlice" || w.kind === "TypeArray") return exactGatedOwnerOfTypeExpr(w.elem, depth + 1);
  if (w.kind === "TypeNullable") return exactGatedOwnerOfTypeExpr(w.inner, depth + 1);
  if (w.kind === "TypeResult") return exactGatedOwnerOfTypeExpr(w.ok, depth + 1);
  if (w.kind === "TypeTuple") {
    for (const a of (w.items as unknown[]) ?? []) { const o = exactGatedOwnerOfTypeExpr(a, depth + 1); if (o !== null) return o; }
    return null;
  }
  if (w.kind === "TypeDyn") return exactGatedOwnerOfTypeExpr(w.target, depth + 1);
  return null;
}

export function resetSkips(): void {
  events.length = 0;
}

/** 统一复位入口（`state_reset.ts`）：累加器清空，探阶段深度归零（检查中途抛异常没走到 probeEnd 也不会残留） */
export function resetSkipAuditState(): void {
  events.length = 0;
  probeDepth = 0;
}

/** 四类各自的累计次数（按记录顺序返回类别） */
export function skipCounts(): ReadonlyMap<SkipCategory, number> {
  const m = new Map<SkipCategory, number>();
  for (const e of events) m.set(e.category, (m.get(e.category) ?? 0) + 1);
  return m;
}

/** 各类别 × 规则 的明细计数 */
export function skipByRule(): ReadonlyMap<string, number> {
  const m = new Map<string, number>();
  for (const e of events) {
    const k = `${e.category}/${e.rule}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** 回滚点（所有权检查器的循环不动点重跑用，结构设计卡 §2.5 第 5 条）：记下当前事件数 */
export function skipMark(): number {
  return events.length;
}
/** 回到 `skipMark()` 记下的位置：丢掉之后记的事件（那一趟检查的结论整体作废、会重跑） */
export function skipRollback(mark: number): void {
  if (mark < events.length) events.length = mark;
}

export function skipEvents(): readonly SkipEvent[] {
  return events;
}

// ============================================================================
// S5b1-1：两阶段类型检查的"探"阶段标志（S5 设计 §4.1、表 3b）
// probeType 对同一表达式先跑一遍推导拿类型，再带期望类型提交——探阶段只允许
// 读、不许留下任何效应。所有效应入口（diag/skip/注解表/模块状态）统一用
// probing() 在入口短路，不需要逐调用点改造。
// ============================================================================

let probeDepth = 0;

/** 进入探阶段（与 probeEnd 成对，可嵌套） */
export function probeBegin(): void {
  probeDepth += 1;
}

/** 离开探阶段 */
export function probeEnd(): void {
  probeDepth -= 1;
}

/** 当前是否在探阶段——效应函数在入口以此短路 */
export function probing(): boolean {
  return probeDepth > 0;
}
