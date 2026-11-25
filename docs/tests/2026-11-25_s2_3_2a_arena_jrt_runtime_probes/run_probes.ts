// 留出探针运行器：node run_probes.ts <compilerDir> <file.jn|dir> ...
// 对每个文件：先 jenny check --allow-vnext 取诊断码，再逐个运行零参函数 h*，打印结果种类与返回值
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
const compilerDir = resolve(process.argv[2]!);
const { parseSource, load, runOne } = await import(join(compilerDir, "src/backend/js/run.ts"));
const { loadPackage, reachableModules } = await import(join(compilerDir, "src/module/package.ts"));
const { siblingPath } = await import(join(compilerDir, "src/check_file.ts"));
import { existsSync } from "node:fs";
function show(v: any): string {
  if (v === null) return "null";
  if (v === undefined) return "void";
  if (typeof v !== "object") return String(v);
  if (v.k === "int") return String(v.v);
  if (v.k === "res") return v.ok ? `ok(${show(v.v)})` : `err(${show(v.v)})`;
  if (v.k === "enum") return `${v.t}.${v.v}`;
  if (v.k === "str") return JSON.stringify(v.s ?? v.text ?? "?");
  if (v.k === "rec") return `${v.t}{${Object.entries(v.f).map(([k, x]) => `${k}:${show(x)}`).join(",")}}`;
  return `<${v.k}>`;
}
const files: string[] = [];
for (const a of process.argv.slice(3)) {
  if (statSync(a).isDirectory() && existsSync(join(a, "case.jn"))) files.push(join(a, "case.jn"));
  else if (statSync(a).isDirectory()) for (const f of readdirSync(a).sort()) { if (f.endsWith(".jn")) files.push(join(a, f)); }
  else files.push(a);
}
for (const f of files) {
  const chk = spawnSync("node", [join(compilerDir, "src/jenny.ts"), "check", f, "--allow-vnext"], { encoding: "utf8" });
  const codes = [...new Set([...(chk.stdout + chk.stderr).matchAll(/\[([EW]\d{4})_/g)].map((m) => m[1]))].sort();
  console.log(`== ${f.split("/").slice(-2).join("/")}  check: ${codes.length === 0 ? "零诊断" : codes.join(",")}`);
  const fl = [f];
  const sib = siblingPath(f);
  if (sib !== null && existsSync(sib)) fl.push(sib);
  const pkg = loadPackage(f);
  if (pkg !== null) for (const m of reachableModules(pkg)) {
    if (!fl.includes(m.path)) fl.push(m.path);
    const ms = siblingPath(m.path);
    if (ms !== null && existsSync(ms) && !fl.includes(ms)) fl.push(ms);
  }
  const inputs: any[] = []; const parseErrors: string[] = [];
  for (const x of fl) { const p = parseSource(readFileSync(x, "utf8"), x); inputs.push(...p.inputs); parseErrors.push(...p.parseErrors); }
  if (parseErrors.length) { console.log("   parse errors", parseErrors); continue; }
  let ld;
  try { ld = load(inputs, undefined, pkg, process.env.RT_OPTS ? JSON.parse(process.env.RT_OPTS) : {}); } catch (e: any) { console.log("   load error", e.message); continue; }
  if (ld.unsupported.length) console.log("   unsupported:", ld.unsupported.map((u: any) => u.detail ?? u.name ?? JSON.stringify(u)).join("; "));
  for (const name of Object.keys(ld.fns).filter((n) => /^h/.test(n)).sort()) {
    let ret: any = "<none>";
    const out = runOne(ld, name, () => { ret = ld.fns[name](); return ret; });
    const det = out.kind === "pass" ? `= ${show(ret)}` : `${out.fault ?? ""} ${out.detail.slice(0, 160)}`;
    console.log(`   ${name}: ${out.kind} ${det}`);
  }
}
