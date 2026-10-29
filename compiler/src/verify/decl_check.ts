// ============================================================================
// decl_check —— S1.1 声明规则与类型良构检查（表面 AST 层）
//
// 覆盖：
//   E0311 声明结果类型本行不可见（val/var 无标注 + 非名义构造初值）
//   E0312 字面量无任何类型约束（core/01 §1.1）
//   E0313 字面量超出目标范围 / 不可精确表示
//   E0314 构造初始化项与构造头种类不符（字段重复/缺失/未知、数组个数）
//   E0315 构造头不可构造
//   E0319 模式形状不符 + match 缺分支（next/00 §5.1–§5.2）
//   E0320 val 中可反驳模式
//   E0304 源码写出的 ref ctor 直接嵌套（next/00 §1.7.1）
//   E0305 泛型实例化后展开出 ref ctor 直接嵌套（实例化点报）
//   E0306 new heap own p（p: heap T）冗余装箱（core/02 §2.2.1）
//   E0307 new 作用于不可构造头（weak/borrow/raw，next/00 §3.3）
//   E0217 错误载荷非 Tier-1（core/04 §2.1）
//   E0218 错误 parent 字段类型非错误类型（core/04 §2.4）
//   E0501 module 声明缺配对文件（surface/02 §4，语料单文件上下文近似）
//   E0336 非 void 函数 / 多行闭包存在未显式 return 的出口（next/00 §2.2，R6-F1）
//
// 说明：不依赖 desugar；类型判定走「标注 / 名义构造 / 调用签名」三路轻量推导
// （约束来源按 core/01 §1.1 第④条）。未知名字按 Q4 口径跳过。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import type {
  Block, ConstructExpr, EnumDecl, ErrorDecl, Expr, FnDecl, ImplDecl, MatchExpr, ModuleFile,
  Pattern, Stmt, StructDecl, TraitDecl, TypeExpr, TypeName, VariantDecl,
} from "../frontend/surface_ast.ts";
import type { SemaDiagnostic } from "./ownership_checker.ts";
import { baseIndex, isViewType } from "./predicates.ts";
import { BUILTIN_FUNCS, BUILTIN_METHODS } from "../sema/builtins.ts";
import type { CoreType } from "../hir/core_ast.ts";

export const E0304 = "E0304_NESTED_REF_CTOR";
export const E0305 = "E0305_NESTED_REF_CTOR_IN_INSTANTIATION";
export const E0306 = "E0306_NEW_REDUNDANT_HEAP_BOX";
export const E0307 = "E0307_NEW_NOT_CONSTRUCTIBLE";
export const E0311 = "E0311_DECL_TYPE_NOT_VISIBLE";
export const E0312 = "E0312_LITERAL_TYPE_UNDETERMINED";
export const E0313 = "E0313_LITERAL_OUT_OF_RANGE";
export const E0314 = "E0314_CONSTRUCT_INIT_MISMATCH";
export const E0315 = "E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE";
export const E0319 = "E0319_PATTERN_SHAPE_MISMATCH";
export const E0320 = "E0320_REFUTABLE_PATTERN_IN_VAL";
export const E0217 = "E0217_PAYLOAD_NOT_PLAIN";
export const E0218 = "E0218_ERROR_PARENT_CHAIN_VIOLATION";
export const E0501 = "E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE";
export const E0203 = "E0203_VIEW_STRUCT_ESCAPE";
export const E0205 = "E0205_STACK_CLOSURE_ESCAPE";
export const E0336 = "E0336_MISSING_EXPLICIT_RETURN";
export const E0337 = "E0337_NON_EXHAUSTIVE_MATCH";
export const E0338 = "E0338_GUARD_ELSE_NOT_DIVERGING";
export const E0507 = "E0507_IMPL_PRECONDITION_STRENGTHENED";
export const E0508 = "E0508_IMPL_POSTCONDITION_WEAKENED";
export const E0511 = "E0511_IMPL_TRAIT_METHOD_MISSING";

const FIX: Record<string, string> = {
  [E0304]: "引用构造器不能源码直接嵌套：想要二级指针写命名字段包装（如 struct Cell { inner: heap T }）。",
  [E0305]: "该泛型实参让被实例化类型出现引用构造器直接嵌套；换用命名字段包装类型。",
  [E0306]: "p 已是 heap T，直接写 own p 即可，不必再包 new heap。",
  [E0307]: "new 只接受可构造头；weak/borrow/raw 请从已有引用派生，不能用 new。",
  [E0311]: "本行写出结果类型：给绑定加类型标注，或改用名义构造（T{…} / E.V(…) / 标量构造）。",
  [E0312]: "字面量没有任何类型约束：给绑定/形参/构造头写类型标注，或让对侧操作数带类型。",
  [E0313]: "字面量超出目标类型范围或不能被目标类型精确表示：换类型或换字面量。",
  [E0314]: "构造初始化项与构造头种类不符：记录写命名字段、变体按声明形态、数组按声明个数。",
  [E0315]: "该类型头不能用 T{…} 形式构造：str/String/void 等不可构造头请走相应 API。",
  [E0319]: "模式形状与变体声明不符：具名字段变体用 {…}、元组变体用 (…)、个数一致。",
  [E0337]: "match 必须穷尽：枚举覆盖全部变体、可空/结果覆盖两侧、bool 覆盖两值；不可枚举类型写通配 `_`。",
  [E0320]: "val 只接受不可反驳模式；可反驳模式改写 guard x is P else {…} 或 if x is P {…}。",
  [E0217]: "错误载荷必须 Tier-1（TrivialCopy∧Send、总宽 ≤8B，parent 与 String 字段经节点豁免）；换 String/标量。",
  [E0218]: "parent 字段类型必须是错误类型（AnyError 或具名 error）。",
  [E0501]: "禁通配符导入，写具名导入 import a.b.{x}；module 声明需要配对的 .jni/.jn 文件。",
  [E0203]: "视图是借用，不能存进堆上擦除载体：改用栈上 dyn 参数、泛型静态分派，或先用堆值装箱再擦除。",
  [E0205]: "堆闭包只允许 own/copy 捕获：借用捕获随宿主栈帧失效。改用 own（移入）或 copy（复制）捕获。",
  [E0336]: "非 void 函数与多行闭包的所有控制流出口必须显式 return expr。",
  [E0338]: "guard 的 else 块必须发散：以 return/raise/break/continue 或 never 调用等终止语句结束。",
  [E0507]: "impl 方法的 requires 不得严于 trait 声明：删除新增前置条件或与 trait 保持一致。",
  [E0508]: "impl 方法的 ensures 必须蕴含 trait 声明：补齐 trait 的全部后置条件条款。",
  [E0511]: "impl Trait for Type 须提供 trait 要求的全部抽象方法（块内书写或类型自身方法签名全覆盖）。",
};

/** S1-7：错误类型自动合成、impl 中禁止手写的合成方法族（`message` 不在内，可覆写） */
const SYNTH_ERROR_METHODS = ["format", "declared_message", "into_parent", "variant_name", "error_code", "to_any_error"] as const;

const INT_BYTES: Record<string, number> = {
  i8: 1, u8: 1, bool: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4, char: 4,
  i64: 8, u64: 8, f64: 8, isize: 8, usize: 8,
};
const INT_RANGES: Record<string, [bigint, bigint]> = {
  i8: [-128n, 127n], i16: [-32768n, 32767n], i32: [-2147483648n, 2147483647n],
  i64: [-9223372036854775808n, 9223372036854775807n],
  isize: [-9223372036854775808n, 9223372036854775807n],
  u8: [0n, 255n], u16: [0n, 65535n], u32: [0n, 4294967295n],
  u64: [0n, 18446744073709551615n], usize: [0n, 18446744073709551615n],
};
const FLOATS = new Set(["f32", "f64"]);
const SCALARS = new Set([...Object.keys(INT_BYTES), ...FLOATS]);
const TYPE_KINDS = new Set(["TypeName", "TypeNullable", "TypeRef", "TypeBrand", "TypeArray", "TypeSlice", "TypeDyn", "TypeTuple", "TypeFn", "TypeResult"]);
const EXPR_KINDS = new Set([
  "LiteralExpr", "IdentExpr", "SelfExpr", "ResultExpr", "NullExpr", "OldExpr",
  "UnaryExpr", "OwnExpr", "BinaryExpr", "IsTestExpr", "DivergeExpr", "CallExpr",
  "IndexExpr", "FieldExpr", "OptChainExpr", "PropagateExpr", "AwaitExpr", "CastExpr",
  "PipeExpr", "CatchExpr", "IfExpr", "MatchExpr", "ClosureExpr", "ConstructExpr",
  "NewExpr", "ArrayLitExpr", "GroupExpr", "TupleExpr", "SpinExpr", "ErrorExpr",
]);

// ---------------- 声明索引 ----------------

interface VariantInfo {
  readonly owner: EnumDecl | ErrorDecl;
  readonly variant: VariantDecl;
}
interface DeclIndex {
  readonly structs: Map<string, StructDecl>;
  readonly enums: Map<string, EnumDecl | ErrorDecl>;
  readonly traits: Map<string, TraitDecl>;
  readonly variants: Map<string, VariantInfo>; // "Owner.V" 与裸 "V"
  readonly fns: Map<string, FnDecl>;
  readonly methods: Map<string, FnDecl>; // "Type.name"；impl Trait for Type 的方法登记在具体类型名下
}

