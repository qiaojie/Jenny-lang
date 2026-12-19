// ============================================================================
// core/ast —— Core AST 节点类型（S4 设计 §4.1）
// 结构照抄 Surface（frontend/surface_ast.ts），字段名、kind 名不变；去掉语法糖节点：
//   - `GroupExpr` 剥除：内层节点记 `grouped: true`（S5e 括号透明后只有条文规则读取：S4 设计 §2 表第 1、2、4 处）；
//   - 类型不需要去糖：解析器已把单元素分组类型 `(T)` 直接归为内层类型（只扩大 span），Surface 上没有分组类型节点；
//   - `PipeExpr` 降为 `CallExpr`，带 `pipe: { leftIndex }`；
//   - 字段简写 `{ x }` 降为 `{ x: x }`（`FieldInit.value` 恒非空）。
// 类型里内嵌的表达式（TypeConstArg.expr、TypeArray.lenExpr、ArrayHead.len）同样是 Core 表达式。
// 不含表达式或类型子节点的叶子类型从 surface_ast 重导出。由 core/lower.ts 产出，经 coreOf 取用。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import { decodeJennyStringLit } from "./string_lit.ts";
import type { Attribute, ImportCDecl, ImportDecl, ModuleDecl, RefCtorName, Visibility } from "../frontend/surface_ast.ts";
import type { ConstVal } from "./const_val.ts";

export type { Attribute, ConstVal, ImportCDecl, ImportDecl, ModuleDecl, RefCtorName, Visibility };

interface Node {
  readonly span: SourceSpan;
}

/** 表达式节点公共部分：`grouped` 表示源码里这个表达式外面写了括号（去糖剥除后保留的唯一痕迹） */
interface ExprBase extends Node {
  readonly grouped?: true;
  /**
   * 带类型的 Core（R15 S5 设计 §3.1）：只由 decl_check 写。`ty` 是该表达式求值所得的类型
   * （转换之前）；`coerce` 是进入去向时的隐式转换链（S5b1 起写）；`inst` 是调用点、构造点的实例化。
   * 这三个字段不是语法子树：反射遍历一律跳过 `NON_CHILD_KEYS`。
   * S5c 起 gen、borrow_cfg 只读这些字段（sema_notes 已删除）。
   */
  readonly ty?: Ty;
  readonly coerce?: readonly Coercion[];
  readonly inst?: Inst;
  /**
   * S5e（S5 设计 §3.3，台账 D13）：外部不透明节点的来源。本编译单元看不到它的类型（core/01 §1.4 第 5 条的外部成员例外），
   * `ty` 取期望类型，没有期望类型取 `<ext_opaque>`。所有权检查对它按候选 B 的保守规则处理，准出报告按来源单独计数。
   */
  readonly ext?: ExtSource;
}

/** 外部不透明的来源：`import c` 别名，或导入的包成员（未装载的包）。未声明的裸名是 E0347（台账 D29），不再是一种来源 */
export type ExtSource = "import_c" | "package";

/** S5 的类型表示：规范化后的 TypeExpr（S5 设计 §3.2；规范化修复在 S5b0） */
export type Ty = TypeExpr;

/** 隐式转换（S5 设计 §3.1）。每一步带目标类型 `to`；到达去向的类型 = `coerce?.at(-1)?.to ?? ty` */
export type Coercion =
  | { readonly kind: "NumWiden"; readonly to: Ty }
  | { readonly kind: "LitWiden"; readonly to: Ty }
  | { readonly kind: "NullLift"; readonly to: Ty }
  | { readonly kind: "ResultLift"; readonly to: Ty }
  | { readonly kind: "ToDyn"; readonly trait: TypeName; readonly mut: boolean; readonly eraseTy: Ty; readonly to: Ty }
  | { readonly kind: "ToHeapDyn"; readonly trait: TypeName; readonly eraseTy: Ty; readonly to: Ty }
  /**
   * `heap T` 值进入 `T` 位（core/02 §2.3，台账 D97）：兼容判定发现内层相容时给出这一步，恒为错——叶子上报 `E0216`，
   * 所有权检查器见到它就不再追加移动 / 借用诊断。只有判定为兼容的链里才有，内层不相容走 `E0345`，不产生这一步
   */
  | { readonly kind: "HeapUnbox"; readonly to: Ty }
  /**
   * `rcheck` 围栏内清单对象的取值路径（`v[i]`）进 `borrow T` 位（next/05 §5.1，S2.2-2）：值不被移出，而是在运行期取读借用 guard。
   * `to` 是 `borrow T`（围栏只产生读借用）；`root` / `fields` 是被借的清单根名与它锁住的路径（所有权检查据此在 guard 存活期内拦根对象的冲突操作）。只有兼容判定在围栏里发现“清单对象路径 → borrow T”时才有这一步
   */
  | { readonly kind: "RcheckGuard"; readonly to: Ty; readonly root: string; readonly fields: readonly string[] };

/** 调用点泛型实例化 */
export interface CallInst {
  readonly recvTy: TypeExpr | null;
  readonly implArgs: readonly TypeExpr[];
  readonly dictArgs: readonly TypeExpr[];
  readonly recvDicts: boolean;
  readonly implId?: string;
  /** Q3=A（设计卡 FC-R3-4）：具体调用解析到的权威 impl 所属模块键（与 activeNames 无关的稳定身份） */
  readonly implModKey?: string;
  /** Q3=A（设计卡 FC-R3-4）：目标 trait 稳定声明键（null = 固有 impl；非空串 = 具体/泛型 bound/dyn/抽象 Self 目标 trait 的 declKey） */
  readonly traitDeclKey?: string | null;
  /** Q3=A（设计卡 FC-R3-4）：该调用点解析到的提供者是否为 trait 默认方法体 */
  readonly viaDefault?: boolean;
}

