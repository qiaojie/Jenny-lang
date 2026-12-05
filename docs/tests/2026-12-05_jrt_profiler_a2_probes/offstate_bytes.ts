// H04 —— 关态逐字节零差异全语料对拍（claude-acceptance，2026-12-06）
// 对规范语料 + 35 号 + seed_10 全部可解析单元，分别用基线树（merge-base 导出副本）与待验树的 parseSource + generateJs
// （默认选项，以及 elideArenaChecks: true）生成 JS，逐字节比较。
// 用法：cd compiler && node ../docs/tests/2026-12-05_jrt_profiler_a2_probes/offstate_bytes.ts <基线仓库根>
import { corpus35, seed10, specCorpus } from "../../../compiler/src/backend/js/corpus.ts";
import { generateJs } from "../../../compiler/src/backend/js/gen.ts";
import { parseSource } from "../../../compiler/src/backend/js/run.ts";

const baseRoot = process.argv[2];
if (baseRoot === undefined) throw new Error("缺基线仓库根");
const bGen = (await import(`${baseRoot}/compiler/src/backend/js/gen.ts`)).generateJs as typeof generateJs;
const bParse = (await import(`${baseRoot}/compiler/src/backend/js/run.ts`)).parseSource as typeof parseSource;

let n = 0, same = 0, diff = 0, both = 0;
for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
  for (const elide of [false, true]) {
    let a: string, b: string;
    try {
      const ia = u.files.flatMap((f) => parseSource(f.text, f.name).inputs);
      a = generateJs(ia, null, elide ? { elideArenaChecks: true } : {}).code;
    } catch (e) { a = `ERR ${(e as Error).message}`; }
    try {
      const ib = u.files.flatMap((f) => bParse(f.text, f.name).inputs);
      b = bGen(ib, null, elide ? { elideArenaChecks: true } : {}).code;
    } catch (e) { b = `ERR ${(e as Error).message}`; }
    n += 1;
    if (a === b) { same += 1; if (a.startsWith("ERR")) both += 1; }
    else { diff += 1; console.log(`H04 差异 ${u.id} elide=${elide}`); }
  }
}
console.log(`H04：${n} 次生成，逐字节一致 ${same}（其中两侧同样抛错 ${both}），不一致 ${diff}`);
process.exitCode = diff > 0 ? 1 : 0;