function buildIndex(files: readonly ModuleFile[]): DeclIndex {
  const idx: DeclIndex = { structs: new Map(), enums: new Map(), traits: new Map(), variants: new Map(), fns: new Map(), methods: new Map() };
  for (const f of files) {
    for (const d of f.items) {
      if (d.kind === "StructDecl") {
        idx.structs.set(d.name, d);
      } else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
        idx.enums.set(d.name, d);
        for (const v of d.variants) {
          idx.variants.set(`${d.name}.${v.name}`, { owner: d, variant: v });
          if (!idx.variants.has(v.name)) idx.variants.set(v.name, { owner: d, variant: v });
        }
      } else if (d.kind === "TraitDecl") {
        idx.traits.set(d.name, d);
      } else if (d.kind === "FnDecl") {
        idx.fns.set(d.name, d);
      } else if (d.kind === "ImplDecl") {
        // S1.3：impl Trait for Type 的方法归在具体类型名下（与 desugar implOwner 同口径）
        const ownerT = d.forType ?? ({ kind: "TypeName", path: d.target.path, segArgs: d.target.segArgs } as TypeExpr);
        const owner = ownerT.kind === "TypeName" ? ownerT.path.join(".") : d.target.path.join(".");
        for (const m of d.members) if (m.kind === "FnDecl") idx.methods.set(`${owner}.${m.name}`, m);
      }
    }
  }
  return idx;
}

// ---------------- 类型小工具 ----------------

