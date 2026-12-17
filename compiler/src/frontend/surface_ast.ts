// ============================================================================
// surface_ast —— Surface AST 节点类型全集（C1.3）
// 判别联合：kind 字符串字面量 + 每节点携带 SourceSpan；覆盖附录 A 全部
// 产生式的构造。deferred 构造（gc T / .await / iter fn / dyn / heap fn 等）
// 同样建模——可解析，门禁拦截归 feature_gate（C1.4）。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import type { SourceSpan } from "./span.ts";

interface Node {
  readonly span: SourceSpan;
}

// ---------------------------------------------------------------------------
// A.4 类型表达式
// ---------------------------------------------------------------------------

export type TypeExpr =
  | TypeName
  | TypeNullable
  | TypeRef
  | TypeConstArg
  | TypeArray
  | TypeSlice
  | TypeDyn
  | TypeTuple
  | TypeFn
  | TypeResult;

/**
 * 具名类型 / 标量 / 泛型应用 / 模块限定 / 关联类型投影，统一为点分 TypePath
 * （PathHead {"." PathSeg}，S4）。首段可为 `Self`；`segArgs[i]` 是第 i 段的泛型实参
 * （与 path 等长），如 `std.codec.Foo<i64>.Output` → path [std, codec, Foo, Output]，
 * segArgs [[], [], [i64], []]。逐段含义由名字解析分类。
 */
export interface TypeName extends Node {
  readonly kind: "TypeName";
  readonly path: readonly string[];
  readonly segArgs: readonly (readonly TypeExpr[])[];
}

/** 末段泛型实参（`Vec<T>` 的 `[T]`） */
export function lastTypeArgs(t: TypeName): readonly TypeExpr[] {
  return t.segArgs[t.segArgs.length - 1] ?? [];
}

/** 是否带任何泛型实参 */
export function hasTypeArgs(t: TypeName): boolean {
  return t.segArgs.some((a) => a.length > 0);
}

/**
 * impl 实体键（P-24：.jni/.jn 配对、蓝图覆盖与跨层 impl 定位都按 impl 实体，不只按类型头）。
 * 已声明的 impl 形参按位置归一为 `?i`（形参改名后仍同键），其余名字按字面序列化。
 * `impl<T> W<T>` → `|W<?0>`；`impl<T> Tr for W<T>` → `Tr|W<?0>`；`impl W<i32>` → `|W<i32>`。
 */
export function implEntityKey(d: ImplDecl): string {
  const idx = new Map(d.typeParams.map((tp, i) => [tp.name, `?${i}`] as const));
  const serAny = (x: unknown): string => {
    if (x === null || x === undefined) return "";
    if (typeof x !== "object") return String(x);
    if (Array.isArray(x)) return x.map(serAny).join(",");
    const o = x as Record<string, unknown>;
    if (o.kind === "IdentExpr" && typeof o.name === "string") return idx.get(o.name) ?? o.name;
    return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k)).sort().map((k) => `${k}:${serAny(o[k])}`).join(",")}}`;
  };
  const ser = (t: TypeExpr): string => {
    switch (t.kind) {
      case "TypeName": {
        if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
          const p = idx.get(t.path[0]);
          if (p !== undefined) return p;
        }
        const segs = t.path.map((s, i) => {
          const args = t.segArgs[i] ?? [];
          return args.length === 0 ? s : `${s}<${args.map(ser).join(",")}>`;
        });
        return segs.join(".");
      }
      case "TypeNullable": return `?(${ser(t.inner)})`; // 台账 D94：前缀包裹，`([]u8)?` 与 `[](u8?)` 不再拼成同一个串
      case "TypeRef": return `${t.ctor}${t.params.length > 0 ? `(${t.params.join(",")})` : ""} ${ser(t.inner)}`;
      case "TypeConstArg": return `#${serAny(t.expr)}`;
      case "TypeArray": {
        const lenId = t.lenExpr === undefined ? null : t.lenExpr.kind === "IdentExpr" ? t.lenExpr.name : null;
        const len = lenId !== null ? (idx.get(lenId) ?? lenId) : t.lenExpr !== undefined ? `#${serAny(t.lenExpr)}` : t.len;
        return `[${len}]${ser(t.elem)}`;
      }
      case "TypeSlice": return `${t.mutable ? "mut " : ""}[]${ser(t.elem)}`;
      case "TypeDyn": return `${t.mode === "mut" ? "mut " : ""}dyn ${t.target.path.join(".")}`;
      case "TypeTuple": return `(${t.items.map(ser).join(",")})`;
      case "TypeFn": {
        const ps = t.params.map((p, i) => `${t.paramModes[i] ? `${t.paramModes[i]}:` : ""}${ser(p)}`).join(",");
        const retStr = t.ret.type.kind === "TypeFn" ? `(${ser(t.ret.type)})` : ser(t.ret.type);
        let errStr = "";
        const err = t.ret.error;
        if (err !== null) {
          if (err.kind === "ErrorAny") errStr = "!AnyError";
          else if (err.kind === "ErrorSingle") {
            const k = ser(err.target);
            errStr = k === "AnyError" ? "!AnyError" : `!${k}`;
          } else {
            const items = Array.from(new Set(err.targets.map((x) => ser(x)))).sort();
            errStr = items.length > 1 ? `!(${items.join("|")})` : `!${items[0] ?? ""}`;
          }
        }
        return `fn(${ps})->${retStr}${errStr}`;
      }
      case "TypeResult": return `${ser(t.ok)}!${serAny(t.error)}`;
    }
  };
  const trait = d.forType !== null ? ser(d.target) : "";
  return `${trait}|${ser(d.forType ?? d.target)}`;
}
export interface TypeNullable extends Node {
  readonly kind: "TypeNullable";
  readonly inner: TypeExpr; // T?
}
/** 存储/引用构造器 RefCtor TypeExpr（命名统一提案）：`heap T` / `gc(weak) T` / `arena(mut) T` / `shared(mutex, weak) T` …
 *  `heap? T` 解析为 TypeNullable(TypeRef)；`heap T?` 解析为 TypeRef(inner = TypeNullable) */
