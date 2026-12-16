// decl_check/decl_rules.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import {
  type AssocTypeBinding,
  type ErrorSpec,
  type Expr,
  type FieldDecl,
  type FnDecl,
  type ForIterMeta,
  type ForStmt,
  type ImplDecl,
  type ModuleFile,
  type Stmt,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  isSpunImplContainer,
  moduleKeyOf,
  NON_CHILD_KEYS,
  splitDeclKey,
  STD_PKG_ID,
} from "../../core/ast.ts";
import { findIllegalBreakContinueInSpinFor } from "../../sema/spin_prune.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { declKeyOfDecl, identName, nomName } from "../../sema/type_names.ts";
import { skip } from "../skip_audit.ts";
import { canonicalTypeParts, detectTypeIdCollisions, UnresolvedConstArgError } from "../../sema/type_id.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_TRAITS, NOMINAL_BUILTIN_TYPES } from "../../sema/builtins.ts";
import { operatorOf, traitMemberOf } from "../../core/operator_attr.ts";
import { dropIllegalReason, dropMemberKind, hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import { sendType } from "../../sema/predicates.ts";
import {
  buildTraitContractRebindOptions,
  canonicalImplTargetKey,
  collectModuleAliases,
  concreteAssocProjDeclSegs,
  effectiveSpinTemplateVis,
  expandTypeWithModuleAliases,
  matchImplTargetPattern,
  normalizeBareConstTypeArg,
  rebindTraitContractExpr,
  resolveImplTargetType,
  substTypeParamsStatic,
  typeExprMentionsAnyName,
  unifyTypeExprBidir,
  type CanonicalImplTargetOptions,
  type SpinTemplateOwnerHost,
} from "../../sema/type_subst.ts";
import { checkDropHookGcOrTreeOnly } from "../gc/index.ts";
import {
  type FixCode,
  E0511,
  E0515,
  E0507,
  E0508,
  E0345,
  E0501,
  E0112,
  E0117,
  E0513,
  E0317,
  E0218,
  E0228,
  E0516,
  E0517,
  E0704,
  E0341,
  E0348,
  E0339,
  E0354,
  E0355,
  E0518,
  E0521,
} from "./codes.ts";
import { BUILTIN_HOSTS, keyOf, type CandSet, BOOL, lastSeg, SCALARS, typeHeadName, SYNTH_ERROR_METHODS, OPAQUE, ISIZE, isUnresolvedConcreteProj } from "./type_utils.ts";
import { implIdOf, type ImplPat, unifyPat } from "./impl_pat.ts";
import { type DeclIndex, inherentProviderFor, explicitEqFor, resolveAssocChain } from "./decl_index.ts";
import { expandTypeAlias, diag, declTy, uOf, errReportedAt, checkFieldVisible, type DeclCheckCtx } from "./context.ts";
import { showType, commitTy, checkConstPurity } from "./ctfe.ts";
import {
  autoMarkerFailMsg,
  extractConstParams,
  extractBounds,
  extractBoundAliasInfo,
  extractCandidateSets,
  satisfiesTrait,
  satisfiesCandidateSet,
} from "./bounds.ts";
import { expandAssocTypeBounds, expandTraitSelfBounds, expandTraitSupertraits } from "../../sema/bound_alias.ts";
import { literalFamily } from "./literals.ts";
import { nullableRetOf } from "./compat.ts";
import { validateOperatorMethod } from "./operators.ts";
import { checkReturnExits, synth, probeType, resolveExprType } from "./synth.ts";
import { probeInvariantCheck, probeSelfCheck } from "./probe_guard.ts";
import { checkGuardParamModes, check, blockLits, stmtCheck, checkDecreasesExprs } from "./check.ts";
import { settlePostInstantiations } from "./post_inst.ts";

/** 无实参的单段类型名；`W<T>` 与 `Self.X` 都不是。 */
export function bareTypeName(t: TypeExpr): string | null {
  if (t.kind !== "TypeName" || t.path.length !== 1) return null;
  if ((t.segArgs[0]?.length ?? 0) !== 0) return null;
  return t.path[0] ?? null;
}

/**
 * 与 impl 的 for 类型同一写法，或（仅当 for 类型本身无实参时）裸属主名。
 * `impl<T> Mk for W<T>` 里写 `W<T>` 是 Self；写裸 `W` 不是。
 */
export function isSelfType(t: TypeExpr, selfName: string | null, forType: TypeExpr | null): boolean {
  if (t.kind !== "TypeName") return false;
  const bare = bareTypeName(t);
  if (bare === "Self") return true;
  if (forType !== null && keyOf(t) === keyOf(forType)) return true;
  return bare !== null && bare === selfName && forType !== null && bareTypeName(forType) === selfName;
}

/** 签名节点规范化：Self 与 for 类型递归折成同一记号；投影先于 Self 判定。深度有上限。 */
export function keyNorm(
  x: unknown,
  selfName: string | null,
  assoc: ReadonlyMap<string, TypeExpr>,
  forType: TypeExpr | null,
  depth: number,
  idx?: DeclIndex,
): string {
  if (depth > 64) return "?";
  if (x === null || x === undefined) return "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map((y) => keyNorm(y, selfName, assoc, forType, depth + 1, idx)).join(",")}]`;
  const t = x as TypeExpr;
  if (t.kind === "TypeName") {
    if (t.path.length >= 2 && t.path[0] === "Self") {
      const bound = assoc.get(t.path[1] ?? "");
      if (bound !== undefined) {
        if (t.path.length === 2) return keyNorm(bound, selfName, assoc, forType, depth + 1, idx);
        if (idx !== undefined) {
          const rest = resolveAssocChain(idx, bound, t.path.slice(2));
          if (rest !== null) return keyNorm(rest, selfName, assoc, forType, depth + 1, idx);
        }
      }
    } else if (idx !== undefined && isUnresolvedConcreteProj(t)) {
      // 台账 D266（设计卡 FC-5）：具体关联类型投影（含宿主即本 impl 目标如 Holder.Item）统一走 resolveAssocChain 唯一归一，不借用本 impl 的 Self 绑定
      const concSegs = concreteAssocProjDeclSegs(t);
      const segs = concSegs ?? 1;
      const base: TypeExpr = {
        ...t,
        path: t.path.slice(0, segs),
        segArgs: t.segArgs.slice(0, segs),
        declSegs: concSegs ?? undefined,
        projTrait: undefined,
      };
      const resolved = resolveAssocChain(idx, base, t.path.slice(segs), t.projTrait);
      if (resolved !== null) return keyNorm(resolved, selfName, assoc, forType, depth + 1, idx);
    }
    if (isSelfType(t, selfName, forType)) return `Self:=${selfName ?? "?"}`;
  }
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k)).sort().map((k) => `${k}:${keyNorm(o[k], selfName, assoc, forType, depth + 1, idx)}`).join(",")}}`;
}

/** 签名比较：序列化时将 trait 侧的 Self 与「写出来等于 for 类型」的写法归一；
 *  `Self.X` / `Owner.X` / 多级 `Self.It.Item` 关联类型投影经 impl `type X = T` 与 resolveAssocChain 解析到具体类型 */
export function sigKey(
  t: TypeExpr | null,
  selfName: string | null,
  assoc: ReadonlyMap<string, TypeExpr>,
  forType: TypeExpr | null,
  idx?: DeclIndex,
): string {
  if (t === null) return "void";
  return keyNorm(t, selfName, assoc, forType, 0, idx);
}

/** 形参/返回签名形状兼容（不含契约；契约由里氏校验另查） */
export function sigCompat(
  traitM: FnDecl,
  implM: FnDecl,
  ownerName: string,
  assoc: ReadonlyMap<string, TypeExpr>,
  forType: TypeExpr | null,
  idx?: DeclIndex,
): boolean {
  if (traitM.params.length !== implM.params.length) return false;
  if ((traitM.variadic === null) !== (implM.variadic === null)) return false;
  if (traitM.typeParams.length !== implM.typeParams.length) return false;
  for (let i = 0; i < traitM.params.length; i++) {
    const tp = traitM.params[i], ip = implM.params[i];
    if (tp.isSelf || ip.isSelf) {
      if (tp.isSelf !== ip.isSelf) return false;
      if (tp.mode !== ip.mode) return false; // self 三态须一致（own/mut/默认）
      continue;
    }
    if (tp.mode !== ip.mode) return false;
    if (sigKey(tp.type, ownerName, assoc, forType, idx) !== sigKey(ip.type, ownerName, assoc, forType, idx)) return false;
  }
  const tr = traitM.ret === null ? "void" : sigKey(traitM.ret.type, ownerName, assoc, forType, idx);
  const ir = implM.ret === null ? "void" : sigKey(implM.ret.type, ownerName, assoc, forType, idx);
  return tr === ir;
}

export const contractKeys = (m: FnDecl, kind: "RequiresClause" | "EnsuresClause"): string[] =>
  m.contracts.filter((c) => c.kind === kind).map((c) => keyOf(c.expr));

/** 顶层 `&&` 合取拆分（`a && b` → [a, b]） */
export function conjuncts(e: Expr): Expr[] {
  return e.kind === "BinaryExpr" && e.op === "&&" ? [...conjuncts(e.left), ...conjuncts(e.right)] : [e];
}

/** 字面量 `true`：任何前置条件集都蕴含它，永不构成加严 */
export const isTrueLit = (e: Expr): boolean => e.kind === "LiteralExpr" && e.litKind === "bool" && e.value === "true";

/** `x >= 5` / `5 <= x` / `x == 5` 归一为 {lhs, dir, val}（无证明器时的轻量蕴含域）。
 *  整数域按裁定折算：`x > K ≡ x >= K+1`、`x < K ≡ x <= K-1`；浮点严格序保留 gt/lt。 */
export interface RelBound { readonly lhs: string; readonly dir: "ge" | "le" | "eq" | "gt" | "lt"; readonly val: number }

export function numLit(e: Expr): { readonly v: number; readonly isInt: boolean } | null {
  if (e.kind === "LiteralExpr" && (e.litKind === "int" || e.litKind === "float")) return { v: Number(e.value), isInt: e.litKind === "int" };
  // S4 设计 §2 表第 4 处：负号直接作用于整数字面量（操作数没加括号）
  if (e.kind === "UnaryExpr" && e.op === "-" && e.operand.kind === "LiteralExpr" && !e.operand.grouped && e.operand.litKind === "int") return { v: -Number(e.operand.value), isInt: true };
  return null;
}

export function relBound(e: Expr): RelBound | null {
  if (e.kind !== "BinaryExpr") return null;
  const mk = (lhs: string, op: string, lit: { v: number; isInt: boolean }): RelBound | null => {
    if (op === "==") return { lhs, dir: "eq", val: lit.v };
    if (op === ">") return lit.isInt ? { lhs, dir: "ge", val: lit.v + 1 } : { lhs, dir: "gt", val: lit.v };
    if (op === ">=") return { lhs, dir: "ge", val: lit.v };
    if (op === "<") return lit.isInt ? { lhs, dir: "le", val: lit.v - 1 } : { lhs, dir: "lt", val: lit.v };
    if (op === "<=") return { lhs, dir: "le", val: lit.v };
    return null;
  };
  const lv = numLit(e.right), rv = numLit(e.left);
  if (lv !== null) return mk(keyOf(e.left), e.op, lv);
  if (rv !== null) {
    const flip: Record<string, string> = { ">": "<", "<": ">", ">=": "<=", "<=": ">=", "==": "==" };
    return mk(keyOf(e.right), flip[e.op] ?? e.op, rv);
  }
  return null;
}

/** 关系域蕴含：bound a 是否蕴含 bound b（同 lhs 才可比） */
export function boundImplies(a: RelBound, b: RelBound): boolean {
  if (a.lhs !== b.lhs) return false;
  switch (b.dir) {
    case "ge": return (a.dir === "ge" || a.dir === "gt" || a.dir === "eq") && a.val >= b.val;
    case "gt": return (a.dir === "gt" && a.val >= b.val) || ((a.dir === "ge" || a.dir === "eq") && a.val > b.val);
    case "le": return (a.dir === "le" || a.dir === "lt" || a.dir === "eq") && a.val <= b.val;
    case "lt": return (a.dir === "lt" && a.val <= b.val) || ((a.dir === "le" || a.dir === "eq") && a.val < b.val);
    case "eq": return a.dir === "eq" && a.val === b.val;
  }
}

/** 条款 a 蕴含条款 b：b 为 `true` 恒成立；否则 b 的每个合取子句均被 a 覆盖 */
export function clauseImplies(a: Expr, b: Expr): boolean {
  return conjuncts(b).every((bc) => singleImplies(a, bc));
}

export function singleImplies(a: Expr, b: Expr): boolean {
  if (isTrueLit(b)) return true;
  if (keyOf(a) === keyOf(b)) return true;
  const ba = relBound(a), bb = relBound(b);
  return ba !== null && bb !== null && boundImplies(ba, bb);
}

/** 可证明的"不满足"（E0508 用）：同 lhs 关系域上 i 的界不覆盖 t 的界 → i 必不蕴含 t */
export function provablyNotImplies(i: Expr, t: Expr): boolean {
  const bi = relBound(i), bt = relBound(t);
  return bi !== null && bt !== null && bi.lhs === bt.lhs && !boundImplies(bi, bt);
}

/**
 * §1.4：`impl Trait for Type` 定义处兼容校验。
 * - 覆盖：trait 的抽象方法须由 impl 块内方法或 Type 自身方法覆盖（空块盖章）；
 *   关联类型因 impl 文法无 `type` 绑定位暂跳过（§8.5 S1-10 已裁定加产生式，见 impl_type_binding）。
 * - E0507：impl requires 某子句不被 trait 前置条件集蕴含且非 `true` → 可证明加严才报。
 * - E0508：trait ensures 某子句既不被 impl 覆盖、又有同 lhs 界可证明不蕴含 → 才报；
 *   证明不了按未证明处理，由 ensures 织入与契约 fuzz 运行期兜底（2026-10-30 裁定）。
 * - E0506 效果子集律依赖 S1.4 effect_inferencer，本片不实现。
 * - 包级孤儿规则依赖 M4 模块图（包归属），单文件内两声明同包恒满足，随模块卷回归。
 */
export function checkTraitImpl(
  dc: DeclCheckCtx,
  d: ImplDecl,
  idx: DeclIndex,
  diag: (code: FixCode, msg: string, span: SourceSpan) => void,
  isImported: (name: string) => boolean,
  implBounds: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  implSets: ReadonlyMap<string, CandSet> = new Map(),
): void {
  const tname = nomName(d.target);
  const tr = idx.traits.get(tname);
  if (tr === undefined) {
    // P-32 #5A：impl <BoundAlias> for S 报 E0511 并提示拆写各 trait
    const ba = idx.boundAliases.get(tname);
    if (ba !== undefined) {
      const splitHint = ba.traits.length > 0
        ? `；请分别实现 ${ba.traits.map((t) => `\`impl ${t.displayName} for ${d.forType ? showType(dc, d.forType) : "S"}\``).join(" 与 ")}`
        : "";
      diag(
        E0511,
        `\`${d.target.path.join(".")}\` 是约束别名（展开为 \`${ba.display}\`）而非 trait，不能被 \`impl\`${splitHint}`,
        d.target.span,
      );
      return;
    }
    // 未知名按 Q4 不连坐（名称解析层另报）；解析到非 trait 声明才报"目标不是 trait"
    const other = idx.structs.get(tname) ?? idx.enums.get(tname) ?? idx.fns.get(tname);
    if (other !== undefined) {
      diag(E0511, `impl 目标 \`${d.target.path.join(".")}\` 不是 trait（解析到非 trait 声明）`, d.target.span);
    } else {
      // 找不到声明：导入的外部 trait（surface/02 §7 第 7 条，不判）；其余未声明名由 resolver 报 E0347（D29）
      skip("E0511", isImported(tname) || isImported(d.target.path[0]!) ? "external" : "reported", `${d.target.path.join(".")}`);
    }
    return;
  }
  const ownerT = d.forType!;
  const ownerName = ownerT.kind === "TypeName" ? nomName(ownerT) : keyOf(ownerT);
  // P-33 Q7-B′：用户 trait 声明的标记超 trait（NonView / Boxable）须由实现目标类型满足，违者报 E0515
  for (const sup of expandTraitSupertraits(tr, idx.boundAliasCtx).traits) {
    if (!satisfiesTrait(dc, ownerT, sup.key, implBounds, implSets)) {
      diag(E0515, autoMarkerFailMsg(dc, ownerT, sup.key, `\`impl ${tr.name} for ${showType(dc, ownerT)}\` 的实现类型`, ""), d.span);
    }
  }
  // S1-10：impl 内 `type X = T` 关联类型绑定（签名中 `Self.X` / `Owner.X` 投影经它解析）
  const assoc = new Map<string, TypeExpr>();
  const assocBindings = new Map<string, AssocTypeBinding>();
  const declaredAssoc = new Set<string>(
    tr.members.filter((mem) => mem.kind === "AssocTypeDecl").map((mem) => mem.name),
  );
  for (const m of d.members) {
    if (m.kind === "AssocTypeBinding") {
      assoc.set(m.name, m.bound);
      assocBindings.set(m.name, m);
      // R03 §1.1（台账 G-38）：impl Trait for Type 禁止编写该 trait 未声明的关联类型绑定（E0511）
      if (!declaredAssoc.has(m.name)) {
        diag(E0511, `\`impl ${tr.name} for ${ownerName}\` 绑定了 trait \`${tr.name}\` 未声明的关联类型 \`${m.name}\``, m.span);
      }
    }
  }
  // `delegate Trait to self.x` 合成整个协议（impl 块内或目标类型结构体内均可声明）
  const delegated = d.members.some((m) => m.kind === "DelegateClause" && nomName(m.target) === tname)
    || idx.structs.get(ownerName)?.members.some((m) => m.kind === "DelegateClause" && nomName(m.target) === tname) === true;
  for (const mem of tr.members) {
    if (mem.kind === "AssocTypeDecl") {
      // S1-10：trait 的每个关联类型须在 impl 中有绑定（delegate 合成的协议整体豁免）
      if (!assoc.has(mem.name) && !delegated) {
        diag(E0511, `\`impl ${tr.name} for ${ownerName}\` 缺关联类型 \`${mem.name}\` 的绑定（写 \`type ${mem.name} = …\`）`, d.span);
      } else if (assocBindings.has(mem.name)) {
        // 台账 D222 + P-32：经 bound_alias.ts 统一入口展开 AssocTypeDecl.bounds（trait 走 satisfiesTrait，类型集走 satisfiesCandidateSet）
        const exp = expandAssocTypeBounds(mem, idx.boundAliasCtx);
        if (exp.traits.length > 0 || exp.rawUnionTypes !== null) {
          const binding = assocBindings.get(mem.name)!;
          const boundTy = binding.bound;
          if (!errReportedAt(dc, boundTy.span)) {
            if (exp.rawUnionTypes !== null) {
              const candMap = new Map<string, TypeExpr>();
              for (const m of exp.rawUnionTypes) {
                const r = expandTypeAlias(dc, m) ?? m;
                candMap.set(keyOf(r), r);
              }
              if (!satisfiesCandidateSet(dc, boundTy, candMap, implSets)) {
                const aliasNote = exp.aliasDisplays.length > 0 ? `（来自约束别名 ${exp.aliasDisplays.map((a) => `\`${a}\``).join(" + ")}）` : "";
                diag(
                  E0515,
                  `\`impl ${tr.name} for ${ownerName}\` 的关联类型 \`${mem.name} = ${showType(dc, boundTy)}\` 不在候选类型集约束内${aliasNote}`,
                  binding.span,
                );
              }
            }
            for (const trB of exp.traits) {
              if (!satisfiesTrait(dc, boundTy, trB.key, implBounds, implSets)) {
                const srcNote = trB.sourceAlias !== null ? `（来自约束别名 \`${trB.sourceAlias}\`）` : "";
                diag(
                  E0515,
                  `\`impl ${tr.name} for ${ownerName}\` 的关联类型 \`${mem.name} = ${showType(dc, boundTy)}\` 不满足约束 \`${trB.displayName}\`${srcNote}`,
                  binding.span,
                );
              }
            }
          }
        }
      }
      continue;
    }
    if (mem.kind !== "FnDecl") continue;
    const isBuiltinDefault =
      mem.attrs?.some(
        (a) =>
          a.name === "builtin" &&
          a.args.some((arg) => arg.kind === "ident" && arg.text === "builtin_default"),
      ) === true;
    // P-24/R8：Type 自身方法兜底按实体级目标匹配（`impl<T> W<T>` 的方法覆盖 `impl A for W<i32>`）；
    // P-06 v2.2：@builtin(builtin_default) 成员禁止由固有同名方法覆盖（由 E0317 重叠检验统一拦截，不叠报 E0511）
    const cand = d.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem.name)
      ?? (isBuiltinDefault ? undefined : inherentProviderFor(idx, mem.name, d.forType!) ?? undefined);
    if (cand === undefined && (delegated || mem.body !== null || isBuiltinDefault)) continue; // delegate 合成 / trait 默认体 / @builtin(builtin_default) 兜底：不强制覆盖
    if (cand === undefined || !sigCompat(mem, cand, ownerName, assoc, d.forType!, idx)) {
      diag(E0511, `\`impl ${tr.name} for ${ownerName}\` 未满足 trait 方法 \`${mem.name}\`（缺失或签名不符）`, d.span);
      continue;
    }
    // §1.4：requires/ensures 未声明 = 直接继承 trait（无违例）；声明了才做蕴含比较。
    // 裁定（2026-10-30）：只在可证明违例时报码，证明不了不报错（运行期兜底）。
    // D464 连带小修（SOP §4.3）：E0507 与 E0508 比较前统一复用 rebindTraitContractExpr 按位置重绑定形参名
    const rebindOpts =
      cand.contracts.some((c) => c.kind === "RequiresClause" || c.kind === "EnsuresClause") &&
      mem.contracts.length > 0
        ? buildTraitContractRebindOptions({ traitDecl: tr, traitMember: mem, implFn: cand, implDecl: d })
        : null;
    if (cand.contracts.some((c) => c.kind === "RequiresClause")) {
      const trReq = mem.contracts.filter((c): c is Extract<typeof c, { kind: "RequiresClause" }> => c.kind === "RequiresClause")
        .map((c) => (rebindOpts !== null ? rebindTraitContractExpr(c.expr, rebindOpts) : c.expr));
      const trBounds: RelBound[] = trReq.flatMap((t) => conjuncts(t).map(relBound).filter((b): b is RelBound => b !== null));
      // M3：trait 前置含任一不可解释子句（relBound 为空且非 true）时整体不报——
      // 该子句可能已约束 impl 子句涉及的左值，"满足 trait 却不满足 impl"的取值构造不出来。
      const trUninterp = trReq.flatMap(conjuncts).some((cj) => !isTrueLit(cj) && relBound(cj) === null);
      for (const c of cand.contracts) {
        if (c.kind !== "RequiresClause" || trUninterp) continue;
        // 可证明加严才报（裁定口径，与 E0508 对称）：impl 子句须落在关系域，
        // 且同 lhs 上无 trait 界蕴含它——此时可构造"满足 trait 前置却不满足 impl 前置"的取值
        // （trait 未约束该左值 = 无界可查，impl 加界即加严）。调用/析取/跨变量等证不了 → 不报。
        const provable = conjuncts(c.expr).some((cj) => {
          if (isTrueLit(cj) || trReq.some((t) => clauseImplies(t, cj))) return false;
          const bcj = relBound(cj);
          if (bcj === null) return false;
          return !trBounds.some((bt) => bt.lhs === bcj.lhs && boundImplies(bt, bcj));
        });
        if (provable) {
          diag(E0507, `impl 方法 \`${mem.name}\` 的 requires 可证明严于 trait 声明`, c.span);
        }
      }
    }
    if (cand.contracts.some((c) => c.kind === "EnsuresClause")) {
      const implEns = cand.contracts.filter((c) => c.kind === "EnsuresClause").map((c) => c.expr);
      const provablyMissing = mem.contracts
        .filter((c): c is Extract<typeof c, { kind: "EnsuresClause" }> => c.kind === "EnsuresClause")
        .map((c) => (rebindOpts !== null ? rebindTraitContractExpr(c.expr, rebindOpts) : c.expr))
        .filter((t) => conjuncts(t).some((tc) =>
          !implEns.some((i) => clauseImplies(i, tc))
          && implEns.some((i) => conjuncts(i).some((ic) => provablyNotImplies(ic, tc)))));
      if (provablyMissing.length > 0) {
        diag(E0508, `impl 方法 \`${mem.name}\` 的 ensures 可证明弱于 trait 声明的后置条件`, cand.span);
      }
    }
  }
}

