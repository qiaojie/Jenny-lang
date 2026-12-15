// ============================================================================
// ebnf_sync —— 语法真值源闭环核心工具（C1.1 切片）
//
// 真值源方向（计划 §1 反转裁定）：
//   docs/design/specs/reference/14_grammar_reference.md
//     ├─ 附录 A 完整 ISO EBNF（```ebnf 围栏块）
//     ├─ §1.2 保留关键字全集表（52 个，Markdown 表格）
//     └─ §1.5 运算符优先级与结合律全表（14 级，Markdown 表格）
//           │  机械解析
//           ▼
//   生成物（全部禁止手改）：
//     ├─ compiler/src/grammar/jenny_grammar.spec.ts  强类型语法表
//     ├─ compiler/GRAMMAR_CHECKLIST.md               产生式级实现清单
//     └─ compiler/src/syntax/index.gen.ts            可插拔特性注册表骨架
//
// 四方一致性校验（grammar-check）：EBNF 产生式 ↔ 关键字表 ↔ 优先级表 ↔ 生成物。
// 解析器只覆盖附录 A 实际用到的 ISO EBNF 语法：
//   `=` `,` `|` `[]` `{}` `()`、字符串字面量 "..." 与 '...'（StringLit 产生式
//   使用了单引号定界）、`(* ... *)` 注释、产生式终结符 `;`。不做泛化。
// ============================================================================

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ChecklistEvidence } from "./checklist_evidence.ts";

// ---------------------------------------------------------------------------
// 路径与真值源定位
// ---------------------------------------------------------------------------

/** 仓库根目录（本文件位于 compiler/src/grammar/） */
export function repoRoot(): string {
  return fileURLToPath(new URL("../../..", import.meta.url));
}

export const SPEC_DOC_REL = "docs/design/specs/reference/14_grammar_reference.md";
export const SPEC_TABLE_REL = "compiler/src/grammar/jenny_grammar.spec.ts";
export const CHECKLIST_REL = "compiler/GRAMMAR_CHECKLIST.md";
export const REGISTRY_REL = "compiler/src/syntax/index.gen.ts";
export const SYNTAX_DIR_REL = "compiler/src/syntax";
export const COVERAGE_TABLE_REL = "compiler/tests/parser/coverage_table.ts";

/** A.8 词法元素：Parser 列不适用（词法器持有，无特性登记要求） */
const LEXICAL_PRODUCTION_NAMES: ReadonlySet<string> = new Set([
  "IntLit", "FloatLit", "StringLit", "RawStringLit", "CharLit", "EscapeSeq", "Ident", "MetaIdent",
]);

// ---------------------------------------------------------------------------
// 白名单（规范文本的已知歧义 / 数据缺口；每条附规范出处，严禁无出处新增）
// ---------------------------------------------------------------------------

/**
 * 规则①反向豁免：§1.2 收录、但附录 A EBNF 全文未引用的保留字。
 * （Self 已由 2026-10-25 S4 的 PathHead 产生式引用，移出本白名单。）
 */
const KEYWORD_UNREFERENCED_WHITELIST: ReadonlyMap<string, string> = new Map([
]);

/**
 * 规则①正向豁免：EBNF 中出现的类标识符字面量，但并非 §1.2 保留字
 * （上下文关键字 / 词法示意标记）。均为规范缺口或上下文关键字设计：
 * 上下文关键字全集登记于 §1.2“上下文关键字”段落（2026-10-24 命名统一提案 P1 拍板）：
 * - heap/gc/raw/arena/handle/borrow/shared  RefCtor 存储/引用构造器，亦作 NewHead / NewHeadRecovery 类型头；
 * - new/stack/drop/fill  NewExpr / NewHead "stack" / DropStmt / InitList "fill:"（2026-10-25 表面统一 S4）；
 * - weak    RefCtor gc(weak) / SharedArgs 尾置参数（2026-10-24 由保留字降级）；
 * - readonly/mutex/rwlock/atomic  SharedMode；
 * - c       ImportDecl "import c"（2026-10-24 由保留字降级）；
 * - to      DelegateClause "delegate T to self.x"；
 * - copy    CaptureItem [copy v] 捕获标记；
 * - expr SpinExpr 中 @spin 后的上下文关键字；
 * - await   ".await" 后缀的上下文关键字（deferred）；
 * - e/E     FloatLit 指数标记（词法示意）。
 * - n/t/r   EscapeSeq 转义字符（词法示意，字符级，§1.6）。
 */
const CONTEXTUAL_LITERAL_WHITELIST: ReadonlySet<string> = new Set([
  "heap",
  "gc",
  "raw",
  "arena",
  "handle",
  "borrow",
  "shared",
  "new",
  "stack",
  "drop",
  "fill",
  "weak",
  "readonly",
  "mutex",
  "rwlock",
  "atomic",
  "c",
  "to",
  "copy",
  "await",
  "async", // FnHeader async fn（上下文关键字，2026-10-25 1C G1）
  "static", // StaticDecl（上下文关键字，2026-10-25 1C G3）
  "rcheck", // RcheckStmt 运行期借用围栏（上下文关键字，2026-10-25）
  "some", // Pattern / 构造：some(p)（2026-10-25 E1 由保留字降为上下文关键字）
  "ok",
  "err",
  "sizeof", // TypeQueryExpr（上下文关键字，2026-10-31 S1.4c-2 / P-15）
  "alignof",
  "typeid",
  "decreases", // DecreasesClause（上下文关键字，2026-12-13 FVM-1 / P-41）
  "e",
  "E",
  "n",
  "t",
  "r",
]);

/**
 * 规则②豁免：EBNF 中出现但不属于 §1.5 优先级表的符号字面量
 * （纯标点 / 词法示意 / 元编程标记），逐一核对附录 A 实际用例后登记。
 */
/** 规则⑤豁免：引用但无产生式的非终结符（A.8 词法示意符号 + 已登记的规范缺口） */
const UNDEFINED_REF_WHITELIST: ReadonlyMap<string, string> = new Map([
  ["Letter", "A.8 词法示意"],
  ["Digit", "A.8 词法示意"],
  ["DecDigits", "A.8 词法示意"],
  ["HexDigits", "A.8 词法示意"],
  ["BinDigits", "A.8 词法示意"],
  ["OctDigits", "A.8 词法示意"],
  ["CharNoQuote", "A.8 词法示意"],
  ["CharNoBacktick", "A.8 词法示意"],
  ["InterpTextChar", "A.8 词法示意"],
  ["InterpRawChar", "A.8 词法示意"],
]);