export type RefCtorName = "heap" | "gc" | "raw" | "arena" | "handle" | "borrow" | "shared";
export interface TypeRef extends Node {
  readonly kind: "TypeRef";
  readonly ctor: RefCtorName;
  readonly params: readonly string[]; // weak / mut / own / readonly|mutex|rwlock|atomic（源序）
  readonly inner: TypeExpr;
}
/** 常量泛型实参 ConstArgExpr = Literal | "(" Expr ")"（P-17 §2.5） */
export interface TypeConstArg extends Node {
  readonly kind: "TypeConstArg";
  readonly expr: Expr;
}
export interface TypeArray extends Node {
  readonly kind: "TypeArray"; // [N]T
  readonly len: string; // IntLit 原文
  readonly lenExpr?: Expr; // [sizeof<T>()]U 等编译期常量长度表达式（S1.4c-2）
  readonly elem: TypeExpr;
}
export interface TypeSlice extends Node {
  readonly kind: "TypeSlice"; // []T（只读共享）或 mut []T（独占可变，P-38）
  readonly mutable?: boolean;
  readonly elem: TypeExpr;
}
export interface TypeDyn extends Node {
  readonly kind: "TypeDyn"; // [mut] dyn Path（deferred）；heap dyn / gc dyn 为 TypeRef 包裹
  readonly mode: "mut" | null;
  readonly target: TypeName;
}
export interface TypeTuple extends Node {
  readonly kind: "TypeTuple"; // (T, U)；空 = 单元组
  readonly items: readonly TypeExpr[];
}
export interface TypeFn extends Node {
  readonly kind: "TypeFn"; // fn (Args) -> Ret 栈闭包接口；heap fn / gc fn 为 TypeRef 包裹（deferred）
  readonly params: readonly TypeExpr[];
  readonly paramModes: readonly ("mut" | "own" | null)[]; // 与 params 等长：fn(mut T)（2026-10-25 1C G2）
  readonly ret: ReturnSpec;
}
/** 类型实参位置的错误联合 `T ! E`（仅出现在 TypeArg，2026-10-25 1C G6） */
export interface TypeResult extends Node {
  readonly kind: "TypeResult";
  readonly ok: TypeExpr;
  readonly error: ErrorSpec;
}

/** ReturnSpec = TypeExpr ["!" ErrorSpec] */
export interface ReturnSpec extends Node {
  readonly kind: "ReturnSpec";
  readonly type: TypeExpr;
  readonly error: ErrorSpec | null;
}
export type ErrorSpec = ErrorAny | ErrorSingle | ErrorUnion;
export interface ErrorAny extends Node {
  readonly kind: "ErrorAny"; // T! ≡ T ! AnyError
}
export interface ErrorSingle extends Node {
  readonly kind: "ErrorSingle";
  readonly target: TypeName;
}
export interface ErrorUnion extends Node {
  readonly kind: "ErrorUnion"; // (E1 | E2)
  readonly targets: readonly TypeName[];
}

// ---------------------------------------------------------------------------
// A.6 表达式
// ---------------------------------------------------------------------------

