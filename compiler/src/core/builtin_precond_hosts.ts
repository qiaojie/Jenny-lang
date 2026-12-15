// ============================================================================
// core/builtin_precond_hosts —— 内建前置条件表的规范宿主名与 next/10 宿主列单一映射（D283）
//
// 依赖边界：零导入（纯叶子常量与类型）；供 `sema/builtin_sync.ts`、`runtime/jrt.ts` 及测试共用，
// 避免生成器与运行期各自维护宿主名字符串导致静默失配（验收复核 M8）。
// ============================================================================

/** 内建前置条件表键与 `jrt` 分派共用的规范宿主名常量（唯一定义处） */
export const BUILTIN_PRECOND_HOST = {
  Vec: "Vec",
  SlotBuf: "SlotBuf",
  InlineBuf: "InlineBuf",
  Slice: "Slice",
  MutSlice: "MutSlice",
  Array: "Array",
  BumpArena: "BumpArena",
  ArenaRef: "ArenaRef",
  ArenaMutRef: "ArenaMutRef",
  ArenaStr: "ArenaStr",
  ArenaSlice: "ArenaSlice",
  ArenaMutSlice: "ArenaMutSlice",
  String: "String",
  StringBuf: "StringBuf",
  str: "str",
  literal: "literal",
  f32: "f32",
  f64: "f64",
  char: "char",
} as const;

export type BuiltinPrecondHost = (typeof BUILTIN_PRECOND_HOST)[keyof typeof BUILTIN_PRECOND_HOST];

/** 规范宿主名闭集 */
export const BUILTIN_PRECOND_HOSTS: ReadonlySet<BuiltinPrecondHost> = new Set(
  Object.values(BUILTIN_PRECOND_HOST),
);

/**
 * next/10 表 4 宿主列写法（去除反引号与首尾空白后）→ 规范宿主名。
 * `builtin-sync` / `builtin-check` 生成或核对 `BUILTIN_PRECONDITIONS` 时唯一查此表；
 * 未登记的宿主写法若带有 `requires` 将直接报错（失败关闭）。
 */
export const NEXT10_HOST_TO_PRECOND_HOST: Readonly<Record<string, BuiltinPrecondHost>> = {
  "Vec<T>": BUILTIN_PRECOND_HOST.Vec,
  "SlotBuf<T>": BUILTIN_PRECOND_HOST.SlotBuf,
  "InlineBuf<T, N>": BUILTIN_PRECOND_HOST.InlineBuf,
  "[]T": BUILTIN_PRECOND_HOST.Slice,
  "mut []T": BUILTIN_PRECOND_HOST.MutSlice,
  "[N]T": BUILTIN_PRECOND_HOST.Array,
  "BumpArena": BUILTIN_PRECOND_HOST.BumpArena,
  "arena T": BUILTIN_PRECOND_HOST.ArenaRef,
  "arena(mut) T": BUILTIN_PRECOND_HOST.ArenaMutRef,
  "arena str": BUILTIN_PRECOND_HOST.ArenaStr,
  "arena []T": BUILTIN_PRECOND_HOST.ArenaSlice,
  "arena(mut) []T": BUILTIN_PRECOND_HOST.ArenaMutSlice,
  "String": BUILTIN_PRECOND_HOST.String,
  "StringBuf": BUILTIN_PRECOND_HOST.StringBuf,
  "str": BUILTIN_PRECOND_HOST.str,
  "literal": BUILTIN_PRECOND_HOST.literal,
  "f32": BUILTIN_PRECOND_HOST.f32,
  "f64": BUILTIN_PRECOND_HOST.f64,
  "char": BUILTIN_PRECOND_HOST.char,
};

/** 查 next/10 宿主列写法对应的规范宿主名；未登记返回 `undefined` */
export function lookupBuiltinPrecondHost(rawHost: string): BuiltinPrecondHost | undefined {
  const cleaned = rawHost.replace(/`/g, "").trim();
  return Object.prototype.hasOwnProperty.call(NEXT10_HOST_TO_PRECOND_HOST, cleaned)
    ? NEXT10_HOST_TO_PRECOND_HOST[cleaned]
    : undefined;
}
