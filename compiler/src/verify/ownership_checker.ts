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
import {
  autoDeref,
  builtinSig,
  elemType,
  fieldType,
  inferType,
  isView,
  named,
  peelNullable,
  placeCanEscape,
  selType,
  storageClass,
  type InferEnv,
  type Storage,
} from "../sema/types.ts";

export type SemaCode =
  | "E0106_READONLY_PARAM_MUTATION"
  | "E0201_USE_AFTER_OWN"
  | "E0203_VIEW_STRUCT_ESCAPE"
  | "E0205_STACK_CLOSURE_ESCAPE"
  | "E0207_LOCAL_VIEW_RETURN_ESCAPE"
  | "E0211_IMPLICIT_MOVE_FORBIDDEN"
  | "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP";

export interface SemaDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

const FIX: Record<SemaCode, string> = {
  E0106_READONLY_PARAM_MUTATION: "只读借用不能改。形参改成 mut，调用处写 f(mut x)；本地绑定用 var。",
  E0201_USE_AFTER_OWN: "该绑定已经 own 移交。请删掉这次使用，或在使用前重新赋值。",
  E0203_VIEW_STRUCT_ESCAPE: "视图不得进入比其来源更长寿的位置（堆、容器、更长寿绑定、mut 去向只能收 In / Static）。改用拥有值（String / Vec<T>），或在调用点先取视图再传入。",
  E0205_STACK_CLOSURE_ESCAPE: "含借用捕获的栈闭包不得离开本次调用：不得返回、存入堆或更长寿绑定。去掉捕获（零捕获闭包可直接返回），或改用拥有值。",
  E0207_LOCAL_VIEW_RETURN_ESCAPE: "返回视图的来源不能是本函数局部、own 形参或语句级临时值。改为返回拥有值（String），或让视图直接来自签名上可返回的形参。",
  E0211_IMPLICIT_MOVE_FORBIDDEN: "UniqueMove 要显式 own。调用写 f(own x)，绑定写 val y = own x；只读借用不要加 own。",
  E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP: "带自定义 drop 的值只能在 fn drop(own self) 里拆字段。请整体 own 移交。",
};

const E0106 = "E0106_READONLY_PARAM_MUTATION";
const E0201 = "E0201_USE_AFTER_OWN";
const E0203 = "E0203_VIEW_STRUCT_ESCAPE";
const E0205 = "E0205_STACK_CLOSURE_ESCAPE";
const E0207 = "E0207_LOCAL_VIEW_RETURN_ESCAPE";
const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";
const E0214 = "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP";

type Flow = "fall" | "return" | "break" | "continue";

// ---------------------------------------------------------------------------
// C3.2 视图来源令牌（core/03 §2）：字符串编码
//   "static"        字符串字面量 / literal 驻留池
//   "in:<param>"    形参值已携带的外部视图源
//   "place:<param>" 形参自身存储位置（合法去向取决于落点）
//   "env"           闭包值捕获环境的视图源（调用点映射为闭包值 Origin）
//   "local:<n>@<seq>" 局部绑定位置（seq 为声明序，用于 LIFO 寿命比较）
//   "temp"          语句级临时值 Temp_stmt
// ---------------------------------------------------------------------------

interface LoopExits {
  label: string | null;
  breaks: Binding[][][];
  continues: Binding[][][];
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
  isParam: boolean;
  mode: ParamMode;
  seq: number;
}

/** 每函数 FlowImpl：形参令牌 → ret / mut 去向（K1 §5，C3.5 落地产物序列化） */
interface FlowImpl {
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
  private readonly env: InferEnv = { bindingType: (n) => this.lookup(n)?.ty ?? null };
  // ---- C3.2 视图层状态 ----
  private curFn: CoreFn | null = null;
  private curTypeParams: ReadonlySet<string> = new Set();
  private curImpl: FlowImpl | null = null;
  private legalRet: ReadonlySet<string> = new Set();
  private seqCounter = 0;
  /** 已分析函数的 FlowImpl（按签名表键：name / Owner.m），前向引用回退契约 */
  private readonly impls = new Map<string, FlowImpl>();

