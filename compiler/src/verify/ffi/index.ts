// ============================================================================
// verify/ffi/index —— FFI-1 静态检查子包统一门面
// ============================================================================

export {
  checkRawInnerWellformed,
  checkRawMethodCall,
  rawBuiltinMethodInfo,
  rawBuiltinMethodSig,
  type RawBuiltinMethodInfo,
} from "./raw_typing.ts";

export {
  checkFfiSignatureType,
  checkFfiSignatureTypes,
} from "./ffi_safe.ts";

export {
  checkUnsafeBoundary,
  type UnsafeBoundaryOptions,
} from "./unsafe_boundary.ts";
