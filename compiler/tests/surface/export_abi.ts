// ============================================================================
// 语言表面统一 S4：ABI 串对照表 → tests/surface/abi_strings.json
// 运行：node tests/surface/export_abi.ts
// 每个具名错误：旧哈希输入串（pre-surface-unification 基线，`::` 分隔）→ 新串（`.` 分隔）
// 与新旧 fnv1a32 码值（core/04 §1 第 2 条）。C3 后端以此表验收错误码。
// ============================================================================

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { abiTable } from "./corpus.ts";

const table = abiTable();
writeFileSync(join(import.meta.dirname, "abi_strings.json"), `${JSON.stringify(table, null, 1)}\n`);
console.log(`ABI 对照表已写出：${table.entries.length} 个具名错误`);