interface LocalImplMemberEntry {
  readonly implDecl: ImplDecl;
  readonly implTargetKey: string;
  readonly headKey: string;
  readonly headName: string;
  readonly name: string;
  vis: "pub" | "pkg" | "private";
  readonly label: string;
}

const visRankOf = (v: string | null | undefined): number => (v === "pub" ? 2 : v === "pkg" ? 1 : 0);
const normVis = (v: string | null | undefined): "pub" | "pkg" | "private" => (v === "pub" ? "pub" : v === "pkg" ? "pkg" : "private");

function makeDeclEvalConstKey(dc: DeclCheckCtx): (e: Expr) => string | null {
  const evalInt = dc.in.idx.typeQueryContext.evalConstInt;
  if (evalInt === undefined) return () => null;
  return (e: Expr): string | null => {
    const v = evalInt(e);
    return v !== null ? `#${v.toString()}` : null;
  };
}

/** R19 §5.3（两阶段精确检查阶段 1）：模板定义处自包含预检——按规范目标键精确匹配本模块候选 impl，公私并存的裸头/依赖 T 成员调用放行至阶段 2 */
function checkSpinTemplatePrivateRefs(
  dc: DeclCheckCtx,
  d: FnDecl,
  ownerHost: SpinTemplateOwnerHost,
  selfType: TypeExpr | null,
  env: ReadonlyMap<string, TypeExpr>,
): void {
  const sameModBlueprints = dc.in.blueprints.filter((b) => moduleKeyOf(b) === dc.in.curModKey);
  const sameModFiles = [dc.in.file, ...sameModBlueprints];
  const allFiles = [dc.in.file, ...dc.in.blueprints, ...dc.in.depImplFiles];
  const aliases = collectModuleAliases(sameModFiles, allFiles);
  const ptrBytes: 4 | 8 = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
  const evalConstInt = dc.in.idx.typeQueryContext.evalConstInt;
  const keyOpts: CanonicalImplTargetOptions = {
    aliases,
    evalConstKey: makeDeclEvalConstKey(dc),
    targetPtrBytes: ptrBytes,
    inherentOnly: true,
  };
  const effVis = effectiveSpinTemplateVis(d, ownerHost, dc.in.curModKey, sameModBlueprints, keyOpts);
  if (effVis !== "pub" && effVis !== "pkg") return;
  const reqRank = visRankOf(effVis);

  const localVis = new Map<string, { vis: "pub" | "pkg" | "private"; label: string }>();
  const record = (name: string, vis: string | null | undefined, label: string): void => {
    const v = normVis(vis);
    const prev = localVis.get(name);
    if (prev === undefined || visRankOf(v) > visRankOf(prev.vis)) {
      localVis.set(name, { vis: v, label });
    }
  };

  // 按 (implTargetKey, memberName) 精确合并同实体（.jn/.jni），绝不跨不同 implTargetKey 掩盖可见性（根治 h41）
  const memberByEntityKey = new Map<string, LocalImplMemberEntry>();
  const membersByHeadAndName = new Map<string, LocalImplMemberEntry[]>();
  const headKeyOfTarget = (t0: TypeExpr): { headKey: string; headName: string } | null => {
    let t = expandTypeWithModuleAliases(t0, aliases);
    while (t.kind === "TypeRef" || t.kind === "TypeNullable") {
      t = expandTypeWithModuleAliases(t.inner, aliases);
    }
    if (t.kind !== "TypeName") return null;
    const dk = t.declKey ?? (t.path.length === 1 ? aliases.localDeclKeys.get(t.path[0]!) : undefined);
    if (dk !== undefined) {
      const sp = splitDeclKey(dk);
      if (sp !== null && sp.modKey === dc.in.curModKey) {
        return { headKey: dk, headName: sp.name };
      }
      return null;
    }
    const bare = lastSeg(t);
    const localDk = aliases.localDeclKeys.get(bare);
    if (localDk !== undefined) return { headKey: localDk, headName: bare };
    return null;
  };
  const recordImplMember = (
    implDecl: ImplDecl,
    implTargetKey: string,
    headKey: string,
    headName: string,
    memberName: string,
    vis: string | null | undefined,
    label: string,
  ): void => {
    const v = normVis(vis);
    const ek = `${implTargetKey}|${memberName}`;
    const prev = memberByEntityKey.get(ek);
    if (prev !== undefined) {
      if (visRankOf(v) > visRankOf(prev.vis)) prev.vis = v;
      return;
    }
    const entry: LocalImplMemberEntry = {
      implDecl,
      implTargetKey,
      headKey,
      headName,
      name: memberName,
      vis: v,
      label,
    };
    memberByEntityKey.set(ek, entry);
    const hk = `${headKey}.${memberName}`;
    const list = membersByHeadAndName.get(hk) ?? [];
    list.push(entry);
    membersByHeadAndName.set(hk, list);
  };

  for (const f of sameModFiles) {
    for (const it of f.items) {
      if (it.kind === "FnDecl") record(it.name, it.vis, "函数");
      else if (it.kind === "StructDecl") record(it.name, it.vis, "结构体");
      else if (it.kind === "EnumDecl") record(it.name, it.vis, "枚举");
      else if (it.kind === "ErrorDecl") record(it.name, it.vis, "错误类型");
      else if (it.kind === "TraitDecl") record(it.name, it.vis, "trait");
      else if (it.kind === "TypeAliasDecl") record(it.name, it.vis, "类型别名");
      else if (it.kind === "ConstDecl") record(it.name, it.vis, "常量");
      else if (it.kind === "StaticDecl") record(it.name, it.vis, "静态变量");
      else if (it.kind === "ImplDecl" && !isSpunImplContainer(it) && it.forType === null) {
        const ik = canonicalImplTargetKey(it, keyOpts);
        if (!ik.ok) continue;
        const headInfo = headKeyOfTarget(it.target);
        if (headInfo === null) continue;
        for (const m of it.members) {
          if (m.kind === "FnDecl") {
            const isAssoc = !m.params.some((p) => p.isSelf);
            recordImplMember(it, ik.key, headInfo.headKey, headInfo.headName, m.name, m.vis, isAssoc ? "关联函数" : "方法");
          } else if (m.kind === "ConstDecl") {
            recordImplMember(it, ik.key, headInfo.headKey, headInfo.headName, m.name, m.vis, "关联常量");
          }
        }
      }
    }
  }

  const tplGenericNames = new Set<string>([...dc.state.ctx.typeParams.keys(), ...dc.state.ctx.constParams.keys()]);

  const matchCandidateForReceiver = (cand: LocalImplMemberEntry, recvTy: TypeExpr): boolean => {
    let normRecv = expandTypeWithModuleAliases(recvTy, aliases);
    while (normRecv.kind === "TypeRef" || normRecv.kind === "TypeNullable") {
      normRecv = expandTypeWithModuleAliases(normRecv.inner, aliases);
    }
    normRecv = normalizeBareConstTypeArg(normRecv, evalConstInt, tplGenericNames);
    const implTpNames = new Set(cand.implDecl.typeParams.map((tp) => tp.name));
    let normTarget = expandTypeWithModuleAliases(cand.implDecl.target, aliases);
    normTarget = normalizeBareConstTypeArg(normTarget, evalConstInt, implTpNames);
    if (!typeExprMentionsAnyName(normRecv, tplGenericNames)) {
      return matchImplTargetPattern(normTarget, normRecv, implTpNames, new Map(), {
        targetPtrBytes: ptrBytes,
        evalConstInt,
      });
    }
    // 接收者依赖模板形参 T（如 Box<T>）：给 impl 形参加前缀避免与模板 T 撞名，做双向结构合一
    const prefixedVars = new Set<string>(tplGenericNames);
    const prefArgs: TypeExpr[] = cand.implDecl.typeParams.map((tp) => {
      const pn = `$impl_${tp.name}`;
      prefixedVars.add(pn);
      return tp.isConst === true
        ? ({ kind: "TypeConstArg", expr: { kind: "IdentExpr", name: pn, span: tp.span }, span: tp.span } as TypeExpr)
        : ({ kind: "TypeName", path: [pn], segArgs: [[]], span: tp.span } as TypeExpr);
    });
    const prefTarget =
      cand.implDecl.typeParams.length > 0
        ? substTypeParamsStatic(normTarget, cand.implDecl.typeParams, prefArgs, undefined, { substConstArgs: true })
        : normTarget;
    return unifyTypeExprBidir(prefTarget, normRecv, prefixedVars, new Map(), ptrBytes, evalConstInt);
  };

  const reported = new Set<string>();
  const reportPrivate = (label: string, name: string, vis: "pub" | "pkg" | "private", sp: SourceSpan): void => {
    const rk = `${sp.file}:${sp.startLine}:${sp.startCol}:${name}`;
    if (reported.has(rk)) return;
    reported.add(rk);
    const visDesc = vis === "pkg" ? "包内可见（`pkg`）" : "模块内私有";
    diag(
      dc,
      E0521,
      `\`${effVis} @spin fn ${d.name}\` 不能引用可见性更窄的本模块${label} \`${name}\`（当前为${visDesc}，R19 §5.3）`,
      sp,
    );
  };

  const walk = (node: unknown): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x);
      return;
    }
    const rec = node as Record<string, unknown>;
    if ((rec.kind === "IdentExpr" || rec.kind === "TypeName") && typeof rec.declKey === "string") {
      const split = splitDeclKey(rec.declKey);
      if (split !== null && split.modKey === dc.in.curModKey) {
        const entry = localVis.get(split.name);
        if (entry !== undefined && visRankOf(entry.vis) < reqRank) {
          reportPrivate(entry.label, split.name, entry.vis, rec.span as SourceSpan);
        }
      }
    }
    if (rec.kind === "FieldExpr") {
      const fe = rec as unknown as Extract<Expr, { kind: "FieldExpr" }>;
      // 情形 1：有具体或模板类型接收者表达式（`b.pm()` / `self.pm()`）
      const recvTy: TypeExpr | null =
        fe.target.ty !== undefined
          ? fe.target.ty
          : fe.target.kind === "SelfExpr"
            ? selfType
            : fe.target.kind === "IdentExpr"
              ? (env.get(fe.target.name) ?? (fe.target.name === "Self" ? selfType : null))
              : null;
      if (recvTy !== null) {
        const hi = headKeyOfTarget(recvTy);
        if (hi !== null) {
          const allCands = membersByHeadAndName.get(`${hi.headKey}.${fe.name}`) ?? [];
          const matched = allCands.filter((c) => matchCandidateForReceiver(c, recvTy));
          if (matched.length > 0 && matched.every((c) => visRankOf(c.vis) < reqRank)) {
            const worst = matched[0]!;
            reportPrivate(worst.label, `${hi.headName}.${fe.name}`, worst.vis, fe.span);
          }
        }
      } else if (fe.target.kind === "IdentExpr") {
        // 情形 2：静态关联成员（`Box.ps()` 裸头或 `Alias.ps()` 具名别名）
        const aliasDecl =
          (fe.target.declKey !== undefined ? aliases.byKey.get(fe.target.declKey) : undefined) ??
          aliases.byName.get(fe.target.name);
        if (aliasDecl !== undefined && aliasDecl.targets.length === 1 && aliasDecl.typeParams.length === 0) {
          const expTy = expandTypeWithModuleAliases(aliasDecl.targets[0]!, aliases);
          const hi = headKeyOfTarget(expTy);
          if (hi !== null) {
            const allCands = membersByHeadAndName.get(`${hi.headKey}.${fe.name}`) ?? [];
            const matched = allCands.filter((c) => matchCandidateForReceiver(c, expTy));
            if (matched.length > 0 && matched.every((c) => visRankOf(c.vis) < reqRank)) {
              const worst = matched[0]!;
              reportPrivate(worst.label, `${hi.headName}.${fe.name}`, worst.vis, fe.span);
            }
          }
        } else {
          // 裸类型头（如 `Box.ps()`）：按两阶段精确检查口径，全部候选均不可见立报 E0521，公私并存放行至阶段 2
          const bareDk =
            fe.target.declKey ??
            aliases.localDeclKeys.get(fe.target.name);
          if (bareDk !== undefined) {
            const sp = splitDeclKey(bareDk);
            if (sp !== null && sp.modKey === dc.in.curModKey) {
              const allCands = membersByHeadAndName.get(`${bareDk}.${fe.name}`) ?? [];
              if (allCands.length > 0 && allCands.every((c) => visRankOf(c.vis) < reqRank)) {
                const worst = allCands[0]!;
                reportPrivate(worst.label, `${sp.name}.${fe.name}`, worst.vis, fe.span);
              }
            }
          }
        }
      }
    }
    for (const [k, v] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(v);
    }
  };
  walk(d.params);
  walk(d.ret);
  walk(d.contracts);
  walk(d.body);
}

