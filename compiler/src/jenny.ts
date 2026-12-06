// ============================================================================
// jenny —— Spinning Jenny 编译器统一 CLI 薄入口
// 运行：node src/jenny.ts <subcommand>   （Node 原生 TS，零依赖）
// 主体实现位于 src/jenny_cli.ts（无条件直调，规避软链接/路径比较脆弱守卫 F1）。
// ============================================================================

import { runJennyCli } from "./jenny_cli.ts";

process.exit(await runJennyCli(process.argv.slice(2)));
