// ============================================================================
// verify/spec_purity —— 规约表达式纯度检查唯一入口（FVM-1 / P-41）
//
// 规范依据：R01 §3.1、R05 §2.2、R15 §2（E0801_IMPURE_SPEC_EXPR）、P-41 P41-Q6。
//
// 职责边界：
//   - 检查当前模块中所有循环 `invariant` / `decreases` 与函数 `decreases` 表达式；
//   - 零模块级可变状态（E37 合规），不维护平行查表，直接单源消费 `decl_check`
//     在调用点与算符点写入的 `e.inst.callee` / `e.inst.callParamModes`、
//     `declRefs`、`EffectReport` 与 `LoadedPackage.grants`；解析落空一律失败关闭报 E0801；
//   - 失败关闭拦截全部副作用与非法规约锚点：
//     1. 表达式块内写/控制流语句（AssignStmt/VarStmt/DropStmt/ReturnStmt/RaiseStmt/
//        BreakStmt/ContinueStmt/YieldStmt/GuardStmt/MaskStmt/UncheckStmt/RcheckStmt/
//        WhileStmt/ForStmt）与含 `own` 绑定的 `ValStmt`；
//     2. `NewExpr`、`OwnExpr`、`DivergeExpr`、`AwaitExpr`、`mut`/`own` 闭包捕获、
//        `CallArg` 带 `mut`/`own`；
//     3. 调用含 `mut`/`own` 形参（含 `mut self`/`own self`）、标 `@unsafe_api` 或
//        推导 `EffectSummary` 非空（任意能力或域局部标签）的自由函数/方法/算符，
//        以及 `import c` / `std.{io,fs,net,env,proc}` 成员、内建写方法与未知函数值间接调用；
//     4. 循环 `invariant`/`decreases` 与函数 `decreases` 中误用 `result` 或 `old(...)`。
// ============================================================================

import { resolve as resolvePath } from "node:path";
import {
  declKeyOf,
  keyOf,
  moduleKeyOf,
  type Block,
  type CallArg,
  type CallExpr,
  type Expr,
  type FnDecl,
  type ImplDecl,
  type ModuleFile,
  type Pattern,
  type ResolvedCallee,
  type Stmt,
  type TopDecl,
  type TypeAliasDecl,
} from "../core/ast.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type { DeclRef } from "../resolve/module_paths.ts";
import { buildBoundAliasContextFromFiles, canonImplBoundsSuffix } from "../sema/bound_alias.ts";
import { BUILTIN_FUNCS, BUILTIN_TRAITS } from "../sema/builtins.ts";
import { identName } from "../sema/type_names.ts";
import { canonicalImplPairKey } from "../sema/type_subst.ts";
import { coreOf } from "../core/lower.ts";
import { packageOf, type LoadedPackage } from "../module/package.ts";
import type { DeclIndex } from "./decl_check/decl_index.ts";
import type { EffectReport } from "./effect_inferencer.ts";

export const E0801 = "E0801_IMPURE_SPEC_EXPR";

const FIX_E0801 =
  "循环 invariant / decreases 与函数 decreases 须为无副作用的纯表达式：删去赋值、控制流跳转、分配、mut/own 实参或有副作用的函数调用，并避免在此处使用仅限函数 ensures 的 result / old(...)。";

const STD_IMPURE_SUBMODS: ReadonlySet<string> = new Set(["io", "fs", "net", "env", "proc", "process"]);
const CTOR_BUILTINS: ReadonlySet<string> = new Set(["some", "ok", "err"]);

function posKey(s: SourceSpan): string {
  return `${resolvePath(s.file)}:${s.startLine}:${s.startCol}`;
}

function patternHasOwn(p: Pattern): boolean {
  switch (p.kind) {
    case "PatternBinding":
      return p.mode === "own";
    case "PatternTuple":
      return p.items.some(patternHasOwn);
    case "PatternVariant":
      return (
        (p.tuple ?? []).some(patternHasOwn) ||
        (p.record ?? []).some((f) => f.mode === "own" || (f.pattern !== null && patternHasOwn(f.pattern)))
      );
    case "PatternSome":
    case "PatternOk":
    case "PatternErr":
      return patternHasOwn(p.inner);
    default:
      return false;
  }
}

