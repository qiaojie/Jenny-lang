// ============================================================================
// desugar —— Surface → C2.1 Core（集中 walker）
// 特性模块的 desugar 钩子不启用：feature.ts 若 import 本目录，
// 而本目录再回到注册表，会成环。C2.2 的诊断不走这些钩子。
// 控制流体收成 island / branch / loop。汇合在 ownership_checker，不在这里做。
// C2.5：&&/|| 收成 branch 短路模型，?? + Diverge 收成 coalesce，
// |> 收成 pipe，raise / 标号跳转各自成节点，enum/error 负载进 model。
// C3.1：闭包带捕获表成节点；if/match/guard/for 的载荷绑定脱糖为
// 带 borrow / sel 标记的 bind 语句（借用绑定产生点，core/02 §4.3）；
// IndexExpr / PropagateExpr / OptChainExpr 分别成 index / unwrap / optional field；
// 名字解析的 opaque 链保留路径供内建签名表与枚举变体定型。
// 两遍结构：先收齐声明（结构体 / 枚举变体 / 签名 / drop），再脱糖函数体。
// ============================================================================

import { lastTypeArgs } from "../frontend/surface_ast.ts";
import { BUILTIN_ERRORS, FAULT_CODE_VARIANTS } from "../sema/builtins.ts";
import { semaNotesOf, type SemaNotes } from "../sema/sema_notes.ts";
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
  Param,
  Pattern,
  Stmt,
  StructDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type {
  BindSel,
  CoreArg,
  CoreExpr,
  CoreFn,
  CoreParam,
  CoreStmt,
  CoreType,
  DesugarResult,
  EnumInfo,
  FnSig,
  StructInfo,
  VariantInfo,
} from "./core_ast.ts";

const unknown = (): CoreType => ({ kind: "unknown" });
const opaque = (span: SourceSpan, path: readonly string[] | null = null): CoreExpr => ({
  kind: "opaque",
  path,
  span,
});

function substSurfaceType(t: TypeExpr, env: ReadonlyMap<string, TypeExpr>): TypeExpr {
  if (env.size === 0) return t;
  switch (t.kind) {
    case "TypeName": {
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
        const hit = env.get(t.path[0] ?? "");
        if (hit !== undefined) return hit;
      }
      return { ...t, segArgs: t.segArgs.map((as) => as.map((a) => substSurfaceType(a, env))) };
    }
    case "TypeNullable":
      return { ...t, inner: substSurfaceType(t.inner, env) };
    case "TypeRef":
      return { ...t, inner: substSurfaceType(t.inner, env) };
    case "TypeArray":
      return { ...t, elem: substSurfaceType(t.elem, env) };
    case "TypeSlice":
      return { ...t, elem: substSurfaceType(t.elem, env) };
    case "TypeTuple":
      return { ...t, items: t.items.map((i) => substSurfaceType(i, env)) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => substSurfaceType(p, env)),
        ret: { ...t.ret, type: substSurfaceType(t.ret.type, env) },
      };
    case "TypeResult":
      return { ...t, ok: substSurfaceType(t.ok, env) };
    default:
      return t;
  }
}

