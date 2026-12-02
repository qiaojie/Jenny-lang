// ============================================================================
// fence_extractor —— .jni 文学化蓝图围栏代码段提取（C1.2）
//
// 依据：MVP surface/02 §2（.jni 双区规范：```jenny_decl 声明区 + ```jenny_test
// 验收区，向下兼容单块 ```jenny）与 next/00 §1.1（双平面公理）。
//
// 输出保持物理行号映射：代码段第 1 行 = 原文件第 lineOffset 行（1-based），
// 供 lexer/parser 的 SourceSpan 直接锚定回 .jni 原文。
//
// 防御点：CRLF/LF 混合、围栏信息串大小写、四（及以上）反引号围栏内嵌套
// 三反引号（闭合围栏长度必须 >= 开启长度）、未闭合围栏（报诊断不崩溃）、
// .jn 文件无围栏直接整块作为代码段。
// ============================================================================

export type FenceKind = "jenny_decl" | "jenny_test" | "jenny" | "jn";

export interface CodeSegment {
  readonly code: string; // 围栏内代码原文（行尾统一为 \n）
  readonly lineOffset: number; // code 第 1 行对应原文件的行号（1-based）
  readonly fenceKind: FenceKind;
  readonly fenceLine: number; // 围栏开启行行号（jn 整块时为 1）
  /** 信息串含 fragment（```jenny fragment）：依赖上下文、不可独立解析的片段（2026-10-25 1C，审计 🟡-5） */
  readonly fragment?: boolean;
  /** S2.8-1：围栏属性 expect=CODE[,CODE] 或 expect=-（空数组表零诊断） */
  readonly expect?: readonly string[];
  /** S2.8-1：围栏属性 skip=m6（M6 门禁段，spec_audit 仅检解析与 E0109） */
  readonly skip?: string;
  /** S2.8-1：未识别、重复或格式非法的围栏属性令牌（设计卡 FC-1，供 spec_audit 失败关闭报 D3） */
  readonly unknownAttrs?: readonly string[];
}

export interface FenceOpenMatch {
  readonly ticks: number;
  readonly info: string;
  readonly fragment: boolean;
  readonly expect?: readonly string[];
  readonly skip?: string;
  readonly unknownAttrs?: readonly string[];
}

export interface FenceDiagnostic {
  readonly message: string;
  readonly file: string;
  readonly line: number; // 1-based
}

export interface ExtractResult {
  readonly segments: readonly CodeSegment[];
  readonly diagnostics: readonly FenceDiagnostic[];
}

const JENNY_FENCES: Readonly<Record<string, FenceKind>> = {
  jenny_decl: "jenny_decl",
  jenny_test: "jenny_test",
  jenny: "jenny", // 兼容单块（向下兼容，surface/02 §2）
};

/** 蓝图段：jenny_decl / jenny（契约与公共声明）；jenny_test 等非蓝图段不进入声明域 */
export function isBlueprintFence(kind: string): boolean {
  return kind === "jenny_decl" || kind === "jenny";
}

