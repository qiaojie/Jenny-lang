// ============================================================================
// sema/spin_prune —— 第一类静态/平台 @spin if 裁剪遍（R19 §2–§3）
//
// 职责：
//   1. 校验 .jni 蓝图文件禁止出现任何 @spin if（checkSpinIfInBlueprint → E0105）；
//   2. 在 mergePairedAst / scanEdges / resolveModule 之前对 .jn 模块执行两级静态裁剪：
//      - 顶层声明位 TopSpinIf（展开选中分支，不引入模块作用域，增量显露 const/import/fn）；
//      - 表达式位与语句位 SpinIfExpr（严格区分值位/语句位，遵循 R19 §2.4–§2.5 短路求值）；
//   3. 严格 11 类局部绑定收集（含 while-is 与 AnnotatedStmt 包装的 val/var/guard），防止遮蔽模块级 const（E0344）；
//   4. 零残留断言 assertNoUnprunedSpinIf：确保进入 resolveModule 前无任何未裁剪 @spin if。
//
// 零 verify/ 依赖、零 module/ 依赖、零 backend/ 依赖、零模块级可变状态（过 E37 / E43）。
// ============================================================================

import {
  NON_CHILD_KEYS,
  type ConstDecl as CoreConstDecl,
  type EnumDecl as CoreEnumDecl,
  type FnDecl as CoreFnDecl,
  type ModuleFile as CoreModuleFile,
  type StructDecl as CoreStructDecl,
  type TypeAliasDecl as CoreTypeAliasDecl,
} from "../core/ast.ts";
import { coreNodeOf, lowerExpr } from "../core/lower.ts";
import { decodeJennyStringLit } from "../core/string_lit.ts";
import type * as S from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import {
  evalBuiltinIntConst,
  evalConstBlock,
  evalConstExpr,
  evalConstIntBinary,
  evalConstIntCast,
  evalConstIntUnary,
  fitConstIntVal,
  isConstIntType,
  type ConstEvalEnv,
  type ConstEvalResult,
} from "./const_eval.ts";
import {
  SPIN_GC_POLICY_SET,
  SPIN_PROFILE_SET,
  SPIN_TARGET_ARCH_SET,
  SPIN_TARGET_ENDIAN_SET,
  SPIN_TARGET_OS_SET,
  type TargetConfig,
} from "./target_config.ts";
import { intLitValue } from "./type_subst.ts";
import { isGenericSpinCond } from "./predicates.ts";

const E0105_JNI = "E0105_JNI_PARSE_ERROR";
const E0109 = "E0109_DEFERRED_FEATURE_NOT_IN_MVP";
const E0316 = "E0316_NAME_SHADOWS_OUTER_NAME";
const E0342 = "E0342_CYCLIC_TYPE_OR_CONST";
const E0344 = "E0344_NON_CONST_EXPR";
const E0345 = "E0345_TYPE_MISMATCH";
const E0347 = "E0347_UNDECLARED_NAME";
const E0355 = "E0355_SPIN_EVAL_ERROR";
const E0356 = "E0356_SPIN_USER_ERROR";

export const MAX_SPIN_UNROLL = 256;

type SpinStringProp = "target_os" | "target_arch" | "target_endian" | "profile" | "gc_policy";

const SPIN_PROP_SETS: Readonly<Record<SpinStringProp, ReadonlySet<string>>> = {
  target_os: SPIN_TARGET_OS_SET,
  target_arch: SPIN_TARGET_ARCH_SET,
  target_endian: SPIN_TARGET_ENDIAN_SET,
  profile: SPIN_PROFILE_SET,
  gc_policy: SPIN_GC_POLICY_SET,
};

type EvalVal =
  | { readonly kind: "bool"; readonly value: boolean }
  | { readonly kind: "int"; readonly value: bigint; readonly ty: string | null }
  | { readonly kind: "str"; readonly value: string; readonly spinProp?: SpinStringProp }
  | { readonly kind: "pred"; readonly expr: S.Expr }
  | { readonly kind: "error" };

export interface SpinPruneResult {
  readonly file: S.ModuleFile;
  readonly diagnostics: readonly SemaDiagnostic[];
}

// ---------------------------------------------------------------------------
// 通用存在性扫描 / 蓝图禁令 / 零残留断言
// ---------------------------------------------------------------------------

function walkAst(root: unknown, visit: (node: Record<string, unknown>) => boolean | void): void {
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || v === undefined || typeof v !== "object") return;
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
      return;
    }
    const rec = v as Record<string, unknown>;
    if (typeof rec.kind === "string") {
      if (visit(rec) === false) return;
    }
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(val);
    }
  };
  walk(root);
}

/** 快捷判定：文件内是否存在任何需要静态裁剪/展开的 `@spin` 构造（`@spin if` / `@spin for` / `@spin error` / `$k`） */
export function hasAnySpinIf(file: S.ModuleFile | CoreModuleFile): boolean {
  let found = false;
  walkAst(file, (rec) => {
    if (found) return false;
    if (rec.kind === "FnDecl" && rec.isSpin === true) return false;
    if (
      rec.kind === "SpinIfDecl" ||
      rec.kind === "SpinExpr" ||
      rec.kind === "SpinErrorStmt" ||
      rec.kind === "MetaIdentExpr"
    ) {
      found = true;
      return false;
    }
  });
  return found;
}

export const hasAnySpinConstruct = hasAnySpinIf;

/**
 * 蓝图文件 `.jni` 禁止出现 `@spin if`、`@spin for`、`@spin error`、`$k` 元变量与内联 `const { ... }` 块（R05 §1–§2、R19 §2.1 / §3.3 / §5）：
 * 无论顶层声明位还是 `test "..." { ... }` / 断言位，一律报 `E0105_JNI_PARSE_ERROR`。
 */
export function checkSpinIfInBlueprint(file: S.ModuleFile): SemaDiagnostic[] {
  const diags: SemaDiagnostic[] = [];
  walkAst(file, (rec) => {
    if (rec.kind === "SpinIfDecl" || (rec.kind === "SpinExpr" && rec.form === "if")) {
      diags.push({
        code: E0105_JNI,
        message: "`.jni` 蓝图文件禁止使用 `@spin if`（蓝图声明必须与平台无关，R19 §2.1 / R05 §2.1）",
        fixRecipe: "请将平台条件实现移入配对的 `.jn` 实现文件，在 `.jni` 中保留统一的跨平台签名。",
        span: rec.span as SourceSpan,
      });
      return false;
    }
    if (rec.kind === "SpinExpr" && rec.form === "for") {
      diags.push({
        code: E0105_JNI,
        message: "`.jni` 蓝图文件禁止使用 `@spin for`（R19 §5.3 / R05 §1）",
        fixRecipe: "请将 `@spin for` 展开逻辑移入配对的 `.jn` 实现文件。",
        span: rec.span as SourceSpan,
      });
      return false;
    }
    if (rec.kind === "SpinErrorStmt") {
      diags.push({
        code: E0105_JNI,
        message: "`.jni` 蓝图文件禁止使用 `@spin error`（R19 §5.4 / R05 §1）",
        fixRecipe: "请将 `@spin error` 移入配对的 `.jn` 实现文件或 `@spin fn` 模板体内。",
        span: rec.span as SourceSpan,
      });
      return false;
    }
    if (rec.kind === "MetaIdentExpr") {
      diags.push({
        code: E0105_JNI,
        message: "`.jni` 蓝图文件禁止使用编译期元变量 `$k`（R19 §5.3 / R05 §1）",
        fixRecipe: "请将编译期元变量逻辑移入配对的 `.jn` 实现文件。",
        span: rec.span as SourceSpan,
      });
      return false;
    }
    if (rec.kind === "ConstBlockExpr") {
      diags.push({
        code: E0105_JNI,
        message: "`.jni` 蓝图文件禁止使用 `const { ... }` 内联求值块（R05 §1 / R19 §3.1）",
        fixRecipe: "请将内联编译期求值块移入配对的 `.jn` 实现文件，或在 `.jni` 中仅声明 `pub const` / `pub const fn` 签名。",
        span: rec.span as SourceSpan,
      });
      return false;
    }
  });
  return diags;
}

export const checkSpinInBlueprint = checkSpinIfInBlueprint;

/**
 * 零残留断言（设计卡 FC-1；S3-Spin-4 跳过 `@spin fn` 模板体，普通代码零未裁剪残留）：
 * 在进入 `resolveModule` 前断言非 `@spin fn` 区域不再残留任何 `SpinIfDecl`、`SpinExpr(for)`、`SpinErrorStmt`、`MetaIdentExpr`，
 * 且所有残留的 `SpinExpr(form === "if")` 均为已部分求值化简的泛型谓词条件。
 */
export function assertNoUnprunedSpinIf(file: S.ModuleFile | CoreModuleFile): void {
  walkAst(file, (rec) => {
    if (rec.kind === "FnDecl" && rec.isSpin === true) return false;
    if (rec.kind === "SpinIfDecl") {
      const sp = rec.span as SourceSpan | undefined;
      const loc = sp ? `${sp.file}:${sp.startLine}:${sp.startCol}` : "<unknown>";
      throw new Error(`内部错误：未裁剪的 @spin if（${String(rec.kind)}）漏入语义分析阶段（${loc}）`);
    }
    if (rec.kind === "SpinExpr" && rec.form === "if") {
      if (!isGenericSpinCond(rec.cond)) {
        const sp = rec.span as SourceSpan | undefined;
        const loc = sp ? `${sp.file}:${sp.startLine}:${sp.startCol}` : "<unknown>";
        throw new Error(`内部错误：未裁剪的静态 @spin if（${String(rec.kind)}）漏入语义分析阶段（${loc}）`);
      }
    }
    if (rec.kind === "SpinExpr" && rec.form === "for") {
      const sp = rec.span as SourceSpan | undefined;
      const loc = sp ? `${sp.file}:${sp.startLine}:${sp.startCol}` : "<unknown>";
      throw new Error(`内部错误：未展开的普通函数 @spin for 漏入语义分析阶段（${loc}）`);
    }
    if (rec.kind === "SpinErrorStmt") {
      const sp = rec.span as SourceSpan | undefined;
      const loc = sp ? `${sp.file}:${sp.startLine}:${sp.startCol}` : "<unknown>";
      throw new Error(`内部错误：未处理的普通函数 @spin error 漏入语义分析阶段（${loc}）`);
    }
    if (rec.kind === "MetaIdentExpr") {
      const sp = rec.span as SourceSpan | undefined;
      const loc = sp ? `${sp.file}:${sp.startLine}:${sp.startCol}` : "<unknown>";
      throw new Error(`内部错误：未替换的编译期元变量 \`$${String(rec.name)}\` 漏入语义分析阶段（${loc}）`);
    }
  });
}

// ---------------------------------------------------------------------------
// 局部绑定收集（覆盖全部 11 类词法绑定形式，含 while-is 与 AnnotatedStmt，防止遮蔽模块级 const）
// ---------------------------------------------------------------------------

