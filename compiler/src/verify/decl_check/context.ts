// decl_check/context.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { declKeyOfDecl, identName, nomName, unameOfKey, variantPathOf } from "../../sema/type_names.ts";
import {
  type ConstBlockExpr,
  type ConstDecl,
  type Expr,
  type FieldDecl,
  type FnDecl,
  type ReturnSpec,
  type Stmt,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  type CallInst as CallInstNote,
  type ExtSource,
  type Inst,
  type ResolvedCallee,
  moduleKeyOf,
  NON_CHILD_KEYS,
  typeChildren,
  type ModuleFile,
} from "../../core/ast.ts";
import { isConcreteConstVal, type ConstVal } from "../../core/const_val.ts";
export type { ConstVal };
import { type SourceSpan } from "../../frontend/span.ts";
import { GATED_CTOR_OWNER, gatedOwnerOfHost, probing } from "../skip_audit.ts";
import { BUILTIN_FUNCS, BUILTIN_METHODS } from "../../sema/builtins.ts";
import { baseIndex, DEFERRED_HOSTS, type PredIndex } from "../../sema/predicates.ts";
import {
  canonicalErrorSpecKey,
  concreteAssocProjDeclSegs,
  concreteAssocProjHostName,
  expandAliasWithMap,
  formatFnErrorSuffix,
  formatFnParamKey,
  isAbstractAssocProj,
  isConcreteAssocProj,
} from "../../sema/type_subst.ts";
import { type SemaDiagnostic } from "../../diagnostics/sema_diag.ts";
import { type TypeIdEntry } from "../../sema/type_id.ts";
import { featureGate } from "../../frontend/feature_gate.ts";
import { checkTypeWellformed } from "../type_wellformed.ts";
import { type FixCode, FIX, E0345, E0519 } from "./codes.ts";
import { isUnresolvedConcreteProj, scalarOf, type CandSet, SCALARS, STR_NAMES, BUILTIN_HOSTS } from "./type_utils.ts";
import { type VariantInfo, type ResolvedTypeHost, buildIndex, resolveAssocChain, resolveTypeHostOfIndex, type DeclIndex } from "./decl_index.ts";
export type { ResolvedTypeHost };
import { type ImplVisibilityFilter } from "../../module/package.ts";
import { type ImplProviderTable } from "../../sema/impl_providers.ts";
import { canSeeInModule, type DeclRef } from "../../resolve/module_paths.ts";

/**
 * 检查上下文（设计卡 §2.2）：按生命周期与写权限分四个只读子对象，叶字段共 28 个（上限 32，FC-4；Ref-4a 新增 state.extentMemo 与 cache.diagIdx，26 → 28）。
 * 每个共享绑定只在这里出现一次，不在闭包里留镜像变量（FC-2）。
 */
export interface DeclCheckInputs {
  readonly file: ModuleFile;
  readonly blueprints: readonly ModuleFile[];
  readonly priorDiags: readonly SemaDiagnostic[];
  readonly declRefs: ReadonlyMap<object, DeclRef>;
  readonly idx: DeclIndex;
  readonly curModKey: string;
  readonly predIx: PredIndex;
  readonly anyTypeParamNames: ReadonlySet<string>;
  readonly importedNames: ReadonlySet<string>;
  readonly importPathSegs: ReadonlySet<string>;
  readonly importCAliases: ReadonlySet<string>;
  readonly moduleGated: boolean;
  readonly allowVnext: boolean;
  readonly depImplFiles: readonly ModuleFile[];
}

/** 效应账本：只经 effect(dc, …) 写入；每一项都受 probeGuard 监控 */
export interface DeclCheckLedger {
  readonly out: SemaDiagnostic[];
  readonly typeIdEntries: TypeIdEntry[];
  readonly gatedPending: { readonly span: SourceSpan; readonly where: string }[];
  readonly reportedConstCycles: Set<string>;
}

export interface SynthMemoEntry {
  readonly env: ReadonlyMap<string, TypeExpr>;
  readonly envSize: number;
  readonly ty: TypeExpr | null;
}

/** 探阶段整数字面量代表叶（保留 negLit 以区分 -128 与 -(128)） */
export interface IntLitSpec {
  readonly litExpr: Expr;
  readonly negLit?: { readonly negExpr: Expr; readonly digits: string };
}

/** 探阶段 ?int 等价类的充要代表叶摘要（至多 4 片真实 AST 叶子，O(1) 物化） */
export interface IntClassSummary {
  readonly minVal: bigint;
  readonly minSpec: IntLitSpec;
  readonly maxVal: bigint;
  readonly maxSpec: IntLitSpec;
  readonly inexactF32Spec: IntLitSpec | null;
  readonly inexactF64Spec: IntLitSpec | null;
}

/** 探阶段二元表达式自底向上压缩摘要（Ref-4a D393，仅在 withProbe + allowSummary 会话使用） */
export type BinInferSummary =
  | { readonly tag: "null_res" }
  | { readonly tag: "errored" }
  | { readonly tag: "concrete"; readonly ty: TypeExpr }
  | { readonly tag: "free_int"; readonly cls: IntClassSummary }
  | {
      readonly tag: "free_float";
      readonly repFloatExpr: Expr;
      readonly inexactF32Spec: IntLitSpec | null;
      readonly inexactF64Spec: IntLitSpec | null;
    }
  | { readonly tag: "free_null"; readonly firstNullLeaf: Expr }
  | { readonly tag: "free_opt_int"; readonly firstNullLeaf: Expr; readonly cls: IntClassSummary }
  | {
      readonly tag: "free_opt_float";
      readonly firstNullLeaf: Expr;
      readonly repFloatExpr: Expr;
      readonly inexactF32Spec: IntLitSpec | null;
      readonly inexactF64Spec: IntLitSpec | null;
    }
  | { readonly tag: "uncacheable" };

export interface BinInferCacheEntry {
  readonly env: ReadonlyMap<string, TypeExpr>;
  readonly envSize: number;
  readonly hintDep: boolean;
  readonly hasOuterWant: boolean;
  readonly constrainedOnly: boolean;
  readonly hint: TypeExpr | null;
  readonly hintKey: string;
  readonly summary: BinInferSummary;
}

export interface ProbeRefMemoEntry {
  readonly env: ReadonlyMap<string, TypeExpr>;
  readonly envSize: number;
  readonly verdict: "external" | "reported" | "gated" | null;
  readonly gatedOwner: string;
}

/** 单次 inSettleExtent 动态作用域内的无副作用缓存集合（退出即刻置 null 销毁，零跨语句残留） */
export interface ExtentMemo {
  readonly binInfer: Map<object, BinInferCacheEntry[]>;
  readonly litFlags: Map<object, number>;
  readonly probeRef: Map<object, ProbeRefMemoEntry>;
}

export function createExtentMemo(): ExtentMemo {
  return {
    binInfer: new Map(),
    litFlags: new Map(),
    probeRef: new Map(),
  };
}