/** R19 §5.3（两阶段精确检查阶段 2 / N2）：`.spun` 展开体全量定型后，对所有带 `inst.callee.fn` 的节点（含嵌套 `@spin fn` 与 `@operator`）精确复查 E0521 */
function checkSpunInstancePrivateRefs(dc: DeclCheckCtx, d: FnDecl): void {
  const origin = d.spunOrigin;
  if (origin === undefined || (origin.templateVis !== "pub" && origin.templateVis !== "pkg")) return;
  const reqRank = visRankOf(origin.templateVis);
  const defModKey = origin.defModKey;

  const allFiles = [dc.in.file, ...dc.in.blueprints, ...dc.in.depImplFiles];
  const defModFiles = allFiles.filter((f) => moduleKeyOf(f) === defModKey);
  if (defModFiles.length === 0) return;

  const aliases = collectModuleAliases(defModFiles, allFiles);
  const ptrBytes: 4 | 8 = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
  const keyOpts: CanonicalImplTargetOptions = {
    aliases,
    evalConstKey: makeDeclEvalConstKey(dc),
    targetPtrBytes: ptrBytes,
    inherentOnly: true,
  };

  // 先按同实体键合并 .jn / .jni 的最高可见性（只收自由函数、固有 impl 方法与关联常量/struct 常量，不收 trait impl 方法）
  const entityMaxVis = new Map<string, "pub" | "pkg" | "private">();
  const fnObjToInfo = new Map<FnDecl, { readonly entityKey: string; readonly label: string; readonly displayName: string }>();
  const constMemberByHead = new Map<string, { vis: "pub" | "pkg" | "private"; readonly displayName: string }>();
  const recordVis = (ek: string, vis: string | null | undefined): void => {
    const v = normVis(vis);
    const prev = entityMaxVis.get(ek);
    if (prev === undefined || visRankOf(v) > visRankOf(prev)) entityMaxVis.set(ek, v);
  };
  const recordConstMember = (headDk: string, ownerDisp: string, name: string, vis: string | null | undefined): void => {
    const ck = `${headDk}:${name}`;
    const v = normVis(vis);
    const prev = constMemberByHead.get(ck);
    if (prev === undefined || visRankOf(v) > visRankOf(prev.vis)) {
      constMemberByHead.set(ck, { vis: v, displayName: `${ownerDisp}.${name}` });
    }
  };

  for (const f of defModFiles) {
    for (const it of f.items) {
      if (it.kind === "FnDecl" && it.spunOrigin === undefined) {
        const ek = `free:${it.name}`;
        recordVis(ek, it.vis);
        fnObjToInfo.set(it, { entityKey: ek, label: "函数", displayName: it.name });
      } else if (it.kind === "StructDecl") {
        // 随单订正 #5：StructDecl 成员中的私有/pkg const 同口径纳入阶段 2 关联常量 E0521 复查
        const headDk = declKeyOfDecl(defModKey, it.name);
        for (const m of it.members) {
          if (m.kind === "ConstDecl") {
            recordConstMember(headDk, it.name, m.name, m.vis);
          }
        }
      } else if (it.kind === "ImplDecl" && !isSpunImplContainer(it) && it.forType === null) {
        const ik = canonicalImplTargetKey(it, keyOpts);
        const ownerDisp = lastSeg(it.target);
        const expTarget = expandTypeWithModuleAliases(it.target, aliases);
        const headDk = expTarget.kind === "TypeName" ? (expTarget.declKey ?? aliases.localDeclKeys.get(expTarget.path[0]!)) : undefined;
        for (const m of it.members) {
          if (m.kind === "FnDecl" && m.spunOrigin === undefined && ik.ok) {
            const ek = `inherent:${ik.key}:${m.name}`;
            recordVis(ek, m.vis);
            const isAssoc = !m.params.some((p) => p.isSelf);
            fnObjToInfo.set(m, { entityKey: ek, label: isAssoc ? "关联函数" : "方法", displayName: `${ownerDisp}.${m.name}` });
          } else if (m.kind === "ConstDecl" && headDk !== undefined) {
            recordConstMember(headDk, ownerDisp, m.name, m.vis);
          }
        }
      }
    }
  }

  // 统计已在阶段 1 报过 E0521 的模板原始行，避免单文件模式重复叠报
  const alreadyReportedTplPos = new Set<string>();
  for (const existing of [...dc.in.priorDiags, ...dc.ledger.out]) {
    if (existing.code === E0521) {
      alreadyReportedTplPos.add(`${existing.span.file}:${existing.span.startLine}`);
    }
  }
  const reportedSpun = new Set<string>();

  const emitStage2E0521 = (label: string, targetName: string, vis: "pub" | "pkg" | "private", sp: SourceSpan): void => {
    const mappedTpl = origin.lineToTemplateSpan?.get(sp.startLine);
    if (mappedTpl !== undefined && alreadyReportedTplPos.has(`${mappedTpl.file}:${mappedTpl.startLine}`)) return;
    const rk = `${sp.file}:${sp.startLine}:${sp.startCol}:${targetName}`;
    if (reportedSpun.has(rk)) return;
    reportedSpun.add(rk);
    const visDesc = vis === "pkg" ? "包内可见（`pkg`）" : "模块内私有";
    diag(
      dc,
      E0521,
      `\`${origin.templateVis} @spin fn ${origin.templateName}\` 实例化后引用了可见性更窄的本模块${label} \`${targetName}\`（当前为${visDesc}，R19 §5.3）`,
      sp,
    );
  };

  const seen = new Set<object>();
  const walk = (node: unknown): void => {
    if (node === null || node === undefined || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const x of node) walk(x);
      return;
    }
    const rec = node as Record<string, unknown>;
    const inst = rec.inst as { readonly callee?: { readonly kind: string; readonly fn?: FnDecl } } | undefined;
    if (inst?.callee?.kind === "fn" && inst.callee.fn !== undefined) {
      const calleeFn = inst.callee.fn;
      const sp = rec.span as SourceSpan;
      // N2：嵌套 @spin fn 已重绑为 .spun 实例函数，检查其 spunOrigin.defModKey 与 templateVis
      if (calleeFn.spunOrigin !== undefined) {
        if (calleeFn.spunOrigin.defModKey === defModKey && visRankOf(calleeFn.spunOrigin.templateVis) < reqRank) {
          emitStage2E0521("模板", calleeFn.spunOrigin.templateName, calleeFn.spunOrigin.templateVis, sp);
        }
      } else {
        const info = fnObjToInfo.get(calleeFn);
        if (info !== undefined) {
          const effTargetVis = entityMaxVis.get(info.entityKey) ?? "private";
          if (visRankOf(effTargetVis) < reqRank) {
            emitStage2E0521(info.label, info.displayName, effTargetVis, sp);
          }
        }
      }
    }
    // 修复卡 F16 / 随单订正 #4、#5、#6：对类型宿主上的关联常量 FieldExpr（不排除 CallExpr.callee）复查阶段 2 E0521
    if (rec.kind === "FieldExpr" && constMemberByHead.size > 0) {
      const fe = node as Extract<Expr, { kind: "FieldExpr" }>;
      const selfRef = dc.in.declRefs.get(fe);
      if (selfRef === undefined || selfRef.rest.length > 0) {
        let rawHostTy: TypeName | null = null;
        if (selfRef !== undefined && selfRef.rest.length === 1 && selfRef.rest[0] === fe.name && selfRef.member.kind === "type") {
          rawHostTy = {
            kind: "TypeName",
            path: [selfRef.member.name],
            segArgs: [[]],
            declKey: declKeyOfDecl(selfRef.member.modKey, selfRef.member.name),
            declSegs: 1,
            span: fe.target.span,
          };
        } else if (fe.target.kind === "FieldExpr") {
          const ref = dc.in.declRefs.get(fe.target);
          if (ref !== undefined && ref.rest.length === 0 && ref.member.kind === "type") {
            rawHostTy = {
              kind: "TypeName",
              path: [ref.member.name],
              segArgs: [[]],
              declKey: declKeyOfDecl(ref.member.modKey, ref.member.name),
              declSegs: 1,
              span: fe.target.span,
            };
          }
        } else if (fe.target.kind === "IdentExpr" && fe.target.ty === undefined) {
          const idUname = identName(fe.target);
          const isKnownTypeOrAlias =
            dc.in.idx.typeAliases.has(idUname) ||
            dc.in.idx.structs.has(idUname) ||
            dc.in.idx.enums.has(idUname) ||
            aliases.localDeclKeys.has(fe.target.name);
          if (isKnownTypeOrAlias) {
            rawHostTy = {
              kind: "TypeName",
              path: [fe.target.name],
              segArgs: [[]],
              ...(fe.target.declKey !== undefined ? { declKey: fe.target.declKey, declSegs: 1 } : {}),
              span: fe.target.span,
            };
          }
        }
        if (rawHostTy !== null) {
          const expCaller = expandTypeAlias(dc, rawHostTy) ?? rawHostTy;
          const expFinal = expandTypeWithModuleAliases(expCaller, aliases);
          if (expFinal.kind === "TypeName") {
            const hostDk = expFinal.declKey ?? aliases.localDeclKeys.get(expFinal.path[0]!);
            const entry = hostDk !== undefined ? constMemberByHead.get(`${hostDk}:${fe.name}`) : undefined;
            if (entry !== undefined && visRankOf(entry.vis) < reqRank) {
              emitStage2E0521("关联常量", entry.displayName, entry.vis, fe.span);
            }
          }
        }
      }
    }
    for (const [k, v] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(v);
    }
  };
  walk(d.params);
  walk(d.contracts);
  walk(d.body);
}