function collectPatternBindings(pat: S.Pattern, out: Set<string>): void {
  switch (pat.kind) {
    case "PatternWildcard":
    case "PatternLiteral":
      return;
    case "PatternBinding":
      out.add(pat.name);
      return;
    case "PatternSome":
    case "PatternOk":
    case "PatternErr":
      collectPatternBindings(pat.inner, out);
      return;
    case "PatternTuple":
      for (const item of pat.items) collectPatternBindings(item, out);
      return;
    case "PatternVariant":
      if (pat.tuple !== null) {
        for (const item of pat.tuple) collectPatternBindings(item, out);
      }
      if (pat.record !== null) {
        for (const f of pat.record) {
          if (f.pattern === null) out.add(f.name);
          else collectPatternBindings(f.pattern, out);
        }
      }
      return;
  }
}

/** 从 `if` / `while` / `guard` 条件表达式的 `&&` 链中收集 `x is Pattern` 引入的绑定名 */
function collectCondIsBindings(cond: S.Expr, out: Set<string>): void {
  if (cond.kind === "GroupExpr") {
    collectCondIsBindings(cond.inner, out);
  } else if (cond.kind === "IsTestExpr") {
    collectPatternBindings(cond.pattern, out);
  } else if (cond.kind === "BinaryExpr" && cond.op === "&&") {
    collectCondIsBindings(cond.left, out);
    collectCondIsBindings(cond.right, out);
  }
}

/** 收集语句引入的同块后续绑定（透传解包任意层 AnnotatedStmt 包裹的 val/var/guard） */
function collectStmtBindings(stmt: S.Stmt, out: Set<string>): void {
  let cur: S.Stmt = stmt;
  while (cur.kind === "AnnotatedStmt") {
    cur = cur.stmt;
  }
  if (cur.kind === "ValStmt") {
    collectPatternBindings(cur.pattern, out);
  } else if (cur.kind === "VarStmt") {
    out.add(cur.name);
  } else if (cur.kind === "GuardStmt") {
    collectCondIsBindings(cur.cond, out);
  }
}

// ---------------------------------------------------------------------------
// 字符串字面量解码与辅助判定
// ---------------------------------------------------------------------------

function decodeStringLiteral(raw: string): string {
  return decodeJennyStringLit(raw);
}

function isVoidType(t: S.TypeExpr): boolean {
  return t.kind === "TypeName" && t.path.length === 1 && t.path[0] === "void" && (t.segArgs[0]?.length ?? 0) === 0;
}

function typeNameScalar(t: S.TypeExpr): string | null {
  if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
    return t.path[0] ?? null;
  }
  return null;
}

function hasFinalElseBlock(e: S.SpinExpr): boolean {
  if (e.elseBranch === null) return false;
  if (e.elseBranch.kind === "Block") return true;
  return hasFinalElseBlock(e.elseBranch);
}

function wrapBlockAsMatchExpr(block: S.Block, span: SourceSpan): S.MatchExpr {
  return {
    kind: "MatchExpr",
    scrutinee: { kind: "LiteralExpr", litKind: "bool", value: "true", span },
    arms: [
      {
        kind: "MatchArm",
        pattern: { kind: "PatternWildcard", span },
        guard: null,
        body: block,
        span: block.span,
      },
    ],
    span,
  };
}

// ---------------------------------------------------------------------------
// 裁剪器上下文（仅单次 pruneSpinModule 存活，零模块级可变状态）
// ---------------------------------------------------------------------------

interface PruneCtx {
  readonly target: TargetConfig;
  readonly diags: SemaDiagnostic[];
  readonly consts: Map<string, S.ConstDecl>;
  readonly constCache: Map<string, EvalVal>;
  readonly evaluatingConsts: Set<string>;
  readonly constFns: Map<string, S.FnDecl>;
  readonly inherentConstMethods: Map<string, S.FnDecl>;
  readonly structs: Map<string, S.StructDecl>;
  readonly enums: Map<string, S.EnumDecl>;
  readonly typeAliases: Map<string, S.TypeAliasDecl>;
  readonly runtimeDecls: Set<string>;
  readonly importedNames: Set<string>;
  readonly metaEnv: Map<string, bigint>;
  inGenericSpinBranch: boolean;
}

function registerTopDeclEnv(ctx: PruneCtx, decl: S.TopDecl): void {
  switch (decl.kind) {
    case "ConstDecl":
      ctx.consts.set(decl.name, decl);
      break;
    case "FnDecl":
      if (decl.isConst === true) {
        const prev = ctx.constFns.get(decl.name);
        if (prev === undefined || (prev.body === null && decl.body !== null)) {
          ctx.constFns.set(decl.name, decl);
        }
      } else {
        ctx.runtimeDecls.add(decl.name);
      }
      break;
    case "StructDecl":
      ctx.structs.set(decl.name, decl);
      break;
    case "EnumDecl":
      ctx.enums.set(decl.name, decl);
      break;
    case "TypeAliasDecl":
      ctx.typeAliases.set(decl.name, decl);
      break;
    case "ImplDecl":
      if (decl.forType === null && decl.target.kind === "TypeName" && decl.target.path.length === 1) {
        const host = decl.target.path[0]!;
        for (const m of decl.members) {
          if (m.kind === "FnDecl" && m.isConst === true) {
            const k = `${host}.${m.name}`;
            const prev = ctx.inherentConstMethods.get(k);
            if (prev === undefined || (prev.body === null && m.body !== null)) {
              ctx.inherentConstMethods.set(k, m);
            }
          }
        }
      }
      break;
    case "StaticDecl":
      ctx.runtimeDecls.add(decl.name);
      break;
    case "ImportDecl":
      if (decl.names !== null) {
        for (const n of decl.names) ctx.importedNames.add(n);
      } else if (decl.path.length > 0) {
        ctx.importedNames.add(decl.path[decl.path.length - 1]!);
      }
      break;
    case "ImportCDecl":
      ctx.importedNames.add(decl.alias);
      break;
    default:
      break;
  }
}

function makePruneConstEvalEnv(ctx: PruneCtx): ConstEvalEnv {
  const aliases = new Map<string, CoreTypeAliasDecl>();
  for (const [k, v] of ctx.typeAliases) aliases.set(k, coreNodeOf(v) as CoreTypeAliasDecl);
  return {
    targetPtrBytes: ctx.target.targetPtrBytes,
    typeAliases: aliases,
    initialVisitingConsts: new Set([...ctx.evaluatingConsts].map((n) => `const:${n}`)),
    inConstFnOrBlock: true,
    lookupTopConst: (_dk, bareName) => {
      const d = ctx.consts.get(bareName);
      return d !== undefined ? { cycleKey: `const:${bareName}`, decl: coreNodeOf(d) as CoreConstDecl } : null;
    },
    lookupConstFn: (_dk, bareName) => {
      const d = ctx.constFns.get(bareName);
      return d !== undefined ? { cycleKey: `fn:${bareName}`, decl: coreNodeOf(d) as CoreFnDecl, isConst: d.isConst === true } : null;
    },
    lookupConstMethod: (hostKey, methodName) => {
      const d = ctx.inherentConstMethods.get(`${hostKey}.${methodName}`);
      return d !== undefined ? { cycleKey: `method:${hostKey}.${methodName}`, decl: coreNodeOf(d) as CoreFnDecl, isConst: d.isConst === true, hostKey } : null;
    },
    lookupStruct: (typeKey) => {
      const d = ctx.structs.get(typeKey);
      if (d === undefined) return null;
      const coreS = coreNodeOf(d) as CoreStructDecl;
      const invs = coreS.members.flatMap((m) =>
        m.kind === "InvariantClause" ? [m.expr] : m.kind === "InvariantBlock" ? [...m.exprs] : [],
      );
      return { typeKey, decl: coreS, invariants: invs };
    },
    lookupEnum: (typeKey) => {
      const d = ctx.enums.get(typeKey);
      return d !== undefined ? (coreNodeOf(d) as CoreEnumDecl) : null;
    },
  };
}

function convertConstEvalToSpinVal(ctx: PruneCtx, res: ConstEvalResult, span: SourceSpan): EvalVal {
  if (res.kind === "err") {
    const code = res.errKind === "cycle" ? E0342 : E0355;
    return emitDiag(ctx, code, res.message, "修正编译期常量求值中的非法运算、循环依赖或超限递归。", res.span);
  }
  const v = res.val;
  if (v.kind === "bool") return { kind: "bool", value: v.v };
  if (v.kind === "int") return { kind: "int", value: v.v, ty: v.ty };
  if (v.kind === "str") return { kind: "str", value: v.v };
  return emitDiag(
    ctx,
    E0344,
    `\`@spin if\` 条件仅支持 \`bool\`、整型与字符串常量值，当前求值结果为 \`${v.kind}\`（R19 §2.5）`,
    "请返回 `bool`、整型或 `literal` 字符串以参与 `@spin if` 条件判断。",
    span,
  );
}

function emitDiag(ctx: PruneCtx, code: string, message: string, fixRecipe: string, span: SourceSpan): { readonly kind: "error" } {
  ctx.diags.push({ code, message, fixRecipe, span });
  return { kind: "error" };
}

function rootIdentName(expr: S.Expr): string | null {
  let cur: S.Expr = expr;
  for (;;) {
    if (cur.kind === "GroupExpr") cur = cur.inner;
    else if (cur.kind === "FieldExpr") cur = cur.target;
    else if (cur.kind === "IdentExpr") return cur.name;
    else return null;
  }
}

// ---------------------------------------------------------------------------
// 编译期条件表达式求值器（R19 §2.5、§3.1）
// ---------------------------------------------------------------------------

function evalConstDecl(ctx: PruneCtx, name: string, decl: S.ConstDecl, useSpan: SourceSpan): EvalVal {
  const cached = ctx.constCache.get(name);
  if (cached !== undefined) return cached;
  if (ctx.evaluatingConsts.has(name)) {
    return emitDiag(
      ctx,
      E0342,
      `编译期常量 \`${name}\` 存在循环依赖，无法用于 \`@spin if\` 条件（R19 §2.5）`,
      "打破常量之间的循环引用。",
      useSpan,
    );
  }
  ctx.evaluatingConsts.add(name);
  const emptyLocals: ReadonlySet<string> = new Set();
  let val = evalSpinValue(ctx, decl.value, emptyLocals);
  ctx.evaluatingConsts.delete(name);

  if (val.kind !== "error") {
    const ann = typeNameScalar(decl.type);
    if (ann === "bool") {
      if (val.kind !== "bool") {
        val = emitDiag(ctx, E0345, `常量 \`${name}\` 声明为 \`bool\`，但初值不是布尔常量`, "使常量初值与声明类型匹配。", decl.span);
      }
    } else if (ann === "str" || ann === "literal") {
      if (val.kind !== "str") {
        val = emitDiag(ctx, E0345, `常量 \`${name}\` 声明为 \`${ann}\`，但初值不是字符串常量`, "使常量初值与声明类型匹配。", decl.span);
      }
    } else if (ann !== null && isConstIntType(ann)) {
      if (val.kind !== "int") {
        val = emitDiag(ctx, E0345, `常量 \`${name}\` 声明为 \`${ann}\`，但初值不是整型常量`, "使常量初值与声明类型匹配。", decl.span);
      } else {
        const fitted = fitConstIntVal(val.value, ann, decl.value.span, ctx.target.targetPtrBytes);
        if (fitted.kind === "err") {
          val = emitDiag(
            ctx,
            E0344,
            `常量 \`${name}\` 的初值 ${val.value} 超出 \`${ann}\` 范围`,
            "调整常量初值或更换足够宽的整型类型。",
            decl.value.span,
          );
        } else {
          val = { kind: "int", value: fitted.v, ty: fitted.ty };
        }
      }
    }
  }

  ctx.constCache.set(name, val);
  return val;
}

