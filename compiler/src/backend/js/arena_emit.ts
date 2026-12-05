// ============================================================================
// backend/js/arena_emit —— 后端唯一 Arena 运行期校验与侧表登记发射出口
//
// 规范依据：next/04 §4.1、§4.2、§4.5、§9.2；设计卡 §2.9、§11。
// 依赖边界：只 import `core/` 与 `sema/builtin_index.ts`（`arena.jni` 单一真值源），严禁 import `verify/`。
// 单一发射出口契约（R4）：
//   - 全部静态类型为 `arena` 胖指针的校验与侧表登记只经 `ArenaEmitter.emitAccess` 发出；
//   - 唯一封闭例外：`val m: []T = s.get_mut()?` 派生的 `m[i]` 因静态类型擦除为普通 `[]T`，
//     其单元素写检查点与单元素 mut 借用由 `jrt` 经 `Loc.arenaSliceElem` 动态触发，第 2 单声明不可消除。
// ============================================================================

import type { Expr, ModuleFile as CoreModuleFile, Stmt, TypeExpr } from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import {
  collectSafeScopes,
  findInnermostSafeScope,
  type SafeScopeInfo,
} from "../../core/safe_scope.ts";
import {
  isArenaMut,
  isArenaSliceType,
  isArenaStrType,
  type ArenaOpKind,
  type ArenaRefType,
} from "../../core/arena_access.ts";
import {
  builtinHostKeyAndArgs,
  lookupBuiltinMethod,
  lookupBuiltinTraitImpl,
} from "../../sema/builtin_index.ts";

export type ArenaTrack = "default_err" | "default_opt" | "safe_direct";

export interface ArenaAccessRequest {
  readonly op: ArenaOpKind;
  readonly track: ArenaTrack;
  readonly ptrCode: string;
  readonly indexCode?: string;
  readonly fieldPath?: readonly string[];
  readonly rhsCode?: string;
  readonly compoundOp?: string;
  readonly span: SourceSpan;
  readonly astNode: Expr | Stmt;
}

/** 第 2 单（`T-20261125-s2-3-2b-arena-elide-diff`）检查消除策略接口；默认固定挂 `NO_ELIDE_POLICY` */
export interface ArenaElidePolicy {
  /** 在全部 CoreModuleFile 完成定型之后、函数发射之前调用一次 */
  prepare?(
    files: readonly CoreModuleFile[],
    expandAlias: (t: TypeExpr | null) => TypeExpr | null,
  ): void;
  elideDomainCheck(req: ArenaAccessRequest): boolean;
  elideBorrowEntry(req: ArenaAccessRequest): boolean;
  /** 可选：报告 prepare 阶段检出的站点键碰撞次数（步骤 0 补充 #2） */
  readonly siteCollisions?: number;
}

export const NO_ELIDE_POLICY: ArenaElidePolicy = {
  elideDomainCheck: () => false,
  elideBorrowEntry: () => false,
};

/** 站点复合键：以全量位置五元组 + ArenaOpKind 标识，免疫 AST 节点对象复用并用于防碰撞检测 */
export function arenaSiteKey(span: SourceSpan, op: ArenaOpKind): string {
  return `${span.file}:${span.startLine}:${span.startCol}:${span.endLine}:${span.endCol}#${op}`;
}

/**
 * 查询 `methodName` 是否属于 `arena` 胖指针内建闭集方法（直接消费 `sema/builtin_index.ts` / `arena.jni` 单一真值源）。
 * 注意：同时检查只读/可写变体（即使绕过 E0324 经只读指针调 `get_mut`/`set` 也识别为内建方法而非穿透至 `T`）。
 */
export function isArenaBuiltinMethodName(
  ty: ArenaRefType,
  methodName: string,
  expandAlias: (t: TypeExpr | null) => TypeExpr | null,
): boolean {
  const normTy: ArenaRefType = { ...ty, inner: expandAlias(ty.inner) ?? ty.inner };
  const hostInfo = builtinHostKeyAndArgs(normTy);
  if (hostInfo !== null) {
    if (lookupBuiltinMethod(hostInfo.host, methodName) !== null) return true;
    if (methodName === "clone" && lookupBuiltinTraitImpl(hostInfo.host, "Clone") !== null) return true;
    if (methodName === "eq" && lookupBuiltinTraitImpl(hostInfo.host, "Eq") !== null) return true;
  }
  // 绕过静态 E0324 经只读 `arena T`/`arena []T` 调 `get_mut`/`set` 时，仍按内建闭集识别（不误穿透至 T）
  if (!isArenaMut(normTy) && !isArenaStrType(normTy, expandAlias)) {
    const mutTy: ArenaRefType = { ...normTy, params: [...normTy.params, "mut"] };
    const mutHost = builtinHostKeyAndArgs(mutTy);
    if (mutHost !== null && lookupBuiltinMethod(mutHost.host, methodName) !== null) return true;
  }
  return false;
}

export function isArenaSliceOrStr(
  ty: ArenaRefType,
  expandAlias: (t: TypeExpr | null) => TypeExpr | null,
): boolean {
  return isArenaSliceType(ty, expandAlias) || isArenaStrType(ty, expandAlias);
}