/** 占位类型：实参/位置存在声明类型但推导不可见 → 不报 E0312、不做 E0313（Q4 口径） */
const OPAQUE_SPAN: SourceSpan = { file: "", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };
const OPAQUE: TypeExpr = { kind: "TypeName", path: ["<opaque>"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;
const I64: TypeExpr = { kind: "TypeName", path: ["i64"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;
// core/01 §1.2：不能以 T{…} 构造的已知头；其余未解析头按 Q4 不透明（验收 B4）
const NONCONSTRUCTIBLE_HEADS: ReadonlySet<string> = new Set([
  ...SCALARS, "str", "literal", "String", "void", "never", "Vec", "SlotBuf", "Result", "Option",
]);

function scalarOf(t: TypeExpr | null): string | null {
  if (t === null || t.kind !== "TypeName") return null;
  return t.path.length === 1 && t.segArgs[0].length === 0 ? t.path[0] : null;
}
function lastSeg(t: TypeName): string {
  return t.path[t.path.length - 1];
}
function isRefCtor(t: TypeExpr): t is Extract<TypeExpr, { kind: "TypeRef" }> {
  return t.kind === "TypeRef";
}
function typeHeadName(t: TypeExpr): string {
  switch (t.kind) {
    case "TypeName": return lastSeg(t);
    case "TypeRef": return t.ctor;
    case "TypeArray": return "array";
    case "TypeSlice": return "slice";
    case "TypeTuple": return "tuple";
    case "TypeNullable": return "nullable";
    case "TypeFn": return "fn";
    case "TypeDyn": return "dyn";
    case "TypeResult": return "result";
    case "TypeBrand": return "brand";
  }
}

/** decl 类型代入实参后是否出现 ref ctor 直接嵌套（E0305 判定） */
function nestedRefAfterSubst(t: TypeExpr, subst: ReadonlyMap<string, TypeExpr>, depth = 0): boolean {
  if (depth > 8) return false;
  const unwrap = (x: TypeExpr): TypeExpr =>
    x.kind === "TypeName" && x.path.length === 1 && subst.has(x.path[0]) ? subst.get(x.path[0])! : x;
  if (isRefCtor(t)) {
    const inner = unwrap(t.inner);
    if (isRefCtor(inner)) return true;
    return nestedRefAfterSubst(t.inner, subst, depth + 1);
  }
  switch (t.kind) {
    case "TypeName": {
      if (subst.has(t.path[t.path.length - 1]) && t.path.length === 1) {
        return nestedRefAfterSubst(subst.get(t.path[0])!, subst, depth + 1);
      }
      return t.segArgs.some((args) => args.some((a) => nestedRefAfterSubst(a, subst, depth + 1)));
    }
    case "TypeNullable": return nestedRefAfterSubst(t.inner, subst, depth + 1);
    case "TypeArray": case "TypeSlice": return nestedRefAfterSubst(t.elem, subst, depth + 1);
    case "TypeResult": return nestedRefAfterSubst(t.ok, subst, depth + 1);
    case "TypeTuple": return t.items.some((i) => nestedRefAfterSubst(i, subst, depth + 1));
    case "TypeFn":
      return t.params.some((p) => nestedRefAfterSubst(p, subst, depth + 1))
        || nestedRefAfterSubst(t.ret.type, subst, depth + 1);
    default: return false;
  }
}

/** CoreType → TypeExpr（内建签名代入；推不出 → null） */
function coreToTypeExpr(
  t: CoreType,
  targs: readonly TypeExpr[],
  typeParams: readonly string[],
  span: SourceSpan,
  depth = 0,
): TypeExpr | null {
  if (depth > 6) return null;
  switch (t.kind) {
    case "name": {
      const gi = typeParams.indexOf(t.name);
      if (gi >= 0) return targs[gi] ?? null;
      const args = t.args.map((a) => coreToTypeExpr(a, targs, typeParams, span, depth + 1));
      if (args.some((a) => a === null)) return null;
      return { kind: "TypeName", path: [t.name], segArgs: [args as TypeExpr[]], span } as TypeExpr;
    }
    case "nullable": {
      const i = coreToTypeExpr(t.inner, targs, typeParams, span, depth + 1);
      return i === null ? null : ({ kind: "TypeNullable", inner: i, span } as TypeExpr);
    }
    case "slice": {
      const e = coreToTypeExpr(t.elem, targs, typeParams, span, depth + 1);
      return e === null ? null : ({ kind: "TypeSlice", elem: e, span } as TypeExpr);
    }
    case "array": {
      const e = coreToTypeExpr(t.elem, targs, typeParams, span, depth + 1);
      return e === null ? null : ({ kind: "TypeArray", len: "0", elem: e, span } as TypeExpr);
    }
    case "tuple": {
      const items = t.items.map((i) => coreToTypeExpr(i, targs, typeParams, span, depth + 1));
      return items.some((i) => i === null) ? null : ({ kind: "TypeTuple", items: items as TypeExpr[], span } as TypeExpr);
    }
    default: return null;
  }
}

function coreToTypeExprOpt(
  t: CoreType | null,
  targs: readonly TypeExpr[],
  typeParams: readonly string[],
  span: SourceSpan,
): TypeExpr | null {
  return t === null ? null : coreToTypeExpr(t, targs, typeParams, span);
}

// ---------------- 字面量求值 ----------------

function intLitValue(raw: string): bigint | null {
  const s = raw.replace(/_/g, "");
  try { return BigInt(s); } catch { return null; }
}
function exactInFloat(v: bigint, name: string): boolean {
  const n = Number(v);
  if (!Number.isFinite(n)) return false;
  if (name === "f64") return BigInt(Math.trunc(n)) === v;
  return Math.fround(n) === n;
}

// ============================================================================

export function checkDeclRules(
  file: ModuleFile,
  blueprints: readonly ModuleFile[],
  fileStem: string | null = null,
): SemaDiagnostic[] {
  const out: SemaDiagnostic[] = [];
  const idx = buildIndex([file, ...blueprints]);
  const predIx = baseIndex(idx);
  const diag = (code: string, msg: string, span: SourceSpan): void => {
    out.push({ code, message: msg, fixRecipe: FIX[code], span });
  };

  /** S1.3 擦除入口（§4.3）：view 值不得进入 `heap dyn`/`heap fn` 目标位（实参/return/绑定标注）。
   *  实参类型推不出按 Q4 不连坐；`heap T` 具体装箱路径不受本检查限。 */
  const checkErasure = (want: TypeExpr | null, arg: Expr, env: ReadonlyMap<string, TypeExpr>): void => {
    if (want === null || want.kind !== "TypeRef" || want.ctor !== "heap") return;
    if (want.inner.kind !== "TypeDyn" && want.inner.kind !== "TypeFn") return;
    const at = typeOf(arg, env);
    if (at !== null && isViewType(predIx, at) === "yes") {
      diag(E0203, `视图值不得擦除进 \`heap ${want.inner.kind === "TypeDyn" ? "dyn" : "fn"}\`（视图借用在装箱后失效）`, arg.span);
    }
  };

  // --- E0501：`module X` 与所在文件主干名不符 → 该模块缺配对文件（surface/02 §4 近似） ---
  if (file.module !== null && fileStem !== null && file.module.path[file.module.path.length - 1] !== fileStem) {
    diag(E0501, `\`module ${file.module.path.join(".")}\` 缺配对文件（找不到 ${file.module.path.join(".")}.jn/.jni）`, file.module.span);
  }

  // --- 声明级检查：错误载荷 + 泛型声明收集（E0305 用） ---
  const generics = new Map<string, { readonly params: readonly string[]; readonly types: readonly TypeExpr[] }>();
  for (const d of file.items) {
    if (d.kind === "StructDecl") {
      const fields = d.members.filter((m) => m.kind === "FieldDecl");
      if (d.typeParams.length) generics.set(d.name, { params: d.typeParams.map((p) => p.name), types: fields.map((f) => (f as { type: TypeExpr }).type) });
    } else if (d.kind === "EnumDecl") {
      if (d.typeParams.length) {
        generics.set(d.name, {
          params: d.typeParams.map((p) => p.name),
          types: d.variants.flatMap((v) => [...(v.tuplePayload ?? []), ...(v.recordPayload ?? []).map((f) => f.type)]),
        });
      }
    } else if (d.kind === "ErrorDecl") {
      checkErrorDecl(d, idx, diag);
    }
  }

  // --- TypeExpr 全树：E0304 / E0305 ---
  const seen = new Set<object>();
  const walkTypes = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const i of v) walkTypes(i); return; }
    const rec = v as Record<string, unknown>;
    if (typeof rec.kind === "string" && TYPE_KINDS.has(rec.kind)) {
      const t = v as TypeExpr;
      if (isRefCtor(t) && isRefCtor(t.inner)) {
        diag(E0304, `引用构造器 \`${t.ctor}\` 直接嵌套了引用构造器 \`${(t.inner as { ctor: string }).ctor}\``, t.span);
      }
      if (t.kind === "TypeName") {
        const g = generics.get(t.path[t.path.length - 1]);
        const args = t.segArgs[t.path.length - 1] ?? [];
        if (g && args.length === g.params.length && args.length > 0) {
          const subst = new Map<string, TypeExpr>();
          g.params.forEach((p, i) => subst.set(p, args[i]));
          for (const ft of g.types) {
            if (nestedRefAfterSubst(ft, subst)) {
              diag(E0305, `\`${t.path.join(".")}<…>\` 实例化后出现引用构造器直接嵌套`, t.span);
              break;
            }
          }
        }
      }
    }
    for (const [k, val] of Object.entries(rec)) if (k !== "span") walkTypes(val);
  };
  walkTypes(file);

  // ================= 语句/表达式遍历 =================

  interface FnCtx { readonly ret: TypeExpr | null }
  let ctx: FnCtx = { ret: null };

  const variantOf = (tn: TypeName): VariantInfo | null => {
    const key = tn.path.length >= 2 ? `${tn.path[tn.path.length - 2]}.${lastSeg(tn)}` : lastSeg(tn);
    return idx.variants.get(key) ?? idx.variants.get(lastSeg(tn)) ?? null;
  };

  /** 调用签名（参数类型 + 返回类型；self 形参已剔除）；自由函数 / impl 方法 / 变体载荷 / 内建 */
  const sigOf = (e: Expr, env: ReadonlyMap<string, TypeExpr>): { params: readonly (TypeExpr | null)[]; ret: TypeExpr | null } | null => {
    if (e.kind !== "CallExpr") return null;
    const c = e.callee;
    if (c.kind === "IdentExpr") {
      const d = idx.fns.get(c.name);
      if (d) return { params: d.params.map((p) => p.type), ret: d.ret?.type ?? null };
      const b = BUILTIN_FUNCS.get(c.name);
      if (b) {
        return {
          params: b.sig.params.filter((p) => !p.isSelf).map((p) => coreToTypeExprOpt(p.ty, [], b.sig.typeParams, e.span)),
          ret: coreToTypeExprOpt(b.sig.ret, [], b.sig.typeParams, e.span),
        };
      }
      return null;
    }
    if (c.kind === "FieldExpr") {
      const bt = typeOf(c.target, env);
      let recvKey: string | null = null;
      let recvTargs: readonly TypeExpr[] = [];
      let dynTrait: string | null = null;
      if (bt?.kind === "TypeName") {
        recvKey = lastSeg(bt);
        recvTargs = bt.segArgs[bt.segArgs.length - 1] ?? [];
      } else if (bt?.kind === "TypeSlice") {
        recvKey = "[]T";
        recvTargs = [bt.elem];
      } else if (bt?.kind === "TypeDyn") {
        dynTrait = lastSeg(bt.target);
      } else if (bt?.kind === "TypeRef" && bt.inner.kind === "TypeDyn") {
        dynTrait = lastSeg(bt.inner.target); // heap dyn 接收者同查 trait 成员
      }
      // S1.3：dyn/heap dyn 接收者 → trait 成员签名（self 已剔除）
      if (dynTrait !== null) {
        const tm = idx.traits.get(dynTrait)?.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === c.name);
        if (tm) return { params: tm.params.filter((p) => !p.isSelf).map((p) => p.type), ret: tm.ret?.type ?? null };
      }
      if (recvKey !== null) {
        const m = idx.methods.get(`${recvKey}.${c.name}`);
        if (m) return { params: m.params.filter((p) => !p.isSelf).map((p) => p.type), ret: m.ret?.type ?? null };
        const b = BUILTIN_METHODS.get(`${recvKey}.${c.name}`);
        if (b) {
          return {
            params: b.sig.params.filter((p) => !p.isSelf).map((p) => coreToTypeExprOpt(p.ty, recvTargs, b.sig.typeParams, e.span)),
            ret: coreToTypeExprOpt(b.sig.ret, recvTargs, b.sig.typeParams, e.span),
          };
        }
      }
      // 关联路径调用 E.V(...) / Vec.new()：先试变体载荷，再试内建关联函数
      if (c.target.kind === "IdentExpr") {
        const v = idx.variants.get(`${c.target.name}.${c.name}`) ?? idx.variants.get(c.name);
        if (v?.variant.tuplePayload) return { params: v.variant.tuplePayload, ret: null };
        const b = BUILTIN_FUNCS.get(`${c.target.name}.${c.name}`);
        if (b) {
          return {
            params: b.sig.params.filter((p) => !p.isSelf).map((p) => coreToTypeExprOpt(p.ty, [], b.sig.typeParams, e.span)),
            ret: coreToTypeExprOpt(b.sig.ret, [], b.sig.typeParams, e.span),
          };
        }
      }
    }
    return null;
  };

  /** 位置类型：base 沿 field/index 段下钻（用于赋值目标约束） */
  const lvalueType = (t: Extract<Stmt, { kind: "AssignStmt" }>["target"], env: ReadonlyMap<string, TypeExpr>): TypeExpr | null => {
    let cur = env.get(t.base) ?? null;
    for (const seg of t.path) {
      if (cur === null) return null;
      if (seg.kind === "field") {
        if (cur.kind !== "TypeName") return null;
        const st = idx.structs.get(lastSeg(cur));
        const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === seg.name);
        cur = f?.kind === "FieldDecl" ? f.type : null;
      } else if (seg.kind === "index") {
        cur = elemOf(cur);
      } else {
        return null;
      }
    }
    return cur;
  };
  const elemOf = (t: TypeExpr | null): TypeExpr | null => {
    if (t === null) return null;
    if (t.kind === "TypeArray" || t.kind === "TypeSlice") return t.elem;
    if (t.kind === "TypeName" && lastSeg(t) === "Vec") return t.segArgs[t.segArgs.length - 1]?.[0] ?? null;
    if (t.kind === "TypeName" && lastSeg(t) === "str") return { kind: "TypeName", path: ["char"], segArgs: [[]], span: t.span } as TypeExpr;
    return null;
  };

  /** 轻量类型推导（只覆盖约束来源需要的形态；推不出 → null） */
  function typeOf(e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
    switch (e.kind) {
      case "IdentExpr": case "SelfExpr": return env.get(e.kind === "SelfExpr" ? "self" : e.name) ?? null;
      case "GroupExpr": return typeOf(e.inner, env);
      case "OwnExpr": return typeOf(e.inner, env);
      case "CastExpr": return e.toType;
      case "OldExpr": return typeOf(e.inner, env);
      case "PropagateExpr": {
        const t = typeOf(e.inner, env);
        if (t?.kind === "TypeResult") return t.ok;
        if (t?.kind === "TypeNullable") return t.inner;
        return t;
      }
      case "CatchExpr": return typeOf(e.inner, env);
      case "ResultExpr": return ctx.ret;
      case "FieldExpr": {
        const bt = typeOf(e.target, env);
        if (bt === null || bt.kind !== "TypeName") return null;
        const st = idx.structs.get(lastSeg(bt));
        const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === e.name);
        return f && f.kind === "FieldDecl" ? f.type : null;
      }
      case "CallExpr": return sigOf(e, env)?.ret ?? null;
      case "IndexExpr": return elemOf(typeOf(e.target, env));
      case "ConstructExpr": {
        const h = e.head;
        if (h.kind === "ScalarHead") return { kind: "TypeName", path: [h.name], segArgs: [[]], span: h.span } as TypeName;
        if (h.kind === "RecordHead") {
          const key = h.type.path.length >= 2 ? `${h.type.path[h.type.path.length - 2]}.${lastSeg(h.type)}` : "";
          const vi = idx.variants.get(key);
          if (vi) return { kind: "TypeName", path: [vi.owner.name], segArgs: [[]], span: h.type.span } as TypeName;
          return h.type;
        }
        if (h.kind === "ArrayHead") return h.elem;
        return null;
      }
      default: return null;
    }
  }

  // --- E0319 形状 ---
  const checkPattern = (p: Pattern): void => {
    if (p.kind === "PatternVariant") {
      const vi = variantOf(p.type);
      if (vi === null) return;
      const v = vi.variant;
      const name = p.type.path.join(".");
      if (v.recordPayload !== null) {
        if (p.tuple !== null) { diag(E0319, `具名字段变体 \`${name}\` 不能用位置模式解构`, p.span); return; }
        if (p.record !== null) {
          const decl = new Set(v.recordPayload.map((f) => f.name));
          const dup = new Set<string>();
          for (const f of p.record) {
            if (!decl.has(f.name)) diag(E0319, `变体 \`${name}\` 没有字段 \`${f.name}\``, f.span);
            else if (dup.has(f.name)) diag(E0319, `字段模式 \`${f.name}\` 重复`, f.span);
            dup.add(f.name);
            if (f.pattern) checkPattern(f.pattern);
          }
        }
        return;
      }
      if (v.tuplePayload !== null) {
        if (p.record !== null) { diag(E0319, `元组变体 \`${name}\` 不能用字段模式解构`, p.span); return; }
        if (p.tuple !== null) {
          if (p.tuple.length !== v.tuplePayload.length) {
            diag(E0319, `位置模式个数 ${p.tuple.length} 与变体 \`${name}\` 声明个数 ${v.tuplePayload.length} 不符`, p.span);
            return;
          }
          for (const sub of p.tuple) checkPattern(sub);
        }
        return;
      }
      if (p.tuple !== null || p.record !== null) diag(E0319, `单元变体 \`${name}\` 没有载荷可解构`, p.span);
      return;
    }
    // some/ok/err 的内层模式继续检查
    if (p.kind === "PatternSome" || p.kind === "PatternOk" || p.kind === "PatternErr") checkPattern(p.inner);
  };

  const isRefutable = (p: Pattern): boolean => {
    switch (p.kind) {
      case "PatternWildcard": case "PatternBinding": return false;
      case "PatternLiteral": case "PatternSome": case "PatternOk": case "PatternErr": return true;
      case "PatternVariant": {
        const vi = variantOf(p.type);
        if (vi !== null) return true; // 变体模式可反驳
        return !idx.structs.has(lastSeg(p.type)); // struct 解构不可反驳；未知路径按可反驳
      }
    }
  };

  /** 模式绑定名入 env：绑定继承被匹配值类型，子位推不出按 OPAQUE（验收 B6） */
  const bindPattern = (p: Pattern, ty: TypeExpr, env: Map<string, TypeExpr>): void => {
    switch (p.kind) {
      case "PatternBinding": env.set(p.name, ty); return;
      case "PatternVariant": {
        const vi = variantOf(p.type);
        if (p.tuple !== null) {
          for (const [i, sub] of p.tuple.entries()) bindPattern(sub, vi?.variant.tuplePayload?.[i] ?? OPAQUE, env);
        }
        if (p.record !== null) {
          const st = idx.structs.get(lastSeg(p.type));
          for (const f of p.record) {
            const sf = st?.members.find((m) => m.kind === "FieldDecl" && m.name === f.name);
            const ft = vi?.variant.recordPayload?.find((d) => d.name === f.name)?.type
              ?? (sf && sf.kind === "FieldDecl" ? sf.type : OPAQUE);
            if (f.pattern) bindPattern(f.pattern, ft, env); else env.set(f.name, ft);
          }
        }
        return;
      }
      case "PatternSome": bindPattern(p.inner, ty.kind === "TypeNullable" ? ty.inner : OPAQUE, env); return;
      case "PatternOk": bindPattern(p.inner, ty.kind === "TypeResult" ? ty.ok : OPAQUE, env); return;
      case "PatternErr": bindPattern(p.inner, OPAQUE, env); return;
      default: return;
    }
  };

  /** `&&` 链上的 is 测试绑定入 env：if/while/guard 条件成立位可见（`||` 不保证成立不绑） */
  const bindCond = (e: Expr, env: Map<string, TypeExpr>): void => {
    if (e.kind === "IsTestExpr") bindPattern(e.pattern, typeOf(e.target, env) ?? OPAQUE, env);
    else if (e.kind === "GroupExpr") bindCond(e.inner, env);
    else if (e.kind === "BinaryExpr" && e.op === "&&") { bindCond(e.left, env); bindCond(e.right, env); }
  };

  const checkExhaustive = (m: MatchExpr, env: ReadonlyMap<string, TypeExpr>): void => {
    const catchAll = m.arms.some((a) => a.guard === null &&
      (a.pattern.kind === "PatternWildcard" || a.pattern.kind === "PatternBinding"));
    if (catchAll) return;
    const st = typeOf(m.scrutinee, env);
    if (st === null) return; // 被匹配类型不可见 → Q4 免报
    if (st.kind === "TypeNullable") {
      const some = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternSome");
      const nul = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.litKind === "null");
      if (!(some && nul)) diag(E0337, `match 未穷尽：缺少 ${!some ? "some(…)" : "null"} 分支或通配 \`_\``, m.span);
      return;
    }
    if (st.kind === "TypeResult") {
      // T ! E 同 `ok / err` 两态：须两支或通配（S1-4 裁定）
      const ok = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternOk");
      const er = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternErr");
      if (!(ok && er)) diag(E0337, `match 未穷尽：缺少 ${!ok ? "ok(…)" : "err(…)"} 分支或通配 \`_\``, m.span);
      return;
    }
    if (st.kind !== "TypeName") {
      // 非名义被匹配类型（slice/tuple/array/fn/dyn/ref/brand）值域不可枚举 → 必须通配
      diag(E0337, `match 未穷尽：\`${typeHeadName(st)}\` 值域不可枚举，需要通配 \`_\` 分支`, m.span);
      return;
    }
    const en = idx.enums.get(lastSeg(st));
    if (en === undefined) {
      const name = lastSeg(st);
      if (scalarOf(st) === "bool") {
        const t = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "true");
        const f = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "false");
        if (!(t && f)) diag(E0337, `match 未穷尽：bool 需 true/false 双分支或通配 \`_\``, m.span);
        return;
      }
      if (idx.structs.has(name)) {
        // 结构体单构造域：未加守卫的同型解构分支即穷尽（绑定/通配已在上面的 catchAll）
        const decon = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternVariant" && lastSeg(a.pattern.type) === name);
        if (!decon) diag(E0337, `match 未穷尽：\`${name}\` 需要同型解构分支或通配 \`_\``, m.span);
        return;
      }
      // 已知不可枚举头（标量、str/String/literal、内建名义类型）→ 必须通配；其余未知名按 Q4 免报
      if (NONCONSTRUCTIBLE_HEADS.has(name)) {
        diag(E0337, `match 未穷尽：\`${name}\` 值域不可枚举，需要通配 \`_\` 分支`, m.span);
      }
      return;
    }
    const covered = new Set<string>();
    for (const a of m.arms) {
      if (a.guard !== null || a.pattern.kind !== "PatternVariant") continue;
      const vi = variantOf(a.pattern.type);
      if (vi !== null && vi.owner === en) covered.add(vi.variant.name);
    }
    const missing = en.variants.filter((v) => !covered.has(v.name)).map((v) => v.name);
    if (missing.length) diag(E0337, `match 未穷尽：缺少变体 ${missing.join("、")} 的分支（或通配 \`_\`）`, m.span);
  };

  // --- E0314 / E0315 ---
  const checkConstruct = (e: ConstructExpr): void => {
    const h = e.head;
    if (h.kind === "ScalarHead") {
      if (!SCALARS.has(h.name)) diag(E0315, `\`${h.name}\` 不是可构造标量头`, h.span);
      else if (e.init.kind !== "PosInits" || e.init.items.length !== 1) {
        diag(E0314, `标量构造 \`${h.name}\` 只接受单个位置初始化项`, e.span);
      }
      return;
    }
    if (h.kind === "ArrayHead") {
      if (e.init.kind === "PosInits") {
        const n = h.len.kind === "LiteralExpr" && h.len.litKind === "int" ? intLitValue(h.len.value) : null;
        if (n !== null && BigInt(e.init.items.length) !== n) {
          diag(E0314, `数组构造初始化项个数 ${e.init.items.length} 与声明长度 [${n}] 不符`, e.span);
        }
      } else if (e.init.kind === "FieldInits") {
        diag(E0314, `数组构造不接受字段初始化项（写位置项或 { fill: v }）`, e.span);
      }
      return;
    }
    const tn = h.type;
    const st = idx.structs.get(lastSeg(tn));
    const vi = variantOf(tn);
    if (st === undefined && vi === null) {
      // 头名解析不到声明（导入名、跨模块类型、书写错误）按 Q4 不透明：不报；
      // E0315 只管"已知不可构造"的头（core/01 §1.2 清单、声明内枚举/错误名、内建名义类型）
      const name = lastSeg(tn);
      if (NONCONSTRUCTIBLE_HEADS.has(name) || idx.enums.has(name)) {
        diag(E0315, `\`${tn.path.join(".")}\` 不是可构造的记录 / 变体记录头`, h.span);
      }
      return;
    }
    const declFields = st
      ? st.members.filter((m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl")
      : vi!.variant.recordPayload;
    if (vi !== null && vi.variant.recordPayload === null) {
      diag(E0314, `变体 \`${tn.path.join(".")}\` 按 ${vi.variant.tuplePayload !== null ? "元组" : "单元"}形态声明，不能用字段初始化`, e.span);
      return;
    }
    if (e.init.kind === "PosInits") {
      diag(E0314, `记录构造 \`${tn.path.join(".")}\` 需要命名字段初始化项`, e.span);
      return;
    }
    const items = e.init.kind === "FieldInits"
      ? e.init.items
      : [{ kind: "FieldInit", name: "fill", value: e.init.value, span: e.init.value.span } as const];
    const declMap = new Map((declFields ?? []).map((f) => [f.name, f]));
    const dup = new Set<string>();
    for (const fi of items) {
      if (!declMap.has(fi.name)) diag(E0314, `\`${tn.path.join(".")}\` 没有字段 \`${fi.name}\``, fi.span);
      else if (dup.has(fi.name)) diag(E0314, `字段 \`${fi.name}\` 重复初始化`, fi.span);
      dup.add(fi.name);
    }
    for (const f of declFields ?? []) {
      if (!dup.has(f.name) && f.default === null) {
        diag(E0314, `记录构造 \`${tn.path.join(".")}\` 缺少字段 \`${f.name}\``, e.span);
        break;
      }
    }
  };

  // --- E0336 控制流出口（R6-F1 + S1-6 语法级终止性六条） ---
  /** match 是否可证穷尽（终止性口径，与 checkExhaustive 肯定条件镜像） */
  const matchExhaustive = (m: MatchExpr, env: ReadonlyMap<string, TypeExpr>): boolean => {
    if (m.arms.some((a) => a.guard === null &&
      (a.pattern.kind === "PatternWildcard" || a.pattern.kind === "PatternBinding"))) return true;
    const st = typeOf(m.scrutinee, env);
    if (st === null) return false;
    if (st.kind === "TypeNullable") {
      return m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternSome") &&
        m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.litKind === "null");
    }
    if (st.kind === "TypeResult") {
      return m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternOk") &&
        m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternErr");
    }
    if (st.kind !== "TypeName") return false;
    const en = idx.enums.get(lastSeg(st));
    if (en === undefined) {
      if (scalarOf(st) === "bool") {
        const t = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "true");
        const f = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "false");
        return t && f;
      }
      return idx.structs.has(lastSeg(st)) &&
        m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternVariant" && lastSeg(a.pattern.type) === lastSeg(st));
    }
    const covered = new Set<string>();
    for (const a of m.arms) {
      if (a.guard !== null || a.pattern.kind !== "PatternVariant") continue;
      const vi = variantOf(a.pattern.type);
      if (vi !== null && vi.owner === en) covered.add(vi.variant.name);
    }
    return en.variants.every((v) => covered.has(v.name));
  };
  /** 块内是否存在指向本循环（label 为 null 指无标号循环）的 break；nested=true 时无标号 break 归属内层循环不计。
      含块尾表达式：语句位 `if`/`match` 落在 `b.tail`（验收 B5） */
  const loopHasBreak = (b: Block, label: string | null, nested: boolean): boolean => {
    const scanExpr = (e: Expr): boolean => {
      if (e.kind === "IfExpr") {
        if (loopHasBreak(e.then, label, nested)) return true;
        if (e.elseBranch === null) return false;
        return e.elseBranch.kind === "Block" ? loopHasBreak(e.elseBranch, label, nested) : scanExpr(e.elseBranch);
      }
      if (e.kind === "MatchExpr") {
        return e.arms.some((a) => a.body.kind === "Block" ? loopHasBreak(a.body, label, nested) : scanExpr(a.body));
      }
      if (e.kind === "CatchExpr") {
        return e.body.kind === "Block" ? loopHasBreak(e.body, label, nested) : scanExpr(e.body);
      }
      return false;
    };
    return b.stmts.some((s) => {
      if (s.kind === "BreakStmt") return s.label === null ? !nested : s.label === label;
      if ((s.kind === "WhileStmt" || s.kind === "ForStmt") && loopHasBreak(s.body, label, true)) return true;
      if (s.kind === "GuardStmt" && loopHasBreak(s.elseBlock, label, nested)) return true;
      if ((s.kind === "RcheckStmt" || s.kind === "MaskStmt" || s.kind === "UncheckStmt") && loopHasBreak(s.body, label, nested)) return true;
      if (s.kind === "ExprStmt" && scanExpr(s.expr)) return true;
      return false;
    }) || (b.tail !== null && scanExpr(b.tail));
  };
  const exprDiverges = (e: Expr, env: ReadonlyMap<string, TypeExpr>): boolean => {
    if (e.kind === "IfExpr" && e.elseBranch !== null) {
      const ed = e.elseBranch.kind === "IfExpr" ? exprDiverges(e.elseBranch, env) : blockDiverges(e.elseBranch, env);
      return blockDiverges(e.then, env) && ed;
    }
    // 穷尽 match 全分支终止才终止；非穷尽 match 的缺席分支是逃逸出口
    if (e.kind === "MatchExpr" && e.arms.length > 0 && matchExhaustive(e, env)) {
      return e.arms.every((a) => a.body.kind === "Block" ? blockDiverges(a.body, env) : exprDiverges(a.body, env));
    }
    // 终止性 `?:`/`catch`：handler 块（或表达式）终止
    if (e.kind === "CatchExpr") {
      return e.body.kind === "Block" ? blockDiverges(e.body, env) : exprDiverges(e.body, env);
    }
    // never 返回的调用
    if (e.kind === "CallExpr") {
      const t = typeOf(e, env);
      return t !== null && scalarOf(t) === "never";
    }
    return false;
  };
  const diverges = (stmts: readonly Stmt[], env: ReadonlyMap<string, TypeExpr>): boolean => {
    for (const s of stmts) {
      if (s.kind === "ReturnStmt" || s.kind === "RaiseStmt" || s.kind === "BreakStmt" || s.kind === "ContinueStmt") return true;
      // while true { B }：B 无指向本循环的 break → 无落出出口
      if (s.kind === "WhileStmt" && s.cond.kind === "LiteralExpr" && s.cond.value === "true" &&
          !loopHasBreak(s.body, s.label, false)) return true;
      if (s.kind === "ExprStmt" && exprDiverges(s.expr, env)) return true;
      if ((s.kind === "RcheckStmt" || s.kind === "MaskStmt" || s.kind === "UncheckStmt") && blockDiverges(s.body, env)) return true;
    }
    return false;
  };
  const blockDiverges = (b: Block, env: ReadonlyMap<string, TypeExpr>): boolean =>
    (b.tail !== null && exprDiverges(b.tail, env)) || diverges(b.stmts, env);
  const checkReturnExits = (name: string, ret: TypeExpr | null, body: Block, span: SourceSpan,
                            env: ReadonlyMap<string, TypeExpr>, isIter: boolean): void => {
    if (ret === null || scalarOf(ret) === "void") return;
    if (isIter) return; // iter fn 自然落出 = 迭代结束，豁免（S1-6）
    if (body.tail !== null && !exprDiverges(body.tail, env)) {
      // 尾位为普通值 → 隐式出口；尾位 if/match 且全分支显式 return → 出口仍属显式
      diag(E0336, `\`${name}\` 的函数体块尾值不是显式 return（非 void 出口必须写 return expr）`, body.tail.span);
      return;
    }
    if (body.tail === null && !diverges(body.stmts, env)) diag(E0336, `\`${name}\` 存在未显式 return 的控制流出口`, span);
  };

  // --- E0311 名义构造判定 ---
  const isNominal = (e: Expr): boolean => {
    switch (e.kind) {
      case "ConstructExpr": return true;
      case "NewExpr": return isNominal(e.operand);
      case "ClosureExpr":
        return e.ret !== null && e.params.every((p) => p.isSelf || p.type !== null);
      case "CallExpr": {
        const c = e.callee;
        return c.kind === "FieldExpr" && c.target.kind === "IdentExpr"
          && idx.variants.has(`${c.target.name}.${c.name}`);
      }
      case "FieldExpr":
        // 单元变体引用 NetError.Refused（类型名在本行）
        return e.target.kind === "IdentExpr" && idx.variants.has(`${e.target.name}.${e.name}`);
      default: return false;
    }
  };

  // --- E0312/E0313 + 逐点检查：唯一递归载体 ---
  function checkLit(e: Expr, expected: TypeExpr | null, env: Map<string, TypeExpr>): void {
    switch (e.kind) {
      case "LiteralExpr": {
        if (e.litKind !== "int" && e.litKind !== "float") return;
        if (expected === null) { diag(E0312, `字面量 \`${e.value}\` 没有任何类型约束`, e.span); return; }
        const sn = scalarOf(expected);
        if (sn === null) return;
        if (e.litKind === "float") {
          if (!FLOATS.has(sn)) diag(E0313, `浮点字面量 \`${e.value}\` 不能定型为 \`${sn}\``, e.span);
          return;
        }
        const v = intLitValue(e.value);
        if (v === null) return;
        if (sn in INT_RANGES) {
          const [lo, hi] = INT_RANGES[sn];
          if (v < lo || v > hi) diag(E0313, `整数字面量 \`${e.value}\` 超出 \`${sn}\` 范围`, e.span);
        } else if (FLOATS.has(sn) && !exactInFloat(v, sn)) {
          diag(E0313, `整数字面量 \`${e.value}\` 不能被 \`${sn}\` 精确表示`, e.span);
        }
        return;
      }
      case "UnaryExpr":
        if (e.op === "-" && e.operand.kind === "LiteralExpr" && e.operand.litKind === "int") {
          if (expected === null) { diag(E0312, `字面量 \`-${e.operand.value}\` 没有任何类型约束`, e.span); return; }
          const sn = scalarOf(expected);
          const v0 = intLitValue(e.operand.value);
          if (sn === null || v0 === null) return;
          const v = -v0;
          if (sn in INT_RANGES) {
            const [lo, hi] = INT_RANGES[sn];
            if (v < lo || v > hi) diag(E0313, `整数字面量 \`-${e.operand.value}\` 超出 \`${sn}\` 范围`, e.span);
          } else if (FLOATS.has(sn) && !exactInFloat(v, sn)) {
            diag(E0313, `整数字面量 \`-${e.operand.value}\` 不能被 \`${sn}\` 精确表示`, e.span);
          }
          return;
        }
        checkLit(e.operand, expected, env);
        return;
      case "GroupExpr": checkLit(e.inner, expected, env); return;
      case "OwnExpr": checkLit(e.inner, expected, env); return;
      case "IsTestExpr":
        checkLit(e.target, null, env);
        checkPattern(e.pattern);
        return;
      case "BinaryExpr": {
        if (e.op === ".." || e.op === "..=") {
          checkLit(e.left, expected, env);
          checkLit(e.right, expected, env);
          return;
        }
        const operand = typeOf(e.left, env) ?? typeOf(e.right, env);
        checkLit(e.left, operand, env);
        checkLit(e.right, operand, env);
        return;
      }
      case "IfExpr": {
        checkLit(e.cond, null, env);
        const thenEnv = new Map(env);
        bindCond(e.cond, thenEnv);
        blockLits(e.then, expected, thenEnv);
        if (e.elseBranch) {
          if (e.elseBranch.kind === "IfExpr") checkLit(e.elseBranch, expected, env);
          else blockLits(e.elseBranch, expected, env);
        }
        return;
      }
      case "MatchExpr": {
        checkLit(e.scrutinee, null, env);
        checkExhaustive(e, env);
        const st = typeOf(e.scrutinee, env) ?? OPAQUE;
        for (const arm of e.arms) {
          checkPattern(arm.pattern);
          const armEnv = new Map(env);
          bindPattern(arm.pattern, st, armEnv);
          if (arm.guard) checkLit(arm.guard, null, armEnv);
          if (arm.body.kind === "Block") blockLits(arm.body, expected, armEnv);
          else checkLit(arm.body, expected, armEnv);
        }
        return;
      }
      case "CallExpr": {
        checkLit(e.callee, null, env);
        const sig = sigOf(e, env);
        // 未解析被调：实参位置有形式类型约束（不可见），不报 E0312
        for (const [i, a] of e.args.entries()) {
          const want = sig === null ? OPAQUE : sig.params[i] ?? OPAQUE;
          if (want !== OPAQUE) checkErasure(want, a.value, env);
          checkLit(a.value, want, env);
        }
        return;
      }
      case "ConstructExpr": {
        checkConstruct(e);
        const h = e.head;
        if (e.init.kind === "PosInits") {
          const want = h.kind === "ScalarHead"
            ? { kind: "TypeName", path: [h.name], segArgs: [[]], span: h.span } as TypeName
            : h.kind === "ArrayHead" ? h.elem : OPAQUE;
          for (const a of e.init.items) checkLit(a, want, env);
        } else if (e.init.kind === "FieldInits") {
          const fieldType = (name: string): TypeExpr | null => {
            if (h.kind !== "RecordHead") return null;
            const st = idx.structs.get(lastSeg(h.type));
            if (st) {
              const f = st.members.find((m) => m.kind === "FieldDecl" && m.name === name);
              return f?.kind === "FieldDecl" ? f.type : null;
            }
            const f = variantOf(h.type)?.variant.recordPayload?.find((x) => x.name === name);
            return f?.type ?? null;
          };
          // 字段类型不可见（头未解析或字段未知，E0315/E0314 已按其码报出）→ OPAQUE 不连坐 E0312
          for (const fi of e.init.items) if (fi.value) checkLit(fi.value, fieldType(fi.name) ?? OPAQUE, env);
        } else if (e.init.kind === "FillInit") {
          const want = h.kind === "ArrayHead" ? h.elem
            : h.kind === "RecordHead"
              ? (idx.structs.get(lastSeg(h.type))?.members.find((m) => m.kind === "FieldDecl" && m.name === "fill") as { type: TypeExpr } | undefined)?.type
                ?? variantOf(h.type)?.variant.recordPayload?.find((x) => x.name === "fill")?.type
                ?? OPAQUE
              : OPAQUE;
          checkLit(e.init.value, want, env);
        }
        return;
      }
      case "NewExpr": {
        if (e.head.recovery || e.head.ctor === "borrow" || e.head.ctor === "raw") {
          diag(E0307, `\`new ${e.head.ctor}\` 不是可构造头`, e.head.span);
        }
        // S1.3：heap fn 擦除入口——借用/mut 捕获不得进入堆闭包（§4.3 heap fn 行 R）
        if (e.head.ctor === "heap" && e.operand.kind === "ClosureExpr") {
          for (const c of e.operand.captures) {
            if (c.mode !== "own" && c.mode !== "copy") {
              diag(E0205, `\`new heap fn\` 的捕获 \`${c.name}\` 是借用捕获；堆闭包只允许 own/copy 捕获`, c.span);
            }
          }
        }
        if (e.head.ctor === "heap" && e.operand.kind === "OwnExpr") {
          const t = typeOf(e.operand.inner, env);
          if (t !== null && t.kind === "TypeRef" && t.ctor === "heap") {
            diag(E0306, `\`new heap own\` 的操作数已是 \`heap T\`（冗余装箱）`, e.span);
          }
        }
        checkLit(e.operand, null, env);
        return;
      }
      case "ClosureExpr": {
        for (const c of e.captures) if (c.init) checkLit(c.init, null, env);
        for (const p of e.params) if (p.type !== null) env.set(p.name, p.type);
        const saved = ctx;
        ctx = { ret: e.ret?.type ?? null };
        if (e.body.kind === "Block") {
          // R6-F1：块体即多行闭包，全出口须显式 return；单行简写为 `=> expr` 表达式体（S1.1 验收 B3，撤销尾值块豁免）
          if (e.ret !== null && scalarOf(e.ret.type) !== "void") checkReturnExits("闭包", e.ret.type, e.body, e.span, env, false);
          blockLits(e.body, e.ret?.type ?? null, env);
        } else {
          checkLit(e.body, e.ret?.type ?? null, env);
        }
        ctx = saved;
        return;
      }
      case "IndexExpr": {
        checkLit(e.target, null, env);
        checkLit(e.index, { kind: "TypeName", path: ["i64"], segArgs: [[]], span: e.index.span } as TypeName, env);
        return;
      }
      case "FieldExpr": checkLit(e.target, null, env); return;
      case "OptChainExpr": checkLit(e.target, null, env); return;
      case "PropagateExpr": checkLit(e.inner, expected, env); return;
      case "CatchExpr": {
        checkLit(e.inner, expected, env);
        const cenv = e.binder === null ? env : new Map(env);
        if (e.binder !== null) cenv.set(e.binder, OPAQUE); // 错误值类型不在 ErrorSpec 层可解，按 OPAQUE
        if (e.body.kind === "Block") blockLits(e.body, null, cenv); else checkLit(e.body, null, cenv);
        return;
      }
      case "TupleExpr": case "ArrayLitExpr": {
        // 元素期望：元组逐项 / 数组取元素类型 / 其余位置不可见（不报 E0312）
        const wants: readonly (TypeExpr | null)[] = expected === null
          ? e.items.map(() => null)
          : expected.kind === "TypeTuple"
            ? expected.items.map((t) => t as TypeExpr | null)
            : e.items.map(() => elemOf(expected) ?? OPAQUE);
        for (const [i, it] of e.items.entries()) checkLit(it, wants[i] ?? OPAQUE, env);
        return;
      }
      case "AwaitExpr": checkLit(e.inner, null, env); return;
      case "PipeExpr": checkLit(e.left, null, env); checkLit(e.callee, null, env); for (const a of e.args) { if (a.value) checkLit(a.value, null, env); } return;
      default: {
        for (const val of Object.values(e as unknown as Record<string, unknown>)) {
          if (val === null || typeof val !== "object") continue;
          for (const item of Array.isArray(val) ? val : [val]) {
            if (typeof (item as { kind?: string }).kind === "string" && EXPR_KINDS.has((item as { kind: string }).kind)) {
              checkLit(item as Expr, null, env);
            }
          }
        }
        return;
      }
    }
  }

  const blockLits = (b: Block, tailExpected: TypeExpr | null, env: Map<string, TypeExpr>): void => {
    for (const s of b.stmts) stmtCheck(s, env);
    if (b.tail) checkLit(b.tail, tailExpected, env);
  };

  function stmtCheck(s: Stmt, env: Map<string, TypeExpr>): void {
    switch (s.kind) {
      case "ValStmt": case "VarStmt": {
        const pat = s.kind === "ValStmt" ? s.pattern : null;
        const name = s.kind === "ValStmt" ? (s.pattern.kind === "PatternBinding" ? s.pattern.name : null) : s.name;
        if (pat !== null) {
          checkPattern(pat);
          if (isRefutable(pat)) diag(E0320, `\`val\` 中使用了可反驳模式`, pat.span);
        }
        const simpleBind = pat === null || pat.kind === "PatternBinding" || pat.kind === "PatternWildcard";
        if (simpleBind && s.typeAnn === null && !isNominal(s.value)) diag(E0311, `绑定的结果类型在本行不可见`, s.span);
        if (s.typeAnn !== null) checkErasure(s.typeAnn, s.value, env);
        if (name !== null) {
          const t = s.typeAnn ?? typeOf(s.value, env);
          if (t !== null) env.set(name, t);
        } else if (pat !== null) {
          bindPattern(pat, s.typeAnn ?? typeOf(s.value, env) ?? OPAQUE, env);
        }
        checkLit(s.value, s.typeAnn, env);
        return;
      }
      case "AssignStmt": {
        // 目标类型不可见（未声明/推不出）按 Q4 免报：OPAQUE 约束字面量
        checkLit(s.value, lvalueType(s.target, env) ?? OPAQUE, env);
        for (const seg of s.target.path) if (seg.kind === "index") checkLit(seg.index, I64, env);
        return;
      }
      case "ReturnStmt": if (s.value) { checkErasure(ctx.ret, s.value, env); checkLit(s.value, ctx.ret, env); } return;
      case "RaiseStmt": checkLit(s.value, null, env); return;
      case "DropStmt": checkLit(s.target, null, env); return;
      case "ExprStmt": checkLit(s.expr, null, env); return;
      case "GuardStmt":
        checkLit(s.cond, null, env);
        bindCond(s.cond, env); // guard 成立后绑定在后续语句可见
        if (!blockDiverges(s.elseBlock, env)) diag(E0338, `guard 的 else 块不发散`, s.elseBlock.span);
        blockLits(s.elseBlock, null, env);
        return;
      case "ForStmt": {
        const iter = s.iter;
        let itemTy: TypeExpr | null = s.itemType;
        if (iter.kind === "BinaryExpr" && (iter.op === ".." || iter.op === "..=")) {
          const other = typeOf(iter.left, env) ?? typeOf(iter.right, env);
          const want = s.itemType ?? other;
          checkLit(iter.left, want, env);
          checkLit(iter.right, want, env);
          itemTy = itemTy ?? want;
        } else {
          checkLit(iter, null, env);
          itemTy = itemTy ?? elemOf(typeOf(iter, env));
        }
        const inner = new Map(env);
        inner.set(s.item, itemTy ?? OPAQUE); // 元素类型推不出按 OPAQUE，避免对绑定名下报 E0312
        if (s.second !== null) inner.set(s.second, s.secondType ?? OPAQUE);
        blockLits(s.body, null, inner);
        return;
      }
      case "WhileStmt": {
        checkLit(s.cond, null, env);
        const bodyEnv = new Map(env);
        bindCond(s.cond, bodyEnv); // `while x is P` 绑定在循环体可见
        blockLits(s.body, null, bodyEnv);
        return;
      }
      case "MaskStmt": case "UncheckStmt": case "RcheckStmt":
        blockLits(s.body, null, env);
        return;
      default: return;
    }
  }

  const visitFn = (d: FnDecl, selfType: TypeExpr | null = null): void => {
    const env = new Map<string, TypeExpr>();
    for (const p of d.params) if (p.type !== null) env.set(p.name, p.type);
    if (selfType !== null) env.set("self", selfType);
    const saved = ctx;
    ctx = { ret: d.ret?.type ?? null };
    if (d.ret !== null) env.set("result", d.ret.type);
    for (const c of d.contracts) {
      checkLit(c.expr, null, env);
      if (c.kind === "RequiresClause" && c.elseExpr) checkLit(c.elseExpr, null, env);
    }
    if (d.body !== null) {
      checkReturnExits(d.name, d.ret?.type ?? null, d.body, d.span, env, d.isIter === true);
      blockLits(d.body, null, env);
    }
    ctx = saved;
  };

  for (const d of file.items) {
    if (d.kind === "FnDecl") visitFn(d);
    else if (d.kind === "ImplDecl") {
      const selfT: TypeExpr = { kind: "TypeName", path: [...d.target.path], segArgs: d.target.segArgs.map((a) => [...a]), span: d.target.span } as TypeExpr;
      // S1-7：错误类型的 impl 禁止定义合成方法族（除 `message` 可覆写）；命中即 E0218
      const ownerDecl = idx.enums.get(d.target.path[d.target.path.length - 1]);
      if (ownerDecl !== undefined && ownerDecl.kind === "ErrorDecl") {
        for (const m of d.members) {
          if (m.kind === "FnDecl" && (SYNTH_ERROR_METHODS as readonly string[]).includes(m.name)) {
            diag(E0218, `错误类型 \`${ownerDecl.name}\` 的 impl 不能定义合成方法 \`${m.name}\`（仅 \`message\` 可覆写）`, m.span);
          }
        }
      }
      for (const m of d.members) if (m.kind === "FnDecl") visitFn(m, selfT);
      if (d.forType !== null) checkTraitImpl(d, idx, diag);
    } else if (d.kind === "TraitDecl") {
      for (const m of d.members) if (m.kind === "FnDecl") visitFn(m);
    } else if (d.kind === "StaticDecl") {
      checkLit(d.value, d.type, new Map());
    } else if (d.kind === "BlueprintTestBlock") {
      blockLits(d.body, null, new Map());
    } else if (d.kind === "SpinFnDecl") {
      blockLits(d.body, null, new Map());
    }
  }

  return out;
}

