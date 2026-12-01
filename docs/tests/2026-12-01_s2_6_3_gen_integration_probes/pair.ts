// 用法：node pair.ts <树根> <mode> <x.jni> <x.jn>：配对装载并运行 .jni 测试区全部测试
import { readFileSync } from "node:fs";
import { basename } from "node:path";
const [root, mode, jniF, jnF] = process.argv.slice(2) as [string, string, string, string];
const { load, runOne, parseSource } = await import(`${root}/compiler/src/backend/js/run.ts`);
const { checkerVerdict } = await import(`${root}/compiler/src/backend/js/corpus.ts`);
const v = checkerVerdict({ id: jnF, corpus: "spec_corpus", files: [{ name: basename(jniF), text: readFileSync(jniF, "utf8") }, { name: basename(jnF), text: readFileSync(jnF, "utf8") }], knownGap: false });
console.log("check", v.verdict, v.codes.join(","));
const a = parseSource(readFileSync(jniF, "utf8"), basename(jniF));
const b = parseSource(readFileSync(jnF, "utf8"), basename(jnF));
const ld = load([...a.inputs, ...b.inputs], 1_000_000, null, mode === "default" ? {} : { gcAuditMode: mode });
console.log("unsupported", ld.unsupported.length);
for (const t of ld.tests) { const o = runOne(ld, t.name, t.fn); console.log(`${t.name} [${mode}] ${o.kind} ${(o.detail ?? "").slice(0, 200)}`); }
