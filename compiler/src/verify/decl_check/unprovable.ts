// decl_check/unprovable.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { type Expr, type FnDecl, type TypeExpr, NON_CHILD_KEYS, lastTypeArgs } from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { GATED_CTOR_OWNER, gatedOwnerOfHost, probing, skip } from "../skip_audit.ts";
import { identName, nomName } from "../../sema/type_names.ts";
import { DEFERRED_HOSTS } from "../../sema/predicates.ts";
import { E0348, E0345, E0344 } from "./codes.ts";
import { siteOf, candHeadsOpt, OPAQUE, NUMERIC_WANTS, substTypeParams, nameTy, exprShellOf } from "./type_utils.ts";
import { assocTraitLookup } from "./decl_index.ts";
import {
  onResolvedModule,
  effect,
  errReportedAt,
  diag,
  gatedBy,
  containsDeferredTy,
  deferredOwnerIn,
  DEFERRED_CTORS,
  hostVisible,
  memberVisible,
  isExternalType,
  commitExtOpaque,
  extOpaqueTy,
  okWant,
  expandTypeAlias,
  knownName,
  writeCallInst,
  putCallCallee,
  reportUndetInst,
  tyNoteKey,
  extSourceOf,
  type DeclCheckCtx,
} from "./context.ts";
import { showType, commitTy } from "./ctfe.ts";
import { literalOnly, scalarLiteralOnly, literalValued } from "./literals.ts";
import { compat } from "./compat.ts";
import { instantiateSig } from "./operators.ts";
import { typeNameCallee, sigOf } from "./call_sig.ts";
import { abstractBoundsOf } from "./bounds.ts";
import { synth, resolveExprType, closureBodyEnv, shellArmEnv, blockDiverges } from "./synth.ts";

/**
 * S2.1b-4 第 3 步：成员访问 / 调用的宿主（接收者）解析不出时的归因——外部成员（surface/02 §7 第 7 条）、门禁内、
 * 名字未声明（E0347 已报）各记一类 `skip`；都不是则 E0348（core/01 §1.4 第 5 条），不再放行
 */
export const unresolvedHost = (dc: DeclCheckCtx, target: Expr, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan, what: string): void => {
  // 蓝图可用的模块上解析不出的宿主不是外部成员（D48）：直接落到末尾的 E0348
  const pr0 = probeRef(dc, target, env);
    const pr = pr0 === "external" && onResolvedModule(dc, target) ? null : pr0;
  if (pr === "external") { skip("E0339", "external", siteOf(span)); return; }
  // 限定路径的首段是导入路径里的段名（`std.io`、`geo.shapes`）：模块路径，成员在外部模块里（surface/02 §7 第 7 条）
  let root: Expr = target;
    while (root.kind === "FieldExpr") root = root.target;
    if (root.kind === "IdentExpr" && !env.has(root.name) && dc.in.importPathSegs.has(root.name) && !onResolvedModule(dc, target)) { skip("E0339", "external", siteOf(span)); return; }
  if (pr === "gated") { skip("E0339", "gated", `${siteOf(span)} [${dc.state.lastGatedOwner}]`); effect(() => dc.ledger.gatedPending.push({ span: target.span, where: what })); return; }
  if (errReportedAt(dc, target.span) || errReportedAt(dc, span)) { skip("E0339", "reported", siteOf(span)); return; }
    diag(dc, E0348, `${what}：类型在本位置推不出（检查器能力缺口）`, span);
};

