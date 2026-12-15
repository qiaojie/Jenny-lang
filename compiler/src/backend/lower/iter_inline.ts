// ============================================================================
// backend/lower/iter_inline —— P-23b v1.2 / P39-2 共用 `iter fn` 展开规划层
//
// 依据：R01 §6.2、R08 §4.4-§4.5、R09 §4.3、P-23b v1.2 §3.3/§3.5、P-39 v1.2 §3.2。
//
// 铁律：
//   - JS 与 C99 后端共享同一份展开规划、控制码协议与跨模块目标解析；
//   - 零 verify/ 依赖、零 backend/js/ 依赖、零 backend/c99/ 依赖、零模块级可变状态（过 E37 / E43）。
// ============================================================================

import {
  type Block,
  type Expr,
  type FnDecl,
  type ForIterMeta,
  type ForStmt,
  type ImplDecl,
  type ModuleFile,
  type Pattern,
  type Stmt,
  type TypeExpr,
  moduleKeyOf,
  NON_CHILD_KEYS,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { declKeyOfDecl, nomName } from "../../sema/type_names.ts";

/** 语言可观测的静态 `iter fn` 嵌套展开深度硬上限（R01 §6.2 / P-23b P23b-Q8） */
export const MAX_ITER_INLINE_DEPTH = 16;

// ---------------------------------------------------------------------------
// 多 yield 局部函数外提控制码协议（P-23b v1.2 §3.3.1，零冲突整数编码）
// ---------------------------------------------------------------------------
//   0        : 正常结束或 continue 当前 for
//   1        : break 当前 for
//   2        : return / raise / ? 退出外层函数
//   3 + 2*k  : break 第 k 层外围循环（k = 0 为紧邻的直接外层循环）
//   4 + 2*k  : continue 第 k 层外围循环（k = 0 为紧邻的直接外层循环）
// ---------------------------------------------------------------------------

export const ITER_CTRL_CONTINUE = 0;
export const ITER_CTRL_BREAK = 1;
export const ITER_CTRL_RETURN = 2;

export function iterCtrlBreakOuter(depthAbove: number): number {
  return 3 + 2 * depthAbove;
}

export function iterCtrlContinueOuter(depthAbove: number): number {
  return 4 + 2 * depthAbove;
}

/**
 * 嵌套外层迭代体翻译内层返回控制码（P-23b v1.2 §3.3.1）：
 *   0 → 0（内层正常完成，外层继续）
 *   1 → 0（内层 break，仅退出内层，外层继续）
 *   2 → 2（函数级 return / raise / ? 透传）
 *   3 → 1（break 紧邻外层 = break 当前层）
 *   4 → 0（continue 紧邻外层 = continue 当前层）
 *   >=5 → code - 2（更外层 break/continue 深度减 1）
 */
export function translateNestedIterCtrl(code: number): number {
  if (code === ITER_CTRL_CONTINUE || code === ITER_CTRL_BREAK) return ITER_CTRL_CONTINUE;
  if (code === ITER_CTRL_RETURN) return ITER_CTRL_RETURN;
  if (code === 3) return ITER_CTRL_BREAK;
  if (code === 4) return ITER_CTRL_CONTINUE;
  return code >= 5 ? code - 2 : ITER_CTRL_CONTINUE;
}

// ---------------------------------------------------------------------------
// 1. 迭代体 yield 站点统计与展开策略（m=0 / m=1 直联 / m>=2 外提）
// ---------------------------------------------------------------------------

export type IterExpansionStrategy = "empty" | "inline_single" | "hoist_multi";

export interface IterYieldPlan {
  readonly yieldCount: number;
  readonly strategy: IterExpansionStrategy;
  readonly hasReturnInIter: boolean;
  readonly yieldSpans: readonly SourceSpan[];
}

export function planIterExpansion(body: Block): IterYieldPlan {
  const yieldSpans: SourceSpan[] = [];
  let hasReturnInIter = false;
  const seen = new Set<object>();

  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    const o = v as Record<string, unknown>;
    if (o.kind === "ClosureExpr") return; // 闭包内控制流独立
    if (o.kind === "YieldStmt") {
      yieldSpans.push(o.span as SourceSpan);
    } else if (o.kind === "ReturnStmt") {
      hasReturnInIter = true;
    }
    for (const k of Object.keys(o)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(o[k]);
    }
  };

  walk(body);
  const yieldCount = yieldSpans.length;
  const strategy: IterExpansionStrategy =
    yieldCount === 0 ? "empty" : yieldCount === 1 ? "inline_single" : "hoist_multi";
  return { yieldCount, strategy, hasReturnInIter, yieldSpans };
}

