// ============================================================================
// jrt —— M2b-1 参考执行的审计运行时
//
// 依据：docs/plan/m2b_reference_execution_plan.md；语义以
// docs/plan/m2b_reference_execution_semantics.md（R0 对照表）为准，表中每行注明规范出处。
//
// 两层实体：
//   Cell（存储单元）：栈槽、字段、缓冲区元素、堆块内容。带代际号；移出、覆写、
//                    作用域结束、所在缓冲区释放都使取自它的位置引用失效。
//   Res（资源）：堆块、缓冲区、字符串缓冲、带析构钩子的实例、错误节点。
//                用于判定双重析构（V1）与泄漏（V2）。
// 只判真实的内存错误（R0 §0 第 1 条），不复判静态规则；不 import 检查器（计划 §2 第 2 条）。
// ============================================================================

// ---------------------------------------------------------------------------
// 违例、故障与计步
// ---------------------------------------------------------------------------

/** R0 §0：V1 内存违例与 V2 泄漏 */
export type ViolationKind =
  | "UAF" //            经已释放的存储访问
  | "DOUBLE_DROP" //    重复析构
  | "READ_MOVED" //     读已移交的槽
  | "READ_UNINIT" //    读未初始化的槽
  | "STALE_REF" //      经失效的位置引用或视图访问（存储已移出、覆写或重新分配）
  | "LEAK"; //          结束时仍存活的资源

export class Violation extends Error {
  readonly kind: ViolationKind;
  readonly site: string;
  constructor(kind: ViolationKind, message: string, site: string) {
    super(`[${kind}] ${message} @${site}`);
    this.kind = kind;
    this.site = site;
  }
}

/** 规范定义的故障（core/04 §7.5），不是违例 */
export class Fault extends Error {
  readonly fault: string;
  readonly site: string;
  constructor(fault: string, message: string, site: string) {
    super(`${fault}: ${message} @${site}`);
    this.fault = fault;
    this.site = site;
  }
}

/** 计步预算用完（计划 §3.1 的 T 类） */
export class StepLimit extends Error {}

// ---------------------------------------------------------------------------
// 资源与存储单元
// ---------------------------------------------------------------------------

export type ResKind = "box" | "buf" | "strbuf" | "inst" | "node";

export class Res {
  readonly id: number;
  readonly kind: ResKind;
  readonly type: string;
  readonly site: string;
  live = true;
  /** strbuf 的引用计数（core/01 §3.2）；其余资源恒为 1 */
  rc = 1;
  constructor(id: number, kind: ResKind, type: string, site: string) {
    this.id = id;
    this.kind = kind;
    this.type = type;
    this.site = site;
  }
}

export type CellState = "uninit" | "alive" | "moved";

export class Cell {
  readonly id: number;
  readonly name: string;
  readonly site: string;
  /** 绑定是否拥有其值；只有拥有的单元在出口析构（core/02 §3.2） */
  readonly owned: boolean;
  state: CellState;
  value: Value;
  gen = 0;
  /** 存储本身已释放（作用域结束、所在缓冲区或堆块释放） */
  dead = false;
  constructor(id: number, name: string, value: Value, state: CellState, owned: boolean, site: string) {
    this.id = id;
    this.name = name;
    this.value = value;
    this.state = state;
    this.owned = owned;
    this.site = site;
  }
}

// ---------------------------------------------------------------------------
// 值（R0 §1）
// ---------------------------------------------------------------------------

/** 记录：struct / 元组 / 定长数组（字段名用 "0"、"1"…）；mv 记钩子体内已移出的字段 */
export interface Rec {
  readonly k: "rec";
  readonly t: string;
  readonly f: Record<string, Value>;
  /** 带析构钩子的实例身份（双重析构判定）；无钩子为 null */
  readonly res: Res | null;
  readonly mv: Set<string>;
}
export interface EnumV {
  readonly k: "enum";
  readonly t: string;
  readonly v: string;
  readonly p: Value[];
}
export interface Box {
  readonly k: "box";
  readonly res: Res;
  readonly cell: Cell;
}
export interface Buf {
  readonly res: Res;
  readonly cells: Cell[];
}
/** Vec 头：内联值，buf 随重新分配改指 */
export interface VecV {
  readonly k: "vec";
  readonly t: string;
  buf: Buf;
}
export interface StrBuf {
  readonly res: Res | null; // null = 静态区（literal），永不释放
  readonly text: string;
}
export interface StrV {
  readonly k: "str";
  sb: StrBuf;
}
/**
 * 视图：str / []T（core/03）。字符串视图校验缓冲区存活；切片视图在创建时快照所覆盖的单元
 * （真实实现中切片长度创建即固定），访问时逐个校验——缓冲区重新分配或元素被 pop 都会暴露。
 */
