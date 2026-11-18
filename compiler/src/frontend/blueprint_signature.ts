// ============================================================================
// frontend/blueprint_signature —— 配对的 .jni 声明与 .jn 实现的签名一致性（E0114，台账 D178；surface/02 §1）
//
// 这是“配对签名是否一致”的**唯一定义处**。配对装载点（`module/package.ts` 的 `parsePairedModule`，单文件 `check` 与包装载都经它：
// `frontendRun` 先 `loadPackage(file)`）调用本模块，不在别处各写一份。
//
// 比较的成分（用户 2026-11-18 裁定，全部都比）：函数名（配对键）；类型形参与常量形参（个数、顺序、约束）；接收者模态；
// 形参个数与顺序，以及每个形参的名字、模态、类型；返回类型；错误域 `! E`。形参名必须一致，因为 .jni 的 requires / ensures 按名字引用形参，
// 契约要织入 .jn 的入口与出口。类型按**展开别名后的身份**比较，模态必须完全相同。
//
// 配对口径与 E0104 一致：自由函数按名字、impl 方法按 `implEntityKey`（完整目标模式，impl 形参按位置归一）加名字；trait 里的方法不参与。
// 位置对应：impl 形参、方法的类型形参都按位置归一，改名不算不一致。
// 局限：别名只认这一对文件里声明的 `type`（跨模块导入的别名在这里不可见，两侧写法不同会按不一致报）。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import { printType } from "./ast_printer.ts";
import type { SourceSpan } from "./span.ts";
import type {
  ErrorSpec, FnDecl, ImplDecl, ModuleFile, Param, TopDecl, TypeAliasDecl, TypeExpr, TypeName, TypeParam,
} from "./surface_ast.ts";
import { implEntityKey } from "./surface_ast.ts";

export interface SigMismatch {
  /** 落点：.jn 实现的函数声明 */
  readonly span: SourceSpan;
  readonly message: string;
}

interface Env {
  /** 名字 → 规范化后的写法（impl 形参 / 方法类型形参 / 别名形参的位置归一或实参代入） */
  readonly bind: ReadonlyMap<string, string>;
  readonly aliases: ReadonlyMap<string, TypeAliasDecl>;
}

function serAny(x: unknown, env: Env): string {
  if (x === null || x === undefined) return "";
  if (typeof x !== "object") return String(x);
  if (Array.isArray(x)) return x.map((y) => serAny(y, env)).join(",");
  const o = x as Record<string, unknown>;
  if (o.kind === "IdentExpr" && typeof o.name === "string") return env.bind.get(o.name) ?? o.name;
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k)).sort().map((k) => `${k}:${serAny(o[k], env)}`).join(",")}}`;
}

/** 类型的规范写法：展开别名、形参按位置归一；两侧规范写法相同即“同一个类型” */
function ser(t: TypeExpr, env: Env, seen: ReadonlySet<string> = new Set()): string {
  switch (t.kind) {
    case "TypeName": {
      const single = t.path.length === 1;
      const args = t.segArgs[t.segArgs.length - 1] ?? [];
      if (single && args.length === 0) {
        const b = env.bind.get(t.path[0]!);
        if (b !== undefined) return b;
      }
      const alias = single ? env.aliases.get(t.path[0]!) : undefined;
      if (alias !== undefined && !seen.has(t.path[0]!) && alias.targets.length === 1 && alias.typeParams.length === args.length) {
        const bind = new Map<string, string>();
        alias.typeParams.forEach((tp, i) => bind.set(tp.name, ser(args[i]!, env, seen)));
        return ser(alias.targets[0]!, { bind, aliases: env.aliases }, new Set([...seen, t.path[0]!]));
      }
      return t.path.map((s, i) => {
        const a = t.segArgs[i] ?? [];
        return a.length === 0 ? s : `${s}<${a.map((x) => ser(x, env, seen)).join(",")}>`;
      }).join(".");
    }
    case "TypeNullable": return `${ser(t.inner, env, seen)}?`;
    case "TypeRef": return `${t.ctor}${t.params.length > 0 ? `(${t.params.join(",")})` : ""}${t.brand !== null ? `('${t.brand})` : ""} ${ser(t.inner, env, seen)}`;
    case "TypeBrand": return `'${t.name}`;
    case "TypeConstArg": return `#${serAny(t.expr, env)}`;
    case "TypeArray": {
      const lenId = t.lenExpr === undefined ? null : t.lenExpr.kind === "IdentExpr" ? t.lenExpr.name : null;
      const len = lenId !== null ? (env.bind.get(lenId) ?? lenId) : t.lenExpr !== undefined ? `#${serAny(t.lenExpr, env)}` : t.len;
      return `[${len}]${ser(t.elem, env, seen)}`;
    }
    case "TypeSlice": return `[]${ser(t.elem, env, seen)}`;
    case "TypeDyn": return `${t.mode !== null ? "mut " : ""}dyn ${ser(t.target, env, seen)}`;
    case "TypeTuple": return `(${t.items.map((x) => ser(x, env, seen)).join(",")})`;
    case "TypeFn": return `fn(${t.params.map((p, i) => `${t.paramModes[i] ?? ""} ${ser(p, env, seen)}`).join(",")})->${ser(t.ret.type, env, seen)}${errKey(t.ret.error, env)}`;
    case "TypeResult": return `${ser(t.ok, env, seen)}!${errKey(t.error, env)}`;
  }
}