// ---------------------------------------------------------------------------
// 2. 调用方 for 循环体控制流与外层捕获分析（供 m>=2 外提局部函数生成环境结构体）
// ---------------------------------------------------------------------------

export interface ForBodyFlowAnalysis {
  readonly hasBreak: boolean;
  readonly hasContinue: boolean;
  readonly hasReturnOrRaise: boolean;
  readonly outerBreakLabels: readonly string[];
  readonly outerContinueLabels: readonly string[];
  readonly capturedNames: readonly string[];
  readonly mutatedNames: ReadonlySet<string>;
}

function collectPatternNames(p: Pattern, out: Set<string>): void {
  switch (p.kind) {
    case "PatternBinding":
      out.add(p.name);
      return;
    case "PatternTuple":
      for (const it of p.items) collectPatternNames(it, out);
      return;
    case "PatternVariant":
      for (const it of p.tuple ?? []) collectPatternNames(it, out);
      for (const f of p.record ?? []) {
        if (f.pattern !== null) collectPatternNames(f.pattern, out);
        else out.add(f.name);
      }
      return;
    case "PatternSome":
    case "PatternOk":
    case "PatternErr":
      collectPatternNames(p.inner, out);
      return;
    default:
      return;
  }
}

function collectCondIsNames(e: Expr, out: Set<string>): void {
  if (e.kind === "IsTestExpr") {
    collectPatternNames(e.pattern, out);
    return;
  }
  if (e.kind === "BinaryExpr" && e.op === "&&") {
    collectCondIsNames(e.left, out);
    collectCondIsNames(e.right, out);
  }
}

/**
 * 静态分析调用方 `for` 循环体对控制流跳转（break/continue/return/raise/?）
 * 及外层局部变量的捕获与修改集合。
 */
