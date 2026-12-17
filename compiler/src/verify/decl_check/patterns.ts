// decl_check/patterns.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { type ConstructExpr, type Expr, type MatchExpr, type Pattern, type TypeExpr } from "../../core/ast.ts";
import { dynDowncast, dynFormOf } from "../dyn_downcast.ts";
import { nomName, variantPathOf } from "../../sema/type_names.ts";
import { skip } from "../skip_audit.ts";
import { evalConstTypeQuery } from "../../sema/type_id.ts";
import { trivialCopyBlame, trivialCopyType } from "../../sema/predicates.ts";
import { intLitValue } from "../../sema/type_subst.ts";
import { BUILTIN_CONST_MAP } from "../../sema/builtins.ts";
import { E0313, E0319, E0345, E0216, E0339, E0337, E0315, E0314, E0340, E0344, E0352, E0348, E0519 } from "./codes.ts";
import {
  lastSeg,
  OPAQUE,
  TYPE_KINDS,
  substTypeParams,
  typeHeadName,
  scalarOf,
  NONCONSTRUCTIBLE_HEADS,
  siteOf,
  SCALARS,
  ISIZE,
} from "./type_utils.ts";
import { resolveStaticAssocConst } from "./decl_index.ts";
import {
  expandTypeAlias,
  diag,
  variantOf,
  patHeadName,
  knownName,
  resolveTypeName,
  unkCat,
  errReportedAt,
  hostNameOf,
  resolveNominalHost,
  resolveTypeHost,
  checkFieldVisible,
  isFieldVisible,
  effect,
  type DeclCheckCtx,
} from "./context.ts";
import { showType, evalConstVal } from "./ctfe.ts";
import { satisfiesTrait } from "./bounds.ts";
import { literalOnly, literalCompatCo, litRangeCheck, literalTyOf, badLitCandidate } from "./literals.ts";
import { typeSame } from "./compat.ts";
import { synth, resolveExprType } from "./synth.ts";
import { reportUnprovable } from "./unprovable.ts";

// --- E0319 形状 ---
export const checkPattern = (dc: DeclCheckCtx, p: Pattern, scrutTy: TypeExpr | null = null): void => {
  // D85（next/01 §2.3）：dyn 被匹配值上的 `Concrete(v)` 是向下转型，不按结构体位置模式判 E0319
  const dscrut = scrutTy === null ? null : expandTypeAlias(dc, scrutTy) ?? scrutTy;
  const dcast = dynDowncast(p, dscrut);
  if (dcast !== null) { checkPattern(dc, dcast.inner); return; }
  // D92 ②（next/01 §2.3）：dyn 上的向下转型只有 `Concrete(v)` 一种写法，记录形态 `Concrete { f: x }` 不允许
    if (p.kind === "PatternVariant" && p.record !== null && dynFormOf(dscrut) !== null) {
      diag(dc, E0319, `\`dyn\` 上的向下转型只有 \`${p.type.path.join(".")}(v)\` 一种写法，不能用记录形态 \`${p.type.path.join(".")} { … }\``, p.span);
    return;
    }
    if (p.kind === "PatternVariant") {
    const vi = variantOf(dc, p.type);
    if (vi === null) {
      // 台账 D74：结构体的记录模式与变体的记录模式查同一套字段名——不存在的字段、重复的字段报 E0319
      const st = p.record !== null || p.tuple !== null ? dc.in.idx.structs.get(patHeadName(dc, p.type)) : undefined;
      // 结构体的字段是具名的，没有位置形态：`R(t)` 不是合法的结构体模式（台账 T4-M3）；无载荷形态（`is R`、`R {}`）是类型测试，规范没写，不判
      if (st !== undefined && p.tuple !== null) {
          diag(dc, E0319, `结构体 \`${p.type.path.join(".")}\` 的字段是具名的，不能用位置模式解构（写 \`${p.type.path.join(".")} { 字段: 模式 }\`）`, p.span);
        return;
      }
      if (st !== undefined && p.record !== null) {
        const stKey = patHeadName(dc, p.type);
        const decl = new Set(st.members.filter((m) => m.kind === "FieldDecl").map((m) => m.name));
        const dup = new Set<string>();
        for (const f of p.record) {
          if (!decl.has(f.name)) diag(dc, E0319, `结构体 \`${p.type.path.join(".")}\` 没有字段 \`${f.name}\``, f.span);
          else if (dup.has(f.name)) diag(dc, E0319, `字段模式 \`${f.name}\` 重复`, f.span);
          else checkFieldVisible(dc, stKey, f.name, f.span); // P-26 站点 4（11a）：先判存在，再判显式指名字段可见性；省略不可见字段合法
          dup.add(f.name);
          if (f.pattern) checkPattern(dc, f.pattern);
        }
      }
      return;
    }
    const v = vi.variant;
    const name = p.type.path.join(".");
    if (v.recordPayload !== null) {
      if (p.tuple !== null) { diag(dc, E0319, `具名字段变体 \`${name}\` 不能用位置模式解构`, p.span); return; }
      if (p.record !== null) {
        const decl = new Set(v.recordPayload.map((f) => f.name));
        const dup = new Set<string>();
        for (const f of p.record) {
          if (!decl.has(f.name)) diag(dc, E0319, `变体 \`${name}\` 没有字段 \`${f.name}\``, f.span);
          else if (dup.has(f.name)) diag(dc, E0319, `字段模式 \`${f.name}\` 重复`, f.span);
          dup.add(f.name);
          if (f.pattern) checkPattern(dc, f.pattern);
        }
      }
      return;
    }
    if (v.tuplePayload !== null) {
      if (p.record !== null) { diag(dc, E0319, `元组变体 \`${name}\` 不能用字段模式解构`, p.span); return; }
      if (p.tuple !== null) {
        if (p.tuple.length !== v.tuplePayload.length) {
            diag(dc, E0319, `位置模式个数 ${p.tuple.length} 与变体 \`${name}\` 声明个数 ${v.tuplePayload.length} 不符`, p.span);
          return;
        }
        for (const sub of p.tuple) checkPattern(dc, sub);
      }
      return;
    }
    if (p.tuple !== null || p.record !== null) diag(dc, E0319, `单元变体 \`${name}\` 没有载荷可解构`, p.span);
    return;
  }
  // some/ok/err 与元组模式的内层模式继续检查
  if (p.kind === "PatternSome") {
    const ex = scrutTy === null ? null : expandTypeAlias(dc, scrutTy) ?? scrutTy;
    checkPattern(dc, p.inner, ex?.kind === "TypeNullable" ? ex.inner : null);
  } else if (p.kind === "PatternOk" || p.kind === "PatternErr") {
    checkPattern(dc, p.inner);
  } else if (p.kind === "PatternTuple") {
    const ex = scrutTy === null ? null : expandTypeAlias(dc, scrutTy) ?? scrutTy;
    for (const [i, sub] of p.items.entries()) {
      checkPattern(dc, sub, ex?.kind === "TypeTuple" ? (ex.items[i] ?? null) : null);
    }
  }
};

