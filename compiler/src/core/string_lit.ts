// ============================================================================
// core/string_lit —— Jenny 字符串 / 字符字面量编解码唯一真值源（P-06 v2.2 P06-1）
//
// 依赖边界（E43）：零外部依赖、零模块级可变状态（E37）。
// 编解码双射契约：
//   - encodeJennyStringLit：将解码后的 UTF-8 文本编码为规范单行 Jenny 双引号字面量 `"..."`；
//     优先使用 R14 §1.6 规范转义（\\ \" \n \t \r \0），其余 C0 控制符（0x01..0x1F）与
//     DEL（0x7F）使用词法器 scanEscape 支持的 `\u{hex}`；其余字符（含 `'`、`` ` ``、中文、emoji）原样保留。
//   - decodeJennyStringLit / decodeJennyCharLit / decodeJennyCharCodePoint：
//     按词法器 scanEscape 全集（\\ \" \' \n \t \r \0 \u{1..6 hex}）统一解码，消除全仓平行解码漂移。
// ============================================================================

/** 将解码后的 UTF-8 文本编码为规范单行 Jenny 双引号字符串字面量 `"..."` */
export function encodeJennyStringLit(text: string): string {
  let out = '"';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0x5c) out += "\\\\";
    else if (code === 0x22) out += '\\"';
    else if (code === 0x0a) out += "\\n";
    else if (code === 0x0d) out += "\\r";
    else if (code === 0x09) out += "\\t";
    else if (code === 0x00) out += "\\0";
    else if (code <= 0x1f || code === 0x7f) out += `\\u{${code.toString(16)}}`;
    else out += text[i]!;
  }
  out += '"';
  return out;
}

/** 解码 Jenny 字符串或字符字面量引号内部转义序列（与 lexer.ts:scanEscape 全集严格对齐） */
export function decodeJennyEscapes(inner: string): string {
  let out = "";
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (ch !== "\\" || i + 1 >= inner.length) {
      out += ch;
      continue;
    }
    i += 1;
    const esc = inner[i]!;
    switch (esc) {
      case "\\": out += "\\"; break;
      case '"': out += '"'; break;
      case "'": out += "'"; break;
      case "n": out += "\n"; break;
      case "t": out += "\t"; break;
      case "r": out += "\r"; break;
      case "0": out += "\0"; break;
      case "u": {
        if (inner[i + 1] === "{") {
          const close = inner.indexOf("}", i + 2);
          if (close > i + 2 && close - (i + 2) <= 6) {
            const hex = inner.slice(i + 2, close);
            if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
              const cp = Number.parseInt(hex, 16);
              if (cp >= 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff)) {
                out += String.fromCodePoint(cp);
                i = close;
                break;
              }
            }
          }
        }
        out += "\\u";
        break;
      }
      default:
        out += "\\" + esc;
        break;
    }
  }
  return out;
}

/** 解码规范化或源码双引号 Jenny 字符串字面量 `"..."` 为真实 UTF-8 字符串 */
export function decodeJennyStringLit(raw: string): string {
  if (raw.length >= 2 && raw[0] === '"' && raw[raw.length - 1] === '"') {
    return decodeJennyEscapes(raw.slice(1, -1));
  }
  return raw;
}

/** 解码 Jenny 字符字面量 `'...'` 为单个字符文本（含补充平面代理对） */
export function decodeJennyCharLit(raw: string): string {
  if (raw.length >= 2 && raw[0] === "'" && raw[raw.length - 1] === "'") {
    return decodeJennyEscapes(raw.slice(1, -1));
  }
  return raw;
}

/** 解码 Jenny 字符字面量 `'...'` 为 Unicode 标量值码点 */
export function decodeJennyCharCodePoint(raw: string): number {
  return decodeJennyCharLit(raw).codePointAt(0) ?? 0;
}

/**
 * 解码插值双引号字符串 `f"..."` 的单个静态文本片段（P-06 v2.2 §3.1.2 #2 第 4 步）：
 * 单遍从左到右同步解码 7 种反斜杠转义（含 `\u{...}`）与花括号双写 `{{` / `}}` -> `{` / `}`，
 * 避免 `\u{7b}` 解出的 `{` 被二次误判为转义。
 */
export function decodeInterpQuotedText(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "{" && raw[i + 1] === "{") {
      out += "{";
      i += 1;
      continue;
    }
    if (ch === "}" && raw[i + 1] === "}") {
      out += "}";
      i += 1;
      continue;
    }
    if (ch !== "\\" || i + 1 >= raw.length) {
      out += ch;
      continue;
    }
    i += 1;
    const esc = raw[i]!;
    switch (esc) {
      case "\\": out += "\\"; break;
      case '"': out += '"'; break;
      case "'": out += "'"; break;
      case "n": out += "\n"; break;
      case "t": out += "\t"; break;
      case "r": out += "\r"; break;
      case "0": out += "\0"; break;
      case "u": {
        if (raw[i + 1] === "{") {
          const close = raw.indexOf("}", i + 2);
          if (close > i + 2 && close - (i + 2) <= 6) {
            const hex = raw.slice(i + 2, close);
            if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
              const cp = Number.parseInt(hex, 16);
              if (cp >= 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff)) {
                out += String.fromCodePoint(cp);
                i = close;
                break;
              }
            }
          }
        }
        out += "\\u";
        break;
      }
      default:
        out += "\\" + esc;
        break;
    }
  }
  return out;
}

/**
 * 解码插值反引号字符串 `` f`...` `` 的单个静态文本片段（P-06 v2.2 §3.1.2 #2 第 4 步）：
 * 单遍从左到右还原 ```` `` ```` -> `` ` `` 与 `{{` / `}}` -> `{` / `}`，反斜杠原样保留。
 */
export function decodeInterpRawText(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "`" && raw[i + 1] === "`") {
      out += "`";
      i += 1;
      continue;
    }
    if (ch === "{" && raw[i + 1] === "{") {
      out += "{";
      i += 1;
      continue;
    }
    if (ch === "}" && raw[i + 1] === "}") {
      out += "}";
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

/** 将插值串解码后的静态文本片段编码为单行 `f"..."` 片段原文（用于 AST 打印往返恒等） */
export function encodeInterpStaticPart(text: string): string {
  const quoted = encodeJennyStringLit(text);
  const inner = quoted.slice(1, -1);
  let out = "";
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (ch === "{") out += "{{";
    else if (ch === "}") out += "}}";
    else out += ch;
  }
  return out;
}