export function analyzeForBodyFlow(stmt: ForStmt): ForBodyFlowAnalysis {
  let hasBreak = false;
  let hasContinue = false;
  let hasReturnOrRaise = false;
  const outerBreakSet = new Set<string>();
  const outerContinueSet = new Set<string>();
  const capturedOrder: string[] = [];
  const capturedSet = new Set<string>();
  const mutatedNames = new Set<string>();

  const initLocals = new Set<string>();
  if (stmt.item !== null) initLocals.add(stmt.item);
  if (stmt.second !== null) initLocals.add(stmt.second);
  if (stmt.itemPattern !== null) collectPatternNames(stmt.itemPattern, initLocals);

  const scopes: Set<string>[] = [initLocals];
  const innerLoopLabels: (string | null)[] = [];

  const isLocal = (name: string): boolean => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      if (scopes[i]!.has(name)) return true;
    }
    return false;
  };

  const noteUse = (name: string, mutated = false): void => {
    if (isLocal(name)) return;
    if (!capturedSet.has(name)) {
      capturedSet.add(name);
      capturedOrder.push(name);
    }
    if (mutated) mutatedNames.add(name);
  };

  const noteBreak = (label: string | null): void => {
    if (label === null) {
      if (innerLoopLabels.length === 0) hasBreak = true;
      return;
    }
    if (innerLoopLabels.includes(label)) return;
    if (stmt.label !== null && label === stmt.label) {
      hasBreak = true;
    } else {
      outerBreakSet.add(label);
    }
  };

  const noteContinue = (label: string | null): void => {
    if (label === null) {
      if (innerLoopLabels.length === 0) hasContinue = true;
      return;
    }
    if (innerLoopLabels.includes(label)) return;
    if (stmt.label !== null && label === stmt.label) {
      hasContinue = true;
    } else {
      outerContinueSet.add(label);
    }
  };

  const walkBlock = (b: Block, extra?: Set<string>): void => {
    scopes.push(extra ?? new Set());
    for (const s of b.stmts) walkStmt(s);
    if (b.tail !== null) walkExpr(b.tail);
    scopes.pop();
  };

  const walkStmt = (s: Stmt): void => {
    switch (s.kind) {
      case "AnnotatedStmt":
        walkStmt(s.stmt);
        return;
      case "ValStmt":
        walkExpr(s.value);
        collectPatternNames(s.pattern, scopes[scopes.length - 1]!);
        return;
      case "VarStmt":
        walkExpr(s.value);
        scopes[scopes.length - 1]!.add(s.name);
        return;
      case "AssignStmt":
        noteUse(s.target.base, true);
        for (const seg of s.target.path) {
          if (seg.kind === "index") walkExpr(seg.index);
        }
        walkExpr(s.value);
        return;
      case "DropStmt":
        if (s.target.kind === "IdentExpr") noteUse(s.target.name, true);
        else if (s.target.kind === "SelfExpr") noteUse("self", true);
        else walkExpr(s.target);
        return;
      case "ReturnStmt":
        hasReturnOrRaise = true;
        if (s.value !== null) walkExpr(s.value);
        return;
      case "RaiseStmt":
        hasReturnOrRaise = true;
        walkExpr(s.value);
        return;
      case "YieldStmt":
        walkExpr(s.value);
        return;
      case "BreakStmt":
        noteBreak(s.label);
        return;
      case "ContinueStmt":
        noteContinue(s.label);
        return;
      case "GuardStmt":
        walkExpr(s.cond);
        walkBlock(s.elseBlock);
        collectCondIsNames(s.cond, scopes[scopes.length - 1]!);
        return;
      case "WhileStmt": {
        walkExpr(s.cond);
        const wLoc = new Set<string>();
        collectCondIsNames(s.cond, wLoc);
        innerLoopLabels.push(s.label);
        walkBlock(s.body, wLoc);
        innerLoopLabels.pop();
        return;
      }
      case "ForStmt": {
        if (s.iterMode === "own" && s.iter.kind === "IdentExpr") noteUse(s.iter.name, true);
        else walkExpr(s.iter);
        const fLoc = new Set<string>();
        if (s.item !== null) fLoc.add(s.item);
        if (s.second !== null) fLoc.add(s.second);
        if (s.itemPattern !== null) collectPatternNames(s.itemPattern, fLoc);
        innerLoopLabels.push(s.label);
        walkBlock(s.body, fLoc);
        innerLoopLabels.pop();
        return;
      }
      case "MaskStmt":
      case "UncheckStmt":
        walkBlock(s.body);
        return;
      case "RcheckStmt":
        for (const n of s.names) noteUse(n, false);
        walkBlock(s.body);
        return;
      case "ExprStmt":
        walkExpr(s.expr);
        return;
    }
  };

  const markRootMut = (e: Expr): void => {
    let cur: Expr = e;
    while (cur.kind === "OwnExpr" || cur.kind === "FieldExpr" || cur.kind === "IndexExpr" || cur.kind === "UnaryExpr") {
      if (cur.kind === "OwnExpr") cur = cur.inner;
      else if (cur.kind === "FieldExpr") cur = cur.target;
      else if (cur.kind === "IndexExpr") cur = cur.target;
      else if (cur.kind === "UnaryExpr" && cur.op === "*") cur = cur.operand;
      else break;
    }
    if (cur.kind === "IdentExpr") noteUse(cur.name, true);
    else if (cur.kind === "SelfExpr") noteUse("self", true);
  };

  const walkExpr = (e: Expr): void => {
    switch (e.kind) {
      case "IdentExpr":
        noteUse(e.name, false);
        return;
      case "SelfExpr":
        noteUse("self", false);
        return;
      case "OwnExpr":
        markRootMut(e.inner);
        walkExpr(e.inner);
        return;
      case "PropagateExpr":
        hasReturnOrRaise = true;
        walkExpr(e.inner);
        return;
      case "DivergeExpr":
        if (e.form === "return") {
          hasReturnOrRaise = true;
          if (e.value !== null) walkExpr(e.value);
        } else if (e.form === "break") {
          noteBreak(e.label);
        } else {
          noteContinue(e.label);
        }
        return;
      case "CallExpr": {
        if (e.callee.kind === "FieldExpr") {
          // 接收者可能被 mut self / own self 修改或消费，保守标 mutated（如果它是非本循环的局部绑定）
          const calleeInfo = e.inst?.callee;
          const recvMayMut =
            calleeInfo === undefined ||
            (calleeInfo.kind === "builtin" && (calleeInfo.recvMode === "mut" || calleeInfo.recvMode === "own")) ||
            (calleeInfo.kind === "fn" && calleeInfo.fn.params.some((p) => p.isSelf && (p.mode === "mut" || p.mode === "own"))) ||
            (calleeInfo.kind === "trait_method" && calleeInfo.fn.params.some((p) => p.isSelf && (p.mode === "mut" || p.mode === "own")));
          if (recvMayMut) markRootMut(e.callee.target);
          walkExpr(e.callee.target);
        } else if (e.callee.kind !== "IdentExpr" || isLocal(e.callee.name)) {
          walkExpr(e.callee);
        } else {
          // 可能是局部闭包变量（外层捕获）或顶层函数名；外层捕获筛选时会与已知外层局部集合求交
          noteUse(e.callee.name, false);
        }
        for (const a of e.args) {
          if (a.mode === "mut" || a.mode === "own") markRootMut(a.value);
          walkExpr(a.value);
        }
        return;
      }
      case "FieldExpr":
      case "OptChainExpr":
        walkExpr(e.target);
        return;
      case "IndexExpr":
        walkExpr(e.target);
        walkExpr(e.index);
        return;
      case "CastExpr":
        walkExpr(e.target);
        return;
      case "UnaryExpr":
        walkExpr(e.operand);
        return;
      case "BinaryExpr":
        walkExpr(e.left);
        walkExpr(e.right);
        return;
      case "IsTestExpr":
        walkExpr(e.target);
        return;
      case "TupleExpr":
      case "ArrayLitExpr":
        for (const it of e.items) walkExpr(it);
        return;
      case "NewExpr":
        if (e.head.arena !== null) noteUse(e.head.arena, true);
        for (const opt of e.options) walkExpr(opt.value);
        walkExpr(e.operand);
        return;
      case "ConstructExpr":
        if (e.head.kind === "ArrayHead") walkExpr(e.head.len);
        if (e.init !== null) {
          if (e.init.kind === "FieldInits") {
            for (const f of e.init.items) {
              if (f.value !== null) walkExpr(f.value);
              else noteUse(f.name, false);
            }
          } else if (e.init.kind === "PosInits") {
            for (const x of e.init.items) walkExpr(x);
          } else {
            walkExpr(e.init.value);
          }
        }
        return;
      case "IfExpr": {
        walkExpr(e.cond);
        const tLoc = new Set<string>();
        collectCondIsNames(e.cond, tLoc);
        walkBlock(e.then, tLoc);
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") walkBlock(e.elseBranch);
          else walkExpr(e.elseBranch);
        }
        return;
      }
      case "MatchExpr":
        walkExpr(e.scrutinee);
        for (const arm of e.arms) {
          const aLoc = new Set<string>();
          collectPatternNames(arm.pattern, aLoc);
          scopes.push(aLoc);
          if (arm.guard !== null) walkExpr(arm.guard);
          if (arm.body.kind === "Block") {
            for (const st of arm.body.stmts) walkStmt(st);
            if (arm.body.tail !== null) walkExpr(arm.body.tail);
          } else {
            walkExpr(arm.body);
          }
          scopes.pop();
        }
        return;
      case "CatchExpr":
        walkExpr(e.inner);
        if (e.body.kind === "Block") {
          const cLoc = new Set<string>();
          if (e.binder !== null) cLoc.add(e.binder);
          walkBlock(e.body, cLoc);
        } else {
          const cLoc = new Set<string>();
          if (e.binder !== null) cLoc.add(e.binder);
          scopes.push(cLoc);
          walkExpr(e.body);
          scopes.pop();
        }
        return;
      case "ClosureExpr":
        for (const c of e.captures) {
          if (c.init !== null) {
            if (c.mode === "mut" || c.mode === "own") markRootMut(c.init);
            walkExpr(c.init);
          } else {
            noteUse(c.name, c.mode === "mut" || c.mode === "own");
          }
        }
        return;
      case "OldExpr":
        walkExpr(e.inner);
        return;
      case "AwaitExpr":
        walkExpr(e.inner);
        return;
      case "InterpStringExpr":
        for (const slot of e.slots) walkExpr(slot);
        return;
      case "ConstBlockExpr":
      case "SpinExpr":
      case "LiteralExpr":
      case "NullExpr":
      case "ResultExpr":
      case "TypeQueryExpr":
      case "ErrorExpr":
        return;
    }
  };

  for (const s of stmt.body.stmts) walkStmt(s);
  if (stmt.body.tail !== null) walkExpr(stmt.body.tail);

  return {
    hasBreak,
    hasContinue,
    hasReturnOrRaise,
    outerBreakLabels: [...outerBreakSet],
    outerContinueLabels: [...outerContinueSet],
    capturedNames: capturedOrder,
    mutatedNames,
  };
}

