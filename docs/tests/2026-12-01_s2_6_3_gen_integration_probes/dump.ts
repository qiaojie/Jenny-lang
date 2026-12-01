import { readFileSync } from "node:fs";
const root = process.argv[2]!;
const { parseSource } = await import(`${root}/compiler/src/backend/js/corpus.ts`).catch(() => ({} as any));
const run = await import(`${root}/compiler/src/backend/js/run.ts`);
const gen = await import(`${root}/compiler/src/backend/js/gen.ts`);
const f = process.argv[3]!;
const ps = (run as any).parseSource ?? parseSource;
const { inputs } = ps(readFileSync(f, "utf8"), f);
console.log(gen.generateJs(inputs, null).code);