export const isRefutable = (dc: DeclCheckCtx, p: Pattern): boolean => {
  switch (p.kind) {
      case "PatternWildcard": case "PatternBinding": return false;
      case "PatternLiteral": case "PatternSome": case "PatternOk": case "PatternErr": return true;
      case "PatternTuple": return p.items.some((sub) => isRefutable(dc, sub));
      case "PatternVariant": {
      const vi = variantOf(dc, p.type);
      if (vi !== null) return true; // 变体模式可反驳
      return !dc.in.idx.structs.has(patHeadName(dc, p.type)); // struct 解构不可反驳；未知路径按可反驳
    }
  }
};

/** 二次复验 R-B3：`some`/`ok`/`err` 模式用在可证不符的类型上报 E0345，不绑 OPAQUE 蒙混；推不出/不透明的宿主不判 */
export const checkPatternShape = (dc: DeclCheckCtx, p: Pattern, ty0: TypeExpr, depth = 0, matchArmTop = false): void => {
  if (depth > 16) return;
  const ty = expandTypeAlias(dc, ty0) ?? ty0;
  if (ty === null || ty === undefined) return;
  // 可证明的「非 want 形」：裸名字限 knownName（typeParam/opaque/未知名不判）；结构形除 TypeDyn 外均可证
  const provableWrong = (want: "nullable" | "result"): boolean => {
    const good = want === "nullable" ? ty.kind === "TypeNullable" : ty.kind === "TypeResult";
    if (good) return false;
      if (ty.kind === "TypeName") {
      const n = nomName(ty);
        if (n === "<opaque>" || n === "never" || dc.state.ctx.typeParams.has(n) || !knownName(dc, n)) return false;
      return true;
    }
      if (want === "nullable" ? ty.kind === "TypeResult" : ty.kind === "TypeNullable") return true;
    return ty.kind === "TypeArray" || ty.kind === "TypeSlice" || ty.kind === "TypeTuple" ||
        ty.kind === "TypeFn" || ty.kind === "TypeRef";
  };
  /** R5d（next/00 §5.1、core/01）：`some(...)` 与 `null` 模式要求被测表达式的静态类型可空——两个模式共用这一处判定 */
  const needNullable = (tag: string): void => {
      if (ty.kind === "TypeName" && dc.state.ctx.typeParams.has(nomName(ty))) {
        diag(dc, E0345, `模式 \`${tag}\` 要求静态类型已知可空（\`T?\`），类型形参 \`${lastSeg(ty)}\` 未知可空`, p.span);
      return;
    }
      if (provableWrong("nullable")) {
        const isBuiltinNullable =
          ty.kind === "TypeRef" &&
          (ty.ctor === "arena" ||
            (ty.ctor === "handle" && !ty.params.includes("own")) ||
            (ty.ctor === "gc" && ty.params.includes("weak")));
        const hint = isBuiltinNullable ? "（内建可空指针判空请改用 `== null` / `!= null`）" : "";
        diag(dc, E0345, `模式 \`${tag}\` 要求可空类型 \`T?\`，实得 \`${showType(dc, ty)}\`${hint}`, p.span);
      }
  };
  // D85：向下转型——子模式照常查；栈 `dyn` 上 `own` 的 E0211 由所有权检查器报（宿主只是借用，next/01 §2.3），这里不再重报。
  // 具体类型是否实现该 trait 的判定，规范没写报什么码，待裁定（日志“没做 / 交接”）
  const dcast = dynDowncast(p, ty);
  if (dcast !== null) {
    // D92 ①（next/01 §2.3）：还原成的具体类型须实现该 dyn 的 trait，否则这个向下转型永不命中——报 E0345。
    // 具体类型解析不出（外部不透明、未声明）时不判，由名字解析与外部成员归因处理
    const dynTy = ty.kind === "TypeRef" ? ty.inner : ty;
    const cn = nomName(dcast.concrete);
    // 台账 D92 保留项：内建与标量（`i64`、`String`、`Vec<T>`……）同判——凡是名字能解析成已声明 / 内建类型的都判，泛型占位与外部名不判
    if (dynTy.kind === "TypeDyn" && !dc.state.ctx.typeParams.has(cn) && resolveTypeName(dc, cn) === "declared" && !satisfiesTrait(dc, dcast.concrete as TypeExpr, nomName(dynTy.target), dc.state.ctx.typeParams)) {
        diag(dc, E0345, `向下转型的具体类型 \`${showType(dc, dcast.concrete as TypeExpr)}\` 没有实现 \`${showType(dc, dynTy.target as TypeExpr)}\`，这个 \`dyn\` 里永远装不到它`, p.span);
    }
    checkPatternShape(dc, dcast.inner, dcast.concrete as TypeExpr, depth + 1);
    return;
  }
  // P-28 附录 C `R2`（台账 D100、D242，用户 2026-11-26 Q4 拍板；core/02 §2.3.1 第 5 条）：
  // 被测值是 heap / borrow / gc 壳（含嵌套位置，gc dyn 向下转型已由上方 dcast 放行）时，匹配内层变体 / 结构体模式必须显式写 `*e`。
  // borrow / gc 报 E0345；heap 对齐 D97：内层与模式头异型报 E0345，同型（隐式脱壳）报 E0216
  if (ty.kind === "TypeRef" && (ty.ctor === "heap" || ty.ctor === "borrow" || ty.ctor === "gc" || ty.ctor === "raw") && p.kind === "PatternVariant" && (expandTypeAlias(dc, ty.inner) ?? ty.inner).kind !== "TypeDyn") {
    if (ty.ctor === "raw") {
      diag(
        dc,
        E0345,
        `被测值是原生指针 \`${showType(dc, ty)}\`：禁止直接用结构体或变体模式 \`${p.type.path.join(".")}\` 解构（请在 \`mask [Unsafe]\` 块内显式调用 \`.read()\` 后再匹配）`,
        p.span,
      );
      return;
    }
    const inner = expandTypeAlias(dc, ty.inner) ?? ty.inner;
    const vi0 = variantOf(dc, p.type);
    const patHead0 = patHeadName(dc, p.type);
    const patOwner0 = vi0 !== null ? (p.type.path.length >= 2 ? vi0.ownerName : null) : (dc.in.idx.structs.has(patHead0) ? patHead0 : null);
    const heapInnerMismatch = ty.ctor === "heap" && patOwner0 !== null && inner.kind === "TypeName" && knownName(dc, nomName(inner)) && nomName(inner) !== patOwner0;
    if (heapInnerMismatch) {
      diag(
        dc,
        E0345,
        `被测值是 \`${showType(dc, ty)}\`：模式 \`${p.type.path.join(".")}\` 的类型 \`${patOwner0}\` 与内层类型 \`${showType(dc, inner)}\` 不相容`,
        p.span,
      );
      return;
    }
    const gcWeakTip = ty.ctor === "gc" && ty.params.includes("weak")
      ? "先调 `.upgrade()` 并判空窄化后再写 `*p` 匹配"
      : "显式写 `*`（match *p { … } / if *p is …）";
    diag(dc,
      ty.ctor === "heap" ? E0216 : E0345,
      `被测值是 \`${showType(dc, ty)}\`：匹配它里面的 \`${p.type.path.join(".")}\` 要${gcWeakTip}；不写 * 的模式匹配不允许直接脱壳（core/02 §2.3.1）`,
      p.span,
    );
    return;
  }
  // P-29 FC-8：引用壳上直接写元组模式——heap / arena 报 E0216（隐式脱壳），borrow / handle / gc 报 E0345（与 PatternVariant 对称）
  if (ty.kind === "TypeRef" && p.kind === "PatternTuple") {
    if (ty.ctor === "heap" || ty.ctor === "arena") {
      const hint = ty.ctor === "heap"
        ? "请先显式解引用 `*p`（或消费拆盒 `own *p`）后再用元组模式解构"
        : "请先经 `p.get()?` 或 `p.get_opt()` 取值后再用元组模式解构";
      diag(dc, E0216, `被测值是 \`${showType(dc, ty)}\`：不能直接用元组模式隐式脱壳解构（${hint}）`, p.span);
      return;
    }
    if (ty.ctor === "borrow" || ty.ctor === "handle" || ty.ctor === "gc" || ty.ctor === "raw") {
      const hint = ty.ctor === "borrow"
        ? "请先显式写 `*g` 再用元组模式解构"
        : ty.ctor === "raw"
          ? "请在 `mask [Unsafe]` 块内显式调用 `.read()` 后再用元组模式解构"
          : ty.ctor === "gc"
            ? (ty.params.includes("weak") ? "请先调 `.upgrade()` 判空窄化后再写 `*p` 解构" : "请先显式写 `*g` 再用元组模式解构")
            : "请先经 `h.get()?` 或 `h.get_mut()?` 取 guard，再写 `*g` 解构";
      diag(dc, E0345, `被测值是 \`${showType(dc, ty)}\`：不能直接用元组模式解构（${hint}）`, p.span);
      return;
    }
  }
  if (ty.kind === "TypeRef" && ty.ctor === "raw" && p.kind === "PatternLiteral" && p.litKind !== "null") {
    diag(
      dc,
      E0345,
      `被测值是原生指针 \`${showType(dc, ty)}\`：不能直接用字面量模式匹配（请在 \`mask [Unsafe]\` 块内显式调用 \`.read()\` 后再匹配）`,
      p.span,
    );
    return;
  }
  // S2.3-1a/1d FC-7（next/04 §4.1、§6.5）：`arena` 指针不能用结构/变体或非空字面量模式直接解构（绕过 get() 校验即未证直接访问 / 隐式脱壳），
  // 无论顶层还是嵌套模式位置一律失败关闭报 E0216（提示先经 p.get()? / p.get_opt() 取值再匹配）
  if (
    ty.kind === "TypeRef" &&
    ty.ctor === "arena" &&
    (p.kind === "PatternVariant" || (p.kind === "PatternLiteral" && p.litKind !== "null"))
  ) {
    const what = p.kind === "PatternVariant" ? `模式 \`${p.type.path.join(".")}\`` : `字面量模式`;
    diag(
      dc,
      E0216,
      `被测值是 \`${showType(dc, ty)}\`：不能直接用${what}解构 arena 对象（绕过了域存活与非空校验，属于隐式脱壳，next/04 §4.1）；请先经 \`p.get()?\` 或 \`p.get_opt()\` 取值后再匹配`,
      p.span,
    );
    return;
  }
  // 台账 D82（next/00 §5.1，用户 2026-11-16 裁定 ②）：被匹配位置的静态类型就是结构体 `R` 时，
  // 裸 `R`（`r is R`，文法里是名字恰为类型名的绑定）与空记录 `R {}` 是恒真的类型测试，没有可解构的内容——报 E0319。
  // `match` 臂顶层单独写的 `R` 仍是绑定名（现行规则，E0316 管），不在此列；`dyn` 向下转型已在上面按 D92 处理
  const rName = ty.kind === "TypeName" ? nomName(ty) : null;
  const rDecl = rName !== null ? dc.in.idx.structs.get(rName) : undefined;
  if (rDecl !== undefined && rName !== null) {
    // 裸名可以是结构体名，也可以是指向它的类型别名名（`type A = Bx<i64>`，`a is A`，台账 D137 ④）：被匹配类型 `ty` 在函数开头已展开别名，
    // 绑定名这一侧同样展开后比较
    const bareName = (n: string): boolean => {
      if (n === rName) return true;
      const target = expandTypeAlias(dc, { kind: "TypeName", path: [n], segArgs: [[]], span: p.span } as TypeExpr);
      return target !== null && target.kind === "TypeName" && nomName(target) === rName && dc.in.idx.rawTypeAliases.has(n);
    };
    const bare = p.kind === "PatternBinding" && p.mode === null && bareName(p.name) && !(depth === 0 && matchArmTop);
    const emptyRec = p.kind === "PatternVariant" && p.tuple === null && p.record !== null && p.record.length === 0 && patHeadName(dc, p.type) === rName;
    if (bare || emptyRec) {
      const fld = rDecl.members.find((m) => m.kind === "FieldDecl");
      diag(dc, 
          E0319,
          `被匹配值的类型就是结构体 \`${rName}\`，\`${bare ? rName : `${rName} {}`}\` 是恒成立的类型测试，没有可解构的内容：去掉这次测试，或写 \`${rName} { ${fld !== undefined && fld.kind === "FieldDecl" ? fld.name : "字段"} }\` 解构`,
        p.span,
      );
      return;
    }
  }
  switch (p.kind) {
    case "PatternLiteral": {
      if (p.litKind === "null") {
        needNullable("null");
        return;
      }
      // 台账 D309（设计卡 FC-11）：非空字面量模式按被匹配位置类型做家族（E0345）与范围/精度（E0313）校验，并经 effect 回写 p.ty 供后端读
      if (ty.kind === "TypeName" && (nomName(ty) === "<opaque>" || nomName(ty) === "<ext_opaque>" || nomName(ty) === "never")) {
        return;
      }
      if (ty.kind === "TypeResult") {
        diag(dc, E0345, `字面量模式 \`${p.value}\` 不能直接匹配 \`${showType(dc, ty)}\`（请改用 \`ok(...)\` / \`err(...)\`）`, p.span);
        return;
      }
      const target = ty.kind === "TypeNullable" ? (expandTypeAlias(dc, ty.inner) ?? ty.inner) : ty;
      if (target.kind === "TypeName" && (nomName(target) === "<opaque>" || nomName(target) === "<ext_opaque>" || nomName(target) === "never")) {
        return;
      }
      if (target.kind === "TypeResult" || target.kind === "TypeDyn" || target.kind === "TypeSlice") {
        diag(dc, E0345, `字面量模式 \`${p.value}\` 与被匹配类型 \`${showType(dc, ty)}\` 不相容`, p.span);
        return;
      }
      if (literalCompatCo(dc, target, p.litKind) === null) {
        const bad = badLitCandidate(dc, target, p.litKind);
        const via = bad !== null ? `（类型集约束 \`${showType(dc, target)}\` 的候选 \`${bad}\`）` : "";
        diag(dc, E0345, `字面量模式 \`${p.value}\` 与被匹配类型 \`${showType(dc, ty)}\` 不相容${via}`, p.span);
        return;
      }
      const fakeLit = { kind: "LiteralExpr", litKind: p.litKind, value: p.value, span: p.span } as Extract<Expr, { kind: "LiteralExpr" }>;
      if (p.litKind === "int" || p.litKind === "float") {
        litRangeCheck(dc, fakeLit, target);
      }
      const isTypeSetParam =
        target.kind === "TypeName" &&
        dc.state.ctx.typeParams.has(nomName(target)) &&
        (dc.state.ctx.typeParamSets.get(nomName(target))?.size ?? 0) > 0;
      const resolved = isTypeSetParam ? target : literalTyOf(dc, fakeLit, target, p.span);
      if (resolved !== null) {
        effect(() => {
          (p as { ty?: TypeExpr }).ty = resolved;
        });
      }
      return;
    }
    case "PatternSome":
        if (ty.kind === "TypeNullable") { checkPatternShape(dc, p.inner, ty.inner, depth + 1); return; }
      needNullable("some");
        return;
      case "PatternOk": case "PatternErr": {
        const tag = p.kind === "PatternOk" ? "ok" : "err";
        if (ty.kind === "TypeResult") {
        if (p.kind === "PatternOk") {
          checkPatternShape(dc, p.inner, ty.ok, depth + 1);
          return;
        }
        // 设计卡 FC-2：PatternErr 按 ErrorSpec 三态精确下钻（此前 TYPE_KINDS 不含 ErrorSpec 致永远落入 OPAQUE）
        if (ty.error.kind === "ErrorSingle") {
          checkPatternShape(dc, p.inner, ty.error.target as unknown as TypeExpr, depth + 1);
          return;
        }
        if (ty.error.kind === "ErrorAny") {
          checkPatternShape(dc, p.inner, { kind: "TypeName", path: ["AnyError"], segArgs: [[]], span: ty.error.span } as TypeExpr, depth + 1);
          return;
        }
        if (ty.error.kind === "ErrorUnion") {
          const unionNames = new Set(
            ty.error.targets.map((et) => {
              const ex = expandTypeAlias(dc, et as unknown as TypeExpr) ?? (et as unknown as TypeExpr);
              return ex.kind === "TypeName" ? nomName(ex) : nomName(et);
            }),
          );
          if (p.inner.kind === "PatternVariant") {
            const vi = variantOf(dc, p.inner.type);
            if (vi !== null && vi.owner.kind === "ErrorDecl") {
              if (!unionNames.has(vi.ownerName) && !unionNames.has("AnyError")) {
                diag(dc, E0345, `变体模式 \`${p.inner.type.path.join(".")}\` 属于 \`${vi.ownerName}\`，不在错误联合 \`${showType(dc, ty)}\` 内`, p.inner.span);
                return;
              }
              const matched = ty.error.targets.find((et) => {
                const ex = expandTypeAlias(dc, et as unknown as TypeExpr) ?? (et as unknown as TypeExpr);
                return (ex.kind === "TypeName" ? nomName(ex) : nomName(et)) === vi.ownerName;
              });
              const errTy =
                matched ??
                (unionNames.has("AnyError")
                  ? ({ kind: "TypeName", path: ["AnyError"], segArgs: [[]], span: ty.error.span } as unknown as TypeExpr)
                  : OPAQUE);
              checkPatternShape(dc, p.inner, errTy as unknown as TypeExpr, depth + 1);
              return;
            }
            const head = patHeadName(dc, p.inner.type);
            if (vi !== null || dc.in.idx.structs.has(head)) {
              diag(dc, E0345, `模式 \`${p.inner.type.path.join(".")}\` 与错误联合 \`${showType(dc, ty)}\` 不相容`, p.inner.span);
              return;
            }
          } else if (p.inner.kind === "PatternSome" || p.inner.kind === "PatternOk" || p.inner.kind === "PatternErr") {
            diag(dc, E0345, `模式与错误联合 \`${showType(dc, ty)}\` 不相容`, p.inner.span);
            return;
          } else if (p.inner.kind === "PatternLiteral") {
            const litKind = p.inner.litKind;
            const compatTarget = litKind === "null" ? undefined : ty.error.targets.find((et) => {
              const ex = expandTypeAlias(dc, et as unknown as TypeExpr) ?? (et as unknown as TypeExpr);
              return literalCompatCo(dc, ex, litKind) !== null;
            });
            if (compatTarget === undefined) {
              diag(dc, E0345, `字面量模式 \`${p.inner.value}\` 与错误联合 \`${showType(dc, ty)}\` 不相容`, p.inner.span);
              return;
            }
            checkPatternShape(dc, p.inner, compatTarget as unknown as TypeExpr, depth + 1);
            return;
          }
          checkPatternShape(dc, p.inner, OPAQUE, depth + 1);
          return;
        }
        checkPatternShape(dc, p.inner, OPAQUE, depth + 1);
        return;
        }
      if (provableWrong("result")) diag(dc, E0345, `模式 \`${tag}\` 要求错误结果类型 \`T!E\`，实得 \`${showType(dc, ty)}\``, p.span);
        return;
    }
    case "PatternVariant": {
      // 载荷子模式按声明类型继续判（与 bindPattern 同型推导）
      const vi = variantOf(dc, p.type);
      // 模式里的未知变体（`E.Nope`、`io.IoError.Nope`）：属主是已声明的枚举 / 错误类型却没有这个变体，报 E0339（与表达式位置 `E.Nope` 同判，S2.1b-4 D48）
      if (vi === null && p.type.path.length >= 2) {
        const owner = variantPathOf(p.type).owner!;
        if (dc.in.idx.enums.has(owner)) {
          diag(dc, E0339, `枚举或错误类型 \`${owner}\` 没有变体 \`${lastSeg(p.type)}\``, p.span);
          return;
        }
      }
      // 台账 D242（设计卡 FC-1 / FC-3 / FC-4 / FC-5；用户 2026-11-26 Q1–Q4 拍板）：结构/变体模式类型头与被测值类型相容校验唯一定义处（收纳原 D64 ①）
      const patHead = patHeadName(dc, p.type);
      const patStruct = vi === null ? dc.in.idx.structs.get(patHead) : undefined;
      const patOwner = vi !== null ? (p.type.path.length >= 2 ? vi.ownerName : null) : (patStruct !== undefined ? patHead : null);
      const isErrVar = vi !== null && vi.owner.kind === "ErrorDecl";
      if (patOwner !== null) {
        const skipOpaque =
          ty.kind === "TypeName" &&
          (nomName(ty) === "<opaque>" ||
            nomName(ty) === "<ext_opaque>" ||
            nomName(ty) === "never" ||
            (!dc.state.ctx.typeParams.has(nomName(ty)) && !knownName(dc, nomName(ty))));
        if (!skipOpaque) {
          if (dynFormOf(ty) !== null) {
            // 记录形态已由 checkPattern 报 E0319（D92 ②），不叠报；其余变体/非单参数形态按 Q2 报 E0345
            if (p.record === null) {
              diag(
                dc,
                E0345,
                `模式 \`${p.type.path.join(".")}\` 不能用于 \`${showType(dc, ty)}\`：\`dyn\` 向下转型只支持具体类型 \`Concrete(v)\``,
                p.span,
              );
            }
          } else if (ty.kind === "TypeName") {
            const scrut = nomName(ty);
            if (dc.state.ctx.typeParams.has(scrut)) {
              diag(
                dc,
                E0345,
                `模式 \`${p.type.path.join(".")}\` 不能用于类型形参 \`${lastSeg(ty)}\`（泛型函数体按定义处检查，不支持按具体类型分支）`,
                p.span,
              );
            } else if (!(isErrVar && scrut === "AnyError")) {
              if (scrut !== patOwner) {
                diag(
                  dc,
                  E0345,
                  `模式 \`${p.type.path.join(".")}\` 的类型 \`${patOwner}\` 与被测值类型 \`${showType(dc, ty)}\` 不相容`,
                  p.span,
                );
              } else {
                // 设计卡 FC-3：模式头显式写了泛型实参时（如 Box<bool> { v } / Opt<bool>.V(k)），须与被测类型的泛型实参一致
                const ownerSegIdx =
                  vi !== null
                    ? (p.type.declSegs !== undefined && p.type.declSegs >= 1 && p.type.declSegs < p.type.path.length
                        ? p.type.declSegs - 1
                        : p.type.path.length - 2)
                    : p.type.path.length - 1;
                const patArgs = p.type.segArgs[ownerSegIdx] ?? [];
                if (patArgs.length > 0) {
                  const tyArgs = ty.segArgs[ty.segArgs.length - 1] ?? [];
                  const argsOk =
                    patArgs.length === tyArgs.length &&
                    patArgs.every((pa, i) => typeSame(dc, tyArgs[i] ?? null, pa));
                  if (!argsOk) {
                    diag(
                      dc,
                      E0345,
                      `模式 \`${p.type.path.join(".")}\` 的泛型实参与被测值类型 \`${showType(dc, ty)}\` 不相容`,
                      p.span,
                    );
                  }
                }
              }
            }
          } else if (ty.kind === "TypeRef" && ty.ctor === "handle") {
            diag(
              dc,
              E0345,
              `被测值是句柄 \`${showType(dc, ty)}\`，不能直接用模式 \`${p.type.path.join(".")}\` 解构；请先经 \`h.get()?\` 或 \`h.get_mut()?\` 取 guard，再写 \`*g\` 匹配`,
              p.span,
            );
          } else {
            diag(
              dc,
              E0345,
              `模式 \`${p.type.path.join(".")}\` 的类型 \`${patOwner}\` 与被测值类型 \`${showType(dc, ty)}\` 不相容`,
              p.span,
            );
          }
        }
      }
      const ownerTps = vi?.owner.kind === "EnumDecl" ? vi.owner.typeParams : (patStruct?.typeParams ?? []);
      const ownerTargs = ty.kind === "TypeName" ? (ty.segArgs[ty.segArgs.length - 1] ?? []) : [];
      if (p.tuple !== null) {
        for (const [i, sub] of p.tuple.entries()) {
          const rawPay = vi?.variant.tuplePayload?.[i];
          const subTy = rawPay && ownerTps.length ? substTypeParams(rawPay, ownerTps, ownerTargs) : (rawPay ?? OPAQUE);
          checkPatternShape(dc, sub, subTy, depth + 1);
        }
      }
      if (p.record !== null) {
        const st = dc.in.idx.structs.get(patHeadName(dc, p.type));
        for (const f of p.record) {
          if (!f.pattern) continue;
          const sf = st?.members.find((m) => m.kind === "FieldDecl" && m.name === f.name);
          const rawFt =
            vi?.variant.recordPayload?.find((d) => d.name === f.name)?.type ??
              (sf && sf.kind === "FieldDecl" ? sf.type : OPAQUE);
          const ft = ownerTps.length ? substTypeParams(rawFt, ownerTps, ownerTargs) : rawFt;
          checkPatternShape(dc, f.pattern, ft, depth + 1);
        }
      }
      return;
    }
    case "PatternTuple": {
      if (ty.kind === "TypeTuple") {
        if (p.items.length !== ty.items.length) {
          diag(dc, E0319, `元组模式个数 ${p.items.length} 与元组类型 \`${showType(dc, ty)}\` 分量个数 ${ty.items.length} 不符`, p.span);
          return;
        }
        for (let i = 0; i < p.items.length; i++) {
          checkPatternShape(dc, p.items[i]!, ty.items[i]!, depth + 1);
        }
        return;
      }
      const skipOpaque =
        ty.kind === "TypeName" &&
        (nomName(ty) === "<opaque>" ||
          nomName(ty) === "<ext_opaque>" ||
          nomName(ty) === "never" ||
          (!dc.state.ctx.typeParams.has(nomName(ty)) && !knownName(dc, nomName(ty))));
      if (!skipOpaque) {
        diag(dc, E0345, `元组模式要求元组类型，实得 \`${showType(dc, ty)}\``, p.span);
      }
      return;
    }
    case "PatternWildcard":
    case "PatternBinding":
      return;
  }
};

