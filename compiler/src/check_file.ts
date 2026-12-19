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
import { countNodeKinds, type ModuleFile } from "./frontend/surface_ast.ts";
import { makeSpan, type SourceSpan } from "./frontend/span.ts";
import { FIX_E0105, parseErrorCode } from "./frontend/forbid.ts";
import { coreOf } from "./core/lower.ts";
import { moduleKeyOf, NON_CHILD_KEYS, type Attribute, type FnDecl as CoreFnDecl, type ModuleFile as CoreModuleFile, type TypeAliasDecl as CoreTypeAliasDecl, type TypeExpr as CoreTypeExpr } from "./core/ast.ts";
import { collectSafeScopes, spanContains } from "./core/safe_scope.ts";
import { blocksSema, checkForbiddenTypes, checkMissingEnsures, checkMissingImpls, checkModuleReport, checkPrivateInBlueprint, checkTypeWellformed, isWarningCode, moduleGateDiags, type GcPolicyOptions, type SemaDiagnostic } from "./sema/check.ts";
import { checkGcForbidPolicy, resolveEffectiveGcPolicy } from "./verify/gc/index.ts";
import { checkSpinIfInBlueprint, pruneSpinModule } from "./sema/spin_prune.ts";
import { resolveTargetConfig, type TargetConfig, type TargetConfigOverrides } from "./sema/target_config.ts";
import { declKeyOfDecl, installNameTable, unameOfKey } from "./sema/type_names.ts";
import { resolveImplTargetType } from "./sema/type_subst.ts";
import { CAP_TAGS, type EffectReport } from "./verify/effect_inferencer.ts";
import { importedParseDiagnostics, loadPackage, pkgLabelsFor, reachableModules, type LoadedPackage } from "./module/package.ts";
import { resetCompilerState } from "./state_reset.ts";

export type { GcPolicyOptions, TargetConfig, TargetConfigOverrides };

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

