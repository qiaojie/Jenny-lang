// verify/gc/index.ts —— S2.4-1 GC 族静态检查与运行时守卫统一导出

export {
  checkDropHookGcOrTreeOnly,
  checkGcComparison,
  checkGcMethodCall,
  checkGcNewExpr,
  checkGcNullableAlias,
  checkGcWeakInner,
  checkNewRefOwnPayloadBoxable,
  derefGcRef,
  gcBuiltinMethodInfo,
  gcBuiltinMethodSig,
  gcShadowHintOfCall,
  isGcDyn,
  isGcFn,
  isGcRef,
  isGcWeak,
  isStrongGc,
  type GcBuiltinMethodInfo,
  type GcRefType,
} from "./gc_typing.ts";

export {
  GC_DYN,
  GC_FN,
  GC_REF,
  GC_WEAK,
  exprCrossesGcEdge,
  exprInvolvesGc,
  gcBuiltinCoreSig,
  isGcCore,
  isGcSentinel,
  isGcWeakCore,
  isStrongGcCore,
  isStrongGcSentinel,
  pathCrossesGcEdge,
  type GcBindingView,
} from "./gc_ownership.ts";

export {
  collectGcNominalDecls,
  findRuntimeGcUsage,
} from "./gc_runtime_guard.ts";

export {
  checkGcForbidPolicy,
  isValidGcPolicy,
  resolveEffectiveGcPolicy,
  type GcPolicy,
  type GcPolicyOptions,
  type PkgBuildConfig,
  type ResolvedGcPolicy,
} from "./gc_policy.ts";

export {
  checkGcStrongCycles,
  type GcCycleCheckInput,
  type GcCycleCheckResult,
  type VertexId,
} from "./gc_cycle_graph.ts";
