import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../src/frontend/fence_extractor.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "design", "specs");
const files: string[] = [];
const walk = (d: string): void => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith(".md")) files.push(p); } };
walk(root);
function* nodes(n: any): Generator<any> { if (n === null || typeof n !== "object") return; if (Array.isArray(n)) { for (const x of n) yield* nodes(x); return; } if (typeof n.kind === "string") yield n; for (const v of Object.values(n)) yield* nodes(v); }
let fences = 0, withStruct = 0, structs = 0, fNone = 0, fPub = 0, fPkg = 0, multiMod = 0, parseFail = 0;
const perDir: Record<string, number> = {};
for (const f of files) {
  const src = readFileSync(f, "utf8");
  for (const seg of extractSegments(src, f).segments) {
    fences++;
    const l = lex(seg.code, f); const p = parseTokens(l.tokens, f);
    if (l.diagnostics.length + p.diagnostics.length > 0) { parseFail++; continue; }
    let ns = 0, mods = 0;
    for (const n of nodes(p.file)) {
      if (n.kind === "StructDecl") { ns++; for (const m of n.members) if (m.kind === "FieldDecl") { if (m.vis === "pub") fPub++; else if (m.vis === "pkg") fPkg++; else fNone++; } }
      if (n.kind === "ModuleDecl") mods++;
    }
    if (ns > 0) { withStruct++; structs += ns; const k = relative(root, f).split("/")[0]!; perDir[k] = (perDir[k] ?? 0) + 1; }
    if (mods > 1) multiMod++;
  }
}
console.log(JSON.stringify({ files: files.length, fences, parseFail, withStruct, structs, fNone, fPub, fPkg, multiMod, perDir }));
