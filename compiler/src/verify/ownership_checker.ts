// ============================================================================
// ownership_checker —— C2.3 所有权
// 诊断只用既有码：E0106 / E0201 / E0211 / E0214。
//
// 分支按路径汇合：任一未发散路径把 NeedsDrop 留成 Moved，汇合后就是 Moved。
// 循环回边上看见这种移交，报 E0201。块出口和 return 按声明逆序静默析构。
// mask / uncheck / 闭包仍是岛，体内移交不外溢。视图与借用绑定留 C3。
//
// 自定义 drop、字段却全是平凡值的结构体，规范里只是 NeedsDrop，
// 既不是 UniqueMove 也不是 SharedValue。复制它会双析构，所以本片
// 把它判成 UniqueMove，`val y = x` 走 E0211。
//
// C2.5：raise 与 return 同构（投递值、全量析构、发散）；标号 break/continue
// 把快照直接投递进目标循环的 bucket；`?? 发散` 的失败边克隆走一遍再还原；
// |> 按被调首参模式消费左侧；enum/error 负载参与存储归类；调用返回类型
// 进签名，绑定初始化能推出 *T / Vec / String。
//
// C3.1：存储归类迁到 borrow_cfg/types.ts；S5e 起表达式类型只读 Core 节点的 `ty`，
// 方法解析接入内建签名表（surface/03），借用绑定产生点（borrow / consume
// bind）按 core/02 §4.3 建非拥有 / 拥有绑定。
//
// C3.2：视图来源与逃逸（core/03 §2 令牌、§3.1 / §3.3 / §3.3a / §3.4 / §3.5）。
// 令牌按字符串编码：static / in:p / place:p / env / local:x@seq / temp。
// 去向两档：ret 收 Static + In + Place(调用方落点)；mut 去向只收 Static + In(+env)。
// 直接调用用已分析的 FlowImpl（前向引用退 FlowContract，单调保守），
// 函数值 / 闭包值调用用 FlowContract。E0202 冻结与三禁忌归 C3.3。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import type { Block as CoreBlock, Expr as CoreExpr, TypeExpr } from "../core/ast.ts";
import { keyOf } from "../core/ast.ts";
import { BASE_BUILTIN_INDEX } from "../sema/builtin_index.ts";
import {
  classifyArenaGetRole,
  matchArenaBorrowCall,
  type ArenaGetParent,
} from "../core/arena_access.ts";
import type { CoreType, FnSig, ParamMode } from "../core/types.ts";
import type { BcArg, BcExpr, BcFn, BcParam, BcStmt, BcModule, BindSel } from "../verify/borrow_cfg/ir.ts";
import { armTailExpr } from "../verify/borrow_cfg/ir.ts";
import { expandSurfaceTypeAlias, toCoreType } from "../verify/borrow_cfg/build.ts";
import { exprCrossesGcEdge, exprInvolvesGc, isStrongGcCore, pathCrossesGcEdge } from "./gc/gc_ownership.ts";
import { exactGatedOwnerOfTypeExpr, skip, skipMark, skipRollback } from "./skip_audit.ts";
import { displayName, fullForm } from "../sema/type_names.ts";
import { BUILTIN_TYPE_SET_ALIASES } from "../sema/builtins.gen.ts";
import { boundsExcludeView } from "../sema/predicates.ts";
import type { ViewScope } from "../verify/borrow_cfg/types.ts";
import {
  assocFnCandidate,
  autoDeref,
  ARENA_MUT,
  ARENA_MUT_SLICE,
  ARENA_READ,
  ARENA_SLICE,
  ARENA_STR,
  GUARD_MUT,
  GUARD_READ,
  HANDLE_OWN,
  HANDLE_WEAK,
  containsGuard,
  builtinSig,
  calleeClosureSig,
  elemType,
  isRefSentinel,
  fieldType,
  flowContractEdges,
  hasCustomDrop,
  hasUnknown,
  resolveBoundMethodSig,
  isAssocProjName,
  isExclusiveViewCore,
  isView,
  named,
  peelNullable,
  placeCanEscape,
  selectMethodSig,
  selectOperator,
  selType,
  storageClass,
  subst,
  type TypeEnv,
  type Storage,
} from "./borrow_cfg/types.ts";
import {
  ARENA_TOK_PREFIX,
  E0322,
  E0325,
  E0328,
  collectMovedOutLocalArenas,
  emitArenaTrivialBorrowForbidden,
  emitArenaViewEscape,
  emitLocalArenaEscapeIfUnmoved,
  isArenaPtrType,
  isArenaTokOrigin,
  makeFreshArenaTok,
  parseArenaGuardBind,
  r4LocalSourcesOfExpr,
  stampArenaGuardOrigin,
  type ArenaDomainSource,
  type R4LocalArena,
} from "./arena/index.ts";
import { GC_REF, GC_WEAK } from "./gc/gc_ownership.ts";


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
  | "W0201_GUARD_ESCAPE"
  | "W0203_REDUNDANT_OWN"
  | "W0306_ARENA_MUT_SLICE_NARROWING"
  | "E0227_RCHECK_GUARD_ESCAPES_FENCE"
  | "W0202_FLOW_IMPL_WIDENED";

export interface SemaDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

const FIX: Record<SemaCode, string> = {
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
  W0306_ARENA_MUT_SLICE_NARROWING: "可写 arena 切片窄化为只读切片或借出只读 `[]T` 视图；确认无并发可写副本写入后可在函数或语句上加 `@safe(\"申明原因\")` 消警（next/04 §6.6）。",
  W0202_FLOW_IMPL_WIDENED: "FlowImpl 边集比上一构建扩大，可能影响下游调用点的视图判定。复核该函数的来源去向，必要时收紧实现。",
};

const EMPTY_PARAMS: ReadonlySet<string> = new Set();

const E0106 = "E0106_READONLY_PARAM_MUTATION";
const E0201 = "E0201_USE_AFTER_OWN";
const E0202 = "E0202_VIEW_INVALIDATION";
const E0203 = "E0203_VIEW_STRUCT_ESCAPE";
const E0205 = "E0205_STACK_CLOSURE_ESCAPE";
const E0207 = "E0207_LOCAL_VIEW_RETURN_ESCAPE";
const E0208 = "E0208_MOVE_OUT_OF_SHARED_GC";
const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";
const E0212 = "E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN";
const E0214 = "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP";
const E0215 = "E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN";
const E0216 = "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN";
const E0219 = "E0219_DROP_HOOK_CONSUMES_SELF";
const E0220 = "E0220_DIRECT_DROP_HOOK_CALL";
const E0221 = "E0221_DROP_NOTHING_TO_RELEASE";
const E0225 = "E0225_COPY_CAPTURE_NOT_COPYABLE";
const E0226 = "E0226_DROP_HOOK_ON_VIEW_TYPE";
const W0201 = "W0201_GUARD_ESCAPE";
const W0203 = "W0203_REDUNDANT_OWN";
const E0227 = "E0227_RCHECK_GUARD_ESCAPES_FENCE";
const W0202 = "W0202_FLOW_IMPL_WIDENED";

type Flow = "fall" | "return" | "break" | "continue";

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

