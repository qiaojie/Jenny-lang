// ============================================================================
// fv/call_graph —— 模块函数/方法单源索引、Tarjan SCC 互递归检测、被调优先拓扑序
//                  与私有助手有界内联资格分类（FVM-3a）
//
// 严格遵循第 0 步核对补充：
//   - 补充 1：复用 sema/type_subst.ts#blueprintContractKey / lookupFnBlueprintDecl /
//             resolveEffectiveFnContracts 合并 .jni/.jn 与 Trait 继承契约；impl Trait for T
//             方法绝不内联，走模块化摘要；
//   - 补充 2：显式标 @verify 的私有助手排除出有界内联，走独立验证 + 模块化摘要，使“或标 @verify”
//             提示 100% 真实可用；
//   - 确认项 2：@verify struct S 先执行 x16 全私有字段检查，再自动纳入同模块所有构造 S、
//             以 pub fn 出口输出 S、或在模块内以含 S 实参调 pub fn 的函数/方法；
//   - 确认项 4：drop(own self) 析构钩子（core/drop_hook.ts#isDropHook）与未标 pub 的
//             impl Trait for S 方法按私有不变式语义处理。
//
// 仅依赖 core/{ast,drop_hook}.ts、frontend/span.ts、sema/{type_names,type_subst}.ts、
// fv/{types,adt}.ts，零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import {
  type Attribute,
  type Block,
  type ContractClause,
  type Expr,
  type FnDecl,
  type ImplDecl,
  type ModuleFile,
  type Stmt,
  type TypeExpr,
  type Visibility,
  declKeyOf,
  moduleKeyOf,
} from "../core/ast.ts";
import { hostOfImpl, isDropHook } from "../core/drop_hook.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { modKeyIn, nomName, unameOfKey } from "../sema/type_names.ts";
import {
  blueprintContractKey,
  expandAliasWithMap,
  lookupFnBlueprintDecl,
  resolveEffectiveFnContracts,
  resolveImplTargetType,
} from "../sema/type_subst.ts";
import {
  type MergedStructInfo,
  type ProgramTypeIndex,
  findAttr,
  findNonPrivateStructField,
  maxVerifyLevel,
  parseVerifyLevelAttr,
  typeExprMentionsStructKey,
} from "./adt.ts";
import type { FvDiagnostic, VerifyLevel } from "./types.ts";

/** 私有非递归无契约助手默认最大有界内联深度（MVP-Q8 / MM10） */
export const MAX_INLINE_DEPTH = 4;

export interface ModuleFnEntry {
  readonly fnKey: string;
  readonly moduleKey: string;
  readonly name: string;
  /** 人类可读展示名：自由函数为 `name`，方法为 `Type.name` 或 `Trait#Type.name` */
  readonly displayName: string;
  readonly implFn: FnDecl | null;
  readonly bpFn: FnDecl | null;
  readonly declFn: FnDecl;
  readonly implDecl: ImplDecl | null;
  readonly selfType: TypeExpr | null;
  readonly isTraitImpl: boolean;
  readonly isDropHookFn: boolean;
  readonly effectiveVis: Visibility | null;
  /** 是否构成 struct invariant 的 pub 边界（显式 pub 且非 drop 钩子） */
  readonly isPubInvariantBoundary: boolean;
  /** 单一真值源有效契约（合并 .jni/.jn + 继承 Trait 契约） */
  readonly effectiveContracts: readonly ContractClause[];
  readonly verifyAttr: Attribute | undefined;
  readonly trustedAttr: Attribute | undefined;
  readonly isEntryModule: boolean;
  readonly isInMutualRecursionScc: boolean;
  readonly sccMembers: readonly string[];
  readonly isSelfRecursive: boolean;
  /** 是否允许在调用点执行有界内联（同模块、私有、非 Trait impl、非 drop 钩子、无契约、未标 @trusted/@verify、非递归） */
  readonly inlineEligible: boolean;
  readonly span: SourceSpan;
}

export interface PlannedVerifyTarget {
  readonly entry: ModuleFnEntry;
  readonly level: VerifyLevel;
}