/** 按文件维护的非警告级诊断区间索引（按起点升序 + 终点后缀最小值，errReportedAt O(log D)） */
interface FileErrIndex {
  readonly startsL: number[];
  readonly startsC: number[];
  readonly endsL: number[];
  readonly endsC: number[];
  readonly suffixMinEndL: number[];
  readonly suffixMinEndC: number[];
  dirty: boolean;
}

/** 幂等诊断查询索引（挂载于 dc.cache，不触碰 dc.ledger） */
export interface DiagIndexCache {
  priorLoaded: boolean;
  syncedOutLen: number;
  readonly byFile: Map<string, FileErrIndex>;
  /** 精确 span 桶（键为 startLine:startCol:endLine:endCol，值存 dc.ledger.out 下标以实时读 message） */
  readonly exactBuckets: Map<string, number[]>;
}

/** 栈式动态遍历状态：进入作用域前保存、退出时（含 try/finally）成对恢复 */
export interface DeclCheckState {
  ctx: FnCtx;
  settleCover: Set<object> | null;
  synthMemo: Map<object, SynthMemoEntry> | null;
  probeSpineMemo: Map<object, SynthMemoEntry> | null;
  extentMemo: ExtentMemo | null;
  pendingUnprovable: { msg: string; span: SourceSpan }[] | null;
  newStackOperand: Expr | null;
  lastGatedOwner: string;
}

/** 幂等求值缓存 */
export interface DeclCheckCache {
  readonly constValCache: Map<string, ConstVal | null>;
  probeAll: Expr[] | null;
  readonly diagIdx: DiagIndexCache;
}

export interface DeclCheckCtx {
  readonly in: DeclCheckInputs;
  readonly ledger: DeclCheckLedger;
  readonly state: DeclCheckState;
  readonly cache: DeclCheckCache;
}

export function createDeclCheckCtx(
  file: ModuleFile,
  blueprints: readonly ModuleFile[],
  priorDiags: readonly SemaDiagnostic[],
  declRefs: ReadonlyMap<object, DeclRef>,
  pkgLabels?: ReadonlyMap<string, string>,
  nameFiles?: readonly ModuleFile[],
  allowVnext = false,
  implFilter?: ImplVisibilityFilter,
  targetPtrBytes: 4 | 8 = 8,
  constFnImplFiles: readonly ModuleFile[] = [],
  providerTable?: ImplProviderTable,
): DeclCheckCtx {
const out: SemaDiagnostic[] = [];

const idx = buildIndex([file, ...blueprints], pkgLabels, nameFiles, implFilter, targetPtrBytes, constFnImplFiles, providerTable);

/** 被检文件里声明的名字 → 唯一名（索引表按唯一名登记）；无清单单文件 `.jni` 的 `jenny_test` 段无 `module` 头时沿用同文件蓝图段的模块键 */
const sameFileBp = file.pkgModKey === undefined && file.module === null
  ? blueprints.find((b) => b.span.file === file.span.file && (b.pkgModKey !== undefined || b.module !== null))
  : undefined;
const curModKey = sameFileBp !== undefined ? moduleKeyOf(sameFileBp) : moduleKeyOf(file);

const predIx = baseIndex({
  ...idx,
  resolveAssoc: (t) => {
    const segs = concreteAssocProjDeclSegs(t);
    if (segs === null) return null;
    const base: TypeExpr = {
      ...t,
      path: t.path.slice(0, segs),
      segArgs: t.segArgs.slice(0, segs),
      declSegs: segs,
      projTrait: undefined,
    };
    return resolveAssocChain(idx, base, t.path.slice(segs), t.projTrait);
  },
});

const constValCache = new Map<string, ConstVal | null>();

const reportedConstCycles = new Set<string>();

const typeIdEntries: TypeIdEntry[] = [];

const ctx: FnCtx = { ret: null, typeParams: new Map(), typeParamSets: new Map(), constParams: new Map() };

/**
 * D107：去糖的遍历只做一次——按最外层入口（`synth` / `checkRules`）的动态范围记“这些节点本范围内已经遍历并去糖过”。
 * 嵌套进入（`synthRaw` 对子表达式的递归、`classifyOptChain` 给左侧定型）时，已遍历过的子树整棵跳过；没遍历过的只有另起绑定域的壳 / 闭包体，
 * 它们由自己的入口带着正确的 `env` 再进入。范围一结束就丢弃，不跨入口、不跨检查存活（不是旁注表，也无需登记复位）。
 * 去糖的定义仍只有 `rewriteOptChain` 一处，这里只决定“哪些节点要走一遍”。
 */
const settleCover: Set<object> | null = null;

/**
 * S5b1-1 自检（测试用 probeInvariantCheck 打开）；S5b1-8（台账 D33）改为比较内容：
 * - **写入计数：** 全部效应表（诊断、五张注解表、模块级记账）的写方法在自检期间换成计数版，
 *   探阶段任何一次写入都算违例——覆写已有键、写入相同值也抓得到；
 * - **字段快照：** 文件内全部 Expr 节点的 `ty` / `coerce` / `inst` 按对象身份取快照，
 *   探后逐个比较（子节点、兄弟节点上的写入同样抓得到）。
 * 探阶段以空 env 求值——纯性不依赖 env，只验证“零效应”边界。
 */
const probeAll: Expr[] | null = null;

/** 本模块全部声明的类型形参名：别处签名未代换的 T 不算名义类型。 */
const anyTypeParamNames: ReadonlySet<string> = (() => {
  const out = new Set<string>();
  const add = (tps: readonly TypeParam[] | undefined): void => {
    for (const tp of tps ?? []) out.add(tp.name);
  };
  for (const f of [file, ...blueprints]) {
    for (const it of f.items) {
      if (it.kind === "FnDecl" || it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ImplDecl" || it.kind === "TraitDecl") {
        add(it.typeParams);
      }
      if (it.kind === "ImplDecl" || it.kind === "TraitDecl") {
        for (const m of it.members) if (m.kind === "FnDecl") add(m.typeParams);
      }
    }
  }
  return out;
})();

const importedNames = new Set<string>();

/** 导入路径里出现的全部段名（surface/02 §7 第 7 条：外部模块的限定路径首段） */
const importPathSegs = new Set<string>();

/** `import c "…" as m` 的别名（外部不透明按来源计数，S5e） */
const importCAliases = new Set<string>();

for (const f of [file, ...blueprints]) {
  for (const d of f.items) {
    if (d.kind === "ImportDecl") {
      // `import a.b` 的可用名是路径末段 `b`；`import a.b.{X,Y}` 还可直接用 X/Y
      if (d.path.length > 0) importedNames.add(d.path[d.path.length - 1]);
      for (const n of d.names ?? []) importedNames.add(n);
      for (const seg of d.path) importPathSegs.add(seg); // 导入路径的每一段都可作限定路径的首段（`import std.io` 之后 `std.io.println`）
    }
    // S2.1b-3 复验 M3：`import c "lib.so" as m` 的别名也是外部声明的名字
    if (d.kind === "ImportCDecl") {
      importedNames.add(d.alias);
      importCAliases.add(d.alias);
    }
  }
}

/** 最近一次 probeRef 判为门禁内的原因归属（S2.1b-4 第 6 步：跳过点写明由哪一片放开） */
const lastGatedOwner = "S2.4–S4.1";

/** 二次复验 R-M2：`gated` 归因须对应真实门禁命中。门禁诊断（feature_gate Pass）可能在接触点之后才发射、
 *  也可能在另一条诊断通道上——故对模块 AST 直接跑同一套规则取「门禁是否会命中」的事实，顺序无关。
 *  gated 接触先记账，模块检查结束时若门禁未命中（即程序会被接受），逐点补报 E0348 */
// 门禁事实 = 产生式门禁（feature_gate）∪ 延迟域属主类型名门禁（type_wellformed 的 E0109 路）——两条通道任一命中即「程序已被拦下」
const moduleGated =
  featureGate(file).length > 0 ||
  checkTypeWellformed(file).some((d) => d.code !== null && d.code.startsWith("E0109"));

const gatedPending: { readonly span: SourceSpan; readonly where: string }[] = [];

/** S5b3-3：当前 check 挂起的能力缺口（E0348），规则检查之后结算；不在 check 里时为 null */
const pendingUnprovable: { msg: string; span: SourceSpan }[] | null = null;

// --- E0312/E0313 + 逐点检查：唯一递归载体 ---
// S2.1 验收 B5：动态长度只放行 `new stack` 操作数的最外层数组头；
// 存操作数表达式引用，checkConstruct 以引用相等判定，子表达式自然复位。
const newStackOperand: Expr | null = null;

  return {
    in: {
      file,
      blueprints,
      priorDiags,
      declRefs,
      idx,
      curModKey,
      predIx,
      anyTypeParamNames,
      importedNames,
      importPathSegs,
      importCAliases,
      moduleGated,
      allowVnext,
      depImplFiles: constFnImplFiles,
    },
    ledger: {
      out,
      typeIdEntries,
      gatedPending,
      reportedConstCycles,
    },
    state: {
      ctx,
      settleCover,
      synthMemo: null,
      probeSpineMemo: null,
      extentMemo: null,
      pendingUnprovable,
      newStackOperand,
      lastGatedOwner,
    },
    cache: {
      constValCache,
      probeAll,
      diagIdx: {
        priorLoaded: false,
        syncedOutLen: 0,
        byFile: new Map(),
        exactBuckets: new Map(),
      },
    },
  };
}

