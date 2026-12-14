// ============================================================================
// lexer —— 表驱动词法器（C1.2）
//
// 数据源（全部来自 C1.1 生成物，禁止手写副本）：
//   - KEYWORDS（§1.2，52 个；try/Self 等词法层全识别，语义留白归 parser；
//     上下文关键字 heap/gc/weak/c 等按 ident 产出，由 parser 按位置识别）
//   - OPERATOR_LEVELS（§1.5，14 级；多字符算符最长匹配）
//
// ASI 状态机：严格实现 next/00 §1.4 的三条否定规则（换行不触发终结当且仅当
//   ① 行尾为二元中缀算符 / |> / `,` / `:` / `->` / `=>`；
//   ② 处于未闭合 ( ) [ ] 内部；
//   ③ 下一行以 `.` / `|`> / mask / requires / ensures / else 开头）。
//   规则②的 <...> 在词法层无法与小于号区分（规范固有歧义），本实现只跟踪
//   ( ) 与 [ ] 深度；泛型列表跨行由规则①的逗号续行覆盖 —— 见返回报告。
//
// 规范缺口（保守实现，详见返回报告）：
//   - 注释语法规范未定义：实现 `//` 行注释 + `/* */` 块注释（不支持嵌套）；
//   - 字符串/字符转义全集未定义：仅支持 \\ \" \' \n \t \r \0，其余报错；
//   - IntLit 各进制前缀仅实现规范原文小写 0x/0b/0o；`_` 分隔要求两侧皆数字。
// ============================================================================

import { KEYWORDS, OPERATOR_LEVELS } from "../grammar/jenny_grammar.spec.ts";
import { encodeJennyStringLit } from "../core/string_lit.ts";
import { E0119, FIX_E0119 } from "./forbid.ts";
import { makeSpan, type SourceSpan } from "./span.ts";

// ---------------------------------------------------------------------------
// Token 模型
// ---------------------------------------------------------------------------

export type TokenKind =
  | "keyword" // §1.2 保留字（含 try/Self，词法层不做语义区分）
  | "ident"
  | "int"
  | "float"
  | "string"
  | "char"
  | "op" // §1.5 算符表中的符号 token
  | "punct" // 结构符号：() [] {} , : :: -> => ... @
  | "semi" // 语句终结符：显式 `;`（asi=false）或 ASI 注入（asi=true）
  | "eof";

export interface Token {
  readonly kind: TokenKind;
  /** 词素文本：普通记号为源码原文切片；反引号原始串（rawString === true）为完成换行归一化、缩进剥离与双反引号还原后的规范单行双引号字面量编码（供 Printer 无损往返与全链路统一解码） */
  readonly value: string;
  readonly span: SourceSpan;
  readonly newlineBefore: boolean; // 本 token 之前（含注释内）是否有物理换行
  readonly asi?: boolean; // 仅 semi：true = ASI 注入；false/缺省 = 显式 `;`
  /** P-35 移除品牌后的错误恢复标记：本 token 紧跟在被词法器拒收并丢弃的 `'ident` 之后，仅用于避免级联解析报错 */
  readonly afterRemovedBrand?: boolean;
  /** P-06 v2.2 P06-1：标记该 string token 来自反引号原始串（RawStringLit），供非 Literal 位置（import c / ErrorVariant / BlueprintTest）精确拦截报 E0105 */
  readonly rawString?: true;
}

export interface LexDiagnostic {
  readonly message: string;
  readonly span: SourceSpan;
  /** 显式诊断码（如 E0119_MULTILINE_STRING_INDENT）；缺省由调用方按文件后缀映射为 E0105_JN/JNI_PARSE_ERROR */
  readonly code?: string;
  /** 显式修复建议；缺省由调用方补 FIX_E0105 */
  readonly fixRecipe?: string;
}

export interface LexResult {
  readonly tokens: readonly Token[];
  readonly diagnostics: readonly LexDiagnostic[];
}

// ---------------------------------------------------------------------------
// 表驱动符号集（构建自语法表，进程内一次）
// ---------------------------------------------------------------------------

