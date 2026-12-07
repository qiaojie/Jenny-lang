// ============================================================================
// sema/param_placement —— 形参落点纯判定单一入口（R08 §2.6、P-01 v2.2 §4.1）
//
// 职责：
//   - 统一 verify/borrow_cfg/types.ts:placeCanEscape 与 backend/lower/abi.ts 的形参落点判定；
//   - 严守 E0207 失败关闭方向：unknown / deferred 在检查器侧恒返 callee_copy（placeCanEscape=false），
//     绝不放宽检查器；ABI 降级侧见 unresolved=true 时由调用方显式抛 LowerUnsupportedError；
//   - TypeExpr 侧组合复用 sema/predicates.ts 既有谓词，零第二套存储归类递归；
//   - 零 verify/ 依赖、零 backend/ 依赖、零模块级可变状态（过 E37 与 E43 反向约束）。
// ============================================================================

import type { TypeAliasDecl, TypeExpr } from "../core/ast.ts";
import type { ParamMode } from "../core/types.ts";
import {
  isViewType,
  needsDropType,
  sharedValueType,
  trivialCopyType,
  uniqueMoveType,
  type PredIndex,
} from "./predicates.ts";
import { expandAliasWithMap, isAbstractAssocProj, isConcreteAssocProj } from "./type_subst.ts";

/** R08 §2.6 同步函数形参落点三态 */
export type ParamPlacement = "callee_owned" | "caller_place" | "callee_copy";

/** 落点判定所需的存储归类事实 */
export type PlacementStorage = "trivial" | "view" | "shared" | "unique" | "unknown" | "deferred";

export interface ParamPlacementFact {
  readonly mode: ParamMode;
  /** 栈独占多态胖指针 `mut dyn Trait`（mut 写在类型内部，逻辑落点为调用方位置） */
  readonly isMutDyn: boolean;
  /** 原声明位为类型形参 / Self / 关联类型投影 */
  readonly isTypeParamOrAssocProj: boolean;
  /** `heap T` / `heap? T`（含 `heap dyn` / `heap fn`） */
  readonly isHeapBox: boolean;
  /** 类型存储归类 */
  readonly storage: PlacementStorage;
}

/**
 * 形参落点唯一纯决策函数（R08 §2.6）：
 * - `own` → `callee_owned`
 * - `mut` / `mut dyn` / 泛型或关联投影只读形参 / `heap` 盒 / `UniqueMove` / `SharedValue` → `caller_place`
 * - `TrivialCopy` / 纯视图与仅含视图+`TrivialCopy` 的记录 / `unknown` / `deferred` → `callee_copy`
 *   （对 `unknown`/`deferred` 返回 `callee_copy` 即 `placeCanEscape=false`，严守 E0207 失败关闭）
 */
export function classifyParamPlacement(fact: ParamPlacementFact): ParamPlacement {
  if (fact.mode === "own") return "callee_owned";
  if (fact.mode === "mut") return "caller_place";
  if (fact.isMutDyn) return "caller_place";
  if (fact.isTypeParamOrAssocProj) return "caller_place";
  if (fact.isHeapBox) return "caller_place";
  if (fact.storage === "unique" || fact.storage === "shared") return "caller_place";
  return "callee_copy";
}

export interface TypeExprPlacementCtx {
  readonly predIndex: PredIndex;
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
  /** 原签名形参声明是否为裸类型形参 / Self / 关联类型投影（泛型单态化后仍须保址） */
  readonly declaredAsTypeParamOrAssoc?: boolean;
  /** 当前泛型作用域类型形参名集（默认含 predIndex.typeParams 键） */
  readonly typeParams?: ReadonlySet<string>;
}

export interface TypeExprPlacementResult {
  readonly placement: ParamPlacement;
  readonly storage: PlacementStorage;
  readonly isMutDyn: boolean;
  readonly isTypeParamOrAssocProj: boolean;
  readonly isHeapBox: boolean;
  /** 遇到未知 / deferred / 未归一投影时置 true；ABI 降级层须据此抛 LowerUnsupportedError */
  readonly unresolved: boolean;
}

