// ============================================================================
// p21_impact —— P-21 §2.6 两条新严格化的启用前影响测量（S2.1b-1）
//
//   (a) 类型位置的未声明名（E0347 扩展）：若现行检查器启用“类型名必须解析”，
//       各语料会多出多少诊断；
//   (b) 下标收紧到 isize：非字面量、非 isize 标注的下标表达式会多出多少诊断。
//
// 口径：声明名集 = 单元内顶层声明 + std 全局声明（跨模块导入近似按全局可解析，
// 可能低估）；类型形参按声明所在文件收集（近似）。测量是估算，不是最终判定。
//
// 运行：node tools/p21_impact.ts
// ============================================================================

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { specCorpus, corpus35, seed10 } from "../src/backend/js/corpus.ts";
import { parseSource } from "../src/backend/js/run.ts";
import {
  INTERNAL_BUILTIN_TYPES,
  NOMINAL_BUILTIN_TYPES,
  OPAQUE_BUILTIN_STRUCTS,
  BUILTIN_ERRORS,
  BUILTIN_TRAITS,
  BUILTIN_TYPE_SET_ALIASES,
} from "../src/sema/builtins.ts";
import type { ModuleFile } from "../src/frontend/surface_ast.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..");
const repo = join(compilerDir, "..");

const TYPE_KINDS = new Set([
  "TypeName", "TypeNullable", "TypeRef", "TypeBrand", "TypeArray", "TypeSlice",
  "TypeDyn", "TypeTuple", "TypeFn", "TypeResult", "TypeConstArg",
]);
const SCALARS = new Set([
  "i8", "u8", "i16", "u16", "i32", "u32", "i64", "u64", "isize", "usize",
  "f32", "f64", "bool", "char",
]);
const SPECIAL = new Set(["void", "never", "str", "String", "literal", "Self", "AnyError"]);
const BUILTIN = new Set([
  ...NOMINAL_BUILTIN_TYPES, ...INTERNAL_BUILTIN_TYPES, ...OPAQUE_BUILTIN_STRUCTS,
  ...BUILTIN_ERRORS.map((e) => e.name), ...BUILTIN_TRAITS, ...Object.keys(BUILTIN_TYPE_SET_ALIASES),
]);
const NON_ISIZE_INT = new Set(["i8", "u8", "i16", "u16", "i32", "u32", "i64", "u64", "usize"]);

type Obj = Record<string, unknown>;

function* walk(n: unknown): Generator<Obj> {
  if (n === null || typeof n !== "object") return;
  if (Array.isArray(n)) { for (const x of n) yield* walk(x); return; }
  const o = n as Obj;
  if (typeof o.kind === "string") yield o;
  for (const v of Object.values(o)) if (v !== null && typeof v === "object") yield* walk(v);
}

/** 单元顶层声明名 + 每文件类型形参名集 */
function declsOf(asts: readonly ModuleFile[]): { names: Set<string>; typeParams: Set<string> } {
  const names = new Set<string>();
  const typeParams = new Set<string>();
  for (const ast of asts) {
    for (const it of ast.items) {
      const k = it.kind as string;
      if (k === "FnDecl" || k === "StructDecl" || k === "EnumDecl" || k === "ErrorDecl" ||
          k === "TraitDecl" || k === "TypeAliasDecl" || k === "ConstDecl") {
        const nm = (it as unknown as Obj).name;
        if (typeof nm === "string") names.add(nm);
      }
      const tps = (it as unknown as Obj).typeParams;
      if (Array.isArray(tps)) for (const tp of tps) {
        const nm = (tp as Obj).name;
        if (typeof nm === "string") typeParams.add(nm);
      }
    }
  }
  return { names, typeParams };
}

interface Counts {
  typeNameMiss: number;
  indexNonIsize: number;
  indexUncertain: number;
  units: number;
  files: number;
}