/** 从被跳过的语句中提取其引入的所有绑定名与窄化目标，确保 F3 宁可少查不可误拒 */
function collectSkippedStmtBindings(st: Stmt, out: Set<string>): void {
  const collectPat = (node: unknown): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const x of node) collectPat(x); return; }
    const rec = node as Record<string, unknown>;
    if (rec.kind === "PatternBinding" && typeof rec.name === "string" && rec.name !== "_") {
      out.add(rec.name);
    } else if (rec.kind === "FieldPattern" && rec.pattern === null && typeof rec.name === "string" && rec.name !== "_") {
      out.add(rec.name);
    }
    for (const [k, v] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      collectPat(v);
    }
  };
  if (st.kind === "AnnotatedStmt") {
    collectSkippedStmtBindings(st.stmt, out);
    return;
  }
  if (st.kind === "VarStmt") {
    out.add(st.name);
  } else if (st.kind === "ValStmt") {
    collectPat(st.pattern);
  } else if (st.kind === "GuardStmt") {
    // 跳过含 T 条件的 guard 时，其条件内引入的绑定与窄化目标变量均标为依赖，防后续语句误报 E0345/E0348
    collectPat(st.cond);
    const collectIdents = (node: unknown): void => {
      if (node === null || node === undefined || typeof node !== "object") return;
      if (Array.isArray(node)) { for (const x of node) collectIdents(x); return; }
      const rec = node as Record<string, unknown>;
      if (rec.kind === "IdentExpr" && typeof rec.name === "string") out.add(rec.name);
      for (const [k, v] of Object.entries(rec)) {
        if (NON_CHILD_KEYS.has(k)) continue;
        collectIdents(v);
      }
    };
    collectIdents(st.cond);
  }
}

/** R19 §5.3（拍板 8A）：`@spin fn` 模板定义处对不含 `T` / `$k` / `@spin` 的独立语句执行静态定型，并检 `@spin for` break/continue 边界 */
function checkSpinTemplateBodyMin(dc: DeclCheckCtx, d: FnDecl, selfType: TypeExpr | null, env: Map<string, TypeExpr>): Map<string, TypeExpr> {
  const workEnv = new Map(env);
  if (d.body === null) return workEnv;
  // 1. 检模板体内全部 `@spin for` 的 break/continue 跨边界违例（E0355）
  const scanSpinForBreak = (node: unknown): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const x of node) scanSpinForBreak(x); return; }
    const rec = node as Record<string, unknown>;
    if (rec.kind === "SpinExpr" && rec.form === "for" && rec.then !== undefined) {
      for (const badSpan of findIllegalBreakContinueInSpinFor(rec.then as { readonly stmts: readonly unknown[]; readonly tail: unknown })) {
        diag(dc, E0355, "`break` / `continue` 不能作用于或跨越 `@spin for` 展开边界（R19 §5.2）", badSpan);
      }
    }
    for (const [k, v] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      scanSpinForBreak(v);
    }
  };
  scanSpinForBreak(d.body);

  // 2. 收集依赖类型形参/常量形参的名字与局部绑定，复用单源 stmtCheck 延续完整环境（F3）
  const genericNames = new Set<string>([...dc.state.ctx.typeParams.keys(), ...dc.state.ctx.constParams.keys()]);
  const nodeMentions = (node: unknown, names: ReadonlySet<string>): boolean => {
    if (node === null || node === undefined || typeof node !== "object") return false;
    if (Array.isArray(node)) return node.some((x) => nodeMentions(x, names));
    const rec = node as Record<string, unknown>;
    const k = typeof rec.kind === "string" ? rec.kind : "";
    if (k === "SpinExpr" || k === "SpinErrorStmt" || k === "MetaIdentExpr") return true;
    if (k === "TypeName" && Array.isArray(rec.path) && rec.path.length > 0 && names.has(String(rec.path[0]))) return true;
    if (k === "IdentExpr" && typeof rec.name === "string" && names.has(rec.name)) return true;
    if (k === "LValue" && typeof rec.base === "string" && names.has(rec.base)) return true;
    if (k === "SelfExpr" && names.has("self")) return true;
    for (const [fk, fv] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(fk)) continue;
      if (nodeMentions(fv, names)) return true;
    }
    return false;
  };
  const depNames = new Set<string>(genericNames);
  if (selfType !== null && nodeMentions(selfType, genericNames)) {
    depNames.add("Self");
    depNames.add("self");
  }
  for (const p of d.params) {
    if (p.type !== null && nodeMentions(p.type, depNames)) depNames.add(p.name);
  }
  const retDependsOnT = d.ret !== null && nodeMentions(d.ret, depNames);
  for (const st of d.body.stmts) {
    const unwrapStmt = (s: Stmt): Stmt => (s.kind === "AnnotatedStmt" ? unwrapStmt(s.stmt) : s);
    const coreStmt = unwrapStmt(st);
    const isReturnWithDep = coreStmt.kind === "ReturnStmt" && retDependsOnT;
    if (isReturnWithDep || nodeMentions(st, depNames)) {
      const skipped = new Set<string>();
      collectSkippedStmtBindings(st, skipped);
      for (const n of skipped) {
        depNames.add(n);
        workEnv.delete(n);
      }
      continue;
    }
    const introduced = new Set<string>();
    collectSkippedStmtBindings(st, introduced);
    stmtCheck(dc, st, workEnv);
    for (const n of introduced) {
      const boundTy = workEnv.get(n);
      if (boundTy === undefined || boundTy === OPAQUE || nodeMentions(boundTy, depNames)) {
        depNames.add(n);
        workEnv.delete(n);
      }
    }
  }
  if (d.body.tail !== null && !retDependsOnT && !nodeMentions(d.body.tail, depNames)) {
    const isVoidRet =
      d.ret === null ||
      (d.ret.type.kind === "TypeName" &&
        d.ret.type.path.length === 1 &&
        d.ret.type.path[0] === "void");
    if (isVoidRet) {
      stmtCheck(dc, { kind: "ExprStmt", expr: d.body.tail, span: d.body.tail.span }, workEnv);
    } else {
      check(dc, d.body.tail, d.ret!.type, workEnv, "函数尾表达式");
    }
  }
  return workEnv;
}