// ---------------------------------------------------------------------------
// 3. 跨模块用户 `iter fn` 目标声明单源解析
// ---------------------------------------------------------------------------

export interface ResolvedUserIterFn {
  readonly fn: FnDecl;
  readonly file: ModuleFile;
  readonly implDecl: ImplDecl | null;
  readonly modKey: string;
}

/**
 * 唯一入口：按 `ForIterMeta` 在全部已加载实现文件中定位带函数体的目标用户 `iter fn`。
 * 匹配优先级：精确 `modKey + name` / `declKey` > 精确 `ownerKey + name` > 回退同名。
 */
export function resolveUserIterFnDecl(
  files: readonly ModuleFile[],
  meta: ForIterMeta,
): ResolvedUserIterFn | null {
  if (meta.kind === "user_free") {
    const targetName = meta.methodName ?? (meta.declKey?.includes("::") ? meta.declKey.split("::").pop() : meta.declKey);
    if (targetName === undefined || targetName === "") return null;
    let fallback: ResolvedUserIterFn | null = null;
    for (const f of files) {
      const mk = moduleKeyOf(f);
      for (const it of f.items) {
        if (it.kind !== "FnDecl" || !it.isIter || it.body === null || it.name !== targetName) continue;
        const dk = declKeyOfDecl(mk, it.name);
        if (
          (meta.modKey !== undefined && mk === meta.modKey) ||
          (meta.declKey !== undefined && (dk === meta.declKey || `${mk}::${it.name}` === meta.declKey))
        ) {
          return { fn: it, file: f, implDecl: null, modKey: mk };
        }
        if (fallback === null) fallback = { fn: it, file: f, implDecl: null, modKey: mk };
      }
    }
    return fallback;
  }

  if (meta.kind === "user_method") {
    const methodName = meta.methodName;
    if (methodName === undefined || methodName === "") return null;
    const ownerBase = meta.ownerKey?.includes("::") ? meta.ownerKey.split("::").pop()! : meta.ownerKey;
    let exactModHit: ResolvedUserIterFn | null = null;
    let ownerHit: ResolvedUserIterFn | null = null;
    for (const f of files) {
      const mk = moduleKeyOf(f);
      for (const it of f.items) {
        if (it.kind !== "ImplDecl" || it.forType !== null) continue;
        const targetNom = nomName(it.target);
        const targetBase = targetNom.includes("::") ? targetNom.split("::").pop()! : targetNom;
        const ownerMatch =
          meta.ownerKey === undefined ||
          targetNom === meta.ownerKey ||
          targetBase === ownerBase ||
          (it.target.path[it.target.path.length - 1] === ownerBase);
        if (!ownerMatch) continue;
        for (const m of it.members) {
          if (m.kind !== "FnDecl" || !m.isIter || m.body === null || m.name !== methodName) continue;
          const res: ResolvedUserIterFn = { fn: m, file: f, implDecl: it, modKey: mk };
          if (meta.modKey !== undefined && mk === meta.modKey) {
            if (exactModHit === null) exactModHit = res;
          }
          if (ownerHit === null) ownerHit = res;
        }
      }
    }
    return exactModHit ?? ownerHit;
  }

  return null;
}