interface LoopExits {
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
interface ReserveEntry {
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
interface CallReserve {
  readonly entries: ReserveEntry[];
  readonly parent: CallReserve | null;
}

/** 分支值的去向（`checkBranch` 的参数，见 `checkStmts`） */
type BranchDest = "discard" | "value" | "ret" | "raise";

interface Binding {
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
interface DropSrc {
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
interface TmpEntry {
  readonly e: BcExpr;
  readonly ty: TypeExpr | null;
  claimed: boolean;
  readonly fwd?: readonly BcExpr[];
}

/** 内建容器宿主名（`builtin_index` 的方法表键）：剥掉引用壳后的 `Vec` / `SlotBuf` / `T?`；用户同名类型带 `declKey`，不算 */
function builtinContainerHost(t: TypeExpr | null): string | null {
  let cur = t;
  while (cur !== null && cur.kind === "TypeRef") cur = cur.inner;
  if (cur === null) return null;
  if (cur.kind === "TypeNullable") return "T?";
  if (cur.kind !== "TypeName" || cur.declKey !== undefined) return null;
  const k = keyOf(cur);
  return k === "Vec" || k === "SlotBuf" ? k : null;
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

interface Place {
  readonly name: string;
  readonly fields: readonly string[];
  /** 路径上经过下标（`rootPath` 把下标折回容器根，`fields` 不含它）。D104：整体绑定 = 无字段且未经下标，见 `isWhole` */
  readonly indexed: boolean;
}

/** `Place` 指的是整个绑定（`v`，而不是 `v.f` / `v[i]`）。“整体移交 / 整体消费”的判定唯一定义处（台账 D104） */
function isWhole(p: Place): boolean {
  return p.fields.length === 0 && !p.indexed;
}

/** guard 的来源（见 `Binding.guardSrc`）；`name` / `seq` / `fields` 只对 `owner` / `owner-weak` 有意义（根绑定与主柄的字段路径） */
interface GuardSrc {
  readonly kind: "owner" | "owner-weak" | "fence" | "other";
  readonly name: string;
  readonly seq: number;
  readonly fields: readonly string[];
  /** 只对 `fence`：来源所属围栏入口时的声明序水位（“围栏外的位置”判定用，结构设计卡 §2.6；接入之前为 -1） */
  readonly fenceSeq?: number;
}
const guardSrcKey = (g: GuardSrc): string => `${g.kind}|${g.name}|${g.seq}|${g.fields.join(".")}|${g.fenceSeq ?? ""}`;
/** 来源集合去重。来源数组一律不可变：更新都产生新数组，所以栈克隆的浅拷贝共享数组是安全的（结构设计卡 §2.1 第 2 条） */
function dedupGuardSrc(srcs: readonly GuardSrc[]): GuardSrc[] {
  const seen = new Set<string>();
  const out: GuardSrc[] = [];
  for (const g of srcs) {
    const k = guardSrcKey(g);
    if (!seen.has(k)) { seen.add(k); out.push(g); }
  }
  return out;
}
function unionGuardSrc(a: readonly GuardSrc[] | undefined, b: readonly GuardSrc[]): GuardSrc[] {
  return dedupGuardSrc([...(a ?? []), ...b]);
}
const GUARD_OTHER: GuardSrc = { kind: "other", name: "", seq: -1, fields: [] };
/** 循环回边不动点每层的趟数上限（结构设计卡 §2.5 第 5 条、FC-9） */
const LOOP_GUARD_PASS_CAP = 8;

class Checker {
  readonly diagnostics: SemaDiagnostic[] = [];
  /** M2 §7 Q4：类型推不出而跳过的绑定 / 实参位置计数（准出报告公开） */
  unknownSites = 0;
  private stack: Binding[][] = [];
  private flow: Flow = "fall";
  private loops: LoopExits[] = [];
  private inDrop = false;
  private selfType: string | null = null;
  private readonly model: BcModule;
  private readonly env: TypeEnv = {
    bindingType: (n) => this.lookup(n)?.ty ?? null,
    typeParamBounds: (tp) => this.curFn?.typeParamBounds?.[tp],
    exprType: (e) => this.tyOf(e),
  };
  // ---- C3.2 视图层状态 ----
  private curFn: BcFn | null = null;
  /** 当前函数带 `@safe("…")`（闭包体 `curFn` 置空，申明仍然覆盖其中的 guard 逃逸，所以单独记） */
  /** 当前返回位置的期望返回类型：函数 fn.ret / 闭包 ret（验收 B3——闭包体内 return 同样走视图逃逸检查） */
  private curRet: CoreType | null = null;
  private curTypeParams: ReadonlySet<string> = new Set();
  /** R5-M4：视图判定用形参集——约束可证非视图的 `T`（`T: TrivialCopy` 或 `T: 标量类型集`）已剔除，无约束 `T` 保守保留 */
  private viewParams: ReadonlySet<string> = new Set();
  private curImpl: FlowImpl | null = null;
  private legalRet: ReadonlySet<string> = new Set();
  /** S2.1b-2 O2 + P-38：branch 臂尾表达式在其作用域内算出的来源与借链（键为尾表达式节点） */
  private armOrg = new Map<BcExpr, { org: Set<string>; loan: Set<string>; guards: GuardSrc[] }>();
  private seqCounter = 0;
  /** 当前语句里，带 drop 钩子且 Origin 非空的临时值冻结的来源根。语句结束弹出。 */
  private stmtHooks: { name: string; seq: number; param: boolean }[] = [];
  private stmtHookMarks: number[] = [];
  /**
   * S2.1 LocalFrame 作用域水位（next/07 §2 第 2 条）：`new stack` 视图的 Origin
   * 记 `local:<stack>@<栈顶值>`。栈顶 = 最近一次进入“分配随其死亡”的作用域时的
   * seqCounter 快照——函数帧为 0，循环迭代为其入口水位，闭包为其入口水位。
   * 序比较（absorbDest）据此拒绝把迭代/闭包级分配赋给更长寿的外层绑定。
   */
  private frameScopeSeqs: number[] = [];
  /** 已分析函数的 FlowImpl（按签名表键：name / Owner.m），前向引用回退契约 */
  readonly impls = new Map<string, FlowImpl>();
  /**
   * C3.5 闭包捕获边界（E0212）：闭包岛体内，凡解析到边界层以下的
   * 外层绑定且未列入捕获清单，即隐式捕获（next/00 §6.1）。
   * depth 为进入岛时的栈深；allowed 为捕获名；reported 去重。
   */
  private closureBoundary: { depth: number; allowed: ReadonlySet<string>; reported: Set<string>; entrySeq?: number; tmpBase?: number } | null = null;
  /** D133：当前函数（含闭包岛）的析构点事实；`loopRollbackPoint` 按长度回滚 */
  private readonly dropLog: DropFact[] = [];
  /** D133：语句级临时值登记表，按语句结算；`loopRollbackPoint` 按长度回滚 */
  private readonly tmps: TmpEntry[] = [];
  /** D133：各函数体的析构点事实（产物，只在 `checkFn` 末尾追加） */
  readonly dropFacts: FnDropFacts[] = [];
  /** 正在检查的 `rcheck` 围栏（由外向内）：入口时的声明序水位与清单根的声明序（结构设计卡 §2.6 末段；“围栏外的位置”判定用） */
  private fences: { readonly startSeq: number; readonly rootSeqs: ReadonlyMap<string, number> }[] = [];
  /**
   * C3.5 契约令牌追踪：originSet 求值期内经 FlowContract 回退
   * 路径产出的令牌集，用于在诊断里注明“此处使用签名契约”（K1 §5.4）。
   */
  private contractAccum: Set<string> | null = null;

  constructor(model: BcModule, externalImpls?: ReadonlyMap<string, FlowImpl>) {
    this.model = model;
    if (externalImpls !== undefined) {
      for (const [k, v] of externalImpls) this.impls.set(k, v);
    }
  }

  run(): void {
    for (const fn of this.model.fns) this.checkFn(fn);
  }

  private err(code: SemaCode, span: SourceSpan, message: string, fixRecipe?: string): void {
    this.diagnostics.push({ code, message, fixRecipe: fixRecipe ?? FIX[code], span });
  }

  private get arenaEmit(): (code: string, span: SourceSpan, message: string) => void {
    return (code, span, message) => this.err(code as SemaCode, span, message);
  }

  private readonly gcViewReported = new Set<string>();

  private errGcView(span: SourceSpan, message: string): void {
    const k = `${span.file}:${span.startLine}:${span.startCol}:${span.endLine}:${span.endCol}`;
    if (this.gcViewReported.has(k)) return;
    this.gcViewReported.add(k);
    this.err(E0215, span, message);
  }

  private gcCrossesEdge(e: BcExpr): boolean {
    return exprCrossesGcEdge(e, (n) => this.lookup(n), (x) => this.tyOf(x), (t, f) => this.fieldType(t, f), elemType);
  }

  private gcInvolves(e: BcExpr): boolean {
    return exprInvolvesGc(e, (n) => this.lookup(n), (x) => this.tyOf(x), (t, f) => this.fieldType(t, f), elemType);
  }

  private readonly resolveCoreExprTy = (x: CoreExpr): TypeExpr | null =>
    expandSurfaceTypeAlias(x.ty ?? null);

  /**
   * S2.3-1a/1d + S2.3-2 R3 方案 (a)：经 `BcExpr.src` 强制调用中立层 `core/arena_access.ts` 的 `matchArenaBorrowCall`
   * 检测 `recv.get()?` / `recv.get_opt()` / `recv.get_mut()?`。
   * 失败关闭：若存在 arena `get/get_opt/get_mut` 调用却缺失 `e.src`，绝不静默降级为非借用位，而是经 `skip()` 记账并保留结构兜底判定。
   */
  private arenaBorrowCall(
    e: BcExpr,
  ): { readonly method: "get" | "get_opt" | "get_mut"; readonly recv: BcExpr; readonly recvTy: Extract<CoreType, { kind: "name" }> } | null {
    const inner = e.kind === "unwrap" && e.await !== true ? e.inner : e;
    if (inner.kind !== "call" || inner.callee.kind !== "field" || inner.args.length !== 0) return null;
    const m = inner.callee.name;
    if (m !== "get" && m !== "get_opt" && m !== "get_mut") return null;
    if (e.src !== undefined) {
      const matched = matchArenaBorrowCall(e.src, this.resolveCoreExprTy);
      if (matched === null) return null;
      const rt = this.tyOf(inner.callee.target);
      if (!isArenaPtrType(rt) || rt === null || rt.kind !== "name") return null;
      return { method: matched.method, recv: inner.callee.target, recvTy: rt };
    }
    const rt = this.tyOf(inner.callee.target);
    if (!isArenaPtrType(rt) || rt === null || rt.kind !== "name") return null;
    skip("arena-get-no-src", "capability", `${m}@${e.span.file}:${e.span.startLine}`);
    return { method: m, recv: inner.callee.target, recvTy: rt };
  }

  private movedOutLocalArenas: ReadonlySet<string> = new Set();

  private r4LocalsOf(e: BcExpr): readonly R4LocalArena[] {
    return r4LocalSourcesOfExpr(e, (n) => this.lookup(n), (x) => this.tyOf(x));
  }

  /** S2.3-1a/1d：求 arena 指针表达式在当前函数内词法溯源到的 `BumpArena` 路径（E0202 范围完整不变；附 R4 封闭局部来源） */
  private arenaDomainOfExpr(e: BcExpr): ArenaDomainSource | null {
    const r4 = this.r4LocalsOf(e);
    const attach = (base: { readonly name: string; readonly seq: number; readonly fields: readonly string[] } | null): ArenaDomainSource | null => {
      if (base !== null) return r4.length > 0 ? { ...base, r4Locals: r4 } : base;
      if (r4.length > 0) return { name: "", seq: -1, fields: [], r4Locals: r4 };
      return null;
    };
    switch (e.kind) {
      case "ident":
      case "self": {
        const b = this.lookup(e.kind === "self" ? "self" : e.name);
        return b?.arenaDomainSrc ?? null;
      }
      case "own":
      case "unwrap":
      case "deref":
        return attach(this.arenaDomainOfExpr(e.inner));
      case "seq": {
        if (e.src?.kind === "NewExpr" && e.src.head.ctor === "arena" && e.src.head.arena !== null) {
          const b = this.lookup(e.src.head.arena);
          if (b !== null) return attach({ name: b.name, seq: b.seq, fields: [] });
        }
        return attach(null);
      }
      case "call": {
        if (e.callee.kind !== "field") return attach(null);
        const recv = e.callee.target;
        const rt = this.tyOf(recv);
        if (rt !== null && rt.kind === "name" && rt.name === "BumpArena") {
          const path = this.plainPath(recv);
          if (path !== null) {
            const b = this.lookup(path.name);
            if (b !== null) return attach({ name: b.name, seq: b.seq, fields: path.fields });
          }
          return attach(null);
        }
        if (isArenaPtrType(rt) && (e.callee.name === "at" || e.callee.name === "clone")) {
          // E0202 溯源保留 at()/clone()；R4 封闭定义不跨 at()/clone()，r4 此处为空
          const sub = this.arenaDomainOfExpr(recv);
          return sub !== null && sub.seq >= 0 ? { name: sub.name, seq: sub.seq, fields: sub.fields } : null;
        }
        return attach(null);
      }
      case "index": {
        // E0202 溯源保留子切片 s[i..j]；R4 封闭定义不跨子切片
        if (isArenaPtrType(this.tyOf(e.target))) {
          const sub = this.arenaDomainOfExpr(e.target);
          return sub !== null && sub.seq >= 0 ? { name: sub.name, seq: sub.seq, fields: sub.fields } : null;
        }
        return attach(null);
      }
      default:
        return attach(null);
    }
  }

  /** S2.3-1a/1d + 设计卡 D304：求派生借用表达式所持有的同函数 `BumpArena` 域锁路径集（含直接入结构体/元组/数组/分支的新铸守卫） */
  private arenaDomainLocksOfExpr(
    e: BcExpr,
    allowSingleObjGet = false,
  ): readonly { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] {
    const ab = this.arenaBorrowCall(e);
    if (ab !== null) {
      const holdsLock =
        ab.method === "get_mut" ||
        ab.recvTy.name === ARENA_STR ||
        ab.recvTy.name === ARENA_SLICE ||
        ab.recvTy.name === ARENA_MUT_SLICE ||
        (allowSingleObjGet && ab.method === "get" && (ab.recvTy.name === ARENA_READ || ab.recvTy.name === ARENA_MUT));
      if (holdsLock) {
        const dom = this.arenaDomainOfExpr(ab.recv);
        return dom !== null && dom.seq >= 0 ? [{ name: dom.name, seq: dom.seq, fields: dom.fields }] : [];
      }
      return [];
    }
    const dedup = (
      items: readonly { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[],
    ): readonly { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] => {
      if (items.length <= 1) return items;
      const seen = new Set<string>();
      const out: { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] = [];
      for (const it of items) {
        const k = `${it.name}@${it.seq}:${it.fields.join(".")}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(it);
      }
      return out;
    };
    switch (e.kind) {
      case "ident":
      case "self": {
        const b = this.lookup(e.kind === "self" ? "self" : e.name);
        return b?.arenaDomainLocks ?? [];
      }
      case "own":
      case "unwrap":
        return this.arenaDomainLocksOfExpr(e.inner, allowSingleObjGet);
      case "coalesce":
        return this.arenaDomainLocksOfExpr(e.left, false);
      case "deref": {
        const it = this.tyOf(e.inner);
        if (it !== null && it.kind === "name" && (it.name === ARENA_STR || it.name === ARENA_SLICE || it.name === ARENA_MUT_SLICE)) {
          const dom = this.arenaDomainOfExpr(e.inner);
          return dom !== null && dom.seq >= 0 ? [{ name: dom.name, seq: dom.seq, fields: dom.fields }] : [];
        }
        return this.arenaDomainLocksOfExpr(e.inner, allowSingleObjGet);
      }
      case "field":
      case "index":
        return this.arenaDomainLocksOfExpr(e.target);
      case "call":
        return e.callee.kind === "field" && this.isViewTy(this.tyOf(e)) ? this.arenaDomainLocksOfExpr(e.callee.target, true) : [];
      case "struct": {
        const out: { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] = [];
        for (const f of e.fields) out.push(...this.arenaDomainLocksOfExpr(f, false));
        return dedup(out);
      }
      case "seq": {
        if (e.op !== undefined && e.op !== "??") return [];
        const out: { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] = [];
        for (const it of e.exprs) out.push(...this.arenaDomainLocksOfExpr(it, false));
        return dedup(out);
      }
      case "branch": {
        const out: { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] = [];
        for (const arm of e.arms) {
          const tail = armTailExpr(arm);
          if (tail !== null) {
            out.push(...this.arenaDomainLocksOfExpr(tail, false));
          }
        }
        if (e.fallthrough) {
          out.push(...this.arenaDomainLocksOfExpr(e.cond, false));
        }
        return dedup(out);
      }
      default:
        return [];
    }
  }

  /** S2.3-1a：查找栈上是否仍有存活的派生借用锁定该 `BumpArena` 路径（`fields` 是锁路径的前缀含相等即命中，覆盖 `h.a = …`、`h = …`、`drop h`、`own h`） */
  private arenaDomainLockHit(b: Binding, fields: readonly string[]): string | null {
    for (const frame of this.stack) {
      for (const cand of frame) {
        if (cand.state !== "alive" || cand.arenaDomainLocks === undefined) continue;
        for (const lock of cand.arenaDomainLocks) {
          if (lock.name !== b.name || lock.seq !== b.seq) continue;
          if (fields.every((f, i) => lock.fields[i] === f)) return cand.name;
        }
      }
    }
    return null;
  }

  /** S2.3-1a：表达式是否落在平凡 arena 对象（`b.get_mut()?` / `b.get()?` 及其局部借用）的字段或值上（E0325 内联数组借用禁令） */
  private isFromArenaTrivialObj(e: BcExpr): boolean {
    let cur: BcExpr = e;
    for (;;) {
      const ab = this.arenaBorrowCall(cur);
      if (ab !== null && (ab.recvTy.name === ARENA_MUT || ab.recvTy.name === ARENA_READ)) return true;
      if (cur.kind === "field") { cur = cur.target; continue; }
      if (cur.kind === "unwrap" || cur.kind === "deref") { cur = cur.inner; continue; }
      if (cur.kind === "ident" || cur.kind === "self") {
        const b = this.lookup(cur.kind === "self" ? "self" : cur.name);
        return b?.arenaMutObj === true;
      }
      return false;
    }
  }

  /** P-38 借链令牌构造与解析（携带全局唯一 Binding.seq 与代际 gen，防止内外层影蔽串号） */
  private loanTok(name: string, seq: number, gen: number): string {
    return `loan:${name}@${seq}#${gen}`;
  }

  private parseLoanTok(t: string): { readonly name: string; readonly seq: number; readonly gen: number } | null {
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

  private bindingLoanSelf(b: Binding): string[] {
    return [...b.activeGens].map((g) => this.loanTok(b.name, b.seq, g));
  }

  private isExclusiveBinding(b: Binding): boolean {
    return isExclusiveViewCore(b.ty) || b.holdsExclusiveLoan === true;
  }

  private bindingMatchesLoan(b: Binding, t: string): boolean {
    const inf = this.parseLoanTok(t);
    return inf !== null && inf.name === b.name && inf.seq === b.seq && b.activeGens.has(inf.gen);
  }

  /** P-38：`mut []T` 的独占/写入内建方法（`swap`/`slice_mut`/`split_at_mut`/`index_mut_place` 等），其余如 `len`/`as_slice`/`slice`/`get` 属只读方法 */
  private isMutSliceExclusiveBuiltin(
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

  private viewScope(): ViewScope {
    return {
      viewParams: this.viewParams,
      allTypeParams: this.curTypeParams,
      typeParamBounds: this.env.typeParamBounds,
    };
  }

  /** 具体视图检查作用域（R1）：仅跳过当前函数类型形参及其抽象投影（交 decl_check 报 E0515），具体根投影 `<assoc:C.Item>` 仍先归一并失败关闭 */
  private concreteViewScope(): ViewScope {
    return {
      viewParams: EMPTY_PARAMS,
      allTypeParams: this.curTypeParams,
      concreteOnly: true,
    };
  }

  private isViewTy(ty: CoreType | null): boolean {
    return isView(this.model, ty, this.viewScope());
  }

  /** 栈 `dyn Trait` / `mut dyn Trait`（name 键 "dyn" / "mutdyn"）——S1.3 B1 视图公理 */
  private isDynTy(ty: CoreType | null): boolean {
    return ty !== null && ty.kind === "name" && (ty.name === "dyn" || ty.name === "mutdyn");
  }
  private isMutDynTy(ty: CoreType | null): boolean {
    return ty !== null && ty.kind === "name" && ty.name === "mutdyn";
  }

  /**
   * S5e（S5 设计 §5.1，P-25 DO-1）：叶子上的栈 `dyn` 擦除。decl_check 在进入擦除位的叶子上写 `coerce` 的 `ToDyn`，
   * 7 类擦除位置及其内层的括号、分支尾都一样，本检查器不再按去向类型猜擦除。已经是 `dyn` 的值没有 `ToDyn`（DO-2）。
   */
  private toDyn(e: BcExpr): { readonly mut: boolean } | null {
    const co = e.src?.coerce;
    if (co === undefined) return null;
    for (const c of co) if (c.kind === "ToDyn" && c.to.kind === "TypeDyn") return c;
    return null;
  }

  /**
   * `heap T → T` 隐式脱壳（core/02 §2.3，台账 D97）：decl_check 在叶子上写 `coerce` 的 `HeapUnbox` 并报 `E0216`（所有位置一处判定）。
   * 这里只读标记：带它的值已经是错的，不再追加 E0211 / 借用冲突这类二次诊断。
   */
  private heapUnbox(e: BcExpr): boolean {
    return e.src?.coerce?.some((c) => c.kind === "HeapUnbox") === true;
  }

  /**
   * P-25 DO-1：Origin(dyn(x)) = PlaceRoot(x) ∪ Origin(x)。PlaceRoot：字符串字面量取 Static（.rodata 静态头），
   * 左值位置取其位置根，其余右值（含 own 移出的值）取 Temp_stmt。`mut dyn` 要求可变且未冻结的位置（DO-3）。
   * e 不带 `ToDyn` 时返回 false，由调用方按路径规则溯源。
   */
  private erasedOrigin(e: BcExpr, out: Set<string>, owned = false): boolean {
    const td = this.toDyn(e);
    if (td === null) return false;
    if (owned) out.add("temp");
    else if (e.kind === "literal" && e.lit === "string") out.add("static");
    else if (this.isPlaceExpr(e) || this.hasSingleSliceIndexInChain(e)) for (const t of this.placeRootsOrTemp(e)) out.add(t);
    else out.add("temp");
    const ty = this.tyOf(e);
    if (this.isViewTy(ty)) {
      const saved = this.erasing;
      this.erasing = e;
      this.originOf(e, out);
      this.erasing = saved;
    }
    return true;
  }

  /**
   * 左值位置：绑定、形参，或其字段 / 元素下标投影（DO-1 第一类）。区间下标（`a[0..2]`）、用户下标算符的结果
   * 是右值临时值（DO-1 第三类）。
   */
  private isPlaceExpr(e: BcExpr): boolean {
    let cur = e;
    for (;;) {
      if (cur.kind === "field" || cur.kind === "unwrap" || cur.kind === "deref") cur = cur.kind === "field" ? cur.target : cur.inner;
      else if (cur.kind === "index") {
        const ix = cur.index.kind === "seq" && cur.index.exprs.length === 1 ? cur.index.exprs[0]! : cur.index;
        if (ix.kind === "struct" && (ix.typeName === "Range" || ix.typeName === "RangeInclusive")) return false;
        if (this.indexOpCall(cur) !== null) return false;
        cur = cur.target;
      } else return cur.kind === "ident" || cur.kind === "self";
    }
  }

  /** `erasedOrigin` 求源本身的视图 Origin 时，跳过同一节点上的擦除 */
  private erasing: BcExpr | null = null;

  private classify(ty: CoreType | null): Storage {
    return storageClass(this.model, ty, this.viewScope());
  }

  private fieldType(ty: CoreType, field: string): CoreType | null {
    return fieldType(this.model, ty, field);
  }

  private placeType(b: Binding, fields: readonly string[]): CoreType | null {
    let ty = b.ty;
    for (const f of fields) {
      if (ty === null) return null;
      ty = this.fieldType(ty, f);
    }
    return ty;
  }

  private lookup(name: string): Binding | null {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const frame = this.stack[i];
      for (let j = frame.length - 1; j >= 0; j--) {
        if (frame[j].name === name) return frame[j];
      }
    }
    return null;
  }

  /** 绑定所在的栈帧下标；不存在返回 -1 */
  private lookupDepth(name: string): number {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const frame = this.stack[i];
      for (const b of frame) {
        if (b.name === name) return i;
      }
    }
    return -1;
  }

  /** 诊断文案里的绑定显示名：静态绑定的声明身份键（含 `:`）转为可读路径，其余照原样 */
  private bindLabel(name: string, isStatic?: boolean): string {
    return isStatic === true ? displayName(fullForm(name)) : name;
  }

  /**
   * E0212 隐式捕获守卫：闭包岛体内解析到边界层以下的外层绑定即报。
   * 捕获名与模块级静态绑定放行（静态是模块/域级只读槽，无需列入捕获清单），每名报一次。
   */
  private captureGuard(name: string, span: SourceSpan): void {
    const cb = this.closureBoundary;
    if (cb === null || cb.allowed.has(name) || cb.reported.has(name)) return;
    if (this.lookup(name)?.isStatic === true) return;
    const d = this.lookupDepth(name);
    if (d < 0 || d >= cb.depth) return;
    cb.reported.add(name);
    this.err(E0212, span, `闭包体引用了未列入捕获清单的外层绑定 ${name}（隐式捕获禁止，next/00 §6.1）`);
  }

  /** 表达式是否为内建 `Vec<T>` / `[N]T` 的 `.as_slice()` 调用（AF1 修复建议用） */
  private isBuiltinAsSliceCall(e: BcExpr): boolean {
    if (e.kind !== "call" || e.callee.kind !== "field" || e.callee.name !== "as_slice" || e.args.length !== 0) return false;
    const hit = builtinSig(this.model, e, this.env);
    if (hit === null || hit.builtin === null) return false;
    const selfTy = hit.builtin.sig.params[0]?.ty;
    return selfTy !== undefined && selfTy !== null && (selfTy.kind === "array" || (selfTy.kind === "name" && selfTy.name === "Vec"));
  }

  /** 是否为非区间、非用户算符的单元素下标表达式，且目标类型为切片 `[]T` / `mut []T` */
  private isSingleSliceIndex(e: BcExpr): boolean {
    if (e.kind !== "index" || this.isRangeIndex(e) || this.indexOpCall(e) !== null) return false;
    const tt = this.tyOf(e.target);
    return tt !== null && peelNullable(autoDeref(tt)).kind === "slice";
  }

  /** 投影链中是否穿过切片单元素下标（如 `outer.as_slice()[0]` 或 `outer.as_slice()[0].f`） */
  private hasSingleSliceIndexInChain(e: BcExpr): boolean {
    let cur = e;
    for (;;) {
      if (cur.kind === "field") cur = cur.target;
      else if (cur.kind === "unwrap" || cur.kind === "deref") cur = cur.inner;
      else if (cur.kind === "index") {
        const idxNode = cur;
        if (this.isSingleSliceIndex(idxNode)) return true;
        if (this.isRangeIndex(idxNode) || this.indexOpCall(idxNode) !== null) return false;
        cur = idxNode.target;
      } else return false;
    }
  }

  private rootPath(e: BcExpr): Place | null {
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
      this.captureGuard(nm, cur.span);
      return { name: nm, fields, indexed };
    }
    return null;
  }

  /** 位置表达式是否经过字段或下标投影（结构性活位置，core/02 §3.3）；`unwrap` 不算投影。 */
  private hasProjection(e: BcExpr): boolean {
    let cur = e;
    for (;;) {
      if (cur.kind === "field" || cur.kind === "index") return true;
      if (cur.kind === "unwrap" || cur.kind === "deref") cur = cur.inner;
      else return false;
    }
  }

  private peelOwn(e: BcExpr): { owned: boolean; expr: BcExpr } {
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
  private ownMoves(e: BcExpr): boolean {
    if (!this.isPlaceExpr(e)) return false;
    const ty = this.tyOf(e);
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
    const bareParam = ty.kind === "name" && ty.args.length === 0 && (this.curTypeParams.has(ty.name) || isAssocProjName(ty.name));
    if (!bareParam && hasUnknown(this.model, ty, this.curTypeParams)) return true;
    // 视图（str、[]T、只含视图字段的结构体）的存储类是 trivial，不另判 isViewTy：泛型 `T` 可能被视图实例化（viewParams），
    // 但定义处的未定 `T` 按 unique 要求写 own（core/02 §1 收口裁定 K1）；带 drop 钩子的视图类型是 E0226 的错误程序，不在这里改它的判定
    return this.classify(ty) !== "trivial";
  }

  /**
   * 显式写出的 `own` 落在不会移交的对象上（TrivialCopy / 视图 / 临时值）：空操作，报 W0203，调用方改走“不带 own”的路径——
   * 值照常复制或原地构造，具名位置仍是 Alive，不记 Moved。返回 true 表示已按空操作处理。
   */
  private redundantOwn(cur: BcExpr, span: SourceSpan): boolean {
    if (this.ownMoves(cur)) return false;
    // S2.4-1 Q2 / E0208：显式写出 `own *g` 或经 `gc` 路径的 `own g.f` 属于禁止的共享拆盒/移出，
    // 须交由 ownPlace 报 E0208，不能降级成 W0203 空操作（core/02 §2.3.1 第 3 条、next/03 §9 第 5 条）
    if (cur.kind === "deref" && isStrongGcCore(this.tyOf(cur.inner))) return false;
    if (this.hasProjection(cur) && this.gcCrossesEdge(cur)) return false;
    this.err(W0203, span, `多写的 own：${this.isPlaceExpr(cur) ? "可平凡复制的值或视图" : "临时值"}按值传递，不需要 own（空操作，位置之后照常可用）`);
    return true;
  }

  /** 形参的绑定：函数形参与闭包形参共用这一处（台账 D53：闭包形参此前没有绑定，体内同名引用解析到外层绑定） */
  private paramBinding(p: BcParam, seq: number): Binding {
    const view = this.isViewTy(p.ty);
    const mutDyn = this.isMutDynTy(p.ty);
    return {
      name: p.name,
      // mut 与 own 形参都是可变位置：own 形参归被调方所有，可出借 mut 亦可重赋值；
      // `mut dyn` 形参是独占借用胖指针，可变来源写在类型里（TypeDyn.mode）
      mutable: p.mode !== null || mutDyn,
      owned: p.mode === "own",
      storage: this.classify(p.ty),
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

  private checkFn(fn: BcFn): void {
    this.inDrop = fn.isDrop;
    this.selfType = fn.owner;
    this.flow = "fall";
    this.loops = [];
    this.curFn = fn;
    this.movedOutLocalArenas = collectMovedOutLocalArenas(fn);
    this.curRet = fn.ret;
    this.curTypeParams = new Set(fn.typeParams);
    this.viewParams = new Set(
      fn.typeParams.filter((n) => {
        const bs = fn.typeParamBounds?.[n] ?? [];
        return !boundsExcludeView(bs) && !bs.some((b) => b in BUILTIN_TYPE_SET_ALIASES);
      }),
    );
    this.curImpl = { ret: new Set(), dests: new Map() };
    this.dropLog.length = 0;
    this.tmps.length = 0;
    this.seqCounter = fn.params.length;
    this.frameScopeSeqs = [0];
    // self 形参的类型来自 impl 目标模式，其中的 impl 形参由已构造的接收者绑定
    // （Vec<视图> 根本无法构造，故 self: Vec<T> 中的 T 不会是视图），不按未约束形参保守判视
    for (const p of fn.params) this.checkViewContainer(p.ty, p.span, p.isSelf ? EMPTY_PARAMS : this.viewParams);
    // 没有返回类型（单元返回）时 fn.ret 为 null：没有容器可查，不是“类型未知”（build.coreType 只在没写类型时给 null，写了推不出给 unknown）
    if (fn.ret !== null) this.checkViewContainer(fn.ret, fn.span);
    // E0226：视图类型不得定义用户 drop 钩子（core/02 §3.4 第 9 条）。
    // self 的 impl 形参由被销毁值绑定，不按未约束形参判视（与 512 行同口径）——
    // `impl<T> W<T>` 的 drop 合法（P-24 §5 全异参数），`impl<T> W<[]T>` 仍按结构含视图而拒
    const dropSelfTy = fn.params.find((p) => p.isSelf)?.ty ?? null;
    if (fn.isDrop && fn.owner !== null && dropSelfTy !== null && isView(this.model, dropSelfTy, this.concreteViewScope())) {
      this.err(E0226, fn.span, `视图类型 ${fn.owner} 不得定义 drop 钩子`);
    }
    const tp = this.curTypeParams;
    const legalRet = new Set<string>(["static"]);
    // Q4 选 A（结构修复，设计卡 FC-7）：将本模块与已装载模块的顶层 static / @tls static 统一登记为只读、非拥有绑定，
    // 让赋值、own、drop、隐式复制、整体 return、闭包捕获等全部 lookup 入口复用同一套规则，无需逐处特判
    const staticBindings: Binding[] = [];
    if (this.model.statics !== undefined && this.model.statics.size > 0) {
      for (const [key, ty] of this.model.statics) {
        staticBindings.push({
          name: key,
          mutable: false,
          owned: false,
          storage: this.classify(ty),
          state: "alive",
          mayLive: false,
          dropSrc: { ty: null, path: [], span: fn.span },
          ty,
          origin: new Set(["static"]),
          loan: new Set(),
          loanGen: 0,
          activeGens: new Set([0]),
          lockSrc: new Set(),
          isParam: false,
          isStatic: true,
          mode: null,
          seq: this.seqCounter++,
        });
      }
    }
    const bindings = [
      ...staticBindings,
      ...fn.params.map((p, i): Binding => {
        if (this.isViewTy(p.ty)) legalRet.add(`in:${p.name}`);
        if (placeCanEscape(this.model, p, tp)) legalRet.add(`place:${p.name}`);
        return this.paramBinding(p, i);
      }),
    ];
    this.legalRet = legalRet;
    this.stack = [bindings];
    this.checkStmt(fn.body);
    // checkStmt 经 this 改写 flow；TS 不跟踪方法副作用，显式取当前值
    const endFlow: Flow = this.flow as Flow;
    if (endFlow !== "return") this.dropFrame(0);
    if (fn.srcBody !== undefined) this.dropFacts.push({ body: fn.srcBody, facts: [...this.dropLog] });
    const key = fn.implKey ?? (fn.owner !== null ? `${fn.owner}.${fn.name}` : fn.name);
    this.impls.set(key, this.curImpl);
    this.stack = [];
    this.flow = "fall";
    this.inDrop = false;
    this.selfType = null;
    this.curFn = null;
    this.curRet = null;
    this.curImpl = null;
    this.legalRet = new Set();
  }

  /**
   * S5e 块出口（P-25 BE-1/BE-2）：分支值的去向，向 `checkBranch` 传参（原先用按节点记的侧信道表）。`discard`：值被丢弃（表达式
   * 语句）；`value`：值被使用（绑定、实参、作为外层分支的臂尾等，不因自己处在表达式语句位而算丢弃）；`ret`：值经 return 流出
   * （块出口命中由返回视图溯源报 E0207，core/03 §3.3）。臂尾是分支时随外层传递（`tailDest`）。
   */
  private checkStmts(stmts: readonly BcStmt[], tailDest?: BranchDest, tailExpectedTy: CoreType | null = null): void {
    for (let i = 0; i < stmts.length; i++) {
      if (this.flow !== "fall") return;
      const isLast = i === stmts.length - 1;
      this.checkStmt(stmts[i]!, isLast ? tailDest : undefined, isLast ? tailExpectedTy : null);
    }
  }

  private checkBlock(stmts: readonly BcStmt[], tailDest?: BranchDest, tailExpectedTy: CoreType | null = null): void {
    this.stack.push([]);
    this.checkStmts(stmts, tailDest, tailExpectedTy);
    if (this.flow !== "return") this.dropFrame(this.stack.length - 1);
    // S2.1b-2 O2（验收 B1）：块尾表达式的来源在块作用域弹出前算出并记忆——
    // 臂内 `val t` 绑定在本帧内可查，否则溯源只看到 {unknown}（误报）
    const last = stmts[stmts.length - 1];
    if (last !== undefined && last.kind === "expr") {
      const le = last.expr;
      this.armOrg.set(le, { org: this.originSet(le, true).org, loan: this.loanSet(le), guards: this.tailGuards(le) });
    }
    this.stack.pop();
  }

  private cloneOf(stack: Binding[][]): Binding[][] {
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
  private needsDrop(b: Binding): boolean {
    return b.owned && b.storage !== "trivial" && b.state === "alive";
  }

  /**
   * 声明逆序。已经 Moved 的跳过，避免和显式 own / drop 双重释放。
   * D133：`record` 时把可能仍持有值的绑定记成析构点（`span` 缺省取绑定位置）；闭包岛内的 `return` 不记岛外的帧
   */
  private dropFrame(i: number, span?: SourceSpan, record = true): void {
    const frame = this.stack[i];
    if (frame === undefined) return;
    for (let j = frame.length - 1; j >= 0; j--) {
      const b = frame[j];
      if (b === undefined) continue;
      if (record) this.noteBindingDrop(b, "scope", span);
      if (this.needsDrop(b)) this.markMoved(b);
      else b.mayLive = false;
    }
  }

  /** 函数出口（`return` / `raise` / `never` 调用 / `?? return`）。D133：岛内只记岛边界以上的帧，另记本岛 `tmpEnd` 之前未认领的临时值与越过的 `for own` */
  private dropAll(span: SourceSpan, tmpEnd: number = this.tmps.length): void {
    const floor = this.closureBoundary?.depth ?? 0;
    this.noteExitTemps(span, this.closureBoundary?.tmpBase ?? 0, tmpEnd);
    this.noteForOwnExits(span, 0);
    for (let i = this.stack.length - 1; i >= 0; i--) this.dropFrame(i, span, i >= floor);
  }

  /** D133：只此一处改“已移走”——`state` 与 may-alive 分量 `mayLive` 一起置（设计卡 §10.5 第 1 条） */
  private markMoved(b: Binding): void {
    b.state = "moved";
    b.mayLive = false;
  }

  /**
   * D133：这个绑定在当前点析构要不要记析构点——拥有、非平凡、某条路径上仍持有值（`mayLive`）。
   * 析构钩子里的 `self` 不记（FC-9：第 2 阶段的成员析构已由 `DropEff(T)` 的成员分量计入）
   */
  private bindingMayDrop(b: Binding): boolean {
    return b.owned && b.storage !== "trivial" && b.mayLive && !(this.inDrop && b.isParam && b.name === "self");
  }

  private noteDrop(site: DropFact["site"], what: DropFact["what"], span: SourceSpan, ty: TypeExpr | null, path: readonly DropStep[] = [], keep?: readonly (readonly BindSel[])[]): void {
    this.dropLog.push(keep !== undefined ? { site, what, span, ty, path, keep } : { site, what, span, ty, path });
  }

  private noteBindingDrop(b: Binding, what: DropFact["what"], span?: SourceSpan): void {
    if (this.bindingMayDrop(b)) this.noteDrop(1, what, span ?? b.dropSrc.span, b.dropSrc.ty, b.dropSrc.path);
  }

  /** D133：`[from, to)` 里未认领的语句级临时值在出口边 `span` 析构 */
  private noteExitTemps(span: SourceSpan, from: number, to: number): void {
    for (let i = from; i < to && i < this.tmps.length; i++) {
      const t = this.tmps[i]!;
      if (!t.claimed && t.fwd === undefined) this.noteDrop(1, "temp", span, t.ty);
    }
  }

  /** D133 设计卡 §10.7：出口越过的 `for own` 循环（`this.loops` 自 `fromLoop` 起）剩余元素在出口析构 */
  private noteForOwnExits(span: SourceSpan, fromLoop: number): void {
    for (let i = fromLoop; i < this.loops.length; i++) {
      const it = this.loops[i]!.ownIter;
      if (it !== null) this.noteDrop(1, "forOwn", span, it.ty);
    }
  }

  /**
   * D133：不改 σ 的函数出口边（`?` / `?.` 失败边）——在当前状态上把岛边界以上仍可能持有值的绑定、本岛 `tmpEnd` 之前登记未认领的临时值、
   * 越过的 `for own` 剩余元素记成析构点
   */
  private noteExitEdge(span: SourceSpan, tmpEnd: number): void {
    const floor = this.closureBoundary?.depth ?? 0;
    for (let i = this.stack.length - 1; i >= floor; i--) {
      const frame = this.stack[i]!;
      for (let j = frame.length - 1; j >= 0; j--) this.noteBindingDrop(frame[j]!, "exit", span);
    }
    this.noteExitTemps(span, this.closureBoundary?.tmpBase ?? 0, tmpEnd);
    this.noteForOwnExits(span, 0);
  }

  /**
   * D133：位置链上的 `?`（`own r?`、`r?.f`）是函数出口边；位置不经 checkExpr 的 unwrap 分支，在读位置的入口补记。
   * `T ! E` 上的 `?.` 不单设分支：D96 不变式（decl_check/synth.ts `rewriteOptChain`）在定型时已把它改写成 `FieldExpr(PropagateExpr(x))`，
   * 到这里就是 unwrap（返工 B5 / W1：原 `optional && TypeResult` 分支不可达，撤回变异无观察效果，已删）
   */
  private notePlaceFailEdges(e: BcExpr): void {
    for (let cur = e; ; ) {
      if (cur.kind === "unwrap") {
        if (cur.await !== true) this.noteExitEdge(cur.span, this.tmps.length);
        cur = cur.inner;
      } else if (cur.kind === "field") {
        cur = cur.target;
      } else if (cur.kind === "index") cur = cur.target;
      else if (cur.kind === "deref") cur = cur.inner;
      else return;
    }
  }

  /** D133 计入点 6（擦除）：擦除为 `heap dyn` / `gc dyn` 时计入擦除前的值（擦除后的类型 `DropEff` 为空）；剥 `own` 逐层查 */
  private noteErasure(e: BcExpr): void {
    for (let cur: BcExpr | null = e; cur !== null; cur = cur.kind === "own" ? cur.inner : null) {
      for (const c of cur.src?.coerce ?? []) {
        if (c.kind === "ToHeapDyn" || (c.kind === "ToDyn" && c.to.kind === "TypeRef" && c.to.ctor === "gc")) this.noteDrop(6, "construct", cur.span, c.eraseTy);
      }
    }
  }

  /**
   * D133 语句级临时值登记（设计卡 §10.6）：产出新值、类型非平凡的右值进本语句的列表；之后被移交位认领，否则语句出口析构。
   * 已作为透传别名登记过的节点（`??`）不再登记
   */
  private noteTemp(e: BcExpr): void {
    // 返工 B1：`own <位置>` 把值从绑定移出成一个右值，与调用产出的新值同等——被移交位认领，否则语句出口析构（“移出即须有去向”）。
    // `drop x` 与消费型模式宿主（带 keep）自己记析构点；`own <右值>` 由内层右值登记，不重复
    let ownSrc: BcExpr | null = null;
    if (e.kind === "own") {
      if (e.drop === true || e.keep !== undefined) return;
      for (let cur: BcExpr = e.inner; ; cur = cur.inner) {
        if (this.tmps.some((t) => t.e === cur)) return;
        if (cur.kind !== "own") { ownSrc = cur; break; }
      }
    }
    const producer = ownSrc !== null || e.kind === "call" || e.kind === "struct" || e.kind === "alloc" || e.kind === "arrlit" || e.kind === "seq" || (e.kind === "index" && this.indexOpCall(e) !== null);
    if (!producer) return;
    const ct = this.tyOf(e) ?? (ownSrc !== null ? this.tyOf(ownSrc) : null);
    if (ct === null || this.classify(ct) === "trivial") return;
    if (this.tmps.some((t) => t.e === e)) return;
    this.tmps.push({ e, ty: e.src?.ty ?? ownSrc?.src?.ty ?? null, claimed: false });
  }

  /** D133：移交位认领临时值（剥 `own`）；别名项连带认领其内层 */
  private claimTemp(e: BcExpr): void {
    // `own` 链上逐层找：`own <位置>` 登记在 `own` 节点上，`own <右值>` 登记在内层右值上
    for (let cur: BcExpr = e; ; cur = cur.inner) {
      for (let i = this.tmps.length - 1; i >= 0; i--) {
        const t = this.tmps[i]!;
        if (t.e !== cur) continue;
        t.claimed = true;
        for (const f of t.fwd ?? []) this.claimTemp(f);
        return;
      }
      if (cur.kind !== "own") return;
    }
  }

  /**
   * D133 语句级临时值结算（设计卡 §10.6）：本语句（`mark` 之后）登记的项里，经外层别名可达的（取值分支的臂尾、`?` / `??` 的内层）留给外层语句；
   * 其余未认领的右值在语句出口析构
   */
  private settleTemps(mark: number): void {
    if (this.tmps.length <= mark) return;
    const reach: BcExpr[] = [];
    for (let i = 0; i < mark; i++) for (const f of this.tmps[i]!.fwd ?? []) reach.push(f);
    for (let grew = reach.length > 0; grew; ) {
      grew = false;
      for (let i = mark; i < this.tmps.length; i++) {
        const t = this.tmps[i]!;
        if (t.fwd === undefined || !reach.includes(t.e)) continue;
        for (const f of t.fwd) if (!reach.includes(f)) { reach.push(f); grew = true; }
      }
    }
    const kept: TmpEntry[] = [];
    for (let i = mark; i < this.tmps.length; i++) {
      const t = this.tmps[i]!;
      if (reach.includes(t.e)) kept.push(t);
      else if (!t.claimed && t.fwd === undefined) this.noteDrop(1, "temp", t.e.span, t.ty);
    }
    this.tmps.length = mark;
    this.tmps.push(...kept);
  }

  /**
   * D133 计入点 4：内建容器方法的 `drops(T)` 契约（next/10，真值源 `builtin_index`）。`"T"` 记接收者的元素；
   * 元素可能 NeedsDrop 的内建容器上 `mut self` / `own self` 方法缺标记说明索引与真值源不一致，抛内部断言（设计卡 FC-7 / FC-17）
   */
  private noteBuiltinDrops(name: string, target: BcExpr, span: SourceSpan): void {
    const host = builtinContainerHost(target.src?.ty ?? null);
    if (host === null) return;
    const m = BASE_BUILTIN_INDEX.methods[host]?.find((x) => x.name === name);
    if (m === undefined) return;
    if (m.drops === null && (m.recvMode === "mut" || m.recvMode === "own")) {
      throw new Error(`内部错误：内建容器方法 ${host}.${name} 是 ${m.recvMode} self，却没有 drops 契约标记（FC-17，${span.file}:${span.startLine}）`);
    }
    if (m.drops === "T") this.noteDrop(4, "drops", span, target.src?.ty ?? null, [{ kind: "elem" }]);
  }

  /** 到达去向的类型（`coerce` 末项的 `to`，否则 `ty`）；D133 绑定的析构类型来源 */
  private reachTy(e: BcExpr): TypeExpr | null {
    const s = e.src;
    if (s !== undefined && s.ty !== undefined) return s.coerce?.at(-1)?.to ?? s.ty;
    return e.kind === "own" ? this.reachTy(e.inner) : null;
  }

  /** 无标号投最内层；有标号从内向外找匹配循环，找不到就忽略（解析器已拦）。 */
  private jumpLoop(kind: "break" | "continue", label: string | null, span: SourceSpan, tmpEnd: number = this.tmps.length): void {
    let loop: LoopExits | undefined;
    let at = this.loops.length - 1;
    if (label === null) {
      loop = this.loops[at];
    } else {
      for (let i = this.loops.length - 1; i >= 0; i--) {
        const candidate = this.loops[i];
        if (candidate !== undefined && candidate.label === label) {
          loop = candidate;
          at = i;
          break;
        }
      }
    }
    if (loop === undefined) return;
    const shot = this.cloneOf(this.stack);
    if (kind === "break") loop.breaks.push(shot);
    else loop.continues.push(shot);
    // D133：离开的循环体帧（含分支臂里的跳转，臂栈不回卷到循环体帧）、本循环体内登记未认领的临时值、越过的 for own 剩余元素在这条边析构；
    // 记过的置 mayLive = false，回卷时不再重记（快照已先取，汇合只看循环外的帧）
    for (let i = this.stack.length - 1; i >= loop.depth; i--) {
      const frame = this.stack[i]!;
      for (let j = frame.length - 1; j >= 0; j--) {
        this.noteBindingDrop(frame[j]!, "exit", span);
        frame[j]!.mayLive = false;
      }
    }
    this.noteExitTemps(span, loop.tmpBase, tmpEnd);
    this.noteForOwnExits(span, kind === "break" ? at : at + 1);
    this.flow = kind;
  }

  /** 任一路径 Moved 则目标 Moved；全部 Alive 才回到 Alive。 */
  private phiMoved(dest: Binding[][], alts: readonly Binding[][][]): void {
    if (alts.length === 0) return;
    for (let i = 0; i < dest.length; i++) {
      const frame = dest[i];
      if (frame === undefined) continue;
      for (let j = 0; j < frame.length; j++) {
        const slot = frame[j];
        if (slot === undefined) continue;
        const states = alts.map((alt) => alt[i]?.[j]?.state ?? "moved");
        if (states.some((s) => s === "moved")) slot.state = "moved";
        else if (states.every((s) => s === "alive")) slot.state = "alive";
        // D133：may-alive 按“任一路径仍持有”汇合（一边移走另一边没有的绑定，出口仍要记析构点）
        slot.mayLive = alts.some((alt) => alt[i]?.[j]?.mayLive === true);
        const movedFields = new Set<string>();
        for (const alt of alts) for (const f of alt[i]?.[j]?.movedFields ?? []) movedFields.add(f);
        if (movedFields.size > 0) slot.movedFields = movedFields;
        // 视图源与借链按 may 并集汇合（任一路径写入都计入；activeGens 取并集保声音性）
        const u = new Set<string>();
        const ul = new Set<string>();
        const ug = new Set<number>();
        let maxGen = slot.loanGen;
        for (const alt of alts) {
          const ab = alt[i]?.[j];
          if (ab === undefined) continue;
          for (const t of ab.origin) u.add(t);
          for (const lt of ab.loan) ul.add(lt);
          for (const g of ab.activeGens) ug.add(g);
          if (ab.loanGen > maxGen) maxGen = ab.loanGen;
        }
        slot.origin = u;
        slot.loan = ul;
        slot.loanGen = maxGen;
        if (ug.size > 0) slot.activeGens = ug;
        // guard 来源按 may 并集汇合（任一路径装进去的 guard 都可能还活着，结构设计卡 §2.5 第 4 条）
        const gs = alts.map((alt) => alt[i]?.[j]?.guardSrc).filter((g): g is readonly GuardSrc[] => g !== undefined);
        if (gs.length > 0) slot.guardSrc = dedupGuardSrc(gs.flat());
      }
    }
  }

  private checkBranch(e: Extract<BcExpr, { kind: "branch" }>, dest: BranchDest, expectedTy: CoreType | null = null): void {
    // 逻辑短路 `&&` / `||` 的右臂不是产值槽（`&&` 链含 `is own` 降出的被测宿主），强制按 discard 核对且不记 D133 临时透传（设计卡 FC-6）
    const isLogicBin = e.src?.kind === "BinaryExpr" && (e.src.op === "&&" || e.src.op === "||");
    const effDest: BranchDest = isLogicBin ? "discard" : (e.valueFromCond === true && dest === "discard" ? "value" : dest);
    if (e.valueFromCond === true) {
      // `catch` 成功边解包 `T ! E`（决策 Q1 选 A，设计卡 FC-3）：无论是否位于 return，具名 UniqueMove 均须显式 own
      this.evalProducedValue(e.cond, expectedTy);
      if (effDest === "ret" && this.curFn !== null) {
        emitLocalArenaEscapeIfUnmoved(this.arenaEmit, e.cond.span, "return", this.r4LocalsOf(e.cond), this.movedOutLocalArenas);
      }
    } else {
      this.checkExpr(e.cond);
    }
    if (this.flow !== "fall") return;
    // D133：取值的分支是透传别名——认领分支即认领各臂尾（catch 的成功值即 cond）；先于各臂登记，臂尾语句结算时据此留给外层
    if (effDest !== "discard") {
      const tails = e.arms.map((a) => armTailExpr(a)).filter((t): t is BcExpr => t !== null);
      this.tmps.push({ e, ty: null, claimed: false, fwd: e.valueFromCond === true ? [e.cond, ...tails] : tails });
    }
    const parent = this.stack;
    const saved = this.flow;
    const normal: Binding[][][] = [];
    let returned = false;
    const discarded = effDest === "discard";
    const toRet = effDest === "ret" || effDest === "raise";
    for (const arm of e.arms) {
      this.stack = this.cloneOf(parent);
      this.flow = "fall";
      const tail = armTailExpr(arm);
      // 非丢弃去向统一沿块/臂下传至末条臂尾表达式，由单一入口按 value / ret / raise 消费（设计卡 FC-1 / FC-2）
      const armStart = this.seqCounter;
      this.checkStmts(arm, discarded ? undefined : effDest, discarded ? null : expectedTy);
      // S2.1b-2 O2：臂尾来源在臂作用域存活时计算并记忆（臂内绑定、模式绑定）；
      // 块形态臂在 checkBlock 内已记过（作用域更深），不覆盖
      if (tail !== null && !this.armOrg.has(tail)) {
        this.armOrg.set(tail, { org: this.originSet(tail, true).org, loan: this.loanSet(tail), guards: this.tailGuards(tail) });
      }
      if (tail !== null && !discarded && this.flow === "fall") this.blockExit(tail, armStart, toRet);
      if (this.flow === "fall") normal.push(this.stack);
      else if (this.flow === "return") returned = true;
    }
    this.stack = parent;
    this.flow = saved;
    if (e.fallthrough) normal.push(parent);
    if (normal.length === 0 && returned) {
      this.flow = "return";
      return;
    }
    this.phiMoved(parent, normal);
  }

  /**
   * S5e 块出口拦截（P-25 BE-1、BE-2；core/03 §3.2 块出口局部令牌款）：臂尾值是视图、其 Origin 含本臂内声明的
   * 局部绑定令牌时，块内宿主在块出口先于块外消费者死亡。值经 return 流出时由返回视图溯源报 E0207；
   * 流入外层绑定、赋值、字段、元素或调用实参时在这里报 E0202，并把这些令牌从臂尾来源里去掉，去向不再重复报。
   */
  private blockExit(tail: BcExpr, armStart: number, toRet: boolean): void {
    this.guardFlowOut(tail, tail.span, toRet, armStart, this.armOrg.get(tail)?.guards);
    if (toRet) return;
    if (this.toDyn(tail) === null && !this.isViewTy(this.tyOf(tail))) return;
    const org = this.armOrg.get(tail)?.org;
    if (org === undefined) return;
    const dead = [...org].filter((t) => {
      const ab = parseArenaGuardBind(t);
      if (ab !== null) return ab.seq >= armStart;
      const inf = this.tokInfo(t);
      // core/03 §3.2 块出口款（台账 D39，2026-11-09 用户裁定）：Locals(B) 只计入块内拥有存储的局部绑定（val / var、
      // own 与值拷贝模式绑定）；只借宿主载荷的借用模式绑定（core/02 §4.3，`owned = false`）不拥有存储，来源归属被匹配
      // 的外层宿主，不算。模式绑定在臂这一层声明，块出口时仍在臂的栈上可查；臂内块里的绑定已弹栈，都是 val / var。
      // 宿主是位置时，借用模式绑定派生的视图令牌在 `placeRoots` 里已换成宿主的令牌（台账 D40），这里见到的只剩宿主是
      // 语句级临时值的情形（`lockSrc` 为空）：临时值在整个 match 语句结束时死亡，比臂外的消费者先死，所以这样的借用绑定
      // 仍算臂内局部——视图流出臂进外层绑定同样报 E0202（core/03 §3.4：语句级临时值不得越过本语句进入绑定）
      if (inf === null || inf.kind !== "local" || inf.seq < armStart) return false;
      const b = this.bindingAt(inf.name, inf.seq);
      return b === null || b.owned || b.lockSrc.size === 0;
    });
    if (dead.length === 0) return;
    const names = [...new Set(dead.map((t) => parseArenaGuardBind(t)?.name ?? this.tokInfo(t)!.name))];
    this.err(E0202, tail.span, `块尾视图的来源 ${names.join("、")} 是块内局部，块出口即死亡，视图不能流出块（core/03 §3.2）`);
    for (const t of dead) org.delete(t);
  }

  /** 当前栈上名为 name、声明序为 seq 的绑定；已弹栈返回 null */
  private bindingAt(name: string, seq: number): Binding | null {
    for (const frame of this.stack) for (const b of frame) if (b.name === name && b.seq === seq) return b;
    return null;
  }

  private checkLoop(e: Extract<BcExpr, { kind: "loop" }>): void {
    // S2.1：while 的 cond 每次迭代求值，属迭代级折叠域（next/07 §4 措辞“迭代入口”）；
    // for 的 iter 只求值一次，留在循环外作用域。
    const iterOnce = e.iter !== null;
    if (!iterOnce) this.frameScopeSeqs.push(this.seqCounter);
    if (e.cond !== null) {
      const mark = this.stmtHooks.length;
      this.checkExpr(e.cond);
      // while 条件里的钩子临时值在本轮条件求值后析构；for 的迭代源不在这里。
      if (!iterOnce) this.stmtHooks.length = mark;
      // D133：`for own x in own e` 的源由循环接管（逐个移交给循环变量）
      if (iterOnce && e.cond.kind === "own") this.claimTemp(e.cond);
    }
    const ownIter = iterOnce && e.cond !== null && e.cond.kind === "own" ? { ty: e.cond.inner.src?.ty ?? null } : null;
    if (this.flow !== "fall") {
      if (!iterOnce) this.frameScopeSeqs.pop();
      return;
    }
    const parent = this.stack;
    const entry = this.cloneOf(parent);
    // 回边不动点（结构设计卡 §2.5 第 5 条）：循环体跑完，回边上循环前已存在的绑定若多了 guard 来源，下一轮迭代一进来就带着它，
    // 循环体里在重新赋值之前的锁操作 / 交出都要按它判。于是回滚这一趟的全部结论、把增量并进入口再跑；没有增量的循环只跑一趟
    const aug = this.cloneOf(parent);
    const rollback = this.loopRollbackPoint();
    let bucket: LoopExits;
    let bodyFlow: Flow;
    let bodyStack: Binding[][];
    let backEdges: Binding[][][];
    for (let pass = 1; ; pass++) {
      bucket = { label: e.label, breaks: [], continues: [], depth: parent.length, tmpBase: this.tmps.length, ownIter };
      this.loops.push(bucket);
      const saved: Flow = this.flow;
      this.stack = this.cloneOf(aug);
      this.flow = "fall";
      if (iterOnce) this.frameScopeSeqs.push(this.seqCounter);
      this.checkStmts(e.body);
      this.frameScopeSeqs.pop();
      bodyFlow = this.flow;
      bodyStack = this.stack;
      this.loops.pop();
      this.stack = parent;
      this.flow = saved;
      backEdges = [...bucket.continues];
      if (bodyFlow === "fall") backEdges.push(bodyStack);
      if (!this.mergeGuardDelta(aug, backEdges) || pass > LOOP_GUARD_PASS_CAP) break;
      if (pass === LOOP_GUARD_PASS_CAP) {
        // FC-9：到上限仍有增量——把出现过的全部围栏来源并进所有可携带 guard 的循环前绑定，再跑最后一趟（宁可多报不少报），并记能力缺口
        skip("guard-loop-cap", "capability", `${e.span.file}:${e.span.startLine}`);
        this.saturateFenceSrc(aug, backEdges);
      }
      rollback();
    }
    this.noteBackEdges(parent, entry, backEdges, e.span);
    // S2.1b-2 O1：出环汇合 = 父栈 ∪ 体尾 ∪ 各 break / continue 边——
    // 循环体内对外层绑定的视图源吸收（克隆栈上）必须写回父栈，否则 `return o` 漏查
    const alts: Binding[][][] = [parent, ...bucket.breaks, ...bucket.continues];
    if (bodyFlow === "fall") alts.push(bodyStack);
    this.phiMoved(parent, alts);
  }

  /**
   * 循环不动点的回滚点（结构设计卡 §2.5 第 5 条）：记下循环体会改写的检查器状态，返回恢复函数。栈本身由 checkLoop 每趟从入口克隆，不在这里。
   * 不需要回滚的成员字段及理由见设计卡同条（`curImpl` 只增并集；`inDrop` 等函数级；`erasing` / `callReserve` 进出成对），
   * `tests/sema/run_tests.ts` 的 FC-10 用例按这两张清单核对 Checker 的可变成员字段
   */
  private loopRollbackPoint(): () => void {
    const nDiag = this.diagnostics.length;
    const nUnknown = this.unknownSites;
    const skips = skipMark();
    const arm = new Map(this.armOrg);
    const seq = this.seqCounter;
    const nHooks = this.stmtHooks.length;
    const nHookMarks = this.stmtHookMarks.length;
    const frames = [...this.frameScopeSeqs];
    const reported = this.closureBoundary !== null ? [...this.closureBoundary.reported] : null;
    const contract = this.contractAccum !== null ? [...this.contractAccum] : null;
    // D133：析构点事实与语句级临时值只增（结算把本语句的项换成保留项，长度不低于进循环时）；按长度回滚
    const nDrops = this.dropLog.length;
    const nTmps = this.tmps.length;
    return () => {
      this.dropLog.length = nDrops;
      this.tmps.length = nTmps;
      this.diagnostics.length = nDiag;
      this.unknownSites = nUnknown;
      skipRollback(skips);
      this.armOrg = new Map(arm);
      this.seqCounter = seq;
      this.stmtHooks.length = nHooks;
      this.stmtHookMarks.length = nHookMarks;
      this.frameScopeSeqs = [...frames];
      if (reported !== null && this.closureBoundary !== null) {
        this.closureBoundary.reported.clear();
        for (const r of reported) this.closureBoundary.reported.add(r);
      }
      if (contract !== null && this.contractAccum !== null) {
        this.contractAccum.clear();
        for (const c of contract) this.contractAccum.add(c);
      }
    };
  }

  /** 回边上循环前已存在的绑定新增的 guard 来源并进循环入口栈 `aug`（新数组）；有新增返回 true */
  private mergeGuardDelta(aug: Binding[][], edges: readonly Binding[][][]): boolean {
    let grew = false;
    for (let i = 0; i < aug.length; i++) {
      const frame = aug[i];
      if (frame === undefined) continue;
      for (let j = 0; j < frame.length; j++) {
        const slot = frame[j];
        if (slot === undefined) continue;
        for (const edge of edges) {
          const now = edge[i]?.[j];
          if (now === undefined || now.name !== slot.name || now.seq !== slot.seq || now.guardSrc === undefined) continue;
          const have = new Set((slot.guardSrc ?? []).map(guardSrcKey));
          if (now.guardSrc.some((g) => !have.has(guardSrcKey(g)))) {
            slot.guardSrc = unionGuardSrc(slot.guardSrc, now.guardSrc);
            grew = true;
          }
        }
      }
    }
    return grew;
  }

  /** FC-9：回边上出现过的全部 `fence` 来源并进入口栈里每个可携带 guard 的绑定 */
  private saturateFenceSrc(aug: Binding[][], edges: readonly Binding[][][]): void {
    const all: GuardSrc[] = [];
    for (const st of [aug, ...edges]) for (const fr of st) for (const b of fr) for (const g of b.guardSrc ?? []) if (g.kind === "fence") all.push(g);
    for (const fr of aug) for (const b of fr) if (this.mayCarryGuard(b.ty)) b.guardSrc = unionGuardSrc(b.guardSrc, all);
  }

  private noteBackEdges(
    parent: Binding[][],
    entry: Binding[][],
    edges: readonly Binding[][][],
    span: SourceSpan,
  ): void {
    const reported = new Set<string>();
    for (const edge of edges) {
      for (let i = 0; i < entry.length; i++) {
        const frame = entry[i];
        if (frame === undefined) continue;
        for (let j = 0; j < frame.length; j++) {
          const was = frame[j];
          const now = edge[i]?.[j];
          if (was === undefined || now === undefined) continue;
          if (was.state !== "alive" || now.state !== "moved") continue;
          if ((!was.owned || was.storage === "trivial") && !isExclusiveViewCore(was.ty)) continue;
          if (!reported.has(was.name)) {
            reported.add(was.name);
            this.err(E0201, span, `循环回边上看见 ${was.name} 已移交。下一次迭代还会用到它`);
          }
          const live = parent[i]?.[j];
          if (live !== undefined) live.state = "moved";
        }
      }
    }
  }

  /** 闭包体：独立执行帧，栈、控制流和 break 都不外溢到定义处（闭包体在调用时才执行）。
   *  extraBinds：闭包环境盒绑定（own / copy 捕获）压栈顶，体内解析到捕获值而非外层已移交位。
   *  压新的 LocalFrame 水位（闭包的 new stack 分配死于闭包返回）。
   *  `mask` / `uncheck` / `rcheck` 块不走这里：它们是词法块，在当前栈上按块检查（台账 D111） */
  private checkClosureBody(body: readonly BcStmt[], extraBinds: Binding[]): void {
    const savedStack = this.stack;
    const savedFlow = this.flow;
    const savedLoops = this.loops;
    this.stack = this.cloneOf(savedStack);
    if (extraBinds.length > 0) this.stack.push(extraBinds);
    this.flow = "fall";
    this.loops = [];
    this.frameScopeSeqs.push(this.seqCounter);
    this.checkStmts(body);
    // D133：闭包体正常走完（没有 return），岛边界以上的帧（形参、体内局部；环境盒绑定不可能仍持有：own 捕获已在构造点计入）在体末析构
    if (this.flow === "fall") for (let i = this.stack.length - 1; i >= savedStack.length; i--) this.dropFrame(i);
    this.frameScopeSeqs.pop();
    this.stack = savedStack;
    this.flow = savedFlow;
    this.loops = savedLoops;
  }

  private checkStmt(st: BcStmt, tailDest?: BranchDest, tailExpectedTy: CoreType | null = null): void {
    this.stmtHookMarks.push(this.stmtHooks.length);
    const tmpMark = this.tmps.length;
    this.checkStmtBody(st, tailDest, tailExpectedTy);
    this.settleTemps(tmpMark);
    const mark = this.stmtHookMarks.pop();
    if (mark !== undefined) this.stmtHooks.length = mark;
  }

  private checkStmtBody(st: BcStmt, tailDest?: BranchDest, tailExpectedTy: CoreType | null = null): void {
    switch (st.kind) {
      case "block":
        this.checkBlock(st.stmts, tailDest, tailExpectedTy);
        break;
      case "fence":
        // `rcheck` 围栏是词法块（next/00 §2.2 第 5 条）：在当前栈上压一层普通块帧，块内对外层绑定的移交、drop、
        // break / continue、return 都对外层生效（台账 D111）。入口记下水位与清单根的声明序，供围栏 guard 的来源定位所属围栏
        {
          const rootSeqs = new Map<string, number>();
          for (const n of st.names) { const r = this.lookup(n); if (r !== null) rootSeqs.set(n, r.seq); }
          this.fences.push({ startSeq: this.seqCounter, rootSeqs });
          try { this.checkBlock(st.body, tailDest, tailExpectedTy); } finally { this.fences.pop(); }
        }
        break;
      case "bind":
        this.checkBind(st);
        break;
      case "assign":
        this.checkAssign(st);
        break;
      case "return":
        this.checkReturn(st.value, st.span);
        if (st.value !== null) this.claimTemp(st.value);
        this.dropAll(st.span);
        this.flow = "return";
        break;
      case "raise":
        // C3.2：错误载荷是比一切栈源长寿的去向，视图不得进入（core/03 §3.1）
        if (st.value !== null && this.isViewTy(this.tyOf(st.value))) {
          this.err(E0203, st.span, "视图不得进入错误载荷：错误去向比一切栈源长寿");
        }
        // 与 return 同构：投递值按返回规则消费，随后全量析构并发散。
        this.checkReturn(st.value, st.span, true, true);
        if (st.value !== null) this.claimTemp(st.value);
        this.dropAll(st.span);
        this.flow = "return";
        break;
      case "break":
        this.jumpLoop("break", st.label, st.span);
        break;
      case "continue":
        this.jumpLoop("continue", st.label, st.span);
        break;
      case "expr":
        if (tailDest === "value") this.evalProducedValue(st.expr, tailExpectedTy);
        else if (tailDest === "ret" || tailDest === "raise") this.checkReturnArmTail(st.expr, tailDest === "raise");
        else if (st.produced === true) this.checkExpr(st.expr, "value", tailExpectedTy);
        else this.checkExpr(st.expr, "discard");
        // 返回 `never` 的调用是原子终止语句（next/00 §2.2 第 1 条）：含非丢弃壳臂尾在内的全部去向均生效，
        // 避免产值/返回壳臂尾的发散调用丢失不可达判定
        if (this.flow === "fall" && this.isNeverCall(st.expr)) {
          this.dropAll(st.span);
          this.flow = "return";
        }
        break;
      default: {
        // FC-8（结构设计卡 §5）：新增的 BcStmt 变体必须在这里显式处理，不能静默跳过
        const _exhaustive: never = st;
        return _exhaustive;
      }
    }
  }

  /**
   * 表达式的类型：decl_check 写在 Core 节点上的 `ty`，经 `toCoreType` 派生（S5 设计 §5.3）。本检查器不推类型；
   * 没有 `ty`（非值语法位置、build 合成的节点）即为 null。
   */
  private tyOf(e: BcExpr): CoreType | null {
    const t = e.src?.ty;
    return t !== undefined ? toCoreType(t) : null;
  }

  /** 借用绑定的类型：选择路径从宿主类型下钻（host 已在条件处求过值，不重复检查） */
  private borrowTy(st: Extract<BcStmt, { kind: "bind" }>): CoreType | null {
    if (st.ty !== null) return st.ty;
    if (st.host === null || st.sel === null) return null;
    const hostTy = this.tyOf(st.host);
    if (hostTy === null) return null;
    return selType(this.model, hostTy, st.sel);
  }

  private checkBind(st: Extract<BcStmt, { kind: "bind" }>): void {
    const frame = this.stack[this.stack.length - 1];
    if (st.borrow === "borrow" || st.borrow === "consume") {
      // 借用绑定产生点（core/02 §4.3）：host 已在 cond / 前置 own 语句处求值，
      // init 是 opaque 占位；borrow 建非拥有绑定，consume 建拥有绑定。
      const ty = this.borrowTy(st);
      if (ty === null && st.ty === null) { this.unknownSites++; skip("borrow-bind", "capability", `${st.name}@${st.span.startLine}`); }
      // 视图载荷的借用绑定经宿主溯源：形参宿主记 In，局部视图宿主并入其 Origin；
      // P-38：元组字面量解构取对应分量溯源，并同步提取 Loan 轨（不再使用 !ro / !ef）
      const subHost =
        st.host !== null &&
        st.host.kind === "struct" &&
        st.sel !== null &&
        st.sel.length === 1 &&
        st.sel[0]?.kind === "tupleIndex" &&
        st.host.fields[st.sel[0].index] !== undefined
          ? st.host.fields[st.sel[0].index]!
          : st.host;
      const origin = new Set<string>();
      const loan = new Set<string>();
      if (this.isViewTy(ty) && subHost !== null) {
        this.originOf(subHost, origin, true);
        for (const lt of this.loanSet(subHost)) loan.add(lt);
      }
      // 宿主锁（core/02 §4.1–§4.4）：借用绑定存活期宿主锁定。
      // for 元素（含 for (a, b) in v 的 [elem, tupleIndex]）/ 窄化（sel whole）锁全宿主；模式载荷仅 UniqueMove 锁（§4.1 表）；
      // consume 绑定消费宿主（Moved），不加锁。
      const firstSel = st.sel !== null && st.sel.length > 0 ? st.sel[0]?.kind : null;
      const seg0 = st.sel !== null && st.sel.length === 1 ? st.sel[0]?.kind : null;
      const storage = this.classify(ty);
      if (st.borrow === "borrow" && firstSel === "elem" && st.host !== null) {
        for (const lt of this.loanSet(st.host)) loan.add(lt);
        if (st.host.kind === "call" && st.host.callee.kind === "field") {
          for (const lt of this.loanSet(st.host.callee.target)) loan.add(lt);
        }
      }
      // P-38 规则 3 #16：从存活宿主窄化/解构出独占视图绑定（如 `if opt is some(m)` / `val (l, r) = t`）要求宿主 Alive（跳过同次解构的兄弟绑定）
      if (st.borrow === "borrow" && isExclusiveViewCore(ty) && subHost !== null && this.rootPath(subHost) !== null) {
        this.checkFrozen(subHost, st.span, "独占视图解构", st.host ?? undefined);
      }
      // P-29 / Q1=B（core/02 §4.3）：同一解构模式中已有 own 绑定将宿主整体置 Moved，非 own 的 UniqueMove 兄弟分量统一报 E0201
      if (st.borrow === "borrow" && st.hostConsumed === true && storage === "unique") {
        this.err(
          E0201,
          st.span,
          `同一解构模式中已有 \`own\` 绑定将宿主整体置为已移交，非 \`own\` 的 \`UniqueMove\` 兄弟分量 \`${st.name}\` 不能再作借用绑定（请同时写 \`own ${st.name}\` 或用 \`_\` 丢弃）`,
        );
      }
      const needLock =
        st.borrow === "borrow" &&
        (firstSel === "elem" || seg0 === "whole" || storage === "unique");
      // 拥有关系同样按 §4.1 表分流：只有 UniqueMove 载荷是借用绑定（三禁忌）；
      // TrivialCopy 为按位复制、SharedValue 为 retain 出的独立值，可 own；
      // 类型未知（含 vnext 构造器）按 Q4 不报，同按独立值处理。
      if (ty === null) skip("borrow-classify", "capability", `${st.name}@${st.span.startLine}`);
      // 模式 / for 绑定的 guard 来源取自宿主（结构设计卡 §2.5 第 2 条）；标量分量不挂来源
      if (st.host === null) {
        // FC-4：这类绑定只由 bindStmt（borrow_cfg/build.ts）产出，总带宿主
        throw new Error(`内部错误：模式绑定 ${st.name} 没有宿主（${st.span.file}:${st.span.startLine}）`);
      }
      const hostSrcs = this.mayCarryGuard(ty) ? this.guardSources(st.host) : [];
      // S2.3-1a：平凡 arena 对象内联数组 `for x in b.get_mut()?.ids` 禁借用迭代（E0325，next/04 §4.2）
      if (st.borrow === "borrow" && firstSel === "elem" && this.isFromArenaTrivialObj(st.host)) {
        emitArenaTrivialBorrowForbidden(this.arenaEmit, st.span, "的内联数组做 `for` 借用迭代");
      }
      const borrowArenaLocks = this.arenaDomainLocksOfExpr(st.host);
      // S2.4-1（G-43 方案 A、core/02 §2.3.1 第 4 条、next/03 §8.4）：经 gc 路径的借用绑定保留 fromGc 标记
      const bindFromGc = st.borrow === "borrow" && (storage === "unique" || seg0 === "whole") && this.gcCrossesEdge(st.host);
      const seq = this.seqCounter++;
      stampArenaGuardOrigin(origin, st.name, seq);
      // D361（core/02 §4.2 第 3 条、§4.7、core/03 §3.4，设计卡 FC-7）：val 解构与 guard is 绑定存活超当前语句，禁止从 Temp_stmt 借用或派生视图
      if (st.borrow === "borrow" && st.outlivesStmt === true) {
        if (storage === "unique" && this.placeRootsOrTemp(st.host).some((t) => t === "temp")) {
          this.err(
            E0207,
            st.span,
            `借用绑定 ${st.name} 来自语句级临时对象，分号处即销毁；改用 own ${st.name} 移交所有权（如 val (own ${st.name}, ...) = ...），或先将宿主绑定到局部变量（val tmp = ...）再解构`,
          );
        } else if (this.isViewTy(ty) && origin.has("temp")) {
          this.err(
            E0207,
            st.span,
            `绑定 ${st.name} 的视图来自语句级临时对象，分号处即销毁；先将宿主绑定到局部变量（val tmp = ...）再解构`,
          );
        }
      }
      const lockSrc = needLock ? this.hostLockTokens(st.host) : new Set<string>();
      frame.push({
        name: st.name,
        mutable: st.borrow === "consume",
        owned: st.borrow === "consume" || storage !== "unique",
        storage,
        state: "alive",
        mayLive: true,
        dropSrc: st.dropSrc !== undefined
          ? { ty: st.dropSrc.ty, path: st.dropSrc.sel, span: st.span }
          : { ty: this.reachTy(st.host), path: st.sel ?? [], span: st.span },
        ty,
        origin,
        loan,
        loanGen: 0,
        activeGens: new Set([0]),
        lockSrc,
        destructHost: st.host,
        isParam: false,
        mode: null,
        seq,
        ...(st.deferredOwn === true ? { deferredOwn: true } : {}),
        ...(bindFromGc ? { fromGc: true } : {}),
        ...(hostSrcs.length > 0 || containsGuard(this.model, ty) ? { guardSrc: dedupGuardSrc(hostSrcs) } : {}),
        ...(borrowArenaLocks.length > 0 ? { arenaDomainLocks: borrowArenaLocks } : {}),
      });
      return;
    }
    const peeled = this.peelOwn(st.init);
    const ty = st.ty ?? this.tyOf(st.consuming || peeled.owned ? peeled.expr : st.init);
    // 初值的 guard 来源在消费初值之前取（`own g` 把 g 标成已移交，但它的来源还要传给新绑定，结构设计卡 §2.5 第 1 条）
    const initSrcs = this.guardSources(st.init);
    const initArenaDom = this.arenaDomainOfExpr(peeled.expr);
    // P-35 Q12 + S2.3-2 R3 方案 (a)：统一经 `core/arena_access.ts` `classifyArenaGetRole` 判定绑定角色；
    // 失败关闭：若 `st.srcStmt` 或 `peeled.expr.src` 缺失但命中 arena `get()`，保留旧挂锁判定并经 `skip()` 记账；
    // 台账 D261（core/02 §2.3.1 第 4 条、37 号设计卡条款十二）：`var r = p.get()?` 经 `classifyArenaGetRole` 判为复制位 `copy_slot`，不持域读锁。
    let allowSingleObjGetLock = false;
    if (st.srcStmt !== undefined && peeled.expr.src !== undefined) {
      const parent: ArenaGetParent =
        st.srcStmt.kind === "ValStmt"
          ? { kind: "ValStmt", stmt: st.srcStmt }
          : { kind: "VarStmt", stmt: st.srcStmt };
      const cls = classifyArenaGetRole(parent, st.srcStmt.value, this.resolveCoreExprTy, expandSurfaceTypeAlias);
      if (cls !== null) {
        allowSingleObjGetLock =
          cls.role === "local_bind_read" ||
          cls.role === "local_bind_mut" ||
          cls.role === "view_borrow";
      } else {
        // 如 `val r = p.get()?` 经多层 unwrap/deref 等复合路径，交由 arenaDomainLockOfExpr 按既定路径下钻
        allowSingleObjGetLock = true;
      }
    } else {
      if (this.arenaBorrowCall(peeled.expr) !== null) {
        skip("arena-bind-no-src", "capability", `${st.name}@${st.span.file}:${st.span.startLine}`);
      }
      allowSingleObjGetLock = true;
    }
    const initArenaLocks = this.arenaDomainLocksOfExpr(peeled.expr, allowSingleObjGetLock);
    const initAb = this.arenaBorrowCall(peeled.expr);
    const initArenaMutObj = initAb !== null && initAb.method === "get_mut" && initAb.recvTy.name === ARENA_MUT;
    if (ty !== null && ty.kind === "unknown") {
      // 声明注解解析为 unknown（gc / shared / raw 等未放开存储域）按未知类型口径免归类，
      // 只查初始化式内部（Q4 未知不报；登记 unknownSites）
      this.unknownSites++;
      const owner = exactGatedOwnerOfTypeExpr(st.srcStmt?.typeAnn) ?? "S2.4–S4.1";
      skip("bind-ann", "gated", `${st.name}@${st.span.startLine} [${owner}：存储域构造器注解，随对应切片放开补类型]`);
      this.checkExpr(st.init);
    } else {
      this.consumeInit(st.init, st.consuming, ty);
    }
    if (ty === null && st.ty === null) { this.unknownSites++; skip("bind-type", "capability", `${st.name}@${st.span.startLine}`); }
    const origin = new Set<string>();
    const loan = new Set<string>();
    const seq = this.seqCounter++;
    const holdsExclLoan = this.exprHoldsExclusiveLoan(st.init);
    if (this.isViewTy(ty)) {
      const { org, via } = this.originSet(st.init, false);
      for (const t of org) origin.add(t);
      for (const lt of this.loanSet(st.init)) loan.add(lt);
      stampArenaGuardOrigin(origin, st.name, seq);
      // 语句级临时值不得越过本语句进入绑定（core/03 §3.4）
      if (origin.has("temp")) {
        const note = via.has("temp") ? "；此处使用签名契约" : "";
        this.err(E0207, st.span, `绑定 ${st.name} 的视图来自语句级临时对象，分号处即销毁；先把宿主绑定到局部再取视图${note}`);
      }
      this.checkViewContainer(ty, st.span);
    }
    frame.push({
      name: st.name,
      mutable: st.mutable || this.isMutDynTy(ty),
      owned: true,
      storage: this.classify(ty),
      state: "alive",
      mayLive: true,
      dropSrc: { ty: st.dropSrc?.ty ?? st.srcStmt?.typeAnn ?? this.reachTy(st.init), path: st.dropSrc?.sel ?? [], span: st.span },
      ty,
      origin,
      loan,
      loanGen: 0,
      activeGens: new Set([0]),
      lockSrc: new Set(),
      ...(holdsExclLoan ? { holdsExclusiveLoan: true } : {}),
      isParam: false,
      mode: null,
      seq,
      ...(initSrcs.length > 0 || containsGuard(this.model, ty) ? { guardSrc: dedupGuardSrc(initSrcs) } : {}),
      ...(initArenaDom !== null ? { arenaDomainSrc: initArenaDom } : {}),
      ...(initArenaLocks.length > 0 ? { arenaDomainLocks: initArenaLocks } : {}),
      ...(initArenaMutObj ? { arenaMutObj: true } : {}),
    });
  }

  private isRangeIndex(e: Extract<BcExpr, { kind: "index" }>): boolean {
    const idx0 = e.index.kind === "seq" && e.index.exprs.length === 1 ? e.index.exprs[0]! : e.index;
    return idx0.kind === "struct" && (idx0.typeName === "Range" || idx0.typeName === "RangeInclusive");
  }

  private indexOpCall(e: Extract<BcExpr, { kind: "index" }>): Extract<BcExpr, { kind: "call" }> | null {
    const t = this.tyOf(e.target);
    if (t === null) return null;
    const base = autoDeref(t);
    const opHit = selectOperator(this.model, base, "[]", 2);
    if (opHit === null) return null;
    const mName = opHit.ms.member;
    return {
      kind: "call",
      callee: { kind: "field", target: e.target, name: mName, optional: false, span: e.span },
      args: [{ mode: null, expr: e.index, span: e.index.span }],
      span: e.span,
    };
  }

  private checkAssign(st: Extract<BcStmt, { kind: "assign" }>): void {
    const b = this.lookup(st.base);
    // 位置调用前缀（core/02 §3.5，`h.get_mut()?.f = v`）：写入落在 guard 临时根覆盖的位置上，不写接收者所在的绑定；
    // 接收者是 `get_mut()` 的默认只读接收者形式（next/05 §2.3：只读宿主不传递到句柄对象），所以不要求绑定可变。
    // 右值照常求值并按赋值消费（`own x` / 移交），调用之后路径上的下标求值；后置路径经唯一入口校验视图字段（FC-6）
    if (st.placeCall !== undefined) {
      const saved = this.callReserve;
      this.callReserve = { entries: [], parent: saved };
      this.checkReceiver(st.placeCall.recv, null);
      for (const ix of st.indexes) this.checkExpr(ix);
      this.consumeInit(st.value, false, null);
      this.callReserve = saved;
      // D133 计入点 3：guard 覆盖位置里的旧值被覆写析构（类型 = 接收者穿过句柄壳 + 调用之后的路径）
      // 写入值的类型平凡时旧值也平凡（同一位置类型），不记；接收者无类型注记（形参 / 局部标识符）时取其绑定的析构来源，再不行退到右值类型
      if ((st.op === undefined || st.op === "=") && this.classify(this.tyOf(st.value)) !== "trivial") {
        const after: DropStep[] = st.placeCall.afterPath.map((s): DropStep => (s.kind === "field" ? { kind: "variantField", variant: "", field: s.name } : { kind: "elem" }));
        const recv = st.placeCall.recv;
        const recvTy = this.reachTy(recv);
        const rb = recvTy === null && recv.kind === "ident" ? this.lookup(recv.name) : null;
        if (recvTy !== null) this.noteDrop(3, "overwrite", st.span, recvTy, [{ kind: "deref" }, ...after]);
        else if (rb != null && rb.dropSrc.ty !== null) this.noteDrop(3, "overwrite", st.span, rb.dropSrc.ty, [...rb.dropSrc.path, { kind: "deref" }, ...after]);
        else this.noteDrop(3, "overwrite", st.span, this.reachTy(st.value), []);
      }
      this.noteFenceStore(st, b);
      // P-35 R4：经句柄 `h.get_mut()?.f = p` 存入当前函数局部必死 BumpArena 产物 → E0322（W0204 已退役）
      const pcRecvTy = this.tyOf(st.placeCall.recv);
      const pcPeeled = pcRecvTy !== null ? peelNullable(pcRecvTy) : null;
      if (
        pcPeeled !== null &&
        pcPeeled.kind === "name" &&
        (pcPeeled.name === HANDLE_OWN || pcPeeled.name === HANDLE_WEAK)
      ) {
        emitLocalArenaEscapeIfUnmoved(this.arenaEmit, st.span, "store", this.r4LocalsOf(st.value), this.movedOutLocalArenas);
      }
      this.checkPlaceWritable({ kind: "placeCall", placeCall: st.placeCall }, st.span);
      return;
    }
    // c[i] = v 且容器实现了 @operator("[]=")：按 (mut self, idx, val) 方法调用检查
    if ((st.op === undefined || st.op === "=") && st.indexed && b !== null && st.indexes.length > 0) {
      const containerTy = st.fields.length > 0 ? this.placeType(b, st.fields) : b.ty;
      const cBase = containerTy !== null ? autoDeref(containerTy) : null;
      const sig = cBase !== null ? selectOperator(this.model, cBase, "[]=", 3)?.ms.sig : undefined;
      if (sig !== undefined && sig.params.length === 3) {
        let lvExpr: BcExpr =
          st.base === "self" ? { kind: "self", span: st.span } : { kind: "ident", name: st.base, span: st.span };
        for (const f of st.fields) lvExpr = { kind: "field", target: lvExpr, name: f, optional: false, span: st.span };
        for (const ix of st.indexes.slice(0, -1)) this.checkExpr(ix);
        const idxExpr = st.indexes[st.indexes.length - 1]!;
        const saved = this.callReserve;
        this.callReserve = { entries: [], parent: saved };
        this.checkReceiver(lvExpr, "mut");
        this.checkArg({ mode: null, expr: idxExpr, span: idxExpr.span }, sig.params[1]!);
        this.checkArg({ mode: null, expr: st.value, span: st.value.span }, sig.params[2]!);
        this.callReserve = saved;
        this.noteFenceStore(st, b);
        this.noteAssignGuard(b, st);
        return;
      }
    }
    for (const ix of st.indexes) this.checkExpr(ix);
    const before = b?.state;
    const n0 = this.diagnostics.length;
    const destTy0 =
      b === null ? null
      : st.fields.length > 0 ? this.placeType(b, st.fields)
      : st.indexed ? (b.ty !== null ? elemType(b.ty) : null)
      : b.ty;
    // P-28：写穿 `*`——目标位置是壳里的内层 T（`*p = v`；`*p.next = v` 是字段 `next` 这个盒里的内层）
    const destTy = st.deref === true && destTy0 !== null ? autoDeref(destTy0) : destTy0;
    if (st.op !== undefined && st.op !== "=") {
      if (b !== null && b.state === "moved") {
        this.err(E0201, st.span, `绑定 ${st.base} 已移交，不能参与复合赋值 ${st.op}`);
        return;
      }
      const dBase = destTy !== null ? autoDeref(destTy) : null;
      const sig =
        dBase !== null ? selectOperator(this.model, dBase, st.op.slice(0, -1), 2)?.ms.sig : undefined;
      if (sig !== undefined && sig.params.length === 2) {
        let lvExpr: BcExpr =
          st.base === "self" ? { kind: "self", span: st.span } : { kind: "ident", name: st.base, span: st.span };
        for (const f of st.fields) lvExpr = { kind: "field", target: lvExpr, name: f, optional: false, span: st.span };
        const saved = this.callReserve;
        this.callReserve = { entries: [], parent: saved };
        this.reserveAdd(lvExpr, "read");
        this.checkArg({ mode: null, expr: st.value, span: st.value.span }, sig.params[1]!);
        this.callReserve = saved;
      } else {
        this.consumeInit(st.value, false, destTy);
      }
    } else {
      this.consumeInit(st.value, false, destTy);
    }
    // P-38 规则 3 #4 / #5：独占视图整绑定重赋（常规重赋与借链后代回写转移）
    const isWholeReassign =
      st.fields.length === 0 && !st.indexed && st.deref !== true && (st.op === undefined || st.op === "=");
    const isExclReassign = b !== null && isWholeReassign && isExclusiveViewCore(b.ty);
    const rhsLoan = isExclReassign || (b !== null && this.isViewTy(destTy)) ? this.loanSet(st.value) : new Set<string>();
    const isDescendantWriteBack =
      isExclReassign && b !== null && [...rhsLoan].some((lt) => this.bindingMatchesLoan(b, lt));
    this.noteFenceStore(st, b);
    if (b !== null && !isDescendantWriteBack && this.rejectSameRootValue(b, st.value, st.span)) return;
    if (b === null) return;
    // E0219：drop 钩子里禁整体覆写 self（字段级写放开，core/02 §3.4 第 5 条）
    if (this.inDrop && st.base === "self" && st.fields.length === 0 && !st.indexed && st.deref !== true) {
      this.err(E0219, st.span, "drop 钩子里不能整体覆写 self");
      return;
    }
    // 位置可写性唯一入口（core/02 §3.5、next/05 §4.1、P-38）：统一查根绑定可变性、只读 guard 与只读切片 `[]T`
    if (!this.checkPlaceWritable({ kind: "assign", stmt: st }, st.span)) return;
    // C3.3 + P-38 规则 3 #4/#5：独占视图整绑定重赋（`cur = new_m` 或后代回写 `cur = t`）豁免目标自身冻结（借链代际随后递增）；
    // 但若目标绑定本身持有 arena 守卫且仍有派生视图存活（D304 / E0202-N106），覆写将提前释放 KR，须报 E0202
    const hasArenaGuardDerived =
      isExclReassign &&
      this.stack.some((frame) =>
        frame.some(
          (cand) =>
            cand !== b &&
            cand.state === "alive" &&
            [...cand.origin].some((t) => {
              const ab = parseArenaGuardBind(t);
              return ab !== null && ab.name === b.name && ab.seq === b.seq;
            }),
        ),
      );
    if ((!isExclReassign || hasArenaGuardDerived) && this.frozenPlace(st.base, st.fields, st.span, "赋值", st.indexed)) return;
    // 主柄位置锁（next/05 §3.5 第 3 条）：覆写被 guard 锁着的路径或它的持有前缀
    {
      const lockedBy = this.guardLockHit(b, st.fields, false, st.indexed);
      if (lockedBy !== null) {
        this.err(E0202, st.span, `位置 ${st.base}${st.fields.length > 0 ? "." + st.fields.join(".") : ""} 被存活的 guard ${lockedBy} 锁定（主柄位置锁 / rcheck 围栏锁），guard 存活期间禁覆写（next/05 §3.5、§4.2）`);
        return;
      }
    }
    // S2.3-1a：同一函数内派生借用存活期间重绑定 / 覆写 `BumpArena` 或其任意持有前缀（如 `h.a = …`、`h = …`）→ E0202（next/04 §4.2）
    {
      const arenaLock = this.arenaDomainLockHit(b, st.fields);
      if (arenaLock !== null) {
        this.err(E0202, st.span, `位置 ${st.base}${st.fields.length > 0 ? "." + st.fields.join(".") : ""} 仍有存活的 arena 派生借用 ${arenaLock}，派生借用存活期间禁重绑定或覆写所属 BumpArena（next/04 §4.2）`);
        return;
      }
    }
    // P-35 R4：局部必死 BumpArena 产物存入比当前函数长寿的位置（mut 形参 / 堆对象字段） → E0322（W0204 已退役）
    if (destTy?.kind !== "unknown") {
      const destIsHeap = st.deref === true || (b.ty !== null && peelNullable(b.ty).kind === "star");
      if (b.isParam || destIsHeap) {
        emitLocalArenaEscapeIfUnmoved(this.arenaEmit, st.span, "store", this.r4LocalsOf(st.value), this.movedOutLocalArenas);
      }
    }
    // guard 槽与主柄的声明次序（next/05 §3.5 第 4 条）/ 存入更长寿的位置（§5.2）：值里的 guard 取自比目标槽声明得更晚的主柄，
    // 或来源是别的 guard 绑定、目标槽比它声明得更早，目标比 guard 长寿
    if (containsGuard(this.model, this.tyOf(st.value))) {
      const srcs = this.guardSources(st.value);
      const outlived = srcs.find((src) => src.kind === "owner" && src.seq > b.seq);
      if (outlived !== undefined) {
        this.err(E0202, st.span, `位置 ${st.base} 声明在主柄 ${outlived.name} 之前，比主柄长寿，不能把取自该主柄的 guard 存进它（next/05 §3.5 第 4 条）`);
        return;
      }
      if (!srcs.some((src) => src.kind === "fence")) {
        const valueBinding = (() => {
          let cur: BcExpr = st.value;
          while (cur.kind === "own") cur = cur.inner;
          return cur.kind === "ident" ? this.lookup(cur.name) : null;
        })();
        const longer = valueBinding !== null ? b.seq < valueBinding.seq : b.isParam;
        if (longer) this.warnGuard(st.span, `guard 被存入比它更长寿的位置 ${st.base}：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")`);
      }
    }
    if (st.fields.length === 0 && !st.indexed && st.deref !== true) {
      // 覆写三步：右值已经求过。仍 Alive 的旧值在此静默析构，然后标回 Alive。
      // 右值用 own 消费了左值时，状态已是 Moved，不再析构旧值，直接标回 Alive。
      // 进入前已 Moved、右值又撞上它并新报了错的，不复活。
      if (before === "moved" && b.state === "moved" && this.diagnostics.length > n0) return;
      // D133 计入点 3：旧值可能仍持有（含一边移走的 MaybeMoved、mut 形参里调用方的值）就在覆写处析构
      if ((st.op === undefined || st.op === "=") && b.mayLive && (b.owned || b.mode === "mut") && b.storage !== "trivial") {
        this.noteDrop(3, "overwrite", st.span, b.dropSrc.ty, b.dropSrc.path);
      }
      b.state = "alive";
      b.mayLive = true;
      // P-35 R4：局部 var 绑定重赋值同步传播 R4 局部来源与 Arena 域锁
      const newDom = this.arenaDomainOfExpr(this.peelOwn(st.value).expr);
      if (newDom !== null) b.arenaDomainSrc = newDom;
      else delete b.arenaDomainSrc;
      const newLocks = this.arenaDomainLocksOfExpr(this.peelOwn(st.value).expr, false);
      if (newLocks.length > 0) b.arenaDomainLocks = newLocks;
      else delete b.arenaDomainLocks;
      // P-38 规则 3 #5：借链后代回写转移（`cur = t`），将具名后代绑定 `t` 置为 Moved，并剥离旧 `loan:cur@seq#old`
      if (isDescendantWriteBack) {
        let rhsCore: BcExpr = st.value;
        while (rhsCore.kind === "unwrap" || rhsCore.kind === "own") rhsCore = rhsCore.inner;
        if (rhsCore.kind === "ident" || rhsCore.kind === "self") {
          const tb = this.lookup(rhsCore.kind === "self" ? "self" : rhsCore.name);
          if (tb !== null && tb !== b) {
            this.markMoved(tb);
          }
        }
      }
      if (isExclReassign) {
        const oldSelfLoans = new Set(this.bindingLoanSelf(b));
        b.loanGen++;
        b.activeGens = new Set([b.loanGen]);
        const nextLoan = new Set<string>();
        for (const lt of rhsLoan) {
          if (!oldSelfLoans.has(lt)) nextLoan.add(lt);
        }
        b.loan = nextLoan;
      } else if (this.isViewTy(b.ty)) {
        b.loan = new Set(rhsLoan);
        if (this.exprHoldsExclusiveLoan(st.value)) b.holdsExclusiveLoan = true;
        else delete b.holdsExclusiveLoan;
      }
      this.absorbAssign(b, st, isExclReassign && !b.isParam);
      this.noteAssignGuard(b, st);
      return;
    }
    if (b.state === "moved") {
      this.err(E0201, st.span, `绑定 ${st.base} 已移交，不能再写它的字段`);
      return;
    }
    // D133 计入点 3：字段 / 元素 / 写穿壳的旧值在覆写处析构（基绑定类型 + 写入路径；基绑定是否拥有不影响，写穿的是壳里或调用方的值）
    if ((st.op === undefined || st.op === "=") && destTy !== null && this.classify(destTy) !== "trivial") {
      const steps: DropStep[] = st.path.map((s): DropStep => (s.kind === "field" ? { kind: "variantField", variant: "", field: s.name } : { kind: "elem" }));
      this.noteDrop(3, "overwrite", st.span, b.dropSrc.ty, [...b.dropSrc.path, ...steps, ...(st.deref === true ? [{ kind: "deref" as const }] : [])]);
    }
    const fieldLocks = this.arenaDomainLocksOfExpr(this.peelOwn(st.value).expr, false);
    if (fieldLocks.length > 0) {
      b.arenaDomainLocks = [...(b.arenaDomainLocks ?? []), ...fieldLocks];
    }
    this.absorbAssign(b, st);
    this.noteAssignGuard(b, st);
  }

  /**
   * 赋值对目标绑定 guard 来源的更新（结构设计卡 §2.5 第 3 条）：整变量覆写旧值已析构，强更新；字段 / 下标写其余槽位的 guard 可能还活着，
   * 弱更新（并集）。来源数组都是新的
   */
  /** 围栏 guard 经 return 带出：报 E0227，返回是否报了（结构设计卡 §2.6 第 1 行；函数与闭包体的 return 同判） */
  private noteFenceReturn(value: BcExpr, span: SourceSpan): boolean {
    if (!this.guardSources(value).some((s) => s.kind === "fence")) return false;
    this.err(E0227, span, "`rcheck` 围栏内取出的 guard 不能经 `return` 带出围栏（普通对象的计数槽是函数内的编译期槽位，离开围栏后调用方的析构、`own`、`mut` 看不到它；`@safe` 不豁免。需要跨函数持有时改用 `handle T`，next/05 §5.2）");
    return true;
  }

  /** 围栏 guard 存入围栏外的位置：报 E0227（结构设计卡 §2.6 第 2 行；赋值目标查不到或经位置调用前缀时一律算围栏外，FC-5） */
  private noteFenceStore(st: Extract<BcStmt, { kind: "assign" }>, b: Binding | null): void {
    const src = this.guardSources(st.value).find((g) => g.kind === "fence");
    if (src === undefined || this.fenceLocalOwner(st, b, src)) return;
    this.err(E0227, st.span, `\`rcheck\` 围栏内取出的 guard 不能存入围栏外的位置 \`${st.base}\`（离开围栏后它的计数槽已无人负责；\`@safe\` 不豁免，next/05 §5.2）`);
  }

  /**
   * 写入是否留在来源所属围栏之内（结构设计卡 §2.6 第 2 行，五条全成立才算）：① 不经位置调用前缀、目标绑定在栈上；② 不是形参；
   * ③ 整体覆写不看类型；字段 / 下标写要求目标拥有存储，且从根到最后一段之前的每个前缀类型已知、不是引用（每段先判再下钻，推不出算围栏外，FC-12）；
   * ④ 目标在该围栏入口之后声明；⑤ 闭包体里只认闭包体内新建的绑定
   */
  private fenceLocalOwner(st: Extract<BcStmt, { kind: "assign" }>, b: Binding | null, src: GuardSrc): boolean {
    if (st.placeCall !== undefined || b === null) return false;
    if (b.isParam) return false;
    if (st.fields.length > 0 || st.indexed || st.deref === true) {
      if (!b.owned) return false;
      let ty: CoreType | null = b.ty;
      for (let k = 0; k < st.path.length - 1; k++) {
        if (!this.ownedPrefix(ty)) return false;
        const seg = st.path[k]!;
        ty = seg.kind === "field" ? this.fieldType(ty!, seg.name) : elemType(ty!);
      }
      if (!this.ownedPrefix(ty)) return false;
    }
    if (b.seq < (src.fenceSeq ?? Number.MAX_SAFE_INTEGER)) return false;
    const entry = this.closureBoundary?.entrySeq;
    if (entry !== undefined && b.seq < entry) return false;
    return true;
  }

  /** 写入路径上的前缀：类型已知（不含未知类型与泛型形参——它们可能被实例化成引用）且本身不是引用（borrow / borrow(mut) / handle / handle(own)）；否则 FC-12 */
  private ownedPrefix(ty: CoreType | null): boolean {
    if (ty === null || hasUnknown(this.model, ty, this.curTypeParams)) return false;
    return !(ty.kind === "name" && isRefSentinel(ty.name));
  }

  /** 调用签名推不出时，显式写出的 own 实参（含管道降出的 own）照样判围栏 / 句柄 guard 交出（FC-6） */
  private noteUnknownSigOwnArgs(args: readonly BcArg[]): void {
    for (const a of args) if (a.mode === "own" || a.expr.kind === "own") this.noteGuardOwnArg(a.expr, a.span);
  }

  private noteAssignGuard(b: Binding, st: Extract<BcStmt, { kind: "assign" }>): void {
    const rhs = this.guardSources(st.value);
    if (st.fields.length === 0 && !st.indexed && st.deref !== true && (st.op === undefined || st.op === "=")) {
      b.guardSrc = rhs.length > 0 || containsGuard(this.model, b.ty) ? dedupGuardSrc(rhs) : undefined;
    } else if (rhs.length > 0) {
      b.guardSrc = unionGuardSrc(b.guardSrc, rhs);
    }
  }

  /**
   * 变异点：清空函数体（return false）则形参声明序不查。
   * 写入形参的视图，Origin 指向后声明的形参，且不是从视图转手，报 E0203。
   */
  private paramOutlivesSource(dest: Binding, token: string, value: BcExpr | null): boolean {
    if (!dest.isParam) return false;
    const inf = this.tokInfo(token);
    if (inf === null || (inf.kind !== "place" && inf.kind !== "in" && inf.kind !== "local")) return false;
    const src = this.lookupTokenBinding(inf);
    if (src === null || !src.isParam || src.seq <= dest.seq) return false;
    if (this.originIsViewHandoff(token, src)) return false;
    // 整值 own、以及只读纯视图字段，都不让视图依赖后声明形参的槽。mk(v) 这种借用仍报。
    if (value !== null && !this.borrowsParamStorage(value, src.name)) return false;
    return true;
  }

  /** 表达式是否借用 name 的存储。整值 own 和纯视图字段转手不算。 */
  private borrowsParamStorage(e: BcExpr, name: string, moved = false): boolean {
    if (e.kind === "own") return this.borrowsParamStorage(e.inner, name, true);
    if (e.kind === "unwrap" || e.kind === "deref") return this.borrowsParamStorage(e.inner, name, moved);
    switch (e.kind) {
      case "ident":
      case "self": {
        const n = e.kind === "self" ? "self" : e.name;
        if (n !== name) return false;
        return !moved;
      }
      case "field": {
        let host: BcExpr = e.target;
        while (host.kind === "own" || host.kind === "unwrap" || host.kind === "deref") host = host.inner;
        if (host.kind === "ident" || host.kind === "self") {
          const n = host.kind === "self" ? "self" : host.name;
          if (n === name) {
            const ht = this.tyOf(host);
            const ft = ht !== null ? this.fieldType(ht, e.name) : null;
            if (ft !== null && this.pureViewTy(ft)) return false;
            return true;
          }
        }
        return this.borrowsParamStorage(e.target, name, false);
      }
      case "struct":
      case "alloc":
        return e.fields.some((f) => this.borrowsParamStorage(f, name, false));
      case "seq":
        return e.exprs.some((x) => this.borrowsParamStorage(x, name, false));
      case "arrlit":
        return e.items.some((x) => this.borrowsParamStorage(x, name, false))
          || (e.fill !== null && this.borrowsParamStorage(e.fill, name, false));
      case "call": {
        if (e.callee.kind === "field" && this.borrowsParamStorage(e.callee.target, name, false)) return true;
        if (e.callee.kind !== "field" && e.callee.kind !== "opaque" && this.borrowsParamStorage(e.callee, name, false)) return true;
        return e.args.some((a) => this.borrowsParamStorage(a.expr, name, false));
      }
      case "branch":
        return this.borrowsParamStorage(e.cond, name, false)
          || e.arms.some((arm) => arm.some((st) =>
            st.kind === "expr" ? this.borrowsParamStorage(st.expr, name, false)
            : st.kind === "return" && st.value !== null ? this.borrowsParamStorage(st.value, name, false)
            : st.kind === "assign" ? this.borrowsParamStorage(st.value, name, false)
            : false));
      default:
        return true;
    }
  }

  /** C3.2 + P-38：写入视图去向时按两档合法性吸收右值 Origin 与 Loan（core/03 §3.3a K1-I0 / §3.7） */
  private absorbAssign(b: Binding, st: Extract<BcStmt, { kind: "assign" }>, replaceOrigin = false): void {
    const destTy =
      st.fields.length > 0 ? this.placeType(b, st.fields)
      : st.indexed ? (b.ty !== null ? elemType(b.ty) : null)
      : b.ty;
    if (!this.isViewTy(destTy)) return;
    const { org, via } = this.originSet(st.value, false);
    const valLoan = this.loanSet(st.value);
    this.absorbDest(b, org, st.span, via, st.value, replaceOrigin, valLoan);
  }

  /**
   * 去向合法性：mut / 独占视图形参去向只收 Static / In / env（§3.3a 两档）；
   * 局部去向拒 Temp（§3.4）与比目标短命的 local 令牌（声明序比较）。
   * via 为契约路径产出的令牌——命中时在诊断末尾注明“此处使用签名契约”（K1 §5.4）。
   */
  private absorbDest(
    b: Binding,
    org: ReadonlySet<string>,
    span: SourceSpan,
    via?: ReadonlySet<string>,
    value: BcExpr | null = null,
    replaceOrigin = false,
    valLoan?: ReadonlySet<string>,
  ): void {
    const isParamDest = b.isParam && (b.mode === "mut" || isExclusiveViewCore(b.ty));
    if (isParamDest && this.curImpl !== null) {
      this.recordReborrowDest(b.name, org, valLoan);
    }
    if (org.size === 0) {
      if (replaceOrigin) b.origin.clear();
      return;
    }
    const contractNote = (bad: readonly string[]): string =>
      via !== undefined && bad.some((t) => via.has(t)) ? "；此处使用签名契约" : "";
    const unknownNote = (bad: readonly string[]): string =>
      bad.includes("unknown")
        ? "；unknown = 检查器证不出该表达式的来源（未建模形态或解析失败的名字），按默认拒绝处理——改用具名绑定或规范已覆盖的写法"
        : "";
    if (isParamDest) {
      // core/03 §3.3a：Legal(d) = {Static} ∪ {In(p)} ∪ {In(env)}。外部不透明令牌 `ext` 不在其中，写进 mut 去向报 E0203（台账 D30）
      const bad = [...org].filter((t) => {
        const r = this.tokRootForm(t);
        return r !== "static" && r !== "env" && !r.startsWith("in:");
      });
      if (bad.length > 0) {
        if (bad.some(isArenaTokOrigin)) {
          emitArenaViewEscape(this.arenaEmit, span, "mut_dest");
        } else {
          this.err(E0203, span, `写入 mut 去向 ${b.name} 的视图含非法令牌 ${bad.map((t) => this.tokRootForm(t)).join("、")}；mut 去向只收 In / Static${contractNote(bad)}${unknownNote(bad)}`);
        }
      }
      if (this.curImpl !== null) {
        for (const t of org) this.recordFlowImplEdge(b.name, t);
      }
    } else {
      if (org.has("temp")) {
        this.err(E0207, span, `写入 ${b.name} 的视图来自语句级临时对象，分号处即销毁${contractNote(["temp"])}`);
      }
      for (const t of org) {
        if (this.paramOutlivesSource(b, t, value)) {
          this.err(E0203, span, `视图来源 ${b.name} 先于其源绑定死亡：目标比来源更长寿${contractNote([t])}`);
          continue;
        }
        const ab = parseArenaGuardBind(t);
        if (ab !== null) {
          if (ab.seq > b.seq) {
            this.err(E0203, span, `视图来源 ${b.name} 先于其源绑定死亡：目标比来源更长寿${contractNote([t])}`);
          }
          continue;
        }
        const inf = this.tokInfo(t);
        if (inf === null || inf.kind !== "local") continue;
        if (inf.seq > b.seq) {
          this.err(E0203, span, `视图来源 ${b.name} 先于其源绑定死亡：目标比来源更长寿${contractNote([t])}`);
        }
      }
    }
    const stamped = new Set<string>(org);
    if (!b.isParam) stampArenaGuardOrigin(stamped, b.name, b.seq);
    if (replaceOrigin) {
      b.origin = stamped;
    } else {
      for (const t of stamped) b.origin.add(t);
    }
  }

  /**
   * 绑定初始化或赋值右值：own 移交；擦除为栈 dyn / mut dyn 的值按借用求值（叶子上的 `ToDyn`，或去向已是 `dyn` 的按值转发），
   * 纯路径按复制规则，其余只检查内部调用。
   */
  private consumeInit(expr: BcExpr, consuming: boolean, destTy: CoreType | null = null): void {
    this.noteErasure(expr);
    this.consumeInitBody(expr, consuming, destTy);
    // D133：绑定初值、赋值右值、字面量字段 / 元素 / 载荷都是移交位，认领临时值
    this.claimTemp(expr);
  }

  /** P28-R3（含 D363 壳臂尾，设计卡 FC-9）：存储位（含控制流壳臂尾）不得存入 `*p`（p: heap fn）借出的栈闭包视图（E0205） */
  private checkStoredHeapFnDeref(expr: BcExpr): void {
    let x = expr;
    while (x.kind === "own") x = x.inner;
    if (x.kind === "deref") {
      const ot = this.tyOf(x.inner);
      if (ot !== null && ot.kind === "star" && ot.inner.kind === "closure") {
        this.err(E0205, x.span, "`*p`（p: heap fn）借出的是栈闭包视图，不得绑定存储或赋给更长寿的位置（只能直接作实参，如 call_it(*p)）");
      }
      return;
    }
    if (x.kind === "branch") {
      if (x.valueFromCond === true) this.checkStoredHeapFnDeref(x.cond);
      for (const arm of x.arms) {
        const t = armTailExpr(arm);
        if (t !== null) this.checkStoredHeapFnDeref(t);
      }
      return;
    }
    if (x.kind === "seq" && x.op === "??") {
      for (const item of x.exprs) this.checkStoredHeapFnDeref(item);
      return;
    }
    if (x.kind === "coalesce") {
      this.checkStoredHeapFnDeref(x.left);
    }
  }

  private consumeInitBody(expr: BcExpr, consuming: boolean, destTy: CoreType | null): void {
    this.checkStoredHeapFnDeref(expr);
    let peeled = this.peelOwn(expr);
    // D114：`val y = own x` / `val own y = x` 里多写的 own 是空操作（W0203），按复制处理
    if ((consuming || peeled.owned) && this.redundantOwn(peeled.expr, expr.span)) {
      expr = peeled.expr;
      peeled = { owned: false, expr };
      consuming = false;
    }
    if (consuming || peeled.owned) this.ownPlace(peeled.expr);
    else if (this.toDyn(expr) !== null || (destTy !== null && this.isDynTy(peelNullable(destTy)))) {
      // P-38 规则 3 #14：已有 `mut dyn` 转发（无 ToDyn，DO-2）要求源绑定 Alive（堵死 D369 Q01/Q01c/Q01d）
      if (this.toDyn(expr) === null && isExclusiveViewCore(destTy ?? this.tyOf(expr)) && this.rootPath(expr) !== null) {
        this.checkFrozen(expr, expr.span, "独占视图重借");
      }
      this.checkExpr(expr);
    }
    // 用户下标算符与区间切片都不是普通元素位置复制，转 checkExpr 处理调用实参 / 区间切片视图检查
    else if (expr.kind === "index" && (this.indexOpCall(expr) !== null || this.isRangeIndex(expr))) this.checkExpr(expr);
    else if (this.rootPath(expr) !== null) {
      // P-38 规则 3 #1 / #5：独占视图重借或后代回写（`val m2: mut []T = m`、`cur = t`）要求源绑定 Alive（含 C-B1）
      if (isExclusiveViewCore(destTy ?? this.tyOf(expr))) {
        this.checkFrozen(expr, expr.span, "独占视图重借");
      }
      this.copyPlace(expr);
    }
    else if (this.hasSingleSliceIndexInChain(expr)) this.copyTempSliceIndex(expr);
    else this.checkExpr(expr, "value", destTy);
  }

  /** 设计卡 FC-6（D335 验收确认 #1）：内联切片单元素下标 `outer.as_slice()[0]` 按值读取非 Copy 元素时与 `r[0]` / `outer[0]` 一致报 E0211 */
  private copyTempSliceIndex(e: BcExpr): void {
    this.checkExpr(e);
    const ty = this.tyOf(e);
    if (ty === null || this.heapUnbox(e)) return;
    if (this.classify(ty) === "unique") {
      this.err(E0211, e.span, "不能从切片下标隐式复制 UniqueMove 元素（请先借用使用或显式 clone）");
    }
  }

  /** 是否为返回 `never` 的原子终止调用（next/00 §2.2 第 1 条） */
  private isNeverCall(e: BcExpr): boolean {
    if (e.kind !== "call") return false;
    const ty = e.src?.ty;
    return ty !== undefined && ty.kind === "TypeName" && ty.path.length === 1 && ty.path[0] === "never";
  }

  /**
   * 产值消费位统一求值入口（台账 D342，设计卡 FC-1 / FC-3 / FC-4 / FC-5 / FC-7 / FC-8）：
   * 覆盖非返回控制流壳臂尾、`catch` 成功边、`??` 两侧与 `coalesce` 左侧。
   * 对 `own` 走 `checkExpr` 保留 `noteTemp` 供外层 `fwd` 认领（借用位语句末析构、移交位认领）；
   * 对未写 `own` 的具名位置走 `copyPlace`（UniqueMove 报 E0211 / `gc` 报 E0208；TrivialCopy / SharedValue / 视图 / `dyn` 放行）。
   */
  private evalProducedValue(expr: BcExpr, expectedTy: CoreType | null = null): void {
    if (expr.kind === "branch") {
      this.checkExpr(expr, "value", expectedTy);
      return;
    }
    let peeled = this.peelOwn(expr);
    if (peeled.owned && this.redundantOwn(peeled.expr, expr.span)) {
      expr = peeled.expr;
      peeled = { owned: false, expr };
    }
    if (peeled.owned) {
      this.checkExpr(expr, "value", expectedTy);
      return;
    }
    if (this.toDyn(expr) !== null) {
      this.checkExpr(expr, "value", expectedTy);
      return;
    }
    if (expr.kind === "index" && (this.indexOpCall(expr) !== null || this.isRangeIndex(expr))) {
      this.checkExpr(expr, "value", expectedTy);
      return;
    }
    if (this.rootPath(expr) !== null) {
      const effTy = expectedTy !== null ? peelNullable(expectedTy) : this.tyOf(expr);
      if (isExclusiveViewCore(effTy)) {
        this.checkFrozen(expr, expr.span, "独占视图重借");
      }
      this.copyPlace(expr);
      this.noteStmtHook(expr);
      this.noteErasure(expr);
      return;
    }
    if (this.hasSingleSliceIndexInChain(expr)) {
      this.copyTempSliceIndex(expr);
      this.noteStmtHook(expr);
      this.noteErasure(expr);
      return;
    }
    this.checkExpr(expr, "value", expectedTy);
  }

  /** `return` / `raise` 壳臂尾统一入口（台账 D342，设计卡 FC-2 / FC-9）：复用 `checkReturnConsume`，避免与外层叠报 */
  private checkReturnArmTail(value: BcExpr, isRaise: boolean): void {
    if (value.kind === "branch") {
      this.checkExpr(value, isRaise ? "raise" : "ret", isRaise ? null : this.curRet);
      return;
    }
    this.noteErasure(value);
    if (!isRaise && this.curFn !== null) {
      emitLocalArenaEscapeIfUnmoved(this.arenaEmit, value.span, "return", this.r4LocalsOf(value), this.movedOutLocalArenas);
    }
    if (!isRaise && value.src?.coerce?.some((c) => c.kind === "RcheckGuard") === true) {
      this.checkExpr(value);
      return;
    }
    this.checkReturnConsume(value, value.span, isRaise);
  }

  private checkReturn(value: BcExpr | null, span: SourceSpan, skipView = false, isRaise = false): void {
    if (value === null) return;
    this.noteErasure(value);
    // P35-R4：局部必死 BumpArena 产物经 return 离开当前函数 → E0322（分支壳由各臂尾与 catch 成功边各查一次，防叠报，设计卡 FC-9）
    if (value.kind !== "branch" && !isRaise && this.curFn !== null) {
      emitLocalArenaEscapeIfUnmoved(this.arenaEmit, span, "return", this.r4LocalsOf(value), this.movedOutLocalArenas);
    }
    if (value.kind !== "branch") this.guardFlowOut(value, span, true, 0);
    // S2.1b-2 O2：branch 值先求值（去向 ret / raise）——臂内绑定的来源在臂作用域内算好再溯源；求值只此一次
    if (value.kind === "branch") {
      this.checkExpr(value, isRaise ? "raise" : "ret", isRaise ? null : this.curRet);
      if (!isRaise) this.noteFenceReturn(value, span);
      if (!skipView) this.checkRetView(value, span);
      return;
    }
    // 围栏 guard 经 return 带出（next/05 §5.2，结构设计卡 §2.6 第 1 行）报 E0227；返回值的其余检查照常（如栈闭包离开本次调用的 E0205）。
    // 只有围栏取值叶子 `return v[i]` 不再按拥有值移交判：那是取 guard，不是把元素移出容器，不叠 E0211
    // `raise` 不是流出点：错误载荷只能是平凡值，装 guard 的错误类型在声明处已报 E0217（core/04，设计卡 §6.1）
    if (!isRaise && this.noteFenceReturn(value, span) && value.src?.coerce?.some((c) => c.kind === "RcheckGuard") === true) {
      this.checkExpr(value);
      return;
    }
    if (!skipView) this.checkRetView(value, span);
    this.checkReturnConsume(value, span, skipView);
  }

  /** 顶层 `return`/`raise` 与返回壳臂尾共用的所有权消费判定唯一入口（core/02 §3.1 第 4 条，设计卡 FC-2） */
  private checkReturnConsume(value: BcExpr, span: SourceSpan, skipView: boolean): void {
    const peeled = this.peelOwn(value);
    if (peeled.owned) {
      if (!this.redundantOwn(peeled.expr, value.span)) {
        this.ownPlace(peeled.expr);
        return;
      }
      value = peeled.expr; // D114：多写的 own 是空操作（W0203），按不带 own 的 return 处理
    }
    // S1.3 B1：视图返回（含 `T → dyn` 隐式擦除）是借用/视图转发，不是拥有值移交；
    // 无约束泛型 `T?` / `T ! E` 亦使 `isViewTy(rt)` 为真，对直接解包整绑定（非 `await`、非 `ToDyn` 擦除）
    // 复用下方整绑定返回判定（拥有 unique/shared 移交、非拥有报 E0211、保留 D133 失败边）
    const rt = this.curRet;
    if (!skipView && this.isViewTy(rt)) {
      if (
        value.kind === "unwrap" &&
        value.await !== true &&
        this.toDyn(value) === null &&
        (value.inner.kind === "ident" || value.inner.kind === "self")
      ) {
        const upath = this.rootPath(value);
        if (upath !== null && isWhole(upath)) {
          this.returnWholeBinding(value, upath, span);
          return;
        }
      }
      this.checkExpr(value, "value", rt);
      return;
    }
    // 用户下标算符与区间切片：返回的是调用/视图结果，不是容器。先走 checkExpr，避免 rootPath 把 `p[own v]` 或 `d.xs[0..1]` 当成容器位置。
    if (value.kind === "index" && (this.indexOpCall(value) !== null || this.isRangeIndex(value))) {
      this.checkExpr(value, "value", rt);
      return;
    }
    // D97：`return p`（`p: heap T`，返回类型 `T`）是隐式脱壳，叶子上已报 E0216；不再按“返回借用的拥有值”追加 E0211
    if (this.heapUnbox(value)) {
      this.checkExpr(value, "value", rt);
      return;
    }
    const path = this.rootPath(value);
    // `return *p` 是按值读取解引用结果（TrivialCopy 按位复制、SharedValue retain、UniqueMove 需 own / 经 gc 报 E0208），
    // 不应按整绑定 `p` 走“移交/返回借用绑定”分支
    if (path !== null && isWhole(path) && value.kind !== "deref") {
      this.returnWholeBinding(value, path, span);
      return;
    }
    // S1.6 B1：return 字段 / 下标位置 / 显式解引用按 copyPlace 判（TrivialCopy/SharedValue 合法复制，UniqueMove 走 E0211/E0208）
    if (path !== null && (this.hasProjection(value) || value.kind === "deref")) {
      this.copyPlace(value);
      return;
    }
    if (path === null && this.hasSingleSliceIndexInChain(value)) {
      this.copyTempSliceIndex(value);
      return;
    }
    this.checkExpr(value);
  }

  /** `return o` / `return o?` 共用整绑定返回消费逻辑：拥有 unique/shared 移交、非拥有报 E0211，并保留 D133 失败边 */
  private returnWholeBinding(value: BcExpr, path: Place, span: SourceSpan): void {
    const b = this.lookup(path.name);
    if (b === null) return;
    if (b.state === "moved") {
      this.err(E0201, span, `绑定 ${path.name} 已移交，不能返回`);
      return;
    }
    if (b.storage === "unique" || b.storage === "shared") {
      if (!b.owned) {
        this.err(E0211, span, `不能把借用的 ${this.bindLabel(path.name, b.isStatic)} 当作拥有值返回`);
        return;
      }
      this.markMoved(b);
    }
    this.notePlaceFailEdges(value);
  }

  /**
   * C3.2 返回视图溯源（core/03 §3.3）：Origin(e) ⊆ Legal(ret)，
   * Legal(ret) = {Static} ∪ {In(p)} ∪ {Place(p) | p 落点为调用方位置}。
   * 返回类型为闭包时按栈闭包逃逸报 E0205；零捕获字面量在构造点豁免（F5）。
   */
  private checkRetView(value: BcExpr, span: SourceSpan): void {
    const rt = this.curRet;
    if (!this.isViewTy(rt)) return;
    // 栈闭包逃逸（core/03 §1.1 两分 (b) / §3.5）：fn 类型值不得离开本次调用，
    // 唯一豁免是构造点的零捕获字面量（F5）——包括直接返回 fn 形参（E0205-N2）
    if (rt !== null && rt.kind === "closure") {
      if (value.kind === "closure" && value.captures.length === 0) return;
      this.err(E0205, span, "fn 类型值不得离开本次调用（可能含借用捕获的栈闭包）");
      return;
    }
    const { org, via } = this.originSet(value, false);
    const bad = [...org].filter((t) => !this.legalRet.has(this.tokRootForm(t)));
    if (bad.length > 0) {
      if (bad.some(isArenaTokOrigin)) {
        emitArenaViewEscape(this.arenaEmit, span, "return");
      } else {
        const note = bad.some((t) => via.has(t)) ? "；此处使用签名契约" : "";
        const unk = bad.some((t) => t === "unknown")
          ? "；unknown = 检查器证不出该表达式的来源（未建模形态或解析失败的名字），按默认拒绝处理——改用具名绑定或规范已覆盖的写法"
          : "";
        this.err(E0207, span, `返回视图的来源 ${bad.map((t) => this.tokRootForm(t)).join("、")} 不在 Legal(ret) 中（局部 / own 形参 / 临时值不得作源）${note}${unk}`);
      }
    }
    if (this.curImpl !== null) {
      for (const t of org) this.recordFlowImplEdge("ret", t);
      this.recordReborrowRet(org, this.loanSet(value));
    }
  }

  /** P-38：记录返回值的视图形参重借边（涵盖所有视图形参 `[]T`/`str`/`dyn`/`mut []T`/`mut dyn`） */
  private recordReborrowRet(org: ReadonlySet<string>, loan: ReadonlySet<string>): void {
    if (this.curImpl === null) return;
    const add = (pname: string): void => {
      if (this.curImpl!.reborrowRet === undefined) this.curImpl!.reborrowRet = new Set();
      this.curImpl!.reborrowRet.add(pname);
    };
    for (const t of org) {
      const inf = this.tokInfo(t);
      if (inf !== null && inf.kind === "in") add(inf.name);
    }
    for (const lt of loan) {
      const li = this.parseLoanTok(lt);
      if (li === null) continue;
      const lb = this.bindingAt(li.name, li.seq);
      if (lb !== null && lb.isParam) add(lb.name);
    }
  }

  /** P-38：记录 mut / 独占视图形参去向的重借边 */
  private recordReborrowDest(dest: string, org: ReadonlySet<string>, loan?: ReadonlySet<string>): void {
    if (this.curImpl === null) return;
    const add = (pname: string): void => {
      if (this.curImpl!.reborrowDests === undefined) this.curImpl!.reborrowDests = new Map();
      const s = this.curImpl!.reborrowDests.get(dest) ?? new Set<string>();
      s.add(pname);
      this.curImpl!.reborrowDests.set(dest, s);
    };
    for (const t of org) {
      const inf = this.tokInfo(t);
      if (inf !== null && inf.kind === "in") add(inf.name);
    }
    if (loan !== undefined) {
      for (const lt of loan) {
        const li = this.parseLoanTok(lt);
        if (li === null) continue;
        const lb = this.bindingAt(li.name, li.seq);
        if (lb !== null && lb.isParam) add(lb.name);
      }
    }
  }

  /** 统一写入 FlowImpl.ret / dests（唯一写入处；P-38 已彻底移除 !ro / !ef 边集） */
  private recordFlowImplEdge(dest: "ret" | string, rawTok: string): void {
    if (this.curImpl === null) return;
    const r = this.tokRootForm(rawTok);
    if (dest === "ret") {
      if (r !== "static" && r !== "env" && !r.startsWith("in:") && !r.startsWith("place:")) return;
      this.curImpl.ret.add(r);
      return;
    }
    if (r !== "static" && r !== "env" && !r.startsWith("in:")) return;
    const d = this.curImpl.dests.get(dest) ?? new Set<string>();
    d.add(r);
    this.curImpl.dests.set(dest, d);
  }

  // -------------------------------------------------------------------------
  // C3.2 来源令牌演算（core/03 §2 路径规则 / §3.6–§3.7 摘要应用）
  // -------------------------------------------------------------------------

  /**
   * S5e（S5 设计 §5.1）：来源计算的唯一入口。`org` 为来源令牌；`via` 为本次求值内经 FlowContract 回退路径产出的令牌——
   * 诊断用它注明“此处使用签名契约”（K1 §5.4）。
   * `unknownIfEmpty`：值本身的来源在类型算不出、或算得出是视图但来源为空时记 {unknown}（P-22“证不出”，
   * 去向一律拒，S2.1b-2 O5）；写入去向的来源不补 unknown，空集即“没有来源”。
   */
  private originSet(e: BcExpr, unknownIfEmpty: boolean): { org: Set<string>; via: Set<string> } {
    const out = new Set<string>();
    const saved = this.contractAccum;
    this.contractAccum = new Set<string>();
    this.originOf(e, out);
    if (unknownIfEmpty && out.size === 0) {
      const ty = this.tyOf(e);
      if (ty === null || this.isViewTy(ty)) out.add("unknown");
    }
    const via = this.contractAccum;
    this.contractAccum = saved;
    if (saved !== null) for (const t of via) saved.add(t);
    return { org: out, via };
  }



  /**
   * P-38 借链轨（Loan）求值唯一入口：追踪从具名独占视图绑定（`mut []T` / `mut dyn` 及含它们的元组/可空）派生的一切重借链。
   * Loan 仅用于规则 0 锁判定与同语句祖先冲突判定，绝不参与 `E0203`/`E0207` 逃逸判定。
   */
  private loanSet(e: BcExpr): Set<string> {
    const out = new Set<string>();
    this.loanOf(e, out);
    return out;
  }

  private loanOf(e: BcExpr, out: Set<string>): void {
    switch (e.kind) {
      case "ident":
      case "self": {
        const b = this.lookup(e.kind === "self" ? "self" : e.name);
        if (b === null) return;
        if (isExclusiveViewCore(b.ty)) {
          for (const st of this.bindingLoanSelf(b)) out.add(st);
          for (const lt of b.loan) out.add(lt);
        } else if (this.isViewTy(b.ty)) {
          for (const lt of b.loan) out.add(lt);
        }
        return;
      }
      case "own":
      case "unwrap":
      case "deref":
        this.loanOf(e.inner, out);
        return;
      case "coalesce":
        this.loanOf(e.left, out);
        return;
      case "field":
        this.loanOf(e.target, out);
        return;
      case "index": {
        const opCall = this.indexOpCall(e);
        if (opCall !== null) {
          for (const lt of this.callApply(opCall).resultLoan) out.add(lt);
          return;
        }
        this.loanOf(e.target, out);
        return;
      }
      case "call": {
        const hit = builtinSig(this.model, e, this.env);
        if (hit !== null && hit.builtin !== null) {
          if (e.callee.kind === "field" && (hit.builtin.retView === "selfIn" || this.isViewTy(this.tyOf(e)))) {
            this.loanOf(e.callee.target, out);
          }
          return;
        }
        const ca = this.callApply(e);
        for (const lt of ca.resultLoan) out.add(lt);
        if (e.callee.kind === "opaque" && e.callee.path !== null) {
          const path = e.callee.path;
          const en = path.length >= 2 ? this.model.enums.get(path[path.length - 2] ?? "") : undefined;
          const v = en?.variants.find((x) => x.name === path[path.length - 1]);
          if (v !== undefined) for (const a of e.args) this.loanOf(a.expr, out);
        }
        return;
      }
      case "struct":
      case "alloc":
        for (const f of e.fields) this.loanOf(f, out);
        return;
      case "arrlit":
        for (const x of e.items) this.loanOf(x, out);
        if (e.fill !== null) this.loanOf(e.fill, out);
        return;
      case "branch":
        for (const arm of e.arms) {
          const tail = armTailExpr(arm);
          if (tail === null) continue;
          const s = this.armOrg.get(tail)?.loan;
          if (s !== undefined) for (const lt of s) out.add(lt);
          else this.loanOf(tail, out);
        }
        if (e.fallthrough) this.loanOf(e.cond, out);
        return;
      case "seq":
        for (const x of e.exprs) this.loanOf(x, out);
        return;
      case "closure":
        for (const c of e.captures) {
          if (c.init !== null) this.loanOf(c.init, out);
          else this.loanOf({ kind: "ident", name: c.srcName ?? c.name, span: c.span }, out);
        }
        return;
      default:
        return;
    }
  }

  /** 表达式产出的闭包/值是否持有独占借链捕获（闭包存活期对被捕获绑定施加 MutBorrowed，堵死 D369 Q05） */
  private exprHoldsExclusiveLoan(e: BcExpr): boolean {
    switch (e.kind) {
      case "closure":
        return e.captures.some((c) => {
          if (c.init !== null) {
            return isExclusiveViewCore(this.tyOf(c.init)) || this.exprHoldsExclusiveLoan(c.init);
          }
          const b = this.lookup(c.srcName ?? c.name);
          return b !== null && (isExclusiveViewCore(b.ty) || b.holdsExclusiveLoan === true);
        });
      case "ident":
      case "self": {
        const b = this.lookup(e.kind === "self" ? "self" : e.name);
        return b?.holdsExclusiveLoan === true;
      }
      case "own":
      case "unwrap":
      case "deref":
        return this.exprHoldsExclusiveLoan(e.inner);
      case "coalesce":
        return this.exprHoldsExclusiveLoan(e.left);
      case "branch":
        return (
          (e.fallthrough && this.exprHoldsExclusiveLoan(e.cond)) ||
          e.arms.some((arm) => {
            const t = armTailExpr(arm);
            return t !== null && this.exprHoldsExclusiveLoan(t);
          })
        );
      case "seq":
        return e.exprs.some((x) => this.exprHoldsExclusiveLoan(x));
      default:
        return false;
    }
  }

  private originOf(e: BcExpr, out: Set<string>, host = false): void {
    this.originOfCore(e, out, host);
  }

  private originOfCore(e: BcExpr, out: Set<string>, host: boolean): void {
    if (host) {
      const path = this.rootPath(e);
      if (path !== null) {
        const b = this.lookup(path.name);
        if (b === null) return;
        if (b.isParam) {
          out.add(`in:${b.name}@${b.seq}`);
        } else {
          for (const t of b.origin) out.add(t);
        }
        return;
      }
    }
    if (e !== this.erasing && this.erasedOrigin(e, out)) return;
    if (e.src?.ext !== undefined) {
      const t = this.tyOf(e);
      if ((t !== null && t.kind === "name" && t.name === "<ext_opaque>") || this.isViewTy(t)) out.add("ext");
    }
    switch (e.kind) {
      case "literal":
        if (e.lit === "string") out.add("static");
        return;
      case "ident":
      case "self": {
        const nm = e.kind === "self" ? "self" : e.name;
        this.captureGuard(nm, e.span);
        const b = this.lookup(nm);
        if (b !== null) for (const t of b.origin) out.add(t);
        return;
      }
      case "own":
        // 擦除位置上的 own：移交 NeedsDrop 的值得到语句级临时（来源 Temp）；平凡值多写的 own 是空操作（台账 D118），来源与不写 own 相同
        if (e.inner !== this.erasing && this.erasedOrigin(e.inner, out, this.ownMoves(e.inner))) return;
        this.originOf(e.inner, out);
        return;
      case "unwrap":
        this.originOf(e.inner, out);
        return;
      case "deref": {
        // P-35 R3 / FC-4：`*s`（s: arena str / arena []T / arena(mut) []T）产出局部令牌 Origin={b}（逃出报 E0328 而非 E0207）
        const it = this.tyOf(e.inner);
        if (it !== null && it.kind === "name" && (it.name === ARENA_STR || it.name === ARENA_SLICE || it.name === ARENA_MUT_SLICE)) {
          const rp = this.rootPath(e.inner);
          const rb = rp !== null ? this.lookup(rp.name) : null;
          const tag = rb !== null ? `${rb.name}@${rb.seq}` : "tmp";
          out.add(makeFreshArenaTok(tag));
          return;
        }
        // P-28：`*e` 的来源就是 `e` 的来源（PlaceRoot(*e) = PlaceRoot(e)，提案 §3.4）
        this.originOf(e.inner, out);
        return;
      }
      case "coalesce":
        this.originOf(e.left, out);
        return;
      case "field": {
        this.originOf(e.target, out, true);
        return;
      }
      case "index": {
        const opCall = this.indexOpCall(e);
        if (opCall !== null) {
          for (const t of this.callApply(opCall).result) out.add(t);
          return;
        }
        const targetTy = this.tyOf(e.target);
        // 复验 Q1：区间下标产出指向容器存储的切片——目标是 owning 数组时
        // 无论元素类型，视图源 = 容器位置根（不是元素内存储值）。
        // 判定须先于 isViewTy(targetTy)：array<view> 本身也是视图类型
        const idx0 = e.index.kind === "seq" && e.index.exprs.length === 1 ? e.index.exprs[0]! : e.index;
        const isRangeIdx = idx0.kind === "struct" && (idx0.typeName === "Range" || idx0.typeName === "RangeInclusive");
        if (isRangeIdx && targetTy !== null && targetTy.kind === "array") {
          for (const t of this.placeRootsOrTemp(e.target)) out.add(t);
          return;
        }
        if (!this.isViewTy(targetTy) && this.isViewTy(this.tyOf(e))) {
          const elemTy = targetTy !== null && targetTy.kind === "array" ? targetTy.elem : null;
          if (elemTy !== null && this.isViewTy(elemTy)) {
            this.originOf(e.target, out, true);
          } else {
            for (const t of this.placeRootsOrTemp(e.target)) out.add(t);
          }
          return;
        }
        if (targetTy !== null && targetTy.kind === "array" && this.isViewTy(targetTy.elem)) {
          this.originOf(e.target, out, true);
          return;
        }
        // 下标穿过 []T / mut []T 视图边或容器所有权边，元素内的视图随宿主 Origin
        this.originOf(e.target, out);
        return;
      }
      case "call": {
        // S2.3-1a + P-38 Q13：arena 借用调用（`s.get()?` / `s.get_opt()` / `s.get_mut()?`）产出局部令牌 `Origin = {b}`（E0328 + E0203 块寿命）
        const ab = this.arenaBorrowCall(e);
        if (
          ab !== null &&
          (ab.recvTy.name === ARENA_STR || ab.recvTy.name === ARENA_SLICE || ab.recvTy.name === ARENA_MUT_SLICE)
        ) {
          const rp = this.rootPath(ab.recv);
          const rb = rp !== null ? this.lookup(rp.name) : null;
          const tag = rb !== null ? `${rb.name}@${rb.seq}` : "tmp";
          out.add(makeFreshArenaTok(tag));
          return;
        }
        // P-35 Q14 + S2.3-2 R3 方案 (a)：`p.get()?.m(...)` / `p.get_mut()?.m(...)` 返回视图时携带局部令牌（逃出报 E0328）
        if (e.callee.kind === "field" && this.isViewTy(this.tyOf(e))) {
          let isMethodRecvBorrow = false;
          if (e.callee.target.src !== undefined) {
            const cls = classifyArenaGetRole(
              { kind: "MethodRecv" },
              e.callee.target.src,
              this.resolveCoreExprTy,
              expandSurfaceTypeAlias,
            );
            isMethodRecvBorrow = cls !== null && cls.role !== "copy_slot";
          } else if (this.arenaBorrowCall(e.callee.target) !== null) {
            skip("arena-recv-no-src", "capability", `${e.callee.name}@${e.span.file}:${e.span.startLine}`);
            isMethodRecvBorrow = true;
          }
          const recvAb = isMethodRecvBorrow ? this.arenaBorrowCall(e.callee.target) : null;
          if (recvAb !== null) {
            const rp = this.rootPath(recvAb.recv);
            const rb = rp !== null ? this.lookup(rp.name) : null;
            const tag = rb !== null ? `${rb.name}@${rb.seq}` : "tmp";
            out.add(makeFreshArenaTok(tag));
            return;
          }
        }
        const r = this.callApply(e).result;
        if (r.size > 0) {
          for (const t of r) out.add(t);
          return;
        }
        // opaque 变体构造等非签名调用：载荷位按载荷类型溯源（dyn 载荷 = 擦除边，B3）
        if (e.callee.kind === "opaque" && e.callee.path !== null) {
          const path = e.callee.path;
          const en = path.length >= 2 ? this.model.enums.get(path[path.length - 2] ?? "") : undefined;
          const v = en?.variants.find((x) => x.name === path[path.length - 1]);
          if (v !== undefined) for (const a of e.args) this.originOf(a.expr, out);
        }
        return;
      }
      case "struct":
      case "alloc": {
        // 构造字段位：擦除边在字段叶子的 `ToDyn` 上
        for (const f of e.fields) this.originOf(f, out);
        return;
      }
      case "stackalloc":
        // S2.1：`new stack` 视图的 Origin = {LocalFrame}（next/07 §2 第 2 条）。
        // 记法复用 local: 令牌——seq 取当前帧/迭代水位，序比较即寿命比较。
        out.add(`local:<stack>@${this.frameScopeSeqs[this.frameScopeSeqs.length - 1] ?? 0}`);
        return;
      case "branch":
        // 验收 B2：块形态臂（`{ … }`）的产出在块尾 expr，经 armTailExpr 下钻取源
        // S2.1b-2 O2：优先取臂作用域内记忆的来源（臂内 / 模式绑定在其环境中算出）
        for (const arm of e.arms) {
          const tail = armTailExpr(arm);
          if (tail === null) continue;
          const s = this.armOrg.get(tail)?.org;
          if (s !== undefined) for (const t of s) out.add(t);
          else this.originOf(tail, out);
        }
        // fallthrough 臂 = 条件值直通（`catch` 的成功边、`&&`/`||` 左值、match 未中臂）
        if (e.fallthrough) this.originOf(e.cond, out);
        return;
      case "seq":
        // `x ?? y` 与非分支 seq：结果来源为各操作数来源之并（非视图操作数恒空集）
        for (const x of e.exprs) this.originOf(x, out);
        return;
      case "arrlit":
        for (const x of e.items) this.originOf(x, out);
        if (e.fill !== null) this.originOf(e.fill, out);
        if (e.len !== null) this.originOf(e.len, out);
        return;
      case "closure":
        // 借用捕获（默认 / mut）记被借位置；own / copy 捕获的视图值带入其 Origin
        for (const c of e.captures) {
          if (c.mode === "own" || c.mode === "copy") {
            if (c.init !== null) this.originOf(c.init, out);
            else {
              const b = this.lookup(c.name);
              if (b !== null) for (const t of b.origin) out.add(t);
            }
          } else if (c.init !== null) {
            // S1.6：`fn[k = expr]` 初始化器为右值时按语句级临时封锁（core/03 §3.4，E0207）；为位置时借该位置。
            // S2.1b-2 O4：视图类型初始化器按视图值 Origin 溯源（指针经借用读出），非视图才借位置。
            const it = this.tyOf(c.init);
            if (this.isViewTy(it)) this.originOf(c.init, out);
            else for (const t of this.placeRootsOrTemp(c.init)) out.add(t);
          } else {
            // 借用捕获绑定本身：视图绑定借出的是指针，来源 = 绑定 Origin；非视图位置借位置
            const b = this.lookup(c.name);
            if (b !== null && this.isViewTy(b.ty)) for (const t of b.origin) out.add(t);
            else {
              for (const t of this.placeRoots({ kind: "ident", name: c.name, span: c.span }) ?? []) out.add(t);
            }
          }
        }
        return;
      case "loop":
      case "opaque":
        // P-22 §2.2 / 验收 M2：这几类表达式的视图来源不可证 ——
        // 一律记 unknown（fail-closed），非视图位从不被消费故无害
        // R8：无载荷的枚举单元变体（`O.N`）是全新拥有值——Origin 为空，不吃 unknown 兜底
        if (e.kind === "opaque" && e.path !== null && e.path.length >= 2) {
          const en = this.model.enums.get(e.path[e.path.length - 2] ?? "");
          const v = en?.variants.find((x) => x.name === e.path![e.path!.length - 1]);
          if (v !== undefined && v.payload.length === 0) return;
        }
        out.add("unknown");
        return;
    }
  }

  /**
   * 位置根令牌（selfPlace 内建与 Place(p) 映射用）：
   * 形参根 → place:p[:路径]，局部根 → local:x@seq[:路径]，
   * 非位置（调用 / 字面量结果）→ temp（Temp_stmt，§3.4）。
   * 下标折回根级（元素级精度属 R3，保守冻结整根）。
   *
   * 根是借用模式绑定 / 窄化绑定（不拥有存储，`owned = false`，core/02 §4.3）时，位置是被匹配宿主的位置——绑定自己不是
   * 来源根：取建立绑定时算好的宿主令牌 `lockSrc`（台账 D40），字段路径不接（载荷在宿主里的路径未建模，整根保守）。
   * 宿主是语句级临时值时 `lockSrc` 为空，宿主的 Live 覆盖整个模式语句，仍按绑定自己的令牌。
   */
  private placeRoots(e: BcExpr): string[] | null {
    let cur = e;
    const path: string[] = [];
    for (;;) {
      if (cur.kind === "field") {
        path.unshift(cur.name);
        cur = cur.target;
      } else if (cur.kind === "index") {
        if (!this.isRangeIndex(cur) && this.indexOpCall(cur) === null) {
          const tt = this.tyOf(cur.target);
          if (tt !== null && peelNullable(autoDeref(tt)).kind === "slice") {
            const sub = new Set<string>();
            this.originOf(cur.target, sub);
            if (sub.size === 0) return ["temp"];
            return [...sub];
          }
        }
        path.length = 0;
        cur = cur.target;
      } else if (cur.kind === "own") {
        // D376：移交 NeedsDrop 的 own 产生语句级临时（Temp_stmt）；TrivialCopy / 视图多写的 own 属 W0203 空操作（对齐 D118）
        if (this.ownMoves(cur.inner)) return ["temp"];
        cur = cur.inner;
      } else if (cur.kind === "unwrap" || cur.kind === "deref") {
        cur = cur.inner;
      } else break;
    }
    if (cur.kind === "ident" || cur.kind === "self") {
      const nm = cur.kind === "self" ? "self" : cur.name;
      this.captureGuard(nm, cur.span);
      const b = this.lookup(nm);
      if (b === null) return null;
      if (!b.owned && b.lockSrc.size > 0) return [...b.lockSrc];
      if (b.isStatic === true) return ["static"];
      const suffix = path.length > 0 ? `:${path.join(".")}` : "";
      return [b.isParam ? `place:${b.name}@${b.seq}${suffix}` : `local:${b.name}@${b.seq}${suffix}`];
    }
    return ["temp"];
  }

  /** `placeRoots` 的出口形：绑定查不到按语句级临时值（`temp`） */
  private placeRootsOrTemp(e: BcExpr): string[] {
    return this.placeRoots(e) ?? ["temp"];
  }

  /** 令牌根解析：kind / 根名 / 声明序（local 及带 `@seq` 的 in / place）/ 字段路径 */
  private tokInfo(t: string): { kind: string; name: string; seq: number; path: string[] } | null {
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
  private tokRootForm(t: string): string {
    if (t.startsWith("in:")) return `in:${this.tokInfo(t)?.name ?? t.slice(3)}`;
    if (t.startsWith("place:")) return `place:${this.tokInfo(t)?.name ?? t.slice(6)}`;
    return t;
  }

  // -------------------------------------------------------------------------
  // C3.3 + P-38 规则 0 统一锁判定：
  //   - FrozenByView（frozenHit）：任一存活绑定的 origin / lockSrc 存储命中，或 loan 命中 `loan:<b.name>@<b.seq>#<gen>`；
  //   - MutBorrowed（exclusiveHit）：任一存活独占绑定（IsExclusiveView 或持独占捕获的闭包）的 origin 存储命中或 loan 命中。
  // -------------------------------------------------------------------------

  private hostLockTokens(host: BcExpr | null): Set<string> {
    const out = new Set<string>();
    if (host === null) return out;
    for (const t of this.placeRoots(host) ?? []) if (t !== "temp") out.add(t);
    if (this.isViewTy(this.tyOf(host))) {
      for (const t of this.originSet(host, true).org) out.add(t);
    }
    if (host.kind === "call" && host.callee.kind === "field") {
      for (const t of this.placeRoots(host.callee.target) ?? []) if (t !== "temp") out.add(t);
      if (this.isViewTy(this.tyOf(host.callee.target))) {
        for (const t of this.originSet(host.callee.target, true).org) out.add(t);
      }
    }
    return out;
  }

  /**
   * 冻结命中（P-38 规则 0 唯一入口）：对绑定 b 的 path 处写 / mut / 独占重借 / own，
   * 若任一存活绑定的 origin / lockSrc 存储命中，或其 loan 含 `loan:<b.name>@<b.seq>#<activeGen>`，返回该冻结绑定名。
   */
  private frozenHit(b: Binding, path: readonly string[], indexed = false, ignoreHost?: BcExpr): string | null {
    const pre = (a: readonly string[], c: readonly string[]) => a.every((x, i) => c[i] === x);
    for (const frame of this.stack) {
      for (const cand of frame) {
        if (ignoreHost !== undefined && cand.destructHost === ignoreHost) continue;
        // 借链轨（Loan）命中：仅其他存活绑定持 `loan:b@seq#activeGen` 冻结 b（规则 3 #5 转移置 Moved 后立即解锁）
        if (cand !== b && cand.state === "alive") {
          for (const lt of cand.loan) {
            if (this.bindingMatchesLoan(b, lt)) return cand.name;
          }
        }
        for (const set of [cand.origin, cand.lockSrc]) {
          for (const t of set) {
            // 设计卡 D304：单对象 arena 守卫宿主（非独占切片）在非下标覆写/销毁时冻结；
            // P-38 Q13=A：一等 `mut []T` arena 切片的绑定锁全部走 Loan 轨，不经 `arena_tok` 互锁
            const ab = parseArenaGuardBind(t);
            if (ab !== null) {
              if (cand !== b && cand.state === "alive" && !indexed && !isExclusiveViewCore(b.ty) && ab.name === b.name && ab.seq === b.seq) return cand.name;
              continue;
            }
            const inf = this.tokInfo(t);
            if (inf === null) continue;
            if (inf.kind !== "local" && inf.kind !== "place") continue;
            if (inf.name !== b.name) continue;
            if ((inf.kind === "local" || inf.seq >= 0) && inf.seq !== b.seq) continue;
            const fp = inf.path;
            const wp = path;
            if (pre(fp, wp) || pre(wp, fp)) {
              // S2.4-1 Q1：可空窄化锁定的是 `opt` 槽本身（防 `opt = null` 推翻窄化），经 `gc? T` 穿过共享边写对象字段/下标不改写窄化槽，允许穿透
              if (cand.name.startsWith("__narrow_") && pre(fp, wp) && (wp.length > fp.length || indexed)) {
                const narrowTy = fp.length === 0 ? b.ty : this.placeType(b, fp);
                if (narrowTy !== null && isStrongGcCore(peelNullable(narrowTy))) continue;
              }
              return cand.name;
            }
          }
        }
      }
    }
    return null;
  }

  /** 对位置路径的冻结断言：命中即在 span 处报 E0202 */
  private frozenPlace(
    name: string,
    fields: readonly string[],
    span: SourceSpan,
    what: string,
    indexed = false,
    ignoreHost?: BcExpr,
  ): boolean {
    const b = this.lookup(name);
    if (b === null) return false;
    const hit = this.frozenHit(b, fields, indexed, ignoreHost);
    if (hit !== null) {
      this.err(
        E0202,
        span,
        `位置 ${name}${fields.length > 0 ? "." + fields.join(".") : ""} 被绑定 ${hit} 冻结，冻结期禁 ${what}（如需提前解锁请改为行内临时值传参或将涉及 ${hit} 的逻辑抽成小函数）`,
      );
      return true;
    }
    if (this.stmtHookBlocks(b)) {
      this.err(E0202, span, `位置 ${name} 被本语句仍存活的带 drop 钩子的临时值借用，语句结束前禁 ${what}`);
      return true;
    }
    return false;
  }

  /**
   * 变异点 (a)：带用户 drop 且 Origin 非空的临时值活到当前语句结束。
   * 这期间移走、mut 借出或覆写它的源报 E0202。清空函数体则这条规则放行。
   */
  private noteStmtHook(e: BcExpr): void {
    const ty = this.tyOf(e);
    if (!this.containsUserDrop(ty)) return;
    for (const t of this.originSet(e, true).org) {
      const inf = this.tokInfo(t);
      if (inf === null) continue;
      const b = this.lookupTokenBinding(inf);
      if (b !== null && inf.path.length === 0 && !this.nonViewBorrowOf(e, b.name)) continue;
      if (b !== null && inf.path.length > 0 && this.originIsViewHandoff(t, b)) continue;
      if (inf.kind === "local") this.stmtHooks.push({ name: inf.name, seq: inf.seq, param: false });
      else if (inf.kind === "place" || inf.kind === "in") this.stmtHooks.push({ name: inf.name, seq: inf.seq, param: true });
    }
  }

  /**
   * 表达式是否经过非视图路径读到 name。
   * 视图字段、视图绑定本身是转手，不算。
   */
  private nonViewBorrowOf(e: BcExpr, name: string, viaNonView = false): boolean {
    switch (e.kind) {
      case "ident":
      case "self": {
        const n = e.kind === "self" ? "self" : e.name;
        if (n !== name) return false;
        if (!viaNonView) {
          const b = this.lookup(n);
          // 只有切片 / str / dyn 本身是转手。宿主带视图字段时 isView 为真，整值仍是在借这个绑定。
          if (b !== null && this.pureViewTy(b.ty)) return false;
        }
        return true;
      }
      case "field": {
        const hostTy = this.tyOf(e.target);
        if (this.pureViewTy(hostTy)) return false;
        const ft = hostTy !== null ? this.fieldType(hostTy, e.name) : null;
        if (ft !== null && this.pureViewTy(ft)) return false;
        return this.nonViewBorrowOf(e.target, name, true);
      }
      case "own":
      case "unwrap":
      case "deref":
        return this.nonViewBorrowOf(e.inner, name, viaNonView);
      case "index":
        if (this.pureViewTy(this.tyOf(e.target))) return this.nonViewBorrowOf(e.index, name, false);
        return this.nonViewBorrowOf(e.target, name, viaNonView) || this.nonViewBorrowOf(e.index, name, viaNonView);
      case "call": {
        const ret = this.tyOf(e);
        const retView = ret !== null && (this.isViewTy(ret) || this.pureViewTy(ret));
        if (e.callee.kind === "field") {
          const recv = e.callee.target;
          if (retView && recv.kind === "field") {
            const hostTy = this.tyOf(recv.target);
            const ft = hostTy !== null ? this.fieldType(hostTy, recv.name) : null;
            if (ft !== null && this.isViewTy(ft)) return false;
          }
          if (retView && this.pureViewTy(this.tyOf(recv))) return false;
          if (retView && this.nonViewBorrowOf(recv, name, viaNonView)) return true;
          if (!retView && this.nonViewBorrowOf(e.callee, name, viaNonView)) return true;
        } else if (this.nonViewBorrowOf(e.callee, name, viaNonView)) return true;
        return e.args.some((a) => this.nonViewBorrowOf(a.expr, name, viaNonView));
      }
      case "struct":
      case "alloc":
        return e.fields.some((f) => this.nonViewBorrowOf(f, name, viaNonView));
      case "seq":
        return e.exprs.some((x) => this.nonViewBorrowOf(x, name, viaNonView));
      case "arrlit":
        return e.items.some((x) => this.nonViewBorrowOf(x, name, viaNonView))
          || (e.fill !== null && this.nonViewBorrowOf(e.fill, name, viaNonView));
      case "branch": {
        if (this.nonViewBorrowOf(e.cond, name, viaNonView)) return true;
        const walkSt = (st: BcStmt): boolean => {
          switch (st.kind) {
            case "expr":
              return this.nonViewBorrowOf(st.expr, name, viaNonView);
            case "return":
              return st.value !== null && this.nonViewBorrowOf(st.value, name, viaNonView);
            case "block":
              return st.stmts.some(walkSt);
            case "assign":
              return this.nonViewBorrowOf(st.value, name, viaNonView);
            default:
              return true;
          }
        };
        return e.arms.some((arm) => arm.some(walkSt));
      }
      case "literal":
      case "opaque":
        return false;
      default:
        // 没有单独建模的表达式种类算借用。字面量和不透明路径没有名字，上面单独返回假；
        // 若把它们放进这里，下标里的字面量会让 `s[1..]` 被当成借到了根。
        return true;
    }
  }

  private stmtHookBlocks(b: Binding): boolean {
    return this.stmtHooks.some((h) => h.name === b.name && h.param === b.isParam && (h.seq < 0 || h.seq === b.seq));
  }

  private tokenHitsBinding(t: string, b: Binding): boolean {
    const inf = this.tokInfo(t);
    if (inf === null) return false;
    if (inf.kind === "local") return !b.isParam && inf.name === b.name && inf.seq === b.seq;
    if (inf.kind === "place" || inf.kind === "in") return b.isParam && inf.name === b.name && (inf.seq < 0 || inf.seq === b.seq);
    return false;
  }

  /** 类型能证明不含视图才算。算不出、泛型实参没补齐，都不算证明。 */
  private provenNonViewTy(ty: CoreType | null): boolean {
    if (ty === null || ty.kind === "unknown") return false;
    if (this.openGeneric(ty)) return false;
    return !this.isViewTy(ty);
  }

  private openGeneric(ty: CoreType): boolean {
    switch (ty.kind) {
      case "name": {
        const st = this.model.structs.get(ty.name);
        if (st !== undefined && ty.args.length < st.typeParams.length) return true;
        const en = this.model.enums.get(ty.name);
        if (en !== undefined && ty.args.length < en.typeParams.length) return true;
        return ty.args.some((a) => this.openGeneric(a));
      }
      case "nullable":
      case "star":
        return this.openGeneric(ty.inner);
      case "slice":
      case "array":
        return this.openGeneric(ty.elem);
      case "tuple":
        return ty.items.some((a) => this.openGeneric(a));
      case "closure":
        return ty.params.some((a) => this.openGeneric(a)) || (ty.ret !== null && this.openGeneric(ty.ret));
      default:
        return false;
    }
  }

  private provenNonViewExpr(e: BcExpr): boolean {
    let cur = e;
    if (this.toDyn(cur) !== null) return false;
    while (cur.kind === "own" || cur.kind === "unwrap" || cur.kind === "deref") {
      cur = cur.inner;
      if (this.toDyn(cur) !== null) return false;
    }
    return this.provenNonViewTy(this.tyOf(cur));
  }

  /** 切片 / str / dyn 本身是视图值。含视图字段的结构体不算。 */
  private pureViewTy(ty: CoreType | null): boolean {
    if (ty === null) return false;
    const t = peelNullable(ty);
    if (t.kind === "slice") return true;
    return t.kind === "name" && (t.name === "str" || t.name === "dyn" || t.name === "mutdyn");
  }

  private originIsViewHandoff(t: string, b: Binding): boolean {
    const inf = this.tokInfo(t);
    if (inf === null) return false;
    if (inf.path.length === 0) return this.pureViewTy(b.ty);
    let ty = b.ty;
    let sawPure = false;
    for (const seg of inf.path) {
      if (ty === null) return false;
      const ft = this.fieldType(ty, seg);
      if (ft === null) return false;
      if (this.pureViewTy(ft)) sawPure = true;
      else if (sawPure) return false;
      ty = ft;
    }
    return sawPure || this.pureViewTy(ty);
  }

  /**
   * 变异点 (b)：写入位置的根与值的 Origin 根相同就拒绝（E0202）。
   * 只有类型能证明不含视图才放行。清空函数体则同根写入放行。
   */
  private rejectSameRootValue(dest: Binding, value: BcExpr, span: SourceSpan): boolean {
    if (this.provenNonViewExpr(value)) return false;
    for (const t of this.originSet(value, true).org) {
      const ab = parseArenaGuardBind(t);
      if (ab !== null && ab.name === dest.name && ab.seq === dest.seq) {
        this.err(E0202, span, `不能把根 \`${dest.name}\` 的视图写回同一绑定（core/02 §3.4 第 9 条）`);
        return true;
      }
      if (!this.tokenHitsBinding(t, dest)) continue;
      const inf = this.tokInfo(t);
      if (inf !== null && inf.path.length > 0 && this.originIsViewHandoff(t, dest)) continue;
      if (inf !== null && inf.path.length === 0 && !this.nonViewBorrowOf(value, dest.name)) continue;
      this.err(E0202, span, `不能把根 \`${dest.name}\` 的视图写回同一绑定（core/02 §3.4 第 9 条）`);
      return true;
    }
    return false;
  }

  /** 类型结构里是否含用户 drop（外层、字段、类型实参、元素）。 */
  private containsUserDrop(ty: CoreType | null, seen: Set<string> = new Set()): boolean {
    if (ty === null) return false;
    const t = peelNullable(ty);
    if (hasCustomDrop(this.model, t)) return true;
    const key = `${t.kind}:${t.kind === "name" ? t.name : ""}`;
    if (seen.has(key) && t.kind === "name") return false;
    if (t.kind === "name") seen.add(key);
    switch (t.kind) {
      case "name": {
        if (t.args.some((a) => this.containsUserDrop(a, seen))) return true;
        const st = this.model.structs.get(t.name);
        if (st !== undefined) {
          for (const f of st.fields) {
            const ft = this.fieldType(t, f.name);
            if (ft !== null && this.containsUserDrop(ft, seen)) return true;
          }
        }
        const en = this.model.enums.get(t.name);
        if (en !== undefined) {
          const env = en.typeParams.length > 0 ? new Map(en.typeParams.map((n, i) => [n, t.args[i] ?? { kind: "unknown" as const }])) : null;
          for (const v of en.variants) {
            for (const p of v.payload) {
              const pt = env !== null ? subst(p, env) : p;
              if (this.containsUserDrop(pt, seen)) return true;
            }
          }
        }
        return false;
      }
      case "nullable":
        return this.containsUserDrop(t.inner, seen);
      case "slice":
      case "array":
        return this.containsUserDrop(t.elem, seen);
      case "tuple":
        return t.items.some((x) => this.containsUserDrop(x, seen));
      case "star":
        return this.containsUserDrop(t.inner, seen);
      default:
        return false;
    }
  }

  private checkFrozen(e: BcExpr, span: SourceSpan, what: string, ignoreHost?: BcExpr): boolean {
    const path = this.rootPath(e);
    if (path === null) return false;
    if (this.frozenPlace(path.name, path.fields, span, what, path.indexed, ignoreHost)) return true;
    // 围栏 guard 存活期内对清单根对象的 `mut` 出借（含 `mut self` 方法，如 `v.clear()`、`v.push(…)`）：E0202
    const b = this.lookup(path.name);
    const lockedBy = b === null ? null : this.guardLockHit(b, path.fields, true);
    if (lockedBy !== null) {
      this.err(E0202, span, `位置 ${path.name}${path.fields.length > 0 ? "." + path.fields.join(".") : ""} 被 \`rcheck\` 围栏 guard ${lockedBy} 锁定，guard 存活期间禁 ${what}（next/05 §4.2、§6 A-12）`);
      return true;
    }
    return false;
  }

  /**
   * MutBorrowed 命中（P-38 规则 0 唯一入口）：
   * 存活的独占视图绑定（`mut []T` / `mut dyn` 及含独占借链捕获的闭包）对以下目标施加独占锁（借用期禁只读访问）：
   * ① 存储宿主命中：`cand.origin` 含 `local`/`place` 指向 `b`（排除 `arena_tok`）且路径互为前缀；
   * ② 借链命中：`cand.loan` 含 `loan:<b.name>@<b.seq>#<activeGen>`。
   */
  private exclusiveHit(b: Binding, path: readonly string[], ignoreHost?: BcExpr): string | null {
    const pre = (a: readonly string[], c: readonly string[]) => a.every((x, i) => c[i] === x);
    for (const frame of this.stack) {
      for (const cand of frame) {
        if (cand === b || cand.state !== "alive") continue;
        if (ignoreHost !== undefined && cand.destructHost === ignoreHost) continue;
        if (!this.isExclusiveBinding(cand)) continue;
        for (const lt of cand.loan) {
          if (this.bindingMatchesLoan(b, lt)) return cand.name;
        }
        for (const t of cand.origin) {
          const inf = this.tokInfo(t);
          if (inf === null || (inf.kind !== "local" && inf.kind !== "place")) continue;
          if (inf.name !== b.name) continue;
          if ((inf.kind === "local" || inf.seq >= 0) && inf.seq !== b.seq) continue;
          const fp = inf.path;
          const wp = path;
          if (pre(fp, wp) || pre(wp, fp)) return cand.name;
        }
      }
    }
    return null;
  }

  /** 只读访问命中 MutBorrowed → E0106（P-38 Q14=A 区分只读切片不可写与独占视图借用期禁读） */
  private exclusivePlace(e: BcExpr, span: SourceSpan, ignoreHost?: BcExpr): boolean {
    const path = this.rootPath(e);
    if (path === null) return false;
    const b = this.lookup(path.name);
    if (b === null) return false;
    const hit = this.exclusiveHit(b, path.fields, ignoreHost);
    if (hit === null) return false;
    this.err(
      E0106,
      span,
      `位置 ${path.name} 正被独占视图 ${hit} 借用，借用期禁只读访问（如需在之后访问，请改为行内临时值传参或将涉及 ${hit} 的逻辑抽成小函数）`,
    );
    return true;
  }

  // -------------------------------------------------------------------------
  // C3.3 + P-38 规则 0 统一祖先冲突原则：接收者先预约，实参按序判定。
  // -------------------------------------------------------------------------

  private callReserve: CallReserve | null = null;

  /** Origin 令牌对应的预约键：局部、位置、形参令牌按身份取其绑定；`temp`、`static` 等不对应绑定 */
  private tokKey(t: string): string | null {
    const inf = this.tokInfo(t);
    if (inf === null || (inf.kind !== "local" && inf.kind !== "place" && inf.kind !== "in")) return null;
    const b = this.lookupTokenBinding(inf);
    return b === null ? null : `${b.name}@${b.seq}`;
  }

  /** 构造 P-38 规则 0 的结构化预约条目 */
  private buildReserveEntry(e: BcExpr, mode: "mut" | "read" | "reservedMut"): ReserveEntry {
    const path = this.rootPath(e);
    const b = path !== null ? this.lookup(path.name) : null;
    const bindKey = b !== null ? `${b.name}@${b.seq}` : null;
    const loanSelf = new Set<string>();
    const loans = new Set<string>();
    const tempOrigins = new Set<string>();
    const originKeys = new Set<string>();
    if (!this.provenNonViewExpr(e)) {
      for (const t of this.originSet(e, false).org) {
        const k = this.tokKey(t);
        if (k !== null) originKeys.add(k);
      }
    }
    if (b !== null) {
      if (isExclusiveViewCore(b.ty)) {
        for (const s of this.bindingLoanSelf(b)) loanSelf.add(s);
      }
      if (this.isViewTy(b.ty)) {
        for (const lt of b.loan) loans.add(lt);
      }
    } else {
      // 无绑定临时表达式（如 `v.as_mut_slice()`、`v.as_slice()`、`m.slice_mut(0, 1)`、`f(m)`）；
      // 返回非视图标量/拥有值的调用（如 `v.len()`、`n.eat()`、`at0(a.as_slice())`）是瞬时借用，返回时已释放，绝不入 tempOrigins
      for (const lt of this.loanSet(e)) loans.add(lt);
      const collectImmediate = (cur: BcExpr): void => {
        const rp = this.rootPath(cur);
        if (rp !== null) {
          const rb = this.lookup(rp.name);
          if (rb !== null) tempOrigins.add(`${rb.name}@${rb.seq}`);
          return;
        }
        if (cur.kind === "own" || cur.kind === "unwrap" || cur.kind === "deref") {
          collectImmediate(cur.inner);
          return;
        }
        if (cur.kind === "coalesce") {
          collectImmediate(cur.left);
          return;
        }
        if (cur.kind === "field" || cur.kind === "index") {
          collectImmediate(cur.target);
          return;
        }
        if (cur.kind === "call") {
          if (cur.callee.kind === "field") collectImmediate(cur.callee.target);
          for (const a of cur.args) {
            const at = this.tyOf(a.expr);
            if (at === null || this.isViewTy(at) || a.mode === "mut") collectImmediate(a.expr);
          }
          return;
        }
        if (cur.kind === "branch") {
          for (const arm of cur.arms) {
            const tail = armTailExpr(arm);
            if (tail !== null) collectImmediate(tail);
          }
          if (cur.fallthrough) collectImmediate(cur.cond);
          return;
        }
        if (cur.kind === "seq") {
          for (const x of cur.exprs) collectImmediate(x);
          return;
        }
        if (!this.provenNonViewExpr(cur)) {
          for (const t of this.originSet(cur, false).org) {
            const k = this.tokKey(t);
            if (k !== null) tempOrigins.add(k);
          }
        }
      };
      if (!this.provenNonViewExpr(e)) collectImmediate(e);
    }
    return { mode, bindKey, loanSelf, loans, tempOrigins, originKeys };
  }

  /** P-38 规则 0 三条件判断两条预约条目是否冲突（至少一方为 mut / reservedMut，或查询 own） */
  private entriesOverlap(a: ReserveEntry, b: ReserveEntry): boolean {
    // 条件 1：身份重合
    if (a.bindKey !== null && a.bindKey === b.bindKey) return true;
    // 条件 2：直接祖先借链关系（A.loanSelf ∩ B.loans ≠ ∅ 或 B.loanSelf ∩ A.loans ≠ ∅）
    for (const s of a.loanSelf) if (b.loans.has(s)) return true;
    for (const s of b.loanSelf) if (a.loans.has(s)) return true;
    // 条件 3：无绑定临时视图直接根重叠
    if (a.bindKey !== null && b.tempOrigins.has(a.bindKey)) return true;
    if (b.bindKey !== null && a.tempOrigins.has(b.bindKey)) return true;
    for (const k of a.tempOrigins) if (b.tempOrigins.has(k)) return true;
    // 条件 4：仅当写/移交方（mut/own）的目标绑定命中另一方视图的底层存储 Origin 根时冲突（挡 `{ w: own w, o: own a / mut a }` 与 `f(mut a, w)`，
    // 不误伤 `setv(mut d, p)` / `setf(mut h, p)`——后者只改 d/h 视图头槽位、不动 p 底层存储，亦不对 `originKeys ∩ originKeys` 求交不误伤 `g(l, r)`）
    if (a.mode !== "read" && a.bindKey !== null && b.originKeys.has(a.bindKey)) return true;
    if (b.mode !== "read" && b.bindKey !== null && a.originKeys.has(b.bindKey)) return true;
    return false;
  }

  /** own 一个视图时，来源若已在本次调用里被 mut 借用，报 E0201。只读借用不挡另一份视图。 */
  private ownHitsMutReserve(e: BcExpr, span: SourceSpan): boolean {
    const res = this.callReserve;
    if (res === null || this.provenNonViewExpr(e)) return false;
    for (const t of this.originSet(e, true).org) {
      const inf = this.tokInfo(t);
      if (inf === null) continue;
      const b = this.lookupTokenBinding(inf);
      if (b === null) continue;
      if (inf.path.length > 0 && this.originIsViewHandoff(t, b)) continue;
      if (inf.path.length === 0 && !this.nonViewBorrowOf(e, b.name)) continue;
      const key = `${b.name}@${b.seq}`;
      const hit = res.entries.some(
        (ent) => (ent.mode === "mut" || ent.mode === "reservedMut") && (ent.bindKey === key || ent.tempOrigins.has(key)),
      );
      if (hit) {
        this.err(E0201, span, "实参所借根在本次调用中已被 mut 借用，不能同时移交");
        return true;
      }
    }
    return false;
  }

  /**
   * 变异点：清空函数体则实参 Origin 不进预约。
   * 求值后的视图实参，其来源在本次调用剩余实参里保持借用。
   */
  private reserveOriginRoots(e: BcExpr): void {
    const res = this.callReserve;
    if (res === null || this.provenNonViewExpr(e)) return;
    res.entries.push(this.buildReserveEntry(e, "read"));
  }

  /**
   * 移交（`own` 实参、`own self` 接收者）进入本次调用前的预约判定，两处共用（台账 D102，core/02 §2.1 第 2 条“求值即进入”）：
   * 同根已被本次或外层调用预约（只读、`mut`、接收者预订）报 E0201；视图来源已被 `mut` 借用同样报 E0201
   */
  private ownHitsReserve(e: BcExpr, span: SourceSpan): boolean {
    return this.reserveConflict(e, "own", span) || this.ownHitsMutReserve(e, span);
  }

  /** 实参与既有预约的冲突判定（含外层调用预约链）；无冲突返回 false。 */
  private reserveConflict(e: BcExpr, want: "mut" | "read" | "own", span: SourceSpan): boolean {
    const cand = this.buildReserveEntry(e, want === "read" ? "read" : "mut");
    if (cand.bindKey === null && cand.loanSelf.size === 0 && cand.loans.size === 0 && cand.tempOrigins.size === 0) {
      return false;
    }
    for (let res = this.callReserve; res !== null; res = res.parent) {
      const isOwnScope = res === this.callReserve;
      for (const ent of res.entries) {
        if (!this.entriesOverlap(cand, ent)) continue;
        if (want === "own") {
          this.err(E0201, span, "实参所借根在本次调用中已被借用，不能同时移交");
          return true;
        }
        if (want === "mut") {
          this.err(E0106, span, "同一调用中该位置已另有借用，mut / 独占视图形参需要独占");
          return true;
        }
        // want === "read"：存活借用撞全借用与本次调用的接收者预订；嵌套调用内的瞬时读不撞预订（两阶段语义，A3-P2 / Q10）
        if (ent.mode === "mut" || (isOwnScope && ent.mode === "reservedMut")) {
          this.err(E0106, span, "同一调用中该位置已被 mut / 独占借用，不能再只读借用");
          return true;
        }
      }
    }
    return false;
  }

  private reserveAdd(e: BcExpr, want: "mut" | "read" | "reservedMut"): void {
    const res = this.callReserve;
    if (res === null) return;
    res.entries.push(this.buildReserveEntry(e, want));
  }

  /** FlowImpl 查找键：与签名表同构（name / Owner.m / mod.fn）；闭包值被调无具名目标 */
  private calleeKey(call: Extract<BcExpr, { kind: "call" }>): string | null {
    const c = call.callee;
    if (c.kind === "ident") {
      const b = this.lookup(c.name);
      if (b !== null && b.ty !== null && b.ty.kind === "closure") return null;
      return c.name;
    }
    if (c.kind === "field") {
      const rt = this.tyOf(c.target);
      if (rt === null) return null;
      const t = autoDeref(rt);
      // FC-D247-2（核对补充 #2）：与 builtinSig 共用 resolveBoundMethodSig——经 trait 约束解析到的抽象调用走 FlowContract 键，
      // 防止同名 blanket/固有 impl 劫持；仅由 blanket impl 提供（约束 trait 未声明）的方法照常落入 selectMethodSig
      if (resolveBoundMethodSig(this.model, rt, c.name, this.env.typeParamBounds) !== null) {
        return t.kind === "name" ? `${t.name}.${c.name}` : null;
      }
      const ms = selectMethodSig(this.model, rt, c.name);
      if (ms !== null) {
        if (ms.ms.viaDefault) {
          const bar = ms.ms.implId.indexOf("|");
          if (bar > 0) return `${ms.ms.implId.slice(0, bar)}.${c.name}`;
        }
        return `${ms.ms.implId}#${c.name}`;
      }
      if (t.kind === "name") return `${t.name}.${c.name}`;
    }
    if (c.kind === "opaque" && c.path !== null) {
      const joined = c.path.join(".");
      if (this.impls.has(joined) || this.model.sigs.has(joined)) return joined;
      if (c.path.length >= 2) {
        const owner = c.path[c.path.length - 2]!;
        const member = c.path[c.path.length - 1]!;
        const hit = assocFnCandidate(this.model, owner, member, call.implId);
        if (hit !== null) return `${hit.implId}#${member}`;
      }
      const last = c.path[c.path.length - 1];
      if (last !== undefined) return last;
    }
    return null;
  }

  /**
   * 调用点视图流应用（§3.7）：返回值 Origin 与 mut 去向吸收。
   * 直接调用用已分析的 FlowImpl，拿不到用 FlowContract；闭包值被调加 env 边。
   * 内建方法按 retView 标记：selfPlace → Place 边，selfIn → In 边。
   */
  private callApply(call: Extract<BcExpr, { kind: "call" }>): {
    result: Set<string>;
    resultLoan: Set<string>;
    dests: Map<string, Set<string>>;
    destLoans: Map<string, Set<string>>;
    sig: FnSig | null;
    selfInSig: boolean;
    /** 经 FlowContract 回退产出的令牌（无回退为空集，K1 §5.4 契约注明） */
    viaContract: Set<string>;
  } {
    const result = new Set<string>();
    const resultLoan = new Set<string>();
    const dests = new Map<string, Set<string>>();
    const destLoans = new Map<string, Set<string>>();
    const viaContract = new Set<string>();
    const recv = call.callee.kind === "field" ? call.callee.target : null;
    const hit = builtinSig(this.model, call, this.env);
    let sig = hit?.sig ?? null;
    let closureTy: CoreType | null = null;
    // 函数值的签名现在能从绑定类型取出。捕获来源仍要记 env 边，否则 g() 把局部视图送出去时查不到。
    if (call.callee.kind === "ident") {
      const b = this.lookup(call.callee.name);
      if (b?.ty?.kind === "closure") closureTy = b.ty;
    }
    if (sig === null) {
      if (closureTy === null) closureTy = this.tyOf(call.callee);
      if (closureTy !== null && closureTy.kind === "closure") {
        const ct = closureTy;
        sig = {
          typeParams: [],
          params: ct.params.map((ty, i) => ({
            name: `p${i}`,
            isSelf: false,
            mode: ct.modes[i] ?? null,
            ty,
          })),
          ret: ct.ret,
        };
      }
    }
    const selfInSig = sig !== null && sig.params[0]?.isSelf === true;
    const argOf = (i: number): BcExpr | null => {
      if (i === 0 && selfInSig) return recv;
      const a = call.args[i - (selfInSig ? 1 : 0)];
      return a !== undefined ? a.expr : null;
    };
    const addArgLoan = (i: number, into: Set<string>): void => {
      const a = argOf(i);
      if (a === null) return;
      this.loanOf(a, into);
    };
    const addDestLoan = (dname: string, i: number): void => {
      const s = destLoans.get(dname) ?? new Set<string>();
      addArgLoan(i, s);
      if (s.size > 0) destLoans.set(dname, s);
    };
    const mapTok = (t: "in" | "place" | "env" | "static", i: number): string[] => {
      if (t === "static") return ["static"];
      if (t === "env") {
        const c = call.callee;
        const isClo = c.kind === "closure" || ((c.kind === "ident" || c.kind === "self") && this.lookup(c.kind === "self" ? "self" : c.name)?.ty?.kind === "closure");
        const out = new Set<string>();
        if (isClo) this.originOf(c, out);
        return [...out];
      }
      const a = argOf(i);
      if (a === null) return [];
      if (t === "in") {
        const p = sig !== null ? sig.params[i] : undefined;
        const pTy =
          p !== undefined && p.ty !== null && hit !== null && hit.substEnv.size > 0 ? subst(p.ty, hit.substEnv) : (p?.ty ?? null);
        const aTy = this.tyOf(a);
        if (pTy !== null && (this.toDyn(a) !== null || this.isViewTy(aTy))) {
          const out = new Set<string>();
          this.originOf(a, out);
          return [...out];
        }
        if (
          aTy !== null &&
          !hasUnknown(this.model, aTy, this.curTypeParams) &&
          !this.isViewTy(aTy) &&
          this.toDyn(a) === null &&
          !this.isDynTy(pTy)
        ) {
          return [];
        }
        return [...this.originSet(a, true).org];
      }
      return this.placeRoots(a) ?? [];
    };
    const apply = (t: "in" | "place" | "env" | "static", i: number, d: string): void => {
      if (t === "place" && sig?.isAsync !== true) {
        const argExpr = i === 0 && selfInSig ? recv : (call.args[i - (selfInSig ? 1 : 0)]?.expr ?? null);
        if (argExpr !== null && this.gcInvolves(argExpr)) {
          this.errGcView(
            call.span,
            "禁止从 `gc` 托管对象或经 `gc` 路径的同步调用参数派生视图（next/03 §8.1、core/03 §3.7）",
          );
        }
      }
      const toks = mapTok(t, i);
      if (toks.length === 0) return;
      if (d === "ret") {
        for (const x of toks) result.add(x);
      } else {
        const s = dests.get(d) ?? new Set<string>();
        for (const x of toks) s.add(x);
        dests.set(d, s);
      }
    };
    if (hit !== null && hit.builtin !== null) {
      const rv = hit.builtin.retView;
      if (rv === "selfPlace") apply("place", 0, "ret");
      else if (rv === "selfIn") {
        apply("in", 0, "ret");
        addArgLoan(0, resultLoan);
      } else if (rv === "static") apply("static", -1, "ret");
      return { result, resultLoan, dests, destLoans, sig, selfInSig, viaContract };
    }
    if (sig === null) return { result, resultLoan, dests, destLoans, sig, selfInSig, viaContract };
    const key = this.calleeKey(call);
    const impl = key !== null ? this.impls.get(key) : undefined;
    if (impl !== undefined) {
      const applyTok = (t: string, d: string): void => {
        const inf = this.tokInfo(t);
        if (inf === null) return;
        if (inf.kind === "static") apply("static", -1, d);
        else if (inf.kind === "env") apply("env", -1, d);
        else if (inf.kind === "in" || inf.kind === "place") {
          const i = sig.params.findIndex((p) => p.name === inf.name);
          if (i >= 0) apply(inf.kind, i, d);
        }
      };
      const callRetTy = this.tyOf(call);
      if (callRetTy === null || this.isViewTy(callRetTy)) {
        for (const t of impl.ret) applyTok(t, "ret");
        for (const pname of impl.reborrowRet ?? []) {
          const i = sig.params.findIndex((p) => p.name === pname);
          if (i >= 0) addArgLoan(i, resultLoan);
        }
      }
      for (const [dname, toks] of impl.dests) {
        for (const t of toks) applyTok(t, dname);
      }
      for (const [dname, pnames] of impl.reborrowDests ?? []) {
        for (const pname of pnames) {
          const i = sig.params.findIndex((p) => p.name === pname);
          if (i >= 0) addDestLoan(dname, i);
        }
      }
      return { result, resultLoan, dests, destLoans, sig, selfInSig, viaContract };
    }
    // FlowContract：无 FlowImpl 的调用（前向引用 / 函数值 / dyn / 泛型约束 / extern）——
    // 除 Origin 边外，按 P-38 保守规则将全部视图形参实参的 Loan（独占实参另含自身 loan）并入返回值与 mut 去向
    const recvTy = recv !== null ? this.tyOf(recv) : null;
    for (const edge of flowContractEdges(this.model, sig, {
      substEnv: hit?.substEnv,
      recvTy,
      callerTypeParams: this.curTypeParams,
      callerViewParams: this.viewParams,
      typeParamBounds: this.env.typeParamBounds,
      traitKey: hit?.traitKey,
      hasEnv: closureTy !== null,
    })) {
      apply(edge.kind, edge.paramIndex, edge.dest);
      if (edge.kind === "in") {
        if (edge.dest === "ret") addArgLoan(edge.paramIndex, resultLoan);
        else addDestLoan(edge.dest, edge.paramIndex);
      } else if (edge.kind === "env") {
        if (edge.dest === "ret") this.loanOf(call.callee, resultLoan);
        else {
          const s = destLoans.get(edge.dest) ?? new Set<string>();
          this.loanOf(call.callee, s);
          if (s.size > 0) destLoans.set(edge.dest, s);
        }
      }
    }
    for (const t of result) viaContract.add(t);
    for (const s of dests.values()) for (const t of s) viaContract.add(t);
    if (this.contractAccum !== null) for (const t of viaContract) this.contractAccum.add(t);
    return { result, resultLoan, dests, destLoans, sig, selfInSig, viaContract };
  }

  /** 调用后 mut 去向吸收（§3.7 + P-38 规则 3 #8）：同步吸收 Origin、Loan，并在 `mut` 独占视图形参上递增 loanGen */
  private applyCallAbsorb(call: Extract<BcExpr, { kind: "call" }>): void {
    const { dests, destLoans, sig, selfInSig, viaContract } = this.callApply(call);
    if (sig === null) return;
    const recv = call.callee.kind === "field" ? call.callee.target : null;
    // P-38 规则 3 #8：传给 `mut s: mut []T` / `mut d: mut dyn` 的实参可能被被调方重绑，先递增其 loanGen
    for (let pIdx = 0; pIdx < sig.params.length; pIdx++) {
      const p = sig.params[pIdx]!;
      if (p.mode !== "mut") continue;
      const argExpr = pIdx === 0 && selfInSig ? recv : call.args[pIdx - (selfInSig ? 1 : 0)]?.expr ?? null;
      if (argExpr === null) continue;
      const path = this.rootPath(argExpr);
      if (path === null || !isWhole(path)) continue;
      const b = this.lookup(path.name);
      if (b !== null && isExclusiveViewCore(b.ty)) {
        b.loanGen++;
        b.activeGens = new Set([b.loanGen]);
      }
    }
    const allDestNames = new Set<string>([...dests.keys(), ...destLoans.keys()]);
    for (const pname of allDestNames) {
      const pIdx = sig.params.findIndex((p) => p.name === pname);
      if (pIdx < 0) continue;
      const argExpr = pIdx === 0 && selfInSig ? recv : call.args[pIdx - (selfInSig ? 1 : 0)]?.expr ?? null;
      if (argExpr === null) continue;
      const path = this.rootPath(argExpr);
      if (path === null) continue;
      const b = this.lookup(path.name);
      if (b === null) continue;
      const destTy = path.fields.length > 0 ? this.placeType(b, path.fields) : b.ty;
      if (!this.isViewTy(destTy)) continue;
      const toks = dests.get(pname) ?? new Set<string>();
      const ltoks = destLoans.get(pname);
      if (toks.size > 0) this.absorbDest(b, toks, call.span, viaContract, null, false, ltoks);
      if (ltoks !== undefined) {
        for (const lt of ltoks) {
          if (!this.bindingMatchesLoan(b, lt)) b.loan.add(lt);
        }
      }
    }
  }

  /**
   * 视图元素容器与堆视图禁令（core/03 §1.3 / §3.1；P-33 Q2-A）：
   * 仅检查具体视图类型（EMPTY_PARAMS）；泛型位 `Vec<T>` / `heap T` 统一由 `decl_check` 在定义处以 `NonView` / `Boxable`（`E0515`）校验，避免双报 `E0203`。
   */
  private checkViewContainer(ty: CoreType | null, span: SourceSpan, _typeParams: ReadonlySet<string> = EMPTY_PARAMS): void {
    // 类型未知时查不了“容器元素不得为视图”（E0203）：经 skip() 记能力缺口，不静默返回（docs/tests/2026-11-10_s2_1b_stage_recheck.md §4，S2.1c T2）
    if (ty === null) { skip("E0203-container", "capability", `${span.file}:${span.startLine}`); return; }
    const isViewTy = (t: CoreType | null) => isView(this.model, t, this.concreteViewScope());
    switch (ty.kind) {
      case "name":
        if (
          (ty.name === "Vec" || ty.name === "SlotBuf" || ty.name === "SlotPut") &&
          ty.args.some((a) => isViewTy(a))
        ) {
          this.err(E0203, span, `${ty.name}<视图类型> 在 MVP 不得构造（视图元素容器 deferred，core/03 §1.3）`);
        }
        if ((ty.name === GC_REF || ty.name === GC_WEAK) && ty.args[0] !== undefined) {
          const inner = ty.args[0];
          const pk = peelNullable(inner);
          if (inner.kind !== "nullable" && pk.kind !== "closure" && !this.isDynTy(pk) && isViewTy(inner)) {
            this.err(E0203, span, "视图不得驻留托管堆上（gc 视图禁构造）");
            return;
          }
        }
        for (const a of ty.args) this.checkViewContainer(a, span, EMPTY_PARAMS);
        return;
      case "star": {
        // S1.3：star{closure} 即 `heap fn`、star{dyn} 即 `heap dyn`——擦除载体（拥有位），非借用视图
        const pk = peelNullable(ty.inner);
        // 台账 D89 后半：`heap T?`（直接内层是 `T?`）已按 E0304 拒绝，不再因为内层的视图性多报一个不相干的 E0203（`heap str?`、内层是含视图的结构体）
        if (ty.inner.kind === "nullable") return;
        if (pk.kind !== "closure" && !this.isDynTy(pk) && isViewTy(ty.inner)) {
          this.err(E0203, span, "视图不得驻留堆上（heap 视图禁构造）");
        }
        return;
      }
      case "nullable":
        this.checkViewContainer(ty.inner, span, EMPTY_PARAMS);
        return;
      default:
        return;
    }
  }

  private noteMoved(path: Place, span: SourceSpan): void {
    const b = this.lookup(path.name);
    if (b !== null && b.state === "moved") {
      this.err(E0201, span, `绑定 ${path.name} 已移交，不能再使用`);
    } else if (b !== null && this.partialMoved(b, path.fields)) {
      this.err(E0201, span, `${path.name} 的字段已移出，不能再整体使用该路径（部分移出，core/02 §3.4 第 5 条）`);
    }
  }

  /** 路径与已移出字段相交：路径本身或其前缀已移出，或路径是已移出字段的宿主（整体使用）。 */
  private partialMoved(b: Binding, fields: readonly string[]): boolean {
    if (b.movedFields === undefined || b.movedFields.size === 0) return false;
    const key = fields.join(".");
    for (const m of b.movedFields) {
      if (key === "" || key === m || key.startsWith(`${m}.`) || m.startsWith(`${key}.`)) return true;
    }
    return false;
  }

  private copyPlace(e: BcExpr): void {
    const path = this.rootPath(e);
    if (path === null) {
      this.checkExpr(e);
      return;
    }
    this.notePlaceFailEdges(e);
    const b = this.lookup(path.name);
    if (b === null) return;
    if (b.state === "moved") {
      this.err(E0201, e.span, `绑定 ${this.bindLabel(path.name, b.isStatic)} 已移交，不能再复制`);
      return;
    }
    if (this.partialMoved(b, path.fields)) {
      this.err(E0201, e.span, `${this.bindLabel(path.name, b.isStatic)} 的字段已移出，不能再读取该路径（部分移出）`);
      return;
    }
    this.exclusivePlace(e, e.span); // C3.3 M5：mut dyn 独占借用期禁只读复制（E0106）
    const ty = this.tyOf(e);
    // 位置类型解析不到就判不了 unique 移动（E0211）：经 skip() 记能力缺口，不静默返回（docs/tests/2026-11-10_s2_1b_stage_recheck.md §4，S2.1c T2）
    if (ty === null) { skip("E0211-copy", "capability", `${e.span.file}:${e.span.startLine}`); return; }
    if (this.heapUnbox(e)) return; // D97：隐式脱壳已在叶子上报 E0216
    if (this.classify(ty) === "unique") {
      const label = this.bindLabel(path.name, b.isStatic);
      const where0 = path.fields.length > 0 ? `${label}.${path.fields.join(".")}` : label;
      const where = e.kind === "deref" ? `*${where0}` : where0; // P-28：显式解引用的整值读取
      if (this.gcCrossesEdge(e)) {
        this.err(E0208, e.span, `不能经共享托管路径按值读出 UniqueMove 值 ${where}（core/02 §2.3.1 第 4 条）`);
      } else {
        this.err(E0211, e.span, `不能隐式复制 ${where}。UniqueMove 需要 own${e.kind === "deref" ? "（拆盒写 own *p；只读借用直接传 foo(*p)）" : ""}`);
      }
    }
  }

  /** 被拆字段的那个结构体。`b.ptr` 看 b，`b.inner.ptr` 看 inner。 */
  private tornTypeName(b: Binding, fields: readonly string[]): string | null {
    if (fields.length === 0 || b.ty === null) return null;
    let ty: CoreType | null = b.ty;
    for (const f of fields.slice(0, -1)) {
      if (ty === null) return null;
      ty = this.fieldType(ty, f);
    }
    if (ty === null) return null;
    return named(autoDeref(ty));
  }

  private ownPlace(e: BcExpr): void {
    let cur = e;
    while (cur.kind === "own") cur = cur.inner;
    // P-28：`own *e`——guard（`borrow T` / `borrow(mut) T`）只持表项的借用锁，不拥有表内对象，`own *g` 会把对象移出句柄表：E0211
    // （与经 guard 调 own self 方法同口径，core/02 §2.5 第 7 条）；更新整值请写 `*g = rhs`。`heap T` 才是消费式拆盒，走下面的拥有绑定判定
    if (cur.kind === "deref") {
      const ot = this.tyOf(cur.inner);
      if (ot !== null && ot.kind === "name" && (ot.name === GUARD_READ || ot.name === GUARD_MUT)) {
        this.err(E0211, cur.span, "guard 不拥有表项对象（只持借用锁），own *g 会把对象移出句柄表；更新整值请写 *g = rhs（core/02 §2.5 第 7 条）");
        return;
      }
      // S2.4-1 Q2（core/02 §2.3.1 第 3 条）：`own *g`（含 `for own x in own *g`、模式载荷标 `own`）报 E0208
      if (isStrongGcCore(ot)) {
        this.err(E0208, cur.span, "不能对共享托管引用 `*g` 执行 `own` 拆盒移出（共享宿主不可拆盒，core/02 §2.3.1）");
        return;
      }
    }
    // S2.4-1 E0208（next/03 §9 第 5 条）：`own` 的操作数路径经过 `gc` 引用且为字段/下标投影，在 !b.owned 之前优先报 E0208
    if (this.hasProjection(cur) && this.gcCrossesEdge(cur)) {
      this.err(E0208, cur.span, "不能从经 `gc` 路径到达的共享宿主单独 `own` 移出字段或元素（next/03 §9 第 5 条）");
      return;
    }
    const path = this.rootPath(cur);
    if (path === null) {
      this.checkExpr(cur);
      return;
    }
    this.notePlaceFailEdges(cur);
    const b = this.lookup(path.name);
    if (b === null) return;
    if (b.state === "moved") {
      this.err(E0201, cur.span, `绑定 ${this.bindLabel(path.name, b.isStatic)} 已移交，不能再 own`);
      return;
    }
    if (!b.owned) {
      const label = this.bindLabel(path.name, b.isStatic);
      this.err(E0211, cur.span, b.deferredOwn === true
        ? `绑定 ${label} 在守卫 / && 右侧里只是借用，没有可移交的所有权：own 绑定要等该臂被选中（整个条件为真）之后才移出（core/02 §4.3）`
        : `绑定 ${label} 只是借用，没有可移交的所有权`);
      return;
    }
    // E0219：drop 钩子里禁整体消费 self（core/02 §3.4 第 5 条；字段级拆出属 E0214 豁免）
    if (this.inDrop && path.name === "self" && isWhole(path)) {
      this.err(E0219, cur.span, "drop 钩子里不能整体消费 self");
      return;
    }
    // C3.3：冻结位置禁 own（core/03 §3.2、core/02 §4.1）
    if (this.frozenHit(b, path.fields, path.indexed) !== null || this.stmtHookBlocks(b)) {
      this.err(E0202, cur.span, `位置 ${path.name} 被冻结，冻结期禁 own`);
      return;
    }
    // 主柄位置锁（next/05 §3.5 第 3 条）：存活的 guard 锁着该路径或它的持有前缀时，`own` 移交与 `drop` 必然销毁或移走主柄
    const lockedBy = this.guardLockHit(b, path.fields);
    if (lockedBy !== null) {
      this.err(E0202, cur.span, `位置 ${path.name}${path.fields.length > 0 ? "." + path.fields.join(".") : ""} 被存活的 guard ${lockedBy} 锁定（主柄位置锁 / rcheck 围栏锁），guard 存活期间禁 own 移交 / drop（next/05 §3.5、§4.2）`);
      return;
    }
    // S2.3-1a：同一函数内派生借用存活期间 drop / own 域所有者 `BumpArena` 或其任意持有前缀（如 `drop h`、`own h`）→ E0202（next/04 §4.2）
    if (!path.indexed) {
      const arenaLockedBy = this.arenaDomainLockHit(b, path.fields);
      if (arenaLockedBy !== null) {
        this.err(E0202, cur.span, `位置 ${path.name}${path.fields.length > 0 ? "." + path.fields.join(".") : ""} 仍有存活的 arena 派生借用 ${arenaLockedBy}，派生借用存活期间禁 drop / own 销毁所属 BumpArena（next/04 §4.2）`);
        return;
      }
    }
    if (this.hasProjection(cur)) {
      // 宿主类型含 deferred 构造器（gc / shared / raw，CoreType 记 unknown）：字段移出的规则归各域（如 next/03 §9 第 5 条
      // 的 E0208），未放开前按 gated 免报（core/01 §1.4 第 5 条例外；与 E0221 的未知片段同口径）
      if (deferredIn(b.ty)) {
        const owner = exactGatedOwnerOfTypeExpr(cur.src?.ty) ?? "S2.4–S4.1";
        skip("E0214", "gated", `${cur.span.file}:${cur.span.startLine} [${owner}：延期存储域宿主的字段移出，随对应切片放开补类型]`);
        return;
      }
      const dropName = this.tornTypeName(b, path.fields);
      const inside = this.inDrop && dropName === this.selfType;
      const tornTy = this.tyOf(cur);
      if (tornTy !== null && hasCustomDrop(this.model, tornTy) && !inside) {
        this.err(E0214, cur.span, `不能从 ${path.name} 拆出字段。该类型有自定义 drop`);
      } else if (!inside && this.classify(this.tyOf(cur)) === "unique") {
        // S1.6 B1（core/02 §3.2–§3.3 F1）：结构性活位置禁止单独 own，全类型生效；只约束 UniqueMove 位置
        this.err(E0214, cur.span, `不能单独移出 ${path.name} 的结构性位置：移出后留下类型层面不可表示的空洞。请整体 own 宿主，或改用 T? 字段配合 .take()`);
      }
      // 字段级 own 不把根标成 Moved：合法形态只剩 drop 钩子内拆字段与非 UniqueMove 位置。
      if (inside) {
        if (this.partialMoved(b, path.fields)) {
          this.err(E0201, cur.span, `${path.name}.${path.fields.join(".")} 已移出，不能再 own`);
        } else if (this.classify(this.tyOf(cur)) !== "trivial") {
          (b.movedFields ??= new Set()).add(path.fields.join("."));
        }
      }
      return;
    }
    if (b.storage === "trivial") return;
    this.markMoved(b);
  }

  private alreadyMoved(e: BcExpr): boolean {
    const path = this.rootPath(e);
    if (path === null) return false;
    const b = this.lookup(path.name);
    return b !== null && (b.state === "moved" || this.partialMoved(b, path.fields));
  }

  /** 按身份解析来源令牌对应的绑定：带 `@seq` 的令牌精确匹配 `(name, seq)`（防闭包同名形参遮蔽串号，D233 验收 H10/H12/H14），无序旧令牌仅对形参回退按名查找 */
  private lookupTokenBinding(inf: { readonly kind: string; readonly name: string; readonly seq: number }): Binding | null {
    if (inf.seq >= 0) return this.bindingAt(inf.name, inf.seq);
    return inf.kind === "local" ? null : this.lookupParam(inf.name);
  }

  private lookupParam(name: string): Binding | null {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const frame = this.stack[i];
      for (let j = frame.length - 1; j >= 0; j--) {
        const b = frame[j]!;
        if (b.name === name && b.isParam) return b;
      }
    }
    return null;
  }

  private isReadGuardTy(ty: CoreType | null): boolean {
    if (ty === null) return false;
    const t = peelNullable(ty);
    return t.kind === "name" && t.name === GUARD_READ;
  }

  /**
   * 位置可写性的唯一判定入口（core/02 §3.5、next/05 §4.1、P-38）：
   * 统一承接赋值、PlaceCall 后置路径、`mut` 实参、`mut self` 接收者（含 `@operator("[]=")`）、`mut dyn` 擦除与 `mut` 闭包捕获。
   * P-38：`[]T` 恒只读禁写元素；`mut []T` 允许经 `val`/`var` 绑定直接写元素或取单元素 `mut`（整绑定重绑/整体 `mut` 交出仍需 `var`/`mut`）。
   * 返回 null 表示可写，否则返回 E0106 诊断文案。
   */
  private placeWriteError(
    target:
      | { readonly kind: "assign"; readonly stmt: Extract<BcStmt, { kind: "assign" }> }
      | { readonly kind: "placeCall"; readonly placeCall: NonNullable<Extract<BcStmt, { kind: "assign" }>["placeCall"]> }
      | { readonly kind: "mut_use"; readonly expr: BcExpr; readonly fallback: string; readonly mutSelfRecv?: boolean },
  ): string | null {
    if (target.kind === "placeCall") {
      // FC-6：检查 `h.get_mut()?.s[0] = v` / `s.get_mut()?[0] = v` 经写 guard 之后的后置路径是否穿透只读切片/只读视图或只读 guard
      const rt = this.tyOf(target.placeCall.recv);
      const peeled = rt !== null ? peelNullable(rt) : null;
      let ty: CoreType | null =
        peeled !== null && peeled.kind === "name" && (peeled.name === HANDLE_OWN || peeled.name === HANDLE_WEAK || peeled.name === ARENA_MUT)
          ? (peeled.args[0] ?? null)
          : peeled !== null && peeled.kind === "name" && peeled.name === ARENA_MUT_SLICE
            ? { kind: "slice", mutable: true, elem: peeled.args[0] ?? { kind: "unknown" } }
            : null;
      const after = target.placeCall.afterPath;
      for (let i = 0; i < after.length; i++) {
        if (this.isReadGuardTy(ty)) return "不能经只读 guard 写入（写要 borrow(mut) T，next/05 §4.1）";
        if (ty !== null) {
          const pk = peelNullable(ty);
          if (pk.kind === "slice" && pk.mutable !== true) {
            return "只读切片 `[]T` 不可写元素；请改用 `mut []T`（或 `.as_mut_slice()`）";
          }
          if (i > 0 && this.pureViewTy(ty) && !isExclusiveViewCore(ty)) {
            return "不能经只读视图字段写入（视图类型默认只读，core/02 §3.5）";
          }
        }
        const seg = after[i]!;
        ty = ty === null ? null : seg.kind === "field" ? this.fieldType(ty, seg.name) : elemType(ty);
      }
      return null;
    }

    let base: string;
    let steps: readonly ({ readonly kind: "field"; readonly name: string } | { readonly kind: "index" })[];
    let indexed: boolean;
    let deref: boolean;
    if (target.kind === "assign") {
      base = target.stmt.base;
      steps = target.stmt.path;
      indexed = target.stmt.indexed;
      deref = target.stmt.deref === true;
    } else {
      const collected: ({ readonly kind: "field"; readonly name: string } | { readonly kind: "index" })[] = [];
      let idxSeen = false;
      let derefSeen = false;
      let cur = target.expr;
      for (;;) {
        if (cur.kind === "field") {
          collected.unshift({ kind: "field", name: cur.name });
          cur = cur.target;
        } else if (cur.kind === "index") {
          const ix = cur.index.kind === "seq" && cur.index.exprs.length === 1 ? cur.index.exprs[0]! : cur.index;
          const isRange = ix.kind === "struct" && (ix.typeName === "Range" || ix.typeName === "RangeInclusive");
          if (!isRange) {
            collected.unshift({ kind: "index" });
            idxSeen = true;
          }
          cur = cur.target;
        } else if (cur.kind === "unwrap") {
          cur = cur.inner;
        } else if (cur.kind === "deref") {
          derefSeen = true;
          cur = cur.inner;
        } else break;
      }
      if (
        target.mutSelfRecv === true &&
        cur.kind === "call" &&
        cur.callee.kind === "field" &&
        cur.callee.name === "get_mut" &&
        cur.args.length === 0
      ) {
        const rt = this.tyOf(cur.callee.target);
        const peeled = rt !== null ? peelNullable(rt) : null;
        if (peeled !== null && peeled.kind === "name") {
          if (peeled.name === ARENA_READ || peeled.name === ARENA_SLICE || peeled.name === ARENA_STR) {
            return null;
          }
          let ty: CoreType | null = null;
          let startIdx = 0;
          if (peeled.name === HANDLE_OWN || peeled.name === HANDLE_WEAK || peeled.name === ARENA_MUT) {
            ty = peeled.args[0] ?? null;
          } else if (peeled.name === ARENA_MUT_SLICE && collected.length > 0 && collected[0]!.kind === "index") {
            ty = peeled.args[0] ?? null;
            startIdx = 1;
          } else {
            return target.fallback;
          }
          for (let i = startIdx; i < collected.length; i++) {
            if (this.isReadGuardTy(ty)) {
              return "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
            }
            if (i > startIdx && ty === null) {
              return "临时 get_mut()? 投影路径中间段类型推不出，无法确认是否经过只读视图，按保守只读拒绝";
            }
            if (ty !== null) {
              const pk = peelNullable(ty);
              if (pk.kind === "slice" && pk.mutable !== true) {
                return "只读切片 `[]T` 不可写元素；请改用 `mut []T`（或 `.as_mut_slice()`）";
              }
              if (i > startIdx && this.pureViewTy(ty) && !isExclusiveViewCore(ty)) {
                return "不能经只读视图字段写入（视图类型默认只读，core/02 §3.5）";
              }
            }
            const seg = collected[i]!;
            if (ty === null) {
              return "临时 get_mut()? 接收者类型推不出，无法确认投影路径是否可写，按保守只读拒绝";
            }
            if (seg.kind === "field") {
              ty = this.fieldType(ty, seg.name);
            } else {
              const et = elemType(ty);
              if (et !== null) {
                ty = et;
              } else {
                const baseTy = autoDeref(ty);
                const opGet = selectOperator(this.model, baseTy, "[]", 2);
                if (opGet !== null) {
                  if (selectOperator(this.model, baseTy, "[]=", 3) === null) return null;
                  ty = opGet.ms.sig.ret;
                } else {
                  ty = null;
                }
              }
            }
          }
          if (this.isReadGuardTy(ty)) {
            return "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
          }
          return null;
        }
      }
      if (cur.kind !== "ident" && cur.kind !== "self") return target.fallback;
      base = cur.kind === "self" ? "self" : cur.name;
      steps = collected;
      indexed = idxSeen;
      deref = derefSeen;
    }

    const b = this.lookup(base);
    // FC-1：未解析到当前作用域绑定时失败关闭，不静默放行
    if (b === null) {
      return target.kind === "assign" ? `不能给未知或只读绑定 ${base} 赋值` : target.fallback;
    }
    // 整绑定重绑（`l = other`、`g = other`、`m = other`）只改局部槽本身，不经视图写底层数据
    const isWholeAssign = target.kind === "assign" && steps.length === 0 && !indexed && !deref;
    // 路径是否穿过 `arena` 胖指针间接或穿过 `mut []T` 写元素（`val m: mut []T` 写 `m[i] = v`、`val t: (mut []T, ...)` 写 `t.p0[i] = v` 均合法，但整绑定重绑 `m = ...` 与整体传 `mut m` 仍要求 `var`/`mut`）
    let pathThroughArena = !isWholeAssign && isArenaPtrType(b.ty);
    let pathThroughMutSlice = false;
    if (!isWholeAssign && steps.length > 0) {
      let probeTy: CoreType | null = b.ty;
      for (let i = 0; i < steps.length; i++) {
        if (probeTy === null) break;
        if (isArenaPtrType(probeTy)) pathThroughArena = true;
        const pk = peelNullable(probeTy);
        const seg = steps[i]!;
        if (pk.kind === "slice" && pk.mutable === true && seg.kind === "index") {
          pathThroughMutSlice = true;
        }
        probeTy = seg.kind === "field" ? this.fieldType(probeTy, seg.name) : elemType(probeTy);
      }
      if (!pathThroughArena && (deref || (target.kind === "mut_use" && target.mutSelfRecv === true)) && isArenaPtrType(probeTy)) {
        pathThroughArena = true;
      }
    }
    const arenaMutWritable = !isWholeAssign && (b.arenaMutObj === true || pathThroughArena);
    const pathThroughGc = pathCrossesGcEdge(
      b.ty,
      steps,
      deref,
      target.kind === "mut_use" && target.mutSelfRecv === true,
      isWholeAssign,
      (t, f) => this.fieldType(t, f),
      elemType,
    );
    // P-38 Q2=A：优先给出只读切片 `[]T` 不可写元素的精准诊断（即便绑定本身是 `val r: []T`）
    if (!isWholeAssign && steps.length > 0 && b.ty !== null) {
      const bPeeled = peelNullable(b.ty);
      if (bPeeled.kind === "slice" && bPeeled.mutable !== true && steps[0]!.kind === "index") {
        return `只读切片 \`[]T\` 不可写元素（绑定 ${base} 是只读视图 \`[]T\`）；请改用 \`mut []T\`（或对数组/Vec 调用 \`.as_mut_slice()\`）`;
      }
    }
    if (!b.mutable && !arenaMutWritable && !pathThroughGc && !pathThroughMutSlice) {
      return target.kind === "assign" ? `不能给只读绑定 ${this.bindLabel(base, b.isStatic)} 赋值` : target.fallback;
    }
    if (isWholeAssign) return null;

    if (this.isReadGuardTy(b.ty)) {
      return target.kind === "assign"
        ? `不能经只读 guard ${base} 写字段（写要 borrow(mut) T，next/05 §4.1）`
        : "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
    }

    // 逐段扫描投影路径：检查只读 guard、只读切片 `[]T` 与只读视图字段
    let ty: CoreType | null = b.ty;
    for (let i = 0; i < steps.length; i++) {
      if (this.isReadGuardTy(ty)) {
        return target.kind === "assign"
          ? `不能经只读 guard ${base} 写字段（写要 borrow(mut) T，next/05 §4.1）`
          : "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
      }
      if (ty === null) {
        return i > 0
          ? `位置 ${base} 的路径中间段类型推不出，无法确认是否经过只读视图，按保守只读拒绝`
          : `位置 ${base} 的类型推不出，无法确认投影路径是否可写，按保守只读拒绝`;
      }
      const pk = peelNullable(ty);
      const seg = steps[i]!;
      if (pk.kind === "slice" && pk.mutable !== true && seg.kind === "index") {
        return `只读切片 \`[]T\` 不可写元素（经 ${base} 到达只读视图 \`[]T\`）；请改用 \`mut []T\`（或对数组/Vec 调用 \`.as_mut_slice()\`）`;
      }
      if (i > 0 && this.pureViewTy(ty) && !isExclusiveViewCore(ty)) {
        return `不能经复合值 ${base} 中的只读视图字段写入（视图类型默认只读，core/02 §3.5）`;
      }
      if (seg.kind === "field") {
        ty = this.fieldType(ty, seg.name);
      } else {
        const et = elemType(ty);
        if (et !== null) {
          ty = et;
        } else {
          const baseTy = autoDeref(ty);
          const opGet = selectOperator(this.model, baseTy, "[]", 2);
          if (opGet !== null) {
            if (selectOperator(this.model, baseTy, "[]=", 3) === null) return null;
            ty = opGet.ms.sig.ret;
          } else {
            ty = null;
          }
        }
      }
    }
    if (this.isReadGuardTy(ty) && (target.kind === "mut_use" || deref)) {
      return target.kind === "assign"
        ? `不能经只读 guard ${base} 写字段（写要 borrow(mut) T，next/05 §4.1）`
        : "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
    }
    if (target.kind === "mut_use" && steps.length > 0 && ty !== null && this.pureViewTy(ty) && !isExclusiveViewCore(ty)) {
      return `不能把复合值 ${base} 中的只读视图字段作为 mut 交出（视图路径默认只读，core/02 §3.5、S4 选项 a）`;
    }
    return null;
  }

  /** 位置可写性检查薄包装：不可写即发 E0106 并返回 false */
  private checkPlaceWritable(
    target:
      | { readonly kind: "assign"; readonly stmt: Extract<BcStmt, { kind: "assign" }> }
      | { readonly kind: "placeCall"; readonly placeCall: NonNullable<Extract<BcStmt, { kind: "assign" }>["placeCall"]> }
      | { readonly kind: "mut_use"; readonly expr: BcExpr; readonly fallback: string; readonly mutSelfRecv?: boolean },
    span: SourceSpan,
  ): boolean {
    const err = this.placeWriteError(target);
    if (err === null) return true;
    // AF1（P-38）：对 `Vec` / `[N]T` 的 `.as_slice()` 直接作 `mut` 实参或 `mut self` 接收者时，给出改用 `.as_mut_slice()` 的定向建议
    const recipe =
      target.kind === "mut_use" && this.isBuiltinAsSliceCall(target.expr)
        ? "as_slice() 返回只读切片 `[]T`；如需可写切片请改用 `.as_mut_slice()`（产出 `mut []T`），并把形参改为 `mut []T`。"
        : undefined;
    this.err(E0106, span, err, recipe);
    return false;
  }

  private effective(arg: BcArg): { mode: ParamMode; expr: BcExpr } {
    let mode = arg.mode;
    let expr = arg.expr;
    if (expr.kind === "own" && mode !== "mut") {
      mode = "own";
      while (expr.kind === "own") expr = expr.inner;
    }
    return { mode, expr };
  }

  /**
   * P-38 规则 3 #7 / #8 实参检查：
   * - `needCallsiteMut`：仅当形参带 `mut` 模式，或形参为 `mut dyn` 且实参是非独占位置（隐式擦除 `ToDyn(mut: true)`）时要求调用点写 `mut`；
   * - `needExclusive`：形参带 `mut` 模式，或形参类型为 `IsExclusiveView`（`mut []T` / `mut dyn` / 含它们的元组或可空）时须做独占预约与冻结检查。
   */
  private checkArg(arg: BcArg, param: FnSig["params"][number]): void {
    this.noteErasure(arg.expr);
    if (arg.mode === "mut" && arg.expr.kind === "own") {
      this.err(E0211, arg.span, "同一个实参不能既写 mut 又写 own");
      return;
    }
    const eff = this.effective(arg);
    const nested = (): void => {
      if (this.rootPath(eff.expr) === null) this.checkExpr(eff.expr);
    };
    const readArg = (): void => {
      if (this.reserveConflict(eff.expr, "read", arg.span)) return;
      this.checkExpr(eff.expr, "value", param.ty);
      this.reserveOriginRoots(eff.expr);
      this.reserveAdd(eff.expr, "read");
    };
    const exclusiveViewArg = (): void => {
      const isNullLit = eff.expr.kind === "literal" && eff.expr.lit === "null";
      if (isNullLit) {
        this.checkExpr(eff.expr);
        return;
      }
      if (this.alreadyMoved(eff.expr)) {
        this.err(E0201, arg.span, "实参已移交");
        return;
      }
      if (this.reserveConflict(eff.expr, "mut", arg.span)) return;
      if (this.rootPath(eff.expr) !== null) {
        this.notePlaceFailEdges(eff.expr);
        if (this.checkFrozen(eff.expr, arg.span, "独占视图传参")) return;
      } else {
        this.checkExpr(eff.expr, "value", param.ty);
      }
      this.reserveAdd(eff.expr, "mut");
    };
    if (param.mode === "own") {
      if (eff.mode !== "mut" && !this.ownMoves(eff.expr)) {
        if (eff.mode === "own") this.redundantOwn(eff.expr, arg.span);
        this.noteGuardOwnArg(eff.expr, arg.span);
        if (isExclusiveViewCore(param.ty)) exclusiveViewArg();
        else readArg();
        this.claimTemp(eff.expr);
        return;
      }
      if (eff.mode !== "own") {
        if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
        else this.err(E0211, arg.span, `调用 own 形参 ${param.name} 必须写 own`);
        nested();
        return;
      }
      this.ownHitsReserve(eff.expr, arg.span);
      this.noteGuardOwnArg(eff.expr, arg.span);
      this.ownPlace(eff.expr);
      this.claimTemp(eff.expr);
      this.reserveOriginRoots(eff.expr);
      return;
    }
    if (eff.mode === "own") {
      if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
      else this.err(E0211, arg.span, "own 实参不能传给非 own 形参");
      nested();
      return;
    }
    const argTy = this.tyOf(eff.expr);
    const isNullLit = eff.expr.kind === "literal" && eff.expr.lit === "null";
    const paramIsExcl = isExclusiveViewCore(param.ty);
    const argIsExcl = isExclusiveViewCore(argTy);
    const paramIsMutDyn = param.ty !== null && this.isMutDynTy(peelNullable(param.ty));
    const needCallsiteMut = param.mode === "mut" || (paramIsMutDyn && !argIsExcl && !isNullLit);
    if (needCallsiteMut) {
      if (this.toDyn(eff.expr) !== null && this.gcInvolves(eff.expr)) {
        this.errGcView(arg.span, "禁止将 `gc` 托管对象或经 `gc` 路径到达的位置擦除为栈 `dyn` / `mut dyn`（请改用 `gc dyn Trait`，next/01 §2.1、G-43）");
        return;
      }
      if (this.alreadyMoved(eff.expr)) {
        this.err(E0201, arg.span, "实参已移交");
        return;
      }
      if (eff.mode !== "mut") {
        this.err(E0106, arg.span, `调用 mut 形参 ${param.name} 必须写 mut`);
        nested();
        return;
      }
      if (!this.checkPlaceWritable({ kind: "mut_use", expr: eff.expr, fallback: "mut 实参必须是 var 或 mut 形参" }, arg.span)) {
        return;
      }
      if (this.reserveConflict(eff.expr, "mut", arg.span)) return;
      if (this.checkFrozen(eff.expr, arg.span, "mut 出借")) return;
      this.reserveAdd(eff.expr, "mut");
      return;
    }
    if (paramIsExcl) {
      if (eff.mode === "mut") {
        if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
        else {
          this.err(
            E0106,
            arg.span,
            `形参 ${param.name} 接收独占视图值（${paramIsMutDyn ? "mut dyn" : "mut []T"}），调用处请直接传值，不要加 \`mut\`（需要被调方重绑切片头时才将形参改为 \`mut ${param.name}\`）`,
          );
        }
        return;
      }
      exclusiveViewArg();
      return;
    }
    if (eff.mode === "mut") {
      if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
      else this.err(E0106, arg.span, "只读形参不能传 mut");
      return;
    }
    readArg();
  }

  private evalSiblings(
    slots: readonly { expr: BcExpr; mode?: ParamMode; span?: SourceSpan; destTy?: CoreType | null }[],
  ): void {
    const saved = this.callReserve;
    this.callReserve = { entries: [], parent: saved };
    for (const slot of slots) {
      let cur = slot.expr;
      let owned = slot.mode === "own";
      while (cur.kind === "own") {
        owned = true;
        cur = cur.inner;
      }
      const span = slot.span ?? cur.span;
      const destTy = slot.destTy ?? null;
      const isExcl = isExclusiveViewCore(destTy ?? this.tyOf(cur));
      if (owned && this.redundantOwn(cur, slot.span ?? slot.expr.span)) {
        if (isExcl) {
          if (!this.reserveConflict(cur, "mut", span)) {
            this.consumeInit(cur, false, destTy);
            this.reserveAdd(cur, "mut");
          }
        } else {
          if (!this.reserveConflict(cur, "read", span)) {
            this.consumeInit(cur, false, destTy);
            this.reserveOriginRoots(cur);
          }
        }
        continue;
      }
      if (owned) {
        if (!this.reserveConflict(cur, "own", span)) this.ownHitsMutReserve(cur, span);
        this.ownPlace(cur);
        this.reserveOriginRoots(cur);
        continue;
      }
      // P-38 规则 3 #6：元组/构造同级分量中，独占视图分量按 `"mut"` 预约，其余视图分量按 `"read"` 预约（规则 0 统一祖先冲突原则）
      if (isExcl) {
        if (!this.reserveConflict(slot.expr, "mut", span)) {
          this.consumeInit(slot.expr, false, destTy);
          this.reserveAdd(slot.expr, "mut");
        }
        continue;
      }
      if (!this.provenNonViewExpr(slot.expr) && this.reserveConflict(slot.expr, "read", span)) continue;
      this.consumeInit(slot.expr, false, destTy);
      this.reserveOriginRoots(slot.expr);
    }
    this.callReserve = saved;
  }

  private zipArgs(args: readonly BcArg[], params: readonly FnSig["params"][number][]): void {
    for (let i = 0; i < args.length; i++) {
      const param = params[i];
      if (param === undefined) this.checkExpr(args[i].expr);
      else this.checkArg(args[i], param);
    }
  }

  /**
   * 经 guard 访问的写权限判定（next/05 §4.1，S2.2-1 返工 M1）——字段写入与方法接收者共用这一处：沿位置路径找 guard，
   * 路径上任何一个只读 guard `borrow T` 都不许写（"read"）；只有写 guard `borrow(mut) T` 时写权限随绑定（"mut"，调用方再查绑定可变性）；
   * 路径上没有 guard 返回 null。`includeTail`：位置自身的类型也算（方法接收者本身是 guard：方法作用在它指向的对象上）；字段写入的位置自身是字段，不算
   */
  private guardAccess(e: BcExpr, includeTail: boolean): "read" | "mut" | null {
    let kind: "read" | "mut" | null = null;
    const note = (ty: CoreType | null): void => {
      if (ty === null || ty.kind !== "name") return;
      if (ty.name === GUARD_READ) kind = "read";
      else if (ty.name === GUARD_MUT && kind === null) kind = "mut";
    };
    const path = this.rootPath(e);
    if (path === null) {
      let cur: BcExpr = e;
      if (includeTail) note(this.tyOf(cur));
      for (;;) {
        if (cur.kind === "field" || cur.kind === "index") {
          cur = cur.target;
          note(this.tyOf(cur));
        } else if (cur.kind === "unwrap" || cur.kind === "deref") {
          cur = cur.inner;
          note(this.tyOf(cur));
        } else break;
      }
      return kind;
    }
    const b = this.lookup(path.name);
    let ty: CoreType | null = b?.ty ?? null;
    for (const f of path.fields) {
      note(ty);
      ty = ty === null ? null : this.fieldType(ty, f);
    }
    if (includeTail) note(ty);
    return kind;
  }

  // -------------------------------------------------------------------------
  // S2.2-2：句柄 guard 的来源、主柄位置锁、出块 / 出函数的寿命与逃逸警告（next/05 §3.5、§5.2）
  // -------------------------------------------------------------------------

  /** `a.b.c`（只有标识符 / `self` 与字段，不经下标、解包、调用）的路径；其余返回 null——位置锁只认词法可命名的路径（§3.5 第 2 条） */
  private plainPath(e: BcExpr): Place | null {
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
   * 值 `e` 里的 guard 是从哪里取出来的（`Binding.guardSrc` 的求值）：`P.get()?` / `P.get_mut()?` 的 `P` 是词法可命名的主柄路径 → `owner`；
   * `P.weak().get()?` → `owner-weak`；`rcheck` 围栏取值（转换链有 `RcheckGuard`）→ `fence`；标识符取它绑定时记下的来源；
   * `own x` 透明；结构体 / 分配构造取各字段的并集；其余（弱柄、形参、容器元素、函数返回的 guard）→ `other`
   */
  private guardSources(e: BcExpr): GuardSrc[] {
    const rg = e.src?.coerce?.find((c) => c.kind === "RcheckGuard");
    if (rg !== undefined && rg.kind === "RcheckGuard") {
      // `rcheck` 围栏取出的读 guard：锁住被借的清单根对象（根名由兼容判定记在转换上），存活期内对它的 own / drop / 覆写 / mut 静态报 E0202
      const root = this.lookup(rg.root);
      if (root === null) {
        // FC-1（锁侧）：根名在 decl_check 里已确认是当前作用域的绑定，这里查不到说明两边作用域不一致，是实现缺陷
        throw new Error(`内部错误：围栏 guard 的根 ${rg.root} 在所有权检查器里查不到（${e.span.file}:${e.span.startLine}）`);
      }
      // 所属围栏：由内向外第一个把这个根（同一声明序）列在清单里的围栏；找不到按最严水位处理（FC-1：一切外存 / 交出都判围栏外）
      let fenceSeq = Number.MAX_SAFE_INTEGER;
      for (let k = this.fences.length - 1; k >= 0; k--) {
        if (this.fences[k]!.rootSeqs.get(rg.root) === root.seq) { fenceSeq = this.fences[k]!.startSeq; break; }
      }
      return [{ kind: "fence", name: root.name, seq: root.seq, fields: rg.fields, fenceSeq }];
    }
    const typed = (): GuardSrc[] => (containsGuard(this.model, this.effTyOf(e)) ? [GUARD_OTHER] : []);
    switch (e.kind) {
      case "literal":
      case "opaque":
      case "loop":
        return typed();
      case "own":
        return this.guardSources(e.inner);
      case "ident":
      case "self": {
        const b = this.lookup(e.kind === "self" ? "self" : e.name);
        if (b === null) return [];
        // 绑定上记着的来源优先（闭包变量的类型不含 guard，但值可以装着）
        if (b.guardSrc !== undefined) return [...b.guardSrc];
        return containsGuard(this.model, b.ty) ? [GUARD_OTHER] : [];
      }
      case "field":
        return this.mayCarryGuard(this.effTyOf(e)) ? this.guardSources(e.target) : [];
      case "index":
        if (this.indexOpCall(e) !== null) return typed();
        return this.mayCarryGuard(this.effTyOf(e)) ? this.guardSources(e.target) : [];
      case "struct":
      case "alloc":
        return e.fields.flatMap((f) => this.guardSources(f));
      case "arrlit":
        return [...e.items.flatMap((x) => this.guardSources(x)), ...(e.fill !== null ? this.guardSources(e.fill) : [])];
      case "stackalloc":
        return e.fill !== null && this.mayCarryGuard(this.effTyOf(e)) ? this.guardSources(e.fill) : [];
      case "seq":
        // 元组字面量（没有 `op`）与 `a ?? b` 的值是某个分量；其余算符的结果是新算出的普通值，不是 guard 的来源
        // （返工 m3，语料 E0345-N206：返回值已有类型错误时也不叠 W0201）
        return e.op === undefined || e.op === "??" ? e.exprs.flatMap((x) => this.guardSources(x)) : [];
      case "coalesce":
        // `left ?? return / break / continue`：结果是解包后的 left
        return this.guardSources(e.left);
      case "branch": {
        // 分支值是各臂尾值之一；臂内绑定可能已弹栈，优先取臂作用域内记下的来源。`catch` 成功直落时值是被尝试的表达式
        const arms = e.arms.flatMap((arm) => {
          const t = armTailExpr(arm);
          return t === null ? [] : (this.armOrg.get(t)?.guards ?? this.guardSources(t));
        });
        return e.fallthrough && this.mayCarryGuard(this.effTyOf(e)) ? [...arms, ...this.guardSources(e.cond)] : arms;
      }
      case "closure":
        // 闭包是一等载体：装着它捕获的 guard（结构设计卡 §2.4）
        return e.captures.flatMap((c) => {
          if (c.init !== null) return this.guardSources(c.init);
          return [...(this.lookup(c.name)?.guardSrc ?? [])];
        });
      case "call":
        // 枚举变体构造装着载荷里的 guard；其余调用的结果来源不可词法判定，但经 `own` 交给被调方的围栏 guard 可能被原样返回，
        // 一并算进结果的来源（比设计卡 §2.4 的“只按类型”更保守：`s.slot = idg(own g)`、`return pass(own v[i])` 的存出 / 返回处仍是 E0227）
        if (this.variantPayload(e.callee) !== null) return e.args.flatMap((a) => this.guardSources(a.expr));
        {
          const t = typed();
          if (t.length === 0) return t;
          const ownFence = e.args.filter((a) => a.mode === "own" || a.expr.kind === "own")
            .flatMap((a) => this.guardSources(a.expr)).filter((g) => g.kind === "fence");
          return ownFence.length > 0 ? [...t, ...ownFence] : t;
        }
      case "unwrap": {
        const call = e.inner;
        if (e.await !== true && call.kind === "call" && call.callee.kind === "field" && call.args.length === 0 &&
            (call.callee.name === "get" || call.callee.name === "get_mut")) {
          let recv = call.callee.target;
          let weak = false;
          if (recv.kind === "call" && recv.callee.kind === "field" && recv.callee.name === "weak" && recv.args.length === 0) {
            weak = true;
            recv = recv.callee.target;
          }
          const rt = this.tyOf(recv);
          const path = this.plainPath(recv);
          if (rt !== null && rt.kind === "name" && rt.name === HANDLE_OWN && path !== null) {
            const b = this.lookup(path.name);
            if (b !== null) return [{ kind: weak ? "owner-weak" : "owner", name: b.name, seq: b.seq, fields: path.fields }];
          }
          return [GUARD_OTHER];
        }
        return this.guardSources(e.inner);
      }
      case "unscopedOwn":
        // 值是 bool（is 的结果），不携带 guard
        return [];
      case "deref":
        // P-28：`*g` 取出的是 guard 指向的 T，不是 guard 本身；T 里装着 guard 时才随 e 传递
        return this.mayCarryGuard(this.effTyOf(e)) ? this.guardSources(e.inner) : [];
      default: {
        // FC-2：新增的 BcExpr 变体必须在这里写明来源规则
        const _exhaustive: never = e;
        return _exhaustive;
      }
    }
  }

  /**
   * 有效类型：转换之后的类型（结构设计卡 §2.4）。`tyOf` 读的是转换前的 `ty`，围栏取值 `v[i]` 在那里是 `T`，转换后才是 `borrow T`
   */
  private effTyOf(e: BcExpr): CoreType | null {
    const co = e.src?.coerce;
    if (co !== undefined && co.length > 0) {
      const rg = co.find((c) => c.kind === "RcheckGuard");
      return toCoreType(rg !== undefined ? rg.to : co[co.length - 1]!.to);
    }
    return this.tyOf(e);
  }

  /** 类型能不能装 guard：未知类型保守为能（FC-3）；闭包类型不写捕获清单，值可以装着 guard；其余按类型判 */
  private mayCarryGuard(ty: CoreType | null): boolean {
    if (ty === null || hasUnknown(this.model, ty, this.curTypeParams)) return true;
    if (ty.kind === "closure") return true;
    return containsGuard(this.model, ty);
  }

  /** 位置 `(b, fields)` 上的主柄位置锁：存活的 guard 绑定若经 `owner` 来源取自该路径，且 `fields` 是锁路径的前缀（含相等），返回 guard 名 */
  private guardLockHit(b: Binding, fields: readonly string[], forMut = false, viaIndex = false): string | null {
    for (const frame of this.stack) {
      for (const cand of frame) {
        if (cand.state !== "alive" || cand.guardSrc === undefined) continue;
        for (const src of cand.guardSrc) {
          // 主柄位置锁（`owner`）只拦 own / drop / 覆写（§3.5 第 6 条：`mut` 传递不拦）；围栏锁（`fence`，普通对象通道）连 `mut` 也拦
          // （`mut` 可能搬移缓冲区使 guard 悬垂，next/05 §3.5 第 6 条、§4.2、§6 A-12）
          if (src.kind === "owner" ? forMut || viaIndex : src.kind !== "fence") continue;
          if (src.name !== b.name || src.seq !== b.seq) continue;
          // 围栏锁的粒度是根对象（next/05 §6 条件 4；台账 D110，用户 2026-11-14 裁定按条件 4 取 A）：对根上任何路径的冲突操作都拦
          if (src.kind === "fence") return cand.name;
          if (fields.every((f, i) => src.fields[i] === f)) return cand.name;
        }
      }
    }
    return null;
  }

  /** `.await` 处仍存活的 guard 跨越挂起点留在续体帧里（next/05 §5.2）：W0201（每个 await 点一条，列出名字） */
  private noteAwaitWithGuards(span: SourceSpan): void {
    const alive: string[] = [];
    for (const frame of this.stack) for (const b of frame) {
      if (b.state === "alive" && containsGuard(this.model, b.ty) && b.guardSrc?.some((g) => g.kind === "fence") !== true) alive.push(b.name);
    }
    if (alive.length === 0) return;
    this.warnGuard(span, `guard ${[...new Set(alive)].join("、")} 跨越 .await 存活于续体帧：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")`);
  }

  /** 带着句柄 guard 的值经 `own` 实参交给被调函数（next/05 §5.2）：被调方把它存到哪里调用方看不到，W0201（`@safe` 消警）；围栏 guard 归 E0227（decl_check） */
  private noteGuardOwnArg(e: BcExpr, span: SourceSpan): void {
    // 围栏 guard（含装着它的值）经 own 交给被调方：E0227，`@safe` 不豁免（next/05 §5.2，结构设计卡 §2.6 第 3 行）
    if (this.guardSources(e).some((s) => s.kind === "fence")) {
      this.err(E0227, span, "`rcheck` 围栏内取出的 guard 不能经 `own` 实参交给被调函数（被调方把它存到哪里调用方看不到，等于带出围栏；`@safe` 不豁免；只读传参不受影响，next/05 §5.2）");
      return;
    }
    if (!containsGuard(this.model, this.effTyOf(e))) return;
    this.warnGuard(span, "guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe(\"申明寿命为什么安全\")");
  }

  /** 臂 / 块尾值的 guard 来源，在臂内绑定还没弹栈时算好（与 `armOrg` 的来源令牌同一时机、同一张表） */
  private tailGuards(e: BcExpr): GuardSrc[] {
    return this.guardSources(e);
  }

  private warnGuard(span: SourceSpan, message: string): void {
    this.err(W0201, span, message);
  }

  /**
   * 值 `value` 离开当前位置：`toRet` = 经 `return`；否则是块尾值，`scopeStart` 是该块入口的声明序水位（块内局部的 `seq` ≥ 它）。
   * 含 guard 的值，按来源判：
   * - 来自局部主柄（`owner` / `owner-weak`，根是本函数的非形参局部，块尾时还要根声明在这个块内）→ **E0202**（P20-R5：主柄在出口先于 guard 死亡）；
   * - 经 `return` 带出、且来源不是 `rcheck`（那是 E0227）→ **W0201**（`@safe("…")` 消警）
   */
  private guardFlowOut(value: BcExpr, span: SourceSpan, toRet: boolean, scopeStart: number, known?: readonly GuardSrc[]): void {
    if (!containsGuard(this.model, this.tyOf(value))) return;
    const srcs = known ?? this.guardSources(value);
    for (const src of srcs) {
      if (src.kind !== "owner" && src.kind !== "owner-weak") continue;
      // 根已不在栈上 = 声明在已弹栈的内层块里，此刻已析构；仍在栈上时：形参不算（走 §2.2 Deferred，W0201），块尾时根还得声明在这个块内
      const root = this.bindingAt(src.name, src.seq);
      if (root !== null && root.isParam) continue;
      if (root !== null && !toRet && src.seq < scopeStart) continue;
      const path = src.fields.length > 0 ? `${src.name}.${src.fields.join(".")}` : src.name;
      this.err(
        E0202,
        span,
        `guard 取自局部主柄 ${path}，经${toRet ? " return " : "块尾"}带出后主柄在${toRet ? "函数" : "块"}出口先于 guard 析构（next/05 §3.5 第 5 条）；让 guard 在主柄之前用完，或改用形参 / 容器里的主柄`,
      );
      return;
    }
    if (toRet && srcs.length > 0 && !srcs.some((s) => s.kind === "fence")) {
      this.warnGuard(span, "guard 经 return 逃出函数：它的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe(\"申明寿命为什么安全\")");
    }
  }

  private checkReceiver(expr: BcExpr, mode: ParamMode, exclusiveSelf = false): void {
    if (this.alreadyMoved(expr)) {
      this.err(E0201, expr.span, "接收者已移交");
      return;
    }
    // guard 作接收者（经 guard 的透明投射）：`own self` 一律 E0211（guard 只持有表项的借用锁，不能把对象移出句柄表）；
    // `mut self` 的写权限（含只读 guard `borrow T`、复合值视图字段、顶层视图 Origin 根）全部经唯一入口 checkPlaceWritable 判（FC-8）
    if (mode === "own" && this.guardAccess(expr, true) !== null) {
      this.err(E0211, expr.span, "经 guard 调用 own self 方法会把对象移出句柄表（guard 只持有借用锁，next/05 §4.1）");
      return;
    }
    // S2.4-1 Q6（core/02 §2.5、next/01 §2.2）：经 `gc T` / `gc dyn` 调用 `own self` 方法一律报 E0211
    if (mode === "own" && isStrongGcCore(this.tyOf(expr))) {
      this.err(E0211, expr.span, "经 `gc` 引用调用 `own self` 方法会把托管对象移出共享堆（core/02 §2.5、next/01 §2.2）");
      return;
    }
    if (mode === "own") {
      // 装着 guard 的载体经 `own self` 交给被调方法（结构设计卡 §2.6 第 3 行）：与 own 实参同一判定（围栏 E0227 / 句柄 W0201）
      this.noteGuardOwnArg(expr, expr.span);
      // 非位置接收者（调用结果等）在调用处已经求过值（checkCallModes 先于预约域求），这里只处理位置；再求一次会把里面的
      // `own` 实参算成二次移交
      let cur = expr;
      while (cur.kind === "own") cur = cur.inner;
      // D102：与 `own` 实参同判——先查本次与外层调用的预约（`n.set_x(n.eat())`、`n.peek(n.eat())`、`two(n, n.eat())` 都报 E0201）
      if (this.rootPath(cur) !== null) {
        this.ownHitsReserve(cur, expr.span);
        this.ownPlace(expr);
      } else this.claimTemp(cur); // D133：临时值接收者交给 own self 方法
      return;
    }
    if (this.rootPath(expr) !== null) this.notePlaceFailEdges(expr);
    if (mode === "mut") {
      // D98（core/02 §2.5 第 6 条）：`heap T` 接收者与栈值同判——预约冲突与冻结（视图冻结、窄化冻结）都查，不因脱壳整段跳过。
      // D99（P-28 Q2 = A，core/02 §2.5 第 3 条矩阵）：`heap T` 的 `mut self` 同样要求可变绑定（`var` / `mut` / `own` 形参）
      if (!this.checkPlaceWritable({ kind: "mut_use", expr, fallback: "mut self 方法需要 var 或 mut 绑定", mutSelfRecv: true }, expr.span)) {
        // 保持与原流程一致：仍登记预订以免同一调用内后续实参漏检
      } else if (this.reserveConflict(expr, "mut", expr.span)) return; // C3.3：撞外层预约
      else this.checkFrozen(expr, expr.span, "mut self 借用"); // C3.3：冻结位置禁 mut 出借
      this.reserveAdd(expr, "reservedMut"); // C3.3：接收者预订（两阶段，A3-N6/N7）
      return;
    }
    if (exclusiveSelf) {
      // P-38：`mut []T` 的写入/独占方法（`swap`/`slice_mut`/`split_at_mut` 及 `impl Ext for mut []T` 的 `self` 方法）
      // 不要求 `var m`，但要求 `m` 处于 Alive（非冻结/非独占借用）并进入两阶段 `reservedMut`（支持 `m.swap(0, m.len() - 1)` / `m.split_at_mut(m.len() / 2)`）
      if (this.reserveConflict(expr, "mut", expr.span)) return;
      if (this.rootPath(expr) !== null) this.checkFrozen(expr, expr.span, "独占视图方法借用");
      this.reserveAdd(expr, "reservedMut");
      return;
    }
    // 只读接收者是瞬时借用（预订语义）：不查冲突，只登记占位挡 own/mut（A3-N5/P2）
    // M5 + P-38：独占视图（`mut []T` / `mut dyn`）借用期禁只读接收者（E0106）
    this.exclusivePlace(expr, expr.span);
    this.reserveAdd(expr, "read");
  }

  /** 调用签名：用户函数优先，内建方法 / 关联函数查 builtins 表（模态检查用） */
  private callSig(call: Extract<BcExpr, { kind: "call" }>): FnSig | null {
    return builtinSig(this.model, call, this.env)?.sig ?? null;
  }

  private checkCall(call0: Extract<BcExpr, { kind: "call" }>): void {
    const call = this.pipeMut(call0);
    this.checkCallModes(call);
    this.applyCallAbsorb(call);
  }

  /**
   * S5d（台账 D11）：管道去糖后与直接调用走同一条路径（含来源吸收 applyCallAbsorb）。next/00 §8.1：`own` 不合成；
   * `mut` 写不出在管道左端，形参是 `mut` 时由检查器合成 `mut`（唯一例外）。
   */
  private pipeMut(call: Extract<BcExpr, { kind: "call" }>): Extract<BcExpr, { kind: "call" }> {
    const at = call.pipeAt;
    if (at === undefined) return call;
    const left = call.args[at];
    if (left === undefined || left.mode !== null || left.expr.kind === "own") return call;
    const sig = this.callSig(call);
    if (sig === null) return call;
    const params = call.callee.kind === "field" && sig.params[0]?.isSelf === true ? sig.params.slice(1) : sig.params;
    if (params[at]?.mode !== "mut") return call;
    const args = call.args.map((a, i) => (i === at ? { ...a, mode: "mut" as const } : a));
    return { ...call, args };
  }

  /** 被调者是枚举变体构造时返回载荷类型表（`E.V(...)`，路径或字段两种形态）。 */
  private variantPayload(callee: BcExpr): readonly (CoreType | null)[] | null {
    let enumName: string | undefined;
    let variantName: string | undefined;
    if (callee.kind === "opaque" && callee.path !== null && callee.path.length >= 2) {
      enumName = callee.path[callee.path.length - 2];
      variantName = callee.path[callee.path.length - 1];
    } else if (callee.kind === "field" && callee.target.kind === "ident" && this.lookup(callee.target.name) === null) {
      enumName = callee.target.name;
      variantName = callee.name;
    }
    if (enumName === undefined) return null;
    const v = this.model.enums.get(enumName)?.variants.find((x) => x.name === variantName);
    return v === undefined ? null : v.payload;
  }

  private checkCallModes(call: Extract<BcExpr, { kind: "call" }>): void {
    if (call.callee.kind === "closure") {
      // 立即调用的闭包：体是内岛，实参模态跟这次调用的形参走，同一次预约。
      const saved = this.callReserve;
      this.callReserve = { entries: [], parent: saved };
      this.checkExpr(call.callee);
      this.zipArgs(
        call.args,
        call.callee.params.map((p) => ({ name: p.name, isSelf: false, mode: p.mode, ty: p.ty })),
      );
      this.callReserve = saved;
      return;
    }
    if (call.callee.kind === "field" || call.callee.kind === "opaque") {
      const target = call.callee.kind === "field" ? call.callee.target : null;
      const biHit = builtinSig(this.model, call, this.env);
      const sig = biHit?.sig ?? calleeClosureSig(this.model, call.callee, this.env)?.sig ?? null;
      if (sig === null) {
        // S1.6 B1（F6）：枚举变体构造的载荷位是消费位置，UniqueMove 须写 own
        const payload = this.variantPayload(call.callee);
        if (payload !== null) {
          this.evalSiblings(call.args.map((a) => ({ expr: a.expr, mode: a.mode, span: a.span })));
          return;
        }
        // 接收者经 guard 而方法签名解析不出：接收者权限（mut self / own self）判不了，不能静默放行——记能力缺口（E34 门禁在被接受单元里要求为 0）
        if (target !== null && call.callee.kind === "field" && this.guardAccess(target, true) !== null) {
          skip("E0106-guard", "capability", `${call.span.file}:${call.span.startLine} [guard 接收者的方法签名解析不出，接收者权限未判]`);
        }
        if (target !== null) this.checkExpr(target);
        this.noteUnknownSigOwnArgs(call.args);
        for (const a of call.args) this.checkExpr(a.expr);
        return;
      }
      // S2.3-1a：平凡 arena 对象内联数组取视图（`b.get_mut()?.ids.as_slice()` 等）禁借用 → E0325（next/04 §4.2）
      if (
        call.callee.kind === "field" &&
        target !== null &&
        (call.callee.name === "as_slice" || call.callee.name === "as_mut_slice" || call.callee.name === "as_str") &&
        this.isFromArenaTrivialObj(target)
      ) {
        emitArenaTrivialBorrowForbidden(this.arenaEmit, call.span, `的内联数组调用 \`.${call.callee.name}()\` 取视图`);
      }
      // E0220：用户 drop 钩子只能由析构路径调用（core/02 §3.4 第 4 条）
      if (call.callee.kind === "field" && call.callee.name === "drop" && target !== null) {
        const rt = this.tyOf(target);
        const t = rt !== null ? autoDeref(rt) : null;
        if (t !== null && hasCustomDrop(this.model, t)) {
          this.err(E0220, call.span, `不得直接调用 ${t.kind === "name" ? t.name : "?"}.drop 钩子；写 drop x 提前析构`);
        }
      }
      if (call.callee.kind === "field" && target !== null) this.noteBuiltinDrops(call.callee.name, target, call.span);
      const selfParam = sig.params[0]?.isSelf === true ? sig.params[0] : null;
      if (target !== null && this.rootPath(target) === null) this.checkExpr(target);
      // C3.3 + P-38：本次调用的同根借用预约域——接收者先入，实参按序判定
      const saved = this.callReserve;
      this.callReserve = { entries: [], parent: saved };
      if (selfParam !== null && target !== null) {
        // P-38：`mut []T` 的写入/独占内建方法或用户 `impl Ext for mut []T` 的 `self` 方法（非 `impl Ext for []T` 只读回退）均需独占接收者判定
        const exclusiveSelf =
          selfParam.mode === null &&
          (biHit?.builtin !== null && biHit !== null
            ? this.isMutSliceExclusiveBuiltin(call, biHit)
            : selfParam.ty !== null && selfParam.ty.kind === "slice" && selfParam.ty.mutable === true);
        this.checkReceiver(target, selfParam.mode, exclusiveSelf);
      } else if (target !== null) {
        if (this.rootPath(target) !== null) this.checkExpr(target);
        this.reserveAdd(target, "read");
      }
      let pushedTempRecvLock = false;
      if (selfParam !== null && target !== null && this.rootPath(target) === null) {
        const tempArenaLocks = this.arenaDomainLocksOfExpr(target, true);
        if (tempArenaLocks.length > 0) {
          this.stack.push([
            {
              name: "<temp_recv>",
              seq: -1,
              ty: this.tyOf(target),
              mutable: false,
              owned: false,
              storage: "trivial",
              isParam: false,
              mode: null,
              state: "alive",
              mayLive: false,
              dropSrc: { ty: null, path: [], span: call.span },
              origin: new Set(),
              loan: new Set(),
              loanGen: 0,
              activeGens: new Set([0]),
              lockSrc: new Set(),
              arenaDomainLocks: tempArenaLocks,
            },
          ]);
          pushedTempRecvLock = true;
        }
      }
      const params = selfParam !== null ? sig.params.slice(1) : sig.params;
      if (selfParam?.mode === "mut" && target !== null) {
        const path = this.rootPath(target);
        const dest = path === null ? null : this.lookup(path.name);
        if (dest !== null) {
          for (const a of call.args) {
            if (dest.isParam) {
              emitLocalArenaEscapeIfUnmoved(this.arenaEmit, a.span, "store", this.r4LocalsOf(a.expr), this.movedOutLocalArenas);
            }
            const owned = a.mode === "own" || a.expr.kind === "own";
            if (!owned) continue;
            let ex: BcExpr = a.expr;
            while (ex.kind === "own") ex = ex.inner;
            this.rejectSameRootValue(dest, ex, a.span);
          }
        }
      }
      this.zipArgs(call.args, params);
      if (pushedTempRecvLock) this.stack.pop();
      this.callReserve = saved;
      return;
    }
    const sig = this.callSig(call) ?? (call.callee.kind === "ident" ? this.model.sigs.get(call.callee.name) : undefined);
    if (sig !== undefined && sig !== null) {
      this.checkExpr(call.callee);
      const saved = this.callReserve;
      this.callReserve = { entries: [], parent: saved };
      this.reserveAdd(call.callee, "read");
      this.zipArgs(call.args, sig.params);
      this.callReserve = saved;
      return;
    }
    this.checkExpr(call.callee);
    const saved = this.callReserve;
    this.callReserve = { entries: [], parent: saved };
    this.reserveAdd(call.callee, "read");
    this.noteUnknownSigOwnArgs(call.args);
    for (const a of call.args) this.checkExpr(a.expr);
    this.callReserve = saved;
  }

  /** `left ?? return/break/continue`：失败边克隆现场走一遍，随后还原。 */
  private checkCoalesce(e: Extract<BcExpr, { kind: "coalesce" }>, expectedTy: CoreType | null = null): void {
    // D133：失败边上左侧为空，不析构左侧求值登记的临时值（只记它之前登记的）
    const tmpMark = this.tmps.length;
    this.evalProducedValue(e.left, expectedTy);
    const savedStack = this.stack;
    const savedFlow = this.flow;
    this.stack = this.cloneOf(savedStack);
    this.flow = "fall";
    if (e.form === "return") {
      this.checkReturn(e.value, e.span);
      if (e.value !== null) this.claimTemp(e.value);
      this.dropAll(e.span, tmpMark);
    } else {
      this.jumpLoop(e.form, e.label, e.span, tmpMark);
    }
    this.stack = savedStack;
    this.flow = savedFlow;
    // 成功边的值就是左侧的值：透传别名
    this.tmps.push({ e, ty: null, claimed: false, fwd: [e.left] });
  }

  private checkExpr(e: BcExpr, dest: BranchDest = "value", expectedTy: CoreType | null = null): void {
    // P-25 DO-3 + S2.4-1 Q3 / G-43：擦除为栈 `dyn` / `mut dyn` 禁止源自 `gc` 对象或经 `gc` 路径到达的位置（E0215）；
    // 合法位置的 `mut dyn` 要求可变且未冻结的位置
    const td = this.toDyn(e);
    if (td !== null && this.gcInvolves(e)) {
      this.errGcView(e.span, "禁止将 `gc` 托管对象或经 `gc` 路径到达的位置擦除为栈 `dyn` / `mut dyn`（请改用 `gc dyn Trait`，next/01 §2.1、G-43）");
    } else if (td !== null && td.mut) {
      if (this.checkPlaceWritable({ kind: "mut_use", expr: e, fallback: `mut dyn 借用需要可变位置（var 或 mut 形参）` }, e.span)) {
        this.checkFrozen(e, e.span, "mut dyn 借用");
      }
    }
    switch (e.kind) {
      case "literal":
      case "opaque":
        break;
      case "ident":
      case "self": {
        const path = this.rootPath(e);
        if (path !== null) {
          this.noteMoved(path, e.span);
          this.exclusivePlace(e, e.span); // C3.3 M5：mut dyn 独占借用期禁只读访问（E0106）
        }
        break;
      }
      case "field": {
        const path = this.rootPath(e);
        if (path !== null) {
          this.notePlaceFailEdges(e);
          this.noteMoved(path, e.span);
          this.exclusivePlace(e, e.span);
        } else {
          // D374a（Q1 方案 A2）：连续 `?.` 链由最外层统一判定结果是否为 UniqueMove，向下跳过中间 optional 段直检根宿主
          let cur: BcExpr = e.target;
          while (cur.kind === "field" && cur.optional) cur = cur.target;
          this.checkExpr(cur);
          // D133 设计卡 §10.5 第 3 条：`T ! E` 上的 `?.` 失败边由 D96 改写后的 unwrap 分支记（见 notePlaceFailEdges 注释）；`T?` 只在表达式内短路
        }
        if (e.optional) {
          const ft = this.tyOf(e);
          if (ft !== null && this.classify(ft) === "unique") {
            this.err(
              E0211,
              e.span,
              "可选链 `?.` 不能从可空宿主按值读出 UniqueMove 字段（须构造新的可选值）；请改用 `if ... is some(x)` / `match` 窄化借用",
            );
          }
        }
        break;
      }
      case "index": {
        const opCall = this.indexOpCall(e);
        if (opCall !== null) {
          this.checkCall(opCall);
          break;
        }
        // S2.3-1a：平凡 arena 对象内联数组区间切片借用（`b.get_mut()?.ids[0..2]`）禁借用 → E0325（next/04 §4.2）
        const idx0 = e.index.kind === "seq" && e.index.exprs.length === 1 ? e.index.exprs[0]! : e.index;
        const isRangeIdx = idx0.kind === "struct" && (idx0.typeName === "Range" || idx0.typeName === "RangeInclusive");
        if (isRangeIdx && this.isFromArenaTrivialObj(e.target)) {
          emitArenaTrivialBorrowForbidden(this.arenaEmit, e.span, "的内联数组做区间切片借用");
        }
        // S2.4-1 E0215 第 ① 检查点（next/03 §8.1）：经 `gc` 路径的容器/字符串区间切片产出 `[]T` / `str` 视图，报 E0215
        if (isRangeIdx && this.gcInvolves(e.target)) {
          this.errGcView(e.span, "禁止对经 `gc` 路径到达的容器或字符串做区间切片创建视图（next/03 §8.1）");
        }
        // 下标位置：目标为路径（含 r?[0]）按位置只读，不误触发 unwrap 消费（设计卡 FC-4）；否则正常求值
        const tpath = this.rootPath(e.target);
        if (!isRangeIdx && tpath !== null) {
          this.notePlaceFailEdges(e.target);
          this.noteMoved(tpath, e.target.span);
          this.exclusivePlace(e.target, e.target.span);
        } else {
          this.checkExpr(e.target);
        }
        this.checkExpr(e.index);
        break;
      }
      case "unwrap": {
        const tmpMark = this.tmps.length;
        // D359（core/01 §6 第 4 条，设计卡 FC-1）：直接对具名位置解包产值（非 await、非栈 dyn 借用擦除）按消费位校验
        if (e.await !== true && this.toDyn(e) === null && this.rootPath(e.inner) !== null) {
          this.copyPlace(e);
        } else {
          this.checkExpr(e.inner);
          if (e.await === true) this.noteAwaitWithGuards(e.span);
          // D133：`?` 失败边是函数出口——不改 σ，在当前状态上记析构点（可失败的内层本身不在失败边析构）
          else this.noteExitEdge(e.span, tmpMark);
        }
        this.tmps.push({ e, ty: null, claimed: false, fwd: [e.inner] });
        break;
      }
      case "deref": {
        // P-28 + D359（设计卡 FC-4）：`*e` 路径目标（如 *(r?)）按位置只读，不误触发 unwrap 消费；noteMoved 保持 e.inner.span
        const dpath = this.rootPath(e);
        if (dpath !== null) {
          this.notePlaceFailEdges(e);
          this.noteMoved(dpath, e.inner.span);
          this.exclusivePlace(e, e.span);
        } else {
          this.checkExpr(e.inner);
        }
        break;
      }
      case "unscopedOwn":
        // 台账 D159（core/02 §4.3）：这个位置没有 is 绑定的作用域，own 只会消费被测值
        this.err(E0211, e.span, "这里的 own 绑定没有作用域：own 只会消费被测值。own 绑定只能写在 match 臂的模式里，或 if / while / guard 条件的顶层、&& 链里；写在 ||、! 之内、值位置、match 臂守卫里时，改成不带 own 的借用绑定，或把 is 挪到有作用域的条件里");
        this.checkExpr(e.inner);
        break;
      case "own":
        // E0221：drop 语句只收 NeedsDrop 值——TrivialCopy 与视图没有要释放的所有权。
        // S2.3-3：仅真正含延期存储域（gc / shared / raw）的类型记 gated（尽量取精确切片归属）；
        // heap dyn（UniqueMove ∧ NeedsDrop）与含类型形参的非具体类型（core/02 §3.4 第 6 条经 drop_fn 合法）在现场局部识别，不改动共享 hasUnknown；
        // 其余未知片段不得静默放行，记入 capability 跳过点接受门禁审计。
        if (e.drop === true) {
          const t = this.tyOf(e.inner);
          const containsTypeParamLocal = (ct: CoreType | null, seen = new Set<string>()): boolean => {
            if (ct === null) return false;
            switch (ct.kind) {
              case "unknown": return false;
              case "slice":
              case "array": return containsTypeParamLocal(ct.elem, seen);
              case "star":
              case "nullable": return containsTypeParamLocal(ct.inner, seen);
              case "tuple": return ct.items.some((x) => containsTypeParamLocal(x, seen));
              case "closure": return [ct.ret, ...ct.params].some((x) => containsTypeParamLocal(x, seen));
              case "name": {
                if (this.curTypeParams.has(ct.name)) return true;
                if (ct.args.some((a) => containsTypeParamLocal(a, seen))) return true;
                if (seen.has(ct.name)) return false;
                const st = this.model.structs.get(ct.name);
                if (st !== undefined) {
                  seen.add(ct.name);
                  const r = st.fields.some((f) => containsTypeParamLocal(f.ty, seen));
                  seen.delete(ct.name);
                  return r;
                }
                const en = this.model.enums.get(ct.name);
                if (en !== undefined) {
                  seen.add(ct.name);
                  const r = en.variants.some((v) => v.payload.some((p) => containsTypeParamLocal(p, seen)));
                  seen.delete(ct.name);
                  return r;
                }
                return false;
              }
            }
          };
          const isHeapDyn = t !== null && t.kind === "star" && this.isDynTy(t.inner);
          const hasGenericParam = t !== null && containsTypeParamLocal(t);
          if (t !== null && deferredIn(t)) {
            const owner = exactGatedOwnerOfTypeExpr(e.inner.src?.ty) ?? "S2.4–S4.1";
            skip("E0221", "gated", `${e.span.file}:${e.span.startLine} [${owner}：含延期存储域类型，随对应切片放开补类型]`);
          } else if (t !== null && hasUnknown(this.model, t, this.curTypeParams) && !this.isDynTy(t) && !isHeapDyn && !hasGenericParam) {
            skip("E0221", "capability", `${e.span.file}:${e.span.startLine} [E0221 目标类型含未解析片段]`);
          }
          // S1.3 验收 B4：栈 dyn / mut dyn 是借用视图——trait 名实参不在类型表里，
          // hasUnknown 的 Q4 豁免不得盖过"视图无可释放内容"判定
          if (
            t !== null &&
            (this.isDynTy(t) ||
              (!hasUnknown(this.model, t, this.curTypeParams) &&
                (this.classify(t) === "trivial" || this.isViewTy(t))))
          ) {
            this.err(E0221, e.span, "drop 的对象必须是 NeedsDrop 值，TrivialCopy 与视图没有要释放的所有权");
            break;
          }
          // D133 计入点 2：`drop x` 在此析构
          this.noteDrop(2, "drop", e.span, e.inner.src?.ty ?? null);
        }
        this.ownPlace(e.inner);
        // D133：消费型模式的宿主——`own` 绑定拿走的部分之外，其余在此析构（设计卡 §10.6）
        if (e.keep !== undefined) this.noteDrop(1, "residual", e.span, e.inner.src?.ty ?? null, [], e.keep);
        if (e.drop === true || e.keep !== undefined) this.claimTemp(e.inner);
        break;
      case "call":
        this.checkCall(e);
        break;
      case "coalesce":
        this.checkCoalesce(e, expectedTy);
        break;
      case "closure": {
        // 捕获表先行求值：own 移交、mut 需可变位置、copy / 默认按读
        // guard 被闭包捕获（next/05 §5.2）：闭包可能活得比 guard 的词法区间长，W0201
        for (const c of e.captures) {
          const capSrc = c.srcName ?? c.name;
          const cb = c.init === null ? this.lookup(capSrc) : null;
          const ct = c.init !== null ? this.tyOf(c.init) : (cb?.ty ?? null);
          // `rcheck` 围栏的 guard 逃逸归 E0227（decl_check），不叠 W0201
          if (containsGuard(this.model, ct) && cb?.guardSrc?.some((g) => g.kind === "fence") !== true) this.warnGuard(c.span, `guard ${c.name} 被闭包捕获：闭包的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")`);
        }
        for (const c of e.captures) {
          if (c.init !== null) {
            // E0225：copy 捕获只收 TrivialCopy / SharedValue（core/02 §4.6；视图不算）
            if (c.mode === "copy") {
              const ct = this.tyOf(c.init);
              if (ct !== null && (this.isViewTy(ct) || this.classify(ct) === "unique")) {
                this.err(E0225, c.span, `copy 捕获的值不是 TrivialCopy / SharedValue 类型`);
              }
            }
            if (c.mode === "own") {
              // D133 计入点 6（Q1-A）：闭包构造点并入 own 捕获值的 DropEff
              this.ownPlace(c.init);
              this.noteDrop(6, "construct", c.span, c.init.src?.ty ?? null);
              this.claimTemp(c.init);
            } else this.checkExpr(c.init);
            continue;
          }
          const capSrc = c.srcName ?? c.name;
          const ident: BcExpr = { kind: "ident", name: capSrc, span: c.span };
          if (c.mode === "own") {
            const cb = this.lookup(capSrc);
            if (cb !== null) this.noteDrop(6, "construct", c.span, cb.dropSrc.ty, cb.dropSrc.path);
            this.ownPlace(ident);
          }
          else if (c.mode === "mut") {
            if (this.alreadyMoved(ident)) this.err(E0201, c.span, "捕获目标已移交");
            else if (this.checkPlaceWritable({ kind: "mut_use", expr: ident, fallback: "mut 捕获需要 var 或 mut 绑定" }, c.span)) {
              this.checkFrozen(ident, c.span, "mut 捕获");
            }
          } else if (c.mode === "copy") {
            // E0225：同上，按被借绑定类型判定
            const b = this.lookup(capSrc);
            const ct = b?.ty ?? null;
            if (ct !== null && (this.isViewTy(ct) || this.classify(ct) === "unique")) {
              this.err(E0225, c.span, `copy 捕获的 ${this.bindLabel(capSrc, b?.isStatic)} 不是 TrivialCopy / SharedValue 类型`);
            }
            this.checkExpr(ident);
          } else {
            // P-38 规则 3 #13：默认捕获独占视图（`mut []T` / `mut dyn`）要求绑定处于 Alive（防止冻结期再捕获）
            const b = this.lookup(capSrc);
            if (b !== null && isExclusiveViewCore(b.ty)) {
              this.checkFrozen(ident, c.span, "独占视图闭包捕获");
            }
            this.checkExpr(ident);
          }
        }
        // 闭包体是内岛：return 与 FlowImpl 归属闭包自身，不外溢到外层函数。
        // E0212：设捕获边界——体内解析到边界以下的外层绑定即隐式捕获。
        const sFn = this.curFn;
        const sRet = this.curRet;
        const sImpl = this.curImpl;
        const sLegal = this.legalRet;
        const sTp = this.curTypeParams;
        const sBound = this.closureBoundary;
        this.curFn = null;
        // S2.1b-2：未标注 ret 的闭包按体尾 return 值定型——产出视图同样过逃逸检查
        let inferredRet = e.ret;
        if (inferredRet === null) {
          // 体尾 return（O3 脱糖产物：箭头 / 块尾值）的定型，取不到则保持未知
          let stmts: readonly BcStmt[] = e.body;
          for (let s = stmts[stmts.length - 1]; s !== undefined && s.kind === "block"; s = stmts[stmts.length - 1]) {
            stmts = s.stmts;
          }
          const tailStmt = stmts[stmts.length - 1];
          if (tailStmt !== undefined && tailStmt.kind === "return" && tailStmt.value !== null) {
            inferredRet = this.tyOf(tailStmt.value);
          }
        }
        this.curRet = inferredRet;
        this.curImpl = null;
        // 验收 B3：闭包体内 return 按闭包自身 ret 检查——Legal(ret) 同形参规则重建
        const clLegal = new Set<string>(["static"]);
        for (const p of e.params) {
          if (this.isViewTy(p.ty)) clLegal.add(`in:${p.name}`);
          if (placeCanEscape(this.model, p, this.curTypeParams)) clLegal.add(`place:${p.name}`);
        }
        // S2.1b-2 O4（验收 B2）：In(env) 补位——捕获的全部来源令牌对闭包体内合法
        // （core/03 §2：捕获的视图可流出闭包，拦截点在调用结果 g() 的 Origin 继承）。
        // unknown / temp 不合法：证不出的照旧拦。
        for (const c of e.captures) {
          const capSrc = c.srcName ?? c.name;
          const org =
            c.init !== null ? this.originSet(c.init, true).org : (this.lookup(capSrc)?.origin ?? new Set<string>());
          for (const t of org) {
            const r = this.tokRootForm(t);
            if (r !== "unknown" && r !== "temp") clLegal.add(r);
          }
        }
        this.legalRet = clLegal;
        this.closureBoundary = {
          depth: this.stack.length,
          allowed: new Set(e.captures.map((c) => c.name)),
          reported: new Set(),
          tmpBase: this.tmps.length,
        };
        // own / copy 捕获在体内是闭包环境盒中的独立绑定（m-2 修复）：
        // 外层位已移交 / 复制，体内名重新绑定为 Alive 的闭包自有值；
        // mut / 默认借用捕获仍解析到外层位置（借用共享同一位；简写捕获静态时按 c.name 映射只读非拥有视图）。
        const capBinds: Binding[] = [];
        for (const c of e.captures) {
          const capSrc = c.srcName ?? c.name;
          const b = this.lookup(capSrc);
          if (c.mode !== "own" && c.mode !== "copy") {
            if (c.srcName !== undefined && c.srcName !== c.name && b !== null) {
              capBinds.push({
                ...b,
                name: c.name,
                origin: new Set(b.origin),
                loan: new Set(b.loan),
                loanGen: b.loanGen,
                activeGens: new Set(b.activeGens),
                lockSrc: new Set(),
                seq: this.seqCounter++,
              });
            }
            continue;
          }
          const ty = c.init !== null ? this.tyOf(c.init) : (b?.ty ?? null);
          capBinds.push({
            name: c.name,
            mutable: true,
            owned: c.mode === "own",
            storage: b?.storage ?? (ty !== null ? this.classify(ty) : "shared"),
            state: "alive",
            // D133（Q1-A）：环境盒里的 own 捕获值已在构造点计入，闭包岛出口不再记
            mayLive: false,
            dropSrc: { ty: null, path: [], span: c.span },
            ty,
            origin: b !== null ? new Set(b.origin) : new Set(),
            loan: b !== null ? new Set(b.loan) : new Set(),
            loanGen: 0,
            activeGens: new Set([0]),
            lockSrc: new Set(),
            isParam: false,
            mode: null,
            seq: this.seqCounter++,
            // 环境盒绑定继承捕获前外层绑定的 guard 来源（结构设计卡 §2.5 第 6 条）
            ...(c.init !== null ? (() => { const g = this.guardSources(c.init); return g.length > 0 ? { guardSrc: g } : {}; })()
              : b?.guardSrc !== undefined ? { guardSrc: b.guardSrc } : {}),
          });
        }
        // 闭包形参是体内的局部绑定（台账 D53）：与外层同名时遮蔽外层，不是隐式捕获
        const paramBinds = e.params.map((p) => this.paramBinding(p, this.seqCounter++));
        // 闭包体的入口水位取在环境盒绑定与形参之后：闭包体里写进不是闭包体内新建的绑定，按围栏外判（结构设计卡 §2.6 第 2 行条件 ⑤）
        this.closureBoundary.entrySeq = this.seqCounter;
        this.checkClosureBody(e.body, [...capBinds, ...paramBinds]);
        this.curFn = sFn;
        this.curRet = sRet;
        this.curImpl = sImpl;
        this.legalRet = sLegal;
        this.curTypeParams = sTp;
        this.closureBoundary = sBound;
        break;
      }
      case "seq": {
        // 台账 D342（设计卡 FC-4）：`a ?? b` 两侧均产值消费且右侧短路（克隆栈 + phiMoved 守恒 mayLive）；右侧发散调用不并入汇合
        if (e.op === "??" && e.exprs.length === 2) {
          const tmpMark = this.tmps.length;
          this.tmps.push({ e, ty: null, claimed: false, fwd: [...e.exprs] });
          this.evalProducedValue(e.exprs[0]!, expectedTy);
          if (this.flow !== "fall") break;
          const parent = this.stack;
          const saved = this.flow;
          this.stack = this.cloneOf(parent);
          this.flow = "fall";
          this.evalProducedValue(e.exprs[1]!, expectedTy);
          if (this.flow === "fall" && this.isNeverCall(e.exprs[1]!)) {
            this.dropAll(e.exprs[1]!.span, tmpMark);
            this.flow = "return";
          }
          const alts: Binding[][][] = [parent];
          if (this.flow === "fall") alts.push(this.stack);
          this.stack = parent;
          this.flow = saved;
          this.phiMoved(parent, alts);
          break;
        }
        // D133 计入点 6：`new gc` / `new shared` 在构造点计入操作数的 DropEff（`gc U` / `shared U` 自身为空）
        if (e.src?.kind === "NewExpr" && (e.src.head.ctor === "gc" || e.src.head.ctor === "shared")) this.noteDrop(6, "construct", e.span, e.src.operand.ty ?? null);
        if (e.op !== undefined && e.exprs.length === 1) {
          const opnd = e.exprs[0]!;
          const ot = this.tyOf(opnd.kind === "own" ? opnd.inner : opnd);
          const base = ot !== null ? autoDeref(ot) : null;
          const sig = base !== null ? selectOperator(this.model, base, e.op, 1)?.ms.sig : undefined;
          if (sig !== undefined && sig.params.length === 1) {
            this.checkArg({ mode: null, expr: opnd, span: opnd.span }, sig.params[0]!);
            break;
          }
        }
        if (e.op !== undefined && e.exprs.length === 2) {
          const left = e.exprs[0]!;
          const right = e.exprs[1]!;
          const lt = this.tyOf(left.kind === "own" ? left.inner : left);
          const base = lt !== null ? autoDeref(lt) : null;
          const opKey = e.op === "==" || e.op === "!=" ? "==" : e.op;
          const sig = base !== null ? selectOperator(this.model, base, opKey, 2)?.ms.sig : undefined;
          if (sig !== undefined && sig.params.length === 2) {
            const saved = this.callReserve;
            this.callReserve = { entries: [], parent: saved };
            this.checkArg({ mode: null, expr: left, span: left.span }, sig.params[0]!);
            this.checkArg({ mode: null, expr: right, span: right.span }, sig.params[1]!);
            this.callReserve = saved;
            break;
          }
        }
        // S1.6 B1（F6）：元组 / 数组字面量元素同为消费位置；带 op 的 seq 是算符操作数，只读求值
        if (e.op === undefined) {
          // S2.3-1a：`new arena(a) T { ... }` 的首项 `a` 是只读借用（不消费 BumpArena），其余按消费位检查
          if (e.src?.kind === "NewExpr" && e.src.head.ctor === "arena" && e.src.head.arena !== null && e.exprs.length >= 1) {
            this.checkExpr(e.exprs[0]!);
            this.evalSiblings(e.exprs.slice(1).map((x) => ({ expr: x })));
          } else {
            // P-35 R4：`new heap` / `new handle` 装箱局部必死 BumpArena 产物或含其捕获的堆闭包 → E0322（W0204 已退役）
            if (e.src?.kind === "NewExpr" && (e.src.head.ctor === "heap" || e.src.head.ctor === "handle")) {
              for (const x of e.exprs) {
                if (x.kind === "closure") {
                  for (const c of x.captures) {
                    const locals = c.init !== null
                      ? this.r4LocalsOf(c.init)
                      : (this.lookup(c.srcName ?? c.name)?.arenaDomainSrc?.r4Locals ?? []);
                    emitLocalArenaEscapeIfUnmoved(this.arenaEmit, c.span, "closure", locals, this.movedOutLocalArenas);
                  }
                } else {
                  emitLocalArenaEscapeIfUnmoved(this.arenaEmit, e.span, "store", this.r4LocalsOf(x), this.movedOutLocalArenas);
                }
              }
            }
            const tupTarget = expectedTy !== null ? peelNullable(expectedTy) : null;
            const tupItems = tupTarget !== null && tupTarget.kind === "tuple" ? tupTarget.items : null;
            this.evalSiblings(e.exprs.map((x, i) => ({ expr: x, destTy: tupItems?.[i] ?? null })));
          }
        } else for (const x of e.exprs) this.checkExpr(x);
        break;
      }
      case "struct":
      case "alloc": {
        // S1.6 B1（core/02 §3.1 第 4 条 F6）：字面量字段是消费位置，UniqueMove 须写 own；结构体/枚举字段禁放独占视图（E0203），按只读重借位消费
        const nonExclFieldTy: CoreType = { kind: "name", name: "void", args: [] };
        this.evalSiblings(e.fields.map((f) => ({ expr: f, destTy: nonExclFieldTy })));
        if (e.kind === "struct") break;
        // P-35 R4：`new heap Holder { ptr: p }` 把局部必死 BumpArena 产物存入堆对象 → E0322（W0204 已退役）
        emitLocalArenaEscapeIfUnmoved(this.arenaEmit, e.span, "store", this.r4LocalsOf(e), this.movedOutLocalArenas);
        // C3.2：视图不得驻留堆上（core/03 §3.1）
        if (this.isViewTy({ kind: "name", name: e.typeName, args: e.typeArgs ?? [] })) {
          this.err(E0203, e.span, `视图类型 ${e.typeName} 不得驻留堆上`);
        }
        break;
      }
      case "branch":
        this.checkBranch(e, dest, expectedTy);
        break;
      case "loop":
        this.checkLoop(e);
        break;
      case "stackalloc":
        // S2.1：len / fill 只读求值，其内部 own / 调用照常检查（§2.5 求值次序 n → v）
        this.checkExpr(e.len);
        this.checkExpr(e.fill);
        break;
      case "arrlit":
        // S2.1b-2 N1：数组元素同字面量字段是消费位置（F6），数组元素禁放独占视图（E0203）；len / fill 只读求值
        {
          const nonExclElemTy: CoreType = e.elem ?? { kind: "name", name: "void", args: [] };
          this.evalSiblings(e.items.map((x) => ({ expr: x, destTy: nonExclElemTy })));
        }
        if (e.len !== null) this.checkExpr(e.len);
        if (e.fill !== null) this.consumeInit(e.fill, false, e.elem);
        break;
    }
    // 表达式求值出口：带用户 drop 且 Origin 非空的值活到当前语句结束，与语法形态无关。
    this.noteStmtHook(e);
    // D133：擦除构造点与语句级临时值登记
    this.noteErasure(e);
    this.noteTemp(e);
  }
}

export interface OwnershipReport {
  readonly diagnostics: SemaDiagnostic[];
  /** 类型推不出而跳过的位置数（Q4 口径，准出报告公开） */
  readonly unknownSites: number;
  /** C3.5 构建产物：每函数 FlowImpl 摘要（K-1 两层摘要实现侧，core/03 §3.6） */
  readonly flowImpls: ReadonlyMap<string, FlowImpl>;
  /** D133：每个有源函数体的函数的析构点事实（σ 的唯一产出，效果推导器按函数体身份取） */
  readonly dropFacts: readonly FnDropFacts[];
}

export function checkOwnership(model: BcModule, externalImpls?: ReadonlyMap<string, FlowImpl>): OwnershipReport {
  const checker = new Checker(model, externalImpls);
  checker.run();
  return { diagnostics: checker.diagnostics, unknownSites: checker.unknownSites, flowImpls: checker.impls, dropFacts: checker.dropFacts };
}

/** 类型里有 deferred 构造器（gc / shared / handle / arena 等）留下的 `unknown` 形态；类型形参不算（与 hasUnknown 不同） */
function deferredIn(ty: CoreType | null): boolean {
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
