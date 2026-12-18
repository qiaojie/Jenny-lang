// ============================================================================
// syntax_checker —— C2.2 语法与契约诊断
// E0101 / E0102 / E0103 / E0105 在解析器里恢复并打码。
// 这里做需要 AST 或双文件的三条：E0104、E0107、E0108。
// E0106 仍在 ownership_checker.ts，不在这里重做。
//
// E0108 按形式化表：改了字段的 pub fn (mut self) 缺少 ensures。
// 论文里“有 ensures 但某条路径没赋值”不是本片。有任意 ensures 即通过。
// 只经 self.method() 间接改字段，本片看不见。
// ============================================================================

import {
  declKeyOf,
  moduleKeyOf,
  NON_CHILD_KEYS,
  type ImplDecl as CoreImplDecl,
  type ModuleFile as CoreModuleFile,
  type TypeAliasDecl as CoreTypeAliasDecl,
  type TypeExpr as CoreTypeExpr,
  type TypeName as CoreTypeName,
} from "../core/ast.ts";
import { coreOf } from "../core/lower.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import {
  E0104,
  E0107,
  E0108,
  E0118,
  FIX_E0104,
  FIX_E0107,
  FIX_E0108,
  FIX_E0118,
} from "../frontend/forbid.ts";
import type { Block, FnDecl, ImplDecl, ModuleFile } from "../frontend/surface_ast.ts";
import { implEntityKey } from "../frontend/surface_ast.ts";
import { canonicalImplPairKey, collectPairLocalDeclKeys, collectPairTypeAliases } from "../sema/type_subst.ts";

export interface FnFact {
  readonly key: string;
  readonly displayKey: string;
  readonly fnName: string;
  readonly vis: "pub" | "pkg" | null;
  readonly inTrait: boolean;
  readonly inTraitImpl: boolean;
  /** trait 声明或 trait impl 目标 trait 的规范声明身份（`declKey`，按声明身份查默认体，F7） */
  readonly traitDeclKey: string | null;
  /** 配对 `.jni` 中该 impl 块的目标或 trait 本身在纯 `.jni` 名字解析阶段已报 E0347，跳过叠报 E0104（F1） */
  readonly hasErroredImplType: boolean;
  readonly hasBody: boolean;
  readonly hasEnsures: boolean;
  readonly mutSelf: boolean;
  readonly mutatesField: boolean;
  readonly span: SourceSpan;
}

function coreTypeHasErrored(t: CoreTypeExpr | null | undefined, errored: ReadonlySet<CoreTypeName> | undefined): boolean {
  if (t === null || t === undefined || errored === undefined || errored.size === 0) return false;
  switch (t.kind) {
    case "TypeName":
      if (errored.has(t)) return true;
      for (const sa of t.segArgs) {
        for (const a of sa) if (coreTypeHasErrored(a, errored)) return true;
      }
      return false;
    case "TypeNullable":
    case "TypeRef":
      return coreTypeHasErrored(t.inner, errored);
    case "TypeArray":
    case "TypeSlice":
      return coreTypeHasErrored(t.elem, errored);
    case "TypeDyn":
      return coreTypeHasErrored(t.target, errored);
    case "TypeTuple":
      return t.items.some((x) => coreTypeHasErrored(x, errored));
    case "TypeFn":
      return t.params.some((p) => coreTypeHasErrored(p, errored)) || coreTypeHasErrored(t.ret.type, errored);
    case "TypeResult":
      return coreTypeHasErrored(t.ok, errored);
    case "TypeConstArg":
      return false;
  }
}

function traitDeclIdentity(modKey: string, traitName: string): string {
  return modKey !== "" && modKey !== "<main>" ? declKeyOf(modKey, traitName) : traitName;
}

function traitTargetIdentity(target: CoreTypeName, keyFn?: (t: CoreTypeName) => string): string {
  if (target.declKey !== undefined) return target.declKey;
  if (keyFn !== undefined) return keyFn(target);
  return target.path.join(".");
}

