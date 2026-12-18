// ============================================================================
// verify/ownership/context —— Layer 1：OwnershipCtx 四分组上下文、诊断码表、Binding 帧栈与 Drop 账本
// DAG 拓扑：Layer 1（零 verify/ownership/* 内部依赖）
// ============================================================================

import type { SourceSpan } from "../../frontend/span.ts";
import type { SemaDiagnostic } from "../../diagnostics/sema_diag.ts";
import { type Block as CoreBlock, type Expr as CoreExpr, type TypeExpr, keyOf } from "../../core/ast.ts";
import { BASE_BUILTIN_INDEX } from "../../sema/builtin_index.ts";
import type { CoreType, MethodSig, ParamMode } from "../../core/types.ts";
import { buildCoreDropEffEnv, type DropEffEnv } from "../../sema/drop_eff.ts";
import type { BcExpr, BcFn, BcParam, BcModule, BindSel } from "../borrow_cfg/ir.ts";
import { expandSurfaceTypeAlias, toCoreType } from "../borrow_cfg/build.ts";
import { exprCrossesGcEdge, exprInvolvesGc } from "../gc/gc_ownership.ts";
import { skip } from "../skip_audit.ts";
import { displayName, fullForm } from "../../sema/type_names.ts";
import { type ViewScope, autoDeref, builtinSig, elemType, fieldType as coreFieldType, hasUnknown, isAssocProjName, isExclusiveViewCore, isView, peelNullable, resolveBcAssocOwner, selectOperator, storageClass, type TypeEnv, type Storage } from "../borrow_cfg/types.ts";
import type { ArenaDomainSource } from "../arena/index.ts";

export type SemaCode =
  | "E0106_READONLY_PARAM_MUTATION"
  | "E0201_USE_AFTER_OWN"
  | "E0202_VIEW_INVALIDATION"
  | "E0203_VIEW_STRUCT_ESCAPE"
  | "E0205_STACK_CLOSURE_ESCAPE"
  | "E0207_LOCAL_VIEW_RETURN_ESCAPE"
  | "E0208_MOVE_OUT_OF_SHARED_GC"
  | "E0211_IMPLICIT_MOVE_FORBIDDEN"
  | "E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN"
  | "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP"
  | "E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN"
  | "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN"
  | "E0219_DROP_HOOK_CONSUMES_SELF"
  | "E0220_DIRECT_DROP_HOOK_CALL"
  | "E0221_DROP_NOTHING_TO_RELEASE"
  | "E0225_COPY_CAPTURE_NOT_COPYABLE"
  | "E0226_DROP_HOOK_ON_VIEW_TYPE"
  | "E0322_ARENA_REF_OUTLIVES_DOMAIN"
  | "E0325_ARENA_BORROW_OF_TRIVIAL"
  | "E0328_ARENA_VIEW_ESCAPES_CALL"
  | "E0348_TYPE_NOT_PROVABLE"
  | "W0201_GUARD_ESCAPE"
  | "W0203_REDUNDANT_OWN"
  | "W0306_ARENA_MUT_SLICE_NARROWING"
  | "E0227_RCHECK_GUARD_ESCAPES_FENCE"
  | "W0202_FLOW_IMPL_WIDENED";


export const FIX: Record<SemaCode, string> = {
  E0106_READONLY_PARAM_MUTATION: "只读借用或只读视图（如 `[]T`）不能改。需要写切片元素请用 `mut []T` / `.as_mut_slice()`；普通形参改成 `mut` 并在调用处写 `f(mut x)`；本地重绑用 `var`；若命中独占视图借用期禁读，请改为行内临时值传参（如 `f(v.as_mut_slice())`）或抽成小函数缩窄借用作用域。",
  E0201_USE_AFTER_OWN: "该绑定已经 own 移交。请删掉这次使用，或在使用前重新赋值。",
  E0202_VIEW_INVALIDATION: "该位置被存活的视图或借用绑定冻结，冻结期禁写、禁 mut / 独占出借、禁 own / drop。请改为行内临时值传参（如 `f(v.as_mut_slice())`）或抽成小函数缩窄借用作用域，或改用拥有值。",
  E0203_VIEW_STRUCT_ESCAPE: "视图不得进入比其来源更长寿的位置（堆、容器、更长寿绑定、mut 去向只能收 In / Static）。改用拥有值（String / Vec<T>），或在调用点先取视图再传入。",
  E0205_STACK_CLOSURE_ESCAPE: "含借用捕获的栈闭包不得离开本次调用：不得返回、存入堆或更长寿绑定。去掉捕获（零捕获闭包可直接返回），或改用拥有值。",
  E0207_LOCAL_VIEW_RETURN_ESCAPE: "返回视图的来源不能是本函数局部、own 形参或语句级临时值。改为返回拥有值（String），或让视图直接来自签名上可返回的形参。",
  E0208_MOVE_OUT_OF_SHARED_GC: "不能从共享托管对象 `gc T` 移出所有权（`own *g`、`own g.field`、模式 `own` 或按值读出 `UniqueMove`）：改用只读/可变借用、`.clone()`、或将可空字段改用 `.take()`（next/03 §9、core/02 §2.3.1）。",
  E0211_IMPLICIT_MOVE_FORBIDDEN: "UniqueMove 要显式 own。调用写 f(own x)，绑定写 val y = own x；只读借用不要加 own。",
  E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN: "闭包体引用了未列入捕获清单的外层绑定。在 fn[...] 里写出捕获（默认借用 / mut / own / copy）。",
  E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP: "结构性位置不能单独 own：只能在 fn drop(own self) 里拆字段。请整体 own 宿主，或改用 T? 字段配合 .take()。",
  E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN: "禁止从 `gc` 托管对象（含经 `gc` 路径到达的字段或调用流出）创建视图或擦除为栈 `dyn` / `fn`：需要多态请改用 `gc dyn Trait`，需要文本/切片副本请克隆或经托管引用持有（next/03 §8、next/01 §2.1）。",
  E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN: "heap T 不能隐式脱壳进入 T 位置。请按借用或拆盒意图显式写 *p、mut *p 或 own *p，或改被调签名为 heap T。",
  E0219_DROP_HOOK_CONSUMES_SELF: "drop 钩子里不能整体消费或覆写 self——钩子在析构路径上执行，self 的残体由运行期收尾。只读写字段，需要移交的值在调用 drop 前取走。",
  E0220_DIRECT_DROP_HOOK_CALL: "不得直接调用 drop 钩子。写 drop x 提前析构；钩子只能由析构路径调用。",
  E0221_DROP_NOTHING_TO_RELEASE: "drop 只收 NeedsDrop 值。TrivialCopy 与视图没有要释放的所有权，删掉这条 drop。",
  E0225_COPY_CAPTURE_NOT_COPYABLE: "copy 捕获只收 TrivialCopy / SharedValue 值（视图不算）。改用默认借用捕获 [x]、own 捕获，或在闭包外先取可拷贝的副本。",
  E0226_DROP_HOOK_ON_VIEW_TYPE: "视图类型不得定义 drop 钩子——视图没有自己的资源要释放。把字段换成拥有值类型（如 String）。",
  E0325_ARENA_BORROW_OF_TRIVIAL: "平凡 arena 对象不支持取内联数组视图或借用（next/04 §4.2）；需要按段借用请改用 `arena []T` / `arena(mut) []T`。",
  E0328_ARENA_VIEW_ESCAPES_CALL: "从 arena 借用绑定（`get()` / `get_mut()`）派生的视图是局部令牌，不能经 `return` 或 `mut` 去向逃出所在函数；请返回 `arena T` / `arena str` / `arena []T` 胖指针或复制为拥有值（next/04 §4.2）。",
  E0227_RCHECK_GUARD_ESCAPES_FENCE: "`rcheck` 产出的普通对象 guard（以及装着它的结构体 / 元组 / 枚举 / 数组、捕获它的闭包）不能离开围栏：不能 `return`、存入围栏外的位置、经 `own` 实参交给被调函数（含管道左端、`own self` 接收者），`@safe` 不豁免（next/05 §5.2）。只在围栏内使用；需要跨函数或入容器持有时改用 `handle T`。",
  W0203_REDUNDANT_OWN: "去掉 own：`own` 只用来从具名位置移走 NeedsDrop 的值（或未定泛型 T）；TrivialCopy、视图、临时值按值传递，多写的 own 是空操作，位置照常可用。",
  W0201_GUARD_ESCAPE: "句柄 guard 逃出了词法可判的借用区间（返回、存入更长寿的位置、被闭包捕获或跨 .await 存活）：改成在区间内用完，或在函数上写 @safe(\"申明 guard 寿命为什么安全\")（申明文字必填，next/05 §5.2）。",
  E0322_ARENA_REF_OUTLIVES_DOMAIN: "局部 `BumpArena` 在当前函数出口必然销毁，其分配的 `arena` 指针不能返回或存入更长寿的位置（`@safe` 不可豁免）；请将 `own a` 一并打包返回或移交（next/04 §4.7）。",
  E0348_TYPE_NOT_PROVABLE: "所有权检查器无法定位该静态调用的目标 impl 签名，无法证明形参模态与视图来源安全性；检查实现声明或补充显式类型标注。",
  W0306_ARENA_MUT_SLICE_NARROWING: "可写 arena 切片窄化为只读切片或借出只读 `[]T` 视图；确认无并发可写副本写入后可在函数或语句上加 `@safe(\"申明原因\")` 消警（next/04 §6.6）。",
  W0202_FLOW_IMPL_WIDENED: "FlowImpl 边集比上一构建扩大，可能影响下游调用点的视图判定。复核该函数的来源去向，必要时收紧实现。",
};


