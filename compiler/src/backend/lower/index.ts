// ============================================================================
// backend/lower/index —— 共用降级层唯一对外入口 lowerModuleGc() 与公共类型再导出
//
// 依据：docs/plan/archive/s2_6_lower_layer_design.md v3 §0 第 1 条、§3.1；
//       docs/handoff/T-20261201-s2-6-2a-lower-layer.md §2.1 第 1 条。
//
// 铁律：
//   - JS 与未来 C99 后端共用此唯一 GC 降级真值源；
//   - 零模块级可变状态（E37 安全）；仅依赖 core/、sema 纯数据层与 frontend/{span,ast_printer}（E43 安全）。
// ============================================================================

import { moduleKeyOf, traitDeclKeyOfImpl } from "../../core/ast.ts";
import type {
  BlueprintAssert,
  BlueprintTestBlock,
  EnumDecl,
  ErrorDecl,
  Expr,
  FnDecl,
  ImplDecl,
  ModuleFile,
  StructDecl,
  TraitDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../../core/ast.ts";
import { hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import {
  classifyTypeAliases,
  collectUserTraitSupertraits,
  type BoundAliasContext,
} from "../../sema/bound_alias.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_ERRORS_ALL, BUILTIN_TRAITS, BUILTIN_TYPE_SET_ALIASES, FAULT_CODE_VARIANTS } from "../../sema/builtins.ts";
import type { PredAnswer, PredIndex } from "../../sema/predicates.ts";
import { declKeyOfDecl, modKeyIn, nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  computeImplId,
  makeProjTraitLookup,
  resolveImplTargetType,
  tryResolveConcreteAssocProj,
  type AssocReduceContext,
} from "../../sema/type_subst.ts";
import {
  assocIndexFromProviderTable,
  entryForImplDecl,
  settleImplProvidersFromFiles,
  type ImplProviderTable,
} from "../../sema/impl_providers.ts";
import {
  analyzeGcGuards,
  type GcGuardAuditReport,
  type GcGuardSiteIndex,
  type LowerMethodInfo,
  type LowerVariantInfo,
} from "./gc_guards.ts";
import { lowerModuleRoots, type FnPlanKey, type FnShadowPlan } from "./gc_roots.ts";
import {
  createGcTypeInfoRegistry,
  type GcTypeTableEntry,
  type UnsupportedGcHost,
} from "./gc_typeinfo.ts";

export {
  canonicalGcTypeKey,
  createGcTypeInfoRegistry,
  createPredIndex,
  LowerUnsupportedError,
  makeWhiteboxDesc,
  substSelfType,
  type ClosureEnvSlotInput,
  type GcTypeDesc,
  type GcTypeInfoInput,
  type GcTypeInfoRegistry,
  type GcTypeTableEntry,
  type RegisterTypeOptions,
  type UnsupportedGcHost,
} from "./gc_typeinfo.ts";

export {
  advanceLValueTy,
  analyzeGcGuards,
  asStrongGcForProjection,
  closureHasGcBorrowCaptures,
  extractGcNarrowTarget,
  extractPatternBindings,
  findTraitNamesMethodSelfMode,
  inferIterElemType,
  isGcRefBuiltinMethod,
  isNarrowPlacePath,
  isRangeExpr,
  isStaticPathInCtx,
  memberTyInCtx,
  peelGcForIter,
  peelGcForPrefix,
  peelLastGcEdge,
  peelLastGcEdgeInLValue,
  resolveExprGcTyInCtx,
  resolveMethodSelfMode,
  resolveOwnerNameInCtx,
  resolveTypeFullInCtx,
  resolveTypeInCtx,
  type GcForIterPlan,
  type GcGuardAuditEntry,
  type GcGuardAuditReport,
  type GcGuardCapability,
  type GcGuardCtx,
  type GcGuardSiteIndex,
  type GcGuardSiteInfo,
  type GcGuardSiteKind,
  type GcMatchAnchorPlan,
  type GcNarrowTarget,
  type GuardAnalysisInput,
  type LowerMethodInfo,
  type LowerVariantInfo,
  type PeeledGcEdge,
  type PeeledGcForPrefix,
  type PeeledGcForPrefixSeg,
  type PeeledGcSuffixSeg,
  type PeeledLValueGcEdge,
} from "./gc_guards.ts";

export {
  analyzeForBodyFlow,
  buildIterSubstMaps,
  collectIterReferencedLocalSymbols,
  ITER_CTRL_BREAK,
  ITER_CTRL_CONTINUE,
  ITER_CTRL_RETURN,
  iterCtrlBreakOuter,
  iterCtrlContinueOuter,
  MAX_ITER_INLINE_DEPTH,
  planIterExpansion,
  resolveUserIterFnDecl,
  translateNestedIterCtrl,
  type ForBodyFlowAnalysis,
  type IterExpansionStrategy,
  type IterYieldPlan,
  type ResolvedUserIterFn,
} from "./iter_inline.ts";

export {
  lowerModuleRoots,
  type CompositeRootSpec,
  type FnPlanKey,
  type FnShadowPlan,
  type LoweredRootsResult,
  type NullifyReason,
  type RootsLoweringInput,
  type RootSlotRef,
  type SafepointReason,
  type SafepointSite,
  type ShadowNullifyPoint,
  type ShadowSlotKind,
  type ShadowSlotSpec,
} from "./gc_roots.ts";

export {
  emitLayoutStaticAssertUnit,
  LayoutRegistry,
  lowerTypeLayout,
  makeStackDynLayoutDesc,
  sanitizeCIdent,
  type CEnumVariantLayout,
  type CFieldLayout,
  type CLayoutDesc,
  type CLayoutKind,
  type LayoutLoweringContext,
  type StaticAssertEmitOptions,
} from "./layout.ts";

export {
  createMangleTable,
  lowerParamAbi,
  lowerReturnAbi,
  mangleSymbol,
  type AbiLoweringContext,
  type CParamAbi,
  type CParamPassKind,
  type CReturnAbi,
  type LowerParamAbiInput,
  type MangleDeclKind,
  type MangleRequest,
  type MangleTable,
} from "./abi.ts";

export {
  lowerModuleCleanup,
  type BindingInactivation,
  type CleanupBindingSlot,
  type CleanupLoweringInput,
  type ConstructTxnPlan,
  type ConstructTxnSlot,
  type DropActionKind,
  type EarlyExitCleanup,
  type EarlyExitKind,
  type ExplicitDropAction,
  type FnCleanupPlan,
  type LexicalScopePlan,
  type LoweredCleanupProgram,
  type OverwritePlan,
  type OverwriteStepKind,
  type PhiJoinDrop,
} from "./cleanup.ts";

export {
  analyzeBuildCfg,
  buildErrorRegistry,
  collectMonoProgram,
  inferFnValueTypeArgs,
  renderBuildCfgHeader,
  type AutoDerivedTrait,
  type BuildCfgMacros,
  type BuildCfgOptions,
  type ErrorRegistryEntry,
  type MonoDerivedTraitInst,
  type MonoEnumInst,
  type MonoExplicitSeed,
  type MonoFnInst,
  type MonoInput,
  type MonoLimits,
  type MonoProgram,
  type MonoStructInst,
  type MonoUsageFlags,
  type MonoVTableInst,
  type MonoVTableMethodSlot,
} from "./mono.ts";

export type CoreModuleFile = ModuleFile;

/** 共用降级层输入（设计卡 §3.1；可选只读字段 constKeys / implConstKeys / implConstNames / variants 供 isStaticPath 精准复现 gen.ts） */
export interface LowerGcInput {
  readonly files: readonly CoreModuleFile[];
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly traits: ReadonlyMap<string, TraitDecl>;
  readonly methods: ReadonlyMap<string, ReadonlyMap<string, readonly LowerMethodInfo[]>>;
  readonly boundAliasCtx: BoundAliasContext;
  readonly userTraitSupertraits: ReadonlyMap<string, readonly string[]>;
  /** 仅用于确定性判定 hasUserDrop（调用 core/drop_hook.ts 单一判定） */
  readonly hasUserDrop: (typeName: string) => boolean;
  /** 可选：具体关联类型投影解析回调 */
  readonly resolveAssoc?: (t: TypeName) => TypeExpr | null;
  /** 可选：gc_policy 档位（默认 "cyclic"） */
  readonly gcPolicy?: "cyclic" | "rc_only" | "forbid";
  /** 可选只读扩展：静态常量键集（Owner.NAME，仅含顶层与 struct 成员常量），缺省时由 lowerModuleGc 从 files 自动推导 */
  readonly constKeys?: ReadonlySet<string>;
  /** 可选只读扩展：impl 关联常量键集（implId#NAME），缺省时由 lowerModuleGc 从 files 自动推导 */
  readonly implConstKeys?: ReadonlySet<string>;
  /** 可选只读扩展：impl 关联常量名集（Owner.NAME，仅当 e.inst.call.implId 存在时生效，对齐 gen.ts:4076），缺省时由 lowerModuleGc 从 files 自动推导 */
  readonly implConstNames?: ReadonlySet<string>;
  /** 可选只读扩展：枚举/错误变体索引（Owner.Variant），缺省时由 lowerModuleGc 从 enums 自动推导 */
  readonly variants?: ReadonlyMap<string, LowerVariantInfo>;
}

/** 共用降级层输出（设计卡 §3.1 冻结字段全保留，另增只读默认方法展开表、载荷表与范围外宿主表供测试及后端消费） */
export interface LoweredGcProgram {
  readonly typeTable: readonly GcTypeTableEntry[];
  readonly typeIdxByKey: ReadonlyMap<string, number>;
  /** 非默认方法体内闭包的环境描述符索引（默认方法体内闭包仅入 defaultMethodClosureEnvTypeIdx，不写占位以保 FC-7 失败关闭） */
  readonly closureEnvTypeIdx: ReadonlyMap<Extract<Expr, { kind: "ClosureExpr" }>, number>;
  /** 非默认方法执行单元计划表（默认方法及其内层闭包仅入 defaultMethodPlans / defaultMethodClosurePlans，不写占位以保 FC-7 失败关闭） */
  readonly fnPlans: ReadonlyMap<FnDecl | Extract<Expr, { kind: "ClosureExpr" }> | BlueprintTestBlock | BlueprintAssert, FnShadowPlan>;
  readonly guardSites: GcGuardSiteIndex;
  readonly guardAuditReport: GcGuardAuditReport;
  readonly lookupTypeIdx: (ty: TypeExpr | null, typeParams?: readonly TypeParam[]) => number;
  readonly mayContainStrongGc: (ty: TypeExpr | null, typeParams?: readonly TypeParam[]) => PredAnswer;
  readonly predIndex: PredIndex;
  /** 按 impl 展开的 trait 默认方法影子帧计划（ImplDecl → 默认 FnDecl → FnShadowPlan） */
  readonly defaultMethodPlans: ReadonlyMap<ImplDecl, ReadonlyMap<FnDecl, FnShadowPlan>>;
  /** 按 impl 展开的 trait 默认方法体内闭包影子帧计划（ImplDecl → ClosureExpr → FnShadowPlan） */
  readonly defaultMethodClosurePlans: ReadonlyMap<ImplDecl, ReadonlyMap<Extract<Expr, { kind: "ClosureExpr" }>, FnShadowPlan>>;
  /** 按 impl 展开的 trait 默认方法体内闭包环境描述符索引（ImplDecl → ClosureExpr → typeIdx） */
  readonly defaultMethodClosureEnvTypeIdx: ReadonlyMap<ImplDecl, ReadonlyMap<Extract<Expr, { kind: "ClosureExpr" }>, number>>;
  /** new handle T / handle(own) T 载荷的 payloadGcTypeIdx（第 5 类句柄表复合根，设计卡 §3.5 #4 / 矩阵 ⑯⑰） */
  readonly handlePayloadTypeIdx: ReadonlyMap<Extract<Expr, { kind: "NewExpr" }>, number>;
  /** new gc / new heap 具体类型分配点的 concreteGcTypeIdx（含 heap dyn 具体类型与 typeIdx=0 对照，矩阵 ⑮） */
  readonly allocTypeIdx: ReadonlyMap<Extract<Expr, { kind: "NewExpr" }>, number>;
  /** 第 4 类范围外静态宿主（如 @tls static 含强 gc，FC-4，供后端拒绝静默跳过） */
  readonly unsupportedHosts: readonly UnsupportedGcHost[];
}

export interface BuildLowerGcInputOptions {
  readonly resolveAssoc?: (t: TypeName) => TypeExpr | null;
  readonly gcPolicy?: "cyclic" | "rc_only" | "forbid";
  readonly providerTable?: ImplProviderTable;
  readonly targetPtrBytes?: 4 | 8;
}

function implOwnerName(d: ImplDecl, typeAliases: ReadonlyMap<string, TypeAliasDecl>): string {
  const f = resolveImplTargetType(d, typeAliases);
  if (f.kind === "TypeName") return nomName(f);
  if (f.kind === "TypeSlice") return f.mutable === true ? "mut []" : "[]";
  return nomName(d.target);
}

/** 构建内建变体基线表（与 gen.ts:592-605 一致） */
function buildBuiltinVariants(): Map<string, LowerVariantInfo> {
  const variants = new Map<string, LowerVariantInfo>();
  for (const v of ["Less", "Equal", "Greater"]) {
    variants.set(`Ordering.${v}`, { owner: "Ordering", name: v, tupleTypes: null, recordTypes: null });
  }
  for (const v of FAULT_CODE_VARIANTS) {
    variants.set(`FaultCode.${v}`, { owner: "FaultCode", name: v, tupleTypes: null, recordTypes: null });
  }
  variants.set("SlotPut.Placed", { owner: "SlotPut", name: "Placed", tupleTypes: null, recordTypes: null });
  variants.set("SlotPut.Full", { owner: "SlotPut", name: "Full", tupleTypes: null, recordTypes: null });
  for (const err of BUILTIN_ERRORS_ALL) {
    for (const v of err.variants) {
      variants.set(`${err.name}.${v}`, { owner: err.name, name: v, tupleTypes: null, recordTypes: null });
    }
  }
  return variants;
}

/**
 * 从已检查的 Core ModuleFile[] 组装 LowerGcInput（单一收集入口，供单测与 S2.6-3 gen.ts 复用）。
 *
 * 前置条件：调用方须已完成名字表安装与类型检查（如 `installNameTable` / `checkProject`），
 * 使各 AST 声明与类型引用具备正确的 `declKey` / `declSegs`（本函数位于纯降级层，不主动改写全局名字表）。
 */
export function buildLowerGcInput(
  files: readonly CoreModuleFile[],
  opts: BuildLowerGcInputOptions = {},
): LowerGcInput {
  const headKey = files[0] !== undefined ? modKeyIn(files[0], "<main>") : "<main>";
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl | ErrorDecl>();
  const rawTypeAliases = new Map<string, TypeAliasDecl>();
  const traits = new Map<string, TraitDecl>();
  const methods = new Map<string, Map<string, LowerMethodInfo[]>>();
  const constKeys = new Set<string>();
  const implConstKeys = new Set<string>();
  const implConstNames = new Set<string>();
  const variants = buildBuiltinVariants();
  const userDropTypes = new Set<string>();

  for (const f of files) {
    const mk = modKeyIn(f, headKey);
    for (const it of f.items) {
      let un = "";
      if (
        "name" in it &&
        typeof it.name === "string" &&
        (it.kind === "StructDecl" ||
          it.kind === "TypeAliasDecl" ||
          it.kind === "ConstDecl" ||
          it.kind === "EnumDecl" ||
          it.kind === "ErrorDecl" ||
          it.kind === "FnDecl" ||
          it.kind === "TraitDecl" ||
          it.kind === "StaticDecl")
      ) {
        un = unameOfKey(declKeyOfDecl(mk, it.name));
      }
      switch (it.kind) {
        case "StructDecl":
          structs.set(un, it);
          for (const m of it.members) {
            if (m.kind === "ConstDecl") constKeys.add(`${un}.${m.name}`);
          }
          break;
        case "EnumDecl":
        case "ErrorDecl":
          enums.set(un, it);
          for (const v of it.variants) {
            variants.set(`${un}.${v.name}`, {
              owner: un,
              name: v.name,
              tupleTypes: v.tuplePayload,
              recordTypes: v.recordPayload,
            });
          }
          break;
        case "TypeAliasDecl":
          rawTypeAliases.set(un, it);
          break;
        case "TraitDecl":
          traits.set(un, it);
          break;
        case "ConstDecl":
          constKeys.add(un);
          break;
        default:
          break;
      }
    }
  }

  const fakeSpan = { file: "", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };
  // FFI-1（P-39 §4 / 第 0 步核对补充 #8）：内建 Phantom<T> 复用空结构体路径（带 @builtin 供 predicates 区分用户遮蔽）
  if (!structs.has("Phantom")) {
    structs.set("Phantom", {
      kind: "StructDecl",
      attrs: [{ kind: "Attribute", name: "builtin", args: [], hasParens: false, span: fakeSpan }],
      vis: "pub",
      name: "Phantom",
      typeParams: [{ kind: "TypeParam", name: "T", isConst: false, constType: null, bounds: [], span: fakeSpan }],
      members: [],
      span: fakeSpan,
    });
  }
  const builtinTypeSets = new Map<string, readonly TypeExpr[]>();
  for (const [k, members] of Object.entries(BUILTIN_TYPE_SET_ALIASES)) {
    builtinTypeSets.set(
      k,
      members.map((m) => ({ kind: "TypeName" as const, path: [m], segArgs: [[]], span: fakeSpan })),
    );
  }
  const isTraitKey = (k: string): boolean => traits.has(k) || BUILTIN_TRAITS.has(k) || AUTO_MARKER_TRAITS.has(k);
  const userTraitSupertraits = collectUserTraitSupertraits(traits);
  const classified = classifyTypeAliases({
    rawAliases: rawTypeAliases,
    isTraitKey,
    userTraitSupertraits,
    builtinTypeSets,
  });

  const boundAliasCtx: BoundAliasContext = {
    typeSets: classified.typeSets,
    boundAliases: classified.boundAliases,
    valueAliases: classified.valueAliases,
    isTraitKey,
    userTraitSupertraits,
  };
  const targetPtrBytes = opts.targetPtrBytes ?? 8;
  const providerTable = opts.providerTable ?? settleImplProvidersFromFiles(files, { targetPtrBytes });
  const implIdOpts = {
    typeAliases: classified.valueAliases,
    boundAliasCtx,
    targetPtrBytes,
  };

  // D396 / FC-15 + R2p：ImplDecl 归属扫描与槽位注册统一消费 providerTable
  for (const f of files) {
    for (const it of f.items) {
      if (it.kind !== "ImplDecl") continue;
      const owner = implOwnerName(it, classified.valueAliases);
      const host = hostOfImpl(it);
      const implId = computeImplId(it, implIdOpts);
      const entry = entryForImplDecl(providerTable, it, moduleKeyOf(f));
      for (const m of it.members) {
        if (m.kind === "AssocTypeBinding") {
          continue;
        }
        if (m.kind === "ConstDecl") {
          implConstNames.add(`${owner}.${m.name}`);
          continue;
        }
        if (m.kind !== "FnDecl") continue;
        if (isDropHook(m, host)) {
          userDropTypes.add(owner);
        }
        if (m.body === null) continue;
        if (entry?.status === "reported") continue;
        let tbl = methods.get(owner);
        if (tbl === undefined) {
          tbl = new Map();
          methods.set(owner, tbl);
        }
        const slot = entry?.slots.get(m.name);
        const list = tbl.get(m.name);
        const info: LowerMethodInfo = {
          decl: m,
          owner,
          implDecl: it,
          implId,
          implModKey: moduleKeyOf(f),
          traitDeclKey: traitDeclKeyOfImpl(it),
          ...(slot?.providerFn != null ? { providerFn: slot.providerFn } : {}),
        };
        if (list === undefined) tbl.set(m.name, [info]);
        else list.push(info);
      }
      // R2p：trait impl 的 inherent / default 槽位直接读自 providerTable
      if (entry !== undefined && entry.status === "ok" && entry.traitDeclKey !== null) {
        for (const [mName, slot] of entry.slots) {
          if ((slot.kind !== "default" && slot.kind !== "inherent") || slot.providerFn === null) continue;
          const fn = providerTable.runtime.fnByKey.get(slot.providerFn);
          if (fn === undefined) continue;
          let tbl = methods.get(owner);
          if (tbl === undefined) {
            tbl = new Map();
            methods.set(owner, tbl);
          }
          const list = tbl.get(mName);
          const inhDecl = slot.kind === "inherent" && slot.inherentImplKey !== undefined
            ? providerTable.runtime.implByKey.get(slot.inherentImplKey)
            : undefined;
          const info: LowerMethodInfo = {
            decl: fn,
            owner,
            implDecl: inhDecl ?? it,
            implId: inhDecl !== undefined ? computeImplId(inhDecl, implIdOpts) : implId,
            implModKey: moduleKeyOf(f),
            traitDeclKey: traitDeclKeyOfImpl(it),
            viaDefault: slot.kind === "default",
            providerFn: slot.providerFn,
          };
          if (list === undefined) tbl.set(mName, [info]);
          else list.push(info);
        }
      }
    }
  }

  const assocReduceCtx: AssocReduceContext = {
    assocIndex: assocIndexFromProviderTable(providerTable),
    traits,
    typeAliases: classified.valueAliases,
    boundAliasCtx,
    projTraitLookup: makeProjTraitLookup(traits, boundAliasCtx),
  };
  const defaultResolveAssoc = (t: TypeName): TypeExpr | null =>
    tryResolveConcreteAssocProj(t, assocReduceCtx);

  return {
    files,
    structs,
    enums,
    typeAliases: rawTypeAliases,
    traits,
    methods,
    boundAliasCtx,
    userTraitSupertraits,
    hasUserDrop: (typeName: string) => userDropTypes.has(typeName),
    resolveAssoc: opts.resolveAssoc ?? defaultResolveAssoc,
    gcPolicy: opts.gcPolicy ?? "cyclic",
    constKeys,
    implConstKeys,
    implConstNames,
    variants,
  };
}

/** 统一降级入口：产出 GcTypeTable、FnShadowPlan、GcGuardSiteIndex 与 GcGuardAuditReport */
export function lowerModuleGc(input: LowerGcInput): LoweredGcProgram {
  // 1) 从 boundAliasCtx.valueAliases 派生无参简单值别名映射（与 gen.ts this.typeAliases 一致）
  const simpleTypeAliases = new Map<string, TypeExpr>();
  for (const [k, d] of input.boundAliasCtx.valueAliases) {
    if (d.typeParams.length === 0 && d.targets[0] !== undefined) {
      simpleTypeAliases.set(k, d.targets[0]!);
    }
  }

  // 2) 补齐可选索引（当调用方按最小 LowerGcInput 构造未传时自动推导）
  const constKeys = input.constKeys ?? (() => {
    const out = new Set<string>();
    for (const [sn, st] of input.structs) {
      for (const m of st.members) {
        if (m.kind === "ConstDecl") out.add(`${sn}.${m.name}`);
      }
    }
    for (const f of input.files) {
      for (const it of f.items) {
        if (it.kind === "ConstDecl") out.add(it.name);
      }
    }
    return out;
  })();

  const implConstKeys = input.implConstKeys ?? new Set<string>();
  const implConstNames = input.implConstNames ?? (() => {
    const out = new Set<string>();
    for (const f of input.files) {
      for (const it of f.items) {
        if (it.kind === "ImplDecl") {
          const owner = implOwnerName(it, input.typeAliases);
          for (const m of it.members) {
            if (m.kind === "ConstDecl") out.add(`${owner}.${m.name}`);
          }
        }
      }
    }
    return out;
  })();

  const variants = input.variants ?? (() => {
    const out = buildBuiltinVariants();
    for (const [en, decl] of input.enums) {
      for (const v of decl.variants) {
        out.set(`${en}.${v.name}`, {
          owner: en,
          name: v.name,
          tupleTypes: v.tuplePayload,
          recordTypes: v.recordPayload,
        });
      }
    }
    return out;
  })();

  // 3) 初始化类型描述符注册表并扫描范围外静态宿主（第 4 类 @tls static）
  const typeInfo = createGcTypeInfoRegistry({
    files: input.files,
    structs: input.structs,
    enums: input.enums,
    typeAliases: input.typeAliases,
    traits: input.traits,
    boundAliasCtx: input.boundAliasCtx,
    hasUserDrop: input.hasUserDrop,
    resolveAssoc: input.resolveAssoc,
  });
  typeInfo.scanStaticDecls();

  // 4) 全模块隐式守卫点位分析（引理 W O 定位 + next/03 §8.6 #10 调试审计报告）
  const { guardSites, guardAuditReport } = analyzeGcGuards({
    files: input.files,
    structs: input.structs,
    enums: input.enums,
    rawTypeAliases: input.typeAliases,
    simpleTypeAliases,
    traits: input.traits,
    methods: input.methods,
    boundAliasCtx: input.boundAliasCtx,
    userTraitSupertraits: input.userTraitSupertraits,
    constKeys,
    implConstKeys,
    implConstNames,
    variants,
    predIndex: typeInfo.predIndex,
  });

  // 5) 全模块影子帧槽位布局、6 类跨安全点无名临时、返回中值槽与安全点识别
  const { fnPlans, defaultMethodPlans, defaultMethodClosurePlans } = lowerModuleRoots({
    files: input.files,
    structs: input.structs,
    enums: input.enums,
    rawTypeAliases: input.typeAliases,
    simpleTypeAliases,
    traits: input.traits,
    methods: input.methods,
    boundAliasCtx: input.boundAliasCtx,
    userTraitSupertraits: input.userTraitSupertraits,
    constKeys,
    implConstKeys,
    implConstNames,
    variants,
    hasUserDrop: input.hasUserDrop,
    typeInfo,
    guardSites,
  });

  return {
    typeTable: typeInfo.typeTable,
    typeIdxByKey: typeInfo.typeIdxByKey,
    closureEnvTypeIdx: typeInfo.closureEnvTypeIdx,
    fnPlans,
    guardSites,
    guardAuditReport,
    lookupTypeIdx: (ty, typeParams) => typeInfo.lookupTypeIdx(ty, typeParams, { allowStackView: true }),
    mayContainStrongGc: (ty, typeParams) => typeInfo.mayContainStrongGc(ty, typeParams),
    predIndex: typeInfo.predIndex,
    defaultMethodPlans,
    defaultMethodClosurePlans,
    defaultMethodClosureEnvTypeIdx: typeInfo.defaultMethodClosureEnvTypeIdx,
    handlePayloadTypeIdx: typeInfo.handlePayloadTypeIdx,
    allocTypeIdx: typeInfo.allocTypeIdx,
    unsupportedHosts: typeInfo.unsupportedHosts,
  };
}
