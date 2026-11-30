// ============================================================================
// check_file —— parse/check 前端流程的进程内内核
//
// jenny.ts cmdFrontend 的检查逻辑抽到这里：loadFile（围栏→词法→语法→门禁）
// 与语义检查（checkModule/checkMissingImpls/checkMissingEnsures）进程内可调，
// 供 CLI 渲染与工具（spec_corpus 等）共用。CLI 行为不变——cmdFrontend 只调用
// 本模块并渲染结果。
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { extractSegments, isBlueprintFence as fenceIsBlueprint, type CodeSegment } from "./frontend/fence_extractor.ts";
import { segBlueprints } from "./frontend/module_scope.ts";
import { lex } from "./frontend/lexer.ts";
import { parseTokens, type ParseDiagnostic } from "./frontend/rd_parser.ts";
import { featureGate } from "./frontend/feature_gate.ts";
import { type ModuleFile } from "./frontend/surface_ast.ts";
import { makeSpan, type SourceSpan } from "./frontend/span.ts";
import { FIX_E0105, parseErrorCode } from "./frontend/forbid.ts";
import { blocksSema, checkMissingEnsures, checkMissingImpls, checkModule, checkPrivateInBlueprint, isWarningCode, moduleGateDiags, type GcPolicyOptions } from "./sema/check.ts";
import { importedParseDiagnostics, loadPackage, type LoadedPackage } from "./module/package.ts";
import { resetCompilerState } from "./state_reset.ts";

export type { GcPolicyOptions };

export interface CliDiagnostic {
  readonly message: string;
  readonly span: SourceSpan;
  readonly code: string | null; // E0109 等门禁码；语法诊断 null
  readonly fixRecipe: string | null;
}

export interface SegmentOutcome {
  readonly segment: CodeSegment;
  readonly ast: ModuleFile;
  /** 词法与语法解析期诊断（不含 featureGate 门禁与语义诊断）；供配对通道整体透传（台账 D212） */
  readonly parseDiagnostics: readonly CliDiagnostic[];
  readonly diagnostics: CliDiagnostic[];
}

export interface LoadedFile {
  readonly file: string;
  readonly lines: readonly string[];
  readonly fenceDiags: readonly { message: string; file: string; line: number }[];
  readonly segs: SegmentOutcome[];
}

export interface MappedDiag {
  readonly lines: readonly string[];
  readonly diag: CliDiagnostic;
}

/** checkFile 的完整结果：CLI 渲染与工具取码共用 */
export interface FrontendResult {
  readonly file: string;
  readonly runSema: boolean;
  readonly current: LoadedFile;
  readonly paired: readonly MappedDiag[];
  readonly totalDiags: number;
  readonly warnings: number;
  readonly errors: number;
}

/** 段内 span → 原文件 span（行号加 lineOffset - 1） */
export function toFileSpan(span: SourceSpan, seg: CodeSegment): SourceSpan {
  const off = seg.fenceKind === "jn" ? 0 : seg.lineOffset - 1;
  return makeSpan(
    span.file,
    span.startLine + off,
    span.startCol,
    span.endLine + off,
    span.endCol,
  );
}

/** 文件坐标 span → 所属物理段段内坐标（toFileSpan 的逆映射） */
function toSegmentSpan(span: SourceSpan, seg: CodeSegment): SourceSpan {
  const off = seg.fenceKind === "jn" ? 0 : seg.lineOffset - 1;
  if (off === 0) return span;
  return makeSpan(
    span.file,
    span.startLine - off,
    span.startCol,
    span.endLine - off,
    span.endCol,
  );
}

/**
 * 按物理文件坐标解析代码段（与 package.ts:parseRawModuleFile 同源：前补 lineOffset - 1 个换行）。
 * lineOffset <= 1 的段（如 .jn）直接复用原 AST，零额外开销；
 * 供 checkModule 统一在文件坐标系下运行，消除段内坐标与 pkg / 蓝图文件坐标混用导致的落点错位与去重失配。
 */