export const EMPTY_PARAMS: ReadonlySet<string> = new Set();


export const E0106 = "E0106_READONLY_PARAM_MUTATION";

export const E0201 = "E0201_USE_AFTER_OWN";

export const E0202 = "E0202_VIEW_INVALIDATION";

export const E0203 = "E0203_VIEW_STRUCT_ESCAPE";

export const E0205 = "E0205_STACK_CLOSURE_ESCAPE";

export const E0207 = "E0207_LOCAL_VIEW_RETURN_ESCAPE";

export const E0208 = "E0208_MOVE_OUT_OF_SHARED_GC";

export const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";

export const E0212 = "E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN";

export const E0214 = "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP";

export const E0215 = "E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN";

export const E0216 = "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN";

export const E0219 = "E0219_DROP_HOOK_CONSUMES_SELF";

export const E0220 = "E0220_DIRECT_DROP_HOOK_CALL";

export const E0221 = "E0221_DROP_NOTHING_TO_RELEASE";

export const E0225 = "E0225_COPY_CAPTURE_NOT_COPYABLE";

export const E0226 = "E0226_DROP_HOOK_ON_VIEW_TYPE";

export const W0201 = "W0201_GUARD_ESCAPE";

export const W0203 = "W0203_REDUNDANT_OWN";

export const E0227 = "E0227_RCHECK_GUARD_ESCAPES_FENCE";

export const E0348 = "E0348_TYPE_NOT_PROVABLE";

export const W0202 = "W0202_FLOW_IMPL_WIDENED";


// ---------------------------------------------------------------------------
// C3.2 视图来源令牌（core/03 §2）：字符串编码
//   "static"        字符串字面量 / literal 驻留池
//   "in:<param>"    形参值已携带的外部视图源
//   "place:<param>[:<f1.f2>]" 形参自身存储位置（合法去向取决于落点；路径段可选）
//   "env"           闭包值捕获环境的视图源（调用点映射为闭包值 Origin）
//   "local:<n>@<seq>[:<f1.f2>]" 局部绑定位置（seq 为声明序，用于 LIFO 寿命比较与影蔽区分）
//   "temp"          语句级临时值 Temp_stmt
// C3.3 起 place / local 令牌携带可选字段路径（F8 路径级冻结）。
// ---------------------------------------------------------------------------

export interface LoopExits {
  label: string | null;
  breaks: Binding[][][];
  continues: Binding[][][];
  /** D133：循环体帧的起始栈深（`break` / `continue` 离开的帧从这里往上）与进循环时的语句级临时值水位 */
  depth: number;
  tmpBase: number;
  /** D133 设计卡 §10.7：`for own` 的源容器类型；提前离开时剩余元素在出口析构 */
  ownIter: { readonly ty: TypeExpr | null } | null;
}


/** P-38 规则 0 统一祖先冲突原则：结构化预约条目 */
export interface ReserveEntry {
  readonly mode: "mut" | "read" | "reservedMut";
  /** 具名绑定身份 `${name}@${seq}`（无绑定临时视图如 `v.as_mut_slice()` 为 null） */
  readonly bindKey: string | null;
  /** 若为具名 IsExclusiveView 绑定，记其活跃代际自锁令牌 `loan:${name}@${seq}#${gen}` */
  readonly loanSelf: ReadonlySet<string>;
  /** 该实参/分量的 Loan 令牌集（含重借祖先链，不含自身 loanSelf） */
  readonly loans: ReadonlySet<string>;
  /** 无绑定临时视图的直接存储根/接收者绑定键（如 `v.as_mut_slice()` 的 `v@0`、`m.slice_mut(...)` 的 `m@1`） */
  readonly tempOrigins: ReadonlySet<string>;
  /** 视图实参/分量的底层 Origin 绑定键（仅与另一方的 bindKey 判交，用于挡 `{ w: own w, o: own a / mut a }`，不误伤拆分兄弟 `g(l, r)`） */
  readonly originKeys: ReadonlySet<string>;
}


/** C3.3 + P-38 同根预约域：嵌套调用经 parent 链向上可见外层借用（core/02 §5、P-38 §3.3 规则 0） */
export interface CallReserve {
  readonly entries: ReserveEntry[];
  readonly parent: CallReserve | null;
}


/** 分支值的去向（`checkBranch` 的参数，见 `checkStmts`） */
export type BranchDest = "discard" | "value" | "ret" | "raise";