export type Expr =
  | LiteralExpr
  | InterpStringExpr
  | IdentExpr
  | SelfExpr
  | ResultExpr
  | NullExpr
  | OldExpr
  | UnaryExpr
  | OwnExpr
  | BinaryExpr
  | IsTestExpr
  | DivergeExpr
  | CallExpr
  | IndexExpr
  | FieldExpr
  | OptChainExpr
  | PropagateExpr
  | AwaitExpr
  | CastExpr
  | TypeQueryExpr
  | PipeExpr
  | CatchExpr
  | IfExpr
  | MatchExpr
  | ClosureExpr
  | ConstructExpr
  | NewExpr
  | ArrayLitExpr
  | GroupExpr
  | TupleExpr
  | SpinExpr
  | ConstBlockExpr
  | ErrorExpr;

export interface LiteralExpr extends Node {
  readonly kind: "LiteralExpr";
  readonly litKind: "int" | "float" | "string" | "char" | "bool";
  readonly value: string; // 源码原文（raw），供 Printer 往返
}
/** 双形态插值字符串表达式 `f"..."` / `` f`...` ``（P-06 v2.2 §3.1.2，仅限 PrimaryExpr） */
export interface InterpStringExpr extends Node {
  readonly kind: "InterpStringExpr";
  readonly parts: readonly string[];
  readonly slots: readonly Expr[];
}
export interface IdentExpr extends Node {
  readonly kind: "IdentExpr";
  readonly name: string;
}
/**
 * 表达式位置的 `a::b::C` 路径（如枚举变体引用 `LexError::Eof`）。
 * 保守扩展：附录 A PrimaryExpr 只有单个 Ident，无路径表达式产生式
 * （规范缺口，见 C1.3 报告）；形态复用 TypePath 的 `::` 链。
 */
