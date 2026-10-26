// ============================================================================
// registry.gen.ts —— 由 docs/design/next/specs/08_diagnostics_registry.md 生成，禁止手改
// 重新生成：cd compiler && node src/jenny.ts diag-sync
// 校验漂移：cd compiler && node src/jenny.ts diag-check
// ============================================================================

export type DiagStatus = "现行" | "vnext" | "已分配" | "待重定" | "预留" | "退役";

export interface DiagSpec {
  readonly code: string;
  readonly fullName: string | null;
  readonly level: "E" | "W";
  readonly status: DiagStatus;
}

export const DIAGNOSTICS: readonly DiagSpec[] = [
  { code: "E0101", fullName: "E0101_FORBIDDEN_REF_SYNTAX", level: "E", status: "现行" },
  { code: "E0102", fullName: "E0102_FORBIDDEN_LET_BINDING", level: "E", status: "现行" },
  { code: "E0103", fullName: "E0103_FORBIDDEN_RUST_CAST_AS", level: "E", status: "现行" },
  { code: "E0104", fullName: "E0104_MISSING_FUNCTION_IMPLEMENTATION", level: "E", status: "现行" },
  { code: "E0105", fullName: "E0105_PARSE_ERROR", level: "E", status: "现行" },
  { code: "E0106", fullName: "E0106_READONLY_PARAM_MUTATION", level: "E", status: "现行" },
  { code: "E0107", fullName: "E0107_FORBIDDEN_RUST_OPTION_RESULT", level: "E", status: "现行" },
  { code: "E0108", fullName: "E0108_MISSING_ENSURES_FIELD_MUTATION", level: "E", status: "现行" },
  { code: "E0109", fullName: "E0109_DEFERRED_FEATURE_NOT_IN_MVP", level: "E", status: "现行" },
  { code: "E0110", fullName: "E0110_FORBIDDEN_COLONCOLON_PATH", level: "E", status: "现行" },
  { code: "E0111", fullName: "E0111_FORBIDDEN_FN_STYLE_DROP", level: "E", status: "现行" },
  { code: "E0112", fullName: "E0112_UNKNOWN_ATTRIBUTE", level: "E", status: "现行" },
  { code: "E0201", fullName: "E0201_USE_AFTER_OWN", level: "E", status: "现行" },
  { code: "E0202", fullName: "E0202_VIEW_INVALIDATION", level: "E", status: "现行" },
  { code: "E0203", fullName: "E0203_VIEW_STRUCT_ESCAPE", level: "E", status: "现行" },
  { code: "E0204", fullName: "E0204_EFFECT_GRANT_VIOLATION", level: "E", status: "现行" },
  { code: "E0205", fullName: "E0205_STACK_CLOSURE_ESCAPE", level: "E", status: "现行" },
  { code: "E0207", fullName: "E0207_LOCAL_VIEW_RETURN_ESCAPE", level: "E", status: "现行" },
  { code: "E0208", fullName: "E0208_MOVE_OUT_OF_SHARED_GC", level: "E", status: "vnext" },
  { code: "E0211", fullName: "E0211_IMPLICIT_MOVE_FORBIDDEN", level: "E", status: "现行" },
  { code: "E0212", fullName: "E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN", level: "E", status: "现行" },
  { code: "E0213", fullName: "E0213_FINALIZER_SIDE_EFFECT_FORBIDDEN", level: "E", status: "待重定" },
  { code: "E0214", fullName: "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP", level: "E", status: "现行" },
  { code: "E0215", fullName: "E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN", level: "E", status: "vnext" },
  { code: "E0216", fullName: "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN", level: "E", status: "现行" },
  { code: "E0217", fullName: "E0217_PAYLOAD_NOT_PLAIN", level: "E", status: "现行" },
  { code: "E0218", fullName: "E0218_ERROR_PARENT_CHAIN_VIOLATION", level: "E", status: "现行" },
  { code: "E0219", fullName: "E0219_DROP_HOOK_CONSUMES_SELF", level: "E", status: "现行" },
  { code: "E0220", fullName: "E0220_DIRECT_DROP_HOOK_CALL", level: "E", status: "现行" },
  { code: "E0221", fullName: "E0221_DROP_NOTHING_TO_RELEASE", level: "E", status: "现行" },
  { code: "E0222", fullName: "E0222_ASYNC_DROP_FORBIDDEN", level: "E", status: "vnext" },
  { code: "E0223", fullName: "E0223_OWN_REPEATED", level: "E", status: "现行" },
  { code: "E0224", fullName: "E0224_SPAWN_LOCAL_REQUIRES_CLOSURE_LITERAL", level: "E", status: "vnext" },
  { code: "E0225", fullName: "E0225_COPY_CAPTURE_NOT_COPYABLE", level: "E", status: "现行" },
  { code: "E0301", fullName: "E0301_REDUNDANT_HANDLE_NULLABLE", level: "E", status: "现行" },
  { code: "E0302", fullName: "E0302_NULLABLE_DYN", level: "E", status: "现行" },
  { code: "E0303", fullName: "E0303_BRAND_OUTSIDE_BUMPARENA", level: "E", status: "现行" },
  { code: "E0304", fullName: "E0304_NESTED_REF_CTOR", level: "E", status: "现行" },
  { code: "E0305", fullName: "E0305_NESTED_REF_CTOR_IN_INSTANTIATION", level: "E", status: "现行" },
  { code: "E0306", fullName: "E0306_NEW_REDUNDANT_HEAP_BOX", level: "E", status: "现行" },
  { code: "E0307", fullName: "E0307_NEW_NOT_CONSTRUCTIBLE", level: "E", status: "现行" },
  { code: "E0308", fullName: "E0308_NEW_UNKNOWN_OPTION", level: "E", status: "vnext" },
  { code: "E0309", fullName: "E0309_NEW_STACK_REQUIRES_FILL_ARRAY", level: "E", status: "vnext" },
  { code: "E0310", fullName: "E0310_NEW_STACK_ELEMENT_NOT_PLAIN", level: "E", status: "vnext" },
  { code: "E0311", fullName: "E0311_DECL_TYPE_NOT_VISIBLE", level: "E", status: "现行" },
  { code: "E0312", fullName: "E0312_LITERAL_TYPE_UNDETERMINED", level: "E", status: "现行" },
  { code: "E0313", fullName: "E0313_LITERAL_OUT_OF_RANGE", level: "E", status: "现行" },
  { code: "E0314", fullName: "E0314_CONSTRUCT_INIT_MISMATCH", level: "E", status: "现行" },
  { code: "E0315", fullName: "E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE", level: "E", status: "现行" },
  { code: "E0316", fullName: "E0316_NAME_SHADOWS_OUTER_NAME", level: "E", status: "现行" },
  { code: "E0317", fullName: "E0317_DUPLICATE_NAME", level: "E", status: "现行" },
  { code: "E0318", fullName: "E0318_GENERIC_ARGS_ON_MODULE", level: "E", status: "现行" },
  { code: "E0319", fullName: "E0319_PATTERN_SHAPE_MISMATCH", level: "E", status: "现行" },
  { code: "E0320", fullName: "E0320_REFUTABLE_PATTERN_IN_VAL", level: "E", status: "现行" },
  { code: "E0321", fullName: "E0321_BRAND_MISMATCH", level: "E", status: "vnext" },
  { code: "E0322", fullName: "E0322_ARENA_REF_OUTLIVES_DOMAIN", level: "E", status: "vnext" },
  { code: "E0323", fullName: "E0323_ARENA_MUT_NON_TRIVIAL", level: "E", status: "vnext" },
  { code: "E0324", fullName: "E0324_ARENA_WRITE_THROUGH_READONLY", level: "E", status: "vnext" },
  { code: "E0325", fullName: "E0325_ARENA_BORROW_OF_TRIVIAL", level: "E", status: "vnext" },
  { code: "E0326", fullName: "E0326_RCHECK_MUT_BORROW", level: "E", status: "vnext" },
  { code: "E0327", fullName: "E0327_ARENA_TYPE_NOT_STORABLE", level: "E", status: "vnext" },
  { code: "E0328", fullName: "E0328_ARENA_RETURN_UNMAPPED_DOMAIN", level: "E", status: "vnext" },
  { code: "E0329", fullName: "E0329_ARENA_ACCESS_UNPROVEN", level: "E", status: "vnext" },
  { code: "E0330", fullName: "E0330_ARENA_NARROW_REQUIRES_CALL", level: "E", status: "vnext" },
  { code: "E0331", fullName: "E0331_REDUNDANT_ARENA_NULLABLE", level: "E", status: "vnext" },
  { code: "E0501", fullName: "E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE", level: "E", status: "现行" },
  { code: "E0502", fullName: "E0502_CIRCULAR_DEPENDENCY", level: "E", status: "现行" },
  { code: "E0504", fullName: "E0504_UNEXPORTED_MODULE", level: "E", status: "现行" },
  { code: "E0505", fullName: "E0505_UNDECLARED_FFI_IMPORT", level: "E", status: "预留" },
  { code: "E0506", fullName: "E0506_IMPL_EFFECT_EXCEEDS_TRAIT", level: "E", status: "vnext" },
  { code: "E0507", fullName: "E0507_IMPL_PRECONDITION_STRENGTHENED", level: "E", status: "vnext" },
  { code: "E0508", fullName: "E0508_IMPL_POSTCONDITION_WEAKENED", level: "E", status: "vnext" },
  { code: "E0509", fullName: "E0509_SEMVER_BEHAVIORAL_REGRESSION", level: "E", status: "预留" },
  { code: "E0510", fullName: "E0510_UNDECLARED_RT_INTRINSIC", level: "E", status: "预留" },
  { code: "E0701", fullName: "E0701_AWAIT_OUTSIDE_ASYNC", level: "E", status: "vnext" },
  { code: "E0703", fullName: "E0703_REENTRANT_BLOCK_ON", level: "E", status: "vnext" },
  { code: "E0704", fullName: "E0704_CROSS_DOMAIN_SEND", level: "E", status: "vnext" },
  { code: "E0705", fullName: "E0705_LOCK_ACROSS_AWAIT", level: "E", status: "vnext" },
  { code: "E0706", fullName: "E0706_TLS_BORROW_ACROSS_AWAIT", level: "E", status: "vnext" },
  { code: "E0707", fullName: "E0707_REENTRANT_LOCK_ACQUIRE", level: "E", status: "vnext" },
  { code: "E0709", fullName: "E0709_MASKED_LOCK_ESCAPE", level: "E", status: "vnext" },
  { code: "E0711", fullName: "E0711_UNPROVEN_BOUNDS_CONTAINMENT", level: "E", status: "现行" },
  { code: "E0712", fullName: "E0712_FRAME_VIEW_ACROSS_AWAIT", level: "E", status: "vnext" },
  { code: "E0713", fullName: "E0713_MANAGED_IN_THREAD_LOCAL", level: "E", status: "vnext" },
  { code: "E0905", fullName: "E0905_TEST_LITERAL_OVERFITTING", level: "E", status: "现行" },
  { code: "W0301", fullName: "W0301_BOXED_OPTION_SUSPECT", level: "W", status: "现行" },
  { code: "W0302", fullName: "W0302_NONCANONICAL_SHARED", level: "W", status: "现行" },
  { code: "W0303", fullName: "W0303_NEW_STACK_CONSTANT_LENGTH", level: "W", status: "vnext" },
  { code: "W0708", fullName: "W0708_NESTED_LOCK_WITHOUT_TOTAL_ORDER", level: "W", status: "vnext" },
  { code: "W0710", fullName: "W0710_EXTERNAL_CALL_UNDER_MASKED_LOCK", level: "W", status: "vnext" },
  { code: "E0209", fullName: null, level: "E", status: "退役" },
  { code: "E0503", fullName: null, level: "E", status: "退役" },
  { code: "E0708", fullName: null, level: "E", status: "退役" },
];