export interface VerifiedStructPlan {
  readonly info: MergedStructInfo;
  readonly level: VerifyLevel;
  readonly requiredFnKeys: readonly string[];
  readonly omittedFnKeys: readonly string[];
}

export interface ModuleCallGraphPlan {
  readonly entryModKey: string;
  readonly fnByKey: ReadonlyMap<string, ModuleFnEntry>;
  /** 将 .jn 与 .jni 两侧的 FnDecl 对象引用都映射到同一份规范 ModuleFnEntry */
  readonly fnByDecl: ReadonlyMap<FnDecl, ModuleFnEntry>;
  /** 按被调优先拓扑序排列的待验证目标列表 */
  readonly orderedTargets: readonly PlannedVerifyTarget[];
  /** `@verify struct` 的覆盖跟踪计划 */
  readonly verifiedStructs: readonly VerifiedStructPlan[];
  readonly topErrors: readonly FvDiagnostic[];
}

// ============================================================================
// AST 调用边与结构体构造/调用站点扫描
// ============================================================================

interface BodyScanFacts {
  readonly directCallees: Set<FnDecl>;
  readonly constructedStructKeys: Set<string>;
  readonly pubCallSitesWithFn: { readonly callee: FnDecl; readonly argTypes: readonly TypeExpr[] }[];
}

function scanExprFacts(e: Expr, facts: BodyScanFacts, typeIndex: ProgramTypeIndex): void {
  switch (e.kind) {
    case "LiteralExpr":
    case "IdentExpr":
    case "SelfExpr":
    case "ResultExpr":
    case "NullExpr":
    case "TypeQueryExpr":
    case "ErrorExpr":
      return;
    case "OldExpr":
    case "OwnExpr":
    case "PropagateExpr":
    case "AwaitExpr":
      scanExprFacts(e.inner, facts, typeIndex);
      return;
    case "UnaryExpr":
      scanExprFacts(e.operand, facts, typeIndex);
      return;
    case "BinaryExpr":
      scanExprFacts(e.left, facts, typeIndex);
      scanExprFacts(e.right, facts, typeIndex);
      return;
    case "IsTestExpr":
      scanExprFacts(e.target, facts, typeIndex);
      return;
    case "DivergeExpr":
      if (e.value !== null) scanExprFacts(e.value, facts, typeIndex);
      return;
    case "IndexExpr":
      scanExprFacts(e.target, facts, typeIndex);
      scanExprFacts(e.index, facts, typeIndex);
      return;
    case "FieldExpr":
    case "OptChainExpr":
    case "CastExpr":
      scanExprFacts(e.target, facts, typeIndex);
      return;
    case "CallExpr": {
      scanExprFacts(e.callee, facts, typeIndex);
      const argTypes: TypeExpr[] = [];
      if (e.callee.kind === "FieldExpr" && e.inst?.call?.recvTy !== undefined && e.inst.call.recvTy !== null) {
        argTypes.push(e.inst.call.recvTy);
      }
      for (const a of e.args) {
        scanExprFacts(a.value, facts, typeIndex);
        if (a.value.ty !== undefined) argTypes.push(a.value.ty);
      }
      if (e.inst?.callee?.kind === "fn") {
        facts.directCallees.add(e.inst.callee.fn);
        facts.pubCallSitesWithFn.push({ callee: e.inst.callee.fn, argTypes });
      }
      return;
    }
    case "CatchExpr":
      scanExprFacts(e.inner, facts, typeIndex);
      if (e.body.kind === "Block") scanBlockFacts(e.body, facts, typeIndex);
      else scanExprFacts(e.body, facts, typeIndex);
      return;
    case "IfExpr":
      scanExprFacts(e.cond, facts, typeIndex);
      scanBlockFacts(e.then, facts, typeIndex);
      if (e.elseBranch !== null) {
        if (e.elseBranch.kind === "Block") scanBlockFacts(e.elseBranch, facts, typeIndex);
        else scanExprFacts(e.elseBranch, facts, typeIndex);
      }
      return;
    case "MatchExpr":
      scanExprFacts(e.scrutinee, facts, typeIndex);
      for (const arm of e.arms) {
        if (arm.guard !== null) scanExprFacts(arm.guard, facts, typeIndex);
        if (arm.body.kind === "Block") scanBlockFacts(arm.body, facts, typeIndex);
        else scanExprFacts(arm.body, facts, typeIndex);
      }
      return;
    case "ClosureExpr":
      if (e.body.kind === "Block") scanBlockFacts(e.body, facts, typeIndex);
      else scanExprFacts(e.body, facts, typeIndex);
      return;
    case "ConstructExpr": {
      if (e.head.kind === "RecordHead") {
        const dk = e.head.type.declKey;
        if (dk !== undefined && (e.head.type.declSegs === undefined || e.head.type.declSegs === e.head.type.path.length)) {
          if (typeIndex.structsByKey.has(dk)) {
            facts.constructedStructKeys.add(dk);
          }
        }
      } else if (e.head.kind === "ArrayHead") {
        scanExprFacts(e.head.len, facts, typeIndex);
      }
      if (e.init.kind === "FieldInits") {
        for (const f of e.init.items) scanExprFacts(f.value, facts, typeIndex);
      } else if (e.init.kind === "PosInits") {
        for (const it of e.init.items) scanExprFacts(it, facts, typeIndex);
      } else {
        scanExprFacts(e.init.value, facts, typeIndex);
      }
      return;
    }
    case "NewExpr":
      for (const opt of e.options) scanExprFacts(opt.value, facts, typeIndex);
      scanExprFacts(e.operand, facts, typeIndex);
      return;
    case "ArrayLitExpr":
    case "TupleExpr":
      for (const it of e.items) scanExprFacts(it, facts, typeIndex);
      return;
    case "MetaIdentExpr":
      return;
    case "SpinExpr":
      if (e.cond !== null) scanExprFacts(e.cond, facts, typeIndex);
      scanBlockFacts(e.then, facts, typeIndex);
      if (e.elseBranch !== null) {
        if (e.elseBranch.kind === "Block") scanBlockFacts(e.elseBranch, facts, typeIndex);
        else scanExprFacts(e.elseBranch, facts, typeIndex);
      }
      return;
    case "ConstBlockExpr":
      scanBlockFacts(e.body, facts, typeIndex);
      return;
    case "InterpStringExpr":
      for (const s of e.slots) scanExprFacts(s, facts, typeIndex);
      return;
  }
}