/** §1.5 算符表中的纯符号 token（剔除字母型 is、复合型 .await / () / []） */
const OP_SYMBOLS: readonly string[] = [
  ...new Set(
    OPERATOR_LEVELS.flatMap((l) => l.operators.map((o) => o.token)).filter(
      (t) => /^[^A-Za-z]+$/.test(t) && t !== "()" && t !== "[]" && t !== ".await",
    ),
  ),
];

/** 结构性标点（不在 §1.5 算符表内的文法符号） */
const PUNCT_SYMBOLS = ["->", "=>", "::", "...", "(", ")", "[", "]", "{", "}", ",", ":", ";", "@"];

/** 全部符号 token，按长度降序 → 最长匹配（..= / ... / |> / || / ?. / ?? ...） */
const ALL_SYMBOLS: readonly string[] = [...new Set([...OP_SYMBOLS, ...PUNCT_SYMBOLS])].sort(
  (a, b) => b.length - a.length,
);

const OP_SET = new Set(OP_SYMBOLS);
const KEYWORD_SET = new Set(KEYWORDS.map((k) => k.word));

// ---------------------------------------------------------------------------
// ASI 状态机判定集（next/00 §1.4）
// ---------------------------------------------------------------------------

/** 规则①：行尾为此类 token 时换行不终结 —— §1.5 第 3~14 级全部中缀/赋值算符
 *  （含关键字形态的中缀 `is`）+ `,` `:` `->` `=>` */
const LINE_END_CONTINUE: ReadonlySet<string> = new Set([
  ...OPERATOR_LEVELS.filter((l) => l.level >= 3).flatMap((l) => l.operators.map((o) => o.token)),
  ",",
  ":",
  "->",
  "=>",
]);

/** 规则③：下一行首个 token 属于此集合时换行不终结 */
const LINE_START_CONTINUE: ReadonlySet<string> = new Set([
  ".",
  "|>",
  "mask",
  "requires",
  "ensures",
  "else",
]);

// ---------------------------------------------------------------------------
// 字符工具
// ---------------------------------------------------------------------------

const isDigit = (c: string) => c >= "0" && c <= "9";
const isHexDigit = (c: string) => isDigit(c) || (c >= "a" && c <= "f") || (c >= "A" && c <= "F");
const isIdentStart = (c: string) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
const isIdentPart = (c: string) => isIdentStart(c) || isDigit(c);

/** 保守转义集（规范 A.8 仅列 EscapeSeq 占位，未枚举——见报告缺口 2） */
const ESCAPE_MAP: Readonly<Record<string, string>> = {
  "\\": "\\",
  '"': '"',
  "'": "'",
  n: "\n",
  t: "\t",
  r: "\r",
  "0": "\0",
};

// ---------------------------------------------------------------------------
// Scanner（原始 token 流；注释跳过；ASI 由独立 pass 完成）
// ---------------------------------------------------------------------------

class Scanner {
  private pos = 0;
  private line = 1;
  private col = 1;
  private sawNewline = false; // 自上一 token 以来是否遇过换行
  private sawRemovedBrand = false; // 刚丢弃一个已移除的 `'ident` 品牌记号，标记到下一个产出 token
  readonly tokens: Token[] = [];
  readonly diagnostics: LexDiagnostic[] = [];

  private readonly src: string;
  private readonly file: string;

  constructor(src: string, file: string) {
    this.src = src;
    this.file = file;
  }

  private peek(offset = 0): string {
    return this.src[this.pos + offset] ?? "";
  }

  private advance(): string {
    const c = this.src[this.pos];
    this.pos += 1;
    if (c === "\n") {
      this.line += 1;
      this.col = 1;
      this.sawNewline = true;
    } else {
      this.col += 1;
    }
    return c;
  }

  private spanFrom(startLine: number, startCol: number): SourceSpan {
    // endCol 指向最后消费字符（含）：同物理行防下溢至 startCol，跨行防错抬至 startCol（设计卡 FC-4）
    const endCol = this.line === startLine ? Math.max(startCol, this.col - 1) : Math.max(1, this.col - 1);
    return makeSpan(this.file, startLine, startCol, this.line, endCol);
  }