export const visitFn = (dc: DeclCheckCtx, 
  d: FnDecl,
  selfType: TypeExpr | null = null,
  outerTypeParams: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  outerTypeParamSets: ReadonlyMap<string, CandSet> = new Map(),
  outerConstParams: ReadonlyMap<string, TypeExpr> = new Map(),
  selfTraitKey: string | null = null,
  ownerHost: SpinTemplateOwnerHost = { kind: "free" },
): void => {
  const prevFieldVis = dc.state.fieldVisModKey;
  if (d.spunOrigin !== undefined) dc.state.fieldVisModKey = d.spunOrigin.defModKey;
  const saved = dc.state.ctx;
  try {
  const env = new Map<string, TypeExpr>();
  checkGuardParamModes(dc, d.params);
  const nextConstParams = extractConstParams(dc, d.typeParams, outerConstParams);
  for (const [cpName, cpTy] of nextConstParams) env.set(cpName, cpTy);
  for (const p of d.params) if (p.type !== null) env.set(p.name, p.type);
  if (selfType !== null) env.set("self", selfType);
  const iterConsuming = d.isIter === true && d.params.some((p) => p.isSelf && p.mode === "own");
  const iterYieldBinary =
    d.isIter === true && !iterConsuming && d.ret !== null && d.ret.type.kind === "TypeTuple" && d.ret.type.items.length === 2;
  dc.state.ctx = {
    ret: d.ret?.type ?? null,
    retError: d.ret?.error ?? undefined,
    nullableRet: nullableRetOf(dc, d.ret?.type ?? null),
    typeParams: extractBounds(dc, d.typeParams, outerTypeParams),
    typeParamSets: extractCandidateSets(dc, d.typeParams, outerTypeParamSets, false),
    typeParamAliases: extractBoundAliasInfo(dc, d.typeParams),
    constParams: nextConstParams,
    selfImpl: selfType !== null && !outerTypeParams.has("Self") ? selfType : null,
    selfTraitKey: selfType !== null && !outerTypeParams.has("Self") ? selfTraitKey : null,
    isIterFn: false,
    restrictedDepth: 0,
  };
  if (d.isSpin === true) {
    const workEnv = checkSpinTemplateBodyMin(dc, d, selfType, env);
    checkSpinTemplatePrivateRefs(dc, d, ownerHost, selfType, workEnv);
    return;
  }
  if (d.ret !== null) env.set("result", d.ret.type);
  for (const c of d.contracts) {
    // S5b1-5（第 11/7 类值位置）：契约子句按条件位判 bool；requires else 值走 check
    check(dc, c.expr, BOOL, env, "契约子句");
      if (c.kind === "RequiresClause" && c.elseExpr) check(dc, c.elseExpr, null, env, "requires else");
  }
  checkDecreasesExprs(dc, d.decreases, env, "函数 decreases");
  if (d.body !== null) {
    if (d.isIter === true) {
      dc.state.ctx = {
        ...dc.state.ctx,
        isIterFn: true,
        iterConsuming,
        iterYieldBinary,
        restrictedDepth: 0,
      };
    }
    checkReturnExits(dc, d.name, d.ret?.type ?? null, d.body, d.span, env, d.isIter === true);
    blockLits(dc, d.body, null, env);
  }
  if (d.spunOrigin !== undefined) {
    checkSpunInstancePrivateRefs(dc, d);
  }
  } finally {
    dc.state.ctx = saved;
    dc.state.fieldVisModKey = prevFieldVis;
  }
};

/** G3d / R9-m2：字段默认值在声明位按字段类型定向校验（E0345/E0313/E0347），结构体字段与记录变体字段共用；
    同时让默认式里的泛型调用留下实例化注解供 gen 发射字典 */
export const checkFieldDefault = (dc: DeclCheckCtx, m: FieldDecl, typeParams: readonly TypeParam[]): void => {
  if (m.default === null) return;
  // `a: T = <literal>`：默认值须对任意 T 成立，字面量只覆盖具体标量——不可证即拒
  const ftE = expandTypeAlias(dc, m.type);
  if (
    ftE !== null && ftE.kind === "TypeName" &&
    typeParams.some((tp) => tp.name === nomName(ftE)) &&
    literalFamily(m.default) !== null
  ) {
      diag(dc, E0345, `字段默认值：字面量不能进入类型形参 \`${lastSeg(ftE)}\` 位置（须对任意实例化成立）`, m.default.span);
  }
  // S5b1-5（第 3 类值位置）：字段默认值走 check
  check(dc, m.default, m.type, new Map(), "字段默认值");
};

export function checkModulePairing(dc: DeclCheckCtx, fileStem: string | null): void {
  // --- E0501：`module X` 与所在文件主干名不符 → 该模块缺配对文件（surface/02 §4；pkg/mod 为包根门面特例） ---
  if (
    dc.in.file.module !== null &&
    fileStem !== null &&
    fileStem !== "pkg" &&
    fileStem !== "mod" &&
    dc.in.file.module.path[dc.in.file.module.path.length - 1] !== fileStem
  ) {
    diag(dc, E0501, `\`module ${dc.in.file.module.path.join(".")}\` 缺配对文件（找不到 ${dc.in.file.module.path.join(".")}.jn/.jni）`, dc.in.file.module.span);
  }
}

export function registerNominalTypeIds(dc: DeclCheckCtx): void {
  for (const d of dc.in.file.items) {
    if (d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
      if (d.kind === "ErrorDecl" || d.typeParams.length === 0) {
        const tn: TypeName = declTy(dc, d.name, [], d.span);
        try {
          const { pkgModKey, canonicalKey } = canonicalTypeParts(tn, dc.in.idx.typeQueryContext);
          dc.ledger.typeIdEntries.push({ pkgModKey, canonicalKey, span: d.span });
        } catch (err) {
          if (!(err instanceof UnresolvedConstArgError)) throw err;
        }
      }
    }
  }
}

