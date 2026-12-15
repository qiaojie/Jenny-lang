// ============================================================================
// fv/vcgen —— Barnett-Leino 线性被动化 SSA 与逐目标 VCGen（FVM-2；设计文档 §4.2）
//
// 核心性质：
//   1. 输入拓扑有序无环 CFG，严格 O(|CFG|) 线性公式规模（无分支指数膨胀）；
//   2. 顶层背景公理恒可满足：所有 assign 按 (=> reach_B (= v_next e)) 守卫，
//      所有 assume 与 assumeAfter 断言均汇入可达布尔链 reach_B，绝不把不可达分支矛盾
//      泄漏到顶层导致后续目标假通过；
//   3. 对全部入参与 havoc 整型变量显式登记值域约束（封堵 S6）；
//   4. 完整记录 SSA 变量名 -> 源码变量名/行号/入口标记反向表与每个目标处的可见变量快照，
//      供 counterexample.ts 精准还原入参与失败点状态；
//   5. 验证目标按源码起止行号升序确定性输出。
//
// 仅依赖 frontend/span.ts 与 fv/{types,vir}.ts，零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import type { GoalKind, TcbEntry } from "./types.ts";
import {
  type VirCfg,
  type VirExpr,
  type VirFn,
  type VirType,
} from "./vir.ts";

export interface SsaVarDecl {
  readonly ssaName: string;
  readonly ty: VirType;
  readonly sourceName: string | null;
  readonly isInput: boolean;
  readonly line: number | null;
  /** 是否需要顶层值域约束（入参、havoc 变量；assign/phi 由定义保证） */
  readonly enforceRange: boolean;
  /** 是否为非负平台整型（切片根长度 rootLen，Int/BitVec 双档均约束 0 <= v <= ISIZE_MAX） */
  readonly nonNegInt?: boolean;
}

export interface VcGoalQuery {
  readonly id: string;
  readonly kind: GoalKind;
  readonly span: SourceSpan;
  readonly label: string;
  /** 该目标处的可达性布尔 SSA 变量名 */
  readonly reachVar: string;
  /** 已替换为当前 SSA 变量名的待证布尔公式 */
  readonly expr: VirExpr;
  /** 该目标处源码可见变量名 -> SSA 变量名快照（供反例解码还原失败点状态） */
  readonly visibleVars: ReadonlyMap<string, string>;
}

/** unverified_ensures 注入的 assume 前后可达变量对（供 FVM-5 TCB 机械依赖归因判定 sat -> unsat） */
export interface TcbAssumeTransition {
  readonly tcb: TcbEntry;
  readonly beforeReachVar: string;
  readonly afterReachVar: string;
}

export interface PassiveVcProgram {
  readonly fn: VirFn;
  readonly cfg: VirCfg;
  readonly vars: readonly SsaVarDecl[];
  readonly varMap: ReadonlyMap<string, SsaVarDecl>;
  /** 顶层路径/赋值/phi 等式与守卫公理（不含待证目标的否定） */
  readonly axioms: readonly VirExpr[];
  /** 按源码行号、列号升序排列的逐目标查询列表 */
  readonly goals: readonly VcGoalQuery[];
  /** 函数入参：源码参数名 -> 入口 SSA 变量名 */
  readonly inputVars: ReadonlyMap<string, string>;
  /** 入口 requires 与 pub struct_invariant 假设完成后的可达布尔变量（切分失败关闭时为 null） */
  readonly entryPostRequiresReachVar: string | null;
  /** 全部顶层正常返回锚点（isFnNormalReturn === true）块尾的可达布尔变量列表 */
  readonly normalReturnReachVars: readonly string[];
  /** 每个基本块进入时（执行 block.ops 之前）的起始可达布尔变量映射 */
  readonly blockStartReachVars: ReadonlyMap<string, string>;
  /** 全部 unverified_ensures 注入 assume 的前后可达转移记录 */
  readonly tcbAssumeTransitions: readonly TcbAssumeTransition[];
}

interface IncomingEdge {
  readonly condVar: string;
  readonly env: ReadonlyMap<string, string>;
}

