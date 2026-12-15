// ============================================================================
// backend/lower/cleanup —— 显式词法 LIFO 清理、三步覆写与构造事务计划（C99-0）
//
// 依据：R04 §5.4、R08 §3.1-§3.4、docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md §4.4/§5.1。
//
// 铁律：
//   - 唯一经 compiler/src/sema/drop_eff.ts 判定用户钩子与运行期释放，零第二套递归循环；
//   - 系统覆盖 core/ast.ts 全部 17 类 Stmt、29 类 Expr、9 类 Pattern 与 4 类 LValueSeg；
//   - 对未支持的延迟节点（YieldStmt / AwaitExpr / SpinExpr）显式抛 LowerUnsupportedError（FC-7/FC-10）；
//   - 零 verify/ 依赖、零 backend/js/ 依赖、零模块级可变状态（过 E37 / E43）。
// ============================================================================

import type {
  AssignStmt,
  Block,
  BlueprintAssert,
  BlueprintTestBlock,
  ClosureExpr,
  ConstructExpr,
  DropStmt,
  EnumDecl,
  ErrorDecl,
  Expr,
  FieldDecl,
  FnDecl,
  LValue,
  ModuleFile,
  NewExpr,
  Pattern,
  Stmt,
  StructDecl,
  TypeAliasDecl,
  TypeExpr,
  VariantDecl,
} from "../../core/ast.ts";
import { hostOfImpl, isDropHook } from "../../core/drop_hook.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import {
  buildLowerDropEffEnv,
  queryDropFlags,
  type DropEffEnv,
} from "../../sema/drop_eff.ts";
import { nomName } from "../../sema/type_names.ts";
import { isRetainedGenericSpinIf } from "../../sema/predicates.ts";
import { expandAliasWithMap, resolveImplTargetType } from "../../sema/type_subst.ts";
import { LowerUnsupportedError, substSelfType } from "./gc_typeinfo.ts";

export type DropActionKind = "none" | "user_hook" | "runtime_release" | "both";

export interface CleanupBindingSlot {
  readonly id: string;
  readonly name: string;
  readonly scopeId: number;
  readonly declOrder: number;
  readonly kind: "own_param" | "val" | "var" | "pattern_own" | "for_own" | "stmt_temp";
  readonly ty: TypeExpr | null;
  readonly dropAction: DropActionKind;
  readonly hasUserDrop: boolean;
  readonly needsRuntimeRelease: boolean;
  /** 若存在循环内条件重初始化/条件移动导致无法纯静态消除，标 true 提示 C99-2a 生成运行期 drop flag */
  readonly needsDropFlag: boolean;
  readonly span: SourceSpan;
}

export interface LexicalScopePlan {
  readonly scopeId: number;
  readonly parentScopeId: number | null;
  readonly kind: "fn_body" | "block" | "loop_body" | "branch_arm" | "catch_arm" | "guard_else";
  readonly label: string | null;
  readonly bindings: readonly CleanupBindingSlot[];
  /** 正常离开该作用域时按声明逆序（LIFO）执行的析构绑定 ID 序列 */
  readonly normalExitDrops: readonly string[];
  readonly span: SourceSpan;
}

export type EarlyExitKind = "return" | "break" | "continue" | "raise" | "propagate";

export interface EarlyExitCleanup {
  readonly kind: EarlyExitKind;
  readonly targetLabel: string | null;
  /** 跨过的词法作用域 ID（从内到外） */
  readonly crossedScopeIds: readonly number[];
  /** 须按序执行的 LIFO 析构绑定 ID（已自动排除 return x 移交的绑定） */
  readonly drops: readonly string[];
  readonly movedReturnBindingId: string | null;
  readonly span: SourceSpan;
}

export interface ExplicitDropAction {
  readonly bindingId: string | null;
  readonly targetName: string;
  readonly dropAction: DropActionKind;
  readonly span: SourceSpan;
}

export interface BindingInactivation {
  readonly bindingId: string;
  readonly reason: "drop_stmt" | "own_expr" | "return_move" | "pattern_consume" | "phi_join_drop";
  readonly span: SourceSpan;
}

export interface PhiJoinDrop {
  readonly branchScopeId: number;
  readonly bindingId: string;
  readonly span: SourceSpan;
}

export type OverwriteStepKind =
  | "eval_rhs_to_tmp"
  | "locate_lhs_place"
  | "locate_lhs_once"
  | "eval_rhs_and_call_op"
  | "move_old_and_write_new"
  | "release_lhs_guards"
  | "drop_old_tmp";

export interface OverwritePlan {
  readonly stmt: AssignStmt;
  readonly op: string;
  readonly isCompoundOp: boolean;
  readonly targetBindingId: string | null;
  readonly targetDropAction: DropActionKind;
  /** 赋值前目标是否已确定为 Moved（为 true 时跳过 __old_tmp 析构） */
  readonly skipOldDrop: boolean;
  /** 左值含 PlaceCall（如 h.get_mut()?.f）时须先释放写侧临时 guard 再析构旧值 */
  readonly hasPlaceCallGuard: boolean;
  readonly hasDeref: boolean;
  readonly steps: readonly OverwriteStepKind[];
  readonly span: SourceSpan;
}

export interface ConstructTxnSlot {
  readonly slotIndex: number;
  readonly tmpName: string;
  readonly label: string;
  readonly isDefaultValue: boolean;
  readonly bitIndex: number;
  readonly dropAction: DropActionKind;
  readonly mayFailOrUnwind: boolean;
  readonly span: SourceSpan;
}

export interface ConstructTxnPlan {
  readonly expr: Expr;
  readonly hostKind: "struct" | "enum_variant" | "tuple" | "array" | "new_expr";
  readonly slots: readonly ConstructTxnSlot[];
  /** 活跃位掩码所需 64 位字数：Math.max(1, Math.ceil(slots.length / 64)) */
  readonly maskWords: number;
  /** 第 j 步求值中途 ?/raise/故障退出时须按逆序清理的槽位下标列表 */
  readonly rollbackOnStepFail: readonly (readonly number[])[];
  readonly span: SourceSpan;
}

