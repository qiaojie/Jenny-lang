// ============================================================================
// fv/vacuity —— 组件 1D 两步契约与循环空洞检测、RC5 发散豁免与 --deny-vacuous（FVM-5）
//
// 数学性质（闭环 FM2 #1）：
//   循环经 Havoc 剪切后是原程序的过近似：当全部 VirGoal 已证毕后，
//   增量可达查询返回 unsat 100% 健全地证明原程序在该点必然不可达（真空洞）；
//   返回 sat 仅表示剪切模型有解。严守“只会漏报空洞，绝不误报不可达”。
//
// 仅依赖 fv/{types,vir,vcgen,solver_proc}.ts，零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import type { Z3IncrementalSession } from "./solver_proc.ts";
import type {
  FvWarning,
  TcbEntry,
  VacuityStatus,
  VerificationStatus,
} from "./types.ts";
import type { PassiveVcProgram } from "./vcgen.ts";
import type { VirCfg, VirCfgBlock } from "./vir.ts";

/** 与 vir_lower.ts:2314/2327 发射的 pub fn 出口不变式标签前缀对齐（由 E51 跨文件锁守卫） */
export const PUB_EXIT_INVARIANT_LABEL_PREFIX = "pub fn 出口";

export interface VacuityQueryTimings {
  readonly query1Ms: number;
  readonly query2Ms: number;
  readonly rc5Ms: number;
  readonly tcbMs: number;
  readonly loopBodyMs: number;
}

export interface VacuityCheckResult {
  readonly vacuityStatus: VacuityStatus;
  readonly warnings: readonly FvWarning[];
  readonly elapsedMs: number;
  readonly timings: VacuityQueryTimings;
}

/**
 * 触发前提（按 fv_hardening v2.1 组件 1D #2 与 FVH-Q2 拍板口径）：
 * 仅当函数非 panic_free 档，且至少含 1 条后置条件或 pub fn 出口 struct_invariant 时执行整个空洞检测。
 */
export function shouldRunVacuityCheck(vc: PassiveVcProgram): boolean {
  if (vc.fn.level === "panic_free") return false;
  if (vc.fn.ensures.length > 0) return true;
  return vc.goals.some(
    (g) =>
      g.kind === "fn_ensures" ||
      (g.kind === "struct_invariant" && g.label.startsWith(PUB_EXIT_INVARIANT_LABEL_PREFIX)),
  );
}

/** 判断单条报告层警告是否属于 --deny-vacuous 阻断项（FV_VACUOUS_REQUIRES 或非豁免 FV_VACUOUS_NO_RETURN） */
export function isBlockingVacuityWarning(w: FvWarning): boolean {
  if (w.code === "FV_VACUOUS_REQUIRES") return true;
  if (w.code === "FV_VACUOUS_NO_RETURN") return w.exemptReason === undefined;
  return false;
}

/**
 * 顶层 VerificationStatus 与退出码唯一优先级裁定表（第 0 步核对确认项 1）：
 * falsified(1) > unsupported(1) > inconclusive(2) > vacuous(1，仅传 --deny-vacuous 且存在阻断项) > verified(0)。
 */
export function resolveTopVerificationStatus(params: {
  readonly hasFalsified: boolean;
  readonly hasUnsupported: boolean;
  readonly hasInconclusive: boolean;
  readonly denyVacuous: boolean;
  readonly vacuousDeniedCount: number;
}): { readonly status: VerificationStatus; readonly exitCode: 0 | 1 | 2 } {
  if (params.hasFalsified) {
    return { status: "falsified", exitCode: 1 };
  }
  if (params.hasUnsupported) {
    return { status: "unsupported", exitCode: 1 };
  }
  if (params.hasInconclusive) {
    return { status: "inconclusive", exitCode: 2 };
  }
  if (params.denyVacuous && params.vacuousDeniedCount > 0) {
    return { status: "vacuous", exitCode: 1 };
  }
  return { status: "verified", exitCode: 0 };
}

/**
 * RC5 发散豁免机械 CFG 割集判据：
 * 给定活跃发散循环的 exitMergeBlockId 集合 D，检查从 cfg.entry 出发避开 D 后，
 * 是否不存在任何可触达顶层正常返回锚点（isFnNormalReturn === true）的 CFG 路径。
 * 失败关闭前置：正常返回锚点集合 R 与发散割集 D 均须非空。
 */
