// ============================================================================
// decl_check —— S1.1 声明规则与类型良构检查（表面 AST 层）
//
// 覆盖：
//   E0311 声明结果类型本行不可见（val/var 无标注 + 非名义构造初值）
//   E0312 字面量无任何类型约束（core/01 §1.1）
//   E0313 字面量超出目标范围 / 不可精确表示
//   E0314 构造初始化项与构造头种类不符（字段重复/缺失/未知、数组个数）
//   E0315 构造头不可构造
//   E0352 数组构造 `{ fill: v }` 的元素类型不是 TrivialCopy（台账 D124）
//   E0319 模式形状不符 + match 缺分支（next/00 §5.1–§5.2）
//   E0320 val 中可反驳模式
//   E0304 源码写出的 ref ctor 直接嵌套，或直接内层为 T?（next/00 §1.7.1，台账 D25）
//   E0305 泛型实例化后展开出 ref ctor 直接嵌套，或直接内层为 T?（实例化点报）
//   E0306 new heap own p（p: heap T）冗余装箱（core/02 §2.2.1）
//   E0307 new 作用于不可构造头（weak/borrow/raw，next/00 §3.3）
//   E0217 错误载荷非 Tier-1（core/04 §2.1）
//   E0218 错误 parent 字段类型非错误类型（core/04 §2.4）
//   E0501 module 声明缺配对文件（surface/02 §4，语料单文件上下文近似）
//   E0336 非 void 函数 / 多行闭包存在未显式 return 的出口（next/00 §2.2，R6-F1）
//
// 说明：不依赖 desugar；类型判定走「标注 / 名义构造 / 调用签名」三路轻量推导
// （约束来源按 core/01 §1.1 第④条）。未知名字按 Q4 口径跳过。
// ============================================================================

import { identName, nomName, variantPathOf } from "./type_names.ts";
import { NON_CHILD_KEYS, shellOf, type Shell } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type {
  Block,
  ErrorSpec,
  Expr,
  FieldDecl,
  FnDecl,
  ImplDecl,
  MatchExpr,
  ModuleFile,
  Param,
  Stmt,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../core/ast.ts";
import { typeChildren } from "../core/ast.ts";
import { dropIllegalReason, dropMemberKind, hostOfImpl, isDropHook } from "../core/drop_hook.ts";
import { operatorOf, ownOperatorOf, traitMemberOf } from "../core/operator_attr.ts";
import type { SemaDiagnostic } from "./ownership_checker.ts";

import { domainBoundType, isViewType, treeOnlyType, trivialCopyType } from "./predicates.ts";
import { canonicalTypeParts, containsBrand, detectTypeIdCollisions, evalConstTypeQuery, evalLayout } from "../sema/type_id.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_FUNCS, BUILTIN_TRAITS, BUILTIN_TYPE_SET_ALIASES, NOMINAL_BUILTIN_TYPES } from "../sema/builtins.ts";

import type { Coercion, Inst } from "../core/ast.ts";
import type { DeclRef } from "../resolve/module_paths.ts";
import { probing, skip } from "./skip_audit.ts";

import {
  E0317,
  FIX,
  type FixCode,
  E0345,
  E0335,
  E0515,
  E0501,
  E0340,
  E0339,
  E0348,
  E0106,
  E0518,
  E0313,
  W0305,
  E0326,
  E0312,
  E0211,
  E0109,
  E0351,
  E0349,
  E0346,
  E0307,
  E0308,
  E0309,
  E0310,
  W0303,
  E0205,
  E0306,
  E0320,
  E0311,
  E0338,
  E0347,
  E0112,
  E0513,
  E0511,
  E0218,
  E0228,
  E0516,
  E0517,
  E0704,
  E0713,
  E0341,
  E0507,
  E0508,
  NULL_ARG_FIX,
} from "./decl_check/codes.ts";
import {
  scalarOf,
  SCALARS,
  INT_BYTES,
  INT_RANGES,
  intLitValue,
  FLOATS,
  ISIZE,
  type CandSet,
  OPAQUE_SPAN,
  keyOf,
  typeHeadName,
  candHeadsOpt,
  OPAQUE,
  siteOf,
  EXPR_KINDS,
  lastSeg,
  BINARY_ARITH_BIT_OPS,
  builtinLacksBinaryOp,
  containsTypeParam,
  BOOL,
  I64,
  SYNTH_ERROR_METHODS,
  substTypeParams,
  BUILTIN_HOSTS,
  errorNamesOf,
  nameTy,
  NUMERIC_WANTS,
} from "./decl_check/type_utils.ts";
import { type ImplEntity, serPat, unifyPat, type ImplProvider, implIdOf, type ImplPat } from "./decl_check/impl_pat.ts";
import { buildIndex, explicitEqFor, type DeclIndex, inherentProviderFor } from "./decl_check/decl_index.ts";
import {
  diag,
  declTy,
  expandTypeAlias,
  knownName,
  effect,
  hostNameOf,
  noteCtor,
  errReportedAt,
  variantOf,
  resolveTypeName,
  unknownTypeName,
  okWant,
  type Fence,
  notePh,
  uOf,
  createDeclCheckCtx,
} from "./decl_check/context.ts";
import {
  showType,
  tyHasOpaque,
  normalizeTy,
  commitTy,
  evalConstVal,
  lenValOf,
  fillOpaque,
  stripOpaque,
  checkAliasCycles,
  initCtfe,
  checkConstDecls,
} from "./decl_check/ctfe.ts";
import {
  extractCandidateSets,
  satisfiesCandidateSet,
  satisfiesTrait,
  hasUnresolvedTraitBound,
  checkErasureLeaf,
  satisfiesOrd,
  extractConstParams,
  extractBounds,
  checkErrorDeclsAndTypeTree,
} from "./decl_check/bounds.ts";
import {
  inferLiteralTargetType,
  literalCompat,
  literalOnly,
  literalNaturalType,
  literalFamily,
  literalCompatCo,
  badLitCandidate,
  scalarLiteralOnly,
  literalValued,
  literalTyOf,
  litRangeCheck,
  negLitRangeCheck,
} from "./decl_check/literals.ts";
import {
  checkErrorChannel,
  derefOf,
  compat,
  compatCo,
  noteCompat,
  reportHeapUnbox,
  valueOperand,
  nullableRetOf,
  raiseSourceNames,
} from "./decl_check/compat.ts";
import { instantiateSig, opCallOf, unaryOp, missingOpMsg, candOk, validateOperatorMethod } from "./decl_check/operators.ts";
import {
  containsIterCall,
  sigOf,
  iterCallInfo,
  nullArgTypeParamHint,
  memberTyOf,
  errorCmpHint,
  memCallKind,
  genericArityOf,
  fnTypeOfBinding,
  typeNameCallee,
  userCallee,
  elemOf,
  placeCallType,
  lvalueType,
  mayBeIterable,
} from "./decl_check/call_sig.ts";
import {
  synth,
  inSettleExtent,
  settleOptChains,
  bindCond,
  assertSettled,
  probeType,
  closureBodyEnv,
  checkReturnExits,
  commitValueTy,
  bindPattern,
  catchBinderTy,
  blockDiverges,
} from "./decl_check/synth.ts";
import { noteGenericFnValue, reportUnprovable, assertProvableOperand, fillExtOpaque, commitDiscardedTy } from "./decl_check/unprovable.ts";
import { probeInvariantCheck, probeGuard, probeSelfCheck } from "./decl_check/probe_guard.ts";
import { checkMethodOrAssocCall, checkFieldAccess } from "./decl_check/member_access.ts";
import { checkPattern, checkPatternShape, checkConstruct, checkExhaustive, isRefutable, isNominal } from "./decl_check/patterns.ts";
/** S5c-3：已由检查器定型的 Core 文件（取代 sema_notes 的“有没有注解表”判断；gen 的 R7-B4 路径据此决定是否就地定型） */
export const typedCore: WeakSet<object> = new WeakSet();

// ============================================================================

/**
 * R9-M3（next/01 §1.5 IT-4“判定范围是包”）：同一包内不同模块的 impl 实体两两做 IT-4 判定——
 * (b) 同一 trait 头、目标可合一；(a)/(d) 同名成员有两个提供者且目标可合一 → E0317。
 * 同一模块内的重叠由 checkDeclRules 报，这里只报跨模块的对（报在后一个 impl 上）。
 */
export function checkPackageImplOverlap(files: readonly ModuleFile[]): SemaDiagnostic[] {
  if (files.length < 2) return [];
  const idx = buildIndex(files);
  const fileOf = new Map<ImplDecl, number>();
  files.forEach((f, i) => {
    for (const it of f.items) if (it.kind === "ImplDecl") fileOf.set(it, i);
  });
  const out: SemaDiagnostic[] = [];
  const done = new Set<string>();
  const report = (a: ImplEntity, b: ImplEntity, why: string): void => {
    const fa = fileOf.get(a.decl), fb = fileOf.get(b.decl);
    if (fa === undefined || fb === undefined || fa === fb) return;
    const [early, late] = fa < fb ? [a, b] : [b, a];
    const key = `${early.id}|${late.id}`;
    if (done.has(key)) return;
    done.add(key);
    out.push({
      code: E0317,
      message: `impl 目标 \`${serPat(late.target)}\` 与包内另一模块的 \`${serPat(early.target)}\` 重叠（${why}；IT-4 判定范围是包）`,
      fixRecipe: FIX[E0317],
      span: late.decl.span,
    });
  };
  const ents = idx.implEntities.filter((e) => e.malformed === null);
  const lastName = (t: string): string => t.split(".").pop() ?? t;
  for (let i = 0; i < ents.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = ents[i]!, b = ents[j]!;
      if (a.trait !== null && b.trait !== null && lastName(a.trait) === lastName(b.trait) && unifyPat(a.target, b.target, new Map())) {
        report(a, b, `同一 trait \`${lastName(a.trait)}\` 的两个实现`);
      }
    }
  }
  for (const [mem, provs] of idx.memberAll) {
    for (let i = 0; i < provs.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = provs[i]!.entity, b = provs[j]!.entity;
        if (a === b) continue;
        if (unifyPat(a.target, b.target, new Map())) report(a, b, `成员 \`${mem}\` 有两个提供者`);
      }
    }
  }
  // 台账 D188（用户裁定 R9）：同一 `(算符, 元数)` 在可合一目标上至多一个提供者，方法名不同也算（同名的已由上面按成员报）
  const opBySuffix = new Map<string, ImplProvider[]>();
  for (const [key, provs] of idx.opCands) {
    const suffix = key.split(".").slice(-2).join(".");
    opBySuffix.set(suffix, [...(opBySuffix.get(suffix) ?? []), ...provs]);
  }
  for (const [suffix, provs] of opBySuffix) {
    for (let i = 0; i < provs.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = provs[i]!, b = provs[j]!;
        if (a.entity === b.entity || a.fn.name === b.fn.name) continue;
        if (unifyPat(a.entity.target, b.entity.target, new Map())) report(a.entity, b.entity, `算符 \`@operator("${suffix.slice(0, suffix.lastIndexOf("."))}")\` 有两个提供者`);
      }
    }
  }
  return out;
}