function coreType(t: TypeExpr | null, seenAliases: Set<string> = new Set()): CoreType | null {
  if (t === null) return null;
  switch (t.kind) {
    case "TypeName": {
      // impl 体内 Self 解析为宿主名（MVP 单文件，不处理模块段）
      const last = t.path[t.path.length - 1] ?? "";
      const name = t.path[0] === "Self" && selfAlias !== null && t.path.length === 1 ? selfAlias : last;
      const alias = typeAliases.get(name);
      if (alias !== undefined && alias.targets.length === 1 && !seenAliases.has(name)) {
        seenAliases.add(name);
        const args = lastTypeArgs(t).filter((a) => a.kind !== "TypeConstArg");
        const tps = alias.typeParams.filter((tp) => !tp.isConst);
        const env = new Map<string, TypeExpr>();
        tps.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        const expanded = coreType(substSurfaceType(alias.targets[0]!, env), seenAliases);
        seenAliases.delete(name);
        return expanded;
      }
      return {
        kind: "name",
        name,
        args: lastTypeArgs(t).filter((a) => a.kind !== "TypeConstArg").map((a) => coreType(a, seenAliases) ?? unknown()),
      };
    }
    case "TypeRef":
      // MVP 语义只认 heap（原 *T）；其余构造器 deferred，语义层按未知处理
      if (t.ctor === "heap" && t.inner.kind !== "TypeDyn" && t.inner.kind !== "TypeFn") {
        return { kind: "star", inner: coreType(t.inner, seenAliases) ?? unknown() };
      }
      // S1.3：heap dyn / heap fn 为堆上擦除载体——star 归 unique 存储类；
      // dyn 具体类型以 name("dyn", [trait]) 保留 trait 名供分发/检查使用
      if (t.ctor === "heap" && t.inner.kind === "TypeDyn") {
        return { kind: "star", inner: { kind: "name", name: "dyn", args: [{ kind: "name", name: t.inner.target.path.join("."), args: [] }] } };
      }
      if (t.ctor === "heap" && t.inner.kind === "TypeFn") {
        const f = t.inner;
        return { kind: "star", inner: { kind: "closure", params: f.params.map((p) => coreType(p, seenAliases) ?? unknown()), modes: f.paramModes, ret: coreType(f.ret.type, seenAliases) } };
      }
      return unknown();
    case "TypeNullable":
      return { kind: "nullable", inner: coreType(t.inner, seenAliases) ?? unknown() };
    case "TypeSlice":
      return { kind: "slice", elem: coreType(t.elem, seenAliases) ?? unknown() };
    case "TypeArray":
      return { kind: "array", elem: coreType(t.elem, seenAliases) ?? unknown() };
    case "TypeTuple":
      // 单元素圆括号是分组，不是一元组（core/01 §7；附录 A“元组 / 分组”）
      if (t.items.length === 1) return coreType(t.items[0], seenAliases);
      return { kind: "tuple", items: t.items.map((i) => coreType(i, seenAliases) ?? unknown()) };
    case "TypeFn":
      return {
        kind: "closure",
        params: t.params.map((p) => coreType(p, seenAliases) ?? unknown()),
        modes: t.paramModes,
        ret: coreType(t.ret.type, seenAliases),
      };
    case "TypeResult":
      // 类型实参位置的 T ! E：值类型按 ok 侧取（错误侧不进签名）
      return coreType(t.ok, seenAliases);
    case "TypeBrand":
    case "TypeConstArg":
      return unknown();
    case "TypeDyn":
      // S1.3：栈 dyn 胖指针=视图位（name 键 "dyn"/"mutdyn" 带 trait 名）；借用语义由检查侧承担
      return { kind: "name", name: t.mode === "mut" ? "mutdyn" : "dyn", args: [{ kind: "name", name: t.target.path.join("."), args: [] }] };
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

// 模块级脱糖上下文（desugarModule 每次调用时重置）：
//   opaquePaths：resolver 判定为非字段链的点分路径节点；
//   enumNames：枚举 / 错误名表（变体构造头的宿主名识别）；
//   selfAlias：impl 体内 Self 的宿主名。
let opaquePaths: ReadonlySet<object> = new Set();
let enumNames: Set<string> = new Set();
let selfAlias: string | null = null;
let typeAliases: Map<string, TypeAliasDecl> = new Map();
/** B-α：当前 desugar 文件的检查器注解表（随 desugarModule 入口重置，同 opaquePaths 约定） */
let curNotes: SemaNotes | null = null;

function isOpaquePath(e: Expr): boolean {
  return opaquePaths.has(e);
}

/** opaque 点分链的路径段（`String.from_str` → ["String","from_str"]） */
function opaquePath(e: Expr & { kind: "FieldExpr" }): readonly string[] | null {
  const segs: string[] = [e.name];
  let cur = e.target;
  while (cur.kind === "FieldExpr" && isOpaquePath(cur)) {
    segs.unshift(cur.name);
    cur = cur.target;
  }
  if (cur.kind === "IdentExpr") {
    segs.unshift(cur.name);
    return segs;
  }
  if (cur.kind === "SelfExpr") {
    segs.unshift("self");
    return segs;
  }
  return null;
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

// ---------------------------------------------------------------------------
// 借用绑定产生点（core/02 §4.3）：match / if is / guard is / for / val 解构
// ---------------------------------------------------------------------------

interface ProducedBind {
  readonly name: string;
  readonly borrow: "borrow" | "consume";
  readonly sel: readonly BindSel[];
  readonly span: SourceSpan;
}

/** 收集模式的全部绑定，base 为从宿主到本模式的选择前缀 */
function patternBinds(p: Pattern, base: readonly BindSel[], out: ProducedBind[]): void {
  switch (p.kind) {
    case "PatternBinding":
      out.push({
        name: p.name,
        borrow: p.mode === "own" ? "consume" : "borrow",
        sel: base.length === 0 ? [{ kind: "whole" }] : base,
        span: p.span,
      });
      return;
    case "PatternVariant": {
      // 路径 ≥2 段按枚举变体下钻；单段 record 按结构体字段、单段 tuple 按未限定变体下钻
      const last = p.type.path[p.type.path.length - 1] ?? "";
      const qualified = p.type.path.length > 1;
      if (p.tuple !== null) {
        p.tuple.forEach((sub, i) =>
          patternBinds(sub, [...base, { kind: "variantIndex", variant: last, index: i }], out),
        );
      }
      if (p.record !== null) {
        for (const f of p.record) {
          const seg: BindSel = qualified
            ? { kind: "variantField", variant: last, field: f.name }
            : { kind: "variantField", variant: "", field: f.name };
          if (f.pattern === null) {
            out.push({ name: f.name, borrow: f.mode === "own" ? "consume" : "borrow", sel: [...base, seg], span: f.span });
          } else {
            patternBinds(f.pattern, [...base, seg], out);
          }
        }
      }
      return;
    }
    case "PatternSome":
      patternBinds(p.inner, [...base, { kind: "some" }], out);
      return;
    case "PatternOk":
      patternBinds(p.inner, [...base, { kind: "ok" }], out);
      return;
    case "PatternErr":
      patternBinds(p.inner, [...base, { kind: "err" }], out);
      return;
    default:
      return;
  }
}

function bindStmt(b: ProducedBind, host: CoreExpr): CoreStmt {
  return {
    kind: "bind",
    name: b.name,
    mutable: false,
    consuming: false,
    borrow: b.borrow,
    host,
    sel: b.sel,
    ty: null,
    init: opaque(b.span),
    span: b.span,
  };
}

/** 含消费绑定时按 F3 前置一条 own 宿主语句（被匹配值整体置 Moved） */
function ownHostStmt(binds: readonly ProducedBind[], host: CoreExpr, span: SourceSpan): CoreStmt[] {
  return binds.some((b) => b.borrow === "consume")
    ? [{ kind: "expr", expr: { kind: "own", inner: host, span }, span }]
    : [];
}

type ProducedBindWithHost = ProducedBind & { hostExpr: CoreExpr };

/** 条件中的 `x is P`（含 `&&` 链与分组）：每条 IsTestExpr 的 target 即宿主 */
function collectCond(cond: Expr, out: ProducedBindWithHost[]): void {
  switch (cond.kind) {
    case "IsTestExpr": {
      const host = desugarExpr(cond.target);
      const local: ProducedBind[] = [];
      patternBinds(cond.pattern, [], local);
      for (const b of local) out.push({ ...b, hostExpr: host });
      return;
    }
    case "BinaryExpr":
      if (cond.op === "&&") {
        collectCond(cond.left, out);
        collectCond(cond.right, out);
      }
      return;
    case "GroupExpr":
      collectCond(cond.inner, out);
      return;
    default:
      return;
  }
}

// ---------------------------------------------------------------------------
// 窄化锁（core/02 §4.3 F8）：`p != null` / `p == null` 在真 / 假侧锁住被窄化
// 位置。事实按条件真假分侧收集；&& 真侧并集 / 假侧交集，|| 反之。
// ---------------------------------------------------------------------------

function narrowPlace(e: Expr): Expr | null {
  switch (e.kind) {
    case "IdentExpr":
    case "FieldExpr":
    case "IndexExpr":
    case "OptChainExpr":
    case "SelfExpr":
      return e;
    case "GroupExpr":
      return narrowPlace(e.inner);
    default:
      return null;
  }
}

function narrowHosts(cond: Expr): { t: Expr[]; f: Expr[] } {
  const none = { t: [] as Expr[], f: [] as Expr[] };
  switch (cond.kind) {
    case "BinaryExpr": {
      if (cond.op === "&&" || cond.op === "||") {
        const l = narrowHosts(cond.left);
        const r = narrowHosts(cond.right);
        return cond.op === "&&"
          ? { t: [...l.t, ...r.t], f: [...l.f.filter((e) => r.f.includes(e))] }
          : { t: [...l.t.filter((e) => r.t.includes(e))], f: [...l.f, ...r.f] };
      }
      if (cond.op === "!=" || cond.op === "==") {
        const p =
          cond.left.kind === "NullExpr" ? narrowPlace(cond.right)
          : cond.right.kind === "NullExpr" ? narrowPlace(cond.left)
          : null;
        if (p === null) return none;
        return cond.op === "!=" ? { t: [p], f: [] } : { t: [], f: [p] };
      }
      return none;
    }
    case "GroupExpr":
      return narrowHosts(cond.inner);
    case "UnaryExpr":
      if (cond.op === "!") {
        const inner = narrowHosts(cond.operand);
        return { t: inner.f, f: inner.t };
      }
      return none;
    default:
      return none;
  }
}

let narrowSeq = 0;
function narrowBind(e: Expr): ProducedBindWithHost {
  return {
    name: `__narrow_${narrowSeq++}`,
    borrow: "borrow",
    sel: [{ kind: "whole" }],
    span: e.span,
    hostExpr: desugarExpr(e),
  };
}

function buildBindStmts(binds: readonly ProducedBindWithHost[]): CoreStmt[] {
  const stmts: CoreStmt[] = [];
  const consumed = new Set<CoreExpr>();
  for (const b of binds) {
    if (b.borrow === "consume" && !consumed.has(b.hostExpr)) {
      consumed.add(b.hostExpr);
      stmts.push({ kind: "expr", expr: { kind: "own", inner: b.hostExpr, span: b.span }, span: b.span });
    }
    stmts.push(bindStmt(b, b.hostExpr));
  }
  return stmts;
}

/** is 条件绑定 + 窄化锁：返回真侧 / 假侧绑定语句（借用绑定产生点，core/02 §4.3） */
function isBindStmts(cond: Expr): { trueStmts: CoreStmt[]; falseStmts: CoreStmt[] } {
  const binds: ProducedBindWithHost[] = [];
  collectCond(cond, binds);
  const { t, f } = narrowHosts(cond);
  for (const e of t) binds.push(narrowBind(e));
  const falseBinds = f.map(narrowBind);
  return { trueStmts: buildBindStmts(binds), falseStmts: buildBindStmts(falseBinds) };
}

export function desugarExpr(e: Expr): CoreExpr {
  switch (e.kind) {
    case "LiteralExpr":
      return { kind: "literal", lit: e.litKind, span: e.span };
    case "NullExpr":
      return { kind: "literal", lit: "null", span: e.span };
    case "ResultExpr":
      return { kind: "literal", lit: "other", span: e.span };
    case "IdentExpr":
      return { kind: "ident", name: e.name, span: e.span };
    case "SelfExpr":
      return { kind: "self", span: e.span };
    case "ErrorExpr":
      return opaque(e.span);
    case "GroupExpr":
      return desugarExpr(e.inner);
    case "OwnExpr":
      return { kind: "own", inner: desugarExpr(e.inner), span: e.span };
    case "UnaryExpr":
      if (e.op === "-" || e.op === "~") {
        return { kind: "seq", exprs: [desugarExpr(e.operand)], op: e.op, span: e.span };
      }
      return desugarExpr(e.operand);
    case "AwaitExpr":
    case "OldExpr":
      return desugarExpr(e.inner);
    case "PropagateExpr":
      return { kind: "unwrap", inner: desugarExpr(e.inner), span: e.span };
    case "CastExpr":
      return desugarExpr(e.target);
    case "TypeQueryExpr":
      return { kind: "literal", lit: "int", span: e.span };
    case "OptChainExpr":
      return { kind: "field", target: desugarExpr(e.target), name: e.name, optional: true, span: e.span };
    case "FieldExpr":
      // 名字解析判定为模块成员 / 变体 / 关联成员 / 值声明 / 外部路径的点分链去糖为 opaque 引用
      // （与原 PathExpr 一致），只有字段链才是对值根的字段访问（路径提案 §3.3）
      if (isOpaquePath(e)) return opaque(e.span, opaquePath(e));
      return { kind: "field", target: desugarExpr(e.target), name: e.name, optional: false, span: e.span };
    case "IndexExpr":
      return { kind: "index", target: desugarExpr(e.target), index: desugarExpr(e.index), span: e.span };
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
      if (e.op === ".." || e.op === "..=") {
        return {
          kind: "struct",
          typeName: e.op === ".." ? "Range" : "RangeInclusive",
          fields: [left, right],
          span: e.span,
        };
      }
      return { kind: "seq", exprs: [left, right], op: e.op, span: e.span };
    }
    case "IsTestExpr":
      return desugarExpr(e.target);
    case "TupleExpr":
      return seq(e.span, e.items.map(desugarExpr));
    case "ArrayLitExpr":
      return {
        kind: "arrlit",
        len: null,
        elem: null,
        fill: null,
        items: e.items.map(desugarExpr),
        span: e.span,
      };
    case "CallExpr":
      return {
        kind: "call",
        callee: desugarExpr(e.callee),
        args: e.args.map(
          (a): CoreArg => ({ mode: a.mode, expr: desugarExpr(a.value), span: a.span }),
        ),
        span: e.span,
      };
    case "ConstructExpr": {
      if (e.head.kind === "RecordHead" && e.init.kind === "FieldInits") {
        const path = e.head.type.path;
        const tn =
          path.length >= 2 && enumNames.has(path[path.length - 2])
            ? path[path.length - 2]
            : (path[path.length - 1] ?? "");
        return { kind: "struct", typeName: tn, fields: fieldExprs(e.init.items), span: e.span };
      }
      if (e.head.kind === "ArrayHead") {
        // S2.1b-2 N1：`[n]T { … }` 数组构造保型到 Core，定型为 array<elem>
        return {
          kind: "arrlit",
          len: desugarExpr(e.head.len),
          elem: coreType(e.head.elem) ?? { kind: "unknown" },
          fill: e.init.kind === "FillInit" ? desugarExpr(e.init.value) : null,
          items: e.init.kind === "FillInit" ? [] : initExprs(e.init),
          span: e.span,
        };
      }
      return seq(e.span, initExprs(e.init));
    }
    case "NewExpr": {
      const op = e.operand;
      // new heap 记录构造：沿用分配节点（原 heap T{...}）；其余为操作数求值（own 照常移交）
      if (e.head.ctor === "heap" && op.kind === "ConstructExpr" && op.head.kind === "RecordHead" && op.init.kind === "FieldInits") {
        return { kind: "alloc", typeName: op.head.type.path[op.head.type.path.length - 1] ?? "", fields: fieldExprs(op.init.items), span: e.span };
      }
      // S2.1：`new stack [n]T { fill: v }` 脱糖为帧栈分配节点（len / fill 求值次序同规范 §2.5）
      if (e.head.ctor === "stack" && op.kind === "ConstructExpr" && op.head.kind === "ArrayHead" && op.init.kind === "FillInit") {
        return {
          kind: "stackalloc",
          len: desugarExpr(op.head.len),
          fill: desugarExpr(op.init.value),
          elem: coreType(op.head.elem) ?? { kind: "unknown" },
          span: e.span,
        };
      }
      // 复验 Minor1：`new stack` 的非合法操作数已被 E0309 拦截——脱糖为 opaque
      // （不可证值），避免操作数的 seq 再连带出 E0207 噪声
      if (e.head.ctor === "stack") return { kind: "opaque", path: null, span: e.span };
      const parts = [...e.options.map((o) => desugarExpr(o.value)), desugarExpr(op)];
      // 非 heap/stack 类型头（gc / shared / handle / arena，deferred）不折叠单元素 seq：
      // 结果是该构造器的引用，不是操作数的值；seq 的类型为未知，按 Q4 不报。
      if (e.head.ctor !== "heap") return { kind: "seq", exprs: parts, span: e.span };
      // R5-B10：`new heap` 的操作数是消费位——即便无选项也不折叠单元素 seq，
      // 否则 `return new heap h` 退化为裸 `h` 被当合法移出，漏掉隐式移动检查（jrt 实为 rt.box 复制→DOUBLE_DROP）
      return { kind: "seq", exprs: parts, span: e.span };
    }
    case "IfExpr": {
      const { trueStmts, falseStmts } = isBindStmts(e.cond);
      const arms: CoreStmt[][] = [[...trueStmts, ...armStmts(e.then)]];
      if (e.elseBranch !== null) arms.push([...falseStmts, ...armStmts(e.elseBranch)]);
      return { kind: "branch", cond: desugarExpr(e.cond), arms, fallthrough: e.elseBranch === null, span: e.span };
    }
    case "MatchExpr": {
      const scrut = desugarExpr(e.scrutinee);
      return {
        kind: "branch",
        fallthrough: false,
        cond: scrut,
        arms: e.arms.map((arm) => {
          const binds: ProducedBind[] = [];
          patternBinds(arm.pattern, [], binds);
          const head: CoreStmt[] = [...ownHostStmt(binds, scrut, arm.pattern.span), ...binds.map((b) => bindStmt(b, scrut))];
          const body = armStmts(arm.body);
          if (arm.guard === null) return [...head, ...body];
          return [...head, { kind: "expr", expr: desugarExpr(arm.guard), span: arm.guard.span }, ...body];
        }),
        span: e.span,
      };
    }
    case "PipeExpr": {
      // `x |> f(a, _, b)`：`_` 占位是 left 在最终实参表中的下标（无占位为 0）。
      // 不能降为普通调用——left 的消费模式由被调形参（own/mut/默认）决定，
      // 签名在检查器侧才可见；保持 pipe 节点，各消费者按契约解释
      const at = e.args.findIndex((a) => a.value === null);
      return {
        kind: "pipe",
        left: desugarExpr(e.left),
        at: at >= 0 ? at : 0,
        callee: desugarExpr(e.callee),
        args: e.args
          .filter((a) => a.value !== null)
          .map((a): CoreArg => ({ mode: null, expr: desugarExpr(a.value!), span: a.span })),
        span: e.span,
      };
    }
    case "CatchExpr": {
      const body = armStmts(e.body);
      if (e.binder !== null) {
        // catch 绑定持有错误值（owning 绑定，非借用）
        body.unshift({
          kind: "bind",
          name: e.binder,
          mutable: false,
          consuming: false,
          borrow: null,
          host: null,
          sel: null,
          ty: null,
          init: opaque(e.span),
          span: e.span,
        });
      }
      return {
        kind: "branch",
        cond: desugarExpr(e.inner),
        arms: [body],
        fallthrough: true,
        span: e.span,
      };
    }
    case "ClosureExpr": {
      const captures = e.captures.map((c) => ({
        name: c.name,
        mode: c.mode,
        init: c.init !== null ? desugarExpr(c.init) : null,
        span: c.span,
      }));
      const params: CoreParam[] = e.params.map((p) => ({
        name: p.name,
        isSelf: p.isSelf,
        mode: p.mode,
        ty: coreType(p.type),
        span: p.span,
      }));
      const cbody = armStmts(e.body);
      // S2.1b-2 O3：尾表达式脱糖为 `return e`，逃逸检查与显式 return 同口径
      // （箭头 `=> e` 与块尾值同规则：块尾 expr 语句改写为 return 语句）
      const clast = cbody[cbody.length - 1];
      if (clast !== undefined && clast.kind === "expr") {
        cbody[cbody.length - 1] = { kind: "return", value: clast.expr, span: clast.span };
      } else if (clast !== undefined && clast.kind === "block") {
        const inner = clast.stmts as CoreStmt[];
        const l2 = inner[inner.length - 1];
        if (l2 !== undefined && l2.kind === "expr") {
          inner[inner.length - 1] = { kind: "return", value: l2.expr, span: l2.span };
        }
      }
      return {
        kind: "closure",
        captures,
        params,
        ret: coreType(e.ret !== null ? e.ret.type : null),
        body: cbody,
        span: e.span,
      };
    }
    case "SpinExpr": {
      const arms: CoreStmt[][] = [armStmts(e.then)];
      if (e.elseBranch !== null) arms.push(armStmts(e.elseBranch));
      const cond = e.cond !== null ? desugarExpr(e.cond) : { kind: "literal" as const, lit: "other" as const, span: e.span };
      return { kind: "branch", cond, arms, fallthrough: e.elseBranch === null, span: e.span };
    }
    default:
      return opaque(e.span);
  }
}

function desugarBlock(b: Block): Extract<CoreStmt, { kind: "block" }> {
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
            borrow: null,
            host: null,
            sel: null,
            ty: coreType(s.typeAnn),
            init,
            span: s.span,
          },
        ];
      }
      // 解构绑定（`val (a, b) = pair` / `val E.V(f) = x`）：先求值 init，再按 sel 下钻绑定
      const binds: ProducedBind[] = [];
      patternBinds(s.pattern, [], binds);
      if (binds.length === 0) return [{ kind: "expr", expr: init, span: s.span }];
      const out: CoreStmt[] = [{ kind: "expr", expr: init, span: s.span }];
      for (const b of binds) out.push(bindStmt(b, init));
      return out;
    }
    case "VarStmt":
      return [
        {
          kind: "bind",
          name: s.name,
          mutable: true,
          consuming: false,
          borrow: null,
          host: null,
          sel: null,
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
          op: s.op,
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
      return [{ kind: "expr", expr: { kind: "own", inner: desugarExpr(s.target), drop: true, span: s.span }, span: s.span }];
    case "YieldStmt":
    case "ExprStmt":
      return [{ kind: "expr", expr: desugarExpr(s.kind === "ExprStmt" ? s.expr : s.value), span: s.span }];
    case "GuardStmt": {
      const { trueStmts } = isBindStmts(s.cond);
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
        ...trueStmts,
      ];
    }
    case "WhileStmt": {
      const { trueStmts } = isBindStmts(s.cond);
      const inner = desugarBlock(s.body);
      return [
        {
          kind: "expr",
          expr: {
            kind: "loop",
            cond: desugarExpr(s.cond),
            body: [{ kind: "block", stmts: [...trueStmts, ...inner.stmts], span: inner.span }],
            label: s.label,
            iter: null,
            span: s.span,
          },
          span: s.span,
        },
      ];
    }
    case "ForStmt": {
      // B-α：iter fn 调用作源时宿主归一化为接收者——ownership 按 `v` 而非整颗 `v.enumerate()` 判借用
      const iterSrc: Expr =
        curNotes?.forIter.get(s) !== undefined && s.iter.kind === "CallExpr" && s.iter.callee.kind === "FieldExpr"
          ? s.iter.callee.target
          : s.iter;
      const iterExpr = desugarExpr(iterSrc);
      const binds: CoreStmt[] = [];
      const isRange = s.iter.kind === "BinaryExpr" && (s.iter.op === ".." || s.iter.op === "..=");
      if (isRange) {
        // 区间迭代：下标为 i64 按值绑定（非借用）
        binds.push({
          kind: "bind",
          name: s.item,
          mutable: false,
          consuming: false,
          borrow: null,
          host: null,
          sel: null,
          ty: { kind: "name", name: "i64", args: [] },
          init: opaque(s.span),
          span: s.span,
        });
      } else if (s.second === null) {
        binds.push({
          kind: "bind",
          name: s.item,
          mutable: false,
          consuming: false,
          borrow: s.itemMode === "own" ? "consume" : "borrow",
          host: iterExpr,
          sel: [{ kind: "elem" }],
          ty: coreType(s.itemType),
          init: opaque(s.span),
          span: s.span,
        });
      } else {
        // 双绑定 `for i, x in c.enumerate()`：下标恒为按值绑定（core/02 §4.5）
        binds.push({
          kind: "bind",
          name: s.item,
          mutable: false,
          consuming: false,
          borrow: null,
          host: null,
          sel: null,
          ty: coreType(s.itemType) ?? { kind: "name", name: "i64", args: [] },
          init: opaque(s.span),
          span: s.span,
        });
        binds.push({
          kind: "bind",
          name: s.second,
          mutable: false,
          consuming: false,
          borrow: s.secondMode === "own" ? "consume" : "borrow",
          host: iterExpr,
          sel: [{ kind: "elem" }],
          ty: coreType(s.secondType),
          init: opaque(s.span),
          span: s.span,
        });
      }
      const inner = desugarBlock(s.body);
      return [
        {
          kind: "expr",
          expr: {
            kind: "loop",
            cond:
              s.iterMode === "own"
                ? { kind: "own", inner: iterExpr, span: s.iter.span }
                : iterExpr,
            body: [{ kind: "block", stmts: [...binds, ...inner.stmts], span: inner.span }],
            label: s.label,
            iter: iterExpr,
            span: s.span,
          },
          span: s.span,
        },
      ];
    }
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
    typeParams: d.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name),
    fields: d.members
      .filter((m) => m.kind === "FieldDecl")
      .map((m) => ({ name: m.name, ty: coreType(m.type) ?? unknown() })),
  };
}