/** P-24 / D513：蓝图/实现配对按 impl 实体（声明身份 + 别名展开 + 形参位置归一 + 无歧义模态与错误域），禁止回退源码文字 implEntityKey（设计卡 FC-5） */
function implOwner(
  _d: ImplDecl,
  coreImpl: CoreImplDecl | null,
  typeAliases: ReadonlyMap<string, CoreTypeAliasDecl> | undefined,
  keyFn: ((t: CoreTypeName) => string) | undefined,
): string {
  if (coreImpl === null) {
    throw new Error("内部错误：syntax_checker#implOwner 未收到对应 Core ImplDecl（禁止回退源码文字 implEntityKey，设计卡 FC-5）");
  }
  return canonicalImplPairKey(coreImpl, typeAliases, keyFn);
}

function makePairKeyFn(localDeclKeys: ReadonlyMap<string, string>): ((t: CoreTypeName) => string) | undefined {
  if (localDeclKeys.size === 0) return undefined;
  return (t) => t.declKey ?? (t.path.length === 1 ? localDeclKeys.get(t.path[0]!) : undefined) ?? t.path.join(".");
}

function fnKey(owner: string | null, name: string): string {
  return owner !== null ? `${owner}.${name}` : name;
}

function walk(v: unknown, fn: (rec: Record<string, unknown>) => void): void {
  if (v === null || typeof v !== "object") return;
  if (Array.isArray(v)) {
    for (const item of v) walk(item, fn);
    return;
  }
  const rec = v as Record<string, unknown>;
  if (typeof rec.kind === "string") fn(rec);
  for (const [k, val] of Object.entries(rec)) {
    if (NON_CHILD_KEYS.has(k)) continue;
    walk(val, fn);
  }
}

/** 直线存在性：体内任一处对 self 字段或下标赋值都算改了状态。 */
function mutatesSelfField(body: Block): boolean {
  let found = false;
  walk(body, (rec) => {
    if (found || rec.kind !== "AssignStmt") return;
    const target = rec.target as { base?: string; path?: unknown[] } | undefined;
    if (target?.base === "self" && Array.isArray(target.path) && target.path.length > 0) found = true;
  });
  return found;
}

function factOf(
  fn: FnDecl,
  owner: string | null,
  displayOwner: string | null,
  inTrait: boolean,
  inTraitImpl = false,
  traitDeclKey: string | null = null,
  hasErroredImplType = false,
): FnFact {
  return {
    key: fnKey(owner, fn.name),
    displayKey: fnKey(displayOwner, fn.name),
    fnName: fn.name,
    vis: fn.vis,
    inTrait,
    inTraitImpl,
    traitDeclKey,
    hasErroredImplType,
    hasBody: fn.body !== null,
    hasEnsures: fn.contracts.some((c) => c.kind === "EnsuresClause"),
    mutSelf: fn.params.some((p) => p.isSelf && p.mode === "mut"),
    mutatesField: fn.body !== null && mutatesSelfField(fn.body),
    span: fn.span,
  };
}

export function indexFns(
  file: ModuleFile,
  typeAliases?: ReadonlyMap<string, CoreTypeAliasDecl>,
  keyFn?: (t: CoreTypeName) => string,
  erroredTypes?: ReadonlySet<CoreTypeName>,
): FnFact[] {
  const out: FnFact[] = [];
  const coreFile = coreOf(file);
  const modKey = moduleKeyOf(coreFile);
  for (let i = 0; i < file.items.length; i += 1) {
    const item = file.items[i]!;
    if (item.kind === "FnDecl") out.push(factOf(item, null, null, false));
    else if (item.kind === "ImplDecl") {
      const cItem = coreFile.items[i];
      const coreImpl = cItem !== undefined && cItem.kind === "ImplDecl" ? cItem : null;
      const owner = implOwner(item, coreImpl, typeAliases, keyFn);
      const displayOwner = implEntityKey(item);
      const isTraitImpl = item.forType !== null;
      const traitDeclKey = isTraitImpl && coreImpl !== null ? traitTargetIdentity(coreImpl.target, keyFn) : null;
      const hasErroredImplType =
        coreImpl !== null &&
        (coreTypeHasErrored(coreImpl.target, erroredTypes) || coreTypeHasErrored(coreImpl.forType, erroredTypes));
      for (const m of item.members) {
        if (m.kind === "FnDecl") out.push(factOf(m, owner, displayOwner, false, isTraitImpl, traitDeclKey, hasErroredImplType));
      }
    } else if (item.kind === "TraitDecl") {
      const cItem = coreFile.items[i];
      const trName = cItem !== undefined && cItem.kind === "TraitDecl" ? cItem.name : item.name;
      const trDeclKey = traitDeclIdentity(modKey, trName);
      for (const m of item.members) {
        if (m.kind === "FnDecl") out.push(factOf(m, trDeclKey, item.name, true, false, trDeclKey));
      }
    }
  }
  return out;
}