export interface FnCleanupPlan {
  readonly name: string;
  readonly unit: FnDecl | ClosureExpr | BlueprintTestBlock | BlueprintAssert;
  readonly scopes: readonly LexicalScopePlan[];
  readonly earlyExits: readonly EarlyExitCleanup[];
  readonly dropStmts: readonly ExplicitDropAction[];
  readonly inactivations: readonly BindingInactivation[];
  readonly phiJoinDrops: readonly PhiJoinDrop[];
  readonly overwrites: readonly OverwritePlan[];
  readonly constructTxns: readonly ConstructTxnPlan[];
}

export interface CleanupLoweringInput {
  readonly files: readonly ModuleFile[];
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly rawTypeAliases?: ReadonlyMap<string, TypeAliasDecl>;
  readonly hasUserDrop: (typeName: string) => boolean;
}

export interface LoweredCleanupProgram {
  readonly plans: ReadonlyMap<FnDecl | ClosureExpr | BlueprintTestBlock | BlueprintAssert, FnCleanupPlan>;
}

function classifyDropAction(ty: TypeExpr | null, env: DropEffEnv<string>, selfTy: TypeExpr | null): {
  readonly action: DropActionKind;
  readonly hasUserDrop: boolean;
  readonly needsRuntimeRelease: boolean;
} {
  if (ty === null) return { action: "none", hasUserDrop: false, needsRuntimeRelease: false };
  const flags = queryDropFlags(ty, env, selfTy);
  if (flags.hasUserDrop && flags.needsRuntimeRelease) {
    return { action: "both", hasUserDrop: true, needsRuntimeRelease: true };
  }
  if (flags.hasUserDrop) {
    return { action: "user_hook", hasUserDrop: true, needsRuntimeRelease: false };
  }
  if (flags.needsRuntimeRelease) {
    return { action: "runtime_release", hasUserDrop: false, needsRuntimeRelease: true };
  }
  return { action: "none", hasUserDrop: false, needsRuntimeRelease: false };
}

/** 保守判定表达式是否可能触发 ? / raise / 故障 / 调用 */
function exprMayFailOrCall(e: Expr): boolean {
  switch (e.kind) {
    case "LiteralExpr":
    case "IdentExpr":
    case "SelfExpr":
    case "NullExpr":
    case "TypeQueryExpr":
    case "ClosureExpr":
      return false;
    case "InterpStringExpr":
      return e.slots.length > 0;
    case "PropagateExpr":
    case "DivergeExpr":
    case "CallExpr":
    case "IndexExpr":
    case "NewExpr":
      return true;
    case "UnaryExpr":
      return e.op === "-" || exprMayFailOrCall(e.operand);
    case "OwnExpr":
      return exprMayFailOrCall(e.inner);
    case "BinaryExpr":
      return e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%" ||
        exprMayFailOrCall(e.left) || exprMayFailOrCall(e.right);
    case "FieldExpr":
    case "OptChainExpr":
      return exprMayFailOrCall(e.target);
    case "CastExpr":
      return true;
    case "IsTestExpr":
      return exprMayFailOrCall(e.target);
    case "ResultExpr":
    case "OldExpr":
    case "ErrorExpr":
      return false;
    case "CatchExpr":
    case "IfExpr":
    case "MatchExpr":
    case "ConstructExpr":
    case "ArrayLitExpr":
    case "TupleExpr":
      return true;
    case "ConstBlockExpr":
      return false;
    case "AwaitExpr":
    case "SpinExpr":
    case "MetaIdentExpr":
      return true;
  }
}

interface MutableScope {
  readonly scopeId: number;
  readonly parentScopeId: number | null;
  readonly kind: LexicalScopePlan["kind"];
  readonly label: string | null;
  readonly bindings: CleanupBindingSlot[];
  readonly span: SourceSpan;
  normalExitDrops: string[];
}

class CleanupBuilder {
  private readonly env: DropEffEnv<string>;
  private readonly input: CleanupLoweringInput;
  private readonly selfTy: TypeExpr | null;
  private readonly allPlans: Map<FnDecl | ClosureExpr | BlueprintTestBlock | BlueprintAssert, FnCleanupPlan>;

  private nextScopeId = 1;
  private nextBindSeq = 1;
  private readonly scopeStack: MutableScope[] = [];
  private readonly allScopes: MutableScope[] = [];
  private readonly bindingById = new Map<string, CleanupBindingSlot>();
  private readonly needsFlagIds = new Set<string>();
  private readonly earlyExits: EarlyExitCleanup[] = [];
  private readonly dropStmts: ExplicitDropAction[] = [];
  private readonly inactivations: BindingInactivation[] = [];
  private readonly phiJoinDrops: PhiJoinDrop[] = [];
  private readonly overwrites: OverwritePlan[] = [];
  private readonly constructTxns: ConstructTxnPlan[] = [];

  /** 当前路径上处于 Alive 状态的绑定 ID 集合（支持分支克隆与 φ-Join） */
  private alive = new Set<string>();

  constructor(
    input: CleanupLoweringInput,
    env: DropEffEnv<string>,
    selfTy: TypeExpr | null,
    allPlans: Map<FnDecl | ClosureExpr | BlueprintTestBlock | BlueprintAssert, FnCleanupPlan>,
  ) {
    this.input = input;
    this.env = env;
    this.selfTy = selfTy;
    this.allPlans = allPlans;
  }

  private pushScope(kind: LexicalScopePlan["kind"], span: SourceSpan, label: string | null = null): MutableScope {
    const parent = this.scopeStack[this.scopeStack.length - 1] ?? null;
    const sc: MutableScope = {
      scopeId: this.nextScopeId++,
      parentScopeId: parent !== null ? parent.scopeId : null,
      kind,
      label,
      bindings: [],
      normalExitDrops: [],
      span,
    };
    this.scopeStack.push(sc);
    this.allScopes.push(sc);
    return sc;
  }