/** 变体表：tuple 负载逐个类型，record 负载取字段类型并记录字段名 */
function variantInfos(d: EnumDecl | ErrorDecl): VariantInfo[] {
  return d.variants.map((v) => {
    if (v.tuplePayload !== null) {
      return { name: v.name, payload: v.tuplePayload.map((t) => coreType(t) ?? unknown()), fieldNames: null };
    }
    if (v.recordPayload !== null) {
      return {
        name: v.name,
        payload: v.recordPayload.map((f) => coreType(f.type) ?? unknown()),
        fieldNames: v.recordPayload.map((f) => f.name),
      };
    }
    return { name: v.name, payload: [], fieldNames: null };
  });
}

function implOwner(d: ImplDecl): string | null {
  if (d.forType !== null) return typeNameOf(d.forType);
  return d.target.path[d.target.path.length - 1] ?? null;
}

/** 第 1 遍：登记签名与 drop（不看函数体） */
function registerSig(
  fn: FnDecl,
  owner: string | null,
  sigs: Map<string, FnSig>,
  operators: Map<string, string>,
  userDrop: Set<string>,
): void {
  const prevAlias = selfAlias;
  selfAlias = owner;
  try {
    const params: CoreParam[] = fn.params.map((p) => ({
      name: p.name,
      isSelf: p.isSelf,
      mode: p.mode,
      ty: p.isSelf && owner !== null ? { kind: "name", name: owner, args: [] } : coreType(p.type),
      span: p.span,
    }));
    const ret = coreType(fn.ret !== null ? fn.ret.type : null);
    sigs.set(owner !== null ? `${owner}.${fn.name}` : fn.name, {
      typeParams: fn.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name),
      params,
      ret,
    });
    if (owner !== null) {
      for (const a of fn.attrs) {
        if (a.name === "operator" && a.args.length === 1) {
          const raw = a.args[0]?.text ?? "";
          if (raw.startsWith('"') && raw.endsWith('"')) {
            const op = raw.slice(1, -1);
            operators.set(`${owner}.${op}.${params.length}`, `${owner}.${fn.name}`);
          }
        }
      }
    }
    const isDrop = owner !== null && fn.name === "drop" && params[0]?.isSelf === true && params[0]?.mode === "own";
    if (isDrop && owner !== null) userDrop.add(owner);
  } finally {
    selfAlias = prevAlias;
  }
}