function measure(asts: readonly ModuleFile[], global: ReadonlySet<string>): Counts {
  const { names, typeParams } = declsOf(asts);
  const known = new Set([...names, ...global, ...typeParams, ...SCALARS, ...SPECIAL, ...BUILTIN]);
  const anns = new Map<string, string>();
  // 绑定名 → 标注标量名（近似：函数内全深度收集，遮蔽只留首个）
  for (const ast of asts) {
    for (const it of ast.items) {
      const k = it.kind as string;
      if (k !== "FnDecl" && k !== "ClosureExpr") continue;
      for (const o of walk(it)) {
        if (o.kind === "VarStmt" || o.kind === "ConstDecl") {
          const nm = o.name; const t = o.typeAnn as Obj | null;
          if (typeof nm === "string" && !anns.has(nm)) {
            if (t !== null && t.kind === "TypeName") {
              const p = t.path as readonly string[];
              if (p.length === 1) anns.set(nm, p[0] ?? "");
            }
          }
        }
        if (o.kind === "ParamDecl") {
          const nm = o.name; const t = o.type as Obj | null;
          if (typeof nm === "string" && !anns.has(nm) && t !== null && t.kind === "TypeName") {
            const p = t.path as readonly string[];
            if (p.length === 1) anns.set(nm, p[0] ?? "");
          }
        }
      }
    }
  }
  let typeNameMiss = 0, indexNonIsize = 0, indexUncertain = 0;
  for (const ast of asts) {
    for (const o of walk(ast)) {
      if (o.kind === "TypeName") {
        const p = o.path as readonly string[];
        // 限定路径（`Enum.Variant`、`mod.Type`、`Self.X`）查首段；首段可解析即放行
        const head = p.length > 1 ? (p[0] ?? "") : (p[p.length - 1] ?? "");
        if (!known.has(head)) typeNameMiss += 1;
      } else if (o.kind === "IndexExpr" || (o.kind === "index" && o.index !== undefined)) {
        const ix = o.index as Obj;
        if (ix.kind === "LiteralExpr" && ix.litKind === "int") continue; // 字面量自适应 isize
        if (ix.kind === "IdentExpr") {
          const nm = ix.name as string;
          const ann = anns.get(nm);
          if (ann !== undefined && NON_ISIZE_INT.has(ann)) indexNonIsize += 1;
          else if (ann === undefined) indexUncertain += 1;
        } else indexUncertain += 1;
      }
    }
  }
  return { typeNameMiss, indexNonIsize, indexUncertain, units: 1, files: asts.length };
}

function stdFiles(): { name: string; text: string }[] {
  const root = join(repo, "library", "std");
  const out: { name: string; text: string }[] = [];
  const walkDir = (d: string): void => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walkDir(p);
      else if (n.endsWith(".jn") || n.endsWith(".jni")) out.push({ name: p, text: readFileSync(p, "utf8") });
    }
  };
  walkDir(root);
  return out;
}

function astsOf(files: readonly { name: string; text: string }[]): ModuleFile[] {
  const out: ModuleFile[] = [];
  for (const f of files) for (const i of parseSource(f.text, f.name).inputs) out.push(i.ast);
  return out;
}

function main(): number {
  const std = stdFiles();
  const stdAsts = astsOf(std);
  const stdGlobal = declsOf(stdAsts).names;

  const groups: { name: string; units: { id: string; files: readonly { name: string; text: string }[] }[] }[] = [
    { name: "规范语料", units: specCorpus() },
    { name: "35 号", units: corpus35() },
    { name: "seed_10", units: seed10() },
    { name: "library/std", units: std.map((f) => ({ id: f.name, files: [f] })) },
  ];

  for (const g of groups) {
    let tn = 0, ix = 0, ux = 0, unitsWithTn = 0, unitsWithIx = 0;
    for (const u of g.units) {
      const c = measure(astsOf(u.files), stdGlobal);
      tn += c.typeNameMiss; ix += c.indexNonIsize; ux += c.indexUncertain;
      if (c.typeNameMiss > 0) unitsWithTn += 1;
      if (c.indexNonIsize > 0) unitsWithIx += 1;
    }
    console.log(
      `${g.name}：${g.units.length} 单元——` +
      `(a) 类型位未声明名：${tn} 处（涉 ${unitsWithTn} 单元）；` +
      `(b) 非 isize 下标：${ix} 处（涉 ${unitsWithIx} 单元）；待定 ${ux} 处`,
    );
  }
  return 0;
}

process.exit(main());