export function checkRc5DivergenceExemption(
  cfg: VirCfg,
  divergingLoopExitBlockIds: ReadonlySet<string>,
): boolean {
  if (divergingLoopExitBlockIds.size === 0) return false;
  const byId = new Map<string, VirCfgBlock>();
  let normalReturnCount = 0;
  for (const b of cfg.blocks) {
    byId.set(b.id, b);
    if (b.term.kind === "halt" && b.term.isFnNormalReturn === true) {
      normalReturnCount += 1;
    }
  }
  if (normalReturnCount === 0) return false;

  const visited = new Set<string>();
  const stack: string[] = [cfg.entry];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    // 命中发散循环出口合并块：该路径被发散循环截断（即使该块本身在 L883 标为隐式尾返回，也不算存活锚点）
    if (divergingLoopExitBlockIds.has(id)) continue;
    const block = byId.get(id);
    if (block === undefined) continue;
    if (block.term.kind === "halt" && block.term.isFnNormalReturn === true) {
      return false;
    }
    if (block.term.kind === "goto") {
      if (!visited.has(block.term.target)) stack.push(block.term.target);
    } else if (block.term.kind === "branch") {
      if (!visited.has(block.term.thenTarget)) stack.push(block.term.thenTarget);
      if (!visited.has(block.term.elseTarget)) stack.push(block.term.elseTarget);
    }
  }
  return true;
}

/**
 * 在尚未关闭的 Z3IncrementalSession 上执行组件 1D 两步契约与循环空洞检测。
 * 调用前提：被验函数全部 VirGoal 均已证毕（status === "verified"）且 shouldRunVacuityCheck(vc) === true。
 */