function segmentFileAst(seg: SegmentOutcome, file: string): ModuleFile {
  const off = seg.segment.fenceKind === "jn" ? 0 : Math.max(0, seg.segment.lineOffset - 1);
  if (off === 0) return seg.ast;
  const lexed = lex("\n".repeat(off) + seg.segment.code, file);
  return parseTokens(lexed.tokens, file).file;
}

/** 根据文件坐标行号定位当前文件内包含该行的物理代码段（优先当前段） */
function findOwnerSegment(segs: readonly SegmentOutcome[], preferred: SegmentOutcome, line: number): SegmentOutcome | null {
  const inSeg = (s: SegmentOutcome): boolean => {
    if (s.segment.fenceKind === "jn") return true;
    const start = s.segment.lineOffset;
    const count = Math.max(1, s.segment.code.split("\n").length);
    return line >= start && line < start + count;
  };
  if (inSeg(preferred)) return preferred;
  for (const s of segs) {
    if (s !== preferred && inSeg(s)) return s;
  }
  return null;
}

/**
 * 修复建议是诊断契约的一部分（台账 D113）。语义检查器给出的诊断类型上都是 `string`，但表驱动的 `FIX[code]` 查不到时是 `undefined`，
 * 曾被 CLI 打印成“修复建议：undefined”。缺（`undefined` / 非字符串 / 空串）就是检查器的登记缺口：失败关闭，抛内部错误，
 * 不带着缺口往下走。语义检查器的诊断全部经此一处转成 CLI 诊断。
 */
export function needFix(code: string, fix: unknown): string {
  if (typeof fix !== "string" || fix.trim() === "") {
    throw new Error(`内部错误：诊断 ${code} 没有修复建议（检查器的修复建议表漏登记该码，台账 D113）`);
  }
  return fix;
}

function fromParse(file: string, d: ParseDiagnostic): CliDiagnostic {
  if (d.code !== undefined) {
    return { message: d.message, span: d.span, code: d.code, fixRecipe: d.fixRecipe ?? null };
  }
  return { message: d.message, span: d.span, code: parseErrorCode(file), fixRecipe: FIX_E0105 };
}

export function siblingPath(file: string): string | null {
  if (file.endsWith(".jni")) return `${file.slice(0, -".jni".length)}.jn`;
  if (file.endsWith(".jn")) return `${file.slice(0, -".jn".length)}.jni`;
  return null;
}

function isBlueprintFence(kind: string): boolean {
  return fenceIsBlueprint(kind);
}

export function loadFile(file: string, allowVnext: boolean): LoadedFile {
  const src = readFileSync(file, "utf8");
  const { segments, diagnostics: fenceDiags } = extractSegments(src, file);
  const segs: SegmentOutcome[] = segments.map((segment) => {
    const lexed = lex(segment.code, file);
    const parsed = parseTokens(lexed.tokens, file);
    const parseDiagnostics: CliDiagnostic[] = [
      ...lexed.diagnostics.map((d) => ({
        message: `[词法] ${d.message}`,
        span: d.span,
        code: parseErrorCode(file),
        fixRecipe: FIX_E0105,
      })),
      ...parsed.diagnostics.map((d) => fromParse(file, d)),
    ];
    const diagnostics: CliDiagnostic[] = [...parseDiagnostics];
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
    return { segment, ast: parsed.file, parseDiagnostics, diagnostics };
  });
  return { file, lines: src.split(/\r?\n/), fenceDiags, segs };
}

function fileClean(loaded: LoadedFile): boolean {
  return loaded.fenceDiags.length === 0 && loaded.segs.every((s) => !s.diagnostics.some((d) => blocksSema(d.code)));
}