/** 调用点经检查器（decl_check sigOf）解析出的被调单源摘要，供下游规约纯度等检查直接消费，不再平行查表 */
export type ResolvedCallee =
  | { readonly kind: "fn"; readonly fn: FnDecl }
  | { readonly kind: "fns"; readonly fns: readonly FnDecl[] }
  | { readonly kind: "trait_method"; readonly fn: FnDecl; readonly traitKey: string; readonly isDyn: boolean }
  | { readonly kind: "builtin"; readonly recvMode: "mut" | "own" | null; readonly impure?: boolean; readonly label: string }
  | { readonly kind: "ctor" }
  | { readonly kind: "indirect" };

/**
 * 调用点、构造点的实例化（S5c-3 起是唯一载体，sema_notes 已删除）：`call` 是调用点的泛型实例化，
 * `ctor` 是构造头的类型实参，`binop` 是二元运算的运算宽（运算即对内建算符的调用：`a(i8) + 200` 在 `i16` 位按 `i16` 运算）
 */
export interface Inst {
  readonly call?: CallInst;
  readonly ctor?: readonly TypeExpr[];
  readonly binop?: string;
  /** 调用点经检查器（decl_check sigOf）解析出的被调签名形参模态（逐实参位 "mut" | "own" | null），供下游共用降级层直接消费 */
  readonly callParamModes?: readonly ("mut" | "own" | null)[];
  /** 调用点经检查器（decl_check sigOf）解析出的被调声明/内建/trait/间接调用单源信息 */
  readonly callee?: ResolvedCallee;
  /**
   * 用户算符调用点（二元、一元、`[]`、`[]=`、复合赋值 `op=`）选中的 impl 提供者与 impl 形参实参（台账 D133 返工 B2）。
   * 与 `call` 分开：算符在运行期按接收者值分派，下游发射不读它；只给效果推导的泛型调用边取 `tyMapping`
   */
  readonly opCall?: CallInst;
}

/**
 * 不是语法子树的字段（R15 S5 设计 §3.1，附录 T S5-T1）：全部反射遍历、序列化、结构比较都跳过它们。
 * S4 的 `grouped`、`pipe` 不在其中（它们不是子树，遍历走进去也无害）；结构比较另跳过 SYNTAX_MARK_KEYS。
 */
export const NON_CHILD_KEYS: ReadonlySet<string> = new Set(["span", "ty", "coerce", "inst", "iterFn", "itemTy", "secondTy", "binderTy", "ext", "declKey", "declSegs", "projTrait", "pkgModKey", "pkgId", "constVal", "bpTargetUnresolved", "bpHeadUnresolved", "hiddenExplicitEqDeclKeys", "hiddenExplicitDebugDeclKeys"]);

/**
 * 语法痕迹标记（S4 的 `grouped`、`pipe`）：不改变表达式的意义（括号透明，台账 D12）。结构比较、拼键时与 NON_CHILD_KEYS
 * 一起跳过（台账 D23）；只有条文写明括号有作用的几处（`-(128)`、`iter fn` 作迭代源 / 管道流源）直接读 `grouped`，
 * 管道 `mut` 合成读 `pipe`。
 */
export const SYNTAX_MARK_KEYS: ReadonlySet<string> = new Set(["grouped", "pipe"]);

/**
 * S5b0：`Ty` 的严格结构相等（S5 设计 §3.2 第 3 条）。两侧须已经 `normalizeTy`；不看 span，
 * 也不看 `lenExpr`、`grouped`、`pipe`（规范化后长度在 `len` 上）。没有通配捷径：未知名、空实参都按字面比较，
 * 满足自反、对称、传递。能力域的宽松比较仍是 decl_check 的 `typeSame`，二者不混用。
 */
export function tyEquals(a: TypeExpr, b: TypeExpr): boolean {
  const skip = (k: string): boolean => NON_CHILD_KEYS.has(k) || k === "lenExpr" || SYNTAX_MARK_KEYS.has(k);
  const eq = (x: unknown, y: unknown): boolean => {
    if (x === y) return true;
    if (typeof x !== "object" || typeof y !== "object" || x === null || y === null) return false;
    if (Array.isArray(x) !== Array.isArray(y)) return false;
    if (Array.isArray(x)) return x.length === (y as unknown[]).length && x.every((v, i) => eq(v, (y as unknown[])[i]));
    const kx = Object.keys(x).filter((k) => !skip(k) && (x as Record<string, unknown>)[k] !== undefined).sort();
    const ky = Object.keys(y).filter((k) => !skip(k) && (y as Record<string, unknown>)[k] !== undefined).sort();
    return kx.length === ky.length && kx.every((k, i) => k === ky[i] && eq((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k]));
  };
  return eq(a, b);
}


// ---------------------------------------------------------------------------
// A.4 类型表达式
// ---------------------------------------------------------------------------

/**
 * 类型表达式的直接子类型——只做"往下走"的遍历（找名字、找类型形参、收别名）用它，不再各自写一遍按种类的 switch（台账 D41）。
 * 具名类型取全部路径段的泛型实参；`T?`、引用构造器取内层；数组、切片取元素；元组取各项；`fn` 取形参与返回；`T ! E` 只取 `T`
 * （错误类型是名字引用，不是类型子树）。`dyn`、品牌、常量实参没有子类型：`dyn` 目标的泛型实参属于 trait 引用，
 * 要看的调用方自己取（`t.target.segArgs`）。
 */