export const uOf = (dc: DeclCheckCtx, name: string): string => unameOfKey(declKeyOfDecl(dc.in.curModKey, name));

/** 被检文件里声明的类型的类型名节点：路径写声明名（显示），身份键写在 `declKey` 上 */
export const declTy = (dc: DeclCheckCtx, name: string, args: readonly TypeExpr[], span: SourceSpan): TypeName =>
  ({ kind: "TypeName", path: [name], segArgs: [[...args]], span, declKey: declKeyOfDecl(dc.in.curModKey, name), declSegs: 1 }) as TypeName;

/**
 * S5b1-8（台账 D33）：检查器效应的唯一出口。诊断、注解表、`ty` / `coerce` / `inst` 字段、
 * 模块级记账一律经这里写入；探阶段（`probeType`）丢弃，提交阶段执行。`probing()` 只在这里读
 * （另有 skip_audit 自己的入口）。绕过本出口的写入由 `probeSelfCheck` 的写入计数抓出。
 */
export const effect = (apply: () => void): void => {
  if (probing()) return;
  apply();
};

export const diag = (dc: DeclCheckCtx, code: FixCode, msg: string, span: SourceSpan, fix?: string): void => effect(() => {
  // sigOf/synth 对同一表达式会反复求值（assertCompat → checkRules → synth），同码同文同位诊断只留一条
  const key = `${span.startLine}:${span.startCol}:${span.endLine}:${span.endCol}`;
  const buckets = dc.cache.diagIdx.exactBuckets;
  const bucket = buckets.get(key);
  if (bucket !== undefined) {
    for (let i = 0; i < bucket.length; i++) {
      const d = dc.ledger.out[bucket[i]!];
      if (d !== undefined && d.code === code && d.message === msg) return;
    }
  }
  const idx = dc.ledger.out.length;
  dc.ledger.out.push({ code, message: msg, fixRecipe: fix ?? FIX[code], span });
  if (bucket !== undefined) bucket.push(idx);
  else buckets.set(key, [idx]);
});

// --- B-α 注解写入（R7-B2）：显式实参/期望类型推导优先级高于无期望推导；低优先级
// 不覆写高优先级；同优先级结果冲突是内部错误（检查器对同一调用给出两个实例化） ---
export const tyNoteKey = (t: TypeExpr | null): string => {
  if (t === null) return "~";
  switch (t.kind) {
    case "TypeName": {
      const segs = concreteAssocProjDeclSegs(t);
      const namePart = segs !== null
        ? `${concreteAssocProjHostName(t, segs)}.${t.path.slice(segs).join(".")}`
        : t.declKey !== undefined ? nomName(t) : t.path.join(".");
      return `N:${namePart}<${(t.segArgs[t.segArgs.length - 1] ?? []).map(tyNoteKey).join(",")}>`;
    }
    case "TypeConstArg": return `C:${t.expr.kind === "LiteralExpr" ? t.expr.value : t.expr.kind}`;
    case "TypeArray": return `A:${t.lenExpr !== undefined ? tyNoteKey({ kind: "TypeConstArg", expr: t.lenExpr, span: t.span } as TypeExpr) : t.len}*${tyNoteKey(t.elem)}`;
    case "TypeSlice": return `${t.mutable ? "MS" : "S"}:${tyNoteKey(t.elem)}`;
    case "TypeNullable": return `Q:${tyNoteKey(t.inner)}`;
    case "TypeRef": return `R:${t.ctor}(${t.params.join(",")}):${tyNoteKey(t.inner)}`;
    case "TypeDyn": return `${t.mode === "mut" ? "MD" : "D"}:${nomName(t.target)}`;
    case "TypeResult": return `RES:${tyNoteKey(t.ok)}${formatFnErrorSuffix(canonicalErrorSpecKey(t.error))}`;
    case "TypeFn": {
      const ps = t.params.map((p, i) => formatFnParamKey(t.paramModes[i], tyNoteKey(p))).join(",");
      return `F:${ps}->${tyNoteKey(t.ret.type)}${formatFnErrorSuffix(canonicalErrorSpecKey(t.ret.error))}`;
    }
    default: return `?:${t.kind}`;
  }
};

/** 单趟实例化直接写 Core AST `e.inst.call`（设计卡 §3.4，退役 D41 四表，受 probing 屏蔽） */
export const writeCallInst = (e: Expr, note: CallInstNote): void => effect(() => {
  (e as { inst?: Inst }).inst = { ...e.inst, call: note };
});