function substExpr(expr: VirExpr, env: ReadonlyMap<string, string>): VirExpr {
  switch (expr.kind) {
    case "int_lit":
    case "math_int":
    case "bool_lit":
    case "char_lit":
    case "opaque_dummy":
      return expr;
    case "var": {
      const mapped = env.get(expr.name);
      return mapped !== undefined ? { kind: "var", name: mapped, ty: expr.ty } : expr;
    }
    case "unary":
      return {
        kind: "unary",
        op: expr.op,
        operand: substExpr(expr.operand, env),
        ty: expr.ty,
        ...(expr.mathOnly ? { mathOnly: true } : {}),
      };
    case "binary":
      return {
        kind: "binary",
        op: expr.op,
        left: substExpr(expr.left, env),
        right: substExpr(expr.right, env),
        ty: expr.ty,
        ...(expr.mathOnly ? { mathOnly: true } : {}),
      };
    case "cast":
      return {
        kind: "cast",
        operand: substExpr(expr.operand, env),
        fromTy: expr.fromTy,
        toTy: expr.toTy,
        ty: expr.ty,
      };
    case "ite":
      return {
        kind: "ite",
        cond: substExpr(expr.cond, env),
        thenExpr: substExpr(expr.thenExpr, env),
        elseExpr: substExpr(expr.elseExpr, env),
        ty: expr.ty,
      };
    case "adt_ctor":
      return {
        kind: "adt_ctor",
        adtId: expr.adtId,
        ctorName: expr.ctorName,
        args: expr.args.map((a) => substExpr(a, env)),
        ty: expr.ty,
      };
    case "adt_field":
      return {
        kind: "adt_field",
        adtId: expr.adtId,
        selectorName: expr.selectorName,
        target: substExpr(expr.target, env),
        ty: expr.ty,
      };
    case "adt_is":
      return {
        kind: "adt_is",
        adtId: expr.adtId,
        ctorName: expr.ctorName,
        target: substExpr(expr.target, env),
      };
    case "array_select":
      return {
        kind: "array_select",
        array: substExpr(expr.array, env),
        index: substExpr(expr.index, env),
        ty: expr.ty,
      };
    case "array_store":
      return {
        kind: "array_store",
        array: substExpr(expr.array, env),
        index: substExpr(expr.index, env),
        value: substExpr(expr.value, env),
        ty: expr.ty,
      };
    case "array_const":
      return {
        kind: "array_const",
        value: substExpr(expr.value, env),
        elemTy: expr.elemTy,
        ty: expr.ty,
      };
    case "int_wrap":
      return {
        kind: "int_wrap",
        operand: substExpr(expr.operand, env),
        ty: expr.ty,
      };
    case "uf_call":
      return {
        kind: "uf_call",
        fnName: expr.fnName,
        argTys: expr.argTys,
        args: expr.args.map((a) => substExpr(a, env)),
        ty: expr.ty,
      };
    case "bit_op":
      return {
        kind: "bit_op",
        op: expr.op,
        args: expr.args.map((a) => substExpr(a, env)),
        ty: expr.ty,
      };
  }
}

function boolVar(name: string): VirExpr {
  return { kind: "var", name, ty: { kind: "bool" } };
}

function makeImplies(a: VirExpr, b: VirExpr): VirExpr {
  return {
    kind: "binary",
    op: "||",
    left: { kind: "unary", op: "!", operand: a, ty: { kind: "bool" } },
    right: b,
    ty: { kind: "bool" },
  };
}

function makeAnd(a: VirExpr, b: VirExpr): VirExpr {
  return { kind: "binary", op: "&&", left: a, right: b, ty: { kind: "bool" } };
}

function makeOrList(items: readonly VirExpr[]): VirExpr {
  if (items.length === 0) return { kind: "bool_lit", value: false };
  let cur = items[0]!;
  for (let i = 1; i < items.length; i += 1) {
    cur = { kind: "binary", op: "||", left: cur, right: items[i]!, ty: { kind: "bool" } };
  }
  return cur;
}