export function typeChildren(t: TypeExpr): readonly TypeExpr[] {
  switch (t.kind) {
    case "TypeName": return t.segArgs.flat();
    case "TypeNullable":
    case "TypeRef": return [t.inner];
    case "TypeArray":
    case "TypeSlice": return [t.elem];
    case "TypeTuple": return t.items;
    case "TypeFn": return [...t.params, t.ret.type];
    case "TypeResult": return [t.ok];
    case "TypeDyn":
    case "TypeConstArg": return [];
  }
}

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
  /**
   * 类型身份（S2.1b-4 D56，设计 §3.2）：路径指到的类型声明的键 `<模块键>:<声明名>`；路径在类型之后还有成员段时（模式、构造头里的
   * `io.IoError.BrokenPipe`）是宿主类型的键；未装载模块上的类型是 `?<完整导入路径>.<其余段>`。名字解析写，其余各层只读；
   * 内建类型、泛型形参、`Self` 没有键（`keyOf` 取末段名，那就是内建名或作用域里的名字）。不是语法子树，同 `ty`
   */
  readonly declKey?: string;
  /** 路径里“模块前缀 + 类型名”占的段数；之后的段是类型成员（变体、关联类型） */
  readonly declSegs?: number;
  /** 关联类型投影首段归一归属的 trait 唯一名（由调用点/Self 代换从被调方约束传入，供单源 resolveAssocChain 消歧） */
  readonly projTrait?: string;
}

/** 单文件（没有 `module` 头）单元的模块键（next/01 §2.2 的 `<main>`） */
export const MAIN_MODULE_KEY = "<main>";

/** 保留的官方标准库包标识（工具链内置 `library/std/`，由 `module/package.ts` 唯一铸造） */
export const STD_PKG_ID = "std";

export type StdMemIntrinsicKind = "swap" | "replace" | "take";

/** 识别官方 `std.mem` 专用的内部原语名（`__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take`） */
export function stdMemIntrinsicName(name: string): StdMemIntrinsicKind | null {
  if (name === "__jn_mem_swap") return "swap";
  if (name === "__jn_mem_replace") return "replace";
  if (name === "__jn_mem_take") return "take";
  return null;
}

/** 仅当所在单元属于官方标准库包（`pkgId === STD_PKG_ID`）时，允许按内部原语分派 `__jn_mem_*` */
export function stdMemIntrinsicOf(name: string, pkgId: string | undefined): StdMemIntrinsicKind | null {
  return pkgId === STD_PKG_ID ? stdMemIntrinsicName(name) : null;
}

export type StdFmtSinkKind = "write" | "writeln";

/**
 * 识别官方 `std` 包声明的 `@std_fmt_sink("write" | "writeln")` 函数（P-06 v2.2 §3.1.2 #5）：
 * 严格按声明身份（属性 + 所属包 `pkgId === STD_PKG_ID`）判定，同时支持从配对 `.jni` 蓝图读取属性，与导入别名无关。
 */
export function stdFmtSinkKindOf(
  fn: FnDecl,
  blueprint?: FnDecl | null,
  pkgId?: string,
): StdFmtSinkKind | null {
  const effPkg = pkgId ?? fn.pkgId ?? blueprint?.pkgId;
  if (effPkg !== STD_PKG_ID) return null;
  for (const src of [fn, blueprint]) {
    if (src === undefined || src === null) continue;
    const attr = src.attrs.find((a) => a.name === "std_fmt_sink");
    if (attr === undefined || attr.args.length !== 1 || attr.args[0]?.kind !== "string") continue;
    const val = decodeJennyStringLit(attr.args[0].text);
    if (val === "write" || val === "writeln") return val;
  }
  return null;
}

/** 类型身份键的唯一拼法：`<包级模块键>:<声明名>`。声明名只含字母数字下划线，不含 `:`，所以键可用 `splitDeclKey`（`lastIndexOf(":")`）无损拆开 */
export function declKeyOf(modKey: string, name: string): string {
  return `${modKey}:${name}`;
}

/** `DeclKey` 拆成包级模块键与声明名；不是已装载声明的键（内建名、`?` 未装载键）返回 null */
export function splitDeclKey(key: string): { readonly modKey: string; readonly name: string } | null {
  if (key.startsWith("?")) return null;
  const i = key.lastIndexOf(":");
  return i < 0 ? null : { modKey: key.slice(0, i), name: key.slice(i + 1) };
}

/** 包级模块键的唯一拼法（next/01 §2.2 `<pkg_id>::<mod_path>`）：无清单模式（`pkgId === ""`）不带包前缀；没有 `module` 头的取 `<main>` */
export function pkgModKeyOf(pkgId: string, modPath: string | null): string {
  const mp = modPath !== null && modPath !== "" ? modPath : MAIN_MODULE_KEY;
  return pkgId === "" ? mp : `${pkgId}::${mp}`;
}

/** 包级模块键拆成 `(pkgId, modPath)`；没有 `::` 的是无清单模式的键（包身份 `""`） */
export function splitPkgModKey(key: string): { readonly pkgId: string; readonly modPath: string } {
  const i = key.indexOf("::");
  return i < 0 ? { pkgId: "", modPath: key } : { pkgId: key.slice(0, i), modPath: key.slice(i + 2) };
}

/**
 * Q3=A 唯一固有方法跨模块/跨包提供者判定（设计卡 FC-R3-1；R03 §1.5 IT-4 + R05 §1）：
 * 判定固有 `impl`（所在模块 `inherentModKey`）中的方法（可见性 `inherentVis`）能否充当另一模块（`traitImplModKey`）
 * 中 trait `impl` 的提供者：
 * - `pub` / `pkg` 固有方法保持现行口径返回 `true`（跨包 `pkg` 另记规范缺口 `G-66` 待用户裁定）；
 * - 模块私有（`null` / `undefined`）固有方法：同模块或同非空 `pkgId` 包内返回 `true`（按 `IT-4` 判定范围是包），
 *   跨包或无清单单文件模式返回 `false`。
 */