function stmtHasSpecClauses(s: Stmt): boolean {
  switch (s.kind) {
    case "WhileStmt":
    case "ForStmt":
      if ((s.invariants !== undefined && s.invariants.length > 0) || (s.decreases !== undefined && s.decreases.length > 0)) {
        return true;
      }
      return blockHasSpecClauses(s.body);
    case "GuardStmt":
      return blockHasSpecClauses(s.elseBlock);
    case "MaskStmt":
    case "UncheckStmt":
    case "RcheckStmt":
      return blockHasSpecClauses(s.body);
    case "AnnotatedStmt":
      return stmtHasSpecClauses(s.stmt);
    case "ValStmt":
    case "VarStmt":
    case "AssignStmt":
    case "RaiseStmt":
    case "YieldStmt":
      return exprHasSpecClauses(s.value);
    case "ReturnStmt":
      return s.value !== null && exprHasSpecClauses(s.value);
    case "ExprStmt":
      return exprHasSpecClauses(s.expr);
    default:
      return false;
  }
}

function exprHasSpecClauses(e: Expr): boolean {
  switch (e.kind) {
    case "IfExpr":
      return blockHasSpecClauses(e.then) || (e.elseBranch !== null && (e.elseBranch.kind === "Block" ? blockHasSpecClauses(e.elseBranch) : exprHasSpecClauses(e.elseBranch)));
    case "MatchExpr":
      return e.arms.some((a) => (a.body.kind === "Block" ? blockHasSpecClauses(a.body) : exprHasSpecClauses(a.body)));
    case "ClosureExpr":
      return e.body.kind === "Block" ? blockHasSpecClauses(e.body) : exprHasSpecClauses(e.body);
    case "CatchExpr":
      return exprHasSpecClauses(e.inner) || (e.body.kind === "Block" ? blockHasSpecClauses(e.body) : exprHasSpecClauses(e.body));
    case "SpinExpr":
      return blockHasSpecClauses(e.then) || (e.elseBranch !== null && (e.elseBranch.kind === "Block" ? blockHasSpecClauses(e.elseBranch) : exprHasSpecClauses(e.elseBranch)));
    case "ConstBlockExpr":
      return blockHasSpecClauses(e.body);
    default:
      return false;
  }
}

function blockHasSpecClauses(b: Block): boolean {
  for (const s of b.stmts) if (stmtHasSpecClauses(s)) return true;
  return b.tail !== null && exprHasSpecClauses(b.tail);
}

function fnHasSpecClauses(fn: FnDecl): boolean {
  if (fn.decreases !== undefined && fn.decreases.length > 0) return true;
  return fn.body !== null && blockHasSpecClauses(fn.body);
}

/** 快速判断模块中是否包含需要纯度检查的循环 invariant / decreases 或函数 decreases */
export function hasSpecClauses(file: ModuleFile): boolean {
  for (const item of file.items) {
    if (item.kind === "FnDecl" && fnHasSpecClauses(item)) return true;
    if (item.kind === "ImplDecl") {
      for (const m of item.members) if (m.kind === "FnDecl" && fnHasSpecClauses(m)) return true;
    }
    if (item.kind === "TraitDecl") {
      for (const m of item.members) if (m.kind === "FnDecl" && fnHasSpecClauses(m)) return true;
    }
    if (item.kind === "BlueprintTestBlock" && blockHasSpecClauses(item.body)) return true;
  }
  return false;
}

export interface SpecPurityOptions {
  readonly file: ModuleFile;
  readonly idx: DeclIndex;
  readonly declRefs: ReadonlyMap<object, DeclRef>;
  readonly effects?: EffectReport;
  readonly pkg?: LoadedPackage | null;
}

const EMPTY_EFFECT_SET: ReadonlySet<string> = new Set();

/**
 * 单源规约纯度检查入口（`E0801_IMPURE_SPEC_EXPR`）。
 * 必须在 `checkDeclRulesWithIndex` 定型完成后调用（单源消费 `e.inst.callee`、`e.inst.callParamModes`、`declRefs`、`EffectReport` 与 `LoadedPackage.grants`）。
 */