  private popScope(): MutableScope {
    const sc = this.scopeStack.pop()!;
    // 正常退出时对该作用域内仍处于 Alive 且需析构的绑定按声明逆序（LIFO）生成析构序列
    const drops: string[] = [];
    for (let i = sc.bindings.length - 1; i >= 0; i--) {
      const b = sc.bindings[i]!;
      if (b.dropAction !== "none" && this.alive.has(b.id)) {
        drops.push(b.id);
        this.alive.delete(b.id);
      }
    }
    sc.normalExitDrops = drops;
    return sc;
  }

  private registerBinding(
    name: string,
    kind: CleanupBindingSlot["kind"],
    ty: TypeExpr | null,
    span: SourceSpan,
  ): CleanupBindingSlot {
    const sc = this.scopeStack[this.scopeStack.length - 1]!;
    const resolvedTy = ty !== null && this.input.rawTypeAliases !== undefined
      ? expandAliasWithMap(substSelfType(ty, this.selfTy), this.input.rawTypeAliases)
      : ty !== null
        ? substSelfType(ty, this.selfTy)
        : null;
    const { action, hasUserDrop, needsRuntimeRelease } = classifyDropAction(resolvedTy, this.env, this.selfTy);
    const id = `b${this.nextBindSeq++}_${name}`;
    const slot: CleanupBindingSlot = {
      id,
      name,
      scopeId: sc.scopeId,
      declOrder: sc.bindings.length,
      kind,
      ty: resolvedTy,
      dropAction: action,
      hasUserDrop,
      needsRuntimeRelease,
      needsDropFlag: false,
      span,
    };
    sc.bindings.push(slot);
    this.bindingById.set(id, slot);
    if (action !== "none") {
      this.alive.add(id);
    }
    return slot;
  }

  private lookupBinding(name: string): CleanupBindingSlot | null {
    for (let s = this.scopeStack.length - 1; s >= 0; s--) {
      const sc = this.scopeStack[s]!;
      for (let i = sc.bindings.length - 1; i >= 0; i--) {
        if (sc.bindings[i]!.name === name) return sc.bindings[i]!;
      }
    }
    return null;
  }

  private collectLifoDropsUpTo(stopExclusiveIdx: number, excludeBindingId: string | null = null): {
    readonly crossedScopeIds: number[];
    readonly drops: string[];
  } {
    const crossedScopeIds: number[] = [];
    const drops: string[] = [];
    for (let s = this.scopeStack.length - 1; s > stopExclusiveIdx; s--) {
      const sc = this.scopeStack[s]!;
      crossedScopeIds.push(sc.scopeId);
      for (let i = sc.bindings.length - 1; i >= 0; i--) {
        const b = sc.bindings[i]!;
        if (b.id === excludeBindingId) continue;
        if (b.dropAction !== "none" && this.alive.has(b.id)) {
          drops.push(b.id);
        }
      }
    }
    return { crossedScopeIds, drops };
  }

  private findLoopScopeIndex(label: string | null): number {
    for (let s = this.scopeStack.length - 1; s >= 0; s--) {
      const sc = this.scopeStack[s]!;
      if (sc.kind === "loop_body" && (label === null || sc.label === label)) {
        return s;
      }
    }
    return 0;
  }

  private findCatchBoundaryIndex(): number {
    for (let s = this.scopeStack.length - 1; s >= 0; s--) {
      if (this.scopeStack[s]!.kind === "catch_arm") return s;
    }
    return -1;
  }

  private markInactive(bindingId: string, reason: BindingInactivation["reason"], span: SourceSpan): void {
    if (this.alive.has(bindingId)) {
      this.alive.delete(bindingId);
      this.inactivations.push({ bindingId, reason, span });
    }
  }

  /** 按全部 9 类 Pattern 递归提取拥有型绑定（FC-8） */
  private bindPattern(pat: Pattern, fallbackTy: TypeExpr | null, forceOwned: boolean): void {
    switch (pat.kind) {
      case "PatternWildcard":
      case "PatternLiteral":
        return;
      case "PatternBinding": {
        const isOwned = forceOwned || pat.mode === "own";
        if (isOwned) {
          this.registerBinding(
            pat.name,
            pat.mode === "own" ? "pattern_own" : "val",
            fallbackTy,
            pat.span,
          );
        }
        return;
      }
      case "PatternTuple": {
        const itemTys = fallbackTy?.kind === "TypeTuple" ? fallbackTy.items : null;
        pat.items.forEach((p, idx) => this.bindPattern(p, itemTys?.[idx] ?? null, forceOwned));
        return;
      }
      case "PatternSome": {
        const innerTy = fallbackTy?.kind === "TypeNullable" ? fallbackTy.inner : null;
        this.bindPattern(pat.inner, innerTy, forceOwned);
        return;
      }
      case "PatternOk": {
        const okTy = fallbackTy?.kind === "TypeResult" ? fallbackTy.ok : null;
        this.bindPattern(pat.inner, okTy, forceOwned);
        return;
      }
      case "PatternErr": {
        this.bindPattern(pat.inner, null, forceOwned);
        return;
      }
      case "PatternVariant": {
        if (pat.tuple !== null) {
          for (const p of pat.tuple) this.bindPattern(p, null, forceOwned);
        }
        if (pat.record !== null) {
          for (const fp of pat.record) {
            if (fp.pattern !== null) {
              this.bindPattern(fp.pattern, null, forceOwned || fp.mode === "own");
            } else if (forceOwned || fp.mode === "own") {
              this.registerBinding(fp.name, fp.mode === "own" ? "pattern_own" : "val", null, fp.span);
            }
          }
        }
        return;
      }
    }
  }