export function inherentMethodCoversTraitImpl(
  inherentModKey: string,
  inherentVis: "pub" | "pkg" | null | undefined,
  traitImplModKey: string,
): boolean {
  if (inherentVis === "pub" || inherentVis === "pkg") return true;
  if (inherentModKey === traitImplModKey) return true;
  const iPkg = splitPkgModKey(inherentModKey).pkgId;
  const uPkg = splitPkgModKey(traitImplModKey).pkgId;
  return iPkg !== "" && iPkg === uPkg;
}

/** `ImplDecl` 的稳定 trait 声明键：固有 `impl` 为 `null`，trait `impl` 为 `target.declKey`（内建 trait 为裸名） */
export function traitDeclKeyOfImpl(d: Pick<ImplDecl, "forType" | "target">): string | null {
  if (d.forType === null) return null;
  return d.target.declKey ?? d.target.path[d.target.path.length - 1] ?? "";
}

/**
 * 一个文件的包级模块键：装载进包的文件取 `stampModuleIdentity` 写的键；没装载的取 `module` 头的点分路径，没有头取 `<main>`（next/01 §2.2）
 */
export function moduleKeyOf(file: { readonly module?: { readonly path: readonly string[] } | null; readonly pkgModKey?: string }): string {
  if (file.pkgModKey !== undefined) return file.pkgModKey;
  return file.module !== null && file.module !== undefined && file.module.path.length > 0 ? file.module.path.join(".") : MAIN_MODULE_KEY;
}

/** 同一个单元里的文件（被检文件与它的配对蓝图）的模块键：打过标的取自己的键；没打标又有 `module` 头的取头；没有头的（配对段）取单元的 `headKey` */
export function moduleKeyIn(f: { readonly module?: { readonly path: readonly string[] } | null; readonly pkgModKey?: string }, headKey: string): string {
  return f.pkgModKey !== undefined || (f.module !== null && f.module !== undefined) ? moduleKeyOf(f) : headKey;
}

/**
 * 给文件写模块身份（唯一的写入点）。同一个文件对象重复盖章时值必须相同——不同包上下文复用同一个节点会把
 * 别的包的键写进来，这是内部错误，立即抛（设计 T3a-m4、防线 FC-5）
 */
export function stampModuleIdentity(file: ModuleFile, pkgId: string, pkgModKey: string): void {
  if (file.pkgModKey !== undefined || file.pkgId !== undefined) {
    if (file.pkgId === pkgId && file.pkgModKey === pkgModKey) return;
    throw new Error(`内部错误：模块身份重复盖章且不一致——已有 (${file.pkgId ?? ""}, ${file.pkgModKey ?? ""})，又要写 (${pkgId}, ${pkgModKey})`);
  }
  const w = file as { pkgId?: string; pkgModKey?: string };
  w.pkgId = pkgId;
  w.pkgModKey = pkgModKey;
  for (const it of file.items) {
    if (it.kind === "FnDecl") {
      (it as { pkgId?: string }).pkgId = pkgId;
    }
  }
}

/**
 * 取类型身份键的唯一入口：名字解析写过键就用键；没有键的只能是内建名、泛型形参、`Self`、检查器哨兵，
 * 它们的末段名本身就是键或作用域里的名字，不会与任何用户声明的键相等（用户键必含 `:`）
 */
export function keyOf(t: TypeName): string {
  return t.declKey ?? t.path[t.path.length - 1] ?? "";
}

/**
 * 身份戳写入日志（D133 设计卡 §10.2 v2 修订）：`withStampRollback` 期间三个身份写入点（`stampDeclKey` / `stampIdentKey` / `stampFieldKey`）
 * 每写一次都先记下旧值，结束时逆序恢复——析构点事实补齐遍对导入闭包之外的模块做名字解析，不得改写包内语法树上已有的身份戳
 * （配对一致性检查 E0114 按这些戳比较）。日志外（null）写入照常、不记
 */
let stampJournal: { readonly obj: Record<string, unknown>; readonly key: string; readonly had: boolean; readonly prev: unknown }[] | null = null;

export function resetStampJournalState(): void {
  stampJournal = null;
}

function journalStamp(obj: object, key: string): void {
  if (stampJournal === null) return;
  const o = obj as Record<string, unknown>;
  stampJournal.push({ obj: o, key, had: Object.prototype.hasOwnProperty.call(o, key), prev: o[key] });
}

/** 在身份戳写入日志下运行 `fn`，结束（含抛异常）时把期间写过的身份戳原样恢复；可嵌套 */
export function withStampRollback<T>(fn: () => T): T {
  const outer = stampJournal;
  const mine: NonNullable<typeof stampJournal> = [];
  stampJournal = mine;
  try {
    return fn();
  } finally {
    stampJournal = outer;
    for (let i = mine.length - 1; i >= 0; i--) {
      const e = mine[i]!;
      if (e.had) e.obj[e.key] = e.prev;
      else delete e.obj[e.key];
    }
  }
}

/** 名字解析在 `TypeName` 上写身份（唯一的写入点；字段对其余各层只读） */
export function stampDeclKey(t: TypeName, key: string, segs: number): void {
  const w = t as { declKey?: string; declSegs?: number };
  journalStamp(w, "declKey");
  journalStamp(w, "declSegs");
  w.declKey = key;
  w.declSegs = segs;
}

/**
 * 元组分量名唯一解析函数（P-29）：只接受 `p0`、`p1`、…（严禁前导零 `p00`/`p01` 与负号），
 * 返回 0 起下标，非法名返回 null。全仓 decl_check / borrow_cfg / gen / arena_elide 共用这一处。
 */
