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
// C3.1：存储归类与表达式类型推导迁到 sema/types.ts（唯一实现），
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
import type { CoreArg, CoreExpr, CoreFn, CoreStmt, CoreType, DesugarResult, FnSig, ParamMode } from "../hir/core_ast.ts";
import { armTailExpr } from "../hir/core_ast.ts";
import { skip } from "./skip_audit.ts";
import { BUILTIN_TYPE_SET_ALIASES } from "../sema/builtins.gen.ts";
import {
  assocFnCandidate,
  autoDeref,
  builtinSig,
  calleeClosureSig,
  elemType,
  fieldType,
  hasCustomDrop,
  hasUnknown,
  inferType,
  isView,
  named,
  peelNullable,
  placeCanEscape,
  selectMethodSig,
  selectOperator,
  selType,
  storageClass,
  subst,
  type InferEnv,
  type Storage,
} from "../sema/types.ts";

export type SemaCode =
  | "E0106_READONLY_PARAM_MUTATION"
  | "E0201_USE_AFTER_OWN"
  | "E0202_VIEW_INVALIDATION"
  | "E0203_VIEW_STRUCT_ESCAPE"
  | "E0205_STACK_CLOSURE_ESCAPE"
  | "E0207_LOCAL_VIEW_RETURN_ESCAPE"
  | "E0211_IMPLICIT_MOVE_FORBIDDEN"
  | "E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN"
  | "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP"
  | "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN"
  | "E0219_DROP_HOOK_CONSUMES_SELF"
  | "E0220_DIRECT_DROP_HOOK_CALL"
  | "E0221_DROP_NOTHING_TO_RELEASE"
  | "E0225_COPY_CAPTURE_NOT_COPYABLE"
  | "E0226_DROP_HOOK_ON_VIEW_TYPE"
  | "W0202_FLOW_IMPL_WIDENED";

export interface SemaDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

const FIX: Record<SemaCode, string> = {
  E0106_READONLY_PARAM_MUTATION: "只读借用不能改。形参改成 mut，调用处写 f(mut x)；本地绑定用 var。",
  E0201_USE_AFTER_OWN: "该绑定已经 own 移交。请删掉这次使用，或在使用前重新赋值。",
  E0202_VIEW_INVALIDATION: "该位置被存活的视图或借用绑定冻结，冻结期禁写、禁 mut 出借、禁 own / drop。让视图的生命先结束，或改用拥有值。",
  E0203_VIEW_STRUCT_ESCAPE: "视图不得进入比其来源更长寿的位置（堆、容器、更长寿绑定、mut 去向只能收 In / Static）。改用拥有值（String / Vec<T>），或在调用点先取视图再传入。",
  E0205_STACK_CLOSURE_ESCAPE: "含借用捕获的栈闭包不得离开本次调用：不得返回、存入堆或更长寿绑定。去掉捕获（零捕获闭包可直接返回），或改用拥有值。",
  E0207_LOCAL_VIEW_RETURN_ESCAPE: "返回视图的来源不能是本函数局部、own 形参或语句级临时值。改为返回拥有值（String），或让视图直接来自签名上可返回的形参。",
  E0211_IMPLICIT_MOVE_FORBIDDEN: "UniqueMove 要显式 own。调用写 f(own x)，绑定写 val y = own x；只读借用不要加 own。",
  E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN: "闭包体引用了未列入捕获清单的外层绑定。在 fn[...] 里写出捕获（默认借用 / mut / own / copy）。",
  E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP: "结构性位置不能单独 own：只能在 fn drop(own self) 里拆字段。请整体 own 宿主，或改用 T? 字段配合 .take()。",
  E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN: "heap T 不能隐式解引用传给 T 形参。在实参处显式写解引用，或改签名按 heap 形态传。",
  E0219_DROP_HOOK_CONSUMES_SELF: "drop 钩子里不能整体消费或覆写 self——钩子在析构路径上执行，self 的残体由运行期收尾。只读写字段，需要移交的值在调用 drop 前取走。",
  E0220_DIRECT_DROP_HOOK_CALL: "不得直接调用 drop 钩子。写 drop x 提前析构；钩子只能由析构路径调用。",
  E0221_DROP_NOTHING_TO_RELEASE: "drop 只收 NeedsDrop 值。TrivialCopy 与视图没有要释放的所有权，删掉这条 drop。",
  E0225_COPY_CAPTURE_NOT_COPYABLE: "copy 捕获只收 TrivialCopy / SharedValue 值（视图不算）。改用默认借用捕获 [x]、own 捕获，或在闭包外先取可拷贝的副本。",
  E0226_DROP_HOOK_ON_VIEW_TYPE: "视图类型不得定义 drop 钩子——视图没有自己的资源要释放。把字段换成拥有值类型（如 String）。",
  W0202_FLOW_IMPL_WIDENED: "FlowImpl 边集比上一构建扩大，可能影响下游调用点的视图判定。复核该函数的来源去向，必要时收紧实现。",
};

const EMPTY_PARAMS: ReadonlySet<string> = new Set();

const E0106 = "E0106_READONLY_PARAM_MUTATION";
const E0201 = "E0201_USE_AFTER_OWN";
const E0202 = "E0202_VIEW_INVALIDATION";
const E0203 = "E0203_VIEW_STRUCT_ESCAPE";
const E0205 = "E0205_STACK_CLOSURE_ESCAPE";
const E0207 = "E0207_LOCAL_VIEW_RETURN_ESCAPE";
const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";
const E0212 = "E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN";
const E0214 = "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP";
const E0216 = "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN";
const E0219 = "E0219_DROP_HOOK_CONSUMES_SELF";
const E0220 = "E0220_DIRECT_DROP_HOOK_CALL";
const E0221 = "E0221_DROP_NOTHING_TO_RELEASE";
const E0225 = "E0225_COPY_CAPTURE_NOT_COPYABLE";
const E0226 = "E0226_DROP_HOOK_ON_VIEW_TYPE";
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
}

/** C3.3 同根预约域：嵌套调用经 parent 链向上可见外层借用（core/02 §5） */
interface CallReserve {
  /** mut 形参实参的全借用：挡一切同根借用 */
  mut: Set<string>;
  /** 只读借用：挡 mut / own */
  read: Set<string>;
  /** 接收者 mut 预订（两阶段）：挡 mut / own 与存活视图读，放行瞬时读 */
  reservedMut: Set<string>;
  parent: CallReserve | null;
}

interface Binding {
  name: string;
  mutable: boolean;
  owned: boolean;
  storage: Storage;
  state: "alive" | "moved";
  ty: CoreType | null;
  /** 视图源令牌集；非视图绑定为空集 */
  origin: Set<string>;
  /**
   * 宿主锁令牌集（借用绑定 / 窄化绑定专属，core/02 §4.1、§4.3 F8）：
   * 与 origin 分离——锁只冻结宿主位置，不随绑定本身的去向流动。
   */
  lockSrc: Set<string>;
  isParam: boolean;
  mode: ParamMode;
  seq: number;
  /** S1.6 B1：drop 钩子内已 own / drop 移出的字段路径（core/02 §3.4 第 5 条）；may 并集汇合 */
  movedFields?: Set<string>;
}

/** 每函数 FlowImpl：形参令牌 → ret / mut 去向（K1 §5，C3.5 落地产物序列化） */
export interface FlowImpl {
  ret: Set<string>;
  dests: Map<string, Set<string>>;
}

interface Place {
  readonly name: string;
  readonly fields: readonly string[];
}

class Checker {
  readonly diagnostics: SemaDiagnostic[] = [];
  /** M2 §7 Q4：类型推不出而跳过的绑定 / 实参位置计数（准出报告公开） */
  unknownSites = 0;
  private stack: Binding[][] = [];
  private flow: Flow = "fall";
  private loops: LoopExits[] = [];
  private inDrop = false;
  private selfType: string | null = null;
  private readonly model: DesugarResult;
  private readonly env: InferEnv = {
    bindingType: (n) => this.lookup(n)?.ty ?? null,
    typeParamBounds: (tp) => this.curFn?.typeParamBounds?.[tp],
  };
  // ---- C3.2 视图层状态 ----
  private curFn: CoreFn | null = null;
  /** 当前返回位置的期望返回类型：函数 fn.ret / 闭包 ret（验收 B3——闭包体内 return 同样走视图逃逸检查） */
  private curRet: CoreType | null = null;
  private curTypeParams: ReadonlySet<string> = new Set();
  /** R5-M4：视图判定用形参集——约束可证非视图的 `T`（`T: TrivialCopy` 或 `T: 标量类型集`）已剔除，无约束 `T` 保守保留 */
  private viewParams: ReadonlySet<string> = new Set();
  private curImpl: FlowImpl | null = null;
  private legalRet: ReadonlySet<string> = new Set();
  /** S2.1b-2 O2：branch 臂尾表达式在其作用域内算出的来源（键为尾表达式节点） */
  private armOrg = new Map<CoreExpr, Set<string>>();
  /** 复验 R1：臂尾为 [N]T 数组时按「数组值去向」另记元素视图来源；
   * armOrg 记的是视图去向（降级后）令牌，两本账分开 */
  private armOrgArr = new Map<CoreExpr, Set<string>>();
  /** S2.1b-2 O2：已求值一次的表达式——return 先跑 checkExpr 再溯源时防重复检查 */
  private checkedOnce = new Set<CoreExpr>();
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
  private checkedMutDyn = new Set<CoreExpr>();
  /** 已分析函数的 FlowImpl（按签名表键：name / Owner.m），前向引用回退契约 */
  readonly impls = new Map<string, FlowImpl>();
  /**
   * C3.5 闭包捕获边界（E0212）：闭包岛体内，凡解析到边界层以下的
   * 外层绑定且未列入捕获清单，即隐式捕获（next/00 §6.1）。
   * depth 为进入岛时的栈深；allowed 为捕获名；reported 去重。
   */
  private closureBoundary: { depth: number; allowed: ReadonlySet<string>; reported: Set<string> } | null = null;
  /**
   * C3.5 契约令牌追踪：viewOriginTracked 求值期内经 FlowContract 回退
   * 路径产出的令牌集，用于在诊断里注明“此处使用签名契约”（K1 §5.4）。
   */
  private contractAccum: Set<string> | null = null;

  constructor(model: DesugarResult, externalImpls?: ReadonlyMap<string, FlowImpl>) {
    this.model = model;
    if (externalImpls !== undefined) {
      for (const [k, v] of externalImpls) this.impls.set(k, v);
    }
  }

  run(): void {
    for (const fn of this.model.fns) this.checkFn(fn);
  }

  private err(code: SemaCode, span: SourceSpan, message: string): void {
    this.diagnostics.push({ code, message, fixRecipe: FIX[code], span });
  }

  private isViewTy(ty: CoreType | null): boolean {
    return isView(this.model, ty, this.viewParams);
  }

  /** 栈 `dyn Trait` / `mut dyn Trait`（name 键 "dyn" / "mutdyn"）——S1.3 B1 视图公理 */
  private isDynTy(ty: CoreType | null): boolean {
    return ty !== null && ty.kind === "name" && (ty.name === "dyn" || ty.name === "mutdyn");
  }
  private isMutDynTy(ty: CoreType | null): boolean {
    return ty !== null && ty.kind === "name" && ty.name === "mutdyn";
  }

  /**
   * dyn 擦除边（S1.3 B1）：非视图源表达式的借用 Origin = 源位置根令牌
   * （local:x@seq / place:p）；`own` 移出的值与非位置（构造字面量 / 调用返回
   * 拥有值）只存在于语句级临时对象 → temp（core/03 §3.4）。
   */
  private dynEraseOrigin(e: CoreExpr, out: Set<string>): void {
    const peeled = this.peelOwn(e);
    if (peeled.owned) {
      out.add("temp");
      return;
    }
    const r = this.placeRoot(e);
    out.add(r ?? "temp");
  }

  /**
   * 视图去向的来源令牌：dyn 去向 + 非视图源走擦除边（Origin 为被擦除的源位置，
   * next/01 §2 栈 dyn 是源位置的借用胖指针）；其余按既有视图路径溯源。
   */
  private destViewOrigin(ty: CoreType | null, e: CoreExpr): { org: Set<string>; via: Set<string> } {
    const out = new Set<string>();
    const saved = this.contractAccum;
    this.contractAccum = new Set<string>();
    this.collectOriginIn(ty, e, out);
    const via = this.contractAccum;
    this.contractAccum = saved;
    if (saved !== null) for (const t of via) saved.add(t);
    return { org: out, via };
  }

