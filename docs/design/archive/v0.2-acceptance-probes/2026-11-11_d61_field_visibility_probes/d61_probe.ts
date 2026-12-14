import { readFileSync } from "node:fs";
import { checkerVerdict } from "../src/backend/js/corpus.ts";
const f = process.argv[2]!;
const u = { id: "probe", corpus: "spec_corpus" as const, files: [{ name: f.replace(/.*\//, ""), text: readFileSync(f, "utf8") }], knownGap: false, src: f };
const v = checkerVerdict(u);
console.log(v.verdict, v.codes, JSON.stringify((globalThis as any).__d61 ?? [], null, 0));
