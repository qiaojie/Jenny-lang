// ============================================================================
// desugar —— Surface → C2.1 Core（集中 walker）
// 特性模块的 desugar 钩子不启用：feature.ts 若 import 本目录，
// 而本目录再回到注册表，会成环。C2.2 的诊断不走这些钩子。
// 控制流体收成 island / branch / loop。汇合在 ownership_checker，不在这里做。
// C2.5：&&/|| 收成 branch 短路模型，?? + Diverge 收成 coalesce，
// |> 收成 pipe，raise / 标号跳转各自成节点，enum/error 负载进 model。
// ============================================================================

import { lastTypeArgs } from "../frontend/surface_ast.ts";
import type {
  Block,
  EnumDecl,
  ErrorDecl,
  Expr,
  FieldInit,
  FnDecl,
  ImplDecl,
  InitList,
  ModuleFile,
  Stmt,
  StructDecl,
  TypeExpr,
} from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type {
  CoreArg,
  CoreExpr,
  CoreFn,
  CoreParam,
  CoreStmt,
  CoreType,
  DesugarResult,
  FnSig,
  StructInfo,
} from "./core_ast.ts";

const unknown = (): CoreType => ({ kind: "unknown" });

function coreType(t: TypeExpr | null): CoreType | null {
  if (t === null) return null;
  switch (t.kind) {
    case "TypeName":
      return {
        kind: "name",
        name: t.path[t.path.length - 1] ?? "",
        args: lastTypeArgs(t).map((a) => coreType(a) ?? unknown()),
      };
    case "TypeRef":
      // MVP 语义只认 heap（原 *T）；其余构造器 deferred，语义层按未知处理
      if (t.ctor === "heap" && t.inner.kind !== "TypeDyn" && t.inner.kind !== "TypeFn") {
        return { kind: "star", inner: coreType(t.inner) ?? unknown() };
      }
      return unknown();
    case "TypeNullable":
      return { kind: "nullable", inner: coreType(t.inner) ?? unknown() };
    case "TypeSlice":
      return { kind: "slice", elem: coreType(t.elem) ?? unknown() };
    case "TypeArray":
      return { kind: "array", elem: coreType(t.elem) ?? unknown() };
    case "TypeTuple":
      // 单元素圆括号是分组，不是一元组（core/01 §7；附录 A“元组 / 分组”）
      if (t.items.length === 1) return coreType(t.items[0]);
      return { kind: "tuple", items: t.items.map((i) => coreType(i) ?? unknown()) };
    case "TypeBrand":
    case "TypeDyn":
    case "TypeFn":
    case "TypeResult":
      return unknown();
  }
}

function typeNameOf(t: TypeExpr): string | null {
  switch (t.kind) {
    case "TypeName":
      return t.path[t.path.length - 1] ?? null;
    case "TypeNullable":
      return typeNameOf(t.inner);
    default:
      return null;
  }
}

function seq(span: SourceSpan, exprs: readonly CoreExpr[]): CoreExpr {
  if (exprs.length === 1) return exprs[0];
  return { kind: "seq", exprs, span };
}

function initExprs(init: InitList): CoreExpr[] {
  switch (init.kind) {
    case "FieldInits":
      return fieldExprs(init.items);
    case "PosInits":
      return init.items.map(desugarExpr);
    case "FillInit":
      return [desugarExpr(init.value)];
  }
}

// 名字解析侧表（resolver 先于 desugar；未提供时所有点分链按字段链处理）
let opaquePaths: ReadonlySet<object> = new Set();
function isOpaquePath(e: Expr): boolean {
  return opaquePaths.has(e);
}

function fieldExprs(fields: readonly FieldInit[]): CoreExpr[] {
  const out: CoreExpr[] = [];
  for (const f of fields) {
    out.push(f.value !== null ? desugarExpr(f.value) : { kind: "ident", name: f.name, span: f.span });
  }
  return out;
}

function armStmts(body: Expr | Block): CoreStmt[] {
  if (body.kind === "Block") return [desugarBlock(body)];
  return [{ kind: "expr", expr: desugarExpr(body), span: body.span }];
}

function exprStmt(e: CoreExpr): CoreStmt {
  return { kind: "expr", expr: e, span: e.span };
}

