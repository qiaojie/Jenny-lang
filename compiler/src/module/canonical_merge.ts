// ============================================================================
// module/canonical_merge —— Phase 2c 唯一权威合并（CanonicalModule，前端重构 R2a）
//
// 依据：docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md §2.3、§4.1；
//       决策单 Q1 选 A（2026-12-18）。
//
// 架构不变量：
//   1. 全编译器唯一配对合并入口 `buildCanonicalModule`，入口模块与依赖模块 100% 同构；
//   2. 彻底废除旧 `mergePairedAst` 的源码文字 `implEntityKey` 与“规则 B 兜底”（关闭 D513）；
//   3. 严格按总计划 §4.1 字段归属真值表合并（含 Q5=5A 沿用 `.jni` 关联类型绑定、完整保留 `.jn`
//      的 `mask`/`decreases`/实现属性/私有关联 `const`/私有辅助方法）；
//   4. 命中 `E0114` 签名/形参不匹配的配对 `FnDecl` 置毒化（不将错配 `.jn` 函数体嫁接到 `.jni`
//      声明头，阻断 `E0347`/`E0345` 级联伪报错，设计卡 FC-6）；
//   5. 零模块级可变状态（过 E37）；通过 `registerCanonicalCore` 保证 `coreOf(core) === core`。
// ============================================================================

import type { ModuleFile as SurfaceModuleFile } from "../frontend/surface_ast.ts";
import { ATTRIBUTES } from "../attributes/registry.gen.ts";
import {
  declKeyOf,
  keyOf,
  moduleKeyOf,
  stampModuleIdentity,
  type Attribute,
  type FnDecl as CoreFnDecl,
  type ImplDecl as CoreImplDecl,
  type ImplMember as CoreImplMember,
  type ImportCDecl as CoreImportCDecl,
  type ImportDecl as CoreImportDecl,
  type ModuleFile as CoreModuleFile,
  type TopDecl as CoreTopDecl,
  type TypeAliasDecl as CoreTypeAliasDecl,
} from "../core/ast.ts";
import { registerCanonicalCore } from "../core/lower.ts";
import { buildBoundAliasContextFromFiles, canonImplBoundsSuffix, type BoundAliasContext } from "../sema/bound_alias.ts";
import { assertNoUnprunedSpinIf } from "../sema/spin_prune.ts";
import { canonicalImplPairKey } from "../sema/type_subst.ts";
import type { SigMismatch } from "../frontend/blueprint_signature.ts";
import type { BlueprintModuleDecl } from "./global_decl_table.ts";
import type { PkgId } from "./package.ts";

const DECL_ATTR_NAMES: ReadonlySet<string> = new Set(ATTRIBUTES.filter((a) => a.category === "声明").map((a) => a.name));
const IMPL_ATTR_NAMES: ReadonlySet<string> = new Set(ATTRIBUTES.filter((a) => a.category === "实现").map((a) => a.name));

/**
 * D199 配对蓝图回退过滤（单一定义）：`.jn` 侧优先用本文件导入，仅对 `.jn` 未导入的成员名回退到配对 `.jni` 的声明与导入，
 * 防止同名异源成员导入被 `.jni` 覆盖。`package.ts`、`stamp_package.ts` 与 `sema/check.ts` 共用。
 */
export function pairedBpForImpl(bpCore: CoreModuleFile, imCore: CoreModuleFile): CoreModuleFile {
  const imImported = new Set<string>();
  const imWholeLasts = new Set<string>();
  for (const it of imCore.items) {
    if (it.kind === "ImportDecl") {
      if (it.names === null) {
        const last = it.path[it.path.length - 1];
        if (last !== undefined) imWholeLasts.add(last);
      } else {
        for (const n of it.names) imImported.add(n);
      }
    }
  }
  return {
    ...bpCore,
    items: bpCore.items.filter((it) => {
      if (it.kind !== "ImportDecl") return true;
      if (it.names === null) {
        const last = it.path[it.path.length - 1];
        return last === undefined || !imWholeLasts.has(last);
      }
      return !it.names.some((n) => imImported.has(n));
    }),
  };
}

/** 合并后保留来源追踪的导入记录（供 E0504 / E0505 / R3 spin_weaver 消费） */
export interface CanonicalImportRecord {
  readonly decl: CoreImportDecl | CoreImportCDecl;
  readonly sources: readonly ("jni" | "jn")[];
}