  private error(message: string, span: SourceSpan, code?: string, fixRecipe?: string): void {
    this.diagnostics.push(
      code !== undefined
        ? { message, span, code, ...(fixRecipe !== undefined ? { fixRecipe } : {}) }
        : { message, span },
    );
  }

  private push(kind: TokenKind, value: string, span: SourceSpan, rawString?: true): void {
    const tok: Token = {
      kind,
      value,
      span,
      newlineBefore: this.sawNewline,
      ...(this.sawRemovedBrand ? { afterRemovedBrand: true } : {}),
      ...(rawString ? { rawString: true } : {}),
    };
    this.tokens.push(tok);
    this.sawNewline = false;
    this.sawRemovedBrand = false;
  }

  run(): void {
    while (this.pos < this.src.length) {
      const c = this.peek();
      if (c === " " || c === "\t" || c === "\r" || c === "\n") {
        this.advance();
        continue;
      }
      if (c === "/" && this.peek(1) === "/") {
        this.skipLineComment();
        continue;
      }
      if (c === "/" && this.peek(1) === "*") {
        this.skipBlockComment();
        continue;
      }
      if (isDigit(c)) {
        this.scanNumber();
        continue;
      }
      if (isIdentStart(c)) {
        this.scanIdentOrKeyword();
        continue;
      }
      if (c === '"') {
        this.scanString();
        continue;
      }
      if (c === "`") {
        this.scanRawString();
        continue;
      }
      if (c === "'") {
        if (this.atRemovedBrand()) this.rejectRemovedBrand();
        else this.scanChar();
        continue;
      }
      if (this.scanSymbol()) continue;
      const sl = this.line;
      const sc = this.col;
      this.advance();
      this.error(`无法识别的字符 ${JSON.stringify(c)}`, this.spanFrom(sl, sc));
    }
    const eofSpan = makeSpan(this.file, this.line, this.col, this.line, this.col);
    this.tokens.push({ kind: "eof", value: "", span: eofSpan, newlineBefore: this.sawNewline });
  }

  private skipLineComment(): void {
    while (this.pos < this.src.length && this.peek() !== "\n") this.advance();
    // 行尾 \n 留给主循环消费（置 sawNewline，驱动 ASI）
  }

  private skipBlockComment(): void {
    const sl = this.line;
    const sc = this.col;
    this.advance(); // /
    this.advance(); // *
    // 规范未定义嵌套规则 → 不支持嵌套（首个 */ 闭合），见报告缺口 1
    while (this.pos < this.src.length) {
      if (this.peek() === "*" && this.peek(1) === "/") {
        this.advance();
        this.advance();
        return;
      }
      this.advance();
    }
    this.error("未闭合的块注释（/* 找不到配对的 */）", this.spanFrom(sl, sc));
  }

  /** 数字：0x/0b/0o/十进制/浮点；`_` 视觉分隔（A.8：各进制均允许） */
  private scanNumber(): void {
    const sl = this.line;
    const sc = this.col;
    const start = this.pos;
    let isFloat = false;
    let digitOk = (_: string) => isDigit(_);

    if (this.peek() === "0" && (this.peek(1) === "x" || this.peek(1) === "b" || this.peek(1) === "o")) {
      const prefix = this.peek(1);
      this.advance();
      this.advance();
      digitOk = prefix === "x" ? isHexDigit : prefix === "b" ? (c) => c === "0" || c === "1" : (c) => c >= "0" && c <= "7";
      if (!digitOk(this.peek())) {
        this.error(`进制前缀 0${prefix} 后缺少数字`, this.spanFrom(sl, sc));
      }
      this.consumeDigits(digitOk, sl, sc);
    } else {
      this.consumeDigits(isDigit, sl, sc);
      // 浮点：DecDigits "." DecDigits —— '.' 后必须是数字，否则 `..`/`...` 归算符
      if (this.peek() === "." && isDigit(this.peek(1))) {
        isFloat = true;
        this.advance(); // .
        this.consumeDigits(isDigit, sl, sc);
      }
      // 指数：[eE] [+-]? DecDigits（A.8 FloatLit）
      if ((this.peek() === "e" || this.peek() === "E") && (isDigit(this.peek(1)) || ((this.peek(1) === "+" || this.peek(1) === "-") && isDigit(this.peek(2))))) {
        isFloat = true;
        this.advance();
        if (this.peek() === "+" || this.peek() === "-") this.advance();
        this.consumeDigits(isDigit, sl, sc);
      }
    }
    this.push(isFloat ? "float" : "int", this.src.slice(start, this.pos), this.spanFrom(sl, sc));
  }