function sanitizeSsaBase(name: string): string {
  return name.replace(/[^A-Za-z0-9_]/g, "_");
}

function buildVisibleSnapshot(
  env: ReadonlyMap<string, string>,
  sourceNames: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const [virName, ssaName] of env.entries()) {
    const src = sourceNames.get(virName);
    if (src !== undefined) {
      out.set(src, ssaName);
    }
  }
  return out;
}

export function generatePassiveVc(cfg: VirCfg): PassiveVcProgram {
  const fn = cfg.fn;
  const vars: SsaVarDecl[] = [];
  const varMap = new Map<string, SsaVarDecl>();
  const axioms: VirExpr[] = [];
  const goals: VcGoalQuery[] = [];
  const inputVars = new Map<string, string>();
  const varTypes = new Map<string, VirType>();
  const versionMap = new Map<string, number>();
  const blockStartReachVars = new Map<string, string>();
  const normalReturnReachVars: string[] = [];
  const tcbAssumeTransitions: TcbAssumeTransition[] = [];
  let entryPostRequiresReachVar: string | null = null;

  const unverifiedTcbBySpan = new Map<SourceSpan, TcbEntry[]>();
  for (const t of fn.tcbEntries) {
    if (t.kind !== "unverified_ensures") continue;
    const list = unverifiedTcbBySpan.get(t.span);
    if (list !== undefined) list.push(t);
    else unverifiedTcbBySpan.set(t.span, [t]);
  }

  const allocSsa = (
    baseName: string,
    ty: VirType,
    sourceName: string | null,
    isInput: boolean,
    line: number | null,
    enforceRange: boolean,
    nonNegInt = false,
  ): string => {
    const clean = sanitizeSsaBase(baseName);
    const n = versionMap.get(clean) ?? 0;
    versionMap.set(clean, n + 1);
    const ssaName = `v_${clean}_${n}`;
    const decl: SsaVarDecl = {
      ssaName,
      ty,
      sourceName,
      isInput,
      line,
      enforceRange,
      ...(nonNegInt ? { nonNegInt: true } : {}),
    };
    vars.push(decl);
    varMap.set(ssaName, decl);
    return ssaName;
  };

  // 1a. 声明切片形参根存储的 lenVar（0 <= len <= ISIZE_MAX）与 elemsVar
  const entryEnv = new Map<string, string>();
  const lenTy: VirType = { kind: "int", signed: true, bits: fn.targetBits, isPlatform: true };
  for (const r of fn.roots) {
    if (r.isParam !== true) continue;
    if (r.fixedLen !== undefined) continue;
    varTypes.set(r.lenVar, lenTy);
    const lenLabel = r.paramSourceName !== undefined ? `${r.paramSourceName}.len()` : null;
    const lenSsa = allocSsa(r.lenVar, lenTy, lenLabel, true, fn.span.startLine, true, true);
    entryEnv.set(r.lenVar, lenSsa);
    if (lenLabel !== null) {
      inputVars.set(lenLabel, lenSsa);
    }
    const arrTy: VirType = { kind: "array_storage", elem: r.elem };
    varTypes.set(r.elemsVar, arrTy);
    const elemsSsa = allocSsa(r.elemsVar, arrTy, null, true, fn.span.startLine, false);
    entryEnv.set(r.elemsVar, elemsSsa);
  }

  // 1b. 声明函数入参（切片形参在函数体首部由 mk_ViewSlice(0, lenVar) 初始化，跳过裸输入声明）
  for (const p of fn.params) {
    varTypes.set(p.name, p.ty);
    if (p.ty.kind === "slice") continue;
    const ssa = allocSsa(p.name, p.ty, p.name, true, p.span.startLine, p.ty.kind !== "array");
    entryEnv.set(p.name, ssa);
    inputVars.set(p.name, ssa);
  }

  // 2. 按拓扑序遍历无环 CFG
  const incoming = new Map<string, IncomingEdge[]>();
  for (const b of cfg.blocks) incoming.set(b.id, []);

  for (const block of cfg.blocks) {
    let curReach: string;
    const env = new Map<string, string>();

    if (block.id === cfg.entry) {
      curReach = allocSsa(`reach_${block.id}`, { kind: "bool" }, null, false, null, false);
      axioms.push({
        kind: "binary",
        op: "==",
        left: boolVar(curReach),
        right: { kind: "bool_lit", value: true },
        ty: { kind: "bool" },
      });
      for (const [k, v] of entryEnv.entries()) env.set(k, v);
    } else {
      const preds = incoming.get(block.id) ?? [];
      curReach = allocSsa(`reach_${block.id}`, { kind: "bool" }, null, false, null, false);
      if (preds.length === 0) {
        axioms.push({
          kind: "binary",
          op: "==",
          left: boolVar(curReach),
          right: { kind: "bool_lit", value: false },
          ty: { kind: "bool" },
        });
      } else {
        axioms.push({
          kind: "binary",
          op: "==",
          left: boolVar(curReach),
          right: makeOrList(preds.map((p) => boolVar(p.condVar))),
          ty: { kind: "bool" },
        });

        // 收集所有前驱已知的 VIR 变量，并在版本不同处发射线性 Phi 守卫等式
        const allVarNames = new Set<string>();
        for (const p of preds) {
          for (const k of p.env.keys()) allVarNames.add(k);
        }
        for (const varName of [...allVarNames].sort()) {
          const versions: { readonly pred: IncomingEdge; readonly ssa: string }[] = [];
          for (const p of preds) {
            const s = p.env.get(varName);
            if (s !== undefined) versions.push({ pred: p, ssa: s });
          }
          if (versions.length === 0) continue;
          const firstSsa = versions[0]!.ssa;
          const allSame = versions.length === preds.length && versions.every((v) => v.ssa === firstSsa);
          if (allSame) {
            env.set(varName, firstSsa);
          } else {
            const ty = varTypes.get(varName) ?? varMap.get(firstSsa)?.ty ?? { kind: "int", signed: true, bits: 64 };
            const src = fn.sourceNames.get(varName) ?? null;
            const merged = allocSsa(`phi_${varName}`, ty, src, false, null, false);
            env.set(varName, merged);
            for (const v of versions) {
              axioms.push(
                makeImplies(boolVar(v.pred.condVar), {
                  kind: "binary",
                  op: "==",
                  left: { kind: "var", name: merged, ty },
                  right: { kind: "var", name: v.ssa, ty },
                  ty: { kind: "bool" },
                }),
              );
            }
          }
        }
      }
    }

    // 记录基本块起始可达变量（在 block.ops 之前，保证循环体与循环退出块不受块内后续语句污染）
    blockStartReachVars.set(block.id, curReach);
    if (block.id === cfg.entry && cfg.entryPrefixValid && cfg.entryAfterRequiresOpCount === 0) {
      entryPostRequiresReachVar = curReach;
    }

    // 3. 顺次被动化基本块内操作
    for (let opIdx = 0; opIdx < block.ops.length; opIdx += 1) {
      const op = block.ops[opIdx]!;
      switch (op.kind) {
        case "assign": {
          varTypes.set(op.target, op.ty);
          const rhs = substExpr(op.value, env);
          const src = fn.sourceNames.get(op.target) ?? null;
          const nextVar = allocSsa(op.target, op.ty, src, false, op.span.startLine, false);
          env.set(op.target, nextVar);
          // 按 curReach 守卫赋值等式：避免不可达死分支的算术冲突污染顶层背景
          axioms.push(
            makeImplies(boolVar(curReach), {
              kind: "binary",
              op: "==",
              left: { kind: "var", name: nextVar, ty: op.ty },
              right: rhs,
              ty: { kind: "bool" },
            }),
          );
          break;
        }
        case "havoc": {
          varTypes.set(op.target, op.ty);
          const src = fn.sourceNames.get(op.target) ?? null;
          // enforceRange = true：Havoc 后强制重注入整型值域约束（封堵 S6）
          const nextVar = allocSsa(op.target, op.ty, src, false, op.span.startLine, true);
          env.set(op.target, nextVar);
          break;
        }
        case "assume": {
          const prevReach = curReach;
          const cond = substExpr(op.expr, env);
          const nextReach = allocSsa(`reach_${block.id}_a`, { kind: "bool" }, null, false, null, false);
          axioms.push({
            kind: "binary",
            op: "==",
            left: boolVar(nextReach),
            right: makeAnd(boolVar(curReach), cond),
            ty: { kind: "bool" },
          });
          curReach = nextReach;
          const tcbHits = unverifiedTcbBySpan.get(op.span);
          if (tcbHits !== undefined) {
            for (const tcb of tcbHits) {
              tcbAssumeTransitions.push({ tcb, beforeReachVar: prevReach, afterReachVar: nextReach });
            }
          }
          break;
        }
        case "assert": {
          const goalExpr = substExpr(op.goal.expr, env);
          goals.push({
            id: op.goal.id,
            kind: op.goal.kind,
            span: op.goal.span,
            label: op.goal.label,
            reachVar: curReach,
            expr: goalExpr,
            visibleVars: buildVisibleSnapshot(env, fn.sourceNames),
          });
          // 设计文档 §4.2：“断言 = 检查 + 之后假设”
          if (op.goal.assumeAfter) {
            const nextReach = allocSsa(`reach_${block.id}_g`, { kind: "bool" }, null, false, null, false);
            axioms.push({
              kind: "binary",
              op: "==",
              left: boolVar(nextReach),
              right: makeAnd(boolVar(curReach), goalExpr),
              ty: { kind: "bool" },
            });
            curReach = nextReach;
          }
          break;
        }
      }
      if (block.id === cfg.entry && cfg.entryPrefixValid && opIdx + 1 === cfg.entryAfterRequiresOpCount) {
        entryPostRequiresReachVar = curReach;
      }
    }

    if (block.term.kind === "halt" && block.term.isFnNormalReturn === true) {
      normalReturnReachVars.push(curReach);
    }

    // 4. 派发出边路径条件与环境快照
    const endEnv = new Map(env);
    if (block.term.kind === "goto") {
      const targetEdges = incoming.get(block.term.target);
      if (targetEdges !== undefined) {
        targetEdges.push({ condVar: curReach, env: endEnv });
      }
    } else if (block.term.kind === "branch") {
      const condSsa = substExpr(block.term.cond, endEnv);
      const thenCond = allocSsa(`edge_${block.id}_t`, { kind: "bool" }, null, false, null, false);
      const elseCond = allocSsa(`edge_${block.id}_f`, { kind: "bool" }, null, false, null, false);
      axioms.push({
        kind: "binary",
        op: "==",
        left: boolVar(thenCond),
        right: makeAnd(boolVar(curReach), condSsa),
        ty: { kind: "bool" },
      });
      axioms.push({
        kind: "binary",
        op: "==",
        left: boolVar(elseCond),
        right: makeAnd(boolVar(curReach), { kind: "unary", op: "!", operand: condSsa, ty: { kind: "bool" } }),
        ty: { kind: "bool" },
      });
      incoming.get(block.term.thenTarget)?.push({ condVar: thenCond, env: endEnv });
      incoming.get(block.term.elseTarget)?.push({ condVar: elseCond, env: endEnv });
    }
  }

  // 5. 按源码行号、列号升序确定性排序目标（同位置保生成序）
  const indexed = goals.map((g, idx) => ({ g, idx }));
  indexed.sort((a, b) => {
    if (a.g.span.startLine !== b.g.span.startLine) return a.g.span.startLine - b.g.span.startLine;
    if (a.g.span.startCol !== b.g.span.startCol) return a.g.span.startCol - b.g.span.startCol;
    return a.idx - b.idx;
  });

  return {
    fn,
    cfg,
    vars,
    varMap,
    axioms,
    goals: indexed.map((x) => x.g),
    inputVars,
    entryPostRequiresReachVar,
    normalReturnReachVars,
    blockStartReachVars,
    tcbAssumeTransitions,
  };
}