/** Phase 2c 产出的唯一权威模块表示（入口与依赖完全同构） */
export interface CanonicalModule {
  readonly pkgId: PkgId;
  readonly pkgModKey: string;
  readonly module: string;
  readonly vis: "pub" | "pkg";
  readonly bpPath: string | null;
  readonly implPath: string | null;
  /** 唯一权威合并 Core AST（已 `stampModuleIdentity` + `registerCanonicalCore`） */
  readonly core: CoreModuleFile;
  /** 去重并保留来源的 `import` / `import c` 记录 */
  readonly imports: readonly CanonicalImportRecord[];
  /** 独立保留的 `.jni` `jenny_test` 段（不进 `core`、`GlobalDeclTable` 与 `.jnsum`） */
  readonly testSegs: readonly SurfaceModuleFile[];
  /** Phase 2c 配对校验产出的 `E0114` / `E0115` / `E0317` 诊断 */
  readonly pairDiagnostics: readonly SigMismatch[];
  /** 因 `E0114` 签名/形参不匹配而被毒化、未嫁接 `.jn` 体的函数（含所属 `ImplDecl` 供局部体自检） */
  readonly poisonedImplFns: readonly PoisonedImplFn[];
  readonly pairClean: boolean;
}

export interface PoisonedImplFn {
  readonly fn: CoreFnDecl;
  readonly implDecl: CoreImplDecl | null;
}

export interface BuildCanonicalModuleInput {
  readonly pkgId: PkgId;
  readonly pkgModKey: string;
  readonly module: string;
  readonly vis: "pub" | "pkg";
  readonly bpDecl: BlueprintModuleDecl | null;
  readonly implPath: string | null;
  readonly implCore: CoreModuleFile | null;
  /** `.jn` 侧是否存在阻断性解析错误（false 时跳过零残留 `@spin if` 断言，交由前端透传 E0105） */
  readonly implClean?: boolean;
  readonly pairClean: boolean;
  readonly pairDiagnostics: readonly SigMismatch[];
  readonly poisonedImFns: ReadonlySet<CoreFnDecl>;
  readonly poisonedImImpls: ReadonlySet<CoreImplDecl>;
  /** 全局类型别名映射（供 `canonicalImplPairKey` 跨模块别名展开，消除源码文字配对） */
  readonly typeAliases?: ReadonlyMap<string, CoreTypeAliasDecl>;
  /** 全局约束别名上下文（供 `canonImplBoundsSuffix` 展开跨模块约束别名） */
  readonly boundCtx?: BoundAliasContext;
  /** 解析导入路径为目标模块 `pkgModKey`（供 `ImportDecl` 去重与 `R09` 省略包名归一） */
  readonly resolveImportModKey?: (path: readonly string[]) => string | null;
}

/** 合并函数属性：声明侧取 `.jni`，实现侧（`@safe` / `@trusted`）取 `.jn` */
function mergeFnAttrs(bpAttrs: readonly Attribute[], imAttrs: readonly Attribute[]): readonly Attribute[] {
  const declSide = bpAttrs.filter((a) => DECL_ATTR_NAMES.has(a.name) || !IMPL_ATTR_NAMES.has(a.name));
  const implSide = imAttrs.filter((a) => IMPL_ATTR_NAMES.has(a.name));
  return implSide.length === 0 ? declSide : [...declSide, ...implSide];
}

/** 按总计划 §4.1 合并一对健康配对的 `FnDecl`（声明侧 100% `.jni`，实现侧 100% `.jn`） */
function mergePairedFnDecl(bpFn: CoreFnDecl, imFn: CoreFnDecl): CoreFnDecl {
  return {
    ...bpFn,
    attrs: mergeFnAttrs(bpFn.attrs, imFn.attrs),
    mask: imFn.mask,
    ...(imFn.decreases !== undefined ? { decreases: imFn.decreases } : {}),
    body: imFn.body,
    span: imFn.span,
  };
}

const NON_BODY_TOP_KINDS: ReadonlySet<string> = new Set([
  "StructDecl",
  "EnumDecl",
  "ErrorDecl",
  "TraitDecl",
  "TypeAliasDecl",
  "ConstDecl",
  "StaticDecl",
]);