export const probeRef = (dc: DeclCheckCtx, root: Expr, rootEnv: ReadonlyMap<string, TypeExpr>): "external" | "reported" | "gated" | null => {
  const prMemo = dc.state.extentMemo?.probeRef ?? null;
  if (prMemo !== null && root.kind === "BinaryExpr" && exprShellOf(root) === null) {
    const hit = prMemo.get(root);
    if (hit !== undefined && hit.env === rootEnv && hit.envSize === rootEnv.size) {
      if (hit.verdict === "gated") dc.state.lastGatedOwner = hit.gatedOwner;
      return hit.verdict;
    }
    // 设计卡 P4 / FC-R4A-8：对非壳 BinaryExpr 链显式后序自底向上计算并缓存归因，消除带错深链 O(N^2) 重扫
    type BinPrFrame =
      | { readonly tag: "visit"; readonly e: Expr }
      | { readonly tag: "bin_right"; readonly e: Extract<Expr, { kind: "BinaryExpr" }> }
      | { readonly tag: "bin_done"; readonly e: Extract<Expr, { kind: "BinaryExpr" }> };
    const bStack: BinPrFrame[] = [{ tag: "visit", e: root }];
    let lastVerdict: "external" | "reported" | "gated" | null = null;
    while (bStack.length > 0) {
      const f = bStack.pop()!;
      if (f.tag === "visit") {
        if (f.e.kind === "BinaryExpr" && exprShellOf(f.e) === null) {
          const cached = prMemo.get(f.e);
          if (cached !== undefined && cached.env === rootEnv && cached.envSize === rootEnv.size) {
            if (cached.verdict === "gated") dc.state.lastGatedOwner = cached.gatedOwner;
            lastVerdict = cached.verdict;
            continue;
          }
          bStack.push({ tag: "bin_right", e: f.e }, { tag: "visit", e: f.e.left });
        } else {
          lastVerdict = probeRefUncached(dc, f.e, rootEnv);
        }
        continue;
      }
      if (f.tag === "bin_right") {
        if (lastVerdict !== null) {
          prMemo.set(f.e, { env: rootEnv, envSize: rootEnv.size, verdict: lastVerdict, gatedOwner: dc.state.lastGatedOwner });
          continue;
        }
        bStack.push({ tag: "bin_done", e: f.e }, { tag: "visit", e: f.e.right });
        continue;
      }
      prMemo.set(f.e, { env: rootEnv, envSize: rootEnv.size, verdict: lastVerdict, gatedOwner: dc.state.lastGatedOwner });
    }
    return lastVerdict;
  }
  return probeRefUncached(dc, root, rootEnv);
};