  /** 检查 17 类 Stmt（FC-7） */
  private walkStmt(s: Stmt): boolean {
    switch (s.kind) {
      case "AnnotatedStmt":
        return this.walkStmt(s.stmt);
      case "ValStmt": {
        this.walkExpr(s.value);
        const valTy = s.typeAnn ?? s.value.ty ?? null;
        this.bindPattern(s.pattern, valTy, true);
        return false;
      }
      case "VarStmt": {
        this.walkExpr(s.value);
        const valTy = s.typeAnn ?? s.value.ty ?? null;
        this.registerBinding(s.name, "var", valTy, s.span);
        return false;
      }
      case "AssignStmt": {
        this.walkAssignStmt(s);
        return false;
      }
      case "GuardStmt": {
        this.walkExpr(s.cond);
        const saved = new Set(this.alive);
        this.pushScope("guard_else", s.elseBlock.span);
        this.walkBlockBody(s.elseBlock);
        this.popScope();
        this.alive = saved;
        return false;
      }
      case "WhileStmt": {
        this.walkExpr(s.cond);
        const beforeLoop = new Set(this.alive);
        this.pushScope("loop_body", s.body.span, s.label);
        this.walkBlockBody(s.body);
        this.popScope();
        // 循环体对外部变量的修改可能按运行期迭代次数变化，标 drop flag 失败关闭
        for (const id of beforeLoop) {
          if (!this.alive.has(id)) this.needsFlagIds.add(id);
        }
        for (const id of this.alive) {
          if (!beforeLoop.has(id) && this.bindingById.has(id)) this.needsFlagIds.add(id);
        }
        this.alive = beforeLoop;
        return false;
      }
      case "ForStmt": {
        this.walkExpr(s.iter);
        if (s.iterMode === "own") {
          const ownTarget =
            s.iter.kind === "CallExpr" && s.iter.callee.kind === "FieldExpr" && s.iterFn?.implicit !== true
              ? s.iter.callee.target
              : s.iter;
          if (ownTarget.kind === "IdentExpr") {
            const iterB = this.lookupBinding(ownTarget.name);
            if (iterB !== null) this.markInactive(iterB.id, "own_expr", s.iter.span);
          }
        }
        const beforeLoop = new Set(this.alive);
        this.pushScope("loop_body", s.body.span, s.label);
        if (s.itemMode === "own") {
          if (s.item !== null) {
            this.registerBinding(s.item, "for_own", s.itemType ?? s.itemTy ?? null, s.span);
          } else if (s.itemPattern !== null) {
            this.bindPattern(s.itemPattern, s.itemType ?? s.itemTy ?? null, true);
          }
        }
        if (s.secondMode === "own" && s.second !== null) {
          this.registerBinding(s.second, "for_own", s.secondType ?? s.secondTy ?? null, s.span);
        }
        this.walkBlockBody(s.body);
        this.popScope();
        for (const id of beforeLoop) {
          if (!this.alive.has(id)) this.needsFlagIds.add(id);
        }
        this.alive = beforeLoop;
        return false;
      }
      case "ReturnStmt": {
        let movedReturnId: string | null = null;
        if (s.value !== null) {
          const directName =
            s.value.kind === "IdentExpr"
              ? s.value.name
              : s.value.kind === "OwnExpr" && s.value.inner.kind === "IdentExpr"
                ? s.value.inner.name
                : null;
          if (directName !== null) {
            const b = this.lookupBinding(directName);
            if (b !== null && b.dropAction !== "none" && this.alive.has(b.id)) {
              movedReturnId = b.id;
            }
          }
          this.walkExpr(s.value);
          if (movedReturnId !== null) {
            this.markInactive(movedReturnId, "return_move", s.span);
          }
        }
        const { crossedScopeIds, drops } = this.collectLifoDropsUpTo(-1, movedReturnId);
        this.earlyExits.push({
          kind: "return",
          targetLabel: null,
          crossedScopeIds,
          drops,
          movedReturnBindingId: movedReturnId,
          span: s.span,
        });
        return true;
      }
      case "RaiseStmt": {
        this.walkExpr(s.value);
        const stopIdx = this.findCatchBoundaryIndex();
        const { crossedScopeIds, drops } = this.collectLifoDropsUpTo(stopIdx);
        this.earlyExits.push({
          kind: "raise",
          targetLabel: null,
          crossedScopeIds,
          drops,
          movedReturnBindingId: null,
          span: s.span,
        });
        return true;
      }
      case "BreakStmt": {
        const loopIdx = this.findLoopScopeIndex(s.label);
        const { crossedScopeIds, drops } = this.collectLifoDropsUpTo(loopIdx - 1);
        this.earlyExits.push({
          kind: "break",
          targetLabel: s.label,
          crossedScopeIds,
          drops,
          movedReturnBindingId: null,
          span: s.span,
        });
        return true;
      }
      case "ContinueStmt": {
        const loopIdx = this.findLoopScopeIndex(s.label);
        const { crossedScopeIds, drops } = this.collectLifoDropsUpTo(loopIdx - 1);
        this.earlyExits.push({
          kind: "continue",
          targetLabel: s.label,
          crossedScopeIds,
          drops,
          movedReturnBindingId: null,
          span: s.span,
        });
        return true;
      }
      case "MaskStmt":
      case "UncheckStmt": {
        this.pushScope("block", s.body.span);
        const div = this.walkBlockBody(s.body);
        this.popScope();
        return div;
      }
      case "RcheckStmt": {
        this.pushScope("block", s.body.span);
        const div = this.walkBlockBody(s.body);
        this.popScope();
        return div;
      }
      case "DropStmt": {
        this.walkDropStmt(s);
        return false;
      }
      case "ExprStmt": {
        this.walkExpr(s.expr);
        return s.expr.kind === "DivergeExpr";
      }
      case "YieldStmt": {
        // P-23b v1.2：yield 在 iter fn 体内求值并向调用方让出当前元素（消费式 yield own 已由 walkExpr 标 inactive）
        this.walkExpr(s.value);
        return false;
      }
      case "SpinErrorStmt":
        return true;
    }
  }