export interface SelfExpr extends Node {
  readonly kind: "SelfExpr";
}
export interface ResultExpr extends Node {
  readonly kind: "ResultExpr";
}
export interface NullExpr extends Node {
  readonly kind: "NullExpr";
}
export interface OldExpr extends Node {
  readonly kind: "OldExpr"; // old(expr)（契约语境）
  readonly inner: Expr;
}
export interface UnaryExpr extends Node {
  readonly kind: "UnaryExpr";
  /** `*`：显式顶层解引用（P-28，next/00 §1.5 第 2 级前缀）：`heap T` / `borrow T` 的整值位置；中缀位置的 `*` 仍是乘法 */
  readonly op: "!" | "-" | "~" | "*";
  readonly operand: Expr;
}
/** `own expr`：表达式位置易主（core/02 §2.2）。调用点 `f(own x)` 不走本节点，见 CallArg.mode。 */
export interface OwnExpr extends Node {
  readonly kind: "OwnExpr";
  readonly inner: Expr;
}
/** 全部二元中缀（算术/位/移位/区间/比较/逻辑/?? 合并）；op 原文 */
export interface BinaryExpr extends Node {
  readonly kind: "BinaryExpr";
  readonly op: string;
  readonly left: Expr;
  readonly right: Expr;
}
/** x is Pattern（§5.4，无结合） */
export interface IsTestExpr extends Node {
  readonly kind: "IsTestExpr";
  readonly target: Expr;
  readonly pattern: Pattern;
}
/** `??` 右操作数的提前中断形式：return [e] / break [:l] / continue [:l] */
export interface DivergeExpr extends Node {
  readonly kind: "DivergeExpr";
  readonly form: "return" | "break" | "continue";
  readonly value: Expr | null;
  readonly label: string | null;
}
export interface CallArg extends Node {
  readonly kind: "CallArg";
  readonly name: string | null; // 具名实参标签
  readonly mode: "mut" | "own" | null; // 调用点三态（core/02 §2.1）；f(own x) 的 own 在这里，不进 value
  readonly value: Expr;
}
export interface CallExpr extends Node {
  readonly kind: "CallExpr";
  readonly callee: Expr;
  readonly args: readonly CallArg[];
  /** 显式泛型实参 `f<A, 3>(x)`（R3-B2；缺省 = 推导） */
  readonly typeArgs?: readonly TypeExpr[];
}
export interface IndexExpr extends Node {
  readonly kind: "IndexExpr";
  readonly target: Expr;
  readonly index: Expr;
}
export interface FieldExpr extends Node {
  readonly kind: "FieldExpr";
  readonly target: Expr;
  readonly name: string;
}
export interface OptChainExpr extends Node {
  readonly kind: "OptChainExpr"; // p?.field
  readonly target: Expr;
  readonly name: string;
}
export interface PropagateExpr extends Node {
  readonly kind: "PropagateExpr"; // expr?
  readonly inner: Expr;
}
export interface AwaitExpr extends Node {
  readonly kind: "AwaitExpr"; // expr.await（deferred）
  readonly inner: Expr;
}
/** x.as<T>()（checked=false，强制）/ x.try_as<T>()（checked=true，可失败）：显式标量转换（C1.4 回填，MVP） */
export interface CastExpr extends Node {
  readonly kind: "CastExpr";
  readonly target: Expr;
  readonly toType: TypeExpr;
  readonly checked: boolean; // true = try_as，false = as
}
/** sizeof<T>() / alignof<T>() / typeid<T>()：类型查询算符（2026-10-31 S1.4c-2 / P-15） */
export interface TypeQueryExpr extends Node {
  readonly kind: "TypeQueryExpr";
  readonly op: "sizeof" | "alignof" | "typeid";
  readonly targetType: TypeExpr;
}
export interface PipeArg extends Node {
  readonly kind: "PipeArg";
  readonly name: string | null;
  readonly value: Expr | null; // null = `_` 占位（至多一个）
}
export interface PipeExpr extends Node {
  readonly kind: "PipeExpr"; // x |> f(a, _)
  readonly left: Expr;
  readonly callee: Expr; // EBNF PipeRhs：PrimaryExpr
  readonly args: readonly PipeArg[];
}
export interface CatchExpr extends Node {
  readonly kind: "CatchExpr"; // expr catch [err] (Block | Expr)
  readonly inner: Expr;
  readonly binder: string | null;
  readonly body: Expr | Block;
}
export interface IfExpr extends Node {
  readonly kind: "IfExpr";
  readonly cond: Expr;
  readonly then: Block;
  readonly elseBranch: Block | IfExpr | null;
}
export interface MatchArm extends Node {
  readonly kind: "MatchArm";
  readonly pattern: Pattern;
  readonly guard: Expr | null; // `if` 守卫
  readonly body: Expr | Block; // `->` 右侧
}
export interface MatchExpr extends Node {
  readonly kind: "MatchExpr";
  readonly scrutinee: Expr;
  readonly arms: readonly MatchArm[];
}
export interface CaptureItem extends Node {
  readonly kind: "CaptureItem";
  readonly mode: "mut" | "own" | "copy" | null; // copy 捕获见 §6.1 脚注
  readonly name: string;
  readonly init: Expr | null;
}
export interface ClosureExpr extends Node {
  readonly kind: "ClosureExpr"; // 栈闭包；堆闭包写 new heap fn[...]（NewExpr 包裹）
  readonly captures: readonly CaptureItem[];
  readonly params: readonly Param[];
  readonly variadic: VariadicParam | null;
  readonly ret: ReturnSpec | null;
  readonly body: Expr | Block; // `=> expr` 单行体 或 块
}
export interface FieldInit extends Node {
  readonly kind: "FieldInit";
  readonly name: string;
  readonly value: Expr | null; // null = `{ field }` 简写
}
/** 构造头：记录 / 变体记录（TypePath）、类型构造（标量）、数组构造 */
export type ConstructHead =
  | { readonly kind: "RecordHead"; readonly type: TypeName; readonly span: SourceSpan }
  | { readonly kind: "ScalarHead"; readonly name: string; readonly span: SourceSpan }
  | { readonly kind: "ArrayHead"; readonly len: Expr; readonly elem: TypeExpr; readonly span: SourceSpan };

/** 初始化项：字段（含简写）/ 位置 / fill，按构造头种类在语义阶段解释 */
export type InitList =
  | { readonly kind: "FieldInits"; readonly items: readonly FieldInit[] }
  | { readonly kind: "PosInits"; readonly items: readonly Expr[] }
  | { readonly kind: "FillInit"; readonly value: Expr };

/** ConstructExpr = ConstructHead "{" [InitList] "}"（合并原 StructInitExpr，S4） */
export interface ConstructExpr extends Node {
  readonly kind: "ConstructExpr";
  readonly head: ConstructHead;
  readonly init: InitList;
}

export interface NewOption extends Node {
  readonly kind: "NewOption";
  readonly name: string;
  readonly value: Expr;
}

/** NewHead：ctor 为类型头词；recovery 为错误恢复形态（weak / borrow / raw，语义阶段报 E0307） */
export interface NewHead extends Node {
  readonly kind: "NewHead";
  readonly ctor: "heap" | "gc" | "shared" | "handle" | "arena" | "stack" | "borrow" | "raw";
  readonly params: readonly string[]; // shared 模式 / weak / borrow(mut) 的 mut
  readonly arena: string | null; // new arena(a) 的绑定名
  readonly recovery: boolean;
}