/** 原 cmdFrontend 检查内核：runSema=false 等价 parse 子命令，true 等价 check；`pkgAnchor` 非空时以锚点文件全新装载包图并切换 `entry` 到目标模块（台账 D324）。 */
export function frontendRun(
  file: string,
  runSema: boolean,
  allowVnext: boolean,
  gcOpts?: GcPolicyOptions,
  pkgAnchor?: string,
): FrontendResult {
  // 每次检查开头统一复位模块级状态：进程内连续检查与逐条起新进程等价（登记表与守卫见 state_reset.ts、tools/state_guard.ts）
  resetCompilerState();
  const current = loadFile(file, allowVnext);
  const sibPath = siblingPath(file);
  const sibling = runSema && sibPath !== null && existsSync(sibPath) ? loadFile(sibPath, allowVnext) : null;
  const jniSide = file.endsWith(".jni") ? current : sibling;
  const jnSide = file.endsWith(".jn") ? current : sibling;
  const pairOk = sibling !== null && jniSide !== null && jnSide !== null && fileClean(jniSide) && fileClean(jnSide);
  const paired: MappedDiag[] = [];

  if (runSema) {
    // 语义检查阶段统一使用物理文件坐标 AST（与 package.ts:parseRawModuleFile 同源），
    // 避免第一轮（.jn / .jni）、第二轮（配对侧）与 pkg 跨文件诊断混用段内/文件两套坐标
    const currentFileAsts = current.segs.map((s) => segmentFileAst(s, file));
    const jniFileAsts = jniSide === null
      ? []
      : (jniSide === current ? currentFileAsts : jniSide.segs.map((s) => segmentFileAst(s, jniSide.file)));
    const jnFileAsts = jnSide === null
      ? []
      : (jnSide === current ? currentFileAsts : jnSide.segs.map((s) => segmentFileAst(s, jnSide.file)));
    const jniBlueprintFileAsts = jniSide !== null
      ? jniSide.segs.flatMap((s, i) => (isBlueprintFence(s.segment.fenceKind) ? [jniFileAsts[i]!] : []))
      : [];
    const localBlueprints = file.endsWith(".jn")
      ? (pairOk ? jniBlueprintFileAsts : [])
      : jniBlueprintFileAsts;
    const segInputs = current.segs.map((s, i) => ({ fenceKind: s.segment.fenceKind, ast: currentFileAsts[i]! }));
    // S1.4 / 台账 D324（设计卡 FC-5）：包/模块图与效果推导需要文件系统视角；
    // 传入 pkgAnchor 时每次仍全新 loadPackage(pkgAnchor)（零 WeakMap 串扰）并在包内按 m.path/bpPath/implPath 切换 entry 视图，未命中时回退 loadPackage(file)
    const pkg: LoadedPackage = (() => {
      if (pkgAnchor === undefined) return loadPackage(file);
      const anchored = loadPackage(pkgAnchor);
      const absTarget = resolve(file);
      const matched = anchored.modules.find(
        (m) =>
          resolve(m.path) === absTarget ||
          (m.bpPath != null && resolve(m.bpPath) === absTarget) ||
          (m.implPath != null && resolve(m.implPath) === absTarget),
      );
      return matched !== undefined ? { ...anchored, entry: matched } : loadPackage(file);
    })();
    const seen = new Set<string>();
    const linesByFile = new Map<string, readonly string[]>([[file, current.lines]]);
    if (sibling !== null) linesByFile.set(sibling.file, sibling.lines);
    const recordSemaDiag = (
      s: { readonly code: string; readonly message: string; readonly span: SourceSpan; readonly fixRecipe: unknown },
      preferredSeg: SegmentOutcome | null,
    ): void => {
      const key = `${s.code}@${resolve(s.span.file)}:${s.span.startLine}:${s.span.startCol}`;
      if (seen.has(key)) return;
      seen.add(key);
      const message = `[${s.code}] ${s.message}`;
      const fixRecipe = needFix(s.code, s.fixRecipe);
      if (resolve(s.span.file) === resolve(file) || (preferredSeg !== null && !existsSync(s.span.file))) {
        const owner = resolve(s.span.file) === resolve(file)
          ? (preferredSeg !== null
              ? findOwnerSegment(current.segs, preferredSeg, s.span.startLine)
              : (current.segs[0] !== undefined ? findOwnerSegment(current.segs, current.segs[0], s.span.startLine) : null))
          : preferredSeg;
        if (owner !== null) {
          owner.diagnostics.push({
            message,
            span: toSegmentSpan(s.span, owner.segment),
            code: s.code,
            fixRecipe,
          });
        } else {
          paired.push({
            lines: current.lines,
            diag: { message, span: s.span, code: s.code, fixRecipe },
          });
        }
      } else {
        // 跨文件落点（配对侧 / 包级 / 效果诊断）：已为文件坐标，用目标文件行渲染，走 paired 通道
        if (!linesByFile.has(s.span.file) && existsSync(s.span.file)) {
          linesByFile.set(s.span.file, readFileSync(s.span.file, "utf8").split(/\r?\n/));
        }
        paired.push({
          lines: linesByFile.get(s.span.file) ?? [],
          diag: { message, span: s.span, code: s.code, fixRecipe },
        });
      }
    };
    const checkPairedSide = (
      side: LoadedFile,
      sideAsts: readonly ModuleFile[],
      fileStem: string,
    ): void => {
      const sideSegInputs = side.segs.map((s, i) => ({ fenceKind: s.segment.fenceKind, ast: sideAsts[i]! }));
      for (let i = 0; i < side.segs.length; i++) {
        const seg = side.segs[i]!;
        if (seg.diagnostics.some((d) => blocksSema(d.code))) continue;
        const segAst = sideAsts[i]!;
        // 共用 segBlueprints（设计卡 FC-4）：.jni 测试区仅看同文件 jenny_decl，绝不暴露 .jn 私有项；.jn 侧取配对 jniBlueprintFileAsts
        const segBps = segBlueprints(side.file, sideSegInputs, segAst, jniBlueprintFileAsts);
        for (const s of checkModule(segAst, segBps, fileStem, pkg, allowVnext, gcOpts)) {
          recordSemaDiag(s, null);
        }
      }
    };
    // 台账 D226：入口导入闭包内任一依赖模块的 .jni/.jn 存在围栏/词法/解析期错误时，按目标文件路径与行号透传报错，
    // 并跳过当前入口文件的后续语义检查（避免假 E0339/E0515/E0347 级联报错），使 check 与 run 结论一致
    const depParseDiags = importedParseDiagnostics(pkg);
    for (const d of depParseDiags) {
      const key = `${d.code}@${resolve(d.span.file)}:${d.span.startLine}:${d.span.startCol}:${d.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!linesByFile.has(d.span.file) && existsSync(d.span.file)) {
        linesByFile.set(d.span.file, readFileSync(d.span.file, "utf8").split(/\r?\n/));
      }
      paired.push({
        lines: linesByFile.get(d.span.file) ?? [],
        diag: { message: d.message, span: d.span, code: d.code, fixRecipe: d.fixRecipe },
      });
    }
    const depParseBlocked = depParseDiags.some((d) => !isWarningCode(d.code));
    if (!depParseBlocked) {
      const fileStem: string = file.replace(/.*[\\/]/, "").replace(/\.(jn|jni)$/, "");
      // 循环前快照各段解析/门禁阻断状态，避免跨段归属写入的语义错误反向阻断后续段检查
      const segBlocked = current.segs.map((s) => s.diagnostics.some((d) => blocksSema(d.code)));
      for (let i = 0; i < current.segs.length; i++) {
        if (segBlocked[i]) continue;
        const seg = current.segs[i]!;
        const segAst = currentFileAsts[i]!;
        // .jni 文件：jenny_test 等非蓝图段以同文件 jenny_decl 段为可见声明域（共用 module_scope）
        const segBps = segBlueprints(file, segInputs, segAst, localBlueprints);
        for (const s of checkModule(segAst, segBps, fileStem, pkg, allowVnext, gcOpts)) {
          recordSemaDiag(s, seg);
        }
      }
      // 台账 D271 + D324（设计卡 FC-1/FC-2/FC-4）：配对单元双侧对称检查（.jn 入口检查配对 .jni 的 jenny_decl 与 jenny_test，
      // .jni 入口检查配对 .jn 的全部实现段），经唯一入口 checkPairedSide 保证 check 与 run 双侧同口径
      if (
        sibling !== null &&
        fileClean(current) &&
        sibling.fenceDiags.length === 0 &&
        sibling.segs.every((s) => s.parseDiagnostics.length === 0)
      ) {
        const sibAsts = sibling === jniSide ? jniFileAsts : jnFileAsts;
        checkPairedSide(sibling, sibAsts, fileStem);
      }
    }
    if (!depParseBlocked && jniSide !== null && fileClean(jniSide)) {
      // 台账 D77 ①：.jni 蓝图围栏内无可见性修饰符的顶层声明报 E0118（按文件级坐标去重，直检 .jni 时写入段级坐标）
      for (const seg of jniSide.segs) {
        if (!isBlueprintFence(seg.segment.fenceKind)) continue;
        for (const d of checkPrivateInBlueprint(seg.ast)) {
          const fileSp = toFileSpan(d.span, seg.segment);
          const key = `${d.code}@${resolve(fileSp.file)}:${fileSp.startLine}:${fileSp.startCol}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const diag: CliDiagnostic = {
            message: `[${d.code}] ${d.message}`,
            span: jniSide === current ? d.span : fileSp,
            code: d.code,
            fixRecipe: needFix(d.code, d.fixRecipe),
          };
          if (jniSide === current) seg.diagnostics.push(diag);
          else paired.push({ lines: jniSide.lines, diag });
        }
      }
    }
    if (!depParseBlocked && pairOk && jniSide !== null && jnSide !== null) {
      const impls = jnSide.segs.filter((s) => s.segment.fenceKind === "jn").map((s) => s.ast);
      const blueprints = jniSide.segs.filter((s) => isBlueprintFence(s.segment.fenceKind)).map((s) => s.ast);
      for (const seg of jniSide.segs) {
        if (!isBlueprintFence(seg.segment.fenceKind)) continue;
        for (const d of checkMissingImpls([seg.ast], impls)) {
          const fileSp = toFileSpan(d.span, seg.segment);
          const key = `${d.code}@${resolve(fileSp.file)}:${fileSp.startLine}:${fileSp.startCol}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const diag: CliDiagnostic = {
            message: `[${d.code}] ${d.message}`,
            span: jniSide === current ? d.span : fileSp,
            code: d.code,
            fixRecipe: needFix(d.code, d.fixRecipe),
          };
          if (jniSide === current) seg.diagnostics.push(diag);
          else paired.push({ lines: jniSide.lines, diag });
        }
      }
      if (jniSide === current) {
        for (const seg of jnSide.segs) {
          if (seg.segment.fenceKind !== "jn") continue;
          for (const d of checkMissingEnsures(seg.ast, blueprints)) {
            const fileSp = toFileSpan(d.span, seg.segment);
            const key = `${d.code}@${resolve(fileSp.file)}:${fileSp.startLine}:${fileSp.startCol}`;
            if (seen.has(key)) continue;
            seen.add(key);
            paired.push({
              lines: jnSide.lines,
              diag: {
                message: `[${d.code}] ${d.message}`,
                span: fileSp,
                code: d.code,
                fixRecipe: needFix(d.code, d.fixRecipe),
              },
            });
          }
        }
      }
    }

    // 台账 D212（退役 U1 只透传 E0112 的按码过滤）：配对文件自身在围栏 / 词法 / 语法解析期检出的诊断整体透传到 paired 通道，
    // 诊断位置标成配对文件，使 check .jn 与 check .jni 都能看到配对侧的解析期错误
    if (sibling !== null) {
      for (const fd of sibling.fenceDiags) {
        paired.push({
          lines: sibling.lines,
          diag: {
            message: `[围栏] ${fd.message}`,
            span: makeSpan(fd.file, fd.line, 1, fd.line, 1),
            code: parseErrorCode(sibling.file),
            fixRecipe: FIX_E0105,
          },
        });
      }
      for (const seg of sibling.segs) {
        for (const d of seg.parseDiagnostics) {
          paired.push({ lines: sibling.lines, diag: { ...d, span: toFileSpan(d.span, seg.segment) } });
        }
      }
    }

    // 台账 T4-M4（设计卡 FC-3）：被检文件自己配对的 `.jni` / `.jn` 同样过门禁；共享 seen 按文件坐标去重，
    // 避免与 checkPairedSide 中 checkTypeWellformed 产出的同位置 E0109 双报
    if (sibling !== null && !allowVnext && fileClean(sibling)) {
      for (const seg of sibling.segs) {
        for (const g of moduleGateDiags(seg.ast)) {
          const fileSp = toFileSpan(g.span, seg.segment);
          const key = `${g.code}@${resolve(fileSp.file)}:${fileSp.startLine}:${fileSp.startCol}`;
          if (seen.has(key)) continue;
          seen.add(key);
          paired.push({
            lines: sibling.lines,
            diag: { message: `[${g.code}] 配对文件 \`${sibling.file.replace(/.*[\\/]/, "")}\` 用了尚未放开的特性：${g.message}`, span: fileSp, code: g.code, fixRecipe: g.fixRecipe },
          });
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
  return { file, runSema, current, paired, totalDiags, warnings, errors };
}

