// ============================================================================
// jenny —— Spinning Jenny 编译器统一 CLI 入口
// 运行：node src/jenny.ts <subcommand>   （Node v24.15.0 原生 TS，零依赖）
// ============================================================================

import { readFileSync } from "node:fs";
import { repoRoot, syncArtifacts, checkArtifacts } from "./grammar/ebnf_sync.ts";
import { extractSegments, type CodeSegment } from "./frontend/fence_extractor.ts";
import { lex } from "./frontend/lexer.ts";
import { parseTokens } from "./frontend/rd_parser.ts";
import { featureGate } from "./frontend/feature_gate.ts";
import { countNodeKinds, type ModuleFile } from "./frontend/surface_ast.ts";
import { renderSpan, makeSpan, type SourceSpan } from "./frontend/span.ts";
import { checkModule } from "./sema/check.ts";

const USAGE = `jenny —— Spinning Jenny 编译器 CLI

用法：
  node src/jenny.ts grammar-sync    解析附录 A EBNF 真值源，重新生成
                                    语法表 / GRAMMAR_CHECKLIST / syntax 注册表（幂等）
  node src/jenny.ts grammar-check   四方一致性校验（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物）
                                    + 注册表 covers 交叉校验；漂移或缺失即非零退出
  node src/jenny.ts parse <file>    解析单个 .jn / .jni（jenny_decl/jenny_test 双区），
                                    打印 AST 摘要与诊断；--ai-json 输出机器可读 JSON；
                                    默认启用 deferred 门禁（E0109），--allow-vnext 旁路
  node src/jenny.ts check <file>    在 parse 之上跑直线所有权。
                                    该段已有词法或语法诊断时跳过语义
  node src/jenny.ts help            打印本说明
`;

// ---------------------------------------------------------------------------
// parse / check 子命令
// ---------------------------------------------------------------------------

interface CliDiagnostic {
  readonly message: string;
  readonly span: SourceSpan;
  readonly code: string | null; // E0109 等门禁码；语法诊断 null
  readonly fixRecipe: string | null;
}

interface SegmentOutcome {
  readonly segment: CodeSegment;
  readonly ast: ModuleFile;
  readonly diagnostics: readonly CliDiagnostic[];
}

/** 段内 span → 原文件 span（行号加 lineOffset - 1） */
function toFileSpan(span: SourceSpan, seg: CodeSegment): SourceSpan {
  const off = seg.fenceKind === "jn" ? 0 : seg.lineOffset - 1;
  return makeSpan(
    span.file,
    span.startLine + off,
    span.startCol,
    span.endLine + off,
    span.endCol,
  );
}

function declSummary(ast: ModuleFile): string {
  const names = ast.items.map((d) => {
    const rec = d as Record<string, unknown>;
    const name = typeof rec.name === "string" ? ` ${rec.name}` : "";
    return `${d.kind}${name}`;
  });
  const head = ast.module ? [`ModuleDecl ${ast.module.path.join("::")}`] : [];
  return [...head, ...names].join("; ");
}

function cmdFrontend(args: string[], cmd: "parse" | "check"): number {
  const file = args.find((a) => !a.startsWith("--"));
  const aiJson = args.includes("--ai-json");
  const allowVnext = args.includes("--allow-vnext");
  const runSema = cmd === "check";
  if (!file) {
    console.error(`用法：node src/jenny.ts ${cmd} <file.jn|.jni> [--ai-json] [--allow-vnext]`);
    return 1;
  }
  const src = readFileSync(file, "utf8");
  const srcLines = src.split(/\r?\n/);
  const { segments, diagnostics: fenceDiags } = extractSegments(src, file);

  const outcomes: SegmentOutcome[] = segments.map((segment) => {
    const lexed = lex(segment.code, file);
    const parsed = parseTokens(lexed.tokens, file);
    const diagnostics: CliDiagnostic[] = [
      ...lexed.diagnostics.map((d) => ({
        message: `[词法] ${d.message}`,
        span: d.span,
        code: null,
        fixRecipe: null,
      })),
      ...parsed.diagnostics.map((d) => ({ message: d.message, span: d.span, code: null, fixRecipe: null })),
    ];
    const syntaxCount = diagnostics.length;
    if (!allowVnext) {
      for (const g of featureGate(parsed.file)) {
        diagnostics.push({
          message: `[${g.code}] ${g.message}`,
          span: g.span,
          code: g.code,
          fixRecipe: g.fixRecipe,
        });
      }
    }
    if (runSema && syntaxCount === 0) {
      for (const s of checkModule(parsed.file)) {
        diagnostics.push({
          message: `[${s.code}] ${s.message}`,
          span: s.span,
          code: s.code,
          fixRecipe: s.fixRecipe,
        });
      }
    }
    return { segment, ast: parsed.file, diagnostics };
  });

  const totalDiags = fenceDiags.length + outcomes.reduce((n, o) => n + o.diagnostics.length, 0);

  if (aiJson) {
    console.log(
      JSON.stringify(
        {
          file,
          fenceDiagnostics: fenceDiags,
          segments: outcomes.map((o) => ({
            fenceKind: o.segment.fenceKind,
            lineOffset: o.segment.lineOffset,
            topLevelDecls: o.ast.items.length,
            decls: declSummary(o.ast),
            nodeKinds: Object.fromEntries(countNodeKinds(o.ast)),
            diagnostics: o.diagnostics.map((d) => ({
              message: d.message,
              code: d.code,
              fixRecipe: d.fixRecipe,
              span: toFileSpan(d.span, o.segment),
            })),
          })),
          diagnosticCount: totalDiags,
        },
        null,
        2,
      ),
    );
    return totalDiags > 0 ? 1 : 0;
  }

  for (const fd of fenceDiags) {
    console.error(`✗ [围栏] ${fd.message}（${fd.file}:${fd.line}）`);
  }
  for (const o of outcomes) {
    const label = o.segment.fenceKind === "jn" ? file : `${file}#${o.segment.fenceKind}`;
    const kinds = countNodeKinds(o.ast);
    const nodeTotal = [...kinds.values()].reduce((a, b) => a + b, 0);
    console.log(`段 ${label}（lineOffset=${o.segment.lineOffset}）：${o.ast.items.length} 顶层声明，${nodeTotal} AST 节点，${o.diagnostics.length} 诊断`);
    console.log(`  声明：${declSummary(o.ast) || "（无）"}`);
    for (const d of o.diagnostics) {
      const span = toFileSpan(d.span, o.segment);
      console.error(renderSpan(srcLines, span, d.message));
      if (d.fixRecipe !== null) console.error(`  = 修复建议：${d.fixRecipe}`);
    }
  }
  if (totalDiags === 0) {
    console.log(`${cmd}：零诊断通过。`);
    return 0;
  }
  console.error(`${cmd}：共 ${totalDiags} 条诊断。`);
  return 1;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

async function main(argv: string[]): Promise<number> {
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
      const { ok, problems, notes } = await checkArtifacts(root);
      for (const note of notes) console.log(`提示：${note}`);
      if (ok) {
        console.log("grammar-check：四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），注册表 covers 校验通过，零漂移。");
        return 0;
      }
      console.error(`grammar-check：发现 ${problems.length} 处问题：`);
      for (const p of problems) console.error(`\n✗ ${p}`);
      return 1;
    }
    case "parse":
      return cmdFrontend(argv.slice(1), "parse");
    case "check":
      return cmdFrontend(argv.slice(1), "check");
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

process.exit(await main(process.argv.slice(2)));