/** NewExpr = "new" ["(" NewOption {"," NewOption} ")"] NewHead NewOperand */
export interface NewExpr extends Node {
  readonly kind: "NewExpr";
  readonly options: readonly NewOption[];
  readonly head: NewHead;
  readonly operand: Expr;
}
export interface ArrayLitExpr extends Node {
  readonly kind: "ArrayLitExpr";
  readonly items: readonly Expr[];
}
export interface GroupExpr extends Node {
  readonly kind: "GroupExpr"; // (expr)
  readonly inner: Expr;
}
export interface TupleExpr extends Node {
  readonly kind: "TupleExpr"; // (a, b, ...)
  readonly items: readonly Expr[];
}
/** @spin if c {..} [else (@spin if .. | {..})] / @spin for $x in iter {..}（deferred） */
export interface SpinExpr extends Node {
  readonly kind: "SpinExpr";
  readonly form: "if" | "for";
  readonly cond: Expr | null;
  readonly forVar?: string;
  readonly forIter?: Expr;
  readonly then: Block;
  readonly elseBranch: Block | SpinExpr | null;
}
/** const { ... } 内联编译期求值块（deferred，S3-Spin-3；R19 §1） */
export interface ConstBlockExpr extends Node {
  readonly kind: "ConstBlockExpr";
  readonly body: Block;
}
/** 解析失败的占位节点（错误恢复后继续收集诊断，不首错即死） */
export interface ErrorExpr extends Node {
  readonly kind: "ErrorExpr";
}

// ---------------------------------------------------------------------------
// A.6 模式
// ---------------------------------------------------------------------------

export type Pattern =
  | PatternWildcard
  | PatternLiteral
  | PatternBinding
  | PatternVariant
  | PatternSome
  | PatternOk
  | PatternErr
  | PatternTuple;

export interface PatternTuple extends Node {
  readonly kind: "PatternTuple"; // (p0, p1, ...)（至少两项，P-29）
  readonly items: readonly Pattern[];
}

export interface PatternWildcard extends Node {
  readonly kind: "PatternWildcard"; // _
}
export interface PatternLiteral extends Node {
  readonly kind: "PatternLiteral"; // Literal | "null"
  readonly litKind: "int" | "float" | "string" | "char" | "bool" | "null";
  readonly value: string;
}
export interface PatternBinding extends Node {
  readonly kind: "PatternBinding"; // [val|own] Ident
  readonly mode: "val" | "own" | null;
  readonly name: string;
}
export interface FieldPattern extends Node {
  readonly kind: "FieldPattern";
  readonly mode: "val" | "own" | null; // { field } 简写可带绑定标记
  readonly name: string;
  readonly pattern: Pattern | null; // null = 简写
}
export interface PatternVariant extends Node {
  readonly kind: "PatternVariant"; // TypePath [(...)|{...}]
  readonly type: TypeName;
  readonly tuple: readonly Pattern[] | null;
  readonly record: readonly FieldPattern[] | null;
}
export interface PatternSome extends Node {
  readonly kind: "PatternSome";
  readonly inner: Pattern;
}
export interface PatternOk extends Node {
  readonly kind: "PatternOk";
  readonly inner: Pattern;
}
export interface PatternErr extends Node {
  readonly kind: "PatternErr";
  readonly inner: Pattern;
}

// ---------------------------------------------------------------------------
// A.5 语句与控制流
// ---------------------------------------------------------------------------

export interface Block extends Node {
  readonly kind: "Block";
  readonly stmts: readonly Stmt[];
  readonly tail: Expr | null; // 块尾值（§3.2；判定：末尾 ExprStmt 且无显式 `;`）
}

export type Stmt =
  | ValStmt
  | VarStmt
  | AssignStmt
  | GuardStmt
  | ForStmt
  | WhileStmt
  | ReturnStmt
  | RaiseStmt
  | YieldStmt
  | BreakStmt
  | ContinueStmt
  | MaskStmt
  | UncheckStmt
  | RcheckStmt
  | DropStmt
  | AnnotatedStmt
  | ExprStmt;

export interface AnnotatedStmt extends Node {
  readonly kind: "AnnotatedStmt";
  readonly attr: Attribute;
  readonly stmt: Stmt;
}