export async function runVacuityCheckOnSession(
  vc: PassiveVcProgram,
  session: Z3IncrementalSession,
): Promise<VacuityCheckResult> {
  const t0 = Date.now();
  let query1Ms = 0;
  let query2Ms = 0;
  let rc5Ms = 0;
  let tcbMs = 0;
  let loopBodyMs = 0;

  // 入口前缀切分防线：若未能安全切分入口前缀，直接失败关闭上浮 inconclusive，绝不退化跑查询 ①
  if (vc.entryPostRequiresReachVar === null) {
    return {
      vacuityStatus: "inconclusive",
      warnings: [],
      elapsedMs: Date.now() - t0,
      timings: { query1Ms, query2Ms, rc5Ms, tcbMs, loopBodyMs },
    };
  }

  const warnings: FvWarning[] = [];
  let hadInconclusive = false;
  const fn = vc.fn;

  // -------------------------------------------------------------------------
  // 查询 ①：入口 requires 与 pub fn 入口 struct_invariant 合取可满足性
  // -------------------------------------------------------------------------
  const q1Res = await session.querySat(`(assert ${vc.entryPostRequiresReachVar})`);
  query1Ms += q1Res.elapsedMs;

  if (q1Res.status === "unsat") {
    const reqSpan = fn.requires[0]?.span ?? fn.span;
    warnings.push({
      code: "FV_VACUOUS_REQUIRES",
      span: reqSpan,
      fnKey: fn.fnKey,
      message: `函数 \`${fn.name}\` 的入口前置条件（requires / 入参类型值域 / 入口 struct invariant）合取不可满足，后置条件处于空洞证毕状态`,
    });
    return {
      vacuityStatus: "vacuous",
      warnings,
      elapsedMs: Date.now() - t0,
      timings: { query1Ms, query2Ms, rc5Ms, tcbMs, loopBodyMs },
    };
  }

  if (q1Res.status !== "sat") {
    // 查询 ① 未决或超时：如实上浮 inconclusive，跳过查询 ② 与循环体查询
    return {
      vacuityStatus: "inconclusive",
      warnings: [],
      elapsedMs: Date.now() - t0,
      timings: { query1Ms, query2Ms, rc5Ms, tcbMs, loopBodyMs },
    };
  }

  // -------------------------------------------------------------------------
  // 查询 ②：无正常返回路径检测（仅当返回类型非 never 时执行）
  // -------------------------------------------------------------------------
  if (fn.retTy.kind !== "never") {
    let q2Status: "sat" | "unsat" | "unknown" | "timeout";
    if (vc.normalReturnReachVars.length === 0) {
      q2Status = "unsat";
    } else {
      const retFormula =
        vc.normalReturnReachVars.length === 1
          ? vc.normalReturnReachVars[0]!
          : `(or ${vc.normalReturnReachVars.join(" ")})`;
      const q2Res = await session.querySat(`(assert ${retFormula})`);
      query2Ms += q2Res.elapsedMs;
      q2Status = q2Res.status;
    }

    if (q2Status === "unknown" || q2Status === "timeout") {
      hadInconclusive = true;
    } else if (q2Status === "unsat") {
      // RC5 发散豁免机械判据（仅 contracts 部分正确性档）
      let isRc5Exempt = false;
      if (fn.level === "contracts" && vc.cfg.loops.length > 0) {
        const divergingExitBlocks = new Set<string>();
        for (const loop of vc.cfg.loops) {
          const exitReach = vc.blockStartReachVars.get(loop.exitMergeBlockId);
          const bodyReach = vc.blockStartReachVars.get(loop.bodyBlockId);
          if (exitReach === undefined || bodyReach === undefined) continue;

          const rExit = await session.querySat(`(assert ${exitReach})`);
          rc5Ms += rExit.elapsedMs;
          if (rExit.status === "unknown" || rExit.status === "timeout") {
            hadInconclusive = true;
            continue;
          }
          if (rExit.status !== "unsat") continue;

          // 活跃发散守卫：确认循环体起始可达为 sat，排除循环前已被 assume(false) 杀死的伪发散循环
          const rBody = await session.querySat(`(assert ${bodyReach})`);
          rc5Ms += rBody.elapsedMs;
          if (rBody.status === "sat") {
            divergingExitBlocks.add(loop.exitMergeBlockId);
          } else if (rBody.status === "unknown" || rBody.status === "timeout") {
            hadInconclusive = true;
          }
        }
        isRc5Exempt = checkRc5DivergenceExemption(vc.cfg, divergingExitBlocks);
      }

      // TCB 机械依赖归因（方案 a：检查每条 unverified_ensures 注入 assume 的前驱可达 sat -> 后继可达 unsat）
      const tcbAttribution: TcbEntry[] = [];
      if (!isRc5Exempt && vc.tcbAssumeTransitions.length > 0) {
        const seenTcb = new Set<TcbEntry>();
        for (const tr of vc.tcbAssumeTransitions) {
          if (seenTcb.has(tr.tcb)) continue;
          const rBefore = await session.querySat(`(assert ${tr.beforeReachVar})`);
          tcbMs += rBefore.elapsedMs;
          if (rBefore.status === "unknown" || rBefore.status === "timeout") {
            hadInconclusive = true;
            continue;
          }
          if (rBefore.status !== "sat") continue;

          const rAfter = await session.querySat(`(assert ${tr.afterReachVar})`);
          tcbMs += rAfter.elapsedMs;
          if (rAfter.status === "unsat") {
            seenTcb.add(tr.tcb);
            tcbAttribution.push(tr.tcb);
          } else if (rAfter.status === "unknown" || rAfter.status === "timeout") {
            hadInconclusive = true;
          }
        }
      }

      const tcbSuffix =
        tcbAttribution.length > 0
          ? `（已机械确认不可达依赖于 ${tcbAttribution.length} 项 TCB assume：${tcbAttribution.map((t) => t.calleeFnKey ?? t.kind).join(", ")}）`
          : "";
      const message = isRc5Exempt
        ? `函数 \`${fn.name}\` 在 contracts 部分正确性档下因显式无退出循环发散而无正常返回路径（RC5 豁免，不计入 --deny-vacuous 阻断）`
        : `函数 \`${fn.name}\` 在当前前提下不存在可达的正常返回路径，后置条件可能处于空洞证毕状态${tcbSuffix}`;

      warnings.push({
        code: "FV_VACUOUS_NO_RETURN",
        span: fn.span,
        fnKey: fn.fnKey,
        message,
        ...(isRc5Exempt ? { exemptReason: "explicit_divergence_contracts" as const } : {}),
        ...(tcbAttribution.length > 0 ? { tcbAttribution } : {}),
      });
    }
  }

  // -------------------------------------------------------------------------
  // 受控循环体空洞检测（仅带用户显式 invariant 且循环界非编译期常量的可达循环）
  // -------------------------------------------------------------------------
  for (const loop of vc.cfg.loops) {
    if (!loop.hasUserInvariant || loop.isConstBound) continue;
    const bodyReach = vc.blockStartReachVars.get(loop.bodyBlockId);
    if (bodyReach === undefined) continue;
    const rBody = await session.querySat(`(assert ${bodyReach})`);
    loopBodyMs += rBody.elapsedMs;
    if (rBody.status === "unsat") {
      warnings.push({
        code: "FV_VACUOUS_LOOP_BODY",
        span: loop.span,
        fnKey: fn.fnKey,
        message: `函数 \`${fn.name}\` 中带显式 invariant 的循环在剪切模型下无法进入循环体（invariant 可能意外蕴含 !cond 或零迭代规约，仅提示不阻断 --deny-vacuous）`,
      });
    } else if (rBody.status === "unknown" || rBody.status === "timeout") {
      hadInconclusive = true;
    }
  }

  const vacuityStatus: VacuityStatus = hadInconclusive
    ? "inconclusive"
    : warnings.length > 0
      ? "vacuous"
      : "checked";

  return {
    vacuityStatus,
    warnings,
    elapsedMs: Date.now() - t0,
    timings: { query1Ms, query2Ms, rc5Ms, tcbMs, loopBodyMs },
  };
}
