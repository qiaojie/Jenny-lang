// ============================================================================
// sema/type_names —— 类型 / 值声明的“唯一名”（S2.1b-4 D56）
//
// 类型身份是 `TypeName.declKey`（声明所在模块 + 声明名，resolver 写，core/ast 的 `keyOf`）。检查器的各张索引表和 `${宿主}.${成员}` 之类的
// 拼接键都是字符串，不能直接装带冒号、点的身份键（也会把每条诊断的文案换成键）。所以每次检查开始时对索引范围内的全部声明算一张
// 键 → 唯一名的表：声明名在这个范围里只对应一个键的，唯一名就是声明名本身（绝大多数程序，行为与此前逐字相同）；
// 同名异源的，唯一名带上模块（`Msg~lib·a`），两个声明在每张表里是两个条目。内建名（没有 `:`）的键就是名字。
// 没有登记的键（索引范围外的模块、蓝图不可用的 `?` 键）取带模块的完整形式，不会与任何登记的名字相等。
// 表是一次检查内的状态，由 `decl_check.buildIndex` 在建索引时设置；检查器与谓词都经这里读。
// ============================================================================

import { declKeyOf, moduleKeyIn, moduleKeyOf, splitPkgModKey } from "../core/ast.ts";
import type { Expr, ModuleFile, TypeName } from "../core/ast.ts";
import { PRELUDE_BUILTIN_NAMES } from "./builtins.ts";

let activeNames: ReadonlyMap<string, string> = new Map();

/** 本次检查的“键 → 唯一名”表（`buildIndex` 在建索引时设置） */
export function setActiveNames(table: ReadonlyMap<string, string>): void {
  activeNames = table;
}
/** 统一复位入口（`state_reset.ts`）：回到刚加载时的空表 */
export function resetTypeNamesState(): void {
  activeNames = new Map();
}
/** 当前的“键 → 唯一名”表（生成捕获本次的表，运行期查询时再绑回去） */
export function getActiveNames(): ReadonlyMap<string, string> {
  return activeNames;
}

/** 键的完整形式 `名字~模块`（模块里的 `.` 换成 `·`，不与 `${宿主}.${成员}` 的拼接冲突） */
export function fullForm(key: string): string {
  const i = key.startsWith("?") ? key.lastIndexOf(".") : key.lastIndexOf(":");
  if (i < 0) return key;
  const mod = key.slice(0, i).replace(/\./g, "·");
  return `${key.slice(i + 1)}~${mod}`;
}
/** 键 → 唯一名（对已是 `名字~模块` 形式的唯一名幂等，避免未入名表私有声明被二次转码） */
export function unameOfKey(key: string): string {
  const tilde = key.indexOf("~");
  const colon = key.indexOf(":");
  if (tilde >= 0 && (colon < 0 || tilde < colon)) return key;
  if (colon < 0 && !key.startsWith("?")) return key;
  return activeNames.get(key) ?? fullForm(key);
}
/** 声明在其所在模块里的键：内建名是裸名，其余 `<模块键>:<名>` */
export function declKeyOfDecl(modKey: string, name: string): string {
  return PRELUDE_BUILTIN_NAMES.has(name) ? name : declKeyOf(modKey, name);
}
/** 类型名节点的唯一名（检查器判等、查表的唯一入口）。有 declKey 时取唯一名；无 declKey 且标了 declSegs（如内建具体宿主关联投影）取第 declSegs 段；其余取末段名 */
export function nomName(t: TypeName): string {
  if (t.declKey !== undefined) return unameOfKey(t.declKey);
  if (t.declSegs !== undefined && t.declSegs >= 1 && t.declSegs <= t.path.length) {
    return t.path[t.declSegs - 1]!;
  }
  return t.path[t.path.length - 1]!;
}
/** 点分链首段（`IoError.BrokenPipe`、`open()`）的宿主 / 值名：名字解析写过键就取唯一名，否则是内建名、局部绑定、泛型形参的名字 */
export function identName(e: Expr & { kind: "IdentExpr" }): string {
  return e.declKey !== undefined ? unameOfKey(e.declKey) : e.name;
}
/**
 * 唯一名的显示形式：同名异源的 `名字~模块` 显示成完整路径（`std.io.IoError`）或 `名字（本模块）`，其余照原样（设计 §5.1 第 6 条）。
 * 包身份不进显示（不泄漏本机绝对路径）；只有两个不同的包在同一个模块路径下声明了同名类型时，唯一名里带了包标签（`acme_json::json.Value`），
 * 显示时保留这个标签
 */
export function displayName(un: string): string {
  const i = un.indexOf("~");
  if (i < 0) return un;
  const name = un.slice(0, i);
  let rest = un.slice(i + 1);
  let label = "";
  const j = rest.indexOf("::");
  if (j >= 0) {
    const left = rest.slice(0, j).replace(/^\?/, "");
    // 没登记的键取完整形式 `名字~<pkg_id>::模块`：包身份是 `path:…` 或 `std`，不显示；其余是登记时加的包标签
    if (!(left.startsWith("path:") || left === "std")) label = left;
    rest = rest.slice(j + 2);
  }
  const mod = rest.replace(/·/g, ".");
  if (mod === "<main>") return `${name}（本模块）`;
  return `${label !== "" ? `${label}::` : ""}${mod.startsWith("?") ? mod.slice(1) : mod}.${name}`;
}

