// ============================================================================
// decl_check —— S1.1 声明规则与类型良构检查（表面 AST 层）
//
// 覆盖：
//   E0311 声明结果类型本行不可见（val/var 无标注 + 非名义构造初值）
//   E0312 字面量无任何类型约束（core/01 §1.1）
//   E0313 字面量超出目标范围 / 不可精确表示
//   E0314 构造初始化项与构造头种类不符（字段重复/缺失/未知、数组个数）
//   E0315 构造头不可构造
//   E0352 数组构造 `{ fill: v }` 的元素类型不是 TrivialCopy（台账 D124）
//   E0319 模式形状不符 + match 缺分支（next/00 §5.1–§5.2）
//   E0320 val 中可反驳模式
//   E0304 源码写出的 ref ctor 直接嵌套，或直接内层为 T?（next/00 §1.7.1，台账 D25）
//   E0305 泛型实例化后展开出 ref ctor 直接嵌套，或直接内层为 T?（实例化点报）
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

import { displayName, declKeyOfDecl, identName, installNameTable, modKeyIn, nomName, unameOfKey, variantPathOf } from "./type_names.ts";
import { armValue, moduleKeyOf, NON_CHILD_KEYS, shellOf, SYNTAX_MARK_KEYS, type Shell, type ShellArm, type ShellScope } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type {
  Block, CallArg, ConstDecl, ConstructExpr, EnumDecl, ErrorDecl, ErrorSpec, Expr, FieldDecl, FnDecl, ImplDecl, MatchExpr, ModuleFile,
  Param, Pattern, ReturnSpec, StaticDecl, Stmt, StructDecl, TraitDecl, TypeAliasDecl, TypeDyn, TypeExpr, TypeName, TypeParam, VariantDecl,
} from "../core/ast.ts";
import { lastTypeArgs, typeChildren } from "../core/ast.ts";
import { dropIllegalReason, dropMemberKind, hostOfImpl, isDropHook } from "../core/drop_hook.ts";
import { operatorOf, ownOperatorOf, traitMemberOf } from "../core/operator_attr.ts";
import type { SemaDiagnostic } from "./ownership_checker.ts";
import { featureGate } from "../frontend/feature_gate.ts";
import { checkTypeWellformed, E0301 } from "./type_wellformed.ts";
import { OWNER_HANDLE_METHODS, WEAK_HANDLE_METHODS } from "./handle_builtins.ts";
import { baseIndex, DEFERRED_HOSTS, domainBoundType, isViewType, treeOnlyType, trivialCopyBlame, trivialCopyType, uniqueMoveType } from "./predicates.ts";
import {
  canonicalTypeParts,
  containsBrand,
  detectTypeIdCollisions,
  evalArrayLen,
  evalConstTypeQuery,
  evalLayout,
  evalTypeId,
  type TypeIdEntry,
  type TypeQueryContext,
} from "../sema/type_id.ts";
import {
  AUTO_MARKER_TRAITS,
  BUILTIN_CONST_EXPR_MAP,
  BUILTIN_CONST_MAP,
  BUILTIN_ERRORS_ACTIVE,
  BUILTIN_FUNCS,
  BUILTIN_METHODS,
  BUILTIN_TRAITS,
  BUILTIN_TYPE_SET_ALIASES,
  FAULT_CODE_VARIANTS,
  INTERNAL_BUILTIN_TYPES,
  NOMINAL_BUILTIN_TYPES,
  OPAQUE_BUILTIN_STRUCTS,
  PRELUDE_BUILTIN_NAMES,
} from "../sema/builtins.ts";
import type { CoreType } from "../core/types.ts";
import type { CallInst as CallInstNote } from "../core/ast.ts";
/** 检查器内部：调用点 / 构造点实例化的归并记账（优先级与占位掩码），只给多趟求值的归并用；下游读节点的 `inst` */
interface Noted<T> {
  readonly v: T;
  readonly prio: number;
  readonly ph?: readonly boolean[];
}
import type { Coercion, ExtSource, Inst } from "../core/ast.ts";
import type { DeclRef } from "../resolve/module_paths.ts";
import { GATED_CTOR_OWNER, gatedOwnerOfHost, probeBegin, probeEnd, probing, skip, skipEvents } from "./skip_audit.ts";
import { downcastBindingType, dynDowncast, dynFormOf } from "./dyn_downcast.ts";
import { FIX_E0347 } from "../resolve/resolver.ts";

/**
 * S5a 审计钩子（tools/ty_audit 用；不设时不影响任何行为）：每次 `synth` 求值后回调（含推不出的 `null`），
 * `prev` 是此前写在该节点上的 `ty`（同一节点被多次求值、结果不同，就是两阶段写入要消除的分歧）。
 */
export const tyWriteAudit: { cb: ((e: Expr, prev: TypeExpr | undefined, next: TypeExpr | null) => void) | null } = { cb: null };

/**
 * S5b1-1 自检开关（仅测试打开）：checkDeclRules 结束时对文件内每个 Expr 跑
 * probeType 并断言效应表/节点字段零变化——探阶段纯性的门禁（S5 设计表 3b）。
 */
export const probeInvariantCheck: { on: boolean } = { on: false };
/** S5c-3：已由检查器定型的 Core 文件（取代 sema_notes 的“有没有注解表”判断；gen 的 R7-B4 路径据此决定是否就地定型） */
export const typedCore: WeakSet<object> = new WeakSet();

export const E0112 = "E0112_UNKNOWN_ATTRIBUTE";
export const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";
export const E0304 = "E0304_NESTED_REF_CTOR";
export const E0305 = "E0305_NESTED_REF_CTOR_IN_INSTANTIATION";
export const E0306 = "E0306_NEW_REDUNDANT_HEAP_BOX";
export const E0307 = "E0307_NEW_NOT_CONSTRUCTIBLE";
export const E0308 = "E0308_NEW_UNKNOWN_OPTION";
export const E0309 = "E0309_NEW_STACK_REQUIRES_FILL_ARRAY";
export const E0310 = "E0310_NEW_STACK_ELEMENT_NOT_PLAIN";
export const W0303 = "W0303_NEW_STACK_CONSTANT_LENGTH";
export const W0305 = "W0305_UNUSED_VALUE";
export const E0311 = "E0311_DECL_TYPE_NOT_VISIBLE";
export const E0312 = "E0312_LITERAL_TYPE_UNDETERMINED";
export const E0313 = "E0313_LITERAL_OUT_OF_RANGE";
export const E0314 = "E0314_CONSTRUCT_INIT_MISMATCH";
export const E0315 = "E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE";
export const E0317 = "E0317_DUPLICATE_NAME";
export const E0319 = "E0319_PATTERN_SHAPE_MISMATCH";
export const E0320 = "E0320_REFUTABLE_PATTERN_IN_VAL";
export const E0217 = "E0217_PAYLOAD_NOT_PLAIN";
export const E0218 = "E0218_ERROR_PARENT_CHAIN_VIOLATION";
export const E0501 = "E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE";
export const E0203 = "E0203_VIEW_STRUCT_ESCAPE";
export const E0335 = "E0335_TREE_ONLY_IN_NON_TREE_STORAGE";
export const E0205 = "E0205_STACK_CLOSURE_ESCAPE";
export const E0336 = "E0336_MISSING_EXPLICIT_RETURN";
export const E0337 = "E0337_NON_EXHAUSTIVE_MATCH";
export const E0338 = "E0338_GUARD_ELSE_NOT_DIVERGING";
export const E0339 = "E0339_UNKNOWN_MEMBER_OR_METHOD";
export const E0340 = "E0340_INVALID_TYPE_QUERY_TARGET";
export const E0341 = "E0341_TYPE_ID_COLLISION";
export const E0342 = "E0342_CYCLIC_TYPE_OR_CONST";
export const E0343 = "E0343_TYPE_SET_IN_VALUE_POSITION";
export const E0344 = "E0344_NON_CONST_EXPR";
export const E0507 = "E0507_IMPL_PRECONDITION_STRENGTHENED";
export const E0508 = "E0508_IMPL_POSTCONDITION_WEAKENED";
export const E0511 = "E0511_IMPL_TRAIT_METHOD_MISSING";
export const E0512 = "E0512_DYN_ERASURE_WITHOUT_IMPL";
export const E0513 = "E0513_ORPHAN_IMPL";
export const E0515 = "E0515_TRAIT_BOUND_UNSATISFIED";
export const E0516 = "E0516_IMPL_TARGET_MALFORMED";
export const E0517 = "E0517_DROP_ON_SPECIALIZED_IMPL";
export const E0228 = "E0228_DROP_HOOK_ILLEGAL";
export const E0226 = "E0226_DROP_HOOK_ON_VIEW_TYPE";
export const E0518 = "E0518_AMBIGUOUS_ASSOC_FN_CALL";
export const E0704 = "E0704_CROSS_DOMAIN_SEND";
export const E0706 = "E0706_TLS_BORROW_ACROSS_AWAIT";
export const E0713 = "E0713_DOMAIN_BOUND_IN_THREAD_LOCAL";
export const E0345 = "E0345_TYPE_MISMATCH";
export const E0216 = "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN";
export const E0346 = "E0346_ARG_COUNT_MISMATCH";
export const E0348 = "E0348_TYPE_NOT_PROVABLE";
export const E0347 = "E0347_UNDECLARED_NAME";
export const E0349 = "E0349_ITER_CALL_NOT_VALUE";
export const E0351 = "E0351_OPT_CHAIN_METHOD_CALL";
export const E0352 = "E0352_FILL_ELEMENT_NOT_TRIVIAL_COPY";
export const E0109 = "E0109_DEFERRED_FEATURE_NOT_IN_MVP";
export const E0227 = "E0227_RCHECK_GUARD_ESCAPES_FENCE";
export const E0326 = "E0326_RCHECK_MUT_BORROW";
const E0106 = "E0106_READONLY_PARAM_MUTATION";

/**
 * 本检查器报出的每个码的修复建议。台账 D113：原来是 `Record<string, string>`，查不到的码取到 `undefined`，CLI 打印“修复建议：undefined”。
 * 现在是封闭表：`diag` 的码参数限定为这张表的键（`FixCode`），报了表里没有的码是 `tsc` 错误（regress E19）；
 * 运行时 `check_file.ts` 的 `needFix` 再兜一层（动态拼出的码也不会静默带出 `undefined`）。
 */
const FIX = {
  [E0216]: "heap T 不能隐式脱壳进入 T 位置。请按借用或拆盒意图显式写 *p（只读）、mut *p（可变）或 own *p（拆盒），或把目标改成 heap T（按堆签名传）；存储跨越在每个位置都要显式。",
  [E0345]: "值的类型与该位置不兼容：改用正确类型的值；取切片或字符串视图写 .as_slice() / .as_str()，从 str 构造 String 写 String.from_str(s)；需要窄化或跨符号时显式写 .as<T>()；可空值先窄化。",
  [E0348]: "检查器推不出该表达式的类型（能力缺口）：给值加显式标注或拆开复合表达式；若属未放开特性则由门禁先拦。",
  [E0349]: "iter fn 调用不是值：只能直接作 `for ... in <iter-call>` 迭代源（或 |> 左端流源）；要取序列请用容器方法取视图。",
  [E0351]: "`?.` 只支持字段访问 `p?.field`，不能接调用：先判空再调——`if p != null { p.m(...) }`、`match p { null -> … some(q) -> q.m(...) }`，或 `(p ?? default).m(...)`。",
  [E0352]: "`fill` 把同一个值按位复制成 N 份，需要析构的元素会被析构 N 次：改成逐元素写法 `[2]S { S { … }, S { … } }`；或先建空容器再逐个放入；或换成可平凡复制的元素类型（泛型元素在定义处写 `<T: TrivialCopy>`）。",
  [E0109]: "该特性属 vNext/deferred 范围，MVP 门禁拦截：等待对应切片放开后再用。",
  [E0346]: "实参个数与签名不符：按签名补齐或删除实参。",
  [E0112]: "检查属性名与参数：@operator(op) 仅允许在 impl/trait 成员函数上标注 14 项白名单运算符且签名须符合规范（next/01 §1.8）。",
  [E0211]: "所有权转移须显式标注 own；复合赋值 op= 的关联 @operator(op) 接收者须为只读 self。",
  [E0301]: "弱柄 handle T 已内建 null（idx = u32::MAX），去掉 ?：写 handle T；可空主柄写 handle(own)? T。",
  [E0304]: "引用构造器不能源码直接嵌套，直接内层也不能是 T?：想要二级指针或可空值写命名字段包装（如 struct Cell { inner: heap T }）；可空指针写 heap? T。",
  [E0305]: "该泛型实参让被实例化类型出现引用构造器直接嵌套或直接内层为 T?；换用命名字段包装类型。",
  [E0306]: "p 已是 heap T，直接写 own p 即可，不必再包 new heap。",
  [E0307]: "new 只接受可构造头；weak/borrow/raw 请从已有引用派生，不能用 new。",
  [E0308]: "new(...) 选项按类型头白名单：当前只有 shared 头接受 level: u16（next/02 §6.4）；其他头删去选项括号。",
  [E0309]: "new stack 的唯一合法操作数是 [n]T { fill: v }：填充值必写，逐元素列表不合法；单对象用 val / var。",
  [E0310]: "new stack 元素须为 TrivialCopy 且不含视图（按位复制填充，帧出口零析构）：换标量 / 平凡聚合元素，或改用堆上 Vec。",
  [W0303]: "new stack 长度是编译期常量时栈数组更省：改写 var buf = [N]T { fill: v }。",
  [W0305]: "丢弃型 *e 没有任何效果：检查上一行末尾的二元乘法 * 是否被换行截断，或是否漏写了 = rhs；要把盒内容交出去写 foo(*p) / own *p。",
  [E0311]: "本行写出结果类型：给绑定加类型标注，或改用名义构造（T{…} / E.V(…) / 标量构造）。",
  [E0312]: "字面量没有任何类型约束：给绑定/形参/构造头写类型标注，或让对侧操作数带类型。",
  [E0313]: "字面量超出目标类型范围或不能被目标类型精确表示：换类型或换字面量。",
  [E0314]: "构造初始化项与构造头种类不符：记录写命名字段、变体按声明形态、数组按声明个数。",
  [E0315]: "该类型头不能用 T{…} 形式构造：str/String/void 等不可构造头请走相应 API。",
  [E0317]: "同一作用域或同一 (OwnerType, op, arity) / (Trait, OwnerType) 禁止重复声明；结构体的字段名与方法名共享成员命名空间，改其中一个名字。",
  [E0319]: "模式形状与变体声明不符：具名字段变体用 {…}、元组变体用 (…)、个数一致。",
  [E0337]: "match 必须穷尽：枚举覆盖全部变体、可空/结果覆盖两侧、bool 覆盖两值；不可枚举类型写通配 `_`。",
  [E0320]: "val 只接受不可反驳模式；可反驳模式改写 guard x is P else {…} 或 if x is P {…}。",
  [E0217]: "错误载荷必须 Tier-1（TrivialCopy∧Send、总宽 ≤8B，parent 与 String 字段经节点豁免）；换 String/标量。",
  [E0218]: "parent 字段类型必须是错误类型（AnyError 或具名 error）。",
  [E0501]: "禁通配符导入，写具名导入 import a.b.{x}；module 声明需要配对的 .jni/.jn 文件。",
  [E0335]: "TreeOnly 值（guard、冷 Fiber 及含它们的类型）只能留在树形存储：不要擦除进 heap dyn / gc dyn，也不要放进句柄载荷、gc 对象等非树宿主；长期持有时存 handle T，用时再 get()。",
  [E0203]: "视图是借用，不能存进堆上擦除载体：改用栈上 dyn 参数、泛型静态分派，或先用堆值装箱再擦除。",
  [E0205]: "堆闭包只允许 own/copy 捕获：借用捕获随宿主栈帧失效。改用 own（移入）或 copy（复制）捕获。",
  [E0336]: "非 void 函数与多行闭包的所有控制流出口必须显式 return expr。",
  [E0338]: "guard 的 else 块必须发散：以 return/raise/break/continue 或 never 调用等终止语句结束。",
  [E0339]: "该类型或接收者未声明此成员或方法：核对 surface/03 内建与 std 签名，或检查拼写与 impl 声明。",
  [E0340]: "sizeof/alignof 目标须具编译期静态定长布局（禁止 void/never/dyn）；typeid 目标禁止视图类型与含 ~brand 的类型。",
  [E0341]: "两个不同规范化类型键产生了相同的 64 位 type_id 指纹：重命名其中一个冲突类型或模块。",
  [E0342]: "消除 type 别名展开图或 const 常量依赖图中的循环引用。",
  [E0343]: "类型集别名（如 Int / Numeric）与内联并集（A | B）仅允许用于泛型类型形参约束位 <T: ...>，禁止直接用作值类型。",
  [E0344]: "const 初始值、[Expr]T 数组长度与 const 泛型实参必须为编译期可求值常量表达式（禁止运行期调用、除零、整数溢出或非负越界）。",
  [E0507]: "impl 方法的 requires 不得严于 trait 声明：删除新增前置条件或与 trait 保持一致。",
  [E0508]: "impl 方法的 ensures 必须蕴含 trait 声明：补齐 trait 的全部后置条件条款。",
  [E0511]: "impl Trait for Type 须提供 trait 要求的全部抽象方法（块内书写或类型自身方法签名全覆盖）。",
  [E0512]: "擦除为 dyn Trait / heap dyn Trait 前须先声明 `impl Trait for 该具体类型`（或由类型自身方法经空块 impl 盖章）。",
  [E0513]: "impl 须遵守包级孤儿规则（next/01 §1.4）：禁止为内建类型写固有 impl、禁止手写自动派生标记 trait、禁止在外部包同时为外部 trait 与外部类型写 impl。",
  [E0515]: "泛型类型实参不满足形参声明的 trait 约束或候选类型集约束（如 Range<T> 要求 T: Ord）：为该类型实现所需 trait 或换用集合内类型。",
  [E0516]: "impl 目标非法：须是名义头/元组/切片/数组/闭包/可空等完整类型，禁止 dyn/heap/shared 等引用构造器与 never/void。",
  [E0228]: "只有固有 impl 上的 `fn drop(own self) -> void` 是析构钩子（`pub` 不强制）：固有 impl 里把形状改成 `(own self) -> void`，或改名；trait 里和 `impl Trait for X` 里不能写 `drop`；自由函数 `drop` 不受限。",
  [E0517]: "drop impl 禁止特化：只能为不可实例化目标（非泛型，或目标的每个实参都是 impl 形参且互不相同，不要求顺序）写 impl drop。",
  [E0226]: "视图类型不得定义 drop 钩子——视图没有自己的资源要释放。泛型钩子类型不要以视图实参实例化，或把字段换成拥有值类型（如 String）。",
  [E0518]: "经类型头调用关联函数/常量时多个 impl 目标可匹配且无法唯一选定：改写目标模式使其不相交，或给出期望类型使返回类型只匹配一个 impl（如 `val w: W<i32> = W.mk()`），或经接收者分派。",

  [E0704]: "顶层 static 必须显式包装为 shared(mode) T、FiberLocal<T> 或 ThreadLocal<T>；编译期不可变常量请改用 const。",
  [E0706]: "禁止在 ThreadLocal 访问闭包或 @tls 借用存活期间跨越 .await 挂起点。",
  [E0713]: "ThreadLocal<T> 或 @tls 静态变量的载荷类型禁止含域绑定（DomainBound=yes，如 handle T）。",
  [E0106]: "只读 guard `borrow T`（`get()` 取出的、`borrow T` 形参）不能形成可写位置，也不能经 `mut` 授权写：要写就取写 guard（`get_mut()`），形参写成 `borrow(mut) T`；只读使用就去掉写操作。",
  [E0326]: "`rcheck` 围栏只产生读借用，不能写成 `borrow(mut) T`：把目标改成 `borrow T`；要修改对象，在围栏外走静态 `mut`（next/05 §5.1）。",
  [E0347]: FIX_E0347,
} as const satisfies Record<string, string>;
type FixCode = keyof typeof FIX;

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
const TYPE_KINDS = new Set([
  "TypeName", "TypeNullable", "TypeRef", "TypeBrand", "TypeArray", "TypeSlice", "TypeDyn", "TypeTuple", "TypeFn", "TypeResult", "TypeConstArg",
]);
const EXPR_KINDS = new Set([
  "LiteralExpr", "IdentExpr", "SelfExpr", "ResultExpr", "NullExpr", "OldExpr",
  "UnaryExpr", "OwnExpr", "BinaryExpr", "IsTestExpr", "DivergeExpr", "CallExpr",
  "IndexExpr", "FieldExpr", "OptChainExpr", "PropagateExpr", "AwaitExpr", "CastExpr",
  "CatchExpr", "IfExpr", "MatchExpr", "ClosureExpr", "ConstructExpr",
  "NewExpr", "ArrayLitExpr", "TupleExpr", "SpinExpr", "TypeQueryExpr", "ErrorExpr",
]);

const ALLOWED_OPERATORS = new Set([
  "+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>", "~", "==", "[]", "[]=",
]);
const BINARY_ARITH_BIT_OPS = new Set([
  "+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>",
]);
/**
 * TEMP(D169 / D172)：内建的非数值类型不开放二元算术 / 位 / 移位算符（next/01 §1.2 第 1 条第三类：这些算符只对数值标量、`bool` 的 `& | ^`、
 * `String + String` 内建拼接和用户 `@operator` 开放）。判的是：
 * - 具名类型：内建名义类型（`NOMINAL_BUILTIN_TYPES`：`Vec`、`String`、`SlotBuf`、`Range` 等）、`char`、`bool`、字符串族 `str` / `literal`、`void` / `never`；浮点 `f32` / `f64` 的 `& | ^ << >>`（D173）；
 * - 类型构造器（D172，next/10 表 1）：`[N]T`、`[]T`、元组、`T?`、`T ! E`、`dyn Trait`、`handle` / `borrow` 等引用构造器（`heap T` 由 `E0216` 管，不在此）。
 * 二元表达式、复合赋值、二元算符的右操作数三处共用这一个判定。
 * 退役：P-31 `P31-2` 让 decl_check 统一查询内建声明（`@operator` 白名单也由内建声明给出）后，本函数由统一查询取代，随之删除。
 */
function builtinLacksBinaryOp(t: TypeExpr, op: string): boolean {
  switch (t.kind) {
    case "TypeName": {
      const tname = nomName(t);
      if (tname === "String") return op !== "+";
      if (NOMINAL_BUILTIN_TYPES.has(tname) || tname === "char" || tname === "str" || tname === "literal" || tname === "void" || tname === "never") return true;
      if (tname === "bool") return op !== "&" && op !== "|" && op !== "^";
      // D173（P-31 v2 §3.2.1 浮点行）：`f32` / `f64` 只开放二元 `+ - * / %`，位运算与移位不开放（与类型集候选判定 `candOk` 一致）
      if (tname === "f32" || tname === "f64") return op === "&" || op === "|" || op === "^" || op === "<<" || op === ">>";
      return false;
    }
    case "TypeArray":
    case "TypeSlice":
    case "TypeTuple":
    case "TypeNullable":
    case "TypeResult":
    case "TypeDyn":
      return true;
    case "TypeRef":
      return t.ctor !== "heap";
    case "TypeFn":
      return true;
    default:
      return false; // TypeBrand / TypeConstArg 不是操作数
  }
}

// ---------------- 声明索引 ----------------

interface VariantInfo {
  readonly owner: EnumDecl | ErrorDecl;
  /** 属主类型的唯一名（`owner.name` 是声明名；同名异源的属主靠它区分，合成属主类型名节点时用它） */
  readonly ownerName: string;
  readonly variant: VariantDecl;
}
interface DeclIndex {
  readonly structs: Map<string, StructDecl>;
  readonly enums: Map<string, EnumDecl | ErrorDecl>;
  readonly onlyEnums: Map<string, EnumDecl>;
  readonly errors: Map<string, ErrorDecl>;
  readonly traits: Map<string, TraitDecl>;
  readonly variants: Map<string, VariantInfo>; // "Owner.V" 与裸 "V"
  readonly fns: Map<string, FnDecl>;
  readonly methods: Map<string, FnDecl>; // "Type.name"；impl Trait for Type 的方法登记在具体类型名下
  readonly methodImpls: Map<string, ImplDecl>; // "Type.name" → 贡献该方法的 impl 块（impl 层形参/约束的来源，R5-B11）
  readonly impls: Map<string, Set<string>>; // trait 名 → 已 impl 的具体类型名集（E0512 擦除关系）
  readonly customDrops: Set<string>;
  // ---- P-24/R8：impl 实体层（完整目标模式为一等键；上方 head 键仅作遗留兜底）----
  readonly implEntities: ImplEntity[];
  readonly memberCands: Map<string, ImplProvider[]>; // "${bucket}.${member}" → 提供者
  readonly memberAll: Map<string, ImplProvider[]>; // member → 全部提供者（重叠判定用）
  readonly opCands: Map<string, ImplProvider[]>; // "${bucket}.${op}.${arity}"
  readonly implConsts: Map<string, { entity: ImplEntity; decl: ConstDecl }[]>; // member → impl 常量提供者（P-24 §7 宿主实参路径）
  readonly explicitEq: Set<string>;
  readonly rawTypeAliases: Map<string, TypeAliasDecl>;
  readonly typeAliases: Map<string, TypeAliasDecl>; // ValueTypeAlias
  readonly typeSets: Map<string, readonly TypeExpr[]>; // TypeSetAlias（含内建 Int/UInt/Float/Numeric）：成员存完整类型（台账 D189，`W<i64> | i64` 的实例成员不丢实参）
  readonly constDecls: Map<string, ConstDecl>; // "NAME" 或 "Owner.NAME"
  readonly statics: Map<string, StaticDecl>; // 顶层 static（值位可解析，类型取其声明类型）
  /** 被检文件本模块声明的类型的唯一名：依赖图无环，蓝图不可用的外部模块不可能导出本模块的声明（设计 §10 裁定 3） */
  readonly localTypes: Set<string>;
  readonly typeQueryContext: TypeQueryContext;
}

function mkBuiltinTrait(name: string, fnName: string, hasSelf: boolean, otherSelf: boolean, retName: string): TraitDecl {
  const params: FnDecl["params"][number][] = [];
  if (hasSelf) {
    params.push({ kind: "Param", isSelf: true, mode: null, name: "self", type: null, default: null, span: OPAQUE_SPAN });
  }
  if (otherSelf) {
    params.push({
      kind: "Param",
      isSelf: false,
      mode: null,
      name: "other",
      type: { kind: "TypeName", path: ["Self"], segArgs: [[]], span: OPAQUE_SPAN },
      default: null,
      span: OPAQUE_SPAN,
    });
  }
  const fn: FnDecl = {
    kind: "FnDecl",
    attrs: [],
    vis: "pub",
    isIter: false,
    isAsync: false,
    name: fnName,
    typeParams: [],
    params,
    variadic: null,
    ret: {
      kind: "ReturnSpec",
      type: { kind: "TypeName", path: [retName], segArgs: [[]], span: OPAQUE_SPAN },
      error: null,
      span: OPAQUE_SPAN,
    },
    mask: null,
    contracts: [],
    body: null,
    span: OPAQUE_SPAN,
  };
  return {
    kind: "TraitDecl",
    vis: "pub",
    name,
    typeParams: [],
    members: [fn],
    span: OPAQUE_SPAN,
  };
}

function mkRangeStruct(name: string): StructDecl {
  const tType: TypeName = { kind: "TypeName", path: ["T"], segArgs: [[]], span: OPAQUE_SPAN };
  return {
    kind: "StructDecl",
    attrs: [],
    vis: "pub",
    name,
    typeParams: [{ kind: "TypeParam", name: "T", bounds: [{ kind: "TypeName", path: ["Ord"], segArgs: [[]], span: OPAQUE_SPAN }], span: OPAQUE_SPAN }],
    members: [
      { kind: "FieldDecl", vis: "pub", name: "start", type: tType, default: null, span: OPAQUE_SPAN },
      { kind: "FieldDecl", vis: "pub", name: "end", type: tType, default: null, span: OPAQUE_SPAN },
    ],
    span: OPAQUE_SPAN,
  };
}

export function expandAliasWithMap(
  t: TypeExpr,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
  seen: ReadonlySet<string> = new Set(),
): TypeExpr {
  const errSpec = (s: ErrorSpec): ErrorSpec => {
    const one = (n: TypeName): TypeName => {
      const x = expandAliasWithMap(n, typeAliases, seen);
      return x.kind === "TypeName" ? x : n;
    };
    if (s.kind === "ErrorSingle") return { ...s, target: one(s.target) };
    if (s.kind === "ErrorUnion") return { ...s, targets: s.targets.map(one) };
    return s;
  };
  switch (t.kind) {
    case "TypeName": {
      const name = nomName(t);
      // S5b0（S5 设计 §3.2）：全部路径段上的类型实参都展开，不只末段
      const segArgs = t.segArgs.map((sa) => sa.map((a) => expandAliasWithMap(a, typeAliases, seen)));
      const expandedArgs = segArgs[segArgs.length - 1] ?? [];
      // 别名按声明查：成员导入的 `AM`、模块限定的 `b.AM`、完整路径 `lib.b.AM` 指向同一个别名（写过身份的，路径全是“模块前缀 + 类型名”即是类型本身）
      const alias = t.path.length === 1 || (t.declKey !== undefined && t.declSegs === t.path.length) ? typeAliases.get(name) : undefined;
      if (alias !== undefined && !seen.has(name) && alias.targets.length === 1 && alias.typeParams.length === expandedArgs.length) {
        const nextSeen = new Set(seen);
        nextSeen.add(name);
        let body = alias.targets[0]!;
        if (alias.typeParams.length > 0) {
          body = substTypeParamsStatic(body, alias.typeParams, expandedArgs);
        }
        return expandAliasWithMap(body, typeAliases, nextSeen);
      }
      if (segArgs.every((sa, i) => sa.every((a, j) => a === t.segArgs[i]![j]))) return t;
      return { ...t, segArgs };
    }
    case "TypeDyn": {
      const target = expandAliasWithMap(t.target, typeAliases, seen);
      return target === t.target || target.kind !== "TypeName" ? t : { ...t, target };
    }
    case "TypeNullable":
      return { ...t, inner: expandAliasWithMap(t.inner, typeAliases, seen) };
    case "TypeRef":
      return { ...t, inner: expandAliasWithMap(t.inner, typeAliases, seen) };
    case "TypeArray":
    case "TypeSlice":
      return { ...t, elem: expandAliasWithMap(t.elem, typeAliases, seen) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => expandAliasWithMap(x, typeAliases, seen)) };
    case "TypeResult":
      return { ...t, ok: expandAliasWithMap(t.ok, typeAliases, seen), error: errSpec(t.error) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => expandAliasWithMap(p, typeAliases, seen)),
        ret: { ...t.ret, type: expandAliasWithMap(t.ret.type, typeAliases, seen), error: t.ret.error === null ? null : errSpec(t.ret.error) },
      };
    default:
      return t;
  }
}

function substTypeParamsStatic(t: TypeExpr, params: readonly TypeParam[], args: readonly TypeExpr[]): TypeExpr {
  if (params.length === 0 || args.length === 0) return t;
  switch (t.kind) {
    case "TypeName": {
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
        const ti = params.findIndex((p) => p.name === t.path[0]);
        if (ti >= 0 && args[ti] !== undefined) return args[ti];
      }
      return {
        ...t,
        segArgs: t.segArgs.map((sa) => sa.map((a) => substTypeParamsStatic(a, params, args))),
      };
    }
    case "TypeNullable":
      return { ...t, inner: substTypeParamsStatic(t.inner, params, args) };
    case "TypeRef":
      return { ...t, inner: substTypeParamsStatic(t.inner, params, args) };
    case "TypeArray": {
      const elem = substTypeParamsStatic(t.elem, params, args);
      const lenIdent = t.lenExpr?.kind === "IdentExpr" ? t.lenExpr.name : null;
      if (lenIdent !== null) {
        const ti = params.findIndex((p) => p.isConst && p.name === lenIdent);
        const ca0 = ti >= 0 ? args[ti] : undefined;
        if (ca0?.kind === "TypeConstArg") {
          // R3-B2：实参为另一常量形参名时 `len` 跟随新名（`N := M` 转发），否则 `compat` 比原文 `N`≠`M` 误拒
          // S5b0（S5 设计 §3.2“还要一起修的三处”第 2 条）：整数字面量实参统一写成十进制串（`0x10` → `16`）
          const litV = ca0.expr.kind === "LiteralExpr" && ca0.expr.litKind === "int" ? intLitValue(ca0.expr.value) : null;
          const litLen = litV !== null ? String(litV)
            : ca0.expr.kind === "LiteralExpr" ? ca0.expr.value
            : ca0.expr.kind === "IdentExpr" ? ca0.expr.name : t.len;
          return { ...t, len: litLen, lenExpr: ca0.expr, elem };
        }
        // R3-B2：`A<M>` 的 `M` 在类型实参位解析为 TypeName——常量形参名绑定同样要换名（否则 `h3` 的 `a.d` 保留 `[N]u8` 误拒）
        if (ca0?.kind === "TypeName" && ca0.path.length === 1) {
          const idE: Expr = { kind: "IdentExpr", name: ca0.path[0]!, span: ca0.span } as Expr;
          return { ...t, len: ca0.path[0]!, lenExpr: idE, elem };
        }
      }
      return { ...t, elem };
    }
    case "TypeSlice":
      return { ...t, elem: substTypeParamsStatic(t.elem, params, args) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => substTypeParamsStatic(x, params, args)) };
    case "TypeResult":
      return { ...t, ok: substTypeParamsStatic(t.ok, params, args) };
    case "TypeFn":
      // R9-M5：fn 类型形参位同样代入（`ap<T>(g: fn(T) -> usize, …)` 的 g 在 T := i32 下是 `fn(i32) -> usize`）
      return {
        ...t,
        params: t.params.map((x) => substTypeParamsStatic(x, params, args)),
        ret: t.ret !== null ? { ...t.ret, type: substTypeParamsStatic(t.ret.type, params, args) } : t.ret,
      };
    default:
      return t;
  }
}

function buildIndex(files: readonly ModuleFile[], pkgLabels?: ReadonlyMap<string, string>): DeclIndex {
  // 键 → 唯一名表（见 type_names.ts）。无 `module` 头的文件（被检文件的配对蓝图）与第一个文件同模块
  const headKey = files[0] !== undefined ? moduleKeyOf(files[0]) : moduleKeyOf({ module: null });
  const modKeyOf = (f: ModuleFile): string => modKeyIn(f, headKey);
  installNameTable(files, [], pkgLabels);
  /** 声明的唯一名：此后全部索引表（structs、enums、fns、`${宿主}.${成员}`……）都按它登记 */
  const U = (f: ModuleFile, name: string): string => unameOfKey(declKeyOfDecl(modKeyOf(f), name));
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl | ErrorDecl>();
  const onlyEnums = new Map<string, EnumDecl>();
  const errors = new Map<string, ErrorDecl>();
  const traits = new Map<string, TraitDecl>();
  const variants = new Map<string, VariantInfo>();
  const fns = new Map<string, FnDecl>();
  const methods = new Map<string, FnDecl>();
  const methodImpls = new Map<string, ImplDecl>();
  const impls = new Map<string, Set<string>>();
  const customDrops = new Set<string>();
  const explicitEq = new Set<string>();
  const rawTypeAliases = new Map<string, TypeAliasDecl>();
  const typeAliases = new Map<string, TypeAliasDecl>();
  const typeSets = new Map<string, readonly TypeExpr[]>(
    Object.entries(BUILTIN_TYPE_SET_ALIASES).map(([k, v]) => [k, v.map((n) => ({ kind: "TypeName", path: [n], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr))]),
  );
  const constDecls = new Map<string, ConstDecl>();
  const statics = new Map<string, StaticDecl>();
  const localTypes = new Set<string>();
  const pkgModPrefix = files[0]?.module !== null && files[0]?.module !== undefined
    ? `<main>::${files[0].module.path.join(".")}`
    : "<main>";
  const typeQueryContext: TypeQueryContext = {
    pkgModPrefix,
    pkgRootId: files[0]?.pkgId,
    structs,
    enums: onlyEnums,
    errors,
    resolveType: (t) => expandAliasWithMap(t, typeAliases),
  };
  const idx: DeclIndex = {
    structs,
    enums,
    onlyEnums,
    errors,
    traits,
    variants,
    fns,
    methods,
    methodImpls,
    impls,
    customDrops,
    implEntities: [],
    memberCands: new Map(),
    memberAll: new Map(),
    opCands: new Map(),
    implConsts: new Map(),
    explicitEq,
    rawTypeAliases,
    typeAliases,
    typeSets,
    constDecls,
    statics,
    localTypes,
    typeQueryContext,
  };
  idx.structs.set("Range", mkRangeStruct("Range"));
  idx.structs.set("RangeInclusive", mkRangeStruct("RangeInclusive"));
  idx.traits.set("Eq", mkBuiltinTrait("Eq", "eq", true, true, "bool"));
  idx.traits.set("Ord", mkBuiltinTrait("Ord", "cmp", true, true, "Ordering"));
  idx.traits.set("Hash", mkBuiltinTrait("Hash", "hash", true, false, "u64"));
  idx.traits.set("Default", mkBuiltinTrait("Default", "default", false, false, "Self"));
  idx.traits.set("Clone", mkBuiltinTrait("Clone", "clone", true, false, "Self"));
  const ordDecl: EnumDecl = {
    kind: "EnumDecl",
    vis: "pub",
    name: "Ordering",
    typeParams: [],
    variants: ["Less", "Equal", "Greater"].map((vn) => ({
      kind: "VariantDecl",
      name: vn,
      tuplePayload: null,
      recordPayload: null,
      message: null,
      span: OPAQUE_SPAN,
    })),
    span: OPAQUE_SPAN,
  };
  idx.enums.set("Ordering", ordDecl);
  idx.onlyEnums.set("Ordering", ordDecl);
  for (const v of ordDecl.variants) idx.variants.set(`Ordering.${v.name}`, { owner: ordDecl, ownerName: "Ordering", variant: v });
  const faultCodeDecl: EnumDecl = {
    kind: "EnumDecl",
    vis: "pub",
    name: "FaultCode",
    typeParams: [],
    variants: FAULT_CODE_VARIANTS.map((vn) => ({
      kind: "VariantDecl",
      name: vn,
      tuplePayload: null,
      recordPayload: null,
      message: null,
      span: OPAQUE_SPAN,
    })),
    span: OPAQUE_SPAN,
  };
  idx.enums.set("FaultCode", faultCodeDecl);
  idx.onlyEnums.set("FaultCode", faultCodeDecl);
  for (const v of faultCodeDecl.variants) idx.variants.set(`FaultCode.${v.name}`, { owner: faultCodeDecl, ownerName: "FaultCode", variant: v });
  const slotPutDecl: EnumDecl = {
    kind: "EnumDecl",
    vis: "pub",
    name: "SlotPut",
    typeParams: [{ kind: "TypeParam", name: "T", bounds: [], span: OPAQUE_SPAN }],
    variants: [
      {
        kind: "VariantDecl",
        name: "Placed",
        tuplePayload: [ISIZE],
        recordPayload: null,
        message: null,
        span: OPAQUE_SPAN,
      },
      {
        kind: "VariantDecl",
        name: "Full",
        tuplePayload: [{ kind: "TypeName", path: ["T"], segArgs: [[]], span: OPAQUE_SPAN }],
        recordPayload: null,
        message: null,
        span: OPAQUE_SPAN,
      },
    ],
    span: OPAQUE_SPAN,
  };
  idx.enums.set("SlotPut", slotPutDecl);
  idx.onlyEnums.set("SlotPut", slotPutDecl);
  for (const v of slotPutDecl.variants) idx.variants.set(`SlotPut.${v.name}`, { owner: slotPutDecl, ownerName: "SlotPut", variant: v });
  for (const err of BUILTIN_ERRORS_ACTIVE) {
    const ed: ErrorDecl = {
      kind: "ErrorDecl",
      vis: "pub",
      name: err.name,
      variants: err.variants.map((vn) => ({
        kind: "VariantDecl",
        name: vn,
        tuplePayload: null,
        recordPayload: null,
        message: null,
        span: OPAQUE_SPAN,
      })),
      span: OPAQUE_SPAN,
    };
    idx.enums.set(err.name, ed);
    idx.errors.set(err.name, ed);
    for (const v of ed.variants) idx.variants.set(`${err.name}.${v.name}`, { owner: ed, ownerName: err.name, variant: v });
  }
  for (const f of files) {
    const isLocalFile = modKeyOf(f) === headKey;
    for (const d of f.items) {
      if (isLocalFile && (d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl" || d.kind === "TraitDecl") && !PRELUDE_BUILTIN_NAMES.has(d.name)) {
        idx.localTypes.add(U(f, d.name));
      }
      if (d.kind === "StructDecl") {
        idx.structs.set(U(f, d.name), d);
        for (const m of d.members) {
          if (m.kind === "ConstDecl") idx.constDecls.set(`${U(f, d.name)}.${m.name}`, m);
        }
      } else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
        const un = U(f, d.name);
        idx.enums.set(un, d);
        if (d.kind === "EnumDecl") idx.onlyEnums.set(un, d);
        else idx.errors.set(un, d);
        for (const v of d.variants) {
          idx.variants.set(`${un}.${v.name}`, { owner: d, ownerName: un, variant: v });
          if (!idx.variants.has(v.name)) idx.variants.set(v.name, { owner: d, ownerName: un, variant: v });
        }
      } else if (d.kind === "TraitDecl") {
        idx.traits.set(U(f, d.name), d);
      } else if (d.kind === "FnDecl") {
        idx.fns.set(U(f, d.name), d);
      } else if (d.kind === "TypeAliasDecl") {
        idx.rawTypeAliases.set(U(f, d.name), d);
      } else if (d.kind === "ConstDecl") {
        idx.constDecls.set(U(f, d.name), d);
      } else if (d.kind === "StaticDecl") {
        idx.statics.set(U(f, d.name), d);
      } else if (d.kind === "ImplDecl") {
        // S1.3：impl Trait for Type 的方法归在具体类型名下（与 desugar implOwner 同口径）；目标节点上的身份键随合成节点带过去
        const ownerT = d.forType ?? ({ kind: "TypeName", path: d.target.path, segArgs: d.target.segArgs, declKey: d.target.declKey, declSegs: d.target.declSegs } as TypeExpr);
        const owner = ownerT.kind === "TypeName" ? nomName(ownerT) : nomName(d.target);
        for (const m of d.members) {
          if (m.kind === "ConstDecl") {
            idx.constDecls.set(`${owner}.${m.name}`, m);
          } else if (m.kind === "FnDecl") {
            idx.methods.set(`${owner}.${m.name}`, m);
            idx.methodImpls.set(`${owner}.${m.name}`, d);
            if (isDropHook(m, hostOfImpl(d))) idx.customDrops.add(owner);
          }
        }
        // E0512：impl 关系登记（仅 `impl Trait for Type`；裸 `impl Type` 不是 trait 实现）
        if (d.forType !== null) {
          const key = nomName(d.target);
          if (!idx.impls.has(key)) idx.impls.set(key, new Set());
          idx.impls.get(key)!.add(owner);
          if (key === "Eq") idx.explicitEq.add(owner);
        }
      }
    }
  }
  // 分类 TypeAliasDecl：ValueTypeAlias vs TypeSetAlias（P-17 §2.2）
  const resolveTypeSet = (name: string, visiting: Set<string>): readonly TypeExpr[] | null => {
    if (idx.typeSets.has(name)) return idx.typeSets.get(name)!;
    if (visiting.has(name)) return null;
    const decl = idx.rawTypeAliases.get(name);
    if (decl === undefined) return null;
    visiting.add(name);
    if (decl.targets.length > 1) {
      // 成员按完整类型存（台账 D189）：`type S = W<i64> | i64` 的实例成员 `W<i64>` 不再被丢掉（原来只收无实参的裸名）
      const members = new Map<string, TypeExpr>();
      const nameTe = (n: string): TypeExpr => ({ kind: "TypeName", path: [n], segArgs: [[]], span: OPAQUE_SPAN }) as TypeExpr;
      for (const ut of decl.targets) {
        if (ut.kind === "TypeName" && ut.path.length === 1 && (ut.segArgs[0]?.length ?? 0) === 0) {
          const bName = nomName(ut);
          const sub = resolveTypeSet(bName, visiting);
          if (sub !== null) {
            for (const s of sub) members.set(keyOf(s), s);
          } else {
            const valAlias = idx.rawTypeAliases.get(bName);
            const m = valAlias && valAlias.targets.length === 1 && valAlias.targets[0]!.kind === "TypeName" ? nameTe(nomName(valAlias.targets[0]!)) : nameTe(bName);
            members.set(keyOf(m), m);
          }
        } else {
          members.set(keyOf(ut), ut);
        }
      }
      const list = [...members.values()];
      idx.typeSets.set(name, list);
      return list;
    }
    const singleTarget = decl.targets[0];
    if (singleTarget !== undefined && singleTarget.kind === "TypeName" && singleTarget.path.length === 1 && (singleTarget.segArgs[0]?.length ?? 0) === 0) {
      const sub = resolveTypeSet(nomName(singleTarget), visiting);
      if (sub !== null) {
        idx.typeSets.set(name, sub);
        return sub;
      }
    }
    return null;
  };
  for (const name of idx.rawTypeAliases.keys()) {
    const asSet = resolveTypeSet(name, new Set());
    if (asSet === null) {
      idx.typeAliases.set(name, idx.rawTypeAliases.get(name)!);
    }
  }
  // P-24/R8：impl 实体表——每个 impl 解析为完整目标模式；提供者含 trait 默认织入，
  // 织入时固有 impl 覆盖即不登记（P-24 §10.8 固有方法优先于 trait 默认）。
  {
    for (const f of files) {
      for (const d of f.items) {
        if (d.kind !== "ImplDecl") continue;
        const ownerT = d.forType ?? ({ kind: "TypeName", path: d.target.path, segArgs: d.target.segArgs, declKey: d.target.declKey, declSegs: d.target.declSegs } as TypeExpr);
        const tpSet = new Set(d.typeParams.map((tp) => tp.name));
        const knownHead = (n: string): boolean =>
          SCALARS.has(n) || n === "str" || n === "String" || n === "bool" || n === "literal" || n === "void" || n === "never" ||
          idx.structs.has(n) || idx.onlyEnums.has(n) || idx.errors.has(n) || idx.typeAliases.has(n) || idx.constDecls.has(n);
        const implicit = new Set<string>();
        const target = patOfType(ownerT, tpSet, idx.typeAliases, knownHead, implicit);
        // P-24 IT-1(b)/IT-3：目标里的名字必须是已声明的 impl 形参或可见类型——
        // 撤销隐式绑定（`impl Gb<T>` 未声明 T 不再是 `impl<T> Gb<T>` 简写，报 E0516）；
        // impl<…> 声明了未在目标出现的形参，或目标含关联类型投影 → malformed
        let malformed: string | null = implicit.size > 0
          ? `目标含未声明的形参名 \`${[...implicit].join("、")}\`（须写在 impl<…> 中，P-24 IT-1(b)）`
          : null;
        {
          const used = new Set<string>();
          const walkP = (p: ImplPat): void => {
            if (p.k === "p") used.add(p.name);
            for (const key of ["args", "items", "params"] as const) {
              const sub = (p as unknown as Record<string, unknown>)[key];
              if (Array.isArray(sub)) for (const s of sub) {
                if (s !== null && typeof s === "object" && "k" in s) {
                  if ((s as { k: string }).k === "c") {
                    const c = s as { s: string; bind: boolean };
                    if (c.bind) used.add(c.s);
                  } else walkP(s as ImplPat);
                }
              }
            }
            for (const key of ["elem", "inner", "ret"] as const) {
              const sub = (p as unknown as Record<string, unknown>)[key];
              if (sub !== null && typeof sub === "object" && "k" in (sub as object)) walkP(sub as ImplPat);
            }
          };
          walkP(target);
          if (target.k === "arr" && target.bindLen) used.add(target.len);
          const unused = [...tpSet].filter((n) => !used.has(n));
          if (malformed === null && unused.length > 0) malformed = `impl 形参 \`${unused.join("、")}\` 未出现在目标中`;
          if (malformed === null) {
            const hasProj = (t: TypeExpr): boolean => {
              if (t.kind === "TypeName" && t.path.length > 1 && (tpSet.has(t.path[0]!) || !knownHead(nomName(t)))) return true;
              const sa = (t as unknown as { segArgs?: readonly (readonly TypeExpr[])[] }).segArgs ?? [];
              for (const s of sa) for (const a of s) if (hasProj(a)) return true;
              const rec = t as unknown as Record<string, unknown>;
              for (const k of ["inner", "elem", "ok", "error"] as const) {
                const sub = rec[k];
                if (sub !== null && typeof sub === "object" && "kind" in (sub as object) && hasProj(sub as TypeExpr)) return true;
              }
              for (const k of ["items", "params", "targets"] as const) {
                const sub = rec[k];
                if (Array.isArray(sub)) for (const a of sub) {
                  if (a !== null && typeof a === "object" && "kind" in (a as object) && hasProj(a as TypeExpr)) return true;
                }
              }
              return false;
            };
            if (hasProj(ownerT)) malformed = "目标含关联类型投影";
          }
        }
        idx.implEntities.push({
          id: idx.implEntities.length,
          decl: d,
          target,
          head: patBucket(target),
          tps: [...d.typeParams.map((tp) => tp.name), ...implicit],
          malformed,
          trait: d.forType !== null ? nomName(d.target) : null,
          forType: ownerT,
        });
      }
    }
    const pushP = (m: Map<string, ImplProvider[]>, k: string, p: ImplProvider): void => {
      let l = m.get(k);
      if (l === undefined) { l = []; m.set(k, l); }
      l.push(p);
    };
    const inherentCover = (e: ImplEntity, mem: string): FnDecl | null => {
      for (const h of idx.implEntities) {
        if (h.trait !== null || h.id === e.id) continue;
        const hm = h.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem);
        if (hm === undefined) continue;
        if (matchPat(h.target, e.forType, new Map(), new Set(h.tps), idx.typeAliases)) return hm;
      }
      return null;
    };
    /** 提供者的算符串：读法只有 `core/operator_attr.ts` 一处（台账 D192：impl 方法的算符属性随它实现的 trait 成员；织入的默认体就是 trait 成员自己） */
    const opOfProv = (p: ImplProvider): string | null =>
      operatorOf(p.fn, p.viaDefault || p.entity.trait === null ? null : traitMemberOf(idx.traits.get(p.entity.trait), p.fn));
    // 用户算符调用统一判定设计卡 §3.1：提供者统一登记——每个 impl 实体先求提供者列表（① impl 写出的成员；③ trait 默认体，
    // 被固有方法覆盖的除外，next/01 §1.5 IT-4 提供者次序），再由同一段写成员表与算符表；默认体的 `@operator` 同样是算符提供者（用户裁定 R6）
    for (const e of idx.implEntities) {
      const owner = e.forType.kind === "TypeName" ? nomName(e.forType) : nomName(e.decl.target);
      const provs: ImplProvider[] = [];
      const ownFns = new Set<string>();
      for (const m of e.decl.members) {
        if (m.kind !== "FnDecl") continue;
        ownFns.add(m.name);
        provs.push({ entity: e, fn: m, viaDefault: false });
      }
      if (e.malformed === null && e.trait !== null) {
        const tr = idx.traits.get(e.trait);
        if (tr !== undefined) {
          for (const tm of tr.members) {
            if (tm.kind !== "FnDecl" || tm.body === null || ownFns.has(tm.name)) continue;
            if (inherentCover(e, tm.name) !== null) continue;
            provs.push({ entity: e, fn: tm, viaDefault: true });
          }
        }
      }
      // IT-8：类型头上任一实例显式提供 `==`（含织入的默认体），全族不再自动合成 Eq / Hash（next/01 §1.2 规则 1）
      for (const p of provs) if (opOfProv(p) === "==" && p.fn.params.length === 2) idx.explicitEq.add(owner);
      if (e.malformed !== null) continue; // P-24：非法目标 impl 不注册提供者（声明处 E0516 收口）
      for (const m of e.decl.members) {
        if (m.kind !== "ConstDecl") continue;
        const l = idx.implConsts.get(m.name) ?? [];
        l.push({ entity: e, decl: m });
        idx.implConsts.set(m.name, l);
      }
      for (const p of provs) {
        pushP(idx.memberCands, `${e.head}.${p.fn.name}`, p);
        pushP(idx.memberAll, p.fn.name, p);
        const op = opOfProv(p);
        if (op !== null) pushP(idx.opCands, `${e.head}.${op}.${p.fn.params.length}`, p);
      }
    }
  }
  return idx;
}

// ============================================================================
// P-24 / R8：impl 实体层——完整目标模式 + 匹配/合一 + 提供者解析
// 方法/算符/drop/关联函数一律按 impl 实体分派；head 键仅作分桶粗筛。
// ============================================================================

export type ImplPatArg =
  | { readonly k: "p"; readonly name: string }
  | { readonly k: "c"; readonly s: string; readonly bind: boolean }
  | ImplPat;
export type ImplPat =
  | { readonly k: "p"; readonly name: string }
  | { readonly k: "t"; readonly name: string; readonly args: readonly ImplPatArg[] }
  | { readonly k: "arr"; readonly len: string; readonly bindLen: boolean; readonly elem: ImplPat }
  | { readonly k: "slice"; readonly elem: ImplPat }
  | { readonly k: "tup"; readonly items: readonly ImplPat[] }
  | { readonly k: "nul"; readonly inner: ImplPat }
  | { readonly k: "ref"; readonly ctor: string; readonly inner: ImplPat }
  | { readonly k: "fn"; readonly params: readonly ImplPat[]; readonly ret: ImplPat | null }
  | { readonly k: "oth"; readonly s: string };

interface ImplEntity {
  readonly id: number;
  readonly decl: ImplDecl;
  readonly target: ImplPat;
  readonly head: string;
  readonly tps: readonly string[];
  readonly trait: string | null;
  /** trait impl 目标 TypeExpr（forType）；固有 impl 为裸 target 的 TypeName 形态 */
  readonly forType: TypeExpr;
  /** P-24 IT-2/IT-3：目标含未声明名/投影或 impl 形参未出现在目标 → malformed，不注册提供者 */
  readonly malformed: string | null;
}

interface ImplProvider {
  readonly entity: ImplEntity;
  readonly fn: FnDecl;
  readonly viaDefault: boolean;
}

/** 目标模式中的变量名集（`{k:"p"}` 与可绑常量位）——impl 形参是模式变量时缺绑定即未定；
    非变量名（`impl W<i32>` 派生的 `i32`）由运行期 tpPos 取节点实参回退 */
function patVarsOf(p: ImplPat | ImplPatArg, acc: Set<string> = new Set()): Set<string> {
  if (p.k === "p") acc.add(p.name);
  else if (p.k === "c" && p.bind === true) acc.add(p.s);
  else if (p.k === "t") for (const a of p.args) patVarsOf(a, acc);
  else if (p.k === "arr") { patVarsOf(p.elem, acc); if (p.bindLen) acc.add(p.len); }
  else if (p.k === "slice") patVarsOf(p.elem, acc);
  else if (p.k === "tup") for (const a of p.items) patVarsOf(a, acc);
  else if (p.k === "nul" || p.k === "ref") patVarsOf(p.inner, acc);
  else if (p.k === "fn") { for (const a of p.params) patVarsOf(a, acc); if (p.ret !== null) patVarsOf(p.ret, acc); }
  return acc;
}

const normHead = (n: string): string => (n === "isize" ? "i64" : n === "usize" ? "u64" : n);

function constKeyOf(a: TypeExpr | undefined, tpNames: ReadonlySet<string>): { s: string; bind: boolean } {
  if (a === undefined) return { s: "?", bind: false };
  if (a.kind === "TypeConstArg") {
    const x = a.expr;
    if (x.kind === "LiteralExpr") return { s: `#${x.value}`, bind: false };
    if (x.kind === "IdentExpr") return { s: x.name, bind: tpNames.has(x.name) };
    return { s: `expr:${keyOf(x)}`, bind: false };
  }
  if (a.kind === "TypeName" && a.path.length === 1 && (a.segArgs[0]?.length ?? 0) === 0) {
    const n = a.path[0]!;
    return { s: n, bind: tpNames.has(n) };
  }
  return { s: `ty:${keyOf(a)}`, bind: false };
}

/** impl 目标里可辨认的具体名（标量/声明头/别名）：非此即未声明名（P-24 IT-1(b) → E0516） */
type KnownName = (n: string) => boolean;

export function patOfType(
  t: TypeExpr,
  tpNames: ReadonlySet<string>,
  aliases: ReadonlyMap<string, TypeAliasDecl>,
  known?: KnownName,
  implicitOut?: Set<string>,
): ImplPat {
  const x = expandAliasWithMap(t, aliases) ?? t;
  const asVar = (n: string): boolean => {
    if (tpNames.has(n)) return true;
    if (known !== undefined && !known(n)) {
      implicitOut?.add(n);
      return true;
    }
    return false;
  };
  switch (x.kind) {
    case "TypeName": {
      const n = nomName(x);
      const args = lastTypeArgs(x);
      if (args.length === 0 && asVar(n)) return { k: "p", name: n };
      return {
        k: "t", name: normHead(n),
        args: args.map((a) => {
          if (a.kind !== "TypeConstArg") return patOfType(a, tpNames, aliases, known, implicitOut);
          const ck = constKeyOf(a, tpNames);
          // 常量位的未声明名同样是 IT-1(b) 违例（已声明形参走 bind，已知常量名不算）
          if (!ck.bind && known !== undefined && a.expr.kind === "IdentExpr" && !known(a.expr.name)) implicitOut?.add(a.expr.name);
          return { k: "c", ...ck };
        }),
      };
    }
    case "TypeArray": {
      // 长度位只有标识符形才可绑定（`[N]u8` 的 N）；`[2]u8` 的数字字面量是常量长度，不是绑定名
      const lenIdent = x.lenExpr === undefined ? x.len : x.lenExpr.kind === "IdentExpr" ? x.lenExpr.name : null;
      const bindLen =
        lenIdent !== null &&
        (tpNames.has(lenIdent) ||
          (known !== undefined && /^[A-Za-z_]/.test(lenIdent) && !known(lenIdent) && (implicitOut?.add(lenIdent), true)));
      return {
        k: "arr",
        len: bindLen ? lenIdent : x.lenExpr !== undefined ? `expr:${keyOf(x.lenExpr)}` : x.len,
        bindLen,
        elem: patOfType(x.elem, tpNames, aliases, known, implicitOut),
      };
    }
    case "TypeSlice":
      return { k: "slice", elem: patOfType(x.elem, tpNames, aliases, known, implicitOut) };
    case "TypeTuple":
      return { k: "tup", items: x.items.map((i) => patOfType(i, tpNames, aliases, known, implicitOut)) };
    case "TypeNullable":
      return { k: "nul", inner: patOfType(x.inner, tpNames, aliases, known, implicitOut) };
    case "TypeRef":
      return { k: "ref", ctor: x.ctor, inner: patOfType(x.inner, tpNames, aliases, known, implicitOut) };
    case "TypeFn":
      return {
        k: "fn",
        params: x.params.map((p) => patOfType(p, tpNames, aliases, known, implicitOut)),
        ret: x.ret !== null ? patOfType(x.ret.type, tpNames, aliases, known, implicitOut) : null,
      };
    default:
      return { k: "oth", s: keyOf(x) };
  }
}

function patBucket(p: ImplPat): string {
  switch (p.k) {
    case "t": return p.name;
    case "slice": return "[]T";
    case "arr": return "[N]T";
    case "fn": return "fn";
    case "nul": case "ref": return patBucket(p.inner);
    default: return "*";
  }
}

export function serPat(p: ImplPat | ImplPatArg): string {
  switch (p.k) {
    case "p": return `?${p.name}`;
    case "c": return `#${p.s}`;
    case "t": return p.args.length === 0 ? p.name : `${p.name}<${p.args.map(serPat).join(",")}>`;
    case "arr": return `[${p.len}]${serPat(p.elem)}`;
    case "slice": return `[]${serPat(p.elem)}`;
    case "tup": return `(${p.items.map(serPat).join(",")})`;
    case "nul": return `${serPat(p.inner)}?`;
    case "ref": return `${p.ctor} ${serPat(p.inner)}`;
    case "fn": return `fn(${p.params.map(serPat).join(",")})->${p.ret !== null ? serPat(p.ret) : "void"}`;
    case "oth": return `~${p.s}`;
  }
}

/** 目标模式匹配：pat 形参位绑定到 ty 的具体 TypeExpr；aliases 展开 ty 侧别名 */
function matchPat(
  pat: ImplPat,
  ty: TypeExpr,
  env: Map<string, TypeExpr>,
  tpNames: ReadonlySet<string>,
  aliases: ReadonlyMap<string, TypeAliasDecl>,
): boolean {
  const x = expandAliasWithMap(ty, aliases) ?? ty;
  if (pat.k === "p") {
    const prev = env.get(pat.name);
    if (prev !== undefined) return keyOf(prev) === keyOf(x);
    env.set(pat.name, x);
    return true;
  }
  switch (pat.k) {
    case "t": {
      if (x.kind !== "TypeName") return false;
      if (normHead(nomName(x)) !== pat.name) return false;
      const xs = lastTypeArgs(x);
      if (xs.length !== pat.args.length) return false;
      for (let i = 0; i < pat.args.length; i++) {
        const pa = pat.args[i]!, xa = xs[i]!;
        if (pa.k === "c") {
          if (pa.bind) {
            const prevC = env.get(pa.s);
            if (prevC !== undefined) { if (keyOf(prevC) !== keyOf(xa)) return false; continue; }
            env.set(pa.s, xa);
            continue;
          }
          const k = constKeyOf(xa, tpNames);
          if (k.s !== pa.s || k.bind) return false;
          continue;
        }
        if (pa.k === "p") {
          const prev = env.get(pa.name);
          if (prev !== undefined) { if (keyOf(prev) !== keyOf(xa)) return false; continue; }
          env.set(pa.name, xa);
          continue;
        }
        if (!matchPat(pa, xa, env, tpNames, aliases)) return false;
      }
      return true;
    }
    case "arr": {
      if (x.kind !== "TypeArray") return false;
      if (pat.bindLen) env.set(pat.len, xa_lenOf(x));
      else {
        const xl = x.lenExpr !== undefined ? `expr:${keyOf(x.lenExpr)}` : x.len;
        if (xl !== pat.len) return false;
      }
      return matchPat(pat.elem, x.elem, env, tpNames, aliases);
    }
    case "slice": return x.kind === "TypeSlice" && matchPat(pat.elem, x.elem, env, tpNames, aliases);
    case "tup": {
      if (x.kind !== "TypeTuple" || x.items.length !== pat.items.length) return false;
      return pat.items.every((it, i) => matchPat(it, x.items[i]!, env, tpNames, aliases));
    }
    case "nul": return x.kind === "TypeNullable" && matchPat(pat.inner, x.inner, env, tpNames, aliases);
    case "ref": return x.kind === "TypeRef" && x.ctor === pat.ctor && matchPat(pat.inner, x.inner, env, tpNames, aliases);
    case "fn": {
      if (x.kind !== "TypeFn" || x.params.length !== pat.params.length) return false;
      if (!pat.params.every((pp, i) => matchPat(pp, x.params[i]!, env, tpNames, aliases))) return false;
      if (pat.ret !== null) return matchPat(pat.ret, x.ret.type, env, tpNames, aliases);
      return true;
    }
    default:
      return keyOf(x) === pat.s;
  }
}

function xa_lenOf(x: Extract<TypeExpr, { kind: "TypeArray" }>): TypeExpr {
  return { kind: "TypeName", path: [x.len], segArgs: [[]], span: x.span } as TypeExpr;
}

/** 模式对模式合一（双侧变量位都可绑；用于 E0317 重叠判定） */
function unifyPat(
  a: ImplPatArg,
  b: ImplPatArg,
  env: Map<string, ImplPatArg>,
): boolean {
  if (a.k === "p") { const p = env.get(`L${a.name}`); if (p !== undefined) return patEq(p, b); env.set(`L${a.name}`, b); return true; }
  if (b.k === "p") { const p = env.get(`R${b.name}`); if (p !== undefined) return patEq(a, p); env.set(`R${b.name}`, a); return true; }
  if (a.k === "c" || b.k === "c") {
    if (a.k === "c" && a.bind) { env.set(`LC${a.s}`, b); return true; }
    if (b.k === "c" && b.bind) { env.set(`RC${b.s}`, a); return true; }
    return a.k === "c" && b.k === "c" && a.s === b.s;
  }
  if (a.k !== b.k) return false;
  switch (a.k) {
    case "t": {
      const bb = b as { k: "t"; name: string; args: readonly ImplPatArg[] };
      return a.name === bb.name && a.args.length === bb.args.length && a.args.every((x, i) => unifyPat(x, bb.args[i]!, env));
    }
    case "arr": {
      const bb = b as { k: "arr"; len: string; bindLen: boolean; elem: ImplPat };
      const lenOk = a.bindLen || bb.bindLen || a.len === bb.len;
      return lenOk && unifyPat(a.elem, bb.elem, env);
    }
    case "slice": return unifyPat(a.elem, (b as { elem: ImplPat }).elem, env);
    case "tup": {
      const bb = b as { items: readonly ImplPat[] };
      return a.items.length === bb.items.length && a.items.every((x, i) => unifyPat(x, bb.items[i]!, env));
    }
    case "nul": return unifyPat(a.inner, (b as { inner: ImplPat }).inner, env);
    case "ref": {
      const bb = b as { ctor: string; inner: ImplPat };
      return a.ctor === bb.ctor && unifyPat(a.inner, bb.inner, env);
    }
    case "fn": {
      const bb = b as { params: readonly ImplPat[]; ret: ImplPat | null };
      return a.params.length === bb.params.length && a.params.every((x, i) => unifyPat(x, bb.params[i]!, env)) &&
        (a.ret === null || bb.ret === null || unifyPat(a.ret, bb.ret, env));
    }
    default: return a.k === "oth" && b.k === "oth" && a.s === b.s;
  }
}

function patEq(a: ImplPatArg, b: ImplPatArg): boolean {
  return serPat(a as ImplPat) === serPat(b as ImplPat);
}

function implIdOf(e: ImplEntity): string {
  return `${e.trait ?? ""}|${serPat(e.target)}`;
}

/** 接收者 TypeExpr 的分桶键（与 patBucket 同口径） */
function recvBucketOf(t: TypeExpr, aliases: ReadonlyMap<string, TypeAliasDecl>): string | null {
  const x = expandAliasWithMap(t, aliases) ?? t;
  switch (x.kind) {
    case "TypeName": return normHead(nomName(x));
    case "TypeSlice": return "[]T";
    case "TypeArray": return "[N]T";
    case "TypeFn": return "fn";
    case "TypeNullable": return recvBucketOf(x.inner, aliases);
    case "TypeRef": return recvBucketOf(x.inner, aliases);
    default: return null;
  }
}

/**
 * 类型集候选集（用户算符调用统一判定设计卡 §3.6）：键是规范化候选的身份键（next/01 §3.3 `CanonicalTypeKey`），值是完整类型。
 * 名字视图 `candHeads` 与旧表示（类型头名集合）逐元素相同，非算符消费方经它取名字（台账 D189 待改按完整类型判）。
 */
type CandSet = ReadonlyMap<string, TypeExpr>;
function candHeads(cs: CandSet): ReadonlySet<string> {
  return new Set([...cs.values()].map(typeHeadName));
}
/** 候选集的完整类型列表（台账 D189：判 trait 满足、实参准入、成员存在都按完整类型，不按头名重建） */
function candTypes(cs: CandSet): readonly TypeExpr[] {
  return [...cs.values()];
}
function candHeadsOpt<N extends null | undefined>(cs: CandSet | N): ReadonlySet<string> | N {
  return cs === null || cs === undefined ? (cs as N) : candHeads(cs);
}

/** 用户算符调用的分类（用户算符调用统一判定设计卡 §3.3） */
type OpResolution =
  | { readonly k: "user"; readonly fn: FnDecl; readonly params: readonly (TypeExpr | null)[]; readonly ret: TypeExpr | null }
  | { readonly k: "declBad" }
  | { readonly k: "missing"; readonly recv: TypeExpr; readonly why: "none" | "inst" | "bound" | "tp" }
  | { readonly k: "tpOk" }
  | { readonly k: "builtin"; readonly recv: TypeExpr }
  | { readonly k: "opaque" };

/** 提供者表的键：成员名，或 `(算符, 元数)`（用户算符调用统一判定设计卡 §3.2） */
type ProvKey = { readonly kind: "member"; readonly name: string } | { readonly kind: "op"; readonly op: string; readonly arity: number };

/**
 * impl 提供者选择的唯一入口（设计卡 §3.2）：分桶粗筛（接收者桶与 `*` 桶）+ 完整目标模式匹配；非默认提供者优先（P-24 §10.8，
 * next/01 §1.5 IT-4 提供者次序）。方法调用与用户算符共用，成员表 `memberCands` 与算符表 `opCands` 由同一段登记写入。
 */
function pickProvider(
  idx: DeclIndex,
  key: ProvKey,
  recvTy: TypeExpr,
): { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> } | null {
  const b = recvBucketOf(recvTy, idx.typeAliases);
  const table = key.kind === "member" ? idx.memberCands : idx.opCands;
  const suffix = key.kind === "member" ? key.name : `${key.op}.${key.arity}`;
  const cands = [
    ...(b !== null ? (table.get(`${b}.${suffix}`) ?? []) : []),
    ...(table.get(`*.${suffix}`) ?? []),
  ];
  const hits: { prov: ImplProvider; env: Map<string, TypeExpr> }[] = [];
  for (const p of cands) {
    const env = new Map<string, TypeExpr>();
    if (matchPat(p.entity.target, recvTy, env, new Set(p.entity.tps), idx.typeAliases)) hits.push({ prov: p, env });
  }
  if (hits.length === 0) return null;
  const pick = hits.filter((h) => !h.prov.viaDefault)[0] ?? hits[0]!;
  return { prov: pick.prov, theta: pick.env };
}

/**
 * 选中的 impl 提供者按接收者实例得出的类型实参（台账 D176）：impl 形参列表顺序即注解 `implArgs` 序；目标模式没绑定到的形参保留为同名类型形参。
 * 方法调用与用户算符（二元、一元、比较、复合赋值、`[]`、`[]=`）共用这一处，把签名里的 `impl<T>` 形参代入成接收者的实例实参。
 */
function implInstOf(
  sel: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> },
  span: SourceSpan,
): { implTps: readonly TypeParam[]; implArgs: TypeExpr[] } {
  const impl = sel.prov.entity.decl;
  const implTps: readonly TypeParam[] = sel.prov.entity.tps.map(
    (n) => impl.typeParams.find((tp) => tp.name === n) ?? ({ kind: "TypeParam", name: n, bounds: [], span } as TypeParam));
  const implArgs: TypeExpr[] = implTps.map((tp) =>
    sel.theta.get(tp.name) ?? ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span } as TypeExpr));
  return { implTps, implArgs };
}

/**
 * trait impl 实例匹配：`impl Tr for P` 中 P 覆盖 ty、且 impl 形参约束满足的实体（next/01 §1.5 IT-2 第 5 条）。
 * `boundsOk` 收到目标匹配得出的形参替换表，返回约束是否满足。检查器内一律经 `traitImplFor` 传入约束校验；
 * 只有两处只看目标模式：模块级 `explicitEqFor`（判“类型头已有显式 Eq”，不看约束更保守），
 * 以及擦除点在无匹配时区分 `E0512`（目标不匹配）和 `E0515`（匹配后约束不满足）。
 */
function traitImplMatch(
  idx: DeclIndex,
  trait: string,
  ty: TypeExpr,
  boundsOk: ((e: ImplEntity, theta: ReadonlyMap<string, TypeExpr>) => boolean) | null,
): ImplEntity | null {
  for (const e of idx.implEntities) {
    if (e.trait !== trait) continue;
    const theta = new Map<string, TypeExpr>();
    if (!matchPat(e.target, ty, theta, new Set(e.tps), idx.typeAliases)) continue;
    if (boundsOk === null || boundsOk(e, theta)) return e;
  }
  return null;
}

/** 固有 impl 提供者：覆盖 forType 的固有 impl 中名为 mem 的方法 */
function inherentProviderFor(idx: DeclIndex, mem: string, forType: TypeExpr): FnDecl | null {
  for (const h of idx.implEntities) {
    if (h.trait !== null) continue;
    const hm = h.decl.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem);
    if (hm === undefined) continue;
    if (matchPat(h.target, forType, new Map(), new Set(h.tps), idx.typeAliases)) return hm;
  }
  return null;
}

/** drop 提供者匹配（实例级） */
function dropProviderFor(idx: DeclIndex, ty: TypeExpr): ImplProvider | null {
  const all = idx.memberAll.get("drop") ?? [];
  for (const p of all) {
    if (p.viaDefault) continue;
    // 钩子认定只此一处（core/drop_hook.ts）：非钩子的同名成员（E0228 另报）不让类型变成“有 drop”
    if (!isDropHook(p.fn, hostOfImpl(p.entity.decl))) continue;
    if (matchPat(p.entity.target, ty, new Map(), new Set(p.entity.tps), idx.typeAliases)) return p;
  }
  return null;
}

/** 显式相等实现（实例级）：`impl Eq for P` 或 `@operator("==")` 提供者覆盖 ty */
function explicitEqFor(idx: DeclIndex, ty: TypeExpr): boolean {
  return traitImplMatch(idx, "Eq", ty, null) !== null || pickProvider(idx, { kind: "op", op: "==", arity: 2 }, ty) !== null;
}

// ---------------- 类型小工具 ----------------

/** 占位类型：实参/位置存在声明类型但推导不可见 → 不报 E0312、不做 E0313（Q4 口径） */
const OPAQUE_SPAN: SourceSpan = { file: "", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };
/** skip() 定位：file:line:col */
function siteOf(s: SourceSpan): string {
  return `${s.file}:${s.startLine}:${s.startCol}`;
}
const OPAQUE: TypeExpr = { kind: "TypeName", path: ["<opaque>"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;
const I64: TypeExpr = { kind: "TypeName", path: ["i64"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;
const ISIZE: TypeExpr = { kind: "TypeName", path: ["isize"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;
const USIZE: TypeExpr = { kind: "TypeName", path: ["usize"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;
const U64: TypeExpr = { kind: "TypeName", path: ["u64"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;
const BOOL: TypeExpr = { kind: "TypeName", path: ["bool"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;
// core/01 §1.2：不能以 T{…} 构造的已知头；其余未解析头按 Q4 不透明（验收 B4）
const NONCONSTRUCTIBLE_HEADS: ReadonlySet<string> = new Set([
  ...SCALARS, "str", "literal", "void", "never", "Result", "Option", ...OPAQUE_BUILTIN_STRUCTS,
]);

function substSelf(t: TypeExpr | null, selfT: TypeExpr): TypeExpr | null {
  if (t === null) return null;
  switch (t.kind) {
    case "TypeName":
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && t.path[0] === "Self") {
        return selfT;
      }
      return {
        ...t,
        segArgs: t.segArgs.map((args) => args.map((a) => substSelf(a, selfT) ?? a)),
      };
    case "TypeNullable":
      return { ...t, inner: substSelf(t.inner, selfT) ?? t.inner };
    case "TypeRef":
      return { ...t, inner: substSelf(t.inner, selfT) ?? t.inner };
    case "TypeArray":
      return { ...t, elem: substSelf(t.elem, selfT) ?? t.elem };
    case "TypeSlice":
      return { ...t, elem: substSelf(t.elem, selfT) ?? t.elem };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => substSelf(x, selfT) ?? x) };
    case "TypeResult":
      return { ...t, ok: substSelf(t.ok, selfT) ?? t.ok };
    // S5b0（S5 设计 §3.2 第 1 条）：fn 类型与 dyn 目标里的 Self 同样代入
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => substSelf(p, selfT) ?? p),
        ret: { ...t.ret, type: substSelf(t.ret.type, selfT) ?? t.ret.type },
      };
    case "TypeDyn": {
      const target = substSelf(t.target, selfT);
      return target !== null && target.kind === "TypeName" ? { ...t, target } : t;
    }
    default:
      return t;
  }
}

function containsTypeParam(t: TypeExpr, typeParams: ReadonlySet<string>): boolean {
  if (typeParams.size === 0) return false;
  if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && typeParams.has(t.path[0])) return true;
  if (t.kind === "TypeDyn") return t.target.segArgs.some((args) => args.some((a) => containsTypeParam(a, typeParams)));
  return typeChildren(t).some((c) => containsTypeParam(c, typeParams));
}

function scalarOf(t: TypeExpr | null): string | null {
  if (t === null || t.kind !== "TypeName") return null;
  return t.path.length === 1 && t.segArgs[0].length === 0 ? t.path[0] : null;
}
/** 末段名（显示用；类型身份看 `keyOf` / `tname`） */
function lastSeg(t: TypeName): string {
  return t.path[t.path.length - 1];
}

function isRefCtor(t: TypeExpr): t is Extract<TypeExpr, { kind: "TypeRef" }> {
  return t.kind === "TypeRef";
}
/**
 * next/00 §1.7.1 第 1 条（台账 D25，2026-11-09 用户裁定）：这些引用构造器的直接内层不得为 `T?`（含分组、别名展开后）。
 * `shared(m)` 是锁保护的可空槽位、`raw` 属阶段 4，不在此列。内层是 `dyn P?` 的由 E0302 报，不重复。
 */
const NO_NULLABLE_INNER: ReadonlySet<string> = new Set(["heap", "gc", "arena", "handle", "borrow"]);
function nullableInner(ctor: string, inner: TypeExpr): boolean {
  return NO_NULLABLE_INNER.has(ctor) && inner.kind === "TypeNullable" && inner.inner.kind !== "TypeDyn";
}
function typeHeadName(t: TypeExpr): string {
  switch (t.kind) {
    case "TypeName": return nomName(t);
    case "TypeRef": return t.ctor;
    case "TypeArray": return "array";
    case "TypeSlice": return "slice";
    case "TypeTuple": return "tuple";
    case "TypeNullable": return "nullable";
    case "TypeFn": return "fn";
    case "TypeDyn": return "dyn";
    case "TypeResult": return "result";
    case "TypeBrand": return "brand";
    case "TypeConstArg": return "const";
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
    // D25：类型形参被代入成 `U?` 才算实例化产生的（定义里直接写出的 `heap T?` 已在定义处报 E0304）
    if (inner !== t.inner && nullableInner(t.ctor, inner)) return true;
    return nestedRefAfterSubst(t.inner, subst, depth + 1);
  }
  switch (t.kind) {
    case "TypeName": {
      if (subst.has(t.path[t.path.length - 1]) && t.path.length === 1) {
        return nestedRefAfterSubst(subst.get(t.path[0])!, subst, depth + 1);
      }
      return t.segArgs.some((args) => args.some((a) => nestedRefAfterSubst(a, subst, depth + 1)));
    }
    case "TypeNullable": {
      // 裁定 P-20 第 6 项（禁止可空 guard）：类型形参被代入成 `borrow U` / `borrow(mut) U` 后得到外层 `borrow? U`（定义处直接写出的已在定义处报 E0304）
      const inner = unwrap(t.inner);
      if (inner !== t.inner && isRefCtor(inner) && inner.ctor === "borrow") return true;
      return nestedRefAfterSubst(t.inner, subst, depth + 1);
    }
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
      // S2.1b-3：泛型实参推不出时回退为类型形参名占位（compat 按未知名放行），保住 Vec<T> 这类返回形状
      if (gi >= 0) return targs[gi] ?? ({ kind: "TypeName", path: [t.name], segArgs: [[]], span } as TypeExpr);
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
      return e === null ? null : ({ kind: "TypeArray", len: t.len ?? "0", elem: e, span } as TypeExpr);
    }
    case "tuple": {
      const items = t.items.map((i) => coreToTypeExpr(i, targs, typeParams, span, depth + 1));
      return items.some((i) => i === null) ? null : ({ kind: "TypeTuple", items: items as TypeExpr[], span } as TypeExpr);
    }
    case "unknown":
      // S2.1b-3：内建关联签名中未实例化的 T → <opaque>（compat 按未知名放行，保住 Vec<T> 形状）
      return { kind: "TypeName", path: ["<opaque>"], segArgs: [[]], span } as TypeExpr;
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

/**
 * R9-M3（next/01 §1.5 IT-4“判定范围是包”）：同一包内不同模块的 impl 实体两两做 IT-4 判定——
 * (b) 同一 trait 头、目标可合一；(a)/(d) 同名成员有两个提供者且目标可合一 → E0317。
 * 同一模块内的重叠由 checkDeclRules 报，这里只报跨模块的对（报在后一个 impl 上）。
 */
export function checkPackageImplOverlap(files: readonly ModuleFile[]): SemaDiagnostic[] {
  if (files.length < 2) return [];
  const idx = buildIndex(files);
  const fileOf = new Map<ImplDecl, number>();
  files.forEach((f, i) => {
    for (const it of f.items) if (it.kind === "ImplDecl") fileOf.set(it, i);
  });
  const out: SemaDiagnostic[] = [];
  const done = new Set<string>();
  const report = (a: ImplEntity, b: ImplEntity, why: string): void => {
    const fa = fileOf.get(a.decl), fb = fileOf.get(b.decl);
    if (fa === undefined || fb === undefined || fa === fb) return;
    const [early, late] = fa < fb ? [a, b] : [b, a];
    const key = `${early.id}|${late.id}`;
    if (done.has(key)) return;
    done.add(key);
    out.push({
      code: E0317,
      message: `impl 目标 \`${serPat(late.target)}\` 与包内另一模块的 \`${serPat(early.target)}\` 重叠（${why}；IT-4 判定范围是包）`,
      fixRecipe: FIX[E0317],
      span: late.decl.span,
    });
  };
  const ents = idx.implEntities.filter((e) => e.malformed === null);
  const lastName = (t: string): string => t.split(".").pop() ?? t;
  for (let i = 0; i < ents.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = ents[i]!, b = ents[j]!;
      if (a.trait !== null && b.trait !== null && lastName(a.trait) === lastName(b.trait) && unifyPat(a.target, b.target, new Map())) {
        report(a, b, `同一 trait \`${lastName(a.trait)}\` 的两个实现`);
      }
    }
  }
  for (const [mem, provs] of idx.memberAll) {
    for (let i = 0; i < provs.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = provs[i]!.entity, b = provs[j]!.entity;
        if (a === b) continue;
        if (unifyPat(a.target, b.target, new Map())) report(a, b, `成员 \`${mem}\` 有两个提供者`);
      }
    }
  }
  // 台账 D188（用户裁定 R9）：同一 `(算符, 元数)` 在可合一目标上至多一个提供者，方法名不同也算（同名的已由上面按成员报）
  const opBySuffix = new Map<string, ImplProvider[]>();
  for (const [key, provs] of idx.opCands) {
    const suffix = key.split(".").slice(-2).join(".");
    opBySuffix.set(suffix, [...(opBySuffix.get(suffix) ?? []), ...provs]);
  }
  for (const [suffix, provs] of opBySuffix) {
    for (let i = 0; i < provs.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = provs[i]!, b = provs[j]!;
        if (a.entity === b.entity || a.fn.name === b.fn.name) continue;
        if (unifyPat(a.entity.target, b.entity.target, new Map())) report(a.entity, b.entity, `算符 \`@operator("${suffix.slice(0, suffix.lastIndexOf("."))}")\` 有两个提供者`);
      }
    }
  }
  return out;
}

export function checkDeclRules(
  file: ModuleFile,
  blueprints: readonly ModuleFile[],
  fileStem: string | null = null,
  priorDiags: readonly SemaDiagnostic[] = [],
  /** resolver 对蓝图可用的模块限定路径的解析结果（D48）：成员那一段起的每个链节点 → 声明 + 种类 + 成员之后的段。decl_check 只消费它，不再自己解析模块路径 */
  declRefs: ReadonlyMap<object, DeclRef> = new Map(),
  /** 包身份 → 诊断里显示的包标签（两个包在同一模块路径下同名时用来区分）；没有包图时从包身份里取 */
  pkgLabels?: ReadonlyMap<string, string>,
): SemaDiagnostic[] {
  const out: SemaDiagnostic[] = [];
  // B-α：检查器注解表——iter 调用 for 源与二元运算定型宽记入，desugar/gen 只消费不推导
  typedCore.add(file);
  // S5c-3：实例化的归并记账（检查器私有）；下游只读节点字段 `inst` / `coerce` / `iterFn`
  const notes = {
    callInst: new Map<Expr, Noted<CallInstNote>>(),
    ctorInst: new Map<Expr, Noted<readonly TypeExpr[]>>(),
  };
  const idx = buildIndex([file, ...blueprints], pkgLabels);
  /** 被检文件里声明的名字 → 唯一名（索引表按唯一名登记） */
  const curModKey = moduleKeyOf(file);
  const uOf = (name: string): string => unameOfKey(declKeyOfDecl(curModKey, name));
  /** 被检文件里声明的类型的类型名节点：路径写声明名（显示），身份键写在 `declKey` 上 */
  const declTy = (name: string, args: readonly TypeExpr[], span: SourceSpan): TypeName =>
    ({ kind: "TypeName", path: [name], segArgs: [[...args]], span, declKey: declKeyOfDecl(curModKey, name), declSegs: 1 }) as TypeName;
  const predIx = baseIndex(idx);
  /**
   * S5b1-8（台账 D33）：检查器效应的唯一出口。诊断、注解表、`ty` / `coerce` / `inst` 字段、
   * 模块级记账一律经这里写入；探阶段（`probeType`）丢弃，提交阶段执行。`probing()` 只在这里读
   * （另有 skip_audit 自己的入口）。绕过本出口的写入由 `probeSelfCheck` 的写入计数抓出。
   */
  const effect = (apply: () => void): void => {
    if (probing()) return;
    apply();
  };
  const diag = (code: FixCode, msg: string, span: SourceSpan, fix?: string): void => effect(() => {
    // sigOf/synth 对同一表达式会反复求值（assertCompat → checkRules → synth），同码同文同位诊断只留一条
    if (out.some((d) => d.code === code && d.message === msg &&
      d.span.startLine === span.startLine && d.span.startCol === span.startCol &&
      d.span.endLine === span.endLine && d.span.endCol === span.endCol)) return;
    out.push({ code, message: msg, fixRecipe: fix ?? FIX[code], span });
  });

  // --- B-α 注解写入（R7-B2）：显式实参/期望类型推导优先级高于无期望推导；低优先级
  // 不覆写高优先级；同优先级结果冲突是内部错误（检查器对同一调用给出两个实例化） ---
  const tyNoteKey = (t: TypeExpr | null): string => {
    if (t === null) return "~";
    switch (t.kind) {
      case "TypeName": return `N:${t.declKey !== undefined ? nomName(t) : t.path.join(".")}<${(t.segArgs[t.segArgs.length - 1] ?? []).map(tyNoteKey).join(",")}>`;
      case "TypeConstArg": return `C:${t.expr.kind === "LiteralExpr" ? t.expr.value : t.expr.kind}`;
      case "TypeArray": return `A:${t.lenExpr !== undefined ? tyNoteKey({ kind: "TypeConstArg", expr: t.lenExpr, span: t.span } as TypeExpr) : t.len}*${tyNoteKey(t.elem)}`;
      case "TypeSlice": return `S:${tyNoteKey(t.elem)}`;
      case "TypeNullable": return `Q:${tyNoteKey(t.inner)}`;
      case "TypeRef": return `R:${t.ctor}:${tyNoteKey(t.inner)}`;
      case "TypeDyn": return `D:${nomName(t.target)}`;
      case "TypeFn": return `F:${t.params.map(tyNoteKey).join(",")}->${tyNoteKey(t.ret.type)}`;
      default: return `?:${t.kind}`;
    }
  };
  const notePrio = (e: Expr, expected: TypeExpr | null): number =>
    expected !== null || (e.kind === "CallExpr" && (e.typeArgs?.length ?? 0) > 0) ? 2 : 1;
  /** 占位掩码：实例化失败的槽回落为裸形参名（`args[i]` 为 `TypeName tps[i].name`）——
   *  多趟求值里推断信息不全的一趟产生占位，归并时让位给实解 */
  const notePh = (args: readonly TypeExpr[], tps: readonly { name: string }[]): boolean[] =>
    args.map((a, i) =>
      a.kind === "TypeName" && a.path.length === 1 && (a.segArgs[0]?.length ?? 0) === 0
        && a.path[0] === tps[i]?.name && !ctx.typeParams.has(a.path[0] ?? ""));
  /** 同优先级逐槽归并：占位槽让位给实解；两侧皆实解而不同 → 内部错误（返回 null） */
  const mergeArgs = (
    prev: readonly TypeExpr[], prevPh: readonly boolean[] | undefined,
    nxt: readonly TypeExpr[], nxtPh: readonly boolean[] | undefined,
    label: string, span: SourceSpan,
  ): { args: TypeExpr[]; ph: boolean[] } | null => {
    if (prev.length !== nxt.length) {
      diag(E0345, `内部错误：同一${label}的泛型实例化注解冲突（元数 ${prev.length} / ${nxt.length}）`, span);
      return null;
    }
    const args = [...prev];
    const ph = args.map((_, i) => (prevPh?.[i] ?? false) && (nxtPh?.[i] ?? false));
    for (let i = 0; i < args.length; i++) {
      if (tyNoteKey(prev[i]!) === tyNoteKey(nxt[i]!)) {
        ph[i] = (prevPh?.[i] ?? false) && (nxtPh?.[i] ?? false);
        continue;
      }
      if (nxtPh?.[i] === true && prevPh?.[i] !== true) continue;
      if (prevPh?.[i] === true && nxtPh?.[i] !== true) {
        args[i] = nxt[i]!;
        ph[i] = false;
        continue;
      }
      const cur = prev.map(tyNoteKey).join("|");
      const nxtK = nxt.map(tyNoteKey).join("|");
      diag(E0345, `内部错误：同一${label}的泛型实例化注解冲突（${cur} / ${nxtK}）`, span);
      return null;
    }
    return { args, ph };
  };
  // 调用点 / 构造点实例化写到 Core 节点的 `inst`（S5 设计 §3.1）；notes 只是检查器内部的归并记账
  const putCallInst = (e: Expr, n: Noted<CallInstNote>): void => effect(() => {
    notes.callInst.set(e, n);
    (e as { inst?: Inst }).inst = { ...e.inst, call: n.v };
  });
  const putCtorInst = (e: Expr, n: Noted<readonly TypeExpr[]>): void => effect(() => {
    notes.ctorInst.set(e, n);
    (e as { inst?: Inst }).inst = { ...e.inst, ctor: n.v };
  });
  const noteCall = (e: Expr, note: CallInstNote, ph: readonly boolean[], expected: TypeExpr | null): void => {
    const prio = notePrio(e, expected);
    const prev = notes.callInst.get(e);
    if (prev === undefined || prio > prev.prio) {
      putCallInst(e, { v: note, prio, ph });
      return;
    }
    if (prio < prev.prio) return;
    const iLen = note.implArgs.length;
    const prevAll = [...prev.v.implArgs, ...prev.v.dictArgs];
    const nxtAll = [...note.implArgs, ...note.dictArgs];
    const merged = mergeArgs(prevAll, prev.ph, nxtAll, ph, "调用点", e.span);
    if (merged === null) return;
    if (prev.v.recvDicts !== note.recvDicts) {
      diag(E0345, `内部错误：同一调用点的分派形态注解冲突（recvDicts ${prev.v.recvDicts} / ${note.recvDicts}）`, e.span);
      return;
    }
    putCallInst(e, {
      v: {
        recvTy: prev.v.recvTy ?? note.recvTy,
        implArgs: merged.args.slice(0, iLen),
        dictArgs: merged.args.slice(iLen),
        recvDicts: prev.v.recvDicts,
        implId: prev.v.implId ?? note.implId,
      },
      prio,
      ph: merged.ph,
    });
  };
  const noteCtor = (e: Expr, args: readonly TypeExpr[], ph: readonly boolean[], expected: TypeExpr | null): void => {
    const prio = notePrio(e, expected);
    const prev = notes.ctorInst.get(e);
    if (prev === undefined || prio > prev.prio) {
      putCtorInst(e, { v: args, prio, ph });
      return;
    }
    if (prio < prev.prio) return;
    const merged = mergeArgs(prev.v, prev.ph, args, ph, "构造点", e.span);
    if (merged === null) return;
    putCtorInst(e, { v: merged.args, prio, ph: merged.ph });
  };

  const expandTypeAlias = (t: TypeExpr | null): TypeExpr | null =>
    t === null ? null : expandAliasWithMap(t, idx.typeAliases);

  const scalarOfResolved = (t: TypeExpr | null): string | null =>
    scalarOf(expandTypeAlias(t));

  // --- P-17：type 别名循环检测（E0342）与分支合法性检查（E0343） ---
  {
    const collectRefAliases = (t: TypeExpr, acc: Set<string>): void => {
      if (t.kind === "TypeName" && idx.rawTypeAliases.has(nomName(t))) acc.add(nomName(t));
      for (const c of typeChildren(t)) collectRefAliases(c, acc);
    };
    const hasAliasCycle = (start: string, cur: string, visited: Set<string>): boolean => {
      const decl = idx.rawTypeAliases.get(cur);
      if (decl === undefined) return false;
      const nexts = new Set<string>();
      for (const ut of decl.targets) collectRefAliases(ut, nexts);
      for (const nx of nexts) {
        if (nx === start) return true;
        if (!visited.has(nx)) {
          visited.add(nx);
          if (hasAliasCycle(start, nx, visited)) return true;
        }
      }
      return false;
    };
    for (const d of file.items) {
      if (d.kind === "TypeAliasDecl") {
        if (hasAliasCycle(uOf(d.name), uOf(d.name), new Set())) {
          diag(E0342, `\`type ${d.name}\` 的别名展开图存在循环引用`, d.span);
        }
        if (d.targets.length > 1 && d.typeParams.length > 0) {
          diag(E0343, `类型集别名 \`type ${d.name}\` 不允许带泛型形参`, d.span);
        }
      }
    }
  }

  // --- P-17：CTFE 编译期常量求值器与 const 依赖环检测（E0342 / E0344） ---
  type ConstVal =
    | { readonly kind: "int"; readonly v: bigint; readonly ty: string | null }
    | { readonly kind: "float"; readonly v: number; readonly ty: string | null }
    | { readonly kind: "bool"; readonly v: boolean }
    | { readonly kind: "char"; readonly v: string }
    | { readonly kind: "str"; readonly v: string }
    | { readonly kind: "arr"; readonly items: readonly ConstVal[] }
    | { readonly kind: "abstract"; readonly ty: string | null };

  const DISCRETE_CONST_SCALARS = new Set([
    "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize", "bool", "char",
  ]);

  const isValidConstType = (t0: TypeExpr | null): boolean => {
    const t = expandTypeAlias(t0);
    if (t === null) return false;
    if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
      const n = t.path[0]!;
      return SCALARS.has(n) || n === "str" || n === "literal";
    }
    if (t.kind === "TypeArray") return isValidConstType(t.elem);
    if (t.kind === "TypeTuple") return t.items.every((it) => isValidConstType(it));
    return false;
  };

  const wrapConstInt = (v: bigint, ty: string): bigint => {
    const bits = BigInt((INT_BYTES[ty] ?? 8) * 8);
    const signed = ty.startsWith("i");
    return signed ? BigInt.asIntN(Number(bits), v) : BigInt.asUintN(Number(bits), v);
  };

  const fitConstInt = (
    v: bigint,
    ty: string | null,
    span: SourceSpan,
    emitDiag: boolean,
  ): ConstVal | null => {
    if (ty !== null && ty in INT_RANGES) {
      const [lo, hi] = INT_RANGES[ty];
      if (v < lo || v > hi) {
        if (emitDiag) {
          diag(E0344, `编译期常量求值整数溢出：\`${v}\` 超出 \`${ty}\` 表示范围 [${lo}, ${hi}]`, span);
        }
        return null;
      }
    }
    return { kind: "int", v, ty };
  };

  const evalBuiltinConst = (host: string, name: string): ConstVal | null => {
    const cTy = BUILTIN_CONST_MAP[`${host}.${name}`];
    if (cTy === undefined) return null;
    if (host in INT_RANGES) {
      if (name === "MIN") return { kind: "int", v: INT_RANGES[host][0], ty: host };
      if (name === "MAX") return { kind: "int", v: INT_RANGES[host][1], ty: host };
      if (name === "BITS") return { kind: "int", v: BigInt((INT_BYTES[host] ?? 8) * 8), ty: "usize" };
    }
    if (host === "f32" || host === "f64") {
      if (name === "MIN") return { kind: "float", v: host === "f32" ? -3.4028234663852886e38 : -Number.MAX_VALUE, ty: host };
      if (name === "MAX") return { kind: "float", v: host === "f32" ? 3.4028234663852886e38 : Number.MAX_VALUE, ty: host };
      if (name === "MIN_POSITIVE") return { kind: "float", v: host === "f32" ? 1.1754943508222875e-38 : 2.2250738585072014e-308, ty: host };
      if (name === "EPSILON") return { kind: "float", v: host === "f32" ? 1.1920928955078125e-7 : Number.EPSILON, ty: host };
      if (name === "INFINITY") return { kind: "float", v: Infinity, ty: host };
      if (name === "NEG_INFINITY") return { kind: "float", v: -Infinity, ty: host };
      if (name === "NAN") return { kind: "float", v: NaN, ty: host };
      if (name === "BITS") return { kind: "int", v: host === "f32" ? 32n : 64n, ty: "usize" };
    }
    if (host === "char") {
      if (name === "MIN") return { kind: "char", v: "\u0000" };
      if (name === "MAX") return { kind: "char", v: "\u{10FFFF}" };
      if (name === "REPLACEMENT_CHAR") return { kind: "char", v: "\uFFFD" };
      if (name === "BITS") return { kind: "int", v: 32n, ty: "usize" };
    }
    void BUILTIN_CONST_EXPR_MAP;
    return null;
  };

  const constValCache = new Map<string, ConstVal | null>();
  const reportedConstCycles = new Set<string>();

  function evalConstDeclByKey(
    key: string,
    visiting: Set<string>,
    emitDiag: boolean,
  ): ConstVal | null {
    if (constValCache.has(key)) return constValCache.get(key)!;
    const decl = idx.constDecls.get(key);
    if (decl === undefined) return null;
    if (visiting.has(key)) {
      if (emitDiag && !reportedConstCycles.has(key)) effect(() => {
        reportedConstCycles.add(key);
        diag(E0342, `编译期常量 \`const ${key}\` 的初始化依赖图存在循环引用`, decl.span);
      });
      return null;
    }
    const nextVisiting = new Set(visiting);
    nextVisiting.add(key);
    const val = evalConstVal(decl.value, expandTypeAlias(decl.type), nextVisiting, new Map(), emitDiag);
    constValCache.set(key, val);
    return val;
  }

  function evalConstVal(
    e: Expr,
    expected: TypeExpr | null,
    visiting: Set<string>,
    constParams: ReadonlyMap<string, TypeExpr>,
    emitDiag: boolean,
  ): ConstVal | null {
    const expResolved = expandTypeAlias(expected);
    const expScalar = scalarOf(expResolved);
    switch (e.kind) {
      case "LiteralExpr": {
        if (e.litKind === "int") {
          const v = intLitValue(e.value);
          if (v === null) return null;
          if (expScalar !== null && FLOATS.has(expScalar)) {
            return { kind: "float", v: Number(v), ty: expScalar };
          }
          const targetIntTy = expScalar !== null && expScalar in INT_RANGES ? expScalar : null;
          return fitConstInt(v, targetIntTy, e.span, emitDiag);
        }
        if (e.litKind === "float") {
          const v = Number(e.value.replace(/_/g, ""));
          const targetFloatTy = expScalar !== null && FLOATS.has(expScalar) ? expScalar : null;
          return { kind: "float", v: targetFloatTy === "f32" ? Math.fround(v) : v, ty: targetFloatTy };
        }
        if (e.litKind === "bool") return { kind: "bool", v: e.value === "true" };
        if (e.litKind === "char") {
          try {
            return { kind: "char", v: JSON.parse(`"${e.value.slice(1, -1)}"`) as string };
          } catch {
            return { kind: "char", v: e.value.slice(1, -1) };
          }
        }
        if (e.litKind === "string") {
          try {
            return { kind: "str", v: JSON.parse(e.value) as string };
          } catch {
            return { kind: "str", v: e.value.slice(1, -1) };
          }
        }
        if (emitDiag) diag(E0344, `字面量 \`${e.value}\` 不能作为编译期常量值`, e.span);
        return null;
      }
      case "IdentExpr": {
        const cpTy = constParams.get(e.name);
        if (cpTy !== undefined) {
          return { kind: "abstract", ty: scalarOfResolved(cpTy) };
        }
        if (idx.constDecls.has(identName(e))) {
          const v = evalConstDeclByKey(e.name, visiting, emitDiag);
          if (v !== null && v.kind === "int" && expScalar !== null && expScalar in INT_RANGES) {
            return fitConstInt(v.v, expScalar, e.span, emitDiag);
          }
          return v;
        }
        if (emitDiag) {
          diag(E0344, `标识符 \`${e.name}\` 不是编译期常量（const 表达式禁止引用运行期变量或函数）`, e.span);
        }
        return null;
      }
      case "FieldExpr": {
        const hostRaw = hostNameOf(e.target);
        if (hostRaw !== null) {
          const hostAlias = idx.typeAliases.get(hostRaw);
          const host = hostAlias !== undefined && hostAlias.typeParams.length === 0 && hostAlias.targets[0]?.kind === "TypeName"
            ? nomName(hostAlias.targets[0]!)
            : hostRaw;
          const bVal = evalBuiltinConst(host, e.name);
          if (bVal !== null) return bVal;
          const assocKey = `${host}.${e.name}`;
          if (idx.constDecls.has(assocKey)) {
            return evalConstDeclByKey(assocKey, visiting, emitDiag);
          }
        }
        if (emitDiag) {
          diag(E0344, `属性访问 \`.${e.name}\` 不是编译期关联常量`, e.span);
        }
        return null;
      }
      case "TypeQueryExpr": {
        const tpNames = new Set(constParams.keys());
        if (e.op === "typeid") {
          if (isViewType(predIx, e.targetType) === "yes" || containsBrand(e.targetType, idx.typeQueryContext)) {
            return null;
          }
          const r = evalTypeId(e.targetType, idx.typeQueryContext);
          const targetTy = expScalar !== null && expScalar in INT_RANGES ? expScalar : "u64";
          return fitConstInt(r.id, targetTy, e.span, emitDiag);
        }
        const layout = evalLayout(e.targetType, idx.typeQueryContext, tpNames);
        if (layout === null) return null;
        const val = BigInt(e.op === "sizeof" ? layout.size : layout.align);
        const targetTy = expScalar !== null && expScalar in INT_RANGES ? expScalar : "usize";
        return fitConstInt(val, targetTy, e.span, emitDiag);
      }
      case "UnaryExpr": {
        const opnd = evalConstVal(e.operand, expResolved, visiting, constParams, emitDiag);
        if (opnd === null) return null;
        if (opnd.kind === "abstract") return opnd;
        if (e.op === "-") {
          if (opnd.kind === "int") {
            const ty = opnd.ty ?? (expScalar !== null && expScalar in INT_RANGES ? expScalar : null);
            return fitConstInt(-opnd.v, ty, e.span, emitDiag);
          }
          if (opnd.kind === "float") {
            return { kind: "float", v: -opnd.v, ty: opnd.ty ?? (expScalar !== null && FLOATS.has(expScalar) ? expScalar : null) };
          }
        }
        if (e.op === "~" && opnd.kind === "int") {
          const ty = opnd.ty ?? (expScalar !== null && expScalar in INT_RANGES ? expScalar : "i64");
          return { kind: "int", v: wrapConstInt(~opnd.v, ty), ty };
        }
        if (e.op === "!" && opnd.kind === "bool") {
          return { kind: "bool", v: !opnd.v };
        }
        if (emitDiag) diag(E0344, `一元运算 \`${e.op}\` 不支持该编译期常量操作数`, e.span);
        return null;
      }
      case "BinaryExpr": {
        const isComparison = e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=";
        const subWant = isComparison ? null : expResolved;
        const lv = evalConstVal(e.left, subWant, visiting, constParams, emitDiag);
        const rv = evalConstVal(e.right, subWant, visiting, constParams, emitDiag);
        if (lv === null || rv === null) return null;
        if (lv.kind === "abstract" || rv.kind === "abstract") {
          return { kind: "abstract", ty: isComparison ? "bool" : (lv.kind === "abstract" ? lv.ty : rv.kind === "abstract" ? rv.ty : expScalar) };
        }
        if (lv.kind === "bool" && rv.kind === "bool") {
          if (e.op === "&&") return { kind: "bool", v: lv.v && rv.v };
          if (e.op === "||") return { kind: "bool", v: lv.v || rv.v };
          if (e.op === "&") return { kind: "bool", v: lv.v && rv.v };
          if (e.op === "|") return { kind: "bool", v: lv.v || rv.v };
          if (e.op === "^") return { kind: "bool", v: lv.v !== rv.v };
          if (e.op === "==") return { kind: "bool", v: lv.v === rv.v };
          if (e.op === "!=") return { kind: "bool", v: lv.v !== rv.v };
        }
        if (lv.kind === "int" && rv.kind === "int") {
          const ty = lv.ty ?? rv.ty ?? (expScalar !== null && expScalar in INT_RANGES ? expScalar : null);
          switch (e.op) {
            case "+":
              return fitConstInt(lv.v + rv.v, ty, e.span, emitDiag);
            case "-":
              return fitConstInt(lv.v - rv.v, ty, e.span, emitDiag);
            case "*":
              return fitConstInt(lv.v * rv.v, ty, e.span, emitDiag);
            case "/":
              if (rv.v === 0n) {
                if (emitDiag) diag(E0344, `编译期常量整数除零错误`, e.span);
                return null;
              }
              return fitConstInt(lv.v / rv.v, ty, e.span, emitDiag);
            case "%": {
              if (rv.v === 0n) {
                if (emitDiag) diag(E0344, `编译期常量整数取模除零错误`, e.span);
                return null;
              }
              if (ty !== null && ty in INT_RANGES) {
                const [lo] = INT_RANGES[ty];
                if (lo < 0n && lv.v === lo && rv.v === -1n) {
                  if (emitDiag) diag(E0344, `编译期常量求值整数溢出：\`${ty}.MIN % -1\``, e.span);
                  return null;
                }
              }
              return fitConstInt(lv.v % rv.v, ty, e.span, emitDiag);
            }
            case "&":
              return fitConstInt(lv.v & rv.v, ty, e.span, emitDiag);
            case "|":
              return fitConstInt(lv.v | rv.v, ty, e.span, emitDiag);
            case "^":
              return fitConstInt(lv.v ^ rv.v, ty, e.span, emitDiag);
            case "<<": {
              const effTy = ty ?? "i64";
              const bw = BigInt((INT_BYTES[effTy] ?? 8) * 8);
              if (rv.v < 0n || rv.v >= bw) {
                if (emitDiag) diag(E0344, `编译期常量移位位数 \`${rv.v}\` 超出 \`${effTy}\` 位宽范围 [0, ${bw})`, e.span);
                return null;
              }
              return { kind: "int", v: wrapConstInt(lv.v << rv.v, effTy), ty };
            }
            case ">>": {
              const effTy = ty ?? "i64";
              const bw = BigInt((INT_BYTES[effTy] ?? 8) * 8);
              if (rv.v < 0n || rv.v >= bw) {
                if (emitDiag) diag(E0344, `编译期常量移位位数 \`${rv.v}\` 超出 \`${effTy}\` 位宽范围 [0, ${bw})`, e.span);
                return null;
              }
              return { kind: "int", v: lv.v >> rv.v, ty };
            }
            case "==": return { kind: "bool", v: lv.v === rv.v };
            case "!=": return { kind: "bool", v: lv.v !== rv.v };
            case "<": return { kind: "bool", v: lv.v < rv.v };
            case "<=": return { kind: "bool", v: lv.v <= rv.v };
            case ">": return { kind: "bool", v: lv.v > rv.v };
            case ">=": return { kind: "bool", v: lv.v >= rv.v };
          }
        }
        if ((lv.kind === "float" || lv.kind === "int") && (rv.kind === "float" || rv.kind === "int")) {
          const x = lv.kind === "float" ? lv.v : Number(lv.v);
          const y = rv.kind === "float" ? rv.v : Number(rv.v);
          const fTy = (lv.kind === "float" ? lv.ty : null) ?? (rv.kind === "float" ? rv.ty : null) ?? (expScalar !== null && FLOATS.has(expScalar) ? expScalar : null);
          const norm = (n: number): number => (fTy === "f32" ? Math.fround(n) : n);
          switch (e.op) {
            case "+": return { kind: "float", v: norm(x + y), ty: fTy };
            case "-": return { kind: "float", v: norm(x - y), ty: fTy };
            case "*": return { kind: "float", v: norm(x * y), ty: fTy };
            case "/": return { kind: "float", v: norm(x / y), ty: fTy };
            case "%": return { kind: "float", v: norm(x % y), ty: fTy };
            case "==": return { kind: "bool", v: x === y };
            case "!=": return { kind: "bool", v: x !== y };
            case "<": return { kind: "bool", v: x < y };
            case "<=": return { kind: "bool", v: x <= y };
            case ">": return { kind: "bool", v: x > y };
            case ">=": return { kind: "bool", v: x >= y };
          }
        }
        if (lv.kind === "char" && rv.kind === "char") {
          if (e.op === "==") return { kind: "bool", v: lv.v === rv.v };
          if (e.op === "!=") return { kind: "bool", v: lv.v !== rv.v };
          if (e.op === "<") return { kind: "bool", v: lv.v < rv.v };
          if (e.op === "<=") return { kind: "bool", v: lv.v <= rv.v };
          if (e.op === ">") return { kind: "bool", v: lv.v > rv.v };
          if (e.op === ">=") return { kind: "bool", v: lv.v >= rv.v };
        }
        if (lv.kind === "str" && rv.kind === "str") {
          if (e.op === "==") return { kind: "bool", v: lv.v === rv.v };
          if (e.op === "!=") return { kind: "bool", v: lv.v !== rv.v };
        }
        if (emitDiag) diag(E0344, `二元运算 \`${e.op}\` 不支持该编译期常量操作数`, e.span);
        return null;
      }
      case "CastExpr": {
        if (e.checked) {
          if (emitDiag) diag(E0344, `\`.try_as<T>()\` 为可失败转换，不允许在编译期常量表达式中使用（请改用 \`.as<T>()\`）`, e.span);
          return null;
        }
        const toSc = scalarOfResolved(e.toType);
        if (toSc === null || !SCALARS.has(toSc)) {
          if (emitDiag) diag(E0344, `编译期常量转换 \`.as<T>()\` 仅支持标量目标类型`, e.span);
          return null;
        }
        const inner = evalConstVal(e.target, null, visiting, constParams, emitDiag);
        if (inner === null) return null;
        if (inner.kind === "abstract") return { kind: "abstract", ty: toSc };
        if (toSc in INT_RANGES) {
          if (inner.kind === "int") return { kind: "int", v: wrapConstInt(inner.v, toSc), ty: toSc };
          if (inner.kind === "char") return { kind: "int", v: wrapConstInt(BigInt(inner.v.codePointAt(0) ?? 0), toSc), ty: toSc };
          if (inner.kind === "float") {
            const [lo, hi] = INT_RANGES[toSc];
            if (Number.isNaN(inner.v)) return { kind: "int", v: 0n, ty: toSc };
            if (inner.v === Infinity) return { kind: "int", v: hi, ty: toSc };
            if (inner.v === -Infinity) return { kind: "int", v: lo, ty: toSc };
            const z = BigInt(Math.trunc(inner.v));
            return { kind: "int", v: z < lo ? lo : z > hi ? hi : z, ty: toSc };
          }
        }
        if (FLOATS.has(toSc)) {
          const n = inner.kind === "int" ? Number(inner.v) : inner.kind === "float" ? inner.v : NaN;
          return { kind: "float", v: toSc === "f32" ? Math.fround(n) : n, ty: toSc };
        }
        if (toSc === "char" && inner.kind === "int") {
          const cp = Number(inner.v);
          const valid = (cp >= 0 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0x10ffff);
          return { kind: "char", v: valid ? String.fromCodePoint(cp) : "\uFFFD" };
        }
        if (emitDiag) diag(E0344, `不支持的编译期常量类型转换`, e.span);
        return null;
      }
      case "ArrayLitExpr":
      case "TupleExpr": {
        const items: ConstVal[] = [];
        for (let i = 0; i < e.items.length; i++) {
          const elemWant = expResolved?.kind === "TypeArray"
            ? expResolved.elem
            : expResolved?.kind === "TypeTuple"
              ? (expResolved.items[i] ?? null)
              : null;
          const iv = evalConstVal(e.items[i]!, elemWant, visiting, constParams, emitDiag);
          if (iv === null) return null;
          items.push(iv);
        }
        return { kind: "arr", items };
      }
      case "ConstructExpr": {
        if (e.head.kind === "ScalarHead" && e.init.kind === "PosInits" && e.init.items.length === 1) {
          const scType: TypeName = { kind: "TypeName", path: [e.head.name], segArgs: [[]], span: e.head.span };
          return evalConstVal(e.init.items[0]!, scType, visiting, constParams, emitDiag);
        }
        if (e.head.kind === "ArrayHead") {
          const lenVal = evalConstVal(e.head.len, ISIZE, visiting, constParams, emitDiag);
          if (lenVal === null) return null;
          if (e.init.kind === "FillInit") {
            const fv = evalConstVal(e.init.value, e.head.elem, visiting, constParams, emitDiag);
            if (fv === null) return null;
            return { kind: "arr", items: [fv] };
          }
          if (e.init.kind === "PosInits") {
            const items: ConstVal[] = [];
            for (const it of e.init.items) {
              const iv = evalConstVal(it, e.head.elem, visiting, constParams, emitDiag);
              if (iv === null) return null;
              items.push(iv);
            }
            return { kind: "arr", items };
          }
        }
        if (emitDiag) diag(E0344, `构造表达式 \`${e.head.kind}\` 不能作为编译期常量表达式`, e.span);
        return null;
      }
      default:
        if (emitDiag) {
          diag(E0344, `表达式不是合法的编译期常量表达式（禁止函数调用、动态控制流或堆分配）`, e.span);
        }
        return null;
    }
  }

  (idx.typeQueryContext as { evalConstInt?: (expr: Expr) => number | null }).evalConstInt = (expr: Expr): number | null => {
    const v = evalConstVal(expr, ISIZE, new Set(), new Map(), false);
    return v !== null && v.kind === "int" ? Number(v.v) : null;
  };

  /** 擦除去向：剥掉 `T ! E`、`T?` 后的 `dyn` / `heap dyn` / `heap fn` 位。 */
  const erasureWant = (want: TypeExpr): { wantU: TypeExpr; heapWrap: boolean; dynWant: TypeDyn | null; heapFnWant: boolean } | null => {
    let wantU = want.kind === "TypeResult" ? want.ok : want;
    if (wantU.kind === "TypeNullable") wantU = wantU.inner;
    const ref = wantU.kind === "TypeRef" && wantU.ctor === "heap" ? wantU : null;
    const heapWrap = ref !== null;
    const dynWant: TypeDyn | null = wantU.kind === "TypeDyn" ? wantU
      : ref !== null && ref.inner.kind === "TypeDyn" ? ref.inner : null;
    const heapFnWant = ref !== null && ref.inner.kind === "TypeFn";
    return dynWant === null && !heapFnWant ? null : { wantU, heapWrap, dynWant, heapFnWant };
  };
  /**
   * S5b1-9：擦除校验在叶子上（S5 设计 §4“叶子……在这里校验 E0203、E0512、E0515”）。由 `assertCompat`
   * 在叶子上调用：`want` 已经过壳下推和元组 / 数组逐位拆分，`act` 是叶子自己的类型。
   * - 视图（含 heap/gc 壳里的视图）擦进 `heap dyn` 报 E0203（`heap fn` 不是这条禁令）；
   * - 具体类型擦除为 `dyn` / `heap dyn` 须存在 `impl Trait for T`：目标能匹配而约束不满足报 E0515，都不匹配报 E0512
   *   （裁定 2026-10-30，只查关系存在）。dyn 续传和类型未知不查。
   * 字面量叶子不经这里：`literalCompatCo` 只收能定型为实现了该 trait 的标量的字面量。
   */
  const checkErasureLeaf = (want: TypeExpr, leaf: Expr, act: TypeExpr): void => {
    const ew = erasureWant(want);
    if (ew === null) return;
    const { wantU, heapWrap, dynWant, heapFnWant } = ew;
    /** 变异点 (b2)：视图（含 heap/gc 壳里的视图）擦进 heap dyn 报 E0203。heap fn 不是这条禁令。清空函数体则放行。 */
    const rejectHeapViewErasure = (src0: TypeExpr): boolean => {
      if (heapFnWant) return false;
      let src = src0;
      // 台账 D93：已经是 `heap dyn` / `gc dyn` 的值自己就是堆（托管）盒，不是擦除入口，不是视图；
      // 只有裸 `dyn`（栈借用胖指针）才是视图。不能先剥壳再问内层：剥掉 `heap` 的 `dyn Tr` 会被当成栈视图
      if (src.kind === "TypeRef" && (src.ctor === "heap" || src.ctor === "gc")) {
        if (src.inner.kind === "TypeDyn") return false;
        src = src.inner;
      }
      if (src.kind === "TypeFn") return false;
      return isViewType(predIx, src) === "yes";
    };
    if (heapWrap && rejectHeapViewErasure(act)) {
      diag(E0203, `视图值不得擦除进 \`heap ${heapFnWant ? "fn" : "dyn"}\`（视图借用在装箱后失效）`, leaf.span);
      return;
    }
    if (dynWant === null) return;
    // next/05 §5.3（旁路清单：持有 guard 的类型擦除为 `heap dyn`）：`TreeOnly` 值（guard、冷 Fiber 及含它们的类型）在擦除点报 E0335，`@safe` 不豁免；
    // 于是四种擦除类型的 TreeOnly 恒为假。已经是 dyn 的值续传不是擦除
    if (heapWrap && act.kind !== "TypeDyn" && treeOnlyType(predIx, act) === "yes") {
      diag(E0335, `\`${showType(act)}\` 含 \`TreeOnly\` 值（guard 等），不能擦除进 \`heap dyn\`（next/05 §5.3，\`@safe\` 不豁免）`, leaf.span);
      return;
    }
    const traitName0 = nomName(dynWant.target);
    const eraseTy = act.kind === "TypeRef" ? act.inner : act;
    const dynPass = eraseTy.kind === "TypeDyn"
      || (eraseTy.kind === "TypeName" && (nomName(eraseTy) === "dyn" || nomName(eraseTy) === "mutdyn"));
    const unknown = eraseTy.kind === "TypeName" && (eraseTy.path[0] === "<opaque>" || (!knownName(nomName(eraseTy)) && !ctx.typeParams.has(nomName(eraseTy))));
    if (!dynPass && !unknown && traitImplFor(traitName0, eraseTy) === null) {
      // IT-2 第 5、6 条：目标模式能匹配而约束不满足报 E0515（与方法调用、`<T: Tr>` 实参同码）；目标都不匹配报 E0512
      const byPattern = traitImplMatch(idx, traitName0, eraseTy, null);
      if (byPattern !== null) {
        diag(E0515, `\`${showType(eraseTy)}\` 匹配 \`impl ${traitName0} for ${showType(byPattern.forType)}\` 的目标，但不满足该 impl 的形参约束，不能擦除为 \`${wantU.kind === "TypeRef" ? "heap " : ""}dyn ${traitName0}\``, leaf.span);
      } else {
        diag(E0512, `\`${showType(eraseTy)}\` 未实现 trait \`${traitName0}\`，不能擦除为 \`${wantU.kind === "TypeRef" ? "heap " : ""}dyn ${traitName0}\``, leaf.span);
      }
    }
  };
  // --- E0501：`module X` 与所在文件主干名不符 → 该模块缺配对文件（surface/02 §4；pkg/mod 为包根门面特例） ---
  if (
    file.module !== null &&
    fileStem !== null &&
    fileStem !== "pkg" &&
    fileStem !== "mod" &&
    file.module.path[file.module.path.length - 1] !== fileStem
  ) {
    diag(E0501, `\`module ${file.module.path.join(".")}\` 缺配对文件（找不到 ${file.module.path.join(".")}.jn/.jni）`, file.module.span);
  }

  // --- 声明级检查：错误载荷 + 泛型声明收集（E0305 用） ---
  const generics = new Map<string, { readonly params: readonly string[]; readonly types: readonly TypeExpr[] }>();
  for (const d of file.items) {
    if (d.kind === "StructDecl") {
      const fields = d.members.filter((m) => m.kind === "FieldDecl");
      if (d.typeParams.length) generics.set(uOf(d.name), { params: d.typeParams.map((p) => p.name), types: fields.map((f) => (f as { type: TypeExpr }).type) });
    } else if (d.kind === "EnumDecl") {
      if (d.typeParams.length) {
        generics.set(uOf(d.name), {
          params: d.typeParams.map((p) => p.name),
          types: d.variants.flatMap((v) => [...(v.tuplePayload ?? []), ...(v.recordPayload ?? []).map((f) => f.type)]),
        });
      }
    } else if (d.kind === "ErrorDecl") {
      checkErrorDecl(d, idx, diag);
    } else if (d.kind === "TypeAliasDecl" && d.typeParams.length > 0 && d.targets.length === 1) {
      // 台账 D88：泛型别名也是实例化路径——`type Opt<T> = T?` 后 `Opt<borrow S>`、`type HB<T> = heap T` 后 `HB<S?>` 在使用处报 E0305
      generics.set(uOf(d.name), { params: d.typeParams.map((p) => p.name), types: [d.targets[0]!] });
    }
  }

  const extractBounds = (tps: readonly TypeParam[], base?: ReadonlyMap<string, ReadonlySet<string>>): Map<string, ReadonlySet<string>> => {
    const outMap = new Map<string, ReadonlySet<string>>(base);
    for (const tp of tps) {
      if (tp.isConst) continue;
      const s = new Set<string>();
      for (const b of tp.bounds ?? []) {
        if (b.kind === "TypeName") {
          const bn = nomName(b);
          if (idx.typeSets.has(bn)) continue;
          s.add(bn);
          if (bn === "Ord") s.add("Eq");
        }
      }
      outMap.set(tp.name, s);
    }
    return outMap;
  };

  const extractConstParams = (
    tps: readonly TypeParam[],
    base?: ReadonlyMap<string, TypeExpr>,
  ): Map<string, TypeExpr> => {
    const outMap = new Map<string, TypeExpr>(base);
    for (const tp of tps) {
      if (tp.isConst && tp.constType !== undefined && tp.constType !== null) {
        outMap.set(tp.name, expandTypeAlias(tp.constType) ?? tp.constType);
      }
    }
    return outMap;
  };

  const substTypeParams = (t: TypeExpr, params: readonly TypeParam[], args: readonly TypeExpr[]): TypeExpr =>
    substTypeParamsStatic(t, params, args);

  let activeCandidateSets: ReadonlyMap<string, CandSet> = new Map();

  const satisfiesTrait = (
    t0: TypeExpr,
    traitName: string,
    tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
    depth = 0,
  ): boolean => {
    if (depth > 8) return true;
    const t = expandTypeAlias(t0) ?? t0;
    // R5-M4：`TrivialCopy` 不是 trait impl 而是内建平凡复制性——走存储分类谓词，标量/平凡聚合满足
    if (traitName === "TrivialCopy") {
      return trivialCopyType({ ...predIx, typeParams: ctx.typeParams }, t) !== "no";
    }
    switch (t.kind) {
      case "TypeName": {
        const n = nomName(t);
        if (n === "<opaque>" || n === "Self") return true;
        if (tpBounds.has(n)) {
          if (tpBounds.get(n)!.has(traitName)) return true;
          const cands = activeCandidateSets.get(n);
          if (cands !== undefined && cands.size > 0) {
            // 台账 D189：逐候选按完整类型判 trait 满足（`W<bool>` 与 `W<i64>` 各看各的 impl 目标）
            return candTypes(cands).every((c) => satisfiesTrait(c, traitName, new Map(), depth + 1));
          }
          return false;
        }
        if (FLOATS.has(n)) {
          if (traitName === "Eq" || traitName === "Ord" || traitName === "Hash") return false;
          return traitImplFor(traitName, t, tpBounds, depth) !== null;
        }
        if (SCALARS.has(n) || n === "str" || n === "String" || n === "literal" || n === "Ordering") {
          if (traitName === "Eq" || traitName === "Ord" || traitName === "Hash") return true;
          return traitImplFor(traitName, t, tpBounds, depth) !== null;
        }
        if (n === "Range" || n === "RangeInclusive") {
          const args = t.segArgs[t.segArgs.length - 1] ?? [];
          if (traitName === "Eq") {
            return args.length === 0 || satisfiesTrait(args[0], "Eq", tpBounds, depth + 1);
          }
          if (traitName === "Hash") {
            return (
              args.length === 0 ||
              (satisfiesTrait(args[0], "Eq", tpBounds, depth + 1) &&
                satisfiesTrait(args[0], "Hash", tpBounds, depth + 1))
            );
          }
          return false;
        }
        // 台账 D149：名义类型带 `@operator("==")`（按实例的提供者，与 explicitEqFor 同口径）满足 Eq，与 `impl Eq` 等价（next/01 §1.2 第 2 条“相等比较桥接”）；
        // 不自动带来 Hash（成组一致性规则 1），Ord 仍要求显式 impl Ord
        if (traitName === "Eq" && pickProvider(idx, { kind: "op", op: "==", arity: 2 }, t) !== null) return true;
        if (n === "Vec" || n === "SlotBuf" || n === "SlotPut" || n === "AnyError" || idx.errors.has(n)) {
          return traitImplFor(traitName, t, tpBounds, depth) !== null;
        }
        if (traitImplFor(traitName, t, tpBounds, depth) !== null) return true;
        const stDecl = idx.structs.get(n);
        if (stDecl !== undefined) {
          if (traitName === "Ord") return false;
          if (traitName === "Eq") {
            // P-24：类型头已有显式 Eq impl 的实例族不再走自动派生（`impl Eq for W<i64>` 后 W<u8> 不白得 ==）
            if (dropProviderFor(idx, t) !== null || idx.explicitEq.has(n)) return false;
            const args = t.segArgs[t.segArgs.length - 1] ?? [];
            const fields = stDecl.members.filter(
              (m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl",
            );
            return fields.every((f) =>
              satisfiesTrait(substTypeParams(f.type, stDecl.typeParams, args), "Eq", tpBounds, depth + 1),
            );
          }
          if (traitName === "Hash") {
            if (dropProviderFor(idx, t) !== null || explicitEqFor(idx, t) || idx.explicitEq.has(n)) return false;
            const args = t.segArgs[t.segArgs.length - 1] ?? [];
            const fields = stDecl.members.filter(
              (m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl",
            );
            return fields.every((f) => {
              const ft = substTypeParams(f.type, stDecl.typeParams, args);
              return (
                satisfiesTrait(ft, "Eq", tpBounds, depth + 1) &&
                satisfiesTrait(ft, "Hash", tpBounds, depth + 1)
              );
            });
          }
          return false;
        }
        const enDecl = idx.onlyEnums.get(n);
        if (enDecl !== undefined) {
          if (traitName === "Ord") return false;
          if (traitName === "Eq") {
            if (dropProviderFor(idx, t) !== null || idx.explicitEq.has(n)) return false;
            const args = t.segArgs[t.segArgs.length - 1] ?? [];
            const payloads = enDecl.variants.flatMap((v) => [
              ...(v.tuplePayload ?? []),
              ...(v.recordPayload ?? []).map((f) => f.type),
            ]);
            return payloads.every((pt) =>
              satisfiesTrait(substTypeParams(pt, enDecl.typeParams, args), "Eq", tpBounds, depth + 1),
            );
          }
          if (traitName === "Hash") {
            if (dropProviderFor(idx, t) !== null || explicitEqFor(idx, t) || idx.explicitEq.has(n)) return false;
            const args = t.segArgs[t.segArgs.length - 1] ?? [];
            const payloads = enDecl.variants.flatMap((v) => [
              ...(v.tuplePayload ?? []),
              ...(v.recordPayload ?? []).map((f) => f.type),
            ]);
            return payloads.every((pt) => {
              const ft = substTypeParams(pt, enDecl.typeParams, args);
              return (
                satisfiesTrait(ft, "Eq", tpBounds, depth + 1) &&
                satisfiesTrait(ft, "Hash", tpBounds, depth + 1)
              );
            });
          }
          return false;
        }
        if (NOMINAL_BUILTIN_TYPES.has(n)) return false;
        return true;
      }
      case "TypeRef":
        // 台账 D149：弱柄 `handle T` 内建满足 Eq（next/01 §1.2 第 2 条、next/05 §1.2 第 8 条），不满足 Ord、Hash；主柄 `handle(own) T`、borrow、raw 三者都不满足
        return traitName === "Eq" && t.ctor === "handle" && !t.params.includes("own");
      case "TypeSlice":
      case "TypeArray":
        if (traitName === "Eq") return satisfiesTrait(t.elem, "Eq", tpBounds, depth + 1);
        if (traitName === "Ord") {
          return (
            satisfiesTrait(t.elem, "Eq", tpBounds, depth + 1) &&
            satisfiesTrait(t.elem, "Ord", tpBounds, depth + 1)
          );
        }
        if (traitName === "Hash") {
          return (
            satisfiesTrait(t.elem, "Eq", tpBounds, depth + 1) &&
            satisfiesTrait(t.elem, "Hash", tpBounds, depth + 1)
          );
        }
        return false;
      case "TypeNullable":
        if (traitName === "Eq") return satisfiesTrait(t.inner, "Eq", tpBounds, depth + 1);
        // 台账 D142：`T?` 一律不满足 `Ord`（`null` 没有天然的排位），即使 `T: Ord`
        if (traitName === "Ord") return false;
        if (traitName === "Hash") {
          return (
            satisfiesTrait(t.inner, "Eq", tpBounds, depth + 1) &&
            satisfiesTrait(t.inner, "Hash", tpBounds, depth + 1)
          );
        }
        return false;
      case "TypeTuple":
        if (t.items.length === 1) return satisfiesTrait(t.items[0], traitName, tpBounds, depth + 1);
        if (t.items.length < 1 || t.items.length > 8) return false;
        if (traitName === "Eq") return t.items.every((i) => satisfiesTrait(i, "Eq", tpBounds, depth + 1));
        if (traitName === "Ord") {
          return t.items.every(
            (i) =>
              satisfiesTrait(i, "Eq", tpBounds, depth + 1) &&
              satisfiesTrait(i, "Ord", tpBounds, depth + 1),
          );
        }
        if (traitName === "Hash") {
          return t.items.every(
            (i) =>
              satisfiesTrait(i, "Eq", tpBounds, depth + 1) &&
              satisfiesTrait(i, "Hash", tpBounds, depth + 1),
          );
        }
        return false;
      default:
        return false;
    }
  };

  const satisfiesOrd = (t: TypeExpr, tpBounds: ReadonlyMap<string, ReadonlySet<string>>): boolean =>
    satisfiesTrait(t, "Ord", tpBounds);

  /** P-23 §2.3 第 5 条：区间「迭代」的 T: Int 约束（isize/usize 经 expandTypeAlias 展开入集） */
  const INT_SET: CandSet = new Map((BUILTIN_TYPE_SET_ALIASES["Int"] ?? []).map((n) => [n, { kind: "TypeName", path: [n], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr] as const));

  const computeCandidateSet = (tp: TypeParam, emitEmptyDiag: boolean): CandSet | null => {
    if (tp.isConst) return null;
    let cands: Map<string, TypeExpr> | null = null;
    const put = (m: Map<string, TypeExpr>, t: TypeExpr): void => { m.set(keyOf(t), t); };
    if (tp.unionBounds && tp.unionBounds.length > 0) {
      cands = new Map<string, TypeExpr>();
      for (const ub of tp.unionBounds) {
        if (ub.kind === "TypeName" && ub.path.length === 1 && (ub.segArgs[0]?.length ?? 0) === 0) {
          const bName = ub.path[0]!;
          const setMembers = idx.typeSets.get(bName);
          if (setMembers !== undefined) {
            for (const m of setMembers) put(cands, expandTypeAlias(m) ?? m);
            continue;
          }
        }
        const resolved = expandTypeAlias(ub) ?? ub;
        put(cands, resolved);
      }
    }
    const traitBounds: string[] = [];
    for (const b of tp.bounds ?? []) {
      if (b.kind === "TypeName") {
        const bName = nomName(b);
        const setMembers = idx.typeSets.get(bName);
        if (setMembers !== undefined) {
          if (cands === null) {
            cands = new Map<string, TypeExpr>();
            for (const m of setMembers) put(cands, expandTypeAlias(m) ?? m);
          } else {
            const setLookup = new Set(setMembers.map((m) => keyOf(expandTypeAlias(m) ?? m)));
            cands = new Map([...cands].filter(([k]) => setLookup.has(k)));
          }
        } else {
          traitBounds.push(bName);
        }
      }
    }
    if (cands !== null && traitBounds.length > 0) {
      cands = new Map(
        [...cands].filter(([, t]) =>
          traitBounds.every((tr) =>
            // 台账 D189：按候选的完整类型判（不丢实例实参）
            satisfiesTrait(t, tr, new Map()),
          ),
        ),
      );
      if (cands.size === 0 && emitEmptyDiag) {
        diag(
          E0515,
          `类型形参 \`${tp.name}\` 的候选类型集与 Trait 约束 \`${traitBounds.join(" + ")}\` 交集为空`,
          tp.span,
        );
      }
    }
    return cands;
  };

  const extractCandidateSets = (
    tps: readonly TypeParam[],
    base?: ReadonlyMap<string, CandSet>,
    emitEmptyDiag = false,
  ): Map<string, CandSet> => {
    const outMap = new Map<string, CandSet>(base);
    for (const tp of tps) {
      const s = computeCandidateSet(tp, emitEmptyDiag);
      if (s !== null) outMap.set(tp.name, s);
    }
    return outMap;
  };

  /** 类型规范化后按身份键比较（`typeSame` 依赖函数声明提升后才就绪的上下文，这里在 walkTypes 期就会被调，所以用结构键） */
  const candNorm = (t: TypeExpr): TypeExpr => expandTargetAlias(expandTypeAlias(t) ?? t);
  const mentionsOpaqueTy = (t: TypeExpr): boolean =>
    (t.kind === "TypeName" && nomName(t) === "<opaque>") || typeChildren(t).some(mentionsOpaqueTy);
  /** 候选集里是否有与 `t` 相同的候选：完整类型比较（`W<bool>` 不是 `W<i64>`）；`t` 里有不可证的占位（`<opaque>`）时按头名放行（能力域，与 typeSame 同口径） */
  const candHas = (cands: CandSet, t: TypeExpr): boolean => {
    const tn = candNorm(t);
    const tk = keyOf(tn);
    return candTypes(cands).some((c) => {
      const cn = candNorm(c);
      return keyOf(cn) === tk || (mentionsOpaqueTy(tn) && typeHeadName(cn) === typeHeadName(tn));
    });
  };
  const satisfiesCandidateSet = (
    arg0: TypeExpr,
    cands: CandSet,
    curSets: ReadonlyMap<string, CandSet>,
  ): boolean => {
    // P-23：isize/usize 是目标别名（isize→i64、usize→u64）——先规范化再查候选集
    const arg = candNorm(arg0);
    if (arg.kind === "TypeName" && arg.path.length === 1 && (arg.segArgs[0]?.length ?? 0) === 0) {
      const n = arg.path[0]!;
      if ( n === "<opaque>" || n === "Self") return true;
      const subSet = curSets.get(n);
      // 台账 D189：类型形参逐候选按完整类型落在要求的候选集内
      if (subSet !== undefined) return candTypes(subSet).every((x) => candHas(cands, x));
    }
    return candHas(cands, arg);
  };

  /**
   * IT-2 第 5 条：目标匹配得出替换表之后，校验 impl 头部每个形参的全部约束——trait bound 和候选类型集，
   * 与方法调用处（R5-B11）同一口径。外层泛型形参是刚性的，按 `tpBounds` / 当前候选集判定（IT-2 第 3 条）。
   * 不引用 `knownName`：`walkTypes` 在它初始化之前就会经 `satisfiesTrait` 走到这里。
   * 未知类型名不放行（S2.1b 默认拒绝）；`<opaque>`、`Self` 由 `satisfiesTrait` / `satisfiesCandidateSet` 放行。
   */
  /**
   * S5b1-11（台账 D5）：impl 形参约束的唯一校验——列出全部不满足项（`bound` 为 null 表示候选类型集不满足）。
   * 擦除、`<T: Tr>` 实参、内建能力判定（经 `implBoundsOk`）与方法调用处（R5-B11）共用。
   */
  const implBoundFailures = (
    e: ImplEntity,
    theta: ReadonlyMap<string, TypeExpr>,
    tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
    depth: number,
    all: boolean,
  ): { tp: TypeParam; arg: TypeExpr; bound: string | null }[] => {
    const fails: { tp: TypeParam; arg: TypeExpr; bound: string | null }[] = [];
    for (const tp of e.decl.typeParams) {
      if (tp.isConst) continue;
      const arg = theta.get(tp.name);
      if (arg === undefined || arg.kind === "TypeConstArg") continue;
      const aE = expandTypeAlias(arg) ?? arg;
      const reqSet = computeCandidateSet(tp, false);
      if (reqSet !== null && !satisfiesCandidateSet(aE, reqSet, activeCandidateSets)) {
        fails.push({ tp, arg: aE, bound: null });
        if (!all) return fails;
      }
      for (const b of tp.bounds ?? []) {
        if (b.kind !== "TypeName" || idx.typeSets.has(nomName(b))) continue;
        if (!satisfiesTrait(aE, nomName(b), tpBounds, depth + 1)) {
          fails.push({ tp, arg: aE, bound: nomName(b) });
          if (!all) return fails;
        }
      }
    }
    return fails;
  };
  const implBoundsOk = (
    e: ImplEntity,
    theta: ReadonlyMap<string, TypeExpr>,
    tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
    depth: number,
  ): boolean => implBoundFailures(e, theta, tpBounds, depth, false).length === 0;

  /** 检查器内的 trait impl 实例匹配：目标模式匹配且 impl 约束满足（擦除、`<T: Tr>` 实参、内建能力判定共用） */
  const traitImplFor = (
    trait: string,
    ty: TypeExpr,
    tpBounds: ReadonlyMap<string, ReadonlySet<string>> = ctx.typeParams,
    depth = 0,
  ): ImplEntity | null => traitImplMatch(idx, trait, ty, (e, theta) => implBoundsOk(e, theta, tpBounds, depth));

  const checkConstGenericArg = (
    arg: TypeExpr,
    tp: TypeParam,
    curConstParams: ReadonlyMap<string, TypeExpr>,
    span: SourceSpan,
  ): void => {
    const wantType = expandTypeAlias(tp.constType ?? null);
    const wantScalar = scalarOf(wantType);
    if (arg.kind === "TypeConstArg") {
      evalConstVal(arg.expr, wantType, new Set(), curConstParams, true);
      return;
    }
    if (arg.kind === "TypeName" && arg.path.length <= 2 && (arg.segArgs[arg.path.length - 1]?.length ?? 0) === 0) {
      const ident = arg.path.join(".");
      const cpTy = arg.path.length === 1 ? curConstParams.get(ident) : undefined;
      if (cpTy !== undefined) {
        const gotScalar = scalarOfResolved(cpTy);
        if (wantScalar !== null && gotScalar !== null && wantScalar !== gotScalar) {
          diag(E0344, `const 泛型实参 \`${ident}\` 类型 \`${gotScalar}\` 与形参 \`const ${tp.name}: ${wantScalar}\` 不符`, span);
        }
        return;
      }
      if (BUILTIN_CONST_MAP[ident] !== undefined) {
        return;
      }
      if (idx.constDecls.has(ident)) {
        const cv = evalConstDeclByKey(ident, new Set(), true);
        if (cv !== null && cv.kind === "int" && wantScalar !== null && wantScalar in INT_RANGES) {
          fitConstInt(cv.v, wantScalar, span, true);
        }
        return;
      }
    }
    diag(E0344, `泛型形参 \`const ${tp.name}\` 需要编译期常量实参，不能传入类型或运行期变量 \`${typeHeadName(arg)}\``, span);
  };

  // --- TypeExpr 全树：E0304 / E0305 / E0340 / E0343 / E0344 / E0515 ---
  const seen = new Set<object>();
  const walkTypes = (
    v: unknown,
    tpBounds: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
    tpSets: ReadonlyMap<string, CandSet> = new Map(),
    constParams: ReadonlyMap<string, TypeExpr> = new Map(),
    inBoundOrAliasDef = false,
  ): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const i of v) walkTypes(i, tpBounds, tpSets, constParams, inBoundOrAliasDef);
      return;
    }
    const rec = v as Record<string, unknown>;
    let curBounds = tpBounds;
    let curSets = tpSets;
    let curConstParams = constParams;
    if (
      Array.isArray(rec.typeParams) &&
      rec.typeParams.length > 0 &&
      typeof (rec.typeParams[0] as { kind?: string }).kind === "string" &&
      (rec.typeParams[0] as { kind: string }).kind === "TypeParam"
    ) {
      const tps = rec.typeParams as readonly TypeParam[];
      for (const tp of tps) {
        if (tp.isConst) {
          const ct = expandTypeAlias(tp.constType ?? null);
          const sc = scalarOf(ct);
          if (sc === null || !DISCRETE_CONST_SCALARS.has(sc)) {
            diag(
              E0344,
              `\`const ${tp.name}\` 泛型形参类型必须为离散标量（整数、bool、char），禁止使用 \`${tp.constType ? typeHeadName(tp.constType) : "unknown"}\``,
              tp.span,
            );
          }
        }
      }
      curBounds = extractBounds(tps, tpBounds);
      curSets = extractCandidateSets(tps, tpSets, true);
      curConstParams = extractConstParams(tps, constParams);
    }
    if (typeof rec.kind === "string" && TYPE_KINDS.has(rec.kind)) {
      const t = v as TypeExpr;
      const invalidUnionSpan = (t as { invalidUnionSpan?: SourceSpan }).invalidUnionSpan;
      if (invalidUnionSpan !== undefined) {
        diag(E0343, `内联类型并集 \`A | B\` 仅允许出现在 \`type\` 别名右侧或泛型形参约束位 \`<T: A | B>\`，禁止直接用作值类型`, invalidUnionSpan);
      }
      if (isRefCtor(t)) {
        const innerResolved = expandTypeAlias(t.inner) ?? t.inner;
        if (isRefCtor(innerResolved)) {
          diag(E0304, `引用构造器 \`${t.ctor}\` 直接嵌套了引用构造器 \`${innerResolved.ctor}\``, t.span);
        } else if (nullableInner(t.ctor, innerResolved)) {
          diag(E0304, `引用构造器 \`${t.ctor}\` 的直接内层不得为 \`T?\`（含分组 \`(T?)\`）：可空指针写 \`${t.ctor}? T\`，要装可空值经具名 struct 字段`, t.span);
        }
        // 台账 D89（next/00 §1.7.1 矩阵“视图”列）：句柄与 guard 的载荷是视图（切片、`str`、栈 `dyn` 等）报 E0203；
        // `heap` 一族的同一条禁令在所有权检查器（checkViewContainer）按核心类型判
        if ((t.ctor === "handle" || t.ctor === "borrow") && isViewType(predIx, innerResolved) === "yes") {
          diag(E0203, `\`${t.ctor}\` 的载荷不得是视图类型 \`${showType(innerResolved)}\`（句柄表项与 guard 都不能指向借用视图）`, t.span);
        }
      }
      if (t.kind === "TypeNullable") {
        // 裁定 P-20 第 6 项（附录 F）：引用构造器外层 `?` 仅对 heap / gc / arena('a) / handle(own) / raw 合法；
        // `borrow? T`、`borrow(mut)? T`（含分组与别名展开）报 E0304（泛型实参代入后出现的由 nestedRefAfterSubst 报 E0305）
        const innerResolved = expandTypeAlias(t.inner) ?? t.inner;
        // 裁定 P-20 第 11 项（别名展开同查）：别名展开后的 `handle? T`（弱柄）同样报 E0301；直接写出的由 type_wellformed 报，这里只补别名路径
        if (t.inner.kind !== "TypeRef" && isRefCtor(innerResolved) && innerResolved.ctor === "handle" && !innerResolved.params.includes("own")) {
          diag(E0301, "handle? T 叠加了冗余的可空：弱柄自身已含 null（类型别名展开后同样检查）", t.span);
        }
        if (isRefCtor(innerResolved) && innerResolved.ctor === "borrow") {
          diag(E0304, `引用构造器 \`borrow\` 不能有外层 \`?\`：guard 是栈帧内的借用锁，没有“空位”（引用构造器外层 \`?\` 仅对 heap / gc / arena('a) / handle(own) / raw 合法）`, t.span);
        }
      }
      if (t.kind === "TypeArray") {
        if (t.lenExpr !== undefined) {
          if (t.lenExpr.kind === "TypeQueryExpr") {
            if (evalArrayLen(t, idx.typeQueryContext, new Set(curBounds.keys())) === null) {
              diag(E0340, `定长数组长度 \`${t.len}\` 的目标类型无编译期静态定长布局（禁止 void/never/dyn 或开放泛型类型形参）`, t.lenExpr.span);
            }
          } else {
            const cv = evalConstVal(t.lenExpr, ISIZE, new Set(), curConstParams, true);
            if (cv !== null && cv.kind === "int") {
              if (cv.v < 0n) {
                diag(E0344, `定长数组长度必须 >= 0，当前求值结果为 \`${cv.v}\``, t.lenExpr.span);
              } else {
                (t as { len: string }).len = String(cv.v);
              }
            } else if (cv !== null && cv.kind !== "abstract") {
              diag(E0344, `定长数组长度表达式必须为整数类型`, t.lenExpr.span);
            }
          }
        } else {
          const litN = intLitValue(t.len);
          if (litN !== null && litN < 0n) {
            diag(E0344, `定长数组长度必须 >= 0，当前为 \`${litN}\``, t.span);
          }
        }
      }
      if (t.kind === "TypeName") {
        const head = t.path[t.path.length - 1];
        if (!inBoundOrAliasDef && t.path.length === 1 && idx.typeSets.has(head)) {
          diag(E0343, `类型集别名 \`${head}\` 仅允许用于泛型约束位 \`<T: ${head}>\`，禁止直接用作值类型`, t.span);
        }
        if (INTERNAL_BUILTIN_TYPES.has(head) && head !== "Result" && head !== "Option") {
          diag(E0339, `编译器内部哨兵类型 \`${head}\` 不允许在用户源码中直接引用`, t.span);
        }
        const g = generics.get(head);
        const args = t.segArgs[t.path.length - 1] ?? [];
        if (g && args.length === g.params.length && args.length > 0) {
          const subst = new Map<string, TypeExpr>();
          g.params.forEach((p, i) => subst.set(p, expandTypeAlias(args[i]) ?? args[i]));
          for (const ft of g.types) {
            if (nestedRefAfterSubst(ft, subst)) {
              diag(E0305, `\`${t.path.join(".")}<…>\` 实例化后出现引用构造器直接嵌套`, t.span);
              break;
            }
          }
        }
        const decl = idx.structs.get(head) ?? idx.onlyEnums.get(head) ?? idx.typeAliases.get(head);
        if (decl && args.length === decl.typeParams.length && args.length > 0) {
          const savedSets = activeCandidateSets;
          activeCandidateSets = curSets;
          decl.typeParams.forEach((tp, i) => {
            const arg = args[i]!;
            if (tp.isConst) {
              checkConstGenericArg(arg, tp, curConstParams, arg.span);
              return;
            }
            if (arg.kind === "TypeConstArg") {
              diag(E0344, `类型形参 \`${tp.name}\` 不能传入常量表达式实参`, arg.span);
              return;
            }
            const reqSet = computeCandidateSet(tp, false);
            if (reqSet !== null && !satisfiesCandidateSet(arg, reqSet, curSets)) {
              diag(E0515, `\`${head}<${typeHeadName(arg)}>\` 的类型实参不在形参 \`${tp.name}\` 的候选类型集内`, t.span);
            }
            for (const b of tp.bounds ?? []) {
              if (b.kind === "TypeName") {
                const bName = nomName(b);
                if (idx.typeSets.has(bName)) continue;
                if (!satisfiesTrait(arg, bName, curBounds)) {
                  diag(E0515, `\`${head}<${typeHeadName(arg)}>\` 的类型实参不满足 \`${bName}\` 约束`, t.span);
                }
              }
            }
          });
          activeCandidateSets = savedSets;
        }
      }
    }
    const isAliasDecl = rec.kind === "TypeAliasDecl";
    const isTypeParam = rec.kind === "TypeParam";
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k) || k === "lenExpr" || k === "constType") continue;
      const childInBoundOrAlias =
        inBoundOrAliasDef ||
        (isAliasDecl && k === "targets") ||
        (isTypeParam && (k === "bounds" || k === "unionBounds"));
      walkTypes(val, curBounds, curSets, curConstParams, childInBoundOrAlias);
    }
  };
  walkTypes(file);

  // --- P-17：顶层与成员 ConstDecl 编译期求值验证（E0342 / E0344） ---
  const verifyConstDecl = (key: string, d: ConstDecl): void => {
    if (!isValidConstType(d.type)) {
      diag(
        E0344,
        `\`const ${d.name}\` 的类型 \`${typeHeadName(d.type)}\` 不在编译期常量允许的标量/字节切片/定长数组/元组集合内`,
        d.type.span,
      );
      return;
    }
    evalConstDeclByKey(key, new Set(), true);
  };
  for (const d of file.items) {
    if (d.kind === "ConstDecl") {
      verifyConstDecl(uOf(d.name), d);
    } else if (d.kind === "StructDecl") {
      for (const m of d.members) {
        if (m.kind === "ConstDecl") verifyConstDecl(`${uOf(d.name)}.${m.name}`, m);
      }
    } else if (d.kind === "ImplDecl") {
      const ownerT = d.forType ?? ({ kind: "TypeName", path: d.target.path, segArgs: d.target.segArgs, declKey: d.target.declKey, declSegs: d.target.declSegs } as TypeExpr);
      const owner = ownerT.kind === "TypeName" ? nomName(ownerT) : nomName(d.target);
      for (const m of d.members) {
        if (m.kind === "ConstDecl") verifyConstDecl(`${owner}.${m.name}`, m);
      }
    }
  }

  const typeIdEntries: TypeIdEntry[] = [];
  for (const d of file.items) {
    if (d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
      if (d.kind === "ErrorDecl" || d.typeParams.length === 0) {
        const tn: TypeName = declTy(d.name, [], d.span);
        const { pkgModKey, canonicalKey } = canonicalTypeParts(tn, idx.typeQueryContext);
        typeIdEntries.push({ pkgModKey, canonicalKey, span: d.span });
      }
    }
  }

  const fnTypeidParams = new Map<string, ReadonlySet<string>>();
  const scanTypeidParams = (node: unknown, tpNames: ReadonlySet<string>, acc: Set<string>): void => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) scanTypeidParams(item, tpNames, acc);
      return;
    }
    const r = node as Record<string, unknown>;
    if (r.kind === "TypeQueryExpr" && r.op === "typeid") {
      const target = r.targetType as TypeExpr;
      if (target.kind === "TypeName" && target.path.length === 1 && (target.segArgs[0]?.length ?? 0) === 0) {
        if (tpNames.has(target.path[0])) acc.add(target.path[0]);
      }
    }
    for (const [k, val] of Object.entries(r)) {
      if (!NON_CHILD_KEYS.has(k)) scanTypeidParams(val, tpNames, acc);
    }
  };
  for (const [fnName, fnDecl] of idx.fns) {
    if (fnDecl.typeParams.length > 0 && fnDecl.body !== null) {
      const tpNames = new Set(fnDecl.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name));
      const acc = new Set<string>();
      scanTypeidParams(fnDecl.body, tpNames, acc);
      if (acc.size > 0) fnTypeidParams.set(fnName, acc);
    }
  }

  // ================= 语句/表达式遍历 =================

  interface FnCtx {
    readonly ret: TypeExpr | null;
    /** 返回规格带 `! E` 时的错误规格（S1.6：`return g()` 转发同错误的可失败调用） */
    readonly retError?: ReturnSpec["error"];
    /**
     * 当前函数 / 闭包的返回类型是否可空（作用于 `T?` 的 `expr?` 以 `null` 提前返回，须有可空的返回类型承载；core/04 §4，D90）：
     * `no` = 声明了返回类型且不可空，或没有声明（`void`）；`unknown` = 闭包没写返回类型（推断）、非函数上下文（契约、不变式）
     */
    readonly nullableRet?: "yes" | "no" | "unknown";
    readonly typeParams: ReadonlyMap<string, ReadonlySet<string>>;
    readonly typeParamSets: ReadonlyMap<string, CandSet>;
    readonly constParams: ReadonlyMap<string, TypeExpr>;
    /** `impl … for S` 里的 `Self` 就是 `S`：字面量进 `Self` 位置按它判；trait 默认方法里 `Self` 是形参（在 `typeParams` 里），其余为 null */
    readonly selfImpl?: TypeExpr | null;
    /** 正在检查的 `rcheck` 围栏（由外向内）。闭包 / 函数体另起 `ctx`，围栏随之“挂起”（闭包体里的 `return` 是闭包的出口，不是围栏的出口） */
    readonly fences?: readonly Fence[];
  }
  /**
   * `rcheck(x, …) { … }` 围栏（next/05 §5.1）：`roots` 是清单里的对象（进入围栏时的绑定类型，用来认“取的还是不是清单里的那个对象”）。
   * 本检查器只做产生点（清单路径进 `borrow T` 位写 `RcheckGuard` 转换，`borrow(mut) T` 报 E0326）；guard 的来源传递与逃逸（E0227）
   * 全部在所有权检查器里判（结构设计卡 §2.1，台账 D108），这里不再维护 guard 名字表
   */
  interface Fence {
    readonly roots: ReadonlyMap<string, TypeExpr | undefined>;
  }
  let ctx: FnCtx = { ret: null, typeParams: new Map(), typeParamSets: new Map(), constParams: new Map() };

  /**
   * 变体路径（`B.X`、`BB.X`、`lib.a.E.X`）的变体信息。属主是类型别名时（`type BB = B`）按展开后的名义类型查——别名和直写同判（台账 T4-M2）。
   * 限定写法（有属主）只按属主查，查不到就是没有这个变体；裸变体名（没有属主）才按声明序取第一个同名变体
   */
  const variantOf = (tn: TypeName): VariantInfo | null => {
    const vp = variantPathOf(tn);
    if (vp.owner === null) return idx.variants.get(vp.member) ?? null;
    let owner = vp.owner;
    const ownerSegs = tn.declKey !== undefined && tn.declSegs !== undefined && tn.declSegs < tn.path.length ? tn.declSegs : tn.path.length - 1;
    if (ownerSegs >= 1 && tn.declKey !== undefined) {
      const head = { ...tn, path: tn.path.slice(0, ownerSegs), segArgs: tn.segArgs.slice(0, ownerSegs), declSegs: ownerSegs } as TypeName;
      const ex = expandTypeAlias(head);
      if (ex !== null && ex.kind === "TypeName") owner = nomName(ex);
    }
    return idx.variants.get(`${owner}.${vp.member}`) ?? null;
  };

  /** 模式头作为类型名的唯一名，别名已展开（`type RR = R` 之后的 `RR { tag: x }` 与 `R { tag: x }` 同判；台账 T4-M2、M3） */
  const patHeadName = (tn: TypeName): string => {
    const ex = tn.declKey !== undefined && tn.declSegs === tn.path.length ? expandTypeAlias(tn) : tn;
    return ex !== null && ex.kind === "TypeName" ? nomName(ex) : nomName(tn);
  };

  const wrapBuiltinRet = (okRet: TypeExpr | null, err: string | null, span: SourceSpan): TypeExpr | null => {
    if (okRet === null) return null;
    if (err === null) return okRet;
    return {
      kind: "TypeResult",
      ok: okRet,
      error: {
        kind: "ErrorSingle",
        target: { kind: "TypeName", path: [err], segArgs: [[]], span },
        span,
      },
      span,
    } as TypeExpr;
  };

  /**
   * 句柄的内建方法（闭集，next/05 §1.4、§2.2、§2.3，登记在 next/10 表 4）：`weak`（只有主柄）、`get`、`get_mut`、`is_borrowed`、`eq`（只有弱柄，C15 规范化判等）。
   * 句柄不自动脱壳（P20-R4）：除此之外的成员都不存在（调用方报 E0339）。成员查找与签名推导共用这一处
   */
  const handleMethodSig = (h: Extract<TypeExpr, { kind: "TypeRef" }>, name: string, span: SourceSpan): { params: readonly (TypeExpr | null)[]; ret: TypeExpr | null } | null => {
    const own = h.params.includes("own");
    const m = (own ? OWNER_HANDLE_METHODS : WEAK_HANDLE_METHODS).find((x) => x.name === name);
    if (m === undefined) return null;
    const guard = (params: readonly string[]): TypeExpr => ({ kind: "TypeRef", ctor: "borrow", params, brand: null, inner: h.inner, span } as TypeExpr);
    const bool = { kind: "TypeName", path: ["bool"], segArgs: [[]], span } as TypeExpr;
    const ret: TypeExpr | null =
      m.ret === "weak" ? ({ kind: "TypeRef", ctor: "handle", params: [], brand: null, inner: h.inner, span } as TypeExpr)
      : m.ret === "guard" ? wrapBuiltinRet(guard([]), "HandleError", span)
      : m.ret === "guard_mut" ? wrapBuiltinRet(guard(["mut"]), "HandleError", span)
      : bool;
    return { params: m.otherArg ? [h] : [], ret };
  };

  const memCallKind = (e: Extract<Expr, { kind: "CallExpr" }>): "swap" | "replace" | "take" | null => {
    const c = e.callee;
    if (c.kind === "IdentExpr") {
      if (c.name === "__jn_mem_swap") return "swap";
      if (c.name === "__jn_mem_replace") return "replace";
      if (c.name === "__jn_mem_take") return "take";
      if (c.name === "swap" || c.name === "replace" || c.name === "take") {
        const fn = idx.fns.get(identName(c));
        if (fn === undefined || fn.typeParams.length === 1) return c.name;
      }
    }
    if (c.kind === "FieldExpr") {
      const isMemTarget =
        (c.target.kind === "IdentExpr" && c.target.name === "mem") ||
        (c.target.kind === "FieldExpr" &&
          c.target.target.kind === "IdentExpr" &&
          c.target.target.name === "std" &&
          c.target.name === "mem");
      if (isMemTarget && (c.name === "swap" || c.name === "replace" || c.name === "take")) {
        return c.name;
      }
    }
    return null;
  };

  const hasUnresolvedTraitBound = (tpName: string): boolean => {
    const bs = ctx.typeParams.get(tpName);
    if (bs === undefined) return false;
    for (const b of bs) {
      if (!idx.traits.has(b) && !AUTO_MARKER_TRAITS.has(b)) return true;
    }
    return false;
  };

  const findTraitBoundMethod = (tpName: string, methodName: string, isAssoc: boolean): FnDecl | null => {
    const bs = ctx.typeParams.get(tpName);
    if (bs === undefined) return null;
    for (const bName of bs) {
      const tr = idx.traits.get(bName);
      if (tr === undefined) continue;
      for (const m of tr.members) {
        if (m.kind === "FnDecl" && m.name === methodName) {
          const hasSelf = m.params.length > 0 && m.params[0].isSelf;
          if (isAssoc ? !hasSelf : hasSelf) return m;
        }
      }
    }
    return null;
  };

  const findTraitBoundOperator = (tpName: string, op: string, arity: number): FnDecl | null => {
    const bs = ctx.typeParams.get(tpName);
    if (bs === undefined) return null;
    for (const bName of bs) {
      const tr = idx.traits.get(bName);
      if (tr === undefined) continue;
      for (const m of tr.members) {
        if (m.kind === "FnDecl" && m.params.length === arity && operatorOf(m, null) === op) return m;
      }
    }
    return null;
  };

  /**
   * 类型集分派的方法签名里，把候选类型本身（按完整类型比较，`W<i64>` 不是 `W<bool>`）与 `Self` 换成类型形参（台账 D189；
   * 原 `substSelfOrName` 只认无实参的裸名，带实例实参的候选换不掉）
   */
  const substCand = (t: TypeExpr | null, cand: TypeExpr, toType: TypeExpr): TypeExpr | null => {
    if (t === null) return null;
    const ck = keyOf(candNorm(cand));
    const walk = (x: TypeExpr): TypeExpr => {
      if (x.kind === "TypeName" && x.path.length === 1 && x.path[0] === "Self" && (x.segArgs[0]?.length ?? 0) === 0) return toType;
      if (keyOf(candNorm(x)) === ck) return toType;
      switch (x.kind) {
        case "TypeNullable": return { ...x, inner: walk(x.inner) };
        case "TypeResult": return { ...x, ok: walk(x.ok) };
        case "TypeSlice": case "TypeArray": return { ...x, elem: walk(x.elem) };
        case "TypeTuple": return { ...x, items: x.items.map(walk) };
        case "TypeRef": return { ...x, inner: walk(x.inner) };
        case "TypeName": return x.segArgs.some((sa) => sa.length > 0) ? { ...x, segArgs: x.segArgs.map((sa) => sa.map(walk)) } : x;
        default: return x;
      }
    };
    return walk(t);
  };

  const substSelfOrName = (t: TypeExpr | null, fromName: string, toType: TypeExpr): TypeExpr | null => {
    if (t === null) return null;
    if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
      if (t.path[0] === "Self" || t.path[0] === fromName) return toType;
    }
    if (t.kind === "TypeNullable") {
      return { ...t, inner: substSelfOrName(t.inner, fromName, toType) ?? t.inner };
    }
    if (t.kind === "TypeResult") {
      return { ...t, ok: substSelfOrName(t.ok, fromName, toType) ?? t.ok };
    }
    if (t.kind === "TypeSlice") {
      return { ...t, elem: substSelfOrName(t.elem, fromName, toType) ?? t.elem };
    }
    if (t.kind === "TypeArray") {
      return { ...t, elem: substSelfOrName(t.elem, fromName, toType) ?? t.elem };
    }
    return t;
  };

  const resolveNominalHost = (rawName: string): string => {
    const al = idx.typeAliases.get(rawName);
    if (al !== undefined && al.typeParams.length === 0) {
      const resolved = expandTypeAlias(al.targets[0] ?? null);
      if (resolved?.kind === "TypeName") return nomName(resolved);
    }
    return rawName;
  };

  /** 调用签名（参数类型 + 返回类型；self 形参已剔除）；自由函数 / impl 方法 / 变体载荷 / 内建 */
  /** 调用结果的完整类型：`T ! E` 包成 TypeResult，未处理的错误才会在 §1.4 位置被查出。 */
  const fullRet = (r: ReturnSpec | null | undefined, span: SourceSpan): TypeExpr | null => {
    // S2.1b-3：无 `->` 标注 = void 返回（surface/01 §2）——不给 null 让调用点按「推不出」兜底
    if (r === null || r === undefined) return { kind: "TypeName", path: ["void"], segArgs: [[]], span } as TypeExpr;
    if (r.error !== null && r.error !== undefined && r.type !== null) {
      return { kind: "TypeResult", ok: r.type, error: r.error, span } as TypeExpr;
    }
    return r.type;
  };
  const fnTypeOfBinding = (t0: TypeExpr | undefined): Extract<TypeExpr, { kind: "TypeFn" }> | null => {
    let t = t0 === undefined ? null : expandTypeAlias(t0);
    if (t?.kind === "TypeNullable") t = t.inner;
    if (t?.kind === "TypeRef") t = t.inner;
    return t?.kind === "TypeFn" ? t : null;
  };
  /** R3-B2：调用点泛型实参推导——按形参类型与实参类型结构合一，找 `tp` 的绑定。
   *  覆盖：裸名（`x: T`）、数组长度（`[N]u8`）、名义实参嵌套（`Gn<M>` → M:=3）、可空/切片/元组/Result 递归。 */
  const unifyForParam = (pt: TypeExpr, at: TypeExpr | null, tp: TypeParam, span: SourceSpan): TypeExpr | null => {
    if (at === null) return null;
    const pte = expandTypeAlias(pt) ?? pt;
    const ate = expandTypeAlias(at) ?? at;
    const bareName = (t: TypeExpr): string | null =>
      t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 ? t.path[0]! : null;
    const bn = bareName(pte);
    if (bn === tp.name) {
      if (tp.isConst) {
        // 常量位（`Gn<M>` / `[M]u8` 的实参位形态）：实参按 TypeConstArg 绑定；常量形参名 TypeName 原样转发
        if (ate.kind === "TypeConstArg") return ate;
        if (ate.kind === "TypeName" && ate.path.length === 1 && ctx.constParams.has(ate.path[0]!)) return ate;
        return null;
      }
      return ate;
    }
    if (pte.kind === "TypeArray" && ate.kind === "TypeArray") {
      if (tp.isConst && pte.lenExpr?.kind === "IdentExpr" && pte.lenExpr.name === tp.name) {
        const lenE: Expr | null = ate.lenExpr
          ?? (ate.len !== "" ? ({ kind: "LiteralExpr", litKind: "int", value: ate.len, span } as unknown as Expr) : null);
        if (lenE !== null) return { kind: "TypeConstArg", expr: lenE, span } as TypeExpr;
      }
      return unifyForParam(pte.elem, ate.elem, tp, span);
    }
    if (pte.kind === "TypeName" && ate.kind === "TypeName") {
      // 泛型实参只附着在类型段上，模块前缀段没有（E0318）：两侧按末段对齐，不按下标——同一个类型 `W<T>` 在形参里写 `a.W<T>`（两段），
      // 在 `a` 模块的声明里是 `W<i64>`（一段），按下标配对会把模块段的空实参和类型段的实参错开（台账 D67）
      for (let k = 0; k < pte.segArgs.length && k < ate.segArgs.length; k++) {
        const pa = pte.segArgs[pte.segArgs.length - 1 - k]!, aa = ate.segArgs[ate.segArgs.length - 1 - k]!;
        for (let j = 0; j < pa.length && j < aa.length; j++) {
          const r = unifyForParam(pa[j]!, aa[j]!, tp, span);
          if (r !== null) return r;
        }
      }
      return null;
    }
    if (pte.kind === "TypeNullable" && ate.kind === "TypeNullable") return unifyForParam(pte.inner, ate.inner, tp, span);
    // P-25 VC-5 第 3 类：形参 `[]T` 只与 `[]U` 合一，不从 `[N]U` / `Vec<U>` 推导
    if (pte.kind === "TypeSlice" && ate.kind === "TypeSlice") return unifyForParam(pte.elem, ate.elem, tp, span);
    if (pte.kind === "TypeResult" && ate.kind === "TypeResult") return unifyForParam(pte.ok, ate.ok, tp, span);
    if (pte.kind === "TypeTuple" && ate.kind === "TypeTuple") {
      for (let i = 0; i < pte.items.length && i < ate.items.length; i++) {
        const r = unifyForParam(pte.items[i]!, ate.items[i]!, tp, span);
        if (r !== null) return r;
      }
    }
    if (pte.kind === "TypeFn" && ate.kind === "TypeFn") {
      const pp = pte.params;
      const ap = ate.params;
      for (let i = 0; i < pp.length && i < ap.length; i++) {
        const r = unifyForParam(pp[i]!, ap[i]!, tp, span);
        if (r !== null) return r;
      }
      if (pte.ret !== null && ate.ret !== null) return unifyForParam(pte.ret.type, ate.ret.type, tp, span);
    }
    return null;
  };
  /** §10.7 第 2 项：泛型实例化统一路径——显式实参 > 期望类型（对返回模式合一）> 按实参合一；
      显式实参逐位校验种类（E0345）/未知名（E0347）；代入实参满足形参 bound / 类型集约束（E0515）。
      返回各形参的代入实参（未代入位为占位形参名，后续按能力域/实参校验收口）。 */
  /** R8：最近一次 instantiateSig 的未定槽掩码——占位名与「绑定到同名类型」在结果里不可区分，
      真正的判定要看合一是否落空（`nn()` 的 T 未定向是 E0345；`o<T>` 里 `id<T>(x)` 转发是合法） */
  let instUndet: readonly boolean[] = [];
  /** R9-M1（IT-5 第 2 条）：多候选关联函数调用点——任何一趟按期望类型选定（注解带 implId）即消解 */
  const assocAmbig = new Map<Expr, string>();
  /** 本调用的全部提供者目标两两重叠（已报 E0317）时不再另报 E0518。 */
  const assocOverlap = new Set<Expr>();
  const instantiateSig = (
    span: SourceSpan,
    label: string,
    typeParams: readonly TypeParam[],
    explicitArgs: readonly TypeExpr[] | undefined,
    paramPats: readonly (TypeExpr | null)[],
    argTys: readonly (TypeExpr | null)[],
    retPat: TypeExpr | null,
    expected: TypeExpr | null,
    argHard?: readonly boolean[],
    argFromCall?: readonly boolean[],
  ): readonly TypeExpr[] => {
    const out: (TypeExpr | undefined)[] = new Array<TypeExpr | undefined>(typeParams.length).fill(undefined);
    /** 显式给出的类型实参位：已定，不再与实参推断合一（D81）；实参按兼容判定进代换后的形参位置（含可空提升） */
    const given = typeParams.map(() => false);
    // 1) 显式实参：种类（常量位/类型位）与未知名逐位校验
    if (explicitArgs !== undefined) {
      for (let i = 0; i < Math.min(explicitArgs.length, typeParams.length); i++) {
        const tp = typeParams[i]!, ta = explicitArgs[i]!;
        // P-17 §2.5（m1）：常量位实参允许 TypeConstArg 或裸外层常量形参名（`cn<N>()` 的 N 是常量转发）
        const kindOk = tp.isConst === true
          ? ta.kind === "TypeConstArg" ||
            (ta.kind === "TypeName" && ta.path.length === 1 && ctx.constParams.has(ta.path[0] ?? ""))
          : ta.kind !== "TypeConstArg" &&
            !(ta.kind === "TypeName" && ta.path.length === 1 && ctx.constParams.has(ta.path[0] ?? ""));
        if (!kindOk) {
          diag(E0345, `\`${label}\` 的泛型形参 \`${tp.name}\` 是${tp.isConst === true ? "常量位，实参须为常量表达式" : "类型位，实参须为类型"}`, ta.span);
          continue;
        }
        if (ta.kind !== "TypeConstArg") {
          const tn = expandTypeAlias(ta) ?? ta;
          if (tn.kind === "TypeName" && !ctx.typeParams.has(nomName(tn)) && !ctx.constParams.has(nomName(tn)) && !knownName(nomName(tn))) {
            // 未声明的类型名由名字解析报 E0347（resolver 的类型位置遍历，台账 D63），这里不重复；该位当作未给出
            continue;
          }
        }
        out[i] = ta;
        given[i] = true;
      }
    }
    // 2) 期望类型对返回模式合一（优先于按实参推导）
    // 台账 D116（用户 2026-11-15 裁定）：去向是 `T?` 而返回模式本身不可空时，那一层 `?` 不属于 `T`——值先按 `T` 定型、再经 NullLift 提升到可空
    // （与 `val k: i64? = v` 同口径），所以期望只作为后备：先让实参绑定，没绑出来的形参再用去掉可空层的期望合一（步骤 3 之后）。
    // 期望类型对泛型推断的影响只在这一处：去通道（`okWant`，D106）与去可空层都在这里取，不另开路径
    const expN = expected !== null ? (expandTypeAlias(expected) ?? expected) : null;
    const retN = retPat !== null ? (expandTypeAlias(retPat) ?? retPat) : null;
    const liftedWant = expN !== null && expN.kind === "TypeNullable" && retN !== null && retN.kind !== "TypeNullable" ? expN.inner : null;
    if (retPat !== null && expected !== null && liftedWant === null) {
      const expE = expandTypeAlias(expected) ?? expected;
      for (let i = 0; i < typeParams.length; i++) {
        if (out[i] !== undefined) continue;
        const f = unifyForParam(retPat, expE, typeParams[i]!, span);
        if (f !== null) out[i] = f;
      }
    }
    // 3) 按实参合一。字面量的自然类型不参与冲突（`O.S(1)` 进 `O<i32>` 仍按 i32）。
    // 已有静态类型的实参再绑出不同类型才是冲突（`ap(idd, c)` 的 T）。
    const sameInst = (a: TypeExpr, b: TypeExpr): boolean => {
      const ae = expandTypeAlias(a) ?? a;
      const be = expandTypeAlias(b) ?? b;
      return showType(ae) === showType(be);
    };
    const soft = typeParams.map(() => false);
    for (let i = 0; i < typeParams.length; i++) {
      if (given[i]) continue;
      const tp = typeParams[i]!;
      for (let pi = 0; pi < paramPats.length; pi++) {
        const pt = paramPats[pi], at = argTys[pi];
        if (pt === null || pt === undefined || at === null || at === undefined) continue;
        const f = unifyForParam(pt, at, tp, span);
        if (f === null) continue;
        const unsolved = (t: TypeExpr): boolean =>
          t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 &&
          typeParams.some((x) => x.name === t.path[0]);
        const prev = out[i];
        const hard = argHard?.[pi] === true;
        // 字面量先占住的绑定让给后面的硬类型，再按硬类型回头定型字面量。
        if (prev === undefined || unsolved(prev) || (soft[i] === true && hard && !unsolved(f))) {
          if (prev === undefined || !unsolved(f) || (soft[i] === true && hard)) out[i] = f;
          soft[i] = !hard;
          if (argHard === undefined) break;
          continue;
        }
        // 调用实参只覆盖字面量留下的软绑定，不参与冲突（冲突会让 r8/p_nest 变红）。
        if (!argFromCall?.[pi] && hard && !unsolved(f) && !sameInst(prev, f)) {
          diag(E0345, `\`${label}\` 的泛型形参 \`${tp.name}\` 绑定冲突：\`${showType(prev)}\` 与 \`${showType(f)}\``, span);
          break;
        }
      }
    }
    // 3′) D116：去掉可空层的期望只补实参没绑出来的形参（步骤 2 的说明）
    if (retPat !== null && liftedWant !== null) {
      for (let i = 0; i < typeParams.length; i++) {
        if (out[i] !== undefined) continue;
        const f = unifyForParam(retPat, expandTypeAlias(liftedWant) ?? liftedWant, typeParams[i]!, span);
        if (f !== null) out[i] = f;
      }
    }
    // 4) 约束校验：代入实参须满足形参 bound / 类型集（含显式实参——`g<i64>` 对 `T: Tr` 也拒）
    const candSets = extractCandidateSets(typeParams, undefined, false);
    const boundsMap = new Map<string, readonly string[]>();
    for (const tp of typeParams) {
      const bs = (tp.bounds ?? [])
        .filter((b): b is TypeName => b.kind === "TypeName" && !idx.typeSets.has(nomName(b)))
        .map((b) => nomName(b));
      if (bs.length > 0) boundsMap.set(tp.name, bs);
    }
    for (let i = 0; i < typeParams.length; i++) {
      const a = out[i];
      if (a === undefined || a.kind === "TypeConstArg") continue;
      const aE = expandTypeAlias(a) ?? a;
      if (aE.kind === "TypeName" && !ctx.typeParams.has(nomName(aE)) && !knownName(nomName(aE))) continue; // 占位/未知名不校验
      const reqSet = candSets.get(typeParams[i]!.name);
      if (reqSet !== undefined && !satisfiesCandidateSet(aE, reqSet, ctx.typeParamSets)) {
        diag(E0515, `\`${label}\` 的泛型实参 \`${showType(aE)}\` 不在形参 \`${typeParams[i]!.name}\` 的候选类型集内`, span);
      }
      for (const bName of boundsMap.get(typeParams[i]!.name) ?? []) {
        if (!satisfiesTrait(aE, bName, ctx.typeParams)) {
          diag(E0515, `\`${label}\` 的泛型实参 \`${showType(aE)}\` 不满足形参 \`${typeParams[i]!.name}: ${bName}\` 约束`, span);
        }
      }
    }
    // 台账 D88：函数 / 方法的类型实参（显式给出的与推断出的）代入形参 / 返回类型后同样查引用构造器直接嵌套与可空 guard（E0305），
    // 与泛型结构体字段、泛型别名共用 nestedRefAfterSubst 这一处判定
    {
      const substMap = new Map<string, TypeExpr>();
      typeParams.forEach((tp, i) => {
        const a = out[i];
        if (a !== undefined && a.kind !== "TypeConstArg") substMap.set(tp.name, expandTypeAlias(a) ?? a);
      });
      if (substMap.size > 0 && [...paramPats, retPat].some((pt) => pt !== null && pt !== undefined && nestedRefAfterSubst(pt, substMap))) {
        diag(E0305, `\`${label}\` 的类型实参代入后出现引用构造器直接嵌套或可空 guard（实例化点）`, span);
      }
    }
    effect(() => { instUndet = out.map((a) => a === undefined); });
    return out.map((a, i) => a ?? ({ kind: "TypeName", path: [typeParams[i]!.name], segArgs: [[]], span } as TypeExpr));
  };

  /**
   * 具名 `error` 的合成方法族（core/04 §1.1 第 3、4 条；蓝图 `library/builtin/marker.jni` 的 `<error>` / `<error_parent>` 宿主）：
   * 成员查找与签名推导共用这一处（台账 D68）。`into_parent` 只在有变体带 `parent` 字段时合成；不是错误类型返回 undefined
   */
  const errorSynthMethod = (host: string, name: string): ReturnType<typeof BUILTIN_METHODS.get> => {
    const d = idx.enums.get(host);
    if (d === undefined || d.kind !== "ErrorDecl") return undefined;
    const own = BUILTIN_METHODS.get(`<error>.${name}`);
    if (own !== undefined) return own;
    const hasParent = d.variants.some((v) => v.recordPayload?.some((f) => f.name === "parent") ?? false);
    return hasParent ? BUILTIN_METHODS.get(`<error_parent>.${name}`) : undefined;
  };

  /**
   * 值进 `T ! E` 去向时按 `T` 定型（ResultLift 记在叶子的 coerce 上，S5b3-1）：期望类型交给泛型实例化 / 构造定型之前，先剥掉错误通道。
   * 台账 D106：规则检查（`checkRulesAt`）与兼容检查（`leafCompat`）各自算一份期望类型时，后者没剥，同一调用点的 `T` 在两条路径上
   * 一边绑 `i64`、一边绑 `i64 ! EA`；现在两处都从这里取，期望类型的“去通道”口径只此一处。
   */
  const okWant = (w: TypeExpr | null): TypeExpr | null => {
    const e = expandTypeAlias(w);
    return e?.kind === "TypeResult" ? expandTypeAlias(e.ok) : e;
  };
  /** 接收者的标签键（诊断文案、实例化标签；内建方法表的宿主键同此口径） */
  const recvKeyOf = (bt: TypeExpr | null | undefined): string | null => {
    if (bt?.kind === "TypeName") return nomName(bt);
    if (bt?.kind === "TypeSlice") return "[]T";
    if (bt?.kind === "TypeArray") return "[N]T";
    if (bt?.kind === "TypeNullable") return "T?";
    if (bt?.kind === "TypeDyn") return "dyn";
    return null;
  };

  /**
   * 成员调用签名的唯一定义处（用户算符调用统一判定设计卡 §3.4）：选中 impl 提供者之后，
   * impl 约束（E0515）→ impl 形参代入 → Self 代入 → 方法级类型形参实例化 → 注解 → fullRet。
   * 方法调用与用户算符共用。`recv.ty` 是已规范化的接收者（剥 heap / borrow、展开别名），`noteTy` 只作注解 recvTy 的回退；
   * `call.node === null`（算符调用）不写 noteCall；`argTys` 惰性，只在有方法级类型形参时求值。
   * `report === false`：只判不报（附录 C `C-m1`），约束不满足返回 null，不报诊断、不写注解。
   */
  const memberCallSig = (
    sel: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> },
    recv: { ty: TypeExpr | null | undefined; noteTy?: TypeExpr | null | undefined },
    call: {
      node: Expr | null;
      typeArgs: readonly TypeExpr[] | undefined;
      argTys: () => readonly (TypeExpr | null)[];
      expected: TypeExpr | null;
    },
    span: SourceSpan,
    report: boolean,
  ): { fn: FnDecl; params: readonly (TypeExpr | null)[]; ret: TypeExpr | null } | null => {
    const m = sel.prov.fn;
    const bt = recv.ty;
    const label = recvKeyOf(bt);
    // R8：impl 形参列表顺序即注解 implArgs 序（算符站点共用同一处，台账 D176）
    const { implTps, implArgs } = implInstOf(sel, span);
    // R5-B11：impl 层约束在方法调用处校验——接收者实参须满足 impl 形参 bound / 类型集
    // S5b1-11（台账 D5）：与擦除、`<T: Tr>` 实参同一个校验（implBoundFailures）
    const fails = implBoundFailures(sel.prov.entity, sel.theta, ctx.typeParams, -1, true);
    if (!report) {
      if (fails.length > 0) return null;
      if (m.typeParams.length > 0 || call.node !== null) throw new Error("内部错误：memberCallSig 只判不报模式只用于无方法级类型形参的算符调用");
    }
    for (const f of fails) {
      diag(E0515, f.bound === null
        ? `接收者 \`${label}\` 的实参 \`${showType(f.arg)}\` 不在 impl 形参 \`${f.tp.name}\` 的候选类型集内`
        : `接收者 \`${label}\` 的实参 \`${showType(f.arg)}\` 不满足 impl 形参 \`${f.tp.name}: ${f.bound}\` 约束`, span);
    }
    const sub = (t: TypeExpr | null): TypeExpr | null => {
      if (t === null || bt === undefined) return t;
      const s1 = implTps.length > 0
        ? substTypeParams(t, implTps, implArgs)
        : t;
      return bt !== null ? substSelf(s1, bt) ?? s1 : s1;
    };
    const subbedParams = m.params.filter((p) => !p.isSelf).map((p) => sub(p.type));
    const subbedRet = sub(m.ret?.type ?? null);
    if (m.typeParams.length > 0) {
      // §10.7 第 2 项：方法级类型形参走统一实例化——显式实参 > 期望类型 > 实参合一
      const mArgs = instantiateSig(span, `${label}.${m.name}`, m.typeParams, call.typeArgs,
        subbedParams,
        call.argTys(),
        subbedRet, call.expected);
      // R7-B2：静态可解的方法调用——impl 层实参与方法层实参都记入注解（__td 序）
      // impl 层未定判定：形参是目标模式变量且 theta 未绑定才记占位（`W.az()` 的 T 无来源）；
      // `impl W<i32>` 派生名不在模式中，走 tpPos 回退不记
      const implPh = implTps.map((tp) => sel.theta.get(tp.name) === undefined && patVarsOf(sel.prov.entity.target).has(tp.name));
      if (call.node !== null) noteCall(call.node, { recvTy: bt ?? recv.noteTy ?? null, implArgs, dictArgs: mArgs, recvDicts: false, implId: implIdOf(sel.prov.entity) }, [...implPh, ...[...instUndet]], call.expected);
      return {
        fn: m,
        params: subbedParams.map((pt) => (pt !== null ? substTypeParams(pt, m.typeParams, mArgs) : null)),
        ret: fullRet(m.ret !== null
          ? { ...m.ret, type: subbedRet !== null ? substTypeParams(subbedRet, m.typeParams, mArgs) : m.ret.type }
          : null, span),
      };
    }
    // P-24/R8：非泛型方法同样记注解——impl 字典运行期由目标匹配取自接收者值（recvDicts），
    // implId 定位发射体，杜绝「检查器证 impl A、生成器发 impl B」的 wrong-code 通道。
    if (call.node !== null) noteCall(call.node, { recvTy: bt ?? recv.noteTy ?? null, implArgs: [], dictArgs: [], recvDicts: true, implId: implIdOf(sel.prov.entity) }, [], call.expected);
    return {
      fn: m,
      params: subbedParams,
      ret: fullRet(m.ret !== null ? { ...m.ret, type: subbedRet ?? m.ret.type } : null, span),
    };
  };

  /** 类型形参接收者的约束成员签名（设计卡 §3.4）：只代入 Self；返回类型不包装 */
  const boundMemberSig = (fn: FnDecl, recvTy: TypeExpr): { params: (TypeExpr | null)[]; ret: TypeExpr | null } => ({
    params: fn.params.filter((p) => !p.isSelf).map((p) => substSelf(p.type, recvTy)),
    ret: substSelf(fn.ret?.type ?? null, recvTy),
  });

  const sigOf = (e: Expr, env: ReadonlyMap<string, TypeExpr>, expected: TypeExpr | null = null): { params: readonly (TypeExpr | null)[]; ret: TypeExpr | null } | null => {
    if (e.kind !== "CallExpr") return null;
    const mk = memCallKind(e);
    if (mk !== null) {
      const t0 = e.args[0]?.value ? synth(e.args[0].value, env) : null;
      if (mk === "swap") {
        return {
          params: [t0, t0],
          ret: { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr,
        };
      }
      if (mk === "replace") {
        return { params: [t0, t0], ret: t0 };
      }
      return { params: [t0], ret: t0 };
    }
    const c = e.callee; // 模块限定的类型成员（`io.IoError.new()`）与本地 `IoError.new()` 同判：宿主经 hostNameOf 取
    if (c.kind === "IdentExpr") {
      // S1.6 B2：局部闭包 / fn 形参调用按其函数类型比较实参
      const localFn = fnTypeOfBinding(env.get(c.name));
      if (localFn !== null) return { params: localFn.params, ret: fullRet(localFn.ret, e.span) };
      const d = idx.fns.get(identName(c));
      if (d) {
        if (d.typeParams.length > 0) {
          // §10.7 第 2 项：统一实例化——显式实参 > 期望类型 > 实参合一；个数不符在调用点经 genericArityOf 报 E0346
          const inferredArgs = instantiateSig(
            e.span, c.name, d.typeParams, e.typeArgs,
            d.params.map((p) => p.type),
            e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
            d.ret?.type ?? null, expected,
            e.args.map((a) => {
              const v = a.value.kind === "OwnExpr" ? a.value.inner : a.value;
              if (v.kind === "LiteralExpr" || v.kind === "UnaryExpr") return false;
              return synth(a.value, env) !== null;
            }),
            e.args.map((a) => {
              const v = a.value.kind === "OwnExpr" ? a.value.inner : a.value;
              return v.kind === "CallExpr";
            }),
          );
          noteCall(e, { recvTy: null, implArgs: [], dictArgs: inferredArgs, recvDicts: false }, [...instUndet], expected);
          return {
            params: d.params.map((p) => (p.type ? substTypeParams(p.type, d.typeParams, inferredArgs) : null)),
            ret: fullRet(d.ret && d.ret.type ? { ...d.ret, type: substTypeParams(d.ret.type, d.typeParams, inferredArgs) } : null, e.span),
          };
        }
        return { params: d.params.map((p) => p.type), ret: fullRet(d.ret, e.span) };
      }
      const b = BUILTIN_FUNCS.get(c.name);
      if (b) {
        const okRet = coreToTypeExprOpt(b.sig.ret, [], b.sig.typeParams, e.span);
        return {
          params: b.sig.params.filter((p) => !p.isSelf).map((p) => coreToTypeExprOpt(p.ty, [], b.sig.typeParams, e.span)),
          ret: wrapBuiltinRet(okRet, b.err, e.span),
        };
      }
      // 测试区/驱动内建 `assert(c)`：c 须为 bool（值位内建名，签名不入 next/10 登记）
      if (c.name === "assert") {
        return {
          params: [{ kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeExpr],
          ret: { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr,
        };
      }
      return null;
    }
    if (c.kind === "FieldExpr") {
      // S5b0-3：模块限定调用 `alias.f(...)` / `a.b.f(...)`——按 import 别名与已装载模块声明
      // 解析自由函数签名（原按外部不透明兜底，std.io.println 等 33 处语料假外部点）
      const mf = modFnOf(c);
      if (mf !== null) {
        if (mf.typeParams.length > 0) {
          const inferredArgs = instantiateSig(
            e.span, c.name, mf.typeParams, e.typeArgs,
            mf.params.map((p) => p.type),
            e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
            mf.ret?.type ?? null, expected,
            e.args.map((a) => {
              const v = a.value.kind === "OwnExpr" ? a.value.inner : a.value;
              if (v.kind === "LiteralExpr" || v.kind === "UnaryExpr") return false;
              return synth(a.value, env) !== null;
            }),
            e.args.map((a) => {
              const v = a.value.kind === "OwnExpr" ? a.value.inner : a.value;
              return v.kind === "CallExpr";
            }),
          );
          noteCall(e, { recvTy: null, implArgs: [], dictArgs: inferredArgs, recvDicts: false }, [...instUndet], expected);
          return {
            params: mf.params.map((p) => (p.type ? substTypeParams(p.type, mf.typeParams, inferredArgs) : null)),
            ret: fullRet(mf.ret && mf.ret.type ? { ...mf.ret, type: substTypeParams(mf.ret.type, mf.typeParams, inferredArgs) } : null, e.span),
          };
        }
        return { params: mf.params.map((p) => p.type), ret: fullRet(mf.ret, e.span) };
      }
      // 二次复验 R-M4：字面量接收者按自然型取宿主（`"abc".len()` → literal）
      const bt0 = expandTypeAlias(synth(c.target, env) ?? inferLiteralTargetType(c.target));
      // 句柄不脱壳：只有闭集内建方法；`borrow T`（guard）透明投射到 `T`（next/05 §4.1，P-20 裁定 4）
      if (bt0?.kind === "TypeRef" && bt0.ctor === "handle") return handleMethodSig(bt0, c.name, e.span);
      const bt = bt0?.kind === "TypeRef" && (bt0.ctor === "heap" || bt0.ctor === "borrow") ? (expandTypeAlias(bt0.inner) ?? bt0.inner) : bt0;
      const recvKey: string | null = recvKeyOf(bt);
      let recvTargs: readonly TypeExpr[] = [];
      let dynTrait: string | null = null;
      if (bt?.kind === "TypeName") {
        recvTargs = bt.segArgs[bt.segArgs.length - 1] ?? [];
      } else if (bt?.kind === "TypeSlice") {
        recvTargs = [bt.elem];
      } else if (bt?.kind === "TypeArray") {
        recvTargs = [bt.elem];
      } else if (bt?.kind === "TypeNullable") {
        recvTargs = [bt.inner];
      } else if (bt?.kind === "TypeDyn") {
        dynTrait = nomName(bt.target);
      }
      // S1.3：dyn/heap dyn 接收者 → trait 成员签名（self 已剔除）
      if (dynTrait !== null) {
        if (c.name === "dyn_type_id") return { params: [], ret: U64 };
        const tm = idx.traits.get(dynTrait)?.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === c.name);
        if (tm) {
          // R7-B2：dyn 分派的泛型方法也走统一实例化——方法层字典由调用点注解传给 rt.call，
          // impl 层字典运行期取自接收者值（recvDicts）
          if (tm.typeParams.length > 0) {
            const subbedP = tm.params.filter((p) => !p.isSelf).map((p) => p.type);
            const subbedR = tm.ret?.type ?? null;
            const mArgs = instantiateSig(e.span, `dyn ${dynTrait}.${c.name}`, tm.typeParams, e.typeArgs,
              subbedP,
              e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
              subbedR, expected);
            noteCall(e, { recvTy: bt0 ?? bt ?? null, implArgs: [], dictArgs: mArgs, recvDicts: true }, [...instUndet], expected);
            return {
              params: subbedP.map((pt) => (pt !== null ? substTypeParams(pt, tm.typeParams, mArgs) : null)),
              ret: fullRet(tm.ret !== null
                ? { ...tm.ret, type: subbedR !== null ? substTypeParams(subbedR, tm.typeParams, mArgs) : tm.ret.type }
                : null, e.span),
            };
          }
          // R10-M1：非泛型 dyn 方法同样记注解——钩子禁令的动态分派闭包按 note 收集（发射不变：dictArgs 空）
          noteCall(e, { recvTy: bt0 ?? bt ?? null, implArgs: [], dictArgs: [], recvDicts: true }, [], expected);
          return { params: tm.params.filter((p) => !p.isSelf).map((p) => p.type), ret: fullRet(tm.ret, e.span) };
        }
      }
      if (recvKey !== null && ctx.typeParams.has(recvKey) && bt0 !== null && bt0 !== undefined) {
        if (c.name === "dyn_type_id") return { params: [], ret: U64 };
        const tm = findTraitBoundMethod(recvKey, c.name, false);
        if (tm !== null) {
          const { params: subbedP, ret: okRet } = boundMemberSig(tm, bt0);
          // R7-B2：bound 接收者的泛型方法统一实例化并记注解（impl 字典取自接收者值）
          if (tm.typeParams.length > 0) {
            const mArgs = instantiateSig(e.span, `${recvKey}.${c.name}`, tm.typeParams, e.typeArgs,
              subbedP,
              e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
              okRet, expected);
            noteCall(e, { recvTy: bt0, implArgs: [], dictArgs: mArgs, recvDicts: true }, [...instUndet], expected);
            return {
              params: subbedP.map((pt) => (pt !== null ? substTypeParams(pt, tm.typeParams, mArgs) : null)),
              ret: fullRet(tm.ret !== null
                ? { ...tm.ret, type: okRet !== null ? substTypeParams(okRet, tm.typeParams, mArgs) : tm.ret.type }
                : null, e.span),
            };
          }
          const ret = tm.ret?.error && okRet
            ? ({ kind: "TypeResult", ok: okRet, error: tm.ret.error, span: e.span } as TypeExpr)
            : okRet;
          // R10-M1：非泛型 bound 方法同样记注解（发射不变：dictArgs 空）
          noteCall(e, { recvTy: bt0, implArgs: [], dictArgs: [], recvDicts: true }, [], expected);
          return {
            params: subbedP,
            ret,
          };
        }
        const cs = ctx.typeParamSets.get(recvKey);
        if (cs !== undefined && cs.size > 0) {
          const cts = candTypes(cs);
          const cand0 = cts[0]!;
          const head0 = typeHeadName(cand0);
          const b0 = BUILTIN_METHODS.get(`${head0}.${c.name}`);
          if (b0 !== undefined && cts.every((cand) => BUILTIN_METHODS.has(`${typeHeadName(cand)}.${c.name}`))) {
            const okRet = substSelfOrName(coreToTypeExprOpt(b0.sig.ret, [], b0.sig.typeParams, e.span), head0, bt0);
            return {
              params: b0.sig.params
                .filter((p) => !p.isSelf)
                .map((p) => substSelfOrName(coreToTypeExprOpt(p.ty, [], b0.sig.typeParams, e.span), head0, bt0)),
              ret: wrapBuiltinRet(okRet, b0.err, e.span),
            };
          }
          // 台账 D189：按完整候选类型选 impl 提供者（实例各看各的目标模式）；签名先代入 impl 实参，再把候选类型换成类型形参
          const sel0 = pickProvider(idx, { kind: "member", name: c.name }, cand0);
          if (sel0 !== null && cts.every((cand) => pickProvider(idx, { kind: "member", name: c.name }, cand) !== null)) {
            const m0 = sel0.prov.fn;
            const { implTps: m0ImplTps, implArgs: m0ImplArgs } = implInstOf(sel0, e.span);
            const inst = (t: TypeExpr | null): TypeExpr | null =>
              substCand(t === null || m0ImplTps.length === 0 ? t : substTypeParams(t, m0ImplTps, m0ImplArgs), cand0, bt0);
            const subbedP = m0.params.filter((p) => !p.isSelf).map((p) => inst(p.type));
            const okRet = inst(m0.ret?.type ?? null);
            // R7-B2：类型集分派的泛型方法同样实例化记注解（impl 字典取自接收者值）
            if (m0.typeParams.length > 0) {
              const mArgs = instantiateSig(e.span, `${head0}.${c.name}`, m0.typeParams, e.typeArgs,
                subbedP,
                e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
                okRet, expected);
              noteCall(e, { recvTy: bt0, implArgs: [], dictArgs: mArgs, recvDicts: true }, [...instUndet], expected);
              return {
                params: subbedP.map((pt) => (pt !== null ? substTypeParams(pt, m0.typeParams, mArgs) : null)),
                ret: fullRet(m0.ret !== null
                  ? { ...m0.ret, type: okRet !== null ? substTypeParams(okRet, m0.typeParams, mArgs) : m0.ret.type }
                  : null, e.span),
              };
            }
            const ret = m0.ret?.error && okRet
              ? ({ kind: "TypeResult", ok: okRet, error: m0.ret.error, span: e.span } as TypeExpr)
              : okRet;
            // R10-M1：非泛型类型集分派方法同样记注解（发射不变：dictArgs 空）
            noteCall(e, { recvTy: bt0, implArgs: [], dictArgs: [], recvDicts: true }, [], expected);
            return {
              params: subbedP,
              ret,
            };
          }
        }
      }
      if (recvKey !== null) {
        // P-24/R8：impl 实体级选择——按完整目标模式匹配接收者类型（`impl Pr<Y,X>`、嵌套/数组/元组目标）
        const recvTySel = bt ?? bt0;
        const sel = recvTySel !== null && recvTySel !== undefined ? pickProvider(idx, { kind: "member", name: c.name }, recvTySel) : null;
        const m = sel?.prov.fn ?? null;
        if (sel !== null && m !== null) {
          // 设计卡 §3.4：选中提供者之后的成员调用签名只有一处（方法调用与用户算符共用）
          return memberCallSig(sel, { ty: bt, noteTy: bt0 },
            { node: e, typeArgs: e.typeArgs, argTys: () => e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null), expected },
            e.span, true)!;
        }
        if (sel === null && recvTySel !== null && recvTySel !== undefined) {
          const rb = recvBucketOf(recvTySel, idx.typeAliases);
          const hasCands =
            (rb !== null && (idx.memberCands.get(`${rb}.${c.name}`)?.length ?? 0) > 0) ||
            (idx.memberCands.get(`*.${c.name}`)?.length ?? 0) > 0;
          if (hasCands) {
            diag(E0339, `类型 \`${showType(recvTySel)}\` 没有方法 \`${c.name}\`（已声明的 impl 目标不覆盖本实例）`, e.span);
            return { params: [], ret: null };
          }
        }
        const b = BUILTIN_METHODS.get(`${recvKey}.${c.name}`) ?? errorSynthMethod(recvKey, c.name);
        if (b) {
          const allTargs = [...recvTargs];
          const okRet = coreToTypeExprOpt(b.sig.ret, allTargs, b.sig.typeParams, e.span);
          return {
            params: b.sig.params.filter((p) => !p.isSelf).map((p) => coreToTypeExprOpt(p.ty, allTargs, b.sig.typeParams, e.span)),
            ret: wrapBuiltinRet(okRet, b.err, e.span),
          };
        }
      }
      if (bt0 !== null && bt0 !== undefined) {
        if (c.name === "hash" && satisfiesTrait(bt0, "Hash", ctx.typeParams)) {
          return { params: [], ret: U64 };
        }
        if (c.name === "eq" && satisfiesTrait(bt0, "Eq", ctx.typeParams)) {
          return { params: [bt0], ret: { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeExpr };
        }
        if (c.name === "cmp" && satisfiesTrait(bt0, "Ord", ctx.typeParams)) {
          return { params: [bt0], ret: { kind: "TypeName", path: ["Ordering"], segArgs: [[]], span: e.span } as TypeExpr };
        }
        // S2.1b-3 复验 B5：fn 类型字段被调（`w.hf(n)`）——成员定型为 TypeFn 时取其签名
        const ft = fnTypeOfBinding(memberTyOf(bt0, c.name) ?? undefined);
        if (ft !== null) return { params: ft.params, ret: fullRet(ft.ret, e.span) };
      }
      // 关联路径调用 E.V(...) / Vec.new() / T.default()：先试变体载荷，再试类型形参关联函数与内建关联函数
      const hostName0 = hostNameOf(c.target);
      if (hostName0 !== null) {
        const host = resolveNominalHost(hostName0);
        const hostShadowed = c.target.kind === "IdentExpr" && env.has(c.target.name);
        if (!hostShadowed && ctx.typeParams.has(host)) {
          const tpTy: TypeExpr = { kind: "TypeName", path: [host], segArgs: [[]], span: e.span };
          const tm = findTraitBoundMethod(host, c.name, true);
          if (tm !== null) {
            // R8：方法层泛型 `T.mg<U>()` 同走统一实例化——字典实参记 dictArgs，
            // impl 层由运行期从 td.instanceDicts 恢复（recvDicts）
            const patParams = tm.params.map((p) => substSelf(p.type, tpTy));
            const retPat = substSelf(tm.ret?.type ?? null, tpTy);
            const mArgs = tm.typeParams.length > 0
              ? instantiateSig(
                  e.span, `${host}.${c.name}`, tm.typeParams, e.typeArgs,
                  patParams,
                  e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
                  retPat, expected)
              : [];
            noteCall(e, { recvTy: tpTy, implArgs: [], dictArgs: mArgs, recvDicts: true }, mArgs.length > 0 ? [...instUndet] : [], expected);
            const okRet0 = retPat !== null ? substTypeParams(retPat, tm.typeParams, mArgs) : null;
            const okRet = tm.ret !== null && retPat !== null && okRet0 === null
              ? substSelf(tm.ret.type ?? null, tpTy)
              : okRet0 ?? retPat;
            const ret = tm.ret?.error && okRet
              ? ({ kind: "TypeResult", ok: okRet, error: tm.ret.error, span: e.span } as TypeExpr)
              : okRet;
            return {
              params: patParams.map((pt) => (pt !== null ? substTypeParams(pt, tm.typeParams, mArgs) : null)),
              ret,
            };
          }
          const cands = candHeadsOpt(ctx.typeParamSets.get(host));
          if (cands !== undefined && cands.size > 0) {
            const cand0 = [...cands][0]!;
            const b0 = BUILTIN_FUNCS.get(`${cand0}.${c.name}`);
            if (b0 !== undefined && [...cands].every((cand) => BUILTIN_FUNCS.has(`${cand}.${c.name}`))) {
              const okRet = substSelfOrName(coreToTypeExprOpt(b0.sig.ret, [], b0.sig.typeParams, e.span), cand0, tpTy);
              return {
                params: b0.sig.params
                  .filter((p) => !p.isSelf)
                  .map((p) => substSelfOrName(coreToTypeExprOpt(p.ty, [], b0.sig.typeParams, e.span), cand0, tpTy)),
                ret: wrapBuiltinRet(okRet, b0.err, e.span),
              };
            }
          }
        }
        const v = idx.variants.get(`${host}.${c.name}`) ?? idx.variants.get(c.name);
        if (v?.variant.tuplePayload) {
          const payload = v.variant.tuplePayload;
          const ownerTps = v.owner.kind === "EnumDecl" ? v.owner.typeParams : [];
          if (ownerTps.length === 0) {
            return {
              params: payload,
              ret: { kind: "TypeName", path: [v.ownerName], segArgs: [[]], span: e.span } as TypeExpr,
            };
          }
          // §10.7 第 2 项（R5-B5）：变体实参按统一实例化——期望类型优先（`O.S(1)` 进 `O<u8>` 字面量按 u8 定向），
          // 部分推出只填对应形参位（`Q<A,C>` 的 `Q.X(true)` 进 `Q<i64,bool>` 由期望类型全绑）
          const ownerPat: TypeExpr = {
            kind: "TypeName", path: [v.ownerName],
            segArgs: [ownerTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))],
            span: e.span,
          } as TypeExpr;
          const resolved = instantiateSig(
            e.span, `${v.ownerName}.${c.name}`, ownerTps, e.typeArgs,
            payload,
            e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
            ownerPat, expected,
          );
          // R7-B2：元组变体构造的属主实参 → EnumV 实例字典
          noteCtor(e, resolved, [...instUndet], expected);
          return {
            params: payload.map((p) => substTypeParams(p, ownerTps, resolved)),
            ret: { kind: "TypeName", path: [v.ownerName], segArgs: [[...resolved]], span: e.span } as TypeExpr,
          };
        }
        // S1.6 B2：用户关联函数 T.f(...)（实参与个数检查需要其签名）
        if (!hostShadowed) {
          // P-24 IT-5（用户裁定 2026-11-04）：`W.mk()` 不写类型实参（现行文法不接受 `W<u8>.mk()`）。
          // 候选包括固有 impl 与 trait impl 的提供者（viaDefault 默认体除外，仍报 E0348）——
          // 唯一候选按期望类型绑定 impl 形参；多候选按期望类型与返回类型筛选，仍不唯一 → E0518
          let selProv: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> } | null = null;
          let soloProv: ImplProvider | null = null;
          {
            const provs = [
              ...(idx.memberCands.get(`${host}.${c.name}`) ?? []),
              ...(idx.memberCands.get(`*.${c.name}`) ?? []),
            ];
            const dist = [...new Set(
              provs.filter((p) => !p.viaDefault && !p.fn.params.some((pp) => pp.isSelf)).map((p) => p.entity.id),
            )];
            if (dist.length > 1) {
              const expE = expandTypeAlias(expected);
              const fitting: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> }[] = [];
              for (const id of dist) {
                const prov = provs.find((p) => p.entity.id === id)!;
                const r = prov.fn.ret?.type ?? null;
                if (r === null || expE === null) continue;
                const rS = substSelf(r, prov.entity.forType) ?? r;
                const tpSet = new Set(prov.entity.tps);
                const theta = new Map<string, TypeExpr>();
                if (matchPat(patOfType(rS, tpSet, idx.typeAliases), expE, theta, tpSet, idx.typeAliases)) fitting.push({ prov, theta });
              }
              if (fitting.length !== 1) {
                // 多趟求值：无期望类型的一趟选不中不算数，结算时仍无任何一趟选定才报（见文末 assocAmbig）。
                // 返回 null 而不是空签名：空签名会让有实参的调用再报一次 E0346。
                if (!assocAmbig.has(e)) effect(() => assocAmbig.set(e, `经类型头 \`${host}\` 调用关联函数 \`${c.name}\` 时有 ${dist.length} 个 impl 目标可匹配，期望类型与返回类型不能唯一选定其中一个`));
                const ents = dist.map((id) => provs.find((p) => p.entity.id === id)!.entity);
                let overlap = ents.length >= 2;
                for (let i = 0; overlap && i < ents.length; i++) {
                  for (let j = i + 1; j < ents.length; j++) {
                    if (!unifyPat(ents[i]!.target, ents[j]!.target, new Map())) {
                      overlap = false;
                      break;
                    }
                  }
                }
                if (overlap) effect(() => assocOverlap.add(e));
                return null;
              }
              selProv = fitting[0]!;
            } else if (dist.length === 1) {
              const prov = provs.find((p) => p.entity.id === dist[0])!;
              if (prov.entity.tps.length === 0) selProv = { prov, theta: new Map() };
              else soloProv = prov;
            }
          }
          const am = selProv !== null ? selProv.prov.fn : soloProv?.fn ?? idx.methods.get(`${host}.${c.name}`);
          if (am !== undefined && !am.params.some((p) => p.isSelf)) {
            // R5-B2：关联函数同样实例化——`Self` 先展开为 `Owner<impl 形参名>` 再参与合一
            const impl = selProv !== null ? selProv.prov.entity.decl : soloProv?.entity.decl ?? idx.methodImpls.get(`${host}.${c.name}`);
            const ownerDecl2 = idx.structs.get(host) ?? idx.enums.get(host);
            const implTps = impl !== undefined && impl.typeParams.length > 0
              ? impl.typeParams
              : (ownerDecl2 !== undefined && "typeParams" in ownerDecl2 ? ownerDecl2.typeParams : []);
            const hostInst: TypeExpr = {
              kind: "TypeName", path: [host],
              segArgs: [implTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))],
              span: e.span,
            } as TypeExpr;
            const patParams = am.params.map((p) => substSelf(p.type, hostInst));
            const retPat = substSelf(am.ret?.type ?? null, hostInst);
            const combined = [
              ...am.typeParams,
              ...implTps.filter((tp) => !am.typeParams.some((a) => a.name === tp.name)),
            ];
            if (selProv !== null) {
              // 宿主实参已定 impl 实体：impl 形参取实体 tps（与方法路径一致——`impl W<i32>` 的
              // 派生名是 `i32`，非宿主结构体的 `T`）+ 匹配环境 theta，只实例化方法层形参；
              // 具体 impl（entity.tps 空）的 impl 层字典即宿主实参本身（`W<i32>.mk()` → [i32]）
              const entity = selProv.prov.entity;
              const eTps: readonly TypeParam[] = entity.tps.map(
                (n) => impl?.typeParams.find((tp) => tp.name === n) ?? ({ kind: "TypeParam", name: n, bounds: [], span: e.span } as TypeParam));
              const iArgs: TypeExpr[] = eTps.length > 0
                ? eTps.map((tp) =>
                    selProv.theta.get(tp.name) ??
                    ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))
                : [...(entity.forType.kind === "TypeName" ? lastTypeArgs(entity.forType) : [])];
              const subI = (pt: TypeExpr | null): TypeExpr | null =>
                pt !== null ? substTypeParams(pt, eTps, iArgs) : pt;
              const mArgs = am.typeParams.length > 0
                ? instantiateSig(
                    e.span, `${host}.${c.name}`, am.typeParams, e.typeArgs,
                    patParams.map(subI),
                    e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
                    subI(retPat), expected)
                : [];
              noteCall(e, {
                recvTy: null, implArgs: iArgs, dictArgs: mArgs, recvDicts: false, implId: implIdOf(entity),
              }, [
                // impl 层未定判定同方法路径：形参是模式变量且 theta 未绑才记占位（`W.az()` 的 T）；
                // `impl W<i32>` 派生名不在模式中，走 tpPos 回退不记
                ...(eTps.length > 0
                  ? eTps.map((tp) => selProv.theta.get(tp.name) === undefined && patVarsOf(entity.target).has(tp.name))
                  : iArgs.map(() => false)),
                ...(mArgs.length > 0 ? [...instUndet] : []),
              ], expected);
              return {
                params: patParams.map((pt) => {
                  const s = subI(pt);
                  return s !== null ? substTypeParams(s, am.typeParams, mArgs) : null;
                }),
                ret: fullRet(am.ret !== null
                  ? { ...am.ret, type: (() => { const s = subI(retPat); return s !== null ? substTypeParams(s, am.typeParams, mArgs) : am.ret.type; })() }
                  : null, e.span),
              };
            }
            if (combined.length > 0) {
              const resolved = instantiateSig(
                e.span, `${host}.${c.name}`, combined, e.typeArgs,
                patParams,
                e.args.map((a) => expandTypeAlias(synth(a.value, env) ?? inferLiteralTargetType(a.value)) ?? null),
                retPat, expected,
              );
              // R7-B2：关联函数的 combined 序是 [方法形参, impl 形参]——注解按 __td 序重排为 impl 在前
              const phC = [...instUndet];
              noteCall(e, {
                recvTy: null,
                implArgs: resolved.slice(am.typeParams.length),
                dictArgs: resolved.slice(0, am.typeParams.length),
                recvDicts: false,
              }, [...phC.slice(am.typeParams.length), ...phC.slice(0, am.typeParams.length)], expected);
              return {
                params: patParams.map((pt) => (pt !== null ? substTypeParams(pt, combined, resolved) : null)),
                ret: fullRet(am.ret !== null
                  ? { ...am.ret, type: retPat !== null ? substTypeParams(retPat, combined, resolved) : am.ret.type }
                  : null, e.span),
              };
            }
            const hostTy: TypeExpr = { kind: "TypeName", path: [host], segArgs: [[]], span: e.span };
            return { params: am.params.map((p) => substSelf(p.type, hostTy)), ret: fullRet(am.ret ? { ...am.ret, type: substSelf(am.ret.type, hostTy) ?? am.ret.type } : null, e.span) };
          }
        }
        const b = BUILTIN_FUNCS.get(`${host}.${c.name}`);
        if (b) {
          // R7-B2/R7-B5：Vec.new / Vec.with_capacity / SlotBuf.new 是泛型构造——元素实参记 ctorInst，
          // 显式 `Vec.new<i32>()` 或期望类型 `val v: Vec<i32>` 定向，否则不记（gen 侧 fail-closed）
          if ((host === "Vec" || host === "SlotBuf") && (c.name === "new" || c.name === "with_capacity")) {
            const ea = e.typeArgs?.[0];
            const expE = expected !== null ? expandTypeAlias(expected) ?? expected : null;
            const expArg = expE?.kind === "TypeName" && nomName(expE) === host
              ? expE.segArgs[expE.segArgs.length - 1]?.[0] ?? null
              : null;
            const elem = ea ?? expArg;
            if (elem !== undefined && elem !== null) noteCtor(e, [elem], [false], expected);
          }
          const okRet = coreToTypeExprOpt(b.sig.ret, [], b.sig.typeParams, e.span);
          return {
            params: b.sig.params.filter((p) => !p.isSelf).map((p) => coreToTypeExprOpt(p.ty, [], b.sig.typeParams, e.span)),
            ret: wrapBuiltinRet(okRet, b.err, e.span),
          };
        }
      }
    }
    // S2.1b-3 复验 B5：任意被调（`mkf()(n)`、`(expr)(args)`）——被调定型为 fn 类型时取其签名
    const ft = fnTypeOfBinding(synth(c, env) ?? undefined);
    if (ft !== null) return { params: ft.params, ret: fullRet(ft.ret, e.span) };
    return null;
  };

  /** §1.5.1：被调自身声明的类型形参与常量形参总数——非泛型按 0，解析不出（外部/能力域）按 null */
  const genericArityOf = (e: Extract<Expr, { kind: "CallExpr" }>, env: ReadonlyMap<string, TypeExpr>): number | null => {
    const c = e.callee;
    if (memCallKind(e) !== null) return 0;
    if (c.kind === "IdentExpr") {
      if (fnTypeOfBinding(env.get(c.name)) !== null) return 0;
      const d = idx.fns.get(identName(c));
      if (d !== undefined) return d.typeParams.length;
      const b = BUILTIN_FUNCS.get(c.name);
      if (b !== undefined) return b.sig.typeParams.length;
      return env.has(c.name) ? 0 : null; // 局部值确知非泛型；未知名留能力域
    }
    if (c.kind === "FieldExpr") {
      const hostName2 = hostNameOf(c.target);
      if (hostName2 !== null && !(c.target.kind === "IdentExpr" && env.has(c.target.name))) {
        const host = resolveNominalHost(hostName2);
        const am = idx.methods.get(`${host}.${c.name}`);
        if (am !== undefined && !am.params.some((p) => p.isSelf)) return am.typeParams.length;
        const v = idx.variants.get(`${host}.${c.name}`) ?? idx.variants.get(c.name);
        if (v !== undefined) return v.owner.kind === "EnumDecl" ? v.owner.typeParams.length : 0;
        const bf = BUILTIN_FUNCS.get(`${host}.${c.name}`);
        if (bf !== undefined) return bf.sig.typeParams.length;
        return null;
      }
      const bt0 = expandTypeAlias(synth(c.target, env) ?? inferLiteralTargetType(c.target));
      const bt = bt0?.kind === "TypeRef" && bt0.ctor === "heap" ? (expandTypeAlias(bt0.inner) ?? bt0.inner) : bt0;
      if (bt?.kind === "TypeName" && ctx.typeParams.has(nomName(bt))) return null;
      const recvKey = bt?.kind === "TypeName" ? nomName(bt)
        : bt?.kind === "TypeSlice" ? "[]T"
        : bt?.kind === "TypeArray" ? "[N]T"
        : bt?.kind === "TypeNullable" ? "T?"
        : bt?.kind === "TypeDyn" ? "dyn" : null;
      if (recvKey === null) return null;
      const m = idx.methods.get(`${recvKey}.${c.name}`);
      if (m !== undefined) return m.typeParams.length;
      const bm = BUILTIN_METHODS.get(`${recvKey}.${c.name}`);
      if (bm !== undefined) return bm.sig.typeParams.length;
      return null;
    }
    return 0;
  };

  /**
   * 具名 `error` / `AnyError` 上比较运算符的提示后缀（台账 D73 / D137）：说明依据（next/01 §1.2 第 23 条不自动合成 `Eq` / `Ord` / `Hash`），
   * `==` / `!=` 一侧是 `Lm.A` 这样的变体写法、另一侧是简单位置（名字 / 字段路径）时，按实际操作数文本给 `is` 改写；其余给通用写法。
   * 不是 error / AnyError 的类型返回空串
   */
  const errorCmpHint = (e: Extract<Expr, { kind: "BinaryExpr" }>, tname: string): string => {
    if (!idx.errors.has(tname) && tname !== "AnyError") return "";
    const base = `；${tname === "AnyError" ? "`AnyError`" : `具名 error \`${tname}\``} 不自动合成 \`Eq\` / \`Ord\`（next/01 §1.2 第 23 条）`;
    if (e.op !== "==" && e.op !== "!=") return `${base}，判变体写 \`x is ${tname}.Variant\` 或用 \`match\``;
    const variantOf2 = (x: Expr): string | null => (x.kind === "FieldExpr" && x.target.kind === "IdentExpr" && x.target.name === tname ? `${tname}.${x.name}` : null);
    const lv = variantOf2(e.left);
    const rv = variantOf2(e.right);
    const place = rv !== null ? placeKey(e.left) : lv !== null ? placeKey(e.right) : null;
    const variant = rv ?? lv;
    if (place !== null && variant !== null) return `${base}，改写成 \`${e.op === "==" ? `${place} is ${variant}` : `!(${place} is ${variant})`}\``;
    return `${base}，判变体写 \`x is ${tname}.Variant\` 或用 \`match\``;
  };

  /**
   * 被调用户声明（自由函数 / 关联函数 / 实例方法）的 `FnDecl`，只给诊断提示用（台账 D122）：解析口径同 `genericArityOf`，
   * 解析不出（内建、外部、类型形参接收者）返回 null
   */
  const calleeDeclOf = (e: Extract<Expr, { kind: "CallExpr" }>, env: ReadonlyMap<string, TypeExpr>): FnDecl | null => {
    const c = e.callee;
    if (memCallKind(e) !== null) return null;
    if (c.kind === "IdentExpr") return env.has(c.name) ? null : (idx.fns.get(identName(c)) ?? null);
    if (c.kind === "FieldExpr") {
      const hostName2 = hostNameOf(c.target);
      if (hostName2 !== null && !(c.target.kind === "IdentExpr" && env.has(c.target.name))) {
        return idx.methods.get(`${resolveNominalHost(hostName2)}.${c.name}`) ?? null;
      }
      const bt0 = expandTypeAlias(synth(c.target, env) ?? inferLiteralTargetType(c.target));
      const bt = bt0?.kind === "TypeRef" && bt0.ctor === "heap" ? (expandTypeAlias(bt0.inner) ?? bt0.inner) : bt0;
      if (bt?.kind !== "TypeName" || ctx.typeParams.has(nomName(bt))) return null;
      return idx.methods.get(`${nomName(bt)}.${c.name}`) ?? null;
    }
    return null;
  };

  /**
   * 台账 D122（next/01 §3.5，用户 2026-11-16 裁定取 B）：`null` 字面量不参与类型实参推断。实参是 `null`、被调形参的声明类型是它自己的
   * 裸类型形参 `T`、调用没写显式类型实参，而这次调用已按去向 / 别的实参把 `T` 定成非可空类型时，通用的“`null` 不能进入 `i64` 位置”
   * 会误导——真正的修法是显式写类型实参（`gid<i64?>(null)`）。命中返回提示文案，其余 null
   */
  const NULL_ARG_FIX = "把类型实参显式写出来，如 `gid<i64?>(null)`、`choose<i64?>(c, null, v)`：`null` 不参与类型实参推断（next/01 §3.5）。";
  const nullArgTypeParamHint = (e: Extract<Expr, { kind: "CallExpr" }>, a: CallArg, i: number, want: TypeExpr, env: ReadonlyMap<string, TypeExpr>): string | null => {
    if (a.value.kind !== "NullExpr" || (e.typeArgs?.length ?? 0) > 0) return null;
    if (want === OPAQUE || want.kind === "TypeNullable" || literalCompat(want, "null")) return null;
    const d = calleeDeclOf(e, env);
    if (d === null || d.typeParams.length === 0) return null;
    const ps = d.params.filter((p) => !p.isSelf);
    const pt = ps[i]?.type ?? null;
    if (pt === null || pt.kind !== "TypeName" || pt.path.length !== 1 || (pt.segArgs[0]?.length ?? 0) > 0) return null;
    if (!d.typeParams.some((tp) => tp.name === pt.path[0])) return null;
    const tps = d.typeParams.map((tp) => (tp.name === pt.path[0] ? `${showType(want)}?` : "_")).join(", ");
    return `\`null\` 不参与类型实参推断：形参 \`${pt.path[0]}\` 在这次调用里已按去向或别的实参定成 \`${showType(want)}\`，\`null\` 进不去；类型实参只能由 \`null\` 决定时必须显式写，如 \`${d.name}<${tps}>(…)\``;
  };


  const BUILTIN_HOSTS = new Set([
    "Vec", "SlotBuf", "SlotPut", "String", "str", "literal", "AnyError",
    "Range", "RangeInclusive", "Ordering", "FaultCode", ...BUILTIN_ERRORS_ACTIVE.map((e) => e.name), ...SCALARS,
  ]);

  const inferLiteralTargetType = (e: Expr): TypeExpr | null => {
    const inner = e;
    if (inner.kind !== "LiteralExpr") return null;
    if (inner.litKind === "float") return { kind: "TypeName", path: ["f64"], segArgs: [[]], span: inner.span };
    if (inner.litKind === "int") return { kind: "TypeName", path: ["i64"], segArgs: [[]], span: inner.span };
    if (inner.litKind === "string") return { kind: "TypeName", path: ["literal"], segArgs: [[]], span: inner.span };
    if (inner.litKind === "bool") return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: inner.span };
    if (inner.litKind === "char") return { kind: "TypeName", path: ["char"], segArgs: [[]], span: inner.span };
    return null;
  };

  const isTraitValueMethodAllowed = (recv: TypeExpr, methodName: string): boolean => {
    if (methodName === "hash") return satisfiesTrait(recv, "Hash", ctx.typeParams);
    if (methodName === "eq") return satisfiesTrait(recv, "Eq", ctx.typeParams);
    if (methodName === "cmp") return satisfiesTrait(recv, "Ord", ctx.typeParams);
    return false;
  };

  /**
   * 类型集候选是否有该方法 / 关联函数（台账 D189）：内建类型按头名查内建表；其余按**完整候选类型**经 `pickProvider` 选 impl 提供者（实例各看各的目标模式，
   * `impl W<i64>` 的方法不给 `W<bool>`）；`hash` / `eq` / `cmp` 由 Hash / Eq / Ord 满足性判。
   */
  const candidateSupportsMethod = (cand: TypeExpr, methodName: string): boolean =>
    BUILTIN_METHODS.has(`${typeHeadName(cand)}.${methodName}`) ||
    pickProvider(idx, { kind: "member", name: methodName }, cand) !== null ||
    isTraitValueMethodAllowed(cand, methodName);
  /** 候选类型上名为 name 的关联常量声明：impl 常量按候选实例匹配目标模式，结构体体内常量属类型头（对所有实例成立） */
  const candConstDecl = (cand: TypeExpr, name: string): ConstDecl | null => {
    const fromImpl = (idx.implConsts.get(name) ?? []).find((cp) => matchPat(cp.entity.target, cand, new Map(), new Set(cp.entity.tps), idx.typeAliases));
    if (fromImpl !== undefined) return fromImpl.decl;
    const st = idx.structs.get(typeHeadName(cand));
    const inBody = st?.members.find((m): m is ConstDecl => m.kind === "ConstDecl" && m.name === name);
    return inBody ?? null;
  };

  /** E0339：方法或关联函数调用存在性核查（仅当接收者或关联宿主为已知类型时检查；Q4 未知类型跳过） */
  const checkMethodOrAssocCall = (c: Extract<Expr, { kind: "FieldExpr" }>, env: ReadonlyMap<string, TypeExpr>): void => {
    // P-23：iter fn 调用的链式/宿主位由 E0349 覆盖——非值调用不再级联 E0339/E0348
    if (iterCallInfo(c.target, env) !== null) return;
    // 模块限定调用 `io.println(…)` / `std.io.println(…)`：已装载模块里查得到的 pub 自由函数，签名由调用定型消费；未知成员 resolver 已报 E0347
    if (modFnOf(c) !== null) return;
    const hostName0 = hostNameOf(c.target);
    if (hostName0 !== null && !(c.target.kind === "IdentExpr" && (env.has(c.target.name) || idx.constDecls.has(identName(c.target)) || ctx.constParams.has(c.target.name)))) {
      if (idx.typeSets.has(hostName0)) {
        diag(E0343, `类型集别名 \`${hostName0}\` 仅允许用于泛型约束位，禁止作为关联调用宿主`, c.span);
        return;
      }
      const host = resolveNominalHost(hostName0);
      if (ctx.typeParams.has(host)) {
        const cands = ctx.typeParamSets.get(host);
        if (cands !== undefined) {
          const allHaveAssoc =
            cands.size > 0 &&
            candTypes(cands).every((cand) => BUILTIN_FUNCS.has(`${typeHeadName(cand)}.${c.name}`) || pickProvider(idx, { kind: "member", name: c.name }, cand) !== null);
          if (!allHaveAssoc && !hasUnresolvedTraitBound(host) && findTraitBoundMethod(host, c.name, true) === null) {
            diag(E0339, `类型形参 \`${host}\` 的候选集或 Trait 约束未声明关联函数 \`${c.name}\``, c.span);
          }
          return;
        }
        if (!hasUnresolvedTraitBound(host) && findTraitBoundMethod(host, c.name, true) === null) {
          diag(E0339, `类型形参 \`${host}\` 的 Trait 约束未声明关联函数 \`${c.name}\``, c.span);
        }
        return;
      }
      if (BUILTIN_HOSTS.has(host)) {
        if (!BUILTIN_FUNCS.has(`${host}.${c.name}`) && !idx.methods.has(`${host}.${c.name}`) && !idx.variants.has(`${host}.${c.name}`)) {
          diag(E0339, `内建类型 \`${host}\` 没有关联函数 \`${c.name}\``, c.span);
        }
      } else if (idx.structs.has(host) || idx.enums.has(host)) {
        // S2.1b-4 第 3 步（P-22 §2.6）：用户结构体、枚举、错误类型的关联函数 / 变体构造查不到报 E0339
        // trait 默认体提供的关联函数（`impl Mk for P {}` 之后的 `P.mk()`）是存在的成员，只是现行不开启——由调用定型按 E0348 收口，不是 E0339
        const hostTy: TypeExpr = { kind: "TypeName", path: [host], segArgs: [[]], span: c.span } as TypeExpr;
        if (!memberVisible(host, c.name) && pickProvider(idx, { kind: "member", name: c.name }, hostTy) === null) {
          diag(E0339, `类型 \`${host}\` 没有关联函数或变体 \`${c.name}\``, c.span);
        }
      } else if (idx.traits.has(host)) {
        const tr = idx.traits.get(host)!;
        if (!tr.members.some((m) => m.kind === "FnDecl" && m.name === c.name)) {
          diag(E0339, `Trait \`${host}\` 没有关联函数 \`${c.name}\``, c.span);
        }
      } else if (idx.fns.has(host)) {
        // 函数没有成员（surface/02 §7 第 7 条第 2 款，台账 D58）：成员导入的 `println.x()`、本地 `g.x()`
        diag(E0339, `函数 \`${host}\` 没有成员 \`${c.name}\``, c.span);
      } else {
        // 宿主不是用户类型 / Trait：外部成员（surface/02 §7 第 7 条）、门禁内、E0347 已报三类按归因记账，归不了类的 fail-closed
        unresolvedHost(c.target, env, c.span, "关联调用宿主");
      }
      return;
    }
    const bt0 = expandTypeAlias(synth(c.target, env) ?? inferLiteralTargetType(c.target));
    // 接收者类型推不出：归因（外部 / 门禁内 / 已报）或 E0348，不再以能力缺口放行
    if (bt0 === null) { unresolvedHost(c.target, env, c.span, "方法接收者"); return; }
    if (bt0.kind === "TypeRef" && bt0.ctor === "handle") {
      // P-20 裁定 4（next/05 §2.3、§4.1）：句柄不自动脱壳，成员只有闭集内建方法；`h.touch()` 即使 `T` 有该方法也不成立，先 `h.get()?`
      if (handleMethodSig(bt0, c.name, c.span) === null) {
        diag(E0339, `句柄 \`${showType(bt0)}\` 没有方法 \`${c.name}\`（句柄不自动脱壳，先 \`h.get()?\` 或 \`h.get_mut()?\` 取 guard；内建方法：${bt0.params.includes("own") ? "weak / " : ""}get / get_mut / is_borrowed${bt0.params.includes("own") ? "" : " / eq"}）`, c.span);
      }
      return;
    }
    if (bt0.kind === "TypeRef" && bt0.ctor !== "heap" && bt0.ctor !== "borrow") {
      if (c.name === "eq" || c.name === "cmp" || c.name === "hash") {
        diag(E0339, `引用/句柄类型 \`${bt0.ctor} ${typeHeadName(bt0.inner)}\` 没有方法 \`${c.name}\``, c.span);
      }
      return;
    }
    // `borrow T`（guard）透明投射：成员查找落到 `T`（own self 方法的 E0211 归 S2.2-2）
    const bt = bt0.kind === "TypeRef" && (bt0.ctor === "heap" || bt0.ctor === "borrow") ? (expandTypeAlias(bt0.inner) ?? bt0.inner) : bt0;
    if (bt.kind === "TypeSlice") {
      if (
        !BUILTIN_METHODS.has(`[]T.${c.name}`) &&
        !idx.methods.has(`[]T.${c.name}`) &&
        !isTraitValueMethodAllowed(bt0, c.name)
      ) {
        diag(E0339, `切片类型 \`[]T\` 没有方法 \`${c.name}\``, c.span);
      }
      return;
    }
    if (bt.kind === "TypeArray") {
      if (
        !BUILTIN_METHODS.has(`[N]T.${c.name}`) &&
        !idx.methods.has(`[N]T.${c.name}`) &&
        !isTraitValueMethodAllowed(bt0, c.name)
      ) {
        diag(E0339, `定长数组类型 \`[N]T\` 没有方法 \`${c.name}\``, c.span);
      }
      return;
    }
    if (bt.kind === "TypeTuple") {
      if (!isTraitValueMethodAllowed(bt0, c.name)) {
        diag(E0339, `元组类型没有方法 \`${c.name}\``, c.span);
      }
      return;
    }
    if (bt.kind === "TypeNullable") {
      if (!BUILTIN_METHODS.has(`T?.${c.name}`) && !isTraitValueMethodAllowed(bt0, c.name)) {
        diag(E0339, `可空类型 \`T?\` 没有方法 \`${c.name}\``, c.span);
      }
      return;
    }
    if (bt.kind === "TypeDyn") {
      const tname = nomName(bt.target);
      const tr = idx.traits.get(tname);
      if (tr !== undefined) {
        const has = tr.members.some((m) => m.kind === "FnDecl" && m.name === c.name)
          || c.name === "to_string"
          || c.name === "dyn_type_id";
        if (!has) diag(E0339, `\`dyn ${tname}\` 未声明方法 \`${c.name}\``, c.span);
      }
      return;
    }
    if (bt.kind === "TypeName") {
      const tname = nomName(bt);
      if (tname === "<opaque>" || tname === "Self") return;
      if (ctx.typeParams.has(tname)) {
        const cands = ctx.typeParamSets.get(tname);
        if (cands !== undefined) {
          const allOk = cands.size > 0 && candTypes(cands).every((cand) => candidateSupportsMethod(cand, c.name));
          if (!allOk && !hasUnresolvedTraitBound(tname) && c.name !== "dyn_type_id" && findTraitBoundMethod(tname, c.name, false) === null) {
            diag(E0339, `类型形参 \`${tname}\` 的候选集并非所有成员都支持方法 \`${c.name}\``, c.span);
          }
          return;
        }
        if (!hasUnresolvedTraitBound(tname) && c.name !== "dyn_type_id" && findTraitBoundMethod(tname, c.name, false) === null) {
          diag(E0339, `类型形参 \`${tname}\` 的 Trait 约束未声明方法 \`${c.name}\``, c.span);
        }
        return;
      }
      if (BUILTIN_HOSTS.has(tname)) {
        const ok = BUILTIN_METHODS.has(`${tname}.${c.name}`)
          || idx.methods.has(`${tname}.${c.name}`)
          || isTraitValueMethodAllowed(bt0, c.name)
          || errorSynthMethod(tname, c.name) !== undefined;
        if (!ok) diag(E0339, `内建类型 \`${tname}\` 没有方法 \`${c.name}\``, c.span);
        return;
      }
      if (idx.structs.has(tname) || idx.enums.has(tname)) {
        if (
          (c.name === "hash" || c.name === "eq" || c.name === "cmp") &&
          !idx.methods.has(`${tname}.${c.name}`) &&
          !isTraitValueMethodAllowed(bt0, c.name)
        ) {
          diag(E0339, `类型 \`${tname}\` 未实现或已被抑制 \`${c.name}\` 方法`, c.span);
        } else if (
          !memberVisible(tname, c.name) &&
          !isTraitValueMethodAllowed(bt0, c.name) &&
          errorSynthMethod(tname, c.name) === undefined &&
          pickProvider(idx, { kind: "member", name: c.name }, bt) === null
        ) {
          // S2.1b-4 第 3 步（P-22 §2.6）：用户结构体、枚举、错误类型的方法 / 字段（字段里的函数值与方法共享成员命名空间，
          // surface/02 §7 第 3 条）查不到报 E0339。泛型 impl（P-24 模式匹配）提供的成员经 pickProvider；
          // 错误类型的合成方法族经 errorSynthMethod（台账 D68：此前错误类型落到下面的外部成员分支）
          diag(E0339, `类型 \`${tname}\` 没有方法或字段 \`${c.name}\``, c.span);
        }
      } else {
        // 其余具名类型：蓝图不可用模块上的外部类型、`<ext_opaque>` 是 surface/02 §7 第 7 条外部成员，不判成员；
        // 不是外部类型却走到这里（本地或已装载模块上的类型没有并进成员查找）是能力缺口，记 capability 让 E34 看见（台账 D68、决策 R4b）
        skip("E0339", isExternalType(bt) ? "external" : "capability", siteOf(c.span));
      }
    }
  };

  /** E0339：非调用位字段访问存在性核查（仅当宿主为已知内建或无委托声明的同域结构体时检查） */
  const checkFieldAccess = (e0: Extract<Expr, { kind: "FieldExpr" | "OptChainExpr" }>, env: ReadonlyMap<string, TypeExpr>): void => {
    // 模块限定路径（D48）：成员那一节点本身由 resolver 按蓝图解析过；类型成员之后的一段与本地类型同判（宿主经 hostNameOf）
    const e = e0;
    if (declRefs.get(e0)?.rest.length === 0) return;
    // P-23：iter fn 调用的链式位由 E0349 覆盖——非值调用不再级联 E0339
    if (iterCallInfo(e.target, env) !== null) return;
    const hostName0 = e.kind === "FieldExpr" ? hostNameOf(e.target) : null;
    if (e.kind === "FieldExpr" && hostName0 !== null && !(e.target.kind === "IdentExpr" && (env.has(e.target.name) || idx.constDecls.has(identName(e.target)) || ctx.constParams.has(e.target.name)))) {
      if (idx.typeSets.has(hostName0)) {
        diag(E0343, `类型集别名 \`${hostName0}\` 仅允许用于泛型约束位，禁止作为关联常量宿主`, e.span);
        return;
      }
      const host = resolveNominalHost(hostName0);
      if (ctx.typeParams.has(host)) {
        const cands = ctx.typeParamSets.get(host);
        if (cands !== undefined && cands.size > 0) {
          const allHaveConst = candTypes(cands).every(
            (cand) => BUILTIN_CONST_MAP[`${typeHeadName(cand)}.${e.name}`] !== undefined || candConstDecl(cand, e.name) !== null,
          );
          if (!allHaveConst) {
            diag(E0339, `类型形参 \`${host}\` 的候选集并非所有成员都具有关联常量 \`${e.name}\``, e.span);
          }
          return;
        }
        diag(E0339, `类型形参 \`${host}\` 没有关联常量或变体 \`${e.name}\``, e.span);
        return;
      }
      if (SCALARS.has(host)) {
        if (BUILTIN_CONST_MAP[`${host}.${e.name}`] === undefined && !idx.constDecls.has(`${host}.${e.name}`)) {
          diag(E0339, `标量类型 \`${host}\` 没有关联常量 \`${e.name}\``, e.span);
        }
        return;
      }
      if (idx.structs.has(host)) {
        if (!idx.constDecls.has(`${host}.${e.name}`)) {
          diag(E0339, `结构体类型 \`${host}\` 没有关联常量 \`${e.name}\``, e.span);
        }
        return;
      }
      if (idx.enums.has(host)) {
        if (!idx.variants.has(`${host}.${e.name}`) && !idx.constDecls.has(`${host}.${e.name}`)) {
          diag(E0339, `枚举或错误类型 \`${host}\` 没有变体 \`${e.name}\``, e.span);
        }
        return;
      }
      if (OPAQUE_BUILTIN_STRUCTS.has(host) || host === "str" || host === "literal") {
        if (!idx.constDecls.has(`${host}.${e.name}`)) {
          diag(E0339, `内建类型 \`${host}\` 没有关联常量或字段 \`${e.name}\``, e.span);
        }
        return;
      }
    }
    // D50：`p?.zz` 的成员存在性与 `p.zz` 同判——可空接收者先剥掉 `?`（`T?` 是接收者的可空包，成员属于 `T`）
    const bt00 = expandTypeAlias(synth(e.target, env));
    const bt0 = e.kind === "OptChainExpr" && bt00?.kind === "TypeNullable" ? expandTypeAlias(bt00.inner) : bt00;
    if (bt0 === null) { unresolvedHost(e.target, env, e.span, "字段访问接收者"); return; }
    if (bt0.kind === "TypeRef" && bt0.ctor === "handle") {
      diag(E0339, `句柄 \`${showType(bt0)}\` 没有字段 \`${e.name}\`（句柄不自动脱壳，先 \`h.get()?\` 或 \`h.get_mut()?\` 取 guard，P20-R4）`, e.span);
      return;
    }
    const bt = bt0.kind === "TypeRef" && (bt0.ctor === "heap" || bt0.ctor === "borrow") ? (expandTypeAlias(bt0.inner) ?? bt0.inner) : bt0;
    if (bt.kind === "TypeName") {
      const tname = nomName(bt);
      if (tname === "<opaque>" || tname === "Self") return;
      if (ctx.typeParams.has(tname)) {
        const cands = candHeadsOpt(ctx.typeParamSets.get(tname));
        if (cands !== undefined && cands.size > 0) {
          const allHaveField = [...cands].every((cand) => {
            const st = idx.structs.get(cand);
            return st !== undefined && st.members.some((m) => m.kind === "FieldDecl" && m.name === e.name);
          });
          if (allHaveField) return;
        }
        diag(E0339, `类型形参 \`${tname}\` 不支持直接访问字段 \`${e.name}\`（Trait 约束仅提供方法）`, e.span);
        return;
      }
      if (tname === "Range" || tname === "RangeInclusive") {
        if (e.name !== "start" && e.name !== "end") {
          diag(E0339, `\`${tname}\` 没有字段 \`${e.name}\``, e.span);
        }
        return;
      }
      if (BUILTIN_HOSTS.has(tname)) {
        diag(E0339, `内建类型 \`${tname}\` 没有公开字段 \`${e.name}\`（若为方法调用请补括号 \`()\`）`, e.span);
      } else if (idx.structs.has(tname) || idx.enums.has(tname)) {
        // S2.1b-4 第 3 步（P-22 §2.6）：用户类型（结构体、枚举、错误类型）的字段 / 成员查不到报 E0339（与方法调用同一个命名空间）
        if (!memberVisible(tname, e.name) && pickProvider(idx, { kind: "member", name: e.name }, bt) === null) {
          diag(E0339, `类型 \`${tname}\` 没有字段或成员 \`${e.name}\``, e.span);
        }
      } else if (!isExternalType(bt)) {
        // 不是外部成员（名字解析已指到声明、索引里却没有它，或丢了身份）：不放行（失败关闭，设计 §5.1 第 5 条）
        unresolvedHost(e.target, env, e.span, "字段访问接收者");
      } else {
        skip("E0339", "external", siteOf(e.span)); // 外部类型（蓝图不可用）：surface/02 §7 第 7 条
      }
    }
  };

  /**
   * S2.1b-4 第 3 步：成员访问 / 调用的宿主（接收者）解析不出时的归因——外部成员（surface/02 §7 第 7 条）、门禁内、
   * 名字未声明（E0347 已报）各记一类 `skip`；都不是则 E0348（core/01 §1.4 第 5 条），不再放行
   */
  const unresolvedHost = (target: Expr, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan, what: string): void => {
    // 蓝图可用的模块上解析不出的宿主不是外部成员（D48）：直接落到末尾的 E0348
    const pr0 = probeRef(target, env);
    const pr = pr0 === "external" && onResolvedModule(target) ? null : pr0;
    if (pr === "external") { skip("E0339", "external", siteOf(span)); return; }
    // 限定路径的首段是导入路径里的段名（`std.io`、`geo.shapes`）：模块路径，成员在外部模块里（surface/02 §7 第 7 条）
    let root: Expr = target;
    while (root.kind === "FieldExpr") root = root.target;
    if (root.kind === "IdentExpr" && !env.has(root.name) && importPathSegs.has(root.name) && !onResolvedModule(target)) { skip("E0339", "external", siteOf(span)); return; }
    if (pr === "gated") { skip("E0339", "gated", `${siteOf(span)} [${lastGatedOwner}]`); effect(() => gatedPending.push({ span: target.span, where: what })); return; }
    if (errReportedAt(target.span) || errReportedAt(span)) { skip("E0339", "reported", siteOf(span)); return; }
    diag(E0348, `${what}：类型在本位置推不出（检查器能力缺口）`, span);
  };

  /** 位置类型：base 沿 field/index 段下钻（用于赋值目标约束） */
  /**
   * 位置调用前缀 `.name()?` 的类型规则（core/02 §3.5、next/05 §2.3，S2.2-2）：位置的形成只收内建白名单——接收者是句柄（主柄 / 弱柄）、
   * 方法是返回写 guard 的 `get_mut`（登记表 `STAGE2_HANDLE_METHODS` 里 `ret` 为 `guard_mut` 的项，不手写方法名）；`?` 按 `expr?` 的通道规则
   * （`HandleError` 须被当前函数的错误通道接收）；结果位置是 guard 之后的 `T`（字段 / 下标继续往下走）。
   * 返回 null 表示已报诊断（或接收者类型推不出，由赋值目标那一层的 E0348 兜底），调用方停止沿路径往下走。
   * 只读 `get()` 的 guard 不形成可写位置（`E0106`，与“经只读 guard 写字段”同判）；句柄上不是 guard 的内建方法与非句柄接收者：
   * 规范只说“仅内建白名单”、没有给诊断码，**失败关闭 `E0348`，登记待用户裁定**；句柄没有的方法名 `E0339`。
   */
  const placeCallType = (cur: TypeExpr | null, seg: { readonly name: string; readonly span: SourceSpan }): TypeExpr | null => {
    const rc = cur === null ? null : expandTypeAlias(cur);
    if (rc === null) return null;
    if (rc.kind === "TypeNullable") {
      // 与普通方法调用同判（next/05 §1.5 第 2 条：可空主柄未窄化不能调方法）
      diag(E0339, `可空类型 \`T?\` 没有方法 \`${seg.name}\`（先窄化再调用，next/05 §1.5）`, seg.span);
      return null;
    }
    if (rc.kind !== "TypeRef" || rc.ctor !== "handle") {
      diag(E0348, `位置调用 \`.${seg.name}()?\` 的接收者不是句柄：位置调用前缀只收内建白名单（core/02 §3.5），规范未规定其余写法的诊断码，检查器失败关闭`, seg.span);
      return null;
    }
    const sig = handleMethodSig(rc, seg.name, seg.span);
    if (sig === null) {
      diag(E0339, `句柄没有方法 \`${seg.name}\`（句柄不自动脱壳，成员只有内建闭集，next/05 §4.1）`, seg.span);
      return null;
    }
    const rt = sig.ret === null ? null : expandTypeAlias(sig.ret);
    const guard = rt?.kind === "TypeResult" ? expandTypeAlias(rt.ok) : null;
    if (guard === null || guard === undefined || guard.kind !== "TypeRef" || guard.ctor !== "borrow") {
      diag(E0348, `位置调用 \`.${seg.name}()?\` 不是返回 guard 的内建方法：位置调用前缀只收内建白名单（core/02 §3.5），规范未规定其余写法的诊断码，检查器失败关闭`, seg.span);
      return null;
    }
    if (!guard.params.includes("mut")) {
      diag(E0106, `\`.${seg.name}()?\` 返回只读 guard \`borrow T\`，不能经它形成可写位置（写要 \`get_mut()\`，core/02 §3.5、next/05 §4.1）`, seg.span);
      return null;
    }
    if (rt?.kind === "TypeResult") checkErrorChannel(`位置调用 \`.${seg.name}()?\``, errorNamesOf(rt.error), seg.span);
    return expandTypeAlias(guard.inner) ?? guard.inner;
  };
  const lvalueType = (t: Extract<Stmt, { kind: "AssignStmt" }>["target"], env: ReadonlyMap<string, TypeExpr>): TypeExpr | null => {
    let cur = expandTypeAlias(env.get(t.base) ?? null);
    let prevPlaceCall = false;
    for (const seg of t.path) {
      if (cur === null) return null;
      if (seg.kind !== "PlaceCall" && seg.kind !== "deref") prevPlaceCall = false;
      if (seg.kind === "field") {
        // `borrow(mut) T` guard 透明投射字段（next/05 §4.1）：赋值目标 `g.f = v` 的 `f` 属于 `T`
        // P-28 成对同构探针：`heap T` 的字段写 `p.x = v` 与 `(*p).x = v` 同判——起点上 `p.x` 在这里被当成“推不出”（E0348），`(*p).x` 却能定型
        if (cur.kind === "TypeRef" && (cur.ctor === "borrow" || cur.ctor === "heap")) cur = expandTypeAlias(cur.inner) ?? cur.inner;
        if (cur.kind !== "TypeName") return null;
        const st = idx.structs.get(nomName(cur));
        const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === seg.name);
        cur = f?.kind === "FieldDecl" ? expandTypeAlias(f.type) : null;
      } else if (seg.kind === "deref") {
        // P-28：前缀 `*`——类型取内层；诊断由 AssignStmt 的逐段检查报，这里只推类型（失败静默）。
        // 紧跟 PlaceCall 的 `*`（`*h.get_mut()? = v`）是对 guard 解引用：PlaceCall 一段已经给出 guard 覆盖位置的类型 T，这里不再变
        if (prevPlaceCall) { prevPlaceCall = false; continue; }
        cur = derefOf(cur, seg.span, false)?.inner ?? null;
      } else if (seg.kind === "PlaceCall") {
        // 位置调用前缀：诊断由 AssignStmt 的逐段检查（placeCallType）报，这里只推类型（失败静默，不叠报）
        const sig = cur.kind === "TypeRef" && cur.ctor === "handle" ? handleMethodSig(cur, seg.name, seg.span) : null;
        const rt = sig?.ret === null || sig === null ? null : expandTypeAlias(sig.ret);
        const g = rt?.kind === "TypeResult" ? expandTypeAlias(rt.ok) : null;
        cur = g !== null && g !== undefined && g.kind === "TypeRef" && g.ctor === "borrow" && g.params.includes("mut") ? expandTypeAlias(g.inner) ?? g.inner : null;
        prevPlaceCall = true;
      } else if (seg.kind === "index") {
        if (cur.kind === "TypeName") {
          // 设计卡 §3.5：用户 `[]` 经唯一入口 opCallOf（约束校验、代入都在 memberCallSig）
          const gr = opCallOf(cur, "[]", 2, seg.span);
          if (gr.k === "user") {
            cur = expandTypeAlias(gr.ret?.kind === "TypeResult" ? gr.ret.ok : gr.ret);
            continue;
          }
          if (gr.k === "declBad") {
            cur = OPAQUE;
            continue;
          }
        }
        cur = elemOf(cur);
      } else {
        return null;
      }
    }
    return cur;
  };
  /** P-23 §2.1/§2.3 第 5·6 条：「`for x in c` 能作借用迭代源」⇔ c 的类型拥有
   *  `iter fn iterate(self)` 声明条目（按条目判定，不按方法名）——泛型类型形参
   *  不论约束一律不可迭代（Q6）；未知名/导入名归能力域放行待 b-4 收紧 */
  const mayBeIterable = (t0: TypeExpr): boolean => {
    // R4-M2：剥 heap/引用形——`for x in heap Vec<T>` 与 `Vec<T>` 同规（core/01 §1.4 第 1 条）；
    // 可空不剥——`for x in v?` 仍判不可迭代（R3-M2 裁定）
    let t = expandTypeAlias(t0) ?? t0;
    if (t.kind === "TypeRef") t = expandTypeAlias(t.inner) ?? t.inner;
    if (t.kind === "TypeArray" || t.kind === "TypeSlice") return true; // [N]T/[]T 登记表已配 iter fn iterate
    if (t.kind !== "TypeName") return false;
    const n = nomName(t);
    if (ctx.typeParams.has(n)) return false; // Q6：泛型类型形参不论约束一律不可迭代
    const b = BUILTIN_METHODS.get(`${n}.iterate`);
    if (b !== undefined) return b.isIter; // 登记表条目判定（§2.3 第 6 条）
    // 用户自定义类型：查 impl 方法条目（isIter 声明；普通 fn iterate 不算）
    const imp = idx.methodImpls.get(`${n}.iterate`);
    const um = imp?.members.find((mm) => mm.kind === "FnDecl" && mm.name === "iterate");
    if (um !== undefined && um.kind === "FnDecl") return um.isIter === true;
    if (SCALARS.has(n) || STR_NAMES.has(n) || idx.structs.has(n) || idx.enums.has(n)) return false;
    // R6-A3：内建名义兜底——已知内建类无登记表 iterate 条目即不可迭代（SlotBuf/SlotPut 等），
    // 不走「未知名归能力域」放行（R6-B5 末行 `for x in b` 须 E0345）
    if (NOMINAL_BUILTIN_TYPES.has(n)) return false;
    return true; // 未知名/导入名归能力域（b-4 收紧 E0347）
  };
  const elemOf = (t0: TypeExpr | null): TypeExpr | null => {
    let t = expandTypeAlias(t0);
    if (t?.kind === "TypeRef") t = expandTypeAlias(t.inner); // R4-M2：heap Vec<T> 元素位与 Vec<T> 同规
    if (t === null) return null;
    if (t.kind === "TypeArray" || t.kind === "TypeSlice") return expandTypeAlias(t.elem);
    if (t.kind === "TypeName" && (nomName(t) === "Vec" || nomName(t) === "Range" || nomName(t) === "RangeInclusive")) {
      return expandTypeAlias(t.segArgs[t.segArgs.length - 1]?.[0] ?? null);
    }
    if (t.kind === "TypeName" && STR_NAMES.has(nomName(t))) {
      // str/String/literal 的 iter fn iterate 登记返回 char（按 UTF-8 标量值产出）
      return { kind: "TypeName", path: ["char"], segArgs: [[]], span: t.span } as TypeExpr;
    }
    return null;
  };

  /** P-23 §2.3 第 6 条：`<recv>.<name>()` 是否命中 `iter fn` 声明——按登记表 `isIter`
      条目判定（不按方法名硬编码）；返回泛型代入后的声明负载类型与二元负载标志 */
  const iterCallInfo = (
    e: Expr,
    env: ReadonlyMap<string, TypeExpr>,
  ): { payloadTy: TypeExpr | null; binary: boolean; hostKey: string } | null => {
    if (e.kind !== "CallExpr" || e.callee.kind !== "FieldExpr" || e.args.length !== 0) return null;
    const c = e.callee;
    const bt0 = expandTypeAlias(synth(c.target, env) ?? inferLiteralTargetType(c.target));
    const bt = bt0?.kind === "TypeRef" ? (expandTypeAlias(bt0.inner) ?? bt0.inner) : bt0;
    let key: string | null = null;
    let targs: readonly TypeExpr[] = [];
    if (bt?.kind === "TypeName") {
      key = nomName(bt);
      targs = bt.segArgs[bt.segArgs.length - 1] ?? [];
    } else if (bt?.kind === "TypeSlice" || bt?.kind === "TypeArray") {
      key = bt.kind === "TypeSlice" ? "[]T" : "[N]T";
      targs = [bt.elem];
    }
    if (key === null) return null;
    const b = BUILTIN_METHODS.get(`${key}.${c.name}`);
    if (b === undefined || !b.isIter) return null;
    return {
      payloadTy: b.sig.ret === null ? null : coreToTypeExprOpt(b.sig.ret, targs, b.sig.typeParams, e.span),
      binary: b.sig.ret?.kind === "tuple",
      hostKey: key,
    };
  };

  /** P-23：表达式内是否含 iter fn 调用（剥壳、被调链宿主、if/match 分支尾值）——
      含则该表达式的相容/定型级联一律跳过（E0349 已在调用点上报） */
  const containsIterCall = (x: Expr, env: ReadonlyMap<string, TypeExpr>, d = 0): boolean => {
    if (d > 12) return false;
    if (iterCallInfo(x, env) !== null) return true;
    switch (x.kind) {
      case "UnaryExpr": return containsIterCall(x.operand, env, d + 1);
      case "CallExpr":
        return (x.callee.kind === "FieldExpr" && iterCallInfo(x.callee.target, env) !== null) ||
          x.args.some((a) => containsIterCall(a.value, env, d + 1));
      default: {
        // S5b2：分支值位经通用壳拆解（任一臂的值含 iter 调用）
        const sh = shellOf(x);
        // 臂内的 `p.m()` 要按臂的作用域求值（`if p != null { p.iter() }` 里 p 已窄化）：同一节点只按一种环境求值，不先按外层可空类型写一遍（S2.1b-5 第 3 步，typeOf 写入冲突）
        return sh !== null && sh.arms.some((a) => { const v = armValue(a); return v !== null && containsIterCall(v, shellArmEnv(a, env, x.span), d + 1); });
      }
    }
  };

  /** S2.1b-3：返回应用条件窄化后的新 env（synth 合流定型用） */
  const bindCondEnv = (e: Expr, env: ReadonlyMap<string, TypeExpr>): ReadonlyMap<string, TypeExpr> => {
    const m = new Map(env);
    bindCond(e, m);
    return m;
  };
  /** S2.1b-3：返回应用模式绑定后的新 env */
  const bindPatternEnv = (p: Pattern, ty: TypeExpr | null, env: ReadonlyMap<string, TypeExpr>): ReadonlyMap<string, TypeExpr> => {
    const m = new Map(env);
    bindPattern(p, ty ?? OPAQUE, m);
    return m;
  };
  /**
   * S5b2：`catch` 绑定名的类型——被捕获调用的错误规格：单一错误是它的类型，`T!` 是 `AnyError`；
   * 联合错误没有对应的类型表达式，按不透明处理（`raise err` 原样再抛不做通道比较，`is` 模式不判属主）
   */
  const catchBinderTy = (inner: Expr, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan): TypeExpr => {
    const it = expandTypeAlias(synth(inner, env));
    const es = it !== null && it !== undefined && it.kind === "TypeResult" ? it.error : null;
    if (es?.kind === "ErrorSingle") return es.target;
    if (es?.kind === "ErrorUnion") return OPAQUE;
    return { kind: "TypeName", path: ["AnyError"], segArgs: [[]], span } as TypeName;
  };
  /** S5b2：壳臂的作用域 env（`shellOf` 的 `scope`）：条件窄化、模式绑定、catch 绑定名。块臂的块内绑定由调用方另加。 */
  const armScopeEnv = (sc: ShellScope, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan): ReadonlyMap<string, TypeExpr> => {
    switch (sc.kind) {
      case "outer": return env;
      case "cond": return bindCondEnv(sc.cond, env);
      case "pattern": return bindPatternEnv(sc.pattern, synth(sc.scrutinee, env), env);
      case "catch": return sc.binder === null ? env : new Map(env).set(sc.binder, catchBinderTy(sc.inner, env, span));
    }
  };
  /**
   * D105（surface/02 §3 第 3 条，跨作用域遮蔽合法）：闭包体的绑定环境，**唯一构造处**——`synth`（未标返回类型的箭头体定型）与
   * `checkRules`（闭包体检查）共用。返回的是外层 `env` 的副本：捕获名（`k = init` 取 init 在**外层**的类型，`fn[k]` 简写取外层同名类型）
   * 和形参（无标注的占位 OPAQUE，同 blockTailEnv 的约定）写进副本，所以闭包里的一切绑定只在闭包体内可见，外层 `env` 不变。
   */
  const closureBodyEnv = (e: Extract<Expr, { kind: "ClosureExpr" }>, env: ReadonlyMap<string, TypeExpr>): Map<string, TypeExpr> => {
    const m = new Map(env);
    for (const c of e.captures) {
      const init = c.init !== null && c.init !== undefined ? c.init : null;
      const ct = init !== null ? synth(init, env) : synth({ ...e, kind: "IdentExpr", name: c.name } as Expr, env);
      if (ct !== null) m.set(c.name, ct);
    }
    for (const p of e.params) if (!p.isSelf) m.set(p.name, p.type ?? OPAQUE);
    return m;
  };
  /**
   * S2.1b-3：块内 `val/var` 绑定顺序收进 env，返回用于尾表达式定型的新 env。
   * 只做顺序收集（无控制流），类型以标注或值推导为准；推不出的绑定跳过。
   */
  const blockTailEnv = (b: Block | null, env: ReadonlyMap<string, TypeExpr>): ReadonlyMap<string, TypeExpr> => {
    if (b === null) return env;
    const m = new Map(env);
    for (const s of b.stmts) {
      if (s.kind === "ValStmt" || s.kind === "VarStmt") {
        const name = s.kind === "ValStmt"
          ? (s.pattern.kind === "PatternBinding" ? s.pattern.name : null)
          : s.name;
        // S2.1b-3 复验 B1：未标注绑定也占位（OPAQUE），否则外层同名会穿过遮蔽被当成本绑定
        if (name !== null) m.set(name, s.typeAnn ?? synth(s.value, m) ?? OPAQUE);
      }
    }
    return m;
  };

  /** 壳的一个臂里的值表达式（块尾 / 表达式臂）所处的 env：臂的作用域（条件窄化、模式绑定、catch 绑定名），块臂再加块内绑定；成功侧、缺席臂用外层 env */
  const shellArmEnv = (a: ShellArm, env: ReadonlyMap<string, TypeExpr>, span: SourceSpan): ReadonlyMap<string, TypeExpr> =>
    a.kind === "block" ? blockTailEnv(a.block, armScopeEnv(a.scope, env, span))
    : a.kind === "expr" ? armScopeEnv(a.scope, env, span)
    : env;

  /** S2.1b-3 复验 B3：数组构造头的长度求值——可求值归一十进制原文，求不出返回 null */
  const evalArrayLenExpr = (len: Expr): string | null => {
    const L = len;
    if (L.kind === "LiteralExpr" && L.litKind === "int") {
      const v = intLitValue(L.value);
      return v === null ? null : String(v);
    }
    if (L.kind === "TypeQueryExpr") {
      const qn = evalConstTypeQuery(L, idx.typeQueryContext, new Set(ctx.typeParams.keys()));
      return qn === null ? null : String(qn);
    }
    const cv = evalConstVal(L, ISIZE, new Set(), ctx.constParams, false);
    return cv !== null && cv.kind === "int" ? String(cv.v) : null;
  };

  /** 定长数组的长度求值：优先 `lenExpr` 走 CTFE（`[sizeof<T>()]`/`const N`），求不出按 `len` 原文取整，再不行返回 null */
  const lenValOf = (t: Extract<TypeExpr, { kind: "TypeArray" }>): bigint | null => {
    if (t.lenExpr !== undefined && t.lenExpr !== null) {
      const s = evalArrayLenExpr(t.lenExpr);
      if (s !== null) return intLitValue(s);
    }
    return intLitValue(t.len);
  };

  /**
   * S5b0：`Ty` 的规范化（S5 设计 §3.2），全部类型比较与 `e.ty` 写入共用这一个函数：
   * 用户 `type` 别名（全部路径段实参、`dyn` 目标实参、错误规格）、透明目标别名（`isize`/`usize`）展开；
   * 定长数组长度与常量实参能按编译期常量求值的，统一写成十进制（core/01 §1.4 第 2 条：`[0x3]T` 与 `[3]T` 相等）。
   * `Self` 由各定型点先 `substSelf` 代入（依赖宿主，不在这里）。纯函数，不报诊断。
   */
  function normalizeTy(t: TypeExpr | null): TypeExpr | null {
    if (t === null) return null;
    const lens = (x: TypeExpr): TypeExpr => {
      switch (x.kind) {
        case "TypeName": {
          const segArgs = x.segArgs.map((sa) => sa.map(lens));
          return segArgs.every((sa, i) => sa.every((a, j) => a === x.segArgs[i]![j])) ? x : { ...x, segArgs };
        }
        case "TypeArray": {
          const elem = lens(x.elem);
          // 长度未写定（`len` 为空、`lenExpr` 求不出）时保持未定，不能落成 `BigInt("") = 0`
          const ev = x.lenExpr !== undefined && x.lenExpr !== null ? evalArrayLenExpr(x.lenExpr) : null;
          const v = ev !== null ? intLitValue(ev) : x.len !== "" ? intLitValue(x.len) : null;
          if (v !== null) {
            const { lenExpr: _drop, ...rest } = x;
            return { ...rest, len: String(v), elem };
          }
          return elem === x.elem ? x : { ...x, elem };
        }
        case "TypeConstArg": {
          const v = evalArrayLenExpr(x.expr);
          if (v === null || (x.expr.kind === "LiteralExpr" && x.expr.value === v)) return x;
          return { ...x, expr: { kind: "LiteralExpr", litKind: "int", value: v, span: x.expr.span } as Expr };
        }
        case "TypeDyn": {
          const target = lens(x.target);
          return target === x.target || target.kind !== "TypeName" ? x : { ...x, target };
        }
        case "TypeNullable": case "TypeRef": {
          const inner = lens(x.inner);
          return inner === x.inner ? x : { ...x, inner };
        }
        case "TypeSlice": {
          const elem = lens(x.elem);
          return elem === x.elem ? x : { ...x, elem };
        }
        case "TypeTuple": return { ...x, items: x.items.map(lens) };
        case "TypeResult": return { ...x, ok: lens(x.ok) };
        case "TypeFn": return { ...x, params: x.params.map(lens), ret: { ...x.ret, type: lens(x.ret.type) } };
        default: return x;
      }
    };
    return lens(expandTargetAlias(expandTypeAlias(t) ?? t));
  }

  /** S2.1b-3：TypeName 宿主上的字段/属性成员定型（FieldExpr 与 OptChainExpr 共用） */
  const memberTyOf = (bt0: TypeExpr | null, name: string): TypeExpr | null => {
    let bt = expandTypeAlias(bt0);
    // S2.1b-3 复验 B5：剥 heap 等 TypeRef——字段投影按宿主名义类型走；
    // 二次复验 R-B1：不剥 TypeNullable——`o.x` 于 `o: T?` 必须先窄化（core/01 §1.4 第 2 条）
    while (bt !== null && bt.kind === "TypeRef") {
      if (bt.ctor === "handle") return null; // 句柄不自动脱壳（P-20 裁定 4）；guard `borrow T` 透明投射到 `T`
      bt = expandTypeAlias(bt.inner);
    }
    if (bt === null || bt.kind !== "TypeName") return null;
    const tname = nomName(bt);
    if ((tname === "Range" || tname === "RangeInclusive") && (name === "start" || name === "end")) {
      return expandTypeAlias(bt.segArgs[bt.segArgs.length - 1]?.[0] ?? null);
    }
    if (ctx.typeParams.has(tname)) {
      const cands = ctx.typeParamSets.get(tname);
      if (cands !== undefined && cands.size > 0) {
        const cand0 = candTypes(cands)[0]!;
        const st0 = idx.structs.get(typeHeadName(cand0));
        const f0 = st0?.members.find((m) => m.kind === "FieldDecl" && m.name === name);
        if (f0?.kind === "FieldDecl") {
          // 台账 D189：泛型字段按候选的实例实参代入（`W<i64>.v` 得 `i64`，不是泛型形参名 `T`）
          const ft0 = expandTypeAlias(f0.type);
          const cargs = cand0.kind === "TypeName" ? (cand0.segArgs[cand0.segArgs.length - 1] ?? []) : [];
          return ft0 !== null && st0!.typeParams.length > 0 && cargs.length === st0!.typeParams.length ? substTypeParams(ft0, st0!.typeParams, [...cargs]) : ft0;
        }
      }
    }
    const bm = BUILTIN_METHODS.get(`${tname}.${name}`);
    if (bm !== undefined && bm.sig.params.length <= 1 && bm.sig.ret !== null) {
      return coreToTypeExpr(bm.sig.ret, [], [], bt.span);
    }
    const st = idx.structs.get(tname);
    const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === name);
    if (f === undefined || f.kind !== "FieldDecl") return null;
    const ft = expandTypeAlias(f.type);
    // S2.1b-3 复验 B6：泛型字段按实参替换（`Gb<bool>.v` → `bool`）
    const targs = bt.segArgs[bt.segArgs.length - 1] ?? [];
    if (ft !== null && st!.typeParams.length > 0 && targs.length === st!.typeParams.length) {
      return substTypeParams(ft, st!.typeParams, [...targs]);
    }
    return ft;
  };

  /**
   * S5a：`synth` 的结果同时写到 Core 节点的 `ty`（S5 设计 §3、§7）。
   * S5e：`synth`（S5 设计 §4.1）由原先的自下而上推导改名而来——推出 `e` 本身的类型并写 `e.ty`，与 probeType 共用同一实现，
   * 由 probing() 区分探 / 提交；规则检查改名 `checkRules`。只写不读：推不出不写，
   * 同一节点多次求值时后写的覆盖先写的；缺口与分歧由 tools/ty_audit.ts 统计。
   */
  /**
   * D96（next/00 §3.4，用户 2026-11-12 裁定选项 ①；`T? ! E` 左侧用户 2026-11-14 裁定）：`?.` 按左侧静态类型分派。
   *
   * 规则只有一处：左侧静态类型是 `T ! E` 时，`x?.f` / `x?.m(…)` 就是“先 `?` 传播、再访问成员”，节点原地改成
   * `FieldExpr(PropagateExpr(x), f)`（调用时 `CallExpr` 的 callee 随之是 `FieldExpr`）；左侧是 `T? ! E` 时先传播得到 `T?`，
   * 之后仍是可空链：节点保持 `OptChainExpr`，只把 `x` 换成 `PropagateExpr(x)`。左侧是 `T?` 时就是可空链（R5c，`?.` 不接调用 E0351）。
   * 此后通道相容（R5a）、成员查找、方法调用、所有权与生成全部走既有的 `expr?` 与字段 / 方法路径，没有第二套规则。
   *
   * 不变式：提交阶段，任何一个 `OptChainExpr`，在它被定型（`synth`）、检查（`check`、`checkRules`）之前，左侧是 `T ! E` / `T? ! E` 的
   * 都已按上面改写。做法是 `settleOptChains`：两个入口（`synth`、`checkRules`；`check` 经 `checkNode` 一定落到这两处之一，撤回变异证明它自己的入口去糖没有观察效果，不设）
   * 一进来就对整棵操作数子树（不跨绑定构造）改写完；改写由类型决定、幂等（改写后左侧不再是 `T ! E`）；先后顺序由 `classifyOptChain` →
   * `synth(左侧)` → 入口去糖的递归保证由内向外；入口先于任何对子节点 `kind` 的读取（成员调用、迭代源、接收者形态等）。
   * 兜底：提交阶段走到 `OptChainExpr` 的检查分支时左侧仍是 `T ! E`，`assertSettled` 抛内部错误，不静默当可空链。跨绑定构造（闭包、`if` / `match` / `catch` 壳）的子树由壳自己的入口
   * 再进入时处理，那时 `env` 已经带上绑定。去糖由类型决定，解析器不猜。写节点经 `effect`：探阶段（`probeType`）不执行，
   * 探阶段的结果只作提示。
   */
  function classifyOptChain(o: Extract<Expr, { kind: "OptChainExpr" }>, env: ReadonlyMap<string, TypeExpr>): "result" | "result-nullable" | "other" {
    const t = expandTypeAlias(synth(o.target, env));
    if (t === null || t === undefined || t.kind !== "TypeResult") return "other";
    return expandTypeAlias(t.ok)?.kind === "TypeNullable" ? "result-nullable" : "result";
  }
  function rewriteOptChain(o: Extract<Expr, { kind: "OptChainExpr" }>, env: ReadonlyMap<string, TypeExpr>): void {
    const k = classifyOptChain(o, env);
    if (k === "other") return;
    const target = o.target;
    effect(() => {
      const m = o as unknown as { kind: string; target: Expr };
      if (k === "result") m.kind = "FieldExpr";
      m.target = { kind: "PropagateExpr", inner: target, span: target.span } as Expr;
    });
  }
  /** 不变式的断言：提交阶段走到这里的 `?.` 左侧不能还是 `T ! E`（入口去糖漏了就是内部错误，不静默当可空链放行） */
  function assertSettled(o: Extract<Expr, { kind: "OptChainExpr" }>, env: ReadonlyMap<string, TypeExpr>): void {
    if (probing()) return;
    if (classifyOptChain(o, env) !== "other") {
      throw new Error(`内部错误：\`?.\` 左侧是 \`T ! E\` 却未去糖就进入检查（${o.span.file}:${o.span.startLine}）`);
    }
  }
  /** 另起绑定域的表达式：子树的 `env` 与外层不同，不在这里改写（由壳的入口再进入时处理） */
  const bindsOwnScope = (x: Expr): boolean => x.kind === "ClosureExpr" || x.kind === "SpinExpr" || shellOf(x) !== null;
  /**
   * D107：去糖的遍历只做一次——按最外层入口（`synth` / `checkRules`）的动态范围记“这些节点本范围内已经遍历并去糖过”。
   * 嵌套进入（`synthRaw` 对子表达式的递归、`classifyOptChain` 给左侧定型）时，已遍历过的子树整棵跳过；没遍历过的只有另起绑定域的壳 / 闭包体，
   * 它们由自己的入口带着正确的 `env` 再进入。范围一结束就丢弃，不跨入口、不跨检查存活（不是旁注表，也无需登记复位）。
   * 去糖的定义仍只有 `rewriteOptChain` 一处，这里只决定“哪些节点要走一遍”。
   */
  let settleCover: Set<object> | null = null;
  function inSettleExtent<R>(f: () => R): R {
    if (settleCover !== null) return f();
    settleCover = new Set();
    try { return f(); } finally { settleCover = null; }
  }
  function settleOptChains(root: Expr, env: ReadonlyMap<string, TypeExpr>): void {
    if (probing()) return;
    const cover = settleCover;
    if (cover === null) throw new Error("内部错误：settleOptChains 必须在 inSettleExtent 内调用");
    const visit = (x: unknown): void => {
      if (x === null || typeof x !== "object") return;
      if (Array.isArray(x)) { for (const y of x) visit(y); return; }
      const o = x as { kind?: unknown };
      if (typeof o.kind === "string") {
        if (!EXPR_KINDS.has(o.kind)) return; // 类型、模式、语句：不是操作数
        const ex = x as Expr;
        if (bindsOwnScope(ex) || cover.has(ex)) return;
        cover.add(ex);
        for (const k in ex) if (!NON_CHILD_KEYS.has(k)) visit((ex as unknown as Record<string, unknown>)[k]);
        if (ex.kind === "OptChainExpr") rewriteOptChain(ex, env);
        return;
      }
      // 没有 kind 的容器（实参项 `{ value }`、字段初值 `{ name, value }` 等）：继续往里找
      for (const k in x as Record<string, unknown>) if (!NON_CHILD_KEYS.has(k)) visit((x as Record<string, unknown>)[k]);
    };
    visit(root);
  }

  function synth(e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
    return inSettleExtent(() => synthSettled(e, env));
  }
  function synthSettled(e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
    // D96：入口先去糖（见 settleOptChains 的不变式）
    settleOptChains(e, env);
    const t = synthRaw(e, env);
    effect(() => {
      tyWriteAudit.cb?.(e, e.ty, t);
      // S5b0：节点上写规范化后的 `Ty`（S5 设计 §3.2）；返回值仍是原样，诊断文案不变
      // S5e（台账 D37）：已由期望类型定下的类型实参不被含 OPAQUE 的自下而上结果覆盖回去
      if (t !== null && !(tyHasOpaque(t) && e.ty !== undefined && !tyHasOpaque(e.ty))) {
        (e as { ty?: TypeExpr }).ty = normalizeTy(t) ?? t;
      }
    });
    return t;
  }

  /** 类型里含 OPAQUE 哨兵（`<opaque>`：自下而上推导没定下来的位置，如 `Vec.new()` 的元素类型） */
  function tyHasOpaque(t: TypeExpr | null | undefined): boolean {
    if (t === null || t === undefined) return false;
    switch (t.kind) {
      case "TypeName":
        return nomName(t) === "<opaque>" || t.segArgs.some((sa) => sa.some(tyHasOpaque));
      case "TypeNullable":
      case "TypeRef":
        return tyHasOpaque(t.inner);
      case "TypeSlice":
      case "TypeArray":
        return tyHasOpaque(t.elem);
      case "TypeTuple":
        return t.items.some(tyHasOpaque);
      case "TypeResult":
        return tyHasOpaque(t.ok);
      default:
        return false;
    }
  }

  /** 含占位的类型实参列表留空（`Vec<<opaque>>` → `Vec`），整体就是占位的返回 null；只用来判外形 */
  function stripOpaque(t: TypeExpr): TypeExpr | null {
    switch (t.kind) {
      case "TypeName":
        if (nomName(t) === "<opaque>") return null;
        return t.segArgs.some((sa) => sa.some(tyHasOpaque)) ? { ...t, segArgs: t.segArgs.map(() => []) } as TypeExpr : t;
      case "TypeNullable": { const i = stripOpaque(t.inner); return i === null ? null : { ...t, inner: i }; }
      case "TypeRef": { const i = stripOpaque(t.inner); return i === null ? null : { ...t, inner: i }; }
      case "TypeSlice": case "TypeArray": return tyHasOpaque(t.elem) ? null : t;
      case "TypeTuple": return t.items.some(tyHasOpaque) ? null : t;
      case "TypeResult": { const i = stripOpaque(t.ok); return i === null ? null : { ...t, ok: i }; }
      default: return t;
    }
  }

  /**
   * S5e（台账 D37，S5 设计 §4“期望类型下传到泛型构造的类型实参”）：叶子与期望类型兼容时，`act` 里 OPAQUE 的位置
   * 取期望类型的对应位置（`Vec.new()` 进 `Vec<i64>` 位定型为 `Vec<i64>`）。可空、`! E` 的外层由 coerce 表达，按内层对齐。
   */
  function fillOpaque(act: TypeExpr, want0: TypeExpr): TypeExpr {
    const want = expandTypeAlias(want0) ?? want0;
    if (act.kind === "TypeName" && nomName(act) === "<opaque>") return want;
    if (want.kind === "TypeNullable" && act.kind !== "TypeNullable") return fillOpaque(act, want.inner);
    if (want.kind === "TypeResult" && act.kind !== "TypeResult") return fillOpaque(act, want.ok);
    if (act.kind === "TypeName" && want.kind === "TypeName" && nomName(act) === nomName(want)) {
      const aa = act.segArgs[act.segArgs.length - 1] ?? [];
      const wa = want.segArgs[want.segArgs.length - 1] ?? [];
      if (aa.length !== wa.length || aa.length === 0) return act;
      return { ...act, segArgs: [...act.segArgs.slice(0, -1), aa.map((x, i) => fillOpaque(x, wa[i]!))] };
    }
    if (act.kind === "TypeNullable" && want.kind === "TypeNullable") return { ...act, inner: fillOpaque(act.inner, want.inner) };
    if (act.kind === "TypeRef" && want.kind === "TypeRef" && act.ctor === want.ctor) return { ...act, inner: fillOpaque(act.inner, want.inner) };
    if (act.kind === "TypeSlice" && want.kind === "TypeSlice") return { ...act, elem: fillOpaque(act.elem, want.elem) };
    if (act.kind === "TypeArray" && want.kind === "TypeArray") return { ...act, elem: fillOpaque(act.elem, want.elem) };
    if (act.kind === "TypeTuple" && want.kind === "TypeTuple" && act.items.length === want.items.length) {
      return { ...act, items: act.items.map((x, i) => fillOpaque(x, want.items[i]!)) };
    }
    return act;
  }

  /**
   * S5b1-12（覆盖不变式，S5 设计 §3.3）：`synth` 不定型的值节点在 `check` 里补写 `ty`——字面量按定向结果、
   * `null` 记 `null`（到达可空位的转换记在 `coerce` 的 NullLift）、`is` 测试记 `bool`、语句位的壳与 `void` 调用记 `void`。
   */
  const commitTy = (e: Expr, t: TypeExpr | null): void => {
    if (t === null) return;
    effect(() => { (e as { ty?: TypeExpr }).ty = normalizeTy(t) ?? t; });
  };
  const nameTy = (n: string, span: SourceSpan): TypeExpr => ({ kind: "TypeName", path: [n], segArgs: [[]], span } as TypeName);
  /**
   * 壳与容器字面量的 `ty`：有期望类型时就是期望类型（各臂、各元素的转换记在它们自己的叶子上，S5 设计 §4）；
   * 没有期望类型时探出公共类型；探不出的壳只会出现在值被丢弃的位置或已经报错的程序里，记 `void`。
   */
  const commitValueTy = (e: Expr, expected: TypeExpr | null, env: ReadonlyMap<string, TypeExpr>): void => {
    if (expected !== null && expected !== OPAQUE && !(expected.kind === "TypeName" && nomName(expected) === "<opaque>")) {
      commitTy(e, expected);
      return;
    }
    const t = probeType(e, env);
    commitTy(e, t ?? (shellOf(e) !== null ? nameTy("void", e.span) : null));
  };
  /** 字面量的定向结果：数值字面量取期望类型剥掉 `! E`、`?` 后的数值标量，没有就取自然型；字符串字面量定型为 `literal`（core/01 §1.4 第 3 条） */
  const literalTyOf = (lit: Extract<Expr, { kind: "LiteralExpr" }>, expected: TypeExpr | null, span: SourceSpan): TypeExpr | null => {
    switch (lit.litKind) {
      case "string": return nameTy("literal", span);
      case "bool": return nameTy("bool", span);
      case "char": return nameTy("char", span);
      default: {
        if (expected === null) return null; // 无上下文：E0312
        let w: TypeExpr | null = expected;
        if (w.kind === "TypeResult") w = expandTypeAlias(w.ok);
        if (w !== null && w.kind === "TypeNullable") w = expandTypeAlias(w.inner);
        const sn = scalarOf(w);
        if (sn !== null && (lit.litKind === "int" ? (sn in INT_RANGES || FLOATS.has(sn)) : FLOATS.has(sn))) return nameTy(sn, span);
        return nameTy(lit.litKind === "int" ? "i64" : "f64", span);
      }
    }
  };

  /**
   * S5b1-1：探阶段入口（S5 设计 §4.1）。与 synth 走同一推导路径，但所有效应
   * 被 probing() 屏蔽：不写 ty/coerce/inst，不报诊断，不写五张注解表，不动
   * instUndet/assocAmbig/assocOverlap/typeIdEntries/gatedPending/reportedConstCycles，
   * 不计 skip。用于 check() 需要先知道结果类型再决定期望类型下传的两阶段场景。
   */
  function probeType(e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
    probeBegin();
    try {
      return synth(e, env);
    } finally {
      probeEnd();
    }
  }


  /**
   * S5b1-1 自检（测试用 probeInvariantCheck 打开）；S5b1-8（台账 D33）改为比较内容：
   * - **写入计数：** 全部效应表（诊断、五张注解表、模块级记账）的写方法在自检期间换成计数版，
   *   探阶段任何一次写入都算违例——覆写已有键、写入相同值也抓得到；
   * - **字段快照：** 文件内全部 Expr 节点的 `ty` / `coerce` / `inst` 按对象身份取快照，
   *   探后逐个比较（子节点、兄弟节点上的写入同样抓得到）；`instUndet` 按身份比较。
   * 探阶段以空 env 求值——纯性不依赖 env，只验证“零效应”边界。
   */
  let probeAll: Expr[] | null = null;
  const probeExprs = (): Expr[] => {
    if (probeAll !== null) return probeAll;
    const all: Expr[] = [];
    const seen = new Set<object>();
    const collect = (x: unknown): void => {
      if (x === null || typeof x !== "object" || seen.has(x)) return;
      seen.add(x);
      if (Array.isArray(x)) { for (const y of x) collect(y); return; }
      const o = x as Record<string, unknown>;
      if (typeof o.kind === "string" && o.kind.endsWith("Expr")) all.push(o as unknown as Expr);
      for (const [k, v] of Object.entries(o)) if (!NON_CHILD_KEYS.has(k)) collect(v);
    };
    collect(file);
    probeAll = all;
    return all;
  };
  /** 在探阶段执行 `run`，断言没有任何效应（写入计数 + 全文件节点字段身份快照）。 */
  const probeGuard = (e: Expr, run: () => void): void => {
    const all = probeExprs();
    let writes = 0;
    const restores: (() => void)[] = [];
    const count = (obj: object, methods: readonly string[]): void => {
      const o = obj as Record<string, unknown>;
      for (const m of methods) {
        const orig = o[m] as (...a: unknown[]) => unknown;
        o[m] = (...a: unknown[]): unknown => { writes += 1; return orig.apply(obj, a); };
        restores.push(() => { delete o[m]; });
      }
    };
    const ARR = ["push", "pop", "shift", "unshift", "splice", "fill", "sort", "reverse"] as const;
    count(out, ARR);
    count(typeIdEntries, ARR);
    count(gatedPending, ARR);
    for (const m of [notes.callInst, notes.ctorInst, assocAmbig]) count(m, ["set", "delete"]);
    for (const m of [assocOverlap, reportedConstCycles]) count(m, ["add", "delete", "clear"]);
    const fields = all.map((x) => [x.ty, x.coerce, x.inst] as const);
    const sk0 = skipEvents().length, iu0 = instUndet, ns0 = newStackOperand;
    probeBegin();
    try {
      run();
    } finally {
      probeEnd();
      for (const r of restores) r();
    }
    const bad = all.findIndex((x, i) => x.ty !== fields[i]![0] || x.coerce !== fields[i]![1] || x.inst !== fields[i]![2]);
    if (writes !== 0 || skipEvents().length !== sk0 || instUndet !== iu0 || newStackOperand !== ns0 || bad >= 0) {
      const at = bad >= 0 ? `；字段被改：${all[bad]!.kind}（${all[bad]!.span.file}:${all[bad]!.span.startLine}）` : "";
      throw new Error(`内部错误：探阶段在 ${e.kind}（${e.span.file}:${e.span.startLine}）产生效应（写入 ${writes} 次、skip ${skipEvents().length - sk0} 次${instUndet !== iu0 ? "、instUndet 被改" : ""}${at}）`);
    }
  };
  /** 文件内每个 Expr 以空 env 过一次 `probeType`（`check` 入口另以真实 env 过整趟检查，见 `check`）。 */
  const probeSelfCheck = (): void => {
    const empty = new Map<string, TypeExpr>();
    for (const e of probeExprs()) probeGuard(e, () => { probeType(e, empty); });
  };

  /**
   * S5b2-2：壳的定型——各臂经 `shellOf` 合流：`never` 臂不约束结果，任一非 `never` 臂推不出则失败，
   * 臂尾为纯字面量时按自然型计入（宽度 / 收窄归 checkRules）。各形态沿用原 `synth` 的口径（零差异）：
   * - `if`、`match`：臂值合流；无尾值的块臂发散则不约束，否则 `match` 按 `void` 计入、`if` 推不出；`if` 两臂互不兼容报 E0345；
   *   `match` 的被匹配值推不出则失败；全部臂发散定为 `never`；
   * - `catch`：取被检式剥掉 `! E` / `?` 之后的类型（处理臂由 `check` 校验兼容）；
   * - `??`：取左侧剥空后的类型，与右侧互不兼容报 E0345；左侧是字面量推不出时取右侧。
   */
  function synthShell(e: Expr, sh: Shell, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
    const NEVERTY: TypeExpr = { kind: "TypeName", path: ["never"], segArgs: [[]], span: e.span } as TypeName;
    const VOIDTY: TypeExpr = { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeName;
    const litTy = (x: Expr, aenv: ReadonlyMap<string, TypeExpr>): TypeExpr | null =>
      synth(x, aenv) ?? (literalOnly(x) ? literalNaturalType(x) : null);
    const okOf = (t: TypeExpr | null | undefined): TypeExpr | null =>
      t === null || t === undefined ? null : t.kind === "TypeResult" ? t.ok : t.kind === "TypeNullable" ? t.inner : t;
    if (sh.form === "catch") {
      const inner = sh.arms[0]!;
      return inner.kind === "unwrap" ? okOf(synth(inner.expr, env)) : null;
    }
    if (sh.form === "coalesce") {
      const left = (sh.arms[0] as Extract<ShellArm, { kind: "unwrap" }>).expr;
      const right = (sh.arms[1] as Extract<ShellArm, { kind: "expr" }>).expr;
      const lt0 = synth(left, env);
      const lt2 = expandTypeAlias(lt0);
      const unwrapped = lt2?.kind === "TypeNullable" ? lt2.inner : lt2;
      const rtJoin = synth(right, env) ?? inferLiteralTargetType(right);
      if (
        unwrapped !== null && unwrapped !== undefined && rtJoin !== null && rtJoin !== undefined &&
        !compat(unwrapped, rtJoin) && !compat(rtJoin, unwrapped)
      ) {
        diag(E0345, `?? 两侧类型 \`${showType(unwrapped)}\` 与 \`${showType(rtJoin)}\` 不相同`, e.span);
        return null;
      }
      if (unwrapped !== null && unwrapped !== undefined) return unwrapped;
      // S2.1b-3 复验 B1：左侧是非字面量且推不出 → null 收口（`v.foo ?? n` 不能白拿右侧类型）
      if (lt0 === null && !literalOnly(left)) return null;
      return synth(right, env) ?? inferLiteralTargetType(right);
    }
    // if / match
    if (sh.scrutinee !== null && synth(sh.scrutinee, env) === null) return null;
    let ty: TypeExpr | null = null;
    for (const a of sh.arms) {
      let t: TypeExpr | null;
      if (a.kind === "missing") t = null;
      else if (a.kind === "block") {
        const benv = shellArmEnv(a, env, e.span);
        t = a.block.tail !== null ? litTy(a.block.tail, benv)
          : blockDiverges(a.block, benv) ? NEVERTY
          : sh.form === "match" ? VOIDTY : null;
      } else if (a.kind === "expr") t = litTy(a.expr, shellArmEnv(a, env, e.span));
      else t = null;
      if (isNeverTy(t)) continue;
      if (t === null) return null;
      if (ty === null) { ty = t; continue; }
      if (compat(ty, t)) continue;
      if (compat(t, ty)) { ty = t; continue; }
      if (sh.form === "if") diag(E0345, `if 两臂类型 \`${showType(ty)}\` 与 \`${showType(t)}\` 不相同`, e.span);
      return null;
    }
    return ty ?? NEVERTY;
  }

  /** 轻量类型推导（只覆盖约束来源需要的形态；推不出 → null） */
  function synthRaw(e: Expr, env: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
    // S5b2-2：控制流壳经通用拆解合流定型（synthShell），本函数不再按壳的节点种类分派
    {
      const sh = shellOf(e);
      if (sh !== null) return synthShell(e, sh, env);
    }
    switch (e.kind) {
      case "IdentExpr": {
        const local = env.get(e.name);
        if (local !== undefined) return expandTypeAlias(local);
        const cp = ctx.constParams.get(e.name);
        if (cp !== undefined) return expandTypeAlias(cp);
        const cd = idx.constDecls.get(identName(e));
        if (cd !== undefined) return expandTypeAlias(cd.type);
        // S2.1b-3 复验 M3：顶层 static 名字按声明类型定型（`COUNTER.read(...)` 等）
        const sd = idx.statics.get(identName(e));
        if (sd !== undefined && sd.type !== null) return expandTypeAlias(sd.type) ?? sd.type;
        // S2.1b-3：顶层函数名作值（`val g = helper`）定型为 fn 类型
        const fd = idx.fns.get(identName(e));
        if (fd !== undefined) {
          return {
            kind: "TypeFn",
            params: fd.params.map((p) => p.type ?? OPAQUE),
            paramModes: fd.params.map((p) => p.mode),
            ret: fd.ret ?? ({ type: { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, error: null }),
            span: e.span,
          } as TypeExpr;
        }
        return null;
      }
      case "SelfExpr": return expandTypeAlias(env.get("self") ?? null);
      case "OwnExpr": return synth(e.inner, env);
      case "NullExpr": return null;
      case "TupleExpr": {
        // S2.1b-3：元组逐元定型（任一元推不出 → null）
        const items: TypeExpr[] = [];
        for (const x of e.items) { const t = synth(x, env); if (t === null) return null; items.push(t); }
        return { kind: "TypeTuple", items, span: e.span } as TypeExpr;
      }
      case "TypeQueryExpr":
        return e.op === "typeid" ? U64 : USIZE;
      case "UnaryExpr": {
        if (e.op === "!") {
          const ot0 = synth(e.operand, env);
          // 二次复验 R-B3：`!` 的操作数须可证——`!v.foo` 不能凭返回 bool 蒙混
          if (ot0 === null && !literalOnly(e.operand)) return null;
          // `!` 不在 @operator 白名单（声明处 E0112），恒为内建 bool（设计卡 §3.5）
          return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeName;
        }
        if (e.op === "-" || e.op === "~") {
          const ot0 = synth(e.operand, env);
          // 设计卡 §3.5（M2）：与 checkRulesAt 共用 unaryOp，失败关闭时给 null，不回退成操作数类型
          return ot0 === null ? null : unaryOp(ot0, e.op, e.span).ty;
        }
        if (e.op === "*") {
          // P-28：`*e` 的类型是 `heap T` / `borrow T` 的内层 `T`；操作数不可解引用时失败关闭（诊断在 checkRules 报一次）
          return derefOf(synth(e.operand, env), e.span, false)?.inner ?? null;
        }
        return null;
      }
      case "BinaryExpr": {
        if (e.op === ".." || e.op === "..=") {
          // S2.1b-3：区间端点两侧皆字面量时用字面量自然型兜底（`1..5` → Range<i64>）
          const ep = synth(e.left, env) ?? synth(e.right, env) ?? inferLiteralTargetType(e.left) ?? inferLiteralTargetType(e.right);
          if (ep === null) return null;
          return {
            kind: "TypeName",
            path: [e.op === "..=" ? "RangeInclusive" : "Range"],
            segArgs: [[ep]],
            span: e.span,
          } as TypeName;
        }
        const lt0 = synth(e.left, env);
        const lt = lt0?.kind === "TypeRef" && lt0.ctor === "heap" ? lt0.inner : lt0;
        if (lt?.kind === "TypeName") {
          // 设计卡 §3.5：用户算符经唯一入口 opCallOf；失败关闭时给 null
          const r = opCallOf(lt, e.op, 2, e.span);
          if (r.k === "user") return r.ret;
          if (r.k === "declBad") return OPAQUE;
          if (r.k === "missing") return null;
        }
        if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%" || e.op === "&" || e.op === "|" || e.op === "^") {
          const rt0 = synth(e.right, env);
          const rt = rt0?.kind === "TypeRef" && rt0.ctor === "heap" ? rt0.inner : rt0;
          return lt ?? rt;
        }
        if (e.op === "<<" || e.op === ">>") {
          return lt;
        }
        if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=" || e.op === "&&" || e.op === "||") {
          return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeName;
        }
        return null;
      }
      case "CastExpr": {
        // 二次复验 R-B3：`as` 的操作数须可证——`v.foo.as<i64>()` 不能凭目标型蒙混
        const tt = synth(e.target, env);
        if (tt === null && !literalOnly(e.target)) return null;
        return e.checked ? wrapBuiltinRet(expandTypeAlias(e.toType) ?? e.toType, "CastError", e.span) : (expandTypeAlias(e.toType) ?? e.toType);
      }
      case "OldExpr": return synth(e.inner, env);
      case "PropagateExpr": {
        const t = synth(e.inner, env);
        if (t?.kind === "TypeResult") return t.ok;
        if (t?.kind === "TypeNullable") return t.inner;
        return t;
      }
      case "ResultExpr": return ctx.ret;
      case "FieldExpr": {
        // 模块限定路径（D48）：成员那一节点——常量 / 静态按声明类型，函数按 fn 类型，类型不是值；类型成员之后的一段与本地 `T.X` 同判
        const mr = declRefs.get(e);
        if (mr !== undefined) {
          if (mr.rest.length === 0) {
            const d = mr.member.decl;
            if (d !== null && (d.kind === "ConstDecl" || d.kind === "StaticDecl")) return d.type !== null ? expandTypeAlias(d.type) ?? d.type : null;
            if (d !== null && d.kind === "FnDecl") {
              return {
                kind: "TypeFn",
                params: d.params.map((p) => p.type ?? OPAQUE),
                paramModes: d.params.map((p) => p.mode),
                ret: d.ret ?? ({ type: { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, error: null }),
                span: e.span,
              } as TypeExpr;
            }
            return null;
          }
        }
        const narrowed = e.target.kind === "IdentExpr" || e.target.kind === "SelfExpr" || e.target.kind === "FieldExpr" ? placeKey(e) : null;
        if (narrowed !== null && env.has(narrowed)) return expandTypeAlias(env.get(narrowed)!);
        const hostName1 = hostNameOf(e.target);
        if (hostName1 !== null && !(e.target.kind === "IdentExpr" && (env.has(e.target.name) || idx.constDecls.has(identName(e.target)) || ctx.constParams.has(e.target.name)))) {
          const host = resolveNominalHost(hostName1);
          if (ctx.typeParams.has(host)) {
            const cands = ctx.typeParamSets.get(host);
            if (cands !== undefined && cands.size > 0) {
              const candList = candTypes(cands);
              const allSelfConst = candList.every((c) => {
                const ch = typeHeadName(c);
                const bt = BUILTIN_CONST_MAP[`${ch}.${e.name}`];
                if (bt !== undefined) return bt === ch;
                const cd = candConstDecl(c, e.name);
                return cd !== null && cd.type.kind === "TypeName" && nomName(cd.type) === ch;
              });
              if (allSelfConst) {
                return { kind: "TypeName", path: [host], segArgs: [[]], span: e.span } as TypeName;
              }
              const firstBt = BUILTIN_CONST_MAP[`${typeHeadName(candList[0]!)}.${e.name}`];
              if (firstBt !== undefined && candList.every((c) => BUILTIN_CONST_MAP[`${typeHeadName(c)}.${e.name}`] === firstBt)) {
                return { kind: "TypeName", path: [firstBt], segArgs: [[]], span: e.span } as TypeName;
              }
            }
          }
          const cTy = BUILTIN_CONST_MAP[`${host}.${e.name}`];
          if (cTy !== undefined) return { kind: "TypeName", path: [cTy], segArgs: [[]], span: e.span } as TypeName;
          // P-24 IT-5：`W.K` 不写类型实参。同一类型头下多个 impl 提供同名常量 → E0518；
          // 唯一候选且目标具体（`impl W<i32> { const K }`）时直选实体（implId 记注解给 gen）
          {
            const kc = (idx.implConsts.get(e.name) ?? []).filter((cp) => cp.entity.head === normHead(host) && cp.entity.trait === null);
            if (kc.length > 1) {
              diag(E0518, `经类型头 \`${host}\` 访问关联常量 \`${e.name}\` 时有 ${kc.length} 个 impl 目标提供，无法唯一选定`, e.span);
              return expandTypeAlias(kc[0]!.decl.type);
            }
            if (kc.length === 1 && kc[0]!.entity.tps.length === 0) {
              const cp = kc[0]!;
              noteCall(e, { recvTy: null, implArgs: [], dictArgs: [], recvDicts: false, implId: implIdOf(cp.entity) }, [], null);
              return expandTypeAlias(cp.decl.type);
            }
          }
          const assocCd = idx.constDecls.get(`${host}.${e.name}`);
          if (assocCd !== undefined) return expandTypeAlias(assocCd.type);
          const vi = idx.variants.get(`${host}.${e.name}`);
          if (vi !== undefined && vi.variant.tuplePayload === null && vi.variant.recordPayload === null) {
            return { kind: "TypeName", path: [vi.ownerName], segArgs: [[]], span: e.span } as TypeName;
          }
        }
        const bt = expandTypeAlias(synth(e.target, env));
        return memberTyOf(bt, e.name);
      }
      case "CallExpr":
        // S5d（台账 T5）：管道去糖后的调用与直接调用同一条定型规则
        return expandTypeAlias(sigOf(e, env)?.ret ?? null);
      case "OptChainExpr": {
        // S2.1b-3：`a?.m` 定型为成员类型的可空包（`T?` 上字段访问 → `M?`）
        // 三次复验 R3-B4：成员本身可空时压平——`a?.b`（`b: B?`）是 `B?` 不是 `B??`（core/01 `p == null` 整体 null）
        const t0 = expandTypeAlias(synth(e.target, env));
        const inn = t0?.kind === "TypeNullable" ? t0.inner : t0;
        const bt0 = inn?.kind === "TypeRef" && inn.ctor === "heap" ? inn.inner : inn;
        const m = memberTyOf(bt0 ?? null, e.name);
        if (m === null) return null;
        return m.kind === "TypeNullable" ? m : ({ kind: "TypeNullable", inner: m, span: e.span } as TypeExpr);
      }
      case "IndexExpr": {
        // S2.1b-3：字面量目标按自然型（`"abcdef"[0..1]` → str）
        const bt0 = synth(e.target, env) ?? inferLiteralTargetType(e.target);
        const bt = bt0?.kind === "TypeRef" && bt0.ctor === "heap" ? bt0.inner : bt0;
        if (bt?.kind === "TypeName") {
          // 设计卡 §3.5：用户 `[]` 经唯一入口 opCallOf
          const r = opCallOf(bt, "[]", 2, e.span);
          if (r.k === "user") return r.ret;
          if (r.k === "declBad") return OPAQUE;
          if (r.k === "missing") return null;
        }
        const idxTy = synth(e.index, env);
        if (
          (e.index.kind === "BinaryExpr" && (e.index.op === ".." || e.index.op === "..=")) ||
          (idxTy?.kind === "TypeName" && (nomName(idxTy) === "Range" || nomName(idxTy) === "RangeInclusive"))
        ) {
          if (bt?.kind === "TypeName" && (nomName(bt) === "String" || nomName(bt) === "str" || nomName(bt) === "literal")) {
            return { kind: "TypeName", path: ["str"], segArgs: [[]], span: e.span } as TypeName;
          }
          const elem = elemOf(bt ?? null);
          if (elem !== null) return { kind: "TypeSlice", elem, span: e.span } as TypeExpr;
        }
        return elemOf(bt ?? null);
      }
      case "NewExpr": {
        // S2.1：`new stack [n]T { fill: v }` 定型为 []T 视图（next/07 §2 第 1 条）
        if (e.head.ctor === "stack") {
          const op = e.operand;
          if (op.kind === "ConstructExpr" && op.head.kind === "ArrayHead") {
            return { kind: "TypeSlice", elem: op.head.elem, span: e.span } as TypeExpr;
          }
          return null;
        }
        const inner = synth(e.operand, env);
        // S2.1b-3：保留真实域头（gc/arena/…）——probeRef 的门禁归因依赖宿主 ctor
        if (inner !== null) {
          // S5b0（S5 设计 §3.2“还要一起修的三处”第 1 条）：保留 `shared(mutex)` 等模式参数
          // next/05 §1.1：`new handle T { … }` / `new handle own v` 返回主柄 `handle(own) T`（弱柄只经 `.weak()` 得到）
          const hp = e.head.ctor === "handle" && !e.head.params.includes("own") ? [...e.head.params, "own"] : e.head.params;
          return { kind: "TypeRef", ctor: e.head.ctor, params: hp, brand: null, inner, span: e.span } as TypeExpr;
        }
        // 操作数是纯字面量族时定型依赖上下文（`new heap 1` 进 `heap i64`）——内层按 <opaque>，内容由 checkRules 裁定
        if (literalOnly(e.operand)) {
          return { kind: "TypeRef", ctor: e.head.ctor, params: e.head.params, brand: null, inner: OPAQUE, span: e.span } as TypeExpr;
        }
        return null;
      }
      case "ConstructExpr": {
        const h = e.head;
        if (h.kind === "ScalarHead") return { kind: "TypeName", path: [h.name], segArgs: [[]], span: h.span } as TypeName;
        if (h.kind === "RecordHead") {
          const hv = variantPathOf(h.type);
          const vi = hv.owner !== null ? idx.variants.get(`${hv.owner}.${hv.member}`) : undefined;
          if (vi) {
            // R4-B1：记录变体同规——`O.S { v: n }` 按字段与初值合一（`O<i64>`；期望类型覆盖见 assertCompat）
            const rp = vi.variant.recordPayload ?? [];
            const oTps = vi.owner.kind === "EnumDecl" ? vi.owner.typeParams : [];
            if (oTps.length > 0 && e.init.kind === "FieldInits") {
              const inferred: TypeExpr[] = [];
              for (const tp of oTps) {
                let found: TypeExpr | null = null;
                for (const f of rp) {
                  const fi = e.init.items.find((x) => x.name === f.name);
                  if (!fi?.value) continue;
                  const vt = synth(fi.value, env) ?? inferLiteralTargetType(fi.value);
                  found = unifyForParam(f.type, vt, tp, fi.value.span);
                  if (found !== null) break;
                }
                if (found === null) { inferred.length = 0; break; }
                inferred.push(found);
              }
              if (inferred.length === oTps.length) {
                return { kind: "TypeName", path: [vi.ownerName], segArgs: [inferred], span: h.type.span } as TypeName;
              }
            }
            return { kind: "TypeName", path: [vi.ownerName], segArgs: [[]], span: h.type.span } as TypeName;
          }
          const resolvedHead = expandTypeAlias(h.type);
          const headTy = resolvedHead?.kind === "TypeName" ? resolvedHead : h.type;
          const st = idx.structs.get(nomName(headTy));
          const curArgs = headTy.segArgs[headTy.segArgs.length - 1] ?? [];
          if (st !== undefined && st.typeParams.length > 0 && curArgs.length === 0 && e.init.kind === "FieldInits") {
            // R3-B2：构造结果实参按字段声明类型与初值类型结构合一（`A { d: b }` → `A<3>`，含 `[N]u8` 长度位）
            const inferred: TypeExpr[] = [];
            for (const tp of st.typeParams) {
              let found: TypeExpr | null = null;
              for (const m of st.members) {
                if (m.kind !== "FieldDecl") continue;
                const fi = e.init.items.find((x) => x.name === m.name);
                if (!fi?.value) continue;
                const vt = synth(fi.value, env) ?? inferLiteralTargetType(fi.value);
                found = unifyForParam(m.type, vt, tp, fi.value.span);
                if (found !== null) break;
              }
              if (found !== null) inferred.push(found);
            }
            if (inferred.length === st.typeParams.length) {
              return {
                ...headTy,
                segArgs: [...headTy.segArgs.slice(0, -1), inferred],
              };
            }
          }
          return headTy;
        }
        if (h.kind === "ArrayHead") {
          // S1.6：数组构造式的类型是 [N]T，不是元素类型（core/01 §1.4）
          // S2.1b-3 复验 B3：写实长——可求值的按值归一（`0x3` → `3`），求不出的留原文
          const lv = evalArrayLenExpr(h.len);
          return { kind: "TypeArray", len: lv ?? "", elem: h.elem, span: h.span } as TypeExpr;
        }
        return null;
      }
      case "DivergeExpr":
        // S2.1b-3：发散表达式定型 never——合流处被剔除（core/01 §1.4 never 吸收）
        return { kind: "TypeName", path: ["never"], segArgs: [[]], span: e.span } as TypeName;
      case "ClosureExpr": {
        // S2.1b-3：闭包定型为 fn(...) -> Ret；未标注返回时块体按 void、表达式体按体定型
        const retTy = e.ret !== null ? e.ret.type : (
          e.body.kind === "Block" ? ({ kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr)
          : synth(e.body, closureBodyEnv(e, env)));
        if (retTy === null) return null;
        return {
          kind: "TypeFn",
          params: e.params.map((p) => p.type ?? OPAQUE),
          paramModes: e.params.map((p) => p.mode),
          ret: e.ret !== null ? e.ret : { type: retTy, error: null },
          span: e.span,
        } as TypeExpr;
      }
      case "ArrayLitExpr": {
        // S2.1b-3：位置数组字面量定型为 [N]T（E28 arr_lit）
        const el = e.items.length > 0 ? (synth(e.items[0]!, env) ?? inferLiteralTargetType(e.items[0]!)) : null;
        if (el === null) return null;
        // S2.1b-3 复验 B3：位置字面量的长度就是元素个数
        return { kind: "TypeArray", len: String(e.items.length), elem: el, span: e.span } as TypeExpr;
      }
      case "IsTestExpr": return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeName;
      // S2.1b-3 复验 M4：以下形态刻意不定型——LiteralExpr 由 checkRules 上下文定向；
      // AwaitExpr/SpinExpr 属 deferred（async 卷），ErrorExpr 是错误声明占位不是值
      case "LiteralExpr": case "AwaitExpr": case "SpinExpr": case "ErrorExpr": return null;
      // 控制流壳已在入口经 shellOf → synthShell 定型
      case "IfExpr": case "MatchExpr": case "CatchExpr": return null;
      default: {
        // M4：穷尽断言——新增 Expr 形态在此处编译失败，杜绝静默 return null
        const _exhaustive: never = e;
        return _exhaustive;
      }
    }
  }

  // --- E0319 形状 ---
  const checkPattern = (p: Pattern, scrutTy: TypeExpr | null = null): void => {
    // D85（next/01 §2.3）：dyn 被匹配值上的 `Concrete(v)` 是向下转型，不按结构体位置模式判 E0319
    const dscrut = scrutTy === null ? null : expandTypeAlias(scrutTy) ?? scrutTy;
    const dc = dynDowncast(p, dscrut);
    if (dc !== null) { checkPattern(dc.inner); return; }
    // D92 ②（next/01 §2.3）：dyn 上的向下转型只有 `Concrete(v)` 一种写法，记录形态 `Concrete { f: x }` 不允许
    if (p.kind === "PatternVariant" && p.record !== null && dynFormOf(dscrut) !== null) {
      diag(E0319, `\`dyn\` 上的向下转型只有 \`${p.type.path.join(".")}(v)\` 一种写法，不能用记录形态 \`${p.type.path.join(".")} { … }\``, p.span);
      return;
    }
    if (p.kind === "PatternVariant") {
      const vi = variantOf(p.type);
      if (vi === null) {
        // 台账 D74：结构体的记录模式与变体的记录模式查同一套字段名——不存在的字段、重复的字段报 E0319
        const st = p.record !== null || p.tuple !== null ? idx.structs.get(patHeadName(p.type)) : undefined;
        // 结构体的字段是具名的，没有位置形态：`R(t)` 不是合法的结构体模式（台账 T4-M3）；无载荷形态（`is R`、`R {}`）是类型测试，规范没写，不判
        if (st !== undefined && p.tuple !== null) {
          diag(E0319, `结构体 \`${p.type.path.join(".")}\` 的字段是具名的，不能用位置模式解构（写 \`${p.type.path.join(".")} { 字段: 模式 }\`）`, p.span);
          return;
        }
        if (st !== undefined && p.record !== null) {
          const decl = new Set(st.members.filter((m) => m.kind === "FieldDecl").map((m) => m.name));
          const dup = new Set<string>();
          for (const f of p.record) {
            if (!decl.has(f.name)) diag(E0319, `结构体 \`${p.type.path.join(".")}\` 没有字段 \`${f.name}\``, f.span);
            else if (dup.has(f.name)) diag(E0319, `字段模式 \`${f.name}\` 重复`, f.span);
            dup.add(f.name);
            if (f.pattern) checkPattern(f.pattern);
          }
        }
        return;
      }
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
    if (p.kind === "PatternSome") {
      const ex = scrutTy === null ? null : expandTypeAlias(scrutTy) ?? scrutTy;
      checkPattern(p.inner, ex?.kind === "TypeNullable" ? ex.inner : null);
    } else if (p.kind === "PatternOk" || p.kind === "PatternErr") checkPattern(p.inner);
  };

  const isRefutable = (p: Pattern): boolean => {
    switch (p.kind) {
      case "PatternWildcard": case "PatternBinding": return false;
      case "PatternLiteral": case "PatternSome": case "PatternOk": case "PatternErr": return true;
      case "PatternVariant": {
        const vi = variantOf(p.type);
        if (vi !== null) return true; // 变体模式可反驳
        return !idx.structs.has(patHeadName(p.type)); // struct 解构不可反驳；未知路径按可反驳
      }
    }
  };

  /** 模式绑定名入 env：绑定继承被匹配值类型，子位推不出按 OPAQUE（验收 B6） */
  const bindPattern = (p: Pattern, ty0: TypeExpr, env: Map<string, TypeExpr>): void => {
    const ty = expandTypeAlias(ty0) ?? ty0;
    // D85：dyn 被匹配值上的 `Concrete(v)` 向下转型，绑定的类型按存储形态还原（next/01 §2.3 第 2 条）
    const dc = dynDowncast(p, ty);
    if (dc !== null) {
      bindPattern(dc.inner, downcastBindingType(dc, dc.inner.kind === "PatternBinding" && dc.inner.mode === "own"), env);
      return;
    }
    switch (p.kind) {
      case "PatternBinding": env.set(p.name, ty); return;
      case "PatternVariant": {
        const vi = variantOf(p.type);
        // S5e（台账 D13、D29）：类型头无法解析（类型位置的未声明名，D29 待裁定、按外部不透明处理）时，解构出的绑定
        // 定为 `<ext_opaque>`，与其他外部不透明节点同一口径；变体已知、元数不符等已报错的情形仍记 OPAQUE
        const unresolvedHead = (vi === null || vi === undefined) && !idx.structs.has(patHeadName(p.type));
        const missTy: TypeExpr = unresolvedHead ? ({ kind: "TypeName", path: ["<ext_opaque>"], segArgs: [[]], span: p.span } as TypeExpr) : OPAQUE;
        // 台账 D64 ①：限定的变体模式（`B.X`）所属的名义类型须就是被匹配值的类型；`B.X` 去匹配 `A` 类型的值报 E0345。
        // 只判限定写法：裸变体名按声明序取第一个同名变体，属主不可靠
        if (vi !== null && p.type.path.length >= 2 && ty.kind === "TypeName") {
          const scrut = nomName(ty);
          if (idx.enums.has(scrut) && scrut !== vi.ownerName) {
            diag(E0345, `变体模式 \`${p.type.path.join(".")}\` 属于 \`${vi.ownerName}\`，被匹配的值是 \`${showType(ty)}\``, p.span);
          }
        }
        const ownerTps = vi?.owner.kind === "EnumDecl" ? vi.owner.typeParams : [];
        const ownerTargs = ty.kind === "TypeName" ? (ty.segArgs[ty.segArgs.length - 1] ?? []) : [];
        if (p.tuple !== null) {
          for (const [i, sub] of p.tuple.entries()) {
            const rawPay = vi?.variant.tuplePayload?.[i];
            const subTy = rawPay && ownerTps.length
              ? substTypeParams(rawPay, ownerTps, ownerTargs)
              : (rawPay ?? missTy);
            bindPattern(sub, subTy, env);
          }
        }
        if (p.record !== null) {
          const st = idx.structs.get(patHeadName(p.type));
          for (const f of p.record) {
            const sf = st?.members.find((m) => m.kind === "FieldDecl" && m.name === f.name);
            const rawFt = vi?.variant.recordPayload?.find((d) => d.name === f.name)?.type
              ?? (sf && sf.kind === "FieldDecl" ? sf.type : missTy);
            const ft = ownerTps.length
              ? substTypeParams(rawFt, ownerTps, ownerTargs)
              : rawFt;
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

  /** 二次复验 R-B3：`some`/`ok`/`err` 模式用在可证不符的类型上报 E0345，不绑 OPAQUE 蒙混；推不出/不透明的宿主不判 */
  const checkPatternShape = (p: Pattern, ty0: TypeExpr, depth = 0, matchArmTop = false): void => {
    if (depth > 16) return;
    const ty = expandTypeAlias(ty0) ?? ty0;
    if (ty === null || ty === undefined) return;
    // 可证明的「非 want 形」：裸名字限 knownName（typeParam/opaque/未知名不判）；结构形除 TypeDyn 外均可证
    const provableWrong = (want: "nullable" | "result"): boolean => {
      const good = want === "nullable" ? ty.kind === "TypeNullable" : ty.kind === "TypeResult";
      if (good) return false;
      if (ty.kind === "TypeName") {
        const n = nomName(ty);
        if (n === "<opaque>" || n === "never" || ctx.typeParams.has(n) || !knownName(n)) return false;
        return true;
      }
      if (want === "nullable" ? ty.kind === "TypeResult" : ty.kind === "TypeNullable") return true;
      return ty.kind === "TypeArray" || ty.kind === "TypeSlice" || ty.kind === "TypeTuple" ||
        ty.kind === "TypeFn" || ty.kind === "TypeRef";
    };
    /** R5d（next/00 §5.1、core/01）：`some(...)` 与 `null` 模式要求被测表达式的静态类型可空——两个模式共用这一处判定 */
    const needNullable = (tag: string): void => {
      if (ty.kind === "TypeName" && ctx.typeParams.has(nomName(ty))) {
        diag(E0345, `模式 \`${tag}\` 要求静态类型已知可空（\`T?\`），类型形参 \`${lastSeg(ty)}\` 未知可空`, p.span);
        return;
      }
      if (provableWrong("nullable")) diag(E0345, `模式 \`${tag}\` 要求可空类型 \`T?\`，实得 \`${showType(ty)}\``, p.span);
    };
    // D85：向下转型——子模式照常查；栈 `dyn` 上 `own` 的 E0211 由所有权检查器报（宿主只是借用，next/01 §2.3），这里不再重报。
    // 具体类型是否实现该 trait 的判定，规范没写报什么码，待裁定（日志“没做 / 交接”）
    const dc = dynDowncast(p, ty);
    if (dc !== null) {
      // D92 ①（next/01 §2.3）：还原成的具体类型须实现该 dyn 的 trait，否则这个向下转型永不命中——报 E0345。
      // 具体类型解析不出（外部不透明、未声明）时不判，由名字解析与外部成员归因处理
      const dynTy = ty.kind === "TypeRef" ? ty.inner : ty;
      const cn = nomName(dc.concrete);
      // 台账 D92 保留项：内建与标量（`i64`、`String`、`Vec<T>`……）同判——凡是名字能解析成已声明 / 内建类型的都判，泛型占位与外部名不判
      if (dynTy.kind === "TypeDyn" && !ctx.typeParams.has(cn) && resolveTypeName(cn) === "declared" && !satisfiesTrait(dc.concrete as TypeExpr, nomName(dynTy.target), ctx.typeParams)) {
        diag(E0345, `向下转型的具体类型 \`${showType(dc.concrete as TypeExpr)}\` 没有实现 \`${showType(dynTy.target as TypeExpr)}\`，这个 \`dyn\` 里永远装不到它`, p.span);
      }
      checkPatternShape(dc.inner, OPAQUE, depth + 1);
      return;
    }
    // P-28 附录 C `R2`（台账 D100）：被测值是 heap / borrow 壳时，匹配内层变体 / 结构体模式必须显式写 `*e`（`match *p { … }`、`if *p is Pat`、
    // `guard *p is …`）——不写 `*` 的 `if p is W.Wrap(u)` 是 `D64` ① 只拦 TypeName 留下的偶然脱壳。匹配外层壳自身的写法（`some(q)` / `null`：被测类型是 `T?`；
    // `dyn` 向下转型：上面已返回）不受影响。heap 报 E0216（隐式脱壳），borrow 报 E0345（卫兵不进 T 位）
    if (depth === 0 && ty.kind === "TypeRef" && (ty.ctor === "heap" || ty.ctor === "borrow") && p.kind === "PatternVariant" && (expandTypeAlias(ty.inner) ?? ty.inner).kind !== "TypeDyn") {
      diag(
        ty.ctor === "heap" ? E0216 : E0345,
        `被测值是 \`${showType(ty)}\`：匹配它里面的 \`${p.type.path.join(".")}\` 要显式写 \`*\`（match *p { … } / if *p is …）；不写 * 的模式匹配是隐式脱壳（P-28）`,
        p.span,
      );
      return;
    }
    // 台账 D82（next/00 §5.1，用户 2026-11-16 裁定 ②）：被匹配位置的静态类型就是结构体 `R` 时，
    // 裸 `R`（`r is R`，文法里是名字恰为类型名的绑定）与空记录 `R {}` 是恒真的类型测试，没有可解构的内容——报 E0319。
    // `match` 臂顶层单独写的 `R` 仍是绑定名（现行规则，E0316 管），不在此列；`dyn` 向下转型已在上面按 D92 处理
    const rName = ty.kind === "TypeName" ? nomName(ty) : null;
    const rDecl = rName !== null ? idx.structs.get(rName) : undefined;
    if (rDecl !== undefined && rName !== null) {
      // 裸名可以是结构体名，也可以是指向它的类型别名名（`type A = Bx<i64>`，`a is A`，台账 D137 ④）：被匹配类型 `ty` 在函数开头已展开别名，
      // 绑定名这一侧同样展开后比较
      const bareName = (n: string): boolean => {
        if (n === rName) return true;
        const target = expandTypeAlias({ kind: "TypeName", path: [n], segArgs: [[]], span: p.span } as TypeExpr);
        return target !== null && target.kind === "TypeName" && nomName(target) === rName && idx.rawTypeAliases.has(n);
      };
      const bare = p.kind === "PatternBinding" && p.mode === null && bareName(p.name) && !(depth === 0 && matchArmTop);
      const emptyRec = p.kind === "PatternVariant" && p.tuple === null && p.record !== null && p.record.length === 0 && patHeadName(p.type) === rName;
      if (bare || emptyRec) {
        const fld = rDecl.members.find((m) => m.kind === "FieldDecl");
        diag(
          E0319,
          `被匹配值的类型就是结构体 \`${rName}\`，\`${bare ? rName : `${rName} {}`}\` 是恒成立的类型测试，没有可解构的内容：去掉这次测试，或写 \`${rName} { ${fld !== undefined && fld.kind === "FieldDecl" ? fld.name : "字段"} }\` 解构`,
          p.span,
        );
        return;
      }
    }
    switch (p.kind) {
      case "PatternLiteral":
        if (p.litKind === "null") needNullable("null");
        return;
      case "PatternSome":
        if (ty.kind === "TypeNullable") { checkPatternShape(p.inner, ty.inner, depth + 1); return; }
        needNullable("some");
        return;
      case "PatternOk": case "PatternErr": {
        const tag = p.kind === "PatternOk" ? "ok" : "err";
        if (ty.kind === "TypeResult") {
          const inner =
            p.kind === "PatternOk" ? ty.ok
              : TYPE_KINDS.has(ty.error.kind) ? (ty.error as unknown as TypeExpr)
              : OPAQUE;
          checkPatternShape(p.inner, inner, depth + 1);
          return;
        }
        if (provableWrong("result")) diag(E0345, `模式 \`${tag}\` 要求错误结果类型 \`T!E\`，实得 \`${showType(ty)}\``, p.span);
        return;
      }
      case "PatternVariant": {
        // 载荷子模式按声明类型继续判（与 bindPattern 同型推导）
        const vi = variantOf(p.type);
        // 模式里的未知变体（`E.Nope`、`io.IoError.Nope`）：属主是已声明的枚举 / 错误类型却没有这个变体，报 E0339（与表达式位置 `E.Nope` 同判，S2.1b-4 D48）
        if (vi === null && p.type.path.length >= 2) {
          const owner = variantPathOf(p.type).owner!;
          if (idx.enums.has(owner)) diag(E0339, `枚举或错误类型 \`${owner}\` 没有变体 \`${lastSeg(p.type)}\``, p.span);
        }
        const ownerTps = vi?.owner.kind === "EnumDecl" ? vi.owner.typeParams : [];
        const ownerTargs = ty.kind === "TypeName" ? (ty.segArgs[ty.segArgs.length - 1] ?? []) : [];
        if (p.tuple !== null) {
          for (const [i, sub] of p.tuple.entries()) {
            const rawPay = vi?.variant.tuplePayload?.[i];
            const subTy = rawPay && ownerTps.length ? substTypeParams(rawPay, ownerTps, ownerTargs) : (rawPay ?? OPAQUE);
            checkPatternShape(sub, subTy, depth + 1);
          }
        }
        if (p.record !== null) {
          const st = idx.structs.get(patHeadName(p.type));
          for (const f of p.record) {
            if (!f.pattern) continue;
            const sf = st?.members.find((m) => m.kind === "FieldDecl" && m.name === f.name);
            const rawFt =
              vi?.variant.recordPayload?.find((d) => d.name === f.name)?.type ??
              (sf && sf.kind === "FieldDecl" ? sf.type : OPAQUE);
            const ft = ownerTps.length ? substTypeParams(rawFt, ownerTps, ownerTargs) : rawFt;
            checkPatternShape(f.pattern, ft, depth + 1);
          }
        }
        return;
      }
      default: return;
    }
  };

  /** `&&` 链上的 is 测试绑定入 env：if/while/guard 条件成立位可见（`||` 不保证成立不绑） */
  const bindCond = (e: Expr, env: Map<string, TypeExpr>): void => {
    if (e.kind === "IsTestExpr") bindPattern(e.pattern, synth(e.target, env) ?? OPAQUE, env);
    else if (e.kind === "BinaryExpr" && e.op === "&&") { bindCond(e.left, env); bindCond(e.right, env); }
    else if (e.kind === "BinaryExpr" && e.op === "!=" && (e.right.kind === "NullExpr" || (e.right.kind === "LiteralExpr" && (e.right.litKind as string) === "null"))) {
      // S1.6 B2：可空窄化（core/02 §2.2、§4.3）：`p != null` 成立的区域内 p 取非空类型
      const key = placeKey(e.left);
      if (key !== null) {
        const t = synth(e.left, env);
        if (t?.kind === "TypeNullable") env.set(key, t.inner);
      }
    }
  };
  /** 可窄化位置的路径键：`p`、`self.f`、`p.a.b`；其余表达式不窄化。 */
  function placeKey(e: Expr): string | null {
    if (e.kind === "IdentExpr") return e.name;
    if (e.kind === "SelfExpr") return "self";
    if (e.kind === "FieldExpr") {
      const base = placeKey(e.target);
      return base === null ? null : `${base}.${e.name}`;
    }
    return null;
  }

  const checkExhaustive = (m: MatchExpr, env: ReadonlyMap<string, TypeExpr>): void => {
    const catchAll = m.arms.some((a) => a.guard === null &&
      (a.pattern.kind === "PatternWildcard" || a.pattern.kind === "PatternBinding"));
    if (catchAll) return;
    const st = synth(m.scrutinee, env);
    // 被匹配类型推不出：归因（外部 / 门禁内 / 已报）或 E0348（core/01 §1.4 第 5 条），不再放行（S2.1b-4 第 5 步）
    if (st === null) { reportUnprovable(null, m.scrutinee, env, "match 被匹配值"); return; }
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
    // P-28 R2：heap / borrow 壳上写了变体模式，臂上已按“要显式写 *”报过，不再叠一条“不可枚举”
    if (st.kind === "TypeRef" && (st.ctor === "heap" || st.ctor === "borrow") && (expandTypeAlias(st.inner) ?? st.inner).kind !== "TypeDyn" && m.arms.some((a) => a.pattern.kind === "PatternVariant")) return;
    if (st.kind !== "TypeName") {
      // 非名义被匹配类型（slice/tuple/array/fn/dyn/ref/brand）值域不可枚举 → 必须通配
      diag(E0337, `match 未穷尽：\`${typeHeadName(st)}\` 值域不可枚举，需要通配 \`_\` 分支`, m.span);
      return;
    }
    const en = idx.enums.get(nomName(st));
    if (en === undefined) {
      const name = nomName(st);
      if (scalarOf(st) === "bool") {
        const t = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "true");
        const f = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "false");
        if (!(t && f)) diag(E0337, `match 未穷尽：bool 需 true/false 双分支或通配 \`_\``, m.span);
        return;
      }
      if (idx.structs.has(name)) {
        // 结构体单构造域：未加守卫的同型解构分支即穷尽（绑定/通配已在上面的 catchAll）
        const decon = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternVariant" && patHeadName(a.pattern.type) === name);
        if (!decon) diag(E0337, `match 未穷尽：\`${name}\` 需要同型解构分支或通配 \`_\``, m.span);
        return;
      }
      // 已知不可枚举头（标量、str/String/literal、内建名义类型）→ 必须通配；其余未知名按 Q4 免报
      if (NONCONSTRUCTIBLE_HEADS.has(name)) {
        diag(E0337, `match 未穷尽：\`${name}\` 值域不可枚举，需要通配 \`_\` 分支`, m.span);
      } else if (!idx.enums.has(name)) {
        // 不是已知可枚举头：导入的外部类型（surface/02 §7 第 7 条，不判）或推不出（E0348）
        if (resolveTypeName(name) === "external") skip("E0337", "external", siteOf(m.span));
        else reportUnprovable(null, m.scrutinee, env, "match 被匹配值");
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
  const checkConstruct = (e: ConstructExpr, env: ReadonlyMap<string, TypeExpr>, inNew = false): void => {
    const h = e.head;
    if (h.kind === "ScalarHead") {
      if (!SCALARS.has(h.name)) diag(E0315, `\`${h.name}\` 不是可构造标量头`, h.span);
      else if (e.init.kind !== "PosInits" || e.init.items.length !== 1) {
        diag(E0314, `标量构造 \`${h.name}\` 只接受单个位置初始化项`, e.span);
      }
      return;
    }
    if (h.kind === "ArrayHead") {
      let n: bigint | null = null;
      if (h.len.kind === "LiteralExpr" && h.len.litKind === "int") {
        n = intLitValue(h.len.value);
      } else if (h.len.kind === "TypeQueryExpr") {
        const qn = evalConstTypeQuery(h.len, idx.typeQueryContext, new Set(ctx.typeParams.keys()));
        if (qn === null) {
          diag(E0340, `数组构造长度 \`${h.len.op}<${typeHeadName(h.len.targetType)}>()\` 的目标类型无编译期静态定长布局`, h.len.span);
        } else {
          n = BigInt(qn);
        }
      } else {
        const cv = evalConstVal(h.len, ISIZE, new Set(), ctx.constParams, !inNew);
        if (cv !== null && cv.kind === "int") {
          if (cv.v < 0n) {
            diag(E0344, `数组构造长度必须 >= 0，当前求值结果为 \`${cv.v}\``, h.len.span);
          } else {
            n = cv.v;
          }
        } else if (cv !== null && cv.kind !== "abstract" && !inNew) {
          diag(E0344, `数组构造长度表达式必须为整数类型`, h.len.span);
        }
      }
      if (e.init.kind === "PosInits") {
        if (n !== null && BigInt(e.init.items.length) !== n) {
          diag(E0314, `数组构造初始化项个数 ${e.init.items.length} 与声明长度 [${n}] 不符`, e.span);
        }
      } else if (e.init.kind === "FieldInits") {
        diag(E0314, `数组构造不接受字段初始化项（写位置项或 { fill: v }）`, e.span);
      } else if (e.init.kind === "FillInit" && !inNew) {
        // D124（core/01 §2.1，用户 2026-11-16 裁定新开 E0352）：fill 按位复制 N 份，元素须 TrivialCopy。
        // 判定与点名都走 predicates 的存储分类（trivialCopyType / trivialCopyBlame 同源）；
        // `new stack [n]T { fill: v }`（inNew）同一要求由 E0310 报，不重复
        const pix = { ...predIx, typeParams: ctx.typeParams };
        // 视图元素按位复制得到同源新视图，不拦（E0207-P10，用户 2026-11-16 确认）；
        // 填充值的静态类型是 `literal`（静态文本、不带计数，`literal <: String`，core/01 §3）时，按位复制进 `String`
        // 元素是独立的零成本值——按值的类型判，不按表达式形状判（台账 D136，用户 2026-11-16 裁定 A；
        // E29 矩阵 SC/body_for 的 `fill: "a"`、`fill: ("a")`、`fill: if c { "a" } else { "b" }`、`fill: l` 同理）
        const fv = probeType(e.init.value, env) ?? inferLiteralTargetType(e.init.value); // 裸字面量 synth 不定型（由上下文定向），取其自然型
        const litFill = fv !== null && fv.kind === "TypeName" && nomName(fv) === "literal";
        const b = litFill ? null : trivialCopyBlame(pix, h.elem, true);
        if (b !== null) {
          const leaf = showType(b.leaf);
          const chain = b.path.map((p) => `\`${showType(p.owner)}\` 的${p.label}`).join(" → ");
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
          diag(
            E0352,
            `\`fill\` 把填充值按位复制成${n === null ? " N " : ` ${n} `}份，元素类型 \`${showType(h.elem)}\` 不满足 TrivialCopy：${chain === "" ? "" : `${chain}：`}${why}`,
            e.init.value.span,
          );
        } else if (trivialCopyType(pix, h.elem) === "deferred") {
          skip("E0352", unkCat(h.elem), siteOf(h.span));
        }
      }
      return;
    }
    const resolvedHead = expandTypeAlias(h.type);
    const tn = resolvedHead?.kind === "TypeName" ? resolvedHead : h.type;
    const st = idx.structs.get(nomName(tn));
    const vi = variantOf(tn);
    if (st === undefined && vi === null) {
      // 头名解析不到声明（导入名、跨模块类型、书写错误）按 Q4 不透明：不报；
      // E0315 只管"已知不可构造"的头（core/01 §1.2 清单、声明内枚举/错误名、内建名义类型）
      const name = nomName(tn);
      if (NONCONSTRUCTIBLE_HEADS.has(name) || idx.enums.has(name)) {
        diag(E0315, `\`${tn.path.join(".")}\` 不是可构造的记录 / 变体记录头`, h.span);
      } else if (importedNames.has(tn.path[0]!) || importPathSegs.has(tn.path[0]!)) {
        // 导入的外部类型（成员导入，或经已导入模块 / 导入路径限定）：surface/02 §7 第 7 条外部成员，不判构造头
        skip("E0315", "external", siteOf(h.span));
      } else if (errReportedAt(h.span)) {
        skip("E0315", "reported", siteOf(h.span)); // 未声明的头名：E0347 已由 resolver 报
      } else {
        diag(E0348, `构造头 \`${tn.path.join(".")}\` 无法解析为声明或外部成员（检查器能力缺口）`, h.span);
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
    const st = synth(m.scrutinee, env);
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
    const en = idx.enums.get(nomName(st));
    if (en === undefined) {
      if (scalarOf(st) === "bool") {
        const t = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "true");
        const f = m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternLiteral" && a.pattern.value === "false");
        return t && f;
      }
      return idx.structs.has(nomName(st)) &&
        m.arms.some((a) => a.guard === null && a.pattern.kind === "PatternVariant" && patHeadName(a.pattern.type) === nomName(st));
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
    // S5b2：块尾 / 语句位的壳经通用拆解，扫各臂（成功侧与缺席的 else 没有语句）
    const scanExpr = (e: Expr): boolean =>
      shellOf(e)?.arms.some((a) =>
        a.kind === "block" ? loopHasBreak(a.block, label, nested) : a.kind === "expr" ? scanExpr(a.expr) : false) ?? false;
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
    // S5b2：壳经通用拆解——各臂都发散才发散。`??` 的成功侧总有值，不发散；非穷尽 match 的缺席分支是逃逸出口；
    // `catch` 只看处理臂（块尾隐式返回判定保留这一种，S5 设计 §4.1 附录 T S5-T4）；无 else 的 if 不发散
    const sh = shellOf(e);
    if (sh !== null) {
      if (sh.form === "coalesce") return false;
      if (sh.form === "match" && (sh.arms.length === 0 || !matchExhaustive(e as MatchExpr, env))) return false;
      // 各臂在自己的作用域里求值（条件窄化、模式绑定、catch 绑定名），与定型、核对用同一个 `armScopeEnv`（台账 D69）；块内绑定由 blockDiverges 加
      return sh.arms.every((a) =>
        a.kind === "unwrap" ? true : a.kind === "missing" ? false
        : a.kind === "block" ? blockDiverges(a.block, armScopeEnv(a.scope, env, e.span)) : exprDiverges(a.expr, armScopeEnv(a.scope, env, e.span)));
    }
    // never 返回的调用
    if (e.kind === "CallExpr") {
      const t = synth(e, env);
      return t !== null && scalarOf(t) === "never";
    }
    return false;
  };
  const diverges = (stmts: readonly Stmt[], env: ReadonlyMap<string, TypeExpr>): boolean => {
    for (const s of stmts) {
      if (s.kind === "ReturnStmt" || s.kind === "RaiseStmt" || s.kind === "BreakStmt" || s.kind === "ContinueStmt") return true;
      // while true { B }：B 无指向本循环的 break → 无落出出口
      // `while (true)` 与 `while true` 同样发散（D12：括号只决定优先级，不改变判定，next/00 §2 括号在核心树里本就透明）
      if (s.kind === "WhileStmt" && s.cond.kind === "LiteralExpr" && s.cond.value === "true" &&
          !loopHasBreak(s.body, s.label, false)) return true;
      if (s.kind === "ExprStmt" && exprDiverges(s.expr, env)) return true;
      if ((s.kind === "RcheckStmt" || s.kind === "MaskStmt" || s.kind === "UncheckStmt") && blockDiverges(s.body, env)) return true;
    }
    return false;
  };
  const blockDiverges = (b: Block, env: ReadonlyMap<string, TypeExpr>): boolean =>
    // 尾表达式在块内绑定之后求值（blockTailEnv，与 shellArmEnv 的块臂同一规则，台账 D69）
    (b.tail !== null && exprDiverges(b.tail, blockTailEnv(b, env))) || diverges(b.stmts, env);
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
    // `val x = (Pt { a: 1 })` 与不加括号同样是名义写法（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）
    switch (e.kind) {
      case "ConstructExpr": return true;
      case "TypeQueryExpr": return true;
      case "NewExpr": return isNominal(e.operand);
      case "ClosureExpr":
        return e.ret !== null && e.params.every((p) => p.isSelf || p.type !== null);
      case "CallExpr": {
        const c = e.callee;
        const hn = c.kind === "FieldExpr" ? hostNameOf(c.target) : null;
        if (hn !== null) return idx.variants.has(`${resolveNominalHost(hn)}.${(c as { name: string }).name}`);
        return false;
      }
      case "FieldExpr": {
        // 单元变体引用 NetError.Refused 或标量关联常量 i64.MAX / 关联 const（类型名在本行）
        const hn = hostNameOf(e.target);
        if (hn === null) return false;
        const host = resolveNominalHost(hn);
        return (
          idx.variants.has(`${host}.${e.name}`) ||
          BUILTIN_CONST_MAP[`${host}.${e.name}`] !== undefined ||
          idx.constDecls.has(`${host}.${e.name}`)
        );
      }
      default: return false;
    }
  };


  // --- S1.6 B2：类型兼容（core/01 §1.4）。只在两侧都确知时报，未知不报（Q4） ---
  const WIDEN: Readonly<Record<string, readonly string[]>> = {
    i8: ["i16", "i32", "i64"], i16: ["i32", "i64"], i32: ["i64"], i64: [],
    u8: ["u16", "u32", "u64"], u16: ["u32", "u64"], u32: ["u64"], u64: [],
    f32: ["f64"], f64: [],
  };
  /** 本模块全部声明的类型形参名：别处签名未代换的 T 不算名义类型。 */
  const anyTypeParamNames: ReadonlySet<string> = (() => {
    const out = new Set<string>();
    const add = (tps: readonly TypeParam[] | undefined): void => {
      for (const tp of tps ?? []) out.add(tp.name);
    };
    for (const f of [file, ...blueprints]) {
      for (const it of f.items) {
        if (it.kind === "FnDecl" || it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "ImplDecl" || it.kind === "TraitDecl") {
          add(it.typeParams);
        }
        if (it.kind === "ImplDecl" || it.kind === "TraitDecl") {
          for (const m of it.members) if (m.kind === "FnDecl") add(m.typeParams);
        }
      }
    }
    return out;
  })();
  const normScalar = (n: string): string => (n === "isize" ? "i64" : n === "usize" ? "u64" : n);
  /** E0107 禁用的类型头：已有专码，不再叠报 E0345。 */
  const FORBIDDEN_HEADS: ReadonlySet<string> = new Set(["Option", "Result"]);
  const STR_NAMES: ReadonlySet<string> = new Set(["str", "String", "literal"]);
  /** 语义上确知的非数值名：`void`/`AnyError`/`Range`/`RangeInclusive` 进名位须严格比较（不能宽松放行） */
  const SPECIAL_NAMES: ReadonlySet<string> = new Set(["void", "AnyError", "Range", "RangeInclusive"]);
  /** 名字确知：标量、字符串族、本构建可见的 struct / enum / error、泛型名义内建（`Vec`/`SlotBuf`/`SlotPut`——
      R4-B4 实例实参不变式要求进入严格比较）；其余（opaque、Self、Ordering/FaultCode/具名错误等）不比较。 */
  const GENERIC_NOMINAL_BUILTINS: ReadonlySet<string> = new Set(["Vec", "SlotBuf", "SlotPut"]);
  /**
   * 类型名的解析结果（S2.1b-4 第 4 步，台账 D43；P-22 §2.5）：只有两种有结论的结果——
   * `declared`：本构建里有声明（标量、字符串族、struct / enum / error、泛型名义内建）；
   * `external`：导入的外部成员（成员导入的名字、`<ext_opaque>`；surface/02 §7 第 7 条，种类未知、不判）。
   * 其余（`<opaque>`、`Self`、泛型占位、未声明名）是 `unresolved`——未声明名由 resolver 报 E0347，占位由期望类型实例化，
   * 到比较处仍是 unresolved 的按 core/01 §1.4 第 5 条 fail-closed，不再有“名字不认识就放行”的出口。
   */
  const resolveTypeName = (n: string): "declared" | "external" | "unresolved" => {
    if (n === "<opaque>" || n === "Self") return "unresolved";
    if (SCALARS.has(n) || STR_NAMES.has(n) || SPECIAL_NAMES.has(n) || GENERIC_NOMINAL_BUILTINS.has(n) ||
      idx.structs.has(n) || idx.enums.has(n)) return "declared";
    if (n === "<ext_opaque>" || n.includes("~?") || importedNames.has(n)) return "external"; // `~?`：蓝图不可用的模块上的类型（唯一名带 `?` 键）
    return "unresolved";
  };
  /**
   * 类型名是外部成员（surface/02 §7 第 7 条，不判）：蓝图不可用的模块上的类型（`?` 键）、成员导入的外部名、外部不透明哨兵。
   * 名字解析已把类型指到一个声明（键含 `:`）、或根本没有身份的用户类型名，都不是外部成员——宿主解析不出就是 E0348，不放行（失败关闭，设计 §5.1 第 5 条）
   */
  const isExternalType = (t: TypeName): boolean =>
    (t.declKey !== undefined && t.declKey.startsWith("?")) || nomName(t).includes("~?") || nomName(t) === "<ext_opaque>" || importedNames.has(nomName(t)) ||
    // 名字解析已经报过未声明的名字（E0347）：没有身份的类型名就是那个未声明的名字，程序本来就被拒绝，不再叠报 E0348
    (t.declKey === undefined && priorDiags.some((d) => d.code.startsWith("E0347")));
  /** 确证不同：蓝图不可用的外部类型与本模块声明的类型（设计 §10 裁定 3 选项 C）；与内建类型、其他外部类型证明不了，不在此列 */
  const provablyDistinct = (x: string, y: string): boolean =>
    (x.includes("~?") && idx.localTypes.has(y)) || (y.includes("~?") && idx.localTypes.has(x));
  const knownName = (n: string): boolean => resolveTypeName(n) === "declared";
  /** 未实例化/未知名一侧（`Vec.new()` 的 `T` 占位名、`<opaque>`、外部类型名）——不可证，按能力域放行 */
  /** 放行点的归类：涉及的未知名里只要有一个是未解析的就是能力缺口，全是导入的外部成员就是外部（surface/02 §7 第 7 条） */
  const unkCat = (...ts: readonly TypeExpr[]): "external" | "capability" =>
    ts.every((t) => !unknownTypeName(t) || (t.kind === "TypeName" && resolveTypeName(nomName(t)) === "external")) ? "external" : "capability";
  const unknownTypeName = (t: TypeExpr): boolean =>
    t.kind === "TypeName" && !ctx.typeParams.has(nomName(t)) && !ctx.constParams.has(nomName(t)) && !knownName(nomName(t));
  /** R5-M5：递归展开透明目标别名（`isize`→`i64`、`usize`→`u64`，64 位目标）——比较位不设特判，先规范化再比较 */
  // 函数声明提升：`satisfiesCandidateSet` 在 walkTypes 期（本 const 初始化位之前）即被调用——箭头函数会触发 TDZ
  function expandTargetAlias(t: TypeExpr): TypeExpr {
    switch (t.kind) {
      case "TypeName": {
        const n = nomName(t);
        const target = n === "isize" ? "i64" : n === "usize" ? "u64" : null;
        const expandedArgs = t.segArgs.map((sa) => sa.map((a) => expandTargetAlias(a)));
        if (target !== null && t.path.length === 1) {
          return { ...t, path: [target], segArgs: [[]] } as TypeExpr;
        }
        if (expandedArgs.every((sa, i) => sa.every((a, j) => a === t.segArgs[i]![j]))) return t;
        return { ...t, segArgs: expandedArgs };
      }
      case "TypeDyn": {
        const target = expandTargetAlias(t.target);
        return target === t.target || target.kind !== "TypeName" ? t : { ...t, target };
      }
      case "TypeNullable": return { ...t, inner: expandTargetAlias(t.inner) };
      case "TypeRef": return { ...t, inner: expandTargetAlias(t.inner) };
      case "TypeArray": case "TypeSlice": return { ...t, elem: expandTargetAlias(t.elem) };
      case "TypeTuple": return { ...t, items: t.items.map(expandTargetAlias) };
      case "TypeResult": return { ...t, ok: expandTargetAlias(t.ok) };
      case "TypeFn": return {
        ...t,
        params: t.params.map(expandTargetAlias),
        ret: { ...t.ret, type: expandTargetAlias(t.ret.type) },
      };
      default: return t;
    }
  }
  const normalize = normalizeTy;
  // --- R5-B6（§10.7 第 1 项）：compat 改肯定式默认拒绝表——两侧已知且未命中放行规则即拒（core/01 §1.4 第 2 条） ---
  /**
   * 隐式脱壳的位置形态（core/02 §2.3，台账 D97）：`heap T`（含 `heap? T`）进入非引用位置。dyn 位（栈 dyn 擦除、`heap dyn → dyn`）是现行擦除入口，
   * 维持现状；未知名位（被调泛型函数尚未实例化的形参名、外部成员类型）按能力域放行；当前函数自己的类型形参是已知的刚性类型，照常判。内层 `T` 是否相容另判（相容 E0216，不相容 E0345）。
   * `compatCo` 的 heap 分支与 `noteCompat` 的不相容分支共用这一处，两处对“哪些位置算隐式脱壳”不会各说各话
   */
  function heapUnboxSite(want0: TypeExpr, act0: TypeExpr): boolean {
    const peel = (t: TypeExpr): TypeExpr => (t.kind === "TypeNullable" ? peel(t.inner) : t);
    const want = peel(want0);
    const act = peel(act0);
    if (act.kind !== "TypeRef" || act.ctor !== "heap" || want.kind === "TypeRef" || want.kind === "TypeDyn") return false;
    return !unknownTypeName(want);
  }
  /** 兼容判定（布尔视图）：`compatCo` 不为 null 即兼容。 */
  function compat(want0: TypeExpr | null, act0: TypeExpr | null): boolean {
    return compatCo(want0, act0) !== null;
  }
  /**
   * S5b1-7（台账 T6）：兼容判定与隐式转换链是同一个判定——不兼容返回 `null`，兼容返回
   * `act → want` 实际发生的转换链（从内向外，`at(-1).to` 即到达去向的类型；没有转换为空数组）。
   * 不记入链的（S5 设计 §3.1）：`never → T`、元组/数组逐分量（落在各自子叶子）、同名实例
   * 实参比对、能力域放行（推不出不写链）。`ToHeapDyn` 现行规则不收裸值进 `heap` 位，没有产生路径。
   */
  function compatCo(want0: TypeExpr | null, act0: TypeExpr | null): readonly Coercion[] | null {
    // R5-M5：比较前规范化——展开用户别名与透明目标别名（isize/usize，含递归位）
    const want = normalize(want0);
    const act = normalize(act0);
    const OK: readonly Coercion[] = [];
    const yes = (b: boolean): readonly Coercion[] | null => (b ? OK : null);
    if (want === null || act === null) { skip("compat", "capability", `${want0 === null ? "want" : "act"}=null`); return OK; }
    if (act.kind === "TypeName" && nomName(act) === "never") return OK;
    // 壳内映射：act 已坐在同样的壳里（S? → T?、S!E → T!E）——内层转换发生在壳内，`to` 记外层 want
    const liftIn = (cs: readonly Coercion[] | null, outer: TypeExpr): readonly Coercion[] | null =>
      cs === null ? null : cs.map((c) => ({ ...c, to: outer }));
    const lift = (cs: readonly Coercion[] | null, c: Coercion): readonly Coercion[] | null =>
      cs === null ? null : [...cs, c];
    if (want.kind === "TypeResult") {
      // T ! E → T ! E'：值部分按壳内兼容，错误部分须相容（转发入口，D91；与 raise / expr? 同一判定）
      if (act.kind === "TypeResult" && errorChannelRejects(want.error, errorNamesOf(act.error)).length > 0) return null;
      return act.kind === "TypeResult"
        ? liftIn(compatCo(want.ok, act.ok), want)
        : lift(compatCo(want.ok, act), { kind: "ResultLift", to: want });
    }
    if (act.kind === "TypeResult") return null;
    if (want.kind === "TypeNullable") {
      return act.kind === "TypeNullable"
        ? liftIn(compatCo(want.inner, act.inner), want)
        : lift(compatCo(want.inner, act), { kind: "NullLift", to: want });
    }
    if (act.kind === "TypeNullable") {
      // 位置非空：T? 不兼容 T（fn 位同判——R5-M3 交叉表发现 i64?→fn 误放行）；dyn 擦除归 dyn 位规则；位置类型未知（形参等）不比较
      if (unknownTypeName(want)) return OK;
      return want.kind === "TypeDyn" ? [{ kind: "ToDyn", trait: want.target, mut: want.mode === "mut", eraseTy: act, to: want }] : null;
    }
    if (want.kind === "TypeRef") {
      if (act.kind === "TypeRef") {
        // S2.2-1（next/05 §1.4、§4.1）：句柄与 guard 的放行规则写成肯定式——同构造器、同模式（主柄 / 弱柄；只读 / 写 guard）、内层兼容才放行，
        // 其余（主柄 ↔ 弱柄无隐式退化、只读 ↔ 写 guard、句柄 / guard 与其他引用构造器互入）一律不兼容（E0345）
        if (want.ctor === "handle" || want.ctor === "borrow" || act.ctor === "handle" || act.ctor === "borrow") {
          if (want.ctor !== act.ctor) return null;
          const flag = want.ctor === "handle" ? "own" : "mut";
          return want.params.includes(flag) === act.params.includes(flag) ? yes(compat(want.inner, act.inner)) : null;
        }
        if (want.ctor !== act.ctor) return OK; // 跨存储类别归各卷规则
        return yes(compat(want.inner, act.inner));
      }
      // P-22 §4 第 12 项（已裁定）：裸值 T 进 `heap U` 位一律拒；未知名按能力域放行；
      // 其他存储类别的 `T → ref T`（borrow 借用、gc/arena/handle/raw 门禁内域）归各卷规则，能力域放行
      // 延迟域构造器位（gc / raw / arena / handle / borrow / shared）：特性门禁（E0109）已拦，由对应切片放开并补兼容规则
      // 裸值进句柄 / guard 位置不成立（句柄只经 `new handle`、`.weak()`，guard 只经 `get()` / `get_mut()` 取得）；未知名按能力域放行
      if (want.ctor === "handle" || want.ctor === "borrow") {
        if (unknownTypeName(act)) { skip("compat/ref", unkCat(want, act), `${showType(act)}→${want.ctor}`); return OK; }
        return null;
      }
      if (want.ctor !== "heap") { skip("compat/ref", "gated", `${showType(act)}→${want.ctor} [${GATED_CTOR_OWNER[want.ctor] ?? "S2.3–S4.1"}]`); return OK; }
      if (unknownTypeName(act)) { skip("compat/ref", unkCat(want, act), `${showType(act)}→heap`); return OK; }
      return null;
    }
    if (act.kind === "TypeRef") {
      // 句柄 / guard 不会脱壳成裸值（`val g: i64 = h.get()?` 是 E0345）；其余引用构造器 `heap T → T` 归 E0216
      if (act.ctor === "handle" || act.ctor === "borrow") {
        if (unknownTypeName(want)) { skip("compat/ref", unkCat(want, act), `${act.ctor}→${showType(want)}`); return OK; }
        return null;
      }
      // 其余存储域（gc / arena / raw / shared）：门禁内域，兼容规则随各域放开
      if (act.ctor !== "heap") return OK;
      // D97（core/02 §2.3）：`heap T → T` 位不脱壳。dyn 位（栈 dyn 擦除、`heap dyn → dyn`）是现行擦除入口，维持现状；
      // 未知名 / 类型形参位（被调泛型函数的形参）按能力域放行；其余先问内层 `T` 能否进这个位置——不相容是类型不符（E0345），
      // 相容才是隐式脱壳（E0216，由叶子上的 `HeapUnbox` 报）
      // 台账 D182：`heap dyn Tr` → `dyn Tr2` 与栈 dyn 同一条 trait 身份判定（不是脱壳，不走 HeapUnbox）
      if (want.kind === "TypeDyn" && act.inner.kind === "TypeDyn") return yes(dynTraitSame(want, act.inner));
      if (!heapUnboxSite(want, act)) return OK;
      const inner = compatCo(want, act.inner);
      return inner === null ? null : [{ kind: "HeapUnbox", to: act.inner }, ...inner];
    }
    // dyn 擦除维持现状（P-22 §5）：dyn 位收任意值；dyn 值之间只认同一 trait、同泛型实参（台账 D182，用户 2026-11-18 裁定：
    // 不做跨 trait / 超 trait 的 dyn 转换；mut dyn → 只读 dyn 的降级由调用点按权限判，这里不看 mode）
    if (want.kind === "TypeDyn") {
      return act.kind === "TypeDyn" ? yes(dynTraitSame(want, act)) : [{ kind: "ToDyn", trait: want.target, mut: want.mode === "mut", eraseTy: act, to: want }];
    }
    // D174（next/01 §2.1）：栈 `dyn` / `mut dyn` 值只进 `dyn` 位（上面的分支）；进其他位置不再无条件放行——
    // 与其他 act 形态一样落到下面按 want 类别的分支（fn / 元组 / 切片 / 数组 / 具名类型各自判，want 是未知名才按能力域放行）
    // 2026-11-05：fn↔fn 比元数、形参、模式、返回、错误规格（P-22 §4 第 12 项“维持现状”已废止）
    if (want.kind === "TypeFn") {
      if (act.kind === "TypeFn") return yes(typeSame(want, act));
      if (unknownTypeName(act)) { skip("compat/fn", unkCat(want, act), `${showType(act)}→fn`); return OK; }
      return null;
    }
    if (act.kind === "TypeFn") {
      if (unknownTypeName(want)) { skip("compat/fn", unkCat(want, act), `fn→${showType(want)}`); return OK; }
      return null;
    }
    // 品牌位（arena 生命周期）与常量实参占位不是兼容位——能力域放行
    if (want.kind === "TypeBrand" || act.kind === "TypeBrand") {
      skip("compat/brand", "gated", `${want.kind}~${act.kind} [S2.3：arena 品牌，放开时补兼容规则]`); return OK;
    }
    if (want.kind === "TypeConstArg" || act.kind === "TypeConstArg") {
      skip("compat/brand", "capability", `${want.kind}~${act.kind}`); return OK;
    }
    if (want.kind === "TypeTuple") {
      if (act.kind === "TypeTuple") {
        return yes(want.items.length === act.items.length && want.items.every((x, i) => compat(x, act.items[i] ?? null)));
      }
      // 元组位只收元组值；未知名按能力域放行
      if (unknownTypeName(act)) { skip("compat/tuple", unkCat(want, act), `${showType(act)}→tuple`); return OK; }
      return null;
    }
    if (act.kind === "TypeTuple") {
      if (unknownTypeName(want)) { skip("compat/tuple", unkCat(want, act), `tuple→${showType(want)}`); return OK; }
      return null;
    }
    if (want.kind === "TypeSlice") {
      // R4-B4（P-22 §4 第 10 项裁定）：切片元素位不变式——`[]i32` 与 `[]i64` 不互通
      // core/01 §1.4 第 2 条（P-25 VC-1）：`[N]T`、`Vec<T>` 不隐式兼容 `[]T`，须写 `.as_slice()`
      if (act.kind === "TypeSlice") return yes(typeSame(want.elem, act.elem));
      if (unknownTypeName(act)) { skip("compat/slice", unkCat(want, act), `${showType(act)}→[]`); return OK; }
      return null;
    }
    if (want.kind === "TypeArray") {
      if (act.kind === "TypeArray") {
        // core/01 §1.4 第 2 条（S2.1b-3）：两侧长度都已写定时按值比较（`0x3` = `3`、`[sizeof<T>()]` 走 CTFE），未写定侧不约束
        if (want.len !== "" && act.len !== "") {
          const wl = lenValOf(want);
          const al = lenValOf(act);
          if (wl !== null && al !== null) { if (wl !== al) return null; }
          else if (want.len !== act.len) return null;
        }
        // R4-B4（同上裁定）：定长数组元素位不变式——`[3]i32` 与 `[3]i64` 不互通
        return yes(typeSame(want.elem, act.elem));
      }
      if (unknownTypeName(act)) { skip("compat/array", unkCat(want, act), `${showType(act)}→[N]`); return OK; }
      return null;
    }
    if (act.kind === "TypeSlice" || act.kind === "TypeArray") {
      if (unknownTypeName(want)) { skip("compat/slice", unkCat(want, act), `[]→${showType(want)}`); return OK; }
      return null;
    }
    if (want.kind !== "TypeName" || act.kind !== "TypeName") {
      // 兜底默认拒绝：两侧已知且互异的剩余形态（理论上已穷尽）拒；任一侧未知名能力域放行
      if (unknownTypeName(want) || unknownTypeName(act)) { skip("compat/kind", unkCat(want, act), `${want.kind}~${act.kind}`); return OK; }
      return null;
    }
    const w = nomName(want);
    const a = nomName(act);
    if (ctx.typeParams.has(w) || ctx.typeParams.has(a)) {
      if (w === a) return OK;
      // 类型形参只与自身兼容；另一侧名字未知时不比较
      return yes(!((ctx.typeParams.has(w) || knownName(w)) && (ctx.typeParams.has(a) || knownName(a))));
    }
    if (w !== a && provablyDistinct(w, a)) return null;
    {
      const wr = resolveTypeName(w), ar = resolveTypeName(a);
      if (wr !== "declared" || ar !== "declared") {
        // 两侧都是导入的外部成员：同名是同一个导入（唯一性由 E0317 / E0350 保证），兼容；不同名，外部类型之间的关系不在本单元的证明义务内
        if (wr === "external" && ar === "external") {
          if (w === a) return OK;
          skip("compat/external", "external", `${w}~${a}`);
          return OK;
        }
        // 一侧外部、一侧本地声明或未解析：外部成员种类未知（可能是任何类型），不判
        if (wr === "external" || ar === "external") { skip("compat/external", "external", `${w}~${a}`); return OK; }
        skip("compat/knownName", "capability", `${w}~${a}`);
        return OK;
      }
    }
    // core/01 §3（P-25 VC-2）：退化半格 `literal <: String`、`literal <: str`；`String` 与 `str` 互不兼容
    if (STR_NAMES.has(w) && STR_NAMES.has(a)) {
      if (w === a) return OK;
      return a === "literal" && (w === "str" || w === "String") ? [{ kind: "LitWiden", to: want }] : null;
    }
    const nw = normScalar(w);
    const na = normScalar(a);
    if (nw !== na) return (WIDEN[na] ?? []).includes(nw) ? [{ kind: "NumWiden", to: want }] : null;
    // S2.1b-3 三次复验 R3-B3：同名名义类型的实例实参逐个比较（`B<bool>` ≠ `B<i64>`、`A<3>` ≠ `A<4>`、enum 同规）
    // 写法的路径段数不是类型的一部分（`io.IoError` / `IoError`）：只比末段的实参
    const wa = lastTypeArgs(want), aa = lastTypeArgs(act);
    // 实参全空=未实例化（`Vec.new()` 的裸 `Vec`、断言位回填前的裸构造头、`A<M,>` 部分位）——按能力域放行
    if (aa.length === 0) return OK;
    if (wa.length !== aa.length) return null;
    for (let j = 0; j < wa.length; j++) {
      if (!typeArgCompat(wa[j]!, aa[j]!)) return null;
    }
    return OK;
  }
  /** 实例实参逐位比较：常量实参按值/名比较（`3`=`0x3`、`N` 只与自身相等），类型实参走 compat */
  function typeArgCompat(w: TypeExpr, a: TypeExpr): boolean {
    if (w.kind === "TypeConstArg" || a.kind === "TypeConstArg") {
      if (w.kind !== "TypeConstArg" || a.kind !== "TypeConstArg") return false;
      const wv = evalArrayLenExpr(w.expr);
      const av = evalArrayLenExpr(a.expr);
      if (wv !== null && av !== null) return wv === av;
      const wi = w.expr.kind === "IdentExpr" ? w.expr.name : null;
      const ai = a.expr.kind === "IdentExpr" ? a.expr.name : null;
      return wi !== null && wi === ai;
    }
    // R3-B2：常量形参名在实参位是 TypeName（`A<M>`）——按名比较身份，不同常量形参名不兼容
    if (w.kind === "TypeName" && a.kind === "TypeName"
      && w.path.length === 1 && a.path.length === 1
      && (ctx.constParams.has(w.path[0]!) || ctx.constParams.has(a.path[0]!))) {
      return w.path[0] === a.path[0];
    }
    return typeSame(w, a);
  }
  /**
   * 变异点：清空函数体（return true）则 fn 接口类型的模式不参与比较。
   * 模式是类型的一部分，必须完全一致。
   */
  function fnModesMatch(w: readonly ("mut" | "own" | null)[], a: readonly ("mut" | "own" | null)[]): boolean {
    const n = Math.min(w.length, a.length);
    for (let i = 0; i < n; i++) if ((w[i] ?? null) !== (a[i] ?? null)) return false;
    return true;
  }
  /** R4-B4（P-22 §4 第 10 项裁定）：递归位的「相同」判定——切片/定长数组元素、名义类型与枚举实例实参
      不变式（`[3]i32`↛`[3]i64`、`Vec<i32>`↛`Vec<i64>`）。两侧任一名字不可证为已知名时归能力域放行，
      与 compat 的「未知不比较」口径一致；元组元素与 `T?` 内层仍走 compat 拓宽。 */
  function typeSame(w0: TypeExpr | null, a0: TypeExpr | null): boolean {
    // R5-M5：规范化后再比较——`isize`/`usize` 与用户 `type` 别名在递归位展开为定义类型
    const w = normalize(w0);
    const a = normalize(a0);
    if (w === null || a === null) { skip("typeSame", "capability", `${w0 === null ? "want" : "act"}=null`); return true; }
    if (w.kind === "TypeConstArg" || a.kind === "TypeConstArg") {
      if (w.kind !== "TypeConstArg" || a.kind !== "TypeConstArg") return false;
      const wv = evalArrayLenExpr(w.expr);
      const av = evalArrayLenExpr(a.expr);
      if (wv !== null && av !== null) return wv === av;
      const wi = w.expr.kind === "IdentExpr" ? w.expr.name : null;
      const ai = a.expr.kind === "IdentExpr" ? a.expr.name : null;
      return wi !== null && wi === ai;
    }
    if (w.kind === "TypeName" && a.kind === "TypeName"
      && w.path.length === 1 && a.path.length === 1
      && (ctx.constParams.has(w.path[0]!) || ctx.constParams.has(a.path[0]!))) {
      // 常量形参名按身份比较（`A<M>` vs `A<K>` 不同形参名）
      return w.path[0] === a.path[0];
    }
    // 未实例化/未知名一侧（`Vec.new()` 的 `T` 占位名、`<opaque>` 等）按能力域放行——与「未知不比较」同口径；
    // 已声明类型形参仍走严格分支（`Vec<T>` ↛ `Vec<gc DomNode>`）
    if (unknownTypeName(w) || unknownTypeName(a)) { skip("typeSame/unbound", unkCat(w, a), `${showType(w)}~${showType(a)}`); return true; }
    if (w.kind === "TypeName" && a.kind === "TypeName") {
      const wn = nomName(w);
      const an = nomName(a);
      if (wn !== an) {
        if (provablyDistinct(wn, an)) return false;
        // 名字不同：两侧都确知→确证不同；任一未知→能力域放行
        const wKnown = ctx.typeParams.has(wn) || ctx.constParams.has(wn) || knownName(wn);
        const aKnown = ctx.typeParams.has(an) || ctx.constParams.has(an) || knownName(an);
        if (wKnown && aKnown) return false;
        skip("typeSame/name", unkCat(w, a), `${wn}~${an}`);
        return true;
      }
      // 同一个类型的不同写法（`io.IoError`、`std.io.IoError`、成员导入的 `IoError`）路径段数不同，段数不是类型的一部分：只比末段的泛型实参
      const wa = lastTypeArgs(w), aa = lastTypeArgs(a);
      if (aa.length === 0) return true; // 实参位未实例化（裸 `Vec` 头）——能力域放行
      if (wa.length !== aa.length) return false;
      for (let j = 0; j < wa.length; j++) if (!typeSame(wa[j]!, aa[j]!)) return false;
      return true;
    }
    if (w.kind !== a.kind) return false;
    switch (w.kind) {
      case "TypeSlice":
        return typeSame(w.elem, (a as Extract<TypeExpr, { kind: "TypeSlice" }>).elem);
      case "TypeArray": {
        const aa = a as Extract<TypeExpr, { kind: "TypeArray" }>;
        if (w.len !== "" && aa.len !== "") {
          const wl = lenValOf(w), al = lenValOf(aa);
          if (wl !== null && al !== null) { if (wl !== al) return false; }
          else if (w.len !== aa.len) return false;
        }
        return typeSame(w.elem, aa.elem);
      }
      case "TypeNullable":
        return typeSame(w.inner, (a as Extract<TypeExpr, { kind: "TypeNullable" }>).inner);
      case "TypeTuple": {
        const aa = a as Extract<TypeExpr, { kind: "TypeTuple" }>;
        return w.items.length === aa.items.length && w.items.every((x, i) => typeSame(x, aa.items[i] ?? null));
      }
      case "TypeRef": {
        const aa = a as Extract<TypeExpr, { kind: "TypeRef" }>;
        return w.ctor === aa.ctor && typeSame(w.inner, aa.inner);
      }
      case "TypeFn": {
        const aa = a as Extract<TypeExpr, { kind: "TypeFn" }>;
        const retSame = typeSame(w.ret.type, aa.ret.type) && errorSpecSame(w.ret.error, aa.ret.error);
        return w.params.length === aa.params.length && retSame && fnModesMatch(w.paramModes, aa.paramModes) &&
          w.params.every((p, i) => typeSame(p, aa.params[i]!));
      }
      case "TypeResult": {
        const aa = a as Extract<TypeExpr, { kind: "TypeResult" }>;
        return typeSame(w.ok, aa.ok) && errorSpecSame(w.error, aa.error);
      }
      case "TypeDyn": {
        const aa = a as Extract<TypeExpr, { kind: "TypeDyn" }>;
        return dynTraitSame(w, aa);
      }
      case "TypeBrand":
        return w.name === (a as Extract<TypeExpr, { kind: "TypeBrand" }>).name;
      default:
        return true;
    }
  }
  /**
   * 两个 dyn 类型指向同一个 trait（按身份名 `nomName`，不按裸名）且泛型实参逐个相同（台账 D182）。`mode`（mut / 只读）不在此判。
   * dyn 值之间兼容与 `typeSame` 的 `TypeDyn` 比较共用这一处。
   */
  function dynTraitSame(w: TypeDyn, a: TypeDyn): boolean {
    if (nomName(w.target) !== nomName(a.target)) return false;
    const wa = w.target.segArgs[w.target.segArgs.length - 1] ?? [];
    const aa = a.target.segArgs[a.target.segArgs.length - 1] ?? [];
    return wa.length === aa.length && wa.every((x, i) => typeSame(x, aa[i]!));
  }
  /** ErrorSpec 相同：ErrorAny≡ErrorAny；单一/联合按成员名集合比较（联合无序） */
  function errorSpecSame(w: ErrorSpec | null, a: ErrorSpec | null): boolean {
    if (w === null || a === null) return w === a;
    if (w.kind !== a.kind) return false;
    if (w.kind === "ErrorAny") return true;
    const wn = (e: ErrorSpec): readonly string[] =>
      e.kind === "ErrorSingle" ? [nomName(e.target)]
      : e.kind === "ErrorUnion" ? e.targets.map((b) => nomName(b)) : [];
    const wl = wn(w), al = wn(a);
    return wl.length === al.length && [...wl].sort().join(",") === [...al].sort().join(",");
  }
  /** 返回类型是否可空（别名展开后是 `T?`；未写返回类型 = `void`，不可空） */
  const nullableRetOf = (t: TypeExpr | null): "yes" | "no" => {
    const x = t === null ? null : expandTypeAlias(t) ?? t;
    return x?.kind === "TypeNullable" ? "yes" : "no";
  };
  /** 错误规格的成员名（`"any"` = `! AnyError`） */
  const errorNamesOf = (e: ErrorSpec): readonly string[] | "any" =>
    e.kind === "ErrorAny" ? "any" : e.kind === "ErrorSingle" ? [nomName(e.target)] : e.targets.map((b) => nomName(b));
  /**
   * 错误通道相容的唯一判定（core/04 §4，决策 `R5a`，台账 D64 ② / D91）：源错误（名字集合；`"any"` = 擦除的 `AnyError`）
   * 进入目标错误规格 `dst`，返回不被接受的源错误名（空 = 相容）。`raise`、`expr?`（`checkErrorChannel`）和 `T ! E` 值的转发
   * （`return g()`、块尾值、控制流壳各臂、箭头闭包体——经 `compatCo` 的 `T ! E → T ! E'`）都走这一处。
   */
  function errorChannelRejects(dst: ErrorSpec, src: readonly string[] | "any"): readonly string[] {
    const names = errorNamesOf(dst);
    if (names === "any" || names.includes("AnyError")) return [];
    return src === "any" ? ["AnyError"] : src.filter((n) => !names.includes(n));
  }
  /**
   * 错误通道相容（core/04 §4，决策 `R5a`）：`raise` 与作用于 `T ! E` 的 `expr?` 只能出现在声明了错误通道的函数 / 闭包里，
   * 源错误类型须与当前错误规格相容——单一错误须同型，联合错误须属于成员，`! AnyError` 接受任意错误类型，
   * 源是 `AnyError`（擦除值）则目标也须是 `AnyError`。规则只在这里定义；`raise` 与 `?` 两个入口共用。
   * 作用于 `T?` 的 `expr?` 不经过这里。
   */
  const checkErrorChannel = (what: string, src: readonly string[] | "any", span: SourceSpan): void => {
    if (ctx.retError === undefined || ctx.retError === null) {
      diag(E0345, `${what}只能出现在声明了错误通道 \`! E\` 的函数或闭包里，当前函数没有`, span);
      return;
    }
    const bad = errorChannelRejects(ctx.retError, src);
    if (bad.length === 0) return;
    const dst = errorNamesOf(ctx.retError);
    diag(E0345, `${what}的源错误类型 \`${bad.map(displayName).join(" | ")}\` 与当前函数的错误规格 \`${dst === "any" ? "AnyError" : dst.map(displayName).join(" | ")}\` 不相容（单一错误须同型，联合错误须属于成员；只有 \`! AnyError\` 接受任意错误类型）`, span);
  };
  /** `raise` 值的源错误类型名；推不出或不是错误类型（另有诊断）返回 null */
  const raiseSourceNames = (t: TypeExpr | null): readonly string[] | "any" | null => {
    const x = t === null ? null : expandTypeAlias(t) ?? t;
    if (x === null || x.kind !== "TypeName") return null;
    const n = nomName(x);
    return n === "AnyError" ? "any" : idx.enums.get(n)?.kind === "ErrorDecl" ? [n] : null;
  };
  function isScalarLike(t: TypeExpr): boolean {
    return t.kind === "TypeName" && (SCALARS.has(nomName(t)) || STR_NAMES.has(nomName(t)));
  }
  /** P-27 NS-7：元素可空且显示以后缀 `?` 结尾时加一层分组括号（`[](i64?)`），前缀形元素不加（`[]heap? Node`、`[][]? u8`），与 ast_printer 的 printElem 对偶 */
  function showElem(e: TypeExpr): string {
    const s = showType(e);
    return e.kind === "TypeNullable" && s.endsWith("?") ? `(${s})` : s;
  }
  function showType(t: TypeExpr | null): string {
    if (t === null) return "?";
    switch (t.kind) {
      case "TypeName": {
        // m1：诊断显示实例实参（`O<i64>` 而非 `O`）——常量实参按其标识符名显示，不可求值表达式显示原文本
        const args = t.segArgs[t.segArgs.length - 1] ?? [];
        if (args.length === 0) return displayName(nomName(t));
        const showArg = (a: TypeExpr): string => {
          if (a.kind === "TypeConstArg") {
            const v = evalArrayLenExpr(a.expr);
            if (v !== null) return v.toString();
            return a.expr.kind === "IdentExpr" ? a.expr.name : "…";
          }
          return showType(a);
        };
        return `${displayName(nomName(t))}<${args.map(showArg).join(", ")}>`;
      }
      case "TypeNullable": {
        // P-27 NS-7 / 附录 C #3、#4：可空按结合规则显示——`?` 紧跟构造器：`heap? P`、`[]? T`、`[N]? T`；函数类型与双重可空整体加括号
        const x = t.inner;
        if (x.kind === "TypeRef") return `${x.ctor}? ${showType(x.inner)}`;
        if (x.kind === "TypeSlice") return `[]? ${showElem(x.elem)}`;
        if (x.kind === "TypeArray") return `[${x.len === "" ? "_" : x.len}]? ${showElem(x.elem)}`;
        if (x.kind === "TypeFn" || x.kind === "TypeNullable") return `(${showType(x)})?`;
        return `${showType(x)}?`;
      }
      case "TypeResult": {
        const en = errorNamesOf(t.error);
        return `${showType(t.ok)} ! ${en === "any" ? "AnyError" : en.length === 1 ? displayName(en[0]!) : `(${en.map(displayName).join(" | ")})`}`;
      }
      case "TypeSlice": return `[]${showElem(t.elem)}`;
      case "TypeArray": return `[${t.len === "" ? "_" : t.len}]${showElem(t.elem)}`;
      case "TypeRef": return `${t.ctor} ${showType(t.inner)}`;
      case "TypeTuple": return `(${t.items.map(showType).join(", ")})`;
      case "TypeFn": return `fn(${t.params.map(showType).join(", ")}) -> ${showType(t.ret.type)}`;
      default: return typeHeadName(t);
    }
  }
  /** 值表达式的字面量族；null 表示不是字面量。 */
  function literalFamily(e: Expr): "int" | "float" | "string" | "char" | "bool" | "null" | null {
    if (e.kind === "OwnExpr") return literalFamily(e.inner);
    if (e.kind === "NullExpr") return "null";
    if (e.kind === "LiteralExpr") return e.litKind;
    if (e.kind === "UnaryExpr" && e.op === "-") {
      const f = literalFamily(e.operand);
      return f === "int" || f === "float" ? f : null;
    }
    return null;
  }
  /** 字面量兼容判定（布尔视图）：`literalCompatCo` 不为 null 即兼容。 */
  function literalCompat(want0: TypeExpr, fam: NonNullable<ReturnType<typeof literalFamily>>): boolean {
    return literalCompatCo(want0, fam) !== null;
  }
  /**
   * S5b1-7（台账 T6）：字面量位的兼容判定与转换链是同一个判定——不兼容返回 `null`，
   * 兼容返回转换链（`null → T?`、`"s" → str`、字面量 → `dyn` …）。
   */
  /**
   * 字面量位置上“不比较”的名字：不透明的外部成员、已报错的禁用头、类型集约束的形参（候选集下字面量是否合法规范未写，维持现状）、
   * 以及当前函数看不到的别处的类型形参（调用点上未代换的被调函数的形参）。**当前函数自己的类型形参（含 trait 默认方法里的 `Self`）
   * 是刚性的，字面量不是它的值**——放行等于接受 `fn id<T>(x: T) -> T { return true }`（台账 D83）
   */
  /**
   * 数值字面量的范围 / 精度检查（E0313）。台账 D86（next/01 §2.4、core/01 §1.1，用户 2026-11-16 裁定 ①）：类型集约束形参上的字面量
   * 对每个候选逐个按普通规则判，有一个不成立就报该候选下本来的码并点名候选；单一类型走同一段，via 为空。
   * **独立成函数而不是写在 `checkRulesAt` 的 case 里：** `checkRulesAt` 沿左深二元树递归，帧上的局部变量每多一个，
   * 500 项加法（E38 `add500`）就离栈溢出近一步——在 case 里直接写这段循环曾让它溢出。
   */
  function litRangeCheck(e: Extract<Expr, { kind: "LiteralExpr" }>, expected: TypeExpr): void {
    const sn0 = scalarOf(expected);
    if (sn0 === null) return;
    for (const [sn, via] of litTargets(sn0)) {
      if (e.litKind === "float") {
        if (!FLOATS.has(sn) && !ctx.typeParams.has(sn)) diag(E0313, `浮点字面量 \`${e.value}\` 不能定型为 \`${sn}\`${via}`, e.span);
        continue;
      }
      const v = intLitValue(e.value);
      if (v === null) continue;
      if (sn in INT_RANGES) {
        const [lo, hi] = INT_RANGES[sn];
        if (v < lo || v > hi) diag(E0313, `整数字面量 \`${e.value}\` 超出 \`${sn}\` 范围${via}`, e.span);
      } else if (FLOATS.has(sn) && !exactInFloat(v, sn)) {
        diag(E0313, `整数字面量 \`${e.value}\` 不能被 \`${sn}\` 精确表示${via}`, e.span);
      }
    }
  }
  /** 负整数字面量 `-N` 的同一检查（`span` 取整个一元表达式） */
  function negLitRangeCheck(e: Expr, digits: string, expected: TypeExpr): void {
    const sn0 = scalarOf(expected);
    const v0 = intLitValue(digits);
    if (sn0 === null || v0 === null) return;
    const v = -v0;
    for (const [sn, via] of litTargets(sn0)) {
      if (sn in INT_RANGES) {
        const [lo, hi] = INT_RANGES[sn];
        if (v < lo || v > hi) diag(E0313, `整数字面量 \`-${digits}\` 超出 \`${sn}\` 范围${via}`, e.span);
      } else if (FLOATS.has(sn) && !exactInFloat(v, sn)) {
        diag(E0313, `整数字面量 \`-${digits}\` 不能被 \`${sn}\` 精确表示${via}`, e.span);
      }
    }
  }
  /** D86：字面量的定型目标——类型集约束形参 `T` 展开成各候选（附“候选”点名后缀），其余原样一个（后缀为空） */
  function litTargets(sn: string): readonly (readonly [string, string])[] {
    const cs = ctx.typeParams.has(sn) ? candHeadsOpt(ctx.typeParamSets.get(sn)) : undefined;
    if (cs === undefined || cs.size === 0) return [[sn, ""]];
    return [...cs].map((c) => [c, `（类型集约束 \`${sn}\` 的候选 \`${c}\`）`] as const);
  }
  /** D137 ②：类型集约束形参上字面量被拒时，第一个不接受它的候选（与 `literalCompatCo` 对候选逐个判是同一份判定）；不是类型集形参时 null */
  function badLitCandidate(want: TypeExpr, fam: NonNullable<ReturnType<typeof literalFamily>>): string | null {
    if (want.kind !== "TypeName" || !ctx.typeParams.has(nomName(want))) return null;
    // 台账 D189：逐候选按完整类型判（用户名义候选对字面量恒不兼容，结论不受实参影响）；点名用头名
    const cs = ctx.typeParamSets.get(nomName(want));
    for (const c of cs === undefined ? [] : candTypes(cs)) {
      if (literalCompatCo(c, fam) === null) return typeHeadName(c);
    }
    return null;
  }
  function litOpenName(n: string): boolean {
    if (n === "<opaque>" || FORBIDDEN_HEADS.has(n)) return true;
    if (ctx.typeParams.has(n)) return ctx.typeParamSets.has(n);
    return n === "Self" || anyTypeParamNames.has(n);
  }
  function literalCompatCo(want0: TypeExpr, fam: NonNullable<ReturnType<typeof literalFamily>>): readonly Coercion[] | null {
    const OK: readonly Coercion[] = [];
    const yes = (b: boolean): readonly Coercion[] | null => (b ? OK : null);
    const lift = (cs: readonly Coercion[] | null, c: Coercion): readonly Coercion[] | null =>
      cs === null ? null : [...cs, c];
    const want = expandTypeAlias(want0);
    if (want === null) return OK;
    if (want.kind === "TypeResult") return lift(literalCompatCo(want.ok, fam), { kind: "ResultLift", to: want });
    if (fam === "null") {
      // null 只进可空位（`T?`、`heap? T` 都是 TypeNullable）；类型形参与未知名字不比较
      if (want.kind === "TypeNullable") return [{ kind: "NullLift", to: want }];
      // vnext 引用（arena / gc …）的可空规则归各卷，S2 放开门禁时再比较；此处 E0109 已拦
      // 弱柄内建 null（C15）；主柄只有 `handle(own)? T` 可空，guard 没有空位（P-20 裁定 6）
      if (want.kind === "TypeRef") {
        if (want.ctor === "handle") return yes(!want.params.includes("own"));
        return yes(want.ctor !== "heap" && want.ctor !== "borrow");
      }
      if (want.kind !== "TypeName") return null;
      const n0 = nomName(want);
      if (n0 === "Self" && ctx.selfImpl != null) return literalCompatCo(ctx.selfImpl, fam);
      return yes(!knownName(n0) && litOpenName(n0));
    }
    if (want.kind === "TypeNullable") return lift(literalCompatCo(want.inner, fam), { kind: "NullLift", to: want });
    if (want.kind === "TypeSlice" || want.kind === "TypeArray" || want.kind === "TypeTuple" || want.kind === "TypeRef") {
      return yes(fam === "string" && want.kind === "TypeSlice");
    }
    if (want.kind === "TypeFn") return null;
    if (want.kind === "TypeDyn") {
      // 字面量擦除到 dyn：其可定型的标量须实现该 Trait（core/01 §1.4 第 3 条）；eraseTy 取首个满足的候选
      const cands: readonly string[] =
        fam === "bool" ? ["bool"] : fam === "char" ? ["char"] : fam === "string" ? ["str", "String", "literal"]
        : fam === "float" ? [...FLOATS] : [...Object.keys(INT_RANGES), ...FLOATS];
      const trait = nomName(want.target);
      const picked = cands.find((c) =>
        satisfiesTrait({ kind: "TypeName", path: [c], segArgs: [[]], span: want.span } as TypeExpr, trait, ctx.typeParams));
      if (picked === undefined) return null;
      return [{ kind: "ToDyn", trait: want.target, mut: want.mode === "mut", eraseTy: { kind: "TypeName", path: [picked], segArgs: [[]], span: want.span } as TypeExpr, to: want }];
    }
    if (want.kind !== "TypeName") return OK;
    const n = nomName(want);
    // D86：类型集约束形参——字面量须与每个候选都兼容（逐个调用本函数，同一份判定）
    if (ctx.typeParams.has(n) && (ctx.typeParamSets.get(n)?.size ?? 0) > 0) {
      // 台账 D189：同上，逐候选按完整类型判
      for (const c of candTypes(ctx.typeParamSets.get(n)!)) {
        if (literalCompatCo(c, fam) === null) return null;
      }
      return OK;
    }
    if (!knownName(n)) {
      // 不在索引里的名字（索引已含包内外部声明，别名已展开）：除类型形参外都是名义类型，字面量确知不兼容
      if (n === "Self" && ctx.selfImpl != null) return literalCompatCo(ctx.selfImpl, fam);
      return yes(litOpenName(n));
    }
    const isInt = n in INT_RANGES;
    const isFloat = FLOATS.has(n);
    switch (fam) {
      case "int": return yes(isInt || isFloat);
      case "float": return OK; // 浮点进整数归 E0313
      case "bool": return yes(n === "bool");
      case "char": return yes(n === "char");
      case "string": return STR_NAMES.has(n) ? (n === "str" || n === "String" ? [{ kind: "LitWiden", to: want }] : OK) : null;
    }
  }
  /** S2.1b-3：发散定型判定——`never` 在合流处被吸收（synth IfExpr/MatchExpr、compat） */
  const isNeverTy = (t: TypeExpr | null | undefined): boolean =>
    t !== null && t !== undefined && scalarOf(t) === "never";
  /**
   * S2.1b-3：定型不出时的责任归属三态判定。
   * - "external"：依赖本编译单元不可见的成员/宿主（导入模块、外部类型、外部 trait 约束）——
   *   surface/02 §7 第 7 条，不在本单元证明义务内。
   * - "reported"：命中已登记的诊断域（值位未知名=E0347、可见宿主未知成员=E0339）——由对应管线报告。
   * - null：本地可证但检查器能力缺口 → assertCompat 报 E0348。
   */
  // S2.2-1（2026-11-12）：`handle` / `borrow` 放开，类型有完整判定，不再是门禁内构造器
  const DEFERRED_CTORS = new Set(["gc", "raw", "arena", "shared"]);
  const importedNames = new Set<string>();
  /** 导入路径里出现的全部段名（surface/02 §7 第 7 条：外部模块的限定路径首段） */
  const importPathSegs = new Set<string>();
  /** `import c "…" as m` 的别名（外部不透明按来源计数，S5e） */
  const importCAliases = new Set<string>();
  /**
   * S5e：外部不透明节点的来源——根名是 `import c` 别名（`import_c`），否则是导入的包成员（`package`：根名是导入名，或根是
   * 局部值而它的类型来自导入的外部类型）。类型 / 构造位置的未声明裸名一律 E0347（台账 D29，resolver 报），不再有"未声明"来源
   */
  const extSourceOf = (e: Expr): ExtSource => {
    let cur: Expr = e;
    for (;;) {
      if (cur.kind === "CallExpr") cur = cur.callee;
      else if (cur.kind === "FieldExpr" || cur.kind === "OptChainExpr") cur = cur.target;
      else if (cur.kind === "IndexExpr") cur = cur.target;
      else break;
    }
    if (cur.kind === "IdentExpr" && importCAliases.has(cur.name)) return "import_c";
    return "package";
  };
  for (const f of [file, ...blueprints]) {
    for (const d of f.items) {
      if (d.kind === "ImportDecl") {
        // `import a.b` 的可用名是路径末段 `b`；`import a.b.{X,Y}` 还可直接用 X/Y
        if (d.path.length > 0) importedNames.add(d.path[d.path.length - 1]);
        for (const n of d.names ?? []) importedNames.add(n);
        for (const seg of d.path) importPathSegs.add(seg); // 导入路径的每一段都可作限定路径的首段（`import std.io` 之后 `std.io.println`）
      }
      // S2.1b-3 复验 M3：`import c "lib.so" as m` 的别名也是外部声明的名字
      if (d.kind === "ImportCDecl") {
        importedNames.add(d.alias);
        importCAliases.add(d.alias);
      }
    }
  }
  // ---- 模块限定路径（D48）：解析在 resolver（`resolve/module_paths.ts` 的 `ModulePaths`，唯一入口），这里只消费 `declRefs` ----
  /** 点分链上有节点已被解析到已装载模块里的声明（蓝图可用）。这类路径上的“推不出”不是外部成员（蓝图可用），按 E0348 收口，不留放行出口 */
  const onResolvedModule = (e: Expr): boolean => {
    let cur: Expr = e;
    for (;;) {
      if (declRefs.has(cur)) return true;
      if (cur.kind === "FieldExpr" || cur.kind === "OptChainExpr") cur = cur.target;
      else if (cur.kind === "CallExpr") cur = cur.callee;
      else return false;
    }
  };
  /** 模块限定路径指向的自由函数声明（成员那一节点上、之后没有段；成员须 pub，resolver 已按可见成员解析） */
  const modFnOf = (c: Expr & { kind: "FieldExpr" }): FnDecl | null => {
    const r = declRefs.get(c);
    return r !== undefined && r.rest.length === 0 && r.member.kind === "fn" && r.member.decl?.kind === "FnDecl" ? r.member.decl : null;
  };
  /**
   * 点分链首段是类型时的宿主唯一名：`IoError.BrokenPipe`、`Box.make()` 的首段是写过身份的 `IdentExpr`；`io.IoError.BrokenPipe`、
   * `std.io.IoError.new()` 的首段是 resolver 解析到类型的模块限定链（`declRefs`，成员那一节点、其后没有段）。
   * 两种写法指向同一个声明时给出同一个名字（此前把后一种改写成裸名 `IoError.X` 再判，是把本地同名类型与外部类型混为一谈的直接来源）。
   * 不是名字也不是类型成员的首段（调用结果、字面量……）返回 null
   */
  function hostNameOf(t: Expr): string | null {
    if (t.kind === "IdentExpr") return identName(t);
    if (t.kind === "FieldExpr") {
      const r = declRefs.get(t);
      if (r !== undefined && r.member.kind === "type" && r.rest.length === 0) return unameOfKey(declKeyOfDecl(r.member.modKey, r.member.name));
    }
    return null;
  }
  const memberVisible = (host: string, name: string): boolean =>
    idx.methods.has(`${host}.${name}`) || idx.variants.has(`${host}.${name}`) ||
    BUILTIN_METHODS.has(`${host}.${name}`) || BUILTIN_FUNCS.has(`${host}.${name}`) ||
    (idx.structs.get(host)?.members.some((m) => m.kind === "FieldDecl" && m.name === name) ?? false);
  const hostVisible = (h: string): boolean =>
    ctx.typeParams.has(h) || BUILTIN_HOSTS.has(h) || idx.structs.has(h) || idx.enums.has(h) ||
    idx.traits.has(h) || idx.typeAliases.has(h) || idx.typeSets.has(h);
  /** 最近一次 probeRef 判为门禁内的原因归属（S2.1b-4 第 6 步：跳过点写明由哪一片放开） */
  let lastGatedOwner = "S2.3–S4.1";
  const gatedBy = (owner: string): "gated" => { lastGatedOwner = owner; return "gated"; };
  /** 类型里第一个延迟域构造器 / 属主名的归属切片；没有则 null（`containsDeferredTy` 就是它非 null——一个遍历，不另写一份） */
  const deferredOwnerIn = (t: TypeExpr | null | undefined, d = 0): string | null => {
    if (t === null || t === undefined || d > 8) return null;
    if (t.kind === "TypeRef") return DEFERRED_CTORS.has(t.ctor) ? GATED_CTOR_OWNER[t.ctor] ?? "S2.3–S4.1" : deferredOwnerIn(t.inner, d + 1);
    if (t.kind === "TypeName") {
      if (DEFERRED_HOSTS.has(nomName(t))) return gatedOwnerOfHost(nomName(t));
      for (const seg of t.segArgs) for (const a of seg) { const o = deferredOwnerIn(a, d + 1); if (o !== null) return o; }
      return null;
    }
    if (t.kind === "TypeSlice" || t.kind === "TypeArray") return deferredOwnerIn(t.elem, d + 1);
    if (t.kind === "TypeNullable") return deferredOwnerIn(t.inner, d + 1);
    if (t.kind === "TypeResult") return deferredOwnerIn(t.ok, d + 1);
    if (t.kind === "TypeTuple") { for (const a of t.items) { const o = deferredOwnerIn(a, d + 1); if (o !== null) return o; } return null; }
    if (t.kind === "TypeDyn") return deferredOwnerIn(t.target, d + 1);
    return null;
  };
  const containsDeferredTy = (t: TypeExpr | null | undefined): boolean => deferredOwnerIn(t) !== null;
  const probeRef = (e: Expr, env: ReadonlyMap<string, TypeExpr>, depth = 0): "external" | "reported" | "gated" | null => {
    if (depth > 24) return null;
    const nameResolvable = (x: Expr & { kind: "IdentExpr" }): boolean => {
      const n = identName(x); // 声明表按唯一名登记；局部绑定与常量形参按源码名
      return env.has(x.name) || ctx.constParams.has(x.name) || idx.constDecls.has(n) || idx.statics.has(n) || idx.fns.has(n) ||
        idx.structs.has(n) || idx.enums.has(n) || idx.traits.has(n) || idx.typeAliases.has(n) || idx.typeSets.has(n);
    };
    let verdict: "external" | "reported" | "gated" | null = null;
    const walk = (x: Expr, d: number): void => {
      if (verdict !== null || d > 24) return;
      switch (x.kind) {
        case "LiteralExpr":
          return;
        case "IdentExpr":
          // 延迟域宿主（BumpArena/ThreadLocal/锁族……）：resolver 放行但特性未放开 → gated
          if (DEFERRED_HOSTS.has(x.name)) { verdict = gatedBy(gatedOwnerOfHost(x.name)); return; }
          // 值位未知名：已导入→external（导入表声明了它）；否则 E0347 域
          if (!nameResolvable(x)) { verdict = importedNames.has(x.name) || importPathSegs.has(x.name) ? "external" : "reported"; return; }
          // 绑定类型落在延迟域（`s: arena str`、`node: arena Node`、`static c: FiberLocal<i64>`）→ gated（S2.1b-3 复验；二次复验补 static 声明类型）
          { const bt = env.get(x.name) ?? idx.statics.get(x.name)?.type; if (bt !== undefined && bt !== null && containsDeferredTy(bt)) verdict = gatedBy(deferredOwnerIn(bt) ?? "S2.3–S4.1"); }
          return;
        case "FieldExpr": {
          if (x.target.kind === "IdentExpr") {
            if (DEFERRED_HOSTS.has(x.target.name)) { verdict = gatedBy(gatedOwnerOfHost(x.target.name)); return; }
            if (!nameResolvable(x.target)) { verdict = importedNames.has(x.target.name) || importPathSegs.has(x.target.name) ? "external" : "reported"; return; }
          }
          // 延迟存储域（gc/raw/arena/handle/borrow/shared）宿主 → gated（特性未放开，E0109 域）
          const tt = synth(x.target, env);
          if (tt?.kind === "TypeRef" && DEFERRED_CTORS.has(tt.ctor)) { verdict = gatedBy(GATED_CTOR_OWNER[tt.ctor] ?? "S2.3–S4.1"); return; }
          const bt = tt?.kind === "TypeRef" ? tt.inner : tt?.kind === "TypeDyn" ? tt.target : tt;
          if (bt?.kind === "TypeName") {
            const h = nomName(bt);
            if (DEFERRED_HOSTS.has(h)) { verdict = gatedBy(gatedOwnerOfHost(h)); return; }
            if (ctx.typeParams.has(h)) {
              const cands = candHeadsOpt(ctx.typeParamSets.get(h));
              if (cands === undefined || cands.size === 0) verdict = "external";
              else for (const cname of cands) {
                if (!hostVisible(cname)) { verdict = "external"; break; }
                if (!memberVisible(cname, x.name)) { verdict = "reported"; break; }
              }
            } else if (!hostVisible(h)) {
              // 失败关闭（设计 §5.1 第 5 条）：名字解析已把类型指到一个声明（键含 `:`）却查不到它，不是外部成员——外部成员只有蓝图不可用的
              // 模块上的类型（`?` 键）和没有身份的名字；宿主解析不出又不是外部的，落到末尾的 E0348，不放行
              verdict = isExternalType(bt) ? "external" : null;
            } else if (!memberVisible(h, x.name) && idx.variants.get(`${h}.${x.name}`) === undefined) {
              verdict = "reported";
            } else {
              // 成员本身可见但其声明类型是延迟域（如 `root: arena AstNode` 字段、`Vec<gc T>`）→ gated
              const fd = idx.structs.get(h)?.members.find((m) => m.kind === "FieldDecl" && m.name === x.name);
              if (fd !== undefined && fd.kind === "FieldDecl" && containsDeferredTy(fd.type)) verdict = gatedBy(deferredOwnerIn(fd.type) ?? "S2.3–S4.1");
            }
          } else if (bt !== null && bt !== undefined && tt?.kind === "TypeDyn") {
            verdict = null; // dyn 目标非 TypeName 的怪形态——保守不归类
          }
          walk(x.target, d + 1);
          return;
        }
        case "ClosureExpr": {
          // D105：捕获的初始化器在外层环境里判；闭包体里的名字按闭包体的环境（捕获名、形参遮蔽外层同名局部）判，不用外层 env
          for (const c of x.captures) if (c.init !== null && c.init !== undefined) walk(c.init, d + 1);
          const inner = x.body.kind === "Block" ? x.body.tail : x.body;
          if (inner !== null && inner !== undefined) {
            const r = probeRef(inner, closureBodyEnv(x, env), d + 1);
            if (r !== null) verdict = r;
          }
          return;
        }
        case "CallExpr": case "IndexExpr": case "OptChainExpr": {
          const callee = x.kind === "IndexExpr" || x.kind === "OptChainExpr" ? x.target : x.callee;
          if (callee.kind === "IdentExpr" && !env.has(callee.name) && !idx.fns.has(identName(callee)) &&
              !ctx.constParams.has(callee.name) && !idx.constDecls.has(identName(callee))) {
            verdict = importedNames.has(callee.name) || importPathSegs.has(callee.name) ? "external" : "reported";
          }
          const kids: readonly Expr[] =
            x.kind === "CallExpr" ? [x.callee, ...x.args.map((a) => a.value)]
            : x.kind === "IndexExpr" ? [x.target, x.index]
            : [x.target];
          for (const k of kids) walk(k, d + 1);
          return;
        }
        default: {
          for (const [key, v] of Object.entries(x)) {
            if (NON_CHILD_KEYS.has(key)) continue;
            if (v === null || v === undefined) continue;
            if (Array.isArray(v)) { for (const it of v) if (it !== null && typeof it === "object" && "kind" in (it as object)) walk(it as Expr, d + 1); }
            else if (typeof v === "object" && "kind" in (v as object) && (v as { kind: string }).kind.endsWith("Expr")) walk(v as Expr, d + 1);
            else if (typeof v === "object" && "tail" in (v as object)) { const t = (v as { tail?: Expr | null }).tail; if (t) walk(t, d + 1); }
          }
          return;
        }
      }
    };
    walk(e, depth);
    return verdict;
  };

  /** S2.1b-3 复验 B1：整棵表达式全是字面量叶子（无 ident/field/call 等引用） */
  const literalOnly = (x: Expr, d = 0): boolean => {
    if (d > 24) return false;
    switch (x.kind) {
      case "LiteralExpr": case "NullExpr": return true;
      case "UnaryExpr": return literalOnly(x.operand, d + 1);
      case "BinaryExpr": return literalOnly(x.left, d + 1) && literalOnly(x.right, d + 1);
      case "TupleExpr": return x.items.every((i) => literalOnly(i, d + 1));
      case "ArrayLitExpr": return x.items.every((i) => literalOnly(i, d + 1));
      case "CastExpr": return literalOnly(x.target, d + 1);
      default: return false;
    }
  };
  /** S2.1b-3 复验：表达式值由字面量叶子决定（含全字面量臂的 if/match/复合式）——checkRules 可将其整体定向到期望类型 */
  const literalValued = (x: Expr, d = 0): boolean => {
    if (scalarLiteralOnly(x)) return true;
    if (d > 24) return false;
    switch (x.kind) {
      case "UnaryExpr": return literalValued(x.operand, d + 1);
      case "BinaryExpr": return literalValued(x.left, d + 1) && literalValued(x.right, d + 1);
      case "CastExpr": return literalValued(x.target, d + 1);
      default: {
        // S5b2：if / match 经通用壳拆解，各臂值都是字面量值才算；catch、`??` 的成功侧不是字面量
        const sh = shellOf(x);
        if (sh === null || sh.form === "catch" || sh.form === "coalesce") return false;
        return sh.arms.every((a) => { const v = armValue(a); return v !== null && literalValued(v, d + 1); });
      }
    }
  };
  /** 纯字面量表达式的自然型：标量取字面量叶子的自然型；数组/元组字面量保结构型（`[1,2]` → `[2]i64`，checkRules 负责元素宽度） */
  const literalNaturalType = (x: Expr, d = 0): TypeExpr | null => {
    if (d > 24) return null;
    if (x.kind === "LiteralExpr") return inferLiteralTargetType(x);
    if (x.kind === "UnaryExpr") {
      // 二次复验 R-B3：`!` 的自然型是 bool，不是操作数型（`true && true`/`!1` 不能按 i64 混进数值位）
      if (x.op === "!") return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: x.span } as TypeName;
      return literalNaturalType(x.operand, d + 1);
    }
    if (x.kind === "BinaryExpr" && (x.op === ".." || x.op === "..=")) {
      // 区间字面量的自然型是 Range，不是左端点（`val x: isize = 1..3` 须按 Range 判）
      return { kind: "TypeName", path: ["Range"], segArgs: [[]], span: x.span } as TypeName;
    }
    if (x.kind === "BinaryExpr" && (x.op === "==" || x.op === "!=" || x.op === "<" || x.op === "<=" || x.op === ">" || x.op === ">=" || x.op === "&&" || x.op === "||")) {
      // 二次复验 R-B3：比较/逻辑运算的自然型是 bool，不是左操作数型（`a[1 < 2]` 拒）
      return { kind: "TypeName", path: ["bool"], segArgs: [[]], span: x.span } as TypeName;
    }
    if (x.kind === "BinaryExpr") return literalNaturalType(x.left, d + 1) ?? literalNaturalType(x.right, d + 1);
    if (x.kind === "CastExpr") return expandTypeAlias(x.toType) ?? x.toType;
    if (x.kind === "ArrayLitExpr") {
      // 复验：数组字面量的自然型是数组，不是首个元素——`[1,2] & 3` 须按 `[2]i64` 判
      const el = x.items.length > 0 ? literalNaturalType(x.items[0], d + 1) : null;
      return el === null ? null : ({ kind: "TypeArray", len: String(x.items.length), elem: el, span: x.span } as TypeExpr);
    }
    if (x.kind === "TupleExpr") {
      const items = x.items.map((i) => literalNaturalType(i, d + 1));
      return items.some((t) => t === null) ? null : ({ kind: "TypeTuple", items: items as TypeExpr[], span: x.span } as TypeExpr);
    }
    return null;
  };
  /** 标量字面量态：与 literalOnly 同构但不含容器字面量——`[1,2]` 不能定向为 isize/u8 等标量位 */
  const scalarLiteralOnly = (x: Expr, d = 0): boolean => {
    if (d > 24) return false;
    switch (x.kind) {
      case "LiteralExpr": case "NullExpr": return true;
      case "UnaryExpr": return scalarLiteralOnly(x.operand, d + 1);
      case "BinaryExpr": return scalarLiteralOnly(x.left, d + 1) && scalarLiteralOnly(x.right, d + 1);
      case "CastExpr": return scalarLiteralOnly(x.target, d + 1);
      default: return false;
    }
  };
  const NUMERIC_WANTS: ReadonlySet<string> = new Set([...Object.keys(INT_RANGES), "f32", "f64"]);
  /** d.span 是否落在 span 内（同文件、起止均被包住） */
  const spanWithin = (inner: SourceSpan, outer: SourceSpan): boolean =>
    inner.file === outer.file &&
    (inner.startLine > outer.startLine || (inner.startLine === outer.startLine && inner.startCol >= outer.startCol)) &&
    (inner.endLine < outer.endLine || (inner.endLine === outer.endLine && inner.endCol <= outer.endCol));
  /** S2.1b-3 复验 B1/M3：`reported` 必须有对应的真实错误级诊断（本趟 out 或 resolver 先行诊断），且落点在本表达式内 */
  const errReportedAt = (span: SourceSpan): boolean =>
    [...out, ...priorDiags].some((d) => !d.code.startsWith("W") && spanWithin(d.span, span));

  /** 二次复验 R-M2：`gated` 归因须对应真实门禁命中。门禁诊断（feature_gate Pass）可能在接触点之后才发射、
   *  也可能在另一条诊断通道上——故对模块 AST 直接跑同一套规则取「门禁是否会命中」的事实，顺序无关。
   *  gated 接触先记账，模块检查结束时若门禁未命中（即程序会被接受），逐点补报 E0348 */
  // 门禁事实 = 产生式门禁（feature_gate）∪ 延迟域属主类型名门禁（type_wellformed 的 E0109 路）——两条通道任一命中即「程序已被拦下」
  const moduleGated =
    featureGate(file).length > 0 ||
    checkTypeWellformed(file).some((d) => d.code !== null && d.code.startsWith("E0109"));
  const gatedPending: { readonly span: SourceSpan; readonly where: string }[] = [];
  /** 被调名解析为类型名（类型名不在值命名空间，`u64(x)`/`Vec(x)` 不是合法调用形态）——类型构造写 `T { v }`，转换写 `.as<T>()` */
  const typeNameCallee = (name: string): boolean =>
    ctx.typeParams.has(name) ||
    BUILTIN_HOSTS.has(resolveNominalHost(name)) ||
    idx.structs.has(name) || idx.enums.has(name) || idx.traits.has(name) ||
    idx.typeSets.has(name) || idx.errors.has(name);
  /**
   * 外部不透明节点（surface/02 §7 第 7 条）的定型只有这一处写入：`ty` 加来源 `ext`（所有权检查据来源按保守规则处理）。
   * 有期望类型的位置写期望类型，没有就写 `<ext_opaque>`（台账 D13、D62）；三处调用：`reportUnprovable`（兼容判定推不出）、
   * `commitDiscardedTy`（值被丢弃的语句位）、`check` 的覆盖补写（实参等没有期望类型的值位）。
   */
  const extOpaqueTy = (e: Expr): TypeExpr => ({ kind: "TypeName", path: ["<ext_opaque>"], segArgs: [[]], span: e.span });
  const commitExtOpaque = (e: Expr, ty: TypeExpr): void => {
    const src = extSourceOf(e);
    effect(() => {
      const n = e as { ty?: TypeExpr; ext?: ExtSource };
      n.ty = ty;
      n.ext = src;
    });
  };
  /** act 推不出时的统一收口：三态归因各归其位，否则报 E0348（fail-closed） */
  const reportUnprovable = (want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>, where: string): void => {
    // ErrorExpr 是解析错误恢复占位：该位解析阶段已报（E0105/E0113 等），不级联能力缺口
    if (e.kind === "ErrorExpr") { skip("E0348", "reported", siteOf(e.span)); return; }
    // 蓝图可用的模块（路径已解析到声明）上推不出类型不是外部成员：外部成员只适用于蓝图不可用（surface/02 §7 第 7 条），
    // 这里按 core/01 §1.4 第 5 条报 E0348，不留放行出口（D48）
    const pr0 = probeRef(e, env);
    const pr = pr0 === "external" && onResolvedModule(e) ? null : pr0;
    if (pr === "external") {
      skip("E0345", "external", siteOf(e.span));
      // S5e（S5 设计 §3.3 候选 B，台账 D13）：外部不透明节点不留空——有期望类型按期望类型定型，没有取 `<ext_opaque>`；
      // 记来源，所有权检查据此按保守规则处理（含视图时来源为 Tok_ext，不进任何 Legal(ret)）
      commitExtOpaque(e, want !== null && want !== OPAQUE ? want : extOpaqueTy(e));
      return;
    }
    if (pr === "gated") { skip("E0345", "gated", `${siteOf(e.span)} [${lastGatedOwner}]`); effect(() => gatedPending.push({ span: e.span, where })); return; }
    if (pr === "reported" && errReportedAt(e.span)) { skip("E0345", "reported", siteOf(e.span)); return; }
    // R8：本表达式已发实体级诊断（E0339/E0515 等）→ 不再级联 E0348 能力缺口
    if (errReportedAt(e.span)) { skip("E0348", "reported", siteOf(e.span)); return; }
    // R9-M1：多候选关联函数调用点的 E0518 在结算时报（或被另一趟按期望类型消解），不级联 E0348
    if (assocAmbig.has(e)) { skip("E0348", "reported", siteOf(e.span)); return; }
    if (literalOnly(e)) {
      const w = okWant(want); // D106：目的地是 `T ! E` 时数值位按 `T` 判（`return 1 + 1` 进 `u8 ! E`）
      // 纯字面量 + 数值位：checkRules 是宽度/范围的权威，已报或合法，不重复判
      if (w !== null && w.kind === "TypeName" && NUMERIC_WANTS.has(nomName(w))) { skip("E0345", "reported", siteOf(e.span)); return; }
      // 纯字面量 + 非数值位：按自然型判（`1 + 1` → i64，进 str/bool 位即 E0345）；
      // 无自然型的字面量形态（`null`、未覆盖复合式）由 checkRules/literalCompat 在位置类型上判，不重复
      const nt = literalNaturalType(e);
      if (nt !== null && !compat(want, nt)) {
        diag(E0345, `${where}：\`${showType(nt)}\` 不能进入 \`${showType(want)}\` 位置`, e.span);
      }
      return;
    }
    // 二次复验 R-B1：可空宿主上的成员/下标/调用访问是可证类型错误（须先窄化）——E0345 而非能力缺口
    const hostTy =
      e.kind === "FieldExpr" || e.kind === "IndexExpr"
        ? synth(e.target, env)
        : e.kind === "CallExpr" && e.callee.kind === "FieldExpr"
          ? synth(e.callee.target, env)
          : null;
    if (expandTypeAlias(hostTy)?.kind === "TypeNullable") {
      // R3-m2：文案提示窄化形态——`guard p != null else` / `if p is some(v)` / `?.`
      diag(E0345, `${where}：可空值须先窄化才能访问成员或下标（写 \`guard p != null else { … }\`、\`if p is some(v)\` 或改用 \`?.\` 链）`, e.span);
      return;
    }
    // 二次复验：被调是类型名（`u64(x)`/`Vec(x)`）是已知类型错误而非能力缺口——类型不在值命名空间
    if (e.kind === "CallExpr" && e.callee.kind === "IdentExpr" && typeNameCallee(e.callee.name)) {
      diag(E0345, `${where}：\`${e.callee.name}\` 是类型名不是函数，类型构造写 \`${e.callee.name} { … }\`、标量转换写 \`.as<${e.callee.name}>()\``, e.span);
      return;
    }
    // 「reported」无对应真实错误级诊断（如可见宿主未知成员，E0339 尚未覆盖字段访问）→ 能力缺口
    // S5b3-3（台账 D17）：在 check 里时先挂起，等同一位置的规则检查跑完再定（规则可能报出 E0339 等实体级诊断）
    const msg = `${where}：值的类型在本位置推不出（检查器能力缺口）`;
    if (pendingUnprovable !== null) { const pl = pendingUnprovable; effect(() => pl.push({ msg, span: e.span })); return; }
    diag(E0348, msg, e.span);
  };
  /** S5b3-3：当前 check 挂起的能力缺口（E0348），规则检查之后结算；不在 check 里时为 null */
  let pendingUnprovable: { msg: string; span: SourceSpan }[] | null = null;
  /** 硬约束位置的兼容检查（core/01 §1.4 第 1 条）。 */
  /**
   * S5e（S5 设计 §4.1，单趟 check）：叶子上的兼容判定——控制流壳、`own`、元组 / 数组字面量的下推都在 checkNode 里，
   * 这里只判叶子：写 `coerce`、校验擦除（E0203、E0512、E0515）、按期望类型细化 `ty`。
   */
  /**
   * 叶子兼容判定结果的唯一落点（叶子与壳的成功侧共用）：不相容报 E0345；`heap T → T` 的隐式脱壳（`HeapUnbox`，台账 D97）报 E0216——
   * 实参三态、绑定初值、赋值右侧、return、字段 / 载荷 / 元素初值都经叶子，一处封死（core/02 §2.3 第 2 条）；转换链写回节点。
   * 返回 false 表示已报错（调用方不再写别的注解）
   */
  function noteCompat(cs: readonly Coercion[] | null, e: Expr, want: TypeExpr, act: TypeExpr, where: string): boolean {
    if (cs === null) {
      diag(E0345, `${where}：\`${showType(act)}\` 不能进入 \`${showType(want)}\` 位置`, e.span);
      // 内层不相容的隐式脱壳：类型错已报，同样打上 HeapUnbox 标记，让所有权检查器不再追加 E0211 / E0216（一个错一条诊断）
      const wn = normalize(want), an = normalize(act);
      if (wn !== null && an !== null && heapUnboxSite(wn, an)) effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [{ kind: "HeapUnbox", to: wn }]; });
      return false;
    }
    reportHeapUnbox(cs, e, want, act, where);
    if (cs.length > 0) effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = cs; });
    return true;
  }
  /** 转换链里有 `HeapUnbox` 就报 E0216（叶子 `noteCompat` 与下标位置的 isize 判定共用这一处文案与码） */
  function reportHeapUnbox(cs: readonly Coercion[], e: Expr, want: TypeExpr, act: TypeExpr, where: string): void {
    if (cs.some((c) => c.kind === "HeapUnbox")) {
      diag(E0216, `${where}：\`${showType(act)}\` 不能隐式脱壳进入 \`${showType(want)}\` 位置；存储跨越永远显式（写 *p / mut *p / own *p，或按堆签名传）${/运算符 `(==|!=|<|<=|>|>=)`/.test(where) ? "；比较内容写 *a == *b" : ""}`, e.span);
    }
  }
  /**
   * 算符操作数的存储判定（core/02 §2.3 第 2 条，台账 D101；原 `T8` 的 `noteHeapUnboxOperand` 在此退役）。
   * 算符定型按“`heap T` 透明到 `T`”取操作数类型（恢复定型，免得一个错级联成一串），但操作数仍是 `T` 位置：
   * 这里把“剥壳”与“判定”放在同一个函数里，内建与用户算符、一元与二元、左右操作数都从这一处过，没有不判就剥的路径。
   * `declared`：用户算符声明的形参类型——声明成 `heap T` 的形参收 `heap T` 实参（兼容判定自然放行）；内建算符与接收者位没有声明，
   * 按操作数自身的值类型判（`heap i64` 进 `i64` 位 → E0216）。返回剥壳后的类型，供算符定型继续用
   */
  function valueOperand(x: Expr, t0: TypeExpr | null, where: string, declared: TypeExpr | null = null): TypeExpr | null {
    if (t0 === null || t0.kind !== "TypeRef" || t0.ctor !== "heap") return t0;
    const want = declared ?? t0.inner;
    const wn = normalize(want), an = normalize(t0);
    if (wn !== null && an !== null) noteCompat(compatCo(wn, an), x, wn, an, where);
    return t0.inner;
  }
  /**
   * P-28：`*e` 的操作数分流（附录 C `Q3`、`Q4`；提案 §4.2）——整个检查器里“哪些类型能解引用”只在这一处判。
   * `heap T`、`borrow T`、`borrow(mut) T`（含 `heap fn`）→ 内层类型；其余（未窄化 `T?`、`handle` / `handle(own)`、`shared(mode)`、
   * 弱引用、`heap dyn P`、非指针类型）→ `E0345`，按操作数种类给定制修复提示（`report` 为假时只取类型，synth 用），返回 null。
   * 类型推不出（OPAQUE / null）不报：由调用处按“推不出”的通用路径处理。
   */
  function derefOf(t0: TypeExpr | null, span: SourceSpan, report: boolean): { inner: TypeExpr; ctor: "heap" | "borrow"; mut: boolean } | null {
    if (t0 === null) return null;
    const t = expandTypeAlias(t0) ?? t0;
    const bad = (msg: string): null => {
      if (report) diag(E0345, msg, span);
      return null;
    };
    if (t.kind === "TypeName" && nomName(t) === "<opaque>") return null;
    if (t.kind === "TypeRef") {
      const inner = expandTypeAlias(t.inner) ?? t.inner;
      if (t.ctor === "heap") {
        if (inner.kind === "TypeDyn") return bad(`擦除特征对象 \`${showType(t)}\` 无静态大小，不支持 \`*\`；传给 dyn P / mut dyn P 请直接写 p / mut p，替换对象请重绑 p = new heap …`);
        return { inner, ctor: "heap", mut: false };
      }
      if (t.ctor === "borrow") return { inner, ctor: "borrow", mut: t.params.includes("mut") };
      if (t.ctor === "handle") return bad(`句柄不直接指向内存槽，不能写 \`*h\`；请先取借用卫兵写 \`*(h.get()?)\` 或 \`*(h.get_mut()?)\``);
      if (t.ctor === "shared") return bad(`并发共享容器 \`${showType(t)}\` 不能直接解引用；请通过 s.lock(fn(x) { … }) 访问`);
      return bad(`\`${showType(t)}\` 不是可解引用的堆盒或借用卫兵，不能使用前缀 \`*\``);
    }
    if (t.kind === "TypeNullable") return bad(`可空类型 \`${showType(t)}\` 不能直接解引用；请先用 guard p != null else … 或 if p is some(q) 窄化后再写 *p`);
    return bad(`类型 \`${showType(t)}\` 不是可解引用的堆盒或借用卫兵，不能使用前缀 \`*\``);
  }
  /**
   * P-28 附录 C `R1`：被丢弃的 `*e`（表达式语句、没有期望类型的块尾——函数体尾部、语句位 if / match 各臂的块尾）报 W0305：
   * 自动分号常把上一行被换行截断的乘法变成独立的前缀解引用语句。取值位置（初值、实参、有期望类型的块尾）的 `*e` 不是丢弃型，调用处不调这里
   */
  function warnDiscardedDeref(x: Expr): void {
    if (x.kind === "UnaryExpr" && x.op === "*") {
      diag(W0305, "丢弃型 `*e` 没有任何效果：多半是上一行末尾的二元乘法 `*` 被换行截断，或漏写了 `= rhs`", x.span);
    }
  }
  /** 比较算符：存在性由 `judge` 的 `satisfiesTrait(…, Eq / Ord)` 判（台账 D144），用户名义类型无提供者时不是“缺失”（可自动合成 Eq） */
  const CMP_OPS: ReadonlySet<string> = new Set(["==", "!=", "<", "<=", ">", ">="]);

  /** 提供者的签名形态是否非法（与声明处 `validateOperatorMethod` 同一谓词；默认体按 trait 成员口径判） */
  function providerShapeBad(p: ImplProvider, op: string): boolean {
    const a = p.fn.attrs.find((x) => x.name === "operator");
    const attrSpan = a?.span ?? p.fn.span;
    if (p.viaDefault) return operatorShapeError(p.fn, op, attrSpan, null, "Self") !== null;
    const selfT = p.entity.forType;
    return operatorShapeError(p.fn, op, attrSpan, selfT, selfT.kind === "TypeName" ? nomName(selfT) : typeHeadName(selfT)) !== null;
  }

  /**
   * 用户算符调用的唯一入口（用户算符调用统一判定设计卡 §3.3）：规范化接收者（剥一层 heap、展开别名，`!=` 映射为 `==`）之后，
   * 给出分类——`user`（提供者命中，签名经 memberCallSig 代入、校验 impl 约束）、`declBad`（命中的提供者签名形态非法，声明处已报 E0112）、
   * `missing`（失败关闭：站点报 E0339，synth 给 null）、`tpOk`（类型形参的候选集全部支持）、`builtin`（交内建规则）、`opaque`（不判）。
   * 本函数自身不报诊断；唯一的诊断是 memberCallSig 的 E0515，`opts.probe` 时也关掉（附录 C `C-m1`，候选判定只判不报）。
   */
  function opCallOf(recv0: TypeExpr | null, op: string, arity: 1 | 2 | 3, span: SourceSpan, opts?: { probe?: boolean }): OpResolution {
    if (recv0 === null) return { k: "opaque" };
    const r1 = recv0.kind === "TypeRef" && recv0.ctor === "heap" ? recv0.inner : recv0;
    const recv = expandTypeAlias(r1) ?? r1;
    const lop = op === "!=" ? "==" : op;
    if (recv.kind !== "TypeName" || !ALLOWED_OPERATORS.has(lop)) return { k: "builtin", recv };
    const sel = pickProvider(idx, { kind: "op", op: lop, arity }, recv);
    if (sel !== null) {
      if (providerShapeBad(sel.prov, lop)) return { k: "declBad" };
      // R5：方法级类型形参由签名形态谓词拒绝；谓词放行却带类型形参说明谓词被改坏
      if (sel.prov.fn.typeParams.length > 0) throw new Error(`内部错误：算符提供者 ${sel.prov.fn.name} 带方法级类型形参，签名形态谓词未拒绝`);
      const sig = memberCallSig(sel, { ty: recv }, { node: null, typeArgs: undefined, argTys: () => [], expected: null }, span, opts?.probe !== true);
      if (sig === null) return { k: "missing", recv, why: "bound" };
      return { k: "user", fn: sig.fn, params: sig.params, ret: sig.ret };
    }
    const name = nomName(recv);
    if (ctx.typeParams.has(name)) {
      const bound = findTraitBoundOperator(name, lop, arity);
      if (bound !== null) {
        // 约束里的算符成员同样过签名形态谓词（声明处已报 E0112 的，调用点不叠报）
        const bAttr = bound.attrs.find((x) => x.name === "operator");
        if (operatorShapeError(bound, lop, bAttr?.span ?? bound.span, null, "Self") !== null) return { k: "declBad" };
        const s = boundMemberSig(bound, recv);
        return { k: "user", fn: bound, params: s.params, ret: fullRet(bound.ret !== null ? { ...bound.ret, type: s.ret ?? bound.ret.type } : null, span) };
      }
      if (name === "Self") return { k: "opaque" };
      if (CMP_OPS.has(op)) return { k: "builtin", recv };
      if (lop === "[]" || lop === "[]=") return hasUnresolvedTraitBound(name) ? { k: "opaque" } : { k: "missing", recv, why: "tp" };
      const cands = ctx.typeParamSets.get(name);
      if (cands !== undefined && cands.size > 0 && [...cands.values()].every((c) => candOk(c, lop, arity, span))) return { k: "tpOk" };
      return hasUnresolvedTraitBound(name) ? { k: "opaque" } : { k: "missing", recv, why: "tp" };
    }
    if (name === "<opaque>" || name === "Self") return { k: "opaque" };
    if ((idx.structs.has(name) || idx.enums.has(name)) && !CMP_OPS.has(op)) {
      const b = recvBucketOf(recv, idx.typeAliases);
      const anyImpl = (b !== null && (idx.opCands.get(`${b}.${lop}.${arity}`)?.length ?? 0) > 0) || (idx.opCands.get(`*.${lop}.${arity}`)?.length ?? 0) > 0;
      return { k: "missing", recv, why: anyImpl ? "inst" : "none" };
    }
    return { k: "builtin", recv };
  }

  /**
   * 类型集候选是否支持该算符（设计卡 §3.3 第 6 步、§3.6）：按候选的**完整类型**调 opCallOf（只判不报），
   * 或候选是内建标量且内建规则支持。比较算符的内建部分按完整类型判 Eq / Ord。
   */
  function candOk(c: TypeExpr, op: string, arity: number, span: SourceSpan): boolean {
    const r = opCallOf(c, op, arity === 1 ? 1 : 2, span, { probe: true });
    if (r.k === "user") return true;
    if (r.k !== "builtin") return false;
    const cand = typeHeadName(c);
    if (arity === 1) {
      if (op === "-") return ["i8", "i16", "i32", "i64", "isize", "f32", "f64"].includes(cand);
      if (op === "~") return cand in INT_RANGES;
      return false;
    }
    if (op === "+" || op === "-" || op === "*" || op === "/" || op === "%") return cand in INT_RANGES || FLOATS.has(cand);
    if (op === "&" || op === "|" || op === "^" || op === "<<" || op === ">>") return cand in INT_RANGES;
    if (op === "==" || op === "!=") return SCALARS.has(cand) || satisfiesTrait(c, "Eq", new Map());
    if (op === "<" || op === "<=" || op === ">" || op === ">=") return SCALARS.has(cand) || satisfiesTrait(c, "Ord", new Map());
    return false;
  }

  /** `missing` 分类的 E0339 文案（IT-2 第 6 条：已有 impl 目标不覆盖本实例时点明；设计卡 m12） */
  function missingOpMsg(r: Extract<OpResolution, { k: "missing" }>, op: string, plain: string): string {
    if (r.why === "inst" || r.why === "bound") return `类型 \`${showType(r.recv)}\` 没有算符 \`${op}\`（已声明的 impl 目标不覆盖本实例）`;
    return plain;
  }

  /**
   * 一元 `-` / `~` 的单一判定（设计卡 §3.5，M2）：synth 取 `ty`，checkRulesAt 报 `err`，两边出自同一次分类。
   * 用户名义类型无提供者 → ty 为 null 且报 E0339；内建接收者沿用现有内建规则（ty 为操作数类型）。
   */
  function unaryOp(ot: TypeExpr, op: "-" | "~", span: SourceSpan): { ty: TypeExpr | null; res: OpResolution; err: string | null } {
    const res = opCallOf(ot, op, 1, span);
    const base = ot.kind === "TypeRef" && ot.ctor === "heap" ? ot.inner : ot;
    switch (res.k) {
      case "user": return { ty: res.ret, res, err: null };
      case "declBad": return { ty: OPAQUE, res, err: null };
      case "missing": {
        const tn = nomName(res.recv as TypeName);
        const plain = res.why === "tp"
          ? `类型形参 \`${tn}\` 的候选集或 Trait 约束未定义一元运算符 \`${op}\``
          : `类型 \`${tn}\` 未定义一元运算符 \`${op}\``;
        return { ty: null, res, err: missingOpMsg(res, op, plain) };
      }
      case "tpOk": case "opaque": return { ty: base, res, err: null };
      case "builtin": {
        const t = res.recv;
        if (t.kind !== "TypeName") return { ty: base, res, err: `类型 \`${typeHeadName(base)}\` 未定义一元运算符 \`${op}\`` };
        const tname = nomName(t);
        const okBuiltin = op === "-" ? ["i8", "i16", "i32", "i64", "isize", "f32", "f64"].includes(tname) : tname in INT_RANGES;
        return { ty: base, res, err: !okBuiltin && BUILTIN_HOSTS.has(tname) ? `类型 \`${tname}\` 未定义一元运算符 \`${op}\`` : null };
      }
    }
  }
  /**
   * 表达式是不是“围栏清单里对象的取值路径”（`v[i]`、`v.f`、`v.f[i].g`，括号在核心树里本就透明）：根是某个正在检查的围栏清单里的标识符，
   * 且它的绑定还是进入围栏时的那个（围栏内同名重绑定是另一个对象，不算）。是则返回该围栏、清单根名与 guard 锁住的路径
   * （根名之后、第一个下标之前的字段段：`s.f[i]` 锁 `s.f`，`v[i]` 锁 `v` 整体）。
   * 只认下标与字段路径；清单对象上的只读方法调用（next/05 §5.1 也提到）规范没有给出它的返回类型怎样变成 guard，不在此认，
   * 落到普通兼容判定（`borrow T` 位置收到裸值 → E0345，失败关闭），登记待裁定
   */
  function fenceRootInfo(e0: Expr, env: ReadonlyMap<string, TypeExpr>): { fence: Fence; root: string; fields: string[] } | null {
    const fences = ctx.fences;
    if (fences === undefined || fences.length === 0) return null;
    let e: Expr = e0;
    const chain: Expr[] = [];
    for (;;) {
      if (e.kind === "IndexExpr" || e.kind === "FieldExpr") { chain.push(e); e = e.target; }
      else break;
    }
    if (chain.length === 0 || e.kind !== "IdentExpr") return null;
    for (let i = fences.length - 1; i >= 0; i--) {
      const f = fences[i]!;
      if (!f.roots.has(e.name) || f.roots.get(e.name) !== env.get(e.name)) continue;
      const fields: string[] = [];
      for (let k = chain.length - 1; k >= 0; k--) {
        const n = chain[k]!;
        if (n.kind !== "FieldExpr") break;
        fields.push(n.name);
      }
      return { fence: f, root: e.name, fields };
    }
    return null;
  }
  function leafCompat(want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>, where: string): void {
    if (want === null || want === OPAQUE) return;
    // P-23：含 iter fn 调用的值 E0349 已报（不是值），不再做兼容判定（S5b3-1：原来是各调用点的开关）
    if (containsIterCall(e, env)) return;
    if (want.kind === "TypeName" && nomName(want) === "<opaque>") return;
    if (e.kind === "OwnExpr") { leafCompat(want, e.inner, env, where); return; }
    // 壳不是叶子：经 check 进来的壳在 checkNode 里逐臂判；这里只会是调用实参循环里的壳（实参另由 check 判）
    if (shellOf(e) !== null) return;
    // R9-M5（next/01 §3.4）：泛型函数名作值——按期望 fn 类型绑定类型实参并写注解（gen 据此补前导）
    if (e.kind === "IdentExpr" && !env.has(e.name)) {
      const gfd = idx.fns.get(identName(e));
      if (gfd !== undefined && gfd.typeParams.length > 0) { noteGenericFnValue(e, gfd, want, where); return; }
    }
    const fam = literalFamily(e);
    if (fam !== null) {
      // S5b1-7：字面量位的兼容判定与转换链同一次判定（literalCompatCo，台账 T6）
      const cs = literalCompatCo(want, fam);
      if (cs === null) {
        const shown = fam === "null" ? "null" : `${fam} 字面量`;
        // 台账 D86 / D137 ②：类型集约束形参 `T` 上，哪个候选不接受这个字面量要点名
        const bad = badLitCandidate(want, fam);
        diag(E0345, `${where}：\`${shown}\` 不能进入 \`${showType(want)}\` 位置${bad !== null ? `（类型集约束 \`${showType(want)}\` 的候选 \`${bad}\` 不接受）` : ""}`, e.span);
      } else if (cs.length > 0) {
        effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = cs; });
      }
      return;
    }
    let act = synth(e, env);
    // `rcheck` 围栏内取 guard（next/05 §5.1）：清单对象的下标 / 字段路径进 `borrow T` 位，产生运行期读借用——这是一条值到 guard 的转换，
    // 不是 `T` 与 `borrow T` 的类型相容（裸值进 guard 仍是 E0345）。围栏只产生读借用，写成 `borrow(mut) T` 报 E0326
    {
      const wg = expandTypeAlias(want);
      const fr = wg?.kind === "TypeRef" && wg.ctor === "borrow" ? fenceRootInfo(e, env) : null;
      if (wg?.kind === "TypeRef" && wg.ctor === "borrow" && fr !== null) {
        if (wg.params.includes("mut")) {
          diag(E0326, `${where}：\`rcheck\` 围栏只产生读借用，不能写成 \`borrow(mut) ${showType(wg.inner)}\`（普通对象的修改走静态 \`mut\`，next/05 §5.1）`, e.span);
          return;
        }
        if (act !== null) {
          const inner = expandTypeAlias(wg.inner) ?? wg.inner;
          const cs = compatCo(inner, act);
          if (noteCompat(cs, e, inner, act, `${where}（围栏内取 guard）`)) {
            effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [...(cs ?? []), { kind: "RcheckGuard", to: wg, root: fr.root, fields: fr.fields }]; });
          }
          return;
        }
      }
    }
    // R5-M1：字面量容器按期望类型逐项下放——`[(1,true)]` 进 `[N](i32,bool)` 时 `1` 按 i32 定向，
    // 不再让未定向的 `(i64,bool)` 与期望元组做值级相容（字面量收窄仍由 checkRules 在各位校验）
    // D106：元组 / 数组字面量逐项下放按 `T ! E` 的 `T` 判；逐项各自记自己的转换，错误通道的提升（ResultLift）记在字面量节点自己身上
    const wantE1 = okWant(want);
    const liftResult = (): void => {
      const top = expandTypeAlias(want);
      if (top?.kind === "TypeResult") {
        effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [...((e as { coerce?: readonly Coercion[] }).coerce ?? []), { kind: "ResultLift", to: top }]; });
      }
    };
    if (wantE1?.kind === "TypeTuple" && e.kind === "TupleExpr" && e.items.length === wantE1.items.length) {
      for (const [i, it] of e.items.entries()) leafCompat(wantE1.items[i]!, it, env, where);
      liftResult();
      return;
    }
    if (wantE1?.kind === "TypeArray" && e.kind === "ArrayLitExpr") {
      // S5b0：长度按编译期常量求值后比较（`[0x3]T`、`[N]T` 与 `[3]T` 同规，core/01 §1.4 第 2 条）
      const wantLen = lenValOf(wantE1);
      if (wantLen !== null && BigInt(e.items.length) !== wantLen) {
        diag(E0345, `${where}：\`[${e.items.length}]${showType(wantE1.elem)}\` 不能进入 \`${showType(wantE1)}\` 位置（元素个数不符）`, e.span);
        return;
      }
      for (const it of e.items) leafCompat(wantE1.elem, it, env, where);
      liftResult();
      return;
    }
    // R8：泛型枚举的单元变体同样按期望类型定型——`O.N` 在 `O<i32>`/`O<T>` 位取属主实参（§10.7 第 2 项同规）
    if (e.kind === "FieldExpr" && hostNameOf(e.target) !== null) {
      const vi = idx.variants.get(`${hostNameOf(e.target)}.${e.name}`);
      const vTps = vi !== undefined && vi.owner.kind === "EnumDecl" ? vi.owner.typeParams : [];
      if (vi !== undefined && vTps.length > 0 && vi.variant.tuplePayload === null && vi.variant.recordPayload === null) {
        const ownerPat: TypeExpr = {
          kind: "TypeName", path: [vi.ownerName],
          segArgs: [vTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))],
          span: e.span,
        };
        const resolved = instantiateSig(e.span, `${vi.ownerName}.${e.name}`, vTps, undefined, [], [], ownerPat, okWant(want));
        act = { kind: "TypeName", path: [vi.ownerName], segArgs: [[...resolved]], span: e.span };
      }
    }
    // §10.7 第 2 项（R5-B5）：调用表达式按期望类型定型——`O.S(1)` 在 `O<u8>` 位实例化为 `O<u8>`，不再靠裸头回填
    if (e.kind === "CallExpr") {
      const sigE = sigOf(e, env, okWant(want));
      if (sigE?.ret !== null && sigE?.ret !== undefined) {
        act = expandTypeAlias(sigE.ret) ?? act;
        // R6-C：期望优先推导下实参仍须按实例化形参校验——`if p.m(n)`（T:=bool）不许 `n: i64` 静默进 T 位；
        // 绑定位 checkRules 的「第 N 个实参」检查在条件位不跑，此处补齐（同 span 诊断经去重不级联）
        for (const [i, a] of e.args.entries()) {
          const p = sigE.params[i];
          if (p !== null && p !== undefined && iterCallInfo(a.value, env) === null) {
            const nh = nullArgTypeParamHint(e, a, i, p, env);
            if (nh !== null) {
              diag(E0345, `${where} 的第 ${i + 1} 个实参：${nh}`, a.value.span, NULL_ARG_FIX);
              continue;
            }
            leafCompat(p, a.value, env, `${where} 的第 ${i + 1} 个实参`);
          }
        }
      }
    }
    // S2.1b-3：推不出默认拒绝（E0348）；外部成员归 external、门禁内归 gated、有真实错误诊断归 reported
    if (act === null) {
      // S2.1b-3 复验 B6：被调者可证为非函数（已知名义/切片/数组/元组/可空）→ 类型错误 E0345，不是能力缺口
      if (e.kind === "CallExpr") {
        const ct =
          e.callee.kind === "IdentExpr"
            ? (env.get(e.callee.name) ?? null)
            : e.callee.kind === "FieldExpr"
              ? memberTyOf(synth(e.callee.target, env), e.callee.name)
              : synth(e.callee, env);
        const ctE = expandTypeAlias(ct);
        if (ctE !== null && ctE !== undefined) {
          const callable =
            ctE.kind === "TypeFn" || ctE.kind === "TypeDyn" ||
            (ctE.kind === "TypeRef" && ctE.inner.kind === "TypeFn") ||
            (ctE.kind === "TypeName" &&
              (nomName(ctE) === "<opaque>" || !knownName(nomName(ctE)) || ctx.typeParams.has(nomName(ctE))));
          if (!callable) {
            const parenHint = (e.typeArgs?.length ?? 0) > 0
              ? `；若本意是两个比较，给任一个比较加括号：\`t((a < b), c > (d))\``
              : "";
            diag(E0345, `${where}：\`${showType(ctE)}\` 值不可调用${parenHint}`, e.callee.span);
            return;
          }
        }
        // P-23：iter fn 调用作被调宿主——E0349 已报，整链不再级联 E0348
        if (e.callee.kind === "FieldExpr" && iterCallInfo(e.callee.target, env) !== null) return;
      }
      reportUnprovable(want, e, env, where);
      return;
    }
    // R4-B1：枚举构造对期望类型——裸 `O`（`O.N`、未推出实参的构造）在 `O<i64>` 位按 `O<i64>` 定型
    const wantE = okWant(want); // D106：枚举构造按 `T ! E` 的 `T` 补属主实参，错误通道的提升由下面的 compatCo(want, …) 记
    if (act.kind === "TypeName" && wantE?.kind === "TypeName"
      && nomName(act) === nomName(wantE) && wantE.segArgs.some((s) => s.length > 0)) {
      if (idx.enums.has(nomName(act)) && act.segArgs.every((s) => s.length === 0)) {
        act = wantE;
      } else if (
        e.kind === "ConstructExpr" && e.head.kind === "RecordHead" &&
        e.head.type.segArgs.every((s) => s.length === 0)
      ) {
        // R4-B2：构造头实参推导优先期望类型——裸头 `B { v: 1 }`/`O.S { … }` 进实例化位按期望实参定型
        // （字段初值另经 checkRules 按 want 代换验证；头显式写出的实参不覆盖）
        const hp = e.head.type;
        const hvp = variantPathOf(hp);
        const headOwner = hvp.owner ?? nomName(hp);
        const declOk = hvp.owner !== null ? variantOf(hp) !== null : idx.structs.has(nomName(hp));
        if (headOwner === nomName(wantE) && declOk) act = wantE;
      }
    }
    // S2.1b-4 第 2 步（台账 D44）：占位（OPAQUE）在进入兼容判定之前按期望类型实例化完——`Vec.new()` 进 `Vec<Elem>` 位就是
    // `Vec<Elem>`，不带着占位走到 `typeSame`；期望类型本身也含占位的（`nv(Vec.new())`）留到下面的 `reportUnprovable`
    const actInst = tyHasOpaque(act) && !tyHasOpaque(want) ? fillOpaque(act, want) : act;
    // 实例化后仍含占位（期望类型也定不下，如 `nv(Vec.new())`、`Vec.new()` 进 `[]Elem` 位）：占位名不再走到 `compat` / `typeSame`。
    // 先按“占位处留空的类型头”判外形：外形已不兼容仍报 E0345（`val s: i64 = Vec.new()`）；外形兼容、只差占位未定，
    // 类型推不出一律拒绝（core/01 §1.4 第 5 条）
    if (tyHasOpaque(actInst)) {
      const bare = stripOpaque(actInst);
      if (bare !== null && compatCo(want, bare) === null) diag(E0345, `${where}：\`${showType(actInst)}\` 不能进入 \`${showType(want)}\` 位置`, e.span);
      else reportUnprovable(want, e, env, where);
      return;
    }
    // S5b1-9：擦除校验（E0203、E0512、E0515）在叶子上做
    checkErasureLeaf(want, e, actInst);
    // S5b1-7：叶子的兼容判定与转换链是同一次判定（compatCo，台账 T6）
    if (!noteCompat(compatCo(want, actInst), e, want, act, where)) return;
    // S5e（覆盖不变式）：按期望类型才定得下的叶子（`val w: W<i32> = W.mk()` 的多候选关联函数等），`synth` 自下而上推不出，
    // 兼容判定用的 `act` 就是它的类型
    effect(() => { if (e.ty === undefined && !tyHasOpaque(act)) (e as { ty?: TypeExpr }).ty = normalizeTy(act) ?? act; });
    // S5e（台账 D37）：期望类型下传到泛型构造的类型实参，叶子的 `ty` 不含 OPAQUE（占位在上面已实例化完，此处 `actInst` 不含 OPAQUE）
    if (tyHasOpaque(act)) commitTy(e, actInst);
  }
  /** R9-M5（next/01 §3.4）：泛型函数名作值。期望须是 fn 类型；形参逐位合一得类型实参（约束照常校验），
      代入后的签名须与期望逐位相同；绑不出的形参由实例化结算报 E0345 */
  function noteGenericFnValue(e: Extract<Expr, { kind: "IdentExpr" }>, fd: FnDecl, want: TypeExpr, where: string): void {
    const w = expandTypeAlias(want);
    if (w === null || w.kind !== "TypeFn") {
      diag(E0345, `${where}：泛型函数 \`${e.name}\` 作值只能进入 fn 类型位置（当前期望 \`${showType(want)}\`）`, e.span);
      return;
    }
    if (w.params.length !== fd.params.length) {
      diag(E0345, `${where}：泛型函数 \`${e.name}\` 有 ${fd.params.length} 个形参，期望的 fn 类型有 ${w.params.length} 个`, e.span);
      return;
    }
    const args = instantiateSig(e.span, e.name, fd.typeParams, undefined, fd.params.map((p) => p.type), w.params, fd.ret?.type ?? null, w.ret.type);
    // 期望类型里还带着外层泛型被调的占位形参（`ap(szv, n)` 早一趟 ap 的 T 未定）——按占位计，让位给实解
    const unknownIn = (t: TypeExpr): boolean => {
      const x = expandTypeAlias(t) ?? t;
      if (x.kind === "TypeName") {
        const n = nomName(x);
        if (lastTypeArgs(x).length === 0 && x.path.length === 1 && !ctx.typeParams.has(n) && !ctx.constParams.has(n) && !knownName(n)) return true;
        return lastTypeArgs(x).some(unknownIn);
      }
      const sub = [
        ...(x.kind === "TypeArray" || x.kind === "TypeSlice" ? [x.elem] : []),
        ...(x.kind === "TypeNullable" || x.kind === "TypeRef" ? [x.inner] : []),
        ...(x.kind === "TypeTuple" ? x.items : []),
        ...(x.kind === "TypeFn" ? [...x.params, x.ret.type] : []),
      ];
      return sub.some(unknownIn);
    };
    const undet = instUndet.map((u, i) => u || unknownIn(args[i]!));
    noteCall(e, { recvTy: null, implArgs: [], dictArgs: args, recvDicts: false }, undet, want);
    if (undet.some((x) => x)) return;
    const same = (a: TypeExpr | null, b: TypeExpr | null): boolean =>
      tyNoteKey(a === null ? null : expandTypeAlias(a) ?? a) === tyNoteKey(b === null ? null : expandTypeAlias(b) ?? b);
    const VOID: TypeExpr = { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr;
    const ps = fd.params.map((p) => (p.type !== null ? substTypeParams(p.type, fd.typeParams, args) : null));
    const rt = fd.ret?.type != null ? substTypeParams(fd.ret.type, fd.typeParams, args) : VOID;
    const modesOk = fd.params.every((p, i) => (p.mode ?? null) === (w.paramModes[i] ?? null));
    if (!modesOk || !ps.every((p, i) => same(p, w.params[i] ?? null)) || !same(rt, w.ret.type)) {
      diag(E0345, `${where}：泛型函数 \`${e.name}\` 实例化为 \`fn(${ps.map((p) => (p !== null ? showType(p) : "?")).join(", ")}) -> ${showType(rt)}\`，与期望 \`${showType(w)}\` 不符`, e.span);
      return;
    }
    // 台账 D117：泛型函数值的类型是实例化后的 fn 类型，等于期望（上面逐位相同已核对）——在这里写 `ty`。不依赖调用方之后再 synth 一遍：
    // 元组 / 数组字面量逐项下放的路径不经那一遍，节点会缺 `ty`，覆盖不变式断言失败（内部崩溃）
    commitTy(e, w);
  }


  /** 二次复验 R-B3/R-B4：非硬位置的操作数同样须可证——分支形逐臂判（无尾值臂 E0345、臂尾递归），其余推不出走归因/E0348 */
  const assertProvableOperand = (x: Expr, env: ReadonlyMap<string, TypeExpr>, where: string): void => {
    // S5b2：分支形经通用壳拆解——逐臂判（无尾值臂 E0345、缺 else E0345、臂尾递归、成功侧须可证）
    const sh = shellOf(x);
    if (sh !== null) {
      if (sh.scrutinee !== null && synth(sh.scrutinee, env) === null) reportUnprovable(null, sh.scrutinee, env, where);
      for (const a of sh.arms) {
        switch (a.kind) {
          case "missing":
            diag(E0345, `${where}：值位 \`if\` 缺少 else 分支`, x.span);
            break;
          case "unwrap":
            if (synth(a.expr, env) === null && !literalOnly(a.expr)) reportUnprovable(null, a.expr, env, where);
            break;
          case "block": {
            const benv = shellArmEnv(a, env, x.span);
            if (a.block.tail !== null) assertProvableOperand(a.block.tail, benv, where);
            else if (!blockDiverges(a.block, benv)) diag(E0345, `${where}：分支块没有尾值，void 不能作操作数`, a.block.span);
            break;
          }
          case "expr":
            assertProvableOperand(a.expr, shellArmEnv(a, env, x.span), where);
            break;
        }
      }
      return;
    }
    const t = synth(x, env) ?? (literalOnly(x) ? literalNaturalType(x) : null);
    if (t === null) reportUnprovable(null, x, env, where);
  };

  const BIN_ARITH: ReadonlySet<string> = new Set(["+", "-", "*", "/", "%", "&", "|", "^", "==", "!=", "<", "<=", ">", ">="]);
  function checkBinaryCompat(
    e: Extract<Expr, { kind: "BinaryExpr" }>,
    lt: TypeExpr | null,
    rt: TypeExpr | null,
    env: ReadonlyMap<string, TypeExpr>,
  ): void {
    // `&&` / `||` 的操作数是条件位，在 checkRules 里经 check（去向 bool）判，这里不再重复
    if (e.op === "&&" || e.op === "||") return;
    if (!BIN_ARITH.has(e.op)) return;
    // S2.1b-3 复验 B6：算术/位/比较运算的操作数不能是 bool/string/char/null 字面量（int/float 字面量随上下文定向，放行）；
    // `==`/`!=` 是结构相等位（字符串/布尔等合法），等值两侧是否相容由下方公共拓宽判定负责
    // S5e（台账 D14 补丁退役，S5b1-10 原为 `+` 的字符串字面量特判）：字面量操作数按对方操作数的类型定型——公共类型
    // （P-25 VC-5 第 1 类：“`literal` 与 `String` 的公共类型为 `String`”）。能定型为对方类型、且该类型支持本运算
    // （数值的算术 / 位 / 比较、`bool` 的 `& | ^`、`String` 的 `+` 内建拼接，next/00 运算符表）就不是坏操作数
    const opSupportedBy = (t: TypeExpr): boolean => {
      if (t.kind !== "TypeName") return false;
      const nm = nomName(t);
      return NUMERIC_WANTS.has(nm) || (nm === "bool" && (e.op === "&" || e.op === "|" || e.op === "^")) || (nm === "String" && e.op === "+");
    };
    const typedByOther = (x: Expr): boolean => {
      if (x.kind !== "LiteralExpr") return false;
      const o = expandTypeAlias(x === e.left ? rt : lt);
      return o !== null && o !== undefined && opSupportedBy(o) && literalCompat(o, x.litKind);
    };
    const badLitOperand = (x: Expr): TypeExpr | null => {
      if (e.op === "==" || e.op === "!=") return null;
      if (!literalOnly(x)) return null;
      if (typedByOther(x)) return null;
      if (x.kind === "NullExpr") return { kind: "TypeName", path: ["null"], segArgs: [[]], span: x.span } as TypeName;
      const nt = literalNaturalType(x);
      if (nt === null) return null;
      // 复验：容器字面量（数组/元组）与 bool/str/char 都不是数值操作数
      if (nt.kind !== "TypeName") return nt;
      const nm = nomName(nt);
      if (NUMERIC_WANTS.has(nm)) return null;
      if (nm === "bool" && (e.op === "&" || e.op === "|" || e.op === "^")) return null;
      return nt;
    };
    const bad = badLitOperand(e.left) ?? badLitOperand(e.right);
    if (bad !== null) {
      diag(E0345, `\`${e.op}\` 的操作数须为数值类型，实得 \`${showType(bad)}\``, e.span);
      return;
    }
    // 复验：字面量侧 synth 推不出时用自然型补位（`s & 3`、`1 + true` 不能再静默）
    const ltF = lt ?? (literalOnly(e.left) ? literalNaturalType(e.left) : null);
    const rtF = rt ?? (literalOnly(e.right) ? literalNaturalType(e.right) : null);
    // 二次复验 R-B3/R-B4：两侧操作数都须可证——`v.foo + n`、`if c { } else { 1 }` 不能取已知一侧放行
    if (ltF === null) assertProvableOperand(e.left, env, `\`${e.op}\` 左操作数`);
    if (rtF === null) assertProvableOperand(e.right, env, `\`${e.op}\` 右操作数`);
    if (ltF === null || rtF === null) return;
    // R5-B7（P-22 §4 第 12 项收窄）：fn 值不是可运算/可比较操作数——函数名参与算术或比较一律拒（基线 illtyped `fn cmp int`）
    if (ltF.kind === "TypeFn" || rtF.kind === "TypeFn") {
      const fnSide = ltF.kind === "TypeFn" ? ltF : rtF;
      diag(E0345, `\`${e.op}\` 的操作数不能是函数值（实得 \`${showType(fnSide)}\`）`, e.span);
      return;
    }
    // 用户算符已在调用本函数之前由 opCallOf 分流（设计卡 §3.5），这里只判内建算符
    if (ltF.kind === "TypeName" && ctx.typeParams.has(nomName(ltF))) return; // T 的算符按 bound 签名（E0339 路径）
    // TEMP(D172)：算术 / 位算符的右操作数是内建非数值类型或类型构造器（`i64 + i64?`、`i64 + dyn Tr`）：`compat` 会把 `i64` 拓宽进 `i64?` 放行，算符不接受。
    // 左操作数已被 E0339 拦下的（`Vec + Vec`）不叠报
    const rtFx = expandTypeAlias(rtF) ?? rtF;
    if (BINARY_ARITH_BIT_OPS.has(e.op) && !builtinLacksBinaryOp(expandTypeAlias(ltF) ?? ltF, e.op) && builtinLacksBinaryOp(rtFx, e.op) && rtFx.kind !== "TypeName") {
      diag(E0345, `\`${e.op}\` 的右操作数须为数值类型，实得 \`${showType(rtFx)}\``, e.span);
      return;
    }
    if (compat(ltF, rtF) || compat(rtF, ltF)) return;
    // 复验：标量字面量侧按对方类型定向——`u64 == 0` 的字面量自然型是 i64 但能定向到 u64，不按自然型判
    const litFits = (x: Expr, other: TypeExpr, d = 0): boolean => {
      if (d > 24) return false;
      if (x.kind === "LiteralExpr") return literalCompat(other, x.litKind);
      if (x.kind === "NullExpr") return literalCompat(other, "null");
      if (x.kind === "UnaryExpr") return litFits(x.operand, other, d + 1);
      if (x.kind === "BinaryExpr") return litFits(x.left, other, d + 1) && litFits(x.right, other, d + 1);
      if (x.kind === "CastExpr") return litFits(x.target, other, d + 1);
      return false; // 容器字面量等非标量叶子不定向
    };
    if (literalOnly(e.left) && scalarLiteralOnly(e.left) && litFits(e.left, rtF)) return;
    if (literalOnly(e.right) && scalarLiteralOnly(e.right) && litFits(e.right, ltF)) return;
    diag(E0345, `\`${e.op}\` 两侧类型 \`${showType(ltF)}\` 与 \`${showType(rtF)}\` 没有公共无损拓宽类型`, e.span);
  }
  /** 被调者解析到用户声明（个数检查只查用户签名，内建变参由注册表负责）。 */
  function userCallee(e: Extract<Expr, { kind: "CallExpr" }>, env: ReadonlyMap<string, TypeExpr>): boolean {
    const c = e.callee;
    if (c.kind === "IdentExpr") {
      if (env.has(c.name)) return fnTypeOfBinding(env.get(c.name)) !== null;
      return idx.fns.has(identName(c));
    }
    if (c.kind !== "FieldExpr") return false;
    // 关联路径：用户类型与内建类型（内建签名来自 next/10 注册表，同样定长）
    if (c.target.kind === "IdentExpr" && !env.has(c.target.name)) return true;
    let rt = synth(c.target, env);
    if (rt?.kind === "TypeRef") rt = rt.inner;
    if (rt?.kind === "TypeNullable") rt = rt.inner;
    if (rt?.kind === "TypeDyn") return true;
    return rt !== null && rt !== undefined;
  }

  /** S2.1b-3 复验 B2 + 二次复验 R-M1：下标位置的统一检查——P-22 §4 裁定 3 选 A（2026-11-03 补充裁定）：按兼容位判定，值须兼容 `isize`（64 位放行 i64、i8–i32；无符号整型写 `.as<isize>()`）；字面量按 isize 定向 */
  function checkIndexExpr(ix: Expr, env: Map<string, TypeExpr>): void {
    // S5b1-5（第 12 类值位置）：分支形下标走 check——壳下推 compat + checkRules（S5b2：经通用壳拆解判定，含 `??`）
    if (shellOf(ix) !== null) {
      check(ix, ISIZE, env, "下标表达式");
      return;
    }
    checkRules(ix, ISIZE, env);
    const ixU = ix;
    // `a[x..y]` 字面区间：逐端点判兼容 isize；纯字面量端点已由 checkRules 定向到 isize，不重复判
    if (ixU.kind === "BinaryExpr" && (ixU.op === ".." || ixU.op === "..=")) {
      for (const ep of [ixU.left, ixU.right]) {
        if (literalOnly(ep)) continue;
        const et = expandTypeAlias(synth(ep, env));
        if (et === null || et === undefined) { reportUnprovable(ISIZE, ep, env, "区间下标端点"); continue; }
        const cs = compatCo(ISIZE, et);
        if (cs === null) {
          diag(E0345, `区间下标端点：\`${showType(et)}\` 不能作为下标端点（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ep.span);
        } else reportHeapUnbox(cs, ep, ISIZE, et, "区间下标端点");
      }
      return;
    }
    if (literalValued(ixU)) {
      // 全字面量式：checkRules 定向为权威，但结果形须兼容 isize（`a[true && true]` → bool 拒——二次复验 R-B3）
      const nt = literalNaturalType(ixU);
      if (nt !== null && nt.kind === "TypeName" && (nomName(nt) === "Range" || nomName(nt) === "RangeInclusive")) return;
      if (nt !== null && !compat(ISIZE, nt)) {
        diag(E0345, `下标表达式：\`${showType(nt)}\` 不能作为下标（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ix.span);
      }
      return;
    }
    const ixTy = expandTypeAlias(synth(ix, env));
    // 二次复验 R-B3：下标推不出不能静默，走归因/E0348 收口
    if (ixTy === null || ixTy === undefined) { reportUnprovable(ISIZE, ix, env, "下标表达式"); return; }
    if (ixTy.kind === "TypeName" && (nomName(ixTy) === "Range" || nomName(ixTy) === "RangeInclusive")) {
      const ep0 = ixTy.segArgs[ixTy.segArgs.length - 1]?.[0];
      const ep = ep0 !== undefined ? expandTypeAlias(ep0) : null;
      if (ep !== null && ep !== undefined && !compat(ISIZE, ep)) {
        diag(E0345, `区间下标端点：\`${showType(ep)}\` 不能作为下标端点（须兼容 \`isize\`）`, ix.span);
      }
      return;
    }
    // 下标是 `isize` 位置的值：`heap T` 下标与其他值位置同判（E0216，台账 D101；用户 `[]` 算符的下标走 check，同一规则）
    const ics = compatCo(ISIZE, ixTy);
    if (ics === null) {
      diag(E0345, `下标表达式：\`${showType(ixTy)}\` 不能作为下标（须兼容 \`isize\`，无符号整型写 \`.as<isize>()\`）`, ix.span);
    } else {
      reportHeapUnbox(ics, ix, ISIZE, ixTy, "下标表达式");
      if (ics.some((c) => c.kind === "HeapUnbox")) effect(() => { (ix as { coerce?: readonly Coercion[] }).coerce = ics; });
    }
  }

  // --- E0312/E0313 + 逐点检查：唯一递归载体 ---
  // S2.1 验收 B5：动态长度只放行 `new stack` 操作数的最外层数组头；
  // 存操作数表达式引用，checkConstruct 以引用相等判定，子表达式自然复位。
  let newStackOperand: Expr | null = null;
  /**
   * 覆盖规则（台账 D62）：外部成员值（蓝图不可用的模块、依赖未装载）作实参等没有期望类型的值位，推不出类型不是缺口，
   * 定为 `<ext_opaque>`（与 S5e 同一规则；写入只在 `commitExtOpaque`）。非外部的节点只补 `synth`。
   */
  const fillExtOpaque = (e: Expr, env: ReadonlyMap<string, TypeExpr>): void => {
    if (probing() || e.ty !== undefined) return;
    synth(e, env);
    if (e.ty === undefined && probeRef(e, env) === "external" && !onResolvedModule(e)) {
      skip("E0345", "external", siteOf(e.span));
      commitExtOpaque(e, extOpaqueTy(e));
    }
  };
  /**
   * 逐点规则检查的入口，本体是 `checkRulesAt`。调用 / 下标 / 可选链节点一定是值（不会是被调者或模块路径宿主），所以不论从哪里
   * 进来都在这里补覆盖；标识符和字段访问可能是静态被调者或模块路径的前缀，只在 `check`（值位的唯一入口）补。
   */
  function checkRules(e: Expr, expected0: TypeExpr | null, env: Map<string, TypeExpr>): void {
    inSettleExtent(() => {
      settleOptChains(e, env); // D96：规则检查入口（表达式语句等不经 check 的位置从这里进）
      checkRulesAt(e, expected0, env);
      if (e.kind === "CallExpr" || e.kind === "IndexExpr" || e.kind === "OptChainExpr") fillExtOpaque(e, env);
    });
  }
  /**
   * 调用实参的唯一判定处（用户算符调用统一判定设计卡 §3.9）：每个实参按形参类型走 `check`。
   * `CallExpr` 传调用节点（`null` 进类型形参位的提示需要它）；用户算符的实参位（二元右操作数、`[]` 下标、`[]=` 下标与值、`op=` 右值）
   * 传 `call === null` 与各自的标签。`params === null`：签名不可见，实参按 OPAQUE 判（不报 E0312）。
   */
  function checkArgs(
    call: Extract<Expr, { kind: "CallExpr" }> | null,
    params: readonly (TypeExpr | null)[] | null,
    values: readonly Expr[],
    env: Map<string, TypeExpr>,
    labelOf: (i: number) => string = (i) => `第 ${i + 1} 个实参`,
  ): void {
    for (const [i, value] of values.entries()) {
      const want = params === null ? OPAQUE : params[i] ?? OPAQUE;
      // P-23：实参为 iter fn 调用时 E0349 已报——跳过相容级联
      // S5b1-5（第 5 类值位置）：实参走 check——iter 闸与 OPAQUE 自退同旧
      const nh = call !== null ? nullArgTypeParamHint(call, call.args[i]!, i, want, env) : null;
      if (nh !== null) {
        // 台账 D122：同码 E0345，文案与修复建议指向显式类型实参；实参仍走一次不带期望的 check 以便定型
        diag(E0345, `第 ${i + 1} 个实参：${nh}`, value.span, NULL_ARG_FIX);
        check(value, OPAQUE, env, labelOf(i));
        continue;
      }
      check(value, want, env, labelOf(i));
    }
  }

  function checkRulesAt(e: Expr, expected0: TypeExpr | null, env: Map<string, TypeExpr>): void {
    // S5b3-1：值进 `T ! E` 去向时按 `T` 定型（ResultLift 记在叶子的 coerce 上）
    const expected = okWant(expected0);
    // S5b3-2：控制流壳经 shellOf 统一处理（规则一侧）：头部（条件、被匹配值、成功侧）按各自的去向，各臂按期望类型
    {
      const sh = shellOf(e);
      if (sh !== null) { checkShellRules(e, sh, expected, env); return; }
    }
    switch (e.kind) {
      case "TypeQueryExpr": {
        const tpNames = new Set(ctx.typeParams.keys());
        const isBareTp =
          e.targetType.kind === "TypeName" &&
          e.targetType.path.length === 1 &&
          (e.targetType.segArgs[0]?.length ?? 0) === 0 &&
          tpNames.has(e.targetType.path[0]);
        if (e.op === "sizeof" || e.op === "alignof") {
          // 查询范围内名字解析已经报过错（目标里有未声明的名字，E0347，台账 D63）就不再级联“无静态布局”：
          // 与其他位置同一条规则 `errReportedAt`（含 resolver 的诊断），不按具体名字或形状特判（台账 T4-m1）
          if (!isBareTp && evalLayout(e.targetType, idx.typeQueryContext, tpNames) === null && !errReportedAt(e.span)) {
            diag(
              E0340,
              `\`${e.op}<${typeHeadName(e.targetType)}>()\` 的目标类型无编译期静态定长布局（禁止 void/never/dyn 或含泛型形参的复合类型）`,
              e.span,
            );
          }
          return;
        }
        // typeid<T>()
        if (isBareTp) return;
        const sc = scalarOf(e.targetType);
        if (
          sc === "void" ||
          sc === "never" ||
          isViewType(predIx, e.targetType) === "yes" ||
          containsBrand(e.targetType, idx.typeQueryContext) ||
          containsTypeParam(e.targetType, tpNames)
        ) {
          diag(
            E0340,
            `\`typeid<${typeHeadName(e.targetType)}>()\` 禁止作用于视图类型、含 ~brand 的类型、void/never 或含泛型形参的复合类型`,
            e.span,
          );
          return;
        }
        const { pkgModKey, canonicalKey } = canonicalTypeParts(e.targetType, idx.typeQueryContext);
        effect(() => typeIdEntries.push({ pkgModKey, canonicalKey, span: e.span }));
        return;
      }
      case "LiteralExpr": {
        commitTy(e, literalTyOf(e, expected, e.span));
        if (e.litKind !== "int" && e.litKind !== "float") {
          // S2.1b-3 复验 B6：非数值字面量也须合位置族（箭头体 / 参数位等 assertCompat 不到的落点）；
          // 与 assertCompat 已报同 span 的不重复报
          if (
            expected !== null &&
            !literalCompat(expected, e.litKind) &&
            !out.some(
              (d) =>
                !d.code.startsWith("W") &&
                d.span.file === e.span.file &&
                d.span.startLine === e.span.startLine &&
                d.span.startCol === e.span.startCol &&
                d.span.endLine === e.span.endLine &&
                d.span.endCol === e.span.endCol,
            )
          ) {
            diag(E0345, `\`${e.litKind === "bool" ? "bool" : e.litKind === "string" ? "str" : e.litKind} 字面量\` 不能进入 \`${showType(expected)}\` 位置`, e.span);
          }
          return;
        }
        if (expected === null) { diag(E0312, `字面量 \`${e.value}\` 没有任何类型约束`, e.span); return; }
        litRangeCheck(e, expected);
        return;
      }
      case "NullExpr": {
        commitTy(e, nameTy("null", e.span));
        // S2.1b-3 复验 B6：null 只进可空位——assertCompat 覆盖不到的落点（箭头体等）在此收口
        if (
          expected !== null &&
          !literalCompat(expected, "null") &&
          !out.some(
            (d) =>
              !d.code.startsWith("W") &&
              d.span.file === e.span.file &&
              d.span.startLine === e.span.startLine &&
              d.span.startCol === e.span.startCol &&
              d.span.endLine === e.span.endLine &&
              d.span.endCol === e.span.endCol,
          )
        ) {
          diag(E0345, `\`null\` 不能进入 \`${showType(expected)}\` 位置`, e.span);
        }
        return;
      }
      case "UnaryExpr": {
        // 负号直接作用于整数字面量才按负数定型；`-(128)` 的操作数加了括号，按正数 128 判越界（S4 设计 §2 表第 4 处，core/01 §1.1）
        if (e.op === "-" && e.operand.kind === "LiteralExpr" && !e.operand.grouped && e.operand.litKind === "int") {
          {
            const lt = literalTyOf(e.operand, expected, e.span);
            commitTy(e.operand, lt);
            commitTy(e, lt);
          }
          if (expected === null) { diag(E0312, `字面量 \`-${e.operand.value}\` 没有任何类型约束`, e.span); return; }
          negLitRangeCheck(e, e.operand.value, expected);
          return;
        }
        if (e.op === "*") {
          // P-28（core/02 §2.3、§3.5）：显式顶层解引用。操作数先按位置求值（不加期望类型，也不触发 heap → T 的隐式脱壳判定），再由 derefOf 一处判可解引用性；
          // 节点的 ty 取内层 T，叶子上的兼容判定按 T 比较
          const ot = synth(e.operand, env);
          checkRules(e.operand, null, env);
          // `*own p` 解析为 `*(own p)`：`own p` 是消费右值而不是位置，拆盒写 `own *p`（提案 §3.1）
          if (e.operand.kind === "OwnExpr") {
            diag(E0211, "`*own p` 的操作数 `own p` 是消费右值，不是位置；拆盒写 `own *p`", e.span);
            return;
          }
          if (ot === null) {
            if (!literalOnly(e.operand)) reportUnprovable(null, e.operand, env, "`*` 操作数");
            return;
          }
          const dr = derefOf(ot, e.span, true);
          effect(() => { if (e.ty === undefined && dr !== null) (e as { ty?: TypeExpr }).ty = dr.inner; });
          return;
        }
        if (e.op === "!") {
          // 台账 D183（core/01 §1.4 第 1 条：`&&` / `||` / `!` 操作数须为 bool）：与 `&&` / `||` 同一条条件位判定（`check(…, BOOL)`）；
          // `!` 不在 @operator 白名单（声明处 E0112），没有用户算符分支
          check(e.operand, BOOL, env, "`!` 操作数");
          commitTy(e, BOOL);
          return;
        }
        const ot = valueOperand(e.operand, synth(e.operand, env), `运算符 \`${e.op}\` 操作数`);
        // 设计卡 §3.5（M2）：一元 `-` / `~` 的报码与 synth 共用 unaryOp（同一次 opCallOf 分类），按展开别名后的接收者判
        const ures = ot !== null && (e.op === "-" || e.op === "~") ? unaryOp(ot, e.op, e.span) : null;
        if (ures !== null && ures.err !== null) diag(E0339, ures.err, e.span);
        checkRules(e.operand, expected, env);
        // S5e（覆盖不变式）：`-x`、`~x` 命中用户算符时取其返回类型，内建时与操作数同型（`-0.0` 等浮点字面量取反）；
        // 失败关闭（已报 E0339）时不回填（提交阶段，没写过才写）
        effect(() => {
          if (e.ty !== undefined) return;
          const t = ures === null ? e.operand.ty
            : ures.res.k === "user" ? (ures.ty ?? undefined)
            : ures.res.k === "missing" ? undefined
            : e.operand.ty;
          if (t !== undefined) (e as { ty?: TypeExpr }).ty = t;
        });
        return;
      }
      case "OwnExpr":
        checkRules(e.inner, expected, env);
        // S5e（覆盖不变式）：`own x` 不改变类型，节点的 `ty` 取内层的（提交阶段）
        effect(() => { const t = e.inner.ty; if (t !== undefined) (e as { ty?: TypeExpr }).ty = t; });
        return;
      case "IsTestExpr":
        commitTy(e, BOOL);
        checkRules(e.target, null, env);
        {
          // 二次复验 R-B3：is 测试对象须可证（`v.foo is some(x)` 不能绑 OPAQUE 蒙混）；形态不符判 E0345
          const tt = synth(e.target, env);
          checkPattern(e.pattern, tt);
          if (tt === null && !literalOnly(e.target)) reportUnprovable(null, e.target, env, "is 测试对象");
          checkPatternShape(e.pattern, tt ?? OPAQUE);
        }
        return;
      case "BinaryExpr": {
        if (e.op === ".." || e.op === "..=") {
          const elemExpected = expected !== null && expected.kind === "TypeName" && (nomName(expected) === "Range" || nomName(expected) === "RangeInclusive")
            ? (expected.segArgs[expected.segArgs.length - 1]?.[0] ?? null)
            : expected;
          const epWant = synth(e.left, env) ?? synth(e.right, env) ?? elemExpected;
          checkRules(e.left, epWant, env);
          checkRules(e.right, epWant, env);
          if (epWant !== null && !satisfiesOrd(epWant, ctx.typeParams)) {
            diag(E0515, `区间端点类型 \`${typeHeadName(epWant)}\` 不满足 \`Ord\` 约束`, e.span);
          } else if (
            epWant === null &&
            ((e.left.kind === "LiteralExpr" && e.left.litKind === "float") ||
              (e.right.kind === "LiteralExpr" && e.right.litKind === "float"))
          ) {
            diag(E0515, `浮点类型不满足 \`Ord\` 约束，不能构造区间`, e.span);
          }
          return;
        }
        if (e.op === "&&" || e.op === "||") {
          // S1.6 B2：`p != null && g(p)` 右侧处于窄化区域
          // S5b1-5、S5e（第 11 类值位置）：`&&` / `||` 的操作数是条件位，去向 bool
          check(e.left, BOOL, env, `\`${e.op}\` 左操作数`);
          const renv = new Map(env);
          if (e.op === "&&") bindCond(e.left, renv);
          check(e.right, BOOL, renv, `\`${e.op}\` 右操作数`);
          commitTy(e, BOOL);
          return;
        }
        const lt0 = synth(e.left, env);
        const rt0 = synth(e.right, env);
        const lt = valueOperand(e.left, lt0, `运算符 \`${e.op}\` 左操作数`);
        // 设计卡 §3.3 / §3.5：用户算符经唯一入口 opCallOf，**先于**一切内建拦截（切片拼接、公共类型判定、TEMP(D169 / D172)、比较判定）——关闭 D179
        const opr = opCallOf(lt, e.op, 2, e.span);
        const rt = valueOperand(e.right, rt0, `运算符 \`${e.op}\` 右操作数`, opr.k === "user" ? (opr.params[0] ?? null) : null);
        if (opr.k === "user") {
          checkRules(e.left, lt === null ? null : (expandTypeAlias(lt) ?? lt), env);
          // 台账 D175：右操作数是算符调用的实参位（core/01 §1.4 第 1 条），按形参类型走与普通实参、复合赋值 `op=` 右值同一条兼容判定（`check`）；
          // 台账 D177：不再进公共类型判定。命中用户算符的 BinaryExpr 不写 `inst.binop`（防线 8）
          checkArgs(null, opr.params, [e.right], env, () => "算符右操作数");
          return;
        }
        if (opr.k === "declBad") {
          // 提供者签名形态非法，声明处已报 E0112，调用点不叠报
          checkRules(e.left, null, env);
          checkRules(e.right, null, env);
          return;
        }
        checkBinaryCompat(e, lt, rt, env);
        if (e.op === "+" && (lt?.kind === "TypeSlice" || rt?.kind === "TypeSlice")) {
          diag(E0339, `切片类型 \`[]T\` 不支持 \`+\` 拼接运算符`, e.span);
          checkRules(e.left, null, env);
          checkRules(e.right, null, env);
          return;
        }
        // 台账 D144（next/01 §1.2 第 1、2 条；退役 T9 / T10）：比较运算符 `==` / `!=` / `<` / `<=` / `>` / `>=` 的可用性统一判
        // `satisfiesTrait(操作数类型, "Eq" / "Ord")`，与泛型约束 `<K: Eq>` / `<K: Ord>` 同一处规则：具名类型、数组 / 切片 / 元组（按元素递归）、
        // 可空 `T?`（`Eq` 按内层、`Ord` 一律不满足，台账 D142）都走它。规范明文的例外只有浮点**标量**（`f32` / `f64` 表达式层支持 IEEE 754 比较，
        // next/01 §1.2 第 2 条“浮点数”一行），所以 `f64 < f64` 照常接受，`[2]f64 == [2]f64` 与含 `f64` 字段的结构体判等一样被拒。
        // `x == null` 的一侧是 NullExpr，不进这里（core/01 §6 第 3a 条）；用户 `@operator("==")`、类型集约束形参的逐候选判定（`allCandsSupportBinOp`）、
        // 弱柄 / 主柄的 `Eq` 各有自己的路径，保持不变
        const ltx = lt === null ? null : (expandTypeAlias(lt) ?? lt);
        const rtx = rt === null ? null : (expandTypeAlias(rt) ?? rt);
        const cmpNeed: "Eq" | "Ord" | null = e.op === "==" || e.op === "!=" ? "Eq" : e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=" ? "Ord" : null;
        const cmpOperands = cmpNeed !== null && e.left.kind !== "NullExpr" && e.right.kind !== "NullExpr";
        const ltName = ltx?.kind === "TypeName" ? nomName(ltx) : null;
        let leftBad = false; // 左操作数已报 E0339：右操作数（移位的整数要求）不再叠报
        if (ltx?.kind === "TypeName") {
          const tname = ltName!;
          // 失败关闭（防线 1、5）：用户名义类型无匹配提供者、类型形参的约束与候选集都不支持，由 opCallOf 判为 missing
          if (opr.k === "missing") {
            diag(E0339, missingOpMsg(opr, e.op, `类型 \`${tname}\` 未实现二元运算符 \`@operator("${e.op}")\``), e.span);
            leftBad = true;
          }
        }
        // TEMP(D169 / D172)：内建非数值类型与类型构造器（`[N]T`、元组、`T?`、`handle T`、`borrow T` 等）做左操作数；用户 `@operator` 已在上面返回
        if (!leftBad && BINARY_ARITH_BIT_OPS.has(e.op) && ltx !== null && builtinLacksBinaryOp(ltx, e.op)) {
          diag(E0339, `类型 \`${showType(ltx)}\` 不支持内建二元运算符 \`${e.op}\`（只对数值标量、\`bool\` 的 \`& | ^\`、\`String + String\` 和用户 \`@operator\` 开放，next/01 §1.2 第 1 条第三类）${ltx.kind === "TypeRef" && (ltx.ctor === "borrow" || ltx.ctor === "heap") ? `；内层类型有该算符时显式解引用，写 \`*a ${e.op} *b\`（P-28）` : ""}`, e.span);
          leftBad = true;
        }
        if (cmpOperands) {
          // 具名左操作数先判；左侧满足或不是具名类型时再判右侧的组合类型（右侧是具名类型的写法历来不单独判，类型不符归 E0345）
          const typeSetOk = (t: TypeExpr): boolean => {
            if (t.kind !== "TypeName") return false;
            const cs = ctx.typeParams.has(nomName(t)) ? ctx.typeParamSets.get(nomName(t)) : undefined;
            return cs !== undefined && cs.size > 0 && [...cs.values()].every((c) => candOk(c, e.op, 2, e.span));
          };
          const mentionsUnresolved = (t: TypeExpr): boolean =>
            (t.kind === "TypeName" && ctx.typeParams.has(nomName(t)) && hasUnresolvedTraitBound(nomName(t))) || typeChildren(t).some(mentionsUnresolved);
          const judge = (t: TypeExpr, named: boolean): boolean => {
            if (t.kind === "TypeName") {
              if (!named) return false;
              const tname = nomName(t);
              if (tname === "<opaque>" || tname === "Self" || typeSetOk(t)) return false;
              // 台账 D150：浮点标量显式例外——表达式层支持 IEEE 754 的 == / != / < / <= / > / >=（next/01 §1.2“浮点数”一行），虽然 f32 / f64 不满足 Eq / Ord
              if (FLOATS.has(tname)) return false;
              // 其余具名类型（含内建名义类型 Vec / SlotBuf / Range / String 等）一律走 satisfiesTrait；未解析约束的类型形参不判（Q4）
              if (ctx.typeParams.has(tname) && hasUnresolvedTraitBound(tname)) return false;
              if (satisfiesTrait(t, cmpNeed!, ctx.typeParams)) return false;
              diag(
                E0339,
                cmpNeed === "Eq"
                  ? `类型 \`${tname}\` 不满足 \`Eq\` 约束且未实现 \`impl Eq\` 或 \`@operator("==")\`${errorCmpHint(e, tname)}`
                  : `类型 \`${tname}\` 未实现 \`impl Ord\`，不支持有序比较运算符 \`${e.op}\`${errorCmpHint(e, tname)}`,
                e.span,
              );
              return true;
            }
            // D174（next/01 §2.1、P-07 附录 B.6，用户 2026-11-18 裁定）：栈 `dyn Trait` / `mut dyn Trait` 是借用胖指针，按指针 `==` 总则不提供比较（含有序比较）；
            // 两侧操作数同判（`named` 不限）。`heap dyn` / `gc dyn` 是 `TypeRef`，不在这里
            if (t.kind === "TypeDyn") {
              diag(E0339, `类型 \`${showType(t)}\` 是借用胖指针，不提供比较运算符 \`${e.op}\`（next/01 §2.1、P-07 附录 B.6 指针 \`==\` 总则）；改为比较方法返回值，例如 \`a.id() == b.id()\``, e.span);
              return true;
            }
            if (t.kind !== "TypeNullable" && t.kind !== "TypeArray" && t.kind !== "TypeSlice" && t.kind !== "TypeTuple") return false;
            if (mentionsUnresolved(t)) return false;
            if (satisfiesTrait(t, cmpNeed!, ctx.typeParams)) return false;
            const inner = t.kind === "TypeNullable" && t.inner.kind === "TypeName" ? nomName(t.inner) : "";
            const hint = inner !== "" ? errorCmpHint(e, inner) : "";
            const why =
              t.kind === "TypeNullable" && cmpNeed === "Ord"
                ? `可空类型 \`${showType(t)}\` 不满足 \`Ord\`，不支持有序比较运算符 \`${e.op}\`（next/01 §1.2 第 2 条，台账 D142：\`T?\` 一律不满足 \`Ord\`）；先判空（\`x != null\`、\`is some(v)\`）再比较内层值`
                : `类型 \`${showType(t)}\` 不满足 \`${cmpNeed}\`${t.kind === "TypeNullable" ? "（可空类型按内层 `T` 判，next/01 §1.2 第 2 条）" : "（数组 / 切片 / 元组按元素递归判，next/01 §1.2 第 2 条；浮点只有标量例外）"}，不支持运算符 \`${e.op}\`${hint}`;
            diag(E0339, why, e.span);
            return true;
          };
          // D174：左操作数是还没定型的字面量（`1 == c`）时 `ltx` 为 null，右操作数照样要判（此前整段跳过）
          if ((ltx === null || !judge(ltx, true)) && rtx !== null) judge(rtx, false);
        }
        // 台账 D168（P-28，next/01 §1.2 总则：存储 / 引用构造器类型的 == 只比较指针，比较内容要显式解引用）：guard `borrow T` / `borrow(mut) T` 不提供 == / < 等，
        // 内容比较写 `*g == *h`（`heap T` 的 == 走 valueOperand 的 E0216，修复建议同样指向 `*a == *b`）
        if (
          (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") &&
          e.left.kind !== "NullExpr" &&
          e.right.kind !== "NullExpr" &&
          lt0 !== null &&
          lt0.kind === "TypeRef" &&
          lt0.ctor === "borrow"
        ) {
          diag(E0339, `guard \`${showType(lt0)}\` 不提供比较运算符 \`${e.op}\`（指针 == 总则：存储 / 引用构造器类型只比较指针，比较内容要显式解引用）；内容比较写 \`*g ${e.op} *h\``, e.span);
        }
        if (
          (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") &&
          e.left.kind !== "NullExpr" &&
          e.right.kind !== "NullExpr" &&
          lt0 !== null &&
          lt0.kind === "TypeRef" &&
          (lt0.ctor === "handle" || lt0.ctor === "raw") &&
          // 弱柄 `handle T` 实现内建 C15 规范化 `Eq`（next/05 §1.2 第 8 条，P-20）：`==` / `!=` 合法；主柄不实现 Eq，`Ord` / `Hash` 一律禁
          !(lt0.ctor === "handle" && !lt0.params.includes("own") && (e.op === "==" || e.op === "!="))
        ) {
          diag(E0339, `类型 \`${lt0.ctor}${lt0.params.includes("own") ? "(own)" : ""} ${typeHeadName(lt0.inner)}\` 不支持比较运算符 \`${e.op}\`${lt0.ctor === "handle" && lt0.params.includes("own") ? "（主柄不实现 Eq；与弱柄判等写 owner.weak() == w）" : ""}`, e.span);
        }
        if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%" || e.op === "&" || e.op === "|" || e.op === "^") {
          // core/01 §1.1 第 2 条：已定型操作数窄于数值期望类型时拓宽到期望类型（`small + 200` 进 i16）
          const peer = lt ?? rt;
          const numericScalar = (t: TypeExpr | null): boolean => {
            const n = t === null ? null : scalarOf(t);
            return n !== null && (n in INT_RANGES || FLOATS.has(n));
          };
          const operand0 = numericScalar(peer) && numericScalar(expected) && compat(expected, peer) ? expected : peer ?? expected;
          // 一侧操作数的类型因已报的诊断（未声明名 E0347 等）定不出来时，字面量对侧不再报 E0312（级联，台账 D34）
          const operand = operand0 ?? (errReportedAt(e.left.span) || errReportedAt(e.right.span) ? OPAQUE : null);
          // B-α：运算定型宽记入注解——`a(i8) + 200` 在 i16 位按 i16 运算，gen 不再按操作数值标签猜宽
          const opScalar = scalarOf(operand);
          if (opScalar !== null) effect(() => { (e as { inst?: Inst }).inst = { ...e.inst, binop: opScalar }; });
          if (e.ty === undefined && opScalar !== null) commitTy(e, operand); // S5b1-12：字面量算术按运算定型宽
          checkRules(e.left, operand, env);
          checkRules(e.right, operand, env);
          return;
        }
        if (e.op === "<<" || e.op === ">>") {
          // 二次复验 R-B3：移位两侧操作数同样须可证（`v.foo << 2` 不能静默）
          if (lt === null) assertProvableOperand(e.left, env, `\`${e.op}\` 左操作数`);
          if (rt === null) assertProvableOperand(e.right, env, `\`${e.op}\` 右操作数`);
          // TEMP(D172)：移位右操作数须为整数（core/01 第 39 行）；左操作数已报 E0339 时不叠报
          if (!leftBad && rt !== null) {
            const rtS = expandTypeAlias(rt) ?? rt;
            const rtName = rtS.kind === "TypeName" ? nomName(rtS) : null;
            const tpCands = rtName !== null && ctx.typeParams.has(rtName) ? candHeadsOpt(ctx.typeParamSets.get(rtName)) : undefined;
            const intOperand =
              rtName !== null &&
              (rtName in INT_RANGES ||
                rtName === "<opaque>" ||
                rtName === "Self" ||
                (ctx.typeParams.has(rtName) && (hasUnresolvedTraitBound(rtName) || (tpCands !== undefined && tpCands.size > 0 && [...tpCands].every((c) => c in INT_RANGES)))));
            if (!intOperand) diag(E0345, `移位运算符 \`${e.op}\` 的右操作数须为整数类型，实得 \`${showType(rtS)}\`（core/01 §1.1）`, e.right.span);
          }
          const lhsWant = lt ?? expected;
          const rhsWant = rt ?? lhsWant;
          // B-α：移位结果宽随左操作数定型
          const lhsScalar = scalarOf(lhsWant);
          if (lhsScalar !== null) effect(() => { (e as { inst?: Inst }).inst = { ...e.inst, binop: lhsScalar }; });
          if (e.ty === undefined && lhsScalar !== null) commitTy(e, lhsWant); // S5b1-12：移位结果随左操作数
          checkRules(e.left, lhsWant, env);
          checkRules(e.right, rhsWant, env);
          const sn = lhsWant !== null ? scalarOf(lhsWant) : null;
          if (sn !== null && sn in INT_RANGES) {
            const bw = BigInt((INT_BYTES[sn] ?? 8) * 8);
            let shiftVal: bigint | null = null;
            if (e.right.kind === "LiteralExpr" && e.right.litKind === "int") {
              shiftVal = intLitValue(e.right.value);
            } else if (
              // `1 << (-1)` 与 `1 << -1` 同样是负移位量（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）；`-(1)` 不是负号字面量（core/01 §1.1，保持）
              e.right.kind === "UnaryExpr" && e.right.op === "-" &&
              e.right.operand.kind === "LiteralExpr" && !e.right.operand.grouped && e.right.operand.litKind === "int"
            ) {
              const v0 = intLitValue(e.right.operand.value);
              if (v0 !== null) shiftVal = -v0;
            }
            if (shiftVal !== null && (shiftVal < 0n || shiftVal >= bw)) {
              diag(E0313, `移位位数 \`${shiftVal}\` 超出 \`${sn}\` 位宽范围 [0, ${bw})`, e.right.span);
            }
          }
          return;
        }
        // 同上：一侧已报错，字面量对侧不再报 E0312（台账 D34）
        const operand = lt ?? rt ?? (errReportedAt(e.left.span) || errReportedAt(e.right.span) ? OPAQUE : null);
        // B-α：比较/其余运算同样按检查器定型宽记账（非标量 operand 记 null 不注解）
        const defScalar = scalarOf(operand);
        if (defScalar !== null) effect(() => { (e as { inst?: Inst }).inst = { ...e.inst, binop: defScalar }; });
        checkRules(e.left, operand, env);
        checkRules(e.right, operand, env);
        return;
      }
      case "CallExpr": {
        // next/00 §8.1：管道去糖后的调用与直接调用同一套检查（S5d，台账 T5）。唯一按管道区分的条文：
        // P-23 §2.3 第 2 条——左端未加括号的 iter fn 调用 = 惰性流源，管道解禁前报 E0109（先于 E0349）；
        // 加了括号的流源按普通实参走，报 E0349（S4 设计 §2 表第 2 处，读 grouped）
        const pipe = e.pipe;
        if (pipe !== undefined) {
          const left = e.args[pipe.leftIndex]!.value;
          if (!left.grouped && iterCallInfo(left, env) !== null) {
            diag(E0109, `\`iter fn\` 调用作 \`|>\` 惰性管道左端流源尚未解禁（deferred）`, left.span);
            checkRules(e.callee, null, env);
            for (const [i, a] of e.args.entries()) if (i !== pipe.leftIndex) checkRules(a.value, null, env);
            return;
          }
        }
        // R5c（next/00 §3.4）：`?.` 只支持字段访问，`p?.m(...)` / `p?.f(x)` 报专用码，不再落入 E0348；宿主照常检查
        // D96：左侧是 `T ! E` 的 `?.` 在入口已去糖成字段 / 方法调用（`T? ! E` 先传播成 `T?`）；走到这里的左侧是 `T?`（E0351）或类型推不出
        // （失败关闭 E0348，不猜）。左侧仍是 `T ! E` 说明入口去糖有漏——内部错误，不静默放行
        if (e.callee.kind === "OptChainExpr") {
          assertSettled(e.callee, env);
          const tt = expandTypeAlias(synth(e.callee.target, env));
          if (tt === null || tt === undefined) {
            // 直接报 E0348，不经 reportUnprovable：外部成员那条路径会按“外部例外”跳过，而这里的 `?.` 调用本身没有定型，放行会让覆盖不变式断言
            diag(E0348, `\`?.\` 的左侧类型在本位置推不出（检查器能力缺口）：给左侧加显式标注，或先判空 / 先传播再访问；检查器不猜 \`?.\` 是可空链还是传播`, e.callee.span);
          } else {
            diag(E0351, `\`?.\` 只支持字段访问，不能接调用 \`${e.callee.name}(...)\`：先判空再调`, e.callee.span);
          }
          // 宿主照常检查；实参没有形参类型可对（调用本身已拒），不另做定型，免得字面量实参级联 E0312
          checkRules(e.callee.target, null, env);
          return;
        }
        // S5e（覆盖不变式）：被调者本身是值（fn 类型字段、闭包绑定、函数值）时写它的 `ty`，所有权检查按 fn 类型取模态；
        // 方法名、静态路径探不出 fn 类型，不写（S5 设计 §3.3“非值语法位置”）
        if (!probing() && e.callee.ty === undefined) {
          const ct = expandTypeAlias(probeType(e.callee, env));
          if (ct !== null && (ct.kind === "TypeFn" || (ct.kind === "TypeRef" && ct.inner.kind === "TypeFn"))) commitTy(e.callee, ct);
        }
        if (e.callee.kind === "FieldExpr") {
          checkRules(e.callee.target, null, env);
          checkMethodOrAssocCall(e.callee, env);
          // P-23 §2.3 第 2 条：iter fn 调用非值——for 迭代源位由 ForStmt 直接处理不落此处，
          // 其余一切位置（赋值/实参/链式/裸语句/if·match 分支）统一 E0349
          if (iterCallInfo(e, env) !== null) {
            diag(E0349, `\`iter fn ${e.callee.name}\` 调用不是值，只能直接作 \`for ... in <iter-call>\` 迭代源（或 \`|>\` 左端流源）`, e.span);
          }
        } else {
          checkRules(e.callee, null, env);
        }
        const mk = memCallKind(e);
        if (mk === "take" && e.args[0]?.value !== undefined) {
          const at = synth(e.args[0].value, env);
          if (
            at !== null &&
            at.kind !== "TypeNullable" &&
            !(at.kind === "TypeName" && (nomName(at) === "<opaque>" || nomName(at) === "Self" || ctx.typeParams.has(nomName(at))))
          ) {
            diag(E0339, `\`std.mem.take\` 仅适用于可空类型 \`T?\`，当前实参类型为 \`${typeHeadName(at)}\``, e.args[0].value.span);
          }
        }
        if (e.callee.kind === "IdentExpr") {
          const fnDecl = idx.fns.get(identName(e.callee));
          if (fnDecl !== undefined && fnDecl.typeParams.length > 0) {
            const tpBoundsMap = new Map<string, readonly string[]>();
            for (const tp of fnDecl.typeParams) {
              const bs = (tp.bounds ?? [])
                .filter((b): b is TypeName => b.kind === "TypeName" && !idx.typeSets.has(nomName(b)))
                .map((b) => nomName(b));
              if (bs.length > 0) tpBoundsMap.set(tp.name, bs);
            }
            const tpCandSets = extractCandidateSets(fnDecl.typeParams, undefined, false);
            const tidParams = fnTypeidParams.get(e.callee.name);
            for (const [i, a] of e.args.entries()) {
              const pt = fnDecl.params[i]?.type ?? null;
              if (pt?.kind === "TypeName" && pt.path.length === 1) {
                const tpName = pt.path[0];
                const reqSet = tpCandSets.get(tpName);
                const reqBounds = tpBoundsMap.get(tpName);
                if (reqSet !== undefined || reqBounds !== undefined) {
                  const at = synth(a.value, env) ?? inferLiteralTargetType(a.value);
                  if (at !== null) {
                    if (reqSet !== undefined && !satisfiesCandidateSet(at, reqSet, ctx.typeParamSets)) {
                      diag(
                        E0515,
                        `泛型调用 \`${e.callee.name}\` 的实参类型 \`${typeHeadName(at)}\` 不在形参 \`${tpName}\` 的候选类型集内`,
                        a.value.span,
                      );
                    }
                    if (reqBounds !== undefined) {
                      for (const bName of reqBounds) {
                        if (!satisfiesTrait(at, bName, ctx.typeParams)) {
                          diag(E0515, `泛型调用 \`${e.callee.name}\` 的实参类型 \`${typeHeadName(at)}\` 不满足形参 \`${tpName}: ${bName}\` 约束`, a.value.span);
                        }
                      }
                    }
                  }
                }
                if (tidParams?.has(tpName)) {
                  const at = synth(a.value, env);
                  if (at !== null && (isViewType(predIx, at) === "yes" || containsBrand(at, idx.typeQueryContext))) {
                    diag(E0340, `泛型函数 \`${e.callee.name}\` 内含 \`typeid<${tpName}>()\`，禁止以视图类型或含 ~brand 类型 \`${typeHeadName(at)}\` 实例化`, a.value.span);
                  }
                }
              }
            }
          }
        }
        const sig = sigOf(e, env, expected);
        // next/00 §1.5.1：显式实参个数须等于被调自身声明的类型形参与常量形参总数，
        // 非泛型被调（普通函数/方法、闭包值）按形参 0 个处理；诊断提示两个比较的括号写法
        if ((e.typeArgs?.length ?? 0) > 0) {
          const arity = genericArityOf(e, env);
          if (arity !== null && arity !== e.typeArgs!.length && !errReportedAt(e.span)) {
            diag(E0346, `显式泛型实参 ${e.typeArgs!.length} 个，被调声明的类型形参与常量形参共 ${arity} 个；` +
              `若本意是两个比较，给任一个比较加括号：\`t((a < b), c > (d))\``, e.span);
          }
        }
        if (e.callee.kind === "IdentExpr" && env.has(e.callee.name) && fnTypeOfBinding(env.get(e.callee.name)) === null) {
          const lt = expandTypeAlias(env.get(e.callee.name) ?? null);
          // 局部绑定确知不是函数（类型形参与未知名字不报）
          if (lt !== null && (lt.kind !== "TypeName" || knownName(nomName(lt))) && lt.kind !== "TypeDyn") {
            const parenHint = (e.typeArgs?.length ?? 0) > 0
              ? `；若本意是两个比较，给任一个比较加括号：\`t((a < b), c > (d))\``
              : "";
            diag(E0345, `\`${e.callee.name}\` 的类型是 \`${showType(lt)}\`，不能调用${parenHint}`, e.span);
          }
        } else if (
          e.callee.kind === "IdentExpr" && !env.has(e.callee.name) && !idx.fns.has(identName(e.callee)) &&
          !BUILTIN_FUNCS.has(e.callee.name) && typeNameCallee(e.callee.name) && !errReportedAt(e.span)
        ) {
          // 二次复验：语句位调用类型名（`u64(x);`）同样判类型错误——类型不在值命名空间
          diag(E0345, `\`${e.callee.name}\` 是类型名不是函数，类型构造写 \`${e.callee.name} { … }\`、标量转换写 \`.as<${e.callee.name}>()\``, e.span);
        }
        // 未解析被调：实参位置有形式类型约束（不可见），不报 E0312
        if (sig !== null && (userCallee(e, env) || (e.callee.kind === "IdentExpr" && e.callee.name === "assert")) && e.args.length !== sig.params.length) {
          diag(E0346, `调用实参 ${e.args.length} 个，签名要求 ${sig.params.length} 个`, e.span);
        }
        checkArgs(e, sig === null ? null : sig.params, e.args.map((a) => a.value), env);
        return;
      }
      case "ConstructExpr": {
        checkConstruct(e, env, newStackOperand === e);
        const h = e.head;
        // B5：长度表达式内的构造（如 [n]u8 字面量）同样走完整检查——
        // 嵌套构造的 newStackOperand !== e，动态长度按 E0344 拦。
        // 数组长度是常量求值位（E0344；`const N: usize` 作长度合法，语料 E0344-P1），不是兼容位：只按 isize 给字面量定型
        if (h.kind === "ArrayHead") checkRules(h.len, ISIZE, env);
        if (e.init.kind === "PosInits") {
          const want = h.kind === "ScalarHead"
            ? { kind: "TypeName", path: [h.name], segArgs: [[]], span: h.span } as TypeName
            : h.kind === "ArrayHead" ? h.elem : OPAQUE;
          for (const a of e.init.items) {
            // S5b1-5（第 8 类值位置）：位置初始化项走 check（OPAQUE 自退同旧闸）
            check(a, want, env, "构造初始化项");
          }
        } else if (e.init.kind === "FieldInits") {
          const resolvedHead = h.kind === "RecordHead" ? expandTypeAlias(h.type) : null;
          const headTy = resolvedHead?.kind === "TypeName" ? resolvedHead : (h.kind === "RecordHead" ? h.type : null);
          const st = headTy !== null ? idx.structs.get(nomName(headTy)) : undefined;
          const stBoundsMap = new Map<string, readonly string[]>();
          for (const tp of st?.typeParams ?? []) {
            const bs = (tp.bounds ?? [])
              .filter((b): b is TypeName => b.kind === "TypeName" && !idx.typeSets.has(nomName(b)))
              .map((b) => nomName(b));
            if (bs.length > 0) stBoundsMap.set(tp.name, bs);
          }
          const stCandSets = st ? extractCandidateSets(st.typeParams, undefined, false) : new Map<string, CandSet>();
          // R3-B2：构造头实参逐形参求解——头写出的实参 → 标注位实参 → 按字段声明类型与初值类型统一推导（`A { d: b }` 推 `N:=3`）
          const ctorArgs: (TypeExpr | undefined)[] | null = (() => {
            if (!st || st.typeParams.length === 0) return null;
            const headArgs = headTy?.segArgs[headTy.segArgs.length - 1] ?? [];
            const expArgs = (expected?.kind === "TypeName" && nomName(expected) === st.name)
              ? (expected.segArgs[expected.segArgs.length - 1] ?? [])
              : [];
            const out: (TypeExpr | undefined)[] = st.typeParams.map((_, i) => headArgs[i] ?? expArgs[i]);
            if (e.init.kind !== "FieldInits") return out;
            for (let ti = 0; ti < st.typeParams.length; ti++) {
              if (out[ti] !== undefined) continue;
              const tp = st.typeParams[ti]!;
              for (const fi of e.init.items) {
                if (!fi.value) continue;
                const rf = st.members.find((m) => m.kind === "FieldDecl" && m.name === fi.name);
                const rfTy = rf?.kind === "FieldDecl" ? rf.type : null;
                if (rfTy === null) continue;
                const vt = expandTypeAlias(synth(fi.value, env) ?? inferLiteralTargetType(fi.value));
                if (rfTy.kind === "TypeName" && rfTy.path.length === 1 && rfTy.path[0] === tp.name && vt !== null) {
                  out[ti] = vt;
                  break;
                }
                if (tp.isConst && rfTy.kind === "TypeArray" && rfTy.lenExpr?.kind === "IdentExpr"
                  && rfTy.lenExpr.name === tp.name && vt?.kind === "TypeArray") {
                  const lenE = vt.lenExpr
                    ?? (vt.len !== "" ? ({ kind: "LiteralExpr", litKind: "int", value: vt.len, span: fi.value.span } as unknown as Expr) : null);
                  if (lenE !== null) {
                    out[ti] = { kind: "TypeConstArg", expr: lenE, span: fi.value.span } as TypeExpr;
                    break;
                  }
                }
              }
            }
            return out;
          })();
          // R5-B4（§10.7 第 2 项）：记录变体字段类型同样按统一实例化——`O.R { v: true }` 进 `O<i64>`
          // 由期望类型/头实参/字段初值推出属主实参并代入字段声明类型，不再透传裸 `T`
          const vInfo = st === undefined && h.kind === "RecordHead" && headTy !== null ? variantOf(headTy) : null;
          const vOwnerTps = vInfo?.owner.kind === "EnumDecl" ? vInfo.owner.typeParams : [];
          const variantArgs: readonly TypeExpr[] | null = (() => {
            if (vInfo === null || vInfo === undefined || vOwnerTps.length === 0) return null;
            const payload = vInfo.variant.recordPayload ?? [];
            const ownerPat: TypeExpr = {
              kind: "TypeName", path: [vInfo.ownerName],
              segArgs: [vOwnerTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))],
              span: e.span,
            } as TypeExpr;
            const headArgs = headTy?.segArgs[headTy.segArgs.length - 1] ?? [];
            return instantiateSig(
              e.span, `${vInfo.ownerName}.${vInfo.variant.name}`, vOwnerTps,
              headArgs.length > 0 ? headArgs : undefined,
              payload.map((f) => f.type),
              e.init.kind === "FieldInits"
                ? e.init.items.map((fi) => fi.value !== null
                    ? (expandTypeAlias(synth(fi.value!, env) ?? inferLiteralTargetType(fi.value!)) ?? null)
                    : null)
                : [],
              ownerPat, expected,
            );
          })();
          // R7-B2：泛型构造的属主实参 → 值的实例字典（rt.rec/rt.enumv）
          if (st !== undefined && st.typeParams.length > 0 && ctorArgs !== null) {
            const filled = ctorArgs.map((a, i) =>
              a ?? ({ kind: "TypeName", path: [st.typeParams[i]!.name], segArgs: [[]], span: e.span } as TypeExpr));
            noteCtor(e, filled, [...instUndet], expected);
          }
          if (variantArgs !== null) noteCtor(e, variantArgs, notePh(variantArgs, vOwnerTps), expected);
          const fieldType = (name: string): TypeExpr | null => {
            if (h.kind !== "RecordHead" || headTy === null) return null;
            if (st) {
              const f = st.members.find((m) => m.kind === "FieldDecl" && m.name === name);
              if (f?.kind === "FieldDecl") {
                const rawFt = f.type;
                if (rawFt.kind === "TypeName" && rawFt.path.length === 1) {
                  const ti = st.typeParams.findIndex((tp) => tp.name === rawFt.path[0]);
                  if (ti >= 0) {
                    // 推不出实参时回落形参自身类型（`d: T` 仍为 `T`），保持 fail-closed 而非 OPAQUE 放行
                    return ctorArgs?.[ti]
                      ?? ({ kind: "TypeName", path: [st.typeParams[ti]!.name], segArgs: [[]], span: rawFt.span } as TypeExpr);
                  }
                }
                // 二次复验 R-B2：非裸名字段类型（`[N]u8` 等）也要按实例实参替换——const 形参经 lenExpr 换名
                // R3-B2：省略实参的构造头按 ctorArgs 推导结果替换（`A { d: b }` 的 `d` 期望 `[3]u8`）
                const subst = ctorArgs?.map((a, i) => a ?? ({ kind: "TypeName", path: [st.typeParams[i]!.name], segArgs: [[]], span: f.type.span } as TypeExpr));
                return st.typeParams.length > 0 && subst !== null && subst !== undefined
                  ? substTypeParams(rawFt, st.typeParams, subst)
                  : rawFt;
              }
              return null;
            }
            const f = vInfo?.variant.recordPayload?.find((x) => x.name === name);
            return variantArgs !== null && f !== undefined && vOwnerTps.length > 0
              ? substTypeParams(f.type, vOwnerTps, variantArgs)
              : f?.type ?? null;
          };
          // 字段类型不可见（头未解析或字段未知，E0315/E0314 已按其码报出）→ OPAQUE 不连坐 E0312
          const checkedBounds = new Set<string>();
          for (const fi of e.init.items) {
            if (!fi.value) continue;
            const ft = fieldType(fi.name);
            if (st && (stBoundsMap.size > 0 || stCandSets.size > 0)) {
              const fDecl = st.members.find((m) => m.kind === "FieldDecl" && m.name === fi.name);
              if (fDecl?.kind === "FieldDecl" && fDecl.type.kind === "TypeName") {
                const tpName = fDecl.type.path[0];
                const reqSet = stCandSets.get(tpName);
                const reqBounds = stBoundsMap.get(tpName);
                if ((reqSet !== undefined || reqBounds !== undefined) && !checkedBounds.has(tpName)) {
                  const valTy = synth(fi.value, env) ?? inferLiteralTargetType(fi.value) ?? ft;
                  if (valTy !== null) {
                    if (reqSet !== undefined && !satisfiesCandidateSet(valTy, reqSet, ctx.typeParamSets)) {
                      diag(E0515, `\`${st.name}\` 构造字段 \`${fi.name}\` 的类型 \`${typeHeadName(valTy)}\` 不在形参 \`${tpName}\` 的候选类型集内`, fi.value.span);
                      checkedBounds.add(tpName);
                    }
                    for (const bName of reqBounds ?? []) {
                      if (!satisfiesTrait(valTy, bName, ctx.typeParams)) {
                        diag(E0515, `\`${st.name}\` 构造字段 \`${fi.name}\` 的类型 \`${typeHeadName(valTy)}\` 不满足 \`${bName}\` 约束`, fi.value.span);
                        checkedBounds.add(tpName);
                      }
                    }
                  }
                }
              }
            }
            // S5b1-5（第 8 类值位置）：构造字段初值走 check（OPAQUE 自退同旧闸）
            check(fi.value, ft ?? OPAQUE, env, `字段 ${fi.name}`);
          }
        } else if (e.init.kind === "FillInit") {
          const want = h.kind === "ArrayHead" ? h.elem
            : h.kind === "RecordHead"
              ? (idx.structs.get(nomName(h.type))?.members.find((m) => m.kind === "FieldDecl" && m.name === "fill") as { type: TypeExpr } | undefined)?.type
                ?? variantOf(h.type)?.variant.recordPayload?.find((x) => x.name === "fill")?.type
                ?? OPAQUE
              : OPAQUE;
          // S5b1-5（第 8 类值位置）：填充值走 check——fill 与初始化项同权（S2.1 验收 B4）
          check(e.init.value, want, env, "填充值");
        }
        return;
      }
      case "NewExpr": {
        if (e.head.recovery || e.head.ctor === "borrow" || e.head.ctor === "raw") {
          diag(E0307, `\`new ${e.head.ctor}\` 不是可构造头`, e.head.span);
        }
        // S2.1：`new(...)` 选项白名单（E0308）——当前只有 shared 头接受 level: u16（next/02 §6.4）
        for (const o of e.options) {
          if (e.head.ctor === "shared" && o.name === "level") {
            // S5b1-5（第 9 类值位置）：new 选项值走 check——u16 位
            check(o.value, { kind: "TypeName", path: ["u16"], segArgs: [[]], span: o.span } as TypeName, env, "`new` 选项 level");
          } else {
            diag(E0308, `\`new(...)\` 的选项 \`${o.name}\` 不被 \`${e.head.ctor}\` 头接受（当前只有 shared 接受 \`level\`）`, o.span);
          }
        }
        // S2.1：`new stack` 契约（next/07 §2 第 5 条）：操作数形态 E0309、元素平凡性 E0310、定长警告 W0303
        if (e.head.ctor === "stack") {
          const op = e.operand;
          if (op.kind !== "ConstructExpr" || op.head.kind !== "ArrayHead" || op.init.kind !== "FillInit") {
            diag(E0309, `\`new stack\` 的唯一合法操作数是 \`[n]T { fill: v }\``, op.span);
          } else {
            const elem = op.head.elem;
            const plainIx = { ...predIx, typeParams: ctx.typeParams };
            if (!(trivialCopyType(plainIx, elem) === "yes" && isViewType(plainIx, elem) === "no")) {
              diag(E0310, `\`new stack\` 元素类型 \`${typeHeadName(elem)}\` 需要析构或含视图`, op.head.span);
            }
            // 验收 B1：长度须为 isize（用户裁定 2026-11-02；64 位上 i64 等价放行，
            // u8 / u64 / f64 / bool / str 均报 E0345）
            leafCompat(ISIZE, op.head.len, env, "`new stack` 的长度");
            const lenIsConst =
              (op.head.len.kind === "LiteralExpr" && op.head.len.litKind === "int") ||
              (op.head.len.kind === "TypeQueryExpr" &&
                evalConstTypeQuery(op.head.len, idx.typeQueryContext, new Set(ctx.typeParams.keys())) !== null) ||
              // 验收 Minor4：`const N: isize` 泛型形参是编译期常量
              (op.head.len.kind === "IdentExpr" && ctx.constParams.has(op.head.len.name)) ||
              ((): boolean => {
                const cv = evalConstVal(op.head.len, ISIZE, new Set(), ctx.constParams, false);
                return cv !== null && cv.kind === "int";
              })();
            if (lenIsConst) {
              diag(W0303, `\`new stack\` 的长度是编译期常量，改写 \`var buf = [n]T { fill: v }\``, op.head.len.span);
            }
          }
        }
        // S1.3：heap fn 擦除入口——借用/mut 捕获不得进入堆闭包（§4.3 heap fn 行 R）
        // `new heap (fn[k]() => k)` 与不加括号同样检查捕获（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）
        if (e.head.ctor === "heap" && e.operand.kind === "ClosureExpr") {
          for (const c of e.operand.captures) {
            if (c.mode !== "own" && c.mode !== "copy") {
              diag(E0205, `\`new heap fn\` 的捕获 \`${c.name}\` 是借用捕获；堆闭包只允许 own/copy 捕获`, c.span);
            }
          }
        }
        // next/05 §5.3（非树宿主）：句柄载荷（`new handle T` 的 `T`）须 ¬TreeOnly——含 guard 的类型不能进句柄表，报 E0335（`@safe` 不豁免）
        if (e.head.ctor === "handle") {
          const opnd = e.operand.kind === "OwnExpr" ? e.operand.inner : e.operand;
          const pt = synth(opnd, env);
          if (pt !== null && treeOnlyType(predIx, pt) === "yes") {
            diag(E0335, `\`${showType(pt)}\` 含 \`TreeOnly\` 值（guard 等），不能作句柄载荷（句柄表不是树形存储，next/05 §5.3）`, e.span);
          }
        }
        if (e.head.ctor === "heap") {
          const opnd = e.operand.kind === "OwnExpr" ? e.operand.inner : e.operand;
          const t = synth(opnd, env);
          if (t !== null && t.kind === "TypeRef" && t.ctor === "heap") {
            diag(E0306, `\`new heap${e.operand.kind === "OwnExpr" ? " own" : ""}\` 的操作数已是 \`heap T\`（冗余装箱）`, e.span);
          }
        }
        const prevInNew = newStackOperand;
        // B5：仅 `new stack` 的最外层数组头允许动态长度（next/07 §2 第 5 条）
        newStackOperand = e.head.ctor === "stack" ? e.operand : null;
        // S5e（覆盖不变式）：`new stack` 的操作数 `[n]T { fill: v }` 定型为长度由 `n` 给出的 `[n]T`（next/07 §2）
        if (e.head.ctor === "stack" && e.operand.kind === "ConstructExpr" && e.operand.head.kind === "ArrayHead") {
          const h = e.operand.head;
          commitTy(e.operand, { kind: "TypeArray", len: "", lenExpr: h.len, elem: h.elem, span: e.operand.span } as TypeExpr);
        }
        // S5b1-6：new 操作数走 check——现行无 compat（gate=false，want 只驱动字面量定向）
        // 兼容判定在 `new` 节点上对 `heap T` 做；操作数只按 `T` 给字面量定型
        checkRules(e.operand, expected?.kind === "TypeRef" ? expected.inner : null, env);
        newStackOperand = prevInNew;
        return;
      }
      case "ClosureExpr": {
        for (const c of e.captures) if (c.init) checkRules(c.init, null, env);
        // D105：闭包体的环境是外层 env 的副本（closureBodyEnv），闭包里的一切绑定不泄漏到外层
        const cenv = closureBodyEnv(e, env);
        checkGuardParamModes(e.params);
        const saved = ctx;
        const savedActiveSets = activeCandidateSets;
        ctx = {
          ret: e.ret?.type ?? null,
          retError: e.ret?.error ?? undefined,
          nullableRet: e.ret === null || e.ret === undefined ? "unknown" : nullableRetOf(e.ret.type),
          typeParams: saved.typeParams,
          typeParamSets: saved.typeParamSets,
          constParams: saved.constParams,
        };
        activeCandidateSets = ctx.typeParamSets;
        if (e.body.kind === "Block") {
          // R6-F1：块体即多行闭包，全出口须显式 return；单行简写为 `=> expr` 表达式体（S1.1 验收 B3，撤销尾值块豁免）
          if (e.ret !== null && scalarOf(e.ret.type) !== "void") checkReturnExits("闭包", e.ret.type, e.body, e.span, cenv, false);
          blockLits(e.body, e.ret?.type ?? null, cenv);
        } else {
          // S5b1-5（第 6 类值位置）：箭头体，去向是闭包返回类型
          check(
            e.body,
            e.ret !== null && e.ret !== undefined && e.ret.error !== null
              ? ({ kind: "TypeResult", ok: e.ret.type, error: e.ret.error, span: e.span } as TypeExpr)
              : e.ret?.type ?? null,
            cenv,
            "闭包返回值",
          );
        }
        ctx = saved;
        activeCandidateSets = savedActiveSets;
        return;
      }
      case "IndexExpr": {
        checkRules(e.target, null, env);
        const bt0 = synth(e.target, env);
        const bt = bt0?.kind === "TypeRef" && bt0.ctor === "heap" ? bt0.inner : bt0;
        if (bt?.kind === "TypeName") {
          const tname = nomName(bt);
          // 设计卡 §3.5：用户 `[]` 经唯一入口 opCallOf
          const ir = opCallOf(bt, "[]", 2, e.span);
          if (ir.k === "user") {
            // S5e：用户 `[]` 算符的下标是算符调用的实参（S5 设计 §4 表第 5 类，core/01 §1.4 第 1 条），与 `[]=`（D32）同样
            // 走 check：兼容判定、定型都在这里
            checkArgs(null, ir.params, [e.index], env, () => "下标算符的实参");
            return;
          }
          if (ir.k === "declBad") {
            checkRules(e.index, null, env);
            return;
          }
          const builtinIndexable =
            tname === "Vec" ||
            tname === "SlotBuf" ||
            tname === "String" ||
            tname === "str" ||
            tname === "literal" ||
            tname === "<opaque>" ||
            tname === "Self";
          // 失败关闭（防线 1）：用户名义类型 / 类型形参无提供者由 opCallOf 判为 missing；其余内建宿主沿用内建规则
          if (ir.k === "missing") {
            // 失败关闭（防线 1）：只报 E0339，下标不再按内建容器的 isize 规则判（不是内建容器，不叠报）
            diag(E0339, missingOpMsg(ir, "[]", `类型 \`${tname}\` 未实现下标读取运算符 \`@operator("[]")\``), e.span);
            checkRules(e.index, null, env);
            return;
          }
          if (ir.k === "builtin" && !builtinIndexable && BUILTIN_HOSTS.has(tname)) {
            diag(E0339, `类型 \`${tname}\` 未实现下标读取运算符 \`@operator("[]")\``, e.span);
          }
        }
        // S2.1b-3 复验 B2：下标位置按 isize 域（P-22 §4 裁定 3——u8/u32 等要写 `.as<isize>()`）
        checkIndexExpr(e.index, env);
        return;
      }
      case "FieldExpr": {
        checkRules(e.target, null, env);
        checkFieldAccess(e, env);
        // R8：泛型枚举的单元变体 `O.N` 同样按期望类型记 ctorInst——
        // 值须携带实例字典，运行期模式分派才能取回 impl 层形参
        const ceHost = e.kind === "FieldExpr" ? hostNameOf(e.target) : null;
        const v = ceHost !== null && idx.enums.has(ceHost)
          ? idx.variants.get(`${ceHost}.${e.name}`)
          : undefined;
        const vTps = v !== undefined && v.owner.kind === "EnumDecl" ? v.owner.typeParams : [];
        const exp = expandTypeAlias(expected);
        if (v !== undefined && vTps.length > 0 && exp !== null && exp.kind === "TypeName") {
          const eargs = exp.segArgs[exp.segArgs.length - 1] ?? [];
          if (eargs.length === vTps.length) noteCtor(e, eargs, notePh(eargs, vTps), expected);
        }
        return;
      }
      case "OptChainExpr": {
        assertSettled(e, env);
        checkRules(e.target, null, env); checkFieldAccess(e, env); return;
      }
      case "DivergeExpr":
        // S5e（S5 设计 §4 表第 6 类，覆盖不变式）：`x ?? return e` 的 `e` 与 `return` 语句同一去向——函数的返回类型 `T ! E`
        if (e.form === "return" && e.value !== null) {
          check(
            e.value,
            ctx.ret !== null && ctx.retError !== undefined
              ? ({ kind: "TypeResult", ok: ctx.ret, error: ctx.retError, span: e.span } as TypeExpr)
              : ctx.ret,
            env,
            "返回值",
          );
        }
        commitTy(e, { kind: "TypeName", path: ["never"], segArgs: [[]], span: e.span } as TypeExpr);
        return;
      case "PropagateExpr": {
        const innerWant = expected !== null
          ? ({
              kind: "TypeResult",
              ok: expected,
              error: { kind: "ErrorAny", explicit: false, span: expected.span },
              span: expected.span,
            } as TypeExpr)
          : null;
        checkRules(e.inner, innerWant === null ? expected : expected, env);
        const it = synth(e.inner, env);
        const ix = it === null ? null : expandTypeAlias(it) ?? it;
        if (ix?.kind === "TypeResult") checkErrorChannel("`expr?`", errorNamesOf(ix.error), e.span);
        // D90（core/04 §4）：作用于 `T?` 的 `expr?` 在 null 时以 null 提前返回，当前函数 / 闭包的返回类型须可空
        if (ix?.kind === "TypeNullable" && ctx.nullableRet === "no") {
          diag(E0345, `\`expr?\` 作用于可空值，null 时以 null 提前返回，但当前函数的返回类型不可空（返回类型须是 \`T?\`）`, e.span);
        }
        return;
      }
      case "TupleExpr": case "ArrayLitExpr": {
        {
          // S5b1-12：期望类型是同形的元组 / 定长数组时就是它，否则探出自然型
          const shaped = expected !== null &&
            ((e.kind === "TupleExpr" && expected.kind === "TypeTuple" && expected.items.length === e.items.length) ||
              (e.kind === "ArrayLitExpr" && expected.kind === "TypeArray"));
          commitValueTy(e, shaped ? expected : null, env);
        }
        // 元素期望：元组逐项 / 数组取元素类型 / 其余位置不可见（不报 E0312）
        const wants: readonly (TypeExpr | null)[] = expected === null
          ? e.items.map(() => null)
          : expected.kind === "TypeTuple"
            ? expected.items.map((t) => t as TypeExpr | null)
            : e.items.map(() => elemOf(expected) ?? OPAQUE);
        for (const [i, it] of e.items.entries()) {
          const w = wants[i] ?? OPAQUE;
          checkRules(it, w, env);
        }
        return;
      }
      case "AwaitExpr": checkRules(e.inner, null, env); return;
      default: {
        for (const [key, val] of Object.entries(e as unknown as Record<string, unknown>)) {
          if (NON_CHILD_KEYS.has(key)) continue;
          if (val === null || typeof val !== "object") continue;
          for (const item of Array.isArray(val) ? val : [val]) {
            if (typeof (item as { kind?: string }).kind === "string" && EXPR_KINDS.has((item as { kind: string }).kind)) {
              checkRules(item as Expr, null, env);
            }
          }
        }
        return;
      }
    }
  }

  /**
   * 壳的成功侧（`catch` 的被检式剥 `! E` 或 `?`，`??` 左侧只剥 `?`）进同一个去向：与其他叶子同一套——擦除校验在叶子上，
   * 转换链记在成功侧表达式上（链作用于剥出来的值，下游按它计算擦除边，P-25 DO-1）
   */
  function unwrapCompat(x: Expr, form: Shell["form"], want: TypeExpr, env: ReadonlyMap<string, TypeExpr>, where: string): void {
    const it = expandTypeAlias(synth(x, env));
    const ok = it?.kind === "TypeNullable" ? it.inner : form === "catch" && it?.kind === "TypeResult" ? it.ok : it;
    if (ok === null || ok === undefined) {
      if (form === "catch" || !literalOnly(x)) reportUnprovable(want, x, env, where);
      return;
    }
    checkErasureLeaf(want, x, ok);
    noteCompat(compatCo(want, ok), x, want, ok, where);
  }

  /**
   * S5b3-2：壳的规则检查（S5e 起也是 check 的壳分支：兼容位上各臂走 checkNode）。头部按构造各自的去向：`if` 的条件进 `bool`；
   * `match` 的被匹配值不给期望类型（core/01 §1.1 第 ⑦ 条：模式受被测式类型约束），另查穷尽与模式形状；
   * `catch` 的被检式按期望类型定型；`??` 的左侧是“可空的 want”（`null ?? p` 合法），没有 want 时取左侧自身类型。
   * 各臂按臂的作用域（条件窄化、模式绑定、catch 绑定名）检查，块臂的语句在真实作用域里逐条检查。
   */
  function checkShellRules(e: Expr, sh: Shell, expected0: TypeExpr | null, env: Map<string, TypeExpr>, where?: string): void {
    // S5e（单趟 check）：从 check 进入时带 `where`，`expected0` 是原始去向（可能是 `T ! E`）；规则一侧与 checkRules 入口同口径剥 `! E`。
    // 是兼容位时各臂走 checkNode（规则 + 兼容一趟完成），缺 else、无尾值块臂、成功侧的兼容判定也在这里（原 assertCompat 的壳分支）
    const want = where !== undefined ? expected0 : null;
    const expected = where !== undefined ? okWant(expected0) : expected0;
    const unified = where !== undefined && compatOn(want, e, env);
    const voidOk = (w: TypeExpr | null): boolean => {
      const x = expandTypeAlias(w);
      return x !== null && x.kind === "TypeName" && (nomName(x) === "void" || nomName(x) === "<opaque>");
    };
    commitValueTy(e, expected, env);
    let st: TypeExpr = OPAQUE;
    let armWant: TypeExpr | null = expected;
    if (sh.scrutinee !== null) {
      checkRules(sh.scrutinee, null, env);
      checkExhaustive(e as MatchExpr, env);
      // 二次复验 R-B3：语句位 match 的被匹配值同样须可证（`match v.foo` 不能绑 OPAQUE 蒙混）
      const st0 = synth(sh.scrutinee, env);
      if (st0 === null && !literalOnly(sh.scrutinee)) reportUnprovable(null, sh.scrutinee, env, "match 被匹配值");
      st = st0 ?? OPAQUE;
    }
    for (const a of sh.arms) {
      if (a.kind === "missing") {
        if (unified && !voidOk(want)) {
          diag(E0345, `${where}：值位 \`if\` 缺少 else 分支，false 侧按 void 进入 \`${showType(want!)}\` 位置`, e.span);
        }
        continue;
      }
      if (a.kind === "unwrap") {
        if (unified) unwrapCompat(a.expr, sh.form, want!, env, where!);
        if (sh.form === "catch") {
          checkRules(a.expr, expected, env);
          // S5e（覆盖不变式）：值被丢弃的 catch（语句位）——被检式按值被丢弃的位置定型
          if (expected === null && !probing()) commitDiscardedTy(a.expr, env);
        } else {
          // S2.1b-3 复验：`a ?? b` 的左位是「可空的 want」、右位是 want——左操作数不能直接吃 want（`null ?? p` 合法）
          const lt = synth(a.expr, env);
          const nullWant: TypeExpr | null =
            expected !== null
              ? ({ kind: "TypeNullable", inner: expected, span: a.expr.span } as TypeExpr)
              : (lt !== null && lt !== undefined ? lt : null);
          checkRules(a.expr, nullWant, env);
          armWant = expected ?? (lt?.kind === "TypeNullable" ? lt.inner : lt);
        }
        continue;
      }
      const aenv = new Map(env);
      if (a.scope.kind === "cond") {
        // S5b1-5（第 11 类值位置）：if 的条件位，去向 bool；then 臂在条件窄化后的作用域里
        check(a.scope.cond, BOOL, env, "if 条件");
        bindCond(a.scope.cond, aenv);
      }
      else if (a.scope.kind === "pattern") {
        checkPattern(a.scope.pattern, st);
        checkPatternShape(a.scope.pattern, st, 0, sh.form === "match");
        bindPattern(a.scope.pattern, st, aenv);
      } else if (a.scope.kind === "catch" && a.scope.binder !== null) {
        // S5e：catch 绑定名的类型与 armScopeEnv 同一个求法（catchBinderTy），兼容判定与规则检查看到同一个错误类型
        const bt = catchBinderTy(a.scope.inner, env, e.span);
        aenv.set(a.scope.binder, bt);
        // S2.1b-4 第 2 步（台账 D44）：绑定名类型写到 Core 节点，借用检查读它
        const catchNode = a.scope.node;
        effect(() => { (catchNode as { binderTy?: TypeExpr }).binderTy = normalizeTy(bt) ?? bt; });
      }
      // S5b1-5（第 11 类值位置）：match 臂守卫按条件位判 bool（core/01 §1.4 第 1 条「条件」）
      if (a.scope.kind === "pattern" && a.scope.guard !== null) check(a.scope.guard, BOOL, aenv, "match 守卫");
      // 作用域照原 checkRules：外层作用域的臂（if 的 else、`??` 右侧）与无绑定名的 catch 体直接用外层 env，其余用副本
      const useEnv0 = a.scope.kind === "outer" || (a.scope.kind === "catch" && a.scope.binder === null) ? env : aenv;
      // D105：块臂的块内绑定写进副本（外层作用域的臂——if 的 else、无绑定名的 catch 体——此前直接用外层 env）
      const useEnv = a.kind === "block" ? new Map(useEnv0) : useEnv0;
      if (unified) {
        if (a.kind === "block") {
          for (const st of a.block.stmts) stmtCheck(st, useEnv);
          if (a.block.tail !== null) checkNode(a.block.tail, want, useEnv, where!);
          else if (!blockDiverges(a.block, useEnv) && !voidOk(want)) {
            diag(E0345, `${where}：分支块没有尾值，void 不能进入 \`${showType(want!)}\` 位置`, a.block.span);
          }
        } else checkNode(a.expr, want, useEnv, where!);
        continue;
      }
      if (a.kind === "block") blockLits(a.block, armWant, useEnv);
      else {
        checkRules(a.expr, armWant, useEnv);
        // S5e（覆盖不变式）：语句位壳的表达式臂（`match x { P -> f(y) }`）值被丢弃，按丢弃位置定型
        if (armWant === null && !probing()) {
          commitDiscardedTy(a.expr, useEnv);
          warnDiscardedDeref(a.expr);
        }
      }
    }
  }

  /**
   * S5b1-12（覆盖不变式）：值被丢弃的位置（表达式语句、没有期望类型的块尾）：壳记 `void`
   * （S5 设计 §3.3“无 else 的语句级 if，ty 写 void”），其余节点经 synth 定型，`void` 调用记 `void`。
   */
  const commitDiscardedTy = (x: Expr, env: ReadonlyMap<string, TypeExpr>): void => {
    if (x.ty !== undefined) return;
    if (shellOf(x) !== null) { commitTy(x, nameTy("void", x.span)); return; }
    if (synth(x, env) === null && x.kind === "CallExpr") {
      const sg = sigOf(x, env);
      if (sg !== null && sg.ret === null) commitTy(x, nameTy("void", x.span));
      // S5e（S5 设计 §3.3 候选 B，台账 D13）：语句位的外部成员调用没有期望类型——`import c` 调用定为 `void`，
      // 其余（未装载的包等）定为 `<ext_opaque>`，同样记来源（S5a 验收确认项 1 第 3 条）
      else if (sg === null && probeRef(x, env) === "external") {
        commitExtOpaque(x, extSourceOf(x) === "import_c" ? nameTy("void", x.span) : extOpaqueTy(x));
      }
    }
  };
  const blockLits = (b: Block, tailExpected: TypeExpr | null, env0: Map<string, TypeExpr>): void => {
    // D105：块有自己的作用域，块内绑定写进副本，不写进调用方给的 env（else 块、guard 的 else 块、无绑定名的 catch 体、mask / uncheck 块
    // 此前直接用外层 env）。调用方想让块外可见的绑定（guard 条件的绑定）在块之外自己写
    const env = new Map(env0);
    for (const s of b.stmts) stmtCheck(s, env);
    if (b.tail) {
      checkRules(b.tail, tailExpected, env);
      if (tailExpected === null) {
        commitDiscardedTy(b.tail, env);
        warnDiscardedDeref(b.tail);
      }
    }
  };

  /**
   * S5b1-3：`check`（S5 设计 §4.1 的 checkExprWithWant）——带期望类型的唯一检查入口。
   * S5e 起是单趟（checkNode）：控制流壳、`own`、同形的元组 / 数组字面量在这里下推，到叶子先兼容判定（leafCompat）、
   * 后规则检查（checkRules）。推不出类型的 E0348 挂起到整趟结束再结算（台账 D17）。
   */
  function check(e: Expr, want: TypeExpr | null, env: Map<string, TypeExpr>, where: string): void {
    // S5b1-8（台账 D33）：自检模式下，同一趟检查先在探阶段以真实 env 的副本跑一遍，断言零效应
    if (probeInvariantCheck.on && !probing()) {
      probeGuard(e, () => checkNode(e, want, new Map(env), where));
    }
    const savedPending = pendingUnprovable;
    const pending: { msg: string; span: SourceSpan }[] = [];
    pendingUnprovable = pending;
    try {
      checkNode(e, want, env, where);
    } finally {
      pendingUnprovable = savedPending;
    }
    // S5e（覆盖不变式，S5 设计 §3.3）：check 处理的值节点都要带 `ty`——兼容判定与规则检查没写到的（期望为空的位置，
    // 如 `drop` 目标、表达式语句里的标识符），按自下而上推出的类型补写（synth 递归经过的子节点一并写上）
    fillExtOpaque(e, env);
    // S5b3-3（台账 D17）：兼容判定推不出类型的位置，规则检查若已报出实体级诊断（E0339、E0515 等）就不再级联 E0348
    for (const p of pending) {
      if (errReportedAt(p.span)) skip("E0348", "reported", siteOf(p.span));
      else diag(E0348, p.msg, p.span);
    }
  }

  /** 兼容判定是否适用：有期望类型、不是 OPAQUE，且值里没有 iter fn 调用（E0349 已报，不是值） */
  function compatOn(want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>): want is TypeExpr {
    if (want === null || want === OPAQUE) return false;
    if (want.kind === "TypeName" && nomName(want) === "<opaque>") return false;
    return !containsIterCall(e, env);
  }

  /**
   * S5e（S5 设计 §4、§4.1）：单趟检查。结构下推只在这里：控制流壳逐臂（checkShellRules）、`own` 透明、与期望类型同形的
   * 元组 / 数组字面量逐位（可空位剥 `?`，整体记 NullLift）；到叶子先兼容判定、后规则检查。
   */
  function checkNode(e: Expr, want: TypeExpr | null, env: Map<string, TypeExpr>, where: string): void {
    const sh = shellOf(e);
    if (sh !== null) { checkShellRules(e, sh, want, env, where); return; }
    if (e.kind === "OwnExpr") {
      checkNode(e.inner, want, env, where);
      // `own x` 不改变类型，节点的 `ty` 取内层的（提交阶段）
      effect(() => { const t = e.inner.ty; if (t !== undefined) (e as { ty?: TypeExpr }).ty = t; });
      return;
    }
    if ((e.kind === "TupleExpr" || e.kind === "ArrayLitExpr") && compatOn(want, e, env)) {
      const w = expandTypeAlias(want) ?? want;
      const shaped = (t: TypeExpr): boolean =>
        (e.kind === "TupleExpr" && t.kind === "TypeTuple" && t.items.length === e.items.length) ||
        (e.kind === "ArrayLitExpr" && t.kind === "TypeArray");
      // 可空位里的元组 / 数组字面量：期望类型剥掉 `?` 逐位下放（S5 设计 §4 表第 9 类），字面量整体记 NullLift
      const wi = w.kind === "TypeNullable" ? expandTypeAlias(w.inner) : null;
      if (wi !== null && wi !== undefined && shaped(wi)) {
        checkNode(e, wi, env, where);
        effect(() => { (e as { coerce?: readonly Coercion[] }).coerce = [{ kind: "NullLift", to: w }]; });
        return;
      }
      if (shaped(w)) {
        commitValueTy(e, w, env);
        if (w.kind === "TypeArray") {
          // 定长位置的长度按值比较（`[2]i64 = [1, 2, 3]` 拒；`[sizeof<T>()]` 经 CTFE 求值后比，S2.1b-3 复验 B3）
          const wl = w.len !== "" ? lenValOf(w) : null;
          if (wl !== null && wl !== BigInt(e.items.length)) {
            diag(E0345, `${where}：位置数组长度 ${e.items.length} 不能进入 \`[${w.len}]\` 位置`, e.span);
          }
          for (const x of e.items) checkNode(x, w.elem, env, where);
        } else if (w.kind === "TypeTuple") {
          for (const [i, x] of e.items.entries()) checkNode(x, w.items[i]!, env, where);
        }
        return;
      }
    }
    // 叶子：先兼容判定、后规则检查（与原两趟的先后一致——兼容判定的诊断带位置前缀，同位的规则检查不再重复报）
    if (compatOn(want, e, env)) leafCompat(want, e, env, where);
    checkRules(e, want, env);
  }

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
        // P-23：初值含 iter fn 调用时 E0349 已报（含剥壳/链式/分支值位）——跳过 E0311/相容级联
        const iterInit = containsIterCall(s.value, env);
        if (simpleBind && s.typeAnn === null && !isNominal(s.value) && !iterInit && !errReportedAt(s.value.span)) diag(E0311, `绑定的结果类型在本行不可见`, s.span);
        // S5b1-3（第 1 类值位置）：绑定初值改走唯一 check 入口——兼容+规则在绑定前完成
        // （初值表达式的作用域本就不含本绑定名，check 先于 env.set 是作用域修正而非行为变更；
        //   含 iter 调用时 E0349 已报，assertCompat 入口不再做兼容判定）
        check(s.value, s.typeAnn, env, "绑定初值");
        if (name !== null) {
          const t = s.typeAnn ?? synth(s.value, env);
          // S2.1b-3 复验：推不出的绑定仍记 OPAQUE——名字已声明，后续使用不应按未知名走 E0347/E0348（未标注者已吃 E0311）
          env.set(name, t ?? OPAQUE);
        } else if (pat !== null) {
          // 二次复验 R-B3：解构模式形态按被匹配值类型判（`val some(x) = n` 于 `n: i64` 报 E0345）
          const bt = s.typeAnn ?? synth(s.value, env) ?? OPAQUE;
          checkPatternShape(pat, bt);
          bindPattern(pat, bt, env);
        }
        return;
      }
      case "AssignStmt": {
        const assignBody = (): void => {
        {
          let cur = env.get(s.target.base) ?? null;
          let afterPlaceCall = false;
          for (const seg of s.target.path) {
            if (seg.kind === "PlaceCall") {
              cur = placeCallType(cur, seg);
              if (cur === null) break;
              afterPlaceCall = true;
              continue;
            }
            if (seg.kind === "deref") {
              // P-28：赋值目标里的前缀 `*`——可解引用性与表达式位置同一个判定（derefOf）。紧跟 PlaceCall 的 `*` 是对 guard 解引用，
              // PlaceCall 一段已给出 guard 覆盖位置的类型 T，这里不再变
              if (afterPlaceCall) { afterPlaceCall = false; continue; }
              cur = derefOf(cur, seg.span, true)?.inner ?? null;
              if (cur === null) break;
              continue;
            }
            afterPlaceCall = false;
            if (cur === null) break;
            const bareCur = cur.kind === "TypeRef" && cur.ctor === "heap" ? cur.inner : cur;
            // R3-B1：赋值/复合赋值目标与字段读同一条可空判定——`o.x =`/`o.x +=`/`o[i] =` 于 `o: T?`/`heap? T` 未窄化拒绝
            if (bareCur.kind === "TypeNullable") {
              diag(E0345, `可空值未窄化不能作为赋值目标（先用 \`guard\`/\`if … is some(v)\` 窄化，只读访问可用 \`?.\`）`, s.span);
              break;
            }
            // 已知结构体（经 guard 透明投射后）没有该字段：E0339（原先落进笼统的 E0348“类型推不出”，文案误导）
            {
              const host = bareCur.kind === "TypeRef" && bareCur.ctor === "borrow" ? expandTypeAlias(bareCur.inner) ?? bareCur.inner : bareCur;
              const hostName = seg.kind === "field" && host.kind === "TypeName" ? nomName(host) : null;
              const hst = hostName !== null ? idx.structs.get(hostName) : undefined;
              if (seg.kind === "field" && hst !== undefined && !hst.members.some((m) => m.kind === "FieldDecl" && m.name === seg.name)) {
                diag(E0339, `类型 \`${hostName}\` 没有字段 \`${seg.name}\``, s.span);
                break;
              }
            }
            if (seg.kind === "field" && bareCur.kind === "TypeName" && ctx.typeParams.has(nomName(bareCur))) {
              diag(E0339, `类型形参 \`${lastSeg(bareCur)}\` 不支持直接访问或赋值字段 \`${seg.name}\`（Trait 约束仅提供方法）`, s.span);
              break;
            }
            cur = lvalueType({ ...s.target, path: [seg] }, new Map([[s.target.base, cur]]));
          }
        }
        if (s.op === "=" && s.target.path.length > 0 && s.target.path[s.target.path.length - 1].kind === "index") {
          const prefixPath = s.target.path.slice(0, -1);
          const ct0 = lvalueType({ ...s.target, path: prefixPath }, env);
          const ct = ct0?.kind === "TypeRef" && ct0.ctor === "heap" ? ct0.inner : ct0;
          const lastIdxSeg = s.target.path[s.target.path.length - 1] as Extract<typeof s.target.path[number], { kind: "index" }>;
          const idxTy = synth(lastIdxSeg.index, env);
          const isRangeIdx =
            (lastIdxSeg.index.kind === "BinaryExpr" && (lastIdxSeg.index.op === ".." || lastIdxSeg.index.op === "..=")) ||
            (idxTy?.kind === "TypeName" && (nomName(idxTy) === "Range" || nomName(idxTy) === "RangeInclusive"));
          if (ct?.kind === "TypeName") {
            const tname = nomName(ct);
            // 设计卡 §3.5：用户 `[]=` 经唯一入口 opCallOf
            const sr = opCallOf(ct, "[]=", 3, s.span);
            if (sr.k === "user" || sr.k === "declBad") {
              for (const seg of prefixPath) if (seg.kind === "index") checkIndexExpr(seg.index, env);
              // S5b1-9（台账 D32）：[]= 重载的下标与赋值值是算符调用的实参位（core/01 §1.4 第 1 条
              // “赋值、实参”），按形参类型做兼容检查；`[]=` 返回 void，不读 ret
              checkArgs(null, sr.k === "user" ? sr.params : null, [lastIdxSeg.index, s.value], env, (i) => (i === 0 ? "[]= 下标实参" : "[]= 赋值"));
              return;
            }
            const builtinIndexAssignable =
              tname === "Vec" ||
              tname === "SlotBuf" ||
              tname === "<opaque>" ||
              tname === "Self";
            if (sr.k === "missing" || (sr.k === "builtin" && !builtinIndexAssignable && BUILTIN_HOSTS.has(tname))) {
              diag(E0339, sr.k === "missing" ? missingOpMsg(sr, "[]=", `类型 \`${tname}\` 未实现下标写入运算符 \`@operator("[]=")\``) : `类型 \`${tname}\` 未实现下标写入运算符 \`@operator("[]=")\``, s.span);
            } else if (isRangeIdx) {
              diag(E0339, `内建容器的区间切片返回只读右值视图，不支持作为赋值左值（未实现 \`@operator("[]=")\`）`, s.span);
            }
          } else if (isRangeIdx) {
            diag(E0339, `内建容器的区间切片返回只读右值视图，不支持作为赋值左值`, s.span);
          }
        }
        const lt = lvalueType(s.target, env);
        if (s.op !== "=") {
          const binOp = s.op.slice(0, -1);
          if (lt?.kind === "TypeName") {
            const tname = nomName(lt);
            // 设计卡 §3.5：用户 `op` 经唯一入口 opCallOf
            const cr = opCallOf(lt, binOp, 2, s.span);
            if (cr.k === "user") {
              if (cr.fn.params[0]?.mode === "own") {
                diag(
                  E0211,
                  `复合赋值 \`${s.op}\` 要求 \`@operator("${binOp}")\` 的接收者为只读 \`self\`（当前为 \`own self\`，触发隐式移动）`,
                  s.span,
                );
              }
              // 台账 D185（设计卡 §3.5，M4）：core/02 §3.1 第 7 条把 `lv op= rhs` 脱糖为 `val __new: T = (*p).<op_method>(rhs)`，
              // 返回按与左值类型的兼容判定（完整实例、别名展开），不再只比头名
              const retOk = cr.ret !== null && compat(lt, cr.ret);
              if (!retOk) {
                diag(
                  E0339,
                  `复合赋值 \`${s.op}\` 要求 \`@operator("${binOp}")\` 返回非可失败的 \`Self\`（即 \`${showType(lt)}\`）`,
                  s.span,
                );
              }
              // S5b1-9（台账 D32）：op= 重载的右值是算符调用的实参位，按形参类型做兼容检查
              checkArgs(null, cr.params, [s.value], env, () => "op= 右值");
              for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(seg.index, env);
              return;
            }
            if (cr.k === "declBad") {
              check(s.value, OPAQUE, env, "op= 右值");
              for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(seg.index, env);
              return;
            }
            if (cr.k === "missing") {
              diag(E0339, missingOpMsg(cr, binOp, `类型 \`${tname}\` 未实现二元运算符 \`@operator("${binOp}")\`，不能使用 \`${s.op}\``), s.span);
            } else {
              // TEMP(D169 / D172)：内建非数值类型 / 经别名展开的内建类型
              const ltc = expandTypeAlias(lt) ?? lt;
              if (builtinLacksBinaryOp(ltc, binOp)) diag(E0339, `类型 \`${showType(ltc)}\` 不支持内建二元运算符 \`${binOp}\`，不能使用 \`${s.op}\``, s.span);
            }
          } else if (lt !== null) {
            // TEMP(D172)：类型构造器做复合赋值目标（`[N]T`、元组、`T?`、`handle T`、`borrow T` 等）
            if (builtinLacksBinaryOp(lt, binOp)) diag(E0339, `类型 \`${showType(lt)}\` 不支持内建二元运算符 \`${binOp}\`，不能使用 \`${s.op}\``, s.span);
          }
        }
        // 目标类型推不出（S2.1b-4 第 5 步，core/01 §1.4 第 5 条）：已有实体级诊断（E0347 / E0339）→ 已报；
        // 目标是导入的外部成员（根名是导入名，或沿途的类型是外部类型）→ 外部；其余 E0348，不再放行。右值仍按 OPAQUE 判（不叠报）
        if (lt === null) {
          const baseTy = expandTypeAlias(env.get(s.target.base) ?? null);
          const extRoot = importedNames.has(s.target.base) || importPathSegs.has(s.target.base) ||
            (baseTy?.kind === "TypeName" && resolveTypeName(nomName(baseTy)) === "external");
          if (errReportedAt(s.span)) skip("assign", "reported", siteOf(s.span));
          else if (extRoot) skip("assign", "external", siteOf(s.span));
          else diag(E0348, `赋值目标 \`${s.target.base}\` 的类型在本位置推不出（检查器能力缺口）`, s.span);
        }
        // S5b1-3（第 4 类值位置）：`=`/`op=` 右值走 check——want 为 OPAQUE 时兼容位自退（旧闸同效）
        check(s.value, lt ?? OPAQUE, env, s.op === "=" ? "赋值" : "复合赋值");
        for (const seg of s.target.path) if (seg.kind === "index") checkIndexExpr(seg.index, env);
        };
        assignBody();
        return;
      }
      case "ReturnStmt":
        if (s.value) {
          // S5b3-1（台账 T7）：返回值的去向就是函数的返回类型 `T ! E`（可失败调用可直接转发）；
          // 字面量定型时 check 剥掉 `! E`；iter 调用（E0349 已报）在 assertCompat 入口跳过
          check(
            s.value,
            ctx.ret !== null && ctx.retError !== undefined
              ? ({ kind: "TypeResult", ok: ctx.ret, error: ctx.retError, span: s.span } as TypeExpr)
              : ctx.ret,
            env,
            "返回值",
          );
        }
        return;
      case "RaiseStmt": {
        check(s.value, null, env, "raise 值");
        const src = raiseSourceNames(synth(s.value, env));
        if (src !== null) checkErrorChannel("`raise`", src, s.span);
        return;
      }
      case "DropStmt": check(s.target, null, env, "drop 目标"); return;
      case "ExprStmt": {
        check(s.expr, null, env, "表达式语句");
        commitDiscardedTy(s.expr, env);
        // P-28 附录 C `R1`：丢弃型 `*e` 报 W0305（语句位 if / match 各臂的块尾由 blockLits 与臂的表达式分支各自判）
        warnDiscardedDeref(s.expr);
        return;
      }
      case "GuardStmt":
        // S5b1-5（第 11 类值位置）：guard 条件走 check（assertBool 同效）
        check(s.cond, BOOL, env, "guard 条件");
        bindCond(s.cond, env); // guard 成立后绑定在后续语句可见
        if (!blockDiverges(s.elseBlock, env)) diag(E0338, `guard 的 else 块不发散`, s.elseBlock.span);
        blockLits(s.elseBlock, null, env);
        return;
      case "ForStmt": {
        const iter = s.iter;
        // elemTy：迭代源产出的元素/负载类型（不含绑定注解；双绑定时为二元负载整体）
        let elemTy: TypeExpr | null = null;
        // next/00 §7.2：iter fn 调用只能直接作迭代源，加了括号就不是（`for x in (v.iterate())` 报 E0349，S4 设计 §2 表第 1 处）
        const iterInfo = iter.grouped ? null : iterCallInfo(iter, env);
        const anyOwn = s.itemMode === "own" || s.secondMode === "own" || s.iterMode === "own";
        // `for i in (0..3)` 与不加括号同样是语法区间（D12：括号只决定优先级，不改变判定，next/00 §2 括号透明）
        if (iter.kind === "BinaryExpr" && (iter.op === ".." || iter.op === "..=")) {
          const other =
            synth(iter.left, env) ?? inferLiteralTargetType(iter.left) ??
            synth(iter.right, env) ?? inferLiteralTargetType(iter.right);
          // 双绑定时 s.itemType 注解的是下标分量，不驱动端点推导
          const want = (s.second === null ? s.itemType : null) ?? other;
          // S5b1-6：for 区间端点走 check——现行无 compat（gate=false，Int 约束由下方 P-23 判）
          // 区间端点不是 core/01 §1.4 第 1 条的检查位置；§1.1 约束 ⑬ 只给字面量定型
          checkRules(iter.left, want, env);
          checkRules(iter.right, want, env);
          // P-23 §2.3 第 5 条：区间「迭代」（与 `(a..b).iterate()` 同规）要求 T: Int；
          // 端点同为可判字面量种类（char/bool 等非 Int）同样 fail-closed
          // 台账 D38：两个端点同为 `Range<T>` 的 `T`（next/10 第 42、210 行），非字面量端点的类型同样须满足 `Int`
          const badEnd = [iter.left, iter.right]
            .map((x) => (x.kind === "LiteralExpr" ? null : synth(x, env)))
            .find((t) => t !== null && !satisfiesCandidateSet(t, INT_SET, ctx.typeParamSets));
          if (want !== null && !satisfiesCandidateSet(want, INT_SET, ctx.typeParamSets)) {
            diag(E0515, `区间端点类型 \`${typeHeadName(want)}\` 不满足 \`Int\` 约束`, iter.span);
          } else if (badEnd !== undefined && badEnd !== null) {
            diag(E0515, `区间端点类型 \`${typeHeadName(badEnd)}\` 不满足 \`Int\` 约束`, iter.span);
          } else if (
            want === null &&
            ((iter.left.kind === "LiteralExpr" && iter.left.litKind !== "int") ||
              (iter.right.kind === "LiteralExpr" && iter.right.litKind !== "int"))
          ) {
            diag(E0515, `区间端点类型不满足 \`Int\` 约束（区间迭代仅支持整数端点）`, iter.span);
          }
          elemTy = want;
          // S5e（覆盖不变式）：端点与区间节点定型——两端点同为 `Range<T>` 的 `T`（next/10 表 1），顶层 for 区间无约束时
          // 按现行取 i64（S5 设计 §4 表第 12 类、附录 T S5-T3）
          {
            const rt = want ?? I64;
            for (const ep of [iter.left, iter.right]) {
              if (probing() || ep.ty !== undefined) continue;
              if (ep.kind === "LiteralExpr") commitTy(ep, literalTyOf(ep, rt, ep.span));
              else synth(ep, env);
            }
            commitTy(iter, { kind: "TypeName", path: [iter.op === ".." ? "Range" : "RangeInclusive"], segArgs: [[rt]], span: iter.span } as TypeExpr);
          }
        } else if (iterInfo !== null) {
          // B-α：iter fn 调用作 for 源记入注解——desugar 宿主归一化与 gen 元数判定只消费本表
          effect(() => { (s as { iterFn?: { binary: boolean } }).iterFn = { binary: iterInfo.binary }; });
          // P-23 §2.3：`iter fn` 调用仅可作为借用 for 迭代源——own 位与元数不配一律拒绝
          const callee = (iter as Extract<Expr, { kind: "CallExpr" }>).callee as Extract<Expr, { kind: "FieldExpr" }>;
          if (anyOwn) {
            diag(E0211, `\`iter fn\` 调用（\`${callee.name}\`）不是值，不能作消费式遍历的迭代源`, iter.span);
          }
          // §2.3 第 7 条：`for x: IntType in (a..b).iterate()` 注解穿透 iterate 向区间字面量传期望类型
          const hint =
            (iterInfo.hostKey === "Range" || iterInfo.hostKey === "RangeInclusive") && s.second === null
              ? s.itemType
              : null;
          // S5b1-6：iterate 调用目标走 check——提示类型仅驱动字面量定向（gate=false 同旧无 compat）
          // 提示类型只向区间字面量传（P-23 §2.3 第 7 条），不是兼容位
          checkRules(callee.target, hint, env);
          // Range<T> 的 iterate 要求 T: Int（§2.3 第 5 条）
          if ((iterInfo.hostKey === "Range" || iterInfo.hostKey === "RangeInclusive") && iterInfo.payloadTy !== null) {
            if (!satisfiesCandidateSet(iterInfo.payloadTy, INT_SET, ctx.typeParamSets)) {
              diag(E0515, `区间迭代要求元素类型满足 \`Int\` 约束，实际为 \`${showType(iterInfo.payloadTy)}\``, iter.span);
            }
          }
          // 负载元数配对（§2.3 第 3 条）：声明返回顶层元组 ↔ 双绑定；非顶层元组 ↔ 单绑定
          if (iterInfo.binary && s.second === null) {
            diag(E0345, `\`iter fn ${callee.name}\` 声明为二元负载，须双绑定（\`for i, x in ${"c." + callee.name + "()"}\`）`, iter.span);
          } else if (!iterInfo.binary && s.second !== null) {
            diag(E0345, `\`iter fn ${callee.name}\` 声明为一元负载，只能单绑定`, iter.span);
          }
          elemTy = iterInfo.payloadTy;
        } else {
          check(iter, null, env, "for 迭代源");
          // 二次复验 R-B3：迭代源须可证（`for x in v.foo` 不能绑 OPAQUE 蒙混）
          const it0 = synth(iter, env);
          if (it0 === null && !literalOnly(iter)) reportUnprovable(null, iter, env, "for 迭代源");
          // P-23 §2.3 第 5 条：迭代源类型因未声明类型名等原因未解析 → E0348（fail-closed）
          const rt = expandTypeAlias(it0);
          const ru = rt?.kind === "TypeRef" ? (expandTypeAlias(rt.inner) ?? rt.inner) : rt;
          const unresolvedSrc = ru !== null && ru !== undefined && unknownTypeName(ru);
          if (unresolvedSrc) {
            diag(E0348, `for 迭代源类型 \`${showType(ru)}\` 无法解析（未声明的类型名）`, iter.span);
          }
          // R3-M2：可迭代性是肯定条件——已知不可迭代的类型按 E0345 拦
          // （`([]u8)?` 未窄化、`bool`/数值、已知 struct/enum、泛型类型形参、无 iterate 的容器）
          // own 形态源的类型判定由下方第 4 条专属报文承担（span 去重只留首条，避免双报）
          // 迭代源含 iter fn 调用（分组 `(v.iterate())` 等，括号透明的条文例外）时 E0349 已报，不再按它的值类型判可迭代（级联，台账 D27）
          if (it0 !== null && elemOf(it0) === null && !unresolvedSrc && !anyOwn && !mayBeIterable(it0) && !containsIterCall(iter, env)) {
            diag(E0345, `类型 \`${showType(expandTypeAlias(it0) ?? it0)}\` 不可迭代（for 迭代源须为区间、数组/切片、Vec、str 或拥有 \`iter fn iterate\` 的容器）`, iter.span);
          }
          elemTy = elemOf(it0);
          // P-23 §2.3 第 5 条：Range<T>/RangeInclusive<T> 隐式遍历（`for x in r`）同 `r.iterate()`，要求 T: Int
          if (ru?.kind === "TypeName" && (nomName(ru) === "Range" || nomName(ru) === "RangeInclusive") && elemTy !== null) {
            if (!satisfiesCandidateSet(elemTy, INT_SET, ctx.typeParamSets)) {
              diag(E0515, `区间迭代要求元素类型满足 \`Int\` 约束，实际为 \`${showType(elemTy)}\``, iter.span);
            }
          }
        }
        // P-23 §2.3 第 3 条：双绑定只许配二元 `iter fn` 负载——非 iter 源（含元组元素容器）一律拒
        // （own 双绑定已按第 4 条报 E0211，此处不级联）
        if (s.second !== null && iterInfo === null && !anyOwn) {
          diag(E0345, `for 双绑定要求迭代源为二元 \`iter fn\` 调用（如 \`c.enumerate()\`）`, s.span);
        }
        // P-23 §2.3 第 4 条：消费式遍历唯一合法形态 = 单绑定 `for own x in own c`，
        // c 经至多一层 heap 脱壳后为 Vec<T> 或 [N]T；借用视图位报 E0211、其余报 E0345
        if (anyOwn && iterInfo === null) {
          if (!(s.itemMode === "own" && s.second === null && s.iterMode === "own")) {
            diag(E0211, `消费式遍历须写 \`for own x in own c\`（own 须同时出现在绑定与迭代源两处，且不支持双绑定）`, s.span);
          } else {
            const ct = expandTypeAlias(synth(iter, env) ?? null);
            const unwrapped = ct?.kind === "TypeRef" && ct.ctor === "heap" ? (expandTypeAlias(ct.inner) ?? ct.inner) : ct;
            const isVecOrArr =
              (unwrapped?.kind === "TypeName" && nomName(unwrapped) === "Vec") || unwrapped?.kind === "TypeArray";

            // 借用视图 = []T、str、literal；[N]T 是值容器属合法 own 源；
            // String 是值类型但非消费式序列容器——按 §2.3 第 4 条归 E0345
            const isViewSrc =
              unwrapped?.kind === "TypeSlice" ||
              (unwrapped?.kind === "TypeName" && (nomName(unwrapped) === "str" || nomName(unwrapped) === "literal"));
            if (unwrapped !== null && unwrapped !== undefined && !isVecOrArr) {
              if (isViewSrc) {
                diag(E0211, `借用视图（\`${showType(unwrapped)}\`）不能作消费式遍历迭代源`, iter.span);
              } else {
                diag(E0345, `消费式遍历的迭代源须为 \`Vec<T>\` 或 \`[N]T\`（含 heap 包装），实际为 \`${showType(unwrapped)}\``, iter.span);
              }
            }
          }
        }
        const inner = new Map(env);
        if (s.second !== null) {
          // §7.4：双绑定解构 iter fn（如 `c.enumerate()`）产出的二元负载 (index, item)；
          // 绑定注解标注解构后分量，不与负载整体比较
          const el = elemTy !== null ? (expandTypeAlias(elemTy) ?? elemTy) : null;
          if (el !== null && el.kind === "TypeTuple" && el.items.length === 2) {
            const [idxT, valT] = el.items as [TypeExpr, TypeExpr];
            if (s.itemType !== null && !compat(s.itemType, idxT)) {
              diag(E0345, `for 第一绑定注解 \`${showType(s.itemType)}\` 与负载下标类型 \`${showType(idxT)}\` 不相容`, s.span);
            }
            if (s.secondType !== null && !compat(s.secondType, valT)) {
              diag(E0345, `for 第二绑定注解 \`${showType(s.secondType)}\` 与负载元素类型 \`${showType(valT)}\` 不相容`, s.span);
            }
            inner.set(s.item, s.itemType ?? idxT);
            inner.set(s.second, s.secondType ?? valT);
          } else if (el === null) {
            inner.set(s.item, s.itemType ?? OPAQUE);
            inner.set(s.second, s.secondType ?? OPAQUE);
          } else {
            // 已知非二元负载配双绑定的诊断已在上方配对检查处发出——不再级联，绑 OPAQUE
            inner.set(s.item, OPAQUE);
            inner.set(s.second, OPAQUE);
          }
        } else {
          // 单绑定：注解标注元素本身——R5-B8/Q2：与 `val` 标注同规则，元素类型须相容
          if (s.itemType !== null && elemTy !== null && !compat(s.itemType, elemTy)) {
            diag(E0345, `for 绑定注解 \`${showType(s.itemType)}\` 与迭代元素类型 \`${showType(expandTypeAlias(elemTy) ?? elemTy)}\` 不相容`, s.itemType.span ?? s.span);
          }
          inner.set(s.item, s.itemType ?? elemTy ?? OPAQUE); // 元素类型推不出按 OPAQUE，避免对绑定名下报 E0312
        }
        // S2.1b-4 第 2 步（台账 D44）：循环绑定类型写到 Core 节点，借用检查读它，不再自己下钻宿主类型
        effect(() => {
          const tyOfBind = (n: string): TypeExpr | undefined => {
            const t = inner.get(n);
            return t === undefined || tyHasOpaque(t) ? undefined : (normalizeTy(t) ?? t);
          };
          const w = s as { itemTy?: TypeExpr; secondTy?: TypeExpr };
          w.itemTy = tyOfBind(s.item);
          w.secondTy = s.second !== null ? tyOfBind(s.second) : undefined;
        });
        blockLits(s.body, null, inner);
        return;
      }
      case "WhileStmt": {
        // S5b1-5（第 11 类值位置）：while 条件走 check（assertBool 同效）
        check(s.cond, BOOL, env, "while 条件");
        const bodyEnv = new Map(env);
        bindCond(s.cond, bodyEnv); // `while x is P` 绑定在循环体可见
        blockLits(s.body, null, bodyEnv);
        return;
      }
      case "RcheckStmt": {
        // next/05 §5.1：围栏清单里的名字是被借的根对象，必须是已声明的绑定；围栏内由它们取出的 guard 只读（E0326），不得出围栏（E0227）
        const roots = new Map<string, TypeExpr | undefined>();
        for (const n of s.names) {
          if (!env.has(n)) diag(E0347, `\`rcheck\` 围栏清单里的 \`${n}\` 没有声明`, s.span);
          else roots.set(n, env.get(n));
        }
        const fence: Fence = { roots };
        const saved = ctx;
        ctx = { ...ctx, fences: [...(ctx.fences ?? []), fence] };
        try { blockLits(s.body, null, env); } finally { ctx = saved; }
        return;
      }
      case "MaskStmt": case "UncheckStmt":
        blockLits(s.body, null, env);
        return;
      default: return;
    }
  }

  /**
   * `@operator` 方法签名形态的唯一判定（用户算符调用统一判定设计卡 §3.7）：声明处 `validateOperatorMethod` 按它报 E0112，
   * 算符调用点 `opCallOf` 按它判提供者是否可用。返回第一条违例（文案与位置），合法返回 null。
   * 不含同一 impl 内的重复判定（E0317，`seenOps`）与属性实参形态（属性层，非签名）。
   */
  function operatorShapeError(m: FnDecl, op: string, attrSpan: SourceSpan, selfT: TypeExpr | null, ownerName: string): { msg: string; span: SourceSpan } | null {
    if (!ALLOWED_OPERATORS.has(op)) {
      return { msg: `\`@operator("${op}")\` 不在允许重载的 14 个运算符白名单内（next/01 §1.8.1）`, span: attrSpan };
    }
    if (m.params.length === 0 || !m.params[0].isSelf) {
      return { msg: `\`@operator("${op}")\` 方法的首形参必须为 \`self\` 或 \`own self\` / \`mut self\``, span: m.span };
    }
    const arity = m.params.length;
    const selfMode = m.params[0].mode;
    const retType = m.ret?.type ?? null;
    const retErr = m.ret?.error ?? null;
    const isNonVoidRet = retType !== null && scalarOf(retType) !== "void";

    let validSig = false;
    if ((op === "-" || op === "~") && arity === 1) {
      validSig = (selfMode === null || selfMode === "own") && isNonVoidRet;
    } else if (BINARY_ARITH_BIT_OPS.has(op) && arity === 2) {
      validSig = (selfMode === null || selfMode === "own") && m.params[1].mode !== "mut" && isNonVoidRet;
    } else if (op === "==" && arity === 2) {
      const p1t = m.params[1].type;
      const isSameRhs = p1t?.kind === "TypeName" && (nomName(p1t) === "Self" || nomName(p1t) === ownerName);
      validSig =
        selfMode === null &&
        m.params[1].mode === null &&
        isSameRhs &&
        retType !== null &&
        scalarOf(retType) === "bool";
    } else if (op === "[]" && arity === 2) {
      const concreteRet = selfT !== null ? substSelf(retType, selfT) : retType;
      const isUniqueRet = concreteRet !== null && uniqueMoveType(predIx, concreteRet) === "yes";
      validSig = selfMode === null && m.params[1].mode !== "mut" && isNonVoidRet && !isUniqueRet;
    } else if (op === "[]=" && arity === 3) {
      validSig =
        selfMode === "mut" &&
        m.params[1].mode !== "mut" &&
        m.params[2].mode !== "mut" &&
        (retType === null || scalarOf(retType) === "void");
    }

    if (!validSig) {
      return { msg: `\`@operator("${op}")\` 在函数 \`${m.name}\` 上的形参个数、参数模式或返回类型不符合规范（next/01 §1.8）`, span: m.span };
    }
    // 台账 D187（用户裁定 R7：按规范）：next/01 §1.2 第 3 条——二元、一元、`==`、`[]`、`[]=` 的返回都无 `! E` 错误通道
    // （`==` 原来单独判的 retErr 并进这一条，不留两份）
    if (retErr !== null) {
      return { msg: `\`@operator("${op}")\` 在函数 \`${m.name}\` 上不能带错误通道 \`! E\`（next/01 §1.2 第 3 条）`, span: m.span };
    }
    // 用户裁定 R5（台账 D184）：算符调用点没有写类型实参的位置，`@operator` 方法不能带方法级类型形参（next/01 §1.2 第 3 条的签名形态）
    if (m.typeParams.length > 0) {
      return { msg: `\`@operator("${op}")\` 方法 \`${m.name}\` 不能带方法级类型形参（算符调用点没有写类型实参的位置，next/01 §1.2 第 3 条）`, span: m.span };
    }
    return null;
  }

  const validateOperatorMethod = (
    m: FnDecl,
    ownerName: string,
    selfT: TypeExpr | null,
    seenOps: Set<string> | null,
    implKey: string = ownerName,
    /** impl 方法实现的 trait 成员（台账 D192：算符属性随 trait 声明，impl 不必重写） */
    traitMember: FnDecl | null = null,
  ): void => {
    const opAttrs = m.attrs.filter((a) => a.name === "operator");
    const traitOp = traitMember !== null ? operatorOf(traitMember, null) : null;
    let op: string;
    let attrSpan: SourceSpan;
    if (opAttrs.length === 0) {
      // impl 方法没写 @operator、它实现的 trait 成员写了：按 trait 的算符校验 impl 方法的签名形态与重复（它就是该算符的提供者）
      if (traitOp === null) return;
      op = traitOp;
      attrSpan = m.span;
    } else {
      if (opAttrs.length > 1) {
        diag(E0112, `函数 \`${m.name}\` 不允许重复标注 \`@operator\``, opAttrs[1].span);
      }
      const attr = opAttrs[0];
      if (attr.args.length !== 1 || attr.args[0].kind !== "string") {
        diag(E0112, `\`@operator\` 须且仅须接收单个字符串字面量参数（如 \`@operator("+")\`）`, attr.span);
        return;
      }
      op = attr.args[0].text.slice(1, -1);
      attrSpan = attr.span;
      // 台账 D192（用户裁定 A）：impl 写了与 trait 声明不同的算符属于签名形态违例
      if (traitOp !== null && traitOp !== op) {
        diag(E0112, `函数 \`${m.name}\` 的 \`@operator("${op}")\` 与它实现的 trait 成员声明的 \`@operator("${traitOp}")\` 不同（算符属性随 trait 声明，next/01 §1.2 第 3 条）`, attr.span);
        return;
      }
    }
    const shapeErr = operatorShapeError(m, op, attrSpan, selfT, ownerName);
    if (shapeErr !== null) {
      diag(E0112, shapeErr.msg, shapeErr.span);
      return;
    }
    const arity = m.params.length;

    if (seenOps !== null) {
      // P-24：重复判定按 impl 实体（结构目标）而非裸头——`impl W<i32>`/`impl W<u8>` 同 op 合法
      const opKey = `${implKey}.${op}.${arity}`;
      if (seenOps.has(opKey)) {
        diag(E0317, `类型 \`${ownerName}\` 重复定义了运算符 \`@operator("${op}")\`（arity=${arity}）`, m.span);
      }
      seenOps.add(opKey);
    }
  };

  /**
   * 只读 guard 形参不接受 `mut` 授权（next/05 §4.1，P20-R8）：`mut g: borrow T` 无意义（`borrow T` 不能经 `mut` 授权写），报 E0106；
   * `borrow T` 形参只允许默认只读借入或 `own` 易主。`borrow(mut) T` 的 `mut` / `own` 授权照常。函数与闭包形参共用这一处
   */
  const checkGuardParamModes = (params: readonly Param[]): void => {
    for (const p of params) {
      if (p.mode !== "mut" || p.type === null) continue;
      const t = expandTypeAlias(p.type);
      if (t?.kind === "TypeRef" && t.ctor === "borrow" && !t.params.includes("mut")) {
        diag(E0106, `形参 \`${p.name}\`：只读 guard \`borrow T\` 不能经 \`mut\` 授权写——写权限随 \`borrow(mut) T\`；\`borrow T\` 形参只允许默认只读借入或 \`own\` 易主（next/05 §4.1，P20-R8）`, p.span);
      }
    }
  };

  const visitFn = (
    d: FnDecl,
    selfType: TypeExpr | null = null,
    outerTypeParams: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
    outerTypeParamSets: ReadonlyMap<string, CandSet> = new Map(),
    outerConstParams: ReadonlyMap<string, TypeExpr> = new Map(),
  ): void => {
    const env = new Map<string, TypeExpr>();
    checkGuardParamModes(d.params);
    const nextConstParams = extractConstParams(d.typeParams, outerConstParams);
    for (const [cpName, cpTy] of nextConstParams) env.set(cpName, cpTy);
    for (const p of d.params) if (p.type !== null) env.set(p.name, p.type);
    if (selfType !== null) env.set("self", selfType);
    const saved = ctx;
    const savedActiveSets = activeCandidateSets;
    ctx = {
      ret: d.ret?.type ?? null,
      retError: d.ret?.error ?? undefined,
      nullableRet: nullableRetOf(d.ret?.type ?? null),
      typeParams: extractBounds(d.typeParams, outerTypeParams),
      typeParamSets: extractCandidateSets(d.typeParams, outerTypeParamSets, false),
      constParams: nextConstParams,
      selfImpl: selfType !== null && !outerTypeParams.has("Self") ? selfType : null,
    };
    activeCandidateSets = ctx.typeParamSets;
    if (d.ret !== null) env.set("result", d.ret.type);
    for (const c of d.contracts) {
      // S5b1-5（第 11/7 类值位置）：契约子句按条件位判 bool；requires else 值走 check
      check(c.expr, BOOL, env, "契约子句");
      if (c.kind === "RequiresClause" && c.elseExpr) check(c.elseExpr, null, env, "requires else");
    }
    if (d.body !== null) {
      checkReturnExits(d.name, d.ret?.type ?? null, d.body, d.span, env, d.isIter === true);
      blockLits(d.body, null, env);
    }
    ctx = saved;
    activeCandidateSets = savedActiveSets;
  };

  /** G3d / R9-m2：字段默认值在声明位按字段类型定向校验（E0345/E0313/E0347），结构体字段与记录变体字段共用；
      同时让默认式里的泛型调用留下实例化注解供 gen 发射字典 */
  const checkFieldDefault = (m: FieldDecl, typeParams: readonly TypeParam[]): void => {
    if (m.default === null) return;
    // `a: T = <literal>`：默认值须对任意 T 成立，字面量只覆盖具体标量——不可证即拒
    const ftE = expandTypeAlias(m.type);
    if (
      ftE !== null && ftE.kind === "TypeName" &&
      typeParams.some((tp) => tp.name === nomName(ftE)) &&
      literalFamily(m.default) !== null
    ) {
      diag(E0345, `字段默认值：字面量不能进入类型形参 \`${lastSeg(ftE)}\` 位置（须对任意实例化成立）`, m.default.span);
    }
    // S5b1-5（第 3 类值位置）：字段默认值走 check
    check(m.default, m.type, new Map(), "字段默认值");
  };

  const seenOperators = new Set<string>();
  const seenTraitImpls = new Set<string>();
  const seenEqSources = new Set<string>();

  for (const d of file.items) {
    if (d.kind === "FnDecl") {
      if (d.attrs.some((a) => a.name === "operator")) {
        diag(E0112, `\`@operator\` 只允许标注在 \`impl\` 或 \`trait\` 成员函数上，禁止标注在自由函数 \`${d.name}\` 上`, d.span);
      }
      visitFn(d);
    } else if (d.kind === "StructDecl") {
      // S5b0-4（台账 D21）：invariant 表达式与函数契约同一项检查——self : Self<形参>，
      // 类型形参/常量形参进 ctx 与 env（resolver 已按 self 值绑定 + Self 类型名走查）
      const invExprs = d.members.flatMap((m) =>
        m.kind === "InvariantClause" ? [m.expr] : m.kind === "InvariantBlock" ? [...m.exprs] : []);
      if (invExprs.length > 0) {
        const nextConstParams = extractConstParams(d.typeParams, new Map());
        const selfT: TypeExpr = declTy(d.name, d.typeParams.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: d.span } as TypeExpr)), d.span);
        const invEnv = new Map<string, TypeExpr>([["self", selfT], ...nextConstParams]);
        const saved = ctx;
        ctx = {
          ret: null,
          retError: undefined,
          typeParams: extractBounds(d.typeParams, new Map()),
          typeParamSets: extractCandidateSets(d.typeParams, new Map(), false),
          constParams: nextConstParams,
        };
        // S5b1-5（第 11 类值位置）：invariant 表达式按条件位判 bool
        for (const e of invExprs) check(e, BOOL, invEnv, "invariant 子句");
        ctx = saved;
      }
      for (const m of d.members) {
        // S5b1-5（第 2 类值位置）：成员常量初值走 check——按声明类型兼容
        if (m.kind === "ConstDecl") check(m.value, m.type, new Map(), "常量初值");
        if (m.kind === "FieldDecl") checkFieldDefault(m, d.typeParams);
      }
    } else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") {
      // R9-m2：记录变体的字段默认值与结构体字段默认值走同一项检查（core/01 §1.4 检查位置）
      const tps = d.kind === "EnumDecl" ? d.typeParams : [];
      for (const v of d.variants) for (const f of v.recordPayload ?? []) checkFieldDefault(f, tps);
    } else if (d.kind === "ImplDecl") {
      // S1.4c-1：E0513_ORPHAN_IMPL 孤儿规则（单文件与包级通用：内建固有 impl / 自动派生标记 trait / 内建×内建）
      if (d.forType === null) {
        const tname = nomName(d.target);
        if (NOMINAL_BUILTIN_TYPES.has(tname)) {
          diag(E0513, `禁止为内建名义类型 \`${tname}\` 编写固有 impl（孤儿规则，next/01 §1.4）`, d.span);
        }
      } else {
        const trName = nomName(d.target);
        if (AUTO_MARKER_TRAITS.has(trName)) {
          diag(E0513, `自动派生标记 trait \`${trName}\` 由编译器封闭推导，禁止手写 impl（next/01 §4.1）`, d.span);
        } else if (BUILTIN_TRAITS.has(trName)) {
          const ft = d.forType;
          const isBuiltinTarget =
            ft.kind === "TypeSlice" ||
            ft.kind === "TypeArray" ||
            ft.kind === "TypeTuple" ||
            (ft.kind === "TypeName" &&
              (SCALARS.has(nomName(ft)) ||
                nomName(ft) === "str" ||
                nomName(ft) === "literal" ||
                NOMINAL_BUILTIN_TYPES.has(nomName(ft))));
          if (isBuiltinTarget) {
            diag(E0513, `孤儿 impl：内建 trait \`${trName}\` 与内建目标类型 \`${typeHeadName(ft)}\` 均非当前包定义（next/01 §1.4）`, d.span);
          }
        }
      }
      // S1.3 验收 M3：`impl Trait for C` 的 self 定型为 for 后的具体类型（d.target 是 trait 名）
      const selfT: TypeExpr =
        d.forType ??
        ({ kind: "TypeName", path: [...d.target.path], segArgs: d.target.segArgs.map((a) => [...a]), span: d.target.span, declKey: d.target.declKey, declSegs: d.target.declSegs } as TypeExpr);
      const ownerName = selfT.kind === "TypeName" ? nomName(selfT) : typeHeadName(selfT);
      // P-24：impl 实体提前取——重复判定按结构目标（`impl Tr for Vec<i64>`/`Vec<u8>` 不同实体）
      const me = idx.implEntities.find((x) => x.decl === d);
      const implKey = me !== undefined ? implIdOf(me) : ownerName;
      if (d.forType !== null) {
        const trName = nomName(d.target);
        const traitImplKey = `tr|${implKey}`;
        if (seenTraitImpls.has(traitImplKey)) {
          diag(E0317, `重复的 trait 实现 \`impl ${trName} for ${ownerName}\``, d.span);
        }
        seenTraitImpls.add(traitImplKey);
        if (trName === "Eq") {
          const hasOpEqInBlock = d.members.some(
            (m) => m.kind === "FnDecl" && operatorOf(m, null) === "==",
          );
          if (!hasOpEqInBlock) {
            if (seenEqSources.has(implKey)) {
              diag(E0317, `类型 \`${ownerName}\` 同时声明了 \`@operator("==")\` 与独立的 \`impl Eq for ${ownerName}\``, d.span);
            }
            seenEqSources.add(implKey);
          }
        }
        if ((trName === "Hash" || trName === "Ord") && !explicitEqFor(idx, d.forType!)) {
          diag(
            E0511,
            `实现 \`impl ${trName} for ${ownerName}\` 必须同时显式提供相等实现（\`impl Eq for ${ownerName}\` 或 \`@operator("==")\`，成组覆写铁律 next/01 §1.2）`,
            d.span,
          );
        }
      }
      // S1-7：错误类型的 impl 禁止定义合成方法族（除 `message` 可覆写）；命中即 E0218
      const ownerDecl = idx.enums.get(nomName(d.target));
      if (ownerDecl !== undefined && ownerDecl.kind === "ErrorDecl") {
        for (const m of d.members) {
          if (m.kind === "FnDecl" && (SYNTH_ERROR_METHODS as readonly string[]).includes(m.name)) {
            diag(E0218, `错误类型 \`${ownerDecl.name}\` 的 impl 不能定义合成方法 \`${m.name}\`（仅 \`message\` 可覆写）`, m.span);
          }
        }
      }
      // E0228（core/02 §3.4 第 4 条，台账 D115）：名为 drop 的成员位置或形状非法——钩子只能是固有 impl 上的 `fn drop(own self) -> void`
      for (const m of d.members) {
        if (m.kind === "FnDecl" && dropMemberKind(m, hostOfImpl(d)) === "illegal") {
          diag(E0228, `\`drop\` 成员非法：${dropIllegalReason(m, hostOfImpl(d))}`, m.span);
        }
      }
      // P-24/R8：impl 目标模式合法性（E0516）、特化 drop（E0517）、同名成员目标重叠（E0317）
      {
        if (me !== undefined) {
          const illegalTarget = (p: ImplPat): boolean =>
            p.k === "p" || p.k === "oth" ||
            (p.k === "nul" && p.inner.k === "p") ||
            // P-20 裁定 9（next/05 §1.1）：引用构造器（heap / handle / handle(own) / borrow 等）一律不是 impl 目标，不止裸形参内层
            p.k === "ref";
          if (illegalTarget(me.target) || me.malformed !== null) {
            const why = me.malformed !== null ? `（${me.malformed}）` : "（裸形参/dyn/不可匹配形态不允许作 impl 目标，P-24 IT-1…9）";
            diag(E0516, `impl 目标 \`${showType(me.forType)}\` 不是合法实现目标${why}`, d.target.span);
          } else if (me.target.k === "t") {
            const hd = idx.structs.get(me.target.name) ?? idx.onlyEnums.get(me.target.name);
            const need = hd !== undefined && hd.typeParams.length > 0;
            if (need && me.target.args.length === 0) {
              diag(E0516, `impl 目标 \`${showType(me.forType)}\` 缺泛型实参：泛型头须写全形参模式（如 \`impl<T> ${me.target.name}<T>\`，P-24 IT-1）`, d.target.span);
            }
          }
          const isDropTgtOk =
            me.target.k === "t" &&
            me.target.args.every((a) => a.k === "p") &&
            new Set(me.target.args.map((a) => (a as { name: string }).name)).size === me.target.args.length;
          for (const m of d.members) {
            if (m.kind === "FnDecl" && isDropHook(m, hostOfImpl(d)) && !isDropTgtOk) {
              diag(E0517, `drop 只能定义在非泛型目标或「每个实参都是互不相同的 impl 形参」的目标上（\`${showType(me.forType)}\` 是特化目标，next/01 §1.5 IT-7）`, m.span);
            }
          }
          for (const [mem, provs] of idx.memberAll) {
            const mine = provs.find((p) => p.entity === me);
            if (mine === undefined) continue;
            for (const other of provs) {
              if (other.entity.id >= me.id) continue;
              // P-24 §5：织入的默认方法体同样算提供者——viaDefault 与手写体同名同目标也算重叠
              if (unifyPat(me.target, other.entity.target, new Map())) {
                diag(
                  E0317,
                  `impl 目标 \`${showType(me.forType)}\` 与 \`${showType(other.entity.forType)}\` 在成员 \`${mem}\` 上重叠（同名方法两份提供，P-24 不相交特化）`,
                  d.span,
                );
              }
            }
          }
          // 台账 D188（用户裁定 R9；next/01 §1.2 第 3 条“包级全局唯一性”、§1.5 IT-4(c)）：同一 `(算符, 元数)` 在可合一目标上至多一个提供者，
          // 方法名不同也算；含织入的默认体（R6）。同名的已由上面的成员重叠报过，不叠报
          for (const [key, provs] of idx.opCands) {
            const suffix = key.split(".").slice(-2).join(".");
            for (const mine of provs) {
              if (mine.entity !== me) continue;
              for (const [key2, provs2] of idx.opCands) {
                if (key2.split(".").slice(-2).join(".") !== suffix) continue;
                for (const other of provs2) {
                  if (other.entity.id >= me.id || other.fn.name === mine.fn.name) continue;
                  if (unifyPat(me.target, other.entity.target, new Map())) {
                    diag(
                      E0317,
                      `impl 目标 \`${showType(me.forType)}\` 与 \`${showType(other.entity.forType)}\` 都提供算符 \`@operator("${suffix.slice(0, suffix.lastIndexOf("."))}")\`（\`${mine.fn.name}\` / \`${other.fn.name}\`），同一算符在可合一目标上至多一个提供者（next/01 §1.2 第 3 条、§1.5 IT-4(c)）`,
                      d.span,
                    );
                  }
                }
              }
            }
          }
        }
      }
      // 台账 D28（2026-11-09 用户裁定，surface/02 §7 第 3 条）：同一 struct 的字段名与方法名共享成员命名空间，`impl` 处重名报 E0317
      // 内建 `@builtin(opaque_struct, layout = "fields")` 的字段是布局描述（`Vec` 的 `len` / `cap`），不是用户可访问成员，不在此列
      const ownerStruct = selfT.kind === "TypeName" ? idx.structs.get(nomName(selfT)) : undefined;
      if (ownerStruct !== undefined && !ownerStruct.attrs.some((a) => a.name === "builtin")) {
        const fieldNames = new Set<string>();
        for (const f of ownerStruct.members) if (f.kind === "FieldDecl") fieldNames.add(f.name);
        for (const m of d.members) {
          if (m.kind === "FnDecl" && fieldNames.has(m.name)) {
            diag(E0317, `结构体 \`${ownerStruct.name}\` 的字段 \`${m.name}\` 与方法 \`${m.name}\` 同名，字段与方法共享一个成员命名空间`, m.span);
          }
        }
      }
      const implBounds = extractBounds(d.typeParams);
      const implSets = extractCandidateSets(d.typeParams, undefined, false);
      const implConstParams = extractConstParams(d.typeParams);
      for (const m of d.members) {
        if (m.kind === "FnDecl") {
          const implTraitMember = d.forType !== null ? traitMemberOf(idx.traits.get(nomName(d.target)), m) : null;
          validateOperatorMethod(m, ownerName, selfT, seenOperators, implKey, implTraitMember);
          if (operatorOf(m, implTraitMember) === "==") {
            if (seenEqSources.has(implKey)) {
              diag(E0317, `类型 \`${ownerName}\` 重复定义了相等比较（\`@operator("==")\` 与 \`impl Eq\` 冲突）`, m.span);
            }
            seenEqSources.add(implKey);
          }
          visitFn(m, selfT, implBounds, implSets, implConstParams);
        } else if (m.kind === "ConstDecl") {
          // S5b1-6（第 2 类值位置）：impl 成员常量初值走 check——按声明类型兼容
          check(m.value, m.type, new Map(), "常量初值");
        }
      }
      if (d.forType !== null) checkTraitImpl(d, idx, diag, (n) => importedNames.has(n));
    } else if (d.kind === "TraitDecl") {
      const trBounds = extractBounds(d.typeParams);
      // R8：trait 默认体内 `self.q()`——self 绑定为 Self 类型，Self 以本 trait 为 bound，
      // `findTraitBoundMethod("Self",…)` 沿 bound 解析成员
      trBounds.set("Self", new Set([uOf(d.name)]));
      const selfTy: TypeExpr = { kind: "TypeName", path: ["Self"], segArgs: [[]], span: d.span };
      const trSets = extractCandidateSets(d.typeParams, undefined, false);
      const trConstParams = extractConstParams(d.typeParams);
      for (const m of d.members) {
        if (m.kind === "FnDecl" && dropMemberKind(m, "trait") === "illegal") {
          diag(E0228, `\`drop\` 成员非法：${dropIllegalReason(m, "trait")}`, m.span);
        }
        if (m.kind === "FnDecl") {
          validateOperatorMethod(m, "Self", null, null);
          visitFn(m, m.params.some((p) => p.isSelf) ? selfTy : null, trBounds, trSets, trConstParams);
        }
      }
    } else if (d.kind === "ConstDecl") {
      // S5b1-6（第 2 类值位置）：顶层常量初值走 check——按声明类型兼容（core/01 §1.4 检查位）
      check(d.value, d.type, new Map(), "常量初值");
    } else if (d.kind === "StaticDecl") {
      const hasTls = d.attrs.some((a) => a.name === "tls");
      const stTy = expandTypeAlias(d.type) ?? d.type;
      const isShared = stTy.kind === "TypeRef" && stTy.ctor === "shared";
      const isFiberLocal = stTy.kind === "TypeName" && nomName(stTy) === "FiberLocal";
      const isThreadLocal = stTy.kind === "TypeName" && nomName(stTy) === "ThreadLocal";
      if (!hasTls && !isShared && !isFiberLocal && !isThreadLocal) {
        diag(
          E0704,
          `顶层 \`static ${d.name}\` 的类型必须为 \`shared(mode) T\`、\`FiberLocal<T>\` 或 \`ThreadLocal<T>\`（编译期常量请改用 \`const\`）`,
          d.span,
        );
      }
      if (hasTls || isThreadLocal) {
        const innerTy = isThreadLocal ? (stTy.segArgs[stTy.segArgs.length - 1]?.[0] ?? null) : stTy;
        if (innerTy !== null && domainBoundType(predIx, innerTy) === "yes") {
          diag(
            E0713,
            `\`ThreadLocal\` 静态项 \`${d.name}\` 的载荷类型 \`${typeHeadName(innerTy)}\` 含 \`DomainBound\` 域绑定类型，禁止存入线程局部存储`,
            d.span,
          );
        }
      }
      // S5b1-6（第 2 类值位置）：static 初值走 check——按声明类型兼容
      check(d.value, d.type, new Map(), "static 初值");
    } else if (d.kind === "BlueprintAssert") {
      // 台账 D65：蓝图测试围栏的单行断言 `expr => expected` / `expr => err(E)` 的表达式是值位置，与测试块里的语句同样定型。
      // 左侧无期望类型；右侧的期望值按左侧的成功类型（`T ! E` 取 `T`）检查。`err(E)` 的类型名由 jrt 比较运行期标签，这里不另查
      check(d.expr, null, new Map(), "蓝图断言");
      if (d.expected !== null) {
        const lt = expandTypeAlias(synth(d.expr, new Map()));
        check(d.expected, lt === null ? OPAQUE : lt.kind === "TypeResult" ? lt.ok : lt, new Map(), "蓝图断言的期望值"); // 左侧推不出时不再级联
      }
    } else if (d.kind === "BlueprintTestBlock") {
      // surface/02 §3：测试块体按 `-> void!` 函数体处理——`?` 传播出的错误即该测试失败，错误通道是 AnyError
      const savedCtx = ctx;
      ctx = { ...ctx, retError: { kind: "ErrorAny", explicit: false, span: d.span } as ErrorSpec, nullableRet: "no" };
      blockLits(d.body, null, new Map());
      ctx = savedCtx;
    } else if (d.kind === "SpinFnDecl") {
      blockLits(d.body, null, new Map());
    }
  }

  for (const col of detectTypeIdCollisions(typeIdEntries)) {
    diag(
      E0341,
      `64 位类型指纹碰撞（id=0x${col.id.toString(16)}）：\`${col.firstKey}\` 与 \`${col.secondKey}\` 产生了相同的 type_id`,
      col.span,
    );
  }

  // 二次复验 R-M2：gated 记账结算——本模块若门禁未命中（程序会被接受却含延迟域接触），逐点补报能力缺口
  if (!moduleGated) {
    for (const p of gatedPending) {
      diag(E0348, `${p.where}：值的类型在本位置推不出（检查器能力缺口）`, p.span);
    }
  }

  // R8：泛型实例化结算——多趟归并后仍是占位（合一始终落空）的实参槽不可运行，
  // 按 §10.7 第 2 项以 E0345 收口（`nn()`、`p.mm<T>()`、`W.az()` 未定向 T）
  const undetSeen = new Set<string>();
  const reportUndet = (e: Expr, ph: readonly boolean[] | undefined): void => {
    if (ph === undefined || !ph.some((x) => x)) return;
    const key = `${e.span.file}:${e.span.startLine}:${e.span.startCol}:${e.kind}`;
    if (undetSeen.has(key)) return;
    undetSeen.add(key);
    diag(E0345, "调用的泛型实参无法从实参与期望类型推出（存在始终未定的类型形参）", e.span);
  };
  // ph 对齐 [implArgs, dictArgs]——impl 层占位只在「形参是目标模式变量且匹配未绑定」
  // 时记入（`W.az()` 的 T 无来源）；具体 impl 的 tpPos 回退槽不记
  for (const [e, n] of notes.callInst) reportUndet(e, n.ph);
  for (const [e, n] of notes.ctorInst) reportUndet(e, n.ph);
  for (const [e, msg] of assocAmbig) {
    if (assocOverlap.has(e)) continue;
    if (notes.callInst.get(e)?.v.implId === undefined) diag(E0518, msg, e.kind === "CallExpr" ? e.callee.span : e.span);
  }

  // R9-M5（next/01 §3.4）：泛型函数名作值而没有经 fn 期望类型实例化（无注解）——前导无从补，拒绝
  {
    const genericFns = new Set([...idx.fns.values()].filter((f) => f.typeParams.length > 0).map((f) => f.name));
    const scan = (body: unknown, bound: ReadonlySet<string>): void => {
      const walk = (x: unknown, calleeSkip: unknown): void => {
        if (Array.isArray(x)) { for (const y of x) walk(y, calleeSkip); return; }
        if (x === null || typeof x !== "object") return;
        const o = x as Record<string, unknown>;
        if (o.kind === "IdentExpr" && x !== calleeSkip && typeof o.name === "string" && genericFns.has(o.name) && !bound.has(o.name)) {
          if (!notes.callInst.has(x as Expr) && !errReportedAt((x as Expr).span)) {
            diag(E0345, `泛型函数 \`${o.name}\` 作值须进入 fn 类型位置，由期望类型确定类型实参`, (x as Expr).span);
          }
          return;
        }
        for (const k of Object.keys(o)) {
          if (NON_CHILD_KEYS.has(k)) continue;
          walk(o[k], o.kind === "CallExpr" ? o.callee : null);
        }
      };
      walk(body, null);
    };
    const boundNames = (fn: FnDecl): Set<string> => {
      const s = new Set<string>(fn.params.map((p) => p.name));
      const col = (x: unknown): void => {
        if (Array.isArray(x)) { for (const y of x) col(y); return; }
        if (x === null || typeof x !== "object") return;
        const o = x as Record<string, unknown>;
        if ((o.kind === "VarStmt" || (typeof o.kind === "string" && (o.kind.endsWith("Pattern") || o.kind === "ClosureParam"))) && typeof o.name === "string") s.add(o.name);
        for (const k of Object.keys(o)) if (!NON_CHILD_KEYS.has(k)) col(o[k]);
      };
      col(fn.body);
      return s;
    };
    for (const it of file.items) {
      if (it.kind === "FnDecl" && it.body !== null) scan(it.body, boundNames(it));
      if (it.kind === "ImplDecl") for (const m of it.members) if (m.kind === "FnDecl" && m.body !== null) scan(m.body, boundNames(m));
    }
  }

  // S5e（覆盖不变式，S5 设计 §4 表第 10 类）：类型里内嵌的常量表达式（数组长度 `[N]T`、`[1 + 2]T`、`[sizeof<U>()]T`，
  // 常量实参 `W<(2 + 2)>`）也是值位置，期望类型为 `isize` 或对应常量形参的类型。它们的取值规则（E0344 等）由常量求值
  // 判定，这里只把类型写上：常量形参取其声明类型，全局 / 关联常量取其声明类型，整数字面量与算术按 `isize`，其余按 synth
  {
    const constTyOf = (name: string, cps: ReadonlyMap<string, TypeExpr>): TypeExpr | null =>
      cps.get(name) ?? idx.constDecls.get(name)?.type ?? null;
    const typeConstExpr = (x: Expr, want: TypeExpr, cps: ReadonlyMap<string, TypeExpr>): void => {
      if (x.ty !== undefined) return;
      let t: TypeExpr | null = null;
      if (x.kind === "IdentExpr") t = constTyOf(x.name, cps);
      else if (x.kind === "LiteralExpr" && x.litKind === "int") t = want;
      else if (x.kind === "UnaryExpr" && x.op === "-") { typeConstExpr(x.operand, want, cps); t = x.operand.ty ?? want; }
      else if (x.kind === "BinaryExpr") {
        typeConstExpr(x.left, want, cps);
        typeConstExpr(x.right, want, cps);
        t = x.left.ty ?? want;
      } else t = probeType(x, new Map(cps));
      commitTy(x, t ?? want);
    };
    const walkTypes = (node: unknown, cps: ReadonlyMap<string, TypeExpr>): void => {
      if (Array.isArray(node)) { for (const y of node) walkTypes(y, cps); return; }
      if (node === null || typeof node !== "object") return;
      const o = node as Record<string, unknown>;
      let inner = cps;
      if (Array.isArray(o.typeParams) && (o.kind === "FnDecl" || o.kind === "StructDecl" || o.kind === "EnumDecl" || o.kind === "ImplDecl" || o.kind === "ErrorDecl" || o.kind === "TraitDecl" || o.kind === "TypeAliasDecl")) {
        const m = new Map(cps);
        for (const tp of o.typeParams as { name: string; isConst?: boolean; constType?: TypeExpr | null }[]) {
          if (tp.isConst && tp.constType) m.set(tp.name, tp.constType);
        }
        inner = m;
      }
      if (o.kind === "TypeArray" && o.lenExpr !== undefined) typeConstExpr(o.lenExpr as Expr, ISIZE, inner);
      if (o.kind === "TypeConstArg") typeConstExpr(o.expr as Expr, ISIZE, inner);
      // 数组构造头的长度（S5 设计 §4 表第 8 类，`isize`）；动态长度（`new stack [n]T`）已由兼容判定定型，这里跳过
      if (o.kind === "ArrayHead") typeConstExpr(o.len as Expr, ISIZE, inner);
      for (const k of Object.keys(o)) {
        if (NON_CHILD_KEYS.has(k)) continue;
        walkTypes(o[k], inner);
      }
    };
    walkTypes(file.items, new Map());
  }

  // S5b1-1 自检（测试打开 probeInvariantCheck）：全文件每个 Expr 过一次探阶段，
  // 断言诊断表、五张注解表、实例化/歧义/gated/常量环记账与节点 ty/inst 零变化
  if (probeInvariantCheck.on) probeSelfCheck();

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
  // 台账 D23：结构比较跳过 `grouped`、`pipe`（括号透明，D12）——`requires (k) > -1` 与 `requires k > -1` 同键
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k) && !SYNTAX_MARK_KEYS.has(k)).sort().map((k) => `${k}:${keyOf(o[k])}`).join(",")}}`;
}

/** 无实参的单段类型名；`W<T>` 与 `Self.X` 都不是。 */
function bareTypeName(t: TypeExpr): string | null {
  if (t.kind !== "TypeName" || t.path.length !== 1) return null;
  if ((t.segArgs[0]?.length ?? 0) !== 0) return null;
  return t.path[0] ?? null;
}

/**
 * 与 impl 的 for 类型同一写法，或（仅当 for 类型本身无实参时）裸属主名。
 * `impl<T> Mk for W<T>` 里写 `W<T>` 是 Self；写裸 `W` 不是。
 */
function isSelfType(t: TypeExpr, selfName: string | null, forType: TypeExpr | null): boolean {
  if (t.kind !== "TypeName") return false;
  const bare = bareTypeName(t);
  if (bare === "Self") return true;
  if (forType !== null && keyOf(t) === keyOf(forType)) return true;
  return bare !== null && bare === selfName && forType !== null && bareTypeName(forType) === selfName;
}

/** 签名节点规范化：Self 与 for 类型递归折成同一记号；投影先于 Self 判定。深度有上限。 */
function keyNorm(
  x: unknown,
  selfName: string | null,
  assoc: ReadonlyMap<string, TypeExpr>,
  forType: TypeExpr | null,
  depth: number,
): string {
  if (depth > 64) return "?";
  if (x === null || x === undefined) return "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map((y) => keyNorm(y, selfName, assoc, forType, depth + 1)).join(",")}]`;
  const t = x as TypeExpr;
  if (t.kind === "TypeName") {
    if (t.path.length === 2 && (t.path[0] === "Self" || t.path[0] === selfName)) {
      const bound = assoc.get(t.path[1] ?? "");
      if (bound !== undefined) return keyNorm(bound, selfName, assoc, forType, depth + 1);
    }
    if (isSelfType(t, selfName, forType)) return `Self:=${selfName ?? "?"}`;
  }
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k)).sort().map((k) => `${k}:${keyNorm(o[k], selfName, assoc, forType, depth + 1)}`).join(",")}}`;
}

/** 签名比较：序列化时将 trait 侧的 Self 与「写出来等于 for 类型」的写法归一；
 *  `Self.X` / `Owner.X` 关联类型投影经 impl `type X = T` 绑定解析到具体类型 */
function sigKey(t: TypeExpr | null, selfName: string | null, assoc: ReadonlyMap<string, TypeExpr>, forType: TypeExpr | null): string {
  if (t === null) return "void";
  return keyNorm(t, selfName, assoc, forType, 0);
}

/** 形参/返回签名形状兼容（不含契约；契约由里氏校验另查） */
function sigCompat(
  traitM: FnDecl,
  implM: FnDecl,
  ownerName: string,
  assoc: ReadonlyMap<string, TypeExpr>,
  forType: TypeExpr | null,
): boolean {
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
    if (sigKey(tp.type, ownerName, assoc, forType) !== sigKey(ip.type, ownerName, assoc, forType)) return false;
  }
  const tr = traitM.ret === null ? "void" : sigKey(traitM.ret.type, ownerName, assoc, forType);
  const ir = implM.ret === null ? "void" : sigKey(implM.ret.type, ownerName, assoc, forType);
  return tr === ir;
}

const contractKeys = (m: FnDecl, kind: "RequiresClause" | "EnsuresClause"): string[] =>
  m.contracts.filter((c) => c.kind === kind).map((c) => keyOf(c.expr));

/** 顶层 `&&` 合取拆分（`a && b` → [a, b]） */
function conjuncts(e: Expr): Expr[] {
  return e.kind === "BinaryExpr" && e.op === "&&" ? [...conjuncts(e.left), ...conjuncts(e.right)] : [e];
}

/** 字面量 `true`：任何前置条件集都蕴含它，永不构成加严 */
const isTrueLit = (e: Expr): boolean => e.kind === "LiteralExpr" && e.litKind === "bool" && e.value === "true";

/** `x >= 5` / `5 <= x` / `x == 5` 归一为 {lhs, dir, val}（无证明器时的轻量蕴含域）。
 *  整数域按裁定折算：`x > K ≡ x >= K+1`、`x < K ≡ x <= K-1`；浮点严格序保留 gt/lt。 */
interface RelBound { readonly lhs: string; readonly dir: "ge" | "le" | "eq" | "gt" | "lt"; readonly val: number }
function numLit(e: Expr): { readonly v: number; readonly isInt: boolean } | null {
  if (e.kind === "LiteralExpr" && (e.litKind === "int" || e.litKind === "float")) return { v: Number(e.value), isInt: e.litKind === "int" };
  // S4 设计 §2 表第 4 处：负号直接作用于整数字面量（操作数没加括号）
  if (e.kind === "UnaryExpr" && e.op === "-" && e.operand.kind === "LiteralExpr" && !e.operand.grouped && e.operand.litKind === "int") return { v: -Number(e.operand.value), isInt: true };
  return null;
}
function relBound(e: Expr): RelBound | null {
  if (e.kind !== "BinaryExpr") return null;
  const mk = (lhs: string, op: string, lit: { v: number; isInt: boolean }): RelBound | null => {
    if (op === "==") return { lhs, dir: "eq", val: lit.v };
    if (op === ">") return lit.isInt ? { lhs, dir: "ge", val: lit.v + 1 } : { lhs, dir: "gt", val: lit.v };
    if (op === ">=") return { lhs, dir: "ge", val: lit.v };
    if (op === "<") return lit.isInt ? { lhs, dir: "le", val: lit.v - 1 } : { lhs, dir: "lt", val: lit.v };
    if (op === "<=") return { lhs, dir: "le", val: lit.v };
    return null;
  };
  const lv = numLit(e.right), rv = numLit(e.left);
  if (lv !== null) return mk(keyOf(e.left), e.op, lv);
  if (rv !== null) {
    const flip: Record<string, string> = { ">": "<", "<": ">", ">=": "<=", "<=": ">=", "==": "==" };
    return mk(keyOf(e.right), flip[e.op] ?? e.op, rv);
  }
  return null;
}

/** 关系域蕴含：bound a 是否蕴含 bound b（同 lhs 才可比） */
function boundImplies(a: RelBound, b: RelBound): boolean {
  if (a.lhs !== b.lhs) return false;
  switch (b.dir) {
    case "ge": return (a.dir === "ge" || a.dir === "gt" || a.dir === "eq") && a.val >= b.val;
    case "gt": return (a.dir === "gt" && a.val >= b.val) || ((a.dir === "ge" || a.dir === "eq") && a.val > b.val);
    case "le": return (a.dir === "le" || a.dir === "lt" || a.dir === "eq") && a.val <= b.val;
    case "lt": return (a.dir === "lt" && a.val <= b.val) || ((a.dir === "le" || a.dir === "eq") && a.val < b.val);
    case "eq": return a.dir === "eq" && a.val === b.val;
  }
}

/** 条款 a 蕴含条款 b：b 为 `true` 恒成立；否则 b 的每个合取子句均被 a 覆盖 */
function clauseImplies(a: Expr, b: Expr): boolean {
  return conjuncts(b).every((bc) => singleImplies(a, bc));
}
function singleImplies(a: Expr, b: Expr): boolean {
  if (isTrueLit(b)) return true;
  if (keyOf(a) === keyOf(b)) return true;
  const ba = relBound(a), bb = relBound(b);
  return ba !== null && bb !== null && boundImplies(ba, bb);
}

/** 可证明的"不满足"（E0508 用）：同 lhs 关系域上 i 的界不覆盖 t 的界 → i 必不蕴含 t */
function provablyNotImplies(i: Expr, t: Expr): boolean {
  const bi = relBound(i), bt = relBound(t);
  return bi !== null && bt !== null && bi.lhs === bt.lhs && !boundImplies(bi, bt);
}

/**
 * §1.4：`impl Trait for Type` 定义处兼容校验。
 * - 覆盖：trait 的抽象方法须由 impl 块内方法或 Type 自身方法覆盖（空块盖章）；
 *   关联类型因 impl 文法无 `type` 绑定位暂跳过（§8.5 S1-10 已裁定加产生式，见 impl_type_binding）。
 * - E0507：impl requires 某子句不被 trait 前置条件集蕴含且非 `true` → 可证明加严才报。
 * - E0508：trait ensures 某子句既不被 impl 覆盖、又有同 lhs 界可证明不蕴含 → 才报；
 *   证明不了按未证明处理，由 ensures 织入与契约 fuzz 运行期兜底（2026-10-30 裁定）。
 * - E0506 效果子集律依赖 S1.4 effect_inferencer，本片不实现。
 * - 包级孤儿规则依赖 M4 模块图（包归属），单文件内两声明同包恒满足，随模块卷回归。
 */
function checkTraitImpl(
  d: ImplDecl,
  idx: DeclIndex,
  diag: (code: FixCode, msg: string, span: SourceSpan) => void,
  isImported: (name: string) => boolean,
): void {
  const tname = nomName(d.target);
  const tr = idx.traits.get(tname);
  if (tr === undefined) {
    // 未知名按 Q4 不连坐（名称解析层另报）；解析到非 trait 声明才报"目标不是 trait"
    const other = idx.structs.get(tname) ?? idx.enums.get(tname) ?? idx.fns.get(tname);
    if (other !== undefined) {
      diag(E0511, `impl 目标 \`${d.target.path.join(".")}\` 不是 trait（解析到非 trait 声明）`, d.target.span);
    } else {
      // 找不到声明：导入的外部 trait（surface/02 §7 第 7 条，不判）；其余未声明名由 resolver 报 E0347（D29）
      skip("E0511", isImported(tname) || isImported(d.target.path[0]!) ? "external" : "reported", `${d.target.path.join(".")}`);
    }
    return;
  }
  const ownerT = d.forType!;
  const ownerName = ownerT.kind === "TypeName" ? nomName(ownerT) : keyOf(ownerT);
  // S1-10：impl 内 `type X = T` 关联类型绑定（签名中 `Self.X` / `Owner.X` 投影经它解析）
  const assoc = new Map<string, TypeExpr>();
  for (const m of d.members) if (m.kind === "AssocTypeBinding") assoc.set(m.name, m.bound);
  // `delegate Trait to self.x` 合成整个协议（impl 块内或目标类型结构体内均可声明）
  const delegated = d.members.some((m) => m.kind === "DelegateClause" && nomName(m.target) === tname)
    || idx.structs.get(ownerName)?.members.some((m) => m.kind === "DelegateClause" && nomName(m.target) === tname) === true;
  for (const mem of tr.members) {
    if (mem.kind === "AssocTypeDecl") {
      // S1-10：trait 的每个关联类型须在 impl 中有绑定（delegate 合成的协议整体豁免）
      if (!assoc.has(mem.name) && !delegated) {
        diag(E0511, `\`impl ${tr.name} for ${ownerName}\` 缺关联类型 \`${mem.name}\` 的绑定（写 \`type ${mem.name} = …\`）`, d.span);
      }
      continue;
    }
    if (mem.kind !== "FnDecl") continue;
    // P-24/R8：Type 自身方法兜底按实体级目标匹配（`impl<T> W<T>` 的方法覆盖 `impl A for W<i32>`）
    const cand = d.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === mem.name)
      ?? inherentProviderFor(idx, mem.name, d.forType!) ?? undefined;
    if (cand === undefined && (delegated || mem.body !== null)) continue; // delegate 合成 / trait 默认体兜底：不强制覆盖
    if (cand === undefined || !sigCompat(mem, cand, ownerName, assoc, d.forType!)) {
      diag(E0511, `\`impl ${tr.name} for ${ownerName}\` 未满足 trait 方法 \`${mem.name}\`（缺失或签名不符）`, d.span);
      continue;
    }
    // §1.4：requires/ensures 未声明 = 直接继承 trait（无违例）；声明了才做蕴含比较。
    // 裁定（2026-10-30）：只在可证明违例时报码，证明不了不报错（运行期兜底）。
    if (cand.contracts.some((c) => c.kind === "RequiresClause")) {
      const trReq = mem.contracts.filter((c): c is Extract<typeof c, { kind: "RequiresClause" }> => c.kind === "RequiresClause")
        .map((c) => c.expr);
      const trBounds: RelBound[] = trReq.flatMap((t) => conjuncts(t).map(relBound).filter((b): b is RelBound => b !== null));
      // M3：trait 前置含任一不可解释子句（relBound 为空且非 true）时整体不报——
      // 该子句可能已约束 impl 子句涉及的左值，"满足 trait 却不满足 impl"的取值构造不出来。
      const trUninterp = trReq.flatMap(conjuncts).some((cj) => !isTrueLit(cj) && relBound(cj) === null);
      for (const c of cand.contracts) {
        if (c.kind !== "RequiresClause" || trUninterp) continue;
        // 可证明加严才报（裁定口径，与 E0508 对称）：impl 子句须落在关系域，
        // 且同 lhs 上无 trait 界蕴含它——此时可构造"满足 trait 前置却不满足 impl 前置"的取值
        // （trait 未约束该左值 = 无界可查，impl 加界即加严）。调用/析取/跨变量等证不了 → 不报。
        const provable = conjuncts(c.expr).some((cj) => {
          if (isTrueLit(cj) || trReq.some((t) => clauseImplies(t, cj))) return false;
          const bcj = relBound(cj);
          if (bcj === null) return false;
          return !trBounds.some((bt) => bt.lhs === bcj.lhs && boundImplies(bt, bcj));
        });
        if (provable) {
          diag(E0507, `impl 方法 \`${mem.name}\` 的 requires 可证明严于 trait 声明`, c.span);
        }
      }
    }
    if (cand.contracts.some((c) => c.kind === "EnsuresClause")) {
      const implEns = cand.contracts.filter((c) => c.kind === "EnsuresClause").map((c) => c.expr);
      const provablyMissing = mem.contracts
        .filter((c): c is Extract<typeof c, { kind: "EnsuresClause" }> => c.kind === "EnsuresClause")
        .map((c) => c.expr)
        .filter((t) => conjuncts(t).some((tc) =>
          !implEns.some((i) => clauseImplies(i, tc))
          && implEns.some((i) => conjuncts(i).some((ic) => provablyNotImplies(ic, tc)))));
      if (provablyMissing.length > 0) {
        diag(E0508, `impl 方法 \`${mem.name}\` 的 ensures 可证明弱于 trait 声明的后置条件`, cand.span);
      }
    }
  }
}

function checkErrorDecl(
  d: ErrorDecl,
  idx: DeclIndex,
  diag: (code: FixCode, msg: string, span: SourceSpan) => void,
): void {
  const isErrorTypeName = (t: TypeExpr): boolean =>
    t.kind === "TypeName" && (nomName(t) === "AnyError" || idx.enums.get(nomName(t))?.kind === "ErrorDecl");
  const isStringField = (t: TypeExpr): boolean =>
    t.kind === "TypeName" && nomName(t) === "String";
  const isViewType = (t: TypeExpr): boolean =>
    (t.kind === "TypeName" && nomName(t) === "str") || t.kind === "TypeSlice";

  const byteOf = (t: TypeExpr, depth = 0): number | null => {
    if (depth > 6) return null;
    switch (t.kind) {
      case "TypeName": {
        const n = nomName(t);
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
      const n = nomName(t);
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