  constructor(model: DesugarResult) {
    this.model = model;
  }

  run(): void {
    for (const fn of this.model.fns) this.checkFn(fn);
  }

  private err(code: SemaCode, span: SourceSpan, message: string): void {
    this.diagnostics.push({ code, message, fixRecipe: FIX[code], span });
  }

  private isViewTy(ty: CoreType | null): boolean {
    return isView(this.model, ty, this.curTypeParams);
  }

  private classify(ty: CoreType | null): Storage {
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

  private rootPath(e: CoreExpr): Place | null {
    const fields: string[] = [];
    let cur = e;
    while (cur.kind === "field") {
      fields.unshift(cur.name);
      cur = cur.target;
    }
    if (cur.kind === "ident" || cur.kind === "self") {
      return { name: cur.kind === "self" ? "self" : cur.name, fields };
    }
    return null;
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
    this.curTypeParams = new Set(fn.typeParams);
    this.curImpl = { ret: new Set(), dests: new Map() };
    this.seqCounter = fn.params.length;
    for (const p of fn.params) this.checkViewContainer(p.ty, p.span);
    this.checkViewContainer(fn.ret, fn.span);
    const tp = this.curTypeParams;
    const legalRet = new Set<string>(["static"]);
    const bindings = fn.params.map((p, i): Binding => {
      const view = isView(this.model, p.ty, tp);
      if (view) legalRet.add(`in:${p.name}`);
      if (placeCanEscape(this.model, p, tp)) legalRet.add(`place:${p.name}`);
      return {
        name: p.name,
        // mut 与 own 形参都是可变位置：own 形参归被调方所有，可出借 mut 亦可重赋值
        mutable: p.mode !== null,
        owned: p.mode === "own",
        storage: this.classify(p.ty),
        state: "alive" as const,
        ty: p.ty,
        origin: view ? new Set([`in:${p.name}`]) : new Set(),
        isParam: true,
        mode: p.mode,
        seq: i,
      };
    });
    this.legalRet = legalRet;
    this.stack = [bindings];
    this.checkStmt(fn.body);
    if (this.flow !== "return") this.dropFrame(0);
    const key = fn.owner !== null ? `${fn.owner}.${fn.name}` : fn.name;
    this.impls.set(key, this.curImpl);
    this.stack = [];
    this.flow = "fall";
    this.inDrop = false;
    this.selfType = null;
    this.curFn = null;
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
    this.stack.pop();
  }

  private cloneOf(stack: Binding[][]): Binding[][] {
    return stack.map((frame) => frame.map((b) => ({ ...b, origin: new Set(b.origin) })));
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
    if (e.cond !== null) this.checkExpr(e.cond);
    if (this.flow !== "fall") return;
    const parent = this.stack;
    const entry = this.cloneOf(parent);
    const bucket: LoopExits = { label: e.label, breaks: [], continues: [] };
    this.loops.push(bucket);
    const saved = this.flow;
    this.stack = this.cloneOf(parent);
    this.flow = "fall";
    this.checkStmts(e.body);
    const bodyFlow = this.flow;
    const bodyStack = this.stack;
    this.loops.pop();
    this.stack = parent;
    this.flow = saved;
    const backEdges = [...bucket.continues];
    if (bodyFlow === "fall") backEdges.push(bodyStack);
    this.noteBackEdges(parent, entry, backEdges, e.span);
    this.phiMoved(parent, bucket.breaks);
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

  /** 岛：mask / uncheck / 闭包。栈、控制流和 break 都不外溢。 */
  private island(body: readonly CoreStmt[]): void {
    const savedStack = this.stack;
    const savedFlow = this.flow;
    const savedLoops = this.loops;
    this.stack = this.cloneOf(savedStack);
    this.flow = "fall";
    this.loops = [];
    this.checkStmts(body);
    this.stack = savedStack;
    this.flow = savedFlow;
    this.loops = savedLoops;
  }

  private checkStmt(st: CoreStmt): void {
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
      if (ty === null && st.ty === null) this.unknownSites++;
      // 视图载荷的借用绑定经宿主溯源：形参宿主记 In，局部视图宿主并入其 Origin
      // （core/02 §4.6 / core/03 §2；宿主临时值的 Live 覆盖整个模式语句，不查 Temp）
      const origin = new Set<string>();
      if (isView(this.model, ty, this.curTypeParams) && st.host !== null) {
        this.hostViewOrigin(st.host, origin);
      }
      frame.push({
        name: st.name,
        mutable: st.borrow === "consume",
        owned: st.borrow === "consume",
        storage: this.classify(ty),
        state: "alive",
        ty,
        origin,
        isParam: false,
        mode: null,
        seq: this.seqCounter++,
      });
      return;
    }
    this.consumeInit(st.init, st.consuming);
    const peeled = this.peelOwn(st.init);
    const ty = st.ty ?? this.inferType(st.consuming || peeled.owned ? peeled.expr : st.init);
    if (ty === null && st.ty === null) this.unknownSites++;
    const origin = new Set<string>();
    if (isView(this.model, ty, this.curTypeParams)) {
      this.collectOrigin(st.init, origin);
      // 语句级临时值不得越过本语句进入绑定（core/03 §3.4）
      if (origin.has("temp")) {
        this.err(E0207, st.span, `绑定 ${st.name} 的视图来自语句级临时对象，分号处即销毁；先把宿主绑定到局部再取视图`);
      }
      this.checkViewContainer(ty, st.span);
    }
    frame.push({
      name: st.name,
      mutable: st.mutable,
      owned: true,
      storage: this.classify(ty),
      state: "alive",
      ty,
      origin,
      isParam: false,
      mode: null,
      seq: this.seqCounter++,
    });
  }

  private checkAssign(st: Extract<CoreStmt, { kind: "assign" }>): void {
    for (const ix of st.indexes) this.checkExpr(ix);
    const b = this.lookup(st.base);
    const before = b?.state;
    const n0 = this.diagnostics.length;
    this.consumeInit(st.value, false);
    if (b === null) return;
    if (!b.mutable) {
      this.err(E0106, st.span, `不能给只读绑定 ${st.base} 赋值`);
      return;
    }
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

  /** C3.2：写入视图去向时按两档合法性吸收右值 Origin（core/03 §3.3a K1-I0 / §3.7） */
  private absorbAssign(b: Binding, st: Extract<CoreStmt, { kind: "assign" }>): void {
    const destTy =
      st.fields.length > 0 ? this.placeType(b, st.fields)
      : st.indexed ? elemType(this.model, b.ty)
      : b.ty;
    if (!this.isViewTy(destTy)) return;
    const org = this.viewOrigin(st.value);
    this.absorbDest(b, org, st.span);
  }

  /**
   * 去向合法性：mut 形参去向只收 Static / In / env（§3.3a 两档）；
   * 局部去向拒 Temp（§3.4）与比目标短命的 local 令牌（声明序比较）。
   */
  private absorbDest(b: Binding, org: ReadonlySet<string>, span: SourceSpan): void {
    if (org.size === 0) return;
    if (b.isParam && b.mode === "mut") {
      const bad = [...org].filter((t) => t !== "static" && t !== "env" && !t.startsWith("in:"));
      if (bad.length > 0) {
        this.err(E0203, span, `写入 mut 去向 ${b.name} 的视图含非法令牌 ${bad.join("、")}；mut 去向只收 In / Static`);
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
        this.err(E0207, span, `写入 ${b.name} 的视图来自语句级临时对象，分号处即销毁`);
      }
      for (const t of org) {
        if (!t.startsWith("local:")) continue;
        const seq = Number(t.slice(t.indexOf("@") + 1));
        if (seq > b.seq) {
          this.err(E0203, span, `视图来源 ${b.name} 先于其源绑定死亡：目标比来源更长寿`);
        }
      }
    }
    for (const t of org) b.origin.add(t);
  }

  /** 绑定初始化或赋值右值：own 移交，纯路径按复制规则，其余只检查内部调用。 */
  private consumeInit(expr: CoreExpr, consuming: boolean): void {
    const peeled = this.peelOwn(expr);
    if (consuming || peeled.owned) this.ownPlace(peeled.expr);
    else if (this.rootPath(expr) !== null) this.copyPlace(expr);
    else this.checkExpr(expr);
  }

  private checkReturn(value: CoreExpr | null, span: SourceSpan, skipView = false): void {
    if (value === null) return;
    if (!skipView) this.checkRetView(value, span);
    const peeled = this.peelOwn(value);
    if (peeled.owned) {
      this.ownPlace(peeled.expr);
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
    this.checkExpr(value);
  }

  /**
   * C3.2 返回视图溯源（core/03 §3.3）：Origin(e) ⊆ Legal(ret)，
   * Legal(ret) = {Static} ∪ {In(p)} ∪ {Place(p) | p 落点为调用方位置}。
   * 返回类型为闭包时按栈闭包逃逸报 E0205；零捕获字面量在构造点豁免（F5）。
   */
  private checkRetView(value: CoreExpr, span: SourceSpan): void {
    const fn = this.curFn;
    if (fn === null) return;
    const rt = fn.ret;
    if (!isView(this.model, rt, this.curTypeParams)) return;
    if (value.kind === "closure" && value.captures.length === 0) return;
    const org = this.viewOrigin(value);
    const bad = [...org].filter((t) => !this.legalRet.has(t));
    if (bad.length > 0) {
      const code = rt !== null && rt.kind === "closure" ? E0205 : E0207;
      this.err(code, span, `返回视图的来源 ${bad.join("、")} 不在 Legal(ret) 中（局部 / own 形参 / 临时值不得作源）`);
    }
    if (this.curImpl !== null) {
      for (const t of org) {
        if (t === "static" || t === "env" || t.startsWith("in:") || t.startsWith("place:")) {
          this.curImpl.ret.add(t);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // C3.2 来源令牌演算（core/03 §2 路径规则 / §3.6–§3.7 摘要应用）
  // -------------------------------------------------------------------------

  /** 视图类型表达式的来源令牌集；非视图表达式恒为空集 */
  private viewOrigin(e: CoreExpr): Set<string> {
    const out = new Set<string>();
    if (this.isViewTy(this.inferType(e))) this.collectOrigin(e, out);
    return out;
  }

  /** 按路径规则收集 e 的来源：以最后一条视图边 / 共享边为准 */
  private collectOrigin(e: CoreExpr, out: Set<string>): void {
    switch (e.kind) {
      case "literal":
        if (e.lit === "string") out.add("static");
        return;
      case "ident":
      case "self": {
        const b = this.lookup(e.kind === "self" ? "self" : e.name);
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
      case "index":
        // 下标穿过 []T 视图边或容器所有权边，元素内的视图随宿主 Origin
        this.collectOrigin(e.target, out);
        return;
      case "call": {
        const r = this.callApply(e).result;
        if (r.size > 0) {
          for (const t of r) out.add(t);
          return;
        }
        // opaque 变体构造等非签名调用：视图载荷并入实参 Origin
        if (e.callee.kind === "opaque") for (const a of e.args) this.collectOrigin(a.expr, out);
        return;
      }
      case "struct":
        for (const f of e.fields) this.collectOrigin(f, out);
        return;
      case "branch":
        for (const arm of e.arms) {
          const last = arm[arm.length - 1];
          if (last !== undefined && last.kind === "expr") this.collectOrigin(last.expr, out);
        }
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
          } else {
            const tok = this.placeRoot({ kind: "ident", name: c.name, span: c.span });
            if (tok !== null) out.add(tok);
          }
        }
        return;
      case "alloc":
      case "seq":
      case "loop":
      case "island":
      case "pipe":
      case "opaque":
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
   * 形参根 → place:p（落点合法性在去向处判定），局部根 → local:x@seq，
   * 非位置（调用 / 字面量结果）→ temp（Temp_stmt，§3.4）。
   */
  private placeRoot(e: CoreExpr): string | null {
    let cur = e;
    for (;;) {
      if (cur.kind === "field") {
        cur = cur.target;
      } else if (cur.kind === "index") {
        cur = cur.target;
      } else if (cur.kind === "unwrap" || cur.kind === "own") {
        cur = cur.inner;
      } else break;
    }
    if (cur.kind === "ident" || cur.kind === "self") {
      const b = this.lookup(cur.kind === "self" ? "self" : cur.name);
      if (b === null) return null;
      return b.isParam ? `place:${b.name}` : `local:${b.name}@${b.seq}`;
    }
    return "temp";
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

  /** FlowImpl 查找键：与签名表同构（name / Owner.m）；闭包值被调无具名目标 */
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
      if (t.kind === "name") return `${t.name}.${c.name}`;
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
  } {
    const result = new Set<string>();
    const dests = new Map<string, Set<string>>();
    const recv = call.callee.kind === "field" ? call.callee.target : null;
    const hit = builtinSig(this.model, call, this.env);
    let sig = hit?.sig ?? null;
    let closureTy: CoreType | null = null;
    if (sig === null) {
      closureTy = this.inferType(call.callee);
      if (closureTy !== null && closureTy.kind === "closure") {
        sig = {
          typeParams: [],
          params: closureTy.params.map((ty, i) => ({
            name: `p${i}`,
            isSelf: false,
            mode: closureTy.modes[i] ?? null,
            ty,
          })),
          ret: closureTy.ret,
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
      if (t === "in") return [...this.viewOrigin(a)];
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
      return { result, dests, sig, selfInSig };
    }
    if (sig === null) return { result, dests, sig, selfInSig };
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
      return { result, dests, sig, selfInSig };
    }
    // FlowContract：只由签名决定的合法边（前向引用 / 函数值被调回退此处）
    const tp = new Set(sig.typeParams);
    const mutViewDests = sig.params.filter((p) => p.mode === "mut" && isView(this.model, p.ty, tp));
    apply("static", -1, "ret");
    sig.params.forEach((p, i) => {
      if (isView(this.model, p.ty, tp)) {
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
    return { result, dests, sig, selfInSig };
  }

  /** 调用后 mut 去向吸收（§3.7）：类型为视图的 mut 实参并入映射令牌并即时检查 */
  private applyCallAbsorb(call: Extract<CoreExpr, { kind: "call" }>): void {
    const { dests, sig, selfInSig } = this.callApply(call);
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
      this.absorbDest(b, toks, call.span);
    }
  }

  /**
   * 视图元素容器与堆视图禁令（core/03 §1.3 / §3.1）：
   * Vec / SlotBuf / SlotPut 的元素不得为视图；heap 指针不得指向视图。
   */
  private checkViewContainer(ty: CoreType | null, span: SourceSpan): void {
    if (ty === null) return;
    switch (ty.kind) {
      case "name":
        if (
          (ty.name === "Vec" || ty.name === "SlotBuf" || ty.name === "SlotPut") &&
          ty.args.some((a) => this.isViewTy(a))
        ) {
          this.err(E0203, span, `${ty.name}<视图类型> 在 MVP 不得构造（视图元素容器 deferred，core/03 §1.3）`);
        }
        for (const a of ty.args) this.checkViewContainer(a, span);
        return;
      case "star":
        if (this.isViewTy(ty.inner)) {
          this.err(E0203, span, "视图不得驻留堆上（heap 视图禁构造）");
        }
        return;
      case "nullable":
        this.checkViewContainer(ty.inner, span);
        return;
      default:
        return;
    }
  }

  private noteMoved(path: Place, span: SourceSpan): void {
    const b = this.lookup(path.name);
    if (b !== null && b.state === "moved") {
      this.err(E0201, span, `绑定 ${path.name} 已移交，不能再使用`);
    }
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
    if (path.fields.length > 0) {
      const ty = this.placeType(b, path.fields);
      // 字段类型解析不到就跳过，避免对未声明结构误报。
      if (ty !== null && this.classify(ty) === "unique") {
        this.err(E0211, e.span, `不能隐式复制 ${path.name}.${path.fields.join(".")}。UniqueMove 需要 own`);
      }
      return;
    }
    if (b.storage === "unique") {
      this.err(E0211, e.span, `不能隐式复制 ${path.name}。UniqueMove 需要 own`);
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
      this.checkExpr(cur);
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
    if (path.fields.length > 0) {
      const dropName = this.tornTypeName(b, path.fields);
      const inside = this.inDrop && dropName === this.selfType;
      if (dropName !== null && this.model.userDrop.has(dropName) && !inside) {
        this.err(E0214, cur.span, `不能从 ${path.name} 拆出字段。该类型有自定义 drop`);
      }
      // 非 drop 结构的字段级 own 本片不追踪，也不把根标成 Moved。
      return;
    }
    if (b.storage === "trivial") return;
    b.state = "moved";
  }

  private alreadyMoved(e: CoreExpr): boolean {
    const path = this.rootPath(e);
    if (path === null) return false;
    const b = this.lookup(path.name);
    return b !== null && b.state === "moved";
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
      this.ownPlace(eff.expr);
      return;
    }
    if (eff.mode === "own") {
      if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
      else this.err(E0211, arg.span, "own 实参不能传给非 own 形参");
      nested();
      return;
    }
    if (param.mode === "mut") {
      if (this.alreadyMoved(eff.expr)) {
        this.err(E0201, arg.span, "实参已移交");
        return;
      }
      if (eff.mode !== "mut") {
        this.err(E0106, arg.span, `调用 mut 形参 ${param.name} 必须写 mut`);
        nested();
        return;
      }
      if (!this.placeMutable(eff.expr)) this.err(E0106, arg.span, "mut 实参必须是 var 或 mut 形参");
      return;
    }
    if (eff.mode === "mut") {
      if (this.alreadyMoved(eff.expr)) this.err(E0201, arg.span, "实参已移交");
      else this.err(E0106, arg.span, "只读形参不能传 mut");
      return;
    }
    this.checkExpr(eff.expr);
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
    if (mode === "mut" && !this.receiverIsStar(expr) && !this.placeMutable(expr)) {
      this.err(E0106, expr.span, "mut self 方法需要 var 或 mut 绑定");
    }
  }

  /** 调用签名：用户函数优先，内建方法 / 关联函数查 builtins 表（模态检查用） */
  private callSig(call: Extract<CoreExpr, { kind: "call" }>): FnSig | null {
    return builtinSig(this.model, call, this.env)?.sig ?? null;
  }

  private checkCall(call: Extract<CoreExpr, { kind: "call" }>): void {
    this.checkCallModes(call);
    this.applyCallAbsorb(call);
  }

  private checkCallModes(call: Extract<CoreExpr, { kind: "call" }>): void {
    if (call.callee.kind === "field" || call.callee.kind === "opaque") {
      const target = call.callee.kind === "field" ? call.callee.target : null;
      const sig = this.callSig(call);
      if (sig === null) {
        if (target !== null) this.checkExpr(target);
        for (const a of call.args) this.checkExpr(a.expr);
        return;
      }
      const selfParam = sig.params[0]?.isSelf === true ? sig.params[0] : null;
      if (selfParam !== null && target !== null) this.checkReceiver(target, selfParam.mode);
      else if (target !== null) this.checkExpr(target);
      this.zipArgs(call.args, selfParam !== null ? sig.params.slice(1) : sig.params);
      return;
    }
    if (call.callee.kind === "ident") {
      const sig = this.model.sigs.get(call.callee.name);
      if (sig !== undefined) {
        this.zipArgs(call.args, sig.params);
        return;
      }
    } else {
      this.checkExpr(call.callee);
    }
    for (const a of call.args) this.checkExpr(a.expr);
  }

  /** `left |> callee(args)`：left 占被调的第一个位置参数，按其模式消费。 */
  private checkPipe(e: Extract<CoreExpr, { kind: "pipe" }>): void {
    let sig: FnSig | null = null;
    if (e.callee.kind === "ident") {
      sig = this.model.sigs.get(e.callee.name) ?? null;
    } else if (e.callee.kind === "field") {
      this.checkExpr(e.callee.target);
      const fake: Extract<CoreExpr, { kind: "call" }> = {
        kind: "call",
        callee: e.callee,
        args: e.args,
        span: e.span,
      };
      sig = this.callSig(fake);
    } else {
      this.checkExpr(e.callee);
    }
    if (sig === null) {
      this.checkExpr(e.left);
      for (const a of e.args) this.checkExpr(a.expr);
      return;
    }
    const params =
      e.callee.kind === "field" && sig.params[0]?.isSelf === true ? sig.params.slice(1) : sig.params;
    const first = params[0];
    if (first === undefined || first.mode === null) {
      this.checkExpr(e.left);
    } else if (first.mode === "own") {
      this.ownPlace(e.left);
    } else {
      if (this.alreadyMoved(e.left)) this.err(E0201, e.left.span, "实参已移交");
      else if (!this.placeMutable(e.left)) {
        this.err(E0106, e.left.span, `调用 mut 形参 ${first.name} 需要 var 或 mut 绑定`);
      }
      if (this.rootPath(e.left) === null) this.checkExpr(e.left);
    }
    for (const a of e.args) this.checkExpr(a.expr);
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
        if (path !== null) this.noteMoved(path, e.span);
        break;
      }
      case "field": {
        const path = this.rootPath(e);
        if (path !== null) this.noteMoved(path, e.span);
        else this.checkExpr(e.target);
        break;
      }
      case "index": {
        // 下标位置不是字段链：容器与下标各自求值
        this.checkExpr(e.target);
        this.checkExpr(e.index);
        break;
      }
      case "unwrap":
        this.checkExpr(e.inner);
        break;
      case "own":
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
            this.checkExpr(c.init);
            continue;
          }
          const ident: CoreExpr = { kind: "ident", name: c.name, span: c.span };
          if (c.mode === "own") this.ownPlace(ident);
          else if (c.mode === "mut") {
            if (this.alreadyMoved(ident)) this.err(E0201, c.span, "捕获目标已移交");
            else if (!this.placeMutable(ident)) this.err(E0106, c.span, "mut 捕获需要 var 或 mut 绑定");
          } else this.checkExpr(ident);
        }
        // 闭包体是内岛：return 与 FlowImpl 归属闭包自身，不外溢到外层函数
        const sFn = this.curFn;
        const sImpl = this.curImpl;
        const sLegal = this.legalRet;
        const sTp = this.curTypeParams;
        this.curFn = null;
        this.curImpl = null;
        this.legalRet = new Set();
        this.island(e.body);
        this.curFn = sFn;
        this.curImpl = sImpl;
        this.legalRet = sLegal;
        this.curTypeParams = sTp;
        break;
      }
      case "seq":
        for (const x of e.exprs) this.checkExpr(x);
        break;
      case "struct":
        for (const f of e.fields) this.checkExpr(f);
        break;
      case "alloc":
        for (const f of e.fields) this.checkExpr(f);
        // C3.2：视图不得驻留堆上（core/03 §3.1）
        if (isView(this.model, { kind: "name", name: e.typeName, args: [] }, this.curTypeParams)) {
          this.err(E0203, e.span, `视图类型 ${e.typeName} 不得驻留堆上`);
        }
        break;
      case "branch":
        this.checkBranch(e);
        break;
      case "loop":
        this.checkLoop(e);
        break;
      case "island":
        this.island(e.body);
        break;
    }
  }
}

export interface OwnershipReport {
  readonly diagnostics: SemaDiagnostic[];
  /** 类型推不出而跳过的位置数（Q4 口径，准出报告公开） */
  readonly unknownSites: number;
}

export function checkOwnership(model: DesugarResult): OwnershipReport {
  const checker = new Checker(model);
  checker.run();
  return { diagnostics: checker.diagnostics, unknownSites: checker.unknownSites };
}