// ============================================================================
// S1.3：trait 结构校验——覆盖（E0511）、里氏契约（E0507/E0508）
// ============================================================================

/** 节点规范化串：忽略 span 的对象树深序列化，供签名/契约文本比较 */
function keyOf(x: unknown): string {
  if (x === null || x === undefined) return "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(keyOf).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => k !== "span").sort().map((k) => `${k}:${keyOf(o[k])}`).join(",")}}`;
}

/** 签名比较：序列化时将 trait 侧的 Self 名归一到实现的具体类型名 */
function sigKey(t: TypeExpr | null, selfName: string | null): string {
  if (t === null) return "void";
  if (t.kind === "TypeName" && t.path.length === 1 && t.path[0] === "Self") return `Self:=${selfName ?? "?"}`;
  return keyOf(t);
}

/** 形参/返回签名形状兼容（不含契约；契约由里氏校验另查） */
function sigCompat(traitM: FnDecl, implM: FnDecl, ownerName: string): boolean {
  if (traitM.params.length !== implM.params.length) return false;
  if ((traitM.variadic === null) !== (implM.variadic === null)) return false;
  if (traitM.typeParams.length !== implM.typeParams.length) return false;
  for (let i = 0; i < traitM.params.length; i++) {
    const tp = traitM.params[i], ip = implM.params[i];
    if (tp.isSelf || ip.isSelf) {
      if (tp.isSelf !== ip.isSelf) return false;
      if (tp.mode !== ip.mode) return false; // self 三态须一致（own/mut/默认）
      continue;
    }
    if (tp.mode !== ip.mode) return false;
    if (sigKey(tp.type, ownerName) !== sigKey(ip.type, ownerName)) return false;
  }
  const tr = traitM.ret === null ? "void" : sigKey(traitM.ret.type, ownerName);
  const ir = implM.ret === null ? "void" : sigKey(implM.ret.type, ownerName);
  return tr === ir;
}