/**
 * 为待展开的用户 `iter fn` 构造形参类型代换表（合并 impl 级与方法/函数级类型形参）及 `Self` 替换类型。
 */
export function buildIterSubstMaps(
  resolved: ResolvedUserIterFn,
  meta: ForIterMeta,
  callerSubst?: (t: TypeExpr) => TypeExpr,
): { readonly typeParamMap: Map<string, TypeExpr>; readonly selfTy: TypeExpr | null } {
  const sub = callerSubst ?? ((t: TypeExpr) => t);
  const typeParamMap = new Map<string, TypeExpr>();
  const ci = meta.callInst;
  let selfTy: TypeExpr | null = null;

  if (ci !== undefined) {
    if (ci.recvTy !== null) {
      let rt = sub(ci.recvTy);
      // 借用方法接收者可能被 heap/gc/borrow 包裹，Self 对应剥壳后的宿主名义类型
      if (rt.kind === "TypeRef" && rt.ctor !== "raw" && rt.ctor !== "handle" && !(rt.ctor === "gc" && rt.params.includes("weak"))) {
        rt = rt.inner;
      }
      selfTy = rt;
    }
    if (resolved.implDecl !== null) {
      const implTps = resolved.implDecl.typeParams;
      for (let i = 0; i < implTps.length && i < ci.implArgs.length; i++) {
        typeParamMap.set(implTps[i]!.name, sub(ci.implArgs[i]!));
      }
      // 兜底：若 implArgs 为空但 selfTy 携带位置实参（如 RingBuf<i64>），按位置补齐
      if (ci.implArgs.length === 0 && selfTy !== null && selfTy.kind === "TypeName") {
        const segArgs = selfTy.segArgs[selfTy.segArgs.length - 1] ?? [];
        for (let i = 0; i < implTps.length && i < segArgs.length; i++) {
          typeParamMap.set(implTps[i]!.name, sub(segArgs[i]!));
        }
      }
    }
    const fnTps = resolved.fn.typeParams;
    for (let i = 0; i < fnTps.length && i < ci.dictArgs.length; i++) {
      typeParamMap.set(fnTps[i]!.name, sub(ci.dictArgs[i]!));
    }
  }
  return { typeParamMap, selfTy };
}

