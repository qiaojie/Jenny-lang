// ============================================================================
// backend/c99/context —— C99-2a 显式编译上下文、常量池、类型查询与作用域管理
//
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7（零 verify/、backend/js/ 导入）。
// ============================================================================

import type { ArenaGetParent, ArenaGetRole } from "../../core/arena_access.ts";
import { decodeJennyCharCodePoint, decodeJennyStringLit } from "../../core/string_lit.ts";
import {
  lastTypeArgs,
  type Block,
  type BlueprintAssert,
  type BlueprintTestBlock,
  type ClosureExpr,
  stdFmtSinkKindOf,
  type ConstDecl,
  type ContractClause,
  type EnumDecl,
  type ErrorDecl,
  type Expr,
  type FnDecl,
  type IdentExpr,
  type ImplDecl,
  type ModuleFile,
  type StructDecl,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
} from "../../core/ast.ts";
import { hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import { collectSafeScopes, type SafeScopeInfo } from "../../core/safe_scope.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { buildBoundAliasContextFromFiles } from "../../sema/bound_alias.ts";
import { BUILTIN_ERRORS_ALL } from "../../sema/builtins.ts";
import { BASE_BUILTIN_INDEX } from "../../sema/builtin_index.ts";
import {
  buildLowerDropEffEnv,
  queryDropFlags,
  type DropEffEnv,
} from "../../sema/drop_eff.ts";
import { baseIndex, isBuiltinDeferredHost, type PredIndex } from "../../sema/predicates.ts";
import { buildConstIntIndex, makeEvalConstInt } from "../../sema/const_eval.ts";
import {
  canonicalTypeParts,
  computeTypeId64,
  evalLayout,
  evalTypeId,
  hashModKey,
  type TypeQueryContext,
} from "../../sema/type_id.ts";
import { declKeyOfDecl, installNameTable, modKeyIn, nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  AssocProjUnresolvedError,
  blueprintContractKey,
  computeImplId,
  makeProjTraitLookup,
  mergeTraitDeclContracts,
  reduceTypeWithAssoc,
  resolveImplTargetType,
  substSelfType,
  substTypeParamsStatic,
  tryResolveConcreteAssocProj,
  type AssocReduceContext,
  type ProjTraitLookup,
  type StructInvariantWeavePolicy,
} from "../../sema/type_subst.ts";
import {
  assocIndexFromProviderTable,
  settleImplProvidersFromFiles,
  type ImplProviderTable,
} from "../../sema/impl_providers.ts";
import {
  analyzeBuildCfg,
  buildLowerGcInput,
  collectMonoProgram,
  createMangleTable,
  LayoutRegistry,
  lowerModuleCleanup,
  lowerModuleGc,
  lowerParamAbi,
  lowerReturnAbi,
  makeStackDynLayoutDesc,
  renderBuildCfgHeader,
  sanitizeCIdent,
  type AbiLoweringContext,
  type BuildCfgMacros,
  type CLayoutDesc,
  type CParamAbi,
  type CReturnAbi,
  type CompositeRootSpec,
  type DropActionKind,
  type ErrorRegistryEntry,
  type FnCleanupPlan,
  type FnShadowPlan,
  type GcGuardSiteInfo,
  type LoweredCleanupProgram,
  type LoweredGcProgram,
  type MangleTable,
  type MonoFnInst,
  type MonoProgram,
  type MonoVTableInst,
  type RootSlotRef,
  type SafepointReason,
  type SafepointSite,
  type ShadowNullifyPoint,
  type ShadowSlotSpec,
} from "../lower/index.ts";
import {
  C99CodegenError,
  C99UnsupportedError,
  type C99CodegenInput,
  type C99CodegenOptions,
  type C99EntryMode,
  type C99GeneratedTestInfo,
} from "./types.ts";

/** P-40 v1.1 方案 1a：纯 TS 编译期计算字符串 32 位全雪崩非零哈希（与 rt_core.c / jrt.ts 逐位一致） */
export function fnv1a32Bytes(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function fmix32(h0: number): number {
  let h = h0 >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function strHash32NonZeroBytes(bytes: Uint8Array): number {
  const h = fmix32(fnv1a32Bytes(bytes));
  return h === 0 ? 1 : h;
}

/** 解析 Jenny 字符串字面量原文（含首尾引号）为真实 UTF-8 字符串（统一委托 core/string_lit.ts） */
export function unquoteJennyString(raw: string): string {
  return decodeJennyStringLit(raw);
}

/** 解析 Jenny 字符字面量原文（含首尾单引号）为 Unicode 标量值码点（统一委托 core/string_lit.ts） */
export function unquoteJennyChar(raw: string): number {
  return decodeJennyCharCodePoint(raw);
}

/** 只读指针唯一拼写入口定义在中立层 lower/layout.ts（abi.ts 的形参类型也要用），此处再导出供 backend/c99 各发射模块使用（D436） */
export { cConstPtr } from "../lower/layout.ts";

/** 将原始文本安全转义为 C 字符串字面量（带引号） */
export function cStringLiteral(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let out = '"';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    if (b === 0x5c) out += "\\\\";
    else if (b === 0x22) out += '\\"';
    else if (b === 0x0a) out += "\\n";
    else if (b === 0x0d) out += "\\r";
    else if (b === 0x09) out += "\\t";
    else if (b >= 0x20 && b <= 0x7e) out += String.fromCharCode(b);
    else out += `\\x${b.toString(16).padStart(2, "0")}" "`;
  }
  out += '"';
  return out;
}

export interface StaticStringEntry {
  readonly symName: string;
  readonly bytes: Uint8Array;
  readonly isAscii: boolean;
  readonly hash32: number;
}

export interface LocalBindingInfo {
  readonly name: string;
  readonly cName: string;
  /** 若变量存放在函数清理帧结构体中，则为 `fr.<field>` 访问路径；否则直接为 `cName` */
  readonly accessExpr: string;
  /** 若变量需要运行期失活标记（`drop`/`own`/循环重赋），则为 `fr.<field>_alive` */
  readonly aliveFlagExpr: string | null;
  readonly ty: TypeExpr;
  readonly layout: CLayoutDesc | null;
  readonly passKind: "value" | "const_ptr" | "mut_ptr";
  readonly dropAction: DropActionKind;
  readonly isBorrowBinding: boolean;
  readonly scopeDepth: number;
  /** MODE == 3 对应 FnShadowPlan 精确根槽引用（唯一真值源，不按裸名推断） */
  gcRootRef?: RootSlotRef | null;
  /** D411 / 设计卡 FC-1：var 视图绑定专属 arena 读/写守卫帧槽组（挂于本变量声明作用域深度） */
  arenaGuardSlots?: { readonly fieldName: string; readonly accessExpr: string; readonly aliveFlagExpr: string }[];
}

export interface C99CompRootBinding {
  readonly rootSlotId: number | null;
  readonly fieldName: string;
  readonly accessExpr: string;
  readonly aliveFlagExpr: string;
}

export interface TempShadowCleanup {
  readonly slotIdx: number;
  readonly frameMark: number;
  readonly scopeDepth: number;
}

/** 表达式求值产物（携带临时帧槽与可寻址/源绑定元数据，保证零泄漏） */
export interface EmittedVal {
  readonly expr: string;
  readonly ty: TypeExpr;
  /** 若该值当前托管在临时帧槽中，记录其 aliveFlagExpr */
  readonly tempAliveFlag: string | null;
  /** 若该值对应可寻址内存位，记录指针表达式 */
  readonly addrExpr: string | null;
  /** 若该值直接来自某个具名拥有所有权的局部绑定，记录其 aliveFlagExpr */
  readonly sourceLocalAliveFlag: string | null;
  /** 若该临时槽在 MODE=3 下挂接了 JN_GC_HOST_STACK_TEMP 复合根，记录其活标记、节点表达式与 rootSlotId */
  readonly tempCompRootAliveFlag?: string | null;
  readonly tempCompRootAccessExpr?: string | null;
  readonly tempCompRootSlotId?: number | null;
  /** 若该表达式在 MODE=3 下锚定了 FnShadowPlan.tempRootByExpr 直接影子槽，记录槽索引 */
  readonly tempShadowSlotIdx?: number | null;
  /** 若该值来自具名局部/形参且在 MODE=3 下有 FnShadowPlan 精确根引用，记录该引用与名字（零裸名回退） */
  readonly sourceLocalGcRootRef?: RootSlotRef | null;
  readonly sourceLocalName?: string | null;
}

/** 函数体已发射表达式的结果缓存（同时保留 coerce 前后值，供 KA/KB 守卫零重求值复用） */
export interface EmittedExprRecord {
  readonly val: EmittedVal;
  readonly rawVal: EmittedVal;
}

export interface C99ShadowPlanIndex {
  readonly plan: FnShadowPlan;
  readonly fnName: string;
  readonly needsShadowFrame: boolean;
  readonly paramSlotByNode: ReadonlyMap<object, RootSlotRef>;
  readonly paramSlotByName: ReadonlyMap<string, RootSlotRef>;
  readonly localSlotByNode: ReadonlyMap<object, ReadonlyMap<string, RootSlotRef>>;
  readonly tempSlotByNode: ReadonlyMap<object, RootSlotRef>;
  readonly kaSlotsByNode: ReadonlyMap<object, readonly ShadowSlotSpec[]>;
  readonly closureRootByNode: ReadonlyMap<object, CompositeRootSpec>;
  readonly returnTransitRoot: RootSlotRef | null;
  readonly ownConsumedArgExprs: ReadonlySet<Expr>;
  readonly safepointByNode: ReadonlyMap<object, readonly SafepointSite[]>;
  readonly safepointsByReason: ReadonlyMap<SafepointReason, readonly SafepointSite[]>;
  readonly nullifyByNode: ReadonlyMap<object, readonly ShadowNullifyPoint[]>;
  readonly emittedExprs: Set<Expr>;
  readonly anchoredTempNodes: Set<object>;
  readonly consumedDirectSlotIndices: Set<number>;
  readonly consumedCompositeRootIds: Set<number>;
  readonly consumedSafepointSites: Set<SafepointSite>;
  readonly consumedNullifyPoints: Set<ShadowNullifyPoint>;
  returnTransitConsumed: boolean;
}

export interface C99ShadowPlanCoverageEntry {
  readonly fnName: string;
  readonly directSlotCount: number;
  readonly consumedDirectSlots: number;
  readonly compositeRootCount: number;
  readonly consumedCompositeRoots: number;
  readonly tempRootCount: number;
  readonly anchoredTempRoots: number;
  readonly safepointCount: number;
  readonly consumedSafepoints: number;
  readonly nullifyCount: number;
  readonly consumedNullifies: number;
  readonly hasReturnTransit: boolean;
  readonly returnTransitConsumed: boolean;
}

export const FAULT_CODE_MAP: Readonly<Record<string, string>> = {
  IntegerOverflow: "JN_FAULT_INTEGER_OVERFLOW",
  DivideByZero: "JN_FAULT_DIVIDE_BY_ZERO",
  IndexOutOfBounds: "JN_FAULT_INDEX_OUT_OF_BOUNDS",
  BadLength: "JN_FAULT_BAD_LENGTH",
  ContractViolation: "JN_FAULT_CONTRACT_VIOLATION",
  RefcountOverflow: "JN_FAULT_REFCOUNT_OVERFLOW",
  OutOfMemory: "JN_FAULT_OUT_OF_MEMORY",
  StackOverflow: "JN_FAULT_STACK_OVERFLOW",
  RuntimeBorrowViolation: "JN_FAULT_RUNTIME_BORROW_VIOLATION",
  BorrowCountOverflow: "JN_FAULT_BORROW_COUNT_OVERFLOW",
  ArenaStaleAccess: "JN_FAULT_ARENA_STALE_ACCESS",
  HandlePoolDestroying: "JN_FAULT_HANDLE_POOL_DESTROYING",
  HandleDestroyWithLiveGuard: "JN_FAULT_HANDLE_DESTROY_WITH_LIVE_GUARD",
  FaultDuringTeardown: "JN_FAULT_FAULT_DURING_TEARDOWN",
  DomainSealedAccess: "JN_FAULT_DOMAIN_SEALED_ACCESS",
  GcCycleLeakDetected: "JN_FAULT_GC_CYCLE_LEAK_DETECTED",
  ExclusiveViolation: "JN_FAULT_EXCLUSIVE_VIOLATION",
  FfiBoundaryFault: "JN_FAULT_FFI_BOUNDARY_FAULT",
  FormatErrorInMemory: "JN_FAULT_FORMAT_ERROR_IN_MEMORY",
};

export interface FrameSlotRecord {
  readonly fieldName: string;
  readonly cTypeName: string;
  readonly ty: TypeExpr | null;
  readonly layout: CLayoutDesc | null;
  readonly dropAction: DropActionKind;
  readonly customDropFn?: string;
  scopeDepth: number;
  isTemp: boolean;
  /** MODE == 3 对应直接影子帧槽索引（词法作用域退出时按 RT-Vol.4 §5“先 drop 再摘除”同步置 NULL） */
  gcShadowSlotIdx?: number | null;
  /** MODE == 3 对应绑定复合根（先 drop 本槽载荷再摘链，严禁 LIFO 逆序提前摘链造成 GC_AUDIT_MISSED_ROOT） */
  gcCompRootAccessExpr?: string | null;
  gcCompRootAliveFlagExpr?: string | null;
}

export interface LoopTargetInfo {
  readonly label: string | null;
  readonly breakLabel: string;
  readonly continueLabel: string;
  readonly scopeDepth: number;
  /** P-23b：m=1 原位展开时 continue 仅清理循环体深度（保留 iter fn 自身局部状态），break 清理到 iter 根深度 */
  readonly continueScopeDepth?: number;
}

/** P-23b：当前正在原位展开的用户 iter fn 上下文 */
export interface C99IterInlineCtx {
  readonly iterExitLabel: string;
  readonly iterBaseDepth: number;
  readonly binary: boolean;
  readonly consuming: boolean;
  readonly yieldElemTy: TypeExpr;
  readonly yieldKeyTy: TypeExpr | null;
  readonly yieldValTy: TypeExpr | null;
  readonly mode: "direct" | "hoisted";
  readonly emitDirectYieldBody?: (
    yieldExprs: { readonly single?: string; readonly first?: string; readonly second?: string },
    yieldSpan: SourceSpan,
  ) => void;
  readonly hoistedCallFnName?: string;
  readonly hoistedEnvExpr?: string;
  readonly hoistedCtrlExpr?: string;
  readonly hoistedFirstIsZst?: boolean;
  readonly hoistedSecondIsZst?: boolean;
  readonly hoistedSingleIsZst?: boolean;
  /** 若外层 iter fn 被转发进嵌套提升体，失败/早停时需返回给外层 __jn_ybody 的控制码 */
  readonly forwardBreakOnNonZero?: boolean;
}

/** P-23b：m >= 2 多 yield 提升的局部函数体上下文（约定返回值 0/1/2/3+2k/4+2k） */
export interface C99HoistedYBodyCtx {
  readonly outerRetAbi: CReturnAbi;
  readonly outerRetSpec: FnDecl["ret"];
  readonly outerIsTestFn: boolean;
  readonly retSlotPtrExpr: string | null;
  readonly outFailPtrExpr: string | null;
  readonly ownLoopLabel: string | null;
  /** 由内向外枚举的外层循环标签（0-based index k 对应 break=3+2k、continue=4+2k） */
  readonly outerLoopLabels: readonly (string | null)[];
}

export interface CatchTargetInfo {
  readonly label: string;
  readonly errVar: string;
  readonly scopeDepth: number;
}

export interface C99ParamInfo extends CParamAbi {
  readonly concreteType: TypeExpr;
  readonly layout: CLayoutDesc | null;
}

export interface ClosureRecord {
  readonly id: number;
  readonly expr: ClosureExpr;
  readonly envStructName: string;
  readonly fnName: string;
  readonly dropFnName: string | null;
  readonly isHeap: boolean;
  readonly captures: readonly {
    readonly name: string;
    readonly fieldName: string;
    readonly mode: "mut" | "own" | "copy" | null;
    readonly ty: TypeExpr;
    readonly cFieldType: string;
    /** env 里按指针存放（栈闭包的 mut / 默认只读借用捕获）；D436 起由生成处直接记录，不再从 cFieldType 字符串反推 */
    readonly isPtrField: boolean;
    readonly dropAction: DropActionKind;
  }[];
  readonly paramAbis: readonly C99ParamInfo[];
  readonly retAbi: CReturnAbi;
  readonly typeEnv: ReadonlyMap<string, TypeExpr>;
  readonly selfType: TypeExpr | null;
}

export interface ErrorVariantMeta {
  readonly errorName: string;
  readonly variantName: string;
  readonly normTypeKey: string;
  readonly code: bigint;
  readonly declaredMessage: string | null;
  readonly isBuiltin: boolean;
  readonly hasNode: boolean;
  readonly scalarFields: readonly { readonly name: string; readonly ty: TypeExpr; readonly cType: string; readonly defaultExpr: Expr | null }[];
  readonly stringFields: readonly { readonly name: string; readonly ty: TypeExpr; readonly defaultExpr: Expr | null }[];
  readonly hasParent: boolean;
  readonly parentFieldName: string | null;
  readonly parentDefaultExpr: Expr | null;
  readonly tupleFields: readonly { readonly index: number; readonly ty: TypeExpr; readonly cType: string; readonly isString: boolean }[];
  readonly nodeStructName: string | null;
  readonly dropPayloadFnName: string | null;
  readonly extractParentFnName: string | null;
  readonly customMessageFnName: string | null;
}

export interface UnitCodeBuffer {
  readonly typedefs: string[];
  readonly publicFwdDecls: string[];
  readonly internalIterFwdDecls: string[];
  readonly privateFwdDecls: string[];
  readonly helpers: string[];
  readonly defs: string[];
}

export interface GcC99TypeEntry {
  readonly idx: number;
  readonly key: string;
  readonly typeName: string;
  readonly dropFnName: string | null;
  readonly nativeTeardownFnName: string | null;
  readonly teardownFieldCount: number;
  readonly teardownFieldFnName: string | null;
  readonly traceFnName: string | null;
  readonly detachFnName: string | null;
}

export interface ActiveFnStructInvariant {
  readonly st: StructDecl;
  readonly invExprs: readonly Expr[];
  readonly selfType: TypeExpr;
  readonly policy: StructInvariantWeavePolicy;
}

export interface ActiveFnState {
  readonly fnName: string;
  readonly mangledName: string;
  /** 词法/名字解析所属模块键（跨模块原位展开 iter fn 期间可临时切换至定义模块） */
  modKey: string;
  /** 物理输出 TU 键（不可变：外提函数 typedef/前向声明/清理帧/定义均写入调用方物理 TU） */
  readonly outputUnitKey: string;
  readonly decl: FnDecl | null;
  implDecl: ImplDecl | null;
  selfType: TypeExpr | null;
  /** D464（设计卡 FC-15）：函数入口一次性求出的有效契约列表，供 requires / oldSnapshots / ensures 共享同一批 AST 节点引用 */
  readonly contracts: readonly ContractClause[];
  readonly structInvariant?: ActiveFnStructInvariant | null;
  typeEnv: ReadonlyMap<string, TypeExpr>;
  typeParams?: readonly TypeParam[];
  traitKey?: string | null;
  readonly retAbi: CReturnAbi;
  readonly retSpec: FnDecl["ret"];
  readonly isTestFn: boolean;
  readonly cleanupPlan: FnCleanupPlan | null;
  readonly gcShadowPlan: FnShadowPlan | null;
  /** 统一编译期/运行期穷尽消费索引（唯一真值源，取代旧散落并行表） */
  readonly gcShadowIndex: C99ShadowPlanIndex | null;
  /** 按 FnShadowPlan.compositeRoots.rootSlotId 精确索引的活跃复合根绑定 */
  readonly gcCompRootBySlotId: Map<number, C99CompRootBinding>;
  readonly gcCompRootFieldNames: string[];
  /** 无拥有帧槽的临时直接影子槽清零列表（随 emitTempDropsSince / 作用域出口 / 拆栈置 NULL） */
  readonly tempShadowCleanups: TempShadowCleanup[];
  /** 函数体已发射 Expr 节点的求值产物表（供 KA/KB 守卫直接复用，杜绝重复 emitExpr） */
  readonly emittedExprVals: Map<Expr, EmittedExprRecord>;
  /** 重复进入 emitExpr 的函数体 Expr 列表（由 verifyShadowPlanClosure 在全 GC 模式下失败关闭） */
  readonly duplicateEmittedExprs: Expr[];
  /** 外部声明表达式展开深度（顶层 const / 默认参数 / 字段默认值 / 契约 ensures / 原位 iter fn，展开期间不计入体重复发射） */
  externalExprDepth: number;
  readonly activeGcGuardSites: ReadonlyMap<object, readonly GcGuardSiteInfo[]>;
  readonly rcheckRoots: Map<string, string>;
  readonly frameStructName: string;
  readonly frameCleanupFnName: string;
  readonly frameSlots: FrameSlotRecord[];
  scopeStack: Map<string, LocalBindingInfo>[];
  loopStack: LoopTargetInfo[];
  readonly catchStack: CatchTargetInfo[];
  readonly oldSnapshots: Map<Expr, { readonly varName: string; readonly ty: TypeExpr }>;
  /** R04 §5.3：当前 uncheck(seq1, ...) 围栏中免检下标边界的序列绑定名集合 */
  readonly uncheckSeqs: Set<string>;
  /** P-23b：当前正在原位展开的用户 iter fn 栈 */
  readonly iterInlineStack: C99IterInlineCtx[];
  /** P-23b：若本函数为 m >= 2 多 yield 提升的局部函数体，保存其控制码回传与返回槽信息 */
  readonly hoistedYBody?: C99HoistedYBodyCtx | null;
  /** 本函数当前正在发射的代码行（插入到帧声明之后） */
  readonly bodyLines: string[];
  indent: number;
  usesCleanupFrame: boolean;
  usesFrameStackMark: boolean;
}

/**
 * 表达式/语句/闭包互递归的只读发射回调表（Ref-3 破环注入）：
 * 由顶层 `index.ts` 在 `generateC99Program` 构造 `C99CodegenCtx` 时一次性传入，不可变；
 * 仅依赖 `core/ast.ts`、`core/arena_access.ts`、`frontend/span.ts` 与本文件类型，保持 `context.ts` 位于 Layer 1（0 兄弟导入）。
 */
export interface C99EmitOps {
  readonly emitExpr: (
    ctx: C99CodegenCtx,
    e: Expr,
    expectedTy?: TypeExpr,
    allowReemitExternal?: boolean,
    discardResult?: boolean,
    arenaChainForceTemp?: boolean,
    suppressToDyn?: boolean,
  ) => EmittedVal;
  readonly emitExprWithArenaParent: (
    ctx: C99CodegenCtx,
    e: Expr,
    parent: ArenaGetParent,
    expectedTy?: TypeExpr,
    arenaForceTempGuard?: boolean,
  ) => { readonly val: EmittedVal; readonly arenaRole: ArenaGetRole | null; readonly arenaInPlace: boolean };
  readonly emitIdentExpr: (
    ctx: C99CodegenCtx,
    e: IdentExpr,
    expectedTy?: TypeExpr,
  ) => EmittedVal;
  readonly emitBlock: (
    ctx: C99CodegenCtx,
    blk: Block,
    expectedTy?: TypeExpr,
    discardResult?: boolean,
  ) => EmittedVal;
  readonly emitDivergeJump: (
    ctx: C99CodegenCtx,
    form: "return" | "break" | "continue",
    value: Expr | null,
    label: string | null,
    span: SourceSpan,
  ) => void;
  readonly emitClosureBodyDef: (
    ctx: C99CodegenCtx,
    rec: ClosureRecord,
  ) => void;
}

export class C99CodegenCtx {
  readonly input: C99CodegenInput;
  readonly opts: C99CodegenOptions;
  readonly ptrBytes: 4 | 8;
  readonly headKey: string;
  readonly entryMode: C99EntryMode;
  readonly lineDirectives: boolean;

  readonly structs = new Map<string, StructDecl>();
  readonly enums = new Map<string, EnumDecl>();
  readonly errors = new Map<string, ErrorDecl>();
  readonly allEnums = new Map<string, EnumDecl | ErrorDecl>();
  readonly typeAliases = new Map<string, TypeAliasDecl>();
  readonly traits = new Map<string, TraitDecl>();
  readonly fns = new Map<string, FnDecl>();
  readonly constDecls = new Map<string, ConstDecl>();
  /** D494：结构体体内声明的关联常量（不含 impl 常量） */
  readonly structBodyConstDecls = new Map<string, ConstDecl>();
  /** D494：固有 impl 关联常量按成员名分组（优先复用检查器写入的 implId，缺失时按完整目标类型精确匹配） */
  readonly implConstDecls = new Map<string, { readonly impl: ImplDecl; readonly decl: ConstDecl; implId: string }[]>();
  readonly implDecls: ImplDecl[] = [];
  readonly implById = new Map<string, ImplDecl>();
  readonly methodsByOwner = new Map<string, { readonly impl: ImplDecl; readonly fn: FnDecl; readonly traitKey: string | null }[]>();
  readonly blueprintContracts = new Map<string, FnDecl>();
  readonly userDropTypes = new Set<string>();
  readonly errorModKeys = new Map<string, string>();
  readonly projTraitLookup: ProjTraitLookup;
  readonly providerTable: ImplProviderTable;
  private readonly substOverrideStack: {
    readonly typeEnv: ReadonlyMap<string, TypeExpr>;
    readonly typeParams: readonly TypeParam[];
    readonly selfType: TypeExpr | null;
    readonly traitKey: string | null;
  }[] = [];

  readonly query: TypeQueryContext;
  readonly predIndex: PredIndex;
  readonly dropEffEnv: DropEffEnv<string>;
  readonly layoutRegistry: LayoutRegistry;
  readonly abiCtx: AbiLoweringContext;
  readonly mangler: MangleTable;
  readonly mono: MonoProgram;
  readonly cleanup: LoweredCleanupProgram;
  readonly loweredGc: LoweredGcProgram | null;
  readonly safeScopesByFile = new Map<string, readonly SafeScopeInfo[]>();
  readonly buildCfgMacros: BuildCfgMacros;
  readonly buildCfgHeader: string;

  /** 单态化函数快速索引 */
  readonly monoFnByKey = new Map<string, MonoFnInst>();
  readonly monoFnByDecl = new Map<FnDecl, MonoFnInst[]>();
  readonly vtableByKey = new Map<string, MonoVTableInst>();
  readonly errorMetaByCode = new Map<bigint, ErrorVariantMeta>();
  readonly errorMetaByName = new Map<string, ErrorVariantMeta>();
  readonly errorCodeSetByOwner = new Map<string, bigint[]>();

  /** GC 运行期类型描述符表（唯一消费 lowerModuleGc()，索引 0 为 <none>） */
  readonly gcTypeEntries: GcC99TypeEntry[] = [
    {
      idx: 0,
      key: "<none>",
      typeName: "<none>",
      dropFnName: null,
      nativeTeardownFnName: null,
      teardownFieldCount: 0,
      teardownFieldFnName: null,
      traceFnName: null,
      detachFnName: null,
    },
  ];
  readonly gcTypeIdxByKey = new Map<string, number>([["<none>", 0]]);
  readonly gcTraceFnByKey = new Map<string, string>();
  readonly gcDetachFnByKey = new Map<string, string>();
  readonly shadowPlanCoverages: C99ShadowPlanCoverageEntry[] = [];

  /** 静态字符串字面量池（按字节内容去重） */
  readonly stringPool = new Map<string, StaticStringEntry>();
  /** 自动生成的析构/合成/辅助函数去重表 */
  readonly emittedDropFns = new Map<string, string>();
  readonly emittedEqFns = new Map<string, string>();
  readonly emittedOrdFns = new Map<string, string>();
  readonly emittedHashFns = new Map<string, string>();
  readonly emittedCloneFns = new Map<string, string>();
  readonly emittedDefaultFns = new Map<string, string>();
  readonly emittedDisplayFns = new Map<string, string>();
  readonly emittedDebugFns = new Map<string, string>();
  readonly emittedDisplayToStringFns = new Map<string, string>();
  readonly emittedFmtWriteCharFns = new Map<string, string>();
  readonly emittedVTableStructs = new Set<string>();
  emittedFmtDispatchHelpers = false;
  readonly emittedVecHelpers = new Map<string, string>();
  readonly emittedVecExtendHelpers = new Map<string, string>();
  readonly emittedSlotBufHelpers = new Map<string, string>();
  readonly emittedInlineBufHelpers = new Map<string, string>();
  readonly emittedOwnDrainHelpers = new Map<string, { readonly structName: string; readonly dropFnName: string; readonly gcTypeIdx: number | null }>();
  readonly emittedClosures: ClosureRecord[] = [];
  readonly generatedTests: C99GeneratedTestInfo[] = [];
  /** 多模块防火墙：模块键 -> 文件茎名、每 TU 独立代码缓冲 */
  readonly modSlugByKey = new Map<string, string>();
  readonly unitBuffers = new Map<string, UnitCodeBuffer>();
  activeUnitKey = "__entry__";

  /** C 源码公共分层缓冲（jn_common.h / jn_common.c / jn_entry.c） */
  readonly bufTypedefs: string[] = [];
  readonly bufRodataExterns: string[] = [];
  readonly bufRodata: string[] = [];
  readonly bufCommonExterns: string[] = [];
  readonly bufFwdDecls: string[] = [];
  readonly bufHelpers: string[] = [];
  readonly bufVtables: string[] = [];
  readonly bufDefs: string[] = [];
  readonly bufEntry: string[] = [];

  /** 正在生成的当前函数状态 */
  activeFn: ActiveFnState | null = null;
  private readonly boundEmitOps: C99EmitOps | null;
  private tmpSeq = 0;
  private labelSeq = 0;
  private closureSeq = 0;

  get emitOps(): C99EmitOps {
    if (this.boundEmitOps === null) {
      throw new C99CodegenError(
        "EMIT_OPS_UNBOUND",
        "C99CodegenCtx 未注入只读发射回调表 C99EmitOps（请经 generateC99Program 或显式传入 emitOps 构造）",
      );
    }
    return this.boundEmitOps;
  }

  constructor(input: C99CodegenInput, opts: C99CodegenOptions = {}, emitOps?: C99EmitOps) {
    this.input = input;
    this.opts = opts;
    this.boundEmitOps = emitOps ?? null;
    this.ptrBytes = input.targetPtrBytes ?? 8;
    this.headKey = input.files[0] !== undefined ? modKeyIn(input.files[0], "<main>") : "<main>";
    this.entryMode = opts.entryMode ?? { kind: "main" };
    this.lineDirectives = opts.lineDirectives ?? !(opts.release ?? false);
    this.mangler = createMangleTable();

    // 1. 收集全部顶层声明并执行入口级失败关闭检查（FC-7）
    const methodsMapForPred = new Map<string, FnDecl>();
    const allFiles: readonly ModuleFile[] = input.files;
    // 独立建立本程序唯一名表，避免受同一进程内其他前端/jrt 调用残留的全局 activeNames 污染
    installNameTable([...allFiles, ...(input.blueprintFiles ?? [])]);
    // D396 / FC-15：先收集全部 TypeAliasDecl，确保 blueprintContracts 与 ImplDecl 展开目标别名时均可读到完整别名表
    for (const f of [...(input.blueprintFiles ?? []), ...allFiles]) {
      const mk0 = modKeyIn(f, this.headKey);
      for (const it of f.items) {
        if (it.kind === "TypeAliasDecl") {
          const un = unameOfKey(declKeyOfDecl(mk0, it.name));
          this.typeAliases.set(un, it);
          if (!this.typeAliases.has(it.name)) this.typeAliases.set(it.name, it);
        }
      }
    }
    const implOwnerOf = (d: ImplDecl): string => {
      const t = resolveImplTargetType(d, this.typeAliases);
      if (t.kind === "TypeName") return nomName(t);
      if (t.kind === "TypeSlice") return t.mutable ? "mut []T" : "[]T";
      return nomName(d.target);
    };
    // P-06 v2.2：预装内建 Trait 声明（FmtWrite / Display / Debug 等）供虚表结构体与默认方法槽发射使用
    for (const tName of ["Eq", "Ord", "Hash", "Default", "Clone", "FmtWrite", "Display", "Debug"] as const) {
      const bd = BASE_BUILTIN_INDEX.decls.traits[tName];
      if (bd !== undefined) this.traits.set(tName, bd as unknown as TraitDecl);
    }

    for (const bp of input.blueprintFiles ?? []) {
      const bmk = modKeyIn(bp, this.headKey);
      for (const it of bp.items) {
        if (it.kind === "FnDecl") {
          // 关闭 D443（设计卡 FC-5）：自由函数仅按声明唯一身份键登记，严禁再写裸名键致跨模块串挂；同时保留 .jni 上的 @std_fmt_sink 声明供双后端单源判定
          if (it.contracts.length > 0 || stdFmtSinkKindOf(it, null, bp.pkgId) !== null) {
            const k = blueprintContractKey({ modKey: bmk, fnName: it.name });
            if (k !== null) this.blueprintContracts.set(k, it);
          }
        } else if (it.kind === "TraitDecl") {
          // D464（设计卡 FC-16）：配对 .jni 蓝图的 TraitDecl 须提前入表以保留其 requires/ensures 契约
          const un = unameOfKey(declKeyOfDecl(bmk, it.name));
          const merged = mergeTraitDeclContracts(this.traits.get(un), it);
          this.traits.set(un, merged);
          if (!this.traits.has(it.name)) this.traits.set(it.name, merged);
        } else if (it.kind === "ImplDecl") {
          for (const m of it.members) {
            if (m.kind === "FnDecl" && (m.contracts.length > 0 || m.vis === "pub")) {
              const k = blueprintContractKey({
                modKey: bmk,
                fnName: m.name,
                implDecl: it,
                typeAliases: this.typeAliases,
              });
              if (k !== null) this.blueprintContracts.set(k, m);
            }
          }
        }
      }
    }

    for (const f of allFiles) {
      const mk = modKeyIn(f, this.headKey);
      if (f.span.file !== "") {
        const scopes = collectSafeScopes(f);
        if (scopes.length > 0) {
          const prev = this.safeScopesByFile.get(f.span.file) ?? [];
          this.safeScopesByFile.set(f.span.file, [...prev, ...scopes]);
        }
      }
      for (const it of f.items) {
        switch (it.kind) {
          case "ImportCDecl":
            throw new C99UnsupportedError("C99_UNSUPPORTED_DECL", "import c", "v0.3", "C FFI 留待 v0.3", it.span);
          case "SpinFnDecl":
            throw new C99UnsupportedError("C99_UNSUPPORTED_DECL", "@spin fn", "v0.3", "编译期 @spin 函数暂不支持 C99 生成", it.span);
          case "SpinIfDecl":
            throw new C99UnsupportedError("C99_UNSUPPORTED_DECL", "@spin if", "v0.3", "未裁剪的顶层 @spin if 不可进入 C99 生成", it.span);
          case "StaticDecl":
            if (it.attrs.some((a) => a.name === "tls")) {
              throw new C99UnsupportedError("C99_UNSUPPORTED_DECL", "@tls static", "v0.4", "线程局部静态变量留待 v0.4", it.span);
            }
            this.checkTypeSupported(it.type, it.span);
            break;
          case "StructDecl": {
            const un = unameOfKey(declKeyOfDecl(mk, it.name));
            // 关闭 D418：配对 .jn 重述 struct 省略 invariant 时，继承 .jni 蓝图结构体声明中的 InvariantClause/InvariantBlock，禁止覆写丢失
            const prev = this.structs.get(un);
            const hasOwnInv = it.members.some((m) => m.kind === "InvariantClause" || m.kind === "InvariantBlock");
            const prevInvs = prev !== undefined && !hasOwnInv
              ? prev.members.filter((m) => m.kind === "InvariantClause" || m.kind === "InvariantBlock")
              : [];
            const mergedStruct: StructDecl = prevInvs.length > 0
              ? { ...it, members: [...it.members, ...prevInvs] }
              : it;
            this.structs.set(un, mergedStruct);
            if (!this.structs.has(it.name) || prevInvs.length > 0 || hasOwnInv) this.structs.set(it.name, mergedStruct);
            for (const m of mergedStruct.members) {
              if (m.kind === "DelegateClause") {
                throw new C99UnsupportedError("C99_UNSUPPORTED_DECL", "delegate", "v0.3", "委托子句尚未放开", m.span);
              }
              if (m.kind === "ConstDecl") {
                this.constDecls.set(`${un}.${m.name}`, m);
                this.structBodyConstDecls.set(`${un}.${m.name}`, m);
                if (!this.constDecls.has(`${it.name}.${m.name}`)) this.constDecls.set(`${it.name}.${m.name}`, m);
                if (!this.structBodyConstDecls.has(`${it.name}.${m.name}`)) this.structBodyConstDecls.set(`${it.name}.${m.name}`, m);
              }
            }
            break;
          }
          case "EnumDecl": {
            const un = unameOfKey(declKeyOfDecl(mk, it.name));
            this.enums.set(un, it);
            this.allEnums.set(un, it);
            if (!this.enums.has(it.name)) {
              this.enums.set(it.name, it);
              this.allEnums.set(it.name, it);
            }
            break;
          }
          case "ErrorDecl": {
            const un = unameOfKey(declKeyOfDecl(mk, it.name));
            this.errors.set(un, it);
            this.allEnums.set(un, it);
            this.errorModKeys.set(un, mk);
            if (!this.errors.has(it.name)) {
              this.errors.set(it.name, it);
              this.allEnums.set(it.name, it);
              this.errorModKeys.set(it.name, mk);
            }
            break;
          }
          case "TypeAliasDecl": {
            const un = unameOfKey(declKeyOfDecl(mk, it.name));
            this.typeAliases.set(un, it);
            if (!this.typeAliases.has(it.name)) this.typeAliases.set(it.name, it);
            break;
          }
          case "TraitDecl": {
            const dk = declKeyOfDecl(mk, it.name);
            const un = unameOfKey(dk);
            const merged = mergeTraitDeclContracts(this.traits.get(un), it);
            this.traits.set(un, merged);
            this.traits.set(dk, merged);
            if (!this.traits.has(it.name) || merged !== it) {
              this.traits.set(it.name, mergeTraitDeclContracts(this.traits.get(it.name), merged));
            }
            break;
          }
          case "ConstDecl": {
            const un = unameOfKey(declKeyOfDecl(mk, it.name));
            this.constDecls.set(un, it);
            if (!this.constDecls.has(it.name)) this.constDecls.set(it.name, it);
            break;
          }
          case "FnDecl": {
            if (it.body !== null) {
              if (it.isAsync) throw new C99UnsupportedError("C99_UNSUPPORTED_FN", "async fn", "v0.4", "异步函数留待 v0.4", it.span);
              if (it.variadic !== null) throw new C99UnsupportedError("C99_UNSUPPORTED_FN", "variadic fn", "v0.3", "可变参数函数暂不支持", it.span);
              if (it.attrs.some((a) => a.name === "export_c")) {
                throw new C99UnsupportedError("C99_UNSUPPORTED_FN", "@export_c", "v0.3", "C 导出留待 v0.3", it.span);
              }
            }
            const un = unameOfKey(declKeyOfDecl(mk, it.name));
            // 优先保留带函数体的实现声明，防止 .jni 桩覆盖 .jn 实现；绝不写入裸名覆盖他模块私有函数（设计卡 FC-14 / 核对补充 1）
            if (!this.fns.has(un) || it.body !== null) this.fns.set(un, it);
            break;
          }
          case "ImplDecl": {
            this.implDecls.push(it);
            const host = hostOfImpl(it);
            const owner = implOwnerOf(it);
            const traitKey = it.forType !== null ? nomName(it.target) : null;
            for (const m of it.members) {
              if (m.kind === "DelegateClause") {
                throw new C99UnsupportedError("C99_UNSUPPORTED_DECL", "delegate", "v0.3", "委托子句尚未放开", m.span);
              }
              if (m.kind === "AssocTypeBinding") {
                continue;
              }
              if (m.kind === "ConstDecl") {
                this.constDecls.set(`${owner}.${m.name}`, m);
                if (it.forType === null) {
                  const list = this.implConstDecls.get(m.name) ?? [];
                  const isImplSrc = !f.span.file.endsWith(".jni");
                  if (isImplSrc) list.unshift({ impl: it, decl: m, implId: "" });
                  else list.push({ impl: it, decl: m, implId: "" });
                  this.implConstDecls.set(m.name, list);
                }
                continue;
              }
              if (m.kind === "FnDecl") {
                if (m.body !== null) {
                  if (m.isAsync) throw new C99UnsupportedError("C99_UNSUPPORTED_FN", "async fn", "v0.4", "异步方法留待 v0.4", m.span);
                }
                if (isDropHook(m, host)) this.userDropTypes.add(owner);
                methodsMapForPred.set(`${owner}.${m.name}`, m);
                const list = this.methodsByOwner.get(owner) ?? [];
                list.push({ impl: it, fn: m, traitKey });
                this.methodsByOwner.set(owner, list);
              }
            }
            break;
          }
          default:
            break;
        }
      }
    }

    // FFI-1（P-39 §4 / 第 0 步核对补充 #8）：内建 0B 标记类型 Phantom<T> 复用空结构体路径（用户同名 struct Phantom 优先遮蔽）
    if (!this.structs.has("Phantom")) {
      const fakeSpan: SourceSpan = { file: "", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };
      this.structs.set("Phantom", {
        kind: "StructDecl",
        attrs: [{ kind: "Attribute", name: "builtin", args: [], hasParens: false, span: fakeSpan }],
        vis: "pub",
        name: "Phantom",
        typeParams: [{ kind: "TypeParam", name: "T", isConst: false, constType: null, bounds: [], span: fakeSpan }],
        members: [],
        span: fakeSpan,
      });
    }

    const allFilesForIndex: readonly ModuleFile[] = [
      ...(input.blueprintFiles ?? []),
      ...input.files,
    ];
    const inputTableMatchesFiles =
      input.providerTable !== undefined &&
      allFilesForIndex.every((f) =>
        f.items.every((it) => it.kind !== "ImplDecl" || input.providerTable!.runtime.implKeyByDecl.has(it)),
      );
    const providerTable = inputTableMatchesFiles
      ? input.providerTable!
      : settleImplProvidersFromFiles(allFilesForIndex, { targetPtrBytes: this.ptrBytes });
    this.providerTable = providerTable;
    const boundAliasCtx = buildBoundAliasContextFromFiles(allFilesForIndex);
    const projTraitLookup = makeProjTraitLookup(this.traits, boundAliasCtx);
    this.projTraitLookup = projTraitLookup;
    const assocIndex = assocIndexFromProviderTable(providerTable);
    const constIntIndex = buildConstIntIndex(allFilesForIndex, this.typeAliases, this.headKey, [], {
      providerTable,
      targetPtrBytes: this.ptrBytes,
    });
    const evalConstInt = makeEvalConstInt(
      constIntIndex,
      (tq) => {
        if (tq.op !== "sizeof" && tq.op !== "alignof") return null;
        const layout = evalLayout(tq.targetType, this.query);
        if (layout === null) return null;
        return { kind: "int", v: BigInt(tq.op === "sizeof" ? layout.size : layout.align), ty: "usize" };
      },
      () => this.ptrBytes,
      () => {
        const top = this.substOverrideStack[this.substOverrideStack.length - 1];
        return top !== undefined ? top.typeEnv : this.activeFn?.typeEnv;
      },
    );
    const assocReduceCtx: AssocReduceContext = {
      assocIndex,
      traits: this.traits,
      typeAliases: this.typeAliases,
      boundAliasCtx,
      projTraitLookup,
      evalConstInt,
      targetPtrBytes: this.ptrBytes,
    };
    const implIdOpts = {
      typeAliases: this.typeAliases,
      boundAliasCtx,
      targetPtrBytes: this.ptrBytes,
      evalConstInt,
    } as const;
    for (const list of this.implConstDecls.values()) {
      for (const entry of list) {
        entry.implId = computeImplId(entry.impl, implIdOpts);
      }
    }
    for (const it of this.implDecls) {
      const id = computeImplId(it, implIdOpts);
      const hasBody = it.members.some((m) => m.kind === "FnDecl" && m.body !== null);
      const prev = this.implById.get(id);
      if (prev === undefined || (hasBody && !prev.members.some((m) => m.kind === "FnDecl" && m.body !== null))) {
        this.implById.set(id, it);
      }
    }

    const resolveAssoc = (t: TypeName): TypeExpr | null =>
      tryResolveConcreteAssocProj(t, assocReduceCtx);

    const resolveType = (raw: TypeExpr): TypeExpr =>
      reduceTypeWithAssoc(raw, assocReduceCtx, { strict: true });

    const pkgModPrefix = input.files[0]?.module !== null && input.files[0]?.module !== undefined
      ? `<main>::${input.files[0].module.path.join(".")}`
      : "<main>";

    this.query = {
      pkgModPrefix,
      pkgRootId: input.files[0]?.pkgId,
      targetPtrBytes: this.ptrBytes,
      structs: this.structs,
      enums: this.enums,
      errors: this.errors,
      resolveType,
      evalConstInt,
      projTraitLookup,
    };

    this.predIndex = baseIndex({
      structs: this.structs,
      enums: this.allEnums,
      typeAliases: this.typeAliases,
      traits: this.traits,
      methods: methodsMapForPred,
      resolveAssoc,
    });

    this.dropEffEnv = buildLowerDropEffEnv({
      structs: this.structs,
      enums: this.allEnums,
      rawTypeAliases: this.typeAliases,
      hasUserDrop: (n) => this.userDropTypes.has(n),
    });

    this.layoutRegistry = new LayoutRegistry({
      query: this.query,
      typeAliases: this.typeAliases,
    });

    this.abiCtx = {
      layoutRegistry: this.layoutRegistry,
      predIndex: this.predIndex,
      typeAliases: this.typeAliases,
    };

    // 2. 收集单态化种子（按 entryMode 决定）
    const explicitSeeds: { readonly fnName: string; readonly typeArgs: readonly TypeExpr[] }[] = [];
    const monoFiles: ModuleFile[] = [...allFiles];
    if (this.entryMode.kind === "fn") {
      explicitSeeds.push({ fnName: this.entryMode.fnName, typeArgs: [] });
    } else if (this.entryMode.kind === "all_fns") {
      // 关闭 D449（设计卡 FC-7）：all_fns 仅从入口模块自身的非蓝图文件中枚举顶层非泛型带体自由函数，彻底排除依赖与 jenny_test 辅助
      const bpSet = new Set(input.blueprintFiles ?? []);
      for (const f of allFiles) {
        if (bpSet.has(f)) continue;
        if (modKeyIn(f, this.headKey) !== this.headKey) continue;
        for (const it of f.items) {
          if (it.kind === "FnDecl" && it.body !== null && !it.isIter && it.typeParams.length === 0) {
            explicitSeeds.push({ fnName: it.name, typeArgs: [] });
          }
        }
      }
    } else if (this.entryMode.kind === "tests") {
      // 用户决策 Q1=A（关闭 D416）：双端统一默认仅收集入口模块自身蓝图测试（entryOnly 默认 true），
      // 保留显式 entryOnly=false 全依赖测试模式（按 AST 对象身份去重防菱形重复执行）
      const entryOnly = this.entryMode.entryOnly !== false;
      const bpList = entryOnly
        ? (input.entryBlueprintFiles ?? input.blueprintFiles ?? [])
        : (input.blueprintFiles ?? []);
      const seenBpItems = new Set<object>();
      const bpStmts: import("../../core/ast.ts").Stmt[] = [];
      for (const bp of bpList) {
        for (const it of bp.items) {
          if (it.kind === "BlueprintAssert" || it.kind === "BlueprintTestBlock") {
            if (seenBpItems.has(it)) continue;
            seenBpItems.add(it);
          }
          if (it.kind === "BlueprintAssert") {
            bpStmts.push({ kind: "ExprStmt", expr: it.expr, span: it.span });
            if (it.expected !== null) bpStmts.push({ kind: "ExprStmt", expr: it.expected, span: it.expected.span });
          } else if (it.kind === "BlueprintTestBlock") {
            for (const st of it.body.stmts) bpStmts.push(st);
            if (it.body.tail !== null) bpStmts.push({ kind: "ExprStmt", expr: it.body.tail, span: it.body.tail.span });
          }
        }
      }
      if (bpStmts.length > 0) {
        const sp = bpStmts[0]!.span;
        const seedFn: FnDecl = {
          kind: "FnDecl",
          attrs: [],
          vis: null,
          isIter: false,
          isAsync: false,
          name: "__jn_bp_test_seed__",
          typeParams: [],
          params: [],
          variadic: null,
          ret: null,
          mask: null,
          contracts: [],
          body: { kind: "Block", stmts: bpStmts, tail: null, span: sp },
          span: sp,
        };
        monoFiles.push({
          kind: "ModuleFile",
          module: allFiles[0]?.module ?? null,
          items: [seedFn],
          span: sp,
        });
        explicitSeeds.push({ fnName: "__jn_bp_test_seed__", typeArgs: [] });
      }
    }

    // 3. 运行 C99-0 单一真值源：mono.ts、cleanup.ts 与（按需）lowerModuleGc()
    this.mono = collectMonoProgram({
      files: monoFiles,
      query: this.query,
      predIndex: this.predIndex,
      typeAliases: this.typeAliases,
      includePubExports: false,
      explicitSeeds,
      blueprintContracts: this.blueprintContracts,
      traits: this.traits,
      providerTable: this.providerTable,
    });

    // 失败关闭（FC-1）：保留对 v0.4 并发/共享域的拒绝；当 --gc-policy=forbid 但程序使用 gc 时失败关闭
    if (this.mono.usage.hasAsyncOrConcurrency || this.mono.usage.hasTlsOrShared) {
      throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_4", "async / shared / @tls", "v0.4", "并发与共享域留待 v0.4 实现");
    }
    const effectiveGcPolicy = opts.gcPolicy ?? "cyclic";
    if (this.mono.usage.usesGc && effectiveGcPolicy === "forbid") {
      throw new C99UnsupportedError("GC_FORBIDDEN_BY_POLICY", "gc", "C99-2b", "当前 --gc-policy=forbid 禁止使用 gc 存储域");
    }

    this.cleanup = lowerModuleCleanup({
      files: allFiles,
      structs: this.structs,
      enums: this.allEnums,
      rawTypeAliases: this.typeAliases,
      hasUserDrop: (n) => this.userDropTypes.has(n),
    });

    this.buildCfgMacros = analyzeBuildCfg(this.mono.usage, {
      buildTarget: opts.buildTarget ?? (this.entryMode.kind === "tests" ? "test" : "bin"),
      gcPolicy: effectiveGcPolicy,
      release: opts.release ?? false,
      auditAlloc: opts.auditAlloc ?? false,
      auditGc: opts.auditGc ?? false,
      goldenStream: opts.goldenStream ?? false,
    });
    this.buildCfgHeader = renderBuildCfgHeader(this.buildCfgMacros);

    // 仅当 JENNY_RT_GC_MODE >= 1 时调用唯一 GC 降级真值源 lowerModuleGc()（MODE == 0 物理裁剪）
    if (this.buildCfgMacros.JENNY_RT_GC_MODE >= 1) {
      const gcInput = buildLowerGcInput(allFiles, {
        resolveAssoc,
        gcPolicy: effectiveGcPolicy,
        providerTable: this.providerTable,
        targetPtrBytes: this.ptrBytes,
      });
      const lowered = lowerModuleGc(gcInput);
      if (lowered.unsupportedHosts.length > 0) {
        const uh = lowered.unsupportedHosts[0]!;
        throw new C99UnsupportedError("GC_UNSUPPORTED_HOST", `${uh.hostKind} ${uh.name}`, "v0.4", uh.reason, uh.span);
      }
      this.loweredGc = lowered;
    } else {
      this.loweredGc = null;
    }

    // 4. 同步将所有 mono 收集到的布局预灌入 layoutRegistry 并建索引（保留前端 declKey 身份）
    for (const s of this.mono.structs) {
      const args = s.typeArgs;
      const t: TypeName = {
        kind: "TypeName",
        path: [s.declName],
        segArgs: [args],
        ...(s.declKey !== undefined ? { declKey: s.declKey, declSegs: 1 } : {}),
        span: s.decl.span,
      };
      this.layoutRegistry.lower(t);
    }
    for (const e of this.mono.enums) {
      const t: TypeName = {
        kind: "TypeName",
        path: [e.declName],
        segArgs: [e.typeArgs],
        ...(e.declKey !== undefined ? { declKey: e.declKey, declSegs: 1 } : {}),
        span: e.decl.span,
      };
      this.layoutRegistry.lower(t);
    }
    for (const fn of this.mono.fns) {
      this.monoFnByKey.set(fn.key, fn);
      const list = this.monoFnByDecl.get(fn.decl) ?? [];
      list.push(fn);
      this.monoFnByDecl.set(fn.decl, list);
    }
    for (const vt of this.mono.vtables) {
      this.vtableByKey.set(vt.key, vt);
    }

    // 5. 建立错误变体元数据表（覆盖 mono.errorRegistry 全部可达错误 + 全部内建/用户错误兜底）
    this.buildErrorMetaTable(this.mono.errorRegistry);
  }

  /** FC-1：校验类型不含 v0.3/v0.4 延迟类型（四类高级同步存储域在 C99-2b 已开放） */
  checkTypeSupported(raw: TypeExpr, span?: SourceSpan): void {
    const t = this.resolveType(raw);
    switch (t.kind) {
      case "TypeRef":
        if (t.ctor === "shared") throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_4", "shared", "v0.4", "shared 并发域留待 v0.4", span ?? t.span);
        if (t.ctor === "raw") throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_3", "raw", "v0.3", "raw 外来指针留待 v0.3", span ?? t.span);
        this.checkTypeSupported(t.inner, span ?? t.span);
        return;
      case "TypeNullable":
        this.checkTypeSupported(t.inner, span ?? t.span);
        return;
      case "TypeArray":
      case "TypeSlice":
        this.checkTypeSupported(t.elem, span ?? t.span);
        return;
      case "TypeTuple":
        for (const it of t.items) this.checkTypeSupported(it, span ?? t.span);
        return;
      case "TypeResult":
        this.checkTypeSupported(t.ok, span ?? t.span);
        return;
      case "TypeFn":
        for (const p of t.params) this.checkTypeSupported(p, span ?? t.span);
        this.checkTypeSupported(t.ret.type, span ?? t.span);
        return;
      case "TypeName": {
        const n = nomName(t);
        if (isBuiltinDeferredHost(t)) {
          throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_4", n, "v0.4", `延迟类型 \`${n}\` 暂不支持`, span ?? t.span);
        }
        for (const seg of t.segArgs) {
          for (const a of seg) {
            if (a.kind !== "TypeConstArg") this.checkTypeSupported(a, span ?? t.span);
          }
        }
        return;
      }
      case "TypeDyn":
      case "TypeConstArg":
        return;
    }
  }

  /** 获取或创建指定 TU 的独立代码缓冲 */
  getUnitBuf(unitKey: string): UnitCodeBuffer {
    let b = this.unitBuffers.get(unitKey);
    if (b === undefined) {
      b = { typedefs: [], publicFwdDecls: [], internalIterFwdDecls: [], privateFwdDecls: [], helpers: [], defs: [] };
      this.unitBuffers.set(unitKey, b);
    }
    return b;
  }

  /** 判定单态化函数是否需要外部链接并进入所属模块 .h 防火墙（私有自由函数一律 static 隔离在各自 .c 内） */
  isExternalFn(inst: MonoFnInst): boolean {
    if (inst.decl.vis === "pub") return true;
    if (inst.ownerTypeKey !== null) {
      // P-23b §3.5：仅因跨模块 pub iter fn 原位展开而提升的私有固有方法不得进入公共 <mod>.h，转入 <mod>.iter.internal.h
      if (
        inst.traitKey === null
        && this.mono.iterPromotedPrivateFnKeys.has(inst.key)
        && !this.mono.crossModCalledFnKeys.has(inst.key)
      ) {
        return false;
      }
      return true;
    }
    if (inst.decl.name === "main" && inst.modKey === this.headKey) return true;
    if (this.entryMode.kind === "fn" && inst.decl.name === this.entryMode.fnName && inst.modKey === this.headKey) return true;
    if (this.entryMode.kind === "all_fns" && inst.modKey === this.headKey) return true;
    // 蓝图测试模式：入口模块内被 .jni jenny_test 调用的非 pub 函数也需要从 jn_entry.c 可见；依赖模块私有函数永不导出！
    if (this.entryMode.kind === "tests" && inst.modKey === this.headKey) return true;
    // D464 跨模块 Trait 契约私有助手等跨 TU 被调用的自由函数：须对外暴露原型以通过多 TU 链接（未跨 TU 引用的私有助手仍保持 static）
    if (this.mono.crossModCalledFnKeys.has(inst.key)) return true;
    return false;
  }

  /** P-23b §3.5：判定单态化函数是否因跨模块 pub iter fn 展开提升至 <mod>.iter.internal.h（外部链接但不污染公共 <mod>.h） */
  isIterPromotedPrivateFn(inst: MonoFnInst): boolean {
    return !this.isExternalFn(inst) && this.mono.iterPromotedPrivateFnKeys.has(inst.key);
  }

  /** 在构造结构体字段默认值 / invariant 期间临时切换类型代换上下文，异常路径亦严格还原（FC-9） */
  withSubstScope<T>(
    scope: {
      readonly typeEnv: ReadonlyMap<string, TypeExpr>;
      readonly typeParams: readonly TypeParam[];
      readonly selfType: TypeExpr | null;
      readonly traitKey?: string | null;
    },
    fn: () => T,
  ): T {
    this.substOverrideStack.push({
      typeEnv: scope.typeEnv,
      typeParams: scope.typeParams,
      selfType: scope.selfType,
      traitKey: scope.traitKey ?? null,
    });
    try {
      return fn();
    } finally {
      this.substOverrideStack.pop();
    }
  }

  /** 读取当前最内层单态化类型环境（供 `@spin if T is <Pred>` 编译期谓词折叠消费） */
  currentTypeEnv(): ReadonlyMap<string, TypeExpr> {
    const top = this.substOverrideStack[this.substOverrideStack.length - 1];
    return top !== undefined ? top.typeEnv : (this.activeFn?.typeEnv ?? new Map<string, TypeExpr>());
  }

  /** 将当前单态化上下文的 Self 与泛型形参代换到 TypeExpr 并归约别名与多跳具体关联类型投影 */
  substType(
    raw: TypeExpr,
    envOverride?: ReadonlyMap<string, TypeExpr>,
    selfOverride?: TypeExpr | null,
    typeParamsOverride?: readonly TypeParam[],
    traitKeyOverride?: string | null,
    strictAssoc = true,
  ): TypeExpr {
    const top = this.substOverrideStack[this.substOverrideStack.length - 1];
    const selfTy = selfOverride !== undefined ? selfOverride : (top !== undefined ? top.selfType : (this.activeFn?.selfType ?? null));
    const env = envOverride !== undefined ? envOverride : (top !== undefined ? top.typeEnv : (this.activeFn?.typeEnv ?? new Map<string, TypeExpr>()));
    const realTypeParams = typeParamsOverride !== undefined
      ? typeParamsOverride
      : (top !== undefined ? top.typeParams : (this.activeFn?.typeParams ?? []));
    const traitKey = traitKeyOverride !== undefined
      ? traitKeyOverride
      : (top !== undefined ? top.traitKey : (this.activeFn?.traitKey ?? null));
    let cur = selfTy !== null ? substSelfType(raw, selfTy, traitKey ?? undefined) : raw;
    if (env.size > 0) {
      const paramByName = new Map<string, TypeParam>();
      for (const tp of realTypeParams) paramByName.set(tp.name, tp);
      const tps: TypeParam[] = [];
      const args: TypeExpr[] = [];
      for (const [name, val] of env) {
        const realTp = paramByName.get(name);
        tps.push(
          realTp ?? {
            kind: "TypeParam",
            name,
            bounds: [],
            isConst: val.kind === "TypeConstArg",
            constType: null,
            span: cur.span,
          },
        );
        args.push(val);
      }
      cur = substTypeParamsStatic(cur, tps, args, this.projTraitLookup, { substConstArgs: true });
    }
    return this.resolveType(cur, strictAssoc);
  }

  resolveType(raw: TypeExpr, strictAssoc = true): TypeExpr {
    if (this.query.resolveType === undefined) return raw;
    try {
      return this.query.resolveType(raw);
    } catch (err) {
      if (err instanceof AssocProjUnresolvedError) {
        if (!strictAssoc) return raw;
        throw new C99CodegenError("ASSOC_PROJ_UNRESOLVED", err.message, raw.span);
      }
      throw err;
    }
  }

  lowerLayout(raw: TypeExpr): CLayoutDesc {
    const t = this.substType(raw);
    this.checkTypeSupported(t, raw.span);
    // 设计卡 FC-7（复用 layout.ts 单一真值构造函数）：局部变量/控制流合并槽的栈 dyn 降级为 2P jn_dyn_t，
    // 保持顶层 LayoutRegistry.lower(TypeDyn) 与 evalLayout(TypeDyn) 失败关闭（守住 R03 §2.2 / E49）
    if (t.kind === "TypeDyn") {
      const dynKey = `${this.ptrBytes}:${this.serializeTypeKey(t)}`;
      return makeStackDynLayoutDesc(this.ptrBytes, dynKey);
    }
    return this.layoutRegistry.lower(t);
  }

  cTypeOf(raw: TypeExpr): string {
    const t = this.substType(raw);
    this.checkTypeSupported(t, raw.span);
    if (t.kind === "TypeName" && (nomName(t) === "void" || nomName(t) === "never")) {
      return "void";
    }
    if (t.kind === "TypeDyn") return "jn_dyn_t";
    return this.lowerLayout(t).cTypeName;
  }

  isVoidOrNever(raw: TypeExpr | null | undefined): boolean {
    if (raw === null || raw === undefined) return true;
    const t = this.substType(raw);
    return t.kind === "TypeName" && t.path.length === 1 && (t.path[0] === "void" || t.path[0] === "never");
  }

  classifyDrop(raw: TypeExpr | null): DropActionKind {
    if (raw === null) return "none";
    const t = this.substType(raw);
    if (this.isVoidOrNever(t)) return "none";
    if (t.kind === "TypeDyn") return "none";
    const flags = queryDropFlags(t, this.dropEffEnv, this.activeFn?.selfType ?? null);
    if (flags.hasUserDrop && flags.needsRuntimeRelease) return "both";
    if (flags.hasUserDrop) return "user_hook";
    if (flags.needsRuntimeRelease) return "runtime_release";
    return "none";
  }

  computeTypeId(raw: TypeExpr): bigint {
    const t = this.substType(raw);
    return evalTypeId(t, this.query).id;
  }

  evalConcreteLayout(raw: TypeExpr): { readonly size: number; readonly align: number } {
    const t = this.substType(raw);
    const l = evalLayout(t, this.query);
    if (l === null) {
      throw new C99CodegenError("LAYOUT_EVAL_FAILED", `无法计算类型物理布局`, raw.span);
    }
    return l;
  }

  serializeTypeKey(raw: TypeExpr): string {
    const t = this.substType(raw);
    try {
      const { pkgModKey, canonicalKey } = canonicalTypeParts(t, this.query);
      return pkgModKey === "builtin" ? canonicalKey : `${pkgModKey}:${canonicalKey}`;
    } catch {
      return this.lowerLayout(t).key;
    }
  }

  lowerFnSignature(inst: MonoFnInst): {
    readonly params: readonly C99ParamInfo[];
    readonly ret: CReturnAbi;
  } {
    const env = inst.typeEnv ?? new Map<string, TypeExpr>();
    const instTypeParams = inst.typeParams ?? [...(inst.implDecl?.typeParams ?? []), ...inst.decl.typeParams];
    const tpNames = new Set<string>(instTypeParams.map((tp) => tp.name));
    const params: C99ParamInfo[] = [];
    for (const p of inst.decl.params) {
      const rawTy = p.isSelf ? inst.selfType : p.type;
      if (rawTy === null) {
        throw new C99CodegenError("MISSING_PARAM_TYPE", `函数 \`${inst.decl.name}\` 形参 \`${p.name}\` 缺少类型`, p.span);
      }
      const declaredGeneric =
        !p.isSelf &&
        rawTy.kind === "TypeName" &&
        rawTy.path.length === 1 &&
        (tpNames.has(rawTy.path[0]!) || rawTy.path[0] === "Self");
      const concrete = this.substType(rawTy, env, inst.selfType, instTypeParams, inst.traitDeclKey ?? inst.traitKey);
      this.checkTypeSupported(concrete, p.span);
      const abi = lowerParamAbi(
        {
          name: p.isSelf ? "self" : p.name,
          mode: p.mode,
          concreteType: concrete,
          declaredAsTypeParamOrAssoc: declaredGeneric,
        },
        this.abiCtx,
      );
      params.push({
        ...abi,
        concreteType: concrete,
        layout: concrete.kind === "TypeDyn" ? null : this.lowerLayout(concrete),
      });
    }
    const rawRet = inst.decl.ret;
    const subRet = rawRet !== null
      ? { ...rawRet, type: this.substType(rawRet.type, env, inst.selfType, instTypeParams, inst.traitDeclKey ?? inst.traitKey) }
      : null;
    if (subRet !== null) this.checkTypeSupported(subRet.type, subRet.span);
    const ret = lowerReturnAbi(subRet, this.abiCtx);
    return { params, ret };
  }

  /** 注册静态 UTF-8 字符串常量（.rodata 池去重 + 编译期 P-40 非零 h32） */
  internStaticString(text: string): StaticStringEntry {
    const existing = this.stringPool.get(text);
    if (existing !== undefined) return existing;
    const bytes = new TextEncoder().encode(text);
    let isAscii = true;
    for (let i = 0; i < bytes.length; i += 1) {
      if (bytes[i]! >= 0x80) {
        isAscii = false;
        break;
      }
    }
    const hash32 = strHash32NonZeroBytes(bytes);
    const symName = `__jn_lit_${this.stringPool.size}`;
    const entry: StaticStringEntry = { symName, bytes, isAscii, hash32 };
    this.stringPool.set(text, entry);
    return entry;
  }

  /** 发射引用静态字符串常量的 `jn_str_t` 复合字面量表达式（IS_RC = 0，永不释放） */
  staticStringExpr(text: string): string {
    const e = this.internStaticString(text);
    const asciiMask = e.isAscii ? "JN_STR_IS_ASCII_MASK | " : "";
    return `((jn_str_t){ ${e.symName}.bytes, (${asciiMask}(uintptr_t)${e.bytes.length}u) })`;
  }

  /** 生成源码站位字符串字面量 `"file:line:col"` */
  siteLit(span: SourceSpan): string {
    const file = span.file === "" ? "<jenny>" : span.file.replace(/.*[/\\]/, "");
    return cStringLiteral(`${file}:${span.startLine}:${span.startCol}`);
  }

  nextTmp(prefix = "__t"): string {
    return `${prefix}${this.tmpSeq++}`;
  }

  nextLabel(prefix = "__L"): string {
    return `${prefix}_${this.labelSeq++}`;
  }

  nextClosureId(): number {
    return this.closureSeq++;
  }

  emitLine(line: string): void {
    const fn = this.activeFn;
    if (fn === null) throw new C99CodegenError("NO_ACTIVE_FN", "emitLine 调用时无活跃函数上下文");
    const pad = "  ".repeat(fn.indent);
    fn.bodyLines.push(`${pad}${line}`);
  }

  emitLineDirective(span: SourceSpan | undefined): void {
    if (!this.lineDirectives || span === undefined || span.startLine <= 0 || span.file === "") return;
    const fn = this.activeFn;
    if (fn === null) return;
    const normFile = span.file.replace(/\\/g, "/");
    fn.bodyLines.push(`#line ${span.startLine} ${cStringLiteral(normFile)}`);
  }

  pushScope(): void {
    this.activeFn!.scopeStack.push(new Map());
  }

  popScope(): Map<string, LocalBindingInfo> {
    return this.activeFn!.scopeStack.pop()!;
  }

  currentScopeDepth(): number {
    return this.activeFn!.scopeStack.length - 1;
  }

  registerLocal(info: LocalBindingInfo): void {
    const st = this.activeFn!.scopeStack;
    st[st.length - 1]!.set(info.name, info);
  }

  lookupLocal(name: string): LocalBindingInfo | null {
    const fn = this.activeFn;
    if (fn === null) return null;
    for (let i = fn.scopeStack.length - 1; i >= 0; i -= 1) {
      const hit = fn.scopeStack[i]!.get(name);
      if (hit !== undefined) return hit;
    }
    return null;
  }

  /** 在当前函数清理帧中登记一个需析构/需故障拆栈回收的槽位 */
  allocFrameSlot(nameHint: string, ty: TypeExpr, dropAction: DropActionKind, isTemp = false): {
    readonly fieldName: string;
    readonly accessExpr: string;
    readonly aliveFlagExpr: string;
    readonly layout: CLayoutDesc;
  } {
    const fn = this.activeFn!;
    const layout = this.lowerLayout(ty);
    const idx = fn.frameSlots.length;
    const fieldName = `s${idx}_${sanitizeCIdent(nameHint)}`;
    fn.frameSlots.push({
      fieldName,
      cTypeName: layout.cTypeName,
      ty: this.substType(ty),
      layout,
      dropAction,
      scopeDepth: this.currentScopeDepth(),
      isTemp,
    });
    fn.usesCleanupFrame = true;
    return {
      fieldName,
      accessExpr: `__fr.${fieldName}`,
      aliveFlagExpr: `__fr.${fieldName}_alive`,
      layout,
    };
  }

  /** 在当前函数清理帧中登记带自定义析构回调的槽位（如含 own/copy 捕获的栈闭包环境或返回中转复合根） */
  allocCustomFrameSlot(
    nameHint: string,
    cTypeName: string,
    customDropFn: string,
    isTemp = false,
    scopeDepthOverride?: number,
  ): {
    readonly fieldName: string;
    readonly accessExpr: string;
    readonly aliveFlagExpr: string;
  } {
    const fn = this.activeFn!;
    const idx = fn.frameSlots.length;
    const fieldName = `s${idx}_${sanitizeCIdent(nameHint)}`;
    fn.frameSlots.push({
      fieldName,
      cTypeName,
      ty: null,
      layout: null,
      dropAction: "runtime_release",
      customDropFn,
      scopeDepth: scopeDepthOverride ?? this.currentScopeDepth(),
      isTemp,
    });
    fn.usesCleanupFrame = true;
    return {
      fieldName,
      accessExpr: `__fr.${fieldName}`,
      aliveFlagExpr: `__fr.${fieldName}_alive`,
    };
  }

  /** 构造错误变体元数据表（含节点变体布局、自定义 message 与 parent 链） */
  private buildErrorMetaTable(registryEntries: readonly ErrorRegistryEntry[]): void {
    const addMeta = (meta: ErrorVariantMeta): void => {
      if (this.errorMetaByCode.has(meta.code)) return;
      this.errorMetaByCode.set(meta.code, meta);
      this.errorMetaByName.set(`${meta.errorName}.${meta.variantName}`, meta);
      const list = this.errorCodeSetByOwner.get(meta.errorName) ?? [];
      list.push(meta.code);
      this.errorCodeSetByOwner.set(meta.errorName, list);
    };

    // 1. 全部内建错误变体（均为零节点平凡变体）
    const builtinErrMsgs: Readonly<Record<string, string>> = {
      "FmtError.CapacityExceeded": "format buffer capacity exceeded",
      "FmtError.SinkFailed": "format output sink failed",
    };
    for (const be of BUILTIN_ERRORS_ALL) {
      const normTypeKey = `builtin.${be.name}`;
      for (const v of be.variants) {
        const code = computeTypeId64(normTypeKey, v);
        addMeta({
          errorName: be.name,
          variantName: v,
          normTypeKey,
          code,
          declaredMessage: builtinErrMsgs[`${be.name}.${v}`] ?? null,
          isBuiltin: true,
          hasNode: false,
          scalarFields: [],
          stringFields: [],
          hasParent: false,
          parentFieldName: null,
          parentDefaultExpr: null,
          tupleFields: [],
          nodeStructName: null,
          dropPayloadFnName: null,
          extractParentFnName: null,
          customMessageFnName: null,
        });
      }
    }

    // 2. 全部用户错误声明
    const seenDecl = new Set<ErrorDecl>();
    for (const [un, decl] of this.errors) {
      if (seenDecl.has(decl)) continue;
      seenDecl.add(decl);
      const mk = this.errorModKeys.get(un) ?? this.headKey;
      const normMod = mk === "<main>" ? "<main>" : mk.includes("::") ? hashModKey(mk, this.query.pkgRootId) : mk;
      const normTypeKey = normMod === "<main>" ? decl.name : `${normMod}.${decl.name}`;

      // 查找是否覆写了 message(self) -> String
      const ownerMethods = this.methodsByOwner.get(un) ?? this.methodsByOwner.get(decl.name) ?? [];
      const customMsgMethod = ownerMethods.find((m) => m.traitKey === null && m.fn.name === "message" && m.fn.body !== null);
      const customMsgFnName = customMsgMethod !== undefined
        ? `__jn_errmsg_${sanitizeCIdent(un)}_${computeTypeId64(normTypeKey, "message").toString(16)}`
        : null;

      for (const v of decl.variants) {
        const code = computeTypeId64(normTypeKey, v.name);
        const scalarFields: { name: string; ty: TypeExpr; cType: string; defaultExpr: Expr | null }[] = [];
        const stringFields: { name: string; ty: TypeExpr; defaultExpr: Expr | null }[] = [];
        const tupleFields: { index: number; ty: TypeExpr; cType: string; isString: boolean }[] = [];
        let hasParent = false;
        let parentFieldName: string | null = null;
        let parentDefaultExpr: Expr | null = null;
        let hasNode = false;

        if (v.recordPayload !== null) {
          for (const rf of v.recordPayload) {
            const ft = this.resolveType(rf.type);
            const fn = ft.kind === "TypeName" ? nomName(ft) : "";
            if (rf.name === "parent" && (fn === "AnyError" || this.errors.has(fn) || BUILTIN_ERRORS_ALL.some((be) => be.name === fn))) {
              hasParent = true;
              parentFieldName = rf.name;
              parentDefaultExpr = rf.default;
              hasNode = true;
            } else if (fn === "String" || fn === "literal") {
              stringFields.push({ name: rf.name, ty: ft, defaultExpr: rf.default });
              hasNode = true;
            } else {
              const desc = this.layoutRegistry.lower(ft);
              scalarFields.push({ name: rf.name, ty: ft, cType: desc.cTypeName, defaultExpr: rf.default });
            }
          }
          // 标量字段总宽超 8B 或有多字段带字符串时走节点；纯标量 <= 8B 也可用直接打包或小结构体位拷
          if (scalarFields.length > 0 && !hasNode) {
            let totalBytes = 0;
            for (const sf of scalarFields) totalBytes += this.layoutRegistry.lower(sf.ty).logicalSize;
            if (totalBytes > 8) hasNode = true;
          }
        } else if (v.tuplePayload !== null) {
          v.tuplePayload.forEach((pt, idx) => {
            const ft = this.resolveType(pt);
            const fn = ft.kind === "TypeName" ? nomName(ft) : "";
            const isStr = fn === "String" || fn === "literal";
            if (isStr) hasNode = true;
            const desc = this.layoutRegistry.lower(ft);
            tupleFields.push({ index: idx, ty: ft, cType: desc.cTypeName, isString: isStr });
          });
          if (!hasNode && tupleFields.length > 0) {
            let totalBytes = 0;
            for (const tf of tupleFields) totalBytes += this.layoutRegistry.lower(tf.ty).logicalSize;
            if (totalBytes > 8) hasNode = true;
          }
        }

        const slug = `${sanitizeCIdent(un)}_${sanitizeCIdent(v.name)}_${code.toString(16).slice(0, 8)}`;
        const meta: ErrorVariantMeta = {
          errorName: un,
          variantName: v.name,
          normTypeKey,
          code,
          declaredMessage: v.message !== null ? unquoteJennyString(v.message) : null,
          isBuiltin: false,
          hasNode,
          scalarFields,
          stringFields,
          hasParent,
          parentFieldName,
          parentDefaultExpr,
          tupleFields,
          nodeStructName: hasNode ? `jn_errnode_${slug}_t` : null,
          dropPayloadFnName: hasNode ? `__jn_errdrop_${slug}` : null,
          extractParentFnName: hasParent ? `__jn_errparent_${slug}` : null,
          customMessageFnName: customMsgFnName,
        };
        addMeta(meta);
        if (un !== decl.name) {
          this.errorMetaByName.set(`${decl.name}.${v.name}`, meta);
          const l2 = this.errorCodeSetByOwner.get(decl.name) ?? [];
          if (!l2.includes(code)) l2.push(code);
          this.errorCodeSetByOwner.set(decl.name, l2);
        }
      }
    }

    // 确保 mono.errorRegistry 中所有条目均已被覆盖
    for (const ent of registryEntries) {
      if (!this.errorMetaByCode.has(ent.code)) {
        addMeta({
          errorName: ent.qualifiedName,
          variantName: ent.variantName,
          normTypeKey: ent.normTypeKey,
          code: ent.code,
          declaredMessage: ent.declaredMessage !== null ? unquoteJennyString(ent.declaredMessage) : null,
          isBuiltin: ent.isBuiltin,
          hasNode: false,
          scalarFields: [],
          stringFields: [],
          hasParent: false,
          parentFieldName: null,
          parentDefaultExpr: null,
          tupleFields: [],
          nodeStructName: null,
          dropPayloadFnName: null,
          extractParentFnName: null,
          customMessageFnName: null,
        });
      }
    }
  }

  /** 生成 --dump-lower 静态降级诊断摘要 */
  renderLowerDump(): string {
    const lines: string[] = [];
    lines.push(`=== C99 Lower Dump (ptrBytes=${this.ptrBytes}, targetBits=${this.ptrBytes * 8}) ===`);
    lines.push(`[Layouts] (${this.layoutRegistry.allInTopoOrder().length})`);
    for (const d of this.layoutRegistry.allInTopoOrder()) {
      lines.push(`  ${d.cTypeName} [${d.kind}] logical=${d.logicalSize} cSize=${d.cSize} align=${d.align} key=${d.key}`);
    }
    lines.push(`[MonoFns] (${this.mono.fns.length})`);
    for (const f of this.mono.fns) {
      const sig = this.lowerFnSignature(f);
      const pStr = sig.params.map((p) => `${p.name}:${p.passKind}(${p.cParamType})`).join(", ");
      lines.push(`  ${f.mangledName} <= ${f.key} (${pStr}) -> ${sig.ret.cReturnType}`);
    }
    lines.push(`[VTables] (${this.mono.vtables.length})`);
    for (const vt of this.mono.vtables) {
      lines.push(`  ${vt.mangledName} typeId=0x${vt.typeId.toString(16)} size=${vt.size} align=${vt.align} methods=[${vt.methods.map((m) => m.name).join(",")}]`);
    }
    lines.push(`[CleanupPlans] (${this.cleanup.plans.size})`);
    for (const [, p] of this.cleanup.plans) {
      lines.push(`  ${p.name}: scopes=${p.scopes.length} earlyExits=${p.earlyExits.length} drops=${p.dropStmts.length} overwrites=${p.overwrites.length} txns=${p.constructTxns.length}`);
    }
    lines.push(`[BuildCfg] ST=${this.buildCfgMacros.JENNY_RT_SINGLE_THREADED} GC=${this.buildCfgMacros.JENNY_RT_GC_MODE} AUDIT_ALLOC=${this.buildCfgMacros.JENNY_RT_AUDIT_ALLOC} AUDIT_GC=${this.buildCfgMacros.JENNY_RT_AUDIT_GC} GOLDEN=${this.buildCfgMacros.JENNY_RT_GOLDEN_STREAM}`);
    return lines.join("\n") + "\n";
  }
}