const contractKeys = (m: FnDecl, kind: "RequiresClause" | "EnsuresClause"): string[] =>
  m.contracts.filter((c) => c.kind === kind).map((c) => keyOf(c.expr));

/** `x >= 5` / `5 <= x` / `x == 5` 归一为 {lhs, dir, val}（无证明器时的轻量蕴含域） */
interface RelBound { readonly lhs: string; readonly dir: "ge" | "le" | "eq"; readonly val: number }
function numLit(e: Expr): number | null {
  if (e.kind === "LiteralExpr" && (e.litKind === "int" || e.litKind === "float")) return Number(e.value);
  if (e.kind === "UnaryExpr" && e.op === "-" && e.operand.kind === "LiteralExpr" && e.operand.litKind === "int") return -Number(e.operand.value);
  return null;
}
function relBound(e: Expr): RelBound | null {
  if (e.kind !== "BinaryExpr") return null;
  const lv = numLit(e.right), rv = numLit(e.left);
  if (lv !== null) {
    const dir = e.op === ">=" || e.op === ">" ? "ge" : e.op === "<=" || e.op === "<" ? "le" : e.op === "==" ? "eq" : null;
    // `x > K` 保守按 `x >= K+1` 同级处理会过细；V1 把 >/< 归并到对应方向按同值比较（略严）
    return dir === null ? null : { lhs: keyOf(e.left), dir, val: lv };
  }
  if (rv !== null) {
    const dir = e.op === ">=" || e.op === ">" ? "le" : e.op === "<=" || e.op === "<" ? "ge" : e.op === "==" ? "eq" : null;
    return dir === null ? null : { lhs: keyOf(e.right), dir, val: rv };
  }
  return null;
}