const probeRefUncached = (dc: DeclCheckCtx, root: Expr, rootEnv: ReadonlyMap<string, TypeExpr>): "external" | "reported" | "gated" | null => {
  const nameResolvable = (x: Expr & { kind: "IdentExpr" }, env: ReadonlyMap<string, TypeExpr>): boolean => {
    const n = identName(x); // 声明表按唯一名登记；局部绑定与常量形参按源码名
    return env.has(x.name) || dc.state.ctx.constParams.has(x.name) || dc.in.idx.constDecls.has(n) || dc.in.idx.statics.has(n) || dc.in.idx.fns.has(n) ||
      dc.in.idx.structs.has(n) || dc.in.idx.enums.has(n) || dc.in.idx.traits.has(n) || dc.in.idx.typeAliases.has(n) || dc.in.idx.typeSets.has(n);
  };
  let verdict: "external" | "reported" | "gated" | null = null;
  // 设计卡 §3.6（D139）：显式栈遍历替代递归 walk，避免深层表达式树截断或爆栈
  const stack: { readonly expr: Expr; readonly env: ReadonlyMap<string, TypeExpr> }[] = [{ expr: root, env: rootEnv }];
  while (stack.length > 0 && verdict === null) {
    const { expr: x, env } = stack.pop()!;
    if (x.kind === "LiteralExpr") continue;
    if (x.kind === "InterpStringExpr") {
      for (const s of x.slots) stack.push({ expr: s, env });
      continue;
    }
    // deferred 表达式节点已由 feature_gate 报 E0109，不级联 E0348；普通泛型 `@spin if` 与 `const {}` 已放开
    if ((x.kind === "SpinExpr" && x.form !== "if") || x.kind === "AwaitExpr") {
      verdict = gatedBy(dc, x.kind === "AwaitExpr" ? "S3.4" : "S3.5");
      break;
    }
    if (x.kind === "SpinExpr" && x.form === "if") {
      // 跳过谓词条件中的类型形参目标，只检视两臂尾值
      if (x.elseBranch !== null) {
        if (x.elseBranch.kind === "Block") {
          if (x.elseBranch.tail !== null) stack.push({ expr: x.elseBranch.tail, env });
        } else {
          stack.push({ expr: x.elseBranch, env });
        }
      }
      if (x.then.tail !== null) stack.push({ expr: x.then.tail, env });
      continue;
    }
    if (x.kind === "IdentExpr") {
      // 延迟域宿主（ThreadLocal/锁族……）：resolver 放行但特性未放开 → gated
      if (DEFERRED_HOSTS.has(x.name)) { verdict = gatedBy(dc, gatedOwnerOfHost(x.name)); break; }
      // 值位未知名：已导入→external（导入表声明了它）；否则 E0347 域
      if (!nameResolvable(x, env)) { verdict = dc.in.importedNames.has(x.name) || dc.in.importPathSegs.has(x.name) ? "external" : "reported"; break; }
      // 绑定类型落在延迟域（`shared T`、`static c: FiberLocal<i64>`）→ gated
      const bt = env.get(x.name) ?? dc.in.idx.statics.get(identName(x))?.type;
      if (bt !== undefined && bt !== null && containsDeferredTy(bt)) verdict = gatedBy(dc, deferredOwnerIn(bt) ?? "S3.3–S4.1");
      continue;
    }
    if (x.kind === "FieldExpr") {
      if (x.target.kind === "IdentExpr") {
        if (DEFERRED_HOSTS.has(x.target.name)) { verdict = gatedBy(dc, gatedOwnerOfHost(x.target.name)); break; }
        if (!nameResolvable(x.target, env)) { verdict = dc.in.importedNames.has(x.target.name) || dc.in.importPathSegs.has(x.target.name) ? "external" : "reported"; break; }
      }
      // 延迟存储域（raw/shared）宿主 → gated（特性未放开，E0109 域）
      const tt = synth(dc, x.target, env);
      if (tt?.kind === "TypeRef" && DEFERRED_CTORS.has(tt.ctor)) { verdict = gatedBy(dc, GATED_CTOR_OWNER[tt.ctor] ?? "S3.3–S4.1"); break; }
      // 关闭 D385：raw / handle 不自动脱壳，其非法字段与方法均由 member_access 精确报 E0339
      if (tt?.kind === "TypeRef" && (tt.ctor === "raw" || tt.ctor === "handle")) { verdict = "reported"; break; }
      const bt = tt?.kind === "TypeRef" ? tt.inner : tt?.kind === "TypeDyn" ? tt.target : tt;
      if (bt?.kind === "TypeName") {
        const h = nomName(bt);
        if (DEFERRED_HOSTS.has(h)) { verdict = gatedBy(dc, gatedOwnerOfHost(h)); break; }
        const absRecv = abstractBoundsOf(dc, bt);
        if (absRecv !== null) {
          if (absRecv.isProj) {
            verdict = "reported";
          } else {
            const cands = candHeadsOpt(dc.state.ctx.typeParamSets.get(h));
            if (cands === undefined || cands.size === 0) verdict = "external";
            else for (const cname of cands) {
              if (!hostVisible(dc, cname)) { verdict = "external"; break; }
              if (!memberVisible(dc, cname, x.name)) { verdict = "reported"; break; }
            }
          }
        } else if (!hostVisible(dc, h)) {
          // 失败关闭（设计 §5.1 第 5 条）：名字解析已把类型指到一个声明（键含 `:`）却查不到它，不是外部成员——外部成员只有蓝图不可用的
          // 模块上的类型（`?` 键）和没有身份的名字；宿主解析不出又不是外部的，落到末尾的 E0348，不放行
          verdict = isExternalType(dc, bt) ? "external" : null;
        } else if (!memberVisible(dc, h, x.name) && dc.in.idx.variants.get(`${h}.${x.name}`) === undefined) {
          verdict = "reported";
        } else {
          // 成员本身可见但其声明类型是延迟域（如 `Vec<shared T>`、`shared T`）→ gated
          const fd = dc.in.idx.structs.get(h)?.members.find((m) => m.kind === "FieldDecl" && m.name === x.name);
          if (fd !== undefined && fd.kind === "FieldDecl" && containsDeferredTy(fd.type)) verdict = gatedBy(dc, deferredOwnerIn(fd.type) ?? "S3.3–S4.1");
        }
      } else if (bt !== null && bt !== undefined && tt?.kind === "TypeDyn") {
        verdict = null; // dyn 目标非 TypeName 的怪形态——保守不归类
      }
      if (verdict === null) stack.push({ expr: x.target, env });
      continue;
    }
    if (x.kind === "ClosureExpr") {
      // D105：捕获的初始化器在外层环境里判；闭包体里的名字按闭包体的环境（捕获名、形参遮蔽外层同名局部）判，不用外层 env
      const inner = x.body.kind === "Block" ? x.body.tail : x.body;
      if (inner !== null && inner !== undefined) {
        stack.push({ expr: inner, env: closureBodyEnv(dc, x, env) });
      }
      for (let i = x.captures.length - 1; i >= 0; i--) {
        const init = x.captures[i]!.init;
        if (init !== null && init !== undefined) stack.push({ expr: init, env });
      }
      continue;
    }
    if (x.kind === "CallExpr" || x.kind === "IndexExpr" || x.kind === "OptChainExpr") {
      const callee = x.kind === "IndexExpr" || x.kind === "OptChainExpr" ? x.target : x.callee;
      if (callee.kind === "IdentExpr" && !env.has(callee.name) && !dc.in.idx.fns.has(identName(callee)) &&
        !dc.state.ctx.constParams.has(callee.name) && !dc.in.idx.constDecls.has(identName(callee)) && !dc.in.idx.statics.has(identName(callee))) {
        verdict = dc.in.importedNames.has(callee.name) || dc.in.importPathSegs.has(callee.name) ? "external" : "reported";
      }
      if (verdict !== null) break;
      const kids: readonly Expr[] =
        x.kind === "CallExpr" ? [x.callee, ...x.args.map((a) => a.value)]
        : x.kind === "IndexExpr" ? [x.target, x.index]
        : [x.target];
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ expr: kids[i]!, env });
      continue;
    }
    const entries = Object.entries(x);
    for (let i = entries.length - 1; i >= 0; i--) {
      const [key, v] = entries[i]!;
      if (NON_CHILD_KEYS.has(key) || v === null || v === undefined) continue;
      if (Array.isArray(v)) {
        for (let j = v.length - 1; j >= 0; j--) {
          const it = v[j];
          if (it !== null && typeof it === "object" && "kind" in (it as object)) stack.push({ expr: it as Expr, env });
        }
      } else if (typeof v === "object" && "kind" in (v as object) && (v as { kind: string }).kind.endsWith("Expr")) {
        stack.push({ expr: v as Expr, env });
      } else if (typeof v === "object" && "tail" in (v as object)) {
        const t = (v as { tail?: Expr | null }).tail;
        if (t) stack.push({ expr: t, env });
      }
    }
  }
  return verdict;
};

