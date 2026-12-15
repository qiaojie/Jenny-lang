// D487 验收留出探针执行器（claude-acceptance，2026-12-16）
// 用法：node docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/run_probes.ts <仓库根目录>
// 在待验树与 merge-base 基线树各跑一遍对照；每条打印 64 位 check / jrt / C99（ASan 外的 alloc 审计）与 32 位单态化断言。
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.argv[2];
if (ROOT === undefined) { console.error("需要仓库根目录"); process.exit(2); }
const D = dirname(fileURLToPath(import.meta.url));
const c99 = await import(pathToFileURL(join(ROOT, "compiler/src/backend/c99/index.ts")).href);
const js = await import(pathToFileURL(join(ROOT, "compiler/src/backend/js/run.ts")).href);
const cf = await import(pathToFileURL(join(ROOT, "compiler/src/check_file.ts")).href);

interface Probe {
  id: string; file: string; expect64: bigint | "reject"; reject64Code?: string;
  w32: { present: string[]; absent: string[]; vt?: string[] } | { reject: string };
}
const P: Probe[] = [
  { id: "H01 本地·std.math 同构（bool/Self?/默认方法 + dyn usize）", file: "h01_local/case.jn", expect64: 111132n,
    w32: { present: ["i32:MathExt#is_power_of_two[", "i32:MathExt#next_power_of_two[", "u32:MathExt#has_next[", "u32:MathExt#next_power_of_two[", "u32:Pw2#pw2["], absent: ["i64:MathExt#", "u64:MathExt#", "u64:Pw2#"], vt: ["jn_vt_u32_Pw2"] } },
  { id: "H02 成员导入·跨模块扩展 Trait 实例/静态", file: "h02_member_import/main.jn", expect64: 7139n,
    w32: { present: ["i32:Bits#hi[", "u32:Bits#hi[", "i32:Bits#mk[", "u32:Bits#mk["], absent: ["i64:Bits", "u64:Bits"] } },
  { id: "H03 模块限定·m.Sz/m.Us 别名静态调用 + dyn m.Vv", file: "h03_mod_qualified/main.jn", expect64: 338n,
    w32: { present: ["i32:Mk#mk[", "u32:Mk#mk[", "i32:Vv#vv[", "u32:Vv#vv["], absent: ["i64:Mk", "u64:Mk", "i64:Vv", "u64:Vv"], vt: ["jn_vt_i32_", "jn_vt_u32_"] } },
  { id: "H04 同名异源·两模块同名 Trait Tag 分落 i64/u64", file: "h04_same_name/main.jn", expect64: 100100200n,
    w32: { present: ["i32:Tag~d487h4·s1#tag[", "u32:Tag~d487h4·s2#tag[", "i64:Tag~d487h4·s1#tag["], absent: ["u64:Tag"] } },
  { id: "H05 配对 .jni/.jn·蓝图声明 impl Pw for i64/i32 经 isize 调用", file: "h05_paired/case.jn", expect64: 1032n,
    w32: { present: ["i32:Pw#is_pw[", "i32:Pw#nxt["], absent: ["i64:Pw#"] } },
  { id: "H06 泛型实例化·T=isize/usize 与 Holder<usize>", file: "h06_generic/case.jn", expect64: 13007013n,
    w32: { present: ["i32:Step#step[", "u32:Step#step["], absent: ["i64:Step#", "u64:Step#"] } },
  { id: "H07 isize 与 i64 同 Trait 双 impl（64 位应 E0317；32 位两份实例）", file: "h07_overlap/case.jn", expect64: "reject", reject64Code: "E0317",
    w32: { present: ["i32:Ov#ov[", "i64:Ov#ov["], absent: [] } },
  { id: "H08 字长负例·仅 impl for i64 时 32 位 isize 调用须拒", file: "h08_width_neg/case.jn", expect64: 65n,
    w32: { reject: "E0339" } },
  { id: "H09 len().as<usize>() + u64 混用", file: "h09_len_usize/case.jn", expect64: 4206099n,
    w32: { present: ["u32:UExt#half[", "u32:UExt#dbl[", "u64:UExt#dbl["], absent: ["u64:UExt#half["] } },
  { id: "H10 方法级泛型静态关联函数·isize.pick<U>(…) 命中 impl for i64/i32", file: "h10_generic_static/case.jn", expect64: 1121n,
    w32: { present: ["i32:Pk#pick[i32]<bool>", "i64:Pk#pick[i64]<i64>"], absent: ["i64:Pk#pick[i64]<bool>"] } },
];