/** 单趟实例化直接写 Core AST `e.inst.ctor`（设计卡 §3.4，退役 D41 四表，受 probing 屏蔽） */
export const writeCtorInst = (e: Expr, args: readonly TypeExpr[]): void => effect(() => {
  (e as { inst?: Inst }).inst = { ...e.inst, ctor: args };
});

export const putCallParamModes = (e: Expr, modes: readonly ("mut" | "own" | null)[]): void => effect(() => {
  (e as { inst?: Inst }).inst = { ...e.inst, callParamModes: modes };
});

export const putCallCallee = (e: Expr, callee: ResolvedCallee): void => effect(() => {
  (e as { inst?: Inst }).inst = { ...e.inst, callee };
});

/** 单趟实例化未定形参失败关闭：存在未定槽时当场报 E0345（同起点去重，与原 D41 结算口径一致），不写入含占位的 e.inst */
export const reportUndetInst = (dc: DeclCheckCtx, e: Expr, undet: readonly boolean[]): boolean => {
  if (!undet.some((x) => x)) return false;
  const dup = dc.ledger.out.some(
    (d) =>
      d.code === E0345 &&
      d.span.file === e.span.file &&
      d.span.startLine === e.span.startLine &&
      d.span.startCol === e.span.startCol,
  );
  if (!dup) {
    diag(dc, E0345, "调用的泛型实参无法从实参与期望类型推出（存在始终未定的类型形参）", e.span);
  }
  return true;
};

/** 判断形参类型是否为未定裸形参（undet[i] === true）；若是则不向调用方作用域泄露未替换的被调形参名 */
export const isBareUndetParam = (
  pt: TypeExpr | null,
  tps: readonly { readonly name: string }[],
  undet: readonly boolean[],
): boolean => {
  if (pt === null || pt.kind !== "TypeName" || pt.path.length !== 1 || (pt.segArgs[0]?.length ?? 0) !== 0) return false;
  const idx = tps.findIndex((tp) => tp.name === pt.path[0]);
  return idx >= 0 && undet[idx] === true;
};

/** 基于 instantiateSig 返回的 undet 掩码判定替换前返回模式是否引用了任意未定形参（含 T.Item 投影；不按名字猜测，同名形参安全） */
export const retUsesUndet = (
  retPat: TypeExpr | null,
  tps: readonly { readonly name: string }[],
  undet: readonly boolean[],
): boolean => {
  if (retPat === null) return false;
  const names = new Set<string>();
  for (let i = 0; i < Math.min(tps.length, undet.length); i++) {
    if (undet[i]) names.add(tps[i]!.name);
  }
  if (names.size === 0) return false;
  const has = (t: TypeExpr): boolean => {
    if (t.kind === "TypeName") {
      if ((t.segArgs[0]?.length ?? 0) === 0 && names.has(t.path[0] ?? "")) return true;
      return t.segArgs.some((seg) => seg.some(has));
    }
    if (t.kind === "TypeDyn") return t.target.segArgs.some((seg) => seg.some(has));
    return typeChildren(t).some(has);
  };
  return has(retPat);
};

/** 占位判定（仅用于从类型数组识别未定形参，不含跨趟记账） */
export const undetMaskOf = (dc: DeclCheckCtx, args: readonly TypeExpr[], tps: readonly { name: string }[]): boolean[] =>
  args.map((a, i) =>
    a.kind === "TypeName" && a.path.length === 1 && (a.segArgs[0]?.length ?? 0) === 0
    && a.path[0] === tps[i]?.name && !dc.state.ctx.typeParams.has(a.path[0] ?? ""));

export const expandTypeAlias = (dc: DeclCheckCtx, t: TypeExpr | null): TypeExpr | null => {
  if (t === null) return null;
  const exp = expandAliasWithMap(t, dc.in.idx.typeAliases) ?? t;
  if (exp.kind === "TypeName") {
    const segs = concreteAssocProjDeclSegs(exp);
    if (segs !== null) {
      const base: TypeExpr = { ...exp, path: exp.path.slice(0, segs), segArgs: exp.segArgs.slice(0, segs), declSegs: segs, projTrait: undefined };
      const r = resolveAssocChain(dc.in.idx, base, exp.path.slice(segs), exp.projTrait);
      if (r !== null) return expandAliasWithMap(r, dc.in.idx.typeAliases) ?? r;
    } else if (exp.declKey === undefined && exp.path.length >= 2) {
      if (exp.path[0] === "Self" && dc.state.ctx.selfImpl != null) {
        const r = resolveAssocChain(dc.in.idx, dc.state.ctx.selfImpl, exp.path.slice(1), exp.projTrait ?? dc.state.ctx.selfTraitKey ?? undefined);
        if (r !== null) return expandAliasWithMap(r, dc.in.idx.typeAliases) ?? r;
      } else if (exp.path[0] !== "Self" && !dc.state.ctx.typeParams.has(exp.path[0]!)) {
        const base: TypeExpr = { ...exp, path: exp.path.slice(0, 1), segArgs: exp.segArgs.slice(0, 1), projTrait: undefined };
        const r = resolveAssocChain(dc.in.idx, base, exp.path.slice(1), exp.projTrait);
        if (r !== null) return expandAliasWithMap(r, dc.in.idx.typeAliases) ?? r;
      }
    }
  }
  return exp;
};

export const scalarOfResolved = (dc: DeclCheckCtx, t: TypeExpr | null): string | null =>
  scalarOf(expandTypeAlias(dc, t));

// --- S3-Spin-3：编译期常量值写回 AST（绝不写入 abstract 占位） ---
export const commitConstVal = (_dc: DeclCheckCtx, node: ConstBlockExpr | ConstDecl, val: ConstVal): void => {
  if (!isConcreteConstVal(val)) return;
  effect(() => {
    (node as { constVal?: ConstVal }).constVal = val;
  });
};

// ================= 语句/表达式遍历 =================

