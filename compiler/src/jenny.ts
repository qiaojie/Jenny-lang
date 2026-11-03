// ============================================================================
// jenny —— Spinning Jenny 编译器统一 CLI 入口
// 运行：node src/jenny.ts <subcommand>   （Node v24.15.0 原生 TS，零依赖）
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { repoRoot, syncArtifacts, checkArtifacts } from "./grammar/ebnf_sync.ts";
import { checkRegistry, syncRegistry, REGISTRY_GEN_REL } from "./diagnostics/registry_sync.ts";
import { checkAttrRegistry, syncAttrRegistry, ATTR_GEN_REL } from "./attributes/registry_sync.ts";
import { checkBuiltins, syncBuiltins, BUILTIN_GEN_REL, BUILTIN_JNI_DIR_REL, BUILTIN_JNI_FILES } from "./sema/builtin_sync.ts";
import { extractSegments, isBlueprintFence as fenceIsBlueprint, type CodeSegment } from "./frontend/fence_extractor.ts";
import { segBlueprints } from "./frontend/module_scope.ts";
import { lex } from "./frontend/lexer.ts";
import { parseTokens, type ParseDiagnostic } from "./frontend/rd_parser.ts";
import { featureGate } from "./frontend/feature_gate.ts";
import { countNodeKinds, type ModuleFile } from "./frontend/surface_ast.ts";
import { renderSpan, makeSpan, type SourceSpan } from "./frontend/span.ts";
import { exportFileTerms } from "./frontend/term_export.ts";
import { FIX_E0105, parseErrorCode } from "./frontend/forbid.ts";
import { blocksSema, checkMissingEnsures, checkMissingImpls, checkModule, isWarningCode } from "./sema/check.ts";
import { collectDecls, drive, load, parseSource, runOne, type TestOutcome } from "./backend/js/run.ts";
import { loadPackage, reachableModules } from "./module/package.ts";

const USAGE = `jenny —— Spinning Jenny 编译器 CLI

用法：
  node src/jenny.ts grammar-sync    解析附录 A EBNF 真值源，重新生成
                                    语法表 / GRAMMAR_CHECKLIST / syntax 注册表（幂等）
  node src/jenny.ts grammar-check   四方一致性校验（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物）
                                    + 注册表 covers 交叉校验；漂移或缺失即非零退出
  node src/jenny.ts diag-sync       解析诊断码注册表（next/08），重新生成 registry.gen.ts（幂等）
  node src/jenny.ts diag-check      注册表自洽 + 生成物一致 + 编译器全名已登记 +
                                    规范正文的码与全名和注册表一致；问题即非零退出
  node src/jenny.ts attr-sync       解析属性登记表（next/09），重新生成 attributes/registry.gen.ts（幂等）
  node src/jenny.ts attr-check      登记表自洽 + 生成物一致 + 规范代码块中的 @名字 均已登记
  node src/jenny.ts builtin-sync    解析内建登记表（next/10），双路生成 library/builtin/*.jni 与 sema/builtins.gen.ts
  node src/jenny.ts builtin-check   内建登记表自洽 + 双路生成物一致 + 展示蓝图零语法错误
  node src/jenny.ts parse <file>    解析单个 .jn / .jni（jenny_decl/jenny_test 双区），
                                    打印 AST 摘要与诊断；--ai-json 输出机器可读 JSON；
                                    默认启用 deferred 门禁（E0109），--allow-vnext 旁路
  node src/jenny.ts check <file>    在 parse 之上跑直线所有权，以及 E0104/E0107/E0108。
                                    同目录同茎的 .jni 与 .jn 会配对。
                                    带 E0105 的段跳过语义，避免在残缺 AST 上误报
  node src/jenny.ts run <file>      参考执行（M2b-1）：生成 JS，在审计运行时上执行，判定内存违例。
                                    默认运行蓝图测试；--fn <名> 自动驱动指定自由函数；--all 驱动
                                    全部自由函数；同目录同茎的 .jni 与 .jn 合并装载。违例、泄漏、
                                    测试失败即非零退出；--json 输出机器可读结果
  node src/jenny.ts type-terms <file...>
                                    规范化类型项导出（命名统一 N1）：按段列出存储/引用
                                    构造位点的拼写无关语义项；--json 输出机器可读 JSON
  node src/jenny.ts help            打印本说明
`;