function codesOf(prep: any): string[] {
  const out: string[] = [];
  for (const r of prep.checks) {
    for (const seg of r.current.segs) for (const d of seg.diagnostics) if (d.severity !== "warning") out.push(String(d.code ?? d.message));
    for (const p of r.paired) out.push(String(p.diag.code ?? p.diag.message));
    for (const fd of r.current.fenceDiags) out.push(`fence:${fd.message}`);
  }
  return out;
}
function section(dump: string, tag: string): string[] {
  const ls = dump.split("\n"); const s = ls.findIndex((l) => l.startsWith(tag)); if (s < 0) return [];
  const o: string[] = []; for (let i = s + 1; i < ls.length; i++) { if (ls[i]!.startsWith("[")) break; if (ls[i]!.trim()) o.push(ls[i]!.trim()); } return o;
}
function gen(prep: any, file: string, pb: 4 | 8) {
  return c99.generateC99Program({ files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: file, targetPtrBytes: pb },
    { entryMode: { kind: "fn", fnName: "main" }, auditAlloc: true });
}
function unwrap(v: any): bigint { if (typeof v === "bigint") return v; if (v && typeof v === "object" && typeof v.v === "bigint") return v.v; throw new Error(`非整数 ${String(v)}`); }

const tmp = mkdtempSync(join(tmpdir(), "d487_acc_")); const cache = join(tmp, "cc"); mkdirSync(cache);
let ok = 0, bad = 0;
for (const p of P) {
  const file = join(D, p.file); const res: string[] = []; let pass = true;
  try {
    const prep64 = cf.prepareCheckedCoreProgram(file, { targetPtrBytes: 8 }); const c64 = codesOf(prep64);
    if (p.expect64 === "reject") {
      const hit = c64.some((c) => c.startsWith(p.reject64Code!)); res.push(`64 check: ${c64.join(",") || "零诊断"}${hit ? " ✓拒" : " ✗应拒"}`); pass &&= hit;
    } else if (c64.length > 0) { res.push(`64 check ✗ ${c64.join(",")}`); pass = false; }
    else {
      const inputs = [...prep64.blueprintFiles.map((ast: any) => ({ file: ast.span.file, kind: "jni", ast })), ...prep64.coreFiles.map((ast: any) => ({ file: ast.span.file, kind: "jn", ast }))];
      let jv = "?";
      try { const ld = js.load(inputs, undefined, prep64.pkg); let rv: unknown; const o = js.runOne(ld, "main", () => { rv = ld.fns["main"](); return rv as never; });
        jv = o.kind === "pass" ? String(unwrap(rv)) : `${o.kind}:${o.detail}`; } catch (e) { jv = `抛出:${(e as Error).message.split("\n")[0]}`; }
      let cv = "?";
      try { const g = gen(prep64, file, 8); const b = c99.buildC99Binary(g, { outputPath: join(tmp, `b_${p.file.replace(/\W/g, "_")}`), cacheDir: cache });
        const r = c99.runC99Binary(b.binaryPath, { auditAlloc: true }); cv = r.exitCode === 0 ? `${r.stdout.trim()} live=${r.auditLiveAllocs}` : `rc=${r.exitCode} ${r.stderr.split("\n")[0]}`;
      } catch (e) { cv = `抛出:${(e as Error).message.split("\n")[0]}`; }
      const want = String(p.expect64); const good = jv === want && cv === `${want} live=0`;
      res.push(`64 jrt=${jv} c99=${cv} 期望 ${want} ${good ? "✓" : "✗"}`); pass &&= good;
    }
    const prep32 = cf.prepareCheckedCoreProgram(file, { targetPtrBytes: 4 }); const c32 = codesOf(prep32);
    if ("reject" in p.w32) { const hit = c32.some((c) => c.startsWith((p.w32 as any).reject)); res.push(`32 check: ${c32.join(",") || "零诊断"}${hit ? " ✓拒" : " ✗应拒"}`); pass &&= hit; }
    else if (c32.length > 0) { res.push(`32 check ✗ ${c32.join(",")}`); pass = false; }
    else {
      try { const g = gen(prep32, file, 4); const fns = section(g.lowerDump, "[MonoFns]"); const vts = section(g.lowerDump, "[VTables]");
        const miss = p.w32.present.filter((s) => !fns.some((l) => l.includes(s)));
        const extra = p.w32.absent.filter((s) => fns.some((l) => l.includes(s)));
        const vmiss = (p.w32.vt ?? []).filter((s) => !vts.some((l) => l.includes(s)));
        const syms = (g.cSource ?? g.c ?? "") as string;
        const good = miss.length === 0 && extra.length === 0 && vmiss.length === 0;
        res.push(`32 gen ✓零错误 缺:${miss.join("|") || "无"} 多:${extra.join("|") || "无"} 虚表缺:${vmiss.join("|") || "无"} ${good ? "✓" : "✗"}`); pass &&= good; void syms;
      } catch (e) { res.push(`32 gen ✗ 抛出:${(e as Error).message.split("\n")[0]}`); pass = false; }
    }
  } catch (e) { res.push(`异常:${(e as Error).message.split("\n")[0]}`); pass = false; }
  if (pass) ok++; else bad++;
  console.log(`${pass ? "PASS" : "FAIL"} ${p.id}\n    ${res.join("\n    ")}`);
}
rmSync(tmp, { recursive: true, force: true });
console.log(`合计：${ok} 通过 / ${bad} 失败（共 ${P.length}）`);
process.exit(bad > 0 ? 1 : 0);