export interface ArenaEmitterStats {
  totalChecks: number;
  elidedDomainChecks: number;
  elidedBorrowEntries: number;
  siteCollisions: number;
}

export class ArenaEmitter {
  private readonly scopesByFile = new Map<string, readonly SafeScopeInfo[]>();
  private readonly emittedDecisions = new Map<string, { readonly astNode: Expr | Stmt; readonly elideCheck: boolean; readonly elideBorrow: boolean }>();
  private readonly policy: ArenaElidePolicy;
  private readonly emitProfileHooks: boolean;
  readonly stats: ArenaEmitterStats = {
    totalChecks: 0,
    elidedDomainChecks: 0,
    elidedBorrowEntries: 0,
    siteCollisions: 0,
  };

  constructor(policy: ArenaElidePolicy = NO_ELIDE_POLICY, emitProfileHooks = false) {
    this.policy = policy;
    this.emitProfileHooks = emitProfileHooks;
  }

  registerFile(file: string, ast: CoreModuleFile): void {
    this.scopesByFile.set(file, collectSafeScopes(ast, true));
  }

  preparePolicy(
    files: readonly CoreModuleFile[],
    expandAlias: (t: TypeExpr | null) => TypeExpr | null,
  ): void {
    this.policy.prepare?.(files, expandAlias);
    if (typeof this.policy.siteCollisions === "number" && this.policy.siteCollisions > 0) {
      this.stats.siteCollisions += this.policy.siteCollisions;
    }
  }

  /**
   * 后端唯一静态 `arena` 访问发射出口：
   * - 统一查 `core/safe_scope.ts` 附带最内层 `@safe` 位置与理由（零 `verify/` 依赖）；
   * - 统一经 `ArenaElidePolicy` 产出 `elideCheck` / `elideBorrow`（默认恒 `false`）；
   * - 站点键防碰撞（步骤 0 补充 #2）：同一 `(spanKey, op)` 被多次发射且 AST 位置不同或结论不同时强制回退不消除并计入 `siteCollisions`；
   * - 统一生成 `rt.arenaAccess(op, track, ptr, opts, site)` 调用表达式。
   */
  emitAccess(req: ArenaAccessRequest, siteCode: string): string {
    this.stats.totalChecks++;
    const key = arenaSiteKey(req.span, req.op);
    let elideCheck = this.policy.elideDomainCheck(req);
    let elideBorrow = this.policy.elideBorrowEntry(req);

    const prev = this.emittedDecisions.get(key);
    if (prev !== undefined) {
      if (prev.astNode !== req.astNode || prev.elideCheck !== elideCheck || prev.elideBorrow !== elideBorrow) {
        this.stats.siteCollisions++;
        elideCheck = false;
        elideBorrow = false;
      }
    } else {
      this.emittedDecisions.set(key, { astNode: req.astNode, elideCheck, elideBorrow });
    }

    if (elideCheck) this.stats.elidedDomainChecks++;
    if (elideBorrow) this.stats.elidedBorrowEntries++;

    const optsParts: string[] = [];
    if (req.indexCode !== undefined) optsParts.push(`index: ${req.indexCode}`);
    if (req.fieldPath !== undefined && req.fieldPath.length > 0) {
      optsParts.push(`fieldPath: ${JSON.stringify(req.fieldPath)}`);
    }
    if (req.rhsCode !== undefined) optsParts.push(`rhs: ${req.rhsCode}`);
    if (req.compoundOp !== undefined) optsParts.push(`compoundOp: ${JSON.stringify(req.compoundOp)}`);

    if (req.track === "safe_direct") {
      const scopes = this.scopesByFile.get(req.span.file) ?? [];
      const sc = findInnermostSafeScope(scopes, req.span);
      if (sc !== null) {
        const safeSite = `${sc.attrSpan.file}:${sc.attrSpan.startLine}:${sc.attrSpan.startCol}`;
        optsParts.push(`safeSite: ${JSON.stringify(safeSite)}`);
        optsParts.push(`safeReason: ${JSON.stringify(sc.reason)}`);
      }
    }
    if (elideCheck) optsParts.push(`elideCheck: true`);
    if (elideBorrow) optsParts.push(`elideBorrow: true`);

    const optsLiteral = optsParts.length === 0 ? "{}" : `{ ${optsParts.join(", ")} }`;
    const callCode = `rt.arenaAccess(${JSON.stringify(req.op)}, ${JSON.stringify(req.track)}, ${req.ptrCode}, ${optsLiteral}, ${siteCode})`;
    // 切片 A2（设计卡 FC-A2-7）：唯一动态消检记账点，用经过 siteCollisions 回退后的最终 elideCheck/elideBorrow
    // 与 arena_rt.ts 严格互补判定，确保 arenaRtChecks(on) + arenaDynamicElidedHits(on) === arenaRtChecks(off)
    if (
      this.emitProfileHooks &&
      elideCheck &&
      (elideBorrow || req.op === "read_field") &&
      req.op !== "read_copy" &&
      req.op !== "write_single"
    ) {
      return `(rt.profArenaElided(), ${callCode})`;
    }
    return callCode;
  }
}