/** act 推不出时的统一收口：三态归因各归其位，否则报 E0348（fail-closed） */
export const reportUnprovable = (dc: DeclCheckCtx, want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>, where: string): void => {
  // ErrorExpr 是解析错误恢复占位：该位解析阶段已报（E0105/E0113 等），不级联能力缺口
    if (e.kind === "ErrorExpr") { skip("E0348", "reported", siteOf(e.span)); return; }
  // 蓝图可用的模块（路径已解析到声明）上推不出类型不是外部成员：外部成员只适用于蓝图不可用（surface/02 §7 第 7 条），
  // 这里按 core/01 §1.4 第 5 条报 E0348，不留放行出口（D48）
  const pr0 = probeRef(dc, e, env);
    const pr = pr0 === "external" && onResolvedModule(dc, e) ? null : pr0;
  if (pr === "external") {
      skip("E0345", "external", siteOf(e.span));
    // S5e（S5 设计 §3.3 候选 B，台账 D13）：外部不透明节点不留空——有期望类型按期望类型定型，没有取 `<ext_opaque>`；
    // 记来源，所有权检查据此按保守规则处理（含视图时来源为 Tok_ext，不进任何 Legal(ret)）
    commitExtOpaque(dc, e, want !== null && want !== OPAQUE ? want : extOpaqueTy(e));
    return;
  }
  if (pr === "gated") { skip("E0345", "gated", `${siteOf(e.span)} [${dc.state.lastGatedOwner}]`); effect(() => dc.ledger.gatedPending.push({ span: e.span, where })); return; }
  if (pr === "reported" && errReportedAt(dc, e.span)) { skip("E0345", "reported", siteOf(e.span)); return; }
  // 本表达式已发实体级诊断（E0339/E0515/E0518 等）→ 不再级联 E0348 能力缺口
  if (errReportedAt(dc, e.span)) { skip("E0348", "reported", siteOf(e.span)); return; }
  if (literalOnly(e, dc) || literalValued(e, dc)) {
    const w = okWant(dc, want); // D106：目的地是 `T ! E` 时数值位按 `T` 判（`return 1 + 1` 进 `u8 ! E`）
    // 纯标量/字面量值表达式 + 数值位：checkRules 是宽度/范围的权威，已报或合法，不重复判；容器字面量（[1,2]、(1,2)）不得进标量数值位
    if ((scalarLiteralOnly(e, dc) || literalValued(e, dc)) && w !== null && w.kind === "TypeName" && NUMERIC_WANTS.has(nomName(w))) { skip("E0345", "reported", siteOf(e.span)); return; }
    // 纯字面量 + 非数值位：按自然型判（`1 + 1` → i64，进 str/bool 位即 E0345）；
    // 无自然型的字面量形态（`null`、未覆盖复合式）由 checkRules/literalCompat 在位置类型上判，不重复
    const nt = resolveExprType(dc, e, env, { allowFallback: true });
    if (nt !== null && want !== null && !compat(dc, want, nt)) {
        diag(dc, E0345, `${where}：\`${showType(dc, nt)}\` 不能进入 \`${showType(dc, want)}\` 位置`, e.span);
    }
    return;
  }
  // 二次复验 R-B1：可空宿主上的成员/下标/调用访问是可证类型错误（须先窄化）——E0345 而非能力缺口
  const hostTy =
    e.kind === "FieldExpr" || e.kind === "IndexExpr"
      ? synth(dc, e.target, env)
      : e.kind === "CallExpr" && e.callee.kind === "FieldExpr"
        ? synth(dc, e.callee.target, env)
        : null;
  if (expandTypeAlias(dc, hostTy)?.kind === "TypeNullable") {
    // R3-m2：文案提示窄化形态——`guard p != null else` / `if p is some(v)` / `?.`
      diag(dc, E0345, `${where}：可空值须先窄化才能访问成员或下标（写 \`guard p != null else { … }\`、\`if p is some(v)\` 或改用 \`?.\` 链）`, e.span);
    return;
  }
  // 二次复验：被调是类型名（`u64(x)`/`Vec(x)`）是已知类型错误而非能力缺口——类型不在值命名空间
  if (e.kind === "CallExpr" && e.callee.kind === "IdentExpr" && typeNameCallee(dc, e.callee.name)) {
      diag(dc, E0345, `${where}：\`${e.callee.name}\` 是类型名不是函数，类型构造写 \`${e.callee.name} { … }\`、标量转换写 \`.as<${e.callee.name}>()\``, e.span);
    return;
  }
  // 「reported」无对应真实错误级诊断（如可见宿主未知成员，E0339 尚未覆盖字段访问）→ 能力缺口
  // S5b3-3（台账 D17）：在 check 里时先挂起，等同一位置的规则检查跑完再定（规则可能报出 E0339 等实体级诊断）
    const msg = `${where}：值的类型在本位置推不出（检查器能力缺口）`;
  if (dc.state.pendingUnprovable !== null) { const pl = dc.state.pendingUnprovable; effect(() => pl.push({ msg, span: e.span })); return; }
  diag(dc, E0348, msg, e.span);
};