export interface View {
  readonly k: "view";
  readonly sb: StrBuf | null;
  readonly buf: Buf | null;
  readonly cells: readonly Cell[];
  readonly lo: number;
  readonly hi: number;
}
/** 位置引用：借用绑定、mut 实参、元素位置（R0 §1 Loc） */
export interface Loc {
  readonly k: "loc";
  readonly cell: Cell;
  readonly gen: number;
  readonly path: readonly string[];
}
export type Value =
  | bigint
  | number
  | boolean
  | null
  | undefined
  | Rec
  | EnumV
  | Box
  | VecV
  | StrV
  | View
  | Loc
  | ((...args: never[]) => unknown);

export interface DropEvent {
  readonly what: string;
  readonly type: string;
  readonly site: string;
}

/** 类型描述：codegen 为每个用户类型登记（字段按声明顺序；hook 为用户 drop 钩子） */
export interface TypeDesc {
  readonly fields: readonly string[];
  readonly hook: ((self: Value) => void) | null;
}

// ---------------------------------------------------------------------------
// 整数（core/01 §1.3；R0 §8）
// ---------------------------------------------------------------------------

export type IntTy = "i8" | "i16" | "i32" | "i64" | "u8" | "u16" | "u32" | "u64" | "isize" | "usize";

function bitsOf(t: IntTy): { bits: bigint; signed: boolean } {
  switch (t) {
    case "i8":
      return { bits: 8n, signed: true };
    case "i16":
      return { bits: 16n, signed: true };
    case "i32":
      return { bits: 32n, signed: true };
    case "i64":
    case "isize": // R0 G6：固定 64 位
      return { bits: 64n, signed: true };
    case "u8":
      return { bits: 8n, signed: false };
    case "u16":
      return { bits: 16n, signed: false };
    case "u32":
      return { bits: 32n, signed: false };
    case "u64":
    case "usize":
      return { bits: 64n, signed: false };
  }
}

export function intRange(t: IntTy): { min: bigint; max: bigint } {
  const { bits, signed } = bitsOf(t);
  return signed ? { min: -(1n << (bits - 1n)), max: (1n << (bits - 1n)) - 1n } : { min: 0n, max: (1n << bits) - 1n };
}

// ---------------------------------------------------------------------------
// 运行时
// ---------------------------------------------------------------------------

export class Runtime {
  private nextId = 1;
  private readonly res: Res[] = [];
  private readonly scopes: Cell[][] = [];
  private readonly types = new Map<string, TypeDesc>();
  readonly events: DropEvent[] = [];
  private steps = 0;
  private readonly budget: number;

  constructor(budget = 1_000_000) {
    this.budget = budget;
  }

  // ---- 类型登记与计步 ---------------------------------------------------------

  defineType(name: string, desc: TypeDesc): void {
    this.types.set(name, desc);
  }

  tick(): void {
    this.steps += 1;
    if (this.steps > this.budget) throw new StepLimit(`超出计步预算 ${this.budget}`);
  }

  get stepCount(): number {
    return this.steps;
  }

  // ---- 资源 ------------------------------------------------------------------

  private newRes(kind: ResKind, type: string, site: string): Res {
    const r = new Res(this.nextId++, kind, type, site);
    this.res.push(r);
    return r;
  }

  private release(r: Res, what: string, site: string): void {
    if (!r.live) throw new Violation("DOUBLE_DROP", `${what}（${r.type}，分配于 ${r.site}）被重复析构`, site);
    r.live = false;
    this.events.push({ what, type: r.type, site });
  }