/** 与 `node src/jenny.ts check <file>` 等价的进程内入口（工具用）。 */
export function checkFile(file: string, allowVnext: boolean, gcOpts?: GcPolicyOptions): FrontendResult {
  return frontendRun(file, true, allowVnext, gcOpts);
}

/**
 * 批量前端检查（台账 D212 去重）：一次检查同时覆盖 `.jni` 与 `.jn`（或多文件 / 目录）时，
 * 按 `(code, resolve(file), startLine, startCol, message)` 去重，保证配对透传的同一条解析期或配对诊断只报一次。
 */
export function frontendRunAll(
  files: readonly string[],
  runSema: boolean,
  allowVnext: boolean,
  gcOpts?: GcPolicyOptions,
  pkgAnchor?: string,
): FrontendResult[] {
  const seen = new Set<string>();
  // 归一化解析器文案末尾的段内/文件行号后缀与 E0109 配对/导入包装前缀（设计卡 FC-7）
  const keyOf = (code: string | null, span: SourceSpan, message: string): string => {
    const normMsg = message
      .replace(/，\d+:\d+）$/, "）")
      .replace(/^(\[E0109[^\]]*\] )(?:配对文件|导入的模块) `[^`]+` 用了尚未放开的特性：/, "$1");
    return `${code ?? ""}@${resolve(span.file)}:${span.startLine}:${span.startCol}:${normMsg}`;
  };
  return files.map((file) => {
    const r = frontendRun(file, runSema, allowVnext, gcOpts, pkgAnchor);
    const fenceDiags = r.current.fenceDiags.filter((fd) => {
      const k = keyOf(parseErrorCode(file), makeSpan(fd.file, fd.line, 1, fd.line, 1), `[围栏] ${fd.message}`);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const segs: SegmentOutcome[] = r.current.segs.map((seg) => ({
      ...seg,
      diagnostics: seg.diagnostics.filter((d) => {
        const k = keyOf(d.code, toFileSpan(d.span, seg.segment), d.message);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }),
    }));
    const paired = r.paired.filter((p) => {
      const k = keyOf(p.diag.code, p.diag.span, p.diag.message);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const totalDiags = fenceDiags.length + segs.reduce((n, o) => n + o.diagnostics.length, 0) + paired.length;
    const warnings =
      segs.reduce((n, o) => n + o.diagnostics.filter((d) => isWarningCode(d.code)).length, 0) +
      paired.filter((p) => isWarningCode(p.diag.code)).length;
    return {
      file: r.file,
      runSema: r.runSema,
      current: { ...r.current, fenceDiags, segs },
      paired,
      totalDiags,
      warnings,
      errors: totalDiags - warnings,
    };
  });
}

export function checkFiles(files: readonly string[], allowVnext: boolean, gcOpts?: GcPolicyOptions): FrontendResult[] {
  return frontendRunAll(files, true, allowVnext, gcOpts);
}
