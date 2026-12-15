// D491 验收留出探针执行器（claude-acceptance，2026-12-16）
// 用法：node <本目录>/run_probes.ts <仓库根目录> [编号前缀]
// 64 位：check 零诊断 → jrt 与 C99 实跑（C99 带活块审计）；32 位：check 零诊断 → C99 代码生成零错误。
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.argv[2];
if (ROOT === undefined) { console.error("需要仓库根目录"); process.exit(2); }
const only = process.argv[3];
const D = dirname(fileURLToPath(import.meta.url));
const c99 = await import(pathToFileURL(join(ROOT, "compiler/src/backend/c99/index.ts")).href);
const js = await import(pathToFileURL(join(ROOT, "compiler/src/backend/js/run.ts")).href);
const cf = await import(pathToFileURL(join(ROOT, "compiler/src/check_file.ts")).href);

const P: { id: string; file: string; want: bigint | string }[] = [
  { id: "H01 本地", file: "h01_local/case.jn", want: 13365n },
  { id: "H02 成员导入与别名", file: "h02_member_import/src/main.jn", want: 33054n },
  { id: "H03 模块限定", file: "h03_mod_qualified/src/main.jn", want: 33047n },
  { id: "H04 同名异源", file: "h04_same_name/src/main.jn", want: 3610980n },
  { id: "H05 配对蓝图契约", file: "h05_paired/case.jn", want: 25n },
  { id: "H06 泛型", file: "h06_generic/case.jn", want: 1421n },
  { id: "H07 单次求值与顺序", file: "h07_single_eval/case.jn", want: 123456788211n },
  { id: "H08 静态调用反向守护", file: "h08_static_guard/case.jn", want: 4327n },
  { id: "H09 蓝图契约·变体/关联常量与结构体同名", file: "h09_contract_collide/case.jn", want: 15n },
  { id: "H10 蓝图契约·违约须触发", file: "h10_contract_fail/case.jn", want: "CONTRACT_VIOLATION" },
  { id: "H11 蓝图契约·模块限定与静态调用", file: "h11_contract_mod/src/main.jn", want: 6n },
  { id: "H12 表达式上下文（match/while/闭包/own self/gc）", file: "h12_contexts/case.jn", want: 11322n },
  { id: "H13 依赖模块蓝图契约（char 值接收者 + 变体/关联常量同名结构体）", file: "h13_dep_contract/src/main.jn", want: 15n },
];

function codesOf(prep: any): string[] {
  const out: string[] = [];
  for (const r of prep.checks) {
    for (const seg of r.current.segs) for (const d of seg.diagnostics) if (d.severity !== "warning") out.push(`${d.code ?? ""}@${d.span.startLine}:${d.message}`);
    for (const p of r.paired) out.push(`${p.diag.code ?? ""}:${p.diag.message}`);
    for (const fd of r.current.fenceDiags) out.push(`fence:${fd.message}`);
  }
  return out;
}
const gen = (prep: any, file: string, pb: 4 | 8) =>
  c99.generateC99Program({ files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: file, targetPtrBytes: pb },
    { entryMode: { kind: "fn", fnName: "main" }, auditAlloc: true });
const unwrap = (v: any): string => String(typeof v === "object" && v !== null && "v" in v ? v.v : v);
const line1 = (e: unknown): string => (e as Error).message.split("\n")[0]!;

const tmp = mkdtempSync(join(tmpdir(), "d491_acc_")); const cache = join(tmp, "cc"); mkdirSync(cache);
let ok = 0, bad = 0;
for (const p of P) {
  if (only !== undefined && !p.id.startsWith(only)) continue;
  const file = join(D, p.file); const res: string[] = []; let pass = true;
  const want = String(p.want);
  const prep = cf.prepareCheckedCoreProgram(file, { targetPtrBytes: 8 }); const c = codesOf(prep);
  if (c.length > 0 || prep.totalErrors > 0) { res.push(`64 check ✗ ${c.join(" | ")}`); pass = false; }
  else {
    let jv: string, cv: string;
    try {
      const inputs = [...prep.blueprintFiles.map((ast: any) => ({ file: ast.span.file, kind: "jni", ast })), ...prep.coreFiles.map((ast: any) => ({ file: ast.span.file, kind: "jn", ast }))];
      const ld = js.load(inputs, undefined, prep.pkg); let rv: unknown;
      const o = js.runOne(ld, "main", () => { rv = ld.fns["main"](); return rv as never; });
      jv = o.kind === "pass" ? unwrap(rv) : `${o.kind}:${o.detail}`;
    } catch (e) { jv = `抛出:${line1(e)}`; }
    try {
      const b = c99.buildC99Binary(gen(prep, file, 8), { outputPath: join(tmp, `b_${p.id.slice(0, 3)}`), cacheDir: cache });
      const r = c99.runC99Binary(b.binaryPath, { auditAlloc: true });
      cv = r.exitCode === 0 ? `${r.stdout.trim()} live=${r.auditLiveAllocs}` : `rc=${r.exitCode} ${r.stderr.split("\n")[0]}`;
    } catch (e) { cv = `抛出:${line1(e)}`; }
    const good = typeof p.want === "string"
      ? jv.startsWith("fault:") && jv.includes(want) && cv.startsWith("rc=") && cv.includes(want)
      : jv === want && cv === `${want} live=0`; pass &&= good;
    res.push(`64 jrt=${jv} c99=${cv} 期望=${want} ${good ? "✓" : "✗"}`);
    const p32 = cf.prepareCheckedCoreProgram(file, { targetPtrBytes: 4 }); const c32 = codesOf(p32);
    if (c32.length > 0) { res.push(`32 check ✗ ${c32.join(" | ")}`); pass = false; }
    else try { const g = gen(p32, file, 4); if (!(g.cSource.length > 0)) throw new Error("空源码"); res.push("32 生成 ✓"); } catch (e) { res.push(`32 生成 ✗ ${line1(e)}`); pass = false; }
  }
  if (pass) ok++; else bad++;
  console.log(`${pass ? "PASS" : "FAIL"} ${p.id}\n    ${res.join("\n    ")}`);
}
rmSync(tmp, { recursive: true, force: true });
console.log(`合计：${ok} 通过 / ${bad} 失败`);
process.exit(bad > 0 ? 1 : 0);
