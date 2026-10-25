// ============================================================================
// 语言表面统一 S3：导出迁移前基线 → tests/surface/baseline/pre_surface_unification.json
// 运行：node tests/surface/export_baseline.ts
// 只在 tag pre-surface-unification 所在提交上生成；之后基线冻结，S4 只读对照。
// ============================================================================

import { writeFileSync } from "node:fs";
import { STREAMS } from "../../src/frontend/surface_terms.ts";
import { BASELINE_PATH, exportCorpus } from "./corpus.ts";

const exp = exportCorpus();
writeFileSync(BASELINE_PATH, `${JSON.stringify(exp)}\n`);
const segs = exp.files.flatMap((f) => f.segments);
const clean = segs.filter((s) => s.diagnostics === 0).length;
const counts = STREAMS.map((k) => `${k} ${segs.reduce((n, s) => n + s.streams[k].length, 0)}`).join(" / ");
const abi = exp.files.reduce((n, f) => n + f.abi.length, 0);
const outside: Record<string, number> = {};
for (const f of exp.files) for (const [k, n] of Object.entries(f.outside)) outside[k] = (outside[k] ?? 0) + n;
console.log(`基线已写出：${exp.files.length} 文件 / ${segs.length} 段（${clean} 段零诊断）/ ${counts} / abi ${abi}`);
console.log(`围栏外旧写法：${Object.entries(outside).map(([k, n]) => `${k} ${n}`).join(" / ")}`);