/** 错误域的规范写法：无 / 任意（`! AnyError` 等同省略目标的 `!`）/ 单一 / 联合（无序） */
function errKey(e: ErrorSpec | null, env: Env): string {
  if (e === null) return "-";
  const one = (n: TypeName): string => ser(n, env);
  if (e.kind === "ErrorAny") return "any";
  if (e.kind === "ErrorSingle") return one(e.target) === "AnyError" ? "any" : one(e.target);
  return [...e.targets.map(one)].sort().join("|");
}

function printErr(e: ErrorSpec | null): string {
  if (e === null) return "无";
  if (e.kind === "ErrorAny") return "!";
  if (e.kind === "ErrorSingle") return `! ${printType(e.target)}`;
  return `! (${e.targets.map((t) => printType(t)).join(" | ")})`;
}

const printRet = (f: FnDecl): string => (f.ret === null ? "void" : printType(f.ret.type));
const paramMode = (p: Param): string => (p.mode === null ? "只读" : p.mode);

interface FnEntry {
  readonly fn: FnDecl;
  /** impl 实体键（自由函数为 null）；impl 形参名按位置 */
  readonly implKey: string | null;
  readonly implTps: readonly TypeParam[];
  readonly implLabel: string | null;
}

function collect(file: ModuleFile): Map<string, FnEntry> {
  const out = new Map<string, FnEntry>();
  for (const it of file.items as readonly TopDecl[]) {
    if (it.kind === "FnDecl") out.set(it.name, { fn: it, implKey: null, implTps: [], implLabel: null });
    else if (it.kind === "ImplDecl") {
      const key = implEntityKey(it as ImplDecl);
      const label = printType((it as ImplDecl).forType ?? (it as ImplDecl).target);
      for (const m of (it as ImplDecl).members) {
        if (m.kind === "FnDecl") out.set(`${key}.${m.name}`, { fn: m, implKey: key, implTps: (it as ImplDecl).typeParams, implLabel: label });
      }
    }
  }
  return out;
}

function aliasesOf(...files: readonly ModuleFile[]): Map<string, TypeAliasDecl> {
  const m = new Map<string, TypeAliasDecl>();
  for (const f of files) for (const it of f.items) if (it.kind === "TypeAliasDecl") m.set(it.name, it);
  return m;
}

/** 两侧的类型形参各自按位置归一：impl 形参 `?i`、方法类型形参 `!j` */
function envOf(e: FnEntry, aliases: ReadonlyMap<string, TypeAliasDecl>): Env {
  const bind = new Map<string, string>();
  e.implTps.forEach((tp, i) => bind.set(tp.name, `?${i}`));
  e.fn.typeParams.forEach((tp, j) => bind.set(tp.name, `!${j}`));
  return { bind, aliases };
}

function tpKey(tp: TypeParam, env: Env): string {
  if (tp.isConst === true) return `const ${tp.constType ? ser(tp.constType, env) : ""}`;
  const bounds = (tp.bounds ?? []).map((b) => ser(b, env)).sort().join("+");
  const unions = (tp.unionBounds ?? []).map((b) => ser(b, env)).sort().join("|");
  return `${bounds}${unions !== "" ? `:${unions}` : ""}`;
}