/** 变体名 → 所属码（与全名同义，可在编译器中使用） */
export const VARIANT_NAMES: Readonly<Record<string, string>> = {
  E0105_JN_PARSE_ERROR: "E0105",
  E0105_JNI_PARSE_ERROR: "E0105",
};

/** 退役名 → 所属码（只许出现在叙述历史的规范正文中） */
export const RETIRED_NAMES: Readonly<Record<string, string>> = {
  E0202_ARENA_INVALIDATION: "E0202",
  E0209_ARENA_PTR_ESCAPE: "E0209",
  E0209_LOCAL_ARENA_ESCAPE: "E0209",
  E0709_MASKED_SYNC_ESCAPE: "E0709",
  W0710_EXTERNAL_CALL_UNDER_MASKED_SYNC: "W0710",
  E0217_PAYLOAD_TIER_UNSUPPORTED: "E0217",
};

export const PANIC_NAMES: readonly string[] = [
  "RUNTIME_BORROW_VIOLATION",
  "HANDLE_BORROW_VIOLATION",
  "HANDLE_STALE_RELEASE",
  "HANDLE_STALE_INVALIDATE",
  "HANDLE_POOL_DESTROYING",
  "HANDLE_DESTROY_WITH_LIVE_GUARD",
  "ARENA_STALE_ACCESS",
  "ARENA_BORROW_VIOLATION",
  "BORROW_COUNT_OVERFLOW",
  "STACK_ALLOC_FAILED",
  "INTEGER_OVERFLOW",
  "DIVIDE_BY_ZERO",
  "INDEX_OUT_OF_BOUNDS",
  "CONTRACT_VIOLATION",
  "OUT_OF_MEMORY",
  "STACK_OVERFLOW",
  "REFCOUNT_SATURATED",
  "STACK_ALLOC_BAD_LENGTH",
];

/** 故障名 → 级别（core/04 §7；退役名不列） */
export const PANIC_LEVELS: Readonly<Record<string, string>> = {
  RUNTIME_BORROW_VIOLATION: "可恢复",
  HANDLE_POOL_DESTROYING: "致命",
  HANDLE_DESTROY_WITH_LIVE_GUARD: "轻微",
  BORROW_COUNT_OVERFLOW: "可恢复",
  INTEGER_OVERFLOW: "可恢复",
  DIVIDE_BY_ZERO: "可恢复",
  INDEX_OUT_OF_BOUNDS: "可恢复",
  CONTRACT_VIOLATION: "可恢复",
  OUT_OF_MEMORY: "致命",
  STACK_OVERFLOW: "致命",
  REFCOUNT_SATURATED: "轻微",
  STACK_ALLOC_BAD_LENGTH: "可恢复",
};