function evalSpinProp(ctx: PruneCtx, prop: string, span: SourceSpan): EvalVal {
  switch (prop) {
    case "target_os": {
      const v = ctx.target.targetOs;
      if (v.kind === "ok") return { kind: "str", value: v.value, spinProp: "target_os" };
      return emitDiag(
        ctx,
        E0344,
        `当前目标系统 \`${v.raw}\` 不在 \`spin.target_os\` 封闭集合（${[...SPIN_TARGET_OS_SET].join(" | ")}）内（R19 §3.1）`,
        "请通过 `--target-os` 指定封闭集合内的目标系统，或使用受支持的 `--target` 三元组。",
        span,
      );
    }
    case "target_arch": {
      const v = ctx.target.targetArch;
      if (v.kind === "ok") return { kind: "str", value: v.value, spinProp: "target_arch" };
      return emitDiag(
        ctx,
        E0344,
        `当前目标架构 \`${v.raw}\` 不在 \`spin.target_arch\` 封闭集合（${[...SPIN_TARGET_ARCH_SET].join(" | ")}）内（R19 §3.1）`,
        "请通过 `--target-arch` 指定封闭集合内的目标架构，或使用受支持的 `--target` 三元组。",
        span,
      );
    }
    case "target_endian": {
      const v = ctx.target.targetEndian;
      if (v.kind === "ok") return { kind: "str", value: v.value, spinProp: "target_endian" };
      return emitDiag(
        ctx,
        E0344,
        `当前目标字节序 \`${v.raw}\` 不在 \`spin.target_endian\` 封闭集合（${[...SPIN_TARGET_ENDIAN_SET].join(" | ")}）内（R19 §3.1）`,
        "请通过 `--target-endian` 指定 `little` 或 `big`。",
        span,
      );
    }
    case "target_pointer_width":
      return { kind: "int", value: BigInt(ctx.target.targetPointerWidth), ty: "usize" };
    case "profile":
      return { kind: "str", value: ctx.target.profile, spinProp: "profile" };
    case "gc_policy":
      return { kind: "str", value: ctx.target.gcPolicy, spinProp: "gc_policy" };
    case "feature":
      return emitDiag(
        ctx,
        E0109,
        "`spin.feature(...)` 条件特性查询暂未在当前版本开放（R19 §3.1，留待特性表接入）",
        "当前版本请使用 `spin.target_os` / `spin.target_arch` / `spin.target_pointer_width` / `spin.target_endian` / `spin.profile` / `spin.gc_policy` 或本模块 `const` 常量。",
        span,
      );
    default:
      return emitDiag(
        ctx,
        E0344,
        `未知的编译期目标属性 \`spin.${prop}\`（R19 §3.1 仅允许 target_os / target_arch / target_pointer_width / target_endian / profile / gc_policy）`,
        "请检查 `spin.<属性>` 拼写，使用 R19 §3.1 规定的目标属性名。",
        span,
      );
  }
}

function validateSpinEnumLiteral(ctx: PruneCtx, prop: SpinStringProp, otherVal: string, span: SourceSpan): boolean {
  const allowed = SPIN_PROP_SETS[prop];
  if (!allowed.has(otherVal)) {
    emitDiag(
      ctx,
      E0344,
      `\`spin.${prop}\` 的比较取值 "${otherVal}" 不在封闭集合（${[...allowed].map((s) => `"${s}"`).join(" | ")}）内（R19 §3.1）`,
      `请将比较取值改为合法枚举值之一：${[...allowed].map((s) => `"${s}"`).join("、")}。`,
      span,
    );
    return false;
  }
  return true;
}

function mapConstIntErr(ctx: PruneCtx, errKind: string, span: SourceSpan, detailMsg: string): { readonly kind: "error" } {
  return emitDiag(
    ctx,
    E0344,
    `\`@spin if\` 编译期常量求值失败（${errKind}）：${detailMsg}`,
    "检查算术溢出、除零或移位越界。",
    span,
  );
}