/** R9-M5（next/01 §3.4）：泛型函数名作值。期望须是 fn 类型；形参逐位合一得类型实参（约束照常校验），
    代入后的签名须与期望逐位相同；绑不出的形参由实例化结算报 E0345 */
export function noteGenericFnValue(dc: DeclCheckCtx, e: Extract<Expr, { kind: "IdentExpr" | "FieldExpr" }>, fd: FnDecl, want: TypeExpr, where: string): void {
  const w = expandTypeAlias(dc, want);
  if (w === null || w.kind !== "TypeFn") {
      diag(dc, E0345, `${where}：泛型函数 \`${e.name}\` 作值只能进入 fn 类型位置（当前期望 \`${showType(dc, want)}\`）`, e.span);
    return;
  }
  if (w.params.length !== fd.params.length) {
      diag(dc, E0345, `${where}：泛型函数 \`${e.name}\` 有 ${fd.params.length} 个形参，期望的 fn 类型有 ${w.params.length} 个`, e.span);
    return;
  }
  const inst = instantiateSig(dc, e.span, e.name, fd.typeParams, undefined, fd.params.map((p) => p.type), w.params, fd.ret?.type ?? null, w.ret.type);
  const args = inst.args;
  // 期望类型里还带着外层泛型被调的占位形参时视为未定，单趟直接报 E0345
  const unknownIn = (t: TypeExpr): boolean => {
    const x = expandTypeAlias(dc, t) ?? t;
      if (x.kind === "TypeName") {
      const n = nomName(x);
      if (lastTypeArgs(x).length === 0 && x.path.length === 1 && !dc.state.ctx.typeParams.has(n) && !dc.state.ctx.constParams.has(n) && !knownName(dc, n)) return true;
      return lastTypeArgs(x).some(unknownIn);
    }
    const sub = [
        ...(x.kind === "TypeArray" || x.kind === "TypeSlice" ? [x.elem] : []),
        ...(x.kind === "TypeNullable" || x.kind === "TypeRef" ? [x.inner] : []),
        ...(x.kind === "TypeTuple" ? x.items : []),
        ...(x.kind === "TypeFn" ? [...x.params, x.ret.type] : []),
    ];
    return sub.some(unknownIn);
  };
  const undet = inst.undet.map((u, i) => u || unknownIn(args[i]!));
  if (reportUndetInst(dc, e, undet)) return;
  if (fd.isSpin === true) {
    const usesOuterGeneric = (t: TypeExpr): boolean => {
      if (t.kind === "TypeName") {
        const n = nomName(t);
        if (lastTypeArgs(t).length === 0 && t.path.length === 1 && (dc.state.ctx.typeParams.has(n) || dc.state.ctx.constParams.has(n))) return true;
        return t.segArgs.some((seg) => seg.some(usesOuterGeneric));
      }
      if (t.kind === "TypeNullable" || t.kind === "TypeRef") return usesOuterGeneric(t.inner);
      if (t.kind === "TypeArray" || t.kind === "TypeSlice") return usesOuterGeneric(t.elem);
      if (t.kind === "TypeTuple") return t.items.some(usesOuterGeneric);
      if (t.kind === "TypeFn") return t.params.some(usesOuterGeneric) || usesOuterGeneric(t.ret.type);
      if (t.kind === "TypeResult") return usesOuterGeneric(t.ok);
      if (t.kind === "TypeConstArg") {
        const hasConstP = (node: unknown): boolean => {
          if (node === null || typeof node !== "object") return false;
          if (Array.isArray(node)) return node.some(hasConstP);
          const rec = node as Record<string, unknown>;
          if (rec.kind === "IdentExpr" && typeof rec.name === "string" && dc.state.ctx.constParams.has(rec.name)) return true;
          return Object.entries(rec).some(([k, v]) => !NON_CHILD_KEYS.has(k) && hasConstP(v));
        };
        return hasConstP(t.expr);
      }
      return false;
    };
    if (args.some(usesOuterGeneric)) {
      diag(
        dc,
        E0344,
        `普通泛型函数内不能将未具体化的类型或常量形参转发给 \`@spin fn ${fd.name}\` 作函数值（请将外层函数也声明为 \`@spin fn\`，R19 §5.1）`,
        e.span,
      );
      return;
    }
  }
  writeCallInst(e, { recvTy: null, implArgs: [], dictArgs: args, recvDicts: false });
  putCallCallee(e, { kind: "fn", fn: fd });
  const same = (a: TypeExpr | null, b: TypeExpr | null): boolean =>
    tyNoteKey(a === null ? null : expandTypeAlias(dc, a) ?? a) === tyNoteKey(b === null ? null : expandTypeAlias(dc, b) ?? b);
  const VOID: TypeExpr = { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr;
  const projLookup = assocTraitLookup(dc.in.idx);
  const ps = fd.params.map((p) => (p.type !== null ? substTypeParams(p.type, fd.typeParams, args, projLookup) : null));
  const rt = fd.ret?.type != null ? substTypeParams(fd.ret.type, fd.typeParams, args, projLookup) : VOID;
  const modesOk = fd.params.every((p, i) => (p.mode ?? null) === (w.paramModes[i] ?? null));
  if (!modesOk || !ps.every((p, i) => same(p, w.params[i] ?? null)) || !same(rt, w.ret.type)) {
      diag(dc, E0345, `${where}：泛型函数 \`${e.name}\` 实例化为 \`fn(${ps.map((p) => (p !== null ? showType(dc, p) : "?")).join(", ")}) -> ${showType(dc, rt)}\`，与期望 \`${showType(dc, w)}\` 不符`, e.span);
    return;
  }
  // 台账 D117：泛型函数值的类型是实例化后的 fn 类型，等于期望（上面逐位相同已核对）——在这里写 `ty`。不依赖调用方之后再 synth 一遍：
  // 元组 / 数组字面量逐项下放的路径不经那一遍，节点会缺 `ty`，覆盖不变式断言失败（内部崩溃）
  commitTy(dc, e, w);
}

/** 二次复验 R-B3/R-B4：非硬位置的操作数同样须可证——分支形逐臂判（无尾值臂 E0345、臂尾递归），其余推不出走归因/E0348 */
export const assertProvableOperand = (dc: DeclCheckCtx, x: Expr, env: ReadonlyMap<string, TypeExpr>, where: string): void => {
  // S5b2：分支形经通用壳拆解——逐臂判（无尾值臂 E0345、缺 else E0345、臂尾递归、成功侧须可证）
  const sh = exprShellOf(x);
  if (sh !== null) {
    if (sh.scrutinee !== null && resolveExprType(dc, sh.scrutinee, env, { allowFallback: true }) === null && !literalOnly(sh.scrutinee)) reportUnprovable(dc, null, sh.scrutinee, env, where);
    for (const a of sh.arms) {
      switch (a.kind) {
        case "missing":
            diag(dc, E0345, `${where}：值位 \`if\` 缺少 else 分支`, x.span);
          break;
        case "unwrap":
          if (synth(dc, a.expr, env) === null && !literalOnly(a.expr)) reportUnprovable(dc, null, a.expr, env, where);
            break;
        case "block": {
          const benv = shellArmEnv(dc, a, env, x.span);
          if (a.block.tail !== null) assertProvableOperand(dc, a.block.tail, benv, where);
          else if (!blockDiverges(dc, a.block, benv)) diag(dc, E0345, `${where}：分支块没有尾值，void 不能作操作数`, a.block.span);
          break;
        }
        case "expr":
          assertProvableOperand(dc, a.expr, shellArmEnv(dc, a, env, x.span), where);
          break;
      }
    }
    return;
  }
  const t = resolveExprType(dc, x, env, { allowFallback: true });
  if (t === null) reportUnprovable(dc, null, x, env, where);
};

/**
 * 覆盖规则（台账 D62）：外部成员值（蓝图不可用的模块、依赖未装载）作实参等没有期望类型的值位，推不出类型不是缺口，
 * 定为 `<ext_opaque>`（与 S5e 同一规则；写入只在 `commitExtOpaque`）。非外部的节点只补 `synth`。
 */
export const fillExtOpaque = (dc: DeclCheckCtx, e: Expr, env: ReadonlyMap<string, TypeExpr>): void => {
  if (probing() || e.ty !== undefined) return;
  synth(dc, e, env);
  if (e.ty === undefined && probeRef(dc, e, env) === "external" && !onResolvedModule(dc, e)) {
    skip("E0345", "external", siteOf(e.span));
    commitExtOpaque(dc, e, extOpaqueTy(e));
  }
};

/**
 * S5b1-12（覆盖不变式）：值被丢弃的位置（表达式语句、没有期望类型的块尾）：壳记 `void`
 * （S5 设计 §3.3“无 else 的语句级 if，ty 写 void”），其余节点经 synth 定型，`void` 调用记 `void`。
 */
export const commitDiscardedTy = (dc: DeclCheckCtx, x: Expr, env: ReadonlyMap<string, TypeExpr>): void => {
  if (x.ty !== undefined) return;
  if (exprShellOf(x) !== null) { commitTy(dc, x, nameTy("void", x.span)); return; }
  if (synth(dc, x, env) === null && x.kind === "CallExpr") {
    const sg = sigOf(dc, x, env);
    if (sg !== null && sg.ret === null) commitTy(dc, x, nameTy("void", x.span));
    // S5e（S5 设计 §3.3 候选 B，台账 D13）：语句位的外部成员调用没有期望类型——`import c` 调用定为 `void`，
    // 其余（未装载的包等）定为 `<ext_opaque>`，同样记来源（S5a 验收确认项 1 第 3 条）
    else if (sg === null && probeRef(dc, x, env) === "external") {
      commitExtOpaque(dc, x, extSourceOf(dc, x) === "import_c" ? nameTy("void", x.span) : extOpaqueTy(x));
    }
  }
};
