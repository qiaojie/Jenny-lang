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
  if (muteDepth > 0) return; // 结论不进本单元的环节不计数（见 withSkipsMuted）
  events.push({ rule, category, site });
}

let muteDepth = 0;

/**
 * 在不决定本单元接受与否的环节里跑 `fn`，期间的 skip() 不记账。只用于诊断整体丢弃、只取派生产物的环节——
 * 目前是 sema/check.ts 的依赖流摘要（对依赖实现跑所有权检查只为取 flowImpls，诊断全部丢弃；用户 2026-11-11 裁定，S2.1c T2）。
 * 与探阶段不同：这里只静音 skip()，不短路其他效应
 */
export function withSkipsMuted<T>(fn: () => T): T {
  muteDepth += 1;
  try {
    return fn();
  } finally {
    muteDepth -= 1;
  }
}

/**
 * 门禁内跳过点的归属切片（S2.1b-4 第 6 步，P-22 §2.6）：`gated` 类每个跳过点写明由哪一片放开；放开时必须同时补类型，
 * 否则该点退成静默放行。存储域构造器按 next_full_implementation_plan §4 的切片表；宿主名按其所属特性。
 */
export const GATED_CTOR_OWNER: Readonly<Record<string, string>> = {
  arena: "S2.3", gc: "S2.4", shared: "S3.3", raw: "S4.1", // handle / borrow 随 S2.2-1 放开，不再有门禁内跳过点
};
export function gatedOwnerOfHost(name: string): string {
  if (name === "BumpArena") return "S2.3";
  if (name === "ThreadLocal" || name === "FiberLocal") return "S3.4";
  return "S3.3"; // Fiber / FiberScope / 锁 / 通道 / Atomic / WaitGroup 等并发原语（S3.1–S3.3，按 S3.3 记账）
}

export function resetSkips(): void {
  events.length = 0;
}

/** 统一复位入口（`state_reset.ts`）：累加器清空，静音 / 探阶段深度归零（检查中途抛异常没走到 finally / probeEnd 也不会残留） */
export function resetSkipAuditState(): void {
  events.length = 0;
  muteDepth = 0;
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
