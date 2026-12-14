// H08：C 输出 NDJSON → golden_stream.ts 严格校验 + serializeGoldenStream 逐字节比对 + 零 0x 裸地址
// 用法：node verify_golden.ts <仓库根> <ndjson 文件>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [root, file] = process.argv.slice(2);
const gs = await import(pathToFileURL(join(root!, "compiler", "runtime", "golden_stream.ts")).href);
const raw = readFileSync(file!, "utf8");
const lines = raw.slice(0, -1).split("\n");
const header = gs.validateGoldenHeader(JSON.parse(lines[0]!));
const events = lines.slice(1).map((l: string) => gs.validateGoldenEvent(JSON.parse(l)));
const canon = gs.serializeGoldenStream(header, events);
const seqOk = events.every((e: { seq: number }, i: number) => e.seq === i + 1);
const hex = /0x[0-9a-fA-F]{6,}/.test(raw);
const sites = events.map((e: { site?: string }) => e.site ?? "").filter((s: string) => /["\\\t\n\x01-\x1f中]/.test(s));
console.log(
  `H08 events=${events.length} byteEqual=${canon === raw} seqOk=${seqOk} hexAddr=${hex} unit=${JSON.stringify(header.unit)} escapedSites=${sites.length}`,
);
if (canon !== raw || !seqOk || hex || sites.length < 3) process.exit(1);