  private walkDropStmt(s: DropStmt): void {
    this.walkExpr(s.target);
    const targetName =
      s.target.kind === "IdentExpr"
        ? s.target.name
        : s.target.kind === "SelfExpr"
          ? "self"
          : "<expr>";
    const b = targetName !== "<expr>" ? this.lookupBinding(targetName) : null;
    const action = b !== null ? b.dropAction : classifyDropAction(s.target.ty ?? null, this.env, this.selfTy).action;
    this.dropStmts.push({
      bindingId: b?.id ?? null,
      targetName,
      dropAction: action,
      span: s.span,
    });
    if (b !== null) {
      this.markInactive(b.id, "drop_stmt", s.span);
    }
  }

  private walkAssignStmt(s: AssignStmt): void {
    const lv: LValue = s.target;
    const isCompound = s.op !== "=";
    const hasPlaceCallGuard = lv.path.some((seg) => seg.kind === "PlaceCall");
    const hasDeref = lv.path.some((seg) => seg.kind === "deref");

    if (isCompound) {
      // R08 §3.1 第 7 条受控例外：复合赋值先定位左值（只求值下标一次）再求值右值
      for (const seg of lv.path) {
        if (seg.kind === "index") this.walkExpr(seg.index);
      }
      this.walkExpr(s.value);
    } else {
      // 普通赋值三步协议：先求值 rhs 再定位左值下标
      this.walkExpr(s.value);
      for (const seg of lv.path) {
        if (seg.kind === "index") this.walkExpr(seg.index);
      }
    }

    const baseBinding = this.lookupBinding(lv.base);
    const isWholeVar = lv.path.length === 0 && baseBinding !== null;
    const targetTy = isWholeVar ? baseBinding.ty : (s.value.ty ?? null);
    const dropInfo = classifyDropAction(targetTy, this.env, this.selfTy);

    if (dropInfo.action !== "none") {
      const skipOldDrop = isWholeVar && !this.alive.has(baseBinding.id);
      const steps: OverwriteStepKind[] = isCompound
        ? ["locate_lhs_once", "eval_rhs_and_call_op", "move_old_and_write_new", "release_lhs_guards", "drop_old_tmp"]
        : ["eval_rhs_to_tmp", "locate_lhs_place", "move_old_and_write_new", "release_lhs_guards", "drop_old_tmp"];
      this.overwrites.push({
        stmt: s,
        op: s.op,
        isCompoundOp: isCompound,
        targetBindingId: isWholeVar ? baseBinding.id : null,
        targetDropAction: dropInfo.action,
        skipOldDrop,
        hasPlaceCallGuard,
        hasDeref,
        steps,
        span: s.span,
      });
      if (isWholeVar) {
        this.alive.add(baseBinding.id);
      }
    }
  }

  private recordConstructTxn(
    expr: Expr,
    hostKind: ConstructTxnPlan["hostKind"],
    items: readonly { readonly label: string; readonly expr: Expr; readonly ty: TypeExpr | null; readonly isDefault: boolean }[],
  ): void {
    const slots: ConstructTxnSlot[] = items.map((it, idx) => {
      const d = classifyDropAction(it.ty ?? it.expr.ty ?? null, this.env, this.selfTy);
      return {
        slotIndex: idx,
        tmpName: `__init_${idx}`,
        label: it.label,
        isDefaultValue: it.isDefault,
        bitIndex: idx,
        dropAction: d.action,
        mayFailOrUnwind: exprMayFailOrCall(it.expr),
        span: it.expr.span,
      };
    });

    // 至少存在一个需析构槽位，且其后存在可能失败的子项（或属聚合多槽/new 分配事务）时记录显式构造事务
    let hasDropBeforeFail = false;
    let seenDrop = false;
    for (const sl of slots) {
      if (seenDrop && (sl.mayFailOrUnwind || hostKind === "new_expr")) {
        hasDropBeforeFail = true;
        break;
      }
      if (sl.dropAction !== "none") seenDrop = true;
    }
    if (!hasDropBeforeFail && !(hostKind === "new_expr" && seenDrop)) {
      return;
    }

    const rollbackOnStepFail: number[][] = [];
    for (let j = 0; j < slots.length; j++) {
      const rb: number[] = [];
      for (let i = j - 1; i >= 0; i--) {
        if (slots[i]!.dropAction !== "none") rb.push(i);
      }
      rollbackOnStepFail.push(rb);
    }

    this.constructTxns.push({
      expr,
      hostKind,
      slots,
      maskWords: Math.max(1, Math.ceil(slots.length / 64)),
      rollbackOnStepFail,
      span: expr.span,
    });
  }

  private walkConstructExpr(e: ConstructExpr): void {
    const items: { label: string; expr: Expr; ty: TypeExpr | null; isDefault: boolean }[] = [];
    if (e.init.kind === "FieldInits") {
      // R08 §3.2 完整性公理第 3 条：书写初始化式按书写序先求值，省略字段的默认值按声明序随后求值
      const written = new Set<string>();
      for (const fi of e.init.items) {
        written.add(fi.name);
        this.walkExpr(fi.value);
        items.push({ label: fi.name, expr: fi.value, ty: fi.value.ty ?? null, isDefault: false });
      }
      if (e.head.kind === "RecordHead") {
        const hostName = nomName(e.head.type);
        const st = this.input.structs.get(hostName);
        if (st !== undefined) {
          for (const m of st.members) {
            if (m.kind === "FieldDecl" && !written.has(m.name) && m.default !== null) {
              this.walkExpr(m.default);
              items.push({ label: m.name, expr: m.default, ty: m.type, isDefault: true });
            }
          }
        } else if (e.head.type.path.length >= 2) {
          // 枚举记录变体默认值
          const enumName = e.head.type.path[e.head.type.path.length - 2]!;
          const varName = e.head.type.path[e.head.type.path.length - 1]!;
          const en = this.input.enums.get(enumName);
          const v: VariantDecl | undefined = en?.variants.find((x) => x.name === varName);
          if (v?.recordPayload !== null && v?.recordPayload !== undefined) {
            for (const rf of v.recordPayload) {
              if (!written.has(rf.name) && rf.default !== null) {
                this.walkExpr(rf.default);
                items.push({ label: rf.name, expr: rf.default, ty: rf.type, isDefault: true });
              }
            }
          }
        }
      }
      this.recordConstructTxn(e, e.head.kind === "ArrayHead" ? "array" : "struct", items);
    } else if (e.init.kind === "PosInits") {
      e.init.items.forEach((it, idx) => {
        this.walkExpr(it);
        items.push({ label: `#${idx}`, expr: it, ty: it.ty ?? null, isDefault: false });
      });
      this.recordConstructTxn(e, e.head.kind === "ArrayHead" ? "array" : "struct", items);
    } else {
      if (e.head.kind === "ArrayHead") this.walkExpr(e.head.len);
      this.walkExpr(e.init.value);
      this.recordConstructTxn(e, "array", [{ label: "fill", expr: e.init.value, ty: e.init.value.ty ?? null, isDefault: false }]);
    }
  }