/** 类型名最后一段恰好是 Option 或 Result。EvalResult 不在此列。 */
export function checkForbiddenTypes(file: ModuleFile): SemaDiagnostic[] {
  const out: SemaDiagnostic[] = [];
  walk(file, (rec) => {
    if (rec.kind !== "TypeName") return;
    const path = rec.path as readonly string[];
    const name = path[path.length - 1];
    if (name !== "Option" && name !== "Result") return;
    const span = rec.span as SourceSpan;
    out.push({
      code: E0107,
      message: `禁用 Rust 类型名 ${name}`,
      fixRecipe: FIX_E0107,
      span,
    });
  });
  return out;
}

/** 函数键的展示形：键是 `${trait ?? ""}|${目标}.${名}`（P-24 起），固有 impl 的前导 `|` 与 trait 前缀不进诊断文案 */
const showKey = (key: string): string => {
  const bar = key.indexOf("|");
  return bar < 0 ? key : bar === 0 ? key.slice(1) : `${key.slice(bar + 1)}（impl ${key.slice(0, bar)}）`;
};

/**
 * pub + mut self + 对 self 字段赋值 + 自身和蓝图都没有 ensures → E0108。
 * 蓝图文件只传 jenny_decl / 单块 jenny 的 AST。
 */
export function checkMissingEnsures(
  file: ModuleFile,
  blueprints: readonly ModuleFile[] = [],
  extraModules: readonly CoreModuleFile[] = [],
): SemaDiagnostic[] {
  const pairedCores = [coreOf(file), ...blueprints.map(coreOf)];
  const aliases = collectPairTypeAliases([...pairedCores, ...extraModules]);
  const keyFn = makePairKeyFn(collectPairLocalDeclKeys(pairedCores));
  const covered = new Set<string>();
  for (const b of blueprints) {
    for (const f of indexFns(b, aliases, keyFn)) {
      if (f.hasEnsures) covered.add(f.key);
    }
  }
  const out: SemaDiagnostic[] = [];
  for (const f of indexFns(file, aliases, keyFn)) {
    if (f.vis !== "pub" || !f.mutSelf || !f.mutatesField) continue;
    if (f.hasEnsures || covered.has(f.key)) continue;
    out.push({
      code: E0108,
      message: `pub fn ${showKey(f.displayKey)} 改了 self 的字段，但没有 ensures`,
      fixRecipe: FIX_E0108,
      span: f.span,
    });
  }
  return out;
}

