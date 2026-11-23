// ============================================================================
// verify/arena/arena_typing —— 无品牌 Arena 族定型、兼容、方法消费与 FC-1 失败关闭
//
// 规范依据：next/04 §1.3、§4.1、§4.2、§6.2、§6.5、§6.6；next/00 §1.7.1；P-33 §9。
// 边界：仅处理无品牌 Arena（brand === null）；带品牌形态留 1b（仍由门禁报 E0109）。
// 单一真值源：全部 Arena 内建方法与 trait impl 经 BASE_BUILTIN_INDEX 消费 arena.jni，
// 零平行方法表，无模块级可变状态（E37 安全）。
// ============================================================================

import {
  type Coercion,
  type Expr,
  type FnDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import {
  builtinHostKeyAndArgs,
  lookupBuiltinMethod,
  lookupBuiltinTraitImpl,
} from "../../sema/builtin_index.ts";
import { arenaStorableType, isViewType, type PredIndex } from "../predicates.ts";
import { skip } from "../skip_audit.ts";
import { nomName } from "../type_names.ts";
import {
  E0109,
  E0216,
  E0323,
  E0324,
  E0327,
  E0329,
  E0331,
  E0339,
  E0345,
  E0515,
  W0306,
} from "../decl_check/codes.ts";
import {
  diag,
  expandTypeAlias,
  type DeclCheckCtx,
} from "../decl_check/context.ts";
import { normalizeTy, showType } from "../decl_check/ctfe.ts";
import {
  errorNamesOf,
  fullRet,
  substTypeParams,
  typeHeadName,
} from "../decl_check/type_utils.ts";

export type ArenaRefType = Extract<TypeExpr, { kind: "TypeRef" }> & {
  readonly ctor: "arena";
  readonly brand: null;
};

/** 是否为无品牌 `arena` 引用构造器（品牌版 `brand !== null` 归 1b） */
export function isUnbrandedArena(t: TypeExpr | null | undefined): t is ArenaRefType {
  return t !== null && t !== undefined && t.kind === "TypeRef" && t.ctor === "arena" && t.brand === null;
}

export function isArenaMut(t: ArenaRefType): boolean {
  return t.params.includes("mut");
}

export function isArenaStr(dc: DeclCheckCtx, t: ArenaRefType): boolean {
  const inn = expandTypeAlias(dc, t.inner) ?? t.inner;
  return inn.kind === "TypeName" && nomName(inn) === "str";
}

export function isArenaSlice(dc: DeclCheckCtx, t: ArenaRefType): boolean {
  const inn = expandTypeAlias(dc, t.inner) ?? t.inner;
  return inn.kind === "TypeSlice";
}

/** 抽象类型判定：泛型类型形参、`Self` 或关联类型投影（泛型报 E0515，具体类型报 E0327） */
export function isAbstractTypeForArena(
  dc: DeclCheckCtx,
  t: TypeExpr,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const r = expandTypeAlias(dc, t) ?? t;
  if (r.kind !== "TypeName") return false;
  if (r.path.length === 1) {
    const n = nomName(r);
    return n === "Self" || tpBounds.has(n) || dc.state.ctx.typeParams.has(n);
  }
  // 关联类型投影 `T.Item` / `Self.Item`
  const first = r.path[0]!;
  return first === "Self" || tpBounds.has(first) || dc.state.ctx.typeParams.has(first);
}

/** 查 `BASE_BUILTIN_INDEX` 消费 `arena.jni` 声明的无品牌 Arena 指针方法签名（零平行表） */
export function arenaBuiltinMethodSig(
  dc: DeclCheckCtx,
  recv: ArenaRefType,
  name: string,
  span: SourceSpan,
): { readonly params: readonly (TypeExpr | null)[]; readonly ret: TypeExpr | null; readonly isClone?: boolean } | null {
  const h = builtinHostKeyAndArgs(recv as unknown as import("../../frontend/surface_ast.ts").TypeExpr);
  if (h === null) return null;
  const m = lookupBuiltinMethod(h.host, name);
  if (m !== undefined) {
    const fn = m.decl as unknown as FnDecl;
    const tps: readonly TypeParam[] = h.args.length > 0
      ? [{ kind: "TypeParam", name: "T", bounds: null, span }]
      : [];
    const args = h.args as readonly TypeExpr[];
    const params = fn.params
      .filter((p) => !p.isSelf)
      .map((p) => (p.type ? (tps.length > 0 ? substTypeParams(p.type, tps, args) : p.type) : null));
    const rawRet = fullRet(fn.ret, span);
    const ret = rawRet !== null && tps.length > 0 ? substTypeParams(rawRet, tps, args) : rawRet;
    return { params, ret };
  }
  if (name === "clone") {
    const ti = lookupBuiltinTraitImpl(h.host, "Clone");
    if (ti !== undefined) {
      return { params: [], ret: recv, isClone: true };
    }
  }
  return null;
}

/** `BumpArena` 静态或实例方法是否存在于 `arena.jni`（经 `BASE_BUILTIN_INDEX`） */
export function lookupBumpArenaMethod(name: string, isStatic: boolean): FnDecl | null {
  const m = lookupBuiltinMethod("BumpArena", name);
  if (m === undefined) return null;
  const fn = m.decl as unknown as FnDecl;
  const hasSelf = fn.params.some((p) => p.isSelf);
  if (isStatic ? hasSelf : !hasSelf) return null;
  return fn;
}

/**
 * 校验具体或泛型类型 `elemTy` 满足 `ArenaStorable`（用于 `arena []T` 元素与 `BumpArena` 泛型方法实参）：
 * - 具体类型违例报 `E0327`（若同行已有 `E0327` 且 `dedupSameLine` 为真则跳过，防 P-33 §9.6 #6 双报）；
 * - 抽象类型（类型形参 / `Self` / 关联类型）违例报 `E0515`。
 */
export function checkArenaStorableArg(
  dc: DeclCheckCtx,
  elemTy: TypeExpr,
  span: SourceSpan,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
  predIx: PredIndex,
  satisfiesArenaStorable: (t: TypeExpr) => boolean,
  contextLabel: string,
  dedupSameLine = false,
): boolean {
  const resolved = expandTypeAlias(dc, elemTy) ?? elemTy;
  if (resolved.kind === "TypeName" && nomName(resolved) === "<opaque>") return true;
  if (satisfiesArenaStorable(resolved)) return true;

  if (isAbstractTypeForArena(dc, resolved, tpBounds)) {
    const n = resolved.kind === "TypeName" ? nomName(resolved) : typeHeadName(resolved);
    if (n === "Self") {
      diag(
        dc,
        E0515,
        `${contextLabel}：\`Self\` 不满足 \`ArenaStorable\` 约束；请为 trait 声明加上 \`: ArenaStorable\`（如 \`trait Node: ArenaStorable\`）`,
        span,
      );
    } else {
      diag(
        dc,
        E0515,
        `${contextLabel}不满足 \`ArenaStorable\` 约束；请为泛型形参补写 \`ArenaStorable\` 约束（如 \`<${typeHeadName(elemTy)}: ArenaStorable>\`）`,
        span,
      );
    }
    return false;
  }

  if (dedupSameLine) {
    const hasSameLineE0327 = dc.ledger.out.some(
      (d) => d.code === E0327 && d.span.file === span.file && d.span.startLine === span.startLine,
    );
    if (hasSameLineE0327) return false;
  }
  const ans = arenaStorableType(predIx, resolved);
  if (ans === "no" || isViewType(predIx, resolved) === "yes") {
    diag(
      dc,
      E0327,
      `${contextLabel}：具体类型 \`${showType(dc, elemTy)}\` 不满足 \`ArenaStorable\`（需要析构、含 \`gc\` 内容或为借用视图，不能存入 Arena，next/04 §6.2）`,
      span,
    );
    return false;
  }
  return true;
}

/**
 * 叶子兼容结果中针对无品牌 Arena 的专用报码与告警（`noteCompat` 调用）：
 * - 返回 `true` 表示已发专码（调用方不再发通用 `E0345`）；
 * - `arena(mut) []T → arena []T` 合法降级时补发 `W0306`（可由 `@safe` 消除）。
 */
export function noteArenaCompat(
  dc: DeclCheckCtx,
  cs: readonly Coercion[] | null,
  e: Expr,
  want0: TypeExpr,
  act0: TypeExpr,
  where: string,
  compatFn: (w: TypeExpr, a: TypeExpr) => boolean,
): boolean {
  const want = normalizeTy(dc, want0);
  const act = normalizeTy(dc, act0);
  if (want === null || act === null) return false;

  if (cs === null) {
    // 只读 `arena T` / `arena []T` 赋给可写 `arena(mut) T` / `arena(mut) []T` → E0324（非 E0345）
    if (
      isUnbrandedArena(want) &&
      isUnbrandedArena(act) &&
      isArenaMut(want) &&
      !isArenaMut(act) &&
      compatFn(want.inner, act.inner)
    ) {
      diag(
        dc,
        E0324,
        `${where}：只读 \`${showType(dc, act)}\` 不能当作可写 \`${showType(dc, want)}\` 使用（next/04 §4.2）`,
        e.span,
      );
      return true;
    }
    return false;
  }

  // `arena(mut) []T` 隐式窄化为只读 `arena []T` → 发 W0306（可由 `@safe("...")` 消除）
  if (
    isUnbrandedArena(want) &&
    isUnbrandedArena(act) &&
    !isArenaMut(want) &&
    isArenaMut(act) &&
    isArenaSlice(dc, want) &&
    isArenaSlice(dc, act)
  ) {
    diag(
      dc,
      W0306,
      `${where}：将可写切片 \`${showType(dc, act)}\` 窄化为只读 \`${showType(dc, want)}\`（不排除其他可写副本并发写入；确认安全请加 \`@safe("...")\`，next/04 §6.6）`,
      e.span,
    );
  }
  return false;
}

/**
 * 无品牌 Arena 的位置调用前缀 `.get_mut()?`（`a.get_mut()?.succ = b`、`s.get_mut()?[i] = v`）：
 * - 可写 `arena(mut) T` / `arena(mut) []T` 的 `.get_mut()?` 校验 `ArenaError` 通道后返回内层 `T` / `[]T`；
 * - 只读 `arena T` / `arena []T` 或 `.get()?` 报 `E0324`；
 * - 其余方法名报 `E0339`。
 */
export function arenaPlaceCallType(
  dc: DeclCheckCtx,
  rc: ArenaRefType,
  seg: { readonly name: string; readonly span: SourceSpan },
  checkErrChan: (where: string, errs: readonly string[], span: SourceSpan) => void,
  report: boolean,
): TypeExpr | null {
  if (seg.name === "get_mut") {
    if (!isArenaMut(rc)) {
      if (report) {
        diag(
          dc,
          E0324,
          `只读 \`${showType(dc, rc)}\` 不能经 \`.get_mut()?\` 形成可写位置（请使用 \`arena(mut)\`，next/04 §4.2）`,
          seg.span,
        );
      }
      return null;
    }
    if (isArenaStr(dc, rc)) {
      if (report) diag(dc, E0323, `\`arena str\` 恒只读，不支持 \`.get_mut()?\``, seg.span);
      return null;
    }
    if (report) {
      checkErrChan(`位置调用 \`.get_mut()?\``, ["ArenaError"], seg.span);
    }
    return expandTypeAlias(dc, rc.inner) ?? rc.inner;
  }
  if (seg.name === "get") {
    if (report) {
      diag(
        dc,
        E0324,
        `\`.get()?\` 返回只读值/视图，不能经它形成可写位置（写请用 \`.get_mut()?\`，next/04 §4.2）`,
        seg.span,
      );
    }
    return null;
  }
  if (report) {
    diag(dc, E0339, `\`${showType(dc, rc)}\` 不支持位置调用 \`.${seg.name}()?\``, seg.span);
  }
  return null;
}

/**
 * TEMP(T13)：无品牌 Arena 指针直接字段读 `n.k` 失败关闭报 `E0329`（退役时点：1b kill 点实例化溯源）。
 */
export function reportArenaDirectFieldRead(
  dc: DeclCheckCtx,
  recv: ArenaRefType,
  fieldName: string,
  span: SourceSpan,
): void {
  // TEMP(T13): 本单未做 kill 点溯源，无品牌 arena 指针直接字段读一律失败关闭报 E0329，1b 放宽
  diag(
    dc,
    E0329,
    `不能直接读取无品牌 \`${showType(dc, recv)}\` 的字段 \`${fieldName}\`（无法静态证明域存活且非空）；请改写为 \`x.get()?.${fieldName}\` 或 \`x.get_opt()\``,
    span,
  );
}

/**
 * TEMP(T13)：无品牌 Arena 指针直接字段写 `n.k = v`——只读报 `E0324`，可写报 `E0329`（1b 放宽）。
 */
export function reportArenaDirectFieldWrite(
  dc: DeclCheckCtx,
  recv: ArenaRefType,
  fieldName: string,
  span: SourceSpan,
): void {
  if (!isArenaMut(recv)) {
    diag(
      dc,
      E0324,
      `不能经只读 \`${showType(dc, recv)}\` 写入字段 \`${fieldName}\`（请改用 \`arena(mut)\` 并经 \`.get_mut()?.${fieldName} = ...\` 写入，next/04 §4.2）`,
      span,
    );
    return;
  }
  // TEMP(T13): 本单未做 kill 点溯源，无品牌 arena(mut) 直接字段写一律失败关闭报 E0329，1b 放宽
  diag(
    dc,
    E0329,
    `不能直接写入无品牌 \`${showType(dc, recv)}\` 的字段 \`${fieldName}\`（无法静态证明域存活且非空）；请改写为 \`x.get_mut()?.${fieldName} = ...\``,
    span,
  );
}

/**
 * 无品牌 Arena 指针上的方法调用判定（FC-1 精确边界）：
 * - `arena.jni` 指针自带方法（`get`/`get_opt`/`get_mut`/`set`/`len`/`at`/`eq`/`clone`）：合法放行（其中 `arena(mut) []T` 的 `get`/`get_opt` 发 `W0306`）；
 * - 只读 `arena T`/`arena []T` 调 `get_mut`/`set`：报 `E0324`；
 * - 目标值类型 `T` 自身存在该方法：只读指针调 `mut self` 报 `E0324`，否则 `TEMP(T13)` 报 `E0329`；
 * - 指针与 `T` 均无该方法：报 `E0339`（清零 §2.1a 跳过点 #1）。
 */
export function checkArenaMethodCall(
  dc: DeclCheckCtx,
  recv: ArenaRefType,
  methodName: string,
  span: SourceSpan,
  innerHasMethod: (inner: TypeExpr, name: string) => { readonly exists: boolean; readonly isMutSelf: boolean },
): void {
  const builtinSig = arenaBuiltinMethodSig(dc, recv, methodName, span);
  if (builtinSig !== null) {
    if (isArenaMut(recv) && isArenaSlice(dc, recv) && (methodName === "get" || methodName === "get_opt")) {
      diag(
        dc,
        W0306,
        `对可写切片 \`${showType(dc, recv)}\` 调用 \`.${methodName}()\` 借出只读 \`[]T\` 视图（不排除其他可写副本写入；确认安全请加 \`@safe("...")\`，next/04 §6.6）`,
        span,
      );
    }
    return;
  }
  // 品牌收窄方法 `narrow_to` 归 1b（品牌参数体系未放开）：MVP 门禁下直接报 E0109，不落 gated 也不触发覆盖守卫崩溃；`--allow-vnext` 时不叠 E0109
  if (methodName === "narrow_to") {
    if (!dc.in.allowVnext) {
      diag(
        dc,
        E0109,
        `品牌收窄方法 \`.narrow_to()\` 属于品牌 Arena 体系（S2.3-1b），当前 MVP 门禁未开放（next/04 §4.4）`,
        span,
      );
    }
    return;
  }
  // 只读指针调可写专属方法 `get_mut` / `set` → E0324
  if (!isArenaMut(recv) && (methodName === "get_mut" || methodName === "set")) {
    if (isArenaStr(dc, recv)) {
      diag(dc, E0323, `\`arena str\` 恒只读，不支持 \`.${methodName}()\``, span);
    } else {
      diag(
        dc,
        E0324,
        `只读 \`${showType(dc, recv)}\` 不支持写入方法 \`.${methodName}()\`（请使用 \`arena(mut)\`，next/04 §4.2）`,
        span,
      );
    }
    return;
  }
  const inner = expandTypeAlias(dc, recv.inner) ?? recv.inner;
  const im = innerHasMethod(inner, methodName);
  if (im.exists) {
    if (im.isMutSelf && !isArenaMut(recv)) {
      diag(
        dc,
        E0324,
        `不能经只读 \`${showType(dc, recv)}\` 调用 \`mut self\` 方法 \`${methodName}\`（next/04 §4.2）`,
        span,
      );
      return;
    }
    // TEMP(T13): 本单未做 kill 点溯源，无品牌 arena 指针直接调 T 自身方法一律失败关闭报 E0329，1b 放宽
    diag(
      dc,
      E0329,
      `不能直接经无品牌 \`${showType(dc, recv)}\` 调用内层方法 \`${methodName}\`（无法静态证明域存活且非空）；请改写为 \`x.${im.isMutSelf ? "get_mut()?" : "get()?"}.${methodName}(...)\``,
      span,
    );
    return;
  }
  diag(
    dc,
    E0339,
    `\`${showType(dc, recv)}\` 没有方法 \`${methodName}\`（可用指针方法见 next/04 与 arena.jni）`,
    span,
  );
}

/**
 * TEMP(T13)：无品牌 Arena 显式 `*p` / `*p = v` 失败关闭报 `E0329`（退役时点：1b）。
 */
export function reportArenaDirectDeref(dc: DeclCheckCtx, recv: ArenaRefType, span: SourceSpan): void {
  // TEMP(T13): 本单未做 kill 点溯源，无品牌 arena 显式 *p 一律失败关闭报 E0329，1b 放宽
  diag(
    dc,
    E0329,
    `不能直接解引用无品牌 \`${showType(dc, recv)}\`（\`*p\` 需要域存活且非空证明）；请改写为 \`p.get()?\` / \`p.get_opt()\` / \`p.set(v)?\``,
    span,
  );
}

/**
 * TEMP(T13)：无品牌 `arena []T` / `arena(mut) []T` 元素下标 `s[i]` 与 `for x in s` 失败关闭报 `E0329`（子切片 `s[i..j]` 合法放行）。
 */
export function reportArenaDirectIndex(
  dc: DeclCheckCtx,
  recv: ArenaRefType,
  isWrite: boolean,
  span: SourceSpan,
): void {
  if (isWrite && !isArenaMut(recv)) {
    diag(
      dc,
      E0324,
      `不能经只读 \`${showType(dc, recv)}\` 写入元素（请改用 \`arena(mut) []T\` 并经 \`s.get_mut()?[i] = ...\` 写入，next/04 §4.2）`,
      span,
    );
    return;
  }
  if (isArenaStr(dc, recv)) {
    diag(
      dc,
      E0339,
      `\`arena str\` 不提供单点下标 \`s[i]\`（仅支持子串 \`s[i..j]\` 或 \`s.get()?\`，next/04 §6.5）`,
      span,
    );
    return;
  }
  // TEMP(T13): 本单未做 kill 点溯源，无品牌 arena 切片单元素下标 s[i] 一律失败关闭报 E0329，1b 放宽
  diag(
    dc,
    E0329,
    `不能直接对无品牌 \`${showType(dc, recv)}\` 做单元素下标${isWrite ? "写入" : "读取"}；请改写为 \`s.${isWrite ? "get_mut()?[i] = ..." : "get()?[i]\` 或 \`s.at(i).get()?"}\``,
    span,
  );
}

export function reportArenaDirectFor(dc: DeclCheckCtx, recv: ArenaRefType, span: SourceSpan): void {
  // TEMP(T13): 本单未做 kill 点溯源，直接对无品牌 arena 切片/字符串做 for 迭代一律失败关闭报 E0329，1b 放宽
  diag(
    dc,
    E0329,
    `不能直接对无品牌 \`${showType(dc, recv)}\` 做 \`for\` 迭代（无法静态证明域存活且非空）；请先写 \`val v = s.get()?\` 再遍历 \`v\``,
    span,
  );
}

/**
 * 无品牌 Arena 指针的比较运算符检查（next/04 §4.2、next/01 §1.2）：
 * - 返回 `"ok"` 表示合法放行，`"err"` 表示已报码拒绝，`false` 表示非无品牌 Arena 比较。
 */
export function checkArenaComparison(
  dc: DeclCheckCtx,
  op: string,
  leftExpr: Expr,
  rightExpr: Expr,
  lt0: TypeExpr | null,
  rt0: TypeExpr | null,
  span: SourceSpan,
  compatFn: (w: TypeExpr, a: TypeExpr) => boolean,
): "ok" | "err" | false {
  const lt = lt0 !== null ? (expandTypeAlias(dc, lt0) ?? lt0) : null;
  const rt = rt0 !== null ? (expandTypeAlias(dc, rt0) ?? rt0) : null;
  const lArena = isUnbrandedArena(lt);
  const rArena = isUnbrandedArena(rt);
  if (!lArena && !rArena) return false;

  // `p == null` / `p != null` 合法（无品牌 arena 指针内建可空，C15 同口径）
  if (leftExpr.kind === "NullExpr" || rightExpr.kind === "NullExpr") {
    if (op === "==" || op === "!=") return "ok";
    diag(dc, E0339, `\`${showType(dc, (lArena ? lt : rt)!)}\` 不支持有序比较运算符 \`${op}\``, span);
    return "err";
  }

  // 有序比较 `<` / `<=` / `>` / `>=`：arena 指针不实现 Ord → E0339
  if (op !== "==" && op !== "!=") {
    diag(
      dc,
      E0339,
      `\`${showType(dc, (lArena ? lt : rt)!)}\` 不支持有序比较运算符 \`${op}\`（arena 胖指针只实现身份 \`Eq\`，不实现 \`Ord\`，next/01 §1.2）`,
      span,
    );
    return "err";
  }

  // `==` / `!=`：双方均为无品牌 arena 且内层兼容 → 身份判等合法
  if (lArena && rArena) {
    if (compatFn(lt!.inner, rt!.inner) || compatFn(rt!.inner, lt!.inner)) {
      return "ok";
    }
    diag(
      dc,
      E0345,
      `运算符 \`${op}\` 两侧的 arena 指针类型不兼容：\`${showType(dc, lt!)}\` 与 \`${showType(dc, rt!)}\``,
      span,
    );
    return "err";
  }

  // 一侧是 arena 指针、另一侧是值类型 / 字面量 / str / []T → E0345（提示按内容比较写 p.get()? == v）
  const aTy = (lArena ? lt : rt)!;
  const vTy = lArena ? rt : lt;
  const vDesc = vTy !== null ? `\`${showType(dc, vTy)}\`` : "值/字面量";
  diag(
    dc,
    E0345,
    `\`${showType(dc, aTy)}\` 与 ${vDesc} 不能直接用 \`${op}\` 比较（arena 胖指针 \`==\` 比较身份，next/04 §4.2）；按内容比较请显式写 \`p.get()? ${op} ...\``,
    span,
  );
  return "err";
}

/** 路径中任一前缀是否为 `arena` 胖指针（next/04 §4.2：经 arena 胖指针字段路径永不窄化） */
export function hasArenaPrefixInExpr(
  dc: DeclCheckCtx,
  e: Expr,
  synthFn: (x: Expr) => TypeExpr | null,
): boolean {
  let cur: Expr = e;
  while (cur.kind === "FieldExpr") {
    const t = expandTypeAlias(dc, synthFn(cur.target));
    if (t !== null && t.kind === "TypeRef" && t.ctor === "arena") return true;
    cur = cur.target;
  }
  return false;
}

/** 辅助：从 `ErrorSpec` 校验并提取错误名列表 */
export { errorNamesOf };