export function desugarExpr(e: Expr): CoreExpr {
  switch (e.kind) {
    case "LiteralExpr":
    case "NullExpr":
    case "ResultExpr":
      return { kind: "literal", span: e.span };
    case "IdentExpr":
      return { kind: "ident", name: e.name, span: e.span };
    case "SelfExpr":
      return { kind: "self", span: e.span };
    case "ErrorExpr":
      return { kind: "opaque", span: e.span };
    case "GroupExpr":
      return desugarExpr(e.inner);
    case "OwnExpr":
      return { kind: "own", inner: desugarExpr(e.inner), span: e.span };
    case "UnaryExpr":
      return desugarExpr(e.operand);
    case "PropagateExpr":
    case "AwaitExpr":
    case "OldExpr":
      return desugarExpr(e.inner);
    case "CastExpr":
      return desugarExpr(e.target);
    case "OptChainExpr":
      return { kind: "field", target: desugarExpr(e.target), name: e.name, span: e.span };
    case "FieldExpr":
      // 名字解析判定为模块成员 / 变体 / 关联成员 / 值声明 / 外部路径的点分链去糖为 opaque 引用
      // （与原 PathExpr 一致），只有字段链才是对值根的字段访问（路径提案 §3.3）
      if (isOpaquePath(e)) return { kind: "opaque", span: e.span };
      return { kind: "field", target: desugarExpr(e.target), name: e.name, span: e.span };
    case "IndexExpr":
      return seq(e.span, [desugarExpr(e.target), desugarExpr(e.index)]);
    case "BinaryExpr": {
      const left = desugarExpr(e.left);
      // `x ?? return/break/continue`：失败边在检查器里单独走一遍再还原。
      if (e.op === "??" && e.right.kind === "DivergeExpr") {
        return {
          kind: "coalesce",
          left,
          form: e.right.form,
          value: e.right.form === "return" && e.right.value !== null ? desugarExpr(e.right.value) : null,
          label: e.right.label,
          span: e.span,
        };
      }
      const right = desugarExpr(e.right);
      // && / || 收成 branch：右臂只在条件满足时求值，复用 branch 的路径汇合。
      if (e.op === "&&") {
        return { kind: "branch", cond: left, arms: [[exprStmt(right)]], fallthrough: true, span: e.span };
      }
      if (e.op === "||") {
        return { kind: "branch", cond: left, arms: [[], [exprStmt(right)]], fallthrough: false, span: e.span };
      }
      return seq(e.span, [left, right]);
    }
    case "IsTestExpr":
      return desugarExpr(e.target);
    case "TupleExpr":
    case "ArrayLitExpr":
      return seq(e.span, e.items.map(desugarExpr));
    case "CallExpr":
      return {
        kind: "call",
        callee: desugarExpr(e.callee),
        args: e.args.map(
          (a): CoreArg => ({ mode: a.mode, expr: desugarExpr(a.value), span: a.span }),
        ),
        span: e.span,
      };
    case "ConstructExpr":
      if (e.head.kind === "RecordHead" && e.init.kind === "FieldInits") {
        return { kind: "struct", typeName: e.head.type.path[e.head.type.path.length - 1] ?? "", fields: fieldExprs(e.init.items), span: e.span };
      }
      return seq(e.span, [...(e.head.kind === "ArrayHead" ? [desugarExpr(e.head.len)] : []), ...initExprs(e.init)]);
    case "NewExpr": {
      const op = e.operand;
      // new heap 记录构造：沿用分配节点（原 heap T{...}）；其余为操作数求值（own 照常移交）
      if (e.head.ctor === "heap" && op.kind === "ConstructExpr" && op.head.kind === "RecordHead" && op.init.kind === "FieldInits") {
        return { kind: "alloc", typeName: op.head.type.path[op.head.type.path.length - 1] ?? "", fields: fieldExprs(op.init.items), span: e.span };
      }
      return seq(e.span, [...e.options.map((o) => desugarExpr(o.value)), desugarExpr(op)]);
    }
    case "IfExpr": {
      const arms: CoreStmt[][] = [armStmts(e.then)];
      if (e.elseBranch !== null) arms.push(armStmts(e.elseBranch));
      return { kind: "branch", cond: desugarExpr(e.cond), arms, fallthrough: e.elseBranch === null, span: e.span };
    }
    case "MatchExpr":
      return {
        kind: "branch",
        fallthrough: false,
        cond: desugarExpr(e.scrutinee),
        arms: e.arms.map((arm) => {
          const body = armStmts(arm.body);
          if (arm.guard === null) return body;
          return [{ kind: "expr", expr: desugarExpr(arm.guard), span: arm.guard.span }, ...body];
        }),
        span: e.span,
      };
    case "PipeExpr":
      return {
        kind: "pipe",
        left: desugarExpr(e.left),
        callee: desugarExpr(e.callee),
        args: e.args
          .filter((a) => a.value !== null)
          .map((a): CoreArg => ({ mode: null, expr: desugarExpr(a.value!), span: a.span })),
        span: e.span,
      };
    case "CatchExpr":
      return {
        kind: "branch",
        cond: desugarExpr(e.inner),
        arms: [armStmts(e.body)],
        fallthrough: true,
        span: e.span,
      };
    case "ClosureExpr": {
      const inits = e.captures.filter((c) => c.init !== null).map((c) => desugarExpr(c.init!));
      const body = armStmts(e.body);
      return seq(e.span, [...inits, { kind: "island", body, span: e.span }]);
    }
    case "SpinExpr": {
      const arms: CoreStmt[][] = [armStmts(e.then)];
      if (e.elseBranch !== null) arms.push(armStmts(e.elseBranch));
      const cond = e.cond !== null ? desugarExpr(e.cond) : { kind: "literal" as const, span: e.span };
      return { kind: "branch", cond, arms, fallthrough: e.elseBranch === null, span: e.span };
    }
    default:
      return { kind: "opaque", span: e.span };
  }
}