function scanStmtFacts(st: Stmt, facts: BodyScanFacts, typeIndex: ProgramTypeIndex): void {
  switch (st.kind) {
    case "ValStmt":
    case "VarStmt":
      scanExprFacts(st.value, facts, typeIndex);
      return;
    case "AssignStmt":
      for (const seg of st.target.path) {
        if (seg.kind === "index") scanExprFacts(seg.index, facts, typeIndex);
      }
      scanExprFacts(st.value, facts, typeIndex);
      return;
    case "GuardStmt":
      scanExprFacts(st.cond, facts, typeIndex);
      scanBlockFacts(st.elseBlock, facts, typeIndex);
      return;
    case "WhileStmt":
      scanExprFacts(st.cond, facts, typeIndex);
      scanBlockFacts(st.body, facts, typeIndex);
      return;
    case "ForStmt":
      scanExprFacts(st.iter, facts, typeIndex);
      scanBlockFacts(st.body, facts, typeIndex);
      return;
    case "ReturnStmt":
      if (st.value !== null) scanExprFacts(st.value, facts, typeIndex);
      return;
    case "RaiseStmt":
    case "YieldStmt":
      scanExprFacts(st.value, facts, typeIndex);
      return;
    case "DropStmt":
      scanExprFacts(st.target, facts, typeIndex);
      return;
    case "MaskStmt":
    case "UncheckStmt":
    case "RcheckStmt":
      scanBlockFacts(st.body, facts, typeIndex);
      return;
    case "AnnotatedStmt":
      scanStmtFacts(st.stmt, facts, typeIndex);
      return;
    case "ExprStmt":
      scanExprFacts(st.expr, facts, typeIndex);
      return;
    case "BreakStmt":
    case "ContinueStmt":
    case "SpinErrorStmt":
      return;
  }
}