  /** 消费 digits 与 `_` 分隔；`_` 两侧必须皆数字（规范只许"视觉分隔"，保守实现） */
  private consumeDigits(digitOk: (c: string) => boolean, sl: number, sc: number): void {
    let prevDigit = false;
    while (this.pos < this.src.length) {
      const c = this.peek();
      if (digitOk(c)) {
        prevDigit = true;
        this.advance();
      } else if (c === "_") {
        if (!prevDigit || !digitOk(this.peek(1))) {
          this.error("数字字面量中的 `_` 分隔符两侧必须是数字", this.spanFrom(sl, sc));
        }
        prevDigit = false;
        this.advance();
      } else {
        break;
      }
    }
  }

  private scanIdentOrKeyword(): void {
    const sl = this.line;
    const sc = this.col;
    const start = this.pos;
    while (this.pos < this.src.length && isIdentPart(this.peek())) this.advance();
    const word = this.src.slice(start, this.pos);
    this.push(KEYWORD_SET.has(word) ? "keyword" : "ident", word, this.spanFrom(sl, sc));
  }

  private scanEscape(sl: number, sc: number): void {
    this.advance(); // 反斜杠
    const e = this.peek();
    if (e === "u" && this.peek(1) === "{") {
      this.advance(); // u
      this.advance(); // {
      let digits = 0;
      while (this.pos < this.src.length && isHexDigit(this.peek())) {
        this.advance();
        digits += 1;
      }
      if (digits < 1 || digits > 6 || this.peek() !== "}") {
        this.error("Unicode 转义序列格式须为 \\u{1..6 位十六进制}", this.spanFrom(sl, sc));
      } else {
        this.advance(); // }
      }
      return;
    }
    if (ESCAPE_MAP[e] === undefined) {
      this.error(
        `未定义的转义序列 \\${e}（规范未枚举转义全集，保守支持 \\\\ \\" \\' \\n \\t \\r \\0 \\u{...}）`,
        this.spanFrom(sl, sc),
      );
    }
    this.advance();
  }

  private scanString(): void {
    const sl = this.line;
    const sc = this.col;
    const start = this.pos;
    this.advance(); // 开引号
    while (this.pos < this.src.length) {
      const c = this.peek();
      if (c === '"') {
        this.advance();
        this.push("string", this.src.slice(start, this.pos), this.spanFrom(sl, sc));
        return;
      }
      if (c === "\n") break; // 未闭合：规范未提多行字符串，保守按未闭合处理
      if (c === "\\") {
        this.scanEscape(sl, sc);
      } else {
        this.advance();
      }
    }
    this.error("未闭合的字符串字面量", this.spanFrom(sl, sc));
    this.push("string", this.src.slice(start, this.pos), this.spanFrom(sl, sc));
  }