export interface Binding {
  name: string;
  mutable: boolean;
  owned: boolean;
  storage: Storage;
  state: "alive" | "moved";
  /**
   * D133（设计卡 §2.2）：σ 的 may-alive 分量——存在一条到达此处的路径上该绑定仍持有值。与 `state` 合成三点格：
   * `alive`（`mayLive` 必真）、MaybeMoved（`moved` ∧ `mayLive`）、Moved。只有析构点读它，`E0201` 一类判定仍读 `state`
   */
  mayLive: boolean;
  /** D133：被析构值的 Core 类型来源（类型 + 从它往下选的路径）与绑定位置；析构点事实按它计入 `DropEff` */
  dropSrc: DropSrc;
  ty: CoreType | null;
  /** 视图源令牌集；非视图绑定为空集 */
  origin: Set<string>;
  /** P-38 借链轨（Loan）：本绑定重借自哪些独占视图绑定（格式 `loan:<name>@<seq>#<gen>`），不参与 E0203/E0207 逃逸判定 */
  loan: Set<string>;
  /** P-38 重赋值代际计数器（规则 3 #4/#5 递增，使旧代际 loan 令牌过期） */
  loanGen: number;
  /** P-38 当前仍可能有效的代际集合（直通赋值强替换为 `{loanGen}`，条件分支合流取并集以保声音性） */
  activeGens: Set<number>;
  /**
   * 宿主锁令牌集（借用绑定 / 窄化绑定专属，core/02 §4.1、§4.3 F8）：
   * 与 origin 分离——锁只冻结宿主位置，不随绑定本身的去向流动。
   */
  lockSrc: Set<string>;
  /** P-38：闭包捕获了 `mut` 或 `IsExclusiveView` 绑定时为 true，存活期对被捕获绑定施加 `MutBorrowed`（双向禁读/写） */
  holdsExclusiveLoan?: boolean;
  /** P-38：同一解构语句的宿主节点引用，用于避免同次解构的兄弟绑定互相误判冻结 */
  destructHost?: BcExpr;
  isParam: boolean;
  /** 顶层 static / @tls static 只读非拥有绑定（设计卡 FC-7，Q4 结构修复：进作用域表统一消费，不触发 E0212 隐式捕获） */
  isStatic?: true;
  mode: ParamMode;
  seq: number;
  /**
   * guard 的来源（next/05 §3.5，S2.2-2）：绑定的类型含 guard 时，它是从哪里取出来的。`owner` = 经词法可命名的主柄路径直接 `get()` /
   * `get_mut()`（持有该路径的位置锁，直到 guard 死亡）；`owner-weak` = 经该主柄的 `.weak().get()` 链（不加锁，但出块 / 出函数的寿命同判）；
   * `fence` = `rcheck` 围栏取出的读 guard（逃逸归 E0227）；`other` = 来源不可词法判定（弱柄、形参、容器元素、函数返回值）
   */
  guardSrc?: readonly GuardSrc[];
  /** 台账 D156 / D158：own 绑定移出之前的借用阶段（守卫 / && 右侧）；E0211 文案据此指出“选中后才移出” */
  deferredOwn?: boolean;
  /** S1.6 B1：drop 钩子内已 own / drop 移出的字段路径（core/02 §3.4 第 5 条）；may 并集汇合 */
  movedFields?: Set<string>;
  /** S2.3-1a/1d：该 arena 指针所属的同函数 `BumpArena` 路径（E0202 域锁 + R4 封闭局部来源） */
  arenaDomainSrc?: ArenaDomainSource;
  /** S2.3-1a：该派生借用绑定持有的同函数局部 `BumpArena` 域锁路径集（存活期间禁 drop / own / 覆写域所有者或其任意持有前缀，E0202） */
  arenaDomainLocks?: readonly { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[];
  /** S2.3-1a：经 `arena(mut) T.get_mut()?` 产出的局部可写对象借用（允许 `val g` 写字段，禁取内联数组视图报 E0325） */
  arenaMutObj?: boolean;
  /** S2.4-1（G-43 / next/03 §8.4）：由经 `gc` 路径的 `match *g` / `if *g is` / `for`（`UniqueMove` 元素）产出的借用绑定 */
  fromGc?: boolean;
}


/** 析构点事实的选择步（D133）：模式选择路径的一步，或写穿壳（`*p = v`） */
export type DropStep = BindSel | { readonly kind: "deref" };


/** 绑定的析构类型来源（D133） */
export interface DropSrc {
  readonly ty: TypeExpr | null;
  readonly path: readonly DropStep[];
  readonly span: SourceSpan;
}


/**
 * 析构点事实（core/04 §5.4 计入点，D133 设计卡 §2.3 / §10）：在 `span` 处可能析构一个类型为 `ty` 沿 `path` 选出的值（may 事实，多记只会多计效果）。
 * `site` 是规范计入点表的行号（1 受控出口 / 临时值，2 `drop x`，3 覆写，4 `drops(T)`，6 构造点）；`keep` 只在消费型模式的“剩余”事实上，
 * 是被 `own` 绑定拿走、不在此处析构的部分。`DropEff` 的类型分解只在效果推导器做
 */
export interface DropFact {
  readonly site: 1 | 2 | 3 | 4 | 6;
  readonly what: "scope" | "exit" | "temp" | "overwrite" | "drop" | "drops" | "construct" | "residual" | "forOwn";
  readonly span: SourceSpan;
  readonly ty: TypeExpr | null;
  readonly path: readonly DropStep[];
  readonly keep?: readonly (readonly BindSel[])[];
}


/** 一个函数体（含其中的闭包岛）的析构点事实；按 Core 函数体 `Block` 的对象身份交给推导器（D133 设计卡 §10.2） */
export interface FnDropFacts {
  readonly body: CoreBlock;
  readonly facts: readonly DropFact[];
}


/** 语句级临时值登记项（D133 设计卡 §10.6）：产出新值的右值，或透传别名（`fwd`：认领本项即认领这些内层表达式） */
export interface TmpEntry {
  readonly e: BcExpr;
  readonly ty: TypeExpr | null;
  claimed: boolean;
  readonly fwd?: readonly BcExpr[];
}


/** 内建容器宿主名（`builtin_index` 的方法表键）：剥掉透明引用壳后的 `Vec` / `SlotBuf` / `T?`（严禁剥 raw / handle / gc(weak)）；用户同名类型带 `declKey`，不算 */
export function builtinContainerHost(t: TypeExpr | null): string | null {
  let cur = t;
  while (cur !== null && cur.kind === "TypeRef") {
    if (cur.ctor === "raw" || cur.ctor === "handle" || (cur.ctor === "gc" && cur.params.includes("weak"))) return null;
    cur = cur.inner;
  }
  if (cur === null) return null;
  if (cur.kind === "TypeNullable") return "T?";
  if (cur.kind !== "TypeName" || cur.declKey !== undefined) return null;
  const k = keyOf(cur);
  return k === "Vec" || k === "SlotBuf" || k === "InlineBuf" ? k : null;
}


/** 每函数 FlowImpl：形参令牌 → ret / mut 去向，以及 P-38 重借边（K1 §5，C3.5 落地产物序列化 version 2） */
export interface FlowImpl {
  ret: Set<string>;
  dests: Map<string, Set<string>>;
  /** P-38：返回值重借了哪些视图形参（形参名集合，涵盖所有视图形参含 `[]T`/`str`/`dyn`/`mut []T`/`mut dyn`） */
  reborrowRet?: Set<string>;
  /** P-38：mut / 独占视图形参去向重借了哪些视图形参 */
  reborrowDests?: Map<string, Set<string>>;
}


export interface Place {
  readonly name: string;
  readonly fields: readonly string[];
  /** 路径上经过下标（`rootPath` 把下标折回容器根，`fields` 不含它）。D104：整体绑定 = 无字段且未经下标，见 `isWhole` */
  readonly indexed: boolean;
}


/** `Place` 指的是整个绑定（`v`，而不是 `v.f` / `v[i]`）。“整体移交 / 整体消费”的判定唯一定义处（台账 D104） */
export function isWhole(p: Place): boolean {
  return p.fields.length === 0 && !p.indexed;
}


/** guard 的来源（见 `Binding.guardSrc`）；`name` / `seq` / `fields` 只对 `owner` / `owner-weak` 有意义（根绑定与主柄的字段路径） */
export interface GuardSrc {
  readonly kind: "owner" | "owner-weak" | "fence" | "other";
  readonly name: string;
  readonly seq: number;
  readonly fields: readonly string[];
  /** 只对 `fence`：来源所属围栏入口时的声明序水位（“围栏外的位置”判定用，结构设计卡 §2.6；接入之前为 -1） */
  readonly fenceSeq?: number;
}

export const guardSrcKey = (g: GuardSrc): string => `${g.kind}|${g.name}|${g.seq}|${g.fields.join(".")}|${g.fenceSeq ?? ""}`;

/** 来源集合去重。来源数组一律不可变：更新都产生新数组，所以栈克隆的浅拷贝共享数组是安全的（结构设计卡 §2.1 第 2 条） */
export function dedupGuardSrc(srcs: readonly GuardSrc[]): GuardSrc[] {
  const seen = new Set<string>();
  const out: GuardSrc[] = [];
  for (const g of srcs) {
    const k = guardSrcKey(g);
    if (!seen.has(k)) { seen.add(k); out.push(g); }
  }
  return out;
}

export function unionGuardSrc(a: readonly GuardSrc[] | undefined, b: readonly GuardSrc[]): GuardSrc[] {
  return dedupGuardSrc([...(a ?? []), ...b]);
}

export const GUARD_OTHER: GuardSrc = { kind: "other", name: "", seq: -1, fields: [] };

/** 显式向下传递的子表达式求值回调（打破 move/call/bind -> flow.checkExpr 环依赖，绝不存进 OwnershipCtx） */
export type EvalExpr = (e: BcExpr, branchDest?: BranchDest, expectedTy?: CoreType | null) => void;

/** 不可变只读输入（构造期一次初始化，全检查期零写入） */
export interface OwnershipIn {
  readonly model: BcModule;
  readonly dropEffEnv: DropEffEnv<MethodSig>;
  readonly env: TypeEnv;
  /** 存在 .jn 实现但未洁净收获 FlowImpl 的依赖模块键集（FC-R2-7：禁止对这些模块的 viaDefault 方法套用默认体摘要） */
  readonly unharvestedModKeys?: ReadonlySet<string>;
}

/** 函数/闭包帧级上下文（仅 flow.ts 单写，其余 6 模块经 OwnershipCtx 持有 Readonly 视图） */
export interface OwnershipFnCtx {
  curFn: BcFn | null;
  curRet: CoreType | null;
  curTypeParams: ReadonlySet<string>;
  viewParams: ReadonlySet<string>;
  legalRet: ReadonlySet<string>;
  inDrop: boolean;
  selfType: string | null;
  movedOutLocalArenas: ReadonlySet<string>;
}

/** 诊断、摘要与析构事实输出账本 */
export interface OwnershipLedger {
  readonly diagnostics: SemaDiagnostic[];
  /** M2 §7 Q4：类型推不出而跳过的绑定 / 实参位置计数（准出报告公开） */
  unknownSites: number;
  /** 已分析函数的 FlowImpl（按签名表键：name / Owner.m），前向引用回退契约 */
  readonly impls: Map<string, FlowImpl>;
  /** D133：当前函数（含闭包岛）的析构点事实；loopRollbackPoint 按长度回滚 */
  readonly dropLog: DropFact[];
  /** D133：语句级临时值登记表，按语句结算；loopRollbackPoint 按长度回滚 */
  readonly tmps: TmpEntry[];
  /** D133：各函数体的析构点事实（产物，只在 checkFn 末尾追加） */
  readonly dropFacts: FnDropFacts[];
  /** 同一跨度仅报一次 E0215 的去重集（仅 context.ts:errGcView 访问） */
  readonly gcViewReported: Set<string>;
}

/** 借用与作用域活跃状态（按读写矩阵收窄，5 项单写于 flow.ts，callReserve 经 freeze.ts:withCallReserve 单模块封装） */
export interface OwnershipState {
  stack: Binding[][];
  loops: LoopExits[];
  curImpl: FlowImpl | null;
  /** S2.1b-2 O2 + P-38：branch 臂尾表达式在其作用域内算出的来源与借链（键为尾表达式节点） */
  armOrg: Map<BcExpr, { org: Set<string>; loan: Set<string>; guards: GuardSrc[] }>;
  seqCounter: number;
  /** 当前语句里，带 drop 钩子且 Origin 非空的临时值冻结的来源根。语句结束弹出。 */
  readonly stmtHooks: { name: string; seq: number; param: boolean }[];
  /** S2.1 LocalFrame 作用域水位（next/07 §2 第 2 条） */
  frameScopeSeqs: number[];
  /** C3.5 闭包捕获边界（E0212） */
  closureBoundary: { depth: number; allowed: ReadonlySet<string>; reported: Set<string>; entrySeq?: number; tmpBase?: number } | null;
  /** 正在检查的 rcheck 围栏（由外向内） */
  readonly fences: { readonly startSeq: number; readonly rootSeqs: ReadonlyMap<string, number> }[];
  /** S3-Spin-2（设计卡 FC-4）：普通泛型 `@spin if` 分支临时精化界栈（进出臂成对 push/pop） */
  readonly refinedBoundsStack: Readonly<Record<string, readonly string[]>>[];
  /** 调用实参求值期的预约栈（唯一读写入口：freeze.ts） */
  callReserve: CallReserve | null;
}

/** 非 flow 模块使用的只读函数帧视图（类型层面锁死 ctx.fn 仅由 flow.ts 单写） */
export interface OwnershipCtx {
  readonly in: OwnershipIn;
  readonly fn: Readonly<OwnershipFnCtx>;
  readonly ledger: OwnershipLedger;
  readonly state: OwnershipState;
}

/** 仅 flow.ts 使用的可写函数帧视图 */
export interface OwnershipFlowCtx extends OwnershipCtx {
  readonly fn: OwnershipFnCtx;
}

export function createOwnershipCtx(
  model: BcModule,
  externalImpls?: ReadonlyMap<string, FlowImpl>,
  unharvestedModKeys?: ReadonlySet<string>,
): OwnershipFlowCtx {
  const impls = new Map<string, FlowImpl>();
  if (externalImpls !== undefined) {
    for (const [k, v] of externalImpls) impls.set(k, v);
  }
  const fn: OwnershipFnCtx = {
    curFn: null,
    curRet: null,
    curTypeParams: new Set(),
    viewParams: new Set(),
    legalRet: new Set(),
    inDrop: false,
    selfType: null,
    movedOutLocalArenas: new Set(),
  };
  const ledger: OwnershipLedger = {
    diagnostics: [],
    unknownSites: 0,
    impls,
    dropLog: [],
    tmps: [],
    dropFacts: [],
    gcViewReported: new Set(),
  };
  const state: OwnershipState = {
    stack: [],
    loops: [],
    curImpl: null,
    armOrg: new Map(),
    seqCounter: 0,
    stmtHooks: [],
    frameScopeSeqs: [],
    closureBoundary: null,
    fences: [],
    refinedBoundsStack: [],
    callReserve: null,
  };
  const ctx: OwnershipFlowCtx = {
    in: {
      model,
      dropEffEnv: buildCoreDropEffEnv(model),
      ...(unharvestedModKeys !== undefined && unharvestedModKeys.size > 0 ? { unharvestedModKeys } : {}),
      env: {
        bindingType: (n) => lookup(ctx, n)?.ty ?? null,
        typeParamBounds: (tp) => {
          const base = ctx.fn.curFn?.typeParamBounds?.[tp];
          if (ctx.state.refinedBoundsStack.length === 0) return base;
          let merged: string[] | null = null;
          for (const frame of ctx.state.refinedBoundsStack) {
            const extra = frame[tp];
            if (extra !== undefined && extra.length > 0) {
              if (merged === null) merged = base !== undefined ? [...base, ...extra] : [...extra];
              else merged.push(...extra);
            }
          }
          return merged ?? base;
        },
        exprType: (e) => tyOf(ctx, e),
      },
    },
    fn,
    ledger,
    state,
  };
  return ctx;
}

export function arenaEmit(ctx: OwnershipCtx): (code: string, span: SourceSpan, message: string) => void {
  return (code, span, message) => err(ctx, code as SemaCode, span, message);
}

export function expandAliasOf(ctx: OwnershipCtx): (t: TypeExpr | null) => TypeExpr | null {
  const aliases = ctx.in.model.typeEnv?.typeAliases;
  return (t) => expandSurfaceTypeAlias(t, aliases);
}

export function resolveCoreExprTy(ctx: OwnershipCtx, x: CoreExpr): TypeExpr | null {
  return expandSurfaceTypeAlias(x.ty ?? null, ctx.in.model.typeEnv?.typeAliases);
}



export function err(ctx: OwnershipCtx, code: SemaCode, span: SourceSpan, message: string, fixRecipe?: string): void {
  ctx.ledger.diagnostics.push({ code, message, fixRecipe: fixRecipe ?? FIX[code], span });
}


export function errGcView(ctx: OwnershipCtx, span: SourceSpan, message: string): void {
  const k = `${span.file}:${span.startLine}:${span.startCol}:${span.endLine}:${span.endCol}`;
  if (ctx.ledger.gcViewReported.has(k)) return;
  ctx.ledger.gcViewReported.add(k);
  err(ctx, E0215, span, message);
}


export function gcCrossesEdge(ctx: OwnershipCtx, e: BcExpr): boolean {
  return exprCrossesGcEdge(e, (n) => lookup(ctx, n), (x) => tyOf(ctx, x), (t, f) => fieldType(ctx, t, f), elemType);
}


export function gcInvolves(ctx: OwnershipCtx, e: BcExpr): boolean {
  return exprInvolvesGc(e, (n) => lookup(ctx, n), (x) => tyOf(ctx, x), (t, f) => fieldType(ctx, t, f), elemType);
}


/** P-38 借链令牌构造与解析（携带全局唯一 Binding.seq 与代际 gen，防止内外层影蔽串号） */
function loanTok(ctx: OwnershipCtx, name: string, seq: number, gen: number): string {
  return `loan:${name}@${seq}#${gen}`;
}


export function parseLoanTok(ctx: OwnershipCtx, t: string): { readonly name: string; readonly seq: number; readonly gen: number } | null {
  if (!t.startsWith("loan:")) return null;
  const rest = t.slice(5);
  const hash = rest.lastIndexOf("#");
  if (hash < 0) return null;
  const head = rest.slice(0, hash);
  const at = head.lastIndexOf("@");
  if (at < 0) return null;
  const seq = Number(head.slice(at + 1));
  const gen = Number(rest.slice(hash + 1));
  if (!Number.isFinite(seq) || !Number.isFinite(gen)) return null;
  return { name: head.slice(0, at), seq, gen };
}


export function bindingLoanSelf(ctx: OwnershipCtx, b: Binding): string[] {
  return [...b.activeGens].map((g) => loanTok(ctx, b.name, b.seq, g));
}


export function isExclusiveBinding(ctx: OwnershipCtx, b: Binding): boolean {
  return isExclusiveViewCore(b.ty) || b.holdsExclusiveLoan === true;
}


export function bindingMatchesLoan(ctx: OwnershipCtx, b: Binding, t: string): boolean {
  const inf = parseLoanTok(ctx, t);
  return inf !== null && inf.name === b.name && inf.seq === b.seq && b.activeGens.has(inf.gen);
}


/** P-38：`mut []T` 的独占/写入内建方法（`swap`/`slice_mut`/`split_at_mut`/`index_mut_place` 等），其余如 `len`/`as_slice`/`slice`/`get` 属只读方法 */
export function isMutSliceExclusiveBuiltin(ctx: OwnershipCtx, 
  call: Extract<BcExpr, { kind: "call" }>,
  hit: ReturnType<typeof builtinSig>,
): boolean {
  if (hit === null || hit.builtin === null || call.callee.kind !== "field") return false;
  const selfTy = hit.builtin.sig.params[0]?.ty;
  if (selfTy === undefined || selfTy === null || selfTy.kind !== "slice" || selfTy.mutable !== true) return false;
  const nm = call.callee.name;
  if (nm === "swap" || nm === "index_mut_place" || nm === "slice_mut" || nm === "split_at_mut") return true;
  return isExclusiveViewCore(hit.builtin.sig.ret);
}


function viewScope(ctx: OwnershipCtx): ViewScope {
  if (ctx.state.refinedBoundsStack.length === 0) {
    return {
      viewParams: ctx.fn.viewParams,
      allTypeParams: ctx.fn.curTypeParams,
      typeParamBounds: ctx.in.env.typeParamBounds,
    };
  }
  let viewParams: Set<string> | null = null;
  for (const frame of ctx.state.refinedBoundsStack) {
    for (const [tp, extra] of Object.entries(frame)) {
      if (extra.includes("NonView") && ctx.fn.viewParams.has(tp)) {
        viewParams ??= new Set(ctx.fn.viewParams);
        viewParams.delete(tp);
      }
    }
  }
  return {
    viewParams: viewParams ?? ctx.fn.viewParams,
    allTypeParams: ctx.fn.curTypeParams,
    typeParamBounds: ctx.in.env.typeParamBounds,
  };
}


/** 具体视图检查作用域（R1）：仅跳过当前函数类型形参及其抽象投影（交 decl_check 报 E0515），具体根投影 `<assoc:C.Item>` 仍先归一并失败关闭 */
export function concreteViewScope(ctx: OwnershipCtx): ViewScope {
  return {
    viewParams: EMPTY_PARAMS,
    allTypeParams: ctx.fn.curTypeParams,
    concreteOnly: true,
  };
}


export function isViewTy(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  return isView(ctx.in.model, ty, viewScope(ctx));
}


/** 栈 `dyn Trait` / `mut dyn Trait`（name 键 "dyn" / "mutdyn"）——S1.3 B1 视图公理 */
export function isDynTy(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  return ty !== null && ty.kind === "name" && (ty.name === "dyn" || ty.name === "mutdyn");
}

export function isMutDynTy(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  return ty !== null && ty.kind === "name" && ty.name === "mutdyn";
}


/**
 * S5e（S5 设计 §5.1，P-25 DO-1）：叶子上的栈 `dyn` 擦除。decl_check 在进入擦除位的叶子上写 `coerce` 的 `ToDyn`，
 * 7 类擦除位置及其内层的括号、分支尾都一样，本检查器不再按去向类型猜擦除。已经是 `dyn` 的值没有 `ToDyn`（DO-2）。
 */
export function toDyn(ctx: OwnershipCtx, e: BcExpr): { readonly mut: boolean } | null {
  const co = e.src?.coerce;
  if (co === undefined) return null;
  for (const c of co) if (c.kind === "ToDyn" && c.to.kind === "TypeDyn") return c;
  return null;
}


/**
 * `heap T → T` 隐式脱壳（core/02 §2.3，台账 D97）：decl_check 在叶子上写 `coerce` 的 `HeapUnbox` 并报 `E0216`（所有位置一处判定）。
 * 这里只读标记：带它的值已经是错的，不再追加 E0211 / 借用冲突这类二次诊断。
 */
export function heapUnbox(ctx: OwnershipCtx, e: BcExpr): boolean {
  return e.src?.coerce?.some((c) => c.kind === "HeapUnbox") === true;
}


/**
 * 左值位置：绑定、形参，或其字段 / 元素下标投影（DO-1 第一类）。区间下标（`a[0..2]`）、用户下标算符的结果
 * 是右值临时值（DO-1 第三类）。
 */
export function isPlaceExpr(ctx: OwnershipCtx, e: BcExpr): boolean {
  let cur = e;
  for (;;) {
    if (cur.kind === "field" || cur.kind === "unwrap" || cur.kind === "deref") cur = cur.kind === "field" ? cur.target : cur.inner;
    else if (cur.kind === "index") {
      const ix = cur.index.kind === "seq" && cur.index.exprs.length === 1 ? cur.index.exprs[0]! : cur.index;
      if (ix.kind === "struct" && (ix.typeName === "Range" || ix.typeName === "RangeInclusive")) return false;
      if (indexOpCall(ctx, cur) !== null) return false;
      cur = cur.target;
    } else return cur.kind === "ident" || cur.kind === "self";
  }
}


export function classify(ctx: OwnershipCtx, ty: CoreType | null): Storage {
  return storageClass(ctx.in.model, ty, viewScope(ctx));
}

/**
 * S3-Spin-2（设计卡 FC-4）：读取绑定在当前精化作用域下的有效存储类。
 * 在 `@spin if T is <Pred>` 精化分支内按 `viewScope` 重算 `b.ty`，分支外零开销直接读 `b.storage`。
 */
export function bindingStorage(ctx: OwnershipCtx, b: Binding): Storage {
  if (ctx.state.refinedBoundsStack.length === 0 || b.ty === null) return b.storage;
  return classify(ctx, b.ty);
}


export function fieldType(ctx: OwnershipCtx, ty: CoreType, field: string): CoreType | null {
  return coreFieldType(ctx.in.model, ty, field);
}


export function placeType(ctx: OwnershipCtx, b: Binding, fields: readonly string[]): CoreType | null {
  let ty = b.ty;
  for (const f of fields) {
    if (ty === null) return null;
    ty = fieldType(ctx, ty, f);
  }
  return ty;
}


export function lookup(ctx: OwnershipCtx, name: string): Binding | null {
  for (let i = ctx.state.stack.length - 1; i >= 0; i--) {
    const frame = ctx.state.stack[i];
    for (let j = frame.length - 1; j >= 0; j--) {
      if (frame[j].name === name) return frame[j];
    }
  }
  return null;
}


/** 绑定所在的栈帧下标；不存在返回 -1 */
function lookupDepth(ctx: OwnershipCtx, name: string): number {
  for (let i = ctx.state.stack.length - 1; i >= 0; i--) {
    const frame = ctx.state.stack[i];
    for (const b of frame) {
      if (b.name === name) return i;
    }
  }
  return -1;
}


/** 诊断文案里的绑定显示名：静态绑定的声明身份键（含 `:`）转为可读路径，其余照原样 */
export function bindLabel(ctx: OwnershipCtx, name: string, isStatic?: boolean): string {
  return isStatic === true ? displayName(fullForm(name)) : name;
}


/**
 * E0212 隐式捕获守卫：闭包岛体内解析到边界层以下的外层绑定即报。
 * 捕获名与模块级静态绑定放行（静态是模块/域级只读槽，无需列入捕获清单），每名报一次。
 */
export function captureGuard(ctx: OwnershipCtx, name: string, span: SourceSpan): void {
  const cb = ctx.state.closureBoundary;
  if (cb === null || cb.allowed.has(name) || cb.reported.has(name)) return;
  if (lookup(ctx, name)?.isStatic === true) return;
  const d = lookupDepth(ctx, name);
  if (d < 0 || d >= cb.depth) return;
  cb.reported.add(name);
  err(ctx, E0212, span, `闭包体引用了未列入捕获清单的外层绑定 ${name}（隐式捕获禁止，next/00 §6.1）`);
}


/** 表达式是否为内建 `Vec<T>` / `[N]T` 的 `.as_slice()` 调用（AF1 修复建议用） */
export function isBuiltinAsSliceCall(ctx: OwnershipCtx, e: BcExpr): boolean {
  if (e.kind !== "call" || e.callee.kind !== "field" || e.callee.name !== "as_slice" || e.args.length !== 0) return false;
  const hit = builtinSig(ctx.in.model, e, ctx.in.env);
  if (hit === null || hit.builtin === null) return false;
  const selfTy = hit.builtin.sig.params[0]?.ty;
  return selfTy !== undefined && selfTy !== null && (selfTy.kind === "array" || (selfTy.kind === "name" && (selfTy.name === "Vec" || selfTy.name === "InlineBuf")));
}


/** 是否为非区间、非用户算符的单元素下标表达式，且目标类型为切片 `[]T` / `mut []T` */
function isSingleSliceIndex(ctx: OwnershipCtx, e: BcExpr): boolean {
  if (e.kind !== "index" || isRangeIndex(ctx, e) || indexOpCall(ctx, e) !== null) return false;
  const tt = tyOf(ctx, e.target);
  return tt !== null && peelNullable(autoDeref(tt)).kind === "slice";
}


/** 投影链中是否穿过切片单元素下标（如 `outer.as_slice()[0]` 或 `outer.as_slice()[0].f`） */
export function hasSingleSliceIndexInChain(ctx: OwnershipCtx, e: BcExpr): boolean {
  let cur = e;
  for (;;) {
    if (cur.kind === "field") cur = cur.target;
    else if (cur.kind === "unwrap" || cur.kind === "deref") cur = cur.inner;
    else if (cur.kind === "index") {
      const idxNode = cur;
      if (isSingleSliceIndex(ctx, idxNode)) return true;
      if (isRangeIndex(ctx, idxNode) || indexOpCall(ctx, idxNode) !== null) return false;
      cur = idxNode.target;
    } else return false;
  }
}


export function rootPath(ctx: OwnershipCtx, e: BcExpr): Place | null {
  const fields: string[] = [];
  let indexed = false;
  let cur = e;
  for (;;) {
    if (cur.kind === "field") {
      fields.unshift(cur.name);
      cur = cur.target;
    } else if (cur.kind === "index") {
      // 下标折回当前路径根（预约 / 冻结按容器根判定）；是否经过下标记在 indexed 上，整体判定不能把它当成整个绑定
      indexed = true;
      cur = cur.target;
    } else if (cur.kind === "unwrap" || cur.kind === "deref") {
      cur = cur.inner; // P-28：`*e` 的位置就是 `e` 的位置（路径透明，和 `unwrap` 一样）
    } else break;
  }
  if (cur.kind === "ident" || cur.kind === "self") {
    const nm = cur.kind === "self" ? "self" : cur.name;
    captureGuard(ctx, nm, cur.span);
    return { name: nm, fields, indexed };
  }
  return null;
}


/** 位置表达式是否经过字段或下标投影（结构性活位置，core/02 §3.3）；`unwrap` 不算投影。 */
export function hasProjection(ctx: OwnershipCtx, e: BcExpr): boolean {
  let cur = e;
  for (;;) {
    if (cur.kind === "field" || cur.kind === "index") return true;
    if (cur.kind === "unwrap" || cur.kind === "deref") cur = cur.inner;
    else return false;
  }
}


export function peelOwn(ctx: OwnershipCtx, e: BcExpr): { owned: boolean; expr: BcExpr } {
  let owned = false;
  let cur = e;
  while (cur.kind === "own") {
    owned = true;
    cur = cur.inner;
  }
  return { owned, expr: cur };
}


/**
 * `own` 的作用对象（core/02 §2.1，2026-11-05 调用点同形裁定；台账 D114）：`own` 是“从具名位置移走一个有析构义务的值”的动词，只作用于
 * **具名位置（绑定、字段、元素）∧ NeedsDrop**（`UniqueMove`、`SharedValue`、带 `drop` 钩子的类型及装着它们的复合类型）
 * 或未定泛型 `T`（`classify` 把无约束的 `T` 判为 unique）。TrivialCopy、视图、临时值（字面量、构造表达式、调用返回值、区间切片、
 * 用户下标算符的结果）按值传递，不写 `own`。按存储分类判，不按语法形状或具体类型名判。
 * 这是“要不要写 own”的唯一判定处：调用实参、字面量字段、`val y = own x`、`return own x` 都经它。
 */
/** 类型里有 deferred 构造器（gc / shared / handle / arena 等）留下的 `unknown` 形态；类型形参不算（与 hasUnknown 不同） */
export function deferredIn(ty: CoreType | null): boolean {
  if (ty === null) return false;
  switch (ty.kind) {
    case "unknown":
      return true;
    case "name":
      return ty.args.some(deferredIn);
    case "nullable":
    case "star":
      return deferredIn(ty.inner);
    case "slice":
    case "array":
      return deferredIn(ty.elem);
    case "tuple":
      return ty.items.some(deferredIn);
    default:
      return false;
  }
}

export function ownMoves(ctx: OwnershipCtx, e: BcExpr): boolean {
  if (!isPlaceExpr(ctx, e)) return false;
  const ty = tyOf(ctx, e);
  // 位置类型解析不到：判不了，按移交（保持“要求写 own”的旧口径），经 skip() 记能力缺口
  if (ty === null) { skip("own-target", "capability", `${e.span.file}:${e.span.startLine}`); return true; }
  // gc / shared / arena 等未放开的构造器在 CoreType 里记 unknown：存储类不可靠，同样保持旧口径
  if (deferredIn(ty)) return true;
  // `rcheck` 围栏取值叶子（`v[i]`、`o.f`）的静态类型是元素类型，值本身是 guard（UniqueMove，next/05 §5.2）：必须写 own。
  // 擦除为 `dyn` / `heap dyn` 的位置不再是例外（台账 D118，用户 2026-11-15 裁定）：平凡值多写的 own 同样是空操作，
  // `val d: dyn T = own g` 与 `= g` 一样 d 借 g 本身（来源按 `originOf` 的 own 分支，core/03 §3.4）
  if (e.src?.coerce?.some((c) => c.kind === "RcheckGuard") === true) return true;
  // 类型里还有存储类判不了的成分（泛型复合 `W<U>`、模型里没有的外部类型名）：`storageClass` 对它们回落 trivial，不可靠，保持旧口径；
  // 裸的类型形参 `T` 与抽象关联类型投影 `T.Item`/`Self.Item` 由 classify 按界精确判（无界 unique、`: TrivialCopy` trivial），不在此列
  const bareParam = ty.kind === "name" && ty.args.length === 0 && (ctx.fn.curTypeParams.has(ty.name) || isAssocProjName(ty.name));
  if (!bareParam && hasUnknown(ctx.in.model, ty, ctx.fn.curTypeParams)) return true;
  // 视图（str、[]T、只含视图字段的结构体）的存储类是 trivial，不另判 isViewTy：泛型 `T` 可能被视图实例化（viewParams），
  // 但定义处的未定 `T` 按 unique 要求写 own（core/02 §1 收口裁定 K1）；带 drop 钩子的视图类型是 E0226 的错误程序，不在这里改它的判定
  return classify(ctx, ty) !== "trivial";
}


/** 形参的绑定：函数形参与闭包形参共用这一处（台账 D53：闭包形参此前没有绑定，体内同名引用解析到外层绑定） */
export function paramBinding(ctx: OwnershipCtx, p: BcParam, seq: number): Binding {
  const view = isViewTy(ctx, p.ty);
  const mutDyn = isMutDynTy(ctx, p.ty);
  return {
    name: p.name,
    // mut 与 own 形参都是可变位置：own 形参归被调方所有，可出借 mut 亦可重赋值；
    // `mut dyn` 形参是独占借用胖指针，可变来源写在类型里（TypeDyn.mode）
    mutable: p.mode !== null || mutDyn,
    owned: p.mode === "own",
    storage: classify(ctx, p.ty),
    state: "alive" as const,
    mayLive: true,
    dropSrc: { ty: p.srcTy ?? null, path: [], span: p.span },
    ty: p.ty,
    origin: view ? new Set([`in:${p.name}@${seq}`]) : new Set(),
    loan: new Set(),
    loanGen: 0,
    activeGens: new Set([0]),
    lockSrc: new Set(),
    isParam: true,
    mode: p.mode ?? (mutDyn ? "mut" : null),
    seq,
  };
}


export function cloneOf(ctx: OwnershipCtx, stack: Binding[][]): Binding[][] {
  return stack.map((frame) =>
    frame.map((b) => ({
      ...b,
      origin: new Set(b.origin),
      loan: new Set(b.loan),
      activeGens: new Set(b.activeGens),
      lockSrc: new Set(b.lockSrc),
      ...(b.movedFields !== undefined ? { movedFields: new Set(b.movedFields) } : {}),
    })),
  );
}


/** NeedsDrop 且仍由调用方拥有、尚未移交。平凡值和借用形参不析构。 */
function needsDrop(ctx: OwnershipCtx, b: Binding): boolean {
  return b.owned && bindingStorage(ctx, b) !== "trivial" && b.state === "alive";
}


/**
 * 声明逆序。已经 Moved 的跳过，避免和显式 own / drop 双重释放。
 * D133：`record` 时把可能仍持有值的绑定记成析构点（`span` 缺省取绑定位置）；闭包岛内的 `return` 不记岛外的帧
 */
export function dropFrame(ctx: OwnershipCtx, i: number, span?: SourceSpan, record = true): void {
  const frame = ctx.state.stack[i];
  if (frame === undefined) return;
  for (let j = frame.length - 1; j >= 0; j--) {
    const b = frame[j];
    if (b === undefined) continue;
    if (record) noteBindingDrop(ctx, b, "scope", span);
    if (needsDrop(ctx, b)) markMoved(ctx, b);
    else b.mayLive = false;
  }
}


/** 函数出口（`return` / `raise` / `never` 调用 / `?? return`）。D133：岛内只记岛边界以上的帧，另记本岛 `tmpEnd` 之前未认领的临时值与越过的 `for own` */
export function dropAll(ctx: OwnershipCtx, span: SourceSpan, tmpEnd: number = ctx.ledger.tmps.length): void {
  const floor = ctx.state.closureBoundary?.depth ?? 0;
  noteExitTemps(ctx, span, ctx.state.closureBoundary?.tmpBase ?? 0, tmpEnd);
  noteForOwnExits(ctx, span, 0);
  for (let i = ctx.state.stack.length - 1; i >= 0; i--) dropFrame(ctx, i, span, i >= floor);
}


/** D133：只此一处改“已移走”——`state` 与 may-alive 分量 `mayLive` 一起置（设计卡 §10.5 第 1 条） */
export function markMoved(ctx: OwnershipCtx, b: Binding): void {
  b.state = "moved";
  b.mayLive = false;
}


/**
 * D133：这个绑定在当前点析构要不要记析构点——拥有、非平凡、某条路径上仍持有值（`mayLive`）。
 * 析构钩子里的 `self` 不记（FC-9：第 2 阶段的成员析构已由 `DropEff(T)` 的成员分量计入）
 */
function bindingMayDrop(ctx: OwnershipCtx, b: Binding): boolean {
  return b.owned && bindingStorage(ctx, b) !== "trivial" && b.mayLive && !(ctx.fn.inDrop && b.isParam && b.name === "self");
}


export function noteDrop(ctx: OwnershipCtx, site: DropFact["site"], what: DropFact["what"], span: SourceSpan, ty: TypeExpr | null, path: readonly DropStep[] = [], keep?: readonly (readonly BindSel[])[]): void {
  ctx.ledger.dropLog.push(keep !== undefined ? { site, what, span, ty, path, keep } : { site, what, span, ty, path });
}


export function noteBindingDrop(ctx: OwnershipCtx, b: Binding, what: DropFact["what"], span?: SourceSpan): void {
  if (bindingMayDrop(ctx, b)) noteDrop(ctx, 1, what, span ?? b.dropSrc.span, b.dropSrc.ty, b.dropSrc.path);
}


/** D133：`[from, to)` 里未认领的语句级临时值在出口边 `span` 析构 */
export function noteExitTemps(ctx: OwnershipCtx, span: SourceSpan, from: number, to: number): void {
  for (let i = from; i < to && i < ctx.ledger.tmps.length; i++) {
    const t = ctx.ledger.tmps[i]!;
    if (!t.claimed && t.fwd === undefined) noteDrop(ctx, 1, "temp", span, t.ty);
  }
}


/** D133 设计卡 §10.7：出口越过的 `for own` 循环（`this.loops` 自 `fromLoop` 起）剩余元素在出口析构 */
export function noteForOwnExits(ctx: OwnershipCtx, span: SourceSpan, fromLoop: number): void {
  for (let i = fromLoop; i < ctx.state.loops.length; i++) {
    const it = ctx.state.loops[i]!.ownIter;
    if (it !== null) noteDrop(ctx, 1, "forOwn", span, it.ty);
  }
}


/**
 * D133：不改 σ 的函数出口边（`?` / `?.` 失败边）——在当前状态上把岛边界以上仍可能持有值的绑定、本岛 `tmpEnd` 之前登记未认领的临时值、
 * 越过的 `for own` 剩余元素记成析构点
 */
export function noteExitEdge(ctx: OwnershipCtx, span: SourceSpan, tmpEnd: number): void {
  const floor = ctx.state.closureBoundary?.depth ?? 0;
  for (let i = ctx.state.stack.length - 1; i >= floor; i--) {
    const frame = ctx.state.stack[i]!;
    for (let j = frame.length - 1; j >= 0; j--) noteBindingDrop(ctx, frame[j]!, "exit", span);
  }
  noteExitTemps(ctx, span, ctx.state.closureBoundary?.tmpBase ?? 0, tmpEnd);
  noteForOwnExits(ctx, span, 0);
}


/**
 * D133：位置链上的 `?`（`own r?`、`r?.f`）是函数出口边；位置不经 checkExpr 的 unwrap 分支，在读位置的入口补记。
 * `T ! E` 上的 `?.` 不单设分支：D96 不变式（decl_check/synth.ts `rewriteOptChain`）在定型时已把它改写成 `FieldExpr(PropagateExpr(x))`，
 * 到这里就是 unwrap（返工 B5 / W1：原 `optional && TypeResult` 分支不可达，撤回变异无观察效果，已删）
 */
export function notePlaceFailEdges(ctx: OwnershipCtx, e: BcExpr): void {
  for (let cur = e; ; ) {
    if (cur.kind === "unwrap") {
      if (cur.await !== true) noteExitEdge(ctx, cur.span, ctx.ledger.tmps.length);
      cur = cur.inner;
    } else if (cur.kind === "field") {
      cur = cur.target;
    } else if (cur.kind === "index") cur = cur.target;
    else if (cur.kind === "deref") cur = cur.inner;
    else return;
  }
}


/** D133 计入点 6（擦除）：擦除为 `heap dyn` / `gc dyn` 时计入擦除前的值（擦除后的类型 `DropEff` 为空）；剥 `own` 逐层查 */
export function noteErasure(ctx: OwnershipCtx, e: BcExpr): void {
  for (let cur: BcExpr | null = e; cur !== null; cur = cur.kind === "own" ? cur.inner : null) {
    for (const c of cur.src?.coerce ?? []) {
      if (c.kind === "ToHeapDyn" || (c.kind === "ToDyn" && c.to.kind === "TypeRef" && c.to.ctor === "gc")) noteDrop(ctx, 6, "construct", cur.span, c.eraseTy);
    }
  }
}


/**
 * D133 语句级临时值登记（设计卡 §10.6）：产出新值、类型非平凡的右值进本语句的列表；之后被移交位认领，否则语句出口析构。
 * 已作为透传别名登记过的节点（`??`）不再登记
 */
export function noteTemp(ctx: OwnershipCtx, e: BcExpr): void {
  // 返工 B1：`own <位置>` 把值从绑定移出成一个右值，与调用产出的新值同等——被移交位认领，否则语句出口析构（“移出即须有去向”）。
  // `drop x` 与消费型模式宿主（带 keep）自己记析构点；`own <右值>` 由内层右值登记，不重复
  let ownSrc: BcExpr | null = null;
  if (e.kind === "own") {
    if (e.drop === true || e.keep !== undefined) return;
    for (let cur: BcExpr = e.inner; ; cur = cur.inner) {
      if (ctx.ledger.tmps.some((t) => t.e === cur)) return;
      if (cur.kind !== "own") { ownSrc = cur; break; }
    }
  }
  const producer = ownSrc !== null || e.kind === "call" || e.kind === "struct" || e.kind === "alloc" || e.kind === "arrlit" || e.kind === "seq" || (e.kind === "index" && indexOpCall(ctx, e) !== null);
  if (!producer) return;
  const ct = tyOf(ctx, e) ?? (ownSrc !== null ? tyOf(ctx, ownSrc) : null);
  if (ct === null || classify(ctx, ct) === "trivial") return;
  if (ctx.ledger.tmps.some((t) => t.e === e)) return;
  ctx.ledger.tmps.push({ e, ty: e.src?.ty ?? ownSrc?.src?.ty ?? null, claimed: false });
}


/** D133：移交位认领临时值（剥 `own`）；别名项连带认领其内层 */
export function claimTemp(ctx: OwnershipCtx, e: BcExpr): void {
  // `own` 链上逐层找：`own <位置>` 登记在 `own` 节点上，`own <右值>` 登记在内层右值上
  for (let cur: BcExpr = e; ; cur = cur.inner) {
    for (let i = ctx.ledger.tmps.length - 1; i >= 0; i--) {
      const t = ctx.ledger.tmps[i]!;
      if (t.e !== cur) continue;
      t.claimed = true;
      for (const f of t.fwd ?? []) claimTemp(ctx, f);
      return;
    }
    if (cur.kind !== "own") return;
  }
}


/**
 * D133 语句级临时值结算（设计卡 §10.6）：本语句（`mark` 之后）登记的项里，经外层别名可达的（取值分支的臂尾、`?` / `??` 的内层）留给外层语句；
 * 其余未认领的右值在语句出口析构
 */
export function settleTemps(ctx: OwnershipCtx, mark: number): void {
  if (ctx.ledger.tmps.length <= mark) return;
  const reach: BcExpr[] = [];
  for (let i = 0; i < mark; i++) for (const f of ctx.ledger.tmps[i]!.fwd ?? []) reach.push(f);
  for (let grew = reach.length > 0; grew; ) {
    grew = false;
    for (let i = mark; i < ctx.ledger.tmps.length; i++) {
      const t = ctx.ledger.tmps[i]!;
      if (t.fwd === undefined || !reach.includes(t.e)) continue;
      for (const f of t.fwd) if (!reach.includes(f)) { reach.push(f); grew = true; }
    }
  }
  const kept: TmpEntry[] = [];
  for (let i = mark; i < ctx.ledger.tmps.length; i++) {
    const t = ctx.ledger.tmps[i]!;
    if (reach.includes(t.e)) kept.push(t);
    else if (!t.claimed && t.fwd === undefined) noteDrop(ctx, 1, "temp", t.e.span, t.ty);
  }
  ctx.ledger.tmps.length = mark;
  ctx.ledger.tmps.push(...kept);
}


/**
 * D133 计入点 4：内建容器方法的 `drops(T)` 契约（next/10，真值源 `builtin_index`）。`"T"` 记接收者的元素；
 * 元素可能 NeedsDrop 的内建容器上 `mut self` / `own self` 方法缺标记说明索引与真值源不一致，抛内部断言（设计卡 FC-7 / FC-17）
 */
export function noteBuiltinDrops(ctx: OwnershipCtx, name: string, target: BcExpr, span: SourceSpan): void {
  const host = builtinContainerHost(target.src?.ty ?? null);
  if (host === null) return;
  const m = BASE_BUILTIN_INDEX.methods[host]?.find((x) => x.name === name);
  if (m === undefined) return;
  if (m.drops === null && (m.recvMode === "mut" || m.recvMode === "own")) {
    throw new Error(`内部错误：内建容器方法 ${host}.${name} 是 ${m.recvMode} self，却没有 drops 契约标记（FC-17，${span.file}:${span.startLine}）`);
  }
  if (m.drops === "T") noteDrop(ctx, 4, "drops", span, target.src?.ty ?? null, [{ kind: "elem" }]);
}


/** 到达去向的类型（`coerce` 末项的 `to`，否则 `ty`）；D133 绑定的析构类型来源 */
export function reachTy(ctx: OwnershipCtx, e: BcExpr): TypeExpr | null {
  const s = e.src;
  if (s !== undefined && s.ty !== undefined) return s.coerce?.at(-1)?.to ?? s.ty;
  return e.kind === "own" ? reachTy(ctx, e.inner) : null;
}


/** 当前栈上名为 name、声明序为 seq 的绑定；已弹栈返回 null */
export function bindingAt(ctx: OwnershipCtx, name: string, seq: number): Binding | null {
  for (const frame of ctx.state.stack) for (const b of frame) if (b.name === name && b.seq === seq) return b;
  return null;
}


/**
 * 表达式的类型：decl_check 写在 Core 节点上的 `ty`，经 `toCoreType` 派生（S5 设计 §5.3）。本检查器不推类型；
 * 没有 `ty`（非值语法位置、build 合成的节点）即为 null。
 */
export function tyOf(ctx: OwnershipCtx, e: BcExpr): CoreType | null {
  const t = e.src?.ty;
  return t !== undefined ? toCoreType(t, ctx.in.model.typeEnv) : null;
}


export function isRangeIndex(ctx: OwnershipCtx, e: Extract<BcExpr, { kind: "index" }>): boolean {
  const idx0 = e.index.kind === "seq" && e.index.exprs.length === 1 ? e.index.exprs[0]! : e.index;
  return idx0.kind === "struct" && (idx0.typeName === "Range" || idx0.typeName === "RangeInclusive");
}


export function indexOpCall(ctx: OwnershipCtx, e: Extract<BcExpr, { kind: "index" }>): Extract<BcExpr, { kind: "call" }> | null {
  const t = tyOf(ctx, e.target);
  if (t === null) return null;
  const base = autoDeref(t);
  const opHit = selectOperator(ctx.in.model, base, "[]", 2);
  if (opHit === null) return null;
  const mName = opHit.ms.member;
  return {
    kind: "call",
    callee: { kind: "field", target: e.target, name: mName, optional: false, span: e.span },
    args: [{ mode: null, expr: e.index, span: e.index.span }],
    span: e.span,
  };
}


/** 是否为返回 `never` 的原子终止调用（next/00 §2.2 第 1 条） */
export function isNeverCall(ctx: OwnershipCtx, e: BcExpr): boolean {
  if (e.kind !== "call") return false;
  const ty = e.src?.ty;
  return ty !== undefined && ty.kind === "TypeName" && ty.path.length === 1 && ty.path[0] === "never";
}


/** 令牌根解析：kind / 根名 / 声明序（local 及带 `@seq` 的 in / place）/ 字段路径 */
export function tokInfo(ctx: OwnershipCtx, t: string): { kind: string; name: string; seq: number; path: string[] } | null {
  if (t.startsWith("local:")) {
    const rest = t.slice(6);
    const at = rest.indexOf("@");
    if (at < 0) return null;
    const colon = rest.indexOf(":", at);
    return {
      kind: "local",
      name: rest.slice(0, at),
      seq: Number(rest.slice(at + 1, colon < 0 ? rest.length : colon)),
      path: colon < 0 ? [] : rest.slice(colon + 1).split("."),
    };
  }
  if (t.startsWith("place:")) {
    const rest = t.slice(6);
    const colon = rest.indexOf(":");
    const head = colon < 0 ? rest : rest.slice(0, colon);
    const at = head.indexOf("@");
    return {
      kind: "place",
      name: at < 0 ? head : head.slice(0, at),
      seq: at < 0 ? -1 : Number(head.slice(at + 1)),
      path: colon < 0 ? [] : rest.slice(colon + 1).split("."),
    };
  }
  if (t.startsWith("in:")) {
    const rest = t.slice(3);
    const at = rest.indexOf("@");
    return {
      kind: "in",
      name: at < 0 ? rest : rest.slice(0, at),
      seq: at < 0 ? -1 : Number(rest.slice(at + 1)),
      path: [],
    };
  }
  if (t === "static" || t === "env" || t === "temp") return { kind: t, name: "", seq: -1, path: [] };
  return null;
}


/** 去向合法性判定的令牌根形：剥离形参 `@seq` 与 `place` 字段路径 */
export function tokRootForm(ctx: OwnershipCtx, t: string): string {
  if (t.startsWith("in:")) return `in:${tokInfo(ctx, t)?.name ?? t.slice(3)}`;
  if (t.startsWith("place:")) return `place:${tokInfo(ctx, t)?.name ?? t.slice(6)}`;
  return t;
}


/** 切片 / str / dyn 本身是视图值。含视图字段的结构体不算。 */
export function pureViewTy(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  if (ty === null) return false;
  const t = peelNullable(ty);
  if (t.kind === "slice") return true;
  return t.kind === "name" && (t.name === "str" || t.name === "dyn" || t.name === "mutdyn");
}


/** 按身份解析来源令牌对应的绑定：带 `@seq` 的令牌精确匹配 `(name, seq)`（防闭包同名形参遮蔽串号，D233 验收 H10/H12/H14），无序旧令牌仅对形参回退按名查找 */
export function lookupTokenBinding(ctx: OwnershipCtx, inf: { readonly kind: string; readonly name: string; readonly seq: number }): Binding | null {
  if (inf.seq >= 0) return bindingAt(ctx, inf.name, inf.seq);
  return inf.kind === "local" ? null : lookupParam(ctx, inf.name);
}


function lookupParam(ctx: OwnershipCtx, name: string): Binding | null {
  for (let i = ctx.state.stack.length - 1; i >= 0; i--) {
    const frame = ctx.state.stack[i];
    for (let j = frame.length - 1; j >= 0; j--) {
      const b = frame[j]!;
      if (b.name === name && b.isParam) return b;
    }
  }
  return null;
}


// -------------------------------------------------------------------------
// S2.2-2：句柄 guard 的来源、主柄位置锁、出块 / 出函数的寿命与逃逸警告（next/05 §3.5、§5.2）
// -------------------------------------------------------------------------

/** `a.b.c`（只有标识符 / `self` 与字段，不经下标、解包、调用）的路径；其余返回 null——位置锁只认词法可命名的路径（§3.5 第 2 条） */
export function plainPath(ctx: OwnershipCtx, e: BcExpr): Place | null {
  const fields: string[] = [];
  let cur = e;
  while (cur.kind === "field") {
    fields.unshift(cur.name);
    cur = cur.target;
  }
  if (cur.kind === "ident" || cur.kind === "self") return { name: cur.kind === "self" ? "self" : cur.name, fields, indexed: false };
  return null;
}


/**
 * 有效类型：转换之后的类型（结构设计卡 §2.4）。`tyOf` 读的是转换前的 `ty`，围栏取值 `v[i]` 在那里是 `T`，转换后才是 `borrow T`
 */
export function effTyOf(ctx: OwnershipCtx, e: BcExpr): CoreType | null {
  const co = e.src?.coerce;
  if (co !== undefined && co.length > 0) {
    const rg = co.find((c) => c.kind === "RcheckGuard");
    return toCoreType(rg !== undefined ? rg.to : co[co.length - 1]!.to, ctx.in.model.typeEnv);
  }
  return tyOf(ctx, e);
}


export function warnGuard(ctx: OwnershipCtx, span: SourceSpan, message: string): void {
  err(ctx, W0201, span, message);
}


/** 被调者是枚举变体构造时返回载荷类型表（`E.V(...)`，路径或字段两种形态）。 */
export function variantPayload(ctx: OwnershipCtx, callee: BcExpr): readonly (CoreType | null)[] | null {
  let enumName: string | undefined;
  let variantName: string | undefined;
  if (callee.kind === "opaque" && callee.path !== null && callee.path.length >= 2) {
    enumName = callee.path[callee.path.length - 2];
    variantName = callee.path[callee.path.length - 1];
  } else if (callee.kind === "field" && callee.target.kind === "ident" && lookup(ctx, callee.target.name) === null) {
    enumName = callee.target.name;
    variantName = callee.name;
  }
  if (enumName === undefined) return null;
  const resolvedEnum = resolveBcAssocOwner(ctx.in.model, enumName);
  const v = (ctx.in.model.enums.get(resolvedEnum) ?? ctx.in.model.enums.get(enumName))?.variants.find((x) => x.name === variantName);
  return v === undefined ? null : v.payload;
}