export function checkTopDecls(dc: DeclCheckCtx): void {
  const seenOperators = new Set<string>();

  const seenTraitImpls = new Set<string>();

  const seenEqSources = new Set<string>();

  for (const d of dc.in.file.items) {
    if (d.kind === "FnDecl") {
      if (d.attrs.some((a) => a.name === "operator")) {
        diag(dc, E0112, `\`@operator\` 只允许标注在 \`impl\` 或 \`trait\` 成员函数上，禁止标注在自由函数 \`${d.name}\` 上`, d.span);
      }
      const sinkAttr = d.attrs.find((a) => a.name === "std_fmt_sink");
      if (sinkAttr !== undefined && dc.in.file.pkgId !== STD_PKG_ID) {
        diag(dc, E0112, `属性 \`@std_fmt_sink\` 仅限标准库包（\`ownerPkg === "<std>"\`）顶层自由函数声明使用，用户代码禁止使用（R16）`, sinkAttr.span);
      }
      visitFn(dc, d);
      if (d.isConst === true) checkConstPurity(dc, d, "const_fn");
    } else if (d.kind === "StructDecl") {
      // S5b0-4（台账 D21）：invariant 表达式与函数契约同一项检查——self : Self<形参>，
      // 类型形参/常量形参进 ctx 与 env（resolver 已按 self 值绑定 + Self 类型名走查）
      const invExprs = d.members.flatMap((m) =>
        m.kind === "InvariantClause" ? [m.expr] : m.kind === "InvariantBlock" ? [...m.exprs] : []);
      if (invExprs.length > 0) {
        const nextConstParams = extractConstParams(dc, d.typeParams, new Map());
        const selfT: TypeExpr = declTy(dc, d.name, d.typeParams.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: d.span } as TypeExpr)), d.span);
        const invEnv = new Map<string, TypeExpr>([["self", selfT], ...nextConstParams]);
        const saved = dc.state.ctx;
        dc.state.ctx = {
          ret: null,
          retError: undefined,
          typeParams: extractBounds(dc, d.typeParams, new Map()),
          typeParamSets: extractCandidateSets(dc, d.typeParams, new Map(), false),
          constParams: nextConstParams,
        };
        try {
          // S5b1-5（第 11 类值位置）：invariant 表达式按条件位判 bool
          for (const e of invExprs) check(dc, e, BOOL, invEnv, "invariant 子句");
        } finally {
          dc.state.ctx = saved;
        }
      }
      for (const m of d.members) {
        // S5b1-5（第 2 类值位置）：成员常量初值走 check——按声明类型兼容
        if (m.kind === "ConstDecl") check(dc, m.value, m.type, new Map(), "常量初值");
        if (m.kind === "FieldDecl") checkFieldDefault(dc, m, d.typeParams);
        if (m.kind === "DelegateClause") {
          // P-26 站点 7（FV-3 #7）：delegate 先判目标字段存在性（E0339）
          if (!d.members.some((f) => f.kind === "FieldDecl" && f.name === m.member)) {
            diag(dc, E0339, `结构体 \`${d.name}\` 没有委托目标字段 \`${m.member}\``, m.span);
          }
        }
      }
    } else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
      // R9-m2：记录变体的字段默认值与结构体字段默认值走同一项检查（core/01 §1.4 检查位置）
      const tps = d.kind === "EnumDecl" ? d.typeParams : [];
      for (const v of d.variants) for (const f of v.recordPayload ?? []) checkFieldDefault(dc, f, tps);
    } else if (d.kind === "ImplDecl") {
      // `.spun` 合成固有 impl 容器块：跳过孤儿规则与重叠判定，直接以展开体视角校验其中的 `.spun` 方法
      if (isSpunImplContainer(d)) {
        const selfT = resolveImplTargetType(d, dc.in.idx.typeAliases);
        const implBounds = extractBounds(dc, d.typeParams);
        const implSets = extractCandidateSets(dc, d.typeParams, undefined, false);
        const implConstParams = extractConstParams(dc, d.typeParams);
        for (const m of d.members) {
          if (m.kind === "FnDecl") {
            visitFn(dc, m, selfT, implBounds, implSets, implConstParams, null, { kind: "inherent", decl: d });
          }
        }
        continue;
      }
      // S1.4c-1 + D396（方案 A1 / FC-15 / FC-16）：展开类型别名后判孤儿规则（内建/原语/非名义固有 impl、自动派生标记 trait、内建×内建）
      const expandedHost = resolveImplTargetType(d, dc.in.idx.typeAliases);
      const isUserShadowedName = (n: string): boolean => {
        const uDecl = dc.in.idx.structs.get(n) ?? dc.in.idx.onlyEnums.get(n) ?? dc.in.idx.errors.get(n);
        return uDecl !== undefined && uDecl.span.file !== "" && !uDecl.span.file.startsWith("<");
      };
      let emittedInherentOrphan = false;
      if (d.forType === null) {
        const rawName = nomName(d.target);
        const tpNames = new Set(d.typeParams.map((tp) => tp.name));
        const skipOrphanForOtherDiag =
          tpNames.has(rawName) ||
          dc.in.idx.typeSets.has(rawName) ||
          dc.in.idx.boundAliases.has(rawName) ||
          dc.in.idx.traits.has(rawName);
        if (!skipOrphanForOtherDiag) {
          if (expandedHost.kind === "TypeRef") {
            // 方案 A1：展开为引用构造器维持 E0516（IT-1(h)），由下方 illegalTarget 报
          } else if (expandedHost.kind === "TypeName") {
            const en = nomName(expandedHost);
            if (dc.in.idx.typeAliases.has(en)) {
              // 循环别名（已有 E0342）或泛型别名缺实参（下方 E0516），不叠报 E0513
            } else if (
              NOMINAL_BUILTIN_TYPES.has(en) ||
              (!isUserShadowedName(en) && (BUILTIN_HOSTS.has(en) || en === "void" || en === "never"))
            ) {
              diag(dc, E0513, `禁止为内建或原语类型 \`${showType(dc, expandedHost)}\` 编写固有 impl（孤儿规则，R03 §1.1）`, d.span);
              emittedInherentOrphan = true;
            }
          } else {
            // 非名义类型（[]T / mut []T / [N]T / 元组 / T? / T!E / fn / dyn）统一报 E0513
            diag(dc, E0513, `禁止为非名义类型 \`${showType(dc, expandedHost)}\` 编写固有 impl（孤儿规则，R03 §1.1）`, d.span);
            emittedInherentOrphan = true;
          }
        }
      } else {
        const trName = nomName(d.target);
        if (AUTO_MARKER_TRAITS.has(trName)) {
          diag(dc, E0513, `自动派生标记 trait \`${trName}\` 由编译器封闭推导，禁止手写 impl（next/01 §4.1）`, d.span);
        } else if (BUILTIN_TRAITS.has(trName)) {
          const ft = expandedHost;
          const isBuiltinTarget =
            ft.kind === "TypeSlice" ||
            ft.kind === "TypeArray" ||
            ft.kind === "TypeTuple" ||
            (ft.kind === "TypeName" &&
              !isUserShadowedName(nomName(ft)) &&
              (SCALARS.has(nomName(ft)) ||
                nomName(ft) === "str" ||
                nomName(ft) === "literal" ||
                BUILTIN_HOSTS.has(nomName(ft)) ||
                NOMINAL_BUILTIN_TYPES.has(nomName(ft))));
          const isErrBuiltinTarget =
            (trName === "Display" || trName === "Debug") &&
            ft.kind === "TypeName" &&
            (nomName(ft) === "AnyError" || dc.in.idx.errors.has(nomName(ft)));
          if (isBuiltinTarget && !isErrBuiltinTarget) {
            diag(dc, E0513, `孤儿 impl：内建 trait \`${trName}\` 与内建目标类型 \`${showType(dc, ft)}\` 均非当前包定义（next/01 §1.4）`, d.span);
          }
        }
      }
      // S1.3 验收 M3 + D396：self 定型为展开别名后的真实目标类型
      const selfT: TypeExpr = expandedHost;
      const ownerName = selfT.kind === "TypeName" ? nomName(selfT) : typeHeadName(selfT);
      // P-24：impl 实体提前取——重复判定按结构目标（`impl Tr for Vec<i64>`/`Vec<u8>` 不同实体）
      const me = dc.in.idx.implEntities.find((x) => x.decl === d);
      const implKey = me !== undefined ? implIdOf(me) : ownerName;
      if (d.forType !== null) {
        const trName = nomName(d.target);
        const traitImplKey = `tr|${implKey}`;
        if (seenTraitImpls.has(traitImplKey)) {
          diag(dc, E0317, `重复的 trait 实现 \`impl ${trName} for ${ownerName}\``, d.span);
        }
        seenTraitImpls.add(traitImplKey);
        if (trName === "Eq") {
          const hasOpEqInBlock = d.members.some(
            (m) => m.kind === "FnDecl" && operatorOf(m, null) === "==",
          );
          if (!hasOpEqInBlock) {
            if (seenEqSources.has(implKey)) {
              diag(dc, E0317, `类型 \`${ownerName}\` 同时声明了 \`@operator("==")\` 与独立的 \`impl Eq for ${ownerName}\``, d.span);
            }
            seenEqSources.add(implKey);
          }
        }
        if ((trName === "Hash" || trName === "Ord") && !explicitEqFor(dc.in.idx, d.forType!)) {
          diag(dc, 
            E0511,
            `实现 \`impl ${trName} for ${ownerName}\` 必须同时显式提供相等实现（\`impl Eq for ${ownerName}\` 或 \`@operator("==")\`，成组覆写铁律 next/01 §1.2）`,
            d.span,
          );
        }
      }
      // S1-7 + P-06 v2.2：错误类型的 impl 禁止定义合成方法族（除 `message` 可覆写），并禁止手写 `impl Display` / `impl Debug`；命中即 E0218
      const ownerDecl = selfT.kind === "TypeName" ? dc.in.idx.enums.get(nomName(selfT)) : undefined;
      if (d.forType !== null) {
        const trNameErr = nomName(d.target);
        const isErrTarget =
          (ownerDecl !== undefined && ownerDecl.kind === "ErrorDecl") ||
          (selfT.kind === "TypeName" && nomName(selfT) === "AnyError");
        if (isErrTarget && (trNameErr === "Display" || trNameErr === "Debug")) {
          diag(
            dc,
            E0218,
            `错误类型 \`${showType(dc, selfT)}\` 由编译器自动合成 \`${trNameErr}\` 实现，禁止手写 \`impl ${trNameErr}\`（R04 §1.1）`,
            d.span,
          );
        }
      }
      if (ownerDecl !== undefined && ownerDecl.kind === "ErrorDecl") {
        for (const m of d.members) {
          if (m.kind === "FnDecl" && (SYNTH_ERROR_METHODS as readonly string[]).includes(m.name)) {
            diag(dc, E0218, `错误类型 \`${ownerDecl.name}\` 的 impl 不能定义合成方法 \`${m.name}\`（仅 \`message\` 可覆写）`, m.span);
          }
        }
      }
      // E0228（core/02 §3.4 第 4 条，台账 D115）：名为 drop 的成员位置或形状非法——钩子只能是固有 impl 上的 `fn drop(own self) -> void`
      for (const m of d.members) {
        if (m.kind === "FnDecl" && dropMemberKind(m, hostOfImpl(d)) === "illegal") {
          diag(dc, E0228, `\`drop\` 成员非法：${dropIllegalReason(m, hostOfImpl(d))}`, m.span);
        }
      }
      // P-24/R8：impl 目标模式合法性（E0516）、特化 drop（E0517）、同名成员目标重叠（E0317）
      {
        if (me !== undefined) {
          const illegalTarget = (p: ImplPat): boolean =>
            p.k === "p" || p.k === "oth" ||
            (p.k === "nul" && p.inner.k === "p") ||
            // P-20 裁定 9（next/05 §1.1）：引用构造器（heap / handle / handle(own) / borrow 等）一律不是 impl 目标，不止裸形参内层
            p.k === "ref";
          const hasPackParam = d.typeParams.some((tp) => tp.isPack === true);
          if (!hasPackParam && !emittedInherentOrphan && (illegalTarget(me.target) || me.malformed !== null)) {
            const why = me.malformed !== null ? `（${me.malformed}）` : "（裸形参/dyn/不可匹配形态不允许作 impl 目标，P-24 IT-1…9）";
            diag(dc, E0516, `impl 目标 \`${showType(dc, me.forType)}\` 不是合法实现目标${why}`, d.target.span);
          } else if (!hasPackParam && !emittedInherentOrphan && me.target.k === "t") {
            const hd = dc.in.idx.structs.get(me.target.name) ?? dc.in.idx.onlyEnums.get(me.target.name) ?? dc.in.idx.typeAliases.get(me.target.name);
            const need = hd !== undefined && hd.typeParams.length > 0;
            if (need && me.target.args.length === 0) {
              diag(dc, E0516, `impl 目标 \`${showType(dc, me.forType)}\` 缺泛型实参：泛型头须写全形参模式（如 \`impl<T> ${me.target.name}<T>\`，P-24 IT-1）`, d.target.span);
            }
          }
          const isDropTgtOk =
            me.target.k === "t" &&
            me.target.args.every((a) => a.k === "p") &&
            new Set(me.target.args.map((a) => (a as { name: string }).name)).size === me.target.args.length;
          for (const m of d.members) {
            if (m.kind === "FnDecl" && isDropHook(m, hostOfImpl(d))) {
              if (!isDropTgtOk) {
                diag(dc, E0517, `drop 只能定义在非泛型目标或「每个实参都是互不相同的 impl 形参」的目标上（\`${showType(dc, me.forType)}\` 是特化目标，next/01 §1.5 IT-7）`, m.span);
              }
              // E0213（next/03 §11 第 2 条）：定义处检查具体类型是否满足 MayContainStrongGc ∨ TreeOnly
              checkDropHookGcOrTreeOnly(dc, me.forType, m.span);
            }
          }
          for (const [mem, provs] of dc.in.idx.memberAll) {
            const mine = provs.find((p) => p.entity === me);
            if (mine === undefined) continue;
            for (const other of provs) {
              if (other.entity.id >= me.id) continue;
              // P-24 §5：织入的默认方法体同样算提供者——viaDefault 与手写体同名同目标也算重叠
              if (unifyPat(me.target, other.entity.target, new Map())) {
                diag(dc, 
                  E0317,
                  `impl 目标 \`${showType(dc, me.forType)}\` 与 \`${showType(dc, other.entity.forType)}\` 在成员 \`${mem}\` 上重叠（同名方法两份提供，P-24 不相交特化）`,
                  d.span,
                );
              }
            }
          }
          // 台账 D188（用户裁定 R9；next/01 §1.2 第 3 条“包级全局唯一性”、§1.5 IT-4(c)）：同一 `(算符, 元数)` 在可合一目标上至多一个提供者，
          // 方法名不同也算；含织入的默认体（R6）。同名的已由上面的成员重叠报过，不叠报
          for (const [key, provs] of dc.in.idx.opCands) {
            const suffix = key.split(".").slice(-2).join(".");
            for (const mine of provs) {
              if (mine.entity !== me) continue;
              for (const [key2, provs2] of dc.in.idx.opCands) {
                if (key2.split(".").slice(-2).join(".") !== suffix) continue;
                for (const other of provs2) {
                  if (other.entity.id >= me.id || other.fn.name === mine.fn.name) continue;
                  if (unifyPat(me.target, other.entity.target, new Map())) {
                    diag(dc, 
                      E0317,
                      `impl 目标 \`${showType(dc, me.forType)}\` 与 \`${showType(dc, other.entity.forType)}\` 都提供算符 \`@operator("${suffix.slice(0, suffix.lastIndexOf("."))}")\`（\`${mine.fn.name}\` / \`${other.fn.name}\`），同一算符在可合一目标上至多一个提供者（next/01 §1.2 第 3 条、§1.5 IT-4(c)）`,
                      d.span,
                    );
                  }
                }
              }
            }
          }
        }
      }
      // 台账 D28（2026-11-09 用户裁定，surface/02 §7 第 3 条）：同一 struct 的字段名与方法名共享成员命名空间，`impl` 处重名报 E0317
      // 内建 `@builtin(opaque_struct, layout = "fields")` 的字段是布局描述（`Vec` 的 `len` / `cap`），不是用户可访问成员，不在此列
      const ownerStruct = selfT.kind === "TypeName" ? dc.in.idx.structs.get(nomName(selfT)) : undefined;
      if (ownerStruct !== undefined && !ownerStruct.attrs.some((a) => a.name === "builtin")) {
        const fieldNames = new Set<string>();
        for (const f of ownerStruct.members) if (f.kind === "FieldDecl") fieldNames.add(f.name);
        for (const m of d.members) {
          if (m.kind === "FnDecl" && fieldNames.has(m.name)) {
            diag(dc, E0317, `结构体 \`${ownerStruct.name}\` 的字段 \`${m.name}\` 与方法 \`${m.name}\` 同名，字段与方法共享一个成员命名空间`, m.span);
          }
        }
      }
      const implBounds = extractBounds(dc, d.typeParams);
      const implSets = extractCandidateSets(dc, d.typeParams, undefined, false);
      const implConstParams = extractConstParams(dc, d.typeParams);
      for (const m of d.members) {
        if (m.kind === "FnDecl") {
          const sinkAttr = m.attrs.find((a) => a.name === "std_fmt_sink");
          if (sinkAttr !== undefined) {
            diag(dc, E0112, `属性 \`@std_fmt_sink\` 仅限标准库顶层自由函数声明使用，禁止标注在 \`impl\` 方法 \`${m.name}\` 上（R16）`, sinkAttr.span);
          }
          const implTraitMember = d.forType !== null ? traitMemberOf(dc.in.idx.traits.get(nomName(d.target)), m) : null;
          validateOperatorMethod(dc, m, ownerName, selfT, seenOperators, implKey, implTraitMember);
          if (operatorOf(m, implTraitMember) === "==") {
            if (seenEqSources.has(implKey)) {
              diag(dc, E0317, `类型 \`${ownerName}\` 重复定义了相等比较（\`@operator("==")\` 与 \`impl Eq\` 冲突）`, m.span);
            }
            seenEqSources.add(implKey);
          }
          visitFn(
            dc,
            m,
            selfT,
            implBounds,
            implSets,
            implConstParams,
            d.forType !== null ? nomName(d.target) : null,
            d.forType !== null ? { kind: "trait", decl: d } : { kind: "inherent", decl: d },
          );
          if (m.isConst === true) {
            if (d.forType !== null) {
              diag(dc, E0355, `\`impl Trait for Type\` 中暂不支持 \`const fn ${m.name}\`（R19 §3.1）`, m.span);
            } else {
              checkConstPurity(dc, m, "const_fn", d.typeParams);
            }
          }
        } else if (m.kind === "ConstDecl") {
          // S5b1-6（第 2 类值位置）：impl 成员常量初值走 check——按声明类型兼容
          check(dc, m.value, m.type, new Map(), "常量初值");
        } else if (m.kind === "DelegateClause") {
          // P-26 站点 7（FV-3 #7）：impl 中 delegate 先判字段存在（E0339），再判字段可见性（E0519）
          if (ownerStruct !== undefined && selfT.kind === "TypeName") {
            const ownerKey = nomName(selfT);
            if (!ownerStruct.members.some((f) => f.kind === "FieldDecl" && f.name === m.member)) {
              diag(dc, E0339, `结构体 \`${ownerStruct.name}\` 没有委托目标字段 \`${m.member}\``, m.span);
            } else {
              checkFieldVisible(dc, ownerKey, m.member, m.span);
            }
          }
        }
      }
      if (d.forType !== null) checkTraitImpl(dc, d, dc.in.idx, (code, msg, span, fix?: string) => diag(dc, code, msg, span, fix), (n) => dc.in.importedNames.has(n), implBounds, implSets);
    } else if (d.kind === "TraitDecl") {
      const trBounds = extractBounds(dc, d.typeParams);
      // R8 + P-33 Q7-B′：trait 默认体内 `self.q()`——Self 以本 trait 及全部标记超 trait 闭包为 bound
      trBounds.set("Self", expandTraitSelfBounds(uOf(dc, d.name), d, dc.in.idx.boundAliasCtx));
      const selfTy: TypeExpr = { kind: "TypeName", path: ["Self"], segArgs: [[]], span: d.span };
      const trSets = extractCandidateSets(dc, d.typeParams, undefined, false);
      const trConstParams = extractConstParams(dc, d.typeParams);
      for (const m of d.members) {
        if (m.kind === "FnDecl" && dropMemberKind(m, "trait") === "illegal") {
          diag(dc, E0228, `\`drop\` 成员非法：${dropIllegalReason(m, "trait")}`, m.span);
        }
        if (m.kind === "FnDecl") {
          const sinkAttr = m.attrs.find((a) => a.name === "std_fmt_sink");
          if (sinkAttr !== undefined) {
            diag(dc, E0112, `属性 \`@std_fmt_sink\` 仅限标准库顶层自由函数声明使用，禁止标注在 \`trait\` 方法 \`${m.name}\` 上（R16）`, sinkAttr.span);
          }
          validateOperatorMethod(dc, m, "Self", null, null);
          visitFn(dc, m, m.params.some((p) => p.isSelf) ? selfTy : null, trBounds, trSets, trConstParams);
          if (m.isConst === true) {
            diag(dc, E0355, `\`trait\` 声明中暂不支持 \`const fn ${m.name}\`（R19 §3.1）`, m.span);
          }
        }
      }
    } else if (d.kind === "ConstDecl") {
      // S5b1-6（第 2 类值位置）：顶层常量初值走 check——按声明类型兼容（core/01 §1.4 检查位）
      check(dc, d.value, d.type, new Map(), "常量初值");
    } else if (d.kind === "StaticDecl") {
      const hasTls = d.attrs.some((a) => a.name === "tls");
      const stTy = expandTypeAlias(dc, d.type) ?? d.type;
      const isShared = stTy.kind === "TypeRef" && stTy.ctor === "shared";
      const isFiberLocal = stTy.kind === "TypeName" && nomName(stTy) === "FiberLocal";
      const isThreadLocal = stTy.kind === "TypeName" && nomName(stTy) === "ThreadLocal";
      if (!hasTls && !isShared && !isFiberLocal && !isThreadLocal) {
        diag(dc, 
          E0704,
          `顶层 \`static ${d.name}\` 的类型必须为 \`shared(mode) T\`、\`FiberLocal<T>\` 或 \`ThreadLocal<T>\`（编译期常量请改用 \`const\`）`,
          d.span,
        );
      } else if (!hasTls && isShared && sendType(dc.in.predIx, stTy) === "no") {
        // 台账 D245 ③ B4（next/02 §5.1、§5.2，设计卡 FC-8）：全局 shared(mode) static 须满足 Send(shared(mode) T)，走 predicates.ts 单源入口
        diag(
          dc,
          E0704,
          `顶层 \`static ${d.name}\` 的共享类型 \`${showType(dc, stTy)}\` 不满足 \`Send\`（禁止跨线程共享非 Send 载荷，next/02 §5.2）`,
          d.span,
        );
      }
      // D301（设计卡 FC-5/FC-7）：ThreadLocal<T> 的 E0713 已统一收口至 walkTypes（checkThreadLocalDomainBound），覆盖 static 与全部类型位置；@tls static 允许持域绑定值（台账 D245 ② B2）
      // S5b1-6（第 2 类值位置）：static 初值走 check——按声明类型兼容
      check(dc, d.value, d.type, new Map(), "static 初值");
    } else if (d.kind === "BlueprintAssert") {
      // 台账 D65 + G-47（R05 §2.1）：蓝图测试围栏的单行断言 `expr => expected` / `expr => err(E[.Variant])` 的表达式是值位置，与测试块里的语句同样定型。
      // 左侧无期望类型；右侧的期望值按左侧的成功类型（`T ! E` 取 `T`）检查；`=> err(...)` 静态校验路径段、错误类型与返回错误域
      check(dc, d.expr, null, new Map(), "蓝图断言");
      if (d.expected !== null) {
        const lt = expandTypeAlias(dc, synth(dc, d.expr, new Map()));
        check(dc, d.expected, lt === null ? OPAQUE : lt.kind === "TypeResult" ? lt.ok : lt, new Map(), "蓝图断言的期望值"); // 左侧推不出时不再级联
      } else if (d.errorType !== null) {
        checkBlueprintAssertError(dc, d.expr, d.errorType);
      }
    } else if (d.kind === "BlueprintTestBlock") {
      // surface/02 §3：测试块体按 `-> void!` 函数体处理——`?` 传播出的错误即该测试失败，错误通道是 AnyError
      const savedCtx = dc.state.ctx;
      dc.state.ctx = { ...dc.state.ctx, retError: { kind: "ErrorAny", explicit: false, span: d.span } as ErrorSpec, nullableRet: "no" };
      blockLits(dc, d.body, null, new Map());
      dc.state.ctx = savedCtx;
    }
  }
}