export interface FnCtx {
  readonly ret: TypeExpr | null;
  /** 返回规格带 `! E` 时的错误规格（S1.6：`return g()` 转发同错误的可失败调用） */
  readonly retError?: ReturnSpec["error"];
  /**
   * 当前函数 / 闭包的返回类型是否可空（作用于 `T?` 的 `expr?` 以 `null` 提前返回，须有可空的返回类型承载；core/04 §4，D90）：
   * `no` = 声明了返回类型且不可空，或没有声明（`void`）；`unknown` = 闭包没写返回类型（推断）、非函数上下文（契约、不变式）
   */
  readonly nullableRet?: "yes" | "no" | "unknown";
  readonly typeParams: ReadonlyMap<string, ReadonlySet<string>>;
  readonly typeParamSets: ReadonlyMap<string, CandSet>;
  readonly typeParamAliases?: ReadonlyMap<string, readonly string[]>;
  readonly constParams: ReadonlyMap<string, TypeExpr>;
  /** `impl … for S` 里的 `Self` 就是 `S`：字面量进 `Self` 位置按它判；trait 默认方法里 `Self` 是形参（在 `typeParams` 里），其余为 null */
  readonly selfImpl?: TypeExpr | null;
  /** `impl Tr for S` 里的 trait 唯一名（供 `impl` 体内 `Self.Item` 归一消歧），固有 impl 与非 impl 处为 null */
  readonly selfTraitKey?: string | null;
  /** P-23b v1.2：当前是否处于 `iter fn` 函数体内（进闭包体重置为 false） */
  readonly isIterFn?: boolean;
  /** P-23b v1.2：借用 `iter fn` 声明返回类型语法写成顶层二元组 `(A, B)`（消费 `iter fn` 恒 false） */
  readonly iterYieldBinary?: boolean;
  /** P-23b v1.2：当前 `iter fn` 是否消费式 `own self` */
  readonly iterConsuming?: boolean;
  /** P-23b v1.2：当前词法嵌套的受限块（mask / uncheck / rcheck）层数（进闭包体重置为 0） */
  readonly restrictedDepth?: number;
  /** 正在检查的 `rcheck` 围栏（由外向内）。闭包 / 函数体另起 `ctx`，围栏随之“挂起”（闭包体里的 `return` 是闭包的出口，不是围栏的出口） */
  readonly fences?: readonly Fence[];
  /** S3-Spin-3：是否正处于 `const { ... }` 块内（使块内对未实例化泛型形参 T 执行 sizeof/alignof/typeid 报 E0340，禁止 return 穿透） */
  readonly inConstBlock?: boolean;
}

/**
 * `rcheck(x, …) { … }` 围栏（next/05 §5.1）：`roots` 是清单里的对象（进入围栏时的绑定类型，用来认“取的还是不是清单里的那个对象”）。
 * 本检查器只做产生点（清单路径进 `borrow T` 位写 `RcheckGuard` 转换，`borrow(mut) T` 报 E0326）；guard 的来源传递与逃逸（E0227）
 * 全部在所有权检查器里判（结构设计卡 §2.1，台账 D108），这里不再维护 guard 名字表
 */
export interface Fence {
  readonly roots: ReadonlyMap<string, TypeExpr | undefined>;
}

/**
 * 变体路径（`B.X`、`BB.X`、`lib.a.E.X`）的变体信息。属主是类型别名时（`type BB = B`）按展开后的名义类型查——别名和直写同判（台账 T4-M2）。
 * 限定写法（有属主）只按属主查，查不到就是没有这个变体；裸变体名（没有属主）才按声明序取第一个同名变体
 */
export const variantOf = (dc: DeclCheckCtx, tn: TypeName): VariantInfo | null => {
  const vp = variantPathOf(tn);
  if (vp.owner === null) return dc.in.idx.variants.get(vp.member) ?? null;
  let owner = vp.owner;
  const ownerSegs = tn.declKey !== undefined && tn.declSegs !== undefined && tn.declSegs < tn.path.length ? tn.declSegs : tn.path.length - 1;
  if (ownerSegs >= 1 && tn.declKey !== undefined) {
    const head = { ...tn, path: tn.path.slice(0, ownerSegs), segArgs: tn.segArgs.slice(0, ownerSegs), declSegs: ownerSegs } as TypeName;
    const ex = expandTypeAlias(dc, head);
    if (ex !== null && ex.kind === "TypeName") owner = nomName(ex);
    }
    return dc.in.idx.variants.get(`${owner}.${vp.member}`) ?? null;
};

/** 模式头作为类型名的唯一名，别名已展开（`type RR = R` 之后的 `RR { tag: x }` 与 `R { tag: x }` 同判；台账 T4-M2、M3） */
export const patHeadName = (dc: DeclCheckCtx, tn: TypeName): string => {
  const ex = tn.declKey !== undefined && tn.declSegs === tn.path.length ? expandTypeAlias(dc, tn) : tn;
  return ex !== null && ex.kind === "TypeName" ? nomName(ex) : nomName(tn);
};

export const resolveTypeHost = (dc: DeclCheckCtx, rawName: string): ResolvedTypeHost =>
  resolveTypeHostOfIndex(dc.in.idx, rawName);

export const resolveNominalHost = (dc: DeclCheckCtx, rawName: string): string => {
  // 关闭 D417：单目标值别名（含泛型别名与多级别名链）均可追到底层名义宿主；类型集别名与约束别名排除（FC-4）
  let cur = rawName;
  const seen = new Set<string>();
  while (!seen.has(cur)) {
    seen.add(cur);
    if (dc.in.idx.typeSets.has(cur) || dc.in.idx.boundAliases.has(cur)) return rawName;
    const al = dc.in.idx.typeAliases.get(cur);
    if (al === undefined || al.targets.length !== 1) return cur;
    const target = al.targets[0]!;
    if (target.kind !== "TypeName") return cur;
    cur = nomName(target);
  }
  return cur;
};

/**
 * 值进 `T ! E` 去向时按 `T` 定型（ResultLift 记在叶子的 coerce 上，S5b3-1）：期望类型交给泛型实例化 / 构造定型之前，先剥掉错误通道。
 * 台账 D106：规则检查（`checkRulesAt`）与兼容检查（`leafCompat`）各自算一份期望类型时，后者没剥，同一调用点的 `T` 在两条路径上
 * 一边绑 `i64`、一边绑 `i64 ! EA`；现在两处都从这里取，期望类型的“去通道”口径只此一处。
 */
export const okWant = (dc: DeclCheckCtx, w: TypeExpr | null): TypeExpr | null => {
  const e = expandTypeAlias(dc, w);
    return e?.kind === "TypeResult" ? expandTypeAlias(dc, e.ok) : e;
};

/** 语义上确知的非数值名：`void`/`AnyError`/`Range`/`RangeInclusive` 进名位须严格比较（不能宽松放行） */
export const SPECIAL_NAMES: ReadonlySet<string> = new Set(["void", "AnyError", "Range", "RangeInclusive", "BumpArena", "StringBuf"]);

/** 名字确知：标量、字符串族、本构建可见的 struct / enum / error、泛型名义内建（`Vec`/`SlotBuf`/`SlotPut`/`InlineBuf`——
    R4-B4 实例实参不变式要求进入严格比较）；其余（opaque、Self、Ordering/FaultCode/具名错误等）不比较。 */
export const GENERIC_NOMINAL_BUILTINS: ReadonlySet<string> = new Set(["Vec", "SlotBuf", "SlotPut", "InlineBuf"]);

/**
 * 类型名的解析结果（S2.1b-4 第 4 步，台账 D43；P-22 §2.5）：只有两种有结论的结果——
 * `declared`：本构建里有声明（标量、字符串族、struct / enum / error、泛型名义内建）；
 * `external`：导入的外部成员（成员导入的名字、`<ext_opaque>`；surface/02 §7 第 7 条，种类未知、不判）。
 * 其余（`<opaque>`、`Self`、泛型占位、未声明名）是 `unresolved`——未声明名由 resolver 报 E0347，占位由期望类型实例化，
 * 到比较处仍是 unresolved 的按 core/01 §1.4 第 5 条 fail-closed，不再有“名字不认识就放行”的出口。
 */
