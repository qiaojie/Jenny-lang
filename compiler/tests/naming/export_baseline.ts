// ============================================================================
// 命名统一 N1：导出迁移前基线 → tests/naming/baseline/pre_naming_unification.json
// 运行：node tests/naming/export_baseline.ts
// 只在 tag pre-naming-unification 所在提交上生成；之后基线冻结，N3 只读对照。
// ============================================================================

import { writeFileSync } from "node:fs";
import { BASELINE_PATH, exportCorpus } from "./corpus.ts";

const exp = exportCorpus();
writeFileSync(BASELINE_PATH, `${JSON.stringify(exp, null, 1)}\n`);
const segs = exp.files.reduce((n, f) => n + f.segments.length, 0);
const sites = exp.files.reduce((n, f) => n + f.segments.reduce((m, s) => m + s.sites.length, 0), 0);
const clean = exp.files.reduce((n, f) => n + f.segments.filter((s) => s.diagnostics === 0).length, 0);
console.log(`基线已写出：${exp.files.length} 文件 / ${segs} 段（${clean} 段零诊断）/ ${sites} 位点`);