  /**
   * 反引号单/多行免转义字符串字面量（R14 §1.6、P-06 v2.2 §3.1.1）：
   * - 关闭反斜杠转义，仅双写反引号 `` 转义为 1 个字面 `（LL(1) 前瞻）；
   * - \r\n 与独立 \r 统一归一化为 \n；
   * - 单行原样保留；多行强制闭合 ` 独占一行确立精确字节前缀 P_base（违者报 E0119）；
   * - 先剥离缩进、再还原 `` -> `，最终经 encodeJennyStringLit 规范化为单行双引号串；
   * - 保存/还原进入前 sawNewline（设计卡 FC-4），防止串内换行污染当前 token 的 ASI 判定。
   */
  private scanRawString(): void {
    const sl = this.line;
    const sc = this.col;
    const leadingNewline = this.sawNewline;
    this.advance(); // 消费开启反引号 `

    const lines: { rawText: string; physLine: number }[] = [{ rawText: "", physLine: sl }];
    let cur = lines[0]!;
    let closed = false;
    let closeLine = sl;
    let closeCol = sc;

    while (this.pos < this.src.length) {
      const c = this.peek();
      if (c === "`") {
        if (this.peek(1) === "`") {
          // 暂保留双写形态 ``，待缩进剥离后再统一还原，确保其作非空白参与行空白判定且不被截断
          this.advance();
          this.advance();
          cur.rawText += "``";
          continue;
        }
        closeLine = this.line;
        closeCol = this.col;
        this.advance(); // 消费闭合反引号 `
        closed = true;
        break;
      }
      if (c === "\r") {
        if (this.peek(1) === "\n") {
          this.advance(); // \r
          this.advance(); // \n（推进 line += 1, col = 1）
        } else {
          this.advance(); // 独立 \r
          this.line += 1;
          this.col = 1;
        }
        cur = { rawText: "", physLine: this.line };
        lines.push(cur);
        continue;
      }
      if (c === "\n") {
        this.advance();
        cur = { rawText: "", physLine: this.line };
        lines.push(cur);
        continue;
      }
      cur.rawText += this.advance();
    }

    if (!closed) {
      const span = this.spanFrom(sl, sc);
      this.error("未闭合的反引号字符串字面量", span);
      this.sawNewline = leadingNewline;
      this.push("string", '""', span, true);
      return;
    }

    const tokenSpan = makeSpan(this.file, sl, sc, closeLine, closeCol);
    const isHorizWs = (s: string): boolean => /^[ \t]*$/.test(s);

    // 单行态：归一化后不含换行，不做任何空白裁剪
    if (lines.length === 1) {
      const decoded = lines[0]!.rawText.replaceAll("``", "`");
      this.sawNewline = leadingNewline;
      this.push("string", encodeJennyStringLit(decoded), tokenSpan, true);
      return;
    }

    // 多行态：lines = [L_0, ..., L_m]，m >= 1
    const lastLine = lines[lines.length - 1]!;
    if (!isHorizWs(lastLine.rawText)) {
      // 设计卡 FC-2：闭合 ` 未独占一行，无有效基准前缀 P_base，仅在闭合 ` 处报 1 条 E0119
      this.error(
        "多行反引号字符串的闭合反引号必须独占一行以确定公共缩进基准列",
        makeSpan(this.file, closeLine, closeCol, closeLine, closeCol),
        E0119,
        FIX_E0119,
      );
      this.sawNewline = leadingNewline;
      this.push("string", '""', tokenSpan, true);
      return;
    }

    const pBase = lastLine.rawText;
    const outLines: string[] = [];

    // 首行 L_0：仅水平空白则丢弃（剥离首定界换行）；含非空白则保留且不剥缩进
    const firstLine = lines[0]!;
    if (!isHorizWs(firstLine.rawText)) {
      outLines.push(firstLine.rawText.replaceAll("``", "`"));
    }

    // 正文行 L_1 .. L_{m-1}
    for (let i = 1; i < lines.length - 1; i += 1) {
      const ln = lines[i]!;
      if (isHorizWs(ln.rawText)) {
        outLines.push("");
        continue;
      }
      if (!ln.rawText.startsWith(pBase)) {
        // 设计卡 FC-3：精确字节前缀校验（区分缩进不足与 Space/Tab 混用）
        const leadWsLen = ln.rawText.match(/^[ \t]*/)?.[0].length ?? 0;
        const firstNonWsCol = leadWsLen + 1;
        const reason =
          leadWsLen < pBase.length
            ? `缩进不足（第 ${ln.physLine} 行前导空白仅 ${leadWsLen} 字节，少于闭合反引号基准 ${pBase.length} 字节）`
            : `前导空白前缀与闭合反引号不一致（第 ${ln.physLine} 行存在 Space/Tab 混用）`;
        this.error(
          `多行反引号字符串缩进违例：${reason}`,
          makeSpan(this.file, ln.physLine, 1, ln.physLine, firstNonWsCol),
          E0119,
          FIX_E0119,
        );
        outLines.push(ln.rawText.replaceAll("``", "`"));
        continue;
      }
      outLines.push(ln.rawText.slice(pBase.length).replaceAll("``", "`"));
    }

    const decoded = outLines.join("\n");
    this.sawNewline = leadingNewline;
    this.push("string", encodeJennyStringLit(decoded), tokenSpan, true);
  }