export function checkSpecPurity(opts: SpecPurityOptions): SemaDiagnostic[] {
  const { file, idx, declRefs, effects, pkg } = opts;
  const diags: SemaDiagnostic[] = [];

  // 索引已知函数的 EffectSummary（同时按 FnDecl 对象引用与物理位置键兜底，对齐 sema/check.ts）
  const effectsByFn = new Map<FnDecl, ReadonlySet<string>>();
  const effectsByPos = new Map<string, ReadonlySet<string>>();
  if (effects !== undefined) {
    for (const [fn, tags] of effects.sets) {
      effectsByFn.set(fn, tags);
      effectsByPos.set(posKey(fn.span), tags);
    }
    // R2a（F5）：配对模块在 CanonicalModule 上求得的效果集按 `.jn` 节点建键；
    // 按语义 impl 配对键（声明身份 + 别名展开 + 规范约束）加方法名精确桥接到配对 `.jni` `bpFile` 的同源 `FnDecl`（严禁按裸方法名合并）
    if (pkg !== undefined && pkg !== null) {
      const globalAliases = pkg.globalDeclTable?.aliases.byKey;
      const globalBoundCtx = pkg.globalDeclTable?.aliases.boundCtx;
      const globalBpFiles = pkg.globalDeclTable?.aliases.allBpFiles;
      for (const m of pkg.modules) {
        if (m.bpFile == null || m.canonical === undefined) continue;
        const canonCore = m.canonical.core;
        const bpCore = coreOf(m.bpFile);
        const aliasMap = new Map<string, TypeAliasDecl>(globalAliases ?? []);
        for (const f of [bpCore, canonCore]) {
          const mk = moduleKeyOf(f);
          for (const it of f.items) {
            if (it.kind === "TypeAliasDecl") aliasMap.set(declKeyOf(mk, it.name), it);
          }
        }
        const boundCtx =
          globalBoundCtx !== undefined && !canonCore.items.some((it) => it.kind === "TypeAliasDecl" || it.kind === "TraitDecl")
            ? globalBoundCtx
            : buildBoundAliasContextFromFiles([...(globalBpFiles ?? [bpCore]), canonCore]);
        const implKeyOf = (d: ImplDecl): string =>
          `${canonicalImplPairKey(d, aliasMap, keyOf)}${canonImplBoundsSuffix(d, boundCtx, aliasMap)}`;
        const topTags = new Map<string, ReadonlySet<string>>();
        const implTagsByKey = new Map<string, ReadonlySet<string>>();
        for (const it of canonCore.items) {
          if (it.kind === "FnDecl") {
            const t = effects.sets.get(it);
            if (t !== undefined) topTags.set(it.name, t);
          } else if (it.kind === "ImplDecl") {
            const ik = implKeyOf(it);
            for (const mem of it.members) {
              if (mem.kind !== "FnDecl") continue;
              const t = effects.sets.get(mem);
              if (t !== undefined) implTagsByKey.set(`${ik}\u0000${mem.name}`, t);
            }
          }
        }
        for (const it of bpCore.items) {
          if (it.kind === "FnDecl") {
            const t = topTags.get(it.name);
            if (t !== undefined) {
              effectsByFn.set(it, t);
              effectsByPos.set(posKey(it.span), t);
            }
          } else if (it.kind === "ImplDecl") {
            const ik = implKeyOf(it);
            for (const mem of it.members) {
              if (mem.kind !== "FnDecl") continue;
              const t = implTagsByKey.get(`${ik}\u0000${mem.name}`);
              if (t !== undefined) {
                effectsByFn.set(mem, t);
                effectsByPos.set(posKey(mem.span), t);
              }
            }
          }
        }
      }
    }
  }

  // 本文件内的 import c 别名与 std.{io,fs,net,env,proc} 模块/成员导入别名
  const cAliases = new Set<string>();
  const impureStdAliases = new Set<string>();
  for (const item of file.items) {
    if (item.kind === "ImportCDecl") {
      cAliases.add(item.alias);
    } else if (item.kind === "ImportDecl") {
      if (item.path.length >= 2 && item.path[0] === "std" && STD_IMPURE_SUBMODS.has(item.path[1]!)) {
        if (item.names !== null) {
          for (const n of item.names) impureStdAliases.add(n);
        } else {
          impureStdAliases.add(item.path[item.path.length - 1]!);
        }
      }
    }
  }

  const pushImpure = (msg: string, span: SourceSpan): void => {
    diags.push({ code: E0801, message: msg, fixRecipe: FIX_E0801, span });
  };

  const effectTagsOf = (fn: FnDecl): ReadonlySet<string> | undefined =>
    effectsByFn.get(fn) ?? effectsByPos.get(posKey(fn.span));

  const checkFnDeclPure = (fn: FnDecl, label: string, span: SourceSpan, where: string): void => {
    for (const p of fn.params) {
      if (p.mode === "mut" || p.mode === "own") {
        const who = p.isSelf ? `${p.mode} self` : `\`${p.mode} ${p.name}\``;
        pushImpure(`${where} 禁止调用带 ${who} 形参的函数 \`${label}\``, span);
        return;
      }
    }
    if (fn.attrs.some((a) => a.name === "unsafe_api")) {
      pushImpure(`${where} 禁止调用 \`@unsafe_api\` 函数 \`${label}\``, span);
      return;
    }
    const tags = effectTagsOf(fn);
    if (tags !== undefined && tags.size > 0) {
      pushImpure(`${where} 禁止调用含副作用效果 [${[...tags].sort().join(", ")}] 的函数 \`${label}\``, span);
    }
  };

  /**
   * 查询 trait 声明包允许的效果集上界（与 E0506 共用 LoadedPackage.grants 真值源）：
   * - 内建 trait 属主为 <builtin>，允许效果集恒空；
   * - 无清单单文件模式（pkg === null）隐式 allow_effects = []；
   * - 包模式下定位 trait 声明文件所在包并返回 pkg.grants；查不到时返回 null 触发失败关闭。
   */
  const traitDeclGrantOf = (traitKey: string): ReadonlySet<string> | null => {
    if (BUILTIN_TRAITS.has(traitKey)) return EMPTY_EFFECT_SET;
    const tr = idx.traits.get(traitKey);
    if (tr === undefined) return null;
    if (pkg === undefined || pkg === null) return EMPTY_EFFECT_SET;
    const trFile = resolvePath(tr.span.file);
    const traitMod = pkg.modules.find((m) => {
      const files = [m.file, m.bpFile, m.implFile];
      return files.some((f) => f != null && resolvePath(f.span.file) === trFile);
    });
    if (traitMod === undefined) return null;
    return pkg.grants.get(packageOf(traitMod)) ?? EMPTY_EFFECT_SET;
  };

  const checkResolvedCallee = (
    rc: ResolvedCallee,
    fallbackLabel: string,
    callSpan: SourceSpan,
    callNode: CallExpr | null,
    where: string,
  ): void => {
    switch (rc.kind) {
      case "ctor":
        return;
      case "fn":
        checkFnDeclPure(rc.fn, rc.fn.name || fallbackLabel, callSpan, where);
        return;
      case "fns":
        for (const fn of rc.fns) {
          checkFnDeclPure(fn, fn.name || fallbackLabel, callSpan, where);
        }
        return;
      case "trait_method": {
        const label = rc.isDyn ? `dyn ${rc.traitKey}.${rc.fn.name}` : `${rc.traitKey}.${rc.fn.name}`;
        checkFnDeclPure(rc.fn, label, callSpan, where);
        const tGrant = traitDeclGrantOf(rc.traitKey);
        if (tGrant === null) {
          pushImpure(`${where} 禁止经 trait/dyn 分派调用 \`${label}\`（无法定位 trait 声明包的效果上界）`, callSpan);
          return;
        }
        if (tGrant.size > 0) {
          pushImpure(
            `${where} 禁止经 trait/dyn 分派调用 \`${label}\`：trait 声明包允许的效果集 [${[...tGrant].sort().join(", ")}] 非空，静态无法保证实现无副作用（R05 §2.2）`,
            callSpan,
          );
        }
        return;
      }
      case "builtin":
        if (rc.impure === true) {
          pushImpure(`${where} 禁止调用含副作用的内建函数或方法 \`${rc.label}\``, callSpan);
          return;
        }
        if (rc.recvMode === "mut" || rc.recvMode === "own") {
          pushImpure(`${where} 禁止调用带 ${rc.recvMode} self 形参的内建方法 \`${rc.label}\``, callSpan);
          return;
        }
        if (callNode?.inst?.callParamModes?.some((m) => m === "mut" || m === "own")) {
          pushImpure(`${where} 禁止调用带 \`mut\`/\`own\` 形参的内建函数或方法 \`${rc.label}\``, callSpan);
        }
        return;
      case "indirect":
        pushImpure(`${where} 禁止间接调用未知函数值 \`${fallbackLabel}\`（静态无法确认无副作用）`, callSpan);
        return;
    }
  };

  const checkCallArgs = (args: readonly CallArg[], where: string): void => {
    for (const a of args) {
      if (a.mode === "mut" || a.mode === "own") {
        pushImpure(`${where} 禁止传递 \`${a.mode}\` 实参`, a.span);
      }
      checkExpr(a.value, where);
    }
  };

  const checkCall = (callee: Expr, args: readonly CallArg[], callSpan: SourceSpan, callNode: CallExpr | null, where: string): void => {
    checkCallArgs(args, where);

    const rc = callNode?.inst?.callee;

    // 1. 标识符调用：变体构造 / 标准库副作用成员 / decl_check 单源被调；其余一律失败关闭
    if (callee.kind === "IdentExpr") {
      const name = callee.name;
      if (CTOR_BUILTINS.has(name) || idx.variants.has(name)) return;
      if (impureStdAliases.has(name)) {
        pushImpure(`${where} 禁止调用含副作用的标准库成员 \`${name}\``, callSpan);
        return;
      }
      const ref = declRefs.get(callee);
      if (ref !== undefined && ref.member.modKey.startsWith("std::std.")) {
        const sub = ref.member.modKey.slice("std::std.".length).split(".")[0] ?? "";
        if (STD_IMPURE_SUBMODS.has(sub)) {
          pushImpure(`${where} 禁止调用含副作用的标准库成员 \`${name}\``, callSpan);
          return;
        }
      }
      if (rc !== undefined) {
        checkResolvedCallee(rc, name, callSpan, callNode, where);
        return;
      }
      // 失败关闭：未能解析到明确被调声明时一律报 E0801，绝不静默放行
      pushImpure(`${where} 禁止调用无法静态确认纯度的被调 \`${name}\``, callSpan);
      return;
    }

    // 2. 点分调用：模块函数 / C FFI / 关联函数 / 实例方法 / trait 与 dyn 方法 / 结构体函数字段
    if (callee.kind === "FieldExpr") {
      const target = callee.target;
      const memberName = callee.name;

      // 2a. import c / std.io 等模块别名调用
      if (target.kind === "IdentExpr") {
        if (cAliases.has(target.name)) {
          pushImpure(`${where} 禁止调用外部 C FFI 函数 \`${target.name}.${memberName}\``, callSpan);
          return;
        }
        if (impureStdAliases.has(target.name)) {
          pushImpure(`${where} 禁止调用含副作用的标准库函数 \`${target.name}.${memberName}\``, callSpan);
          return;
        }
      }

      // 2b. 模块限定成员引用（std 副作用子模块检查 + 变体构造放行）
      const ref = declRefs.get(callee);
      if (ref !== undefined && ref.rest.length === 0) {
        if (ref.member.modKey.startsWith("std::std.")) {
          const sub = ref.member.modKey.slice("std::std.".length).split(".")[0] ?? "";
          if (STD_IMPURE_SUBMODS.has(sub)) {
            pushImpure(`${where} 禁止调用含副作用的标准库函数 \`${memberName}\``, callSpan);
            return;
          }
        }
        if (ref.member.kind === "type") return; // 变体构造器
      }

      // 2c. 枚举/错误变体构造（如 E.A(x)）
      if (rc?.kind === "ctor") return;
      if (target.kind === "IdentExpr" && (idx.variants.has(`${target.name}.${memberName}`) || idx.enums.has(identName(target)))) {
        return;
      }

      // 2d. 递归检查接收者表达式（纯模块前缀或纯类型宿主无需下钻）
      const isStaticPrefix =
        ref !== undefined ||
        (target.kind === "IdentExpr" &&
          target.ty === undefined &&
          (idx.structs.has(identName(target)) ||
            idx.structs.has(target.name) ||
            idx.enums.has(identName(target)) ||
            BUILTIN_FUNCS.has(`${target.name}.${memberName}`)));
      if (!isStaticPrefix) {
        checkExpr(target, where);
      }

      // 2e. 单源消费 decl_check 在调用点写入的被调信息（无平行查表）
      if (rc !== undefined) {
        checkResolvedCallee(rc, memberName, callSpan, callNode, where);
        return;
      }

      // 2f. 失败关闭：无法解析到已知声明的用户/trait/dyn 方法或模块成员一律报 E0801
      pushImpure(`${where} 禁止调用无法静态确认纯度的方法或函数 \`${memberName}\``, callSpan);
      return;
    }

    // 3. 其余任意表达式作为被调者（如 (f())(x)、闭包立即调用）：先查被调表达式并失败关闭
    checkExpr(callee, where);
    pushImpure(`${where} 禁止间接调用函数值（静态无法确认无副作用）`, callSpan);
  };

  const checkBlockInSpec = (b: Block, where: string): void => {
    for (const s of b.stmts) checkStmtInSpec(s, where);
    if (b.tail !== null) checkExpr(b.tail, where);
  };

  const checkStmtInSpec = (s: Stmt, where: string): void => {
    switch (s.kind) {
      case "ValStmt":
        if (patternHasOwn(s.pattern)) {
          pushImpure(`${where} 禁止在绑定模式中使用 \`own\``, s.pattern.span);
        }
        checkExpr(s.value, where);
        return;
      case "ExprStmt":
        checkExpr(s.expr, where);
        return;
      case "AnnotatedStmt":
        checkStmtInSpec(s.stmt, where);
        return;
      case "AssignStmt":
        pushImpure(`${where} 禁止执行赋值语句 \`${s.op}\``, s.span);
        return;
      case "VarStmt":
        pushImpure(`${where} 禁止声明可变局部绑定 \`var\``, s.span);
        return;
      case "DropStmt":
        pushImpure(`${where} 禁止执行 \`drop\` 析构语句`, s.span);
        return;
      case "ReturnStmt":
      case "RaiseStmt":
      case "BreakStmt":
      case "ContinueStmt":
      case "YieldStmt":
      case "GuardStmt":
        pushImpure(`${where} 禁止包含控制流跳转语句`, s.span);
        return;
      case "MaskStmt":
      case "UncheckStmt":
      case "RcheckStmt":
      case "WhileStmt":
      case "ForStmt":
        pushImpure(`${where} 禁止包含循环或围栏语句`, s.span);
        return;
    }
  };

  /** 算符节点（BinaryExpr / UnaryExpr / IndexExpr）单源消费 decl_check 写入的 e.inst.callee；缺失一律失败关闭 */
  const checkOpCallee = (e: Expr, opLabel: string, where: string): void => {
    const rc = e.inst?.callee;
    if (rc !== undefined) {
      checkResolvedCallee(rc, `@operator("${opLabel}")`, e.span, null, where);
      return;
    }
    pushImpure(`${where} 禁止执行无法静态确认纯度的运算符 \`${opLabel}\``, e.span);
  };

  const checkExpr = (e: Expr, where: string): void => {
    switch (e.kind) {
      case "LiteralExpr":
      case "IdentExpr":
      case "SelfExpr":
      case "NullExpr":
      case "TypeQueryExpr":
      case "ErrorExpr":
        return;
      case "InterpStringExpr":
        pushImpure(`${where} 中不允许使用插值字符串字面量`, e.span);
        return;
      case "ResultExpr":
        pushImpure(`${where} 中不允许使用 \`result\`（\`result\` 仅限函数 \`ensures\` 契约）`, e.span);
        return;
      case "OldExpr":
        pushImpure(`${where} 中不允许使用 \`old(...)\`（\`old(...)\` 仅限函数 \`ensures\` 契约）`, e.span);
        return;
      case "OwnExpr":
        pushImpure(`${where} 中不允许使用 \`own\` 转移所有权`, e.span);
        return;
      case "NewExpr":
        pushImpure(`${where} 中不允许执行 \`new\` 内存/域分配`, e.span);
        return;
      case "DivergeExpr":
        pushImpure(`${where} 中不允许包含控制流跳转 \`${e.form}\``, e.span);
        return;
      case "AwaitExpr":
        pushImpure(`${where} 中不允许包含 \`.await\` 挂起点`, e.span);
        return;
      case "UnaryExpr":
        checkExpr(e.operand, where);
        if (e.op === "-" || e.op === "~") checkOpCallee(e, e.op, where);
        return;
      case "BinaryExpr":
        checkExpr(e.left, where);
        checkExpr(e.right, where);
        if (e.op !== "&&" && e.op !== "||" && e.op !== ".." && e.op !== "..=") {
          checkOpCallee(e, e.op, where);
        }
        return;
      case "IsTestExpr":
        checkExpr(e.target, where);
        if (patternHasOwn(e.pattern)) {
          pushImpure(`${where} 的 \`is\` 模式不允许使用 \`own\` 绑定`, e.pattern.span);
        }
        return;
      case "CallExpr":
        checkCall(e.callee, e.args, e.span, e, where);
        return;
      case "IndexExpr":
        checkExpr(e.target, where);
        checkExpr(e.index, where);
        checkOpCallee(e, "[]", where);
        return;
      case "FieldExpr":
      case "OptChainExpr":
        checkExpr(e.target, where);
        return;
      case "PropagateExpr":
        pushImpure(`${where} 中不允许使用 \`?\` 提前传播控制流`, e.span);
        return;
      case "CastExpr":
        checkExpr(e.target, where);
        return;
      case "CatchExpr":
        checkExpr(e.inner, where);
        if (e.body.kind === "Block") checkBlockInSpec(e.body, where);
        else checkExpr(e.body, where);
        return;
      case "IfExpr":
        checkExpr(e.cond, where);
        checkBlockInSpec(e.then, where);
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") checkBlockInSpec(e.elseBranch, where);
          else checkExpr(e.elseBranch, where);
        }
        return;
      case "MatchExpr":
        checkExpr(e.scrutinee, where);
        for (const arm of e.arms) {
          if (patternHasOwn(arm.pattern)) {
            pushImpure(`${where} 的 \`match\` 模式不允许使用 \`own\` 绑定`, arm.pattern.span);
          }
          if (arm.guard !== null) checkExpr(arm.guard, where);
          if (arm.body.kind === "Block") checkBlockInSpec(arm.body, where);
          else checkExpr(arm.body, where);
        }
        return;
      case "ClosureExpr":
        for (const c of e.captures) {
          if (c.mode === "mut" || c.mode === "own") {
            pushImpure(`${where} 中的闭包不允许 \`${c.mode}\` 捕获`, c.span);
          }
          if (c.init !== null) checkExpr(c.init, where);
        }
        return;
      case "ConstructExpr":
        if (e.init.kind === "FieldInits") {
          for (const f of e.init.items) checkExpr(f.value, where);
        } else if (e.init.kind === "PosInits") {
          for (const v of e.init.items) checkExpr(v, where);
        } else {
          checkExpr(e.init.value, where);
        }
        return;
      case "ArrayLitExpr":
      case "TupleExpr":
        for (const it of e.items) checkExpr(it, where);
        return;
      case "SpinExpr":
        if (e.cond !== null && e.cond !== undefined) checkExpr(e.cond, where);
        if (e.forIter !== null && e.forIter !== undefined) checkExpr(e.forIter, where);
        checkBlockInSpec(e.then, where);
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") checkBlockInSpec(e.elseBranch, where);
          else checkExpr(e.elseBranch, where);
        }
        return;
      case "ConstBlockExpr":
        checkBlockInSpec(e.body, where);
        return;
    }
  };

  // --- 遍历全模块寻找所有循环 invariant / decreases 与函数 decreases ---
  const walkBlockForLoops = (b: Block): void => {
    for (const s of b.stmts) walkStmtForLoops(s);
    if (b.tail !== null) walkExprForLoops(b.tail);
  };

  const walkStmtForLoops = (s: Stmt): void => {
    switch (s.kind) {
      case "WhileStmt":
        for (const inv of s.invariants ?? []) checkExpr(inv, "循环 invariant");
        for (const dec of s.decreases ?? []) checkExpr(dec, "循环 decreases");
        walkExprForLoops(s.cond);
        walkBlockForLoops(s.body);
        return;
      case "ForStmt":
        for (const inv of s.invariants ?? []) checkExpr(inv, "循环 invariant");
        for (const dec of s.decreases ?? []) checkExpr(dec, "循环 decreases");
        walkExprForLoops(s.iter);
        walkBlockForLoops(s.body);
        return;
      case "GuardStmt":
        walkExprForLoops(s.cond);
        walkBlockForLoops(s.elseBlock);
        return;
      case "MaskStmt":
      case "UncheckStmt":
      case "RcheckStmt":
        walkBlockForLoops(s.body);
        return;
      case "AnnotatedStmt":
        walkStmtForLoops(s.stmt);
        return;
      case "ValStmt":
      case "VarStmt":
      case "AssignStmt":
      case "RaiseStmt":
      case "YieldStmt":
        walkExprForLoops(s.value);
        return;
      case "ReturnStmt":
        if (s.value !== null) walkExprForLoops(s.value);
        return;
      case "ExprStmt":
        walkExprForLoops(s.expr);
        return;
      case "DropStmt":
        walkExprForLoops(s.target);
        return;
      case "BreakStmt":
      case "ContinueStmt":
        return;
    }
  };

  const walkExprForLoops = (e: Expr): void => {
    switch (e.kind) {
      case "IfExpr":
        walkExprForLoops(e.cond);
        walkBlockForLoops(e.then);
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") walkBlockForLoops(e.elseBranch);
          else walkExprForLoops(e.elseBranch);
        }
        return;
      case "MatchExpr":
        walkExprForLoops(e.scrutinee);
        for (const a of e.arms) {
          if (a.guard !== null) walkExprForLoops(a.guard);
          if (a.body.kind === "Block") walkBlockForLoops(a.body);
          else walkExprForLoops(a.body);
        }
        return;
      case "ClosureExpr":
        if (e.body.kind === "Block") walkBlockForLoops(e.body);
        else walkExprForLoops(e.body);
        return;
      case "CatchExpr":
        walkExprForLoops(e.inner);
        if (e.body.kind === "Block") walkBlockForLoops(e.body);
        else walkExprForLoops(e.body);
        return;
      case "OwnExpr":
      case "OldExpr":
      case "PropagateExpr":
      case "AwaitExpr":
        walkExprForLoops(e.inner);
        return;
      case "UnaryExpr":
        walkExprForLoops(e.operand);
        return;
      case "BinaryExpr":
        walkExprForLoops(e.left);
        walkExprForLoops(e.right);
        return;
      case "CallExpr":
        walkExprForLoops(e.callee);
        for (const a of e.args) walkExprForLoops(a.value);
        return;
      case "IndexExpr":
        walkExprForLoops(e.target);
        walkExprForLoops(e.index);
        return;
      case "FieldExpr":
      case "OptChainExpr":
      case "CastExpr":
      case "IsTestExpr":
        walkExprForLoops(e.target);
        return;
      case "NewExpr":
        walkExprForLoops(e.operand);
        return;
      case "ArrayLitExpr":
      case "TupleExpr":
        for (const it of e.items) walkExprForLoops(it);
        return;
      case "SpinExpr":
        walkBlockForLoops(e.then);
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") walkBlockForLoops(e.elseBranch);
          else walkExprForLoops(e.elseBranch);
        }
        return;
      case "ConstBlockExpr":
        walkBlockForLoops(e.body);
        return;
      default:
        return;
    }
  };

  const walkFn = (fn: FnDecl): void => {
    for (const dec of fn.decreases ?? []) checkExpr(dec, "函数 decreases");
    if (fn.body !== null) walkBlockForLoops(fn.body);
  };

  const walkTop = (item: TopDecl): void => {
    if (item.kind === "FnDecl") {
      walkFn(item);
    } else if (item.kind === "ImplDecl") {
      for (const m of item.members) if (m.kind === "FnDecl") walkFn(m);
    } else if (item.kind === "TraitDecl") {
      for (const m of item.members) if (m.kind === "FnDecl") walkFn(m);
    } else if (item.kind === "BlueprintTestBlock") {
      walkBlockForLoops(item.body);
    }
  };

  for (const item of file.items) walkTop(item);
  return diags;
}