/** 第 2 遍：脱糖函数体 */
function pushFn(fn: FnDecl, owner: string | null, ownerTypeParams: readonly TypeParam[], fns: CoreFn[]): void {
  if (fn.body === null) return;
  const prevAlias = selfAlias;
  selfAlias = owner;
  try {
    const params: CoreParam[] = fn.params.map((p) => ({
      name: p.name,
      isSelf: p.isSelf,
      mode: p.mode,
      ty: p.isSelf && owner !== null ? { kind: "name", name: owner, args: [] } : coreType(p.type),
      span: p.span,
    }));
    const isDrop = owner !== null && fn.name === "drop" && params[0]?.isSelf === true && params[0]?.mode === "own";
    const allTps = [...ownerTypeParams, ...fn.typeParams].filter((tp) => !tp.isConst);
    const typeParamBounds: Record<string, string[]> = {};
    for (const tp of allTps) {
      const bs = (tp.bounds ?? [])
        .filter((b): b is TypeName => b.kind === "TypeName")
        .map((b) => b.path[b.path.length - 1] ?? "");
      if (bs.includes("Ord") && !bs.includes("Eq")) bs.push("Eq");
      if (bs.length > 0) typeParamBounds[tp.name] = bs;
    }
    fns.push({
      name: fn.name,
      owner,
      isDrop,
      typeParams: allTps.map((tp) => tp.name),
      typeParamBounds,
      params,
      ret: coreType(fn.ret !== null ? fn.ret.type : null),
      body: desugarBlock(fn.body),
      span: fn.span,
    });
  } finally {
    selfAlias = prevAlias;
  }
}