// ---------------------------------------------------------------------------
// parse 子命令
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
  readonly diagnostics: CliDiagnostic[];
}

interface LoadedFile {
  readonly file: string;
  readonly lines: readonly string[];
  readonly fenceDiags: readonly { message: string; file: string; line: number }[];
  readonly segs: SegmentOutcome[];
}

interface MappedDiag {
  readonly lines: readonly string[];
  readonly diag: CliDiagnostic;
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
    const rec = d as unknown as Record<string, unknown>;
    const name = typeof rec.name === "string" ? ` ${rec.name}` : "";
    return `${d.kind}${name}`;
  });
  const head = ast.module ? [`ModuleDecl ${ast.module.path.join(".")}`] : [];
  return [...head, ...names].join("; ");
}

function showMessage(d: CliDiagnostic): string {
  if (d.code !== null && !d.message.includes(d.code)) return `[${d.code}] ${d.message}`;
  return d.message;
}

function fromParse(file: string, d: ParseDiagnostic): CliDiagnostic {
  if (d.code !== undefined) {
    return { message: d.message, span: d.span, code: d.code, fixRecipe: d.fixRecipe ?? null };
  }
  return { message: d.message, span: d.span, code: parseErrorCode(file), fixRecipe: FIX_E0105 };
}

function siblingPath(file: string): string | null {
  if (file.endsWith(".jni")) return `${file.slice(0, -".jni".length)}.jn`;
  if (file.endsWith(".jn")) return `${file.slice(0, -".jn".length)}.jni`;
  return null;
}

function isBlueprintFence(kind: string): boolean {
  return fenceIsBlueprint(kind);
}

function loadFile(file: string, allowVnext: boolean): LoadedFile {
  const src = readFileSync(file, "utf8");
  const { segments, diagnostics: fenceDiags } = extractSegments(src, file);
  const segs: SegmentOutcome[] = segments.map((segment) => {
    const lexed = lex(segment.code, file);
    const parsed = parseTokens(lexed.tokens, file);
    const diagnostics: CliDiagnostic[] = [
      ...lexed.diagnostics.map((d) => ({
        message: `[词法] ${d.message}`,
        span: d.span,
        code: parseErrorCode(file),
        fixRecipe: FIX_E0105,
      })),
      ...parsed.diagnostics.map((d) => fromParse(file, d)),
    ];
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
    return { segment, ast: parsed.file, diagnostics };
  });
  return { file, lines: src.split(/\r?\n/), fenceDiags, segs };
}