export function checkDeclRules(
  file: ModuleFile,
  blueprints: readonly ModuleFile[],
  fileStem: string | null = null,
  priorDiags: readonly SemaDiagnostic[] = [],
  /** resolver 对蓝图可用的模块限定路径的解析结果（D48）：成员那一段起的每个链节点 → 声明 + 种类 + 成员之后的段。decl_check 只消费它，不再自己解析模块路径 */
  declRefs: ReadonlyMap<object, DeclRef> = new Map(),
  /** 包身份 → 诊断里显示的包标签（两个包在同一模块路径下同名时用来区分）；没有包图时从包身份里取 */
  pkgLabels?: ReadonlyMap<string, string>,
): SemaDiagnostic[] {
  const dc = createDeclCheckCtx(file, blueprints, priorDiags, declRefs, pkgLabels);
  // B-α：检查器注解表——iter 调用 for 源与二元运算定型宽记入，desugar/gen 只消费不推导
  typedCore.add(dc.in.file);
  checkAliasCycles(dc);
  initCtfe(dc);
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
  checkErrorDeclsAndTypeTree(dc);

  /** P-23 §2.3 第 5 条：区间「迭代」的 T: Int 约束（isize/usize 经 expandTypeAlias 展开入集） */
  const INT_SET: CandSet = new Map((BUILTIN_TYPE_SET_ALIASES["Int"] ?? []).map((n) => [n, { kind: "TypeName", path: [n], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr] as const));
  checkConstDecls(dc);
  for (const d of dc.in.file.items) {
    if (d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
      if (d.kind === "ErrorDecl" || d.typeParams.length === 0) {
        const tn: TypeName = declTy(dc, d.name, [], d.span);
        const { pkgModKey, canonicalKey } = canonicalTypeParts(tn, dc.in.idx.typeQueryContext);
        dc.ledger.typeIdEntries.push({ pkgModKey, canonicalKey, span: d.span });
      }
    }
  }
  /**
   * P-28 附录 C `R1`：被丢弃的 `*e`（表达式语句、没有期望类型的块尾——函数体尾部、语句位 if / match 各臂的块尾）报 W0305：
   * 自动分号常把上一行被换行截断的乘法变成独立的前缀解引用语句。取值位置（初值、实参、有期望类型的块尾）的 `*e` 不是丢弃型，调用处不调这里
   */
  function warnDiscardedDeref(x: Expr): void {
    if (x.kind === "UnaryExpr" && x.op === "*") {
      diag(dc, W0305, "丢弃型 `*e` 没有任何效果：多半是上一行末尾的二元乘法 `*` 被换行截断，或漏写了 `= rhs`", x.span);
    }
  }
  /**
   * 表达式是不是“围栏清单里对象的取值路径”（`v[i]`、`v.f`、`v.f[i].g`，括号在核心树里本就透明）：根是某个正在检查的围栏清单里的标识符，
   * 且它的绑定还是进入围栏时的那个（围栏内同名重绑定是另一个对象，不算）。是则返回该围栏、清单根名与 guard 锁住的路径
   * （根名之后、第一个下标之前的字段段：`s.f[i]` 锁 `s.f`，`v[i]` 锁 `v` 整体）。
   * 只认下标与字段路径；清单对象上的只读方法调用（next/05 §5.1 也提到）规范没有给出它的返回类型怎样变成 guard，不在此认，
   * 落到普通兼容判定（`borrow T` 位置收到裸值 → E0345，失败关闭），登记待裁定
   */
  function fenceRootInfo(e0: Expr, env: ReadonlyMap<string, TypeExpr>): { fence: Fence; root: string; fields: string[] } | null {
    const fences = dc.state.ctx.fences;
    if (fences === undefined || fences.length === 0) return null;
    let e: Expr = e0;
    const chain: Expr[] = [];
    for (;;) {
      if (e.kind === "IndexExpr" || e.kind === "FieldExpr") { chain.push(e); e = e.target; }
      else break;
    }
    if (chain.length === 0 || e.kind !== "IdentExpr") return null;
    for (let i = fences.length - 1; i >= 0; i--) {
      const f = fences[i]!;
      if (!f.roots.has(e.name) || f.roots.get(e.name) !== env.get(e.name)) continue;
      const fields: string[] = [];
      for (let k = chain.length - 1; k >= 0; k--) {
        const n = chain[k]!;
        if (n.kind !== "FieldExpr") break;
        fields.push(n.name);
      }
      return { fence: f, root: e.name, fields };
    }
    return null;
  }
  function leafCompat(want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>, where: string): void {
    if (want === null || want === OPAQUE) return;
    // P-23：含 iter fn 调用的值 E0349 已报（不是值），不再做兼容判定（S5b3-1：原来是各调用点的开关）
    if (containsIterCall(dc, e, env)) return;
    if (want.kind === "TypeName" && nomName(want) === "<opaque>") return;
    if (e.kind === "OwnExpr") { leafCompat(want, e.inner, env, where); return; }
    // 壳不是叶子：经 check 进来的壳在 checkNode 里逐臂判；这里只会是调用实参循环里的壳（实参另由 check 判）
    if (shellOf(e) !== null) return;
    // R9-M5（next/01 §3.4）：泛型函数名作值——按期望 fn 类型绑定类型实参并写注解（gen 据此补前导）
    if (e.kind === "IdentExpr" && !env.has(e.name)) {
      const gfd = dc.in.idx.fns.get(identName(e));
      if (gfd !== undefined && gfd.typeParams.length > 0) { noteGenericFnValue(dc, e, gfd, want, where); return; }
    }
    const fam = literalFamily(e);
    if (fam !== null) {
      // S5b1-7：字面量位的兼容判定与转换链同一次判定（literalCompatCo，台账 T6）
      const cs = literalCompatCo(dc, want, fam);
      if (cs === null) {
        const shown = fam === "null" ? "null" : `${fam} 字面量`;
        // 台账 D86 / D137 ②：类型集约束形参 `T` 上，哪个候选不接受这个字面量要点名
        const bad = badLitCandidate(dc, want, fam);
        diag(dc, E0345, `${where}：\`${shown}\` 不能进入 \`${showType(dc, want)}\` 位置${bad !== null ? `（类型集约束 \`${showType(dc, want)}\` 的候选 \`${bad}\` 不接受）` : ""}`, e.span);
      } else if (cs.length > 0) {
        effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = cs; });
      }
      return;
    }
    let act = synth(dc, e, env);
    // `rcheck` 围栏内取 guard（next/05 §5.1）：清单对象的下标 / 字段路径进 `borrow T` 位，产生运行期读借用——这是一条值到 guard 的转换，
    // 不是 `T` 与 `borrow T` 的类型相容（裸值进 guard 仍是 E0345）。围栏只产生读借用，写成 `borrow(mut) T` 报 E0326
    {
      const wg = expandTypeAlias(dc, want);
      const fr = wg?.kind === "TypeRef" && wg.ctor === "borrow" ? fenceRootInfo(e, env) : null;
      if (wg?.kind === "TypeRef" && wg.ctor === "borrow" && fr !== null) {
        if (wg.params.includes("mut")) {
          diag(dc, E0326, `${where}：\`rcheck\` 围栏只产生读借用，不能写成 \`borrow(mut) ${showType(dc, wg.inner)}\`（普通对象的修改走静态 \`mut\`，next/05 §5.1）`, e.span);
          return;
        }
        if (act !== null) {
          const inner = expandTypeAlias(dc, wg.inner) ?? wg.inner;
          const cs = compatCo(dc, inner, act);
          if (noteCompat(dc, cs, e, inner, act, `${where}（围栏内取 guard）`)) {
            effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [...(cs ?? []), { kind: "RcheckGuard", to: wg, root: fr.root, fields: fr.fields }]; });
          }
          return;
        }
      }
    }
    // R5-M1：字面量容器按期望类型逐项下放——`[(1,true)]` 进 `[N](i32,bool)` 时 `1` 按 i32 定向，
    // 不再让未定向的 `(i64,bool)` 与期望元组做值级相容（字面量收窄仍由 checkRules 在各位校验）
    // D106：元组 / 数组字面量逐项下放按 `T ! E` 的 `T` 判；逐项各自记自己的转换，错误通道的提升（ResultLift）记在字面量节点自己身上
    const wantE1 = okWant(dc, want);
    const liftResult = (): void => {
      const top = expandTypeAlias(dc, want);
      if (top?.kind === "TypeResult") {
        effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [...((e as { coerce?: readonly Coercion[] }).coerce ?? []), { kind: "ResultLift", to: top }]; });
      }
    };
    if (wantE1?.kind === "TypeTuple" && e.kind === "TupleExpr" && e.items.length === wantE1.items.length) {
      for (const [i, it] of e.items.entries()) leafCompat(wantE1.items[i]!, it, env, where);
      liftResult();
      return;
    }
    if (wantE1?.kind === "TypeArray" && e.kind === "ArrayLitExpr") {
      // S5b0：长度按编译期常量求值后比较（`[0x3]T`、`[N]T` 与 `[3]T` 同规，core/01 §1.4 第 2 条）
      const wantLen = lenValOf(dc, wantE1);
      if (wantLen !== null && BigInt(e.items.length) !== wantLen) {
        diag(dc, E0345, `${where}：\`[${e.items.length}]${showType(dc, wantE1.elem)}\` 不能进入 \`${showType(dc, wantE1)}\` 位置（元素个数不符）`, e.span);
        return;
      }
      for (const it of e.items) leafCompat(wantE1.elem, it, env, where);
      liftResult();
      return;
    }
    // R8：泛型枚举的单元变体同样按期望类型定型——`O.N` 在 `O<i32>`/`O<T>` 位取属主实参（§10.7 第 2 项同规）
    if (e.kind === "FieldExpr" && hostNameOf(dc, e.target) !== null) {
      const vi = dc.in.idx.variants.get(`${hostNameOf(dc, e.target)}.${e.name}`);
      const vTps = vi !== undefined && vi.owner.kind === "EnumDecl" ? vi.owner.typeParams : [];
      if (vi !== undefined && vTps.length > 0 && vi.variant.tuplePayload === null && vi.variant.recordPayload === null) {
        const ownerPat: TypeExpr = {
          kind: "TypeName", path: [vi.ownerName],
          segArgs: [vTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))],
          span: e.span,
        };
        const resolved = instantiateSig(dc, e.span, `${vi.ownerName}.${e.name}`, vTps, undefined, [], [], ownerPat, okWant(dc, want));
        act = { kind: "TypeName", path: [vi.ownerName], segArgs: [[...resolved]], span: e.span };
      }
    }
    // §10.7 第 2 项（R5-B5）：调用表达式按期望类型定型——`O.S(1)` 在 `O<u8>` 位实例化为 `O<u8>`，不再靠裸头回填
    if (e.kind === "CallExpr") {
      const sigE = sigOf(dc, e, env, okWant(dc, want));
      if (sigE?.ret !== null && sigE?.ret !== undefined) {
        act = expandTypeAlias(dc, sigE.ret) ?? act;
        // R6-C：期望优先推导下实参仍须按实例化形参校验——`if p.m(n)`（T:=bool）不许 `n: i64` 静默进 T 位；
        // 绑定位 checkRules 的「第 N 个实参」检查在条件位不跑，此处补齐（同 span 诊断经去重不级联）
        for (const [i, a] of e.args.entries()) {
          const p = sigE.params[i];
          if (p !== null && p !== undefined && iterCallInfo(dc, a.value, env) === null) {
            const nh = nullArgTypeParamHint(dc, e, a, i, p, env);
            if (nh !== null) {
              diag(dc, E0345, `${where} 的第 ${i + 1} 个实参：${nh}`, a.value.span, NULL_ARG_FIX);
              continue;
            }
            leafCompat(p, a.value, env, `${where} 的第 ${i + 1} 个实参`);
          }
        }
      }
    }
    // S2.1b-3：推不出默认拒绝（E0348）；外部成员归 external、门禁内归 gated、有真实错误诊断归 reported
    if (act === null) {
      // S2.1b-3 复验 B6：被调者可证为非函数（已知名义/切片/数组/元组/可空）→ 类型错误 E0345，不是能力缺口
      if (e.kind === "CallExpr") {
        const ct =
          e.callee.kind === "IdentExpr"
            ? (env.get(e.callee.name) ?? null)
            : e.callee.kind === "FieldExpr"
              ? memberTyOf(dc, synth(dc, e.callee.target, env), e.callee.name)
              : synth(dc, e.callee, env);
        const ctE = expandTypeAlias(dc, ct);
        if (ctE !== null && ctE !== undefined) {
          const callable =
            ctE.kind === "TypeFn" || ctE.kind === "TypeDyn" ||
            (ctE.kind === "TypeRef" && ctE.inner.kind === "TypeFn") ||
            (ctE.kind === "TypeName" &&
              (nomName(ctE) === "<opaque>" || !knownName(dc, nomName(ctE)) || dc.state.ctx.typeParams.has(nomName(ctE))));
          if (!callable) {
            const parenHint = (e.typeArgs?.length ?? 0) > 0
              ? `；若本意是两个比较，给任一个比较加括号：\`t((a < b), c > (d))\``
              : "";
            diag(dc, E0345, `${where}：\`${showType(dc, ctE)}\` 值不可调用${parenHint}`, e.callee.span);
            return;
          }
        }
        // P-23：iter fn 调用作被调宿主——E0349 已报，整链不再级联 E0348
        if (e.callee.kind === "FieldExpr" && iterCallInfo(dc, e.callee.target, env) !== null) return;
      }
      reportUnprovable(dc, want, e, env, where);
      return;
    }
    // R4-B1：枚举构造对期望类型——裸 `O`（`O.N`、未推出实参的构造）在 `O<i64>` 位按 `O<i64>` 定型
    const wantE = okWant(dc, want); // D106：枚举构造按 `T ! E` 的 `T` 补属主实参，错误通道的提升由下面的 compatCo(want, …) 记
    if (act.kind === "TypeName" && wantE?.kind === "TypeName"
      && nomName(act) === nomName(wantE) && wantE.segArgs.some((s) => s.length > 0)) {
      if (dc.in.idx.enums.has(nomName(act)) && act.segArgs.every((s) => s.length === 0)) {
        act = wantE;
      } else if (
        e.kind === "ConstructExpr" && e.head.kind === "RecordHead" &&
        e.head.type.segArgs.every((s) => s.length === 0)
      ) {
        // R4-B2：构造头实参推导优先期望类型——裸头 `B { v: 1 }`/`O.S { … }` 进实例化位按期望实参定型
        // （字段初值另经 checkRules 按 want 代换验证；头显式写出的实参不覆盖）
        const hp = e.head.type;
        const hvp = variantPathOf(hp);
        const headOwner = hvp.owner ?? nomName(hp);
        const declOk = hvp.owner !== null ? variantOf(dc, hp) !== null : dc.in.idx.structs.has(nomName(hp));
        if (headOwner === nomName(wantE) && declOk) act = wantE;
      }
    }
    // S2.1b-4 第 2 步（台账 D44）：占位（OPAQUE）在进入兼容判定之前按期望类型实例化完——`Vec.new()` 进 `Vec<Elem>` 位就是
    // `Vec<Elem>`，不带着占位走到 `typeSame`；期望类型本身也含占位的（`nv(Vec.new())`）留到下面的 `reportUnprovable`
    const actInst = tyHasOpaque(act) && !tyHasOpaque(want) ? fillOpaque(dc, act, want) : act;
    // 实例化后仍含占位（期望类型也定不下，如 `nv(Vec.new())`、`Vec.new()` 进 `[]Elem` 位）：占位名不再走到 `compat` / `typeSame`。
    // 先按“占位处留空的类型头”判外形：外形已不兼容仍报 E0345（`val s: i64 = Vec.new()`）；外形兼容、只差占位未定，
    // 类型推不出一律拒绝（core/01 §1.4 第 5 条）
    if (tyHasOpaque(actInst)) {
      const bare = stripOpaque(actInst);
      if (bare !== null && compatCo(dc, want, bare) === null) diag(dc, E0345, `${where}：\`${showType(dc, actInst)}\` 不能进入 \`${showType(dc, want)}\` 位置`, e.span);
      else reportUnprovable(dc, want, e, env, where);
      return;
    }
    // S5b1-9：擦除校验（E0203、E0512、E0515）在叶子上做
    checkErasureLeaf(dc, want, e, actInst);
    // S5b1-7：叶子的兼容判定与转换链是同一次判定（compatCo，台账 T6）
    if (!noteCompat(dc, compatCo(dc, want, actInst), e, want, act, where)) return;
    // S5e（覆盖不变式）：按期望类型才定得下的叶子（`val w: W<i32> = W.mk()` 的多候选关联函数等），`synth` 自下而上推不出，
    // 兼容判定用的 `act` 就是它的类型
    effect(() => { if (e.ty === undefined && !tyHasOpaque(act)) (e as { ty?: TypeExpr }).ty = normalizeTy(dc, act) ?? act; });
    // S5e（台账 D37）：期望类型下传到泛型构造的类型实参，叶子的 `ty` 不含 OPAQUE（占位在上面已实例化完，此处 `actInst` 不含 OPAQUE）
    if (tyHasOpaque(act)) commitTy(dc, e, actInst);
  }

  const BIN_ARITH: ReadonlySet<string> = new Set(["+", "-", "*", "/", "%", "&", "|", "^", "==", "!=", "<", "<=", ">", ">="]);
  function checkBinaryCompat(
    e: Extract<Expr, { kind: "BinaryExpr" }>,
    lt: TypeExpr | null,
    rt: TypeExpr | null,
    env: ReadonlyMap<string, TypeExpr>,
  ): void {
    // `&&` / `||` 的操作数是条件位，在 checkRules 里经 check（去向 bool）判，这里不再重复
    if (e.op === "&&" || e.op === "||") return;
    if (!BIN_ARITH.has(e.op)) return;
    // S2.1b-3 复验 B6：算术/位/比较运算的操作数不能是 bool/string/char/null 字面量（int/float 字面量随上下文定向，放行）；
    // `==`/`!=` 是结构相等位（字符串/布尔等合法），等值两侧是否相容由下方公共拓宽判定负责
    // S5e（台账 D14 补丁退役，S5b1-10 原为 `+` 的字符串字面量特判）：字面量操作数按对方操作数的类型定型——公共类型
    // （P-25 VC-5 第 1 类：“`literal` 与 `String` 的公共类型为 `String`”）。能定型为对方类型、且该类型支持本运算
    // （数值的算术 / 位 / 比较、`bool` 的 `& | ^`、`String` 的 `+` 内建拼接，next/00 运算符表）就不是坏操作数
    const opSupportedBy = (t: TypeExpr): boolean => {
      if (t.kind !== "TypeName") return false;
      const nm = nomName(t);
      return NUMERIC_WANTS.has(nm) || (nm === "bool" && (e.op === "&" || e.op === "|" || e.op === "^")) || (nm === "String" && e.op === "+");
    };
    const typedByOther = (x: Expr): boolean => {
      if (x.kind !== "LiteralExpr") return false;
      const o = expandTypeAlias(dc, x === e.left ? rt : lt);
      return o !== null && o !== undefined && opSupportedBy(o) && literalCompat(dc, o, x.litKind);
    };
    const badLitOperand = (x: Expr): TypeExpr | null => {
      if (e.op === "==" || e.op === "!=") return null;
      if (!literalOnly(x)) return null;
      if (typedByOther(x)) return null;
      if (x.kind === "NullExpr") return { kind: "TypeName", path: ["null"], segArgs: [[]], span: x.span } as TypeName;
      const nt = literalNaturalType(dc, x);
      if (nt === null) return null;
      // 复验：容器字面量（数组/元组）与 bool/str/char 都不是数值操作数
      if (nt.kind !== "TypeName") return nt;
      const nm = nomName(nt);
      if (NUMERIC_WANTS.has(nm)) return null;
      if (nm === "bool" && (e.op === "&" || e.op === "|" || e.op === "^")) return null;
      return nt;
    };
    const bad = badLitOperand(e.left) ?? badLitOperand(e.right);
    if (bad !== null) {
      diag(dc, E0345, `\`${e.op}\` 的操作数须为数值类型，实得 \`${showType(dc, bad)}\``, e.span);
      return;
    }
    // 复验：字面量侧 synth 推不出时用自然型补位（`s & 3`、`1 + true` 不能再静默）
    const ltF = lt ?? (literalOnly(e.left) ? literalNaturalType(dc, e.left) : null);
    const rtF = rt ?? (literalOnly(e.right) ? literalNaturalType(dc, e.right) : null);
    // 二次复验 R-B3/R-B4：两侧操作数都须可证——`v.foo + n`、`if c { } else { 1 }` 不能取已知一侧放行
    if (ltF === null) assertProvableOperand(dc, e.left, env, `\`${e.op}\` 左操作数`);
    if (rtF === null) assertProvableOperand(dc, e.right, env, `\`${e.op}\` 右操作数`);
    if (ltF === null || rtF === null) return;
    // R5-B7（P-22 §4 第 12 项收窄）：fn 值不是可运算/可比较操作数——函数名参与算术或比较一律拒（基线 illtyped `fn cmp int`）
    if (ltF.kind === "TypeFn" || rtF.kind === "TypeFn") {
      const fnSide = ltF.kind === "TypeFn" ? ltF : rtF;
      diag(dc, E0345, `\`${e.op}\` 的操作数不能是函数值（实得 \`${showType(dc, fnSide)}\`）`, e.span);
      return;
    }
    // 用户算符已在调用本函数之前由 opCallOf 分流（设计卡 §3.5），这里只判内建算符
    if (ltF.kind === "TypeName" && dc.state.ctx.typeParams.has(nomName(ltF))) return; // T 的算符按 bound 签名（E0339 路径）
    // TEMP(D172)：算术 / 位算符的右操作数是内建非数值类型或类型构造器（`i64 + i64?`、`i64 + dyn Tr`）：`compat` 会把 `i64` 拓宽进 `i64?` 放行，算符不接受。
    // 左操作数已被 E0339 拦下的（`Vec + Vec`）不叠报
    const rtFx = expandTypeAlias(dc, rtF) ?? rtF;
    if (BINARY_ARITH_BIT_OPS.has(e.op) && !builtinLacksBinaryOp(expandTypeAlias(dc, ltF) ?? ltF, e.op) && builtinLacksBinaryOp(rtFx, e.op) && rtFx.kind !== "TypeName") {
      diag(dc, E0345, `\`${e.op}\` 的右操作数须为数值类型，实得 \`${showType(dc, rtFx)}\``, e.span);
      return;
    }
    if (compat(dc, ltF, rtF) || compat(dc, rtF, ltF)) return;
    // 复验：标量字面量侧按对方类型定向——`u64 == 0` 的字面量自然型是 i64 但能定向到 u64，不按自然型判
    const litFits = (x: Expr, other: TypeExpr, d = 0): boolean => {
      if (d > 24) return false;
      if (x.kind === "LiteralExpr") return literalCompat(dc, other, x.litKind);
      if (x.kind === "NullExpr") return literalCompat(dc, other, "null");
      if (x.kind === "UnaryExpr") return litFits(x.operand, other, d + 1);
      if (x.kind === "BinaryExpr") return litFits(x.left, other, d + 1) && litFits(x.right, other, d + 1);
      if (x.kind === "CastExpr") return litFits(x.target, other, d + 1);
      return false; // 容器字面量等非标量叶子不定向
    };
    if (literalOnly(e.left) && scalarLiteralOnly(e.left) && litFits(e.left, rtF)) return;
    if (literalOnly(e.right) && scalarLiteralOnly(e.right) && litFits(e.right, ltF)) return;
    diag(dc, E0345, `\`${e.op}\` 两侧类型 \`${showType(dc, ltF)}\` 与 \`${showType(dc, rtF)}\` 没有公共无损拓宽类型`, e.span);
  }

  /** S2.1b-3 复验 B2 + 二次复验 R-M1：下标位置的统一检查——P-22 §4 裁定 3 选 A（2026-11-03 补充裁定）：按兼容位判定，值须兼容 `isize`（64 位放行 i64、i8–i32；无符号整型写 `.as<isize>()`）；字面量按 isize 定向 */
  function checkIndexExpr(ix: Expr, env: Map<string, TypeExpr>): void {
    // S5b1-5（第 12 类值位置）：分支形下标走 check——壳下推 compat + checkRules（S5b2：经通用壳拆解判定，含 `??`）
    if (shellOf(ix) !== null) {
      check(ix, ISIZE, env, "下标表达式");
      return;
    }
    checkRules(ix, ISIZE, env);
    const ixU = ix;
    // `a[x..y]` 字面区间：逐端点判兼容 isize；纯字面量端点已由 checkRules 定向到 isize，不重复判
    if (ixU.kind === "BinaryExpr" && (ixU.op === ".." || ixU.op === "..=")) {
      for (const ep of [ixU.left, ixU.right]) {
        if (literalOnly(ep)) continue;
        const et = expandTypeAlias(dc, synth(dc, ep, env));
        if (et === null || et === undefined) { reportUnprovable(dc, ISIZE, ep, env, "区间下标端点"); continue; }
        const cs = compatCo(dc, ISIZE, et);
        if (cs === null) {
          diag(dc, E0345, `区间下标端点：\`${showType(dc, et)}\` 不能作为下标端点（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ep.span);
        } else reportHeapUnbox(dc, cs, ep, ISIZE, et, "区间下标端点");
      }
      return;
    }
    if (literalValued(ixU)) {
      // 全字面量式：checkRules 定向为权威，但结果形须兼容 isize（`a[true && true]` → bool 拒——二次复验 R-B3）
      const nt = literalNaturalType(dc, ixU);
      if (nt !== null && nt.kind === "TypeName" && (nomName(nt) === "Range" || nomName(nt) === "RangeInclusive")) return;
      if (nt !== null && !compat(dc, ISIZE, nt)) {
        diag(dc, E0345, `下标表达式：\`${showType(dc, nt)}\` 不能作为下标（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ix.span);
      }
      return;
    }
    const ixTy = expandTypeAlias(dc, synth(dc, ix, env));
    // 二次复验 R-B3：下标推不出不能静默，走归因/E0348 收口
    if (ixTy === null || ixTy === undefined) { reportUnprovable(dc, ISIZE, ix, env, "下标表达式"); return; }
    if (ixTy.kind === "TypeName" && (nomName(ixTy) === "Range" || nomName(ixTy) === "RangeInclusive")) {
      const ep0 = ixTy.segArgs[ixTy.segArgs.length - 1]?.[0];
      const ep = ep0 !== undefined ? expandTypeAlias(dc, ep0) : null;
      if (ep !== null && ep !== undefined && !compat(dc, ISIZE, ep)) {
        diag(dc, E0345, `区间下标端点：\`${showType(dc, ep)}\` 不能作为下标端点（须兼容 \`isize\`）`, ix.span);
      }
      return;
    }
    // 下标是 `isize` 位置的值：`heap T` 下标与其他值位置同判（E0216，台账 D101；用户 `[]` 算符的下标走 check，同一规则）
    const ics = compatCo(dc, ISIZE, ixTy);
    if (ics === null) {
      diag(dc, E0345, `下标表达式：\`${showType(dc, ixTy)}\` 不能作为下标（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ix.span);
    } else {
      reportHeapUnbox(dc, ics, ix, ISIZE, ixTy, "下标表达式");
      if (ics.some((c) => c.kind === "HeapUnbox")) effect(() => { (ix as { coerce?: readonly Coercion[] }).coerce = ics; });
    }
  }
  /**
   * 逐点规则检查的入口，本体是 `checkRulesAt`。调用 / 下标 / 可选链节点一定是值（不会是被调者或模块路径宿主），所以不论从哪里
   * 进来都在这里补覆盖；标识符和字段访问可能是静态被调者或模块路径的前缀，只在 `check`（值位的唯一入口）补。
   */
  function checkRules(e: Expr, expected0: TypeExpr | null, env: Map<string, TypeExpr>): void {
    inSettleExtent(dc, () => {
      settleOptChains(dc, e, env); // D96：规则检查入口（表达式语句等不经 check 的位置从这里进）
      checkRulesAt(e, expected0, env);
      if (e.kind === "CallExpr" || e.kind === "IndexExpr" || e.kind === "OptChainExpr") fillExtOpaque(dc, e, env);
    });
  }
  /**
   * 调用实参的唯一判定处（用户算符调用统一判定设计卡 §3.9）：每个实参按形参类型走 `check`。
   * `CallExpr` 传调用节点（`null` 进类型形参位的提示需要它）；用户算符的实参位（二元右操作数、`[]` 下标、`[]=` 下标与值、`op=` 右值）
   * 传 `call === null` 与各自的标签。`params === null`：签名不可见，实参按 OPAQUE 判（不报 E0312）。
   */
  function checkArgs(
    call: Extract<Expr, { kind: "CallExpr" }> | null,
    params: readonly (TypeExpr | null)[] | null,
    values: readonly Expr[],
    env: Map<string, TypeExpr>,
    labelOf: (i: number) => string = (i) => `第 ${i + 1} 个实参`,
  ): void {
    for (const [i, value] of values.entries()) {
      const want = params === null ? OPAQUE : params[i] ?? OPAQUE;
      // P-23：实参为 iter fn 调用时 E0349 已报——跳过相容级联
      // S5b1-5（第 5 类值位置）：实参走 check——iter 闸与 OPAQUE 自退同旧
      const nh = call !== null ? nullArgTypeParamHint(dc, call, call.args[i]!, i, want, env) : null;
      if (nh !== null) {
        // 台账 D122：同码 E0345，文案与修复建议指向显式类型实参；实参仍走一次不带期望的 check 以便定型
        diag(dc, E0345, `第 ${i + 1} 个实参：${nh}`, value.span, NULL_ARG_FIX);
        check(value, OPAQUE, env, labelOf(i));
        continue;
      }
      check(value, want, env, labelOf(i));
    }
  }

  function checkRulesAt(e: Expr, expected0: TypeExpr | null, env: Map<string, TypeExpr>): void {
    // S5b3-1：值进 `T ! E` 去向时按 `T` 定型（ResultLift 记在叶子的 coerce 上）
    const expected = okWant(dc, expected0);
    // S5b3-2：控制流壳经 shellOf 统一处理（规则一侧）：头部（条件、被匹配值、成功侧）按各自的去向，各臂按期望类型
    {
      const sh = shellOf(e);
      if (sh !== null) { checkShellRules(e, sh, expected, env); return; }
    }
    switch (e.kind) {
      case "TypeQueryExpr": {
        const tpNames = new Set(dc.state.ctx.typeParams.keys());
        const isBareTp =
          e.targetType.kind === "TypeName" &&
          e.targetType.path.length === 1 &&
          (e.targetType.segArgs[0]?.length ?? 0) === 0 &&
          tpNames.has(e.targetType.path[0]);
        if (e.op === "sizeof" || e.op === "alignof") {
          // 查询范围内名字解析已经报过错（目标里有未声明的名字，E0347，台账 D63）就不再级联“无静态布局”：
          // 与其他位置同一条规则 `errReportedAt`（含 resolver 的诊断），不按具体名字或形状特判（台账 T4-m1）
          if (!isBareTp && evalLayout(e.targetType, dc.in.idx.typeQueryContext, tpNames) === null && !errReportedAt(dc, e.span)) {
            diag(dc, 
              E0340,
              `\`${e.op}<${typeHeadName(e.targetType)}>()\` 的目标类型无编译期静态定长布局（禁止 void/never/dyn 或含泛型形参的复合类型）`,
              e.span,
            );
          }
          return;
        }
        // typeid<T>()
        if (isBareTp) return;
        const sc = scalarOf(e.targetType);
        if (
          sc === "void" ||
          sc === "never" ||
          isViewType(dc.in.predIx, e.targetType) === "yes" ||
          containsBrand(e.targetType, dc.in.idx.typeQueryContext) ||
          containsTypeParam(e.targetType, tpNames)
        ) {
          diag(dc, 
            E0340,
            `\`typeid<${typeHeadName(e.targetType)}>()\` 禁止作用于视图类型、含 ~brand 的类型、void/never 或含泛型形参的复合类型`,
            e.span,
          );
          return;
        }
        const { pkgModKey, canonicalKey } = canonicalTypeParts(e.targetType, dc.in.idx.typeQueryContext);
        effect(() => dc.ledger.typeIdEntries.push({ pkgModKey, canonicalKey, span: e.span }));
        return;
      }
      case "LiteralExpr": {
        commitTy(dc, e, literalTyOf(dc, e, expected, e.span));
        if (e.litKind !== "int" && e.litKind !== "float") {
          // S2.1b-3 复验 B6：非数值字面量也须合位置族（箭头体 / 参数位等 assertCompat 不到的落点）；
          // 与 assertCompat 已报同 span 的不重复报
          if (
            expected !== null &&
            !literalCompat(dc, expected, e.litKind) &&
            !dc.ledger.out.some(
              (d) =>
                !d.code.startsWith("W") &&
                d.span.file === e.span.file &&
                d.span.startLine === e.span.startLine &&
                d.span.startCol === e.span.startCol &&
                d.span.endLine === e.span.endLine &&
                d.span.endCol === e.span.endCol,
            )
          ) {
            diag(dc, E0345, `\`${e.litKind === "bool" ? "bool" : e.litKind === "string" ? "str" : e.litKind} 字面量\` 不能进入 \`${showType(dc, expected)}\` 位置`, e.span);
          }
          return;
        }
        if (expected === null) { diag(dc, E0312, `字面量 \`${e.value}\` 没有任何类型约束`, e.span); return; }
        litRangeCheck(dc, e, expected);
        return;
      }
      case "NullExpr": {
        commitTy(dc, e, nameTy("null", e.span));
        // S2.1b-3 复验 B6：null 只进可空位——assertCompat 覆盖不到的落点（箭头体等）在此收口
        if (
          expected !== null &&
          !literalCompat(dc, expected, "null") &&
          !dc.ledger.out.some(
            (d) =>
              !d.code.startsWith("W") &&
              d.span.file === e.span.file &&
              d.span.startLine === e.span.startLine &&
              d.span.startCol === e.span.startCol &&
              d.span.endLine === e.span.endLine &&
              d.span.endCol === e.span.endCol,
          )
        ) {
          diag(dc, E0345, `\`null\` 不能进入 \`${showType(dc, expected)}\` 位置`, e.span);
        }
        return;
      }
      case "UnaryExpr": {
        // 负号直接作用于整数字面量才按负数定型；`-(128)` 的操作数加了括号，按正数 128 判越界（S4 设计 §2 表第 4 处，core/01 §1.1）
        if (e.op === "-" && e.operand.kind === "LiteralExpr" && !e.operand.grouped && e.operand.litKind === "int") {
          {
            const lt = literalTyOf(dc, e.operand, expected, e.span);
            commitTy(dc, e.operand, lt);
            commitTy(dc, e, lt);
          }
          if (expected === null) { diag(dc, E0312, `字面量 \`-${e.operand.value}\` 没有任何类型约束`, e.span); return; }
          negLitRangeCheck(dc, e, e.operand.value, expected);
          return;
        }
        if (e.op === "*") {
          // P-28（core/02 §2.3、§3.5）：显式顶层解引用。操作数先按位置求值（不加期望类型，也不触发 heap → T 的隐式脱壳判定），再由 derefOf 一处判可解引用性；
          // 节点的 ty 取内层 T，叶子上的兼容判定按 T 比较
          const ot = synth(dc, e.operand, env);
          checkRules(e.operand, null, env);
          // `*own p` 解析为 `*(own p)`：`own p` 是消费右值而不是位置，拆盒写 `own *p`（提案 §3.1）
          if (e.operand.kind === "OwnExpr") {
            diag(dc, E0211, "`*own p` 的操作数 `own p` 是消费右值，不是位置；拆盒写 `own *p`", e.span);
            return;
          }
          if (ot === null) {
            if (!literalOnly(e.operand)) reportUnprovable(dc, null, e.operand, env, "`*` 操作数");
            return;
          }
          const dr = derefOf(dc, ot, e.span, true);
          effect(() => { if (e.ty === undefined && dr !== null) (e as { ty?: TypeExpr }).ty = dr.inner; });
          return;
        }
        if (e.op === "!") {
          // 台账 D183（core/01 §1.4 第 1 条：`&&` / `||` / `!` 操作数须为 bool）：与 `&&` / `||` 同一条条件位判定（`check(…, BOOL)`）；
          // `!` 不在 @operator 白名单（声明处 E0112），没有用户算符分支
          check(e.operand, BOOL, env, "`!` 操作数");
          commitTy(dc, e, BOOL);
          return;
        }
        const ot = valueOperand(dc, e.operand, synth(dc, e.operand, env), `运算符 \`${e.op}\` 操作数`);
        // 设计卡 §3.5（M2）：一元 `-` / `~` 的报码与 synth 共用 unaryOp（同一次 opCallOf 分类），按展开别名后的接收者判
        const ures = ot !== null && (e.op === "-" || e.op === "~") ? unaryOp(dc, ot, e.op, e.span) : null;
        if (ures !== null && ures.err !== null) diag(dc, E0339, ures.err, e.span);
        checkRules(e.operand, expected, env);
        // S5e（覆盖不变式）：`-x`、`~x` 命中用户算符时取其返回类型，内建时与操作数同型（`-0.0` 等浮点字面量取反）；
        // 失败关闭（已报 E0339）时不回填（提交阶段，没写过才写）
        effect(() => {
          if (e.ty !== undefined) return;
          const t = ures === null ? e.operand.ty
            : ures.res.k === "user" ? (ures.ty ?? undefined)
            : ures.res.k === "missing" ? undefined
            : e.operand.ty;
          if (t !== undefined) (e as { ty?: TypeExpr }).ty = t;
        });
        return;
      }
      case "OwnExpr":
        checkRules(e.inner, expected, env);
        // S5e（覆盖不变式）：`own x` 不改变类型，节点的 `ty` 取内层的（提交阶段）
        effect(() => { const t = e.inner.ty; if (t !== undefined) (e as { ty?: TypeExpr }).ty = t; });
        return;
      case "IsTestExpr":
        commitTy(dc, e, BOOL);
        checkRules(e.target, null, env);
        {
          // 二次复验 R-B3：is 测试对象须可证（`v.foo is some(x)` 不能绑 OPAQUE 蒙混）；形态不符判 E0345
          const tt = synth(dc, e.target, env);
          checkPattern(dc, e.pattern, tt);
          if (tt === null && !literalOnly(e.target)) reportUnprovable(dc, null, e.target, env, "is 测试对象");
          checkPatternShape(dc, e.pattern, tt ?? OPAQUE);
        }
        return;
      case "BinaryExpr": {
        if (e.op === ".." || e.op === "..=") {
          const elemExpected = expected !== null && expected.kind === "TypeName" && (nomName(expected) === "Range" || nomName(expected) === "RangeInclusive")
            ? (expected.segArgs[expected.segArgs.length - 1]?.[0] ?? null)
            : expected;
          const epWant = synth(dc, e.left, env) ?? synth(dc, e.right, env) ?? elemExpected;
          checkRules(e.left, epWant, env);
          checkRules(e.right, epWant, env);
          if (epWant !== null && !satisfiesOrd(dc, epWant, dc.state.ctx.typeParams)) {
            diag(dc, E0515, `区间端点类型 \`${typeHeadName(epWant)}\` 不满足 \`Ord\` 约束`, e.span);
          } else if (
            epWant === null &&
            ((e.left.kind === "LiteralExpr" && e.left.litKind === "float") ||
              (e.right.kind === "LiteralExpr" && e.right.litKind === "float"))
          ) {
            diag(dc, E0515, `浮点类型不满足 \`Ord\` 约束，不能构造区间`, e.span);
          }
          return;
        }
        if (e.op === "&&" || e.op === "||") {
          // S1.6 B2：`p != null && g(p)` 右侧处于窄化区域
          // S5b1-5、S5e（第 11 类值位置）：`&&` / `||` 的操作数是条件位，去向 bool
          check(e.left, BOOL, env, `\`${e.op}\` 左操作数`);
          const renv = new Map(env);
          if (e.op === "&&") bindCond(dc, e.left, renv);
          check(e.right, BOOL, renv, `\`${e.op}\` 右操作数`);
          commitTy(dc, e, BOOL);
          return;
        }
        const lt0 = synth(dc, e.left, env);
        const rt0 = synth(dc, e.right, env);
        const lt = valueOperand(dc, e.left, lt0, `运算符 \`${e.op}\` 左操作数`);
        // 设计卡 §3.3 / §3.5：用户算符经唯一入口 opCallOf，**先于**一切内建拦截（切片拼接、公共类型判定、TEMP(D169 / D172)、比较判定）——关闭 D179
        const opr = opCallOf(dc, lt, e.op, 2, e.span);
        const rt = valueOperand(dc, e.right, rt0, `运算符 \`${e.op}\` 右操作数`, opr.k === "user" ? (opr.params[0] ?? null) : null);
        if (opr.k === "user") {
          checkRules(e.left, lt === null ? null : (expandTypeAlias(dc, lt) ?? lt), env);
          // 台账 D175：右操作数是算符调用的实参位（core/01 §1.4 第 1 条），按形参类型走与普通实参、复合赋值 `op=` 右值同一条兼容判定（`check`）；
          // 台账 D177：不再进公共类型判定。命中用户算符的 BinaryExpr 不写 `inst.binop`（防线 8）
          checkArgs(null, opr.params, [e.right], env, () => "算符右操作数");
          return;
        }
        if (opr.k === "declBad") {
          // 提供者签名形态非法，声明处已报 E0112，调用点不叠报
          checkRules(e.left, null, env);
          checkRules(e.right, null, env);
          return;
        }
        checkBinaryCompat(e, lt, rt, env);
        if (e.op === "+" && (lt?.kind === "TypeSlice" || rt?.kind === "TypeSlice")) {
          diag(dc, E0339, `切片类型 \`[]T\` 不支持 \`+\` 拼接运算符`, e.span);
          checkRules(e.left, null, env);
          checkRules(e.right, null, env);
          return;
        }
        // 台账 D144（next/01 §1.2 第 1、2 条；退役 T9 / T10）：比较运算符 `==` / `!=` / `<` / `<=` / `>` / `>=` 的可用性统一判
        // `satisfiesTrait(操作数类型, "Eq" / "Ord")`，与泛型约束 `<K: Eq>` / `<K: Ord>` 同一处规则：具名类型、数组 / 切片 / 元组（按元素递归）、
        // 可空 `T?`（`Eq` 按内层、`Ord` 一律不满足，台账 D142）都走它。规范明文的例外只有浮点**标量**（`f32` / `f64` 表达式层支持 IEEE 754 比较，
        // next/01 §1.2 第 2 条“浮点数”一行），所以 `f64 < f64` 照常接受，`[2]f64 == [2]f64` 与含 `f64` 字段的结构体判等一样被拒。
        // `x == null` 的一侧是 NullExpr，不进这里（core/01 §6 第 3a 条）；用户 `@operator("==")`、类型集约束形参的逐候选判定（`allCandsSupportBinOp`）、
        // 弱柄 / 主柄的 `Eq` 各有自己的路径，保持不变
        const ltx = lt === null ? null : (expandTypeAlias(dc, lt) ?? lt);
        const rtx = rt === null ? null : (expandTypeAlias(dc, rt) ?? rt);
        const cmpNeed: "Eq" | "Ord" | null = e.op === "==" || e.op === "!=" ? "Eq" : e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=" ? "Ord" : null;
        const cmpOperands = cmpNeed !== null && e.left.kind !== "NullExpr" && e.right.kind !== "NullExpr";
        const ltName = ltx?.kind === "TypeName" ? nomName(ltx) : null;
        let leftBad = false; // 左操作数已报 E0339：右操作数（移位的整数要求）不再叠报
        if (ltx?.kind === "TypeName") {
          const tname = ltName!;
          // 失败关闭（防线 1、5）：用户名义类型无匹配提供者、类型形参的约束与候选集都不支持，由 opCallOf 判为 missing
          if (opr.k === "missing") {
            diag(dc, E0339, missingOpMsg(dc, opr, e.op, `类型 \`${tname}\` 未实现二元运算符 \`@operator("${e.op}")\``), e.span);
            leftBad = true;
          }
        }
        // TEMP(D169 / D172)：内建非数值类型与类型构造器（`[N]T`、元组、`T?`、`handle T`、`borrow T` 等）做左操作数；用户 `@operator` 已在上面返回
        if (!leftBad && BINARY_ARITH_BIT_OPS.has(e.op) && ltx !== null && builtinLacksBinaryOp(ltx, e.op)) {
          diag(dc, E0339, `类型 \`${showType(dc, ltx)}\` 不支持内建二元运算符 \`${e.op}\`（只对数值标量、\`bool\` 的 \`& | ^\`、\`String + String\` 和用户 \`@operator\` 开放，next/01 §1.2 第 1 条第三类）${ltx.kind === "TypeRef" && (ltx.ctor === "borrow" || ltx.ctor === "heap") ? `；内层类型有该算符时显式解引用，写 \`*a ${e.op} *b\`（P-28）` : ""}`, e.span);
          leftBad = true;
        }
        if (cmpOperands) {
          // 具名左操作数先判；左侧满足或不是具名类型时再判右侧的组合类型（右侧是具名类型的写法历来不单独判，类型不符归 E0345）
          const typeSetOk = (t: TypeExpr): boolean => {
            if (t.kind !== "TypeName") return false;
            const cs = dc.state.ctx.typeParams.has(nomName(t)) ? dc.state.ctx.typeParamSets.get(nomName(t)) : undefined;
            return cs !== undefined && cs.size > 0 && [...cs.values()].every((c) => candOk(dc, c, e.op, 2, e.span));
          };
          const mentionsUnresolved = (t: TypeExpr): boolean =>
            (t.kind === "TypeName" && dc.state.ctx.typeParams.has(nomName(t)) && hasUnresolvedTraitBound(dc, nomName(t))) || typeChildren(t).some(mentionsUnresolved);
          const judge = (t: TypeExpr, named: boolean): boolean => {
            if (t.kind === "TypeName") {
              if (!named) return false;
              const tname = nomName(t);
              if (tname === "<opaque>" || tname === "Self" || typeSetOk(t)) return false;
              // 台账 D150：浮点标量显式例外——表达式层支持 IEEE 754 的 == / != / < / <= / > / >=（next/01 §1.2“浮点数”一行），虽然 f32 / f64 不满足 Eq / Ord
              if (FLOATS.has(tname)) return false;
              // 其余具名类型（含内建名义类型 Vec / SlotBuf / Range / String 等）一律走 satisfiesTrait；未解析约束的类型形参不判（Q4）
              if (dc.state.ctx.typeParams.has(tname) && hasUnresolvedTraitBound(dc, tname)) return false;
              if (satisfiesTrait(dc, t, cmpNeed!, dc.state.ctx.typeParams)) return false;
              diag(dc, 
                E0339,
                cmpNeed === "Eq"
                  ? `类型 \`${tname}\` 不满足 \`Eq\` 约束且未实现 \`impl Eq\` 或 \`@operator("==")\`${errorCmpHint(dc, e, tname)}`
                  : `类型 \`${tname}\` 未实现 \`impl Ord\`，不支持有序比较运算符 \`${e.op}\`${errorCmpHint(dc, e, tname)}`,
                e.span,
              );
              return true;
            }
            // D174（next/01 §2.1、P-07 附录 B.6，用户 2026-11-18 裁定）：栈 `dyn Trait` / `mut dyn Trait` 是借用胖指针，按指针 `==` 总则不提供比较（含有序比较）；
            // 两侧操作数同判（`named` 不限）。`heap dyn` / `gc dyn` 是 `TypeRef`，不在这里
            if (t.kind === "TypeDyn") {
              diag(dc, E0339, `类型 \`${showType(dc, t)}\` 是借用胖指针，不提供比较运算符 \`${e.op}\`（next/01 §2.1、P-07 附录 B.6 指针 \`==\` 总则）；改为比较方法返回值，例如 \`a.id() == b.id()\``, e.span);
              return true;
            }
            if (t.kind !== "TypeNullable" && t.kind !== "TypeArray" && t.kind !== "TypeSlice" && t.kind !== "TypeTuple") return false;
            if (mentionsUnresolved(t)) return false;
            if (satisfiesTrait(dc, t, cmpNeed!, dc.state.ctx.typeParams)) return false;
            const inner = t.kind === "TypeNullable" && t.inner.kind === "TypeName" ? nomName(t.inner) : "";
            const hint = inner !== "" ? errorCmpHint(dc, e, inner) : "";
            const why =
              t.kind === "TypeNullable" && cmpNeed === "Ord"
                ? `可空类型 \`${showType(dc, t)}\` 不满足 \`Ord\`，不支持有序比较运算符 \`${e.op}\`（next/01 §1.2 第 2 条，台账 D142：\`T?\` 一律不满足 \`Ord\`）；先判空（\`x != null\`、\`is some(v)\`）再比较内层值`
                : `类型 \`${showType(dc, t)}\` 不满足 \`${cmpNeed}\`${t.kind === "TypeNullable" ? "（可空类型按内层 `T` 判，next/01 §1.2 第 2 条）" : "（数组 / 切片 / 元组按元素递归判，next/01 §1.2 第 2 条；浮点只有标量例外）"}，不支持运算符 \`${e.op}\`${hint}`;
            diag(dc, E0339, why, e.span);
            return true;
          };
          // D174：左操作数是还没定型的字面量（`1 == c`）时 `ltx` 为 null，右操作数照样要判（此前整段跳过）
          if ((ltx === null || !judge(ltx, true)) && rtx !== null) judge(rtx, false);
        }
        // 台账 D168（P-28，next/01 §1.2 总则：存储 / 引用构造器类型的 == 只比较指针，比较内容要显式解引用）：guard `borrow T` / `borrow(mut) T` 不提供 == / < 等，
        // 内容比较写 `*g == *h`（`heap T` 的 == 走 valueOperand 的 E0216，修复建议同样指向 `*a == *b`）
        if (
          (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") &&
          e.left.kind !== "NullExpr" &&
          e.right.kind !== "NullExpr" &&
          lt0 !== null &&
          lt0.kind === "TypeRef" &&
          lt0.ctor === "borrow"
        ) {
          diag(dc, E0339, `guard \`${showType(dc, lt0)}\` 不提供比较运算符 \`${e.op}\`（指针 == 总则：存储 / 引用构造器类型只比较指针，比较内容要显式解引用）；内容比较写 \`*g ${e.op} *h\``, e.span);
        }
        if (
          (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") &&
          e.left.kind !== "NullExpr" &&
          e.right.kind !== "NullExpr" &&
          lt0 !== null &&
          lt0.kind === "TypeRef" &&
          (lt0.ctor === "handle" || lt0.ctor === "raw") &&
          // 弱柄 `handle T` 实现内建 C15 规范化 `Eq`（next/05 §1.2 第 8 条，P-20）：`==` / `!=` 合法；主柄不实现 Eq，`Ord` / `Hash` 一律禁
          !(lt0.ctor === "handle" && !lt0.params.includes("own") && (e.op === "==" || e.op === "!="))
        ) {
          diag(dc, E0339, `类型 \`${lt0.ctor}${lt0.params.includes("own") ? "(own)" : ""} ${typeHeadName(lt0.inner)}\` 不支持比较运算符 \`${e.op}\`${lt0.ctor === "handle" && lt0.params.includes("own") ? "（主柄不实现 Eq；与弱柄判等写 owner.weak() == w）" : ""}`, e.span);
        }
        if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%" || e.op === "&" || e.op === "|" || e.op === "^") {
          // core/01 §1.1 第 2 条：已定型操作数窄于数值期望类型时拓宽到期望类型（`small + 200` 进 i16）
          const peer = lt ?? rt;
          const numericScalar = (t: TypeExpr | null): boolean => {
            const n = t === null ? null : scalarOf(t);
            return n !== null && (n in INT_RANGES || FLOATS.has(n));
          };
          const operand0 = numericScalar(peer) && numericScalar(expected) && compat(dc, expected, peer) ? expected : peer ?? expected;
          // 一侧操作数的类型因已报的诊断（未声明名 E0347 等）定不出来时，字面量对侧不再报 E0312（级联，台账 D34）
          const operand = operand0 ?? (errReportedAt(dc, e.left.span) || errReportedAt(dc, e.right.span) ? OPAQUE : null);
          // B-α：运算定型宽记入注解——`a(i8) + 200` 在 i16 位按 i16 运算，gen 不再按操作数值标签猜宽
          const opScalar = scalarOf(operand);
          if (opScalar !== null) effect(() => { (e as { inst?: Inst }).inst = { ...e.inst, binop: opScalar }; });
          if (e.ty === undefined && opScalar !== null) commitTy(dc, e, operand); // S5b1-12：字面量算术按运算定型宽
          checkRules(e.left, operand, env);
          checkRules(e.right, operand, env);
          return;
        }
        if (e.op === "<<" || e.op === ">>") {
          // 二次复验 R-B3：移位两侧操作数同样须可证（`v.foo << 2` 不能静默）
          if (lt === null) assertProvableOperand(dc, e.left, env, `\`${e.op}\` 左操作数`);
          if (rt === null) assertProvableOperand(dc, e.right, env, `\`${e.op}\` 右操作数`);
          // TEMP(D172)：移位右操作数须为整数（core/01 第 39 行）；左操作数已报 E0339 时不叠报
          if (!leftBad && rt !== null) {
            const rtS = expandTypeAlias(dc, rt) ?? rt;
            const rtName = rtS.kind === "TypeName" ? nomName(rtS) : null;
            const tpCands = rtName !== null && dc.state.ctx.typeParams.has(rtName) ? candHeadsOpt(dc.state.ctx.typeParamSets.get(rtName)) : undefined;
            const intOperand =
              rtName !== null &&
              (rtName in INT_RANGES ||
                rtName === "<opaque>" ||
                rtName === "Self" ||
                (dc.state.ctx.typeParams.has(rtName) && (hasUnresolvedTraitBound(dc, rtName) || (tpCands !== undefined && tpCands.size > 0 && [...tpCands].every((c) => c in INT_RANGES)))));
            if (!intOperand) diag(dc, E0345, `移位运算符 \`${e.op}\` 的右操作数须为整数类型，实得 \`${showType(dc, rtS)}\`（core/01 §1.1）`, e.right.span);
          }
          const lhsWant = lt ?? expected;
          const rhsWant = rt ?? lhsWant;
          // B-α：移位结果宽随左操作数定型
          const lhsScalar = scalarOf(lhsWant);
          if (lhsScalar !== null) effect(() => { (e as { inst?: Inst }).inst = { ...e.inst, binop: lhsScalar }; });
          if (e.ty === undefined && lhsScalar !== null) commitTy(dc, e, lhsWant); // S5b1-12：移位结果随左操作数
          checkRules(e.left, lhsWant, env);
          checkRules(e.right, rhsWant, env);
          const sn = lhsWant !== null ? scalarOf(lhsWant) : null;
          if (sn !== null && sn in INT_RANGES) {
            const bw = BigInt((INT_BYTES[sn] ?? 8) * 8);
            let shiftVal: bigint | null = null;
            if (e.right.kind === "LiteralExpr" && e.right.litKind === "int") {
              shiftVal = intLitValue(e.right.value);
            } else if (
              // `1 << (-1)` 与 `1 << -1` 同样是负移位量（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）；`-(1)` 不是负号字面量（core/01 §1.1，保持）
              e.right.kind === "UnaryExpr" && e.right.op === "-" &&
              e.right.operand.kind === "LiteralExpr" && !e.right.operand.grouped && e.right.operand.litKind === "int"
            ) {
              const v0 = intLitValue(e.right.operand.value);
              if (v0 !== null) shiftVal = -v0;
            }
            if (shiftVal !== null && (shiftVal < 0n || shiftVal >= bw)) {
              diag(dc, E0313, `移位位数 \`${shiftVal}\` 超出 \`${sn}\` 位宽范围 [0, ${bw})`, e.right.span);
            }
          }
          return;
        }
        // 同上：一侧已报错，字面量对侧不再报 E0312（台账 D34）
        const operand = lt ?? rt ?? (errReportedAt(dc, e.left.span) || errReportedAt(dc, e.right.span) ? OPAQUE : null);
        // B-α：比较/其余运算同样按检查器定型宽记账（非标量 operand 记 null 不注解）
        const defScalar = scalarOf(operand);
        if (defScalar !== null) effect(() => { (e as { inst?: Inst }).inst = { ...e.inst, binop: defScalar }; });
        checkRules(e.left, operand, env);
        checkRules(e.right, operand, env);
        return;
      }
      case "CallExpr": {
        // next/00 §8.1：管道去糖后的调用与直接调用同一套检查（S5d，台账 T5）。唯一按管道区分的条文：
        // P-23 §2.3 第 2 条——左端未加括号的 iter fn 调用 = 惰性流源，管道解禁前报 E0109（先于 E0349）；
        // 加了括号的流源按普通实参走，报 E0349（S4 设计 §2 表第 2 处，读 grouped）
        const pipe = e.pipe;
        if (pipe !== undefined) {
          const left = e.args[pipe.leftIndex]!.value;
          if (!left.grouped && iterCallInfo(dc, left, env) !== null) {
            diag(dc, E0109, `\`iter fn\` 调用作 \`|>\` 惰性管道左端流源尚未解禁（deferred）`, left.span);
            checkRules(e.callee, null, env);
            for (const [i, a] of e.args.entries()) if (i !== pipe.leftIndex) checkRules(a.value, null, env);
            return;
          }
        }
        // R5c（next/00 §3.4）：`?.` 只支持字段访问，`p?.m(...)` / `p?.f(x)` 报专用码，不再落入 E0348；宿主照常检查
        // D96：左侧是 `T ! E` 的 `?.` 在入口已去糖成字段 / 方法调用（`T? ! E` 先传播成 `T?`）；走到这里的左侧是 `T?`（E0351）或类型推不出
        // （失败关闭 E0348，不猜）。左侧仍是 `T ! E` 说明入口去糖有漏——内部错误，不静默放行
        if (e.callee.kind === "OptChainExpr") {
          assertSettled(dc, e.callee, env);
          const tt = expandTypeAlias(dc, synth(dc, e.callee.target, env));
          if (tt === null || tt === undefined) {
            // 直接报 E0348，不经 reportUnprovable：外部成员那条路径会按“外部例外”跳过，而这里的 `?.` 调用本身没有定型，放行会让覆盖不变式断言
            diag(dc, E0348, `\`?.\` 的左侧类型在本位置推不出（检查器能力缺口）：给左侧加显式标注，或先判空 / 先传播再访问；检查器不猜 \`?.\` 是可空链还是传播`, e.callee.span);
          } else {
            diag(dc, E0351, `\`?.\` 只支持字段访问，不能接调用 \`${e.callee.name}(...)\`：先判空再调`, e.callee.span);
          }
          // 宿主照常检查；实参没有形参类型可对（调用本身已拒），不另做定型，免得字面量实参级联 E0312
          checkRules(e.callee.target, null, env);
          return;
        }
        // S5e（覆盖不变式）：被调者本身是值（fn 类型字段、闭包绑定、函数值）时写它的 `ty`，所有权检查按 fn 类型取模态；
        // 方法名、静态路径探不出 fn 类型，不写（S5 设计 §3.3“非值语法位置”）
        if (!probing() && e.callee.ty === undefined) {
          const ct = expandTypeAlias(dc, probeType(dc, e.callee, env));
          if (ct !== null && (ct.kind === "TypeFn" || (ct.kind === "TypeRef" && ct.inner.kind === "TypeFn"))) commitTy(dc, e.callee, ct);
        }
        if (e.callee.kind === "FieldExpr") {
          checkRules(e.callee.target, null, env);
          checkMethodOrAssocCall(dc, e.callee, env);
          // P-23 §2.3 第 2 条：iter fn 调用非值——for 迭代源位由 ForStmt 直接处理不落此处，
          // 其余一切位置（赋值/实参/链式/裸语句/if·match 分支）统一 E0349
          if (iterCallInfo(dc, e, env) !== null) {
            diag(dc, E0349, `\`iter fn ${e.callee.name}\` 调用不是值，只能直接作 \`for ... in <iter-call>\` 迭代源（或 \`|>\` 左端流源）`, e.span);
          }
        } else {
          checkRules(e.callee, null, env);
        }
        const mk = memCallKind(dc, e);
        if (mk === "take" && e.args[0]?.value !== undefined) {
          const at = synth(dc, e.args[0].value, env);
          if (
            at !== null &&
            at.kind !== "TypeNullable" &&
            !(at.kind === "TypeName" && (nomName(at) === "<opaque>" || nomName(at) === "Self" || dc.state.ctx.typeParams.has(nomName(at))))
          ) {
            diag(dc, E0339, `\`std.mem.take\` 仅适用于可空类型 \`T?\`，当前实参类型为 \`${typeHeadName(at)}\``, e.args[0].value.span);
          }
        }
        if (e.callee.kind === "IdentExpr") {
          const fnDecl = dc.in.idx.fns.get(identName(e.callee));
          if (fnDecl !== undefined && fnDecl.typeParams.length > 0) {
            const tpBoundsMap = new Map<string, readonly string[]>();
            for (const tp of fnDecl.typeParams) {
              const bs = (tp.bounds ?? [])
                .filter((b): b is TypeName => b.kind === "TypeName" && !dc.in.idx.typeSets.has(nomName(b)))
                .map((b) => nomName(b));
              if (bs.length > 0) tpBoundsMap.set(tp.name, bs);
            }
            const tpCandSets = extractCandidateSets(dc, fnDecl.typeParams, undefined, false);
            const tidParams = dc.in.fnTypeidParams.get(e.callee.name);
            for (const [i, a] of e.args.entries()) {
              const pt = fnDecl.params[i]?.type ?? null;
              if (pt?.kind === "TypeName" && pt.path.length === 1) {
                const tpName = pt.path[0];
                const reqSet = tpCandSets.get(tpName);
                const reqBounds = tpBoundsMap.get(tpName);
                if (reqSet !== undefined || reqBounds !== undefined) {
                  const at = synth(dc, a.value, env) ?? inferLiteralTargetType(a.value);
                  if (at !== null) {
                    if (reqSet !== undefined && !satisfiesCandidateSet(dc, at, reqSet, dc.state.ctx.typeParamSets)) {
                      diag(dc, 
                        E0515,
                        `泛型调用 \`${e.callee.name}\` 的实参类型 \`${typeHeadName(at)}\` 不在形参 \`${tpName}\` 的候选类型集内`,
                        a.value.span,
                      );
                    }
                    if (reqBounds !== undefined) {
                      for (const bName of reqBounds) {
                        if (!satisfiesTrait(dc, at, bName, dc.state.ctx.typeParams)) {
                          diag(dc, E0515, `泛型调用 \`${e.callee.name}\` 的实参类型 \`${typeHeadName(at)}\` 不满足形参 \`${tpName}: ${bName}\` 约束`, a.value.span);
                        }
                      }
                    }
                  }
                }
                if (tidParams?.has(tpName)) {
                  const at = synth(dc, a.value, env);
                  if (at !== null && (isViewType(dc.in.predIx, at) === "yes" || containsBrand(at, dc.in.idx.typeQueryContext))) {
                    diag(dc, E0340, `泛型函数 \`${e.callee.name}\` 内含 \`typeid<${tpName}>()\`，禁止以视图类型或含 ~brand 类型 \`${typeHeadName(at)}\` 实例化`, a.value.span);
                  }
                }
              }
            }
          }
        }
        const sig = sigOf(dc, e, env, expected);
        // next/00 §1.5.1：显式实参个数须等于被调自身声明的类型形参与常量形参总数，
        // 非泛型被调（普通函数/方法、闭包值）按形参 0 个处理；诊断提示两个比较的括号写法
        if ((e.typeArgs?.length ?? 0) > 0) {
          const arity = genericArityOf(dc, e, env);
          if (arity !== null && arity !== e.typeArgs!.length && !errReportedAt(dc, e.span)) {
            diag(dc, E0346, `显式泛型实参 ${e.typeArgs!.length} 个，被调声明的类型形参与常量形参共 ${arity} 个；` +
              `若本意是两个比较，给任一个比较加括号：\`t((a < b), c > (d))\``, e.span);
          }
        }
        if (e.callee.kind === "IdentExpr" && env.has(e.callee.name) && fnTypeOfBinding(dc, env.get(e.callee.name)) === null) {
          const lt = expandTypeAlias(dc, env.get(e.callee.name) ?? null);
          // 局部绑定确知不是函数（类型形参与未知名字不报）
          if (lt !== null && (lt.kind !== "TypeName" || knownName(dc, nomName(lt))) && lt.kind !== "TypeDyn") {
            const parenHint = (e.typeArgs?.length ?? 0) > 0
              ? `；若本意是两个比较，给任一个比较加括号：\`t((a < b), c > (d))\``
              : "";
            diag(dc, E0345, `\`${e.callee.name}\` 的类型是 \`${showType(dc, lt)}\`，不能调用${parenHint}`, e.span);
          }
        } else if (
          e.callee.kind === "IdentExpr" && !env.has(e.callee.name) && !dc.in.idx.fns.has(identName(e.callee)) &&
          !BUILTIN_FUNCS.has(e.callee.name) && typeNameCallee(dc, e.callee.name) && !errReportedAt(dc, e.span)
        ) {
          // 二次复验：语句位调用类型名（`u64(x);`）同样判类型错误——类型不在值命名空间
          diag(dc, E0345, `\`${e.callee.name}\` 是类型名不是函数，类型构造写 \`${e.callee.name} { … }\`、标量转换写 \`.as<${e.callee.name}>()\``, e.span);
        }
        // 未解析被调：实参位置有形式类型约束（不可见），不报 E0312
        if (sig !== null && (userCallee(dc, e, env) || (e.callee.kind === "IdentExpr" && e.callee.name === "assert")) && e.args.length !== sig.params.length) {
          diag(dc, E0346, `调用实参 ${e.args.length} 个，签名要求 ${sig.params.length} 个`, e.span);
        }
        checkArgs(e, sig === null ? null : sig.params, e.args.map((a) => a.value), env);
        return;
      }
      case "ConstructExpr": {
        checkConstruct(dc, e, env, dc.state.newStackOperand === e);
        const h = e.head;
        // B5：长度表达式内的构造（如 [n]u8 字面量）同样走完整检查——
        // 嵌套构造的 newStackOperand !== e，动态长度按 E0344 拦。
        // 数组长度是常量求值位（E0344；`const N: usize` 作长度合法，语料 E0344-P1），不是兼容位：只按 isize 给字面量定型
        if (h.kind === "ArrayHead") checkRules(h.len, ISIZE, env);
        if (e.init.kind === "PosInits") {
          const want = h.kind === "ScalarHead"
            ? { kind: "TypeName", path: [h.name], segArgs: [[]], span: h.span } as TypeName
            : h.kind === "ArrayHead" ? h.elem : OPAQUE;
          for (const a of e.init.items) {
            // S5b1-5（第 8 类值位置）：位置初始化项走 check（OPAQUE 自退同旧闸）
            check(a, want, env, "构造初始化项");
          }
        } else if (e.init.kind === "FieldInits") {
          const resolvedHead = h.kind === "RecordHead" ? expandTypeAlias(dc, h.type) : null;
          const headTy = resolvedHead?.kind === "TypeName" ? resolvedHead : (h.kind === "RecordHead" ? h.type : null);
          const st = headTy !== null ? dc.in.idx.structs.get(nomName(headTy)) : undefined;
          const stBoundsMap = new Map<string, readonly string[]>();
          for (const tp of st?.typeParams ?? []) {
            const bs = (tp.bounds ?? [])
              .filter((b): b is TypeName => b.kind === "TypeName" && !dc.in.idx.typeSets.has(nomName(b)))
              .map((b) => nomName(b));
            if (bs.length > 0) stBoundsMap.set(tp.name, bs);
          }
          const stCandSets = st ? extractCandidateSets(dc, st.typeParams, undefined, false) : new Map<string, CandSet>();
          // R3-B2：构造头实参逐形参求解——头写出的实参 → 标注位实参 → 按字段声明类型与初值类型统一推导（`A { d: b }` 推 `N:=3`）
          const ctorArgs: (TypeExpr | undefined)[] | null = (() => {
            if (!st || st.typeParams.length === 0) return null;
            const headArgs = headTy?.segArgs[headTy.segArgs.length - 1] ?? [];
            const expArgs = (expected?.kind === "TypeName" && nomName(expected) === st.name)
              ? (expected.segArgs[expected.segArgs.length - 1] ?? [])
              : [];
            const out: (TypeExpr | undefined)[] = st.typeParams.map((_, i) => headArgs[i] ?? expArgs[i]);
            if (e.init.kind !== "FieldInits") return out;
            for (let ti = 0; ti < st.typeParams.length; ti++) {
              if (out[ti] !== undefined) continue;
              const tp = st.typeParams[ti]!;
              for (const fi of e.init.items) {
                if (!fi.value) continue;
                const rf = st.members.find((m) => m.kind === "FieldDecl" && m.name === fi.name);
                const rfTy = rf?.kind === "FieldDecl" ? rf.type : null;
                if (rfTy === null) continue;
                const vt = expandTypeAlias(dc, synth(dc, fi.value, env) ?? inferLiteralTargetType(fi.value));
                if (rfTy.kind === "TypeName" && rfTy.path.length === 1 && rfTy.path[0] === tp.name && vt !== null) {
                  out[ti] = vt;
                  break;
                }
                if (tp.isConst && rfTy.kind === "TypeArray" && rfTy.lenExpr?.kind === "IdentExpr"
                  && rfTy.lenExpr.name === tp.name && vt?.kind === "TypeArray") {
                  const lenE = vt.lenExpr
                    ?? (vt.len !== "" ? ({ kind: "LiteralExpr", litKind: "int", value: vt.len, span: fi.value.span } as unknown as Expr) : null);
                  if (lenE !== null) {
                    out[ti] = { kind: "TypeConstArg", expr: lenE, span: fi.value.span } as TypeExpr;
                    break;
                  }
                }
              }
            }
            return out;
          })();
          // R5-B4（§10.7 第 2 项）：记录变体字段类型同样按统一实例化——`O.R { v: true }` 进 `O<i64>`
          // 由期望类型/头实参/字段初值推出属主实参并代入字段声明类型，不再透传裸 `T`
          const vInfo = st === undefined && h.kind === "RecordHead" && headTy !== null ? variantOf(dc, headTy) : null;
          const vOwnerTps = vInfo?.owner.kind === "EnumDecl" ? vInfo.owner.typeParams : [];
          const variantArgs: readonly TypeExpr[] | null = (() => {
            if (vInfo === null || vInfo === undefined || vOwnerTps.length === 0) return null;
            const payload = vInfo.variant.recordPayload ?? [];
            const ownerPat: TypeExpr = {
              kind: "TypeName", path: [vInfo.ownerName],
              segArgs: [vOwnerTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))],
              span: e.span,
            } as TypeExpr;
            const headArgs = headTy?.segArgs[headTy.segArgs.length - 1] ?? [];
            return instantiateSig(dc, 
              e.span, `${vInfo.ownerName}.${vInfo.variant.name}`, vOwnerTps,
              headArgs.length > 0 ? headArgs : undefined,
              payload.map((f) => f.type),
              e.init.kind === "FieldInits"
                ? e.init.items.map((fi) => fi.value !== null
                    ? (expandTypeAlias(dc, synth(dc, fi.value!, env) ?? inferLiteralTargetType(fi.value!)) ?? null)
                    : null)
                : [],
              ownerPat, expected,
            );
          })();
          // R7-B2：泛型构造的属主实参 → 值的实例字典（rt.rec/rt.enumv）
          if (st !== undefined && st.typeParams.length > 0 && ctorArgs !== null) {
            const filled = ctorArgs.map((a, i) =>
              a ?? ({ kind: "TypeName", path: [st.typeParams[i]!.name], segArgs: [[]], span: e.span } as TypeExpr));
            noteCtor(dc, e, filled, [...dc.ledger.instUndet], expected);
          }
          if (variantArgs !== null) noteCtor(dc, e, variantArgs, notePh(dc, variantArgs, vOwnerTps), expected);
          const fieldType = (name: string): TypeExpr | null => {
            if (h.kind !== "RecordHead" || headTy === null) return null;
            if (st) {
              const f = st.members.find((m) => m.kind === "FieldDecl" && m.name === name);
              if (f?.kind === "FieldDecl") {
                const rawFt = f.type;
                if (rawFt.kind === "TypeName" && rawFt.path.length === 1) {
                  const ti = st.typeParams.findIndex((tp) => tp.name === rawFt.path[0]);
                  if (ti >= 0) {
                    // 推不出实参时回落形参自身类型（`d: T` 仍为 `T`），保持 fail-closed 而非 OPAQUE 放行
                    return ctorArgs?.[ti]
                      ?? ({ kind: "TypeName", path: [st.typeParams[ti]!.name], segArgs: [[]], span: rawFt.span } as TypeExpr);
                  }
                }
                // 二次复验 R-B2：非裸名字段类型（`[N]u8` 等）也要按实例实参替换——const 形参经 lenExpr 换名
                // R3-B2：省略实参的构造头按 ctorArgs 推导结果替换（`A { d: b }` 的 `d` 期望 `[3]u8`）
                const subst = ctorArgs?.map((a, i) => a ?? ({ kind: "TypeName", path: [st.typeParams[i]!.name], segArgs: [[]], span: f.type.span } as TypeExpr));
                return st.typeParams.length > 0 && subst !== null && subst !== undefined
                  ? substTypeParams(rawFt, st.typeParams, subst)
                  : rawFt;
              }
              return null;
            }
            const f = vInfo?.variant.recordPayload?.find((x) => x.name === name);
            return variantArgs !== null && f !== undefined && vOwnerTps.length > 0
              ? substTypeParams(f.type, vOwnerTps, variantArgs)
              : f?.type ?? null;
          };
          // 字段类型不可见（头未解析或字段未知，E0315/E0314 已按其码报出）→ OPAQUE 不连坐 E0312
          const checkedBounds = new Set<string>();
          for (const fi of e.init.items) {
            if (!fi.value) continue;
            const ft = fieldType(fi.name);
            if (st && (stBoundsMap.size > 0 || stCandSets.size > 0)) {
              const fDecl = st.members.find((m) => m.kind === "FieldDecl" && m.name === fi.name);
              if (fDecl?.kind === "FieldDecl" && fDecl.type.kind === "TypeName") {
                const tpName = fDecl.type.path[0];
                const reqSet = stCandSets.get(tpName);
                const reqBounds = stBoundsMap.get(tpName);
                if ((reqSet !== undefined || reqBounds !== undefined) && !checkedBounds.has(tpName)) {
                  const valTy = synth(dc, fi.value, env) ?? inferLiteralTargetType(fi.value) ?? ft;
                  if (valTy !== null) {
                    if (reqSet !== undefined && !satisfiesCandidateSet(dc, valTy, reqSet, dc.state.ctx.typeParamSets)) {
                      diag(dc, E0515, `\`${st.name}\` 构造字段 \`${fi.name}\` 的类型 \`${typeHeadName(valTy)}\` 不在形参 \`${tpName}\` 的候选类型集内`, fi.value.span);
                      checkedBounds.add(tpName);
                    }
                    for (const bName of reqBounds ?? []) {
                      if (!satisfiesTrait(dc, valTy, bName, dc.state.ctx.typeParams)) {
                        diag(dc, E0515, `\`${st.name}\` 构造字段 \`${fi.name}\` 的类型 \`${typeHeadName(valTy)}\` 不满足 \`${bName}\` 约束`, fi.value.span);
                        checkedBounds.add(tpName);
                      }
                    }
                  }
                }
              }
            }
            // S5b1-5（第 8 类值位置）：构造字段初值走 check（OPAQUE 自退同旧闸）
            check(fi.value, ft ?? OPAQUE, env, `字段 ${fi.name}`);
          }
        } else if (e.init.kind === "FillInit") {
          const want = h.kind === "ArrayHead" ? h.elem
            : h.kind === "RecordHead"
              ? (dc.in.idx.structs.get(nomName(h.type))?.members.find((m) => m.kind === "FieldDecl" && m.name === "fill") as { type: TypeExpr } | undefined)?.type
                ?? variantOf(dc, h.type)?.variant.recordPayload?.find((x) => x.name === "fill")?.type
                ?? OPAQUE
              : OPAQUE;
          // S5b1-5（第 8 类值位置）：填充值走 check——fill 与初始化项同权（S2.1 验收 B4）
          check(e.init.value, want, env, "填充值");
        }
        return;
      }
      case "NewExpr": {
        if (e.head.recovery || e.head.ctor === "borrow" || e.head.ctor === "raw") {
          diag(dc, E0307, `\`new ${e.head.ctor}\` 不是可构造头`, e.head.span);
        }
        // S2.1：`new(...)` 选项白名单（E0308）——当前只有 shared 头接受 level: u16（next/02 §6.4）
        for (const o of e.options) {
          if (e.head.ctor === "shared" && o.name === "level") {
            // S5b1-5（第 9 类值位置）：new 选项值走 check——u16 位
            check(o.value, { kind: "TypeName", path: ["u16"], segArgs: [[]], span: o.span } as TypeName, env, "`new` 选项 level");
          } else {
            diag(dc, E0308, `\`new(...)\` 的选项 \`${o.name}\` 不被 \`${e.head.ctor}\` 头接受（当前只有 shared 接受 \`level\`）`, o.span);
          }
        }
        // S2.1：`new stack` 契约（next/07 §2 第 5 条）：操作数形态 E0309、元素平凡性 E0310、定长警告 W0303
        if (e.head.ctor === "stack") {
          const op = e.operand;
          if (op.kind !== "ConstructExpr" || op.head.kind !== "ArrayHead" || op.init.kind !== "FillInit") {
            diag(dc, E0309, `\`new stack\` 的唯一合法操作数是 \`[n]T { fill: v }\``, op.span);
          } else {
            const elem = op.head.elem;
            const plainIx = { ...dc.in.predIx, typeParams: dc.state.ctx.typeParams };
            if (!(trivialCopyType(plainIx, elem) === "yes" && isViewType(plainIx, elem) === "no")) {
              diag(dc, E0310, `\`new stack\` 元素类型 \`${typeHeadName(elem)}\` 需要析构或含视图`, op.head.span);
            }
            // 验收 B1：长度须为 isize（用户裁定 2026-11-02；64 位上 i64 等价放行，
            // u8 / u64 / f64 / bool / str 均报 E0345）
            leafCompat(ISIZE, op.head.len, env, "`new stack` 的长度");
            const lenIsConst =
              (op.head.len.kind === "LiteralExpr" && op.head.len.litKind === "int") ||
              (op.head.len.kind === "TypeQueryExpr" &&
                evalConstTypeQuery(op.head.len, dc.in.idx.typeQueryContext, new Set(dc.state.ctx.typeParams.keys())) !== null) ||
              // 验收 Minor4：`const N: isize` 泛型形参是编译期常量
              (op.head.len.kind === "IdentExpr" && dc.state.ctx.constParams.has(op.head.len.name)) ||
              ((): boolean => {
                const cv = evalConstVal(dc, op.head.len, ISIZE, new Set(), dc.state.ctx.constParams, false);
                return cv !== null && cv.kind === "int";
              })();
            if (lenIsConst) {
              diag(dc, W0303, `\`new stack\` 的长度是编译期常量，改写 \`var buf = [n]T { fill: v }\``, op.head.len.span);
            }
          }
        }
        // S1.3：heap fn 擦除入口——借用/mut 捕获不得进入堆闭包（§4.3 heap fn 行 R）
        // `new heap (fn[k]() => k)` 与不加括号同样检查捕获（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）
        if (e.head.ctor === "heap" && e.operand.kind === "ClosureExpr") {
          for (const c of e.operand.captures) {
            if (c.mode !== "own" && c.mode !== "copy") {
              diag(dc, E0205, `\`new heap fn\` 的捕获 \`${c.name}\` 是借用捕获；堆闭包只允许 own/copy 捕获`, c.span);
            }
          }
        }
        // next/05 §5.3（非树宿主）：句柄载荷（`new handle T` 的 `T`）须 ¬TreeOnly——含 guard 的类型不能进句柄表，报 E0335（`@safe` 不豁免）
        if (e.head.ctor === "handle") {
          const opnd = e.operand.kind === "OwnExpr" ? e.operand.inner : e.operand;
          const pt = synth(dc, opnd, env);
          if (pt !== null && treeOnlyType(dc.in.predIx, pt) === "yes") {
            diag(dc, E0335, `\`${showType(dc, pt)}\` 含 \`TreeOnly\` 值（guard 等），不能作句柄载荷（句柄表不是树形存储，next/05 §5.3）`, e.span);
          }
        }
        if (e.head.ctor === "heap") {
          const opnd = e.operand.kind === "OwnExpr" ? e.operand.inner : e.operand;
          const t = synth(dc, opnd, env);
          if (t !== null && t.kind === "TypeRef" && t.ctor === "heap") {
            diag(dc, E0306, `\`new heap${e.operand.kind === "OwnExpr" ? " own" : ""}\` 的操作数已是 \`heap T\`（冗余装箱）`, e.span);
          }
        }
        const prevInNew = dc.state.newStackOperand;
        // B5：仅 `new stack` 的最外层数组头允许动态长度（next/07 §2 第 5 条）
        dc.state.newStackOperand = e.head.ctor === "stack" ? e.operand : null;
        // S5e（覆盖不变式）：`new stack` 的操作数 `[n]T { fill: v }` 定型为长度由 `n` 给出的 `[n]T`（next/07 §2）
        if (e.head.ctor === "stack" && e.operand.kind === "ConstructExpr" && e.operand.head.kind === "ArrayHead") {
          const h = e.operand.head;
          commitTy(dc, e.operand, { kind: "TypeArray", len: "", lenExpr: h.len, elem: h.elem, span: e.operand.span } as TypeExpr);
        }
        // S5b1-6：new 操作数走 check——现行无 compat（gate=false，want 只驱动字面量定向）
        // 兼容判定在 `new` 节点上对 `heap T` 做；操作数只按 `T` 给字面量定型
        checkRules(e.operand, expected?.kind === "TypeRef" ? expected.inner : null, env);
        dc.state.newStackOperand = prevInNew;
        return;
      }
      case "ClosureExpr": {
        for (const c of e.captures) if (c.init) checkRules(c.init, null, env);
        // D105：闭包体的环境是外层 env 的副本（closureBodyEnv），闭包里的一切绑定不泄漏到外层
        const cenv = closureBodyEnv(dc, e, env);
        checkGuardParamModes(e.params);
        const saved = dc.state.ctx;
        const savedActiveSets = dc.state.activeCandidateSets;
        dc.state.ctx = {
          ret: e.ret?.type ?? null,
          retError: e.ret?.error ?? undefined,
          nullableRet: e.ret === null || e.ret === undefined ? "unknown" : nullableRetOf(dc, e.ret.type),
          typeParams: saved.typeParams,
          typeParamSets: saved.typeParamSets,
          constParams: saved.constParams,
        };
        dc.state.activeCandidateSets = dc.state.ctx.typeParamSets;
        if (e.body.kind === "Block") {
          // R6-F1：块体即多行闭包，全出口须显式 return；单行简写为 `=> expr` 表达式体（S1.1 验收 B3，撤销尾值块豁免）
          if (e.ret !== null && scalarOf(e.ret.type) !== "void") checkReturnExits(dc, "闭包", e.ret.type, e.body, e.span, cenv, false);
          blockLits(e.body, e.ret?.type ?? null, cenv);
        } else {
          // S5b1-5（第 6 类值位置）：箭头体，去向是闭包返回类型
          check(
            e.body,
            e.ret !== null && e.ret !== undefined && e.ret.error !== null
              ? ({ kind: "TypeResult", ok: e.ret.type, error: e.ret.error, span: e.span } as TypeExpr)
              : e.ret?.type ?? null,
            cenv,
            "闭包返回值",
          );
        }
        dc.state.ctx = saved;
        dc.state.activeCandidateSets = savedActiveSets;
        return;
      }
      case "IndexExpr": {
        checkRules(e.target, null, env);
        const bt0 = synth(dc, e.target, env);
        const bt = bt0?.kind === "TypeRef" && bt0.ctor === "heap" ? bt0.inner : bt0;
        if (bt?.kind === "TypeName") {
          const tname = nomName(bt);
          // 设计卡 §3.5：用户 `[]` 经唯一入口 opCallOf
          const ir = opCallOf(dc, bt, "[]", 2, e.span);
          if (ir.k === "user") {
            // S5e：用户 `[]` 算符的下标是算符调用的实参（S5 设计 §4 表第 5 类，core/01 §1.4 第 1 条），与 `[]=`（D32）同样
            // 走 check：兼容判定、定型都在这里
            checkArgs(null, ir.params, [e.index], env, () => "下标算符的实参");
            return;
          }
          if (ir.k === "declBad") {
            checkRules(e.index, null, env);
            return;
          }
          const builtinIndexable =
            tname === "Vec" ||
            tname === "SlotBuf" ||
            tname === "String" ||
            tname === "str" ||
            tname === "literal" ||
            tname === "<opaque>" ||
            tname === "Self";
          // 失败关闭（防线 1）：用户名义类型 / 类型形参无提供者由 opCallOf 判为 missing；其余内建宿主沿用内建规则
          if (ir.k === "missing") {
            // 失败关闭（防线 1）：只报 E0339，下标不再按内建容器的 isize 规则判（不是内建容器，不叠报）
            diag(dc, E0339, missingOpMsg(dc, ir, "[]", `类型 \`${tname}\` 未实现下标读取运算符 \`@operator("[]")\``), e.span);
            checkRules(e.index, null, env);
            return;
          }
          if (ir.k === "builtin" && !builtinIndexable && BUILTIN_HOSTS.has(tname)) {
            diag(dc, E0339, `类型 \`${tname}\` 未实现下标读取运算符 \`@operator("[]")\``, e.span);
          }
        }
        // S2.1b-3 复验 B2：下标位置按 isize 域（P-22 §4 裁定 3——u8/u32 等要写 `.as<isize>()`）
        checkIndexExpr(e.index, env);
        return;
      }
      case "FieldExpr": {
        checkRules(e.target, null, env);
        checkFieldAccess(dc, e, env);
        // R8：泛型枚举的单元变体 `O.N` 同样按期望类型记 ctorInst——
        // 值须携带实例字典，运行期模式分派才能取回 impl 层形参
        const ceHost = e.kind === "FieldExpr" ? hostNameOf(dc, e.target) : null;
        const v = ceHost !== null && dc.in.idx.enums.has(ceHost)
          ? dc.in.idx.variants.get(`${ceHost}.${e.name}`)
          : undefined;
        const vTps = v !== undefined && v.owner.kind === "EnumDecl" ? v.owner.typeParams : [];
        const exp = expandTypeAlias(dc, expected);
        if (v !== undefined && vTps.length > 0 && exp !== null && exp.kind === "TypeName") {
          const eargs = exp.segArgs[exp.segArgs.length - 1] ?? [];
          if (eargs.length === vTps.length) noteCtor(dc, e, eargs, notePh(dc, eargs, vTps), expected);
        }
        return;
      }
      case "OptChainExpr": {
        assertSettled(dc, e, env);
        checkRules(e.target, null, env); checkFieldAccess(dc, e, env); return;
      }
      case "DivergeExpr":
        // S5e（S5 设计 §4 表第 6 类，覆盖不变式）：`x ?? return e` 的 `e` 与 `return` 语句同一去向——函数的返回类型 `T ! E`
        if (e.form === "return" && e.value !== null) {
          check(
            e.value,
            dc.state.ctx.ret !== null && dc.state.ctx.retError !== undefined
              ? ({ kind: "TypeResult", ok: dc.state.ctx.ret, error: dc.state.ctx.retError, span: e.span } as TypeExpr)
              : dc.state.ctx.ret,
            env,
            "返回值",
          );
        }
        commitTy(dc, e, { kind: "TypeName", path: ["never"], segArgs: [[]], span: e.span } as TypeExpr);
        return;
      case "PropagateExpr": {
        const innerWant = expected !== null
          ? ({
              kind: "TypeResult",
              ok: expected,
              error: { kind: "ErrorAny", explicit: false, span: expected.span },
              span: expected.span,
            } as TypeExpr)
          : null;
        checkRules(e.inner, innerWant === null ? expected : expected, env);
        const it = synth(dc, e.inner, env);
        const ix = it === null ? null : expandTypeAlias(dc, it) ?? it;
        if (ix?.kind === "TypeResult") checkErrorChannel(dc, "`expr?`", errorNamesOf(ix.error), e.span);
        // D90（core/04 §4）：作用于 `T?` 的 `expr?` 在 null 时以 null 提前返回，当前函数 / 闭包的返回类型须可空
        if (ix?.kind === "TypeNullable" && dc.state.ctx.nullableRet === "no") {
          diag(dc, E0345, `\`expr?\` 作用于可空值，null 时以 null 提前返回，但当前函数的返回类型不可空（返回类型须是 \`T?\`）`, e.span);
        }
        return;
      }
      case "TupleExpr": case "ArrayLitExpr": {
        {
          // S5b1-12：期望类型是同形的元组 / 定长数组时就是它，否则探出自然型
          const shaped = expected !== null &&
            ((e.kind === "TupleExpr" && expected.kind === "TypeTuple" && expected.items.length === e.items.length) ||
              (e.kind === "ArrayLitExpr" && expected.kind === "TypeArray"));
          commitValueTy(dc, e, shaped ? expected : null, env);
        }
        // 元素期望：元组逐项 / 数组取元素类型 / 其余位置不可见（不报 E0312）
        const wants: readonly (TypeExpr | null)[] = expected === null
          ? e.items.map(() => null)
          : expected.kind === "TypeTuple"
            ? expected.items.map((t) => t as TypeExpr | null)
            : e.items.map(() => elemOf(dc, expected) ?? OPAQUE);
        for (const [i, it] of e.items.entries()) {
          const w = wants[i] ?? OPAQUE;
          checkRules(it, w, env);
        }
        return;
      }
      case "AwaitExpr": checkRules(e.inner, null, env); return;
      default: {
        for (const [key, val] of Object.entries(e as unknown as Record<string, unknown>)) {
          if (NON_CHILD_KEYS.has(key)) continue;
          if (val === null || typeof val !== "object") continue;
          for (const item of Array.isArray(val) ? val : [val]) {
            if (typeof (item as { kind?: string }).kind === "string" && EXPR_KINDS.has((item as { kind: string }).kind)) {
              checkRules(item as Expr, null, env);
            }
          }
        }
        return;
      }
    }
  }

  /**
   * 壳的成功侧（`catch` 的被检式剥 `! E` 或 `?`，`??` 左侧只剥 `?`）进同一个去向：与其他叶子同一套——擦除校验在叶子上，
   * 转换链记在成功侧表达式上（链作用于剥出来的值，下游按它计算擦除边，P-25 DO-1）
   */
  function unwrapCompat(x: Expr, form: Shell["form"], want: TypeExpr, env: ReadonlyMap<string, TypeExpr>, where: string): void {
    const it = expandTypeAlias(dc, synth(dc, x, env));
    const ok = it?.kind === "TypeNullable" ? it.inner : form === "catch" && it?.kind === "TypeResult" ? it.ok : it;
    if (ok === null || ok === undefined) {
      if (form === "catch" || !literalOnly(x)) reportUnprovable(dc, want, x, env, where);
      return;
    }
    checkErasureLeaf(dc, want, x, ok);
    noteCompat(dc, compatCo(dc, want, ok), x, want, ok, where);
  }

  /**
   * S5b3-2：壳的规则检查（S5e 起也是 check 的壳分支：兼容位上各臂走 checkNode）。头部按构造各自的去向：`if` 的条件进 `bool`；
   * `match` 的被匹配值不给期望类型（core/01 §1.1 第 ⑦ 条：模式受被测式类型约束），另查穷尽与模式形状；
   * `catch` 的被检式按期望类型定型；`??` 的左侧是“可空的 want”（`null ?? p` 合法），没有 want 时取左侧自身类型。
   * 各臂按臂的作用域（条件窄化、模式绑定、catch 绑定名）检查，块臂的语句在真实作用域里逐条检查。
   */
  function checkShellRules(e: Expr, sh: Shell, expected0: TypeExpr | null, env: Map<string, TypeExpr>, where?: string): void {
    // S5e（单趟 check）：从 check 进入时带 `where`，`expected0` 是原始去向（可能是 `T ! E`）；规则一侧与 checkRules 入口同口径剥 `! E`。
    // 是兼容位时各臂走 checkNode（规则 + 兼容一趟完成），缺 else、无尾值块臂、成功侧的兼容判定也在这里（原 assertCompat 的壳分支）
    const want = where !== undefined ? expected0 : null;
    const expected = where !== undefined ? okWant(dc, expected0) : expected0;
    const unified = where !== undefined && compatOn(want, e, env);
    const voidOk = (w: TypeExpr | null): boolean => {
      const x = expandTypeAlias(dc, w);
      return x !== null && x.kind === "TypeName" && (nomName(x) === "void" || nomName(x) === "<opaque>");
    };
    commitValueTy(dc, e, expected, env);
    let st: TypeExpr = OPAQUE;
    let armWant: TypeExpr | null = expected;
    if (sh.scrutinee !== null) {
      checkRules(sh.scrutinee, null, env);
      checkExhaustive(dc, e as MatchExpr, env);
      // 二次复验 R-B3：语句位 match 的被匹配值同样须可证（`match v.foo` 不能绑 OPAQUE 蒙混）
      const st0 = synth(dc, sh.scrutinee, env);
      if (st0 === null && !literalOnly(sh.scrutinee)) reportUnprovable(dc, null, sh.scrutinee, env, "match 被匹配值");
      st = st0 ?? OPAQUE;
    }
    for (const a of sh.arms) {
      if (a.kind === "missing") {
        if (unified && !voidOk(want)) {
          diag(dc, E0345, `${where}：值位 \`if\` 缺少 else 分支，false 侧按 void 进入 \`${showType(dc, want!)}\` 位置`, e.span);
        }
        continue;
      }
      if (a.kind === "unwrap") {
        if (unified) unwrapCompat(a.expr, sh.form, want!, env, where!);
        if (sh.form === "catch") {
          checkRules(a.expr, expected, env);
          // S5e（覆盖不变式）：值被丢弃的 catch（语句位）——被检式按值被丢弃的位置定型
          if (expected === null && !probing()) commitDiscardedTy(dc, a.expr, env);
        } else {
          // S2.1b-3 复验：`a ?? b` 的左位是「可空的 want」、右位是 want——左操作数不能直接吃 want（`null ?? p` 合法）
          const lt = synth(dc, a.expr, env);
          const nullWant: TypeExpr | null =
            expected !== null
              ? ({ kind: "TypeNullable", inner: expected, span: a.expr.span } as TypeExpr)
              : (lt !== null && lt !== undefined ? lt : null);
          checkRules(a.expr, nullWant, env);
          armWant = expected ?? (lt?.kind === "TypeNullable" ? lt.inner : lt);
        }
        continue;
      }
      const aenv = new Map(env);
      if (a.scope.kind === "cond") {
        // S5b1-5（第 11 类值位置）：if 的条件位，去向 bool；then 臂在条件窄化后的作用域里
        check(a.scope.cond, BOOL, env, "if 条件");
        bindCond(dc, a.scope.cond, aenv);
      }
      else if (a.scope.kind === "pattern") {
        checkPattern(dc, a.scope.pattern, st);
        checkPatternShape(dc, a.scope.pattern, st, 0, sh.form === "match");
        bindPattern(dc, a.scope.pattern, st, aenv);
      } else if (a.scope.kind === "catch" && a.scope.binder !== null) {
        // S5e：catch 绑定名的类型与 armScopeEnv 同一个求法（catchBinderTy），兼容判定与规则检查看到同一个错误类型
        const bt = catchBinderTy(dc, a.scope.inner, env, e.span);
        aenv.set(a.scope.binder, bt);
        // S2.1b-4 第 2 步（台账 D44）：绑定名类型写到 Core 节点，借用检查读它
        const catchNode = a.scope.node;
        effect(() => { (catchNode as { binderTy?: TypeExpr }).binderTy = normalizeTy(dc, bt) ?? bt; });
      }
      // S5b1-5（第 11 类值位置）：match 臂守卫按条件位判 bool（core/01 §1.4 第 1 条「条件」）
      if (a.scope.kind === "pattern" && a.scope.guard !== null) check(a.scope.guard, BOOL, aenv, "match 守卫");
      // 作用域照原 checkRules：外层作用域的臂（if 的 else、`??` 右侧）与无绑定名的 catch 体直接用外层 env，其余用副本
      const useEnv0 = a.scope.kind === "outer" || (a.scope.kind === "catch" && a.scope.binder === null) ? env : aenv;
      // D105：块臂的块内绑定写进副本（外层作用域的臂——if 的 else、无绑定名的 catch 体——此前直接用外层 env）
      const useEnv = a.kind === "block" ? new Map(useEnv0) : useEnv0;
      if (unified) {
        if (a.kind === "block") {
          for (const st of a.block.stmts) stmtCheck(st, useEnv);
          if (a.block.tail !== null) checkNode(a.block.tail, want, useEnv, where!);
          else if (!blockDiverges(dc, a.block, useEnv) && !voidOk(want)) {
            diag(dc, E0345, `${where}：分支块没有尾值，void 不能进入 \`${showType(dc, want!)}\` 位置`, a.block.span);
          }
        } else checkNode(a.expr, want, useEnv, where!);
        continue;
      }
      if (a.kind === "block") blockLits(a.block, armWant, useEnv);
      else {
        checkRules(a.expr, armWant, useEnv);
        // S5e（覆盖不变式）：语句位壳的表达式臂（`match x { P -> f(y) }`）值被丢弃，按丢弃位置定型
        if (armWant === null && !probing()) {
          commitDiscardedTy(dc, a.expr, useEnv);
          warnDiscardedDeref(a.expr);
        }
      }
    }
  }
  const blockLits = (b: Block, tailExpected: TypeExpr | null, env0: Map<string, TypeExpr>): void => {
    // D105：块有自己的作用域，块内绑定写进副本，不写进调用方给的 env（else 块、guard 的 else 块、无绑定名的 catch 体、mask / uncheck 块
    // 此前直接用外层 env）。调用方想让块外可见的绑定（guard 条件的绑定）在块之外自己写
    const env = new Map(env0);
    for (const s of b.stmts) stmtCheck(s, env);
    if (b.tail) {
      checkRules(b.tail, tailExpected, env);
      if (tailExpected === null) {
        commitDiscardedTy(dc, b.tail, env);
        warnDiscardedDeref(b.tail);
      }
    }
  };

  /**
   * S5b1-3：`check`（S5 设计 §4.1 的 checkExprWithWant）——带期望类型的唯一检查入口。
   * S5e 起是单趟（checkNode）：控制流壳、`own`、同形的元组 / 数组字面量在这里下推，到叶子先兼容判定（leafCompat）、
   * 后规则检查（checkRules）。推不出类型的 E0348 挂起到整趟结束再结算（台账 D17）。
   */
  function check(e: Expr, want: TypeExpr | null, env: Map<string, TypeExpr>, where: string): void {
    // S5b1-8（台账 D33）：自检模式下，同一趟检查先在探阶段以真实 env 的副本跑一遍，断言零效应
    if (probeInvariantCheck.on && !probing()) {
      probeGuard(dc, e, () => checkNode(e, want, new Map(env), where));
    }
    const savedPending = dc.state.pendingUnprovable;
    const pending: { msg: string; span: SourceSpan }[] = [];
    dc.state.pendingUnprovable = pending;
    try {
      checkNode(e, want, env, where);
    } finally {
      dc.state.pendingUnprovable = savedPending;
    }
    // S5e（覆盖不变式，S5 设计 §3.3）：check 处理的值节点都要带 `ty`——兼容判定与规则检查没写到的（期望为空的位置，
    // 如 `drop` 目标、表达式语句里的标识符），按自下而上推出的类型补写（synth 递归经过的子节点一并写上）
    fillExtOpaque(dc, e, env);
    // S5b3-3（台账 D17）：兼容判定推不出类型的位置，规则检查若已报出实体级诊断（E0339、E0515 等）就不再级联 E0348
    for (const p of pending) {
      if (errReportedAt(dc, p.span)) skip("E0348", "reported", siteOf(p.span));
      else diag(dc, E0348, p.msg, p.span);
    }
  }

  /** 兼容判定是否适用：有期望类型、不是 OPAQUE，且值里没有 iter fn 调用（E0349 已报，不是值） */
  function compatOn(want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>): want is TypeExpr {
    if (want === null || want === OPAQUE) return false;
    if (want.kind === "TypeName" && nomName(want) === "<opaque>") return false;
    return !containsIterCall(dc, e, env);
  }

  /**
   * S5e（S5 设计 §4、§4.1）：单趟检查。结构下推只在这里：控制流壳逐臂（checkShellRules）、`own` 透明、与期望类型同形的
   * 元组 / 数组字面量逐位（可空位剥 `?`，整体记 NullLift）；到叶子先兼容判定、后规则检查。
   */
  function checkNode(e: Expr, want: TypeExpr | null, env: Map<string, TypeExpr>, where: string): void {
    const sh = shellOf(e);
    if (sh !== null) { checkShellRules(e, sh, want, env, where); return; }
    if (e.kind === "OwnExpr") {
      checkNode(e.inner, want, env, where);
      // `own x` 不改变类型，节点的 `ty` 取内层的（提交阶段）
      effect(() => { const t = e.inner.ty; if (t !== undefined) (e as { ty?: TypeExpr }).ty = t; });
      return;
    }
    if ((e.kind === "TupleExpr" || e.kind === "ArrayLitExpr") && compatOn(want, e, env)) {
      const w = expandTypeAlias(dc, want) ?? want;
      const shaped = (t: TypeExpr): boolean =>
        (e.kind === "TupleExpr" && t.kind === "TypeTuple" && t.items.length === e.items.length) ||
        (e.kind === "ArrayLitExpr" && t.kind === "TypeArray");
      // 可空位里的元组 / 数组字面量：期望类型剥掉 `?` 逐位下放（S5 设计 §4 表第 9 类），字面量整体记 NullLift
      const wi = w.kind === "TypeNullable" ? expandTypeAlias(dc, w.inner) : null;
      if (wi !== null && wi !== undefined && shaped(wi)) {
        checkNode(e, wi, env, where);
        effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [{ kind: "NullLift", to: w }]; });
        return;
      }
      if (shaped(w)) {
        commitValueTy(dc, e, w, env);
        if (w.kind === "TypeArray") {
          // 定长位置的长度按值比较（`[2]i64 = [1, 2, 3]` 拒；`[sizeof<T>()]` 经 CTFE 求值后比，S2.1b-3 复验 B3）
          const wl = w.len !== "" ? lenValOf(dc, w) : null;
          if (wl !== null && wl !== BigInt(e.items.length)) {
            diag(dc, E0345, `${where}：位置数组长度 ${e.items.length} 不能进入 \`[${w.len}]\` 位置`, e.span);
          }
          for (const x of e.items) checkNode(x, w.elem, env, where);
        } else if (w.kind === "TypeTuple") {
          for (const [i, x] of e.items.entries()) checkNode(x, w.items[i]!, env, where);
        }
        return;
      }
    }
    // 叶子：先兼容判定、后规则检查（与原两趟的先后一致——兼容判定的诊断带位置前缀，同位的规则检查不再重复报）
    if (compatOn(want, e, env)) leafCompat(want, e, env, where);
    checkRules(e, want, env);
  }

  function stmtCheck(s: Stmt, env: Map<string, TypeExpr>): void {
    switch (s.kind) {
      case "ValStmt": case "VarStmt": {
        const pat = s.kind === "ValStmt" ? s.pattern : null;
        const name = s.kind === "ValStmt" ? (s.pattern.kind === "PatternBinding" ? s.pattern.name : null) : s.name;
        if (pat !== null) {
          checkPattern(dc, pat);
          if (isRefutable(dc, pat)) diag(dc, E0320, `\`val\` 中使用了可反驳模式`, pat.span);
        }
        const simpleBind = pat === null || pat.kind === "PatternBinding" || pat.kind === "PatternWildcard";
        // P-23：初值含 iter fn 调用时 E0349 已报（含剥壳/链式/分支值位）——跳过 E0311/相容级联
        const iterInit = containsIterCall(dc, s.value, env);
        if (simpleBind && s.typeAnn === null && !isNominal(dc, s.value) && !iterInit && !errReportedAt(dc, s.value.span)) diag(dc, E0311, `绑定的结果类型在本行不可见`, s.span);
        // S5b1-3（第 1 类值位置）：绑定初值改走唯一 check 入口——兼容+规则在绑定前完成
        // （初值表达式的作用域本就不含本绑定名，check 先于 env.set 是作用域修正而非行为变更；
        //   含 iter 调用时 E0349 已报，assertCompat 入口不再做兼容判定）
        check(s.value, s.typeAnn, env, "绑定初值");
        if (name !== null) {
          const t = s.typeAnn ?? synth(dc, s.value, env);
          // S2.1b-3 复验：推不出的绑定仍记 OPAQUE——名字已声明，后续使用不应按未知名走 E0347/E0348（未标注者已吃 E0311）
          env.set(name, t ?? OPAQUE);
        } else if (pat !== null) {
          // 二次复验 R-B3：解构模式形态按被匹配值类型判（`val some(x) = n` 于 `n: i64` 报 E0345）
          const bt = s.typeAnn ?? synth(dc, s.value, env) ?? OPAQUE;
          checkPatternShape(dc, pat, bt);
          bindPattern(dc, pat, bt, env);
        }
        return;
      }
      case "AssignStmt": {
        const assignBody = (): void => {
        {
          let cur = env.get(s.target.base) ?? null;
          let afterPlaceCall = false;
          for (const seg of s.target.path) {
            if (seg.kind === "PlaceCall") {
              cur = placeCallType(dc, cur, seg);
              if (cur === null) break;
              afterPlaceCall = true;
              continue;
            }
            if (seg.kind === "deref") {
              // P-28：赋值目标里的前缀 `*`——可解引用性与表达式位置同一个判定（derefOf）。紧跟 PlaceCall 的 `*` 是对 guard 解引用，
              // PlaceCall 一段已给出 guard 覆盖位置的类型 T，这里不再变
              if (afterPlaceCall) { afterPlaceCall = false; continue; }
              cur = derefOf(dc, cur, seg.span, true)?.inner ?? null;
              if (cur === null) break;
              continue;
            }
            afterPlaceCall = false;
            if (cur === null) break;
            const bareCur = cur.kind === "TypeRef" && cur.ctor === "heap" ? cur.inner : cur;
            // R3-B1：赋值/复合赋值目标与字段读同一条可空判定——`o.x =`/`o.x +=`/`o[i] =` 于 `o: T?`/`heap? T` 未窄化拒绝
            if (bareCur.kind === "TypeNullable") {
              diag(dc, E0345, `可空值未窄化不能作为赋值目标（先用 \`guard\`/\`if … is some(v)\` 窄化，只读访问可用 \`?.\`）`, s.span);
              break;
            }
            // 已知结构体（经 guard 透明投射后）没有该字段：E0339（原先落进笼统的 E0348“类型推不出”，文案误导）
            {
              const host = bareCur.kind === "TypeRef" && bareCur.ctor === "borrow" ? expandTypeAlias(dc, bareCur.inner) ?? bareCur.inner : bareCur;
              const hostName = seg.kind === "field" && host.kind === "TypeName" ? nomName(host) : null;
              const hst = hostName !== null ? dc.in.idx.structs.get(hostName) : undefined;
              if (seg.kind === "field" && hst !== undefined && !hst.members.some((m) => m.kind === "FieldDecl" && m.name === seg.name)) {
                diag(dc, E0339, `类型 \`${hostName}\` 没有字段 \`${seg.name}\``, s.span);
                break;
              }
            }
            if (seg.kind === "field" && bareCur.kind === "TypeName" && dc.state.ctx.typeParams.has(nomName(bareCur))) {
              diag(dc, E0339, `类型形参 \`${lastSeg(bareCur)}\` 不支持直接访问或赋值字段 \`${seg.name}\`（Trait 约束仅提供方法）`, s.span);
              break;
            }
            cur = lvalueType(dc, { ...s.target, path: [seg] }, new Map([[s.target.base, cur]]));
          }
        }
        if (s.op === "=" && s.target.path.length > 0 && s.target.path[s.target.path.length - 1].kind === "index") {
          const prefixPath = s.target.path.slice(0, -1);
          const ct0 = lvalueType(dc, { ...s.target, path: prefixPath }, env);
          const ct = ct0?.kind === "TypeRef" && ct0.ctor === "heap" ? ct0.inner : ct0;
          const lastIdxSeg = s.target.path[s.target.path.length - 1] as Extract<typeof s.target.path[number], { kind: "index" }>;
          const idxTy = synth(dc, lastIdxSeg.index, env);
          const isRangeIdx =
            (lastIdxSeg.index.kind === "BinaryExpr" && (lastIdxSeg.index.op === ".." || lastIdxSeg.index.op === "..=")) ||
            (idxTy?.kind === "TypeName" && (nomName(idxTy) === "Range" || nomName(idxTy) === "RangeInclusive"));
          if (ct?.kind === "TypeName") {
            const tname = nomName(ct);
            // 设计卡 §3.5：用户 `[]=` 经唯一入口 opCallOf
            const sr = opCallOf(dc, ct, "[]=", 3, s.span);
            if (sr.k === "user" || sr.k === "declBad") {
              for (const seg of prefixPath) if (seg.kind === "index") checkIndexExpr(seg.index, env);
              // S5b1-9（台账 D32）：[]= 重载的下标与赋值值是算符调用的实参位（core/01 §1.4 第 1 条
              // “赋值、实参”），按形参类型做兼容检查；`[]=` 返回 void，不读 ret
              checkArgs(null, sr.k === "user" ? sr.params : null, [lastIdxSeg.index, s.value], env, (i) => (i === 0 ? "[]= 下标实参" : "[]= 赋值"));
              return;
            }
            const builtinIndexAssignable =
              tname === "Vec" ||
              tname === "SlotBuf" ||
              tname === "<opaque>" ||
              tname === "Self";
            if (sr.k === "missing" || (sr.k === "builtin" && !builtinIndexAssignable && BUILTIN_HOSTS.has(tname))) {
              diag(dc, E0339, sr.k === "missing" ? missingOpMsg(dc, sr, "[]=", `类型 \`${tname}\` 未实现下标写入运算符 \`@operator("[]=")\``) : `类型 \`${tname}\` 未实现下标写入运算符 \`@operator("[]=")\``, s.span);
            } else if (isRangeIdx) {
              diag(dc, E0339, `内建容器的区间切片返回只读右值视图，不支持作为赋值左值（未实现 \`@operator("[]=")\`）`, s.span);
            }
          } else if (isRangeIdx) {
            diag(dc, E0339, `内建容器的区间切片返回只读右值视图，不支持作为赋值左值`, s.span);
          }
        }
        const lt = lvalueType(dc, s.target, env);
        if (s.op !== "=") {
          const binOp = s.op.slice(0, -1);
          if (lt?.kind === "TypeName") {
            const tname = nomName(lt);
            // 设计卡 §3.5：用户 `op` 经唯一入口 opCallOf
            const cr = opCallOf(dc, lt, binOp, 2, s.span);
            if (cr.k === "user") {
              if (cr.fn.params[0]?.mode === "own") {
                diag(dc, 
                  E0211,
                  `复合赋值 \`${s.op}\` 要求 \`@operator("${binOp}")\` 的接收者为只读 \`self\`（当前为 \`own self\`，触发隐式移动）`,
                  s.span,
                );
              }
              // 台账 D185（设计卡 §3.5，M4）：core/02 §3.1 第 7 条把 `lv op= rhs` 脱糖为 `val __new: T = (*p).<op_method>(rhs)`，
              // 返回按与左值类型的兼容判定（完整实例、别名展开），不再只比头名
              const retOk = cr.ret !== null && compat(dc, lt, cr.ret);
              if (!retOk) {
                diag(dc, 
                  E0339,
                  `复合赋值 \`${s.op}\` 要求 \`@operator("${binOp}")\` 返回非可失败的 \`Self\`（即 \`${showType(dc, lt)}\`）`,
                  s.span,
                );
              }
              // S5b1-9（台账 D32）：op= 重载的右值是算符调用的实参位，按形参类型做兼容检查
              checkArgs(null, cr.params, [s.value], env, () => "op= 右值");
              for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(seg.index, env);
              return;
            }
            if (cr.k === "declBad") {
              check(s.value, OPAQUE, env, "op= 右值");
              for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(seg.index, env);
              return;
            }
            if (cr.k === "missing") {
              diag(dc, E0339, missingOpMsg(dc, cr, binOp, `类型 \`${tname}\` 未实现二元运算符 \`@operator("${binOp}")\`，不能使用 \`${s.op}\``), s.span);
            } else {
              // TEMP(D169 / D172)：内建非数值类型 / 经别名展开的内建类型
              const ltc = expandTypeAlias(dc, lt) ?? lt;
              if (builtinLacksBinaryOp(ltc, binOp)) diag(dc, E0339, `类型 \`${showType(dc, ltc)}\` 不支持内建二元运算符 \`${binOp}\`，不能使用 \`${s.op}\``, s.span);
            }
          } else if (lt !== null) {
            // TEMP(D172)：类型构造器做复合赋值目标（`[N]T`、元组、`T?`、`handle T`、`borrow T` 等）
            if (builtinLacksBinaryOp(lt, binOp)) diag(dc, E0339, `类型 \`${showType(dc, lt)}\` 不支持内建二元运算符 \`${binOp}\`，不能使用 \`${s.op}\``, s.span);
          }
        }
        // 目标类型推不出（S2.1b-4 第 5 步，core/01 §1.4 第 5 条）：已有实体级诊断（E0347 / E0339）→ 已报；
        // 目标是导入的外部成员（根名是导入名，或沿途的类型是外部类型）→ 外部；其余 E0348，不再放行。右值仍按 OPAQUE 判（不叠报）
        if (lt === null) {
          const baseTy = expandTypeAlias(dc, env.get(s.target.base) ?? null);
          const extRoot = dc.in.importedNames.has(s.target.base) || dc.in.importPathSegs.has(s.target.base) ||
            (baseTy?.kind === "TypeName" && resolveTypeName(dc, nomName(baseTy)) === "external");
          if (errReportedAt(dc, s.span)) skip("assign", "reported", siteOf(s.span));
          else if (extRoot) skip("assign", "external", siteOf(s.span));
          else diag(dc, E0348, `赋值目标 \`${s.target.base}\` 的类型在本位置推不出（检查器能力缺口）`, s.span);
        }
        // S5b1-3（第 4 类值位置）：`=`/`op=` 右值走 check——want 为 OPAQUE 时兼容位自退（旧闸同效）
        check(s.value, lt ?? OPAQUE, env, s.op === "=" ? "赋值" : "复合赋值");
        for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(seg.index, env);
        };
        assignBody();
        return;
      }
      case "ReturnStmt":
        if (s.value) {
          // S5b3-1（台账 T7）：返回值的去向就是函数的返回类型 `T ! E`（可失败调用可直接转发）；
          // 字面量定型时 check 剥掉 `! E`；iter 调用（E0349 已报）在 assertCompat 入口跳过
          check(
            s.value,
            dc.state.ctx.ret !== null && dc.state.ctx.retError !== undefined
              ? ({ kind: "TypeResult", ok: dc.state.ctx.ret, error: dc.state.ctx.retError, span: s.span } as TypeExpr)
              : dc.state.ctx.ret,
            env,
            "返回值",
          );
        }
        return;
      case "RaiseStmt": {
        check(s.value, null, env, "raise 值");
        const src = raiseSourceNames(dc, synth(dc, s.value, env));
        if (src !== null) checkErrorChannel(dc, "`raise`", src, s.span);
        return;
      }
      case "DropStmt": check(s.target, null, env, "drop 目标"); return;
      case "ExprStmt": {
        check(s.expr, null, env, "表达式语句");
        commitDiscardedTy(dc, s.expr, env);
        // P-28 附录 C `R1`：丢弃型 `*e` 报 W0305（语句位 if / match 各臂的块尾由 blockLits 与臂的表达式分支各自判）
        warnDiscardedDeref(s.expr);
        return;
      }
      case "GuardStmt":
        // S5b1-5（第 11 类值位置）：guard 条件走 check（assertBool 同效）
        check(s.cond, BOOL, env, "guard 条件");
        bindCond(dc, s.cond, env); // guard 成立后绑定在后续语句可见
        if (!blockDiverges(dc, s.elseBlock, env)) diag(dc, E0338, `guard 的 else 块不发散`, s.elseBlock.span);
        blockLits(s.elseBlock, null, env);
        return;
      case "ForStmt": {
        const iter = s.iter;
        // elemTy：迭代源产出的元素/负载类型（不含绑定注解；双绑定时为二元负载整体）
        let elemTy: TypeExpr | null = null;
        // next/00 §7.2：iter fn 调用只能直接作迭代源，加了括号就不是（`for x in (v.iterate())` 报 E0349，S4 设计 §2 表第 1 处）
        const iterInfo = iter.grouped ? null : iterCallInfo(dc, iter, env);
        const anyOwn = s.itemMode === "own" || s.secondMode === "own" || s.iterMode === "own";
        // `for i in (0..3)` 与不加括号同样是语法区间（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）
        if (iter.kind === "BinaryExpr" && (iter.op === ".." || iter.op === "..=")) {
          const other =
            synth(dc, iter.left, env) ?? inferLiteralTargetType(iter.left) ??
            synth(dc, iter.right, env) ?? inferLiteralTargetType(iter.right);
          // 双绑定时 s.itemType 注解的是下标分量，不驱动端点推导
          const want = (s.second === null ? s.itemType : null) ?? other;
          // S5b1-6：for 区间端点走 check——现行无 compat（gate=false，Int 约束由下方 P-23 判）
          // 区间端点不是 core/01 §1.4 第 1 条的检查位置；§1.1 约束 ⑬ 只给字面量定型
          checkRules(iter.left, want, env);
          checkRules(iter.right, want, env);
          // P-23 §2.3 第 5 条：区间「迭代」（与 `(a..b).iterate()` 同规）要求 T: Int；
          // 端点同为可判字面量种类（char/bool 等非 Int）同样 fail-closed
          // 台账 D38：两个端点同为 `Range<T>` 的 `T`（next/10 第 42、210 行），非字面量端点的类型同样须满足 `Int`
          const badEnd = [iter.left, iter.right]
            .map((x) => (x.kind === "LiteralExpr" ? null : synth(dc, x, env)))
            .find((t) => t !== null && !satisfiesCandidateSet(dc, t, INT_SET, dc.state.ctx.typeParamSets));
          if (want !== null && !satisfiesCandidateSet(dc, want, INT_SET, dc.state.ctx.typeParamSets)) {
            diag(dc, E0515, `区间端点类型 \`${typeHeadName(want)}\` 不满足 \`Int\` 约束`, iter.span);
          } else if (badEnd !== undefined && badEnd !== null) {
            diag(dc, E0515, `区间端点类型 \`${typeHeadName(badEnd)}\` 不满足 \`Int\` 约束`, iter.span);
          } else if (
            want === null &&
            ((iter.left.kind === "LiteralExpr" && iter.left.litKind !== "int") ||
              (iter.right.kind === "LiteralExpr" && iter.right.litKind !== "int"))
          ) {
            diag(dc, E0515, `区间端点类型不满足 \`Int\` 约束（区间迭代仅支持整数端点）`, iter.span);
          }
          elemTy = want;
          // S5e（覆盖不变式）：端点与区间节点定型——两端点同为 `Range<T>` 的 `T`（next/10 表 1），顶层 for 区间无约束时
          // 按现行取 i64（S5 设计 §4 表第 12 类、附录 T S5-T3）
          {
            const rt = want ?? I64;
            for (const ep of [iter.left, iter.right]) {
              if (probing() || ep.ty !== undefined) continue;
              if (ep.kind === "LiteralExpr") commitTy(dc, ep, literalTyOf(dc, ep, rt, ep.span));
              else synth(dc, ep, env);
            }
            commitTy(dc, iter, { kind: "TypeName", path: [iter.op === ".." ? "Range" : "RangeInclusive"], segArgs: [[rt]], span: iter.span } as TypeExpr);
          }
        } else if (iterInfo !== null) {
          // B-α：iter fn 调用作 for 源记入注解——desugar 宿主归一化与 gen 元数判定只消费本表
          effect(() => { (s as { iterFn?: { binary: boolean } }).iterFn = { binary: iterInfo.binary }; });
          // P-23 §2.3：`iter fn` 调用仅可作为借用 for 迭代源——own 位与元数不配一律拒绝
          const callee = (iter as Extract<Expr, { kind: "CallExpr" }>).callee as Extract<Expr, { kind: "FieldExpr" }>;
          if (anyOwn) {
            diag(dc, E0211, `\`iter fn\` 调用（\`${callee.name}\`）不是值，不能作消费式遍历的迭代源`, iter.span);
          }
          // §2.3 第 7 条：`for x: IntType in (a..b).iterate()` 注解穿透 iterate 向区间字面量传期望类型
          const hint =
            (iterInfo.hostKey === "Range" || iterInfo.hostKey === "RangeInclusive") && s.second === null
              ? s.itemType
              : null;
          // S5b1-6：iterate 调用目标走 check——提示类型仅驱动字面量定向（gate=false 同旧无 compat）
          // 提示类型只向区间字面量传（P-23 §2.3 第 7 条），不是兼容位
          checkRules(callee.target, hint, env);
          // Range<T> 的 iterate 要求 T: Int（§2.3 第 5 条）
          if ((iterInfo.hostKey === "Range" || iterInfo.hostKey === "RangeInclusive") && iterInfo.payloadTy !== null) {
            if (!satisfiesCandidateSet(dc, iterInfo.payloadTy, INT_SET, dc.state.ctx.typeParamSets)) {
              diag(dc, E0515, `区间迭代要求元素类型满足 \`Int\` 约束，实际为 \`${showType(dc, iterInfo.payloadTy)}\``, iter.span);
            }
          }
          // 负载元数配对（§2.3 第 3 条）：声明返回顶层元组 ↔ 双绑定；非顶层元组 ↔ 单绑定
          if (iterInfo.binary && s.second === null) {
            diag(dc, E0345, `\`iter fn ${callee.name}\` 声明为二元负载，须双绑定（\`for i, x in ${"c." + callee.name + "()"}\`）`, iter.span);
          } else if (!iterInfo.binary && s.second !== null) {
            diag(dc, E0345, `\`iter fn ${callee.name}\` 声明为一元负载，只能单绑定`, iter.span);
          }
          elemTy = iterInfo.payloadTy;
        } else {
          check(iter, null, env, "for 迭代源");
          // 二次复验 R-B3：迭代源须可证（`for x in v.foo` 不能绑 OPAQUE 蒙混）
          const it0 = synth(dc, iter, env);
          if (it0 === null && !literalOnly(iter)) reportUnprovable(dc, null, iter, env, "for 迭代源");
          // P-23 §2.3 第 5 条：迭代源类型因未声明类型名等原因未解析 → E0348（fail-closed）
          const rt = expandTypeAlias(dc, it0);
          const ru = rt?.kind === "TypeRef" ? (expandTypeAlias(dc, rt.inner) ?? rt.inner) : rt;
          const unresolvedSrc = ru !== null && ru !== undefined && unknownTypeName(dc, ru);
          if (unresolvedSrc) {
            diag(dc, E0348, `for 迭代源类型 \`${showType(dc, ru)}\` 无法解析（未声明的类型名）`, iter.span);
          }
          // R3-M2：可迭代性是肯定条件——已知不可迭代的类型按 E0345 拦
          // （`([]u8)?` 未窄化、`bool`/数值、已知 struct/enum、泛型类型形参、无 iterate 的容器）
          // own 形态源的类型判定由下方第 4 条专属报文承担（span 去重只留首条，避免双报）
          // 迭代源含 iter fn 调用（分组 `(v.iterate())` 等，括号透明的条文例外）时 E0349 已报，不再按它的值类型判可迭代（级联，台账 D27）
          if (it0 !== null && elemOf(dc, it0) === null && !unresolvedSrc && !anyOwn && !mayBeIterable(dc, it0) && !containsIterCall(dc, iter, env)) {
            diag(dc, E0345, `类型 \`${showType(dc, expandTypeAlias(dc, it0) ?? it0)}\` 不可迭代（for 迭代源须为区间、数组/切片、Vec、str 或拥有 \`iter fn iterate\` 的容器）`, iter.span);
          }
          elemTy = elemOf(dc, it0);
          // P-23 §2.3 第 5 条：Range<T>/RangeInclusive<T> 隐式遍历（`for x in r`）同 `r.iterate()`，要求 T: Int
          if (ru?.kind === "TypeName" && (nomName(ru) === "Range" || nomName(ru) === "RangeInclusive") && elemTy !== null) {
            if (!satisfiesCandidateSet(dc, elemTy, INT_SET, dc.state.ctx.typeParamSets)) {
              diag(dc, E0515, `区间迭代要求元素类型满足 \`Int\` 约束，实际为 \`${showType(dc, elemTy)}\``, iter.span);
            }
          }
        }
        // P-23 §2.3 第 3 条：双绑定只许配二元 `iter fn` 负载——非 iter 源（含元组元素容器）一律拒
        // （own 双绑定已按第 4 条报 E0211，此处不级联）
        if (s.second !== null && iterInfo === null && !anyOwn) {
          diag(dc, E0345, `for 双绑定要求迭代源为二元 \`iter fn\` 调用（如 \`c.enumerate()\`）`, s.span);
        }
        // P-23 §2.3 第 4 条：消费式遍历唯一合法形态 = 单绑定 `for own x in own c`，
        // c 经至多一层 heap 脱壳后为 Vec<T> 或 [N]T；借用视图位报 E0211、其余报 E0345
        if (anyOwn && iterInfo === null) {
          if (!(s.itemMode === "own" && s.second === null && s.iterMode === "own")) {
            diag(dc, E0211, `消费式遍历须写 \`for own x in own c\`（own 须同时出现在绑定与迭代源两处，且不支持双绑定）`, s.span);
          } else {
            const ct = expandTypeAlias(dc, synth(dc, iter, env) ?? null);
            const unwrapped = ct?.kind === "TypeRef" && ct.ctor === "heap" ? (expandTypeAlias(dc, ct.inner) ?? ct.inner) : ct;
            const isVecOrArr =
              (unwrapped?.kind === "TypeName" && nomName(unwrapped) === "Vec") || unwrapped?.kind === "TypeArray";

            // 借用视图 = []T、str、literal；[N]T 是值容器属合法 own 源；
            // String 是值类型但非消费式序列容器——按 §2.3 第 4 条归 E0345
            const isViewSrc =
              unwrapped?.kind === "TypeSlice" ||
              (unwrapped?.kind === "TypeName" && (nomName(unwrapped) === "str" || nomName(unwrapped) === "literal"));
            if (unwrapped !== null && unwrapped !== undefined && !isVecOrArr) {
              if (isViewSrc) {
                diag(dc, E0211, `借用视图（\`${showType(dc, unwrapped)}\`）不能作消费式遍历迭代源`, iter.span);
              } else {
                diag(dc, E0345, `消费式遍历的迭代源须为 \`Vec<T>\` 或 \`[N]T\`（含 heap 包装），实际为 \`${showType(dc, unwrapped)}\``, iter.span);
              }
            }
          }
        }
        const inner = new Map(env);
        if (s.second !== null) {
          // §7.4：双绑定解构 iter fn（如 `c.enumerate()`）产出的二元负载 (index, item)；
          // 绑定注解标注解构后分量，不与负载整体比较
          const el = elemTy !== null ? (expandTypeAlias(dc, elemTy) ?? elemTy) : null;
          if (el !== null && el.kind === "TypeTuple" && el.items.length === 2) {
            const [idxT, valT] = el.items as [TypeExpr, TypeExpr];
            if (s.itemType !== null && !compat(dc, s.itemType, idxT)) {
              diag(dc, E0345, `for 第一绑定注解 \`${showType(dc, s.itemType)}\` 与负载下标类型 \`${showType(dc, idxT)}\` 不相容`, s.span);
            }
            if (s.secondType !== null && !compat(dc, s.secondType, valT)) {
              diag(dc, E0345, `for 第二绑定注解 \`${showType(dc, s.secondType)}\` 与负载元素类型 \`${showType(dc, valT)}\` 不相容`, s.span);
            }
            inner.set(s.item, s.itemType ?? idxT);
            inner.set(s.second, s.secondType ?? valT);
          } else if (el === null) {
            inner.set(s.item, s.itemType ?? OPAQUE);
            inner.set(s.second, s.secondType ?? OPAQUE);
          } else {
            // 已知非二元负载配双绑定的诊断已在上方配对检查处发出——不再级联，绑 OPAQUE
            inner.set(s.item, OPAQUE);
            inner.set(s.second, OPAQUE);
          }
        } else {
          // 单绑定：注解标注元素本身——R5-B8/Q2：与 `val` 标注同规则，元素类型须相容
          if (s.itemType !== null && elemTy !== null && !compat(dc, s.itemType, elemTy)) {
            diag(dc, E0345, `for 绑定注解 \`${showType(dc, s.itemType)}\` 与迭代元素类型 \`${showType(dc, expandTypeAlias(dc, elemTy) ?? elemTy)}\` 不相容`, s.itemType.span ?? s.span);
          }
          inner.set(s.item, s.itemType ?? elemTy ?? OPAQUE); // 元素类型推不出按 OPAQUE，避免对绑定名下报 E0312
        }
        // S2.1b-4 第 2 步（台账 D44）：循环绑定类型写到 Core 节点，借用检查读它，不再自己下钻宿主类型
        effect(() => {
          const tyOfBind = (n: string): TypeExpr | undefined => {
            const t = inner.get(n);
            return t === undefined || tyHasOpaque(t) ? undefined : (normalizeTy(dc, t) ?? t);
          };
          const w = s as { itemTy?: TypeExpr; secondTy?: TypeExpr };
          w.itemTy = tyOfBind(s.item);
          w.secondTy = s.second !== null ? tyOfBind(s.second) : undefined;
        });
        blockLits(s.body, null, inner);
        return;
      }
      case "WhileStmt": {
        // S5b1-5（第 11 类值位置）：while 条件走 check（assertBool 同效）
        check(s.cond, BOOL, env, "while 条件");
        const bodyEnv = new Map(env);
        bindCond(dc, s.cond, bodyEnv); // `while x is P` 绑定在循环体可见
        blockLits(s.body, null, bodyEnv);
        return;
      }
      case "RcheckStmt": {
        // next/05 §5.1：围栏清单里的名字是被借的根对象，必须是已声明的绑定；围栏内由它们取出的 guard 只读（E0326），不得出围栏（E0227）
        const roots = new Map<string, TypeExpr | undefined>();
        for (const n of s.names) {
          if (!env.has(n)) diag(dc, E0347, `\`rcheck\` 围栏清单里的 \`${n}\` 没有声明`, s.span);
          else roots.set(n, env.get(n));
        }
        const fence: Fence = { roots };
        const saved = dc.state.ctx;
        dc.state.ctx = { ...dc.state.ctx, fences: [...(dc.state.ctx.fences ?? []), fence] };
        try { blockLits(s.body, null, env); } finally { dc.state.ctx = saved; }
        return;
      }
      case "MaskStmt": case "UncheckStmt":
        blockLits(s.body, null, env);
        return;
      default: return;
    }
  }

  /**
   * 只读 guard 形参不接受 `mut` 授权（next/05 §4.1，P20-R8）：`mut g: borrow T` 无意义（`borrow T` 不能经 `mut` 授权写），报 E0106；
   * `borrow T` 形参只允许默认只读借入或 `own` 易主。`borrow(mut) T` 的 `mut` / `own` 授权照常。函数与闭包形参共用这一处
   */
  const checkGuardParamModes = (params: readonly Param[]): void => {
    for (const p of params) {
      if (p.mode !== "mut" || p.type === null) continue;
      const t = expandTypeAlias(dc, p.type);
      if (t?.kind === "TypeRef" && t.ctor === "borrow" && !t.params.includes("mut")) {
        diag(dc, E0106, `形参 \`${p.name}\`：只读 guard \`borrow T\` 不能经 \`mut\` 授权写——写权限随 \`borrow(mut) T\`；\`borrow T\` 形参只允许默认只读借入或 \`own\` 易主（next/05 §4.1，P20-R8）`, p.span);
      }
    }
  };

  const visitFn = (
    d: FnDecl,
    selfType: TypeExpr | null = null,
    outerTypeParams: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
    outerTypeParamSets: ReadonlyMap<string, CandSet> = new Map(),
    outerConstParams: ReadonlyMap<string, TypeExpr> = new Map(),
  ): void => {
    const env = new Map<string, TypeExpr>();
    checkGuardParamModes(d.params);
    const nextConstParams = extractConstParams(dc, d.typeParams, outerConstParams);
    for (const [cpName, cpTy] of nextConstParams) env.set(cpName, cpTy);
    for (const p of d.params) if (p.type !== null) env.set(p.name, p.type);
    if (selfType !== null) env.set("self", selfType);
    const saved = dc.state.ctx;
    const savedActiveSets = dc.state.activeCandidateSets;
    dc.state.ctx = {
      ret: d.ret?.type ?? null,
      retError: d.ret?.error ?? undefined,
      nullableRet: nullableRetOf(dc, d.ret?.type ?? null),
      typeParams: extractBounds(dc, d.typeParams, outerTypeParams),
      typeParamSets: extractCandidateSets(dc, d.typeParams, outerTypeParamSets, false),
      constParams: nextConstParams,
      selfImpl: selfType !== null && !outerTypeParams.has("Self") ? selfType : null,
    };
    dc.state.activeCandidateSets = dc.state.ctx.typeParamSets;
    if (d.ret !== null) env.set("result", d.ret.type);
    for (const c of d.contracts) {
      // S5b1-5（第 11/7 类值位置）：契约子句按条件位判 bool；requires else 值走 check
      check(c.expr, BOOL, env, "契约子句");
      if (c.kind === "RequiresClause" && c.elseExpr) check(c.elseExpr, null, env, "requires else");
    }
    if (d.body !== null) {
      checkReturnExits(dc, d.name, d.ret?.type ?? null, d.body, d.span, env, d.isIter === true);
      blockLits(d.body, null, env);
    }
    dc.state.ctx = saved;
    dc.state.activeCandidateSets = savedActiveSets;
  };

  /** G3d / R9-m2：字段默认值在声明位按字段类型定向校验（E0345/E0313/E0347），结构体字段与记录变体字段共用；
      同时让默认式里的泛型调用留下实例化注解供 gen 发射字典 */
  const checkFieldDefault = (m: FieldDecl, typeParams: readonly TypeParam[]): void => {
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
    check(m.default, m.type, new Map(), "字段默认值");
  };

  const seenOperators = new Set<string>();
  const seenTraitImpls = new Set<string>();
  const seenEqSources = new Set<string>();

  for (const d of dc.in.file.items) {
    if (d.kind === "FnDecl") {
      if (d.attrs.some((a) => a.name === "operator")) {
        diag(dc, E0112, `\`@operator\` 只允许标注在 \`impl\` 或 \`trait\` 成员函数上，禁止标注在自由函数 \`${d.name}\` 上`, d.span);
      }
      visitFn(d);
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
        // S5b1-5（第 11 类值位置）：invariant 表达式按条件位判 bool
        for (const e of invExprs) check(e, BOOL, invEnv, "invariant 子句");
        dc.state.ctx = saved;
      }
      for (const m of d.members) {
        // S5b1-5（第 2 类值位置）：成员常量初值走 check——按声明类型兼容
        if (m.kind === "ConstDecl") check(m.value, m.type, new Map(), "常量初值");
        if (m.kind === "FieldDecl") checkFieldDefault(m, d.typeParams);
      }
    } else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
      // R9-m2：记录变体的字段默认值与结构体字段默认值走同一项检查（core/01 §1.4 检查位置）
      const tps = d.kind === "EnumDecl" ? d.typeParams : [];
      for (const v of d.variants) for (const f of v.recordPayload ?? []) checkFieldDefault(f, tps);
    } else if (d.kind === "ImplDecl") {
      // S1.4c-1：E0513_ORPHAN_IMPL 孤儿规则（单文件与包级通用：内建固有 impl / 自动派生标记 trait / 内建×内建）
      if (d.forType === null) {
        const tname = nomName(d.target);
        if (NOMINAL_BUILTIN_TYPES.has(tname)) {
          diag(dc, E0513, `禁止为内建名义类型 \`${tname}\` 编写固有 impl（孤儿规则，next/01 §1.4）`, d.span);
        }
      } else {
        const trName = nomName(d.target);
        if (AUTO_MARKER_TRAITS.has(trName)) {
          diag(dc, E0513, `自动派生标记 trait \`${trName}\` 由编译器封闭推导，禁止手写 impl（next/01 §4.1）`, d.span);
        } else if (BUILTIN_TRAITS.has(trName)) {
          const ft = d.forType;
          const isBuiltinTarget =
            ft.kind === "TypeSlice" ||
            ft.kind === "TypeArray" ||
            ft.kind === "TypeTuple" ||
            (ft.kind === "TypeName" &&
              (SCALARS.has(nomName(ft)) ||
                nomName(ft) === "str" ||
                nomName(ft) === "literal" ||
                NOMINAL_BUILTIN_TYPES.has(nomName(ft))));
          if (isBuiltinTarget) {
            diag(dc, E0513, `孤儿 impl：内建 trait \`${trName}\` 与内建目标类型 \`${typeHeadName(ft)}\` 均非当前包定义（next/01 §1.4）`, d.span);
          }
        }
      }
      // S1.3 验收 M3：`impl Trait for C` 的 self 定型为 for 后的具体类型（d.target 是 trait 名）
      const selfT: TypeExpr =
        d.forType ??
        ({ kind: "TypeName", path: [...d.target.path], segArgs: d.target.segArgs.map((a) => [...a]), span: d.target.span, declKey: d.target.declKey, declSegs: d.target.declSegs } as TypeExpr);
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
      // S1-7：错误类型的 impl 禁止定义合成方法族（除 `message` 可覆写）；命中即 E0218
      const ownerDecl = dc.in.idx.enums.get(nomName(d.target));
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
          if (illegalTarget(me.target) || me.malformed !== null) {
            const why = me.malformed !== null ? `（${me.malformed}）` : "（裸形参/dyn/不可匹配形态不允许作 impl 目标，P-24 IT-1…9）";
            diag(dc, E0516, `impl 目标 \`${showType(dc, me.forType)}\` 不是合法实现目标${why}`, d.target.span);
          } else if (me.target.k === "t") {
            const hd = dc.in.idx.structs.get(me.target.name) ?? dc.in.idx.onlyEnums.get(me.target.name);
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
            if (m.kind === "FnDecl" && isDropHook(m, hostOfImpl(d)) && !isDropTgtOk) {
              diag(dc, E0517, `drop 只能定义在非泛型目标或「每个实参都是互不相同的 impl 形参」的目标上（\`${showType(dc, me.forType)}\` 是特化目标，next/01 §1.5 IT-7）`, m.span);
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
          const implTraitMember = d.forType !== null ? traitMemberOf(dc.in.idx.traits.get(nomName(d.target)), m) : null;
          validateOperatorMethod(dc, m, ownerName, selfT, seenOperators, implKey, implTraitMember);
          if (operatorOf(m, implTraitMember) === "==") {
            if (seenEqSources.has(implKey)) {
              diag(dc, E0317, `类型 \`${ownerName}\` 重复定义了相等比较（\`@operator("==")\` 与 \`impl Eq\` 冲突）`, m.span);
            }
            seenEqSources.add(implKey);
          }
          visitFn(m, selfT, implBounds, implSets, implConstParams);
        } else if (m.kind === "ConstDecl") {
          // S5b1-6（第 2 类值位置）：impl 成员常量初值走 check——按声明类型兼容
          check(m.value, m.type, new Map(), "常量初值");
        }
      }
      if (d.forType !== null) checkTraitImpl(d, dc.in.idx, (code, msg, span, fix?: string) => diag(dc, code, msg, span, fix), (n) => dc.in.importedNames.has(n));
    } else if (d.kind === "TraitDecl") {
      const trBounds = extractBounds(dc, d.typeParams);
      // R8：trait 默认体内 `self.q()`——self 绑定为 Self 类型，Self 以本 trait 为 bound，
      // `findTraitBoundMethod("Self",…)` 沿 bound 解析成员
      trBounds.set("Self", new Set([uOf(dc, d.name)]));
      const selfTy: TypeExpr = { kind: "TypeName", path: ["Self"], segArgs: [[]], span: d.span };
      const trSets = extractCandidateSets(dc, d.typeParams, undefined, false);
      const trConstParams = extractConstParams(dc, d.typeParams);
      for (const m of d.members) {
        if (m.kind === "FnDecl" && dropMemberKind(m, "trait") === "illegal") {
          diag(dc, E0228, `\`drop\` 成员非法：${dropIllegalReason(m, "trait")}`, m.span);
        }
        if (m.kind === "FnDecl") {
          validateOperatorMethod(dc, m, "Self", null, null);
          visitFn(m, m.params.some((p) => p.isSelf) ? selfTy : null, trBounds, trSets, trConstParams);
        }
      }
    } else if (d.kind === "ConstDecl") {
      // S5b1-6（第 2 类值位置）：顶层常量初值走 check——按声明类型兼容（core/01 §1.4 检查位）
      check(d.value, d.type, new Map(), "常量初值");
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
      }
      if (hasTls || isThreadLocal) {
        const innerTy = isThreadLocal ? (stTy.segArgs[stTy.segArgs.length - 1]?.[0] ?? null) : stTy;
        if (innerTy !== null && domainBoundType(dc.in.predIx, innerTy) === "yes") {
          diag(dc, 
            E0713,
            `\`ThreadLocal\` 静态项 \`${d.name}\` 的载荷类型 \`${typeHeadName(innerTy)}\` 含 \`DomainBound\` 域绑定类型，禁止存入线程局部存储`,
            d.span,
          );
        }
      }
      // S5b1-6（第 2 类值位置）：static 初值走 check——按声明类型兼容
      check(d.value, d.type, new Map(), "static 初值");
    } else if (d.kind === "BlueprintAssert") {
      // 台账 D65：蓝图测试围栏的单行断言 `expr => expected` / `expr => err(E)` 的表达式是值位置，与测试块里的语句同样定型。
      // 左侧无期望类型；右侧的期望值按左侧的成功类型（`T ! E` 取 `T`）检查。`err(E)` 的类型名由 jrt 比较运行期标签，这里不另查
      check(d.expr, null, new Map(), "蓝图断言");
      if (d.expected !== null) {
        const lt = expandTypeAlias(dc, synth(dc, d.expr, new Map()));
        check(d.expected, lt === null ? OPAQUE : lt.kind === "TypeResult" ? lt.ok : lt, new Map(), "蓝图断言的期望值"); // 左侧推不出时不再级联
      }
    } else if (d.kind === "BlueprintTestBlock") {
      // surface/02 §3：测试块体按 `-> void!` 函数体处理——`?` 传播出的错误即该测试失败，错误通道是 AnyError
      const savedCtx = dc.state.ctx;
      dc.state.ctx = { ...dc.state.ctx, retError: { kind: "ErrorAny", explicit: false, span: d.span } as ErrorSpec, nullableRet: "no" };
      blockLits(d.body, null, new Map());
      dc.state.ctx = savedCtx;
    } else if (d.kind === "SpinFnDecl") {
      blockLits(d.body, null, new Map());
    }
  }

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

  // R8：泛型实例化结算——多趟归并后仍是占位（合一始终落空）的实参槽不可运行，
  // 按 §10.7 第 2 项以 E0345 收口（`nn()`、`p.mm<T>()`、`W.az()` 未定向 T）
  const undetSeen = new Set<string>();
  const reportUndet = (e: Expr, ph: readonly boolean[] | undefined): void => {
    if (ph === undefined || !ph.some((x) => x)) return;
    const key = `${e.span.file}:${e.span.startLine}:${e.span.startCol}:${e.kind}`;
    if (undetSeen.has(key)) return;
    undetSeen.add(key);
    diag(dc, E0345, "调用的泛型实参无法从实参与期望类型推出（存在始终未定的类型形参）", e.span);
  };
  // ph 对齐 [implArgs, dictArgs]——impl 层占位只在「形参是目标模式变量且匹配未绑定」
  // 时记入（`W.az()` 的 T 无来源）；具体 impl 的 tpPos 回退槽不记
  for (const [e, n] of dc.ledger.callInst) reportUndet(e, n.ph);
  for (const [e, n] of dc.ledger.ctorInst) reportUndet(e, n.ph);
  for (const [e, msg] of dc.ledger.assocAmbig) {
    if (dc.ledger.assocOverlap.has(e)) continue;
    if (dc.ledger.callInst.get(e)?.v.implId === undefined) diag(dc, E0518, msg, e.kind === "CallExpr" ? e.callee.span : e.span);
  }

  // R9-M5（next/01 §3.4）：泛型函数名作值而没有经 fn 期望类型实例化（无注解）——前导无从补，拒绝
  {
    const genericFns = new Set([...dc.in.idx.fns.values()].filter((f) => f.typeParams.length > 0).map((f) => f.name));
    const scan = (body: unknown, bound: ReadonlySet<string>): void => {
      const walk = (x: unknown, calleeSkip: unknown): void => {
        if (Array.isArray(x)) { for (const y of x) walk(y, calleeSkip); return; }
        if (x === null || typeof x !== "object") return;
        const o = x as Record<string, unknown>;
        if (o.kind === "IdentExpr" && x !== calleeSkip && typeof o.name === "string" && genericFns.has(o.name) && !bound.has(o.name)) {
          if (!dc.ledger.callInst.has(x as Expr) && !errReportedAt(dc, (x as Expr).span)) {
            diag(dc, E0345, `泛型函数 \`${o.name}\` 作值须进入 fn 类型位置，由期望类型确定类型实参`, (x as Expr).span);
          }
          return;
        }
        for (const k of Object.keys(o)) {
          if (NON_CHILD_KEYS.has(k)) continue;
          walk(o[k], o.kind === "CallExpr" ? o.callee : null);
        }
      };
      walk(body, null);
    };
    const boundNames = (fn: FnDecl): Set<string> => {
      const s = new Set<string>(fn.params.map((p) => p.name));
      const col = (x: unknown): void => {
        if (Array.isArray(x)) { for (const y of x) col(y); return; }
        if (x === null || typeof x !== "object") return;
        const o = x as Record<string, unknown>;
        if ((o.kind === "VarStmt" || (typeof o.kind === "string" && (o.kind.endsWith("Pattern") || o.kind === "ClosureParam"))) && typeof o.name === "string") s.add(o.name);
        for (const k of Object.keys(o)) if (!NON_CHILD_KEYS.has(k)) col(o[k]);
      };
      col(fn.body);
      return s;
    };
    for (const it of dc.in.file.items) {
      if (it.kind === "FnDecl" && it.body !== null) scan(it.body, boundNames(it));
      if (it.kind === "ImplDecl") for (const m of it.members) if (m.kind === "FnDecl" && m.body !== null) scan(m.body, boundNames(m));
    }
  }

  // S5e（覆盖不变式，S5 设计 §4 表第 10 类）：类型里内嵌的常量表达式（数组长度 `[N]T`、`[1 + 2]T`、`[sizeof<U>()]T`，
  // 常量实参 `W<(2 + 2)>`）也是值位置，期望类型为 `isize` 或对应常量形参的类型。它们的取值规则（E0344 等）由常量求值
  // 判定，这里只把类型写上：常量形参取其声明类型，全局 / 关联常量取其声明类型，整数字面量与算术按 `isize`，其余按 synth
  {
    const constTyOf = (name: string, cps: ReadonlyMap<string, TypeExpr>): TypeExpr | null =>
      cps.get(name) ?? dc.in.idx.constDecls.get(name)?.type ?? null;
    const typeConstExpr = (x: Expr, want: TypeExpr, cps: ReadonlyMap<string, TypeExpr>): void => {
      if (x.ty !== undefined) return;
      let t: TypeExpr | null = null;
      if (x.kind === "IdentExpr") t = constTyOf(x.name, cps);
      else if (x.kind === "LiteralExpr" && x.litKind === "int") t = want;
      else if (x.kind === "UnaryExpr" && x.op === "-") { typeConstExpr(x.operand, want, cps); t = x.operand.ty ?? want; }
      else if (x.kind === "BinaryExpr") {
        typeConstExpr(x.left, want, cps);
        typeConstExpr(x.right, want, cps);
        t = x.left.ty ?? want;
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

  return dc.ledger.out;
}

/** 无实参的单段类型名；`W<T>` 与 `Self.X` 都不是。 */
function bareTypeName(t: TypeExpr): string | null {
  if (t.kind !== "TypeName" || t.path.length !== 1) return null;
  if ((t.segArgs[0]?.length ?? 0) !== 0) return null;
  return t.path[0] ?? null;
}

/**
 * 与 impl 的 for 类型同一写法，或（仅当 for 类型本身无实参时）裸属主名。
 * `impl<T> Mk for W<T>` 里写 `W<T>` 是 Self；写裸 `W` 不是。
 */
function isSelfType(t: TypeExpr, selfName: string | null, forType: TypeExpr | null): boolean {
  if (t.kind !== "TypeName") return false;
  const bare = bareTypeName(t);
  if (bare === "Self") return true;
  if (forType !== null && keyOf(t) === keyOf(forType)) return true;
  return bare !== null && bare === selfName && forType !== null && bareTypeName(forType) === selfName;
}

/** 签名节点规范化：Self 与 for 类型递归折成同一记号；投影先于 Self 判定。深度有上限。 */
function keyNorm(
  x: unknown,
  selfName: string | null,
  assoc: ReadonlyMap<string, TypeExpr>,
  forType: TypeExpr | null,
  depth: number,
): string {
  if (depth > 64) return "?";
  if (x === null || x === undefined) return "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map((y) => keyNorm(y, selfName, assoc, forType, depth + 1)).join(",")}]`;
  const t = x as TypeExpr;
  if (t.kind === "TypeName") {
    if (t.path.length === 2 && (t.path[0] === "Self" || t.path[0] === selfName)) {
      const bound = assoc.get(t.path[1] ?? "");
      if (bound !== undefined) return keyNorm(bound, selfName, assoc, forType, depth + 1);
    }
    if (isSelfType(t, selfName, forType)) return `Self:=${selfName ?? "?"}`;
  }
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k)).sort().map((k) => `${k}:${keyNorm(o[k], selfName, assoc, forType, depth + 1)}`).join(",")}}`;
}

/** 签名比较：序列化时将 trait 侧的 Self 与「写出来等于 for 类型」的写法归一；
 *  `Self.X` / `Owner.X` 关联类型投影经 impl `type X = T` 绑定解析到具体类型 */
function sigKey(t: TypeExpr | null, selfName: string | null, assoc: ReadonlyMap<string, TypeExpr>, forType: TypeExpr | null): string {
  if (t === null) return "void";
  return keyNorm(t, selfName, assoc, forType, 0);
}

/** 形参/返回签名形状兼容（不含契约；契约由里氏校验另查） */
function sigCompat(
  traitM: FnDecl,
  implM: FnDecl,
  ownerName: string,
  assoc: ReadonlyMap<string, TypeExpr>,
  forType: TypeExpr | null,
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
    if (sigKey(tp.type, ownerName, assoc, forType) !== sigKey(ip.type, ownerName, assoc, forType)) return false;
  }
  const tr = traitM.ret === null ? "void" : sigKey(traitM.ret.type, ownerName, assoc, forType);
  const ir = implM.ret === null ? "void" : sigKey(implM.ret.type, ownerName, assoc, forType);
  return tr === ir;
}

const contractKeys = (m: FnDecl, kind: "RequiresClause" | "EnsuresClause"): string[] =>
  m.contracts.filter((c) => c.kind === kind).map((c) => keyOf(c.expr));

/** 顶层 `&&` 合取拆分（`a && b` → [a, b]） */
function conjuncts(e: Expr): Expr[] {
  return e.kind === "BinaryExpr" && e.op === "&&" ? [...conjuncts(e.left), ...conjuncts(e.right)] : [e];
}

/** 字面量 `true`：任何前置条件集都蕴含它，永不构成加严 */
const isTrueLit = (e: Expr): boolean => e.kind === "LiteralExpr" && e.litKind === "bool" && e.value === "true";

/** `x >= 5` / `5 <= x` / `x == 5` 归一为 {lhs, dir, val}（无证明器时的轻量蕴含域）。
 *  整数域按裁定折算：`x > K ≡ x >= K+1`、`x < K ≡ x <= K-1`；浮点严格序保留 gt/lt。 */
interface RelBound { readonly lhs: string; readonly dir: "ge" | "le" | "eq" | "gt" | "lt"; readonly val: number }
function numLit(e: Expr): { readonly v: number; readonly isInt: boolean } | null {
  if (e.kind === "LiteralExpr" && (e.litKind === "int" || e.litKind === "float")) return { v: Number(e.value), isInt: e.litKind === "int" };
  // S4 设计 §2 表第 4 处：负号直接作用于整数字面量（操作数没加括号）
  if (e.kind === "UnaryExpr" && e.op === "-" && e.operand.kind === "LiteralExpr" && !e.operand.grouped && e.operand.litKind === "int") return { v: -Number(e.operand.value), isInt: true };
  return null;
}
function relBound(e: Expr): RelBound | null {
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
function boundImplies(a: RelBound, b: RelBound): boolean {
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
function clauseImplies(a: Expr, b: Expr): boolean {
  return conjuncts(b).every((bc) => singleImplies(a, bc));
}
function singleImplies(a: Expr, b: Expr): boolean {
  if (isTrueLit(b)) return true;
  if (keyOf(a) === keyOf(b)) return true;
  const ba = relBound(a), bb = relBound(b);
  return ba !== null && bb !== null && boundImplies(ba, bb);
}

/** 可证明的"不满足"（E0508 用）：同 lhs 关系域上 i 的界不覆盖 t 的界 → i 必不蕴含 t */
function provablyNotImplies(i: Expr, t: Expr): boolean {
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
function checkTraitImpl(
  d: ImplDecl,
  idx: DeclIndex,
  diag: (code: FixCode, msg: string, span: SourceSpan) => void,
  isImported: (name: string) => boolean,
): void {
  const tname = nomName(d.target);
  const tr = idx.traits.get(tname);
  if (tr === undefined) {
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
  // S1-10：impl 内 `type X = T` 关联类型绑定（签名中 `Self.X` / `Owner.X` 投影经它解析）
  const assoc = new Map<string, TypeExpr>();
  for (const m of d.members) if (m.kind === "AssocTypeBinding") assoc.set(m.name, m.bound);
  // `delegate Trait to self.x` 合成整个协议（impl 块内或目标类型结构体内均可声明）
  const delegated = d.members.some((m) => m.kind === "DelegateClause" && nomName(m.target) === tname)
    || idx.structs.get(ownerName)?.members.some((m) => m.kind === "DelegateClause" && nomName(m.target) === tname) === true;
  for (const mem of tr.members) {
    if (mem.kind === "AssocTypeDecl") {
      // S1-10：trait 的每个关联类型须在 impl 中有绑定（delegate 合成的协议整体豁免）
      if (!assoc.has(mem.name) && !delegated) {
        diag(E0511, `\`impl ${tr.name} for ${ownerName}\` 缺关联类型 \`${mem.name}\` 的绑定（写 \`type ${mem.name} = …\`）`, d.span);
      }
      continue;
    }
    if (mem.kind !== "FnDecl") continue;
    // P-24/R8：Type 自身方法兜底按实体级目标匹配（`impl<T> W<T>` 的方法覆盖 `impl A for W<i32>`）
    const cand = d.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem.name)
      ?? inherentProviderFor(idx, mem.name, d.forType!) ?? undefined;
    if (cand === undefined && (delegated || mem.body !== null)) continue; // delegate 合成 / trait 默认体兜底：不强制覆盖
    if (cand === undefined || !sigCompat(mem, cand, ownerName, assoc, d.forType!)) {
      diag(E0511, `\`impl ${tr.name} for ${ownerName}\` 未满足 trait 方法 \`${mem.name}\`（缺失或签名不符）`, d.span);
      continue;
    }
    // §1.4：requires/ensures 未声明 = 直接继承 trait（无违例）；声明了才做蕴含比较。
    // 裁定（2026-10-30）：只在可证明违例时报码，证明不了不报错（运行期兜底）。
    if (cand.contracts.some((c) => c.kind === "RequiresClause")) {
      const trReq = mem.contracts.filter((c): c is Extract<typeof c, { kind: "RequiresClause" }> => c.kind === "RequiresClause")
        .map((c) => c.expr);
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
        .map((c) => c.expr)
        .filter((t) => conjuncts(t).some((tc) =>
          !implEns.some((i) => clauseImplies(i, tc))
          && implEns.some((i) => conjuncts(i).some((ic) => provablyNotImplies(ic, tc)))));
      if (provablyMissing.length > 0) {
        diag(E0508, `impl 方法 \`${mem.name}\` 的 ensures 可证明弱于 trait 声明的后置条件`, cand.span);
      }
    }
  }
}
