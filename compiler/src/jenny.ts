// ============================================================================
// jenny —— Spinning Jenny 编译器统一 CLI 入口（C1.1 切片：grammar 子命令）
// 运行：node src/jenny.ts <subcommand>   （Node v24.15.0 原生 TS，零依赖）
// ============================================================================

import { repoRoot, syncArtifacts, checkArtifacts } from "./grammar/ebnf_sync.ts";

const USAGE = `jenny —— Spinning Jenny 编译器 CLI

用法：
  node src/jenny.ts grammar-sync    解析附录 A EBNF 真值源，重新生成
                                    语法表 / GRAMMAR_CHECKLIST / syntax 注册表（幂等）
  node src/jenny.ts grammar-check   四方一致性校验（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），
                                    只校验不写入；漂移或缺失即非零退出并打印差异清单
  node src/jenny.ts help            打印本说明
`;

function main(argv: string[]): number {
  const [cmd] = argv;
  const root = repoRoot();
  switch (cmd) {
    case "grammar-sync": {
      const { written } = syncArtifacts(root);
      if (written.length === 0) {
        console.log("grammar-sync：生成物已是最新，无写入（幂等）。");
      } else {
        for (const rel of written) console.log(`grammar-sync：已生成 ${rel}`);
      }
      return 0;
    }
    case "grammar-check": {
      const { ok, problems, notes } = checkArtifacts(root);
      for (const note of notes) console.log(`提示：${note}`);
      if (ok) {
        console.log("grammar-check：四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），零漂移。");
        return 0;
      }
      console.error(`grammar-check：发现 ${problems.length} 处问题：`);
      for (const p of problems) console.error(`\n✗ ${p}`);
      return 1;
    }
    case "help":
    case "--help":
    case "-h":
      console.log(USAGE);
      return 0;
    case undefined:
      console.log(USAGE);
      return 0;
    default:
      console.error(`未知子命令：${cmd}\n`);
      console.log(USAGE);
      return 1;
  }
}

process.exit(main(process.argv.slice(2)));