  /** 泄漏检查：返回 since 之后分配、至今仍存活的资源（R0 §4；G3 字符串缓冲 rc > 0 亦算） */
  leaks(since = 0): Violation[] {
    return this.res
      .filter((r) => r.id > since && r.live)
      .map((r) => new Violation("LEAK", `${r.kind} ${r.type}（分配于 ${r.site}）结束时仍存活`, r.site));
  }

  /** 当前资源水位，供蓝图测试划定范围 */
  mark(): number {
    return this.nextId - 1;
  }

  // ---- 作用域与槽（R0 §2、§4） -----------------------------------------------

  enter(): void {
    this.scopes.push([]);
  }

  /** 新建槽。owned=false 用于只读 / mut 形参与借用绑定（出口不析构） */
  decl(name: string, value: Value, owned: boolean, site: string): Cell {
    const c = new Cell(this.nextId++, name, value, value === undefined ? "uninit" : "alive", owned, site);
    const top = this.scopes[this.scopes.length - 1];
    if (top === undefined) throw new Error("jrt：decl 前须 enter");
    top.push(c);
    return c;
  }

  /** 作用域出口：拥有且 Alive 的槽按声明逆序析构，随后所有槽的存储释放 */
  exit(site: string): void {
    const top = this.scopes.pop();
    if (top === undefined) throw new Error("jrt：exit 无对应 enter");
    for (let i = top.length - 1; i >= 0; i--) {
      const c = top[i];
      if (c === undefined) continue;
      if (c.owned && c.state === "alive") this.dropValue(c.value, site);
      c.state = "moved";
      c.dead = true;
      c.gen++;
    }
  }

  /** return / ? / raise：从当前作用域起逐层退出到第 depth 层（含） */
  unwindTo(depth: number, site: string): void {
    while (this.scopes.length > depth) this.exit(site);
  }

  get depth(): number {
    return this.scopes.length;
  }

  private checkCell(c: Cell, site: string): void {
    if (c.dead) throw new Violation("UAF", `槽 ${c.name} 的存储已释放`, site);
    if (c.state === "moved") throw new Violation("READ_MOVED", `槽 ${c.name} 已移交`, site);
    if (c.state === "uninit") throw new Violation("READ_UNINIT", `槽 ${c.name} 未初始化`, site);
  }

  /** 读绑定（只读使用；不改变状态） */
  read(c: Cell, site: string): Value {
    this.checkCell(c, site);
    return c.value;
  }

  /** own x：取值并置 Moved（core/02 §2.2） */
  move(c: Cell, site: string): Value {
    this.checkCell(c, site);
    const v = c.value;
    c.state = "moved";
    c.gen++;
    return v;
  }

  /** drop x：提前执行出口动作（core/02 §3.4 第 1 条） */
  dropCell(c: Cell, site: string): void {
    this.checkCell(c, site);
    if (c.owned) this.dropValue(c.value, site);
    c.state = "moved";
    c.gen++;
  }

  /** 覆写三步（core/02 §3.1 第 7 条）：先写入新值，再析构旧值 */
  assign(c: Cell, v: Value, site: string): void {
    if (c.dead) throw new Violation("UAF", `槽 ${c.name} 的存储已释放`, site);
    const old = c.state === "alive" ? c.value : undefined;
    const hadOld = c.state === "alive";
    c.value = v;
    c.state = "alive";
    c.gen++;
    if (hadOld && c.owned) this.dropValue(old, site);
  }

  // ---- 位置引用（R0 §1 Loc；core/02 §3.5） -----------------------------------

  loc(c: Cell, path: readonly string[], site: string): Loc {
    this.checkCell(c, site);
    return { k: "loc", cell: c, gen: c.gen, path };
  }

  /** 位置引用的子路径（字段访问不改变根） */
  subLoc(l: Loc, field: string): Loc {
    return { k: "loc", cell: l.cell, gen: l.gen, path: [...l.path, field] };
  }

  private checkLoc(l: Loc, site: string): void {
    if (l.cell.dead) throw new Violation("UAF", `位置 ${l.cell.name} 的存储已释放`, site);
    if (l.cell.gen !== l.gen) {
      throw new Violation("STALE_REF", `位置 ${l.cell.name} 取得后已被移出、覆写或重新分配`, site);
    }
    if (l.cell.state !== "alive") throw new Violation("READ_MOVED", `位置 ${l.cell.name} 已移交`, site);
  }

