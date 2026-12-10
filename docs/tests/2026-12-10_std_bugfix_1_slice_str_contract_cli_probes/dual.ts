// 用法：node dual.ts <compilerRoot> <file> <fn>[,<fn>...] [--bits=32] [--release] [--no-c99]
// 输出每个函数一行：fn | check=<错误数/首条码> | jrt=<kind>:<value|detail> | c99=<exit>:<stdout|stderr首行>
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [root, file, fnsArg, ...rest] = process.argv.slice(2);
const bits = rest.includes("--bits=32") ? 4 : 8;
const release = rest.includes("--release");
const noC99 = rest.includes("--no-c99");
const imp = (p: string) => import(pathToFileURL(resolve(root!, p)).href);
const { prepareCheckedCoreProgram } = await imp("src/check_file.ts");
const { load, runOne } = await imp("src/backend/js/run.ts");
const { generateC99Program, buildC99Binary, runC99Binary } = await imp("src/backend/c99/index.ts");
const abs = resolve(file!);
const prepared = prepareCheckedCoreProgram(abs, { targetPtrBytes: bits });
const diags: string[] = [];
for (const r of prepared.checks) {
  for (const seg of r.current.segs) for (const d of seg.diagnostics) diags.push(`${d.code ?? "?"}@${d.span.startLine}:${String(d.message).slice(0, 80)}`);
  for (const p of r.paired) diags.push(`${p.diag.code ?? "?"}@${p.diag.span.startLine}:${String(p.diag.message).slice(0, 80)}`);
}
const show = (v: unknown): string => {
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of ["v", "val", "value"]) if (k in o) return show(o[k]);
    return JSON.stringify(o, (_k, x) => (typeof x === "bigint" ? x.toString() : x)).slice(0, 80);
  }
  return String(v);
};
const work = mkdtempSync(join(tmpdir(), "dual_"));
for (const fn of fnsArg!.split(",")) {
  let line = `${fn} | check=${prepared.totalErrors}${diags.length ? " " + diags.join(" ; ") : ""}`;
  if (prepared.totalErrors === 0) {
    try {
      const inputs = [
        ...prepared.blueprintFiles.map((ast: any) => ({ file: ast.span.file, kind: "jni", ast })),
        ...prepared.coreFiles.map((ast: any) => ({ file: ast.span.file, kind: "jn", ast })),
      ];
      const ld = load(inputs, undefined, prepared.pkg);
      const f = ld.fns[fn];
      let rv: unknown;
      const out = runOne(ld, fn, () => { rv = f(); return rv as never; });
      line += ` | jrt=${out.kind}:${out.kind === "pass" ? show(rv) : String(out.detail).slice(0, 120)}`;
    } catch (e) { line += ` | jrt=THROW:${String((e as Error).message).slice(0, 120)}`; }
    if (!noC99) {
      try {
        const gen = generateC99Program(
          { files: prepared.coreFiles, blueprintFiles: prepared.blueprintFiles, entryBlueprintFiles: prepared.entryBlueprintFiles, entryFile: abs, targetPtrBytes: bits },
          { entryMode: { kind: "fn", fnName: fn }, auditAlloc: true, release, lineDirectives: true },
        );
        if (bits === 4) { line += ` | c99gen32=ok`; }
        else {
          const build = buildC99Binary(gen, { outputPath: join(work, `b_${fn}`), cacheDir: join(work, "cache"), release });
          const run = runC99Binary(build.binaryPath, { auditAlloc: true });
          line += ` | c99=${run.exitCode}:${run.exitCode === 0 ? run.stdout.trim() : (run.stderr.split("\n").find((l: string) => l.trim() !== "") ?? "").slice(0, 120)}${run.auditLiveAllocs ? " LEAK=" + run.auditLiveAllocs : ""}`;
        }
      } catch (e) { line += ` | c99=THROW:${String((e as Error).message).slice(0, 140)}`; }
    }
  }
  console.log(line);
}
rmSync(work, { recursive: true, force: true });
