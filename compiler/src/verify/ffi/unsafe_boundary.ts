// ============================================================================
// verify/ffi/unsafe_boundary —— 块级 mask [Unsafe]、@unsafe_api 与 E0610/E0611/E0612 唯一负责模块（FFI-1）
//
// 规范依据：P-02 v3.2 §4.1、§4.4（R-2 = A、R-2b = A、R-2c = (a)、P02-Q11、用户决策 Q1(1)）、
// R04 §5.2–§5.3、R06 §6.1、R16 §2。
//
// 职责收口（第 0 步核对补充 #6）：
//   1. `E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT` 的全仓唯一报出点（`decl_rules.ts` 与 `effect_inferencer.ts` 均不重复报出）；
//   2. `@unsafe_api` 禁附着 `trait` / `impl Trait` 方法（`E0112`）；
//   3. 函数头 `MaskClause` 禁含 `Unsafe`（`E0611`）；
//   4. 词法块级 `mask [Unsafe] { ... }` 强制：
//      - `raw`/`raw(mut)` 的 `read`/`write`/`offset`/`byte_offset`（块外 `E0611`）
//      - 内建 `.as_ptr`/`.as_mut_ptr`（块外 `E0611`）
//      - `import c` 别名调用（块外 `E0611`）
//      - 直接调用 `@unsafe_api` 函数/固有方法（块外 `E0611`）
//      - 嵌套闭包体按词法位于块内，继承外层 `mask [Unsafe]`（用户决策 Q1(1)）
//      - 词法 `mask [Unsafe]` 块内出现 `.await` 报 `E0610_AWAIT_IN_UNSAFE_MASK`（vnext）
//   5. `@unsafe_api` 函数/方法严禁置于值位置或退化为普通函数值（`E0611`）；
//   6. 函数体执行底层不安全操作不因函数自身标 `@unsafe_api` 而豁免块级 `mask [Unsafe]`。
// ============================================================================

import {
  declKeyOfDecl,
  identName,
  modKeyIn,
  nomName,
  unameOfKey,
} from "../../sema/type_names.ts";
import {
  BUILTIN_AS_MUT_PTR_HOSTS,
  BUILTIN_AS_PTR_HOSTS,
  isRawRef,
  RAW_UNSAFE_METHODS,
} from "../../core/raw_type.ts";
import {
  moduleKeyOf,
  type Attribute,
  type Block,
  type Expr,
  type FnDecl,
  type ModuleFile,
  type Pattern,
  type Stmt,
  type TypeExpr,
} from "../../core/ast.ts";
import type { SemaDiagnostic } from "../../diagnostics/sema_diag.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import type { DeclRef } from "../../resolve/module_paths.ts";
import { expandAliasWithMap, resolveImplTargetType } from "../../sema/type_subst.ts";
import { E0112, E0610, E0611, E0612 } from "../decl_check/codes.ts";
const E0204 = "E0204_EFFECT_GRANT_VIOLATION";
import type { DeclIndex } from "../decl_check/decl_index.ts";

const UNSAFE_GRANT_ATTRS: ReadonlySet<string> = new Set(["unsafe_api", "safe_send", "safe_sync"]);

function hasNamedAttr(attrs: readonly Attribute[] | undefined, name: string): boolean {
  return attrs?.some((a) => a.name === name) ?? false;
}

function addPatternBindings(p: Pattern, out: Set<string>): void {
  switch (p.kind) {
    case "PatternBinding":
      out.add(p.name);
      break;
    case "PatternTuple":
      for (const it of p.items) addPatternBindings(it, out);
      break;
    case "PatternVariant":
      if (p.tuple !== null) for (const a of p.tuple) addPatternBindings(a, out);
      if (p.record !== null) {
        for (const f of p.record) {
          if (f.pattern !== null) addPatternBindings(f.pattern, out);
          else out.add(f.name);
        }
      }
      break;
    case "PatternSome":
    case "PatternOk":
    case "PatternErr":
      addPatternBindings(p.inner, out);
      break;
    case "PatternWildcard":
    case "PatternLiteral":
      break;
  }
}