  /** 经位置引用读 */
  lread(l: Loc, site: string): Value {
    this.checkLoc(l, site);
    let v: Value = l.cell.value;
    for (const f of l.path) v = this.field(v, f, site);
    return v;
  }

  /** 经位置引用写（覆写三步，作用于路径末端） */
  lwrite(l: Loc, v: Value, site: string): void {
    this.checkLoc(l, site);
    if (l.path.length === 0) {
      const old = l.cell.value;
      l.cell.value = v;
      this.dropValue(old, site);
      return;
    }
    let host: Value = l.cell.value;
    for (const f of l.path.slice(0, -1)) host = this.field(host, f, site);
    const last = l.path[l.path.length - 1] ?? "";
    const r = this.recOf(host, site);
    const old = r.f[last];
    r.f[last] = v;
    this.dropValue(old, site);
  }

  // ---- 记录、枚举、堆块 -------------------------------------------------------

  /** 构造事务（core/02 §3.2 第 3 条）：调用方先把初始化式全部求值到 init，再调用本函数 */
  rec(t: string, init: Record<string, Value>, site: string): Rec {
    const desc = this.types.get(t);
    const res = desc?.hook != null ? this.newRes("inst", t, site) : null;
    return { k: "rec", t, f: { ...init }, res, mv: new Set() };
  }

  enumv(t: string, v: string, p: Value[]): EnumV {
    return { k: "enum", t, v, p };
  }

  private recOf(v: Value, site: string): Rec {
    if (v !== null && typeof v === "object" && "k" in v && v.k === "rec") return v;
    throw new Error(`jrt：期望记录，得到 ${describe(v)} @${site}`);
  }

  /** 字段读：heap 自动脱壳一层（core/02 §2.5） */
  field(v: Value, name: string, site: string): Value {
    const base = this.deref(v, site);
    const r = this.recOf(base, site);
    if (r.mv.has(name)) throw new Violation("READ_MOVED", `字段 ${r.t}.${name} 已移出`, site);
    return r.f[name];
  }

  /** 钩子体内 own self.f（core/02 §3.4 第 5 条）：第 2 阶段跳过该字段 */
  moveField(v: Value, name: string, site: string): Value {
    const r = this.recOf(this.deref(v, site), site);
    if (r.mv.has(name)) throw new Violation("READ_MOVED", `字段 ${r.t}.${name} 已移出`, site);
    r.mv.add(name);
    return r.f[name];
  }

  /** new heap：操作数已求值完成后分配堆块（core/02 §2.2.1、§3.2 第 3 条） */
  box(t: string, v: Value, site: string): Box {
    const res = this.newRes("box", t, site);
    const cell = new Cell(this.nextId++, `heap ${t}`, v, "alive", true, site);
    return { k: "box", res, cell };
  }

  /** heap 解引用：堆块须存活 */
  deref(v: Value, site: string): Value {
    if (v !== null && typeof v === "object" && "k" in v) {
      if (v.k === "box") {
        if (!v.res.live) throw new Violation("UAF", `堆块 ${v.res.type}（分配于 ${v.res.site}）已释放`, site);
        return v.cell.value;
      }
      if (v.k === "loc") return this.deref(this.lread(v, site), site);
    }
    return v;
  }

  /** 堆块内容的位置引用 */
  boxLoc(b: Box, site: string): Loc {
    if (!b.res.live) throw new Violation("UAF", `堆块 ${b.res.type} 已释放`, site);
    return { k: "loc", cell: b.cell, gen: b.cell.gen, path: [] };
  }

  // ---- 复制（R0 §1：TrivialCopy 按值，SharedValue 计数加一） -------------------

  copy(v: Value): Value {
    if (v === null || typeof v !== "object") return v;
    switch (v.k) {
      case "rec":
        return { k: "rec", t: v.t, f: Object.fromEntries(Object.entries(v.f).map(([n, x]) => [n, this.copy(x)])), res: v.res, mv: new Set(v.mv) };
      case "enum":
        return { k: "enum", t: v.t, v: v.v, p: v.p.map((x) => this.copy(x)) };
      case "str":
        if (v.sb.res !== null) v.sb.res.rc++;
        return { k: "str", sb: v.sb };
      default:
        // 视图、位置引用按位复制；Box / Vec 为 UniqueMove，复制即句柄重复（检查器拒绝的写法，
        // 参考执行照做，后续双重析构即 V1；R0 §2）
        return v;
    }
  }

