// H14 (acceptance line, T-20261215-s1-1-math-mod): 32-bit C99 code generation check. The arm64 host has no
// 32-bit toolchain, so this stops after generation: `isize` / `usize` dot calls must instantiate the
// i32 / u32 impls on 32-bit targets and the i64 / u64 impls on 64-bit targets.
// Usage: node check_c99_32.ts <repo root>
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = process.argv[2];
if (root === undefined) throw new Error("repo root required");
const here = dirname(fileURLToPath(import.meta.url));
const c99 = await import(pathToFileURL(join(root, "compiler/src/backend/c99/index.ts")).href);
const cf = await import(pathToFileURL(join(root, "compiler/src/check_file.ts")).href);
const file = join(here, "alias_width.jn");

let bad = 0;
for (const [bytes, s, u, notS, notU] of [[4, "i32", "u32", "i64", "u64"], [8, "i64", "u64", "i32", "u32"]] as const) {
  const prep = cf.prepareCheckedCoreProgram(file, { targetPtrBytes: bytes });
  const g = c99.generateC99Program(
    { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: file, targetPtrBytes: bytes },
    { entryMode: { kind: "fn", fnName: "main" }, auditAlloc: true },
  );
  const dump: string = g.lowerDump;
  const want = [`${s}:IntMathExt#midpoint[`, `${s}:SignedMathExt#div_euclid[`, `${s}:SignedMathExt#next_power_of_two[`, `${u}:UnsignedMathExt#gcd[`, `${u}:UnsignedMathExt#ilog2[`, `${u}:IntMathExt#clamp[`];
// The program also pulls in mod.jni's own blueprint tests, which call i64 / u64 / u32 methods explicitly, so
  // only instances that those tests never request are banned.
  const ban = [`${notS}:SignedMathExt#next_power_of_two[`, `${notU}:IntMathExt#clamp[`];
  const missing = want.filter((w) => !dump.includes(w));
  const extra = ban.filter((w) => dump.includes(w));
  if (missing.length + extra.length > 0) bad += 1;
  console.log(`${bytes * 8}-bit: missing=${JSON.stringify(missing)} unexpected=${JSON.stringify(extra)}`);
}
process.exit(bad === 0 ? 0 : 1);