/** 蓝图对外函数（pub/pkg 函数与方法、无修饰符固有 fn drop、显式声明的 trait impl 方法）在实现文件里没有同键函数体报 E0104（决策 Q1=A 事项二；仅空块盖章与按声明身份匹配的 trait 默认方法体豁免）。 */
export function checkMissingImpls(
  blueprints: readonly ModuleFile[],
  impls: readonly ModuleFile[],
  extraModules: readonly CoreModuleFile[] = [],
  bpErroredTypes?: ReadonlySet<CoreTypeName>,
): SemaDiagnostic[] {
  const pairedCores = [...blueprints.map(coreOf), ...impls.map(coreOf)];
  const aliases = collectPairTypeAliases([...pairedCores, ...extraModules]);
  const keyFn = makePairKeyFn(collectPairLocalDeclKeys(pairedCores));
  const have = new Set<string>();
  const traitDefaults = new Set<string>();
  for (const file of [...blueprints, ...impls]) {
    for (const f of indexFns(file, aliases, keyFn)) {
      if (f.inTrait && f.hasBody && f.traitDeclKey !== null) traitDefaults.add(`${f.traitDeclKey}.${f.fnName}`);
    }
  }
  for (const cm of extraModules) {
    const modKey = moduleKeyOf(cm);
    for (const it of cm.items) {
      if (it.kind !== "TraitDecl") continue;
      const trDeclKey = traitDeclIdentity(modKey, it.name);
      for (const m of it.members) {
        if (m.kind === "FnDecl" && m.body !== null) traitDefaults.add(`${trDeclKey}.${m.name}`);
      }
    }
  }
  for (const file of impls) {
    for (const f of indexFns(file, aliases, keyFn)) {
      if (f.hasBody) have.add(f.key);
    }
  }
  const out: SemaDiagnostic[] = [];
  const seen = new Set<string>();
  for (const file of blueprints) {
    for (const f of indexFns(file, aliases, keyFn, bpErroredTypes)) {
      if (f.inTrait || f.hasErroredImplType || seen.has(f.key)) continue;
      const isInherentDrop = !f.inTraitImpl && f.fnName === "drop";
      const required = f.vis === "pub" || f.vis === "pkg" || isInherentDrop || f.inTraitImpl;
      if (!required) continue;
      seen.add(f.key);
      if (have.has(f.key)) continue;
      // 决策 Q1=A 事项二 / F7：trait impl 方法若由同声明身份的 trait 默认方法体提供则不报 E0104（按 R05 §1 仅豁免空块盖章与默认方法体，删除无规范依据的固有方法豁免）
      if (f.inTraitImpl && f.traitDeclKey !== null && traitDefaults.has(`${f.traitDeclKey}.${f.fnName}`)) {
        continue;
      }
      const visPrefix = f.vis !== null ? `${f.vis} ` : "";
      out.push({
        code: E0104,
        message: `蓝图里的 ${visPrefix}fn ${showKey(f.displayKey)} 在 .jn 里没有函数体`,
        fixRecipe: FIX_E0104,
        span: f.span,
      });
    }
  }
  return out;
}

const PRIVATE_BP_DECL_LABELS: Readonly<Record<string, string>> = {
  FnDecl: "fn",
  StructDecl: "struct",
  EnumDecl: "enum",
  ErrorDecl: "error",
  TraitDecl: "trait",
  TypeAliasDecl: "type",
  ConstDecl: "const",
  StaticDecl: "static",
};

/**
 * `.jni` 蓝图 `jenny_decl` 区禁止出现无可见性修饰符的顶层声明（surface/02 §1，台账 D77 ①）：
 * 覆盖 8 类顶层声明；`@builtin` 内建蓝图项豁免；结构体内部私有字段豁免。
 */
export function checkPrivateInBlueprint(bpFile: ModuleFile): SemaDiagnostic[] {
  const out: SemaDiagnostic[] = [];
  for (const item of bpFile.items) {
    const label = PRIVATE_BP_DECL_LABELS[item.kind];
    if (label === undefined) continue;
    const d = item as { readonly vis: "pub" | "pkg" | null; readonly name: string; readonly attrs: readonly { readonly name: string }[]; readonly span: SourceSpan };
    if (d.vis !== null) continue;
    if (d.attrs.some((a) => a.name === "builtin")) continue;
    out.push({
      code: E0118,
      message: `\`.jni\` 蓝图中严禁声明无可见性修饰符的顶层 \`${label} ${d.name}\`（surface/02 §1；私有声明请留在 \`.jn\`，对外项请加 \`pub\` 或 \`pkg\`）`,
      fixRecipe: FIX_E0118,
      span: d.span,
    });
  }
  return out;
}
