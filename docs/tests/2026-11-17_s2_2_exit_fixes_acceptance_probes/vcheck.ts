// usage: node vcheck.ts <compilerDir> <dir>
import { readFileSync, readdirSync } from "node:fs";
const [cdir, dir] = process.argv.slice(2);
const corpus = await import(cdir + "/src/backend/js/corpus.ts");
for (const f of readdirSync(dir).filter((x) => x.endsWith(".jn")).sort()) {
  const src = readFileSync(dir + "/" + f, "utf8");
  const v = corpus.checkerVerdict({ name: f, files: [{ name: "t.jn", text: src }] });
  console.log(f.replace(/\.jn$/, ""), v.verdict, v.codes.map((c) => c.slice(0, 5)).join(","));
}