/**
 * R05 §2.1（台账 G-47）：校验 `.jni` `jenny_test` 单行错误断言 `expr => err(E)` / `expr => err(E.Variant)`：
 * - 未声明错误名已由 resolver 报 E0347（errReportedAt 跳过不级联）；外部未装载模块（declKey 以 `?` 开头）跳过；
 * - 多余路径段（rest.length > 1）或不存在的变体名（含 AnyError.X）报 E0339；
 * - 操作数不是错误类型（非 ErrorDecl 且非 AnyError）、左侧不是可失败结果 `T ! E_ret`、或目标错误类型不在 `E_ret` 允许范围内报 E0345。
 */
function checkBlueprintAssertError(dc: DeclCheckCtx, expr: Expr, et: TypeName): void {
  if (errReportedAt(dc, et.span)) return;
  if (et.declKey?.startsWith("?")) return;
  const ownerSegs = et.declSegs !== undefined ? et.declSegs : et.path.length > 1 ? 1 : et.path.length;
  const rest = et.path.slice(ownerSegs);
  if (rest.length > 1) {
    diag(dc, E0339, `错误断言 \`err(${et.path.join(".")})\` 包含多余路径段 \`${rest.slice(1).join(".")}\`（只允许 \`err(E)\` 或 \`err(E.Variant)\`）`, et.span);
    return;
  }
  const headTn: TypeName = ownerSegs === et.path.length
    ? et
    : {
        ...et,
        path: et.path.slice(0, ownerSegs),
        segArgs: et.segArgs.slice(0, ownerSegs),
        declSegs: et.declSegs,
      };
  const expanded = expandTypeAlias(dc, headTn) ?? headTn;
  const ownerKey = expanded.kind === "TypeName" ? nomName(expanded) : null;
  const isAnyErr = ownerKey === "AnyError";
  const errDecl = ownerKey !== null ? dc.in.idx.enums.get(ownerKey) : undefined;
  const isErrDecl = errDecl !== undefined && errDecl.kind === "ErrorDecl";
  if (!isAnyErr && !isErrDecl) {
    diag(dc, E0345, `错误断言 \`err(${et.path.join(".")})\` 的操作数 \`${headTn.path.join(".")}\` 不是错误类型`, et.span);
    return;
  }
  if (rest.length === 1) {
    const vname = rest[0]!;
    if (isAnyErr) {
      diag(dc, E0339, `\`AnyError\` 是擦除错误类型，没有变体 \`${vname}\``, et.span);
      return;
    }
    if (!errDecl!.variants.some((v) => v.name === vname)) {
      diag(dc, E0339, `错误类型 \`${errDecl!.name}\` 没有变体 \`${vname}\``, et.span);
      return;
    }
  }
  const rawLt = synth(dc, expr, new Map())
    ?? (errReportedAt(dc, expr.span) ? null : resolveExprType(dc, expr, new Map(), { allowFallback: true }));
  const lt = expandTypeAlias(dc, rawLt);
  if (lt === null || lt === OPAQUE) return;
  if (lt.kind !== "TypeResult") {
    diag(dc, E0345, `\`=> err(${et.path.join(".")})\` 左侧表达式类型为 \`${showType(dc, lt)}\`，不是可失败结果 \`T ! E\``, et.span);
    return;
  }
  const errSpec = lt.error;
  if (errSpec.kind === "ErrorAny") return;
  const allowedTargets = errSpec.kind === "ErrorSingle" ? [errSpec.target] : errSpec.targets;
  const allowedKeys = new Set<string>();
  let allowsAny = false;
  for (const tgt of allowedTargets) {
    const exTgt = expandTypeAlias(dc, tgt) ?? tgt;
    if (exTgt.kind === "TypeName") {
      const k = nomName(exTgt);
      if (k === "AnyError") allowsAny = true;
      allowedKeys.add(k);
    }
  }
  if (allowsAny) return;
  if (ownerKey === null || !allowedKeys.has(ownerKey)) {
    const chanStr = allowedTargets.map((t) => showType(dc, t)).join(" | ");
    diag(dc, E0345, `错误类型 \`${headTn.path.join(".")}\` 不在左侧表达式返回错误域 \`${chanStr}\` 内`, et.span);
  }
}

/**
 * P-29 FC-4：类型参数包 `<...T>` 与包字段 `...p: T` 唯一入口检查（E0117）。
 * 覆盖顶层 fn / struct / enum / impl / trait / type 以及 impl / trait 内方法：
 * - 非 `@builtin` 声明出现 `isPack` 形参或 `isPack` 字段：每个声明报 1 条 E0117；
 * - 同一形参列表同时含 `isPack` 与 `isConst`：报 1 条 E0117。
 */
export function checkVariadicTypeParams(dc: DeclCheckCtx): void {
  const checkDecl = (
    kindLabel: string,
    name: string,
    attrs: readonly { readonly name: string }[] | undefined,
    typeParams: readonly TypeParam[],
    hasPackField: boolean,
    span: SourceSpan,
  ): void => {
    const isBuiltin = attrs?.some((a) => a.name === "builtin") ?? false;
    const hasPackParam = typeParams.some((tp) => tp.isPack === true);
    const hasConstParam = typeParams.some((tp) => tp.isConst === true);
    if (!isBuiltin && (hasPackParam || hasPackField)) {
      diag(dc, E0117, `${kindLabel} \`${name}\` 不允许使用类型参数包 \`...T\` 或包字段（第一步仅限 \`@builtin\` 内建蓝图）`, span);
      return;
    }
    if (hasPackParam && hasConstParam) {
      diag(dc, E0117, `${kindLabel} \`${name}\` 不允许类型参数包与 \`const\` 泛型形参出现在同一参数列表中`, span);
    }
  };
  for (const d of dc.in.file.items) {
    switch (d.kind) {
      case "FnDecl":
        checkDecl("函数", d.name, d.attrs, d.typeParams, false, d.span);
        break;
      case "StructDecl":
        checkDecl("结构体", d.name, d.attrs, d.typeParams, d.members.some((m) => m.kind === "FieldDecl" && m.isPack === true), d.span);
        break;
      case "EnumDecl":
        checkDecl("枚举", d.name, d.attrs, d.typeParams, false, d.span);
        break;
      case "TraitDecl":
        checkDecl("特征", d.name, d.attrs, d.typeParams, false, d.span);
        for (const m of d.members) {
          if (m.kind === "FnDecl") checkDecl("特征方法", `${d.name}.${m.name}`, m.attrs, m.typeParams, false, m.span);
        }
        break;
      case "TypeAliasDecl":
        checkDecl("类型别名", d.name, d.attrs, d.typeParams, false, d.span);
        break;
      case "ImplDecl":
        checkDecl("impl", d.target.path.join("."), undefined, d.typeParams, false, d.span);
        for (const m of d.members) {
          if (m.kind === "FnDecl") checkDecl("方法", m.name, m.attrs, m.typeParams, false, m.span);
        }
        break;
      default:
        break;
    }
  }
}