  private walkNewExpr(e: NewExpr): void {
    const items: { label: string; expr: Expr; ty: TypeExpr | null; isDefault: boolean }[] = [];
    for (const opt of e.options) {
      this.walkExpr(opt.value);
      items.push({ label: `opt:${opt.name}`, expr: opt.value, ty: opt.value.ty ?? null, isDefault: false });
    }
    this.walkExpr(e.operand);
    items.push({ label: "operand", expr: e.operand, ty: e.operand.ty ?? null, isDefault: false });
    this.recordConstructTxn(e, "new_expr", items);
  }

  /** 按 core/ast.ts 全部 29 类 Expr 穷尽遍历（FC-10） */
  private walkExpr(e: Expr): void {
    switch (e.kind) {
      case "LiteralExpr":
      case "IdentExpr":
      case "SelfExpr":
      case "ResultExpr":
      case "NullExpr":
      case "TypeQueryExpr":
      case "ErrorExpr":
        return;

      case "InterpStringExpr":
        for (const slot of e.slots) this.walkExpr(slot);
        return;

      case "OldExpr":
        this.walkExpr(e.inner);
        return;

      case "UnaryExpr":
        this.walkExpr(e.operand);
        return;

      case "OwnExpr": {
        this.walkExpr(e.inner);
        const identName =
          e.inner.kind === "IdentExpr"
            ? e.inner.name
            : e.inner.kind === "UnaryExpr" && e.inner.op === "*" && e.inner.operand.kind === "IdentExpr"
              ? e.inner.operand.name
              : null;
        if (identName !== null) {
          const b = this.lookupBinding(identName);
          if (b !== null) this.markInactive(b.id, "own_expr", e.span);
        }
        return;
      }

      case "BinaryExpr":
        this.walkExpr(e.left);
        this.walkExpr(e.right);
        return;

      case "IsTestExpr":
        this.walkExpr(e.target);
        return;

      case "DivergeExpr":
        if (e.value !== null) this.walkExpr(e.value);
        return;

      case "CallExpr": {
        this.walkExpr(e.callee);
        const isVariantCtor = e.callee.kind === "FieldExpr" && e.ty !== undefined &&
          e.ty.kind === "TypeName" && this.input.enums.has(nomName(e.ty));
        const ctorItems: { label: string; expr: Expr; ty: TypeExpr | null; isDefault: boolean }[] = [];
        e.args.forEach((arg, idx) => {
          this.walkExpr(arg.value);
          if (arg.mode === "own" && arg.value.kind === "IdentExpr") {
            const b = this.lookupBinding(arg.value.name);
            if (b !== null) this.markInactive(b.id, "own_expr", arg.span);
          }
          if (isVariantCtor) {
            ctorItems.push({ label: `arg${idx}`, expr: arg.value, ty: arg.value.ty ?? null, isDefault: false });
          }
        });
        if (isVariantCtor && ctorItems.length > 0) {
          this.recordConstructTxn(e, "enum_variant", ctorItems);
        }
        return;
      }

      case "IndexExpr":
        this.walkExpr(e.target);
        this.walkExpr(e.index);
        return;

      case "FieldExpr":
      case "OptChainExpr":
        this.walkExpr(e.target);
        return;

      case "CastExpr":
        this.walkExpr(e.target);
        return;

      case "PropagateExpr": {
        this.walkExpr(e.inner);
        const stopIdx = this.findCatchBoundaryIndex();
        const { crossedScopeIds, drops } = this.collectLifoDropsUpTo(stopIdx);
        this.earlyExits.push({
          kind: "propagate",
          targetLabel: null,
          crossedScopeIds,
          drops,
          movedReturnBindingId: null,
          span: e.span,
        });
        return;
      }

      case "CatchExpr": {
        const catchScope = this.pushScope("catch_arm", e.span);
        this.walkExpr(e.inner);
        this.popScope();
        const beforeHandler = new Set(this.alive);
        const handlerScope = this.pushScope("branch_arm", e.body.span);
        if (e.binder !== null) {
          this.registerBinding(e.binder, "val", e.binderTy ?? null, e.span);
        }
        if (e.body.kind === "Block") {
          this.walkBlockBody(e.body);
        } else {
          this.walkExpr(e.body);
        }
        this.popScope();
        this.reconcilePhiJoin(beforeHandler, [
          { scopeId: handlerScope.scopeId, alive: new Set(this.alive), diverged: false, span: e.body.span },
          { scopeId: catchScope.scopeId, alive: new Set(beforeHandler), diverged: false, span: e.inner.span },
        ]);
        return;
      }

      case "IfExpr": {
        this.walkExpr(e.cond);
        const before = new Set(this.alive);
        const branches: { scopeId: number; alive: Set<string>; diverged: boolean; span: SourceSpan }[] = [];

        this.alive = new Set(before);
        const thenScope = this.pushScope("branch_arm", e.then.span);
        if (e.cond.kind === "IsTestExpr") {
          this.bindPattern(e.cond.pattern, e.cond.target.ty ?? null, false);
        }
        const thenDiv = this.walkBlockBody(e.then);
        this.popScope();
        branches.push({ scopeId: thenScope.scopeId, alive: new Set(this.alive), diverged: thenDiv, span: e.then.span });

        if (e.elseBranch !== null) {
          this.alive = new Set(before);
          if (e.elseBranch.kind === "Block") {
            const elseScope = this.pushScope("branch_arm", e.elseBranch.span);
            const elseDiv = this.walkBlockBody(e.elseBranch);
            this.popScope();
            branches.push({ scopeId: elseScope.scopeId, alive: new Set(this.alive), diverged: elseDiv, span: e.elseBranch.span });
          } else {
            const elseScope = this.pushScope("branch_arm", e.elseBranch.span);
            this.walkExpr(e.elseBranch);
            this.popScope();
            branches.push({ scopeId: elseScope.scopeId, alive: new Set(this.alive), diverged: false, span: e.elseBranch.span });
          }
        } else {
          branches.push({ scopeId: thenScope.parentScopeId ?? 0, alive: new Set(before), diverged: false, span: e.span });
        }

        this.reconcilePhiJoin(before, branches);
        return;
      }

      case "MatchExpr": {
        this.walkExpr(e.scrutinee);
        const before = new Set(this.alive);
        const branches: { scopeId: number; alive: Set<string>; diverged: boolean; span: SourceSpan }[] = [];
        for (const arm of e.arms) {
          this.alive = new Set(before);
          const armScope = this.pushScope("branch_arm", arm.span);
          this.bindPattern(arm.pattern, e.scrutinee.ty ?? null, false);
          if (arm.guard !== null) this.walkExpr(arm.guard);
          let armDiv = false;
          if (arm.body.kind === "Block") {
            armDiv = this.walkBlockBody(arm.body);
          } else {
            this.walkExpr(arm.body);
            armDiv = arm.body.kind === "DivergeExpr";
          }
          this.popScope();
          branches.push({ scopeId: armScope.scopeId, alive: new Set(this.alive), diverged: armDiv, span: arm.span });
        }
        this.reconcilePhiJoin(before, branches);
        return;
      }

      case "ClosureExpr": {
        for (const cap of e.captures) {
          if (cap.init !== null) this.walkExpr(cap.init);
          if (cap.mode === "own") {
            const b = this.lookupBinding(cap.name);
            if (b !== null) this.markInactive(b.id, "own_expr", cap.span);
          }
        }
        // 闭包体独立成子 FnCleanupPlan，不与外层词法作用域串槽（FC-10）
        const child = new CleanupBuilder(this.input, this.env, this.selfTy, this.allPlans);
        const plan = child.buildClosure(e);
        this.allPlans.set(e, plan);
        return;
      }

      case "ConstructExpr":
        this.walkConstructExpr(e);
        return;

      case "NewExpr":
        this.walkNewExpr(e);
        return;

      case "ArrayLitExpr": {
        const items = e.items.map((it, idx) => {
          this.walkExpr(it);
          return { label: `[${idx}]`, expr: it, ty: it.ty ?? null, isDefault: false };
        });
        this.recordConstructTxn(e, "array", items);
        return;
      }

      case "TupleExpr": {
        const items = e.items.map((it, idx) => {
          this.walkExpr(it);
          return { label: `p${idx}`, expr: it, ty: it.ty ?? null, isDefault: false };
        });
        this.recordConstructTxn(e, "tuple", items);
        return;
      }

      case "AwaitExpr":
        // FC-10（核对补充 (b)）：v0.4 延迟异步节点，显式失败关闭
        throw new LowerUnsupportedError("CLEANUP_UNSUPPORTED_EXPR", "v0.2 清理计划不支持延迟表达式 `.await`", e.span);

      case "SpinExpr": {
        if (!isRetainedGenericSpinIf(e)) {
          // FC-10（核对补充 (b)）：编译期未求值 @spin for 等节点，显式失败关闭
          throw new LowerUnsupportedError("CLEANUP_UNSUPPORTED_EXPR", `清理计划不支持未求值 \`@spin ${e.form}\` 表达式`, e.span);
        }
        // S3-Spin-2（设计卡 FC-8 / step0_notes #6）：跳过泛型谓词条件 e.cond，按 IfExpr 同构记录两臂清理与 φ-Join
        const before = new Set(this.alive);
        const branches: { scopeId: number; alive: Set<string>; diverged: boolean; span: SourceSpan }[] = [];

        this.alive = new Set(before);
        const thenScope = this.pushScope("branch_arm", e.then.span);
        const thenDiv = this.walkBlockBody(e.then);
        this.popScope();
        branches.push({ scopeId: thenScope.scopeId, alive: new Set(this.alive), diverged: thenDiv, span: e.then.span });

        if (e.elseBranch !== null) {
          this.alive = new Set(before);
          if (e.elseBranch.kind === "Block") {
            const elseScope = this.pushScope("branch_arm", e.elseBranch.span);
            const elseDiv = this.walkBlockBody(e.elseBranch);
            this.popScope();
            branches.push({ scopeId: elseScope.scopeId, alive: new Set(this.alive), diverged: elseDiv, span: e.elseBranch.span });
          } else {
            const elseScope = this.pushScope("branch_arm", e.elseBranch.span);
            this.walkExpr(e.elseBranch);
            this.popScope();
            branches.push({ scopeId: elseScope.scopeId, alive: new Set(this.alive), diverged: false, span: e.elseBranch.span });
          }
        } else {
          branches.push({ scopeId: thenScope.parentScopeId ?? 0, alive: new Set(before), diverged: false, span: e.span });
        }

        this.reconcilePhiJoin(before, branches);
        return;
      }

      case "ConstBlockExpr":
        if (e.constVal === undefined) {
          throw new LowerUnsupportedError("CLEANUP_UNSUPPORTED_EXPR", "清理计划不支持未求值 `const { ... }` 表达式", e.span);
        }
        return;
    }
  }

