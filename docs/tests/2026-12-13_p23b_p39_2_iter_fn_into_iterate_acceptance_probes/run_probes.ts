// 留出探针运行器（验收线）：
//   node run_probes.ts <compiler 根副本> <探针目录> [过滤子串]
// 每个探针为单文件 x.jn 或目录（入口 main.jn）。首部注释：
//   // expect: -            正例：check 零错误后 jrt ↔ C99（ASan+UBSan+LSan、auditAlloc）对拍 run() 返回值
//   // ret: <整数>           正例期望返回值
//   // fault: <故障名>       正例期望运行期故障（双端，C99 走 all_fns 隔离）
//   // expect: E0xxx[,..]    反例：jenny check 输出须含全部列出码
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2]!);
const probeDir = resolve(process.argv[3]!);
const filt = process.argv[4] ?? "";
const c99 = await import(pathToFileURL(join(root, "compiler/src/backend/c99/index.ts")).href);
const jsrun = await import(pathToFileURL(join(root, "compiler/src/backend/js/run.ts")).href);
const cf = await import(pathToFileURL(join(root, "compiler/src/check_file.ts")).href);
const tmp = mkdtempSync(join(tmpdir(), "jacc_run_"));
const cacheDir = join(tmp, "cache"); mkdirSync(cacheDir);
let pass = 0, fail = 0;
function unwrap(v: any): bigint {
  if (typeof v === "bigint") return v; if (typeof v === "number") return BigInt(Math.trunc(v));
  if (v && typeof v === "object" && "v" in v) return BigInt(v.v); if (typeof v === "boolean") return v ? 1n : 0n;
  throw new Error("无法取值 " + String(v));
}
function diags(p: any): string { const out: string[] = []; for (const r of p.checks) { for (const s of r.current.segs) for (const d of s.diagnostics) out.push(`${d.code} ${d.message}`); for (const q of r.paired) out.push(`${q.diag.code} ${q.diag.message}`);} return out.join("\n"); }
for (const name of readdirSync(probeDir).sort()) {
  if (filt && !name.includes(filt)) continue;
  const p = join(probeDir, name);
  const entry = statSync(p).isDirectory() ? join(p, "main.jn") : (name.endsWith(".jn") ? p : "");
  if (!entry || !existsSync(entry)) continue;
  const src = readFileSync(entry, "utf8");
  const exp = /\/\/ expect: (.*)/.exec(src)?.[1]?.trim() ?? "-";
  const bits = Number(/\/\/ bits: (\d+)/.exec(src)?.[1] ?? "64");
  try {
    if (exp !== "-") {
      const r = spawnSync("node", [join(root, "compiler/src/jenny.ts"), "check", entry], { encoding: "utf8" });
      const outp = r.stdout + r.stderr;
      const codes = exp.split(",").map((s) => s.trim());
      const miss = codes.filter((c) => !outp.includes(c));
      if (miss.length > 0 || (r.status === 0 && !codes.every((c) => c.startsWith("W")))) throw new Error(`缺码 ${miss.join(",")} 退出码 ${r.status}\n${outp.slice(0, 1500)}`);
      console.log(`[PASS] ${name} 拒绝 ${codes.join(",")}`); pass++; continue;
    }
    const ret = /\/\/ ret: (-?\d+)/.exec(src)?.[1];
    const fault = /\/\/ fault: (\S+)/.exec(src)?.[1];
    const prepared = cf.prepareCheckedCoreProgram(entry, { targetPtrBytes: 8 });
    if (prepared.totalErrors !== 0) throw new Error("check 报错：\n" + diags(prepared));
    const inputs = [
      ...prepared.blueprintFiles.map((ast: any) => ({ file: ast.span.file, kind: "jni", ast })),
      ...prepared.coreFiles.map((ast: any) => ({ file: ast.span.file, kind: "jn", ast })),
    ];
    const ld = jsrun.load(inputs, undefined, prepared.pkg);
    const f = ld.fns["run"]; if (!f) throw new Error("无 run");
    let rv: any; const o = jsrun.runOne(ld, "run", () => { rv = f(); return rv; });
    let jv = "";
    if (fault) { if (o.kind !== "fault" || !o.detail.includes(fault)) throw new Error(`jrt 期望 fault ${fault} 实得 ${o.kind} ${o.detail}`); }
    else { if (o.kind !== "pass") throw new Error(`jrt ${o.kind} ${o.detail}`); jv = String(unwrap(rv)); if (ret !== undefined && jv !== ret) throw new Error(`jrt 返回 ${jv} 期望 ${ret}`); }
    const gen = c99.generateC99Program({ files: prepared.coreFiles, blueprintFiles: prepared.blueprintFiles, entryBlueprintFiles: prepared.entryBlueprintFiles, entryFile: entry, targetPtrBytes: 8 },
      { entryMode: fault ? { kind: "all_fns" } : { kind: "fn", fnName: "run" }, auditAlloc: true });
    const b = c99.buildC99Binary(gen, { outputPath: join(tmp, "bin_" + name.replace(/\W/g, "_")), cacheDir, ...(fault ? {} : { sanitizers: ["address", "undefined"] }) });
    const r = c99.runC99Binary(b.binaryPath, { auditAlloc: true });
    if (r.auditLiveAllocs !== 0) throw new Error(`C99 活块 ${r.auditLiveAllocs} ${r.stderr}`);
    if (fault) { if (!r.stdout.includes(`run => fault(${fault})`)) throw new Error(`C99 期望 fault 实得 ${r.stdout} ${r.stderr}`); console.log(`[PASS] ${name} 双端 fault(${fault}) 零活块`); }
    else {
      if (r.exitCode !== 0) throw new Error(`C99 退出码 ${r.exitCode} ${r.stdout} ${r.stderr.slice(0, 1500)}`);
      const cv = r.stdout.trim().split("\n").pop()!.trim();
      if (cv !== jv) throw new Error(`双端分叉 jrt=${jv} c99=${cv}`);
      console.log(`[PASS] ${name} 双端 = ${jv}（ASan/UBSan/LSan，零活块）`);
    }
    pass++;
  } catch (e: any) { fail++; console.log(`[FAIL] ${name}: ${String(e?.message ?? e).slice(0, 2500)}`); }
}
console.log(`合计 通过 ${pass} 失败 ${fail}`);
process.exit(fail ? 1 : 0);