  // ---- 析构（core/02 §3.2；R0 §4） -------------------------------------------

  dropValue(v: Value, site: string): void {
    if (v === null || v === undefined || typeof v !== "object") return;
    switch (v.k) {
      case "rec": {
        if (v.res !== null) {
          // 带钩子的实例：先判重复，再运行钩子（第 1 阶段）
          if (!v.res.live) throw new Violation("DOUBLE_DROP", `${v.t}（分配于 ${v.res.site}）被重复析构`, site);
          const desc = this.types.get(v.t);
          desc?.hook?.(v);
          this.release(v.res, "inst", site);
        }
        // 第 2 阶段：仍在的字段按声明逆序析构
        const order = this.types.get(v.t)?.fields ?? Object.keys(v.f);
        for (let i = order.length - 1; i >= 0; i--) {
          const name = order[i] ?? "";
          if (v.mv.has(name)) continue;
          this.dropValue(v.f[name], site);
          v.mv.add(name);
        }
        return;
      }
      case "enum":
        for (let i = v.p.length - 1; i >= 0; i--) this.dropValue(v.p[i], site);
        return;
      case "box": {
        if (!v.res.live) throw new Violation("DOUBLE_DROP", `堆块 ${v.res.type}（分配于 ${v.res.site}）被重复释放`, site);
        if (v.cell.state === "alive") this.dropValue(v.cell.value, site);
        v.cell.state = "moved";
        v.cell.dead = true;
        v.cell.gen++;
        this.release(v.res, "box", site);
        return;
      }
      case "vec": {
        // 完整性公理第 2 条：先让元素脱离容器（len 收到 0），再逐个析构，最后释放缓冲区
        const buf = v.buf;
        if (!buf.res.live) throw new Violation("DOUBLE_DROP", `Vec 缓冲区（分配于 ${buf.res.site}）被重复释放`, site);
        const elems = buf.cells.splice(0, buf.cells.length);
        for (const c of elems) {
          if (c.state === "alive") this.dropValue(c.value, site);
          c.state = "moved";
          c.dead = true;
          c.gen++;
        }
        this.release(buf.res, "buf", site);
        return;
      }
      case "str":
        this.releaseStr(v.sb, site);
        return;
      default:
        return; // 视图、位置引用、闭包：不拥有
    }
  }

  // ---- 字符串（core/01 §3；R0 §6；最坏情况：无 SSO，全部共享缓冲） -------------

  literal(text: string): StrV {
    return { k: "str", sb: { res: null, text } };
  }

  string(text: string, site: string): StrV {
    return { k: "str", sb: { res: this.newRes("strbuf", "String", site), text } };
  }

  private releaseStr(sb: StrBuf, site: string): void {
    if (sb.res === null) return;
    if (!sb.res.live) throw new Violation("DOUBLE_DROP", `字符串缓冲（分配于 ${sb.res.site}）被重复释放`, site);
    sb.res.rc--;
    if (sb.res.rc === 0) this.release(sb.res, "strbuf", site);
  }

  private liveText(sb: StrBuf, site: string): string {
    if (sb.res !== null && !sb.res.live) throw new Violation("UAF", `字符串缓冲（分配于 ${sb.res.site}）已释放`, site);
    return sb.text;
  }

  /** s.as_str()：视图持有缓冲区本身（core/03） */
  asStr(s: Value, site: string): View {
    const v = this.deref(s, site);
    if (isStr(v)) {
      this.liveText(v.sb, site);
      return { k: "view", sb: v.sb, buf: null, cells: [], lo: 0, hi: v.sb.text.length };
    }
    if (isView(v)) return v;
    throw new Error(`jrt：as_str 期望 String，得到 ${describe(v)} @${site}`);
  }