/** 一对同键函数的差异清单（空 = 一致） */
function diffs(bp: FnEntry, im: FnEntry, aliases: ReadonlyMap<string, TypeAliasDecl>): string[] {
  const out: string[] = [];
  const be = envOf(bp, aliases), ie = envOf(im, aliases);
  const bf = bp.fn, mf = im.fn;
  // 类型形参与常量形参：个数、顺序、约束
  if (bf.typeParams.length !== mf.typeParams.length) {
    out.push(`类型形参 / 常量形参个数：.jni ${bf.typeParams.length} 个，.jn ${mf.typeParams.length} 个`);
  } else {
    bf.typeParams.forEach((tp, i) => {
      const a = tpKey(tp, be), b = tpKey(mf.typeParams[i]!, ie);
      if (a !== b) out.push(`第 ${i + 1} 个类型形参 \`${tp.name}\` 的约束：.jni \`${a === "" ? "无" : a}\`，.jn \`${b === "" ? "无" : b}\``);
    });
  }
  // 接收者与形参
  const bSelf = bf.params.find((p) => p.isSelf), mSelf = mf.params.find((p) => p.isSelf);
  if ((bSelf === undefined) !== (mSelf === undefined)) {
    out.push(`接收者：.jni ${bSelf === undefined ? "没有 self" : "有 self"}，.jn ${mSelf === undefined ? "没有 self" : "有 self"}`);
  } else if (bSelf !== undefined && mSelf !== undefined && bSelf.mode !== mSelf.mode) {
    out.push(`接收者模态：.jni \`${paramMode(bSelf)} self\`，.jn \`${paramMode(mSelf)} self\``);
  }
  const bp2 = bf.params.filter((p) => !p.isSelf), mp2 = mf.params.filter((p) => !p.isSelf);
  if (bp2.length !== mp2.length) {
    out.push(`形参个数：.jni ${bp2.length} 个，.jn ${mp2.length} 个`);
  } else {
    bp2.forEach((p, i) => {
      const q = mp2[i]!;
      if (p.name !== q.name) out.push(`第 ${i + 1} 个形参的名字：.jni \`${p.name}\`，.jn \`${q.name}\`（契约按名字引用形参）`);
      if (p.mode !== q.mode) out.push(`形参 \`${p.name}\` 的模态：.jni \`${paramMode(p)}\`，.jn \`${paramMode(q)}\``);
      const pt = p.type === null ? "" : ser(p.type, be), qt = q.type === null ? "" : ser(q.type, ie);
      if (pt !== qt) out.push(`形参 \`${p.name}\` 的类型：.jni \`${p.type === null ? "无" : printType(p.type)}\`，.jn \`${q.type === null ? "无" : printType(q.type)}\``);
    });
  }
  if ((bf.variadic === null) !== (mf.variadic === null)) {
    out.push(`可变参数：.jni ${bf.variadic === null ? "没有" : "有"}，.jn ${mf.variadic === null ? "没有" : "有"}`);
  } else if (bf.variadic !== null && mf.variadic !== null && ser(bf.variadic.type, be) !== ser(mf.variadic.type, ie)) {
    out.push(`可变参数的类型：.jni \`${printType(bf.variadic.type)}\`，.jn \`${printType(mf.variadic.type)}\``);
  }
  // 返回类型与错误域（省略返回类型等同 void）
  const VOID = "void";
  const bRet = bf.ret === null ? VOID : ser(bf.ret.type, be), mRet = mf.ret === null ? VOID : ser(mf.ret.type, ie);
  if (bRet !== mRet) out.push(`返回类型：.jni \`${printRet(bf)}\`，.jn \`${printRet(mf)}\``);
  const bErr = errKey(bf.ret?.error ?? null, be), mErr = errKey(mf.ret?.error ?? null, ie);
  if (bErr !== mErr) out.push(`错误域：.jni \`${printErr(bf.ret?.error ?? null)}\`，.jn \`${printErr(mf.ret?.error ?? null)}\``);
  return out;
}

/**
 * 蓝图文件（.jni）与实现文件（.jn）里同键函数的签名差异。蓝图一侧只看 pub / pkg 声明（与 E0104 同口径），实现一侧要有函数体。
 * 诊断落在 .jn 实现的函数声明上。
 */
export function blueprintSignatureMismatches(bp: ModuleFile, im: ModuleFile): SigMismatch[] {
  const bpFns = collect(bp), imFns = collect(im);
  const aliases = aliasesOf(bp, im);
  const out: SigMismatch[] = [];
  for (const [key, b] of bpFns) {
    if (b.fn.vis !== "pub" && b.fn.vis !== "pkg") continue;
    const m = imFns.get(key);
    if (m === undefined || m.fn.body === null) continue;
    const ds = diffs(b, m, aliases);
    if (ds.length === 0) continue;
    const name = m.implLabel !== null ? `${m.implLabel}.${m.fn.name}` : m.fn.name;
    out.push({
      span: m.fn.span,
      message: `.jn 实现的 \`fn ${name}\` 与 .jni 声明的签名不一致：${ds.join("；")}（surface/02 §1）`,
    });
  }
  return out;
}

export const FIX_E0114 = "让 .jn 的函数签名与 .jni 的声明逐成分一致（函数名、类型形参与约束、接收者模态、形参名 / 模态 / 类型、返回类型、错误域）；要改签名，两边一起改。";