interface KeyParts {
  readonly unloaded: boolean;
  readonly pkgId: string;
  readonly modPath: string;
  readonly name: string;
}
/** 身份键拆成 (是否未装载、包身份、模块路径、声明名)；内建名（没有模块部分）返回 null */
function keyParts(key: string): KeyParts | null {
  const unloaded = key.startsWith("?");
  const i = unloaded ? key.lastIndexOf(".") : key.lastIndexOf(":");
  if (i < 0) return null;
  const { pkgId, modPath } = splitPkgModKey(key.slice(unloaded ? 1 : 0, i));
  return { unloaded, pkgId, modPath, name: key.slice(i + 1) };
}

/** 没有外部给的包标签时，从包身份里取：路径包取末段目录名，标准库取 `std` */
function derivedPkgLabel(pkgId: string): string {
  return pkgId.startsWith("path:") ? (pkgId.slice(5).split("/").filter((x) => x !== "").pop() ?? pkgId) : pkgId;
}

/** 一个文件的模块键；无 `module` 头的文件（被检文件的配对蓝图）取 `headKey` */
export function modKeyIn(f: ModuleFile, headKey: string): string {
  return moduleKeyIn(f, headKey);
}

/**
 * 对一组文件里的全部顶层声明算“键 → 唯一名”表并设为本次检查的表：声明名只对应一个键的取声明名，同名异源的取完整形式。
 * 检查器的索引（`decl_check.buildIndex`）与借用 / 所有权模型（`borrow_cfg/build`）各自对自己的文件集算一遍，文件集相同则表相同
 */
export function installNameTable(files: readonly ModuleFile[], extraKeys: Iterable<string> = [], pkgLabels: ReadonlyMap<string, string> = new Map()): void {
  const headKey = files[0] !== undefined ? moduleKeyOf(files[0]) : moduleKeyOf({ module: null });
  const keysByName = new Map<string, Set<string>>();
  for (const f of files) {
    for (const d of f.items) {
      if (d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl" || d.kind === "TraitDecl" || d.kind === "TypeAliasDecl" ||
        d.kind === "FnDecl" || d.kind === "ConstDecl" || d.kind === "StaticDecl") {
        const set = keysByName.get(d.name) ?? new Set<string>();
        set.add(declKeyOfDecl(modKeyIn(f, headKey), d.name));
        keysByName.set(d.name, set);
      }
    }
  }
  // 生成用：输入里引用到、但不在输入里声明的类型（外部模块上的类型、`?` 键）同样参与重名判定——声明名不重复的仍取声明名，标签与此前相同
  for (const k of extraKeys) {
    if (!k.includes(":") && !k.startsWith("?")) continue;
    const i = k.startsWith("?") ? k.lastIndexOf(".") : k.lastIndexOf(":");
    const name = k.slice(i + 1);
    const set = keysByName.get(name) ?? new Set<string>();
    set.add(k);
    keysByName.set(name, set);
  }
  const table = new Map<string, string>();
  for (const [name, keys] of keysByName) {
    if (keys.size === 1) {
      for (const k of keys) table.set(k, name);
      continue;
    }
    // 同名异源：唯一名是 `名字~模块`（包身份不进名字，诊断和运行期标签都不带本机路径）；
    // 两个不同的包在同一个模块路径下声明同名（同写 `module json`）才加包标签，标签在这些包之间互不相同
    const parts = [...keys].map((k) => [k, keyParts(k)] as const);
    const byMod = new Map<string, Set<string>>();
    for (const [, p] of parts) {
      if (p === null) continue;
      const mk = `${p.unloaded ? "?" : ""}${p.modPath}`;
      const set = byMod.get(mk) ?? new Set<string>();
      set.add(p.pkgId);
      byMod.set(mk, set);
    }
    const labelOf = new Map<string, string>();
    for (const [, p] of parts) {
      if (p === null || labelOf.has(p.pkgId)) continue;
      const base = pkgLabels.get(p.pkgId) ?? derivedPkgLabel(p.pkgId);
      let l = base;
      for (let n = 2; [...labelOf.values()].includes(l); n++) l = `${base}#${n}`;
      labelOf.set(p.pkgId, l);
    }
    for (const [k, p] of parts) {
      if (p === null) {
        table.set(k, fullForm(k));
        continue;
      }
      const mk = `${p.unloaded ? "?" : ""}${p.modPath}`;
      const shared = (byMod.get(mk)?.size ?? 0) > 1;
      table.set(k, `${name}~${shared && p.pkgId !== "" ? `${labelOf.get(p.pkgId)}::` : ""}${mk.replace(/\./g, "·")}`);
    }
  }
  setActiveNames(table);
}

/**
 * 模式、构造头里的变体路径（`ParseError.At`、`io.IoError.BrokenPipe`、裸变体名 `At`）拆成宿主类型的唯一名与变体名。
 * 写过身份的路径看 `declSegs`（宿主类型之后的第一段是变体）；内建枚举（`Ordering.Less`）没有身份，取倒数第二段；单段是裸变体名（宿主 null）
 */
export function variantPathOf(t: TypeName): { readonly owner: string | null; readonly member: string } {
  if (t.declKey !== undefined && t.declSegs !== undefined) {
    // 写过身份：路径全是“模块前缀 + 类型名”时就是类型本身（模块限定的结构体构造头 `lib.a.Box { … }`），不是变体路径
    return t.declSegs < t.path.length
      ? { owner: unameOfKey(t.declKey), member: t.path[t.declSegs]! }
      : { owner: null, member: t.path[t.path.length - 1]! };
  }
  if (t.path.length >= 2) return { owner: t.path[t.path.length - 2]!, member: t.path[t.path.length - 1]! };
  return { owner: null, member: t.path[0]! };
}