  /**
   * 去向类型感知的位置溯源（S1.3 验收 B3）：构造式字段位、变体载荷位、
   * 元组 / 数组 / 容器元素位擦除为 dyn / mutdyn 时，非视图源同样走
   * dynEraseOrigin（§4.3 擦除入口——一切构造位置）；其余按类型位递归，
   * 兜底 collectOrigin。
   */
  private collectOriginIn(ty: CoreType | null, e: CoreExpr, out: Set<string>): void {
    const pk = ty === null ? null : peelNullable(ty);
    if (pk !== null && this.isMutDynTy(pk) && !this.checkedMutDyn.has(e)) {
      this.checkedMutDyn.add(e);
      if (!this.placeMutable(e)) {
        this.err(E0106, e.span, `mut dyn 借用需要可变位置（var 或 mut 形参）`);
      } else {
        this.checkFrozen(e, e.span, "mut dyn 借用");
      }
    }
    if (pk !== null && this.isDynTy(pk)) {
      const src = this.inferType(e);
      // 非视图、以及有自己存储的记录：借宿主。只含视图的记录只继承视图 Origin。
      // 有自己存储的记录（含枚举）再加擦除边。纯切片 / str 只继承视图 Origin，否则字面量会变成临时。
      if (src === null || !this.isViewTy(src)) {
        this.dynEraseOrigin(e, out);
        return;
      }
      if (this.recordHasStorage(src)) this.dynEraseOrigin(e, out);
    }
    // S2.1b 复验 R1：表达式定型为 [N]T 时按去向分两种——
    // 去向 []T：隐式降级（core/01 §2），视图源 = 数组的存储位置；
    // 去向数组或未知：按值语义逐元素溯源，不降级
    const et0 = this.inferType(e);
    if (et0 !== null && et0.kind === "array") {
      if (e.kind === "branch") {
        // 分支按臂级处理：切片去向逐臂降级取存储位置（mut 形参臂保 place:
        // 令牌）；数组去向取 armOrgArr 记忆的元素视图来源（非降级令牌）
        for (const arm of e.arms) {
          const tail = armTailExpr(arm);
          if (tail === null) continue;
          if (pk !== null && pk.kind === "slice") {
            out.add(this.placeRoot(tail) ?? "temp");
          } else {
            const s = this.armOrgArr.get(tail);
            if (s !== undefined) for (const t of s) out.add(t);
            else this.collectOriginIn(pk, tail, out);
          }
        }
        if (e.fallthrough) this.collectOriginIn(pk, e.cond, out);
        return;
      }
      // 去向是 []T 切片才是降级；array<view> 本身也是 isView，须按 kind 窄判
      if (pk !== null && pk.kind === "slice") {
        out.add(this.placeRoot(e) ?? "temp");
        return;
      }
      this.collectOrigin(e, out);
      return;
    }
    switch (e.kind) {
      case "struct":
      case "alloc": {
        const slotTys = this.literalSlotTypes(e);
        e.fields.forEach((f, i) => this.collectOriginIn(slotTys[i] ?? null, f, out));
        return;
      }
      case "seq": {
        // 元组 / 数组字面量与 new 操作数的元素位：位型由去向类型逐位对齐
        const elems = seqSlotTypes(pk, e.exprs.length);
        if (elems !== null) {
          e.exprs.forEach((x, i) => this.collectOriginIn(elems![i] ?? null, x, out));
          return;
        }
        for (const x of e.exprs) this.collectOrigin(x, out);
        return;
      }
      case "call": {
        if (e.callee.kind === "opaque" && e.callee.path !== null) {
          // 枚举 / 错误变体构造：载荷位按载荷类型溯源（dyn 载荷 = 擦除边）
          const path = e.callee.path;
          const en = path.length >= 2 ? this.model.enums.get(path[path.length - 2] ?? "") : undefined;
          const v = en?.variants.find((x) => x.name === path[path.length - 1]);
          if (v !== undefined) {
            e.args.forEach((a, i) => this.collectOriginIn(v.payload[i] ?? null, a.expr, out));
            return;
          }
        }
        break;
      }
      default:
        break;
    }
    this.collectOrigin(e, out);
  }

  private classify(ty: CoreType | null): Storage {
    if (ty !== null && ty.kind === "name" && ty.args.length === 0 && this.curTypeParams.has(ty.name)) {
      const bounds = this.curFn?.typeParamBounds?.[ty.name] ?? [];
      if (bounds.includes("TrivialCopy")) return "trivial";
      // P-23 §2.3 第 7 条（P-17 §2.4 规则 3）：类型集界全部候选均 TrivialCopy → T 按值复制
      if (
        bounds.some(
          (b) =>
            b in BUILTIN_TYPE_SET_ALIASES &&
            BUILTIN_TYPE_SET_ALIASES[b]!.every(
              (m) => storageClass(this.model, { kind: "name", name: m, args: [] }) === "trivial",
            ),
        )
      ) {
        return "trivial";
      }
      if (bounds.includes("SharedValue")) return "shared";
      return "unique";
    }
    return storageClass(this.model, ty);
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

  /**
   * E0212 隐式捕获守卫：闭包岛体内解析到边界层以下的外层绑定即报。
   * 捕获名放行（捕获本身在建捕获表处已按 mode 检查），每名报一次。
   */
  private captureGuard(name: string, span: SourceSpan): void {
    const cb = this.closureBoundary;
    if (cb === null || cb.allowed.has(name) || cb.reported.has(name)) return;
    const d = this.lookupDepth(name);
    if (d < 0 || d >= cb.depth) return;
    cb.reported.add(name);
    this.err(E0212, span, `闭包体引用了未列入捕获清单的外层绑定 ${name}（隐式捕获禁止，next/00 §6.1）`);
  }

  private rootPath(e: CoreExpr): Place | null {
    const fields: string[] = [];
    let cur = e;
    for (;;) {
      if (cur.kind === "field") {
        fields.unshift(cur.name);
        cur = cur.target;
      } else if (cur.kind === "index") {
        // 下标折回当前路径根（元素级精度属 R3，预约 / 冻结按容器根判定）
        cur = cur.target;
      } else if (cur.kind === "unwrap") {
        cur = cur.inner;
      } else break;
    }
    if (cur.kind === "ident" || cur.kind === "self") {
      const nm = cur.kind === "self" ? "self" : cur.name;
      this.captureGuard(nm, cur.span);
      return { name: nm, fields };
    }
    return null;
  }

  /** 位置表达式是否经过字段或下标投影（结构性活位置，core/02 §3.3）；`unwrap` 不算投影。 */
  private hasProjection(e: CoreExpr): boolean {
    let cur = e;
    for (;;) {
      if (cur.kind === "field" || cur.kind === "index") return true;
      if (cur.kind === "unwrap") cur = cur.inner;
      else return false;
    }
  }

  private peelOwn(e: CoreExpr): { owned: boolean; expr: CoreExpr } {
    let owned = false;
    let cur = e;
    while (cur.kind === "own") {
      owned = true;
      cur = cur.inner;
    }
    return { owned, expr: cur };
  }

  private checkFn(fn: CoreFn): void {
    this.inDrop = fn.isDrop;
    this.selfType = fn.owner;
    this.flow = "fall";
    this.loops = [];
    this.curFn = fn;
    this.curRet = fn.ret;
    this.curTypeParams = new Set(fn.typeParams);
    this.viewParams = new Set(
      fn.typeParams.filter((n) => {
        const bs = fn.typeParamBounds?.[n] ?? [];
        return !bs.some((b) => b === "TrivialCopy" || b in BUILTIN_TYPE_SET_ALIASES);
      }),
    );
    this.curImpl = { ret: new Set(), dests: new Map() };
    this.seqCounter = fn.params.length;
    this.frameScopeSeqs = [0];
    this.checkedMutDyn = new Set();
    // self 形参的类型来自 impl 目标模式，其中的 impl 形参由已构造的接收者绑定
    // （Vec<视图> 根本无法构造，故 self: Vec<T> 中的 T 不会是视图），不按未约束形参保守判视
    for (const p of fn.params) this.checkViewContainer(p.ty, p.span, p.isSelf ? EMPTY_PARAMS : this.viewParams);
    this.checkViewContainer(fn.ret, fn.span);
    // E0226：视图类型不得定义用户 drop 钩子（core/02 §3.4 第 9 条）。
    // self 的 impl 形参由被销毁值绑定，不按未约束形参判视（与 512 行同口径）——
    // `impl<T> W<T>` 的 drop 合法（P-24 §5 全异参数），`impl<T> W<[]T>` 仍按结构含视图而拒
    const dropSelfTy = fn.params.find((p) => p.isSelf)?.ty ?? null;
    if (fn.isDrop && fn.owner !== null && dropSelfTy !== null && isView(this.model, dropSelfTy, EMPTY_PARAMS)) {
      this.err(E0226, fn.span, `视图类型 ${fn.owner} 不得定义 drop 钩子`);
    }
    const tp = this.curTypeParams;
    const legalRet = new Set<string>(["static"]);
    const bindings = fn.params.map((p, i): Binding => {
      const view = isView(this.model, p.ty, this.viewParams);
      if (view) legalRet.add(`in:${p.name}`);
      if (placeCanEscape(this.model, p, tp)) legalRet.add(`place:${p.name}`);
      const mutDyn = this.isMutDynTy(p.ty);
      return {
        name: p.name,
        // mut 与 own 形参都是可变位置：own 形参归被调方所有，可出借 mut 亦可重赋值；
        // `mut dyn` 形参是独占借用胖指针，可变来源写在类型里（TypeDyn.mode）
        mutable: p.mode !== null || mutDyn,
        owned: p.mode === "own",
        storage: this.classify(p.ty),
        state: "alive" as const,
        ty: p.ty,
        origin: view ? new Set([`in:${p.name}`]) : new Set(),
        lockSrc: new Set(),
        isParam: true,
        mode: p.mode ?? (mutDyn ? "mut" : null),
        seq: i,
      };
    });
    this.legalRet = legalRet;
    this.stack = [bindings];
    this.checkStmt(fn.body);
    // checkStmt 经 this 改写 flow；TS 不跟踪方法副作用，显式取当前值
    const endFlow: Flow = this.flow as Flow;
    if (endFlow !== "return") this.dropFrame(0);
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

  private checkStmts(stmts: readonly CoreStmt[]): void {
    for (const s of stmts) {
      if (this.flow !== "fall") return;
      this.checkStmt(s);
    }
  }

  private checkBlock(stmts: readonly CoreStmt[]): void {
    this.stack.push([]);
    this.checkStmts(stmts);
    if (this.flow !== "return") this.dropFrame(this.stack.length - 1);
    // S2.1b-2 O2（验收 B1）：块尾表达式的来源在块作用域弹出前算出并记忆——
    // 臂内 `val t` 绑定在本帧内可查，否则溯源只看到 {unknown}（误报）
    const last = stmts[stmts.length - 1];
    if (last !== undefined && last.kind === "expr") {
      const le = last.expr;
      this.armOrg.set(le, this.viewOrigin(le));
      if (this.inferType(le)?.kind === "array") {
        const s = new Set<string>();
        this.collectOrigin(le, s);
        this.armOrgArr.set(le, s);
      }
    }
    this.stack.pop();
  }

  private cloneOf(stack: Binding[][]): Binding[][] {
    return stack.map((frame) =>
      frame.map((b) => ({
        ...b,
        origin: new Set(b.origin),
        lockSrc: new Set(b.lockSrc),
        ...(b.movedFields !== undefined ? { movedFields: new Set(b.movedFields) } : {}),
      })),
    );
  }

  /** NeedsDrop 且仍由调用方拥有、尚未移交。平凡值和借用形参不析构。 */
  private needsDrop(b: Binding): boolean {
    return b.owned && b.storage !== "trivial" && b.state === "alive";
  }

  /** 声明逆序。已经 Moved 的跳过，避免和显式 own / drop 双重释放。 */
  private dropFrame(i: number): void {
    const frame = this.stack[i];
    if (frame === undefined) return;
    for (let j = frame.length - 1; j >= 0; j--) {
      const b = frame[j];
      if (b !== undefined && this.needsDrop(b)) b.state = "moved";
    }
  }

  private dropAll(): void {
    for (let i = this.stack.length - 1; i >= 0; i--) this.dropFrame(i);
  }

  /** 无标号投最内层；有标号从内向外找匹配循环，找不到就忽略（解析器已拦）。 */
  private jumpLoop(kind: "break" | "continue", label: string | null): void {
    let loop: LoopExits | undefined;
    if (label === null) {
      loop = this.loops[this.loops.length - 1];
    } else {
      for (let i = this.loops.length - 1; i >= 0; i--) {
        const candidate = this.loops[i];
        if (candidate !== undefined && candidate.label === label) {
          loop = candidate;
          break;
        }
      }
    }
    if (loop === undefined) return;
    const shot = this.cloneOf(this.stack);
    if (kind === "break") loop.breaks.push(shot);
    else loop.continues.push(shot);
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
        const movedFields = new Set<string>();
        for (const alt of alts) for (const f of alt[i]?.[j]?.movedFields ?? []) movedFields.add(f);
        if (movedFields.size > 0) slot.movedFields = movedFields;
        // 视图源按 may 并集汇合（任一路径写入都计入）
        const u = new Set<string>();
        for (const alt of alts) {
          for (const t of alt[i]?.[j]?.origin ?? []) u.add(t);
        }
        slot.origin = u;
      }
    }
  }