function evalSpinValue(
  ctx: PruneCtx,
  expr: S.Expr,
  locals: ReadonlySet<string>,
  allowGenericPred = false,
): EvalVal {
  switch (expr.kind) {
    case "GroupExpr":
      return evalSpinValue(ctx, expr.inner, locals, allowGenericPred);

    case "InterpStringExpr":
      return emitDiag(ctx, E0344, "`@spin if` 条件中不允许使用插值字符串表达式", "移除 `@spin if` 条件中的插值字符串。", expr.span);
    case "MetaIdentExpr": {
      const mv = ctx.metaEnv.get(expr.name);
      if (mv !== undefined) return { kind: "int", value: mv, ty: null };
      return emitDiag(
        ctx,
        E0344,
        `编译期元变量 \`$${expr.name}\` 未在任何外层 \`@spin for\` 中绑定（R19 §5.3）`,
        `请在 \`@spin for $${expr.name} in lo..hi { ... }\` 体内使用 \`$${expr.name}\`。`,
        expr.span,
      );
    }
    case "LiteralExpr": {
      if (expr.litKind === "bool") return { kind: "bool", value: expr.value === "true" };
      if (expr.litKind === "int") {
        const v = intLitValue(expr.value);
        if (v === null) {
          return emitDiag(ctx, E0344, `无法解析整数字面量 \`${expr.value}\``, "使用合法整数字面量。", expr.span);
        }
        return { kind: "int", value: v, ty: null };
      }
      if (expr.litKind === "string") {
        return { kind: "str", value: decodeStringLiteral(expr.value) };
      }
      return emitDiag(
        ctx,
        E0344,
        `\`@spin if\` 条件不支持 \`${expr.litKind}\` 字面量求值（R19 §2.5）`,
        "仅支持 `bool`、整型与字符串字面量及 `spin.*` 属性比较。",
        expr.span,
      );
    }

    case "IdentExpr": {
      // 优先检查词法局部绑定遮蔽（9 类局部绑定一律拒绝，不得穿透到同名模块 const）
      if (locals.has(expr.name)) {
        return emitDiag(
          ctx,
          E0344,
          `\`@spin if\` 条件不能引用运行期局部变量或形参 \`${expr.name}\`（R19 §2.5）`,
          "请改用模块级 `const` 常量或 `spin.*` 平台属性。",
          expr.span,
        );
      }
      const cDecl = ctx.consts.get(expr.name);
      if (cDecl !== undefined) {
        return evalConstDecl(ctx, expr.name, cDecl, expr.span);
      }
      if (ctx.importedNames.has(expr.name)) {
        return emitDiag(
          ctx,
          E0109,
          `跨模块导入常量 \`${expr.name}\` 用于 \`@spin if\` 条件暂未在当前版本开放（R19 §2.5）`,
          "请在本模块声明 `const` 或使用 `spin.*` 目标属性。",
          expr.span,
        );
      }
      if (ctx.runtimeDecls.has(expr.name)) {
        return emitDiag(
          ctx,
          E0344,
          `\`@spin if\` 条件不能引用运行期声明 \`${expr.name}\`（R19 §2.5）`,
          "请改用 `const` 常量声明或 `spin.*` 目标属性。",
          expr.span,
        );
      }
      if (ctx.constFns.has(expr.name)) {
        return emitDiag(
          ctx,
          E0344,
          `\`@spin if\` 条件不能直接引用函数名 \`${expr.name}\` 作值（请调用 \`${expr.name}(...)\`）`,
          "请传入常量实参调用该 `const fn`。",
          expr.span,
        );
      }
      return emitDiag(
        ctx,
        E0347,
        `\`@spin if\` 条件中引用了未声明的标识符 \`${expr.name}\``,
        "检查标识符拼写，或声明对应的模块级 `const` 常量。",
        expr.span,
      );
    }

    case "FieldExpr": {
      if (expr.target.kind === "IdentExpr") {
        const base = expr.target.name;
        if (locals.has(base)) {
          return emitDiag(
            ctx,
            E0344,
            `\`@spin if\` 条件不能访问运行期局部变量 \`${base}.${expr.name}\`（R19 §2.5）`,
            "请勿使用同名局部变量遮蔽 `spin` 或常量名。",
            expr.span,
          );
        }
        if (base === "spin") {
          return evalSpinProp(ctx, expr.name, expr.span);
        }
        const builtinInt = evalBuiltinIntConst(base, expr.name, ctx.target.targetPtrBytes);
        if (builtinInt !== null) {
          return { kind: "int", value: builtinInt.v, ty: builtinInt.ty };
        }
        if (ctx.importedNames.has(base)) {
          return emitDiag(
            ctx,
            E0109,
            `跨模块常量 \`${base}.${expr.name}\` 用于 \`@spin if\` 条件暂未在当前版本开放（R19 §2.5）`,
            "请在本模块声明 `const` 或使用 `spin.*` 目标属性。",
            expr.span,
          );
        }
        if (ctx.runtimeDecls.has(base)) {
          return emitDiag(
            ctx,
            E0344,
            `\`@spin if\` 条件不能访问运行期声明 \`${base}.${expr.name}\``,
            "请改用编译期常量表达式。",
            expr.span,
          );
        }
        return emitDiag(
          ctx,
          E0347,
          `\`@spin if\` 条件中引用了未声明的路径 \`${base}.${expr.name}\``,
          "检查名称拼写，平台属性以 `spin.` 开头。",
          expr.span,
        );
      }
      const root = rootIdentName(expr);
      if (root !== null && ctx.importedNames.has(root) && !locals.has(root)) {
        return emitDiag(
          ctx,
          E0109,
          `跨模块常量路径用于 \`@spin if\` 条件暂未在当前版本开放（R19 §2.5）`,
          "请在本模块声明 `const` 或使用 `spin.*` 目标属性。",
          expr.span,
        );
      }
      return emitDiag(
        ctx,
        E0344,
        "`@spin if` 条件不支持运行期成员访问表达式（R19 §2.5）",
        "请改用 `spin.*` 目标属性或本模块 `const` 常量。",
        expr.span,
      );
    }

    case "IsTestExpr":
      if (allowGenericPred) {
        return { kind: "pred", expr };
      }
      return emitDiag(
        ctx,
        E0344,
        "顶层声明位或编译期常量上下文的 `@spin if` 仅支持第一类静态/平台条件，不支持泛型类型谓词 `T is <Pred>`（R19 §2.1）",
        "请改用 `spin.*` 目标属性或本模块 `const` 常量，或将 `T is <Pred>` 移入泛型函数体。",
        expr.span,
      );

    case "TypeQueryExpr":
      return emitDiag(
        ctx,
        E0109,
        `类型查询 \`${expr.op}<...>()\` 用于 \`@spin if\` 条件暂未在当前版本开放（R19 §2.6，留待 S3-Spin-2）`,
        "检查指针宽度请改用 `spin.target_pointer_width`。",
        expr.span,
      );

    case "ConstBlockExpr": {
      const coreBlock = coreNodeOf(expr.body) as Parameters<typeof evalConstBlock>[0];
      const res = evalConstBlock(coreBlock, makePruneConstEvalEnv(ctx), null);
      return convertConstEvalToSpinVal(ctx, res, expr.span);
    }

    case "CallExpr": {
      if (expr.callee.kind === "FieldExpr" && expr.callee.target.kind === "IdentExpr" && expr.callee.target.name === "spin" && !locals.has("spin")) {
        if (expr.callee.name === "feature") {
          return emitDiag(
            ctx,
            E0109,
            "`spin.feature(...)` 条件特性查询暂未在当前版本开放（R19 §3.1，留待特性表接入）",
            "请改用 `spin.target_os` / `spin.target_arch` / `spin.target_pointer_width` / `spin.target_endian` / `spin.profile` / `spin.gc_policy`。",
            expr.span,
          );
        }
        return emitDiag(
          ctx,
          E0344,
          `\`spin.${expr.callee.name}(...)\` 不是合法的编译期目标查询（R19 §3.1）`,
          "请使用 R19 §3.1 规定的目标属性。",
          expr.span,
        );
      }
      if (expr.callee.kind === "IdentExpr") {
        const fnName = expr.callee.name;
        if (locals.has(fnName)) {
          return emitDiag(
            ctx,
            E0344,
            `\`@spin if\` 条件不能调用局部函数/闭包 \`${fnName}\`（R19 §2.5）`,
            "请改用编译期常量或 `spin.*` 目标属性。",
            expr.span,
          );
        }
        if (ctx.constFns.has(fnName)) {
          const coreCall = lowerExpr(expr);
          const res = evalConstExpr(coreCall, makePruneConstEvalEnv(ctx), null);
          return convertConstEvalToSpinVal(ctx, res, expr.span);
        }
        if (ctx.runtimeDecls.has(fnName)) {
          return emitDiag(
            ctx,
            E0344,
            `\`@spin if\` 条件不能调用非 \`const\` 运行期函数 \`${fnName}\`（R19 §2.5）`,
            "条件表达式必须仅依赖 `spin.*` 属性与本模块 `const` 常量。",
            expr.span,
          );
        }
        if (ctx.importedNames.has(fnName)) {
          return emitDiag(
            ctx,
            E0109,
            `在 \`@spin if\` 条件中调用跨模块函数 \`${fnName}\` 暂未在当前版本开放（R19 §2.5）`,
            "请改用本模块 `const` 常量或 `spin.*` 目标属性。",
            expr.span,
          );
        }
        return emitDiag(
          ctx,
          E0347,
          `\`@spin if\` 条件中调用了未声明的函数 \`${fnName}\``,
          "检查函数名拼写；注意 `@spin if` 条件中不允许调用运行期函数。",
          expr.span,
        );
      }
      const root = rootIdentName(expr.callee);
      if (root !== null && ctx.importedNames.has(root) && !locals.has(root)) {
        return emitDiag(
          ctx,
          E0109,
          "在 `@spin if` 条件中调用跨模块函数暂未在当前版本开放（R19 §2.5）",
          "请改用本模块 `const` 常量或 `spin.*` 目标属性。",
          expr.span,
        );
      }
      return emitDiag(
        ctx,
        E0344,
        "`@spin if` 条件不能包含运行期函数调用（R19 §2.5）",
        "请改用本模块 `const` 常量或 `spin.*` 目标属性。",
        expr.span,
      );
    }

    case "UnaryExpr": {
      const opnd = evalSpinValue(ctx, expr.operand, locals, allowGenericPred && expr.op === "!");
      if (opnd.kind === "error") return opnd;
      if (expr.op === "!") {
        if (opnd.kind === "pred") {
          return {
            kind: "pred",
            expr: opnd.expr === expr.operand ? expr : { kind: "UnaryExpr", op: "!", operand: opnd.expr, span: expr.span },
          };
        }
        if (opnd.kind !== "bool") {
          return emitDiag(ctx, E0345, "逻辑非 `!` 要求 `bool` 操作数", "将操作数改为布尔表达式。", expr.span);
        }
        return { kind: "bool", value: !opnd.value };
      }
      if (expr.op === "-" || expr.op === "~") {
        if (opnd.kind !== "int") {
          return emitDiag(ctx, E0345, `一元算符 \`${expr.op}\` 要求整型操作数`, "将操作数改为整型常量。", expr.span);
        }
        const r = evalConstIntUnary(expr.op, { kind: "int", v: opnd.value, ty: opnd.ty }, null, expr.span, ctx.target.targetPtrBytes);
        if (r.kind === "err") return mapConstIntErr(ctx, r.errKind, r.span, `一元 \`${expr.op}\` 求值越界或非法`);
        return { kind: "int", value: r.v, ty: r.ty };
      }
      return emitDiag(ctx, E0344, `\`@spin if\` 条件不支持一元算符 \`${expr.op}\``, "请使用编译期支持的算符。", expr.span);
    }

    case "BinaryExpr": {
      // 严格逻辑短路（R19 §2.3、P-30 §3.2.2）：仅按左侧常量四条规则短路（false&&X=>false, true||X=>true, true&&X=>X, false||X=>X）；
      // 右侧为 false/true 时（如 pred && false、pred || true）绝不吸收裁剪死分支，保留布尔字面量进双分支全检（核对补充 #5）
      if (expr.op === "&&") {
        const lv = evalSpinValue(ctx, expr.left, locals, allowGenericPred);
        if (lv.kind === "error") return lv;
        if (lv.kind !== "bool" && lv.kind !== "pred") {
          return emitDiag(ctx, E0345, "`&&` 左操作数必须为 `bool` 类型", "将左操作数改为布尔表达式。", expr.left.span);
        }
        if (lv.kind === "bool" && !lv.value) return { kind: "bool", value: false };
        const rv = evalSpinValue(ctx, expr.right, locals, allowGenericPred);
        if (rv.kind === "error") return rv;
        if (rv.kind !== "bool" && rv.kind !== "pred") {
          return emitDiag(ctx, E0345, "`&&` 右操作数必须为 `bool` 类型", "将右操作数改为布尔表达式。", expr.right.span);
        }
        if (lv.kind === "bool") {
          // lv.value === true：true && X => X
          return rv;
        }
        // lv.kind === "pred"
        if (rv.kind === "bool") {
          // pred && true => pred（不改变保留分支集合）；pred && false 保留布尔字面量、不吸收裁剪
          if (rv.value) return lv;
          if (lv.expr === expr.left && expr.right.kind === "LiteralExpr" && expr.right.litKind === "bool" && expr.right.value === "false") {
            return { kind: "pred", expr };
          }
          return {
            kind: "pred",
            expr: {
              kind: "BinaryExpr",
              op: "&&",
              left: lv.expr,
              right: { kind: "LiteralExpr", litKind: "bool", value: "false", span: expr.right.span },
              span: expr.span,
            },
          };
        }
        return {
          kind: "pred",
          expr:
            lv.expr === expr.left && rv.expr === expr.right
              ? expr
              : { kind: "BinaryExpr", op: "&&", left: lv.expr, right: rv.expr, span: expr.span },
        };
      }
      if (expr.op === "||") {
        const lv = evalSpinValue(ctx, expr.left, locals, allowGenericPred);
        if (lv.kind === "error") return lv;
        if (lv.kind !== "bool" && lv.kind !== "pred") {
          return emitDiag(ctx, E0345, "`||` 左操作数必须为 `bool` 类型", "将左操作数改为布尔表达式。", expr.left.span);
        }
        if (lv.kind === "bool" && lv.value) return { kind: "bool", value: true };
        const rv = evalSpinValue(ctx, expr.right, locals, allowGenericPred);
        if (rv.kind === "error") return rv;
        if (rv.kind !== "bool" && rv.kind !== "pred") {
          return emitDiag(ctx, E0345, "`||` 右操作数必须为 `bool` 类型", "将右操作数改为布尔表达式。", expr.right.span);
        }
        if (lv.kind === "bool") {
          // lv.value === false：false || X => X
          return rv;
        }
        // lv.kind === "pred"
        if (rv.kind === "bool") {
          // pred || false => pred；pred || true 保留布尔字面量、不吸收裁剪
          if (!rv.value) return lv;
          if (lv.expr === expr.left && expr.right.kind === "LiteralExpr" && expr.right.litKind === "bool" && expr.right.value === "true") {
            return { kind: "pred", expr };
          }
          return {
            kind: "pred",
            expr: {
              kind: "BinaryExpr",
              op: "||",
              left: lv.expr,
              right: { kind: "LiteralExpr", litKind: "bool", value: "true", span: expr.right.span },
              span: expr.span,
            },
          };
        }
        return {
          kind: "pred",
          expr:
            lv.expr === expr.left && rv.expr === expr.right
              ? expr
              : { kind: "BinaryExpr", op: "||", left: lv.expr, right: rv.expr, span: expr.span },
        };
      }

      const lv = evalSpinValue(ctx, expr.left, locals, allowGenericPred);
      if (lv.kind === "error") return lv;
      const rv = evalSpinValue(ctx, expr.right, locals, allowGenericPred);
      if (rv.kind === "error") return rv;
      if (lv.kind === "pred" || rv.kind === "pred") {
        return emitDiag(
          ctx,
          E0344,
          `泛型类型谓词 \`T is <Pred>\` 仅支持 \`!\`、\`&&\`、\`||\` 逻辑组合，不支持算符 \`${expr.op}\`（R19 §2.3）`,
          "请改用 `!`、`&&`、`||` 组合类型谓词。",
          expr.span,
        );
      }

      if (expr.op === "==" || expr.op === "!=") {
        if (lv.kind !== rv.kind) {
          return emitDiag(ctx, E0345, `\`${expr.op}\` 两侧类型不匹配（\`${lv.kind}\` 与 \`${rv.kind}\`）`, "确保比较两侧类型一致。", expr.span);
        }
        if (lv.kind === "str" && rv.kind === "str") {
          if (lv.spinProp !== undefined && rv.spinProp === undefined) {
            if (!validateSpinEnumLiteral(ctx, lv.spinProp, rv.value, expr.right.span)) return { kind: "error" };
          } else if (rv.spinProp !== undefined && lv.spinProp === undefined) {
            if (!validateSpinEnumLiteral(ctx, rv.spinProp, lv.value, expr.left.span)) return { kind: "error" };
          }
          const eq = lv.value === rv.value;
          return { kind: "bool", value: expr.op === "==" ? eq : !eq };
        }
        if (lv.kind === "int" && rv.kind === "int") {
          const eq = lv.value === rv.value;
          return { kind: "bool", value: expr.op === "==" ? eq : !eq };
        }
        if (lv.kind === "bool" && rv.kind === "bool") {
          const eq = lv.value === rv.value;
          return { kind: "bool", value: expr.op === "==" ? eq : !eq };
        }
        return { kind: "error" };
      }

      if (expr.op === "<" || expr.op === "<=" || expr.op === ">" || expr.op === ">=") {
        if (lv.kind !== "int" || rv.kind !== "int") {
          return emitDiag(ctx, E0345, `顺序比较 \`${expr.op}\` 要求两侧均为整型常量`, "将比较两侧改为整型常量。", expr.span);
        }
        const cmp =
          expr.op === "<"
            ? lv.value < rv.value
            : expr.op === "<="
              ? lv.value <= rv.value
              : expr.op === ">"
                ? lv.value > rv.value
                : lv.value >= rv.value;
        return { kind: "bool", value: cmp };
      }

      if (
        expr.op === "+" ||
        expr.op === "-" ||
        expr.op === "*" ||
        expr.op === "/" ||
        expr.op === "%" ||
        expr.op === "&" ||
        expr.op === "|" ||
        expr.op === "^" ||
        expr.op === "<<" ||
        expr.op === ">>"
      ) {
        if (lv.kind !== "int" || rv.kind !== "int") {
          return emitDiag(ctx, E0345, `算符 \`${expr.op}\` 要求两侧均为整型常量`, "将操作数改为整型常量。", expr.span);
        }
        const r = evalConstIntBinary(
          expr.op,
          { kind: "int", v: lv.value, ty: lv.ty },
          { kind: "int", v: rv.value, ty: rv.ty },
          null,
          expr.span,
          ctx.target.targetPtrBytes,
        );
        if (r.kind === "err") return mapConstIntErr(ctx, r.errKind, r.span, `二元 \`${expr.op}\` 求值失败`);
        return { kind: "int", value: r.v, ty: r.ty };
      }

      return emitDiag(ctx, E0344, `\`@spin if\` 条件不支持算符 \`${expr.op}\`（R19 §2.5）`, "仅支持布尔逻辑、比较与整型编译期运算。", expr.span);
    }

    case "CastExpr": {
      if (expr.checked) {
        return emitDiag(ctx, E0344, "`@spin if` 条件不支持可失败转换 `.try_as<T>()`", "请使用整型常量或 `.as<Int>()`。", expr.span);
      }
      const inner = evalSpinValue(ctx, expr.target, locals);
      if (inner.kind === "error") return inner;
      const toScalar = typeNameScalar(expr.toType);
      if (inner.kind === "int" && toScalar !== null && isConstIntType(toScalar)) {
        const r = evalConstIntCast(inner.value, toScalar, ctx.target.targetPtrBytes);
        return { kind: "int", value: r.v, ty: r.ty };
      }
      return emitDiag(ctx, E0344, "`@spin if` 条件仅支持编译期整型转换", "请使用整型标量目标类型。", expr.span);
    }

    case "SpinExpr": {
      if (expr.form !== "if") {
        return emitDiag(ctx, E0344, "`@spin for` 仅允许作为语句使用，不能用于 `@spin if` 条件表达式", "将 `@spin for` 移至语句位置。", expr.span);
      }
      if (!hasFinalElseBlock(expr)) {
        return emitDiag(
          ctx,
          E0345,
          "值位置的 `@spin if` 必须包含最终 `else { ... }` 分支（R19 §2.4）",
          "为值位置的 `@spin if` 补充 `else { ... }` 分支。",
          expr.span,
        );
      }
      const chosen = selectSpinExprBranch(ctx, expr, locals);
      if (chosen === "error") return { kind: "error" };
      if (chosen === null || chosen.stmts.length > 0 || chosen.tail === null) {
        return emitDiag(
          ctx,
          E0344,
          "常量上下文中的 `@spin if` 选中分支必须为单一常量尾表达式",
          "使分支仅包含单个编译期常量表达式。",
          expr.span,
        );
      }
      return evalSpinValue(ctx, chosen.tail, locals);
    }

    case "ErrorExpr":
      return { kind: "error" };

    default:
      return emitDiag(
        ctx,
        E0344,
        "`@spin if` 条件必须是第一类编译期常量表达式（仅允许 `spin.*`、本模块 `const`、字面量与布尔/整型运算，R19 §2.5）",
        "将条件改写为基于 `spin.*` 或本模块 `const` 的编译期布尔表达式。",
        expr.span,
      );
  }
}