const PUNCTUATION_LITERAL_WHITELIST: ReadonlySet<string> = new Set([
  "(", ")", "[", "]", "{", "}", // 分组 / 块 / 下标 / 列表括号
  ",", ":", ";", // 分隔（路径分隔符 "." 属 §1.5 第 1 级后缀访问；"::" 已删除；";" 见 Block 同行语句分隔）
  "->", "=>", // 返回类型 / match 臂 / 闭包单行体 / 蓝图断言
  "...", // VariadicParam
  "_", // 管道占位 / 通配模式
  "\\n", // EnumDecl / ErrorDecl 的换行分隔（EBNF 原文为反斜杠+n 两字符）
  "@spin", // 元编程标记（单一字面量）
  "@", // 属性前缀 Attribute（2026-10-25 1C G4）
  "$", // MetaIdent 编译期元变量前缀（R14 A.8，留待 S3-Spin-4）
  "0x", "0b", "0o", // IntLit 进制前缀（词法示意）
  "\"", "'", "`", "``", 'f"', "f`", "{{", "}}", // StringLit / RawStringLit / InterpStringExpr / CharLit 的引号与花括号双写转义（词法示意）
  "\\", "0", // EscapeSeq 转义引导符与 \0（词法示意，§1.6）
  "try_as", // PostfixOp 显式可败转换 .try_as<T>()（MVP core/01 §2 强制，上下文关键字形态）
]);

/**
 * 规则③：整体 deferred（tier=vnext）的产生式。
 * 判定依据 = 附录 A 产生式注释明示整体 deferred；登记项必须真的带 deferred 注释
 * （防 staleness：规范撤销 deferred 标注时 check 会报白名单过期）。
 */
const WHOLE_DEFERRED_PRODUCTIONS: ReadonlyMap<string, string> = new Map([
  ["DelegateClause", "附录 A 行内注释：deferred，随 next/01 卷回归（原 B.3 承诺缺口已于 C1.1 回填）"],
  ["NewHeadRecovery", "附录 A 行尾注释：仅为错误恢复，deferred（new 提案 §2.3 / §6）"],
]);

/**
 * 附录 B.3 承诺 deferred、但附录 A 产生式未标注的规范缺口。
 * tier 按 B.3 承诺记为 vnext；不要求 EBNF 注释佐证（与上表不对称，属规范标注缺口）。
 */
const B3_DEFERRED_UNANNOTATED: ReadonlyMap<string, string> = new Map([
  // 当前为空：DelegateClause 缺口已随 C1.1 规范回填闭合（移入 WHOLE_DEFERRED_PRODUCTIONS）。
]);

/**
 * 部分 deferred 的产生式（tier 仍为 mvp，仅部分备选支 deferred）。
 * 新出现带 deferred 注释的产生式若不在 整体/部分 两张表中，check 直接报错
 * （规范演进时强制人工分诊，禁止静默归类）。
 */
const PARTIAL_DEFERRED_PRODUCTIONS: ReadonlyMap<string, string> = new Map([
  ["FnHeader", '"async" 前缀 deferred（产生式尾注）'],
  ["IterFnDecl", "`mut self` 与非接收者 `mut`/`own` 形参 deferred（产生式尾注，受 E0109 门禁）"],
  ["BaseType", "heap 以外的 RefCtor / heap dyn / heap fn / dyn 两态 deferred（行内注释）"],
  ["RefCtor", "heap 为 MVP，gc/raw/arena/handle/borrow/shared deferred（门禁按构造器判定）"],
  ["NewHead", "heap / stack 已实现；gc / shared / handle / arena deferred（行尾注释，门禁按类型头判定）"],
  ["PostfixOp", '".await" 后缀 deferred（行内注释）'],
  ["ScalarType", "i128 / u128 / f16 deferred（尾注）"],
  ["SpinDecl", "@spin fn 模板函数 deferred（留待 S3-Spin-4 放开）；TopSpinIf 现行"],
  ["SpinExpr", "@spin for 编译期循环展开 deferred（留待 S3-Spin-4 放开）；SpinIfExpr 静态/平台现行"],
  ["SpinIfExpr", "第二类泛型谓词 T is <Pred> deferred（留待 S3-Spin-2 放开）；第一类静态/平台现行"],
]);

/**
 * §1.5 优先级表算符级 deferred 补登（机械归属失败的说明列标注）。
 * 当前为空：第 2 级一元 `^` 的 deferred 标注已随 C1.1 规范回填移入算符列，机械归属成功。
 */
const OPERATOR_DEFERRED_SUPPLEMENT: ReadonlyMap<string, string> = new Map([
]);

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type Tier = "mvp" | "vnext";
export type Associativity = "left" | "right" | "none";

export interface KeywordSpec {
  readonly word: string;
  readonly category: string;
}

export interface OperatorSpec {
  readonly token: string;
  readonly deferred: boolean;
}

export interface OperatorLevel {
  readonly level: number; // 1 = 最高优先级
  readonly category: string;
  readonly associativity: Associativity;
  readonly note: string;
  readonly operators: readonly OperatorSpec[];
}

export interface Production {
  readonly name: string;
  readonly section: string; // 附录 A 小节号，如 "A.1"
  readonly sectionTitle: string; // 小节中文标题
  readonly literals: readonly string[]; // 引用的全部字符串字面量（去重、保序）
  readonly comments: readonly string[]; // 产生式块内全部 (* ... *) 注释原文
  readonly deferredAnnotated: boolean; // 注释中出现 "deferred" 字样
  readonly refs: readonly string[]; // 右部引用的非终结符名（去字面量与注释后的大写开头标识符）
}

export interface ProductionSpec extends Production {
  readonly tier: Tier;
  readonly keywords: readonly string[]; // literals 中属于 §1.2 关键字表的子集
  readonly operators: readonly string[]; // literals 中属于 §1.5 算符表的子集
}