/**
 * 扫描 `iter fn` 体直接调用的同模块私有顶层函数与模块级私有 `static` 名（供跨模块 C99 按需符号提升，P-23b §3.5）。
 */
export function collectIterReferencedLocalSymbols(
  body: Block,
  definingFile: ModuleFile,
): { readonly privateFns: ReadonlySet<string>; readonly privateStatics: ReadonlySet<string> } {
  const privFnNames = new Set<string>();
  const privStaticNames = new Set<string>();
  for (const it of definingFile.items) {
    if (it.kind === "FnDecl" && !it.isIter && it.body !== null && it.vis !== "pub") {
      privFnNames.add(it.name);
    } else if (it.kind === "StaticDecl" && it.vis !== "pub") {
      privStaticNames.add(it.name);
    }
  }
  const usedFns = new Set<string>();
  const usedStatics = new Set<string>();
  if (privFnNames.size === 0 && privStaticNames.size === 0) {
    return { privateFns: usedFns, privateStatics: usedStatics };
  }
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    const o = v as Record<string, unknown>;
    if (o.kind === "IdentExpr" && typeof o.name === "string") {
      if (privFnNames.has(o.name)) usedFns.add(o.name);
      if (privStaticNames.has(o.name)) usedStatics.add(o.name);
    }
    for (const k of Object.keys(o)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(o[k]);
    }
  };
  walk(body);
  return { privateFns: usedFns, privateStatics: usedStatics };
}