  /** 已移除的 `'a` 品牌形态 vs `'a'` 字符字面量：' 后是标识符串且串后不是 ' 时给出迁移报错（P-35，S2.3-1b） */
  private atRemovedBrand(): boolean {
    let i = this.pos + 1;
    if (i >= this.src.length || !isIdentStart(this.src[i])) return false;
    while (i < this.src.length && isIdentPart(this.src[i])) i += 1;
    return this.src[i] !== "'";
  }

  private rejectRemovedBrand(): void {
    const sl = this.line;
    const sc = this.col;
    const start = this.pos;
    this.advance(); // '
    while (this.pos < this.src.length && isIdentPart(this.peek())) this.advance();
    const raw = this.src.slice(start, this.pos);
    this.error(
      `Arena 品牌语法已由 P-35 移除，请删去品牌参数 \`${raw}\`（如 \`BumpArena\`、\`arena T\`、\`arena(mut) T\`）`,
      this.spanFrom(sl, sc),
    );
    this.sawRemovedBrand = true;
  }

  private scanChar(): void {
    const sl = this.line;
    const sc = this.col;
    const start = this.pos;
    this.advance(); // '
    let count = 0;
    while (this.pos < this.src.length) {
      const c = this.peek();
      if (c === "'") {
        this.advance();
        if (count !== 1) {
          this.error(`字符字面量必须恰好 1 个字符（实得 ${count} 个）`, this.spanFrom(sl, sc));
        }
        this.push("char", this.src.slice(start, this.pos), this.spanFrom(sl, sc));
        return;
      }
      if (c === "\n") break;
      if (c === "\\") {
        this.scanEscape(sl, sc);
      } else {
        this.advance();
      }
      count += 1;
    }
    this.error("未闭合的字符字面量", this.spanFrom(sl, sc));
    this.push("char", this.src.slice(start, this.pos), this.spanFrom(sl, sc));
  }

  /** 最长匹配符号 token；返回是否命中 */
  private scanSymbol(): boolean {
    for (const sym of ALL_SYMBOLS) {
      if (this.src.startsWith(sym, this.pos)) {
        const sl = this.line;
        const sc = this.col;
        for (let k = 0; k < sym.length; k++) this.advance();
        if (sym === ";") {
          this.tokens.push({ kind: "semi", value: ";", span: this.spanFrom(sl, sc), newlineBefore: this.sawNewline, asi: false });
          this.sawNewline = false;
        } else {
          this.push(OP_SET.has(sym) ? "op" : "punct", sym, this.spanFrom(sl, sc));
        }
        return true;
      }
    }
    return false;
  }
}

// ---------------------------------------------------------------------------
// ASI pass（next/00 §1.4 三条否定规则）
// ---------------------------------------------------------------------------

function applyAsi(raw: readonly Token[], file: string): Token[] {
  const out: Token[] = [];
  let depth = 0; // 规则②：未闭合 ( ) [ ] 深度（<...> 词法不可区分，见文件头注释）
  for (const t of raw) {
    const prev = out[out.length - 1];
    if (
      t.newlineBefore &&
      prev !== undefined &&
      prev.kind !== "semi" && // 显式 `;` 或已注入 semi 后不重复注入
      prev.kind !== "eof" &&
      t.kind !== "eof" && // 文件末尾不注入
      depth === 0 &&
      !LINE_END_CONTINUE.has(prev.value) && // 规则①
      !LINE_START_CONTINUE.has(t.value) // 规则③
    ) {
      out.push({
        kind: "semi",
        value: ";",
        span: makeSpan(file, prev.span.endLine, prev.span.endCol + 1, prev.span.endLine, prev.span.endCol + 1),
        newlineBefore: true,
        asi: true,
      });
    }
    if (t.value === "(" || t.value === "[") depth += 1;
    else if (t.value === ")" || t.value === "]") depth = Math.max(0, depth - 1);
    out.push(t);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

export function lex(source: string, file: string): LexResult {
  const scanner = new Scanner(source, file);
  scanner.run();
  return { tokens: applyAsi(scanner.tokens, file), diagnostics: scanner.diagnostics };
}