function collectExprConditionBindings(e: Expr, out: Set<string>): void {
  if (e.kind === "IsTestExpr") {
    addPatternBindings(e.pattern, out);
  } else if (e.kind === "BinaryExpr" && e.op === "&&") {
    collectExprConditionBindings(e.left, out);
    collectExprConditionBindings(e.right, out);
  }
}

/** 计算接收者类型（展开别名并按 R08 §2.5 只剥 heap / borrow / 强 gc，严禁剥 raw / handle）对应的内建宿主名 */
function builtinPtrHostOf(ty: TypeExpr | undefined, idx: DeclIndex): string | null {
  if (ty === undefined) return null;
  let cur = expandAliasWithMap(ty, idx.typeAliases);
  if (
    cur.kind === "TypeRef" &&
    (cur.ctor === "heap" || cur.ctor === "borrow" || (cur.ctor === "gc" && !cur.params.includes("weak")))
  ) {
    cur = expandAliasWithMap(cur.inner, idx.typeAliases);
  }
  if (cur.kind === "TypeSlice") return cur.mutable ? "mut []T" : "[]T";
  if (cur.kind === "TypeArray") return "[N]T";
  if (cur.kind === "TypeName") {
    const n = nomName(cur);
    if ((n === "Vec" || n === "String" || n === "StringBuf" || n === "str" || n === "literal") && !idx.structs.has(n)) {
      return n;
    }
  }
  return null;
}

function implOwnerName(d: Extract<ModuleFile["items"][number], { kind: "ImplDecl" }>, idx: DeclIndex): string {
  const ownerT = resolveImplTargetType(d, idx.typeAliases);
  if (ownerT.kind === "TypeName") return nomName(ownerT);
  if (ownerT.kind === "TypeSlice") return ownerT.mutable ? "mut []T" : "[]T";
  if (ownerT.kind === "TypeArray") return "[N]T";
  return nomName(d.target);
}

export interface UnsafeBoundaryOptions {
  readonly file: ModuleFile;
  readonly pairedBlueprints: readonly ModuleFile[];
  readonly idx: DeclIndex;
  readonly declRefs: ReadonlyMap<object, DeclRef>;
  /** 所在包是否在 `[package] allow_effects` 中显式授予了 `"Unsafe"`（无清单单文件模式为 false） */
  readonly hasUnsafeGrant: boolean;
  /** 仅无清单单文件模式（pkg === null）传 true：此时 effect_inferencer 不运行，由本模块对 `mask [Unsafe]` 报 E0204 */
  readonly checkSingleFileMaskGrant?: boolean;
}

/**
 * 块级 `mask [Unsafe]`、`@unsafe_api` 三条防漏边界与 `E0610` / `E0611` / `E0612` 唯一静态检查入口。
 * 必须在 `checkDeclRulesWithIndex` 定型完成后调用（读取表达式上的 `ty` 与 `idx.declAttrs`）。
 */