/** impl 条款 i 是否蕴含 trait 条款 t（ensures 协变用；无法证明 → false） */
function clauseImplies(i: Expr, t: Expr): boolean {
  if (keyOf(i) === keyOf(t)) return true;
  const bi = relBound(i), bt = relBound(t);
  if (bi === null || bt === null || bi.lhs !== bt.lhs) return false;
  switch (bt.dir) {
    case "ge": return (bi.dir === "ge" || bi.dir === "eq") && bi.val >= bt.val;
    case "le": return (bi.dir === "le" || bi.dir === "eq") && bi.val <= bt.val;
    case "eq": return bi.dir === "eq" && bi.val === bt.val;
  }
}

/** impl requires 条款 i 相对 trait 条款 t 是否"加严"（E0507；域更窄或与 t 不相容） */
function clauseStronger(i: Expr, t: Expr): boolean {
  if (keyOf(i) === keyOf(t)) return false;
  const bi = relBound(i), bt = relBound(t);
  if (bi === null || bt === null || bi.lhs !== bt.lhs) return true; // 无法证明更弱 → 按加严
  switch (bt.dir) {
    case "ge": return bi.dir !== "ge" || bi.val > bt.val;
    case "le": return bi.dir !== "le" || bi.val < bt.val;
    case "eq": return bi.dir === "eq" && bi.val !== bt.val; // impl 区间/更宽谓词均为弱化，仅等值偏移违例
  }
}