  /** R08 §3.1 第 6 条 φ-Join：若某未发散臂消费了外层绑定 b 而另一臂仍保持 Alive，在未消费臂末尾补 drop */
  private reconcilePhiJoin(
    before: ReadonlySet<string>,
    branches: readonly { readonly scopeId: number; readonly alive: ReadonlySet<string>; readonly diverged: boolean; readonly span: SourceSpan }[],
  ): void {
    const liveBranches = branches.filter((b) => !b.diverged);
    if (liveBranches.length === 0) {
      this.alive = new Set();
      return;
    }
    const merged = new Set<string>();
    for (const id of before) {
      const someAlive = liveBranches.some((b) => b.alive.has(id));
      const allAlive = liveBranches.every((b) => b.alive.has(id));
      if (allAlive) {
        merged.add(id);
      } else if (someAlive) {
        for (const br of liveBranches) {
          if (br.alive.has(id)) {
            this.phiJoinDrops.push({ branchScopeId: br.scopeId, bindingId: id, span: br.span });
            this.inactivations.push({ bindingId: id, reason: "phi_join_drop", span: br.span });
          }
        }
      }
    }
    this.alive = merged;
  }

  private walkBlockBody(block: Block): boolean {
    let diverged = false;
    for (const st of block.stmts) {
      if (diverged) break;
      if (this.walkStmt(st)) diverged = true;
    }
    if (!diverged && block.tail !== null) {
      this.walkExpr(block.tail);
      if (block.tail.kind === "DivergeExpr") diverged = true;
    }
    return diverged;
  }

