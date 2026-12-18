// ============================================================================
// ownership_checker —— 所有权检查器薄编排入口与稳定公开类型重导出
// 主体已按读写矩阵拆分为 verify/ownership/ 下的 7 层严格无环 DAG：
//   context → origin → freeze → move → call → bind → flow
// ============================================================================

import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";
import type { BcModule } from "./borrow_cfg/ir.ts";
import {
  createOwnershipCtx,
  type DropFact,
  type DropStep,
  type FlowImpl,
  type FnDropFacts,
  type SemaCode,
} from "./ownership/context.ts";
import { runOwnership, type RunOwnershipOptions } from "./ownership/flow.ts";

export type { DropFact, DropStep, FlowImpl, FnDropFacts, RunOwnershipOptions, SemaCode };

export interface OwnershipReport {
  readonly diagnostics: SemaDiagnostic[];
  /** 类型推不出而跳过的位置数（Q4 口径，准出报告公开） */
  readonly unknownSites: number;
  /** C3.5 构建产物：每函数 FlowImpl 摘要（K-1 两层摘要实现侧，core/03 §3.6） */
  readonly flowImpls: ReadonlyMap<string, FlowImpl>;
  /** D133：每个有源函数体的函数的析构点事实（σ 的唯一产出，效果推导器按函数体身份取） */
  readonly dropFacts: readonly FnDropFacts[];
}

export function checkOwnership(
  model: BcModule,
  externalImpls?: ReadonlyMap<string, FlowImpl>,
  opts?: RunOwnershipOptions,
  unharvestedModKeys?: ReadonlySet<string>,
): OwnershipReport {
  const ctx = createOwnershipCtx(model, externalImpls, unharvestedModKeys);
  runOwnership(ctx, opts);
  return {
    diagnostics: ctx.ledger.diagnostics,
    unknownSites: ctx.ledger.unknownSites,
    flowImpls: ctx.ledger.impls,
    dropFacts: ctx.ledger.dropFacts,
  };
}