/**
 * §1.4：`impl Trait for Type` 定义处兼容校验。
 * - 覆盖：trait 的抽象方法须由 impl 块内方法或 Type 自身方法覆盖（空块盖章）；
 *   关联类型因 impl 文法无 `type` 绑定位暂跳过（§8 S1-10 待裁定）。
 * - E0507：impl 的 requires 集合须 ⊆ trait 的（按规范形式化串比较，无蕴含证明器→
 *   文本不同即按加严报）。
 * - E0508：trait 的 ensures 集合须 ⊆ impl 的。
 * - E0506 效果子集律依赖 S1.4 effect_inferencer，本片不实现。
 * - 包级孤儿规则依赖 M4 模块图（包归属），单文件内两声明同包恒满足，随模块卷回归。
 */
function checkTraitImpl(
  d: ImplDecl,
  idx: DeclIndex,
  diag: (code: string, msg: string, span: SourceSpan) => void,
): void {
  const tname = d.target.path[d.target.path.length - 1];
  const tr = idx.traits.get(tname);
  if (tr === undefined) {
    // 未知名按 Q4 不连坐（名称解析层另报）；解析到非 trait 声明才报"目标不是 trait"
    const other = idx.structs.get(tname) ?? idx.enums.get(tname) ?? idx.fns.get(tname);
    if (other !== undefined) {
      diag(E0511, `impl 目标 \`${d.target.path.join(".")}\` 不是 trait（解析到非 trait 声明）`, d.target.span);
    }
    return;
  }
  const ownerT = d.forType!;
  const ownerName = ownerT.kind === "TypeName" ? ownerT.path[ownerT.path.length - 1] : keyOf(ownerT);
  // `delegate Trait to self.x` 合成整个协议（impl 块内或目标类型结构体内均可声明）
  const delegated = d.members.some((m) => m.kind === "DelegateClause" && lastSeg(m.target) === tr.name)
    || idx.structs.get(ownerName)?.members.some((m) => m.kind === "DelegateClause" && lastSeg(m.target) === tr.name) === true;
  for (const mem of tr.members) {
    if (mem.kind !== "FnDecl") continue; // AssocTypeDecl：文法暂不可绑定，见头注
    const cand = d.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem.name)
      ?? idx.methods.get(`${ownerName}.${mem.name}`);
    if (cand === undefined && delegated) continue; // delegate 合成方法：无声明体可查，跳过契约比较
    if (cand === undefined || !sigCompat(mem, cand, ownerName)) {
      diag(E0511, `\`impl ${tr.name} for ${ownerName}\` 未满足 trait 方法 \`${mem.name}\`（缺失或签名不符）`, d.span);
      continue;
    }
    // §1.4：requires/ensures 未声明 = 直接继承 trait（无违例）；声明了才做蕴含比较
    if (cand.contracts.some((c) => c.kind === "RequiresClause")) {
      const trReq = mem.contracts.filter((c): c is Extract<typeof c, { kind: "RequiresClause" }> => c.kind === "RequiresClause");
      for (const c of cand.contracts) {
        if (c.kind !== "RequiresClause") continue;
        // 条款须能被 trait 某前置条件"覆盖"（不更严）：全部 trait 条款都被其加严 → 违例
        if (trReq.length === 0 || trReq.every((t) => clauseStronger(c.expr, t.expr))) {
          diag(E0507, `impl 方法 \`${mem.name}\` 的 requires 严于 trait 声明（trait 未要求该前置条件）`, c.span);
        }
      }
    }
    if (cand.contracts.some((c) => c.kind === "EnsuresClause")) {
      const implEns = cand.contracts.filter((c) => c.kind === "EnsuresClause").map((c) => c.expr);
      const missing = mem.contracts.filter((c): c is Extract<typeof c, { kind: "EnsuresClause" }> => c.kind === "EnsuresClause")
        .filter((t) => !implEns.some((i) => clauseImplies(i, t.expr)));
      if (missing.length > 0) {
        diag(E0508, `impl 方法 \`${mem.name}\` 的 ensures 未蕴含 trait 声明的全部后置条件`, cand.span);
      }
    }
  }
}

