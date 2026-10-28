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
// bind）按 core/02 §4.3 建非拥有 / 拥有绑定。IsView 冻结与三禁忌归 C3.2+。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import type { CoreArg, CoreExpr, CoreFn, CoreStmt, CoreType, DesugarResult, FnSig, ParamMode } from "../hir/core_ast.ts";
import {
  autoDeref,
  builtinSig,
  fieldType,
  inferType,
  named,
  peelNullable,
  selType,
  storageClass,
  type InferEnv,
  type Storage,
} from "../sema/types.ts";

export type SemaCode =
  | "E0106_READONLY_PARAM_MUTATION"
  | "E0201_USE_AFTER_OWN"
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
  E0211_IMPLICIT_MOVE_FORBIDDEN: "UniqueMove 要显式 own。调用写 f(own x)，绑定写 val y = own x；只读借用不要加 own。",
  E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP: "带自定义 drop 的值只能在 fn drop(own self) 里拆字段。请整体 own 移交。",
};

const E0106 = "E0106_READONLY_PARAM_MUTATION";
const E0201 = "E0201_USE_AFTER_OWN";
const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";
const E0214 = "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP";

type Flow = "fall" | "return" | "break" | "continue";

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

  constructor(model: DesugarResult) {
    this.model = model;
  }

  run(): void {
    for (const fn of this.model.fns) this.checkFn(fn);
  }

  private err(code: SemaCode, span: SourceSpan, message: string): void {
    this.diagnostics.push({ code, message, fixRecipe: FIX[code], span });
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
    this.stack = [
      fn.params.map((p) => ({
        name: p.name,
        // mut 与 own 形参都是可变位置：own 形参归被调方所有，可出借 mut 亦可重赋值
        mutable: p.mode !== null,
        owned: p.mode === "own",
        storage: this.classify(p.ty),
        state: "alive" as const,
        ty: p.ty,
      })),
    ];
    this.checkStmt(fn.body);
    if (this.flow !== "return") this.dropFrame(0);
    this.stack = [];
    this.flow = "fall";
    this.inDrop = false;
    this.selfType = null;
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
    return stack.map((frame) => frame.map((b) => ({ ...b })));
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
        // 与 return 同构：投递值按返回规则消费，随后全量析构并发散。
        this.checkReturn(st.value, st.span);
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
      frame.push({
        name: st.name,
        mutable: st.borrow === "consume",
        owned: st.borrow === "consume",
        storage: this.classify(ty),
        state: "alive",
        ty,
      });
      return;
    }
    this.consumeInit(st.init, st.consuming);
    const peeled = this.peelOwn(st.init);
    const ty = st.ty ?? this.inferType(st.consuming || peeled.owned ? peeled.expr : st.init);
    if (ty === null && st.ty === null) this.unknownSites++;
    frame.push({
      name: st.name,
      mutable: st.mutable,
      owned: true,
      storage: this.classify(ty),
      state: "alive",
      ty,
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
      return;
    }
    if (b.state === "moved") this.err(E0201, st.span, `绑定 ${st.base} 已移交，不能再写它的字段`);
  }

  /** 绑定初始化或赋值右值：own 移交，纯路径按复制规则，其余只检查内部调用。 */
  private consumeInit(expr: CoreExpr, consuming: boolean): void {
    const peeled = this.peelOwn(expr);
    if (consuming || peeled.owned) this.ownPlace(peeled.expr);
    else if (this.rootPath(expr) !== null) this.copyPlace(expr);
    else this.checkExpr(expr);
  }

  private checkReturn(value: CoreExpr | null, span: SourceSpan): void {
    if (value === null) return;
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
        this.island(e.body);
        break;
      }
      case "seq":
        for (const x of e.exprs) this.checkExpr(x);
        break;
      case "struct":
      case "alloc":
        for (const f of e.fields) this.checkExpr(f);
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