export const resolveTypeName = (dc: DeclCheckCtx, n: string): "declared" | "external" | "unresolved" => {
  if (n === "<opaque>" || n === "Self") return "unresolved";
  if (SCALARS.has(n) || STR_NAMES.has(n) || SPECIAL_NAMES.has(n) || GENERIC_NOMINAL_BUILTINS.has(n) ||
    dc.in.idx.structs.has(n) || dc.in.idx.enums.has(n)) return "declared";
  if (n === "<ext_opaque>" || n.includes("~?") || dc.in.importedNames.has(n)) return "external"; // `~?`：蓝图不可用的模块上的类型（唯一名带 `?` 键）
  return "unresolved";
};

/**
 * 类型名是外部成员（surface/02 §7 第 7 条，不判）：蓝图不可用的模块上的类型（`?` 键）、成员导入的外部名、外部不透明哨兵。
 * 名字解析已把类型指到一个声明（键含 `:`）、或根本没有身份的用户类型名，都不是外部成员——宿主解析不出就是 E0348，不放行（失败关闭，设计 §5.1 第 5 条）
 */
export const isExternalType = (dc: DeclCheckCtx, t: TypeName): boolean =>
  (t.declKey !== undefined && t.declKey.startsWith("?")) || nomName(t).includes("~?") || nomName(t) === "<ext_opaque>" || dc.in.importedNames.has(nomName(t)) ||
  // 名字解析已经报过未声明的名字（E0347）：没有身份的类型名就是那个未声明的名字，程序本来就被拒绝，不再叠报 E0348
  (t.declKey === undefined && dc.in.priorDiags.some((d) => d.code.startsWith("E0347")));

/** 确证不同：蓝图不可用的外部类型与本模块声明的类型（设计 §10 裁定 3 选项 C）；与内建类型、其他外部类型证明不了，不在此列 */
export const provablyDistinct = (dc: DeclCheckCtx, x: string, y: string): boolean =>
  (x.includes("~?") && dc.in.idx.localTypes.has(y)) || (y.includes("~?") && dc.in.idx.localTypes.has(x));

export const knownName = (dc: DeclCheckCtx, n: string): boolean => resolveTypeName(dc, n) === "declared";

/** 未实例化/未知名一侧（`Vec.new()` 的 `T` 占位名、`<opaque>`、外部类型名）——不可证，按能力域放行 */
/** 放行点的归类：涉及的未知名里只要有一个是未解析的就是能力缺口，全是导入的外部成员就是外部（surface/02 §7 第 7 条） */
export const unkCat = (dc: DeclCheckCtx, ...ts: readonly TypeExpr[]): "external" | "capability" =>
  ts.every((t) => !unknownTypeName(dc, t) || (t.kind === "TypeName" && resolveTypeName(dc, nomName(t)) === "external")) ? "external" : "capability";

export const isRigidAssocProj = (dc: DeclCheckCtx, t: TypeExpr): t is TypeName =>
    t.kind === "TypeName" && isAbstractAssocProj(t) && ((t.path[0] === "Self" && dc.state.ctx.selfImpl == null) || dc.state.ctx.typeParams.has(t.path[0]!));

export const isUnresolvedImplSelfProj = (dc: DeclCheckCtx, t: TypeExpr): boolean =>
    t.kind === "TypeName" && isAbstractAssocProj(t) && t.path[0] === "Self" && dc.state.ctx.selfImpl != null;

export const unknownTypeName = (dc: DeclCheckCtx, t: TypeExpr): boolean =>
    t.kind === "TypeName" && !isRigidAssocProj(dc, t) && !isUnresolvedConcreteProj(t) && !isUnresolvedImplSelfProj(dc, t) && !dc.state.ctx.typeParams.has(nomName(t)) && !dc.state.ctx.constParams.has(nomName(t)) && !knownName(dc, nomName(t));

/**
 * S2.1b-3：定型不出时的责任归属三态判定。
 * - "external"：依赖本编译单元不可见的成员/宿主（导入模块、外部类型、外部 trait 约束）——
 *   surface/02 §7 第 7 条，不在本单元证明义务内。
 * - "reported"：命中已登记的诊断域（值位未知名=E0347、可见宿主未知成员=E0339）——由对应管线报告。
 * - null：本地可证但检查器能力缺口 → assertCompat 报 E0348。
 */
// S2.2-1：`handle`/`borrow` 放开；S2.3：`arena` 放开；S2.4-1：`gc` 放开；FFI-1：`raw` 放开
export const DEFERRED_CTORS: ReadonlySet<string> = new Set(["shared"]);

/**
 * S5e：外部不透明节点的来源——根名是 `import c` 别名（`import_c`），否则是导入的包成员（`package`：根名是导入名，或根是
 * 局部值而它的类型来自导入的外部类型）。类型 / 构造位置的未声明裸名一律 E0347（台账 D29，resolver 报），不再有"未声明"来源
 */
export const extSourceOf = (dc: DeclCheckCtx, e: Expr): ExtSource => {
  let cur: Expr = e;
  for (;;) {
      if (cur.kind === "CallExpr") cur = cur.callee;
    else if (cur.kind === "FieldExpr" || cur.kind === "OptChainExpr") cur = cur.target;
    else if (cur.kind === "IndexExpr") cur = cur.target;
    else break;
  }
    if (cur.kind === "IdentExpr" && dc.in.importCAliases.has(cur.name)) return "import_c";
  return "package";
};

// ---- 模块限定路径（D48）：解析在 resolver（`resolve/module_paths.ts` 的 `ModulePaths`，唯一入口），这里只消费 `declRefs` ----
/** 点分链上有节点已被解析到已装载模块里的声明（蓝图可用）。这类路径上的“推不出”不是外部成员（蓝图可用），按 E0348 收口，不留放行出口 */
export const onResolvedModule = (dc: DeclCheckCtx, e: Expr): boolean => {
  let cur: Expr = e;
  for (;;) {
    if (dc.in.declRefs.has(cur)) return true;
      if (cur.kind === "FieldExpr" || cur.kind === "OptChainExpr") cur = cur.target;
      else if (cur.kind === "CallExpr") cur = cur.callee;
    else return false;
  }
};

/** 模块限定路径指向的自由函数声明（成员那一节点上、之后没有段；成员须 pub，resolver 已按可见成员解析） */
export const modFnOf = (dc: DeclCheckCtx, c: Expr & { kind: "FieldExpr" }): FnDecl | null => {
  const r = dc.in.declRefs.get(c);
  return r !== undefined && r.rest.length === 0 && r.member.kind === "fn" && r.member.decl?.kind === "FnDecl" ? r.member.decl : null;
};