export function loadFile(file: string, allowVnext: boolean, runFeatureGate = true): LoadedFile {
  const src = readFileSync(file, "utf8");
  const { segments, diagnostics: fenceDiags } = extractSegments(src, file);
  const segs: SegmentOutcome[] = segments.map((segment) => {
    // R2a / D515 根治：单次按物理文件坐标解析（消除旧 segmentFileAst 二次解析），
    // 诊断 span 统一回映至段内坐标以维持 toFileSpan 消费契约
    const off = segment.fenceKind === "jn" ? 0 : Math.max(0, segment.lineOffset - 1);
    const lexed = lex(off > 0 ? "\n".repeat(off) + segment.code : segment.code, file);
    const parsed = parseTokens(lexed.tokens, file);
    const parseDiagnostics: CliDiagnostic[] = [
      ...lexed.diagnostics.map((d) => ({
        message: `[词法] ${d.message}`,
        span: toSegmentSpan(d.span, segment),
        code: d.code ?? parseErrorCode(file),
        fixRecipe: d.fixRecipe ?? FIX_E0105,
      })),
      ...parsed.diagnostics.map((d) => {
        const mapped = fromParse(file, d);
        return { ...mapped, span: toSegmentSpan(mapped.span, segment) };
      }),
    ];
    const diagnostics: CliDiagnostic[] = [...parseDiagnostics];
    if (runFeatureGate && !allowVnext) {
      for (const g of featureGate(parsed.file)) {
        diagnostics.push({
          message: `[${g.code}] ${g.message}`,
          span: toSegmentSpan(g.span, segment),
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

/** 仅在 runFrontendCore 内部按需收集的只读上下文（不泄露至 frontendRun 返回值） */
interface FrontendCoreExtra {
  readonly pkg: LoadedPackage | null;
  readonly targetConfig: TargetConfig;
  readonly jniSide: LoadedFile | null;
  readonly jnSide: LoadedFile | null;
  readonly jniFileAsts: readonly ModuleFile[];
  readonly jnFileAsts: readonly ModuleFile[];
  readonly effectReports: readonly EffectReport[];
}

/** 原 cmdFrontend 检查内核共享实现：runSema=false 等价 parse，true 等价 check；`pkgAnchor` 非空时切换 entry 视图（台账 D324）。 */
function runFrontendCore(
  file: string,
  runSema: boolean,
  allowVnext: boolean,
  gcOpts: GcPolicyOptions | undefined,
  pkgAnchor: string | undefined,
  captureExtra: boolean,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): { readonly result: FrontendResult; readonly extra?: FrontendCoreExtra } {
  // 每次检查开头统一复位模块级状态：进程内连续检查与逐条起新进程等价（登记表与守卫见 state_reset.ts、tools/state_guard.ts）
  resetCompilerState();
  const effectiveOverrides: TargetConfigOverrides = { ...targetOverrides, ...(gcOpts ?? {}) };
  // runSema=true 时将 featureGate 推迟到 @spin if 裁剪之后，确保死分支中的 deferred 构造不误报 E0109（R19 §2.5）
  const current = loadFile(file, allowVnext, !runSema);
  const sibPath = siblingPath(file);
  const sibling = runSema && sibPath !== null && existsSync(sibPath) ? loadFile(sibPath, allowVnext, false) : null;
  const jniSide = file.endsWith(".jni") ? current : sibling;
  const jnSide = file.endsWith(".jn") ? current : sibling;
  const paired: MappedDiag[] = [];
  let capturedPkg: LoadedPackage | null = null;
  let capturedTarget: TargetConfig = resolveTargetConfig(targetPtrBytes, effectiveOverrides, undefined, true);
  let capturedJniAsts: readonly ModuleFile[] = [];
  let capturedJnAsts: readonly ModuleFile[] = [];
  const effectReports: EffectReport[] = [];

  if (runSema) {
    // R2a / D515 根治：loadFile 已按物理文件坐标单次解析，直接复用 seg.ast（零二次解析）
    const currentFileAsts = current.segs.map((s) => s.ast);
    const jniFileAsts = jniSide === null
      ? []
      : (jniSide === current ? currentFileAsts : jniSide.segs.map((s) => s.ast));
    const jnFileAsts = jnSide === null
      ? []
      : (jnSide === current ? currentFileAsts : jnSide.segs.map((s) => s.ast));
    // S1.4 / 台账 D324（设计卡 FC-5）：包/模块图与效果推导需要文件系统视角；
    // 传入 pkgAnchor 时每次仍全新 loadPackage(pkgAnchor)（零 WeakMap 串扰）并在包内按 m.path/bpPath/implPath 切换 entry 视图，未命中时回退 loadPackage(file)
    const pkg: LoadedPackage = (() => {
      if (pkgAnchor === undefined) return loadPackage(file, targetPtrBytes, effectiveOverrides);
      const anchored = loadPackage(pkgAnchor, targetPtrBytes, effectiveOverrides);
      const absTarget = resolve(file);
      const matched = anchored.modules.find(
        (m) =>
          resolve(m.path) === absTarget ||
          (m.bpPath != null && resolve(m.bpPath) === absTarget) ||
          (m.implPath != null && resolve(m.implPath) === absTarget),
      );
      return matched !== undefined ? { ...anchored, entry: matched } : loadPackage(file, targetPtrBytes, effectiveOverrides);
    })();
    capturedPkg = pkg;
    const effectiveTarget = pkg.targetConfig ?? resolveTargetConfig(targetPtrBytes, effectiveOverrides, undefined, true);
    capturedTarget = effectiveTarget;
    const effectivePtrBytes: 4 | 8 = effectiveTarget.targetPtrBytes;

    // R19 §2.1 / D515 根治：仅阻断性解析错误跳过 @spin if 校验，W* 警告绝不阻断
    if (jniSide !== null) {
      for (let i = 0; i < jniSide.segs.length; i += 1) {
        const seg = jniSide.segs[i]!;
        if (seg.parseDiagnostics.some((d) => !isWarningCode(d.code))) continue;
        const bpSpinDiags = checkSpinIfInBlueprint(jniFileAsts[i]!);
        if (bpSpinDiags.length > 0) {
          const added: CliDiagnostic[] = bpSpinDiags.map((d) => ({
            message: `[${d.code}] ${d.message}`,
            span: toSegmentSpan(d.span, seg.segment),
            code: d.code,
            fixRecipe: d.fixRecipe,
          }));
          jniSide.segs[i] = {
            ...seg,
            parseDiagnostics: [...seg.parseDiagnostics, ...added],
            diagnostics: [...seg.diagnostics, ...added],
          };
        }
      }
    }

    const jniBlueprintFileAsts = jniSide !== null
      ? jniSide.segs.flatMap((s, i) => (isBlueprintFence(s.segment.fenceKind) ? [jniFileAsts[i]!] : []))
      : [];

    // R19 §2.2 / D515 根治：仅阻断性解析错误跳过第一类 @spin if 裁剪，W* 警告绝不阻断
    const jnSpinDiagsByIndex = new Map<number, readonly SemaDiagnostic[]>();
    if (jnSide !== null) {
      for (let i = 0; i < jnSide.segs.length; i += 1) {
        const seg = jnSide.segs[i]!;
        if (seg.parseDiagnostics.some((d) => !isWarningCode(d.code))) continue;
        const pruned = pruneSpinModule(jnFileAsts[i]!, effectiveTarget, jniBlueprintFileAsts);
        if (pruned.file !== jnFileAsts[i]) {
          jnFileAsts[i] = pruned.file;
          if (jnSide === current) currentFileAsts[i] = pruned.file;
          jnSide.segs[i] = { ...seg, ast: pruned.file };
        }
        if (pruned.diagnostics.length > 0) {
          jnSpinDiagsByIndex.set(i, pruned.diagnostics);
        }
      }
    }

    // 裁剪完成后对当前文件与配对文件的存活 AST 执行 featureGate（死分支已裁剪，不误报 E0109；seg.ast 为文件坐标需回映至段内坐标）
    if (!allowVnext) {
      for (const seg of current.segs) {
        for (const g of featureGate(seg.ast)) {
          seg.diagnostics.push({
            message: `[${g.code}] ${g.message}`,
            span: toSegmentSpan(g.span, seg.segment),
            code: g.code,
            fixRecipe: g.fixRecipe,
          });
        }
      }
    }

    const pairOk = sibling !== null && jniSide !== null && jnSide !== null && fileClean(jniSide) && fileClean(jnSide);
    capturedJniAsts = jniFileAsts;
    capturedJnAsts = jnFileAsts;
    const localBlueprints = file.endsWith(".jn")
      ? (pairOk ? jniBlueprintFileAsts : [])
      : jniBlueprintFileAsts;
    const segInputs = current.segs.map((s, i) => ({ fenceKind: s.segment.fenceKind, ast: currentFileAsts[i]! }));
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
    // D498 / D499：.jni 各段（jenny_decl 与 jenny_test）的规约纯度检查推迟到两侧都查完，
    // 统一用 .jn 遍产出的完整 EffectReport 执行（无 .jn 遍时自动退回该 .jni 段自身效果集）
    let jnEffects: EffectReport | undefined;
    const deferredSpecPurity: {
      readonly run: (overrideEffects?: EffectReport) => SemaDiagnostic[];
      readonly preferredSeg: SegmentOutcome | null;
    }[] = [];
    const checkPairedSide = (
      side: LoadedFile,
      sideAsts: readonly ModuleFile[],
      fileStem: string,
    ): void => {
      const sideSegInputs = side.segs.map((s, i) => ({ fenceKind: s.segment.fenceKind, ast: sideAsts[i]! }));
      const isJni = side === jniSide;
      for (let i = 0; i < side.segs.length; i++) {
        const seg = side.segs[i]!;
        if (seg.diagnostics.some((d) => blocksSema(d.code))) continue;
        const segAst = sideAsts[i]!;
        // 共用 segBlueprints（设计卡 FC-4）：.jni 测试区仅看同文件 jenny_decl，绝不暴露 .jn 私有项；.jn 侧取配对 jniBlueprintFileAsts
        const segBps = segBlueprints(side.file, sideSegInputs, segAst, jniBlueprintFileAsts);
        const sideSpinDiags = side === jnSide ? jnSpinDiagsByIndex.get(i) : undefined;
        const rep = checkModuleReport(segAst, segBps, fileStem, pkg, allowVnext, gcOpts, effectivePtrBytes, effectiveOverrides, sideSpinDiags, isJni);
        if (side === jnSide && rep.effects !== undefined) jnEffects = rep.effects;
        if (rep.runSpecPurity !== undefined) deferredSpecPurity.push({ run: rep.runSpecPurity, preferredSeg: null });
        if (captureExtra && rep.effects !== undefined) effectReports.push(rep.effects);
        for (const s of rep.diagnostics) {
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
    const entryCanonical = pairOk && pkg.entry?.canonical?.pairClean === true ? pkg.entry.canonical : null;
    if (!depParseBlocked) {
      const fileStem: string = file.replace(/.*[\\/]/, "").replace(/\.(jn|jni)$/, "");
      if (entryCanonical !== null) {
        // R2a：配对入口模块统一走唯一权威 `CanonicalModule.core` 单遍语义检查（与依赖模块 100% 同构），
        // 独立 `jenny_test` 测试段仍只以纯 `.jni` 蓝图为域（维护 D416 隔离）
        const rep = checkModuleReport(
          entryCanonical.core as unknown as ModuleFile,
          [],
          fileStem,
          pkg,
          allowVnext,
          gcOpts,
          effectivePtrBytes,
          effectiveOverrides,
          pkg.entry?.spinDiags,
          false,
        );
        if (rep.effects !== undefined) jnEffects = rep.effects;
        if (captureExtra && rep.effects !== undefined) effectReports.push(rep.effects);
        for (const s of rep.diagnostics) {
          recordSemaDiag(s, null);
        }
        // 配对 `.jni` 的 `jenny_test` 段单向以纯 `.jni` `bpFile` 为可见蓝图检查，规约纯度复用主遍效果集
        const bpSurfaceForTest = pkg.entry?.bpFile != null ? [pkg.entry.bpFile] : jniBlueprintFileAsts;
        for (const testAst of entryCanonical.testSegs) {
          const tRep = checkModuleReport(
            testAst,
            bpSurfaceForTest,
            fileStem,
            pkg,
            allowVnext,
            gcOpts,
            effectivePtrBytes,
            effectiveOverrides,
            undefined,
            true,
          );
          if (tRep.runSpecPurity !== undefined) deferredSpecPurity.push({ run: tRep.runSpecPurity, preferredSeg: null });
          if (captureExtra && tRep.effects !== undefined) effectReports.push(tRep.effects);
          for (const s of tRep.diagnostics) {
            recordSemaDiag(s, null);
          }
        }
        for (const item of deferredSpecPurity) {
          for (const s of item.run(jnEffects)) {
            recordSemaDiag(s, item.preferredSeg);
          }
        }
        // 保留双侧原始声明头的词法/类型良构/GC forbid 诊断（`.jn` 配对函数头已被 `.jni` 取代进 CanonicalModule，经 seen 按文件坐标去重）
        const resolvedGcPol = resolveEffectiveGcPolicy(pkg, gcOpts);
        const rawSourceOrder = current === jnSide ? [...jnFileAsts, ...jniBlueprintFileAsts] : [...jniBlueprintFileAsts, ...jnFileAsts];
        for (const rawAst of rawSourceOrder) {
          for (const d of checkForbiddenTypes(rawAst)) recordSemaDiag(d, null);
          for (const d of checkTypeWellformed(coreOf(rawAst), allowVnext)) recordSemaDiag(d, null);
          for (const d of checkGcForbidPolicy(coreOf(rawAst), [], pkg, resolvedGcPol)) recordSemaDiag(d, null);
        }
      } else {
        const currentIsJni = current === jniSide;
        // 循环前快照各段解析/门禁阻断状态，避免跨段归属写入的语义错误反向阻断后续段检查
        const segBlocked = current.segs.map((s) => s.diagnostics.some((d) => blocksSema(d.code)));
        for (let i = 0; i < current.segs.length; i++) {
          if (segBlocked[i]) continue;
          const seg = current.segs[i]!;
          const segAst = currentFileAsts[i]!;
          // .jni 文件：jenny_test 等非蓝图段以同文件 jenny_decl 段为可见声明域（共用 module_scope）
          const segBps = segBlueprints(file, segInputs, segAst, localBlueprints);
          const curSpinDiags = current === jnSide ? jnSpinDiagsByIndex.get(i) : undefined;
          const rep = checkModuleReport(segAst, segBps, fileStem, pkg, allowVnext, gcOpts, effectivePtrBytes, effectiveOverrides, curSpinDiags, currentIsJni);
          if (current === jnSide && rep.effects !== undefined) jnEffects = rep.effects;
          if (rep.runSpecPurity !== undefined) deferredSpecPurity.push({ run: rep.runSpecPurity, preferredSeg: seg });
          if (captureExtra && rep.effects !== undefined) effectReports.push(rep.effects);
          for (const s of rep.diagnostics) {
            recordSemaDiag(s, seg);
          }
        }
        // 台账 D271 + D324 + D515 根治：仅阻断性解析错误阻断配对侧检查，W* 警告绝不阻断
        if (
          sibling !== null &&
          fileClean(current) &&
          sibling.fenceDiags.length === 0 &&
          sibling.segs.every((s) => !s.parseDiagnostics.some((d) => !isWarningCode(d.code)))
        ) {
          const sibAsts = sibling === jniSide ? jniFileAsts : jnFileAsts;
          checkPairedSide(sibling, sibAsts, fileStem);
        }
        // 两侧均已检查完毕：用 .jn 遍产出的完整效果集统一补跑全部 .jni 段（jenny_decl 与 jenny_test）的 E0801 纯度检查
        for (const item of deferredSpecPurity) {
          for (const s of item.run(jnEffects)) {
            recordSemaDiag(s, item.preferredSeg);
          }
        }
      }
    }
    if (!depParseBlocked && jniSide !== null && fileClean(jniSide)) {
      // 台账 D77 ①：.jni 蓝图围栏内无可见性修饰符的顶层声明报 E0118（seg.ast 已是物理文件坐标）
      for (const seg of jniSide.segs) {
        if (!isBlueprintFence(seg.segment.fenceKind)) continue;
        for (const d of checkPrivateInBlueprint(seg.ast)) {
          const fileSp = d.span;
          const key = `${d.code}@${resolve(fileSp.file)}:${fileSp.startLine}:${fileSp.startCol}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const diag: CliDiagnostic = {
            message: `[${d.code}] ${d.message}`,
            span: jniSide === current ? toSegmentSpan(fileSp, seg.segment) : fileSp,
            code: d.code,
            fixRecipe: needFix(d.code, d.fixRecipe),
          };
          if (jniSide === current) seg.diagnostics.push(diag);
          else paired.push({ lines: jniSide.lines, diag });
        }
      }
    }
    if (!depParseBlocked && pairOk && jniSide !== null && jnSide !== null) {
      // 补充 3 ①：E0104 缺体检查必须基于原始未毒化的 `.jni`/`.jn` AST，绝不读毒化后的 CanonicalModule（防 E0114 叠报假 E0104）；
      // 当 entryCanonical 就绪时使用 Phase 1/2c 已定戳的 `pkg.entry.bpFile`/`implFile`，确保跨模块别名与限定类型经 declKey 精确配对
      const extraCores = pkg !== null ? pkg.modules.map((m) => coreOf(m.file)) : [];
      if (entryCanonical !== null && pkg.entry?.bpFile != null && pkg.entry?.implFile != null) {
        for (const d of checkMissingImpls([pkg.entry.bpFile], [pkg.entry.implFile], extraCores, entryCanonical.bpErroredTypes)) {
          const fileSp = d.span;
          const key = `${d.code}@${resolve(fileSp.file)}:${fileSp.startLine}:${fileSp.startCol}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const ownerSeg = jniSide === current && current.segs[0] !== undefined
            ? findOwnerSegment(current.segs, current.segs[0], fileSp.startLine)
            : null;
          const diag: CliDiagnostic = {
            message: `[${d.code}] ${d.message}`,
            span: ownerSeg !== null ? toSegmentSpan(fileSp, ownerSeg.segment) : fileSp,
            code: d.code,
            fixRecipe: needFix(d.code, d.fixRecipe),
          };
          if (ownerSeg !== null) ownerSeg.diagnostics.push(diag);
          else paired.push({ lines: jniSide.lines, diag });
        }
      } else {
        const impls = jnSide.segs.flatMap((s, i) => (s.segment.fenceKind === "jn" ? [jnFileAsts[i]!] : []));
        const blueprints = jniSide.segs.flatMap((s, i) => (isBlueprintFence(s.segment.fenceKind) ? [jniFileAsts[i]!] : []));
        for (let i = 0; i < jniSide.segs.length; i += 1) {
          const seg = jniSide.segs[i]!;
          if (!isBlueprintFence(seg.segment.fenceKind)) continue;
          for (const d of checkMissingImpls([jniFileAsts[i]!], impls, extraCores)) {
            const fileSp = d.span;
            const key = `${d.code}@${resolve(fileSp.file)}:${fileSp.startLine}:${fileSp.startCol}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const diag: CliDiagnostic = {
              message: `[${d.code}] ${d.message}`,
              span: jniSide === current ? toSegmentSpan(fileSp, seg.segment) : fileSp,
              code: d.code,
              fixRecipe: needFix(d.code, d.fixRecipe),
            };
            if (jniSide === current) seg.diagnostics.push(diag);
            else paired.push({ lines: jniSide.lines, diag });
          }
        }
        if (jniSide === current) {
          for (let i = 0; i < jnSide.segs.length; i += 1) {
            const seg = jnSide.segs[i]!;
            if (seg.segment.fenceKind !== "jn") continue;
            for (const d of checkMissingEnsures(jnFileAsts[i]!, blueprints, extraCores)) {
              const fileSp = d.span;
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

    // 台账 T4-M4（设计卡 FC-3）：被检文件自己配对的 `.jni` / `.jn` 同样过门禁；seg.ast 已是物理文件坐标
    if (sibling !== null && !allowVnext && fileClean(sibling)) {
      for (const seg of sibling.segs) {
        for (const g of moduleGateDiags(seg.ast)) {
          const fileSp = g.span;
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
  const result: FrontendResult = { file, runSema, current, paired, totalDiags, warnings, errors };
  if (!captureExtra) return { result };
  return {
    result,
    extra: {
      pkg: capturedPkg,
      targetConfig: capturedTarget,
      jniSide,
      jnSide,
      jniFileAsts: capturedJniAsts,
      jnFileAsts: capturedJnAsts,
      effectReports,
    },
  };
}

/** 原 cmdFrontend 检查内核：runSema=false 等价 parse 子命令，true 等价 check；`pkgAnchor` 非空时以锚点文件全新装载包图并切换 `entry` 到目标模块（台账 D324）。 */
export function frontendRun(
  file: string,
  runSema: boolean,
  allowVnext: boolean,
  gcOpts?: GcPolicyOptions,
  pkgAnchor?: string,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): FrontendResult {
  return runFrontendCore(file, runSema, allowVnext, gcOpts, pkgAnchor, false, targetPtrBytes, targetOverrides).result;
}

/** 与 `node src/jenny.ts check <file>` 等价的进程内入口（工具用）。 */
export function checkFile(
  file: string,
  allowVnext: boolean,
  gcOpts?: GcPolicyOptions,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): FrontendResult {
  return frontendRun(file, true, allowVnext, gcOpts, undefined, targetPtrBytes, targetOverrides);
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
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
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
    const r = frontendRun(file, runSema, allowVnext, gcOpts, pkgAnchor, targetPtrBytes, targetOverrides);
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

export function checkFiles(
  files: readonly string[],
  allowVnext: boolean,
  gcOpts?: GcPolicyOptions,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): FrontendResult[] {
  return frontendRunAll(files, true, allowVnext, gcOpts, undefined, targetPtrBytes, targetOverrides);
}

/**
 * 为 C99 后端准备已解析、已定型的纯 Core AST 模块集合（严守 E43 规则 7：前端解析/包加载/检查统一留在入口侧）。
 * 入口文件与其配对文件（.jni/.jn）及导入闭包内全部可达模块均按指定 targetPtrBytes 跑完前端检查，
 * 并安装一致的唯一名表后交由 src/backend/c99/ 纯消费。
 */
export interface CheckedCoreProgram {
  readonly entryFile: string;
  readonly checks: readonly FrontendResult[];
  readonly totalErrors: number;
  readonly pkg: LoadedPackage | null;
  readonly coreFiles: readonly CoreModuleFile[];
  /** 全量蓝图文件集合（入口 + 依赖模块，用于契约织入与 .jni -> .h 防火墙） */
  readonly blueprintFiles: readonly CoreModuleFile[];
  /** 仅入口模块配对蓝图集合（tests 模式仅执行入口模块测试，不串跑依赖测试） */
  readonly entryBlueprintFiles: readonly CoreModuleFile[];
  readonly targetPtrBytes: 4 | 8;
  readonly targetConfig: TargetConfig;
}

export function prepareCheckedCoreProgram(
  entryFile: string,
  opts: {
    readonly allowVnext?: boolean;
    readonly gcOpts?: GcPolicyOptions;
    readonly targetPtrBytes?: 4 | 8;
    readonly targetOverrides?: TargetConfigOverrides;
  } = {},
): CheckedCoreProgram {
  const allowVnext = opts.allowVnext ?? false;
  const targetPtrBytes: 4 | 8 = opts.targetPtrBytes ?? 8;
  const { result: entryResult, extra } = runFrontendCore(
    entryFile,
    true,
    allowVnext,
    opts.gcOpts,
    undefined,
    true,
    targetPtrBytes,
    opts.targetOverrides,
  );
  const pkg = extra?.pkg ?? null;
  const targetConfig = extra?.targetConfig ?? resolveTargetConfig(targetPtrBytes, { ...opts.targetOverrides, ...(opts.gcOpts ?? {}) }, undefined, true);
  const effectivePtrBytes: 4 | 8 = targetConfig.targetPtrBytes;
  const checks: FrontendResult[] = [entryResult];
  const coreFiles: CoreModuleFile[] = [];
  const blueprintFiles: CoreModuleFile[] = [];
  const entryBlueprintFiles: CoreModuleFile[] = [];
  const seenCores = new Set<CoreModuleFile>();
  const pushCore = (c: CoreModuleFile, isBp: boolean, isEntryBp = false): void => {
    if (seenCores.has(c)) return;
    seenCores.add(c);
    coreFiles.push(c);
    if (isBp) blueprintFiles.push(c);
    if (isEntryBp) entryBlueprintFiles.push(c);
  };

  // R2a（设计卡 FC-13 / 补充 4）：配对模块只将唯一权威 `canonical.core` 推入 `coreFiles`（绝不入 `blueprintFiles`，
  // 防止 C99/FV `bpSet.has(f)` 跳过发射或双份契约合取），独立 `testSegs` 推入 `blueprintFiles` / `entryBlueprintFiles`；
  // 纯 `.jni` 无实现模块与单文件模块维持原分组
  const pushModuleCores = (extraData: FrontendCoreExtra, isEntry: boolean): void => {
    const entryMod = extraData.pkg?.entry ?? null;
    const pairReady =
      entryMod?.canonical !== undefined &&
      entryMod.canonical.pairClean &&
      entryMod.implFile !== null &&
      extraData.jniSide !== null &&
      extraData.jnSide !== null &&
      fileClean(extraData.jniSide) &&
      fileClean(extraData.jnSide);
    if (pairReady && entryMod?.canonical !== undefined) {
      pushCore(entryMod.canonical.core, false, false);
      for (const tSeg of entryMod.canonical.testSegs) {
        pushCore(coreOf(tSeg), true, isEntry);
      }
      return;
    }
    for (const ast of extraData.jnFileAsts) pushCore(coreOf(ast), false, false);
    if (extraData.jniSide !== null) {
      for (let i = 0; i < extraData.jniSide.segs.length; i += 1) {
        const ast = extraData.jniFileAsts[i];
        if (ast === undefined) continue;
        pushCore(coreOf(ast), true, isEntry);
      }
    }
  };

  if (extra !== undefined) {
    pushModuleCores(extra, true);
    if (pkg !== null) {
      for (const m of reachableModules(pkg)) {
        if (m === pkg.entry) continue;
        const depTarget = m.implPath ?? m.path;
        const depRes = runFrontendCore(depTarget, true, allowVnext, opts.gcOpts, entryFile, true, effectivePtrBytes, opts.targetOverrides);
        checks.push(depRes.result);
        if (depRes.extra !== undefined) {
          pushModuleCores(depRes.extra, false);
        }
      }
    }
  }
  if (coreFiles.length > 0) {
    installNameTable(coreFiles, [], pkg !== null ? pkgLabelsFor(pkg) : undefined);
  }
  const totalErrors = checks.reduce((n, r) => n + r.errors, 0);
  return {
    entryFile,
    checks,
    totalErrors,
    pkg,
    coreFiles,
    blueprintFiles,
    entryBlueprintFiles,
    targetPtrBytes: effectivePtrBytes,
    targetConfig,
  };
}

// ============================================================================
// 只读静态摘要导出（轨 B 切片 B：供 tools/std_test.ts 的 C1 与 M3 进程内单一真值源消费）
// ============================================================================

/** Wave 1A 纯计算默认禁止的六项宿主/非安全能力标签（交接单 §1.1 第 2 条；Lock 仅记入 inferredEffects 不拦截） */
export const DISALLOWED_GATE_EFFECTS: ReadonlySet<string> = new Set([
  "IO",
  "FileSystem",
  "Net",
  "Env",
  "Process",
  "Unsafe",
]);

const PURE_SCALAR_OR_VIEW_NAMES: ReadonlySet<string> = new Set([
  "i8",
  "i16",
  "i32",
  "i64",
  "isize",
  "u8",
  "u16",
  "u32",
  "u64",
  "usize",
  "f32",
  "f64",
  "bool",
  "char",
  "void",
  "str",
  "literal",
]);

export interface StaticSummaryOptions {
  readonly allowVnext?: boolean;
  /** 默认 `{ gcPolicy: "forbid" }` */
  readonly gcOpts?: GcPolicyOptions;
  /** 允许通过 C1 效果门禁的能力集合，默认空集（Wave 1A 纯计算模块零宿主效果） */
  readonly allowedEffects?: readonly string[];
  readonly pkgAnchor?: string;
}

export interface SafeSiteSummary {
  readonly kind: "fn" | "stmt";
  readonly file: string;
  readonly line: number;
  readonly col: number;
  readonly reason: string;
}

export interface UnsafeSiteSummary {
  readonly position: string;
  readonly file: string;
  readonly line: number;
  readonly col: number;
}

export interface FnSignatureSummary {
  /** 自由函数名（如 `sum_to`）或 `impl` 方法名（如 `Calc.add_alloc`） */
  readonly name: string;
  /** 全部形参只读且形参/返回类型仅含标量或只读视图（用于 PERF_ALLOC_IN_PURE_VIEW） */
  readonly pureView: boolean;
}

export interface ModuleStaticSummary {
  readonly file: string;
  readonly jniPath: string | null;
  readonly jnPath: string | null;
  readonly frontend: FrontendResult;
  readonly errors: number;
  readonly warnings: number;
  readonly diagCodes: readonly string[];
  readonly gcForbidOk: boolean;
  /** 目标模块（pkg.entry）推导出的全部能力标签（排序去重） */
  readonly inferredEffects: readonly string[];
  /** `inferredEffects ∩ DISALLOWED_GATE_EFFECTS \ allowedEffects`（排序去重） */
  readonly disallowedEffects: readonly string[];
  readonly safeSites: readonly SafeSiteSummary[];
  readonly unsafeSites: readonly UnsafeSiteSummary[];
  readonly jniDeclLoc: number;
  readonly jnLoc: number;
  readonly jniDeclAstNodes: number;
  readonly jnAstNodes: number;
  readonly implBloatRatio: number | null;
  readonly fnSignatures: readonly FnSignatureSummary[];
}

function cmpCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 统计源码有效行数：剥离单行 // 与可嵌套块注释 /* ... *\/（保护字符串与字符字面量）后统计非空白行 */
function countEffectiveLoc(code: string): number {
  let blockDepth = 0;
  let inString = false;
  let inChar = false;
  let escaped = false;
  let lineHasCode = false;
  let count = 0;
  const len = code.length;
  for (let i = 0; i < len; i += 1) {
    const ch = code[i]!;
    const next = i + 1 < len ? code[i + 1]! : "";
    if (ch === "\n") {
      if (lineHasCode) count += 1;
      lineHasCode = false;
      inString = false;
      inChar = false;
      escaped = false;
      continue;
    }
    if (blockDepth > 0) {
      if (ch === "/" && next === "*") {
        blockDepth += 1;
        i += 1;
      } else if (ch === "*" && next === "/") {
        blockDepth -= 1;
        i += 1;
      }
      continue;
    }
    if (inString) {
      lineHasCode = true;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (inChar) {
      lineHasCode = true;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "'") inChar = false;
      continue;
    }
    if (ch === "/" && next === "/") {
      // 跳过行尾注释直至换行
      while (i + 1 < len && code[i + 1] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      blockDepth = 1;
      i += 1;
      continue;
    }
    if (ch === "\"") {
      inString = true;
      lineHasCode = true;
      continue;
    }
    if (ch === "'") {
      inChar = true;
      lineHasCode = true;
      continue;
    }
    if (ch !== " " && ch !== "\t" && ch !== "\r") {
      lineHasCode = true;
    }
  }
  if (lineHasCode) count += 1;
  return count;
}

function sumAstNodes(ast: ModuleFile): number {
  let total = 0;
  for (const n of countNodeKinds(ast).values()) total += n;
  return total;
}

/** 递归扫描 AST 中所有 Attribute(name === "unsafe") 位点（覆盖全部声明、成员与 AnnotatedStmt） */
function collectUnsafeAttrSites(root: unknown, out: UnsafeSiteSummary[]): void {
  const seen = new Set<object>();
  const record = (a: Attribute, position: string): void => {
    if (a.name === "unsafe") {
      out.push({
        position,
        file: a.span.file,
        line: a.span.startLine,
        col: a.span.startCol,
      });
    }
  };
  const walk = (v: unknown): void => {
    if (v === null || v === undefined || typeof v !== "object") return;
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
      return;
    }
    const rec = v as Record<string, unknown>;
    const kind = typeof rec.kind === "string" ? rec.kind : "Node";
    if (kind === "AnnotatedStmt" && rec.attr && typeof rec.attr === "object") {
      record(rec.attr as Attribute, "Stmt");
    }
    if (Array.isArray(rec.attrs)) {
      for (const a of rec.attrs) {
        if (a && typeof a === "object" && (a as { kind?: unknown }).kind === "Attribute") {
          record(a as Attribute, kind);
        }
      }
    }
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k) || k === "attrs" || (kind === "AnnotatedStmt" && k === "attr")) continue;
      walk(val);
    }
  };
  walk(root);
}

function isPureViewType(t: CoreTypeExpr): boolean {
  switch (t.kind) {
    case "TypeName": {
      if (t.segArgs.some((args) => args.length > 0)) return false;
      const last = t.path[t.path.length - 1] ?? "";
      return PURE_SCALAR_OR_VIEW_NAMES.has(last);
    }
    case "TypeSlice":
      return t.mutable !== true && isPureViewType(t.elem);
    case "TypeNullable":
      return isPureViewType(t.inner);
    case "TypeTuple":
      return t.items.every((item) => isPureViewType(item));
    case "TypeResult":
      return isPureViewType(t.ok);
    case "TypeRef":
    case "TypeArray":
    case "TypeDyn":
    case "TypeFn":
    case "TypeConstArg":
      return false;
  }
}

function isPureViewFn(fn: CoreFnDecl, receiverType: CoreTypeExpr | null): boolean {
  if (fn.variadic !== null) return false;
  for (const p of fn.params) {
    if (p.mode !== null) return false;
    if (p.isSelf) {
      if (receiverType === null || !isPureViewType(receiverType)) return false;
      continue;
    }
    if (p.type === null || !isPureViewType(p.type)) return false;
  }
  if (fn.ret !== null && !isPureViewType(fn.ret.type)) return false;
  return true;
}

function collectFnSignatures(cores: readonly CoreModuleFile[]): FnSignatureSummary[] {
  const byName = new Map<string, boolean>();
  const record = (name: string, pureView: boolean): void => {
    const prev = byName.get(name);
    byName.set(name, prev === undefined ? pureView : (prev && pureView));
  };
  const typeAliases = new Map<string, CoreTypeAliasDecl>();
  for (const core of cores) {
    const mk = moduleKeyOf(core);
    for (const it of core.items) {
      if (it.kind === "TypeAliasDecl" && it.targets.length === 1) {
        typeAliases.set(unameOfKey(declKeyOfDecl(mk, it.name)), it);
        if (!typeAliases.has(it.name)) typeAliases.set(it.name, it);
      }
    }
  }
  for (const core of cores) {
    for (const it of core.items) {
      if (it.kind === "FnDecl") {
        record(it.name, isPureViewFn(it, null));
      } else if (it.kind === "ImplDecl") {
        // D396 / FC-21：经唯一入口 resolveImplTargetType 展开别名后再记录摘要键与 isPureViewFn
        const ownerTy = resolveImplTargetType(it, typeAliases);
        const ownerName =
          ownerTy.kind === "TypeName"
            ? (ownerTy.path[ownerTy.path.length - 1] ?? "")
            : "";
        if (ownerName === "") continue;
        for (const m of it.members) {
          if (m.kind === "FnDecl") {
            record(`${ownerName}.${m.name}`, isPureViewFn(m, ownerTy));
          }
        }
      }
    }
  }
  return [...byName.entries()]
    .sort(([a], [b]) => cmpCodePoint(a, b))
    .map(([name, pureView]) => ({ name, pureView }));
}

function collectTargetEffects(pkg: LoadedPackage | null, reports: readonly EffectReport[]): string[] {
  if (pkg === null || pkg.entry === null || reports.length === 0) return [];
  const entryCore = coreOf(pkg.entry.file);
  const targetFns = new Set<CoreFnDecl>();
  const targetTypeKeys = new Set<string>();
  const modKey = moduleKeyOf(entryCore);
  for (const it of entryCore.items) {
    if (it.kind === "FnDecl") {
      targetFns.add(it);
    } else if (it.kind === "ImplDecl" || it.kind === "TraitDecl") {
      for (const m of it.members) {
        if (m.kind === "FnDecl") targetFns.add(m);
      }
    } else if (it.kind === "StructDecl" || it.kind === "EnumDecl") {
      targetTypeKeys.add(declKeyOfDecl(modKey, it.name));
    }
  }
  const caps = new Set<string>();
  for (const rep of reports) {
    for (const fn of targetFns) {
      const s = rep.sets.get(fn);
      if (s === undefined) continue;
      for (const tag of s) {
        if (CAP_TAGS.has(tag)) caps.add(tag);
      }
    }
    for (const tk of targetTypeKeys) {
      const ts = rep.typeDropEff.get(tk);
      if (ts === undefined) continue;
      for (const tag of ts) {
        if (CAP_TAGS.has(tag)) caps.add(tag);
      }
    }
  }
  return [...caps].sort(cmpCodePoint);
}

/**
 * 只读静态摘要提取入口（零副作用、零模块级可变状态、入口经 runFrontendCore 复位编译器状态）。
 * 一次检查同时返回：配对诊断与 --gc-policy=forbid 结果、目标模块推导效果、@safe/@unsafe 位点、
 * 有效 LOC / countNodeKinds AST 节点数与函数纯视图签名摘要。
 */
export function inspectModuleStaticSummary(
  filePath: string,
  opts: StaticSummaryOptions = {},
): ModuleStaticSummary {
  const allowVnext = opts.allowVnext ?? false;
  const gcOpts: GcPolicyOptions = opts.gcOpts ?? { gcPolicy: "forbid" };
  const { result: frontend, extra } = runFrontendCore(filePath, true, allowVnext, gcOpts, opts.pkgAnchor, true);

  const diagCodes: string[] = [];
  const e0112Spans: SourceSpan[] = [];
  for (const _fd of frontend.current.fenceDiags) {
    diagCodes.push(parseErrorCode(frontend.file));
  }
  for (const seg of frontend.current.segs) {
    for (const d of seg.diagnostics) {
      if (d.code !== null) {
        diagCodes.push(d.code);
        if (d.code.startsWith("E0112")) e0112Spans.push(toFileSpan(d.span, seg.segment));
      }
    }
  }
  for (const p of frontend.paired) {
    if (p.diag.code !== null) {
      diagCodes.push(p.diag.code);
      if (p.diag.code.startsWith("E0112")) e0112Spans.push(p.diag.span);
    }
  }
  const gcForbidOk = !diagCodes.some((c) => c.startsWith("E0520"));

  const jniSide = extra?.jniSide ?? null;
  const jnSide = extra?.jnSide ?? null;
  const jniFileAsts = extra?.jniFileAsts ?? [];
  const jnFileAsts = extra?.jnFileAsts ?? [];

  const inferredEffects = collectTargetEffects(extra?.pkg ?? null, extra?.effectReports ?? []);
  const allowedSet = new Set(opts.allowedEffects ?? []);
  const disallowedEffects = inferredEffects
    .filter((tag) => DISALLOWED_GATE_EFFECTS.has(tag) && !allowedSet.has(tag))
    .sort(cmpCodePoint);

  // @safe 位点：复用 core/safe_scope.ts collectSafeScopes，并过滤已被 E0112 拒绝的非法 @safe
  const rawSafe: SafeSiteSummary[] = [];
  const safeSeen = new Set<string>();
  const allFileAsts: readonly ModuleFile[] = [...jniFileAsts, ...jnFileAsts];
  for (const ast of allFileAsts) {
    const core = coreOf(ast);
    for (const sc of collectSafeScopes(core, true)) {
      if (e0112Spans.some((es) => spanContains(es, sc.attrSpan) || spanContains(sc.attrSpan, es))) continue;
      const key = `${resolve(sc.attrSpan.file)}:${sc.attrSpan.startLine}:${sc.attrSpan.startCol}`;
      if (safeSeen.has(key)) continue;
      safeSeen.add(key);
      rawSafe.push({
        kind: sc.kind,
        file: sc.attrSpan.file,
        line: sc.attrSpan.startLine,
        col: sc.attrSpan.startCol,
        reason: sc.reason,
      });
    }
  }
  rawSafe.sort(
    (a, b) =>
      cmpCodePoint(resolve(a.file), resolve(b.file)) ||
      a.line - b.line ||
      a.col - b.col,
  );

  // @unsafe 位点：全 AST 扫描所有 Attribute(name === "unsafe")（工具层纵深防线）
  const rawUnsafeAll: UnsafeSiteSummary[] = [];
  for (const ast of allFileAsts) collectUnsafeAttrSites(ast, rawUnsafeAll);
  const unsafeSeen = new Set<string>();
  const unsafeSites: UnsafeSiteSummary[] = [];
  for (const u of rawUnsafeAll) {
    const key = `${resolve(u.file)}:${u.line}:${u.col}`;
    if (unsafeSeen.has(key)) continue;
    unsafeSeen.add(key);
    unsafeSites.push(u);
  }
  unsafeSites.sort(
    (a, b) =>
      cmpCodePoint(resolve(a.file), resolve(b.file)) ||
      a.line - b.line ||
      a.col - b.col,
  );

  // 有效 LOC 与 AST 节点计数（.jni 仅计 jenny_decl 声明段，.jn 计全部实现段）
  let jniDeclLoc = 0;
  let jniDeclAstNodes = 0;
  const sigCores: CoreModuleFile[] = [];
  if (jniSide !== null) {
    for (let i = 0; i < jniSide.segs.length; i += 1) {
      const seg = jniSide.segs[i]!;
      if (!isBlueprintFence(seg.segment.fenceKind)) continue;
      jniDeclLoc += countEffectiveLoc(seg.segment.code);
      jniDeclAstNodes += sumAstNodes(seg.ast);
      const fileAst = jniFileAsts[i];
      if (fileAst !== undefined) sigCores.push(coreOf(fileAst));
    }
  }
  let jnLoc = 0;
  let jnAstNodes = 0;
  if (jnSide !== null) {
    for (let i = 0; i < jnSide.segs.length; i += 1) {
      const seg = jnSide.segs[i]!;
      if (seg.segment.fenceKind !== "jn") continue;
      jnLoc += countEffectiveLoc(seg.segment.code);
      jnAstNodes += sumAstNodes(seg.ast);
      const fileAst = jnFileAsts[i];
      if (fileAst !== undefined) sigCores.push(coreOf(fileAst));
    }
  }
  const implBloatRatio = jniDeclLoc > 0 ? jnLoc / jniDeclLoc : null;
  const fnSignatures = collectFnSignatures(sigCores);

  return {
    file: frontend.file,
    jniPath: jniSide !== null ? jniSide.file : null,
    jnPath: jnSide !== null ? jnSide.file : null,
    frontend,
    errors: frontend.errors,
    warnings: frontend.warnings,
    diagCodes,
    gcForbidOk,
    inferredEffects,
    disallowedEffects,
    safeSites: rawSafe,
    unsafeSites,
    jniDeclLoc,
    jnLoc,
    jniDeclAstNodes,
    jnAstNodes,
    implBloatRatio,
    fnSignatures,
  };
}