function scanBlockFacts(block: Block, facts: BodyScanFacts, typeIndex: ProgramTypeIndex): void {
  for (const st of block.stmts) scanStmtFacts(st, facts, typeIndex);
  if (block.tail !== null) scanExprFacts(block.tail, facts, typeIndex);
}

// ============================================================================
// Tarjan SCC + 被调优先拓扑排序
// ============================================================================

interface SccAnalysis {
  readonly sccOf: ReadonlyMap<string, number>;
  readonly sccs: readonly (readonly string[])[];
  readonly selfLoops: ReadonlySet<string>;
}

function runTarjanScc(
  nodes: readonly string[],
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): SccAnalysis {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];
  const sccOf = new Map<string, number>();
  const selfLoops = new Set<string>();

  const nodeSet = new Set(nodes);

  const strongConnect = (v: string): void => {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    const neighbors = adj.get(v);
    if (neighbors !== undefined) {
      for (const w of [...neighbors].sort()) {
        if (!nodeSet.has(w)) continue;
        if (w === v) selfLoops.add(v);
        if (!indices.has(w)) {
          strongConnect(w);
          lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
        } else if (onStack.has(w)) {
          lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
        }
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const comp: string[] = [];
      while (stack.length > 0) {
        const w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      comp.sort();
      const sccId = sccs.length;
      sccs.push(comp);
      for (const m of comp) sccOf.set(m, sccId);
    }
  };

  for (const n of [...nodes].sort()) {
    if (!indices.has(n)) strongConnect(n);
  }

  return { sccOf, sccs, selfLoops };
}

// ============================================================================
// 主入口：构建全程序函数索引、SCC、验证目标与被调优先拓扑序
// ============================================================================

function makeCanonicalFnKey(
  modKey: string,
  fnName: string,
  implDecl: ImplDecl | null,
  typeIndex: ProgramTypeIndex,
): { readonly fnKey: string; readonly displayName: string; readonly selfType: TypeExpr | null } {
  if (implDecl === null) {
    return {
      fnKey: declKeyOf(modKey, fnName),
      displayName: fnName,
      selfType: null,
    };
  }
  const resolvedSelf = resolveImplTargetType(implDecl, typeIndex.typeAliases);
  const bpKey = blueprintContractKey({
    modKey,
    fnName,
    implDecl,
    typeAliases: typeIndex.typeAliases,
  });
  const ownerLabel =
    resolvedSelf.kind === "TypeName" ? resolvedSelf.path.join(".") : resolvedSelf.kind;
  const displayName =
    implDecl.forType !== null
      ? `${nomName(implDecl.target)}#${ownerLabel}.${fnName}`
      : `${ownerLabel}.${fnName}`;
  const fnKey = bpKey !== null ? `${modKey}::${bpKey}` : `${modKey}::${displayName}`;
  return { fnKey, displayName, selfType: resolvedSelf };
}

export function buildModuleCallGraphPlan(input: {
  readonly coreFiles: readonly ModuleFile[];
  readonly blueprintFiles: readonly ModuleFile[];
  readonly entryBlueprintFiles: readonly ModuleFile[];
  readonly typeIndex: ProgramTypeIndex;
  readonly levelOverride?: VerifyLevel;
  readonly verifyAll: boolean;
  readonly filterFn?: string;
}): ModuleCallGraphPlan {
  const bpSet = new Set<ModuleFile>(input.blueprintFiles);
  const headKey = input.coreFiles[0] !== undefined ? moduleKeyOf(input.coreFiles[0]) : "<main>";

  const entryImplFiles: ModuleFile[] = [];
  if (input.coreFiles.length > 0 && !bpSet.has(input.coreFiles[0]!)) {
    entryImplFiles.push(input.coreFiles[0]!);
  }
  const entryModKey =
    entryImplFiles.length > 0
      ? moduleKeyOf(entryImplFiles[0]!)
      : input.entryBlueprintFiles.length > 0
        ? moduleKeyOf(input.entryBlueprintFiles[0]!)
        : "<main>";

  // 1. 经中立层 blueprintContractKey 建全程序蓝图桩映射（不另建按裸名配对表，第 0 步补充 1）
  const bpDeclMap = new Map<string, { readonly modKey: string; readonly fn: FnDecl; readonly implDecl: ImplDecl | null }>();
  for (const bp of input.blueprintFiles) {
    const bmk = modKeyIn(bp, headKey);
    for (const it of bp.items) {
      if (it.kind === "FnDecl") {
        const k = blueprintContractKey({ modKey: bmk, fnName: it.name, typeAliases: input.typeIndex.typeAliases });
        if (k !== null) bpDeclMap.set(k, { modKey: bmk, fn: it, implDecl: null });
      } else if (it.kind === "ImplDecl") {
        for (const m of it.members) {
          if (m.kind !== "FnDecl") continue;
          const k = blueprintContractKey({
            modKey: bmk,
            fnName: m.name,
            implDecl: it,
            typeAliases: input.typeIndex.typeAliases,
          });
          if (k !== null) bpDeclMap.set(k, { modKey: bmk, fn: m, implDecl: it });
        }
      }
    }
  }

  // 2. 收集全部函数/方法原始记录（先实现文件，再补纯蓝图无体外部声明）
  interface RawFnRecord {
    readonly fnKey: string;
    readonly moduleKey: string;
    readonly name: string;
    readonly displayName: string;
    readonly implFn: FnDecl | null;
    readonly bpFn: FnDecl | null;
    readonly implDecl: ImplDecl | null;
    readonly selfType: TypeExpr | null;
    readonly isEntryModule: boolean;
  }

  const rawByKey = new Map<string, RawFnRecord>();
  const rawByDecl = new Map<FnDecl, RawFnRecord>();

  const registerRecord = (rec: RawFnRecord): void => {
    rawByKey.set(rec.fnKey, rec);
    if (rec.implFn !== null) rawByDecl.set(rec.implFn, rec);
    if (rec.bpFn !== null) rawByDecl.set(rec.bpFn, rec);
  };

  for (const f of input.coreFiles) {
    if (bpSet.has(f)) continue;
    const mk = modKeyIn(f, headKey);
    const isEntry = entryImplFiles.includes(f);
    for (const it of f.items) {
      if (it.kind === "FnDecl") {
        const bp = lookupFnBlueprintDecl(bpDeclMap, {
          modKey: mk,
          fnName: it.name,
          typeAliases: input.typeIndex.typeAliases,
        });
        const { fnKey, displayName, selfType } = makeCanonicalFnKey(mk, it.name, null, input.typeIndex);
        registerRecord({
          fnKey,
          moduleKey: mk,
          name: it.name,
          displayName,
          implFn: it,
          bpFn: bp?.fn ?? null,
          implDecl: null,
          selfType,
          isEntryModule: isEntry,
        });
      } else if (it.kind === "ImplDecl") {
        for (const m of it.members) {
          if (m.kind !== "FnDecl") continue;
          const bp = lookupFnBlueprintDecl(bpDeclMap, {
            modKey: mk,
            fnName: m.name,
            implDecl: it,
            typeAliases: input.typeIndex.typeAliases,
          });
          const { fnKey, displayName, selfType } = makeCanonicalFnKey(mk, m.name, it, input.typeIndex);
          registerRecord({
            fnKey,
            moduleKey: mk,
            name: m.name,
            displayName,
            implFn: m,
            bpFn: bp?.fn ?? null,
            implDecl: it,
            selfType,
            isEntryModule: isEntry,
          });
        }
      }
    }
  }

  // 补充仅存于蓝图（无 .jn 实现体）的外部模块声明，支持模块化摘要与 TCB 记账
  for (const bp of bpDeclMap.values()) {
    if (rawByDecl.has(bp.fn)) continue;
    const { fnKey, displayName, selfType } = makeCanonicalFnKey(bp.modKey, bp.fn.name, bp.implDecl, input.typeIndex);
    if (rawByKey.has(fnKey)) continue;
    registerRecord({
      fnKey,
      moduleKey: bp.modKey,
      name: bp.fn.name,
      displayName,
      implFn: null,
      bpFn: bp.fn,
      implDecl: bp.implDecl,
      selfType,
      isEntryModule: bp.modKey === entryModKey,
    });
  }

  // 3. 扫描入口模块全部函数体的直接调用边与结构体构造/调用事实
  const scanFactsByKey = new Map<string, BodyScanFacts>();
  const entryNodeKeys: string[] = [];
  const callAdj = new Map<string, Set<string>>();

  for (const rec of rawByKey.values()) {
    if (!rec.isEntryModule) continue;
    entryNodeKeys.push(rec.fnKey);
    const facts: BodyScanFacts = {
      directCallees: new Set(),
      constructedStructKeys: new Set(),
      pubCallSitesWithFn: [],
    };
    if (rec.implFn !== null && rec.implFn.body !== null) {
      scanBlockFacts(rec.implFn.body, facts, input.typeIndex);
    }
    scanFactsByKey.set(rec.fnKey, facts);
    const edges = new Set<string>();
    for (const calleeDecl of facts.directCallees) {
      const targetRec = rawByDecl.get(calleeDecl);
      if (targetRec !== undefined && targetRec.isEntryModule) {
        edges.add(targetRec.fnKey);
      }
    }
    callAdj.set(rec.fnKey, edges);
  }

  // 4. 运行 Tarjan SCC 识别互递归（|SCC| >= 2）与自递归
  const sccInfo = runTarjanScc(entryNodeKeys, callAdj);

  // 5. 构建规范 ModuleFnEntry（使用 resolveEffectiveFnContracts 与 isDropHook）
  const fnByKey = new Map<string, ModuleFnEntry>();
  const fnByDecl = new Map<FnDecl, ModuleFnEntry>();

  for (const rec of rawByKey.values()) {
    const declFn = rec.implFn ?? rec.bpFn!;
    const isTraitImpl = rec.implDecl !== null && rec.implDecl.forType !== null;
    const isDropHookFn = rec.implDecl !== null && isDropHook(declFn, hostOfImpl(rec.implDecl));
    const effectiveVis: Visibility | null = rec.bpFn?.vis ?? rec.implFn?.vis ?? null;
    // 第 0 步确认项 4：drop(own self) 析构钩子与省略 pub 的 impl Trait for S 方法按私有不变式语义处理
    const isPubInvariantBoundary = effectiveVis === "pub" && !isDropHookFn;

    const effectiveContracts = resolveEffectiveFnContracts({
      fnDecl: declFn,
      blueprintDecl: rec.bpFn,
      implDecl: rec.implDecl,
      selfType: rec.selfType,
      traits: input.typeIndex.traitsByKey,
      typeAliases: input.typeIndex.typeAliases,
    });

    const verifyAttr = findAttr(rec.bpFn?.attrs, "verify") ?? findAttr(rec.implFn?.attrs, "verify");
    const trustedAttr = findAttr(rec.implFn?.attrs, "trusted");

    const sccId = sccInfo.sccOf.get(rec.fnKey);
    const sccMembers = sccId !== undefined ? sccInfo.sccs[sccId]! : [rec.fnKey];
    const isInMutualRecursionScc = sccMembers.length >= 2;
    const isSelfRecursive = !isInMutualRecursionScc && sccInfo.selfLoops.has(rec.fnKey);

    // 第 0 步补充 1 & 补充 2：
    //   - impl Trait for T 绝不内联；
    //   - 显式标 @verify 的私有助手排除出内联（使超深提示“或标 @verify”真实可用）；
    //   - 无契约按有效契约（含 Trait 继承契约）判断；
    const inlineEligible =
      rec.isEntryModule &&
      effectiveVis === null &&
      !isTraitImpl &&
      !isDropHookFn &&
      rec.implFn !== null &&
      rec.implFn.body !== null &&
      trustedAttr === undefined &&
      verifyAttr === undefined &&
      effectiveContracts.length === 0 &&
      !isSelfRecursive &&
      !isInMutualRecursionScc;

    const entry: ModuleFnEntry = {
      fnKey: rec.fnKey,
      moduleKey: rec.moduleKey,
      name: rec.name,
      displayName: rec.displayName,
      implFn: rec.implFn,
      bpFn: rec.bpFn,
      declFn,
      implDecl: rec.implDecl,
      selfType: rec.selfType,
      isTraitImpl,
      isDropHookFn,
      effectiveVis,
      isPubInvariantBoundary,
      effectiveContracts,
      verifyAttr,
      trustedAttr,
      isEntryModule: rec.isEntryModule,
      isInMutualRecursionScc,
      sccMembers,
      isSelfRecursive,
      inlineEligible,
      span: declFn.span,
    };

    fnByKey.set(entry.fnKey, entry);
    if (entry.implFn !== null) fnByDecl.set(entry.implFn, entry);
    if (entry.bpFn !== null) fnByDecl.set(entry.bpFn, entry);
  }

  // 6. 检查入口模块的 @verify struct（x16 硬拦截 + 第 0 步确认项 2 全覆盖目标收集）
  const topErrors: FvDiagnostic[] = [];
  const selectedLevels = new Map<string, VerifyLevel>();

  const selectTarget = (entry: ModuleFnEntry, level: VerifyLevel): void => {
    const eff = input.levelOverride ?? level;
    const prev = selectedLevels.get(entry.fnKey);
    selectedLevels.set(entry.fnKey, prev !== undefined ? maxVerifyLevel(prev, eff) : eff);
  };

  // 6a. 常规显式 @verify / @trusted / --all 目标收集
  for (const entry of fnByKey.values()) {
    if (!entry.isEntryModule || entry.implFn === null) continue;
    if (input.filterFn !== undefined) {
      if (entry.name !== input.filterFn && entry.displayName !== input.filterFn) continue;
      const attrLevel = entry.verifyAttr !== undefined ? parseVerifyLevelAttr(entry.verifyAttr) : "contracts";
      selectTarget(entry, attrLevel ?? "contracts");
      continue;
    }
    if (input.verifyAll) {
      const attrLevel = entry.verifyAttr !== undefined ? parseVerifyLevelAttr(entry.verifyAttr) : "contracts";
      selectTarget(entry, attrLevel ?? "contracts");
    } else if (entry.verifyAttr !== undefined || entry.trustedAttr !== undefined) {
      const attrLevel = entry.verifyAttr !== undefined ? parseVerifyLevelAttr(entry.verifyAttr) : "contracts";
      selectTarget(entry, attrLevel ?? "contracts");
    }
  }

  // 6b. @verify struct S：先做 x16 全私有字段检查，再纳入所有相关构造/pub 出口/模块内 pub 调用函数（确认项 2）
  const verifiedStructs: VerifiedStructPlan[] = [];
  for (const sInfo of input.typeIndex.structsByKey.values()) {
    if (sInfo.moduleKey !== entryModKey || sInfo.verifyAttr === undefined) continue;
    const sLevel: VerifyLevel = input.levelOverride ?? sInfo.verifyLevel ?? "contracts";

    const badField = findNonPrivateStructField(sInfo);
    if (badField !== null) {
      topErrors.push({
        code: "FV_UNSUPPORTED_CONSTRUCT",
        message: `Phase 1 要求 @verify struct \`${sInfo.name}\` 全部字段私有，检测到非私有字段 \`${badField.vis} ${badField.name}\`（封堵 x16）`,
        span: badField.span,
      });
      continue;
    }

    const requiredFnKeys: string[] = [];
    for (const entry of fnByKey.values()) {
      if (!entry.isEntryModule || entry.implFn === null) continue;
      const facts = scanFactsByKey.get(entry.fnKey);

      const isOwnInherentPub =
        entry.implDecl !== null &&
        !entry.isTraitImpl &&
        entry.isPubInvariantBoundary &&
        entry.selfType !== null &&
        typeExprMentionsStructKey(entry.selfType, sInfo.declKey, input.typeIndex, null);

      const constructsS = facts !== undefined && facts.constructedStructKeys.has(sInfo.declKey);

      let pubOutputsS = false;
      if (entry.isPubInvariantBoundary) {
        if (
          entry.declFn.ret !== null &&
          typeExprMentionsStructKey(entry.declFn.ret.type, sInfo.declKey, input.typeIndex, entry.selfType)
        ) {
          pubOutputsS = true;
        }
        for (const p of entry.declFn.params) {
          const pTy = p.isSelf ? entry.selfType : p.type;
          if (pTy === null) continue;
          const pExp = expandAliasWithMap(pTy, input.typeIndex.typeAliases);
          const isMutParamOrMutSlice =
            p.mode === "mut" || (pExp.kind === "TypeSlice" && pExp.mutable === true);
          if (!isMutParamOrMutSlice) continue;
          if (typeExprMentionsStructKey(pTy, sInfo.declKey, input.typeIndex, entry.selfType)) {
            pubOutputsS = true;
          }
        }
      }

      let callsIntraModulePubWithS = false;
      if (facts !== undefined) {
        for (const site of facts.pubCallSitesWithFn) {
          const calleeEntry = fnByDecl.get(site.callee);
          if (calleeEntry === undefined || !calleeEntry.isEntryModule || !calleeEntry.isPubInvariantBoundary) {
            continue;
          }
          if (site.argTypes.some((at) => typeExprMentionsStructKey(at, sInfo.declKey, input.typeIndex, entry.selfType))) {
            callsIntraModulePubWithS = true;
            break;
          }
        }
      }

      if (isOwnInherentPub || constructsS || pubOutputsS || callsIntraModulePubWithS) {
        requiredFnKeys.push(entry.fnKey);
      }
    }

    const levelRank = (lvl: VerifyLevel): number => (lvl === "full" ? 2 : lvl === "contracts" ? 1 : 0);
    const omittedFnKeys: string[] = [];
    for (const rk of requiredFnKeys) {
      const entry = fnByKey.get(rk)!;
      if (input.filterFn !== undefined && entry.name !== input.filterFn && entry.displayName !== input.filterFn) {
        omittedFnKeys.push(rk);
      } else if (entry.verifyAttr !== undefined) {
        // 第 0 步补充 3：尊重函数显式 @verify 档位，不得静默升档；若低于 struct 要求档位则标记未充分覆盖
        const explicitLvl = input.levelOverride ?? (parseVerifyLevelAttr(entry.verifyAttr) ?? "contracts");
        if (levelRank(explicitLvl) < levelRank(sLevel)) {
          omittedFnKeys.push(rk);
        }
      } else {
        selectTarget(entry, sLevel);
      }
    }

    verifiedStructs.push({
      info: sInfo,
      level: sLevel,
      requiredFnKeys,
      omittedFnKeys,
    });
  }

  if (input.filterFn !== undefined && selectedLevels.size === 0) {
    topErrors.push({
      code: "FV_TARGET_NOT_FOUND",
      message: `在模块 \`${entryModKey}\` 中找不到指定函数 \`${input.filterFn}\``,
    });
  }

  // 7. 将选中目标按被调优先拓扑序排序（Tarjan 逆拓扑输出天然满足：被调 SCC 在调用 SCC 之前！）
  const orderedTargets: PlannedVerifyTarget[] = [];
  for (const scc of sccInfo.sccs) {
    for (const fk of scc) {
      const lvl = selectedLevels.get(fk);
      if (lvl === undefined) continue;
      const entry = fnByKey.get(fk);
      if (entry !== undefined) {
        orderedTargets.push({ entry, level: lvl });
      }
    }
  }

  return {
    entryModKey,
    fnByKey,
    fnByDecl,
    orderedTargets,
    verifiedStructs,
    topErrors,
  };
}