/**
 * 点分链首段是类型时的宿主唯一名：`IoError.BrokenPipe`、`Box.make()` 的首段是写过身份的 `IdentExpr`；`io.IoError.BrokenPipe`、
 * `std.io.IoError.new()` 的首段是 resolver 解析到类型的模块限定链（`declRefs`，成员那一节点、其后没有段）。
 * 两种写法指向同一个声明时给出同一个名字（此前把后一种改写成裸名 `IoError.X` 再判，是把本地同名类型与外部类型混为一谈的直接来源）。
 * 不是名字也不是类型成员的首段（调用结果、字面量……）返回 null
 */
export function hostNameOf(dc: DeclCheckCtx, t: Expr): string | null {
    if (t.kind === "IdentExpr") return identName(t);
    if (t.kind === "FieldExpr") {
    const r = dc.in.declRefs.get(t);
    if (r !== undefined && r.member.kind === "type" && r.rest.length === 0) return unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name));
  }
  return null;
}

/** 值标识判定唯一入口（台账 D245 ② B3，设计卡 FC-6）：局部绑定、常量形参、顶层 const 与顶层 static 均属值而非类型宿主 */
export function isValueIdent(dc: DeclCheckCtx, t: Expr, env: ReadonlyMap<string, TypeExpr>): boolean {
  if (t.kind !== "IdentExpr") return false;
  return (
    env.has(t.name) ||
    dc.state.ctx.constParams.has(t.name) ||
    dc.in.idx.constDecls.has(identName(t)) ||
    dc.in.idx.statics.has(identName(t))
  );
}

/** 仅当点分首段为类型宿主（非局部/常量/静态值标识）时返回宿主唯一名 */
export function typeHostNameOf(dc: DeclCheckCtx, t: Expr, env: ReadonlyMap<string, TypeExpr>): string | null {
  if (isValueIdent(dc, t, env)) return null;
  return hostNameOf(dc, t);
}

/** 赋值目标根解析（设计卡 FC-7、返工 F1）：局部绑定优先，否则经 resolver 的 declRefs 按声明身份解析本地/成员导入/模块限定 static，并剥去前缀段 */
export function resolveAssignTarget(
  dc: DeclCheckCtx,
  target: Extract<Stmt, { kind: "AssignStmt" }>["target"],
  env: ReadonlyMap<string, TypeExpr>,
): { readonly rootTy: TypeExpr | null; readonly path: Extract<Stmt, { kind: "AssignStmt" }>["target"]["path"] } {
  const local = env.get(target.base);
  if (local !== undefined) return { rootTy: expandTypeAlias(dc, local), path: target.path };
  const ref = dc.in.declRefs.get(target);
  if (ref !== undefined && ref.member.kind === "static") {
    let leadFields = 0;
    while (leadFields < target.path.length && target.path[leadFields]!.kind === "field") leadFields++;
    const consumed = Math.max(0, leadFields - ref.rest.length);
    const key = unameOfKey(declKeyOfDecl(ref.member.modKey, ref.member.name));
    const st = dc.in.idx.statics.get(key);
    const rootTy = st !== undefined && st.type !== null ? (expandTypeAlias(dc, st.type) ?? st.type) : null;
    return { rootTy, path: target.path.slice(consumed) };
  }
  const st = dc.in.idx.statics.get(target.base) ?? dc.in.idx.statics.get(uOf(dc, target.base));
  if (st !== undefined && st.type !== null) return { rootTy: expandTypeAlias(dc, st.type) ?? st.type, path: target.path };
  return { rootTy: null, path: target.path };
}

export const memberVisible = (dc: DeclCheckCtx, host: string, name: string): boolean =>
    dc.in.idx.methods.has(`${host}.${name}`) || dc.in.idx.variants.has(`${host}.${name}`) ||
    BUILTIN_METHODS.has(`${host}.${name}`) || BUILTIN_FUNCS.has(`${host}.${name}`) ||
  (dc.in.idx.structs.get(host)?.members.some((m) => m.kind === "FieldDecl" && m.name === name) ?? false);

export const hostVisible = (dc: DeclCheckCtx, h: string): boolean =>
  dc.state.ctx.typeParams.has(h) || BUILTIN_HOSTS.has(h) || dc.in.idx.structs.has(h) || dc.in.idx.enums.has(h) ||
  dc.in.idx.traits.has(h) || dc.in.idx.typeAliases.has(h) || dc.in.idx.typeSets.has(h);

export const gatedBy = (dc: DeclCheckCtx, owner: string): "gated" => { dc.state.lastGatedOwner = owner; return "gated"; };

/** 类型里第一个延迟域构造器 / 属主名的归属切片；没有则 null（`containsDeferredTy` 就是它非 null——一个遍历，不另写一份） */
export const deferredOwnerIn = (t: TypeExpr | null | undefined, d = 0): string | null => {
  if (t === null || t === undefined || d > 8) return null;
  if (t.kind === "TypeRef") {
    if (t.ctor === "arena") return deferredOwnerIn(t.inner, d + 1);
    return DEFERRED_CTORS.has(t.ctor) ? GATED_CTOR_OWNER[t.ctor] ?? "S2.4–S4.1" : deferredOwnerIn(t.inner, d + 1);
  }
  if (t.kind === "TypeName") {
    if (DEFERRED_HOSTS.has(nomName(t))) return gatedOwnerOfHost(nomName(t));
    for (const seg of t.segArgs) for (const a of seg) { const o = deferredOwnerIn(a, d + 1); if (o !== null) return o; }
    return null;
  }
  if (t.kind === "TypeSlice" || t.kind === "TypeArray") return deferredOwnerIn(t.elem, d + 1);
  if (t.kind === "TypeNullable") return deferredOwnerIn(t.inner, d + 1);
  if (t.kind === "TypeResult") return deferredOwnerIn(t.ok, d + 1);
  if (t.kind === "TypeTuple") { for (const a of t.items) { const o = deferredOwnerIn(a, d + 1); if (o !== null) return o; } return null; }
  if (t.kind === "TypeDyn") return deferredOwnerIn(t.target, d + 1);
  return null;
};

export const containsDeferredTy = (t: TypeExpr | null | undefined): boolean => deferredOwnerIn(t) !== null;

/** d.span 是否落在 span 内（同文件、起止均被包住） */
export const spanWithin = (inner: SourceSpan, outer: SourceSpan): boolean =>
  inner.file === outer.file &&
  (inner.startLine > outer.startLine || (inner.startLine === outer.startLine && inner.startCol >= outer.startCol)) &&
  (inner.endLine < outer.endLine || (inner.endLine === outer.endLine && inner.endCol <= outer.endCol));

const cmpSpanPos = (l1: number, c1: number, l2: number, c2: number): number =>
  l1 !== l2 ? l1 - l2 : c1 - c2;