/**
 * @param opaque 名字解析判定为非字段链的点分路径节点（resolver 输出）；desugar 期间生效
 * @param externalDecls 同干 .jni 蓝图与跨模块导入的声明 AST（仅参与第 1 遍类型/签名收集，不脱糖其函数体）
 */
export function desugarModule(
  file: ModuleFile,
  opaque: ReadonlySet<object> = new Set(),
  externalDecls: readonly ModuleFile[] = [],
): DesugarResult {
  opaquePaths = opaque;
  enumNames = new Set();
  selfAlias = null;
  typeAliases = new Map();
  // B-α：iter 调用作 for 源的注解——宿主归一化为接收者表达式（`v.enumerate()` → `v`）
  curNotes = semaNotesOf(file);
  for (const mod of [...externalDecls, file]) {
    for (const item of mod.items) {
      if (item.kind === "TypeAliasDecl") typeAliases.set(item.name, item);
    }
  }
  const structs = new Map<string, StructInfo>();
  const enums = new Map<string, EnumInfo>();
  const sigs = new Map<string, FnSig>();
  const operators = new Map<string, string>();
  const userDrop = new Set<string>();
  const fns: CoreFn[] = [];
  const tParam: CoreType = { kind: "name", name: "T", args: [] };
  structs.set("Range", {
    name: "Range",
    typeParams: ["T"],
    fields: [{ name: "start", ty: tParam }, { name: "end", ty: tParam }],
  });
  structs.set("RangeInclusive", {
    name: "RangeInclusive",
    typeParams: ["T"],
    fields: [{ name: "start", ty: tParam }, { name: "end", ty: tParam }],
  });
  enums.set("Ordering", {
    name: "Ordering",
    typeParams: [],
    variants: [
      { name: "Less", payload: [], fieldNames: null },
      { name: "Equal", payload: [], fieldNames: null },
      { name: "Greater", payload: [], fieldNames: null },
    ],
  });
  enumNames.add("Ordering");
  enums.set("FaultCode", {
    name: "FaultCode",
    typeParams: [],
    variants: FAULT_CODE_VARIANTS.map((v) => ({ name: v, payload: [], fieldNames: null })),
  });
  enumNames.add("FaultCode");
  enums.set("SlotPut", {
    name: "SlotPut",
    typeParams: ["T"],
    variants: [
      { name: "Placed", payload: [{ kind: "name", name: "i64", args: [] }], fieldNames: null },
      { name: "Full", payload: [tParam], fieldNames: null },
    ],
  });
  enumNames.add("SlotPut");
  for (const err of BUILTIN_ERRORS) {
    enums.set(err.name, {
      name: err.name,
      typeParams: [],
      variants: err.variants.map((v) => ({ name: v, payload: [], fieldNames: null })),
      isError: true,
    });
    enumNames.add(err.name);
  }
  // 第 1 遍：类型与签名（先扫外部/蓝图声明，再扫当前文件，使当前文件同名定义优先）
  for (const mod of [...externalDecls, file]) {
    const modPath = mod.module !== null ? mod.module.path.join(".") : null;
    const modShort =
      mod.module !== null
        ? (mod.module.path[mod.module.path.length - 1] ?? null)
        : (mod.span.file.replace(/.*[\\/]/, "").replace(/\.(jni|jn)$/, "") || null);
    for (const item of mod.items) {
      switch (item.kind) {
        case "StructDecl":
          structs.set(item.name, structInfo(item));
          break;
        case "EnumDecl":
        case "ErrorDecl":
          enums.set(item.name, {
            name: item.name,
            typeParams: item.kind === "EnumDecl" ? item.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name) : [],
            variants: variantInfos(item),
            isError: item.kind === "ErrorDecl",
          });
          enumNames.add(item.name);
          break;
        case "FnDecl":
          registerSig(item, null, sigs, operators, userDrop);
          if (mod !== file && modShort !== null && modShort !== "") {
            registerSig(item, modShort, sigs, operators, userDrop);
          }
          if (mod !== file && modPath !== null && modPath !== "" && modPath !== modShort) {
            registerSig(item, modPath, sigs, operators, userDrop);
          }
          break;
        case "ImplDecl": {
          const owner = implOwner(item);
          for (const m of item.members) {
            if (m.kind === "FnDecl") registerSig(m, owner, sigs, operators, userDrop);
          }
          break;
        }
        case "TraitDecl":
          for (const m of item.members) {
            if (m.kind === "FnDecl") registerSig(m, item.name, sigs, operators, userDrop);
          }
          break;
        default:
          break;
      }
    }
  }
  // 第 2 遍：函数体
  for (const item of file.items) {
    switch (item.kind) {
      case "FnDecl":
        pushFn(item, null, [], fns);
        break;
      case "ImplDecl": {
        const owner = implOwner(item);
        for (const m of item.members) {
          if (m.kind === "FnDecl") pushFn(m, owner, item.typeParams, fns);
        }
        break;
      }
      case "TraitDecl":
        for (const m of item.members) {
          if (m.kind === "FnDecl") pushFn(m, item.name, item.typeParams, fns);
        }
        break;
      default:
        break;
    }
  }
  return { structs, enums, sigs, operators, userDrop, fns };
}