function peelNullableAndAlias(t: TypeExpr, aliases?: ReadonlyMap<string, TypeAliasDecl>): TypeExpr {
  let cur = aliases !== undefined && aliases.size > 0 ? expandAliasWithMap(t, aliases) : t;
  while (cur.kind === "TypeNullable") {
    cur = aliases !== undefined && aliases.size > 0 ? expandAliasWithMap(cur.inner, aliases) : cur.inner;
  }
  return cur;
}

/**
 * TypeExpr 侧形参落点分类（组合复用 sema/predicates.ts 既有谓词，不另写存储归类递归）。
 */
export function classifyTypeExprPlacement(
  raw: TypeExpr,
  mode: ParamMode,
  ctx: TypeExprPlacementCtx,
): TypeExprPlacementResult {
  const expanded = ctx.typeAliases !== undefined && ctx.typeAliases.size > 0
    ? expandAliasWithMap(raw, ctx.typeAliases)
    : raw;
  const peeled = peelNullableAndAlias(expanded, ctx.typeAliases);

  const isMutDyn = peeled.kind === "TypeDyn" && peeled.mode === "mut";
  const isHeapBox = peeled.kind === "TypeRef" && peeled.ctor === "heap";

  const tpSet = ctx.typeParams;
  const isTpName =
    expanded.kind === "TypeName" &&
    expanded.path.length === 1 &&
    (expanded.segArgs[0]?.length ?? 0) === 0 &&
    (ctx.predIndex.typeParams.has(expanded.path[0]!) ||
      (tpSet !== undefined && tpSet.has(expanded.path[0]!)) ||
      expanded.path[0] === "Self");
  const isConcreteUnresolvedProj =
    expanded.kind === "TypeName" &&
    isConcreteAssocProj(expanded) &&
    ctx.predIndex.resolveAssoc?.(expanded) === null;
  const isAssoc = isAbstractAssocProj(expanded) || isConcreteUnresolvedProj;
  const isTypeParamOrAssocProj = ctx.declaredAsTypeParamOrAssoc === true || isTpName || isAssoc;

  let storage: PlacementStorage;
  let unresolved = false;

  if (expanded.kind === "TypeName" && expanded.path.length === 1 && expanded.path[0] === "<unknown>") {
    storage = "unknown";
    unresolved = true;
  } else if (isTpName || isAssoc) {
    storage = "deferred";
    unresolved = true;
  } else {
    const ix = ctx.predIndex;
    const isTriv = trivialCopyType(ix, expanded);
    const isUniq = uniqueMoveType(ix, expanded);
    const isShrd = sharedValueType(ix, expanded);
    if (isUniq === "yes") {
      storage = "unique";
    } else if (isShrd === "yes") {
      storage = "shared";
    } else if (isTriv === "yes") {
      storage = "trivial";
    } else {
      const isV = isViewType(ix, expanded);
      if (isV === "yes") {
        // 区分纯视图/视图+TrivialCopy 记录 vs 含视图+SharedValue 记录（如 { s: []i64, name: String }）
        const nd = needsDropType(ix, expanded);
        if (nd === "no") {
          storage = "view";
        } else if (nd === "yes") {
          // 裸栈闭包 fn(...) -> R 按 R08 §2.6 与 P-01 §4.1 归视图被调方副本（predicates.ts 对 TypeFn 保守返 needsDrop=yes）
          if (peeled.kind === "TypeFn") {
            storage = "view";
          } else {
            storage = "shared";
          }
        } else {
          storage = "deferred";
          unresolved = true;
        }
      } else {
        // deferred / 未知类型 / 未绑定形参
        storage = "deferred";
        unresolved = true;
      }
    }
  }

  const placement = classifyParamPlacement({
    mode,
    isMutDyn,
    isTypeParamOrAssocProj,
    isHeapBox,
    storage,
  });

  return {
    placement,
    storage,
    isMutDyn,
    isTypeParamOrAssocProj,
    isHeapBox,
    unresolved,
  };
}