export interface ValStmt extends Node {
  readonly kind: "ValStmt";
  readonly pattern: Pattern;
  readonly typeAnn: TypeExpr | null;
  readonly value: Expr;
}
export interface VarStmt extends Node {
  readonly kind: "VarStmt";
  readonly name: string;
  readonly typeAnn: TypeExpr | null;
  readonly value: Expr;
}
export type LValueSeg =
  | { readonly kind: "field"; readonly name: string; readonly span: SourceSpan }
  | { readonly kind: "index"; readonly index: Expr; readonly span: SourceSpan }
  // 内建位置调用前缀 `.get_mut()?`（PlaceCall，deferred；白名单在语义层，core/02 §3.5）
  | { readonly kind: "PlaceCall"; readonly name: string; readonly span: SourceSpan }
  // 前缀 `*` 的顶层解引用（P-28）：`*p` = base p + [deref]；`*p.next` = [field next, deref]；`(*p).f` = [deref, field f]；`*h.get_mut()? = v` = [PlaceCall get_mut, deref]
  | { readonly kind: "deref"; readonly span: SourceSpan };
export interface LValue extends Node {
  readonly kind: "LValue";
  readonly base: string;
  readonly path: readonly LValueSeg[];
}
export interface AssignStmt extends Node {
  readonly kind: "AssignStmt";
  readonly target: LValue;
  readonly op: string; // = += -= *= /= %=
  readonly value: Expr;
}
export interface GuardStmt extends Node {
  readonly kind: "GuardStmt";
  readonly cond: Expr; // 含 `x is Pattern` 形式（IsTestExpr）
  readonly elseBlock: Block;
}
export interface ForStmt extends Node {
  readonly kind: "ForStmt";
  readonly label: string | null; // :outer
  readonly itemMode: "own" | null;
  readonly item: string | null;
  readonly itemPattern: PatternTuple | null;
  readonly itemType: TypeExpr | null; // for i: i64 in ...（ForBinding 标注）
  readonly secondMode: "own" | null; // for i, item in ...
  readonly second: string | null;
  readonly secondType: TypeExpr | null;
  readonly iterMode: "own" | null; // in own c
  readonly iter: Expr;
  readonly invariants?: readonly Expr[];
  readonly decreases?: readonly Expr[];
  readonly body: Block;
}
export interface WhileStmt extends Node {
  readonly kind: "WhileStmt";
  readonly label: string | null;
  readonly cond: Expr;
  readonly invariants?: readonly Expr[];
  readonly decreases?: readonly Expr[];
  readonly body: Block;
}
export interface ReturnStmt extends Node {
  readonly kind: "ReturnStmt";
  readonly value: Expr | null;
}
export interface RaiseStmt extends Node {
  readonly kind: "RaiseStmt";
  readonly value: Expr;
}
export interface YieldStmt extends Node {
  readonly kind: "YieldStmt"; // 仅 iter fn 体内合法（deferred）
  readonly value: Expr;
}
export interface BreakStmt extends Node {
  readonly kind: "BreakStmt";
  readonly label: string | null;
}
export interface ContinueStmt extends Node {
  readonly kind: "ContinueStmt";
  readonly label: string | null;
}
export interface MaskStmt extends Node {
  readonly kind: "MaskStmt"; // mask [Caps] { ... }
  readonly capabilities: readonly string[];
  readonly body: Block;
}
/** rcheck (Idents) { ... }：运行期借用围栏（deferred，next/05 §5.1；2026-10-25） */
export interface RcheckStmt extends Node {
  readonly kind: "RcheckStmt";
  readonly names: readonly string[];
  readonly body: Block;
}
export interface UncheckStmt extends Node {
  readonly kind: "UncheckStmt"; // uncheck (Idents) { ... }
  readonly names: readonly string[];
  readonly body: Block;
}
/** DropStmt = "drop" PostfixExpr：提前执行作用域出口动作（语义阶段只接受局部绑定名与 self） */
export interface DropStmt extends Node {
  readonly kind: "DropStmt";
  readonly target: Expr;
}
export interface ExprStmt extends Node {
  readonly kind: "ExprStmt";
  readonly expr: Expr;
}

// ---------------------------------------------------------------------------
// A.1–A.3 / A.7 声明
// ---------------------------------------------------------------------------

export type Visibility = "pub" | "pkg";

