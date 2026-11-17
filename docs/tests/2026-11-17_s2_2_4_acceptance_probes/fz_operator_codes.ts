import { readFileSync } from "node:fs";
// 用法：复制到 compiler/ 下后 node fz_operator_codes.ts <fuzz --dump 文件> <算子名>…
import { checkerVerdict } from "./src/backend/js/corpus.ts";
const want = new Set(process.argv.slice(3));
const agg = new Map<string, Map<string, number>>();
for (const l of readFileSync(process.argv[2], "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l);
  const op = String(r.desc).replace(/ [A-Za-z_][A-Za-z0-9_]*$/, "");
  if (!want.has(op)) continue;
  const v = checkerVerdict({ id: "x", corpus: "fz", files: [{ name: "x.jn", text: r.src }], knownGap: false });
  const key = [...new Set(v.codes.map((c: string) => c.slice(0, 5)))].sort().join(",") || "accepted";
  const m = agg.get(op) ?? new Map(); m.set(key, (m.get(key) ?? 0) + 1); agg.set(op, m);
}
for (const [op, m] of agg) console.log(op, JSON.stringify([...m].sort((a, b) => b[1] - a[1]).slice(0, 8)));