  /** 视图或 String 的文本（经视图访问时校验缓冲区存活） */
  text(s: Value, site: string): string {
    const v = this.deref(s, site);
    if (isStr(v)) return this.liveText(v.sb, site);
    if (isView(v) && v.sb !== null) return this.liveText(v.sb, site).slice(v.lo, v.hi);
    throw new Error(`jrt：text 期望字符串，得到 ${describe(v)} @${site}`);
  }

  /** s.push_str(t)（surface/03 §4，R0 G2）：self 改指新缓冲区，原缓冲区释放一份持有 */
  pushStr(target: Loc, t: Value, site: string): void {
    const cur = this.lread(target, site);
    const add = this.text(t, site);
    if (!isStr(cur)) throw new Error(`jrt：push_str 期望 String @${site}`);
    const next = this.string(this.liveText(cur.sb, site) + add, site);
    const old = cur.sb;
    cur.sb = next.sb;
    this.releaseStr(old, site);
  }

  // ---- Vec（surface/03 §2；R0 §6；最坏情况：每次 push 都重新分配） -------------

  vec(t: string, site: string): VecV {
    return { k: "vec", t, buf: { res: this.newRes("buf", `Vec<${t}>`, site), cells: [] } };
  }

  private vecOf(v: Value, site: string): VecV {
    const d = this.deref(v, site);
    if (d !== null && typeof d === "object" && "k" in d && d.k === "vec") {
      if (!d.buf.res.live) throw new Violation("UAF", `Vec 缓冲区（分配于 ${d.buf.res.site}）已释放`, site);
      return d;
    }
    throw new Error(`jrt：期望 Vec，得到 ${describe(d)} @${site}`);
  }

  push(target: Value, item: Value, site: string): void {
    const v = this.vecOf(target, site);
    const old = v.buf;
    const cells = old.cells.map((c) => new Cell(this.nextId++, c.name, c.value, c.state, true, site));
    cells.push(new Cell(this.nextId++, `${v.t}[${cells.length}]`, item, "alive", true, site));
    v.buf = { res: this.newRes("buf", `Vec<${v.t}>`, site), cells };
    for (const c of old.cells) {
      c.dead = true;
      c.gen++;
    }
    old.cells.length = 0;
    this.release(old.res, "buf", site);
  }

  pop(target: Value, site: string): Value {
    const v = this.vecOf(target, site);
    const c = v.buf.cells.pop();
    if (c === undefined) return null;
    const out = c.value;
    c.state = "moved";
    c.dead = true;
    c.gen++;
    return out;
  }

  len(target: Value, site: string): bigint {
    const d = this.deref(target, site);
    if (isStr(d) || (isView(d) && d.sb !== null)) return BigInt(this.text(d, site).length);
    if (isView(d)) return BigInt(d.cells.length);
    return BigInt(this.vecOf(d, site).buf.cells.length);
  }

  /** v.as_slice()：视图持有当前缓冲区与代际号 */
  asSlice(target: Value, site: string): View {
    const v = this.vecOf(target, site);
    return { k: "view", sb: null, buf: v.buf, cells: [...v.buf.cells], lo: 0, hi: v.buf.cells.length };
  }

  private viewCells(w: View, site: string): readonly Cell[] {
    if (w.buf === null) throw new Error(`jrt：期望切片视图 @${site}`);
    if (!w.buf.res.live) throw new Violation("STALE_REF", `切片视图的缓冲区（分配于 ${w.buf.res.site}）已重新分配或释放`, site);
    return w.cells;
  }

  /** 切片的子视图 s[i..j]（core/01 §2）：越界为故障 */
  subSlice(w: View, i: bigint, j: bigint, site: string): View {
    const n = BigInt(w.sb !== null ? this.text(w, site).length : this.viewCells(w, site).length);
    if (i < 0n || i > j || j > n) throw new Fault("INDEX_OUT_OF_BOUNDS", `区间 [${i}, ${j}) 不在 [0, ${n}]`, site);
    if (w.sb !== null) return { k: "view", sb: w.sb, buf: null, cells: [], lo: w.lo + Number(i), hi: w.lo + Number(j) };
    return { k: "view", sb: null, buf: w.buf, cells: w.cells.slice(Number(i), Number(j)), lo: w.lo + Number(i), hi: w.lo + Number(j) };
  }

