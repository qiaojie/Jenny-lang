// ============================================================================
// span —— 源码位置（SourceSpan）与诊断定位辅助（C1.2）
// 行列均 1-based；endLine/endCol 指向 token 最后一个字符（含）。
// 供 Lexer/Parser 全程携带，并支撑 E-code 诊断三要素的"凶案现场"渲染。
// ============================================================================

export interface SourceSpan {
  readonly file: string;
  readonly startLine: number;
  readonly startCol: number;
  readonly endLine: number;
  readonly endCol: number;
}

export function makeSpan(
  file: string,
  startLine: number,
  startCol: number,
  endLine: number,
  endCol: number,
): SourceSpan {
  return { file, startLine, startCol, endLine, endCol };
}

/** 合并两个 span（同文件），取最小起点到最大终点 */
export function mergeSpans(a: SourceSpan, b: SourceSpan): SourceSpan {
  if (a.file !== b.file) throw new Error(`跨文件 span 不可合并：${a.file} vs ${b.file}`);
  const aFirst = a.startLine < b.startLine || (a.startLine === b.startLine && a.startCol <= b.startCol);
  const first = aFirst ? a : b;
  const last = aFirst ? b : a;
  return makeSpan(a.file, first.startLine, first.startCol, last.endLine, last.endCol);
}

/** span 头部定位行：` --> file:12:9` */
export function spanHeader(span: SourceSpan): string {
  return ` --> ${span.file}:${span.startLine}:${span.startCol}`;
}

/**
 * 渲染"凶案现场"源码片段：带行号的源码行 + `^` 下划线标注。
 * 单行 span 精确标注起止列；跨行 span 标注首行 startCol 至行尾（完整
 * 多行划线留给诊断渲染器，此处保证定位不丢）。
 */
export function renderSpan(
  lines: readonly string[],
  span: SourceSpan,
  message?: string,
): string {
  const line = lines[span.startLine - 1];
  if (line === undefined) return `${spanHeader(span)} <行号越界>`;
  const gutter = String(span.startLine);
  const underlineStart = span.startCol;
  const underlineEnd =
    span.endLine === span.startLine ? span.endCol : Math.max(line.length, span.startCol);
  const width = Math.max(1, underlineEnd - underlineStart + 1);
  const caret = " ".repeat(underlineStart - 1) + "^".repeat(width);
  const out = [
    spanHeader(span),
    `${" ".repeat(gutter.length)} |`,
    `${gutter} | ${line}`,
    `${" ".repeat(gutter.length)} | ${caret}${message ? ` ${message}` : ""}`,
  ];
  return out.join("\n");
}