const TUPLE_FIELD_RE = /^p(0|[1-9][0-9]*)$/;
export function parseTupleFieldIndex(name: string): number | null {
  const m = TUPLE_FIELD_RE.exec(name);
  if (m === null) return null;
  const idx = Number(m[1]);
  return Number.isSafeInteger(idx) ? idx : null;
}

/** 末段泛型实参（`Vec<T>` 的 `[T]`） */
export function lastTypeArgs(t: TypeName): readonly TypeExpr[] {
  return t.segArgs[t.segArgs.length - 1] ?? [];
}

/** 是否带任何泛型实参 */
export function hasTypeArgs(t: TypeName): boolean {
  return t.segArgs.some((a) => a.length > 0);
}

export interface TypeNullable extends Node {
  readonly kind: "TypeNullable";
  readonly inner: TypeExpr; // T?
}
/** 存储/引用构造器 RefCtor TypeExpr（命名统一提案）：`heap T` / `gc(weak) T` / `arena(mut) T` / `shared(mutex, weak) T` …
 *  `heap? T` 解析为 TypeNullable(TypeRef)；`heap T?` 解析为 TypeRef(inner = TypeNullable) */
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
  | CatchExpr
  | IfExpr
  | MatchExpr
  | ClosureExpr
  | ConstructExpr
  | NewExpr
  | ArrayLitExpr
  | TupleExpr
  | SpinExpr
  | ConstBlockExpr
  | ErrorExpr;

export interface LiteralExpr extends ExprBase {
  readonly kind: "LiteralExpr";
  readonly litKind: "int" | "float" | "string" | "char" | "bool";
  readonly value: string; // 源码原文（raw），供 Printer 往返
}
/** 双形态插值字符串表达式 `f"..."` / `` f`...` ``（P-06 v2.2 §3.1.2，仅限 PrimaryExpr） */
export interface InterpStringExpr extends ExprBase {
  readonly kind: "InterpStringExpr";
  /** 已完成换行归一化、缩进剥离与反转义的静态文本段序列，长度恒为 `slots.length + 1` */
  readonly parts: readonly string[];
  /** 按左到右顺序排列的插值槽子表达式序列 */
  readonly slots: readonly Expr[];
}
export interface IdentExpr extends ExprBase {
  readonly kind: "IdentExpr";
  readonly name: string;
  /**
   * 名字指向模块级声明时的身份键（S2.1b-4 D56，同 `TypeName.declKey`）：类型头的点分链（`IoError.BrokenPipe`、`Box.make()`）、
   * 函数 / 常量 / 静态变量的引用（`open()`）。局部绑定、泛型形参、内建名没有键。名字解析写，其余各层只读
   */
  readonly declKey?: string;
}

/** 名字解析在 `IdentExpr` 上写身份（唯一的写入点） */
export function stampIdentKey(e: IdentExpr, key: string): void {
  journalStamp(e, "declKey");
  (e as { declKey?: string }).declKey = key;
}
/**
 * 表达式位置的 `a::b::C` 路径（如枚举变体引用 `LexError::Eof`）。
 * 保守扩展：附录 A PrimaryExpr 只有单个 Ident，无路径表达式产生式
 * （规范缺口，见 C1.3 报告）；形态复用 TypePath 的 `::` 链。
 */