export function settleModuleChecks(dc: DeclCheckCtx): void {
  for (const col of detectTypeIdCollisions(dc.ledger.typeIdEntries)) {
    diag(dc, 
      E0341,
      `64 位类型指纹碰撞（id=0x${col.id.toString(16)}）：\`${col.firstKey}\` 与 \`${col.secondKey}\` 产生了相同的 type_id`,
      col.span,
    );
  }

  // 二次复验 R-M2：gated 记账结算——本模块若门禁未命中（程序会被接受却含延迟域接触），逐点补报能力缺口
  if (!dc.in.moduleGated) {
    for (const p of dc.ledger.gatedPending) {
      diag(dc, E0348, `${p.where}：值的类型在本位置推不出（检查器能力缺口）`, p.span);
    }
  }

  // 台账 D127 + D232（设计卡 FC-1）：全部调用、构造、泛型函数作值与泛型算符的实例化后复查统一收口到唯一入口（直接读 Core AST e.inst，退役 D41 四表）
  settlePostInstantiations(dc, (ty) => satisfiesTrait(dc, ty, "Boxable", new Map(), new Map()));

  // S5e（覆盖不变式，S5 设计 §4 表第 10 类）：类型里内嵌的常量表达式（数组长度 `[N]T`、`[1 + 2]T`、`[sizeof<U>()]T`，
  // 常量实参 `W<(2 + 2)>`）也是值位置，期望类型为 `isize` 或对应常量形参的类型。它们的取值规则（E0344 等）由常量求值
  // 判定，这里只把类型写上：常量形参取其声明类型，全局 / 关联常量取其声明类型，整数字面量与算术按 `isize`，其余按 synth
  {
    const constTyOf = (x: Extract<Expr, { kind: "IdentExpr" }>, cps: ReadonlyMap<string, TypeExpr>): TypeExpr | null =>
      cps.get(x.name) ?? dc.in.idx.constDecls.get(identName(x))?.type ?? null;
    const typeConstExpr = (x: Expr, want: TypeExpr, cps: ReadonlyMap<string, TypeExpr>): void => {
      if (x.ty !== undefined) return;
      let t: TypeExpr | null = null;
      if (x.kind === "IdentExpr") t = constTyOf(x, cps);
      else if (x.kind === "LiteralExpr" && x.litKind === "int") t = want;
      else if (x.kind === "UnaryExpr" && (x.op === "-" || x.op === "~")) { typeConstExpr(x.operand, want, cps); t = x.operand.ty ?? want; }
      else if (x.kind === "CastExpr") { typeConstExpr(x.target, want, cps); t = x.toType; }
      else if (x.kind === "BinaryExpr") {
        typeConstExpr(x.left, want, cps);
        typeConstExpr(x.right, want, cps);
        t = x.left.ty ?? want;
      } else if (x.kind === "CallExpr") {
        for (const a of x.args) typeConstExpr(a.value, want, cps);
        t = probeType(dc, x, new Map(cps));
      } else if (x.kind === "FieldExpr") {
        t = probeType(dc, x, new Map(cps));
      } else if (x.kind === "ConstBlockExpr") {
        check(dc, x, want, new Map(cps), "类型内嵌常量块");
        t = x.ty ?? want;
      } else t = probeType(dc, x, new Map(cps));
      commitTy(dc, x, t ?? want);
    };
    const walkTypes = (node: unknown, cps: ReadonlyMap<string, TypeExpr>): void => {
      if (Array.isArray(node)) { for (const y of node) walkTypes(y, cps); return; }
      if (node === null || typeof node !== "object") return;
      const o = node as Record<string, unknown>;
      let inner = cps;
      if (Array.isArray(o.typeParams) && (o.kind === "FnDecl" || o.kind === "StructDecl" || o.kind === "EnumDecl" || o.kind === "ImplDecl" || o.kind === "ErrorDecl" || o.kind === "TraitDecl" || o.kind === "TypeAliasDecl")) {
        const m = new Map(cps);
        for (const tp of o.typeParams as { name: string; isConst?: boolean; constType?: TypeExpr | null }[]) {
          if (tp.isConst && tp.constType) m.set(tp.name, tp.constType);
        }
        inner = m;
      }
      if (o.kind === "TypeArray" && o.lenExpr !== undefined) typeConstExpr(o.lenExpr as Expr, ISIZE, inner);
      if (o.kind === "TypeConstArg") typeConstExpr(o.expr as Expr, ISIZE, inner);
      // 数组构造头的长度（S5 设计 §4 表第 8 类，`isize`）；动态长度（`new stack [n]T`）已由兼容判定定型，这里跳过
      if (o.kind === "ArrayHead") typeConstExpr(o.len as Expr, ISIZE, inner);
      for (const k of Object.keys(o)) {
        if (NON_CHILD_KEYS.has(k)) continue;
        walkTypes(o[k], inner);
      }
    };
    walkTypes(dc.in.file.items, new Map());
  }

  // S5b1-1 自检（测试打开 probeInvariantCheck）：全文件每个 Expr 过一次探阶段，
  // 断言诊断表、五张注解表、实例化/歧义/gated/常量环记账与节点 ty/inst 零变化
  if (probeInvariantCheck.on) probeSelfCheck(dc);
}

const MAX_ITER_INLINE_DEPTH = 16;

/**
 * P-23b v1.2（P23b-Q8 / R01 §6.2）：静态 `iter fn` 调用依赖图检查（E0354）：
 * - 建图范围覆盖当前模块及全部跨模块依赖 `.jn` 实现文件；
 * - 边 $u \to v$ 覆盖显式 `for ... in <iter-call>` 与协议隐式 `for ... in c` / `for own ... in own c`；
 * - 发现任何有向环（直接自递归 / 间接互递归）或非递归静态嵌套展开深度 > 16 报 `E0354_ITER_FN_RECURSION_OR_DEPTH`。
 */
export function checkIterFnCallGraph(dc: DeclCheckCtx): void {
  const allFiles: ModuleFile[] = [dc.in.file, ...dc.in.depImplFiles];
  const nodeFn = new Map<string, { readonly fn: FnDecl; readonly label: string; readonly inCurFile: boolean }>();
  const aliasToNode = new Map<string, string>();

  const regAlias = (alias: string, nodeKey: string): void => {
    if (!aliasToNode.has(alias)) aliasToNode.set(alias, nodeKey);
  };

  for (const f of allFiles) {
    const mk = moduleKeyOf(f);
    const inCur = f === dc.in.file;
    for (const item of f.items) {
      if (item.kind === "FnDecl" && item.isIter && item.body !== null) {
        const key = `free:${mk}::${item.name}`;
        if (!nodeFn.has(key)) nodeFn.set(key, { fn: item, label: item.name, inCurFile: inCur });
        regAlias(`free:${mk}::${item.name}`, key);
        const dk = declKeyOfDecl(mk, item.name);
        if (dk !== undefined) regAlias(`free:${dk}`, key);
        if (inCur) regAlias(`free:${item.name}`, key);
      } else if (item.kind === "ImplDecl" && item.forType === null) {
        const owner = nomName(item.target);
        const ent = dc.in.idx.implEntities.find((e) => e.decl === item);
        const iid = ent !== undefined ? implIdOf(ent) : undefined;
        for (const m of item.members) {
          if (m.kind === "FnDecl" && m.isIter && m.body !== null) {
            const key = iid !== undefined ? `method:${iid}::${m.name}` : `method:${mk}::${owner}::${m.name}`;
            if (!nodeFn.has(key)) nodeFn.set(key, { fn: m, label: `${owner}.${m.name}`, inCurFile: inCur });
            if (iid !== undefined) regAlias(`method:${iid}::${m.name}`, key);
            regAlias(`method:${mk}::${owner}::${m.name}`, key);
            regAlias(`method:${owner}::${m.name}`, key);
          }
        }
      }
    }
  }
  if (nodeFn.size === 0) return;

  const resolveMeta = (meta: ForIterMeta): string | null => {
    if (meta.kind === "user_free") {
      const cands = [
        meta.modKey !== undefined && meta.methodName !== undefined ? `free:${meta.modKey}::${meta.methodName}` : null,
        meta.declKey !== undefined ? `free:${meta.declKey}` : null,
        meta.methodName !== undefined ? `free:${meta.methodName}` : null,
      ];
      for (const c of cands) {
        if (c !== null && aliasToNode.has(c)) return aliasToNode.get(c)!;
      }
      return null;
    }
    if (meta.kind === "user_method") {
      const cands = [
        meta.implId !== undefined && meta.methodName !== undefined ? `method:${meta.implId}::${meta.methodName}` : null,
        meta.modKey !== undefined && meta.ownerKey !== undefined && meta.methodName !== undefined
          ? `method:${meta.modKey}::${meta.ownerKey}::${meta.methodName}`
          : null,
        meta.ownerKey !== undefined && meta.methodName !== undefined ? `method:${meta.ownerKey}::${meta.methodName}` : null,
      ];
      for (const c of cands) {
        if (c !== null && aliasToNode.has(c)) return aliasToNode.get(c)!;
      }
      return null;
    }
    return null;
  };

  // 收集每个 iter fn 的静态出边（跳过闭包体：闭包属独立调用帧，不构成原位嵌套展开）
  const edges = new Map<string, { readonly to: string; readonly span: SourceSpan }[]>();
  const collectForEdges = (root: unknown, out: { readonly to: string; readonly span: SourceSpan }[]): void => {
    const seen = new Set<object>();
    const walk = (v: unknown): void => {
      if (v === null || typeof v !== "object" || seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v)) {
        for (const x of v) walk(x);
        return;
      }
      const o = v as Record<string, unknown>;
      if (o.kind === "ClosureExpr") return;
      if (o.kind === "ForStmt") {
        const fs = o as unknown as ForStmt;
        if (fs.iterFn !== undefined && (fs.iterFn.kind === "user_free" || fs.iterFn.kind === "user_method")) {
          const target = resolveMeta(fs.iterFn);
          if (target !== null) out.push({ to: target, span: fs.iter.span });
        }
      }
      for (const k of Object.keys(o)) {
        if (NON_CHILD_KEYS.has(k)) continue;
        walk(o[k]);
      }
    };
    walk(root);
  };

  for (const [key, info] of nodeFn) {
    const list: { readonly to: string; readonly span: SourceSpan }[] = [];
    collectForEdges(info.fn.body, list);
    edges.set(key, list);
  }

  // 三色 DFS：0 = 未访，1 = 栈中，2 = 已算完深度
  const state = new Map<string, number>();
  const depthMemo = new Map<string, number>();
  const reportedNodes = new Set<string>();

  const dfs = (u: string, stack: string[]): number => {
    const st = state.get(u) ?? 0;
    if (st === 2) return depthMemo.get(u) ?? 1;
    state.set(u, 1);
    stack.push(u);
    let maxChild = 0;
    let hasCycle = false;
    for (const e of edges.get(u) ?? []) {
      const vst = state.get(e.to) ?? 0;
      if (vst === 1) {
        hasCycle = true;
        const uInfo = nodeFn.get(u)!;
        const vInfo = nodeFn.get(e.to)!;
        if (uInfo.inCurFile && !reportedNodes.has(`${u}->${e.to}`)) {
          reportedNodes.add(`${u}->${e.to}`);
          const cycIdx = stack.indexOf(e.to);
          const cycChain = [...stack.slice(cycIdx), e.to].map((k) => nodeFn.get(k)?.label ?? k).join(" -> ");
          diag(
            dc,
            E0354,
            `\`iter fn\` 静态调用图存在递归环（${cycChain}），禁止递归原位展开（R01 §6.2）`,
            e.span,
          );
        } else if (!uInfo.inCurFile && vInfo.inCurFile && !reportedNodes.has(`cyc:${e.to}`)) {
          reportedNodes.add(`cyc:${e.to}`);
          diag(
            dc,
            E0354,
            `\`iter fn ${vInfo.label}\` 参与跨模块递归环，禁止递归原位展开（R01 §6.2）`,
            vInfo.fn.span,
          );
        }
        continue;
      }
      const cd = dfs(e.to, stack);
      if (cd > maxChild) maxChild = cd;
    }
    stack.pop();
    const d = hasCycle ? 1 : 1 + maxChild;
    state.set(u, 2);
    depthMemo.set(u, d);
    const uInfo = nodeFn.get(u)!;
    if (!hasCycle && d > MAX_ITER_INLINE_DEPTH && uInfo.inCurFile && !reportedNodes.has(`depth:${u}`)) {
      reportedNodes.add(`depth:${u}`);
      diag(
        dc,
        E0354,
        `\`iter fn ${uInfo.label}\` 的静态嵌套展开深度为 ${d}，超过语言上限 ${MAX_ITER_INLINE_DEPTH}（R01 §6.2）`,
        uInfo.fn.span,
      );
    }
    return d;
  };

  for (const [k, info] of nodeFn) {
    if (info.inCurFile && (state.get(k) ?? 0) === 0) {
      dfs(k, []);
    }
  }
}