  /** 下标的元素位置（core/01 §2）：越界为故障，先于访问 */
  elemLoc(target: Value, i: bigint, site: string): Loc {
    const d = this.deref(target, site);
    const cells = isView(d) ? this.viewCells(d, site) : this.vecOf(d, site).buf.cells;
    if (i < 0n || i >= BigInt(cells.length)) {
      throw new Fault("INDEX_OUT_OF_BOUNDS", `下标 ${i} 不在 [0, ${cells.length})`, site);
    }
    const c = cells[Number(i)];
    if (c === undefined) throw new Error("jrt：下标单元缺失");
    return { k: "loc", cell: c, gen: c.gen, path: [] };
  }

  // ---- 整数（core/01 §1.3；R0 §8） --------------------------------------------

  private fit(x: bigint, t: IntTy, site: string): bigint {
    const { min, max } = intRange(t);
    if (x < min || x > max) throw new Fault("INTEGER_OVERFLOW", `${x} 超出 ${t}`, site);
    return x;
  }

  add(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    return this.fit(a + b, t, site);
  }
  sub(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    return this.fit(a - b, t, site);
  }
  mul(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    return this.fit(a * b, t, site);
  }
  neg(a: bigint, t: IntTy, site: string): bigint {
    return this.fit(-a, t, site);
  }
  /** BigInt 的 / 与 % 向零取整，与规范一致；MIN / -1 由 fit 判溢出 */
  div(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    if (b === 0n) throw new Fault("DIVIDE_BY_ZERO", "除数为 0", site);
    return this.fit(a / b, t, site);
  }
  rem(a: bigint, b: bigint, t: IntTy, site: string): bigint {
    if (b === 0n) throw new Fault("DIVIDE_BY_ZERO", "除数为 0", site);
    const { min } = intRange(t);
    if (a === min && b === -1n && min < 0n) throw new Fault("INTEGER_OVERFLOW", `${t} MIN % -1`, site);
    return a % b;
  }
  private shiftCheck(n: bigint, t: IntTy, site: string): void {
    if (n < 0n || n >= bitsOf(t).bits) throw new Fault("INTEGER_OVERFLOW", `移位量 ${n} 不在 [0, ${bitsOf(t).bits})`, site);
  }
  /** 左移：移出的位丢弃，不算溢出（core/01 §1.3 第 3 条） */
  shl(a: bigint, n: bigint, t: IntTy, site: string): bigint {
    this.shiftCheck(n, t, site);
    return wrap(a << n, t);
  }
  /** 右移：有符号为算术右移（BigInt >> 即算术右移） */
  shr(a: bigint, n: bigint, t: IntTy, site: string): bigint {
    this.shiftCheck(n, t, site);
    return a >> n;
  }
  /** .as<T>()：整数间截断取低位按补码解释，永不故障（core/01 §1.3 第 7 条） */
  asInt(a: bigint, t: IntTy): bigint {
    return wrap(a, t);
  }
  /** 浮点 → 整数：向零取整后饱和，NaN 得 0 */
  floatToInt(x: number, t: IntTy): bigint {
    if (Number.isNaN(x)) return 0n;
    const { min, max } = intRange(t);
    if (x === Infinity) return max;
    if (x === -Infinity) return min;
    const z = BigInt(Math.trunc(x));
    return z < min ? min : z > max ? max : z;
  }
  /** .try_as<T>()：不在范围返回 null，由调用方装成错误值（core/01 §1.3 第 8 条） */
  tryAsInt(a: bigint, t: IntTy): bigint | null {
    const { min, max } = intRange(t);
    return a < min || a > max ? null : a;
  }
}

/** 按 t 的位宽取模并按补码解释 */
export function wrap(a: bigint, t: IntTy): bigint {
  const { bits, signed } = bitsOf(t);
  return signed ? BigInt.asIntN(Number(bits), a) : BigInt.asUintN(Number(bits), a);
}

function isStr(v: Value): v is StrV {
  return v !== null && typeof v === "object" && "k" in v && v.k === "str";
}

function isView(v: Value): v is View {
  return v !== null && typeof v === "object" && "k" in v && v.k === "view";
}

function describe(v: Value): string {
  if (v === null) return "null";
  if (typeof v !== "object") return typeof v;
  return "k" in v ? v.k : "object";
}