function evalSpinCondition(ctx: PruneCtx, cond: S.Expr, locals: ReadonlySet<string>): boolean | "error" {
  const val = evalSpinValue(ctx, cond, locals, false);
  if (val.kind === "error") return "error";
  if (val.kind !== "bool") {
    emitDiag(
      ctx,
      E0345,
      `\`@spin if\` 条件表达式必须为 \`bool\` 类型，实得 \`${val.kind}\`（R19 §2.5）`,
      "请提供返回 `bool` 的编译期条件表达式（如 `spin.target_pointer_width == 64`）。",
      cond.span,
    );
    return "error";
  }
  return val.value;
}

type PartialCondResult =
  | { readonly kind: "bool"; readonly value: boolean }
  | { readonly kind: "pred"; readonly expr: S.Expr }
  | { readonly kind: "error" };

function evalSpinExprCondition(
  ctx: PruneCtx,
  cond: S.Expr,
  locals: ReadonlySet<string>,
  allowGenericPred: boolean,
): PartialCondResult {
  const val = evalSpinValue(ctx, cond, locals, allowGenericPred);
  if (val.kind === "error") return { kind: "error" };
  if (val.kind === "bool") return { kind: "bool", value: val.value };
  if (val.kind === "pred") return { kind: "pred", expr: val.expr };
  emitDiag(
    ctx,
    E0345,
    `\`@spin if\` 条件表达式必须为 \`bool\` 类型，实得 \`${val.kind}\`（R19 §2.3）`,
    "请提供返回 `bool` 的编译期条件表达式或泛型谓词表达式（如 `T is TrivialCopy`）。",
    cond.span,
  );
  return { kind: "error" };
}

// ---------------------------------------------------------------------------
// 顶层声明位 TopSpinIf 裁剪
// ---------------------------------------------------------------------------

function selectTopSpinBranch(ctx: PruneCtx, decl: S.SpinIfDecl): readonly S.TopDecl[] | null | "error" {
  const emptyLocals: ReadonlySet<string> = new Set();
  const condVal = evalSpinCondition(ctx, decl.cond, emptyLocals);
  if (condVal === "error") return "error";
  if (condVal) return decl.thenItems;
  if (decl.elseBranch === null) return null;
  if (Array.isArray(decl.elseBranch)) return decl.elseBranch;
  return selectTopSpinBranch(ctx, decl.elseBranch as S.SpinIfDecl);
}

function flattenTopItems(ctx: PruneCtx, items: readonly S.TopDecl[]): S.TopDecl[] {
  const out: S.TopDecl[] = [];
  for (const item of items) {
    if (item.kind === "SpinIfDecl") {
      const chosen = selectTopSpinBranch(ctx, item);
      if (chosen === "error" || chosen === null) continue;
      // 先增量登记本分支内无条件顶层声明，再递归展开嵌套 TopSpinIf
      for (const sub of chosen) {
        if (sub.kind !== "SpinIfDecl") registerTopDeclEnv(ctx, sub);
      }
      const nested = flattenTopItems(ctx, chosen);
      out.push(...nested);
    } else {
      out.push(item);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 表达式位 / 语句位 SpinIfExpr 裁剪与全 AST 遍历
// ---------------------------------------------------------------------------

function selectSpinExprBranch(ctx: PruneCtx, expr: S.SpinExpr, locals: ReadonlySet<string>): S.Block | null | "error" {
  const condVal = evalSpinCondition(ctx, expr.cond!, locals);
  if (condVal === "error") return "error";
  if (condVal) return expr.then;
  if (expr.elseBranch === null) return null;
  if (expr.elseBranch.kind === "Block") return expr.elseBranch;
  return selectSpinExprBranch(ctx, expr.elseBranch, locals);
}

type PrunedSpinBranch =
  | { readonly kind: "block"; readonly block: S.Block }
  | { readonly kind: "spin"; readonly expr: S.SpinExpr }
  | { readonly kind: "empty" }
  | { readonly kind: "error" };

function partialEvalSpinIfChain(
  ctx: PruneCtx,
  expr: S.SpinExpr,
  locals: ReadonlySet<string>,
  inValuePos: boolean,
  allowGenericPred: boolean,
): PrunedSpinBranch {
  const condRes = evalSpinExprCondition(ctx, expr.cond!, locals, allowGenericPred);
  if (condRes.kind === "error") return { kind: "error" };
  if (condRes.kind === "bool") {
    if (condRes.value) {
      return { kind: "block", block: pruneBlock(ctx, expr.then, locals, inValuePos, allowGenericPred) };
    }
    if (expr.elseBranch === null) return { kind: "empty" };
    if (expr.elseBranch.kind === "Block") {
      return { kind: "block", block: pruneBlock(ctx, expr.elseBranch, locals, inValuePos, allowGenericPred) };
    }
    return partialEvalSpinIfChain(ctx, expr.elseBranch, locals, inValuePos, allowGenericPred);
  }
  // condRes.kind === "pred"：保留该 SpinExpr，递归裁剪两分支内部第一类静态 @spin if 与嵌套 else @spin if 链
  const prevGenBranch = ctx.inGenericSpinBranch;
  ctx.inGenericSpinBranch = true;
  let prunedThen: S.Block;
  let prunedElse: S.Block | S.SpinExpr | null = null;
  try {
    prunedThen = pruneBlock(ctx, expr.then, locals, inValuePos, allowGenericPred);
    if (expr.elseBranch !== null) {
      if (expr.elseBranch.kind === "Block") {
        prunedElse = pruneBlock(ctx, expr.elseBranch, locals, inValuePos, allowGenericPred);
      } else {
        const sub = partialEvalSpinIfChain(ctx, expr.elseBranch, locals, inValuePos, allowGenericPred);
        if (sub.kind === "error") return { kind: "error" };
        if (sub.kind === "block") prunedElse = sub.block;
        else if (sub.kind === "spin") prunedElse = sub.expr;
        else prunedElse = null;
      }
    }
  } finally {
    ctx.inGenericSpinBranch = prevGenBranch;
  }
  if (condRes.expr === expr.cond && prunedThen === expr.then && prunedElse === expr.elseBranch) {
    return { kind: "spin", expr };
  }
  return {
    kind: "spin",
    expr: {
      ...expr,
      cond: condRes.expr,
      then: prunedThen,
      elseBranch: prunedElse,
    },
  };
}

function pruneSpinIfExpr(
  ctx: PruneCtx,
  expr: S.SpinExpr,
  locals: ReadonlySet<string>,
  inValuePos: boolean,
  allowGenericPred: boolean,
): S.Expr | null {
  if (inValuePos && !hasFinalElseBlock(expr)) {
    emitDiag(
      ctx,
      E0345,
      "值位置的 `@spin if` 必须包含最终 `else { ... }` 分支（R19 §2.1）",
      "为值位置的 `@spin if` 补充 `else { ... }` 分支；若无需返回值请将其置于语句位置。",
      expr.span,
    );
    return { kind: "ErrorExpr", span: expr.span };
  }

  const res = partialEvalSpinIfChain(ctx, expr, locals, inValuePos, allowGenericPred);
  if (res.kind === "error") {
    return inValuePos ? { kind: "ErrorExpr", span: expr.span } : null;
  }
  if (res.kind === "empty") {
    return null;
  }
  if (res.kind === "spin") {
    return res.expr;
  }

  const prunedBlock = res.block;
  if (inValuePos) {
    // 单尾表达式直接解包，确保 const 初值 / [N]T 数组长度 / 常量泛型实参无需经过 MatchExpr
    if (prunedBlock.stmts.length === 0 && prunedBlock.tail !== null) {
      return prunedBlock.tail;
    }
    return wrapBlockAsMatchExpr(prunedBlock, expr.span);
  }
  // 语句位空块直接删除，避免无意义的空 match；非空块将尾表达式贬为 ExprStmt，确保 MatchExpr 类型恒为 void（或发散 never）
  if (prunedBlock.stmts.length === 0 && prunedBlock.tail === null) {
    return null;
  }
  const stmtBlock: S.Block =
    prunedBlock.tail !== null
      ? {
          ...prunedBlock,
          stmts: [...prunedBlock.stmts, { kind: "ExprStmt", expr: prunedBlock.tail, span: prunedBlock.tail.span }],
          tail: null,
        }
      : prunedBlock;
  return wrapBlockAsMatchExpr(stmtBlock, expr.span);
}

/** 检查 `@spin for` 体内是否存在作用于或跨越展开边界的 `break` / `continue`（R19 §5.3，供 spin_prune / decl_check / spin_weaver 共用） */
export function findIllegalBreakContinueInSpinFor(block: S.Block | { readonly stmts: readonly unknown[]; readonly tail: unknown }): SourceSpan[] {
  const hits: SourceSpan[] = [];
  const walk = (node: unknown, loopDepth: number, innerLabels: ReadonlySet<string>): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, loopDepth, innerLabels);
      return;
    }
    const rec = node as Record<string, unknown>;
    const kind = typeof rec.kind === "string" ? rec.kind : "";
    if (kind === "ClosureExpr") return;
    if (kind === "BreakStmt" || kind === "ContinueStmt") {
      const lbl = rec.label as string | null;
      if ((lbl === null && loopDepth === 0) || (lbl !== null && !innerLabels.has(lbl))) {
        hits.push(rec.span as SourceSpan);
      }
      return;
    }
    if (kind === "DivergeExpr" && (rec.form === "break" || rec.form === "continue")) {
      const lbl = rec.label as string | null;
      if ((lbl === null && loopDepth === 0) || (lbl !== null && !innerLabels.has(lbl))) {
        hits.push(rec.span as SourceSpan);
      }
      return;
    }
    if (kind === "ForStmt" || kind === "WhileStmt") {
      if (rec.iter !== undefined) walk(rec.iter, loopDepth, innerLabels);
      if (rec.cond !== undefined) walk(rec.cond, loopDepth, innerLabels);
      const nextLabels = new Set(innerLabels);
      if (typeof rec.label === "string") nextLabels.add(rec.label);
      walk(rec.body, loopDepth + 1, nextLabels);
      return;
    }
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(val, loopDepth, innerLabels);
    }
  };
  walk(block, 0, new Set());
  return hits;
}