  private checkBranch(e: Extract<CoreExpr, { kind: "branch" }>): void {
    this.checkExpr(e.cond);
    if (this.flow !== "fall") return;
    const parent = this.stack;
    const saved = this.flow;
    const normal: Binding[][][] = [];
    let returned = false;
    for (const arm of e.arms) {
      this.stack = this.cloneOf(parent);
      this.flow = "fall";
      this.checkStmts(arm);
      // S2.1b-2 O2：臂尾来源在臂作用域存活时计算并记忆（臂内绑定、模式绑定）；
      // 块形态臂在 checkBlock 内已记过（作用域更深），不覆盖
      const tail = armTailExpr(arm);
      if (tail !== null && !this.armOrg.has(tail)) {
        this.armOrg.set(tail, this.viewOrigin(tail));
        if (this.inferType(tail)?.kind === "array") {
          const s = new Set<string>();
          this.collectOrigin(tail, s);
          this.armOrgArr.set(tail, s);
        }
      }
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

  private checkLoop(e: Extract<CoreExpr, { kind: "loop" }>): void {
    // S2.1：while 的 cond 每次迭代求值，属迭代级折叠域（next/07 §4 措辞“迭代入口”）；
    // for 的 iter 只求值一次，留在循环外作用域。
    const iterOnce = e.iter !== null;
    if (!iterOnce) this.frameScopeSeqs.push(this.seqCounter);
    if (e.cond !== null) {
      const mark = this.stmtHooks.length;
      this.checkExpr(e.cond);
      // while 条件里的钩子临时值在本轮条件求值后析构；for 的迭代源不在这里。
      if (!iterOnce) this.stmtHooks.length = mark;
    }
    if (this.flow !== "fall") {
      if (!iterOnce) this.frameScopeSeqs.pop();
      return;
    }
    const parent = this.stack;
    const entry = this.cloneOf(parent);
    const bucket: LoopExits = { label: e.label, breaks: [], continues: [] };
    this.loops.push(bucket);
    const saved = this.flow;
    this.stack = this.cloneOf(parent);
    this.flow = "fall";
    if (iterOnce) this.frameScopeSeqs.push(this.seqCounter);
    this.checkStmts(e.body);
    this.frameScopeSeqs.pop();
    const bodyFlow = this.flow;
    const bodyStack = this.stack;
    this.loops.pop();
    this.stack = parent;
    this.flow = saved;
    const backEdges = [...bucket.continues];
    if (bodyFlow === "fall") backEdges.push(bodyStack);
    this.noteBackEdges(parent, entry, backEdges, e.span);
    // S2.1b-2 O1：出环汇合 = 父栈 ∪ 体尾 ∪ 各 break / continue 边——
    // 循环体内对外层绑定的视图源吸收（克隆栈上）必须写回父栈，否则 `return o` 漏查
    const alts: Binding[][][] = [parent, ...bucket.breaks, ...bucket.continues];
    if (bodyFlow === "fall") alts.push(bodyStack);
    this.phiMoved(parent, alts);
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
          if (!was.owned || was.storage === "trivial") continue;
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

  /** 岛：mask / uncheck / 闭包。栈、控制流和 break 都不外溢。
   *  extraBinds：闭包环境盒绑定（own / copy 捕获）压栈顶，体内解析到捕获值而非外层已移交位。
   *  freshFrame：闭包是独立执行帧（其 new stack 分配死于闭包返回），压新的 LocalFrame 水位；
   *  mask / uncheck 岛与宿主同帧，不压。 */
  private island(body: readonly CoreStmt[], extraBinds: Binding[] = [], freshFrame = false): void {
    const savedStack = this.stack;
    const savedFlow = this.flow;
    const savedLoops = this.loops;
    this.stack = this.cloneOf(savedStack);
    if (extraBinds.length > 0) this.stack.push(extraBinds);
    this.flow = "fall";
    this.loops = [];
    if (freshFrame) this.frameScopeSeqs.push(this.seqCounter);
    this.checkStmts(body);
    if (freshFrame) this.frameScopeSeqs.pop();
    this.stack = savedStack;
    this.flow = savedFlow;
    this.loops = savedLoops;
  }

  private checkStmt(st: CoreStmt): void {
    this.stmtHookMarks.push(this.stmtHooks.length);
    this.checkStmtBody(st);
    const mark = this.stmtHookMarks.pop();
    if (mark !== undefined) this.stmtHooks.length = mark;
  }

  private checkStmtBody(st: CoreStmt): void {
    switch (st.kind) {
      case "block":
        this.checkBlock(st.stmts);
        break;
      case "bind":
        this.checkBind(st);
        break;
      case "assign":
        this.checkAssign(st);
        break;
      case "return":
        this.checkReturn(st.value, st.span);
        this.dropAll();
        this.flow = "return";
        break;
      case "raise":
        // C3.2：错误载荷是比一切栈源长寿的去向，视图不得进入（core/03 §3.1）
        if (st.value !== null && this.isViewTy(this.inferType(st.value))) {
          this.err(E0203, st.span, "视图不得进入错误载荷：错误去向比一切栈源长寿");
        }
        // 与 return 同构：投递值按返回规则消费，随后全量析构并发散。
        this.checkReturn(st.value, st.span, true);
        this.dropAll();
        this.flow = "return";
        break;
      case "break":
        this.jumpLoop("break", st.label);
        break;
      case "continue":
        this.jumpLoop("continue", st.label);
        break;
      case "expr":
        this.checkExpr(st.expr);
        break;
    }
  }

  private inferType(e: CoreExpr): CoreType | null {
    return inferType(this.model, e, this.env);
  }

  /** 借用绑定的类型：选择路径从宿主类型下钻（host 已在条件处求过值，不重复检查） */
  private borrowTy(st: Extract<CoreStmt, { kind: "bind" }>): CoreType | null {
    if (st.ty !== null) return st.ty;
    if (st.host === null || st.sel === null) return null;
    const hostTy = this.inferType(st.host);
    if (hostTy === null) return null;
    return selType(this.model, hostTy, st.sel);
  }

  private checkBind(st: Extract<CoreStmt, { kind: "bind" }>): void {
    const frame = this.stack[this.stack.length - 1];
    if (st.borrow === "borrow" || st.borrow === "consume") {
      // 借用绑定产生点（core/02 §4.3）：host 已在 cond / 前置 own 语句处求值，
      // init 是 opaque 占位；borrow 建非拥有绑定，consume 建拥有绑定。
      const ty = this.borrowTy(st);
      if (ty === null && st.ty === null) { this.unknownSites++; skip("borrow-bind", "capability", `${st.name}@${st.span.startLine}`); }
      // 视图载荷的借用绑定经宿主溯源：形参宿主记 In，局部视图宿主并入其 Origin
      // （core/02 §4.6 / core/03 §2；宿主临时值的 Live 覆盖整个模式语句，不查 Temp）
      const origin = new Set<string>();
      if (isView(this.model, ty, this.viewParams) && st.host !== null) {
        this.hostViewOrigin(st.host, origin);
      }
      // 宿主锁（core/02 §4.1–§4.4）：借用绑定存活期宿主锁定。
      // for 元素 / 窄化（sel whole）锁全宿主；模式载荷仅 UniqueMove 锁（§4.1 表）；
      // consume 绑定消费宿主（Moved），不加锁。
      const seg0 = st.sel !== null && st.sel.length === 1 ? st.sel[0]?.kind : null;
      const storage = this.classify(ty);
      const needLock =
        st.borrow === "borrow" &&
        (seg0 === "elem" || seg0 === "whole" || storage === "unique");
      // 拥有关系同样按 §4.1 表分流：只有 UniqueMove 载荷是借用绑定（三禁忌）；
      // TrivialCopy 为按位复制、SharedValue 为 retain 出的独立值，可 own；
      // 类型未知（含 vnext 构造器）按 Q4 不报，同按独立值处理。
      if (ty === null) skip("borrow-classify", "capability", `${st.name}@${st.span.startLine}`);
      frame.push({
        name: st.name,
        mutable: st.borrow === "consume",
        owned: st.borrow === "consume" || storage !== "unique",
        storage,
        state: "alive",
        ty,
        origin,
        lockSrc: needLock ? this.hostLockTokens(st.host) : new Set(),
        isParam: false,
        mode: null,
        seq: this.seqCounter++,
      });
      return;
    }
    const peeled = this.peelOwn(st.init);
    const ty = st.ty ?? this.inferType(st.consuming || peeled.owned ? peeled.expr : st.init);
    if (ty !== null && ty.kind === "unknown") {
      // 声明注解解析为 unknown（borrow 等 M5 词）按未知类型口径免归类，
      // 只查初始化式内部（Q4 未知不报；登记 unknownSites）
      this.unknownSites++;
      skip("bind-ann", "gated", `${st.name}@${st.span.startLine}`);
      this.checkExpr(st.init);
    } else {
      this.consumeInit(st.init, st.consuming, ty);
    }
    if (ty === null && st.ty === null) { this.unknownSites++; skip("bind-type", "capability", `${st.name}@${st.span.startLine}`); }
    const origin = new Set<string>();
    if (isView(this.model, ty, this.viewParams)) {
      const { org, via } = this.destViewOrigin(ty, st.init);
      for (const t of org) origin.add(t);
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
      ty,
      origin,
      lockSrc: new Set(),
      isParam: false,
      mode: null,
      seq: this.seqCounter++,
    });
  }

  private indexOpCall(e: Extract<CoreExpr, { kind: "index" }>): Extract<CoreExpr, { kind: "call" }> | null {
    const t = this.inferType(e.target);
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

  private checkAssign(st: Extract<CoreStmt, { kind: "assign" }>): void {
    const b = this.lookup(st.base);
    // c[i] = v 且容器实现了 @operator("[]=")：按 (mut self, idx, val) 方法调用检查
    if ((st.op === undefined || st.op === "=") && st.indexed && b !== null && st.indexes.length > 0) {
      const containerTy = st.fields.length > 0 ? this.placeType(b, st.fields) : b.ty;
      const cBase = containerTy !== null ? autoDeref(containerTy) : null;
      const sig = cBase !== null ? selectOperator(this.model, cBase, "[]=", 3)?.ms.sig : undefined;
      if (sig !== undefined && sig.params.length === 3) {
        let lvExpr: CoreExpr =
          st.base === "self" ? { kind: "self", span: st.span } : { kind: "ident", name: st.base, span: st.span };
        for (const f of st.fields) lvExpr = { kind: "field", target: lvExpr, name: f, optional: false, span: st.span };
        for (const ix of st.indexes.slice(0, -1)) this.checkExpr(ix);
        const idxExpr = st.indexes[st.indexes.length - 1]!;
        const saved = this.callReserve;
        this.callReserve = { mut: new Set(), read: new Set(), reservedMut: new Set(), parent: saved };
        this.checkReceiver(lvExpr, "mut");
        this.checkArg({ mode: null, expr: idxExpr, span: idxExpr.span }, sig.params[1]!);
        this.checkArg({ mode: null, expr: st.value, span: st.value.span }, sig.params[2]!);
        this.callReserve = saved;
        return;
      }
    }
    for (const ix of st.indexes) this.checkExpr(ix);
    const before = b?.state;
    const n0 = this.diagnostics.length;
    const destTy =
      b === null ? null
      : st.fields.length > 0 ? this.placeType(b, st.fields)
      : st.indexed ? (b.ty !== null ? elemType(b.ty) : null)
      : b.ty;
    if (st.op !== undefined && st.op !== "=") {
      if (b !== null && b.state === "moved") {
        this.err(E0201, st.span, `绑定 ${st.base} 已移交，不能参与复合赋值 ${st.op}`);
        return;
      }
      const dBase = destTy !== null ? autoDeref(destTy) : null;
      const sig =
        dBase !== null ? selectOperator(this.model, dBase, st.op.slice(0, -1), 2)?.ms.sig : undefined;
      if (sig !== undefined && sig.params.length === 2) {
        let lvExpr: CoreExpr =
          st.base === "self" ? { kind: "self", span: st.span } : { kind: "ident", name: st.base, span: st.span };
        for (const f of st.fields) lvExpr = { kind: "field", target: lvExpr, name: f, optional: false, span: st.span };
        const saved = this.callReserve;
        this.callReserve = { mut: new Set(), read: new Set(), reservedMut: new Set(), parent: saved };
        this.reserveAdd(lvExpr, "read");
        this.checkArg({ mode: null, expr: st.value, span: st.value.span }, sig.params[1]!);
        this.callReserve = saved;
      } else {
        this.consumeInit(st.value, false, destTy);
      }
    } else {
      this.consumeInit(st.value, false, destTy);
    }
    if (b !== null && this.rejectSameRootValue(b, st.value, st.span)) return;
    if (b === null) return;
    // E0219：drop 钩子里禁整体覆写 self（字段级写放开，core/02 §3.4 第 5 条）
    if (this.inDrop && st.base === "self" && st.fields.length === 0 && !st.indexed) {
      this.err(E0219, st.span, "drop 钩子里不能整体覆写 self");
      return;
    }
    if (!b.mutable) {
      this.err(E0106, st.span, `不能给只读绑定 ${st.base} 赋值`);
      return;
    }
    // C3.3：存活视图 / 借用绑定冻结其源位置（下标写入按根级保守判定）
    if (this.frozenPlace(st.base, st.fields, st.span, "赋值")) return;
    if (st.fields.length === 0 && !st.indexed) {
      // 覆写三步：右值已经求过。仍 Alive 的旧值在此静默析构，然后标回 Alive。
      // 右值用 own 消费了左值时，状态已是 Moved，不再析构旧值，直接标回 Alive。
      // 进入前已 Moved、右值又撞上它并新报了错的，不复活。
      if (before === "moved" && b.state === "moved" && this.diagnostics.length > n0) return;
      b.state = "alive";
      this.absorbAssign(b, st);
      return;
    }
    if (b.state === "moved") {
      this.err(E0201, st.span, `绑定 ${st.base} 已移交，不能再写它的字段`);
      return;
    }
    this.absorbAssign(b, st);
  }

  /**
   * 变异点：清空函数体（return false）则形参声明序不查。
   * 写入形参的视图，Origin 指向后声明的形参，且不是从视图转手，报 E0203。
   */
  private paramOutlivesSource(dest: Binding, token: string, value: CoreExpr | null): boolean {
    if (!dest.isParam) return false;
    const inf = this.tokInfo(token);
    if (inf === null || (inf.kind !== "place" && inf.kind !== "in" && inf.kind !== "local")) return false;
    const src = this.lookup(inf.name);
    if (src === null || !src.isParam || src.seq <= dest.seq) return false;
    if (this.originIsViewHandoff(token, src)) return false;
    // 整值 own、以及只读纯视图字段，都不让视图依赖后声明形参的槽。mk(v) 这种借用仍报。
    if (value !== null && !this.borrowsParamStorage(value, src.name)) return false;
    return true;
  }

  /** 表达式是否借用 name 的存储。整值 own 和纯视图字段转手不算。 */
  private borrowsParamStorage(e: CoreExpr, name: string, moved = false): boolean {
    if (e.kind === "own") return this.borrowsParamStorage(e.inner, name, true);
    if (e.kind === "unwrap") return this.borrowsParamStorage(e.inner, name, moved);
    switch (e.kind) {
      case "ident":
      case "self": {
        const n = e.kind === "self" ? "self" : e.name;
        if (n !== name) return false;
        return !moved;
      }
      case "field": {
        let host: CoreExpr = e.target;
        while (host.kind === "own" || host.kind === "unwrap") host = host.inner;
        if (host.kind === "ident" || host.kind === "self") {
          const n = host.kind === "self" ? "self" : host.name;
          if (n === name) {
            const ht = this.inferType(host);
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

  /** C3.2：写入视图去向时按两档合法性吸收右值 Origin（core/03 §3.3a K1-I0 / §3.7） */
  private absorbAssign(b: Binding, st: Extract<CoreStmt, { kind: "assign" }>): void {
    const destTy =
      st.fields.length > 0 ? this.placeType(b, st.fields)
      : st.indexed ? (b.ty !== null ? elemType(b.ty) : null)
      : b.ty;
    if (!this.isViewTy(destTy)) return;
    const { org, via } = this.destViewOrigin(destTy, st.value);
    this.absorbDest(b, org, st.span, via, st.value);
  }

  /**
   * 去向合法性：mut 形参去向只收 Static / In / env（§3.3a 两档）；
   * 局部去向拒 Temp（§3.4）与比目标短命的 local 令牌（声明序比较）。
   * via 为契约路径产出的令牌——命中时在诊断末尾注明“此处使用签名契约”（K1 §5.4）。
   */
  private absorbDest(b: Binding, org: ReadonlySet<string>, span: SourceSpan, via?: ReadonlySet<string>, value: CoreExpr | null = null): void {
    if (org.size === 0) return;
    const contractNote = (bad: readonly string[]): string =>
      via !== undefined && bad.some((t) => via.has(t)) ? "；此处使用签名契约" : "";
    const unknownNote = (bad: readonly string[]): string =>
      bad.includes("unknown")
        ? "；unknown = 检查器证不出该表达式的来源（未建模形态或解析失败的名字），按默认拒绝处理——改用具名绑定或规范已覆盖的写法"
        : "";
    if (b.isParam && b.mode === "mut") {
      const bad = [...org].filter((t) => t !== "static" && t !== "env" && !t.startsWith("in:"));
      if (bad.length > 0) {
        this.err(E0203, span, `写入 mut 去向 ${b.name} 的视图含非法令牌 ${bad.join("、")}；mut 去向只收 In / Static${contractNote(bad)}${unknownNote(bad)}`);
      }
      if (this.curImpl !== null) {
        const d = this.curImpl.dests.get(b.name) ?? new Set<string>();
        for (const t of org) {
          if (t === "static" || t === "env" || t.startsWith("in:")) d.add(t);
        }
        this.curImpl.dests.set(b.name, d);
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
        if (!t.startsWith("local:")) continue;
        const inf = this.tokInfo(t);
        if (inf !== null && inf.seq > b.seq) {
          this.err(E0203, span, `视图来源 ${b.name} 先于其源绑定死亡：目标比来源更长寿${contractNote([t])}`);
        }
      }
    }
    for (const t of org) b.origin.add(t);
  }

  /** 绑定初始化或赋值右值：own 移交，栈 dyn/mut dyn 去向按借用求值，纯路径按复制规则，其余只检查内部调用。 */
  private consumeInit(expr: CoreExpr, consuming: boolean, destTy: CoreType | null = null): void {
    const peeled = this.peelOwn(expr);
    // 元组 / 数组字面量的元素是同级字段：把去向类型交给 `seq` / 未标注的 `arrlit` 分支，元素按位型计算 Origin（S0-B1）
    if (destTy !== null && ((peeled.expr.kind === "seq" && peeled.expr.op === undefined) || (peeled.expr.kind === "arrlit" && peeled.expr.elem === null))) {
      this.seqWant = { e: peeled.expr, ty: destTy };
    }
    if (consuming || peeled.owned) this.ownPlace(peeled.expr);
    else if (destTy !== null && this.isDynTy(peelNullable(destTy))) this.checkExpr(expr);
    // 用户下标算符的操作数是调用实参。rootPath 会把它收成容器本身，copyPlace 就不再看 own。
    else if (expr.kind === "index" && this.indexOpCall(expr) !== null) this.checkExpr(expr);
    else if (this.rootPath(expr) !== null) this.copyPlace(expr);
    else this.checkExpr(expr);
    this.seqWant = null;
  }

  /** `consumeInit` 交给 `seq` / 未标注 `arrlit` 字面量的去向类型；只在同一表达式上生效，用完即清 */
  private seqWant: { readonly e: CoreExpr; readonly ty: CoreType } | null = null;

  private checkExprOnce(e: CoreExpr): void {
    if (this.checkedOnce.has(e)) return;
    this.checkedOnce.add(e);
    this.checkExpr(e);
  }

  private checkReturn(value: CoreExpr | null, span: SourceSpan, skipView = false): void {
    if (value === null) return;
    // S2.1b-2 O2：branch 值先求值——臂内绑定的来源在臂作用域内算好再溯源
    if (!skipView && value.kind === "branch") this.checkExprOnce(value);
    if (!skipView) this.checkRetView(value, span);
    const peeled = this.peelOwn(value);
    if (peeled.owned) {
      this.ownPlace(peeled.expr);
      return;
    }
    // S1.3 B1：视图返回（含 `T → dyn` 隐式擦除）是借用/视图转发，不是拥有值移交
    const rt = this.curRet;
    if (!skipView && isView(this.model, rt, this.viewParams)) {
      this.checkExprOnce(value);
      return;
    }
    // 用户下标算符：返回的是调用结果，不是容器。先走调用，避免 rootPath 把 `p[own v]` 当成返回 p。
    if (value.kind === "index" && this.indexOpCall(value) !== null) {
      this.checkExprOnce(value);
      return;
    }
    const path = this.rootPath(value);
    if (path !== null && path.fields.length === 0) {
      const b = this.lookup(path.name);
      if (b === null) return;
      if (b.state === "moved") {
        this.err(E0201, span, `绑定 ${path.name} 已移交，不能返回`);
        return;
      }
      if (b.storage === "unique" || b.storage === "shared") {
        if (!b.owned) {
          this.err(E0211, span, `不能把借用的 ${path.name} 当作拥有值返回`);
          return;
        }
        b.state = "moved";
      }
      return;
    }
    // S1.6 B1：return 字段 / 下标位置是隐式移出，UniqueMove 走 E0211（core/02 §3.1 第 5 条）
    if (path !== null && this.hasProjection(value)) {
      this.copyPlace(value);
      return;
    }
    this.checkExprOnce(value);
  }

  /**
   * C3.2 返回视图溯源（core/03 §3.3）：Origin(e) ⊆ Legal(ret)，
   * Legal(ret) = {Static} ∪ {In(p)} ∪ {Place(p) | p 落点为调用方位置}。
   * 返回类型为闭包时按栈闭包逃逸报 E0205；零捕获字面量在构造点豁免（F5）。
   */
  private checkRetView(value: CoreExpr, span: SourceSpan): void {
    const rt = this.curRet;
    if (!isView(this.model, rt, this.viewParams)) return;
    // 栈闭包逃逸（core/03 §1.1 两分 (b) / §3.5）：fn 类型值不得离开本次调用，
    // 唯一豁免是构造点的零捕获字面量（F5）——包括直接返回 fn 形参（E0205-N2）
    if (rt !== null && rt.kind === "closure") {
      if (value.kind === "closure" && value.captures.length === 0) return;
      this.err(E0205, span, "fn 类型值不得离开本次调用（可能含借用捕获的栈闭包）");
      return;
    }
    const { org, via } = this.destViewOrigin(rt, value);
    const bad = [...org].filter((t) => !this.legalRet.has(this.tokRootForm(t)));
    if (bad.length > 0) {
      const note = bad.some((t) => via.has(t)) ? "；此处使用签名契约" : "";
      const unk = bad.includes("unknown")
        ? "；unknown = 检查器证不出该表达式的来源（未建模形态或解析失败的名字），按默认拒绝处理——改用具名绑定或规范已覆盖的写法"
        : "";
      this.err(E0207, span, `返回视图的来源 ${bad.join("、")} 不在 Legal(ret) 中（局部 / own 形参 / 临时值不得作源）${note}${unk}`);
    }
    if (this.curImpl !== null) {
      for (const t of org) {
        if (t === "static" || t === "env" || t.startsWith("in:") || t.startsWith("place:")) {
          this.curImpl.ret.add(this.tokRootForm(t));
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // C3.2 来源令牌演算（core/03 §2 路径规则 / §3.6–§3.7 摘要应用）
  // -------------------------------------------------------------------------

  /** 视图类型表达式的来源令牌集；非视图表达式恒为空集 */
  private viewOrigin(e: CoreExpr): Set<string> {
    return this.viewOriginTracked(e).org;
  }

  /**
   * C3.5 契约令牌追踪：org 为来源令牌；via 为本次求值内经 FlowContract
   * 回退路径产出的令牌——诊断用它注明“此处使用签名契约”（K1 §5.4）。
   */
  private viewOriginTracked(e: CoreExpr): { org: Set<string>; via: Set<string> } {
    const out = new Set<string>();
    const saved = this.contractAccum;
    this.contractAccum = new Set<string>();
    const ty = this.inferType(e);
    // S2.1b 验收 B3 / 复验 R1：`[N]T` 隐式降级为 `[]T`（core/01 §2）只在
    // 「数组值被当作视图消费」时触发——视图源 = 数组的存储位置；
    // 去向仍是数组的位由 collectOriginIn 逐元素对齐，不在此降级
    if (ty !== null && ty.kind === "array" && !this.containsUserDrop(ty.elem) && !this.isViewTy(ty.elem)) {
      if (e.kind === "branch") {
        // 臂尾为数组的分支降级：逐臂取其存储位置（mut 形参臂保 place: 令牌）
        for (const arm of e.arms) {
          const tail = armTailExpr(arm);
          if (tail === null) continue;
          out.add(this.placeRoot(tail) ?? "temp");
        }
        if (e.fallthrough) out.add(this.placeRoot(e.cond) ?? "temp");
      } else {
        out.add(this.placeRoot(e) ?? "temp");
      }
      const via2 = this.contractAccum;
      this.contractAccum = saved;
      if (saved !== null) for (const t of via2) saved.add(t);
      return { org: out, via: via2 };
    }
    this.collectOrigin(e, out);
    // S2.1b-2 O5（验收 M2）：类型算不出、或算得出是视图但来源为空——
    // 都是“证不出”（P-22），记 {unknown}，去向一律拒
    if (out.size === 0 && (ty === null || this.isViewTy(ty))) out.add("unknown");
    const via = this.contractAccum;
    this.contractAccum = saved;
    if (saved !== null) for (const t of via) saved.add(t);
    return { org: out, via };
  }

  /** 按路径规则收集 e 的来源：以最后一条视图边 / 共享边为准 */
  private collectOrigin(e: CoreExpr, out: Set<string>): void {
    // 注：[N]T 数组的降级溯源不在此判——viewOriginTracked / collectOriginIn
    // 按「去向是否视图」分流后才会走到这里（复验 R1）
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
      case "unwrap":
        this.collectOrigin(e.inner, out);
        return;
      case "coalesce":
        this.collectOrigin(e.left, out);
        return;
      case "field": {
        const tt = this.inferType(e.target);
        if (tt !== null) {
          const ft = this.fieldType(tt, e.name);
          if (ft !== null && this.isViewTy(ft)) {
            // 视图边：字段值本身是视图，来源为宿主的 Origin
            this.hostViewOrigin(e.target, out);
            return;
          }
        }
        this.hostViewOrigin(e.target, out);
        return;
      }
      case "index": {
        const opCall = this.indexOpCall(e);
        if (opCall !== null) {
          for (const t of this.callApply(opCall).result) out.add(t);
          return;
        }
        const targetTy = this.inferType(e.target);
        // 复验 Q1：区间下标产出指向容器存储的切片——目标是 owning 数组时
        // 无论元素类型，视图源 = 容器位置根（不是元素内存储值）。
        // 判定须先于 isViewTy(targetTy)：array<view> 本身也是视图类型
        const idx0 = e.index.kind === "seq" && e.index.exprs.length === 1 ? e.index.exprs[0]! : e.index;
        const isRangeIdx = idx0.kind === "struct" && (idx0.typeName === "Range" || idx0.typeName === "RangeInclusive");
        if (isRangeIdx && targetTy !== null && targetTy.kind === "array") {
          out.add(this.placeRoot(e.target) ?? "temp");
          return;
        }
        if (!this.isViewTy(targetTy) && this.isViewTy(this.inferType(e))) {
          // 复验 R1：拥有值容器按下标结果分两种——
          // 元素本身是视图（[N][]T / 视图字段数组）：视图源 = 元素内存储的
          //   值（宿主绑定的 Origin），不是宿主位置；
          // 元素是标量而结果是子切片（a[0..1] → []u8）：切片指向容器存储
          //   本身，源 = 容器位置根（local / place / temp）
          const elemTy = targetTy !== null && targetTy.kind === "array" ? targetTy.elem : null;
          if (elemTy !== null && this.isViewTy(elemTy)) this.hostViewOrigin(e.target, out);
          else {
            const r = this.placeRoot(e.target);
            out.add(r ?? "temp");
          }
          return;
        }
        // 下标穿过 []T 视图边或容器所有权边，元素内的视图随宿主 Origin
        this.collectOrigin(e.target, out);
        return;
      }
      case "call": {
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
          e.args.forEach((a, i) => this.collectOriginIn(v?.payload[i] ?? null, a.expr, out));
        }
        return;
      }
      case "struct":
      case "alloc": {
        // 构造字段位按字段类型溯源（dyn 字段 = 擦除边，B3）
        const slotTys = this.literalSlotTypes(e);
        e.fields.forEach((f, i) => this.collectOriginIn(slotTys[i] ?? null, f, out));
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
          const s = this.armOrg.get(tail);
          if (s !== undefined) for (const t of s) out.add(t);
          else this.collectOrigin(tail, out);
        }
        // fallthrough 臂 = 条件值直通（`catch` 的成功边、`&&`/`||` 左值、match 未中臂）
        if (e.fallthrough) this.collectOrigin(e.cond, out);
        return;
      case "seq":
        // `x ?? y` 与非分支 seq：结果来源为各操作数来源之并（非视图操作数恒空集）
        for (const x of e.exprs) this.collectOrigin(x, out);
        return;
      case "arrlit":
        for (const x of e.items) this.collectOrigin(x, out);
        if (e.fill !== null) this.collectOrigin(e.fill, out);
        if (e.len !== null) this.collectOrigin(e.len, out);
        return;
      case "closure":
        // 借用捕获（默认 / mut）记被借位置；own / copy 捕获的视图值带入其 Origin
        for (const c of e.captures) {
          if (c.mode === "own" || c.mode === "copy") {
            if (c.init !== null) this.collectOrigin(c.init, out);
            else {
              const b = this.lookup(c.name);
              if (b !== null) for (const t of b.origin) out.add(t);
            }
          } else if (c.init !== null) {
            // S1.6：`fn[k = expr]` 初始化器为右值时按语句级临时封锁（core/03 §3.4，E0207）；为位置时借该位置。
            // S2.1b-2 O4：视图类型初始化器按视图值 Origin 溯源（指针经借用读出），非视图才借位置。
            const it = this.inferType(c.init);
            if (this.isViewTy(it)) this.collectOrigin(c.init, out);
            else out.add(this.placeRoot(c.init) ?? "temp");
          } else {
            // 借用捕获绑定本身：视图绑定借出的是指针，来源 = 绑定 Origin；非视图位置借位置
            const b = this.lookup(c.name);
            if (b !== null && this.isViewTy(b.ty)) for (const t of b.origin) out.add(t);
            else {
              const tok = this.placeRoot({ kind: "ident", name: c.name, span: c.span });
              if (tok !== null) out.add(tok);
            }
          }
        }
        return;
      case "seq":
        // 嵌套 seq（元组 / 数组字面量位型不可知的内层）：视图元素照并，
        // dyn 元素位由 collectOriginIn 按去向类型逐位对齐
        for (const x of e.exprs) this.collectOrigin(x, out);
        return;
      case "pipe": {
        // 复验 R2：`x |> f(a, _, b)` 等价 `f(a, x, b)`（next/00 §1.5）——
        // 结果来源 = 被调函数的返回来源契约，按「left 插第 at 实参位」走
        // callApply；拿不到契约（闭包值 / 无签名）时结果为空 → fail-closed 记 unknown
        const fake: Extract<CoreExpr, { kind: "call" }> = {
          kind: "call",
          callee: e.callee,
          args: [
            ...e.args.slice(0, e.at),
            { mode: null, expr: e.left, span: e.left.span },
            ...e.args.slice(e.at),
          ],
          span: e.span,
          ...(e.implId !== undefined ? { implId: e.implId } : {}),
        };
        const r = this.callApply(fake).result;
        if (r.size > 0) for (const t of r) out.add(t);
        else out.add("unknown");
        return;
      }
      case "loop":
      case "island":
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
   * 到达视图值前的宿主链 Origin：形参根一律 In(p)（形参内到达的视图经 p 传入）；
   * 局部视图绑定携带其 Origin；非位置宿主（调用结果等）取其表达式 Origin。
   */
  private hostViewOrigin(target: CoreExpr, out: Set<string>): void {
    const path = this.rootPath(target);
    if (path !== null) {
      const b = this.lookup(path.name);
      if (b === null) return;
      if (b.isParam) {
        out.add(`in:${b.name}`);
        return;
      }
      for (const t of b.origin) out.add(t);
      return;
    }
    this.collectOrigin(target, out);
  }

  /**
   * 位置根令牌（selfPlace 内建与 Place(p) 映射用）：
   * 形参根 → place:p[:路径]，局部根 → local:x@seq[:路径]，
   * 非位置（调用 / 字面量结果）→ temp（Temp_stmt，§3.4）。
   * 下标折回根级（元素级精度属 R3，保守冻结整根）。
   */
  private placeRoot(e: CoreExpr): string | null {
    let cur = e;
    const path: string[] = [];
    for (;;) {
      if (cur.kind === "field") {
        path.unshift(cur.name);
        cur = cur.target;
      } else if (cur.kind === "index") {
        path.length = 0;
        cur = cur.target;
      } else if (cur.kind === "unwrap" || cur.kind === "own") {
        cur = cur.inner;
      } else break;
    }
    if (cur.kind === "ident" || cur.kind === "self") {
      const nm = cur.kind === "self" ? "self" : cur.name;
      this.captureGuard(nm, cur.span);
      const b = this.lookup(nm);
      if (b === null) return null;
      const suffix = path.length > 0 ? `:${path.join(".")}` : "";
      return b.isParam ? `place:${b.name}${suffix}` : `local:${b.name}@${b.seq}${suffix}`;
    }
    return "temp";
  }

  /** 令牌根解析：kind / 根名 / 声明序（local）/ 字段路径 */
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
      return {
        kind: "place",
        name: colon < 0 ? rest : rest.slice(0, colon),
        seq: -1,
        path: colon < 0 ? [] : rest.slice(colon + 1).split("."),
      };
    }
    if (t.startsWith("in:")) return { kind: "in", name: t.slice(3), seq: -1, path: [] };
    if (t === "static" || t === "env" || t === "temp") return { kind: t, name: "", seq: -1, path: [] };
    return null;
  }

  /** 去向合法性判定的令牌根形：place:p:路径 与 place:p 同一落点 */
  private tokRootForm(t: string): string {
    if (t.startsWith("place:")) return `place:${this.tokInfo(t)?.name ?? t.slice(6)}`;
    return t;
  }

  // -------------------------------------------------------------------------
  // C3.3 冻结：FrozenByView 为动态判定——扫描栈上各绑定的 origin / lockSrc，
  // 凡令牌根命中写入位置（根相同且路径互为前缀）即报 E0202（core/03 §3.2、
  // core/02 §4.1 宿主联动、§4.3 窄化锁、§4.4 for 迭代冻结）。
  // -------------------------------------------------------------------------

  /**
   * 借用绑定宿主锁令牌：位置宿主记位置根；视图宿主并入其 Origin（for x in
   * v.as_slice() 锁 v）；调用宿主再并 mut self 接收者根（v.enumerate() 锁 v）。
   */
  private hostLockTokens(host: CoreExpr | null): Set<string> {
    const out = new Set<string>();
    if (host === null) return out;
    const pr = this.placeRoot(host);
    if (pr !== null && pr !== "temp") out.add(pr);
    if (this.isViewTy(this.inferType(host))) {
      for (const t of this.viewOrigin(host)) out.add(t);
    }
    if (host.kind === "call" && host.callee.kind === "field") {
      const r = this.placeRoot(host.callee.target);
      if (r !== null && r !== "temp") out.add(r);
    }
    return out;
  }

  /**
   * 冻结命中：对绑定 b 的 path 处写 / mut / own，若任一存活绑定的
   * origin / lockSrc 含同根且路径互为前缀的令牌，返回该冻结绑定的名字。
   */
  private frozenHit(b: Binding, path: readonly string[]): string | null {
    for (const frame of this.stack) {
      for (const cand of frame) {
        for (const set of [cand.origin, cand.lockSrc]) {
          for (const t of set) {
            const inf = this.tokInfo(t);
            if (inf === null || (inf.kind !== "local" && inf.kind !== "place")) continue;
            if (inf.name !== b.name) continue;
            if (inf.kind === "local" && inf.seq !== b.seq) continue;
            const fp = inf.path;
            const wp = path;
            const pre = (a: readonly string[], c: readonly string[]) => a.every((x, i) => c[i] === x);
            if (pre(fp, wp) || pre(wp, fp)) return cand.name;
          }
        }
      }
    }
    return null;
  }

  /** 对位置路径的冻结断言：命中即在 span 处报 E0202 */
  private frozenPlace(name: string, fields: readonly string[], span: SourceSpan, what: string): boolean {
    const b = this.lookup(name);
    if (b === null) return false;
    const hit = this.frozenHit(b, fields);
    if (hit !== null) {
      this.err(E0202, span, `位置 ${name}${fields.length > 0 ? "." + fields.join(".") : ""} 被绑定 ${hit} 冻结，冻结期禁 ${what}`);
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
  private noteStmtHook(e: CoreExpr): void {
    const ty = this.inferType(e);
    if (!this.containsUserDrop(ty)) return;
    for (const t of this.viewOrigin(e)) {
      const inf = this.tokInfo(t);
      if (inf === null) continue;
      const b = this.lookup(inf.name);
      if (b !== null && inf.path.length === 0 && !this.nonViewBorrowOf(e, b.name)) continue;
      if (b !== null && inf.path.length > 0 && this.originIsViewHandoff(t, b)) continue;
      if (inf.kind === "local") this.stmtHooks.push({ name: inf.name, seq: inf.seq, param: false });
      else if (inf.kind === "place" || inf.kind === "in") this.stmtHooks.push({ name: inf.name, seq: -1, param: true });
    }
  }

  /**
   * 表达式是否经过非视图路径读到 name。
   * 视图字段、视图绑定本身是转手，不算。
   */
  private nonViewBorrowOf(e: CoreExpr, name: string, viaNonView = false): boolean {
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
        const hostTy = this.inferType(e.target);
        if (this.pureViewTy(hostTy)) return false;
        const ft = hostTy !== null ? this.fieldType(hostTy, e.name) : null;
        if (ft !== null && this.pureViewTy(ft)) return false;
        return this.nonViewBorrowOf(e.target, name, true);
      }
      case "own":
      case "unwrap":
        return this.nonViewBorrowOf(e.inner, name, viaNonView);
      case "index":
        if (this.pureViewTy(this.inferType(e.target))) return this.nonViewBorrowOf(e.index, name, false);
        return this.nonViewBorrowOf(e.target, name, viaNonView) || this.nonViewBorrowOf(e.index, name, viaNonView);
      case "call": {
        const ret = this.inferType(e);
        const retView = ret !== null && (this.isViewTy(ret) || this.pureViewTy(ret));
        if (e.callee.kind === "field") {
          const recv = e.callee.target;
          if (retView && recv.kind === "field") {
            const hostTy = this.inferType(recv.target);
            const ft = hostTy !== null ? this.fieldType(hostTy, recv.name) : null;
            if (ft !== null && this.isViewTy(ft)) return false;
          }
          if (retView && this.pureViewTy(this.inferType(recv))) return false;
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
        const walkSt = (st: CoreStmt): boolean => {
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
    return this.stmtHooks.some((h) => h.name === b.name && h.param === b.isParam && (b.isParam || h.seq === b.seq));
  }

  private tokenHitsBinding(t: string, b: Binding): boolean {
    const inf = this.tokInfo(t);
    if (inf === null) return false;
    if (inf.kind === "local") return !b.isParam && inf.name === b.name && inf.seq === b.seq;
    if (inf.kind === "place" || inf.kind === "in") return b.isParam && inf.name === b.name;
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

  private provenNonViewExpr(e: CoreExpr): boolean {
    let cur = e;
    while (cur.kind === "own" || cur.kind === "unwrap") cur = cur.inner;
    return this.provenNonViewTy(this.inferType(cur));
  }

  /**
   * 变异点 (b4)：令牌路径的某个前缀是视图，就是从视图转手，不算命中根。
   * 恒返回 false 则重切片被同根规则拒绝。
   */
  /**
   * 记录的每个字段都是纯视图，或又是这样的记录。枚举、空记录、标量、Vec 都算有自己的存储。
   */
  /** 结构体不是只含视图，或是枚举。纯切片和 str 不是记录。 */
  private recordHasStorage(ty: CoreType | null): boolean {
    if (ty === null) return false;
    const t = peelNullable(ty);
    if (t.kind !== "name") return false;
    if (this.model.enums.has(t.name)) return true;
    if (this.model.structs.get(t.name) === undefined) return false;
    return !this.viewOnlyRecord(t);
  }

  private viewOnlyRecord(ty: CoreType | null, seen: Set<string> = new Set()): boolean {
    if (ty === null) return false;
    const t = peelNullable(ty);
    if (t.kind !== "name") return false;
    if (seen.has(t.name)) return false;
    const st = this.model.structs.get(t.name);
    if (st === undefined || st.fields.length === 0) return false;
    seen.add(t.name);
    return st.fields.every((f) => {
      const ft = this.fieldType(t, f.name);
      return ft !== null && (this.pureViewTy(ft) || this.viewOnlyRecord(ft, seen));
    });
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
  private rejectSameRootValue(dest: Binding, value: CoreExpr, span: SourceSpan): boolean {
    if (this.provenNonViewExpr(value)) return false;
    for (const t of this.viewOrigin(value)) {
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

  private checkFrozen(e: CoreExpr, span: SourceSpan, what: string): boolean {
    const path = this.rootPath(e);
    if (path === null) return false;
    return this.frozenPlace(path.name, path.fields, span, what);
  }

  /**
   * MutBorrowed 命中（S1.3 验收 M5，core/02 §3.1 F7 变体）：
   * 存活 `mut dyn` 绑定是独占借用——其 Origin 覆盖的位置借用期禁只读访问。
   * 与 frozenHit 同形，但只认 mutdyn 绑定产出的令牌（写 / mut / own 已由冻结拦截）。
   */
  private exclusiveHit(b: Binding, path: readonly string[]): string | null {
    for (const frame of this.stack) {
      for (const cand of frame) {
        if (cand.ty === null || !this.isMutDynTy(cand.ty)) continue;
        for (const t of cand.origin) {
          const inf = this.tokInfo(t);
          if (inf === null || (inf.kind !== "local" && inf.kind !== "place")) continue;
          if (inf.name !== b.name) continue;
          if (inf.kind === "local" && inf.seq !== b.seq) continue;
          const fp = inf.path;
          const wp = path;
          const pre = (a: readonly string[], c: readonly string[]) => a.every((x, i) => c[i] === x);
          if (pre(fp, wp) || pre(wp, fp)) return cand.name;
        }
      }
    }
    return null;
  }

  /** 只读访问命中 MutBorrowed → E0106 变体（只读命中 mut dyn 的独占借用） */
  private exclusivePlace(e: CoreExpr, span: SourceSpan): boolean {
    const path = this.rootPath(e);
    if (path === null) return false;
    const b = this.lookup(path.name);
    if (b === null) return false;
    const hit = this.exclusiveHit(b, path.fields);
    if (hit === null) return false;
    this.err(E0106, span, `位置 ${path.name} 被 ${hit} 独占借用（mut dyn），借用期禁只读访问`);
    return true;
  }

  // -------------------------------------------------------------------------
  // C3.3 同根预约（core/02 §5 调用点借用冲突）：接收者先预约，实参按序判定。
  // mut 形参位置独占；其后的同根 mut / 只读实参均报 E0106，own 报 E0201。
  // 嵌套调用沿 parent 链可见外层预约（接收者借用存活于整个实参求值期）。
  // -------------------------------------------------------------------------

  private callReserve: CallReserve | null = null;

  /** Origin 令牌对应的预约键：局部、位置、形参令牌取其绑定；`temp`、`static` 等不对应绑定 */
  private tokKey(t: string): string | null {
    const inf = this.tokInfo(t);
    if (inf === null || (inf.kind !== "local" && inf.kind !== "place" && inf.kind !== "in")) return null;
    const b = this.lookup(inf.name);
    return b === null ? null : `${b.name}@${b.seq}`;
  }

  /**
   * 实参位置的借根集合：位置本身一根；只读实参若是返回视图的调用，
   * 其借用随返回值存活——接收者根一并计入（`v.as_str()` 借 v）。
   */
  private borrowRoots(e: CoreExpr, want: "mut" | "read" | "own"): string[] {
    const out: string[] = [];
    const add = (c: CoreExpr): void => {
      const path = this.rootPath(c);
      const b = path === null ? null : this.lookup(path.name);
      if (path !== null && b !== null) out.push(`${b.name}@${b.seq}`);
    };
    const addTok = (t: string): void => {
      const k = this.tokKey(t);
      if (k !== null) out.push(k);
    };
    add(e);
    if (want === "read" && e.kind === "call" && e.callee.kind === "field") {
      if (this.isViewTy(this.inferType(e))) add(e.callee.target);
    }
    // 只读实参才把内部视图的来源算进借用。own 移动的是值本身，mut 移动的是这个位置。
    if (want === "read" && !this.provenNonViewExpr(e)) {
      for (const t of this.viewOrigin(e)) addTok(t);
    }
    return out;
  }

  /** own 一个视图时，来源若已在本次调用里被 mut 借用，报 E0201。只读借用不挡另一份视图。 */
  private ownHitsMutReserve(e: CoreExpr, span: SourceSpan): boolean {
    const res = this.callReserve;
    if (res === null || this.provenNonViewExpr(e)) return false;
    for (const t of this.viewOrigin(e)) {
      const inf = this.tokInfo(t);
      if (inf === null) continue;
      const b = this.lookup(inf.name);
      if (b === null) continue;
      if (inf.path.length > 0 && this.originIsViewHandoff(t, b)) continue;
      if (inf.path.length === 0 && !this.nonViewBorrowOf(e, b.name)) continue;
      const key = `${b.name}@${b.seq}`;
      if (res.mut.has(key) || res.reservedMut.has(key)) {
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
  private reserveOriginRoots(e: CoreExpr): void {
    const res = this.callReserve;
    if (res === null || this.provenNonViewExpr(e)) return;
    for (const key of this.borrowRoots(e, "read")) res.read.add(key);
  }

  /** 实参与既有预约的冲突判定（含外层调用预约链）；无冲突返回 false。 */
  private reserveConflict(e: CoreExpr, want: "mut" | "read" | "own", span: SourceSpan): boolean {
    const roots = this.borrowRoots(e, want);
    if (roots.length === 0) return false;
    for (let res = this.callReserve; res !== null; res = res.parent) {
      const isOwnScope = res === this.callReserve;
      for (const key of roots) {
        if (want === "own" && (res.mut.has(key) || res.read.has(key) || res.reservedMut.has(key))) {
          this.err(E0201, span, "实参所借根在本次调用中已被借用，不能同时移交");
          return true;
        }
        if (want === "mut" && (res.mut.has(key) || res.read.has(key) || res.reservedMut.has(key))) {
          this.err(E0106, span, "同一调用中该位置已另有借用，mut 形参需要独占");
          return true;
        }
        // 存活借用（位置实参 / 视图实参）撞全借用与本次调用的接收者预订；
        // 嵌套调用内的瞬时读不撞预订（两阶段语义，A3-P2）
        if (want === "read" && (res.mut.has(key) || (isOwnScope && res.reservedMut.has(key)))) {
          this.err(E0106, span, "同一调用中该位置已被 mut 借用，不能再只读借用");
          return true;
        }
      }
    }
    return false;
  }

  private reserveAdd(e: CoreExpr, want: "mut" | "read" | "reservedMut"): void {
    const res = this.callReserve;
    if (res === null) return;
    const target = want === "mut" ? res.mut : want === "read" ? res.read : res.reservedMut;
    for (const key of this.borrowRoots(e, want === "read" ? "read" : "mut")) target.add(key);
  }

  /** 闭包值被调的 env 令牌映射：局部闭包绑定携带捕获 Origin，形参记 In(f) */
  private calleeOrigin(call: Extract<CoreExpr, { kind: "call" }>): Set<string> {
    const out = new Set<string>();
    const c = call.callee;
    if (c.kind === "ident" || c.kind === "self") {
      const b = this.lookup(c.kind === "self" ? "self" : c.name);
      if (b !== null && b.ty !== null && b.ty.kind === "closure") {
        for (const t of b.origin) out.add(t);
      }
      return out;
    }
    if (c.kind === "closure") this.collectOrigin(c, out);
    return out;
  }

  /** FlowImpl 查找键：与签名表同构（name / Owner.m / mod.fn）；闭包值被调无具名目标 */
  private calleeKey(call: Extract<CoreExpr, { kind: "call" }>): string | null {
    const c = call.callee;
    if (c.kind === "ident") {
      const b = this.lookup(c.name);
      if (b !== null && b.ty !== null && b.ty.kind === "closure") return null;
      return c.name;
    }
    if (c.kind === "field") {
      const rt = this.inferType(c.target);
      if (rt === null) return null;
      const t = autoDeref(rt);
      const ms = selectMethodSig(this.model, rt, c.name);
      if (ms !== null) return `${ms.ms.implId}#${c.name}`;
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
  private callApply(call: Extract<CoreExpr, { kind: "call" }>): {
    result: Set<string>;
    dests: Map<string, Set<string>>;
    sig: FnSig | null;
    selfInSig: boolean;
    /** 经 FlowContract 回退产出的令牌（无回退为空集，K1 §5.4 契约注明） */
    viaContract: Set<string>;
  } {
    const result = new Set<string>();
    const dests = new Map<string, Set<string>>();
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
      if (closureTy === null) closureTy = this.inferType(call.callee);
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
    const argOf = (i: number): CoreExpr | null => {
      if (i === 0 && selfInSig) return recv;
      const a = call.args[i - (selfInSig ? 1 : 0)];
      return a !== undefined ? a.expr : null;
    };
    const mapTok = (t: "in" | "place" | "env" | "static", i: number): string[] => {
      if (t === "static") return ["static"];
      if (t === "env") return [...this.calleeOrigin(call)];
      const a = argOf(i);
      if (a === null) return [];
      if (t === "in") {
        // S1.3 B1：dyn 形参的 `in:` 令牌 = 擦除边——非视图实参溯源到被借用的源位置
        const p = sig !== null ? sig.params[i] : undefined;
        if (p !== undefined && this.isDynTy(p.ty)) {
          const src = this.inferType(a);
          if (src === null || !this.isViewTy(src) || this.recordHasStorage(src)) {
            const out = new Set<string>();
            this.dynEraseOrigin(a, out);
            if (src !== null && this.isViewTy(src)) for (const t of this.viewOrigin(a)) out.add(t);
            return [...out];
          }
        }
        // 复验 Q2：`in:` 令牌按形参类型定向溯源——按值数组形参（[N]VT）
        // 取实参的元素来源（值语义 In(a)↦元素 Origin）；切片形参才触发降级
        if (p !== undefined && p.ty !== null && this.isViewTy(this.inferType(a))) {
          const out = new Set<string>();
          this.collectOriginIn(p.ty, a, out);
          return [...out];
        }
        return [...this.viewOrigin(a)];
      }
      const r = this.placeRoot(a);
      return r !== null ? [r] : [];
    };
    const apply = (t: "in" | "place" | "env" | "static", i: number, d: string): void => {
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
      else if (rv === "selfIn") apply("in", 0, "ret");
      return { result, dests, sig, selfInSig, viaContract };
    }
    if (sig === null) return { result, dests, sig, selfInSig, viaContract };
    const key = this.calleeKey(call);
    const impl = key !== null ? this.impls.get(key) : undefined;
    if (impl !== undefined) {
      // 已分析实现的 FlowImpl：令牌按形参名编码，映射回位置实参
      for (const t of impl.ret) {
        if (t === "static") apply("static", -1, "ret");
        else if (t === "env") apply("env", -1, "ret");
        else {
          const kind = t.startsWith("in:") ? "in" : "place";
          const i = sig.params.findIndex((p) => p.name === t.slice(t.indexOf(":") + 1));
          if (i >= 0) apply(kind, i, "ret");
        }
      }
      for (const [dname, toks] of impl.dests) {
        for (const t of toks) {
          if (t === "static") apply("static", -1, dname);
          else if (t === "env") apply("env", -1, dname);
          else {
            const kind = t.startsWith("in:") ? "in" : "place";
            const i = sig.params.findIndex((p) => p.name === t.slice(t.indexOf(":") + 1));
            if (i >= 0) apply(kind, i, dname);
          }
        }
      }
      return { result, dests, sig, selfInSig, viaContract };
    }
    // FlowContract：只由签名决定的合法边（前向引用 / 函数值被调回退此处）
    const tp = new Set(sig.typeParams);
    const mutViewDests = sig.params.filter((p) => p.mode === "mut" && isView(this.model, p.ty, this.viewParams));
    apply("static", -1, "ret");
    sig.params.forEach((p, i) => {
      if (isView(this.model, p.ty, this.viewParams)) {
        apply("in", i, "ret");
        for (const d of mutViewDests) apply("in", i, d.name);
      } else if (placeCanEscape(this.model, p, tp)) {
        apply("place", i, "ret");
      }
    });
    if (closureTy !== null) {
      apply("env", -1, "ret");
      for (const d of mutViewDests) apply("env", -1, d.name);
    }
    // 契约路径产出的令牌记入追踪集（K1 §5.4：诊断注明“此处使用签名契约”）
    for (const t of result) viaContract.add(t);
    for (const s of dests.values()) for (const t of s) viaContract.add(t);
    if (this.contractAccum !== null) for (const t of viaContract) this.contractAccum.add(t);
    return { result, dests, sig, selfInSig, viaContract };
  }

  /** 调用后 mut 去向吸收（§3.7）：类型为视图的 mut 实参并入映射令牌并即时检查 */
  private applyCallAbsorb(call: Extract<CoreExpr, { kind: "call" }>): void {
    const { dests, sig, selfInSig, viaContract } = this.callApply(call);
    if (dests.size === 0 || sig === null) return;
    const recv = call.callee.kind === "field" ? call.callee.target : null;
    for (const [pname, toks] of dests) {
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
      this.absorbDest(b, toks, call.span, viaContract);
    }
  }

  /**
   * 视图元素容器与堆视图禁令（core/03 §1.3 / §3.1）：
   * Vec / SlotBuf / SlotPut 的元素不得为视图；heap 指针不得指向视图。
   */
  private checkViewContainer(ty: CoreType | null, span: SourceSpan, typeParams: ReadonlySet<string> = this.viewParams): void {
    if (ty === null) return;
    const isViewTy = (t: CoreType | null) => isView(this.model, t, typeParams);
    switch (ty.kind) {
      case "name":
        if (
          (ty.name === "Vec" || ty.name === "SlotBuf" || ty.name === "SlotPut") &&
          ty.args.some((a) => isViewTy(a))
        ) {
          this.err(E0203, span, `${ty.name}<视图类型> 在 MVP 不得构造（视图元素容器 deferred，core/03 §1.3）`);
        }
        for (const a of ty.args) this.checkViewContainer(a, span, typeParams);
        return;
      case "star": {
        // S1.3：star{closure} 即 `heap fn`、star{dyn} 即 `heap dyn`——擦除载体（拥有位），非借用视图
        const pk = peelNullable(ty.inner);
        if (pk.kind !== "closure" && !this.isDynTy(pk) && isViewTy(ty.inner)) {
          this.err(E0203, span, "视图不得驻留堆上（heap 视图禁构造）");
        }
        return;
      }
      case "nullable":
        this.checkViewContainer(ty.inner, span, typeParams);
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

  private copyPlace(e: CoreExpr): void {
    const path = this.rootPath(e);
    if (path === null) {
      this.checkExpr(e);
      return;
    }
    const b = this.lookup(path.name);
    if (b === null) return;
    if (b.state === "moved") {
      this.err(E0201, e.span, `绑定 ${path.name} 已移交，不能再复制`);
      return;
    }
    if (this.partialMoved(b, path.fields)) {
      this.err(E0201, e.span, `${path.name} 的字段已移出，不能再读取该路径（部分移出）`);
      return;
    }
    this.exclusivePlace(e, e.span); // C3.3 M5：mut dyn 独占借用期禁只读复制（E0106）
    const ty = this.inferType(e);
    if (ty === null) return; // 位置类型解析不到就跳过，避免对未声明结构误报
    if (this.classify(ty) === "unique") {
      const where = path.fields.length > 0 ? `${path.name}.${path.fields.join(".")}` : path.name;
      this.err(E0211, e.span, `不能隐式复制 ${where}。UniqueMove 需要 own`);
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

  private ownPlace(e: CoreExpr): void {
    let cur = e;
    while (cur.kind === "own") cur = cur.inner;
    const path = this.rootPath(cur);
    if (path === null) {
      this.checkExprOnce(cur);
      return;
    }
    const b = this.lookup(path.name);
    if (b === null) return;
    if (b.state === "moved") {
      this.err(E0201, cur.span, `绑定 ${path.name} 已移交，不能再 own`);
      return;
    }
    if (!b.owned) {
      this.err(E0211, cur.span, `绑定 ${path.name} 只是借用，没有可移交的所有权`);
      return;
    }
    // E0219：drop 钩子里禁整体消费 self（core/02 §3.4 第 5 条；字段级拆出属 E0214 豁免）
    if (this.inDrop && path.name === "self" && path.fields.length === 0) {
      this.err(E0219, cur.span, "drop 钩子里不能整体消费 self");
      return;
    }
    // C3.3：冻结位置禁 own（core/03 §3.2、core/02 §4.1）
    if (this.frozenHit(b, path.fields) !== null || this.stmtHookBlocks(b)) {
      this.err(E0202, cur.span, `位置 ${path.name} 被冻结，冻结期禁 own`);
      return;
    }
    if (this.hasProjection(cur)) {
      const dropName = this.tornTypeName(b, path.fields);
      const inside = this.inDrop && dropName === this.selfType;
      const tornTy = this.inferType(cur);
      if (tornTy !== null && hasCustomDrop(this.model, tornTy) && !inside) {
        this.err(E0214, cur.span, `不能从 ${path.name} 拆出字段。该类型有自定义 drop`);
      } else if (!inside && this.classify(this.inferType(cur)) === "unique") {
        // S1.6 B1（core/02 §3.2–§3.3 F1）：结构性活位置禁止单独 own，全类型生效；只约束 UniqueMove 位置
        this.err(E0214, cur.span, `不能单独移出 ${path.name} 的结构性位置：移出后留下类型层面不可表示的空洞。请整体 own 宿主，或改用 T? 字段配合 .take()`);
      }
      // 字段级 own 不把根标成 Moved：合法形态只剩 drop 钩子内拆字段与非 UniqueMove 位置。
      if (inside) {
        if (this.partialMoved(b, path.fields)) {
          this.err(E0201, cur.span, `${path.name}.${path.fields.join(".")} 已移出，不能再 own`);
        } else if (this.classify(this.inferType(cur)) !== "trivial") {
          (b.movedFields ??= new Set()).add(path.fields.join("."));
        }
      }
      return;
    }
    if (b.storage === "trivial") return;
    b.state = "moved";
  }

  private alreadyMoved(e: CoreExpr): boolean {
    const path = this.rootPath(e);
    if (path === null) return false;
    const b = this.lookup(path.name);
    return b !== null && (b.state === "moved" || this.partialMoved(b, path.fields));
  }

  private placeMutable(e: CoreExpr): boolean {
    // 位置可变性沿 field / index / unwrap 下钻到绑定根：容器的 mut 形参下标位置仍可变
    let cur = e;
    for (;;) {
      if (cur.kind === "field") {
        cur = cur.target;
      } else if (cur.kind === "index") {
        cur = cur.target;
      } else if (cur.kind === "unwrap") {
        cur = cur.inner;
      } else break;
    }
    const path = this.rootPath(cur);
    if (path === null) return false;
    const b = this.lookup(path.name);
    if (b === null) return true;
    return b.mutable;
  }

  private effective(arg: CoreArg): { mode: ParamMode; expr: CoreExpr } {
    let mode = arg.mode;
    let expr = arg.expr;
    if (expr.kind === "own" && mode !== "mut") {
      mode = "own";
      while (expr.kind === "own") expr = expr.inner;
    }
    return { mode, expr };
  }

  /** 形参有效 mode：`d: mut dyn T` 的 mut 写在类型里（TypeDyn.mode），对外呈现为 mut 借用 */
  private paramEffMode(param: FnSig["params"][number]): "own" | "mut" | null {
    return param.mode ?? (this.isMutDynTy(param.ty) ? "mut" : null);
  }

  private checkArg(arg: CoreArg, param: FnSig["params"][number]): void {
    if (arg.mode === "mut" && arg.expr.kind === "own") {
      this.err(E0211, arg.span, "同一个实参不能既写 mut 又写 own");
      return;
    }
    const eff = this.effective(arg);
    const nested = (): void => {
      if (this.rootPath(eff.expr) === null) this.checkExpr(eff.expr);
    };
    if (param.mode === "own") {
      if (eff.mode !== "own") {
        if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
        else this.err(E0211, arg.span, `调用 own 形参 ${param.name} 必须写 own`);
        nested();
        return;
      }
      // C3.3：同根已有借用预约时移交报 E0201（A3-N5）
      const hit = this.reserveConflict(eff.expr, "own", arg.span) || this.ownHitsMutReserve(eff.expr, arg.span);
      this.ownPlace(eff.expr);
      this.reserveOriginRoots(eff.expr);
      if (hit) return;
      return;
    }
    if (eff.mode === "own") {
      if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
      else this.err(E0211, arg.span, "own 实参不能传给非 own 形参");
      nested();
      return;
    }
    const pmode = this.paramEffMode(param);
    if (pmode === "mut") {
      if (this.alreadyMoved(eff.expr)) {
        this.err(E0201, arg.span, "实参已移交");
        return;
      }
      if (eff.mode !== "mut") {
        this.err(E0106, arg.span, `调用 mut 形参 ${param.name} 必须写 mut`);
        nested();
        return;
      }
      if (!this.placeMutable(eff.expr)) {
        this.err(E0106, arg.span, "mut 实参必须是 var 或 mut 形参");
        return;
      }
      if (this.implicitStorageDeref(eff.expr, param.ty, arg.span)) return;
      // C3.3：同根预约冲突（A3-N3/N6/N7）与视图冻结（冻结期禁 mut 出借）
      if (this.reserveConflict(eff.expr, "mut", arg.span)) return;
      if (this.checkFrozen(eff.expr, arg.span, "mut 出借")) return;
      this.reserveAdd(eff.expr, "mut");
      return;
    }
    if (eff.mode === "mut") {
      if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
      else this.err(E0106, arg.span, "只读形参不能传 mut");
      return;
    }
    if (this.implicitStorageDeref(eff.expr, param.ty, arg.span)) return;
    // C3.3：只读实参撞上本调用的 mut 预约报 E0106（A3-N4）；否则记只读预约
    if (this.reserveConflict(eff.expr, "read", arg.span)) return;
    this.checkExpr(eff.expr);
    this.reserveOriginRoots(eff.expr);
    this.reserveAdd(eff.expr, "read");
  }

  /**
   * E0216 隐式存储解引用（core/02 §2.3）：实参位置的类型是 heap T（含 heap T?），
   * 形参类型不是 *T 时，传值须经显式解引用——编译器不暗中补 *。
   */
  private implicitStorageDeref(expr: CoreExpr, paramTy: CoreType | null, span: SourceSpan): boolean {
    if (paramTy === null) return false;
    // S1.3：`heap T` → `dyn`/`mut dyn`/`heap dyn` 是借用/装箱擦除（next/01 §2.1），不是隐式解引用
    const pk = peelNullable(paramTy);
    if (pk.kind === "name" && (pk.name === "dyn" || pk.name === "mutdyn")) return false;
    if (pk.kind === "star" && this.isDynTy(pk.inner)) return false;
    const at = this.inferType(expr);
    if (at === null) return false;
    if (peelNullable(at).kind !== "star" || peelNullable(paramTy).kind === "star") return false;
    this.err(E0216, span, "heap 值不能隐式解引用传给非堆形参；显式写解引用或按堆签名传");
    return true;
  }

  /**
   * 同级字段 / 载荷（core/02 §2 第 2 条）：前面字段求值完成时，其 `Origin` 的根进入本次预约，
   * 后面的 own 报 E0201，mut 报 E0106。只预约 `Origin` 的根：标量这类非视图字段求值时已复制，
   * 没有 `Origin`，字段位置本身不进预约（R15-M1）。调用实参的位置预约在 `checkArg`，不在这里。
   * 带 `own` 的字段剥掉 `own` 后同样预约产出值的 `Origin` 根（R15-B3），与 `checkArg` 的 own 分支一致。
   * `Origin` 按字段的去向类型计算（`reserveSiblingOrigin`），`dyn` 擦除边算在里面（S0-B1）。
   * 枚举载荷的 `own` 记在 CoreArg.mode 上，表达式本身不是 OwnExpr。
   * `mut` 不在这里改成预约。消费位上的 `mut` 仍交给后面的消费检查。
   */
  private evalSiblings(slots: readonly { expr: CoreExpr; mode?: ParamMode; ty: CoreType | null; resTy?: CoreType | null; span?: SourceSpan }[]): void {
    const saved = this.callReserve;
    this.callReserve = { mut: new Set(), read: new Set(), reservedMut: new Set(), parent: saved };
    for (const slot of slots) {
      let cur = slot.expr;
      let owned = slot.mode === "own";
      while (cur.kind === "own") {
        owned = true;
        cur = cur.inner;
      }
      const span = slot.span ?? cur.span;
      if (owned) {
        if (!this.reserveConflict(cur, "own", span)) this.ownHitsMutReserve(cur, span);
        this.ownPlace(cur);
        this.reserveSiblingOrigin(cur, slot.resTy ?? slot.ty);
        continue;
      }
      // mut 记在实参模式上时仍走消费位检查。直接按 mut 预约会放过 `M.D(mut r)`，载荷把堆值移走后原槽再释放。
      this.consumeInit(slot.expr, false, slot.ty);
      this.reserveSiblingOrigin(slot.expr, slot.resTy ?? slot.ty);
    }
    this.callReserve = saved;
  }

  /**
   * 结构 / 记录变体字面量各字段的位型，按书写顺序对齐 `e.fields`。按字段名查声明，
   * 书写顺序和声明顺序不同时也不错位；记录变体按变体的记录载荷查。旧 Core 没有字段名时退回按下标。
   * `collectOriginIn`、`collectOrigin`、同级预约共用这一处。
   */
  private literalSlotTypes(e: Extract<CoreExpr, { kind: "struct" | "alloc" }>): readonly (CoreType | null)[] {
    const names = e.fieldNames;
    if (e.kind === "struct" && e.variant !== undefined) {
      const v = this.model.enums.get(e.typeName)?.variants.find((x) => x.name === e.variant);
      return e.fields.map((_, i) => {
        const j = names?.[i] === undefined || v?.fieldNames == null ? -1 : v.fieldNames.indexOf(names[i]!);
        return j >= 0 ? (v!.payload[j] ?? null) : null;
      });
    }
    const st = e.typeName === "" ? undefined : this.model.structs.get(e.typeName);
    return e.fields.map((_, i) => {
      const n = names?.[i];
      const f = n !== undefined ? st?.fields.find((x) => x.name === n) : st?.fields[i];
      return f?.ty ?? null;
    });
  }

  /**
   * 同级字段的 `Origin` 根进入本次预约。`Origin` 按字段的去向类型算：去向是视图类型（含栈 `dyn`、含 `dyn` 字段的记录）时，
   * 走 `destViewOrigin`，非视图源擦除为 `dyn` 的擦除边（core/03 §3.1 第 2 条：`Place(p)`）算在里面，
   * 与 `checkArg` / `mapTok` 按形参类型溯源一致。去向不是视图类型（标量等）时没有 `Origin`，不预约（R15-M1）。
   * 不看类型的视图溯源（`reserveOriginRoots`）照旧并入，去向类型未知时只剩这一项。
   */
  private reserveSiblingOrigin(e: CoreExpr, ty: CoreType | null): void {
    const res = this.callReserve;
    if (res === null) return;
    this.reserveOriginRoots(e);
    if (ty === null || !isView(this.model, ty, this.viewParams)) return;
    for (const t of this.destViewOrigin(ty, e).org) {
      const k = this.tokKey(t);
      if (k !== null) res.read.add(k);
    }
  }

  private zipArgs(args: readonly CoreArg[], params: readonly FnSig["params"][number][]): void {
    for (let i = 0; i < args.length; i++) {
      const param = params[i];
      if (param === undefined) this.checkExpr(args[i].expr);
      else this.checkArg(args[i], param);
    }
  }

  private receiverIsStar(e: CoreExpr): boolean {
    const path = this.rootPath(e);
    if (path === null) return false;
    const b = this.lookup(path.name);
    if (b?.ty == null) return false;
    const ty = path.fields.length === 0 ? b.ty : this.placeType(b, path.fields);
    if (ty === null) return false;
    return peelNullable(ty).kind === "star";
  }

  private checkReceiver(expr: CoreExpr, mode: ParamMode): void {
    if (this.alreadyMoved(expr)) {
      this.err(E0201, expr.span, "接收者已移交");
      return;
    }
    if (mode === "own") {
      this.ownPlace(expr);
      return;
    }
    if (mode === "mut") {
      if (!this.receiverIsStar(expr)) {
        if (!this.placeMutable(expr)) this.err(E0106, expr.span, "mut self 方法需要 var 或 mut 绑定");
        else if (this.reserveConflict(expr, "mut", expr.span)) return; // C3.3：撞外层预约
        else this.checkFrozen(expr, expr.span, "mut self 借用"); // C3.3：冻结位置禁 mut 出借
      }
      this.reserveAdd(expr, "reservedMut"); // C3.3：接收者预订（两阶段，A3-N6/N7）
      return;
    }
    // 只读接收者是瞬时借用（预订语义）：不查冲突，只登记占位挡 own/mut（A3-N5/P2）
    // M5：mut dyn 独占借用期禁只读接收者（E0106 变体）
    this.exclusivePlace(expr, expr.span);
    this.reserveAdd(expr, "read");
  }

  /** 调用签名：用户函数优先，内建方法 / 关联函数查 builtins 表（模态检查用） */
  private callSig(call: Extract<CoreExpr, { kind: "call" }>): FnSig | null {
    return builtinSig(this.model, call, this.env)?.sig ?? null;
  }

  private checkCall(call: Extract<CoreExpr, { kind: "call" }>): void {
    this.checkCallModes(call);
    this.applyCallAbsorb(call);
  }

  /** 被调者是枚举变体构造时返回载荷类型表（`E.V(...)`，路径或字段两种形态）。 */
  private variantPayload(callee: CoreExpr): readonly (CoreType | null)[] | null {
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

  private checkCallModes(call: Extract<CoreExpr, { kind: "call" }>): void {
    if (call.callee.kind === "closure") {
      // 立即调用的闭包：体是内岛，实参模态跟这次调用的形参走，同一次预约。
      const saved = this.callReserve;
      this.callReserve = { mut: new Set(), read: new Set(), reservedMut: new Set(), parent: saved };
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
      const sig = this.callSig(call) ?? calleeClosureSig(this.model, call.callee, this.env)?.sig ?? null;
      if (sig === null) {
        // S1.6 B1（F6）：枚举变体构造的载荷位是消费位置，UniqueMove 须写 own
        const payload = this.variantPayload(call.callee);
        if (payload !== null) {
          this.evalSiblings(call.args.map((a, i) => ({ expr: a.expr, mode: a.mode, ty: payload[i] ?? null, span: a.span })));
          return;
        }
        if (target !== null) this.checkExpr(target);
        for (const a of call.args) this.checkExpr(a.expr);
        return;
      }
      // E0220：用户 drop 钩子只能由析构路径调用（core/02 §3.4 第 4 条）
      if (call.callee.kind === "field" && call.callee.name === "drop" && target !== null) {
        const rt = this.inferType(target);
        const t = rt !== null ? autoDeref(rt) : null;
        if (t !== null && hasCustomDrop(this.model, t)) {
          this.err(E0220, call.span, `不得直接调用 ${t.kind === "name" ? t.name : "?"}.drop 钩子；写 drop x 提前析构`);
        }
      }
      const selfParam = sig.params[0]?.isSelf === true ? sig.params[0] : null;
      if (target !== null && this.rootPath(target) === null) this.checkExprOnce(target);
      // C3.3：本次调用的同根借用预约域——接收者先入，实参按序判定
      const saved = this.callReserve;
      this.callReserve = { mut: new Set(), read: new Set(), reservedMut: new Set(), parent: saved };
      if (selfParam !== null && target !== null) this.checkReceiver(target, selfParam.mode);
      else if (target !== null && this.rootPath(target) !== null) this.checkExpr(target);
      const params = selfParam !== null ? sig.params.slice(1) : sig.params;
      if (selfParam?.mode === "mut" && target !== null) {
        const path = this.rootPath(target);
        const dest = path === null ? null : this.lookup(path.name);
        if (dest !== null) {
          for (const a of call.args) {
            const owned = a.mode === "own" || a.expr.kind === "own";
            if (!owned) continue;
            let ex: CoreExpr = a.expr;
            while (ex.kind === "own") ex = ex.inner;
            this.rejectSameRootValue(dest, ex, a.span);
          }
        }
      }
      this.zipArgs(call.args, params);
      this.callReserve = saved;
      return;
    }
    // 函数值：不按 ident / 字段 / 下标 / 条件表达式分叉，签名从被调表达式的类型取。
    const sig = this.callSig(call) ?? (call.callee.kind === "ident" ? this.model.sigs.get(call.callee.name) : undefined);
    if (sig !== undefined && sig !== null) {
      if (call.callee.kind !== "ident") this.checkExpr(call.callee);
      const saved = this.callReserve;
      this.callReserve = { mut: new Set(), read: new Set(), reservedMut: new Set(), parent: saved };
      this.zipArgs(call.args, sig.params);
      this.callReserve = saved;
      return;
    }
    if (call.callee.kind !== "ident") this.checkExpr(call.callee);
    for (const a of call.args) this.checkExpr(a.expr);
  }

  /**
   * `left |> callee(args)` 脱糖为普通调用（next/00 §8.1：`x |> foo()` = `foo(x)`，不补 own）。
   * mut 关键字写不出在管道左端，形参是 mut 时按 mut 实参合成，再走同一次调用的模态检查。
   */
  private checkPipe(e: Extract<CoreExpr, { kind: "pipe" }>): void {
    const args: CoreArg[] = [
      ...e.args.slice(0, e.at),
      { mode: null, expr: e.left, span: e.left.span },
      ...e.args.slice(e.at),
    ];
    const fake: Extract<CoreExpr, { kind: "call" }> = {
      kind: "call",
      callee: e.callee,
      args,
      span: e.span,
      ...(e.implId !== undefined ? { implId: e.implId } : {}),
    };
    const sig = this.callSig(fake);
    if (sig !== null) {
      const params =
        e.callee.kind === "field" && sig.params[0]?.isSelf === true ? sig.params.slice(1) : sig.params;
      const slot = params[e.at];
      if (slot !== undefined && slot.mode === "mut" && e.left.kind !== "own") {
        args[e.at] = { mode: "mut", expr: e.left, span: e.left.span };
      }
    }
    this.checkCallModes(fake);
  }

  /** `left ?? return/break/continue`：失败边克隆现场走一遍，随后还原。 */
  private checkCoalesce(e: Extract<CoreExpr, { kind: "coalesce" }>): void {
    this.checkExpr(e.left);
    const savedStack = this.stack;
    const savedFlow = this.flow;
    this.stack = this.cloneOf(savedStack);
    this.flow = "fall";
    if (e.form === "return") {
      this.checkReturn(e.value, e.span);
      this.dropAll();
    } else {
      this.jumpLoop(e.form, e.label);
    }
    this.stack = savedStack;
    this.flow = savedFlow;
  }

  private checkExpr(e: CoreExpr): void {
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
          this.noteMoved(path, e.span);
          this.exclusivePlace(e, e.span);
        } else this.checkExpr(e.target);
        break;
      }
      case "index": {
        const opCall = this.indexOpCall(e);
        if (opCall !== null) {
          this.checkCall(opCall);
          break;
        }
        // 下标位置不是字段链：容器与下标各自求值
        this.checkExpr(e.target);
        this.checkExpr(e.index);
        break;
      }
      case "unwrap":
        this.checkExpr(e.inner);
        break;
      case "own":
        // E0221：drop 语句只收 NeedsDrop 值——TrivialCopy 与视图没有要释放的所有权。
        // 类型含未知片段按 Q4 免报（M5 的 arena / BumpArena 等不归本片归类）。
        if (e.drop === true) {
          const t = this.inferType(e.inner);
          // S1.3 验收 B4：栈 dyn / mut dyn 是借用视图——trait 名实参不在类型表里，
          // hasUnknown 的 Q4 豁免不得盖过"视图无可释放内容"判定
          if (t !== null && hasUnknown(this.model, t, this.curTypeParams) && !this.isDynTy(t)) {
            skip("E0221", "gated", `${e.span.file}:${e.span.startLine}`);
          }
          if (
            t !== null &&
            (this.isDynTy(t) ||
              (!hasUnknown(this.model, t, this.curTypeParams) &&
                (this.classify(t) === "trivial" || this.isViewTy(t))))
          ) {
            this.err(E0221, e.span, "drop 的对象必须是 NeedsDrop 值，TrivialCopy 与视图没有要释放的所有权");
            break;
          }
        }
        this.ownPlace(e.inner);
        break;
      case "call":
        this.checkCall(e);
        break;
      case "pipe":
        this.checkPipe(e);
        break;
      case "coalesce":
        this.checkCoalesce(e);
        break;
      case "closure": {
        // 捕获表先行求值：own 移交、mut 需可变位置、copy / 默认按读
        for (const c of e.captures) {
          if (c.init !== null) {
            // E0225：copy 捕获只收 TrivialCopy / SharedValue（core/02 §4.6；视图不算）
            if (c.mode === "copy") {
              const ct = this.inferType(c.init);
              if (ct !== null && (this.isViewTy(ct) || this.classify(ct) === "unique")) {
                this.err(E0225, c.span, `copy 捕获的值不是 TrivialCopy / SharedValue 类型`);
              }
            }
            this.checkExpr(c.init);
            continue;
          }
          const ident: CoreExpr = { kind: "ident", name: c.name, span: c.span };
          if (c.mode === "own") this.ownPlace(ident);
          else if (c.mode === "mut") {
            if (this.alreadyMoved(ident)) this.err(E0201, c.span, "捕获目标已移交");
            else if (!this.placeMutable(ident)) this.err(E0106, c.span, "mut 捕获需要 var 或 mut 绑定");
          } else if (c.mode === "copy") {
            // E0225：同上，按被借绑定类型判定
            const b = this.lookup(c.name);
            const ct = b?.ty ?? null;
            if (ct !== null && (this.isViewTy(ct) || this.classify(ct) === "unique")) {
              this.err(E0225, c.span, `copy 捕获的 ${c.name} 不是 TrivialCopy / SharedValue 类型`);
            }
            this.checkExpr(ident);
          } else this.checkExpr(ident);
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
          let stmts: readonly CoreStmt[] = e.body;
          for (let s = stmts[stmts.length - 1]; s !== undefined && s.kind === "block"; s = stmts[stmts.length - 1]) {
            stmts = s.stmts;
          }
          const tailStmt = stmts[stmts.length - 1];
          if (tailStmt !== undefined && tailStmt.kind === "return" && tailStmt.value !== null) {
            inferredRet = this.inferType(tailStmt.value);
          }
        }
        this.curRet = inferredRet;
        this.curImpl = null;
        // 验收 B3：闭包体内 return 按闭包自身 ret 检查——Legal(ret) 同形参规则重建
        const clLegal = new Set<string>(["static"]);
        for (const p of e.params) {
          if (isView(this.model, p.ty, this.viewParams)) clLegal.add(`in:${p.name}`);
          if (placeCanEscape(this.model, p, this.curTypeParams)) clLegal.add(`place:${p.name}`);
        }
        // S2.1b-2 O4（验收 B2）：In(env) 补位——捕获的全部来源令牌对闭包体内合法
        // （core/03 §2：捕获的视图可流出闭包，拦截点在调用结果 g() 的 Origin 继承）。
        // unknown / temp 不合法：证不出的照旧拦。
        for (const c of e.captures) {
          const org =
            c.init !== null ? this.viewOrigin(c.init) : (this.lookup(c.name)?.origin ?? new Set<string>());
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
        };
        // own / copy 捕获在体内是闭包环境盒中的独立绑定（m-2 修复）：
        // 外层位已移交 / 复制，体内名重新绑定为 Alive 的闭包自有值；
        // mut / 默认借用捕获仍解析到外层位置（借用共享同一位）。
        const capBinds: Binding[] = [];
        for (const c of e.captures) {
          if (c.mode !== "own" && c.mode !== "copy") continue;
          const b = this.lookup(c.name);
          const ty = c.init !== null ? this.inferType(c.init) : (b?.ty ?? null);
          capBinds.push({
            name: c.name,
            mutable: true,
            owned: c.mode === "own",
            storage: b?.storage ?? (ty !== null ? this.classify(ty) : "shared"),
            state: "alive",
            ty,
            origin: b !== null ? new Set(b.origin) : new Set(),
            lockSrc: new Set(),
            isParam: false,
            mode: null,
            seq: 0,
          });
        }
        this.island(e.body, capBinds, true);
        this.curFn = sFn;
        this.curRet = sRet;
        this.curImpl = sImpl;
        this.legalRet = sLegal;
        this.curTypeParams = sTp;
        this.closureBoundary = sBound;
        break;
      }
      case "seq": {
        if (e.op !== undefined && e.exprs.length === 1) {
          const opnd = e.exprs[0]!;
          const ot = this.inferType(opnd.kind === "own" ? opnd.inner : opnd);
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
          const lt = this.inferType(left.kind === "own" ? left.inner : left);
          const base = lt !== null ? autoDeref(lt) : null;
          const opKey = e.op === "==" || e.op === "!=" ? "==" : e.op;
          const sig = base !== null ? selectOperator(this.model, base, opKey, 2)?.ms.sig : undefined;
          if (sig !== undefined && sig.params.length === 2) {
            const saved = this.callReserve;
            this.callReserve = { mut: new Set(), read: new Set(), reservedMut: new Set(), parent: saved };
            this.checkArg({ mode: null, expr: left, span: left.span }, sig.params[0]!);
            this.checkArg({ mode: null, expr: right, span: right.span }, sig.params[1]!);
            this.callReserve = saved;
            break;
          }
        }
        // S1.6 B1（F6）：元组 / 数组字面量元素同为消费位置；带 op 的 seq 是算符操作数，只读求值
        if (e.op === undefined) {
          // 去向类型由 consumeInit 交来（绑定、赋值、外层同级字段）；其余去向位型未知
          const want = this.seqWant?.e === e ? this.seqWant.ty : null;
          this.seqWant = null;
          // 去向位型只用于同级预约（resTy），消费位判定照旧（ty: null）：数组 dyn 元素借宿主是 R15-B7，归 S5
          const slotTys = seqSlotTypes(want === null ? null : peelNullable(want), e.exprs.length);
          this.evalSiblings(e.exprs.map((x, i) => ({ expr: x, ty: null, resTy: slotTys?.[i] ?? null })));
        } else for (const x of e.exprs) this.checkExpr(x);
        break;
      }
      case "struct":
      case "alloc": {
        // S1.6 B1（core/02 §3.1 第 4 条 F6）：字面量字段是消费位置，UniqueMove 须写 own；字段位按其类型定去向
        const slotTys = this.literalSlotTypes(e);
        this.evalSiblings(e.fields.map((f, i) => ({ expr: f, ty: slotTys[i] ?? null })));
        if (e.kind === "struct") break;
        // C3.2：视图不得驻留堆上（core/03 §3.1）
        if (isView(this.model, { kind: "name", name: e.typeName, args: e.typeArgs ?? [] }, this.viewParams)) {
          this.err(E0203, e.span, `视图类型 ${e.typeName} 不得驻留堆上`);
        }
        break;
      }
      case "branch":
        this.checkBranch(e);
        break;
      case "loop":
        this.checkLoop(e);
        break;
      case "island":
        this.island(e.body);
        break;
      case "stackalloc":
        // S2.1：len / fill 只读求值，其内部 own / 调用照常检查（§2.5 求值次序 n → v）
        this.checkExpr(e.len);
        this.checkExpr(e.fill);
        break;
      case "arrlit":
        // S2.1b-2 N1：数组元素同字面量字段是消费位置（F6）；len / fill 只读求值
        {
          // 未标注的 `[a, b]` 没有元素类型：取 consumeInit 交来的去向类型
          const want = this.seqWant?.e === e ? this.seqWant.ty : null;
          this.seqWant = null;
          const wantElem = seqSlotTypes(want === null ? null : peelNullable(want), e.items.length)?.[0] ?? null;
          // 同上：去向元素类型只用于同级预约，消费位判定仍按标注的元素类型
          this.evalSiblings(e.items.map((x) => ({ expr: x, ty: e.elem, resTy: e.elem ?? wantElem })));
        }
        if (e.len !== null) this.checkExpr(e.len);
        if (e.fill !== null) this.consumeInit(e.fill, false, e.elem);
        break;
    }
    // 表达式求值出口：带用户 drop 且 Origin 非空的值活到当前语句结束，与语法形态无关。
    this.noteStmtHook(e);
  }
}

export interface OwnershipReport {
  readonly diagnostics: SemaDiagnostic[];
  /** 类型推不出而跳过的位置数（Q4 口径，准出报告公开） */
  readonly unknownSites: number;
  /** C3.5 构建产物：每函数 FlowImpl 摘要（K-1 两层摘要实现侧，core/03 §3.6） */
  readonly flowImpls: ReadonlyMap<string, FlowImpl>;
}

export function checkOwnership(model: DesugarResult, externalImpls?: ReadonlyMap<string, FlowImpl>): OwnershipReport {
  const checker = new Checker(model, externalImpls);
  checker.run();
  return { diagnostics: checker.diagnostics, unknownSites: checker.unknownSites, flowImpls: checker.impls };
}

/** 元组 / 数组字面量各元素位的去向类型：元组逐位、数组取元素类型、泛型名义取首个实参；去向不明为 null */
function seqSlotTypes(pk: CoreType | null, n: number): readonly (CoreType | null)[] | null {
  if (pk === null) return null;
  if (pk.kind === "tuple") return [...pk.items];
  if (pk.kind === "array") return Array.from({ length: n }, () => pk.elem);
  if (pk.kind === "name" && pk.args.length > 0) return Array.from({ length: n }, () => pk.args[0] ?? null);
  return null;
}