export const checkExhaustive = (dc: DeclCheckCtx, m: MatchExpr, env: ReadonlyMap<string, TypeExpr>): void => {
  const catchAll = m.arms.some((a) => a.guard === null &&
    (a.pattern.kind === "PatternWildcard" || a.pattern.kind === "PatternBinding"));
  if (catchAll) return;
  const st = synth(dc, m.scrutinee, env) ?? resolveExprType(dc, m.scrutinee, env, { allowFallback: true });
  // 被匹配类型推不出：归因（外部 / 门禁内 / 已报）或 E0348（core/01 §1.4 第 5 条），不再放行（S2.1b-4 第 5 步）
  if (st === null) { if (!literalOnly(m.scrutinee)) reportUnprovable(dc, null, m.scrutinee, env, "match 被匹配值"); return; }
    if (st.kind === "TypeNullable") {
    const some = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternSome");
    const nul = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.litKind === "null");
    if (!(some && nul)) diag(dc, E0337, `match 未穷尽：缺少 ${!some ? "some(…)" : "null"} 分支或通配 \`_\``, m.span);
    return;
    }
  if (st.kind === "TypeResult") {
    // T ! E 同 `ok / err` 两态：须两支或通配（S1-4 裁定）
    const ok = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternOk");
    const er = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternErr");
    if (!(ok && er)) diag(dc, E0337, `match 未穷尽：缺少 ${!ok ? "ok(…)" : "err(…)"} 分支或通配 \`_\``, m.span);
    return;
  }
  if (st.kind === "TypeTuple") {
    // P-29 附录 E #6 / FC-9：元组属非有限域，全不可反驳子模式的无守卫元组臂算穷尽，否则报 E0337
    const irrefTuple = m.arms.some(
      (a) => a.guard === null && a.pattern.kind === "PatternTuple" && a.pattern.items.length === st.items.length && !isRefutable(dc, a.pattern),
    );
    if (!irrefTuple) {
      diag(dc, E0337, `match 未穷尽：\`${showType(dc, st)}\` 值域不可枚举，需要不可反驳元组分支或通配 \`_\` 分支`, m.span);
    }
    return;
  }
  // P-28 R2 / S2.3-1a FC-1：heap / borrow / arena 壳上写了变体或元组模式，臂上已按隐式脱壳报过，不再叠一条“不可枚举”
  if (st.kind === "TypeRef" && (st.ctor === "heap" || st.ctor === "borrow" || st.ctor === "arena") && (expandTypeAlias(dc, st.inner) ?? st.inner).kind !== "TypeDyn" && m.arms.some((a) => a.pattern.kind === "PatternVariant" || a.pattern.kind === "PatternTuple")) return;
  if (st.kind !== "TypeName") {
    // 非名义被匹配类型（slice/tuple/array/fn/dyn/ref）值域不可枚举 → 必须通配
      diag(dc, E0337, `match 未穷尽：\`${showType(dc, st)}\` 值域不可枚举，需要通配 \`_\` 分支`, m.span);
    return;
  }
  const en = dc.in.idx.enums.get(nomName(st));
  if (en === undefined) {
    const name = nomName(st);
      if (scalarOf(st) === "bool") {
      const t = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "true");
      const f = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "false");
      if (!(t && f)) diag(dc, E0337, `match 未穷尽：bool 需 true/false 双分支或通配 \`_\``, m.span);
      return;
    }
    if (dc.in.idx.structs.has(name)) {
      // 结构体单构造域：未加守卫的同型解构分支即穷尽（绑定/通配已在上面的 catchAll）
      const decon = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternVariant" && patHeadName(dc, a.pattern.type) === name);
      if (!decon) diag(dc, E0337, `match 未穷尽：\`${name}\` 需要同型解构分支或通配 \`_\``, m.span);
      return;
    }
    // 已知不可枚举头（标量、str/String/literal、内建名义类型）→ 必须通配；其余未知名按 Q4 免报
    if (NONCONSTRUCTIBLE_HEADS.has(name)) {
        diag(dc, E0337, `match 未穷尽：\`${name}\` 值域不可枚举，需要通配 \`_\` 分支`, m.span);
    } else if (!dc.in.idx.enums.has(name)) {
      // 不是已知可枚举头：导入的外部类型（surface/02 §7 第 7 条，不判）或推不出（E0348）
      if (resolveTypeName(dc, name) === "external") skip("E0337", "external", siteOf(m.span));
      else reportUnprovable(dc, null, m.scrutinee, env, "match 被匹配值");
    }
    return;
  }
  const covered = new Set<string>();
  for (const a of m.arms) {
    if (a.guard !== null || a.pattern.kind !== "PatternVariant") continue;
    const vi = variantOf(dc, a.pattern.type);
    if (vi !== null && vi.owner === en) covered.add(vi.variant.name);
  }
  const missing = en.variants.filter((v) => !covered.has(v.name)).map((v) => v.name);
  if (missing.length) diag(dc, E0337, `match 未穷尽：缺少变体 ${missing.join("、")} 的分支（或通配 \`_\`）`, m.span);
};