function fileClean(loaded: LoadedFile): boolean {
  return loaded.fenceDiags.length === 0 && loaded.segs.every((s) => !s.diagnostics.some((d) => blocksSema(d.code)));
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
  const current = loadFile(file, allowVnext);
  const sibPath = siblingPath(file);
  const sibling = runSema && sibPath !== null && existsSync(sibPath) ? loadFile(sibPath, allowVnext) : null;
  const jniSide = file.endsWith(".jni") ? current : sibling;
  const jnSide = file.endsWith(".jn") ? current : sibling;
  const pairOk = sibling !== null && jniSide !== null && jnSide !== null && fileClean(jniSide) && fileClean(jnSide);
  const paired: MappedDiag[] = [];

  if (runSema) {
    const jniBlueprintAsts = jniSide !== null
      ? jniSide.segs.filter((s) => isBlueprintFence(s.segment.fenceKind)).map((s) => s.ast)
      : [];
    const localBlueprints = file.endsWith(".jn")
      ? (pairOk ? jniBlueprintAsts : [])
      : jniBlueprintAsts;
    const segInputs = current.segs.map((s) => ({ fenceKind: s.segment.fenceKind, ast: s.ast }));
    // S1.4：包/模块图与效果推导需要文件系统视角——以入口文件为锚装载依赖闭包
    const pkg = loadPackage(file);
    const seen = new Set<string>();
    const linesByFile = new Map<string, readonly string[]>([[file, current.lines]]);
    for (const seg of current.segs) {
      if (seg.diagnostics.some((d) => blocksSema(d.code))) continue;
      const fileStem: string = file.replace(/.*[\\/]/, "").replace(/\.(jn|jni)$/, "");
      // .jni 文件：jenny_test 等非蓝图段以同文件 jenny_decl 段为可见声明域（共用 module_scope）
      const segBps = segBlueprints(file, segInputs, seg.ast, localBlueprints);
      for (const s of checkModule(seg.ast, segBps, fileStem, pkg, allowVnext)) {
        const key = `${s.code}@${resolve(s.span.file)}:${s.span.startLine}:${s.span.startCol}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const diag: CliDiagnostic = {
          message: `[${s.code}] ${s.message}`,
          span: s.span,
          code: s.code,
          fixRecipe: s.fixRecipe,
        };
        if (resolve(s.span.file) === resolve(file) || !existsSync(s.span.file)) {
          seg.diagnostics.push(diag);
        } else {
          // 跨文件落点（包级/效果诊断）：用目标文件行渲染，走 paired 通道
          if (!linesByFile.has(s.span.file)) linesByFile.set(s.span.file, readFileSync(s.span.file, "utf8").split(/\r?\n/));
          paired.push({ lines: linesByFile.get(s.span.file)!, diag });
        }
      }
    }
    if (pairOk && jniSide !== null && jnSide !== null) {
      const impls = jnSide.segs.filter((s) => s.segment.fenceKind === "jn").map((s) => s.ast);
      const blueprints = jniSide.segs.filter((s) => isBlueprintFence(s.segment.fenceKind)).map((s) => s.ast);
      for (const seg of jniSide.segs) {
        if (!isBlueprintFence(seg.segment.fenceKind)) continue;
        for (const d of checkMissingImpls([seg.ast], impls)) {
          const diag: CliDiagnostic = {
            message: `[${d.code}] ${d.message}`,
            span: d.span,
            code: d.code,
            fixRecipe: d.fixRecipe,
          };
          if (jniSide === current) seg.diagnostics.push(diag);
          else paired.push({ lines: jniSide.lines, diag: { ...diag, span: toFileSpan(d.span, seg.segment) } });
        }
      }
      if (jniSide === current) {
        for (const seg of jnSide.segs) {
          if (seg.segment.fenceKind !== "jn") continue;
          for (const d of checkMissingEnsures(seg.ast, blueprints)) {
            paired.push({
              lines: jnSide.lines,
              diag: {
                message: `[${d.code}] ${d.message}`,
                span: toFileSpan(d.span, seg.segment),
                code: d.code,
                fixRecipe: d.fixRecipe,
              },
            });
          }
        }
      }
    }
  }

  const totalDiags =
    current.fenceDiags.length +
    current.segs.reduce((n, o) => n + o.diagnostics.length, 0) +
    paired.length;
  // W 开头的结构化警告打印但不计入退出码（next/00 §1.7）
  const warnings =
    current.segs.reduce((n, o) => n + o.diagnostics.filter((d) => isWarningCode(d.code)).length, 0) +
    paired.filter((p) => isWarningCode(p.diag.code)).length;
  const errors = totalDiags - warnings;

  if (aiJson) {
    console.log(
      JSON.stringify(
        {
          file,
          fenceDiagnostics: current.fenceDiags,
          segments: current.segs.map((o) => ({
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
          pairedDiagnostics: paired.map((p) => ({
            message: p.diag.message,
            code: p.diag.code,
            fixRecipe: p.diag.fixRecipe,
            span: p.diag.span,
          })),
          diagnosticCount: totalDiags,
          errorCount: errors,
          warningCount: warnings,
        },
        null,
        2,
      ),
    );
    return errors > 0 ? 1 : 0;
  }

  for (const fd of current.fenceDiags) {
    console.error(`✗ [围栏] ${fd.message}（${fd.file}:${fd.line}）`);
  }
  for (const o of current.segs) {
    const label = o.segment.fenceKind === "jn" ? file : `${file}#${o.segment.fenceKind}`;
    const kinds = countNodeKinds(o.ast);
    const nodeTotal = [...kinds.values()].reduce((a, b) => a + b, 0);
    console.log(`段 ${label}（lineOffset=${o.segment.lineOffset}）：${o.ast.items.length} 顶层声明，${nodeTotal} AST 节点，${o.diagnostics.length} 诊断`);
    console.log(`  声明：${declSummary(o.ast) || "（无）"}`);
    for (const d of o.diagnostics) {
      const span = toFileSpan(d.span, o.segment);
      console.error(renderSpan(current.lines, span, showMessage(d)));
      if (d.fixRecipe !== null) console.error(`  = 修复建议：${d.fixRecipe}`);
    }
  }
  for (const p of paired) {
    console.error(renderSpan(p.lines, p.diag.span, showMessage(p.diag)));
    if (p.diag.fixRecipe !== null) console.error(`  = 修复建议：${p.diag.fixRecipe}`);
  }
  if (totalDiags === 0) {
    console.log(`${cmd}：零诊断通过。`);
    return 0;
  }
  if (errors === 0) {
    console.log(`${cmd}：通过，${warnings} 条警告。`);
    return 0;
  }
  console.error(`${cmd}：共 ${totalDiags} 条诊断（${errors} 错误，${warnings} 警告）。`);
  return 1;
}

// ---------------------------------------------------------------------------
// run 子命令（M2b-1 参考执行）
// ---------------------------------------------------------------------------

function cmdRun(args: string[]): number {
  const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--fn");
  if (file === undefined) {
    console.error("用法：node src/jenny.ts run <file.jn|.jni> [--fn 名] [--all] [--json]");
    return 1;
  }
  const fnIdx = args.indexOf("--fn");
  const fnName = fnIdx >= 0 ? (args[fnIdx + 1] ?? null) : null;
  const files = [file];
  const sib = siblingPath(file);
  if (sib !== null && existsSync(sib)) files.push(sib);
  // S1.4：模块目录装载——import 闭包可达的同包/依赖 .jn 实现模块并入同一 VM
  if (existsSync(file)) {
    for (const m of reachableModules(loadPackage(file))) {
      if (!files.includes(m.path)) files.push(m.path);
      const msib = siblingPath(m.path);
      if (msib !== null && existsSync(msib) && !files.includes(msib)) files.push(msib);
    }
  }
  const inputs = [];
  const parseErrors: string[] = [];
  for (const f of files) {
    const p = parseSource(readFileSync(f, "utf8"), f);
    inputs.push(...p.inputs);
    parseErrors.push(...p.parseErrors);
  }
  if (parseErrors.length > 0) {
    for (const e of parseErrors) console.error(`✗ ${e}`);
    return 1;
  }
  const ld = load(inputs);
  const decls = collectDecls(inputs.map((i) => i.ast));
  const outcomes: TestOutcome[] = [];
  if (fnName !== null) {
    const d = decls.fns.get(fnName);
    if (d === undefined) {
      console.error(`未找到自由函数 ${fnName}`);
      return 1;
    }
    outcomes.push(drive(ld, d, decls));
  } else if (args.includes("--all")) {
    for (const d of decls.fns.values()) outcomes.push(drive(ld, d, decls));
  } else {
    for (const t of ld.tests) outcomes.push(runOne(ld, t.name, t.fn));
  }
  const bad = outcomes.filter((o) => o.kind === "violation" || o.kind === "leak" || o.kind === "fail");
  if (args.includes("--json")) {
    console.log(JSON.stringify({ files, unsupported: ld.unsupported, outcomes }, null, 2));
  } else {
    for (const u of ld.unsupported) console.log(`◇ 不可执行：${u}`);
    for (const o of outcomes) console.log(`${o.kind === "pass" ? "✓" : "✗"} ${o.name}：${o.kind}${o.detail !== "" ? `  ${o.detail}` : ""}`);
    console.log(`run：${outcomes.length} 项，通过 ${outcomes.filter((o) => o.kind === "pass").length}，违例 / 泄漏 / 失败 ${bad.length}。`);
  }
  return bad.length > 0 ? 1 : 0;
}

// ---------------------------------------------------------------------------
// type-terms 子命令
// ---------------------------------------------------------------------------

function cmdTypeTerms(args: string[]): number {
  const files = args.filter((a) => !a.startsWith("--"));
  if (files.length === 0) {
    console.error("用法：node src/jenny.ts type-terms <file...> [--json]");
    return 1;
  }
  const exports = files.map((f) => exportFileTerms(readFileSync(f, "utf8"), f));
  if (args.includes("--json")) {
    console.log(JSON.stringify({ files: exports }, null, 2));
    return 0;
  }
  for (const fe of exports) {
    for (const seg of fe.segments) {
      console.log(`段 ${fe.file}#${seg.index}（${seg.fenceKind}，${seg.diagnostics} 诊断，${seg.sites.length} 位点）`);
      for (const s of seg.sites) console.log(`  L${s.line}  ${s.term}`);
    }
  }
  return 0;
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
    case "diag-sync": {
      const { written } = syncRegistry(root);
      console.log(written ? `diag-sync：已生成 ${REGISTRY_GEN_REL}` : "diag-sync：生成物已是最新，无写入（幂等）。");
      return 0;
    }
    case "diag-check": {
      const { ok, problems, reg } = checkRegistry(root);
      if (ok) {
        console.log(`diag-check：注册表 ${reg.diagnostics.length} 码 / ${reg.aliases.length} 别名 / ${reg.panics.length} panic 名，生成物、编译器与规范引用一致。`);
        return 0;
      }
      console.error(`diag-check：发现 ${problems.length} 处问题：`);
      for (const p of problems) console.error(`✗ ${p}`);
      return 1;
    }
    case "attr-sync": {
      const { written } = syncAttrRegistry(root);
      console.log(written ? `attr-sync：已生成 ${ATTR_GEN_REL}` : "attr-sync：生成物已是最新，无写入（幂等）。");
      return 0;
    }
    case "attr-check": {
      const { ok, problems, reg } = checkAttrRegistry(root);
      if (ok) {
        console.log(`attr-check：登记表 ${reg.attributes.length} 个属性，生成物与规范引用一致。`);
        return 0;
      }
      console.error(`attr-check：发现 ${problems.length} 处问题：`);
      for (const p of problems) console.error(`✗ ${p}`);
      return 1;
    }
    case "builtin-sync": {
      const reg = syncBuiltins(root);
      console.log(
        `builtin-sync：已生成 ${BUILTIN_GEN_REL} 与 ${BUILTIN_JNI_DIR_REL}/{${BUILTIN_JNI_FILES.join(",")}}（${reg.types.filter((t) => t.stage === 1).length} 类 / ${reg.errors.filter((e) => e.stage === 1).length} 错误 / ${reg.consts.length} 常量 / ${reg.methods.length} 方法）`,
      );
      return 0;
    }
    case "builtin-check": {
      const { problems, typeCount, errorCount, constCount, methodCount } = checkBuiltins(root);
      if (problems.length === 0) {
        console.log(
          `builtin-check：登记表 ${typeCount} 类 / ${errorCount} 错误 / ${constCount} 常量 / ${methodCount} 方法，双路生成物与展示蓝图解析全部一致。`,
        );
        return 0;
      }
      console.error(`builtin-check：发现 ${problems.length} 处问题：`);
      for (const p of problems) console.error(`✗ ${p}`);
      return 1;
    }
    case "parse":
      return cmdFrontend(argv.slice(1), "parse");
    case "check":
      return cmdFrontend(argv.slice(1), "check");
    case "run":
      return cmdRun(argv.slice(1));
    case "type-terms":
      return cmdTypeTerms(argv.slice(1));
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
