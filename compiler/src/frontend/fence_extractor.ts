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
  /** 信息串第二个词为 fragment（```jenny fragment）：依赖上下文、不可独立解析的片段（2026-10-25 1C，审计 🟡-5） */
  readonly fragment?: boolean;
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

/** 围栏开启行：` ```jenny_decl ` / ```` ````java ```` 等；返回 {tick 数, info 小写} */
function matchFenceOpen(line: string): { ticks: number; info: string; fragment: boolean } | null {
  const m = line.match(/^\s*(`{3,})\s*([A-Za-z0-9_+-]*)(?:\s+([A-Za-z0-9_+-]+))?\s*$/);
  if (!m) return null;
  return { ticks: m[1].length, info: m[2].toLowerCase(), fragment: (m[3] ?? "").toLowerCase() === "fragment" };
}

/** 围栏闭合行：纯反引号串且长度 >= 开启长度（嵌套反引号防御的核心规则） */
function matchFenceClose(line: string, openTicks: number): boolean {
  const m = line.match(/^\s*(`{3,})\s*$/);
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
      });
    }
    i = close + 1;
  }
  return { segments, diagnostics };
}