function checkErrorDecl(
  d: ErrorDecl,
  idx: DeclIndex,
  diag: (code: string, msg: string, span: SourceSpan) => void,
): void {
  const isErrorTypeName = (t: TypeExpr): boolean =>
    t.kind === "TypeName" && (lastSeg(t) === "AnyError" || idx.enums.get(lastSeg(t))?.kind === "ErrorDecl");
  const isStringField = (t: TypeExpr): boolean =>
    t.kind === "TypeName" && lastSeg(t) === "String";
  const isViewType = (t: TypeExpr): boolean =>
    (t.kind === "TypeName" && lastSeg(t) === "str") || t.kind === "TypeSlice";

  const byteOf = (t: TypeExpr, depth = 0): number | null => {
    if (depth > 6) return null;
    switch (t.kind) {
      case "TypeName": {
        const n = lastSeg(t);
        if (n in INT_BYTES) return INT_BYTES[n];
        if (n === "String") return 0;
        const st = idx.structs.get(n);
        if (st) {
          let sum = 0;
          for (const m of st.members) {
            if (m.kind !== "FieldDecl") continue;
            const b = byteOf(m.type, depth + 1);
            if (b === null) return null;
            sum += b;
          }
          return sum;
        }
        if (idx.enums.has(n)) return 16;
        return null;
      }
      case "TypeArray": {
        const n = intLitValue(t.len);
        const e = byteOf(t.elem, depth + 1);
        return n !== null && e !== null ? Number(n) * e : null;
      }
      case "TypeTuple": {
        let sum = 0;
        for (const i of t.items) {
          const b = byteOf(i, depth + 1);
          if (b === null) return null;
          sum += b;
        }
        return sum;
      }
      default: return null;
    }
  };
  const isNonTier1 = (t: TypeExpr): boolean => {
    if (isViewType(t) || isStringField(t)) return false;
    if (t.kind === "TypeRef") return true;
    if (t.kind === "TypeName") {
      const n = lastSeg(t);
      if (SCALARS.has(n)) return false;
      if (n === "Vec" || n === "AnyError") return true;
      const st = idx.structs.get(n);
      if (st) return st.members.some((m) => m.kind === "FieldDecl" && isNonTier1(m.type));
      if (idx.enums.has(n)) return true;
      return false;
    }
    if (t.kind === "TypeTuple") return t.items.some(isNonTier1);
    if (t.kind === "TypeArray") return isNonTier1(t.elem);
    return false;
  };

  for (const v of d.variants) {
    const fields: { readonly name: string; readonly type: TypeExpr; readonly span: SourceSpan }[] = [
      ...(v.tuplePayload ?? []).map((t, i) => ({ name: `#${i}`, type: t, span: t.span })),
      ...(v.recordPayload ?? []).map((f) => ({ name: f.name, type: f.type, span: f.span })),
    ];
    for (const f of fields) {
      if (f.name === "parent") {
        if (!isErrorTypeName(f.type)) {
          diag(E0218, `\`${d.name}.${v.name}\` 的 parent 字段类型 \`${f.type.kind === "TypeName" ? lastSeg(f.type) : typeHeadName(f.type)}\` 不是错误类型`, f.span);
        }
        continue;
      }
      if (isStringField(f.type)) continue;
      if (isViewType(f.type)) {
        diag("E0203_VIEW_STRUCT_ESCAPE", `\`${d.name}.${v.name}\` 的载荷含视图类型（视图不能随错误逃逸）`, f.span);
        continue;
      }
      if (isNonTier1(f.type)) {
        diag(E0217, `\`${d.name}.${v.name}\` 的载荷字段 \`${f.name}\` 不是 Tier-1 纯值`, f.span);
      }
    }
    let budget = 0;
    let unknown = false;
    for (const f of fields) {
      if (f.name === "parent" || isStringField(f.type) || isViewType(f.type)) continue;
      const b = byteOf(f.type);
      if (b === null) { unknown = true; break; }
      budget += b;
    }
    if (!unknown && budget > 8) {
      diag(E0217, `\`${d.name}.${v.name}\` 的载荷总宽 ${budget}B 超出 Tier-1 8B 预算`, v.span);
    }
  }
}