/** 合并两侧 `import` / `import c`：按解析后目标模块身份去重、保留来源、严禁对同名异源成员导入去重（设计卡 FC-7） */
function mergeImports(
  bpItems: readonly CoreTopDecl[],
  imItems: readonly CoreTopDecl[],
  resolveModKey: (path: readonly string[]) => string | null,
): { readonly decls: readonly (CoreImportDecl | CoreImportCDecl)[]; readonly records: readonly CanonicalImportRecord[] } {
  const decls: (CoreImportDecl | CoreImportCDecl)[] = [];
  const records: CanonicalImportRecord[] = [];

  const targetKeyOf = (path: readonly string[]): string => resolveModKey(path) ?? `lit:${path.join(".")}`;

  // 1. 整模块导入索引：targetKey -> 在 decls/records 中的下标
  const wholeIndexByTarget = new Map<string, number>();
  // 2. 成员导入索引：`${targetKey}\u0000${memberName}` -> true（同一目标模块的同一成员才去重；不同目标模块绝不去重）
  const seenMemberKeys = new Set<string>();
  const memberRecordIdx = new Map<string, number>();
  // 3. import c 索引：`${alias}\u0000${target}` -> record index
  const seenImportC = new Map<string, number>();

  const pushRecord = (decl: CoreImportDecl | CoreImportCDecl, source: "jni" | "jn"): number => {
    const idx = decls.length;
    decls.push(decl);
    records.push({ decl, sources: [source] });
    return idx;
  };

  const addSource = (idx: number, source: "jni" | "jn"): void => {
    const cur = records[idx]!;
    if (!cur.sources.includes(source)) {
      records[idx] = { decl: decls[idx]!, sources: [...cur.sources, source] };
    }
  };

  // 先处理 .jni（pub import 100% 取 .jni）
  for (const it of bpItems) {
    if (it.kind === "ImportCDecl") {
      const ck = `${it.alias}\u0000${it.target}`;
      if (!seenImportC.has(ck)) {
        seenImportC.set(ck, pushRecord(it, "jni"));
      }
      continue;
    }
    if (it.kind !== "ImportDecl") continue;
    const tk = targetKeyOf(it.path);
    if (it.names === null) {
      const prev = wholeIndexByTarget.get(tk);
      if (prev === undefined) {
        wholeIndexByTarget.set(tk, pushRecord(it, "jni"));
      } else {
        const prevDecl = decls[prev] as CoreImportDecl;
        // 同目标多条 .jni 整模块导入：保留更完整路径与 pub 标记
        const betterPath = it.path.length > prevDecl.path.length ? it.path : prevDecl.path;
        const merged: CoreImportDecl = { ...prevDecl, path: betterPath, isPub: prevDecl.isPub || it.isPub };
        decls[prev] = merged;
        records[prev] = { decl: merged, sources: records[prev]!.sources };
      }
    } else {
      const keptNames: string[] = [];
      for (const n of it.names) {
        const mk = `${tk}\u0000${n}`;
        if (!seenMemberKeys.has(mk)) {
          seenMemberKeys.add(mk);
          keptNames.push(n);
        }
      }
      if (keptNames.length > 0) {
        const nextDecl: CoreImportDecl = keptNames.length === it.names.length ? it : { ...it, names: keptNames };
        const idx = pushRecord(nextDecl, "jni");
        for (const n of keptNames) memberRecordIdx.set(`${tk}\u0000${n}`, idx);
      }
    }
  }

  // 再合并 .jn（isPub 永不从 .jn 提升，仅保非 pub 导入；同名异源成员保留以触发 E0317）
  for (const it of imItems) {
    if (it.kind === "ImportCDecl") {
      const ck = `${it.alias}\u0000${it.target}`;
      const prev = seenImportC.get(ck);
      if (prev === undefined) {
        seenImportC.set(ck, pushRecord(it, "jn"));
      } else {
        addSource(prev, "jn");
      }
      continue;
    }
    if (it.kind !== "ImportDecl") continue;
    const tk = targetKeyOf(it.path);
    if (it.names === null) {
      const prev = wholeIndexByTarget.get(tk);
      if (prev === undefined) {
        // 仅在 .jn 出现的 import（若为非法 pub import，Phase 2c 已报 E0115，合并后按私有导入保留）
        const stripped: CoreImportDecl = it.isPub ? { ...it, isPub: false } : it;
        wholeIndexByTarget.set(tk, pushRecord(stripped, "jn"));
      } else {
        // 同目标（含 R09 case.sub vs sub）：保留较长限定路径避免 ModulePaths E0350，isPub 100% 沿用 .jni
        const prevDecl = decls[prev] as CoreImportDecl;
        if (it.path.length > prevDecl.path.length) {
          const merged: CoreImportDecl = { ...prevDecl, path: it.path };
          decls[prev] = merged;
        }
        addSource(prev, "jn");
      }
    } else {
      const extraNames: string[] = [];
      for (const n of it.names) {
        const mk = `${tk}\u0000${n}`;
        const prevIdx = memberRecordIdx.get(mk);
        if (prevIdx !== undefined) {
          addSource(prevIdx, "jn");
        } else {
          seenMemberKeys.add(mk);
          extraNames.push(n);
        }
      }
      if (extraNames.length > 0) {
        const nextDecl: CoreImportDecl = {
          ...it,
          isPub: false,
          names: extraNames,
        };
        const idx = pushRecord(nextDecl, "jn");
        for (const n of extraNames) memberRecordIdx.set(`${tk}\u0000${n}`, idx);
      }
    }
  }

  return { decls, records };
}