function addErrSpanToIndex(idx: DiagIndexCache, span: SourceSpan): void {
  let fi = idx.byFile.get(span.file);
  if (fi === undefined) {
    fi = { startsL: [], startsC: [], endsL: [], endsC: [], suffixMinEndL: [], suffixMinEndC: [], dirty: false };
    idx.byFile.set(span.file, fi);
  }
  const n = fi.startsL.length;
  const monotonic =
    !fi.dirty &&
    (n === 0 ||
      (cmpSpanPos(span.startLine, span.startCol, fi.startsL[n - 1]!, fi.startsC[n - 1]!) >= 0 &&
        cmpSpanPos(span.endLine, span.endCol, fi.suffixMinEndL[n - 1]!, fi.suffixMinEndC[n - 1]!) >= 0));
  fi.startsL.push(span.startLine);
  fi.startsC.push(span.startCol);
  fi.endsL.push(span.endLine);
  fi.endsC.push(span.endCol);
  if (monotonic) {
    fi.suffixMinEndL.push(span.endLine);
    fi.suffixMinEndC.push(span.endCol);
  } else {
    fi.suffixMinEndL.push(0);
    fi.suffixMinEndC.push(0);
    fi.dirty = true;
  }
}

function syncErrIndex(dc: DeclCheckCtx): void {
  const idx = dc.cache.diagIdx;
  if (!idx.priorLoaded) {
    idx.priorLoaded = true;
    for (let i = 0; i < dc.in.priorDiags.length; i++) {
      const d = dc.in.priorDiags[i]!;
      if (!d.code.startsWith("W")) addErrSpanToIndex(idx, d.span);
    }
  }
  const out = dc.ledger.out;
  while (idx.syncedOutLen < out.length) {
    const d = out[idx.syncedOutLen]!;
    idx.syncedOutLen += 1;
    if (!d.code.startsWith("W")) addErrSpanToIndex(idx, d.span);
  }
}

function ensureFileErrIndexClean(fi: FileErrIndex): void {
  if (!fi.dirty) return;
  const m = fi.startsL.length;
  const order: number[] = new Array<number>(m);
  for (let i = 0; i < m; i++) order[i] = i;
  order.sort((a, b) => cmpSpanPos(fi.startsL[a]!, fi.startsC[a]!, fi.startsL[b]!, fi.startsC[b]!));
  const sL = new Array<number>(m);
  const sC = new Array<number>(m);
  const eL = new Array<number>(m);
  const eC = new Array<number>(m);
  for (let i = 0; i < m; i++) {
    const k = order[i]!;
    sL[i] = fi.startsL[k]!;
    sC[i] = fi.startsC[k]!;
    eL[i] = fi.endsL[k]!;
    eC[i] = fi.endsC[k]!;
  }
  for (let i = 0; i < m; i++) {
    fi.startsL[i] = sL[i]!;
    fi.startsC[i] = sC[i]!;
    fi.endsL[i] = eL[i]!;
    fi.endsC[i] = eC[i]!;
  }
  let minL = fi.endsL[m - 1]!;
  let minC = fi.endsC[m - 1]!;
  fi.suffixMinEndL[m - 1] = minL;
  fi.suffixMinEndC[m - 1] = minC;
  for (let i = m - 2; i >= 0; i--) {
    const el = fi.endsL[i]!;
    const ec = fi.endsC[i]!;
    if (cmpSpanPos(el, ec, minL, minC) < 0) {
      minL = el;
      minC = ec;
    }
    fi.suffixMinEndL[i] = minL;
    fi.suffixMinEndC[i] = minC;
  }
  fi.dirty = false;
}

/** S2.1b-3 复验 B1/M3：`reported` 必须有对应的真实错误级诊断（本趟 out 或 resolver 先行诊断），且落点在本表达式内 */
export const errReportedAt = (dc: DeclCheckCtx, span: SourceSpan): boolean => {
  syncErrIndex(dc);
  const fi = dc.cache.diagIdx.byFile.get(span.file);
  if (fi === undefined || fi.startsL.length === 0) return false;
  ensureFileErrIndexClean(fi);
  const m = fi.startsL.length;
  let lo = 0;
  let hi = m;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cmpSpanPos(fi.startsL[mid]!, fi.startsC[mid]!, span.startLine, span.startCol) < 0) lo = mid + 1;
    else hi = mid;
  }
  return lo < m && cmpSpanPos(fi.suffixMinEndL[lo]!, fi.suffixMinEndC[lo]!, span.endLine, span.endCol) <= 0;
};

/**
 * 外部不透明节点（surface/02 §7 第 7 条）的定型只有这一处写入：`ty` 加来源 `ext`（所有权检查据来源按保守规则处理）。
 * 有期望类型的位置写期望类型，没有就写 `<ext_opaque>`（台账 D13、D62）；三处调用：`reportUnprovable`（兼容判定推不出）、
 * `commitDiscardedTy`（值被丢弃的语句位）、`check` 的覆盖补写（实参等没有期望类型的值位）。
 */
export const extOpaqueTy = (e: Expr): TypeExpr => ({ kind: "TypeName", path: ["<ext_opaque>"], segArgs: [[]], span: e.span });

export const commitExtOpaque = (dc: DeclCheckCtx, e: Expr, ty: TypeExpr): void => {
  const src = extSourceOf(dc, e);
  effect(() => {
    const n = e as { ty?: TypeExpr; ext?: ExtSource };
    n.ty = ty;
    n.ext = src;
  });
};

/**
 * P-26 字段可见性单一判定（surface/02 §1.1，台账 D61）：
 * `pub` 字段先短路返回 true（保护内建 `Range` 等无模块键条目）；其余字段查 `structModKeys`，
 * 缺失时失败关闭返回 false，命中时统一经 `canSeeInModule` 按定义模块与当前模块键判定。
 */
export const isFieldVisible = (dc: DeclCheckCtx, structKey: string, field: FieldDecl): boolean => {
  if (field.vis === "pub") return true;
  const defModKey = dc.in.idx.structModKeys.get(structKey);
  if (defModKey === undefined) return false;
  return canSeeInModule(field.vis, defModKey, dc.in.curModKey);
};

/**
 * 在已知结构体字段存在之后校验其可见性，不可见时发 `E0519_FIELD_NOT_VISIBLE` 并返回 false。
 * 若 `structKey` 不在索引中或 `fieldName` 不是字段（如方法名），返回 true 不发诊断。
 */
export const checkFieldVisible = (dc: DeclCheckCtx, structKey: string, fieldName: string, span: SourceSpan): boolean => {
  const st = dc.in.idx.structs.get(structKey);
  if (st === undefined) return true;
  const fld = st.members.find((m): m is FieldDecl => m.kind === "FieldDecl" && m.name === fieldName);
  if (fld === undefined) return true;
  if (isFieldVisible(dc, structKey, fld)) return true;
  const visDesc = fld.vis === "pkg" ? "包内可见（`pkg`）" : "模块内私有";
  diag(dc, E0519, `结构体 \`${st.name}\` 的字段 \`${fieldName}\` 为${visDesc}，当前模块不可见`, span);
  return false;
};
