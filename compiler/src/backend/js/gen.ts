// ============================================================================
// backend/js/gen —— M2b-1 参考执行：Surface AST → JS（R2）
//
// 依据：docs/plan/archive/m2b_reference_execution_plan.md §2；语义以 R0 对照表为准
// （docs/plan/archive/m2b_reference_execution_semantics.md）。生成的 JS 只表达动态语义，
// 每次内存操作都调用 jrt；不使用检查器的任何结论（不 import verify/、sema/）。
//
// 约定：
// - 每个子表达式物化为 const 临时，保证从左到右求值（core/02 §2.1）；
// - 表达式结果是“位置”（Loc：绑定、字段、下标）或“右值”（拥有的值）；
//   位置当值用复制（rt.use），右值当位置用放入语句级临时（rt.tmp），own 移出（rt.take）；
// - 出口用显式 rt.unwindTo，不用 try/finally（故障在 MVP 终止进程，不再析构）；
// - 不支持的构造使整个函数生成为抛出“不可执行”的桩，其余函数照常。
// ============================================================================

import { resolve as resolvePath } from "node:path";
import { armValue, declKeyOf, lastTypeArgs, moduleKeyOf, NON_CHILD_KEYS, parseTupleFieldIndex, shellOf, splitDeclKey, splitPkgModKey, stdFmtSinkKindOf, stdMemIntrinsicOf, traitDeclKeyOfImpl, type CallInst, type Shell, type ShellArm } from "../../core/ast.ts";
import { decodeJennyCharLit, decodeJennyStringLit } from "../../core/string_lit.ts";
import { ensurePackageImplProvidersForFiles, externalViewOf, stampInputs } from "../../resolve/stamp_package.ts";
import { buildVisibleImplFilter, type LoadedPackage } from "../../module/package.ts";
import { declKeyOfDecl, getActiveNames, identName, installNameTable, modKeyIn, nomName, setActiveNames, unameOfKey, variantPathOf } from "../../sema/type_names.ts";
import type {
  Block,
  CallArg,
  Coercion,
  ConstDecl,
  ConstructExpr,
  EnumDecl,
  ErrorDecl,
  Expr,
  FieldDecl,
  FnDecl,
  ForIterMeta,
  ImplDecl,
  LValue,
  ModuleFile,
  Pattern,
  ReturnSpec,
  Stmt,
  StructDecl,
  TraitDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../../core/ast.ts";
import type { ConstVal } from "../../core/const_val.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_ERRORS_ALL, BUILTIN_TRAITS, BUILTIN_TYPE_SET_ALIASES, FAULT_CODE_VARIANTS, STAGE2_HANDLE_METHODS } from "../../sema/builtins.gen.ts";
import { BUILTIN_METHODS } from "../../sema/builtins.ts";
import { BASE_BUILTIN_INDEX, builtinHostKeyAndArgs, lookupBuiltinMethod } from "../../sema/builtin_index.ts";
import { computePredMask, isViewType, needsDropType, sharedValueType, SPIN_GENERIC_PREDICATE_BIT, spinPredNameOfPattern, withTypeParams, type PredIndex } from "../../sema/predicates.ts";
import {
  canonImplBoundsSuffix,
  classifyTypeAliases,
  collectUserTraitSupertraits,
  expandTypeParamConstraints,
  type BoundAliasContext,
  type ResolvedBoundAlias,
} from "../../sema/bound_alias.ts";
import { coreOf } from "../../core/lower.ts";
import { hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import { isBuiltinAssertCall } from "../../core/builtin_assert.ts";
import {
  BUILTIN_AS_MUT_PTR_HOSTS,
  BUILTIN_AS_PTR_HOSTS,
  isRawOrNullableRaw,
  isRawRef,
} from "../../core/raw_type.ts";
import { operatorOf, traitMemberOf } from "../../core/operator_attr.ts";
import {
  classifyArenaGetRole,
  isArenaRef,
  lastArenaIndirectionInExpr,
  type ArenaGetParent,
  type ArenaOpKind,
  type ArenaRefType,
} from "../../core/arena_access.ts";
import { isGcWeak, isStrongGc } from "../../core/gc_type.ts";
import {
  ArenaEmitter,
  NO_ELIDE_POLICY,
  isArenaBuiltinMethodName,
  isArenaSliceOrStr,
  type ArenaElidePolicy,
  type ArenaEmitterStats,
} from "./arena_emit.ts";
import { createArenaElidePolicy } from "./arena_elide.ts";
import type { ModuleFile as SurfaceModuleFile } from "../../frontend/surface_ast.ts";
import { canonicalTypeParts, constArgToExpr, evalConstTypeQuery, evalLayout, evalTypeId, hashModKey, UnresolvedConstArgError, type TypeQueryContext } from "../../sema/type_id.ts";
import { constIntToSafeNumber, evalConstIntExpr, intScalarOfType, type ConstIntEvalEnv } from "../../sema/const_eval.ts";
import { Unrunnable } from "../../../runtime/jrt.ts";
import { checkDeclRules, typedCore } from "../../verify/decl_check.ts";
import {
  blueprintContractKey,
  canonicalErrorSpecKey,
  expandAliasWithMap,
  extractStaticTypePathWithKey,
  isAbstractAssocProj,
  isConcreteAssocProj,
  lookupFnBlueprintDecl,
  makeProjTraitLookup,
  matchImplTargetPattern,
  mergeTraitDeclContracts,
  pickMatchingImplDecl,
  reduceTypeWithAssoc,
  resolveEffectiveFnContracts,
  resolveImplTargetType,
  resolveStaticTypePathHead,
  structInvariantWeavePolicy,
  type AssocReduceContext,
  type StructInvariantWeavePolicy,
} from "../../sema/type_subst.ts";
import { patOfType, serPat, type ImplPat, type ImplPatArg } from "../../sema/impl_pat.ts";
import {
  assocIndexFromProviderTable,
  entryForImplDecl,
  settleImplProvidersFromFiles,
  type ImplProviderTable,
} from "../../sema/impl_providers.ts";
import {
  buildIterSubstMaps,
  buildLowerGcInput,
  createPredIndex,
  lowerModuleGc,
  LowerUnsupportedError,
  MAX_ITER_INLINE_DEPTH,
  planIterExpansion,
  resolveUserIterFnDecl,
  substSelfType,
  type CompositeRootSpec,
  type FnPlanKey,
  type FnShadowPlan,
  type GcForIterPlan,
  type GcGuardAuditReport,
  type GcGuardSiteInfo,
  type GcGuardSiteKind,
  type GcMatchAnchorPlan,
  type LoweredGcProgram,
  type PeeledGcEdge,
  type PeeledGcSuffixSeg,
  type RootSlotRef,
  type ShadowSlotSpec,
} from "../lower/index.ts";

/** 生成入口的输入：Surface 模块（与检查器同一份解析结果；generate 内经 coreOf 取 Core） */
export interface GenInput {
  readonly file: string;
  readonly ast: SurfaceModuleFile;
  /** 来源围栏种类（.jni 分 jenny_decl / jenny_test / jenny；.jn 恒 "jn"） */
  readonly fenceKind?: string;
}

/** 生成内部用的输入：同一模块的 Core 形态 */
interface CoreGenInput {
  readonly file: string;
  readonly ast: ModuleFile;
  readonly fenceKind?: string;
}

export interface GenOptions {
  /** 是否开启 Arena 后端检查消除（决策 Q1 A6/B2：默认 false；显式传 `arenaElidePolicy` 时优先） */
  readonly elideArenaChecks?: boolean;
  /** 注入自定义 Arena 检查消除策略（如变异策略测试；未提供时按 `elideArenaChecks` 选择） */
  readonly arenaElidePolicy?: ArenaElidePolicy;
  /** 设计卡 R3 一致性守卫观测钩子：记录生成器按借用位发射的 `get()` 源码 span（无模块级状态） */
  readonly onArenaBorrowGet?: (span: SourceSpan) => void;
  /** JrtProfiler 切片 A2：是否发射函数/闭包帧、循环标签后退栈与 Arena 动态消检计数钩子（默认 false，关态逐字节 0 diff） */
  readonly emitProfileHooks?: boolean;
  /** 用户决策 Q1=A（关闭 D416）：是否仅收集入口模块自身蓝图测试（默认 true；显式 false 时收集全依赖并按 AST 身份去重） */
  readonly testEntryOnly?: boolean;
  /** 入口模块及其配对 `.jni`/`.jn` 的规范化绝对路径集合（来自 entryFilePathsOf / entryBlueprintFiles，禁止 inputs[0] 启发式） */
  readonly testEntryFiles?: ReadonlySet<string>;
  /** 目标平台指针字节宽度（单源与检查器 / C99 对齐：默认 8 = 64 位，4 = 32 位） */
  readonly targetPtrBytes?: 4 | 8;
}

export interface GenResult {
  readonly code: string;
  /** 生成为“不可执行”桩的函数及原因 */
  readonly unsupported: readonly string[];
  /** R9-B2：运行期字典的布局与 typeid 查询器——与静态 sizeof/alignof/typeid 同一组函数、同一 TypeQueryContext */
  readonly typeQuery: RtTypeQuery;
  /** Arena 后端静态检查发射与消除统计 */
  readonly arenaStats: ArenaEmitterStats;
  /** JrtProfiler 切片 A2：各输入文件（GenInput.file）经 stampInputs 后的精确模块键映射 */
  readonly fileModKeys: Readonly<Record<string, string>>;
  /** next/03 §8.6 第 10 条：守卫点位调试审计报告（来自共用降级层 lower/gc_guards.ts） */
  readonly gcGuardAuditReport: GcGuardAuditReport;
  /** 共用降级层产物（供 run.ts 自动驱动查 typeIdx 与测试核对 typeTable） */
  readonly gcLower: LoweredGcProgram | null;
}

/** R9-B2：装载器注入 jrt 的类型查询接口（ty 为字典携带的具体类型 TypeExpr JSON） */
export interface RtTypeQuery {
  layout(ty: unknown): { size: number; align: number } | null;
  typeId(ty: unknown): bigint;
  predMask?(ty: unknown): number | null;
}

/** S3-Spin-2（设计卡 FC-7）：含普通泛型 `@spin if` 的 JS 发射期壳拆解（不修改只读边界 `core/ast.ts`） */
function genShellOf(e: Expr): Shell | null {
  if (e.kind === "SpinExpr" && e.form === "if") {
    const el = e.elseBranch;
    const out: ShellArm[] = [{ kind: "block", block: e.then, scope: { kind: "outer" } }];
    if (el === null || el === undefined) out.push({ kind: "missing", span: e.span });
    else if (el.kind === "Block") out.push({ kind: "block", block: el, scope: { kind: "outer" } });
    else out.push({ kind: "expr", expr: el, scope: { kind: "outer" } });
    return { form: "if", scrutinee: null, arms: out };
  }
  return shellOf(e);
}

/**
 * R9-B2：字典的一阶类型模板——本层构造器照抄，子类型位换成 `{kind:"$hole", i}`，
 * 由 jrt 用子字典携带的具体类型代入。gen 的 dictCode 与驱动的 sampleDict 共用这一份。
 */
export function dictTmpl(r: TypeExpr, nm: string | null): string {
  const strip = (x: unknown): unknown => JSON.parse(JSON.stringify(x, (k, v: unknown) => (NON_CHILD_KEYS.has(k) ? undefined : v)));
  let n = 0;
  const h = (): { kind: string; i: number } => ({ kind: "$hole", i: n++ });
  switch (r.kind) {
    case "TypeName":
      // 模板不带 `declKey`：运行期经 typeQuery 求布局 / `typeid` 时，由它按“唯一名 → 声明身份键”统一补键（叶子字典、模板头、代入后的内层都走这一个入口）
      return JSON.stringify({ kind: "TypeName", path: [nm ?? nomName(r)], segArgs: [(r.segArgs[r.segArgs.length - 1] ?? []).map(() => h())] });
    case "TypeSlice":
      return JSON.stringify({ kind: "TypeSlice", ...(r.mutable === true ? { mutable: true } : {}), elem: h() });
    case "TypeTuple":
      return JSON.stringify({ kind: "TypeTuple", items: r.items.map(() => h()) });
    case "TypeFn": {
      const params = r.params.map(() => h());
      const ret = r.ret !== null ? { ...(strip(r.ret) as object), type: h() } : null;
      return JSON.stringify({ kind: "TypeFn", params, paramModes: r.paramModes, ret });
    }
    case "TypeNullable":
      return JSON.stringify({ kind: "TypeNullable", inner: h() });
    case "TypeRef":
      return JSON.stringify({ kind: "TypeRef", ctor: r.ctor, params: r.params, inner: h() });
    case "TypeDyn": {
      const targs = lastTypeArgs(r.target);
      return JSON.stringify({
        kind: "TypeDyn",
        mode: r.mode,
        target: { kind: "TypeName", path: [nm ?? nomName(r.target)], segArgs: [targs.map(() => h())] },
      });
    }
    case "TypeResult": {
      const normErr = r.error.kind === "ErrorAny"
        ? { kind: "ErrorAny" }
        : r.error.kind === "ErrorSingle"
          ? { kind: "ErrorSingle", target: { kind: "TypeName", path: [nomName(r.error.target)], segArgs: [[]] } }
          : { kind: "ErrorUnion", targets: r.error.targets.map((et) => ({ kind: "TypeName", path: [nomName(et)], segArgs: [[]] })) };
      return JSON.stringify({ kind: "TypeResult", ok: h(), error: normErr });
    }
    default:
      return JSON.stringify(strip(r));
  }
}

/** 句柄观测方法（next/05 §2.3 的 type_id 校验落点；台账 D119） */
const HANDLE_OBSERVERS: ReadonlySet<string> = new Set(["get", "get_mut", "is_borrowed"]);

class Unsupported extends Error {
  readonly span: SourceSpan;
  constructor(message: string, span: SourceSpan) {
    super(message);
    this.span = span;
  }
}

interface VariantInfo {
  readonly owner: string;
  readonly name: string;
  readonly tuple: number;
  /** tuple 载荷类型（dyn 载荷位存借用，S1.3 B3） */
  readonly tupleTypes: readonly TypeExpr[] | null;
  readonly record: readonly string[] | null;
  /** record 载荷字段（名 + 类型；dyn 字段位存借用，S1.3 B3） */
  readonly recordTypes: readonly { readonly name: string; readonly type: TypeExpr; readonly default?: Expr | null; readonly span?: SourceSpan }[] | null;
}

interface FnInfo {
  readonly decl: FnDecl;
  readonly owner: string | null;
  readonly js: string;
  /** D463：自由函数登记时的唯一名（unameOfKey），用于 this.contracts 精准查找 */
  readonly key?: string;
  /** R7-B2：方法所属 impl 块（impl 层形参经 implTypeParamsOf 惰算；自由函数无） */
  readonly implDecl?: ImplDecl;
  /** R8：结构性 impl 标识（`${trait}|${serPat(target)}`，与 decl_check implIdOf 同口径）——
      注解 implId 静态定位发射体；自由函数无 */
  readonly implId?: string;
  /** 设计卡 FC-R3-4：impl 声明所在规范模块键与 trait 规范声明键（null=固有 impl） */
  readonly implModKey?: string;
  readonly traitDeclKey?: string | null;
  /** R8：trait 默认体织入的候选（同 impl 下写明成员已排除；跨 impl 时固有候选先行） */
  readonly viaDefault?: boolean;
  /** R2p：统一只读提供者表的函数键 */
  readonly providerFn?: string;
}

/** R8：impl 实体的运行期画像（defineMethod/defineOperator 下发的 ImplMeta 生成侧） */
interface ImplEntityInfo {
  readonly id: string;
  readonly tag: string;
  /** 序列化目标模式（jrt RPat JSON） */
  readonly pat: string;
  /** 每个 __td 槽的顶层目标实参位（匹配环境未覆盖时的兜底取数位） */
  readonly tpPos: readonly (number | null)[];
}

interface LoopCtx {
  readonly label: string | null;
  readonly js: string;
  /** 进入循环前的作用域深度（break 退到这里） */
  readonly outer: string;
  /** 循环体作用域外的深度（continue 退到这里） */
  readonly inner: string;
  /** 循环入口的帧栈分配水位（S2.1：迭代回边与 break 恢复到这里，next/07 §4） */
  readonly smark: string;
  /** 单 yield 展开时 continue 跳出循环体块所用的标签（若定义则 continue 发射 `break <contLabel>;` 而非 `continue <js>;`） */
  readonly contLabel?: string;
  /** 回边代码（continue 前先跑——区间循环的 i++ 与 `..=` 出口测试，R6-A2） */
  readonly cont?: string;
}

/** P-23b v1.2：当前正处于展开中的用户 `iter fn` 体内上下文（支持嵌套至 16 层） */
interface IterExpandCtx {
  readonly exitLabel: string;
  readonly rootDepth: string;
  readonly hoistedDepthAtEnter: number;
  readonly hoistCtrlVar: string | null;
  inIterBody: boolean;
  readonly onYield: (y: Extract<Stmt, { kind: "YieldStmt" }>) => void;
}

/** P-23b v1.2：多 yield 局部函数外提时的调用方循环体上下文（0/1/2/3+2k/4+2k 控制码协议） */
interface HoistedYBodyCtx {
  readonly entryDepth: string;
  readonly smark: string;
  readonly retVar: string;
  readonly baseLoopIdx: number;
}

/** D193：后端类型集候选的完整表示（sortKey 复用 canonicalTypeParts，type 保完整 TypeExpr，dictKey 对应 jrt TypeDict.name，head 供属主/标量分派） */
export interface TsCand {
  readonly sortKey: string;
  readonly type: TypeExpr;
  readonly dictKey: string;
  readonly head: string;
}

/**
 * 函数类型在 jrt 字典头（`TypeDict.head`）与运行期模式（`RPat("fn").h`）中的单一规范编码入口：
 * 全只读且无错误域保持 `"fn"`（兼容既有 `fn<...>` 字典名）；含 `mut`/`own` 模态或错误域时规范编码为 `fn(<modes>[!<err>])`。
 */
export function fnDictHead(
  paramModes: readonly ("mut" | "own" | null)[],
  retError: string | null,
): string {
  const hasMode = paramModes.some((m) => m !== null && m !== undefined);
  if (!hasMode && retError === null) return "fn";
  const modePart = hasMode ? paramModes.map((m) => m ?? "").join(",") : "";
  const errPart = retError !== null ? `!${retError}` : "";
  return `fn(${modePart}${errPart})`;
}

/**
 * 引用构造器类型在 jrt 字典头（`TypeDict.head`）与运行期模式（`RPat("ref").c`）中的单一规范编码入口：
 * 保留 `params` 修饰（`handle` vs `handle(own)`、`arena` vs `arena(mut)`、`gc` vs `gc(weak)`、`borrow` vs `borrow(mut)`）。
 */
export function refDictHead(ctor: string, params: readonly string[]): string {
  return ctor === "heap" ? "heap" : params.length > 0 ? `${ctor}(${params.join(",")})` : ctor;
}

/**
 * Trait 对象类型在 jrt 字典头（`TypeDict.head`）与运行期模式（`RPat("dyn").h`）中的单一规范编码入口：
 * 区分可变模态（`dyn <trait>` vs `mut dyn <trait>`），trait 名须为跨模块唯一名（`nomName`）。
 */
export function dynDictHead(mutable: boolean, traitName: string): string {
  return `${mutable ? "mut " : ""}dyn ${traitName}`;
}

/**
 * 结果类型在 jrt 字典头（`TypeDict.head`）与运行期模式（`RPat("res").h`）中的单一规范编码入口：
 * 精确保留规范化错误域（`Result!<canonicalErrorSpecKey>`），杜绝 ErrorUnion 退化为 AnyError。
 */
export function resDictHead(errKey: string): string {
  return `Result!${errKey}`;
}

/**
 * 后端侧计算类型在 jrt TypeDict.name 中的字典名（与 dictCode + jrt.dictOfInst / dictOfArr 同构；
 * M2：这是 jrt 字典命名规则的平行定义，由 tests/runtime/exec_tests.ts 逐形态单元测试守着不漂移）。
 */
export function tsDictKeyOf(
  r: TypeExpr,
  resolveName: (n: string) => string = (n) => n,
  evalArrLen: (t: Extract<TypeExpr, { kind: "TypeArray" }>) => string = (t) => t.len.replaceAll("_", ""),
  evalConst?: (e: Expr) => string | null,
): string {
  switch (r.kind) {
    case "TypeName": {
      const raw = resolveName(nomName(r));
      const nm = raw === "isize" ? "i64" : raw === "usize" ? "u64" : raw;
      const targs = r.segArgs[r.segArgs.length - 1] ?? [];
      if (targs.length > 0) {
        return `${nm}<${targs.map((a) => tsDictKeyOf(a, resolveName, evalArrLen, evalConst)).join(",")}>`;
      }
      return nm;
    }
    case "TypeConstArg": {
      const cv = evalConst !== undefined ? evalConst(r.expr) : null;
      if (cv !== null) return cv;
      if (r.expr.kind === "LiteralExpr") return r.expr.value.replaceAll("_", "");
      // 台账 D217 扫描：求不出值的常量实参失败关闭，不再给共享兜底键 `"?"`
      throw new UnresolvedConstArgError("类型集候选包含无法求值的常量实参");
    }
    case "TypeArray":
      return `[${evalArrLen(r)}]${tsDictKeyOf(r.elem, resolveName, evalArrLen, evalConst)}`;
    case "TypeSlice":
      return `${r.mutable === true ? "mut []" : "[]"}<${tsDictKeyOf(r.elem, resolveName, evalArrLen, evalConst)}>`;
    case "TypeTuple":
      return `tup<${r.items.map((i) => tsDictKeyOf(i, resolveName, evalArrLen, evalConst)).join(",")}>`;
    case "TypeFn": {
      const parts = r.params.map((p) => tsDictKeyOf(p, resolveName, evalArrLen, evalConst));
      if (r.ret !== null) parts.push(tsDictKeyOf(r.ret.type, resolveName, evalArrLen, evalConst));
      let errKey: string | null = null;
      if (r.ret !== null && r.ret.error !== null) {
        if (r.ret.error.kind === "ErrorAny") errKey = "AnyError";
        else if (r.ret.error.kind === "ErrorSingle") {
          const k = resolveName(nomName(r.ret.error.target));
          errKey = k === "AnyError" ? "AnyError" : k;
        } else {
          errKey = Array.from(new Set(r.ret.error.targets.map((x) => resolveName(nomName(x))))).sort().join("|");
        }
      }
      return `${fnDictHead(r.paramModes, errKey)}<${parts.join(",")}>`;
    }
    case "TypeNullable":
      return `T?<${tsDictKeyOf(r.inner, resolveName, evalArrLen, evalConst)}>`;
    case "TypeDyn": {
      const head = dynDictHead(r.mode === "mut", resolveName(nomName(r.target)));
      const targs = lastTypeArgs(r.target);
      return targs.length === 0
        ? head
        : `${head}<${targs.map((a) => tsDictKeyOf(a, resolveName, evalArrLen, evalConst)).join(",")}>`;
    }
    case "TypeResult": {
      let errKey = "AnyError";
      if (r.error.kind === "ErrorSingle") {
        const k = resolveName(nomName(r.error.target));
        errKey = k === "AnyError" ? "AnyError" : k;
      } else if (r.error.kind === "ErrorUnion") {
        errKey = Array.from(new Set(r.error.targets.map((x) => resolveName(nomName(x))))).sort().join("|");
      }
      return `${resDictHead(errKey)}<${tsDictKeyOf(r.ok, resolveName, evalArrLen, evalConst)}>`;
    }
    case "TypeRef": {
      const head = refDictHead(r.ctor, r.params);
      return `${head}<${tsDictKeyOf(r.inner, resolveName, evalArrLen, evalConst)}>`;
    }
    default:
      throw new UnresolvedConstArgError(`类型集候选包含不支持的字典名形态：${(r as { kind?: string }).kind ?? "?"}`);
  }
}

interface StructInvHelperInfo {
  readonly js: string;
  readonly name: string;
  readonly decl: StructDecl;
  readonly invExprs: readonly Expr[];
  readonly typeSetParams: ReadonlyMap<string, readonly TsCand[]>;
}

interface FnCtx {
  readonly fallible: boolean;
  readonly ret: ReturnSpec | null;
  readonly isDropHook?: boolean;
  readonly d0: string;
  /** 帧入口的帧栈分配水位（S2.1：return / raise / ? 出口恢复，next/07 §3.1） */
  readonly smark: string;
  /** JrtProfiler 切片 A2：当前函数/闭包帧标识变量名（仅 emitProfileHooks=true 且非测试壳时设置） */
  readonly profFrameVar?: string;
  readonly ensures: readonly Expr[];
  /** 关闭 D418：当前 pub 实例方法的宿主结构体 invariant 编织策略与辅助函数 */
  structInv?: {
    readonly helper: StructInvHelperInfo;
    readonly policy: StructInvariantWeavePolicy;
    readonly selfJs: string;
  };
  readonly olds: Map<Expr, string>;
  readonly typeParams: readonly string[];
  readonly typeSetParams: ReadonlyMap<string, readonly TsCand[]>;
  readonly emittedTsMaps: Map<string, string>;
  /** S2.6-3：当前函数的影子帧与复合根布局计划（来自 lower/gc_roots.ts） */
  readonly gcPlan: FnShadowPlan | null;
  /** 当前帧的影子帧 JS 变量名（仅 directSlots.length > 0 时非空） */
  readonly sfVar: string | null;
  /** 当前若为按 impl 展开的 trait 默认方法体（或其内闭包），记录对应 ImplDecl 以隔离多 impl（U2） */
  readonly defaultImpl: ImplDecl | null;
  /** 随词法作用域栈同步维护的具名绑定 → RootSlotRef 映射 */
  readonly slotScopes: Map<string, RootSlotRef>[];
  /** Param 节点 → RootSlotRef 索引 */
  readonly paramSlotByNode: ReadonlyMap<object, RootSlotRef>;
  /** 声明语句 / 模式节点 → (绑定名 → RootSlotRef) 索引 */
  readonly localSlotsByNode: ReadonlyMap<object, ReadonlyMap<string, RootSlotRef>>;
  /** 非 KA 临时 AST 节点 → RootSlotRef 索引（覆盖 6 类临时槽中的前 5 类与构造简写字段） */
  readonly tempSlotByNode: ReadonlyMap<object, RootSlotRef>;
  /** KA 守卫 AST 节点 → temp_ka_guard 槽列表 */
  readonly kaSlotsByNode: ReadonlyMap<object, readonly ShadowSlotSpec[]>;
  /** 栈闭包 ClosureExpr → stack_closure_env 复合根规格 */
  readonly closureRootByNode: ReadonlyMap<object, CompositeRootSpec>;
  /** 直接槽位为 mut 形参（isMutParam）的槽下标集合，用于透传子调用时跨帧安全刷新 */
  readonly mutParamSlots: ReadonlySet<number>;
}

const SCALARS = new Set([
  "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize", "f32", "f64", "bool", "char",
]);

/** GcRef 内建闭集（Q6 / FC-7）：命中时不脱壳内层类型 */
function isGcRefBuiltinMethod(name: string): boolean {
  return name === "weak" || name === "clone" || name === "eq" || name === "hash";
}

/**
 * 合法 JS 标识符片段，逐字符可逆（单射）：字母数字原样，`_` 写成 `__`，其余每个 UTF-16 码元写成 `_x<4 位十六进制>_`。
 * 两种转义的第二个字符（`_` 与 `x`）互斥，从左到右能唯一还原原串，所以不同的唯一名不会得到同一个 JS 标识符
 * （唯一名里有 `~`、`:`、`/`、`·`、`.` 等，旧写法把它们都换成 `_`，`/a/b` 与 `/a_b` 会撞）
 */
function ident(name: string): string {
  let out = "";
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) out += name[i];
    else if (c === 95) out += "__";
    else out += `_x${c.toString(16).padStart(4, "0")}_`;
  }
  return out;
}

function lastSeg(path: readonly string[]): string {
  return path[path.length - 1] ?? "";
}

/** 输入里任何类型名、标识符节点上写的身份键（含不在输入里声明的外部类型）：运行期标签的重名判定要把它们算进来 */
function referencedKeys(files: readonly unknown[]): Set<string> {
  const out = new Set<string>();
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    const o = v as { kind?: unknown; declKey?: unknown };
    if (typeof o.declKey === "string" && (o.kind === "TypeName" || o.kind === "IdentExpr" || o.kind === "FieldExpr")) out.add(o.declKey);
    for (const k of Object.keys(o)) if (!NON_CHILD_KEYS.has(k)) walk((o as Record<string, unknown>)[k]);
  };
  for (const f of files) walk((f as { items?: unknown }).items);
  return out;
}

/** impl 的方法表属主：`impl Trait for T` 挂 T；`impl T` 挂 T（D396：先经 resolveImplTargetType 展开别名） */
function implOwner(d: ImplDecl, typeAliases: ReadonlyMap<string, TypeAliasDecl>): string {
  const f = resolveImplTargetType(d, typeAliases);
  if (f.kind === "TypeName") return nomName(f);
  // 切片与定长数组没有名义头。运行期 recvNode 分别用 "[]" / "arr"，impl 必须登记在同一个头上才能分派（D341）。
  if (f.kind === "TypeSlice") return f.mutable === true ? "mut []" : "[]";
  if (f.kind === "TypeArray") return "arr";
  return nomName(d.target);
}

/** `heap dyn Trait` 标注位判定（TypeRef heap → TypeDyn） */
function isHeapDyn(t: TypeExpr | null): boolean {
  return t !== null && t.kind === "TypeRef" && t.ctor === "heap" && t.inner.kind === "TypeDyn";
}

/** 字符串字面量原文 → 文本（统一委托 core/string_lit.ts） */
function unquote(raw: string): string {
  return decodeJennyStringLit(raw);
}

/** 判定本次闭世界输入（含入口、配对蓝图与可达导入模块）是否出现任何 `gc` 语法节点（`TypeRef(ctor="gc")` 或 `NewExpr(head.ctor="gc")`） */
function filesContainGcSyntax(files: readonly ModuleFile[]): boolean {
  const stack: unknown[] = [...files];
  const seen = new Set<object>();
  while (stack.length > 0) {
    const cur = stack.pop();
    if (cur === null || cur === undefined || typeof cur !== "object") continue;
    if (seen.has(cur)) continue;
    seen.add(cur);
    if (Array.isArray(cur)) {
      for (let i = 0; i < cur.length; i++) stack.push(cur[i]);
      continue;
    }
    const rec = cur as Record<string, unknown>;
    if (rec.kind === "TypeRef" && rec.ctor === "gc") return true;
    if (rec.kind === "NewExpr") {
      const head = rec.head as Record<string, unknown> | undefined;
      if (head !== undefined && head.ctor === "gc") return true;
    }
    for (const k of Object.keys(rec)) {
      if (k === "span" || k === "ty" || k === "coerce" || k === "inst") continue;
      stack.push(rec[k]);
    }
  }
  return false;
}

export class JsGen {
  private readonly lines: string[] = [];
  private indent = 1;
  private tmpN = 0;
  private file = "";
  private scopes: Map<string, string>[] = [];
  private loops: LoopCtx[] = [];
  private fn: FnCtx | null = null;

  /** 声明节点 → 唯一名（标签）与身份键 */
  private readonly declNames = new Map<object, string>();
  private readonly declKeys = new Map<object, string>();
  private readonly structs = new Map<string, StructDecl>();
  private readonly enums = new Map<string, EnumDecl | ErrorDecl>();
  private readonly onlyEnums = new Map<string, EnumDecl>();
  private readonly onlyErrors = new Map<string, ErrorDecl>();
  private readonly variants = new Map<string, VariantInfo>();
  private readonly traits = new Map<string, TraitDecl>();
  private readonly traitsByDeclKey = new Map<string, TraitDecl>();
  private providerTable: ImplProviderTable | null = null;
  private readonly fnInfoByKey = new Map<string, FnInfo>();
  private readonly implModKeys = new Map<ImplDecl, string>();
  private implDeclCur: ImplDecl | null = null;
  private readonly rawTypeAliases = new Map<string, TypeAliasDecl>();
  private readonly typeAliases = new Map<string, TypeExpr>();
  private readonly typeSets = new Map<string, readonly TypeExpr[]>();
  private readonly boundAliases = new Map<string, ResolvedBoundAlias>();
  private readonly valueAliasDecls = new Map<string, TypeAliasDecl>();
  private readonly userTraitSupertraits = new Map<string, readonly string[]>();
  private readonly boundAliasCtx: BoundAliasContext = {
    typeSets: this.typeSets,
    boundAliases: this.boundAliases,
    valueAliases: this.valueAliasDecls,
    isTraitKey: (k) => this.traits.has(k) || BUILTIN_TRAITS.has(k) || AUTO_MARKER_TRAITS.has(k),
    userTraitSupertraits: this.userTraitSupertraits,
  };
  private readonly consts = new Map<string, { decl: ConstDecl; js: string }>();
  /** P-24：impl 常量延迟登记——implId→成员名的发射体名映射（emit 期 implInfoOf 可用后填充） */
  private readonly implConstList: { impl: ImplDecl; decl: ConstDecl }[] = [];
  private readonly implConstJs = new Map<string, { js: string; arity: number }>();
  private readonly fns = new Map<string, FnInfo>();
  /** R8：owner.成员 → 候选列表（重叠 impl 各登记一个，注解 implId/运行期模式分派选出唯一） */
  private readonly methods = new Map<string, Map<string, FnInfo[]>>();
  /** R8：impl 实体画像（按 ImplDecl 惰算）与 implId → 发射体 tag 的映射 */
  private readonly implEntities = new Map<ImplDecl, ImplEntityInfo>();
  private readonly implTagById = new Map<string, string>();
  private implEntityN = 0;
  private implEntity: ImplEntityInfo | null = null;
  private readonly importAliases = new Set<string>();
  private readonly importCAliases = new Set<string>();
  /** 关闭 D415：所有导入声明的首段名（如 `import std.cmp` 登记 `std`），用于未装载多段导入回退与结构判定，零硬编码包名 */
  private readonly importRoots = new Set<string>();
  /** 关闭 D414/D421：中立层具体关联类型投影归约上下文（供 resolveTypeFull / typeQuery 共用） */
  private assocReduceCtx: AssocReduceContext | null = null;
  /** 关闭 D418：含 invariant 的结构体唯一校验辅助函数表（struct 唯一名 → helper） */
  private readonly structInvHelpers = new Map<string, StructInvHelperInfo>();
  private readonly testEntryOnly: boolean;
  private readonly testEntryFiles: ReadonlySet<string> | undefined;
  private targetPtrBytes: 4 | 8;
  /** 蓝图（jenny_decl）里的契约，按 Owner.name / name */
  private readonly contracts = new Map<string, FnDecl>();
  /** 声明为栈 `dyn` / `mut dyn` 的绑定（js 变量名）——根位赋值重借（换所指，S1.3 B3） */
  private readonly dynBinds = new Set<string>();
  private readonly bindScalars = new Map<string, string>();
  /** 绑定类型为裸泛型形参 `T`（或 `heap T`）时记录其形参下标 `tpIdx`，供见证字典方法分派（next/01 §3.4） */
  private readonly bindTypeParams = new Map<string, number>();
  /** S1.6 M2：绑定的声明类型（js 名 → 类型）；泛型体内间接接收者按它判定是否落在类型形参上 */
  private readonly declTypes = new Map<string, TypeExpr>();
  /** 当前 impl 头部（`impl<T: A> W<T>`）的类型形参与 self 类型 */
  private implTps: readonly TypeParam[] = [];
  private implSelf: TypeExpr | null = null;
  private curFnDecl: FnDecl | null = null;
  /** 绑定类型为类型集约束泛型形参 `T` 时记录形参名，供 `switch (__ts_T)` 分派（P-17 §2.4 规则 4） */
  private readonly bindTypeSetParams = new Map<string, string>();
  /** 绑定类型为具体名义类型时记录类型名，供调用点推导候选序号 `__ts_T` */
  private readonly bindConcreteTypes = new Map<string, string>();
  private readonly uncheckSeqs = new Set<string>(); // uncheck 列出序列名（下标走 rt.uindex）
  private readonly filePkgIds = new Map<string, string>();
  private readonly unsupported: string[] = [];
  private readonly arenaEmit: ArenaEmitter;
  private readonly onArenaBorrowGet?: (span: SourceSpan) => void;
  /** JrtProfiler 切片 A2：是否发射旁路帧/循环/消检钩子（独立计数器防关态 tmpN 偏移） */
  private readonly emitProfileHooks: boolean;
  private profTmpN = 0;
  private curModKey = "<main>";
  /** 本次生成的唯一谓词索引（gc 与非 gc 程序均构建，供 isViewExprType 共享检查器同一谓词；零模块级状态） */
  private predIndex: PredIndex | null = null;
  /** S2.6-3：本次生成的共用 GC 降级产物与默认方法展开上下文（零模块级状态） */
  private readonly gcState: {
    lower: LoweredGcProgram | null;
    lowerError: string | null;
    defaultImpl: ImplDecl | null;
    enumRecordGcNames: Set<string>;
  } = { lower: null, lowerError: null, defaultImpl: null, enumRecordGcNames: new Set() };

  constructor(opts: GenOptions = {}) {
    const policy =
      opts.arenaElidePolicy ??
      (opts.elideArenaChecks === true ? createArenaElidePolicy() : NO_ELIDE_POLICY);
    this.emitProfileHooks = opts.emitProfileHooks === true;
    this.arenaEmit = new ArenaEmitter(policy, this.emitProfileHooks);
    this.onArenaBorrowGet = opts.onArenaBorrowGet;
    this.testEntryOnly = opts.testEntryOnly !== false;
    this.testEntryFiles =
      opts.testEntryFiles !== undefined && opts.testEntryFiles.size > 0
        ? new Set([...opts.testEntryFiles].map((p) => resolvePath(p)))
        : undefined;
    this.targetPtrBytes = opts.targetPtrBytes ?? 8;
  }

  private readonly resolveExprArenaTy = (x: Expr): TypeExpr | null => {
    const t = this.tyOf(x);
    if (t !== null) return this.resolveType(t);
    if (x.kind === "IdentExpr" && x.declKey === undefined) {
      const js = this.lookup(x.name);
      if (js !== null) return this.resolveType(this.declTypes.get(js) ?? null);
    }
    return null;
  };

  private readonly expandAliasFn = (t: TypeExpr | null): TypeExpr | null => this.resolveType(t);

  /** B-α：当前文件的检查器注解表（iter 源元数、运算定型宽）——无注解时回退推导路径 */

  // ---- 入口 ------------------------------------------------------------------

  /** 本次构建入口模块所属的包（`typeid<T>()` 散列里的本地包标识按它归一） */
  private pkgRootId: string | undefined;
  /** P-23b v1.2：本次生成全部已加载模块 Core AST，供跨模块用户 `iter fn` 展开定位 */
  private allCoreFiles: readonly ModuleFile[] = [];
  /** P-23b v1.2：展开中的 `iter fn` 栈与多 yield 外提体栈（并入统一函数边界快照，由 pushFreshFnBoundary / popFnBoundary 统一保存清空与还原） */
  private iterExpandStack: IterExpandCtx[] = [];
  private hoistedYBodyStack: HoistedYBodyCtx[] = [];
  private iterInlineDepth = 0;

  /**
   * 统一进入独立函数边界（顶层函数/方法、闭包体、蓝图断言、impl 常量、关联类型、结构体 invariant 辅助）：
   * 一次性保存并清空作用域、循环栈、函数上下文及全部 iter fn 展开/外提栈，杜绝任一函数边界遗漏隔离。
   */
  private pushFreshFnBoundary(): {
    readonly scopes: Map<string, string>[];
    readonly loops: LoopCtx[];
    readonly fn: FnCtx | null;
    readonly iterExpandStack: IterExpandCtx[];
    readonly hoistedYBodyStack: HoistedYBodyCtx[];
    readonly iterInlineDepth: number;
  } {
    const saved = {
      scopes: this.scopes,
      loops: this.loops,
      fn: this.fn,
      iterExpandStack: this.iterExpandStack,
      hoistedYBodyStack: this.hoistedYBodyStack,
      iterInlineDepth: this.iterInlineDepth,
    };
    this.scopes = [];
    this.loops = [];
    this.fn = null;
    this.iterExpandStack = [];
    this.hoistedYBodyStack = [];
    this.iterInlineDepth = 0;
    return saved;
  }

  private popFnBoundary(saved: ReturnType<JsGen["pushFreshFnBoundary"]>): void {
    this.scopes = saved.scopes;
    this.loops = saved.loops;
    this.fn = saved.fn;
    this.iterExpandStack = saved.iterExpandStack;
    this.hoistedYBodyStack = saved.hoistedYBodyStack;
    this.iterInlineDepth = saved.iterInlineDepth;
  }

  generate(surfaceInputs: readonly GenInput[], pkg: LoadedPackage | null = null): GenResult {
    // S4：生成读 Core。coreOf 按节点记忆，与检查器写注解时用的是同一批节点
    const inputs: readonly CoreGenInput[] = surfaceInputs.map((i) => ({ ...i, ast: coreOf(i.ast) }));
    this.allCoreFiles = inputs.map((i) => i.ast);
    // 类型身份（S2.1b-4 D56）：`jenny run` 不经检查器，生成自己保证输入写过键；键只取决于声明所在模块，经检查器写过的写的是同一个值。
    // 运行期标签 = 唯一名：声明名在这次生成的全部用户类型（输入里声明的 + 输入里引用到的外部类型）里只对应一个键就取声明名，
    // 否则取带模块的完整形式；标签只由键和本次生成的输入决定，与“哪个是本单元”无关
    // 名字解析的结果（模块限定路径的解析：`aj.mk(1)` 的 `mk` 是哪个模块的哪个声明）同时交给下面就地跑的检查器，否则经别名的跨模块调用定不了型
    const testSegs = new Set(inputs.filter((i) => i.fenceKind === "jenny_test").map((i) => i.ast));
    const stamped = stampInputs(inputs.map((i) => i.ast), pkg, testSegs);
    this.pkgRootId = inputs[0]?.ast.pkgId;
    // 第一个输入的模块键：无 `module` 头的输入（配对蓝图）与它同模块
    const modHead = inputs[0] !== undefined ? modKeyIn(inputs[0].ast, "<main>") : "<main>";
    const fileModKeys: Record<string, string> = {};
    for (const inp of inputs) {
      if (inp.ast.pkgId !== undefined) this.filePkgIds.set(inp.file, inp.ast.pkgId);
      const mk = modKeyIn(inp.ast, modHead);
      if (fileModKeys[inp.file] === undefined || inp.ast.module !== null) {
        fileModKeys[inp.file] = mk;
      }
    }
    const genFiles = inputs.map((i) => i.ast);
    const genKeys = referencedKeys(genFiles);
    installNameTable(genFiles, genKeys);
    this.initBuiltins();
    const pendingImpls: { readonly impl: ImplDecl; readonly modKey: string }[] = [];
    for (const inp of inputs) {
      this.collect(inp, modHead, pendingImpls);
      this.arenaEmit.registerFile(inp.file, inp.ast);
    }
    this.classifyTypeAliases();
    // 关闭 D414 / 退役 T21 / 关闭 D421 + R2p：jrt 与检查器/C99 共享同一统一只读提供者表与具体关联类型投影归约引擎
    if (pkg?.targetConfig !== undefined && this.targetPtrBytes === 8) {
      this.targetPtrBytes = pkg.targetConfig.targetPtrBytes;
    }
    this.providerTable =
      pkg !== null
        ? ensurePackageImplProvidersForFiles(pkg, genFiles, this.targetPtrBytes)
        : settleImplProvidersFromFiles(genFiles, { targetPtrBytes: this.targetPtrBytes });
    this.assocReduceCtx = {
      assocIndex: assocIndexFromProviderTable(this.providerTable),
      traits: this.traits,
      typeAliases: this.rawTypeAliases,
      boundAliasCtx: this.boundAliasCtx,
      projTraitLookup: makeProjTraitLookup(this.traits, this.boundAliasCtx),
      targetPtrBytes: this.targetPtrBytes,
    };
    // 预登记全部含 invariant 的结构体辅助函数名（关闭 D418）
    for (const [sName, sDecl] of this.structs) {
      const invExprs: Expr[] = [];
      for (const m of sDecl.members) {
        if (m.kind === "InvariantClause") invExprs.push(m.expr);
        else if (m.kind === "InvariantBlock") invExprs.push(...m.exprs);
      }
      if (invExprs.length > 0) {
        const tsMap = new Map<string, readonly TsCand[]>();
        for (const tp of sDecl.typeParams) {
          const cands = this.getTypeParamCandidates(tp);
          if (cands !== null) tsMap.set(tp.name, cands);
        }
        const js = this.claimJs(`INV_${ident(sName)}`, `#inv:${sName}`);
        this.structInvHelpers.set(sName, { js, name: sName, decl: sDecl, invExprs, typeSetParams: tsMap });
      }
    }
    // 台账 D340 #1：ImplDecl 登记延后至 classifyTypeAliases() 之后，保证 implInfoOf() 读到完整 boundAliasCtx（含跨模块绑定别名展开）
    for (const { impl: it, modKey: imk } of pendingImpls) {
      this.collectImpl(it, imk);
    }
    // 台账 D217 返工：先为所有未定型输入运行就地检查器（写 ty/coerce/inst/implId），再发射顶层常量、impl 关联常量与函数，
    // 确保常量初值中引用另一关联常量（如 `pub const B: i64 = Lim.A * 2`）时 `e.inst.call.implId` 已就绪
    for (const inp of inputs) {
      if (!typedCore.has(inp.ast)) {
        // R7-B4：`jenny run` / `load` 路径不经 checkModuleReport——就地跑检查器给 Core 定型
        // （忽略诊断）；检查器自身异常不阻断生成，缺实例化的泛型调用走 unrunnable
        try {
          const targetMod = pkg !== null ? pkg.moduleByKey.get(moduleKeyOf(inp.ast)) : undefined;
          const implFilter = pkg !== null && targetMod !== undefined ? buildVisibleImplFilter(pkg, targetMod) : undefined;
          const constFnImplFiles =
            pkg !== null
              ? pkg.modules
                  .filter((m) => m !== targetMod && m.implFile != null)
                  .map((m) => (m.canonical !== undefined ? m.canonical.core : coreOf(m.implFile!)))
              : undefined;
          checkDeclRules(inp.ast, this.declsSeenBy(inp.ast, inputs.map((x) => x.ast), pkg), null, [], stamped.declRefs.get(inp.ast), undefined, undefined, false, implFilter, this.targetPtrBytes, constFnImplFiles, this.providerTable ?? undefined);
        } catch {
          // 忽略：拿不到实例化的调用点按缺实例化处理
        }
        installNameTable(genFiles, genKeys); // 检查器按它自己的文件集重设了唯一名表，换回生成的表（标签只由生成的输入决定）
      }
    }
    this.arenaEmit.preparePolicy(genFiles, this.expandAliasFn);
    // D371 返工：无论程序是否含 gc 语法，统一构造 PredIndex，使非 gc 程序的 isViewExprType 与检查器共享同一谓词，绝不按语法形状手写回退
    const lowerInput = buildLowerGcInput(genFiles, {
      providerTable: this.providerTable ?? undefined,
      targetPtrBytes: this.targetPtrBytes,
    });
    this.predIndex = createPredIndex(lowerInput);
    // S2.6-3：仅当闭世界输入出现任意 `gc` 语法节点时运行共用降级层（设计卡 §3.1；名字表已安装，FC-1..FC-17）；
    // 严格无 `gc` 的程序永不分配 GcObj，跳过降级以保证零额外代码与零可观察变化（§2.1 第 2 条 / §5 第 1 条）
    if (filesContainGcSyntax(genFiles)) {
      try {
        const lowered = lowerModuleGc(lowerInput);
        this.gcState.lower = lowered;
        this.predIndex = lowered.predIndex;
        for (const uh of lowered.unsupportedHosts) {
          this.unsupported.push(`GC 范围外静态宿主 ${uh.hostKind} ${uh.name}：${uh.reason}`);
        }
        for (const entry of lowered.typeTable) {
          if (entry.desc.kind === "enum") {
            const hasRec = Object.values(entry.desc.variants).some((v) => v.payloadKind === "record");
            if (hasRec) this.gcState.enumRecordGcNames.add(entry.desc.typeKey);
          }
        }
      } catch (err) {
        if (err instanceof LowerUnsupportedError) {
          this.gcState.lowerError = `${err.code}：${err.message}`;
          this.unsupported.push(this.gcState.lowerError);
        } else {
          throw err;
        }
      }
    }
    this.emit(`"use strict";`, 0);
    this.emit(`return function install(rt, J) {`, 0);
    const gcTypeInsertPos = this.lines.length;
    for (const s of this.structs.values()) this.emitType(s);
    for (const d of this.onlyEnums.values()) this.emitEnum(d);
    for (const d of this.onlyErrors.values()) this.emitError(d);
    // 先预登记全部 impl 关联常量的 JS 名，再统一发射顶层常量与 impl 常量，消除声明顺序与跨常量引用依赖
    const implConstEntries = this.implConstList.map((c) => {
      const ie = this.implInfoOf(c.impl);
      const arity = this.implTypeParamsOf(c.impl).length;
      const js = this.claimJs(`C_${ie.tag}_${ident(c.decl.name)}`, `${ie.id}#${c.decl.name}`);
      this.implConstJs.set(`${ie.id}#${c.decl.name}`, { js, arity });
      return { c, js };
    });
    for (const c of this.consts.values()) this.emitConst(c.decl, c.js);
    for (const { c, js } of implConstEntries) {
      this.emitImplConst(c.impl, c.decl, js);
    }
    for (const inp of inputs) {
      this.file = inp.file;
      this.curModKey = modKeyIn(inp.ast, modHead);
      for (const it of inp.ast.items) {
        if (it.kind === "FnDecl" && !it.isIter && it.body !== null) this.emitFn(it, null);
        if (it.kind === "ImplDecl") this.emitImpl(it);
      }
    }
    for (const helper of this.structInvHelpers.values()) {
      this.emitStructInvariantHelper(helper);
    }
    const tests: string[] = [];
    const seenTestNodes = new Set<object>();
    for (const inp of inputs) {
      if (this.testEntryOnly && this.testEntryFiles !== undefined && !this.testEntryFiles.has(resolvePath(inp.file))) {
        continue;
      }
      this.file = inp.file;
      this.curModKey = "<test>";
      inp.ast.items.forEach((it, i) => {
        if (it.kind === "BlueprintTestBlock" || it.kind === "BlueprintAssert") {
          if (seenTestNodes.has(it)) return;
          seenTestNodes.add(it);
        }
        if (it.kind === "BlueprintTestBlock") tests.push(this.emitTest(it, `T_${tests.length}_${i}`));
        if (it.kind === "BlueprintAssert") tests.push(this.emitAssert(it, `A_${tests.length}_${i}`));
      });
    }
    // 将本次生成的 GC 静态类型描述表统一插到 install 开头（含 dictCode 期间按需登记的新条目；无 GC 模块 typeTable.length <= 1 时零发射）
    if (this.gcState.lower !== null && this.gcState.lower.typeTable.length > 1) {
      const gcTypeLines: string[] = [];
      for (let i = 1; i < this.gcState.lower.typeTable.length; i++) {
        const entry = this.gcState.lower.typeTable[i]!;
        gcTypeLines.push(`  rt.defineGcType(${entry.idx}, ${JSON.stringify(entry.desc)});`);
      }
      this.lines.splice(gcTypeInsertPos, 0, ...gcTypeLines);
    }
    // 函数表按唯一名；另按声明位置登记一份（`@文件:行:列`）——驱动按声明找函数，两个模块里同名的函数唯一名不同，裸名找不到
    // P-23b：iter fn 为编译期原位展开，不发射独立 JS 函数实体，不入 fns 导出表
    const fnTable = [...this.fns.entries()]
      .filter(([, f]) => !f.decl.isIter)
      .flatMap(([n, f]) => [`${JSON.stringify(n)}: ${f.js}`, `${JSON.stringify(`@${f.decl.span.file}:${f.decl.span.startLine}:${f.decl.span.startCol}`)}: ${f.js}`])
      .join(", ");
    this.emit(`return { fns: { ${fnTable} }, tests: [${tests.join(", ")}] };`, 1);
    this.emit(`};`, 0);
    const qc = this.queryCtx();
    // 运行期的字典查询发生在生成之后：绑定本次生成的名字表，不受其间别的检查 / 生成换掉全局表的影响
    const names = getActiveNames();
    const withNames = <T>(f: () => T): T => {
      const prev = getActiveNames();
      setActiveNames(names);
      try {
        return f();
      } finally {
        setActiveNames(prev);
      }
    };
    // 运行期字典里的类型只带登记名（`Value~acme_j`，叶子字典、模板头、代入后的内层）：在这一个入口按本次生成登记的“唯一名 → 声明身份键”补上键，
    // 否则落到 `<main>` 分支，与静态 `typeid<T>()` 不一致
    const keyByName = new Map<string, string>();
    for (const [d, key] of this.declKeys) {
      const un = this.declNames.get(d);
      if (un !== undefined) keyByName.set(un, key);
    }
    const keyed = (ty: unknown): TypeExpr => {
      const go = (x: unknown): unknown => {
        if (Array.isArray(x)) return x.map(go);
        if (x === null || typeof x !== "object") return x;
        const o = x as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        for (const k of Object.keys(o)) out[k] = go(o[k]);
        const path = o.path as string[] | undefined;
        if (o.kind === "TypeName" && o.declKey === undefined && path?.length === 1) {
          const key = keyByName.get(path[0]!);
          if (key !== undefined) {
            out.declKey = key;
            out.declSegs = 1;
          }
        }
        return out;
      };
      return go(ty) as TypeExpr;
    };
    const predIx = this.gcState.lower?.predIndex ?? this.predIndex;
    const typeQuery: RtTypeQuery = {
      layout: (ty) => withNames(() => evalLayout(keyed(ty), qc)),
      typeId: (ty) => withNames(() => {
        try {
          return evalTypeId(keyed(ty), qc).id;
        } catch (err) {
          if (err instanceof UnresolvedConstArgError) throw new Unrunnable(err.message);
          throw err;
        }
      }),
      predMask: (ty) => withNames(() => (predIx !== null ? computePredMask(predIx, keyed(ty)) : null)),
    };
    return {
      code: this.lines.join("\n"),
      unsupported: this.unsupported,
      typeQuery,
      arenaStats: this.arenaEmit.stats,
      fileModKeys,
      gcGuardAuditReport: this.gcState.lower?.guardAuditReport ?? {
        schemaVersion: 1,
        entries: [],
        summary: { total: 0, elided: 0, active: 0 },
      },
      gcLower: this.gcState.lower,
    };
  }

  private initBuiltins(): void {
    const fakeSpan: SourceSpan = { file: "", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };
    const mkRange = (name: string): StructDecl => ({
      kind: "StructDecl",
      attrs: [],
      vis: "pub",
      name,
      typeParams: [],
      members: [
        { kind: "FieldDecl", vis: "pub", name: "start", type: { kind: "TypeName", path: ["T"], segArgs: [[]], span: fakeSpan }, default: null, span: fakeSpan },
        { kind: "FieldDecl", vis: "pub", name: "end", type: { kind: "TypeName", path: ["T"], segArgs: [[]], span: fakeSpan }, default: null, span: fakeSpan },
      ],
      span: fakeSpan,
    });
    this.structs.set("Range", mkRange("Range"));
    this.structs.set("RangeInclusive", mkRange("RangeInclusive"));
    // FFI-1（P-39 §4 / 第 0 步核对补充 #8）：内建 0B 标记类型 Phantom<T> 复用空结构体路径（用户同名 struct Phantom 优先遮蔽）
    this.structs.set("Phantom", {
      kind: "StructDecl",
      attrs: [{ kind: "Attribute", name: "builtin", args: [], hasParens: false, span: fakeSpan }],
      vis: "pub",
      name: "Phantom",
      typeParams: [{ kind: "TypeParam", name: "T", isConst: false, constType: null, bounds: [], span: fakeSpan }],
      members: [],
      span: fakeSpan,
    });
    for (const [k, members] of Object.entries(BUILTIN_TYPE_SET_ALIASES)) {
      this.typeSets.set(
        k,
        members.map((m) => ({ kind: "TypeName" as const, path: [m], segArgs: [[]], span: fakeSpan })),
      );
    }
    for (const v of ["Less", "Equal", "Greater"]) {
      this.variants.set(`Ordering.${v}`, { owner: "Ordering", name: v, tuple: 0, tupleTypes: null, record: null, recordTypes: null });
    }
    for (const v of FAULT_CODE_VARIANTS) {
      this.variants.set(`FaultCode.${v}`, { owner: "FaultCode", name: v, tuple: 0, tupleTypes: null, record: null, recordTypes: null });
    }
    this.variants.set("SlotPut.Placed", { owner: "SlotPut", name: "Placed", tuple: 1, tupleTypes: null, record: null, recordTypes: null });
    this.variants.set("SlotPut.Full", { owner: "SlotPut", name: "Full", tuple: 1, tupleTypes: null, record: null, recordTypes: null });
    // 单一真值源：全部内建错误变体从 library/builtin/*.jni（builtins.gen.ts）动态装载，不再手写变体清单
    for (const err of BUILTIN_ERRORS_ALL) {
      for (const v of err.variants) {
        this.variants.set(`${err.name}.${v}`, { owner: err.name, name: v, tuple: 0, tupleTypes: null, record: null, recordTypes: null });
      }
    }
  }

  private collect(inp: CoreGenInput, modHead: string, pendingImpls: { readonly impl: ImplDecl; readonly modKey: string }[]): void {
    const inpModKey = modKeyIn(inp.ast, modHead);
    for (const it of inp.ast.items) {
      // 声明的身份键与唯一名（标签）；其余各表按唯一名登记、按类型名节点的身份查
      let un = "";
      if ("name" in it && typeof it.name === "string" && ["StructDecl", "TypeAliasDecl", "ConstDecl", "EnumDecl", "ErrorDecl", "FnDecl", "TraitDecl", "StaticDecl"].includes(it.kind)) {
        const key = declKeyOfDecl(inpModKey, it.name);
        un = unameOfKey(key);
        this.declNames.set(it, un);
        this.declKeys.set(it, key);
      }
      switch (it.kind) {
        case "StructDecl": {
          // 关闭 D418：配对 .jn 重述 struct 省略 invariant 时，继承 .jni 蓝图结构体声明中的 InvariantClause/InvariantBlock
          const prevStruct = this.structs.get(un);
          const hasOwnInv = it.members.some((m) => m.kind === "InvariantClause" || m.kind === "InvariantBlock");
          const prevInvs = prevStruct !== undefined && !hasOwnInv
            ? prevStruct.members.filter((m) => m.kind === "InvariantClause" || m.kind === "InvariantBlock")
            : [];
          const mergedStruct: StructDecl = prevInvs.length > 0 ? { ...it, members: [...it.members, ...prevInvs] } : it;
          this.structs.set(un, mergedStruct);
          for (const m of mergedStruct.members) {
            if (m.kind === "ConstDecl") {
              this.consts.set(`${un}.${m.name}`, { decl: m, js: this.claimJs(`C_${ident(un)}_${ident(m.name)}`, `${un}.${m.name}`) });
            }
          }
          break;
        }
        case "TypeAliasDecl":
          // R8：泛型别名也要登记——expandAliasWithMap 靠它展开 `AG<u8>`（sizeof/布局唯一真值）
          this.rawTypeAliases.set(un, it);
          break;
        case "ConstDecl":
          this.consts.set(un, { decl: it, js: this.claimJs(`C_${ident(un)}`, un) });
          break;
        case "EnumDecl":
        case "ErrorDecl":
          this.enums.set(un, it);
          if (it.kind === "EnumDecl") this.onlyEnums.set(un, it);
          else this.onlyErrors.set(un, it);
          for (const v of it.variants) {
            this.variants.set(`${un}.${v.name}`, {
              owner: un,
              name: v.name,
              tuple: v.tuplePayload?.length ?? 0,
              tupleTypes: v.tuplePayload ?? null,
              record: v.recordPayload?.map((f) => f.name) ?? null,
              recordTypes: v.recordPayload ?? null,
            });
          }
          break;
        case "FnDecl":
          if (it.body === null) this.contracts.set(un, it);
          else this.fns.set(un, { decl: it, owner: null, js: this.claimJs(`F_${ident(un)}`, un), key: un });
          break;
        case "TraitDecl": {
          const mergedTr = mergeTraitDeclContracts(this.traits.get(un), it);
          this.traits.set(un, mergedTr);
          this.traitsByDeclKey.set(declKeyOfDecl(inpModKey, it.name), mergedTr);
          break;
        }
        case "ImportDecl":
          this.importAliases.add(lastSeg(it.path));
          if (it.path.length > 0) this.importRoots.add(it.path[0]!);
          break;
        case "ImportCDecl":
          this.importAliases.add(it.alias);
          this.importCAliases.add(it.alias);
          break;
        case "ImplDecl": {
          pendingImpls.push({ impl: it, modKey: inpModKey });
          break;
        }
        default:
          break;
      }
    }
  }

  private collectImpl(it: ImplDecl, implModKey: string): void {
    this.implModKeys.set(it, implModKey);
    const owner = implOwner(it, this.rawTypeAliases);
    for (const m of it.members) {
      if (m.kind === "ConstDecl") {
        // P-24：impl 常量按实体分发射体——`impl W<i32>.K`/`impl W<u8>.K` 不同值
        this.implConstList.push({ impl: it, decl: m });
        continue;
      }
      if (m.kind !== "FnDecl") continue;
      if (m.isIter) continue;
      if (m.body === null) {
        // 关闭 D443（设计卡 FC-5）：双后端共用中立层 blueprintContractKey，按目标类型形状与 traitKey 建键
        const k = blueprintContractKey({
          modKey: implModKey,
          fnName: m.name,
          implDecl: it,
          typeAliases: this.rawTypeAliases,
        });
        if (k !== null) this.contracts.set(k, m);
        continue;
      }
      let tbl = this.methods.get(owner);
      if (tbl === undefined) {
        tbl = new Map();
        this.methods.set(owner, tbl);
      }
      const ie = this.implInfoOf(it);
      const traitDeclKey = traitDeclKeyOfImpl(it);
      const pEntry = this.providerTable !== null ? entryForImplDecl(this.providerTable, it, implModKey) : undefined;
      const pSlot = pEntry?.slots.get(m.name);
      const providerFn = pSlot?.kind === "own" && pSlot.providerFn !== null ? pSlot.providerFn : undefined;
      const list = tbl.get(m.name);
      const fi: FnInfo = {
        decl: m,
        owner,
        js: this.claimJs(`M_${ie.tag}_${ident(m.name)}`, `${ie.id}#${m.name}`),
        implDecl: it,
        implId: ie.id,
        implModKey,
        traitDeclKey,
        ...(providerFn !== undefined ? { providerFn } : {}),
      };
      if (list === undefined) tbl.set(m.name, [fi]);
      else list.push(fi);
      if (providerFn !== undefined) this.fnInfoByKey.set(providerFn, fi);
    }
  }

  // ---- 输出 ------------------------------------------------------------------

  private emit(line: string, indent = this.indent): void {
    this.lines.push(`${"  ".repeat(indent)}${line}`);
  }

  private site(span: SourceSpan): string {
    // 用 span 自带的文件名：契约来自 .jni、函数体来自 .jn 时点位各归其文件
    return JSON.stringify(`${span.file !== "" ? span.file : this.file}:${span.startLine}:${span.startCol}`);
  }

  private tmp(code: string): string {
    const n = `$t${this.tmpN++}`;
    this.emit(`const ${n} = ${code};`);
    return n;
  }

  private open(head: string): void {
    this.emit(`${head} {`);
    this.indent++;
  }

  private close(tail = ""): void {
    this.indent--;
    this.emit(`}${tail}`);
  }

  // ---- 作用域 ----------------------------------------------------------------

  /** `rcheck` 围栏的编译期清单栈（词法信息，不是运行期状态；设计卡 §4）：`gp` 取 guard 时按 `RcheckGuard.root` 校验根名在栈里（FC-5） */
  private readonly fenceStack: Set<string>[] = [];

  private pushScope(): void {
    this.scopes.push(new Map());
    this.fn?.slotScopes.push(new Map());
  }

  private popScope(): void {
    this.scopes.pop();
    this.fn?.slotScopes.pop();
  }

  // ---- S2.6-3 共用 GC 降级产物查询与发射辅助（设计卡 §3.1～§3.3） ---------------

  private emptyGcFields(): Pick<
    FnCtx,
    "gcPlan" | "sfVar" | "defaultImpl" | "slotScopes" | "paramSlotByNode" | "localSlotsByNode" | "tempSlotByNode" | "kaSlotsByNode" | "closureRootByNode" | "mutParamSlots"
  > {
    return {
      gcPlan: null,
      sfVar: null,
      defaultImpl: null,
      slotScopes: [new Map()],
      paramSlotByNode: new Map(),
      localSlotsByNode: new Map(),
      tempSlotByNode: new Map(),
      kaSlotsByNode: new Map(),
      closureRootByNode: new Map(),
      mutParamSlots: new Set(),
    };
  }

  private buildFnGcFields(
    plan: FnShadowPlan | null,
    sfVar: string | null,
    defaultImpl: ImplDecl | null,
  ): Pick<
    FnCtx,
    "gcPlan" | "sfVar" | "defaultImpl" | "slotScopes" | "paramSlotByNode" | "localSlotsByNode" | "tempSlotByNode" | "kaSlotsByNode" | "closureRootByNode" | "mutParamSlots"
  > {
    const paramSlotByNode = new Map<object, RootSlotRef>();
    const localSlotsByNode = new Map<object, Map<string, RootSlotRef>>();
    const tempSlotByNode = new Map<object, RootSlotRef>();
    const kaSlotsByNode = new Map<object, ShadowSlotSpec[]>();
    const closureRootByNode = new Map<object, CompositeRootSpec>();
    const mutParamSlots = new Set<number>();

    if (plan !== null) {
      const addLocal = (node: object, name: string, ref: RootSlotRef): void => {
        let m = localSlotsByNode.get(node);
        if (m === undefined) {
          m = new Map();
          localSlotsByNode.set(node, m);
        }
        m.set(name, ref);
      };
      for (const s of plan.directSlots) {
        const ref: RootSlotRef = { kind: "direct", slotIdx: s.slotIdx };
        if (s.isMutParam) mutParamSlots.add(s.slotIdx);
        if (s.kind === "direct_param" && s.astNode !== null) {
          paramSlotByNode.set(s.astNode, ref);
        } else if (s.kind === "direct_local" && s.astNode !== null) {
          addLocal(s.astNode, s.name, ref);
        } else if (s.kind === "temp_ka_guard" && s.astNode !== null) {
          let arr = kaSlotsByNode.get(s.astNode);
          if (arr === undefined) {
            arr = [];
            kaSlotsByNode.set(s.astNode, arr);
          }
          arr.push(s);
        } else if (
          (s.kind === "temp_arg" || s.kind === "temp_recv" || s.kind === "temp_ctor_field" || s.kind === "temp_host") &&
          s.astNode !== null
        ) {
          tempSlotByNode.set(s.astNode, ref);
        }
      }
      for (const c of plan.compositeRoots) {
        const ref: RootSlotRef = { kind: "composite", rootSlotId: c.rootSlotId };
        if (c.hostKind === "stack_param") {
          paramSlotByNode.set(c.astNode, ref);
        } else if (c.hostKind === "stack_local") {
          addLocal(c.astNode, c.name, ref);
        } else if (c.hostKind === "stack_closure_env") {
          closureRootByNode.set(c.astNode, c);
        } else if (c.hostKind === "stack_temp") {
          tempSlotByNode.set(c.astNode, ref);
        }
      }
      for (const [expr, ref] of plan.tempRootByExpr) {
        if (ref.kind === "direct" && plan.directSlots[ref.slotIdx]?.kind === "temp_ka_guard") continue;
        if (!tempSlotByNode.has(expr)) tempSlotByNode.set(expr, ref);
      }
    }

    return {
      gcPlan: plan,
      sfVar,
      defaultImpl,
      slotScopes: [new Map()],
      paramSlotByNode,
      localSlotsByNode,
      tempSlotByNode,
      kaSlotsByNode,
      closureRootByNode,
      mutParamSlots,
    };
  }

  private lookupFnPlan(key: FnPlanKey, label: string): FnShadowPlan | null {
    const lowered = this.gcState.lower;
    if (lowered === null) return null;
    const di = this.gcState.defaultImpl;
    let plan: FnShadowPlan | undefined;
    if (di !== null) {
      if (key.kind === "FnDecl") plan = lowered.defaultMethodPlans.get(di)?.get(key);
      else if (key.kind === "ClosureExpr") plan = lowered.defaultMethodClosurePlans.get(di)?.get(key);
      else plan = lowered.fnPlans.get(key);
    } else {
      plan = lowered.fnPlans.get(key);
    }
    if (plan === undefined) {
      throw new Error(`FC-7 内部错误：共用降级层缺少执行单元 ${label} 的 FnShadowPlan`);
    }
    return plan;
  }

  private lookupClosureEnvTypeIdx(e: Extract<Expr, { kind: "ClosureExpr" }>): number {
    const lowered = this.gcState.lower;
    if (lowered === null) return 0;
    const di = this.gcState.defaultImpl;
    if (di !== null) return lowered.defaultMethodClosureEnvTypeIdx.get(di)?.get(e) ?? 0;
    return lowered.closureEnvTypeIdx.get(e) ?? 0;
  }

  private lookupGuardSites(node: object, kind?: GcGuardSiteKind): readonly GcGuardSiteInfo[] {
    const lowered = this.gcState.lower;
    if (lowered === null) return [];
    const list = lowered.guardSites.byNode.get(node);
    if (list === undefined || list.length === 0) return [];
    const di = this.gcState.defaultImpl;
    return list.filter(
      (s) => (di === null ? s.ownerImpl === undefined : s.ownerImpl === di) && (kind === undefined || s.kind === kind),
    );
  }

  private lookupForGcIter(s: object): GcForIterPlan | null {
    const lowered = this.gcState.lower;
    if (lowered === null) return null;
    const list = lowered.guardSites.forGcIterByStmt?.get(s);
    if (list === undefined || list.length === 0) return null;
    const di = this.gcState.defaultImpl;
    return list.find((p) => (di === null ? p.ownerImpl === undefined : p.ownerImpl === di)) ?? null;
  }

  private lookupMatchGcAnchor(e: object): GcMatchAnchorPlan | null {
    const lowered = this.gcState.lower;
    if (lowered === null) return null;
    const list = lowered.guardSites.matchGcAnchorByExpr?.get(e);
    if (list === undefined || list.length === 0) return null;
    const di = this.gcState.defaultImpl;
    return list.find((p) => (di === null ? p.ownerImpl === undefined : p.ownerImpl === di)) ?? null;
  }

  private lookupNonKaTempRoot(node: object | null | undefined): RootSlotRef | null {
    if (node === null || node === undefined || this.fn === null) return null;
    return this.fn.tempSlotByNode.get(node) ?? null;
  }

  private registerBindSlot(name: string, ref: RootSlotRef | null): void {
    if (ref === null || this.fn === null) return;
    const top = this.fn.slotScopes[this.fn.slotScopes.length - 1];
    if (top !== undefined) top.set(name, ref);
  }

  private lookupBindSlot(name: string): RootSlotRef | null {
    if (this.fn === null) return null;
    for (let i = this.fn.slotScopes.length - 1; i >= 0; i--) {
      const hit = this.fn.slotScopes[i]?.get(name);
      if (hit !== undefined) return hit;
    }
    return null;
  }

  private gcTypeDictsArg(): string {
    if (this.fn !== null && this.fn.typeParams.length > 0) {
      return `[${this.fn.typeParams.map((_, i) => `__td${i}`).join(", ")}]`;
    }
    return "undefined";
  }

  private curAllTypeParams(): readonly TypeParam[] {
    const own = this.curFnDecl !== null ? this.curFnDecl.typeParams : [];
    return this.implTps.length > 0 ? [...this.implTps, ...own] : own;
  }

  private emitBindCellRoot(cellJs: string, ref: RootSlotRef | null, st: string): void {
    if (ref === null || this.fn === null || this.fn.gcPlan === null) return;
    if (ref.kind === "direct") {
      if (this.fn.sfVar === null) return;
      this.emit(`rt.gcShadowSet(${this.fn.sfVar}, ${ref.slotIdx}, J.cellGcVal(rt, ${cellJs}, ${st}), ${st});`);
      this.emit(`rt.gcShadowBindCell(${this.fn.sfVar}, ${ref.slotIdx}, ${cellJs}, ${st});`);
      return;
    }
    const spec = this.fn.gcPlan.compositeRoots[ref.rootSlotId];
    if (spec === undefined) return;
    this.emit(
      `J.compLink(rt, ${cellJs}, ${spec.typeIdx}, ${JSON.stringify(spec.hostKind)}, ${JSON.stringify(spec.name)}, ${st}, ${this.gcTypeDictsArg()});`,
    );
  }

  private emitClearRoot(cellJs: string, ref: RootSlotRef | null, st: string): void {
    if (ref === null || this.fn === null) return;
    if (ref.kind === "direct") {
      if (this.fn.sfVar !== null) this.emit(`rt.gcShadowSet(${this.fn.sfVar}, ${ref.slotIdx}, null, ${st});`);
      return;
    }
    this.emit(`J.compUnlink(rt, ${cellJs}, ${st});`);
  }

  private isOwnConsumedTempArg(e: Expr): boolean {
    return this.fn?.gcPlan?.ownConsumedArgExprs.has(e) === true;
  }

  private shouldDeferCallArg(a: { mode: "mut" | "own" | null; value: Expr }): boolean {
    return (a.mode === "own" || this.isOwnConsumedTempArg(a.value)) && this.lookupNonKaTempRoot(a.value) !== null;
  }

  private emitBindKaGuard(node: object, guardLocOrCellJs: string, isCell: boolean, st: string, guardIdx = 0): void {
    if (this.fn === null || this.fn.sfVar === null) return;
    const slots = this.fn.kaSlotsByNode.get(node);
    const slot = slots?.[guardIdx] ?? slots?.[0];
    if (slot === undefined) return;
    const cellExpr = isCell ? guardLocOrCellJs : `${guardLocOrCellJs}.cell`;
    this.emit(`J.bindKaGuard(rt, ${this.fn.sfVar}, ${slot.slotIdx}, ${cellExpr}, ${st});`);
  }

  private emitFnExitUnwind(st: string, heldVal?: string, checkRaiseInv = true): void {
    const f = this.fn;
    if (checkRaiseInv && f?.structInv !== undefined && f.structInv.policy.raiseExit) {
      // D394（设计卡 FC-12）：raiseExit 出口 invariant 同样属纯只读逻辑观察，try/finally 保护局部活跃 mut 视图并保证计数归零
      this.emit(`rt.enterContractRead();`);
      this.open(`try`);
      this.emitStructInvCall(f.structInv.helper, `rt.place(${f.structInv.selfJs}, ${st})`, st);
      this.close(` finally {`);
      this.indent++;
      this.emit(`rt.exitContractRead();`);
      this.close();
    }
    const d0 = f?.d0 ?? "0";
    const smark = f?.smark ?? "0";
    if (heldVal !== undefined) {
      this.emit(`rt.unwindToWithHeld(${d0}, ${heldVal}, ${st});`);
    } else {
      this.emit(`rt.unwindTo(${d0}, ${st});`);
    }
    this.emit(`rt.stackRestore(${smark}, ${st});`);
  }

  private recordMutPassThrough(
    a: { mode: "mut" | "own" | null; value: Expr },
    mutRefreshSlots?: { slotIdx: number; cellJs: string }[],
  ): void {
    if (a.mode !== "mut" || mutRefreshSlots === undefined || this.fn === null || this.fn.sfVar === null) return;
    const name = a.value.kind === "IdentExpr" ? a.value.name : a.value.kind === "SelfExpr" ? "self" : null;
    if (name === null) return;
    const ref = this.lookupBindSlot(name);
    if (ref?.kind !== "direct" || !this.fn.mutParamSlots.has(ref.slotIdx)) return;
    const cellJs = this.lookup(name);
    if (cellJs !== null && !mutRefreshSlots.some((x) => x.slotIdx === ref.slotIdx)) {
      mutRefreshSlots.push({ slotIdx: ref.slotIdx, cellJs });
    }
  }

  private bind(name: string): string {
    const js = this.freshJs(name);
    this.registerName(name, js);
    return js;
  }
  /** 取一个新的 JS 名字，先不进作用域：`val x = x + 1` 的初值里的 `x` 是外层绑定，新绑定要等初值生成完才可见（台账 D52） */
  private freshJs(name: string): string {
    return `$${ident(name)}_${this.tmpN++}`;
  }
  private registerName(name: string, js: string): void {
    const top = this.scopes[this.scopes.length - 1];
    if (top === undefined) throw new Error("gen：无作用域");
    top.set(name, js);
  }

  private lookup(name: string): string | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const hit = this.scopes[i]?.get(name);
      if (hit !== undefined) return hit;
    }
    return null;
  }

  // ---- 类型与函数 ------------------------------------------------------------

  private classifyTypeAliases(): void {
    const isTraitKey = (k: string): boolean => this.traits.has(k) || BUILTIN_TRAITS.has(k) || AUTO_MARKER_TRAITS.has(k);
    for (const [k, sups] of collectUserTraitSupertraits(this.traits)) this.userTraitSupertraits.set(k, sups);
    const classified = classifyTypeAliases({
      rawAliases: this.rawTypeAliases,
      isTraitKey,
      userTraitSupertraits: this.userTraitSupertraits,
      builtinTypeSets: this.typeSets,
    });
    for (const [k, d] of classified.valueAliases) {
      this.valueAliasDecls.set(k, d);
      if (d.typeParams.length === 0 && d.targets[0] !== undefined) this.typeAliases.set(k, d.targets[0]!);
    }
    for (const [k, list] of classified.typeSets) this.typeSets.set(k, list);
    for (const [k, ba] of classified.boundAliases) this.boundAliases.set(k, ba);
  }

  private effectiveTypeParams(d: FnDecl, blueprint?: FnDecl): readonly TypeParam[] {
    if (blueprint === undefined || blueprint.typeParams.length === 0) return d.typeParams;
    const base = d.typeParams.length > 0 ? d.typeParams : blueprint.typeParams;
    return base.map((tp, i) => {
      const bpTp = blueprint.typeParams.find((b) => b.name === tp.name) ?? blueprint.typeParams[i];
      if (bpTp === undefined) return tp;
      return {
        ...tp,
        bounds: tp.bounds ?? bpTp.bounds,
        unionBounds: tp.unionBounds ?? bpTp.unionBounds,
        isConst: tp.isConst ?? bpTp.isConst,
        constType: tp.constType ?? bpTp.constType,
      };
    });
  }

  /**
   * 提取泛型形参 `tp` 的类型集候选列表 $S_j = [\tau_0, \dots, \tau_{n-1}]$（按 `(pkgModKey, canonicalKey)` 字典序去重排序，P-17 §2.4 规则 4；台账 D193 保留完整 TypeExpr）。
   * 若 `tp` 不是类型集约束形参，返回 `null`。
   */
  private getTypeParamCandidates(tp: TypeParam): TsCand[] | null {
    if (tp.isConst) return null;
    const exp = expandTypeParamConstraints(tp, this.boundAliasCtx);
    if (exp.rawUnionTypes === null || exp.rawUnionTypes.length === 0) return null;
    const rawTargets: TypeExpr[] = [...exp.rawUnionTypes];
    const flat: TypeExpr[] = [];
    const collect = (t: TypeExpr, seen: Set<string>): void => {
      if (t.kind === "TypeName") {
        const name = nomName(t);
        const ts = this.typeSets.get(name);
        if (ts !== undefined && !seen.has(name)) {
          seen.add(name);
          for (const item of ts) collect(item, seen);
          seen.delete(name);
          return;
        }
      }
      const resolved = this.resolveType(t) ?? t;
      if (resolved.kind === "TypeName") {
        const rName = nomName(resolved);
        const ts = this.typeSets.get(rName);
        if (ts !== undefined && !seen.has(rName)) {
          seen.add(rName);
          for (const item of ts) collect(item, seen);
          seen.delete(rName);
          return;
        }
      }
      flat.push(resolved);
    };
    for (const rt of rawTargets) collect(rt, new Set());
    const qCtx = this.queryCtx();
    const bySortKey = new Map<string, TsCand>();
    for (const c of flat) {
      const full = this.resolveTypeFull(c);
      let pkgModKey: string;
      let canonicalKey: string;
      let dictKey: string;
      try {
        ({ pkgModKey, canonicalKey } = canonicalTypeParts(full, qCtx));
        dictKey = tsDictKeyOf(
          full,
          (n) => this.resolveOwnerName(n),
          (arr) => {
            const n = arr.lenExpr !== undefined ? evalConstTypeQuery(arr.lenExpr, qCtx) : null;
            return n !== null ? String(n) : arr.len.replaceAll("_", "");
          },
          (e) => {
            const v = this.evalConstExpr(e);
            return v !== null ? String(v) : null;
          },
        );
      } catch (err) {
        if (err instanceof UnresolvedConstArgError) return null;
        throw err;
      }
      const sortKey = `${pkgModKey}::${canonicalKey}`;
      const rawHead = full.kind === "TypeName" ? this.resolveOwnerName(nomName(full)) : canonicalKey;
      const head = rawHead === "isize" ? "i64" : rawHead === "usize" ? "u64" : rawHead;
      if (!bySortKey.has(sortKey)) {
        bySortKey.set(sortKey, { sortKey, type: full, dictKey, head });
      }
    }
    return [...bySortKey.values()]
      .sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  }

  /** 生成基于候选序号见证参数 `__ts_<Param>` 的穷尽 `switch` 分派（P-17 §2.4 规则 4） */
  private emitTypeSetSwitch(
    tpName: string,
    cands: readonly TsCand[],
    branchCode: (cand: TsCand, idx: number) => string,
  ): string {
    const out = `$ts${this.tmpN++}`;
    const tsVar = `__ts_${ident(tpName)}`;
    this.emit(`let ${out};`);
    this.open(`switch (${tsVar})`);
    cands.forEach((cand, idx) => {
      const isLast = idx === cands.length - 1;
      this.emit(`${isLast ? "default" : `case ${idx}`}: ${out} = ${branchCode(cand, idx)}; break;`);
    });
    this.close();
    return out;
  }

  private resolveType(t: TypeExpr | null, seen = new Set<string>()): TypeExpr | null {
    if (t === null) return null;
    if (t.kind === "TypeName" && (t.segArgs[t.segArgs.length - 1]?.length ?? 0) === 0) {
      const name = nomName(t);
      const target = this.typeAliases.get(name);
      if (target !== undefined && !seen.has(name)) {
        seen.add(name);
        return this.resolveType(target, seen);
      }
    }
    return t;
  }

  /**
   * 关联函数 / 变体构造的“拥有者”节点：非局部的标识符（`Box.make`），或解析器写了身份的模块限定类型（`a.Box.make`，台账 D66）。
   * `raw` 是源码里的末段名，`owner` 是唯一名（别名已展开）
   */
  private staticOwnerOf(t: Expr): { readonly raw: string; readonly owner: string } | null {
    if (t.kind === "IdentExpr") {
      if (t.declKey !== undefined) {
        const uk = unameOfKey(t.declKey);
        if (this.consts.has(uk) || this.fns.has(uk)) return null;
        return { raw: t.name, owner: this.resolveOwnerName(uk) };
      }
      return this.lookup(t.name) === null ? { raw: t.name, owner: this.resolveOwnerName(identName(t)) } : null;
    }
    if (t.kind === "FieldExpr" && t.declKey !== undefined) return { raw: t.name, owner: this.resolveOwnerName(unameOfKey(t.declKey)) };
    return null;
  }
  private resolveOwnerName(name: string): string {
    // 关闭 D417：同时展开非泛型与泛型单目标值别名（排除类型集别名与约束别名，FC-4）
    const seen = new Set<string>();
    let cur = name;
    while (!seen.has(cur)) {
      seen.add(cur);
      const t = this.typeAliases.get(cur);
      if (t !== undefined && t.kind === "TypeName" && t.path.length >= 1) {
        cur = nomName(t);
        continue;
      }
      if (this.typeSets.has(cur) || this.boundAliases.has(cur)) break;
      const rawAl = this.rawTypeAliases.get(cur);
      if (rawAl !== undefined && rawAl.targets.length === 1 && rawAl.targets[0]?.kind === "TypeName" && rawAl.targets[0].path.length >= 1) {
        cur = nomName(rawAl.targets[0]);
        continue;
      }
      break;
    }
    return cur;
  }

  private scalarOf(t: TypeExpr | null): string | null {
    const rt = this.resolveType(t);
    if (rt === null) return null;
    if (rt.kind === "TypeName" && rt.path.length === 1 && SCALARS.has(rt.path[0] ?? "")) return rt.path[0] ?? null;
    return null;
  }

  /** 将类型表达式编码为运行期 SlotTy 表达式（设计卡 §0.4.1 / FC-1..FC-13 / 返工 F1）：
   *  经 resolveTypeFull 展开 Self、普通别名与泛型别名（含模块限定别名）；覆盖标量、guard、可空标量/元组、递归元组、裸泛型/类型集形参（经 __tdN.name） */
  private slotTyCode(t: TypeExpr | null): string | null {
    if (t === null) return null;
    const rt = this.resolveTypeFull(t);
    if (rt.kind === "TypeRef") {
      return rt.ctor === "borrow" ? '"guard"' : null;
    }
    const s = this.scalarOf(rt);
    if (s !== null) return JSON.stringify(s);
    // 关闭 D351（设计卡 FC-3）：字符串三态走既有 slotTyCode -> normalizeSlotTy -> Runtime.coerce 单一边界通道（不改 scalarOf）
    if (
      rt.kind === "TypeName" &&
      rt.path.length === 1 &&
      (rt.segArgs[0]?.length ?? 0) === 0 &&
      (rt.path[0] === "str" || rt.path[0] === "String" || rt.path[0] === "literal")
    ) {
      return JSON.stringify(rt.path[0]);
    }
    if (rt.kind === "TypeNullable") {
      const inner = this.slotTyCode(rt.inner);
      if (inner === null) return null;
      if (inner.startsWith('"')) return JSON.stringify(`${JSON.parse(inner) as string}?`);
      return `((__t) => (__t ? __t + "?" : null))(${inner})`;
    }
    if (rt.kind === "TypeTuple" && rt.items.length >= 2) {
      const parts = rt.items.map((it) => this.slotTyCode(it));
      if (parts.every((p) => p === null)) return null;
      if (parts.every((p) => p === null || p.startsWith('"'))) {
        const str = `(${parts.map((p) => (p === null ? "_" : (JSON.parse(p) as string))).join(", ")})`;
        return JSON.stringify(str);
      }
      const tmpl = parts.map((p) => (p === null ? "_" : `\${${p} ?? "_"}`)).join(", ");
      return `\`(${tmpl})\``;
    }
    const tpIdx = this.bareTypeParamIdx(rt);
    if (tpIdx >= 0) return `(__td${tpIdx}?.name ?? null)`;
    return null;
  }

  /** 结构体字段声明在 emitType 中的静态族规格编码（先经 resolveTypeFull 展开泛型别名，返工 F1） */
  private structFieldTypeSpec(fdType: TypeExpr, structTps: readonly string[]): string | null {
    const rt = this.resolveTypeFull(fdType);
    if (rt.kind === "TypeName" && rt.path.length === 1 && (rt.segArgs[0]?.length ?? 0) === 0) {
      const tp = structTps.indexOf(rt.path[0] ?? "");
      if (tp >= 0) return String(tp);
    }
    if (rt.kind === "TypeNullable") {
      const inner = this.resolveTypeFull(rt.inner);
      if (inner.kind === "TypeName" && inner.path.length === 1 && (inner.segArgs[0]?.length ?? 0) === 0) {
        const tp = structTps.indexOf(inner.path[0] ?? "");
        if (tp >= 0) return `{ tp: ${tp}, nullable: true }`;
      }
    }
    const code = this.slotTyCode(rt);
    return code !== null && code.startsWith('"') ? code : null;
  }

  /** 泛型构造点将结构体/枚举声明层的类型形参替换为具体构造实参（e.inst.ctor） */
  private substTypeParams(t: TypeExpr | null, tps: readonly TypeParam[], args: readonly TypeExpr[] | null | undefined): TypeExpr | null {
    if (t === null || tps.length === 0 || args === null || args === undefined || args.length === 0) return t;
    const map = new Map<string, TypeExpr>();
    tps.forEach((tp, i) => {
      if (!tp.isConst && args[i] !== undefined) map.set(tp.name, args[i]!);
    });
    if (map.size === 0) return t;
    const go = (x: TypeExpr): TypeExpr => {
      switch (x.kind) {
        case "TypeName": {
          if (x.path.length === 1 && (x.segArgs[0]?.length ?? 0) === 0) {
            const sub = map.get(x.path[0] ?? "");
            if (sub !== undefined) return sub;
          }
          const lastArgs = x.segArgs[x.segArgs.length - 1] ?? [];
          if (!lastArgs.some((a) => go(a) !== a)) return x;
          return { ...x, segArgs: [...x.segArgs.slice(0, -1), lastArgs.map(go)] };
        }
        case "TypeArray": return { ...x, elem: go(x.elem) };
        case "TypeSlice": return { ...x, elem: go(x.elem) };
        case "TypeNullable": return { ...x, inner: go(x.inner) };
        case "TypeRef": return { ...x, inner: go(x.inner) };
        case "TypeTuple": return { ...x, items: x.items.map(go) };
        case "TypeFn": return { ...x, params: x.params.map(go), ret: { ...x.ret, type: go(x.ret.type) } };
        default: return x;
      }
    };
    return go(t);
  }

  /** 在类型边界定型（B2b 统一经 slotTyCode → rt.coerce；定长数组逐元素定型并保留精确 elemTy） */
  private coerce(v: string, t: TypeExpr | null, span: SourceSpan): string {
    if (t === null) return v;
    const slot = this.slotTyCode(t);
    if (slot !== null) return `rt.coerce(${v}, ${slot}, ${this.site(span)})`;
    const rt = this.resolveTypeFull(t);
    if (rt.kind === "TypeArray") {
      const elemSlot = this.slotTyCode(rt.elem);
      const elemDict = this.dictCode(rt.elem, null, this.site(span));
      if (elemSlot !== null) {
        return `J.mapArr(rt, ${v}, (x) => rt.coerce(x, ${elemSlot}, ${this.site(span)}), ${elemSlot}${elemDict !== null ? `, ${elemDict}` : ""})`;
      }
      if (elemDict !== null) {
        return `J.mapArr(rt, ${v}, (x) => x, null, ${elemDict})`;
      }
    }
    if (
      (rt.kind === "TypeSlice" && rt.mutable !== true) ||
      (rt.kind === "TypeNullable" && rt.inner.kind === "TypeSlice" && rt.inner.mutable !== true)
    ) {
      return `rt.demote(${v}, ${this.site(span)})`;
    }
    return v;
  }

  /** R10-M2：trait 默认方法体织入 impl 发射时 `Self` := impl 目标（desugar selfAlias 的发射侧对应物）。
   *  递归代入；`Self.X` 关联投影发射层不解析（检查器已在 impl 侧定型），implSelf 为空时恒等。 */
  private substSelfTy(t: TypeExpr): TypeExpr {
    const s = this.implSelf;
    if (s === null) return t;
    switch (t.kind) {
      case "TypeName": {
        if (t.path.length === 1 && t.path[0] === "Self" && (t.segArgs[0]?.length ?? 0) === 0) return s;
        const args = t.segArgs[t.segArgs.length - 1] ?? [];
        if (!args.some((a) => this.substSelfTy(a) !== a)) return t;
        const segArgs = t.segArgs.slice(0, -1);
        segArgs.push(args.map((a) => this.substSelfTy(a)));
        return { ...t, segArgs };
      }
      case "TypeArray": return { ...t, elem: this.substSelfTy(t.elem) };
      case "TypeSlice": return { ...t, elem: this.substSelfTy(t.elem) };
      case "TypeNullable": return { ...t, inner: this.substSelfTy(t.inner) };
      case "TypeRef": return { ...t, inner: this.substSelfTy(t.inner) };
      case "TypeTuple": return { ...t, items: t.items.map((i) => this.substSelfTy(i)) };
      case "TypeFn": return { ...t, params: t.params.map((p) => this.substSelfTy(p)), ret: { ...t.ret, type: this.substSelfTy(t.ret.type) } };
      default: return t;
    }
  }

  /** 目标类型是否提及当前发射函数的裸类型形参（含 impl 层 __td 前段对应的形参名） */
  private mentionsFnTp(t: TypeExpr): boolean {
    const tps = this.fn?.typeParams;
    if (tps === undefined || tps.length === 0) return false;
    const names = new Set(tps);
    let hit = false;
    const go = (x: unknown): void => {
      if (hit || x === null || typeof x !== "object") return;
      if (Array.isArray(x)) { for (const y of x) go(y); return; }
      const o = x as Record<string, unknown>;
      if (o.kind === "TypeName" && Array.isArray(o.path) && o.path.length === 1 && names.has(o.path[0] as string)) { hit = true; return; }
      for (const k of Object.keys(o)) if (!NON_CHILD_KEYS.has(k)) go(o[k]);
    };
    go(t);
    return hit;
  }

  /** R8 + D414/D421：先展泛型别名（`AG<u8>`→`W<u8>`），再经中立层归约具体关联类型投影，再走裸名别名——sizeof/布局/typeid 见真实主体 */
  private resolveTypeFull(t: TypeExpr): TypeExpr {
    const s = this.substSelfTy(t);
    let x = expandAliasWithMap(s, this.rawTypeAliases);
    if (this.assocReduceCtx !== null) {
      const reduced = reduceTypeWithAssoc(x, this.assocReduceCtx, { strict: false });
      if (reduced !== x) x = expandAliasWithMap(reduced, this.rawTypeAliases);
    }
    return this.resolveType(x) ?? x;
  }

  /** 发射期的 JS 名占用表（防线 FC-8）：两个不同的声明映射到同一个 JS 名就是内部错误，不静默合并 */
  private readonly emittedJsIdents = new Map<string, string>();
  private claimJs(js: string, sourceKey: string): string {
    const prior = this.emittedJsIdents.get(js);
    if (prior !== undefined && prior !== sourceKey) throw new Error(`内部错误：JS 标识符 ${js} 被两个不同的声明占用（${prior} 与 ${sourceKey}）`);
    this.emittedJsIdents.set(js, sourceKey);
    return js;
  }

  /**
   * 就地给 `file` 定型时可见的其余声明：同模块的另一半（同干配对的 `.jni` / `.jn`）照原样；别的模块在有包图时取装载器合并好的节点
   * （`.jni` 的签名与 `.jn` 的实现已合并，与检查器一致），否则两份声明各算一个候选，`Box.make(1)` 这类关联调用定不了型
   */
  private declsSeenBy(file: ModuleFile, all: readonly ModuleFile[], pkg: LoadedPackage | null): ModuleFile[] {
    if (pkg === null) return all.filter((x) => x !== file);
    const own = moduleKeyOf(file);
    const out: ModuleFile[] = all.filter((x) => x !== file && moduleKeyOf(x) === own);
    const seen = new Set<string>([own]);
    for (const x of all) {
      const key = moduleKeyOf(x);
      if (seen.has(key)) continue;
      seen.add(key);
      const merged = pkg.moduleByKey.get(key);
      out.push(merged !== undefined ? externalViewOf(merged) : x);
    }
    return out;
  }

  private queryCtx(): TypeQueryContext {
    return {
      pkgRootId: this.pkgRootId,
      targetPtrBytes: this.targetPtrBytes,
      structs: this.structs,
      enums: this.onlyEnums,
      errors: this.onlyErrors,
      resolveType: (t) => this.resolveTypeFull(t),
      evalConstInt: (e) => {
        const v = this.evalConstExpr(e);
        return v !== null ? constIntToSafeNumber(v) : null;
      },
    };
  }

  /** 委托中立层单一真值源 sema/const_eval.ts#evalConstIntExpr（关闭 D412） */
  private constEvalEnv(): ConstIntEvalEnv {
    return {
      targetPtrBytes: this.targetPtrBytes,
      lookupTopConst: (declKey, bareName) => {
        if (declKey !== undefined) {
          const ukey = unameOfKey(declKey);
          const c = this.consts.get(ukey);
          return c !== undefined ? { cycleKey: `const:${declKey}`, decl: c.decl } : null;
        }
        const c = this.consts.get(bareName);
        return c !== undefined ? { cycleKey: `const:${bareName}`, decl: c.decl } : null;
      },
      resolveHostName: (target) => {
        const so = this.staticOwnerOf(target);
        return so !== null ? so.owner : null;
      },
      lookupAssocConst: (target, memberName) => {
        const so = this.staticOwnerOf(target);
        if (so === null) return null;
        const owner = so.owner;
        const key = `${owner}.${memberName}`;
        const staticHead = extractStaticTypePathWithKey(target);
        if (staticHead !== null) {
          const resolvedHead = resolveStaticTypePathHead(
            staticHead.path,
            staticHead.declKey,
            [],
            target.span,
            this.valueAliasDecls,
          );
          const headHasArgs =
            resolvedHead.kind !== "TypeName" ||
            (resolvedHead.segArgs[resolvedHead.segArgs.length - 1]?.length ?? 0) > 0;
          if (headHasArgs) {
            const cands = this.implConstList.filter((x) => x.impl.forType === null && x.decl.name === memberName);
            const matched = pickMatchingImplDecl(cands, resolvedHead, {
              typeAliases: this.valueAliasDecls,
              targetPtrBytes: this.targetPtrBytes,
              strictMatch: true,
            });
            if (matched !== undefined) {
              const ie = this.implInfoOf(matched.impl);
              return { cycleKey: `assoc:${ie.id}#${memberName}`, decl: matched.decl };
            }
            const c = this.consts.get(key) ?? this.consts.get(`${so.raw}.${memberName}`);
            return c !== undefined ? { cycleKey: `assoc:${key}`, decl: c.decl } : null;
          }
        }
        const c = this.consts.get(key) ?? this.consts.get(`${so.raw}.${memberName}`);
        if (c !== undefined) return { cycleKey: `assoc:${key}`, decl: c.decl };
        // 台账 D217：用户类型固有 impl 上的关联常量（如 impl Lim { pub const A: i64 = 6 }）登记在 implConstList，按唯一属主名求值
        const ic = this.implConstList.find(
          (x) =>
            x.impl.forType === null &&
            x.impl.typeParams.length === 0 &&
            (x.impl.target.segArgs[x.impl.target.segArgs.length - 1]?.length ?? 0) === 0 &&
            implOwner(x.impl, this.rawTypeAliases) === owner &&
            x.decl.name === memberName,
        );
        return ic !== undefined ? { cycleKey: `assoc:${key}`, decl: ic.decl } : null;
      },
      resolveIntType: (t) => intScalarOfType(this.resolveTypeFull(t)),
      evalTypeQuery: (tq) => {
        const qCtx = this.queryCtx();
        if (tq.op === "typeid") {
          try {
            return { kind: "int", v: evalTypeId(tq.targetType, qCtx).id, ty: "u64" };
          } catch (err) {
            if (err instanceof UnresolvedConstArgError) return null;
            throw err;
          }
        }
        const layout = evalLayout(tq.targetType, qCtx);
        if (layout === null) return null;
        return { kind: "int", v: BigInt(tq.op === "sizeof" ? layout.size : layout.align), ty: "usize" };
      },
    };
  }

  private evalConstExpr(e: Expr): bigint | null {
    const res = evalConstIntExpr(e, this.constEvalEnv(), null);
    return res.kind === "int" ? res.v : null;
  }

  /** impl 常量发射体：泛型 impl 的常量按 __td 前导取字典（`impl<T> W<T> { const K = sizeof<T>() }`） */
  private emitImplConst(impl: ImplDecl, d: ConstDecl, js: string): void {
    const tps = this.implTypeParamsOf(impl);
    const dicts = tps.map((_, i) => `__td${i}`);
    const mark = this.lines.length;
    const savedIndent = this.indent;
    try {
      this.open(`function ${js}(${dicts.join(", ")})`);
      const savedBoundary = this.pushFreshFnBoundary();
      this.fn = {
        fallible: false, ret: null, d0: "", smark: "", ensures: [], olds: new Map(),
        typeParams: tps.map((tp) => tp.name), typeSetParams: new Map(), emittedTsMaps: new Map(),
        ...this.emptyGcFields(),
      };
      const savedImplTps = this.implTps;
      this.implTps = tps;
      try {
        const v = d.constVal !== undefined
          ? this.emitConstValJs(d.constVal, d.type, d.span)
          : this.coerce(this.gv(d.value, d.type), d.type, d.span);
        this.emit(`return ${v};`);
      } finally {
        this.implTps = savedImplTps;
        this.popFnBoundary(savedBoundary);
      }
      this.close();
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      this.lines.length = mark;
      this.indent = savedIndent;
      const why = `const ${implOwner(impl, this.rawTypeAliases)}.${d.name}：${e.message}（${e.span.file}:${e.span.startLine}）`;
      this.unsupported.push(why);
      this.emit(`function ${js}(${dicts.join(", ")}) { throw new J.Unrunnable(${JSON.stringify(why)}); }`);
    } finally {
      this.indent = savedIndent;
    }
  }

  private emitConst(d: ConstDecl, js: string): void {
    const cache = `$c_${js}`;
    this.emit(`let ${cache};`);
    const mark = this.lines.length;
    const savedIndent = this.indent;
    const savedBoundary = this.pushFreshFnBoundary();
    try {
      this.open(`function ${js}()`);
      this.emit(`if (${cache} !== undefined) return ${cache};`);
      const m = `$m${this.tmpN++}`;
      this.emit(`const ${m} = rt.tmark();`);
      const v = d.constVal !== undefined
        ? this.emitConstValJs(d.constVal, d.type, d.span)
        : this.coerce(this.gv(d.value, d.type), d.type, d.span);
      this.emit(`${cache} = rt.use(${v}, ${this.site(d.span)});`);
      this.emit(`rt.tend(${m}, ${this.site(d.span)});`);
      this.emit(`return ${cache};`);
      this.close();
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      this.lines.length = mark;
      this.indent = savedIndent;
      const why = `const ${d.name}：${e.message}（${e.span.file}:${e.span.startLine}）`;
      this.unsupported.push(why);
      this.emit(`function ${js}() { throw new J.Unrunnable(${JSON.stringify(why)}); }`);
    } finally {
      this.popFnBoundary(savedBoundary);
    }
  }

  private emitType(s: StructDecl): void {
    const fieldDecls = s.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
    const fields = fieldDecls.map((f) => f.name);
    const sn = this.declNames.get(s) ?? s.name; // 运行期标签 = 唯一名
    // 钩子认定只此一处（core/drop_hook.ts，台账 D115）：与检查器同一判定——固有 impl 上的 `fn drop(own self) -> void`；
    // 其余名为 drop 的方法（形状不对、trait 里、`impl Trait for X` 里）是普通方法，不当钩子执行（起点上后端按名字认，与检查器结论相反）
    const h = this.dropHookArg(sn, s.span);
    const structTps = s.typeParams.map((tp) => tp.name);
    const ftEntries: string[] = [];
    const fdEntries: string[] = [];
    const pubFields: string[] = [];
    for (const f of fieldDecls) {
      if (f.vis === "pub") pubFields.push(f.name);
      const spec = this.structFieldTypeSpec(f.type, structTps);
      if (spec !== null) ftEntries.push(`${JSON.stringify(f.name)}: ${spec}`);
      if (f.vis === "pub") {
        const fd = this.fmtDebugDescOf(f.type, 0);
        if (fd !== null) fdEntries.push(`${JSON.stringify(f.name)}: ${JSON.stringify(fd)}`);
      }
    }
    let meta = ftEntries.length > 0 ? `, fieldTypes: { ${ftEntries.join(", ")} }` : "";
    meta += `, pubFields: ${JSON.stringify(pubFields)}, shortName: ${JSON.stringify(s.name)}`;
    if (fdEntries.length > 0) meta += `, fieldDebugDescs: { ${fdEntries.join(", ")} }`;
    if (s.typeParams.length === 0 && s.name !== "Range" && s.name !== "RangeInclusive") {
      const qCtx = this.queryCtx();
      const tExpr: TypeExpr = this.declTypeExpr(s);
      const layout = evalLayout(tExpr, qCtx);
      const id = evalTypeId(tExpr, qCtx).id;
      if (layout !== null) {
        meta += `, size: ${layout.size}n, align: ${layout.align}n, id: ${id}n`;
      }
    }
    this.emit(`rt.defineType(${JSON.stringify(sn)}, { fields: ${JSON.stringify(fields)}, hook: ${h}${meta} });`);
  }

  /**
   * 类型的用户 drop 钩子装配（结构体与枚举共用，台账 D121 ①）：登记名下固有 impl 上有认定的钩子（`core/drop_hook.ts` 唯一判定）时
   * 返回 `(self) => rt.dropDispatch(…)` 源码，否则 `"null"`。
   * R8：drop 钩子按接收者字典树做目标模式分派（`impl<X> Pr<i32,X>` 的 X 是模式绑定非位置切片）
   */
  private dropHookArg(sn: string, span: SourceSpan): string {
    const hook = (this.methods.get(sn)?.get("drop") ?? []).some((fi) => fi.viaDefault !== true && fi.implDecl !== undefined && isDropHook(fi.decl, hostOfImpl(fi.implDecl)));
    return hook ? `(self) => rt.dropDispatch(self, "drop", ${this.site(span)})` : "null";
  }

  /** 声明的类型名节点：路径写声明名，身份键写在 `declKey` 上（布局、`typeid` 取键，不看写法） */
  private declTypeExpr(d: StructDecl | EnumDecl | ErrorDecl): TypeName {
    const key = this.declKeys.get(d);
    return { kind: "TypeName", path: [d.name], segArgs: [[]], span: d.span, ...(key !== undefined ? { declKey: key, declSegs: 1 } : {}) } as TypeName;
  }

  private emitEnum(d: EnumDecl): void {
    const dn = this.declNames.get(d) ?? d.name;
    const vnames = JSON.stringify(d.variants.map((v) => v.name));
    const hk = this.dropHookArg(dn, d.span);
    const hookMeta = hk !== "null" ? `, hook: ${hk}` : "";
    let recFieldsMeta = "";
    const rf: Record<string, string[]> = {};
    const vd: Record<string, (unknown | null)[]> = {};
    for (const v of d.variants) {
      if (v.recordPayload !== null) {
        rf[v.name] = v.recordPayload.map((f) => f.name);
        const ds = v.recordPayload.map((f) => this.fmtDebugDescOf(f.type, 0));
        if (ds.some((x) => x !== null)) vd[v.name] = ds;
      } else if (v.tuplePayload !== null && v.tuplePayload.length > 0) {
        const ds = v.tuplePayload.map((t) => this.fmtDebugDescOf(t, 0));
        if (ds.some((x) => x !== null)) vd[v.name] = ds;
      }
    }
    if (Object.keys(rf).length > 0) recFieldsMeta = `, recordFields: ${JSON.stringify(rf)}`;
    const dbgMeta = `, isPub: ${d.vis === "pub"}, shortName: ${JSON.stringify(d.name)}${
      Object.keys(vd).length > 0 ? `, variantDebugDescs: ${JSON.stringify(vd)}` : ""
    }`;
    if (d.typeParams.length > 0) {
      this.emit(`rt.defineEnum(${JSON.stringify(dn)}, { variants: ${vnames}${hookMeta}${recFieldsMeta}${dbgMeta} });`);
      return;
    }
    const qCtx = this.queryCtx();
    const tExpr: TypeExpr = this.declTypeExpr(d);
    const layout = evalLayout(tExpr, qCtx);
    const id = evalTypeId(tExpr, qCtx).id;
    if (layout !== null) {
      this.emit(`rt.defineEnum(${JSON.stringify(dn)}, { variants: ${vnames}, size: ${layout.size}n, align: ${layout.align}n, id: ${id}n${hookMeta}${recFieldsMeta}${dbgMeta} });`);
    } else {
      this.emit(`rt.defineEnum(${JSON.stringify(dn)}, { variants: ${vnames}${hookMeta}${recFieldsMeta}${dbgMeta} });`);
    }
  }

  /** 错误类型登记：变体文案与记录字段名（合成方法与 parent 链的元数据，core/04 §2.3–2.4） */
  private emitError(d: ErrorDecl): void {
    const vs = d.variants
      .map(
        (v) =>
          `${JSON.stringify(v.name)}: { msg: ${v.message === null ? "null" : JSON.stringify(unquote(v.message))}, ` +
          `rec: ${v.recordPayload === null ? "null" : JSON.stringify(v.recordPayload.map((f) => f.name))} }`,
      )
      .join(", ");
    const qCtx = this.queryCtx();
    const tExpr: TypeExpr = this.declTypeExpr(d);
    const layout = evalLayout(tExpr, qCtx);
    const id = evalTypeId(tExpr, qCtx).id;
    const meta = layout !== null
      ? `, { size: ${layout.size}n, align: ${layout.align}n, id: ${id}n, shortName: ${JSON.stringify(d.name)} }`
      : `, { shortName: ${JSON.stringify(d.name)} }`;
    // 错误码 = fnv1a32(限定名) << 32 | fnv1a32(变体名)（core/04 §1.1）。参考执行散列登记的唯一名：重名才带模块，包身份不进名字；
    // 同名异源时限定名里的包身份用相对入口包根的形式，不把本机绝对路径放进散列。非重名的错误类型照旧散列声明名
    const un = this.declNames.get(d) ?? d.name;
    const key = this.declKeys.get(d);
    const sp = key !== undefined && un.includes("~") ? splitDeclKey(key) : null;
    const codeName = sp !== null ? `${sp.name}~${hashModKey(sp.modKey, this.pkgRootId).replace(/\./g, "·")}` : null;
    this.emit(`rt.defineError(${JSON.stringify(un)}, { ${vs} }${meta}${codeName !== null ? `, ${JSON.stringify(codeName)}` : ""});`);
  }

  /** P-06 v2.2 §3.3.3：为 jrt 生成紧凑静态 Debug 类型描述符（名义 struct/enum 处终止递归防环） */
  private fmtDebugDescOf(ty0: TypeExpr | null | undefined, depth = 0): unknown | null {
    if (ty0 === null || ty0 === undefined || depth > 8) return null;
    const ty = this.resolveTypeFull(ty0);
    switch (ty.kind) {
      case "TypeName": {
        const n = nomName(ty);
        if (n === "void") return "void";
        if (n === "f32") return "f32";
        if (n === "f64") return "f64";
        if (n === "Vec" || n === "InlineBuf") {
          const elem = this.fmtDebugDescOf(ty.segArgs[ty.segArgs.length - 1]?.[0] ?? null, depth + 1);
          return elem !== null ? { k: "seq", elem } : null;
        }
        if (n === "Range" || n === "RangeInclusive") {
          const elem = this.fmtDebugDescOf(ty.segArgs[ty.segArgs.length - 1]?.[0] ?? null, depth + 1);
          return elem !== null ? { k: "range", elem } : null;
        }
        if (n === "SlotPut") {
          const elem = this.fmtDebugDescOf(ty.segArgs[ty.segArgs.length - 1]?.[0] ?? null, depth + 1);
          return elem !== null ? { k: "slotput", elem } : null;
        }
        return null;
      }
      case "TypeRef":
        if (ty.ctor === "heap") {
          if (ty.inner.kind === "TypeDyn") return nomName(ty.inner.target) === "Debug" ? "dyn_debug" : "dyn_other";
          if (ty.inner.kind === "TypeFn") return "fn";
          const inner = this.fmtDebugDescOf(ty.inner, depth + 1);
          return inner !== null ? { k: "heap", inner } : null;
        }
        if (ty.ctor === "gc") {
          if (ty.params.includes("weak")) return "gc_weak";
          if (ty.inner.kind === "TypeDyn") return nomName(ty.inner.target) === "Debug" ? "dyn_debug" : "dyn_other";
          if (ty.inner.kind === "TypeFn") return "fn";
          return "gc";
        }
        if (ty.ctor === "handle") return ty.params.includes("own") ? "handle_own" : "handle_weak";
        if (ty.ctor === "arena") return "arena";
        if (ty.ctor === "borrow") return "borrow";
        if (ty.ctor === "raw") return "raw";
        return "shared";
      case "TypeFn":
        return "fn";
      case "TypeDyn":
        return nomName(ty.target) === "Debug" ? "dyn_debug" : "dyn_other";
      case "TypeNullable":
        return { k: "opt", inner: this.fmtDebugDescOf(ty.inner, depth + 1) };
      case "TypeResult": {
        const ok = this.fmtDebugDescOf(ty.ok, depth + 1);
        const err = ty.error.kind === "ErrorSingle" ? this.fmtDebugDescOf(ty.error.target, depth + 1) : null;
        return ok !== null || err !== null ? { k: "res", ok, err } : null;
      }
      case "TypeTuple":
        return { k: "tup", items: ty.items.map((it) => this.fmtDebugDescOf(it, depth + 1)) };
      case "TypeArray":
      case "TypeSlice": {
        const elem = this.fmtDebugDescOf(ty.elem, depth + 1);
        return elem !== null ? { k: "seq", elem } : null;
      }
      default:
        return null;
    }
  }

  /**
   * impl 块的发射体形参（__td 序前段），与检查器 decl_check 同规则（P-24 IT-1(b)，台账 D201）：
   * 隐式形参已废止，特化 `impl W<i64>` / `impl W<([]u8)?>` 的形参表就是显式声明的 `d.typeParams`（空）。
   */
  private implTypeParamsOf(d: ImplDecl): readonly TypeParam[] {
    return d.typeParams;
  }

  /** 当前 impl 实体上下文中 owner.name 的 FnInfo（发射体名按 impl 实体 tag 唯一） */
  private methodInfo(owner: string, name: string, decl?: FnDecl): FnInfo | undefined {
    const list = this.methods.get(owner)?.get(name);
    if (list === undefined) return undefined;
    const ie = this.implEntity;
    const hit = decl !== undefined
      ? list.find((i) => i.decl === decl && i.implId === ie?.id)
      : list.find((i) => i.implId === ie?.id);
    return hit ?? (list.length === 1 ? list[0] : undefined);
  }

  /** impl 目标里的可辨认具体名（与 decl_check knownHead 同口径） */
  private knownImplHead(n: string): boolean {
    return SCALARS.has(n) || n === "str" || n === "String" || n === "bool" || n === "literal" || n === "void" || n === "never" ||
      this.structs.has(n) || this.enums.has(n) || this.rawTypeAliases.has(n) || this.consts.has(n) || this.traits.has(n);
  }

  /** impl 实体画像：目标模式经 patOfType 序列化（与 decl_check implIdOf 同口径）。
      tpPos：每个发射体 __td 槽对应的顶层目标实参位——显式 impl<T> 只在顶层
      形参位上记位（嵌套绑定由匹配环境覆盖）；隐式形参按属主形参位置取 */
  private implInfoOf(d: ImplDecl): ImplEntityInfo {
    const cached = this.implEntities.get(d);
    if (cached !== undefined) return cached;
    const ownerT = resolveImplTargetType(d, this.rawTypeAliases);
    const tpSet = new Set(d.typeParams.map((tp) => tp.name));
    const pat = patOfType(ownerT, tpSet, this.rawTypeAliases, (n) => this.knownImplHead(n), undefined, 8, (e) => {
      const v = this.evalConstExpr(e);
      return v !== null ? constIntToSafeNumber(v) : null;
    });
    const trait = d.forType !== null ? nomName(d.target) : "";
    const id = `${trait}|${serPat(pat)}${canonImplBoundsSuffix(d, this.boundAliasCtx)}`;
    const tag = `i${this.implEntityN++}`;
    const topArgs = pat.k === "t" ? pat.args : [];
    const tpPos = this.implTypeParamsOf(d).map((tp, i) =>
      d.typeParams.length > 0
        ? (() => {
            const j = topArgs.findIndex((a) => a.k === "p" && a.name === tp.name);
            return j >= 0 ? j : null;
          })()
        : i < topArgs.length ? i : null);
    const info: ImplEntityInfo = { id, tag, pat: this.rpatCode(pat, d.span), tpPos };
    this.implEntities.set(d, info);
    this.implTagById.set(id, tag);
    return info;
  }

  /** ImplPat → jrt RPat 的 JS 字面量；常量位可解析的直给值，不可判的转 never（fail-closed） */
  private rpatCode(p: ImplPat | ImplPatArg, span: SourceSpan): string {
    switch (p.k) {
      case "p": return `{k:"v",n:${JSON.stringify(p.name)}}`;
      case "c": {
        if (p.bind) return `{k:"c",v:null,bind:${JSON.stringify(p.s)}}`;
        const v = this.constArgValue(p.s, span);
        return v !== null ? `{k:"c",v:${v},bind:null}` : `{k:"never"}`;
      }
      case "t": return `{k:"h",n:${JSON.stringify(p.name)},a:[${p.args.map((a) => this.rpatCode(a, span)).join(", ")}]}`;
      case "arr": {
        if (p.bindLen) return `{k:"arr",len:null,lenBind:${JSON.stringify(p.len)},e:${this.rpatCode(p.elem, span)}}`;
        const v = p.len.startsWith("expr:") || p.len.startsWith("ty:") ? null : this.constArgValue(p.len, span);
        return v !== null ? `{k:"arr",len:${v},lenBind:null,e:${this.rpatCode(p.elem, span)}}` : `{k:"never"}`;
      }
      case "slice": return `{k:"s",${p.mutable ? "m:true," : ""}e:${this.rpatCode(p.elem, span)}}`;
      case "tup": return `{k:"tup",a:[${p.items.map((i) => this.rpatCode(i, span)).join(", ")}]}`;
      case "nul": return `{k:"nul",e:${this.rpatCode(p.inner, span)}}`;
      case "ref": return `{k:"ref",c:${JSON.stringify(refDictHead(p.ctor, p.params))},e:${this.rpatCode(p.inner, span)}}`;
      case "fn": {
        const h = fnDictHead(p.paramModes, p.retError);
        const hProp = h !== "fn" ? `h:${JSON.stringify(h)},` : "";
        return `{k:"fn",${hProp}p:[${p.params.map((i) => this.rpatCode(i, span)).join(", ")}],r:${p.ret !== null ? this.rpatCode(p.ret, span) : "null"}}`;
      }
      case "dyn": return `{k:"dyn",h:${JSON.stringify(dynDictHead(p.mutable, p.trait))},a:[${p.args.map((a) => this.rpatCode(a, span)).join(", ")}]}`;
      case "res": return `{k:"res",h:${JSON.stringify(resDictHead(p.err))},o:${this.rpatCode(p.ok, span)}}`;
      default: return `{k:"never"}`;
    }
  }

  /** 常量实参键 → bigint 值代码（`#3` 字面量 / 具名 const 的 C_ 值；不可判返回 null） */
  private constArgValue(s: string, span: SourceSpan): string | null {
    if (s.startsWith("#")) {
      try {
        return `${BigInt(s.slice(1))}n`;
      } catch {
        return null;
      }
    }
    // TypeArray.len 是裸十进制串（`[2]u8` 的 len="2"`，可含 _ 分隔），非 # 前缀常量键
    if (/^[\d_]+$/.test(s)) return `${s.replace(/_/g, "")}n`;
    if (s.startsWith("expr:") || s.startsWith("ty:")) return null;
    const c = this.consts.get(s)?.js;
    return c !== undefined ? `rt.val(${c}, ${this.site(span)}).v` : null;
  }

  /** `traitMember`：impl 方法实现的 trait 成员——算符属性与契约均由唯一来源透传（D192 / D464），不在 emitFn 内按名重查 */
  private emitMethodAndOp(
    owner: string,
    m: FnDecl,
    viaDefault: boolean,
    traitDecl: TraitDecl | null = null,
    traitMember: FnDecl | null = null,
  ): void {
    const self = m.params.find((p) => p.isSelf);
    const mode = self === undefined ? "null" : JSON.stringify(self.mode === null ? "read" : self.mode);
    this.emitFn(m, owner, undefined, traitDecl, traitMember);
    const mInfo = this.methodInfo(owner, m.name, m);
    const js = mInfo?.js ?? "";
    const bpContract =
      lookupFnBlueprintDecl(this.contracts, {
        modKey: this.curModKey,
        fnName: m.name,
        implDecl: mInfo?.implDecl ?? null,
        selfType: this.implSelf,
        typeAliases: this.rawTypeAliases,
      }) ?? null;
    const own = this.effectiveTypeParams(m, bpContract ?? undefined);
    const implArity = this.implTps.length;
    const dictArity = own.length;
    const tsCands = own.map((tp) => this.getTypeParamCandidates(tp)?.map((c) => c.dictKey) ?? null);
    const ie = this.implEntity;
    const implTsCands = this.implTps.map((tp) => this.getTypeParamCandidates(tp)?.map((c) => c.dictKey) ?? null);
    const implModKey = (this.implDeclCur !== null ? this.implModKeys.get(this.implDeclCur) : undefined) ?? this.curModKey;
    const implPkgId = splitPkgModKey(implModKey).pkgId;
    const traitDeclKey = this.implDeclCur !== null ? traitDeclKeyOfImpl(this.implDeclCur) : null;
    const pfField = mInfo?.providerFn !== undefined ? `, providerFn: ${JSON.stringify(mInfo.providerFn)}` : "";
    const implMeta = ie !== null
      ? `, {tps: ${JSON.stringify(this.implTps.map((tp) => tp.name))}, pat: ${ie.pat}, tpPos: ${JSON.stringify(ie.tpPos)}, implTsCands: ${JSON.stringify(implTsCands)}, id: ${JSON.stringify(ie.id)}, modKey: ${JSON.stringify(implModKey)}, pkgId: ${JSON.stringify(implPkgId)}, traitKey: ${JSON.stringify(traitDeclKey)}, vis: ${JSON.stringify(m.vis ?? null)}${viaDefault ? ", viaDefault: true" : ""}${pfField}}`
      : "";
    this.emit(
      `rt.defineMethod(${JSON.stringify(owner)}, ${JSON.stringify(m.name)}, ${mode}, ${js}, ${implArity}, ${dictArity}, ${JSON.stringify(tsCands)}${implMeta});`,
    );
    const opSym = operatorOf(m, traitMember) ?? (bpContract !== null ? operatorOf(bpContract, null) : null);
    if (opSym !== null) {
      const arity = m.params.length;
      const selfMode = self === undefined || self.mode === null ? "read" : self.mode;
      const argModes = m.params.filter((p) => !p.isSelf).map((p) => (p.mode === null ? "read" : p.mode));
      this.emit(
        `rt.defineOperator(${JSON.stringify(owner)}, ${JSON.stringify(opSym)}, ${arity}, ${JSON.stringify(selfMode)}, ${JSON.stringify(argModes)}, ${js}, ${dictArity}, ${JSON.stringify(tsCands)}${implMeta});`,
      );
    }
  }

  private emitImpl(d: ImplDecl): void {
    const savedTps = this.implTps;
    const savedSelf = this.implSelf;
    const savedEntity = this.implEntity;
    const savedDecl = this.implDeclCur;
    this.implTps = this.implTypeParamsOf(d);
    this.implSelf = resolveImplTargetType(d, this.rawTypeAliases);
    this.implEntity = this.implInfoOf(d);
    this.implDeclCur = d;
    try {
      this.emitImplBody(d);
    } finally {
      this.implTps = savedTps;
      this.implSelf = savedSelf;
      this.implEntity = savedEntity;
      this.implDeclCur = savedDecl;
    }
  }

  private emitImplBody(d: ImplDecl): void {
    const owner = implOwner(d, this.rawTypeAliases);
    const ie = this.implEntity!;
    const dModKey = this.implModKeys.get(d) ?? this.curModKey;
    const dPkgId = splitPkgModKey(dModKey).pkgId;
    const dTraitKey = traitDeclKeyOfImpl(d);
    const overridden = new Set(d.members.filter((m): m is FnDecl => m.kind === "FnDecl").map((m) => m.name));
    const pTable = this.providerTable;
    const pEntry = pTable !== null ? entryForImplDecl(pTable, d, dModKey) : undefined;
    const trait =
      d.forType !== null
        ? ((dTraitKey !== null ? this.traitsByDeclKey.get(dTraitKey) : undefined) ??
            this.traits.get(nomName(d.target)) ??
            (BASE_BUILTIN_INDEX.decls.traits[nomName(d.target)] as unknown as TraitDecl | undefined))
        : undefined;
    const implTsCands = this.implTps.map((tp) => this.getTypeParamCandidates(tp)?.map((c) => c.dictKey) ?? null);
    // R2p：已被静态检查标记为 reported 的 impl 失败关闭——注册抛 Unrunnable 的桩，绝不静默执行或回退默认
    if (pEntry?.status === "reported") {
      const reason = pEntry.reportedReason ?? "reported";
      for (const m of d.members) {
        if (m.kind !== "FnDecl" || m.isIter) continue;
        const self = m.params.find((p) => p.isSelf);
        const mode = self === undefined ? "null" : JSON.stringify(self.mode === null ? "read" : self.mode);
        const rMeta = `, {tps: ${JSON.stringify(this.implTps.map((tp) => tp.name))}, pat: ${ie.pat}, tpPos: ${JSON.stringify(ie.tpPos)}, implTsCands: ${JSON.stringify(implTsCands)}, id: ${JSON.stringify(ie.id)}, modKey: ${JSON.stringify(dModKey)}, pkgId: ${JSON.stringify(dPkgId)}, traitKey: ${JSON.stringify(dTraitKey)}}`;
        this.emit(
          `rt.defineMethod(${JSON.stringify(owner)}, ${JSON.stringify(m.name)}, ${mode}, () => { throw new J.Unrunnable(${JSON.stringify(`reported impl (${reason}): ${owner}.${m.name}`)}); }, 0, 0, []${rMeta});`,
        );
        const opSym = operatorOf(m, traitMemberOf(trait, m));
        if (opSym !== null) {
          const arity = m.params.length;
          const selfMode = self === undefined || self.mode === null ? "read" : self.mode;
          const argModes = m.params.filter((p) => !p.isSelf).map((p) => (p.mode === null ? "read" : p.mode));
          this.emit(
            `rt.defineOperator(${JSON.stringify(owner)}, ${JSON.stringify(opSym)}, ${arity}, ${JSON.stringify(selfMode)}, ${JSON.stringify(argModes)}, () => { throw new J.Unrunnable(${JSON.stringify(`reported impl (${reason}): ${owner}.${opSym}`)}); }, 0, []${rMeta});`,
          );
        }
      }
      return;
    }
    // 预登记统一只读表已结算的 default 槽位（供后续 emitMethodAndOp 与 pickMethodInfo 消费）
    if (pEntry !== undefined && pEntry.status === "ok" && trait !== undefined) {
      for (const [mName, slot] of pEntry.slots) {
        if (slot.kind !== "default" || slot.providerFn === null) continue;
        const defFn =
          trait.members.find((tm): tm is FnDecl => tm.kind === "FnDecl" && tm.name === mName && tm.body !== null) ??
          pTable?.runtime.fnByKey.get(slot.providerFn);
        if (defFn === undefined || defFn.body === null) continue;
        let tbl = this.methods.get(owner);
        if (tbl === undefined) {
          tbl = new Map();
          this.methods.set(owner, tbl);
        }
        const list = tbl.get(mName);
        const fi: FnInfo = {
          decl: defFn,
          owner,
          js: this.claimJs(`M_${ie.tag}_${ident(mName)}`, `${ie.id}#${mName}`),
          implDecl: d,
          implId: ie.id,
          implModKey: dModKey,
          traitDeclKey: dTraitKey,
          viaDefault: true,
          providerFn: slot.providerFn,
        };
        if (list === undefined) tbl.set(mName, [fi]);
        else list.push(fi);
      }
    }
    for (const m of d.members) {
      if (m.kind === "AssocTypeBinding") {
        // 关闭 D421 / D526：向 jrt 注册运行期关联类型绑定，traitKey 统一采用稳定 traitDeclKey
        const traitKey = d.forType !== null ? (dTraitKey ?? nomName(d.target)) : null;
        const implMeta = `{tps: ${JSON.stringify(this.implTps.map((tp) => tp.name))}, pat: ${ie.pat}, tpPos: ${JSON.stringify(ie.tpPos)}, id: ${JSON.stringify(ie.id)}}`;
        const st = this.site(m.span);
        const savedBoundary = this.pushFreshFnBoundary();
        this.fn = {
          fallible: false,
          ret: null,
          d0: "0",
          smark: "0",
          ensures: [],
          olds: new Map(),
          typeParams: this.implTps.map((tp) => tp.name),
          typeSetParams: new Map(),
          emittedTsMaps: new Map(),
          ...this.buildFnGcFields(null, null, null),
        };
        const boundTy = substSelfType(m.bound, this.implSelf, traitKey ?? undefined);
        let dictExpr: string | null = null;
        try {
          dictExpr = this.dictCode(boundTy, null, st);
        } finally {
          this.popFnBoundary(savedBoundary);
        }
        const tdParams = this.implTps.map((_, i) => `__td${i}`).join(", ");
        const bodyExpr =
          dictExpr !== null
            ? dictExpr
            : `(() => { throw new J.Unrunnable(${JSON.stringify(`关联类型绑定 ${owner}.${m.name} 无法构造运行期字典`)}); })()`;
        this.emit(
          `rt.defineAssoc(${JSON.stringify(owner)}, ${JSON.stringify(m.name)}, ${JSON.stringify(traitKey)}, (${tdParams}) => ${bodyExpr}, ${implMeta});`,
        );
        continue;
      }
      if (m.kind !== "FnDecl") continue;
      if (m.isIter) continue;
      if (m.body === null) {
        const pSlotKind = pEntry?.slots.get(m.name)?.kind;
        if (pSlotKind === "inherent" || pSlotKind === "default") continue;
        // 纯 .jni 外部蓝图方法无实现体时登记不可执行桩（记 unrunnable 而非 illtyped，与外部自由函数同口径）
        const hasImpl = (this.methods.get(owner)?.get(m.name)?.length ?? 0) > 0;
        if (!hasImpl) {
          const self = m.params.find((p) => p.isSelf);
          const mode = JSON.stringify(self === undefined ? "static" : (self.mode ?? "read"));
          this.emit(
            `rt.defineMethod(${JSON.stringify(owner)}, ${JSON.stringify(m.name)}, ${mode}, () => { throw new J.Unrunnable(${JSON.stringify(`外部蓝图方法 ${owner}.${m.name} 无实现体`)}); }, 0, 0, []);`,
          );
        }
        continue;
      }
      this.emitMethodAndOp(owner, m, false, trait ?? null, traitMemberOf(trait, m));
    }
    // R2p：trait impl 的 inherent（真实直发/转发，零 coverInh 桥接）与 default 槽位全量消费 providerTable
    if (pEntry !== undefined && pEntry.status === "ok" && trait !== undefined) {
      const prevDefaultImpl = this.gcState.defaultImpl;
      this.gcState.defaultImpl = d;
      try {
        for (const [mName, slot] of pEntry.slots) {
          if (slot.kind === "own" || slot.kind === "missing" || slot.providerFn === null) continue;
          if (slot.kind === "inherent" && slot.inherentImplKey !== undefined) {
            const inhFn = pTable?.runtime.fnByKey.get(slot.providerFn);
            const inhDecl = pTable?.runtime.implByKey.get(slot.inherentImplKey);
            const inhInfo = this.fnInfoByKey.get(slot.providerFn);
            if (inhFn === undefined || inhDecl === undefined || inhInfo === undefined) continue;
            const self = inhFn.params.find((p) => p.isSelf);
            const mode = self === undefined ? "null" : JSON.stringify(self.mode === null ? "read" : self.mode);
            const inhOwnTps = this.effectiveTypeParams(inhFn);
            const inhDictArity = inhOwnTps.length;
            const inhTsCands = inhOwnTps.map((tp) => this.getTypeParamCandidates(tp)?.map((c) => c.dictKey) ?? null);
            const inhImplTps = this.implTypeParamsOf(inhDecl);
            const inhImplTsCands = inhImplTps.map((tp) => this.getTypeParamCandidates(tp)?.map((c) => c.dictKey) ?? null);
            const implArity = this.implTps.length;
            const traitImplTsCount = implTsCands.filter((c) => c !== null).length;
            let fwdExpr = inhInfo.js;
            if (implArity > 0 || inhImplTps.length > 0) {
              const st = this.site(d.span);
              const savedBoundary = this.pushFreshFnBoundary();
              this.fn = {
                fallible: false,
                ret: null,
                d0: "0",
                smark: "0",
                ensures: [],
                olds: new Map(),
                typeParams: this.implTps.map((tp) => tp.name),
                typeSetParams: new Map(),
                emittedTsMaps: new Map(),
                ...this.buildFnGcFields(null, null, null),
              };
              const inhTdExprs: string[] = [];
              try {
                for (const tp of inhImplTps) {
                  const bound = slot.inherentTheta?.get(tp.name);
                  const dc = bound !== undefined ? this.dictCode(bound, null, st) : null;
                  inhTdExprs.push(dc ?? `rt.typeDict("any")`);
                }
              } finally {
                this.popFnBoundary(savedBoundary);
              }
              const tdDecl = this.implTps.map((_, i) => `const __td${i} = __a[${i}];`).join(" ");
              const inhTdVars = inhTdExprs.map((ex, i) => `const __itd${i} = ${ex};`).join(" ");
              const inhTsArgs: string[] = [];
              inhImplTsCands.forEach((c, i) => {
                if (c !== null) inhTsArgs.push(`Math.max(0, ${JSON.stringify(c)}.indexOf(__itd${i}?.name))`);
              });
              const mdictsSlice = inhDictArity > 0 ? `...__a.slice(${implArity}, ${implArity + inhDictArity}), ` : "";
              const restOffset = implArity + inhDictArity + traitImplTsCount;
              const inhDictArgs = inhTdExprs.map((_, i) => `__itd${i}`).join(", ");
              const inhTsLead = inhTsArgs.length > 0 ? `${inhTsArgs.join(", ")}, ` : "";
              const inhDictLead = inhDictArgs.length > 0 ? `${inhDictArgs}, ` : "";
              fwdExpr = `(...__a) => { ${tdDecl} ${inhTdVars} return ${inhInfo.js}(${inhDictLead}${mdictsSlice}${inhTsLead}...__a.slice(${restOffset})); }`;
            }
            const fwdMeta = `, {tps: ${JSON.stringify(this.implTps.map((tp) => tp.name))}, pat: ${ie.pat}, tpPos: ${JSON.stringify(ie.tpPos)}, implTsCands: ${JSON.stringify(implTsCands)}, id: ${JSON.stringify(ie.id)}, modKey: ${JSON.stringify(dModKey)}, pkgId: ${JSON.stringify(dPkgId)}, traitKey: ${JSON.stringify(dTraitKey)}, vis: ${JSON.stringify(inhFn.vis ?? null)}, providerFn: ${JSON.stringify(slot.providerFn)}}`;
            this.emit(
              `rt.defineMethod(${JSON.stringify(owner)}, ${JSON.stringify(mName)}, ${mode}, ${fwdExpr}, ${implArity}, ${inhDictArity}, ${JSON.stringify(inhTsCands)}${fwdMeta});`,
            );
            // P4（D477 = A）：trait 成员带 @operator 而覆盖固有方法无 @operator 时，直接向 jrt 注册算符并转发到真实固有体
            if (slot.op !== null) {
              const selfMode = self === undefined || self.mode === null ? "read" : self.mode;
              const argModes = inhFn.params.filter((p) => !p.isSelf).map((p) => (p.mode === null ? "read" : p.mode));
              this.emit(
                `rt.defineOperator(${JSON.stringify(owner)}, ${JSON.stringify(slot.op.symbol)}, ${slot.op.arity}, ${JSON.stringify(selfMode)}, ${JSON.stringify(argModes)}, ${fwdExpr}, ${inhDictArity}, ${JSON.stringify(inhTsCands)}${fwdMeta});`,
              );
            }
            continue;
          }
          if (slot.kind === "default") {
            const defFn =
              trait.members.find((tm): tm is FnDecl => tm.kind === "FnDecl" && tm.name === mName && tm.body !== null) ??
              pTable?.runtime.fnByKey.get(slot.providerFn);
            if (defFn === undefined || defFn.body === null) continue;
            this.emitMethodAndOp(owner, defFn, true, trait, defFn);
          }
        }
      } finally {
        this.gcState.defaultImpl = prevDefaultImpl;
      }
    }
  }

  private emitFn(
    d: FnDecl,
    owner: string | null,
    planKeyOverride?: FnPlanKey,
    traitDecl: TraitDecl | null = null,
    traitMember: FnDecl | null = null,
  ): void {
    const dn = owner === null ? (this.declNames.get(d) ?? d.name) : d.name;
    const info = owner === null ? this.fns.get(dn) : this.methodInfo(owner, d.name, d);
    if (info === undefined || d.body === null) return;
    if (this.gcState.lowerError !== null) {
      this.emit(`function ${info.js}() { throw new J.Unrunnable(${JSON.stringify(this.gcState.lowerError)}); }`);
      return;
    }
    const blueprint = owner !== null
      ? lookupFnBlueprintDecl(this.contracts, {
          modKey: this.curModKey,
          fnName: d.name,
          implDecl: info.implDecl ?? null,
          selfType: this.implSelf,
          typeAliases: this.rawTypeAliases,
        })
      : this.contracts.get(dn);
    const own = this.effectiveTypeParams(d, blueprint);
    // R7-B2：impl 层形参进发射体 __td 序前段——`impl<T> W<T>` 的方法体里 `sizeof<T>()`
    // 直接取 __td 槽；同名形参（方法声明遮蔽 impl）不重复占位
    const tps = owner !== null ? [...this.implTps, ...own] : own;
    const contracts = resolveEffectiveFnContracts({
      fnDecl: d,
      blueprintDecl: blueprint ?? null,
      implDecl: info.implDecl ?? null,
      selfType: this.implSelf,
      traitDecl,
      traitMember,
      traits: this.traits,
      typeAliases: this.rawTypeAliases,
    });
    const ret = d.ret ?? blueprint?.ret ?? null;
    const args = d.params.map((_, i) => `a${i}`);
    this.curFnDecl = d;
    // 泛型实例化类型字典（next/01 §3.2）：每个类型形参一个隐藏前导实参
    const dicts = tps.map((_, i) => `__td${i}`);
    const typeSetParams = new Map<string, readonly TsCand[]>();
    for (const tp of tps) {
      const cands = this.getTypeParamCandidates(tp);
      if (cands !== null) typeSetParams.set(tp.name, cands);
    }
    const tsParams = [...typeSetParams.keys()].map((name) => `__ts_${ident(name)}`);
    const gcPlan = this.lookupFnPlan(planKeyOverride ?? d, owner !== null ? `${owner}.${d.name}` : d.name);
    const mark = this.lines.length;
    const savedIndent = this.indent;
    const savedBoundary = this.pushFreshFnBoundary();
    try {
      this.open(`function ${info.js}(${[...dicts, ...tsParams, ...args].join(", ")})`);
      this.emit(`rt.checkArity(arguments.length, ${dicts.length + tsParams.length + args.length}, ${this.site(d.span)});`);
      const d0 = `$d${this.tmpN++}`;
      const smark = `$sm${this.tmpN++}`;
      this.emit(`const ${d0} = rt.depth;`);
      this.emit(`const ${smark} = rt.stackMark();`);
      this.emit(`rt.enter(true);`);
      const isTestShell = planKeyOverride !== undefined && planKeyOverride.kind === "BlueprintTestBlock";
      let profFrameVar: string | undefined;
      if (this.emitProfileHooks && !isTestShell) {
        profFrameVar = "__pf";
        const fnKey = owner !== null ? `${owner}.${d.name}` : dn;
        this.emit(
          `const ${profFrameVar} = rt.profEnter(${JSON.stringify(fnKey)}, ${JSON.stringify(this.curModKey)}, ${this.site(d.span)}, false);`,
        );
      }
      const sfVar = gcPlan !== null && gcPlan.needsShadowFrame && gcPlan.directSlots.length > 0 ? `$sf${this.tmpN++}` : null;
      if (sfVar !== null) {
        const slotNames = JSON.stringify(gcPlan!.directSlots.map((s) => s.name));
        this.emit(`const ${sfVar} = rt.gcShadowPush(${JSON.stringify(gcPlan!.fnName)}, ${gcPlan!.directSlots.length}, ${slotNames}, ${this.site(d.span)}, undefined, true);`);
      }
      this.pushScope();
      const isCurDropHook =
        owner !== null && info.viaDefault !== true && info.implDecl !== undefined && isDropHook(d, hostOfImpl(info.implDecl));
      this.fn = {
        fallible: ret?.error != null,
        ret,
        ...(isCurDropHook ? { isDropHook: true } : {}),
        d0,
        smark,
        ...(profFrameVar !== undefined ? { profFrameVar } : {}),
        ensures: contracts.filter((c) => c.kind === "EnsuresClause").map((c) => c.expr),
        olds: new Map(),
        typeParams: tps.map((tp) => tp.name),
        typeSetParams,
        emittedTsMaps: new Map(),
        ...this.buildFnGcFields(gcPlan, sfVar, this.gcState.defaultImpl),
      };
      tps.forEach((tp, i) => {
        if (!tp.isConst) return;
        const js = this.bind(tp.name);
        const s = this.scalarOf(tp.constType ?? null) ?? "isize";
        this.bindScalars.set(js, s);
        this.emit(
          `const ${js} = rt.decl(${JSON.stringify(tp.name)}, rt.coerce(__td${i}, ${JSON.stringify(s)}, ${this.site(tp.span)}), false, ${this.site(tp.span)}, ${JSON.stringify(s)});`,
        );
      });
      this.declParams(d.params, isCurDropHook);
      // 关闭 D418：复用中立层唯一 structInvariantWeavePolicy 判定是否编织宿主结构体 invariant（入口/出口/raiseExit）
      if (owner !== null && info.implDecl !== undefined) {
        const invHelper = this.structInvHelpers.get(owner);
        const invPolicy = structInvariantWeavePolicy(d, blueprint, info.implDecl, invHelper !== undefined);
        const selfJs = this.lookup("self");
        if (invPolicy.weave && invHelper !== undefined && selfJs !== null) {
          this.fn.structInv = { helper: invHelper, policy: invPolicy, selfJs };
          if (invPolicy.entry) {
            this.emitStructInvCall(invHelper, `rt.place(${selfJs}, ${this.site(d.span)})`, this.site(d.span));
          }
        }
      }
      for (const c of contracts) {
        if (c.kind !== "RequiresClause") continue;
        const m = `$m${this.tmpN++}`;
        this.emit(`const ${m} = rt.tmark();`);
        const t = this.gv(c.expr);
        this.open(`if (!rt.truth(${t}, ${this.site(c.span)}))`);
        if (c.elseExpr !== null) {
          const e = this.gv(c.elseExpr);
          this.emitFnExitUnwind(this.site(c.span), e, false);
          this.emit(`return rt.err(${e});`);
        } else {
          this.emit(`throw new J.Fault("CONTRACT_VIOLATION", "requires 不成立", ${this.site(c.span)});`);
        }
        this.close();
        this.emit(`rt.tend(${m}, ${this.site(c.span)});`);
      }
      this.collectOlds(this.fn.ensures);
      this.block(d.body, null);
      this.fallOffEnd(ret, d.body.span);
      this.popScope();
      this.close();
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      this.lines.length = mark;
      this.indent = savedIndent;
      const why = `${owner !== null ? `${owner}.` : ""}${d.name}：${e.message}（${e.span.file}:${e.span.startLine}）`;
      this.unsupported.push(why);
      this.emit(`function ${info.js}() { throw new J.Unrunnable(${JSON.stringify(why)}); }`);
    } finally {
      this.popFnBoundary(savedBoundary);
    }
  }

  /**
   * 函数体走到末尾：void 函数正常返回；非 void 函数没有返回值——规范未定此类静态规则
   * （M2b-1 R6-F1），参考执行按类型混淆归 ill-typed，不计内存违例
   */
  private fallOffEnd(ret: ReturnSpec | null, span: SourceSpan): void {
    const t = ret?.type ?? null;
    const isVoid = t === null || (t.kind === "TypeName" && t.path.length === 1 && t.path[0] === "void");
    if (isVoid) this.emitReturn(null, span, true);
    else this.emit(`throw new J.TypeConfusion("jrt：非 void 函数没有返回值就走到末尾 @" + ${this.site(span)});`);
  }

  /** 形参入槽（函数与闭包共用；R0 §3） */
  private declParams(params: FnDecl["params"], isHook: boolean): void {
    params.forEach((p, i) => {
      const js = this.bind(p.name);
      // 钩子的 self 不拥有：析构由 jrt 的合成析构负责，避免钩子出口再析构一次
      const owned = p.mode === "own" && !(isHook && p.isSelf);
      // 只读标量形参按值复制并定型（TrivialCopy）；mut 形参保持位置引用，写入落到调用方
      const pScalar = this.scalarOf(p.type);
      if (pScalar !== null) this.bindScalars.set(js, pScalar);
      if (p.isSelf) {
        if (this.implSelf !== null) this.declTypes.set(js, this.implSelf);
      } else if (p.type !== null) this.declTypes.set(js, p.type);
      const tsParam = this.bareTypeSetParam(p.type);
      if (tsParam !== null) this.bindTypeSetParams.set(js, tsParam);
      const tpIdx = this.bareTypeParamIdx(p.type);
      if (tpIdx >= 0) this.bindTypeParams.set(js, tpIdx);
      const pResolved = this.resolveType(p.type);
      if (pResolved !== null && pResolved.kind === "TypeName" && tsParam === null && tpIdx < 0) {
        this.bindConcreteTypes.set(js, this.resolveOwnerName(nomName(pResolved)));
      }
      const s = p.mode === null && !p.isSelf ? pScalar : null;
      const tsCands = tsParam !== null ? (this.fn?.typeSetParams.get(tsParam) ?? []) : [];
      const tsAllScalar = p.mode === null && !p.isSelf && tsCands.length > 0 && tsCands.every((c) => SCALARS.has(c.head));
      // J2：右值临时实参经 stabilize 移出为槽内值（重复读取不再误报 STALE_REF），普通位置保持
      // 借用引用（UniqueMove 不能复制）；mut/self 须位置引用以回写。切片形参经 demote 建模降级（J1）
      const init =
        s !== null
          ? `rt.coerce(rt.use(a${i}, ${this.site(p.span)}), ${JSON.stringify(s)}, ${this.site(p.span)})`
          : tsAllScalar
            ? this.coerce(`rt.use(a${i}, ${this.site(p.span)})`, p.type, p.span)
            : p.mode === "mut" || p.isSelf
              ? `a${i}`
              : this.resolveType(p.type)?.kind === "TypeSlice"
                ? `rt.demote(a${i}, ${this.site(p.span)}${(this.resolveType(p.type) as Extract<TypeExpr, { kind: "TypeSlice" }>).mutable === true ? ", true" : ""})`
                : p.mode === "own" && !p.isSelf
                  ? `rt.stabilizeOwn(a${i}, ${this.site(p.span)})` // D114：调用点不写 own 的平凡值实参按位复制入槽
                  : `rt.stabilize(a${i}, ${this.site(p.span)})`;
      // 物化后的槽（demote/stabilize/use 产物）归槽所有；loc 值析构为 no-op，置真安全
      const owns = s !== null || tsAllScalar || owned || (p.mode !== "mut" && !p.isSelf);
      const rtp = this.resolveType(p.type);
      const initC = rtp !== null && rtp.kind === "TypeRef" && rtp.ctor === "borrow" ? this.coerce(init, p.type, p.span) : init;
      const paramTy = p.isSelf ? this.implSelf : p.type;
      const pSlot = this.slotTyCode(paramTy);
      this.emit(`const ${js} = rt.decl(${JSON.stringify(p.name)}, ${initC}, ${owns}, ${this.site(p.span)}${pSlot !== null ? `, ${pSlot}` : ""});`);
      const paramRoot = this.fn?.paramSlotByNode.get(p) ?? null;
      if (paramRoot !== null) {
        this.registerBindSlot(p.name, paramRoot);
        this.emitBindCellRoot(js, paramRoot, this.site(p.span));
      }
    });
  }

  /** 若类型标注为当前函数的裸类型集约束形参 `T`（或 `heap T`），返回形参名；否则返回 null */
  private bareTypeSetParam(t: TypeExpr | null): string | null {
    if (t === null || this.fn === null || this.fn.typeSetParams.size === 0) return null;
    const inner = t.kind === "TypeRef" && t.ctor === "heap" ? t.inner : t;
    if (inner.kind === "TypeName" && inner.path.length === 1 && (inner.segArgs[0]?.length ?? 0) === 0) {
      const name = inner.path[0] ?? "";
      if (this.fn.typeSetParams.has(name)) return name;
    }
    return null;
  }

  /** 若类型标注为当前函数的裸类型形参 `T`（或 `heap T`），返回其形参下标；否则返回 -1 */
  private bareTypeParamIdx(t: TypeExpr | null): number {
    if (t === null || this.fn === null || this.fn.typeParams.length === 0) return -1;
    const inner = t.kind === "TypeRef" && t.ctor === "heap" ? t.inner : t;
    if (inner.kind === "TypeName" && inner.path.length === 1 && (inner.segArgs[0]?.length ?? 0) === 0) {
      return this.fn.typeParams.lastIndexOf(inner.path[0] ?? "");
    }
    return -1;
  }

  /** 提取泛型形参 `tp` 的 Trait 约束允许调用的方法白名单；若含类型集合约束或未解析外部 Trait 则返回 null */
  /** 当前函数与 impl 头部可见的类型形参声明。 */
  private visibleTypeParam(name: string): TypeParam | null {
    const own = this.curFnDecl?.typeParams.find((tp) => tp.name === name && !tp.isConst);
    return own ?? this.implTps.find((tp) => tp.name === name && !tp.isConst) ?? null;
  }

  /** 元组分量名 `.pN` → jrt rec 字段键 `"N"` 的全仓唯一映射函数（P-29 附录 E #9 / FC-16 / 台账 D314：经 resolveTypeFull 展开泛型别名） */
  private fieldKeyFor(hostTy: TypeExpr | null, name: string): string {
    let t = hostTy !== null ? this.resolveTypeFull(hostTy) : null;
    while (t !== null && (t.kind === "TypeRef" || t.kind === "TypeNullable")) {
      t = this.resolveTypeFull(t.inner);
    }
    if (t !== null && t.kind === "TypeTuple") {
      const idx = parseTupleFieldIndex(name);
      if (idx !== null) return String(idx);
    }
    return name;
  }

  /** 宿主类型上名为 name 的字段声明类型（顶层形参按宿主实参代换；元组经 parseTupleFieldIndex 取第 N 分量） */
  private memberTy(host: TypeExpr, name: string): TypeExpr | null {
    let t = this.resolveTypeFull(host);
    while (t.kind === "TypeRef" || t.kind === "TypeNullable") t = this.resolveTypeFull(t.inner);
    if (t.kind === "TypeTuple") {
      const idx = parseTupleFieldIndex(name);
      return idx !== null ? (t.items[idx] ?? null) : null;
    }
    if (t.kind !== "TypeName") return null;
    const st = this.structs.get(nomName(t));
    const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === name);
    if (st === undefined || f?.kind !== "FieldDecl") return null;
    if (f.type.kind === "TypeName" && f.type.path.length === 1) {
      const i = st.typeParams.findIndex((tp) => tp.name === (f.type as TypeName).path[0]);
      if (i >= 0) return t.segArgs[t.segArgs.length - 1]?.[i] ?? null;
    }
    return f.type;
  }

  /**
   * 台账 D119：`handle T` / `handle(own) T` 的被指类型名（与 `new handle` 传给 jrt 的类型名同口径：`nomName`）；
   * 不是句柄类型、或被指类型是类型形参 / 不是具名类型时返回 null（不传静态类型，只剩 jrt 的表项校验）
   */
  private handlePointee(t: TypeExpr | null): string | null {
    const rt = this.resolveType(t);
    if (rt === null || rt.kind !== "TypeRef" || rt.ctor !== "handle") return null;
    const inner = this.resolveType(rt.inner);
    if (inner === null || inner.kind !== "TypeName" || this.bareTypeParamIdx(inner) >= 0) return null;
    return nomName(inner);
  }

  /** S5c-4：表达式的类型一律读检查器写在 Core 节点上的 `ty`（S5 设计 §5.4；gen 不再自行推导类型） */
  private tyOf(e: Expr): TypeExpr | null {
    return e.ty ?? null;
  }

  /** D371 根治：与检查器共享 sema/predicates.ts 的 isViewType ∧ ¬needsDropType 唯一谓词（含 gc 与非 gc 程序均经 PredIndex 判定，绝不按语法形状特判） */
  private isViewExprType(t: TypeExpr): boolean {
    const baseIx = this.gcState.lower?.predIndex ?? this.predIndex;
    if (baseIx === null) return false;
    const resolved = this.implSelf !== null ? substSelfType(t, this.implSelf) : t;
    const tps = [...this.implTps, ...(this.curFnDecl?.typeParams ?? [])];
    const ix = tps.length > 0 ? withTypeParams(baseIx, tps) : baseIx;
    return isViewType(ix, resolved) === "yes" && needsDropType(ix, resolved) === "no";
  }

  /** D379 根治：与检查器共享 sema/predicates.ts 的 sharedValueType 唯一谓词 */
  private isSharedValueExprType(t: TypeExpr): boolean {
    const baseIx = this.gcState.lower?.predIndex ?? this.predIndex;
    if (baseIx === null) return false;
    const resolved = this.implSelf !== null ? substSelfType(t, this.implSelf) : t;
    const tps = [...this.implTps, ...(this.curFnDecl?.typeParams ?? [])];
    const ix = tps.length > 0 ? withTypeParams(baseIx, tps) : baseIx;
    return sharedValueType(ix, resolved) === "yes";
  }

  /** 判定表达式是否属于字段/下标投影位置（结构体、元组、定长数组、Vec） */
  private isProjectedPlaceExpr(e: Expr): boolean {
    return e.kind === "FieldExpr" || e.kind === "IndexExpr";
  }

  /** 判定投影路径根部是否为 self（用于区分 drop 钩子内 own self.<field> 与普通位置 own） */
  private rootIsSelfExpr(e: Expr): boolean {
    let cur: Expr = e;
    for (;;) {
      if (cur.kind === "FieldExpr" || cur.kind === "IndexExpr") cur = cur.target;
      else if (cur.kind === "UnaryExpr" && cur.op === "*") cur = cur.operand;
      else return cur.kind === "SelfExpr";
    }
  }

  /** 判定位置投影路径是否经过强 gc 引用（与 ownership_checker.ts:4260 E0208 同口径：经 gc 路径的投影移出属 E0208，绕检运行期须保留 rt.take 触发 [READ_MOVED]） */
  private placeCrossesGc(e: Expr): boolean {
    const isStrongGcPeel = (t: TypeExpr | null): boolean => {
      if (t === null) return false;
      const rt = this.resolveTypeFull(t);
      const inner = rt.kind === "TypeNullable" ? rt.inner : rt;
      return isStrongGc(inner);
    };
    let cur: Expr = e;
    for (;;) {
      if (cur.kind === "FieldExpr" || cur.kind === "IndexExpr" || cur.kind === "OptChainExpr") {
        if (isStrongGcPeel(this.tyOf(cur.target))) return true;
        cur = cur.target;
      } else if (cur.kind === "UnaryExpr" && cur.op === "*") {
        if (isStrongGcPeel(this.tyOf(cur.operand))) return true;
        cur = cur.operand;
      } else if (cur.kind === "OwnExpr") {
        cur = cur.inner;
      } else {
        return false;
      }
    }
  }

  /** 判定表达式是否为可移交的具名/投影/解引用位置（D375：仅对位置初值包装 OwnExpr，右值初值保持 gv） */
  private isOwnablePlaceExpr(e: Expr): boolean {
    return (
      e.kind === "IdentExpr" ||
      e.kind === "SelfExpr" ||
      e.kind === "FieldExpr" ||
      e.kind === "IndexExpr" ||
      (e.kind === "UnaryExpr" && e.op === "*")
    );
  }

  /** P-23：`e` 是否为 `iter fn` 调用——按接收者静态类型解析登记表 isIter 条目（不按方法名）；
   *  返回声明级二元负载标志（声明返回顶层元组 ↔ 双绑定） */
  private iterCallSig(e: Expr): { binary: boolean } | null {
    if (e.kind !== "CallExpr" || e.callee.kind !== "FieldExpr" || e.args.length !== 0) return null;
    let t = this.tyOf(e.callee.target);
    if (t?.kind === "TypeRef") t = t.inner; // heap 脱壳一层（§2.3 第 7 条）；可空不剥
    const key =
      t?.kind === "TypeName" ? nomName(t)
      : t?.kind === "TypeSlice" ? (t.mutable === true ? "mut []T" : "[]T")
      : t?.kind === "TypeArray" ? "[N]T" : null;
    if (key === null) return null;
    const b = BUILTIN_METHODS.get(`${key}.${e.callee.name}`);
    if (b === undefined || !b.isIter) return null;
    return { binary: b.sig.ret?.kind === "tuple" };
  }

  private exprTypeParam(e: Expr): TypeParam | null {
    const t = this.tyOf(e);
    if (t?.kind !== "TypeName" || t.path.length !== 1) return null;
    return this.visibleTypeParam(t.path[0]!);
  }

  private allowedMethodsForTypeParam(tp: TypeParam): string[] | null {
    if (tp.isConst) return null;
    const exp = expandTypeParamConstraints(tp, this.boundAliasCtx);
    if (exp.rawUnionTypes !== null) return null;
    const out = new Set<string>();
    for (const tr of exp.traits) {
      const bName = tr.key;
      if (bName === "Eq") {
        out.add("eq");
      } else if (bName === "Ord") {
        out.add("cmp");
        out.add("eq");
      } else if (bName === "Hash") {
        out.add("hash");
      } else if (bName === "Default") {
        out.add("default");
      } else if (bName === "Clone") {
        out.add("clone");
      } else if (AUTO_MARKER_TRAITS.has(bName) || bName === "Share") {
        // 标记 Trait 无方法
      } else {
        const td = this.traits.get(bName);
        if (td === undefined) return null;
        for (const m of td.members) {
          if (m.kind === "FnDecl") out.add(m.name);
        }
      }
    }
    return [...out];
  }

  /**
   * 栈闭包 fn[caps](params) { … }（core/02 §4.6）：捕获在构造点求值——
   * [x] / [mut x] 存 x 的位置引用；[copy k] 复制到所在作用域的拥有槽；[k = e] 借用 e（右值即语句级临时）。
   * 闭包体只看得见捕获项（作用域链截断，E0212），生成的 JS 不经 JS 闭包偷用外层变量。
   * boxed = `new heap fn[…]`（next/01 §2.2）：捕获求值进独立环境盒 `rt.envCell` 数组
   * （own 移出/copy 复制 = 拥有单元，借用存位 = 非拥有），随堆块释放逐个析构。
   */
  private closure(e: Extract<Expr, { kind: "ClosureExpr" }>, boxed: boolean): { fn: string; env: string | null } {
    const st = this.site(e.span);
    const caps: { name: string; loc: string }[] = [];
    const capTypes = new Map(e.captures.map((c) => [c.name, this.declTypes.get(this.lookup(c.name) ?? "")] as const));
    const envEntries: string[] = [];
    const gcCapGuardTmps: { cap: (typeof e.captures)[number]; gTmp: string }[] = [];
    const exclCapCellVars: string[] = [];
    const clRootSpec = !boxed ? (this.fn?.closureRootByNode.get(e) ?? null) : null;
    const clEnvDesc =
      clRootSpec !== null ? this.gcState.lower?.typeTable[clRootSpec.typeIdx]?.desc : undefined;
    e.captures.forEach((c, i) => {
      const name = JSON.stringify(c.name);
      const capTy = capTypes.get(c.name) ?? (c.init !== null ? this.tyOf(c.init) : null);
      const capSlot = this.slotTyCode(capTy);
      const capSlotArg = capSlot !== null ? `, ${capSlot}` : "";
      if (boxed) {
        let value: string;
        let owned = true;
        if (c.mode === "own") {
          let src: string;
          if (c.init !== null) {
            const initExpr: Expr =
              c.init.kind === "OwnExpr" || !this.isOwnablePlaceExpr(c.init)
                ? c.init
                : { kind: "OwnExpr", inner: c.init, span: c.init.span };
            src = this.gv(initExpr);
          } else {
            const srcCell = this.reqLookup(c.name, c.span);
            const p = this.tmp(`rt.place(${srcCell}, ${st})`);
            src = this.tmp(`rt.take(${p}, ${st})`);
            const slot = this.lookupBindSlot(c.name);
            if (slot !== null) this.emitClearRoot(srcCell, slot, st);
            this.emit(`J.compUnlinkIfMoved(rt, ${p}, ${st});`);
          }
          value = this.held(src, c.span, this.lookupNonKaTempRoot(c.init ?? c));
        } else if (c.mode === "copy") {
          const rawVal = c.init !== null ? this.gv(c.init) : this.tmp(`rt.use(rt.place(${this.reqLookup(c.name, c.span)}, ${st}), ${st})`);
          value = this.held(rawVal, c.span, this.lookupNonKaTempRoot(c.init ?? c));
        } else {
          // 借用/mut 捕获（检查器已拦 E0205，防御路径仍按位引用）
          value = c.init !== null ? this.gplace(c.init) : this.tmp(`rt.place(${this.reqLookup(c.name, c.span)}, ${st})`);
          owned = false;
        }
        envEntries.push(`rt.envCell(${name}, ${value}, ${owned}, ${st}${capSlotArg})`);
        caps.push({ name: c.name, loc: `rt.loc($ENV[${i}], [], ${st})` });
        return;
      }
      if (c.mode === "own") throw new Unsupported("own 捕获（heap fn 以外）", c.span);
      let loc: string;
      const linkStackCopyCap = (cellJs: string): void => {
        if (clEnvDesc?.kind !== "closure_env") return;
        const slot = clEnvDesc.slots.find((sl) => sl.name === c.name);
        if (slot !== undefined && slot.descIdx > 0) {
          this.emit(
            `J.compLink(rt, ${cellJs}, ${slot.descIdx}, "stack_closure_env", ${JSON.stringify(`<copy ${c.name}>`)}, ${st}, ${this.gcTypeDictsArg()});`,
          );
        }
      };
      if (c.init !== null) {
        if (c.mode === "copy") {
          const cell = `$cap${this.tmpN++}`;
          this.emit(`const ${cell} = rt.decl(${JSON.stringify(`<copy ${c.name}>`)}, ${this.gv(c.init)}, true, ${st}${capSlotArg});`);
          linkStackCopyCap(cell);
          loc = this.tmp(`rt.loc(${cell}, [], ${st})`);
        } else if (c.mode === "mut" && lastArenaIndirectionInExpr(c.init, this.resolveExprArenaTy) !== null) {
          // 写入口 3：闭包 `mut` 捕获经 arena 路径（`fn[mut x = p.f]` / `fn[mut x = s[i]]`）经单一出口登记 active_muts + KR
          loc = this.emitArenaClosureMutCapture(c.init, c.name, st);
        } else {
          const capGuard = this.lookupGuardSites(c, "closure_capture")[0];
          const peeledGc = capGuard?.peeled ?? null;
          if (peeledGc !== null && !peeledGc.nullable) {
            // S2.5 借用 6 类（设计卡 FC-10）：栈闭包借用捕获经 gc 路径，mut 直进 Write、只读进 Read，先放临时槽防中途 ? 泄漏
            const gMode = c.mode === "mut" ? "Write" : "Read";
            const goVar = this.tmp(`rt.gcRefVal(${this.gplace(peeledGc.gcExpr)}, ${st})`);
            const gTmp = this.tmp(`rt.tmp(rt.gcEnterGuard(${goVar}, ${JSON.stringify(gMode)}, ${st}), ${st})`);
            this.emitBindKaGuard(c, gTmp, false, st);
            gcCapGuardTmps.push({ cap: c, gTmp });
            const anchored = this.emitGcSuffixFromObj(goVar, peeledGc.suffix, st);
            loc = anchored.isPlace ? anchored.code : this.tmp(`rt.tmp(${anchored.code}, ${st})`);
          } else if (c.mode === "mut") {
            loc = this.tmp(`rt.arenaSliceCapMut(${this.gplace(c.init)}, ${st})`);
          } else {
            loc = this.gplace(c.init);
          }
        }
      } else {
        const src = this.lookup(c.name);
        if (src === null) throw new Unsupported(`捕获了未定义的绑定 ${c.name}`, c.span);
        if (c.mode === "copy") {
          const cell = `$cap${this.tmpN++}`;
          this.emit(`const ${cell} = rt.decl(${JSON.stringify(`<copy ${c.name}>`)}, rt.use(rt.place(${src}, ${st}), ${st}), true, ${st}${capSlotArg});`);
          linkStackCopyCap(cell);
          loc = this.tmp(`rt.loc(${cell}, [], ${st})`);
        } else {
          const exVal = `$exv${this.tmpN++}`;
          const exCell = `$exc${this.tmpN++}`;
          this.emit(`const ${exVal} = rt.capExcl(${src}, ${st});`);
          this.emit(`const ${exCell} = ${exVal} !== null ? rt.envCell(${JSON.stringify(`<excl ${c.name}>`)}, ${exVal}, true, ${st}) : null;`);
          exclCapCellVars.push(exCell);
          loc = this.tmp(`${exCell} !== null ? rt.loc(${exCell}, [], ${st}) : rt.place(${src}, ${st})`);
        }
      }
      caps.push({ name: c.name, loc });
    });
    let env: string | null = null;
    if (boxed) {
      env = `$env${this.tmpN++}`;
      this.emit(`const ${env} = [${envEntries.join(", ")}];`);
      for (const c of caps) c.loc = c.loc.replaceAll("$ENV", env);
    }
    const clPlan = this.lookupFnPlan(e, `closure@${e.span.startLine}:${e.span.startCol}`);
    const saved = this.pushFreshFnBoundary();
    const fjs = `$fn${this.tmpN++}`;
    const args = e.params.map((_, i) => `a${i}`);
    this.open(`const ${fjs} = (${args.join(", ")}) =>`);
    const d0 = `$d${this.tmpN++}`;
    const smark = `$sm${this.tmpN++}`;
    this.emit(`const ${d0} = rt.depth;`);
    this.emit(`const ${smark} = rt.stackMark();`);
    this.emit(`rt.enter(true);`);
    let profFrameVar: string | undefined;
    if (this.emitProfileHooks) {
      profFrameVar = "__pf";
      const fnKey = `closure@${e.span.startLine}:${e.span.startCol}`;
      this.emit(
        `const ${profFrameVar} = rt.profEnter(${JSON.stringify(fnKey)}, ${JSON.stringify(this.curModKey)}, ${st}, true);`,
      );
    }
    const sfVar = clPlan !== null && clPlan.needsShadowFrame && clPlan.directSlots.length > 0 ? `$sf${this.tmpN++}` : null;
    if (sfVar !== null) {
      const slotNames = JSON.stringify(clPlan!.directSlots.map((s) => s.name));
      this.emit(`const ${sfVar} = rt.gcShadowPush(${JSON.stringify(clPlan!.fnName)}, ${clPlan!.directSlots.length}, ${slotNames}, ${st}, undefined, true);`);
    }
    try {
      this.pushScope();
      const fnTyResolved = this.resolveType(this.tyOf(e));
      const clRet = e.ret ?? (fnTyResolved !== null && fnTyResolved.kind === "TypeFn" ? fnTyResolved.ret : null);
      this.fn = {
        fallible: clRet?.error != null,
        ret: clRet,
        d0,
        smark,
        ...(profFrameVar !== undefined ? { profFrameVar } : {}),
        ensures: [],
        olds: new Map(),
        // R7-B2：闭包体继承外层函数的 __td 序——`fn f<T>(…){ fn[]…{ sz<T>() } }`
        // 闭包里注解实参的裸 T 按外层形参序直译外层 __td 槽（JS 词法作用域内可见）
        typeParams: saved.fn?.typeParams ?? [],
        typeSetParams: saved.fn?.typeSetParams ?? new Map(),
        emittedTsMaps: saved.fn?.emittedTsMaps ?? new Map(),
        ...this.buildFnGcFields(clPlan, sfVar, this.gcState.defaultImpl),
      };
      for (const c of caps) {
        const js = this.bind(c.name);
        const capTy = capTypes.get(c.name);
        if (capTy !== undefined) this.declTypes.set(js, capTy);
        const capSlot = this.slotTyCode(capTy ?? null);
        this.emit(`const ${js} = rt.decl(${JSON.stringify(c.name)}, ${c.loc}, false, ${st}${capSlot !== null ? `, ${capSlot}` : ""});`);
      }
      this.declParams(e.params, false);
      if (e.body.kind === "Block") {
        // 闭包体的块尾值即返回值（`fn(x: i64) -> i64 { x + 1 }`）
        const out = `$cr${this.tmpN++}`;
        this.emit(`let ${out};`);
        this.block(e.body, out);
        this.emitReturnCode(e.body.tail !== null ? out : null, e.body.span, true);
      } else {
        this.emitReturn(e.body, e.body.span, true);
      }
      this.popScope();
      this.close(";");
    } finally {
      this.popFnBoundary(saved);
    }
    if (!boxed && (gcCapGuardTmps.length > 0 || exclCapCellVars.length > 0)) {
      const gCells: string[] = [];
      for (const { cap, gTmp } of gcCapGuardTmps) {
        const ge = `$ge${this.tmpN++}`;
        this.emit(`const ${ge} = rt.envCell("<gc cap guard>", rt.take(${gTmp}, ${st}), true, ${st});`);
        this.emitBindKaGuard(cap, ge, true, st);
        gCells.push(ge);
      }
      const listExpr =
        exclCapCellVars.length === 0
          ? `[${gCells.join(", ")}]`
          : `[${[...gCells, ...exclCapCellVars].join(", ")}].filter((c) => c !== null)`;
      const sfCell = `$sfenv${this.tmpN++}`;
      this.emit(`const ${sfCell} = ${listExpr};`);
      return { fn: this.tmp(`${sfCell}.length > 0 ? rt.stackFn(${fjs}, ${sfCell}) : ${fjs}`), env: null };
    }
    return { fn: fjs, env };
  }

  /** 捕获名必须存在（boxed 路径的错误信息与栈闭包一致） */
  private reqLookup(name: string, span: SourceSpan): string {
    const src = this.lookup(name);
    if (src === null) throw new Unsupported(`捕获了未定义的绑定 ${name}`, span);
    return src;
  }

  /** ensures 中的 old(e)：入口处求值并复制（surface/02 §3，R0 G7） */
  private collectOlds(es: readonly Expr[]): void {
    const walk = (e: unknown): void => {
      if (e === null || typeof e !== "object") return;
      const n = e as { kind?: string; inner?: Expr };
      if (n.kind === "OldExpr" && n.inner !== undefined) {
        const v = this.gv(n.inner);
        const js = `$old${this.tmpN++}`;
        this.emit(`const ${js} = rt.decl("old", ${v}, true, ${this.site((e as Expr).span)});`);
        this.fn?.olds.set(e as Expr, js);
        return;
      }
      for (const [k, v] of Object.entries(e)) if (!NON_CHILD_KEYS.has(k)) walk(v);
    };
    for (const e of es) walk(e);
  }

  private emitReturn(value: Expr | null, span: SourceSpan, isNormalTail = false): void {
    const f = this.fn;
    if (f === null) throw new Error("gen：return 不在函数内");
    // P-23b v1.2：iter fn 体内裸 return 仅提前结束迭代（回到 Scope_iter_root 释放局部与残余 self）
    const activeIter = this.iterExpandStack[this.iterExpandStack.length - 1];
    if (activeIter !== undefined && activeIter.inIterBody) {
      const st = this.site(span);
      this.emit(`rt.unwindTo(${activeIter.rootDepth}, ${st});`);
      this.emit(`break ${activeIter.exitLabel};`);
      return;
    }
    this.emitReturnCode(value !== null ? this.retValue(value, f.ret?.type ?? null) : null, span, isNormalTail);
  }

  /** 以已求值的值返回：定型、ensures、双轨返回中保根、退出作用域、弹出影子帧、包装 Result（设计卡 FC-9 / 机制 3） */
  private emitReturnCode(code: string | null, span: SourceSpan, isNormalTail = false): void {
    const f = this.fn;
    if (f === null) throw new Error("gen：return 不在函数内");
    const st = this.site(span);
    const retTy = f.ret?.type ?? null;
    const retSlot = this.slotTyCode(retTy);
    let v = "undefined";
    if (code !== null) {
      // 可失败函数可能转发 ResV（`return g()`）：交由 rt.retOk 拆箱 ok 载荷后统一过 coerce，避免对 ResV 误报
      v = f.fallible ? this.tmp(code) : this.tmp(this.coerce(code, retTy, span));
    }
    // P-23b v1.2：若当前处于多 yield 外提体 `$ybody` 内，将返回值存入 `$yret` 并返回控制码 2，
    // 待 iter fn 逆序析构局部与 own self 后由外层调用方执行函数级 ensures/unwindTo 并返回
    const activeHoist = this.hoistedYBodyStack[this.hoistedYBodyStack.length - 1];
    if (activeHoist !== undefined) {
      const retExprH = f.fallible
        ? `rt.retOk(${v}${retSlot !== null ? `, ${retSlot}, ${st}` : ""})`
        : v;
      this.emit(`${activeHoist.retVar} = ${retExprH};`);
      this.emit(`rt.unwindTo(${activeHoist.entryDepth}, ${st});`);
      this.emit(`return 2;`);
      return;
    }
    const transit = code !== null ? (f.gcPlan?.returnTransitRoot ?? null) : null;
    let retCompNode: string | null = null;
    let directSlotIdx = -1;
    if (transit !== null) {
      // 双轨保根：1) jrt 独立真值登记处 ⑤（pushReturnTransit）；2) 编译器影子槽 __ret_slot 或 envCell 复合根
      this.emit(`rt.pushReturnTransit(${v}, ${st});`);
      if (transit.kind === "direct" && f.sfVar !== null) {
        directSlotIdx = transit.slotIdx;
        this.emit(`rt.gcShadowSet(${f.sfVar}, ${transit.slotIdx}, J.unwrapRetGcDirect(${v}), ${st});`);
      } else if (transit.kind === "composite" && f.gcPlan !== null) {
        const spec = f.gcPlan.compositeRoots[transit.rootSlotId];
        if (spec !== undefined) {
          const rc = `$rc${this.tmpN++}`;
          retCompNode = `$rn${this.tmpN++}`;
          this.emit(`const ${rc} = rt.envCell("<return_transit>", J.unwrapRetGc(${v}), false, ${st});`);
          this.emit(
            `const ${retCompNode} = J.compLinkRet(rt, ${rc}, ${spec.typeIdx}, ${JSON.stringify(spec.name)}, ${st}, ${this.gcTypeDictsArg()});`,
          );
          this.emit(`rt.bindScopeRetCompRoot(${retCompNode}, ${f.d0});`);
        }
      }
    }
    if (code !== null) this.open(`try`);
    const hasExitContracts =
      (f.structInv !== undefined && f.structInv.policy.exit) || f.ensures.length > 0;
    if (hasExitContracts) {
      // D394（设计卡 FC-12）：出口 invariant 与 ensures 属纯只读逻辑观察，try/finally 保证异常/故障路径下 contractReadDepth 必归零
      this.emit(`rt.enterContractRead();`);
      this.open(`try`);
    }
    if (f.structInv !== undefined && f.structInv.policy.exit) {
      this.emitStructInvCall(f.structInv.helper, `rt.place(${f.structInv.selfJs}, ${st})`, st);
    }
    if (f.ensures.length > 0) {
      this.emit(`rt.enter();`);
      this.pushScope();
      const r = this.bind("result");
      this.emit(`const ${r} = rt.decl("result", ${v}, false, ${st}, null, true);`);
      for (const e of f.ensures) {
        const t = this.gv(e);
        this.emit(`if (!rt.truth(${t}, ${st})) throw new J.Fault("CONTRACT_VIOLATION", "ensures 不成立", ${st});`);
      }
      this.popScope();
      this.emit(`rt.exit(${st});`);
    }
    if (hasExitContracts) {
      this.close(` finally {`);
      this.indent++;
      this.emit(`rt.exitContractRead();`);
      this.close();
    }
    this.emit(`rt.unwindTo(${f.d0}, ${st});`);
    this.emit(`rt.stackRestore(${f.smark}, ${st});`);
    if (code !== null) {
      const errVar = `$re${this.tmpN++}`;
      const sfArg = directSlotIdx >= 0 && f.sfVar !== null ? f.sfVar : "null";
      this.close(` catch (${errVar}) {`);
      this.indent++;
      this.emit(
        `rt.abortReturnOnFault(${errVar}, ${v}, ${transit !== null}, ${retCompNode ?? "null"}, ${sfArg}, ${directSlotIdx}, ${st});`,
      );
      this.close();
    }
    if (retCompNode !== null) this.emit(`if (${retCompNode} !== null && !${retCompNode}.unlinked) rt.gcCompUnlink(${retCompNode}, ${st});`);
    if (transit !== null) this.emit(`rt.popReturnTransit(${st});`);
    const retExpr = f.fallible
      ? `rt.retOk(${v}${retSlot !== null ? `, ${retSlot}, ${st}` : ""})`
      : v;
    // 切片 A2（核对补充 6）：正常尾 profExit 放在 unwindTo/stackRestore 之后、return 紧前（幂等空操作，确保局部析构与用户 drop 计入本帧）
    if (isNormalTail && f.profFrameVar !== undefined) {
      this.emit(`rt.profExit(${f.profFrameVar});`);
    }
    this.emit(`return ${retExpr};`);
  }

  // ---- 蓝图测试（surface/02 §2） ---------------------------------------------

  private emitTest(t: Extract<ModuleFile["items"][number], { kind: "BlueprintTestBlock" }>, js: string): string {
    const span = t.span;
    const fake: FnDecl = {
      kind: "FnDecl",
      attrs: [],
      vis: null,
      isIter: false,
      isAsync: false,
      name: js,
      typeParams: [],
      params: [],
      variadic: null,
      ret: { kind: "ReturnSpec", type: { kind: "TypeName", path: ["void"], segArgs: [[]], span }, error: { kind: "ErrorAny", span }, span },
      mask: null,
      contracts: [],
      body: t.body,
      span,
    };
    this.fns.set(js, { decl: fake, owner: null, js: `F_${js}` });
    this.emitFn(fake, null, t);
    this.fns.delete(js);
    return `{ name: ${JSON.stringify(unquote(t.desc))}, fn: F_${js}, site: ${this.site(span)} }`;
  }

  private emitAssert(a: Extract<ModuleFile["items"][number], { kind: "BlueprintAssert" }>, js: string): string {
    const span = a.span;
    const body: Block = { kind: "Block", stmts: [], tail: null, span };
    const fake = `F_${js}`;
    if (this.gcState.lowerError !== null) {
      this.emit(`function ${fake}() { throw new J.Unrunnable(${JSON.stringify(this.gcState.lowerError)}); }`);
      return `{ name: ${JSON.stringify(`${this.file}:${span.startLine}`)}, fn: ${fake}, site: ${this.site(span)} }`;
    }
    const gcPlan = this.lookupFnPlan(a, `assert@${span.startLine}:${span.startCol}`);
    this.open(`function ${fake}()`);
    const d0 = `$d${this.tmpN++}`;
    const smark = `$sm${this.tmpN++}`;
    this.emit(`const ${d0} = rt.depth;`);
    this.emit(`const ${smark} = rt.stackMark();`);
    this.emit(`rt.enter(true);`);
    const sfVar = gcPlan !== null && gcPlan.needsShadowFrame && gcPlan.directSlots.length > 0 ? `$sf${this.tmpN++}` : null;
    if (sfVar !== null) {
      const slotNames = JSON.stringify(gcPlan!.directSlots.map((s) => s.name));
      this.emit(`const ${sfVar} = rt.gcShadowPush(${JSON.stringify(gcPlan!.fnName)}, ${gcPlan!.directSlots.length}, ${slotNames}, ${this.site(span)}, undefined, true);`);
    }
    const savedBoundary = this.pushFreshFnBoundary();
    try {
      this.pushScope();
      this.fn = {
        fallible: true,
        ret: null,
        d0,
        smark,
        ensures: [],
        olds: new Map(),
        typeParams: [],
        typeSetParams: new Map(),
        emittedTsMaps: new Map(),
        ...this.buildFnGcFields(gcPlan, sfVar, null),
      };
      try {
        const got = this.gplace(a.expr);
        if (a.errorType !== null) {
          const extraSegs =
            a.errorType.declSegs !== undefined
              ? a.errorType.path.length > a.errorType.declSegs + 1
              : a.errorType.path.length > 2;
          if (extraSegs) {
            this.emit(`const $ok = false;`);
          } else {
            const pv = variantPathOf(a.errorType);
            if (pv.owner !== null) {
              const errPat: Pattern = {
                kind: "PatternErr",
                inner: { kind: "PatternVariant", type: a.errorType, tuple: null, record: null, span: a.errorType.span },
                span: a.errorType.span,
              };
              this.emit(`const $ok = rt.match(${got}, ${this.pat(errPat)}, ${this.site(span)}) !== null;`);
            } else {
              const want = JSON.stringify(this.resolveOwnerName(nomName(a.errorType)));
              this.emit(`const $ok = rt.isResultErr(${got}, ${this.site(span)}) && J.errType(rt.unwrap(${got}, ${this.site(span)})) === ${want};`);
            }
          }
        } else if (a.expected !== null) {
          const exp = this.gplace(a.expected);
          this.emit(`const $ok = rt.isResultErr(${got}, ${this.site(span)}) ? false : rt.eq(rt.unwrap(${got}, ${this.site(span)}), ${exp}, ${this.site(span)});`);
        } else {
          this.emit(`const $ok = rt.truth(${got}, ${this.site(span)});`);
        }
        this.emitFnExitUnwind(this.site(span), undefined, false);
        this.emit(`if (!$ok) throw new J.TestFail("蓝图断言不成立 @" + ${this.site(span)});`);
      } catch (e) {
        if (!(e instanceof Unsupported)) throw e;
        this.emit(`throw new J.Unrunnable(${JSON.stringify(e.message)});`);
      }
      void body;
      this.popScope();
      this.emit(`return rt.ok(undefined);`);
      this.close();
    } finally {
      this.popFnBoundary(savedBoundary);
    }
    return `{ name: ${JSON.stringify(`${this.file}:${span.startLine}`)}, fn: ${fake}, site: ${this.site(span)} }`;
  }

  // ---- 语句 ------------------------------------------------------------------

  /** 块：新作用域；out 非 null 时把块尾值写入该 JS 变量，tailWant 透传给臂尾表达式 */
  private block(b: Block, out: string | null, fence: readonly string[] | null = null, tailWant: TypeExpr | null = null): void {
    this.emit(`rt.enter();`);
    // `rcheck` 围栏帧（设计卡 §2.7.1）：令牌挂在这一层作用域上，出口审计在 jrt 的 exit 里（本层析构之后）；
    // 清单根压进编译期围栏栈，`gp` 取 guard 时据此失败关闭（FC-5）
    if (fence !== null) this.emit(`rt.fenceEnter([${fence.join(", ")}], ${this.site(b.span)});`);
    this.pushScope();
    for (const s of b.stmts) this.stmt(s);
    let keepViewTemps = false;
    if (b.tail !== null) {
      const tailTy = out !== null ? (tailWant ?? this.tyOf(b.tail)) : null;
      keepViewTemps = tailTy !== null && this.isViewExprType(tailTy);
      if (keepViewTemps) {
        this.emit(`${out} = ${this.armTail(b.tail, tailWant)};`);
      } else {
        const m = `$m${this.tmpN++}`;
        this.emit(`const ${m} = rt.tmark();`);
        if (out !== null) this.emit(`${out} = ${this.armTail(b.tail, tailWant)};`);
        else this.exprStmt(b.tail);
        this.emit(`rt.tend(${m}, ${this.site(b.tail.span)});`);
      }
    }
    this.popScope();
    this.emit(`rt.exit(${this.site(b.span)}${keepViewTemps ? ", true" : ""});`);
  }

  /** 循环体的“语句 + 尾表达式”共用发射（R7-B1）：分号可选、末位裸表达式解析成
   *  `b.tail`，按语句位求值并丢弃（与 block 的 out=null 分支同语义） */
  private loopBodyStmts(b: Block): void {
    for (const s of b.stmts) this.stmt(s);
    if (b.tail !== null) {
      const m = `$m${this.tmpN++}`;
      this.emit(`const ${m} = rt.tmark();`);
      this.exprStmt(b.tail);
      this.emit(`rt.tend(${m}, ${this.site(b.tail.span)});`);
    }
  }

  private stmt(s: Stmt): void {
    const st = this.site(s.span);
    this.emit(`rt.tick();`);
    const m = `$m${this.tmpN++}`;
    this.emit(`const ${m} = rt.tmark();`);
    switch (s.kind) {
      case "ValStmt": {
        if (s.pattern.kind !== "PatternBinding") {
          // P-29 / D147：结构体与元组 val 解构统一走 rt.match + declareMatches +（含 own 时）rt.consumeMatchHost；
          // S2.5（设计卡 FC-8）：经 gc 路径存在 UniqueMove 借用绑定时在当前作用域登记 Read 守卫
          const anchored = this.anchorGcTargetForMatch(s.value, st);
          const hostPlace = anchored.place;
          const mm = this.tmp(`rt.match(${hostPlace}, ${this.pat(s.pattern)}, ${st})`);
          this.emit(`if (${mm} === null) throw new J.TypeConfusion("jrt：val 解构模式不匹配 @" + ${st});`);
          const hostTy = s.typeAnn ?? this.tyOf(s.value);
          this.emitGcPatGuardIfBorrowed(anchored.goVar, mm, s.pattern, st, "all", s);
          this.declareMatches(mm, s.pattern, st, "all", hostTy, s);
          if (this.hasOwnBinding(s.pattern)) {
            this.emit(`rt.consumeMatchHost(${hostPlace}, ${st});`);
            this.emit(`J.compUnlinkIfMoved(rt, ${hostPlace}, ${st});`);
          }
          break;
        }
        const js = this.freshJs(s.pattern.name);
        // 栈 `dyn Trait` 绑定 = 借用胖指针：存宿主位置引用、不拥有（next/01 §2.1 零堆分配擦除）。
        // dynOf 归一 gplace：视图值 / 借用形参的内层位置直通（M4：return dyn 形参不再指语句临时）
        if (s.typeAnn !== null && s.typeAnn.kind === "TypeDyn") {
          this.dynBinds.add(js);
          this.declTypes.set(js, s.typeAnn);
          this.emit(`const ${js} = rt.decl(${JSON.stringify(s.pattern.name)}, ${this.dynOfExpr(s.value, st, s.typeAnn)}, false, ${st});`);
          this.registerName(s.pattern.name, js);
          break;
        }
        // `heap dyn Trait` 擦除 = 堆壳移交（Box 属 UniqueMove，use 复制会成双重句柄 → DOUBLE_DROP）
        if (isHeapDyn(s.typeAnn)) {
          const hp = this.gplace(s.value);
          this.emit(`const ${js} = rt.decl(${JSON.stringify(s.pattern.name)}, rt.take(${hp}, ${st}), true, ${st});`);
          this.emit(`J.compUnlinkIfMoved(rt, ${hp}, ${st});`);
          this.registerName(s.pattern.name, js);
          const hdSlot = this.fn?.localSlotsByNode.get(s)?.get(s.pattern.name) ?? null;
          if (hdSlot !== null) {
            this.registerBindSlot(s.pattern.name, hdSlot);
            this.emitBindCellRoot(js, hdSlot, st);
          }
          break;
        }
        const sc = this.scalarOf(s.typeAnn) ?? this.exprScalar(s.value);
        if (sc !== null) this.bindScalars.set(js, sc);
        const tsParam = this.bareTypeSetParam(s.typeAnn) ?? this.exprTypeSetParam(s.value);
        if (tsParam !== null) this.bindTypeSetParams.set(js, tsParam);
        const tpIdx =
          this.bareTypeParamIdx(s.typeAnn) >= 0
            ? this.bareTypeParamIdx(s.typeAnn)
            : s.value.kind === "IdentExpr" && s.value.declKey === undefined
              ? (this.bindTypeParams.get(this.lookup(s.value.name) ?? "") ?? -1)
              : -1;
        if (tpIdx >= 0) this.bindTypeParams.set(js, tpIdx);
        const annResolved = this.resolveType(s.typeAnn);
        const valConcrete =
          annResolved !== null && annResolved.kind === "TypeName" && tsParam === null && tpIdx < 0
            ? this.resolveOwnerName(nomName(annResolved))
            : this.exprConcreteType(s.value, false);
        if (valConcrete !== null) this.bindConcreteTypes.set(js, valConcrete);
        const valBindTy = s.typeAnn ?? this.tyOf(s.value);
        if (valBindTy !== null) this.declTypes.set(js, valBindTy);
        const valSlot = this.slotTyCode(valBindTy);
        const arenaVal = this.emitArenaGetWithRole({ kind: "ValStmt", stmt: s }, s.value);
        const v = arenaVal !== null
          ? (arenaVal.isGuard ? arenaVal.code : this.coerce(arenaVal.code, valBindTy, s.span))
          : this.coerce(this.gv(s.value, s.typeAnn), valBindTy, s.span);
        const valSlotArg = arenaVal?.isGuard ? "" : (valSlot !== null ? `, ${valSlot}` : "");
        this.emit(`const ${js} = rt.decl(${JSON.stringify(s.pattern.name)}, ${v}, true, ${st}${valSlotArg});`);
        this.registerName(s.pattern.name, js);
        const valRoot = this.fn?.localSlotsByNode.get(s)?.get(s.pattern.name) ?? null;
        if (valRoot !== null) {
          this.registerBindSlot(s.pattern.name, valRoot);
          this.emitBindCellRoot(js, valRoot, st);
        }
        break;
      }
      case "VarStmt": {
        const js = this.freshJs(s.name);
        if (s.typeAnn !== null && s.typeAnn.kind === "TypeDyn") {
          this.dynBinds.add(js);
          this.declTypes.set(js, s.typeAnn);
          this.emit(`const ${js} = rt.decl(${JSON.stringify(s.name)}, ${this.dynOfExpr(s.value, st, s.typeAnn)}, false, ${st});`);
          this.registerName(s.name, js);
          break;
        }
        if (isHeapDyn(s.typeAnn)) {
          const hp = this.gplace(s.value);
          this.emit(`const ${js} = rt.decl(${JSON.stringify(s.name)}, rt.take(${hp}, ${st}), true, ${st});`);
          this.emit(`J.compUnlinkIfMoved(rt, ${hp}, ${st});`);
          this.registerName(s.name, js);
          const hdSlot = this.fn?.localSlotsByNode.get(s)?.get(s.name) ?? null;
          if (hdSlot !== null) {
            this.registerBindSlot(s.name, hdSlot);
            this.emitBindCellRoot(js, hdSlot, st);
          }
          break;
        }
        const sc = this.scalarOf(s.typeAnn) ?? this.exprScalar(s.value);
        if (sc !== null) this.bindScalars.set(js, sc);
        const tsParam = this.bareTypeSetParam(s.typeAnn) ?? this.exprTypeSetParam(s.value);
        if (tsParam !== null) this.bindTypeSetParams.set(js, tsParam);
        const tpIdx =
          this.bareTypeParamIdx(s.typeAnn) >= 0
            ? this.bareTypeParamIdx(s.typeAnn)
            : s.value.kind === "IdentExpr" && s.value.declKey === undefined
              ? (this.bindTypeParams.get(this.lookup(s.value.name) ?? "") ?? -1)
              : -1;
        if (tpIdx >= 0) this.bindTypeParams.set(js, tpIdx);
        const annResolved = this.resolveType(s.typeAnn);
        const valConcrete =
          annResolved !== null && annResolved.kind === "TypeName" && tsParam === null && tpIdx < 0
            ? this.resolveOwnerName(nomName(annResolved))
            : this.exprConcreteType(s.value, false);
        if (valConcrete !== null) this.bindConcreteTypes.set(js, valConcrete);
        const varBindTy = s.typeAnn ?? this.tyOf(s.value);
        if (varBindTy !== null) this.declTypes.set(js, varBindTy);
        const varSlot = this.slotTyCode(varBindTy);
        const arenaVar = this.emitArenaGetWithRole({ kind: "VarStmt", stmt: s }, s.value);
        const v = arenaVar !== null
          ? (arenaVar.isGuard ? arenaVar.code : this.coerce(arenaVar.code, varBindTy, s.span))
          : this.coerce(this.gv(s.value, s.typeAnn), varBindTy, s.span);
        const varSlotArg = arenaVar?.isGuard ? "" : (varSlot !== null ? `, ${varSlot}` : "");
        this.emit(`const ${js} = rt.decl(${JSON.stringify(s.name)}, ${v}, true, ${st}${varSlotArg});`);
        this.registerName(s.name, js);
        const varRoot = this.fn?.localSlotsByNode.get(s)?.get(s.name) ?? null;
        if (varRoot !== null) {
          this.registerBindSlot(s.name, varRoot);
          this.emitBindCellRoot(js, varRoot, st);
        }
        break;
      }
      case "AssignStmt":
        this.assign(s.target, s.op, s.value, s.span, s);
        break;
      case "ExprStmt":
        this.exprStmt(s.expr);
        break;
      case "ReturnStmt":
        this.emitReturn(s.value, s.span);
        break;
      case "RaiseStmt": {
        const v = this.gv(s.value);
        const activeHoist = this.hoistedYBodyStack[this.hoistedYBodyStack.length - 1];
        if (activeHoist !== undefined) {
          this.emit(`${activeHoist.retVar} = rt.err(${v});`);
          this.emit(`rt.unwindTo(${activeHoist.entryDepth}, ${st});`);
          this.emit(`return 2;`);
          break;
        }
        this.emitFnExitUnwind(st, v);
        this.emit(`return rt.err(${v});`);
        break;
      }
      case "YieldStmt": {
        const activeIter = this.iterExpandStack[this.iterExpandStack.length - 1];
        if (activeIter === undefined || !activeIter.inIterBody) {
          throw new Unsupported("yield 不在 iter fn 展开上下文内", s.span);
        }
        activeIter.onYield(s);
        break;
      }
      case "WhileStmt":
        this.whileStmt(s);
        break;
      case "ForStmt":
        this.forStmt(s);
        break;
      case "GuardStmt":
        this.guardStmt(s);
        break;
      case "BreakStmt":
      case "ContinueStmt": {
        let lpIdx = -1;
        if (s.label === null) {
          lpIdx = this.loops.length - 1;
        } else {
          for (let li = this.loops.length - 1; li >= 0; li--) {
            if (this.loops[li]!.label === s.label) { lpIdx = li; break; }
          }
        }
        if (lpIdx < 0) throw new Unsupported("循环外的 break / continue", s.span);
        const activeHoist = this.hoistedYBodyStack[this.hoistedYBodyStack.length - 1];
        if (activeHoist !== undefined && lpIdx <= activeHoist.baseLoopIdx) {
          this.emit(`rt.unwindTo(${activeHoist.entryDepth}, ${st});`);
          this.emit(`rt.stackRestore(${activeHoist.smark}, ${st});`);
          if (lpIdx === activeHoist.baseLoopIdx) {
            this.emit(`return ${s.kind === "BreakStmt" ? 1 : 0};`);
          } else {
            const depthAbove = (activeHoist.baseLoopIdx - 1) - lpIdx;
            this.emit(`return ${s.kind === "BreakStmt" ? 3 + 2 * depthAbove : 4 + 2 * depthAbove};`);
          }
          break;
        }
        const lp = this.loops[lpIdx]!;
        if (s.kind === "BreakStmt") {
          this.emit(`rt.unwindTo(${lp.outer}, ${st});`);
          this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
          this.emit(`break ${lp.js};`);
        } else {
          this.emit(`rt.unwindTo(${lp.inner}, ${st});`);
          this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
          // R6-A2：区间循环自增/`..=` 出口在回边——continue 须先跑否则跳过自增死循环
          if (lp.cont !== undefined) this.emit(lp.cont);
          if (lp.contLabel !== undefined) this.emit(`break ${lp.contLabel};`);
          else this.emit(`continue ${lp.js};`);
        }
        break;
      }
      case "UncheckStmt": {
        // uncheck / mask 只影响编译期证明与 effect（core/04 §5.3）；参考执行保留全部检查（R0 §11）
        // M4：列出序列下标走 rt.uindex——越界属健全性违例（UNCHECKED_OOB）而非普通故障
        const listed = s.names;
        for (const n of listed) this.uncheckSeqs.add(n);
        this.block(s.body, null);
        for (const n of listed) this.uncheckSeqs.delete(n);
        break;
      }
      case "MaskStmt":
        this.block(s.body, null);
        break;
      case "RcheckStmt": {
        // `rcheck(v, w) { … }` 去糖为普通块 + 围栏帧；清单根必须是当前作用域里的绑定（FC-5）
        const roots = s.names.map((n) => {
          const c = this.lookup(n);
          if (c === null) throw new Unsupported(`rcheck 清单根 ${n} 不在作用域内`, s.span);
          return c;
        });
        this.fenceStack.push(new Set(s.names));
        try {
          this.block(s.body, null, roots);
        } finally {
          this.fenceStack.pop();
        }
        break;
      }
      case "DropStmt": {
        if (s.target.kind === "FieldExpr") {
          // 钩子体内 drop self.f（core/02 §3.4 第 5 条）：移出字段并析构，第 2 阶段跳过
          this.emit(`rt.dropValue(rt.take(${this.gplace(s.target)}, ${st}), ${st});`);
          break;
        }
        if (s.target.kind !== "IdentExpr" && s.target.kind !== "SelfExpr") throw new Unsupported("drop 的操作数", s.span);
        const name = s.target.kind === "SelfExpr" ? "self" : s.target.name;
        const c = this.lookup(name);
        if (c === null) throw new Unsupported(`未定义的绑定 ${name}`, s.span);
        this.emit(`rt.dropCell(${c}, ${st});`);
        break;
      }
      case "AnnotatedStmt": {
        // P-07 §3.4：语句级属性标注不影响代码生成与运行期检查，直接穿透到 s.stmt（门禁由 E0109 把守）
        this.stmt(s.stmt);
        break;
      }
      default: {
        const _exhaustive: never = s;
        throw new Unsupported(`语句 ${(_exhaustive as Stmt).kind}`, (_exhaustive as Stmt).span);
      }
    }
    this.emit(`rt.tend(${m}, ${st});`);
  }

  private exprStmt(e: Expr): void {
    if (e.kind === "IfExpr") return this.ifExpr(e, null);
    if (e.kind === "SpinExpr" && e.form === "if") return this.spinIfExpr(e, null);
    if (e.kind === "MatchExpr") return this.matchExpr(e, null);
    const r = this.gp(e);
    if (!r.isPlace) this.emit(`rt.discard(${r.code}, ${this.site(e.span)});`);
  }

  /**
   * 左值路径的一段：字段与下标照旧；内建位置调用前缀 `.get_mut()?`（PlaceCall，core/02 §3.5）= 在当前位置上调句柄方法，
   * 失败按 `?` 传出（与 `PropagateExpr` 同一套去糖），成功得到的 guard 放进语句级临时，路径从这个临时继续
   * （guard 的透明投射让后面的字段 / 下标落在被借对象上；临时在语句出口析构、解锁，§2.6.1）。
   * 方法按值种类在 jrt 分派，gen 只要求名字在句柄方法闭集里（FC-6）
   */
  /**
   * 左值路径逐段求值（`lvalueSeg` 的循环）：同时沿声明类型下钻——绑定的声明类型 → 字段 / 下标元素的类型——给位置调用段提供接收者的静态类型
   * （台账 D119）。声明类型缺失或下钻不出时为 null，位置调用段退回只靠表项校验
   */
  private lvaluePath(t: LValue, segs: readonly LValue["path"][number][], p0: string, st: string): string {
    let p = p0;
    let ty: TypeExpr | null = this.declTypes.get(t.base === "self" ? (this.lookup("self") ?? "") : (this.lookup(t.base) ?? "")) ?? null;
    for (const seg of segs) {
      const rty = this.resolveType(ty);
      if (rty !== null && isArenaRef(rty) && seg.kind !== "PlaceCall") {
        // 前缀段穿过 arena 胖指针（如 `p.children[0].inferred = 1` 里的 `p.children`）：读出内层指针/值继续
        if (seg.kind === "field") {
          const fk = this.fieldKeyFor(rty, seg.name);
          const val = this.tmp(
            this.arenaEmit.emitAccess(
              { op: "read_field", track: "safe_direct", ptrCode: p, fieldPath: [fk], span: seg.span, astNode: t as unknown as Stmt },
              this.site(seg.span),
            ),
          );
          p = this.tmp(`rt.tmp(${val}, ${this.site(seg.span)})`);
          ty = this.memberTy(rty, seg.name);
          continue;
        }
        if (seg.kind === "deref") {
          const val = this.tmp(
            this.arenaEmit.emitAccess(
              { op: "read_copy", track: "safe_direct", ptrCode: p, span: seg.span, astNode: t as unknown as Stmt },
              this.site(seg.span),
            ),
          );
          p = this.tmp(`rt.tmp(${val}, ${this.site(seg.span)})`);
          ty = this.resolveType(rty.inner) ?? rty.inner;
          continue;
        }
        if (seg.kind === "index") {
          const ix = this.gp(seg.index).code;
          const val = this.tmp(
            this.arenaEmit.emitAccess(
              { op: "read_copy", track: "safe_direct", ptrCode: p, indexCode: ix, span: seg.span, astNode: t as unknown as Stmt },
              this.site(seg.span),
            ),
          );
          p = this.tmp(`rt.tmp(${val}, ${this.site(seg.span)})`);
          const inner = this.resolveType(rty.inner) ?? rty.inner;
          ty = inner.kind === "TypeSlice" ? inner.elem : null;
          continue;
        }
      }
      p = this.lvalueSeg(p, seg, st, ty);
      if (ty === null) continue;
      if (seg.kind === "field") ty = this.memberTy(ty, seg.name);
      else if (seg.kind === "index") {
        const r = this.resolveType(ty);
        ty = r === null ? null : r.kind === "TypeArray" || r.kind === "TypeSlice" ? r.elem
          : r.kind === "TypeName" && (nomName(r) === "Vec" || nomName(r) === "SlotBuf" || nomName(r) === "InlineBuf") ? (r.segArgs[r.segArgs.length - 1]?.[0] ?? null) : null;
      } else if (seg.kind === "deref") {
        const r = ty === null ? null : this.resolveType(ty);
        ty = r !== null && r.kind === "TypeRef" ? (this.resolveType(r.inner) ?? r.inner) : null;
      } else if (seg.kind === "PlaceCall") {
        const r = this.resolveType(ty);
        ty = r !== null && r.kind === "TypeRef" ? (this.resolveType(r.inner) ?? r.inner) : null;
      } else ty = null;
    }
    return p;
  }

  private lvalueSeg(p: string, seg: LValue["path"][number], st: string, recvTy: TypeExpr | null = null): string {
    if (seg.kind === "field") return this.tmp(`rt.subLoc(${p}, ${JSON.stringify(this.fieldKeyFor(recvTy, seg.name))})`);
    if (seg.kind === "index") return this.tmp(`rt.index(${p}, ${this.gp(seg.index).code}, ${st})`);
    // P-28：前缀 `*` 取盒内容 / guard 被借表项的位置，之后的字段、下标、写入都落在它上面
    if (seg.kind === "deref") return this.tmp(`rt.derefPlace(${p}, ${st})`);
    const resolvedRecv = this.resolveType(recvTy);
    if (resolvedRecv !== null && isArenaRef(resolvedRecv)) {
      // FC-15：Arena 左值位置调用仅允许 get_mut
      if (seg.name !== "get_mut") {
        throw new Unsupported(`Arena 左值中的位置调用 ${seg.name}（仅允许 get_mut）`, seg.span);
      }
      const stSeg = this.site(seg.span);
      const op: ArenaOpKind = isArenaSliceOrStr(resolvedRecv, this.expandAliasFn) ? "borrow_mut_slice" : "borrow_mut_obj";
      const r = this.tmp(
        this.arenaEmit.emitAccess(
          { op, track: "default_err", ptrCode: p, span: seg.span, astNode: seg as unknown as Stmt },
          stSeg,
        ),
      );
      const unwrapped = this.emitArenaPropagate(r, seg.span);
      return this.tmp(`rt.tmp(${unwrapped}, ${stSeg})`);
    }
    if (!STAGE2_HANDLE_METHODS.some((m) => m.name === seg.name)) {
      throw new Unsupported(`左值中的位置调用 ${seg.name}（不在句柄方法闭集里）`, seg.span);
    }
    const stSeg = this.site(seg.span);
    // 台账 D119：路径前缀的静态类型能定出来且是句柄类型时，同 CallExpr 一样带上被指类型名
    const hp = HANDLE_OBSERVERS.has(seg.name) ? this.handlePointee(recvTy) : null;
    const r = hp !== null
      ? this.tmp(`rt.callHandle(${p}, ${JSON.stringify(seg.name)}, [], ${stSeg}, ${JSON.stringify(hp)})`)
      : this.tmp(`rt.call(${p}, ${JSON.stringify(seg.name)}, [], ${stSeg})`);
    this.open(`if (rt.isFail(${r}, ${stSeg}))`);
    this.emit(`const $pv = rt.propagate(${r}, ${this.fn?.fallible ?? false}, ${stSeg});`);
    this.emitFnExitUnwind(stSeg, "$pv");
    this.emit(`return $pv;`);
    this.close();
    return this.tmp(`rt.tmp(rt.unwrap(${r}, ${stSeg}), ${stSeg})`);
  }

  /**
   * 右值先于左值定位求值（core/02 §3.1 第 7 条）。左值带位置调用前缀时，前缀可能失败传出（`?`），此时已求值的拥有值（`own x`、构造表达式）
   * 不能悬在 JS 常量里漏析构：先放进语句级临时，失败的出口由 `unwindTo` / `tend` 析构它；成功时再从临时移出写入。
   * 返回“取出写入值”的函数（前缀求值之后调用）。右值是位置（只读复制）或左值没有位置调用时原样返回
   */
  private holdRhs(t: LValue, rv: { code: string; isPlace: boolean }, st: string, valueExpr?: Expr): () => string {
    const needHold = !rv.isPlace && (t.path.length > 0 || (valueExpr !== undefined && this.lookupNonKaTempRoot(valueExpr) !== null));
    if (!needHold) return () => rv.code;
    const ref = this.lookupNonKaTempRoot(valueExpr);
    const held = this.tmp(`rt.tmp(${rv.code}, ${st})`);
    this.emitBindCellRoot(`${held}.cell`, ref, st);
    return () => {
      if (ref?.kind === "direct" && this.fn?.sfVar !== null && this.fn !== null) {
        return this.tmp(`J.takeTempDirect(rt, ${held}, ${this.fn.sfVar}, ${ref.slotIdx}, ${st})`);
      }
      if (ref?.kind === "composite") {
        return this.tmp(`J.takeTempComp(rt, ${held}, ${st})`);
      }
      return this.tmp(`rt.take(${held}, ${st})`);
    };
  }

  private assign(t: LValue, op: string, value: Expr, span: SourceSpan, stmtNode?: Extract<Stmt, { kind: "AssignStmt" }>): void {
    const st = this.site(span);
    const c = t.base === "self" ? this.lookup("self") : this.lookup(t.base);
    if (c === null) throw new Unsupported(`未定义的绑定 ${t.base}`, span);
    // 写入口 6b：直接经 arena 胖指针的 `@safe` 单次写（`p.f = v`、`*p = v`、`s[i] = v`、`s[i].f = v`、`p.children[0].inferred = v`、`+=` 等）
    if (t.path.length > 0 && this.tryEmitArenaDirectAssign(t, c, op, value, span, st)) {
      return;
    }
    // S2.5 全写路径 KB 检查点封闭集（GC-D5 / GC-D8 / 设计卡 FC-5；改读共用降级层 guardSites）
    if (t.path.length > 0 && stmtNode !== undefined && this.tryEmitGcDirectAssign(stmtNode, t, c, op, value, st)) {
      return;
    }
    if (op === "=") {
      // 覆写三步第 ①、①′ 步：先求值右值，再定位左值（core/02 §3.1 第 7 条）
      if (t.path.length === 0) {
        if (this.dynBinds.has(c)) {
          // dyn 绑定重赋值 = 重借（换所指，不写透旧宿主，S1.3 B3）：右值按擦除位取值（S5c-1、S5c-2）
          this.emit(`rt.assign(${c}, ${this.dynOfExpr(value, st, this.declTypes.get(c) ?? null)}, ${st});`);
          return;
        }
        const rhs = this.gv(value, this.declTypes.get(c) ?? null);
        // S2.6-3（设计卡 §3.2 B 规则 4 / FC-8）：直接槽位覆写先刷新影子槽再 store（保证旧值 drop 钩子安全点见新值且保留 STALE_SLOT_MISMATCH 检出）
        const ref = this.lookupBindSlot(t.base);
        if (ref?.kind === "direct" && this.fn?.sfVar !== null && this.fn !== null) {
          this.emit(`rt.gcShadowSet(${this.fn.sfVar}, ${ref.slotIdx}, ${rhs}, ${st});`);
        }
        this.emit(`rt.store(${c}, ${rhs}, ${st});`);
        return;
      }
      const lastSeg = t.path[t.path.length - 1];
      if (lastSeg !== undefined && lastSeg.kind === "index") {
        const rhsMark = this.emitExclMark();
        const rv0 = this.gp(value);
        let rv = rv0;
        if (rv0.isPlace) {
          const ev = this.tmp(`rt.evalOperand(${rv0.code}, ${rhsMark}, ${st})`);
          this.emit(`rt.releaseTempExclFrom(${rhsMark}, ${ev});`);
          rv = { code: ev, isPlace: false };
        } else {
          this.emit(`rt.releaseTempExclFrom(${rhsMark}, ${rv0.code});`);
        }
        const hold = this.holdRhs(t, rv, st, value);
        let p = this.tmp(`rt.place(${c}, ${st})`);
        p = this.lvaluePath(t, t.path.slice(0, -1), p, st);
        const unchk = t.path.length === 1 && this.uncheckSeqs.has(t.base);
        const ixMark = this.emitExclMark();
        const ixRaw = this.gp(lastSeg.index);
        const ix = this.tmp(`rt.evalOperand(${ixRaw.code}, ${ixMark}, ${st})`);
        this.emit(`rt.releaseTempExclFrom(${ixMark}, ${ix});`);
        const opHint = this.dispatchHintCode(stmtNode?.inst?.opCall);
        this.emit(`rt.indexSet(${p}, ${ix}, ${hold()}, ${unchk}, ${st}${opHint !== null ? `, ${opHint}` : ""});`);
        return;
      }
      // S5c-1：右值带 ToDyn（或壳的臂带）——检查器定了这是栈 dyn 擦除位：先擦除，再按值写入字段（胖指针原样存）
      const erased = this.leafDyn(value) !== null || this.shellHasDyn(value);
      let rv: { code: string; isPlace: boolean };
      if (erased) {
        rv = { code: this.gv(value), isPlace: false };
      } else {
        const rhsMark = this.emitExclMark();
        const rv0 = this.gp(value);
        if (rv0.isPlace) {
          const ev = this.tmp(`rt.evalOperand(${rv0.code}, ${rhsMark}, ${st})`);
          this.emit(`rt.releaseTempExclFrom(${rhsMark}, ${ev});`);
          rv = { code: ev, isPlace: false };
        } else {
          this.emit(`rt.releaseTempExclFrom(${rhsMark}, ${rv0.code});`);
          rv = rv0;
        }
      }
      const hold = this.holdRhs(t, rv, st, value);
      let p = this.tmp(`rt.place(${c}, ${st})`);
      p = this.lvaluePath(t, t.path, p, st);
      this.emit(erased ? `rt.lwrite(${p}, ${hold()}, ${st});` : `rt.lwriteDyn(${p}, ${hold()}, ${st});`);
      return;
    }
    // 复合赋值 lv op= rhs（next/00 §4.2 / next/01 §1.7）：lv 仅定位求值一次
    const binOp = JSON.stringify(op.slice(0, -1));
    const opHint = this.dispatchHintCode(stmtNode?.inst?.opCall);
    if (t.path.length === 0) {
      const rhsMark = this.emitExclMark();
      const rhsRaw = this.gp(value);
      const rhs = this.tmp(`rt.evalOperand(${rhsRaw.code}, ${rhsMark}, ${st})`);
      this.emit(`rt.releaseTempExclFrom(${rhsMark}, ${rhs});`);
      this.emit(`rt.compoundAssign(${binOp}, ${c}, true, ${rhs}, ${st}${opHint !== null ? `, ${opHint}` : ""});`);
      return;
    }
    let p = this.tmp(`rt.place(${c}, ${st})`);
    p = this.lvaluePath(t, t.path, p, st);
    const rhsMark = this.emitExclMark();
    const rhsRaw = this.gp(value);
    const rhs = this.tmp(`rt.evalOperand(${rhsRaw.code}, ${rhsMark}, ${st})`);
    this.emit(`rt.releaseTempExclFrom(${rhsMark}, ${rhs});`);
    this.emit(`rt.compoundAssign(${binOp}, ${p}, false, ${rhs}, ${st}${opHint !== null ? `, ${opHint}` : ""});`);
  }

  /** D373（对齐 core/02 §3.4 第 9 条）：IsTestExpr 模式是否引入绑定（借用或 own）；无绑定模式维持条件后立刻 rt.tend */
  private isTestHasBinding(q: Extract<Expr, { kind: "IsTestExpr" }>): boolean {
    return this.patNames(q.pattern).length > 0;
  }

  private emitProfLoopEnter(st: string): string | null {
    if (!this.emitProfileHooks) return null;
    const v = `__pl${this.profTmpN++}`;
    this.emit(`const ${v} = rt.profLoopEnter(${st});`);
    return v;
  }

  private emitProfLoopIter(loopVar: string | null): void {
    if (loopVar !== null) this.emit(`rt.profLoopIter(${loopVar});`);
  }

  private emitProfLoopExit(loopVar: string | null): void {
    if (loopVar !== null) this.emit(`rt.profLoopExit(${loopVar});`);
  }

  private whileStmt(s: Extract<Stmt, { kind: "WhileStmt" }>): void {
    const st = this.site(s.span);
    const lp = this.loopCtx(s.label);
    const pl = this.emitProfLoopEnter(st);
    this.open(`${lp.js}: while (true)`);
    this.emit(`rt.tick();`);
    this.whileStmtBody(s, st, lp, pl);
    this.close();
    this.emitProfLoopExit(pl);
  }

  private whileStmtBody(
    s: Extract<Stmt, { kind: "WhileStmt" }>,
    st: string,
    lp: LoopCtx,
    pl: string | null,
  ): void {
    // while-is：模式匹配定出口，命中绑定逐迭代声明（与 if is 同一路径，E0347-P1）
    const cond = s.cond;
    if (cond.kind === "IsTestExpr") {
      if (!this.isTestHasBinding(cond)) {
        // core/02 §3.4 第 9 条：不引入绑定的模式（如 some(_)/null）条件临时在循环体前析构
        const m = `$m${this.tmpN++}`;
        this.emit(`const ${m} = rt.tmark();`);
        const anchored = this.anchorGcTargetForMatch(cond.target, st);
        const p = anchored.place;
        const mm = this.tmp(`rt.match(${p}, ${this.pat(cond.pattern)}, ${st})`);
        this.emit(`rt.tend(${m}, ${st});`);
        this.emit(`if (${mm} === null) { rt.stackRestore(${lp.smark}, ${st}); break; }`);
        this.emitProfLoopIter(pl);
        this.loops.push(lp);
        this.block(s.body, null);
        this.loops.pop();
        this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
        return;
      }
      // D373：引入绑定的 while-is 用两层作用域（外层托管条件临时宿主，内层持绑定与 GC 守卫），
      // 正常回边/未命中/break/continue/return/raise/?/故障退栈均经 rt.unwindTo 按严格 LIFO 释放
      this.emit(`rt.enter();`);
      const wMark = this.emitExclMark();
      const anchored = this.anchorGcTargetForMatch(cond.target, st);
      const p = anchored.place;
      const mm = this.tmp(`rt.match(${p}, ${this.pat(cond.pattern)}, ${st})`);
      this.emit(`if (${mm} === null) { rt.releaseTempExclFrom(${wMark}); rt.unwindTo(${lp.outer}, ${st}); rt.stackRestore(${lp.smark}, ${st}); break; }`);
      this.emitProfLoopIter(pl);
      this.emit(`rt.enter();`);
      this.pushScope();
      this.emitGcPatGuardIfBorrowed(anchored.goVar, mm, cond.pattern, st, "all", cond);
      const boundCells = this.declareMatches(mm, cond.pattern, st, "all", this.tyOf(cond.target));
      if (this.hasOwnBinding(cond.pattern)) {
        this.emit(`rt.consumeMatchHost(${p}, ${st});`);
        this.emit(`J.compUnlinkIfMoved(rt, ${p}, ${st});`);
      }
      this.emitReleaseExclFrom(wMark, boundCells);
      this.loops.push(lp);
      this.loopBodyStmts(s.body);
      this.loops.pop();
      this.popScope();
      this.emit(`rt.unwindTo(${lp.outer}, ${st});`);
      this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
      return;
    }
    if (cond.kind === "BinaryExpr" && cond.op === "&&") {
      const anyBoundIs = this.conjuncts(cond).some((q) => q.kind === "IsTestExpr" && this.isTestHasBinding(q));
      if (!anyBoundIs) {
        const m = `$m${this.tmpN++}`;
        this.emit(`const ${m} = rt.tmark();`);
        this.emit(`rt.enter();`);
        this.pushScope();
        this.seqCond(cond, () => this.emit(`rt.tend(${m}, ${st}); rt.exit(${st}); rt.stackRestore(${lp.smark}, ${st}); break;`), st);
        this.emit(`rt.tend(${m}, ${st});`);
        this.emitProfLoopIter(pl);
        this.loops.push(lp);
        this.loopBodyStmts(s.body);
        this.loops.pop();
        this.popScope();
        this.emit(`rt.exit(${st});`);
        this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
        return;
      }
      // D373：含绑定的 && 合取链逐项区分——引入绑定的 is 用独立外层临时作用域 + 内层绑定作用域，无绑定合取项立刻 tend
      this.pushScope();
      this.seqCond(
        cond,
        () => this.emit(`rt.unwindTo(${lp.outer}, ${st}); rt.stackRestore(${lp.smark}, ${st}); break;`),
        st,
        true,
      );
      this.emitProfLoopIter(pl);
      this.loops.push(lp);
      this.loopBodyStmts(s.body);
      this.loops.pop();
      this.popScope();
      this.emit(`rt.unwindTo(${lp.outer}, ${st});`);
      this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
      return;
    }
    const m = `$m${this.tmpN++}`;
    this.emit(`const ${m} = rt.tmark();`);
    const narrowGuard = this.lookupGuardSites(cond, "nullable_narrow")[0];
    if (narrowGuard !== undefined && narrowGuard.peeled !== undefined && narrowGuard.narrowNegated !== true) {
      // S2.5 借用 5 类（设计卡 FC-9 / GC-D9）：while g.opt != null 每轮在 O 上登记 KA + KB(Read)，出口/break/continue/return/? 均经作用域释放
      const goVar = this.tmp(`rt.gcRefVal(${this.gplace(narrowGuard.peeled.gcExpr)}, ${st})`);
      const targetVal = this.emitGcSuffixFromObj(goVar, narrowGuard.peeled.suffix, st).code;
      const hit = `$c${this.tmpN++}`;
      this.emit(`const ${hit} = (rt.val(${targetVal}, ${st}) !== null);`);
      this.emit(`rt.tend(${m}, ${st});`);
      this.emit(`if (!${hit}) { rt.stackRestore(${lp.smark}, ${st}); break; }`);
      this.emitProfLoopIter(pl);
      this.emit(`rt.enter();`);
      this.pushScope();
      const ngCell = `$ng${this.tmpN++}`;
      this.emit(`const ${ngCell} = rt.decl("<gc narrow guard>", rt.gcEnterGuard(${goVar}, "Read", ${st}), true, ${st});`);
      this.emitBindKaGuard(cond, ngCell, true, st);
      this.loops.push(lp);
      this.loopBodyStmts(s.body);
      this.loops.pop();
      this.popScope();
      this.emit(`rt.exit(${st});`);
      this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
      return;
    }
    const c = this.gp(s.cond).code;
    this.emit(`const $c${this.tmpN} = rt.truth(${c}, ${st});`);
    this.emit(`rt.tend(${m}, ${st});`);
    // S2.1：cond 也属迭代级折叠域（next/07 §4）——退出循环前恢复迭代水位
    this.emit(`if (!$c${this.tmpN++}) { rt.stackRestore(${lp.smark}, ${st}); break; }`);
    this.emitProfLoopIter(pl);
    this.loops.push(lp);
    this.block(s.body, null);
    this.loops.pop();
    // 迭代回边：本次迭代的 new stack 分配至此失效
    this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
  }

  private loopCtx(label: string | null): LoopCtx {
    const n = this.tmpN++;
    const outer = `$lo${n}`;
    const smark = `$sl${n}`;
    this.emit(`const ${outer} = rt.depth;`);
    this.emit(`const ${smark} = rt.stackMark();`);
    return { label, js: `L${n}`, outer, inner: outer, smark };
  }

  private forStmt(s: Extract<Stmt, { kind: "ForStmt" }>): void {
    const st = this.site(s.span);
    if (s.iterFn !== undefined && (s.iterFn.kind === "user_free" || s.iterFn.kind === "user_method")) {
      return this.expandUserIterFor(s, s.iterFn);
    }
    if (s.itemMode === "own" || s.iterMode === "own") return this.forOwn(s);
    const lp = this.loopCtx(s.label);
    let it = s.iter;
    let indexed = false;
    // P-23 §2.3 第 6 条：`iter fn` 调用作迭代源——按登记表 isIter 条目判定（不按方法名）；
    // 一元负载等价直接遍历接收者，二元负载（声明返回顶层元组）配双绑定
    // B-α：iter 调用元数优先吃检查器注解；无注解（未经检查路径）回退 iterCallSig 推导
    // 加了括号的 iter 调用不是迭代源（next/00 §7.2，S4 设计 §2 表第 1 处；检查器已报 E0349），不回退推导
    const iterSig = s.iterFn ?? (it.grouped ? null : this.iterCallSig(it));
    if (iterSig !== null && (iterSig as ForIterMeta).implicit !== true) {
      it = ((it as Extract<Expr, { kind: "CallExpr" }>).callee as Extract<Expr, { kind: "FieldExpr" }>).target;
      indexed = iterSig.binary;
    }
    const itInner = it;
    if (itInner.kind === "BinaryExpr" && (itInner.op === ".." || itInner.op === "..=")) {
      // 台账 D307（设计卡 FC-10）：优先循环变量标注 / 检查器 itemTy / 非字面量端点类型定宽初值、上界与步进，
      // 防止 `for i in 0..n`（n: u8）自第 2 轮退化为 i64 并保证 `0..=u8.MAX` 256 轮不溢出
      const lTy = this.tyOf(itInner.left);
      const rTy = this.tyOf(itInner.right);
      const nonLitEndTy =
        itInner.left.kind !== "LiteralExpr" && lTy !== null ? lTy
        : itInner.right.kind !== "LiteralExpr" && rTy !== null ? rTy
        : null;
      const rangeTy = s.itemType ?? s.itemTy ?? nonLitEndTy ?? lTy ?? rTy;
      const rangeScalar = this.scalarOf(rangeTy);
      const rangeSlot = this.slotTyCode(rangeTy);
      const loRaw = this.gv(itInner.left, rangeTy);
      const hiRaw = this.gv(itInner.right, rangeTy);
      const lo = this.coerce(loRaw, rangeTy, itInner.left.span);
      const hi = this.tmp(this.coerce(hiRaw, rangeTy, itInner.right.span));
      const i = `$i${this.tmpN++}`;
      this.emit(`let ${i} = rt.val(${lo}, ${st});`);
      const plRange = this.emitProfLoopEnter(st);
      this.open(`${lp.js}: for (;;)`);
      this.emit(`rt.tick();`);
      this.emit(`if (!rt.truth(rt.binop(${JSON.stringify(itInner.op === ".." ? "<" : "<=")}, ${i}, ${hi}, ${st}), ${st})) break;`);
      this.emitProfLoopIter(plRange);
      this.emit(`rt.enter();`);
      this.pushScope();
      const js = this.bind(s.item ?? "_");
      if (rangeTy !== null) this.declTypes.set(js, rangeTy);
      if (rangeScalar !== null) this.bindScalars.set(js, rangeScalar);
      this.emit(`const ${js} = rt.decl(${JSON.stringify(s.item ?? "_")}, ${this.coerce(i, rangeTy, s.span)}, true, ${st}${rangeSlot !== null ? `, ${rangeSlot}` : ""});`);
      // `..=` 上界为 MAX 时先测出口再自增（i+1 溢出 INTEGER_OVERFLOW）；按端点标量宽度经 binopForType 计步
      const incExpr =
        rangeScalar !== null
          ? `rt.binopForType(${JSON.stringify(rangeScalar)}, "+", ${i}, rt.lit("1"), ${st})`
          : `rt.binop("+", ${i}, rt.lit("1"), ${st})`;
      const step =
        itInner.op === "..="
          ? `if (rt.truth(rt.binop(">=", ${i}, ${hi}, ${st}), ${st})) break ${lp.js}; ${i} = ${incExpr};`
          : `${i} = ${incExpr};`;
      // continue 须退出本轮 rt.enter() 作用域（释放本轮局部与隐式守卫），回到 lp.outer 并执行步进
      this.loops.push({ ...lp, inner: lp.outer, cont: step });
      this.loopBodyStmts(s.body);
      this.loops.pop();
      this.popScope();
      this.emit(`rt.exit(${st});`);
      // S2.1：迭代回边恢复帧栈水位（next/07 §4）
      this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
      this.emit(step);
      this.close();
      this.emitProfLoopExit(plRange);
      return;
    }
    // 读借用入口 4：`@safe` 下 `for x in s`（s 为 `arena []T` / `arena(mut) []T` / `arena str`）：
    // 在循环外围作用域持有 `ArenaGuardV(slice_read)`（登记 `active_slice_reads` + `KR`），正常/break/continue/return/? 均恰好释放一次
    const iterArenaTy = this.resolveExprArenaTy(it);
    if (iterArenaTy !== null && isArenaRef(iterArenaTy)) {
      this.emit(`rt.enter();`);
      const ptrCode = this.gplace(it);
      const guardCode = this.arenaEmit.emitAccess(
        { op: "borrow_read_slice", track: "safe_direct", ptrCode, span: s.span, astNode: s },
        st,
      );
      const ag = `$ag${this.tmpN++}`;
      this.emit(`const ${ag} = rt.decl("<for arena>", ${guardCode}, true, ${st});`);
      const lp2 = this.loopCtx(s.label);
      const view = this.tmp(`rt.place(${ag}, ${st})`);
      const isStr = this.tmp(`rt.isTextVal(${view}, ${st})`);
      const i = `$i${this.tmpN++}`;
      this.emit(`let ${i} = 0n;`);
      const plArena = this.emitProfLoopEnter(st);
      this.open(`${lp2.js}: for (;;)`);
      this.emit(`rt.tick();`);
      this.emit(`if (${i} >= rt.len(${view}, ${st})) break;`);
      this.emit(`rt.enter();`);
      this.pushScope();
      const elemPlace = `$ep${this.tmpN++}`;
      this.emit(`let ${elemPlace};`);
      this.open(`if (${isStr})`);
      const stepA = this.tmp(`rt.strNextChar(${view}, ${i}, ${st})`);
      this.emit(`if (${stepA} === null) { rt.exit(${st}); rt.stackRestore(${lp2.smark}, ${st}); break; }`);
      this.emit(`${elemPlace} = ${stepA}.elem;`);
      this.emit(`${i} = ${stepA}.next;`);
      this.close();
      this.open(`else`);
      this.emit(`${elemPlace} = rt.index(${view}, rt.int(${i}, "i64"), ${st});`);
      this.emit(`${i} += 1n;`);
      this.close();
      this.emitProfLoopIter(plArena);
      if (s.itemPattern !== null) {
        const mm = this.tmp(`rt.match(${elemPlace}, ${this.pat(s.itemPattern)}, ${st})`);
        this.emit(`if (${mm} === null) throw new J.TypeConfusion("jrt：for 元组模式不匹配 @" + ${st});`);
        this.declareMatches(mm, s.itemPattern, st, "all", s.itemTy ?? null);
      } else {
        const ex = this.bind(s.item ?? "_");
        const exTy = s.itemType ?? s.itemTy ?? null;
        if (exTy !== null) this.declTypes.set(ex, exTy);
        const exSlot = this.slotTyCode(exTy);
        this.emit(`const ${ex} = rt.bindPayload(${JSON.stringify(s.item ?? "_")}, ${elemPlace}, false, ${st}${exSlot !== null ? `, ${exSlot}` : ""});`);
        const itemRoot = this.fn?.localSlotsByNode.get(s)?.get(s.item ?? "_") ?? null;
        if (itemRoot !== null) {
          this.registerBindSlot(s.item ?? "_", itemRoot);
          this.emitBindCellRoot(ex, itemRoot, st);
        }
      }
      // continue 须退出本轮 rt.enter() 作用域（释放本轮绑定与局部守卫），保留外围 <for arena> 守卫
      this.loops.push({ ...lp2, inner: lp2.outer });
      this.loopBodyStmts(s.body);
      this.loops.pop();
      this.popScope();
      this.emit(`rt.exit(${st});`);
      this.emit(`rt.stackRestore(${lp2.smark}, ${st});`);
      this.close();
      this.emitProfLoopExit(plArena);
      this.emit(`rt.exit(${st});`);
      return;
    }
    // 借用遍历（core/02 §4.3、§4.4）：
    // - 经 gc 路径到达的线性容器（next/03 §8.4，覆盖 Vec<T> / [N]T / String 及 .iterate() / .enumerate() 解包后）：
    //   去视图按槽位下标循环——外围仅求值一次稳定根（非位置根放进拥有槽持有至循环结束），每轮迭代从稳定根重新走过
    //   经 gc 边的路径，重新锚定当轮 O 与容器位置再读 len 与第 i 槽（允许循环体替换上游 gc 边而不悬垂）；
    //   S2.6-3（设计卡 FC-11 / U4）：改读共用降级层 forGcIterByStmt 与 for_unique_iter 守卫点位，静态排除的非 UniqueMove 容器不发射守卫。
    const gcForPlan = this.lookupForGcIter(s);
    if (gcForPlan !== null && !gcForPlan.peeled.nullable) {
      const gcFor = gcForPlan.peeled;
      const { root, segs: prefixSegs } = gcForPlan.prefix;
      const hasForGuard = this.lookupGuardSites(s, "for_unique_iter").length > 0;
      const isSimplePlaceRoot =
        (root.kind === "IdentExpr" && root.declKey === undefined && this.lookup(root.name) !== null) ||
        root.kind === "SelfExpr" ||
        root.kind === "ResultExpr" ||
        root.kind === "OldExpr";
      const hasPreIdx =
        prefixSegs.some((seg) => seg.kind === "index") ||
        gcFor.suffix.some((seg) => seg.kind === "index");
      const needOuterScope = !isSimplePlaceRoot || hasPreIdx;
      if (needOuterScope) this.emit(`rt.enter();`);
      const rootRes = this.gp(root);
      let rootLoc: string;
      if (rootRes.isPlace) {
        rootLoc = rootRes.code;
      } else {
        const gr = `$gr${this.tmpN++}`;
        this.emit(`const ${gr} = rt.decl("<gc for root>", ${rootRes.code}, true, ${st});`);
        this.emitBindCellRoot(gr, this.lookupNonKaTempRoot(root) ?? this.lookupNonKaTempRoot(s.iter), st);
        rootLoc = this.tmp(`rt.place(${gr}, ${st})`);
      }
      const prePrefixIdx: (string | null)[] = prefixSegs.map((seg) => {
        if (seg.kind !== "index") return null;
        const ic = `$gi${this.tmpN++}`;
        this.emit(`const ${ic} = rt.decl("<gc for idx>", ${this.gv(seg.index)}, true, ${st});`);
        return this.tmp(`rt.place(${ic}, ${st})`);
      });
      const preSuffixIdx: (string | null)[] = gcFor.suffix.map((seg) => {
        if (seg.kind !== "index") return null;
        const ic = `$gi${this.tmpN++}`;
        this.emit(`const ${ic} = rt.decl("<gc for idx>", ${this.gv(seg.index)}, true, ${st});`);
        return this.tmp(`rt.place(${ic}, ${st})`);
      });
      const lpGc = needOuterScope ? this.loopCtx(s.label) : lp;
      const i = `$i${this.tmpN++}`;
      this.emit(`let ${i} = 0n;`);
      const plGc = this.emitProfLoopEnter(st);
      this.open(`${lpGc.js}: for (;;)`);
      this.emit(`rt.tick();`);
      this.emit(`rt.enter();`);
      this.pushScope();
      let gcLoc = rootLoc;
      for (let pi = 0; pi < prefixSegs.length; pi++) {
        const seg = prefixSegs[pi]!;
        if (seg.kind === "field") {
          const fk = this.fieldKeyFor(seg.targetTy, seg.name);
          gcLoc = this.tmp(`rt.subLoc(${gcLoc}, ${JSON.stringify(fk)})`);
        } else if (seg.kind === "deref") {
          gcLoc = this.tmp(`rt.derefPlace(${gcLoc}, ${st})`);
        } else {
          gcLoc = this.tmp(`rt.${seg.unchk ? "uindex" : "index"}(${gcLoc}, ${prePrefixIdx[pi]!}, ${st})`);
        }
      }
      const gcForObj = this.tmp(`rt.gcRefVal(${gcLoc}, ${st})`);
      const anchored = this.emitGcSuffixFromObj(gcForObj, gcFor.suffix, st, preSuffixIdx);
      const view = anchored.isPlace ? anchored.code : this.tmp(`rt.tmp(${anchored.code}, ${st})`);
      this.emit(`if (${i} >= rt.len(${view}, ${st})) { rt.exit(${st}); rt.stackRestore(${lpGc.smark}, ${st}); break; }`);
      const elemPlace = `$ep${this.tmpN++}`;
      const curIdxGc = `$ci${this.tmpN++}`;
      this.emit(`let ${elemPlace}; const ${curIdxGc} = ${i};`);
      this.open(`if (rt.isTextVal(${view}, ${st}))`);
      const stepG = this.tmp(`rt.strNextChar(${view}, ${i}, ${st})`);
      this.emit(`if (${stepG} === null) { rt.exit(${st}); rt.stackRestore(${lpGc.smark}, ${st}); break; }`);
      this.emit(`${elemPlace} = ${stepG}.elem;`);
      this.emit(`${i} = ${stepG}.next;`);
      this.close();
      this.open(`else`);
      this.emit(`${elemPlace} = rt.index(${view}, rt.int(${i}, "i64"), ${st});`);
      this.emit(`${i} += 1n;`);
      this.close();
      this.emitProfLoopIter(plGc);
      if (hasForGuard) {
        this.open(`if (rt.isUniqueAt(${elemPlace}, ${st}))`);
        const fgCell = `$fg${this.tmpN++}`;
        this.emit(`const ${fgCell} = rt.decl("<gc for guard>", rt.gcEnterGuard(${gcForObj}, "Read", ${st}), true, ${st});`);
        this.emitBindKaGuard(s, fgCell, true, st);
        this.close();
      }
      if (s.itemPattern !== null) {
        const mm = this.tmp(`rt.match(${elemPlace}, ${this.pat(s.itemPattern)}, ${st})`);
        this.emit(`if (${mm} === null) throw new J.TypeConfusion("jrt：for 元组模式不匹配 @" + ${st});`);
        this.declareMatches(mm, s.itemPattern, st, "all", s.itemTy ?? null);
      } else if (indexed) {
        const ix = this.bind(s.item ?? "_");
        this.emit(`const ${ix} = rt.decl(${JSON.stringify(s.item ?? "_")}, rt.int(${curIdxGc}, "isize"), true, ${st}, "isize");`);
        if (s.second === null) throw new Unsupported("二元 iter fn 须双绑定", s.span);
        const ex = this.bind(s.second);
        const sTy = s.secondType ?? s.secondTy ?? null;
        if (sTy !== null) this.declTypes.set(ex, sTy);
        const sSlot = this.slotTyCode(sTy);
        this.emit(`const ${ex} = rt.bindPayload(${JSON.stringify(s.second)}, ${elemPlace}, false, ${st}${sSlot !== null ? `, ${sSlot}` : ""});`);
        const secRoot = this.fn?.localSlotsByNode.get(s)?.get(s.second) ?? null;
        if (secRoot !== null) {
          this.registerBindSlot(s.second, secRoot);
          this.emitBindCellRoot(ex, secRoot, st);
        }
      } else {
        const ex = this.bind(s.item ?? "_");
        const exTy = s.itemType ?? s.itemTy ?? null;
        if (exTy !== null) this.declTypes.set(ex, exTy);
        const exSlot = this.slotTyCode(exTy);
        this.emit(`const ${ex} = rt.bindPayload(${JSON.stringify(s.item ?? "_")}, ${elemPlace}, false, ${st}${exSlot !== null ? `, ${exSlot}` : ""});`);
        const itemRoot = this.fn?.localSlotsByNode.get(s)?.get(s.item ?? "_") ?? null;
        if (itemRoot !== null) {
          this.registerBindSlot(s.item ?? "_", itemRoot);
          this.emitBindCellRoot(ex, itemRoot, st);
        }
      }
      // continue 须退出本轮迭代的 rt.enter() 作用域（释放本轮绑定与 <gc for guard>），保留外围稳定根作用域（若有）
      this.loops.push({ ...lpGc, inner: lpGc.outer });
      this.loopBodyStmts(s.body);
      this.loops.pop();
      this.popScope();
      this.emit(`rt.exit(${st});`);
      // S2.1：迭代回边恢复帧栈水位（next/07 §4）
      this.emit(`rt.stackRestore(${lpGc.smark}, ${st});`);
      this.close();
      this.emitProfLoopExit(plGc);
      if (needOuterScope) this.emit(`rt.exit(${st});`);
      return;
    }
    this.emit(`rt.enter();`);
    const src = this.gplace(it);
    const fv = `$fv${this.tmpN++}`;
    this.emit(`const ${fv} = rt.decl("<for view>", J.iterView(rt, ${src}, ${st}), true, ${st});`);
    const lpV = this.loopCtx(s.label);
    const view = this.tmp(`rt.place(${fv}, ${st})`);
    const isStr = this.tmp(`rt.isTextVal(${view}, ${st})`);
    const i = `$i${this.tmpN++}`;
    this.emit(`let ${i} = 0n;`);
    const plView = this.emitProfLoopEnter(st);
    this.open(`${lpV.js}: for (;;)`);
    this.emit(`rt.tick();`);
    this.emit(`if (${i} >= rt.len(${view}, ${st})) break;`);
    this.emit(`rt.enter();`);
    this.pushScope();
    const elemPlace = `$ep${this.tmpN++}`;
    const curIdx = `$ci${this.tmpN++}`;
    this.emit(`let ${elemPlace}; const ${curIdx} = ${i};`);
    this.open(`if (${isStr})`);
    const stepN = this.tmp(`rt.strNextChar(${view}, ${i}, ${st})`);
    this.emit(`if (${stepN} === null) { rt.exit(${st}); rt.stackRestore(${lpV.smark}, ${st}); break; }`);
    this.emit(`${elemPlace} = ${stepN}.elem;`);
    this.emit(`${i} = ${stepN}.next;`);
    this.close();
    this.open(`else`);
    this.emit(`${elemPlace} = rt.index(${view}, rt.int(${i}, "i64"), ${st});`);
    this.emit(`${i} += 1n;`);
    this.close();
    this.emitProfLoopIter(plView);
    if (s.itemPattern !== null) {
      const mm = this.tmp(`rt.match(${elemPlace}, ${this.pat(s.itemPattern)}, ${st})`);
      this.emit(`if (${mm} === null) throw new J.TypeConfusion("jrt：for 元组模式不匹配 @" + ${st});`);
      this.declareMatches(mm, s.itemPattern, st, "all", s.itemTy ?? null);
    } else if (indexed) {
      const ix = this.bind(s.item ?? "_");
      this.emit(`const ${ix} = rt.decl(${JSON.stringify(s.item ?? "_")}, rt.int(${curIdx}, "isize"), true, ${st}, "isize");`);
      if (s.second === null) throw new Unsupported("二元 iter fn 须双绑定", s.span);
      const ex = this.bind(s.second);
      const sTy = s.secondType ?? s.secondTy ?? null;
      if (sTy !== null) this.declTypes.set(ex, sTy);
      const sSlot = this.slotTyCode(sTy);
      this.emit(`const ${ex} = rt.bindPayload(${JSON.stringify(s.second)}, ${elemPlace}, false, ${st}${sSlot !== null ? `, ${sSlot}` : ""});`);
      const secRoot = this.fn?.localSlotsByNode.get(s)?.get(s.second) ?? null;
      if (secRoot !== null) {
        this.registerBindSlot(s.second, secRoot);
        this.emitBindCellRoot(ex, secRoot, st);
      }
    } else {
      const ex = this.bind(s.item ?? "_");
      const exTy = s.itemType ?? s.itemTy ?? null;
      if (exTy !== null) this.declTypes.set(ex, exTy);
      const exSlot = this.slotTyCode(exTy);
      this.emit(`const ${ex} = rt.bindPayload(${JSON.stringify(s.item ?? "_")}, ${elemPlace}, false, ${st}${exSlot !== null ? `, ${exSlot}` : ""});`);
      const itemRoot = this.fn?.localSlotsByNode.get(s)?.get(s.item ?? "_") ?? null;
      if (itemRoot !== null) {
        this.registerBindSlot(s.item ?? "_", itemRoot);
        this.emitBindCellRoot(ex, itemRoot, st);
      }
    }
    // continue 须退出本轮迭代的 rt.enter() 作用域，回到 lpV.outer，保留外围 <for view> 读冻结标签
    this.loops.push({ ...lpV, inner: lpV.outer });
    this.loopBodyStmts(s.body);
    this.loops.pop();
    this.popScope();
    this.emit(`rt.exit(${st});`);
    // S2.1：迭代回边恢复帧栈水位（next/07 §4）
    this.emit(`rt.stackRestore(${lpV.smark}, ${st});`);
    this.close();
    this.emitProfLoopExit(plView);
    this.emit(`rt.exit(${st});`);
  }

  /** 消费式遍历 for own x in own c（core/02 §4.5）：容器移入循环外的拥有槽，元素逐个移出 */
  private forOwn(s: Extract<Stmt, { kind: "ForStmt" }>): void {
    const st = this.site(s.span);
    if (s.itemMode !== "own" || s.iterMode !== "own") throw new Unsupported("for 的两处 own 须同时出现（E0211）", s.span);
    if (s.second !== null) throw new Unsupported("for own 的双绑定", s.span);
    // 显式内建 `for own x in own c.into_iterate()` 剥离 `.into_iterate()` 回到容器宿主
    const ownTarget: Expr =
      s.iterFn !== undefined &&
      s.iterFn.implicit !== true &&
      s.iter.kind === "CallExpr" &&
      s.iter.callee.kind === "FieldExpr"
        ? s.iter.callee.target
        : s.iter;
    // FC-16：绕过 E0211 对 arena 胖指针执行 `for own x in own s` 直接抛 TypeConfusion
    const iterTy = this.resolveExprArenaTy(ownTarget);
    if (iterTy !== null && isArenaRef(iterTy)) {
      this.emit(`rt.typeConfusion("jrt：arena 胖指针不支持消费式迭代 for own", ${st});`);
      return;
    }
    this.emit(`rt.enter();`);
    const own = this.gv({ kind: "OwnExpr", inner: ownTarget, span: ownTarget.span });
    const box = `$own${this.tmpN++}`;
    this.emit(`const ${box} = rt.decl("<for own>", ${own}, true, ${st});`);
    this.emitBindCellRoot(box, this.lookupNonKaTempRoot(ownTarget) ?? this.lookupNonKaTempRoot(s.iter), st);
    const lp = this.loopCtx(s.label);
    const i = `$i${this.tmpN++}`;
    this.emit(`let ${i} = 0n;`);
    const plOwn = this.emitProfLoopEnter(st);
    this.open(`${lp.js}: for (;;)`);
    this.emit(`rt.tick();`);
    this.emit(`if (${i} >= rt.len(rt.place(${box}, ${st}), ${st})) break;`);
    this.emitProfLoopIter(plOwn);
    this.emit(`rt.enter();`);
    this.pushScope();
    if (s.itemPattern !== null) {
      const elemCell = `$fe${this.tmpN++}`;
      this.emit(`const ${elemCell} = rt.decl("<for own elem>", rt.drainAt(rt.place(${box}, ${st}), ${i}, ${st}), true, ${st});`);
      this.emitBindCellRoot(elemCell, this.lookupNonKaTempRoot(s.itemPattern), st);
      const elemLoc = this.tmp(`rt.place(${elemCell}, ${st})`);
      const mm = this.tmp(`rt.match(${elemLoc}, ${this.pat(s.itemPattern)}, ${st})`);
      this.emit(`if (${mm} === null) throw new J.TypeConfusion("jrt：for own 元组模式不匹配 @" + ${st});`);
      this.declareMatches(mm, s.itemPattern, st, "forceOwn", s.itemTy ?? null);
      this.emit(`rt.consumeMatchHost(${elemLoc}, ${st});`);
      this.emit(`J.compUnlinkIfMoved(rt, ${elemLoc}, ${st});`);
    } else {
      const js = this.bind(s.item ?? "_");
      const exTy = s.itemType ?? s.itemTy ?? null;
      if (exTy !== null) this.declTypes.set(js, exTy);
      const exSlot = this.slotTyCode(exTy);
      this.emit(`const ${js} = rt.decl(${JSON.stringify(s.item ?? "_")}, rt.drainAt(rt.place(${box}, ${st}), ${i}, ${st}), true, ${st}${exSlot !== null ? `, ${exSlot}` : ""});`);
      const itemRoot = this.fn?.localSlotsByNode.get(s)?.get(s.item ?? "_") ?? null;
      if (itemRoot !== null) {
        this.registerBindSlot(s.item ?? "_", itemRoot);
        this.emitBindCellRoot(js, itemRoot, st);
      }
    }
    this.emit(`${i} += 1n;`);
    // continue 须退出本轮 rt.enter() 作用域（释放本轮拥有元素与局部守卫），保留外围 <for own> 容器槽
    this.loops.push({ ...lp, inner: lp.outer });
    this.loopBodyStmts(s.body);
    this.loops.pop();
    this.popScope();
    this.emit(`rt.exit(${st});`);
    // S2.1：迭代回边恢复帧栈水位（next/07 §4）
    this.emit(`rt.stackRestore(${lp.smark}, ${st});`);
    this.close();
    this.emitProfLoopExit(plOwn);
    // 容器残骸（含提前退出时未移出的元素）随这一层作用域析构
    this.emit(`rt.exit(${st});`);
  }

  /**
   * P-23b v1.2 / P39-2：用户 `iter fn`（借用自由函数/固有方法、消费 `own self`、`m=0/1` 直联、`m>=2` 词法嵌套函数外提）
   * 在 JS 参考执行后端原位展开，严格遵守：
   *   1) `Scope_iter_root` 持有 `own self` 与全部 `gc` 路径整循环 `KB_Read` 守卫；
   *   2) 卫生隔离 `iter fn` 与调用方词法作用域、模块上下文与循环栈；
   *   3) `m >= 2` 走 `0/1/2/3+2k/4+2k` 控制码协议，与 C99 后端 100% 同构。
   */
  private expandUserIterFor(s: Extract<Stmt, { kind: "ForStmt" }>, meta: ForIterMeta): void {
    const st = this.site(s.span);
    if (this.iterInlineDepth >= MAX_ITER_INLINE_DEPTH) {
      throw new Unsupported(`iter fn 静态嵌套展开深度超过上限 ${MAX_ITER_INLINE_DEPTH}`, s.span);
    }
    const resolved = resolveUserIterFnDecl(this.allCoreFiles, meta);
    if (resolved === null || resolved.fn.body === null) {
      throw new Unsupported(`找不到用户 iter fn \`${meta.methodName ?? meta.declKey ?? ""}\` 的函数体`, s.span);
    }
    const iterFn = resolved.fn;
    const iterBody = resolved.fn.body;
    const plan = planIterExpansion(iterBody);
    const hasNestedUserIter = (() => {
      let found = false;
      const seen = new Set<object>();
      const scan = (v: unknown): void => {
        if (found || v === null || typeof v !== "object" || seen.has(v)) return;
        seen.add(v);
        if (Array.isArray(v)) { for (const x of v) scan(x); return; }
        const o = v as Record<string, unknown>;
        if (o.kind === "ClosureExpr") return;
        if (o.kind === "ForStmt") {
          const m = (o as { iterFn?: ForIterMeta }).iterFn;
          if (m !== undefined && (m.kind === "user_free" || m.kind === "user_method")) {
            found = true;
            return;
          }
        }
        for (const [k, val] of Object.entries(o)) {
          if (k === "span" || k === "ty" || k === "coerce" || k === "inst" || k === "iterFn") continue;
          scan(val);
        }
      };
      scan(iterBody);
      return found;
    })();
    const useHoist = plan.strategy === "hoist_multi" || (plan.strategy === "inline_single" && hasNestedUserIter);
    const isConsuming = meta.consuming === true;
    const isBinary = meta.binary === true;
    const { typeParamMap, selfTy } = buildIterSubstMaps(resolved, meta);
    const iterTps = [...(resolved.implDecl?.typeParams ?? []), ...iterFn.typeParams];

    // 1. 外围 Scope_iter_root：承接 gc 读守卫、接收者（含 own self）与附加实参
    const rootPreDepth = `$irp${this.tmpN++}`;
    const smark = `$ism${this.tmpN++}`;
    this.emit(`const ${rootPreDepth} = rt.depth;`);
    this.emit(`const ${smark} = rt.stackMark();`);
    this.emit(`rt.enter();`);
    const rootDepth = `$ird${this.tmpN++}`;
    this.emit(`const ${rootDepth} = rt.depth;`);

    // 2. 借用路径跨越 gc 边时，在 Scope_iter_root 注册整循环 KB_Read 守卫（P-23b P23b-Q2 / R13 §8.5 / N6）
    if (!isConsuming) {
      const gcForPlan = this.lookupForGcIter(s);
      const gcEntries: readonly { readonly peeled: PeeledGcEdge }[] =
        gcForPlan !== null
          ? [
              ...(gcForPlan.needsGuard ? [{ peeled: gcForPlan.peeled }] : []),
              ...(gcForPlan.extraGuards ?? []),
            ]
          : [];
      for (const ge of gcEntries) {
        const gcObj = this.tmp(`rt.gcRefVal(${this.gplace(ge.peeled.gcExpr)}, ${st})`);
        const ig = `$ig${this.tmpN++}`;
        this.emit(`const ${ig} = rt.decl("<iter gc guard>", rt.gcEnterGuard(${gcObj}, "Read", ${st}), true, ${st});`);
      }
    }

    // 3. 在调用方作用域求值接收者与附加实参一次
    const isExplicitCall = meta.implicit !== true && s.iter.kind === "CallExpr";
    const recvExpr: Expr | null =
      meta.kind === "user_method"
        ? isExplicitCall && s.iter.kind === "CallExpr" && s.iter.callee.kind === "FieldExpr"
          ? s.iter.callee.target
          : s.iter
        : null;
    const argExprs: readonly Expr[] =
      isExplicitCall && s.iter.kind === "CallExpr" ? s.iter.args.map((a) => a.value) : [];

    let recvCode: string | null = null;
    if (recvExpr !== null) {
      if (isConsuming) {
        recvCode = this.gv({ kind: "OwnExpr", inner: recvExpr, span: recvExpr.span });
      } else {
        recvCode = this.gplace(recvExpr);
      }
    }
    const argCodes: string[] = [];
    const nonSelfParams = iterFn.params.filter((p) => !p.isSelf);
    for (let i = 0; i < argExprs.length; i++) {
      const p = nonSelfParams[i];
      const pScalar = p !== undefined ? this.scalarOf(p.type) : null;
      if (pScalar !== null) {
        argCodes.push(this.coerce(this.gv(argExprs[i]!, p.type), p.type, argExprs[i]!.span));
      } else {
        argCodes.push(`rt.stabilize(${this.gplace(argExprs[i]!)}, ${this.site(argExprs[i]!.span)})`);
      }
    }

    // 4. 在调用方作用域预计算 iter fn 泛型实参运行期字典（用于 iter fn 体内 sizeof<T>() / Vec<T>.new() 等）
    const iterDictCodes: string[] = [];
    for (const tp of iterTps) {
      const conc = typeParamMap.get(tp.name);
      if (conc !== undefined) {
        iterDictCodes.push(this.dictCode(conc, null, st) ?? "undefined");
      } else {
        iterDictCodes.push("undefined");
      }
    }

    // 保存调用方全部词法上下文
    const callerFile = this.file;
    const callerModKey = this.curModKey;
    const callerImplSelf = this.implSelf;
    const callerImplTps = this.implTps;
    const callerFn = this.fn;
    const callerScopes = this.scopes;
    const callerLoops = this.loops;
    const callerHoistStack = this.hoistedYBodyStack;
    const callerIterActive = this.iterExpandStack[this.iterExpandStack.length - 1];
    const callerIterStackLen = this.iterExpandStack.length;

    // 辅助：在调用方作用域绑定本轮 yield 的元素并执行调用方循环体
    const emitBindYieldedItems = (
      val0Code: string,
      val0IsPlace: boolean,
      val1Code: string | null,
      val1IsPlace: boolean,
      ySpan: SourceSpan,
    ): void => {
      const yst = this.site(ySpan);
      if (s.itemPattern !== null) {
        const elemCell = `$fe${this.tmpN++}`;
        const initVal = isConsuming
          ? val0Code
          : val0IsPlace
            ? `rt.use(${val0Code}, ${yst})`
            : val0Code;
        this.emit(`const ${elemCell} = rt.decl("<for iter elem>", ${initVal}, ${isConsuming ? "true" : "false"}, ${yst});`);
        const elemLoc = this.tmp(`rt.place(${elemCell}, ${yst})`);
        const mm = this.tmp(`rt.match(${elemLoc}, ${this.pat(s.itemPattern)}, ${yst})`);
        this.emit(`if (${mm} === null) throw new J.TypeConfusion("jrt：for 元组模式不匹配 @" + ${yst});`);
        this.declareMatches(mm, s.itemPattern, yst, isConsuming ? "forceOwn" : "all", s.itemTy ?? null);
        if (isConsuming) {
          this.emit(`rt.consumeMatchHost(${elemLoc}, ${yst});`);
          this.emit(`J.compUnlinkIfMoved(rt, ${elemLoc}, ${yst});`);
        }
      } else if (isBinary && s.second !== null && s.item !== null && val1Code !== null) {
        const kJs = this.bind(s.item);
        const kTy = s.itemType ?? s.itemTy ?? null;
        if (kTy !== null) this.declTypes.set(kJs, kTy);
        const kSlot = this.slotTyCode(kTy);
        const kPlace = val0IsPlace ? val0Code : `rt.tmp(${val0Code}, ${yst})`;
        this.emit(`const ${kJs} = rt.bindPayload(${JSON.stringify(s.item)}, ${kPlace}, false, ${yst}${kSlot !== null ? `, ${kSlot}` : ""});`);

        const vJs = this.bind(s.second);
        const vTy = s.secondType ?? s.secondTy ?? null;
        if (vTy !== null) this.declTypes.set(vJs, vTy);
        const vSlot = this.slotTyCode(vTy);
        const vPlace = val1IsPlace ? val1Code : `rt.tmp(${val1Code}, ${yst})`;
        this.emit(`const ${vJs} = rt.bindPayload(${JSON.stringify(s.second)}, ${vPlace}, false, ${yst}${vSlot !== null ? `, ${vSlot}` : ""});`);
      } else if (s.item !== null) {
        const ex = this.bind(s.item);
        const exTy = s.itemType ?? s.itemTy ?? null;
        if (exTy !== null) this.declTypes.set(ex, exTy);
        const exSlot = this.slotTyCode(exTy);
        if (isConsuming) {
          const coerced = exTy !== null ? this.coerce(val0Code, exTy, ySpan) : val0Code;
          this.emit(`const ${ex} = rt.decl(${JSON.stringify(s.item)}, ${coerced}, true, ${yst}${exSlot !== null ? `, ${exSlot}` : ""});`);
        } else {
          const elemPlace = val0IsPlace ? val0Code : `rt.tmp(${val0Code}, ${yst})`;
          this.emit(`const ${ex} = rt.bindPayload(${JSON.stringify(s.item)}, ${elemPlace}, false, ${yst}${exSlot !== null ? `, ${exSlot}` : ""});`);
        }
      }
    };

    const exitLabel = `L_iter_${this.tmpN++}`;
    let hoistCtrlVar: string | null = null;
    let hoistRetVar: string | null = null;
    let hoistBodyFn: string | null = null;

    // 5. 多 yield（m >= 2）或嵌套委托：在调用方词法作用域外提唯一嵌套函数 `$ybody`（0/1/2/3+2k/4+2k 控制码协议）
    if (useHoist) {
      hoistCtrlVar = `$yc${this.tmpN++}`;
      hoistRetVar = `$yr${this.tmpN++}`;
      hoistBodyFn = `$yb${this.tmpN++}`;
      this.emit(`let ${hoistCtrlVar} = 0;`);
      this.emit(`let ${hoistRetVar} = undefined;`);
      const p0 = `$yv0_${this.tmpN}`;
      const p1 = `$yv1_${this.tmpN++}`;
      this.open(`const ${hoistBodyFn} = (${isBinary ? `${p0}, ${p1}` : p0}) =>`);
      const yEntryDepth = `$yed${this.tmpN++}`;
      const ySmark = `$ysm${this.tmpN++}`;
      this.emit(`const ${yEntryDepth} = rt.depth;`);
      this.emit(`const ${ySmark} = rt.stackMark();`);
      this.emit(`rt.enter();`);
      this.pushScope();
      emitBindYieldedItems(p0, !isConsuming, isBinary ? p1 : null, !isConsuming, s.span);
      const baseLoopIdx = this.loops.length;
      this.loops.push({ label: s.label, js: exitLabel, outer: yEntryDepth, inner: yEntryDepth, smark: ySmark });
      this.hoistedYBodyStack.push({ entryDepth: yEntryDepth, smark: ySmark, retVar: hoistRetVar, baseLoopIdx });
      try {
        this.loopBodyStmts(s.body);
      } finally {
        this.hoistedYBodyStack.pop();
        this.loops.pop();
      }
      this.popScope();
      this.emit(`rt.unwindTo(${yEntryDepth}, ${st});`);
      this.emit(`rt.stackRestore(${ySmark}, ${st});`);
      this.emit(`return 0;`);
      this.close(`;`);
    }

    // 6. 在切换至 iter fn 块作用域之前先在调用方作用域求值泛型字典实参（防泛型调用方已有 __td0 引发 JS TDZ！）
    const iterDictTmps = iterDictCodes.map((code) => {
      const t = `$itd${this.tmpN++}`;
      this.emit(`const ${t} = ${code};`);
      return t;
    });

    // 7. 切换至 iter fn 定义模块与卫生隔离作用域（同时清空 hoistedYBodyStack，防止外层外提体劫持 iter fn 自身循环的 break/continue）
    this.open(`${exitLabel}:`);
    this.file = resolved.file.span.file;
    this.curModKey = resolved.modKey;
    this.implSelf = selfTy;
    this.implTps = resolved.implDecl?.typeParams ?? [];
    this.scopes = [new Map()];
    this.loops = [];
    this.hoistedYBodyStack = [];
    if (this.fn !== null) {
      this.fn = { ...this.fn, typeParams: iterTps.map((tp) => tp.name) };
    }
    this.iterInlineDepth++;

    // 绑定泛型运行期字典（若 iter fn 或其 impl 带类型/常量形参）
    iterTps.forEach((tp, idx) => {
      this.emit(`const __td${idx} = ${iterDictTmps[idx]!};`);
      if (tp.isConst) {
        const cJs = this.bind(tp.name);
        const sc = this.scalarOf(tp.constType ?? null) ?? "isize";
        this.bindScalars.set(cJs, sc);
        this.emit(`const ${cJs} = rt.decl(${JSON.stringify(tp.name)}, rt.coerce(__td${idx}, ${JSON.stringify(sc)}, ${this.site(tp.span)}), false, ${this.site(tp.span)}, ${JSON.stringify(sc)});`);
      }
    });

    // 绑定 iter fn 接收者与只读形参
    if (recvCode !== null) {
      const selfJs = this.bind("self");
      if (selfTy !== null) this.declTypes.set(selfJs, selfTy);
      this.emit(`const ${selfJs} = rt.decl("self", ${recvCode}, ${isConsuming ? "true" : "false"}, ${st});`);
    }
    nonSelfParams.forEach((p, idx) => {
      const pJs = this.bind(p.name);
      if (p.type !== null) this.declTypes.set(pJs, p.type);
      const pScalar = this.scalarOf(p.type);
      if (pScalar !== null) this.bindScalars.set(pJs, pScalar);
      const pSlot = this.slotTyCode(p.type);
      this.emit(`const ${pJs} = rt.decl(${JSON.stringify(p.name)}, ${argCodes[idx] ?? "undefined"}, false, ${this.site(p.span)}${pSlot !== null ? `, ${pSlot}` : ""});`);
    });

    // 构造 YieldStmt 回调
    const hoistedDepthAtEnter = this.hoistedYBodyStack.length;
    const expandCtx: IterExpandCtx = {
      exitLabel,
      rootDepth,
      hoistedDepthAtEnter,
      hoistCtrlVar,
      inIterBody: true,
      onYield: (y) => {
        const yst = this.site(y.span);
        // 先在 iter fn 作用域内求值被产出表达式
        let v0Code: string;
        let v0IsPlace = false;
        let v1Code: string | null = null;
        let v1IsPlace = false;
        if (isBinary && y.value.kind === "TupleExpr" && y.value.items.length === 2) {
          const r0 = this.gp(y.value.items[0]!);
          const r1 = this.gp(y.value.items[1]!);
          v0Code = r0.isPlace ? r0.code : this.tmp(`rt.tmp(${r0.code}, ${yst})`);
          v0IsPlace = true;
          v1Code = r1.isPlace ? r1.code : this.tmp(`rt.tmp(${r1.code}, ${yst})`);
          v1IsPlace = true;
        } else if (isConsuming) {
          v0Code = this.gv(y.value);
          v0IsPlace = false;
        } else {
          const r0 = this.gp(y.value);
          v0Code = r0.isPlace ? r0.code : this.tmp(`rt.tmp(${r0.code}, ${yst})`);
          v0IsPlace = true;
        }

        if (useHoist) {
          this.emit(`${hoistCtrlVar} = ${hoistBodyFn}(${isBinary ? `${v0Code}, ${v1Code}` : v0Code});`);
          this.open(`if (${hoistCtrlVar} !== 0)`);
          if (this.hoistedYBodyStack.length > hoistedDepthAtEnter) {
            const innerH = this.hoistedYBodyStack[this.hoistedYBodyStack.length - 1]!;
            this.emit(`rt.unwindTo(${innerH.entryDepth}, ${yst});`);
            this.emit(`rt.stackRestore(${innerH.smark}, ${yst});`);
            this.emit(`return 1;`);
          } else {
            this.emit(`rt.unwindTo(${rootDepth}, ${yst});`);
            this.emit(`break ${exitLabel};`);
          }
          this.close();
          return;
        }

        // m = 1 单 yield 直联：切回调用方词法作用域、模块、循环栈与外提栈，直接发射调用方循环体
        const iterFileSave = this.file;
        const iterModSave = this.curModKey;
        const iterSelfSave = this.implSelf;
        const iterTpsSave = this.implTps;
        const iterFnSave = this.fn;
        const iterScopesSave = this.scopes;
        const iterLoopsSave = this.loops;
        const iterHoistSave = this.hoistedYBodyStack;

        this.file = callerFile;
        this.curModKey = callerModKey;
        this.implSelf = callerImplSelf;
        this.implTps = callerImplTps;
        this.fn = callerFn;
        this.scopes = callerScopes;
        this.loops = callerLoops;
        this.hoistedYBodyStack = callerHoistStack;
        expandCtx.inIterBody = false;
        const iterStackSave = this.iterExpandStack.splice(callerIterStackLen);

        try {
          const contLabel = `L_ic_${this.tmpN++}`;
          const iterContDepth = `$icd${this.tmpN++}`;
          const iterBodySmark = `$ibs${this.tmpN++}`;
          this.emit(`const ${iterContDepth} = rt.depth;`);
          this.emit(`const ${iterBodySmark} = rt.stackMark();`);
          this.emit(`rt.enter();`);
          this.pushScope();
          emitBindYieldedItems(v0Code, v0IsPlace, v1Code, v1IsPlace, y.span);
          this.open(`${contLabel}:`);
          this.loops.push({
            label: s.label,
            js: exitLabel,
            outer: rootDepth,
            inner: iterContDepth,
            smark: iterBodySmark,
            contLabel,
          });
          try {
            this.loopBodyStmts(s.body);
          } finally {
            this.loops.pop();
          }
          this.close();
          this.popScope();
          this.emit(`rt.unwindTo(${iterContDepth}, ${yst});`);
          this.emit(`rt.stackRestore(${iterBodySmark}, ${yst});`);
        } finally {
          this.iterExpandStack.push(...iterStackSave);
          expandCtx.inIterBody = true;
          this.file = iterFileSave;
          this.curModKey = iterModSave;
          this.implSelf = iterSelfSave;
          this.implTps = iterTpsSave;
          this.fn = iterFnSave;
          this.scopes = iterScopesSave;
          this.loops = iterLoopsSave;
          this.hoistedYBodyStack = iterHoistSave;
        }
      },
    };

    this.iterExpandStack.push(expandCtx);
    try {
      this.block(iterBody, null);
    } finally {
      this.iterExpandStack.pop();
      this.iterInlineDepth--;
      this.file = callerFile;
      this.curModKey = callerModKey;
      this.implSelf = callerImplSelf;
      this.implTps = callerImplTps;
      this.fn = callerFn;
      this.scopes = callerScopes;
      this.loops = callerLoops;
      this.hoistedYBodyStack = callerHoistStack;
    }

    this.close(); // close exitLabel block

    // 7. 退出 Scope_iter_root（先析构 iter fn 局部，再析构 own self / 释放 gc KB_Read 守卫）
    this.emit(`rt.unwindTo(${rootPreDepth}, ${st});`);
    this.emit(`rt.stackRestore(${smark}, ${st});`);

    // 若外层 iter fn 处于提升模式且本内层循环体已转发其控制码为非零，立即退出外层 iter fn
    if (callerIterActive !== undefined && callerIterActive.hoistCtrlVar !== null) {
      this.open(`if (${callerIterActive.hoistCtrlVar} !== 0)`);
      if (this.hoistedYBodyStack.length > callerIterActive.hoistedDepthAtEnter) {
        const innerH = this.hoistedYBodyStack[this.hoistedYBodyStack.length - 1]!;
        this.emit(`rt.unwindTo(${innerH.entryDepth}, ${st});`);
        this.emit(`rt.stackRestore(${innerH.smark}, ${st});`);
        this.emit(`return 1;`);
      } else {
        this.emit(`rt.unwindTo(${callerIterActive.rootDepth}, ${st});`);
        this.emit(`break ${callerIterActive.exitLabel};`);
      }
      this.close();
    }

    // 8. 多 yield（m >= 2）返回控制码分派（与 C99 0/1/2/3+2k/4+2k 及嵌套翻译完全同构）
    if (useHoist && hoistCtrlVar !== null && hoistRetVar !== null) {
      const outerHoist = this.hoistedYBodyStack[this.hoistedYBodyStack.length - 1];
      if (outerHoist !== undefined) {
        this.open(`if (${hoistCtrlVar} === 2)`);
        this.emit(`${outerHoist.retVar} = ${hoistRetVar};`);
        this.emit(`rt.unwindTo(${outerHoist.entryDepth}, ${st});`);
        this.emit(`return 2;`);
        this.close();
        this.open(`if (${hoistCtrlVar} === 3)`);
        this.emit(`rt.unwindTo(${outerHoist.entryDepth}, ${st});`);
        this.emit(`rt.stackRestore(${outerHoist.smark}, ${st});`);
        this.emit(`return 1;`);
        this.close();
        this.open(`if (${hoistCtrlVar} === 4)`);
        this.emit(`rt.unwindTo(${outerHoist.entryDepth}, ${st});`);
        this.emit(`rt.stackRestore(${outerHoist.smark}, ${st});`);
        this.emit(`return 0;`);
        this.close();
        this.open(`if (${hoistCtrlVar} >= 5)`);
        this.emit(`rt.unwindTo(${outerHoist.entryDepth}, ${st});`);
        this.emit(`rt.stackRestore(${outerHoist.smark}, ${st});`);
        this.emit(`return ${hoistCtrlVar} - 2;`);
        this.close();
      } else {
        this.open(`if (${hoistCtrlVar} === 2)`);
        this.emitFnExitUnwind(st, hoistRetVar);
        this.emit(`return ${hoistRetVar};`);
        this.close();
        for (let k = 0; k < this.loops.length; k++) {
          const outerLp = this.loops[this.loops.length - 1 - k]!;
          this.open(`if (${hoistCtrlVar} === ${3 + 2 * k})`);
          this.emit(`rt.unwindTo(${outerLp.outer}, ${st});`);
          this.emit(`rt.stackRestore(${outerLp.smark}, ${st});`);
          this.emit(`break ${outerLp.js};`);
          this.close();
          this.open(`if (${hoistCtrlVar} === ${4 + 2 * k})`);
          this.emit(`rt.unwindTo(${outerLp.inner}, ${st});`);
          this.emit(`rt.stackRestore(${outerLp.smark}, ${st});`);
          if (outerLp.cont !== undefined) this.emit(outerLp.cont);
          if (outerLp.contLabel !== undefined) this.emit(`break ${outerLp.contLabel};`);
          else this.emit(`continue ${outerLp.js};`);
          this.close();
        }
      }
    }
  }

  private guardStmt(s: Extract<Stmt, { kind: "GuardStmt" }>): void {
    const st = this.site(s.span);
    const c = s.cond;
    if (c.kind === "IsTestExpr") {
      const gMark = this.emitExclMark();
      const anchored = this.anchorGcTargetForMatch(c.target, st);
      const p = anchored.place;
      const mm = this.tmp(`rt.match(${p}, ${this.pat(c.pattern)}, ${st})`);
      this.open(`if (${mm} === null)`);
      this.emitReleaseExclFrom(gMark);
      this.divergingBlock(s.elseBlock);
      this.close();
      this.emitGcPatGuardIfBorrowed(anchored.goVar, mm, c.pattern, st, "all", c);
      const boundCells = this.declareMatches(mm, c.pattern, st, "all", this.tyOf(c.target));
      if (this.hasOwnBinding(c.pattern)) {
        this.emit(`rt.consumeMatchHost(${p}, ${st});`);
        this.emit(`J.compUnlinkIfMoved(rt, ${p}, ${st});`);
      }
      this.emitReleaseExclFrom(gMark, boundCells);
      return;
    }
    if (c.kind === "BinaryExpr" && c.op === "&&") {
      this.seqCond(c, () => this.divergingBlock(s.elseBlock), st);
      return;
    }
    const narrowGuard = this.lookupGuardSites(c, "nullable_narrow")[0];
    if (narrowGuard !== undefined && narrowGuard.peeled !== undefined && narrowGuard.narrowNegated !== true) {
      const nMark = this.emitExclMark();
      const goVar = this.tmp(`rt.gcRefVal(${this.gplace(narrowGuard.peeled.gcExpr)}, ${st})`);
      const targetVal = this.emitGcSuffixFromObj(goVar, narrowGuard.peeled.suffix, st).code;
      const isNull = `$c${this.tmpN++}`;
      this.emit(`const ${isNull} = (rt.val(${targetVal}, ${st}) === null);`);
      this.emitReleaseExclFrom(nMark);
      this.open(`if (${isNull})`);
      this.divergingBlock(s.elseBlock);
      this.close();
      const ngCell = `$ng${this.tmpN++}`;
      this.emit(`const ${ngCell} = rt.decl("<gc narrow guard>", rt.gcEnterGuard(${goVar}, "Read", ${st}), true, ${st});`);
      this.emitBindKaGuard(c, ngCell, true, st);
      return;
    }
    const cm = this.emitExclMark();
    const t = this.gp(c).code;
    const cv = `$cv${this.tmpN++}`;
    this.emit(`const ${cv} = rt.truth(${t}, ${st});`);
    this.emitReleaseExclFrom(cm);
    this.open(`if (!${cv})`);
    this.divergingBlock(s.elseBlock);
    this.close();
  }

  /** guard 的 else 块必须发散（静态规则 E0338）；被检查器接受的程序到不了此兜底，落到即 ill-typed */
  private divergingBlock(b: Block): void {
    this.block(b, null);
    this.emit(`throw new J.TypeConfusion("jrt：guard 的 else 块没有发散 @" + ${this.site(b.span)});`);
  }

  /** 模式命中后按名字在当前作用域声明绑定（core/02 §4.1） */
  /**
   * `all`：按模式声明全部绑定（own 绑定当场移出）；`borrowAll`：全部按借用声明（own 绑定也只是指向载荷位置的借用）；
   * `ownOnly`：只对 own 绑定补做移出（台账 D156 / D158）；`forceOwn`：全部叶绑定按消费移出（for own 元组模式）
   */
  private declareMatches(
    mm: string,
    p: Pattern,
    st: string,
    mode: "all" | "borrowAll" | "ownOnly" | "forceOwn" = "all",
    hostTy: TypeExpr | null = null,
    ownerStmt?: object,
  ): string[] {
    const names = this.patNames(p, hostTy);
    const cells: string[] = [];
    names.forEach((n, i) => {
      if (mode === "ownOnly" && !n.own) return;
      const js = this.bind(n.name);
      cells.push(js);
      if (n.ty !== null) this.declTypes.set(js, n.ty);
      const consume = mode === "forceOwn" ? true : mode === "borrowAll" ? false : n.own;
      const nSlot = this.slotTyCode(n.ty);
      this.emit(`const ${js} = rt.bindPayload(${JSON.stringify(n.name)}, ${mm}[${i}].place, ${consume}, ${st}${nSlot !== null ? `, ${nSlot}` : ""});`);
      const rootRef =
        this.fn?.localSlotsByNode.get(n.node)?.get(n.name) ??
        (ownerStmt !== undefined ? (this.fn?.localSlotsByNode.get(ownerStmt)?.get(n.name) ?? null) : null);
      if (rootRef !== null) {
        this.registerBindSlot(n.name, rootRef);
        this.emitBindCellRoot(js, rootRef, st);
      }
    });
    return cells;
  }

  private hasOwnBinding(p: Pattern): boolean {
    return this.patNames(p).some((n) => n.own);
  }

  /** `a && b && c` 摊平成合取项列表（只摊 `&&`） */
  private conjuncts(c: Expr): Expr[] {
    return c.kind === "BinaryExpr" && c.op === "&&" ? [...this.conjuncts(c.left), ...this.conjuncts(c.right)] : [c];
  }

  /**
   * 顺序求值 `&&` 链条件，任一项为假就走 `fail`（guard 的发散 else、while 的退出）；命中的 `is` 绑定留在当前作用域。
   * 后面还有合取项时，前面 `is` 的 own 绑定先按借用声明，整条为真之后才移出（台账 D158）
   */
  private seqCond(c: Expr, fail: () => void, st: string, perIsTempScope = false): void {
    const parts = this.conjuncts(c);
    const pend: { mm: string; pat: Pattern; place: string; hostTy: TypeExpr | null; exclMark?: string; boundCells?: readonly string[] }[] = [];
    parts.forEach((q, i) => {
      if (q.kind === "IsTestExpr") {
        const qst = this.site(q.span);
        const hasBinds = this.isTestHasBinding(q);
        if (perIsTempScope && !hasBinds) {
          // 无绑定 is（如 some(_)/null）：条件临时立即在合取项末尾释放（core/02 §3.4 第 9 条）
          const qm = `$qm${this.tmpN++}`;
          this.emit(`const ${qm} = rt.tmark();`);
          const anchored = this.anchorGcTargetForMatch(q.target, qst);
          const p = anchored.place;
          const mm = this.tmp(`rt.match(${p}, ${this.pat(q.pattern)}, ${qst})`);
          this.emit(`rt.tend(${qm}, ${qst});`);
          this.open(`if (${mm} === null)`);
          fail();
          this.close();
          return;
        }
        if (perIsTempScope) this.emit(`rt.enter();`);
        const qMark = perIsTempScope ? this.emitExclMark() : undefined;
        const anchored = this.anchorGcTargetForMatch(q.target, qst);
        const p = anchored.place;
        const mm = this.tmp(`rt.match(${p}, ${this.pat(q.pattern)}, ${qst})`);
        this.open(`if (${mm} === null)`);
        if (qMark !== undefined) this.emitReleaseExclFrom(qMark);
        fail();
        this.close();
        if (perIsTempScope) this.emit(`rt.enter();`);
        const hasOwn = this.hasOwnBinding(q.pattern);
        const defer = i < parts.length - 1 && hasOwn;
        const hty = this.tyOf(q.target);
        this.emitGcPatGuardIfBorrowed(anchored.goVar, mm, q.pattern, qst, defer ? "borrowAll" : "all", q);
        const boundCells = this.declareMatches(mm, q.pattern, st, defer ? "borrowAll" : "all", hty);
        if (defer) pend.push({ mm, pat: q.pattern, place: p, hostTy: hty, exclMark: qMark, boundCells });
        else {
          if (hasOwn) {
            this.emit(`rt.consumeMatchHost(${p}, ${st});`);
            this.emit(`J.compUnlinkIfMoved(rt, ${p}, ${st});`);
          }
          if (qMark !== undefined) this.emitReleaseExclFrom(qMark, boundCells);
        }
      } else {
        const narrowGuard = this.lookupGuardSites(q, "nullable_narrow")[0];
        if (narrowGuard !== undefined && narrowGuard.peeled !== undefined && narrowGuard.narrowNegated !== true) {
          const qst = this.site(q.span);
          const qm = perIsTempScope ? `$qm${this.tmpN++}` : null;
          if (qm !== null) this.emit(`const ${qm} = rt.tmark();`);
          const goVar = this.tmp(`rt.gcRefVal(${this.gplace(narrowGuard.peeled.gcExpr)}, ${qst})`);
          const targetVal = this.emitGcSuffixFromObj(goVar, narrowGuard.peeled.suffix, qst).code;
          const isNull = `$c${this.tmpN++}`;
          this.emit(`const ${isNull} = (rt.val(${targetVal}, ${qst}) === null);`);
          if (qm !== null) this.emit(`rt.tend(${qm}, ${qst});`);
          this.open(`if (${isNull})`);
          fail();
          this.close();
          if (perIsTempScope) this.emit(`rt.enter();`);
          const ngCell = `$ng${this.tmpN++}`;
          this.emit(`const ${ngCell} = rt.decl("<gc narrow guard>", rt.gcEnterGuard(${goVar}, "Read", ${qst}), true, ${qst});`);
          this.emitBindKaGuard(q, ngCell, true, qst);
        } else {
          const qst = this.site(q.span);
          const qm = perIsTempScope ? `$qm${this.tmpN++}` : null;
          if (qm !== null) this.emit(`const ${qm} = rt.tmark();`);
          const t = this.gp(q).code;
          const ok = `$c${this.tmpN++}`;
          this.emit(`const ${ok} = rt.truth(${t}, ${qst});`);
          if (qm !== null) this.emit(`rt.tend(${qm}, ${qst});`);
          this.open(`if (!${ok})`);
          fail();
          this.close();
        }
      }
    });
    for (const q of pend) {
      const ownCells = this.declareMatches(q.mm, q.pat, st, "ownOnly", q.hostTy);
      this.emit(`rt.consumeMatchHost(${q.place}, ${st});`);
      this.emit(`J.compUnlinkIfMoved(rt, ${q.place}, ${st});`);
      if (q.exclMark !== undefined) this.emitReleaseExclFrom(q.exclMark, [...(q.boundCells ?? []), ...ownCells]);
    }
  }

  private patNames(p: Pattern, hostTy: TypeExpr | null = null, inheritOwn = false): { name: string; own: boolean; ty: TypeExpr | null; node: object }[] {
    const rty = this.resolveType(hostTy);
    switch (p.kind) {
      case "PatternBinding":
        return [{ name: p.name, own: p.mode === "own" || inheritOwn, ty: rty, node: p }];
      case "PatternSome":
        return this.patNames(p.inner, rty !== null && rty.kind === "TypeNullable" ? rty.inner : null);
      case "PatternOk":
        return this.patNames(p.inner, rty !== null && rty.kind === "TypeResult" ? rty.ok : null);
      case "PatternErr":
        return this.patNames(p.inner, null);
      case "PatternTuple": {
        const out: { name: string; own: boolean; ty: TypeExpr | null; node: object }[] = [];
        p.items.forEach((it, i) => {
          const itemTy = rty !== null && rty.kind === "TypeTuple" ? (rty.items[i] ?? null) : null;
          out.push(...this.patNames(it, itemTy));
        });
        return out;
      }
      case "PatternVariant": {
        const out: { name: string; own: boolean; ty: TypeExpr | null; node: object }[] = [];
        const structRecName = this.resolveStructRecordPatName(p);
        if (structRecName !== null) {
          const stTy: TypeExpr = rty ?? p.type;
          for (const f of p.record ?? []) {
            const ft = this.memberTy(stTy, f.name);
            if (f.pattern === null) out.push({ name: f.name, own: f.mode === "own", ty: ft, node: f });
            else out.push(...this.patNames(f.pattern, ft, f.mode === "own"));
          }
          return out;
        }
        const pv = variantPathOf(p.type);
        const vName = pv.member;
        const ownerName =
          pv.owner !== null
            ? this.resolveOwnerName(pv.owner)
            : rty !== null && rty.kind === "TypeName"
              ? this.resolveOwnerName(nomName(rty))
              : this.ownerOfVariant(vName);
        const vInfo = ownerName !== null ? this.variants.get(`${ownerName}.${vName}`) : undefined;
        const enumDecl = ownerName !== null ? this.enums.get(ownerName) : undefined;
        const enumArgs = rty !== null && rty.kind === "TypeName" ? (rty.segArgs[rty.segArgs.length - 1] ?? []) : [];
        const sub = (t: TypeExpr | null): TypeExpr | null =>
          enumDecl !== undefined && enumDecl.kind === "EnumDecl"
            ? this.substTypeParams(t, enumDecl.typeParams, enumArgs)
            : t;
        (p.tuple ?? []).forEach((t, i) => {
          let pt = sub(vInfo?.tupleTypes?.[i] ?? null);
          if (pt === null && vInfo === undefined && rty !== null && isStrongGc(rty) && rty.inner.kind === "TypeDyn") {
            // next/01 §2.3：gc dyn 向下转型 Concrete(b) 绑定的类型为 gc Concrete
            pt = { kind: "TypeRef", ctor: "gc", params: [], inner: p.type, span: p.span } as unknown as TypeExpr;
          }
          out.push(...this.patNames(t, pt));
        });
        for (const f of p.record ?? []) {
          const ft =
            sub(vInfo?.recordTypes?.find((x) => x.name === f.name)?.type ?? null) ??
            (rty !== null ? this.memberTy(rty, f.name) : null);
          if (f.pattern === null) out.push({ name: f.name, own: f.mode === "own", ty: ft, node: f });
          else out.push(...this.patNames(f.pattern, ft, f.mode === "own"));
        }
        return out;
      }
      default:
        return [];
    }
  }

  /** 唯一判定 PatternVariant 是否为结构体记录模式（优先于枚举变体扫描，防同名变体抢占；关闭 D79/D138） */
  private resolveStructRecordPatName(p: Extract<Pattern, { kind: "PatternVariant" }>): string | null {
    if (p.record === null) return null;
    if (p.type.declSegs !== undefined && p.type.declSegs < p.type.path.length) return null;
    const stName = this.resolveOwnerName(nomName(p.type));
    return this.structs.has(stName) ? stName : null;
  }

  /** 模式描述（jrt.Pat） */
  private pat(p: Pattern, inheritOwn = false): string {
    switch (p.kind) {
      case "PatternWildcard":
        return `{ k: "_" }`;
      case "PatternBinding":
        return `{ k: "bind", name: ${JSON.stringify(p.name)}, own: ${p.mode === "own" || inheritOwn} }`;
      case "PatternLiteral":
        if (p.litKind === "null") return `{ k: "null" }`;
        return `{ k: "lit", v: ${this.literal(p.litKind, p.value, p.ty)} }`;
      case "PatternSome":
        return `{ k: "some", p: ${this.pat(p.inner)} }`;
      case "PatternOk":
        return `{ k: "ok", p: ${this.pat(p.inner)} }`;
      case "PatternErr":
        return `{ k: "err", p: ${this.pat(p.inner)} }`;
      case "PatternTuple":
        return `{ k: "tuple", ps: [${p.items.map((it) => this.pat(it)).join(", ")}] }`;
      case "PatternVariant": {
        // 结构体记录模式优先识别（D79 / D138 / 设计卡 FC-11）：防止同名枚举变体经 ownerOfVariant 抢占
        const structRecName = this.resolveStructRecordPatName(p);
        if (structRecName !== null) {
          const fields = p.record!.map((f) => {
            const fp =
              f.pattern === null
                ? `{ k: "bind", name: ${JSON.stringify(f.name)}, own: ${f.mode === "own"} }`
                : this.pat(f.pattern, f.mode === "own");
            return `{ name: ${JSON.stringify(f.name)}, p: ${fp} }`;
          });
          return `{ k: "record", t: ${JSON.stringify(structRecName)}, fields: [${fields.join(", ")}] }`;
        }
        const pv = variantPathOf(p.type);
        const vname = pv.member;
        const owner = pv.owner !== null ? this.resolveOwnerName(pv.owner) : this.ownerOfVariant(vname);
        const info = owner !== null ? this.variants.get(`${owner}.${vname}`) : undefined;
        // 兜底：未入 this.structs 的记录模式（保持与既有行为一致）
        if (info === undefined && p.record !== null) {
          const stName = this.resolveOwnerName(nomName(p.type));
          const fields = p.record.map((f) => {
            const fp =
              f.pattern === null
                ? `{ k: "bind", name: ${JSON.stringify(f.name)}, own: ${f.mode === "own"} }`
                : this.pat(f.pattern, f.mode === "own");
            return `{ name: ${JSON.stringify(f.name)}, p: ${fp} }`;
          });
          return `{ k: "record", t: ${JSON.stringify(stName)}, fields: [${fields.join(", ")}] }`;
        }
        const ps: string[] = [];
        const idx: number[] = [];
        (p.tuple ?? []).forEach((t, i) => {
          ps.push(this.pat(t));
          idx.push(i);
        });
        for (const f of p.record ?? []) {
          const at = info?.record?.indexOf(f.name) ?? -1;
          if (at < 0) throw new Unsupported(`变体 ${vname} 没有字段 ${f.name}`, f.span);
          ps.push(f.pattern === null ? `{ k: "bind", name: ${JSON.stringify(f.name)}, own: ${f.mode === "own"} }` : this.pat(f.pattern, f.mode === "own"));
          idx.push(at);
        }
        return `{ k: "variant", t: ${JSON.stringify(owner)}, v: ${JSON.stringify(vname)}, ps: [${ps.join(", ")}], idx: ${JSON.stringify(idx)} }`;
      }
    }
  }

  private ownerOfVariant(v: string): string | null {
    for (const info of this.variants.values()) if (info.name === v) return info.owner;
    return null;
  }

  // ---- 条件与分支 ------------------------------------------------------------

  /** 条件跳转：is 模式的绑定只在命中分支可见；&& / || 展开为嵌套分支 */
  private cond(c: Expr, then: () => void, els: (() => void) | null): void {
    // 台账 D158：`&&` 链里前面 `is` 的 own 绑定先按借用声明（右侧只读可见），整条为真之后才移出
    this.condP(c, (pend) => {
      const st = this.site(c.span);
      for (const q of pend) {
        const ownCells = this.declareMatches(q.mm, q.pat, st, "ownOnly", q.hostTy);
        this.emit(`rt.consumeMatchHost(${q.place}, ${st});`);
        this.emit(`J.compUnlinkIfMoved(rt, ${q.place}, ${st});`);
        this.emitReleaseExclFrom(q.exclMark, [...q.boundCells, ...ownCells]);
      }
      then();
    }, els, [], false);
  }

  private condP(
    c: Expr,
    then: (pend: { mm: string; pat: Pattern; place: string; hostTy: TypeExpr | null; exclMark: string; boundCells: readonly string[] }[]) => void,
    els: (() => void) | null,
    pend: { mm: string; pat: Pattern; place: string; hostTy: TypeExpr | null; exclMark: string; boundCells: readonly string[] }[],
    deferOwn: boolean,
  ): void {
    const st = this.site(c.span);
    if (c.kind === "BinaryExpr" && c.op === "&&") {
      if (els !== null) {
        // S2.5（设计卡 FC-8 / FC-9）：左侧产生模式借用或窄化守卫而右侧为假时，须先退出左侧作用域释放守卫，再执行 else
        const hit = `$hit${this.tmpN++}`;
        this.emit(`let ${hit} = false;`);
        this.condP(
          c.left,
          (p1) =>
            this.condP(
              c.right,
              (p2) => {
                this.emit(`${hit} = true;`);
                then(p2);
              },
              null,
              p1,
              deferOwn,
            ),
          null,
          pend,
          true,
        );
        this.open(`if (!${hit})`);
        els();
        this.close();
        return;
      }
      return this.condP(c.left, (p1) => this.condP(c.right, then, null, p1, deferOwn), null, pend, true);
    }
    if (c.kind === "BinaryExpr" && c.op === "||") {
      return this.condP(c.left, then, () => this.condP(c.right, then, els, pend, deferOwn), pend, deferOwn);
    }
    if (c.kind === "IsTestExpr") {
      const isMark = this.emitExclMark();
      const anchored = this.anchorGcTargetForMatch(c.target, st);
      const p = anchored.place;
      const mm = this.tmp(`rt.match(${p}, ${this.pat(c.pattern)}, ${st})`);
      this.open(`if (${mm} !== null)`);
      this.emit(`rt.enter();`);
      this.pushScope();
      const hasOwn = this.hasOwnBinding(c.pattern);
      const defer = deferOwn && hasOwn;
      const hty = this.tyOf(c.target);
      this.emitGcPatGuardIfBorrowed(anchored.goVar, mm, c.pattern, st, defer ? "borrowAll" : "all", c);
      const boundCells = this.declareMatches(mm, c.pattern, st, defer ? "borrowAll" : "all", hty);
      if (!defer && hasOwn) {
        this.emit(`rt.consumeMatchHost(${p}, ${st});`);
        this.emit(`J.compUnlinkIfMoved(rt, ${p}, ${st});`);
      }
      if (!defer) {
        this.emitReleaseExclFrom(isMark, boundCells);
      }
      then(defer ? [...pend, { mm, pat: c.pattern, place: p, hostTy: hty, exclMark: isMark, boundCells }] : pend);
      this.popScope();
      this.emit(`rt.exit(${st});`);
      this.close(" else {");
      this.indent++;
      this.emitReleaseExclFrom(isMark);
      if (els !== null) els();
      this.close();
      return;
    }
    const narrowGuard = this.lookupGuardSites(c, "nullable_narrow")[0];
    if (narrowGuard !== undefined && narrowGuard.peeled !== undefined) {
      const nMark = this.emitExclMark();
      const goVar = this.tmp(`rt.gcRefVal(${this.gplace(narrowGuard.peeled.gcExpr)}, ${st})`);
      const targetVal = this.emitGcSuffixFromObj(goVar, narrowGuard.peeled.suffix, st).code;
      if (narrowGuard.narrowNegated !== true) {
        const hit = `$c${this.tmpN++}`;
        this.emit(`const ${hit} = (rt.val(${targetVal}, ${st}) !== null);`);
        this.emitReleaseExclFrom(nMark);
        this.open(`if (${hit})`);
        this.emit(`rt.enter();`);
        this.pushScope();
        const ngCell = `$ng${this.tmpN++}`;
        this.emit(`const ${ngCell} = rt.decl("<gc narrow guard>", rt.gcEnterGuard(${goVar}, "Read", ${st}), true, ${st});`);
        this.emitBindKaGuard(c, ngCell, true, st);
        then(pend);
        this.popScope();
        this.emit(`rt.exit(${st});`);
        this.close(els === null ? "" : " else {");
        if (els !== null) {
          this.indent++;
          els();
          this.close();
        }
      } else {
        const hit = `$c${this.tmpN++}`;
        this.emit(`const ${hit} = (rt.val(${targetVal}, ${st}) === null);`);
        this.emitReleaseExclFrom(nMark);
        this.open(`if (${hit})`);
        then(pend);
        this.close(els === null ? "" : " else {");
        if (els !== null) {
          this.indent++;
          this.emit(`rt.enter();`);
          this.pushScope();
          const ngCell = `$ng${this.tmpN++}`;
          this.emit(`const ${ngCell} = rt.decl("<gc narrow guard>", rt.gcEnterGuard(${goVar}, "Read", ${st}), true, ${st});`);
          this.emitBindKaGuard(c, ngCell, true, st);
          els();
          this.popScope();
          this.emit(`rt.exit(${st});`);
          this.close();
        }
      }
      return;
    }
    const cm = this.emitExclMark();
    const t = this.gp(c).code;
    const cv = `$cv${this.tmpN++}`;
    this.emit(`const ${cv} = rt.truth(${t}, ${st});`);
    this.emitReleaseExclFrom(cm);
    this.open(`if (${cv})`);
    then(pend);
    this.close(els === null ? "" : " else {");
    if (els !== null) {
      this.indent++;
      els();
      this.close();
    }
  }

  /** `--unchecked` 未运行检查器且外层无 want 时，从已声明的容器臂（如 `if c { t } else { (300, 2) }` 的 `t: (u8, u8)`）读出容器期望类型 */
  private shellContainerWant(e: Expr): TypeExpr | null {
    const sh = genShellOf(e);
    if (sh === null) return null;
    for (const a of sh.arms) {
      const v = armValue(a);
      if (v === null) continue;
      const t = v.kind === "IdentExpr" && v.declKey === undefined ? (this.declTypes.get(this.lookup(v.name) ?? "") ?? null) : this.tyOf(v);
      const r = this.resolveType(t);
      if (r !== null && (r.kind === "TypeTuple" || r.kind === "TypeArray")) return r;
    }
    return null;
  }

  private ifExpr(e: Extract<Expr, { kind: "IfExpr" }>, out: string | null, want: TypeExpr | null = null): void {
    const els = e.elseBranch;
    const armWant = out === null ? null : (want ?? this.tyOf(e) ?? this.shellContainerWant(e));
    this.cond(
      e.cond,
      () => this.block(e.then, out, null, armWant),
      els === null ? null : () => (els.kind === "IfExpr" ? this.ifExpr(els, out, armWant) : this.block(els, out, null, armWant)),
    );
  }

  /** S3-Spin-2（R03 §3.2 槽 10 / 设计卡 FC-7）：生成泛型 `@spin if` 谓词条件的 JS 布尔表达式（按位查 `__td<idx>.pred_mask`） */
  private spinPredCondJs(cond: Expr, st: string): string | null {
    switch (cond.kind) {
      case "LiteralExpr":
        return cond.litKind === "bool" ? (cond.value === "true" ? "true" : "false") : null;
      case "UnaryExpr": {
        if (cond.op !== "!") return null;
        const inner = this.spinPredCondJs(cond.operand, st);
        return inner === null ? null : `(!(${inner}))`;
      }
      case "BinaryExpr": {
        if (cond.op !== "&&" && cond.op !== "||") return null;
        const l = this.spinPredCondJs(cond.left, st);
        const r = this.spinPredCondJs(cond.right, st);
        return l === null || r === null ? null : `((${l}) ${cond.op} (${r}))`;
      }
      case "IsTestExpr": {
        if (cond.target.kind !== "IdentExpr") return null;
        const predName = spinPredNameOfPattern(cond.pattern);
        if (predName === null) return null;
        const bit = SPIN_GENERIC_PREDICATE_BIT.get(predName);
        if (bit === undefined) return null;
        const tpIdx = this.fn?.typeParams.indexOf(cond.target.name) ?? -1;
        if (tpIdx < 0) return null;
        return `((rt.tdPredMask(__td${tpIdx}, ${st}) & ${1 << bit}) !== 0)`;
      }
      default:
        return null;
    }
  }

  private spinIfExpr(e: Extract<Expr, { kind: "SpinExpr" }>, out: string | null, want: TypeExpr | null = null): void {
    const st = this.site(e.span);
    const condJs = e.cond !== null ? this.spinPredCondJs(e.cond, st) : null;
    if (condJs === null) {
      this.emit(`throw new J.Unrunnable(${JSON.stringify(`无法对 @spin if 泛型谓词求值（${st}）`)});`);
      return;
    }
    const els = e.elseBranch;
    const armWant = out === null ? null : (want ?? this.tyOf(e) ?? this.shellContainerWant(e));
    this.open(`if (${condJs})`);
    this.block(e.then, out, null, armWant);
    this.close(els === null ? "" : " else {");
    if (els !== null) {
      this.indent++;
      if (els.kind === "SpinExpr") this.spinIfExpr(els, out, armWant);
      else this.block(els, out, null, armWant);
      this.close();
    }
  }

  private matchExpr(e: Extract<Expr, { kind: "MatchExpr" }>, out: string | null, want: TypeExpr | null = null): void {
    const st = this.site(e.span);
    const armWant = out === null ? null : (want ?? this.tyOf(e) ?? this.shellContainerWant(e));
    const scrutMark = this.emitExclMark();
    const anchored = this.anchorGcTargetForMatch(e.scrutinee, st);
    const p = anchored.place;
    const scrutTy = this.tyOf(e.scrutinee);
    const done = `$done${this.tmpN++}`;
    this.emit(`let ${done} = false;`);
    for (const arm of e.arms) {
      const mm = this.tmp(`${done} ? null : rt.match(${p}, ${this.pat(arm.pattern)}, ${st})`);
      this.open(`if (${mm} !== null)`);
      this.emit(`rt.enter();`);
      this.pushScope();
      // 台账 D156：带守卫的臂里 own 绑定先按借用声明（守卫只读使用），守卫为真、选中该臂之后才移出并 consumeMatchHost；
      // S2.5（设计卡 FC-8）：模式借用守卫在 arm.guard 求值前登记，若守卫为假随本臂 rt.exit 立即按 LIFO 释放
      const hasOwn = this.hasOwnBinding(arm.pattern);
      const guardedOwn = arm.guard !== null && hasOwn;
      this.emitGcPatGuardIfBorrowed(anchored.goVar, mm, arm.pattern, st, guardedOwn ? "borrowAll" : "all", arm);
      const armBoundCells = this.declareMatches(mm, arm.pattern, st, guardedOwn ? "borrowAll" : "all", scrutTy);
      if (!guardedOwn && hasOwn) {
        this.emit(`rt.consumeMatchHost(${p}, ${st});`);
        this.emit(`J.compUnlinkIfMoved(rt, ${p}, ${st});`);
      }
      const body = (extraCells: readonly string[] = []): void => {
        this.emit(`${done} = true;`);
        this.emitReleaseExclFrom(scrutMark, [...armBoundCells, ...extraCells]);
        if (arm.body.kind === "Block") this.block(arm.body, out, null, armWant);
        else if (out !== null) this.emit(`${out} = ${this.armTail(arm.body, armWant)};`);
        else this.exprStmt(arm.body);
      };
      if (arm.guard !== null) {
        this.cond(arm.guard, () => {
          let ownCells: string[] = [];
          if (guardedOwn) {
            ownCells = this.declareMatches(mm, arm.pattern, st, "ownOnly", scrutTy);
            this.emit(`rt.consumeMatchHost(${p}, ${st});`);
            this.emit(`J.compUnlinkIfMoved(rt, ${p}, ${st});`);
          }
          body(ownCells);
        }, null);
      } else body();
      this.popScope();
      const keepViewTemps = out !== null && armWant !== null && this.isViewExprType(armWant);
      this.emit(`rt.exit(${st}${keepViewTemps ? ", true" : ""});`);
      this.close();
    }
    this.emitReleaseExclFrom(scrutMark);
    this.emit(`if (!${done}) throw new J.TypeConfusion("jrt：match 无分支命中 @" + ${st});`);
  }

  // ---- 表达式 ----------------------------------------------------------------

  /** 元组 / 数组 / 容器字面量第 i 位的去向类型（dyn 元素位存借用，B3） */
  private elemWant(want: TypeExpr | null, i: number): TypeExpr | null {
    const pk = want !== null && want.kind === "TypeNullable" ? want.inner : want;
    if (pk === null) return null;
    if (pk.kind === "TypeArray" || pk.kind === "TypeSlice") return pk.elem;
    if (pk.kind === "TypeTuple") return pk.items[i] ?? null;
    if (pk.kind === "TypeName") return pk.segArgs[0]?.[0] ?? null; // Vec<T> 等一元容器元素位
    return null;
  }

  /**
   * 唯一的取值入口（设计卡 §2.7.1）：检查器在围栏内把“清单对象路径 → `borrow T`”记成 `RcheckGuard` 转换时，这里发 `rt.fenceBorrow`，
   * 结果是 guard 右值——绑定初值、实参、字段、返回值等去向都经过这一处，不按去向分别特判。根名不在编译期围栏栈里 → `Unsupported`（FC-5）
   */
  private gp(e: Expr, want: TypeExpr | null = null): { code: string; isPlace: boolean } {
    const rg = e.coerce?.find((c): c is Extract<Coercion, { kind: "RcheckGuard" }> => c.kind === "RcheckGuard");
    if (rg !== undefined) {
      const rootCell = this.lookup(rg.root);
      if (rootCell === null || !this.fenceStack.some((f) => f.has(rg.root))) {
        throw new Unsupported(`rcheck guard 的根 ${rg.root} 不在围栏清单里`, e.span);
      }
      const place = this.gpPlain(e, want);
      return { code: this.tmp(`rt.fenceBorrow(${place.code}, ${rootCell}, ${this.site(e.span)})`), isPlace: false };
    }
    return this.gpPlain(e, want);
  }

  private gpPlain(e: Expr, want: TypeExpr | null = null): { code: string; isPlace: boolean } {
    const st = this.site(e.span);
    switch (e.kind) {
      case "LiteralExpr":
        return { code: this.tmp(this.literal(e.litKind, e.value, e.ty)), isPlace: false };
      case "InterpStringExpr": {
        const effTy = this.resolveTypeFull(e.ty ?? want ?? { kind: "TypeName", path: ["String"], segArgs: [[]], span: e.span });
        const tyName = effTy.kind === "TypeName" ? nomName(effTy) : "";
        if (e.slots.length === 0) {
          const text = e.parts[0] ?? "";
          if (tyName === "String") {
            return { code: this.tmp(`rt.string(${JSON.stringify(text)}, ${st})`), isPlace: false };
          }
          return { code: this.tmp(`rt.literal(${JSON.stringify(text)})`), isPlace: false };
        }
        const isTempStr = tyName === "str";
        const slotMark = `$sm${this.tmpN++}`;
        this.emit(`const ${slotMark} = rt.tmark();`);
        // ① 第一阶段：按左到右先求值全部插值槽
        const evalSlots: { readonly sv: string; readonly sst: string; readonly scArg: string }[] = [];
        for (let i = 0; i < e.slots.length; i++) {
          const slot = e.slots[i]!;
          const sst = this.site(slot.span);
          const sc = this.scalarOf(this.tyOf(slot)) ?? this.exprScalar(slot);
          const scArg = sc === "f32" ? `, "f32"` : "";
          const sv = this.gplace(slot);
          evalSlots.push({ sv, sst, scArg });
        }
        // ② 第二阶段：构造 StringBuf 并顺序写出
        const sb = this.tmp(`rt.tmp(rt.stringBufNew(0, ${st}), ${st})`);
        const p0 = e.parts[0] ?? "";
        if (p0.length > 0) {
          this.emit(`rt.fmtUnwrapOrFault(rt.fmtWriteStr(${sb}, ${JSON.stringify(p0)}, ${st}), ${st});`);
        }
        for (let i = 0; i < evalSlots.length; i++) {
          const es = evalSlots[i]!;
          this.emit(`rt.fmtUnwrapOrFault(rt.fmtDisplay(${es.sv}, ${sb}, ${es.sst}${es.scArg}), ${es.sst});`);
          const pi = e.parts[i + 1] ?? "";
          if (pi.length > 0) {
            this.emit(`rt.fmtUnwrapOrFault(rt.fmtWriteStr(${sb}, ${JSON.stringify(pi)}, ${st}), ${st});`);
          }
        }
        const frozen = this.tmp(`rt.fmtInterpFinish(${sb}, false, ${st})`);
        this.emit(`rt.tend(${slotMark}, ${st});`);
        if (isTempStr) {
          const hold = this.tmp(`rt.tmp(${frozen}, ${st})`);
          return { code: this.tmp(`rt.asStr(rt.val(${hold}, ${st}), ${st})`), isPlace: false };
        }
        return { code: frozen, isPlace: false };
      }
      case "NullExpr":
        return { code: "null", isPlace: false };
      case "IdentExpr": {
        // D516：携带前端声明身份键 declKey 的标识符已由解析器静态绑定到模块级声明，
        // 严格按声明身份求值，杜绝跨模块契约织入后被 impl 侧同名形参/局部绑定劫持；未命中即失败关闭不回退局部
        if (e.declKey !== undefined) {
          const uk = unameOfKey(e.declKey);
          const k = this.consts.get(uk);
          if (k !== undefined) return { code: this.tmp(`rt.copy(${k.js}())`), isPlace: false };
          const f = this.fns.get(uk);
          if (f !== undefined) {
            const tps = this.effectiveTypeParams(f.decl, this.contracts.get(f.owner === null ? (f.key ?? uk) : `${f.owner}.${f.decl.name}`));
            if (tps.length > 0) {
              const lead = this.genericFnLead(f, tps, e, st);
              if (typeof lead === "string") return { code: lead, isPlace: false };
              return { code: this.tmp(`((...$a) => ${f.js}(${[...lead, "...$a"].join(", ")}))`), isPlace: false };
            }
            return { code: f.js, isPlace: false };
          }
          throw new Unsupported(`未定义的名字 ${e.name}`, e.span);
        }
        const c = this.lookup(e.name);
        if (c !== null) return { code: this.tmp(`rt.place(${c}, ${st})`), isPlace: true };
        const k = this.consts.get(e.name);
        if (k !== undefined) return { code: this.tmp(`rt.copy(${k.js}())`), isPlace: false };
        const f = this.fns.get(e.name);
        if (f !== undefined) {
          const tps = this.effectiveTypeParams(f.decl, this.contracts.get(f.owner === null ? (f.key ?? e.name) : `${f.owner}.${f.decl.name}`));
          if (tps.length > 0) {
            const lead = this.genericFnLead(f, tps, e, st);
            if (typeof lead === "string") return { code: lead, isPlace: false };
            return { code: this.tmp(`((...$a) => ${f.js}(${[...lead, "...$a"].join(", ")}))`), isPlace: false };
          }
          return { code: f.js, isPlace: false };
        }
        throw new Unsupported(`未定义的名字 ${e.name}`, e.span);
      }
      case "SelfExpr": {
        const c = this.lookup("self");
        if (c === null) throw new Unsupported("self 不在方法内", e.span);
        return { code: this.tmp(`rt.place(${c}, ${st})`), isPlace: true };
      }
      case "ResultExpr": {
        const c = this.lookup("result");
        if (c === null) throw new Unsupported("result 不在 ensures 内", e.span);
        return { code: this.tmp(`rt.place(${c}, ${st})`), isPlace: true };
      }
      case "OldExpr": {
        const js = this.fn?.olds.get(e);
        if (js === undefined) throw new Unsupported("old 不在 ensures 内", e.span);
        return { code: this.tmp(`rt.place(${js}, ${st})`), isPlace: true };
      }
      case "OwnExpr": {
        // D371 根治：与检查器共享 sema/predicates.ts 的 isViewType——视图类型上的 `own` 属 W0203 空操作，
        // 统一发 `rt.use(p, st)`（不置 moved、不调 emitClearRoot / compUnlinkIfMoved），防止运行期 [READ_MOVED]
        const innerTy = this.tyOf(e.inner);
        if (innerTy !== null && this.isViewExprType(innerTy)) {
          const p = this.gplace(e.inner);
          return { code: this.tmp(`rt.use(${p}, ${st})`), isPlace: false };
        }
        // D379 根治（core/02 §3.3 第 1 条、E0214-P2）：非 drop 钩子 self 且不跨越 gc 边（跨越 gc 边属 E0208，绕检仍须走 rt.take）
        // 的 SharedValue 投影（结构体/元组/数组/Vec/非 drop own self），检查器放行并保持宿主 Alive，统一按 retain 复制发 `rt.use(p, st)`；
        // 仅 drop 钩子内 own self.<field> 与经 gc 路径的投影保持 rt.take
        if (
          innerTy !== null &&
          this.isProjectedPlaceExpr(e.inner) &&
          this.isSharedValueExprType(innerTy) &&
          !this.placeCrossesGc(e.inner) &&
          !(this.fn?.isDropHook === true && this.rootIsSelfExpr(e.inner))
        ) {
          const p = this.gplace(e.inner);
          return { code: this.tmp(`rt.use(${p}, ${st})`), isPlace: false };
        }
        // P-28：`own *p` = 消费式拆盒（内层 TrivialCopy 时 jrt 按空操作复制）
        if (e.inner.kind === "UnaryExpr" && e.inner.op === "*") {
          return { code: this.tmp(`rt.takeDeref(${this.gplace(e.inner.operand)}, ${st})`), isPlace: false };
        }
        const p = this.gplace(e.inner);
        const took = this.tmp(`rt.take(${p}, ${st})`);
        // D377 根治：若本帧有局部槽则先清本帧槽；同时无条件对 p 底层宿主槽调 J.compUnlinkIfMoved
        // （对本地已清根的槽幂等；对只读/mut 借入形参绕检 own 时，rt.place(c) 指向外层/驱动宿主槽，须同步摘链/清零外层根）
        const bindNm = e.inner.kind === "SelfExpr" ? "self" : e.inner.kind === "IdentExpr" ? e.inner.name : null;
        const bindSlot = bindNm !== null ? this.lookupBindSlot(bindNm) : null;
        if (bindNm !== null && bindSlot !== null) {
          const cellJs = this.lookup(bindNm);
          if (cellJs !== null) this.emitClearRoot(cellJs, bindSlot, st);
        }
        this.emit(`J.compUnlinkIfMoved(rt, ${p}, ${st});`);
        return { code: took, isPlace: false };
      }
      case "UnaryExpr": {
        // P-28：前缀 `*` 是位置投影：操作数的盒内容 / guard 被借表项的位置（当值用时由 gv 的 rt.use 复制）
        if (e.op === "*") {
          const opTy = this.resolveExprArenaTy(e.operand);
          if (opTy !== null && isArenaRef(opTy)) {
            const ptrCode = this.gplace(e.operand);
            const op: ArenaOpKind = isArenaSliceOrStr(opTy, this.expandAliasFn) ? "borrow_read_slice" : "read_copy";
            const code = this.tmp(
              this.arenaEmit.emitAccess({ op, track: "safe_direct", ptrCode, span: e.span, astNode: e }, st),
            );
            return { code, isPlace: false };
          }
          return { code: this.tmp(`rt.derefPlace(${this.gplace(e.operand)}, ${st})`), isPlace: true };
        }
        const uGuardVars: string[] = [];
        const uMark = this.emitExclMark();
        const uGuardSite = this.lookupGuardSites(e.operand, "call_arg_read")[0];
        const uPeeled = uGuardSite?.peeled ?? null;
        const opHint = this.dispatchHintCode(e.inst?.opCall);
        const tsParam = this.exprTypeSetParam(e.operand);
        if (tsParam !== null) {
          const cands = this.fn?.typeSetParams.get(tsParam);
          if (cands !== undefined && cands.length > 0) {
            const opnd = uPeeled !== null ? this.emitGcReadArg(uPeeled, uGuardVars, st, e.operand) : this.gp(e.operand).code;
            return {
              code: this.wrapActionWithGuards(
                () =>
                  this.emitTypeSetSwitch(tsParam, cands, (cand) =>
                    `rt.unopForType(${JSON.stringify(cand.head)}, ${JSON.stringify(e.op)}, ${opnd}, ${st}${opHint !== null ? `, ${opHint}` : ""})`,
                  ),
                uGuardVars,
                null,
                st,
                [],
                [],
                [],
                uMark,
              ),
              isPlace: false,
            };
          }
        }
        const opnd = uPeeled !== null ? this.emitGcReadArg(uPeeled, uGuardVars, st, e.operand) : this.gp(e.operand).code;
        return {
          code: this.wrapCallWithGuards(`rt.unop(${JSON.stringify(e.op)}, ${opnd}, ${st}${opHint !== null ? `, ${opHint}` : ""})`, uGuardVars, null, st, [], [], [], uMark),
          isPlace: false,
        };
      }
      case "BinaryExpr":
        return this.binary(e, want);
      case "FieldExpr": {
        const asPath = this.staticPath(e);
        if (asPath !== null) return asPath;
        // `@safe` 单字段读取：`p.f` / `s[i].f` 经单一出口发 `read_field`（不入 active_reads、不持 KR、不查 active_muts）
        const tgtTy = this.resolveExprArenaTy(e.target);
        if (tgtTy !== null && isArenaRef(tgtTy)) {
          const ptrCode = this.gplace(e.target);
          const fk = this.fieldKeyFor(tgtTy, e.name);
          const code = this.tmp(
            this.arenaEmit.emitAccess(
              { op: "read_field", track: "safe_direct", ptrCode, fieldPath: [fk], span: e.span, astNode: e },
              st,
            ),
          );
          return { code, isPlace: false };
        }
        if (e.target.kind === "IndexExpr") {
          const idxTgtTy = this.resolveExprArenaTy(e.target.target);
          if (idxTgtTy !== null && isArenaRef(idxTgtTy) && !this.isRangeExpr(e.target.index)) {
            const ptrCode = this.gplace(e.target.target);
            const indexCode = this.gp(e.target.index).code;
            const innerSlice = this.resolveType(idxTgtTy.inner);
            const elemTy = innerSlice !== null && innerSlice.kind === "TypeSlice" ? innerSlice.elem : null;
            const fk = this.fieldKeyFor(elemTy, e.name);
            const code = this.tmp(
              this.arenaEmit.emitAccess(
                { op: "read_field", track: "safe_direct", ptrCode, indexCode, fieldPath: [fk], span: e.span, astNode: e },
                st,
              ),
            );
            return { code, isPlace: false };
          }
        }
        const base = this.gplace(e.target);
        if (this.externTmps.has(base)) return { code: this.extValueUse(), isPlace: false };
        const fk = this.fieldKeyFor(this.tyOf(e.target), e.name);
        return { code: this.tmp(`rt.subLoc(${base}, ${JSON.stringify(fk)})`), isPlace: true };
      }
      case "OptChainExpr": {
        const optMark = this.emitExclMark();
        const segs: { target: Expr; name: string }[] = [];
        let root: Expr = e;
        while (root.kind === "OptChainExpr") {
          segs.unshift({ target: root.target, name: root.name });
          root = root.target;
        }
        // D374b + Q1 方案 A2：根宿主经 gplace 托管进 rt.tmp（消除临时宿主泄漏），连续 `?.` 链经 optChainPath 逐段 subLoc 下钻、仅在终点叶子复制
        const t = this.gplace(root);
        if (this.externTmps.has(t)) return { code: this.extValueUse(), isPlace: false };
        const fks = segs.map((seg) => this.fieldKeyFor(this.tyOf(seg.target), seg.name));
        const res =
          fks.length === 1
            ? this.tmp(`rt.optChain(${t}, ${JSON.stringify(fks[0])}, ${st})`)
            : this.tmp(`rt.optChainPath(${t}, ${JSON.stringify(fks)}, ${st})`);
        this.emit(`rt.releaseTempExclFrom(${optMark}, ${res});`);
        return { code: res, isPlace: false };
      }
      case "IndexExpr": {
        const idxTgtTy = this.resolveExprArenaTy(e.target);
        if (idxTgtTy !== null && isArenaRef(idxTgtTy)) {
          const ptrCode = this.gplace(e.target);
          if (this.isRangeExpr(e.index)) {
            const range = e.index as Extract<Expr, { kind: "BinaryExpr" }>;
            const lo = this.gv(range.left);
            const hi = this.gv(range.right);
            const hiAdj = range.op === "..=" ? `rt.val(${hi}, ${st}).v + 1n` : `rt.val(${hi}, ${st}).v`;
            return { code: this.tmp(`rt.arenaSubSlice(${ptrCode}, rt.val(${lo}, ${st}).v, ${hiAdj}, ${st})`), isPlace: false };
          }
          // `@safe` 单元素读 `s[i]`（整值复制位：过校验与 active_muts，按位复制）
          const ixMark = this.emitExclMark();
          const ixRaw = this.gp(e.index);
          const indexCode = this.tmp(`rt.evalOperand(${ixRaw.code}, ${ixMark}, ${st})`);
          this.emit(`rt.releaseTempExclFrom(${ixMark}, ${indexCode});`);
          const code = this.tmp(
            this.arenaEmit.emitAccess(
              { op: "read_copy", track: "safe_direct", ptrCode, indexCode, span: e.span, astNode: e },
              st,
            ),
          );
          return { code, isPlace: false };
        }
        if (this.isRangeExpr(e.index)) {
          const rngMark = this.emitExclMark();
          const t = this.gplace(e.target);
          if (this.externTmps.has(t)) return { code: this.extValueUse(), isPlace: false };
          const unchk = e.target.kind === "IdentExpr" && this.uncheckSeqs.has(e.target.name);
          const idx = this.gp(e.index).code;
          const res = this.tmp(`rt.${unchk ? "uindex" : "index"}(${t}, ${idx}, ${st})`);
          // 区间切片产出带只读子标签的 tmpRval：keep=res 保住新切片槽，同时释放基底右值标签并自动重挂只读子标签
          this.emit(`rt.releaseTempExclFrom(${rngMark}, ${res});`);
          return { code: res, isPlace: true };
        }
        const idxGuardVars: string[] = [];
        const tGuardSite = this.lookupGuardSites(e.target, "call_arg_read")[0];
        const tPeeled = tGuardSite?.peeled ?? null;
        const t = tPeeled !== null
          ? this.emitGcReadArg(tPeeled, idxGuardVars, st, e.target)
          : this.gplace(e.target);
        if (this.externTmps.has(t)) return { code: this.extValueUse(), isPlace: false };
        const unchk = e.target.kind === "IdentExpr" && this.uncheckSeqs.has(e.target.name);
        const ixMark = this.emitExclMark();
        const ixGuardSite = this.lookupGuardSites(e.index, "call_arg_read")[0];
        const ixPeeled = ixGuardSite?.peeled ?? null;
        const ixRaw = ixPeeled !== null
          ? { code: this.emitGcReadArg(ixPeeled, idxGuardVars, st, e.index), isPlace: false }
          : this.gp(e.index);
        const ixCode = this.tmp(`rt.evalOperand(${ixRaw.code}, ${ixMark}, ${st})`);
        this.emit(`rt.releaseTempExclFrom(${ixMark}, ${ixCode});`);
        const opHint = this.dispatchHintCode(e.inst?.opCall);
        const idxCall = unchk
          ? `rt.uindex(${t}, ${ixCode}, ${st})`
          : `rt.index(${t}, ${ixCode}, ${st}${opHint !== null ? `, ${opHint}` : ""})`;
        const code = idxGuardVars.length > 0
          ? this.wrapCallWithGuards(idxCall, idxGuardVars, null, st, [], [], [])
          : this.tmp(idxCall);
        return { code, isPlace: true };
      }
      case "CallExpr":
        // S5d（台账 T5）：管道去糖后就是普通调用（next/00 §8.1）；左端模态不合成 own，mut 与只读同样传位置
        return { code: this.call(e, want), isPlace: false };
      case "PropagateExpr": {
        const vr = this.gp(e.inner);
        const v = vr.code;
        this.open(`if (rt.isFail(${v}, ${st}))`);
        this.emit(`const $pv = rt.propagate(${v}, ${this.fn?.fallible ?? false}, ${st});`);
        const activeHoist = this.hoistedYBodyStack[this.hoistedYBodyStack.length - 1];
        if (activeHoist !== undefined) {
          this.emit(`${activeHoist.retVar} = $pv;`);
          this.emit(`rt.unwindTo(${activeHoist.entryDepth}, ${st});`);
          this.emit(`return 2;`);
        } else {
          this.emitFnExitUnwind(st, "$pv");
          this.emit(`return $pv;`);
        }
        this.close();
        if (vr.isPlace) return { code: this.tmp(`rt.unwrapLoc(${v}, ${st})`), isPlace: true };
        return { code: this.tmp(`rt.unwrap(${v}, ${st})`), isPlace: false };
      }
      case "CatchExpr": {
        // 裁定 Q1=A（设计卡 FC-8）：被检式为位置且成功边带 ToDyn 时就地借用成功槽（rt.unwrapLoc），不经 rt.use 复制进语句临时
        const vr = this.gp(e.inner);
        const inPlaceDyn = this.leafDyn(e.inner) !== null && vr.isPlace;
        const v = !inPlaceDyn && vr.isPlace ? this.tmp(`rt.use(${vr.code}, ${st})`) : vr.code;
        const out = `$r${this.tmpN++}`;
        this.emit(`let ${out};`);
        this.open(`if (rt.isFail(${v}, ${st}))`);
        this.emit(`rt.enter();`);
        this.pushScope();
        if (e.binder !== null) {
          const js = this.bind(e.binder);
          const errVal = inPlaceDyn ? `rt.copy(rt.unwrap(${v}, ${st}), ${st})` : `rt.unwrap(${v}, ${st})`;
          this.emit(`const ${js} = rt.decl(${JSON.stringify(e.binder)}, ${errVal}, true, ${st});`);
        }
        const catchWant = want ?? this.tyOf(e);
        if (e.body.kind === "Block") this.block(e.body, out, null, catchWant);
        else this.emit(`${out} = ${this.armTail(e.body, catchWant)};`);
        this.popScope();
        const keepCatchViewTemps = catchWant !== null && this.isViewExprType(catchWant);
        this.emit(`rt.exit(${st}${keepCatchViewTemps ? ", true" : ""});`);
        this.close(" else {");
        this.indent++;
        if (inPlaceDyn) this.emit(`${out} = rt.dynOf(rt.unwrapLoc(${v}, ${st}), ${st}${this.dynHintArg(e.inner)});`);
        else if (this.leafDyn(e.inner) !== null) this.emit(`${out} = rt.dynOf(rt.unwrap(${v}, ${st}), ${st}${this.dynHintArg(e.inner)});`);
        else this.emit(`${out} = rt.unwrap(${v}, ${st});`);
        this.close();
        return { code: out, isPlace: false };
      }
      case "IfExpr": {
        const out = `$r${this.tmpN++}`;
        this.emit(`let ${out};`);
        this.ifExpr(e, out, want);
        return { code: out, isPlace: false };
      }
      case "SpinExpr": {
        if (e.form !== "if") return { code: this.unr(`表达式 SpinExpr(${e.form})（${this.site(e.span)}）`), isPlace: false };
        const out = `$r${this.tmpN++}`;
        this.emit(`let ${out};`);
        this.spinIfExpr(e, out, want);
        return { code: out, isPlace: false };
      }
      case "ConstBlockExpr": {
        if (e.constVal === undefined) {
          return { code: this.unr(`未折叠的 const {} 块表达式（${this.site(e.span)}）`), isPlace: false };
        }
        const ty = e.ty ?? want ?? null;
        return { code: this.tmp(this.emitConstValJs(e.constVal, ty, e.span)), isPlace: false };
      }
      case "MatchExpr": {
        const out = `$r${this.tmpN++}`;
        this.emit(`let ${out};`);
        this.matchExpr(e, out, want);
        return { code: out, isPlace: false };
      }
      case "IsTestExpr": {
        const p = this.gplace(e.target);
        return { code: this.tmp(`rt.match(${p}, ${this.pat(e.pattern)}, ${st}) !== null`), isPlace: false };
      }
      case "CastExpr": {
        const castMark = this.emitExclMark();
        const ty = this.scalarOf(e.toType);
        if (ty === null) {
          const toTs = this.bareTypeSetParam(e.toType);
          if (toTs !== null) {
            const cands = this.fn?.typeSetParams.get(toTs);
            if (cands !== undefined && cands.length > 0) {
              const targetCode = this.gp(e.target).code;
              return {
                code: this.wrapActionWithGuards(
                  () =>
                    this.emitTypeSetSwitch(toTs, cands, (cand) =>
                      `rt.cast(${targetCode}, ${JSON.stringify(cand.head)}, ${e.checked}, ${st})`,
                    ),
                  [],
                  null,
                  st,
                  [],
                  [],
                  [],
                  castMark,
                ),
                isPlace: false,
              };
            }
          }
          const tpIdx = this.bareTypeParamIdx(e.toType);
          if (tpIdx >= 0) {
            const targetCode = this.gp(e.target).code;
            return {
              code: this.wrapCallWithGuards(`rt.cast(${targetCode}, __td${tpIdx}.name ?? "i64", ${e.checked}, ${st})`, [], null, st, [], [], [], castMark),
              isPlace: false,
            };
          }
          // dyn / heap dyn 的 .try_as<Concrete>()（next/01 §2.3 的函数调用形态）；as<T> 强转非标量不支持
          if (!e.checked || e.toType.kind !== "TypeName") throw new Unsupported("非标量的 as / try_as", e.span);
          const p = this.gplace(e.target);
          return {
            code: this.wrapCallWithGuards(`rt.dynCast(${p}, ${JSON.stringify(nomName(e.toType))}, ${st})`, [], null, st, [], [], [], castMark),
            isPlace: false,
          };
        }
        const targetCode = this.gp(e.target).code;
        return {
          code: this.wrapCallWithGuards(`rt.cast(${targetCode}, ${JSON.stringify(ty)}, ${e.checked}, ${st})`, [], null, st, [], [], [], castMark),
          isPlace: false,
        };
      }
      case "TypeQueryExpr": {
        const w = e.op === "typeid" ? '"u64"' : '"usize"';
        const rtTarget = this.resolveTypeFull(e.targetType);
        if (
          rtTarget.kind === "TypeName" &&
          rtTarget.path.length === 1 &&
          rtTarget.segArgs.every((a) => a.length === 0)
        ) {
          const name = rtTarget.path[0] ?? "";
          const cands = this.fn?.typeSetParams.get(name);
          if (cands !== undefined && cands.length > 0) {
            const qCtx = this.queryCtx();
            return {
              code: this.emitTypeSetSwitch(name, cands, (cand) => {
                if (e.op === "typeid") {
                  try {
                    return `rt.int(${evalTypeId(cand.type, qCtx).id}n, "u64")`;
                  } catch (err) {
                    if (err instanceof UnresolvedConstArgError) return `(() => { throw new J.Unrunnable(${JSON.stringify(err.message)}); })()`;
                    throw err;
                  }
                }
                const layout = evalLayout(cand.type, qCtx);
                if (layout === null) return `(() => { throw new J.Unrunnable("类型集候选无静态布局"); })()`;
                const val = e.op === "sizeof" ? BigInt(layout.size) : BigInt(layout.align);
                return `rt.int(${val}n, "usize")`;
              }),
              isPlace: false,
            };
          }
          const tpIdx = this.fn?.typeParams.indexOf(name) ?? -1;
          if (tpIdx >= 0) {
            const prop = e.op === "sizeof" ? "size" : e.op === "alignof" ? "align" : "id";
            // R9-B2：字典的布局/typeid 由 typeQuery 求得；求不出（无具体类型或无布局）报不可执行，不给兜底值
            return { code: this.tmp(`rt.int(rt.tdq(__td${tpIdx}, "${prop}", ${st}), ${w})`), isPlace: false };
          }
        }
        // R10-M2：含当前函数类型形参的复合目标（含 impl 体内 `Self:=W<T>`、`heap T`）——
        // 与字典同一真值：dictCode 发一阶模板字典，jrt 代入具体类型后经 typeQuery 求值
        if (this.mentionsFnTp(rtTarget)) {
          const code = this.dictCode(rtTarget, null, st);
          if (code !== null) {
            const prop = e.op === "sizeof" ? "size" : e.op === "alignof" ? "align" : "id";
            return { code: this.tmp(`rt.int(rt.tdq(${code}, "${prop}", ${st}), ${w})`), isPlace: false };
          }
        }
        const qCtx = this.queryCtx();
        if (e.op === "typeid") {
          try {
            const id = evalTypeId(rtTarget, qCtx).id;
            return { code: this.tmp(`rt.int(${id}n, "u64")`), isPlace: false };
          } catch (err) {
            if (err instanceof UnresolvedConstArgError) return { code: this.unr(err.message), isPlace: false };
            throw err;
          }
        }
        const layout = evalLayout(rtTarget, qCtx);
        if (layout === null && rtTarget.kind === "TypeArray") {
          const elemQuery: Expr = { kind: "TypeQueryExpr", op: e.op, targetType: rtTarget.elem, span: e.span };
          const elemCode = this.gv(elemQuery);
          if (e.op === "alignof") return { code: elemCode, isPlace: false };
          const lenCode =
            rtTarget.lenExpr !== undefined
              ? this.gv(rtTarget.lenExpr)
              : `rt.int(${BigInt(rtTarget.len.replaceAll("_", ""))}n, "usize")`;
          return {
            code: this.tmp(`rt.binop("*", rt.cast(${lenCode}, "usize", false, ${st}), ${elemCode}, ${st})`),
            isPlace: false,
          };
        }
        // R9-B2：无静态布局不给兜底值（检查器本应以 E0340 拒绝）
        if (layout === null) throw new Unsupported(`${e.op} 目标无静态布局`, e.span);
        const val = e.op === "sizeof" ? BigInt(layout.size) : BigInt(layout.align);
        return { code: this.tmp(`rt.int(${val}n, "usize")`), isPlace: false };
      }
      case "ConstructExpr":
        return { code: this.construct(e), isPlace: false };
      case "ClosureExpr":
        return { code: this.closure(e, false).fn, isPlace: false };
      case "ArrayLitExpr":
      case "TupleExpr": {
        // 元素位按去向类型取值并定型（先经 resolveTypeFull 展开泛型别名；仅接受同构容器 want，其余回退自身 e.ty，设计卡 FC-8 / FC-13 / 返工 F1）
        const isTup = e.kind === "TupleExpr";
        const wantR = want !== null ? this.resolveTypeFull(want) : null;
        const selfTy = this.tyOf(e);
        const selfR = selfTy !== null ? this.resolveTypeFull(selfTy) : null;
        const contTy =
          wantR !== null && ((isTup && wantR.kind === "TypeTuple") || (!isTup && wantR.kind === "TypeArray"))
            ? wantR
            : selfR;
        const items = e.items.map((x, i) => {
          const ew = this.elemWant(contTy, i);
          return this.held(this.coerce(this.gv(x, ew), ew, x.span), x.span, this.lookupNonKaTempRoot(x));
        });
        let meta = "";
        if (isTup && contTy !== null && contTy.kind === "TypeTuple") {
          const tags = contTy.items.map((it) => this.slotTyCode(it) ?? "null");
          if (tags.some((t) => t !== "null")) meta = `, { fieldTys: [${tags.join(", ")}] }`;
        } else if (!isTup && contTy !== null && contTy.kind === "TypeArray") {
          const et = this.slotTyCode(contTy.elem);
          const ed = this.dictCode(contTy.elem, null, st);
          const metaParts: string[] = [];
          if (et !== null) metaParts.push(`elemTy: ${et}`);
          if (ed !== null) metaParts.push(`elemDict: ${ed}`);
          if (metaParts.length > 0) meta = `, { ${metaParts.join(", ")} }`;
        }
        return { code: this.tmp(`rt.arr([${items.join(", ")}]${meta})`), isPlace: false };
      }
      case "NewExpr": {
        // S2.1：`new stack [n]T { fill: v }` 帧栈分配（next/07 §2；求值次序 n → v）
        if (e.head.ctor === "stack") {
          const op = e.operand;
          if (op.kind !== "ConstructExpr" || op.head.kind !== "ArrayHead" || op.init.kind !== "FillInit") {
            throw new Unsupported(`new stack 的非 \`[n]T { fill: v }\` 操作数（应已被 E0309 拦截）`, e.span);
          }
          const n = this.gv(op.head.len);
          const v = this.gv(op.init.value, op.head.elem);
          const elemSlot = this.slotTyCode(op.head.elem);
          const elemDict = this.dictCode(op.head.elem, null, st);
          const tail = elemDict !== null
            ? `, ${elemSlot ?? "null"}, ${elemDict}`
            : elemSlot !== null
              ? `, ${elemSlot}`
              : "";
          return { code: this.tmp(`rt.allocStack(${n}, ${v}, ${st}${tail})`), isPlace: false };
        }
        const newRefTy = this.resolveType(this.tyOf(e));
        const newInnerTy =
          e.operand.kind === "ConstructExpr" && e.operand.head.kind === "ScalarHead"
            ? ({ kind: "TypeName", path: [e.operand.head.name], segArgs: [[]], span: e.operand.span } as TypeExpr)
            : newRefTy !== null && newRefTy.kind === "TypeRef"
              ? newRefTy.inner
              : null;
        const innerSlot = this.slotTyCode(newInnerTy);
        const innerSlotArg = innerSlot !== null ? `, ${innerSlot}` : "";
        // S2.3-2：`new arena(a) T { … }`（A-S2：类型头参数 a 先于操作数，各求值一次）
        if (e.head.ctor === "arena") {
          if (e.head.arena === null) throw new Unsupported("new arena 缺少域参数", e.span);
          const aCell = this.lookup(e.head.arena);
          if (aCell === null) throw new Unsupported(`未定义的 Arena 绑定 ${e.head.arena}`, e.span);
          const aLoc = this.tmp(`rt.place(${aCell}, ${st})`);
          const v = this.gv(e.operand, newInnerTy);
          const op = e.operand;
          const tn =
            op.kind === "ConstructExpr" && op.head.kind === "ScalarHead" ? JSON.stringify(op.head.name)
            : op.kind === "ConstructExpr" && op.head.kind === "RecordHead" ? JSON.stringify(nomName(op.head.type))
            : `J.typeName(${v})`;
          return { code: this.tmp(`rt.arenaAllocObj(${aLoc}, ${tn}, ${v}, ${st}${innerSlotArg})`), isPlace: false };
        }
        if (e.head.ctor !== "heap" && e.head.ctor !== "handle" && e.head.ctor !== "gc") {
          throw new Unsupported(`new ${e.head.ctor}（vnext）`, e.span);
        }
        // `new heap fn[…]` / `new gc fn[…]`：闭包 + 环境盒装箱（next/01 §2.2、next/03 §4.1；S2.6-3 注入 envTypeIdx 与 gcFnFromLoc）
        if ((e.head.ctor === "heap" || e.head.ctor === "gc") && e.operand.kind === "ClosureExpr") {
          const cl = this.closure(e.operand, true);
          const envTypeIdx = this.lookupClosureEnvTypeIdx(e.operand);
          const tdExpr = this.gcTypeDictsArg();
          const tdTail = tdExpr !== "undefined" ? `, ${tdExpr}` : "";
          if (e.head.ctor === "gc") {
            const tempRef = this.lookupNonKaTempRoot(e.operand);
            if (envTypeIdx > 0 && tempRef !== null) {
              const hfnLoc = this.tmp(`rt.tmp(J.mkHfn(${cl.fn}, ${cl.env ?? "[]"}, ${envTypeIdx}${tdTail}), ${st})`);
              this.emitBindCellRoot(`${hfnLoc}.cell`, tempRef, st);
              const gRes = this.tmp(`rt.gcFnFromLoc(${hfnLoc}, ${st}, ${envTypeIdx}${tdTail})`);
              this.emitClearRoot(`${hfnLoc}.cell`, tempRef, st);
              return { code: gRes, isPlace: false };
            }
            const idxArg = envTypeIdx > 0 ? `, ${envTypeIdx}${tdTail}` : "";
            return { code: this.tmp(`rt.gcFn(${cl.fn}, ${cl.env ?? "[]"}, ${st}${idxArg})`), isPlace: false };
          }
          const idxArg = envTypeIdx > 0 ? `, ${envTypeIdx}${tdTail}` : "";
          return { code: this.tmp(`rt.boxFn(${cl.fn}, ${cl.env ?? "[]"}, ${st}${idxArg})`), isPlace: false };
        }
        const v = this.gv(e.operand, newInnerTy);
        // 堆块类型名：构造式写出的类型头优先，其余按值推断（仅用于诊断与事件记录）
        const op = e.operand;
        const tn =
          op.kind === "ConstructExpr" && op.head.kind === "ScalarHead" ? JSON.stringify(op.head.name)
          : op.kind === "ConstructExpr" && op.head.kind === "RecordHead" ? JSON.stringify(nomName(op.head.type))
          : `J.typeName(${v})`;
        const tdExpr = this.gcTypeDictsArg();
        const tdTail = tdExpr !== "undefined" ? `, ${tdExpr}` : "";
        // `new handle T { … }`：句柄表里分配对象，结果是主柄 `handle(own) T`（next/05 §2.1；S2.6-3 注入 payloadGcTypeIdx）
        if (e.head.ctor === "handle") {
          const hIdx = this.gcState.lower?.handlePayloadTypeIdx.get(e) ?? 0;
          const hArg = hIdx > 0 ? `, ${innerSlot ?? "null"}, ${hIdx}${tdTail}` : innerSlotArg;
          return { code: this.tmp(`rt.newHandle(${tn}, ${v}, ${st}${hArg})`), isPlace: false };
        }
        // `new gc T { … }`：托管堆域中分配对象，rc = 1（next/03 §4.1；S2.6-3 注入 typeIdx 与 gcAllocFromLoc）
        if (e.head.ctor === "gc") {
          const gIdx = this.gcState.lower?.allocTypeIdx.get(e) ?? 0;
          const tempRef = this.lookupNonKaTempRoot(e.operand);
          if (gIdx > 0 && tempRef !== null) {
            const vLoc = this.tmp(`rt.tmp(${v}, ${st})`);
            this.emitBindCellRoot(`${vLoc}.cell`, tempRef, st);
            const gRes = this.tmp(`rt.gcAllocFromLoc(${tn}, ${vLoc}, ${st}, ${innerSlot ?? "null"}, ${gIdx}${tdTail})`);
            this.emitClearRoot(`${vLoc}.cell`, tempRef, st);
            return { code: gRes, isPlace: false };
          }
          const gArg = gIdx > 0 ? `, ${innerSlot ?? "null"}, ${gIdx}${tdTail}` : innerSlotArg;
          return { code: this.tmp(`rt.gcAlloc(${tn}, ${v}, ${st}${gArg})`), isPlace: false };
        }
        const bIdx = this.gcState.lower?.allocTypeIdx.get(e) ?? 0;
        const bArg = bIdx > 0 ? `, ${innerSlot ?? "null"}, ${bIdx}${tdTail}` : innerSlotArg;
        return { code: this.tmp(`rt.box(${tn}, ${v}, ${st}${bArg})`), isPlace: false };
      }
      default:
        throw new Unsupported(`表达式 ${e.kind}`, e.span);
    }
  }

  /** 交出的值（return、块尾）：绑定名按绑定判定移交或复制，其余按显式 want 右值求值（不再把外层 fn.ret.type 泄漏给内部臂尾，设计卡 FC-8） */
  private retValue(e: Expr, want: TypeExpr | null = null): string {
    // `-> dyn Trait` 返回的是借用胖指针：dynOf 解出视图值 / 形参位的内层位置直通（M4）。S5c-5：按 coerce / ty 判定
    if (this.isDynValue(e)) return this.gv(e, want);
    if (e.kind === "PropagateExpr" && (e.inner.kind === "IdentExpr" || e.inner.kind === "SelfExpr")) {
      const pName = e.inner.kind === "SelfExpr" ? "self" : e.inner.name;
      const pc = this.lookup(pName);
      if (pc !== null) {
        const st = this.site(e.span);
        const v = this.tmp(`rt.retBinding(${pc}, ${st})`);
        const ref = this.lookupBindSlot(pName);
        if (ref !== null) {
          if (ref.kind === "direct" && this.fn?.sfVar !== null && this.fn !== null) {
            this.emit(`if (${pc}.state === "moved") rt.gcShadowSet(${this.fn.sfVar}, ${ref.slotIdx}, null, ${st});`);
          } else if (ref.kind === "composite") {
            this.emit(`if (${pc}.state === "moved") J.compUnlink(rt, ${pc}, ${st});`);
          }
        }
        this.open(`if (rt.isFail(${v}, ${st}))`);
        this.emit(`const $pv = rt.propagate(${v}, ${this.fn?.fallible ?? false}, ${st});`);
        this.emitFnExitUnwind(st, "$pv");
        this.emit(`return $pv;`);
        this.close();
        return this.tmp(`rt.unwrap(${v}, ${st})`);
      }
    }
    const name = e.kind === "IdentExpr" ? e.name : e.kind === "SelfExpr" ? "self" : null;
    const c = name !== null ? this.lookup(name) : null;
    if (c !== null) {
      const st = this.site(e.span);
      const wt = want !== null ? this.resolveTypeFull(want) : null;
      if (
        wt !== null &&
        ((wt.kind === "TypeSlice" && wt.mutable !== true) ||
          (wt.kind === "TypeNullable" && wt.inner.kind === "TypeSlice" && wt.inner.mutable !== true))
      ) {
        return this.tmp(`rt.demote(rt.place(${c}, ${st}), ${st})`);
      }
      const res = this.tmp(`rt.retBinding(${c}, ${st})`);
      const ref = this.lookupBindSlot(name!);
      if (ref !== null) {
        if (ref.kind === "direct" && this.fn?.sfVar !== null && this.fn !== null) {
          this.emit(`if (${c}.state === "moved") rt.gcShadowSet(${this.fn.sfVar}, ${ref.slotIdx}, null, ${st});`);
        } else if (ref.kind === "composite") {
          this.emit(`if (${c}.state === "moved") J.compUnlink(rt, ${c}, ${st});`);
        }
      }
      return res;
    }
    return this.gv(e, want);
  }

  /**
   * 进入新对象或被调方的值先放入语句级临时，构造或调用时再移出（构造事务，core/02 §3.2 第 3 条）：
   * 后续初始化式或实参提前返回时，已求出的值随语句出口析构一次，不泄漏；
   * S2.6-3：若降级层为该表达式规划了非 KA 临时根（temp_arg / temp_ctor_field / temp_host），同步挂根并在移出时原子清零/摘链。
   */
  private held(code: string, span: SourceSpan, rootRef: RootSlotRef | null = null): string {
    const st = this.site(span);
    const loc = this.tmp(`rt.tmp(${code}, ${st})`);
    if (rootRef !== null) {
      this.emitBindCellRoot(`${loc}.cell`, rootRef, st);
      if (rootRef.kind === "direct" && this.fn?.sfVar !== null && this.fn !== null) {
        return `J.takeTempDirect(rt, ${loc}, ${this.fn.sfVar}, ${rootRef.slotIdx}, ${st})`;
      }
      if (rootRef.kind === "composite") {
        return `J.takeTempComp(rt, ${loc}, ${st})`;
      }
    }
    return `rt.take(${loc}, ${st})`;
  }

  /** S5c-1：检查器写在叶子上的栈 dyn 擦除（`coerce` 里的 ToDyn 且目标为栈 TypeDyn，不含 `gc T -> gc dyn`） */
  private leafDyn(e: Expr): Extract<Coercion, { kind: "ToDyn" }> | null {
    // `own x` 对兼容判定透明（检查器把转换记在 `x` 上）
    if (e.kind === "OwnExpr") return this.leafDyn(e.inner);
    const c = e.coerce?.find((x) => x.kind === "ToDyn" && x.to.kind === "TypeDyn");
    return c !== undefined && c.kind === "ToDyn" ? c : null;
  }

  /** 擦除源类型：叶子 ToDyn 的 `eraseTy`；壳取首个带 ToDyn 的臂（字面量、右值臂由外层擦除，要它的字典提示） */
  private dynEraseTy(e: Expr): TypeExpr | null {
    const c = this.leafDyn(e);
    if (c !== null) return c.eraseTy;
    const sh = genShellOf(e);
    if (sh === null) return null;
    for (const a of sh.arms) {
      const v = armValue(a);
      const t = v === null ? null : this.dynEraseTy(v);
      if (t !== null) return t;
    }
    return null;
  }

  /** S5c-1：壳的某个臂（递归）在叶子上带 ToDyn——壳的值要进栈 dyn 去向，外层按擦除位处理 */
  private shellHasDyn(e: Expr): boolean {
    const sh = genShellOf(e);
    if (sh === null) return false;
    return sh.arms.some((a) => {
      const v = armValue(a);
      return v !== null && (this.leafDyn(v) !== null || this.shellHasDyn(v));
    });
  }

  /**
   * S5c-1、S5e（台账 D36）：分支臂尾的交出值。壳要进栈 dyn 去向时，每个臂交出的已经是擦除后的值，外层不再对整个壳擦除：
   * - 臂尾带 ToDyn：就地擦除——位置借真正的源（不经语句临时，D8、D9），静态串取静态头（Static），右值取语句临时（Temp_stmt），
   *   与 P-25 DO-1 一致；
   * - 臂尾已经是 dyn（DO-2）：按值转发，不装进外层临时再借（D36：`if c { g() } else { "x" }`）；
   * - 嵌套的壳：它的臂按同一规则交出。
   */
  private armTail(e: Expr, want: TypeExpr | null = null): string {
    if (genShellOf(e) !== null && this.shellHasDyn(e)) return this.gp(e).code;
    if (genShellOf(e) === null && this.leafDyn(e) !== null) {
      const r = this.gp(e);
      const st = this.site(e.span);
      const strLit = (e.kind === "LiteralExpr" && e.litKind === "string") || (e.kind === "InterpStringExpr" && e.slots.length === 0);
      // 右值臂：值先写进外层语句作用域预建的临时槽（dynHoist），擦除借这个槽——Temp_stmt 活到语句末，
      // 不随臂的块作用域提前结束（作实参在语句内消费合法，P-25 DO-1 收窄 3）
      if (!r.isPlace && !strLit && this.dynHoist !== null) {
        this.emit(`rt.lwrite(${this.dynHoist}, ${r.code}, ${st});`);
        return this.tmp(`rt.dynOf(${this.dynHoist}, ${st}${this.dynHintArg(e)})`);
      }
      return this.tmp(`rt.dynOf(${r.code}, ${st}${this.dynHintArg(e)})`);
    }
    if (genShellOf(e) === null && this.alreadyDyn(e)) return this.tmp(this.dynOfExpr(e, this.site(e.span)));
    return this.retValue(e, want);
  }

  /** S5e：正在擦除的壳在外层语句作用域预建的临时槽（右值臂的 Temp_stmt）；不在擦除壳里为 null */
  private dynHoist: string | null = null;

  /** 判定目标栈 dyn 是否为 `mut dyn`（用于向 rt.dynOf 传递独占借用标记） */
  private isMutDynTarget(e: Expr, want: TypeExpr | null = null): boolean {
    if (want !== null) {
      const wt = this.resolveTypeFull(want);
      if (wt.kind === "TypeDyn") return wt.mode === "mut";
    }
    const c = this.leafDyn(e);
    if (c !== null && c.to.kind === "TypeDyn") return c.to.mode === "mut";
    const ty = e.ty !== undefined ? this.resolveTypeFull(e.ty) : null;
    return ty !== null && ty.kind === "TypeDyn" && ty.mode === "mut";
  }

  /** 检查器在擦除点记下的源类型（叶子上 ToDyn 的 `eraseTy`，没有再看注解表）及是否 `mut dyn`。没有记录就不猜。 */
  private dynHintArg(e: Expr, want: TypeExpr | null = null): string {
    const ty = this.dynEraseTy(e);
    const isStrFamily =
      ty !== null &&
      ty.kind === "TypeName" &&
      ty.path.length === 1 &&
      (ty.segArgs[0]?.length ?? 0) === 0 &&
      (ty.path[0] === "str" || ty.path[0] === "String" || ty.path[0] === "literal");
    const hint = ty !== null && (ty.kind === "TypeSlice" || isStrFamily) ? this.dictCode(ty, null, this.site(e.span)) : null;
    const isMut = this.isMutDynTarget(e, want);
    const fmtDesc = ty !== null ? this.fmtDebugDescOf(ty, 0) : null;
    if (fmtDesc !== null) {
      return `, ${hint ?? "undefined"}, ${isMut}, ${JSON.stringify(fmtDesc)}`;
    }
    if (hint !== null) return isMut ? `, ${hint}, true` : `, ${hint}`;
    return isMut ? `, undefined, true` : "";
  }

  /** 栈 dyn 擦除：切片字典只用检查器记录，不从表达式形状反推。 */
  private dynOfExpr(e: Expr, st: string, want: TypeExpr | null = null): string {
    // S5c-2（台账 D19）：值已经是 dyn——按值转发（P-25 DO-2），不对装着它的语句临时再擦除一次
    // 位置（dyn 绑定、形参）仍经 dynOf 沿位置链转发到源（不能 use：use 会解引用、丢掉借用）；右值（调用结果）原样交出
    if (this.alreadyDyn(e)) {
      const r = this.gp(e);
      const isMut = this.isMutDynTarget(e, want);
      return r.isPlace ? `rt.dynOf(${r.code}, ${st}${isMut ? ", undefined, true" : ""})` : r.code;
    }
    // S5e（D36）：壳的各臂在 armTail 里已经交出擦除后的值，整个壳不再擦除一次；右值臂的语句临时槽在这里（壳外）预建
    if (genShellOf(e) !== null && this.shellHasDyn(e)) {
      const saved = this.dynHoist;
      if (saved === null) {
        this.dynHoist = `$h${this.tmpN++}`;
        this.emit(`const ${this.dynHoist} = rt.tmp(undefined, ${st});`);
      }
      try {
        return this.gp(e).code;
      } finally {
        this.dynHoist = saved;
      }
    }
    // 擦除位置上的 `own x`（台账 D118）：x 是 NeedsDrop 时移交（语句级临时，d 借临时）；x 是平凡值时多写的 own 是空操作，d 借 x 本身。
    // 平凡与否在运行期按值种类判（`rt.dynOfOwn`），与写了 own 的 `rt.take` 同一口径，gen 不另判存储类
    const dynMark = this.emitExclMark();
    const placeCode = this.gplace(e.kind === "OwnExpr" ? e.inner : e);
    const out = this.tmp(
      e.kind === "OwnExpr"
        ? `rt.dynOfOwn(${placeCode}, ${st}${this.dynHintArg(e, want)})`
        : `rt.dynOf(${placeCode}, ${st}${this.dynHintArg(e, want)})`,
    );
    this.emit(`rt.releaseTempExclFrom(${dynMark}, ${out});`);
    return out;
  }

  /** S5c-5：值进栈 dyn 去向（检查器的 coerce 与 ty 决定）：叶子带 ToDyn、壳的臂带 ToDyn，或值本身已是 dyn */
  private isDynValue(e: Expr): boolean {
    if (genShellOf(e) !== null) return this.shellHasDyn(e);
    return this.leafDyn(e) !== null || e.ty?.kind === "TypeDyn";
  }

  /** 值已经是 `dyn`：检查器定型为 TypeDyn，叶子与臂都没有 ToDyn */
  private alreadyDyn(e: Expr): boolean {
    return this.leafDyn(e) === null && !this.shellHasDyn(e) && e.ty?.kind === "TypeDyn";
  }

  /** 发射独占借用区间临时水位（基于运行期 temps 栈，天然隔离闭包体与条件分支） */
  private emitExclMark(): string {
    const m = `$em${this.tmpN++}`;
    this.emit(`const ${m} = rt.tmark();`);
    return m;
  }

  /** 发射按水位释放独占临时标签的语句（keepCells 为模式绑定 Cell 变量名数组） */
  private emitReleaseExclFrom(mark: string, keepCells?: readonly string[]): void {
    if (keepCells !== undefined && keepCells.length > 0) {
      this.emit(`rt.releaseTempExclFrom(${mark}, [${keepCells.join(", ")}]);`);
    } else {
      this.emit(`rt.releaseTempExclFrom(${mark});`);
    }
  }

  /** 右值：位置当值用即复制（R0 §2）；want 为去向类型（dyn 去向 = 借用胖指针；只读切片去向直走 rt.demote 建只读冻结子标签） */
  private gv(e: Expr, want: TypeExpr | null = null): string {
    // S5c-1、S5c-5：擦除位由检查器决定，不看 gen 自己推的去向类型——叶子带 ToDyn，或壳的臂带 ToDyn（臂里的
    // 位置已就地擦除，外层 dynOf 对它们只是转发；字面量、右值臂在这里擦除）；值已经是 dyn 时沿位置链转发
    if (this.isDynValue(e)) {
      // 栈 dyn / mut dyn 去向位：位置直借、视图值与借用位内层位置直通（S1.3 B3/M4）
      return this.tmp(this.dynOfExpr(e, this.site(e.span), want));
    }
    const gvMark = this.emitExclMark();
    const r = this.gp(e, want);
    const st = this.site(e.span);
    const wt = want !== null ? this.resolveTypeFull(want) : null;
    let out: string;
    if (
      wt !== null &&
      ((wt.kind === "TypeSlice" && wt.mutable !== true) ||
        (wt.kind === "TypeNullable" && wt.inner.kind === "TypeSlice" && wt.inner.mutable !== true))
    ) {
      out = this.tmp(`rt.demote(${r.code}, ${st})`);
    } else {
      out = r.isPlace ? this.tmp(`rt.use(${r.code}, ${st})`) : r.code;
    }
    this.emit(`rt.releaseTempExclFrom(${gvMark}, ${out});`);
    return out;
  }

  /** 位置：右值放入语句级临时（core/03 §3.4）；若降级层为 e 规划了非 KA 临时根则立即挂根 */
  private gplace(e: Expr): string {
    const r = this.gp(e);
    if (r.isPlace) return r.code;
    const st = this.site(e.span);
    const t = this.tmp(`rt.tmp(${r.code}, ${st})`);
    if (this.externTmps.has(r.code)) this.externTmps.add(t);
    const tempRef = this.lookupNonKaTempRoot(e);
    if (tempRef !== null) this.emitBindCellRoot(`${t}.cell`, tempRef, st);
    return t;
  }

  private literal(kind: string, raw: string, ty?: TypeExpr): string {
    switch (kind) {
      case "int": {
        const sc = ty !== undefined ? this.scalarOf(ty) : null;
        if (sc === "f32" || sc === "f64") {
          const n = Number(BigInt(raw.replaceAll("_", "")));
          return sc === "f32" ? `Math.fround(${n})` : String(n);
        }
        if (ty !== undefined) {
          const tpIdx = this.bareTypeParamIdx(ty);
          if (tpIdx >= 0) return `rt.litForType(__td${tpIdx}.name, ${JSON.stringify(raw)})`;
        }
        return `rt.lit(${JSON.stringify(raw)})`;
      }
      case "float":
        return String(Number(raw.replaceAll("_", "")));
      case "string":
        return `rt.literal(${JSON.stringify(unquote(raw))})`;
      case "char":
        return `rt.char(${JSON.stringify(decodeJennyCharLit(raw))})`;
      case "bool":
        return raw === "true" ? "true" : "false";
      default:
        return "undefined";
    }
  }

  /** S3-Spin-3：将编译期统一 ConstEval 折叠后的 ConstVal 逐位发射为 jrt 运行期值（零重新求值） */
  private emitConstValJs(val: ConstVal, ty0: TypeExpr | null, span: SourceSpan): string {
    const ty = ty0 !== null ? this.resolveTypeFull(ty0) : null;
    const st = this.site(span);
    switch (val.kind) {
      case "int": {
        const sc = ty !== null ? this.scalarOf(ty) : null;
        const intTy = sc ?? val.ty ?? "i64";
        return `rt.int(${val.v}n, ${JSON.stringify(intTy)})`;
      }
      case "float": {
        const sc = ty !== null ? this.scalarOf(ty) : null;
        const isF32 = sc === "f32" || (sc === null && val.ty === "f32");
        if (isF32) {
          return `((b)=>{const d=new DataView(new ArrayBuffer(4));d.setUint32(0,b,true);return d.getFloat32(0,true);})(${Number(val.bits & 0xffff_ffffn)})`;
        }
        return `((b)=>{const d=new DataView(new ArrayBuffer(8));d.setBigUint64(0,b,true);return d.getFloat64(0,true);})(${val.bits}n)`;
      }
      case "bool":
        return val.v ? "true" : "false";
      case "char":
        return `rt.char(${JSON.stringify(val.v)})`;
      case "str":
        return `rt.literal(${JSON.stringify(val.v)})`;
      case "void":
        return "undefined";
      case "null":
        return "null";
      case "some": {
        const innerTy = ty !== null && ty.kind === "TypeNullable" ? ty.inner : null;
        return this.emitConstValJs(val.inner, innerTy, span);
      }
      case "arr": {
        const elemTy = ty !== null && ty.kind === "TypeArray" ? ty.elem : null;
        const items = val.items.map((it) => this.emitConstValJs(it, elemTy, span));
        const metaParts: string[] = [];
        if (elemTy !== null) {
          const et = this.slotTyCode(elemTy);
          const ed = this.dictCode(elemTy, null, st);
          if (et !== null) metaParts.push(`elemTy: ${et}`);
          if (ed !== null) metaParts.push(`elemDict: ${ed}`);
        }
        const meta = metaParts.length > 0 ? `, { ${metaParts.join(", ")} }` : "";
        return `rt.arr([${items.join(", ")}]${meta})`;
      }
      case "arr_fill": {
        const elemTy = ty !== null && ty.kind === "TypeArray" ? ty.elem : null;
        const elemCode = this.emitConstValJs(val.elem, elemTy, span);
        const elemSlot = elemTy !== null ? this.slotTyCode(elemTy) : null;
        const elemDict = elemTy !== null ? this.dictCode(elemTy, null, st) : null;
        const tail = elemDict !== null
          ? `, ${elemSlot ?? "null"}, ${elemDict}`
          : elemSlot !== null
            ? `, ${elemSlot}`
            : "";
        return `J.fillArr(rt, rt.int(${val.len}n, "isize"), ${elemCode}, ${st}${tail})`;
      }
      case "tuple": {
        const items = val.items.map((it, i) => {
          const itTy = ty !== null && ty.kind === "TypeTuple" ? (ty.items[i] ?? null) : null;
          return this.emitConstValJs(it, itTy, span);
        });
        let meta = "";
        if (ty !== null && ty.kind === "TypeTuple") {
          const tags = ty.items.map((it) => this.slotTyCode(it) ?? "null");
          if (tags.some((t) => t !== "null")) meta = `, { fieldTys: [${tags.join(", ")}] }`;
        }
        return `rt.arr([${items.join(", ")}]${meta})`;
      }
      case "struct": {
        const owner = ty !== null && ty.kind === "TypeName"
          ? this.resolveOwnerName(nomName(ty))
          : this.resolveOwnerName(val.typeKey);
        const decl = this.structs.get(owner);
        const fields = decl !== undefined
          ? decl.members.filter((m): m is FieldDecl => m.kind === "FieldDecl")
          : [];
        const entries = fields.length > 0
          ? fields.map((fd) => {
              const fv = val.fields[fd.name];
              const code = fv !== undefined ? this.emitConstValJs(fv, fd.type, span) : "undefined";
              return `${JSON.stringify(fd.name)}: ${code}`;
            })
          : Object.entries(val.fields).map(([k, fv]) => `${JSON.stringify(k)}: ${this.emitConstValJs(fv, null, span)}`);
        return `rt.rec(${JSON.stringify(owner)}, { ${entries.join(", ")} }, ${st})`;
      }
      case "enum": {
        const owner = ty !== null && ty.kind === "TypeName"
          ? this.resolveOwnerName(nomName(ty))
          : this.resolveOwnerName(val.typeKey);
        const vInfo = this.variants.get(`${owner}.${val.variant}`);
        let ps: string[] = [];
        if (val.payloadKind === "tuple") {
          ps = (val.tupleItems ?? []).map((it, i) => {
            const pt = vInfo?.tupleTypes?.[i] ?? null;
            return this.emitConstValJs(it, pt, span);
          });
        } else if (val.payloadKind === "record") {
          const rf = val.recordFields ?? {};
          if (vInfo?.record !== null && vInfo?.record !== undefined) {
            ps = vInfo.record.map((fname) => {
              const ft = vInfo.recordTypes?.find((x) => x.name === fname)?.type ?? null;
              return rf[fname] !== undefined ? this.emitConstValJs(rf[fname]!, ft, span) : "undefined";
            });
          } else {
            ps = Object.values(rf).map((fv) => this.emitConstValJs(fv, null, span));
          }
        }
        return `rt.enumv(${JSON.stringify(owner)}, ${JSON.stringify(val.variant)}, [${ps.join(", ")}])`;
      }
      case "abstract":
        throw new Unsupported("抽象编译期常量占位无法直接发射到运行期", span);
    }
  }

  private binary(e: Extract<Expr, { kind: "BinaryExpr" }>, want: TypeExpr | null = null): { code: string; isPlace: boolean } {
    const st = this.site(e.span);
    if (e.op === "&&" || e.op === "||") {
      const out = `$r${this.tmpN++}`;
      this.emit(`let ${out} = ${e.op === "&&" ? "false" : "true"};`);
      this.cond(
        e,
        () => this.emit(`${out} = true;`),
        () => this.emit(`${out} = false;`),
      );
      return { code: out, isPlace: false };
    }
    if (e.op === "??") {
      const l = this.gp(e.left).code;
      const out = `$r${this.tmpN++}`;
      this.emit(`let ${out};`);
      this.open(`if (rt.val(${l}, ${st}) === null)`);
      if (e.right.kind === "DivergeExpr") {
        const d = e.right;
        if (d.form === "return") this.emitReturn(d.value, d.span);
        else this.stmt(d.form === "break" ? { kind: "BreakStmt", label: d.label, span: d.span } : { kind: "ContinueStmt", label: d.label, span: d.span });
      } else {
        this.emit(`${out} = ${this.leafDyn(e.right) !== null || this.shellHasDyn(e.right) ? this.armTail(e.right) : this.gv(e.right)};`);
      }
      this.close(" else {");
      this.indent++;
      // S5e：成功侧带 ToDyn（擦除为 dyn）时就地擦除：借左侧的位置（P-25 DO-1），不交出值再由外层擦除
      if (this.leafDyn(e.left) !== null) this.emit(`${out} = rt.dynOf(${l}, ${st}${this.dynHintArg(e.left)});`);
      else this.emit(`${out} = rt.use(${l}, ${st});`);
      this.close();
      return { code: out, isPlace: false };
    }
    if (e.op === ".." || e.op === "..=") {
      const start = this.held(this.gv(e.left), e.left.span);
      const end = this.held(this.gv(e.right), e.right.span);
      const rname = e.op === "..=" ? "RangeInclusive" : "Range";
      return { code: this.tmp(`rt.rec(${JSON.stringify(rname)}, { start: ${start}, end: ${end} }, ${st})`), isPlace: false };
    }
    // FFI-1（第 0 步核对补充 #7）：jrt 下 raw 指针比较显式失败关闭（留 FFI-2），不落入未定义 JS 行为
    if (e.op === "==" || e.op === "!=") {
      const lt = this.resolveType(this.tyOf(e.left));
      const rtTy = this.resolveType(this.tyOf(e.right));
      if ((lt !== null && isRawOrNullableRaw(lt)) || (rtTy !== null && isRawOrNullableRaw(rtTy))) {
        return { code: this.unr(`raw 指针比较 \`${e.op}\` 运行期求值留待 FFI-2 实现`), isPlace: false };
      }
    }
    // 操作数按左→右求值：TrivialCopy / SharedValue 非标签操作数经 evalOperand 即时取值并立刻释放其独占临时标签，
    // UniqueMove 或自身带标签的视图保持位置并在 binop 结束的 finally 中释放（core/03 §3.4）
    const opGuardVars: string[] = [];
    const opMark = this.emitExclMark();
    const lGuardSite = this.lookupGuardSites(e.left, "call_arg_read")[0];
    const lPeeled = lGuardSite?.peeled ?? null;
    const rawL = lPeeled !== null
      ? this.emitGcReadArg(lPeeled, opGuardVars, st, e.left)
      : this.gplace(e.left);
    const l = this.tmp(`rt.evalOperand(${rawL}, ${opMark}, ${st})`);
    this.emit(`rt.releaseTempExclFrom(${opMark}, ${l});`);
    const rMark = this.emitExclMark();
    const rGuardSite = this.lookupGuardSites(e.right, "call_arg_read")[0];
    const rPeeled = rGuardSite?.peeled ?? null;
    const rawR = rPeeled !== null
      ? this.emitGcReadArg(rPeeled, opGuardVars, st, e.right)
      : this.gplace(e.right);
    const r = this.tmp(`rt.evalOperand(${rawR}, ${rMark}, ${st})`);
    this.emit(`rt.releaseTempExclFrom(${rMark}, ${r});`);
    const opHint = this.dispatchHintCode(e.inst?.opCall);
    const tsParam = this.exprTypeSetParam(e.left) ?? this.exprTypeSetParam(e.right);
    if (tsParam !== null) {
      const cands = this.fn?.typeSetParams.get(tsParam);
      if (cands !== undefined && cands.length > 0) {
        return {
          code: this.wrapActionWithGuards(
            () =>
              this.emitTypeSetSwitch(tsParam, cands, (cand) =>
                `rt.binopForType(${JSON.stringify(cand.head)}, ${JSON.stringify(e.op)}, ${l}, ${r}, ${st}${opHint !== null ? `, ${opHint}` : ""})`,
              ),
            opGuardVars,
            null,
            st,
            [],
            [],
            [],
            opMark,
          ),
          isPlace: false,
        };
      }
    }
    // B-α：检查器定型宽注解优先——`a(i8) + 200` 在 i16 位按 i16 发射，不按值标签猜
    const ann = e.inst?.binop;
    if (ann !== undefined) {
      return {
        code: this.wrapCallWithGuards(`rt.binopForType(${JSON.stringify(ann)}, ${JSON.stringify(e.op)}, ${l}, ${r}, ${st}${opHint !== null ? `, ${opHint}` : ""})`, opGuardVars, null, st, [], [], [], opMark),
        isPlace: false,
      };
    }
    return {
      code: this.wrapCallWithGuards(`rt.binop(${JSON.stringify(e.op)}, ${l}, ${r}, ${st}${opHint !== null ? `, ${opHint}` : ""})`, opGuardVars, null, st, [], [], [], opMark),
      isPlace: false,
    };
  }

  private assocConstCodeForType(cand: string, constName: string, span: SourceSpan): string {
    const owner = this.resolveOwnerName(cand);
    const k = this.consts.get(`${owner}.${constName}`) ?? this.consts.get(`${cand}.${constName}`);
    if (k !== undefined) return `rt.copy(${k.js}())`;
    return `rt.scalarConst(${JSON.stringify(owner)}, ${JSON.stringify(constName)}, ${this.site(span)})`;
  }

  /** E.V（单元变体）、关联常量、标量关联常量、跨模块函数值（mod.fn）与类型名作首段的路径 */
  private staticPath(e: Extract<Expr, { kind: "FieldExpr" }>): { code: string; isPlace: boolean } | null {
    // D341 + D419：跨模块限定函数名作一等函数值（`mod.fn`）与跨模块限定顶层常量（`mod.K`）均按 declKey 查唯一名
    if (e.declKey !== undefined) {
      const ukey = unameOfKey(e.declKey);
      const kc = this.consts.get(ukey);
      if (kc !== undefined) {
        return { code: this.tmp(`rt.copy(${kc.js}())`), isPlace: false };
      }
      const f = this.fns.get(ukey);
      if (f !== undefined) {
        const tps = this.effectiveTypeParams(f.decl, this.contracts.get(f.owner === null ? (f.key ?? ukey) : `${f.owner}.${f.decl.name}`));
        if (tps.length > 0) {
          const lead = this.genericFnLead(f, tps, e, this.site(e.span));
          if (typeof lead === "string") return { code: lead, isPlace: false };
          return { code: this.tmp(`((...$a) => ${f.js}(${[...lead, "...$a"].join(", ")}))`), isPlace: false };
        }
        return { code: f.js, isPlace: false };
      }
    }
    // 拥有者：非局部的标识符（`E.V`），或解析器写了身份的模块限定类型（`aj.E.V`，台账 D66；别名可以不等于模块名）
    const so = this.staticOwnerOf(e.target);
    if (so === null) return null;
    const rawName = so.raw;
    const identOwner = e.target.kind === "IdentExpr" && e.target.declKey === undefined;
    const cands = identOwner ? this.fn?.typeSetParams.get(rawName) : undefined;
    if (cands !== undefined && cands.length > 0) {
      return {
        code: this.emitTypeSetSwitch(rawName, cands, (cand) => this.assocConstCodeForType(cand.head, e.name, e.span)),
        isPlace: false,
      };
    }
    const owner = so.owner;
    // P-24 IT-5：`W.K`——检查器在唯一候选时直选 impl 常量实体（implId 注解）
    {
      const implId = e.inst?.call?.implId;
      const kc = implId !== undefined ? this.implConstJs.get(`${implId}#${e.name}`) : undefined;
      if (kc !== undefined) {
        const iArgs = (e.inst?.call?.implArgs ?? []).map((a) => this.dictCode(a, null, this.site(e.span)));
        if (iArgs.every((x) => x !== null)) {
          return { code: this.tmp(`rt.copy(${kc.js}(${iArgs.join(", ")}))`), isPlace: false };
        }
        return { code: this.unr(`泛型 impl 常量 ${owner}.${e.name} 的字典无法发射`), isPlace: false };
      }
      // 常量位（如 [S.K]i64 长度表达式）未走 synth 写 implId 时，先按完整别名展开目标精确匹配，再按唯一非泛型固有 impl 常量兜底
      if (implId === undefined) {
        const staticHead = extractStaticTypePathWithKey(e.target);
        if (staticHead !== null) {
          const resolvedHead = resolveStaticTypePathHead(
            staticHead.path,
            staticHead.declKey,
            [],
            e.target.span,
            this.valueAliasDecls,
          );
          const headHasArgs =
            resolvedHead.kind !== "TypeName" ||
            (resolvedHead.segArgs[resolvedHead.segArgs.length - 1]?.length ?? 0) > 0;
          if (headHasArgs) {
            const cands = this.implConstList.filter((x) => x.impl.forType === null && x.decl.name === e.name);
            const matched = pickMatchingImplDecl(cands, resolvedHead, {
              typeAliases: this.valueAliasDecls,
              targetPtrBytes: this.targetPtrBytes,
              strictMatch: true,
            });
            if (matched !== undefined) {
              const ie = this.implInfoOf(matched.impl);
              const mkc = this.implConstJs.get(`${ie.id}#${e.name}`);
              if (mkc !== undefined) {
                const implTps = this.implTypeParamsOf(matched.impl);
                if (implTps.length === 0) {
                  return { code: this.tmp(`rt.copy(${mkc.js}())`), isPlace: false };
                }
                const implEnv = new Map<string, TypeExpr>();
                const targetPat = resolveImplTargetType(matched.impl, this.valueAliasDecls);
                matchImplTargetPattern(
                  targetPat,
                  resolvedHead,
                  new Set(implTps.map((tp) => tp.name)),
                  implEnv,
                  { typeAliases: this.valueAliasDecls, targetPtrBytes: this.targetPtrBytes },
                );
                const dArgs = implTps.map((tp) => {
                  const bound = implEnv.get(tp.name);
                  return bound !== undefined ? this.dictCode(bound, null, this.site(e.span)) : null;
                });
                if (dArgs.every((x) => x !== null)) {
                  return { code: this.tmp(`rt.copy(${mkc.js}(${dArgs.join(", ")}))`), isPlace: false };
                }
              }
            }
          }
        }
        const matched = this.implConstList.filter(
          (x) =>
            x.impl.forType === null &&
            x.impl.typeParams.length === 0 &&
            (x.impl.target.segArgs[x.impl.target.segArgs.length - 1]?.length ?? 0) === 0 &&
            implOwner(x.impl, this.rawTypeAliases) === owner &&
            x.decl.name === e.name,
        );
        if (matched.length === 1) {
          const ie = this.implInfoOf(matched[0]!.impl);
          const mkc = this.implConstJs.get(`${ie.id}#${e.name}`);
          if (mkc !== undefined && mkc.arity === 0) {
            return { code: this.tmp(`rt.copy(${mkc.js}())`), isPlace: false };
          }
        }
      }
    }
    const k = this.consts.get(`${owner}.${e.name}`) ?? this.consts.get(`${rawName}.${e.name}`);
    if (k !== undefined) {
      return { code: this.tmp(`rt.copy(${k.js}())`), isPlace: false };
    }
    if (SCALARS.has(owner)) {
      return {
        code: this.tmp(`rt.scalarConst(${JSON.stringify(owner)}, ${JSON.stringify(e.name)}, ${this.site(e.span)})`),
        isPlace: false,
      };
    }
    const tpIdx = identOwner ? this.fn?.typeParams.indexOf(rawName) ?? -1 : -1;
    if (tpIdx >= 0) {
      return {
        code: this.tmp(`rt.scalarConst(__td${tpIdx}.name ?? "i64", ${JSON.stringify(e.name)}, ${this.site(e.span)})`),
        isPlace: false,
      };
    }
    const v = this.variants.get(`${owner}.${e.name}`) ?? this.variants.get(`${rawName}.${e.name}`);
    if (v !== undefined) {
      // R8：泛型枚举单元变体同样携带实例字典（ctorInst 注解）
      const dd = this.ctorDicts(e, this.site(e.span));
      return { code: this.tmp(`rt.enumv(${JSON.stringify(v.owner)}, ${JSON.stringify(v.name)}, []${dd !== null ? `, ${dd}` : ""})`), isPlace: false };
    }
    return null;
  }

  private emitStructInvCall(helper: StructInvHelperInfo, selfLocCode: string, st: string): void {
    const tps = helper.decl.typeParams;
    if (tps.length === 0) {
      this.emit(`${helper.js}(${selfLocCode});`);
      return;
    }
    const dv = `$id${this.tmpN++}`;
    this.emit(`const ${dv} = rt.deref(rt.val(${selfLocCode}, ${st}), ${st}).dicts ?? [];`);
    const tdArgs = tps.map((_, i) => `${dv}[${i}]`);
    const tsArgs: string[] = [];
    for (const [tpName, cands] of helper.typeSetParams) {
      const tpIdx = tps.findIndex((tp) => tp.name === tpName);
      tsArgs.push(`rt.tsIndexOfName(${dv}[${tpIdx}]?.name ?? null, ${JSON.stringify(cands.map((c) => c.dictKey))})`);
    }
    this.emit(`${helper.js}(${[...tdArgs, ...tsArgs, selfLocCode].join(", ")});`);
  }

  private emitStructInvariantHelper(helper: StructInvHelperInfo): void {
    const s = helper.decl;
    const tps = s.typeParams;
    const dicts = tps.map((_, i) => `__td${i}`);
    const tsParams = [...helper.typeSetParams.keys()].map((name) => `__ts_${ident(name)}`);
    const savedFile = this.file;
    const savedCurFnDecl = this.curFnDecl;
    const savedImplSelf = this.implSelf;
    const savedImplTps = this.implTps;
    const savedBoundary = this.pushFreshFnBoundary();
    const mark = this.lines.length;
    const savedIndent = this.indent;
    this.file = s.span.file;
    this.curFnDecl = null;
    this.implTps = tps;
    const dk = this.declKeys.get(s);
    this.implSelf = {
      kind: "TypeName",
      path: [helper.name],
      segArgs: [tps.map((tp): TypeExpr => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: tp.span }))],
      ...(dk !== undefined ? { declKey: dk, declSegs: 1 } : {}),
      span: s.span,
    };
    try {
      this.open(`function ${helper.js}(${[...dicts, ...tsParams, "$self"].join(", ")})`);
      const d0 = `$d${this.tmpN++}`;
      const smark = `$sm${this.tmpN++}`;
      const st = this.site(s.span);
      this.emit(`const ${d0} = rt.depth;`);
      this.emit(`const ${smark} = rt.stackMark();`);
      this.emit(`rt.enter(true);`);
      this.pushScope();
      this.fn = {
        fallible: false,
        ret: null,
        d0,
        smark,
        ensures: [],
        olds: new Map(),
        typeParams: tps.map((tp) => tp.name),
        typeSetParams: helper.typeSetParams,
        emittedTsMaps: new Map(),
        ...this.buildFnGcFields(null, null, null),
      };
      const selfJs = this.bind("self");
      this.declTypes.set(selfJs, this.implSelf);
      this.bindConcreteTypes.set(selfJs, helper.name);
      this.emit(`const ${selfJs} = rt.decl("self", $self, false, ${st});`);
      for (const inv of helper.invExprs) {
        const invSt = this.site(inv.span);
        const m = `$m${this.tmpN++}`;
        this.emit(`const ${m} = rt.tmark();`);
        const t = this.gv(inv);
        this.open(`if (!rt.truth(${t}, ${invSt}))`);
        this.emit(`rt.unwindTo(${d0}, ${invSt});`);
        this.emit(`rt.stackRestore(${smark}, ${invSt});`);
        this.emit(`throw new J.Fault("CONTRACT_VIOLATION", "invariant 不成立", ${invSt});`);
        this.close();
        this.emit(`rt.tend(${m}, ${invSt});`);
      }
      this.emit(`rt.unwindTo(${d0}, ${st});`);
      this.emit(`rt.stackRestore(${smark}, ${st});`);
      this.popScope();
      this.close();
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      this.lines.length = mark;
      this.indent = savedIndent;
      const why = `${helper.name} invariant：${e.message}（${e.span.file}:${e.span.startLine}）`;
      this.unsupported.push(why);
      this.emit(`function ${helper.js}() { throw new J.Unrunnable(${JSON.stringify(why)}); }`);
    } finally {
      this.file = savedFile;
      this.curFnDecl = savedCurFnDecl;
      this.implSelf = savedImplSelf;
      this.implTps = savedImplTps;
      this.popFnBoundary(savedBoundary);
    }
  }

  private rootIdentOf(e: Expr): string | null {
    if (e.kind === "IdentExpr") return e.name;
    if (e.kind === "FieldExpr") return this.rootIdentOf(e.target);
    return null;
  }

  private exprTypeSetParam(e: Expr): string | null {
    if (this.fn === null || this.fn.typeSetParams.size === 0) return null;
    // 关闭 D440：优先信任检查器注解 e.ty（如 x: T 调 x.leading_zeros() 返回固定标量 isize，绝非 T），
    // 杜绝沿 CallExpr.callee.target 盲目反推接收者类型集形参导致错型强制转换
    const annTy = this.tyOf(e);
    if (annTy !== null) return this.bareTypeSetParam(annTy);
    switch (e.kind) {
      case "IdentExpr": {
        if (e.declKey !== undefined) return null;
        const js = this.lookup(e.name);
        return js !== null ? (this.bindTypeSetParams.get(js) ?? null) : null;
      }
      case "UnaryExpr":
        return e.op === "-" || e.op === "~" ? this.exprTypeSetParam(e.operand) : null;
      case "BinaryExpr":
        if (["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>"].includes(e.op)) {
          return this.exprTypeSetParam(e.left) ?? this.exprTypeSetParam(e.right);
        }
        return null;
      case "CastExpr":
        return !e.checked ? this.bareTypeSetParam(e.toType) : null;
      case "FieldExpr":
        if (
          e.target.kind === "IdentExpr" &&
          this.lookup(e.target.name) === null &&
          this.fn.typeSetParams.has(e.target.name) &&
          e.name !== "BITS"
        ) {
          return e.target.name;
        }
        return null;
      case "CallExpr":
        if (e.callee.kind === "FieldExpr") {
          const cf = e.callee;
          if (
            cf.target.kind === "IdentExpr" &&
            this.lookup(cf.target.name) === null &&
            this.fn.typeSetParams.has(cf.target.name)
          ) {
            return cf.target.name;
          }
          // 未定型（--unchecked）回退（设计卡 FC-5）：若方法在类型集候选内建表里返回非 Self 类型（固定标量如 leading_zeros -> isize，或元组如 widening_mul/overflowing_*），不归为类型集形参
          const recvTs = this.exprTypeSetParam(cf.target);
          if (recvTs !== null) {
            const cands = this.fn.typeSetParams.get(recvTs);
            if (cands !== undefined && cands.length > 0) {
              const allNonSelfRet = cands.every((cand) => {
                const bm = BUILTIN_METHODS.get(`${cand.head}.${cf.name}`);
                return (
                  bm !== undefined &&
                  (bm.sig.ret === null ||
                    bm.sig.ret.kind !== "name" ||
                    (bm.sig.ret.name !== cand.head && bm.sig.ret.name !== "Self"))
                );
              });
              if (allNonSelfRet) return null;
            }
          }
          return recvTs;
        }
        return null;
      default:
        return null;
    }
  }

  private exprConcreteType(e: Expr, allowUntypedLit = true): string | null {
    const sc = this.exprScalar(e);
    if (sc !== null) return sc === "isize" ? "i64" : sc === "usize" ? "u64" : sc;
    switch (e.kind) {
      case "LiteralExpr":
        if (!allowUntypedLit) return null;
        if (e.litKind === "int") return "i64";
        if (e.litKind === "float") return "f64";
        if (e.litKind === "bool") return "bool";
        if (e.litKind === "char") return "char";
        if (e.litKind === "string") return "literal";
        return null;
      case "InterpStringExpr":
        return e.slots.length === 0 ? "literal" : "String";
      case "IdentExpr": {
        if (e.declKey !== undefined) return null;
        const js = this.lookup(e.name);
        return js !== null ? (this.bindConcreteTypes.get(js) ?? null) : null;
      }
      case "ConstructExpr":
        if (e.head.kind === "ScalarHead") return e.head.name;
        if (e.head.kind === "RecordHead") return this.resolveOwnerName(nomName(e.head.type));
        return null;
      case "UnaryExpr":
        return e.op === "-" || e.op === "~" ? this.exprConcreteType(e.operand, allowUntypedLit) : null;
      case "BinaryExpr":
        if (["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>"].includes(e.op)) {
          return (
            this.exprConcreteType(e.left, false) ??
            this.exprConcreteType(e.right, false) ??
            (allowUntypedLit ? (this.exprConcreteType(e.left, true) ?? this.exprConcreteType(e.right, true)) : null)
          );
        }
        return null;
      default:
        return null;
    }
  }

  private exprScalar(e: Expr): string | null {
    switch (e.kind) {
      case "IdentExpr": {
        if (e.declKey !== undefined) {
          const k = this.consts.get(unameOfKey(e.declKey));
          return k !== undefined ? this.scalarOf(k.decl.type) : null;
        }
        const js = this.lookup(e.name);
        return js !== null ? (this.bindScalars.get(js) ?? null) : null;
      }
      case "ConstructExpr":
        return e.head.kind === "ScalarHead" ? e.head.name : null;
      case "CastExpr":
        return !e.checked ? this.scalarOf(e.toType) : null;
      case "UnaryExpr":
        return e.op === "-" || e.op === "~" ? this.exprScalar(e.operand) : null;
      case "BinaryExpr":
        if (["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>"].includes(e.op)) {
          return this.exprScalar(e.left) ?? this.exprScalar(e.right);
        }
        return null;
      case "FieldExpr":
        if (e.target.kind === "IdentExpr" && this.lookup(e.target.name) === null && SCALARS.has(e.target.name) && e.name !== "BITS") {
          return e.target.name;
        }
        return null;
      case "CallExpr":
        if (
          e.callee.kind === "FieldExpr" &&
          e.callee.target.kind === "IdentExpr" &&
          this.lookup(e.callee.target.name) === null &&
          SCALARS.has(e.callee.target.name) &&
          (e.callee.name === "from_bits" || e.callee.name === "from_le_bytes" || e.callee.name === "from_be_bytes")
        ) {
          return e.callee.target.name;
        }
        return null;
      default:
        return null;
    }
  }

  /** 构造泛型函数调用的字典、类型集候选序号 `__ts_T`（含子集转发 `__map[__ts_U]`）与实参并生成调用代码 */
  /** R7-B2：缺注解/发不出的泛型调用按 fail-closed 发射 unrunnable，不回退按值猜字典 */
  /**
   * TEMP(D78 待验收线登记): `rt.extern` 桩的结果临时。jrt 对外部函数只有返回 void 的桩，在它之上取成员、下标、调方法的程序不可执行（记 unrunnable，不记 illtyped）。
   * 在 gen 里按临时名追踪是临时措施；根本解法是 `rt.extern` 返回“外部不透明值”哨兵、jrt 在消费它时抛 Unrunnable（随阶段 4 的外部成员实现一并做），届时删掉这张表。
   */
  private readonly externTmps = new Set<string>();
  private externResult(code: string): string {
    this.externTmps.add(code);
    return code;
  }
  private extValueUse(): string {
    return this.unr("外部成员值（蓝图不可用）上的成员访问不可执行");
  }
  private unr(why: string): string {
    return this.tmp(`(() => { throw new J.Unrunnable(${JSON.stringify(why)}); })()`);
  }

  /** R7-B2：检查器注解的一个泛型实参 → 运行期字典/常量值 JS 代码；发不出返回 null；S2.6-3 注入 td.gcDesc（FC-6） */
  private dictCode(t: TypeExpr, allowed: readonly string[] | null, st: string): string | null {
    if (t.kind === "TypeConstArg") {
      // 台账 D217：编译期可求值的常量实参（含关联常量 Lim.MAX）直接发整数字面量，避免把类型名 Lim 当运行期变量求值
      const cv = this.evalConstExpr(t.expr);
      if (cv !== null) return `rt.int(${cv}n, "isize")`;
      return `rt.int(rt.val(${this.gp(t.expr).code}, ${st}).v, "isize")`;
    }
    // 裸外层形参（含常量位）：直取当前函数的 __td 槽——类型位槽存 TypeDict、常量位槽存 IntV。
    // R9-B2：`heap T` 不是裸形参——字典须代表实参本身（`heap T` 的 typeid 与 `T` 不同），走下方 TypeRef
    const tpIdx = t.kind === "TypeRef" ? -1 : this.bareTypeParamIdx(t);
    if (tpIdx >= 0) {
      return allowed === null ? `__td${tpIdx}` : `rt.withAllowed(__td${tpIdx}, ${JSON.stringify(allowed)})`;
    }
    // R9-B2：先展泛型别名（`AG<u8>` → `W<u8>`），字典名与携带的具体类型都按真实主体
    const r = this.resolveTypeFull(t);
    const wrapGc = (code: string): string => {
      if (this.gcState.lower === null || this.gcState.lower.typeTable.length <= 1) return code;
      const gcIdx = this.gcState.lower.lookupTypeIdx(r, this.curAllTypeParams());
      return `J.withGcDesc(${code}, ${gcIdx})`;
    };
    const al = allowed === null ? ", null" : `, ${JSON.stringify(allowed)}`;
    // R9-B2：每个复合字典都带一阶类型模板，jrt 代入子字典的具体类型后经 typeQuery
    // （= 静态 sizeof/typeid 的 evalLayout/evalTypeId）求布局与 typeid
    const tm = (nm: string | null): string => `, null, ${JSON.stringify(dictTmpl(r, nm))}`;
    switch (r.kind) {
      case "TypeName": {
        // 关闭 D421：泛型形参上的抽象关联类型投影（如 `T.Unsigned` / `X.Inner` / `T.A.B`）在运行期经 rt.dictOfAssoc 逐跳解引用为真实 TypeDict
        if (isAbstractAssocProj(r)) {
          const headTpIdx = this.fn?.typeParams.indexOf(r.path[0]!) ?? -1;
          if (headTpIdx >= 0) {
            let expr = `__td${headTpIdx}`;
            for (let i = 1; i < r.path.length; i++) {
              const rawTraitKey = i === 1 ? (r.projTrait ?? null) : null;
              const traitKey =
                rawTraitKey !== null && !rawTraitKey.includes(":") && this.traits.has(rawTraitKey)
                  ? (this.declKeys.get(this.traits.get(rawTraitKey)!) ?? rawTraitKey)
                  : rawTraitKey;
              expr = `rt.dictOfAssoc(${expr}, ${JSON.stringify(r.path[i]!)}, ${JSON.stringify(traitKey)}, ${st})`;
            }
            if (allowed !== null) expr = `rt.withAllowed(${expr}, ${JSON.stringify(allowed)})`;
            return wrapGc(expr);
          }
          return null;
        }
        // 失败关闭（D414/FC-11）：经 resolveTypeFull 归约后仍残留未归约具体关联投影时返回 null，严禁静默退化到宿主名
        if (isConcreteAssocProj(r)) return null;
        const nm = this.resolveOwnerName(nomName(r));
        const targs = r.segArgs[r.segArgs.length - 1] ?? [];
        if (targs.length > 0) {
          const codes = targs.map((a) => this.dictCode(a, null, st));
          if (codes.some((x) => x === null)) return null;
          return wrapGc(`rt.dictOfInst(${JSON.stringify(nm)}, [${codes.join(", ")}], ${st}${al}${tm(nm)})`);
        }
        // D395 / P39-1：泛型实参位置的具名常量（const K / Lim.SZ / m.K）解析为运行期 isize 常量值
        if (
          !SCALARS.has(nm) &&
          !this.structs.has(nm) &&
          !this.enums.has(nm) &&
          nm !== "String" && nm !== "str" && nm !== "literal" && nm !== "AnyError" && nm !== "BumpArena" && nm !== "void" && nm !== "never"
        ) {
          const ce = constArgToExpr(r);
          if (ce !== null) {
            const cv = this.evalConstExpr(ce);
            if (cv !== null) return `rt.int(${cv}n, "isize")`;
          }
        }
        return wrapGc(`rt.dictOfType(${JSON.stringify(nm)}, ${st}${al})`);
      }
      case "TypeArray": {
        const el = this.dictCode(r.elem, null, st);
        if (el === null) return null;
        const len = r.lenExpr !== undefined
          ? `rt.val(${this.gp(r.lenExpr).code}, ${st}).v`
          : `${r.len !== "" ? BigInt(r.len.replaceAll("_", "")) : 0n}n`;
        return wrapGc(`rt.dictOfArr(${len}, ${el}, ${st}${al})`);
      }
      case "TypeSlice": {
        const el = this.dictCode(r.elem, null, st);
        if (el === null) return null;
        return wrapGc(`rt.dictOfInst(${r.mutable === true ? '"mut []"' : '"[]"'}, [${el}], ${st}${al}${tm(null)})`);
      }
      case "TypeTuple": {
        const codes = r.items.map((i) => this.dictCode(i, null, st));
        if (codes.some((x) => x === null)) return null;
        return wrapGc(`rt.dictOfInst("tup", [${codes.join(", ")}], ${st}${al}${tm(null)})`);
      }
      case "TypeFn": {
        const codes = r.params.map((p) => this.dictCode(p, null, st));
        if (codes.some((x) => x === null)) return null;
        const ret = r.ret !== null ? this.dictCode(r.ret.type, null, st) : null;
        if (r.ret !== null && ret === null) return null;
        const head = fnDictHead(r.paramModes, r.ret !== null ? canonicalErrorSpecKey(r.ret.error, this.rawTypeAliases) : null);
        return wrapGc(`rt.dictOfInst(${JSON.stringify(head)}, [${[...codes, ...(ret !== null ? [ret] : [])].join(", ")}], ${st}${al}${tm(null)})`);
      }
      case "TypeNullable": {
        const inn = this.dictCode(r.inner, null, st);
        if (inn === null) return null;
        return wrapGc(`rt.dictOfInst("T?", [${inn}], ${st}${al}${tm(null)})`);
      }
      case "TypeResult": {
        const okCode = this.dictCode(r.ok, null, st);
        if (okCode === null) return null;
        const errKey = canonicalErrorSpecKey(r.error, this.rawTypeAliases) ?? "AnyError";
        return wrapGc(`rt.dictOfInst(${JSON.stringify(resDictHead(errKey))}, [${okCode}], ${st}${al}${tm(null)})`);
      }
      case "TypeDyn": {
        const trName = this.resolveOwnerName(nomName(r.target));
        const head = dynDictHead(r.mode === "mut", trName);
        const targs = lastTypeArgs(r.target);
        if (targs.length > 0) {
          const codes = targs.map((a) => this.dictCode(a, null, st));
          if (codes.some((x) => x === null)) return null;
          return wrapGc(`rt.dictOfInst(${JSON.stringify(head)}, [${codes.join(", ")}], ${st}${al}${tm(trName)})`);
        }
        return wrapGc(`rt.dictOfType(${JSON.stringify(head)}, ${st}${al}, ${JSON.stringify(dictTmpl(r, trName))})`);
      }
      case "TypeRef": {
        // `heap T` 之外：句柄、guard（S2.2-3）、托管堆引用（S2.4-3）与 Arena 胖指针（D322）。
        // 字典头按构造器与修饰区分（`handle` / `handle(own)` / `borrow` / `borrow(mut)` / `gc` / `gc(weak)` / `arena` / `arena(mut)`），
        // 类型指纹与布局由模板经 typeQuery 求（求不出时读取处报不可执行，不给兜底值）
        if (r.ctor !== "heap" && r.ctor !== "handle" && r.ctor !== "borrow" && r.ctor !== "gc" && r.ctor !== "arena" && r.ctor !== "raw") return null;
        const inn = this.dictCode(r.inner, null, st);
        if (inn === null) return null;
        const head = refDictHead(r.ctor, r.params);
        return wrapGc(`rt.dictOfInst(${JSON.stringify(head)}, [${inn}], ${st}${al}${tm(null)})`);
      }
      default:
        return null;
    }
  }

  /** 注解的方法层/impl 层实参 → 前导字典代码数组；任一位发不出返回 null */
  private dictList(
    tps: readonly TypeParam[],
    args: readonly TypeExpr[],
    st: string,
  ): string[] | null {
    const out: string[] = [];
    for (let i = 0; i < tps.length; i++) {
      const allowed = this.allowedMethodsForTypeParam(tps[i]!);
      const c = this.dictCode(args[i]!, allowed, st);
      if (c === null) return null;
      out.push(c);
    }
    return out;
  }

  private emitGenericFnCall(f: FnInfo, e: Extract<Expr, { kind: "CallExpr" }>, st: string, want: TypeExpr | null = null): string {
    const blueprint = this.contracts.get(f.owner === null ? (f.key ?? f.decl.name) : `${f.owner}.${f.decl.name}`);
    const sinkKind = stdFmtSinkKindOf(f.decl, blueprint);
    if (sinkKind !== null && e.args.length === 2 && e.args[1]!.value.kind === "InterpStringExpr") {
      const interp = e.args[1]!.value;
      const slotMark = `$sm${this.tmpN++}`;
      this.emit(`const ${slotMark} = rt.tmark();`);
      // ① 第一阶段：按左到右先求值全部插值槽（在取得 mut out 之前，确保 f"len={sb.len()}" 读到写入前长度且无独占冲突）
      const evalSlots: { readonly sv: string; readonly sst: string; readonly scArg: string }[] = [];
      for (let i = 0; i < interp.slots.length; i++) {
        const slot = interp.slots[i]!;
        const sst = this.site(slot.span);
        const sc = this.scalarOf(this.tyOf(slot)) ?? this.exprScalar(slot);
        const scArg = sc === "f32" ? `, "f32"` : "";
        const sv = this.gplace(slot);
        evalSlots.push({ sv, sst, scArg });
      }
      // ② 第二阶段：取得 out: mut dyn FmtWrite 并顺序流式写出
      const guardVars: string[] = [];
      const reserveVars: string[] = [];
      const exclMark = this.emitExclMark();
      const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
      const dynVar = e.args[0]!.mode === "mut" ? `$cg${this.tmpN++}` : null;
      if (dynVar !== null) this.emit(`const ${dynVar} = [];`);
      const outArg = this.tmp(this.argByParam(e.args[0]!, f.decl.params[0]?.type ?? null, guardVars, dynVar, reserveVars, mutRefreshSlots));
      const savedOut = this.lines.length;
      const sr = `$sr${this.tmpN++}`;
      this.emit(`let ${sr} = rt.ok(undefined);`);
      const p0 = interp.parts[0] ?? "";
      if (p0.length > 0) {
        this.emit(`${sr} = rt.fmtWriteStr(${outArg}, ${JSON.stringify(p0)}, ${st});`);
      }
      for (let i = 0; i < evalSlots.length; i++) {
        const es = evalSlots[i]!;
        this.open(`if (${sr}.ok)`);
        this.emit(`${sr} = rt.fmtDisplay(${es.sv}, ${outArg}, ${es.sst}${es.scArg});`);
        this.close();
        const pi = interp.parts[i + 1] ?? "";
        if (pi.length > 0) {
          this.open(`if (${sr}.ok)`);
          this.emit(`${sr} = rt.fmtWriteStr(${outArg}, ${JSON.stringify(pi)}, ${st});`);
          this.close();
        }
      }
      if (sinkKind === "writeln") {
        this.open(`if (${sr}.ok)`);
        this.emit(`${sr} = rt.fmtWriteStr(${outArg}, "\\n", ${st});`);
        this.close();
      }
      const emittedLines = this.lines.splice(savedOut);
      const outRes = this.wrapEmittedLinesWithGuards(emittedLines, sr, guardVars, dynVar, st, reserveVars, [], mutRefreshSlots, exclMark);
      this.emit(`rt.tend(${slotMark}, ${st});`);
      return outRes;
    }
    const tps = this.effectiveTypeParams(f.decl, blueprint);
    const guardVars: string[] = [];
    const reserveVars: string[] = [];
    const exclMark = this.emitExclMark();
    const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
    const dynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
    if (dynVar !== null) this.emit(`const ${dynVar} = [];`);
    const args = e.args.map((a, i) => this.argByParam(a, f.decl.params[i]?.type ?? null, guardVars, dynVar, reserveVars, mutRefreshSlots));
    if (tps.length === 0) return this.wrapCallWithGuards(`${f.js}(${args.join(", ")})`, guardVars, dynVar, st, reserveVars, [], mutRefreshSlots, exclMark);
    const lead = this.genericFnLead(f, tps, e, st);
    if (typeof lead === "string") {
      this.emitReleaseExclFrom(exclMark);
      if (guardVars.length > 0 || dynVar !== null) this.emit(`rt.dropTempCells(${this.guardListCode(guardVars, dynVar)}, ${st});`);
      return lead;
    }
    return this.wrapCallWithGuards(`${f.js}(${[...lead, ...args].join(", ")})`, guardVars, dynVar, st, reserveVars, [], mutRefreshSlots, exclMark);
  }

  /** R7-B2 / R9-M5：泛型自由函数的前导 `[__td…, __ts…]`——字典只来自检查器注解（调用点或作值点），
      无注解/长度不符按 fail-closed 返回 unrunnable 代码 */
  private genericFnLead(f: FnInfo, tps: readonly TypeParam[], e: Expr, st: string): string[] | string {
    const n = e.inst?.call ?? null;
    if (n === null || n.dictArgs.length < tps.length) {
      return this.unr(`泛型函数 ${f.decl.name} 缺检查器实例化注解`);
    }
    const dicts: string[] = [];
    const tsArgs: string[] = [];
    for (const [ti, tp] of tps.entries()) {
      const code = this.dictCode(n.dictArgs[ti]!, this.allowedMethodsForTypeParam(tp), st);
      if (code === null) return this.unr(`泛型函数 ${f.decl.name} 的第 ${ti + 1} 个泛型实参无法发射字典`);
      const dc = this.tmp(code);
      dicts.push(dc);
      const tsArg = this.tsIndexArg(n.dictArgs[ti]!, tp, dc);
      if (tsArg !== null) tsArgs.push(tsArg);
    }
    return [...dicts, ...tsArgs];
  }

  /**
   * 类型集见证序号实参：注解实参是外层类型集形参时发静态子集转发表
   * `__map_U_T = [i…]` + `__map_U_T[__ts_U]`（P-17 §2.4）；其余按运行期字典名折算。
   */
  private tsIndexArg(argTy: TypeExpr, tp: TypeParam, dc: string): string | null {
    const cands = this.getTypeParamCandidates(tp);
    if (cands === null) return null;
    const inner = argTy.kind === "TypeRef" && argTy.ctor === "heap" ? argTy.inner : argTy;
    const callerTs = inner.kind === "TypeName" && inner.path.length === 1
      && (inner.segArgs[0]?.length ?? 0) === 0 && this.fn !== null
      && this.fn.typeSetParams.has(inner.path[0] ?? "")
      ? inner.path[0]!
      : null;
    if (callerTs !== null) {
      const callerCands = this.fn!.typeSetParams.get(callerTs) ?? [];
      const mapIndices = callerCands.map((c) => Math.max(0, cands.findIndex((x) => x.sortKey === c.sortKey)));
      const mapKey = `${callerTs}->${tp.name}:${mapIndices.join(",")}`;
      let mapVar = this.fn!.emittedTsMaps.get(mapKey);
      if (mapVar === undefined) {
        const suffix = this.fn!.emittedTsMaps.size > 0 ? `_${this.fn!.emittedTsMaps.size}` : "";
        mapVar = `__map_${ident(callerTs)}_${ident(tp.name)}${suffix}`;
        this.emit(`const ${mapVar} = [${mapIndices.join(", ")}];`);
        this.fn!.emittedTsMaps.set(mapKey, mapVar);
      }
      return `${mapVar}[__ts_${ident(callerTs)}]`;
    }
    return `rt.tsIndexOfName(${dc}.name, ${JSON.stringify(cands.map((c) => c.dictKey))})`;
  }

  /** R7-B2：静态可解析的泛型方法直接调 `M_owner_m` 发射体——字典全部取自检查器注解
      （impl 层在前、方法层在后）；方法无类型形参时返回 null 走 rt.call 分派。 */
  /** 设计卡 FC-R3-4 + R2p：从检查器 CallInst 生成 jrt DispatchHint 对象字面量（透传 providerFn、pkgId、traitKey） */
  private dispatchHintCode(inst: CallInst | undefined | null): string | null {
    const parts: string[] = [];
    if (inst?.providerFn !== undefined && inst.providerFn !== "") {
      parts.push(`providerFn: ${JSON.stringify(inst.providerFn)}`);
    }
    if (inst !== undefined && inst !== null && inst.traitDeclKey !== undefined) {
      if (inst.implModKey !== undefined && inst.implModKey !== "") {
        parts.push(`modKey: ${JSON.stringify(inst.implModKey)}`);
        const pId = splitPkgModKey(inst.implModKey).pkgId;
        if (pId !== "") parts.push(`pkgId: ${JSON.stringify(pId)}`);
      }
      parts.push(`traitKey: ${JSON.stringify(inst.traitDeclKey)}`);
      return `{${parts.join(", ")}}`;
    }
    if (this.curModKey !== "" && this.curModKey !== "<main>") {
      parts.push(`modKey: ${JSON.stringify(this.curModKey)}`);
      const pId = splitPkgModKey(this.curModKey).pkgId;
      if (pId !== "") parts.push(`pkgId: ${JSON.stringify(pId)}`);
      return `{${parts.join(", ")}}`;
    }
    return parts.length > 0 ? `{${parts.join(", ")}}` : null;
  }

  /** 设计卡 FC-R3-4 + R2p：优先按 providerFn 精确命中，再按 (traitDeclKey, implModKey, implId) 收窄 */
  private pickMethodInfo(infos: readonly FnInfo[] | undefined, note: CallInst | null | undefined): FnInfo | undefined {
    if (infos === undefined || infos.length === 0) return undefined;
    if (note?.providerFn !== undefined) {
      const byPf = infos.filter((i) => i.providerFn === note.providerFn);
      if (byPf.length === 1) return byPf[0];
      if (byPf.length > 1) {
        if (note.implId !== undefined && note.implId !== "") {
          const byId = byPf.filter((i) => i.implId === note.implId);
          if (byId.length === 1) return byId[0];
        }
        return byPf[0];
      }
    }
    let pool: readonly FnInfo[] = infos;
    if (note?.traitDeclKey !== undefined) {
      if (note.traitDeclKey === null) {
        const inh = infos.filter((i) => i.traitDeclKey === null);
        const byMod =
          note.implModKey !== undefined && note.implModKey !== ""
            ? inh.filter((i) => i.implModKey === note.implModKey)
            : [];
        pool = byMod.length > 0 ? byMod : inh;
      } else {
        const tk = note.traitDeclKey;
        const byTrait = infos.filter((i) => i.traitDeclKey === tk && i.viaDefault !== true);
        if (byTrait.length > 0) {
          const byMod =
            note.implModKey !== undefined && note.implModKey !== ""
              ? byTrait.filter((i) => i.implModKey === note.implModKey)
              : [];
          pool = byMod.length > 0 ? byMod : byTrait;
        } else {
          const def = infos.filter((i) => i.traitDeclKey === tk && i.viaDefault === true);
          const byMod =
            note.implModKey !== undefined && note.implModKey !== ""
              ? def.filter((i) => i.implModKey === note.implModKey)
              : [];
          pool = byMod.length > 0 ? byMod : def;
        }
      }
    } else {
      const curPkg = splitPkgModKey(this.curModKey).pkgId;
      const vis = infos.filter((i) => {
        if (i.traitDeclKey !== null) return true;
        if (i.decl.vis === "pub") return true;
        if ((i.implModKey ?? "") === this.curModKey) return true;
        if (i.decl.vis === "pkg" && curPkg !== "" && splitPkgModKey(i.implModKey ?? "").pkgId === curPkg) return true;
        return false;
      });
      pool = vis.length > 0 ? vis : infos;
    }
    if (note?.implId !== undefined && note.implId !== "") {
      const byId = pool.filter((i) => i.implId === note.implId);
      if (byId.length === 1) return byId[0];
      if (byId.length === 0) {
        const fallbackById = infos.filter((i) => i.implId === note.implId);
        if (fallbackById.length === 1) return fallbackById[0];
      }
    }
    return pool.length === 1 ? pool[0] : undefined;
  }

  private emitGenericMethodCall(
    c: Extract<Expr, { kind: "FieldExpr" }>,
    e: Extract<Expr, { kind: "CallExpr" }>,
    recv: string | null,
    args: readonly string[],
    st: string,
    want: TypeExpr | null,
    staticOwner: string | null,
  ): string | null {
    let key: string | null = staticOwner;
    const note = e.inst?.call ?? null;
    if (key === null) {
      let recvTy = this.resolveType(note?.recvTy ?? this.tyOf(c.target));
      if (recvTy?.kind === "TypeRef" && (recvTy.ctor === "heap" || (isStrongGc(recvTy) && !isGcRefBuiltinMethod(c.name)))) {
        recvTy = this.resolveType(recvTy.inner);
      }
      key =
        recvTy?.kind === "TypeName"
          ? this.resolveOwnerName(nomName(recvTy))
          : recvTy?.kind === "TypeSlice"
            ? (recvTy.mutable === true && this.methods.get("mut []")?.get(c.name) !== undefined ? "mut []" : "[]")
            : recvTy?.kind === "TypeArray"
              ? "arr"
              : null;
    }
    if (key === null) return null;
    const infos = this.methods.get(key)?.get(c.name);
    if (infos === undefined || infos.length === 0) return null;
    // R8 / 设计卡 FC-R3-4：优先按 (traitDeclKey, implModKey) 与 implId 静态定位发射体——杜绝「检查器证 impl A、生成器发 impl B」
    const info = this.pickMethodInfo(infos, note);
    if (info === undefined) return null;
    const m = info.decl;
    const implTps = info.implDecl !== undefined ? this.implTypeParamsOf(info.implDecl) : [];
    // dyn/bound 注解（recvDicts）不走直发
    if (note !== null && note.recvDicts) return null;
    // 全具体的非泛型方法：运行期模式分派即可（保持 rt.call 路径）
    if (note === null || (m.typeParams.length === 0 && implTps.length === 0 && note.implId === undefined)) return null;
    if (note.dictArgs.length < m.typeParams.length || note.implArgs.length < implTps.length) {
      if (m.typeParams.length === 0 && implTps.length === 0) return null;
      return this.unr(`泛型方法 ${key}.${c.name} 的注解实参元数不符（${note.implArgs.length}+${note.dictArgs.length} < ${implTps.length}+${m.typeParams.length}）`);
    }
    const implDicts = this.dictList(implTps, note.implArgs, st);
    const mDicts = this.dictList(m.typeParams, note.dictArgs, st);
    if (implDicts === null || mDicts === null) {
      if (m.typeParams.length === 0 && implTps.length === 0) return null;
      return this.unr(`泛型方法 ${key}.${c.name} 的注解实参无法发射字典`);
    }
    const implTmps = implDicts.map((d) => this.tmp(d));
    const mTmps = mDicts.map((d) => this.tmp(d));
    const tsArgs: string[] = [];
    for (const [ti, tp] of implTps.entries()) {
      const tsArg = this.tsIndexArg(note.implArgs[ti]!, tp, implTmps[ti]!);
      if (tsArg !== null) tsArgs.push(tsArg);
    }
    for (const [ti, tp] of m.typeParams.entries()) {
      const tsArg = this.tsIndexArg(note.dictArgs[ti]!, tp, mTmps[ti]!);
      if (tsArg !== null) tsArgs.push(tsArg);
    }
    const lead = recv !== null ? [recv] : [];
    return this.tmp(`${info.js}(${[...implTmps, ...mTmps, ...tsArgs, ...lead, ...args].join(", ")})`);
  }

  /** R7-B2：调用点注解的方法层字典 → `[dict, …]` 代码；无注解返回 null（调用方按情形决定走原路径或 unrunnable） */
  private callDicts(e: Expr, st: string): string | null {
    const n = e.inst?.call ?? null;
    if (n === null || n.dictArgs.length === 0) return null;
    const codes = n.dictArgs.map((a) => this.dictCode(a, null, st));
    if (codes.some((x) => x === null)) return `(() => { throw new J.Unrunnable("泛型方法注解实参无法发射字典"); })()`;
    return `[${codes.join(", ")}]`;
  }

  /** R7-B2：静态直发路径的 __td 序前导字典（impl 层在前、方法层在后）；无注解返回 null */
  private callLead(e: Expr, st: string): string | null {
    const n = e.inst?.call ?? null;
    if (n === null || n.recvDicts) return null;
    const all = [...n.implArgs, ...n.dictArgs];
    if (all.length === 0) return null;
    const codes = all.map((a) => this.dictCode(a, null, st));
    if (codes.some((x) => x === null)) return `(() => { throw new J.Unrunnable("泛型调用注解实参无法发射字典"); })()`;
    return `[${codes.join(", ")}]`;
  }

  /** R7-B2：构造点注解的属主实参 → 值的实例字典数组代码；无注解返回 null（调用方决定兜底） */
  private ctorDicts(e: Expr, st: string): string | null {
    const n = e.inst?.ctor ?? null;
    if (n === null) return null;
    const codes = n.map((a) => this.dictCode(a, null, st));
    if (codes.some((x) => x === null)) return `(() => { throw new J.Unrunnable("泛型构造注解实参无法发射字典"); })()`;
    return `[${codes.join(", ")}]`;
  }

  private call(e: Extract<Expr, { kind: "CallExpr" }>, want: TypeExpr | null = null): string {
    const st = this.site(e.span);
    const c = e.callee;
    // 关闭 D415：任意深度的已解析模块限定函数调用（如 `std.cmp.min(...)` / `std.mem.swap(...)` / `a.b.c.f(...)`）
    // 统一经 resolver 写入的 `c.declKey` 直接命中 `this.fns` 并走 `emitGenericFnCall`（将 `e` CallExpr 的实例化注解交给泛型前导）
    if (c.kind === "FieldExpr" && c.declKey !== undefined) {
      const modFn = this.fns.get(unameOfKey(c.declKey));
      if (modFn !== undefined) {
        return this.emitGenericFnCall(modFn, e, st, want);
      }
    }
    // 标准库实现体内 `__jn_mem_{swap,replace,take}` 内建原语（零硬编码模块路径字符串）；
    // 对单文件未装载依赖的内联测试，仅当 `c.declKey === undefined && !this.fns.has(name)` 且为未解析裸名/未装载导入别名时回退原语
    const intrinsicMem =
      c.kind === "IdentExpr" && this.lookup(c.name) === null && c.declKey === undefined
        ? stdMemIntrinsicOf(c.name, this.filePkgIds.get(this.file))
        : null;
    const isUnloadedMemFallback = (name: "swap" | "replace" | "take"): boolean => {
      if (this.fns.has(name)) return false;
      if (c.kind === "IdentExpr") return c.declKey === undefined && this.lookup(c.name) === null && c.name === name;
      if (c.kind === "FieldExpr" && c.declKey === undefined && c.name === name) {
        const root = this.rootIdentOf(c.target);
        return root !== null && this.lookup(root) === null && (this.importAliases.has(root) || this.importRoots.has(root));
      }
      return false;
    };
    if (intrinsicMem === "swap" || isUnloadedMemFallback("swap")) {
      const guardVars: string[] = [];
      const reserveVars: string[] = [];
      const exclMark = this.emitExclMark();
      const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
      const dynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
      if (dynVar !== null) this.emit(`const ${dynVar} = [];`);
      const a0 = e.args[0] !== undefined ? this.arg(e.args[0], guardVars, dynVar, reserveVars, mutRefreshSlots) : "undefined";
      const a1 = e.args[1] !== undefined ? this.arg(e.args[1], guardVars, dynVar, reserveVars, mutRefreshSlots) : "undefined";
      return this.wrapCallWithGuards(`rt.memSwap(${a0}, ${a1}, ${st})`, guardVars, dynVar, st, reserveVars, [], mutRefreshSlots, exclMark);
    }
    if (intrinsicMem === "replace" || isUnloadedMemFallback("replace")) {
      const guardVars: string[] = [];
      const reserveVars: string[] = [];
      const exclMark = this.emitExclMark();
      const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
      const dynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
      if (dynVar !== null) this.emit(`const ${dynVar} = [];`);
      const a0 = e.args[0] !== undefined ? this.arg(e.args[0], guardVars, dynVar, reserveVars, mutRefreshSlots) : "undefined";
      const a1 = e.args[1] !== undefined ? this.arg(e.args[1], guardVars, dynVar, reserveVars, mutRefreshSlots) : "undefined";
      return this.wrapCallWithGuards(`rt.memReplace(${a0}, ${a1}, ${st})`, guardVars, dynVar, st, reserveVars, [], mutRefreshSlots, exclMark);
    }
    if (intrinsicMem === "take" || isUnloadedMemFallback("take")) {
      const guardVars: string[] = [];
      const reserveVars: string[] = [];
      const exclMark = this.emitExclMark();
      const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
      const dynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
      if (dynVar !== null) this.emit(`const ${dynVar} = [];`);
      const a0 = e.args[0] !== undefined ? this.arg(e.args[0], guardVars, dynVar, reserveVars, mutRefreshSlots) : "undefined";
      return this.wrapCallWithGuards(`rt.memTake(${a0}, ${st})`, guardVars, dynVar, st, reserveVars, [], mutRefreshSlots, exclMark);
    }
    // 变体构造 E.V(a, b) 与关联函数 T.f(...)
    const staticOwner = c.kind === "FieldExpr" ? this.staticOwnerOf(c.target) : null;
    if (c.kind === "FieldExpr" && staticOwner !== null) {
      const rawOwner = staticOwner.raw;
      const owner = staticOwner.owner;
      // 类型形参、类型集、导入别名只会以标识符出现；模块限定的 `a.Box` 只可能是声明过的类型（台账 D66）
      const identOwner = c.target.kind === "IdentExpr" && c.target.declKey === undefined;
      const v = this.variants.get(`${owner}.${c.name}`) ?? this.variants.get(`${rawOwner}.${c.name}`);
      if (v !== undefined) {
        const enumDecl = this.enums.get(v.owner);
        const ctorArgs = e.inst?.ctor ?? null;
        const ps = e.args.map((a, i) => {
          const rawPt = v.tupleTypes?.[i] ?? null;
          const pt = enumDecl !== undefined && enumDecl.kind === "EnumDecl"
            ? this.substTypeParams(rawPt, enumDecl.typeParams, ctorArgs)
            : rawPt;
          return this.argOwned(a, pt);
        });
        // R7-B2：泛型枚举构造的实例字典（ctorInst），非泛型留 undefined
        const dd = this.ctorDicts(e, st);
        return this.tmp(`rt.enumv(${JSON.stringify(v.owner)}, ${JSON.stringify(v.name)}, [${ps.join(", ")}]${dd !== null ? `, ${dd}` : ""})`);
      }
      const tsStaticCands = identOwner ? this.fn?.typeSetParams.get(rawOwner) : undefined;
      if (tsStaticCands !== undefined && tsStaticCands.length > 0) {
        // 关闭 D442：类型集形参 `T.default()` 直接经运行期真实类型字典 `__td<tpIdx>` 分派，完整覆盖内建标量/isize/usize/容器与用户 impl Default
        const tsTpIdx = this.fn?.typeParams.indexOf(rawOwner) ?? -1;
        if (c.name === "default" && e.args.length === 0 && tsTpIdx >= 0) {
          return this.tmp(`rt.callStatic(__td${tsTpIdx}, "default", [], ${st})`);
        }
        const guardVars: string[] = [];
        const reserveVars: string[] = [];
        const exclMark = this.emitExclMark();
        const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
        const dynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
        if (dynVar !== null) this.emit(`const ${dynVar} = [];`);
        const rawArgs = e.args.map((a) => {
          const code = this.arg(a, guardVars, dynVar, reserveVars, mutRefreshSlots);
          return this.shouldDeferCallArg(a) ? code : this.tmp(code);
        });
        const args = e.args.some((a) => this.shouldDeferCallArg(a)) ? rawArgs.map((x) => this.tmp(x)) : rawArgs;
        return this.wrapActionWithGuards(
          () =>
            this.emitTypeSetSwitch(rawOwner, tsStaticCands, (cand) =>
              `rt.callStatic(${JSON.stringify(cand.head)}, ${JSON.stringify(c.name)}, [${args.join(", ")}], ${st})`,
            ),
          guardVars,
          dynVar,
          st,
          reserveVars,
          [],
          mutRefreshSlots,
          exclMark,
        );
      }
      const tpStaticIdx = identOwner ? this.fn?.typeParams.indexOf(rawOwner) ?? -1 : -1;
      if (tpStaticIdx >= 0) {
        const guardVars: string[] = [];
        const reserveVars: string[] = [];
        const exclMark = this.emitExclMark();
        const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
        const dynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
        if (dynVar !== null) this.emit(`const ${dynVar} = [];`);
        const args = e.args.map((a) => this.arg(a, guardVars, dynVar, reserveVars, mutRefreshSlots));
        // R7-B2：`T.f()` bound 关联函数——方法层字典走注解，impl 层字典由 td.instanceDicts 恢复，附 DispatchHint
        const dd = this.callDicts(e, st);
        const hint = this.dispatchHintCode(e.inst?.call);
        const extra = hint !== null ? `, ${dd ?? "undefined"}, ${hint}` : dd !== null ? `, ${dd}` : "";
        return this.wrapCallWithGuards(
          `rt.callBoundStatic(__td${tpStaticIdx}, ${JSON.stringify(c.name)}, [${args.join(", ")}], ${st}${extra})`,
          guardVars,
          dynVar,
          st,
          reserveVars,
          [],
          mutRefreshSlots,
          exclMark,
        );
      }
      if (
        this.structs.has(owner) ||
        this.enums.has(owner) ||
        SCALARS.has(owner) ||
        owner === "BumpArena" ||
        owner === "Vec" ||
        owner === "SlotBuf" ||
        owner === "InlineBuf" ||
        owner === "String" ||
        owner === "StringBuf" ||
        owner === "str" ||
        owner === "literal" ||
        this.methods.has(owner)
      ) {
        const guardVars: string[] = [];
        const reserveVars: string[] = [];
        const exclMark = this.emitExclMark();
        const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
        const dynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
        if (dynVar !== null) this.emit(`const ${dynVar} = [];`);
        const args = e.args.map((a, i) => this.argByParam(a, this.callArgParamType(c, i, owner, e.inst?.call), guardVars, dynVar, reserveVars, mutRefreshSlots));
        // R5-B3：静态解析出的泛型关联函数直接调 M_ 发射体（注解建字典）
        const savedS = this.lines.length;
        const directS = this.emitGenericMethodCall(c, e, null, args, st, want, owner);
        if (directS !== null) {
          const emittedLines = this.lines.splice(savedS);
          return this.wrapEmittedLinesWithGuards(emittedLines, directS, guardVars, dynVar, st, reserveVars, [], mutRefreshSlots, exclMark);
        }
        // R7-B2/R7-B5：关联函数前导字典（callInst 的 impl+方法层全序；Vec.new 等无 impl 实体的内建构造取 ctorInst）
        const dd = this.callLead(e, st);
        const statNote = e.inst?.call ?? null;
        const statInfos = this.methods.get(owner)?.get(c.name);
        const statInfo = this.pickMethodInfo(statInfos, statNote);
        const cd = dd ?? (statInfo === undefined ? this.ctorDicts(e, st) : null);
        const needsDicts = statInfo !== undefined && (statInfo.decl.typeParams.length > 0
          || (statInfo.implDecl !== undefined && this.implTypeParamsOf(statInfo.implDecl).length > 0));
        const statHint = this.dispatchHintCode(statNote);
        const dictCode = cd ?? (needsDicts ? this.unr(`泛型关联函数 ${owner}.${c.name} 缺检查器实例化注解`) : null);
        const idCode = statNote?.implId !== undefined ? JSON.stringify(statNote.implId) : null;
        let tailArgs = "";
        if (statHint !== null) {
          tailArgs = `, ${dictCode ?? "undefined"}, ${idCode ?? "undefined"}, ${statHint}`;
        } else if (idCode !== null) {
          tailArgs = `, ${dictCode ?? "undefined"}, ${idCode}`;
        } else if (dictCode !== null) {
          tailArgs = `, ${dictCode}`;
        }
        return this.wrapCallWithGuards(`rt.callStatic(${JSON.stringify(owner)}, ${JSON.stringify(c.name)}, [${args.join(", ")}], ${st}${tailArgs})`, guardVars, dynVar, st, reserveVars, [], mutRefreshSlots, exclMark);
      }
      if (identOwner && this.importAliases.has(rawOwner)) {
        const f = c.declKey !== undefined ? this.fns.get(unameOfKey(c.declKey)) : this.fns.get(c.name);
        if (f !== undefined) {
          return this.emitGenericFnCall(f, e, st, want);
        }
        // FFI-1（第 0 步核对补充 #7）：import c 桩返回 raw 指针在 jrt 下显式失败关闭（留 FFI-2）
        const callRetTy = this.resolveType(this.tyOf(e) ?? want ?? null);
        if (this.importCAliases.has(rawOwner) && callRetTy !== null && isRawOrNullableRaw(callRetTy)) {
          return this.unr(`import c 外部调用 ${rawOwner}.${c.name}() 返回 raw 指针，运行期求值留待 FFI-2 实现`);
        }
        const guardVars: string[] = [];
        const reserveVars: string[] = [];
        const exclMark = this.emitExclMark();
        const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
        const args = e.args.map((a) => this.arg(a, guardVars, null, reserveVars, mutRefreshSlots));
        return this.externResult(this.wrapCallWithGuards(`rt.extern(${JSON.stringify(`${rawOwner}.${c.name}`)}, [${args.join(", ")}], ${st})`, guardVars, null, st, reserveVars, [], mutRefreshSlots, exclMark));
      }
    }
    if (c.kind === "FieldExpr" && this.fnCalleeType(c, e.inst?.call?.recvTy) === null) {
      // FFI-1（第 0 步核对补充 #7）：raw/raw(mut) 方法与内建 .as_ptr/.as_mut_ptr 在 jrt 下显式失败关闭（留 FFI-2）
      const rawRecvTy0 = this.resolveType(this.tyOf(c.target) ?? e.inst?.call?.recvTy ?? null);
      if (rawRecvTy0 !== null) {
        if (isRawRef(rawRecvTy0) && c.name !== "fmt_debug") {
          return this.unr(`raw 指针方法 .${c.name}() 运行期求值留待 FFI-2 实现`);
        }
        if (c.name === "as_ptr" || c.name === "as_mut_ptr") {
          let hostTy: TypeExpr = rawRecvTy0;
          if (
            hostTy.kind === "TypeRef" &&
            (hostTy.ctor === "heap" || hostTy.ctor === "borrow" || (hostTy.ctor === "gc" && !hostTy.params.includes("weak")))
          ) {
            hostTy = this.resolveType(hostTy.inner) ?? hostTy.inner;
          }
          const hostName =
            hostTy.kind === "TypeSlice"
              ? (hostTy.mutable ? "mut []T" : "[]T")
              : hostTy.kind === "TypeArray"
                ? "[N]T"
                : hostTy.kind === "TypeName" && !this.structs.has(nomName(hostTy))
                  ? nomName(hostTy)
                  : null;
          if (
            hostName !== null &&
            ((c.name === "as_ptr" && BUILTIN_AS_PTR_HOSTS.has(hostName)) ||
              (c.name === "as_mut_ptr" && BUILTIN_AS_MUT_PTR_HOSTS.has(hostName)))
          ) {
            return this.unr(`内建取址方法 .${c.name}() 运行期求值留待 FFI-2 实现`);
          }
        }
      }
      // S2.3-2 Arena 胖指针闭集内建方法分派（get / get_opt / get_mut / set / len / at / eq / clone，单一真值源 sema/builtin_index.ts）
      const arenaRecvTy = this.resolveExprArenaTy(c.target);
      if (arenaRecvTy !== null && isArenaRef(arenaRecvTy) && isArenaBuiltinMethodName(arenaRecvTy, c.name, this.expandAliasFn)) {
        const ptrCode = this.gplace(c.target);
        if (c.name === "len" && e.args.length === 0) {
          return this.tmp(`rt.arenaLen(${ptrCode}, ${st})`);
        }
        if (c.name === "at" && e.args.length === 1) {
          return this.tmp(`rt.arenaAt(${ptrCode}, ${this.gp(e.args[0]!.value).code}, ${st})`);
        }
        if (c.name === "eq" && e.args.length === 1) {
          return this.tmp(`rt.eq(${ptrCode}, ${this.gp(e.args[0]!.value).code}, ${st})`);
        }
        if (c.name === "clone" && e.args.length === 0) {
          return this.tmp(`rt.call(${ptrCode}, "clone", [], ${st})`);
        }
        if (c.name === "set" && e.args.length === 1) {
          const rhsCode = this.gv(e.args[0]!.value);
          return this.tmp(
            this.arenaEmit.emitAccess(
              { op: "write_single", track: "default_err", ptrCode, rhsCode, span: e.span, astNode: e },
              st,
            ),
          );
        }
        if ((c.name === "get" || c.name === "get_opt" || c.name === "get_mut") && e.args.length === 0) {
          // 走到此处表示未由 ValStmt/VarStmt/CallArg/MethodRecv 拦截：按 Other 角色经单一出口发射
          const res = this.emitArenaGetWithRole({ kind: "Other" }, e);
          if (res !== null) return res.code;
        }
      }

      const guardVars: string[] = [];
      const reserveVars: string[] = [];
      const dynReserveVars: string[] = [];
      const exclMark = this.emitExclMark();
      const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
      const dynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
      if (dynVar !== null) this.emit(`const ${dynVar} = [];`);

      // S2.3-2 调用级 Arena 接收者借用 + S2.5 调用级 GC 接收者借用（求值即进入 Read/Reserve，入口升级 Write）
      let recv: string;
      let directRecvForGeneric: string | null = null;
      const arenaRecvGet = this.emitArenaGetWithRole({ kind: "MethodRecv" }, c.target);
      if (arenaRecvGet !== null) {
        if (arenaRecvGet.isGuard) {
          const gLoc = this.tmp(`rt.tmp(${arenaRecvGet.code}, ${st})`);
          guardVars.push(gLoc);
          recv = this.tmp(`rt.arenaGuardAt(rt.lread(${gLoc}, ${st}), ${st})`);
        } else {
          recv = this.tmp(`rt.tmp(${arenaRecvGet.code}, ${st})`);
        }
      } else if (arenaRecvTy !== null && isArenaRef(arenaRecvTy)) {
        const ptrCode = this.gplace(c.target);
        const isMutSelf = this.isTargetMethodMutSelf(this.resolveType(arenaRecvTy.inner), c.name, e);
        const op: ArenaOpKind = isMutSelf ? "borrow_mut_obj" : "borrow_read_obj";
        const gCode = this.arenaEmit.emitAccess(
          { op, track: "safe_direct", ptrCode, span: e.span, astNode: e },
          st,
        );
        const gLoc = this.tmp(`rt.tmp(${gCode}, ${st})`);
        guardVars.push(gLoc);
        recv = this.tmp(`rt.arenaGuardAt(rt.lread(${gLoc}, ${st}), ${st})`);
      } else if (lastArenaIndirectionInExpr(c.target, this.resolveExprArenaTy) !== null) {
        const peeled = this.peelLastArenaIndirection(c.target);
        if (peeled !== null) {
          const ptrCode = this.gplace(peeled.ptrExpr);
          const indexCode = peeled.indexExpr !== undefined ? this.gp(peeled.indexExpr).code : undefined;
          const isMutSelf = this.isTargetMethodMutSelf(this.resolveExprArenaTy(c.target), c.name, e);
          const op: ArenaOpKind = isMutSelf ? "borrow_mut_obj" : "borrow_read_obj";
          const gCode = this.arenaEmit.emitAccess(
            { op, track: "safe_direct", ptrCode, indexCode, fieldPath: peeled.fieldPath, span: e.span, astNode: e },
            st,
          );
          const gLoc = this.tmp(`rt.tmp(${gCode}, ${st})`);
          guardVars.push(gLoc);
          recv = this.tmp(`rt.arenaGuardAt(rt.lread(${gLoc}, ${st}), ${st})`);
        } else {
          recv = this.gplace(c.target);
        }
      } else {
        const gcRecv = this.emitGcMethodReceiver(c, e, guardVars, reserveVars, dynReserveVars, st);
        if (gcRecv !== null) {
          recv = gcRecv.recv;
          directRecvForGeneric = gcRecv.genericRecv;
        } else {
          // 右值接收者进入语句级临时，独占标签按 exclMark 绑定到本调用借用区间（返回重借自动重挂）
          recv = this.gplace(c.target);
        }
      }
      if (this.externTmps.has(recv)) return this.extValueUse();
      const args = e.args.map((a, i) => {
        const code = this.argByParam(a, this.callArgParamType(c, i, null, e.inst?.call), guardVars, dynVar, reserveVars, mutRefreshSlots);
        return this.shouldDeferCallArg(a) ? code : this.tmp(code);
      });
      const callHint = this.dispatchHintCode(e.inst?.call);
      const recvTs = this.exprTypeSetParam(c.target);
      if (recvTs !== null) {
        const cands = this.fn?.typeSetParams.get(recvTs);
        if (cands !== undefined && cands.length > 0) {
          // R7-B2：类型集分派——方法层字典走注解，impl 层字典由接收者值携带
          const dd = this.callDicts(e, st);
          const tsExtra = callHint !== null ? `, ${dd ?? "undefined"}, ${callHint}` : dd !== null ? `, ${dd}` : "";
          const tsArgsMat = e.args.some((a) => this.shouldDeferCallArg(a)) ? args.map((x) => this.tmp(x)) : args;
          return this.wrapActionWithGuards(
            () =>
              this.emitTypeSetSwitch(recvTs, cands, (cand) =>
                `rt.callForType(${JSON.stringify(cand.head)}, ${recv}, ${JSON.stringify(c.name)}, [${tsArgsMat.join(", ")}], ${st}${tsExtra})`,
              ),
            guardVars,
            dynVar,
            st,
            reserveVars,
            dynReserveVars,
            mutRefreshSlots,
            exclMark,
          );
        }
      }
      // S1.6 M2：接收者静态落在类型形参上时（含字段、下标、返回值、闭包捕获），方法须在 bound 内
      const recvTp = this.exprTypeParam(c.target);
      if (recvTp !== null && c.name !== "dyn_type_id") {
        const allowed = this.allowedMethodsForTypeParam(recvTp);
        if (allowed !== null && !allowed.includes(c.name)) {
          return this.wrapCallWithGuards(`rt.boundViolation(${JSON.stringify(recvTp.name)}, ${JSON.stringify(c.name)}, ${st})`, guardVars, dynVar, st, reserveVars, dynReserveVars, mutRefreshSlots, exclMark);
        }
      }
      const sc = this.scalarOf(this.tyOf(c.target)) ?? this.exprScalar(c.target);
      const scArg = sc === "f32" ? `, "f32"` : "";
      const recvTpIdx =
        c.target.kind === "IdentExpr" && c.target.declKey === undefined
          ? (this.bindTypeParams.get(this.lookup(c.target.name) ?? "") ?? -1)
          : -1;
      if (recvTpIdx >= 0) {
        // R7-B2：bound 接收者——方法层字典走注解（rt.callBound → rt.call 前插），impl 字典取自接收者值，附 DispatchHint
        const dd = this.callDicts(e, st);
        const scVal = sc === "f32" ? `"f32"` : "undefined";
        const boundTail = callHint !== null
          ? `, ${scVal}, ${dd ?? "undefined"}, ${callHint}`
          : dd !== null
            ? `, ${scVal}, ${dd}`
            : scArg;
        return this.wrapCallWithGuards(`rt.callBound(__td${recvTpIdx}, ${recv}, ${JSON.stringify(c.name)}, [${args.join(", ")}], ${st}${boundTail})`, guardVars, dynVar, st, reserveVars, dynReserveVars, mutRefreshSlots, exclMark);
      }
      // 台账 D119：句柄观测方法在接收者静态类型是 `handle T` / `handle(own) T` 时，把 `T` 的类型名带给 jrt 校验 type_id
      const recvDeclTy = this.tyOf(c.target) ?? e.inst?.call?.recvTy ?? null;
      const hp = HANDLE_OBSERVERS.has(c.name) ? this.handlePointee(recvDeclTy) : null;
      if (hp !== null) return this.wrapCallWithGuards(`rt.callHandle(${recv}, ${JSON.stringify(c.name)}, [${args.join(", ")}], ${st}, ${JSON.stringify(hp)})`, guardVars, dynVar, st, reserveVars, dynReserveVars, mutRefreshSlots, exclMark);
      // R7-B2：静态可解析的泛型方法直接调 M_ 发射体（注解建字典）；始终包在 try/finally 中确保独占临时标签及时释放
      const savedOut = this.lines.length;
      const direct = this.emitGenericMethodCall(c, e, directRecvForGeneric ?? recv, args, st, want, null);
      if (direct !== null) {
        const emittedLines = this.lines.splice(savedOut);
        return this.wrapEmittedLinesWithGuards(emittedLines, direct, guardVars, dynVar, st, reserveVars, dynReserveVars, mutRefreshSlots, exclMark);
      }
      // P-06 v2.2 §3.3.3：静态具体类型上的 fmt_debug 携带静态类型描述符，保证 f32 / T? / Tuple / opaque 域与 C99 逐字节一致
      if (c.name === "fmt_debug" && e.args.length === 1 && recvTp === null) {
        const dbgTy = this.resolveType(recvDeclTy);
        if (dbgTy !== null && dbgTy.kind !== "TypeDyn") {
          const fd = this.fmtDebugDescOf(dbgTy, 0);
          if (fd !== null) {
            return this.wrapCallWithGuards(
              `rt.fmtDebug(${recv}, ${args[0]}, ${st}, ${JSON.stringify(fd)})`,
              guardVars,
              dynVar,
              st,
              reserveVars,
              dynReserveVars,
              mutRefreshSlots,
              exclMark,
            );
          }
        }
      }
      // R7-B2：dyn/未直发的调用——方法层字典走注解，impl 字典取自接收者值，附 DispatchHint
      const dd = this.callDicts(e, st);
      const scVal = sc === "f32" ? `"f32"` : "undefined";
      const callTail = callHint !== null
        ? `, ${scVal}, ${dd ?? "undefined"}, false, ${callHint}`
        : dd !== null
          ? `, ${scVal}, ${dd}`
          : scArg;
      return this.wrapCallWithGuards(`rt.call(${recv}, ${JSON.stringify(c.name)}, [${args.join(", ")}], ${st}${callTail})`, guardVars, dynVar, st, reserveVars, dynReserveVars, mutRefreshSlots, exclMark);
    }
    if (c.kind === "OptChainExpr") {
      // 设计卡 FC-13：未改写的 OptChainExpr 被调（如 --unchecked 绕过 E0351）绝不静默跳过守卫
      throw new Unsupported("经 ?. 可空链直接调用方法（E0351）", e.span);
    }
    if (c.kind === "IdentExpr" && (c.declKey !== undefined || this.lookup(c.name) === null)) {
      if (isBuiltinAssertCall(e, false)) {
        const aMark = this.emitExclMark();
        const v = this.gp(e.args[0]?.value ?? c).code;
        this.emit(`rt.assertTrue(${v}, ${st});`);
        this.emitReleaseExclFrom(aMark);
        return "undefined";
      }
      const f = c.declKey !== undefined ? this.fns.get(unameOfKey(c.declKey)) : this.fns.get(c.name);
      if (f !== undefined) {
        return this.emitGenericFnCall(f, e, st, want);
      }
      const guardVars: string[] = [];
      const reserveVars: string[] = [];
      const exclMark = this.emitExclMark();
      const mutRefreshSlots: { slotIdx: number; cellJs: string }[] = [];
      const args = e.args.map((a) => this.arg(a, guardVars, null, reserveVars, mutRefreshSlots));
      return this.externResult(this.wrapCallWithGuards(`rt.extern(${JSON.stringify(c.name)}, [${args.join(", ")}], ${st})`, guardVars, null, st, reserveVars, [], mutRefreshSlots, exclMark));
    }
    // 经函数值调用：形参、闭包值、结构体 fn/heap fn/gc fn 字段（D289）与右值被调表达式（D291）统一入口；
    // 右值被调者经 gplace 进语句级临时槽（core/03 §3.4），语句出口 / unwind 时析构，左值/字段走 Loc 不重复析构
    const fnGuardVars: string[] = [];
    const fnReserveVars: string[] = [];
    const fnExclMark = this.emitExclMark();
    const fnMutRefresh: { slotIdx: number; cellJs: string }[] = [];
    const fnDynVar = e.args.some((a) => a.mode === "mut") ? `$cg${this.tmpN++}` : null;
    if (fnDynVar !== null) this.emit(`const ${fnDynVar} = [];`);
    let fv: string;
    if (c.kind === "ClosureExpr" && c.captures.some((cap) => this.lookupGuardSites(cap, "closure_capture").length > 0)) {
      const cl = this.closure(c, false);
      fv = this.tmp(`rt.tmp(${cl.fn}, ${st})`);
      fnGuardVars.push(fv);
    } else {
      const calleeGuard = this.lookupGuardSites(c, "call_arg_read")[0];
      if (calleeGuard !== undefined && calleeGuard.peeled !== undefined) {
        fv = this.emitGcReadArg(calleeGuard.peeled, fnGuardVars, st, c);
      } else {
        fv = this.gplace(c);
      }
    }
    if (this.externTmps.has(fv)) return this.extValueUse();
    const fnTy = this.fnCalleeType(c, e.inst?.call?.recvTy);
    const args = e.args.map((a, i) => {
      const code = this.argByParam(a, fnTy?.params[i] ?? null, fnGuardVars, fnDynVar, fnReserveVars, fnMutRefresh);
      return this.shouldDeferCallArg(a) ? code : this.tmp(code);
    });
    return this.wrapCallWithGuards(`rt.callFn(${fv}, [${args.join(", ")}], ${st})`, fnGuardVars, fnDynVar, st, fnReserveVars, [], fnMutRefresh, fnExclMark);
  }

  /** 台账 D289：单一入口识别被调表达式是否为函数类型值（含 fn / heap fn / gc fn / 别名 / 泛型字段 / 窄化可空字段） */
  private fnCalleeType(c: Expr, recvFallback?: TypeExpr | null): Extract<TypeExpr, { kind: "TypeFn" }> | null {
    const unwrapFn = (t0: TypeExpr | null | undefined): Extract<TypeExpr, { kind: "TypeFn" }> | null => {
      if (t0 === null || t0 === undefined) return null;
      let t = this.resolveType(t0) ?? t0;
      if (t.kind === "TypeNullable") t = this.resolveType(t.inner) ?? t.inner;
      if (t.kind === "TypeRef" && (t.ctor === "heap" || t.ctor === "gc")) {
        t = this.resolveType(t.inner) ?? t.inner;
      }
      return t.kind === "TypeFn" ? t : null;
    };
    const direct = unwrapFn(this.tyOf(c));
    if (direct !== null) return direct;
    if (c.kind === "FieldExpr") {
      const rt0 = this.tyOf(c.target) ?? recvFallback ?? null;
      const rt = rt0 !== null ? (this.resolveType(rt0) ?? rt0) : null;
      if (rt === null) return null;
      // raw / handle / gc(weak) 不自动解引用字段，其内建方法须走对应分派（关闭 D385）
      if (rt.kind === "TypeRef" && (rt.ctor === "raw" || rt.ctor === "handle" || (rt.ctor === "gc" && rt.params.includes("weak")))) {
        return null;
      }
      // arena 胖指针的闭集内建方法不与宿主字段混淆
      if (isArenaRef(rt) && isArenaBuiltinMethodName(rt, c.name, this.expandAliasFn)) {
        return null;
      }
      return unwrapFn(this.memberTy(rt, c.name));
    }
    return null;
  }

  /** 解析方法/关联函数第 i 个实参对应的形参声明类型（供 dyn 形参擦除；解析不出返回 null） */
  private callArgParamType(c: Extract<Expr, { kind: "FieldExpr" }>, argIdx: number, staticOwner: string | null, callInst?: CallInst | null): TypeExpr | null {
    let key: string | null = staticOwner;
    if (key === null) {
      let recvTy = this.resolveType(this.tyOf(c.target));
      if (
        recvTy?.kind === "TypeRef" &&
        (recvTy.ctor === "heap" || recvTy.ctor === "arena" || (isStrongGc(recvTy) && !isGcRefBuiltinMethod(c.name)))
      ) {
        recvTy = this.resolveType(recvTy.inner);
      }
      key =
        recvTy?.kind === "TypeName"
          ? this.resolveOwnerName(nomName(recvTy))
          : recvTy?.kind === "TypeSlice"
            ? (recvTy.mutable === true && this.methods.get("mut []")?.get(c.name) !== undefined ? "mut []" : "[]")
            : recvTy?.kind === "TypeArray"
              ? "arr"
              : null;
    }
    if (key === null) return null;
    const infos = this.methods.get(key)?.get(c.name);
    const decl = (this.pickMethodInfo(infos, callInst) ?? infos?.[0])?.decl;
    if (decl === undefined) return null;
    const nonSelf = decl.params.filter((p) => !p.isSelf);
    return nonSelf[argIdx]?.type ?? null;
  }

  /** 实参位按形参声明类型取值：`dyn` / `heap dyn` 形参走擦除，其余同 `arg`。
      （P-25 取消 `[N]T` / `Vec<T>` → `[]T` 隐式降级后，切片形参只收切片值，不再在此 demote） */
  private argByParam(
    a: { mode: "mut" | "own" | null; value: Expr },
    want: TypeExpr | null,
    guardVars?: string[],
    dynVar?: string | null,
    reserveVars?: string[],
    mutRefreshSlots?: { slotIdx: number; cellJs: string }[],
  ): string {
    if (a.mode === "own") return this.arg(a, guardVars, dynVar, reserveVars, mutRefreshSlots);
    const w = this.resolveType(want);
    if (a.mode === "mut" && this.leafDyn(a.value) !== null) return this.arg(a, guardVars, dynVar, reserveVars, mutRefreshSlots);
    if (a.mode === "mut" && (w?.kind === "TypeDyn" || (w?.kind === "TypeRef" && w.inner.kind === "TypeDyn"))) {
      return this.arg(a, guardVars, dynVar, reserveVars, mutRefreshSlots);
    }
    if (this.isDynValue(a.value)) {
      if (a.mode === null && guardVars !== undefined) {
        const readGuard = this.lookupGuardSites(a.value, "call_arg_read")[0];
        if (readGuard !== undefined && readGuard.peeled !== undefined) {
          const st = this.site(a.value.span);
          const place = this.emitGcReadArg(readGuard.peeled, guardVars, st, a.value);
          return this.tmp(`rt.tmp(rt.use(${place}, ${st}), ${st})`);
        }
      }
      return this.tmp(`rt.tmp(${this.gv(a.value, w)}, ${this.site(a.value.span)})`); // 栈 dyn 实参入临时槽并按调用 exclMark 释放
    }
    // `heap dyn` 形参：检查器的 compat 对 `heap X → heap dyn` 不产生转换链（ToHeapDyn 没有产生路径），仍按形参类型借堆壳；
    // `gc dyn` 形参不走栈 `dynOf`，保持 `GcRefV` 原值经 `arg` 传入（retain / 借用按普通参数走）
    if (w?.kind === "TypeRef" && w.ctor === "heap" && w.inner.kind === "TypeDyn") {
      const st = this.site(a.value.span);
      if (a.mode === null && guardVars !== undefined) {
        const readGuard = this.lookupGuardSites(a.value, "call_arg_read")[0];
        if (readGuard !== undefined && readGuard.peeled !== undefined) {
          const place = this.emitGcReadArg(readGuard.peeled, guardVars, st, a.value);
          return this.tmp(`rt.tmp(rt.dynOf(${place}, ${st}${this.dynHintArg(a.value)}), ${st})`);
        }
      }
      return this.tmp(`rt.tmp(${this.dynOfExpr(a.value, st)}, ${st})`);
    }
    return this.arg(a, guardVars, dynVar, reserveVars, mutRefreshSlots);
  }

  /** 实参：own 移出；mut 与只读传位置（右值放入临时）（R0 §3）；S2.3-2 接入调用级 Arena 读/写借用；S2.6-3 改读共用降级层 guardSites */
  private arg(
    a: { mode: "mut" | "own" | null; value: Expr },
    guardVars?: string[],
    dynVar?: string | null,
    reserveVars?: string[],
    mutRefreshSlots?: { slotIdx: number; cellJs: string }[],
  ): string {
    const st = this.site(a.value.span);
    if (a.mode === "own") {
      const v = this.gv(a.value.kind === "OwnExpr" ? a.value : { kind: "OwnExpr", inner: a.value, span: a.value.span });
      return this.held(v, a.value.span, this.lookupNonKaTempRoot(a.value));
    }
    this.recordMutPassThrough(a, mutRefreshSlots);
    // S2.3-2 读借用入口 2：`foo(p.get()?)` / `foo(s.get()?)` 经单一真值源 classifyArenaGetRole 判定并登记调用级守卫
    if (a.mode === null && guardVars !== undefined) {
      const arenaArgGet = this.emitArenaGetWithRole({ kind: "CallArg", mode: a.mode }, a.value);
      if (arenaArgGet !== null) {
        if (arenaArgGet.isGuard) {
          const gLoc = this.tmp(`rt.tmp(${arenaArgGet.code}, ${st})`);
          guardVars.push(gLoc);
          return this.tmp(`rt.arenaGuardAt(rt.lread(${gLoc}, ${st}), ${st})`);
        }
        return this.tmp(`rt.tmp(${arenaArgGet.code}, ${st})`);
      }
      // `@safe` 只读实参 `foo(*p)` / `foo(*s)` / `foo(s[i])`：登记 active_reads / active_slice_reads + KR，调用返回即释
      if (a.value.kind === "UnaryExpr" && a.value.op === "*") {
        const opTy = this.resolveExprArenaTy(a.value.operand);
        if (opTy !== null && isArenaRef(opTy)) {
          const ptrCode = this.gplace(a.value.operand);
          const op: ArenaOpKind = isArenaSliceOrStr(opTy, this.expandAliasFn) ? "borrow_read_slice" : "borrow_read_obj";
          const gCode = this.arenaEmit.emitAccess(
            { op, track: "safe_direct", ptrCode, span: a.value.span, astNode: a.value },
            st,
          );
          const gLoc = this.tmp(`rt.tmp(${gCode}, ${st})`);
          guardVars.push(gLoc);
          return this.tmp(`rt.arenaGuardAt(rt.lread(${gLoc}, ${st}), ${st})`);
        }
      }
      if (a.value.kind === "IndexExpr" && !this.isRangeExpr(a.value.index)) {
        const idxTy = this.resolveExprArenaTy(a.value.target);
        if (idxTy !== null && isArenaRef(idxTy)) {
          const ptrCode = this.gplace(a.value.target);
          const indexCode = this.gp(a.value.index).code;
          const gCode = this.arenaEmit.emitAccess(
            { op: "borrow_read_obj", track: "safe_direct", ptrCode, indexCode, span: a.value.span, astNode: a.value },
            st,
          );
          const gLoc = this.tmp(`rt.tmp(${gCode}, ${st})`);
          guardVars.push(gLoc);
          return this.tmp(`rt.arenaGuardAt(rt.lread(${gLoc}, ${st}), ${st})`);
        }
      }
      // S2.5 借用 6 类（设计卡 FC-10）：直接作实参的含 gc 借用捕获栈闭包并入 guardVars，确保严格 LIFO 释放
      if (a.value.kind === "ClosureExpr" && a.value.captures.some((cap) => this.lookupGuardSites(cap, "closure_capture").length > 0)) {
        const cl = this.closure(a.value, false);
        const clLoc = this.tmp(`rt.tmp(${cl.fn}, ${st})`);
        guardVars.push(clLoc);
        return clLoc;
      }
      // S2.5 借用 2 类（设计卡 FC-6）：经 gc 路径默认只读实参（不对 TrivialCopy 开例外）求值完成即获 KA + KB(Read)
      const readGuard = this.lookupGuardSites(a.value, "call_arg_read")[0];
      if (readGuard !== undefined && readGuard.peeled !== undefined) {
        const place = this.emitGcReadArg(readGuard.peeled, guardVars, st, a.value);
        if (this.leafDyn(a.value) !== null || this.shellHasDyn(a.value)) {
          return this.tmp(`rt.tmp(rt.dynOf(${place}, ${st}${this.dynHintArg(a.value)}), ${st})`);
        }
        return place;
      }
    }
    // S2.3-2 写入口 2：`mut` 实参经 arena 路径（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`、`f(mut s[i].f)`）登记 active_muts + KR
    if (a.mode === "mut" && guardVars !== undefined && lastArenaIndirectionInExpr(a.value, this.resolveExprArenaTy) !== null) {
      const peeled = this.peelLastArenaIndirection(a.value);
      if (peeled !== null) {
        const ptrCode = this.gplace(peeled.ptrExpr);
        const indexCode = peeled.indexExpr !== undefined ? this.gp(peeled.indexExpr).code : undefined;
        const gCode = this.arenaEmit.emitAccess(
          { op: "borrow_mut_obj", track: "safe_direct", ptrCode, indexCode, fieldPath: peeled.fieldPath, span: a.value.span, astNode: a.value },
          st,
        );
        const gLoc = this.tmp(`rt.tmp(${gCode}, ${st})`);
        guardVars.push(gLoc);
        const authLoc = this.tmp(`rt.arenaGuardAt(rt.lread(${gLoc}, ${st}), ${st})`);
        if (this.leafDyn(a.value) !== null) return this.tmp(`rt.tmp(rt.dynOf(${authLoc}, ${st}${this.dynHintArg(a.value)}), ${st})`);
        return authLoc;
      }
    }
    // S2.5 借用 3 类（设计卡 FC-6）：经 gc 路径 mut 实参在位置形成时立刻进入 Reserve，调用入口升级为 Write
    if (a.mode === "mut" && guardVars !== undefined) {
      const mutGuard = this.lookupGuardSites(a.value, "call_arg_mut")[0];
      const peeledGc = mutGuard?.peeled ?? null;
      if (peeledGc !== null && !peeledGc.nullable) {
        const goVar = this.tmp(`rt.gcRefVal(${this.gplace(peeledGc.gcExpr)}, ${st})`);
        const gLoc = this.tmp(`rt.tmp(rt.gcEnterGuard(${goVar}, "Reserve", ${st}), ${st})`);
        this.emitBindKaGuard(a.value, gLoc, false, st);
        guardVars.push(gLoc);
        reserveVars?.push(gLoc);
        const anchored = this.emitGcSuffixFromObj(goVar, peeledGc.suffix, st);
        const authLoc = anchored.isPlace ? anchored.code : this.tmp(`rt.tmp(${anchored.code}, ${st})`);
        if (this.leafDyn(a.value) !== null) return this.tmp(`rt.tmp(rt.dynOf(${authLoc}, ${st}${this.dynHintArg(a.value)}), ${st})`);
        const cgArg = dynVar !== null && dynVar !== undefined ? `, ${dynVar}` : "";
        return this.tmp(`rt.mutPlace(${authLoc}, ${st}${cgArg})`);
      }
    }
    // S5c-1：只读实参带 ToDyn（或壳的臂带）——按擦除位取值入临时槽并按调用 exclMark 释放
    if (a.mode === null && (this.leafDyn(a.value) !== null || this.shellHasDyn(a.value))) return this.tmp(`rt.tmp(${this.gv(a.value)}, ${st})`);
    // S5e：`mut` 实参带 ToDyn（擦除为 `mut dyn`）——就地擦除入临时槽并按调用 exclMark 释放
    if (a.mode === "mut" && this.leafDyn(a.value) !== null) return this.tmp(`rt.tmp(${this.dynOfExpr(a.value, st)}, ${st})`);
    // `mut` 实参：被调方经它改写，根对象被围栏借用时拦在传参处（设计卡 §2.7.2；R4 `m[i]` 经 dynVar 收集调用级守卫）
    if (a.mode === "mut") {
      const cgArg = dynVar !== null && dynVar !== undefined ? `, ${dynVar}` : "";
      return this.tmp(`rt.mutPlace(${this.gplace(a.value)}, ${st}${cgArg})`);
    }
    // 降级层计划标记为 own 形参消耗的无名右值临时（设计卡 §3.2 B 规则 4）：先物化保根，在进被调前原子移交并清零/摘根
    if (this.isOwnConsumedTempArg(a.value)) {
      const r = this.gp(a.value);
      if (r.isPlace) return r.code;
      return this.held(r.code, a.value.span, this.lookupNonKaTempRoot(a.value));
    }
    const argMark = this.emitExclMark();
    const placeCode = this.gplace(a.value);
    // 若实参是经右值视图索引得到的非标签标量/值（如 foo(v.as_mut_slice()[0], v[0])），立刻取值并释放视图临时标签；
    // 若实参本身即是右值视图（如 first(v.as_mut_slice())）或 UniqueMove，保留标签由外层调用 finally 按 exclMark 释放
    const ev = this.tmp(`rt.evalOperand(${placeCode}, ${argMark}, ${st})`);
    this.emit(`rt.releaseTempExclFrom(${argMark}, ${ev});`);
    return ev;
  }

  /** 进入新对象的实参（变体载荷）：own 移出，否则复制并经 coerce 核对；dyn 载荷位存借用胖指针（设计卡 FC-8） */
  private argOwned(a: { mode: "mut" | "own" | null; value: Expr }, want: TypeExpr | null = null): string {
    if (a.mode === "own") return this.coerce(this.arg(a), want, a.value.span);
    return this.held(this.coerce(this.gv(a.value, want), want, a.value.span), a.value.span, this.lookupNonKaTempRoot(a.value));
  }

  private construct(e: ConstructExpr): string {
    const st = this.site(e.span);
    const h = e.head;
    if (h.kind === "ScalarHead") {
      if (e.init.kind !== "PosInits" || e.init.items.length !== 1) throw new Unsupported("类型构造须恰好一个位置值", e.span);
      const item = e.init.items[0];
      if (item === undefined) throw new Unsupported("类型构造缺值", e.span);
      return this.tmp(`rt.coerce(${this.gv(item)}, ${JSON.stringify(h.name)}, ${st})`);
    }
    if (h.kind === "ArrayHead") {
      const elemSlot = this.slotTyCode(h.elem);
      const elemDict = this.dictCode(h.elem, null, st);
      const co = (v: string, span: SourceSpan): string => this.coerce(v, h.elem, span);
      const slotVal = (x: Expr): string => co(this.gv(x, h.elem), x.span);
      if (e.init.kind === "FillInit") {
        const n = this.gv(h.len);
        const v = co(this.gv(e.init.value, h.elem), e.init.value.span);
        const tail = elemDict !== null
          ? `, ${elemSlot ?? "null"}, ${elemDict}`
          : elemSlot !== null
            ? `, ${elemSlot}`
            : "";
        return this.tmp(`J.fillArr(rt, ${n}, ${v}, ${st}${tail})`);
      }
      if (e.init.kind !== "PosInits") throw new Unsupported("数组构造的初始化项", e.span);
      const items = e.init.items.map((x) => this.held(slotVal(x), x.span, this.lookupNonKaTempRoot(x)));
      const metaParts: string[] = [];
      if (elemSlot !== null) metaParts.push(`elemTy: ${elemSlot}`);
      if (elemDict !== null) metaParts.push(`elemDict: ${elemDict}`);
      const meta = metaParts.length > 0 ? `, { ${metaParts.join(", ")} }` : "";
      return this.tmp(`rt.arr([${items.join(", ")}]${meta})`);
    }
    const path = h.type.path;
    const hv = variantPathOf(h.type);
    if (hv.owner !== null) {
      const owner = this.resolveOwnerName(hv.owner);
      const v = this.variants.get(`${owner}.${hv.member}`);
      if (v === undefined || v.record === null) throw new Unsupported(`未知的记录变体 ${path.join(".")}`, e.span);
      if (e.init.kind !== "FieldInits") throw new Unsupported("记录变体须字段初始化", e.span);
      const enumDecl = this.enums.get(owner);
      const ctorArgs = e.inst?.ctor ?? (h.type.segArgs[h.type.segArgs.length - 2] ?? null);
      const subEnum = (t: TypeExpr | null): TypeExpr | null =>
        enumDecl !== undefined && enumDecl.kind === "EnumDecl"
          ? this.substTypeParams(t, enumDecl.typeParams, ctorArgs)
          : t;
      const vals = new Map<string, string>();
      for (const f of e.init.items) {
        const ft = subEnum(v.recordTypes?.find((x) => x.name === f.name)?.type ?? null);
        vals.set(f.name, this.held(this.coerce(this.fieldValue(f.name, f.value, ft, f.span), ft, f.span), f.span, this.lookupNonKaTempRoot(f.value ?? f)));
      }
      // 构造事务（core/02 §3.2 第 3 条）：书写式先求值，省略字段的默认式随后按声明序求值（与结构体同一口径）；
      // 检查器已拒绝缺无默认值的字段（E0314），走到这里缺字段 = 生成缺陷，不再放 `undefined` 让 jrt 读到未初始化槽（D80）
      this.fillOmitted(
        (v.recordTypes ?? []).map((x) => ({ ...x, type: subEnum(x.type) ?? x.type })),
        vals,
        e.span,
      );
      const ps = v.record.map((n) => vals.get(n) ?? "undefined");
      const vdd = this.ctorDicts(e, st);
      return this.tmp(`rt.enumv(${JSON.stringify(owner)}, ${JSON.stringify(v.name)}, [${ps.join(", ")}]${vdd !== null ? `, ${vdd}` : ""})`);
    }
    const name = this.resolveOwnerName(nomName(h.type));
    const decl = this.structs.get(name);
    if (decl === undefined) throw new Unsupported(`未知的结构体 ${name}`, e.span);
    if (e.init.kind !== "FieldInits") throw new Unsupported("结构体须字段初始化", e.span);
    const fields = decl.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
    const ctorArgs = e.inst?.ctor ?? (h.type.segArgs[h.type.segArgs.length - 1] ?? null);
    const subStruct = (t: TypeExpr | null): TypeExpr | null => this.substTypeParams(t, decl.typeParams, ctorArgs);
    // 构造事务（core/02 §3.2 第 3 条）：初始化式全部求值后才建对象；
    // 书写式按书写顺序求值（core/02 §1 第 3 条）；省略字段默认值在其后按声明序求值——
    // 书写式与默认值的相对次序规范未规定，§8 S1-5 登记待裁定（S1.1 验收 B2，裁定前取候选 a）
    const vals = new Map<string, string>();
    for (const f of e.init.items) {
      const fd = fields.find((x) => x.name === f.name);
      const ft = subStruct(fd?.type ?? null);
      vals.set(f.name, this.held(this.coerce(this.fieldValue(f.name, f.value, ft, f.span), ft, f.span), f.span, this.lookupNonKaTempRoot(f.value ?? f)));
    }
    this.fillOmitted(
      fields.map((fd) => ({ ...fd, type: subStruct(fd.type) ?? fd.type })),
      vals,
      e.span,
    );
    const init = fields.map((fd) => `${JSON.stringify(fd.name)}: ${vals.get(fd.name) ?? "undefined"}`).join(", ");
    // R7-B2：泛型结构体的实例字典（ctorInst）；非泛型留 undefined
    const dd = this.ctorDicts(e, st);
    const recVal = this.tmp(`rt.rec(${JSON.stringify(name)}, { ${init} }, ${st}${dd !== null ? `, ${dd}` : ""})`);
    // 关闭 D418：结构体构造完成后先以 rt.tmp 托管再调用 INV_<struct>，违约抛 CONTRACT_VIOLATION 时自动拆栈释放零泄漏
    const invHelper = this.structInvHelpers.get(name);
    if (invHelper !== undefined) {
      const m = `$m${this.tmpN++}`;
      const recLoc = `$rl${this.tmpN++}`;
      this.emit(`const ${m} = rt.tmark();`);
      this.emit(`const ${recLoc} = rt.tmp(${recVal}, ${st});`);
      this.emitStructInvCall(invHelper, recLoc, st);
      const outVal = this.tmp(`rt.take(${recLoc}, ${st})`);
      this.emit(`rt.tend(${m}, ${st});`);
      return outVal;
    }
    return recVal;
  }

  /**
   * 构造事务的省略字段（core/02 §3.2 第 3 条）：书写式求值之后，按声明序求默认式。结构体与变体记录载荷共用这一处；
   * 缺无默认值的字段是生成缺陷（检查器已报 E0314），抛 Unsupported，不放 `undefined`（D80）
   */
  private fillOmitted(
    fields: readonly { readonly name: string; readonly type: TypeExpr; readonly default?: Expr | null; readonly span?: SourceSpan }[],
    vals: Map<string, string>,
    span: SourceSpan,
  ): void {
    for (const fd of fields) {
      if (vals.has(fd.name)) continue;
      if (fd.default === null || fd.default === undefined) throw new Unsupported(`构造不完整：缺字段 ${fd.name}`, span);
      vals.set(fd.name, this.held(this.coerce(this.gv(fd.default, fd.type), fd.type, fd.span ?? span), fd.span ?? span));
    }
  }

  /** 字段初始化式：`{ f }` 简写取同名绑定；own 显式移交，否则按字段类型取值（dyn 位 = 借用） */
  private fieldValue(name: string, value: Expr | null, fdType: TypeExpr | null, span: SourceSpan): string {
    const e: Expr = value ?? { kind: "IdentExpr", name, span };
    return this.gv(e, fdType);
  }

  // ---- S2.6-3 GC 隐式守卫 KA / KB 织入（唯一消费 backend/lower/gc_guards.ts 产出的 guardSites，T18 已退役） ----

  /** 从已锚定的 GcRefV 沿后缀构造位置/值（零重复求值 + 两跳断边不悬垂；支持预求值下标槽） */
  private emitGcSuffixFromObj(
    goVar: string,
    suffix: readonly PeeledGcSuffixSeg[],
    st: string,
    preIdx?: readonly (string | null)[],
  ): { readonly code: string; readonly isPlace: boolean } {
    let cur = this.tmp(`rt.gcPlaceLoc(${goVar}, ${st})`);
    let isPlace = true;
    for (let si = 0; si < suffix.length; si++) {
      const seg = suffix[si]!;
      if (seg.kind === "field") {
        const fk = this.fieldKeyFor(seg.targetTy, seg.name);
        cur = isPlace
          ? this.tmp(`rt.subLoc(${cur}, ${JSON.stringify(fk)})`)
          : this.tmp(`rt.field(${cur}, ${JSON.stringify(fk)}, ${st})`);
      } else if (seg.kind === "optField") {
        const fks: string[] = [this.fieldKeyFor(seg.targetTy, seg.name)];
        while (si + 1 < suffix.length && suffix[si + 1]!.kind === "optField") {
          si++;
          const nextSeg = suffix[si]! as Extract<PeeledGcSuffixSeg, { kind: "optField" }>;
          fks.push(this.fieldKeyFor(nextSeg.targetTy, nextSeg.name));
        }
        cur =
          fks.length === 1
            ? this.tmp(`rt.optChain(${cur}, ${JSON.stringify(fks[0])}, ${st})`)
            : this.tmp(`rt.optChainPath(${cur}, ${JSON.stringify(fks)}, ${st})`);
        isPlace = false;
      } else if (seg.kind === "index") {
        const ix = preIdx?.[si] ?? this.gp(seg.index).code;
        cur = this.tmp(`rt.${seg.unchk ? "uindex" : "index"}(${cur}, ${ix}, ${st})`);
        isPlace = true;
      } else {
        cur = this.tmp(`rt.derefPlace(${cur}, ${st})`);
        isPlace = true;
      }
    }
    return { code: cur, isPlace };
  }

  /** 经 gc 路径的默认只读实参发射（支持非空与可空 OptChainExpr 如 p?.f）：求值完成即获 KA + KB(Read) 并绑入 temp_ka_guard */
  private emitGcReadArg(
    peeled: PeeledGcEdge,
    guardVars: string[],
    st: string,
    guardNode: object,
  ): string {
    if (!peeled.nullable) {
      const goVar = this.tmp(`rt.gcRefVal(${this.gplace(peeled.gcExpr)}, ${st})`);
      const gLoc = this.tmp(`rt.tmp(rt.gcEnterGuard(${goVar}, "Read", ${st}), ${st})`);
      this.emitBindKaGuard(guardNode, gLoc, false, st);
      guardVars.push(gLoc);
      const anchored = this.emitGcSuffixFromObj(goVar, peeled.suffix, st);
      return anchored.isPlace ? anchored.code : this.tmp(`rt.tmp(${anchored.code}, ${st})`);
    }
    // 可空 gc 边（如 p?.f，p: gc? T）：单次求值，为 null 短路不挂守卫，非空则锚定 O 并登记 Read 守卫
    const rawVar = this.tmp(`rt.val(${this.gplace(peeled.gcExpr)}, ${st})`);
    const gLoc = this.tmp(`rt.tmp(${rawVar} === null ? null : rt.gcEnterGuard(${rawVar}, "Read", ${st}), ${st})`);
    this.emitBindKaGuard(guardNode, gLoc, false, st);
    guardVars.push(gLoc);
    const outVar = `$gv${this.tmpN++}`;
    this.emit(`let ${outVar} = null;`);
    this.open(`if (${rawVar} !== null)`);
    const goVar = this.tmp(`rt.gcRefVal(${rawVar}, ${st})`);
    const anchored = this.emitGcSuffixFromObj(goVar, peeled.suffix, st);
    this.emit(`${outVar} = ${anchored.isPlace ? `rt.use(${anchored.code}, ${st})` : anchored.code};`);
    this.close();
    return this.tmp(`rt.tmp(${outVar}, ${st})`);
  }

  /** 实例方法接收者 c.target.name(...) 的 GC 守卫织入（纯消费 guardSites 的 method_recv 点位） */
  private emitGcMethodReceiver(
    c: Extract<Expr, { kind: "FieldExpr" }>,
    e: Extract<Expr, { kind: "CallExpr" }>,
    guardVars: string[],
    reserveVars: string[],
    dynReserveVars: string[],
    st: string,
  ): { readonly recv: string; readonly genericRecv: string | null } | null {
    const gs = this.lookupGuardSites(e, "method_recv")[0];
    if (gs === undefined || gs.peeled === undefined) return null;
    const peeled = gs.peeled;
    const sm = gs.selfMode ?? "Read";
    const isDirectAutoDeref = peeled.gcExpr === c.target && peeled.suffix.length === 0;
    const gcHint = this.dispatchHintCode(e.inst?.call);
    if (isDirectAutoDeref) {
      const goVar = this.tmp(`rt.gcRefVal(${this.gplace(c.target)}, ${st})`);
      if (sm === "Dynamic") {
        const gLoc = this.tmp(`rt.tmp(rt.gcEnterMethodGuard(${goVar}, ${goVar}, ${JSON.stringify(c.name)}, ${st}${gcHint !== null ? `, ${gcHint}` : ""}), ${st})`);
        this.emitBindKaGuard(e, gLoc, false, st);
        guardVars.push(gLoc);
        dynReserveVars.push(gLoc);
      } else {
        const gLoc = this.tmp(`rt.tmp(rt.gcEnterGuard(${goVar}, ${JSON.stringify(sm)}, ${st}), ${st})`);
        this.emitBindKaGuard(e, gLoc, false, st);
        guardVars.push(gLoc);
        if (sm === "Reserve") reserveVars.push(gLoc);
      }
      return { recv: goVar, genericRecv: this.tmp(`rt.gcPlaceLoc(${goVar}, ${st})`) };
    }
    if (peeled.nullable) return null;
    const goVar = this.tmp(`rt.gcRefVal(${this.gplace(peeled.gcExpr)}, ${st})`);
    if (sm === "Dynamic") {
      const anchored = this.emitGcSuffixFromObj(goVar, peeled.suffix, st);
      const recv = anchored.isPlace ? anchored.code : this.tmp(`rt.tmp(${anchored.code}, ${st})`);
      const gLoc = this.tmp(`rt.tmp(rt.gcEnterMethodGuard(${goVar}, ${recv}, ${JSON.stringify(c.name)}, ${st}${gcHint !== null ? `, ${gcHint}` : ""}), ${st})`);
      this.emitBindKaGuard(e, gLoc, false, st);
      guardVars.push(gLoc);
      dynReserveVars.push(gLoc);
      return { recv, genericRecv: null };
    }
    const gLoc = this.tmp(`rt.tmp(rt.gcEnterGuard(${goVar}, ${JSON.stringify(sm)}, ${st}), ${st})`);
    this.emitBindKaGuard(e, gLoc, false, st);
    guardVars.push(gLoc);
    if (sm === "Reserve") reserveVars.push(gLoc);
    const anchored = this.emitGcSuffixFromObj(goVar, peeled.suffix, st);
    const recv = anchored.isPlace ? anchored.code : this.tmp(`rt.tmp(${anchored.code}, ${st})`);
    return { recv, genericRecv: null };
  }

  private lvaluePathFromTy(
    t: LValue,
    segs: readonly LValue["path"][number][],
    p0: string,
    ty0: TypeExpr | null,
    st: string,
  ): string {
    let p = p0;
    let ty: TypeExpr | null = ty0;
    for (const seg of segs) {
      p = this.lvalueSeg(p, seg, st, ty);
      if (ty === null) continue;
      if (seg.kind === "field") ty = this.memberTy(ty, seg.name);
      else if (seg.kind === "index") {
        let r = this.resolveType(ty);
        while (r !== null && (r.kind === "TypeNullable" || r.kind === "TypeRef")) r = this.resolveType(r.inner);
        ty = r === null ? null : r.kind === "TypeArray" || r.kind === "TypeSlice" ? r.elem
          : r.kind === "TypeName" && (nomName(r) === "Vec" || nomName(r) === "SlotBuf" || nomName(r) === "InlineBuf") ? (r.segArgs[r.segArgs.length - 1]?.[0] ?? null) : null;
      } else if (seg.kind === "deref" || seg.kind === "PlaceCall") {
        let r = this.resolveType(ty);
        if (seg.kind === "deref" && r !== null && r.kind === "TypeNullable") r = this.resolveType(r.inner);
        ty = r !== null && r.kind === "TypeRef" ? (this.resolveType(r.inner) ?? r.inner) : null;
      } else ty = null;
    }
    return p;
  }

  /** S2.5 写检查点封闭集（设计卡 FC-5 / GC-D5 / GC-D8；纯消费 guardSites 的 write_checkpoint 点位） */
  private tryEmitGcDirectAssign(
    stmtNode: Extract<Stmt, { kind: "AssignStmt" }>,
    t: LValue,
    c: string,
    op: string,
    value: Expr,
    st: string,
  ): boolean {
    const gs = this.lookupGuardSites(stmtNode, "write_checkpoint")[0];
    const peeled = gs?.lvaluePeeled ?? null;
    if (peeled === null) return false;
    const startIdx = t.path[peeled.lastGcIdx]!.kind === "deref" ? peeled.lastGcIdx + 1 : peeled.lastGcIdx;
    if (op === "=") {
      // GC-D5 第 ① 步：先求值并物化右值进临时槽（同步挂接非 KA 临时根），再锚定 O 并过 KB 写检查点（失败同步回滚 rhsTmp）
      const erased = this.leafDyn(value) !== null || this.shellHasDyn(value);
      const rhsVal = this.gv(value);
      const rhsTmp = this.tmp(`rt.tmp(${rhsVal}, ${st})`);
      const rhsTempRef = this.lookupNonKaTempRoot(value);
      if (rhsTempRef !== null) this.emitBindCellRoot(`${rhsTmp}.cell`, rhsTempRef, st);
      let p = this.tmp(`rt.place(${c}, ${st})`);
      if (peeled.lastGcIdx > 0) p = this.lvaluePath(t, t.path.slice(0, peeled.lastGcIdx), p, st);
      const goVar = this.tmp(`rt.gcRefVal(${p}, ${st})`);
      if (peeled.isDerefEnd) {
        this.emit(`rt.gcAssignInPlace(${goVar}, ${rhsTmp}, ${st});`);
        return true;
      }
      const lastSeg = t.path[t.path.length - 1]!;
      if (lastSeg.kind === "index") {
        let loc = this.tmp(`rt.gcPlaceLoc(${goVar}, ${st})`);
        const midSegs = t.path.slice(startIdx, -1);
        if (midSegs.length > 0) loc = this.lvaluePathFromTy(t, midSegs, loc, peeled.pointeeTy, st);
        const ix = this.gp(lastSeg.index).code;
        const unchk = t.path.length === 1 && this.uncheckSeqs.has(t.base);
        const gcOpHint = this.dispatchHintCode(stmtNode.inst?.opCall);
        this.emit(`rt.gcIndexSet(${goVar}, ${loc}, ${ix}, ${rhsTmp}, ${unchk}, ${st}${gcOpHint !== null ? `, ${gcOpHint}` : ""});`);
        return true;
      }
      let loc = this.tmp(`rt.gcPlaceLoc(${goVar}, ${st})`);
      const tailSegs = t.path.slice(startIdx);
      if (tailSegs.length > 0) loc = this.lvaluePathFromTy(t, tailSegs, loc, peeled.pointeeTy, st);
      this.emit(`rt.gcAssignWrite(${goVar}, ${loc}, ${rhsTmp}, ${erased}, ${st});`);
      return true;
    }
    // 复合赋值 op=（core/02 §3.1 #7）
    const binOp = JSON.stringify(op.slice(0, -1));
    let p = this.tmp(`rt.place(${c}, ${st})`);
    if (peeled.lastGcIdx > 0) p = this.lvaluePath(t, t.path.slice(0, peeled.lastGcIdx), p, st);
    const goVar = this.tmp(`rt.gcRefVal(${p}, ${st})`);
    let loc = this.tmp(`rt.gcPlaceLoc(${goVar}, ${st})`);
    const tailSegs = t.path.slice(startIdx);
    if (tailSegs.length > 0) loc = this.lvaluePathFromTy(t, tailSegs, loc, peeled.pointeeTy, st);
    const rhs = this.gp(value).code;
    const gcOpHint = this.dispatchHintCode(stmtNode.inst?.opCall);
    this.emit(`rt.gcCompoundAssign(${goVar}, ${binOp}, ${loc}, ${rhs}, ${st}${gcOpHint !== null ? `, ${gcOpHint}` : ""});`);
    return true;
  }

  /** 模式匹配目标单次求值锚定（纯消费 matchGcAnchorByExpr，若经 gc 路径则返回 O 句柄与锚定位置） */
  private anchorGcTargetForMatch(target: Expr, st: string): { readonly place: string; readonly goVar: string | null } {
    const anchor = this.lookupMatchGcAnchor(target);
    if (anchor === null || anchor.peeled.nullable) {
      return { place: this.gplace(target), goVar: null };
    }
    const goVar = this.tmp(`rt.gcRefVal(${this.gplace(anchor.peeled.gcExpr)}, ${st})`);
    const anchored = this.emitGcSuffixFromObj(goVar, anchor.peeled.suffix, st);
    return { place: anchored.isPlace ? anchored.code : this.tmp(`rt.tmp(${anchored.code}, ${st})`), goVar };
  }

  /** 模式借用绑定守卫（设计卡 FC-8 / U4）：纯消费 guardSites 的 match_pat_borrow 点位，静态排除分支不发射守卫 */
  private emitGcPatGuardIfBorrowed(
    goVar: string | null,
    mm: string,
    pat: Pattern,
    st: string,
    mode: "all" | "borrowAll",
    guardNode: object,
  ): void {
    if (goVar === null) return;
    if (this.lookupGuardSites(guardNode, "match_pat_borrow").length === 0) return;
    const names = this.patNames(pat);
    const idxs: number[] = [];
    names.forEach((n, i) => {
      if (mode === "borrowAll" || !n.own) idxs.push(i);
    });
    if (idxs.length === 0) return;
    const cond = idxs.map((i) => `rt.isUniqueAt(${mm}[${i}].place, ${st})`).join(" || ");
    this.open(`if (${cond})`);
    const pgCell = `$pg${this.tmpN++}`;
    this.emit(`const ${pgCell} = rt.decl("<gc pat guard>", rt.gcEnterGuard(${goVar}, "Read", ${st}), true, ${st});`);
    this.emitBindKaGuard(guardNode, pgCell, true, st);
    this.close();
  }

  private isRangeExpr(e: Expr): boolean {
    return e.kind === "BinaryExpr" && (e.op === ".." || e.op === "..=");
  }

  private emitArenaPropagate(resCode: string, span: SourceSpan): string {
    const st = this.site(span);
    this.open(`if (rt.isFail(${resCode}, ${st}))`);
    this.emit(`const $pv = rt.propagate(${resCode}, ${this.fn?.fallible ?? false}, ${st});`);
    this.emitFnExitUnwind(st, "$pv");
    this.emit(`return $pv;`);
    this.close();
    return this.tmp(`rt.unwrap(${resCode}, ${st})`);
  }

  /**
   * 经中立层单一真值源 `classifyArenaGetRole` 分派 `get()` / `get_opt()` / `get_mut()` 并从 `ArenaEmitter.emitAccess` 发射。
   */
  private emitArenaGetWithRole(
    parent: ArenaGetParent,
    e: Expr,
  ): { readonly code: string; readonly isGuard: boolean } | null {
    const cls = classifyArenaGetRole(parent, e, this.resolveExprArenaTy, this.expandAliasFn);
    if (cls === null) return null;
    const st = this.site(e.span);
    const { call, role } = cls;
    if (
      call.method === "get" &&
      (role === "local_bind_read" || role === "ro_arg" || role === "method_recv" || role === "view_borrow")
    ) {
      this.onArenaBorrowGet?.(call.callExpr.span);
    }
    const ptrCode = this.gplace(call.recv);
    let op: ArenaOpKind;
    let track: "default_err" | "default_opt" = call.method === "get_opt" ? "default_opt" : "default_err";
    switch (role) {
      case "view_borrow":
        op = "borrow_read_slice";
        break;
      case "local_bind_mut":
        op = isArenaSliceOrStr(call.recvTy, this.expandAliasFn) ? "borrow_mut_slice" : "borrow_mut_obj";
        break;
      case "local_bind_read":
      case "ro_arg":
        op = "borrow_read_obj";
        break;
      case "method_recv":
        op = call.method === "get_mut" ? "borrow_mut_obj" : "borrow_read_obj";
        break;
      case "copy_slot":
        op = "read_copy";
        break;
    }
    const raw = this.tmp(
      this.arenaEmit.emitAccess({ op, track, ptrCode, span: e.span, astNode: e }, st),
    );
    const code = call.unwrapped ? this.emitArenaPropagate(raw, e.span) : raw;
    const isGuard = op !== "read_copy" && (call.unwrapped || track === "default_opt");
    return { code, isGuard };
  }

  private peelLastArenaIndirection(
    e: Expr,
  ): { readonly ptrExpr: Expr; readonly ptrTy: ArenaRefType; readonly indexExpr?: Expr; readonly fieldPath: string[] } | null {
    const fields: string[] = [];
    let cur: Expr = e;
    for (;;) {
      if (cur.kind === "UnaryExpr" && cur.op === "*") {
        const ot = this.resolveExprArenaTy(cur.operand);
        if (isArenaRef(ot)) return { ptrExpr: cur.operand, ptrTy: ot, fieldPath: fields.reverse() };
        cur = cur.operand;
        continue;
      }
      if (cur.kind === "FieldExpr") {
        const tt = this.resolveExprArenaTy(cur.target);
        fields.push(cur.name);
        if (isArenaRef(tt)) return { ptrExpr: cur.target, ptrTy: tt, fieldPath: fields.reverse() };
        cur = cur.target;
        continue;
      }
      if (cur.kind === "IndexExpr") {
        const tt = this.resolveExprArenaTy(cur.target);
        if (isArenaRef(tt) && !this.isRangeExpr(cur.index)) {
          return { ptrExpr: cur.target, ptrTy: tt, indexExpr: cur.index, fieldPath: fields.reverse() };
        }
        return null;
      }
      return null;
    }
  }

  private isTargetMethodMutSelf(
    recvInnerTy: TypeExpr | null,
    methodName: string,
    callExpr: Extract<Expr, { kind: "CallExpr" }>,
  ): boolean {
    const r = this.resolveType(recvInnerTy);
    if (r === null || r.kind !== "TypeName") return false;
    const owner = this.resolveOwnerName(nomName(r));
    const infos = this.methods.get(owner)?.get(methodName);
    if (infos === undefined || infos.length === 0) return false;
    const hit = this.pickMethodInfo(infos, callExpr.inst?.call) ?? infos[0];
    return hit?.decl.params.find((p) => p.isSelf)?.mode === "mut";
  }

  private emitArenaClosureMutCapture(init: Expr, capName: string, st: string): string {
    const peeled = this.peelLastArenaIndirection(init);
    if (peeled === null) return this.gplace(init);
    const ptrCode = this.gplace(peeled.ptrExpr);
    const indexCode = peeled.indexExpr !== undefined ? this.gp(peeled.indexExpr).code : undefined;
    const gCode = this.arenaEmit.emitAccess(
      { op: "borrow_mut_obj", track: "safe_direct", ptrCode, indexCode, fieldPath: peeled.fieldPath, span: init.span, astNode: init },
      st,
    );
    const cell = `$ac${this.tmpN++}`;
    this.emit(`const ${cell} = rt.decl(${JSON.stringify(`<arena cap ${capName}>`)}, ${gCode}, true, ${st});`);
    return this.tmp(`rt.arenaGuardAt(rt.read(${cell}, ${st}), ${st})`);
  }

  private guardListCode(guardVars: readonly string[], dynVar: string | null): string {
    if (dynVar === null) return `[${guardVars.join(", ")}]`;
    if (guardVars.length === 0) return dynVar;
    return `[${guardVars.join(", ")}, ...${dynVar}]`;
  }

  private emitGuardUpgrades(
    reserveVars: readonly string[],
    dynReserveVars: readonly string[],
    st: string,
  ): void {
    if (reserveVars.length > 0) {
      this.emit(`rt.gcUpgradeGuards([${reserveVars.join(", ")}], ${st});`);
    }
    for (const dg of dynReserveVars) {
      this.emit(`if (rt.lread(${dg}, ${st}).mode === "Reserve") rt.gcUpgradeGuard(${dg}, ${st});`);
    }
  }

  private emitMutPassClear(mutRefreshSlots: readonly { slotIdx: number; cellJs: string }[], st: string): void {
    const sf = this.fn?.sfVar;
    if (sf === null || sf === undefined) return;
    for (const s of mutRefreshSlots) {
      this.emit(`rt.gcShadowSet(${sf}, ${s.slotIdx}, null, ${st});`);
    }
  }

  private emitMutPassRestore(mutRefreshSlots: readonly { slotIdx: number; cellJs: string }[], st: string): void {
    const sf = this.fn?.sfVar;
    if (sf === null || sf === undefined) return;
    for (const s of mutRefreshSlots) {
      this.emit(`rt.gcShadowSet(${sf}, ${s.slotIdx}, J.cellGcVal(rt, ${s.cellJs}, ${st}), ${st});`);
    }
  }

  private wrapCallWithGuards(
    callJs: string,
    guardVars: readonly string[],
    dynVar: string | null,
    st: string,
    reserveVars: readonly string[] = [],
    dynReserveVars: readonly string[] = [],
    mutRefreshSlots: readonly { slotIdx: number; cellJs: string }[] = [],
    exclMark?: string,
  ): string {
    if (guardVars.length === 0 && dynVar === null && mutRefreshSlots.length === 0 && exclMark === undefined) return this.tmp(callJs);
    const out = `$r${this.tmpN++}`;
    this.emit(`let ${out};`);
    this.open(`try`);
    this.emitGuardUpgrades(reserveVars, dynReserveVars, st);
    this.emitMutPassClear(mutRefreshSlots, st);
    this.emit(`${out} = ${callJs};`);
    this.close(` finally {`);
    this.indent++;
    this.emitMutPassRestore(mutRefreshSlots, st);
    if (exclMark !== undefined) {
      this.emit(`rt.releaseTempExclFrom(${exclMark}, ${out});`);
    }
    if (guardVars.length > 0 || dynVar !== null) {
      this.emit(`rt.dropTempCells(${this.guardListCode(guardVars, dynVar)}, ${st});`);
    }
    this.close();
    return out;
  }

  private wrapEmittedLinesWithGuards(
    emittedLines: readonly string[],
    resExpr: string,
    guardVars: readonly string[],
    dynVar: string | null,
    st: string,
    reserveVars: readonly string[] = [],
    dynReserveVars: readonly string[] = [],
    mutRefreshSlots: readonly { slotIdx: number; cellJs: string }[] = [],
    exclMark?: string,
  ): string {
    const out = `$r${this.tmpN++}`;
    this.emit(`let ${out};`);
    this.open(`try`);
    this.emitGuardUpgrades(reserveVars, dynReserveVars, st);
    this.emitMutPassClear(mutRefreshSlots, st);
    for (const ln of emittedLines) this.lines.push("  " + ln);
    this.emit(`${out} = ${resExpr};`);
    this.close(` finally {`);
    this.indent++;
    this.emitMutPassRestore(mutRefreshSlots, st);
    if (exclMark !== undefined) {
      this.emit(`rt.releaseTempExclFrom(${exclMark}, ${out});`);
    }
    if (guardVars.length > 0 || dynVar !== null) {
      this.emit(`rt.dropTempCells(${this.guardListCode(guardVars, dynVar)}, ${st});`);
    }
    this.close();
    return out;
  }

  private wrapActionWithGuards(
    emitBody: () => string,
    guardVars: readonly string[],
    dynVar: string | null,
    st: string,
    reserveVars: readonly string[] = [],
    dynReserveVars: readonly string[] = [],
    mutRefreshSlots: readonly { slotIdx: number; cellJs: string }[] = [],
    exclMark?: string,
  ): string {
    if (guardVars.length === 0 && dynVar === null && mutRefreshSlots.length === 0 && exclMark === undefined) return emitBody();
    const saved = this.lines.length;
    const res = emitBody();
    const emittedLines = this.lines.splice(saved);
    return this.wrapEmittedLinesWithGuards(emittedLines, res, guardVars, dynVar, st, reserveVars, dynReserveVars, mutRefreshSlots, exclMark);
  }

  /**
   * 写入口 6b：直接经 arena 胖指针的 `@safe` 赋值/复合赋值（不含 PlaceCall）。
   * 沿 `LValue.path` 查找距叶最近的 `arena` 间接；若命中，按规范求值序先算右值（`=`）再过 `ArenaEmitter.emitAccess("write_single")` 写入。
   */
  private tryEmitArenaDirectAssign(
    t: LValue,
    c: string,
    op: string,
    value: Expr,
    span: SourceSpan,
    st: string,
  ): boolean {
    let ty: TypeExpr | null = this.declTypes.get(c) ?? null;
    const segHostTys: (TypeExpr | null)[] = [];
    let lastArenaIdx = -1;
    let hasPlaceCallAfter = false;
    let hasNonArenaIndexAfter = false;
    for (let i = 0; i < t.path.length; i++) {
      const seg = t.path[i]!;
      const rty = this.resolveType(ty);
      segHostTys.push(rty);
      if (seg.kind === "PlaceCall") {
        if (lastArenaIdx >= 0) hasPlaceCallAfter = true;
        ty = rty !== null && rty.kind === "TypeRef" ? (this.resolveType(rty.inner) ?? rty.inner) : null;
        continue;
      }
      if (rty !== null && isArenaRef(rty)) {
        lastArenaIdx = i;
        hasPlaceCallAfter = false;
        hasNonArenaIndexAfter = false;
        if (seg.kind === "field") ty = this.memberTy(rty, seg.name);
        else if (seg.kind === "deref") ty = this.resolveType(rty.inner) ?? rty.inner;
        else if (seg.kind === "index") {
          const inner = this.resolveType(rty.inner) ?? rty.inner;
          ty = inner.kind === "TypeSlice" ? inner.elem : null;
        }
        continue;
      }
      if (lastArenaIdx >= 0 && seg.kind === "index") hasNonArenaIndexAfter = true;
      if (ty === null) continue;
      if (seg.kind === "field") ty = this.memberTy(ty, seg.name);
      else if (seg.kind === "index") {
        const r = this.resolveType(ty);
        ty = r === null ? null : r.kind === "TypeArray" || r.kind === "TypeSlice" ? r.elem
          : r.kind === "TypeName" && (nomName(r) === "Vec" || nomName(r) === "SlotBuf" || nomName(r) === "InlineBuf") ? (r.segArgs[r.segArgs.length - 1]?.[0] ?? null) : null;
      } else if (seg.kind === "deref") {
        const r = this.resolveType(ty);
        ty = r !== null && r.kind === "TypeRef" ? (this.resolveType(r.inner) ?? r.inner) : null;
      }
    }
    if (lastArenaIdx < 0 || hasPlaceCallAfter) return false;

    const prefixSegs = t.path.slice(0, lastArenaIdx);
    const arenaSeg = t.path[lastArenaIdx]!;
    const tailSegs = t.path.slice(lastArenaIdx + 1);

    // 若 arena 间接之后还穿过非 arena 下标（如 `p.arr[i] = v`）：经 borrow_mut_obj 临时守卫定位并写入，完毕即释
    if (hasNonArenaIndexAfter) {
      const rhsCode = op === "=" ? this.gv(value) : "";
      let p = this.tmp(`rt.place(${c}, ${st})`);
      p = this.lvaluePath(t, prefixSegs, p, st);
      const indexCode = arenaSeg.kind === "index" ? this.gp(arenaSeg.index).code : undefined;
      const gFieldPath = arenaSeg.kind === "field" ? [this.fieldKeyFor(segHostTys[lastArenaIdx] ?? null, arenaSeg.name)] : [];
      const gCode = this.arenaEmit.emitAccess(
        { op: "borrow_mut_obj", track: "safe_direct", ptrCode: p, indexCode, fieldPath: gFieldPath, span, astNode: value },
        st,
      );
      const gLoc = this.tmp(`rt.tmp(${gCode}, ${st})`);
      this.open(`try`);
      let cur = this.tmp(`rt.arenaGuardAt(rt.lread(${gLoc}, ${st}), ${st})`);
      if (op === "=") {
        const lastTail = tailSegs[tailSegs.length - 1]!;
        if (lastTail.kind === "index") {
          for (let j = 0; j < tailSegs.length - 1; j++) cur = this.lvalueSeg(cur, tailSegs[j]!, st, segHostTys[lastArenaIdx + 1 + j] ?? null);
          const ix = this.gp(lastTail.index).code;
          this.emit(`rt.indexSet(${cur}, ${ix}, ${rhsCode}, false, ${st});`);
        } else {
          for (let j = 0; j < tailSegs.length; j++) cur = this.lvalueSeg(cur, tailSegs[j]!, st, segHostTys[lastArenaIdx + 1 + j] ?? null);
          this.emit(`rt.lwriteDyn(${cur}, ${rhsCode}, ${st});`);
        }
      } else {
        for (let j = 0; j < tailSegs.length; j++) cur = this.lvalueSeg(cur, tailSegs[j]!, st, segHostTys[lastArenaIdx + 1 + j] ?? null);
        const crhs = this.gp(value).code;
        this.emit(`rt.compoundAssign(${JSON.stringify(op.slice(0, -1))}, ${cur}, false, ${crhs}, ${st});`);
      }
      this.close(` finally {`);
      this.indent++;
      this.emit(`rt.dropTempCell(${gLoc}, ${st});`);
      this.close();
      return true;
    }

    const fieldPath: string[] = [];
    if (arenaSeg.kind === "field") fieldPath.push(this.fieldKeyFor(segHostTys[lastArenaIdx] ?? null, arenaSeg.name));
    for (let j = 0; j < tailSegs.length; j++) {
      const sg = tailSegs[j]!;
      if (sg.kind === "field") fieldPath.push(this.fieldKeyFor(segHostTys[lastArenaIdx + 1 + j] ?? null, sg.name));
      else return false;
    }

    if (op === "=") {
      // core/02 §3.1 第 7 条：先求值右值，再定位左值与下标，最后写入前过全侧表写检查点
      const rhsCode = this.gv(value);
      let p = this.tmp(`rt.place(${c}, ${st})`);
      p = this.lvaluePath(t, prefixSegs, p, st);
      const indexCode = arenaSeg.kind === "index" ? this.gp(arenaSeg.index).code : undefined;
      this.emit(
        `${this.arenaEmit.emitAccess(
          { op: "write_single", track: "safe_direct", ptrCode: p, indexCode, fieldPath, rhsCode, span, astNode: value },
          st,
        )};`,
      );
      return true;
    }
    let p = this.tmp(`rt.place(${c}, ${st})`);
    p = this.lvaluePath(t, prefixSegs, p, st);
    const indexCode = arenaSeg.kind === "index" ? this.gp(arenaSeg.index).code : undefined;
    const rhsCode = this.gp(value).code;
    this.emit(
      `${this.arenaEmit.emitAccess(
        {
          op: "write_single",
          track: "safe_direct",
          ptrCode: p,
          indexCode,
          fieldPath,
          rhsCode,
          compoundOp: op.slice(0, -1),
          span,
          astNode: value,
        },
        st,
      )};`,
    );
    return true;
  }
}

/** 生成器的公开入口 */
export function generateJs(inputs: readonly GenInput[], pkg: LoadedPackage | null = null, opts: GenOptions = {}): GenResult {
  return new JsGen(opts).generate(inputs, pkg);
}
