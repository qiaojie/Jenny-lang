// ============================================================================
// sema/builtin_target_alias —— `@builtin(target_alias)`（isize / usize）伴随类型映射单一定义处（P-37 Q7=A / 设计卡 FC-5）
//
// 依赖边界：零内部导入（纯字符串/规则函数）；供 `builtin_sync.ts`、`builtin_index.ts` 及 32/64 位单元测试共用。
// ============================================================================

export interface TargetAliasSpec {
  readonly target32: string;
  readonly target64: string;
}

/** 从 `@builtin(target_alias)` 表中自动查找同字长异符号伴随别名（`isize <-> usize`），零方法名特判。 */
export function companionTargetAliasOf(
  aliasName: string,
  targetAliases: Readonly<Record<string, TargetAliasSpec>>,
): { readonly alias: string; readonly spec: TargetAliasSpec } | null {
  const self = targetAliases[aliasName];
  if (self === undefined) return null;
  const flipSign = (t: string): string | null =>
    t.startsWith("i") ? `u${t.slice(1)}` : t.startsWith("u") ? `i${t.slice(1)}` : null;
  const peer32 = flipSign(self.target32);
  const peer64 = flipSign(self.target64);
  if (peer32 === null || peer64 === null) return null;
  for (const [otherAlias, otherSpec] of Object.entries(targetAliases)) {
    if (otherAlias !== aliasName && otherSpec.target32 === peer32 && otherSpec.target64 === peer64) {
      return { alias: otherAlias, spec: otherSpec };
    }
  }
  return null;
}

/**
 * 64 位源锚定的 `target_alias` 类型替换（设计卡 FC-5）：
 * - 以 64 位源声明的类型字符串 `anchor64Ty` 判定该位置是否为平台字长类型，防止 32 位下 `usize`（`target32 = "u32"`）
 *   将移位/旋转方法的定宽 `u32` 参数误替换为 `usize`；
 * - 形参位（`allowCompanion = false`）仅替换主别名 `spec.targetW`（及 `?` 形式）；
 * - 返回位（`allowCompanion = true`）同时替换同字长异符号伴随别名 `peer.targetW`（及 `?` 形式），
 *   使 `isize.unsigned_abs()` 在 64 位（`i64 -> u64`）与 32 位（`i32 -> u32`）下均精确映射为 `usize`。
 */
export function mapTargetAliasType(
  srcTy: string,
  anchor64Ty: string,
  aliasName: string,
  targetAliases: Readonly<Record<string, TargetAliasSpec>>,
  allowCompanion: boolean,
  width: 32 | 64 = 64,
): string {
  const spec = targetAliases[aliasName];
  if (spec === undefined) return srcTy;
  const targetW = width === 32 ? spec.target32 : spec.target64;
  if (anchor64Ty === spec.target64 && srcTy === targetW) return aliasName;
  if (anchor64Ty === `${spec.target64}?` && srcTy === `${targetW}?`) return `${aliasName}?`;
  if (allowCompanion) {
    const peer = companionTargetAliasOf(aliasName, targetAliases);
    if (peer !== null) {
      const peerW = width === 32 ? peer.spec.target32 : peer.spec.target64;
      if (anchor64Ty === peer.spec.target64 && srcTy === peerW) return peer.alias;
      if (anchor64Ty === `${peer.spec.target64}?` && srcTy === `${peerW}?`) return `${peer.alias}?`;
    }
  }
  return srcTy;
}

/**
 * 将单个目标别名源方法按 `width`（32 或 64）展开（以 64 位源方法 `anchor64Method` 锚定参数与返回位置）。
 * 现行编译器只传入 `width = 64`（`srcMethod === anchor64Method`），`width = 32` 专供 32/64 位对称性单元测试验证。
 */
export function expandTargetAliasMethodSig<P extends { readonly ty: string }>(
  srcMethod: { readonly params: readonly P[]; readonly retOk: string },
  anchor64Method: { readonly params: readonly P[]; readonly retOk: string },
  aliasName: string,
  targetAliases: Readonly<Record<string, TargetAliasSpec>>,
  width: 32 | 64 = 64,
): { readonly params: readonly P[]; readonly retOk: string } {
  return {
    params: srcMethod.params.map((p, idx) => ({
      ...p,
      ty: mapTargetAliasType(
        p.ty,
        anchor64Method.params[idx]?.ty ?? p.ty,
        aliasName,
        targetAliases,
        false,
        width,
      ),
    })),
    retOk: mapTargetAliasType(srcMethod.retOk, anchor64Method.retOk, aliasName, targetAliases, true, width),
  };
}