export interface ModuleDecl extends Node {
  readonly kind: "ModuleDecl";
  readonly path: readonly string[];
}
export interface ImportDecl extends Node {
  readonly kind: "ImportDecl"; // [pub] import a::b[::{X, Y}]
  readonly isPub: boolean;
  readonly path: readonly string[];
  readonly names: readonly string[] | null;
}
export interface ImportCDecl extends Node {
  readonly kind: "ImportCDecl"; // import c "..." as alias
  readonly target: string; // StringLit 原文
  readonly alias: string;
}
export interface VariantDecl extends Node {
  readonly kind: "VariantDecl"; // error / enum 变体共用形态
  readonly name: string;
  readonly tuplePayload: readonly TypeExpr[] | null;
  readonly recordPayload: readonly FieldDecl[] | null;
  readonly message: string | null; // 错误变体文案 `= "…"`（StringLit 原文，message() 的默认来源，2026-10-25 E3）；enum 恒为 null
}
export interface ErrorDecl extends Node {
  readonly kind: "ErrorDecl";
  readonly attrs?: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly name: string;
  readonly variants: readonly VariantDecl[];
}
export interface EnumDecl extends Node {
  readonly kind: "EnumDecl";
  readonly attrs?: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly name: string;
  readonly typeParams: readonly TypeParam[];
  readonly variants: readonly VariantDecl[];
}
export interface FieldDecl extends Node {
  readonly kind: "FieldDecl";
  readonly vis: Visibility | null;
  readonly name: string;
  readonly type: TypeExpr;
  readonly default: Expr | null;
  readonly isPack?: boolean;
}
export interface InvariantClause extends Node {
  readonly kind: "InvariantClause"; // invariant expr
  readonly expr: Expr;
}
export interface InvariantBlock extends Node {
  readonly kind: "InvariantBlock"; // invariant { expr ... }（各表达式之合取）
  readonly exprs: readonly Expr[];
}
export interface DelegateClause extends Node {
  readonly kind: "DelegateClause"; // delegate T to self.x（deferred）
  readonly target: TypeName;
  readonly member: string;
}
/** [属性] [可见性] const 名: 类型 = 编译期常量表达式（P-17 §4.1） */
export interface ConstDecl extends Node {
  readonly kind: "ConstDecl";
  readonly attrs: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly name: string;
  readonly type: TypeExpr;
  readonly value: Expr;
}
/** [属性] [可见性] type 名[<泛型形参>] = TypeExpr {"|" TypeExpr}（P-17 §2.4） */
export interface TypeAliasDecl extends Node {
  readonly kind: "TypeAliasDecl";
  readonly attrs: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly name: string;
  readonly typeParams: readonly TypeParam[];
  readonly targets: readonly TypeExpr[]; // 单一类型为普通别名，length > 1（或引用类型集）为类型集别名
  /** P-32：`+` 约束组合项（与 `targets` 并存时表示 2B 混写 `A | B + Tr`） */
  readonly boundTargets?: readonly TypeName[] | null;
}
export type StructMember = ConstDecl | FieldDecl | InvariantClause | InvariantBlock | DelegateClause;
/** `@名字` / `@名字(参数, …)`；名字与附着位置由 next/09 登记（2026-10-25 1C G4；P-17 支持键值参数 key = val） */
export interface Attribute extends Node {
  readonly kind: "Attribute";
  readonly name: string;
  readonly args: readonly { readonly key?: string; readonly kind: "string" | "ident" | "literal"; readonly text: string }[];
  readonly hasParens: boolean;
}
export interface StructDecl extends Node {
  readonly kind: "StructDecl";
  readonly attrs: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly name: string;
  readonly typeParams: readonly TypeParam[];
  readonly members: readonly StructMember[];
}
export interface TypeParam extends Node {
  readonly kind: "TypeParam";
  readonly name: string;
  readonly bounds: readonly TypeName[] | null; // T: A + B
  readonly unionBounds?: readonly TypeExpr[] | null; // T: A | B（P-17 §2.4）
  readonly isConst?: boolean; // const N: IntType（P-17 §2.5）
  readonly constType?: TypeName | null;
  readonly isPack?: boolean;
}
export interface AssocTypeDecl extends Node {
  readonly kind: "AssocTypeDecl"; // type Name [: Bounds]
  readonly name: string;
  readonly bounds: readonly TypeName[] | null;
}
export interface Param extends Node {
  readonly kind: "Param";
  readonly mode: "mut" | "own" | null;
  readonly name: string; // "self" 或形参名
  readonly isSelf: boolean;
  readonly type: TypeExpr | null; // self 无类型标注
  readonly default: Expr | null;
}
export interface VariadicParam extends Node {
  readonly kind: "VariadicParam"; // ...name: T
  readonly name: string;
  readonly type: TypeExpr;
}
export type ContractClause = RequiresClause | EnsuresClause;
export interface RequiresClause extends Node {
  readonly kind: "RequiresClause"; // requires expr [else expr]
  readonly expr: Expr;
  readonly elseExpr: Expr | null;
}
export interface EnsuresClause extends Node {
  readonly kind: "EnsuresClause"; // ensures expr
  readonly expr: Expr;
}
export interface FnDecl extends Node {
  readonly kind: "FnDecl"; // 具名函数 / trait 方法（body=null）/ impl 方法共用
  readonly attrs: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly isConst?: boolean; // const fn（deferred，S3-Spin-3；R19 §1）
  readonly isIter: boolean; // iter fn（deferred）
  readonly isAsync: boolean; // async fn（deferred，上下文关键字，2026-10-25 1C G1）
  readonly name: string;
  readonly typeParams: readonly TypeParam[];
  readonly params: readonly Param[];
  readonly variadic: VariadicParam | null;
  readonly ret: ReturnSpec | null;
  readonly mask: readonly string[] | null; // mask [...]
  readonly contracts: readonly ContractClause[];
  readonly decreases?: readonly Expr[];
  readonly body: Block | null;
}
export type TraitMember = AssocTypeDecl | FnDecl;
export interface TraitDecl extends Node {
  readonly kind: "TraitDecl";
  readonly attrs?: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly name: string;
  readonly typeParams: readonly TypeParam[];
  readonly supertraits?: readonly TypeName[];
  readonly members: readonly TraitMember[];
}
/** impl 内关联类型绑定：`type Name = TypeExpr`（S1-10 裁定 2026-10-30） */
export interface AssocTypeBinding extends Node {
  readonly kind: "AssocTypeBinding";
  readonly name: string;
  readonly bound: TypeExpr;
}
export type ImplMember = DelegateClause | FnDecl | AssocTypeBinding | ConstDecl;
export interface ImplDecl extends Node {
  readonly kind: "ImplDecl";
  readonly typeParams: readonly TypeParam[];
  readonly target: TypeName;
  readonly forType: TypeExpr | null; // impl T for U
  readonly members: readonly ImplMember[];
}
/** [属性] [可见性] static 名: 类型 = 初始化式（2026-10-25 1C G3） */
export interface StaticDecl extends Node {
  readonly kind: "StaticDecl";
  readonly attrs: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly name: string;
  readonly type: TypeExpr;
  readonly value: Expr;
}
/** [AttributeList] [Visibility] @spin fn name[<T>](...) [-> ReturnSpec] {ContractClause} { ... }（deferred，S3-Spin-4） */
export interface SpinFnDecl extends Node {
  readonly kind: "SpinFnDecl";
  readonly attrs: readonly Attribute[];
  readonly vis: Visibility | null;
  readonly name: string;
  readonly typeParams: readonly TypeParam[];
  readonly params: readonly Param[];
  readonly variadic: VariadicParam | null;
  readonly ret: ReturnSpec | null;
  readonly contracts: readonly ContractClause[];
  readonly body: Block;
}
/** 顶层条件编译 @spin if cond { ... } [else (@spin if ... | { ... })]（R19 §2） */
export interface SpinIfDecl extends Node {
  readonly kind: "SpinIfDecl";
  readonly cond: Expr;
  readonly thenItems: readonly TopDecl[];
  readonly elseBranch: readonly TopDecl[] | SpinIfDecl | null;
}
/** 蓝图断言：expr => expected / expr => err(TypePath) */
export interface BlueprintAssert extends Node {
  readonly kind: "BlueprintAssert";
  readonly expr: Expr;
  readonly expected: Expr | null;
  readonly errorType: TypeName | null; // => err(X)
}
/** test "描述" { ... } */
export interface BlueprintTestBlock extends Node {
  readonly kind: "BlueprintTestBlock";
  readonly desc: string; // StringLit 原文
  readonly body: Block;
}

export type TopDecl =
  | ModuleDecl
  | ImportDecl
  | ImportCDecl
  | ErrorDecl
  | EnumDecl
  | StructDecl
  | TraitDecl
  | ImplDecl
  | FnDecl
  | ConstDecl
  | TypeAliasDecl
  | StaticDecl
  | SpinFnDecl
  | SpinIfDecl
  | BlueprintAssert
  | BlueprintTestBlock;

export interface ModuleFile extends Node {
  readonly kind: "ModuleFile";
  readonly module: ModuleDecl | null;
  readonly items: readonly TopDecl[];
}

// ---------------------------------------------------------------------------
// 遍历辅助（CLI 摘要 / 测试统计用）
// ---------------------------------------------------------------------------

/** 统计 AST 中各 kind 节点数（浅遍历声明/语句/表达式的通用 walker） */
export function countNodeKinds(root: ModuleFile): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (kind: string) => counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
      return;
    }
    const rec = v as Record<string, unknown>;
    if (typeof rec.kind === "string" && rec.span !== undefined) bump(rec.kind);
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(val);
    }
  };
  walk(root);
  return counts;
}