/**
 * 唯一权威合并入口 `buildCanonicalModule`（Phase 2c，前端重构 R2a）：
 * 将配对的 `.jni`（`bpDecl`）与裁剪后的 `.jn`（`implCore`）严格按总计划 §4.1 真值表合并为 `CanonicalModule`。
 */
export function buildCanonicalModule(input: BuildCanonicalModuleInput): CanonicalModule {
  const {
    pkgId,
    pkgModKey,
    module: modName,
    vis,
    bpDecl,
    implPath,
    implCore,
    pairClean,
    pairDiagnostics,
    poisonedImFns,
    poisonedImImpls,
  } = input;

  const bpCore = bpDecl?.bpFile ?? null;
  const testSegs = bpDecl?.testSegs ?? [];
  const bpPath = bpDecl?.bpPath ?? null;

  // 零残留防线（设计卡 FC-3）：进入权威合并前断言已干净解析的两侧无未裁剪 @spin if
  if (bpCore !== null && bpDecl?.clean === true) assertNoUnprunedSpinIf(bpCore);
  if (implCore !== null && input.implClean !== false) assertNoUnprunedSpinIf(implCore);

  const resolveModKey = input.resolveImportModKey ?? (() => null);

  // 单侧快速路径（纯 .jn 或纯 .jni）
  if (bpCore === null && implCore !== null) {
    stampModuleIdentity(implCore, pkgId, pkgModKey);
    registerCanonicalCore(implCore);
    const { records } = mergeImports([], implCore.items, resolveModKey);
    return {
      pkgId,
      pkgModKey,
      module: modName,
      vis,
      bpPath: null,
      implPath,
      core: implCore,
      imports: records,
      testSegs,
      pairDiagnostics,
      poisonedImplFns: [],
      pairClean,
    };
  }
  if (implCore === null && bpCore !== null) {
    stampModuleIdentity(bpCore, pkgId, pkgModKey);
    registerCanonicalCore(bpCore);
    const { records } = mergeImports(bpCore.items, [], resolveModKey);
    return {
      pkgId,
      pkgModKey,
      module: modName,
      vis,
      bpPath,
      implPath: null,
      core: bpCore,
      imports: records,
      testSegs,
      pairDiagnostics,
      poisonedImplFns: [],
      pairClean,
    };
  }

  // 双侧配对合并（bpCore !== null && implCore !== null）
  const bp = bpCore!;
  const im = implCore!;

  // 组装本模块可见的完整别名映射（全局 .jni 别名 + 本模块 .jni/.jn 本地别名），供语义 impl 键展开
  const aliasMap = new Map<string, CoreTypeAliasDecl>(input.typeAliases ?? []);
  for (const f of [bp, im]) {
    const mk = moduleKeyOf(f);
    for (const it of f.items) {
      if (it.kind === "TypeAliasDecl") {
        aliasMap.set(declKeyOf(mk, it.name), it);
        if (mk === "<main>" && !aliasMap.has(it.name)) aliasMap.set(it.name, it);
      }
    }
  }
  const boundCtx = input.boundCtx ?? buildBoundAliasContextFromFiles([bp, im]);

  // 语义 impl 键（彻底消除源码文字 implEntityKey，关闭 D513，设计卡 FC-5）
  const fullImplKeyOf = (d: CoreImplDecl): string =>
    `${canonicalImplPairKey(d, aliasMap, keyOf)}${canonImplBoundsSuffix(d, boundCtx)}`;

  // 索引 .jn 侧自由函数与 impl 块（严格按语义键分桶，废除旧规则 B 兜底）
  const imFnByName = new Map<string, CoreFnDecl>();
  const imImplsByKey = new Map<string, CoreImplDecl[]>();
  for (const it of im.items) {
    if (it.kind === "FnDecl" && it.body !== null) {
      if (!imFnByName.has(it.name)) imFnByName.set(it.name, it);
    } else if (it.kind === "ImplDecl") {
      const fk = fullImplKeyOf(it);
      const list = imImplsByKey.get(fk) ?? [];
      list.push(it);
      imImplsByKey.set(fk, list);
    }
  }

  // 索引 .jni 侧每个语义 impl 键的全部声明成员名，用于区分配对成员 vs .jn 私有辅助成员
  const allBpFnNamesByKey = new Map<string, Set<string>>();
  const allBpConstNamesByKey = new Map<string, Set<string>>();
  const allBpAssocNamesByKey = new Map<string, Set<string>>();
  for (const it of bp.items) {
    if (it.kind !== "ImplDecl") continue;
    const fk = fullImplKeyOf(it);
    let fnSet = allBpFnNamesByKey.get(fk);
    let constSet = allBpConstNamesByKey.get(fk);
    let assocSet = allBpAssocNamesByKey.get(fk);
    if (fnSet === undefined) { fnSet = new Set(); allBpFnNamesByKey.set(fk, fnSet); }
    if (constSet === undefined) { constSet = new Set(); allBpConstNamesByKey.set(fk, constSet); }
    if (assocSet === undefined) { assocSet = new Set(); allBpAssocNamesByKey.set(fk, assocSet); }
    for (const m of it.members) {
      if (m.kind === "FnDecl") fnSet.add(m.name);
      else if (m.kind === "ConstDecl") constSet.add(m.name);
      else if (m.kind === "AssocTypeBinding") assocSet.add(m.name);
    }
  }

  const consumedImFns = new Set<CoreFnDecl>();
  const consumedImImplFns = new Set<CoreFnDecl>();
  const bpNonBodyNames = new Set<string>();
  const consumedImImpls = new Set<CoreImplDecl>();
  const poisonedImplFns: PoisonedImplFn[] = [];

  const { decls: mergedImports, records: importRecords } = mergeImports(bp.items, im.items, resolveModKey);
  const items: CoreTopDecl[] = [...mergedImports];

  // 记录已合并到某个 .jni 块里的 .jn 私有成员，避免同键多 .jni 块重复拷贝
  const emittedPrivImImpls = new Set<CoreImplDecl>();

  for (const it of bp.items) {
    if (it.kind === "ImportDecl" || it.kind === "ImportCDecl" || it.kind === "ModuleDecl") continue;
    if (it.kind === "BlueprintAssert" || it.kind === "BlueprintTestBlock") continue;

    if (it.kind === "FnDecl") {
      const imFn = imFnByName.get(it.name);
      if (imFn === undefined) {
        items.push(it);
      } else if (poisonedImFns.has(imFn)) {
        // 设计卡 FC-6：签名/形参不匹配时绝不将错配 .jn 函数体嫁接到 .jni 声明头，阻断级联伪报错
        consumedImFns.add(imFn);
        poisonedImplFns.push({ fn: imFn, implDecl: null });
        items.push(it);
      } else {
        consumedImFns.add(imFn);
        items.push(mergePairedFnDecl(it, imFn));
      }
      continue;
    }

    if (NON_BODY_TOP_KINDS.has(it.kind)) {
      bpNonBodyNames.add((it as { readonly name: string }).name);
      items.push(it);
      continue;
    }

    if (it.kind === "ImplDecl") {
      const fk = fullImplKeyOf(it);
      const matchedImBlocks = imImplsByKey.get(fk) ?? [];
      const bpConstSet = allBpConstNamesByKey.get(fk) ?? new Set<string>();
      const bpAssocSet = allBpAssocNamesByKey.get(fk) ?? new Set<string>();

      const imMemByName = new Map<string, { readonly blk: CoreImplDecl; readonly fn: CoreFnDecl }>();
      for (const blk of matchedImBlocks) {
        for (const m of blk.members) {
          if (m.kind === "FnDecl" && m.body !== null && !imMemByName.has(m.name)) {
            imMemByName.set(m.name, { blk, fn: m });
          }
        }
      }

      const members: CoreImplMember[] = [];
      for (const m of it.members) {
        if (m.kind !== "FnDecl") {
          // DelegateClause / AssocTypeBinding（Q5=5A） / pub|pkg ConstDecl 100% 取 .jni
          members.push(m);
          continue;
        }
        const hit = imMemByName.get(m.name);
        if (hit === undefined) {
          members.push(m);
        } else if (poisonedImFns.has(hit.fn) || poisonedImImpls.has(hit.blk)) {
          // 设计卡 FC-6：毒化方法不嫁接错配 .jn 体
          consumedImImplFns.add(hit.fn);
          poisonedImplFns.push({ fn: hit.fn, implDecl: hit.blk });
          members.push(m);
        } else {
          consumedImImplFns.add(hit.fn);
          members.push(mergePairedFnDecl(m, hit.fn));
        }
      }

      // 将精确同键 .jn 块中的私有辅助方法与私有关联常量（M10）合入首个对应 .jni 块；
      // 若 .jn 侧同一目标写了多个重复提供同名方法的 impl 块（台账 D290 / E0317-N28），未消费的重复方法保留在原块供 IT-4 报 E0317
      const duplicateImBlocks: CoreImplDecl[] = [];
      for (const blk of matchedImBlocks) {
        consumedImImpls.add(blk);
        if (emittedPrivImImpls.has(blk)) continue;
        emittedPrivImImpls.add(blk);
        const blkPoisoned = poisonedImImpls.has(blk);
        const dupMembers: CoreImplMember[] = [];
        for (const m of blk.members) {
          if (m.kind === "FnDecl") {
            if (!consumedImImplFns.has(m)) {
              consumedImImplFns.add(m);
              if (blkPoisoned) {
                poisonedImplFns.push({ fn: m, implDecl: blk });
              } else if (allBpFnNamesByKey.get(fk)?.has(m.name) === true) {
                dupMembers.push(m);
              } else {
                members.push(m);
              }
            }
          } else if (m.kind === "ConstDecl") {
            // 修复 M10：合入配对块中的 .jn 私有关联 const（.jni 已声明的重述已报 E0317，不重复写入）
            if (!bpConstSet.has(m.name)) {
              members.push(m);
            }
          } else if (m.kind === "AssocTypeBinding") {
            // 决策 Q1=A 事项三：固有 impl 的单侧 AssocTypeBinding 随私有成员从 .jn 合入；trait impl 仅认 .jni
            if (it.forType === null && !bpAssocSet.has(m.name)) {
              members.push(m);
            }
          }
        }
        if (dupMembers.length > 0) {
          duplicateImBlocks.push({ ...blk, members: dupMembers });
        }
      }

      items.push({ ...it, members });
      for (const dupBlk of duplicateImBlocks) items.push(dupBlk);
      continue;
    }

    items.push(it);
  }

  // 合入仅存在于 .jn 的私有顶层声明、未消费的重复顶层函数（D290）与未配对 impl 块
  for (const it of im.items) {
    if (it.kind === "ImportDecl" || it.kind === "ImportCDecl" || it.kind === "ModuleDecl") continue;
    if (it.kind === "BlueprintAssert" || it.kind === "BlueprintTestBlock") continue;
    if (it.kind === "FnDecl" && consumedImFns.has(it)) continue;
    if (NON_BODY_TOP_KINDS.has(it.kind) && bpNonBodyNames.has((it as { readonly name: string }).name)) continue;
    if (it.kind === "ImplDecl") {
      if (consumedImImpls.has(it)) continue;
      if (poisonedImImpls.has(it)) {
        // 约束不匹配已被 E0114 毒化的配对 impl 不再并入 core，防叠报假 E0317 重叠
        for (const m of it.members) {
          if (m.kind === "FnDecl" && m.body !== null) poisonedImplFns.push({ fn: m, implDecl: it });
        }
        continue;
      }
    }
    items.push(it);
  }

  const canonicalCore: CoreModuleFile = {
    kind: "ModuleFile",
    module: bp.module ?? im.module,
    items,
    span: im.span ?? bp.span,
  };
  stampModuleIdentity(canonicalCore, pkgId, pkgModKey);
  registerCanonicalCore(canonicalCore);

  return {
    pkgId,
    pkgModKey,
    module: modName,
    vis,
    bpPath,
    implPath,
    core: canonicalCore,
    imports: importRecords,
    testSegs,
    pairDiagnostics,
    poisonedImplFns,
    pairClean,
  };
}