function desugarBlock(b: Block): CoreStmt {
  const stmts: CoreStmt[] = [];
  for (const s of b.stmts) stmts.push(...desugarStmt(s));
  if (b.tail !== null) stmts.push({ kind: "expr", expr: desugarExpr(b.tail), span: b.tail.span });
  return { kind: "block", stmts, span: b.span };
}

function desugarStmt(s: Stmt): CoreStmt[] {
  switch (s.kind) {
    case "ValStmt": {
      const init = desugarExpr(s.value);
      if (s.pattern.kind === "PatternBinding") {
        return [
          {
            kind: "bind",
            name: s.pattern.name,
            mutable: false,
            consuming: s.pattern.mode === "own",
            ty: coreType(s.typeAnn),
            init,
            span: s.span,
          },
        ];
      }
      return [{ kind: "expr", expr: init, span: s.span }];
    }
    case "VarStmt":
      return [
        {
          kind: "bind",
          name: s.name,
          mutable: true,
          consuming: false,
          ty: coreType(s.typeAnn),
          init: desugarExpr(s.value),
          span: s.span,
        },
      ];
    case "AssignStmt": {
      const fields: string[] = [];
      const indexes: CoreExpr[] = [];
      let indexed = false;
      for (const seg of s.target.path) {
        if (seg.kind === "field") fields.push(seg.name);
        else if (seg.kind === "PlaceCall") indexed = true; // 经 guard 投影的位置：保守按非整体覆写（deferred，E0109 已门禁）
        else {
          indexed = true;
          indexes.push(desugarExpr(seg.index));
        }
      }
      return [
        {
          kind: "assign",
          base: s.target.base,
          fields,
          indexed,
          indexes,
          value: desugarExpr(s.value),
          span: s.span,
        },
      ];
    }
    case "ReturnStmt":
      return [
        {
          kind: "return",
          value: s.value !== null ? desugarExpr(s.value) : null,
          span: s.span,
        },
      ];
    case "RaiseStmt":
      return [{ kind: "raise", value: desugarExpr(s.value), span: s.span }];
    case "DropStmt":
      // drop x ≡ 提前执行作用域出口动作：按 own 消费处理，σ → Moved，出口不再析构（drop 提案 §1）
      return [{ kind: "expr", expr: { kind: "own", inner: desugarExpr(s.target), span: s.span }, span: s.span }];
    case "YieldStmt":
    case "ExprStmt":
      return [{ kind: "expr", expr: desugarExpr(s.kind === "ExprStmt" ? s.expr : s.value), span: s.span }];
    case "GuardStmt":
      return [
        {
          kind: "expr",
          expr: {
            kind: "branch",
            cond: desugarExpr(s.cond),
            arms: [[desugarBlock(s.elseBlock)]],
            fallthrough: true,
            span: s.span,
          },
          span: s.span,
        },
      ];
    case "WhileStmt":
      return [
        {
          kind: "expr",
          expr: {
            kind: "loop",
            cond: desugarExpr(s.cond),
            body: [desugarBlock(s.body)],
            label: s.label,
            span: s.span,
          },
          span: s.span,
        },
      ];
    case "ForStmt":
      return [
        {
          kind: "expr",
          expr: {
            kind: "loop",
            cond:
              s.iterMode === "own"
                ? { kind: "own", inner: desugarExpr(s.iter), span: s.iter.span }
                : desugarExpr(s.iter),
            body: [desugarBlock(s.body)],
            label: s.label,
            span: s.span,
          },
          span: s.span,
        },
      ];
    case "MaskStmt":
    case "UncheckStmt":
    case "RcheckStmt":
      return [
        {
          kind: "expr",
          expr: { kind: "island", body: [desugarBlock(s.body)], span: s.span },
          span: s.span,
        },
      ];
    case "BreakStmt":
      return [{ kind: "break", label: s.label, span: s.span }];
    case "ContinueStmt":
      return [{ kind: "continue", label: s.label, span: s.span }];
    default:
      return [];
  }
}