export function checkUnsafeBoundary(opts: UnsafeBoundaryOptions): SemaDiagnostic[] {
  const { file, pairedBlueprints, idx, declRefs, hasUnsafeGrant, checkSingleFileMaskGrant = false } = opts;
  const diags: SemaDiagnostic[] = [];
  const headKey = moduleKeyOf(file);
  const modKeyOf = (f: ModuleFile): string => modKeyIn(f, headKey);
  const U = (f: ModuleFile, name: string): string => unameOfKey(declKeyOfDecl(modKeyOf(f), name));

  const pushDiag = (code: string, message: string, fixRecipe: string, span: SourceSpan): void => {
    diags.push({ code, message, fixRecipe, span });
  };

  // --- 1. 声明级检查：E0612（唯一负责处）、@unsafe_api 禁 trait/impl Trait（E0112）、函数头 mask [Unsafe]（E0611）---
  const emittedE0612Keys = new Set<string>();
  const checkGrantAttrs = (declId: string, attrs: readonly Attribute[] | undefined): void => {
    if (attrs === undefined || attrs.length === 0) return;
    for (const a of attrs) {
      if (!UNSAFE_GRANT_ATTRS.has(a.name)) continue;
      const dedupKey = `${declId}@${a.name}`;
      if (emittedE0612Keys.has(dedupKey)) continue;
      emittedE0612Keys.add(dedupKey);
      if (!hasUnsafeGrant) {
        pushDiag(
          E0612,
          `声明带 \`@${a.name}\` 属性要求所在包在 \`Tapestry.toml\` 的 \`[package] allow_effects\` 中显式声明 \`"Unsafe"\` 授权`,
          `在所在包的 \`Tapestry.toml\` 中添加 \`allow_effects = ["Unsafe"]\`，或移除 \`@${a.name}\` 属性。`,
          a.span,
        );
      }
    }
  };

  const checkFnHeaderMaskUnsafe = (fn: FnDecl): void => {
    if (fn.mask !== null && fn.mask.includes("Unsafe")) {
      pushDiag(
        E0611,
        `\`mask [Unsafe]\` 仅允许语句块级写法 \`mask [Unsafe] { ... }\`，禁止写在函数头 \`${fn.name}\` 上（P-02 R-2 / R-2c）`,
        "请移除函数头上的 `mask [Unsafe]`，改在函数体内部最小范围处使用块级 `mask [Unsafe] { ... }`。",
        fn.span,
      );
    }
  };

  const inspectFileDecls = (f: ModuleFile, isPrimary: boolean): void => {
    for (const item of f.items) {
      if (item.kind === "StructDecl") {
        checkGrantAttrs(`struct:${U(f, item.name)}`, item.attrs);
      } else if (item.kind === "FnDecl") {
        if (isPrimary) checkFnHeaderMaskUnsafe(item);
        checkGrantAttrs(`fn:${U(f, item.name)}`, item.attrs);
      } else if (item.kind === "TraitDecl") {
        for (const m of item.members) {
          if (m.kind !== "FnDecl") continue;
          if (isPrimary) {
            checkFnHeaderMaskUnsafe(m);
            const ua = m.attrs?.find((a) => a.name === "unsafe_api");
            if (ua !== undefined) {
              pushDiag(
                E0112,
                `属性 \`@unsafe_api\` 仅允许附着于自由函数与固有 \`impl\` 方法，禁止附着于 \`trait ${item.name}\` 的方法 \`${m.name}\``,
                "请移除 `trait` 方法上的 `@unsafe_api`，改在自由函数或固有 `impl` 方法上声明。",
                ua.span,
              );
            }
          }
        }
      } else if (item.kind === "ImplDecl") {
        const owner = implOwnerName(item, idx);
        for (const m of item.members) {
          if (m.kind !== "FnDecl") continue;
          if (isPrimary) checkFnHeaderMaskUnsafe(m);
          const ua = m.attrs?.find((a) => a.name === "unsafe_api");
          if (ua !== undefined) {
            if (item.forType !== null) {
              if (isPrimary) {
                pushDiag(
                  E0112,
                  `属性 \`@unsafe_api\` 仅允许附着于自由函数与固有 \`impl\` 方法，禁止附着于 \`impl ${nomName(item.target)} for ${owner}\` 的方法 \`${m.name}\``,
                  "请移除 `impl Trait` 方法上的 `@unsafe_api`，改在自由函数或固有 `impl` 方法上声明。",
                  ua.span,
                );
              }
            } else {
              checkGrantAttrs(`method:${owner}.${m.name}`, m.attrs);
            }
          }
        }
      }
    }
  };

  inspectFileDecls(file, true);
  // 若被检 .jn 省略了配对 .jni 上写的 @unsafe_api / @safe_send / @safe_sync，仍须对本包核查 E0612（且同一声明只报一次）
  for (const bp of pairedBlueprints) {
    inspectFileDecls(bp, false);
  }

  // --- 2. 词法块级 mask [Unsafe] 强制与 @unsafe_api 值位置禁令 ---
  const importCAliases = new Set<string>();
  for (const item of file.items) {
    if (item.kind === "ImportCDecl") importCAliases.add(item.alias);
  }

  const isFreeFnUnsafeApi = (fnKey: string, fnDecl: FnDecl | undefined): boolean =>
    hasNamedAttr(idx.declAttrs.get(`fn:${fnKey}`), "unsafe_api") || hasNamedAttr(fnDecl?.attrs, "unsafe_api");

  const isMethodUnsafeApi = (owner: string, methodName: string): boolean =>
    hasNamedAttr(idx.declAttrs.get(`method:${owner}.${methodName}`), "unsafe_api") ||
    hasNamedAttr(idx.methods.get(`${owner}.${methodName}`)?.attrs, "unsafe_api");

  /** 将类型宿主名（含本地/跨模块/多跳/泛型单目标类型别名）展开到最终名义宿主键（带环保护） */
  const resolveTypeHostKey = (initialKey: string): string => {
    let cur = initialKey;
    const seen = new Set<string>();
    while (!seen.has(cur)) {
      seen.add(cur);
      const alias = idx.typeAliases.get(cur);
      if (alias === undefined || alias.targets.length !== 1) break;
      const target = alias.targets[0]!;
      if (target.kind !== "TypeName") break;
      cur = nomName(target);
    }
    return cur;
  };

  const typeHostOfExpr = (e: Expr, locals: ReadonlySet<string>): string | null => {
    if (e.kind === "IdentExpr") {
      if (locals.has(e.name)) return null;
      const r = declRefs.get(e);
      if (r !== undefined && r.rest.length === 0 && r.member.kind === "type") {
        return resolveTypeHostKey(unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name)));
      }
      const key = identName(e);
      if (idx.structs.has(key) || idx.enums.has(key) || idx.typeAliases.has(key)) {
        return resolveTypeHostKey(key);
      }
      return null;
    }
    if (e.kind === "FieldExpr") {
      const r = declRefs.get(e);
      if (r !== undefined && r.rest.length === 0 && r.member.kind === "type") {
        return resolveTypeHostKey(unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name)));
      }
    }
    return null;
  };

  /** 判定表达式是否直接引用了一个带 `@unsafe_api` 的自由函数或固有方法 */
  const resolveUnsafeApiTarget = (e: Expr, locals: ReadonlySet<string>): string | null => {
    if (e.kind === "IdentExpr") {
      if (locals.has(e.name)) return null;
      const r = declRefs.get(e);
      if (r !== undefined && r.rest.length === 0 && r.member.kind === "fn") {
        const fk = unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name));
        const decl = r.member.decl?.kind === "FnDecl" ? r.member.decl : idx.fns.get(fk);
        if (isFreeFnUnsafeApi(fk, decl)) return e.name;
      }
      const key = identName(e);
      const fn = idx.fns.get(key);
      if (fn !== undefined && isFreeFnUnsafeApi(key, fn)) return e.name;
      return null;
    }
    if (e.kind === "FieldExpr") {
      const r = declRefs.get(e);
      if (r !== undefined && r.rest.length === 0 && r.member.kind === "fn") {
        const fk = unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name));
        const decl = r.member.decl?.kind === "FnDecl" ? r.member.decl : idx.fns.get(fk);
        if (isFreeFnUnsafeApi(fk, decl)) return `${r.member.name}`;
      }
      // 关联函数路径 `Type.method` 或 `mod.Type.method`
      const typeHost = typeHostOfExpr(e.target, locals);
      if (typeHost !== null && isMethodUnsafeApi(typeHost, e.name)) {
        return `${typeHost}.${e.name}`;
      }
      // 实例方法 `x.method`（仅剥 heap / borrow / 强 gc，不剥 raw / handle）
      const recvTy = e.target.ty;
      if (recvTy !== undefined) {
        let cur = expandAliasWithMap(recvTy, idx.typeAliases);
        if (
          cur.kind === "TypeRef" &&
          (cur.ctor === "heap" || cur.ctor === "borrow" || (cur.ctor === "gc" && !cur.params.includes("weak")))
        ) {
          cur = expandAliasWithMap(cur.inner, idx.typeAliases);
        }
        if (cur.kind === "TypeName") {
          const owner = nomName(cur);
          if (isMethodUnsafeApi(owner, e.name)) return `${owner}.${e.name}`;
        }
      }
    }
    return null;
  };

  const walkExpr = (e: Expr, inUnsafeMask: boolean, locals: ReadonlySet<string>, isDirectCallee = false): void => {
    switch (e.kind) {
      case "IdentExpr": {
        if (!isDirectCallee) {
          const ua = resolveUnsafeApiTarget(e, locals);
          if (ua !== null) {
            pushDiag(
              E0611,
              `带 \`@unsafe_api\` 的函数 \`${ua}\` 禁止置于值位置或退化为普通函数值（P-02 R-2b）`,
              `请改在 \`mask [Unsafe] { ... }\` 块内直接调用 \`${ua}(...)\`，如需高阶回调请用显式闭包包裹并在闭包内使用 \`mask [Unsafe]\`。`,
              e.span,
            );
          }
        }
        return;
      }
      case "FieldExpr": {
        if (!isDirectCallee) {
          const ua = resolveUnsafeApiTarget(e, locals);
          if (ua !== null) {
            pushDiag(
              E0611,
              `带 \`@unsafe_api\` 的函数/方法 \`${ua}\` 禁止置于值位置或退化为普通函数值（P-02 R-2b）`,
              `请改在 \`mask [Unsafe] { ... }\` 块内直接调用 \`${ua}(...)\`。`,
              e.span,
            );
            return;
          }
        }
        walkExpr(e.target, inUnsafeMask, locals, false);
        return;
      }
      case "AwaitExpr": {
        if (inUnsafeMask) {
          pushDiag(
            E0610,
            `词法 \`mask [Unsafe] { ... }\` 块内禁止出现 \`.await\` 挂起点（P-02 P02-Q11）`,
            "请将 `.await` 移出 `mask [Unsafe]` 块，保持不安全临界区短小且同步。",
            e.span,
          );
        }
        walkExpr(e.inner, inUnsafeMask, locals, false);
        return;
      }
      case "CallExpr": {
        let reportedCall = false;
        if (e.callee.kind === "FieldExpr") {
          // 类别 ④：import c 别名调用
          if (
            e.callee.target.kind === "IdentExpr" &&
            !locals.has(e.callee.target.name) &&
            importCAliases.has(e.callee.target.name)
          ) {
            if (!inUnsafeMask) {
              pushDiag(
                E0611,
                `外部 C 调用 \`${e.callee.target.name}.${e.callee.name}(...)\` 必须位于词法块 \`mask [Unsafe] { ... }\` 内（R04 §5.2）`,
                "请将该调用包入 `mask [Unsafe] { ... }` 块（所在包须具备 `allow_effects = [\"Unsafe\"]`）。",
                e.span,
              );
              reportedCall = true;
            }
          }
          // 类别 ①：raw / raw(mut) 的受控内建方法
          if (!reportedCall && e.callee.target.ty !== undefined) {
            const recvExp = expandAliasWithMap(e.callee.target.ty, idx.typeAliases);
            if (isRawRef(recvExp) && RAW_UNSAFE_METHODS.has(e.callee.name)) {
              if (!inUnsafeMask) {
                pushDiag(
                  E0611,
                  `原生指针受控方法 \`.${e.callee.name}(...)\` 必须位于词法块 \`mask [Unsafe] { ... }\` 内（R04 §5.2）`,
                  "请将该操作包入 `mask [Unsafe] { ... }` 块（所在包须具备 `allow_effects = [\"Unsafe\"]`）。",
                  e.span,
                );
                reportedCall = true;
              }
            }
          }
          // 类别 ②：内建取址方法 .as_ptr() / .as_mut_ptr()
          if (!reportedCall && (e.callee.name === "as_ptr" || e.callee.name === "as_mut_ptr")) {
            const host = builtinPtrHostOf(e.callee.target.ty, idx);
            const isControlled =
              host !== null &&
              ((e.callee.name === "as_ptr" && BUILTIN_AS_PTR_HOSTS.has(host)) ||
                (e.callee.name === "as_mut_ptr" && BUILTIN_AS_MUT_PTR_HOSTS.has(host)));
            if (isControlled && !inUnsafeMask) {
              pushDiag(
                E0611,
                `内建取址方法 \`.${e.callee.name}()\` 必须位于词法块 \`mask [Unsafe] { ... }\` 内（R04 §5.2）`,
                "请将该取址调用包入 `mask [Unsafe] { ... }` 块（所在包须具备 `allow_effects = [\"Unsafe\"]`）。",
                e.span,
              );
              reportedCall = true;
            }
          }
        }
        // 类别 ⑤：直接调用 @unsafe_api 自由函数或固有方法
        if (!reportedCall) {
          const ua = resolveUnsafeApiTarget(e.callee, locals);
          if (ua !== null && !inUnsafeMask) {
            pushDiag(
              E0611,
              `调用带 \`@unsafe_api\` 的函数/方法 \`${ua}(...)\` 必须位于词法块 \`mask [Unsafe] { ... }\` 内（P-02 R-2b）`,
              "请核实其不安全前置条件后，将调用包入 `mask [Unsafe] { ... }` 块。",
              e.span,
            );
          }
        }
        walkExpr(e.callee, inUnsafeMask, locals, true);
        for (const a of e.args) walkExpr(a.value, inUnsafeMask, locals, false);
        return;
      }
      case "ClosureExpr": {
        // 用户决策 Q1(1)：闭包体按词法算在块内，继承外层 inUnsafeMask（闭包捕获借出指针由 FFI-2 的 E0202 兜底）
        const innerLocals = new Set(locals);
        for (const cap of e.captures) {
          if (cap.init !== null) walkExpr(cap.init, inUnsafeMask, locals, false);
          innerLocals.add(cap.name);
        }
        for (const p of e.params) innerLocals.add(p.name);
        if (e.variadic !== null) innerLocals.add(e.variadic.name);
        if (e.body.kind === "Block") walkBlock(e.body, inUnsafeMask, innerLocals);
        else walkExpr(e.body, inUnsafeMask, innerLocals, false);
        return;
      }
      case "IfExpr": {
        walkExpr(e.cond, inUnsafeMask, locals, false);
        const thenLocals = new Set(locals);
        collectExprConditionBindings(e.cond, thenLocals);
        walkBlock(e.then, inUnsafeMask, thenLocals);
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") walkBlock(e.elseBranch, inUnsafeMask, new Set(locals));
          else walkExpr(e.elseBranch, inUnsafeMask, locals, false);
        }
        return;
      }
      case "MatchExpr": {
        walkExpr(e.scrutinee, inUnsafeMask, locals, false);
        for (const arm of e.arms) {
          const armLocals = new Set(locals);
          addPatternBindings(arm.pattern, armLocals);
          if (arm.guard !== null) walkExpr(arm.guard, inUnsafeMask, armLocals, false);
          if (arm.body.kind === "Block") walkBlock(arm.body, inUnsafeMask, armLocals);
          else walkExpr(arm.body, inUnsafeMask, armLocals, false);
        }
        return;
      }
      case "BinaryExpr": {
        walkExpr(e.left, inUnsafeMask, locals, false);
        const rhsLocals = e.op === "&&" ? new Set(locals) : locals;
        if (e.op === "&&") collectExprConditionBindings(e.left, rhsLocals as Set<string>);
        walkExpr(e.right, inUnsafeMask, rhsLocals, false);
        return;
      }
      case "UnaryExpr":
        walkExpr(e.operand, inUnsafeMask, locals, false);
        return;
      case "OwnExpr":
      case "PropagateExpr":
      case "OldExpr":
        walkExpr(e.inner, inUnsafeMask, locals, false);
        return;
      case "DivergeExpr":
        if (e.value !== null) walkExpr(e.value, inUnsafeMask, locals, false);
        return;
      case "CatchExpr": {
        walkExpr(e.inner, inUnsafeMask, locals, false);
        const hLocals = new Set(locals);
        if (e.binder !== null) hLocals.add(e.binder);
        if (e.body.kind === "Block") walkBlock(e.body, inUnsafeMask, hLocals);
        else walkExpr(e.body, inUnsafeMask, hLocals, false);
        return;
      }
      case "CastExpr":
      case "OptChainExpr":
      case "IsTestExpr":
        walkExpr(e.target, inUnsafeMask, locals, false);
        return;
      case "IndexExpr":
        walkExpr(e.target, inUnsafeMask, locals, false);
        walkExpr(e.index, inUnsafeMask, locals, false);
        return;
      case "TupleExpr":
      case "ArrayLitExpr":
        for (const it of e.items) walkExpr(it, inUnsafeMask, locals, false);
        return;
      case "ConstructExpr":
        if (e.head.kind === "ArrayHead") walkExpr(e.head.len, inUnsafeMask, locals, false);
        if (e.init.kind === "FieldInits") {
          for (const it of e.init.items) walkExpr(it.value, inUnsafeMask, locals, false);
        } else if (e.init.kind === "PosInits") {
          for (const it of e.init.items) walkExpr(it, inUnsafeMask, locals, false);
        } else {
          walkExpr(e.init.value, inUnsafeMask, locals, false);
        }
        return;
      case "NewExpr":
        for (const opt of e.options) walkExpr(opt.value, inUnsafeMask, locals, false);
        walkExpr(e.operand, inUnsafeMask, locals, false);
        return;
      case "SpinExpr":
        if (e.form !== "if" && e.cond !== null) walkExpr(e.cond, inUnsafeMask, locals, false);
        if (e.forIter !== undefined) walkExpr(e.forIter, inUnsafeMask, locals, false);
        walkBlock(e.then, inUnsafeMask, new Set(locals));
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") walkBlock(e.elseBranch, inUnsafeMask, new Set(locals));
          else walkExpr(e.elseBranch, inUnsafeMask, locals, false);
        }
        return;
      case "ConstBlockExpr":
        walkBlock(e.body, inUnsafeMask, new Set(locals));
        return;
      case "InterpStringExpr":
        for (const slot of e.slots) walkExpr(slot, inUnsafeMask, locals, false);
        return;
      case "LiteralExpr":
      case "SelfExpr":
      case "ResultExpr":
      case "NullExpr":
      case "TypeQueryExpr":
      case "ErrorExpr":
        return;
    }
  };

  const walkStmt = (s: Stmt, inUnsafeMask: boolean, locals: Set<string>): void => {
    switch (s.kind) {
      case "AnnotatedStmt":
        walkStmt(s.stmt, inUnsafeMask, locals);
        return;
      case "ValStmt":
        walkExpr(s.value, inUnsafeMask, locals, false);
        addPatternBindings(s.pattern, locals);
        return;
      case "VarStmt":
        walkExpr(s.value, inUnsafeMask, locals, false);
        locals.add(s.name);
        return;
      case "AssignStmt":
        for (const seg of s.target.path) {
          if (seg.kind === "index") walkExpr(seg.index, inUnsafeMask, locals, false);
        }
        walkExpr(s.value, inUnsafeMask, locals, false);
        return;
      case "ExprStmt":
        walkExpr(s.expr, inUnsafeMask, locals, false);
        return;
      case "ReturnStmt":
        if (s.value !== null) walkExpr(s.value, inUnsafeMask, locals, false);
        return;
      case "RaiseStmt":
      case "YieldStmt":
        walkExpr(s.value, inUnsafeMask, locals, false);
        return;
      case "DropStmt":
        walkExpr(s.target, inUnsafeMask, locals, false);
        return;
      case "GuardStmt":
        walkExpr(s.cond, inUnsafeMask, locals, false);
        walkBlock(s.elseBlock, inUnsafeMask, new Set(locals));
        collectExprConditionBindings(s.cond, locals);
        return;
      case "WhileStmt": {
        walkExpr(s.cond, inUnsafeMask, locals, false);
        const bodyLocals = new Set(locals);
        collectExprConditionBindings(s.cond, bodyLocals);
        walkBlock(s.body, inUnsafeMask, bodyLocals);
        return;
      }
      case "ForStmt": {
        walkExpr(s.iter, inUnsafeMask, locals, false);
        const bodyLocals = new Set(locals);
        if (s.item !== null) bodyLocals.add(s.item);
        if (s.second !== null) bodyLocals.add(s.second);
        if (s.itemPattern !== null) addPatternBindings(s.itemPattern, bodyLocals);
        walkBlock(s.body, inUnsafeMask, bodyLocals);
        return;
      }
      case "MaskStmt": {
        const hasUnsafe = s.capabilities.includes("Unsafe");
        if (hasUnsafe && checkSingleFileMaskGrant && !hasUnsafeGrant) {
          pushDiag(
            E0204,
            `无清单单文件模式下默认授予为空集 {}，书写 \`mask [Unsafe]\` 块要求所在包在 \`Tapestry.toml\` 的 \`[package] allow_effects\` 中声明 \`"Unsafe"\``,
            "请在包目录的 `Tapestry.toml` 中添加 `allow_effects = [\"Unsafe\"]`。",
            s.span,
          );
        }
        const nextMask = inUnsafeMask || hasUnsafe;
        walkBlock(s.body, nextMask, new Set(locals));
        return;
      }
      case "UncheckStmt":
      case "RcheckStmt":
        walkBlock(s.body, inUnsafeMask, new Set(locals));
        return;
      case "BreakStmt":
      case "ContinueStmt":
        return;
    }
  };

  const walkBlock = (b: Block, inUnsafeMask: boolean, locals: Set<string>): void => {
    for (const st of b.stmts) walkStmt(st, inUnsafeMask, locals);
    if (b.tail !== null) walkExpr(b.tail, inUnsafeMask, locals, false);
  };

  const walkFn = (fn: FnDecl): void => {
    if (fn.body === null || fn.isSpin === true) return;
    const locals = new Set<string>();
    for (const p of fn.params) locals.add(p.name);
    if (fn.variadic !== null) locals.add(fn.variadic.name);
    // 即使函数自身标了 @unsafe_api，函数体内底层不安全操作仍须词法 mask [Unsafe] 块（inUnsafeMask 初始为 false）
    walkBlock(fn.body, false, locals);
  };

  for (const item of file.items) {
    if (item.kind === "FnDecl") {
      walkFn(item);
    } else if (item.kind === "ImplDecl" || item.kind === "TraitDecl") {
      for (const m of item.members) {
        if (m.kind === "FnDecl") walkFn(m);
      }
    } else if (item.kind === "BlueprintTestBlock") {
      walkBlock(item.body, false, new Set());
    } else if (item.kind === "BlueprintAssert") {
      walkExpr(item.expr, false, new Set(), false);
      if (item.expected !== null) walkExpr(item.expected, false, new Set(), false);
    } else if (item.kind === "ConstDecl" || item.kind === "StaticDecl") {
      walkExpr(item.value, false, new Set(), false);
    }
  }

  return diags;
}
