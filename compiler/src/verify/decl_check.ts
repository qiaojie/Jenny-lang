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

import type { ImplDecl, ModuleFile, TypeExpr } from "../core/ast.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";

import type { DeclRef } from "../resolve/module_paths.ts";
import type { ImplVisibilityFilter } from "../module/package.ts";
import type { ImplProviderTable } from "../sema/impl_providers.ts";
import { nomName } from "../sema/type_names.ts";

import { E0317, E0511, FIX } from "./decl_check/codes.ts";
import { type ImplEntity, serPat, unifyPat, type ImplProvider } from "../sema/impl_pat.ts";
import { buildIndex, inherentProviderFor, type DeclIndex } from "./decl_check/decl_index.ts";
import { createDeclCheckCtx } from "./decl_check/context.ts";
import { checkAliasCycles, initCtfe, checkConstDecls } from "./decl_check/ctfe.ts";
import { checkErrorDeclsAndTypeTree } from "./decl_check/bounds.ts";
import { checkModulePairing, checkVariadicTypeParams, registerNominalTypeIds, checkTopDecls, checkIterFnCallGraph, settleModuleChecks, sigCompat } from "./decl_check/decl_rules.ts";
import { keyOf } from "./decl_check/type_utils.ts";
/** S5c-3：已由检查器定型的 Core 文件（取代 sema_notes 的“有没有注解表”判断；gen 的 R7-B4 路径据此决定是否就地定型） */
export const typedCore: WeakSet<object> = new WeakSet();

// ============================================================================

/**
 * R9-M3（next/01 §1.5 IT-4“判定范围是包”）：同一包内不同模块的 impl 实体两两做 IT-4 判定——
 * (b) 同一 trait 头、目标可合一；(a)/(d) 同名成员有两个提供者且目标可合一 → E0317。
 * 同一模块内的重叠由 checkDeclRules 报，这里只报跨模块的对（报在后一个 impl 上）。
 */
export function checkPackageImplOverlap(
  files: readonly ModuleFile[],
  entryFile?: ModuleFile,
  providerTable?: ImplProviderTable,
): SemaDiagnostic[] {
  if (files.length < 2) return [];
  const idx = buildIndex(files, undefined, undefined, undefined, providerTable?.targetPtrBytes ?? 8, [], providerTable);
  const fileOf = new Map<ImplDecl, number>();
  const entryIdx = entryFile !== undefined ? files.indexOf(entryFile) : -1;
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
  // Q3=A（设计卡 FC-R3-3）：同包跨模块 trait impl 被另一模块的固有方法（含私有）覆盖但签名不符时，在 check 阶段直接报 E0511（捕获 S05）；
  // 入口模块自身已由主遍 checkTraitImpl 检查，此处仅检非入口模块避免重复报码
  for (const e of ents) {
    if (e.trait === null || e.decl.forType === null) continue;
    const fIdx = fileOf.get(e.decl);
    if (fIdx === undefined || fIdx === entryIdx) continue;
    const tr = idx.traits.get(e.trait);
    if (tr === undefined) continue;
    const ownerT = e.decl.forType;
    const ownerName = ownerT.kind === "TypeName" ? nomName(ownerT) : keyOf(ownerT);
    const assoc = new Map<string, TypeExpr>();
    for (const m of e.decl.members) {
      if (m.kind === "AssocTypeBinding") assoc.set(m.name, m.bound);
    }
    for (const mem of tr.members) {
      if (mem.kind !== "FnDecl") continue;
      if (e.decl.members.some((m) => m.kind === "FnDecl" && m.name === mem.name)) continue;
      const isBuiltinDef =
        mem.attrs?.some(
          (a) =>
            a.name === "builtin" &&
            a.args.some((arg) => arg.kind === "ident" && arg.text === "builtin_default"),
        ) === true;
      if (isBuiltinDef) continue;
      const inhCand = inherentProviderFor(idx, e.decl, mem.name, e.modKey);
      if (inhCand === null) continue;
      const inhEnt = idx.implEntities.find((h) => h.trait === null && h.decl.members.includes(inhCand));
      if (inhEnt !== undefined && fileOf.get(inhEnt.decl) === fIdx) continue;
      if (!sigCompat(mem, inhCand, ownerName, assoc, ownerT, idx)) {
        out.push({
          code: E0511,
          message: `\`impl ${tr.name} for ${ownerName}\` 未满足 trait 方法 \`${mem.name}\`（同包固有方法覆盖签名不符）`,
          fixRecipe: FIX[E0511],
          span: e.decl.span,
        });
      }
    }
  }
  return out;
}

export function checkDeclRulesWithIndex(
  file: ModuleFile,
  blueprints: readonly ModuleFile[],
  fileStem: string | null = null,
  priorDiags: readonly SemaDiagnostic[] = [],
  declRefs: ReadonlyMap<object, DeclRef> = new Map(),
  pkgLabels?: ReadonlyMap<string, string>,
  nameFiles?: readonly ModuleFile[],
  allowVnext = false,
  implFilter?: ImplVisibilityFilter,
  targetPtrBytes: 4 | 8 = 8,
  constFnImplFiles: readonly ModuleFile[] = [],
  providerTable?: ImplProviderTable,
): { readonly diagnostics: SemaDiagnostic[]; readonly idx: DeclIndex } {
  const dc = createDeclCheckCtx(file, blueprints, priorDiags, declRefs, pkgLabels, nameFiles, allowVnext, implFilter, targetPtrBytes, constFnImplFiles, providerTable);
  // B-α：检查器注解表——iter 调用 for 源与二元运算定型宽记入，desugar/gen 只消费不推导
  typedCore.add(dc.in.file);
  checkAliasCycles(dc);
  initCtfe(dc);
  checkModulePairing(dc, fileStem);
  checkVariadicTypeParams(dc);
  checkErrorDeclsAndTypeTree(dc);
  checkConstDecls(dc);
  registerNominalTypeIds(dc);
  checkTopDecls(dc);
  checkIterFnCallGraph(dc);
  settleModuleChecks(dc);

  return { diagnostics: dc.ledger.out, idx: dc.in.idx };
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
  /** 唯一名表文件集（可选；依赖实现定型时传与被检单元一致的 nameFiles，使 inst/implId 与 borrow_cfg 同表） */
  nameFiles?: readonly ModuleFile[],
  /** `--allow-vnext` 越门禁检查模式（默认 false；为 true 时不发 E0109） */
  allowVnext = false,
  /** 跨包 Trait impl 可见性过滤器（台账 D340 #2，surface/02 §4.3） */
  implFilter?: ImplVisibilityFilter,
  /** 目标指针字长（4 | 8，默认 8） */
  targetPtrBytes: 4 | 8 = 8,
  /** S3-Spin-3：跨模块依赖 `.jn` 实现文件列表（仅用于查找 `const fn` 函数体与结构体 `invariant`，不泄漏私有符号到可见表） */
  constFnImplFiles: readonly ModuleFile[] = [],
  /** R2p：整包只读提供者解析表（未传时按当前文件集合结算） */
  providerTable?: ImplProviderTable,
): SemaDiagnostic[] {
  return checkDeclRulesWithIndex(file, blueprints, fileStem, priorDiags, declRefs, pkgLabels, nameFiles, allowVnext, implFilter, targetPtrBytes, constFnImplFiles, providerTable).diagnostics;
}