function structInfo(d: StructDecl): StructInfo {
  return {
    name: d.name,
    fields: d.members
      .filter((m) => m.kind === "FieldDecl")
      .map((m) => ({ name: m.name, ty: coreType(m.type) ?? unknown() })),
  };
}

/** 每个变体的负载类型：tuple 负载逐个，record 负载取字段类型，无负载为空表。 */
function variantPayloads(d: EnumDecl | ErrorDecl): CoreType[][] {
  return d.variants.map((v) => {
    if (v.tuplePayload !== null) return v.tuplePayload.map((t) => coreType(t) ?? unknown());
    if (v.recordPayload !== null) return v.recordPayload.map((f) => coreType(f.type) ?? unknown());
    return [];
  });
}

function implOwner(d: ImplDecl): string | null {
  if (d.forType !== null) return typeNameOf(d.forType);
  return d.target.path[d.target.path.length - 1] ?? null;
}

function addFn(
  fn: FnDecl,
  owner: string | null,
  sigs: Map<string, FnSig>,
  userDrop: Set<string>,
  fns: CoreFn[],
): void {
  const params: CoreParam[] = fn.params.map((p) => ({
    name: p.name,
    isSelf: p.isSelf,
    mode: p.mode,
    ty: p.isSelf && owner !== null ? { kind: "name", name: owner, args: [] } : coreType(p.type),
    span: p.span,
  }));
  const ret = coreType(fn.ret !== null ? fn.ret.type : null);
  sigs.set(owner !== null ? `${owner}.${fn.name}` : fn.name, { params, ret });
  const isDrop = owner !== null && fn.name === "drop" && params[0]?.isSelf === true && params[0]?.mode === "own";
  if (isDrop && owner !== null) userDrop.add(owner);
  if (fn.body === null) return;
  fns.push({
    name: fn.name,
    owner,
    isDrop,
    params,
    ret,
    body: desugarBlock(fn.body),
    span: fn.span,
  });
}

/** 先收齐结构体、签名和 drop，再带着函数体返回。检查器第二遍才看体。 */
/**
 * @param opaque 名字解析判定为非字段链的点分路径节点（resolver 输出）；desugar 期间生效
 */
export function desugarModule(file: ModuleFile, opaque: ReadonlySet<object> = new Set()): DesugarResult {
  opaquePaths = opaque;
  const structs = new Map<string, StructInfo>();
  const enums = new Map<string, CoreType[][]>();
  const sigs = new Map<string, FnSig>();
  const userDrop = new Set<string>();
  const fns: CoreFn[] = [];
  for (const item of file.items) {
    switch (item.kind) {
      case "StructDecl":
        structs.set(item.name, structInfo(item));
        break;
      case "EnumDecl":
      case "ErrorDecl":
        enums.set(item.name, variantPayloads(item));
        break;
      case "FnDecl":
        addFn(item, null, sigs, userDrop, fns);
        break;
      case "ImplDecl": {
        const owner = implOwner(item);
        for (const m of item.members) {
          if (m.kind === "FnDecl") addFn(m, owner, sigs, userDrop, fns);
        }
        break;
      }
      case "TraitDecl":
        for (const m of item.members) {
          if (m.kind === "FnDecl") addFn(m, item.name, sigs, userDrop, fns);
        }
        break;
      default:
        break;
    }
  }
  return { structs, enums, sigs, userDrop, fns };
}