export interface GrammarAnalysis {
  readonly specHash: string; // 真值源文档 sha256（前 12 位，溯源用）
  readonly keywords: readonly KeywordSpec[];
  readonly declaredKeywordTotal: number | null; // §1.2 标题声明的总数
  readonly operatorLevels: readonly OperatorLevel[];
  readonly declaredLevelTotal: number | null; // §1.5 标题声明的级数
  readonly productions: readonly ProductionSpec[];
  readonly violations: readonly string[]; // 一致性违规（非空即 check 失败）
  readonly notes: readonly string[]; // 白名单豁免等提示性信息（不失败）
}

// ---------------------------------------------------------------------------
// Markdown 工具
// ---------------------------------------------------------------------------

/** 按未转义的 `|` 切分 Markdown 表格行（`\|` 为字面量竖线） */
function splitTableRow(line: string): string[] {
  return line.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

/** 提取 `### x.y` 小节正文（到下一个同级或更高级标题为止） */
function extractSection(doc: string, headingPrefix: string): string {
  const start = doc.indexOf(headingPrefix);
  if (start < 0) throw new Error(`规范文档缺少小节：${headingPrefix}`);
  const rest = doc.slice(start);
  const m = rest.slice(headingPrefix.length).match(/\n#{2,3} /);
  return m ? rest.slice(0, headingPrefix.length + m.index!) : rest;
}

// ---------------------------------------------------------------------------
// §1.2 关键字表解析
// ---------------------------------------------------------------------------

export function parseKeywordTable(section: string): {
  keywords: KeywordSpec[];
  declaredTotal: number | null;
  violations: string[];
} {
  const violations: string[] = [];
  const headLine = section.split("\n", 1)[0] ?? "";
  const totalM = headLine.match(/共\s*(\d+)\s*个/);
  const declaredTotal = totalM ? Number(totalM[1]) : null;

  const keywords: KeywordSpec[] = [];
  for (const line of section.split("\n")) {
    if (!line.trimStart().startsWith("|")) continue;
    const cells = splitTableRow(line);
    // 行形如 | 类别（N） | `kw` `kw` ... | → cells = ["", 类别, 关键字, ""]
    if (cells.length < 3) continue;
    const catCell = cells[1] ?? "";
    if (catCell === "类别" || catCell.includes("---")) continue;
    const catM = catCell.match(/^(.*?)（(\d+)）$/);
    const category = (catM ? catM[1] : catCell).trim();
    const words = [...(cells[2] ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    if (words.length === 0) continue;
    if (catM && Number(catM[2]) !== words.length) {
      violations.push(
        `§1.2 类别「${category}」声明 ${catM[2]} 个关键字，实列 ${words.length} 个`,
      );
    }
    for (const word of words) keywords.push({ word, category });
  }

  const seen = new Set<string>();
  for (const { word } of keywords) {
    if (seen.has(word)) violations.push(`§1.2 关键字重复收录：${word}`);
    seen.add(word);
  }
  if (declaredTotal !== null && keywords.length !== declaredTotal) {
    violations.push(`§1.2 标题声明共 ${declaredTotal} 个关键字，实列 ${keywords.length} 个`);
  }
  return { keywords, declaredTotal, violations };
}

// ---------------------------------------------------------------------------
// §1.5 运算符优先级表解析
// ---------------------------------------------------------------------------

const ASSOC_MAP: Readonly<Record<string, Associativity>> = {
  左: "left",
  右: "right",
  无结合: "none",
};

export function parseOperatorTable(section: string): {
  levels: OperatorLevel[];
  declaredTotal: number | null;
  violations: string[];
} {
  const violations: string[] = [];
  const headLine = section.split("\n", 1)[0] ?? "";
  const totalM = headLine.match(/（\s*(\d+)\s*级/);
  const declaredTotal = totalM ? Number(totalM[1]) : null;

  const levels: OperatorLevel[] = [];
  for (const line of section.split("\n")) {
    if (!line.trimStart().startsWith("|")) continue;
    const cells = splitTableRow(line);
    // 行形如 | 级 | 类别 | 运算符 | 结合律 | 说明 |
    if (cells.length < 6) continue;
    const levelCell = cells[1] ?? "";
    if (levelCell === "级" || levelCell.includes("---")) continue;
    const level = Number(levelCell);
    if (!Number.isInteger(level)) continue;
    const category = (cells[2] ?? "").replaceAll("\\|", "|");
    const opCell = cells[3] ?? "";
    const associativity = ASSOC_MAP[(cells[4] ?? "").trim()];
    if (associativity === undefined) {
      violations.push(`§1.5 第 ${level} 级结合律无法识别：「${cells[4]}」`);
      continue;
    }
    const note = (cells[5] ?? "").replaceAll("\\|", "|");
    const operators: OperatorSpec[] = [];
    for (const m of opCell.matchAll(/`([^`]+)`(\s*\(deferred\))?/g)) {
      operators.push({
        token: m[1].replaceAll("\\|", "|"),
        deferred: m[2] !== undefined,
      });
    }
    if (operators.length === 0) {
      violations.push(`§1.5 第 ${level} 级运算符列为空`);
      continue;
    }
    levels.push({ level, category, associativity, note, operators });
  }

  levels.sort((a, b) => a.level - b.level);
  levels.forEach((lv, i) => {
    if (lv.level !== i + 1) violations.push(`§1.5 优先级级号不连续：第 ${i + 1} 行实为 ${lv.level} 级`);
  });
  if (declaredTotal !== null && levels.length !== declaredTotal) {
    violations.push(`§1.5 标题声明 ${declaredTotal} 级，实列 ${levels.length} 级`);
  }
  // 白名单补登：说明列里的 deferred 标注（见 OPERATOR_DEFERRED_SUPPLEMENT 注释）
  for (const [key, reason] of OPERATOR_DEFERRED_SUPPLEMENT) {
    const [lvStr, token] = key.split(":");
    const lv = levels.find((l) => l.level === Number(lvStr));
    const op = lv?.operators.find((o) => o.token === token);
    if (!op) {
      violations.push(`白名单过期：§1.5 第 ${lvStr} 级已找不到算符 ${token}（${reason}）`);
    } else if (!op.deferred) {
      levels[levels.indexOf(lv!)] = {
        ...lv!,
        operators: lv!.operators.map((o) => (o.token === token ? { ...o, deferred: true } : o)),
      };
    }
  }
  return { levels, declaredTotal, violations };
}

// ---------------------------------------------------------------------------
// 附录 A EBNF 解析
// ---------------------------------------------------------------------------

/** 提取附录 A 的 ```ebnf 围栏块正文 */
export function extractEbnfBlock(doc: string): string {
  const appendix = doc.indexOf("## 附录 A");
  if (appendix < 0) throw new Error("规范文档缺少「## 附录 A」");
  const m = doc.slice(appendix).match(/```ebnf\n([\s\S]*?)```/);
  if (!m) throw new Error("附录 A 中找不到 ```ebnf 围栏块");
  return m[1];
}

interface Chunk {
  section: string;
  sectionTitle: string;
  lines: string[];
}

/** 把 EBNF 块切成"产生式块"：产生式起始行 + 续行 + 尾随注释行 */
function chunkProductions(block: string): Chunk[] {
  const chunks: Chunk[] = [];
  let section = "";
  let sectionTitle = "";
  let current: Chunk | null = null;
  const flush = () => {
    if (current) chunks.push(current);
    current = null;
  };
  for (const line of block.split("\n")) {
    const banner = line.match(/^\(\*\s*=+\s*(A\.\d+)\s+([^=]+?)\s*=+\s*\*\)\s*$/);
    if (banner) {
      flush();
      section = banner[1];
      sectionTitle = banner[2].trim();
      continue;
    }
    if (/^([A-Za-z][A-Za-z0-9]*)\s*=/.test(line)) {
      flush();
      current = { section, sectionTitle, lines: [line] };
      continue;
    }
    current?.lines.push(line);
  }
  flush();
  return chunks;
}

/**
 * 扫描单个产生式块：分离 `(* *)` 注释与字符串字面量（"..." 与 '...' 两种定界），
 * 返回去除注释后的文本。注释不嵌套；字面量内不含同名定界符（附录 A 现状如此）。
 */
function scanChunk(text: string): {
  cleaned: string;
  comments: string[];
  literals: string[];
} {
  const comments: string[] = [];
  const literals: string[] = [];
  let cleaned = "";
  let i = 0;
  while (i < text.length) {
    if (text.startsWith("(*", i)) {
      const end = text.indexOf("*)", i + 2);
      if (end < 0) throw new Error(`注释未闭合：${text.slice(i, i + 40)}...`);
      comments.push(text.slice(i + 2, end).trim());
      cleaned += " ";
      i = end + 2;
    } else if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      const end = text.indexOf(quote, i + 1);
      if (end < 0) throw new Error(`字面量未闭合：${text.slice(i, i + 40)}...`);
      literals.push(text.slice(i + 1, end));
      cleaned += ` "${text.slice(i + 1, end)}" `;
      i = end + 1;
    } else {
      cleaned += text[i];
      i += 1;
    }
  }
  return { cleaned, comments, literals };
}

export function parseProductions(block: string): Production[] {
  const productions: Production[] = [];
  for (const chunk of chunkProductions(block)) {
    const { cleaned, comments, literals } = scanChunk(chunk.lines.join("\n"));
    const m = cleaned.match(/^\s*([A-Za-z][A-Za-z0-9]*)\s*=[\s\S]*?;\s*$/);
    if (!m) {
      throw new Error(
        `产生式块解析失败（缺少「名字 = ... ;」结构）：${chunk.lines[0]?.slice(0, 60)}`,
      );
    }
    productions.push({
      name: m[1],
      section: chunk.section,
      sectionTitle: chunk.sectionTitle,
      literals: [...new Set(literals)],
      comments,
      deferredAnnotated: comments.some((c) => /deferred/i.test(c)),
      refs: [...new Set([...cleaned.replace(/^\s*[A-Za-z][A-Za-z0-9]*\s*=/, "").replace(/"[^"]*"|'[^']*'/g, " ").matchAll(/\b[A-Z][A-Za-z0-9]*\b/g)].map((x) => x[0]))],
    });
  }
  return productions;
}

// ---------------------------------------------------------------------------
// 四方一致性校验 + 分析总装
// ---------------------------------------------------------------------------

const IDENT_LIKE = /^[A-Za-z][A-Za-z0-9]*$/;

export function analyzeSpec(doc: string): GrammarAnalysis {
  const specHash = createHash("sha256").update(doc).digest("hex").slice(0, 12);
  const violations: string[] = [];
  const notes: string[] = [];

  const kw = parseKeywordTable(extractSection(doc, "### 1.2"));
  const op = parseOperatorTable(extractSection(doc, "### 1.5"));
  violations.push(...kw.violations, ...op.violations);

  const ebnf = extractEbnfBlock(doc);
  // 产生式名必须与 "=" 同行：名字独占一行时分块器会把它并入上一条产生式（2026-10-25 S4 检出的静默漏检）
  for (const line of ebnf.split("\n")) {
    if (/^\s*[A-Z][A-Za-z0-9]*\s*$/.test(line)) violations.push(`附录 A 产生式名须与 "=" 同行：${line.trim()}`);
  }
  const productions = parseProductions(ebnf);
  const names = new Set<string>();
  for (const p of productions) {
    if (names.has(p.name)) violations.push(`附录 A 产生式重名：${p.name}`);
    names.add(p.name);
  }

  // 规则⑤：引用闭合——右部引用的非终结符必须有产生式（00 推演 🟡-8；白名单见 UNDEFINED_REF_WHITELIST）
  for (const p of productions) {
    for (const r of p.refs) {
      if (names.has(r)) continue;
      const why = UNDEFINED_REF_WHITELIST.get(r);
      if (why === undefined) violations.push(`规则⑤：产生式 ${p.name} 引用了未定义的非终结符 ${r}`);
    }
  }
  for (const [r, why] of UNDEFINED_REF_WHITELIST) notes.push(`规则⑤豁免：${r}（${why}）`);

  const keywordSet = new Set(kw.keywords.map((k) => k.word));
  const operatorTokenSet = new Set(op.levels.flatMap((l) => l.operators.map((o) => o.token)));
  // ScalarType 的字面量是内建类型名而非保留字，规则①正向检查时排除
  const scalarLiterals = new Set(productions.find((p) => p.name === "ScalarType")?.literals ?? []);

  // 规则①正向：EBNF 类标识符字面量 ⊆ §1.2 关键字表（豁免：内建类型名 + 上下文关键字白名单）
  const referencedKeywords = new Set<string>();
  for (const p of productions) {
    for (const lit of p.literals) {
      if (!IDENT_LIKE.test(lit)) continue;
      if (keywordSet.has(lit)) {
        referencedKeywords.add(lit);
      } else if (!scalarLiterals.has(lit) && !CONTEXTUAL_LITERAL_WHITELIST.has(lit)) {
        violations.push(
          `规则①：EBNF 字面量 "${lit}"（产生式 ${p.name}）是标识符形态，但不在 §1.2 关键字表 / 内建类型 / 白名单中`,
        );
      }
    }
  }
  // 规则①反向：§1.2 每个保留字都应在 EBNF 中被引用（白名单豁免见表头注释）
  for (const { word } of kw.keywords) {
    if (referencedKeywords.has(word)) continue;
    const reason = KEYWORD_UNREFERENCED_WHITELIST.get(word);
    if (reason) {
      notes.push(`规则①豁免：保留字 "${word}" 未在 EBNF 中引用（${reason}）`);
    } else {
      violations.push(`规则①：§1.2 保留字 "${word}" 未在附录 A EBNF 中被任何产生式引用`);
    }
  }

  // 规则②：EBNF 算符形态字面量 ⊆ §1.5 优先级表（豁免：标点白名单）
  for (const p of productions) {
    for (const lit of p.literals) {
      if (IDENT_LIKE.test(lit)) continue;
      if (operatorTokenSet.has(lit)) continue;
      if (!PUNCTUATION_LITERAL_WHITELIST.has(lit)) {
        violations.push(
          `规则②：EBNF 算符字面量 "${lit}"（产生式 ${p.name}）不在 §1.5 优先级表 / 标点白名单中`,
        );
      }
    }
  }

  // 规则③：deferred 产生式集合 ↔ tier 表
  for (const p of productions) {
    const whole = WHOLE_DEFERRED_PRODUCTIONS.has(p.name);
    const partial = PARTIAL_DEFERRED_PRODUCTIONS.has(p.name);
    const unannotated = B3_DEFERRED_UNANNOTATED.has(p.name);
    if (p.deferredAnnotated && !whole && !partial) {
      violations.push(
        `规则③：产生式 ${p.name} 带 deferred 注释但未在 整体/部分 deferred 白名单登记（规范演进需人工分诊）`,
      );
    }
    if (whole && !p.deferredAnnotated) {
      violations.push(`规则③：白名单登记 ${p.name} 为整体 deferred，但附录 A 已无 deferred 注释（白名单过期）`);
    }
    if (unannotated) {
      notes.push(`规则③登记：${p.name} 依附录 B.3 承诺记为 vnext（${B3_DEFERRED_UNANNOTATED.get(p.name)}）`);
    }
  }

  const specs: ProductionSpec[] = productions.map((p) => ({
    ...p,
    tier: WHOLE_DEFERRED_PRODUCTIONS.has(p.name) || B3_DEFERRED_UNANNOTATED.has(p.name) ? "vnext" : "mvp",
    keywords: p.literals.filter((l) => keywordSet.has(l)),
    operators: p.literals.filter((l) => operatorTokenSet.has(l)),
  }));

  return {
    specHash,
    keywords: kw.keywords,
    declaredKeywordTotal: kw.declaredTotal,
    operatorLevels: op.levels,
    declaredLevelTotal: op.declaredTotal,
    productions: specs,
    violations,
    notes,
  };
}

// ---------------------------------------------------------------------------
// 生成物序列化
// ---------------------------------------------------------------------------

const q = (s: string): string => JSON.stringify(s);

const GENERATED_BANNER = (hash: string): string =>
  [
    "// ============================================================================",
    "// 由 ebnf_sync 生成，禁止手改（generator: compiler/src/grammar/ebnf_sync.ts）",
    `// 真值源：${SPEC_DOC_REL}（sha256 前 12 位: ${hash}）`,
    "// 重新生成：cd compiler && node src/jenny.ts grammar-sync",
    "// 校验漂移：cd compiler && node src/jenny.ts grammar-check",
    "// ============================================================================",
    "",
  ].join("\n");

function generateSpecTable(a: GrammarAnalysis): string {
  const out: string[] = [GENERATED_BANNER(a.specHash)];
  out.push('/** 特性门禁层级：mvp = MVP 内实现；vnext = deferred 特性（feature_gate 数据源） */');
  out.push('export type Tier = "mvp" | "vnext";');
  out.push("");
  out.push("export interface KeywordSpec {");
  out.push("  readonly word: string;");
  out.push("  readonly category: string;");
  out.push("}");
  out.push("");
  out.push(`/** §1.2 保留关键字全集（${a.keywords.length} 个，逐一对齐规范表格行序） */`);
  out.push("export const KEYWORDS: readonly KeywordSpec[] = [");
  for (const k of a.keywords) out.push(`  { word: ${q(k.word)}, category: ${q(k.category)} },`);
  out.push("];");
  out.push("");
  out.push('export type Associativity = "left" | "right" | "none";');
  out.push("");
  out.push("export interface OperatorSpec {");
  out.push("  readonly token: string;");
  out.push("  readonly deferred: boolean;");
  out.push("}");
  out.push("");
  out.push("export interface OperatorLevel {");
  out.push("  readonly level: number; // 1 = 最高优先级");
  out.push("  readonly category: string;");
  out.push("  readonly associativity: Associativity;");
  out.push("  readonly note: string;");
  out.push("  readonly operators: readonly OperatorSpec[];");
  out.push("}");
  out.push("");
  out.push(`/** §1.5 运算符优先级与结合律全表（${a.operatorLevels.length} 级，高 → 低） */`);
  out.push("export const OPERATOR_LEVELS: readonly OperatorLevel[] = [");
  for (const lv of a.operatorLevels) {
    out.push("  {");
    out.push(`    level: ${lv.level},`);
    out.push(`    category: ${q(lv.category)},`);
    out.push(`    associativity: ${q(lv.associativity)} as Associativity,`);
    out.push(`    note: ${q(lv.note)},`);
    out.push(
      `    operators: [${lv.operators.map((o) => `{ token: ${q(o.token)}, deferred: ${o.deferred} }`).join(", ")}],`,
    );
    out.push("  },");
  }
  out.push("];");
  out.push("");
  out.push("export interface ProductionSpec {");
  out.push("  readonly name: string;");
  out.push("  readonly section: string; // 附录 A 小节号");
  out.push("  readonly sectionTitle: string;");
  out.push("  readonly tier: Tier;");
  out.push("  readonly keywords: readonly string[]; // 引用的 §1.2 关键字");
  out.push("  readonly operators: readonly string[]; // 引用的 §1.5 算符 token");
  out.push("  readonly literals: readonly string[]; // 引用的全部字符串字面量");
  out.push("  readonly deferredAnnotated: boolean; // 产生式注释含 deferred 字样");
  out.push("}");
  out.push("");
  out.push(`/** 附录 A 产生式清单（共 ${a.productions.length} 条，按 EBNF 出现顺序） */`);
  out.push("export const PRODUCTIONS: readonly ProductionSpec[] = [");
  for (const p of a.productions) {
    out.push("  {");
    out.push(`    name: ${q(p.name)},`);
    out.push(`    section: ${q(p.section)},`);
    out.push(`    sectionTitle: ${q(p.sectionTitle)},`);
    out.push(`    tier: ${q(p.tier)} as Tier,`);
    out.push(`    keywords: [${p.keywords.map(q).join(", ")}],`);
    out.push(`    operators: [${p.operators.map(q).join(", ")}],`);
    out.push(`    literals: [${p.literals.map(q).join(", ")}],`);
    out.push(`    deferredAnnotated: ${p.deferredAnnotated},`);
    out.push("  },");
  }
  out.push("];");
  out.push("");
  out.push("/** 特性 tier 表：产生式名 → 门禁层级（feature_gate 的数据源） */");
  out.push("export const FEATURE_TIERS: Readonly<Record<string, Tier>> = Object.fromEntries(");
  out.push("  PRODUCTIONS.map((p) => [p.name, p.tier]),");
  out.push(");");
  out.push("");
  return out.join("\n");
}

/** 清单证据列的符号：识别谓词把选择产生式与词法元素记为“—”（production_probes.ts） */
function evidenceMark(name: string, set: ReadonlySet<string>, probes: ReadonlyMap<string, string>): string {
  const k = probes.get(name);
  if (k === "union" || k === "lexical") return "—";
  return set.has(name) ? "✅" : "⬜";
}

function generateChecklist(a: GrammarAnalysis, parserReady: ReadonlySet<string>, ev: ChecklistEvidence): string {
  const probeKinds = ev.probeKinds;
  const vnext = a.productions.filter((p) => p.tier === "vnext");
  const out: string[] = [
    "# GRAMMAR_CHECKLIST —— 语法特性实现清单",
    "",
    "> **生成物，禁止手改**。由 `compiler/src/grammar/ebnf_sync.ts` 生成（证据列取自 `checklist_evidence.ts`）；",
    `> 真值源：\`${SPEC_DOC_REL}\`（sha256 前 12 位: ${a.specHash}）。`,
    "> 重新生成 / 校验：`cd compiler && node src/jenny.ts grammar-sync` / `grammar-check`（E1）。证据列变化（某个产生式第一次有正例、门禁规则增删）也会让 grammar-check 报漂移，跑一次 grammar-sync 即可。",
    "",
    `- 产生式总数：**${a.productions.length}**（附录 A 全量）；关键字 **${a.keywords.length}** 个（§1.2）；运算符优先级 **${a.operatorLevels.length}** 级（§1.5）`,
    `- vnext（整个 deferred）产生式：${vnext.map((p) => `\`${p.name}\``).join("、") || "（无）"}`,
    "- 各列口径（2026-11-17 起按证据生成，台账 D163；此前 Printer 以后各列写死 ⬜，从未回填）：",
    "  - **tier**：附录 A 注释整体 deferred 的为 `vnext`，其余 `mvp`；词法全部由词法器表驱动覆盖，不单列；",
    "  - **门禁**：`syntax/*/index.ts` 的 gate 规则（`feature_gate` 同一数据源，命中报 `E0109`）：🚫 整个产生式门禁（vnext），◐ 部分分支门禁（明细见文末），— 无门禁；",
    "  - **Parser**：特性模块 `covers` 登记且 `tests/parser/coverage_table.ts` 有正例；A.8 词法元素记 —；",
    "  - **检查器**：`spec_corpus` 里有用到该产生式的 `mode: run` 正例（E16 保证被检查器接受；带 `vnext: true` 的用例是放开门禁检查的，不计入）；",
    "  - **jrt**：上述正例里有不带 `// exec:` 豁免的（E16 保证在 `jrt` 上执行干净）；",
    "  - **C99**：后端未开工（总计划 `S4.2`），一律 —；",
    "  - 选择产生式（`Expr`、`Stmt` 等）与词法元素在证据列记 —，看各备选；产生式识别只在 `src/grammar/production_probes.ts` 定义，grammar-check 用 coverage_table 正例自检。",
    "  - 只记“有没有”，不记条数；✅ 表示至少有一个被接受（并执行干净）的程序用到它，**不等于该产生式的全部语义规则都已实现**——规则层面的进度看 next/08 诊断码与 `spec_corpus` 的 `gap` 条目。",
    "",
  ];
  let section = "";
  for (const p of a.productions) {
    if (p.section !== section) {
      section = p.section;
      out.push(`## ${p.section} ${p.sectionTitle}`);
      out.push("");
      out.push("| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |");
      out.push("| :--- | :--- | :---: | :---: | :---: | :---: | :---: |");
      out.push("");
    }
    // 表内空行保持一行一产生式；markdown 表格行之间不留空行
    out.pop();
    const parserMark = LEXICAL_PRODUCTION_NAMES.has(p.name) ? "—" : parserReady.has(p.name) ? "✅" : "⬜";
    const gateMark = p.tier === "vnext" ? "🚫" : ev.gate.has(p.name) ? "◐" : "—";
    out.push(
      `| \`${p.name}\` | ${p.tier} | ${gateMark} | ${parserMark} | ${evidenceMark(p.name, ev.checker, probeKinds)} | ${evidenceMark(p.name, ev.jrt, probeKinds)} | — |`,
    );
    out.push("");
  }
  out.push("## 门禁明细（gate 规则原因）");
  out.push("");
  for (const p of a.productions) {
    const g = ev.gate.get(p.name);
    if (g === undefined) continue;
    out.push(`- \`${p.name}\`（${p.tier === "vnext" ? "整个" : "部分"}）：${g.reasons.join("；")}`);
  }
  out.push("");
  out.push("## 规范注释与门禁对照");
  out.push("");
  out.push("附录 A 注释标了 deferred 的产生式与门禁规则逐条对照。规范注 deferred 却没有门禁规则的，要么该写法已经放开、注释过时，要么是门禁缺口，需要人工分诊（台账 D161 / D162）。");
  out.push("");
  for (const [name, reason] of [...WHOLE_DEFERRED_PRODUCTIONS, ...B3_DEFERRED_UNANNOTATED, ...PARTIAL_DEFERRED_PRODUCTIONS]) {
    const gated = ev.gate.has(name);
    out.push(`- \`${name}\`：规范注释“${reason}”；${gated ? "有门禁规则" : "**没有门禁规则**"}`);
  }
  out.push("");
  out.push("## 已知留白与白名单（ebnf_sync 内置，附规范出处）");
  out.push("");
  for (const [word, reason] of KEYWORD_UNREFERENCED_WHITELIST) {
    out.push(`- 保留字 \`${word}\` 未在 EBNF 引用（${reason}）`);
  }
  out.push(
    `- 上下文关键字 / 词法示意字面量（非 §1.2 保留字）：${[...CONTEXTUAL_LITERAL_WHITELIST].map((c) => `\`${c}\``).join(" ")}`,
  );
  out.push("");
  return out.join("\n");
}

function generateRegistry(a: GrammarAnalysis, featureDirs: readonly string[]): string {
  const out: string[] = [GENERATED_BANNER(a.specHash)];
  out.push('import type { SyntaxFeature } from "./feature.ts";');
  out.push("");
  if (featureDirs.length === 0) {
    out.push("// 当前 syntax/ 下无特性模块（C1.1 切片只建骨架）。");
    out.push("// 新增特性 = 建 syntax/<feature>/index.ts 并导出 `export const feature: SyntaxFeature`，");
    out.push("// 然后跑 `node src/jenny.ts grammar-sync` 重新生成本注册表，骨架 0 行改动。");
  } else {
    for (const dir of featureDirs) {
      out.push(`import { feature as feature_${dir.replaceAll("-", "_")} } from "./${dir}/index.ts";`);
    }
  }
  out.push("");
  out.push("/** 特性总表（静态聚合，保留判别联合 + assertNever 穷尽锁） */");
  out.push("export const features: readonly SyntaxFeature[] = [");
  for (const dir of featureDirs) out.push(`  feature_${dir.replaceAll("-", "_")},`);
  out.push("];");
  out.push("");
  out.push("/** 按特性名索引（与语法表产生式名一一对应） */");
  out.push("export const featureByName: ReadonlyMap<string, SyntaxFeature> = new Map(");
  out.push("  features.map((f) => [f.name, f]),");
  out.push(");");
  out.push("");
  out.push("/** 全部特性登记覆盖的产生式名并集（grammar-check 交叉校验用） */");
  out.push("export const coveredProductions: ReadonlySet<string> = new Set(");
  out.push("  features.flatMap((f) => f.covers),");
  out.push(");");
  out.push("");
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// 注册表扫描 + 生成 / 校验入口
// ---------------------------------------------------------------------------

/** 扫描 syntax/<feature>/index.ts 特性模块目录（字典序，保证生成确定性） */
export function scanFeatureDirs(root: string): string[] {
  const dir = join(root, SYNTAX_DIR_REL);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => {
      try {
        return statSync(join(dir, name)).isDirectory() && existsSync(join(dir, name, "index.ts"));
      } catch {
        return false;
      }
    })
    .sort();
}

/**
 * 静态扫描特性模块 covers（生成期同步数据源；covers 是字符串字面量数组，
 * 词法抽取即可。checkArtifacts 另用运行期动态 import 交叉校验，扫错即漂移报错）。
 */
export function scanFeatureCovers(root: string): Set<string> {
  const covered = new Set<string>();
  for (const dir of scanFeatureDirs(root)) {
    const src = readFileSync(join(root, SYNTAX_DIR_REL, dir, "index.ts"), "utf8");
    const m = /covers:\s*\[([\s\S]*?)\]/.exec(src);
    if (m) for (const [, name] of m[1].matchAll(/"(\w+)"/g)) covered.add(name);
  }
  return covered;
}

/** 静态扫描 parser 覆盖语料（coverage_table.ts 的条目名 = 有正例的产生式） */
export function scanCorpusCoverage(root: string): Set<string> {
  const abs = join(root, COVERAGE_TABLE_REL);
  if (!existsSync(abs)) return new Set();
  const src = readFileSync(abs, "utf8");
  const names = new Set<string>();
  for (const [, name] of src.matchAll(/^\s*\["(\w+)",/gm)) names.add(name);
  return names;
}

/** Parser 列 ✅ 判定集：covers 登记 ∧ 语料有正例（C1.4 回填规则） */
export function parserReadyProductions(root: string): Set<string> {
  const covered = scanFeatureCovers(root);
  const corpus = scanCorpusCoverage(root);
  return new Set([...covered].filter((n) => corpus.has(n)));
}

/**
 * 清单证据列（T-20261117 D163）：动态导入 checklist_evidence.ts（它依赖解析器与特性注册表，
 * 而注册表正是本模块的生成物，所以不静态导入，生成物损坏时 grammar-sync 仍能先重写语法表与注册表）
 */
export async function loadEvidence(root: string): Promise<ChecklistEvidence> {
  const mod = (await import("./checklist_evidence.ts")) as typeof import("./checklist_evidence.ts");
  return mod.loadChecklistEvidence(root);
}

/** 不依赖证据的两份生成物：语法表与特性注册表 */
function generateGrammarArtifacts(root: string, analysis: GrammarAnalysis): Map<string, string> {
  return new Map([
    [SPEC_TABLE_REL, generateSpecTable(analysis)],
    [REGISTRY_REL, generateRegistry(analysis, scanFeatureDirs(root))],
  ]);
}

export function generateArtifacts(root: string, ev: ChecklistEvidence): Map<string, string> {
  const doc = readFileSync(join(root, SPEC_DOC_REL), "utf8");
  const analysis = analyzeSpec(doc);
  const out = generateGrammarArtifacts(root, analysis);
  out.set(CHECKLIST_REL, generateChecklist(analysis, parserReadyProductions(root), ev));
  return out;
}

// ---------------------------------------------------------------------------
// 行级 diff（LCS，供 drift 报告）
// ---------------------------------------------------------------------------

export function diffLines(expected: string, actual: string, context = 2): string[] {
  const a = expected.split("\n");
  const b = actual.split("\n");
  // LCS 动态规划（生成物 ≤ 千行，O(n·m) 可接受）
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: { tag: " " | "-" | "+"; line: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ tag: " ", line: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ tag: "-", line: a[i] });
      i++;
    } else {
      ops.push({ tag: "+", line: b[j] });
      j++;
    }
  }
  while (i < n) ops.push({ tag: "-", line: a[i++] });
  while (j < m) ops.push({ tag: "+", line: b[j++] });
  // 只保留差异附近 context 行
  const keep = new Array<boolean>(ops.length).fill(false);
  ops.forEach((op, k) => {
    if (op.tag !== " ") {
      for (let t = Math.max(0, k - context); t <= Math.min(ops.length - 1, k + context); t++) {
        keep[t] = true;
      }
    }
  });
  const out: string[] = [];
  let skipped = false;
  ops.forEach((op, k) => {
    if (keep[k]) {
      out.push(`${op.tag} ${op.line}`);
      skipped = false;
    } else if (!skipped) {
      out.push("  ...");
      skipped = true;
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// sync / check
// ---------------------------------------------------------------------------

export async function syncArtifacts(root: string): Promise<{ written: string[] }> {
  const written: string[] = [];
  const put = (rel: string, content: string): void => {
    const abs = join(root, rel);
    if (existsSync(abs) && readFileSync(abs, "utf8") === content) return; // 幂等：无变化不重写
    writeFileSync(abs, content);
    written.push(rel);
  };
  // 先写语法表与注册表，再读证据写清单（证据依赖注册表；同一进程里已加载的旧注册表不会刷新，
  // 新增 / 删除特性模块后若 grammar-check 仍报清单漂移，再跑一次 grammar-sync）
  const analysis = analyzeSpec(readFileSync(join(root, SPEC_DOC_REL), "utf8"));
  for (const [rel, content] of generateGrammarArtifacts(root, analysis)) put(rel, content);
  const ev = await loadEvidence(root);
  if (ev.problems.length > 0) throw new Error(`grammar-sync：清单证据列有问题，未写 ${CHECKLIST_REL}：\n${ev.problems.join("\n")}`);
  put(CHECKLIST_REL, generateChecklist(analysis, parserReadyProductions(root), ev));
  return { written };
}

export interface CheckResult {
  ok: boolean;
  problems: string[];
  notes: string[];
}

/**
 * 注册表 ↔ 语法表交叉校验（计划 §3.2：孤儿特性/缺失实现直接可见）。
 * 动态导入磁盘上的 index.gen.ts（漂移时先报漂移，导入失败仅追加问题）。
 */
async function validateRegistry(root: string, analysis: GrammarAnalysis, problems: string[], notes: string[]): Promise<void> {
  const regAbs = join(root, REGISTRY_REL);
  if (!existsSync(regAbs)) return; // 缺失已在漂移检查中报告
  let features: readonly { name: string; tier: string; covers: readonly string[] }[];
  try {
    const mod = (await import(`${pathToFileURL(regAbs).href}?v=${Date.now()}`)) as {
      features: typeof features;
    };
    features = mod.features;
  } catch (e) {
    problems.push(`注册表导入失败（index.gen.ts 或其特性模块无法加载）：${e}`);
    return;
  }
  const prodNames = new Set(analysis.productions.map((p) => p.name));
  const covered = new Set<string>();
  for (const f of features) {
    for (const c of f.covers ?? []) {
      if (!prodNames.has(c)) {
        problems.push(`注册表：特性 "${f.name}" 的 covers 引用了不存在的产生式 "${c}"`);
      } else if (covered.has(c)) {
        problems.push(`注册表：产生式 "${c}" 被多个特性重复登记 covers`);
      }
      covered.add(c);
    }
  }
  const uncovered = [...prodNames].filter((n) => !covered.has(n));
  if (uncovered.length > 0) {
    notes.push(
      `注册表 covers 未登记 ${uncovered.length} 条产生式（A.8 词法元素由 lexer 持有，无需特性登记）：${uncovered.join(", ")}`,
    );
  }
  // C1.4：GRAMMAR_CHECKLIST 的 Parser 列由静态扫描派生；扫描集 ≠ 运行期注册表集
  // 即词法抽取失真（特性模块 covers 写法偏离字面量数组约定），视为漂移。
  const scanned = scanFeatureCovers(root);
  if (scanned.size !== covered.size || [...scanned].some((n) => !covered.has(n))) {
    problems.push(
      `静态扫描 covers（${scanned.size} 条）与运行期注册表 covers（${covered.size} 条）不一致：` +
        `仅扫描到 [${[...scanned].filter((n) => !covered.has(n)).join(", ")}]，` +
        `仅运行期有 [${[...covered].filter((n) => !scanned.has(n)).join(", ")}]`,
    );
  }
}

export async function checkArtifacts(root: string): Promise<CheckResult> {
  const problems: string[] = [];
  const doc = readFileSync(join(root, SPEC_DOC_REL), "utf8");
  const analysis = analyzeSpec(doc);
  problems.push(...analysis.violations);
  const ev = await loadEvidence(root);
  problems.push(...ev.problems);
  const artifacts = generateArtifacts(root, ev);
  for (const [rel, expected] of artifacts) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      problems.push(`生成物缺失：${rel}（跑 grammar-sync 生成）`);
      continue;
    }
    const actual = readFileSync(abs, "utf8");
    if (actual !== expected) {
      problems.push(
        `生成物漂移：${rel}\n${diffLines(expected, actual).slice(0, 60).join("\n")}`,
      );
    }
  }
  const notes = [...analysis.notes];
  await validateRegistry(root, analysis, problems, notes);
  return { ok: problems.length === 0, problems, notes };
}

/** 供测试与调试：当前工作区相对路径清单 */
export function artifactPaths(root: string): string[] {
  return [SPEC_TABLE_REL, CHECKLIST_REL, REGISTRY_REL].map((p) => relative(root, join(root, p)));
}