function bigintToSurfaceExpr(v: bigint, span: SourceSpan): S.Expr {
  if (v < 0n) {
    return {
      kind: "UnaryExpr",
      op: "-",
      operand: { kind: "LiteralExpr", litKind: "int", value: (-v).toString(), span },
      span,
    };
  }
  return { kind: "LiteralExpr", litKind: "int", value: v.toString(), span };
}

function unwrapGroup(e: S.Expr): S.Expr {
  let cur = e;
  while (cur.kind === "GroupExpr") cur = cur.inner;
  return cur;
}

function deepCloneSurfaceAst<T>(node: T): T {
  if (node === null || node === undefined || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map((x) => deepCloneSurfaceAst(x)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    out[k] = k === "span" ? v : deepCloneSurfaceAst(v);
  }
  return out as T;
}

/** 普通函数内常量区间 `@spin for $k in lo..hi` / `lo..=hi` 编译期展开（用户决策 Q1=A，R19 §5.3） */
function unrollSpinFor(
  ctx: PruneCtx,
  expr: S.SpinExpr,
  locals: ReadonlySet<string>,
  allowGenericPred: boolean,
): S.Stmt[] {
  const forVar = expr.forVar;
  if (forVar === undefined || expr.forIter === undefined) return [];
  // 1. 禁止 break/continue 跨越 @spin for 展开边界（E0355）
  for (const badSpan of findIllegalBreakContinueInSpinFor(expr.then)) {
    emitDiag(
      ctx,
      E0355,
      "`break` / `continue` 不能作用于或跨越 `@spin for` 展开边界（R19 §5.3）",
      "移除该跳转语句，或改用运行期 `for` 循环。",
      badSpan,
    );
  }
  // 2. 禁止嵌套 @spin for 同名遮蔽 $k（E0316）
  if (ctx.metaEnv.has(forVar)) {
    emitDiag(
      ctx,
      E0316,
      `编译期元变量 \`$${forVar}\` 与外层 \`@spin for\` 同名（R19 §5.3）`,
      `请为内层 \`@spin for\` 更换不同的元变量名（例如 \`$${forVar}2\`）。`,
      expr.span,
    );
    return [];
  }
  // 3. 解析常量整型区间 lo..hi / lo..=hi
  const iterExpr = unwrapGroup(expr.forIter);
  if (iterExpr.kind !== "BinaryExpr" || (iterExpr.op !== ".." && iterExpr.op !== "..=")) {
    emitDiag(
      ctx,
      E0344,
      "`@spin for` 迭代源必须是编译期常量整型区间 `lo..hi` 或 `lo..=hi`（R19 §5.3）",
      "请使用形如 `0..4` 或 `0..=3` 的常量整数区间。",
      expr.forIter.span,
    );
    return [];
  }
  const loVal = evalSpinValue(ctx, iterExpr.left, locals, false);
  const hiVal = evalSpinValue(ctx, iterExpr.right, locals, false);
  if (loVal.kind === "error" || hiVal.kind === "error") return [];
  if (loVal.kind !== "int" || hiVal.kind !== "int") {
    emitDiag(
      ctx,
      E0345,
      "`@spin for` 区间端点必须是编译期整数常量（R19 §5.3）",
      "将区间上下界改为整数常量表达式。",
      iterExpr.span,
    );
    return [];
  }
  const inclusive = iterExpr.op === "..=";
  const count = inclusive
    ? hiVal.value >= loVal.value ? hiVal.value - loVal.value + 1n : 0n
    : hiVal.value > loVal.value ? hiVal.value - loVal.value : 0n;
  if (count > BigInt(MAX_SPIN_UNROLL)) {
    emitDiag(
      ctx,
      E0355,
      `\`@spin for\` 展开次数 ${count.toString()} 超过硬上限 ${MAX_SPIN_UNROLL}（R19 §5.3）`,
      `请缩小展开区间至 ≤ ${MAX_SPIN_UNROLL} 次，或改用运行期 \`for\` 循环。`,
      expr.span,
    );
    return [];
  }
  // 4. 逐次迭代独立块作用域展开（每轮独立 LIFO 作用域，不跨轮泄漏绑定）
  const out: S.Stmt[] = [];
  for (let i = 0n; i < count; i += 1n) {
    const val = loVal.value + i;
    ctx.metaEnv.set(forVar, val);
    let iterBlock: S.Block;
    try {
      // 每轮深拷贝 Surface AST，确保各展开块拥有独立 AST 节点身份（防 C99 GC_EXPR_DUPLICATE_EMIT 与表注解串用）
      iterBlock = pruneBlock(ctx, deepCloneSurfaceAst(expr.then), locals, false, allowGenericPred);
    } finally {
      ctx.metaEnv.delete(forVar);
    }
    if (iterBlock.stmts.length === 0 && iterBlock.tail === null) continue;
    const stmtBlock: S.Block =
      iterBlock.tail !== null
        ? {
            ...iterBlock,
            stmts: [...iterBlock.stmts, { kind: "ExprStmt", expr: iterBlock.tail, span: iterBlock.tail.span }],
            tail: null,
          }
        : iterBlock;
    out.push({
      kind: "ExprStmt",
      expr: wrapBlockAsMatchExpr(stmtBlock, expr.span),
      span: expr.span,
    });
  }
  return out;
}

function pruneBlock(
  ctx: PruneCtx,
  block: S.Block,
  outerLocals: ReadonlySet<string>,
  tailInValuePos: boolean,
  allowGenericPred: boolean,
): S.Block {
  const curLocals = new Set(outerLocals);
  const newStmts: S.Stmt[] = [];
  let changed = false;

  for (const stmt of block.stmts) {
    // 非尾语句永远处于语句位（step0_notes #1：即使外层块处于值位置，非尾 ExprStmt 也不是值位置）
    if (stmt.kind === "ExprStmt" && stmt.expr.kind === "SpinExpr" && stmt.expr.form === "if") {
      const rep = pruneSpinIfExpr(ctx, stmt.expr, curLocals, false, allowGenericPred);
      if (rep === stmt.expr) {
        newStmts.push(stmt);
      } else {
        changed = true;
        if (rep !== null) {
          newStmts.push({ kind: "ExprStmt", expr: rep, span: stmt.span });
        }
      }
      continue;
    }
    if (stmt.kind === "ExprStmt" && stmt.expr.kind === "SpinExpr" && stmt.expr.form === "for") {
      changed = true;
      const expanded = unrollSpinFor(ctx, stmt.expr, curLocals, allowGenericPred);
      newStmts.push(...expanded);
      continue;
    }
    const nextStmt = pruneStmt(ctx, stmt, curLocals, allowGenericPred);
    if (nextStmt !== stmt) changed = true;
    if (nextStmt !== null) newStmts.push(nextStmt);

    // 将语句引入的局部绑定加入本块后续语句及尾值的作用域（含 AnnotatedStmt 包装的 val/var/guard）
    collectStmtBindings(stmt, curLocals);
  }

  let newTail: S.Expr | null = block.tail;
  if (block.tail !== null) {
    if (!tailInValuePos && block.tail.kind === "SpinExpr" && block.tail.form === "for") {
      changed = true;
      const expanded = unrollSpinFor(ctx, block.tail, curLocals, allowGenericPred);
      newStmts.push(...expanded);
      newTail = null;
    } else {
      const prunedTail = pruneExpr(ctx, block.tail, curLocals, tailInValuePos, allowGenericPred);
      if (prunedTail !== block.tail) changed = true;
      newTail = prunedTail;
    }
  }

  return changed ? { ...block, stmts: newStmts, tail: newTail } : block;
}

function pruneStmt(ctx: PruneCtx, stmt: S.Stmt, locals: ReadonlySet<string>, allowGenericPred: boolean): S.Stmt | null {
  switch (stmt.kind) {
    case "ValStmt": {
      const typeAnn = stmt.typeAnn !== null ? (pruneGeneric(ctx, stmt.typeAnn, locals, false) as S.TypeExpr) : null;
      const value = pruneValueExpr(ctx, stmt.value, locals, allowGenericPred);
      return typeAnn === stmt.typeAnn && value === stmt.value ? stmt : { ...stmt, typeAnn, value };
    }
    case "VarStmt": {
      const typeAnn = stmt.typeAnn !== null ? (pruneGeneric(ctx, stmt.typeAnn, locals, false) as S.TypeExpr) : null;
      const value = pruneValueExpr(ctx, stmt.value, locals, allowGenericPred);
      return typeAnn === stmt.typeAnn && value === stmt.value ? stmt : { ...stmt, typeAnn, value };
    }
    case "AssignStmt": {
      const target = pruneGeneric(ctx, stmt.target, locals, allowGenericPred) as S.LValue;
      const value = pruneValueExpr(ctx, stmt.value, locals, allowGenericPred);
      return target === stmt.target && value === stmt.value ? stmt : { ...stmt, target, value };
    }
    case "GuardStmt": {
      const cond = pruneValueExpr(ctx, stmt.cond, locals, allowGenericPred);
      const elseBlock = pruneBlock(ctx, stmt.elseBlock, locals, false, allowGenericPred);
      return cond === stmt.cond && elseBlock === stmt.elseBlock ? stmt : { ...stmt, cond, elseBlock };
    }
    case "ForStmt": {
      const iter = pruneValueExpr(ctx, stmt.iter, locals, allowGenericPred);
      const itemType = stmt.itemType !== null ? (pruneGeneric(ctx, stmt.itemType, locals, false) as S.TypeExpr) : null;
      const secondType = stmt.secondType !== null ? (pruneGeneric(ctx, stmt.secondType, locals, false) as S.TypeExpr) : null;
      const bodyLocals = new Set(locals);
      if (stmt.item !== null) bodyLocals.add(stmt.item);
      if (stmt.second !== null) bodyLocals.add(stmt.second);
      if (stmt.itemPattern !== null) collectPatternBindings(stmt.itemPattern, bodyLocals);
      let specChanged = false;
      const invariants = stmt.invariants?.map((e) => {
        const next = pruneValueExpr(ctx, e, bodyLocals, allowGenericPred);
        if (next !== e) specChanged = true;
        return next;
      });
      const decreases = stmt.decreases?.map((e) => {
        const next = pruneValueExpr(ctx, e, bodyLocals, allowGenericPred);
        if (next !== e) specChanged = true;
        return next;
      });
      const body = pruneBlock(ctx, stmt.body, bodyLocals, false, allowGenericPred);
      return iter === stmt.iter && itemType === stmt.itemType && secondType === stmt.secondType && body === stmt.body && !specChanged
        ? stmt
        : {
            ...stmt,
            iter,
            itemType,
            secondType,
            ...(invariants !== undefined ? { invariants } : {}),
            ...(decreases !== undefined ? { decreases } : {}),
            body,
          };
    }
    case "WhileStmt": {
      const cond = pruneValueExpr(ctx, stmt.cond, locals, allowGenericPred);
      const bodyLocals = new Set(locals);
      collectCondIsBindings(stmt.cond, bodyLocals);
      let specChanged = false;
      const invariants = stmt.invariants?.map((e) => {
        const next = pruneValueExpr(ctx, e, bodyLocals, allowGenericPred);
        if (next !== e) specChanged = true;
        return next;
      });
      const decreases = stmt.decreases?.map((e) => {
        const next = pruneValueExpr(ctx, e, bodyLocals, allowGenericPred);
        if (next !== e) specChanged = true;
        return next;
      });
      const body = pruneBlock(ctx, stmt.body, bodyLocals, false, allowGenericPred);
      return cond === stmt.cond && body === stmt.body && !specChanged
        ? stmt
        : {
            ...stmt,
            cond,
            ...(invariants !== undefined ? { invariants } : {}),
            ...(decreases !== undefined ? { decreases } : {}),
            body,
          };
    }
    case "ReturnStmt": {
      const value = stmt.value !== null ? pruneValueExpr(ctx, stmt.value, locals, allowGenericPred) : null;
      return value === stmt.value ? stmt : { ...stmt, value };
    }
    case "RaiseStmt": {
      const value = stmt.value !== null ? pruneValueExpr(ctx, stmt.value, locals, allowGenericPred) : stmt.value;
      return value === stmt.value ? stmt : { ...stmt, value };
    }
    case "YieldStmt": {
      const value = pruneValueExpr(ctx, stmt.value, locals, allowGenericPred);
      return value === stmt.value ? stmt : { ...stmt, value };
    }
    case "BreakStmt":
    case "ContinueStmt":
      return stmt;
    case "MaskStmt":
    case "UncheckStmt":
    case "RcheckStmt": {
      const body = pruneBlock(ctx, stmt.body, locals, false, allowGenericPred);
      return body === stmt.body ? stmt : { ...stmt, body };
    }
    case "DropStmt": {
      const target = pruneValueExpr(ctx, stmt.target, locals, allowGenericPred);
      return target === stmt.target ? stmt : { ...stmt, target };
    }
    case "SpinErrorStmt": {
      const msg = decodeStringLiteral(stmt.message);
      if (ctx.inGenericSpinBranch) {
        emitDiag(
          ctx,
          E0356,
          `普通泛型函数的 \`@spin if T is ...\` 分支不允许放置 \`@spin error\`（定义处拒绝）：${msg}`,
          "若需按具体类型实参条件拒绝实例化，请改用 `@spin fn` 模板并在其中使用 `@spin error(\"...\")`（R19 §5.4 / P-30 F.6 #5）。",
          stmt.span,
        );
      } else {
        emitDiag(
          ctx,
          E0356,
          `编译期 \`@spin error\`：${msg}`,
          "检查触发该 `@spin error` 的编译期条件、常量或目标配置（R19 §5.4）。",
          stmt.span,
        );
      }
      return { kind: "ExprStmt", expr: { kind: "ErrorExpr", span: stmt.span }, span: stmt.span };
    }
    case "AnnotatedStmt": {
      const inner = pruneStmt(ctx, stmt.stmt, locals, allowGenericPred);
      if (inner === null) return null;
      return inner === stmt.stmt ? stmt : { ...stmt, stmt: inner };
    }
    case "ExprStmt": {
      const expr = pruneExpr(ctx, stmt.expr, locals, false, allowGenericPred);
      if (expr === null) return null;
      return expr === stmt.expr ? stmt : { ...stmt, expr };
    }
  }
}

function pruneValueExpr(ctx: PruneCtx, expr: S.Expr, locals: ReadonlySet<string>, allowGenericPred: boolean): S.Expr {
  const res = pruneExpr(ctx, expr, locals, true, allowGenericPred);
  return res ?? { kind: "ErrorExpr", span: expr.span };
}

function pruneExpr(
  ctx: PruneCtx,
  expr: S.Expr,
  locals: ReadonlySet<string>,
  inValuePos: boolean,
  allowGenericPred: boolean,
): S.Expr | null {
  switch (expr.kind) {
    case "SpinExpr": {
      if (expr.form === "if") {
        return pruneSpinIfExpr(ctx, expr, locals, inValuePos, allowGenericPred);
      }
      // `@spin for` 出现在值位置（如 `val x = @spin for ...`）：报错 E0345（R19 §5.3）
      if (inValuePos) {
        emitDiag(
          ctx,
          E0345,
          "`@spin for` 只能出现在语句位置，不能作为表达式值（R19 §5.3）",
          "将 `@spin for` 改为独立语句，不要将其赋值给变量或用作表达式操作数。",
          expr.span,
        );
        return { kind: "ErrorExpr", span: expr.span };
      }
      const expanded = unrollSpinFor(ctx, expr, locals, allowGenericPred);
      if (expanded.length === 0) return null;
      return wrapBlockAsMatchExpr({ kind: "Block", stmts: expanded, tail: null, span: expr.span }, expr.span);
    }

    case "MetaIdentExpr": {
      const mv = ctx.metaEnv.get(expr.name);
      if (mv !== undefined) return bigintToSurfaceExpr(mv, expr.span);
      emitDiag(
        ctx,
        E0344,
        `编译期元变量 \`$${expr.name}\` 未在任何外层 \`@spin for\` 中绑定（R19 §5.3）`,
        `请在 \`@spin for $${expr.name} in lo..hi { ... }\` 体内使用 \`$${expr.name}\`。`,
        expr.span,
      );
      return { kind: "ErrorExpr", span: expr.span };
    }

    case "GroupExpr": {
      const inner = pruneExpr(ctx, expr.inner, locals, inValuePos, allowGenericPred);
      if (inner === null) return null;
      return inner === expr.inner ? expr : { ...expr, inner };
    }

    case "BinaryExpr": {
      if (expr.op === "&&") {
        const left = pruneValueExpr(ctx, expr.left, locals, allowGenericPred);
        const rightLocals = new Set(locals);
        collectCondIsBindings(expr.left, rightLocals);
        const right = pruneValueExpr(ctx, expr.right, rightLocals, allowGenericPred);
        return left === expr.left && right === expr.right ? expr : { ...expr, left, right };
      }
      return pruneChildren(ctx, expr as unknown as Record<string, unknown>, locals, allowGenericPred) as unknown as S.Expr;
    }

    case "IfExpr": {
      const cond = pruneValueExpr(ctx, expr.cond, locals, allowGenericPred);
      const thenLocals = new Set(locals);
      collectCondIsBindings(expr.cond, thenLocals);
      const then = pruneBlock(ctx, expr.then, thenLocals, inValuePos, allowGenericPred);
      let elseBranch = expr.elseBranch;
      if (elseBranch !== null) {
        if (elseBranch.kind === "Block") {
          elseBranch = pruneBlock(ctx, elseBranch, locals, inValuePos, allowGenericPred);
        } else {
          const prunedElse = pruneExpr(ctx, elseBranch, locals, inValuePos, allowGenericPred);
          elseBranch = prunedElse !== null && prunedElse.kind === "IfExpr" ? prunedElse : { kind: "Block", stmts: prunedElse !== null ? [{ kind: "ExprStmt", expr: prunedElse, span: prunedElse.span }] : [], tail: null, span: elseBranch.span };
        }
      }
      return cond === expr.cond && then === expr.then && elseBranch === expr.elseBranch
        ? expr
        : { ...expr, cond, then, elseBranch };
    }

    case "MatchExpr": {
      const scrutinee = pruneValueExpr(ctx, expr.scrutinee, locals, allowGenericPred);
      let changed = scrutinee !== expr.scrutinee;
      const arms = expr.arms.map((arm): S.MatchArm => {
        const armLocals = new Set(locals);
        collectPatternBindings(arm.pattern, armLocals);
        const guard = arm.guard !== null ? pruneValueExpr(ctx, arm.guard, armLocals, allowGenericPred) : null;
        const bodyLocals = arm.guard !== null ? new Set(armLocals) : armLocals;
        if (arm.guard !== null) collectCondIsBindings(arm.guard, bodyLocals);
        let body: S.Expr | S.Block;
        if (arm.body.kind === "Block") {
          body = pruneBlock(ctx, arm.body, bodyLocals, inValuePos, allowGenericPred);
        } else {
          const pruned = pruneExpr(ctx, arm.body, bodyLocals, inValuePos, allowGenericPred);
          body = pruned ?? { kind: "Block", stmts: [], tail: null, span: arm.body.span };
        }
        if (guard !== arm.guard || body !== arm.body) {
          changed = true;
          return { ...arm, guard, body };
        }
        return arm;
      });
      return changed ? { ...expr, scrutinee, arms } : expr;
    }

    case "CatchExpr": {
      const inner = pruneValueExpr(ctx, expr.inner, locals, allowGenericPred);
      const bodyLocals = new Set(locals);
      if (expr.binder !== null) bodyLocals.add(expr.binder);
      let body: S.Expr | S.Block;
      if (expr.body.kind === "Block") {
        body = pruneBlock(ctx, expr.body, bodyLocals, inValuePos, allowGenericPred);
      } else {
        const pruned = pruneExpr(ctx, expr.body, bodyLocals, inValuePos, allowGenericPred);
        body = pruned ?? { kind: "Block", stmts: [], tail: null, span: expr.body.span };
      }
      return inner === expr.inner && body === expr.body ? expr : { ...expr, inner, body };
    }

    case "ClosureExpr": {
      let changed = false;
      const captures = expr.captures.map((cap) => {
        if (cap.init === null) return cap;
        const init = pruneValueExpr(ctx, cap.init, locals, allowGenericPred);
        if (init !== cap.init) {
          changed = true;
          return { ...cap, init };
        }
        return cap;
      });
      const bodyLocals = new Set(locals);
      for (const cap of expr.captures) bodyLocals.add(cap.name);
      const params = expr.params.map((pa) => {
        bodyLocals.add(pa.name);
        const type = pa.type !== null ? (pruneGeneric(ctx, pa.type, locals, false) as S.TypeExpr) : null;
        const def = pa.default !== null ? pruneValueExpr(ctx, pa.default, locals, allowGenericPred) : null;
        if (type !== pa.type || def !== pa.default) {
          changed = true;
          return { ...pa, type, default: def };
        }
        return pa;
      });
      if (expr.variadic !== null) bodyLocals.add(expr.variadic.name);
      const variadic = expr.variadic !== null ? (pruneGeneric(ctx, expr.variadic, locals, false) as S.VariadicParam) : null;
      const ret = expr.ret !== null ? (pruneGeneric(ctx, expr.ret, locals, false) as S.ReturnSpec) : null;
      const bodyValPos = expr.ret === null ? true : !isVoidType(expr.ret.type);
      let body: S.Expr | S.Block;
      if (expr.body.kind === "Block") {
        body = pruneBlock(ctx, expr.body, bodyLocals, bodyValPos, allowGenericPred);
      } else {
        const pruned = pruneExpr(ctx, expr.body, bodyLocals, bodyValPos, allowGenericPred);
        body = pruned ?? { kind: "Block", stmts: [], tail: null, span: expr.body.span };
      }
      if (variadic !== expr.variadic || ret !== expr.ret || body !== expr.body) changed = true;
      return changed ? { ...expr, captures, params, variadic, ret, body } : expr;
    }

    case "ConstBlockExpr": {
      const body = pruneBlock(ctx, expr.body, locals, true, false);
      return body === expr.body ? expr : { ...expr, body };
    }

    default:
      return pruneChildren(ctx, expr as unknown as Record<string, unknown>, locals, allowGenericPred) as unknown as S.Expr;
  }
}

function pruneFnLike(
  ctx: PruneCtx,
  decl: S.FnDecl,
  outerLocals: ReadonlySet<string>,
): S.FnDecl {
  // `@spin fn` 模板体保留完整 `@spin if` / `@spin for` / `@spin error` / `$k`，由 sema/spin_weaver 按每次实例化统一展开（R19 §5）
  if (decl.isSpin === true) return decl;
  const fnLocals = new Set(outerLocals);
  for (const pa of decl.params) fnLocals.add(pa.name);
  if (decl.variadic !== null) fnLocals.add(decl.variadic.name);

  let changed = false;
  const typeParams = decl.typeParams.map((tp) => {
    const next = pruneGeneric(ctx, tp, outerLocals, false) as S.TypeParam;
    if (next !== tp) changed = true;
    return next;
  });
  const params = decl.params.map((pa) => {
    const type = pa.type !== null ? (pruneGeneric(ctx, pa.type, outerLocals, false) as S.TypeExpr) : null;
    const def = pa.default !== null ? pruneValueExpr(ctx, pa.default, fnLocals, true) : null;
    if (type !== pa.type || def !== pa.default) {
      changed = true;
      return { ...pa, type, default: def };
    }
    return pa;
  });
  const variadic = decl.variadic !== null ? (pruneGeneric(ctx, decl.variadic, outerLocals, false) as S.VariadicParam) : null;
  const ret = decl.ret !== null ? (pruneGeneric(ctx, decl.ret, outerLocals, false) as S.ReturnSpec) : null;
  const contracts = decl.contracts.map((c) => {
    const next = pruneGeneric(ctx, c, fnLocals, true) as S.ContractClause;
    if (next !== c) changed = true;
    return next;
  });
  const decreases = decl.decreases?.map((e) => {
    const next = pruneValueExpr(ctx, e, fnLocals, true);
    if (next !== e) changed = true;
    return next;
  });
  const bodyValPos = decl.ret !== null && !isVoidType(decl.ret.type);
  const body = decl.body !== null ? pruneBlock(ctx, decl.body, fnLocals, bodyValPos, true) : null;
  if (variadic !== decl.variadic || ret !== decl.ret || body !== decl.body) changed = true;

  if (!changed) return decl;
  return { ...decl, typeParams, params, variadic, ret, contracts, ...(decreases !== undefined ? { decreases } : {}), body };
}

/** 判别某个普通节点是否为 Surface TypeExpr（类型位内部禁止泛型谓词） */
const TYPE_KINDS: ReadonlySet<string> = new Set([
  "TypeName",
  "TypeNullable",
  "TypeRef",
  "TypeArray",
  "TypeSlice",
  "TypeDyn",
  "TypeTuple",
  "TypeFn",
  "TypeResult",
  "TypeConstArg",
]);

/** 判别某个普通节点是否为 Surface Expr */
const EXPR_KINDS: ReadonlySet<string> = new Set([
  "LiteralExpr",
  "InterpStringExpr",
  "IdentExpr",
  "MetaIdentExpr",
  "SelfExpr",
  "ResultExpr",
  "NullExpr",
  "OldExpr",
  "UnaryExpr",
  "OwnExpr",
  "BinaryExpr",
  "IsTestExpr",
  "DivergeExpr",
  "CallExpr",
  "IndexExpr",
  "FieldExpr",
  "OptChainExpr",
  "PropagateExpr",
  "AwaitExpr",
  "CastExpr",
  "TypeQueryExpr",
  "PipeExpr",
  "CatchExpr",
  "IfExpr",
  "MatchExpr",
  "ClosureExpr",
  "ConstructExpr",
  "NewExpr",
  "ArrayLitExpr",
  "GroupExpr",
  "TupleExpr",
  "SpinExpr",
  "ConstBlockExpr",
  "ErrorExpr",
]);

/** 仅遍历普通 AST 节点的非元数据子字段（避免与 pruneExpr 互相递归） */
function pruneChildren(
  ctx: PruneCtx,
  rec: Record<string, unknown>,
  locals: ReadonlySet<string>,
  allowGenericPred: boolean,
): Record<string, unknown> {
  let changed = false;
  const copy: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(rec)) {
    if (NON_CHILD_KEYS.has(k)) {
      copy[k] = val;
      continue;
    }
    const next = pruneGeneric(ctx, val, locals, allowGenericPred);
    if (next !== val) changed = true;
    copy[k] = next;
  }
  return changed ? copy : rec;
}