const FENCE_OPEN_RE = /^\s*(`{3,})\s*([A-Za-z0-9_+-]*)(?:\s+([^`]+?))?\s*$/;
const FENCE_CLOSE_RE = /^\s*(`{3,})\s*$/;
const EXPECT_CODE_RE = /^[EW]\d{4}(?:_[A-Z0-9_]+)?$/;

/** 围栏开启行：` ```jenny_decl ` / ```` ````java ```` / ` ```jenny expect=E0322 ` 等（单一真值源，context_packer 复用） */
export function matchFenceOpen(line: string): FenceOpenMatch | null {
  const m = FENCE_OPEN_RE.exec(line);
  if (!m) return null;
  const ticks = m[1].length;
  const info = m[2].toLowerCase();
  const rest = (m[3] ?? "").trim();
  if (rest === "") return { ticks, info, fragment: false };

  // 非 Jenny 围栏不解析 Jenny 专属属性，仅保持 fragment 兼容字段为 false
  if (!(info in JENNY_FENCES)) {
    return { ticks, info, fragment: rest.toLowerCase() === "fragment" };
  }

  let fragment = false;
  let expect: string[] | undefined;
  let skip: string | undefined;
  const unknownAttrs: string[] = [];

  for (const tok of rest.split(/\s+/)) {
    if (tok.toLowerCase() === "fragment") {
      if (fragment) unknownAttrs.push(tok);
      else fragment = true;
      continue;
    }
    const expMatch = /^expect=(.*)$/i.exec(tok);
    if (expMatch !== null) {
      const raw = expMatch[1] ?? "";
      if (expect !== undefined) {
        unknownAttrs.push(tok);
      } else if (raw === "-") {
        expect = [];
      } else {
        const parts = raw.split(",");
        if (raw === "" || parts.some((p) => !EXPECT_CODE_RE.test(p))) {
          unknownAttrs.push(tok);
        } else {
          expect = parts;
        }
      }
      continue;
    }
    const skipMatch = /^skip=(.*)$/i.exec(tok);
    if (skipMatch !== null) {
      const raw = (skipMatch[1] ?? "").toLowerCase();
      if (skip !== undefined || raw !== "m6") {
        unknownAttrs.push(tok);
      } else {
        skip = "m6";
      }
      continue;
    }
    // 设计卡 FC-1：未识别属性一律保留进 unknownAttrs，不静默丢弃
    unknownAttrs.push(tok);
  }

  return {
    ticks,
    info,
    fragment,
    ...(expect !== undefined ? { expect } : {}),
    ...(skip !== undefined ? { skip } : {}),
    ...(unknownAttrs.length > 0 ? { unknownAttrs } : {}),
  };
}

/** 围栏闭合行：纯反引号串且长度 >= 开启长度（嵌套反引号防御的核心规则） */
export function matchFenceClose(line: string, openTicks: number): boolean {
  const m = FENCE_CLOSE_RE.exec(line);
  return m !== null && m[1].length >= openTicks;
}

/**
 * 提取代码段。
 * - `.jn` 文件：无围栏，全文即单段（lineOffset = 1）；
 * - `.jni`（及其他）文件：扫描 jenny_decl / jenny_test / jenny 围栏，
 *   非 Jenny 围栏（如 ```ebnf）整体跳过但同样遵守嵌套长度规则。
 */
export function extractSegments(text: string, file: string): ExtractResult {
  if (file.endsWith(".jn")) {
    return {
      segments: [{ code: text.replace(/\r\n/g, "\n"), lineOffset: 1, fenceKind: "jn", fenceLine: 1 }],
      diagnostics: [],
    };
  }

  const lines = text.split(/\r?\n/); // CRLF/LF 混合防御：物理行号与原文一致
  const segments: CodeSegment[] = [];
  const diagnostics: FenceDiagnostic[] = [];

  let i = 0;
  while (i < lines.length) {
    const open = matchFenceOpen(lines[i]);
    if (!open) {
      i += 1;
      continue;
    }
    const fenceLine = i + 1; // 1-based
    const kind = JENNY_FENCES[open.info];
    // 寻找闭合行
    let close = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (matchFenceClose(lines[j], open.ticks)) {
        close = j;
        break;
      }
    }
    if (close < 0) {
      diagnostics.push({
        message: `未闭合的代码围栏（\`${"`".repeat(open.ticks)}${open.info}\` 开于此行，文件内找不到等长闭合围栏）`,
        file,
        line: fenceLine,
      });
      break; // 文件剩余部分全部视为该围栏内容，不再产生新段
    }
    if (kind) {
      segments.push({
        code: lines.slice(i + 1, close).join("\n"),
        lineOffset: fenceLine + 1, // 代码第 1 行 = 开启行下一行
        fenceKind: kind,
        fenceLine,
        ...(open.fragment ? { fragment: true } : {}),
        ...(open.expect !== undefined ? { expect: open.expect } : {}),
        ...(open.skip !== undefined ? { skip: open.skip } : {}),
        ...(open.unknownAttrs !== undefined ? { unknownAttrs: open.unknownAttrs } : {}),
      });
    }
    i = close + 1;
  }
  return { segments, diagnostics };
}