  private finalize(name: string, unit: FnCleanupPlan["unit"]): FnCleanupPlan {
    const scopes: LexicalScopePlan[] = this.allScopes.map((sc) => ({
      scopeId: sc.scopeId,
      parentScopeId: sc.parentScopeId,
      kind: sc.kind,
      label: sc.label,
      bindings: sc.bindings.map((b) =>
        this.needsFlagIds.has(b.id) ? { ...b, needsDropFlag: true } : b,
      ),
      normalExitDrops: sc.normalExitDrops,
      span: sc.span,
    }));
    return {
      name,
      unit,
      scopes,
      earlyExits: this.earlyExits,
      dropStmts: this.dropStmts,
      inactivations: this.inactivations,
      phiJoinDrops: this.phiJoinDrops,
      overwrites: this.overwrites,
      constructTxns: this.constructTxns,
    };
  }

  buildFn(fn: FnDecl, isHook: boolean): FnCleanupPlan {
    this.pushScope("fn_body", fn.body!.span);
    for (const p of fn.params) {
      if (p.mode === "own" && !(isHook && p.isSelf)) {
        const pTy = p.isSelf ? this.selfTy : p.type;
        this.registerBinding(p.isSelf ? "self" : p.name, "own_param", pTy, p.span);
      }
    }
    this.walkBlockBody(fn.body!);
    this.popScope();
    return this.finalize(fn.name, fn);
  }

  buildClosure(cl: ClosureExpr): FnCleanupPlan {
    this.pushScope("fn_body", cl.body.span);
    for (const cap of cl.captures) {
      if (cap.mode === "own") {
        this.registerBinding(cap.name, "own_param", cap.init?.ty ?? null, cap.span);
      }
    }
    for (const p of cl.params) {
      if (p.mode === "own") {
        this.registerBinding(p.name, "own_param", p.type, p.span);
      }
    }
    if (cl.body.kind === "Block") {
      this.walkBlockBody(cl.body);
    } else {
      this.walkExpr(cl.body);
    }
    this.popScope();
    return this.finalize(`<closure@${cl.span.startLine}:${cl.span.startCol}>`, cl);
  }

  buildTestBlock(tb: BlueprintTestBlock): FnCleanupPlan {
    this.pushScope("fn_body", tb.body.span);
    this.walkBlockBody(tb.body);
    this.popScope();
    return this.finalize(`test:${tb.desc}`, tb);
  }

  buildAssert(asrt: BlueprintAssert): FnCleanupPlan {
    this.pushScope("fn_body", asrt.span);
    this.walkExpr(asrt.expr);
    this.popScope();
    return this.finalize(`assert@${asrt.span.startLine}`, asrt);
  }
}

/**
 * 为模块集生成全部执行单元（FnDecl / Impl 方法 / Trait 默认方法 / ClosureExpr / Test / Assert）的显式清理计划。
 */
export function lowerModuleCleanup(input: CleanupLoweringInput): LoweredCleanupProgram {
  const env = buildLowerDropEffEnv(input);
  const plans = new Map<FnDecl | ClosureExpr | BlueprintTestBlock | BlueprintAssert, FnCleanupPlan>();

  for (const file of input.files) {
    for (const it of file.items) {
      if (it.kind === "FnDecl" && it.body !== null && it.isSpin !== true) {
        const b = new CleanupBuilder(input, env, null, plans);
        plans.set(it, b.buildFn(it, false));
      } else if (it.kind === "ImplDecl") {
        const selfTy = resolveImplTargetType(it, input.rawTypeAliases ?? new Map());
        const host = hostOfImpl(it);
        for (const m of it.members) {
          if (m.kind === "FnDecl" && m.body !== null && m.isSpin !== true) {
            const b = new CleanupBuilder(input, env, selfTy, plans);
            plans.set(m, b.buildFn(m, isDropHook(m, host)));
          }
        }
      } else if (it.kind === "TraitDecl") {
        for (const m of it.members) {
          if (m.kind === "FnDecl" && m.body !== null) {
            const b = new CleanupBuilder(input, env, null, plans);
            plans.set(m, b.buildFn(m, false));
          }
        }
      } else if (it.kind === "BlueprintTestBlock") {
        const b = new CleanupBuilder(input, env, null, plans);
        plans.set(it, b.buildTestBlock(it));
      } else if (it.kind === "BlueprintAssert") {
        const b = new CleanupBuilder(input, env, null, plans);
        plans.set(it, b.buildAssert(it));
      }
    }
  }
  return { plans };
}