export interface SelfExpr extends ExprBase {
  readonly kind: "SelfExpr";
}
export interface ResultExpr extends ExprBase {
  readonly kind: "ResultExpr";
}
export interface NullExpr extends ExprBase {
  readonly kind: "NullExpr";
}
export interface OldExpr extends ExprBase {
  readonly kind: "OldExpr"; // old(expr)（契约语境）
  readonly inner: Expr;
}
export interface UnaryExpr extends ExprBase {
  readonly kind: "UnaryExpr";
  /** `*`：显式顶层解引用（P-28，core/02 §2.3、§3.5）；`*e` 的类型是 `heap T` / `borrow T` 的内层 `T` */
  readonly op: "!" | "-" | "~" | "*";
  readonly operand: Expr;
}
/** `own expr`：表达式位置易主（core/02 §2.2）。调用点 `f(own x)` 不走本节点，见 CallArg.mode。 */
export interface OwnExpr extends ExprBase {
  readonly kind: "OwnExpr";
  readonly inner: Expr;
}
/** 全部二元中缀（算术/位/移位/区间/比较/逻辑/?? 合并）；op 原文 */
export interface BinaryExpr extends ExprBase {
  readonly kind: "BinaryExpr";
  readonly op: string;
  readonly left: Expr;
  readonly right: Expr;
}
/** x is Pattern（§5.4，无结合） */
export interface IsTestExpr extends ExprBase {
  readonly kind: "IsTestExpr";
  readonly target: Expr;
  readonly pattern: Pattern;
}
/** `??` 右操作数的提前中断形式：return [e] / break [:l] / continue [:l] */
export interface DivergeExpr extends ExprBase {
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
export interface CallExpr extends ExprBase {
  readonly kind: "CallExpr";
  readonly callee: Expr;
  readonly args: readonly CallArg[];
  /** 显式泛型实参 `f<A, 3>(x)`（R3-B2；缺省 = 推导） */
  readonly typeArgs?: readonly TypeExpr[];
  /** 由管道 `x |> f(…)` 去糖而来：`leftIndex` 是左端值落在 `args` 中的下标 */
  readonly pipe?: { readonly leftIndex: number };
}
export interface IndexExpr extends ExprBase {
  readonly kind: "IndexExpr";
  readonly target: Expr;
  readonly index: Expr;
}
export interface FieldExpr extends ExprBase {
  readonly kind: "FieldExpr";
  readonly target: Expr;
  readonly name: string;
  /** 模块限定路径恰好指到的函数 / 常量 / 静态变量的身份键（`a.mk` 的 `lib.a:mk`，S2.1b-4 D56）；名字解析写，其余各层只读 */
  readonly declKey?: string;
}

/** 名字解析在 `FieldExpr` 上写值成员的身份（唯一的写入点） */
export function stampFieldKey(e: FieldExpr, key: string): void {
  journalStamp(e, "declKey");
  (e as { declKey?: string }).declKey = key;
}
export interface OptChainExpr extends ExprBase {
  readonly kind: "OptChainExpr"; // p?.field
  readonly target: Expr;
  readonly name: string;
}
export interface PropagateExpr extends ExprBase {
  readonly kind: "PropagateExpr"; // expr?
  readonly inner: Expr;
}
export interface AwaitExpr extends ExprBase {
  readonly kind: "AwaitExpr"; // expr.await（deferred）
  readonly inner: Expr;
}
/** x.as<T>()（checked=false，强制）/ x.try_as<T>()（checked=true，可失败）：显式标量转换（C1.4 回填，MVP） */
export interface CastExpr extends ExprBase {
  readonly kind: "CastExpr";
  readonly target: Expr;
  readonly toType: TypeExpr;
  readonly checked: boolean; // true = try_as，false = as
}
/** sizeof<T>() / alignof<T>() / typeid<T>()：类型查询算符（2026-10-31 S1.4c-2 / P-15） */
export interface TypeQueryExpr extends ExprBase {
  readonly kind: "TypeQueryExpr";
  readonly op: "sizeof" | "alignof" | "typeid";
  readonly targetType: TypeExpr;
}
export interface CatchExpr extends ExprBase {
  readonly kind: "CatchExpr"; // expr catch [err] (Block | Expr)
  readonly inner: Expr;
  readonly binder: string | null;
  readonly body: Expr | Block;
  /** S2.1b-4 第 2 步（台账 D44）：`catch` 绑定名的类型（被检式错误位的类型表达式，否则 `AnyError`），decl_check 写，借用检查只读 */
  readonly binderTy?: Ty;
}
export interface IfExpr extends ExprBase {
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
export interface MatchExpr extends ExprBase {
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
export interface ClosureExpr extends ExprBase {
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
  readonly value: Expr; // `{ field }` 简写已降为 `{ field: field }`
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
export interface ConstructExpr extends ExprBase {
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
export interface NewExpr extends ExprBase {
  readonly kind: "NewExpr";
  readonly options: readonly NewOption[];
  readonly head: NewHead;
  readonly operand: Expr;
}
export interface ArrayLitExpr extends ExprBase {
  readonly kind: "ArrayLitExpr";
  readonly items: readonly Expr[];
}
export interface TupleExpr extends ExprBase {
  readonly kind: "TupleExpr"; // (a, b, ...)
  readonly items: readonly Expr[];
}
/** @spin if c {..} [else (@spin if .. | {..})] / @spin for $x in iter {..}（deferred） */
export interface SpinExpr extends ExprBase {
  readonly kind: "SpinExpr";
  readonly form: "if" | "for";
  readonly cond: Expr | null;
  readonly forVar?: string;
  readonly forIter?: Expr;
  readonly then: Block;
  readonly elseBranch: Block | SpinExpr | null;
}
/** const { ... } 内联编译期求值块（现行，S3-Spin-3；R19 §3） */
export interface ConstBlockExpr extends ExprBase {
  readonly kind: "ConstBlockExpr";
  readonly body: Block;
  /** 编译期统一 ConstEval 求值折叠后的具体可提升常量值（不含 abstract；由 decl_check 写入） */
  readonly constVal?: ConstVal;
}
/** 解析失败的占位节点（错误恢复后继续收集诊断，不首错即死） */
export interface ErrorExpr extends ExprBase {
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
  readonly ty?: TypeExpr;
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
  // 前缀 `*` 的顶层解引用（P-28）：按出现次序夹在 field / index / PlaceCall 之间，见 surface_ast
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
  /** 只有 `opCall`：用户 `[]=` / 复合赋值 `op=` 的算符实例化（台账 D133 返工 B2，不是语法子树） */
  readonly inst?: Inst;
}
export interface GuardStmt extends Node {
  readonly kind: "GuardStmt";
  readonly cond: Expr; // 含 `x is Pattern` 形式（IsTestExpr）
  readonly elseBlock: Block;
}
/**
 * `ForStmt.iterFn` 元信息（纯可序列化数据，不含原始 AST 对象引用）：
 * - 显式调用内建或用户 `iter fn`（`for x in c.iterate()` / `for own x in own c.into_iterate()`）时 `implicit` 省略（非 true）；
 * - 隐式协议脱糖（用户 `for x in ring` / 消费 `for own x in own c`）时 `implicit: true`；
 * - 内建借用隐式循环（`for x in v` / `a` / `s` / `0..n`）保持 `iterFn === undefined` 不变，以零干扰既有下游路径。
 */
export interface ForIterMeta {
  readonly binary: boolean;
  readonly kind?: "builtin" | "user_free" | "user_method";
  readonly consuming?: boolean;
  readonly implicit?: boolean;
  readonly declKey?: string;
  readonly ownerKey?: string;
  readonly methodName?: string;
  readonly implId?: string;
  readonly modKey?: string;
  /** 泛型用户 `iter fn` / 泛型 `impl<T>` 实例化参数（经 `type_subst` 同步代换） */
  readonly callInst?: CallInst;
}

export interface ForStmt extends Node {
  readonly kind: "ForStmt";
  readonly label: string | null; // :outer
  readonly itemMode: "own" | null;
  /** 单/双绑定时的首变量名；元组模式遍历（itemPattern !== null）时为 null，由 TS strict 强制全部消费点覆盖 */
  readonly item: string | null;
  /** 元组模式遍历 `for [own] (a, b) in [own] iter`（P-29）；常规绑定时为 null */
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
  /** S5c-3 / P-23b v1.2 / P39-2：检查器判定迭代源走 `iter fn` 协议时写入（`binary`：二元负载） */
  readonly iterFn?: ForIterMeta;
  /**
   * S2.1b-4 第 2 步（台账 D44）：循环绑定的类型——decl_check 写，借用检查只读不推。`itemTy` 是单绑定的元素类型或双绑定的下标类型，
   * `secondTy` 是双绑定的第二个绑定；有标注取标注；定不下来（含 OPAQUE）的不写。
   */
  readonly itemTy?: Ty;
  readonly secondTy?: Ty;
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
  readonly kind: "YieldStmt"; // 仅 iter fn 体内合法（R01 §6.2 / P-23b v1.2）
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
  /** 参数包字段 `pub ...p: T`（P-29，仅限 @builtin 声明） */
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
  /** 编译期统一 ConstEval 求值折叠后的具体可提升常量值（不含 abstract；由 decl_check 写入） */
  readonly constVal?: ConstVal;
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
  /** 类型参数包 `<...T>`（P-29，第一步仅限 @builtin 声明） */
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
  /** 由 stampModuleIdentity 写入的所属包标识（供 @std_fmt_sink 单源判定，在 NON_CHILD_KEYS 内） */
  readonly pkgId?: string;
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
  /** 配对 .jni 的 impl 目标类型（forType ?? target）在纯 .jni 名字解析阶段已未声明（报 E0347 + E0516，在 NON_CHILD_KEYS 内） */
  readonly bpTargetUnresolved?: true;
  /** 配对 .jni 的 impl 头（target 或 forType）在纯 .jni 名字解析阶段含未声明类型（跳过重叠与重复提供者叠报 E0317，在 NON_CHILD_KEYS 内） */
  readonly bpHeadUnresolved?: true;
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
  /** 模块所属包的身份（`PkgId`，`module/package.ts` 唯一铸造；无清单单文件模式是 `""`）。由 `stampModuleIdentity` 写，未装载进包的文件没有 */
  readonly pkgId?: string;
  /** 包级模块键（`PkgModKey`，next/01 §2.2 的 `<pkg_id>::<mod_path>`；无清单模式不带包前缀）。由 `stampModuleIdentity` 写 */
  readonly pkgModKey?: string;
  /**
   * 仅写在 `CanonicalModule.externalView` 上（`NON_CHILD_KEYS`）：记录被对外视图剥离且获 Q8 豁免（目标含 `.jn` 私有类型）的
   * `.jn` 显式 `impl Eq` / `@operator("==")` 对应的对外名义类型头 `declKey`，供下游保留 `R03 IT-8` 禁自动合成语义而不泄露私有节点。
   */
  readonly hiddenExplicitEqDeclKeys?: readonly string[];
  /** 同上（`R03 §1.2`）：记录被剥离且获 Q8 豁免的 `.jn` `impl Debug` 对应的对外名义类型头 `declKey` */
  readonly hiddenExplicitDebugDeclKeys?: readonly string[];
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

/**
 * S5b2：控制流壳的唯一拆解（S5 设计 §4.1“派生判定……用一个通用的遍历工具实现，不再各自手写对壳的递归”）。
 * `if`、`match`、`catch`、`??` 的值都是各臂值的合流；派生判定（发散、字面量值、含 iter 调用、可证操作数、
 * 循环 break、定型）都经这里拿臂，不再各自按节点种类分派。
 * - `block`：臂是块，值取块尾；无尾值时块发散则不贡献值，否则按 `void` 计入合流；
 * - `expr`：臂是表达式（`else if` 链、`match` 的表达式臂、`catch` 的表达式体、`??` 右侧）；
 * - `unwrap`：成功侧，值取 `expr` 剥掉 `! E` / `?` 之后的部分（`catch` 的被检式、`??` 左侧）；
 * - `missing`：无 `else` 的 `if`，假侧按 `void` 计入。
 * 臂的作用域（`scope`）：`cond` 是 then 臂的条件窄化，`pattern` 是 match 臂的模式绑定，`catch` 是错误绑定名。
 */
export type ShellScope =
  | { readonly kind: "outer" }
  | { readonly kind: "cond"; readonly cond: Expr }
  | { readonly kind: "pattern"; readonly pattern: Pattern; readonly scrutinee: Expr; readonly guard: Expr | null }
  | { readonly kind: "catch"; readonly binder: string | null; readonly inner: Expr; readonly node: CatchExpr };
export type ShellArm =
  | { readonly kind: "block"; readonly block: Block; readonly scope: ShellScope }
  | { readonly kind: "expr"; readonly expr: Expr; readonly scope: ShellScope }
  | { readonly kind: "unwrap"; readonly expr: Expr }
  | { readonly kind: "missing"; readonly span: SourceSpan };
export interface Shell {
  readonly form: "if" | "match" | "catch" | "coalesce";
  /** match 的被匹配值（臂的模式绑定要它的类型）；其余为 null */
  readonly scrutinee: Expr | null;
  readonly arms: readonly ShellArm[];
}
export function shellOf(e: Expr): Shell | null {
  switch (e.kind) {
    case "IfExpr": {
      const el = e.elseBranch;
      const out: ShellArm[] = [{ kind: "block", block: e.then, scope: { kind: "cond", cond: e.cond } }];
      if (el === null || el === undefined) out.push({ kind: "missing", span: e.span });
      else if (el.kind === "Block") out.push({ kind: "block", block: el, scope: { kind: "outer" } });
      else out.push({ kind: "expr", expr: el, scope: { kind: "outer" } });
      return { form: "if", scrutinee: null, arms: out };
    }
    case "MatchExpr":
      return {
        form: "match",
        scrutinee: e.scrutinee,
        arms: e.arms.map((a): ShellArm => {
          const scope: ShellScope = { kind: "pattern", pattern: a.pattern, scrutinee: e.scrutinee, guard: a.guard };
          return a.body.kind === "Block" ? { kind: "block", block: a.body, scope } : { kind: "expr", expr: a.body, scope };
        }),
      };
    case "CatchExpr": {
      const scope: ShellScope = { kind: "catch", binder: e.binder, inner: e.inner, node: e };
      return {
        form: "catch",
        scrutinee: null,
        arms: [{ kind: "unwrap", expr: e.inner }, e.body.kind === "Block" ? { kind: "block", block: e.body, scope } : { kind: "expr", expr: e.body, scope }],
      };
    }
    case "BinaryExpr":
      if (e.op !== "??") return null;
      return { form: "coalesce", scrutinee: null, arms: [{ kind: "unwrap", expr: e.left }, { kind: "expr", expr: e.right, scope: { kind: "outer" } }] };
    default:
      return null;
  }
}
/** 臂的值表达式：块取块尾（可能为 null），表达式臂与成功侧取表达式本身，`missing` 为 null */
export function armValue(a: ShellArm): Expr | null {
  return a.kind === "block" ? a.block.tail : a.kind === "missing" ? null : a.expr;
}

/**
 * 唯一真值源（设计卡 FC-R2-6）：穷尽检查 `ErrorSpec` 子树是否包含指定 `TypeName` 集合中的任一节点。
 */
export function errorSpecHasTypeName(
  e: ErrorSpec | null | undefined,
  targets: ReadonlySet<TypeName> | undefined,
): boolean {
  if (e === null || e === undefined || targets === undefined || targets.size === 0) return false;
  switch (e.kind) {
    case "ErrorAny":
      return false;
    case "ErrorSingle":
      return typeExprHasTypeName(e.target, targets);
    case "ErrorUnion":
      return e.targets.some((t) => typeExprHasTypeName(t, targets));
  }
}

/**
 * 唯一真值源（设计卡 FC-R2-6）：穷尽检查全部 10 种 `TypeExpr` 子树（含 `TypeFn.ret.error` 与 `TypeResult.error`）
 * 是否包含指定 `TypeName` 集合中的任一节点；`canonical_merge` / `blueprint_signature` / `syntax_checker` 统一复用。
 */
export function typeExprHasTypeName(
  t: TypeExpr | null | undefined,
  targets: ReadonlySet<TypeName> | undefined,
): boolean {
  if (t === null || t === undefined || targets === undefined || targets.size === 0) return false;
  switch (t.kind) {
    case "TypeName":
      if (targets.has(t)) return true;
      for (const sa of t.segArgs) {
        for (const a of sa) if (typeExprHasTypeName(a, targets)) return true;
      }
      return false;
    case "TypeNullable":
    case "TypeRef":
      return typeExprHasTypeName(t.inner, targets);
    case "TypeArray":
    case "TypeSlice":
      return typeExprHasTypeName(t.elem, targets);
    case "TypeDyn":
      return typeExprHasTypeName(t.target, targets);
    case "TypeTuple":
      return t.items.some((x) => typeExprHasTypeName(x, targets));
    case "TypeFn":
      return (
        t.params.some((p) => typeExprHasTypeName(p, targets)) ||
        typeExprHasTypeName(t.ret.type, targets) ||
        errorSpecHasTypeName(t.ret.error, targets)
      );
    case "TypeResult":
      return typeExprHasTypeName(t.ok, targets) || errorSpecHasTypeName(t.error, targets);
    case "TypeConstArg":
      return false;
  }
}

/** 纯 `.jni` 自足隔离检查用深拷贝剥除的定型/注解/身份戳字段（保留 `span` / `pkgId` / `pkgModKey`，设计卡 FC-R2-4） */
const CLONE_STRIP_KEYS: ReadonlySet<string> = new Set([
  "ty",
  "coerce",
  "inst",
  "iterFn",
  "itemTy",
  "secondTy",
  "binderTy",
  "ext",
  "constVal",
  "declKey",
  "declSegs",
  "projTrait",
]);

/**
 * 构造 `ModuleFile` 的纯结构隔离副本（设计卡 FC-R2-4）：
 * 剥除全部定型、注解与类型身份戳，保留 `span` 与模块身份（`pkgId`/`pkgModKey`），
 * 绝不写回原 `GlobalDeclTable` 的 `bpFile`，绝不与 `CanonicalModule.core` 共享任何 AST 节点对象。
 */
export function cloneCoreFileForCheck(file: ModuleFile): ModuleFile {
  const seen = new Map<object, unknown>();
  const cloneVal = (v: unknown): unknown => {
    if (v === null || typeof v !== "object") return v;
    const cached = seen.get(v);
    if (cached !== undefined) return cached;
    if (Array.isArray(v)) {
      const arr: unknown[] = [];
      seen.set(v, arr);
      for (const item of v) arr.push(cloneVal(item));
      return arr;
    }
    const rec = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    seen.set(v, out);
    for (const [k, val] of Object.entries(rec)) {
      if (CLONE_STRIP_KEYS.has(k)) continue;
      if (k === "span") {
        out[k] = val;
        continue;
      }
      out[k] = cloneVal(val);
    }
    return out;
  };
  return cloneVal(file) as ModuleFile;
}