/**
 * 泛型子树裁剪器（遵循 `NON_CHILD_KEYS`）：
 * 保证契约、结构体字段默认值、`const`/`static` 初值、`impl`/`trait` 默认方法、`[N]T` 数组长度表达式、
 * 常量泛型实参、`test` 块等全部 AST 携带表达式的位置一网打尽（设计卡 FC-1 / step0_notes #2）。
 */
function pruneGeneric(
  ctx: PruneCtx,
  node: unknown,
  locals: ReadonlySet<string>,
  allowGenericPred = false,
): unknown {
  if (node === null || node === undefined || typeof node !== "object") return node;
  if (Array.isArray(node)) {
    let changed = false;
    const out = node.map((item) => {
      const next = pruneGeneric(ctx, item, locals, allowGenericPred);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : node;
  }

  const rec = node as Record<string, unknown>;
  const kind = typeof rec.kind === "string" ? rec.kind : "";

  if (kind === "FnDecl") {
    return pruneFnLike(ctx, node as S.FnDecl, locals);
  }
  if (kind === "Block") {
    return pruneBlock(ctx, node as S.Block, locals, false, allowGenericPred);
  }
  if (TYPE_KINDS.has(kind)) {
    return pruneChildren(ctx, rec, locals, false);
  }
  if (EXPR_KINDS.has(kind)) {
    // 经通用入口到达的嵌套表达式（非控制流直接体）均处于值位置；常量/类型位（如 const/static/[N]T）不放开泛型谓词
    return pruneValueExpr(ctx, node as S.Expr, locals, allowGenericPred);
  }

  return pruneChildren(ctx, rec, locals, allowGenericPred);
}

// ---------------------------------------------------------------------------
// 公共入口：对单份 `.jn` 模块执行静态 @spin if 裁剪
// ---------------------------------------------------------------------------

export function pruneSpinModule(
  file: S.ModuleFile,
  target: TargetConfig,
  pairedBpFiles?: readonly S.ModuleFile[],
): SpinPruneResult {
  // 幂等快路径：文件中不存在任何 @spin if 时原样返回，零对象分配
  if (!hasAnySpinIf(file)) {
    return { file, diagnostics: [] };
  }

  const ctx: PruneCtx = {
    target,
    diags: [],
    consts: new Map(),
    constCache: new Map(),
    evaluatingConsts: new Set(),
    constFns: new Map(),
    inherentConstMethods: new Map(),
    structs: new Map(),
    enums: new Map(),
    typeAliases: new Map(),
    runtimeDecls: new Set(),
    importedNames: new Set(),
    metaEnv: new Map(),
    inGenericSpinBranch: false,
  };

  // 第 1 步：收集配对 .jni 与本文件无条件顶层声明（允许本模块 const 前向引用）
  if (pairedBpFiles !== undefined) {
    for (const bp of pairedBpFiles) {
      for (const item of bp.items) {
        if (item.kind !== "SpinIfDecl") registerTopDeclEnv(ctx, item);
      }
    }
  }
  for (const item of file.items) {
    if (item.kind !== "SpinIfDecl") registerTopDeclEnv(ctx, item);
  }

  // 第 2 步：自顶向下裁剪全部顶层 TopSpinIf（展开选中分支，增量显露声明）
  const flattenedItems = flattenTopItems(ctx, file.items);

  // 第 3 步：对所有存活顶层声明全树裁剪语句/表达式位 SpinIfExpr
  const emptyLocals: ReadonlySet<string> = new Set();
  const prunedItems = flattenedItems.map((item) => pruneGeneric(ctx, item, emptyLocals) as S.TopDecl);

  const unchanged =
    prunedItems.length === file.items.length &&
    prunedItems.every((it, idx) => it === file.items[idx]);
  return {
    file: unchanged ? file : { ...file, items: prunedItems },
    diagnostics: ctx.diags,
  };
}