// --- E0314 / E0315 ---
export const checkConstruct = (dc: DeclCheckCtx, e: ConstructExpr, env: ReadonlyMap<string, TypeExpr>, inNew = false): void => {
  const h = e.head;
    if (h.kind === "ScalarHead") {
    if (!SCALARS.has(h.name)) diag(dc, E0315, `\`${h.name}\` 不是可构造标量头`, h.span);
    else if (e.init.kind !== "PosInits" || e.init.items.length !== 1) {
        diag(dc, E0314, `标量构造 \`${h.name}\` 只接受单个位置初始化项`, e.span);
    }
    return;
  }
    if (h.kind === "ArrayHead") {
    let n: bigint | null = null;
    if (h.len.kind === "LiteralExpr" && h.len.litKind === "int") {
      n = intLitValue(h.len.value);
    } else if (h.len.kind === "TypeQueryExpr") {
      const qn = evalConstTypeQuery(h.len, dc.in.idx.typeQueryContext, new Set(dc.state.ctx.typeParams.keys()));
      if (qn === null) {
        diag(dc, E0340, `数组构造长度 \`${h.len.op}<${typeHeadName(h.len.targetType)}>()\` 的目标类型无编译期静态定长布局`, h.len.span);
      } else {
        n = BigInt(qn);
      }
    } else {
      const cv = evalConstVal(dc, h.len, ISIZE, new Set(), dc.state.ctx.constParams, !inNew);
      if (cv !== null && cv.kind === "int") {
        if (cv.v < 0n) {
          diag(dc, E0344, `数组构造长度必须 >= 0，当前求值结果为 \`${cv.v}\``, h.len.span);
        } else {
          n = cv.v;
        }
      } else if (cv !== null && cv.kind !== "abstract" && !inNew) {
        diag(dc, E0344, `数组构造长度表达式必须为整数类型`, h.len.span);
      }
    }
    if (e.init.kind === "PosInits") {
      if (n !== null && BigInt(e.init.items.length) !== n) {
        diag(dc, E0314, `数组构造初始化项个数 ${e.init.items.length} 与声明长度 [${n}] 不符`, e.span);
      }
    } else if (e.init.kind === "FieldInits") {
        diag(dc, E0314, `数组构造不接受字段初始化项（写位置项或 { fill: v }）`, e.span);
    } else if (e.init.kind === "FillInit" && !inNew) {
      // D124（core/01 §2.1，用户 2026-11-16 裁定新开 E0352）：fill 按位复制 N 份，元素须 TrivialCopy。
      // 判定与点名都走 predicates 的存储分类（trivialCopyType / trivialCopyBlame 同源）；
      // `new stack [n]T { fill: v }`（inNew）同一要求由 E0310 报，不重复
      const pix = { ...dc.in.predIx, typeParams: dc.state.ctx.typeParams };
      // 视图元素按位复制得到同源新视图，不拦（E0207-P10，用户 2026-11-16 确认）；
      // 填充值的静态类型是 `literal`（静态文本、不带计数，`literal <: String`，core/01 §3）时，按位复制进 `String`
      // 元素是独立的零成本值——按值的类型判，不按表达式形状判（台账 D136，用户 2026-11-16 裁定 A；
      // E29 矩阵 SC/body_for 的 `fill: "a"`、`fill: ("a")`、`fill: if c { "a" } else { "b" }`、`fill: l` 同理）
      const fv = resolveExprType(dc, e.init.value, env, { allowFallback: true });
      const litFill = fv !== null && fv.kind === "TypeName" && nomName(fv) === "literal";
      const b = litFill ? null : trivialCopyBlame(pix, h.elem, true);
      if (b !== null) {
        const leaf = showType(dc, b.leaf);
        const chain = b.path.map((p) => `\`${showType(dc, p.owner)}\` 的${p.label}`).join(" → ");
        const why = ((): string => {
          switch (b.reason) {
            case "param": return `类型形参 \`${leaf}\` 没有 \`TrivialCopy\` 约束，按保守假设需要析构（泛型定义处写 \`<${leaf}: TrivialCopy>\`）；各份副本出口各析构一次，同一份存储会被重复释放`;
              case "drop-hook": return `\`${leaf}\` 定义了 \`drop\` 钩子；各份副本出口各执行一次，同一份存储会被重复释放`;
            case "shared": return `\`${leaf}\` 是共享值，复制要 retain，按位复制不增加引用计数；各份副本出口各 release 一次，计数与持有者个数失配`;
            case "view": return `\`${leaf}\` 是视图，不属于 TrivialCopy（视图与四特征正交，core/02 §1）`;
            case "owned": return b.leaf.kind === "TypeRef" && b.leaf.ctor === "heap"
                ? `\`${leaf}\` 拥有堆存储；各份副本出口各释放一次，同一块存储会被重复释放`
              : b.leaf.kind === "TypeRef" && b.leaf.ctor === "handle"
                  ? `主柄 \`${leaf}\` 析构时回收对象；各份副本各析构一次，同一个对象会被重复回收`
                  : `\`${leaf}\` 拥有存储，需要析构；各份副本出口各析构一次，同一份存储会被重复释放`;
          }
        })();
        diag(dc, 
          E0352,
            `\`fill\` 把填充值按位复制成${n === null ? " N " : ` ${n} `}份，元素类型 \`${showType(dc, h.elem)}\` 不满足 TrivialCopy：${chain === "" ? "" : `${chain}：`}${why}`,
          e.init.value.span,
        );
      } else if (trivialCopyType(pix, h.elem) === "deferred") {
        skip("E0352", unkCat(dc, h.elem), siteOf(h.span));
      }
    }
    return;
  }
  const resolvedHead = expandTypeAlias(dc, h.type);
  const tn = resolvedHead?.kind === "TypeName" ? resolvedHead : h.type;
  const st = dc.in.idx.structs.get(nomName(tn));
  const vi = variantOf(dc, tn);
  if (st === undefined && vi === null) {
    // 头名解析不到声明（导入名、跨模块类型、书写错误）按 Q4 不透明：不报；
    // E0315 只管"已知不可构造"的头（core/01 §1.2 清单、声明内枚举/错误名、内建名义类型）
    const name = nomName(tn);
    if (NONCONSTRUCTIBLE_HEADS.has(name) || dc.in.idx.enums.has(name)) {
        diag(dc, E0315, `\`${tn.path.join(".")}\` 不是可构造的记录 / 变体记录头`, h.span);
    } else if (dc.in.importedNames.has(tn.path[0]!) || dc.in.importPathSegs.has(tn.path[0]!)) {
      // 导入的外部类型（成员导入，或经已导入模块 / 导入路径限定）：surface/02 §7 第 7 条外部成员，不判构造头
        skip("E0315", "external", siteOf(h.span));
    } else if (errReportedAt(dc, h.span)) {
        skip("E0315", "reported", siteOf(h.span)); // 未声明的头名：E0347 已由 resolver 报
    } else {
        diag(dc, E0348, `构造头 \`${tn.path.join(".")}\` 无法解析为声明或外部成员（检查器能力缺口）`, h.span);
    }
    return;
  }
  const declFields = st
    ? st.members.filter((m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl")
    : vi!.variant.recordPayload;
  if (vi !== null && vi.variant.recordPayload === null) {
      diag(dc, E0314, `变体 \`${tn.path.join(".")}\` 按 ${vi.variant.tuplePayload !== null ? "元组" : "单元"}形态声明，不能用字段初始化`, e.span);
    return;
  }
    if (e.init.kind === "PosInits") {
      diag(dc, E0314, `记录构造 \`${tn.path.join(".")}\` 需要命名字段初始化项`, e.span);
    return;
  }
  const items = e.init.kind === "FieldInits"
    ? e.init.items
    : [{ kind: "FieldInit", name: "fill", value: e.init.value, span: e.init.value.span } as const];
  const structKey = st !== undefined ? nomName(tn) : null;
  const declMap = new Map((declFields ?? []).map((f) => [f.name, f]));
  const dup = new Set<string>();
  for (const fi of items) {
    if (!declMap.has(fi.name)) diag(dc, E0314, `\`${tn.path.join(".")}\` 没有字段 \`${fi.name}\``, fi.span);
    else if (dup.has(fi.name)) diag(dc, E0314, `字段 \`${fi.name}\` 重复初始化`, fi.span);
    else if (structKey !== null) checkFieldVisible(dc, structKey, fi.name, fi.span); // P-26 站点 3（FV-5(b)）：显式指名不可见字段一律报 E0519
    dup.add(fi.name);
  }
  for (const f of declFields ?? []) {
    if (!dup.has(f.name) && f.default === null) {
      if (structKey !== null && !isFieldVisible(dc, structKey, f)) {
        const visDesc = f.vis === "pkg" ? "包内可见（`pkg`）" : "模块内私有";
        diag(dc, E0519, `记录构造 \`${tn.path.join(".")}\` 省略了不可见且无默认值的字段 \`${f.name}\`（${visDesc}），请改用模块提供的构造函数`, e.span);
      } else {
        diag(dc, E0314, `记录构造 \`${tn.path.join(".")}\` 缺少字段 \`${f.name}\``, e.span);
      }
      break;
    }
  }
};

// --- E0311 名义构造判定 ---
export const isNominal = (dc: DeclCheckCtx, e: Expr): boolean => {
  // `val x = (Pt { a: 1 })` 与不加括号同样是名义写法（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）
  switch (e.kind) {
      case "ConstructExpr": return true;
      case "TypeQueryExpr": return true;
    case "NewExpr": return isNominal(dc, e.operand);
    case "ClosureExpr":
      return e.ret !== null && e.params.every((p) => p.isSelf || p.type !== null);
    case "CallExpr": {
      const c = e.callee;
      const hn = c.kind === "FieldExpr" ? hostNameOf(dc, c.target) : null;
      if (hn !== null) return dc.in.idx.variants.has(`${resolveNominalHost(dc, hn)}.${(c as { name: string }).name}`);
      return false;
      }
    case "FieldExpr": {
      // 单元变体引用 NetError.Refused 或标量关联常量 i64.MAX / 关联 const（类型名在本行）
      const hn = hostNameOf(dc, e.target);
      if (hn === null) return false;
      const resolvedHost = resolveTypeHost(dc, hn);
      const host = resolvedHost.host;
      return (
        dc.in.idx.variants.has(`${host}.${e.name}`) ||
        BUILTIN_CONST_MAP[`${host}.${e.name}`] !== undefined ||
        resolveStaticAssocConst(dc.in.idx, resolvedHost, e.name).kind !== "missing"
      );
    }
    default: return false;
  }
};
